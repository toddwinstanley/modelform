// @vitest-environment jsdom
import './render/dom';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { dayValue, formatDate, InputForm, MemoryEntryStore, type Dashboard } from '../src';
import { render, settle } from './render/render';

const form = (options = {}): Dashboard => ({
  title: 'F',
  panels: [{ type: 'input-date', title: 'Bought', gridPos: { x: 0, y: 0, w: 24, h: 3 }, options: { metric: 'bought', ...options } }],
});

const buttons = (el: HTMLElement) => [...el.querySelectorAll('[role="button"]')] as HTMLElement[];
const press = async (b: HTMLElement | undefined) => {
  await act(async () => b!.click());
  await settle();
};

describe('input-date', () => {
  it('starts on today with default "today"; Yesterday sets the day before', async () => {
    const store = new MemoryEntryStore();
    const view = await render(<InputForm dashboard={form({ default: 'today' })} store={store} />);
    const today = dayValue(Date.now());
    expect(view.el.textContent).toContain(formatDate(today));
    await press(buttons(view.el).find((b) => b.textContent === 'Yesterday'));
    await press(buttons(view.el).find((b) => b.textContent === 'Save'));
    expect((await store.list({ metrics: ['bought'] })).map((e) => e.value)).toEqual([dayValue(today - 86_400_000)]);
  });

  it('picks a day from the calendar', async () => {
    const store = new MemoryEntryStore();
    const view = await render(<InputForm dashboard={form()} store={store} />);
    expect(view.el.textContent).toContain('Pick a day');
    await press(buttons(view.el).find((b) => b.getAttribute('aria-label') === 'Bought'));
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), 1).toDateString();
    await press(buttons(document.body).find((b) => b.getAttribute('aria-label') === first));
    const day = dayValue(new Date(now.getFullYear(), now.getMonth(), 1).getTime());
    expect(view.el.textContent).toContain(formatDate(day));
    await press(buttons(view.el).find((b) => b.textContent === 'Save'));
    expect((await store.list({ metrics: ['bought'] })).map((e) => e.value)).toEqual([day]);
  });
});
