#!/usr/bin/env python3
"""Normalize & validate module JSONs, generate data/bundle.js, render pdf_source.html, and compile PDF."""

from __future__ import annotations

import argparse
import html
import json
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

STUDY_SITE_DIR = Path(__file__).resolve().parent
DATA_DIR = STUDY_SITE_DIR / "data"
PARENT_DIR = STUDY_SITE_DIR.parent

PDF_FILENAME = "Molecular_Cancer_Final_Review_2026.pdf"
CHROME_BIN = Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")

REQUIRED_MODULE_KEYS = {
    "id",
    "order",
    "week",
    "title",
    "shortTitle",
    "professor",
    "sourceFile",
    "themeColor",
    "overview",
    "bigPictureFlow",
    "sections",
    "fillInTheBlank",
    "mcq",
    "flashcards",
}

REQUIRED_SECTION_KEYS = {
    "id",
    "heading",
    "slideRange",
    "summary",
    "keyPoints",
    "comparisonTable",
    "comparisonTables",
    "figures",
    "examAlerts",
}

VALID_ALERT_TYPES = {"must-know", "trap", "clinical-link"}
VALID_EXAM_QUESTION_TYPES = {
    "fill-phrase",
    "multi-select",
    "single-choice",
    "matching",
    "figure-fill",
    "ordering",
    "true-false",
}
LINDROTH_MODULE_ORDERS = {1, 2, 3, 6}
REVISION_FOCUS_MODULES = {"m2", "m5", "m8", "m9"}

PROFESSOR_SERIES: list[dict[str, Any]] = [
    {
        "id": "series-lindroth",
        "professor": "Prof. Anders Lindroth",
        "shortName": "Prof. Anders Lindroth",
        "subtitle": "Molecular Biology, Genetics, Chromosomes & Cancer Genomics",
        "moduleIds": ["m1", "m2", "m3", "m6"],
        "revisionFocusModules": ["m2"],
        "accentColor": "#1d4ed8",
    },
    {
        "id": "series-yslee",
        "professor": "Prof. Yong Sun Lee",
        "shortName": "Prof. Yong Sun Lee",
        "subtitle": "Central Dogma, Gene Regulation & Non-Coding RNA",
        "moduleIds": ["m4"],
        "revisionFocusModules": [],
        "accentColor": "#0f766e",
    },
    {
        "id": "series-kylee",
        "professor": "Prof. Kyung Yong Lee",
        "shortName": "Prof. Kyung Yong Lee",
        "subtitle": "Genomic Instability & DNA Damage Response",
        "moduleIds": ["m5"],
        "revisionFocusModules": ["m5"],
        "accentColor": "#b45309",
    },
    {
        "id": "series-gwak",
        "professor": "Prof. Ho-Shin Gwak",
        "shortName": "Prof. Ho-Shin Gwak",
        "subtitle": "Cell Cycle Radio-Sensitivity & p53–Mdm2 Regulation",
        "moduleIds": ["m9"],
        "revisionFocusModules": ["m9"],
        "accentColor": "#be123c",
    },
    {
        "id": "series-wjlee",
        "professor": "Prof. WonJae Lee",
        "shortName": "Prof. WonJae Lee",
        "subtitle": "Cancer Progression, Metastasis & Immune Paradigm",
        "moduleIds": ["m7"],
        "revisionFocusModules": [],
        "accentColor": "#7c3aed",
    },
    {
        "id": "series-ywkim",
        "professor": "Prof. Youngwook Kim",
        "shortName": "Prof. Youngwook Kim",
        "subtitle": "Molecular Target Therapy: Rational Drug Design (CML & BCR-ABL)",
        "moduleIds": ["m8"],
        "revisionFocusModules": ["m8"],
        "accentColor": "#0369a1",
    },
]


def esc(val: Any) -> str:
    """HTML-escape any value safely."""
    if val is None:
        return ""
    return html.escape(str(val), quote=True)


def _split_colon_point(text: str) -> tuple[str, str]:
    """Split 'Label: detail' into (label, detail) when clearly formatted."""
    idx = text.find(": ")
    if 2 <= idx <= 75 and "http" not in text[:idx].lower():
        return text[:idx].strip(), text[idx + 2 :].strip()
    return "", text.strip()


def _normalize_table(raw_tbl: Any) -> dict[str, Any] | None:
    if not isinstance(raw_tbl, dict):
        return None
    return {
        "caption": raw_tbl.get("caption") or raw_tbl.get("title") or "",
        "headers": raw_tbl.get("headers") or [],
        "rows": raw_tbl.get("rows") or [],
    }


