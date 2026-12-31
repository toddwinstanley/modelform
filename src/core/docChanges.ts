/**
 * Small changes to one form or dashboard ("add a notes field", "make mood out of 10", "move sleep
 * to the top"), for assistants that would otherwise rewrite the whole document for one edit. Each
 * change says what it did in a few plain words, so a voice assistant can read the result back.
 *
 * Pure: the caller (the MCP edit_document tool, or the editor applying what was said) loads the
 * document, applies the changes here, validates and saves. describeEdit makes these from speech.
 */
import { documentIdFor } from './documents';
import { newPanel } from './editing';
import { isInputType } from './inputs';
import { insertPanel, movePanel, readingOrder, removePanel } from './layoutEdit';
import type { Dashboard, Panel } from './schema';

export type Place = 'top' | 'bottom' | { before: string } | { after: string };

export type DocChange =
  | { op: 'add_field'; field: { type: string; title: string; options?: Record<string, unknown> }; place?: Place }
  | { op: 'update_field'; field: string; title?: string; type?: string; options?: Record<string, unknown> }
  | { op: 'remove_field'; field: string }
  | { op: 'move_field'; field: string; place: Place }
  | { op: 'add_panel'; panel: Record<string, unknown> & { type: string; title?: string }; place?: Place }
  | { op: 'remove_panel'; panel: string }
  | { op: 'move_panel'; panel: string; place: Place };

/** A change that can't be made, with why, for the assistant to fix and retry. */
export class ChangeError extends Error {}

const FIELD_NAMES: Record<string, string> = {
  'input-number': 'number',
  'input-slider': 'slider',
  'input-select': 'choice',
  'input-toggle': 'yes/no',
  'input-rating': 'rating',
  'input-text': 'text',
  'input-counter': 'counter',
  'input-duration': 'duration',
  'input-date': 'date',
};
const PANEL_NAMES: Record<string, string> = {
  timeseries: 'line chart',
  barchart: 'bar chart',
  stat: 'stat',
  gauge: 'gauge',
  bargauge: 'bar gauge',
  piechart: 'pie chart',
  table: 'table',
  text: 'text panel',
  row: 'section',
};

const isField = (p: Panel) => isInputType(p.type) && typeof p.options?.metric === 'string';
const nameOf = (p: Panel) => p.title || String(p.options?.metric ?? p.id ?? p.type);
const norm = (s: string) => s.trim().toLowerCase();
const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

/** A top-level field by its key (metric) or its title. Fields inside a repeating group aren't reachable here. */
function findField(panels: Panel[], ref: string): number {
  const exact = panels.findIndex((p) => isField(p) && p.options!.metric === ref);
  if (exact >= 0) return exact;
  const named = panels.flatMap((p, i) => (isField(p) && norm(p.title ?? '') === norm(ref) ? [i] : []));
  if (named.length === 1) return named[0];
  if (named.length > 1) throw new ChangeError(`More than one field is called "${ref}"; use its key`);
  throw new ChangeError(`The form has no field "${ref}"; fields inside a repeating group can only be changed with update_document`);
}

/** A top-level panel by its id or its title. */
function findPanel(panels: Panel[], ref: string): number {
  const byId = panels.findIndex((p) => p.id !== undefined && String(p.id) === ref);
  if (byId >= 0) return byId;
  const named = panels.flatMap((p, i) => (norm(p.title ?? '') === norm(ref) && ref.trim() ? [i] : []));
  if (named.length === 1) return named[0];
  if (named.length > 1) throw new ChangeError(`More than one panel is called "${ref}"; use its id`);
  throw new ChangeError(`There's no panel "${ref}"`);
}

/** Moves panels[index] to `place` in reading order; returns the panels and words for where it went. */
function place(panels: Panel[], index: number, where: Place, find: (panels: Panel[], ref: string) => number): { panels: Panel[]; said: string } {
  const order = readingOrder(panels).filter((i) => i !== index);
  if (where === 'bottom') return { panels: movePanel(panels, index, null), said: 'to the bottom' };
  if (where === 'top') return { panels: order.length ? movePanel(panels, index, order[0]) : panels, said: 'to the top' };
  const ref = 'before' in where ? where.before : where.after;
  const other = find(panels, ref);
  if (other === index) throw new ChangeError(`Can't place "${ref}" next to itself`);
  const name = nameOf(panels[other]);
  if ('before' in where) return { panels: movePanel(panels, index, other), said: `before ${name}` };
  const next = order[order.indexOf(other) + 1];
  return { panels: movePanel(panels, index, next ?? null), said: `after ${name}` };
}

/** What changed in a field's options, in words: "max 5 → 10", "unit kg → lb", "4 choices (was 3)", "pick any". */
function optionWords(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const key of Object.keys(after)) {
    if (JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
    if (key === 'choices' && Array.isArray(after[key])) {
      const labels = (after[key] as { label?: string; value?: unknown }[]).map((c) => c.label ?? show(c.value));
      out.push(`choices ${labels.join(', ')}`);
    } else if (key === 'multi') out.push(after[key] === true ? 'pick any' : 'pick one');
    else if (after[key] === undefined || after[key] === null) out.push(`no ${key}`);
    else out.push(before[key] === undefined ? `${key} ${show(after[key])}` : `${key} ${show(before[key])} → ${show(after[key])}`);
  }
  return out;
}

