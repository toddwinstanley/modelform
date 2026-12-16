// @vitest-environment jsdom
import './render/dom';
import { act, useState } from 'react';
import { describe, expect, it } from 'vitest';
import {
  ALL,
  applyTemplate,
  copyPanels,
  DashboardProvider,
  interpolateValues,
  LocalDataSource,
  MemoryEntryStore,
  queryPanel,
  renameMetrics,
  renameVariableMetrics,
  useDashboard,
  valuesQueryMetric,
  type AppTemplate,
  type Dashboard,
  type DataFrame,
  type LocalTarget,
  type NewEntry,
  type Panel,
  type TemplateVariable,
  type VariableValues,
} from '../src';
import { render, settle } from './render/render';

const DAY = 86_400_000;
const T0 = new Date(2026, 10, 2, 12).getTime();
const range = { from: T0 - DAY / 2, to: T0 + 10 * DAY };
const request = (targets: LocalTarget[]) => ({ targets, range, intervalMs: DAY, maxDataPoints: 100 });

/** One save: each value an entry of the same save, at day `day`. */
let saves = 0;
function save(day: number, values: Record<string, number | string | (number | string)[]>, item?: number): NewEntry[] {
  const id = `s${++saves}`;
  return Object.entries(values).flatMap(([metric, v]) =>
    (Array.isArray(v) ? v : [v]).map((x) => ({
      metric,
      value: typeof x === 'number' ? x : null,
      text: typeof x === 'string' ? x : null,
      ts: T0 + day * DAY,
      save: id,
      item: item ?? null,
    })),
  );
}

const numbers = (frames: DataFrame[]) => frames.map((f) => f.fields[1].values);

describe('where on local targets', () => {
  const laps = () =>
    new MemoryEntryStore([
      ...save(0, { track: 'laguna', 'lap-time': 92 }),
      ...save(0, { track: 'sonoma', 'lap-time': 101 }),
      ...save(1, { track: 'laguna', 'lap-time': 90 }),
      ...save(2, { 'lap-time': 95 }), // no track recorded
    ]);

  it('keeps only saves with a picked value', async () => {
    const ds = new LocalDataSource(laps());
    const frames = await ds.query(request([{ refId: 'A', metric: 'lap-time', where: [{ field: 'track', value: ['laguna'] }] }]));
    expect(numbers(frames)).toEqual([[92, 90]]);
  });

  it('filters before aggregating, so counts and totals are of the matching saves', async () => {
    const ds = new LocalDataSource(laps());
    const frames = await ds.query(request([{ refId: 'A', metric: 'lap-time', aggregate: 'count', bucket: '1d', where: [{ field: 'track', value: 'laguna' }] }]));
    expect(frames[0].fields[1].values.slice(0, 3)).toEqual([1, 1, 0]);
  });

  it('is off for All or nothing picked, so saves without the field show too', async () => {
    const ds = new LocalDataSource(laps());
    for (const value of [[ALL], [], '']) {
      const frames = await ds.query(request([{ refId: 'A', metric: 'lap-time', where: [{ field: 'track', value }] }]));
      expect(numbers(frames)).toEqual([[92, 101, 90, 95]]);
    }
  });

  it('matches any picked value, and needs every clause', async () => {
    const store = laps();
    await store.add(save(3, { track: 'sonoma', car: 'miata', 'lap-time': 99 }));
    const ds = new LocalDataSource(store);
    const any = await ds.query(request([{ refId: 'A', metric: 'lap-time', where: [{ field: 'track', value: ['laguna', 'sonoma'] }] }]));
    expect(numbers(any)).toEqual([[92, 101, 90, 99]]);
    const both = await ds.query(
      request([{ refId: 'A', metric: 'lap-time', where: [{ field: 'track', value: ['sonoma'] }, { field: 'car', value: ['miata'] }] }]),
    );
    expect(numbers(both)).toEqual([[99]]);
  });

  it('matches a multi-select field by any of its values, and numbers and toggles as text', async () => {
    const store = new MemoryEntryStore([
      ...save(0, { tags: ['wet', 'night'], 'wet-tires': 1, rating: 4, 'lap-time': 110 }),
      ...save(1, { tags: ['dry'], 'wet-tires': 0, rating: 5, 'lap-time': 95 }),
    ]);
    const ds = new LocalDataSource(store);
    const q = (field: string, value: string) => ds.query(request([{ refId: 'A', metric: 'lap-time', where: [{ field, value }] }]));
    expect(numbers(await q('tags', 'night'))).toEqual([[110]]);
    expect(numbers(await q('wet-tires', '0'))).toEqual([[95]]);
    expect(numbers(await q('rating', '4'))).toEqual([[110]]);
  });

  it('matches the same item inside an input-group, and a whole-save field matches every item', async () => {
    const store = new MemoryEntryStore([
      ...save(0, { session: 'heavy' }),
    ]);
    const sid = (await store.list({ metrics: ['session'] }))[0].save!;
    const item = (n: number, values: Record<string, number | string>) =>
      Object.entries(values).map(([metric, v]) => ({ metric, value: typeof v === 'number' ? v : null, text: typeof v === 'string' ? v : null, ts: T0, save: sid, item: n }));
    await store.add([...item(0, { exercise: 'bench', weight: 80 }), ...item(1, { exercise: 'squat', weight: 120 }), ...item(2, { exercise: 'bench', weight: 85 })]);
    await store.add(save(1, { session: 'light', exercise: 'bench', weight: 60 }, 0));

    const ds = new LocalDataSource(store);
    const q = (where: LocalTarget['where']) => ds.query(request([{ refId: 'A', metric: 'weight', where }]));
    expect(numbers(await q([{ field: 'exercise', value: 'bench' }]))).toEqual([[80, 85, 60]]);
    expect(numbers(await q([{ field: 'session', value: 'heavy' }]))).toEqual([[80, 120, 85]]);
    expect(numbers(await q([{ field: 'session', value: 'heavy' }, { field: 'exercise', value: 'squat' }]))).toEqual([[120]]);
  });

  it('carries in only a prior value that matches, for fill: previous', async () => {
    const store = new MemoryEntryStore([
      ...save(-3, { car: 'miata', pressure: 30 }),
      ...save(-2, { car: 'civic', pressure: 35 }),
      ...save(1, { car: 'miata', pressure: 31 }),
    ]);
    const ds = new LocalDataSource(store);
    const frames = await ds.query(request([{ refId: 'A', metric: 'pressure', fill: 'previous', where: [{ field: 'car', value: 'miata' }] }]));
    expect(frames[0].fields[1].values.slice(0, 2)).toEqual([30, 31]);
  });

  it('ignores malformed clauses', async () => {
    const ds = new LocalDataSource(laps());
    const where = [{ field: '', value: 'x' }, null, { value: 'laguna' }] as unknown as LocalTarget['where'];
    expect(numbers(await ds.query(request([{ refId: 'A', metric: 'lap-time', where }])))).toEqual([[92, 101, 90, 95]]);
  });
});

