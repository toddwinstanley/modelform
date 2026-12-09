// @vitest-environment jsdom
import './render/dom';
import { describe, expect, it } from 'vitest';
import { applyTransformations, DashboardProvider, DashboardView, LocalDataSource, MemoryEntryStore, prepareDashboard, type NewEntry, type Panel } from '../src';
import { render, settle } from './render/render';

const DAY = 86_400_000;
const T0 = Date.now() - 5 * DAY;
const range = { from: T0 - DAY, to: Date.now() };
const request = (targets: object[]) => ({ targets: targets as never, range, intervalMs: DAY, maxDataPoints: 100 });

let n = 0;
const save = (day: number, values: Record<string, number | string>): NewEntry[] => {
  const id = `s${++n}`;
  return Object.entries(values).map(([metric, v]) => ({ metric, value: typeof v === 'number' ? v : null, text: typeof v === 'string' ? v : null, ts: T0 + day * DAY, save: id }));
};

describe('text fields in charts', () => {
  const shots = () =>
    new MemoryEntryStore([
      ...save(0, { beans: 'Costco Hazelnut', 'coffee-dose': 18, 'shot-yield': 36 }),
      ...save(1, { 'coffee-dose': 18, 'shot-yield': 40 }),
      ...save(2, { beans: 'Ethiopia', 'coffee-dose': 17, 'shot-yield': 34 }),
    ]);

  it('give a text field’s points as text', async () => {
    const frames = await new LocalDataSource(shots()).query(request([{ refId: 'A', metric: 'beans', alias: 'Beans' }]));
    expect(frames).toHaveLength(1);
    expect(frames[0].fields[1]).toMatchObject({ name: 'Beans', type: 'string', values: ['Costco Hazelnut', 'Ethiopia'] });
  });

  it('join beside numbers, as a table with a calculated column shows them', async () => {
    const frames = await new LocalDataSource(shots()).query(
      request([
        { refId: 'A', metric: 'coffee-dose', alias: 'Dose (g)' },
        { refId: 'B', metric: 'shot-yield', alias: 'Yield (g)' },
        { refId: 'C', metric: 'beans', alias: 'Beans' },
      ]),
    );
    const [joined] = applyTransformations(frames, [{ id: 'calculateField', options: { mode: 'binary', alias: 'Ratio', binary: { left: 'Yield (g)', operator: '/', right: 'Dose (g)' } } }]);
    const beans = joined.fields.find((f) => f.name === 'Beans')!;
    expect(beans.type).toBe('string');
    expect(beans.values).toEqual(['Costco Hazelnut', null, 'Ethiopia']);
    expect(joined.fields.find((f) => f.name === 'Ratio')!.values).toEqual([2, 40 / 18, 2]);
  });

  it('stay numbers for numeric fields, aggregates, and fields with any number', async () => {
    const store = new MemoryEntryStore([...save(0, { rating: 4, mixed: 'a' }), ...save(1, { mixed: 2 })]);
    const ds = new LocalDataSource(store);
    expect((await ds.query(request([{ refId: 'A', metric: 'rating' }])))[0].fields[1].type).toBe('number');
    expect((await ds.query(request([{ refId: 'A', metric: 'mixed' }])))[0].fields[1].type).toBe('number');
    const counted = await new LocalDataSource(shots()).query(request([{ refId: 'A', metric: 'beans', aggregate: 'count', bucket: '1d' }]));
    expect(counted[0].fields[1].type).toBe('number');
  });

  it('show in a table and as a stat’s latest text', async () => {
    const ds = new LocalDataSource(shots());
    const panels = [
      { id: 1, type: 'table', title: 'Shots', gridPos: { x: 0, y: 0, w: 24, h: 8 }, datasource: { type: 'modelform-local' }, targets: [{ refId: 'A', metric: 'beans', alias: 'Beans' }] },
      {
        id: 2,
        type: 'stat',
        title: 'Current beans',
        gridPos: { x: 0, y: 8, w: 24, h: 4 },
        datasource: { type: 'modelform-local' },
        options: { reduceOptions: { calcs: ['lastNotNull'], fields: '/.*/' } },
        targets: [{ refId: 'A', metric: 'beans' }],
      },
    ] as Panel[];
    const { dashboard } = prepareDashboard({ title: 'D', time: { from: 'now-30d', to: 'now' }, panels }, 'd.json');
    const view = await render(
      <DashboardProvider dashboard={dashboard!} resolve={() => ds}>
        <DashboardView />
      </DashboardProvider>,
    );
    await settle();
    expect(view.el.textContent).toContain('Costco Hazelnut');
    expect(view.el.textContent).toMatch(/Current beans.*Ethiopia/);
    await view.unmount();
  });
});
