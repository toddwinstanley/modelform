import type { Dashboard, DocChange } from '../../src/core';

/**
 * Things people might say to change an app, with the changes they mean, against the Daily log
 * form below (or its dashboard). The rule edit describer is tested on every case; a model
 * describer would be scored on the same ones. `missed` lists what it should leave alone.
 */
export interface EditCase {
  said: string;
  kind?: 'form' | 'dashboard';
  changes: DocChange[];
  missed?: string[];
  /** Keys of fields added with a guessed type. */
  guessed?: string[];
}

const input = (id: number, type: string, title: string, metric: string, options: Record<string, unknown> = {}) => ({
  id,
  type,
  title,
  gridPos: { x: 0, y: (id - 1) * 3, w: 24, h: 3 },
  options: { metric, ...options },
});

export const DAILY_LOG: Dashboard = {
  kind: 'form',
  title: 'Daily log',
  panels: [
    input(1, 'input-number', 'Weight', 'weight', { unit: 'kg', min: 0, step: 0.1 }),
    input(2, 'input-rating', 'Mood', 'mood', { min: 1, max: 5 }),
    input(3, 'input-toggle', 'Meditated', 'meditated'),
    input(4, 'input-duration', 'Sleep', 'sleep'),
    input(5, 'input-counter', 'Coffee', 'coffee'),
    input(6, 'input-select', 'Meal', 'meal', { choices: [{ label: 'Breakfast', value: 'breakfast' }, { label: 'Lunch', value: 'lunch' }, { label: 'Dinner', value: 'dinner' }] }),
    input(7, 'input-text', 'Notes', 'notes'),
  ],
};

export const CHARTS: Dashboard = { kind: 'dashboard', title: 'Charts', panels: [] };

