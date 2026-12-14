import { fieldDisplayName, toMillis, type DataFrame, type Field, type FieldType } from './frame';

/** A panel's `transformations` entry. */
export interface Transformation {
  id: string;
  options?: Record<string, any>;
  disabled?: boolean;
}

type Transformer = (frames: DataFrame[], options: Record<string, any>) => DataFrame[];

const mapFields = (frames: DataFrame[], fn: (fields: Field[]) => Field[]) => frames.map((f) => ({ ...f, fields: fn(f.fields) }));

/** `/pattern/flags` or a bare pattern, as Grafana's regex options accept. */
function toRegExp(pattern: string): RegExp | undefined {
  const m = /^\/(.*)\/([a-z]*)$/.exec(pattern);
  try {
    return m ? new RegExp(m[1], m[2]) : new RegExp(pattern);
  } catch {
    return undefined;
  }
}

function nameMatcher(spec: { names?: string[]; pattern?: string } | undefined): ((name: string) => boolean) | undefined {
  if (!spec || (!spec.names?.length && !spec.pattern)) return undefined;
  const re = spec.pattern ? toRegExp(spec.pattern) : undefined;
  return (name) => !!spec.names?.includes(name) || !!re?.test(name);
}

/** What groupingToMatrix puts where a row has no value for a column. Grafana's default is "empty". */
const EMPTY: Record<string, unknown> = { null: null, empty: '', zero: 0, true: true, false: false };

function convert(field: Field, to: string, opts: { dateFormat?: string; joinWith?: string }): Field {
  const map = (fn: (v: unknown) => unknown, type: FieldType): Field => ({ ...field, type, values: field.values.map((v) => (v == null ? null : fn(v))) });
  switch (to) {
    case 'number':
      return map((v) => {
        if (typeof v === 'string' && !v.trim()) return null;
        const n = typeof v === 'boolean' ? Number(v) : field.type === 'time' ? toMillis(v) : Number(v);
        return Number.isFinite(n) ? n : null;
      }, 'number');
    case 'string':
      return map((v) => {
        if (field.type === 'time') return formatDate(toMillis(v), opts.dateFormat);
        if (Array.isArray(v)) return v.join(opts.joinWith ?? ',');
        return typeof v === 'object' ? JSON.stringify(v) : String(v);
      }, 'string');
    case 'time':
      return map((v) => {
        const n = typeof v === 'string' && !/^-?\d+(\.\d+)?$/.test(v.trim()) ? Date.parse(v) : Number(v);
        return Number.isFinite(n) ? n : null;
      }, 'time');
    case 'boolean':
      return map((v) => v === true || v === 1 || (typeof v === 'string' && ['true', '1', 'yes', 'on'].includes(v.trim().toLowerCase())), 'boolean');
    case 'other':
      return { ...field, type: 'other' };
    default:
      return field;
  }
}

/** Grafana's default "YYYY-MM-DD HH:mm:ss", plus the other moment tokens in common use, in local time. */
function formatDate(ms: number, format = 'YYYY-MM-DD HH:mm:ss'): string {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  const tokens: Record<string, string> = {
    YYYY: String(d.getFullYear()),
    YY: pad(d.getFullYear() % 100),
    MM: pad(d.getMonth() + 1),
    DD: pad(d.getDate()),
    HH: pad(d.getHours()),
    mm: pad(d.getMinutes()),
    ss: pad(d.getSeconds()),
    SSS: pad(d.getMilliseconds(), 3),
  };
  return format.replace(/YYYY|YY|MM|DD|HH|mm|ss|SSS/g, (t) => tokens[t]);
}

/**
 * A binary operand: a field's name or display name, or a number. Grafana writes it as a bare string
 * (older dashboards) or as `{ matcher: { id: "byName", options } }` / `{ fixed }` (newer ones).
 */
type Operand = string | number | { matcher?: { id?: string; options?: unknown }; fixed?: string | number };

const operandName = (o: Operand | undefined): string | undefined =>
  o == null ? undefined : typeof o === 'object' ? (o.matcher?.options ?? o.fixed)?.toString() : String(o);

const OPERATORS: Record<string, (a: number, b: number) => number> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '%': (a, b) => a % b,
  '^': (a, b) => a ** b,
};

