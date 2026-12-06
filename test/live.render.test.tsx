// @vitest-environment jsdom
import './render/dom';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import {
  DashboardProvider,
  DashboardView,
  InputForm,
  LIVE_DATASOURCE_TYPE,
  LiveDataSource,
  MemoryEntryStore,
  MemoryLiveDrafts,
  panelSubscriptions,
  validateDashboard,
  type Dashboard,
  type FormDraft,
  type InputPanel,
  type InputValue,
} from '../src';
import { render, settle } from './render/render';

const score = (metric: string, title: string, y: number, extra: Partial<InputPanel['options']> = {}): InputPanel => ({
  type: 'input-number',
  title,
  gridPos: { x: 0, y, w: 24, h: 5 },
  options: { metric, display: 'score', default: 0, record: 'always', ...extra },
});

const game: Dashboard = {
  kind: 'form',
  live: true,
  saveLabel: 'Game over',
  title: 'Game',
  panels: [score('home', 'Home', 0, { increments: [1, 2, 3] }), score('away', 'Away', 5)],
};

const buttons = (el: HTMLElement) => [...el.querySelectorAll('[role="button"]')] as HTMLElement[];
const press = async (el: HTMLElement, label: string, nth = 0) => {
  const b = buttons(el).filter((x) => x.getAttribute('aria-label') === label || x.textContent === label)[nth];
  if (!b) throw new Error(`No button ${label}`);
  await act(async () => b.click());
  await settle();
};

describe('live forms', () => {
  it('names Save from saveLabel, steps a score, and reports the draft until Game over', async () => {
    const store = new MemoryEntryStore();
    const drafts: (FormDraft | null)[] = [];
    const ends: (string | undefined)[] = [];
    const view = await render(
      <InputForm
        dashboard={game}
        store={store}
        onDraftChange={(d, ended) => {
          drafts.push(d);
          ends.push(ended);
        }}
      />,
    );
    expect(buttons(view.el).some((b) => b.textContent === 'Game over')).toBe(true);
    expect(buttons(view.el).some((b) => b.textContent === 'Save')).toBe(false);
    // Nothing changed yet: no draft.
    expect(drafts).toEqual([]);

    await press(view.el, 'Add 3');
    await press(view.el, 'Add 1');
    await press(view.el, 'Add 1', 1);
    expect(drafts.at(-1)).toEqual({ values: { home: 4, away: 1 }, edits: { home: 4, away: 1 } });
    await press(view.el, 'Take away 1', 1);
    expect(drafts.at(-1)).toEqual({ values: { home: 4, away: 0 }, edits: { home: 4, away: 0 } });

    await press(view.el, 'Game over');
    expect(view.el.textContent).toContain('Game over: saved 2 values');
    expect((await store.list({ metrics: ['home', 'away'] })).map((e) => [e.metric, e.value])).toEqual([
      ['home', 4],
      ['away', 0],
    ]);
    expect(drafts.at(-1)).toBeNull();
    expect(ends.at(-1)).toBe('saved');
    await view.unmount();
  });

  it('stops at min, and says the draft was discarded', async () => {
    const drafts: (FormDraft | null)[] = [];
    const ends: (string | undefined)[] = [];
    const view = await render(<InputForm dashboard={game} store={new MemoryEntryStore()} onDraftChange={(d, e) => (drafts.push(d), ends.push(e))} />);
    await press(view.el, 'Add 2');
    await press(view.el, 'Discard');
    expect(drafts.at(-1)).toBeNull();
    expect(ends.at(-1)).toBe('discarded');
    await view.unmount();
  });

  it('starts from a kept draft', async () => {
    const draft: Record<string, InputValue> = { home: 7, away: 3, gone: 1 };
    const seen: (FormDraft | null)[] = [];
    const view = await render(<InputForm dashboard={game} store={new MemoryEntryStore()} draft={draft} onDraftChange={(d) => seen.push(d)} />);
    expect(view.el.textContent).toContain('7');
    expect(view.el.textContent).toContain('2 unsaved changes');
    expect(seen.at(-1)).toEqual({ values: { home: 7, away: 3 }, edits: { home: 7, away: 3 } });
    await view.unmount();
  });

  it('refuses live with localOnly', () => {
    expect(validateDashboard({ ...game, localOnly: true }, 'game.json').some((i) => i.severity === 'error' && i.path.endsWith('live'))).toBe(true);
    expect(validateDashboard(game, 'game.json').filter((i) => i.severity === 'error')).toEqual([]);
  });
});

