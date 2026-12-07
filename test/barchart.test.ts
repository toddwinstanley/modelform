import { describe, expect, it } from 'vitest';
import type { DataFrame, Panel } from '../src/core';
import { axisWidth, barAxes, barCategory, barColor, barFrames, barFraction, barGaps, barLabelSlots, categoryLabels, formatTimeTick } from '../src/ui/chart';

const day = 86_400_000;
const t0 = Date.UTC(2026, 9, 14);
// Shaped like Driver Progress' "Laps and distance per day": a time column and two numbers, no text column.
const perDay: DataFrame = {
  fields: [
    { name: 'time', type: 'time', values: [t0, t0 + day, t0 + 3 * day] },
    { name: 'Laps', type: 'number', values: [0, 80, 12] },
    { name: 'Distance (km)', type: 'number', values: [0, 82.8, 15] },
  ],
};
const panel = (options: Record<string, unknown> = {}): Panel => ({ type: 'barchart', gridPos: { x: 0, y: 0, w: 24, h: 9 }, options });

describe('bar chart categories', () => {
  it('groups by the time field when there is no text field, one group per row', () => {
    const field = barCategory(panel(), perDay);
    expect(field?.name).toBe('time');
    const date = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    expect(categoryLabels(field!)).toEqual([t0, t0 + day, t0 + 3 * day].map(date));
  });

  it('prefers xField, then a text field', () => {
    const withText: DataFrame = { fields: [...perDay.fields, { name: 'Lap', type: 'string', values: ['a', 'b', 'c'] }] };
    expect(barCategory(panel(), withText)?.name).toBe('Lap');
    expect(barCategory(panel({ xField: 'time' }), withText)?.name).toBe('time');
  });

  it('labels with times of day when bars are under a day apart', () => {
    const hourly = { name: 'time', type: 'time' as const, values: [t0, t0 + 3_600_000] };
    expect(categoryLabels(hourly)[1]).toBe(new Date(t0 + 3_600_000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }));
  });
});

describe('bar chart axes', () => {
  // Driver Progress: Laps on the left, Distance (km) on the right with its own scale.
  const laps = { decimals: 0, min: 0, custom: { axisPlacement: 'left', axisLabel: 'laps' } };
  const km = { unit: 'suffix: km', min: 0, custom: { axisPlacement: 'right', axisLabel: 'km' } };

  it('scales right-placed fields on their own axis', () => {
    const axes = barAxes([laps, km], [[0, 80, 12], [0, 182.8, 15]], 4);
    expect(axes.map((a) => [a.side, a.fields, a.top, a.label])).toEqual([
      ['left', [0], 80, 'laps'],
      ['right', [1], 200, 'km'],
    ]);
    expect(axes[1].ticks).toEqual([0, 50, 100, 150, 200]);
  });

  it('keeps everything on one left axis by default, and honours max and hidden', () => {
    const axes = barAxes([{}, { max: 500 }], [[1, 2], [3, 4]], 4);
    expect(axes.map((a) => [a.side, a.fields])).toEqual([['left', [0, 1]]]);
    expect(barAxes([{ max: 500 }], [[3]], 4)[0].top).toBe(500);
    expect(barAxes([{ custom: { axisPlacement: 'hidden' } }], [[0, 0]], 4)[0]).toMatchObject({ show: false, top: 1 });
  });
});

it('drops ticks above a set max', () => {
  expect(barAxes([{ max: 90 }], [[10]], 4)[0].ticks).toEqual([0, 25, 50, 75]);
});

it('extends the axis below 0 for negative values, and raises it to a set min', () => {
  const balance = barAxes([{}], [[-2, 1.5, 3]], 4)[0];
  expect([balance.bottom, balance.top]).toEqual([-2, 4]);
  expect(barFraction(balance, 0)).toBeCloseTo(1 / 3);
  const laps = barAxes([{ min: 90 }], [[92.4, 95.1]], 4)[0];
  expect(laps.bottom).toBe(90);
  expect(laps.ticks[0]).toBeGreaterThanOrEqual(90);
});

describe('bar chart with several queries', () => {
  const series = (name: string, times: number[], values: number[]): DataFrame => ({
    fields: [
      { name: 'Time', type: 'time', values: times },
      { name, type: 'number', values, config: { displayName: name } },
    ],
  });

  it('joins the frames on time, one bar per query in each group', () => {
    const [frame, ...rest] = barFrames(panel(), [series('exercise', [t0, t0 + day], [1, 0]), series('reading', [t0 + day], [1]), series('meditation', [t0], [0])]);
    expect(rest).toEqual([]);
    expect(frame.fields.map((f) => f.config?.displayName ?? f.name)).toEqual(['Time', 'exercise', 'reading', 'meditation']);
    expect(frame.fields[0].values).toEqual([t0, t0 + day]);
    expect(frame.fields.slice(1).map((f) => f.values)).toEqual([[1, 0], [null, 1], [0, null]]);
  });

  it('leaves frames grouped by a text field as they are', () => {
    const byText: DataFrame = { fields: [{ name: 'Activity', type: 'string', values: ['run'] }, { name: 'n', type: 'number', values: [2] }] };
    const frames = [byText, series('x', [t0], [1])];
    expect(barFrames(panel(), frames)).toBe(frames);
  });

  it('leaves a single frame alone', () => {
    const frames = [perDay];
    expect(barFrames(panel(), frames)).toBe(frames);
  });
});

