/**
 * Prompts for making templates, or changing a form or dashboard, with an AI assistant the user
 * already has (Claude, ChatGPT…), and reading its answer back. Nothing here calls a model: an app copies the prompt for the
 * user to paste, and the user pastes the answer back.
 */
import { documentKind } from './inputs';
import { prepareDashboard } from './manifest';
import { screenDocuments } from './navigation';
import type { Dashboard, DocumentKind, Panel } from './schema';
import { parseTemplate, type AppTemplate } from './templates';

/** How to write forms and dashboards, for an assistant: the part of the guide that applies to one document. */
export const DOCUMENT_GUIDE = `## Documents

A document is a subset of Grafana's dashboard JSON: \`{ "kind": "form" | "dashboard", "title": "…", "panels": [ … ] }\`, and dashboards add \`"time": { "from": "now-30d", "to": "now" }\`.

Every panel has an \`id\` (a number, unique in its document), a \`type\`, a \`title\`, and a \`gridPos\` \`{ "x", "y", "w", "h" }\` on a 24-column grid: \`w: 24\` is full width, \`w: 12\` half. Stack panels top to bottom with no gaps or overlaps (each \`y\` is the previous \`y + h\` unless they sit side by side). On phones panels show full width in that order.

A \`"row"\` panel (\`h: 1\`, no options) is a section heading for the panels under it, in forms and dashboards.

## Forms

Forms hold input panels. Each records to a \`metric\` (lowercase words joined with dashes, e.g. \`"body-weight"\`), and charts read entries by that metric. Two inputs never share a metric. Use \`h: 3\` for inputs.

| type | what | options besides metric |
|---|---|---|
| input-number | a number typed or stepped with + and − | unit, step (1 by default: whole numbers only; give 0.1 for decimals, e.g. a weight), min (give 0 for anything that's never negative: without a min the field may take a negative number, so on iPhones it shows a keyboard with a minus key instead of the number pad), max, display: "score" (a big number with large − and + buttons, for keeping score; give it h: 5) with increments (one + button per amount, e.g. [1, 2, 3]) |
| input-slider | a value dragged along a range | min, max, step, unit, labels (text spread along the track) |
| input-select | one of a set of choices | choices: [{ "label", "value" }], multi (allow several) |
| input-toggle | yes or no (records 1 or 0) | display: "checkbox" (a box to tick, labelled with the title, instead of a switch, e.g. for the items of a shopping list or a checklist; give it h: 2) |
| input-rating | a score, e.g. 1 to 5 | min, max |
| input-text | free text | placeholder, suggest (offer earlier values) |
| input-counter | taps that add up through the day, e.g. glasses of water: each tap saves an entry at once and it shows today's total. With \`per: "save"\` it counts toward one Save instead, e.g. rotations counted for a measurement: the count is held in the form from 0, has a − to take a tap back, Save records the total (give \`record: "always"\` to record 0 too), and it starts again from 0. In the form's voice fill, each time its title is said counts once, so give it a short name that's easy to say; several counters can be counted at once. For a score that goes up and down by different amounts, use input-number with display "score" | increment, unit, per, record |
| input-duration | a length of time, recorded in seconds | placeholder |
| input-date | a day picked on a calendar, e.g. when something was bought or is due; recorded as a time (noon that day) | default: "today" starts it on today |

A form can set \`"localOnly": true\` (beside \`"kind"\`) to keep what it records on the device where it's recorded: it's never synced to an account, other devices or assistants. Use it only when asked, e.g. for a private journal.

A form can set \`"saveLabel"\` (beside \`"kind"\`, at most 20 characters) to name its Save button, e.g. \`"Game over"\`.

A form can set \`"live": true\` to share what it shows before Save while it's being filled in, e.g. a game's score as it's kept, so a dashboard open on another screen updates with each tap (see Live dashboards). Save records entries as usual and ends the draft. Not with \`localOnly\`.

Any input (not counter) can also take \`required: true\`, \`default\` (a value, or \`"last"\` for the last one saved), and \`record: "always"\` to record its value on every save even when it wasn't changed. A required input records on every save too (\`record: "changed"\` turns that off). For any other input, a default only fills the field in: left unchanged, nothing is recorded for it, so charts, tables, \`groupBy\` and filters find a value only on the saves where it was changed. Give \`record: "always"\` (or \`required: true\`) to a field with a default that describes every save and that dashboards count, split or filter by, e.g. a walk's length, the beans used, the track or the car.

\`input-group\` repeats fields once per item, for things like the sets of a workout or the dishes of a meal. Give it \`h: 12\` and options \`{ "itemTitle": "Set", "titleFrom": "<a field's metric>", "start": 1 | "last", "min", "max", "fields": [ { "type": "input-…", "title", "span": 1–24, "options": { "metric", … } } ] }\`. Fields can be any input but input-counter.

## Dashboards

Chart panels read the app's entries with \`"datasource": { "type": "modelform-local" }\` and \`"targets": [ { "refId": "A", "metric": "…" } ]\` (refIds A, B, C… for more series). A target can also have:

- \`aggregate\`: "sum", "avg", "min", "max", "count" or "last", with \`bucket\`: "1h", "1d", "1w" or "1M". Without them each entry is a point.
- \`groupBy\`: "text" for one series per text or choice value; \`{ "field": "<metric>" }\` for one series per value of another input saved at the same time (in an input-group, of the same item, e.g. weight per exercise).
- \`alias\`: the series name. \`fillZero: false\` leaves empty buckets out.

A target on a text input (or a select whose values aren't numbers) with no \`aggregate\` gives its text: a table column of it beside other targets, e.g. the beans of each shot, or a stat with \`"reduceOptions": { "calcs": ["lastNotNull"], "fields": "/.*/" }\` showing the latest one. Charts of numbers skip it. To count or split by text, use \`aggregate\` or \`groupBy\` as above.

| type | use for | h |
|---|---|---|
| timeseries | values over time | 7–8 |
| barchart | totals per day, week or category | 7–8 |
| stat | one big number; \`"options": { "reduceOptions": { "calcs": ["lastNotNull" or "mean" or "sum" or "count"] } }\` | 4 |
| gauge, bargauge | a value against a range (set min and max) | 5–6 |
| piechart | how a total splits, e.g. by choice with groupBy "text" and aggregate "count" | 8 |
| table | rows of values: a column per target (named by its \`alias\`) and a row per save, each item of a repeating group its own row; order the columns with an organize transformation's \`indexByName\` | 8 |
| text | markdown notes: \`"options": { "content": "…" }\`, no targets | 3–4 |

Units and ranges go in \`"fieldConfig": { "defaults": { "unit": "…", "min", "max", "decimals" } }\`. Units are Grafana's, e.g. "percent", "masskg", "lengthkm", "s", or "suffix: <text>" for anything else (\`"suffix: glasses"\`). An input-date's values show as dates (8 Dec 2026) without a unit, even when the panel's unit is for its other fields; pick another format with \`"time:YYYY-MM-DD"\`, or how long ago with \`"dateTimeFromNow"\` ("3 days ago", "in 5 days"), e.g. a stat with calcs ["lastNotNull"] for when something was last done. Don't use trend, xychart or geomap panels.

Colors: \`"color": { "mode": "fixed", "fixedColor": "green" }\` gives a series one color; put it in an override (\`"overrides": [ { "matcher": { "id": "byName", "options": "<series name>" }, "properties": [ { "id": "color", "value": { "mode": "fixed", "fixedColor": "red" } } ] } ]\`) to color one series of several, e.g. the Win and Loss series of a groupBy "text" chart. \`"color": { "mode": "thresholds" }\` with \`"thresholds": { "mode": "absolute", "steps": [ { "value": null, "color": "red" }, { "value": 1, "color": "green" } ] }\` colors each value by the step it reaches: every bar of a barchart, and the number of a stat, gauge, bargauge or table cell. Timeseries lines take only their series color.

To chart a value worked out from inputs saved together on one form, e.g. a ratio, query each input as its own target and add a \`calculateField\` transformation. Series are joined on time first, so the values of one save meet in one row:

\`\`\`
"targets": [ { "refId": "A", "metric": "yield" }, { "refId": "B", "metric": "dose" } ],
"transformations": [ { "id": "calculateField", "options": { "mode": "binary", "alias": "Ratio", "replaceFields": true,
  "binary": { "left": "yield", "operator": "/", "right": "dose" } } } ]
\`\`\`

- \`left\` and \`right\` are a target's metric (its \`alias\` if it has one) or a number; operators are + - * / % ^. \`"replaceFields": true\` keeps only the result; leave it out to chart the inputs beside it.
- \`"mode": "reduceRow"\` with \`"reduce": { "reducer": "sum" | "mean" | "min" | "max", "include": ["<metric>", …] }\` combines several inputs instead, e.g. a total of three scores.
- Give both targets the same \`aggregate\` and \`bucket\`, or neither. A save missing either value has no result.
- It doesn't work for fields inside an input-group (weight × reps per set): every item of a save shares one time. Chart what's recorded there instead, or add a field for the combined value, and say which you did in the sentence before the JSON.

To keep only some saves, add a \`filterByValue\` transformation after it, e.g. the games won, where the margin is above 0, counted by a stat with calcs ["count"]:

\`\`\`
"transformations": [
  { "id": "calculateField", "options": { "mode": "binary", "alias": "Margin", "replaceFields": true, "binary": { "left": "my-score", "operator": "-", "right": "their-score" } } },
  { "id": "filterByValue", "options": { "type": "include", "match": "any", "filters": [ { "fieldName": "Margin", "config": { "id": "greater", "options": { "value": 0 } } } ] } } ]
\`\`\`

- Matcher ids: greater, greaterOrEqual, lower, lowerOrEqual, equal, notEqual (\`"options": { "value": … }\`), range (\`{ "from", "to" }\`), regex (\`{ "value": "<pattern>" }\`), isNull, isNotNull. \`"type": "exclude"\` drops the matching rows instead; \`"match": "all"\` needs every filter to match.
- It filters what the targets returned, after any aggregate, so it counts saves (or buckets), not totals per day.

## Filters

To let viewers narrow a dashboard to saves with some value of a field, e.g. laps at one track or sets of one exercise, add a filter: a variable listing the values recorded, and a \`where\` on each target it applies to.

\`\`\`
"templating": { "list": [ { "type": "query", "name": "track", "label": "Track", "datasource": { "type": "modelform-local" },
  "query": "values(track)", "refresh": 2, "multi": true, "includeAll": true, "current": { "text": "All", "value": "$__all" } } ] },
"targets": [ { "refId": "A", "metric": "lap-time", "aggregate": "min", "bucket": "1d", "where": [ { "field": "track", "value": "$track" } ] } ]
\`\`\`

- A \`where\` keeps the entries saved with that field set to a picked value (in an input-group, of the same item; a field outside the group matches every item of its save). It applies before any aggregate, so totals and counts are of the matching saves, unlike filterByValue.
- Only fields on the same form as the target's metric can match. Several clauses must all match; several picked values match any.
- A save matches only if it recorded the field. If the field has a \`default\` (such as \`"last"\`), give it \`record: "always"\`, or saves where it was left unchanged won't match any pick.
- All shows everything, saves without the field too. \`value\` can also be fixed text, e.g. \`"value": "bench-press"\`, to always show one value.
- Select fields match by choice value, toggles by "1" or "0", numbers by the number.

## Live dashboards

A panel shows a live form's current values, before Save, with \`"datasource": { "type": "modelform-live" }\` and targets \`{ "refId": "A", "form": "<form id>", "metric": "…" }\`. Each target gives one value: what that form shows now, from the most recently changed draft. With no game going there are none, so give stat panels \`"fieldConfig": { "defaults": { "noValue": "–" } }\`. A stat shows text (a team's name, from an input-text) when its \`"reduceOptions"\` has \`"fields": "/.*/"\`. The metric \`"$who"\` is whose draft it is (in a group). Use \`"graphMode": "none"\` on live stats, and \`"justifyMode": "center"\` for big centered numbers, as on a scoreboard.

A scoreboard is a live form (\`"live": true\`, \`"saveLabel": "Game over"\`, score inputs with \`display: "score"\`, \`default: 0\` and \`record: "always"\` so a 0 is saved too, team names as input-text with \`default: "last"\`), a dashboard of live stats, and a dashboard of results charted from the saves with the local datasource (points per game with \`bucket: "save"\`, games won with calculateField and filterByValue as above). The built-in "Scoreboard" template is a complete example.

Transformations are only calculateField, filterByValue, joinByField, filterFieldsByName, organize, convertFieldType and groupingToMatrix; others are ignored. When something can't be built from what's here, say so rather than guessing.

`;

