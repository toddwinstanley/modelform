import { describe, expect, it } from 'vitest';
import { applyChanges, ChangeError, changeSummary, describeEdit, inputPanels, type AppField, type Dashboard, type InputType } from '../src/core';
import { CHARTS, DAILY_LOG, EDIT_CASES } from './fixtures/editCases';

const appFields: AppField[] = inputPanels(DAILY_LOG).map((p) => ({ metric: p.options.metric, title: p.title!, type: p.type as InputType, options: p.options }));
const docFor = (kind: 'form' | 'dashboard'): Dashboard => (kind === 'form' ? DAILY_LOG : CHARTS);

describe('describeEdit', () => {
  for (const c of EDIT_CASES) {
    const kind = c.kind ?? 'form';
    it(`reads "${c.said}"${kind === 'dashboard' ? ' on a dashboard' : ''}`, () => {
      const read = describeEdit(docFor(kind), kind, c.said, appFields);
      expect(read.changes).toEqual(c.changes);
      expect(read.missed).toEqual(c.missed ?? []);
      expect(read.guessed).toEqual(c.guessed ?? []);
      // Whatever it reads, applyChanges can make.
      expect(() => applyChanges(docFor(kind), kind, read.changes, new Set(appFields.map((f) => f.metric)))).not.toThrow();
    });
  }

  it('reads back what it changed', () => {
    const { changes } = describeEdit(DAILY_LOG, 'form', 'make mood out of 10, also water in glasses and remove notes');
    const { doc, said } = applyChanges(DAILY_LOG, 'form', changes, new Set());
    expect(changeSummary('Daily log', said)).toBe('Daily log: Mood: max 5 → 10; added Water (counter); removed Notes (what it recorded is kept).');
    expect(inputPanels(doc).map((p) => p.options.metric)).toEqual(['weight', 'mood', 'meditated', 'sleep', 'coffee', 'meal', 'water']);
  });

  it('reads back pick any and pick one in words', () => {
    const any = applyChanges(DAILY_LOG, 'form', describeEdit(DAILY_LOG, 'form', 'make meal multi-select').changes, new Set());
    expect(changeSummary('Daily log', any.said)).toBe('Daily log: Meal: pick any.');
    const one = applyChanges(any.doc, 'form', describeEdit(any.doc, 'form', 'make meal pick one').changes, new Set());
    expect(changeSummary('Daily log', one.said)).toBe('Daily log: Meal: pick one.');
  });

  it('gives a new field a key no form of the app records', () => {
    const { changes } = describeEdit(CHARTS.panels ? { ...DAILY_LOG, panels: [] } : DAILY_LOG, 'form', 'add weight in kilos', appFields);
    expect(changes).toEqual([{ op: 'add_field', field: { type: 'input-number', title: 'Weight', options: { metric: 'weight-2', unit: 'kg', min: 0, step: 0.1 } } }]);
  });
});

describe('applyChanges', () => {
  it('refuses a field that is not there', () => {
    expect(() => applyChanges(DAILY_LOG, 'form', [{ op: 'remove_field', field: 'steps' }], new Set())).toThrow(ChangeError);
  });

  it('keeps field changes to forms', () => {
    expect(() => applyChanges(CHARTS, 'dashboard', [{ op: 'remove_field', field: 'weight' }], new Set())).toThrow(ChangeError);
  });
});
