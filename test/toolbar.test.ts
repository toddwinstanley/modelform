import { describe, expect, it } from 'vitest';
import { scrollToShow } from '../src/ui/Toolbar';

describe('the time range presets keep the selected one in view', () => {
  it('scrolls right to a preset past the end, and back to one before the start', () => {
    // A 300-wide row: 1y at 320–360 is out of sight until scrolled to 68 (with 8 beside it).
    expect(scrollToShow(320, 360, 300, 0)).toBe(68);
    // Scrolled to the end, 1h at 2–40 needs the row back at the start.
    expect(scrollToShow(2, 40, 300, 68)).toBe(0);
    // Partly cut off at the start: back just far enough to show it.
    expect(scrollToShow(70, 110, 300, 68)).toBe(62);
  });

  it('leaves the row alone when the preset already shows, or nothing is laid out yet', () => {
    expect(scrollToShow(100, 140, 300, 0)).toBeNull();
    expect(scrollToShow(320, 360, 300, 68)).toBeNull();
    expect(scrollToShow(320, 360, 0, 0)).toBeNull();
  });
});
