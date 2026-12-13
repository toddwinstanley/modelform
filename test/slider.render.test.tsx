// @vitest-environment jsdom
import { VIEWPORT } from './render/dom';
import { act, Profiler } from 'react';
import { View } from 'react-native';
import { describe, expect, it } from 'vitest';
import { InputForm, MemoryEntryStore, type Dashboard, type InputPanel } from '../src';
import { render, settle } from './render/render';

const energy: InputPanel = {
  type: 'input-slider',
  title: 'Energy',
  gridPos: { x: 0, y: 0, w: 24, h: 3 },
  options: { metric: 'energy', min: 0, max: 10, step: 1 },
};
const form: Dashboard = { title: 'Daily', panels: [energy] };

const mouse = (el: Element, type: string, clientX: number) =>
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY: 5, button: 0, buttons: type === 'mouseup' ? 0 : 1 }));

describe('slider drag', () => {
  it('re-renders the form once per value it passes, not once per move', async () => {
    // A phone-sized window, so the first frame is laid out at the width the form gets: the stand-in
    // ResizeObserver reports a size once, so the slider would keep a wider first measurement.
    const wide = VIEWPORT.width;
    VIEWPORT.width = 400;
    window.dispatchEvent(new Event('resize'));
    let commits = 0;
    const view = await render(
      <View style={{ width: 400, height: 600 }}>
        <Profiler id="form" onRender={() => commits++}>
          <InputForm dashboard={form} store={new MemoryEntryStore()} />
        </Profiler>
      </View>,
    );
    const slider = view.el.querySelector('[aria-label="Energy"]') as HTMLElement;
    expect(slider).not.toBeNull();
    const width = slider.offsetWidth;
    expect(width).toBeGreaterThan(0);

    const before = commits;
    // 100 moves across the whole track, each its own event as on a phone: far more moves than the 11 values it passes.
    await act(async () => mouse(slider, 'mousedown', 1));
    for (let i = 1; i <= 100; i++) await act(async () => mouse(document, 'mousemove', (width * i) / 100));
    await act(async () => mouse(document, 'mouseup', width));
    await settle();

    // The value reached the end of the track (min 0, value 10, max 10).
    expect(view.el.textContent).toContain('01010');
    expect(commits - before).toBeLessThanOrEqual(15);
    await view.unmount();
    VIEWPORT.width = wide;
    window.dispatchEvent(new Event('resize'));
  });
});
