#!/usr/bin/env python3
"""
Build compact, frequency-ranked, morphologically-inflected English->Spanish
language pack for lingua-franca from Kaikki/English Wiktionary (CC BY-SA 4.0)
and hermitdave/FrequencyWords OpenSubtitles 2018 (CC BY-SA 4.0).

Output:
  - public/packs/es.json  (wrapped pack JSON: {"version": 1, "lang": "es", "rows": [...]})

Streams the compressed Kaikki JSONL directly over HTTPS so no multi-GB file
is stored in the repository.
"""
from __future__ import annotations

import gzip
import json
import re
import sys
import urllib.request
from pathlib import Path
from typing import Any

KAIKKI_ES_URL = "https://kaikki.org/dictionary/Spanish/kaikki.org-dictionary-Spanish.jsonl.gz"
ES_FREQ_URL = "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/es/es_50k.txt"
EN_FREQ_URL = "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt"

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = REPO_ROOT / "public/packs/es.json"

POS_MAP = {
    "verb": "v",
    "noun": "n",
    "adj": "a",
    "adv": "d",
    "prep": "p",
    "conj": "c",
    "pron": "r",
    "num": "m",
    "det": "d",
    "particle": "t",
    "intj": "i",
}

# Curated ultra-high-frequency English -> Spanish overrides so core prose words
# always pick clean, idiomatic primary translations.
# Format: (en_word, es_word, pos_code, gloss)
CORE_OVERRIDES: list[tuple[str, str, str, str]] = [
    ("and", "y", "c", "and"),
    ("or", "o", "c", "or"),
    ("but", "pero", "c", "but"),
    ("if", "si", "c", "if"),
    ("because", "porque", "c", "because"),
    ("when", "cuando", "c", "when"),
    ("while", "mientras", "c", "while"),
    ("although", "aunque", "c", "although"),
    ("though", "aunque", "c", "though"),
    ("than", "que", "c", "than"),
    ("that", "que", "c", "that"),
    ("not", "no", "t", "not"),
    ("no", "no", "t", "no"),
    ("yes", "sí", "t", "yes"),
    ("in", "en", "p", "in, on"),
    ("into", "en", "p", "into"),
    ("on", "en", "p", "on"),
    ("upon", "sobre", "p", "upon, on"),
    ("with", "con", "p", "with"),
    ("without", "sin", "p", "without"),
    ("for", "para", "p", "for"),
    ("from", "de", "p", "from, of"),
    ("under", "bajo", "p", "under"),
    ("beneath", "bajo", "p", "beneath"),
    ("between", "entre", "p", "between"),
    ("among", "entre", "p", "among"),
    ("through", "a través de", "p", "through"),
    ("across", "a través de", "p", "across"),
    ("before", "antes de", "p", "before"),
    ("after", "después de", "p", "after"),
    ("around", "alrededor de", "p", "around"),
    ("toward", "hacia", "p", "toward"),
    ("towards", "hacia", "p", "towards"),
    ("until", "hasta", "p", "until"),
    ("till", "hasta", "p", "till"),
    ("about", "sobre", "p", "about"),
    ("above", "sobre", "p", "above"),
    ("over", "sobre", "p", "over"),
    ("behind", "detrás de", "p", "behind"),
    ("along", "a lo largo de", "p", "along"),
    ("i", "yo", "r", "I"),
    ("you", "tú", "r", "you"),
    ("he", "él", "r", "he"),
    ("she", "ella", "r", "she"),
    ("it", "eso", "r", "it"),
    ("we", "nosotros", "r", "we"),
    ("they", "ellos", "r", "they"),
    ("me", "me", "r", "me"),
    ("him", "él", "r", "him"),
    ("her", "ella", "r", "her"),
    ("us", "nosotros", "r", "us"),
    ("them", "ellos", "r", "them"),
    ("my", "mi", "d", "my"),
    ("your", "tu", "d", "your"),
    ("his", "su", "d", "his"),
    ("our", "nuestro", "d", "our"),
    ("their", "su", "d", "their"),
    ("this", "este", "r", "this"),
    ("these", "estos", "d", "these"),
    ("those", "esos", "d", "those"),
    ("who", "quien", "r", "who"),
    ("what", "qué", "r", "what"),
    ("which", "que", "r", "which"),
    ("where", "donde", "d", "where"),
    ("why", "por qué", "d", "why"),
    ("how", "cómo", "d", "how"),
    ("all", "todo", "d", "all"),
    ("every", "cada", "d", "every"),
    ("each", "cada", "d", "each"),
    ("some", "alguno", "d", "some"),
    ("several", "varios", "d", "several"),
    ("many", "mucho", "d", "many"),
    ("much", "mucho", "d", "much"),
    ("few", "poco", "d", "few"),
    ("more", "más", "d", "more"),
    ("less", "menos", "d", "less"),
    ("most", "más", "d", "most"),
    ("very", "muy", "d", "very"),
    ("still", "todavía", "d", "still, yet"),
    ("yet", "todavía", "d", "yet"),
    ("already", "ya", "d", "already"),
    ("just", "solo", "d", "just, only"),
    ("only", "solo", "d", "only"),
    ("even", "incluso", "t", "even"),
    ("also", "también", "d", "also"),
    ("too", "también", "d", "too"),
    ("always", "siempre", "d", "always"),
    ("never", "nunca", "d", "never"),
    ("ever", "alguna vez", "d", "ever"),
    ("now", "ahora", "d", "now"),
    ("then", "entonces", "d", "then"),
    ("here", "aquí", "d", "here"),
    ("there", "allí", "d", "there"),
    ("again", "otra vez", "d", "again"),
    ("suddenly", "de repente", "d", "suddenly"),
    ("almost", "casi", "d", "almost"),
    ("nearly", "casi", "d", "nearly"),
    ("really", "realmente", "d", "really"),
    ("actually", "en realidad", "d", "actually"),
    ("maybe", "quizás", "d", "maybe"),
    ("perhaps", "quizás", "d", "perhaps"),
    ("probably", "probablemente", "d", "probably"),
    ("quite", "bastante", "d", "quite"),
    ("enough", "suficiente", "d", "enough"),
    ("well", "bien", "d", "well"),
    ("so", "así", "d", "so, thus"),
    ("thus", "así", "d", "thus"),
    ("today", "hoy", "d", "today"),
    ("tomorrow", "mañana", "d", "tomorrow"),
    ("yesterday", "ayer", "d", "yesterday"),
    ("nothing", "nada", "r", "nothing"),
    ("something", "algo", "r", "something"),
    ("anything", "nada", "r", "anything"),
    ("everything", "todo", "r", "everything"),
    ("someone", "alguien", "r", "someone"),
    ("somebody", "alguien", "r", "somebody"),
    ("anyone", "alguien", "r", "anyone"),
    ("everyone", "todos", "r", "everyone"),
    ("everybody", "todos", "r", "everybody"),
    ("nobody", "nadie", "r", "nobody"),
    ("somewhere", "en algún lugar", "d", "somewhere"),
    ("anywhere", "en cualquier lugar", "d", "anywhere"),
    ("everywhere", "en todas partes", "d", "everywhere"),
    ("nowhere", "en ningún lugar", "d", "nowhere"),
    ("one", "uno", "m", "one"),
    ("two", "dos", "m", "two"),
    ("three", "tres", "m", "three"),
    ("four", "cuatro", "m", "four"),
    ("five", "cinco", "m", "five"),
    ("be", "ser", "v", "to be"),
    ("have", "tener", "v", "to have"),
    ("do", "hacer", "v", "to do, make"),
    ("make", "hacer", "v", "to make, do"),
    ("say", "decir", "v", "to say, tell"),
    ("tell", "decir", "v", "to tell"),
    ("go", "ir", "v", "to go"),
    ("walk", "caminar", "v", "to walk"),
    ("come", "venir", "v", "to come"),
    ("see", "ver", "v", "to see"),
    ("look", "mirar", "v", "to look"),
    ("watch", "mirar", "v", "to watch"),
    ("know", "saber", "v", "to know"),
    ("think", "pensar", "v", "to think"),
    ("want", "querer", "v", "to want"),
    ("need", "necesitar", "v", "to need"),
    ("can", "poder", "v", "can, be able"),
    ("could", "poder", "v", "could"),
    ("give", "dar", "v", "to give"),
    ("take", "tomar", "v", "to take"),
    ("find", "encontrar", "v", "to find"),
    ("ask", "preguntar", "v", "to ask"),
    ("answer", "responder", "v", "to answer"),
    ("speak", "hablar", "v", "to speak"),
    ("talk", "hablar", "v", "to talk"),
    ("hear", "oír", "v", "to hear"),
    ("listen", "escuchar", "v", "to listen"),
    ("feel", "sentir", "v", "to feel"),
    ("understand", "entender", "v", "to understand"),
    ("remember", "recordar", "v", "to remember"),
    ("forget", "olvidar", "v", "to forget"),
    ("love", "amar", "v", "to love"),
    ("live", "vivir", "v", "to live"),
    ("leave", "salir", "v", "to leave"),
    ("sit", "sentar", "v", "to sit"),
    ("stand", "estar de pie", "v", "to stand"),
    ("run", "correr", "v", "to run"),
    ("open", "abrir", "v", "to open"),
    ("close", "cerrar", "v", "to close"),
    ("shut", "cerrar", "v", "to shut"),
    ("read", "leer", "v", "to read"),
    ("write", "escribir", "v", "to write"),
    ("play", "jugar", "v", "to play"),
    ("help", "ayudar", "v", "to help"),
    ("try", "intentar", "v", "to try"),
    ("begin", "empezar", "v", "to begin"),
    ("start", "empezar", "v", "to start"),
    ("stop", "parar", "v", "to stop"),
    ("turn", "girar", "v", "to turn"),
    ("keep", "guardar", "v", "to keep"),
    ("hold", "sostener", "v", "to hold"),
    ("put", "poner", "v", "to put"),
    ("bring", "traer", "v", "to bring"),
    ("carry", "llevar", "v", "to carry"),
    ("eat", "comer", "v", "to eat"),
    ("drink", "beber", "v", "to drink"),
    ("sleep", "dormir", "v", "to sleep"),
    ("seem", "parecer", "v", "to seem"),
    ("appear", "aparecer", "v", "to appear"),
    ("become", "convertirse", "v", "to become"),
    ("get", "conseguir", "v", "to get"),
    ("use", "usar", "v", "to use"),
    ("mean", "significar", "v", "to mean"),
    ("allow", "permitir", "v", "to allow"),
    ("let", "dejar", "v", "to let"),
    ("wave", "saludar", "v", "to wave"),
    ("time", "tiempo", "n", "time"),
    ("year", "año", "n", "year"),
    ("day", "día", "n", "day"),
    ("hour", "hora", "n", "hour"),
    ("morning", "mañana", "n", "morning"),
    ("evening", "tarde", "n", "evening"),
    ("night", "noche", "n", "night"),
    ("person", "persona", "n", "person"),
    ("people", "gente", "n", "people"),
    ("man", "hombre", "n", "man"),
    ("woman", "mujer", "n", "woman"),
    ("child", "niño", "n", "child"),
    ("children", "niños", "n", "children"),
    ("boy", "chico", "n", "boy"),
    ("girl", "chica", "n", "girl"),
    ("friend", "amigo", "n", "friend"),
    ("father", "padre", "n", "father"),
    ("mother", "madre", "n", "mother"),
    ("house", "casa", "n", "house"),
    ("home", "hogar", "n", "home"),
    ("room", "habitación", "n", "room"),
    ("door", "puerta", "n", "door"),
    ("window", "ventana", "n", "window"),
    ("table", "mesa", "n", "table"),
    ("book", "libro", "n", "book"),
    ("word", "palabra", "n", "word"),
    ("name", "nombre", "n", "name"),
    ("question", "pregunta", "n", "question"),
    ("city", "ciudad", "n", "city"),
    ("town", "pueblo", "n", "town"),
    ("road", "camino", "n", "road"),
    ("way", "camino", "n", "way, path"),
    ("place", "lugar", "n", "place"),
    ("side", "lado", "n", "side"),
    ("end", "final", "n", "end"),
    ("world", "mundo", "n", "world"),
    ("life", "vida", "n", "life"),
    ("work", "trabajo", "n", "work"),
    ("water", "agua", "n", "water"),
    ("light", "luz", "n", "light"),
    ("earth", "tierra", "n", "earth"),
    ("ground", "suelo", "n", "ground"),
    ("body", "cuerpo", "n", "body"),
    ("head", "cabeza", "n", "head"),
    ("face", "cara", "n", "face"),
    ("eye", "ojo", "n", "eye"),
    ("hand", "mano", "n", "hand"),
    ("leg", "pierna", "n", "leg"),
    ("foot", "pie", "n", "foot"),
    ("heart", "corazón", "n", "heart"),
    ("voice", "voz", "n", "voice"),
    ("thing", "cosa", "n", "thing"),
    ("matter", "asunto", "n", "matter"),
    ("season", "temporada", "n", "season"),
    ("good", "bueno", "a", "good"),
    ("bad", "malo", "a", "bad"),
    ("big", "grande", "a", "big"),
    ("large", "grande", "a", "large"),
    ("small", "pequeño", "a", "small"),
    ("little", "pequeño", "a", "little, small"),
    ("new", "nuevo", "a", "new"),
    ("old", "viejo", "a", "old"),
    ("young", "joven", "a", "young"),
    ("other", "otro", "a", "other"),
    ("another", "otro", "a", "another"),
    ("different", "diferente", "a", "different"),
    ("first", "primero", "a", "first"),
    ("second", "segundo", "a", "second"),
    ("last", "último", "a", "last"),
    ("next", "siguiente", "a", "next"),
    ("long", "largo", "a", "long"),
    ("short", "corto", "a", "short"),
    ("high", "alto", "a", "high, tall"),
    ("tall", "alto", "a", "tall"),
    ("right", "derecho", "a", "right"),
    ("left", "izquierdo", "a", "left"),
    ("whole", "entero", "a", "whole"),
    ("entire", "entero", "a", "entire"),
]