describe('groupBy a field saved outside the input-group', () => {
  it('names every item of the save after it', async () => {
    const store = new MemoryEntryStore(save(0, { session: 'heavy' }));
    const sid = (await store.list({ metrics: ['session'] }))[0].save!;
    await store.add([0, 1].map((n) => ({ metric: 'weight', value: 80 + n, text: null, ts: T0, save: sid, item: n })));
    const frames = await new LocalDataSource(store).query(request([{ refId: 'A', metric: 'weight', groupBy: { field: 'session' } }]));
    expect(frames.map((f) => [f.fields[1].name, f.fields[1].values])).toEqual([['heavy', [80, 81]]]);
  });
});

describe('values() variable query', () => {
  it('lists the recorded values in the range, most recent first, named by label', async () => {
    const store = new MemoryEntryStore([
      ...save(0, { track: 'laguna' }),
      ...save(1, { track: 'sonoma' }),
      ...save(2, { track: 'laguna' }),
      ...save(20, { track: 'thunderhill' }), // outside the range
    ]);
    const ds = new LocalDataSource(store, { label: (m, t) => (m === 'track' && t === 'laguna' ? 'Laguna Seca' : undefined) });
    expect(await ds.variableOptions({ query: 'values(track)', range })).toEqual([
      { text: 'Laguna Seca', value: 'laguna' },
      { text: 'sonoma', value: 'sonoma' },
    ]);
    expect(await ds.variableOptions({ query: { query: ' values( track ) ' }, range })).toHaveLength(2);
  });

  it('runs nothing for other queries', async () => {
    const ds = new LocalDataSource(new MemoryEntryStore());
    expect(await ds.variableOptions({ query: 'members', range })).toBeNull();
    expect(await ds.variableOptions({ query: 'values()', range })).toBeNull();
    expect(valuesQueryMetric('values(a)(b)')).toBeUndefined();
  });
});

