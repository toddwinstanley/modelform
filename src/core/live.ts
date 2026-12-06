import type { DataSource, QueryRequest } from './datasource';
import type { DataFrame, FieldType } from './frame';
import type { DataSourceRef, Target } from './schema';

/**
 * A datasource over live forms' drafts: what a form with `"live": true` shows before Save, as it's
 * filled in (a game's score, say). Reference it from a panel with
 * `"datasource": {"type": "modelform-live"}` and targets like:
 *
 *   { "refId": "A", "form": "game", "metric": "home-score" }   the value the form shows now
 *   { "refId": "B", "form": "game", "metric": "$who" }         who's filling it in (groups)
 *   { "refId": "C", "form": "game", "metric": "$updated" }     when it last changed (ms)
 *
 * Each target gives one row, from the most recently changed draft of that form (of any live form
 * without `form`), timestamped when it changed; no draft gives no rows, so panels show `noValue`.
 * The time range doesn't apply. Numbers and toggles give number fields, text gives string fields.
 */
export const LIVE_DATASOURCE_TYPE = 'modelform-live';

/** Whether a panel or target's datasource is the live one. */
export function isLiveDatasource(ref: DataSourceRef | string | null | undefined): boolean {
  return typeof ref === 'object' && ref != null && ref.type === LIVE_DATASOURCE_TYPE;
}

/** One live form's draft, as the app hands it to LiveDataSource. */
export interface LiveDraft {
  /** The form's document id. */
  form: string;
  /** Every input's value as the form shows it, keyed by metric. */
  values: Record<string, unknown>;
  /** When it last changed (ms). */
  updatedAt: number;
  /** When this draft began: the first change after the form's last Save (ms). */
  startedAt?: number;
  /** Whose draft it is, for drafts of other people (a group's), when the app knows. */
  who?: string | null;
}

/** Where the app's drafts come from: the form on this device, or other devices through a server. */
export interface LiveDraftSource {
  drafts(): readonly LiveDraft[];
  /** Called whenever any draft changes or ends. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

export interface LiveTarget extends Target {
  /** The live form's document id. Without it, the most recently changed draft of any live form. */
  form?: string;
}

/** The latest draft for `form` (any form when not given). */
export function latestDraft(drafts: readonly LiveDraft[], form?: string): LiveDraft | undefined {
  let best: LiveDraft | undefined;
  for (const d of drafts) if ((!form || d.form === form) && (!best || d.updatedAt > best.updatedAt)) best = d;
  return best;
}

function cell(v: unknown): { type: FieldType; value: number | string | null } {
  if (v == null) return { type: 'number', value: null };
  if (typeof v === 'number') return { type: 'number', value: Number.isFinite(v) ? v : null };
  if (typeof v === 'boolean') return { type: 'number', value: v ? 1 : 0 };
  if (typeof v === 'string') return { type: 'string', value: v };
  if (Array.isArray(v)) return { type: 'string', value: v.map(String).join(', ') };
  return { type: 'string', value: JSON.stringify(v) };
}

export class LiveDataSource implements DataSource {
  constructor(private readonly source: LiveDraftSource) {}

  async query(request: QueryRequest): Promise<DataFrame[]> {
    const drafts = this.source.drafts();
    const targets = (request.targets as LiveTarget[]).filter((t) => typeof t.metric === 'string' && t.metric);
    return targets.map((t) => {
      const metric = t.metric!;
      const draft = latestDraft(drafts, typeof t.form === 'string' && t.form ? t.form : undefined);
      const raw = !draft ? undefined : metric === '$who' ? (draft.who ?? null) : metric === '$updated' ? draft.updatedAt : draft.values[metric];
      const { type, value } = cell(raw);
      const name = t.alias ?? metric;
      const has = !!draft && raw !== undefined;
      return {
        name,
        refId: t.refId,
        fields: [
          { name: 'Time', type: 'time', values: has ? [draft.updatedAt] : [] },
          { name, type, values: has ? [value] : [], config: { displayName: name } },
        ],
      } satisfies DataFrame;
    });
  }

  subscribe(listener: () => void): () => void {
    return this.source.subscribe(listener);
  }
}

/** A LiveDraftSource the app sets drafts on directly: for tests, and for drafts held in memory. */
export class MemoryLiveDrafts implements LiveDraftSource {
  private list: LiveDraft[] = [];
  private readonly listeners = new Set<() => void>();

  drafts(): readonly LiveDraft[] {
    return this.list;
  }

  /** Replaces the draft of `draft.form` (and `who`), or with `remove`, ends it. */
  set(draft: LiveDraft): void {
    this.list = [...this.list.filter((d) => !(d.form === draft.form && (d.who ?? null) === (draft.who ?? null))), draft];
    this.emit();
  }

  remove(form: string, who: string | null = null): void {
    const next = this.list.filter((d) => !(d.form === form && (d.who ?? null) === who));
    if (next.length === this.list.length) return;
    this.list = next;
    this.emit();
  }

  /** Sets every draft at once. */
  replace(drafts: LiveDraft[]): void {
    this.list = drafts;
    this.emit();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit() {
    for (const l of [...this.listeners]) l();
  }
}