describe('date labels never read as a day of the month', () => {
  const monthYear = (t: number) => `${new Date(t).toLocaleDateString(undefined, { month: 'short' })} \u2019${String(new Date(t).getFullYear()).slice(2)}`;

  it('labels a single bar with its date', () => {
    const one = { name: 'time', type: 'time' as const, values: [new Date(2026, 11, 2).getTime()] };
    expect(categoryLabels(one)).toEqual([new Date(2026, 11, 2).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })]);
  });

  it('labels monthly bars with an apostrophe year', () => {
    const months = { name: 'time', type: 'time' as const, values: [new Date(2026, 10, 1).getTime(), new Date(2026, 11, 1).getTime()] };
    expect(categoryLabels(months)).toEqual(months.values.map(monthYear));
  });

  it('marks the year on long time-series axes', () => {
    const t = new Date(2026, 5, 1).getTime();
    expect(formatTimeTick(t, 200 * day)).toBe(monthYear(t));
  });
});

describe('bar chart axis labels fit', () => {
  it('sizes a y axis to its longest tick, so a unit is not cut off', () => {
    expect(axisWidth(['0 min', '100 min', '400 min'])).toBeGreaterThan(axisWidth(['0', '2', '4']));
    expect(axisWidth(['0 min', '100 min', '400 min'])).toBeGreaterThanOrEqual(7 * 6);
    expect(axisWidth(['0', '1'])).toBeGreaterThanOrEqual(24);
    expect(axisWidth(['1,000,000,000 kg'])).toBeLessThanOrEqual(80);
  });

  it('gives each shown x label room for its text, not one bar width', () => {
    // A month of days on a phone: 31 bars across 320 pt.
    const slots = barLabelSlots(31, 320);
    expect(slots.length).toBeGreaterThan(1);
    expect(slots.length).toBeLessThan(31);
    const pitch = (320 - 2 * 30) / 31 + 2;
    for (const s of slots) {
      expect(s.width).toBeGreaterThanOrEqual(44);
      // Centred on its bar.
      expect(s.left + s.width / 2).toBeCloseTo(s.index * pitch + (pitch - 2) / 2, 5);
    }
    // Shown labels don't overlap.
    for (let k = 1; k < slots.length; k++) expect(slots[k].left).toBeGreaterThanOrEqual(slots[k - 1].left + slots[k - 1].width - 0.001);
    expect(slots[0].index).toBe(0);
  });

  it('labels every bar when they are wide enough', () => {
    const slots = barLabelSlots(3, 320);
    expect(slots.map((s) => s.index)).toEqual([0, 1, 2]);
    // Centred on its bar: the middle one of three sits in the middle.
    expect(slots[1].left + slots[1].width / 2).toBeCloseTo(160, 0);
  });

  it('handles no bars and no width', () => {
    expect(barLabelSlots(0, 320)).toEqual([]);
    expect(barLabelSlots(5, 0)).toEqual([]);
  });
});

describe('barColor', () => {
  const margin = { color: { mode: 'thresholds' }, thresholds: { mode: 'absolute', steps: [{ value: null, color: 'red' }, { value: 1, color: 'green' }] } } as const;

  it('colors each bar by its threshold step with color mode "thresholds"', () => {
    expect(barColor(5, margin as any, '#123456')).toBe(barColor(1, margin as any, '#123456'));
    expect(barColor(5, margin as any, '#123456')).not.toBe(barColor(-3, margin as any, '#123456'));
    expect(barColor(5, margin as any, '#123456')).not.toBe('#123456');
  });

  it('keeps the series color otherwise, and for a missing value', () => {
    expect(barColor(5, { thresholds: margin.thresholds } as any, '#123456')).toBe('#123456');
    expect(barColor(null, margin as any, '#123456')).toBe('#123456');
  });
});

describe('barGaps', () => {
  it('keeps 2pt gaps while bars have room, and drops them when bars would be slivers', () => {
    // A week of days, two series, on a phone: room for both gaps.
    expect(barGaps(7, 2, 330)).toEqual({ group: 2, bar: 2 });
    // A year of weeks, one series: 330pt over 53 groups is about 6pt each, 4pt with the group gap.
    expect(barGaps(53, 1, 330)).toEqual({ group: 2, bar: 2 });
    // A year of weeks, two series: with gaps, each bar was about a point wide.
    expect(barGaps(53, 2, 330)).toEqual({ group: 0, bar: 0 });
    // Wider, the gap between groups comes back first, then the one between bars (a tablet).
    expect(barGaps(53, 2, 560)).toEqual({ group: 2, bar: 0 });
    expect(barGaps(53, 2, 700)).toEqual({ group: 2, bar: 2 });
  });
});
