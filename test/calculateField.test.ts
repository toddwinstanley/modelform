import { describe, expect, it } from 'vitest';
import { applyTransformations, DOCUMENT_GUIDE, LocalDataSource, MemoryEntryStore, queryPanel, type DataFrame, type NewEntry, type Panel } from '../src/core';

const series = (name: string, times: number[], values: (number | null)[]): DataFrame => ({
  name,
  fields: [
    { name: 'Time', type: 'time', values: times },
    { name, type: 'number', values, config: { displayName: name } },
  ],
});
const columns = (frames: DataFrame[]) => frames.flatMap((f) => f.fields.map((x) => [x.config?.displayName ?? x.name, x.values]));

describe('calculateField', () => {
  it('divides one series by another per row, joining them on time first', () => {
    const out = applyTransformations(
      [series('yield', [1, 2, 3], [36, 40, 38]), series('dose', [1, 2, 3], [18, 20, 19])],
      [{ id: 'calculateField', options: { mode: 'binary', alias: 'Ratio', binary: { left: 'yield', operator: '/', right: 'dose' } } }],
    );
    expect(columns(out)).toEqual([
      ['Time', [1, 2, 3]],
      ['yield', [36, 40, 38]],
      ['dose', [18, 20, 19]],
      ['Ratio', [2, 2, 2]],
    ]);
  });

  it('keeps only time and the result with replaceFields, and names it "left op right" without an alias', () => {
    const out = applyTransformations(
      [series('yield', [1], [36]), series('dose', [1], [18])],
      [{ id: 'calculateField', options: { mode: 'binary', replaceFields: true, binary: { left: 'yield', operator: '/', right: 'dose' } } }],
    );
    expect(columns(out)).toEqual([
      ['Time', [1]],
      ['yield / dose', [2]],
    ]);
  });

  it('gives null for a row missing a side, and for division by zero', () => {
    const out = applyTransformations(
      [series('yield', [1, 2, 3], [36, 40, 30]), series('dose', [1, 3], [18, 0])],
      [{ id: 'calculateField', options: { mode: 'binary', alias: 'Ratio', replaceFields: true, binary: { left: 'yield', operator: '/', right: 'dose' } } }],
    );
    expect(columns(out)[1]).toEqual(['Ratio', [2, null, null]]);
  });

  it('takes a number on either side, and Grafana’s newer matcher/fixed operands', () => {
    const [frame] = [series('kg', [1, 2], [50, 100])];
    const old = applyTransformations([frame], [{ id: 'calculateField', options: { mode: 'binary', alias: 'lb', replaceFields: true, binary: { left: 'kg', operator: '*', right: '2.2' } } }]);
    const newer = applyTransformations(
      [frame],
      [{ id: 'calculateField', options: { mode: 'binary', alias: 'lb', replaceFields: true, binary: { left: { matcher: { id: 'byName', options: 'kg' } }, operator: '*', right: { fixed: '2.2' } } } }],
    );
    expect(columns(old)[1][1]).toEqual([110.00000000000001, 220.00000000000003]);
    expect(columns(newer)).toEqual(columns(old));
  });

  it('reduces across fields per row, over all number fields or those included', () => {
    const frame: DataFrame = {
      fields: [
        { name: 'Time', type: 'time', values: [1, 2] },
        { name: 'a', type: 'number', values: [1, 4] },
        { name: 'b', type: 'number', values: [3, null] },
        { name: 'c', type: 'number', values: [5, 6] },
      ],
    };
    const total = applyTransformations([frame], [{ id: 'calculateField', options: { mode: 'reduceRow', reduce: { reducer: 'sum' } } }]);
    expect(columns(total).at(-1)).toEqual(['Total', [9, 10]]);
    const mean = applyTransformations([frame], [{ id: 'calculateField', options: { mode: 'reduceRow', alias: 'ab', reduce: { reducer: 'mean', include: ['a', 'b'] } } }]);
    expect(columns(mean).at(-1)).toEqual(['ab', [2, 4]]);
  });

  it('leaves frames alone when its options name no field, an unknown operator or mode', () => {
    const frames = [series('yield', [1], [36])];
    for (const options of [
      { mode: 'binary', binary: { left: 'yield', operator: '/', right: 'dose' } },
      { mode: 'binary', binary: { left: 'yield', operator: '?', right: '2' } },
      { mode: 'unary', unary: { operator: 'abs', fieldName: 'yield' } },
      { mode: 'reduceRow', reduce: { reducer: 'nope' } },
    ])
      expect(applyTransformations(frames, [{ id: 'calculateField', options }])).toEqual(frames);
  });
});

describe('calculateField over recorded entries', () => {
  // Three shots, each a Save of dose and yield at one time; the second recorded only its dose.
  const shot = (ts: number, dose: number, yieldG?: number): NewEntry[] => [
    { metric: 'dose', ts, value: dose, text: null, save: `s${ts}` },
    ...(yieldG == null ? [] : [{ metric: 'yield', ts, value: yieldG, text: null, save: `s${ts}` }]),
  ];
  const store = new MemoryEntryStore([...shot(100, 18, 36), ...shot(200, 18), ...shot(300, 20, 50)]);
  const local = new LocalDataSource(store);
  const ratio: Panel = {
    type: 'timeseries',
    gridPos: { x: 0, y: 0, w: 24, h: 8 },
    datasource: { type: 'modelform-local' },
    targets: [
      { refId: 'A', metric: 'yield' },
      { refId: 'B', metric: 'dose' },
    ],
    transformations: [{ id: 'calculateField', options: { mode: 'binary', alias: 'Ratio', replaceFields: true, binary: { left: 'yield', operator: '/', right: 'dose' } } }],
  };

  it('charts the brew ratio of each shot', async () => {
    const range = { from: 0, to: 1000, raw: { from: '', to: '' } };
    const out = await queryPanel(ratio, { resolve: () => local, range, variables: {}, widthPx: 400 });
    expect(columns(out)).toEqual([
      ['Time', [100, 200, 300]],
      ['Ratio', [2, null, 2.5]],
    ]);
  });
});

describe('the document guide’s calculateField example', () => {
  it('is valid JSON that charts the ratio', () => {
    const block = /```\n("targets"[\s\S]*?)\n```/.exec(DOCUMENT_GUIDE)?.[1];
    expect(block).toBeDefined();
    const { targets, transformations } = JSON.parse(`{${block}}`);
    expect(targets.map((t: { metric: string }) => t.metric)).toEqual(['yield', 'dose']);
    const out = applyTransformations([series('yield', [1], [36]), series('dose', [1], [18])], transformations);
    expect(columns(out)).toEqual([
      ['Time', [1]],
      ['Ratio', [2]],
    ]);
  });
});
