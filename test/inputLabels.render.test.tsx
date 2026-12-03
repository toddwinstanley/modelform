// @vitest-environment jsdom
import './render/dom';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { InputForm, MemoryEntryStore, type Dashboard, type InputPanel } from '../src';
import { render, settle } from './render/render';

const at = (y: number, p: Omit<InputPanel, 'gridPos'>): InputPanel => ({ ...p, gridPos: { x: 0, y, w: 24, h: 3 } }) as InputPanel;
const form: Dashboard = {
  title: 'Daily',
  panels: [
    at(0, { type: 'input-slider', title: 'Energy', options: { metric: 'energy', min: 0, max: 10 } }),
    at(3, { type: 'input-counter', title: 'Water', options: { metric: 'water', unit: 'glasses' } }),
  ],
};

describe('input labels', () => {
  it('names the slider for screen readers', async () => {
    const view = await render(<InputForm dashboard={form} store={new MemoryEntryStore()} />);
    const slider = view.el.querySelector('[role="slider"], [role="adjustable"]') as HTMLElement | null;
    expect(slider?.getAttribute('aria-label')).toBe('Energy');
    await view.unmount();
  });

  it('counts in the singular for one', async () => {
    const store = new MemoryEntryStore();
    const view = await render(<InputForm dashboard={form} store={store} />);
    expect(view.el.textContent).toContain('0 glasses');
    const add = [...view.el.querySelectorAll('[role="button"]')].find((b) => b.getAttribute('aria-label') === 'Add 1') as HTMLElement;
    await act(async () => add.click());
    await settle();
    expect(view.el.textContent).toContain('1 glass');
    expect(view.el.textContent).not.toContain('1 glasses');
    await act(async () => add.click());
    await settle();
    expect(view.el.textContent).toContain('2 glasses');
    await view.unmount();
  });
});