/** Grafana's reducer ids, as reduceRow takes them, over the row's non-null numbers. */
const ROW_REDUCERS: Record<string, { label: string; fn: (vs: number[]) => number | null }> = {
  sum: { label: 'Total', fn: (vs) => (vs.length ? vs.reduce((a, b) => a + b, 0) : null) },
  mean: { label: 'Mean', fn: (vs) => (vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null) },
  min: { label: 'Min', fn: (vs) => (vs.length ? Math.min(...vs) : null) },
  max: { label: 'Max', fn: (vs) => (vs.length ? Math.max(...vs) : null) },
  first: { label: 'First', fn: (vs) => vs[0] ?? null },
  last: { label: 'Last', fn: (vs) => vs.at(-1) ?? null },
  count: { label: 'Count', fn: (vs) => vs.length },
  range: { label: 'Range', fn: (vs) => (vs.length ? Math.max(...vs) - Math.min(...vs) : null) },
};

const asNumber = (v: unknown): number | null => {
  if (v == null || v === '' || typeof v === 'boolean') return v === true ? 1 : v === false ? 0 : null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** A new number field computed per row of one frame, or undefined when the options don't fit the frame. */
function calculate(frame: DataFrame, multiple: boolean, options: Record<string, any>): Field | undefined {
  const rows = frame.fields[0]?.values.length ?? 0;
  const find = (name: string) => frame.fields.find((f) => f.name === name || fieldDisplayName(f, frame, multiple) === name);
  const mode = options.mode ?? 'reduceRow';
  if (mode === 'binary') {
    const { left, right, operator = '*' } = (options.binary ?? {}) as { left?: Operand; right?: Operand; operator?: string };
    const op = OPERATORS[operator];
    const [l, r] = [operandName(left), operandName(right)];
    if (!op || l == null || r == null) return;
    // A name that isn't a field is a number, as Grafana reads the "2" in "A * 2".
    const side = (name: string): ((i: number) => number | null) | undefined => {
      const f = find(name);
      if (f) return (i) => asNumber(f.values[i]);
      const n = asNumber(name);
      return n == null ? undefined : () => n;
    };
    const [a, b] = [side(l), side(r)];
    if (!a || !b) return;
    const values = Array.from({ length: rows }, (_, i) => {
      const [x, y] = [a(i), b(i)];
      if (x == null || y == null) return null;
      const v = op(x, y);
      return Number.isFinite(v) ? v : null;
    });
    return { name: options.alias || `${l} ${operator} ${r}`, type: 'number', values };
  }
  if (mode === 'reduceRow') {
    const { reducer = 'sum', include } = (options.reduce ?? {}) as { reducer?: string; include?: string[] };
    const red = ROW_REDUCERS[reducer];
    if (!red) return;
    const fields = include?.length ? include.map(find).filter((f): f is Field => !!f) : frame.fields.filter((f) => f.type === 'number');
    if (!fields.length) return;
    const values = Array.from({ length: rows }, (_, i) => red.fn(fields.map((f) => asNumber(f.values[i])).filter((v): v is number => v != null)));
    return { name: options.alias || red.label, type: 'number', values };
  }
}

/** Grafana's value matchers for filterByValue, by id. A null value matches only isNull. */
const VALUE_MATCHERS: Record<string, (v: unknown, o: Record<string, any>) => boolean> = {
  greater: (v, o) => asNumber(v) != null && asNumber(v)! > Number(o.value),
  greaterOrEqual: (v, o) => asNumber(v) != null && asNumber(v)! >= Number(o.value),
  lower: (v, o) => asNumber(v) != null && asNumber(v)! < Number(o.value),
  lowerOrEqual: (v, o) => asNumber(v) != null && asNumber(v)! <= Number(o.value),
  equal: (v, o) => v != null && (v === o.value || (asNumber(v) != null && asNumber(v) === asNumber(o.value))),
  notEqual: (v, o) => v != null && !VALUE_MATCHERS.equal(v, o),
  isNull: (v) => v == null,
  isNotNull: (v) => v != null,
  range: (v, o) => asNumber(v) != null && asNumber(v)! >= Number(o.from) && asNumber(v)! <= Number(o.to),
  regex: (v, o) => v != null && !!toRegExp(String(o.value ?? ''))?.test(String(v)),
};

const TRANSFORMERS: Record<string, Transformer> = {
  // A field computed per row: from two fields, or a field and a number (binary), or across fields
  // (reduceRow). Several frames are joined on time first, as Grafana does, so the entries of one
  // Save (which share a time) meet in one row: yield ÷ dose per shot. A row missing a value, or a
  // division by zero, gives null.
  calculateField: (frames, options) => {
    const joined = frames.length > 1 ? TRANSFORMERS.joinByField(frames, {}) : frames;
    const multiple = joined.length > 1;
    return joined.map((frame) => {
      const field = calculate(frame, multiple, options);
      if (!field) return frame;
      const time = frame.fields.find((f) => f.type === 'time');
      return { ...frame, fields: options.replaceFields ? [...(time ? [time] : []), field] : [...frame.fields, field] };
    });
  },
  convertFieldType: (frames, { conversions = [] }) =>
    frames.map((frame) => ({
      ...frame,
      fields: frame.fields.map((f) => {
        const name = fieldDisplayName(f, frame, frames.length > 1);
        const c = (conversions as { targetField?: string; destinationType?: string; dateFormat?: string; joinWith?: string }[]).find(
          (c) => c.targetField === f.name || c.targetField === name,
        );
        return c?.destinationType ? convert(f, c.destinationType, c) : f;
      }),
    })),
  // Long rows (row, column, value) to a table with one row per row value and one column per column value, each
  // in the order first seen. The first column is named "row\\column", as Grafana names it.
  groupingToMatrix: (frames, { columnField = 'Time', rowField = 'Time', valueField = 'Value', emptyValue = 'empty' }) =>
    frames.map((frame) => {
      const byName = (n: string) => frame.fields.find((f) => f.name === n || fieldDisplayName(f, frame, frames.length > 1) === n);
      const [col, row, val] = [byName(columnField), byName(rowField), byName(valueField)];
      if (!col || !row || !val) return frame;
      const rows: unknown[] = [];
      const cols: unknown[] = [];
      const cells = new Map<unknown, Map<unknown, unknown>>();
      row.values.forEach((r, i) => {
        const c = col.values[i];
        if (!cells.has(r)) {
          cells.set(r, new Map());
          rows.push(r);
        }
        if (!cols.includes(c)) cols.push(c);
        cells.get(r)!.set(c, val.values[i]);
      });
      const empty = emptyValue in EMPTY ? EMPTY[emptyValue] : '';
      return {
        ...frame,
        fields: [
          { name: `${rowField}\\${columnField}`, type: row.type, values: rows },
          ...cols.map((c) => ({
            name: String(c),
            type: val.type,
            config: val.config,
            values: rows.map((r) => {
              const line = cells.get(r)!;
              return line.has(c) ? line.get(c) : empty;
            }),
          })),
        ],
      };
    }),
  // Outer join of every frame on one field (default: each frame's time field), sorted by it, so
  // series recorded at different times share one table. Rows a frame has no value for are null.
  joinByField: (frames, { byField }: { byField?: string }) => {
    const keyOf = (frame: DataFrame) =>
      byField ? frame.fields.find((f) => f.name === byField || fieldDisplayName(f, frame, frames.length > 1) === byField) : frame.fields.find((f) => f.type === 'time');
    const keyed = frames.map((frame) => ({ frame, key: keyOf(frame) })).filter((x): x is { frame: DataFrame; key: Field } => !!x.key);
    if (keyed.length < 2) return frames;
    const norm = (v: unknown, key: Field) => (key.type === 'time' ? toMillis(v) : v);
    const keys = [...new Set(keyed.flatMap(({ key }) => key.values.map((v) => norm(v, key))))].sort((a: any, b: any) => (a < b ? -1 : a > b ? 1 : 0));
    const first = keyed[0].key;
    return [
      {
        fields: [
          { ...first, values: keys },
          ...keyed.flatMap(({ frame, key }) => {
            const at = new Map(key.values.map((v, i) => [norm(v, key), i]));
            return frame.fields
              .filter((f) => f !== key)
              .map((f) => ({ ...f, config: { displayName: fieldDisplayName(f, frame, frames.length > 1), ...f.config }, values: keys.map((k) => (at.has(k) ? f.values[at.get(k)!] : null)) }));
          }),
        ],
      },
    ];
  },
  // Keeps (type "include", the default) or drops ("exclude") the rows whose values match the filters: all of
  // them with match "all", else any (the default), as Grafana's filterByValue does. A filter on a field a frame
  // doesn't have never matches; an unknown matcher id leaves the frames as they are.
  filterByValue: (frames, { filters = [], type = 'include', match = 'any' }) => {
    const list = filters as { fieldName?: string; config?: { id?: string; options?: Record<string, any> } }[];
    if (!list.length || list.some((f) => !VALUE_MATCHERS[f.config?.id ?? ''])) return frames;
    return frames.map((frame) => {
      const multiple = frames.length > 1;
      const tests = list.map((f) => {
        const field = frame.fields.find((x) => x.name === f.fieldName || fieldDisplayName(x, frame, multiple) === f.fieldName);
        const test = VALUE_MATCHERS[f.config!.id!];
        return (i: number) => !!field && test(field.values[i], f.config?.options ?? {});
      });
      const rows = frame.fields[0]?.values.length ?? 0;
      const keep = Array.from({ length: rows }, (_, i) => {
        const hit = match === 'all' ? tests.every((t) => t(i)) : tests.some((t) => t(i));
        return type === 'exclude' ? !hit : hit;
      });
      return { ...frame, fields: frame.fields.map((f) => ({ ...f, values: f.values.filter((_, i) => keep[i]) })) };
    });
  },
  filterFieldsByName: (frames, { include, exclude }) => {
    const inc = nameMatcher(include);
    const exc = nameMatcher(exclude);
    return mapFields(frames, (fields) => fields.filter((f) => (!inc || inc(f.name)) && !exc?.(f.name)));
  },
  organize: (frames, { excludeByName = {}, indexByName = {}, renameByName = {} }) =>
    mapFields(frames, (fields) =>
      fields
        .filter((f) => !excludeByName[f.name])
        .map((f, i) => ({ f, i, at: indexByName[f.name] ?? Infinity }))
        .sort((a, b) => a.at - b.at || a.i - b.i)
        // Grafana renames through displayName and keeps the name, so byName overrides still match.
        .map(({ f }) => (renameByName[f.name] ? { ...f, config: { ...f.config, displayName: renameByName[f.name] } } : f)),
    ),
};

/** Outer join of frames on each one's time field (or `byField`), as Grafana's joinByField does: one frame, a column per series. */
export function joinFrames(frames: DataFrame[], byField?: string): DataFrame[] {
  return TRANSFORMERS.joinByField(frames, { byField });
}

/**
 * Applies a panel's transformations in order. Ones modelform doesn't implement are skipped,
 * so their panels render the untransformed data as they did before transformations were supported.
 */
/**
 * A table's results as one frame when it has several queries, so each query is a column beside the others
 * (product, quantity and store of every Save) rather than only the first query being shown. Rows are matched
 * on time; within one time (the items of a repeating group share their Save's time) the nth row of each query
 * meets the nth of the others. Left as they are when a query has no time field, or when the panel already
 * joins (joinByField) or reshapes (groupingToMatrix) its frames itself.
 */
export function joinTableFrames(frames: DataFrame[], transformations: Transformation[] | undefined): DataFrame[] {
  if (frames.length < 2) return frames;
  if ((transformations ?? []).some((t) => !t.disabled && (t.id === 'joinByField' || t.id === 'groupingToMatrix'))) return frames;
  const times = frames.map((frame) => frame.fields.find((f) => f.type === 'time'));
  if (times.some((t) => !t)) return frames;
  // Each row's key: its time, and how many rows of that time came before it in its frame.
  const keysOf = (time: Field) => {
    const seen = new Map<number, number>();
    return time.values.map((v) => {
      const t = toMillis(v);
      const n = seen.get(t) ?? 0;
      seen.set(t, n + 1);
      return [t, n] as const;
    });
  };
  const frameKeys = times.map((t) => keysOf(t!));
  const id = ([t, n]: readonly [number, number]) => `${t}#${n}`;
  const all = new Map<string, readonly [number, number]>();
  for (const keys of frameKeys) for (const k of keys) all.set(id(k), k);
  const rows = [...all.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const first = times[0]!;
  return [
    {
      fields: [
        { ...first, values: rows.map(([t]) => t) },
        ...frames.flatMap((frame, i) => {
          const at = new Map(frameKeys[i].map((k, row) => [id(k), row]));
          return frame.fields
            .filter((f) => f !== times[i])
            .map((f) => ({
              ...f,
              config: { displayName: fieldDisplayName(f, frame, true), ...f.config },
              values: rows.map((k) => (at.has(id(k)) ? f.values[at.get(id(k))!] : null)),
            }));
        }),
      ],
    },
  ];
}

export function applyTransformations(frames: DataFrame[], transformations: Transformation[] | undefined): DataFrame[] {
  let out = frames;
  for (const t of transformations ?? []) {
    const fn = !t.disabled && TRANSFORMERS[t.id];
    if (fn) out = fn(out, t.options ?? {});
  }
  return out;
}
