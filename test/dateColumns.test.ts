import { describe, expect, it } from 'vitest';
import { dateMetrics, dateValue, formatValue, LocalDataSource, MemoryEntryStore, queryPanel, resolveFieldConfig, type Dashboard, type NewEntry, type Panel } from '../src/core';
import { cellDisplay, tableColumns } from '../src/ui/table';

const range = { from: 0, to: Date.UTC(2027, 0, 1), raw: { from: '', to: '' } };
const bought = dateValue(2026, 11, 8);

let n = 0;
const save = (ts: number, values: Record<string, number>): NewEntry[] => {
  const id = `s${++n}`;
  return Object.entries(values).map(([metric, value]) => ({ metric, value, text: null, ts, save: id }));
};

const forms: Dashboard[] = [
  {
    kind: 'form',
    title: 'Purchase',
    panels: [
      { type: 'input-date', title: 'Bought', gridPos: { x: 0, y: 0, w: 24, h: 3 }, options: { metric: 'bought' } },
      { type: 'input-number', title: 'Cost', gridPos: { x: 0, y: 3, w: 24, h: 3 }, options: { metric: 'cost' } },
    ],
  } as Dashboard,
];

const panel = (extra: Partial<Panel> = {}): Panel => ({
  id: 1,
  type: 'table',
  title: 'Purchases',
  gridPos: { x: 0, y: 0, w: 24, h: 8 },
  targets: [
    { refId: 'A', metric: 'bought', alias: 'Bought' },
    { refId: 'B', metric: 'cost', alias: 'Cost' },
  ],
  ...extra,
});

const run = async (p: Panel, days: ReadonlySet<string> | undefined = dateMetrics(forms)) => {
  const local = new LocalDataSource(new MemoryEntryStore(save(Date.UTC(2026, 11, 9), { bought, cost: 38 })));
  const frames = await queryPanel(p, { resolve: () => local, range, variables: {}, widthPx: 400, dateMetrics: days });
  return Object.fromEntries(tableColumns(p, frames[0], frames.length > 1).map((c) => [c.name, cellDisplay(c, c.field.values[0], '').text]));
};

describe('fields recorded as days', () => {
  it('are the input-date metrics of the forms', () => {
    expect([...dateMetrics(forms)]).toEqual(['bought']);
  });

  it('show as dates in a table with no unit, other columns as they were', async () => {
    const cells = await run(panel());
    expect(cells.Bought).toBe('8 Dec 2026');
    expect(cells.Cost).toBe('38');
  });

  it('keep the date when the panel’s unit is for its other fields', async () => {
    const cells = await run(panel({ fieldConfig: { defaults: { unit: 'currencyUSD' }, overrides: [] } }));
    expect(cells.Bought).toBe('8 Dec 2026');
    expect(cells.Cost).toBe(formatValue(38, { unit: 'currencyUSD' }));
  });

  it('take the panel’s own date format', async () => {
    const cells = await run(panel({ fieldConfig: { defaults: { unit: 'time:YYYY-MM-DD' }, overrides: [] } }));
    expect(cells.Bought).toBe('2026-12-08');
  });

  it('take an override for the field', async () => {
    const overrides = [{ matcher: { id: 'byName', options: 'Bought' }, properties: [{ id: 'unit', value: 'none' }] }];
    const cells = await run(panel({ fieldConfig: { defaults: {}, overrides } }));
    expect(cells.Bought).toBe(formatValue(bought, { unit: 'none' }));
  });

  it('stay numbers when counted or summed', async () => {
    const local = new LocalDataSource(new MemoryEntryStore(save(Date.UTC(2026, 11, 9), { bought })));
    const p: Panel = { ...panel(), type: 'stat', targets: [{ refId: 'A', metric: 'bought', aggregate: 'count', bucket: '1y' }] };
    const frames = await queryPanel(p, { resolve: () => local, range, variables: {}, widthPx: 400, dateMetrics: dateMetrics(forms) });
    const value = frames[0].fields.find((f) => f.type === 'number')!;
    expect(resolveFieldConfig(p, value, frames[0], 'bought').unit).toBeUndefined();
  });

  it('show as numbers when the host doesn’t give the forms', async () => {
    const cells = await run(panel(), new Set());
    expect(cells.Bought).toBe(formatValue(bought, {}));
  });
});