SKIP_AUTO_EN = {
    "a", "an", "the", "of", "to", "as", "at", "by", "s", "t", "d", "m", "re", "ve", "ll",
    "is", "am", "are", "was", "were", "been", "being", "be",
    "do", "does", "did", "done", "doing",
    "have", "has", "had", "having",
    "will", "would", "shall", "should", "can", "could", "may", "might", "must",
    "don", "doesn", "didn", "isn", "aren", "wasn", "weren", "haven", "hasn", "hadn",
    "won", "wouldn", "couldn", "shouldn", "ain", "oh", "ah", "um", "uh", "er", "hm",
    "hmm", "hey", "ok", "etc", "mr", "mrs", "ms", "dr", "st", "jr", "sr",
    "go", "went", "gone", "going", "goes",
    "got", "gotten", "getting", "gets",
    "saw", "seen", "came", "made", "took", "taken", "gave", "given",
    "its", "his", "her", "hers", "their", "theirs", "our", "ours", "your", "yours",
    "my", "mine", "me", "him", "us", "them", "it", "he", "she", "we", "you", "they", "i",
    "this", "that", "these", "those", "there", "here", "where", "when", "what", "who",
    "which", "whom", "whose", "why", "how",
}

BAD_SENSE_TAGS = {
    "archaic", "obsolete", "rare", "dated", "historical", "slang", "vulgar",
    "offensive", "derogatory", "pejorative", "humorous", "dialectal", "regional",
    "eye-dialect", "misspelling", "alt-of", "form-of", "nonstandard", "poetic",
}