def normalize_module(raw: dict[str, Any]) -> dict[str, Any]:
    """Normalize minor schema variations across module JSONs into canonical format."""
    mod = dict(raw)

    # Normalize overview (may be a string or a structured dict with summary/keyTakeaways)
    raw_overview = raw.get("overview", "")
    if isinstance(raw_overview, dict):
        mod["overview"] = str(
            raw_overview.get("summary")
            or raw_overview.get("description")
            or raw_overview.get("text")
            or ""
        ).strip()
    else:
        mod["overview"] = str(raw_overview or "").strip()

    # Normalize bigPictureFlow (may be strings or dicts with step/title/label/description/detail)
    norm_flow: list[str] = []
    for item in raw.get("bigPictureFlow", []):
        if isinstance(item, dict):
            step_num = item.get("step")
            title = str(item.get("title") or item.get("label") or "").strip()
            detail = str(item.get("description") or item.get("detail") or "").strip()
            if title:
                label = f"{step_num}. {title}" if step_num is not None else title
                norm_flow.append(label)
            elif detail:
                norm_flow.append(detail)
        elif isinstance(item, str) and item.strip():
            norm_flow.append(item.strip())
    mod["bigPictureFlow"] = norm_flow

    # Normalize sections
    norm_sections: list[dict[str, Any]] = []
    for sec in raw.get("sections", []):
        heading = sec.get("heading") or sec.get("title") or ""
        slide_range = sec.get("slideRange")
        if not slide_range and sec.get("slides"):
            slide_range = f"Slides {sec['slides']}"
        slide_range = str(slide_range or "")

        # Key points + concepts + keyConcepts
        key_points: list[dict[str, Any]] = []
        for kp in sec.get("keyPoints", []):
            if isinstance(kp, dict):
                key_points.append(
                    {
                        "label": str(kp.get("label", "")),
                        "detail": str(kp.get("detail", "")),
                        "highYield": bool(kp.get("highYield", False)),
                    }
                )
            elif isinstance(kp, str) and kp.strip():
                lbl, det = _split_colon_point(kp)
                key_points.append({"label": lbl, "detail": det, "highYield": False})

        for kc in sec.get("keyConcepts", []):
            if isinstance(kc, dict):
                c_head = str(kc.get("heading", "")).strip()
                for pt in kc.get("points", []):
                    if isinstance(pt, str) and pt.strip():
                        lbl, det = _split_colon_point(pt)
                        key_points.append(
                            {
                                "label": lbl or c_head,
                                "detail": det,
                                "highYield": False,
                            }
                        )

        for con in sec.get("concepts", []):
            if isinstance(con, dict):
                if "bullets" in con:
                    c_head = str(con.get("heading", "")).strip()
                    for b in con.get("bullets", []):
                        if isinstance(b, str) and b.strip():
                            key_points.append(
                                {"label": c_head, "detail": b.strip(), "highYield": False}
                            )
                elif "term" in con:
                    key_points.append(
                        {
                            "label": str(con.get("term", "")),
                            "detail": str(con.get("explanation", "")),
                            "highYield": False,
                        }
                    )

        # Comparison tables (supports single or multiple tables per section)
        tables_list: list[dict[str, Any]] = []
        if sec.get("comparisonTable"):
            t = _normalize_table(sec["comparisonTable"])
            if t:
                tables_list.append(t)
        for t_key in ("comparisonTables", "tables"):
            if isinstance(sec.get(t_key), list):
                for raw_t in sec[t_key]:
                    t = _normalize_table(raw_t)
                    if t:
                        tables_list.append(t)

        # Figures
        norm_figs: list[dict[str, Any]] = []
        for fig in sec.get("figures", []):
            if isinstance(fig, dict):
                slide_val = fig.get("slide", "")
                if isinstance(slide_val, int):
                    slide_str = f"Slide {slide_val}"
                else:
                    slide_str = str(slide_val or "")
                norm_figs.append(
                    {
                        "src": str(fig.get("src", "")),
                        "caption": str(fig.get("caption", "")),
                        "slide": slide_str,
                    }
                )

        # Exam alerts
        norm_alerts: list[dict[str, Any]] = []
        for al in sec.get("examAlerts", []):
            if isinstance(al, dict):
                norm_alerts.append(
                    {
                        "type": al.get("type", "must-know"),
                        "title": str(al.get("title", "")),
                        "content": str(al.get("content") or al.get("detail") or ""),
                    }
                )

        norm_sections.append(
            {
                "id": sec.get("id", ""),
                "heading": heading,
                "slideRange": slide_range,
                "summary": str(sec.get("summary", "")),
                "keyPoints": key_points,
                "comparisonTable": tables_list[0] if tables_list else None,
                "comparisonTables": tables_list,
                "figures": norm_figs,
                "examAlerts": norm_alerts,
            }
        )

    mod["sections"] = norm_sections

    # Normalize Fill-in-the-Blank
    norm_fitb: list[dict[str, Any]] = []
    for q in raw.get("fillInTheBlank", []):
        raw_sent = str(q.get("sentence") or q.get("prompt") or q.get("question") or "")
        sentence = re.sub(r"_{3,}", "_____", raw_sent)
        blank_count = sentence.count("_____")

        blanks: list[str]
        if isinstance(q.get("blanks"), list):
            blanks = [str(b) for b in q["blanks"]]
        elif "answer" in q and q["answer"] is not None:
            ans_str = str(q["answer"]).strip()
            if blank_count == 1:
                blanks = [ans_str]
            else:
                parts = [p.strip() for p in re.split(r"(?:\s+and\s+|\s*&\s*|\s*[,;]\s*)", ans_str) if p.strip()]
                blanks = parts if len(parts) == blank_count else [ans_str]
        else:
            blanks = []

        raw_acc = q.get("acceptedAnswers") if "acceptedAnswers" in q else q.get("acceptableAnswers")
        accepted: list[list[str]] = []
        if isinstance(raw_acc, list) and raw_acc:
            if all(isinstance(item, list) for item in raw_acc):
                accepted = [[str(x) for x in grp] for grp in raw_acc]
            else:
                flat = [str(x) for x in raw_acc]
                if blank_count == 1:
                    merged = list(dict.fromkeys(blanks + flat))
                    accepted = [merged]
                else:
                    buckets: list[list[str]] = [[b] for b in blanks]
                    for variant in flat:
                        parts = [
                            p.strip()
                            for p in re.split(r"(?:\s+and\s+|\s*&\s*|\s*[,;]\s*)", variant)
                            if p.strip()
                        ]
                        if len(parts) == blank_count:
                            for idx_b, part in enumerate(parts):
                                if part not in buckets[idx_b]:
                                    buckets[idx_b].append(part)
                    accepted = buckets
        elif blanks:
            accepted = [[b] for b in blanks]

        norm_fitb.append(
            {
                "id": q.get("id", ""),
                "sentence": sentence,
                "blanks": blanks,
                "acceptedAnswers": accepted,
                "hint": str(q.get("hint") or ""),
                "explanation": str(q.get("explanation") or ""),
            }
        )
    mod["fillInTheBlank"] = norm_fitb

    # Normalize MCQ
    norm_mcq: list[dict[str, Any]] = []
    for q in raw.get("mcq", []):
        ans_idx = q["answerIndex"] if "answerIndex" in q else q.get("correctIndex")
        norm_mcq.append(
            {
                "id": q.get("id", ""),
                "question": str(q.get("question", "")),
                "options": [str(o) for o in q.get("options", [])],
                "answerIndex": ans_idx,
                "explanation": str(q.get("explanation") or ""),
            }
        )
    mod["mcq"] = norm_mcq

    # Normalize Flashcards
    norm_fc: list[dict[str, Any]] = []
    for card in raw.get("flashcards", []):
        term = str(card.get("term") or card.get("front") or card.get("frontEn") or "")
        cat = card.get("category")
        if not cat:
            if card.get("slide"):
                cat = f"Slide {card['slide']}"
            elif card.get("slideRef"):
                cat = str(card["slideRef"])
            else:
                cat = "Key Concept"

        if isinstance(card.get("en"), dict):
            en_obj = {
                "definition": str(card["en"].get("definition", "")),
                "example": str(card["en"].get("example", "")),
            }
        else:
            en_obj = {
                "definition": str(
                    card.get("definition")
                    or card.get("definitionEn")
                    or card.get("backEn")
                    or ""
                ),
                "example": str(card.get("example") or card.get("exampleEn") or ""),
            }

        if isinstance(card.get("vi"), dict):
            vi_obj = {
                "termVi": str(card["vi"].get("termVi", "")),
                "definition": str(card["vi"].get("definition", "")),
                "example": str(card["vi"].get("example", "")),
            }
        else:
            ex_vi = str(card.get("exampleVi") or "").strip()
            tip_vi = str(card.get("memoryTipVi") or card.get("examTipVi") or "").strip()
            combined_vi_ex = ex_vi
            if tip_vi and tip_vi not in ex_vi:
                combined_vi_ex = f"{ex_vi} (Mẹo nhớ: {tip_vi})" if ex_vi else tip_vi
            vi_obj = {
                "termVi": str(card.get("termVi") or card.get("frontVi") or term),
                "definition": str(card.get("definitionVi") or card.get("backVi") or ""),
                "example": combined_vi_ex,
            }

        norm_fc.append(
            {
                "id": card.get("id", ""),
                "term": term,
                "category": str(cat),
                "en": en_obj,
                "vi": vi_obj,
            }
        )
    mod["flashcards"] = norm_fc

    # Auto-assign highYield tags for modules whose raw JSON omitted explicit highYield flags
    _assign_high_yield_tags(mod)

    return mod


_ADMIN_PREFIXES = (
    "reading assignment",
    "recommended literature",
    "week ",
    "more about",
    "course schedule",
    "syllabus",
    "see also",
    "reference:",
)


def _assign_high_yield_tags(mod: dict[str, Any]) -> None:
    """Tag the most exam-relevant keyPoints as highYield when a module has none explicitly set."""
    existing_hy = sum(
        1 for sec in mod.get("sections", []) for kp in sec.get("keyPoints", []) if kp.get("highYield")
    )
    if existing_hy > 0:
        return

    # Collect high-value exam terms from this module's FIB blanks, flashcards, and MCQ answers
    exact_terms: set[str] = set()
    for q in mod.get("fillInTheBlank", []):
        for b in q.get("blanks", []):
            b_clean = b.strip().lower()
            if len(b_clean) >= 3:
                exact_terms.add(b_clean)
    for fc in mod.get("flashcards", []):
        t = fc.get("term", "").strip().lower()
        if len(t) >= 3:
            exact_terms.add(t)
            # Also add parenthetical acronym or base phrase
            for part in re.split(r"[()/,:]+", t):
                p = part.strip()
                if len(p) >= 3:
                    exact_terms.add(p)

    for sec in mod.get("sections", []):
        kps = sec.get("keyPoints", [])
        if not kps:
            continue

        # Section-specific alert words
        alert_tokens: set[str] = set()
        for al in sec.get("examAlerts", []):
            for tok in re.findall(r"[A-Za-z0-9'\-]{4,}", f"{al.get('title', '')} {al.get('content', '')}"):
                low = tok.lower()
                if low not in {
                    "that", "this", "with", "from", "into", "when", "where", "which",
                    "their", "there", "these", "those", "because", "between", "during",
                    "without", "cells", "cancer", "memorize", "remember", "slide", "slides",
                    "exam", "trap", "must", "know", "only", "most", "more", "than", "both",
                }:
                    alert_tokens.add(low)

        scored: list[tuple[int, int]] = []
        for idx, kp in enumerate(kps):
            full_text = f"{kp.get('label', '')} {kp.get('detail', '')}".strip()
            low_text = full_text.lower()
            low_detail = kp.get("detail", "").strip().lower()
            if any(low_text.startswith(pref) or low_detail.startswith(pref) for pref in _ADMIN_PREFIXES):
                scored.append((-100, idx))
                continue

            score = 0
            for term in exact_terms:
                if term in low_text:
                    score += 3
            for tok in alert_tokens:
                if tok in low_text:
                    score += 1
            if re.search(r"\b\d+(?:\.\d+)?\s*(?:%|bp|kb|kbp|mb|mbp|nm|s|mm3|mg|um|μm|°c|hrs?|years?|months?)\b", low_text):
                score += 2
            if re.search(r"(?:5'|3'|t\(\d+;\d+\)|3:1|h3k\d|p210|t315i|g12c|dfg-out)", low_text):
                score += 3
            scored.append((score, idx))

        eligible = [(sc, idx) for sc, idx in scored if sc > -100]
        if not eligible:
            continue
        eligible.sort(key=lambda pair: (-pair[0], pair[1]))
        target_count = max(2, round(len(eligible) * 0.58)) if len(eligible) >= 3 else len(eligible)
        chosen = {idx for _, idx in eligible[:target_count]}
        for idx in chosen:
            kps[idx]["highYield"] = True