/** How to write a modelform template, for an assistant. Kept next to the format so they change together. */
export const AUTHORING_GUIDE = `# modelform templates

A template is JSON that adds forms (for recording entries) and dashboards (for charting them) to an app, plus tabs to show them.

\`\`\`
{
  "$modelform": "template",
  "version": 1,
  "title": "Short name",
  "description": "One sentence on what it's for.",
  "documents": [ { "kind": "form" | "dashboard", "id": "letters-digits-dashes", "dashboard": { ...document } } ],
  "tabs": [ ...tabs ]
}
\`\`\`

Each document's \`kind\` matches its entry in \`documents\`.

${DOCUMENT_GUIDE}## Tabs

\`{ "id": "…", "title": "…", "icon": "…", "screen": … }\`, where the screen is one of:

- \`{ "type": "forms", "forms": ["<form id>", …] }\`
- \`{ "type": "dashboard", "dashboard": "<dashboard id>" }\`
- \`{ "type": "menu", "items": [ { "form": "<id>" } or { "dashboard": "<id>", "description": "…" } ] }\`

Usually one tab for the forms and one per dashboard.
`;

/** A small, complete template: how an answer should look. */
const EXAMPLE: AppTemplate = {
  $modelform: 'template',
  version: 1,
  title: 'Water and sleep',
  description: 'Count glasses of water and log sleep, and see both by day.',
  documents: [
    {
      kind: 'form',
      id: 'today',
      dashboard: {
        kind: 'form',
        title: 'Today',
        panels: [
          { id: 1, type: 'input-counter', title: 'Water', gridPos: { x: 0, y: 0, w: 24, h: 3 }, options: { metric: 'water', unit: 'glasses' } },
          { id: 2, type: 'input-duration', title: 'Sleep', gridPos: { x: 0, y: 3, w: 12, h: 3 }, options: { metric: 'sleep' } },
          { id: 3, type: 'input-rating', title: 'Sleep quality', gridPos: { x: 12, y: 3, w: 12, h: 3 }, options: { metric: 'sleep-quality', min: 1, max: 5 } },
        ],
      },
    },
    {
      kind: 'dashboard',
      id: 'by-day',
      dashboard: {
        kind: 'dashboard',
        title: 'By day',
        time: { from: 'now-30d', to: 'now' },
        panels: [
          {
            id: 1,
            type: 'stat',
            title: 'Average sleep',
            gridPos: { x: 0, y: 0, w: 12, h: 4 },
            datasource: { type: 'modelform-local' },
            targets: [{ refId: 'A', metric: 'sleep' }],
            fieldConfig: { defaults: { unit: 's' } },
            options: { reduceOptions: { calcs: ['mean'] } },
          },
          {
            id: 2,
            type: 'stat',
            title: 'Water today',
            gridPos: { x: 12, y: 0, w: 12, h: 4 },
            datasource: { type: 'modelform-local' },
            targets: [{ refId: 'A', metric: 'water', aggregate: 'sum', bucket: '1d' }],
            fieldConfig: { defaults: { unit: 'suffix: glasses', decimals: 0 } },
            options: { reduceOptions: { calcs: ['lastNotNull'] } },
          },
          {
            id: 3,
            type: 'barchart',
            title: 'Water per day',
            gridPos: { x: 0, y: 4, w: 24, h: 7 },
            datasource: { type: 'modelform-local' },
            targets: [{ refId: 'A', metric: 'water', alias: 'Glasses', aggregate: 'sum', bucket: '1d' }],
            fieldConfig: { defaults: { min: 0, decimals: 0 } },
          },
          {
            id: 4,
            type: 'timeseries',
            title: 'Sleep quality',
            gridPos: { x: 0, y: 11, w: 24, h: 7 },
            datasource: { type: 'modelform-local' },
            targets: [{ refId: 'A', metric: 'sleep-quality', alias: 'Quality', aggregate: 'avg', bucket: '1d', fillZero: false }],
            fieldConfig: { defaults: { min: 1, max: 5 } },
          },
        ],
      },
    },
  ],
  tabs: [
    { id: 'today', title: 'Today', icon: 'edit', screen: { type: 'forms', forms: ['today'] } },
    { id: 'by-day', title: 'By day', icon: 'chart', screen: { type: 'dashboard', dashboard: 'by-day' } },
  ],
  metrics: ['water', 'sleep', 'sleep-quality'],
};

