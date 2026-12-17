import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import {
  entriesToItems,
  entryToInputValue,
  groupFields,
  groupProblems,
  groupToEntries,
  inputGroups,
  inputProblem,
  isEmptyItem,
  literalDefault,
  newSaveId,
  plainInputPanels,
  recordsEverySave,
  sameSave,
  toEntries,
  type Entry,
  type GroupItem,
  type InputChoice,
  type InputGroupPanel,
  type InputPanel,
  type InputValue,
  type NewEntry,
} from '../../core/inputs';
import { fillForm, type FillCounter, type FillResult, type FormFiller } from '../../core/formFill';
import { ruleFiller } from '../../core/ruleFill';
import type { EntryStore } from '../../core/local';
import type { Dashboard } from '../../core/schema';
import { DashboardProvider } from '../context';
import { DashboardView } from '../DashboardView';
import { CONTROL_TEXT_MAX } from '../textScale';
import { webSpeechRecognizer, type SpeechRecognizer } from '../speech';
import { useDashTheme } from '../theme';
import { MicButton } from './Dictation';
import { EntryTimePicker, entryTimestamp, NOW, type EntryTime } from './EntryTime';
import { groupKey, InputFormContext, type FormGroup, type InputFormState } from './formContext';
import { FormFieldsContext, useFormFieldOrder } from './formFields';
import { useVoiceFill } from './VoiceFill';

export interface InputFormProps {
  dashboard: Dashboard;
  store: EntryStore;
  /** Called after Save with the entries just recorded. */
  onSaved?(count: number, entries: Entry[]): void;
  /** Choice lists for input-select panels that set `choicesFrom`, keyed by that name. */
  choices?: Record<string, InputChoice[]>;
  /** Shown above the panels in place of the "Recording for" time picker. */
  header?: ReactNode;
  /** With `header`: the time to record a Save at (default now). */
  timestamp?(): number;
  /** Initial values supplied by the app, keyed by metric. They take the place of the panels' own `default`. */
  defaults?: Record<string, InputValue>;
  /**
   * Called on Save before anything is recorded, with the time it will be recorded at.
   * Resolve with entries to record alongside the form's (e.g. asked for in a dialog), or
   * null to cancel the save and keep the edits.
   */
  beforeSave?(ts: number): Promise<NewEntry[] | null>;
  /**
   * The entries of an earlier Save, to edit it. The form starts from their values (inputs
   * without one start empty, not from defaults), and Save records every input again in place
   * of them, at their timestamp or the time picked in the "Recording for" bar (a changed time
   * counts as a change to save).
   */
  editing?: Entry[];
  /**
   * Dictation for text, number, duration and choice inputs. On the web the browser's speech
   * recognition is used by default where there is one; elsewhere pass a recognizer (an adapter
   * over expo-speech-recognition, say). null turns dictation off.
   */
  speech?: SpeechRecognizer | null;
  /** Language to dictate in (BCP-47); the recognizer's default when missing. */
  speechLang?: string;
  /**
   * Fills the whole form from one thing said, with a microphone beside Save. What it fills is
   * highlighted for review; nothing is recorded until Save. Default ruleFiller (no model); null
   * turns it off. Needs `speech` too.
   */
  filler?: FormFiller | null;
  /**
   * Edits to start from, keyed by metric: a draft kept from before (see onDraftChange), e.g. a game
   * in progress when the app was closed. Read once, when the form mounts.
   */
  draft?: Record<string, InputValue>;
  /**
   * Called as the form's draft changes, for forms that share it (`"live": true`) or keep it: every
   * input's current value (defaults included) and just the edits. Called with null when the draft
   * ends: `ended` says whether it was saved or discarded. input-group items aren't in the draft.
   */
  onDraftChange?(draft: FormDraft | null, ended?: 'saved' | 'discarded'): void;
}

/** What a form shows before Save. See InputFormProps.onDraftChange. */
export interface FormDraft {
  /** Every plain input's value as shown, defaults included; null where empty. */
  values: Record<string, InputValue>;
  /** Only the inputs that were changed. */
  edits: Record<string, InputValue>;
}

const decimalsOf = (n: number) => (String(n).split('.')[1] ?? '').length;

