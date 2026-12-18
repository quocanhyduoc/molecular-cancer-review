(function () {
  'use strict';

  const STORAGE_KEYS = {
    completedModules: 'sc5001_completed_modules_v1',
    masteredCards: 'sc5001_mastered_flashcards_v1',
    fcLang: 'sc5001_flashcard_lang_v1',
  };

  const ALERT_META = {
    'must-know': { label: 'Must-Know', badgeClass: 'exam-alert--must-know' },
    trap: { label: 'Exam Trap', badgeClass: 'exam-alert--trap' },
    'clinical-link': { label: 'Clinical Link', badgeClass: 'exam-alert--clinical-link' },
  };

  const state = {
    modules: [],
    activeView: 'study',
    sidebarOpen: true,
    studySearch: '',
    highYieldOnly: false,
    completedModules: new Set(),

    // Flashcards state
    fcGlobalLang: 'both', // 'en' | 'vi' | 'both'
    fcCardLangOverrides: {}, // { [cardId]: 'en' | 'vi' | 'both' }
    fcModuleFilter: 'all',
    fcSearch: '',
    fcUnmasteredOnly: false,
    fcDeck: [],
    fcIndex: 0,
    fcFlipped: false,
    masteredCards: new Set(),
    glossaryOpen: true,
    glossaryModuleFilter: 'all',
    glossarySearch: '',

    // Quiz state
    quizMode: 'fitb', // 'fitb' | 'mcq'
    quizModuleFilter: 'all',
    quizRetryWrongOnly: false,
    fitbResults: {}, // { [qId]: { inputs: [str], checked: bool, revealed: bool, allCorrect: bool, showHint: bool } }
    mcqResults: {}, // { [qId]: { selected: int } }

    // Cheat sheet state
    csModuleFilter: 'all',
    csTypeFilter: 'all',
    csSearch: '',

    // Lightbox state
    allFigures: [],
    lightboxIndex: -1,
    lightboxZoom: 1,
  };

  /* ---------- Safe Storage Helpers ---------- */

  function readStorage(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_err) {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (_err) {
      // Ignore storage quota or private-mode errors
    }
  }

  /* ---------- DOM & String Utilities ---------- */

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeAnswer(str) {
    return String(str || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function getModuleLabel(mod) {
    return `M${mod.order} · ${mod.week}`;
  }

  /* ---------- Initialization ---------- */

  function init() {
    const rawData = window.STUDY_DATA;
    const modules = rawData && Array.isArray(rawData.modules) ? rawData.modules : [];
    state.modules = modules.slice().sort((a, b) => (a.order || 0) - (b.order || 0));

    state.completedModules = new Set(readStorage(STORAGE_KEYS.completedModules, []));
    state.masteredCards = new Set(readStorage(STORAGE_KEYS.masteredCards, []));
    const savedLang = readStorage(STORAGE_KEYS.fcLang, 'both');
    if (savedLang === 'en' || savedLang === 'vi' || savedLang === 'both') {
      state.fcGlobalLang = savedLang;
    }

    collectAllFigures();
    bindGlobalEvents();

    if (state.modules.length === 0) {
      $('emptyStateView').hidden = false;
      $('view-study').hidden = true;
      return;
    }

    $('emptyStateView').hidden = true;
    renderRoadmap();
    renderStudySidebar();
    renderStudyModules();
    renderModuleFilterPills();
    syncGlobalLangButtons();
    rebuildFlashcardDeck(false);
    renderGlossaryTable();
    renderQuiz();
    renderCheatSheet();
    setActiveView('study');
  }

  function collectAllFigures() {
    const list = [];
    state.modules.forEach((mod) => {
      (mod.sections || []).forEach((sec) => {
        (sec.figures || []).forEach((fig) => {
          list.push({
            src: fig.src,
            caption: fig.caption || '',
            slide: fig.slide || '',
            moduleTitle: `${getModuleLabel(mod)} — ${mod.shortTitle}`,
          });
        });
      });
    });
    state.allFigures = list;
  }

  /* ---------- Navigation & Global Events ---------- */

  function setActiveView(viewName) {
    state.activeView = viewName;

    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.view === viewName);
    });

    ['study', 'flashcards', 'quiz', 'cheatsheet'].forEach((v) => {
      const panel = $(`view-${v}`);
      if (panel) {
        panel.hidden = v !== viewName;
        panel.classList.toggle('is-active', v === viewName);
      }
    });

    const shell = $('appShell');
    const toggleBtn = $('sidebarToggleBtn');
    const isStudy = viewName === 'study';
    shell.classList.toggle('no-sidebar', !isStudy);
    toggleBtn.style.visibility = isStudy ? 'visible' : 'hidden';

    if (viewName === 'flashcards') {
      renderCurrentFlashcard();
    } else if (viewName === 'quiz') {
      renderQuiz();
    } else if (viewName === 'cheatsheet') {
      renderCheatSheet();
    }
  }

  function bindGlobalEvents() {
    // Top navigation tabs
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        setActiveView(btn.dataset.view);
      });
    });

    // Sidebar toggle
    $('sidebarToggleBtn').addEventListener('click', () => {
      state.sidebarOpen = !state.sidebarOpen;
      $('appShell').classList.toggle('sidebar-collapsed', !state.sidebarOpen);
      $('sidebarToggleBtn').setAttribute('aria-expanded', String(state.sidebarOpen));
    });

    // Study search & high-yield toggle
    $('studySearchInput').addEventListener('input', (e) => {
      state.studySearch = e.target.value.trim().toLowerCase();
      renderStudyModules();
    });

    $('highYieldToggle').addEventListener('change', (e) => {
      state.highYieldOnly = e.target.checked;
      renderStudyModules();
    });

    // Flashcards global language toggle
    $('flashcardLangGlobal').addEventListener('click', (e) => {
      const btn = e.target.closest('.lang-btn');
      if (!btn) return;
      state.fcGlobalLang = btn.dataset.lang;
      state.fcCardLangOverrides = {};
      writeStorage(STORAGE_KEYS.fcLang, state.fcGlobalLang);
      syncGlobalLangButtons();
      renderCurrentFlashcard();
    });

    // Flashcard search, toggles, shuffle
    $('fcSearchInput').addEventListener('input', (e) => {
      state.fcSearch = e.target.value.trim().toLowerCase();
      rebuildFlashcardDeck(false);
    });

    $('fcUnmasteredToggle').addEventListener('change', (e) => {
      state.fcUnmasteredOnly = e.target.checked;
      rebuildFlashcardDeck(false);
    });

    $('fcShuffleBtn').addEventListener('click', () => {
      rebuildFlashcardDeck(true);
    });

    $('fcResetMasteredBtn').addEventListener('click', () => {
      state.masteredCards.clear();
      writeStorage(STORAGE_KEYS.masteredCards, []);
      rebuildFlashcardDeck(false);
    });

    // Flashcard flip & navigation
    $('flashcard3D').addEventListener('click', (e) => {
      if (e.target.closest('.btn-card-lang')) return;
      flipFlashcard();
    });

    $('fcFlipBtn').addEventListener('click', flipFlashcard);
    $('fcPrevBtn').addEventListener('click', () => stepFlashcard(-1));
    $('fcNextBtn').addEventListener('click', () => stepFlashcard(1));
    $('fcMasterBtn').addEventListener('click', toggleCurrentCardMastered);

    $('fcCardLangBtnFront').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleCurrentCardLanguage();
    });
    $('fcCardLangBtnBack').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleCurrentCardLanguage();
    });

    // Glossary controls
    $('glossaryToggleBtn').addEventListener('click', () => {
      state.glossaryOpen = !state.glossaryOpen;
      $('glossaryBody').hidden = !state.glossaryOpen;
      $('glossaryToggleBtn').textContent = state.glossaryOpen ? 'Collapse Glossary' : 'Expand Glossary';
      $('glossaryToggleBtn').setAttribute('aria-expanded', String(state.glossaryOpen));
    });

    $('glossarySearchInput').addEventListener('input', (e) => {
      state.glossarySearch = e.target.value.trim().toLowerCase();
      renderGlossaryTable();
    });

    // Quiz mode tabs & action buttons
    document.querySelectorAll('.subtab-btn[data-quiz-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.quizMode = btn.dataset.quizMode;
        state.quizRetryWrongOnly = false;
        document.querySelectorAll('.subtab-btn[data-quiz-mode]').forEach((b) => {
          const active = b.dataset.quizMode === state.quizMode;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });
        renderQuiz();
      });
    });

    $('quizCheckAllBtn').addEventListener('click', checkAllFillInTheBlank);
    $('quizRetryWrongBtn').addEventListener('click', () => {
      state.quizRetryWrongOnly = !state.quizRetryWrongOnly;
      renderQuiz();
    });
    $('quizResetBtn').addEventListener('click', resetCurrentQuiz);

    // Cheat sheet filters
    $('csTypeFilter').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill-btn');
      if (!btn) return;
      state.csTypeFilter = btn.dataset.csType;
      $('csTypeFilter').querySelectorAll('.pill-btn').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
      renderCheatSheet();
    });

    $('csSearchInput').addEventListener('input', (e) => {
      state.csSearch = e.target.value.trim().toLowerCase();
      renderCheatSheet();
    });

    $('csPrintBtn').addEventListener('click', () => window.print());

    // Lightbox events
    $('figureLightbox').addEventListener('click', (e) => {
      if (e.target.dataset.closeLightbox === 'true') {
        closeLightbox();
      }
    });
    $('lightboxCloseBtn').addEventListener('click', closeLightbox);
    $('lightboxZoomIn').addEventListener('click', () => setLightboxZoom(state.lightboxZoom + 0.25));
    $('lightboxZoomOut').addEventListener('click', () => setLightboxZoom(state.lightboxZoom - 0.25));
    $('lightboxZoomReset').addEventListener('click', () => setLightboxZoom(1));
    $('lightboxPrevBtn').addEventListener('click', () => stepLightbox(-1));
    $('lightboxNextBtn').addEventListener('click', () => stepLightbox(1));

    // Keyboard shortcuts
    document.addEventListener('keydown', handleKeyDown);
  }

  function handleKeyDown(e) {
    // Lightbox shortcuts take precedence
    if (!$('figureLightbox').hidden) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeLightbox();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepLightbox(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepLightbox(1);
      }
      return;
    }

    if (state.activeView !== 'flashcards') return;
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault();
      flipFlashcard();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepFlashcard(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepFlashcard(1);
    } else if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      toggleCurrentCardMastered();
    } else if (e.key === 'l' || e.key === 'L') {
      e.preventDefault();
      toggleCurrentCardLanguage();
    }
  }

  /* ---------- Study Guide Rendering ---------- */

  function renderRoadmap() {
    const track = $('roadmapTrack');
    track.innerHTML = state.modules
      .map(
        (mod) => `
      <a class="roadmap-step" href="#module-${escapeHtml(mod.id)}" style="--mod-accent: ${escapeHtml(mod.themeColor || '#1d4ed8')}">
        <div class="roadmap-step-top">
          <span>Module ${escapeHtml(mod.order)}</span>
          <span>${escapeHtml(mod.week)}</span>
        </div>
        <div class="roadmap-step-title">${escapeHtml(mod.shortTitle || mod.title)}</div>
        <div class="roadmap-step-prof">${escapeHtml(mod.professor)}</div>
      </a>`
      )
      .join('');
  }

  function renderStudySidebar() {
    const list = $('sidebarModuleList');
    list.innerHTML = state.modules
      .map((mod) => {
        const checked = state.completedModules.has(mod.id) ? 'checked' : '';
        const secLinks = (mod.sections || [])
          .map(
            (sec) =>
              `<a class="sidebar-sec-link" href="#sec-${escapeHtml(mod.id)}-${escapeHtml(sec.id)}">${escapeHtml(
                sec.heading
              )}</a>`
          )
          .join('');
        return `
        <div class="sidebar-mod-group" style="--mod-accent: ${escapeHtml(mod.themeColor || '#1d4ed8')}">
          <div class="sidebar-mod-head">
            <input
              type="checkbox"
              class="sidebar-mod-check"
              data-mod-complete="${escapeHtml(mod.id)}"
              aria-label="Mark ${escapeHtml(mod.shortTitle)} completed"
              ${checked}
            />
            <a class="sidebar-mod-link" href="#module-${escapeHtml(mod.id)}">
              <span class="sidebar-mod-meta">${escapeHtml(getModuleLabel(mod))}</span>
              <span class="sidebar-mod-title">${escapeHtml(mod.shortTitle || mod.title)}</span>
            </a>
            <button type="button" class="sidebar-mod-toggle" aria-label="Toggle sections" data-sec-toggle="${escapeHtml(
              mod.id
            )}">▾</button>
          </div>
          <div class="sidebar-sections" id="sidebar-secs-${escapeHtml(mod.id)}">
            ${secLinks}
          </div>
        </div>`;
      })
      .join('');

    list.querySelectorAll('.sidebar-mod-check').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        toggleModuleCompletion(e.target.dataset.modComplete, e.target.checked);
      });
    });

    list.querySelectorAll('.sidebar-mod-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const box = $(`sidebar-secs-${btn.dataset.secToggle}`);
        if (!box) return;
        const collapsed = box.classList.toggle('is-collapsed');
        btn.textContent = collapsed ? '▸' : '▾';
      });
    });

    updateSidebarProgress();
  }

  function updateSidebarProgress() {
    const total = state.modules.length;
    const done = state.modules.filter((m) => state.completedModules.has(m.id)).length;
    $('sidebarProgressText').textContent = `${done} / ${total}`;
    const pct = total ? Math.round((done / total) * 100) : 0;
    $('sidebarProgressFill').style.width = `${pct}%`;
  }

  function toggleModuleCompletion(modId, isDone) {
    if (isDone) state.completedModules.add(modId);
    else state.completedModules.delete(modId);

    writeStorage(STORAGE_KEYS.completedModules, Array.from(state.completedModules));
    updateSidebarProgress();

    document.querySelectorAll(`[data-mod-complete="${modId}"]`).forEach((cb) => {
      cb.checked = isDone;
    });
  }

  function renderStudyModules() {
    const container = $('studyModulesContainer');
    const banner = $('studyFilterBanner');
    const query = state.studySearch;
    const hyOnly = state.highYieldOnly;

    if (query || hyOnly) {
      const parts = [];
      if (hyOnly) parts.push('High-Yield Only active');
      if (query) parts.push(`Search: "${query}"`);
      banner.hidden = false;
      banner.innerHTML = `
        <span>Filtering Study Guide (${escapeHtml(parts.join(' · '))})</span>
        <button type="button" id="clearStudyFiltersBtn" class="btn-secondary btn-sm">Clear Filters</button>
      `;
      $('clearStudyFiltersBtn').addEventListener('click', () => {
        state.studySearch = '';
        state.highYieldOnly = false;
        $('studySearchInput').value = '';
        $('highYieldToggle').checked = false;
        renderStudyModules();
      });
    } else {
      banner.hidden = true;
    }

    const renderedCards = [];

    state.modules.forEach((mod) => {
      const modTextMatches =
        !query ||
        [mod.title, mod.shortTitle, mod.overview, mod.professor, ...(mod.bigPictureFlow || [])]
          .join(' ')
          .toLowerCase()
          .includes(query);

      const sectionsHtml = (mod.sections || [])
        .map((sec) => renderSectionHtml(mod, sec, query, hyOnly, modTextMatches))
        .filter(Boolean)
        .join('');

      if (!sectionsHtml && query) return;

      const flowHtml = (mod.bigPictureFlow || [])
        .map((step, idx) => {
          const arrow = idx < mod.bigPictureFlow.length - 1 ? '<span class="flow-arrow" aria-hidden="true">→</span>' : '';
          return `<span class="flow-pill">${escapeHtml(step)}</span>${arrow}`;
        })
        .join('');

      const checked = state.completedModules.has(mod.id) ? 'checked' : '';
      const fitbCount = (mod.fillInTheBlank || []).length;
      const mcqCount = (mod.mcq || []).length;
      const fcCount = (mod.flashcards || []).length;

      renderedCards.push(`
        <article
          id="module-${escapeHtml(mod.id)}"
          class="module-card"
          style="--mod-accent: ${escapeHtml(mod.themeColor || '#1d4ed8')}"
        >
          <header class="module-banner">
            <div class="module-banner-top">
              <div>
                <div class="module-meta-pills">
                  <span class="mod-week-pill">Module ${escapeHtml(mod.order)} · ${escapeHtml(mod.week)}</span>
                  <span class="mod-prof-pill">${escapeHtml(mod.professor)}</span>
                  <span class="mod-source-pill">${escapeHtml(mod.sourceFile)}</span>
                </div>
                <h2 class="module-title">${escapeHtml(mod.title)}</h2>
              </div>
              <label class="module-complete-label">
                <input
                  type="checkbox"
                  data-mod-complete="${escapeHtml(mod.id)}"
                  ${checked}
                />
                <span>Completed</span>
              </label>
            </div>
            <p class="module-overview">${escapeHtml(mod.overview)}</p>
            ${flowHtml ? `<div class="flow-strip" aria-label="Module big-picture flow">${flowHtml}</div>` : ''}
          </header>

          <div class="module-sections">
            ${sectionsHtml || '<p class="muted-text">No high-yield items match the active filter in this module.</p>'}
          </div>

          <footer class="module-quick-footer">
            <div class="module-quick-stats">
              Module Practice: ${fitbCount} Fill-in-the-Blank · ${mcqCount} MCQ · ${fcCount} Flashcards
            </div>
            <div class="module-quick-actions">
              <button type="button" class="btn-secondary btn-sm" data-jump-fc="${escapeHtml(mod.id)}">
                Study M${escapeHtml(mod.order)} Flashcards
              </button>
              <button type="button" class="btn-primary btn-sm" data-jump-quiz="${escapeHtml(mod.id)}">
                Quick Check Quiz →
              </button>
            </div>
          </footer>
        </article>
      `);
    });

    container.innerHTML =
      renderedCards.join('') ||
      `<div class="empty-state-card"><h3>No matching study sections</h3><p class="muted-text">Try clearing your search or toggling off High-Yield Only.</p></div>`;

    // Bind module checkboxes & jump buttons & figure zoom
    container.querySelectorAll('[data-mod-complete]').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        toggleModuleCompletion(e.target.dataset.modComplete, e.target.checked);
      });
    });

    container.querySelectorAll('[data-jump-fc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.fcModuleFilter = btn.dataset.jumpFc;
        syncPillGroup('fcModuleFilter', state.fcModuleFilter);
        rebuildFlashcardDeck(false);
        setActiveView('flashcards');
      });
    });

    container.querySelectorAll('[data-jump-quiz]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.quizModuleFilter = btn.dataset.jumpQuiz;
        state.quizRetryWrongOnly = false;
        syncPillGroup('quizModuleFilter', state.quizModuleFilter);
        setActiveView('quiz');
      });
    });

    container.querySelectorAll('[data-figure-src]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openLightboxBySrc(btn.dataset.figureSrc);
      });
    });
  }

  function renderSectionHtml(mod, sec, query, hyOnly, modTextMatches) {
    const allPoints = sec.keyPoints || [];
    const filteredPoints = allPoints.filter((kp) => {
      if (hyOnly && !kp.highYield) return false;
      if (!query || modTextMatches) return true;
      return `${kp.label} ${kp.detail}`.toLowerCase().includes(query);
    });

    const alerts = (sec.examAlerts || []).filter((al) => {
      if (!query || modTextMatches) return true;
      return `${al.title} ${al.content}`.toLowerCase().includes(query);
    });

    const tables = Array.isArray(sec.comparisonTables) && sec.comparisonTables.length
      ? sec.comparisonTables
      : sec.comparisonTable
      ? [sec.comparisonTable]
      : [];

    const secBlob = [
      sec.heading,
      sec.summary,
      ...tables.map((t) => `${t.caption || ''} ${(t.rows || []).flat().join(' ')}`),
      ...(sec.figures || []).map((f) => f.caption),
    ]
      .join(' ')
      .toLowerCase();

    const secMatchesQuery = !query || modTextMatches || secBlob.includes(query);

    if (hyOnly && filteredPoints.length === 0 && alerts.length === 0) {
      return '';
    }
    if (query && !secMatchesQuery && filteredPoints.length === 0 && alerts.length === 0) {
      return '';
    }

    const kpHtml = filteredPoints
      .map(
        (kp) => `
      <li class="keypoint-item ${kp.highYield ? 'is-high-yield' : ''}">
        ${
          kp.label || kp.highYield
            ? `<div class="keypoint-head">
                ${kp.label ? `<span class="keypoint-label">${escapeHtml(kp.label)}</span>` : ''}
                ${kp.highYield ? '<span class="hy-badge">High-Yield</span>' : ''}
              </div>`
            : ''
        }
        <div class="keypoint-detail">${escapeHtml(kp.detail)}</div>
      </li>`
      )
      .join('');

    const tableHtml = !hyOnly && tables.length ? tables.map((t) => renderComparisonTable(t)).join('') : '';
    const figsHtml = !hyOnly && sec.figures && sec.figures.length ? renderFiguresGrid(sec.figures) : '';
    const alertsHtml = alerts.length
      ? `<div class="alerts-stack">${alerts.map((al) => renderExamAlertHtml(al)).join('')}</div>`
      : '';

    return `
      <section id="sec-${escapeHtml(mod.id)}-${escapeHtml(sec.id)}" class="study-section">
        <div class="section-head">
          <h3 class="section-heading">${escapeHtml(sec.heading)}</h3>
          ${sec.slideRange ? `<span class="slide-badge">${escapeHtml(sec.slideRange)}</span>` : ''}
        </div>
        <p class="section-summary">${escapeHtml(sec.summary)}</p>
        ${kpHtml ? `<ul class="keypoints-list">${kpHtml}</ul>` : ''}
        ${tableHtml}
        ${figsHtml}
        ${alertsHtml}
      </section>
    `;
  }

  function renderComparisonTable(tbl) {
    const headers = (tbl.headers || []).map((h) => `<th>${escapeHtml(h)}</th>`).join('');
    const rows = (tbl.rows || [])
      .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
      .join('');
    return `
      <div class="table-wrap">
        ${tbl.caption ? `<div class="table-caption">${escapeHtml(tbl.caption)}</div>` : ''}
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr>${headers}</tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderFiguresGrid(figures) {
    return `
      <div class="figures-grid">
        ${figures
          .map(
            (fig) => `
          <figure class="figure-card">
            <button type="button" class="figure-thumb-btn" data-figure-src="${escapeHtml(fig.src)}" title="Click to zoom">
              <img src="${escapeHtml(fig.src)}" alt="${escapeHtml(fig.caption)}" loading="lazy" />
            </button>
            <figcaption class="figure-caption">
              ${fig.slide ? `<span class="figure-slide-tag">${escapeHtml(fig.slide)}</span>` : ''}
              <span>${escapeHtml(fig.caption)}</span>
            </figcaption>
          </figure>`
          )
          .join('')}
      </div>
    `;
  }

  function renderExamAlertHtml(al) {
    const meta = ALERT_META[al.type] || ALERT_META['must-know'];
    return `
      <div class="exam-alert ${meta.badgeClass}">
        <div class="alert-head">
          <span class="alert-type-pill">${escapeHtml(meta.label)}</span>
          <span class="alert-title">${escapeHtml(al.title)}</span>
        </div>
        <div class="alert-content">${escapeHtml(al.content)}</div>
      </div>
    `;
  }

  /* ---------- Shared Module Filter Pills ---------- */

  function renderModuleFilterPills() {
    const buildPills = (containerId, activeId, onChange) => {
      const container = $(containerId);
      if (!container) return;
      const allLabel = containerId === 'quizModuleFilter' ? 'All Modules — Mixed Final Exam' : 'All Modules';
      const pills = [
        `<button type="button" class="pill-btn ${activeId === 'all' ? 'is-active' : ''}" data-mod-id="all">${allLabel}</button>`,
        ...state.modules.map(
          (m) =>
            `<button type="button" class="pill-btn ${activeId === m.id ? 'is-active' : ''}" data-mod-id="${escapeHtml(
              m.id
            )}">M${escapeHtml(m.order)}: ${escapeHtml(m.shortTitle)}</button>`
        ),
      ];
      container.innerHTML = pills.join('');
      container.addEventListener('click', (e) => {
        const btn = e.target.closest('.pill-btn');
        if (!btn) return;
        syncPillGroup(containerId, btn.dataset.modId);
        onChange(btn.dataset.modId);
      });
    };

    buildPills('fcModuleFilter', state.fcModuleFilter, (id) => {
      state.fcModuleFilter = id;
      rebuildFlashcardDeck(false);
    });

    buildPills('glossaryModuleFilter', state.glossaryModuleFilter, (id) => {
      state.glossaryModuleFilter = id;
      renderGlossaryTable();
    });

    buildPills('quizModuleFilter', state.quizModuleFilter, (id) => {
      state.quizModuleFilter = id;
      state.quizRetryWrongOnly = false;
      renderQuiz();
    });

    buildPills('csModuleFilter', state.csModuleFilter, (id) => {
      state.csModuleFilter = id;
      renderCheatSheet();
    });
  }

  function syncPillGroup(containerId, activeModId) {
    const container = $(containerId);
    if (!container) return;
    container.querySelectorAll('.pill-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.modId === activeModId);
    });
  }

  /* ---------- Flashcards (EN/VI) ---------- */

  function syncGlobalLangButtons() {
    $('flashcardLangGlobal')
      .querySelectorAll('.lang-btn')
      .forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.lang === state.fcGlobalLang);
      });
  }

  function getAllFlashcardsWithMeta() {
    const items = [];
    state.modules.forEach((mod) => {
      (mod.flashcards || []).forEach((card) => {
        items.push({
          ...card,
          moduleId: mod.id,
          moduleOrder: mod.order,
          moduleLabel: getModuleLabel(mod),
          themeColor: mod.themeColor || '#1d4ed8',
        });
      });
    });
    return items;
  }

  function rebuildFlashcardDeck(shuffle) {
    const allCards = getAllFlashcardsWithMeta();
    let filtered = allCards.filter((c) => {
      if (state.fcModuleFilter !== 'all' && c.moduleId !== state.fcModuleFilter) return false;
      if (state.fcUnmasteredOnly && state.masteredCards.has(c.id)) return false;
      if (state.fcSearch) {
        const hay = [
          c.term,
          c.category,
          c.en && c.en.definition,
          c.en && c.en.example,
          c.vi && c.vi.termVi,
          c.vi && c.vi.definition,
          c.vi && c.vi.example,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(state.fcSearch)) return false;
      }
      return true;
    });

    if (shuffle) {
      filtered = shuffleArray(filtered);
    }

    state.fcDeck = filtered;
    state.fcIndex = 0;
    state.fcFlipped = false;
    $('flashcard3D').classList.remove('is-flipped');

    updateFlashcardProgress(allCards);
    renderCurrentFlashcard();
  }

  function updateFlashcardProgress(allCardsInput) {
    const allCards = allCardsInput || getAllFlashcardsWithMeta();
    const scoped =
      state.fcModuleFilter === 'all' ? allCards : allCards.filter((c) => c.moduleId === state.fcModuleFilter);
    const total = scoped.length;
    const mastered = scoped.filter((c) => state.masteredCards.has(c.id)).length;
    $('fcProgressLabel').textContent = `${mastered} / ${total} Mastered`;
    const pct = total ? Math.round((mastered / total) * 100) : 0;
    $('fcProgressFill').style.width = `${pct}%`;
  }

  function getEffectiveCardLang(cardId) {
    return state.fcCardLangOverrides[cardId] || state.fcGlobalLang;
  }

  function toggleCurrentCardLanguage() {
    if (state.fcDeck.length === 0) return;
    const card = state.fcDeck[state.fcIndex];
    const cur = getEffectiveCardLang(card.id);
    const next = cur === 'vi' ? 'en' : 'vi';
    state.fcCardLangOverrides[card.id] = next;
    renderCurrentFlashcard();
  }

  function renderCurrentFlashcard() {
    const stage = $('fcStage');
    const empty = $('fcEmptyNotice');
    const controls = document.querySelector('.fc-controls');

    if (state.fcDeck.length === 0) {
      stage.hidden = true;
      controls.hidden = true;
      empty.hidden = false;
      $('fcPositionLabel').textContent = 'Card 0 of 0';
      return;
    }

    stage.hidden = false;
    controls.hidden = false;
    empty.hidden = true;

    const card = state.fcDeck[state.fcIndex];
    const lang = getEffectiveCardLang(card.id);
    const isMastered = state.masteredCards.has(card.id);

    $('fcPositionLabel').textContent = `Card ${state.fcIndex + 1} of ${state.fcDeck.length}`;
    $('fcFrontModuleBadge').textContent = card.moduleLabel;
    $('fcBackModuleBadge').textContent = card.moduleLabel;
    $('fcFrontCatBadge').textContent = card.category || 'Concept';
    $('fcFrontMasteredBadge').hidden = !isMastered;

    const langBtnLabel =
      lang === 'en' ? 'EN · Switch to VI' : lang === 'vi' ? 'VI · Switch to EN' : 'EN+VI · Switch to VI';
    $('fcCardLangBtnFront').textContent = langBtnLabel;
    $('fcCardLangBtnBack').textContent = langBtnLabel;

    // Front face
    const termEn = card.term || '';
    const termVi = (card.vi && card.vi.termVi) || '';
    if (lang === 'en') {
      $('fcFrontTerm').textContent = termEn;
      $('fcFrontTermVi').textContent = '';
      $('fcFrontTermVi').hidden = true;
    } else if (lang === 'vi') {
      $('fcFrontTerm').textContent = termVi || termEn;
      $('fcFrontTermVi').textContent = termVi && termEn ? termEn : '';
      $('fcFrontTermVi').hidden = !(termVi && termEn);
    } else {
      $('fcFrontTerm').textContent = termEn;
      $('fcFrontTermVi').textContent = termVi;
      $('fcFrontTermVi').hidden = !termVi;
    }

    // Back face
    $('fcBackTermSmall').textContent = lang === 'vi' && termVi ? `${termVi} (${termEn})` : termEn;
    const blocks = [];
    if (lang === 'en' || lang === 'both') {
      blocks.push(`
        <div class="fc-lang-block">
          <span class="fc-lang-tag">English</span>
          <p class="fc-def">${escapeHtml(card.en && card.en.definition)}</p>
          ${
            card.en && card.en.example
              ? `<p class="fc-example"><strong>Example / Tip:</strong> ${escapeHtml(card.en.example)}</p>`
              : ''
          }
        </div>
      `);
    }
    if (lang === 'vi' || lang === 'both') {
      blocks.push(`
        <div class="fc-lang-block is-vi">
          <span class="fc-lang-tag">Tiếng Việt${termVi ? ` · ${escapeHtml(termVi)}` : ''}</span>
          <p class="fc-def">${escapeHtml(card.vi && card.vi.definition)}</p>
          ${
            card.vi && card.vi.example
              ? `<p class="fc-example"><strong>Ví dụ / Lưu ý thi:</strong> ${escapeHtml(card.vi.example)}</p>`
              : ''
          }
        </div>
      `);
    }
    $('fcBackBody').innerHTML = blocks.join('');

    const masterBtn = $('fcMasterBtn');
    masterBtn.classList.toggle('is-mastered', isMastered);
    masterBtn.textContent = isMastered ? 'Mastered ✓' : 'Mark Mastered';
  }

  function flipFlashcard() {
    if (state.fcDeck.length === 0) return;
    state.fcFlipped = !state.fcFlipped;
    $('flashcard3D').classList.toggle('is-flipped', state.fcFlipped);
  }

  function stepFlashcard(delta) {
    if (state.fcDeck.length === 0) return;
    state.fcIndex = (state.fcIndex + delta + state.fcDeck.length) % state.fcDeck.length;
    state.fcFlipped = false;
    $('flashcard3D').classList.remove('is-flipped');
    renderCurrentFlashcard();
  }

  function toggleCurrentCardMastered() {
    if (state.fcDeck.length === 0) return;
    const card = state.fcDeck[state.fcIndex];
    if (state.masteredCards.has(card.id)) {
      state.masteredCards.delete(card.id);
    } else {
      state.masteredCards.add(card.id);
    }
    writeStorage(STORAGE_KEYS.masteredCards, Array.from(state.masteredCards));
    updateFlashcardProgress();

    if (state.fcUnmasteredOnly && state.masteredCards.has(card.id)) {
      const prevIdx = state.fcIndex;
      rebuildFlashcardDeck(false);
      if (state.fcDeck.length > 0) {
        state.fcIndex = Math.min(prevIdx, state.fcDeck.length - 1);
      }
    }
    renderCurrentFlashcard();
  }

  function renderGlossaryTable() {
    const tbody = $('glossaryTableBody');
    const allCards = getAllFlashcardsWithMeta();
    const rows = allCards.filter((c) => {
      if (state.glossaryModuleFilter !== 'all' && c.moduleId !== state.glossaryModuleFilter) return false;
      if (!state.glossarySearch) return true;
      const hay = [
        c.term,
        c.category,
        c.en && c.en.definition,
        c.en && c.en.example,
        c.vi && c.vi.termVi,
        c.vi && c.vi.definition,
        c.vi && c.vi.example,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(state.glossarySearch);
    });

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted-text">No glossary terms match your filter.</td></tr>';
      return;
    }

    tbody.innerHTML = rows
      .map(
        (c) => `
      <tr>
        <td><span class="badge-pill">M${escapeHtml(c.moduleOrder)}</span></td>
        <td><strong>${escapeHtml(c.term)}</strong><br><span class="muted-text">${escapeHtml(c.category)}</span></td>
        <td><strong>${escapeHtml((c.vi && c.vi.termVi) || '')}</strong></td>
        <td>
          <div>${escapeHtml((c.en && c.en.definition) || '')}</div>
          <div class="muted-text" style="margin-top:4px;">${escapeHtml((c.vi && c.vi.definition) || '')}</div>
        </td>
        <td>
          <div>${escapeHtml((c.en && c.en.example) || '')}</div>
          <div class="muted-text" style="margin-top:4px;">${escapeHtml((c.vi && c.vi.example) || '')}</div>
        </td>
      </tr>`
      )
      .join('');
  }

  /* ---------- Practice Quiz (FITB & MCQ) ---------- */

  function getScopedQuestions(type) {
    const list = [];
    state.modules.forEach((mod) => {
      if (state.quizModuleFilter !== 'all' && mod.id !== state.quizModuleFilter) return;
      const items = type === 'fitb' ? mod.fillInTheBlank || [] : mod.mcq || [];
      items.forEach((q) => {
        list.push({
          ...q,
          moduleId: mod.id,
          moduleOrder: mod.order,
          moduleLabel: getModuleLabel(mod),
        });
      });
    });
    return list;
  }

  function renderQuiz() {
    const isFitb = state.quizMode === 'fitb';
    $('quizCheckAllBtn').hidden = !isFitb;

    if (isFitb) {
      renderFitbQuiz();
    } else {
      renderMcqQuiz();
    }
  }

  function renderFitbQuiz() {
    let questions = getScopedQuestions('fitb');
    const wrongCount = questions.filter((q) => {
      const r = state.fitbResults[q.id];
      return r && r.checked && !r.allCorrect;
    }).length;

    const retryBtn = $('quizRetryWrongBtn');
    retryBtn.hidden = wrongCount === 0 && !state.quizRetryWrongOnly;
    retryBtn.textContent = state.quizRetryWrongOnly ? 'Show All Questions' : `Retry Wrong (${wrongCount})`;

    if (state.quizRetryWrongOnly) {
      questions = questions.filter((q) => {
        const r = state.fitbResults[q.id];
        return r && r.checked && !r.allCorrect;
      });
    }

    const container = $('quizQuestionsContainer');
    if (questions.length === 0) {
      container.innerHTML = '<div class="empty-inline-notice">No Fill-in-the-Blank questions in this view.</div>';
      updateQuizScore();
      return;
    }

    container.innerHTML = questions
      .map((q, idx) => {
        const res = state.fitbResults[q.id] || {
          inputs: new Array((q.blanks || []).length).fill(''),
          checked: false,
          revealed: false,
          allCorrect: false,
          showHint: false,
        };

        const parts = String(q.sentence || '').split('_____');
        let sentenceHtml = '';
        parts.forEach((part, pIdx) => {
          sentenceHtml += escapeHtml(part);
          if (pIdx < parts.length - 1) {
            const val = res.inputs[pIdx] || '';
            let cls = 'fitb-input';
            if (res.checked) {
              const accepted = (q.acceptedAnswers[pIdx] || []).map(normalizeAnswer);
              cls += accepted.includes(normalizeAnswer(val)) ? ' is-correct' : ' is-wrong';
            }
            sentenceHtml += `<input
              type="text"
              class="${cls}"
              data-fitb-input="${escapeHtml(q.id)}"
              data-blank-idx="${pIdx}"
              value="${escapeHtml(val)}"
              aria-label="Blank ${pIdx + 1}"
              placeholder="Blank ${pIdx + 1}"
            />`;
          }
        });

        const showExp = res.checked || res.revealed;
        const answersText = (q.blanks || []).join(' / ');

        return `
        <article class="quiz-card" data-fitb-card="${escapeHtml(q.id)}">
          <div class="quiz-card-head">
            <span class="quiz-q-num">Question ${idx + 1} · Fill-in-the-Blank</span>
            <span class="badge-pill">${escapeHtml(q.moduleLabel)}</span>
          </div>
          <p class="fitb-sentence">${sentenceHtml}</p>
          <div class="fitb-actions">
            <button type="button" class="btn-primary btn-sm" data-fitb-check="${escapeHtml(q.id)}">Check Answer</button>
            <button type="button" class="btn-secondary btn-sm" data-fitb-hint="${escapeHtml(q.id)}">Hint</button>
            <button type="button" class="btn-ghost btn-sm" data-fitb-reveal="${escapeHtml(q.id)}">Reveal Answer</button>
          </div>
          ${res.showHint && q.hint ? `<div class="fitb-hint-box"><strong>Hint:</strong> ${escapeHtml(q.hint)}</div>` : ''}
          ${
            showExp
              ? `<div class="quiz-explanation">
                  <div><strong>Answer:</strong> ${escapeHtml(answersText)}</div>
                  ${q.explanation ? `<div style="margin-top:4px;">${escapeHtml(q.explanation)}</div>` : ''}
                </div>`
              : ''
          }
        </article>
      `;
      })
      .join('');

    container.querySelectorAll('[data-fitb-input]').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const qId = e.target.dataset.fitbInput;
        const bIdx = Number(e.target.dataset.blankIdx);
        const existing = state.fitbResults[qId] || {
          inputs: [],
          checked: false,
          revealed: false,
          allCorrect: false,
          showHint: false,
        };
        existing.inputs[bIdx] = e.target.value;
        existing.checked = false;
        state.fitbResults[qId] = existing;
      });
    });

    container.querySelectorAll('[data-fitb-check]').forEach((btn) => {
      btn.addEventListener('click', () => {
        evaluateFitbQuestion(btn.dataset.fitbCheck, questions);
        renderFitbQuiz();
      });
    });

    container.querySelectorAll('[data-fitb-hint]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qId = btn.dataset.fitbHint;
        const q = questions.find((item) => item.id === qId);
        const existing = state.fitbResults[qId] || {
          inputs: new Array((q.blanks || []).length).fill(''),
          checked: false,
          revealed: false,
          allCorrect: false,
          showHint: false,
        };
        existing.showHint = !existing.showHint;
        state.fitbResults[qId] = existing;
        renderFitbQuiz();
      });
    });

    container.querySelectorAll('[data-fitb-reveal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qId = btn.dataset.fitbReveal;
        const q = questions.find((item) => item.id === qId);
        if (!q) return;
        const existing = state.fitbResults[qId] || { inputs: [], checked: false, revealed: false, allCorrect: false, showHint: false };
        existing.inputs = (q.blanks || []).slice();
        existing.revealed = true;
        existing.checked = false;
        state.fitbResults[qId] = existing;
        renderFitbQuiz();
      });
    });

    updateQuizScore();
  }

  function evaluateFitbQuestion(qId, questions) {
    const q = questions.find((item) => item.id === qId);
    if (!q) return;
    const existing = state.fitbResults[qId] || {
      inputs: new Array((q.blanks || []).length).fill(''),
      checked: false,
      revealed: false,
      allCorrect: false,
      showHint: false,
    };
    const allOk = (q.acceptedAnswers || []).every((acceptedList, idx) => {
      const userVal = normalizeAnswer(existing.inputs[idx] || '');
      return acceptedList.map(normalizeAnswer).includes(userVal);
    });
    existing.checked = true;
    existing.allCorrect = allOk;
    state.fitbResults[qId] = existing;
  }

  function checkAllFillInTheBlank() {
    const questions = getScopedQuestions('fitb');
    questions.forEach((q) => evaluateFitbQuestion(q.id, questions));
    renderFitbQuiz();
  }

  function renderMcqQuiz() {
    let questions = getScopedQuestions('mcq');
    const wrongCount = questions.filter((q) => {
      const r = state.mcqResults[q.id];
      return r !== undefined && r.selected !== q.answerIndex;
    }).length;

    const retryBtn = $('quizRetryWrongBtn');
    retryBtn.hidden = wrongCount === 0 && !state.quizRetryWrongOnly;
    retryBtn.textContent = state.quizRetryWrongOnly ? 'Show All Questions' : `Retry Wrong (${wrongCount})`;

    if (state.quizRetryWrongOnly) {
      questions = questions.filter((q) => {
        const r = state.mcqResults[q.id];
        return r !== undefined && r.selected !== q.answerIndex;
      });
    }

    const container = $('quizQuestionsContainer');
    if (questions.length === 0) {
      container.innerHTML = '<div class="empty-inline-notice">No Multiple Choice questions in this view.</div>';
      updateQuizScore();
      return;
    }

    const letters = ['A', 'B', 'C', 'D'];
    container.innerHTML = questions
      .map((q, idx) => {
        const res = state.mcqResults[q.id];
        const answered = res !== undefined;
        const optionsHtml = (q.options || [])
          .map((opt, optIdx) => {
            let cls = 'mcq-option-btn';
            if (answered) {
              if (optIdx === q.answerIndex) cls += ' is-correct';
              else if (optIdx === res.selected) cls += ' is-wrong';
            }
            return `
            <button
              type="button"
              class="${cls}"
              data-mcq-q="${escapeHtml(q.id)}"
              data-mcq-opt="${optIdx}"
              ${answered ? 'disabled' : ''}
            >
              <span class="mcq-letter">${letters[optIdx] || optIdx + 1}.</span>
              <span>${escapeHtml(opt)}</span>
            </button>`;
          })
          .join('');

        return `
        <article class="quiz-card">
          <div class="quiz-card-head">
            <span class="quiz-q-num">Question ${idx + 1} · Multiple Choice</span>
            <span class="badge-pill">${escapeHtml(q.moduleLabel)}</span>
          </div>
          <p class="mcq-question">${escapeHtml(q.question)}</p>
          <div class="mcq-options">${optionsHtml}</div>
          ${
            answered && q.explanation
              ? `<div class="quiz-explanation"><strong>Rationale:</strong> ${escapeHtml(q.explanation)}</div>`
              : ''
          }
        </article>
      `;
      })
      .join('');

    container.querySelectorAll('[data-mcq-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qId = btn.dataset.mcqQ;
        const optIdx = Number(btn.dataset.mcqOpt);
        state.mcqResults[qId] = { selected: optIdx };
        renderMcqQuiz();
      });
    });

    updateQuizScore();
  }

  function updateQuizScore() {
    const isFitb = state.quizMode === 'fitb';
    const questions = getScopedQuestions(state.quizMode);
    let answered = 0;
    let correct = 0;
    questions.forEach((q) => {
      if (isFitb) {
        const r = state.fitbResults[q.id];
        if (r && r.checked) {
          answered += 1;
          if (r.allCorrect) correct += 1;
        }
      } else {
        const r = state.mcqResults[q.id];
        if (r !== undefined) {
          answered += 1;
          if (r.selected === q.answerIndex) correct += 1;
        }
      }
    });
    $('quizScoreStats').textContent = `Score: ${correct} / ${questions.length} (${answered} checked)`;
  }

  function resetCurrentQuiz() {
    const questions = getScopedQuestions(state.quizMode);
    questions.forEach((q) => {
      if (state.quizMode === 'fitb') delete state.fitbResults[q.id];
      else delete state.mcqResults[q.id];
    });
    state.quizRetryWrongOnly = false;
    renderQuiz();
  }

  /* ---------- Exam Cheat Sheet ---------- */

  function renderCheatSheet() {
    const items = [];
    state.modules.forEach((mod) => {
      if (state.csModuleFilter !== 'all' && mod.id !== state.csModuleFilter) return;
      (mod.sections || []).forEach((sec) => {
        (sec.examAlerts || []).forEach((al) => {
          items.push({
            kind: al.type,
            title: al.title,
            content: al.content,
            moduleLabel: getModuleLabel(mod),
            sectionHeading: sec.heading,
          });
        });
        (sec.keyPoints || []).forEach((kp) => {
          if (kp.highYield) {
            items.push({
              kind: 'high-yield-point',
              title: kp.label,
              content: kp.detail,
              moduleLabel: getModuleLabel(mod),
              sectionHeading: sec.heading,
            });
          }
        });
      });
    });

    const filtered = items.filter((item) => {
      if (state.csTypeFilter !== 'all' && item.kind !== state.csTypeFilter) return false;
      if (state.csSearch) {
        const hay = `${item.title} ${item.content} ${item.sectionHeading} ${item.moduleLabel}`.toLowerCase();
        if (!hay.includes(state.csSearch)) return false;
      }
      return true;
    });

    const container = $('csContainer');
    if (filtered.length === 0) {
      container.innerHTML = '<div class="empty-inline-notice">No cheat sheet items match your current filter.</div>';
      return;
    }

    container.innerHTML = filtered
      .map((item) => {
        if (item.kind === 'high-yield-point') {
          return `
          <article class="cs-card keypoint-item is-high-yield">
            <div class="cs-card-meta">
              <span>${escapeHtml(item.moduleLabel)}</span>
              <span class="hy-badge">High-Yield Point</span>
            </div>
            <div class="keypoint-label">${escapeHtml(item.title)}</div>
            <div class="keypoint-detail">${escapeHtml(item.content)}</div>
          </article>`;
        }
        const meta = ALERT_META[item.kind] || ALERT_META['must-know'];
        return `
          <article class="cs-card exam-alert ${meta.badgeClass}">
            <div class="cs-card-meta">
              <span>${escapeHtml(item.moduleLabel)} · ${escapeHtml(item.sectionHeading)}</span>
              <span class="alert-type-pill">${escapeHtml(meta.label)}</span>
            </div>
            <div class="alert-title">${escapeHtml(item.title)}</div>
            <div class="alert-content">${escapeHtml(item.content)}</div>
          </article>`;
      })
      .join('');
  }

  /* ---------- Figure Lightbox ---------- */

  function openLightboxBySrc(src) {
    const idx = state.allFigures.findIndex((f) => f.src === src);
    if (idx === -1) return;
    state.lightboxIndex = idx;
    state.lightboxZoom = 1;
    renderLightbox();
    $('figureLightbox').hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeLightbox() {
    $('figureLightbox').hidden = true;
    document.body.style.overflow = '';
  }

  function stepLightbox(delta) {
    if (state.allFigures.length === 0) return;
    state.lightboxIndex = (state.lightboxIndex + delta + state.allFigures.length) % state.allFigures.length;
    state.lightboxZoom = 1;
    renderLightbox();
  }

  function setLightboxZoom(val) {
    const clamped = Math.max(0.5, Math.min(3, val));
    state.lightboxZoom = clamped;
    $('lightboxImg').style.transform = `scale(${clamped})`;
    $('lightboxZoomLevel').textContent = `${Math.round(clamped * 100)}%`;
  }

  function renderLightbox() {
    const fig = state.allFigures[state.lightboxIndex];
    if (!fig) return;
    const img = $('lightboxImg');
    img.src = fig.src;
    img.alt = fig.caption;
    img.style.transform = `scale(${state.lightboxZoom})`;
    $('lightboxZoomLevel').textContent = `${Math.round(state.lightboxZoom * 100)}%`;
    $('lightboxSlideMeta').textContent = `${fig.moduleTitle}${fig.slide ? ` · ${fig.slide}` : ''} (${state.lightboxIndex + 1} / ${state.allFigures.length})`;
    $('lightboxCaption').textContent = fig.caption;
  }

  document.addEventListener('DOMContentLoaded', init);
})();
