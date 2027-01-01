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
    "казаться": "seem",
    "замок": "castle, lock",
    "душ": "shower",
    "пока": "while, until, bye",
}

# Remove noisy/hijacking English triggers where an inflected, passive, or rare
# secondary sense shadows a much more common English base word.
TRIGGER_REMOVALS: dict[str, set[str]] = {
    "полечь": {"killed"},
    "протокол": {"minutes"},
    "называться": {"called"},
    "приём": {"welcome"},
    "блядь": {"fuck"},
    "штраф": {"fine"},
    "пари": {"bet"},
    "казаться": {"appear"},
    "через": {"using"},
    "использоваться": {"used"},
    "требование": {"wants"},
    "говориться": {"says"},
    "средство": {"means"},
    "затеваться": {"started"},
    "запросы": {"needs"},
    "испытанный": {"tried"},
    "нападение": {"forwards"},
    "армия": {"forces"},
    "вино": {"spirits"},
    "тьма": {"thousands"},
    "сцена": {"boards"},
    "устремляться": {"turned", "directed"},
    "роль": {"lines"},
    "аппарат": {"bodies"},
    "недоставать": {"wanting"},
    "пройтись": {"walking"},
    "живот": {"animals"},
    "уткнуться": {"stopped"},
    "театр": {"plays"},
    "растроганный": {"moved"},
    "герб": {"arms"},
    "замолкнуть": {"singing"},
    "указка": {"orders"},
    "выпивка": {"drinks"},
    "переговоры": {"talks"},
    "переписка": {"letters"},
    "хлопоты": {"cares"},
    "водопад": {"falls"},
    "потянуться": {"reached"},
    "тронуться": {"touched"},
    "галёрка": {"gods"},
    "корсет": {"stays"},
    "стремянка": {"steps"},
    "переноситься": {"carried"},
    "считаться": {"considered"},
    "ожидаться": {"expected"},
    "рухнуть": {"destroyed"},
    "создаваться": {"created"},
    "разрешаться": {"allowed"},
    "лоскут": {"pieces"},
    "кино": {"pictures", "movies"},
    "венчаться": {"married"},
    "мелочь": {"details"},
    "брехня": {"lies"},
    "воззрение": {"views", "ideas", "opinions"},
    "анналы": {"records"},
    "режим": {"conditions"},
    "обнаруживаться": {"revealed"},
    "подёрнуться": {"covered"},
    "гвардия": {"guards"},
    "прогорать": {"ruined"},
    "заслуга": {"services"},
    "вольность": {"rights"},
    "костяк": {"bones"},
    "преисполняться": {"filled"},
    "фонд": {"stocks"},
    "положенный": {"fixed"},
    "офицерство": {"officers"},
    "жюри": {"judges"},
    "руководство": {"leaders"},
    "побои": {"blows"},
    "трактоваться": {"treated", "discussed"},
    "проблематика": {"problems"},
    "желание": {"wishes"},
    "проездить": {"riding"},
    "сейф": {"safe"},
    "мисс": {"miss"},
    "стать": {"figure"},
    "обглодать": {"pick"},
    "задавать": {"set"},
    "уединиться": {"alone"},
    "наесться": {"full"},
    "шутка": {"jet"},
    "тётка": {"ma"},
    "тяжело": {"hardly"},
    "освободить": {"free"},
    "проклинать": {"damn"},
    "уметь": {"able"},
    "хладнокровный": {"cool"},
    "боль": {"stab"},
    "сломать": {"quarry"},
    "рада": {"glad"},
    "послышаться": {"heard"},
    "найтись": {"found"},
}

TRIGGER_ADDITIONS: dict[str, list[str]] = {
    "появиться": ["appear"],
    "безопасный": ["safe"],
    "чистый": ["clean"],
}

# Fix missing or wrong gender / plural noun table metadata
NOUN_GENDER_OVERRIDES: dict[str, str] = {
    "оружие": "n",
    "родители": "pl",
}

FULL_FORMS_OVERRIDES: dict[str, list[str]] = {
    "люди": ["pl", "лю́ди", "", "", "", "", "", "люде́й", "лю́дям", "людьми́", "лю́дях"],
    "год": ["m", "го́ды", "го́да", "го́ду", "год", "го́дом", "году́", "лет", "года́м", "года́ми", "года́х"],
    "спешить": ["спеши́л", "спеши́ла", "спеши́ло", "спеши́ли", "спешу́", "спеши́шь", "спеши́т", "спеши́м", "спеши́те", "спеша́т", "спеши́"],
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


def load_source_rows() -> list[list]:
    if SRC_PATH.exists():
        data = json.load(SRC_PATH.open(encoding="utf-8"))
        return data["rows"] if isinstance(data, dict) else data
    data = json.load(OUT_PATH.open(encoding="utf-8"))
    return data["rows"] if isinstance(data, dict) else data


def main() -> None:
    rows = load_source_rows()
    fixed_gloss = 0
    fixed_triggers = 0
    fixed_forms = 0

    for r in rows:
        target = r[0]
        old_gloss = r[3]
        new_gloss = clean_gloss(target, old_gloss)
        if new_gloss != old_gloss:
            r[3] = new_gloss
            fixed_gloss += 1

        if target in TRIGGER_REMOVALS:
            bad_set = TRIGGER_REMOVALS[target]
            new_en = [e for e in r[4] if e.lower().strip() not in bad_set]
            if len(new_en) != len(r[4]):
                r[4] = new_en
                fixed_triggers += 1

        if target in TRIGGER_ADDITIONS:
            existing = {e.lower().strip() for e in r[4]}
            for add_e in TRIGGER_ADDITIONS[target]:
                if add_e not in existing:
                    r[4].append(add_e)
                    fixed_triggers += 1

        if target in FULL_FORMS_OVERRIDES:
            if len(r) < 6:
                r.append(FULL_FORMS_OVERRIDES[target])
            else:
                r[5] = FULL_FORMS_OVERRIDES[target]
            fixed_forms += 1
        elif target in NOUN_GENDER_OVERRIDES and len(r) >= 6 and isinstance(r[5], list) and r[5]:
            if r[5][0] != NOUN_GENDER_OVERRIDES[target]:
                r[5][0] = NOUN_GENDER_OVERRIDES[target]
                fixed_forms += 1

    pack = {
        "version": 1,
        "lang": "ru",
        "rows": rows,
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(pack, ensure_ascii=False, separators=(",", ":"))
    OUT_PATH.write_text(raw, encoding="utf-8")
    gz_len = len(gzip.compress(raw.encode("utf-8"), compresslevel=9))
    print(
        f"Wrote {OUT_PATH}: {len(rows)} entries "
        f"({fixed_gloss} glosses, {fixed_triggers} trigger sets, {fixed_forms} form tables cleaned), "
        f"{len(raw)/1024/1024:.2f} MB raw ({gz_len/1024:.1f} KB gzip)"
    )


if __name__ == "__main__":
    main()