/** "4 to Laps" (or "Laps +4", with ' +') for each counter counted, in the form's order. */
function describeCounts(counters: FillCounter[], counts: Record<string, number>, join: ' to ' | ' +'): string[] {
  return counters
    .filter((c) => counts[c.key] > 0)
    .map((c) => {
      const n = counts[c.key] * c.increment;
      return join === ' to ' ? `${n} to ${c.label}` : `${c.label} +${n}`;
    });
}

/** The form's own text for its Save button, if it has usable text. */
export function formSaveLabel(dashboard: Dashboard): string | undefined {
  const label = typeof dashboard.saveLabel === 'string' ? dashboard.saveLabel.trim() : '';
  return label ? label.slice(0, 20) : undefined;
}

const NO_CHOICES: Record<string, InputChoice[]> = {};
const NO_DEFAULTS: Record<string, InputValue> = {};

/** The browser's recognizer, made once: a default for forms on the web. */
let webSpeech: SpeechRecognizer | null | undefined;
const defaultSpeech = () => (Platform.OS === 'web' ? (webSpeech ??= webSpeechRecognizer()) : null);

/** The value each input had in `entries`, null where it had none. */
function savedValues(panels: InputPanel[], entries: Entry[]): Record<string, InputValue> {
  const values: Record<string, InputValue> = {};
  for (const p of panels) {
    const mine = entries.filter((e) => e.metric === p.options.metric);
    values[p.options.metric] = p.options.multi ? (mine.length ? mine.map((e) => (e.text ?? e.value)!) : null) : entryToInputValue(p, mine[0]);
  }
  return values;
}

/** An item as the form holds it: a stable key for the list, its values, and which of them were edited. */
interface HeldItem {
  key: string;
  values: GroupItem;
  edited: string[];
}

/** The items of each group's latest Save, keyed by groupKey. */
async function lastItems(store: EntryStore, group: InputGroupPanel): Promise<GroupItem[]> {
  const metrics = groupFields(group).map((f) => f.options.metric);
  const latest = (await Promise.all(metrics.map((m) => store.latest(m)))).filter((e): e is Entry => !!e).sort((a, b) => b.ts - a.ts)[0];
  if (!latest) return [];
  return entriesToItems(group, sameSave(latest, await store.list({ metrics, from: latest.ts, to: latest.ts })));
}

/** A new item at `position`: fields' literal defaults, and "last" defaults from the item at that position last time. */
function freshItem(group: InputGroupPanel, position: number, last: GroupItem[] | undefined): GroupItem {
  const item: GroupItem = {};
  for (const f of groupFields(group)) {
    const v = f.options.default === 'last' ? last?.[position]?.[f.options.metric] : literalDefault(f);
    if (v !== undefined && v !== null) item[f.options.metric] = v;
  }
  return item;
}

/** What a group shows before it's edited. */
function baseItems(group: InputGroupPanel, editing: Entry[] | undefined, last: GroupItem[] | undefined): HeldItem[] {
  const start = group.options.start;
  const values = editing
    ? entriesToItems(group, editing)
    : start === 'last' && last?.length
      ? last
      : Array.from({ length: typeof start === 'number' ? Math.max(0, start) : 1 }, (_, i) => freshItem(group, i, last));
  return values.map((v, i) => ({ key: `b${i}`, values: v, edited: [] }));
}

let nextItemKey = 1;

/**
 * A data entry form laid out from dashboard JSON with input-* panels. Edited values are
 * staged until Save, then recorded together at the chosen timestamp, along with the inputs that
 * record every Save (`record: "always"`, and required ones; see recordsEverySave). Counters record immediately on tap,
 * except `per: "save"` ones, whose count is held like any value.
 */
