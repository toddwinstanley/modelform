import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DataSourceResolver } from '../core/datasource';
import type { DataFrame } from '../core/frame';
import { panelSubscriptions, queryPanel } from '../core/datasource';
import { resolveLinks, type LinkData, type ResolvedLink } from '../core/links';
import type { Dashboard, DataLink, Panel } from '../core/schema';
import { parseDuration, parseRange, type TimeRange } from '../core/time';
import { dateMetrics } from '../core/inputs';
import { refreshedVariables, resolveVariables, variableDependents } from '../core/resolveVariables';
import { initialVariableValues, variableInfo, type VariableInfo, type VariableValues, type VarOption } from '../core/variables';
import { LinkMenu, openLinkDefault } from './links';

interface DashboardState {
  dashboard: Dashboard;
  resolve?: DataSourceResolver;
  rawRange: { from: string; to: string };
  setRawRange(r: { from: string; to: string }): void;
  /** Re-evaluated on every refresh so "now" moves forward. */
  range: TimeRange;
  variables: VariableValues;
  /** Options and multi/All settings per variable, with query variables' options as last resolved. */
  variableInfo: Record<string, VariableInfo>;
  /** Query variables whose last refresh failed, by name. */
  variableErrors: Record<string, string>;
  /** False while query variables are being re-run; panels wait for it so they never query with stale values. */
  variablesReady: boolean;
  setVariable(name: string, value: string | string[]): void;
  refresh(): void;
  refreshKey: number;
  /** Results that `-- Dashboard --` panels reuse; a new map whenever the range or variables change. */
  shared: Map<string, Promise<DataFrame[]>>;
  /** Metrics the app's forms record as days, from the `forms` prop. */
  dateMetrics?: ReadonlySet<string>;
  /** Open a single link straight away, or offer a choice of several. */
  openLinks(links: ResolvedLink[], title?: string): void;
  /** The one panel whose tooltip is pinned open (showing its links), so pinning another closes it. */
  pinned: string | null;
  setPinned(id: string | null): void;
}

const Ctx = createContext<DashboardState | null>(null);

export interface DashboardProviderProps {
  dashboard: Dashboard;
  /** Required to render data panels; input-only forms can omit it. */
  resolve?: DataSourceResolver;
  /** Bump to force all panels to re-query (e.g. after the local store changes). */
  refreshKey?: number;
  /**
   * Called to open a data or panel link, e.g. to show a linked Grafana dashboard in the app
   * (see parseDashboardLink). Without it, links open with React Native's Linking.
   */
  onLink?: (link: ResolvedLink) => void;
  /**
   * Variable values to start from in place of the ones saved in the dashboard, e.g. the viewer's
   * last picks. Names the dashboard doesn't have are ignored; a value that's no longer an option
   * falls back as Grafana's selection rules say once query variables have run.
   */
  initialVariables?: VariableValues;
  /** Called with every variable's value after the viewer picks one, e.g. to remember the picks. */
  onVariablesChange?: (values: VariableValues) => void;
  /**
   * The app's forms. A panel showing a field they record as a day (input-date) shows it as a date,
   * 8 Dec 2026, unless the panel picks another date format.
   */
  forms?: Dashboard[];
  children: ReactNode;
}

export function DashboardProvider({ dashboard, resolve, refreshKey: externalKey = 0, onLink, initialVariables, onVariablesChange, forms, children }: DashboardProviderProps) {
  const [rawRange, setRawRange] = useState(dashboard.time ?? { from: 'now-6h', to: 'now' });
  const [tick, setTick] = useState(0);
  const vars = useDashboardVariables(dashboard, resolve, rawRange, tick + externalKey, initialVariables, onVariablesChange);

  const refresh = useCallback(() => setTick((t) => t + 1), []);
  const [pinned, setPinned] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ links: ResolvedLink[]; title?: string } | null>(null);
  const onLinkRef = useRef(onLink);
  useLayoutEffect(() => {
    onLinkRef.current = onLink;
  });
  const open = useCallback((link: ResolvedLink) => (onLinkRef.current ?? openLinkDefault)(link), []);
  const openLinks = useCallback(
    (links: ResolvedLink[], title?: string) => {
      if (links.length === 1) open(links[0]);
      else if (links.length > 1) setMenu({ links, title });
    },
    [open],
  );

  useEffect(() => {
    if (!dashboard.refresh) return;
    let ms: number;
    try {
      ms = parseDuration(dashboard.refresh);
    } catch {
      return;
    }
    const id = setInterval(refresh, Math.max(ms, 5000));
    return () => clearInterval(id);
  }, [dashboard.refresh, refresh]);

  // Both counters only ever increase, so their sum changes whenever either does.
  const refreshKey = tick + externalKey;
  // refreshKey re-resolves relative times like `now-6h`; the shared query cache starts fresh with each range and variable set.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const range = useMemo(() => parseRange(rawRange), [rawRange, refreshKey]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shared = useMemo(() => new Map<string, Promise<DataFrame[]>>(), [range, vars.variables, vars.variableInfo]);

  // Keyed by the metrics, so a new forms array with the same date fields doesn't query again.
  const dateKey = forms ? JSON.stringify([...dateMetrics(forms)]) : '';
  const days = useMemo(() => (dateKey ? new Set<string>(JSON.parse(dateKey)) : undefined), [dateKey]);

  const value = useMemo<DashboardState>(
    () => ({
      dashboard,
      dateMetrics: days,
      resolve,
      rawRange,
      setRawRange,
      range,
      ...vars,
      refresh,
      refreshKey,
      shared,
      openLinks,
      pinned,
      setPinned,
    }),
    [dashboard, days, resolve, rawRange, range, vars, refresh, refreshKey, shared, openLinks, pinned],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <LinkMenu
        links={menu?.links ?? []}
        title={menu?.title}
        visible={!!menu}
        onOpen={(l) => {
          setMenu(null);
          open(l);
        }}
        onClose={() => setMenu(null)}
      />
    </Ctx.Provider>
  );
}

