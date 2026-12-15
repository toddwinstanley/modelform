// @vitest-environment jsdom
import './render/dom';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { InputForm, MemoryEntryStore, INPUT_OPTION_KEYS, isCheckbox, validateDashboard, type Dashboard, type InputPanel } from '../src';
import { render, settle } from './render/render';

const item = (y: number, title: string, metric: string, display?: 'checkbox'): InputPanel =>
  ({ id: y + 1, type: 'input-toggle', title, gridPos: { x: 0, y, w: 24, h: 2 }, options: { metric, ...(display && { display }) } }) as InputPanel;

const list: Dashboard = {
  title: 'Shopping',
  panels: [item(0, 'Milk', 'milk', 'checkbox'), item(2, 'Eggs', 'eggs', 'checkbox'), item(4, 'Coupon used', 'coupon')],
};

const checkboxes = (el: HTMLElement) => [...el.querySelectorAll('[role="checkbox"]')] as HTMLElement[];

describe('input-toggle with display "checkbox"', () => {
  it('shows a box labelled with its title instead of a switch, and records like a toggle', async () => {
    const store = new MemoryEntryStore();
    const view = await render(<InputForm dashboard={list} store={store} />);
    await settle();
    const [milk, eggs] = checkboxes(view.el);
    expect(checkboxes(view.el).map((b) => b.getAttribute('aria-label'))).toEqual(['Milk', 'Eggs']);
    // The title is the label, not also a card title above it.
    expect(view.el.textContent!.split('Milk').length - 1).toBe(1);
    expect(milk.getAttribute('aria-checked')).toBe('false');

    await act(async () => milk.click());
    await settle();
    expect(milk.getAttribute('aria-checked')).toBe('true');
    expect(eggs.getAttribute('aria-checked')).toBe('false');

    const save = [...view.el.querySelectorAll('[role="button"]')].find((b) => b.textContent === 'Save') as HTMLElement;
    await act(async () => save.click());
    await settle();
    // Left unticked, Eggs records nothing, as an untouched toggle doesn't.
    const saved = await store.list({ metrics: ['milk', 'eggs', 'coupon'] });
    expect(saved.map((e) => [e.metric, e.value])).toEqual([['milk', 1]]);
    await view.unmount();
  });

  it('is an option of input-toggle that validates', () => {
    expect(INPUT_OPTION_KEYS['input-toggle']).toContain('display');
    expect(isCheckbox(list.panels![0])).toBe(true);
    expect(isCheckbox(list.panels![2])).toBe(false);
    expect(validateDashboard(list, 'shopping.json').filter((i) => i.severity === 'error')).toEqual([]);
  });
});
