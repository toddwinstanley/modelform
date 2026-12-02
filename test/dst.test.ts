// Daylight saving changes make some local days 23 or 25 hours long. Pin a zone that has them, since CI runs in UTC.
process.env.TZ = 'America/Los_Angeles';

import { describe, expect, it } from 'vitest';
import { addTime, buildFrames, parseTime, startOf } from '../src/core';

// US clocks went back on Sunday 1 Nov 2026 and go forward on Sunday 14 Mar 2027.
const local = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h).getTime();

describe('across a daylight saving change', () => {
  it('adds calendar days and weeks, landing on the same local time', () => {
    expect(addTime(new Date(local(2026, 10, 31)), 1, 'd').getTime()).toBe(local(2026, 11, 1));
    expect(addTime(new Date(local(2026, 11, 1)), 1, 'd').getTime()).toBe(local(2026, 11, 2));
    expect(addTime(new Date(local(2026, 10, 25)), 1, 'w').getTime()).toBe(local(2026, 11, 1));
    expect(addTime(new Date(local(2027, 3, 13, 9)), 1, 'd').getTime()).toBe(local(2027, 3, 14, 9));
    expect(addTime(new Date(local(2026, 12, 2, 9)), -90, 'd').getTime()).toBe(local(2026, 9, 3, 9));
  });

  it('keeps hours fixed-length', () => {
    expect(addTime(new Date(local(2026, 11, 1)), 3, 'h').getTime()).toBe(local(2026, 11, 1) + 3 * 3_600_000);
  });

  it('parses now-90d to the same local time 90 days back', () => {
    expect(parseTime('now-90d', local(2026, 12, 2, 9))).toBe(local(2026, 9, 3, 9));
  });

  it('rounds the end of the day the clocks change to its last millisecond', () => {
    expect(startOf(new Date(local(2026, 11, 1, 12)), 'd', true).getTime()).toBe(local(2026, 11, 2) - 1);
  });

  it.each([
    ['1d', local(2026, 9, 3, 9), local(2026, 12, 2, 9)],
    ['1w', local(2026, 9, 3, 9), local(2026, 12, 2, 9)],
    ['1w', local(2026, 11, 2, 9), local(2026, 12, 2, 9)],
    ['1d', local(2027, 2, 1), local(2027, 4, 1)],
  ])('keeps entries in %s buckets over a range that crosses the change', async (bucket, from, to) => {
    const entries = [
      { id: '1', metric: 'reading', ts: local(2026, 12, 1, 9), value: 1, text: null },
      { id: '2', metric: 'reading', ts: local(2027, 3, 20, 9), value: 1, text: null },
    ].filter((e) => e.ts >= from && e.ts <= to);
    const range = { from, to, raw: { from: '', to: '' } };
    const [frame] = buildFrames({ refId: 'A', metric: 'reading', aggregate: 'sum', bucket }, entries, { range, intervalMs: 0 });
    const [times, values] = frame.fields.map((f) => f.values as number[]);
    expect(values.reduce((a, b) => a + b, 0)).toBe(entries.length);
    // Every bucket starts at local midnight.
    for (const t of times) expect(new Date(t).getHours()).toBe(0);
  });
});
