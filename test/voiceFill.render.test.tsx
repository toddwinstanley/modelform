// @vitest-environment jsdom
import './render/dom';
import { act } from 'react';
import { Keyboard } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InputForm, MemoryEntryStore, type Dashboard, type DictationOptions, type FormFiller, type InputPanel, type SpeechRecognizer } from '../src';
import { render, settle } from './render/render';

/** A recognizer the test speaks into; `stop` ends listening and delivers what was heard. */
function fakeRecognizer() {
  const started: DictationOptions[] = [];
  let current: DictationOptions | null = null;
  let heard = '';
  const end = (deliver: boolean) => {
    const o = current;
    current = null;
    if (deliver && heard) o?.onText(heard, true);
    heard = '';
    o?.onEnd();
  };
  const speech: SpeechRecognizer = {
    start(o) {
      started.push(o);
      current = o;
      return { stop: () => end(true), abort: () => end(false) };
    },
  };
  const hear = async (text: string) => {
    await act(async () => {
      heard = text;
      current?.onText(text, false);
    });
    await settle();
  };
  return { speech, started, hear, listening: () => current != null };
}

const at = (y: number, p: Omit<InputPanel, 'gridPos'>): InputPanel => ({ ...p, gridPos: { x: 0, y, w: 24, h: 3 } }) as InputPanel;

const form: Dashboard = {
  title: 'Daily',
  panels: [
    at(0, { type: 'input-number', title: 'Weight', options: { metric: 'weight', step: 0.1, unit: 'kg' } }),
    at(3, { type: 'input-rating', title: 'Mood', options: { metric: 'mood', min: 1, max: 5 } }),
    at(6, { type: 'input-text', title: 'Notes', options: { metric: 'notes' } }),
  ],
};

const button = (el: HTMLElement, name: string) =>
  ([...el.querySelectorAll('[role="button"]')].find((b) => b.getAttribute('aria-label') === name || b.textContent === name) as HTMLElement | undefined) ?? null;
const tap = async (b: HTMLElement) => {
  await act(async () => b.click());
  await settle();
};