def validate_modules(modules: list[dict[str, Any]], expected_count: int | None = None) -> list[str]:
    """Return a list of validation errors across all normalized modules."""
    errors: list[str] = []

    if expected_count is not None and len(modules) != expected_count:
        errors.append(
            f"Expected {expected_count} module JSON files in {DATA_DIR}, found {len(modules)}."
        )
    elif not modules:
        errors.append(f"No module*.json files found in {DATA_DIR}.")

    seen_ids: set[str] = set()
    seen_orders: set[int] = set()
    seen_q_ids: set[str] = set()
    seen_fc_ids: set[str] = set()

    for idx, mod in enumerate(modules):
        prefix = f"Module[{idx}] ({mod.get('id', 'unknown')})"

        missing = sorted(REQUIRED_MODULE_KEYS - set(mod.keys()))
        if missing:
            errors.append(f"{prefix}: missing required keys: {missing}")
            continue

        mod_id = mod["id"]
        if not isinstance(mod_id, str) or not mod_id.strip():
            errors.append(f"{prefix}: 'id' must be a non-empty string.")
        elif mod_id in seen_ids:
            errors.append(f"{prefix}: duplicate module id '{mod_id}'.")
        seen_ids.add(mod_id)

        if not isinstance(mod.get("overview"), str) or not mod["overview"].strip():
            errors.append(f"{prefix}: 'overview' must be a non-empty string.")
        if not isinstance(mod.get("bigPictureFlow"), list) or any(
            not isinstance(x, str) or not x.strip() for x in mod["bigPictureFlow"]
        ):
            errors.append(f"{prefix}: 'bigPictureFlow' must be a list of non-empty strings.")

        order = mod["order"]
        if not isinstance(order, int) or isinstance(order, bool):
            errors.append(f"{prefix}: 'order' must be an integer.")
        elif order in seen_orders:
            errors.append(f"{prefix}: duplicate module order {order}.")
        else:
            seen_orders.add(order)

        if not isinstance(mod["bigPictureFlow"], list) or not mod["bigPictureFlow"]:
            errors.append(f"{prefix}: 'bigPictureFlow' must be a non-empty list.")

        # Validate sections
        sections = mod["sections"]
        if not isinstance(sections, list) or not sections:
            errors.append(f"{prefix}: 'sections' must be a non-empty list.")
        else:
            for s_idx, sec in enumerate(sections):
                sp = f"{prefix} -> section[{s_idx}] ({sec.get('id', '?')})"
                s_missing = sorted(REQUIRED_SECTION_KEYS - set(sec.keys()))
                if s_missing:
                    errors.append(f"{sp}: missing required keys: {s_missing}")
                    continue

                if not sec["heading"].strip():
                    errors.append(f"{sp}: empty section heading.")

                if not isinstance(sec["keyPoints"], list):
                    errors.append(f"{sp}: 'keyPoints' must be a list.")
                else:
                    for k_idx, kp in enumerate(sec["keyPoints"]):
                        if not isinstance(kp, dict):
                            errors.append(f"{sp} -> keyPoint[{k_idx}]: must be an object.")
                            continue
                        for req_k in ("label", "detail", "highYield"):
                            if req_k not in kp:
                                errors.append(f"{sp} -> keyPoint[{k_idx}]: missing '{req_k}'.")
                        if "highYield" in kp and not isinstance(kp["highYield"], bool):
                            errors.append(f"{sp} -> keyPoint[{k_idx}]: 'highYield' must be bool.")

                for t_idx, tbl in enumerate(sec.get("comparisonTables", [])):
                    headers = tbl.get("headers", [])
                    rows = tbl.get("rows", [])
                    if not isinstance(headers, list) or not headers:
                        errors.append(f"{sp} -> table[{t_idx}]: 'headers' must be non-empty list.")
                    if not isinstance(rows, list):
                        errors.append(f"{sp} -> table[{t_idx}]: 'rows' must be list.")
                    else:
                        for r_idx, row in enumerate(rows):
                            if not isinstance(row, list) or len(row) != len(headers):
                                errors.append(
                                    f"{sp} -> table[{t_idx}] row[{r_idx}]: expected {len(headers)} cells, got {len(row) if isinstance(row, list) else 'non-list'}."
                                )

                figs = sec["figures"]
                if not isinstance(figs, list):
                    errors.append(f"{sp}: 'figures' must be a list.")
                else:
                    for f_idx, fig in enumerate(figs):
                        src = fig.get("src", "")
                        if not isinstance(src, str) or not src.strip():
                            errors.append(f"{sp} -> figure[{f_idx}]: empty 'src'.")
                        else:
                            fig_path = (STUDY_SITE_DIR / src).resolve()
                            if not fig_path.is_file() or fig_path.stat().st_size == 0:
                                errors.append(
                                    f"{sp} -> figure[{f_idx}]: missing or empty asset file '{src}' (expected at {fig_path})."
                                )

                alerts = sec["examAlerts"]
                if not isinstance(alerts, list):
                    errors.append(f"{sp}: 'examAlerts' must be a list.")
                else:
                    for a_idx, al in enumerate(alerts):
                        atype = al.get("type")
                        if atype not in VALID_ALERT_TYPES:
                            errors.append(
                                f"{sp} -> examAlert[{a_idx}]: invalid type '{atype}', expected one of {sorted(VALID_ALERT_TYPES)}."
                            )
                        for ak in ("title", "content"):
                            if not isinstance(al.get(ak), str) or not al[ak].strip():
                                errors.append(f"{sp} -> examAlert[{a_idx}]: missing or empty '{ak}'.")

        # Validate Fill-in-the-Blank
        for q_idx, q in enumerate(mod["fillInTheBlank"]):
            qp = f"{prefix} -> fitb[{q_idx}] ({q.get('id', '?')})"
            qid = q.get("id")
            if qid in seen_q_ids:
                errors.append(f"{qp}: duplicate question id '{qid}'.")
            seen_q_ids.add(qid)

            sentence = q.get("sentence", "")
            blanks = q.get("blanks", [])
            accepted = q.get("acceptedAnswers", [])
            blank_count = sentence.count("_____")
            if blank_count < 1:
                errors.append(f"{qp}: sentence must contain at least one '_____' placeholder.")
            if not (blank_count == len(blanks) == len(accepted)):
                errors.append(
                    f"{qp}: mismatch between '_____' count ({blank_count}), len(blanks) ({len(blanks)}), and len(acceptedAnswers) ({len(accepted)})."
                )
            else:
                for b_i, ans_group in enumerate(accepted):
                    if not isinstance(ans_group, list) or not ans_group or not all(
                        isinstance(a, str) and a.strip() for a in ans_group
                    ):
                        errors.append(
                            f"{qp}: acceptedAnswers[{b_i}] must be a non-empty list of strings."
                        )

        # Validate MCQ
        for q_idx, q in enumerate(mod["mcq"]):
            qp = f"{prefix} -> mcq[{q_idx}] ({q.get('id', '?')})"
            qid = q.get("id")
            if qid in seen_q_ids:
                errors.append(f"{qp}: duplicate question id '{qid}'.")
            seen_q_ids.add(qid)

            opts = q.get("options", [])
            ans_idx = q.get("answerIndex")
            if not isinstance(opts, list) or len(opts) != 4:
                errors.append(f"{qp}: 'options' must contain exactly 4 choices.")
            if (
                not isinstance(ans_idx, int)
                or isinstance(ans_idx, bool)
                or not (0 <= ans_idx < 4)
            ):
                errors.append(f"{qp}: 'answerIndex' must be int in [0, 3], got {ans_idx!r}.")

        # Validate Flashcards
        for c_idx, card in enumerate(mod["flashcards"]):
            cp = f"{prefix} -> flashcard[{c_idx}] ({card.get('id', '?')})"
            cid = card.get("id")
            if cid in seen_fc_ids:
                errors.append(f"{cp}: duplicate flashcard id '{cid}'.")
            seen_fc_ids.add(cid)

            if not card.get("term"):
                errors.append(f"{cp}: missing 'term'.")
            en_obj = card.get("en", {})
            if not en_obj.get("definition"):
                errors.append(f"{cp}: 'en.definition' must be non-empty.")
            vi_obj = card.get("vi", {})
            if not vi_obj.get("termVi") or not vi_obj.get("definition"):
                errors.append(f"{cp}: 'vi.termVi' and 'vi.definition' must be non-empty.")

    return errors


def load_modules() -> list[dict[str, Any]]:
    """Load, normalize, and sort all module*.json files under data/."""
    files = sorted(DATA_DIR.glob("module*.json"))
    modules: list[dict[str, Any]] = []
    for path in files:
        with path.open("r", encoding="utf-8") as fh:
            raw = json.load(fh)
        modules.append(normalize_module(raw))
    modules.sort(key=lambda m: (m.get("order", 999), m.get("id", "")))
    return modules


