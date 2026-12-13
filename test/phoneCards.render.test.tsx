// @vitest-environment jsdom
import './render/dom';
import { View } from 'react-native';
import { afterEach, describe, expect, it } from 'vitest';
import { InputForm, MemoryEntryStore, type Dashboard, type InputPanel } from '../src';
import { render } from './render/render';

const activity: InputPanel = {
  type: 'input-select',
  title: 'Activity',
  gridPos: { x: 0, y: 0, w: 24, h: 3 },
  options: { metric: 'activity', multi: true, choices: ['Run', 'Ride', 'Swim', 'Strength', 'Yoga', 'Hike', 'Row', 'Climb', 'Tennis', 'Walk'].map((l) => ({ label: l, value: l })) },
};
const workout: Dashboard = { title: 'Workout', panels: [activity] };

const beans: InputPanel = {
  type: 'input-text',
  title: 'Beans',
  gridPos: { x: 0, y: 0, w: 24, h: 3 },
  options: { metric: 'beans', suggest: true },
};
const shot: Dashboard = { title: 'Shot', panels: [beans] };

let unmount: (() => Promise<void>) | undefined;
afterEach(() => unmount?.());

/** The card holding the panel titled `title`: the nearest ancestor of the title sized inline (static styles become classes). */
function cardOf(root: HTMLElement, title: string): HTMLElement {
  const label = [...root.querySelectorAll('div')].find((d) => d.textContent === title && !d.children.length)!;
  let node: HTMLElement | null = label;
  while (node && !node.style.width) node = node.parentElement;
  return node!;
}

describe('form cards on a phone', () => {
  it('grow to fit their input instead of cutting off choices that wrap', async () => {
    const view = await render(
      <View style={{ width: 375, height: 700 }}>
        <InputForm dashboard={workout} store={new MemoryEntryStore()} />
      </View>,
    );
    unmount = view.unmount;
    const card = cardOf(view.el, 'Activity');
    expect(card.style.minHeight).not.toBe('');
    expect(card.style.height).toBe('');
  });
});

describe('form cards on a wide screen', () => {
  it('grow to fit too, so a text field\'s suggestions under it aren\'t cut off', async () => {
    const store = new MemoryEntryStore();
    await store.add([{ metric: 'beans', ts: 1, value: null, text: 'Costco Hazelnut' }]);
    const view = await render(
      <View style={{ width: 1000, height: 700 }}>
        <InputForm dashboard={shot} store={store} />
      </View>,
    );
    unmount = view.unmount;
    expect(view.el.textContent).toContain('Costco Hazelnut');
    const card = cardOf(view.el, 'Beans');
    expect(card.style.minHeight).not.toBe('');
    expect(card.style.height).toBe('');
  });
});
