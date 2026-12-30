import type { DescribedField } from '../../src/core';

/**
 * Things people might say to describe an app, with the fields they mean. The rule describer is
 * tested on every case; a model describer would be scored on the same ones. `missed` lists the
 * phrases it should leave out rather than guess.
 */
export interface DescribeCase {
  said: string;
  title?: string;
  fields: Pick<DescribedField, 'title' | 'type' | 'options' | 'guessed'>[];
  missed?: string[];
}

const f = (title: string, type: DescribedField['type'], options: DescribedField['options'] = {}, guessed?: boolean) => ({
  title,
  type,
  options,
  ...(guessed && { guessed }),
});

export const DESCRIBE_CASES: DescribeCase[] = [
  {
    said: 'I want to track my weight in kilos, my mood out of 5, whether I meditated, and how long I slept',
    title: 'Weight, mood & more',
    fields: [f('Weight', 'input-number', { unit: 'kg', min: 0, step: 0.1 }), f('Mood', 'input-rating', { min: 1, max: 5 }), f('Meditated', 'input-toggle'), f('Sleep', 'input-duration')],
  },
  {
    // Recognizers often leave the commas out.
    said: 'I want to track my weight in kilos my mood out of five whether I meditated and how long I slept',
    fields: [f('Weight', 'input-number', { unit: 'kg', min: 0, step: 0.1 }), f('Mood', 'input-rating', { min: 1, max: 5 }), f('Meditated', 'input-toggle'), f('Sleep', 'input-duration')],
  },
  {
    said: 'how many coffees I drink a day and which meal, breakfast, lunch or dinner',
    title: 'Coffees & meal',
    fields: [
      f('Coffees', 'input-counter'),
      f('Meal', 'input-select', { choices: [{ label: 'Breakfast', value: 'breakfast' }, { label: 'Lunch', value: 'lunch' }, { label: 'Dinner', value: 'dinner' }] }),
    ],
  },
  {
    said: 'keep track of my runs, distance in miles, rate my effort from 1 to 10 and some notes',
    fields: [f('Runs', 'input-number', { min: 0 }, true), f('Distance', 'input-number', { unit: 'mi', min: 0, step: 0.1 }), f('Effort', 'input-rating', { min: 1, max: 10 }), f('Notes', 'input-text')],
  },
  {
    said: 'a sleep tracker with hours of sleep, sleep quality out of ten and did I nap',
    title: 'Sleep tracker',
    fields: [f('Sleep', 'input-duration'), f('Sleep quality', 'input-rating', { min: 1, max: 10 }), f('Nap', 'input-toggle')],
  },
  { said: 'track coffee', title: 'Coffee', fields: [f('Coffee', 'input-number', { min: 0 }, true)] },
  {
    said: 'screen time, steps, glasses of water and what I ate',
    fields: [f('Screen time', 'input-duration'), f('Steps', 'input-number', { min: 0 }, true), f('Water', 'input-counter', { unit: 'glasses' }), f('What I ate', 'input-text')],
  },
  {
    said: 'the type of workout run, ride or swim, and whether I stretched or not',
    fields: [
      f('Workout', 'input-select', { choices: [{ label: 'Run', value: 'run' }, { label: 'Ride', value: 'ride' }, { label: 'Swim', value: 'swim' }] }),
      f('Stretched', 'input-toggle'),
    ],
  },
  {
    said: 'count my laps and the date of my last oil change, call it Track day',
    title: 'Track day',
    fields: [f('Laps', 'input-counter'), f('Last oil change', 'input-date')],
  },
  {
    said: 'how many glasses of water and whether I took my vitamins',
    fields: [f('Water', 'input-counter', { unit: 'glasses' }), f('Took vitamins', 'input-toggle')],
  },
  {
    said: "I'd like to log my energy on a scale of 1 to 10 and an anxiety rating",
    fields: [f('Energy', 'input-rating', { min: 1, max: 10 }), f('Anxiety', 'input-rating', { min: 1, max: 5 })],
  },
  { said: 'my focus out of 100', fields: [f('Focus', 'input-slider', { min: 0, max: 100 })] },
  { said: 'sleep in hours and reading in pages', fields: [f('Sleep', 'input-duration'), f('Reading', 'input-number', { unit: 'pages', min: 0 })] },
  { said: 'meal: breakfast, lunch or dinner', fields: [f('Meal', 'input-select', { choices: [{ label: 'Breakfast', value: 'breakfast' }, { label: 'Lunch', value: 'lunch' }, { label: 'Dinner', value: 'dinner' }] })] },
  // Speech often has no commas: a scale or a known unit ends a thing, and the next one starts after it.
  { said: 'weight in kilos mood out of 5', fields: [f('Weight', 'input-number', { unit: 'kg', min: 0, step: 0.1 }), f('Mood', 'input-rating', { min: 1, max: 5 })] },
  {
    said: 'dose in grams yield in grams distribution effort out of five taste out of 10 and notes',
    fields: [
      f('Dose', 'input-number', { unit: 'g', min: 0 }),
      f('Yield', 'input-number', { unit: 'g', min: 0 }),
      f('Distribution effort', 'input-rating', { min: 1, max: 5 }),
      f('Taste', 'input-rating', { min: 1, max: 10 }),
      f('Notes', 'input-text'),
    ],
  },
  // A scale after a pause belongs to the thing before it.
  { said: 'Distribution effort. Out of five.', fields: [f('Distribution effort', 'input-rating', { min: 1, max: 5 })] },
  { said: 'sleep quality, 1 to 10', fields: [f('Sleep quality', 'input-rating', { min: 1, max: 10 })] },
  // Scales said other ways.
  { said: 'taste out of 5 stars', fields: [f('Taste', 'input-rating', { min: 1, max: 5 })] },
  { said: 'effort 1-5', fields: [f('Effort', 'input-rating', { min: 1, max: 5 })] },
  { said: 'add crema out of five', fields: [f('Crema', 'input-rating', { min: 1, max: 5 })] },
  // Bare names run together can't be told apart: left out rather than guessed.
  { said: 'grind size dose yield', fields: [], missed: ['grind size dose yield'] },
  { said: 'the quick brown fox jumps over the lazy dog', fields: [], missed: ['the quick brown fox jumps over the lazy dog'] },
  { said: 'how long and thanks', fields: [], missed: ['how long'] },
  {
    // Hours counted are a time, not a count of hours.
    said: 'how many hours I slept and how many minutes of reading',
    fields: [f('Sleep', 'input-duration'), f('Reading', 'input-duration')],
  },
];
