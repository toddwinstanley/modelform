import type { DataSource, QueryRequest, VariableQueryRequest } from './datasource';
import type { DataFrame } from './frame';
import type { Entry, NewEntry } from './inputs';
import type { DataSourceRef, Target } from './schema';
import { addTime, parseDuration, startOf, type TimeUnit } from './time';
import { ALL, type VarOption } from './variables';

/**
 * A datasource over entries recorded by input forms. Reference it from a panel with
 * `"datasource": {"type": "modelform-local"}` and targets like:
 *
 *   { "refId": "A", "metric": "weight" }                                   raw points
 *   { "refId": "A", "metric": "water", "aggregate": "sum", "bucket": "1d" } daily totals
 *   { "refId": "A", "metric": "mood", "aggregate": "count", "groupBy": "text" }  one series per choice
 *   { "refId": "A", "metric": "sets-weight", "aggregate": "max", "bucket": "1w",
 *     "groupBy": { "field": "sets-exercise" } }                            one series per exercise
 *   { "refId": "A", "metric": "meal-calories", "aggregate": "sum", "bucket": "save" }  one point per save
 *   { "refId": "A", "metric": "lap-time", "where": [{ "field": "track", "value": "$track" }] }  only laps at the picked track
 *
 * A `query` variable whose query is `values(<metric>)` lists the values recorded for that metric, for a
 * `where` to filter by.
 */

export const LOCAL_DATASOURCE_TYPE = 'modelform-local';

/** The type this datasource had before the library was named modelform. Still read, never written. */
const LEGACY_LOCAL_DATASOURCE_TYPE = 'dashkit-local';

/** Whether a panel or target's datasource is the local one, under its current name or its old one. */
export function isLocalDatasource(ref: DataSourceRef | string | null | undefined): boolean {
  return typeof ref === 'object' && ref != null && (ref.type === LOCAL_DATASOURCE_TYPE || ref.type === LEGACY_LOCAL_DATASOURCE_TYPE);
}

export interface EntryStore {
  add(entries: NewEntry[]): Promise<Entry[]>;
  list(query: { metrics: string[]; from?: number; to?: number }): Promise<Entry[]>;
  latest(metric: string): Promise<Entry | undefined>;
  remove(id: string): Promise<void>;
  /**
   * Remove `ids` and add `entries` as one change, so an edited record is never left half
   * saved. Stores without it get a remove of each id followed by an add.
   */
  replace?(ids: string[], entries: NewEntry[]): Promise<Entry[]>;
  /** Subscribe to changes so panels can refresh after a save. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

export type Aggregate = 'none' | 'sum' | 'avg' | 'min' | 'max' | 'count' | 'last';

export interface LocalTarget extends Target {
  metric: string;
  aggregate?: Aggregate;
  /**
   * Bucket size such as "1h", "1d", "1w", "1M", or "auto" to follow the panel's interval;
   * or "save" for one point per Save (the calories of each meal rather than of each day).
   */
  bucket?: string;
  /**
   * "text" splits into one series per distinct text value (e.g. select choices).
   * `{ field }` splits by another input's value recorded in the same Save and, inside an
   * input-group, the same item: the weight of each set by its exercise.
   */
  groupBy?: 'text' | { field: string };
  /** Fill empty buckets with 0. Defaults to true for sum/count. */
  fillZero?: boolean;
  /**
   * Raw points only: "previous" treats each value as holding until the next one, for settings
   * recorded only when they change. The series starts at the range start with the value in
   * effect then and ends at the range end (or now) with the latest value.
   */
  fill?: 'previous';
  /** Display name for the series. */
  alias?: string;
  /**
   * Keeps only entries saved with a matching value of another field (see WhereClause). Clauses are
   * ANDed together. Applied before aggregation, so totals and counts are of the matching saves only.
   */
  where?: WhereClause[];
}

/**
 * Keeps entries whose Save also recorded `field` with one of `value`'s values. Inside an
 * input-group the item has to match too, unless either entry is outside the group (a whole-save
 * field matches every item of its Save). A value is an entry's text, or its number as a string.
 *
 * `value` is usually a variable, `"$track"`: All, or nothing picked, turns the clause off, so saves
 * without the field show too. A specific pick leaves out saves that never recorded the field.
 */
export interface WhereClause {
  field: string;
  value: string | string[];
}

export interface LocalDataSourceOptions {
  /**
   * Display name for a `groupBy: "text"` series, for text that's an id into app data
   * (e.g. a tire set id → its name). Return undefined to keep the text.
   */
  label?(metric: string, text: string): string | undefined;
}