PAREN_RE = re.compile(r"\([^)]*\)")
BRACKET_RE = re.compile(r"\[[^\]]*\]")
EN_WORD_RE = re.compile(r"^[a-z]+(?:-[a-z]+)?$")
ES_WORD_RE = re.compile(r"^[a-záéíóúüñ]+$")


def fetch_freq_map(url: str) -> dict[str, int]:
    req = urllib.request.Request(url, headers={"User-Agent": "lingua-franca-builder/1.0"})
    freqs: dict[str, int] = {}
    with urllib.request.urlopen(req, timeout=30) as resp:
        for line in resp.read().decode("utf-8", errors="ignore").splitlines():
            parts = line.split()
            if len(parts) >= 2:
                try:
                    freqs[parts[0].lower()] = int(parts[1])
                except ValueError:
                    pass
    return freqs


def extract_triggers_and_gloss(senses: list[dict[str, Any]], pos_code: str) -> tuple[str, list[tuple[str, float]]]:
    best_gloss = ""
    triggers: list[tuple[str, float]] = []
    seen: set[str] = set()

    for s_idx, sense in enumerate(senses[:5]):
        tags = set(sense.get("tags") or [])
        if tags & BAD_SENSE_TAGS:
            continue
        glosses = sense.get("glosses") or []
        if not glosses:
            continue
        raw = glosses[0].strip()
        if not raw:
            continue
        low_raw = raw.lower()
        if low_raw.startswith(("alternative form", "alternative spelling", "misspelling", "inflection of", "plural of", "feminine of", "masculine of", "diminutive of", "augmentative of", "first-person", "second-person", "third-person", "past participle", "present participle", "gerund of", "ellipsis of", "abbreviation of", "clipping of", "initialism of")):
            continue

        cleaned = PAREN_RE.sub(" ", raw)
        cleaned = BRACKET_RE.sub(" ", cleaned)
        cleaned = re.sub(r"\s+", " ", cleaned).strip(" .;,:")
        if not cleaned:
            continue

        if not best_gloss:
            parts = [p.strip() for p in re.split(r"[;]", cleaned)[0].split(",")[:2] if p.strip()]
            best_gloss = ", ".join(parts)[:60]

        for g_idx, grp in enumerate(re.split(r"[;/]", cleaned)):
            if g_idx > 2:
                break
            for i_idx, item in enumerate(grp.split(",")):
                if i_idx > 3:
                    break
                tok = item.strip().lower()
                for pfx in ("to ", "be ", "a ", "an ", "the "):
                    if tok.startswith(pfx):
                        tok = tok[len(pfx):].strip()
                if " " in tok or len(tok) < 2:
                    continue
                if not EN_WORD_RE.match(tok) or tok in seen or tok in SKIP_AUTO_EN:
                    continue
                if pos_code == "v" and tok.endswith("ly"):
                    continue
                if pos_code == "n" and len(tok) > 5 and (tok.endswith("ing") or tok.endswith("ed")):
                    continue
                if pos_code in ("d", "a") and len(tok) > 5 and (tok.endswith("ed") or tok.endswith("ing")):
                    continue
                seen.add(tok)
                bonus = 1.0 / ((1.0 + s_idx * 0.9) * (1.0 + g_idx * 0.9) * (1.0 + i_idx * 0.5))
                triggers.append((tok, bonus))

    return best_gloss, triggers