interface VariableState {
  values: VariableValues;
  options: Record<string, VarOption[]>;
  errors: Record<string, string>;
}

/**
 * Variable values plus Grafana's refresh behaviour for query variables: run on load (and on
 * hot reload), again on time range change and on refresh for `refresh: 2`, and for every variable that depends
 * on one the user changes. Requests that arrive mid-run abort it and are merged into the next.
 */
function useDashboardVariables(
  dashboard: Dashboard,
  resolve: DataSourceResolver | undefined,
  rawRange: { from: string; to: string },
  refreshKey: number,
  initialVariables: VariableValues | undefined,
  onVariablesChange: ((values: VariableValues) => void) | undefined,
) {
  const [state, setState] = useState<VariableState>(() => ({ values: startingValues(dashboard, initialVariables), options: {}, errors: {} }));
  const onChangeRef = useRef(onVariablesChange);
  /** Set by a pick, so the values it leads to are reported (and not ones a variable query changed). */
  const picked = useRef(false);
  const [resolving, setResolving] = useState(() => !!resolve && refreshedVariables(dashboard, 'load').length > 0);
  const [runKey, setRunKey] = useState(0);
  const pending = useRef(new Set<string>());
  const stateRef = useRef(state);
  // Callers often pass a fresh resolver each render; it shouldn't restart a run.
  const resolveRef = useRef(resolve);
  // Layout effects run before the passive effects below, so a run always sees this render's values.
  useLayoutEffect(() => {
    stateRef.current = state;
    resolveRef.current = resolve;
    onChangeRef.current = onVariablesChange;
  });

  const schedule = useCallback((names: Iterable<string>) => {
    const before = pending.current.size;
    for (const n of names) pending.current.add(n);
    if (pending.current.size === before) return;
    setResolving(true);
    setRunKey((k) => k + 1);
  }, []);

  // Declared before the effects that schedule work, so a run starts once per runKey rather than
  // once for the commit that scheduled it and again for the runKey bump.
  useEffect(() => {
    if (!pending.current.size) return;
    const resolve = resolveRef.current;
    if (!resolve) {
      pending.current.clear();
      setResolving(false);
      return;
    }
    const names = new Set(pending.current);
    const controller = new AbortController();
    const { values, options } = stateRef.current;
    const finish = (update: (s: VariableState) => VariableState) => {
      if (controller.signal.aborted) return;
      names.forEach((n) => pending.current.delete(n));
      setState(update);
      setResolving(false);
    };
    resolveVariables(dashboard, { values, options, names, resolve, range: parseRange(rawRange), signal: controller.signal }).then(
      (res) =>
        finish((s) => ({
          // Only the re-run variables change, so a pick made while this ran isn't overwritten.
          values: { ...s.values, ...Object.fromEntries([...names].filter((n) => n in res.values).map((n) => [n, res.values[n]])) },
          options: { ...s.options, ...res.options },
          errors: { ...Object.fromEntries(Object.entries(s.errors).filter(([n]) => !names.has(n))), ...res.errors },
        })),
      (e) => finish((s) => ({ ...s, errors: { ...s.errors, ...Object.fromEntries([...names].map((n) => [n, String(e?.message ?? e)])) } })),
    );
    return () => controller.abort();
  }, [runKey, dashboard]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load, and hot reload: keep the user's selections, re-run what Grafana runs on load.
  const [loadedDashboard, setLoadedDashboard] = useState(dashboard);
  if (dashboard !== loadedDashboard) {
    setLoadedDashboard(dashboard);
    setState((s) => ({ ...s, values: { ...initialVariableValues(dashboard), ...s.values } }));
  }
  useEffect(() => {
    const roots = refreshedVariables(dashboard, 'load');
    schedule([...roots, ...variableDependents(dashboard, roots)]);
  }, [dashboard, schedule]);

  // A new range, and every refresh (the refresh button, auto refresh, new data), re-run the variables
  // that refresh on time range change, as Grafana's refresh does: a values() filter then lists what
  // was just recorded.
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const roots = refreshedVariables(dashboard, 'range');
    schedule([...roots, ...variableDependents(dashboard, roots)]);
  }, [rawRange, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const setVariable = useCallback(
    (name: string, value: string | string[]) => {
      picked.current = true;
      setState((s) => ({ ...s, values: { ...s.values, [name]: value } }));
      schedule(variableDependents(dashboard, [name]));
    },
    [dashboard, schedule],
  );

  // Told after the viewer's pick lands, with every value then: several quick picks each count.
  useEffect(() => {
    if (!picked.current) return;
    picked.current = false;
    onChangeRef.current?.(state.values);
  }, [state.values]);

  const info = useMemo(() => variableInfo(dashboard, state.options), [dashboard, state.options]);

  return useMemo(
    () => ({
      variables: state.values,
      variableInfo: info,
      variableErrors: state.errors,
      variablesReady: !resolving,
      setVariable,
    }),
    [state.values, info, state.errors, resolving, setVariable],
  );
}

/** The dashboard's saved values, with `initial` laid over them for the variables it has (constants keep theirs). */
function startingValues(dashboard: Dashboard, initial: VariableValues | undefined): VariableValues {
  const values = initialVariableValues(dashboard);
  if (!initial) return values;
  for (const v of dashboard.templating?.list ?? []) {
    const value = initial[v.name];
    if (v.type === 'constant' || value == null) continue;
    if (typeof value === 'string' || (Array.isArray(value) && value.every((x) => typeof x === 'string'))) values[v.name] = value;
  }
  return values;
}

export function useDashboard(): DashboardState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useDashboard must be used inside <DashboardProvider>');
  return v;
}