describe('filling the whole form by voice', () => {
  it('listens until stopped, fills what was said for review, and saves on Save', async () => {
    const store = new MemoryEntryStore();
    const { speech, started, hear } = fakeRecognizer();
    const view = await render(<InputForm dashboard={form} store={store} speech={speech} speechLang="en-GB" />);

    await tap(button(view.el, 'Fill the form by voice')!);
    expect(started.at(-1)).toMatchObject({ lang: 'en-GB', continuous: true, hints: ['Weight', 'kg', 'Mood', 'Notes'] });
    expect(view.el.textContent).toContain('Listening…');
    await hear('weight seventy two point five, mood four');
    expect(view.el.textContent).toContain('“weight seventy two point five, mood four”');

    await tap(button(view.el, 'Stop dictating')!);
    expect((view.el.querySelector('input') as HTMLInputElement).value).toBe('72.5');
    expect(view.el.textContent).toContain('Filled 2 fields. Check, then Save');
    // Filled inputs are marked for review; the others aren't.
    expect(view.el.textContent!.match(/From voice/g)).toHaveLength(2);
    // Nothing is recorded until Save.
    expect(await store.list({ metrics: ['weight', 'mood'] })).toEqual([]);

    await tap(button(view.el, 'Save')!);
    const saved = await store.list({ metrics: ['weight', 'mood'] });
    expect(Object.fromEntries(saved.map((e) => [e.metric, e.value]))).toEqual({ weight: 72.5, mood: 4 });
    expect(view.el.textContent).not.toContain('From voice');
    await view.unmount();
  });

  it('undoes a fill, keeping edits made before it', async () => {
    const { speech, hear } = fakeRecognizer();
    const view = await render(<InputForm dashboard={form} store={new MemoryEntryStore()} speech={speech} />);
    const notes = view.el.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      set.call(notes, 'typed first');
      notes.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle();

    await tap(button(view.el, 'Fill the form by voice')!);
    await hear('weight 80, notes said instead');
    await tap(button(view.el, 'Stop dictating')!);
    expect((view.el.querySelector('textarea') as HTMLTextAreaElement).value).toBe('said instead');

    await tap(button(view.el, 'Undo')!);
    expect((view.el.querySelector('input') as HTMLInputElement).value).toBe('');
    expect((view.el.querySelector('textarea') as HTMLTextAreaElement).value).toBe('typed first');
    expect(view.el.textContent).not.toContain('From voice');
    await view.unmount();
  });

  it('says so when nothing could be filled', async () => {
    const { speech, hear } = fakeRecognizer();
    const view = await render(<InputForm dashboard={form} store={new MemoryEntryStore()} speech={speech} />);
    await tap(button(view.el, 'Fill the form by voice')!);
    await hear('banana');
    await tap(button(view.el, 'Stop dictating')!);
    expect(view.el.textContent).toContain('Didn’t catch any fields in “banana”');
    await view.unmount();
  });

  it('takes another filler, and turns off with filler={null}', async () => {
    const { speech, hear } = fakeRecognizer();
    const said: string[] = [];
    const filler: FormFiller = async (_form, text) => {
      said.push(text);
      return { values: { mood: 2 }, problems: [{ key: 'weight', problem: 'Heard “heavy”, not a number' }] };
    };
    const view = await render(<InputForm dashboard={form} store={new MemoryEntryStore()} speech={speech} filler={filler} />);
    await tap(button(view.el, 'Fill the form by voice')!);
    await hear('heavy and a bit down');
    await tap(button(view.el, 'Stop dictating')!);
    expect(said).toEqual(['heavy and a bit down']);
    expect(view.el.textContent).toContain('Filled 1 field. Check, then Save. Weight: heard “heavy”, not a number');
    await view.unmount();

    const off = await render(<InputForm dashboard={form} store={new MemoryEntryStore()} speech={speech} filler={null} />);
    expect(button(off.el, 'Fill the form by voice')).toBeNull();
    await off.unmount();
    // No recognizer, no whole-form microphone either.
    const none = await render(<InputForm dashboard={form} store={new MemoryEntryStore()} speech={null} />);
    expect(button(none.el, 'Fill the form by voice')).toBeNull();
    await none.unmount();
  });

  it('shares the microphone with the fields: starting one stops the other', async () => {
    const { speech, started, listening } = fakeRecognizer();
    const view = await render(<InputForm dashboard={form} store={new MemoryEntryStore()} speech={speech} />);
    await tap(button(view.el, 'Dictate Weight')!);
    await tap(button(view.el, 'Fill the form by voice')!);
    expect(started).toHaveLength(2);
    expect(listening()).toBe(true);
    expect(view.el.querySelectorAll('[aria-label="Stop dictating"]')).toHaveLength(1);
    expect(button(view.el, 'Dictate Weight')).not.toBeNull();
    await view.unmount();
  });
});

