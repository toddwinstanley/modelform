// @vitest-environment jsdom
import './render/dom';
import { act, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DashboardProvider, DashboardView, LocalDataSource, MemoryEntryStore, prepareDashboard, type Panel } from '../src';
import { render, settle } from './render/render';

// react-native-web's ScrollView wraps itself in the refresh control; this one records what it's given.
const control: { refreshing?: boolean; onRefresh?: () => void } = {};
vi.mock('react-native-web', async (original) => {
  const rnw = await original<typeof import('react-native-web')>();
  return {
    ...rnw,
    RefreshControl: ({ children, refreshing, onRefresh }: { children?: ReactNode; refreshing: boolean; onRefresh: () => void }) => {
      Object.assign(control, { refreshing, onRefresh });
      return children ?? null;
    },
  };
});

const panel = { id: 1, type: 'stat', title: 'Count', gridPos: { x: 0, y: 0, w: 24, h: 4 }, datasource: { type: 'modelform-local' }, targets: [{ refId: 'A', metric: 'runs', aggregate: 'count' }] } as Panel;

describe('pull to refresh', () => {
  it('runs onRefresh first, with the spinner showing until it settles, then queries again', async () => {
    const store = new MemoryEntryStore();
    const local = new LocalDataSource(store);
    const { dashboard } = prepareDashboard({ title: 'D', time: { from: 'now-7d', to: 'now' }, panels: [panel] }, 'd.json');
    if (!dashboard) throw new Error('dashboard did not load');
    let finish: () => void = () => {};
    const onRefresh = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const view = await render(
      <DashboardProvider dashboard={dashboard} resolve={() => local}>
        <DashboardView onRefresh={onRefresh} />
      </DashboardProvider>,
    );
    expect(control.refreshing).toBe(false);
    expect(view.el.textContent).toBe('Count0');

    // Something new arrives while refreshing (another device's entry, synced in).
    await act(async () => control.onRefresh!());
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(control.refreshing).toBe(true);
    await store.add([{ metric: 'runs', value: 1, ts: Date.now() - 1000 }]);
    await act(async () => finish());
    await settle();
    expect(control.refreshing).toBe(false);
    expect(view.el.textContent).toBe('Count1');
    await view.unmount();
  });
});