/**
 * Applies `changes` in order to a copy of `doc`. `appMetrics` are the metrics the app's forms
 * already record: a new field gets a key of its own unless it names one. Returns the new document
 * and one phrase per change.
 */
export function applyChanges(doc: Dashboard, kind: 'form' | 'dashboard', changes: DocChange[], appMetrics: Set<string>): { doc: Dashboard; said: string[] } {
  let panels: Panel[] = structuredClone(doc.panels ?? []);
  const taken = new Set(appMetrics);
  for (const p of panels) if (isField(p)) taken.add(p.options!.metric as string);
  const said: string[] = [];

  const formOnly = (op: string) => {
    if (kind !== 'form') throw new ChangeError(`${op} is for forms; a dashboard's panels are changed with add_panel, remove_panel and move_panel`);
  };

  for (const change of changes) {
    switch (change.op) {
      case 'add_field': {
        formOnly(change.op);
        const { type, title } = change.field;
        if (!isInputType(type)) throw new ChangeError(`${type} isn't an input type; see get_guide`);
        const options = { ...change.field.options };
        if (options.metric !== undefined) {
          if (typeof options.metric !== 'string' || !options.metric) throw new ChangeError('A field’s metric is a non-empty string');
          if (panels.some((p) => isField(p) && p.options!.metric === options.metric)) throw new ChangeError(`The form already has a field recording ${options.metric}`);
        } else {
          const base = documentIdFor(title) || 'field';
          let metric = base;
          for (let n = 2; taken.has(metric); n++) metric = `${base}-${n}`;
          options.metric = metric;
        }
        taken.add(options.metric as string);
        const start = newPanel(type, options.metric as string);
        const added = insertPanel(panels, { ...start, title, options: { ...start.options, ...options } }, null);
        panels = added.panels;
        let where = '';
        if (change.place && change.place !== 'bottom') ({ panels, said: where } = place(panels, added.index, change.place, findField));
        said.push(`added ${title} (${FIELD_NAMES[type]})${where ? ` ${where.replace(/^to the /, 'at the ')}` : ''}`);
        break;
      }
      case 'update_field': {
        formOnly(change.op);
        const i = findField(panels, change.field);
        const before = panels[i];
        const words: string[] = [];
        if (change.options && 'metric' in change.options && change.options.metric !== before.options!.metric)
          throw new ChangeError(`A field’s key (metric) can’t change: its entries are recorded under it. Change the title instead, or add a new field`);
        if (change.type !== undefined && change.type !== before.type) {
          if (!isInputType(change.type)) throw new ChangeError(`${change.type} isn't an input type; see get_guide`);
          words.push(`now a ${FIELD_NAMES[change.type]}`);
        }
        if (change.title !== undefined && change.title !== before.title) words.unshift(`renamed to ${change.title}`);
        const options = { ...before.options, ...change.options };
        for (const [k, v] of Object.entries(options)) if (v === null) delete options[k];
        words.push(...optionWords(before.options ?? {}, { ...change.options }));
        panels[i] = { ...before, ...(change.type && { type: change.type }), ...(change.title !== undefined && { title: change.title }), options };
        said.push(words.length ? `${nameOf(before)}: ${words.join(', ')}` : `${nameOf(before)} unchanged`);
        break;
      }
      case 'remove_field': {
        formOnly(change.op);
        const i = findField(panels, change.field);
        said.push(`removed ${nameOf(panels[i])} (what it recorded is kept)`);
        panels = removePanel(panels, i);
        break;
      }
      case 'move_field': {
        formOnly(change.op);
        const i = findField(panels, change.field);
        const name = nameOf(panels[i]);
        const moved = place(panels, i, change.place, findField);
        panels = moved.panels;
        said.push(`moved ${name} ${moved.said}`);
        break;
      }
      case 'add_panel': {
        const { type } = change.panel;
        if (isInputType(type) || type === 'input-group') throw new ChangeError('Add inputs with add_field');
        const start = newPanel(type, 'value');
        const panel = { ...start, ...change.panel, gridPos: { ...start.gridPos, ...(change.panel.gridPos as object) } } as Panel;
        const added = insertPanel(panels, panel, null);
        panels = added.panels;
        let where = '';
        if (change.place && change.place !== 'bottom') ({ panels, said: where } = place(panels, added.index, change.place, findPanel));
        const what = PANEL_NAMES[type] ?? type;
        said.push(`added a ${what}${panel.title ? ` "${panel.title}"` : ''}${where ? ` ${where.replace(/^to the /, 'at the ')}` : ''}`);
        break;
      }
      case 'remove_panel': {
        const i = findPanel(panels, change.panel);
        said.push(`removed ${nameOf(panels[i])}${isField(panels[i]) ? ' (what it recorded is kept)' : ''}`);
        panels = removePanel(panels, i);
        break;
      }
      case 'move_panel': {
        const i = findPanel(panels, change.panel);
        const name = nameOf(panels[i]);
        const moved = place(panels, i, change.place, findPanel);
        panels = moved.panels;
        said.push(`moved ${name} ${moved.said}`);
        break;
      }
    }
  }
  return { doc: { ...doc, panels }, said };
}

/** One line to read back: "Daily log: added Notes (text); Mood: max 5 → 10." */
export function changeSummary(title: string, said: string[]): string {
  return `${title}: ${said.join('; ')}.`;
}