def pick_form(forms: list[dict[str, Any]], required: set[str], forbidden: set[str] | None = None) -> str:
    for f in forms:
        tags = set(f.get("tags") or [])
        if not required.issubset(tags):
            continue
        if forbidden and (tags & forbidden):
            continue
        # Prefer standard forms over vos/obsolete/archaic/rare/table-tags
        if tags & {"vos", "voseo", "archaic", "obsolete", "rare", "table-tags", "inflection-template", "multiword-construction"}:
            continue
        val = (f.get("form") or "").strip().lower()
        if not val or " " in val or val == "-":
            continue
        if ES_WORD_RE.match(val):
            return val
    return ""


def extract_verb_forms(forms: list[dict[str, Any]]) -> list[str] | None:
    arr = [
        pick_form(forms, {"indicative", "preterite", "first-person", "singular"}),
        pick_form(forms, {"indicative", "preterite", "second-person", "singular"}),
        pick_form(forms, {"indicative", "preterite", "third-person", "singular"}),
        pick_form(forms, {"indicative", "preterite", "first-person", "plural"}),
        pick_form(forms, {"indicative", "preterite", "second-person", "plural"}),
        pick_form(forms, {"indicative", "preterite", "third-person", "plural"}),
        pick_form(forms, {"indicative", "present", "first-person", "singular"}),
        pick_form(forms, {"indicative", "present", "second-person", "singular"}),
        pick_form(forms, {"indicative", "present", "third-person", "singular"}),
        pick_form(forms, {"indicative", "present", "first-person", "plural"}),
        pick_form(forms, {"indicative", "present", "second-person", "plural"}),
        pick_form(forms, {"indicative", "present", "third-person", "plural"}),
        pick_form(forms, {"imperative", "second-person", "singular"}, {"negative"}),
        pick_form(forms, {"gerund"}),
        pick_form(forms, {"participle", "past"}, {"feminine", "plural"}),
        pick_form(forms, {"indicative", "imperfect", "third-person", "singular"}),
    ]
    return arr if any(arr) else None


