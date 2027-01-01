#!/usr/bin/env python3
"""
Clean up OpenRussian-derived Russian dictionary JSON and write the wrapped
opt-in pack format to public/packs/ru.json.
"""
from __future__ import annotations

import gzip
import json
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SRC_PATH = REPO_ROOT / "public/data/russian-dict.json"
OUT_PATH = REPO_ROOT / "public/packs/ru.json"

# Targeted exact fixes for known noisy OpenRussian glosses
GLOSS_OVERRIDES = {
    "говорить": "speak, talk",
    "он": "he",
    "она": "she",
    "это": "this, it",
    "его": "his, him, its",
    "её": "her, hers",
    "меня": "me",
    "нас": "us",
    "просто": "just, simply",
    "быть": "to be",
    "стать": "to become",
    "голубой": "light blue, sky blue",
    "крестный": "godfather",
}

ADJ_OF_RE = re.compile(r"^Adjective of\s+\S+,\s*", re.IGNORECASE)
TYPO_MAP = {
    "genetive": "genitive",
    "gapirish": "",
}


def clean_gloss(target: str, gloss: str) -> str:
    if target in GLOSS_OVERRIDES:
        return GLOSS_OVERRIDES[target]
    g = gloss.strip()
    g = ADJ_OF_RE.sub("", g)
    for bad, good in TYPO_MAP.items():
        g = re.sub(re.escape(bad), good, g, flags=re.IGNORECASE)
    g = re.sub(r"\s+", " ", g).strip(" ,;:")
    return g


def main() -> None:
    rows = json.load(SRC_PATH.open(encoding="utf-8"))
    fixed = 0
    for r in rows:
        target = r[0]
        old_gloss = r[3]
        new_gloss = clean_gloss(target, old_gloss)
        if new_gloss != old_gloss:
            r[3] = new_gloss
            fixed += 1

    # Also ensure 'голубой' doesn't auto-hijack unrelated glosses poorly? Keep triggers untouched except safe gloss fix
    pack = {
        "version": 1,
        "lang": "ru",
        "rows": rows,
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(pack, ensure_ascii=False, separators=(",", ":"))
    OUT_PATH.write_text(raw, encoding="utf-8")
    gz_len = len(gzip.compress(raw.encode("utf-8"), compresslevel=9))
    print(f"Wrote {OUT_PATH}: {len(rows)} entries ({fixed} glosses cleaned), {len(raw)/1024/1024:.2f} MB raw ({gz_len/1024:.1f} KB gzip)")


if __name__ == "__main__":
    main()