def _infer_exam_order(raw: dict[str, Any], path: Path) -> int:
    """Infer integer module order (1..9+) from exam bank JSON or filename."""
    for key in ("moduleOrder", "order"):
        val = raw.get(key)
        if isinstance(val, int) and not isinstance(val, bool):
            return val
    mod_id = str(raw.get("moduleId") or "")
    m = re.search(r"m(\d+)", mod_id, re.IGNORECASE) or re.search(r"m(\d+)", path.stem, re.IGNORECASE)
    return int(m.group(1)) if m else 999


def normalize_exam_bank(raw: dict[str, Any], path: Path) -> dict[str, Any]:
    """Normalize minor schema variations across exam_bank_m*.json files."""
    order = _infer_exam_order(raw, path)
    mod_id = str(raw.get("moduleId") or (f"m{order}" if order != 999 else path.stem)).strip()
    if re.fullmatch(r"module\d+", mod_id, re.IGNORECASE):
        mod_id = "m" + re.sub(r"\D+", "", mod_id)

    lindroth_priority = raw.get("lindrothPriority")
    if not isinstance(lindroth_priority, bool):
        prof_str = str(raw.get("professor") or "").lower()
        lindroth_priority = ("lindroth" in prof_str) or (order in LINDROTH_MODULE_ORDERS)

    norm_questions: list[dict[str, Any]] = []
    for idx, q in enumerate(raw.get("questions", [])):
        if not isinstance(q, dict):
            continue
        q_type = str(q.get("type") or "").strip()
        qid = str(q.get("id") or f"{mod_id}_ex_{idx + 1}").strip()
        prompt = str(q.get("prompt") or q.get("question") or q.get("statement") or "").strip()
        explanation = str(q.get("explanation") or q.get("rationale") or "").strip()

        item: dict[str, Any] = {
            "id": qid,
            "type": q_type,
            "prompt": prompt,
            "explanation": explanation,
            "revisionFocus": bool(q.get("revisionFocus", False)),
        }
        if q.get("slideRef") or q.get("slide"):
            item["slideRef"] = str(q.get("slideRef") or q.get("slide")).strip()
        if q.get("topic"):
            item["topic"] = str(q["topic"]).strip()
        if q.get("difficulty"):
            item["difficulty"] = str(q["difficulty"]).strip()
        if isinstance(q.get("highYield"), bool):
            item["highYield"] = q["highYield"]

        if q_type in ("fill-phrase", "figure-fill"):
            model_ans = str(q.get("modelAnswer") or q.get("answer") or "").strip()
            acc_raw = q.get("acceptedAnswers") if "acceptedAnswers" in q else q.get("acceptableAnswers")
            accepted = [str(a).strip() for a in acc_raw if str(a).strip()] if isinstance(acc_raw, list) else []
            if model_ans and model_ans not in accepted:
                accepted = [model_ans] + accepted
            elif not model_ans and accepted:
                model_ans = accepted[0]
            req_kw_raw = q.get("requiredKeywords")
            req_kw = [str(k).strip() for k in req_kw_raw if str(k).strip()] if isinstance(req_kw_raw, list) else []

            item["wordHint"] = str(q.get("wordHint") or "3–5 words").strip()
            item["modelAnswer"] = model_ans
            item["acceptedAnswers"] = accepted
            item["requiredKeywords"] = req_kw
            if q.get("hint"):
                item["hint"] = str(q["hint"]).strip()

            if q_type == "figure-fill":
                item["figureSrc"] = str(q.get("figureSrc") or q.get("src") or "").strip()
                item["figureCaption"] = str(q.get("figureCaption") or q.get("caption") or "").strip()
                if q.get("figureSlide"):
                    item["figureSlide"] = str(q["figureSlide"]).strip()

        elif q_type == "multi-select":
            opts = [str(o).strip() for o in q.get("options", [])] if isinstance(q.get("options"), list) else []
            raw_indices = q.get("correctIndices") if "correctIndices" in q else q.get("answerIndices")
            indices = (
                [i for i in raw_indices if isinstance(i, int) and not isinstance(i, bool)]
                if isinstance(raw_indices, list)
                else []
            )
            item["options"] = opts
            item["correctIndices"] = sorted(set(indices))

        elif q_type == "single-choice":
            opts = [str(o).strip() for o in q.get("options", [])] if isinstance(q.get("options"), list) else []
            ans_idx = q["correctIndex"] if "correctIndex" in q else q.get("answerIndex")
            item["options"] = opts
            item["correctIndex"] = ans_idx

        elif q_type == "matching":
            pairs: list[dict[str, str]] = []
            for p in q.get("pairs", []):
                if isinstance(p, dict):
                    pairs.append(
                        {
                            "left": str(p.get("left") or "").strip(),
                            "right": str(p.get("right") or "").strip(),
                        }
                    )
            item["pairs"] = pairs

        elif q_type == "ordering":
            raw_items = (
                q.get("itemsInCorrectOrder")
                if "itemsInCorrectOrder" in q
                else q.get("correctOrder") or q.get("items")
            )
            item["itemsInCorrectOrder"] = (
                [str(x).strip() for x in raw_items if str(x).strip()] if isinstance(raw_items, list) else []
            )

        elif q_type == "true-false":
            raw_ans = (
                q["correctAnswer"]
                if "correctAnswer" in q
                else q["answer"]
                if "answer" in q
                else q.get("isTrue")
            )
            item["correctAnswer"] = raw_ans
            if q.get("correction"):
                item["correction"] = str(q["correction"]).strip()

        norm_questions.append(item)

    bank: dict[str, Any] = {
        "moduleId": mod_id,
        "moduleOrder": order,
        "week": str(raw.get("week") or "").strip(),
        "title": str(raw.get("title") or "").strip(),
        "shortTitle": str(raw.get("shortTitle") or "").strip(),
        "professor": str(raw.get("professor") or "").strip(),
        "lindrothPriority": lindroth_priority,
        "coverageAudit": raw.get("coverageAudit") if isinstance(raw.get("coverageAudit"), dict) else None,
        "questions": norm_questions,
        "_sourceFile": path.name,
    }
    return bank


def load_exam_banks() -> list[dict[str, Any]]:
    """Discover, load, normalize, and sort all data/exam_bank_m*.json files."""
    files = sorted(DATA_DIR.glob("exam_bank_m*.json"))
    banks: list[dict[str, Any]] = []
    for path in files:
        with path.open("r", encoding="utf-8") as fh:
            raw = json.load(fh)
        banks.append(normalize_exam_bank(raw, path))
    banks.sort(key=lambda b: (b.get("moduleOrder", 999), b.get("_sourceFile", "")))
    return banks


