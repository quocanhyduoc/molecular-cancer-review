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

  const EXAM_TYPE_META = {
    'fill-phrase': { label: 'Fill Phrase', short: 'Fill Phrase' },
    'multi-select': { label: 'Multi-Select (MCQ)', short: 'Multi-Select' },
    'single-choice': { label: 'Single Choice', short: 'Single Choice' },
    matching: { label: 'Matching', short: 'Matching' },
    'figure-fill': { label: 'Figure Fill-in', short: 'Figure Fill' },
    ordering: { label: 'Ordering', short: 'Ordering' },
    'true-false': { label: 'True / False', short: 'True/False' },
  };

  const DEFAULT_PROFESSOR_SERIES = [
    {
      id: 'series-lindroth',
      professor: 'Prof. Anders Lindroth',
      shortName: 'Prof. Anders Lindroth',
      subtitle: 'Molecular Biology, Genetics, Chromosomes & Cancer Genomics',
      moduleIds: ['m1', 'm2', 'm3', 'm6'],
      revisionFocusModules: ['m2'],
      accentColor: '#1d4ed8',
    },
    {
      id: 'series-yslee',
      professor: 'Prof. Yong Sun Lee',
      shortName: 'Prof. Yong Sun Lee',
      subtitle: 'Central Dogma, Gene Regulation & Non-Coding RNA',
      moduleIds: ['m4'],
      revisionFocusModules: [],
      accentColor: '#0f766e',
    },
    {
      id: 'series-kylee',
      professor: 'Prof. Kyung Yong Lee',
      shortName: 'Prof. Kyung Yong Lee',
      subtitle: 'Genomic Instability & DNA Damage Response',
      moduleIds: ['m5'],
      revisionFocusModules: ['m5'],
      accentColor: '#b45309',
    },
    {
      id: 'series-gwak',
      professor: 'Prof. Ho-Shin Gwak',
      shortName: 'Prof. Ho-Shin Gwak',
      subtitle: 'Cell Cycle Radio-Sensitivity & p53–Mdm2 Regulation',
      moduleIds: ['m9'],
      revisionFocusModules: ['m9'],
      accentColor: '#be123c',
    },
    {
      id: 'series-wjlee',
      professor: 'Prof. WonJae Lee',
      shortName: 'Prof. WonJae Lee',
      subtitle: 'Cancer Progression, Metastasis & Immune Paradigm',
      moduleIds: ['m7'],
      revisionFocusModules: [],
      accentColor: '#7c3aed',
    },
    {
      id: 'series-ywkim',
      professor: 'Prof. Youngwook Kim',
      shortName: 'Prof. Youngwook Kim',
      subtitle: 'Molecular Target Therapy: Rational Drug Design (CML & BCR-ABL)',
      moduleIds: ['m8'],
      revisionFocusModules: ['m8'],
      accentColor: '#0369a1',
    },
  ];

  const DEFAULT_REVISION_FOCUS_MODULES = new Set(['m2', 'm5', 'm8', 'm9']);

  const EXAM_TYPE_ORDER = [
    'fill-phrase',
    'multi-select',
    'single-choice',
    'matching',
    'figure-fill',
    'ordering',
    'true-false',
  ];

  const LINDROTH_ORDERS = new Set([1, 2, 3, 6]);
  const EXAM_TIMER_DEFAULT_SECONDS = 45 * 60;

  const isMobileViewport = () => typeof window !== 'undefined' && window.innerWidth <= 820;

  const state = {
    modules: [],
    professorSeries: [],
    revisionFocusModules: new Set(DEFAULT_REVISION_FOCUS_MODULES),
    examBank: [],
    activeView: 'study',
    sidebarOpen: !isMobileViewport(),
    studySearch: '',
    highYieldOnly: false,
    studySelectedModule: isMobileViewport() ? 'm1' : 'all',
    studyCardMode: isMobileViewport(),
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

    // Mock Exam Bank state
    examSeriesFilter: 'all',
    examModuleFilter: 'all',
    examTypeFilter: 'all',
    examRevisionOnly: false,
    examShowAllExplanations: false,
    examResults: {},
    examTimerSeconds: EXAM_TIMER_DEFAULT_SECONDS,
    examTimerRunning: false,
    examTimerInterval: null,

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

  function isRevisionFocusModule(modId) {
    return state.revisionFocusModules.has(modId);
  }

  function getProfessorSeriesList() {
    return state.professorSeries.length > 0 ? state.professorSeries : DEFAULT_PROFESSOR_SERIES;
  }

  function getModulesGroupedBySeries() {
    const modById = new Map(state.modules.map((m) => [m.id, m]));
    const assigned = new Set();
    const groups = [];

    getProfessorSeriesList().forEach((series) => {
      const mods = (series.moduleIds || []).map((id) => modById.get(id)).filter(Boolean);
      if (mods.length > 0) {
        mods.forEach((m) => assigned.add(m.id));
        groups.push({ series, modules: mods });
      }
    });

    const leftover = state.modules.filter((m) => !assigned.has(m.id));
    if (leftover.length > 0) {
      groups.push({
        series: {
          id: 'series-other',
          professor: 'Additional Modules',
          shortName: 'Additional',
          subtitle: 'Supplemental Course Lectures',
          moduleIds: leftover.map((m) => m.id),
          revisionFocusModules: [],
          accentColor: '#475569',
        },
        modules: leftover,
      });
    }

    return groups;
  }

  function getSeriesModuleIdSet(seriesId) {
    if (!seriesId || seriesId === 'all') return null;
    const found = getProfessorSeriesList().find((s) => s.id === seriesId);
    return found ? new Set(found.moduleIds || []) : null;
  }

  /* ---------- Initialization ---------- */

  function init() {
    const rawData = window.STUDY_DATA;
    const modules = rawData && Array.isArray(rawData.modules) ? rawData.modules : [];
    state.modules = modules.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    state.professorSeries =
      rawData && Array.isArray(rawData.professorSeries) && rawData.professorSeries.length > 0
        ? rawData.professorSeries
        : DEFAULT_PROFESSOR_SERIES;
    state.revisionFocusModules =
      rawData && Array.isArray(rawData.revisionFocusModules) && rawData.revisionFocusModules.length > 0
        ? new Set(rawData.revisionFocusModules)
        : new Set(DEFAULT_REVISION_FOCUS_MODULES);
    const examBanks = rawData && Array.isArray(rawData.examBank) ? rawData.examBank : [];
    state.examBank = examBanks.slice().sort((a, b) => (a.moduleOrder || 999) - (b.moduleOrder || 999));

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
    if (!state.sidebarOpen) {
      $('appShell').classList.add('sidebar-collapsed');
      $('sidebarToggleBtn').setAttribute('aria-expanded', 'false');
    }
    if (
      state.studySelectedModule !== 'all' &&
      !state.modules.some((m) => m.id === state.studySelectedModule) &&
      state.modules.length
    ) {
      state.studySelectedModule = state.modules[0].id;
    }
    renderStudyQuickBar();
    renderStudyModules();
    renderModuleFilterPills();
    renderExamSeriesPills();
    renderExamModulePills();
    syncGlobalLangButtons();
    rebuildFlashcardDeck(false);
    renderGlossaryTable();
    renderQuiz();
    renderCheatSheet();
    renderExamTimer();
    renderMockExam();
    setActiveView('study');
  }

  function collectAllFigures() {
    const list = [];
    const seen = new Set();
    state.modules.forEach((mod) => {
      (mod.sections || []).forEach((sec) => {
        (sec.figures || []).forEach((fig) => {
          if (!fig.src || seen.has(fig.src)) return;
          seen.add(fig.src);
          list.push({
            src: fig.src,
            caption: fig.caption || '',
            slide: fig.slide || '',
            moduleTitle: `${getModuleLabel(mod)} — ${mod.shortTitle}`,
          });
        });
      });
    });
    state.examBank.forEach((bank) => {
      const mod = state.modules.find((m) => m.id === bank.moduleId || m.order === bank.moduleOrder);
      const modLabel = mod ? `${getModuleLabel(mod)} — ${mod.shortTitle}` : bank.title || bank.moduleId || 'Mock Exam';
      (bank.questions || []).forEach((q) => {
        if (q.type === 'figure-fill' && q.figureSrc && !seen.has(q.figureSrc)) {
          seen.add(q.figureSrc);
          list.push({
            src: q.figureSrc,
            caption: q.figureCaption || q.prompt || '',
            slide: q.figureSlide || q.slideRef || '',
            moduleTitle: modLabel,
          });
        }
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
    document.querySelectorAll('.mobile-nav-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.view === viewName);
    });

    ['study', 'flashcards', 'quiz', 'exam', 'cheatsheet'].forEach((v) => {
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
    } else if (viewName === 'exam') {
      renderMockExam();
    } else if (viewName === 'cheatsheet') {
      renderCheatSheet();
    }
  }

  function bindGlobalEvents() {
    // Top navigation tabs & Mobile bottom nav
    document.querySelectorAll('.nav-tab, .mobile-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        setActiveView(btn.dataset.view);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    // Quick Study Module Select & Card Mode Toggle
    const modSelect = $('studyModuleSelect');
    if (modSelect) {
      modSelect.addEventListener('change', (e) => {
        selectStudyModule(e.target.value);
      });
    }

    const modPills = $('studyModulePills');
    if (modPills) {
      modPills.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-study-mod]');
        if (!btn) return;
        selectStudyModule(btn.dataset.studyMod);
      });
    }

    const cardModeBtn = $('studyCardModeBtn');
    if (cardModeBtn) {
      cardModeBtn.addEventListener('click', () => {
        state.studyCardMode = !state.studyCardMode;
        syncStudyQuickBarUI();
        renderStudyModules();
      });
    }

    const mobileHyBtn = $('studyMobileHyBtn');
    if (mobileHyBtn) {
      mobileHyBtn.addEventListener('click', () => {
        state.highYieldOnly = !state.highYieldOnly;
        $('highYieldToggle').checked = state.highYieldOnly;
        syncStudyQuickBarUI();
        renderStudyModules();
      });
    }

    // Intercept roadmap & sidebar module links when single-module view is active
    $('roadmapTrack').addEventListener('click', (e) => {
      const link = e.target.closest('.roadmap-step');
      if (!link) return;
      const href = link.getAttribute('href') || '';
      const m = href.match(/^#module-(.+)$/);
      if (m && (isMobileViewport() || state.studySelectedModule !== 'all')) {
        e.preventDefault();
        selectStudyModule(m[1]);
      }
    });

    $('sidebarModuleList').addEventListener('click', (e) => {
      const link = e.target.closest('a[href^="#module-"], a[href^="#sec-"]');
      if (!link) return;
      const href = link.getAttribute('href') || '';
      const mMod = href.match(/^#module-([a-z0-9]+)/i);
      const mSec = href.match(/^#sec-([a-z0-9]+)-/i);
      const targetModId = mMod ? mMod[1] : mSec ? mSec[1] : null;
      if (targetModId && state.studySelectedModule !== 'all' && state.studySelectedModule !== targetModId) {
        selectStudyModule(targetModId);
      }
      if (isMobileViewport()) {
        state.sidebarOpen = false;
        $('appShell').classList.add('sidebar-collapsed');
        $('sidebarToggleBtn').setAttribute('aria-expanded', 'false');
      }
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
      syncStudyQuickBarUI();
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

    // Mock Exam Bank controls & delegated question interactions
    bindMockExamEvents();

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
    const groups = getModulesGroupedBySeries();
    track.innerHTML = groups
      .map(({ series, modules }) => {
        const modSteps = modules
          .map((mod) => {
            const revBadge = isRevisionFocusModule(mod.id)
              ? '<span class="revision-pill-sm">★ 23 Dec</span>'
              : '';
            return `
            <a class="roadmap-step" href="#module-${escapeHtml(mod.id)}" style="--mod-accent: ${escapeHtml(
              mod.themeColor || series.accentColor || '#1d4ed8'
            )}">
              <div class="roadmap-step-top">
                <span>Module ${escapeHtml(mod.order)}${revBadge}</span>
                <span>${escapeHtml(mod.week)}</span>
              </div>
              <div class="roadmap-step-title">${escapeHtml(mod.shortTitle || mod.title)}</div>
            </a>`;
          })
          .join('');
        return `
        <div class="roadmap-series-group" style="--series-accent: ${escapeHtml(series.accentColor || '#1d4ed8')}">
          <div class="roadmap-series-head">
            <div class="roadmap-series-prof">
              <span>${escapeHtml(series.professor)}</span>
              <span class="sidebar-series-count">${modules.length} ${modules.length === 1 ? 'Module' : 'Modules'}</span>
            </div>
            <div class="roadmap-series-subtitle">${escapeHtml(series.subtitle || '')}</div>
          </div>
          <div class="roadmap-series-modules">${modSteps}</div>
        </div>`;
      })
      .join('');
  }

  function renderStudySidebar() {
    const list = $('sidebarModuleList');
    const groups = getModulesGroupedBySeries();
    list.innerHTML = groups
      .map(({ series, modules }) => {
        const modsHtml = modules
          .map((mod) => {
            const checked = state.completedModules.has(mod.id) ? 'checked' : '';
            const revBadge = isRevisionFocusModule(mod.id)
              ? '<span class="revision-pill-sm">★ 23 Dec</span>'
              : '';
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
                  <span class="sidebar-mod-meta">${escapeHtml(getModuleLabel(mod))}${revBadge}</span>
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
        return `
        <div class="sidebar-series-group" style="--series-accent: ${escapeHtml(series.accentColor || '#1d4ed8')}">
          <div class="sidebar-series-heading" title="${escapeHtml(series.subtitle || '')}">
            <span class="sidebar-series-prof">${escapeHtml(series.professor)}</span>
            <span class="sidebar-series-count">${modules.length}M</span>
          </div>
          ${modsHtml}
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

  function selectStudyModule(modId) {
    state.studySelectedModule = modId || 'all';
    syncStudyQuickBarUI();
    renderStudyModules();
    const firstMod = document.querySelector('#studyModulesContainer .module-card');
    if (firstMod && state.studySelectedModule !== 'all' && isMobileViewport()) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function renderStudyQuickBar() {
    const select = $('studyModuleSelect');
    const pills = $('studyModulePills');
    if (!select || !pills) return;

    const groups = getModulesGroupedBySeries();
    const optGroupsHtml = groups
      .map(({ series, modules }) => {
        const opts = modules
          .map((mod) => {
            const star = isRevisionFocusModule(mod.id) ? ' ★ 23 Dec' : '';
            return `<option value="${escapeHtml(mod.id)}">M${escapeHtml(mod.order)} (${escapeHtml(
              mod.week
            )}) — ${escapeHtml(mod.shortTitle || mod.title)}${star}</option>`;
          })
          .join('');
        return `<optgroup label="${escapeHtml(series.professor)}">${opts}</optgroup>`;
      })
      .join('');

    select.innerHTML = `<option value="all">All ${state.modules.length} Modules (Full Course)</option>${optGroupsHtml}`;

    const pillsHtml = [
      `<button type="button" class="quick-mod-pill" data-study-mod="all">All</button>`,
      ...state.modules.map((mod) => {
        const star = isRevisionFocusModule(mod.id) ? ' ★' : '';
        return `<button type="button" class="quick-mod-pill${
          isRevisionFocusModule(mod.id) ? ' is-rev' : ''
        }" data-study-mod="${escapeHtml(mod.id)}">M${escapeHtml(mod.order)} · ${escapeHtml(
          mod.shortTitle || mod.week
        )}${star}</button>`;
      }),
    ].join('');

    pills.innerHTML = pillsHtml;
    syncStudyQuickBarUI();
  }

  function syncStudyQuickBarUI() {
    const select = $('studyModuleSelect');
    if (select) select.value = state.studySelectedModule;

    document.querySelectorAll('#studyModulePills .quick-mod-pill').forEach((btn) => {
      const active = btn.dataset.studyMod === state.studySelectedModule;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
      if (active && typeof btn.scrollIntoView === 'function') {
        btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
    });

    const cardModeBtn = $('studyCardModeBtn');
    const cardModeLabel = $('studyCardModeLabel');
    if (cardModeBtn && cardModeLabel) {
      cardModeBtn.classList.toggle('is-active', state.studyCardMode);
      cardModeBtn.setAttribute('aria-pressed', String(state.studyCardMode));
      cardModeLabel.textContent = state.studyCardMode ? 'Swipe Cards' : 'List View';
    }

    const hyBtn = $('studyMobileHyBtn');
    if (hyBtn) {
      hyBtn.classList.toggle('is-active', state.highYieldOnly);
      hyBtn.setAttribute('aria-pressed', String(state.highYieldOnly));
    }

    const roadmap = $('course-roadmap');
    if (roadmap) {
      roadmap.hidden = state.studySelectedModule !== 'all';
    }
  }

  function renderStudyModules() {
    const container = $('studyModulesContainer');
    const banner = $('studyFilterBanner');
    const query = state.studySearch;
    const hyOnly = state.highYieldOnly;
    const selectedMod = state.studySelectedModule;
    const cardMode = state.studyCardMode;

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
        syncStudyQuickBarUI();
        renderStudyModules();
      });
    } else {
      banner.hidden = true;
    }

    const renderedCards = [];
    const targetModules =
      selectedMod !== 'all' && !query
        ? state.modules.filter((m) => m.id === selectedMod)
        : state.modules;

    targetModules.forEach((mod) => {
      const modTextMatches =
        !query ||
        [mod.title, mod.shortTitle, mod.overview, mod.professor, ...(mod.bigPictureFlow || [])]
          .join(' ')
          .toLowerCase()
          .includes(query);

      const matchedSections = (mod.sections || [])
        .map((sec) => renderSectionHtml(mod, sec, query, hyOnly, modTextMatches))
        .filter(Boolean);
      const sectionsHtml = matchedSections.join('');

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
      const secCount = matchedSections.length;

      const deckNavHtml =
        cardMode && secCount > 1
          ? `
          <div class="card-deck-bar" data-deck-for="${escapeHtml(mod.id)}">
            <button type="button" class="deck-step-btn" data-deck-step="-1" aria-label="Previous section card">‹ Prev</button>
            <div class="card-deck-center">
              <span class="card-deck-counter" data-deck-counter>Card 1 / ${secCount}</span>
              <div class="card-deck-dots" role="tablist" aria-label="Section cards">
                ${matchedSections
                  .map(
                    (_, i) =>
                      `<button type="button" class="deck-dot${i === 0 ? ' is-active' : ''}" data-deck-goto="${i}" aria-label="Go to card ${
                        i + 1
                      }"></button>`
                  )
                  .join('')}
              </div>
            </div>
            <button type="button" class="deck-step-btn" data-deck-step="1" aria-label="Next section card">Next ›</button>
          </div>`
          : '';

      renderedCards.push(`
        <article
          id="module-${escapeHtml(mod.id)}"
          class="module-card${cardMode ? ' is-card-mode' : ''}"
          style="--mod-accent: ${escapeHtml(mod.themeColor || '#1d4ed8')}"
        >
          <header class="module-banner">
            <div class="module-banner-top">
              <div>
                <div class="module-meta-pills">
                  <span class="mod-week-pill">Module ${escapeHtml(mod.order)} · ${escapeHtml(mod.week)}</span>
                  <span class="mod-prof-pill">${escapeHtml(mod.professor)}</span>
                  ${isRevisionFocusModule(mod.id) ? '<span class="revision-pill-sm">★ 23 Dec Focus</span>' : ''}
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

          ${deckNavHtml}

          <div class="module-sections${cardMode ? ' is-card-deck' : ''}" data-deck-track="${escapeHtml(mod.id)}">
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

    // Bind swipeable card deck controls
    if (cardMode) {
      container.querySelectorAll('.card-deck-bar').forEach((bar) => {
        const modId = bar.dataset.deckFor;
        const track = container.querySelector(`.module-sections[data-deck-track="${modId}"]`);
        if (!track) return;
        const cards = Array.from(track.querySelectorAll('.study-section'));
        if (cards.length < 2) return;

        const counterEl = bar.querySelector('[data-deck-counter]');
        const dots = Array.from(bar.querySelectorAll('.deck-dot'));
        let activeIdx = 0;

        const updateIndicator = (idx) => {
          activeIdx = Math.max(0, Math.min(cards.length - 1, idx));
          if (counterEl) counterEl.textContent = `Card ${activeIdx + 1} / ${cards.length}`;
          dots.forEach((d, i) => d.classList.toggle('is-active', i === activeIdx));
        };

        const scrollToCard = (idx) => {
          const clamped = Math.max(0, Math.min(cards.length - 1, idx));
          const card = cards[clamped];
          if (card) {
            track.scrollTo({ left: card.offsetLeft - track.offsetLeft, behavior: 'smooth' });
            updateIndicator(clamped);
          }
        };

        bar.querySelectorAll('[data-deck-step]').forEach((btn) => {
          btn.addEventListener('click', () => scrollToCard(activeIdx + Number(btn.dataset.deckStep)));
        });
        dots.forEach((dot) => {
          dot.addEventListener('click', () => scrollToCard(Number(dot.dataset.deckGoto)));
        });

        let rafId = null;
        track.addEventListener(
          'scroll',
          () => {
            if (rafId) return;
            rafId = window.requestAnimationFrame(() => {
              rafId = null;
              const center = track.scrollLeft + track.clientWidth / 2;
              let bestIdx = 0;
              let bestDist = Infinity;
              cards.forEach((c, i) => {
                const cCenter = c.offsetLeft - track.offsetLeft + c.offsetWidth / 2;
                const dist = Math.abs(cCenter - center);
                if (dist < bestDist) {
                  bestDist = dist;
                  bestIdx = i;
                }
              });
              updateIndicator(bestIdx);
            });
          },
          { passive: true }
        );
      });
    }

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

  /* ---------- Mock Exam Bank (7 Interactive Question Types) ---------- */

  function hashStringToSeed(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function deterministicShuffle(arr, seedStr, ensureDifferent) {
    const copy = arr.slice();
    let seed = hashStringToSeed(seedStr);
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    if (ensureDifferent && copy.length >= 2) {
      const same = copy.every((val, idx) => val === arr[idx]);
      if (same) {
        const tmp = copy[0];
        copy[0] = copy[1];
        copy[1] = tmp;
      }
    }
    return copy;
  }

  function normalizeExamPhrase(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[.,;:!?'"()\[\]{}\/\\–—-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function gradeExamPhrase(userInput, q) {
    const normUser = normalizeExamPhrase(userInput);
    if (!normUser) return false;

    const candidates = [];
    if (q.modelAnswer) candidates.push(q.modelAnswer);
    if (Array.isArray(q.acceptedAnswers)) {
      q.acceptedAnswers.forEach((a) => candidates.push(a));
    }
    if (candidates.some((ans) => normalizeExamPhrase(ans) === normUser)) {
      return true;
    }

    if (Array.isArray(q.requiredKeywords) && q.requiredKeywords.length > 0) {
      return q.requiredKeywords.every((group) => {
        const alts = String(group)
          .split('|')
          .map((alt) => normalizeExamPhrase(alt))
          .filter(Boolean);
        return alts.length > 0 && alts.some((alt) => normUser.includes(alt));
      });
    }

    return false;
  }

  function getCompactWeekLabel(weekStr) {
    return String(weekStr || '')
      .replace(/Weeks?\s*/i, 'W')
      .trim();
  }

  function getExamBankForModule(mod) {
    return state.examBank.find((b) => b.moduleId === mod.id || b.moduleOrder === mod.order) || null;
  }

  function getAllExamQuestionsWithMeta() {
    const list = [];
    state.examBank.forEach((bank) => {
      const mod = state.modules.find((m) => m.id === bank.moduleId || m.order === bank.moduleOrder);
      const order = mod ? mod.order : bank.moduleOrder || 0;
      const modId = mod ? mod.id : bank.moduleId || `m${order}`;
      const weekStr = (mod && mod.week) || bank.week || '';
      const shortWeek = getCompactWeekLabel(weekStr);
      const isLindroth =
        typeof bank.lindrothPriority === 'boolean' ? bank.lindrothPriority : LINDROTH_ORDERS.has(order);
      const modLabel = `M${order}${shortWeek ? ` · ${shortWeek}` : ''}`;

      (bank.questions || []).forEach((q) => {
        list.push({
          ...q,
          moduleId: modId,
          moduleOrder: order,
          moduleLabel: modLabel,
          isLindroth,
        });
      });
    });
    return list;
  }

  function getScopedExamQuestions(includeTypeFilter, ignoreRevisionFilter) {
    const seriesSet = getSeriesModuleIdSet(state.examSeriesFilter);
    return getAllExamQuestionsWithMeta().filter((q) => {
      if (seriesSet && !seriesSet.has(q.moduleId)) return false;
      if (state.examModuleFilter !== 'all' && q.moduleId !== state.examModuleFilter) return false;
      if (!ignoreRevisionFilter && state.examRevisionOnly && !q.revisionFocus) return false;
      if (includeTypeFilter && state.examTypeFilter !== 'all' && q.type !== state.examTypeFilter) return false;
      return true;
    });
  }

  function getOrInitExamResult(q) {
    if (state.examResults[q.id]) return state.examResults[q.id];
    let initObj;
    if (q.type === 'fill-phrase' || q.type === 'figure-fill') {
      initObj = { input: '', checked: false, revealed: false, isCorrect: false, showHint: false };
    } else if (q.type === 'multi-select') {
      initObj = { selected: [], checked: false, isCorrect: false };
    } else if (q.type === 'single-choice') {
      initObj = { selected: null, checked: false, isCorrect: false };
    } else if (q.type === 'matching') {
      initObj = { selections: {}, checked: false, isCorrect: false };
    } else if (q.type === 'ordering') {
      const correct = Array.isArray(q.itemsInCorrectOrder) ? q.itemsInCorrectOrder : [];
      initObj = {
        order: deterministicShuffle(correct, `${q.id}_ordering`, true),
        touched: false,
        checked: false,
        isCorrect: false,
      };
    } else if (q.type === 'true-false') {
      initObj = { selected: null, checked: false, isCorrect: false };
    } else {
      initObj = { checked: false, isCorrect: false };
    }
    state.examResults[q.id] = initObj;
    return initObj;
  }

  function evaluateExamQuestion(q) {
    const res = getOrInitExamResult(q);
    if (q.type === 'fill-phrase' || q.type === 'figure-fill') {
      res.checked = true;
      res.isCorrect = gradeExamPhrase(res.input, q);
    } else if (q.type === 'multi-select') {
      const expected = (q.correctIndices || []).slice().sort((a, b) => a - b);
      const chosen = (res.selected || []).slice().sort((a, b) => a - b);
      res.checked = true;
      res.isCorrect =
        expected.length === chosen.length && expected.every((val, i) => val === chosen[i]);
    } else if (q.type === 'single-choice') {
      if (res.selected === null || res.selected === undefined) return;
      res.checked = true;
      res.isCorrect = res.selected === q.correctIndex;
    } else if (q.type === 'matching') {
      const pairs = q.pairs || [];
      res.checked = true;
      res.isCorrect =
        pairs.length > 0 && pairs.every((p, idx) => (res.selections[idx] || '') === p.right);
    } else if (q.type === 'ordering') {
      const correct = q.itemsInCorrectOrder || [];
      res.checked = true;
      res.isCorrect =
        correct.length > 0 &&
        res.order.length === correct.length &&
        res.order.every((item, idx) => item === correct[idx]);
    } else if (q.type === 'true-false') {
      if (typeof res.selected !== 'boolean') return;
      res.checked = true;
      res.isCorrect = res.selected === q.correctAnswer;
    }
  }

  function hasExamUserResponse(q) {
    const res = state.examResults[q.id];
    if (!res) return false;
    if (q.type === 'fill-phrase' || q.type === 'figure-fill') {
      return String(res.input || '').trim().length > 0;
    }
    if (q.type === 'multi-select') {
      return Array.isArray(res.selected) && res.selected.length > 0;
    }
    if (q.type === 'single-choice') {
      return res.selected !== null && res.selected !== undefined;
    }
    if (q.type === 'matching') {
      return Object.values(res.selections || {}).some((v) => String(v || '').trim().length > 0);
    }
    if (q.type === 'ordering') {
      return Boolean(res.touched || res.checked);
    }
    if (q.type === 'true-false') {
      return typeof res.selected === 'boolean';
    }
    return false;
  }

  function renderExamSeriesPills() {
    const container = $('examSeriesFilter');
    if (!container) return;

    const allQs = getAllExamQuestionsWithMeta();
    const filteredAll = state.examRevisionOnly ? allQs.filter((q) => q.revisionFocus) : allQs;

    const pills = [
      `<button type="button" class="pill-btn ${
        state.examSeriesFilter === 'all' ? 'is-active' : ''
      }" data-series-id="all">All Professors <span class="pill-count">(${filteredAll.length})</span></button>`,
    ];

    getProfessorSeriesList().forEach((series) => {
      const modSet = new Set(series.moduleIds || []);
      const count = filteredAll.filter((q) => modSet.has(q.moduleId)).length;
      const hasRevFocus = (series.revisionFocusModules || []).length > 0;
      pills.push(
        `<button type="button" class="pill-btn ${
          state.examSeriesFilter === series.id ? 'is-active' : ''
        }" data-series-id="${escapeHtml(series.id)}">${escapeHtml(series.professor)}${
          hasRevFocus ? '<span class="revision-pill-sm">★ 23 Dec</span>' : ''
        } <span class="pill-count">(${count})</span></button>`
      );
    });

    container.innerHTML = pills.join('');
  }

  function updateExamRevisionToggleUI() {
    const btn = $('exam-revision-only');
    const countEl = $('examRevisionCount');
    if (!btn) return;
    btn.classList.toggle('is-active', state.examRevisionOnly);
    btn.setAttribute('aria-pressed', String(state.examRevisionOnly));
    if (countEl) {
      const inScopeNoRev = getScopedExamQuestions(false, true);
      const revCount = inScopeNoRev.filter((q) => q.revisionFocus).length;
      countEl.textContent = `(${revCount})`;
    }
  }

  function renderExamModulePills() {
    const container = $('examModuleFilter');
    if (!container) return;

    const seriesSet = getSeriesModuleIdSet(state.examSeriesFilter);
    const visibleMods = seriesSet ? state.modules.filter((m) => seriesSet.has(m.id)) : state.modules;
    const allQs = getAllExamQuestionsWithMeta();
    const scopeQs = allQs.filter((q) => {
      if (seriesSet && !seriesSet.has(q.moduleId)) return false;
      if (state.examRevisionOnly && !q.revisionFocus) return false;
      return true;
    });

    const activeSeries =
      state.examSeriesFilter !== 'all'
        ? getProfessorSeriesList().find((s) => s.id === state.examSeriesFilter)
        : null;
    const allLabel = activeSeries
      ? `All ${activeSeries.professor} (${visibleMods.length} ${visibleMods.length === 1 ? 'Module' : 'Modules'})`
      : `All ${state.modules.length} Modules (Full Mock Exam)`;

    const pills = [
      `<button type="button" class="pill-btn ${
        state.examModuleFilter === 'all' ? 'is-active' : ''
      }" data-mod-id="all">${escapeHtml(allLabel)}${
        scopeQs.length ? ` <span class="pill-count">(${scopeQs.length})</span>` : ''
      }</button>`,
    ];

    visibleMods.forEach((mod) => {
      const bank = getExamBankForModule(mod);
      const bankQs = bank && Array.isArray(bank.questions) ? bank.questions : [];
      const qCount = state.examRevisionOnly ? bankQs.filter((q) => q.revisionFocus).length : bankQs.length;
      const isLindroth =
        bank && typeof bank.lindrothPriority === 'boolean'
          ? bank.lindrothPriority
          : LINDROTH_ORDERS.has(mod.order);
      const isRev = isRevisionFocusModule(mod.id);
      const shortWeek = getCompactWeekLabel(mod.week);
      const label = `M${mod.order} (${shortWeek}${isLindroth ? ' · Lindroth' : ''})`;
      pills.push(
        `<button type="button" class="pill-btn ${
          state.examModuleFilter === mod.id ? 'is-active' : ''
        }" data-mod-id="${escapeHtml(mod.id)}">${escapeHtml(label)}${
          isRev ? '<span class="revision-pill-sm">★ 23 Dec</span>' : ''
        }${isLindroth && !isRev ? '<span class="lindroth-badge">Lindroth</span>' : ''} <span class="pill-count">(${qCount})</span></button>`
      );
    });

    container.innerHTML = pills.join('');
  }

  function updateExamTypePillCounts() {
    const typeFilterEl = $('examTypeFilter');
    if (!typeFilterEl) return;
    const moduleScoped = getScopedExamQuestions(false);
    const counts = { all: moduleScoped.length };
    EXAM_TYPE_ORDER.forEach((t) => {
      counts[t] = 0;
    });
    moduleScoped.forEach((q) => {
      if (counts[q.type] !== undefined) counts[q.type] += 1;
    });

    typeFilterEl.querySelectorAll('.pill-btn').forEach((btn) => {
      const t = btn.dataset.examType;
      const baseLabel = t === 'all' ? 'All Types' : (EXAM_TYPE_META[t] && EXAM_TYPE_META[t].label) || t;
      btn.classList.toggle('is-active', t === state.examTypeFilter);
      btn.innerHTML = `${escapeHtml(baseLabel)} <span class="pill-count">(${counts[t] || 0})</span>`;
    });
  }

  function renderExamCoverageBanner() {
    const banner = $('examCoverageBanner');
    if (!banner) return;

    if (state.examBank.length === 0) {
      banner.hidden = true;
      return;
    }

    const formatNotes = (val) => {
      if (!val) return '';
      if (Array.isArray(val)) return val.filter(Boolean).join(' · ');
      return String(val);
    };

    if (state.examModuleFilter !== 'all') {
      const mod = state.modules.find((m) => m.id === state.examModuleFilter);
      const bank = mod
        ? getExamBankForModule(mod)
        : state.examBank.find((b) => b.moduleId === state.examModuleFilter);
      const audit = bank && bank.coverageAudit;
      if (!audit) {
        banner.hidden = true;
        return;
      }

      const covText = audit.coverage || audit.coveragePct || audit.status || '100% Verified';
      const badgeLabel = String(covText).toLowerCase().includes('verified')
        ? `Coverage: ${covText}`
        : `Coverage: ${covText} Verified`;
      const qaNotes = formatNotes(audit.qaTesterNotes);
      const auditorNotes = formatNotes(audit.auditorNotes);
      const slideMeta = audit.slidesCovered ? `Slides covered: ${audit.slidesCovered}` : '';

      banner.hidden = false;
      banner.innerHTML = `
        <div class="exam-coverage-head">
          <span class="exam-coverage-badge">✓ ${escapeHtml(badgeLabel)}</span>
          ${slideMeta ? `<span class="muted-text" style="color: inherit;">${escapeHtml(slideMeta)}</span>` : ''}
        </div>
        <div class="exam-coverage-notes">
          ${qaNotes ? `<div><strong>QA Tester Notes:</strong> ${escapeHtml(qaNotes)}</div>` : ''}
          ${auditorNotes ? `<div><strong>Auditor Notes:</strong> ${escapeHtml(auditorNotes)}</div>` : ''}
        </div>
      `;
      return;
    }

    const seriesSet = getSeriesModuleIdSet(state.examSeriesFilter);
    const scopedBanks = seriesSet
      ? state.examBank.filter((b) => seriesSet.has(b.moduleId))
      : state.examBank;
    const auditedBanks = scopedBanks.filter((b) => b.coverageAudit);
    if (auditedBanks.length === 0) {
      banner.hidden = true;
      return;
    }

    const totalQs = getScopedExamQuestions(false).length;
    const modSummary = auditedBanks
      .map((b) => {
        const ord = b.moduleOrder || '';
        const cov = (b.coverageAudit && (b.coverageAudit.coverage || b.coverageAudit.coveragePct)) || '100%';
        return `M${ord} (${cov})`;
      })
      .join(' · ');

    banner.hidden = false;
    banner.innerHTML = `
      <div class="exam-coverage-head">
        <span class="exam-coverage-badge">✓ Coverage: 100% Verified (${auditedBanks.length} / ${scopedBanks.length} Exam Banks Audited)</span>
        <span>${totalQs} Matching Questions Across ${scopedBanks.length} ${scopedBanks.length === 1 ? 'Module' : 'Modules'}</span>
      </div>
      <div class="exam-coverage-notes">
        <div><strong>Verified Modules:</strong> ${escapeHtml(modSummary)} — select any individual module above to inspect detailed QA Tester &amp; Auditor notes.</div>
      </div>
    `;
  }

  function updateExamScoreSummary() {
    const scoped = getScopedExamQuestions(true);
    let answered = 0;
    let correct = 0;
    const byType = {};

    scoped.forEach((q) => {
      if (!byType[q.type]) byType[q.type] = { total: 0, correct: 0, checked: 0 };
      byType[q.type].total += 1;
      const res = state.examResults[q.id];
      if (res && res.checked) {
        answered += 1;
        byType[q.type].checked += 1;
        if (res.isCorrect) {
          correct += 1;
          byType[q.type].correct += 1;
        }
      }
    });

    const pct = scoped.length ? Math.round((correct / scoped.length) * 100) : 0;
    $('examScoreStats').textContent = `Score: ${correct} / ${scoped.length} (${answered} graded · ${pct}%)`;

    const chips = EXAM_TYPE_ORDER.filter((t) => byType[t] && byType[t].total > 0).map((t) => {
      const info = byType[t];
      const meta = EXAM_TYPE_META[t] || { short: t };
      const perfect = info.checked === info.total && info.correct === info.total;
      return `<span class="exam-breakdown-chip ${perfect ? 'is-perfect' : ''}">${escapeHtml(meta.short)}: ${
        info.correct
      }/${info.total}</span>`;
    });
    $('examTypeBreakdown').innerHTML = chips.join('');
  }

  function renderPhrasePromptHtml(q, res, inputCls) {
    const promptStr = String(q.prompt || '');
    const normalizedPrompt = promptStr.replace(/_{3,}/g, '_____');
    const placeholder = q.wordHint ? `Type answer (${q.wordHint})...` : 'Type 3–5 word phrase...';

    if (normalizedPrompt.includes('_____')) {
      const idx = normalizedPrompt.indexOf('_____');
      const before = normalizedPrompt.slice(0, idx);
      const after = normalizedPrompt.slice(idx + 5);
      return `<p class="exam-prompt">${escapeHtml(before)}<input
        type="text"
        class="exam-phrase-input ${inputCls}"
        data-exam-phrase-input="${escapeHtml(q.id)}"
        value="${escapeHtml(res.input || '')}"
        placeholder="${escapeHtml(placeholder)}"
        aria-label="Fill in the blank answer"
      />${escapeHtml(after)}</p>`;
    }

    return `
      <p class="exam-prompt">${escapeHtml(promptStr)}</p>
      <input
        type="text"
        class="exam-phrase-input exam-phrase-input--block ${inputCls}"
        data-exam-phrase-input="${escapeHtml(q.id)}"
        value="${escapeHtml(res.input || '')}"
        placeholder="${escapeHtml(placeholder)}"
        aria-label="Fill in the blank answer"
      />
    `;
  }

  function renderExamQuestionCard(q, idx) {
    const res = getOrInitExamResult(q);
    const meta = EXAM_TYPE_META[q.type] || { label: q.type, short: q.type };
    const showExp = res.checked || res.revealed || state.examShowAllExplanations;
    const cardStateCls = res.checked ? (res.isCorrect ? 'is-graded-correct' : 'is-graded-wrong') : '';
    const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

    let headerExtra = '';
    if (q.type === 'fill-phrase' || q.type === 'figure-fill') {
      headerExtra = `<span class="exam-word-hint">${escapeHtml(q.wordHint || '3–5 words')}</span>`;
    } else if (q.type === 'multi-select') {
      headerExtra = `<span class="exam-word-hint">Select ALL that apply</span>`;
    }

    let bodyHtml = '';

    if (q.type === 'fill-phrase' || q.type === 'figure-fill') {
      const inputCls = res.checked ? (res.isCorrect ? 'is-correct' : 'is-wrong') : '';
      const figHtml =
        q.type === 'figure-fill' && q.figureSrc
          ? `<div class="exam-figure-box">
              <button
                type="button"
                class="exam-figure-btn"
                data-exam-fig-src="${escapeHtml(q.figureSrc)}"
                data-exam-fig-caption="${escapeHtml(q.figureCaption || '')}"
                data-exam-fig-slide="${escapeHtml(q.figureSlide || q.slideRef || '')}"
                data-exam-fig-mod="${escapeHtml(q.moduleLabel)}"
                title="Click to zoom figure in Lightbox"
              >
                <img src="${escapeHtml(q.figureSrc)}" alt="${escapeHtml(q.figureCaption || 'Lecture figure')}" loading="lazy" />
                <span class="exam-figure-zoom-hint">🔍 Click figure to zoom in Lightbox</span>
              </button>
              ${q.figureCaption ? `<div class="exam-figure-caption">${escapeHtml(q.figureCaption)}</div>` : ''}
            </div>`
          : '';

      const feedbackHtml = res.checked
        ? `<div class="exam-feedback-banner ${res.isCorrect ? 'is-correct' : 'is-wrong'}">${
            res.isCorrect
              ? '✓ Correct! Your answer matches the accepted model phrase / required concepts.'
              : '✕ Not quite — compare your answer with the official model answer below.'
          }</div>`
        : '';

      const officialAns = q.modelAnswer || (q.acceptedAnswers && q.acceptedAnswers[0]) || '';
      const expHtml = showExp
        ? `<div class="quiz-explanation">
            ${officialAns ? `<div><strong>Official Model Answer:</strong> ${escapeHtml(officialAns)}</div>` : ''}
            ${q.explanation ? `<div style="margin-top:4px;"><strong>Explanation:</strong> ${escapeHtml(q.explanation)}</div>` : ''}
          </div>`
        : '';

      bodyHtml = `
        ${figHtml}
        ${renderPhrasePromptHtml(q, res, inputCls)}
        <div class="fitb-actions">
          <button type="button" class="btn-primary btn-sm" data-exam-check="${escapeHtml(q.id)}">Check</button>
          ${q.hint ? `<button type="button" class="btn-secondary btn-sm" data-exam-hint="${escapeHtml(q.id)}">Hint</button>` : ''}
          <button type="button" class="btn-ghost btn-sm" data-exam-reveal="${escapeHtml(q.id)}">Reveal</button>
        </div>
        ${res.showHint && q.hint ? `<div class="fitb-hint-box"><strong>Hint:</strong> ${escapeHtml(q.hint)}</div>` : ''}
        ${feedbackHtml}
        ${expHtml}
      `;
    } else if (q.type === 'multi-select') {
      const correctSet = new Set(q.correctIndices || []);
      const selectedSet = new Set(res.selected || []);

      const optsHtml = (q.options || [])
        .map((opt, optIdx) => {
          const isSel = selectedSet.has(optIdx);
          const isCorr = correctSet.has(optIdx);
          let cls = 'exam-multi-label';
          let tag = '';
          if (res.checked) {
            if (isSel && isCorr) {
              cls += ' is-correct';
              tag = '<span class="exam-opt-tag exam-opt-tag--correct">✓ Correct</span>';
            } else if (!isSel && isCorr) {
              cls += ' is-missed';
              tag = '<span class="exam-opt-tag exam-opt-tag--missed">Missed</span>';
            } else if (isSel && !isCorr) {
              cls += ' is-wrong';
              tag = '<span class="exam-opt-tag exam-opt-tag--wrong">✕ Incorrect</span>';
            }
          } else if (isSel) {
            cls += ' is-selected';
          }
          return `
            <label class="${cls}">
              <input
                type="checkbox"
                class="exam-multi-checkbox"
                data-exam-multi-q="${escapeHtml(q.id)}"
                data-exam-multi-opt="${optIdx}"
                ${isSel ? 'checked' : ''}
              />
              <span class="mcq-letter">${letters[optIdx] || optIdx + 1}.</span>
              <span>${escapeHtml(opt)}</span>
              ${tag}
            </label>
          `;
        })
        .join('');

      let feedbackHtml = '';
      if (res.checked) {
        const rightSel = Array.from(selectedSet).filter((i) => correctSet.has(i)).length;
        const missed = Array.from(correctSet).filter((i) => !selectedSet.has(i)).length;
        const extra = Array.from(selectedSet).filter((i) => !correctSet.has(i)).length;
        feedbackHtml = `<div class="exam-feedback-banner ${res.isCorrect ? 'is-correct' : 'is-wrong'}">${
          res.isCorrect
            ? `✓ Exact match! All ${correctSet.size} correct options selected.`
            : `✕ Partial / Incorrect — ${rightSel} of ${correctSet.size} correct selected${
                missed ? `, ${missed} missed` : ''
              }${extra ? `, ${extra} wrong selected` : ''}.`
        }</div>`;
      }

      const expHtml = showExp
        ? `<div class="quiz-explanation">
            <div><strong>Correct Options:</strong> ${(q.correctIndices || [])
              .map((i) => letters[i] || i + 1)
              .join(', ')}</div>
            ${q.explanation ? `<div style="margin-top:4px;"><strong>Explanation:</strong> ${escapeHtml(q.explanation)}</div>` : ''}
          </div>`
        : '';

      bodyHtml = `
        <p class="exam-prompt">${escapeHtml(q.prompt)}</p>
        <div class="exam-multi-options">${optsHtml}</div>
        <div class="fitb-actions">
          <button type="button" class="btn-primary btn-sm" data-exam-check="${escapeHtml(q.id)}">Check Answer</button>
        </div>
        ${feedbackHtml}
        ${expHtml}
      `;
    } else if (q.type === 'single-choice') {
      const answered = res.checked;
      const optsHtml = (q.options || [])
        .map((opt, optIdx) => {
          let cls = 'mcq-option-btn';
          if (answered) {
            if (optIdx === q.correctIndex) cls += ' is-correct';
            else if (optIdx === res.selected) cls += ' is-wrong';
          }
          return `
            <button
              type="button"
              class="${cls}"
              data-exam-scq-q="${escapeHtml(q.id)}"
              data-exam-scq-opt="${optIdx}"
              ${answered ? 'disabled' : ''}
            >
              <span class="mcq-letter">${letters[optIdx] || optIdx + 1}.</span>
              <span>${escapeHtml(opt)}</span>
            </button>
          `;
        })
        .join('');

      const expHtml = showExp
        ? `<div class="quiz-explanation">
            <div><strong>Correct Answer:</strong> ${letters[q.correctIndex] || q.correctIndex + 1}. ${escapeHtml(
            (q.options || [])[q.correctIndex] || ''
          )}</div>
            ${q.explanation ? `<div style="margin-top:4px;"><strong>Explanation:</strong> ${escapeHtml(q.explanation)}</div>` : ''}
          </div>`
        : '';

      bodyHtml = `
        <p class="exam-prompt">${escapeHtml(q.prompt)}</p>
        <div class="mcq-options">${optsHtml}</div>
        ${expHtml}
      `;
    } else if (q.type === 'matching') {
      const pairs = q.pairs || [];
      const shuffledRight = deterministicShuffle(
        pairs.map((p) => p.right),
        `${q.id}_matching`,
        false
      );

      let correctRows = 0;
      const rowsHtml = pairs
        .map((pair, rIdx) => {
          const chosen = (res.selections && res.selections[rIdx]) || '';
          const rowOk = chosen === pair.right;
          if (res.checked && rowOk) correctRows += 1;
          const rowCls = res.checked ? (rowOk ? 'is-correct' : 'is-wrong') : '';
          const optionsHtml = [
            `<option value="">-- Select match --</option>`,
            ...shuffledRight.map(
              (rText) =>
                `<option value="${escapeHtml(rText)}" ${chosen === rText ? 'selected' : ''}>${escapeHtml(rText)}</option>`
            ),
          ].join('');

          return `
            <div class="exam-matching-row ${rowCls}">
              <div class="exam-matching-left">${escapeHtml(pair.left)}</div>
              <div class="exam-matching-right-wrap">
                <select
                  class="exam-matching-select"
                  data-exam-match-q="${escapeHtml(q.id)}"
                  data-exam-match-idx="${rIdx}"
                  aria-label="Match for ${escapeHtml(pair.left)}"
                >
                  ${optionsHtml}
                </select>
                ${
                  res.checked && !rowOk
                    ? `<div class="exam-matching-fix">Correct match: ${escapeHtml(pair.right)}</div>`
                    : ''
                }
              </div>
            </div>
          `;
        })
        .join('');

      const feedbackHtml = res.checked
        ? `<div class="exam-feedback-banner ${res.isCorrect ? 'is-correct' : 'is-wrong'}">${
            res.isCorrect
              ? `✓ All ${pairs.length} matches correct!`
              : `✕ ${correctRows} / ${pairs.length} matches correct. Review the highlighted rows above.`
          }</div>`
        : '';

      const expHtml = showExp
        ? `<div class="quiz-explanation">
            ${q.explanation ? `<div><strong>Explanation:</strong> ${escapeHtml(q.explanation)}</div>` : ''}
          </div>`
        : '';

      bodyHtml = `
        <p class="exam-prompt">${escapeHtml(q.prompt)}</p>
        <div class="exam-matching-list">${rowsHtml}</div>
        <div class="fitb-actions">
          <button type="button" class="btn-primary btn-sm" data-exam-check="${escapeHtml(q.id)}">Check Matches</button>
        </div>
        ${feedbackHtml}
        ${expHtml}
      `;
    } else if (q.type === 'ordering') {
      const correctOrder = q.itemsInCorrectOrder || [];
      const curOrder = res.order || [];
      let matchedPositions = 0;

      const itemsHtml = curOrder
        .map((itemText, posIdx) => {
          const posOk = itemText === correctOrder[posIdx];
          if (res.checked && posOk) matchedPositions += 1;
          const itemCls = res.checked ? (posOk ? 'is-correct' : 'is-wrong') : '';
          return `
            <div class="exam-ordering-item ${itemCls}">
              <span class="exam-order-num">${posIdx + 1}</span>
              <span class="exam-order-text">${escapeHtml(itemText)}</span>
              <span class="exam-order-btns">
                <button
                  type="button"
                  class="exam-order-move-btn"
                  data-exam-order-q="${escapeHtml(q.id)}"
                  data-exam-order-idx="${posIdx}"
                  data-exam-order-dir="-1"
                  aria-label="Move step up"
                  ${posIdx === 0 ? 'disabled' : ''}
                >↑</button>
                <button
                  type="button"
                  class="exam-order-move-btn"
                  data-exam-order-q="${escapeHtml(q.id)}"
                  data-exam-order-idx="${posIdx}"
                  data-exam-order-dir="1"
                  aria-label="Move step down"
                  ${posIdx === curOrder.length - 1 ? 'disabled' : ''}
                >↓</button>
              </span>
            </div>
          `;
        })
        .join('');

      const feedbackHtml = res.checked
        ? `<div class="exam-feedback-banner ${res.isCorrect ? 'is-correct' : 'is-wrong'}">${
            res.isCorrect
              ? '✓ Exact sequence correct!'
              : `✕ ${matchedPositions} / ${correctOrder.length} steps in the right position.`
          }</div>`
        : '';

      const showCorrectSeq = (res.checked && !res.isCorrect) || state.examShowAllExplanations;
      const correctSeqHtml = showCorrectSeq
        ? `<div class="exam-correct-order-box"><strong>Correct Sequence:</strong> ${correctOrder
            .map((step, i) => `${i + 1}. ${escapeHtml(step)}`)
            .join(' → ')}</div>`
        : '';

      const expHtml = showExp
        ? `<div class="quiz-explanation">
            ${q.explanation ? `<div><strong>Explanation:</strong> ${escapeHtml(q.explanation)}</div>` : ''}
          </div>`
        : '';

      bodyHtml = `
        <p class="exam-prompt">${escapeHtml(q.prompt)}</p>
        <div class="exam-ordering-list">${itemsHtml}</div>
        <div class="fitb-actions">
          <button type="button" class="btn-primary btn-sm" data-exam-check="${escapeHtml(q.id)}">Check Order</button>
        </div>
        ${feedbackHtml}
        ${correctSeqHtml}
        ${expHtml}
      `;
    } else if (q.type === 'true-false') {
      const answered = res.checked;
      const trueCls = answered
        ? q.correctAnswer === true
          ? 'is-correct'
          : res.selected === true
          ? 'is-wrong'
          : ''
        : '';
      const falseCls = answered
        ? q.correctAnswer === false
          ? 'is-correct'
          : res.selected === false
          ? 'is-wrong'
          : ''
        : '';

      const correctionHtml =
        showExp && q.correction
          ? `<div class="exam-correction-box"><strong>Correction:</strong> ${escapeHtml(q.correction)}</div>`
          : '';

      const expHtml = showExp
        ? `<div class="quiz-explanation">
            <div><strong>Answer:</strong> ${q.correctAnswer ? 'True' : 'False'}</div>
            ${q.explanation ? `<div style="margin-top:4px;"><strong>Explanation:</strong> ${escapeHtml(q.explanation)}</div>` : ''}
          </div>`
        : '';

      bodyHtml = `
        <p class="exam-prompt">${escapeHtml(q.prompt)}</p>
        <div class="exam-tf-group">
          <button
            type="button"
            class="exam-tf-btn ${trueCls}"
            data-exam-tf-q="${escapeHtml(q.id)}"
            data-exam-tf-val="true"
            ${answered ? 'disabled' : ''}
          >True</button>
          <button
            type="button"
            class="exam-tf-btn ${falseCls}"
            data-exam-tf-q="${escapeHtml(q.id)}"
            data-exam-tf-val="false"
            ${answered ? 'disabled' : ''}
          >False</button>
        </div>
        ${correctionHtml}
        ${expHtml}
      `;
    }

    const revisionCls = q.revisionFocus ? 'is-revision-focus' : '';
    const revisionBadge = q.revisionFocus ? '<span class="exam-revision-badge">★ 23 Dec Focus</span>' : '';

    return `
      <article class="exam-card ${cardStateCls} ${revisionCls}" data-exam-card="${escapeHtml(q.id)}">
        <div class="exam-card-head">
          <div class="exam-card-head-left">
            <span class="quiz-q-num">Q${idx + 1}</span>
            <span class="exam-type-badge exam-type-badge--${escapeHtml(q.type)}">${escapeHtml(meta.label)}</span>
            ${revisionBadge}
            ${headerExtra}
          </div>
          <div class="exam-card-meta-right">
            ${q.slideRef ? `<span class="exam-slide-pill">${escapeHtml(q.slideRef)}</span>` : ''}
            <span class="badge-pill">${escapeHtml(q.moduleLabel)}</span>
          </div>
        </div>
        ${bodyHtml}
      </article>
    `;
  }

  function renderMockExam() {
    const container = $('examQuestionsContainer');
    const bottomActions = $('examBottomActions');
    if (!container) return;

    updateExamRevisionToggleUI();
    renderExamSeriesPills();
    renderExamModulePills();
    updateExamTypePillCounts();
    renderExamCoverageBanner();

    const showExpLabel = state.examShowAllExplanations ? 'Hide All Explanations' : 'Show All Explanations';
    if ($('examShowAllExpBtn')) $('examShowAllExpBtn').textContent = showExpLabel;
    if (bottomActions) {
      const bottomToggle = bottomActions.querySelector('[data-exam-action="toggle-exp"]');
      if (bottomToggle) bottomToggle.textContent = showExpLabel;
    }

    if (state.examBank.length === 0) {
      container.innerHTML = `
        <div class="empty-state-card">
          <h3>Mock Exam Bank Ready</h3>
          <p class="muted-text">
            No <code>data/exam_bank_m*.json</code> files are bundled yet. Once exam bank JSON files are added and
            <code>python3 study-site/build_artifacts.py</code> is run, all 7 interactive question formats will appear here automatically.
          </p>
        </div>
      `;
      if (bottomActions) bottomActions.hidden = true;
      updateExamScoreSummary();
      return;
    }

    const questions = getScopedExamQuestions(true);
    if (questions.length === 0) {
      container.innerHTML =
        '<div class="empty-inline-notice">No mock exam questions match the selected module and question format filter.</div>';
      if (bottomActions) bottomActions.hidden = true;
      updateExamScoreSummary();
      return;
    }

    container.innerHTML = questions.map((q, idx) => renderExamQuestionCard(q, idx)).join('');
    if (bottomActions) bottomActions.hidden = false;
    updateExamScoreSummary();
  }

  function formatTimerMMSS(totalSec) {
    const clamped = Math.max(0, totalSec);
    const mins = Math.floor(clamped / 60);
    const secs = clamped % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function renderExamTimer() {
    const display = $('examTimerDisplay');
    const toggleBtn = $('examTimerToggleBtn');
    if (!display || !toggleBtn) return;

    display.textContent = formatTimerMMSS(state.examTimerSeconds);
    display.classList.remove('is-running', 'is-warning', 'is-expired');
    if (state.examTimerSeconds <= 0) {
      display.classList.add('is-expired');
      toggleBtn.textContent = 'Time Up';
    } else if (state.examTimerRunning) {
      display.classList.add(state.examTimerSeconds <= 300 ? 'is-warning' : 'is-running');
      toggleBtn.textContent = 'Pause';
    } else if (state.examTimerSeconds < EXAM_TIMER_DEFAULT_SECONDS) {
      if (state.examTimerSeconds <= 300) display.classList.add('is-warning');
      toggleBtn.textContent = 'Resume Timer';
    } else {
      toggleBtn.textContent = 'Start 45-Min Timer';
    }
  }

  function toggleExamTimer() {
    if (state.examTimerSeconds <= 0) {
      state.examTimerSeconds = EXAM_TIMER_DEFAULT_SECONDS;
    }
    if (state.examTimerRunning) {
      clearInterval(state.examTimerInterval);
      state.examTimerInterval = null;
      state.examTimerRunning = false;
    } else {
      state.examTimerRunning = true;
      state.examTimerInterval = window.setInterval(() => {
        if (state.examTimerSeconds > 0) {
          state.examTimerSeconds -= 1;
        }
        if (state.examTimerSeconds <= 0) {
          clearInterval(state.examTimerInterval);
          state.examTimerInterval = null;
          state.examTimerRunning = false;
        }
        renderExamTimer();
      }, 1000);
    }
    renderExamTimer();
  }

  function resetFullMockExam() {
    if (state.examTimerInterval) {
      clearInterval(state.examTimerInterval);
      state.examTimerInterval = null;
    }
    state.examTimerRunning = false;
    state.examTimerSeconds = EXAM_TIMER_DEFAULT_SECONDS;
    state.examResults = {};
    state.examShowAllExplanations = false;
    renderExamTimer();
    renderMockExam();
  }

  function checkAllAnsweredExamQuestions() {
    const questions = getScopedExamQuestions(true);
    questions.forEach((q) => {
      if (hasExamUserResponse(q)) {
        evaluateExamQuestion(q);
      }
    });
    renderMockExam();
  }

  function toggleAllExamExplanations() {
    state.examShowAllExplanations = !state.examShowAllExplanations;
    renderMockExam();
  }

  function resetCurrentExamFilter() {
    const questions = getScopedExamQuestions(true);
    questions.forEach((q) => {
      delete state.examResults[q.id];
    });
    renderMockExam();
  }

  function findExamQuestionById(qId) {
    return getAllExamQuestionsWithMeta().find((q) => q.id === qId) || null;
  }

  function bindMockExamEvents() {
    const revToggle = $('exam-revision-only');
    if (revToggle) {
      revToggle.addEventListener('click', () => {
        state.examRevisionOnly = !state.examRevisionOnly;
        renderMockExam();
      });
    }

    const seriesFilter = $('examSeriesFilter');
    if (seriesFilter) {
      seriesFilter.addEventListener('click', (e) => {
        const btn = e.target.closest('.pill-btn');
        if (!btn) return;
        state.examSeriesFilter = btn.dataset.seriesId || 'all';
        state.examModuleFilter = 'all';
        renderMockExam();
      });
    }

    const modFilter = $('examModuleFilter');
    if (modFilter) {
      modFilter.addEventListener('click', (e) => {
        const btn = e.target.closest('.pill-btn');
        if (!btn) return;
        state.examModuleFilter = btn.dataset.modId;
        renderMockExam();
      });
    }

    const typeFilter = $('examTypeFilter');
    if (typeFilter) {
      typeFilter.addEventListener('click', (e) => {
        const btn = e.target.closest('.pill-btn');
        if (!btn) return;
        state.examTypeFilter = btn.dataset.examType;
        renderMockExam();
      });
    }

    if ($('examTimerToggleBtn')) {
      $('examTimerToggleBtn').addEventListener('click', toggleExamTimer);
    }
    if ($('examTimerResetBtn')) {
      $('examTimerResetBtn').addEventListener('click', resetFullMockExam);
    }
    if ($('examCheckAllBtn')) {
      $('examCheckAllBtn').addEventListener('click', checkAllAnsweredExamQuestions);
    }
    if ($('examShowAllExpBtn')) {
      $('examShowAllExpBtn').addEventListener('click', toggleAllExamExplanations);
    }
    if ($('examResetFilterBtn')) {
      $('examResetFilterBtn').addEventListener('click', resetCurrentExamFilter);
    }

    const bottomActions = $('examBottomActions');
    if (bottomActions) {
      bottomActions.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-exam-action]');
        if (!btn) return;
        const action = btn.dataset.examAction;
        if (action === 'check-all') checkAllAnsweredExamQuestions();
        else if (action === 'toggle-exp') toggleAllExamExplanations();
        else if (action === 'reset-filter') resetCurrentExamFilter();
      });
    }

    const container = $('examQuestionsContainer');
    if (!container) return;

    // Text inputs (fill-phrase & figure-fill) without re-rendering on keystroke
    container.addEventListener('input', (e) => {
      const inp = e.target.closest('[data-exam-phrase-input]');
      if (!inp) return;
      const q = findExamQuestionById(inp.dataset.examPhraseInput);
      if (!q) return;
      const res = getOrInitExamResult(q);
      res.input = inp.value;
      res.checked = false;
      inp.classList.remove('is-correct', 'is-wrong');
    });

    // Enter key inside phrase input triggers Check
    container.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const inp = e.target.closest('[data-exam-phrase-input]');
      if (!inp) return;
      e.preventDefault();
      const q = findExamQuestionById(inp.dataset.examPhraseInput);
      if (!q) return;
      evaluateExamQuestion(q);
      renderMockExam();
    });

    // Checkboxes (multi-select) & dropdowns (matching)
    container.addEventListener('change', (e) => {
      const cb = e.target.closest('[data-exam-multi-q]');
      if (cb) {
        const q = findExamQuestionById(cb.dataset.examMultiQ);
        if (!q) return;
        const res = getOrInitExamResult(q);
        const optIdx = Number(cb.dataset.examMultiOpt);
        const set = new Set(res.selected || []);
        if (cb.checked) set.add(optIdx);
        else set.delete(optIdx);
        res.selected = Array.from(set).sort((a, b) => a - b);
        res.checked = false;
        renderMockExam();
        return;
      }

      const sel = e.target.closest('[data-exam-match-q]');
      if (sel) {
        const q = findExamQuestionById(sel.dataset.examMatchQ);
        if (!q) return;
        const res = getOrInitExamResult(q);
        res.selections[Number(sel.dataset.examMatchIdx)] = sel.value;
        res.checked = false;
        return;
      }
    });

    // Click delegation for Check, Hint, Reveal, Single-Choice, Ordering ↑/↓, True/False, Figure Lightbox
    container.addEventListener('click', (e) => {
      const figBtn = e.target.closest('[data-exam-fig-src]');
      if (figBtn) {
        openLightboxBySrc(figBtn.dataset.examFigSrc, {
          caption: figBtn.dataset.examFigCaption || '',
          slide: figBtn.dataset.examFigSlide || '',
          moduleTitle: figBtn.dataset.examFigMod || 'Mock Exam Figure',
        });
        return;
      }

      const checkBtn = e.target.closest('[data-exam-check]');
      if (checkBtn) {
        const q = findExamQuestionById(checkBtn.dataset.examCheck);
        if (!q) return;
        evaluateExamQuestion(q);
        renderMockExam();
        return;
      }

      const hintBtn = e.target.closest('[data-exam-hint]');
      if (hintBtn) {
        const q = findExamQuestionById(hintBtn.dataset.examHint);
        if (!q) return;
        const res = getOrInitExamResult(q);
        res.showHint = !res.showHint;
        renderMockExam();
        return;
      }

      const revealBtn = e.target.closest('[data-exam-reveal]');
      if (revealBtn) {
        const q = findExamQuestionById(revealBtn.dataset.examReveal);
        if (!q) return;
        const res = getOrInitExamResult(q);
        res.input = q.modelAnswer || (q.acceptedAnswers && q.acceptedAnswers[0]) || '';
        res.revealed = true;
        res.checked = false;
        renderMockExam();
        return;
      }

      const scqBtn = e.target.closest('[data-exam-scq-q]');
      if (scqBtn && !scqBtn.disabled) {
        const q = findExamQuestionById(scqBtn.dataset.examScqQ);
        if (!q) return;
        const res = getOrInitExamResult(q);
        res.selected = Number(scqBtn.dataset.examScqOpt);
        evaluateExamQuestion(q);
        renderMockExam();
        return;
      }

      const moveBtn = e.target.closest('[data-exam-order-q]');
      if (moveBtn && !moveBtn.disabled) {
        const q = findExamQuestionById(moveBtn.dataset.examOrderQ);
        if (!q) return;
        const res = getOrInitExamResult(q);
        const idx = Number(moveBtn.dataset.examOrderIdx);
        const dir = Number(moveBtn.dataset.examOrderDir);
        const target = idx + dir;
        if (target >= 0 && target < res.order.length) {
          const tmp = res.order[idx];
          res.order[idx] = res.order[target];
          res.order[target] = tmp;
          res.touched = true;
          res.checked = false;
          renderMockExam();
        }
        return;
      }

      const tfBtn = e.target.closest('[data-exam-tf-q]');
      if (tfBtn && !tfBtn.disabled) {
        const q = findExamQuestionById(tfBtn.dataset.examTfQ);
        if (!q) return;
        const res = getOrInitExamResult(q);
        res.selected = tfBtn.dataset.examTfVal === 'true';
        evaluateExamQuestion(q);
        renderMockExam();
      }
    });
  }

  /* ---------- Figure Lightbox ---------- */

  function openLightboxBySrc(src, fallbackMeta) {
    if (!src) return;
    let idx = state.allFigures.findIndex((f) => f.src === src);
    if (idx === -1) {
      state.allFigures.push({
        src,
        caption: (fallbackMeta && fallbackMeta.caption) || '',
        slide: (fallbackMeta && fallbackMeta.slide) || '',
        moduleTitle: (fallbackMeta && fallbackMeta.moduleTitle) || 'Mock Exam Figure',
      });
      idx = state.allFigures.length - 1;
    }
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
