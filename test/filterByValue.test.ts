import { describe, expect, it } from 'vitest';
import { applyTransformations, DOCUMENT_GUIDE, LocalDataSource, MemoryEntryStore, queryPanel, type DataFrame, type NewEntry, type Panel } from '../src/core';
import { reducedValues } from '../src/ui/chart';

const games: DataFrame = {
  fields: [
    { name: 'Time', type: 'time', values: [1, 2, 3, 4] },
    { name: 'Margin', type: 'number', values: [3, -2, null, 5] },
    { name: 'Opponent', type: 'string', values: ['Sam', 'Ana', 'Sam', 'Ana'] },
  ],
};
const filter = (options: Record<string, unknown>) => applyTransformations([games], [{ id: 'filterByValue', options }])[0];
const col = (frame: DataFrame, name: string) => frame.fields.find((f) => f.name === name)!.values;

describe('filterByValue', () => {
  it('keeps the rows a filter matches, every field together', () => {
    const won = filter({ filters: [{ fieldName: 'Margin', config: { id: 'greater', options: { value: 0 } } }] });
    expect(col(won, 'Time')).toEqual([1, 4]);
    expect(col(won, 'Opponent')).toEqual(['Sam', 'Ana']);
  });

  it('drops them instead with type "exclude"; a null matches only isNull', () => {
    const notWon = filter({ type: 'exclude', filters: [{ fieldName: 'Margin', config: { id: 'greater', options: { value: 0 } } }] });
    expect(col(notWon, 'Margin')).toEqual([-2, null]);
    expect(col(filter({ filters: [{ fieldName: 'Margin', config: { id: 'isNull' } }] }), 'Time')).toEqual([3]);
  });

  it('combines filters with match "any" (the default) or "all"', () => {
    const filters = [
      { fieldName: 'Margin', config: { id: 'lower', options: { value: 0 } } },
      { fieldName: 'Opponent', config: { id: 'equal', options: { value: 'Sam' } } },
    ];
    expect(col(filter({ filters }), 'Time')).toEqual([1, 2, 3]);
    expect(col(filter({ filters, match: 'all' }), 'Time')).toEqual([]);
  });

  it('supports range and regex', () => {
    expect(col(filter({ filters: [{ fieldName: 'Margin', config: { id: 'range', options: { from: 0, to: 4 } } }] }), 'Time')).toEqual([1]);
    expect(col(filter({ filters: [{ fieldName: 'Opponent', config: { id: 'regex', options: { value: '^A' } } }] }), 'Time')).toEqual([2, 4]);
  });

  it('leaves frames alone without filters or with an unknown matcher', () => {
    expect(filter({})).toEqual(games);
    expect(filter({ filters: [{ fieldName: 'Margin', config: { id: 'nope' } }] })).toEqual(games);
  });
});

describe('the document guide’s filterByValue example', () => {
  // Three games, each a Save of both scores: won 11–7, lost 9–11, won 11–4.
  const game = (ts: number, mine: number, theirs: number): NewEntry[] => [
    { metric: 'my-score', ts, value: mine, text: null, save: `g${ts}` },
    { metric: 'their-score', ts, value: theirs, text: null, save: `g${ts}` },
  ];
  const local = new LocalDataSource(new MemoryEntryStore([...game(100, 11, 7), ...game(200, 9, 11), ...game(300, 11, 4)]));

  it('counts the games won in a stat', async () => {
    const block = /```\n("transformations"[\s\S]*?filterByValue[\s\S]*?)\n```/.exec(DOCUMENT_GUIDE)?.[1];
    expect(block).toBeDefined();
    const { transformations } = JSON.parse(`{${block}}`);
    const wins: Panel = {
      id: 1,
      type: 'stat',
      gridPos: { x: 0, y: 0, w: 12, h: 4 },
      datasource: { type: 'modelform-local' },
      targets: [
        { refId: 'A', metric: 'my-score' },
        { refId: 'B', metric: 'their-score' },
      ],
      transformations,
      options: { reduceOptions: { calcs: ['count'] } },
    };
    const range = { from: 0, to: 1000, raw: { from: '', to: '' } };
    const frames = await queryPanel(wins, { resolve: () => local, range, variables: {}, widthPx: 400 });
    expect(reducedValues(wins, frames, 'light').map((v) => [v.name, v.value])).toEqual([['Margin', 2]]);
  });
});