export interface PanelData {
  frames: DataFrame[];
  loading: boolean;
  error?: string;
}

const IDLE: PanelData = { frames: [], loading: false };
const NO_DATASOURCE: PanelData = { frames: [], loading: false, error: 'No datasource configured' };

export function usePanelData(panel: Panel, widthPx: number, enabled = true): PanelData {
  const { dashboard, resolve, range, variables, variableInfo, variablesReady, shared, dateMetrics: days } = useDashboard();
  // Width only matters coarsely (it sets maxDataPoints); avoid re-querying on every pixel of resize.
  const widthBucket = Math.ceil(widthPx / 100) * 100;
  const request = useMemo(
    () => (resolve ? { panel, options: { resolve, range, variables, variableInfo, widthPx: widthBucket, dashboard, shared, dateMetrics: days } } : null),
    [panel, resolve, range, variables, variableInfo, widthBucket, dashboard, shared, days],
  );
  // Keyed to the request it answers, so the previous frames stay up while the next query loads.
  const [result, setResult] = useState<{ request: object; frames: DataFrame[]; error?: string } | null>(null);
  // Bumped when a datasource the panel reads tells of a change (live drafts), to query again.
  const [changes, setChanges] = useState(0);

  useEffect(() => {
    if (!enabled || !request) return;
    const sources = panelSubscriptions(request.panel, request.options.resolve);
    if (!sources.length) return;
    const unsubscribe = sources.map((ds) => ds.subscribe!(() => setChanges((n) => n + 1)));
    return () => unsubscribe.forEach((u) => u());
  }, [enabled, request]);

  useEffect(() => {
    if (!enabled || !request || !variablesReady) return;
    const controller = new AbortController();
    queryPanel(request.panel, request.options, controller.signal)
      .then((frames) => !controller.signal.aborted && setResult({ request, frames }))
      .catch((e) => !controller.signal.aborted && setResult({ request, frames: [], error: String(e?.message ?? e) }));
    return () => controller.abort();
  }, [enabled, request, variablesReady, changes]);

  if (!enabled) return IDLE;
  if (!request) return NO_DATASOURCE;
  return { frames: result?.frames ?? [], error: result?.error, loading: !variablesReady || result?.request !== request };
}

/**
 * Resolve a panel's data links (or, without `data`, its panel links) against the dashboard's
 * current variables and time range.
 */
export function usePanelLinks(panel: Panel) {
  const { dashboard, variables, variableInfo, range, openLinks } = useDashboard();
  const resolve = useCallback(
    (links: DataLink[] | undefined, data?: LinkData) =>
      resolveLinks(links, { dashboard, values: variables, info: variableInfo, scoped: panel.scopedVars, range, timezone: dashboard.timezone, data }),
    [dashboard, variables, variableInfo, panel.scopedVars, range],
  );
  return { resolve, openLinks };
}