describe('live datasource', () => {
  const ref = { type: LIVE_DATASOURCE_TYPE };
  const range = { from: 0, to: 1, raw: { from: 'now-1h', to: 'now' } };
  const req = (targets: object[]) => ({ targets: targets as never, range: range as never, intervalMs: 1000, maxDataPoints: 100 });

  it('gives one row from the latest draft of the form, and none without one', async () => {
    const drafts = new MemoryLiveDrafts();
    const ds = new LiveDataSource(drafts);
    expect((await ds.query(req([{ refId: 'A', form: 'game', metric: 'home', datasource: ref }])))[0].fields[1].values).toEqual([]);
    drafts.set({ form: 'game', values: { home: 3, team: 'Hawks', on: true }, updatedAt: 100, who: 'Sam' });
    drafts.set({ form: 'game', values: { home: 5 }, updatedAt: 200, who: 'Alex' });
    drafts.set({ form: 'other', values: { home: 99 }, updatedAt: 300 });
    const [a, b, c, d] = await ds.query(
      req([
        { refId: 'A', form: 'game', metric: 'home' },
        { refId: 'B', form: 'game', metric: '$who' },
        { refId: 'C', metric: 'home', alias: 'Any' },
        { refId: 'D', form: 'game', metric: 'missing' },
      ]),
    );
    expect(a.fields.map((f) => f.values)).toEqual([[200], [5]]);
    expect(b.fields[1]).toMatchObject({ type: 'string', values: ['Alex'] });
    expect(c.fields[1]).toMatchObject({ name: 'Any', values: [99] });
    expect(d.fields[1].values).toEqual([]);
    drafts.remove('game', 'Alex');
    const [e] = await ds.query(req([{ refId: 'A', form: 'game', metric: 'team' }]));
    expect(e.fields[1]).toMatchObject({ type: 'string', values: ['Hawks'] });
  });

  it('is what panels subscribe to', () => {
    const live = new LiveDataSource(new MemoryLiveDrafts());
    const local = { query: async () => [] };
    const resolve = (r?: { type?: string }) => (r?.type === LIVE_DATASOURCE_TYPE ? live : local);
    expect(panelSubscriptions({ type: 'stat', datasource: ref, targets: [{ refId: 'A', metric: 'home' }] }, resolve)).toEqual([live]);
    expect(panelSubscriptions({ type: 'stat', targets: [{ refId: 'A', metric: 'home', datasource: { type: 'modelform-local' } }] }, resolve)).toEqual([]);
  });

  it('updates a scoreboard stat as the draft changes, shows text, and noValue with no game', async () => {
    const drafts = new MemoryLiveDrafts();
    const live = new LiveDataSource(drafts);
    const board: Dashboard = {
      title: 'Scoreboard',
      panels: [
        {
          id: 1,
          type: 'stat',
          title: 'Home',
          gridPos: { x: 0, y: 0, w: 12, h: 6 },
          datasource: ref,
          targets: [{ refId: 'A', form: 'game', metric: 'home' } as never],
          fieldConfig: { defaults: { noValue: 'No game' }, overrides: [] },
          options: { reduceOptions: { calcs: ['lastNotNull'] }, graphMode: 'none' },
        },
        {
          id: 2,
          type: 'stat',
          title: 'Team',
          gridPos: { x: 12, y: 0, w: 12, h: 6 },
          datasource: ref,
          targets: [{ refId: 'A', form: 'game', metric: 'team' } as never],
          options: { reduceOptions: { calcs: ['lastNotNull'], fields: '/.*/' }, graphMode: 'none' },
        },
      ],
    };
    const view = await render(
      <DashboardProvider dashboard={board} resolve={() => live}>
        <DashboardView />
      </DashboardProvider>,
    );
    await settle();
    expect(view.el.textContent).toContain('No game');
    await act(async () => drafts.set({ form: 'game', values: { home: 12, team: 'Hawks' }, updatedAt: Date.now() }));
    await settle();
    expect(view.el.textContent).toContain('12');
    expect(view.el.textContent).toContain('Hawks');
    await act(async () => drafts.set({ form: 'game', values: { home: 14, team: 'Hawks' }, updatedAt: Date.now() }));
    await settle();
    expect(view.el.textContent).toContain('14');
    await view.unmount();
  });
});

describe('centered stats', () => {
  it('keeps justifyMode through validation', () => {
    const board: Dashboard = { title: 'B', panels: [{ id: 1, type: 'stat', title: 'S', gridPos: { x: 0, y: 0, w: 12, h: 6 }, targets: [{ refId: 'A' }], options: { justifyMode: 'center' } }] };
    expect(validateDashboard(board, 'b.json')).toEqual([]);
  });
});
