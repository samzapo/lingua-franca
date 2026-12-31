#!/usr/bin/env python3
"""
Build compact, stressed, morphologically-inflected English->Russian dictionary
for lingua-franca from OpenRussian CSVs (CC BY-SA 4.0) and FrequencyWords (MIT).

Outputs:
  - public/data/russian-dict.json   (full ~20k-25k ranked entries with inflections)
  - src/vocab/russian-core.json     (top 1,000 instant-boot core entries, compact)

Note: Download OpenRussian CSVs (others.csv, nouns.csv, verbs.csv, adjectives.csv)
and ru_50k.txt / en_50k.txt into the input directory passed as argv[1].
"""
from __future__ import annotations

import csv
import gzip
import json
import re
import sys
from pathlib import Path

VOWELS = set("аеиоуыэюяАЕИОУЫЭЮЯ")
ALL_VOWELS = VOWELS | {"ё", "Ё"}

# Core English trigger overrides for ultra-high-frequency words & function words.
# Guarantees clean, idiomatic primary mappings that won't be hijacked by noisy glosses.
# Format: (en_word, ru_stress, pos_code, gloss, forced_rank_hint)
CORE_OVERRIDES: list[tuple[str, str, str, str]] = [
    ("and", "и", "c", "and"),
    ("in", "в", "p", "in, into"),
    ("into", "в", "p", "into"),
    ("not", "не", "t", "not"),
    ("he", "он", "r", "he"),
    ("on", "на", "p", "on, at"),
    ("upon", "на", "p", "upon, on"),
    ("i", "я", "r", "I"),
    ("what", "что", "r", "what"),
    ("be", "быть", "v", "to be"),
    ("with", "с", "p", "with"),
    ("all", "все", "d", "all, everyone"),
    ("whole", "це́лый", "a", "whole, entire"),
    ("entire", "це́лый", "a", "entire, whole"),
    ("this", "э́то", "r", "this"),
    ("how", "как", "d", "how"),
    ("she", "она́", "r", "she"),
    ("along", "по", "p", "along, by"),
    ("but", "но", "c", "but"),
    ("they", "они́", "r", "they"),
    ("toward", "к", "p", "toward"),
    ("towards", "к", "p", "towards"),
    ("from", "из", "p", "from, out of"),
    ("we", "мы", "r", "we"),
    ("behind", "за", "p", "behind"),
    ("you", "вы", "r", "you"),
    ("so", "так", "d", "so, thus"),
    ("thus", "так", "d", "thus, so"),
    ("say", "сказа́ть", "v", "to say"),
    ("said", "сказа́ть", "v", "said"),
    ("which", "кото́рый", "r", "which, who"),
    ("can", "мочь", "v", "can, be able"),
    ("could", "мочь", "v", "could"),
    ("person", "челове́к", "n", "person"),
    ("human", "челове́к", "n", "human"),
    ("about", "о", "p", "about"),
    ("one", "оди́н", "m", "one"),
    ("still", "ещё", "d", "still, yet"),
    ("yet", "ещё", "d", "yet, still"),
    ("would", "бы", "t", "would"),
    ("such", "тако́й", "d", "such"),
    ("only", "то́лько", "d", "only"),
    ("just", "про́сто", "d", "just, simply"),
    ("own", "свой", "d", "one's own"),
    ("when", "когда́", "c", "when"),
    ("already", "уже́", "d", "already"),
    ("for", "для", "p", "for"),
    ("who", "кто", "r", "who"),
    ("yes", "да", "t", "yes"),
    ("speak", "говори́ть", "v", "to speak"),
    ("talk", "говори́ть", "v", "to talk"),
    ("year", "год", "n", "year"),
    ("know", "знать", "v", "to know"),
    ("my", "мой", "d", "my"),
    ("mine", "мой", "d", "mine"),
    ("his", "его́", "d", "his"),
    ("him", "его́", "r", "him"),
    ("her", "её", "d", "her"),
    ("hers", "её", "d", "hers"),
    ("their", "их", "d", "their"),
    ("theirs", "их", "d", "theirs"),
    ("them", "их", "r", "them"),
    ("me", "меня́", "r", "me"),
    ("us", "нас", "r", "us"),
    ("it", "э́то", "r", "it"),
    ("its", "его́", "d", "its"),
    ("until", "до", "p", "until"),
    ("till", "до", "p", "till"),
    ("or", "и́ли", "c", "or"),
    ("if", "е́сли", "c", "if"),
    ("time", "вре́мя", "n", "time"),
    ("hand", "рука́", "n", "hand, arm"),
    ("no", "нет", "t", "no"),
    ("most", "са́мый", "d", "most"),
    ("neither", "ни", "t", "neither"),
    ("nor", "ни", "t", "nor"),
    ("become", "стать", "v", "to become"),
    ("big", "большо́й", "a", "big"),
    ("large", "большо́й", "a", "large"),
    ("even", "да́же", "t", "even"),
    ("other", "друго́й", "a", "other"),
    ("another", "друго́й", "a", "another"),
    ("our", "наш", "d", "our"),
    ("ours", "наш", "d", "ours"),
    ("your", "ваш", "d", "your"),
    ("yours", "ваш", "d", "yours"),
    ("under", "под", "p", "under"),
    ("beneath", "под", "p", "beneath"),
    ("where", "где", "d", "where"),
    ("matter", "де́ло", "n", "matter"),
    ("business", "де́ло", "n", "business"),
    ("eat", "есть", "v", "to eat"),
    ("once", "раз", "n", "once"),
    ("two", "два", "m", "two"),
    ("three", "три", "m", "three"),
    ("there", "там", "d", "there"),
    ("than", "чем", "c", "than"),
    ("eye", "глаз", "n", "eye"),
    ("life", "жизнь", "n", "life"),
    ("first", "пе́рвый", "a", "first"),
    ("day", "день", "n", "day"),
    ("nothing", "ничего́", "r", "nothing"),
    ("something", "что́-то", "r", "something"),
    ("anything", "что́-нибудь", "r", "anything"),
    ("everything", "всё", "r", "everything"),
    ("someone", "кто́-то", "r", "someone"),
    ("somebody", "кто́-то", "r", "somebody"),
    ("anyone", "кто́-нибудь", "r", "anyone"),
    ("anybody", "кто́-нибудь", "r", "anybody"),
    ("everyone", "все", "r", "everyone"),
    ("everybody", "все", "r", "everybody"),
    ("nobody", "никто́", "r", "nobody"),
    ("somewhere", "где́-то", "d", "somewhere"),
    ("anywhere", "где́-нибудь", "d", "anywhere"),
    ("everywhere", "везде́", "d", "everywhere"),
    ("nowhere", "нигде́", "d", "nowhere"),
    ("somehow", "ка́к-то", "d", "somehow"),
    ("then", "пото́м", "d", "then"),
    ("very", "о́чень", "d", "very"),
    ("want", "хоте́ть", "v", "to want"),
    ("whether", "ли", "t", "whether"),
    ("head", "голова́", "n", "head"),
    ("must", "на́до", "d", "must"),
    ("without", "без", "p", "without"),
    ("see", "ви́деть", "v", "to see"),
    ("go", "идти́", "v", "to go"),
    ("walk", "идти́", "v", "to walk"),
    ("now", "сейча́с", "d", "now"),
    ("also", "то́же", "d", "also"),
    ("too", "то́же", "d", "too"),
    ("stand", "стоя́ть", "v", "to stand"),
    ("friend", "друг", "n", "friend"),
    ("house", "дом", "n", "house"),
    ("home", "дом", "n", "home"),
    ("may", "мо́жно", "d", "may"),
    ("might", "мочь", "v", "might"),
    ("after", "по́сле", "p", "after"),
    ("word", "сло́во", "n", "word"),
    ("here", "здесь", "d", "here"),
    ("think", "ду́мать", "v", "to think"),
    ("place", "ме́сто", "n", "place"),
    ("ask", "спроси́ть", "v", "to ask"),
    ("through", "че́рез", "p", "through"),
    ("across", "че́рез", "p", "across"),
    ("face", "лицо́", "n", "face"),
    ("good", "хоро́ший", "a", "good"),
    ("every", "ка́ждый", "d", "every"),
    ("each", "ка́ждый", "d", "each"),
    ("new", "но́вый", "a", "new"),
    ("live", "жить", "v", "to live"),
    ("should", "до́лжен", "a", "should"),
    ("look", "смотре́ть", "v", "to look"),
    ("watch", "смотре́ть", "v", "to watch"),
    ("why", "почему́", "d", "why"),
    ("because", "потому́", "d", "because"),
    ("side", "сторона́", "n", "side"),
    ("simply", "про́сто", "d", "simply"),
    ("leg", "нога́", "n", "leg"),
    ("foot", "нога́", "n", "foot"),
    ("sit", "сиде́ть", "v", "to sit"),
    ("understand", "поня́ть", "v", "to understand"),
    ("have", "име́ть", "v", "to have"),
    ("certainly", "коне́чно", "d", "certainly"),
    ("do", "де́лать", "v", "to do"),
    ("make", "де́лать", "v", "to make"),
    ("suddenly", "вдруг", "d", "suddenly"),
    ("over", "над", "p", "over"),
    ("above", "над", "p", "above"),
    ("take", "взять", "v", "to take"),
    ("door", "дверь", "n", "door"),
    ("before", "пе́ред", "p", "before"),
    ("seem", "каза́ться", "v", "to seem"),
    ("appear", "каза́ться", "v", "to appear"),
    ("work", "рабо́та", "n", "work"),
    ("earth", "земля́", "n", "earth"),
    ("ground", "земля́", "n", "ground"),
    ("land", "земля́", "n", "land"),
    ("end", "коне́ц", "n", "end"),
    ("several", "не́сколько", "d", "several"),
    ("hour", "час", "n", "hour"),
    ("voice", "го́лос", "n", "voice"),
    ("city", "го́род", "n", "city"),
    ("town", "го́род", "n", "town"),
    ("last", "про́шлый", "a", "last, previous"),
    ("final", "после́дний", "a", "final"),
    ("next", "сле́дующий", "a", "next"),
    ("while", "пока́", "d", "while"),
    ("well", "хорошо́", "d", "well"),
    ("give", "дать", "v", "to give"),
    ("water", "вода́", "n", "water"),
    ("more", "бо́льше", "d", "more"),
    ("less", "ме́ньше", "d", "less"),
    ("although", "хотя́", "c", "although"),
    ("though", "хотя́", "c", "though"),
    ("always", "всегда́", "d", "always"),
    ("never", "никогда́", "d", "never"),
    ("ever", "когда́-либо", "d", "ever"),
    ("second", "второ́й", "a", "second"),
    ("table", "стол", "n", "table"),
    ("world", "мир", "n", "world"),
    ("peace", "мир", "n", "peace"),
    ("body", "те́ло", "n", "body"),
    ("between", "ме́жду", "p", "between"),
    ("among", "среди́", "p", "among"),
    ("night", "ночь", "n", "night"),
    ("morning", "у́тро", "n", "morning"),
    ("evening", "ве́чер", "n", "evening"),
    ("today", "сего́дня", "d", "today"),
    ("tomorrow", "за́втра", "d", "tomorrow"),
    ("yesterday", "вчера́", "d", "yesterday"),
    ("father", "оте́ц", "n", "father"),
    ("mother", "мать", "n", "mother"),
    ("woman", "же́нщина", "n", "woman"),
    ("man", "мужчи́на", "n", "man"),
    ("child", "ребёнок", "n", "child"),
    ("children", "де́ти", "n", "children"),
    ("people", "лю́ди", "n", "people"),
    ("boy", "ма́льчик", "n", "boy"),
    ("girl", "де́вочка", "n", "girl"),
    ("book", "кни́га", "n", "book"),
    ("room", "ко́мната", "n", "room"),
    ("window", "окно́", "n", "window"),
    ("light", "свет", "n", "light"),
    ("road", "доро́га", "n", "road"),
    ("way", "путь", "n", "way, path"),
    ("heart", "се́рдце", "n", "heart"),
    ("name", "и́мя", "n", "name"),
    ("question", "вопро́с", "n", "question"),
    ("answer", "отве́тить", "v", "to answer"),
    ("again", "опя́ть", "d", "again"),
    ("find", "найти́", "v", "to find"),
    ("begin", "нача́ть", "v", "to begin"),
    ("start", "нача́ть", "v", "to start"),
    ("come", "прийти́", "v", "to come"),
    ("leave", "уйти́", "v", "to leave"),
    ("get", "получи́ть", "v", "to get"),
    ("keep", "держа́ть", "v", "to keep"),
    ("hold", "держа́ть", "v", "to hold"),
    ("put", "положи́ть", "v", "to put"),
    ("bring", "принести́", "v", "to bring"),
    ("carry", "нести́", "v", "to carry"),
    ("let", "позво́лить", "v", "to let, allow"),
    ("allow", "позво́лить", "v", "to allow"),
    ("try", "попро́бовать", "v", "to try"),
    ("wave", "маха́ть", "v", "to wave"),
    ("mean", "зна́чить", "v", "to mean"),
    ("need", "ну́жно", "d", "need"),
    ("feel", "чу́вствовать", "v", "to feel"),
    ("hear", "слы́шать", "v", "to hear"),
    ("listen", "слу́шать", "v", "to listen"),
    ("love", "люби́ть", "v", "to love"),
    ("remember", "по́мнить", "v", "to remember"),
    ("forget", "забы́ть", "v", "to forget"),
    ("turn", "поверну́ть", "v", "to turn"),
    ("stop", "останови́ться", "v", "to stop"),
    ("open", "откры́ть", "v", "to open"),
    ("close", "закры́ть", "v", "to close"),
    ("shut", "закры́ть", "v", "to shut"),
    ("read", "чита́ть", "v", "to read"),
    ("write", "писа́ть", "v", "to write"),
    ("play", "игра́ть", "v", "to play"),
    ("run", "бежа́ть", "v", "to run"),
    ("help", "помо́чь", "v", "to help"),
    ("use", "испо́льзовать", "v", "to use"),
    ("different", "ра́зный", "a", "different"),
    ("little", "ма́ленький", "a", "little, small"),
    ("small", "ма́ленький", "a", "small"),
    ("bad", "плохо́й", "a", "bad"),
    ("old", "ста́рый", "a", "old"),
    ("young", "молодо́й", "a", "young"),
    ("right", "пра́вый", "a", "right"),
    ("left", "ле́вый", "a", "left"),
    ("high", "высо́кий", "a", "high, tall"),
    ("tall", "высо́кий", "a", "tall"),
    ("long", "дли́нный", "a", "long"),
    ("short", "коро́ткий", "a", "short"),
    ("both", "о́ба", "m", "both"),
    ("around", "вокру́г", "p", "around"),
    ("back", "наза́д", "d", "back"),
    ("up", "вверх", "d", "up"),
    ("down", "вниз", "d", "down"),
    ("away", "прочь", "d", "away"),
    ("out", "нару́жу", "d", "out"),
    ("almost", "почти́", "d", "almost"),
    ("nearly", "почти́", "d", "nearly"),
    ("really", "действи́тельно", "d", "really"),
    ("actually", "на са́мом де́ле", "d", "actually"),
    ("maybe", "мо́жет быть", "d", "maybe"),
    ("perhaps", "возмо́жно", "d", "perhaps"),
    ("probably", "наве́рное", "d", "probably"),
    ("quite", "дово́льно", "d", "quite"),
    ("rather", "скорее́", "d", "rather"),
    ("enough", "доста́точно", "d", "enough"),
    ("many", "мно́го", "d", "many"),
    ("much", "мно́го", "d", "much"),
    ("few", "ма́ло", "d", "few"),
    ("thing", "вещь", "n", "thing"),
    ("these", "э́ти", "d", "these"),
    ("those", "те", "d", "those"),
    ("that", "что", "c", "that"),
    ("myself", "себя́", "r", "myself"),
    ("yourself", "себя́", "r", "yourself"),
    ("himself", "себя́", "r", "himself"),
    ("herself", "себя́", "r", "herself"),
    ("itself", "себя́", "r", "itself"),
    ("ourselves", "себя́", "r", "ourselves"),
    ("themselves", "себя́", "r", "themselves"),
]

