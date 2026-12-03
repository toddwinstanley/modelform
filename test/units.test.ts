import { describe, expect, it } from 'vitest';
import { unitFor } from '../src/core';

describe('unitFor', () => {
  it('uses the singular for exactly one', () => {
    expect(unitFor(1, 'glasses')).toBe('glass');
    expect(unitFor(1, 'cups')).toBe('cup');
    expect(unitFor(1, 'boxes')).toBe('box');
    expect(unitFor(1, 'inches')).toBe('inch');
    expect(unitFor(1, 'dishes')).toBe('dish');
    expect(unitFor(1, 'pages')).toBe('page');
    expect(unitFor(1, 'lbs')).toBe('lb');
    expect(unitFor(1, 'vasos')).toBe('vaso');
    expect(unitFor(-1, 'cups')).toBe('cup');
  });

  it('keeps the unit for other counts', () => {
    expect(unitFor(0, 'glasses')).toBe('glasses');
    expect(unitFor(2, 'glasses')).toBe('glasses');
    expect(unitFor(1.5, 'cups')).toBe('cups');
  });

  it('leaves units that are not plurals alone', () => {
    for (const u of ['kg', 'km', 'ml', 'ms', 'glass', 'h', 'min', 'pass']) expect(unitFor(1, u)).toBe(u);
  });
});