/** The example the guide ends with, for tests and editors. */
export const EXAMPLE_TEMPLATE: AppTemplate = EXAMPLE;

export interface PromptContext {
  /** Metrics the app already records, so new charts can read them and new forms don't clash with them. */
  recorded?: string[];
  /** Icon names tabs can use. */
  icons?: string[];
}

/**
 * A prompt asking an assistant for a template that does what `request` describes, with the
 * guide, an example, and what the app already has.
 */
export function templatePrompt(request: string, { recorded = [], icons = [] }: PromptContext = {}): string {
  const context = [
    recorded.length
      ? `The app already records these metrics: ${recorded.map((m) => `\`${m}\``).join(', ')}. Charts can read them. A new form should only record one of them if it's for the same thing; otherwise pick new names.`
      : 'The app doesn’t record anything yet.',
    icons.length ? `Tab icons can be: ${icons.map((i) => `\`${i}\``).join(', ')}.` : '',
  ].filter(Boolean);
  return [
    'I’m building an app with modelform studio. Make me a modelform template for this:',
    '',
    request.trim().replace(/^/gm, '> '),
    '',
    ...context,
    '',
    'Reply with the template as one ```json code block. A sentence before it is fine; nothing after it.',
    '',
    AUTHORING_GUIDE,
    '## Example',
    '',
    '```json',
    JSON.stringify(EXAMPLE),
    '```',
  ].join('\n');
}

