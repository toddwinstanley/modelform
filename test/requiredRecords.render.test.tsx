// @vitest-environment jsdom
import './render/dom';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { InputForm, MemoryEntryStore, recordsEverySave, type Dashboard, type InputPanel } from '../src';
import { render, settle } from './render/render';

const walk = (minutes: Partial<InputPanel['options']>): Dashboard => ({
  title: 'Log a walk',
  panels: [
    { id: 1, type: 'input-number', title: 'Walk length', gridPos: { x: 0, y: 0, w: 12, h: 3 }, options: { metric: 'walk-minutes', default: 'last', step: 5, min: 0, ...minutes } },
    { id: 2, type: 'input-number', title: 'Poops', gridPos: { x: 12, y: 0, w: 12, h: 3 }, options: { metric: 'poops', step: 1, min: 0 } },
  ] as InputPanel[],
});

/** Saves the form once with only Poops typed in, the last walk's 70 minutes left as they were. */
async function saveLeavingLength(form: Dashboard) {
  const store = new MemoryEntryStore([{ metric: 'walk-minutes', value: 70, text: null, ts: Date.now() - 3_600_000, save: 'earlier' }]);
  const view = await render(<InputForm dashboard={form} store={store} />);
  await settle();
  const [length, poops] = [...view.el.querySelectorAll('input')] as HTMLInputElement[];
  expect(length.value).toBe('70');
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(poops), 'value')!.set!.call(poops, '2');
    poops.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
  const button = [...view.el.querySelectorAll('[role="button"]')].find((b) => b.textContent === 'Save') as HTMLElement;
  await act(async () => button.click());
  await settle();
  const saved = (await store.list({ metrics: ['walk-minutes', 'poops'] })).filter((e) => e.save !== 'earlier');
  await view.unmount();
  return saved.map((e) => [e.metric, e.value]);
}

describe('required inputs', () => {
  it('record the value they show on every Save, like record: "always"', async () => {
    expect(await saveLeavingLength(walk({ required: true }))).toEqual([
      ['walk-minutes', 70],
      ['poops', 2],
    ]);
  });

  it('record only when changed with record: "changed", as do inputs that aren’t required', async () => {
    expect(await saveLeavingLength(walk({ required: true, record: 'changed' }))).toEqual([['poops', 2]]);
    expect(await saveLeavingLength(walk({}))).toEqual([['poops', 2]]);
  });

  it('recordsEverySave', () => {
    expect(recordsEverySave({ record: 'always' })).toBe(true);
    expect(recordsEverySave({ required: true })).toBe(true);
    expect(recordsEverySave({ required: true, record: 'changed' })).toBe(false);
    expect(recordsEverySave({})).toBe(false);
  });
});
