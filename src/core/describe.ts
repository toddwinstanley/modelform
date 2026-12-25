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
  /^(?:(?:ok(?:ay)?|so|um+|uh+|er+|well|hey|right|actually|oh|please|and|also|plus|then|i'd|i|we|want|wanna|like|would|need|to|keep|track|tracks|of|log|logs|record|records|let me|let's|lets|can|could|you|make|me|create|build|an|a|app|form|that|for|some|just|be able|able|start|starting|with)\b\s*)+/;
/** Filler a phrase ends with. */
const TAIL = /\s+(?:(?:a|per|each|every) (?:day|week|night|morning|evening|time)|daily|today|too|as well|please|each time|every time)$/;
/** Phrases that aren't things to track. */
const IGNORE = /^(?:that'?s (?:it|all|everything)|thanks?|thank you|cheers|nothing else|done|i think|that'?s about it|no|nope|yes|yeah|yep|ok(?:ay)?|wait|sorry|oops|hmm+|um+|uh+|actually|right|so|well)$/;
/** What a field's name must not hold: cue words left over mean the phrase wasn't read right. */
const NOT_A_NAME = /\b(?:out of|in|how|whether|if|did|number of|or|and|from|to|scale|rate|count|when|which|what)\b|\d/;

const MEASURE_UNITS: Record<string, string[]> = {
  kg: ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'],
  lb: ['lb', 'lbs', 'pound', 'pounds'],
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
function readPhrase(raw: string, choiceLists: { title: string; choices: InputChoice[] }[]): Read {
  let p = raw.trim();
  if (!p || IGNORE.test(p)) return null;

  const named = /^(?:call(?:ed)? it|name it|named|call the app|it'?s called|the app is called)\s+(.+)$/.exec(p);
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

  const marker = /§(\d+)§/.exec(p);
  if (marker) {
    const list = choiceLists[Number(marker[1])];
    const rest = p.replace(marker[0], '').replace(LEAD, '').trim();
    return rest ? { missed: true } : field(list.title, 'input-select', { choices: list.choices }, raw.trim());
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
  if ((m = /^(?:rate\s+(?:how\s+)?)?(.+?)\s+(?:from|on a scale (?:of|from)|between)\s+(\S+)\s+(?:to|and)\s+(\S+)$/.exec(p))) {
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
  return t ? field(t, 'input-number', { min: 0 }, said, true) : { missed: true };
}

// Splitting what was said into phrases.

/** One-word choices, the last after "or": "breakfast, lunch or dinner", "run ride or swim". */
const ITEM = String.raw`(?!(?:and|or|not|nothing|i|it|we|my|the|a|an)\b)[\p{L}][\p{L}'-]*`;
const LIST = String.raw`${ITEM}(?:,?\s+(?:or\s+)?${ITEM})*?,?\s+or\s+${ITEM}`;
/** A choice list and the name before it: "which meal …", "the type of workout …", "meal, either …", "meal: …". */
const CHOICE_LIST = new RegExp(
  String.raw`(?:(?:which|what)\s+(?:kind of\s+|type of\s+|sort of\s+)?(${ITEM})(?:\s+(?:it|i|we)\s+(?:was|had|did|do|have|ate|took|used|played))?|(?:the\s+)?(?:type|kind|sort)\s+of\s+(${ITEM})(?:\s+(?:it|i|we)\s+(?:was|did|had|do))?|(${ITEM})(?:\s+(?:is|was|as))?,?\s+(?:either|one of)|(${ITEM}):)[,:]?\s+(${LIST})\b`,
  'gu',
);

/** A word that ends an amount ("5", "five", "kilos"), after which "my" starts something new. */
const endsAmount = (w: string) =>
  /^\d/.test(w) || numberIn(w) != null || COUNT_UNITS.has(w) || TIME_UNITS.has(w) || Object.values(MEASURE_UNITS).some((ws) => ws.includes(w));

/** Words a new phrase starts with when nothing separates it: "weight in kilos my mood out of 5". */
function splitAtStarts(piece: string): string[] {
  const ws = words(piece);
  const out: string[][] = [[]];
  const NO_SPLIT_AFTER = new Set(['of', 'in', 'to', 'for', 'on', 'with', 'at', 'about', 'from', 'did', 'when', 'last', 'rate', 'count', 'track', 'log', 'record', 'whether', 'if', 'many', 'much', 'long', 'the', 'a', 'an', 'i', 'keep', 'how', 'and', 'spent', 'spend']);
  ws.forEach((w, i) => {
    const prev = ws[i - 1];
    const next = ws[i + 1];
    const starts =
      i > 0 &&
      !NO_SPLIT_AFTER.has(prev) &&
      (w === 'whether' || (w === 'how' && ['long', 'many', 'much'].includes(next)) || (w === 'did' && next === 'i') || (w === 'my' && endsAmount(prev)));
    if (starts) out.push([]);
    out[out.length - 1].push(w);
  });
  return out.map((p) => p.join(' ')).filter(Boolean);
}

/** What was said, as phrases (each one thing), with choice lists set aside. */
function phrasesOf(said: string): { phrases: string[]; lists: { title: string; choices: InputChoice[] }[] } {
  const lists: { title: string; choices: InputChoice[] }[] = [];
  const text = said
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”"]/g, '')
    .replace(/\s+/g, ' ')
    .replace(CHOICE_LIST, (_all, a, b, c, d, list: string) => {
      const labels = [...new Set(list.split(/,?\s+(?:or\s+)?|,\s*/).map((s) => s.trim()).filter((s) => s && s !== 'or'))];
      const used = new Set<string>();
      const choices = labels.map((l) => {
        let value = slugOf(l);
        for (let n = 2; used.has(value); n++) value = `${slugOf(l)}-${n}`;
        used.add(value);
        return { label: capitalize(l), value };
      });
      lists.push({ title: capitalize(a ?? b ?? c ?? d), choices });
      return ` , §${lists.length - 1}§ , `;
    });
  const phrases = text
    .split(/[,.;!?]+|\s(?:and|also|plus|then|as well as|with|including)\s/)
    .flatMap((piece) => splitAtStarts(piece.trim()));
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
  'kilos', 'pounds', 'miles', 'kilometres', 'glasses', 'cups', 'hours', 'minutes', 'remove', 'call it',
];

// Drafts as templates.

const LOCAL = { type: 'modelform-local' };
const CHARTED: InputType[] = ['input-number', 'input-slider', 'input-rating', 'input-duration'];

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
    const unit = f.type === 'input-duration' ? 's' : f.options.unit ? `suffix: ${f.options.unit}` : undefined;
    if (CHARTED.includes(f.type)) {
      const range = f.type === 'input-rating' || f.type === 'input-slider';
      charts.push({
        id: 0,
        type: 'timeseries',
        title: f.title,
        gridPos: { x: 0, y: 0, w: 24, h: 7 },
        datasource: LOCAL,
        targets: [{ refId: 'A', metric: f.key, alias: f.title, ...(range && { aggregate: 'avg', bucket: '1d', fillZero: false }) }],
        fieldConfig: { defaults: { ...(unit && { unit }), ...(range && { min: f.options.min, max: f.options.max }) } },
      } as Panel);
    } else if (f.type === 'input-counter') {
      stats.push({
        id: 0,
        type: 'stat',
        title: `${f.title} today`,
        gridPos: { x: 0, y: 0, w: 12, h: 4 },
        datasource: LOCAL,
        targets: [{ refId: 'A', metric: f.key, aggregate: 'sum', bucket: '1d' }],
        fieldConfig: { defaults: { ...(unit && { unit }), decimals: 0 } },
        options: { reduceOptions: { calcs: ['lastNotNull'] } },
      } as Panel);
      charts.push({
        id: 0,
        type: 'barchart',
        title: `${f.title} per day`,
        gridPos: { x: 0, y: 0, w: 24, h: 7 },
        datasource: LOCAL,
        targets: [{ refId: 'A', metric: f.key, alias: f.title, aggregate: 'sum', bucket: '1d' }],
        fieldConfig: { defaults: { min: 0, decimals: 0 } },
      } as Panel);
    }
  }
  const toggles = draft.fields.filter((f) => f.type === 'input-toggle');
  if (toggles.length)
    charts.push({
      id: 0,
      type: 'barchart',
      title: 'Days per week',
      gridPos: { x: 0, y: 0, w: 24, h: 7 },
      datasource: LOCAL,
      targets: toggles.map((f, i) => ({ refId: String.fromCharCode(65 + i), metric: f.key, alias: f.title, aggregate: 'sum', bucket: '1w' })),
      fieldConfig: { defaults: { min: 0, decimals: 0 } },
    } as Panel);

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
