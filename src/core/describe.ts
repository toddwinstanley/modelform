import type { DocChange } from './docChanges';
import { INPUT_OPTION_KEYS, type InputChoice, type InputOptions, type InputType } from './inputs';
import type { Dashboard, Panel } from './schema';
import { parseSpokenNumber } from './speech';
import { TEMPLATE_VERSION, type AppTemplate } from './templates';

/**
 * Describing an app by talking: "I want to track my weight in kilos, my mood out of 5, whether I
 * meditated and how long I slept" becomes a draft with those four fields, and the draft becomes a
 * template (a form and a dashboard charting it) for the usual template preview.
 *
 * The rule describer reads cue words ("in kilos", "out of 5", "whether", "how long", "how many",
 * "which meal, breakfast, lunch or dinner"). Like ruleFill, nothing it does may be wrong: a thing
 * with no cue becomes a number marked `guessed`, and a phrase it can't read is listed in `missed`
 * rather than turned into a field. Talking again refines the draft: new things are added, a thing
 * said again with a cue replaces the field of that name, and "remove meditation" takes one out.
 */

export interface DescribedField {
  /** The metric it records, unique in the draft. */
  key: string;
  title: string;
  type: InputType;
  /** The input's options, without `metric`. */
  options: Omit<InputOptions, 'metric'>;
  /** Its type was a guess: nothing said what kind of thing it is. */
  guessed?: boolean;
  /** The words it came from. */
  said: string;
}

export interface AppDraft {
  title: string;
  /** The title was said ("call it Daily log"), so new fields don't change it. */
  named?: boolean;
  fields: DescribedField[];
  /** Phrases from the last description that weren't understood. */
  missed: string[];
}

/** Turns what was said into a draft, refining `draft` when given. A model describer has this shape too. */
export type AppDescriber = (said: string, draft?: AppDraft) => Promise<AppDraft>;

// Words and phrases.

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const words = (s: string) => s.split(' ').filter(Boolean);

/** A metric or id made from a title: "Sleep quality" → "sleep-quality". */
export const slugOf = (title: string) =>
  title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '') || 'field';

/** A crude stem, so "meditation" names Meditated and "coffees" Coffee. */
function stem(word: string): string {
  let w = word;
  for (const [suffix, add] of [['ations', 'at'], ['ation', 'at'], ['ing', ''], ['ed', ''], ['es', ''], ['s', '']] as const)
    if (w.endsWith(suffix) && w.length - suffix.length >= 3 && !(suffix === 's' && w.endsWith('ss')) && !(suffix === 'es' && !/(?:s|x|z|ch|sh)es$/.test(w))) {
      w = w.slice(0, -suffix.length) + add;
      break;
    }
  return w.length > 3 ? w.replace(/e$/, '') : w;
}

/** Names compared loosely: case, "my"/"the" and word endings don't matter. */
const sameName = (a: string, b: string) => {
  const norm = (s: string) =>
    words(s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ''))
      .filter((w) => !['my', 'the', 'a', 'an'].includes(w))
      .map(stem)
      .join(' ');
  return norm(a) === norm(b);
};

/** Filler a phrase starts with: "okay so I'd like to keep track of …", "also", "an app for …". */
const LEAD =
  /^(?:(?:ok(?:ay)?|so|um+|uh+|er+|well|hey|right|actually|oh|please|and|also|plus|then|i'd|i|we|want|wanna|like|would|need|to|keep|track|tracks|of|log|logs|record|records|let me|let's|lets|can|could|you|make|me|create|build|an|a|app|form|that|for|some|just|be able|able|start|starting|with|add|include)\b\s*)+/;
/** Filler a phrase ends with. */
const TAIL = /\s+(?:(?:a|per|each|every) (?:day|week|night|morning|evening|time)|daily|today|too|as well|please|each time|every time)$/;
/** Phrases that aren't things to track. */
const IGNORE = /^(?:that'?s (?:it|all|everything)|thanks?|thank you|cheers|nothing else|done|i think|that'?s about it|no|nope|yes|yeah|yep|ok(?:ay)?|wait|sorry|oops|hmm+|um+|uh+|actually|right|so|well)$/;
/** What a field's name must not hold: cue words left over mean the phrase wasn't read right. */
const NOT_A_NAME = /\b(?:out of|in|how|whether|if|did|number of|or|and|from|to|scale|rate|count|when|which|what)\b|\d/;

const MEASURE_UNITS: Record<string, string[]> = {
  kg: ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'],
  lb: ['lb', 'lbs', 'pound', 'pounds'],
  g: ['g', 'gram', 'grams'],
  oz: ['oz', 'ounce', 'ounces'],
  km: ['km', 'kms', 'k', 'kilometer', 'kilometers', 'kilometre', 'kilometres'],
  mi: ['mi', 'mile', 'miles'],
  m: ['m', 'meter', 'meters', 'metre', 'metres'],
  cm: ['cm', 'centimeter', 'centimeters', 'centimetre', 'centimetres'],
  in: ['inch', 'inches'],
  L: ['l', 'liter', 'liters', 'litre', 'litres'],
  ml: ['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres'],
  kcal: ['kcal', 'calorie', 'calories', 'cals'],
  '°C': ['celsius', 'degrees celsius', 'degrees'],
  '°F': ['fahrenheit', 'degrees fahrenheit'],
  $: ['dollar', 'dollars', 'bucks'],
  '€': ['euro', 'euros'],
  steps: ['step', 'steps'],
  reps: ['rep', 'reps', 'repetitions'],
  bpm: ['bpm', 'beats per minute'],
  '%': ['percent', 'per cent', 'percentage'],
};
/** Units in tenths: a weight or a distance is said as 72.5. */
const DECIMAL_UNITS = new Set(['kg', 'lb', 'km', 'mi', 'L', '°C', '°F', '$', '€']);
/** Units of things counted one by one: "water in glasses" is a counter. */
const COUNT_UNITS = new Set(['glass', 'glasses', 'cup', 'cups', 'can', 'cans', 'bottle', 'bottles', 'pint', 'pints', 'drink', 'drinks', 'serving', 'servings', 'piece', 'pieces', 'time', 'times', 'cigarette', 'cigarettes', 'shot', 'shots', 'portion', 'portions']);
const TIME_UNITS = new Set(['hour', 'hours', 'hr', 'hrs', 'h', 'minute', 'minutes', 'min', 'mins', 'second', 'seconds']);

const measureUnit = (said: string): string | undefined => Object.entries(MEASURE_UNITS).find(([, ws]) => ws.includes(said))?.[0];

