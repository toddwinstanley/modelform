import { describe, expect, it } from 'vitest';
import {
  dateValue,
  dayValue,
  fillForm,
  fillPrompt,
  fillSchema,
  formatDate,
  formatTime,
  formatValue,
  literalDefault,
  parseIsoDate,
  parseSpokenDate,
  readFill,
  ruleFill,
  spokenValue,
  toEntries,
  validateDashboard,
  type Dashboard,
  type InputPanel,
} from '../src/core';

const date = (options: Partial<InputPanel['options']> = {}): InputPanel => ({
  type: 'input-date',
  title: 'Bought',
  gridPos: { x: 0, y: 0, w: 24, h: 3 },
  options: { metric: 'bought', ...options },
});

// Tuesday 8 December 2026, mid-morning.
const NOW = new Date(2026, 11, 8, 9, 30).getTime();

describe('date values', () => {
  it('records a day as noon local time', () => {
    const v = dateValue(2026, 11, 8);
    expect(new Date(v).getHours()).toBe(12);
    expect(dayValue(new Date(2026, 11, 8, 23, 59).getTime())).toBe(v);
    expect(dayValue(new Date(2026, 11, 8, 0, 1).getTime())).toBe(v);
  });

  it('reads YYYY-MM-DD and rejects days that do not exist', () => {
    expect(parseIsoDate('2026-12-08')).toBe(dateValue(2026, 11, 8));
    expect(parseIsoDate('2026-2-3')).toBe(dateValue(2026, 1, 3));
    expect(parseIsoDate('2026-02-30')).toBeNull();
    expect(parseIsoDate('8 Dec')).toBeNull();
  });

  it('formats a day', () => {
    expect(formatDate(dateValue(2026, 11, 8))).toBe('8 Dec 2026');
  });

  it('records as a number entry', () => {
    expect(toEntries(date(), dateValue(2026, 11, 8), NOW)).toEqual([{ metric: 'bought', ts: NOW, value: dateValue(2026, 11, 8), text: null }]);
  });

  it('starts from "today" or a literal day', () => {
    expect(literalDefault(date({ default: 'today' }), NOW)).toBe(dateValue(2026, 11, 8));
    expect(literalDefault(date({ default: '2026-01-31' }), NOW)).toBe(dateValue(2026, 0, 31));
    expect(literalDefault(date({ default: 'last' }), NOW)).toBeUndefined();
    expect(literalDefault(date(), NOW)).toBeUndefined();
    expect(literalDefault({ ...date({ default: 5 }), type: 'input-number' }, NOW)).toBe(5);
  });
});

describe('parseSpokenDate', () => {
  it.each([
    ['today', dateValue(2026, 11, 8)],
    ['yesterday', dateValue(2026, 11, 7)],
    ['tomorrow', dateValue(2026, 11, 9)],
    ['2026-03-01', dateValue(2026, 2, 1)],
    ['8 December', dateValue(2026, 11, 8)],
    ['the 3rd of March', dateValue(2026, 2, 3)],
    ['December 8th, 2025', dateValue(2025, 11, 8)],
    ['dec 1', dateValue(2026, 11, 1)],
    ['sept 4', dateValue(2026, 8, 4)],
    ['last Monday', dateValue(2026, 11, 7)],
    ['on Tuesday', dateValue(2026, 11, 1)],
    ['Sunday', dateValue(2026, 11, 6)],
  ])('%s', (said, want) => expect(parseSpokenDate(said, NOW)).toBe(want));

  it.each(['8 hours', 'february 30', 'soon', ''])('not a date: %s', (said) => expect(parseSpokenDate(said, NOW)).toBeNull());

  it('fills an input-date by dictation', () => {
    expect(spokenValue(date(), '2026-12-01')).toEqual({ value: dateValue(2026, 11, 1) });
    expect(spokenValue(date(), 'whenever')).toEqual({ problem: 'Heard “whenever”, not a date' });
  });
});

describe('filling a form with a date', () => {
  const form: Dashboard = {
    title: 'Purchase',
    kind: 'form',
    panels: [date(), { type: 'input-number', title: 'Price', gridPos: { x: 0, y: 3, w: 24, h: 3 }, options: { metric: 'price', unit: '$' } }],
  } as Dashboard;
  const fill = fillForm(form);

  it('offers the date as YYYY-MM-DD with today in the prompt', () => {
    expect(fill.fields[0]).toMatchObject({ key: 'bought', type: 'date' });
    expect(fillSchema(fill).properties).toMatchObject({ bought: { type: 'string' } });
    expect(fillPrompt(fill, 'x', NOW).instructions).toContain('today is 2026-12-08');
  });

  it('reads a model answer', () => {
    expect(readFill(fill, { bought: '2026-12-05' }).values).toEqual({ bought: dateValue(2026, 11, 5) });
  });

  it('fills by rules, named or not', () => {
    const today = dayValue(Date.now());
    const yesterday = dayValue(today - 86_400_000);
    expect(ruleFill(fill, 'bought yesterday, price 20').values).toEqual({ bought: yesterday, price: 20 });
    expect(ruleFill(fill, 'price 20 today').values).toEqual({ bought: today, price: 20 });
  });
});

describe('date units', () => {
  const v = new Date(2026, 11, 8, 14, 5, 9).getTime();
  it('formats time: units with moment tokens', () => {
    expect(formatTime(v, 'D MMM YYYY')).toBe('8 Dec 2026');
    expect(formatTime(v, 'YYYY-MM-DD')).toBe('2026-12-08');
    expect(formatTime(v, 'dddd, MMMM D [at] h:mm a')).toBe('Tuesday, December 8 at 2:05 pm');
    expect(formatTime(v, 'HH:mm:ss')).toBe('14:05:09');
    expect(formatValue(v, { unit: 'time:DD/MM/YY' })).toBe('08/12/26');
    expect(formatValue(v, { unit: 'dateTimeAsLocal' })).toBe('2026-12-08 14:05:09');
  });

  it('says how many days ago a date input day was', () => {
    const today = dayValue(Date.now());
    const day = 86_400_000;
    expect(formatValue(today, { unit: 'dateTimeFromNow' })).toBe('today');
    expect(formatValue(dayValue(today - day), { unit: 'dateTimeFromNow' })).toBe('yesterday');
    expect(formatValue(dayValue(today - 3 * day), { unit: 'dateTimeFromNow' })).toBe('3 days ago');
    expect(formatValue(dayValue(today + 5 * day), { unit: 'dateTimeFromNow' })).toBe('in 5 days');
  });
});

describe('schema', () => {
  it('accepts an input-date form', () => {
    const form = { title: 'F', kind: 'form', panels: [{ ...date({ default: 'today' }), id: 1 }] };
    expect(validateDashboard(form).filter((p) => p.severity === 'error')).toEqual([]);
  });
});