export function InputForm({
  dashboard,
  store,
  onSaved,
  choices = NO_CHOICES,
  header,
  timestamp,
  defaults: given = NO_DEFAULTS,
  beforeSave,
  editing,
  speech: givenSpeech,
  speechLang,
  filler = ruleFiller,
  draft,
  onDraftChange,
}: InputFormProps) {
  const speech = givenSpeech === undefined ? defaultSpeech() : givenSpeech;
  const theme = useDashTheme();
  const { fontScale } = useWindowDimensions();
  const panels = useMemo(() => plainInputPanels(dashboard), [dashboard]);
  const saveLabel = formSaveLabel(dashboard);
  const groups = useMemo(() => inputGroups(dashboard), [dashboard]);
  const saved = useMemo(() => (editing ? savedValues(panels, editing) : NO_DEFAULTS), [panels, editing]);
  const [defaults, setDefaults] = useState<Record<string, InputValue>>({});
  const [edits, setEdits] = useState<Record<string, InputValue>>(() => {
    if (!draft || editing) return {};
    const metrics = new Set(panels.map((p) => p.options.metric));
    return Object.fromEntries(Object.entries(draft).filter(([m]) => metrics.has(m)));
  });
  // Items each group's latest Save had, for `start: "last"` and fields' "last" defaults.
  const [last, setLast] = useState<Record<string, GroupItem[]>>({});
  // Groups the user has changed, keyed by groupKey. Untouched groups show their base items.
  const [groupEdits, setGroupEdits] = useState<Record<string, HeldItem[]>>({});
  // Editing starts from the Save's own time.
  const editedAt = editing?.[0]?.ts;
  const startTime = useMemo<EntryTime>(() => (editedAt !== undefined ? { at: editedAt } : NOW), [editedAt]);
  const [entryTime, setEntryTime] = useState<EntryTime>(startTime);
  const [status, setStatus] = useState<string | null>(null);
  // After a Save is refused, every problem shows; before it, only those of values being edited.
  const [checked, setChecked] = useState(false);
  // Inputs the last voice fill set, highlighted until edited, saved or discarded.
  const [filled, setFilled] = useState<Record<string, true>>({});
  // The edits from before the last voice fill, while it can still be undone.
  const [beforeFill, setBeforeFill] = useState<Record<string, InputValue> | null>(null);
  // The entries the last voice session counted, while they can still be undone.
  const [counted, setCounted] = useState<Entry[] | null>(null);
  const fillable = useMemo(() => fillForm(dashboard, choices), [dashboard, choices]);

  // Reloads as the store changes, so "last" follows each save.
  useEffect(() => {
    let run = 0;
    const load = async () => {
      const mine = ++run;
      const next: Record<string, InputValue> = {};
      for (const p of panels) {
        if (p.options.default === 'last') next[p.options.metric] = entryToInputValue(p, await store.latest(p.options.metric));
        else {
          const d = literalDefault(p);
          if (d !== undefined) next[p.options.metric] = d;
        }
      }
      const lastNext: Record<string, GroupItem[]> = {};
      for (const g of groups) {
        const wanted = g.options.start === 'last' || groupFields(g).some((f) => f.options.default === 'last');
        if (wanted) lastNext[groupKey(g)] = await lastItems(store, g);
      }
      if (mine === run) {
        setDefaults(next);
        setLast(lastNext);
      }
    };
    load();
    const unsubscribe = store.subscribe(load);
    return () => {
      run = -1;
      unsubscribe();
    };
  }, [panels, groups, store]);

  const base = useMemo(() => Object.fromEntries(groups.map((g) => [groupKey(g), baseItems(g, editing, last[groupKey(g)])])), [groups, editing, last]);
  const itemsOf = useCallback((g: InputGroupPanel) => groupEdits[groupKey(g)] ?? base[groupKey(g)] ?? [], [groupEdits, base]);

  const state = useMemo<InputFormState>(() => {
    const value = (m: string) => (m in edits ? edits[m] : m in saved ? saved[m] : m in given ? given[m] : defaults[m] ?? null);
    return {
      value,
      setValue: (m, v) => {
        setStatus(null);
        // Same value: keep the same object, so nothing re-renders (a slider drag repeats its value many times).
        setEdits((e) => (m in e && Object.is(e[m], v) ? e : { ...e, [m]: v }));
        setFilled((f) => {
          if (!(m in f)) return f;
          const { [m]: _, ...rest } = f;
          return rest;
        });
        setBeforeFill(null);
        setCounted(null);
      },
      isDirty: (m) => m in edits,
      filled: (m) => m in filled,
      store,
      choices,
      speech,
      speechLang,
      problem: (m) => {
        const p = panels.find((x) => x.options.metric === m);
        return p && (checked || m in edits) ? inputProblem(p, value(m)) : undefined;
      },
      group: (g) => groupState(g, itemsOf(g), last[groupKey(g)], groupKey(g) in groupEdits, checked, (update) => {
        setStatus(null);
        setGroupEdits((all) => ({ ...all, [groupKey(g)]: update(all[groupKey(g)] ?? base[groupKey(g)] ?? []) }));
      }),
    };
  }, [edits, saved, defaults, given, store, choices, speech, speechLang, panels, checked, itemsOf, last, groupEdits, base, filled]);

  // The draft, for onDraftChange: sent when what the form shows changes while it has edits, and null once they're gone.
  const draftChange = useRef(onDraftChange);
  useEffect(() => {
    draftChange.current = onDraftChange;
  }, [onDraftChange]);
  const endReason = useRef<'saved' | 'discarded' | null>(null);
  const sentDraft = useRef<string | null>(null);
  useEffect(() => {
    const notify = draftChange.current;
    if (!notify || editing) return;
    if (!Object.keys(edits).length) {
      const reason = endReason.current ?? 'discarded';
      endReason.current = null;
      if (sentDraft.current === null) return;
      sentDraft.current = null;
      notify(null, reason);
      return;
    }
    const next: FormDraft = { values: Object.fromEntries(panels.map((p) => [p.options.metric, state.value(p.options.metric)])), edits };
    const text = JSON.stringify(next);
    if (text === sentDraft.current) return;
    sentDraft.current = text;
    notify(next);
  }, [edits, state, panels, editing]);

  const clearFill = () => {
    setFilled({});
    setBeforeFill(null);
    setCounted(null);
  };

  // A voice fill that failed ("Didn’t hear anything") says so in the footer until the next edit. Once the keyboard
  // is up the person is typing instead, and the footer's first button is Done, so the message no longer applies.
  const voiceFailure = useRef<string | null>(null);
  const showVoiceFailure = useCallback((message: string) => {
    voiceFailure.current = message;
    setStatus(message);
  }, []);

  const onFilled = useCallback(
    async (result: FillResult, said: string, counts: Record<string, number>) => {
      const keys = Object.keys(result.values);
      const label = (key: string) => fillable.fields.find((f) => f.key === key)?.label ?? key;
      const problem = result.problems[0];
      const problemText = problem ? (problem.key ? `${label(problem.key)}: ${problem.problem.charAt(0).toLowerCase()}${problem.problem.slice(1)}` : problem.problem) : '';
      // Counters record when counted, as a tap does: one entry per mention, now. Undo takes them back.
      // A "save" counter adds to the count the form holds instead, as its + does; Undo puts the count back.
      const countedKeys = fillable.counters.filter((c) => counts[c.key] > 0);
      const recorded = countedKeys.filter((c) => !c.held);
      const held: Record<string, InputValue> = {};
      for (const c of countedKeys) {
        if (!c.held) continue;
        const now = state.value(c.key);
        held[c.key] = Number(((typeof now === 'number' ? now : 0) + counts[c.key] * c.increment).toFixed(decimalsOf(c.increment)));
      }
      let added: Entry[] = [];
      if (recorded.length) {
        const now = Date.now();
        added = await store.add(recorded.flatMap((c) => Array.from({ length: counts[c.key] }, () => ({ metric: c.key, ts: now, value: c.increment, text: null }))));
      }
      const addedText = countedKeys.length ? `Added ${describeCounts(fillable.counters, counts, ' to ').join(', ')}` : '';
      const heldKeys = Object.keys(held);
      if (!keys.length) {
        if (countedKeys.length) {
          setCounted(added.length ? added : null);
          if (heldKeys.length) {
            setBeforeFill(edits);
            setEdits({ ...edits, ...held });
            setFilled(Object.fromEntries(heldKeys.map((k) => [k, true as const])));
          } else setBeforeFill(null);
          setStatus(addedText);
          return;
        }
        showVoiceFailure(problem ? `Couldn’t fill. ${problemText}` : `Didn’t catch any ${fillable.fields.length ? 'fields' : 'counters’ names'} in “${said}”`);
        return;
      }
      setCounted(added.length ? added : null);
      setBeforeFill(edits);
      setEdits({ ...edits, ...held, ...result.values });
      setFilled(Object.fromEntries([...heldKeys, ...keys].map((k) => [k, true as const])));
      const more = result.problems.length > 1 ? ` (+${result.problems.length - 1} more)` : '';
      setStatus(`${addedText ? `${addedText}. ` : ''}Filled ${keys.length} ${keys.length === 1 ? 'field' : 'fields'}. Check, then Save${problem ? `. ${problemText}${more}` : ''}`);
    },
    [fillable, edits, showVoiceFailure, store, state],
  );

  const voice = useVoiceFill({ speech, lang: speechLang, filler, form: fillable, onFilled, onError: showVoiceFailure });

  const timeChanged = editedAt !== undefined && header === undefined && !('at' in entryTime && entryTime.at === editedAt);
  const dirty = Object.keys(edits).length + (timeChanged ? 1 : 0) + groups.reduce((n, g) => n + groupChanges(base[groupKey(g)] ?? [], groupEdits[groupKey(g)]), 0);

  // Groups that record on this Save: all of them when editing, else those changed or with a field that records every Save.
  const recordedGroups = useCallback(
    () => groups.filter((g) => editing || groupKey(g) in groupEdits || groupFields(g).some((f) => recordsEverySave(f.options))),
    [groups, editing, groupEdits],
  );

  const save = useCallback(async () => {
    const problems = panels.flatMap((p) => {
      const problem = inputProblem(p, state.value(p.options.metric));
      return problem ? [`${p.title || p.options.metric}: ${problem.toLowerCase()}`] : [];
    });
    for (const g of recordedGroups()) problems.push(...groupProblems(g, itemsOf(g).map((i) => i.values)));
    if (problems.length) {
      setChecked(true);
      setStatus(problems.length === 1 ? `Can’t save. ${problems[0]}` : `Can’t save: ${problems.length} fields need fixing`);
      return;
    }
    const ts = header !== undefined ? (editedAt ?? timestamp?.() ?? Date.now()) : entryTimestamp(entryTime);
    const saveId = editing?.find((e) => e.save)?.save ?? newSaveId();
    const entries = [
      ...panels
        .filter((p) => editing || p.options.metric in edits || recordsEverySave(p.options))
        .flatMap((p) => toEntries(p, state.value(p.options.metric), ts, { save: saveId })),
      ...recordedGroups().flatMap((g) => groupToEntries(g, itemsOf(g).map((i) => i.values), ts, saveId)),
    ];
    if (!entries.length) return;
    const extra = beforeSave ? await beforeSave(ts) : [];
    if (!extra) return;
    const added = editing ? await replace(store, editing.map((e) => e.id), [...entries, ...extra]) : await store.add([...entries, ...extra]);
    endReason.current = 'saved';
    // Saved from the last field, the keyboard would stay up over the cleared form.
    Keyboard.dismiss();
    setEdits({});
    setGroupEdits({});
    setChecked(false);
    clearFill();
    setEntryTime(editing ? { at: ts } : NOW);
    const savedText = `Saved ${added.length} ${added.length === 1 ? 'value' : 'values'}`;
    setStatus(saveLabel ? `${saveLabel}: ${savedText.charAt(0).toLowerCase()}${savedText.slice(1)}` : savedText);
    onSaved?.(added.length, added);
  }, [panels, edits, state, entryTime, store, onSaved, header, timestamp, beforeSave, editing, editedAt, recordedGroups, itemsOf, saveLabel]);

  const keyboardShown = useKeyboardShown();
  const fieldOrder = useFormFieldOrder();
  // Only while typing in one of the form's own fields: a keyboard up for a field beside the form (a share
  // offer's name for the copy, say) isn't the form's to close or step through.
  const typing = keyboardShown && fieldOrder.current && !voice.listening;
  // While typing in any field but the last, the footer's main button goes on to the next field in place of Save.
  const showNext = typing && fieldOrder.current && !fieldOrder.atLast;
  useEffect(() => {
    if (keyboardShown) setStatus((s) => (s !== null && s === voiceFailure.current ? null : s));
  }, [keyboardShown]);

  return (
    <InputFormContext.Provider value={state}>
      <FormFieldsContext.Provider value={fieldOrder}>
        <DashboardProvider dashboard={dashboard}>
          <DashboardView
            flow
            header={header !== undefined ? header : <EntryTimePicker value={entryTime} onChange={setEntryTime} />}
            footer={
              <View style={[styles.footer, { backgroundColor: theme.surface, borderTopColor: theme.border }]}>
                {/* Number pads have no return key, and on a small phone the keyboard covers the tab bar: while it's up, the
                    footer's first button closes it. Voice fill comes back once it's down. */}
                {typing ? (
                  <Pressable onPress={() => Keyboard.dismiss()} style={styles.secondary} accessibilityRole="button" accessibilityLabel="Done, close the keyboard" hitSlop={6}>
                    <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={{ color: theme.accent, fontWeight: '600' }}>Done</Text>
                  </Pressable>
                ) : (
                  voice.available && <MicButton dictation={voice} label="Fill the form by voice" size={36} />
                )}
                <Text
                  style={[
                    styles.status,
                    // Room for "1 unsaved change" at this text size; with less, it goes on a line of its own rather than "1 unsa…".
                    { flexBasis: STATUS_MIN_W * Math.min(fontScale, CONTROL_TEXT_MAX) },
                    { color: status?.startsWith('Can’t') || status?.startsWith('Couldn’t') ? theme.danger : theme.textSecondary },
                  ]}
                  maxFontSizeMultiplier={CONTROL_TEXT_MAX}
                  numberOfLines={2}
                  accessibilityLiveRegion="polite"
                >
                  {voice.listening
                    ? voice.heard
                      ? [...describeCounts(fillable.counters, voice.counting, ' +'), `“${voice.heard}”`].join(' · ')
                      : fillable.fields.length
                        ? `Listening… say each field’s name and its value${fillable.counters.length ? ', or a counter’s name to count it' : ''}, then tap to stop`
                        : 'Listening… say a counter’s name each time to count it, then tap to stop'
                    : voice.filling
                      ? 'Filling…'
                      : (status ?? (dirty ? `${dirty} unsaved ${dirty === 1 ? 'change' : 'changes'}` : 'Nothing to save'))}
                </Text>
                {(beforeFill || counted) && (
                  <Pressable
                    onPress={() => {
                      if (beforeFill) setEdits(beforeFill);
                      const undo = counted ?? [];
                      clearFill();
                      setStatus(null);
                      void Promise.all(undo.map((e) => store.remove(e.id)));
                    }}
                    style={styles.secondary}
                    accessibilityRole="button"
                  >
                    <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={{ color: theme.textSecondary, fontWeight: '500' }}>Undo</Text>
                  </Pressable>
                )}
                {dirty > 0 && !beforeFill && !counted && !typing && (
                  <Pressable
                    onPress={() => {
                      endReason.current = 'discarded';
                      setEdits({});
                      setGroupEdits({});
                      setChecked(false);
                      clearFill();
                      setStatus(null);
                      // An edited Save's time goes back to its own; a new one's stays where it was put.
                      if (editing) setEntryTime(startTime);
                    }}
                    style={styles.secondary}
                    accessibilityRole="button"
                  >
                    <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={{ color: theme.textSecondary, fontWeight: '500' }}>Discard</Text>
                  </Pressable>
                )}
                {showNext ? (
                  <Pressable
                    onPress={fieldOrder.next}
                    accessibilityRole="button"
                    accessibilityLabel="Next field"
                    style={({ pressed }) => [styles.save, { backgroundColor: theme.accent, opacity: pressed ? 0.8 : 1 }]}
                  >
                    <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={styles.saveText}>Next</Text>
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={save}
                    disabled={!dirty}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.save, { backgroundColor: theme.accent, opacity: !dirty ? 0.4 : pressed ? 0.8 : 1 }]}
                  >
                    <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={styles.saveText} numberOfLines={1}>
                      {saveLabel ?? 'Save'}
                    </Text>
                  </Pressable>
                )}
              </View>
            }
          />
        </DashboardProvider>
      </FormFieldsContext.Provider>
    </InputFormContext.Provider>
  );
}