/** Nouns for doing words, for a field's title: "how long I slept" is Sleep. */
const ACTIVITY: Record<string, string> = {
  slept: 'Sleep', sleep: 'Sleep', sleeping: 'Sleep',
  ran: 'Running', run: 'Running', running: 'Running',
  read: 'Reading', reading: 'Reading',
  walked: 'Walking', walk: 'Walking', walking: 'Walking',
  meditated: 'Meditation', meditate: 'Meditation', meditating: 'Meditation',
  exercised: 'Exercise', exercise: 'Exercise', exercising: 'Exercise',
  worked: 'Work', work: 'Work', working: 'Work',
  studied: 'Study', study: 'Study', studying: 'Study',
  practised: 'Practice', practiced: 'Practice', practice: 'Practice', practising: 'Practice', practicing: 'Practice',
  swam: 'Swimming', swim: 'Swimming', swimming: 'Swimming',
  cycled: 'Cycling', cycle: 'Cycling', cycling: 'Cycling',
  rode: 'Riding', ride: 'Riding', riding: 'Riding',
  napped: 'Nap', nap: 'Nap', napping: 'Nap',
  played: 'Playing', play: 'Playing', playing: 'Playing',
};

/** A field's title from the words naming it, or null when they don't look like a name. */
function nameOf(text: string): string | null {
  const t = text
    .replace(/^(?:(?:my|the|a|an|some|our|i|i've|i'm|ive|im|spend|spent|spending|on|doing)\s+)+/, '')
    .replace(/\s+(?:i|we)\s+(?:have|had|drink|drank|eat|ate|do|did|take|took|smoke|smoked|get|got|make|made|spend|spent|go|went)$/, '')
    .replace(/\s+my\s+/g, ' ')
    .trim();
  if (!t || words(t).length > 4 || NOT_A_NAME.test(t)) return null;
  return capitalize(t);
}

/** An activity's title: "slept" → Sleep, "played piano" → Playing piano. */
function activityOf(text: string): string | null {
  const name = nameOf(text);
  if (!name) return null;
  const [first, ...rest] = words(name.toLowerCase());
  const noun = ACTIVITY[first];
  return noun ? [noun, ...rest].join(' ') : name;
}

/** A thing's title from a noun phrase, and a counting unit before "of": "glasses of water" → Water, glasses. */
function countedOf(text: string): { title: string; unit?: string } | null {
  const of = /^(?:the\s+)?(\w+)\s+of\s+(.+)$/.exec(text);
  if (of && COUNT_UNITS.has(of[1])) {
    const title = nameOf(of[2]);
    return title ? { title, unit: of[1] } : null;
  }
  const title = nameOf(text);
  return title ? { title } : null;
}

/** A spoken number in a cue: "5", "five", "ten". */
const numberIn = (s: string) => {
  const n = parseSpokenNumber(s);
  return n != null && Number.isFinite(n) ? n : null;
};

type Item = Omit<DescribedField, 'key'>;
type Read = { item: Item } | { title: string } | { remove: string } | { missed: true } | null;

const field = (title: string, type: InputType, options: Item['options'], said: string, guessed?: boolean): Read => ({
  item: { title, type, options, said, ...(guessed && { guessed: true }) },
});

const rangeField = (title: string, min: number, max: number, said: string): Read =>
  max <= 10 && min >= 0 && min < max
    ? field(title, 'input-rating', { min, max }, said)
    : min < max
      ? field(title, 'input-slider', { min, max }, said)
      : { missed: true };