# English words that should NOT be auto-claimed by noisy OpenRussian dictionary glosses
# (they are either articles/auxiliaries/contractions handled by the phrase/inflection engine,
# or ultra-high-frequency words owned by CORE_OVERRIDES).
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

PAREN_RE = re.compile(r"\([^)]*\)")
BRACKET_RE = re.compile(r"\[[^\]]*\]")
NON_ASCII_WORD_RE = re.compile(r"^[a-z]+(?:-[a-z]+)?$")
CYRILLIC_RE = re.compile(r"^[А-Яа-яЁё\u0301\- ]+$")


def convert_stress(accented: str, bare: str) -> str:
    """Convert OpenRussian apostrophe stress (' after vowel) to combining acute U+0301."""
    if not accented:
        return bare
    # Take first variant if OpenRussian lists alternatives separated by comma/slash
    s = accented.split(",")[0].split(";")[0].split("/")[0].strip()
    # Normalize any stray straight apostrophes after vowels to U+0301
    out: list[str] = []
    for ch in s:
        if ch in ("'", "’"):
            if out and out[-1] in VOWELS:
                out.append("\u0301")
            continue
        if ch == "\u0301":
            if out and out[-1] in VOWELS:
                out.append("\u0301")
            continue
        out.append(ch)
    res = "".join(out)
    # Fix accidental Latin accented lookalikes if any
    repl = {"ó": "о\u0301", "á": "а\u0301", "é": "е\u0301", "ú": "у\u0301", "í": "и\u0301"}
    for k, v in repl.items():
        res = res.replace(k, v)
    if not CYRILLIC_RE.match(res):
        clean_bare = bare.split(",")[0].split(";")[0].split("/")[0].strip()
        return clean_bare if CYRILLIC_RE.match(clean_bare) else ""
    return res