export const EDIT_CASES: EditCase[] = [
  { said: 'add a notes field', changes: [], missed: ['add a notes field'] },
  { said: 'add a comments field', changes: [{ op: 'add_field', field: { type: 'input-text', title: 'Comments', options: { metric: 'comments' } } }] },
  {
    said: 'also track water in glasses',
    changes: [{ op: 'add_field', field: { type: 'input-counter', title: 'Water', options: { metric: 'water', unit: 'glasses' } } }],
  },
  { said: 'remove meditation', changes: [{ op: 'remove_field', field: 'meditated' }] },
  { said: 'get rid of the notes field', changes: [{ op: 'remove_field', field: 'notes' }] },
  { said: 'rename mood to energy', changes: [{ op: 'update_field', field: 'mood', title: 'Energy' }] },
  { said: 'call coffee caffeine', changes: [{ op: 'update_field', field: 'coffee', title: 'Caffeine' }] },
  { said: 'make mood out of 10', changes: [{ op: 'update_field', field: 'mood', options: { max: 10 } }] },
  { said: 'weight in pounds', changes: [{ op: 'update_field', field: 'weight', options: { unit: 'lb' } }] },
  {
    said: 'make coffee a number',
    changes: [{ op: 'update_field', field: 'coffee', type: 'input-number', options: { min: 0 } }],
  },
  {
    said: 'turn meditation into a checkbox',
    changes: [{ op: 'update_field', field: 'meditated', options: { display: 'checkbox' } }],
  },
  // Sleep is already a time, so saying it as one changes nothing.
  { said: 'how many hours I slept', changes: [] },
  {
    said: 'add snack to meal',
    changes: [
      {
        op: 'update_field',
        field: 'meal',
        options: { choices: [{ label: 'Breakfast', value: 'breakfast' }, { label: 'Lunch', value: 'lunch' }, { label: 'Dinner', value: 'dinner' }, { label: 'Snack', value: 'snack' }] },
      },
    ],
  },
  { said: 'move sleep to the top', changes: [{ op: 'move_field', field: 'sleep', place: 'top' }] },
  { said: 'put notes first', changes: [{ op: 'move_field', field: 'notes', place: 'top' }] },
  { said: 'move coffee after weight', changes: [{ op: 'move_field', field: 'coffee', place: { after: 'weight' } }] },
  {
    // Several at once, and "it" for the field just named.
    said: 'add a field for energy out of 5 and move it to the top, and remove notes',
    changes: [
      { op: 'add_field', field: { type: 'input-rating', title: 'Energy', options: { metric: 'energy', min: 1, max: 5 } } },
      { op: 'move_field', field: 'energy', place: 'top' },
      { op: 'remove_field', field: 'notes' },
    ],
  },
  // Naming nothing in the form is a miss, never a guess.
  { said: 'remove the purple elephant', changes: [], missed: ['remove the purple elephant'] },
  { said: 'make steps out of 10', changes: [], missed: ['make steps out of 10'] },
  { said: 'move snacks to the top', changes: [], missed: ['move snacks to the top'] },
  // Saying a field that's there with nothing new changes nothing.
  { said: 'mood out of 5', changes: [] },
  // Charts belong to dashboards.
  { said: 'add a chart of weight', changes: [], missed: ['add a chart of weight'] },
  {
    said: 'add a chart of weight',
    kind: 'dashboard',
    changes: [
      {
        op: 'add_panel',
        panel: {
          type: 'timeseries',
          title: 'Weight',
          gridPos: { x: 0, y: 0, w: 24, h: 7 },
          datasource: { type: 'modelform-local' },
          targets: [{ refId: 'A', metric: 'weight', alias: 'Weight' }],
          fieldConfig: { defaults: { unit: 'suffix: kg' } },
        },
      },
    ],
  },
  {
    said: 'chart coffee per week',
    kind: 'dashboard',
    changes: [
      {
        op: 'add_panel',
        panel: {
          type: 'barchart',
          title: 'Coffee per week',
          gridPos: { x: 0, y: 0, w: 24, h: 7 },
          datasource: { type: 'modelform-local' },
          targets: [{ refId: 'A', metric: 'coffee', alias: 'Coffee', aggregate: 'sum', bucket: '1w' }],
          fieldConfig: { defaults: { min: 0, decimals: 0 } },
        },
      },
    ],
  },
  // Said the way people talk.
  {
    said: 'okay can you add how much water I drank in litres',
    changes: [{ op: 'add_field', field: { type: 'input-number', title: 'Water', options: { metric: 'water', unit: 'L', min: 0, step: 0.1 } } }],
  },
  { said: 'I want to change mood to be out of ten', changes: [{ op: 'update_field', field: 'mood', options: { max: 10 } }] },
  { said: 'change my weight to pounds', changes: [{ op: 'update_field', field: 'weight', options: { unit: 'lb' } }] },
  // A rating made a slider keeps its range.
  { said: 'make the mood field a slider', changes: [{ op: 'update_field', field: 'mood', type: 'input-slider' }] },
  { said: 'move meditation above sleep', changes: [{ op: 'move_field', field: 'meditated', place: { before: 'sleep' } }] },
  {
    said: 'delete coffee and add how many teas',
    changes: [
      { op: 'remove_field', field: 'coffee' },
      { op: 'add_field', field: { type: 'input-counter', title: 'Teas', options: { metric: 'teas' } } },
    ],
  },
  {
    said: 'which meal breakfast lunch dinner or snack',
    changes: [
      {
        op: 'update_field',
        field: 'meal',
        options: { choices: [{ label: 'Breakfast', value: 'breakfast' }, { label: 'Lunch', value: 'lunch' }, { label: 'Dinner', value: 'dinner' }, { label: 'Snack', value: 'snack' }] },
      },
    ],
  },
  // More than one choice, or back to one.
  { said: 'make meal multi-select', changes: [{ op: 'update_field', field: 'meal', options: { multi: true } }] },
  { said: 'make meal pick one', changes: [] },
  {
    said: 'add symptoms, any of headache, nausea or fatigue',
    changes: [
      {
        op: 'add_field',
        field: {
          type: 'input-select',
          title: 'Symptoms',
          options: { metric: 'symptoms', choices: [{ label: 'Headache', value: 'headache' }, { label: 'Nausea', value: 'nausea' }, { label: 'Fatigue', value: 'fatigue' }], multi: true },
        },
      },
    ],
  },
  // A type with no cue is added only when "add" was said, and is pointed out as a guess.
  { said: 'add stretching', changes: [{ op: 'add_field', field: { type: 'input-number', title: 'Stretching', options: { metric: 'stretching', min: 0 } } }], guessed: ['stretching'] },
  { said: 'stretching', changes: [], missed: ['stretching'] },
  // Not understood, so left alone: a rename without "rename", a swap, "it" with nothing named before.
  { said: 'change coffee to tea', changes: [], missed: ['change coffee to tea'] },
  { said: 'swap mood and sleep', changes: [], missed: ['swap mood', 'sleep'] },
  { said: 'move it to the top', changes: [], missed: ['move it to the top'] },
  { said: 'make notes bigger', changes: [], missed: ['make notes bigger'] },
  { said: 'remove meditation', kind: 'dashboard', changes: [], missed: ['remove meditation'] },
];
