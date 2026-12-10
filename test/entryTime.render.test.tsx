// @vitest-environment jsdom
import './render/dom';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { InputForm, MemoryEntryStore, type Dashboard } from '../src';
import { render as mount, settle } from './render/render';

let mounted: Awaited<ReturnType<typeof mount>>[] = [];
const render = async (node: Parameters<typeof mount>[0]) => {
  const view = await mount(node);
  mounted.push(view);
  return view;
};
afterEach(async () => {
  for (const v of mounted) await v.unmount();
  mounted = [];
});

const form: Dashboard = {
  title: 'F',
  panels: [{ type: 'input-number', title: 'Weight', gridPos: { x: 0, y: 0, w: 24, h: 3 }, options: { metric: 'weight', step: 1 } }],
};

const buttons = (el: HTMLElement) => [...el.querySelectorAll('[role="button"]')] as HTMLElement[];
const byText = (text: string) => buttons(document.body).find((b) => b.textContent === text);
const byLabel = (label: string) => buttons(document.body).find((b) => b.getAttribute('aria-label') === label);
const press = async (b: HTMLElement | undefined) => {
  expect(b).toBeDefined();
  await act(async () => b!.click());
  await settle();
};
/** Types a weight, then saves. */
const save = async () => {
  const input = document.body.querySelector('input') as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, '70');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
  await press(byText('Save'));
};
const savedTs = async (store: MemoryEntryStore) => (await store.list({ metrics: ['weight'] })).map((e) => e.ts);
const HOUR = 3_600_000;

describe('entry time', () => {
  it('offers −1h and Custom, not −1d or +1h', async () => {
    const view = await render(<InputForm dashboard={form} store={new MemoryEntryStore()} />);
    expect(view.el.textContent).toContain('Now');
    expect(byText('−1h')).toBeDefined();
    expect(byText('Custom')).toBeDefined();
    expect(byText('−1d')).toBeUndefined();
    expect(byText('+1h')).toBeUndefined();
  });

  it('−1h records an hour ago', async () => {
    const store = new MemoryEntryStore();
    await render(<InputForm dashboard={form} store={store} />);
    await press(byText('−1h'));
    await save();
    const [ts] = await savedTs(store);
    expect(Math.abs(ts - (Date.now() - HOUR))).toBeLessThan(5_000);
  });

  it('Custom picks an hour and minute on another day', async () => {
    const store = new MemoryEntryStore();
    await render(<InputForm dashboard={form} store={store} />);
    await press(byText('Custom'));
    expect(document.body.textContent).toContain('Today');
    // Move to the 1st of last month so every time of day is in the past.
    await press(byLabel('Day'));
    await press(byLabel('Previous month'));
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    await press(byLabel(first.toDateString()));
    const start = new Date(now);
    await press(byLabel('Earlier hour'));
    await press(byLabel('Later minute'));
    await press(byLabel('Later minute'));
    await press(byText('Set'));
    await save();
    const [ts] = await savedTs(store);
    const want = new Date(first);
    want.setHours((start.getHours() + 23) % 24, (start.getMinutes() + 2) % 60, 0, 0);
    expect(new Date(ts).toString()).toBe(want.toString());
  });

  it("won't set a time in the future", async () => {
    await render(<InputForm dashboard={form} store={new MemoryEntryStore()} />);
    await press(byText('Custom'));
    await press(byLabel('Day'));
    await press(byLabel('Next month'));
    const now = new Date();
    await press(byLabel(new Date(now.getFullYear(), now.getMonth() + 1, 1).toDateString()));
    expect(document.body.textContent).toContain('in the future');
    expect(byText('Set')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('a custom time stays put rather than moving with the clock, and resets to now after saving', async () => {
    const store = new MemoryEntryStore();
    const view = await render(<InputForm dashboard={form} store={store} />);
    await press(byText('Custom'));
    await press(byLabel('Day'));
    await press(byLabel('Previous month'));
    const now = new Date();
    await press(byLabel(new Date(now.getFullYear(), now.getMonth() - 1, 1).toDateString()));
    await press(byText('Set'));
    await press(byText('−1h'));
    await save();
    const [ts] = await savedTs(store);
    const want = new Date(now.getFullYear(), now.getMonth() - 1, 1, now.getHours(), now.getMinutes()).getTime() - HOUR;
    expect(ts).toBe(want);
    expect(view.el.textContent).toContain('Now');
  });
});

describe('entry time when editing a save', () => {
  const at = new Date(2026, 0, 5, 9, 30).getTime();

  it('shows the save’s time, and −1h alone is a change that moves it', async () => {
    const store = new MemoryEntryStore([{ metric: 'weight', ts: at, value: 80, text: null }]);
    const editing = await store.list({ metrics: ['weight'] });
    const view = await render(<InputForm dashboard={form} store={store} editing={editing} />);
    expect(view.el.textContent).not.toContain('Recording forNow');
    expect(view.el.textContent).toContain('Nothing to save');
    await press(byText('−1h'));
    expect(view.el.textContent).toContain('1 unsaved change');
    await press(byText('Save'));
    expect((await store.list({ metrics: ['weight'] })).map(({ ts, value }) => ({ ts, value }))).toEqual([{ ts: at - HOUR, value: 80 }]);
  });

  it('Discard puts the time back', async () => {
    const store = new MemoryEntryStore([{ metric: 'weight', ts: at, value: 80, text: null }]);
    const editing = await store.list({ metrics: ['weight'] });
    const view = await render(<InputForm dashboard={form} store={store} editing={editing} />);
    await press(byText('−1h'));
    await press(byText('Discard'));
    expect(view.el.textContent).toContain('Nothing to save');
  });
});