/** The JSON in an assistant's reply: its last ```json block that parses, else the outermost braces. */
export function jsonFromAnswer(text: string): unknown {
  const blocks = [...text.matchAll(/```(?:json|JSON)?[ \t]*\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) blocks.push(text.slice(start, end + 1));
  for (const block of blocks.reverse()) {
    try {
      return JSON.parse(block);
    } catch {
      // Try the next candidate.
    }
  }
  throw new Error('There’s no JSON in that answer');
}

/**
 * Reads a template out of an assistant's reply. Warnings are things that were dropped or look
 * wrong but don't stop it being used, worth sending back with fixTemplatePrompt.
 */
export function readTemplateAnswer(text: string): { template: AppTemplate; warnings: string[] } | { error: string } {
  let json: unknown;
  try {
    json = jsonFromAnswer(text);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const parsed = parseTemplate(JSON.stringify(json));
  if ('error' in parsed) return parsed;
  const { template } = parsed;
  const raw = json as { documents: { id: string; dashboard: unknown }[]; tabs?: unknown };
  const warnings = raw.documents.flatMap((d) =>
    prepareDashboard(d.dashboard, d.id)
      .issues.filter((i) => i.severity === 'warning')
      .map((i) => `${i.path}: ${i.message}`),
  );
  // parseTemplate leaves out tabs it can't read or that show something outside the template.
  const kept = new Set(template.tabs.map((t) => t.id));
  for (const [i, tab] of (Array.isArray(raw.tabs) ? raw.tabs : []).entries()) {
    const id = (tab as { id?: unknown })?.id;
    if (typeof id !== 'string' || !kept.has(id)) warnings.push(`tabs[${i}] was left out: it needs an id, a title and a screen showing only this template’s documents`);
  }
  const kinds = new Map(template.documents.map((d) => [d.id, d.kind]));
  for (const tab of template.tabs)
    for (const ref of screenDocuments(tab.screen)) {
      const kind = kinds.get(ref.id);
      if (kind && kind !== ref.kind) warnings.push(`tab "${tab.id}" shows "${ref.id}" as a ${ref.kind}, but it’s a ${kind}`);
    }
  return { template, warnings };
}

/** A follow-up asking the assistant to fix what was wrong with its template. */
export function fixTemplatePrompt(problems: string[]): string {
  return [
    'modelform couldn’t use that template as it was:',
    '',
    ...problems.map((p) => `- ${p}`),
    '',
    'Fix these and reply with the whole corrected template as one ```json code block.',
  ].join('\n');
}

export interface DocumentPromptContext {
  /** Metrics the app records, so charts can read them and new inputs don't clash with them. */
  recorded?: string[];
}

/** A prompt asking an assistant to change `document` as `request` says and send the whole document back. */
export function documentPrompt(request: string, document: Dashboard, { recorded = [] }: DocumentPromptContext = {}): string {
  const kind = document.kind ?? 'dashboard';
  return [
    `I’m building an app with modelform studio. Change this ${kind} for me:`,
    '',
    request.trim().replace(/^/gm, '> '),
    '',
    recorded.length ? `The app records these metrics: ${recorded.map((m) => `\`${m}\``).join(', ')}. Charts can read any of them.` : '',
    'Keep the ids of panels you keep and give new panels ids not used yet. Don’t change an existing input’s metric unless I asked: entries saved under the old name would stop showing up.',
    `Keep \`"kind": "${kind}"\`. Reply with the whole changed ${kind} as one \`\`\`json code block, not just the parts that changed. A sentence before it is fine; nothing after it.`,
    '',
    `## The ${kind} now`,
    '',
    '```json',
    JSON.stringify(document, null, 2),
    '```',
    '',
    DOCUMENT_GUIDE,
  ]
    .filter((line, i, all) => line !== '' || all[i - 1] !== '')
    .join('\n');
}