describe('interpolateValues', () => {
  const info = { track: { multi: true, includeAll: true, options: [{ text: 'A|B', value: 'a|b' }, { text: 'C, D', value: 'c, d' }] } };

  it('gives a lone variable its picked values as they are', () => {
    const values: VariableValues = { track: ['a|b', 'c, d'] };
    expect(interpolateValues('$track', { values, info })).toEqual(['a|b', 'c, d']);
    expect(interpolateValues('${track}', { values, info })).toEqual(['a|b', 'c, d']);
    expect(interpolateValues('[[track]]', { values, info })).toEqual(['a|b', 'c, d']);
  });

  it('gives All as ALL, and drops an empty pick', () => {
    expect(interpolateValues('$track', { values: { track: [ALL] }, info })).toEqual([ALL]);
    expect(interpolateValues('$track', { values: { track: '' }, info })).toEqual([]);
  });

  it('uses a repeat’s scoped value, and interpolates other text into one value', () => {
    expect(interpolateValues('$track', { values: { track: [ALL] }, info, scoped: { track: { text: 'C, D', value: 'c, d' } } })).toEqual(['c, d']);
    expect(interpolateValues('bench-$side', { values: { side: 'left' } })).toEqual(['bench-left']);
    expect(interpolateValues(['x', '$track'], { values: { track: ['y', 'z'] } })).toEqual(['x', 'y', 'z']);
    expect(interpolateValues(4, { values: {} })).toEqual(['4']);
  });
});

describe('queryPanel with a filter variable', () => {
  const panel = {
    id: 1,
    type: 'timeseries',
    title: 'Laps',
    datasource: { type: 'modelform-local' },
    targets: [{ refId: 'A', metric: 'lap-time', where: [{ field: 'track', value: '$track' }] }],
  } as Panel;

  it('passes the picked values through, even ones with regex characters', async () => {
    const store = new MemoryEntryStore([...save(0, { track: 'a.b (c)', 'lap-time': 1 }), ...save(1, { track: 'other', 'lap-time': 2 })]);
    const ds = new LocalDataSource(store);
    const run = (track: string | string[]) =>
      queryPanel(panel, {
        resolve: () => ds,
        range,
        variables: { track },
        variableInfo: { track: { multi: true, includeAll: true, options: [{ text: 'a.b (c)', value: 'a.b (c)' }, { text: 'other', value: 'other' }] } },
        widthPx: 400,
      });
    expect(numbers(await run(['a.b (c)']))).toEqual([[1]]);
    expect(numbers(await run([ALL]))).toEqual([[1, 2]]);
  });

  it('works the same when no datasource is named, so the local one is used', async () => {
    const { datasource: _, ...unnamed } = panel;
    const store = new MemoryEntryStore([...save(0, { track: 'laguna', 'lap-time': 1 }), ...save(1, { track: 'sonoma', 'lap-time': 2 })]);
    const ds = new LocalDataSource(store);
    const run = (track: string | string[]) =>
      queryPanel(unnamed as Panel, {
        resolve: () => ds,
        range,
        variables: { track },
        variableInfo: { track: { multi: true, includeAll: true, options: [{ text: 'laguna', value: 'laguna' }, { text: 'sonoma', value: 'sonoma' }] } },
        widthPx: 400,
      });
    expect(numbers(await run([ALL]))).toEqual([[1, 2]]);
    expect(numbers(await run('$__all'))).toEqual([[1, 2]]);
    expect(numbers(await run(['laguna', 'sonoma']))).toEqual([[1, 2]]);
    expect(numbers(await run(['sonoma']))).toEqual([[2]]);
  });
});

describe('metric renames reach filters', () => {
  const variable: TemplateVariable = { type: 'query', name: 'track', query: 'values(track)', datasource: { type: 'modelform-local' } };
  const panel = {
    id: 1,
    type: 'timeseries',
    title: 'Laps',
    gridPos: { x: 0, y: 0, w: 24, h: 8 },
    datasource: { type: 'modelform-local' },
    targets: [{ refId: 'A', metric: 'lap-time', groupBy: { field: 'car' }, where: [{ field: 'track', value: '$track' }] }],
  } as Panel;

  it('renames where and groupBy fields, and values() queries', () => {
    const [p] = renameMetrics([panel], { track: 'circuit', car: 'vehicle' });
    expect(p.targets![0]).toMatchObject({ metric: 'lap-time', groupBy: { field: 'vehicle' }, where: [{ field: 'circuit', value: '$track' }] });
    expect(renameVariableMetrics([variable], { track: 'circuit' })[0].query).toBe('values(circuit)');
  });

  it('counts a filter’s fields among a copied snippet’s metrics', () => {
    const snippet = copyPanels({ title: 'D', panels: [panel], templating: { list: [variable] } }, [0]);
    expect(snippet.metrics.sort()).toEqual(['car', 'lap-time', 'track']);
  });

  it('renames them when a template is applied', () => {
    const template: AppTemplate = {
      $modelform: 'template',
      version: 1,
      title: 'Laps',
      documents: [{ kind: 'dashboard', id: 'laps', dashboard: { title: 'Laps', panels: [panel], templating: { list: [variable] } } }],
      tabs: [],
    };
    const out = applyTemplate('{}', [], template, { metrics: { track: 'circuit' } });
    const doc = JSON.parse(Object.entries(out.files).find(([path]) => path.endsWith('laps.json'))![1]) as Dashboard;
    expect(doc.templating!.list[0].query).toBe('values(circuit)');
    expect(doc.panels![0].targets![0].where).toEqual([{ field: 'circuit', value: '$track' }]);
  });
});