def clean_form(val: str, fallback: str = "") -> str:
    if not val:
        return fallback
    s = convert_stress(val, val.replace("'", "").replace("’", ""))
    return s if s else fallback


def strip_stress(s: str) -> str:
    return s.replace("\u0301", "")


def parse_en_triggers(raw: str, pos_code: str) -> list[tuple[str, float]]:
    """Return [(en_word, quality_bonus)] extracted cleanly from OpenRussian translations_en."""
    if not raw:
        return []
    cleaned = PAREN_RE.sub(" ", raw)
    cleaned = BRACKET_RE.sub(" ", cleaned)
    # Split primary groups by ';' and '/' and synonyms by ','
    groups = re.split(r"[;/]", cleaned)
    out: list[tuple[str, float]] = []
    seen: set[str] = set()
    for g_idx, grp in enumerate(groups):
        if g_idx > 4:
            break
        for s_idx, item in enumerate(grp.split(",")):
            if s_idx > 5:
                break
            tok = item.strip().lower()
            if not tok:
                continue
            # Strip common English gloss prefixes
            for pfx in ("to ", "be ", "a ", "an ", "the "):
                if tok.startswith(pfx):
                    tok = tok[len(pfx):].strip()
            # Reject multi-word glosses (handled in phrase table) & noisy tokens
            if " " in tok or len(tok) < 2:
                continue
            if not NON_ASCII_WORD_RE.match(tok):
                continue
            if tok in seen or tok in SKIP_AUTO_EN:
                continue
            # Skip noisy gerund/participle/pluralized-noun triggers on verbs & obscure nouns/adjs
            if pos_code == "v" and tok.endswith("ly"):
                continue
            if pos_code == "v" and item.strip().lower().startswith("be ") and tok.endswith("s"):
                continue
            if pos_code == "n" and len(tok) > 5 and (tok.endswith("ing") or tok.endswith("ed")):
                continue
            if pos_code in ("d", "a") and len(tok) > 5 and (tok.endswith("ed") or tok.endswith("ing")):
                continue
            seen.add(tok)
            # Strongly prefer the primary sense/synonym listed first by OpenRussian
            bonus = 1.0 / ((1.0 + g_idx * 1.15) * (1.0 + s_idx * 0.55))
            out.append((tok, bonus))
    return out