/** Edited fields, plus items added and removed, compared with what the group started from. */
function groupChanges(base: HeldItem[], items: HeldItem[] | undefined): number {
  if (!items) return 0;
  const baseKeys = new Set(base.map((i) => i.key));
  const keys = new Set(items.map((i) => i.key));
  const edited = items.reduce((n, i) => n + (baseKeys.has(i.key) ? i.edited.length : 0), 0);
  const added = items.filter((i) => !baseKeys.has(i.key)).length;
  const removed = base.filter((i) => !keys.has(i.key)).length;
  const moved = edited + added + removed === 0 && items.some((i, n) => base[n]?.key !== i.key) ? 1 : 0;
  return edited + added + removed + moved;
}

/** What an input-group panel gets from the form: its items and the changes it can make to them. */
function groupState(
  group: InputGroupPanel,
  items: HeldItem[],
  last: GroupItem[] | undefined,
  edited: boolean,
  showProblems: boolean,
  update: (change: (items: HeldItem[]) => HeldItem[]) => void,
): FormGroup {
  const fields = groupFields(group);
  const { max } = group.options;
  const fresh = (position: number): HeldItem => ({ key: `n${nextItemKey++}`, values: freshItem(group, position, last), edited: [] });
  const filled = items.filter((i) => !isEmptyItem(group, i.values)).length;
  const { min } = group.options;
  return {
    items: items.map((i) => ({ key: i.key, values: i.values, edited: i.edited })),
    canAdd: typeof max !== 'number' || items.length < max,
    edited,
    problem: showProblems && typeof min === 'number' && filled < min ? `At least ${min}` : undefined,
    add: () => update((all) => (typeof max === 'number' && all.length >= max ? all : [...all, fresh(all.length)])),
    duplicate: (index) =>
      update((all) =>
        typeof max === 'number' && all.length >= max
          ? all
          : [...all.slice(0, index + 1), { key: `n${nextItemKey++}`, values: { ...all[index].values }, edited: Object.keys(all[index].values) }, ...all.slice(index + 1)],
      ),
    remove: (index) => update((all) => all.filter((_, i) => i !== index)),
    move: (index, by) =>
      update((all) => {
        const to = index + by;
        if (to < 0 || to >= all.length) return all;
        const next = [...all];
        [next[index], next[to]] = [next[to], next[index]];
        return next;
      }),
    setValue: (index, metric, v) =>
      update((all) =>
        all.map((item, i) => (i === index ? { ...item, values: { ...item.values, [metric]: v }, edited: item.edited.includes(metric) ? item.edited : [...item.edited, metric] } : item)),
      ),
    fieldProblem: (index, metric) => {
      const item = items[index];
      const field = fields.find((f) => f.options.metric === metric);
      if (!item || !field || isEmptyItem(group, item.values)) return undefined;
      return showProblems || item.edited.includes(metric) ? inputProblem(field, item.values[metric] ?? null) : undefined;
    },
  };
}

async function replace(store: EntryStore, ids: string[], entries: NewEntry[]): Promise<Entry[]> {
  if (store.replace) return store.replace(ids, entries);
  for (const id of ids) await store.remove(id);
  return store.add(entries);
}

/** Width the save bar's status needs at the normal text size ("1 unsaved / change" on two lines), scaled with the text. */
const STATUS_MIN_W = 64;
const styles = StyleSheet.create({
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  // Doesn't shrink below its basis: the bar wraps instead.
  status: { flexGrow: 1, flexShrink: 0, fontSize: 13 },
  secondary: { paddingHorizontal: 8, paddingVertical: 10 },
  save: { paddingHorizontal: 22, paddingVertical: 10, borderRadius: 8 },
  saveText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});

/** Whether the on-screen keyboard is up. iOS says so as it starts to move; Android only once it has. */
function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const [show, hide] = Platform.OS === 'ios' ? (['keyboardWillShow', 'keyboardWillHide'] as const) : (['keyboardDidShow', 'keyboardDidHide'] as const);
    const subs = [Keyboard.addListener(show, () => setShown(true)), Keyboard.addListener(hide, () => setShown(false))];
    return () => subs.forEach((sub) => sub.remove());
  }, []);
  return shown;
}
