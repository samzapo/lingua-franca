import type { BookChapter } from '../mobi/types';
import { ACTIVE_DICT, ACTIVE_LANG, ENGLISH_TO_ENTRY, VOCAB_BY_RANK } from './dictionary';
import { CONTRACTION_MAP, normalizeApostrophe, PHRASES_BY_FIRST_TOKEN } from './phrases';
import { ES_CONTRACTION_MAP, ES_PHRASES_BY_FIRST_TOKEN } from './phrases-es';
import { matchCase, transliterateRussian } from './translit';
import type {
  BookVocabStats,
  CustomWeaveEntry,
  EsVerbForms,
  LanguageId,
  NounForms,
  RuVerbForms,
  VerbForms,
  VocabEntry,
  WeaveOptions,
  WeaveToken,
} from './types';

/** Irregular English surface forms mapped to base trigger + grammatical hint. */
type EngForm = 'base' | 'past' | 'pp' | 'pres3' | 'ing' | 'pl' | 'comp';

const IRREGULAR_MAP: Record<string, { base: string; form: EngForm }> = {
  // Verbs
  went: { base: 'go', form: 'past' },
  gone: { base: 'go', form: 'pp' },
  going: { base: 'go', form: 'ing' },
  walking: { base: 'walk', form: 'ing' },
  goes: { base: 'go', form: 'pres3' },
  saw: { base: 'see', form: 'past' },
  seen: { base: 'see', form: 'pp' },
  came: { base: 'come', form: 'past' },
  made: { base: 'make', form: 'past' },
  took: { base: 'take', form: 'past' },
  taken: { base: 'take', form: 'pp' },
  gave: { base: 'give', form: 'past' },
  given: { base: 'give', form: 'pp' },
  found: { base: 'find', form: 'past' },
  thought: { base: 'think', form: 'past' },
  told: { base: 'tell', form: 'past' },
  knew: { base: 'know', form: 'past' },
  known: { base: 'know', form: 'pp' },
  left: { base: 'leave', form: 'past' },
  felt: { base: 'feel', form: 'past' },
  became: { base: 'become', form: 'past' },
  began: { base: 'begin', form: 'past' },
  begun: { base: 'begin', form: 'pp' },
  ran: { base: 'run', form: 'past' },
  running: { base: 'run', form: 'ing' },
  sat: { base: 'sit', form: 'past' },
  sitting: { base: 'sit', form: 'ing' },
  stood: { base: 'stand', form: 'past' },
  got: { base: 'get', form: 'past' },
  gotten: { base: 'get', form: 'pp' },
  getting: { base: 'get', form: 'ing' },
  held: { base: 'hold', form: 'past' },
  kept: { base: 'keep', form: 'past' },
  brought: { base: 'bring', form: 'past' },
  wrote: { base: 'write', form: 'past' },
  written: { base: 'write', form: 'pp' },
  spoke: { base: 'speak', form: 'past' },
  spoken: { base: 'speak', form: 'pp' },
  heard: { base: 'hear', form: 'past' },
  slept: { base: 'sleep', form: 'past' },
  met: { base: 'meet', form: 'past' },
  paid: { base: 'pay', form: 'past' },
  bought: { base: 'buy', form: 'past' },
  sold: { base: 'sell', form: 'past' },
  ate: { base: 'eat', form: 'past' },
  eaten: { base: 'eat', form: 'pp' },
  drank: { base: 'drink', form: 'past' },
  drunk: { base: 'drink', form: 'pp' },
  sang: { base: 'sing', form: 'past' },
  sung: { base: 'sing', form: 'pp' },
  flew: { base: 'fly', form: 'past' },
  flown: { base: 'fly', form: 'pp' },
  drove: { base: 'drive', form: 'past' },
  driven: { base: 'drive', form: 'pp' },
  rode: { base: 'ride', form: 'past' },
  ridden: { base: 'ride', form: 'pp' },
  rose: { base: 'rise', form: 'past' },
  risen: { base: 'rise', form: 'pp' },
  lay: { base: 'lie', form: 'past' },
  lain: { base: 'lie', form: 'pp' },
  fell: { base: 'fall', form: 'past' },
  fallen: { base: 'fall', form: 'pp' },
  threw: { base: 'throw', form: 'past' },
  thrown: { base: 'throw', form: 'pp' },
  broke: { base: 'break', form: 'past' },
  broken: { base: 'break', form: 'pp' },
  chose: { base: 'choose', form: 'past' },
  chosen: { base: 'choose', form: 'pp' },
  lost: { base: 'lose', form: 'past' },
  built: { base: 'build', form: 'past' },
  sent: { base: 'send', form: 'past' },
  spent: { base: 'spend', form: 'past' },
  taught: { base: 'teach', form: 'past' },
  understood: { base: 'understand', form: 'past' },
  forgot: { base: 'forget', form: 'past' },
  forgotten: { base: 'forget', form: 'pp' },
  forgave: { base: 'forgive', form: 'past' },
  forgiven: { base: 'forgive', form: 'pp' },
  grew: { base: 'grow', form: 'past' },
  grown: { base: 'grow', form: 'pp' },
  hid: { base: 'hide', form: 'past' },
  hidden: { base: 'hide', form: 'pp' },
  stole: { base: 'steal', form: 'past' },
  stolen: { base: 'steal', form: 'pp' },
  struck: { base: 'strike', form: 'past' },
  swam: { base: 'swim', form: 'past' },
  swum: { base: 'swim', form: 'pp' },
  woke: { base: 'wake', form: 'past' },
  woken: { base: 'wake', form: 'pp' },
  won: { base: 'win', form: 'past' },
  fought: { base: 'fight', form: 'past' },
  led: { base: 'lead', form: 'past' },
  drew: { base: 'draw', form: 'past' },
  drawn: { base: 'draw', form: 'pp' },
  hung: { base: 'hang', form: 'past' },
  said: { base: 'say', form: 'past' },
  says: { base: 'speak', form: 'pres3' },
  could: { base: 'can', form: 'past' },
  had: { base: 'have', form: 'past' },
  has: { base: 'have', form: 'pres3' },
  having: { base: 'have', form: 'ing' },
  did: { base: 'do', form: 'past' },
  does: { base: 'do', form: 'pres3' },
  doing: { base: 'do', form: 'ing' },
  done: { base: 'do', form: 'pp' },
  was: { base: 'be', form: 'past' },
  were: { base: 'be', form: 'past' },
  is: { base: 'be', form: 'pres3' },
  am: { base: 'be', form: 'base' },
  are: { base: 'be', form: 'base' },
  been: { base: 'be', form: 'pp' },
  // Nouns
  men: { base: 'man', form: 'pl' },
  women: { base: 'woman', form: 'pl' },
  feet: { base: 'foot', form: 'pl' },
  teeth: { base: 'tooth', form: 'pl' },
  mice: { base: 'mouse', form: 'pl' },
  wolves: { base: 'wolf', form: 'pl' },
  lives: { base: 'life', form: 'pl' },
  leaves: { base: 'leaf', form: 'pl' },
  knives: { base: 'knife', form: 'pl' },
  wives: { base: 'wife', form: 'pl' },
  halves: { base: 'half', form: 'pl' },
  people: { base: 'person', form: 'pl' },
  children: { base: 'child', form: 'pl' },
  // Adjectives
  better: { base: 'good', form: 'comp' },
  worse: { base: 'bad', form: 'comp' },
  bigger: { base: 'big', form: 'comp' },
  smaller: { base: 'small', form: 'comp' },
  older: { base: 'old', form: 'comp' },
  younger: { base: 'young', form: 'comp' },
  longer: { base: 'long', form: 'comp' },
  shorter: { base: 'short', form: 'comp' },
  higher: { base: 'high', form: 'comp' },
  faster: { base: 'fast', form: 'comp' },
  stronger: { base: 'strong', form: 'comp' },
  harder: { base: 'hard', form: 'comp' },
  easier: { base: 'easy', form: 'comp' },
  brighter: { base: 'bright', form: 'comp' },
  darker: { base: 'dark', form: 'comp' },
  colder: { base: 'cold', form: 'comp' },
  warmer: { base: 'warm', form: 'comp' },
};

const NO_STEM = new Set([
  'his', 'its', 'this', 'as', 'us', 'was', 'has', 'is', 'yes', 'gas', 'bus', 'plus', 'thus',
  'less', 'mess', 'boss', 'loss', 'toss', 'bless', 'dress', 'press', 'grass', 'glass', 'class',
  'pass', 'mass', 'cross', 'across', 'morning', 'evening', 'nothing', 'something', 'anything',
  'everything', 'thing', 'things', 'king', 'ring', 'sing', 'wing', 'spring', 'string', 'bring',
  'during', 'ceiling', 'feeling', 'meeting', 'wedding', 'beginning', 'being', 'bed', 'red', 'fed',
  'led', 'shed', 'need', 'feed', 'seed', 'speed', 'indeed', 'hundred', 'tired', 'wicked', 'naked',
  'scared', 'united', 'never', 'ever', 'over', 'under', 'after', 'other', 'water', 'matter',
  'letter', 'number', 'member', 'silver', 'father', 'mother', 'sister', 'brother', 'winter',
  'summer', 'flower', 'finger', 'corner', 'dinner', 'supper', 'power', 'tower', 'river', 'paper',
  'another', 'together', 'however', 'whether', 'either', 'neither', 'better', 'order', 'wonder',
  'shoulder', 'monster', 'player', 'baker', 'owner', 'center', 'season', 'reason', 'person',
  'prison', 'lesson', 'garden', 'golden', 'broken', 'open', 'even', 'seven', 'eleven', 'often',
  'listen', 'sudden', 'hidden', 'wooden', 'between', 'green', 'queen', 'screen', 'fifteen',
  'series', 'species', 'means', 'news', 'always', 'sometimes', 'perhaps', 'towards', 'backwards',
  'forwards', 'upwards', 'downwards', 'outside', 'inside', 'beside', 'besides',
]);

const MODALS = new Set([
  'can', 'could', 'will', 'would', 'shall', 'should', 'must', 'might', 'may', 'cannot', 'gotta',
  "can't", "couldn't", "won't", "wouldn't", "shouldn't", "mustn't",
  "i'll", "you'll", "he'll", "she'll", "it'll", "we'll", "they'll", "that'll", "there'll",
]);

const AUX_VERBS = new Set([
  'can', 'could', 'may', 'might', 'must', 'shall', 'should', 'will', 'would',
  'do', 'does', 'did', 'have', 'has', 'had', 'am', 'is', 'are', 'was', 'were', 'let',
]);

const NON_PARTICIPLE_ED = new Set([
  'bed', 'red', 'shed', 'need', 'feed', 'seed', 'speed', 'indeed', 'hundred',
  'naked', 'wicked', 'sacred', 'kindred', 'hatred', 'tired', 'scared', 'crooked',
  'ragged', 'jagged', 'beloved', 'winged', 'horned', 'bearded', 'aged',
]);

const EXTRA_PARTICIPLES = new Set([
  'been', 'blown', 'shown', 'worn', 'torn', 'born', 'sworn', 'shaken', 'beaten', 'bitten',
  'frozen', 'proven', 'put', 'cut', 'hit', 'hurt', 'set', 'shut', 'split', 'spread', 'cast',
  'cost', 'quit', 'burst', 'read', 'run', 'come', 'become', 'fed', 'led', 'held', 'kept',
  'left', 'lost', 'made', 'meant', 'met', 'paid', 'said', 'sent', 'shot', 'slept', 'sold',
  'spent', 'stood', 'struck', 'stuck', 'sung', 'swept', 'swung', 'taught', 'told', 'thought',
  'understood', 'wept', 'won', 'wound', 'wrung', 'begun', 'broken', 'brought', 'built',
  'bought', 'caught', 'chosen', 'dealt', 'done', 'drawn', 'driven', 'drunk', 'eaten',
  'fallen', 'felt', 'fought', 'found', 'flown', 'forgotten', 'forgiven', 'given', 'gone',
  'got', 'gotten', 'grown', 'had', 'heard', 'hidden', 'hung', 'known', 'laid', 'lain',
  'ridden', 'risen', 'seen', 'shone', 'shrunk', 'sat', 'spoken', 'stolen', 'swum', 'taken',
  'thrown', 'woken', 'written',
]);

function looksLikePastParticiple(word: string): boolean {
  if (!word || word.length < 3) return false;
  if (EXTRA_PARTICIPLES.has(word)) return true;
  const irr = IRREGULAR_MAP[word];
  if (irr && (irr.form === 'past' || irr.form === 'pp')) return true;
  if (word.endsWith('ed') && word.length >= 4 && !NON_PARTICIPLE_ED.has(word)) return true;
  return false;
}

const CAUSATIVE_VERBS = new Set([
  'make', 'made', 'let', 'help', 'helped', 'see', 'saw', 'hear', 'heard', 'watch', 'watched',
  'feel', 'felt', 'have', 'had',
]);

const OBJECT_PRONS = new Set(['me', 'him', 'her', 'us', 'them', 'you', 'it']);

const SUBJECT_PRONS = new Set(['i', 'you', 'he', 'she', 'it', 'we', 'they']);

const PLURAL_NOUN_CUES = new Set([
  'people', 'men', 'women', 'children', 'parents', 'guys', 'folks', 'these', 'those', 'both',
  'others', 'ones',
]);

const BE_OR_OPEN_CUES = new Set([
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'wide', 'half', 'still', 'now',
  'stayed', 'remained', 'kept', 'left', 'stood', 'hung', 'swung', 'flew', 'burst', 'forced',
  'pried', 'propped', 'blown', 'kicked', 'pushed', 'pulled', 'torn', 'ripped', 'slammed',
  'thrown', 'broken', 'cracked', 'wedged', 'held', 'not',
]);

const LEFT_DIR_VERBS = new Set([
  'turn', 'turned', 'turning', 'go', 'went', 'going', 'look', 'looked', 'looking',
  'step', 'stepped', 'move', 'moved', 'head', 'headed', 'veer', 'veered', 'shift', 'shifted',
  'drift', 'drifted', 'lean', 'leaned', 'tilt', 'tilted', 'point', 'pointed', 'swing', 'swung',
  'bank', 'banked', 'dodge', 'dodged', 'roll', 'rolled', 'jump', 'jumped', 'run', 'ran',
]);

const LEFT_ADJ_BEFORE = new Set([
  'the', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'a', 'far', 'upper', 'lower',
  'top', 'bottom', 'front', 'back', 'rear',
]);

const LEFT_REMAIN_BEFORE = new Set([
  'minute', 'minutes', 'second', 'seconds', 'hour', 'hours', 'day', 'days', 'week', 'weeks',
  'month', 'months', 'year', 'years', 'time', 'nothing', 'none', 'nobody', 'no', 'anything',
  'something', 'everything', 'little', 'much', 'more', 'enough', 'plenty', 'half', 'one', 'two',
  'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'few', 'several', 'many',
  'people', 'men', 'women', 'money', 'ammo', 'health', 'mana', 'energy', 'air', 'food', 'water',
  'room', 'space', 'life', 'lives', 'was', 'were', 'is', 'are', 'been', 'be', 'still', 'only',
  'barely', 'even', 'not',
]);

const RIGHT_ADV_FOLLOWERS = new Set([
  'now', 'here', 'there', 'back', 'next', 'near', 'up', 'down', 'on', 'in', 'at', 'into', 'onto',
  'over', 'under', 'through', 'behind', 'before', 'after', 'by', 'around', 'away', 'about',
  'off', 'out', 'past', 'across', 'along', 'beside', 'between', 'inside', 'outside', 'above',
  'below', 'against', 'toward', 'towards', 'to', 'from', 'as', 'when', 'where', 'ahead',
]);

const PREPS_BEFORE_THAT = new Set([
  'in', 'on', 'at', 'about', 'for', 'with', 'from', 'by', 'to', 'after', 'before', 'into',
  'of', 'without', 'through', 'over', 'under', 'during', 'near', 'around', 'like', 'beyond',
  'despite', 'beside', 'behind', 'above', 'below', 'against', 'upon', 'until', 'till',
]);

const ONE_PRON_BEFORE = new Set([
  'the', 'that', 'this', 'which', 'another', 'any', 'other', 'only', 'same', 'last', 'next', 'first', 'second',
  'third', 'big', 'small', 'little', 'old', 'new', 'good', 'bad', 'lucky', 'wrong', 'right',
  'real', 'true', 'main', 'whole', 'entire', 'single', 'bigger', 'smaller', 'older', 'newer',
  'better', 'worse', 'pregnant', 'dead', 'living', 'tiny', 'huge', 'giant', 'red', 'blue',
  'black', 'white', 'green', 'dark', 'bright', 'strange', 'weird', 'crazy', 'stupid', 'smart',
]);

const PHRASAL_PARTICLES = new Set(['up', 'off', 'out', 'away']);