def validate_exam_banks(exam_banks: list[dict[str, Any]]) -> list[str]:
    """Validate all discovered exam_bank_m*.json payloads."""
    errors: list[str] = []
    seen_q_ids: set[str] = set()
    seen_mod_ids: set[str] = set()

    for b_idx, bank in enumerate(exam_banks):
        bp = f"ExamBank[{b_idx}] ({bank.get('_sourceFile', bank.get('moduleId', '?'))})"
        mod_id = bank.get("moduleId", "")
        if not isinstance(mod_id, str) or not mod_id.strip():
            errors.append(f"{bp}: missing or empty 'moduleId'.")
        elif mod_id in seen_mod_ids:
            errors.append(f"{bp}: duplicate exam bank for moduleId '{mod_id}'.")
        seen_mod_ids.add(mod_id)

        questions = bank.get("questions")
        if not isinstance(questions, list) or not questions:
            errors.append(f"{bp}: 'questions' must be a non-empty list.")
            continue

        for q_idx, q in enumerate(questions):
            qp = f"{bp} -> question[{q_idx}] ({q.get('id', '?')})"
            qid = q.get("id", "")
            if not isinstance(qid, str) or not qid.strip():
                errors.append(f"{qp}: missing or empty 'id'.")
            elif qid in seen_q_ids:
                errors.append(f"{qp}: duplicate question id '{qid}'.")
            seen_q_ids.add(qid)

            qtype = q.get("type", "")
            if qtype not in VALID_EXAM_QUESTION_TYPES:
                errors.append(
                    f"{qp}: invalid type '{qtype}', expected one of {sorted(VALID_EXAM_QUESTION_TYPES)}."
                )
                continue

            if not q.get("prompt"):
                errors.append(f"{qp}: missing or empty 'prompt'.")
            if not q.get("explanation"):
                errors.append(f"{qp}: missing or empty 'explanation'.")

            if qtype in ("fill-phrase", "figure-fill"):
                has_ans = bool(q.get("modelAnswer") or q.get("acceptedAnswers") or q.get("requiredKeywords"))
                if not has_ans:
                    errors.append(
                        f"{qp}: must provide at least one of 'modelAnswer', 'acceptedAnswers', or 'requiredKeywords'."
                    )
                if qtype == "figure-fill":
                    fig_src = q.get("figureSrc", "")
                    if not isinstance(fig_src, str) or not fig_src.strip():
                        errors.append(f"{qp}: missing or empty 'figureSrc'.")
                    else:
                        fig_path = (STUDY_SITE_DIR / fig_src).resolve()
                        if not fig_path.is_file() or fig_path.stat().st_size == 0:
                            errors.append(
                                f"{qp}: missing or empty figure asset '{fig_src}' (expected at {fig_path})."
                            )

            elif qtype == "multi-select":
                opts = q.get("options", [])
                c_idxs = q.get("correctIndices", [])
                if not isinstance(opts, list) or len(opts) < 2 or any(not o for o in opts):
                    errors.append(f"{qp}: 'options' must be a list of >= 2 non-empty strings.")
                if not isinstance(c_idxs, list) or not c_idxs:
                    errors.append(f"{qp}: 'correctIndices' must be a non-empty list of valid indices.")
                elif any(not (0 <= i < len(opts)) for i in c_idxs):
                    errors.append(f"{qp}: 'correctIndices' contains out-of-range index: {c_idxs}.")

            elif qtype == "single-choice":
                opts = q.get("options", [])
                c_idx = q.get("correctIndex")
                if not isinstance(opts, list) or len(opts) < 2 or any(not o for o in opts):
                    errors.append(f"{qp}: 'options' must be a list of >= 2 non-empty strings.")
                if (
                    not isinstance(c_idx, int)
                    or isinstance(c_idx, bool)
                    or not (0 <= c_idx < len(opts))
                ):
                    errors.append(f"{qp}: 'correctIndex' must be int in [0, {max(0, len(opts) - 1)}], got {c_idx!r}.")

            elif qtype == "matching":
                pairs = q.get("pairs", [])
                if not isinstance(pairs, list) or len(pairs) < 2:
                    errors.append(f"{qp}: 'pairs' must contain at least 2 left/right pairs.")
                else:
                    for p_idx, pair in enumerate(pairs):
                        if not pair.get("left") or not pair.get("right"):
                            errors.append(f"{qp} -> pair[{p_idx}]: both 'left' and 'right' must be non-empty.")

            elif qtype == "ordering":
                items = q.get("itemsInCorrectOrder", [])
                if not isinstance(items, list) or len(items) < 2:
                    errors.append(f"{qp}: 'itemsInCorrectOrder' must contain at least 2 non-empty items.")

            elif qtype == "true-false":
                if not isinstance(q.get("correctAnswer"), bool):
                    errors.append(f"{qp}: 'correctAnswer' must be a boolean, got {q.get('correctAnswer')!r}.")

    return errors


def write_bundle_js(modules: list[dict[str, Any]], exam_banks: list[dict[str, Any]] | None = None) -> Path:
    """Write window.STUDY_DATA bundle for offline/file:// and GitHub Pages consumption."""
    bundle_path = DATA_DIR / "bundle.js"
    clean_banks = []
    for bank in exam_banks or []:
        b_copy = {k: v for k, v in bank.items() if not k.startswith("_")}
        clean_banks.append(b_copy)

    payload = {
        "courseCode": "SC5001",
        "courseTitle": "SC5001 Molecular & Cellular Approaches to Human Cancer",
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "professorSeries": PROFESSOR_SERIES,
        "revisionFocusModules": sorted(REVISION_FOCUS_MODULES),
        "modules": modules,
        "examBank": clean_banks,
    }
    js_content = (
        "// Auto-generated by build_artifacts.py — do not edit manually.\n"
        f"window.STUDY_DATA = {json.dumps(payload, ensure_ascii=False, indent=2)};\n"
    )
    bundle_path.write_text(js_content, encoding="utf-8")
    return bundle_path