export class LocalDataSource implements DataSource {
  constructor(
    private readonly store: EntryStore,
    private readonly options: LocalDataSourceOptions = {},
  ) {}

  async query(request: QueryRequest): Promise<DataFrame[]> {
    // A target without a metric has nothing to read (a half-written config, say).
    const targets = (request.targets as LocalTarget[]).filter((t) => typeof t.metric === 'string' && t.metric);
    const entries = await this.store.list({
      metrics: [...new Set(targets.flatMap((t) => [t.metric, groupField(t), ...whereClauses(t).map((w) => w.field)]).filter((m): m is string => !!m))],
      from: request.range.from,
      to: request.range.to,
    });
    // fill: previous also needs the value in effect when the range starts (and, filtered, what was saved with it).
    const carriedTargets = targets.filter((t) => t.fill === 'previous' && (t.aggregate ?? 'none') === 'none' && !t.groupBy);
    const carried = carriedTargets.map((t) => t.metric);
    const before = carried.length
      ? await this.store.list({ metrics: [...new Set(carriedTargets.flatMap((t) => [t.metric, ...whereClauses(t).map((w) => w.field)]))], to: request.range.from - 1 })
      : [];
    return targets.flatMap((t) => {
      const keep = whereFilter(whereClauses(t), entries);
      const own = entries.filter((e) => e.metric === t.metric && keep(e));
      let prior: Entry | undefined;
      if (carried.includes(t.metric)) {
        const keepBefore = whereFilter(whereClauses(t), before);
        prior = before.filter((e) => e.metric === t.metric && e.value != null && keepBefore(e)).at(-1);
      }
      const field = groupField(t);
      const siblings = field ? entries.filter((e) => e.metric === field) : undefined;
      return buildFrames(t, prior ? [prior, ...own] : own, request, this.options.label, siblings);
    });
  }

  /**
   * For a `query` variable whose query is `values(<metric>)`: the values recorded for that metric
   * in the time range, most recently saved first, named by the `label` option. Other queries
   * aren't run (null).
   */
  async variableOptions(request: VariableQueryRequest): Promise<VarOption[] | null> {
    const metric = valuesQueryMetric(request.query);
    if (!metric) return null;
    const entries = await this.store.list({ metrics: [metric], from: request.range.from, to: request.range.to });
    const seen = new Set<string>();
    const out: VarOption[] = [];
    for (let i = entries.length - 1; i >= 0; i--) {
      const value = entryKey(entries[i]);
      if (value === undefined || seen.has(value)) continue;
      seen.add(value);
      out.push({ text: this.options.label?.(metric, value) ?? value, value });
    }
    return out;
  }
}

/** The metric of a `values(<metric>)` variable query (a string, or `{ query }` as Grafana saves some), else undefined. */
export function valuesQueryMetric(query: unknown): string | undefined {
  const text = typeof query === 'string' ? query : typeof query === 'object' && query ? (query as { query?: unknown }).query : undefined;
  const m = typeof text === 'string' ? /^\s*values\(\s*([^()\s]+)\s*\)\s*$/.exec(text) : null;
  return m?.[1];
}

/** A target's `where` clauses that can apply: well formed, with something picked. All and empty picks are off. */
export function whereClauses(target: LocalTarget): { field: string; values: string[] }[] {
  if (!Array.isArray(target.where)) return [];
  return target.where.flatMap((w) => {
    if (!w || typeof w.field !== 'string' || !w.field) return [];
    const raw: unknown[] = Array.isArray(w.value) ? w.value : [w.value];
    const values = raw.filter((v) => (typeof v === 'string' && v !== '') || typeof v === 'number').map(String);
    if (!values.length || values.includes(ALL)) return [];
    return [{ field: w.field, values }];
  });
}

/** Whether an entry passes every clause, judged by the clause fields' entries among `pool`. */
function whereFilter(clauses: { field: string; values: string[] }[], pool: Entry[]): (e: Entry) => boolean {
  if (!clauses.length) return () => true;
  const tests = clauses.map(({ field, values }) => {
    const wanted = new Set(values);
    // Per Save, the items (null for a whole-save entry) that recorded a wanted value.
    const matches = new Map<string, (number | null)[]>();
    for (const s of pool) {
      if (s.metric !== field) continue;
      const key = entryKey(s);
      if (key === undefined || !wanted.has(key)) continue;
      const list = matches.get(saveOf(s)) ?? [];
      list.push(s.item ?? null);
      matches.set(saveOf(s), list);
    }
    return (e: Entry) => {
      const items = matches.get(saveOf(e));
      return !!items && (e.item == null || items.some((i) => i == null || i === e.item));
    };
  });
  return (e) => tests.every((t) => t(e));
}