def extract_noun_forms(senses: list[dict[str, Any]], forms: list[dict[str, Any]]) -> list[str] | None:
    gender = ""
    for s in senses[:3]:
        t = set(s.get("tags") or [])
        if "masculine" in t and "feminine" in t:
            gender = "m"
            break
        if "masculine" in t:
            gender = "m"
            break
        if "feminine" in t:
            gender = "f"
            break
    pl = pick_form(forms, {"plural"}, {"feminine"} if gender == "m" else None)
    if not gender and not pl:
        return None
    return [gender, pl]


def extract_adj_forms(word: str, forms: list[dict[str, Any]]) -> list[str] | None:
    f_sg = pick_form(forms, {"feminine", "singular"})
    m_pl = pick_form(forms, {"masculine", "plural"}) or pick_form(forms, {"plural"}, {"feminine"})
    f_pl = pick_form(forms, {"feminine", "plural"})
    # Fallback regular Spanish agreement if Kaikki didn't list one
    if not f_sg and word.endswith("o"):
        f_sg = word[:-1] + "a"
    if not f_sg:
        f_sg = word
    if not m_pl:
        m_pl = word + ("s" if word[-1] in "aeiouáéíóú" else "es")
    if not f_pl:
        f_pl = f_sg + ("s" if f_sg[-1] in "aeiouáéíóú" else "es")
    if f_sg == word and m_pl == word and f_pl == word:
        return None
    return [f_sg, m_pl, f_pl]