def first_short_gloss(raw: str) -> str:
    if not raw:
        return ""
    cleaned = PAREN_RE.sub("", raw).split(";")[0].split(",")[:2]
    res = ", ".join(p.strip() for p in cleaned if p.strip())
    return res[:60]


def load_freq_map(path: Path) -> dict[str, int]:
    freqs: dict[str, int] = {}
    if not path.exists():
        return freqs
    for line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        parts = line.split()
        if len(parts) >= 2:
            try:
                freqs[parts[0].lower()] = int(parts[1])
            except ValueError:
                pass
    return freqs


def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: build_dictionary.py <openrussian_dir>", file=sys.stderr)
        sys.exit(1)

    src_dir = Path(sys.argv[1])
    ru_freq = load_freq_map(src_dir / "ru_50k.txt")
    en_freq = load_freq_map(src_dir / "en_50k.txt")
    print(f"Loaded {len(ru_freq)} RU freqs, {len(en_freq)} EN freqs")

    # Collect all candidate Russian entries indexed by (ru_bare, pos_code)
    candidates: list[dict] = []
    by_ru_pos: dict[tuple[str, str], dict] = {}
    by_ru: dict[str, list[dict]] = {}

    def register(entry: dict) -> None:
        key = (entry["ru"], entry["pos"])
        if key in by_ru_pos:
            return
        by_ru_pos[key] = entry
        by_ru.setdefault(entry["ru"], []).append(entry)
        candidates.append(entry)

    # 1. Load verbs.csv
    with open(src_dir / "verbs.csv", encoding="utf-8") as f:
        for idx, row in enumerate(csv.DictReader(f, delimiter="\t")):
            bare = (row.get("bare") or "").strip().lower()
            if not bare or " " in bare:
                continue
            stress = convert_stress(row.get("accented") or bare, bare)
            if not stress:
                continue
            aspect = (row.get("aspect") or "").strip().lower()
            forms = [
                clean_form(row.get("past_m", "")),
                clean_form(row.get("past_f", "")),
                clean_form(row.get("past_n", "")),
                clean_form(row.get("past_pl", "")),
                clean_form(row.get("presfut_sg1", "")),
                clean_form(row.get("presfut_sg2", "")),
                clean_form(row.get("presfut_sg3", "")),
                clean_form(row.get("presfut_pl1", "")),
                clean_form(row.get("presfut_pl2", "")),
                clean_form(row.get("presfut_pl3", "")),
                clean_form(row.get("imperative_sg", "")),
            ]
            # Drop completely empty inflection tables
            forms_opt = forms if any(forms) else None
            register({
                "ru": strip_stress(stress),
                "ruStress": stress,
                "pos": "v",
                "aspect": aspect,
                "gloss": first_short_gloss(row.get("translations_en") or ""),
                "rawEn": row.get("translations_en") or "",
                "ruFreq": ru_freq.get(bare, 0),
                "csvIdx": idx,
                "forms": forms_opt,
                "en": [],
            })

    # 2. Load nouns.csv
    with open(src_dir / "nouns.csv", encoding="utf-8") as f:
        for idx, row in enumerate(csv.DictReader(f, delimiter="\t")):
            bare = (row.get("bare") or "").strip().lower()
            if not bare or " " in bare:
                continue
            stress = convert_stress(row.get("accented") or bare, bare)
            if not stress:
                continue
            g_raw = (row.get("gender") or "").strip().lower()
            gender = g_raw if g_raw in ("m", "f", "n", "pl") else ""
            forms = [
                gender,
                clean_form(row.get("pl_nom", "")),
                clean_form(row.get("sg_gen", "")),
                clean_form(row.get("sg_dat", "")),
                clean_form(row.get("sg_acc", "")),
                clean_form(row.get("sg_inst", "")),
                clean_form(row.get("sg_prep", "")),
                clean_form(row.get("pl_gen", "")),
                clean_form(row.get("pl_dat", "")),
                clean_form(row.get("pl_inst", "")),
                clean_form(row.get("pl_prep", "")),
            ]
            forms_opt = forms if any(forms[1:]) or gender else None
            register({
                "ru": strip_stress(stress),
                "ruStress": stress,
                "pos": "n",
                "aspect": "",
                "gloss": first_short_gloss(row.get("translations_en") or ""),
                "rawEn": row.get("translations_en") or "",
                "ruFreq": ru_freq.get(bare, 0),
                "csvIdx": idx,
                "forms": forms_opt,
                "en": [],
            })

    # 3. Load adjectives.csv (skip misclassified adverbs/pronouns already in others/verbs)
    with open(src_dir / "adjectives.csv", encoding="utf-8") as f:
        for idx, row in enumerate(csv.DictReader(f, delimiter="\t")):
            bare = (row.get("bare") or "").strip().lower()
            if not bare or " " in bare:
                continue
            stress = convert_stress(row.get("accented") or bare, bare)
            if not stress:
                continue
            f_nom = clean_form(row.get("decl_f_nom", ""))
            n_nom = clean_form(row.get("decl_n_nom", ""))
            pl_nom = clean_form(row.get("decl_pl_nom", ""))
            short_m = clean_form(row.get("short_m", ""))
            short_f = clean_form(row.get("short_f", ""))
            short_n = clean_form(row.get("short_n", ""))
            short_pl = clean_form(row.get("short_pl", ""))
            comp = clean_form(row.get("comparative", ""))
            # Only treat as adjective if it actually declines like an adjective
            has_adj_decl = any([f_nom, n_nom, pl_nom, short_m, comp])
            pos = "a" if has_adj_decl else "d"
            forms_opt = [f_nom, n_nom, pl_nom, short_m, short_f, short_n, short_pl, comp] if has_adj_decl else None
            register({
                "ru": strip_stress(stress),
                "ruStress": stress,
                "pos": pos,
                "aspect": "",
                "gloss": first_short_gloss(row.get("translations_en") or ""),
                "rawEn": row.get("translations_en") or "",
                "ruFreq": ru_freq.get(bare, 0),
                "csvIdx": idx,
                "forms": forms_opt,
                "en": [],
            })

    # 4. Load others.csv (adverbs, prepositions, conjunctions, pronouns, particles)
    with open(src_dir / "others.csv", encoding="utf-8") as f:
        for idx, row in enumerate(csv.DictReader(f, delimiter="\t")):
            bare = (row.get("bare") or "").strip().lower()
            if not bare or " " in bare:
                continue
            stress = convert_stress(row.get("accented") or bare, bare)
            if not stress:
                continue
            register({
                "ru": strip_stress(stress),
                "ruStress": stress,
                "pos": "d",
                "aspect": "",
                "gloss": first_short_gloss(row.get("translations_en") or ""),
                "rawEn": row.get("translations_en") or "",
                "ruFreq": ru_freq.get(bare, 0),
                "csvIdx": idx,
                "forms": None,
                "en": [],
            })

    print(f"Total OpenRussian candidates parsed: {len(candidates)}")

    # Ensure core overrides exist & attach their forced English triggers first
    claimed_en: dict[str, dict] = {}
    core_entries: list[dict] = []
    used_core_ids: set[int] = set()

    for en_word, ru_stress, pos_code, gloss in CORE_OVERRIDES:
        clean_stress = convert_stress(ru_stress, strip_stress(ru_stress))
        ru_bare = strip_stress(clean_stress)
        match = by_ru_pos.get((ru_bare, pos_code))
        if not match:
            alt = by_ru.get(ru_bare)
            if alt:
                match = alt[0]
        if not match:
            # Create synthetic core entry (preserves e.g. multi-word Russian "на самом деле")
            match = {
                "ru": ru_bare,
                "ruStress": clean_stress,
                "pos": pos_code,
                "aspect": "",
                "gloss": gloss,
                "rawEn": en_word,
                "ruFreq": ru_freq.get(ru_bare, 50000),
                "csvIdx": 0,
                "forms": None,
                "en": [],
            }
            candidates.append(match)
            by_ru_pos[(ru_bare, pos_code)] = match
        else:
            # Preserve curated POS code for function words / pronouns
            if pos_code in ("c", "p", "r", "t", "m") or (pos_code == "d" and match["pos"] == "d"):
                match["pos"] = pos_code
            if gloss and not match["gloss"]:
                match["gloss"] = gloss
            # Use curated stress only if OpenRussian didn't mark stress on multi-syllable word
            if "\u0301" not in match["ruStress"] and "\u0301" in clean_stress:
                match["ruStress"] = clean_stress

        if en_word not in claimed_en:
            claimed_en[en_word] = match
            if en_word not in match["en"]:
                match["en"].append(en_word)

        if id(match) not in used_core_ids:
            used_core_ids.add(id(match))
            core_entries.append(match)

    # Assign English triggers from OpenRussian entries using combined frequency & sense rank
    # (best scoring Russian lemma claims each unclaimed English word)
    en_best: dict[str, tuple[float, dict]] = {}
    for entry in candidates:
        triggers = parse_en_triggers(entry["rawEn"], entry["pos"])
        ru_f = entry["ruFreq"]
        # Keep frequency influence gentle so exact primary translations beat loose high-frequency synonyms
        freq_score = (ru_f + 1.0) ** 0.25
        csv_bonus = 1.0 / (1.0 + entry["csvIdx"] / 5000.0)
        for en_word, sense_bonus in triggers:
            if en_word in claimed_en:
                continue
            # Strongly prefer exact single-gloss entries and entries with full inflection tables;
            # gently prefer nouns over rare "-овать"/"-изировать" verbs on shared words.
            has_forms_bonus = 1.15 if entry["forms"] else 0.85
            pos_bonus = 1.0
            if entry["pos"] == "v" and (entry["ru"].endswith("овать") or entry["ru"].endswith("изировать")):
                pos_bonus = 0.72
            score = (sense_bonus ** 1.6) * has_forms_bonus * pos_bonus * (freq_score * 0.9 + csv_bonus * 6.0)
            prev = en_best.get(en_word)
            if prev is None or score > prev[0]:
                en_best[en_word] = (score, entry)

    # Prevent auto-extracted pluralized noun words (e.g. "eyes", "friends", "arms")
    # from shadowing the regular plural of an existing noun entry.
    noun_singulars = {
        w for w, e in claimed_en.items() if e["pos"] == "n"
    }
    for en_word, (_, entry) in list(en_best.items()):
        if entry["pos"] == "n" or entry["pos"] == "v":
            if en_word.endswith("s") and not en_word.endswith("ss") and len(en_word) > 3:
                if en_word[:-1] in noun_singulars:
                    del en_best[en_word]
                    continue
            if en_word.endswith("es") and len(en_word) > 4:
                if en_word[:-2] in noun_singulars:
                    del en_best[en_word]
                    continue

    # Also skip auto triggers that collide with a singular noun from en_best itself
    best_nouns = {w for w, (_, e) in en_best.items() if e["pos"] == "n"}
    all_nouns = noun_singulars | best_nouns
    for en_word, (_, entry) in list(en_best.items()):
        if en_word in ("news", "means", "series", "species", "woods", "clothes", "glasses", "pants", "stairs", "scissors", "arms", "goods", "politics", "physics", "maths"):
            continue
        if en_word.endswith("s") and not en_word.endswith("ss") and len(en_word) > 3:
            if en_word[:-1] in all_nouns and entry["pos"] != "n":
                del en_best[en_word]
                continue
        if en_word.endswith("es") and len(en_word) > 4:
            if en_word[:-2] in all_nouns and entry["pos"] != "n":
                del en_best[en_word]
                continue

    for en_word, (_, entry) in en_best.items():
        if en_word not in entry["en"]:
            entry["en"].append(en_word)
        claimed_en[en_word] = entry

    # Keep entries that actually have English triggers (plus core), ranked smoothly by corpus importance
    mapped = [e for e in candidates if e["en"]]
    # Score order: core curated order preserved gently at top, then combined RU + EN frequency
    core_order = {id(e): idx for idx, e in enumerate(core_entries)}

    def rank_key(e: dict) -> tuple[float, int]:
        if id(e) in core_order:
            # Put core words firmly in the top band (roughly 1..400)
            return (-1e9 + core_order[id(e)], 0)
        best_en_f = max((en_freq.get(w, 0) for w in e["en"]), default=0)
        # Blend Russian frequency and English frequency so useful novel vocabulary rises to the top
        score = (e["ruFreq"] ** 0.55) * 2.2 + (best_en_f ** 0.55) * 1.4
        if e["ruFreq"] == 0 and best_en_f == 0:
            score -= e["csvIdx"] * 0.01
        return (-score, e["csvIdx"])

    mapped.sort(key=rank_key)

    # Deduplicate exact (ru, pos) already guaranteed; cap total at 26,000 crisp entries
    MAX_ENTRIES = 26000
    selected = mapped[:MAX_ENTRIES]

    def compact_row(e: dict) -> list:
        base = [e["ru"], e["ruStress"], e["pos"], e["gloss"], e["en"]]
        if e["forms"]:
            base.append(e["forms"])
        return base

    # Emit core 1,000 (instant initial load inside Vite bundle) & full dictionary (lazy-fetched from public/data)
    core_1000 = [compact_row(e) for e in selected[:1000]]
    full_rows = [compact_row(e) for e in selected]

    repo_root = Path("/home/samzapo/Development/lingua-franca")
    core_path = repo_root / "src/vocab/russian-core.json"
    full_path = repo_root / "public/data/russian-dict.json"
    full_path.parent.mkdir(parents=True, exist_ok=True)

    core_json = json.dumps(core_1000, ensure_ascii=False, separators=(",", ":"))
    full_json = json.dumps(full_rows, ensure_ascii=False, separators=(",", ":"))

    core_path.write_text(core_json, encoding="utf-8")
    full_path.write_text(full_json, encoding="utf-8")

    core_gz = len(gzip.compress(core_json.encode("utf-8"), compresslevel=9))
    full_gz = len(gzip.compress(full_json.encode("utf-8"), compresslevel=9))
    unique_en = sum(len(e["en"]) for e in selected)
    with_forms = sum(1 for e in selected if e["forms"])

    print(f"Core 1,000: {len(core_1000)} entries -> {len(core_json)/1024:.1f} KB raw ({core_gz/1024:.1f} KB gzip)")
    print(f"Full Dict : {len(full_rows)} entries ({with_forms} with inflection tables, {unique_en} EN triggers)")
    print(f"            {len(full_json)/1024/1024:.2f} MB raw ({full_gz/1024:.1f} KB gzip)")

    # Print sample check for words from real novels
    by_en = {}
    for rank, e in enumerate(selected, 1):
        for w in e["en"]:
            by_en.setdefault(w, (rank, e))
    print("\nSpot checks:")
    for w in ["just", "only", "very", "different", "little", "book", "sister", "tired", "sitting", "bank", "nothing", "reading", "pictures", "rabbit", "pocket", "watch", "garden", "table", "door", "window", "allow", "carry", "mean", "pull", "next", "last", "ask", "say"]:
        hit = by_en.get(w)
        if hit:
            r, e = hit
            print(f"  {w:12s} -> #{r:<5d} {e['ruStress']} ({e['pos']}) forms={bool(e['forms'])}")
        else:
            print(f"  {w:12s} -> MISS")


if __name__ == "__main__":
    main()