/** The metric a target splits its series by, for `groupBy: { field }`. */
export function groupField(target: LocalTarget): string | undefined {
  const g = target.groupBy;
  return typeof g === 'object' && g && typeof g.field === 'string' && g.field ? g.field : undefined;
}

/** What identifies the Save an entry came from: its id, or for entries recorded before saves had ids, its time. */
const saveOf = (e: Entry) => e.save ?? `@${e.ts}`;

/** Where an entry sits: its Save and, inside an input-group, its item. */
const placeOf = (e: Entry) => `${saveOf(e)}#${e.item ?? ''}`;

/** The value an entry is matched and grouped by: its text, or its number as a string. */
const entryKey = (e: Entry): string | undefined => e.text ?? (e.value != null ? String(e.value) : undefined);

export function buildFrames(
  target: LocalTarget,
  entries: Entry[],
  request: Pick<QueryRequest, 'range' | 'intervalMs'>,
  label?: LocalDataSourceOptions['label'],
  /** For `groupBy: { field }`: that field's entries, whose values name the series. */
  siblings: Entry[] = [],
): DataFrame[] {
  const sorted = [...entries].sort((a, b) => a.ts - b.ts);
  const field = groupField(target);
  // The field's value at each place (Save and item), for splitting by it.
  const byPlace = new Map<string, string>();
  if (field) for (const s of siblings) byPlace.set(placeOf(s), s.text ?? String(s.value));
  const split = target.groupBy === 'text' || !!field;
  const groups = new Map<string | undefined, Entry[]>();
  for (const e of sorted) {
    // A field saved once for the whole Save (outside the group) names every item's series.
    const key = target.groupBy === 'text' ? e.text ?? String(e.value) : field ? byPlace.get(placeOf(e)) ?? (e.item != null ? byPlace.get(`${saveOf(e)}#`) : undefined) : undefined;
    // Split by a field, an entry with nothing in that field belongs to no series.
    if (field && key === undefined) continue;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  if (!groups.size && !split) groups.set(undefined, []);

  const aggregate = target.aggregate ?? (target.groupBy === 'text' ? 'count' : 'none');
  const name = target.alias ?? target.metric;
  const labelKey = field ?? target.metric;

  return [...groups].map(([group, rows]) => {
    let times: number[];
    let values: (number | null)[];
    // A text field's points (free text, or a choice whose values aren't numbers) are its text: a table
    // column of notes, or a stat of the latest one.
    if (aggregate === 'none' && target.fill !== 'previous' && rows.length && rows.every((e) => e.value == null && e.text != null)) {
      const display = group == null ? name : label?.(labelKey, group) ?? group;
      return {
        name,
        refId: target.refId,
        fields: [
          { name: 'Time', type: 'time', values: rows.map((e) => e.ts) },
          { name: display, type: 'string', values: rows.map((e) => e.text), labels: group != null ? { [labelKey]: group } : undefined, config: { displayName: display } },
        ],
      } satisfies DataFrame;
    }
    if (aggregate === 'none') {
      const points = rows.filter((e) => target.fill !== 'previous' || e.value != null);
      times = points.map((e) => e.ts);
      values = points.map((e) => e.value);
      if (target.fill === 'previous' && group == null && values.length) {
        const { from, to } = request.range;
        if (times[0] < from) times[0] = from;
        const end = Math.min(to, Date.now());
        if (times[times.length - 1] < end) {
          times.push(end);
          values.push(values[values.length - 1]);
        }
      }
    } else if (target.bucket === 'save') {
      ({ times, values } = perSave(rows, aggregate));
    } else {
      const bucket = !target.bucket || target.bucket === 'auto' ? request.intervalMs : target.bucket;
      const fill = target.fillZero ?? (aggregate === 'sum' || aggregate === 'count');
      ({ times, values } = bucketize(rows, aggregate, bucket, request.range, fill));
    }
    const display = group == null ? name : label?.(labelKey, group) ?? group;
    return {
      name,
      refId: target.refId,
      fields: [
        { name: 'Time', type: 'time', values: times },
        {
          name: display,
          type: 'number',
          values,
          labels: group != null ? { [labelKey]: group } : undefined,
          config: { displayName: display },
        },
      ],
    } satisfies DataFrame;
  });
}

/** One point per Save, at its time: the aggregate of that Save's values. */
function perSave(rows: Entry[], aggregate: Exclude<Aggregate, 'none'>) {
  const saves = new Map<string, { ts: number; values: number[] }>();
  for (const e of rows) {
    const v = aggregate === 'count' ? 1 : e.value;
    if (v == null) continue;
    const s = saves.get(saveOf(e)) ?? { ts: e.ts, values: [] };
    s.values.push(v);
    saves.set(saveOf(e), s);
  }
  const points = [...saves.values()].sort((a, b) => a.ts - b.ts);
  return { times: points.map((p) => p.ts), values: points.map((p) => reduce(p.values, aggregate)) };
}

function reduce(vs: number[], aggregate: Exclude<Aggregate, 'none'>): number {
  switch (aggregate) {
    case 'sum':
    case 'count':
      return vs.reduce((a, b) => a + b, 0);
    case 'avg':
      return vs.reduce((a, b) => a + b, 0) / vs.length;
    case 'min':
      return Math.min(...vs);
    case 'max':
      return Math.max(...vs);
    case 'last':
      return vs[vs.length - 1];
  }
}

function bucketize(
  rows: Entry[],
  aggregate: Exclude<Aggregate, 'none'>,
  bucket: string | number,
  range: { from: number; to: number },
  fillZero: boolean,
) {
  const step = bucketStepper(bucket);
  const sums = new Map<number, number[]>();
  for (const e of rows) {
    const key = step.floor(e.ts);
    const v = aggregate === 'count' ? 1 : e.value;
    if (v == null) continue;
    sums.set(key, [...(sums.get(key) ?? []), v]);
  }

  const keys = fillZero ? step.range(range.from, range.to) : [...sums.keys()].sort((a, b) => a - b);
  const values = keys.map((k) => {
    const vs = sums.get(k);
    return vs?.length ? reduce(vs, aggregate) : fillZero ? 0 : null;
  });
  return { times: keys, values };
}

/** Calendar-aware buckets for 1d/1w/1M/1y (respecting local midnight and DST); fixed-width otherwise. */
function bucketStepper(bucket: string | number) {
  const m = typeof bucket === 'string' ? /^1([dwMy])$/.exec(bucket) : null;
  if (m) {
    const unit = m[1] as TimeUnit;
    const floor = (t: number) => startOf(new Date(t), unit).getTime();
    return {
      floor,
      range(from: number, to: number) {
        const out: number[] = [];
        for (let t = floor(from); t <= to; t = addTime(new Date(t), 1, unit).getTime()) out.push(t);
        return out;
      },
    };
  }
  const size = typeof bucket === 'number' ? bucket : parseDuration(bucket);
  const offset = new Date().getTimezoneOffset() * 60_000;
  const floor = (t: number) => Math.floor((t - offset) / size) * size + offset;
  return {
    floor,
    range(from: number, to: number) {
      const out: number[] = [];
      for (let t = floor(from); t <= to && out.length < 5000; t += size) out.push(t);
      return out;
    },
  };
}

/** In-memory EntryStore for tests, previews and web. */
export class MemoryEntryStore implements EntryStore {
  private entries: Entry[] = [];
  private listeners = new Set<() => void>();
  private nextId = 1;

  constructor(seed: NewEntry[] = []) {
    this.entries = seed.map((e) => ({ ...e, id: String(this.nextId++) }));
  }

  async add(entries: NewEntry[]) {
    const added = entries.map((e) => ({ ...e, id: String(this.nextId++) }));
    this.entries.push(...added);
    this.emit();
    return added;
  }

  async list({ metrics, from = -Infinity, to = Infinity }: { metrics: string[]; from?: number; to?: number }) {
    return this.entries.filter((e) => metrics.includes(e.metric) && e.ts >= from && e.ts <= to).sort((a, b) => a.ts - b.ts);
  }

  async latest(metric: string) {
    return this.entries.filter((e) => e.metric === metric).sort((a, b) => b.ts - a.ts)[0];
  }

  async remove(id: string) {
    this.entries = this.entries.filter((e) => e.id !== id);
    this.emit();
  }

  async replace(ids: string[], entries: NewEntry[]) {
    const added = entries.map((e) => ({ ...e, id: String(this.nextId++) }));
    this.entries = [...this.entries.filter((e) => !ids.includes(e.id)), ...added];
    this.emit();
    return added;
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }
}
