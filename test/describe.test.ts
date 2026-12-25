import { describe, expect, it } from 'vitest';
import { describeApp, draftTemplate, emptyDraft, parseTemplate, retypeField, ruleDescriber } from '../src/core';
import { DESCRIBE_CASES } from './fixtures/describeCases';

describe('describeApp', () => {
  for (const c of DESCRIBE_CASES)
    it(`reads "${c.said}"`, () => {
      const draft = describeApp(c.said);
      expect(draft.fields.map(({ title, type, options, guessed }) => ({ title, type, options, ...(guessed && { guessed }) }))).toEqual(c.fields);
      expect(draft.missed).toEqual(c.missed ?? []);
      if (c.title) expect(draft.title).toBe(c.title);
    });

  it('refines a draft by talking again', async () => {
    let d = describeApp('track my weight in kilos, mood out of 5, coffee and whether I meditated');
    expect(d.fields.map((f) => f.key)).toEqual(['weight', 'mood', 'coffee', 'meditated']);

    d = describeApp('also track water in glasses', d);
    expect(d.fields.at(-1)).toMatchObject({ key: 'water', type: 'input-counter', options: { unit: 'glasses' } });

    // A correction replaces the field and keeps its key.
    d = describeApp('no, mood out of 10', d);
    expect(d.fields.find((f) => f.key === 'mood')).toMatchObject({ type: 'input-rating', options: { min: 1, max: 10 } });
    expect(d.fields).toHaveLength(5);

    // Word forms: "meditation" names Meditated.
    d = describeApp('remove meditation', d);
    expect(d.fields.map((f) => f.key)).toEqual(['weight', 'mood', 'coffee', 'water']);

    // A guess never replaces a known type; a cue replaces a guess.
    d = describeApp('weight', d);
    expect(d.fields[0].type).toBe('input-number');
    expect(d.fields[0].guessed).toBeUndefined();
    d = describeApp('how many coffees', d);
    expect(d.fields.find((f) => f.key === 'coffee')).toMatchObject({ type: 'input-counter' });
    expect(d.fields.find((f) => f.key === 'coffee')?.guessed).toBeUndefined();

    // Removing something that isn't there is a miss, not a change.
    const before = d.fields;
    d = describeApp('get rid of the snacks', d);
    expect(d.fields).toEqual(before);
    expect(d.missed).toEqual(['get rid of the snacks']);

    // A said name sticks; otherwise the title follows the fields.
    expect(d.title).toBe('Weight, mood & more');
    d = describeApp('call it daily log', d);
    d = describeApp('and notes', d);
    expect(d).toMatchObject({ title: 'Daily log', named: true, missed: [] });

    await expect(ruleDescriber('notes', emptyDraft())).resolves.toMatchObject({ title: 'Notes', fields: [{ type: 'input-text' }] });
  });

  it('keeps keys unique', () => {
    const d = describeApp('sleep quality out of 5', describeApp('a sleep tracker with hours of sleep'));
    const twice = describeApp('my weight in kilos', { title: 'X', fields: [{ key: 'weight', title: 'Body', type: 'input-number', options: {}, said: '' }], missed: [] });
    expect(d.fields.map((f) => f.key)).toEqual(['sleep', 'sleep-quality']);
    expect(twice.fields.map((f) => f.key)).toEqual(['weight', 'weight-2']);
  });
});

describe('retypeField', () => {
  it('keeps the options the new type reads and adds the ones it needs', () => {
    const [weight] = describeApp('weight in kilos').fields;
    expect(retypeField(weight, 'input-counter')).toMatchObject({ type: 'input-counter', options: { unit: 'kg' } });
    expect(retypeField(weight, 'input-counter').options).not.toHaveProperty('min');
    const [coffee] = describeApp('coffee').fields;
    const rated = retypeField(coffee, 'input-rating');
    expect(rated).toEqual({ key: 'coffee', title: 'Coffee', type: 'input-rating', options: { min: 1, max: 5 }, said: 'coffee' });
    expect(retypeField(rated, 'input-number').options).toEqual({ min: 0 });
  });
});

describe('draftTemplate', () => {
  it('makes a form, a dashboard charting it and a tab each, which read as a template', () => {
    const t = draftTemplate(describeApp('weight in kilos, mood out of 5, whether I meditated, how many coffees, notes, call it Daily log'));
    const parsed = parseTemplate(JSON.stringify(t));
    expect(parsed).not.toHaveProperty('error');
    expect(t.documents.map((d) => `${d.kind}:${d.id}`)).toEqual(['form:daily-log', 'dashboard:charts']);
    expect(t.tabs.map((x) => x.id)).toEqual(['daily-log', 'charts']);
    expect(t.metrics).toEqual(['weight', 'mood', 'meditated', 'coffees', 'notes']);

    const form = t.documents[0].dashboard;
    expect(form.panels.map((p) => [p.type, p.options?.metric, p.gridPos?.y])).toEqual([
      ['input-number', 'weight', 0],
      ['input-rating', 'mood', 3],
      ['input-toggle', 'meditated', 6],
      ['input-counter', 'coffees', 9],
      ['input-text', 'notes', 12],
    ]);
    const charts = t.documents[1].dashboard.panels;
    expect(charts.map((p) => [p.id, p.type, p.title, p.gridPos])).toEqual([
      [1, 'stat', 'Coffees today', { x: 0, y: 0, w: 24, h: 4 }],
      [2, 'timeseries', 'Weight', { x: 0, y: 4, w: 24, h: 7 }],
      [3, 'timeseries', 'Mood', { x: 0, y: 11, w: 24, h: 7 }],
      [4, 'barchart', 'Coffees per day', { x: 0, y: 18, w: 24, h: 7 }],
      [5, 'barchart', 'Days per week', { x: 0, y: 25, w: 24, h: 7 }],
    ]);
    expect(charts[1].fieldConfig?.defaults?.unit).toBe('suffix: kg');
    expect(charts[2].targets?.[0]).toMatchObject({ metric: 'mood', aggregate: 'avg', bucket: '1d' });
    expect(charts[4].targets?.[0]).toMatchObject({ metric: 'meditated', aggregate: 'sum', bucket: '1w' });
  });

  it('leaves the dashboard out when nothing can be charted', () => {
    const t = draftTemplate(describeApp('notes and the date of my last haircut'));
    expect(t.documents.map((d) => d.kind)).toEqual(['form']);
    expect(t.tabs).toHaveLength(1);
    expect(parseTemplate(JSON.stringify(t))).not.toHaveProperty('error');
  });
});