const PHRASAL_VERBS_BEFORE = new Set([
  'pick', 'picked', 'call', 'called', 'wake', 'woke', 'back', 'backed', 'shut', 'fuck', 'fucked',
  'mess', 'messed', 'screw', 'screwed', 'blow', 'blew', 'blown', 'set', 'show', 'showed', 'shown',
  'catch', 'caught', 'hurry', 'hurried', 'clean', 'cleaned', 'line', 'lined', 'fill', 'filled',
  'use', 'used', 'eat', 'ate', 'eaten', 'drink', 'drank', 'finish', 'finished', 'wrap', 'wrapped',
  'pack', 'packed', 'lock', 'locked', 'hang', 'hung', 'sign', 'signed', 'pop', 'popped',
  'split', 'tear', 'tore', 'torn', 'rip', 'ripped', 'cut', 'tie', 'tied', 'roll', 'rolled',
  'fold', 'folded', 'pull', 'pulled', 'push', 'pushed', 'reach', 'reached', 'step', 'stepped',
  'climb', 'climbed', 'jump', 'jumped', 'get', 'got', 'gotten', 'go', 'went', 'gone', 'come',
  'came', 'run', 'ran', 'walk', 'walked', 'move', 'moved', 'head', 'headed', 'turn', 'turned',
  'keep', 'kept', 'hold', 'held', 'stay', 'stayed', 'put', 'take', 'took', 'taken', 'bring',
  'brought', 'throw', 'threw', 'thrown', 'fire', 'fired', 'charge', 'charged', 'level', 'leveled',
  'power', 'powered', 'heal', 'healed', 'gear', 'geared', 'load', 'loaded', 'boot', 'booted',
  'start', 'started', 'warm', 'warmed', 'cool', 'cooled', 'dry', 'dried', 'freeze', 'froze',
  'check', 'checked', 'follow', 'followed', 'cover', 'covered', 'hide', 'hid', 'patch', 'patched',
  'fix', 'fixed', 'mix', 'mixed', 'stir', 'stirred', 'shake', 'shook', 'beat', 'beaten',
  'smash', 'smashed', 'crush', 'crushed', 'chew', 'chewed', 'chop', 'chopped', 'slice', 'sliced',
  'dig', 'dug', 'scoop', 'scooped', 'sweep', 'swept', 'wipe', 'wiped', 'soak', 'soaked',
  'suck', 'sucked', 'snap', 'snapped', 'snatch', 'snatched', 'grab', 'grabbed', 'lift', 'lifted',
  'raise', 'raised', 'bounce', 'bounced', 'slide', 'slid', 'slip', 'slipped', 'drop', 'dropped',
  'fall', 'fell', 'fallen', 'kick', 'kicked', 'fight', 'fought', 'brush', 'brushed', 'shrug',
  'shrugged', 'pass', 'passed', 'knock', 'knocked', 'freak', 'freaked', 'figure', 'figured',
  'point', 'pointed', 'bleed', 'bled', 'fade', 'faded', 'burn', 'burned', 'burnt', 'die', 'died',
  'wear', 'wore', 'worn', 'sell', 'sold', 'hand', 'handed', 'give', 'gave', 'given', 'lay',
  'laid', 'spread', 'stretch', 'stretched', 'stick', 'stuck', 'stand', 'stood', 'sit', 'sat',
  'make', 'made', 'sort', 'sorted', 'clear', 'cleared', 'empty', 'emptied', 'yell', 'yelled',
  'shout', 'shouted', 'scream', 'screamed', 'cry', 'cried', 'spit', 'spat', 'look', 'looked',
  'watch', 'watched', 'end', 'ended', 'wind', 'wound', 'pay', 'paid', 'play', 'played',
  'act', 'acted', 'trip', 'tripped', 'jam', 'jammed', 'clog', 'clogged', 'block', 'blocked',
  'plug', 'plugged', 'seal', 'sealed', 'close', 'closed', 'work', 'worked', 'tick', 'ticked',
  'piss', 'pissed', 'drift', 'drifted', 'trail', 'trailed', 'rub', 'rubbed', 'wash', 'washed',
  'scrape', 'scraped', 'peel', 'peeled', 'bite', 'bit', 'shoot', 'shot', 'switch', 'switched',
  'doze', 'dozed', 'nod', 'nodded', 'light', 'lit', 'break', 'broke', 'broken', 'grow', 'grew',
  'grown', 'open', 'opened', 'build', 'built', 'add', 'added', 'count', 'counted', 'speak',
  'spoke', 'listen', 'listened', 'cheer', 'cheered', 'calm', 'calmed', 'curl', 'curled',
  'pile', 'piled', 'stack', 'stacked', 'ease', 'eased', 'send', 'sent',
  'drive', 'drove', 'driven', 'fly', 'flew', 'flown', 'ride', 'rode', 'strip', 'stripped',
  'zone', 'zoned', 'space', 'spaced', 'black', 'blacked', 'toss', 'tossed', 'round', 'rounded',
  'coax', 'coaxed', 'dare', 'dared', 'flush', 'flushed', 'scope', 'scoped', 'scope', 'wait',
]);

const PHRASAL_OBJ_MID = new Set([
  'me', 'him', 'her', 'it', 'us', 'them', 'you', 'all', 'everyone', 'everything', 'this', 'that',
]);

const OVER_NON_OBJECT_FOLLOWERS = new Set([
  'to', 'on', 'in', 'at', 'by', 'with', 'from', 'for', 'into', 'onto', 'up', 'down',
  'here', 'there', 'again', 'and', 'but', 'or', 'so', 'as', 'if', 'when', 'where', 'while',
  'until', 'before', 'after', 'because', 'though', 'although', 'than', 'that',
]);

const AWAY_DISTANCE_BEFORE = new Set([
  'far', 'further', 'farther', 'mile', 'miles', 'foot', 'feet', 'inch', 'inches',
  'yard', 'yards', 'meter', 'meters', 'block', 'blocks', 'step', 'steps',
  'minute', 'minutes', 'hour', 'hours', 'day', 'days', 'year', 'years',
]);

const TOO_PRETTY_ADJ_HINTS = new Set([
  'bad', 'good', 'big', 'small', 'little', 'much', 'many', 'late', 'early', 'close', 'far',
  'cold', 'hot', 'warm', 'cool', 'hard', 'easy', 'long', 'short', 'loud', 'quiet', 'dark',
  'bright', 'high', 'low', 'old', 'young', 'weak', 'strong', 'heavy', 'light', 'fast', 'slow',
  'tired', 'scared', 'busy', 'sure', 'well', 'soon', 'deep', 'wide', 'narrow', 'thick', 'thin',
  'quick', 'weird', 'strange', 'crazy', 'stupid', 'smart', 'funny', 'sad', 'happy', 'angry',
  'mad', 'nice', 'mean', 'rough', 'smooth', 'sharp', 'dull', 'clean', 'dirty', 'wet', 'dry',
  'full', 'empty', 'open', 'closed', 'dead', 'alive', 'safe', 'dangerous', 'serious', 'simple',
  'obvious', 'clear', 'rare', 'common', 'normal', 'real', 'true', 'wrong', 'right', 'sick',
  'sore', 'numb', 'blind', 'deaf', 'fucked', 'screwed', 'messed', 'tough', 'damn', 'goddamn',
  'badly', 'quickly', 'slowly', 'easily', 'hardly', 'nearly', 'almost', 'awesome', 'terrible',
  'horrible', 'awful', 'ugly', 'pretty', 'cute', 'sweet', 'loudly', 'quietly', 'closely',
  'heavily', 'tight', 'loose', 'steep', 'flat', 'soft', 'tall', 'cheap', 'rich', 'poor',
  'harsh', 'grim', 'calm', 'brave', 'fierce', 'wild', 'rude', 'kind', 'plain', 'pure', 'raw',
  'bare', 'pale', 'faint', 'vague', 'neat', 'fat', 'slim', 'huge', 'tiny', 'vast', 'dense',
  'solid',
]);

const HER_OBJECT_FOLLOWERS = new Set([
  'and', 'or', 'but', 'to', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'of', 'about',
  'into', 'onto', 'out', 'up', 'down', 'off', 'away', 'over', 'under', 'through', 'before',
  'after', 'because', 'when', 'while', 'if', 'that', 'who', 'which', 'as', 'than', 'too',
  'again', 'now', 'then', 'here', 'there', 'back', 'anymore', 'yet', 'still', 'either',
  'though', 'although', 'until', 'since', 'once', 'so', 'alone', 'tonight', 'today',
  'tomorrow', 'yesterday', 'please', 'was', 'is', 'had', 'has', 'did', 'does', 'would',
  'could', 'should', 'will', 'can', 'might', 'may', 'must',
]);

const IMPERATIVE_TO_INF_PHRASES: Record<string, string> = {
  'give me': 'дать мне',
  'give us': 'дать нам',
  'give him': 'дать ему́',
  'give her': 'дать ей',
  'give them': 'дать им',
  'tell me': 'сказа́ть мне',
  'show me': 'показа́ть мне',
};

const IS_CONTRACTED_BE = new Set([
  "i'm", "you're", "he's", "she's", "it's", "we're", "they're", "who's", "what's", "that's",
]);

const TO_VERB_PRECEDERS = new Set([
  'how', 'want', 'wanted', 'wants', 'need', 'needed', 'needs', 'try', 'tried', 'trying',
  'going', 'gonna', 'have', 'has', 'had', 'used', 'able', 'ready', 'supposed', 'started',
  'began', 'decided', 'managed', 'pretend', 'pretended', 'learn', 'learned', 'refused',
  'failed', 'hoped', 'expected', 'promised', 'forgot', 'remembered', 'dared', 'allowed',
  'forced', 'told', 'asked', 'wanted', 'helped', 'meant', 'seemed', 'appeared', 'tended',
]);

const QUANTIFIER_OR_PRED_ADJ = new Set([
  'all', 'most', 'many', 'few', 'both', 'some', 'other', 'others', 'several', 'none',
  'each', 'every', 'own', 'such', 'same', 'sure', 'glad', 'sorry', 'afraid', 'happy',
  'ready', 'able', 'likely', 'unlikely', 'hard', 'easy', 'free', 'willing', 'supposed',
]);

const D_CONTRACTION_HAD_PRON: Record<string, string> = {
  "i'd": 'я',
  "you'd": 'вы',
  "he'd": 'он',
  "she'd": 'она́',
  "it'd": 'э́то',
  "we'd": 'мы',
  "they'd": 'они́',
  "that'd": 'э́то',
  "who'd": 'кто',
  "there'd": 'там',
};

function looksLikeEnglishPlural(word: string): boolean {
  if (!word || word.length < 4) return false;
  if (!word.endsWith('s') || word.endsWith('ss') || word.endsWith('us') || word.endsWith('is') || word.endsWith('as')) {
    return false;
  }
  return !NO_STEM.has(word);
}

const POSS_DETERMINERS: Record<string, { m: string; f: string; n: string; pl: string; rank: number; gloss: string }> = {
  my: { m: 'мой', f: 'моя́', n: 'моё', pl: 'мои́', rank: 51, gloss: 'my' },
  your: { m: 'ваш', f: 'ва́ша', n: 'ва́ше', pl: 'ва́ши', rank: 64, gloss: 'your' },
  our: { m: 'наш', f: 'на́ша', n: 'на́ше', pl: 'на́ши', rank: 63, gloss: 'our' },
  own: { m: 'свой', f: 'своя́', n: 'своё', pl: 'свои́', rank: 39, gloss: "one's own" },
  this: { m: 'э́тот', f: 'э́та', n: 'э́то', pl: 'э́ти', rank: 12, gloss: 'this' },
  one: { m: 'оди́н', f: 'одна́', n: 'одно́', pl: 'одни́', rank: 34, gloss: 'one' },
  every: { m: 'ка́ждый', f: 'ка́ждая', n: 'ка́ждое', pl: 'ка́ждые', rank: 112, gloss: 'every' },
  each: { m: 'ка́ждый', f: 'ка́ждая', n: 'ка́ждое', pl: 'ка́ждые', rank: 112, gloss: 'each' },
  no: { m: 'никако́й', f: 'никака́я', n: 'никако́е', pl: 'никаки́е', rank: 57, gloss: 'no' },
};

type CaseKey = 'gen' | 'dat' | 'acc' | 'inst' | 'prep';

const PREP_CASE: Record<string, { ruStress: string; caseKey: CaseKey; label: string; rank: number }> = {
  in: { ruStress: 'в', caseKey: 'prep', label: 'Prepositional', rank: 2 },
  at: { ruStress: 'в', caseKey: 'prep', label: 'Prepositional', rank: 2 },
  on: { ruStress: 'на', caseKey: 'prep', label: 'Prepositional', rank: 5 },
  upon: { ruStress: 'на', caseKey: 'prep', label: 'Prepositional', rank: 5 },
  about: { ruStress: 'о', caseKey: 'prep', label: 'Prepositional', rank: 33 },
  with: { ruStress: 'с', caseKey: 'inst', label: 'Instrumental', rank: 9 },
  under: { ruStress: 'под', caseKey: 'inst', label: 'Instrumental', rank: 67 },
  beneath: { ruStress: 'под', caseKey: 'inst', label: 'Instrumental', rank: 67 },
  over: { ruStress: 'над', caseKey: 'inst', label: 'Instrumental', rank: 128 },
  above: { ruStress: 'над', caseKey: 'inst', label: 'Instrumental', rank: 128 },
  behind: { ruStress: 'за', caseKey: 'inst', label: 'Instrumental', rank: 23 },
  from: { ruStress: 'из', caseKey: 'gen', label: 'Genitive', rank: 21 },
  without: { ruStress: 'без', caseKey: 'gen', label: 'Genitive', rank: 92 },
  for: { ruStress: 'для', caseKey: 'gen', label: 'Genitive', rank: 44 },
  until: { ruStress: 'до', caseKey: 'gen', label: 'Genitive', rank: 52 },
  till: { ruStress: 'до', caseKey: 'gen', label: 'Genitive', rank: 52 },
  near: { ruStress: 'о́коло', caseKey: 'gen', label: 'Genitive', rank: 365 },
  toward: { ruStress: 'к', caseKey: 'dat', label: 'Dative', rank: 18 },
  towards: { ruStress: 'к', caseKey: 'dat', label: 'Dative', rank: 18 },
  through: { ruStress: 'че́рез', caseKey: 'acc', label: 'Accusative', rank: 108 },
  across: { ruStress: 'че́рез', caseKey: 'acc', label: 'Accusative', rank: 108 },
};

const ARTICLES = new Set(['a', 'an', 'the']);
const SAFE_MID_SENTENCE_CAP = new Set(['i']);
const ABBREVIATIONS = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'prof', 'jr', 'sr', 'vs', 'etc', 'vol', 'no', 'ch']);

/** Grammatical subject context carried forward across a clause. */
type SubjectCue = '1sg' | '1pl' | '2pl' | '3sg_m' | '3sg_f' | '3sg_n' | '3pl';

interface ResolvedMatch {
  entry: VocabEntry;
  matchedBase: string;
  inflected: boolean;
  engForm: EngForm;
}

function stripStress(s: string): string {
  return s.replace(/\u0301/g, '');
}

function isRankActive(rank: number, opts: WeaveOptions): boolean {
  if (opts.excludedRanks.has(rank)) return false;
  if (opts.includedRanks.has(rank)) return true;
  return rank <= opts.wordLimit;
}

function makeSyntheticEntry(
  lang: LanguageId,
  targetStress: string,
  gloss: string,
  rank: number,
  en: string,
  pos: VocabEntry['pos'] = 'adv'
): VocabEntry {
  const target = lang === 'ru' ? stripStress(targetStress) : targetStress;
  return {
    rank,
    target,
    targetStress,
    pos,
    gloss,
    en: [en],
    translit: lang === 'ru' ? transliterateRussian(targetStress, true) : '',
    translitPlain: lang === 'ru' ? transliterateRussian(targetStress, false) : '',
  };
}

function resolveWord(lower: string, opts: WeaveOptions): ResolvedMatch | null {
  // Check irregular table first when inflections enabled so e.g. "said" knows form='past'
  if (opts.includeInflections) {
    const irr = IRREGULAR_MAP[lower];
    if (irr) {
      const entry = ENGLISH_TO_ENTRY.get(irr.base);
      if (entry && isRankActive(entry.rank, opts)) {
        return { entry, matchedBase: irr.base, inflected: lower !== irr.base, engForm: irr.form };
      }
    }
  }

  // Exact lookup
  const exact = ENGLISH_TO_ENTRY.get(lower);
  if (exact && isRankActive(exact.rank, opts)) {
    return { entry: exact, matchedBase: lower, inflected: false, engForm: 'base' };
  }

  if (!opts.includeInflections || lower.length < 3 || NO_STEM.has(lower)) {
    return null;
  }

  const attempts: { cand: string; form: EngForm }[] = [];

  if (lower.endsWith('ies') && lower.length > 4) {
    attempts.push({ cand: lower.slice(0, -3) + 'y', form: 'pl' });
  } else if (lower.endsWith('es') && lower.length > 4) {
    attempts.push({ cand: lower.slice(0, -2), form: 'pl' });
    attempts.push({ cand: lower.slice(0, -1), form: 'pl' });
  } else if (lower.endsWith('s') && !lower.endsWith('ss') && lower.length > 3) {
    attempts.push({ cand: lower.slice(0, -1), form: 'pl' });
  }

  if (lower.endsWith('ied') && lower.length > 4) {
    attempts.push({ cand: lower.slice(0, -3) + 'y', form: 'past' });
  } else if (lower.endsWith('ed') && lower.length > 4) {
    const stem = lower.slice(0, -2);
    attempts.push({ cand: stem, form: 'past' });
    attempts.push({ cand: stem + 'e', form: 'past' });
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      attempts.push({ cand: stem.slice(0, -1), form: 'past' });
    }
  }

  if (lower.endsWith('ing') && lower.length > 5) {
    const stem = lower.slice(0, -3);
    attempts.push({ cand: stem, form: 'ing' });
    attempts.push({ cand: stem + 'e', form: 'ing' });
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      attempts.push({ cand: stem.slice(0, -1), form: 'ing' });
    }
  }

  if (lower.endsWith('er') && lower.length > 5) {
    const stem = lower.slice(0, -2);
    attempts.push({ cand: stem, form: 'comp' });
    attempts.push({ cand: stem + 'e', form: 'comp' });
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
      attempts.push({ cand: stem.slice(0, -1), form: 'comp' });
    }
  }

  for (const { cand, form } of attempts) {
    const entry = ENGLISH_TO_ENTRY.get(cand);
    if (!entry || !isRankActive(entry.rank, opts)) continue;
    // Enforce POS compatibility so e.g. "hissing" never stems to pron "his",
    // "dreaming"/"working"/"ended"/"called" never stem to nouns, and "ones" never stems to num "one".
    if (form === 'comp' && entry.pos !== 'adj') continue;
    if ((form === 'ing' || form === 'past') && entry.pos !== 'verb') continue;
    if (form === 'pl' && entry.pos !== 'noun' && entry.pos !== 'verb') continue;
    // If suffix was -s/-es/-ies on a verb, treat as 3rd-person singular present
    const refinedForm: EngForm = form === 'pl' && entry.pos === 'verb' ? 'pres3' : form;
    return { entry, matchedBase: cand, inflected: true, engForm: refinedForm };
  }

  return null;
}