describe('the footer while the keyboard is up', () => {
  // react-native-web's Keyboard never fires; capture the form's listeners and fire them by hand.
  const listeners: Record<string, (() => void)[]> = {};
  const keyboard = async (event: 'keyboardDidShow' | 'keyboardDidHide') => {
    await act(async () => listeners[event]?.forEach((cb) => cb()));
    await settle();
  };
  afterEach(() => vi.restoreAllMocks());
  // Focus moves into or out of a field as the keyboard comes up, as on a phone.
  const focus = async (el: HTMLElement, how: 'focus' | 'blur' = 'focus') => {
    await act(async () => el[how]());
    await new Promise((r) => setTimeout(r, 0));
    await settle();
  };
  const weightField = (el: HTMLElement) => el.querySelector('input') as HTMLInputElement;
  const spyOnKeyboard = () =>
    vi.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: () => void) => {
      (listeners[event] ??= []).push(cb);
      return { remove: () => (listeners[event] = listeners[event].filter((c) => c !== cb)) };
    }) as never);

  it('shows Done in place of voice fill, and drops a failed fill’s message', async () => {
    spyOnKeyboard();
    const { speech, hear } = fakeRecognizer();
    const view = await render(<InputForm dashboard={form} store={new MemoryEntryStore()} speech={speech} />);
    await tap(button(view.el, 'Fill the form by voice')!);
    await hear('banana');
    await tap(button(view.el, 'Stop dictating')!);
    expect(view.el.textContent).toContain('Didn’t catch any fields');

    await focus(weightField(view.el));
    await keyboard('keyboardDidShow');
    expect(button(view.el, 'Done, close the keyboard')).not.toBeNull();
    expect(button(view.el, 'Fill the form by voice')).toBeNull();
    expect(view.el.textContent).not.toContain('Didn’t catch any fields');
    expect(view.el.textContent).toContain('Nothing to save');

    await keyboard('keyboardDidHide');
    expect(button(view.el, 'Fill the form by voice')).not.toBeNull();
    await view.unmount();
  });

  it('keeps a successful fill’s message, which still applies while typing', async () => {
    spyOnKeyboard();
    const { speech, hear } = fakeRecognizer();
    const view = await render(<InputForm dashboard={form} store={new MemoryEntryStore()} speech={speech} />);
    await tap(button(view.el, 'Fill the form by voice')!);
    await hear('weight 80');
    await tap(button(view.el, 'Stop dictating')!);
    await focus(weightField(view.el));
    await keyboard('keyboardDidShow');
    expect(view.el.textContent).toContain('Filled 1 field. Check, then Save');
    await view.unmount();
  });

  it('leaves the footer alone while typing in a field outside the form', async () => {
    spyOnKeyboard();
    const { speech } = fakeRecognizer();
    const view = await render(
      <>
        <input aria-label="Name for your copy" />
        <InputForm dashboard={form} store={new MemoryEntryStore()} speech={speech} />
      </>,
    );
    const outside = view.el.querySelector('input[aria-label="Name for your copy"]') as HTMLInputElement;
    await focus(outside);
    await keyboard('keyboardDidShow');
    expect(button(view.el, 'Done, close the keyboard')).toBeNull();
    expect(button(view.el, 'Fill the form by voice')).not.toBeNull();

    // From one of the form's fields back out of the form, the keyboard staying up.
    const weight = [...view.el.querySelectorAll('input')].find((i) => i !== outside) as HTMLInputElement;
    await focus(weight);
    expect(button(view.el, 'Done, close the keyboard')).not.toBeNull();
    await focus(weight, 'blur');
    await focus(outside);
    expect(button(view.el, 'Done, close the keyboard')).toBeNull();
    await view.unmount();
  });

  it('closes the keyboard once a Save goes through, not when it can’t save', async () => {
    spyOnKeyboard();
    const dismiss = vi.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    const { speech, hear } = fakeRecognizer();
    const store = new MemoryEntryStore();
    const view = await render(<InputForm dashboard={form} store={store} speech={speech} />);
    await tap(button(view.el, 'Save')!);
    expect(dismiss).not.toHaveBeenCalled();

    await tap(button(view.el, 'Fill the form by voice')!);
    await hear('weight 80');
    await tap(button(view.el, 'Stop dictating')!);
    await tap(button(view.el, 'Save')!);
    expect((await store.list({ metrics: ['weight'] })).map((e) => e.value)).toEqual([80]);
    expect(dismiss).toHaveBeenCalledTimes(1);
    await view.unmount();
  });
});