/** One phrase, read: a field, the app's name, a field to remove, or not understood. */
function readPhrase(raw: string, choiceLists: ChoiceList[]): Read {
  let p = raw.trim();
  if (!p || IGNORE.test(p)) return null;

  const named = /^(?:call(?:ed)? it|name it|named|call the app|it'?s called|the app is called|title it|title|titled|the (?:title|name) is|the app'?s (?:title|name) is)\s+(.+)$/.exec(p);
  if (named) return { title: capitalize(named[1]) };

  p = p.replace(/^(?:(?:ok(?:ay)?|so|um+|uh+|well|actually|oh|please|and|also|then|can you|could you|let's|lets)\b[\s,]*)+/, '');
  const remove = /^(remove|drop|delete|forget|lose|get rid of|scrap|take out|no more|without|don'?t (?:track|need|want)|skip|no)\s+(?:the\s+)?(.+?)(?:\s+field)?$/.exec(p);
  if (remove) {
    if (nameOf(remove[2])) return { remove: remove[2] };
    // "no, mood out of 10" corrects a field rather than removing one.
    if (remove[1] !== 'no') return { missed: true };
    p = remove[2];
  }

  p = p.replace(LEAD, '').replace(TAIL, '').trim();
  if (!p || IGNORE.test(p)) return null;
  // A colon left over is a list that ran into something else: "tasting notes: chocolate, fruity, nutty mood out of 5".
  if (p.includes(':')) return { missed: true };

  const marker = /§(\d+)§/.exec(p);
  if (marker) {
    const list = choiceLists[Number(marker[1])];
    const rest = p.replace(marker[0], '').replace(LEAD, '').trim();
    return rest ? { missed: true } : field(list.title, 'input-select', { choices: list.choices, ...(list.multi && { multi: true }) }, raw.trim());
  }

  // The app itself: "a sleep tracker", "my workout log".
  const app = /^(?:my\s+)?(.+?)\s+(tracker|log|diary|journal|app)$/.exec(p);
  if (app && nameOf(app[1])) return { title: capitalize(`${app[1]} ${app[2] === 'app' ? '' : app[2]}`.trim()) };

  let m: RegExpExecArray | null;
  const said = raw.trim();

  // Text: "notes", "a comment", "what I ate".
  if ((m = /^(?:(?:my|the|a|an|some|any)\s+)?(notes?|comments?|journal|diary|thoughts|description|remarks|reflections?)$/.exec(p)))
    return field(capitalize(m[1].replace(/^note$/, 'notes').replace(/^comment$/, 'comments')), 'input-text', {}, said);
  if ((m = /^(?:(\w+)\s+)(notes?|comments?)$/.exec(p)) && nameOf(m[1])) return field(capitalize(`${m[1]} notes`), 'input-text', {}, said);
  if ((m = /^what (?:i|we) (\w+(?: \w+){0,3})$/.exec(p)) && !NOT_A_NAME.test(m[1])) return field(`What I ${m[1]}`, 'input-text', {}, said);

  // Duration: "how long I slept", "time spent reading", "screen time", "sleep in hours".
  if ((m = /^how long (?:(?:did )?(?:i|we) )?(?:(?:have|had|was|were|am) )?(.+)$/.exec(p))) {
    const t = activityOf(m[1]);
    return t ? field(t, 'input-duration', {}, said) : { missed: true };
  }
  if ((m = /^(?:the )?(?:time|hours|minutes) (?:(?:i|we) )?(?:spend|spent|spending|of|on|doing|for)?\s*(.+)$/.exec(p))) {
    const t = activityOf(m[1]);
    return t ? field(t, 'input-duration', {}, said) : { missed: true };
  }
  if ((m = /^(.+?) time$/.exec(p)) && nameOf(m[1])) return field(capitalize(`${nameOf(m[1])!.toLowerCase()} time`), 'input-duration', {}, said);

  // Rating: "mood out of 5", "rate my sleep from 1 to 10", "energy on a scale of 1 to 10".
  if ((m = /^(?:rate\s+(?:how\s+)?)?(.+?)\s+out of\s+(\S+)$/.exec(p))) {
    const t = nameOf(m[1]);
    const max = numberIn(m[2]);
    return t && max != null ? rangeField(t, max > 10 ? 0 : 1, max, said) : { missed: true };
  }
  if (
    (m = /^(?:rate\s+(?:how\s+)?)?(.+?)\s+(?:from|on a scale (?:of|from)|between)\s+(\S+)\s+(?:to|and)\s+(\S+)$/.exec(p)) ||
    ((m = /^(?:rate\s+(?:how\s+)?)?(.+?)\s+(\S+)\s+to\s+(\S+)$/.exec(p)) && numberIn(m[2]) != null)
  ) {
    const t = nameOf(m[1]);
    const min = numberIn(m[2]);
    const max = numberIn(m[3]);
    return t && min != null && max != null ? rangeField(t, min, max, said) : { missed: true };
  }
  if ((m = /^rate (?:how )?(.+)$/.exec(p)) || (m = /^(.+?) rating$/.exec(p))) {
    const t = nameOf(m[1]);
    return t ? field(t, 'input-rating', { min: 1, max: 5 }, said) : { missed: true };
  }

  // Yes or no: "whether I meditated", "did I stretch", "alcohol yes or no".
  if ((m = /^(?:whether|if)\s+(?:or not\s+)?(.+?)(?:\s+or not)?$/.exec(p)) || (m = /^did (?:i|we) (.+?)(?:\s+or not)?$/.exec(p))) {
    const t = nameOf(m[1]);
    return t ? field(t, 'input-toggle', {}, said) : { missed: true };
  }
  if ((m = /^(.+?)\s+(?:yes or no|or not)$/.exec(p))) {
    const t = nameOf(m[1]);
    return t ? field(t, 'input-toggle', {}, said) : { missed: true };
  }

  // A time said as a count: "how many hours I slept", "how many minutes of reading".
  if ((m = /^how many (?:hours|minutes|mins|hrs)\s+(?:(?:of|did|do|have|had|i|we|spent|spend|doing|on)\s+)*(.+)$/.exec(p))) {
    const t = activityOf(m[1]);
    return t ? field(t, 'input-duration', {}, said) : { missed: true };
  }

  // Count: "how many coffees", "count my laps", "the number of glasses of water".
  if ((m = /^how many (.+)$/.exec(p)) || (m = /^count(?:ing)? (?:of |up |how many )?(.+)$/.exec(p)) || (m = /^(?:the )?number of (.+)$/.exec(p)) || (m = /^(.+?) count$/.exec(p))) {
    const c = countedOf(m[1]);
    return c ? field(c.title, 'input-counter', c.unit ? { unit: c.unit } : {}, said) : { missed: true };
  }

  // Date: "the date of my last haircut", "when I last got a haircut".
  if ((m = /^(?:the )?(?:date|day) (?:of|when|i|that)\s+(.+)$/.exec(p)) || (m = /^when (?:(?:did )?(?:i|we) )?(.+)$/.exec(p))) {
    const t = nameOf(m[1]);
    return t ? field(t, 'input-date', {}, said) : { missed: true };
  }

  // An amount with a unit: "weight in kilos", "water in glasses", "sleep in hours".
  if ((m = /^(?:how much\s+)?(.+?)\s+in\s+(.+)$/.exec(p))) {
    const t = nameOf(m[1]);
    const unitSaid = m[2].trim();
    if (!t) return { missed: true };
    if (TIME_UNITS.has(unitSaid)) return field(t, 'input-duration', {}, said);
    if (COUNT_UNITS.has(unitSaid)) return field(t, 'input-counter', { unit: unitSaid }, said);
    const unit = measureUnit(unitSaid) ?? (words(unitSaid).length === 1 && !NOT_A_NAME.test(unitSaid) ? unitSaid : undefined);
    if (!unit) return { missed: true };
    return field(t, 'input-number', { unit, min: 0, ...(DECIMAL_UNITS.has(unit) && { step: 0.1 }) }, said);
  }

  // Things counted out: "glasses of water".
  const counted = countedOf(p);
  if (counted?.unit) return field(counted.title, 'input-counter', { unit: counted.unit }, said);

  // Anything else that reads as a name is an amount, marked guessed.
  const amount = /^how much (.+)$/.exec(p);
  const t = nameOf(amount ? amount[1] : p);
  // A long name with no cue is more likely several things run together ("grind size dose yield").
  return t && words(t).length <= 3 ? field(t, 'input-number', { min: 0 }, said, true) : { missed: true };
}

// Splitting what was said into phrases.

/** One-word choices, the last after "or": "breakfast, lunch or dinner", "run ride or swim". */
const ITEM = String.raw`(?!(?:and|or|not|nothing|i|it|we|my|the|a|an|any|all|pick|choose)\b)[\p{L}][\p{L}'-]*`;
const LIST = String.raw`${ITEM}(?:,?\s+(?:or\s+)?${ITEM})*?,?\s+or\s+${ITEM}`;
/** A word of a choice list's name: not a joining word, a cue or "my". */
const NAME_WORD = String.raw`(?!(?:and|or|not|nor|of|in|out|to|from|with|for|on|at|by|is|was|are|i|it|we|my|the|a|an|any|pick|choose|select|one|some|all|either|which|what|that|this|how|whether|if|did|call|name)\b)[\p{L}][\p{L}'-]*`;
/** A choice of up to three words: "dark chocolate". */
const CITEM = String.raw`${ITEM}(?:\s+${ITEM}){0,2}`;
/** Choices with commas or a last "or"/"and": "chocolate, fruity or nutty", "headache, nausea, fatigue". */
const CLIST = String.raw`(?:${CITEM}(?:\s*,\s*${CITEM})*,?\s+(?:or|and)\s+${ITEM}|${CITEM}(?:\s*,\s*${CITEM}){2,})`;
/** Cues that more than one choice can be picked. */
const MULTI_CUE = String.raw`(?:any of|pick any(?: of)?|choose any(?: of)?|select any(?: of)?|one or more of|some of|any combination of|multiple choice(?: of)?|multi-?select(?: of)?|check all that apply(?: of)?)`;
const ONE_CUE = String.raw`(?:either|one of|pick one(?: of)?|choose one(?: of)?)`;
const MULTI_TAIL = String.raw`(?:,?\s+(?:any|all) (?:that|which|of which) appl(?:y|ies)|,?\s+pick any|,?\s+as many as apply|,?\s+(?:or|and) more|,?\s+(?:any|all) of them)`;
/**
 * A named choice list said with a colon or a cue, the name up to three words: "tasting notes: chocolate,
 * fruity or nutty", "symptoms, any of headache, nausea or fatigue", "flavors: …, all that apply". It ends
 * where the phrase does, so a list running into the next thing is left alone.
 */
const NAMED_LIST = new RegExp(
  String.raw`((?:which|what)\s+(?:kind of\s+|type of\s+|sort of\s+)?)?(${NAME_WORD}(?:\s+${NAME_WORD}){0,2})(?:\s+(?:is|was|are))?(\s*:)?,?\s*(?:(${MULTI_CUE})|(${ONE_CUE}))?[:,]?\s+(${CLIST})(${MULTI_TAIL})?(?=\s*(?:[,.;!?]|$)|\s+(?:and|then|also|plus|with)\s)`,
  'gu',
);
/** A choice list and the name before it: "which meal …", "the type of workout …", "meal, either …", "meal: …". */
const CHOICE_LIST = new RegExp(
  String.raw`(?:(?:which|what)\s+(?:kind of\s+|type of\s+|sort of\s+)?(${ITEM})(?:\s+(?:it|i|we)\s+(?:was|had|did|do|have|ate|took|used|played))?|(?:the\s+)?(?:type|kind|sort)\s+of\s+(${ITEM})(?:\s+(?:it|i|we)\s+(?:was|did|had|do))?|(${ITEM})(?:\s+(?:is|was|as))?,?\s+(?:either|one of)|(${ITEM}):)[,:]?\s+(${LIST})\b`,
  'gu',
);

/** A word that ends an amount ("5", "five", "kilos"), after which "my" starts something new. */
const endsAmount = (w: string) =>
  /^\d/.test(w) || numberIn(w) != null || COUNT_UNITS.has(w) || TIME_UNITS.has(w) || Object.values(MEASURE_UNITS).some((ws) => ws.includes(w));

/**
 * Whether the words before `i` end a scale or a unit ("… out of five", "… 1 to 5", "… in grams"),
 * after which, said without a pause, the next thing starts: "dose in grams yield in grams".
 */
function endsQualifier(ws: string[], i: number): boolean {
  const [a, b, c] = [ws[i - 3], ws[i - 2], ws[i - 1]];
  if (numberIn(c) != null) return (a === 'out' && b === 'of') || (b === 'to' && numberIn(a) != null);
  return b === 'in' && i >= 3 && (measureUnit(c) != null || TIME_UNITS.has(c) || COUNT_UNITS.has(c));
}
/** Words that carry on a scale or unit rather than start something new. */
const CONTINUES = new Set(['or', 'and', 'per', 'a', 'each', 'every', 'daily', 'too', 'please', 'today', 'as', 'of']);
/** A phrase that's only a scale or unit, said after a pause: it belongs to the phrase before. */
const QUALIFIER_ONLY = /^(?:out of \S+|(?:(?:from|on a scale (?:of|from)|between) )?\S+ to \S+|in \S+)$/;
const qualifierOnly = (p: string) => {
  if (!QUALIFIER_ONLY.test(p)) return false;
  const ws = words(p);
  if (ws[0] === 'in') return ws.length === 2 && (measureUnit(ws[1]) != null || TIME_UNITS.has(ws[1]) || COUNT_UNITS.has(ws[1]));
  if (ws[0] === 'out') return numberIn(ws[2]) != null;
  return numberIn(ws[ws.length - 1]) != null && numberIn(ws[ws.length - 3]) != null;
};

/** Words a new phrase starts with when nothing separates it: "weight in kilos my mood out of 5". */
function splitAtStarts(piece: string): string[] {
  const ws = words(piece);
  const out: string[][] = [[]];
  const NO_SPLIT_AFTER = new Set(['of', 'in', 'to', 'for', 'on', 'with', 'at', 'about', 'from', 'did', 'when', 'last', 'rate', 'count', 'track', 'log', 'record', 'whether', 'if', 'many', 'much', 'long', 'the', 'a', 'an', 'i', 'keep', 'how', 'and', 'spent', 'spend', 'add', 'include', 'put', 'also', 'plus', 'make', 'change', 'remove', 'delete']);
  ws.forEach((w, i) => {
    const prev = ws[i - 1];
    const next = ws[i + 1];
    const starts =
      i > 0 &&
      !NO_SPLIT_AFTER.has(prev) &&
      (w === 'whether' ||
        (w === 'how' && ['long', 'many', 'much'].includes(next)) ||
        (w === 'did' && next === 'i') ||
        (w === 'my' && endsAmount(prev)) ||
        (endsQualifier(ws, i) && !CONTINUES.has(w)));
    if (starts) out.push([]);
    out[out.length - 1].push(w);
  });
  return out.map((p) => p.join(' ')).filter(Boolean);
}

/** A choice list said, set aside while the rest is split into phrases. */
interface ChoiceList {
  title: string;
  choices: InputChoice[];
  /** More than one can be picked. */
  multi?: boolean;
}

/** The choices of a list said: "chocolate, fruity or nutty", each once. */
function choicesOf(list: string): InputChoice[] {
  // With commas, a choice can be a few words ("dark chocolate"); without, each word is one ("run ride or swim").
  const parts = /,|\sand\s/.test(list) ? list.split(/\s*,\s*(?:(?:or|and)\s+)?|\s+(?:or|and)\s+/) : list.split(/\s+(?:or\s+)?/);
  const labels = [...new Set(parts.map((s) => s.trim()).filter((s) => s && s !== 'or' && s !== 'and'))];
  const used = new Set<string>();
  return labels.map((l) => {
    let value = slugOf(l);
    for (let n = 2; used.has(value); n++) value = `${slugOf(l)}-${n}`;
    used.add(value);
    return { label: capitalize(l), value };
  });
}

/** Words a choice list's name can't start with: what led up to it ("I want to track tasting notes: …"). */
const LEAD_WORDS = new Set(['track', 'tracks', 'log', 'logs', 'record', 'records', 'keep', 'want', 'wanna', 'like', 'need', 'also', 'plus', 'then', 'so', 'okay', 'ok', 'well', 'add', 'include', 'just', 'please']);

/** What was said, as phrases (each one thing), with choice lists set aside. */
function phrasesOf(said: string): { phrases: string[]; lists: ChoiceList[] } {
  const lists: ChoiceList[] = [];
  const text = said
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”"]/g, '')
    .replace(/\s+/g, ' ')
    // "out of 5 stars", "1-5": the same scales said another way.
    .replace(/\b(out of \S+) (?:stars?|points?)\b/g, '$1')
    .replace(/(?<![\w.-])(\d+)\s*[-–]\s*(\d+)(?![\w.-])/g, 'from $1 to $2')
    .replace(NAMED_LIST, (all, which: string | undefined, name: string, colon: string | undefined, multi: string | undefined, one: string | undefined, list: string, tail: string | undefined) => {
      // A colon, a cue or "which" says it's a list, and so do choices ending "… or c" after a comma: things to
      // track are listed with "and", choices with "or" ("tasting notes, chocolate, fruity or nutty").
      const choicesSaid = !which && !colon && !multi && !one && !tail && all.includes(`${name},`) && /\sor\s+\S+$/.test(list) && list.includes(',');
      if (!which && !colon && !multi && !one && !tail && !choicesSaid) return all;
      // After "which" alone, a comma has to end the name ("which coffee beans, …"); otherwise the older read below
      // finds where it ends ("which meal breakfast lunch or dinner").
      if (which && !colon && !multi && !one && !tail && !all.includes(`${name},`)) return all;
      const ws = words(name);
      const lead: string[] = [];
      while (ws.length > 1 && (LEAD_WORDS.has(ws[0]) || numberIn(ws[0]) != null)) lead.push(ws.shift()!);
      lists.push({ title: capitalize(ws.join(' ')), choices: choicesOf(list), ...((multi || tail) && { multi: true }) });
      return `${lead.join(' ')} , §${lists.length - 1}§ , `;
    })
    .replace(CHOICE_LIST, (_all, a, b, c, d, list: string) => {
      lists.push({ title: capitalize(a ?? b ?? c ?? d), choices: choicesOf(list) });
      return ` , §${lists.length - 1}§ , `;
    });
  const phrases = text
    .split(/[,.;!?]+|\s(?:and|also|plus|then|as well as|with|including)\s/)
    .flatMap((piece) => splitAtStarts(piece.trim()))
    .map((p) => p.trim())
    .filter(Boolean)
    .reduce<string[]>((out, p) => {
      if (out.length && qualifierOnly(p)) out[out.length - 1] += ` ${p}`;
      else out.push(p);
      return out;
    }, []);
  return { phrases, lists };
}

// Drafts.

export const emptyDraft = (): AppDraft => ({ title: 'New app', fields: [], missed: [] });

/** The app's title from its fields: "Weight", "Weight & mood", "Weight, mood & more". */
function titleFor(fields: DescribedField[]): string {
  const names = fields.map((f, i) => (i === 0 ? f.title : f.title.toLowerCase()));
  if (!names.length) return 'New app';
  if (names.length <= 2) return names.join(' & ');
  return `${names[0]}, ${names[1]} & more`;
}

const uniqueKey = (base: string, taken: Set<string>) => {
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}-${n}`;
  return key;
};

/**
 * What was said as a draft, refining `draft` when given: new things are added, a thing said again
 * replaces the field of that name (unless it was only a guess, which never replaces a field with a
 * known type), and "remove X" takes the field called X out. `missed` lists what wasn't understood
 * this time.
 */
export function describeApp(said: string, draft: AppDraft = emptyDraft()): AppDraft {
  const { phrases, lists } = phrasesOf(said);
  const fields = draft.fields.map((f) => ({ ...f }));
  const missed: string[] = [];
  let title = draft.title;
  let named = draft.named;
  for (const p of phrases) {
    const read = readPhrase(p, lists);
    if (!read) continue;
    if ('missed' in read) missed.push(p.trim().replace(/§(\d+)§/g, (_m, i) => lists[Number(i)].title.toLowerCase()));
    else if ('title' in read) {
      title = read.title;
      named = true;
    } else if ('remove' in read) {
      const i = fields.findIndex((f) => sameName(f.title, read.remove));
      if (i >= 0) fields.splice(i, 1);
      else missed.push(p.trim());
    } else {
      const i = fields.findIndex((f) => sameName(f.title, read.item.title));
      if (i < 0) fields.push({ ...read.item, key: uniqueKey(slugOf(read.item.title), new Set(fields.map((f) => f.key))) });
      else if (!read.item.guessed || fields[i].guessed) fields[i] = { ...read.item, key: fields[i].key };
    }
  }
  return { title: named ? title : titleFor(fields), ...(named && { named }), fields, missed };
}

/** The rule describer. */
export const ruleDescriber: AppDescriber = async (said, draft) => describeApp(said, draft);

/** Options each type starts with when a field's type is changed in the preview. */
const TYPE_DEFAULTS: Partial<Record<InputType, Item['options']>> = {
  'input-rating': { min: 1, max: 5 },
  'input-slider': { min: 0, max: 10 },
  'input-number': { min: 0 },
};

/**
 * The field as another type, keeping the options that type reads (a unit stays with a number) and
 * giving it the ones it needs. It is no longer a guess. A select needs choices, so it keeps them
 * only if it had some.
 */
export function retypeField(f: DescribedField, type: InputType): DescribedField {
  const keys = new Set<string>(INPUT_OPTION_KEYS[type]);
  const kept = Object.fromEntries(Object.entries(f.options).filter(([k]) => keys.has(k)));
  // A rating's 1-to-5 means nothing to a number.
  const fromRange = (f.type === 'input-rating' || f.type === 'input-slider') !== (type === 'input-rating' || type === 'input-slider');
  if (fromRange) {
    delete kept.min;
    delete kept.max;
  }
  return { key: f.key, title: f.title, type, said: f.said, options: { ...TYPE_DEFAULTS[type], ...kept } };
}

/** Words the recognizer should expect when describing an app. */
export const DESCRIBE_HINTS = [
  'out of', 'whether', 'how long', 'how many', 'how much', 'notes', 'yes or no', 'which', 'either',
  'kilos', 'pounds', 'miles', 'kilometres', 'glasses', 'cups', 'hours', 'minutes', 'remove', 'call it', 'any of', 'all that apply',
];

// Drafts as templates.

const LOCAL = { type: 'modelform-local' };
const CHARTED: InputType[] = ['input-number', 'input-slider', 'input-rating', 'input-duration'];

/** What a chart needs to know about a field. */
type Charted = Pick<DescribedField, 'key' | 'title' | 'type' | 'options'>;

const unitOf = (f: Charted) => (f.type === 'input-duration' ? 's' : f.options.unit ? `suffix: ${f.options.unit}` : undefined);

/** A line over time of an amount, rating or time: averaged per `bucket` when given, and a rating always per day. */
function lineChart(f: Charted, bucket?: string): Panel {
  const range = f.type === 'input-rating' || f.type === 'input-slider';
  const unit = unitOf(f);
  const per = bucket ?? (range ? '1d' : undefined);
  return {
    id: 0,
    type: 'timeseries',
    title: f.title,
    gridPos: { x: 0, y: 0, w: 24, h: 7 },
    datasource: LOCAL,
    targets: [{ refId: 'A', metric: f.key, alias: f.title, ...(per && { aggregate: 'avg', bucket: per, fillZero: false }) }],
    fieldConfig: { defaults: { ...(unit && { unit }), ...(range && { min: f.options.min, max: f.options.max }) } },
  } as Panel;
}

/** Bars of totals per `bucket`: counts a day, yes/no days a week. */
function barChart(title: string, fields: Charted[], bucket: string): Panel {
  return {
    id: 0,
    type: 'barchart',
    title,
    gridPos: { x: 0, y: 0, w: 24, h: 7 },
    datasource: LOCAL,
    targets: fields.map((f, i) => ({ refId: String.fromCharCode(65 + i), metric: f.key, alias: f.title, aggregate: 'sum', bucket })),
    fieldConfig: { defaults: { min: 0, decimals: 0 } },
  } as Panel;
}

/**
 * The draft as a template: one form with its fields, one under another, and a dashboard charting
 * them (a line over time for amounts, ratings and times; today's total and a bar a day for counts;
 * days a week for yes/no things), with a tab for each. No dashboard when there's nothing to chart.
 */
export function draftTemplate(draft: AppDraft): AppTemplate {
  const formId = slugOf(draft.title) === 'field' ? 'log' : slugOf(draft.title);
  const form: Dashboard = {
    kind: 'form',
    title: draft.title,
    panels: draft.fields.map((f, i) => ({
      id: i + 1,
      type: f.type,
      title: f.title,
      gridPos: { x: 0, y: i * 3, w: 24, h: 3 },
      options: { metric: f.key, ...f.options },
    })),
  };

  const stats: Panel[] = [];
  const charts: Panel[] = [];
  for (const f of draft.fields) {
    if (CHARTED.includes(f.type)) charts.push(lineChart(f));
    else if (f.type === 'input-counter') {
      stats.push({
        id: 0,
        type: 'stat',
        title: `${f.title} today`,
        gridPos: { x: 0, y: 0, w: 12, h: 4 },
        datasource: LOCAL,
        targets: [{ refId: 'A', metric: f.key, aggregate: 'sum', bucket: '1d' }],
        fieldConfig: { defaults: { ...(unitOf(f) && { unit: unitOf(f) }), decimals: 0 } },
        options: { reduceOptions: { calcs: ['lastNotNull'] } },
      } as Panel);
      charts.push(barChart(`${f.title} per day`, [f], '1d'));
    }
  }
  const toggles = draft.fields.filter((f) => f.type === 'input-toggle');
  if (toggles.length) charts.push(barChart('Days per week', toggles, '1w'));

  // Stats two to a row (a lone last one full width), then the charts.
  const panels: Panel[] = [];
  let y = 0;
  stats.forEach((p, i) => {
    const alone = i === stats.length - 1 && i % 2 === 0;
    panels.push({ ...p, gridPos: { x: alone ? 0 : (i % 2) * 12, y, w: alone ? 24 : 12, h: 4 } });
    if (i % 2 === 1 || alone) y += 4;
  });
  for (const p of charts) {
    panels.push({ ...p, gridPos: { ...p.gridPos!, y } });
    y += 7;
  }
  panels.forEach((p, i) => (p.id = i + 1));

  const chartsId = formId === 'charts' ? 'charts-2' : 'charts';
  const documents: AppTemplate['documents'] = [{ kind: 'form', id: formId, dashboard: form }];
  const tabs: AppTemplate['tabs'] = [{ id: formId, title: draft.title, icon: 'edit', screen: { type: 'forms', forms: [formId] } }];
  if (panels.length) {
    documents.push({ kind: 'dashboard', id: chartsId, dashboard: { kind: 'dashboard', title: 'Charts', time: { from: 'now-30d', to: 'now' }, panels } });
    tabs.push({ id: chartsId, title: 'Charts', icon: 'chart', screen: { type: 'dashboard', dashboard: chartsId } });
  }
  return {
    $modelform: 'template',
    version: TEMPLATE_VERSION,
    title: draft.title,
    description: '',
    documents,
    tabs,
    metrics: draft.fields.map((f) => f.key),
  };
}

// Editing an app by talking.

/** A field of the app (on any of its forms), for charts a dashboard edit adds. */
export interface AppField {
  metric: string;
  title: string;
  type: InputType;
  options?: Omit<InputOptions, 'metric'>;
}

export interface EditRead {
  /** For applyChanges, in the order said. Fields are named by their key (metric). */
  changes: DocChange[];
  /** Phrases that weren't understood, or that name nothing in the document. */
  missed: string[];
  /** Keys of fields added with a guessed type ("add stretching"), for the review to point out. */
  guessed: string[];
}

/**
 * Reads what was said as changes to one form or dashboard. `appFields` are the fields of the app's
 * forms, which "add a chart of weight" on a dashboard is about. A model describer has this shape too.
 */
export type EditDescriber = (doc: Dashboard, kind: 'form' | 'dashboard', said: string, appFields?: AppField[]) => Promise<EditRead>;

/** What a type is called when changing a field to it: "make coffee a count". */
const TYPE_WORDS: [RegExp, InputType, Partial<InputOptions>?][] = [
  [/^(?:number|amount|figure)$/, 'input-number'],
  [/^(?:rating|score out of 5)$/, 'input-rating'],
  [/^slider$/, 'input-slider'],
  [/^(?:check ?box|tick ?box)$/, 'input-toggle', { display: 'checkbox' }],
  [/^(?:yes or no|yes no|toggle|switch|yes\/no)$/, 'input-toggle'],
  [/^(?:count|counter|tally)$/, 'input-counter'],
  [/^(?:text|note|notes|text field|comment)$/, 'input-text'],
  [/^date$/, 'input-date'],
  [/^(?:duration|time|timer|length of time)$/, 'input-duration'],
  [/^(?:multi-?select|multiple choice|multi choice|checklist|pick any|pick many|multi-?pick)$/, 'input-select', { multi: true }],
  [/^(?:single choice|single select|pick one|one choice)$/, 'input-select', { multi: undefined }],
  [/^(?:choice|list|dropdown|pick list|select)$/, 'input-select'],
];

/** Any of the type words, for finding one at the end of a phrase. */
const TYPE_WORD_ALT = TYPE_WORDS.map(([re]) => re.source.replace(/^\^|\$$/g, '')).join('|');

/** Options a phrase's cue sets on a field of the same type: a new range, unit or choices, never its other settings. */
const CUE_KEYS: Partial<Record<InputType, (keyof InputOptions)[]>> = {
  'input-number': ['unit'],
  'input-rating': ['min', 'max'],
  'input-slider': ['min', 'max'],
  'input-counter': ['unit'],
  'input-select': ['choices', 'multi'],
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Lead-in words an edit starts with: "okay can you", "I'd like to". */
const EDIT_LEAD = /^(?:(?:ok(?:ay)?|so|um+|uh+|er+|well|actually|oh|please|and|also|then|can you|could you|would you|let's|lets|i want to|i'd like to|i'd like|i want|i need to|we need to)\b[\s,]*)+/;

/**
 * Changes to a form (and charts to a dashboard) from what was said: "add a notes field", "remove
 * meditation", "rename mood to energy", "make mood out of 10", "weight in pounds", "make coffee a
 * count", "add snack to meal", "move sleep to the top", and on a dashboard "add a chart of weight".
 * Names are the document's own fields, compared loosely as describeApp compares them, and "it" is
 * the field named last. Like describeApp, nothing it does may be wrong: a phrase naming no field,
 * or more than one, is missed rather than guessed.
 */
export function describeEdit(doc: Dashboard, kind: 'form' | 'dashboard', said: string, appFields: AppField[] = []): EditRead {
  const panels = doc.panels ?? [];
  // Fields as they will be after the changes so far, so "add notes and move it to the top" works.
  const fields: AppField[] = panels.flatMap((p) =>
    p.type.startsWith('input-') && p.type !== 'input-group' && typeof p.options?.metric === 'string'
      ? [{ metric: p.options.metric as string, title: p.title ?? (p.options.metric as string), type: p.type as InputType, options: p.options as AppField['options'] }]
      : [],
  );
  const changes: DocChange[] = [];
  const missed: string[] = [];
  const guessed: string[] = [];
  let last: AppField | null = null;

  const named = (list: AppField[], name: string): AppField | null => {
    const n = name.trim().replace(/^(?:the|my)\s+/, '').replace(/\s+(?:field|question|one)$/, '');
    if (/^(?:it|that|this|that one|this one)$/.test(n)) return last;
    const found = list.filter((f) => sameName(f.title, n) || sameName(f.metric.replace(/[-_]+/g, ' '), n));
    return found.length === 1 ? found[0] : null;
  };
  const field = (name: string) => named(fields, name);
  const done = (change: DocChange, f: AppField | null) => {
    changes.push(change);
    if (f) last = f;
  };

  const { phrases, lists } = phrasesOf(said);
  for (const phrase of phrases) {
    const shown = phrase.trim().replace(/§(\d+)§/g, (_m, i) => lists[Number(i)].title.toLowerCase());
    const miss = () => missed.push(shown);
    let p = phrase.trim().replace(EDIT_LEAD, '').trim();
    if (!p || IGNORE.test(p)) continue;
    let m: RegExpExecArray | null;

    // Charts, on a dashboard: "add a chart of weight", "chart laps per week", "a graph of mood".
    if ((m = /^(?:add\s+|show\s+|make\s+)?(?:me\s+)?(?:a\s+|another\s+|an?\s+new\s+)?(?:chart|graph|plot|line)\s+(?:of|for|showing|with)\s+(.+?)(?:\s+(?:per|a|each|every|by)\s+(day|week|month))?$/.exec(p)) || (m = /^(?:chart|graph|plot)\s+(.+?)(?:\s+(?:per|a|each|every|by)\s+(day|week|month))?$/.exec(p))) {
      const f = kind === 'dashboard' ? named(appFields, m[1]) : null;
      if (!f) {
        miss();
        continue;
      }
      const bucket = m[2] ? ({ day: '1d', week: '1w', month: '1M' } as const)[m[2] as 'day' | 'week' | 'month'] : undefined;
      const c: Charted = { key: f.metric, title: f.title, type: f.type, options: f.options ?? {} };
      const panel =
        f.type === 'input-counter' ? barChart(`${f.title} per ${m[2] ?? 'day'}`, [c], bucket ?? '1d')
        : f.type === 'input-toggle' ? barChart(`${f.title}: days per ${m[2] === 'month' ? 'month' : 'week'}`, [c], bucket === '1M' ? '1M' : '1w')
        : CHARTED.includes(f.type) ? lineChart(c, bucket)
        : null;
      if (!panel) {
        miss();
        continue;
      }
      const { id: _id, ...rest } = panel;
      done({ op: 'add_panel', panel: rest as Extract<DocChange, { op: 'add_panel' }>['panel'] }, null);
      continue;
    }
    // Everything else changes a form's fields.
    if (kind !== 'form') {
      miss();
      continue;
    }

    // Moving: "move sleep to the top", "put notes last", "move water after mood".
    if ((m = /^(?:move|put|place|bring)\s+(.+?)\s+(?:(?:up\s+|down\s+)?(?:to|at)\s+the\s+(top|start|beginning|front|bottom|end)|(first|last)|(before|above|after|below|under|underneath)\s+(.+))$/.exec(p))) {
      const f = field(m[1]);
      const where = m[2] ?? m[3];
      const other = m[5] ? field(m[5]) : null;
      if (!f || (m[5] && (!other || other === f))) {
        miss();
        continue;
      }
      const place = where
        ? /^(?:top|start|beginning|front|first)$/.test(where) ? 'top' : 'bottom'
        : /^(?:before|above)$/.test(m[4]) ? { before: other!.metric } : { after: other!.metric };
      done({ op: 'move_field', field: f.metric, place }, f);
      continue;
    }

    // Renaming: "rename mood to energy", "change the name of mood to energy", "call mood energy".
    if ((m = /^(?:rename|re-name|change the (?:name|title) of|retitle)\s+(.+?)\s+(?:to|as)\s+(.+)$/.exec(p))) {
      const f = field(m[1]);
      const title = nameOf(m[2]) ?? (words(m[2]).length <= 4 ? capitalize(m[2].trim()) : null);
      if (!f || !title) miss();
      else {
        done({ op: 'update_field', field: f.metric, title }, f);
        f.title = title;
      }
      continue;
    }
    if ((m = /^call\s+(.+)$/.exec(p))) {
      const ws = words(m[1]);
      const split = ws.map((_w, i) => i).slice(1).find((i) => field(ws.slice(0, i).join(' ')));
      const f = split ? field(ws.slice(0, split).join(' ')) : null;
      const title = split ? capitalize(ws.slice(split).join(' ')) : null;
      if (!f || !title || words(title).length > 4) miss();
      else {
        done({ op: 'update_field', field: f.metric, title }, f);
        f.title = title;
      }
      continue;
    }

    // Another type: "make coffee a count", "turn meditation into a checkbox", "change notes to text".
    if ((m = new RegExp(String.raw`^(?:make|change|turn|switch|set)\s+(.+?)\s+(?:(?:into|to be|to|be|as)\s+)?(?:an?\s+)?(${TYPE_WORD_ALT})$`).exec(p))) {
      const word = TYPE_WORDS.find(([re]) => re.test(m![2]));
      const f = word ? field(m[1]) : null;
      if (word && f) {
        const [, type, extra] = word;
        const choices = f.options?.choices;
        if (type === 'input-select' && !choices?.length) miss();
        else if (type === f.type && same({ ...f.options, ...extra }, f.options)) continue;
        else {
          const next = retypeField({ key: f.metric, title: f.title, type: f.type, options: f.options ?? {}, said: shown }, type).options;
          const options: Record<string, unknown> = { ...next, ...extra };
          // What the old type had and the new one doesn't read goes.
          for (const k of Object.keys(f.options ?? {})) if (!(k in options) && k !== 'metric') options[k] = null;
          for (const [k, v] of Object.entries(options)) {
            if (same(v, (f.options as Record<string, unknown> | undefined)?.[k])) delete options[k];
            // Left out ("pick one" takes multi away): null clears it.
            else if (v === undefined) options[k] = null;
          }
          done({ op: 'update_field', field: f.metric, ...(type !== f.type && { type }), ...(Object.keys(options).length && { options }) }, f);
          f.type = type;
          f.options = JSON.parse(JSON.stringify({ ...next, ...extra })) as AppField['options'];
        }
        continue;
      }
    }

    // A choice: "add snack to meal", "add snack as a choice for meal".
    if ((m = /^(?:add|include)\s+(?:an?\s+)?(.+?)\s+(?:as an? (?:choice|option)\s+)?(?:to|for|in|on)\s+(?:the\s+)?(.+?)(?:\s+(?:choices|options|list))?$/.exec(p))) {
      const f = field(m[2]);
      if (f?.type === 'input-select') {
        const label = capitalize(m[1].replace(/^(?:a|an)\s+/, '').trim());
        const choices = f.options?.choices ?? [];
        if (!choices.some((c) => sameName(c.label, label))) {
          const numeric = choices.length > 0 && choices.every((c) => typeof c.value === 'number');
          const value = numeric ? Math.max(...choices.map((c) => c.value as number)) + 1 : uniqueKey(slugOf(label), new Set(choices.map((c) => String(c.value))));
          const next = [...choices, { label, value }];
          done({ op: 'update_field', field: f.metric, options: { choices: next } }, f);
          f.options = { ...f.options, choices: next };
        }
        continue;
      }
    }

    // Removing: "remove meditation", "get rid of the notes field".
    if ((m = /^(?:remove|drop|delete|forget|lose|get rid of|scrap|take out|take away|no more|don'?t (?:track|need|want))\s+(?:the\s+)?(.+?)(?:\s+field)?$/.exec(p))) {
      const f = field(m[1]);
      if (!f) miss();
      else {
        done({ op: 'remove_field', field: f.metric }, f);
        fields.splice(fields.indexOf(f), 1);
        if (last === f) last = null;
      }
      continue;
    }

    // A field said with a cue: new ("add a notes field", "also water in glasses") or a change
    // to one there ("make mood out of 10", "weight in pounds", "which meal, breakfast or lunch").
    const adding = /^(?:add|include|new|another|plus|track|also track)\b/.test(p);
    const changing = /^(?:make|change|set|switch)\b/.test(p);
    p = p
      .replace(/^(?:add|include|new|plus|make|change|set|switch)\s+/, '')
      .replace(/^(?:a|an|another|one more)\s+/, '')
      .replace(/^(?:field|question)\s+(?:for|called|about)\s+/, '')
      .replace(/\s+(?:field|question|too|as well)$/, '');
    // "change weight to pounds", "mood to be out of ten": a unit or range said with "to".
    const to = changing ? /^(.+?)\s+(?:to|into)\s+(?:be\s+)?(.+)$/.exec(p) : null;
    if (to) {
      const rest = to[2].trim();
      if (/^(?:out of|from|between|on a scale)\b/.test(rest)) p = `${to[1]} ${rest}`;
      else if (measureUnit(rest) || COUNT_UNITS.has(rest) || TIME_UNITS.has(rest)) p = `${to[1]} in ${rest}`;
    }
    const read = readPhrase(p, lists);
    if (!read) continue;
    if (!('item' in read)) {
      miss();
      continue;
    }
    const item = read.item;
    const f = field(item.title) ?? (changing && /^(?:it|that|this)\b/.test(p) ? last : null);
    if (f) {
      if (item.guessed || adding) {
        miss();
        continue;
      }
      let options: Record<string, unknown> = {};
      if (item.type === f.type) {
        for (const k of CUE_KEYS[f.type] ?? []) {
          let v = item.options[k as keyof Item['options']] as unknown;
          // A choice keeps the value it records under when its label is said again.
          if (k === 'choices' && Array.isArray(v))
            v = (v as InputChoice[]).map((c) => f.options?.choices?.find((o) => sameName(o.label, c.label)) ?? c);
          if (v !== undefined && !same(v, f.options?.[k as keyof AppField['options']])) options[k] = v;
        }
        if (item.options.step !== undefined && f.options?.step === undefined && 'unit' in options) options.step = item.options.step;
      } else {
        options = { ...item.options };
        for (const k of Object.keys(f.options ?? {})) if (!(k in options) && k !== 'metric') options[k] = null;
      }
      if (item.type === f.type && !Object.keys(options).length) continue;
      done({ op: 'update_field', field: f.metric, ...(item.type !== f.type && { type: item.type }), ...(Object.keys(options).length && { options }) }, f);
      f.type = item.type;
      f.options = { ...f.options, ...item.options };
      continue;
    }
    // A new field needs a cue, or "add" said, when its type is only a guess.
    if (changing || (item.guessed && !adding)) {
      miss();
      continue;
    }
    const key = uniqueKey(slugOf(item.title), new Set([...fields, ...appFields].map((x) => x.metric)));
    const added: AppField = { metric: key, title: item.title, type: item.type, options: item.options };
    done({ op: 'add_field', field: { type: item.type, title: item.title, options: { metric: key, ...item.options } } }, added);
    if (item.guessed) guessed.push(key);
    fields.push(added);
  }
  return { changes, missed, guessed };
}

/** The rule edit describer. */
export const ruleEditDescriber: EditDescriber = async (doc, kind, said, appFields) => describeEdit(doc, kind, said, appFields);

/** Words the recognizer should expect when editing: the describing words and the editing verbs. */
export const EDIT_HINTS = [...DESCRIBE_HINTS, 'rename', 'move', 'to the top', 'to the bottom', 'before', 'after', 'chart of', 'a count', 'a checkbox', 'multi-select', 'pick one'];