describe('remembered picks', () => {
  const dashboard: Dashboard = {
    title: 'D',
    templating: {
      list: [
        { type: 'custom', name: 'track', query: 'laguna, sonoma', multi: true, includeAll: true, current: { text: 'All', value: [ALL] } },
        { type: 'constant', name: 'k', query: 'saved' },
      ],
    },
    panels: [],
  };

  it('starts from initialVariables and reports each pick with every value', async () => {
    let state: ReturnType<typeof useDashboard> | undefined;
    const Probe = () => {
      state = useDashboard();
      return null;
    };
    const changes: VariableValues[] = [];
    const view = await render(
      <DashboardProvider dashboard={dashboard} initialVariables={{ track: ['sonoma'], k: 'changed', gone: 'x' }} onVariablesChange={(v) => changes.push(v)}>
        <Probe />
      </DashboardProvider>,
    );
    expect(state!.variables).toEqual({ track: ['sonoma'], k: 'saved' });
    expect(changes).toEqual([]);

    await act(async () => {
      state!.setVariable('track', ['laguna']);
      state!.setVariable('track', ['laguna', 'sonoma']);
    });
    await settle();
    expect(changes.at(-1)).toEqual({ track: ['laguna', 'sonoma'], k: 'saved' });
    await view.unmount();
  });
});

describe('values() filters on refresh', () => {
  it('list a value recorded after the dashboard opened once it refreshes', async () => {
    const store = new MemoryEntryStore(save(0, { track: 'laguna' }));
    const ds = new LocalDataSource(store);
    const dashboard: Dashboard = {
      title: 'D',
      time: { from: 'now-1y', to: 'now' },
      templating: { list: [{ type: 'query', name: 'track', query: 'values(track)', datasource: { type: 'modelform-local' }, refresh: 2, multi: true, includeAll: true }] },
      panels: [],
    };
    let state: ReturnType<typeof useDashboard> | undefined;
    const Probe = () => {
      state = useDashboard();
      return null;
    };
    let bump: () => void = () => {};
    const Host = () => {
      const [key, setKey] = useState(0);
      bump = () => setKey((k) => k + 1);
      return (
        <DashboardProvider dashboard={dashboard} resolve={() => ds} refreshKey={key}>
          <Probe />
        </DashboardProvider>
      );
    };
    const view = await render(<Host />);
    await settle();
    expect(state!.variableInfo.track.options.map((o) => o.value)).toEqual(['laguna']);
    await store.add(save(1, { track: 'sonoma' }));
    await act(async () => bump());
    await settle();
    expect(state!.variableInfo.track.options.map((o) => o.value)).toEqual(['sonoma', 'laguna']);
    await view.unmount();
  });
});

describe('values() filters with nothing recorded', () => {
  it('keep a remembered pick until values arrive, then follow the usual rules', async () => {
    const store = new MemoryEntryStore();
    const ds = new LocalDataSource(store);
    const dashboard: Dashboard = {
      title: 'D',
      time: { from: 'now-1y', to: 'now' },
      templating: { list: [{ type: 'query', name: 'track', query: 'values(track)', datasource: { type: 'modelform-local' }, refresh: 2, multi: true, includeAll: true }] },
      panels: [],
    };
    let state: ReturnType<typeof useDashboard> | undefined;
    const Probe = () => {
      state = useDashboard();
      return null;
    };
    let bump: () => void = () => {};
    const Host = () => {
      const [key, setKey] = useState(0);
      bump = () => setKey((k) => k + 1);
      return (
        <DashboardProvider dashboard={dashboard} resolve={() => ds} refreshKey={key} initialVariables={{ track: ['sonoma'] }}>
          <Probe />
        </DashboardProvider>
      );
    };
    const view = await render(<Host />);
    await settle();
    expect(state!.variables.track).toEqual(['sonoma']);
    await store.add([...save(0, { track: 'laguna' }), ...save(1, { track: 'sonoma' })]);
    await act(async () => bump());
    await settle();
    expect(state!.variables.track).toEqual(['sonoma']);
    await view.unmount();
  });
});
