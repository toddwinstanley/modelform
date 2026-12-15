import { describe, expect, it } from 'vitest';
import { joinTableFrames, LocalDataSource, MemoryEntryStore, queryPanel, type DataFrame, type NewEntry, type Panel } from '../src/core';
import { tableColumns } from '../src/ui/table';

const range = { from: 0, to: 10_000, raw: { from: '', to: '' } };

let n = 0;
const save = (ts: number, values: Record<string, number | string>, item?: number): NewEntry[] => {
  const id = `s${++n}`;
  return Object.entries(values).map(([metric, v]) => ({ metric, value: typeof v === 'number' ? v : null, text: typeof v === 'string' ? v : null, ts, save: id, item }));
};

// A shopping list: each Save is a product, a quantity and (sometimes) a store.
const needs = () =>
  new MemoryEntryStore([
    ...save(1000, { product: 'Dog food', quantity: 1 }),
    ...save(2000, { product: 'Eggs', quantity: 12, store: 'Sprouts' }),
    ...save(3000, { product: 'Protein bars', quantity: 1, store: 'Costco' }),
  ]);

const table = (extra: Partial<Panel> = {}): Panel => ({
  id: 1,
  type: 'table',
  title: 'What I need',
  gridPos: { x: 0, y: 0, w: 24, h: 12 },
  datasource: { type: 'modelform-local' },
  targets: [
    { refId: 'A', metric: 'quantity', alias: 'Qty' },
    { refId: 'B', metric: 'product', alias: 'Product' },
    { refId: 'C', metric: 'store', alias: 'Store' },
  ],
  ...extra,
});

const run = (panel: Panel, store = needs()) => {
  const local = new LocalDataSource(store);
  return queryPanel(panel, { resolve: () => local, range, variables: {}, widthPx: 400 });
};

const columns = (panel: Panel, frames: DataFrame[]) => tableColumns(panel, frames[0], frames.length > 1).map((c) => [c.name, c.field.values]);

describe('a table with several queries', () => {
  it('shows each query as a column, one row per Save', async () => {
    const panel = table();
    const frames = await run(panel);
    expect(frames).toHaveLength(1);
    expect(columns(panel, frames)).toEqual([
      ['Time', [1000, 2000, 3000]],
      ['Qty', [1, 12, 1]],
      ['Product', ['Dog food', 'Eggs', 'Protein bars']],
      ['Store', [null, 'Sprouts', 'Costco']],
    ]);
  });

  it('lets organize order the columns across queries', async () => {
    const panel = table({ transformations: [{ id: 'organize', options: { indexByName: { Product: 0, Qty: 1, Store: 2, Time: 3 } } }] });
    const frames = await run(panel);
    expect(columns(panel, frames).map(([name]) => name)).toEqual(['Product', 'Qty', 'Store', 'Time']);
  });

  it('keeps every item of a repeating group, matching items in order', async () => {
    const sets = new MemoryEntryStore([...save(1000, { reps: 10, weight: 50 }, 0), ...save(1000, { reps: 8, weight: 55 }, 1), ...save(2000, { reps: 12 }, 0)]);
    const panel = table({
      targets: [
        { refId: 'A', metric: 'reps', alias: 'Reps' },
        { refId: 'B', metric: 'weight', alias: 'Weight' },
      ],
    });
    expect(columns(panel, await run(panel, sets))).toEqual([
      ['Time', [1000, 1000, 2000]],
      ['Reps', [10, 8, 12]],
      ['Weight', [50, 55, null]],
    ]);
  });

  it('leaves frames alone when the panel joins or reshapes them itself', () => {
    const a: DataFrame = { fields: [{ name: 'Time', type: 'time', values: [1] }, { name: 'A', type: 'number', values: [1] }] };
    const b: DataFrame = { fields: [{ name: 'Time', type: 'time', values: [1] }, { name: 'B', type: 'number', values: [2] }] };
    expect(joinTableFrames([a, b], [{ id: 'joinByField', options: { byField: 'A' } }])).toEqual([a, b]);
    expect(joinTableFrames([a, b], [{ id: 'groupingToMatrix', options: {} }])).toEqual([a, b]);
    // A disabled join doesn't count.
    expect(joinTableFrames([a, b], [{ id: 'joinByField', disabled: true }])).toHaveLength(1);
    // A frame without time can't be matched to the others.
    const noTime: DataFrame = { fields: [{ name: 'B', type: 'number', values: [2] }] };
    expect(joinTableFrames([a, noTime], undefined)).toEqual([a, noTime]);
    expect(joinTableFrames([a], undefined)).toEqual([a]);
  });

  it('joins only tables', async () => {
    const frames = await run(table({ type: 'timeseries' }));
    expect(frames).toHaveLength(3);
  });
});