def render_pdf_html(modules: list[dict[str, Any]]) -> Path:
    """Generate publication-grade print HTML for Chrome headless PDF export."""
    professors: list[str] = []
    for mod in modules:
        prof = str(mod.get("professor", "")).strip()
        if prof and prof not in professors:
            professors.append(prof)

    total_sections = sum(len(m["sections"]) for m in modules)
    total_figures = sum(len(s["figures"]) for m in modules for s in m["sections"])
    total_fitb = sum(len(m["fillInTheBlank"]) for m in modules)
    total_mcq = sum(len(m["mcq"]) for m in modules)
    total_fc = sum(len(m["flashcards"]) for m in modules)

    mod_by_id = {m["id"]: m for m in modules}
    assigned_ids: set[str] = set()
    roadmap_series_parts: list[str] = []

    for series in PROFESSOR_SERIES:
        series_mods = [mod_by_id[mid] for mid in series["moduleIds"] if mid in mod_by_id]
        if not series_mods:
            continue
        assigned_ids.update(m["id"] for m in series_mods)
        mod_rows = []
        for m in series_mods:
            rev_badge = (
                '<span class="rev-focus-badge">&#9733; 23 Dec Focus</span>'
                if m["id"] in REVISION_FOCUS_MODULES
                else ""
            )
            mod_rows.append(
                f"""
                <div class="roadmap-mod-row" style="border-left-color: {esc(m['themeColor'])};">
                  <div class="roadmap-meta">Module {esc(m['order'])} &middot; {esc(m['week'])} {rev_badge}</div>
                  <div class="roadmap-title">{esc(m['shortTitle'])}</div>
                </div>"""
            )
        roadmap_series_parts.append(
            f"""
            <div class="roadmap-series-card" style="border-top-color: {esc(series['accentColor'])};">
              <div class="roadmap-series-head">
                <div class="roadmap-series-prof">{esc(series['professor'])}</div>
                <div class="roadmap-series-sub">{esc(series['subtitle'])}</div>
              </div>
              <div class="roadmap-series-mods">{''.join(mod_rows)}</div>
            </div>"""
        )

    leftover_mods = [m for m in modules if m["id"] not in assigned_ids]
    if leftover_mods:
        mod_rows = []
        for m in leftover_mods:
            rev_badge = (
                '<span class="rev-focus-badge">&#9733; 23 Dec Focus</span>'
                if m["id"] in REVISION_FOCUS_MODULES
                else ""
            )
            mod_rows.append(
                f"""
                <div class="roadmap-mod-row" style="border-left-color: {esc(m['themeColor'])};">
                  <div class="roadmap-meta">Module {esc(m['order'])} &middot; {esc(m['week'])} {rev_badge}</div>
                  <div class="roadmap-title">{esc(m['shortTitle'])}</div>
                </div>"""
            )
        roadmap_series_parts.append(
            f"""
            <div class="roadmap-series-card" style="border-top-color: #475569;">
              <div class="roadmap-series-head">
                <div class="roadmap-series-prof">Additional Modules</div>
                <div class="roadmap-series-sub">Supplemental Course Lectures</div>
              </div>
              <div class="roadmap-series-mods">{''.join(mod_rows)}</div>
            </div>"""
        )

    roadmap_html = "".join(roadmap_series_parts)

    toc_rows = "".join(
        f"""
        <tr>
          <td><strong>Module {esc(m['order'])}</strong> ({esc(m['week'])})</td>
          <td>{esc(m['title'])}</td>
          <td>{esc(m['professor'])}</td>
          <td class="num-col">{len(m['sections'])} sec &middot; {len(m['fillInTheBlank']) + len(m['mcq'])} Q</td>
        </tr>"""
        for m in modules
    )

    modules_html_parts: list[str] = []
    answer_key_parts: list[str] = []
    glossary_parts: list[str] = []

    alert_labels = {
        "must-know": ("MUST-KNOW", "alert-must-know"),
        "trap": ("EXAM TRAP", "alert-trap"),
        "clinical-link": ("CLINICAL LINK", "alert-clinical"),
    }
    letters = ["A", "B", "C", "D"]

    for mod in modules:
        accent = esc(mod["themeColor"] or "#1d4ed8")
        flow_pills = " <span class='flow-sep'>&rarr;</span> ".join(
            f"<span class='flow-pill'>{esc(step)}</span>" for step in mod["bigPictureFlow"]
        )

        sections_html: list[str] = []
        for sec in mod["sections"]:
            kp_items = []
            for kp in sec["keyPoints"]:
                hy_tag = "<span class='hy-tag'>HIGH-YIELD</span> " if kp["highYield"] else ""
                hy_cls = " kp-hy" if kp["highYield"] else ""
                lbl_part = f"<strong>{esc(kp['label'])}:</strong> " if kp["label"] else ""
                kp_items.append(
                    f"<li class='kp-item{hy_cls}'>{hy_tag}{lbl_part}{esc(kp['detail'])}</li>"
                )

            tables_html_parts: list[str] = []
            for tbl in sec.get("comparisonTables", []):
                th = "".join(f"<th>{esc(h)}</th>" for h in tbl["headers"])
                trs = "".join(
                    "<tr>" + "".join(f"<td>{esc(cell)}</td>" for cell in row) + "</tr>"
                    for row in tbl["rows"]
                )
                tables_html_parts.append(
                    f"""
                    <div class="table-block">
                      <div class="table-cap">{esc(tbl['caption'])}</div>
                      <table class="print-table">
                        <thead><tr>{th}</tr></thead>
                        <tbody>{trs}</tbody>
                      </table>
                    </div>"""
                )
            table_html = "".join(tables_html_parts)

            figs_html = ""
            if sec["figures"]:
                fig_cards = []
                for fig in sec["figures"]:
                    slide_txt = f"<span class='fig-slide'>{esc(fig['slide'])}</span> &mdash; " if fig["slide"] else ""
                    fig_cards.append(
                        f"""
                        <figure class="print-figure">
                          <img src="{esc(fig['src'])}" alt="{esc(fig['caption'])}" />
                          <figcaption>{slide_txt}{esc(fig['caption'])}</figcaption>
                        </figure>"""
                    )
                figs_html = f"<div class='fig-grid'>{''.join(fig_cards)}</div>"

            alerts_html = ""
            if sec["examAlerts"]:
                al_cards = []
                for al in sec["examAlerts"]:
                    lbl, cls = alert_labels.get(al["type"], ("MUST-KNOW", "alert-must-know"))
                    al_cards.append(
                        f"""
                        <div class="print-alert {cls}">
                          <div class="alert-head"><span class="alert-badge">{lbl}</span> <strong>{esc(al['title'])}</strong></div>
                          <div>{esc(al['content'])}</div>
                        </div>"""
                    )
                alerts_html = f"<div class='alerts-wrap'>{''.join(al_cards)}</div>"

            slide_badge = f"<span class='slide-tag'>{esc(sec['slideRange'])}</span>" if sec["slideRange"] else ""
            sections_html.append(
                f"""
                <section class="print-section">
                  <div class="sec-title-row">
                    <h3>{esc(sec['heading'])}</h3>
                    {slide_badge}
                  </div>
                  <p class="sec-summary">{esc(sec['summary'])}</p>
                  <ul class="kp-list">{''.join(kp_items)}</ul>
                  {table_html}
                  {figs_html}
                  {alerts_html}
                </section>"""
            )

        fitb_q_html = []
        fitb_ans_html = []
        for idx, q in enumerate(mod["fillInTheBlank"], start=1):
            prompt_sentence = esc(q["sentence"]).replace("_____", "<span class='blank-line'>____________</span>")
            hint_part = f"<div class='q-hint'><em>Hint:</em> {esc(q['hint'])}</div>" if q.get("hint") else ""
            fitb_q_html.append(
                f"""
                <div class="q-item">
                  <div class="q-stem"><strong>F{idx}.</strong> {prompt_sentence}</div>
                  {hint_part}
                </div>"""
            )
            ans_str = " / ".join(esc(b) for b in q["blanks"])
            fitb_ans_html.append(
                f"""
                <div class="ans-item">
                  <strong>M{esc(mod['order'])}-F{idx}:</strong> <span class="ans-correct">{ans_str}</span>
                  <div class="ans-exp">{esc(q['explanation'])}</div>
                </div>"""
            )

        mcq_q_html = []
        mcq_ans_html = []
        for idx, q in enumerate(mod["mcq"], start=1):
            opts = "".join(
                f"<li><strong>{letters[i]}.</strong> {esc(opt)}</li>"
                for i, opt in enumerate(q["options"])
            )
            mcq_q_html.append(
                f"""
                <div class="q-item">
                  <div class="q-stem"><strong>Q{idx}.</strong> {esc(q['question'])}</div>
                  <ul class="mcq-opts">{opts}</ul>
                </div>"""
            )
            ans_letter = letters[q["answerIndex"]]
            ans_text = q["options"][q["answerIndex"]]
            mcq_ans_html.append(
                f"""
                <div class="ans-item">
                  <strong>M{esc(mod['order'])}-Q{idx}:</strong> <span class="ans-correct">{ans_letter}. {esc(ans_text)}</span>
                  <div class="ans-exp">{esc(q['explanation'])}</div>
                </div>"""
            )

        modules_html_parts.append(
            f"""
            <article class="module-block">
              <div class="module-header" style="border-top-color: {accent};">
                <div class="mod-meta">MODULE {esc(mod['order'])} &middot; {esc(mod['week'])} &middot; {esc(mod['professor'])} &middot; {esc(mod['sourceFile'])}</div>
                <h2>{esc(mod['title'])}</h2>
                <p class="mod-overview">{esc(mod['overview'])}</p>
                <div class="flow-row">{flow_pills}</div>
              </div>
              {''.join(sections_html)}
              <div class="practice-block">
                <h3>Module {esc(mod['order'])} Practice Questions</h3>
                <h4>Fill-in-the-Blank</h4>
                {''.join(fitb_q_html)}
                <h4>Multiple Choice</h4>
                {''.join(mcq_q_html)}
              </div>
            </article>"""
        )

        answer_key_parts.append(
            f"""
            <div class="ans-module-group">
              <h3>Module {esc(mod['order'])}: {esc(mod['shortTitle'])}</h3>
              <div class="ans-subhead">Fill-in-the-Blank Answers</div>
              {''.join(fitb_ans_html)}
              <div class="ans-subhead">Multiple Choice Answers</div>
              {''.join(mcq_ans_html)}
            </div>"""
        )

        fc_rows = []
        for card in mod["flashcards"]:
            en_ex = f"<div class='ex-line'><em>Example:</em> {esc(card['en']['example'])}</div>" if card["en"]["example"] else ""
            vi_ex = f"<div class='ex-line'><em>Ví dụ:</em> {esc(card['vi']['example'])}</div>" if card["vi"]["example"] else ""
            fc_rows.append(
                f"""
                <tr>
                  <td>
                    <div class="term-en">{esc(card['term'])}</div>
                    <div class="term-vi">{esc(card['vi']['termVi'])}</div>
                    <div class="term-cat">{esc(card['category'])}</div>
                  </td>
                  <td>
                    <div><strong>EN:</strong> {esc(card['en']['definition'])}</div>
                    {en_ex}
                    <div class="vi-def"><strong>VI:</strong> {esc(card['vi']['definition'])}</div>
                    {vi_ex}
                  </td>
                </tr>"""
            )

        glossary_parts.append(
            f"""
            <div class="glossary-mod-group">
              <h3>Module {esc(mod['order'])}: {esc(mod['shortTitle'])} ({len(mod['flashcards'])} terms)</h3>
              <table class="print-table glossary-print-table">
                <thead>
                  <tr>
                    <th style="width: 30%;">Term (EN / Tiếng Việt)</th>
                    <th style="width: 70%;">Bilingual Definition &amp; Exam Example</th>
                  </tr>
                </thead>
                <tbody>{''.join(fc_rows)}</tbody>
              </table>
            </div>"""
        )

    prof_line = " &bull; ".join(esc(p) for p in professors)
    build_date = datetime.now().strftime("%Y-%m-%d")

    doc_html = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>SC5001 Molecular &amp; Cellular Approaches to Human Cancer — Final Exam Review 2026</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link
    href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Source+Serif+4:wght@600;700&display=swap"
    rel="stylesheet"
  />
  <style>
    @page {{
      size: A4 portrait;
      margin: 16mm 14mm 18mm 14mm;
      @top-center {{
        content: "SC5001 Molecular & Cellular Approaches to Human Cancer — Final Exam Review 2026";
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif;
        font-size: 8pt;
        color: #64748b;
        border-bottom: 0.5pt solid #cbd5e1;
        padding-bottom: 3pt;
      }}
      @bottom-center {{
        content: "Page " counter(page) " of " counter(pages);
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif;
        font-size: 8.5pt;
        color: #475569;
      }}
    }}

    @page :first {{
      @top-center {{ content: none; border: none; }}
      @bottom-center {{ content: none; }}
    }}

    * {{ box-sizing: border-box; }}

    body {{
      margin: 0;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      font-size: 9.6pt;
      line-height: 1.48;
      color: #0f172a;
      background: #ffffff;
    }}

    h1, h2, h3, h4 {{
      font-family: 'Source Serif 4', Georgia, serif;
      color: #0f172a;
      margin: 0;
    }}

    .cover-page {{
      page-break-after: always;
      padding-top: 8mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 248mm;
    }}

    .cover-kicker {{
      font-size: 9.5pt;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: #1d4ed8;
      margin-bottom: 8pt;
    }}

    .cover-title {{
      font-size: 25pt;
      line-height: 1.18;
      margin-bottom: 8pt;
    }}

    .cover-subtitle {{
      font-size: 11.5pt;
      color: #334155;
      margin: 0 0 14pt;
    }}

    .cover-meta-box {{
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-left: 4px solid #1d4ed8;
      border-radius: 6px;
      padding: 10pt 12pt;
      margin-bottom: 14pt;
      font-size: 9.1pt;
      color: #334155;
    }}

    .cover-stats {{
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 8pt;
      margin-bottom: 14pt;
    }}

    .stat-box {{
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 8pt;
      text-align: center;
    }}

    .stat-num {{
      font-size: 14pt;
      font-weight: 700;
      color: #1d4ed8;
    }}

    .stat-lbl {{
      font-size: 7.6pt;
      color: #475569;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }}

    .roadmap-grid {{
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 7pt;
    }}

    .roadmap-series-card {{
      border: 1px solid #cbd5e1;
      border-top-width: 3.5px;
      border-radius: 5px;
      padding: 6pt 8pt;
      background: #fcfdff;
      break-inside: avoid;
    }}

    .roadmap-series-head {{
      margin-bottom: 4pt;
      padding-bottom: 3pt;
      border-bottom: 0.5pt solid #e2e8f0;
    }}

    .roadmap-series-prof {{
      font-size: 8.8pt;
      font-weight: 700;
      color: #0f172a;
    }}

    .roadmap-series-sub {{
      font-size: 7.4pt;
      color: #64748b;
      line-height: 1.25;
    }}

    .roadmap-series-mods {{
      display: flex;
      flex-direction: column;
      gap: 3.5pt;
    }}

    .roadmap-mod-row {{
      border-left: 3px solid #1d4ed8;
      padding: 2pt 5pt;
      background: #f8fafc;
      border-radius: 3px;
    }}

    .roadmap-meta {{
      font-size: 7.3pt;
      font-weight: 700;
      color: #475569;
      text-transform: uppercase;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4pt;
    }}

    .roadmap-title {{
      font-size: 8.5pt;
      font-weight: 600;
      margin-top: 1pt;
      color: #0f172a;
      line-height: 1.25;
    }}

    .rev-focus-badge {{
      display: inline-block;
      font-size: 6.6pt;
      font-weight: 800;
      background: #fef3c7;
      color: #92400e;
      border: 0.6pt solid #f59e0b;
      border-radius: 999px;
      padding: 0.5pt 4.5pt;
      text-transform: none;
      letter-spacing: 0.01em;
    }}

    .cover-footer {{
      border-top: 1px solid #e2e8f0;
      padding-top: 8pt;
      font-size: 8.5pt;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }}

    .toc-page {{
      page-break-after: always;
    }}

    .toc-page h2 {{
      font-size: 17pt;
      margin-bottom: 10pt;
      border-bottom: 1.5pt solid #0f172a;
      padding-bottom: 4pt;
    }}

    .num-col {{ text-align: right; white-space: nowrap; color: #475569; }}

    .module-block {{
      page-break-before: always;
    }}

    .module-header {{
      border: 1px solid #cbd5e1;
      border-top-width: 5px;
      border-radius: 6px;
      padding: 11pt 13pt;
      background: #f8fafc;
      margin-bottom: 12pt;
      break-inside: avoid;
    }}

    .mod-meta {{
      font-size: 8pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #475569;
      margin-bottom: 4pt;
    }}

    .module-header h2 {{
      font-size: 16pt;
      line-height: 1.22;
      margin-bottom: 6pt;
    }}

    .mod-overview {{
      margin: 0 0 8pt;
      color: #334155;
    }}

    .flow-row {{
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4pt;
    }}

    .flow-pill {{
      display: inline-block;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 2pt 6pt;
      font-size: 8.2pt;
      font-weight: 600;
    }}

    .flow-sep {{
      font-weight: 700;
      color: #64748b;
    }}

    .print-section {{
      margin-bottom: 13pt;
      padding-bottom: 9pt;
      border-bottom: 0.6pt solid #e2e8f0;
    }}

    .sec-title-row {{
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8pt;
      margin-bottom: 4pt;
      break-after: avoid;
    }}

    .sec-title-row h3 {{
      font-size: 12pt;
    }}

    .slide-tag {{
      font-size: 8pt;
      font-weight: 600;
      color: #475569;
      background: #f1f5f9;
      border: 1px solid #cbd5e1;
      padding: 1pt 5pt;
      border-radius: 3px;
      white-space: nowrap;
    }}

    .sec-summary {{
      margin: 0 0 6pt;
      color: #334155;
    }}

    .kp-list {{
      margin: 0 0 8pt;
      padding-left: 14pt;
    }}

    .kp-item {{
      margin-bottom: 3.5pt;
    }}

    .kp-hy {{
      background: #fefce8;
      padding: 2pt 4pt;
      border-radius: 3px;
    }}

    .hy-tag {{
      display: inline-block;
      font-size: 7pt;
      font-weight: 800;
      background: #d97706;
      color: #ffffff;
      padding: 0.5pt 4pt;
      border-radius: 3px;
      vertical-align: middle;
    }}

    .table-block {{
      margin: 8pt 0;
      break-inside: avoid;
    }}

    .table-cap {{
      font-size: 8.8pt;
      font-weight: 700;
      margin-bottom: 3pt;
      color: #1e293b;
    }}

    .print-table {{
      width: 100%;
      border-collapse: collapse;
      font-size: 8.5pt;
    }}

    .print-table th,
    .print-table td {{
      border: 0.6pt solid #cbd5e1;
      padding: 4.5pt 6pt;
      text-align: left;
      vertical-align: top;
    }}

    .print-table th {{
      background: #f1f5f9;
      font-weight: 700;
    }}

    .print-table tr {{
      break-inside: avoid;
    }}

    .fig-grid {{
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8pt;
      margin: 8pt 0;
    }}

    .print-figure {{
      margin: 0;
      border: 0.7pt solid #cbd5e1;
      border-radius: 5px;
      padding: 6pt;
      background: #ffffff;
      break-inside: avoid;
      text-align: center;
    }}

    .print-figure img {{
      max-width: 100%;
      max-height: 220px;
      width: auto;
      height: auto;
      object-fit: contain;
      display: block;
      margin: 0 auto 5pt;
    }}

    .print-figure figcaption {{
      font-size: 8pt;
      color: #334155;
      text-align: left;
      line-height: 1.35;
    }}

    .fig-slide {{
      font-weight: 700;
      color: #0f172a;
    }}

    .alerts-wrap {{
      display: flex;
      flex-direction: column;
      gap: 6pt;
      margin-top: 6pt;
    }}

    .print-alert {{
      border: 0.6pt solid #cbd5e1;
      border-left-width: 3.5pt;
      border-radius: 4px;
      padding: 6pt 8pt;
      font-size: 8.8pt;
      break-inside: avoid;
    }}

    .alert-must-know {{
      background: #fffbeb;
      border-color: #fde68a;
      border-left-color: #d97706;
      color: #78350f;
    }}

    .alert-trap {{
      background: #fff1f2;
      border-color: #fecdd3;
      border-left-color: #e11d48;
      color: #881337;
    }}

    .alert-clinical {{
      background: #f0fdfa;
      border-color: #99f6e4;
      border-left-color: #0d9488;
      color: #134e4a;
    }}

    .alert-head {{
      margin-bottom: 2pt;
    }}

    .alert-badge {{
      display: inline-block;
      font-size: 7.2pt;
      font-weight: 800;
      padding: 1pt 4pt;
      border-radius: 3px;
      background: rgba(255, 255, 255, 0.8);
      margin-right: 4pt;
    }}

    .practice-block {{
      margin-top: 10pt;
      padding: 10pt 12pt;
      background: #f8fafc;
      border: 0.8pt solid #cbd5e1;
      border-radius: 6px;
    }}

    .practice-block h3 {{
      font-size: 12pt;
      margin-bottom: 6pt;
    }}

    .practice-block h4 {{
      font-size: 10pt;
      margin: 8pt 0 5pt;
      color: #1e293b;
    }}

    .q-item {{
      margin-bottom: 7pt;
      break-inside: avoid;
    }}

    .q-hint {{
      font-size: 8.4pt;
      color: #64748b;
      margin-top: 2pt;
    }}

    .blank-line {{
      display: inline-block;
      min-width: 72pt;
      border-bottom: 1pt solid #0f172a;
      color: transparent;
    }}

    .mcq-opts {{
      list-style: none;
      margin: 3pt 0 0;
      padding-left: 12pt;
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 2pt 12pt;
    }}

    .appendix-section {{
      page-break-before: always;
    }}

    .appendix-section h2 {{
      font-size: 17pt;
      border-bottom: 1.5pt solid #0f172a;
      padding-bottom: 4pt;
      margin-bottom: 10pt;
    }}

    .ans-module-group {{
      margin-bottom: 12pt;
    }}

    .ans-module-group h3 {{
      font-size: 11.5pt;
      background: #f1f5f9;
      padding: 4pt 8pt;
      border-radius: 4px;
      margin-bottom: 5pt;
      break-after: avoid;
    }}

    .ans-subhead {{
      font-size: 8.8pt;
      font-weight: 700;
      text-transform: uppercase;
      color: #475569;
      margin: 5pt 0 3pt;
      break-after: avoid;
    }}

    .ans-item {{
      margin-bottom: 4.5pt;
      font-size: 8.8pt;
      break-inside: avoid;
    }}

    .ans-correct {{
      color: #065f46;
      font-weight: 700;
    }}

    .ans-exp {{
      color: #334155;
      margin-left: 8pt;
    }}

    .glossary-mod-group {{
      margin-bottom: 12pt;
    }}

    .glossary-mod-group h3 {{
      font-size: 11.5pt;
      margin: 8pt 0 5pt;
      break-after: avoid;
    }}

    .term-en {{ font-weight: 700; font-size: 9.2pt; }}
    .term-vi {{ font-weight: 600; color: #1d4ed8; margin-top: 2pt; }}
    .term-cat {{ font-size: 7.5pt; color: #64748b; text-transform: uppercase; margin-top: 2pt; }}
    .vi-def {{ margin-top: 3pt; color: #1e3a8a; }}
    .ex-line {{ font-size: 8.2pt; color: #475569; margin-top: 1.5pt; }}
  </style>
</head>
<body>
  <section class="cover-page">
    <div>
      <div class="cover-kicker">SC5001 &middot; Comprehensive Final Exam Study Guide &amp; Workbook</div>
      <h1 class="cover-title">Molecular &amp; Cellular Approaches to Human Cancer</h1>
      <p class="cover-subtitle">Complete Lecture Synthesis, Visual Diagrams, Practice Questions, Answer Key &amp; Bilingual (EN / Tiếng Việt) Appendix</p>

      <div class="cover-meta-box">
        <div><strong>Course:</strong> SC5001 Molecular &amp; Cellular Approaches to Human Cancer (2026)</div>
        <div><strong>Faculty Covered:</strong> {prof_line}</div>
        <div><strong>Scope:</strong> Weeks 1&ndash;15 (Modules 1&ndash;{len(modules)})</div>
      </div>

      <div class="cover-stats">
        <div class="stat-box"><div class="stat-num">{len(modules)}</div><div class="stat-lbl">Modules</div></div>
        <div class="stat-box"><div class="stat-num">{total_sections}</div><div class="stat-lbl">Sections</div></div>
        <div class="stat-box"><div class="stat-num">{total_figures}</div><div class="stat-lbl">Lecture Figures</div></div>
        <div class="stat-box"><div class="stat-num">{total_fitb + total_mcq}</div><div class="stat-lbl">Practice Qs</div></div>
        <div class="stat-box"><div class="stat-num">{total_fc}</div><div class="stat-lbl">EN/VI Terms</div></div>
      </div>

      <h3 style="font-size: 11pt; margin-bottom: 6pt;">Course Logical Roadmap &mdash; {len(modules)} Modules Across {len(PROFESSOR_SERIES)} Professor Series</h3>
      <div class="roadmap-grid">
        {roadmap_html}
      </div>
    </div>

    <div class="cover-footer">
      <span>SC5001 Final Exam Review 2026</span>
      <span>Compiled: {build_date}</span>
    </div>
  </section>

  <section class="toc-page">
    <h2>Table of Contents</h2>
    <table class="print-table">
      <thead>
        <tr>
          <th>Module</th>
          <th>Title</th>
          <th>Instructor</th>
          <th class="num-col">Contents</th>
        </tr>
      </thead>
      <tbody>
        {toc_rows}
        <tr>
          <td><strong>Appendix A</strong></td>
          <td>Complete Answer Key &amp; Rationales (Fill-in-the-Blank + MCQ)</td>
          <td>All Modules</td>
          <td class="num-col">{total_fitb} FITB &middot; {total_mcq} MCQ</td>
        </tr>
        <tr>
          <td><strong>Appendix B</strong></td>
          <td>Bilingual EN + Tiếng Việt Terminology &amp; Flashcard Glossary</td>
          <td>All Modules</td>
          <td class="num-col">{total_fc} Terms</td>
        </tr>
      </tbody>
    </table>
  </section>

  {''.join(modules_html_parts)}

  <section class="appendix-section">
    <h2>Appendix A: Complete Answer Key &amp; Explanations</h2>
    {''.join(answer_key_parts)}
  </section>

  <section class="appendix-section">
    <h2>Appendix B: Bilingual (EN + Tiếng Việt) Terminology &amp; Flashcards</h2>
    {''.join(glossary_parts)}
  </section>
</body>
</html>
"""

    pdf_source_path = STUDY_SITE_DIR / "pdf_source.html"
    pdf_source_path.write_text(doc_html, encoding="utf-8")
    return pdf_source_path


def compile_pdf(pdf_source_path: Path) -> Path:
    """Compile pdf_source.html into PDF via headless Google Chrome and copy to parent folder."""
    if not CHROME_BIN.is_file():
        raise FileNotFoundError(f"Google Chrome binary not found at: {CHROME_BIN}")

    site_pdf = STUDY_SITE_DIR / PDF_FILENAME
    root_pdf = PARENT_DIR / PDF_FILENAME
    file_url = pdf_source_path.resolve().as_uri()

    cmd_primary = [
        str(CHROME_BIN),
        "--headless=new",
        "--disable-gpu",
        "--no-pdf-header-footer",
        f"--print-to-pdf={site_pdf}",
        file_url,
    ]
    res = subprocess.run(cmd_primary, capture_output=True, text=True)
    if res.returncode != 0 or not site_pdf.is_file() or site_pdf.stat().st_size == 0:
        cmd_fallback = [
            str(CHROME_BIN),
            "--headless=new",
            "--disable-gpu",
            f"--print-to-pdf={site_pdf}",
            file_url,
        ]
        res_fb = subprocess.run(cmd_fallback, capture_output=True, text=True)
        if res_fb.returncode != 0 or not site_pdf.is_file() or site_pdf.stat().st_size == 0:
            raise RuntimeError(
                f"Chrome PDF export failed.\nPrimary stderr: {res.stderr}\nFallback stderr: {res_fb.stderr}"
            )

    shutil.copy2(site_pdf, root_pdf)
    return site_pdf


def main() -> int:
    parser = argparse.ArgumentParser(description="Build SC5001 study bundle and printable PDF.")
    parser.add_argument(
        "--expected-modules",
        type=int,
        default=None,
        help="Optional exact number of module JSON files to enforce (default: accept all discovered).",
    )
    args = parser.parse_args()

    modules = load_modules()
    exam_banks = load_exam_banks()
    errors = validate_modules(modules, expected_count=args.expected_modules)
    errors.extend(validate_exam_banks(exam_banks))
    if errors:
        print("VALIDATION FAILED:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    bundle_path = write_bundle_js(modules, exam_banks)
    pdf_source_path = render_pdf_html(modules)
    site_pdf = compile_pdf(pdf_source_path)
    root_pdf = PARENT_DIR / PDF_FILENAME

    total_sections = sum(len(m["sections"]) for m in modules)
    total_figures = sum(len(s["figures"]) for m in modules for s in m["sections"])
    total_alerts = sum(len(s["examAlerts"]) for m in modules for s in m["sections"])
    total_fitb = sum(len(m["fillInTheBlank"]) for m in modules)
    total_mcq = sum(len(m["mcq"]) for m in modules)
    total_fc = sum(len(m["flashcards"]) for m in modules)
    total_exam_qs = sum(len(b["questions"]) for b in exam_banks)
    pdf_kb = site_pdf.stat().st_size / 1024.0

    print("=== SC5001 Build Report ===")
    print(f"Modules validated : {len(modules)}")
    print(f"Sections          : {total_sections}")
    print(f"Figures verified  : {total_figures}")
    print(f"Exam alerts       : {total_alerts}")
    print(f"Fill-in-the-Blank : {total_fitb}")
    print(f"MCQ questions     : {total_mcq}")
    print(f"Bilingual cards   : {total_fc}")
    print(f"Mock Exam banks   : {len(exam_banks)} modules ({total_exam_qs} questions)")
    print(f"Bundle written    : {bundle_path}")
    print(f"Print HTML written: {pdf_source_path}")
    print(f"PDF (study-site)  : {site_pdf} ({pdf_kb:.1f} KB)")
    print(f"PDF (root copy)   : {root_pdf} ({root_pdf.stat().st_size / 1024.0:.1f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