function pickRuVerbForm(
  v: RuVerbForms,
  engForm: EngForm,
  subject: SubjectCue,
  afterToOrModal: boolean
): { form: string; note: string } | null {
  if (afterToOrModal) {
    return null;
  }
  if (engForm === 'past' || engForm === 'pp') {
    if (subject === '3sg_f' && v.pastF) return { form: v.pastF, note: 'Past feminine' };
    if (subject === '3sg_n' && v.pastN) return { form: v.pastN, note: 'Past neuter' };
    if ((subject === '1pl' || subject === '2pl' || subject === '3pl') && v.pastPl) {
      return { form: v.pastPl, note: 'Past plural' };
    }
    if (v.pastM) return { form: v.pastM, note: 'Past masculine' };
  }
  if (engForm === 'pres3') {
    if (v.sg3) return { form: v.sg3, note: 'Present/future 3sg' };
  }
  if (engForm === 'ing') {
    if (subject === '1sg' && v.sg1) return { form: v.sg1, note: '1sg form' };
    if (subject === '1pl' && v.pl1) return { form: v.pl1, note: '1pl form' };
    if (subject === '2pl' && v.pl2) return { form: v.pl2, note: '2pl form' };
    if (subject === '3pl' && v.pl3) return { form: v.pl3, note: '3pl form' };
    if (v.sg3) return { form: v.sg3, note: 'Active form' };
  }
  if (engForm === 'base') {
    if (subject === '1sg' && v.sg1) return { form: v.sg1, note: 'Present/future 1sg' };
    if (subject === '1pl' && v.pl1) return { form: v.pl1, note: 'Present/future 1pl' };
    if (subject === '2pl' && v.pl2) return { form: v.pl2, note: 'Present/future 2pl' };
    if (subject === '3pl' && v.pl3) return { form: v.pl3, note: 'Present/future 3pl' };
    if ((subject === '3sg_m' || subject === '3sg_f' || subject === '3sg_n') && v.sg3) {
      return { form: v.sg3, note: 'Present/future 3sg' };
    }
  }
  return null;
}

function pickEsVerbForm(
  v: EsVerbForms,
  engForm: EngForm,
  subject: SubjectCue,
  afterToOrModal: boolean
): { form: string; note: string } | null {
  if (afterToOrModal) {
    return null;
  }
  if (engForm === 'past' || engForm === 'pp') {
    if (subject === '1sg' && v.pretSg1) return { form: v.pretSg1, note: 'Preterite 1sg' };
    if ((subject === '1pl' || subject === '2pl') && v.pretPl1) return { form: v.pretPl1, note: 'Preterite 1pl/2pl' };
    if (subject === '3pl' && v.pretPl3) return { form: v.pretPl3, note: 'Preterite 3pl' };
    if (v.pretSg3) return { form: v.pretSg3, note: 'Preterite 3sg' };
  }
  if (engForm === 'pres3') {
    if (v.presSg3) return { form: v.presSg3, note: 'Present 3sg' };
  }
  if (engForm === 'ing') {
    if (v.gerund) return { form: v.gerund, note: 'Gerund' };
  }
  if (engForm === 'base') {
    if (subject === '1sg' && v.presSg1) return { form: v.presSg1, note: 'Present 1sg' };
    if (subject === '1pl' && v.presPl1) return { form: v.presPl1, note: 'Present 1pl' };
    if (subject === '3pl' && v.presPl3) return { form: v.presPl3, note: 'Present 3pl' };
    if (subject === '2pl' && v.presSg2) return { form: v.presSg2, note: 'Present 2sg' };
    if ((subject === '3sg_m' || subject === '3sg_f' || subject === '3sg_n') && v.presSg3) {
      return { form: v.presSg3, note: 'Present 3sg' };
    }
  }
  return null;
}

function pickVerbForm(
  v: VerbForms,
  engForm: EngForm,
  subject: SubjectCue,
  afterToOrModal: boolean
): { form: string; note: string } | null {
  if (v.kind === 'es') return pickEsVerbForm(v, engForm, subject, afterToOrModal);
  return pickRuVerbForm(v, engForm, subject, afterToOrModal);
}

function pickNounCase(noun: NounForms, caseKey: CaseKey, plural: boolean): string {
  if (plural) {
    if (caseKey === 'gen') return noun.plGen || noun.plNom;
    if (caseKey === 'dat') return noun.plDat || noun.plNom;
    if (caseKey === 'inst') return noun.plInst || noun.plNom;
    if (caseKey === 'prep') return noun.plPrep || noun.plNom;
    return noun.plNom;
  }
  if (caseKey === 'gen') return noun.sgGen || '';
  if (caseKey === 'dat') return noun.sgDat || '';
  if (caseKey === 'acc') return noun.sgAcc || '';
  if (caseKey === 'inst') return noun.sgInst || '';
  if (caseKey === 'prep') return noun.sgPrep || '';
  return '';
}

function agreeAdjGender(lang: LanguageId, entry: VocabEntry, gender: NounForms['gender'], isPlural: boolean): string {
  const a = entry.adj;
  if (!a) return entry.targetStress;
  if (lang === 'es') {
    if (isPlural && gender === 'f' && a.fPl) return a.fPl;
    if (isPlural && a.plNom) return a.plNom;
    if (gender === 'f' && a.fNom) return a.fNom;
    return entry.targetStress;
  }
  if (isPlural && a.plNom) return a.plNom;
  if (gender === 'f' && a.fNom) return a.fNom;
  if (gender === 'n' && a.nNom) return a.nNom;
  return entry.targetStress;
}

const ES_PREP_MAP: Record<string, { target: string; rank: number; contractWithEl?: string }> = {
  in: { target: 'en', rank: 2 },
  at: { target: 'en', rank: 2 },
  on: { target: 'en', rank: 5 },
  upon: { target: 'sobre', rank: 5 },
  about: { target: 'sobre', rank: 33 },
  with: { target: 'con', rank: 9 },
  without: { target: 'sin', rank: 92 },
  for: { target: 'para', rank: 44 },
  from: { target: 'de', rank: 21, contractWithEl: 'del' },
  of: { target: 'de', rank: 10, contractWithEl: 'del' },
  to: { target: 'a', rank: 12, contractWithEl: 'al' },
  toward: { target: 'hacia', rank: 18 },
  towards: { target: 'hacia', rank: 18 },
  under: { target: 'bajo', rank: 67 },
  beneath: { target: 'bajo', rank: 67 },
  over: { target: 'sobre', rank: 128 },
  above: { target: 'sobre', rank: 128 },
  behind: { target: 'detrás de', rank: 23, contractWithEl: 'detrás del' },
  until: { target: 'hasta', rank: 52 },
  till: { target: 'hasta', rank: 52 },
  through: { target: 'a través de', rank: 108, contractWithEl: 'a través del' },
  across: { target: 'a través de', rank: 108, contractWithEl: 'a través del' },
};

const ES_POSS_DETERMINERS: Record<string, { sg: string; pl: string; m?: string; f?: string; mPl?: string; fPl?: string; rank: number }> = {
  my: { sg: 'mi', pl: 'mis', rank: 15 },
  your: { sg: 'tu', pl: 'tus', rank: 18 },
  his: { sg: 'su', pl: 'sus', rank: 20 },
  her: { sg: 'su', pl: 'sus', rank: 20 },
  its: { sg: 'su', pl: 'sus', rank: 22 },
  their: { sg: 'su', pl: 'sus', rank: 24 },
  our: { sg: 'nuestro', f: 'nuestra', pl: 'nuestros', mPl: 'nuestros', fPl: 'nuestras', rank: 45 },
  this: { sg: 'este', f: 'esta', pl: 'estos', mPl: 'estos', fPl: 'estas', rank: 12 },
  that: { sg: 'ese', f: 'esa', pl: 'esos', mPl: 'esos', fPl: 'esas', rank: 14 },
  the: { sg: 'el', f: 'la', pl: 'los', mPl: 'los', fPl: 'las', rank: 6 },
  a: { sg: 'un', f: 'una', pl: 'unos', mPl: 'unos', fPl: 'unas', rank: 8 },
  an: { sg: 'un', f: 'una', pl: 'unos', mPl: 'unos', fPl: 'unas', rank: 8 },
};

function getEsTimeOfDay(hour: number, period: 'am' | 'pm'): { target: string; gloss: string; note: string } {
  const h = hour % 12;
  if (period === 'am') {
    if (h >= 0 && h <= 4) {
      return { target: 'de la madrugada', gloss: 'at night (AM)', note: 'Time of day' };
    }
    return { target: 'de la mañana', gloss: 'in the morning (AM)', note: 'Time of day' };
  }
  if (h >= 0 && h <= 6) {
    return { target: 'de la tarde', gloss: 'in the afternoon (PM)', note: 'Time of day' };
  }
  return { target: 'de la noche', gloss: 'in the evening/night (PM)', note: 'Time of day' };
}

interface IndexedCustomEntry {
  entry: CustomWeaveEntry;
  tokens: string[];
  normEn: string;
}

const customIndexCache = new WeakMap<readonly CustomWeaveEntry[], Map<string, IndexedCustomEntry[]>>();

function getCustomIndex(list: readonly CustomWeaveEntry[] | undefined): Map<string, IndexedCustomEntry[]> | null {
  if (!list || list.length === 0) return null;
  const cached = customIndexCache.get(list);
  if (cached) return cached;
  const map = new Map<string, IndexedCustomEntry[]>();
  for (const entry of list) {
    const normEn = normalizeApostrophe(entry.en.trim()).replace(/\s+/g, ' ');
    if (!normEn) continue;
    const tokens = normEn.split(' ');
    const first = tokens[0];
    let bucket = map.get(first);
    if (!bucket) {
      bucket = [];
      map.set(first, bucket);
    }
    bucket.push({ entry, tokens, normEn });
  }
  for (const bucket of map.values()) {
    bucket.sort((a, b) => b.tokens.length - a.tokens.length);
  }
  customIndexCache.set(list, map);
  return map;
}

function buildTargetToken(
  lang: LanguageId,
  original: string,
  matchedBase: string,
  entry: VocabEntry,
  targetStressOverride: string | null,
  opts: {
    inflected: boolean;
    isPhrase?: boolean;
    isCustom?: boolean;
    grammarNote?: string;
    atSentenceStart: boolean;
  }
): Extract<WeaveToken, { kind: 'target' }> {
  const targetStressRaw = targetStressOverride || entry.targetStress;
  const targetRaw = lang === 'ru' ? stripStress(targetStressRaw) : targetStressRaw;
  const trStressRaw =
    lang === 'ru'
      ? targetStressOverride
        ? transliterateRussian(targetStressRaw, true)
        : entry.translit
      : '';
  const trPlainRaw =
    lang === 'ru'
      ? targetStressOverride
        ? transliterateRussian(targetStressRaw, false)
        : entry.translitPlain
      : '';

  const lowerFirst = original.toLowerCase();
  const isSingleI =
    lowerFirst === 'i' ||
    lowerFirst.startsWith("i'") ||
    lowerFirst.startsWith('i’') ||
    lowerFirst.startsWith('i ');
  const caseSource = isSingleI && !opts.atSentenceStart ? 'i' : original;

  return {
    kind: 'target',
    original,
    matchedBase,
    inflected: opts.inflected,
    isPhrase: opts.isPhrase,
    isCustom: opts.isCustom,
    grammarNote: opts.grammarNote,
    entry,
    targetDisplay: matchCase(caseSource, targetRaw),
    targetStressDisplay: matchCase(caseSource, targetStressRaw),
    translitDisplay: trStressRaw ? matchCase(caseSource, trStressRaw) : '',
    translitPlainDisplay: trPlainRaw ? matchCase(caseSource, trPlainRaw) : '',
  };
}

interface RawChunk {
  kind: 'word' | 'sep';
  value: string;
  start: number;
  end: number;
}

// Preserve words including contractions (don't, I've, Alice's) as single chunks
const CHUNK_RE = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;

function tokenizeChunks(text: string): RawChunk[] {
  const chunks: RawChunk[] = [];
  let cursor = 0;
  CHUNK_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CHUNK_RE.exec(text)) !== null) {
    if (m.index > cursor) {
      chunks.push({ kind: 'sep', value: text.slice(cursor, m.index), start: cursor, end: m.index });
    }
    chunks.push({ kind: 'word', value: m[0], start: m.index, end: m.index + m[0].length });
    cursor = m.index + m[0].length;
  }
  if (cursor < text.length) {
    chunks.push({ kind: 'sep', value: text.slice(cursor), start: cursor, end: text.length });
  }
  return chunks;
}

function isSentenceStart(text: string, index: number): boolean {
  let j = index - 1;
  while (j >= 0) {
    const ch = text[j];
    if (
      ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' ||
      ch === '"' || ch === '“' || ch === "'" || ch === '‘' ||
      ch === '(' || ch === '[' || ch === '—' || ch === '–'
    ) {
      j--;
      continue;
    }
    if (ch === '.') {
      let k = j - 1;
      while (k >= 0 && /[A-Za-z]/.test(text[k])) k--;
      const prevWord = text.slice(k + 1, j).toLowerCase();
      if (ABBREVIATIONS.has(prevWord) || prevWord.length === 1) return false;
      return true;
    }
    return ch === '!' || ch === '?' || ch === ':' || ch === '…';
  }
  return true;
}

function detectSubjectCue(lower: string, prevCue: SubjectCue, isProperCap: boolean): SubjectCue {
  if (lower === 'i' || lower.startsWith("i'")) return '1sg';
  if (lower === 'you' || lower.startsWith("you'")) return '2pl';
  if (lower === 'we' || lower.startsWith("we'")) return '1pl';
  if (lower === 'they' || lower.startsWith("they'")) return '3pl';
  if (lower === 'she' || lower === 'her' || lower.startsWith("she'")) return '3sg_f';
  if (lower === 'he' || lower === 'him' || lower.startsWith("he'")) return '3sg_m';
  if (
    lower === 'it' ||
    lower.startsWith("it'") ||
    lower === 'that' ||
    lower === 'this' ||
    lower === 'what' ||
    lower === 'something' ||
    lower === 'nothing' ||
    lower === 'everything' ||
    lower === 'anything'
  ) {
    return '3sg_n';
  }
  if (PLURAL_NOUN_CUES.has(lower)) return '3pl';
  if (isProperCap) return '3sg_m';
  return prevCue;
}

function isOnlySpaces(sep: string): boolean {
  return sep.length > 0 && /^[ \t]+$/.test(sep);
}

const PRON_BE_PHRASES = new Set([
  'i am', 'i was', 'he is', 'he was', 'she is', 'she was',
  'it is', 'it was', 'we are', 'we were', 'they are', 'they were',
  'you are', 'you were',
]);

const PRON_HAVE_PHRASES = new Set([
  'i have', 'i had', 'he has', 'he had', 'she has', 'she had',
  'we have', 'we had', 'they have', 'they had', 'you have', 'you had',
]);

const MID_ADVERBS = new Set([
  'just', 'still', 'already', 'only', 'also', 'always', 'never', 'ever', 'both', 'not',
  'really', 'even', 'simply', 'probably', 'actually', 'almost', 'long', 'indeed',
  'barely', 'hardly', 'finally', 'recently', 'previously',
]);