def main() -> None:
    print("Downloading FrequencyWords es_50k.txt & en_50k.txt...")
    es_freq = fetch_freq_map(ES_FREQ_URL)
    en_freq = fetch_freq_map(EN_FREQ_URL)
    print(f"Loaded {len(es_freq)} ES freqs, {len(en_freq)} EN freqs")

    override_words = {es_w.split()[0] for _, es_w, _, _ in CORE_OVERRIDES if " " not in es_w}

    candidates: list[dict[str, Any]] = []
    by_es_pos: dict[tuple[str, str], dict[str, Any]] = {}
    by_es: dict[str, list[dict[str, Any]]] = {}

    def register(entry: dict[str, Any]) -> None:
        key = (entry["es"], entry["pos"])
        prev = by_es_pos.get(key)
        if prev is not None:
            # Prefer entry that carries inflection forms & more triggers
            if not prev["forms"] and entry["forms"]:
                prev["forms"] = entry["forms"]
            if not prev["gloss"] and entry["gloss"]:
                prev["gloss"] = entry["gloss"]
            if len(entry["triggers"]) > len(prev["triggers"]):
                prev["triggers"] = entry["triggers"]
            return
        by_es_pos[key] = entry
        by_es.setdefault(entry["es"], []).append(entry)
        candidates.append(entry)

    print("Streaming Kaikki Spanish dictionary (CC BY-SA 4.0)...")
    req = urllib.request.Request(KAIKKI_ES_URL, headers={"User-Agent": "lingua-franca-builder/1.0"})
    parsed_lines = 0
    kept_candidates = 0
    with urllib.request.urlopen(req, timeout=180) as resp:
        with gzip.GzipFile(fileobj=resp) as gz:
            for raw_line in gz:
                parsed_lines += 1
                if parsed_lines % 25000 == 0:
                    print(f"  processed {parsed_lines} lines, {kept_candidates} candidates...", flush=True)
                obj = json.loads(raw_line)
                word = (obj.get("word") or "").strip().lower()
                if not word or " " in word or not ES_WORD_RE.match(word):
                    continue
                pos_raw = (obj.get("pos") or "").strip().lower()
                pos_code = POS_MAP.get(pos_raw)
                if not pos_code:
                    continue
                # Fast filter: keep entries with decent ES frequency or in CORE_OVERRIDES
                freq = es_freq.get(word, 0)
                if freq < 40 and word not in override_words:
                    continue

                senses = obj.get("senses") or []
                gloss, triggers = extract_triggers_and_gloss(senses, pos_code)
                if not gloss and word not in override_words:
                    continue

                forms_list = obj.get("forms") or []
                forms_opt: list[str] | None = None
                if pos_code == "v":
                    forms_opt = extract_verb_forms(forms_list)
                elif pos_code == "n":
                    forms_opt = extract_noun_forms(senses, forms_list)
                elif pos_code == "a":
                    forms_opt = extract_adj_forms(word, forms_list)

                register({
                    "es": word,
                    "pos": pos_code,
                    "gloss": gloss,
                    "triggers": triggers,
                    "esFreq": freq,
                    "forms": forms_opt,
                    "en": [],
                })
                kept_candidates += 1

    print(f"Finished Kaikki stream: {parsed_lines} lines, {len(candidates)} unique (es, pos) candidates")

    claimed_en: dict[str, dict[str, Any]] = {}
    core_entries: list[dict[str, Any]] = []
    used_core_ids: set[int] = set()

    for en_word, es_word, pos_code, gloss in CORE_OVERRIDES:
        match = by_es_pos.get((es_word, pos_code))
        if not match and es_word in by_es:
            match = by_es[es_word][0]
        if not match:
            match = {
                "es": es_word,
                "pos": pos_code,
                "gloss": gloss,
                "triggers": [],
                "esFreq": es_freq.get(es_word, 50000),
                "forms": None,
                "en": [],
            }
            candidates.append(match)
            by_es_pos[(es_word, pos_code)] = match
        else:
            if pos_code in ("c", "p", "r", "t", "m") or (pos_code == "d" and match["pos"] == "d"):
                match["pos"] = pos_code
            if gloss and not match["gloss"]:
                match["gloss"] = gloss

        if en_word not in claimed_en:
            claimed_en[en_word] = match
            if en_word not in match["en"]:
                match["en"].append(en_word)

        if id(match) not in used_core_ids:
            used_core_ids.add(id(match))
            core_entries.append(match)

    # Best-scoring Spanish lemma claims each unclaimed English word
    en_best: dict[str, tuple[float, dict[str, Any]]] = {}
    for entry in candidates:
        freq_score = (entry["esFreq"] + 1.0) ** 0.30
        has_forms_bonus = 1.18 if entry["forms"] else 0.86
        for en_word, sense_bonus in entry["triggers"]:
            if en_word in claimed_en:
                continue
            score = (sense_bonus ** 1.55) * has_forms_bonus * freq_score
            prev = en_best.get(en_word)
            if prev is None or score > prev[0]:
                en_best[en_word] = (score, entry)

    # Prevent auto-claimed plural nouns from shadowing singular nouns
    noun_singulars = {w for w, e in claimed_en.items() if e["pos"] == "n"}
    noun_singulars |= {w for w, (_, e) in en_best.items() if e["pos"] == "n"}
    for en_word, (_, entry) in list(en_best.items()):
        if en_word in ("news", "means", "series", "species", "woods", "clothes", "glasses", "pants", "stairs", "scissors", "arms", "goods", "politics", "physics", "maths"):
            continue
        if en_word.endswith("s") and not en_word.endswith("ss") and len(en_word) > 3:
            if en_word[:-1] in noun_singulars:
                del en_best[en_word]
                continue
        if en_word.endswith("es") and len(en_word) > 4:
            if en_word[:-2] in noun_singulars:
                del en_best[en_word]
                continue

    for en_word, (_, entry) in en_best.items():
        if en_word not in entry["en"]:
            entry["en"].append(en_word)
        claimed_en[en_word] = entry

    mapped = [e for e in candidates if e["en"]]
    core_order = {id(e): idx for idx, e in enumerate(core_entries)}

    def rank_key(e: dict[str, Any]) -> tuple[float, str]:
        if id(e) in core_order:
            return (-1e9 + core_order[id(e)], e["es"])
        best_en_f = max((en_freq.get(w, 0) for w in e["en"]), default=0)
        score = (e["esFreq"] ** 0.55) * 2.2 + (best_en_f ** 0.55) * 1.4
        return (-score, e["es"])

    mapped.sort(key=rank_key)
    selected = mapped[:20000]

    rows: list[list[Any]] = []
    for e in selected:
        # [target, targetStress, posCode, gloss, en[], forms?]
        # Spanish orthography already encodes stress natively, so targetStress == target.
        row: list[Any] = [e["es"], e["es"], e["pos"], e["gloss"], e["en"]]
        if e["forms"]:
            row.append(e["forms"])
        rows.append(row)

    pack = {
        "version": 1,
        "lang": "es",
        "rows": rows,
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(pack, ensure_ascii=False, separators=(",", ":"))
    OUT_PATH.write_text(raw, encoding="utf-8")
    gz_len = len(gzip.compress(raw.encode("utf-8"), compresslevel=9))
    with_forms = sum(1 for e in selected if e["forms"])
    unique_en = sum(len(e["en"]) for e in selected)

    print(f"\nWrote {OUT_PATH}:")
    print(f"  Entries : {len(rows)} ({with_forms} with inflection tables, {unique_en} EN triggers)")
    print(f"  Size    : {len(raw)/1024/1024:.2f} MB raw ({gz_len/1024:.1f} KB gzip)")

    by_en = {}
    for r_idx, e in enumerate(selected, 1):
        for w in e["en"]:
            by_en.setdefault(w, (r_idx, e))
    print("\nSpot checks:")
    for w in ["say", "go", "have", "know", "speak", "house", "city", "friend", "hand", "eye", "water", "table", "window", "good", "big", "new", "little", "different", "season", "open", "run", "read"]:
        hit = by_en.get(w)
        if hit:
            r, e = hit
            print(f"  {w:12s} -> #{r:<5d} {e['es']} ({e['pos']}) forms={bool(e['forms'])}")
        else:
            print(f"  {w:12s} -> MISSING")


if __name__ == "__main__":
    main()
