// @vitest-environment jsdom
import './render/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { DashboardProvider, LocalDataSource, MemoryEntryStore, PanelCard, prepareDashboard, type Panel } from '../src';
import { render } from './render/render';

// The habit tracker starter's "Days per week": one query per habit, summed into weeks.
const panel: Panel = {
  id: 4,
  type: 'barchart',
  title: 'Days per week',
  gridPos: { x: 0, y: 0, w: 24, h: 8 },
  datasource: { type: 'modelform-local' },
  targets: ['exercise', 'reading', 'meditation'].map((metric, i) => ({ refId: 'ABC'[i], metric, aggregate: 'sum', bucket: '1w' })),
} as Panel;

let unmount: (() => Promise<void>) | undefined;
afterEach(() => unmount?.());

describe('bar chart with several queries', () => {
  it('draws a series per query, with a legend naming each', async () => {
    const yesterday = Date.now() - 86_400_000;
    const store = new MemoryEntryStore([
      { metric: 'exercise', value: 1, ts: yesterday },
      { metric: 'reading', value: 1, ts: yesterday },
    ]);
    const local = new LocalDataSource(store);
    const { dashboard } = prepareDashboard({ title: 'Streaks', time: { from: 'now-7d', to: 'now' }, panels: [panel] }, 'streaks.json');
    if (!dashboard) throw new Error('dashboard did not load');
    const view = await render(
      <DashboardProvider dashboard={dashboard} resolve={() => local}>
        <PanelCard panel={dashboard.panels[0]} width={360} height={300} />
      </DashboardProvider>,
    );
    unmount = view.unmount;
    const text = view.el.textContent ?? '';
    for (const name of ['exercise', 'reading', 'meditation']) expect(text).toContain(name);
  });
});