const AM_PM_RE = /(?:^|[\s(—–])(\d{1,2})(?::(\d{2}))?\s*$/;

function getRussianTimeOfDay(hour: number, period: 'am' | 'pm'): { ruStress: string; gloss: string; note: string } {
  const h = hour % 12;
  if (period === 'am') {
    if (h >= 0 && h <= 3) {
      return { ruStress: 'но́чи', gloss: 'at night (AM)', note: 'Time of day (genitive)' };
    }
    return { ruStress: 'утра́', gloss: 'in the morning (AM)', note: 'Time of day (genitive)' };
  }
  if (h >= 0 && h <= 4) {
    return { ruStress: 'дня', gloss: 'in the afternoon (PM)', note: 'Time of day (genitive)' };
  }
  return { ruStress: 'ве́чера', gloss: 'in the evening (PM)', note: 'Time of day (genitive)' };
}

/**
 * Weave English text into Russian using:
 * 1) Multi-word phrases & idioms (longest match first)
 * 2) English contractions
 * 3) Dynamic Russian phrase agreement (prep+case, poss/adj+noun, be+V-ing, have+just+V-ed, to+V)
 * 4) Full OpenRussian verb conjugations, noun plurals, and adjective comparatives
 */
const ROMAN_NUMERAL_RE = /^(?=[IVXLC]{2,}$)L?X{0,3}(IX|IV|V?I{0,3})$/;
const ROMAN_I_CUE_BEFORE_RE =
  /\b(?:chapter|ch|part|pt|book|bk|act|scene|section|sec|volume|vol|no|num|figure|fig|table|appendix|article|canto|stanza|war|type|mark|mk|grade|class|level|tier|phase|stage|episode|ep|king|queen|prince|pope|henry|george|james|charles|edward|elizabeth|louis|john|paul|richard|william|alexander|nicholas|peter|ivan|catherine|philip|frederick|napoleon|caesar|pius|leo|gregory|benedict)\.?\s+$/i;
const ROMAN_I_AFTER_RE = /^\s*(?:[.—–:\-]|$)/;

function isStandaloneRomanNumeral(origWord: string, text: string, start: number, end: number): boolean {
  if (ROMAN_NUMERAL_RE.test(origWord)) return true;
  if (origWord !== 'I' && origWord !== 'V' && origWord !== 'X') return false;
  const before = text.slice(Math.max(0, start - 20), start);
  if (ROMAN_I_CUE_BEFORE_RE.test(before)) return true;
  // Bare heading / outline marker like "I", "I.", "I — Title"
  if (start === 0) {
    const after = text.slice(end, end + 6);
    if (ROMAN_I_AFTER_RE.test(after) && !/^\s*[.!]\s*$/.test(text.slice(end)) || text.trim() === origWord) {
      if (text.trim() === origWord || /^\s*[—–:\-]/.test(after) || /^\s*\.(?:\s+[A-Z]|\s*$)/.test(after)) {
        return true;
      }
    }
  }
  return false;
}

export function weaveText(
  text: string,
  opts: WeaveOptions,
  startsSentence = true
): WeaveToken[] {
  const lang: LanguageId | null = opts.lang ?? ACTIVE_LANG;
  if (!lang || (opts.wordLimit <= 0 && (!opts.customEntries || opts.customEntries.length === 0))) {
    return [{ kind: 'text', value: text }];
  }

  const phrasesByFirst = lang === 'es' ? ES_PHRASES_BY_FIRST_TOKEN : PHRASES_BY_FIRST_TOKEN;
  const contractionMap = lang === 'es' ? ES_CONTRACTION_MAP : CONTRACTION_MAP;

  const chunks = tokenizeChunks(text);
  const tokens: WeaveToken[] = [];
  const customIdx = getCustomIndex(opts.customEntries);

  let subject: SubjectCue = '3sg_m';
  let prevLower = '';
  let prev2Lower = '';
  const prevState: { pos: VocabEntry['pos'] | '' } = { pos: '' };
  let pastAuxCue = false;
  let toInfCue = false;
  let forceSentenceStart = false;

  const advancePrev = (newLower: string, newPos: VocabEntry['pos'] | '' = '') => {
    prev2Lower = prevLower;
    prevLower = newLower;
    prevState.pos = newPos;
  };

  const maybeApplyForcedCap = (tok: WeaveToken): WeaveToken => {
    if (!forceSentenceStart) return tok;
    forceSentenceStart = false;
    if (tok.kind === 'target') {
      const capFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
      tok.targetDisplay = capFirst(tok.targetDisplay);
      tok.targetStressDisplay = capFirst(tok.targetStressDisplay);
      if (tok.translitDisplay) tok.translitDisplay = capFirst(tok.translitDisplay);
      if (tok.translitPlainDisplay) tok.translitPlainDisplay = capFirst(tok.translitPlainDisplay);
    } else if (tok.value) {
      tok.value = tok.value[0].toUpperCase() + tok.value.slice(1);
    }
    return tok;
  };

  const isProperNounAt = (chunk: RawChunk): boolean => {
    if (!opts.skipProperNouns) return false;
    const w = chunk.value;
    if (w.includes("'") || w.includes('’')) return false;
    const lower = w.toLowerCase();
    if (SAFE_MID_SENTENCE_CAP.has(lower)) return false;
    const isCap = w[0] !== w[0].toLowerCase() && w[0] === w[0].toUpperCase();
    const isAllCaps = w.length > 1 && w === w.toUpperCase();
    if (!isCap || isAllCaps) return false;
    const atStart = chunk.start === 0 ? startsSentence : isSentenceStart(text, chunk.start);
    return !atStart;
  };

  // Helper to collect up to `maxWords` consecutive word indices separated strictly by spaces
  const collectPhraseIndices = (idx: number, maxWords: number): number[] => {
    const indices = [idx];
    let cur = idx;
    while (indices.length < maxWords && cur + 2 < chunks.length) {
      const sep = chunks[cur + 1];
      const nxt = chunks[cur + 2];
      if (sep.kind !== 'sep' || !isOnlySpaces(sep.value) || nxt.kind !== 'word') break;
      indices.push(cur + 2);
      cur += 2;
    }
    return indices;
  };

  // Helper: check if `idx` is followed (optionally via `, adv,` parenthetical or mid-adverb) by a past participle
  const hasFollowingParticiple = (wordIdx: number): boolean => {
    // Case 1: space-separated next word or mid-adverb + participle
    const win = collectPhraseIndices(wordIdx, 3);
    if (win.length >= 2) {
      const w1 = normalizeApostrophe(chunks[win[1]].value);
      if (w1 === 'been' || looksLikePastParticiple(w1)) {
        // Avoid misidentifying "had red hair" or "had tired eyes" as pluperfect:
        // if w1 is not 'been' and not an irregular verb participle, ensure it doesn't resolve to a noun/adj
        if (w1 !== 'been' && !EXTRA_PARTICIPLES.has(w1) && !IRREGULAR_MAP[w1]) {
          const r1 = resolveWord(w1, opts);
          if (r1 && (r1.entry.pos === 'noun' || r1.entry.pos === 'adj')) return false;
        }
        return true;
      }
      if (win.length >= 3 && MID_ADVERBS.has(w1)) {
        const w2 = normalizeApostrophe(chunks[win[2]].value);
        if (w2 === 'been' || looksLikePastParticiple(w2)) return true;
      }
    }
    // Case 2: parenthetical ", indeed, killed" (wordIdx + ", " + adv + ", " + participle)
    if (
      wordIdx + 4 < chunks.length &&
      chunks[wordIdx + 1].kind === 'sep' &&
      /^,\s+$/.test(chunks[wordIdx + 1].value) &&
      chunks[wordIdx + 2].kind === 'word' &&
      chunks[wordIdx + 3].kind === 'sep' &&
      /^,\s+$/.test(chunks[wordIdx + 3].value) &&
      chunks[wordIdx + 4].kind === 'word'
    ) {
      const afterParen = normalizeApostrophe(chunks[wordIdx + 4].value);
      if (afterParen === 'been' || looksLikePastParticiple(afterParen)) return true;
    }
    return false;
  };

  let i = 0;
  while (i < chunks.length) {
    const chunk = chunks[i];
    if (chunk.kind === 'sep') {
      if (/[.!?]/.test(chunk.value)) {
        subject = '3sg_m';
        prevLower = '';
        prev2Lower = '';
        prevState.pos = '';
        pastAuxCue = false;
        toInfCue = false;
        forceSentenceStart = false;
      }
      tokens.push({ kind: 'text', value: chunk.value });
      i++;
      continue;
    }

    const origWord = chunk.value;
    const lower = normalizeApostrophe(origWord);
    const atStart = forceSentenceStart || (chunk.start === 0 ? startsSentence : isSentenceStart(text, chunk.start));
    const proper = forceSentenceStart ? false : isProperNounAt(chunk);
    const prevSep = i > 0 && chunks[i - 1].kind === 'sep' ? chunks[i - 1].value : '';
    const nextSep = i + 1 < chunks.length && chunks[i + 1].kind === 'sep' ? chunks[i + 1].value : '';
    const isPrepBefore =
      prevLower in PREP_CASE ||
      prevLower === 'of' ||
      prevLower === 'by' ||
      prevLower === 'to' ||
      prevLower === 'from' ||
      prevLower === 'with' ||
      prevLower === 'in' ||
      prevLower === 'on' ||
      prevLower === 'at';

    // ------------------------------------------------------------------
    // -1. User-added custom dictionary entries (highest priority: always
    //     active regardless of slider % or proper-noun heuristics)
    // ------------------------------------------------------------------
    if (customIdx) {
      const cBucket = customIdx.get(lower);
      if (cBucket) {
        const win = collectPhraseIndices(i, 8);
        const winLowers = win.map((ci) => normalizeApostrophe(chunks[ci].value));
        let hit: IndexedCustomEntry | null = null;
        for (const ce of cBucket) {
          if (ce.tokens.length > win.length) continue;
          let ok = true;
          for (let k = 0; k < ce.tokens.length; k++) {
            if (winLowers[k] !== ce.tokens[k]) {
              ok = false;
              break;
            }
          }
          if (ok) {
            hit = ce;
            break;
          }
        }
        if (hit) {
          const endIdx = win[hit.tokens.length - 1];
          const origSpan = text.slice(chunk.start, chunks[endIdx].end);
          if (hit.entry.blacklisted) {
            tokens.push(maybeApplyForcedCap({ kind: 'text', value: origSpan }));
            subject = detectSubjectCue(lower, subject, false);
            advancePrev(winLowers[hit.tokens.length - 1], '');
            i = endIdx + 1;
            continue;
          }
          const syn = makeSyntheticEntry(
            lang,
            hit.entry.targetStress,
            hit.entry.gloss || hit.entry.en,
            0,
            hit.normEn,
            'adv'
          );
          tokens.push(
            maybeApplyForcedCap(
              buildTargetToken(lang, origSpan, hit.normEn, syn, hit.entry.targetStress, {
                inflected: true,
                isPhrase: hit.tokens.length > 1,
                isCustom: true,
                grammarNote: 'Custom entry',
                atSentenceStart: atStart,
              })
            )
          );
          subject = detectSubjectCue(lower, subject, false);
          advancePrev(winLowers[hit.tokens.length - 1], 'adv');
          i = endIdx + 1;
          continue;
        }
      }
    }

    // ------------------------------------------------------------------
    // 0. Clock time AM / PM & hyphen-sandwiched function words
    // ------------------------------------------------------------------
    if (
      lang === 'ru' &&
      ((prevSep.endsWith('-') && nextSep.startsWith('-')) ||
        ((lower === 'is' || lower === 'am' || lower === 'are' || lower === 'be') &&
          (prevSep.endsWith('-') || nextSep.startsWith('-'))))
    ) {
      tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
      advancePrev(lower, '');
      i++;
      continue;
    }

    if (lower === 'am' || lower === 'pm') {
      const before = text.slice(Math.max(0, chunk.start - 12), chunk.start);
      const timeMatch = before.match(AM_PM_RE);
      if (timeMatch && opts.usePhrases) {
        const hour = Number(timeMatch[1]);
        if (hour >= 0 && hour <= 23 && isRankActive(80, opts)) {
          const tod =
            lang === 'es'
              ? getEsTimeOfDay(hour, lower)
              : (() => {
                  const r = getRussianTimeOfDay(hour, lower);
                  return { target: r.ruStress, gloss: r.gloss, note: r.note };
                })();
          const syn = makeSyntheticEntry(lang, tod.target, tod.gloss, 80, lower, 'noun');
          tokens.push(
            buildTargetToken(lang, origWord, lower, syn, tod.target, {
              inflected: true,
              isPhrase: true,
              grammarNote: tod.note,
              atSentenceStart: false,
            })
          );
          const last = tokens[tokens.length - 1];
          if (last.kind === 'target') {
            last.targetDisplay = lang === 'ru' ? tod.target.replace(/\u0301/g, '') : tod.target;
            last.targetStressDisplay = tod.target;
            last.translitDisplay = lang === 'ru' ? transliterateRussian(tod.target, true) : '';
            last.translitPlainDisplay = lang === 'ru' ? transliterateRussian(tod.target, false) : '';
          }
          advancePrev(lower, 'noun');
          i++;
          continue;
        }
      }
      if (timeMatch || (origWord === 'AM' && prevLower !== 'i') || origWord === 'PM') {
        tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
        advancePrev(lower, '');
        i++;
        continue;
      }
    }
    if (origWord === 'US' || isStandaloneRomanNumeral(origWord, text, chunk.start, chunk.end)) {
      tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
      advancePrev(lower, '');
      i++;
      continue;
    }

    // Translate "at" before a clock time
    if (opts.usePhrases && lower === 'at' && isRankActive(2, opts)) {
      const nxtChunk = i + 2 < chunks.length ? chunks[i + 2] : null;
      const sep = i + 1 < chunks.length ? chunks[i + 1] : null;
      const afterText = sep?.kind === 'sep' ? text.slice(chunk.end, Math.min(text.length, chunk.end + 8)) : '';
      if (/^\s+\d{1,2}:\d{2}/.test(afterText) && (!nxtChunk || nxtChunk.kind !== 'word' || /^[aApP][mM]$/.test(nxtChunk.value))) {
        const prepTime = lang === 'es' ? 'a las' : 'в';
        const syn = makeSyntheticEntry(lang, prepTime, 'at (time)', 2, 'at', 'prep');
        tokens.push(
          maybeApplyForcedCap(
            buildTargetToken(lang, origWord, 'at', syn, prepTime, {
              inflected: true,
              isPhrase: true,
              grammarNote: 'Clock time preposition',
              atSentenceStart: atStart,
            })
          )
        );
        advancePrev(lower, 'prep');
        i++;
        continue;
      }
    }

    // ------------------------------------------------------------------
    // 1. Fixed multi-word phrase lookup (up to 6 words, longest match)
    // ------------------------------------------------------------------
    if (opts.usePhrases && !proper) {
      const bucket = phrasesByFirst.get(lower);
      if (bucket) {
        const win = collectPhraseIndices(i, 6);
        const winLowers = win.map((ci) => normalizeApostrophe(chunks[ci].value));
        let matchedPhrase = null;
        for (const phrase of bucket) {
          if (phrase.tokens.length > win.length) continue;
          if (!isRankActive(phrase.rank, opts)) continue;
          let ok = true;
          for (let k = 0; k < phrase.tokens.length; k++) {
            if (winLowers[k] !== phrase.tokens[k]) {
              ok = false;
              break;
            }
          }
          if (ok) {
            if (PRON_BE_PHRASES.has(phrase.en) && win.length > phrase.tokens.length) {
              const after1 = winLowers[phrase.tokens.length];
              const after2 = win.length > phrase.tokens.length + 1 ? winLowers[phrase.tokens.length + 1] : '';
              const nextIsProgressive =
                after1 === 'being' ||
                (after1.endsWith('ing') && after1.length > 4) ||
                (MID_ADVERBS.has(after1) && after2.endsWith('ing') && after2.length > 4);
              const nextIsPastGone =
                lang === 'ru' &&
                (phrase.en.endsWith('was') || phrase.en.endsWith('were')) &&
                (after1 === 'gone' || (MID_ADVERBS.has(after1) && after2 === 'gone'));
              if (nextIsProgressive || nextIsPastGone) continue;
            }
            if (lang === 'ru' && PRON_HAVE_PHRASES.has(phrase.en)) {
              const endWordIdx = win[phrase.tokens.length - 1];
              const after1 = win.length > phrase.tokens.length ? winLowers[phrase.tokens.length] : '';
              if (after1 === 'to' || hasFollowingParticiple(endWordIdx)) {
                continue;
              }
            }
            // Russian: don't match "for her" / "with her" / etc. as object pronoun when "her" is possessive ("for her face")
            if (lang === 'ru' && phrase.en.endsWith(' her') && win.length > phrase.tokens.length) {
              const after1 = winLowers[phrase.tokens.length];
              if (!HER_OBJECT_FOLLOWERS.has(after1)) {
                continue;
              }
            }
            matchedPhrase = phrase;
            break;
          }
        }
        if (matchedPhrase) {
          const endIdx = win[matchedPhrase.tokens.length - 1];
          const origSpan = text.slice(chunk.start, chunks[endIdx].end);
          let phraseTargetStress = matchedPhrase.targetStress;
          if (
            lang === 'ru' &&
            matchedPhrase.en in IMPERATIVE_TO_INF_PHRASES &&
            (toInfCue || prevLower === 'to' || MODALS.has(prevLower))
          ) {
            phraseTargetStress = IMPERATIVE_TO_INF_PHRASES[matchedPhrase.en];
          }
          const syn = makeSyntheticEntry(
            lang,
            phraseTargetStress,
            matchedPhrase.gloss,
            matchedPhrase.rank,
            matchedPhrase.en,
            'adv'
          );
          tokens.push(
            maybeApplyForcedCap(
              buildTargetToken(lang, origSpan, matchedPhrase.en, syn, phraseTargetStress, {
                inflected: true,
                isPhrase: true,
                grammarNote: matchedPhrase.grammarNote || 'Phrase',
                atSentenceStart: atStart,
              })
            )
          );
          const lastTok = winLowers[matchedPhrase.tokens.length - 1];
          if (
            matchedPhrase.en === 'most of them' ||
            matchedPhrase.en === 'some of them' ||
            matchedPhrase.en === 'all of them' ||
            matchedPhrase.en === 'both of them' ||
            matchedPhrase.en === 'many of them' ||
            matchedPhrase.en === 'few of them' ||
            matchedPhrase.en === 'a lot of them' ||
            matchedPhrase.en === 'a bunch of them'
          ) {
            subject = '3pl';
          } else if (
            matchedPhrase.en === 'all of us' ||
            matchedPhrase.en === 'most of us' ||
            matchedPhrase.en === 'some of us' ||
            matchedPhrase.en === 'both of us'
          ) {
            subject = '1pl';
          } else {
            subject = detectSubjectCue(lower, subject, false);
          }
          if (
            lastTok === "didn't" ||
            matchedPhrase.en === 'did not' ||
            matchedPhrase.en.endsWith("didn't even")
          ) {
            pastAuxCue = true;
          } else {
            pastAuxCue = false;
          }
          toInfCue = false;
          advancePrev(lastTok, 'adv');
          i = endIdx + 1;
          continue;
        }
      }
    }

    // ------------------------------------------------------------------
    // 2. Dynamic "to + VERB" -> target infinitive (folds redundant "to")
    // ------------------------------------------------------------------
    if (opts.usePhrases && opts.includeInflections && lower === 'to') {
      const win = collectPhraseIndices(i, 2);
      if (win.length === 2 && !isProperNounAt(chunks[win[1]])) {
        const nxtLower = normalizeApostrophe(chunks[win[1]].value);
        const nxtMatch = resolveWord(nxtLower, opts);
        if (nxtMatch && nxtMatch.entry.pos === 'verb' && nxtMatch.engForm === 'base') {
          const origSpan = text.slice(chunk.start, chunks[win[1]].end);
          tokens.push(
            maybeApplyForcedCap(
              buildTargetToken(lang, origSpan, `to ${nxtMatch.matchedBase}`, nxtMatch.entry, nxtMatch.entry.targetStress, {
                inflected: true,
                isPhrase: true,
                grammarNote: 'Infinitive phrase',
                atSentenceStart: atStart,
              })
            )
          );
          pastAuxCue = false;
          toInfCue = false;
          advancePrev(nxtLower, 'verb');
          i = win[1] + 1;
          continue;
        }
      }
    }

    // ------------------------------------------------------------------
    // 3. Dynamic "be + [adverb?] + V-ing" / "be + being + V-pp" / "was/were + [adv?] + gone"
    // ------------------------------------------------------------------
    if (
      opts.usePhrases &&
      opts.includeInflections &&
      (lower === 'is' || lower === 'are' || lower === 'am' || lower === 'was' || lower === 'were')
    ) {
      const win = collectPhraseIndices(i, 3);
      let vIdx = 1;
      let isPassiveBeing = false;
      let midAdvEntry: VocabEntry | null = null;
      let midAdvOrig = '';
      if (win.length >= 3) {
        const midLower = normalizeApostrophe(chunks[win[1]].value);
        if (midLower === 'being') {
          vIdx = 2;
          isPassiveBeing = true;
        } else if (MID_ADVERBS.has(midLower) && !isProperNounAt(chunks[win[1]])) {
          const advRes = resolveWord(midLower, opts);
          if (advRes) {
            vIdx = 2;
            midAdvEntry = advRes.entry;
            midAdvOrig = chunks[win[1]].value;
          }
        }
      }
      if (win.length > vIdx && !isProperNounAt(chunks[win[vIdx]])) {
        const nxtLower = normalizeApostrophe(chunks[win[vIdx]].value);
        // Russian: if present-tense "is/am/are" precedes a multi-word phrase like "getting closer" / "running out",
        // drop the copula so Step 1 matches the idiomatic phrase instead of collapsing "is getting" -> "получит"!
        if (
          lang === 'ru' &&
          !atStart &&
          !isPassiveBeing &&
          !midAdvEntry &&
          (lower === 'is' || lower === 'am' || lower === 'are')
        ) {
          const pBucket = phrasesByFirst.get(nxtLower);
          if (pBucket) {
            const pWin = collectPhraseIndices(win[vIdx], 4);
            const pWinLowers = pWin.map((ci) => normalizeApostrophe(chunks[ci].value));
            const hasMultiPhrase = pBucket.some(
              (p) =>
                p.tokens.length >= 2 &&
                p.tokens.length <= pWin.length &&
                isRankActive(p.rank, opts) &&
                p.tokens.every((tok, idx) => pWinLowers[idx] === tok)
            );
            if (hasMultiPhrase) {
              advancePrev(lower, 'verb');
              i += 2;
              continue;
            }
          }
        }
        // Russian: "was/were + [adv?] + gone" -> "[adv?] исче́з/исче́зла/исче́зло/исче́зли"
        if (lang === 'ru' && (lower === 'was' || lower === 'were') && nxtLower === 'gone' && isRankActive(250, opts)) {
          const isPlGone = lower === 'were' || subject === '1pl' || subject === '2pl' || subject === '3pl';
          const goneForm = isPlGone
            ? 'исче́зли'
            : subject === '3sg_f'
              ? 'исче́зла'
              : subject === '3sg_n'
                ? 'исче́зло'
                : 'исче́з';
          const out = midAdvEntry ? `${midAdvEntry.targetStress} ${goneForm}` : goneForm;
          const origSpan = text.slice(chunk.start, chunks[win[vIdx]].end);
          const baseOut = midAdvEntry ? `${lower} ${midAdvOrig.toLowerCase()} gone` : `${lower} gone`;
          const syn = makeSyntheticEntry(lang, out, 'was/were gone', 250, baseOut, 'verb');
          tokens.push(
            maybeApplyForcedCap(
              buildTargetToken(lang, origSpan, baseOut, syn, out, {
                inflected: true,
                isPhrase: true,
                grammarNote: 'Past disappeared (“gone”)',
                atSentenceStart: atStart,
              })
            )
          );
          pastAuxCue = false;
          advancePrev('gone', 'verb');
          i = win[vIdx] + 1;
          continue;
        }
        const nxtMatch = resolveWord(nxtLower, opts);
        const expectedForm = isPassiveBeing
          ? nxtMatch?.engForm === 'past' || nxtMatch?.engForm === 'pp'
          : nxtMatch?.engForm === 'ing';
        if (nxtMatch && nxtMatch.entry.pos === 'verb' && expectedForm && nxtMatch.entry.verb) {
          const isPastBe = lower === 'was' || lower === 'were';
          if (lang === 'es' && nxtMatch.entry.verb.kind === 'es' && nxtMatch.entry.verb.gerund && !isPassiveBeing) {
            const estarForm = isPastBe
              ? subject === '1sg' || subject === '3sg_m' || subject === '3sg_f' || subject === '3sg_n'
                ? 'estaba'
                : subject === '3pl'
                  ? 'estaban'
                  : 'estabas'
              : lower === 'am'
                ? 'estoy'
                : lower === 'are'
                  ? subject === '3pl'
                    ? 'están'
                    : 'estás'
                  : 'está';
            const out = midAdvEntry
              ? `${estarForm} ${midAdvEntry.targetStress} ${nxtMatch.entry.verb.gerund}`
              : `${estarForm} ${nxtMatch.entry.verb.gerund}`;
            const origSpan = text.slice(chunk.start, chunks[win[vIdx]].end);
            const baseOut = midAdvEntry ? `${lower} ${midAdvOrig.toLowerCase()} ${nxtLower}` : `${lower} ${nxtLower}`;
            tokens.push(
              maybeApplyForcedCap(
                buildTargetToken(lang, origSpan, baseOut, nxtMatch.entry, out, {
                  inflected: true,
                  isPhrase: true,
                  grammarNote: isPastBe ? 'Past progressive' : 'Present progressive',
                  atSentenceStart: atStart,
                })
              )
            );
            pastAuxCue = false;
            advancePrev(nxtLower, 'verb');
            i = win[vIdx] + 1;
            continue;
          }
          const subjForProg: SubjectCue = lower === 'were' ? '3pl' : subject;
          const engForm: EngForm = isPastBe
            ? 'past'
            : subjForProg === '1sg' || lower === 'am'
              ? 'base'
              : subjForProg === '3pl' || subjForProg === '1pl' || subjForProg === '2pl' || lower === 'are'
                ? 'base'
                : 'pres3';
          const conj = pickVerbForm(nxtMatch.entry.verb, engForm, subjForProg, false);
          if (conj) {
            const origSpan = text.slice(chunk.start, chunks[win[vIdx]].end);
            const targetOut = midAdvEntry ? `${midAdvEntry.targetStress} ${conj.form}` : conj.form;
            const baseOut = midAdvEntry ? `${lower} ${midAdvOrig.toLowerCase()} ${nxtLower}` : `${lower} ${nxtLower}`;
            tokens.push(
              maybeApplyForcedCap(
                buildTargetToken(lang, origSpan, baseOut, nxtMatch.entry, targetOut, {
                  inflected: true,
                  isPhrase: true,
                  grammarNote: conj.note,
                  atSentenceStart: atStart,
                })
              )
            );
            pastAuxCue = false;
            advancePrev(nxtLower, 'verb');
            i = win[vIdx] + 1;
            continue;
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 3b. Dynamic "have/has/had/having + [adverb?] + been" -> past copula
    //     AND Russian perfect auxiliary "had/has/have + [adv?] + V-pp" -> drop literal "have"
    // ------------------------------------------------------------------
    if (
      opts.usePhrases &&
      (lower === 'had' || lower === 'has' || lower === 'have' || lower === 'having') &&
      isRankActive(8, opts)
    ) {
      const win = collectPhraseIndices(i, 3);
      let beenPos = -1;
      if (win.length >= 2 && normalizeApostrophe(chunks[win[1]].value) === 'been') {
        beenPos = 1;
      } else if (
        win.length >= 3 &&
        MID_ADVERBS.has(normalizeApostrophe(chunks[win[1]].value)) &&
        normalizeApostrophe(chunks[win[2]].value) === 'been'
      ) {
        beenPos = 2;
      }
      if (beenPos >= 1) {
        const isPluralSubj =
          subject === '3pl' ||
          subject === '2pl' ||
          subject === '1pl' ||
          looksLikeEnglishPlural(prevLower);
        const midLower = beenPos === 2 ? normalizeApostrophe(chunks[win[1]].value) : '';
        const midAdv = beenPos === 2 ? resolveWord(midLower, opts) : null;
        if (lang === 'ru') {
          const copula = isPluralSubj
            ? 'бы́ли'
            : subject === '3sg_f'
              ? 'была́'
              : subject === '3sg_n'
                ? 'бы́ло'
                : 'был';
          if (beenPos === 2 && !midAdv) {
            // Preserve untranslated English adverb (e.g. "ever" at 50%) rather than deleting it
            if (midLower === 'not' && isRankActive(3, opts)) {
              const out = `не ${copula}`;
              const origSpan = text.slice(chunk.start, chunks[win[beenPos]].end);
              const syn = makeSyntheticEntry(lang, out, `${lower} not been`, 8, `${lower} not been`, 'verb');
              tokens.push(
                maybeApplyForcedCap(
                  buildTargetToken(lang, origSpan, `${lower} not been`, syn, out, {
                    inflected: true,
                    isPhrase: true,
                    grammarNote: 'Past perfect negation',
                    atSentenceStart: atStart,
                  })
                )
              );
            } else {
              tokens.push(maybeApplyForcedCap({ kind: 'text', value: chunks[win[1]].value + chunks[win[1] + 1].value }));
              const syn = makeSyntheticEntry(lang, copula, `${lower} been`, 8, 'been', 'verb');
              tokens.push(
                buildTargetToken(lang, chunks[win[2]].value, 'been', syn, copula, {
                  inflected: true,
                  isPhrase: false,
                  grammarNote: 'Past passive / perfect (no literal “have”)',
                  atSentenceStart: false,
                })
              );
            }
          } else {
            const origSpan = text.slice(chunk.start, chunks[win[beenPos]].end);
            const out = midAdv ? `${midAdv.entry.targetStress} ${copula}` : copula;
            const syn = makeSyntheticEntry(lang, out, 'had/has been', 8, `${lower} been`, 'verb');
            tokens.push(
              maybeApplyForcedCap(
                buildTargetToken(lang, origSpan, `${lower} been`, syn, out, {
                  inflected: true,
                  isPhrase: true,
                  grammarNote: 'Past passive / perfect (no literal “have”)',
                  atSentenceStart: atStart,
                })
              )
            );
          }
          pastAuxCue = false;
          advancePrev('been', 'verb');
          i = win[beenPos] + 1;
          continue;
        } else {
          const origSpan = text.slice(chunk.start, chunks[win[beenPos]].end);
          const aux =
            lower === 'had'
              ? isPluralSubj
                ? 'habían sido'
                : 'había sido'
              : isPluralSubj
                ? 'han sido'
                : 'ha sido';
          const out = midAdv ? `${midAdv.entry.targetStress} ${aux}` : aux;
          const syn = makeSyntheticEntry(lang, out, 'had/has been', 8, `${lower} been`, 'verb');
          tokens.push(
            maybeApplyForcedCap(
              buildTargetToken(lang, origSpan, `${lower} been`, syn, out, {
                inflected: true,
                isPhrase: true,
                grammarNote: 'Perfect passive',
                atSentenceStart: atStart,
              })
            )
          );
          pastAuxCue = false;
          advancePrev('been', 'verb');
          i = win[beenPos] + 1;
          continue;
        }
      }

      // Russian: drop auxiliary "had/has/have" before a past participle ("had descended", "we had, indeed, killed")
      if (
        lang === 'ru' &&
        !atStart &&
        (lower === 'had' || lower === 'has' || lower === 'have') &&
        hasFollowingParticiple(i)
      ) {
        if (i + 2 < chunks.length && chunks[i + 1].kind === 'sep' && isOnlySpaces(chunks[i + 1].value)) {
          advancePrev(lower, 'verb');
          i += 2;
          continue;
        }
        // Parenthetical comma follows immediately ("we had, indeed, killed") — drop "had" and keep ", indeed,"
        if (i + 1 < chunks.length && chunks[i + 1].kind === 'sep' && /^,\s+$/.test(chunks[i + 1].value)) {
          // Trim trailing space emitted just before "had" so we don't produce "мы , indeed"
          const prevTok = tokens[tokens.length - 1];
          if (prevTok && prevTok.kind === 'text' && prevTok.value === ' ') {
            tokens.pop();
          }
          advancePrev(lower, 'verb');
          i += 1;
          continue;
        }
      }
    }

    // ------------------------------------------------------------------
    // 3c. Russian omits present-tense copula "am / is / are" in most clauses
    //     (prefer dropping redundant "есть" rather than unnatural literal translation)
    // ------------------------------------------------------------------
    if (
      lang === 'ru' &&
      opts.usePhrases &&
      (lower === 'am' || lower === 'is' || lower === 'are') &&
      !atStart &&
      prevLower !== 'there' &&
      prevLower !== 'here' &&
      !prevSep.endsWith('-') &&
      i + 2 < chunks.length &&
      chunks[i + 1].kind === 'sep' &&
      isOnlySpaces(chunks[i + 1].value) &&
      chunks[i + 2].kind === 'word'
    ) {
      // Record prevLower so predicate cues like "THE DOOR IS OPEN" still detect "is"
      advancePrev(lower, 'verb');
      i += 2;
      continue;
    }

    // ------------------------------------------------------------------
    // 3d. Russian "like" as comparison ("Like I said", "dazzling, like fireworks") -> "как"
    // ------------------------------------------------------------------
    if (
      lang === 'ru' &&
      opts.usePhrases &&
      lower === 'like' &&
      isRankActive(14, opts)
    ) {
      const afterComma = /[,;—–]/.test(prevSep);
      const isVerbSubjectBefore =
        !afterComma &&
        /^(i|you|we|they|he|she|it|who|that|to|really|also|always|never|still|don't|doesn't|didn't|won't|wouldn't|couldn't|shouldn't|can't|can|could|will|would|should|must|do|does|did)$/.test(
          prevLower
        );
      if (atStart || afterComma || (prevLower && !isVerbSubjectBefore)) {
        const syn = makeSyntheticEntry(lang, 'как', 'like, as', 14, 'like', 'prep');
        tokens.push(
          maybeApplyForcedCap(
            buildTargetToken(lang, origWord, 'like', syn, 'как', {
              inflected: true,
              isPhrase: true,
              grammarNote: 'Comparison (“as / like”)',
              atSentenceStart: atStart,
            })
          )
        );
        advancePrev(lower, 'prep');
        i++;
        continue;
      }
    }

    // ------------------------------------------------------------------
    // 3e. Russian contextual disambiguations (do-support questions, predicate
    //     "open", "left", "gone", "right", "too", "pretty", pronoun "one",
    //     demonstrative "that", clause ", which", phrasal particles)
    // ------------------------------------------------------------------
    if (lang === 'ru' && opts.usePhrases && !proper) {
      // (a) Question do-support: "Did you see...?" / "Do you know...?" -> drop "Did/Do/Does"
      if (atStart && (lower === 'do' || lower === 'does' || lower === 'did')) {
        const win = collectPhraseIndices(i, 3);
        if (win.length === 3 && SUBJECT_PRONS.has(normalizeApostrophe(chunks[win[1]].value))) {
          if (lower === 'did') pastAuxCue = true;
          forceSentenceStart = true;
          advancePrev(lower, 'verb');
          i += 2;
          continue;
        }
      }

      // (b) Predicate adjective "open" ("THE DOOR IS OPEN", "wide open") -> откры́т/откры́та/откры́то/откры́ты
      if (lower === 'open' && BE_OR_OPEN_CUES.has(prevLower)) {
        if (isRankActive(200, opts)) {
          const openForm =
            subject === '1pl' || subject === '2pl' || subject === '3pl'
              ? 'откры́ты'
              : subject === '3sg_f'
                ? 'откры́та'
                : subject === '3sg_n'
                  ? 'откры́то'
                  : 'откры́т';
          const syn = makeSyntheticEntry(lang, openForm, 'open (adj.)', 200, 'open', 'adj');
          tokens.push(
            maybeApplyForcedCap(
              buildTargetToken(lang, origWord, 'open', syn, openForm, {
                inflected: true,
                isPhrase: false,
                grammarNote: 'Predicate adjective (“open”)',
                atSentenceStart: atStart,
              })
            )
          );
        } else {
          tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
        }
        advancePrev(lower, 'adj');
        i++;
        continue;
      }

      // (c) "left" disambiguation: direction ("turned left"), adjective ("my left hand"), remaining ("a minute left")
      if (lower === 'left') {
        if (LEFT_DIR_VERBS.has(prevLower)) {
          if (isRankActive(221, opts)) {
            const syn = makeSyntheticEntry(lang, 'нале́во', 'to the left', 221, 'left', 'adv');
            tokens.push(
              maybeApplyForcedCap(
                buildTargetToken(lang, origWord, 'left', syn, 'нале́во', {
                  inflected: true,
                  isPhrase: false,
                  grammarNote: 'Direction (“left”)',
                  atSentenceStart: atStart,
                })
              )
            );
          } else {
            tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
          }
          advancePrev(lower, 'adv');
          i++;
          continue;
        }
        if (LEFT_ADJ_BEFORE.has(prevLower)) {
          const leftAdj = ENGLISH_TO_ENTRY.get('left');
          if (leftAdj && isRankActive(leftAdj.rank, opts)) {
            const win = collectPhraseIndices(i, 2);
            if (win.length === 2 && !isProperNounAt(chunks[win[1]])) {
              const nLower = normalizeApostrophe(chunks[win[1]].value);
              const nMatch = resolveWord(nLower, opts);
              if (nMatch && nMatch.entry.pos === 'noun' && nMatch.entry.noun) {
                const isPl = nMatch.engForm === 'pl' || nMatch.entry.noun.gender === 'pl';
                const gender = nMatch.entry.noun.gender;
                const agreedAdj = agreeAdjGender(lang, leftAdj, gender, isPl);
                const nounTarget = isPl && nMatch.entry.noun.plNom ? nMatch.entry.noun.plNom : nMatch.entry.targetStress;
                const origSpan = text.slice(chunk.start, chunks[win[1]].end);
                tokens.push(
                  maybeApplyForcedCap(
                    buildTargetToken(lang, origSpan, `left ${nMatch.matchedBase}`, nMatch.entry, `${agreedAdj} ${nounTarget}`, {
                      inflected: true,
                      isPhrase: true,
                      grammarNote: `Agreed (${isPl ? 'plural' : gender === 'f' ? 'fem.' : gender === 'n' ? 'neut.' : 'masc.'})`,
                      atSentenceStart: atStart,
                    })
                  )
                );
                if (!isPrepBefore) {
                  subject = isPl ? '3pl' : gender === 'f' ? '3sg_f' : gender === 'n' ? '3sg_n' : '3sg_m';
                }
                advancePrev(nLower, 'noun');
                i = win[1] + 1;
                continue;
              }
            }
            tokens.push(
              maybeApplyForcedCap(
                buildTargetToken(lang, origWord, 'left', leftAdj, leftAdj.targetStress, {
                  inflected: false,
                  grammarNote: 'Adjective (“left”)',
                  atSentenceStart: atStart,
                })
              )
            );
          } else {
            tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
          }
          advancePrev(lower, 'adj');
          i++;
          continue;
        }
        if (LEFT_REMAIN_BEFORE.has(prevLower)) {
          if (isRankActive(564, opts)) {
            const remForm =
              subject === '1pl' || subject === '2pl' || subject === '3pl' || looksLikeEnglishPlural(prevLower)
                ? 'оста́лись'
                : subject === '3sg_f'
                  ? 'оста́лась'
                  : 'оста́лось';
            const syn = makeSyntheticEntry(lang, remForm, 'left / remaining', 564, 'left', 'verb');
            tokens.push(
              maybeApplyForcedCap(
                buildTargetToken(lang, origWord, 'left', syn, remForm, {
                  inflected: true,
                  isPhrase: false,
                  grammarNote: 'Remaining (“left”)',
                  atSentenceStart: atStart,
                })
              )
            );
          } else {
            tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
          }
          advancePrev(lower, 'verb');
          i++;
          continue;
        }
      }

      // (d) "gone" after be / adverb -> avoid mistranslating as "шли" ("walked")
      if (
        lower === 'gone' &&
        (prevLower === 'am' ||
          prevLower === 'is' ||
          prevLower === 'are' ||
          prevLower === 'was' ||
          prevLower === 'were' ||
          prevLower === 'be' ||
          prevLower === 'been' ||
          prevLower === 'all' ||
          prevLower === 'long' ||
          (MID_ADVERBS.has(prevLower) &&
            (prev2Lower === 'am' ||
              prev2Lower === 'is' ||
              prev2Lower === 'are' ||
              prev2Lower === 'was' ||
              prev2Lower === 'were' ||
              prev2Lower === 'been')))
      ) {
        tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
        advancePrev(lower, 'adj');
        i++;
        continue;
      }

      // (e) "right" before adverb/prep -> "пря́мо" (never "пра́вый"); tag question ", right?" -> "пра́вда"
      if (lower === 'right') {
        const win = collectPhraseIndices(i, 2);
        const nxtLower = win.length === 2 ? normalizeApostrophe(chunks[win[1]].value) : '';
        if (nxtLower && RIGHT_ADV_FOLLOWERS.has(nxtLower)) {
          if (isRankActive(302, opts)) {
            const syn = makeSyntheticEntry(lang, 'пря́мо', 'right (directly)', 302, 'right', 'adv');
            tokens.push(
              maybeApplyForcedCap(
                buildTargetToken(lang, origWord, 'right', syn, 'пря́мо', {
                  inflected: true,
                  isPhrase: false,
                  grammarNote: 'Intensifier (“right / directly”)',
                  atSentenceStart: atStart,
                })
              )
            );
          } else {
            tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
          }
          advancePrev(lower, 'adv');
          i++;
          continue;
        }
        if (/[,;—–]/.test(prevSep) && /^\s*\?/.test(nextSep)) {
          if (isRankActive(150, opts)) {
            const syn = makeSyntheticEntry(lang, 'пра́вда', 'right? (tag)', 150, 'right', 'adv');
            tokens.push(
              maybeApplyForcedCap(
                buildTargetToken(lang, origWord, 'right', syn, 'пра́вда', {
                  inflected: true,
                  isPhrase: false,
                  grammarNote: 'Tag question (“right?”)',
                  atSentenceStart: atStart,
                })
              )
            );
          } else {
            tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
          }
          advancePrev(lower, 'adv');
          i++;
          continue;
        }
        // Noun "their right of / a right to" -> "пра́во" (not adj. "пра́вый")
        if (
          (nxtLower === 'of' || nxtLower === 'to') &&
          (prevLower === 'the' ||
            prevLower === 'a' ||
            prevLower === 'my' ||
            prevLower === 'your' ||
            prevLower === 'his' ||
            prevLower === 'her' ||
            prevLower === 'its' ||
            prevLower === 'our' ||
            prevLower === 'their' ||
            prevLower === 'no' ||
            prevLower === 'every')
        ) {
          if (isRankActive(220, opts)) {
            const syn = makeSyntheticEntry(lang, 'пра́во', 'right (entitlement)', 220, 'right', 'noun');
            tokens.push(
              maybeApplyForcedCap(
                buildTargetToken(lang, origWord, 'right', syn, 'пра́во', {
                  inflected: true,
                  isPhrase: false,
                  grammarNote: 'Noun (“right / entitlement”)',
                  atSentenceStart: atStart,
                })
              )
            );
          } else {
            tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
          }
          advancePrev(lower, 'noun');
          i++;
          continue;
        }
        // Predicate "you're right" / "that's right" / "was right" -> short form прав/права́/пра́вы (not "пра́вый")
        if (
          !nxtLower ||
          prevLower === 'am' ||
          prevLower === 'is' ||
          prevLower === 'are' ||
          prevLower === 'was' ||
          prevLower === 'were' ||
          prevLower === 'be' ||
          prevLower === 'been' ||
          prevLower === "that's" ||
          prevLower === "you're" ||
          prevLower === "he's" ||
          prevLower === "she's" ||
          prevLower === "they're" ||
          prevLower === "we're" ||
          prevLower === "i'm" ||
          prevLower === 'all' ||
          prevLower === 'quite' ||
          prevLower === 'dead' ||
          prevLower === 'not'
        ) {
          if (isRankActive(220, opts) && (!nxtLower || !resolveWord(nxtLower, opts)?.entry.noun)) {
            const shortRight =
              subject === '1pl' || subject === '2pl' || subject === '3pl'
                ? 'пра́вы'
                : subject === '3sg_f'
                  ? 'права́'
                  : 'прав';
            const syn = makeSyntheticEntry(lang, shortRight, 'right / correct', 220, 'right', 'adj');
            tokens.push(
              maybeApplyForcedCap(
                buildTargetToken(lang, origWord, 'right', syn, shortRight, {
                  inflected: true,
                  isPhrase: false,
                  grammarNote: 'Short adjective (“correct”)',
                  atSentenceStart: atStart,
                })
              )
            );
            advancePrev(lower, 'adj');
            i++;
            continue;
          }
        }
      }

      // (f) "too" before adjective/adverb/participle -> "сли́шком" (never "то́же")
      if (lower === 'too' && isOnlySpaces(nextSep)) {
        const win = collectPhraseIndices(i, 2);
        if (win.length === 2) {
          const nxtLower = normalizeApostrophe(chunks[win[1]].value);
          const nxtRes = resolveWord(nxtLower, opts);
          const looksAdjOrAdv =
            TOO_PRETTY_ADJ_HINTS.has(nxtLower) ||
            nxtRes?.entry.pos === 'adj' ||
            nxtRes?.entry.pos === 'adv' ||
            nxtLower.endsWith('ed') ||
            nxtLower.endsWith('ing') ||
            nxtLower.endsWith('ly') ||
            nxtLower.endsWith('ful') ||
            nxtLower.endsWith('less') ||
            nxtLower.endsWith('ous') ||
            nxtLower.endsWith('ive') ||
            nxtLower.endsWith('able') ||
            nxtLower.endsWith('ible') ||
            nxtLower.endsWith('al') ||
            nxtLower.endsWith('ic') ||
            nxtLower.endsWith('ish');
          if (looksAdjOrAdv) {
            if (isRankActive(250, opts)) {
              const syn = makeSyntheticEntry(lang, 'сли́шком', 'too (excessively)', 250, 'too', 'adv');
              tokens.push(
                maybeApplyForcedCap(
                  buildTargetToken(lang, origWord, 'too', syn, 'сли́шком', {
                    inflected: true,
                    isPhrase: false,
                    grammarNote: 'Degree adverb (“too”)',
                    atSentenceStart: atStart,
                  })
                )
              );
            } else {
              tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
            }
            advancePrev(lower, 'adv');
            i++;
            continue;
          }
        }
      }

      // (g) "pretty" before adjective/adverb/participle -> "дово́льно" (never "ми́ленький")
      if (lower === 'pretty' && isOnlySpaces(nextSep)) {
        const win = collectPhraseIndices(i, 2);
        if (win.length === 2) {
          const nxtLower = normalizeApostrophe(chunks[win[1]].value);
          const nxtRes = resolveWord(nxtLower, opts);
          const looksAdjOrAdv =
            TOO_PRETTY_ADJ_HINTS.has(nxtLower) ||
            nxtRes?.entry.pos === 'adj' ||
            nxtRes?.entry.pos === 'adv' ||
            nxtLower.endsWith('ed') ||
            nxtLower.endsWith('ing') ||
            nxtLower.endsWith('ly') ||
            nxtLower.endsWith('ful') ||
            nxtLower.endsWith('less') ||
            nxtLower.endsWith('ous') ||
            nxtLower.endsWith('ive') ||
            nxtLower.endsWith('able') ||
            nxtLower.endsWith('ible') ||
            nxtLower.endsWith('al') ||
            nxtLower.endsWith('ic') ||
            nxtLower.endsWith('ish');
          if (looksAdjOrAdv) {
            if (isRankActive(250, opts)) {
              const syn = makeSyntheticEntry(lang, 'дово́льно', 'pretty / fairly', 250, 'pretty', 'adv');
              tokens.push(
                maybeApplyForcedCap(
                  buildTargetToken(lang, origWord, 'pretty', syn, 'дово́льно', {
                    inflected: true,
                    isPhrase: false,
                    grammarNote: 'Degree adverb (“pretty / fairly”)',
                    atSentenceStart: atStart,
                  })
                )
              );
            } else {
              tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
            }
            advancePrev(lower, 'adv');
            i++;
            continue;
          }
        }
      }

      // (h) Pronoun "one" after article / adjective ("the one", "the lucky one", "old one") -> keep English
      if (lower === 'one' && (ONE_PRON_BEFORE.has(prevLower) || prevState.pos === 'adj')) {
        tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
        advancePrev(lower, 'pron');
        i++;
        continue;
      }

      // (i) Dangling phrasal verb particles ("up", "off", "out", "away") & adverbial "over"
      if (PHRASAL_PARTICLES.has(lower)) {
        const afterVerb =
          prevState.pos === 'verb' ||
          PHRASAL_VERBS_BEFORE.has(prevLower) ||
          looksLikePastParticiple(prevLower) ||
          (prevLower.endsWith('ing') && prevLower.length > 4);
        const afterVerbObj =
          PHRASAL_OBJ_MID.has(prevLower) &&
          (PHRASAL_VERBS_BEFORE.has(prev2Lower) ||
            looksLikePastParticiple(prev2Lower) ||
            (prev2Lower.endsWith('ing') && prev2Lower.length > 4));
        const afterRightBack = prevLower === 'back' || prevLower === 'right';
        const awayAfterDistance = lower === 'away' && AWAY_DISTANCE_BEFORE.has(prevLower);
        if (afterVerb || afterVerbObj || afterRightBack || awayAfterDistance) {
          tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
          advancePrev(lower, 'adv');
          i++;
          continue;
        }
      }

      if (lower === 'over') {
        const win = collectPhraseIndices(i, 2);
        const nxtLower = win.length === 2 ? normalizeApostrophe(chunks[win[1]].value) : '';
        const noFollowingObj =
          !isOnlySpaces(nextSep) ||
          !nxtLower ||
          OVER_NON_OBJECT_FOLLOWERS.has(nxtLower);
        const afterMotionOrVerb =
          prevState.pos === 'verb' ||
          PHRASAL_VERBS_BEFORE.has(prevLower) ||
          looksLikePastParticiple(prevLower);
        if (noFollowingObj || (afterMotionOrVerb && (nxtLower === 'the' || nxtLower === 'a' || nxtLower === 'to' || !nxtLower))) {
          tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
          advancePrev(lower, 'adv');
          i++;
          continue;
        }
      }

      // (j) Demonstrative "that" at sentence start or after preposition -> "э́то" / agreed "тот/та/то" (never "что")
      if (lower === 'that' && (atStart || PREPS_BEFORE_THAT.has(prevLower))) {
        const win = collectPhraseIndices(i, 2);
        if (win.length === 2 && !isProperNounAt(chunks[win[1]])) {
          const nLower = normalizeApostrophe(chunks[win[1]].value);
          const nMatch = resolveWord(nLower, opts);
          if (nMatch && nMatch.entry.pos === 'noun' && nMatch.entry.noun && isRankActive(19, opts)) {
            const isPl = nMatch.engForm === 'pl' || nMatch.entry.noun.gender === 'pl';
            const gender = nMatch.entry.noun.gender;
            const det = isPl ? 'те' : gender === 'f' ? 'та' : gender === 'n' ? 'то' : 'тот';
            const nounTarget = isPl && nMatch.entry.noun.plNom ? nMatch.entry.noun.plNom : nMatch.entry.targetStress;
            const origSpan = text.slice(chunk.start, chunks[win[1]].end);
            tokens.push(
              maybeApplyForcedCap(
                buildTargetToken(lang, origSpan, `that ${nMatch.matchedBase}`, nMatch.entry, `${det} ${nounTarget}`, {
                  inflected: true,
                  isPhrase: true,
                  grammarNote: 'Demonstrative (“that”)',
                  atSentenceStart: atStart,
                })
              )
            );
            if (!isPrepBefore) {
              subject = isPl ? '3pl' : gender === 'f' ? '3sg_f' : gender === 'n' ? '3sg_n' : '3sg_m';
            }
            advancePrev(nLower, 'noun');
            i = win[1] + 1;
            continue;
          }
        }
        if (isRankActive(12, opts)) {
          const syn = makeSyntheticEntry(lang, 'э́то', 'that (demonstrative)', 12, 'that', 'pron');
          tokens.push(
            maybeApplyForcedCap(
              buildTargetToken(lang, origWord, 'that', syn, 'э́то', {
                inflected: true,
                isPhrase: false,
                grammarNote: 'Demonstrative (“that”)',
                atSentenceStart: atStart,
              })
            )
          );
          subject = '3sg_n';
          advancePrev(lower, 'pron');
          i++;
          continue;
        }
      }

      // (k) Non-restrictive clause ", which was/is/means/made..." -> "что" (neuter, not masc. "который")
      if (lower === 'which' && /[,;—–]/.test(prevSep) && isRankActive(7, opts)) {
        const win = collectPhraseIndices(i, 2);
        const nxtLower = win.length === 2 ? normalizeApostrophe(chunks[win[1]].value) : '';
        if (
          nxtLower === 'was' ||
          nxtLower === 'is' ||
          nxtLower === 'means' ||
          nxtLower === 'meant' ||
          nxtLower === 'made' ||
          nxtLower === 'had' ||
          nxtLower === 'would' ||
          nxtLower === 'could' ||
          nxtLower === 'should' ||
          nxtLower === 'seemed'
        ) {
          const syn = makeSyntheticEntry(lang, 'что', 'which (clause)', 7, 'which', 'pron');
          tokens.push(
            maybeApplyForcedCap(
              buildTargetToken(lang, origWord, 'which', syn, 'что', {
                inflected: true,
                isPhrase: false,
                grammarNote: 'Sentential relative (“which”)',
                atSentenceStart: atStart,
              })
            )
          );
          subject = '3sg_n';
          advancePrev(lower, 'pron');
          i++;
          continue;
        }
      }

      // (l) "should" agreement ("you/we/they should" -> должны́, "she should" -> должна́, "it should" -> должно́)
      if (lower === 'should' && isRankActive(116, opts)) {
        const shouldForm =
          subject === '1pl' || subject === '2pl' || subject === '3pl'
            ? 'должны́'
            : subject === '3sg_f'
              ? 'должна́'
              : subject === '3sg_n'
                ? 'должно́'
                : 'до́лжен';
        const baseEntry = ENGLISH_TO_ENTRY.get('should');
        if (baseEntry) {
          tokens.push(
            maybeApplyForcedCap(
              buildTargetToken(lang, origWord, 'should', baseEntry, shouldForm, {
                inflected: shouldForm !== baseEntry.targetStress,
                grammarNote: 'Modal adjective (agreed)',
                atSentenceStart: atStart,
              })
            )
          );
          advancePrev(lower, 'verb');
          i++;
          continue;
        }
      }

      // (m) Tag question ", remember?" -> 2pl "по́мните?" (not 3sg "по́мнит?")
      if (lower === 'remember' && /[,;—–]/.test(prevSep) && /^\s*\?/.test(nextSep)) {
        const remEntry = ENGLISH_TO_ENTRY.get('remember');
        if (remEntry && isRankActive(remEntry.rank, opts) && remEntry.verb?.kind === 'ru' && remEntry.verb.pl2) {
          tokens.push(
            maybeApplyForcedCap(
              buildTargetToken(lang, origWord, 'remember', remEntry, remEntry.verb.pl2, {
                inflected: true,
                grammarNote: 'Tag question (2pl)',
                atSentenceStart: atStart,
              })
            )
          );
          advancePrev(lower, 'verb');
          i++;
          continue;
        }
      }
    }

    // ------------------------------------------------------------------
    // 4. Dynamic "prep + [art?] + noun"
    // ------------------------------------------------------------------
    if (opts.usePhrases && opts.includeInflections && !proper) {
      if (lang === 'ru' && lower in PREP_CASE) {
        const prepInfo = PREP_CASE[lower];
        if (isRankActive(prepInfo.rank, opts)) {
          const win = collectPhraseIndices(i, 4);
          let targetPos = 1;
          if (win.length >= 3 && ARTICLES.has(normalizeApostrophe(chunks[win[1]].value))) {
            targetPos = 2;
          }
          if (win.length > targetPos && !isProperNounAt(chunks[win[targetPos]])) {
            const nounLower = normalizeApostrophe(chunks[win[targetPos]].value);
            const nounMatch = resolveWord(nounLower, opts);
            // Guard noun-noun compounds ("in the stone room"): don't decline modifier noun as prep object
            let isCompoundModifier = false;
            if (win.length > targetPos + 1 && !isProperNounAt(chunks[win[targetPos + 1]])) {
              const afterNounLower = normalizeApostrophe(chunks[win[targetPos + 1]].value);
              const afterNounMatch = resolveWord(afterNounLower, opts);
              if (afterNounMatch && afterNounMatch.entry.pos === 'noun') {
                isCompoundModifier = true;
              }
            }
            if (!isCompoundModifier && nounMatch && nounMatch.entry.pos === 'noun' && nounMatch.entry.noun) {
              const isPl = nounMatch.engForm === 'pl' || nounMatch.entry.noun.gender === 'pl';
              const inflectedNoun = pickNounCase(nounMatch.entry.noun, prepInfo.caseKey, isPl);
              if (inflectedNoun) {
                const phraseRu = `${prepInfo.ruStress} ${inflectedNoun}`;
                const origSpan = text.slice(chunk.start, chunks[win[targetPos]].end);
                tokens.push(
                  maybeApplyForcedCap(
                    buildTargetToken(lang, origSpan, `${lower} ${nounMatch.matchedBase}`, nounMatch.entry, phraseRu, {
                      inflected: true,
                      isPhrase: true,
                      grammarNote: `${prepInfo.label} case${isPl ? ' (plural)' : ''}`,
                      atSentenceStart: atStart,
                    })
                  )
                );
                advancePrev(nounLower, 'noun');
                i = win[targetPos] + 1;
                continue;
              }
            }
          }
        }
      } else if (lang === 'es' && lower in ES_PREP_MAP) {
        const prepInfo = ES_PREP_MAP[lower];
        if (isRankActive(prepInfo.rank, opts)) {
          const win = collectPhraseIndices(i, 3);
          const hasArt = win.length >= 3 && ARTICLES.has(normalizeApostrophe(chunks[win[1]].value));
          const targetPos = hasArt ? 2 : 1;
          if (win.length > targetPos && !isProperNounAt(chunks[win[targetPos]])) {
            const nounLower = normalizeApostrophe(chunks[win[targetPos]].value);
            const nounMatch = resolveWord(nounLower, opts);
            if (nounMatch && nounMatch.entry.pos === 'noun' && nounMatch.entry.noun) {
              const isPl = nounMatch.engForm === 'pl';
              const gender = nounMatch.entry.noun.gender;
              const nounEs = isPl && nounMatch.entry.noun.plNom ? nounMatch.entry.noun.plNom : nounMatch.entry.target;
              let phraseEs = `${prepInfo.target} ${nounEs}`;
              if (hasArt) {
                const artLower = normalizeApostrophe(chunks[win[1]].value);
                if (artLower === 'the') {
                  if (!isPl && gender !== 'f' && prepInfo.contractWithEl) {
                    phraseEs = `${prepInfo.contractWithEl} ${nounEs}`;
                  } else {
                    const art = isPl ? (gender === 'f' ? 'las' : 'los') : gender === 'f' ? 'la' : 'el';
                    phraseEs = `${prepInfo.target} ${art} ${nounEs}`;
                  }
                } else {
                  const art = isPl ? (gender === 'f' ? 'unas' : 'unos') : gender === 'f' ? 'una' : 'un';
                  phraseEs = `${prepInfo.target} ${art} ${nounEs}`;
                }
              }
              const origSpan = text.slice(chunk.start, chunks[win[targetPos]].end);
              tokens.push(
                maybeApplyForcedCap(
                  buildTargetToken(lang, origSpan, `${lower} ${nounMatch.matchedBase}`, nounMatch.entry, phraseEs, {
                    inflected: true,
                    isPhrase: true,
                    grammarNote: `Preposition phrase${isPl ? ' (plural)' : gender === 'f' ? ' (fem.)' : gender === 'm' ? ' (masc.)' : ''}`,
                    atSentenceStart: atStart,
                  })
                )
              );
              advancePrev(nounLower, 'noun');
              i = win[targetPos] + 1;
              continue;
            }
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 4b. Russian has no articles: absorb "a / an / the" into a translated
    //     noun (or [adj +] noun) right after it, keeping Peek EN exact.
    // ------------------------------------------------------------------
    if (lang === 'ru' && opts.usePhrases && ARTICLES.has(lower) && !proper) {
      const win = collectPhraseIndices(i, 3);
      if (win.length >= 2 && !isProperNounAt(chunks[win[1]])) {
        const w1Lower = normalizeApostrophe(chunks[win[1]].value);

        // Check if a non-blacklisted custom entry immediately follows the article
        let absorbedCustom = false;
        if (customIdx) {
          const cBucket = customIdx.get(w1Lower);
          if (cBucket) {
            const cWin = collectPhraseIndices(win[1], 8);
            const cWinLowers = cWin.map((ci) => normalizeApostrophe(chunks[ci].value));
            for (const ce of cBucket) {
              if (ce.tokens.length > cWin.length) continue;
              let ok = true;
              for (let k = 0; k < ce.tokens.length; k++) {
                if (cWinLowers[k] !== ce.tokens[k]) {
                  ok = false;
                  break;
                }
              }
              if (ok) {
                if (!ce.entry.blacklisted) {
                  const endIdx = cWin[ce.tokens.length - 1];
                  const origSpan = text.slice(chunk.start, chunks[endIdx].end);
                  const syn = makeSyntheticEntry(
                    lang,
                    ce.entry.targetStress,
                    ce.entry.gloss || ce.entry.en,
                    0,
                    ce.normEn,
                    'noun'
                  );
                  tokens.push(
                    maybeApplyForcedCap(
                      buildTargetToken(lang, origSpan, ce.normEn, syn, ce.entry.targetStress, {
                        inflected: true,
                        isPhrase: ce.tokens.length > 1,
                        isCustom: true,
                        grammarNote: 'Custom entry (article absorbed)',
                        atSentenceStart: atStart,
                      })
                    )
                  );
                  advancePrev(cWinLowers[ce.tokens.length - 1], 'noun');
                  i = endIdx + 1;
                  absorbedCustom = true;
                }
                break;
              }
            }
          }
        }
        if (absorbedCustom) continue;

        const w1Match = resolveWord(w1Lower, opts);
        if (w1Match && w1Match.entry.pos === 'noun') {
          const isPl = (w1Match.engForm === 'pl' && Boolean(w1Match.entry.noun?.plNom)) || w1Match.entry.noun?.gender === 'pl';
          const gender = w1Match.entry.noun?.gender;
          const nounTarget =
            w1Match.engForm === 'pl' && w1Match.entry.noun?.plNom
              ? w1Match.entry.noun.plNom
              : w1Match.entry.targetStress;
          const origSpan = text.slice(chunk.start, chunks[win[1]].end);
          tokens.push(
            maybeApplyForcedCap(
              buildTargetToken(lang, origSpan, w1Match.matchedBase, w1Match.entry, nounTarget, {
                inflected: isPl,
                isPhrase: false,
                grammarNote: isPl ? 'Plural (article absorbed)' : 'Article absorbed',
                atSentenceStart: atStart,
              })
            )
          );
          if (!isPrepBefore) {
            subject = isPl ? '3pl' : gender === 'f' ? '3sg_f' : gender === 'n' ? '3sg_n' : '3sg_m';
          }
          advancePrev(w1Lower, 'noun');
          i = win[1] + 1;
          continue;
        }

        if (win.length === 3 && !isProperNounAt(chunks[win[2]]) && w1Match && w1Match.entry.pos === 'adj' && w1Match.engForm === 'base') {
          const w2Lower = normalizeApostrophe(chunks[win[2]].value);
          const w2Match = resolveWord(w2Lower, opts);
          if (w2Match && w2Match.entry.pos === 'noun' && w2Match.entry.noun) {
            const isPl = (w2Match.engForm === 'pl' && Boolean(w2Match.entry.noun.plNom)) || w2Match.entry.noun.gender === 'pl';
            const gender = w2Match.entry.noun.gender;
            const agreedAdj = w1Match.entry.adj
              ? agreeAdjGender(lang, w1Match.entry, gender, isPl)
              : w1Match.entry.targetStress;
            const nounTarget =
              w2Match.engForm === 'pl' && w2Match.entry.noun.plNom
                ? w2Match.entry.noun.plNom
                : w2Match.entry.targetStress;
            const origSpan = text.slice(chunk.start, chunks[win[2]].end);
            tokens.push(
              maybeApplyForcedCap(
                buildTargetToken(lang, origSpan, `${w1Match.matchedBase} ${w2Match.matchedBase}`, w2Match.entry, `${agreedAdj} ${nounTarget}`, {
                  inflected: true,
                  isPhrase: true,
                  grammarNote: `Agreed (${isPl ? 'plural' : gender === 'f' ? 'fem.' : gender === 'n' ? 'neut.' : 'masc.'}, article absorbed)`,
                  atSentenceStart: atStart,
                })
              )
            );
            if (!isPrepBefore) {
              subject = isPl ? '3pl' : gender === 'f' ? '3sg_f' : gender === 'n' ? '3sg_n' : '3sg_m';
            }
            advancePrev(w2Lower, 'noun');
            i = win[2] + 1;
            continue;
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 5. Dynamic "[det/poss] + [adj?] + noun" & "adj + noun" -> gender/number agreement!
    // ------------------------------------------------------------------
    if (opts.usePhrases && opts.includeInflections && !proper) {
      const win = collectPhraseIndices(i, 3);
      // 3-word Russian "poss + [adj] + noun" ("My whole face" -> "Моё це́лое лицо́", "my warm hands" -> "мои́ warm ру́ки")
      if (lang === 'ru' && win.length === 3 && lower in POSS_DETERMINERS && !isProperNounAt(chunks[win[1]]) && !isProperNounAt(chunks[win[2]])) {
        const poss = POSS_DETERMINERS[lower];
        if (isRankActive(poss.rank, opts)) {
          const w1Lower = normalizeApostrophe(chunks[win[1]].value);
          const w2Lower = normalizeApostrophe(chunks[win[2]].value);
          const w2Match = resolveWord(w2Lower, opts);
          if (w2Match && w2Match.entry.pos === 'noun' && w2Match.entry.noun) {
            const isPl = w2Match.engForm === 'pl' || w2Match.entry.noun.gender === 'pl';
            const gender = w2Match.entry.noun.gender;
            const agreedDet = isPl ? poss.pl : gender === 'f' ? poss.f : gender === 'n' ? poss.n : poss.m;
            const w1Match = resolveWord(w1Lower, opts);
            if (w1Match && w1Match.entry.pos === 'adj' && w1Match.engForm === 'base') {
              const agreedAdj = w1Match.entry.adj
                ? agreeAdjGender(lang, w1Match.entry, gender, isPl)
                : w1Match.entry.targetStress;
              const nounTarget =
                w2Match.engForm === 'pl' && w2Match.entry.noun.plNom
                  ? w2Match.entry.noun.plNom
                  : w2Match.entry.targetStress;
              const origSpan = text.slice(chunk.start, chunks[win[2]].end);
              tokens.push(
                maybeApplyForcedCap(
                  buildTargetToken(
                    lang,
                    origSpan,
                    `${lower} ${w1Match.matchedBase} ${w2Match.matchedBase}`,
                    w2Match.entry,
                    `${agreedDet} ${agreedAdj} ${nounTarget}`,
                    {
                      inflected: true,
                      isPhrase: true,
                      grammarNote: `Agreed (${isPl ? 'plural' : gender === 'f' ? 'fem.' : gender === 'n' ? 'neut.' : 'masc.'})`,
                      atSentenceStart: atStart,
                    }
                  )
                )
              );
              if (!isPrepBefore) {
                subject = isPl ? '3pl' : gender === 'f' ? '3sg_f' : gender === 'n' ? '3sg_n' : '3sg_m';
              }
              advancePrev(w2Lower, 'noun');
              i = win[2] + 1;
              continue;
            }
            if (!w1Match) {
              // Agree possessive to the translated noun across an untranslated English modifier ("my bare hands" -> "мои́ bare ру́ки")
              const syn = makeSyntheticEntry(lang, agreedDet, poss.gloss, poss.rank, lower, 'det');
              tokens.push(
                maybeApplyForcedCap(
                  buildTargetToken(lang, origWord, lower, syn, agreedDet, {
                    inflected: true,
                    isPhrase: false,
                    grammarNote: `Agreed (${isPl ? 'plural' : gender === 'f' ? 'fem.' : gender === 'n' ? 'neut.' : 'masc.'})`,
                    atSentenceStart: atStart,
                  })
                )
              );
              advancePrev(lower, 'det');
              i++;
              continue;
            }
          }
        }
      }

      if (win.length >= 2 && !isProperNounAt(chunks[win[1]])) {
        const nxtLower = normalizeApostrophe(chunks[win[1]].value);
        const nounMatch = resolveWord(nxtLower, opts);
        if (nounMatch && nounMatch.entry.pos === 'noun' && nounMatch.entry.noun) {
          const isPl = nounMatch.engForm === 'pl' || nounMatch.entry.noun.gender === 'pl';
          const gender = nounMatch.entry.noun.gender;
          const nounTarget =
            nounMatch.engForm === 'pl' && nounMatch.entry.noun.plNom
              ? nounMatch.entry.noun.plNom
              : nounMatch.entry.targetStress;

          if (lang === 'ru') {
            const poss = POSS_DETERMINERS[lower];
            if (poss && isRankActive(poss.rank, opts) && (isPl || gender === 'm' || gender === 'f' || gender === 'n')) {
              const agreedDet = isPl ? poss.pl : gender === 'f' ? poss.f : gender === 'n' ? poss.n : poss.m;
              const origSpan = text.slice(chunk.start, chunks[win[1]].end);
              tokens.push(
                maybeApplyForcedCap(
                  buildTargetToken(lang, origSpan, `${lower} ${nounMatch.matchedBase}`, nounMatch.entry, `${agreedDet} ${nounTarget}`, {
                    inflected: true,
                    isPhrase: true,
                    grammarNote: `Agreed (${isPl ? 'plural' : gender === 'f' ? 'fem.' : gender === 'n' ? 'neut.' : 'masc.'})`,
                    atSentenceStart: atStart,
                  })
                )
              );
              if (!isPrepBefore) {
                subject = isPl ? '3pl' : gender === 'f' ? '3sg_f' : gender === 'n' ? '3sg_n' : '3sg_m';
              }
              advancePrev(nxtLower, 'noun');
              i = win[1] + 1;
              continue;
            }
          } else {
            const poss = ES_POSS_DETERMINERS[lower];
            if (poss && isRankActive(poss.rank, opts) && (isPl || gender === 'm' || gender === 'f')) {
              const agreedDet = isPl
                ? gender === 'f'
                  ? poss.fPl || poss.pl
                  : poss.mPl || poss.pl
                : gender === 'f'
                  ? poss.f || poss.sg
                  : poss.sg;
              const origSpan = text.slice(chunk.start, chunks[win[1]].end);
              tokens.push(
                maybeApplyForcedCap(
                  buildTargetToken(lang, origSpan, `${lower} ${nounMatch.matchedBase}`, nounMatch.entry, `${agreedDet} ${nounTarget}`, {
                    inflected: true,
                    isPhrase: true,
                    grammarNote: `Agreed (${isPl ? 'plural' : gender === 'f' ? 'fem.' : 'masc.'})`,
                    atSentenceStart: atStart,
                  })
                )
              );
              advancePrev(nxtLower, 'noun');
              i = win[1] + 1;
              continue;
            }
          }

          const adjMatch = resolveWord(lower, opts);
          if (adjMatch && adjMatch.entry.pos === 'adj' && adjMatch.entry.adj && adjMatch.engForm === 'base') {
            const agreedAdj = agreeAdjGender(lang, adjMatch.entry, gender, isPl);
            const origSpan = text.slice(chunk.start, chunks[win[1]].end);
            const combined = lang === 'es' ? `${nounTarget} ${agreedAdj}` : `${agreedAdj} ${nounTarget}`;
            tokens.push(
              maybeApplyForcedCap(
                buildTargetToken(lang, origSpan, `${adjMatch.matchedBase} ${nounMatch.matchedBase}`, nounMatch.entry, combined, {
                  inflected: true,
                  isPhrase: true,
                  grammarNote: `Agreed (${isPl ? 'plural' : gender === 'f' ? 'fem.' : gender === 'n' ? 'neut.' : 'masc.'})`,
                  atSentenceStart: atStart,
                })
              )
            );
            if (!isPrepBefore) {
              subject = isPl ? '3pl' : gender === 'f' ? '3sg_f' : gender === 'n' ? '3sg_n' : '3sg_m';
            }
            advancePrev(nxtLower, 'noun');
            i = win[1] + 1;
            continue;
          }
        } else if (lang === 'ru' && lower in POSS_DETERMINERS && looksLikeEnglishPlural(nxtLower)) {
          // Agree possessive determiner to plural even when the English plural noun is not in the pack (e.g. "my shoelaces" -> "мои́ shoelaces")
          const poss = POSS_DETERMINERS[lower];
          if (isRankActive(poss.rank, opts)) {
            const syn = makeSyntheticEntry(lang, poss.pl, poss.gloss, poss.rank, lower, 'det');
            tokens.push(
              maybeApplyForcedCap(
                buildTargetToken(lang, origWord, lower, syn, poss.pl, {
                  inflected: true,
                  isPhrase: false,
                  grammarNote: 'Agreed (plural)',
                  atSentenceStart: atStart,
                })
              )
            );
            advancePrev(lower, 'det');
            i++;
            continue;
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 6. Contractions (skip proper possessives like "Alice's" / "Carl's")
    // ------------------------------------------------------------------
    if (lower.includes("'")) {
      const rawContr = opts.usePhrases ? contractionMap[lower] : undefined;
      if (rawContr && isRankActive(rawContr.rank, opts)) {
        let contrTarget = 'targetStress' in rawContr ? rawContr.targetStress : rawContr.target;
        let contrNote = rawContr.note;
        let isConditionalBy = false;
        if (lang === 'ru') {
          // Disambiguate "'d" = "had" vs conditional "would" ("we'd both been", "she'd look")
          if (lower in D_CONTRACTION_HAD_PRON) {
            if (hasFollowingParticiple(i)) {
              contrTarget = D_CONTRACTION_HAD_PRON[lower];
              contrNote = 'Contraction (had)';
            } else {
              isConditionalBy = true;
            }
          } else if (lower === "wasn't") {
            contrTarget =
              subject === '3sg_f' ? 'не была́' : subject === '3sg_n' ? 'не бы́ло' : 'не был';
          } else if (lower === "couldn't") {
            contrTarget =
              subject === '1pl' || subject === '2pl' || subject === '3pl'
                ? 'не могли́'
                : subject === '3sg_f'
                  ? 'не могла́'
                  : subject === '3sg_n'
                    ? 'не могло́'
                    : 'не мог';
          } else if (lower === "can't") {
            contrTarget =
              subject === '1sg'
                ? 'не могу́'
                : subject === '1pl'
                  ? 'не мо́жем'
                  : subject === '2pl'
                    ? 'не мо́жете'
                    : subject === '3pl'
                      ? 'не мо́гут'
                      : 'не мо́жет';
          } else if (lower === "won't") {
            contrTarget =
              subject === '1sg'
                ? 'не бу́ду'
                : subject === '1pl'
                  ? 'не бу́дем'
                  : subject === '2pl'
                    ? 'не бу́дете'
                    : subject === '3pl'
                      ? 'не бу́дут'
                      : 'не бу́дет';
          }
        }
        const syn = makeSyntheticEntry(lang, contrTarget, rawContr.gloss, rawContr.rank, lower, 'pron');
        tokens.push(
          maybeApplyForcedCap(
            buildTargetToken(lang, origWord, lower, syn, contrTarget, {
              inflected: true,
              isPhrase: true,
              grammarNote: contrNote,
              atSentenceStart: atStart,
            })
          )
        );
        subject = detectSubjectCue(lower, subject, false);
        pastAuxCue = lower === "didn't" || isConditionalBy;
        toInfCue = false;
        advancePrev(lower, 'pron');
        i++;
        continue;
      }
      tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
      subject = detectSubjectCue(lower, subject, proper);
      toInfCue = false;
      advancePrev(lower, '');
      i++;
      continue;
    }

    // Skip mid-sentence proper nouns
    if (proper) {
      tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
      subject = '3sg_m';
      pastAuxCue = false;
      toInfCue = false;
      advancePrev(lower, 'noun');
      i++;
      continue;
    }

    // ------------------------------------------------------------------
    // 7. Single-word resolution + morphological inflection
    // ------------------------------------------------------------------
    const resolved = resolveWord(lower, opts);
    if (!resolved) {
      tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
      if (!isPrepBefore && looksLikeEnglishPlural(lower) && (prevState.pos === 'det' || prevState.pos === 'adj' || prevLower === 'the' || prevLower === 'those' || prevLower === 'these' || prevLower === 'many' || prevLower === 'some' || prevLower === 'several' || prevLower === 'all' || prevLower === 'both' || prevLower === 'my' || prevLower === 'your' || prevLower === 'his' || prevLower === 'her' || prevLower === 'our' || prevLower === 'their')) {
        subject = '3pl';
      } else {
        subject = detectSubjectCue(lower, subject, false);
      }
      if (lower === 'to') {
        toInfCue = true;
      } else if (!(MID_ADVERBS.has(lower) || lower === 'not' || lower.endsWith('ly'))) {
        toInfCue = false;
      }
      if (!MID_ADVERBS.has(lower) && !SUBJECT_PRONS.has(lower)) {
        pastAuxCue = false;
      }
      advancePrev(lower, '');
      i++;
      continue;
    }

    const { entry, matchedBase, inflected, engForm } = resolved;
    const afterCausativeObj = OBJECT_PRONS.has(prevLower) && CAUSATIVE_VERBS.has(prev2Lower);

    // Symmetric POS guards for English noun/verb homographs ("could light", "didn't dream",
    // "how to work", "a full night's rest", "Great show", "the use of")
    if (lang === 'ru' && opts.usePhrases) {
      const inStrictVerbContext =
        MODALS.has(prevLower) ||
        prevLower === "don't" ||
        prevLower === "doesn't" ||
        prevLower === "didn't" ||
        (prevLower === 'to' && TO_VERB_PRECEDERS.has(prev2Lower));
      if (entry.pos === 'noun' && inStrictVerbContext) {
        tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
        pastAuxCue = false;
        toInfCue = false;
        advancePrev(lower, 'verb');
        i++;
        continue;
      }
      const inStrictNounContext =
        !afterCausativeObj &&
        (ARTICLES.has(prevLower) ||
          prevLower === 'my' ||
          prevLower === 'your' ||
          prevLower === 'his' ||
          prevLower === 'its' ||
          prevLower === 'our' ||
          prevLower === 'their' ||
          prevLower.endsWith("'s") ||
          (prevState.pos === 'adj' && !QUANTIFIER_OR_PRED_ADJ.has(prevLower)));
      if (
        entry.pos === 'verb' &&
        (engForm === 'base' || (engForm === 'ing' && ARTICLES.has(prevLower))) &&
        inStrictNounContext
      ) {
        tokens.push(maybeApplyForcedCap({ kind: 'text', value: origWord }));
        pastAuxCue = false;
        toInfCue = false;
        advancePrev(lower, 'noun');
        i++;
        continue;
      }
    }

    let targetStressOverride: string | null = null;
    let grammarNote: string | undefined;

    if (opts.includeInflections) {
      const afterToOrModal = prevLower === 'to' || toInfCue || MODALS.has(prevLower) || afterCausativeObj;
      if (lang === 'ru' && lower === 'be') {
        // Bare English "be" is infinitive (or imperative at sentence start) — never present "есть"
        if (atStart && entry.verb?.kind === 'ru' && entry.verb.impSg) {
          targetStressOverride = entry.verb.impSg;
          grammarNote = 'Imperative';
        }
      } else if (lang === 'ru' && lower === 'were') {
        const isSubjunctiveSg = prevLower === 'i' || prevLower === 'he' || prevLower === 'she' || prevLower === 'it';
        targetStressOverride = isSubjunctiveSg ? (subject === '3sg_f' ? 'была́' : subject === '3sg_n' ? 'бы́ло' : 'был') : 'бы́ли';
        grammarNote = isSubjunctiveSg ? 'Past singular' : 'Past plural';
      } else if (lang === 'ru' && lower === 'was') {
        targetStressOverride = subject === '3sg_f' ? 'была́' : subject === '3sg_n' ? 'бы́ло' : 'был';
        grammarNote = subject === '3sg_f' ? 'Past feminine' : subject === '3sg_n' ? 'Past neuter' : 'Past masculine';
      } else if (entry.pos === 'verb' && entry.verb) {
        const effectiveEngForm: EngForm = engForm === 'base' && (prevLower === "didn't" || pastAuxCue) ? 'past' : engForm;
        const afterContractedBe =
          IS_CONTRACTED_BE.has(prevLower) || (MID_ADVERBS.has(prevLower) && IS_CONTRACTED_BE.has(prev2Lower));
        const isNonFiniteIng = lang === 'ru' && engForm === 'ing' && !afterContractedBe;
        if (isNonFiniteIng) {
          // Keep infinitive for English gerunds & participial "-ing" ("about killing", "but killing", "looking up", "tired of sitting")
          targetStressOverride = null;
          grammarNote = 'Gerund / participle (infinitive)';
        } else if (
          lang === 'ru' &&
          effectiveEngForm === 'base' &&
          (atStart || prevLower === 'please') &&
          !AUX_VERBS.has(lower) &&
          !afterToOrModal &&
          entry.verb.kind === 'ru' &&
          entry.verb.impSg
        ) {
          targetStressOverride = entry.verb.impSg;
          grammarNote = 'Imperative';
        } else {
          const conj = pickVerbForm(entry.verb, effectiveEngForm, subject, afterToOrModal);
          if (conj) {
            targetStressOverride = conj.form;
            grammarNote = conj.note;
          }
        }
        pastAuxCue = false;
        toInfCue = false;
      } else if (entry.pos === 'noun' && entry.noun && engForm === 'pl' && entry.noun.plNom) {
        targetStressOverride = entry.noun.plNom;
        grammarNote = 'Plural';
      } else if (entry.pos === 'adj' && entry.adj && engForm === 'comp' && entry.adj.comp) {
        targetStressOverride = entry.adj.comp;
        grammarNote = 'Comparative';
      }
    }

    tokens.push(
      maybeApplyForcedCap(
        buildTargetToken(lang, origWord, matchedBase, entry, targetStressOverride, {
          inflected: inflected || Boolean(targetStressOverride),
          grammarNote,
          atSentenceStart: atStart,
        })
      )
    );

    if (entry.pos === 'noun' && entry.noun && !isPrepBefore) {
      const isPl = engForm === 'pl' || entry.noun.gender === 'pl';
      subject = isPl
        ? '3pl'
        : entry.noun.gender === 'f'
          ? '3sg_f'
          : entry.noun.gender === 'n'
            ? '3sg_n'
            : '3sg_m';
    } else {
      subject = detectSubjectCue(lower, subject, false);
    }
    if (lower === 'would' && lang === 'ru') {
      pastAuxCue = true;
    } else if (entry.pos !== 'adv' && !MID_ADVERBS.has(lower) && !SUBJECT_PRONS.has(lower)) {
      pastAuxCue = false;
    }
    if (entry.pos !== 'adv' && !MID_ADVERBS.has(lower) && lower !== 'not') {
      toInfCue = false;
    }
    advancePrev(lower, entry.pos);
    i++;
  }

  return tokens;
}

/** Check whether the end of a text run closes a sentence. */
export function endsSentence(text: string, fallback: boolean): boolean {
  let j = text.length - 1;
  while (j >= 0) {
    const ch = text[j];
    if (
      ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' ||
      ch === '"' || ch === '”' || ch === "'" || ch === '’' || ch === ')' || ch === ']'
    ) {
      j--;
      continue;
    }
    return ch === '.' || ch === '!' || ch === '?' || ch === ':' || ch === '…';
  }
  return fallback;
}

const WORD_COUNT_RE = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;

/**
 * Compute coverage & word occurrence stats across chapters using the current WeaveOptions.
 */
export function computeBookStats(chapters: BookChapter[], opts: WeaveOptions): BookVocabStats {
  let totalWords = 0;
  let wovenWords = 0;
  const countsByRank = new Map<number, number>();

  for (const ch of chapters) {
    for (const blk of ch.blocks) {
      let atStart = true;
      for (const run of blk.runs) {
        const toks = weaveText(run.text, opts, atStart);
        atStart = endsSentence(run.text, atStart);
        for (const t of toks) {
          if (t.kind === 'target') {
            const wLen = (t.original.match(WORD_COUNT_RE) || []).length || 1;
            totalWords += wLen;
            wovenWords += wLen;
            countsByRank.set(t.entry.rank, (countsByRank.get(t.entry.rank) ?? 0) + wLen);
          } else {
            const m = t.value.match(WORD_COUNT_RE);
            if (m) totalWords += m.length;
          }
        }
      }
    }
  }

  return {
    totalWords,
    wovenWords,
    coveragePct: totalWords > 0 ? Math.round((wovenWords / totalWords) * 1000) / 10 : 0,
    uniqueRanksUsed: countsByRank.size,
    countsByRank,
  };
}

/**
 * Build a cumulative histogram of how many book words are covered at each rank 1..maxRank,
 * so the 0% -> 100% slider can map any target percentage to a rank cutoff in O(log N).
 */
export function buildCumulativeCoverage(
  countsByRank: Map<number, number>,
  maxRank = Math.max(ACTIVE_DICT.length, VOCAB_BY_RANK.size)
): Uint32Array {
  const cum = new Uint32Array(maxRank + 1);
  let running = 0;
  for (let r = 1; r <= maxRank; r++) {
    running += countsByRank.get(r) ?? 0;
    cum[r] = running;
  }
  return cum;
}

export function rankCutoffForPercent(
  targetPercent: number,
  cum: Uint32Array,
  maxDictRank: number
): number {
  if (targetPercent <= 0) return 0;
  if (targetPercent >= 100) return maxDictRank;
  const maxCovered = cum[cum.length - 1] ?? 0;
  if (maxCovered === 0) {
    return Math.round((targetPercent / 100) * maxDictRank);
  }
  const targetCount = (targetPercent / 100) * maxCovered;
  let lo = 1;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < targetCount) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