/**
 * Reads a changed document out of an assistant's reply: a document, or a template holding just
 * one. It must be the same kind as the one asked about. Warnings are values that will be ignored.
 */
export function readDocumentAnswer(text: string, kind: DocumentKind): { document: Dashboard; warnings: string[] } | { error: string } {
  let json: unknown;
  try {
    json = jsonFromAnswer(text);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const wrapper = json as { $modelform?: unknown; documents?: { dashboard?: unknown }[] };
  if (wrapper?.$modelform === 'template') {
    if (!Array.isArray(wrapper.documents) || wrapper.documents.length !== 1) return { error: `That’s a template, not one ${kind}` };
    json = wrapper.documents[0]?.dashboard;
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return { error: `That isn’t a ${kind}` };
  const raw = json as Record<string, unknown>;
  // Without a stated kind, go by whether it has inputs, the way modelform guesses elsewhere.
  const stated = raw.kind ?? (Array.isArray(raw.panels) ? documentKind(raw as Partial<Dashboard>) : undefined);
  if (stated !== undefined && stated !== kind)
    return { error: raw.kind === undefined ? (kind === 'form' ? 'That has no inputs, so it isn’t a form' : 'That has inputs, so it’s a form, not a dashboard') : `That’s a ${String(raw.kind)}, not a ${kind}` };
  const { dashboard, issues } = prepareDashboard(raw, kind);
  if (!dashboard) return { error: issues.filter((i) => i.severity === 'error').map((i) => `${i.path}: ${i.message}`).join('; ') || `That isn’t a ${kind}` };
  const document = { kind, ...raw } as unknown as Dashboard;
  return { document, warnings: issues.filter((i) => i.severity === 'warning').map((i) => `${i.path}: ${i.message}`) };
}

/** A follow-up asking the assistant to fix what was wrong with the form or dashboard it sent. */
export function fixDocumentPrompt(problems: string[], kind: DocumentKind): string {
  return [
    `modelform couldn’t use that ${kind} as it was:`,
    '',
    ...problems.map((p) => `- ${p}`),
    '',
    `Fix these and reply with the whole corrected ${kind} as one \`\`\`json code block.`,
  ].join('\n');
}

export interface PanelChange {
  change: 'added' | 'removed' | 'changed';
  id: number;
  title: string;
  type: string;
  /** For a changed panel, what changed: "title", "type", "position", "size", "options", "queries", "field config", "other". */
  what: string[];
}

export interface DocumentChanges {
  /** Settings of the document itself that changed, e.g. "title", "time range". */
  document: string[];
  panels: PanelChange[];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const flat = (d: Dashboard) => (d.panels ?? []).flatMap((p) => (p.type === 'row' && p.panels ? [p, ...p.panels] : [p]));

/** What changing `before` into `after` does, panel by panel (matched by id), for a person to check. */
export function documentChanges(before: Dashboard, after: Dashboard): DocumentChanges {
  const labels: [keyof Dashboard, string][] = [['kind', 'kind'], ['title', 'title'], ['description', 'description'], ['time', 'time range'], ['templating', 'variables'], ['timezone', 'time zone'], ['refresh', 'refresh']];
  const document = labels.filter(([key]) => !same(before[key], after[key])).map(([, label]) => label);
  const old = new Map(flat(before).map((p) => [p.id, p]));
  const now = new Map(flat(after).map((p) => [p.id, p]));
  const info = (p: Panel) => ({ id: p.id!, title: p.title || p.type, type: p.type });
  const panels: PanelChange[] = [];
  for (const p of flat(after)) {
    const was = old.get(p.id);
    if (!was) {
      panels.push({ change: 'added', ...info(p), what: [] });
      continue;
    }
    const what: string[] = [];
    if (was.title !== p.title) what.push('title');
    if (was.type !== p.type) what.push('type');
    if (was.gridPos?.x !== p.gridPos?.x || was.gridPos?.y !== p.gridPos?.y) what.push('position');
    if (was.gridPos?.w !== p.gridPos?.w || was.gridPos?.h !== p.gridPos?.h) what.push('size');
    if (!same(was.options, p.options)) what.push('options');
    if (!same(was.targets, p.targets) || !same(was.datasource, p.datasource) || !same(was.transformations, p.transformations)) what.push('queries');
    if (!same(was.fieldConfig, p.fieldConfig)) what.push('field config');
    const known = new Set(['id', 'title', 'type', 'gridPos', 'options', 'targets', 'datasource', 'transformations', 'fieldConfig', 'panels']);
    const rest = (q: Panel) => Object.fromEntries(Object.entries(q).filter(([k]) => !known.has(k)).sort(([a], [b]) => a.localeCompare(b)));
    if (!same(rest(was), rest(p))) what.push('other');
    if (what.length) panels.push({ change: 'changed', ...info(p), what });
  }
  for (const p of flat(before)) if (!now.has(p.id)) panels.push({ change: 'removed', ...info(p), what: [] });
  return { document, panels };
}