describe('counting by voice', () => {
  const track: Dashboard = {
    title: 'Track day',
    panels: [
      at(0, { type: 'input-counter', title: 'Laps', options: { metric: 'laps' } }),
      at(3, { type: 'input-counter', title: 'Offs', options: { metric: 'offs', increment: 2 } }),
    ],
  };
  const total = async (store: MemoryEntryStore, metric: string) => (await store.list({ metrics: [metric] })).reduce((n, e) => n + (e.value ?? 0), 0);

  it('offers the microphone on a form with only counters, counts each name said, and records it when stopped', async () => {
    const store = new MemoryEntryStore();
    const { speech, started, hear } = fakeRecognizer();
    const view = await render(<InputForm dashboard={track} store={store} speech={speech} />);

    await tap(button(view.el, 'Fill the form by voice')!);
    expect(started.at(-1)).toMatchObject({ hints: ['Laps', 'Offs'] });
    expect(view.el.textContent).toContain('say a counter’s name each time to count it');
    await hear('lap lap off lap');
    // Running counts while listening; nothing recorded yet.
    expect(view.el.textContent).toContain('Laps +3 · Offs +2 · “lap lap off lap”');
    expect(await store.list({ metrics: ['laps', 'offs'] })).toEqual([]);

    await tap(button(view.el, 'Stop dictating')!);
    // One entry per mention, each the counter's increment, recorded at once.
    expect((await store.list({ metrics: ['laps'] })).length).toBe(3);
    expect(await total(store, 'offs')).toBe(2);
    expect(view.el.textContent).toContain('Added 3 to Laps, 2 to Offs');

    await tap(button(view.el, 'Undo')!);
    expect(await store.list({ metrics: ['laps', 'offs'] })).toEqual([]);
    expect(button(view.el, 'Undo')).toBeNull();
    await view.unmount();
  });

  it('counts alongside filling the other fields, which still wait for Save', async () => {
    const store = new MemoryEntryStore();
    const { speech, hear } = fakeRecognizer();
    const mixed: Dashboard = { title: 'Mixed', panels: [...form.panels, at(9, { type: 'input-counter', title: 'Water', options: { metric: 'water' } })] };
    const view = await render(<InputForm dashboard={mixed} store={store} speech={speech} />);

    await tap(button(view.el, 'Fill the form by voice')!);
    await hear('weight 72, water, mood four, water');
    await tap(button(view.el, 'Stop dictating')!);
    expect(await total(store, 'water')).toBe(2);
    expect(view.el.textContent).toContain('Added 2 to Water. Filled 2 fields. Check, then Save');
    expect(await store.list({ metrics: ['weight', 'mood'] })).toEqual([]);

    // Undo takes back the fill and the counts together.
    await tap(button(view.el, 'Undo')!);
    expect(await store.list({ metrics: ['water'] })).toEqual([]);
    expect((view.el.querySelector('input') as HTMLInputElement).value).toBe('');
    await view.unmount();
  });

  describe('counters per Save', () => {
    const diff: Dashboard = {
      title: 'Differential',
      panels: [
        at(0, { type: 'input-counter', title: 'Input', options: { metric: 'input', per: 'save', unit: 'turns' } }),
        at(3, { type: 'input-counter', title: 'Left', options: { metric: 'left', per: 'save', record: 'always' } }),
        at(6, { type: 'input-counter', title: 'Right', options: { metric: 'right', per: 'save' } }),
        at(9, { type: 'input-counter', title: 'Water', options: { metric: 'water' } }),
      ],
    };
    // The count as shown: the first part of the counter, before its buttons.
    const shown = (el: HTMLElement, title: string) => el.querySelector(`[aria-label="${title}"]`)?.firstElementChild?.textContent;

    it('holds what was counted until Save, records the totals together, and starts again from 0', async () => {
      const store = new MemoryEntryStore();
      const { speech, hear } = fakeRecognizer();
      const view = await render(<InputForm dashboard={diff} store={store} speech={speech} />);
      expect(shown(view.el, 'Input')).toBe('0 turns');

      await tap(button(view.el, 'Fill the form by voice')!);
      await hear('input input left input water left input');
      await tap(button(view.el, 'Stop dictating')!);
      expect(shown(view.el, 'Input')).toBe('4 turns');
      expect(shown(view.el, 'Left')).toBe('2');
      expect(shown(view.el, 'Right')).toBe('0');
      // Only the day counter recorded straight away.
      expect(await store.list({ metrics: ['input', 'left', 'right'] })).toEqual([]);
      expect(await total(store, 'water')).toBe(1);
      expect(view.el.textContent).toContain('Added 4 to Input, 2 to Left, 1 to Water');

      // Counting again adds to what's held.
      await tap(button(view.el, 'Fill the form by voice')!);
      await hear('right input');
      await tap(button(view.el, 'Stop dictating')!);
      expect(shown(view.el, 'Input')).toBe('5 turns');
      expect(shown(view.el, 'Right')).toBe('1');

      await tap(button(view.el, 'Save')!);
      const saved = await store.list({ metrics: ['input', 'left', 'right'] });
      expect(Object.fromEntries(saved.map((e) => [e.metric, e.value]))).toEqual({ input: 5, left: 2, right: 1 });
      expect(new Set(saved.map((e) => e.save)).size).toBe(1);
      expect(shown(view.el, 'Input')).toBe('0 turns');
      expect(shown(view.el, 'Left')).toBe('0');
      expect(shown(view.el, 'Right')).toBe('0');
      await view.unmount();
    });

    it('takes a count back with Undo', async () => {
      const store = new MemoryEntryStore();
      const { speech, hear } = fakeRecognizer();
      const view = await render(<InputForm dashboard={diff} store={store} speech={speech} />);
      await tap(button(view.el, 'Fill the form by voice')!);
      await hear('left left');
      await tap(button(view.el, 'Stop dictating')!);
      expect(shown(view.el, 'Left')).toBe('2');
      await tap(button(view.el, 'Undo')!);
      expect(shown(view.el, 'Left')).toBe('0');
      expect(view.el.textContent).toContain('Nothing to save');
      await view.unmount();
    });

    it('counts with + and takes a tap back with −, never below 0, and records 0 only when told to', async () => {
      const store = new MemoryEntryStore();
      const view = await render(<InputForm dashboard={diff} store={store} speech={null} />);
      const minus = () => [...view.el.querySelectorAll('[aria-label="Take away 1"]')] as HTMLElement[];
      const plus = () => [...view.el.querySelectorAll('[aria-label="Add 1"]')] as HTMLElement[];
      await tap(plus()[0]);
      await tap(plus()[0]);
      await tap(minus()[0]);
      await tap(minus()[0]);
      await tap(minus()[0]);
      expect(shown(view.el, 'Input')).toBe('0 turns');
      await tap(plus()[0]);
      // Nothing recorded on tap.
      expect(await store.list({ metrics: ['input'] })).toEqual([]);

      await tap(button(view.el, 'Save')!);
      const saved = await store.list({ metrics: ['input', 'left', 'right'] });
      // Left records every Save, so its 0 too; Right wasn't counted, so it isn't recorded.
      expect(Object.fromEntries(saved.map((e) => [e.metric, e.value]))).toEqual({ input: 1, left: 0 });
      await view.unmount();
    });
  });

  it('says it heard nothing to count or fill', async () => {
    const store = new MemoryEntryStore();
    const { speech, hear } = fakeRecognizer();
    const view = await render(<InputForm dashboard={track} store={store} speech={speech} />);
    await tap(button(view.el, 'Fill the form by voice')!);
    await hear('nice weather today');
    await tap(button(view.el, 'Stop dictating')!);
    expect(view.el.textContent).toContain('Didn’t catch any counters’ names in “nice weather today”');
    expect(await store.list({ metrics: ['laps', 'offs'] })).toEqual([]);
    await view.unmount();
  });
});
