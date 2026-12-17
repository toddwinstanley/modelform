import { useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View, type TextInputInstance, type ViewInstance } from 'react-native';
import { dayValue, entriesSavedWith, formatClock, formatDate, parseClockDigits, textSuggestions, type Entry, type InputPanel, type InputValue } from '../../core/inputs';
import { unitFor } from '../../core/format';
import { CONTROL_TEXT_MAX } from '../textScale';
import { startOf } from '../../core/time';
import { Chip } from '../Toolbar';
import { Calendar } from '../TimeRangeSheet';
import { useDashTheme } from '../theme';
import { useLayout } from '../panels/common';
import { DictationHint, MicButton, useDictation } from './Dictation';
import { useInputForm } from './formContext';
import { useFormField } from './formFields';

interface InputProps {
  panel: InputPanel;
  value: InputValue;
  onChange(v: InputValue): void;
}

export function InputPanelBody({ panel }: { panel: InputPanel }) {
  const form = useInputForm();
  const metric = panel.options.metric;
  const props: InputProps = { panel, value: form.value(metric), onChange: (v) => form.setValue(metric, v) };
  switch (panel.type) {
    case 'input-number':
      return panel.options.display === 'score' ? <ScoreInput {...props} /> : <NumberInput {...props} />;
    case 'input-slider':
      return <SliderInput {...props} />;
    case 'input-select':
      return <SelectInput {...props} />;
    case 'input-toggle':
      return panel.options.display === 'checkbox' ? <CheckboxInput {...props} /> : <ToggleInput {...props} />;
    case 'input-rating':
      return <RatingInput {...props} />;
    case 'input-text':
      return panel.options.suggest ? <SuggestTextInput {...props} /> : <FreeTextInput {...props} />;
    case 'input-counter':
      return panel.options.per === 'save' ? <SaveCounterInput {...props} /> : <CounterInput panel={panel} />;
    case 'input-duration':
      return <DurationInput {...props} />;
    case 'input-date':
      return <DateInput {...props} />;
    default:
      return null;
  }
}

const COMPACT_NUMBER_WIDTH = 260;

const decimalsOf = (step: number) => (String(step).split('.')[1] ?? '').length;

/**
 * What a number field keeps of typed or pasted text: digits, one decimal point or comma, and a
 * leading minus when it can be negative. Some keyboards (iOS numbers-and-punctuation, Android's
 * number pad with its comma and point keys) offer more, which would otherwise show while the field
 * kept something else. A whole-number field keeps the point but no digits after it: "8,5" typed
 * shows "8," (and leaving shows 8) rather than a 5 that would be rounded away, or, with the point
 * dropped as it's typed, joined on to make 85.
 */
export function numberText(text: string, signed: boolean, decimals = true): string {
  const minus = signed && text.trimStart().startsWith('-') ? '-' : '';
  const kept = text.replace(/[^0-9.,]/g, '');
  const point = kept.search(/[.,]/);
  if (point < 0) return minus + kept;
  return minus + kept.slice(0, point + 1) + (decimals ? kept.slice(point + 1).replace(/[.,]/g, '') : '');
}

function NumberInput({ panel, value, onChange }: InputProps) {
  const theme = useDashTheme();
  const { step = 1, min, max, unit, placeholder } = panel.options;
  const [text, setText] = useState(value == null ? '' : String(value));
  // Half-width cards on a phone (~155pt) leave no room for the value at full size.
  const [size, onLayout] = useLayout();
  const compact = size.width > 0 && size.width < COMPACT_NUMBER_WIDTH;
  // Sync from outside changes (stepper, defaults, reset) without clobbering partial input like "72."
  const [syncedValue, setSyncedValue] = useState(value);
  if (value !== syncedValue) {
    setSyncedValue(value);
    setText((t) => (value == null ? '' : Number(t.replace(',', '.')) === value && t.trim() ? t : String(value)));
  }

  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  const integer = Number.isInteger(step);
  const signed = min == null || min < 0;
  // decimal-pad has no minus key, so signed fields (e.g. camber) need a keyboard that does.
  const keyboardType = signed
    ? Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'numeric'
    : integer ? 'number-pad' : 'decimal-pad';
  const bump = (dir: number) => {
    const base = typeof value === 'number' ? value : Number(text) || 0;
    onChange(Number(clamp(base + dir * step).toFixed(decimalsOf(step))));
  };
  const dictation = useDictation(panel, value, onChange);
  const view = useRef<ViewInstance>(null);
  const input = useRef<TextInputInstance>(null);
  const field = useFormField(view, input, keyboardType);

  return (
    <View ref={view} style={styles.dictated}>
      <View style={[styles.numberRow, compact && styles.numberRowCompact]} onLayout={onLayout}>
        <StepButton label="−" onPress={() => bump(-1)} compact={compact} />
        <View style={[styles.numberField, compact && styles.numberFieldCompact, { borderColor: theme.border }]}>
          <TextInput
            ref={input}
            {...field}
            maxFontSizeMultiplier={CONTROL_TEXT_MAX}
            value={text}
            // Leaving the field shows what's kept: "-" or "." on their own, or a value clamped to min and max.
            onBlur={() => {
              field.onBlur();
              setText(value == null ? '' : String(value));
            }}
            onChangeText={(typed) => {
              const t = numberText(typed, signed, !integer);
              setText(t);
              const n = Number(t.replace(',', '.'));
              if (t.trim() && !Number.isNaN(n)) onChange(clamp(integer ? Math.round(n) : n));
              else if (!t.trim()) onChange(null);
            }}
            keyboardType={keyboardType}
            placeholder={placeholder ?? '—'}
            placeholderTextColor={theme.textMuted}
            style={[styles.numberText, compact && styles.numberTextCompact, { color: theme.text }]}
            accessibilityLabel={unit ? `${panel.title} (${unit})` : panel.title}
            selectTextOnFocus
          />
          {/* Too narrow for the unit and the value; put the unit in the panel title instead. */}
          {unit && !compact ? <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={[styles.unit, { color: theme.textMuted }]}>{unit}</Text> : null}
          <MicButton dictation={dictation} title={panel.title} size={compact ? 24 : 28} />
        </View>
        <StepButton label="+" onPress={() => bump(1)} compact={compact} />
      </View>
      <DictationHint dictation={dictation} />
    </View>
  );
}

/** MM:SS.hh typed as digits only, so the number pad works on every platform. */
function DurationInput({ panel, value, onChange }: InputProps) {
  const theme = useDashTheme();
  const toDigits = (v: InputValue) => (typeof v === 'number' ? formatClock(v).replace(/\D/g, '').replace(/^0+/, '') : '');
  const [digits, setDigits] = useState(toDigits(value));
  // Sync from outside changes (defaults, reset) without clobbering what's being typed.
  const [syncedValue, setSyncedValue] = useState(value);
  if (value !== syncedValue) {
    setSyncedValue(value);
    setDigits((d) => (value == null ? (parseClockDigits(d) == null ? d : '') : parseClockDigits(d) === value ? d : toDigits(value)));
  }

  const masked = digits ? maskClock(digits) : '';
  const invalid = !!digits && parseClockDigits(digits) == null;
  const dictation = useDictation(panel, value, onChange);
  const view = useRef<ViewInstance>(null);
  const input = useRef<TextInputInstance>(null);
  const field = useFormField(view, input, 'number-pad');

  return (
    <View ref={view} style={styles.dictated}>
      <View style={[styles.numberField, { borderColor: invalid ? theme.danger : theme.border }]}>
        <TextInput
          ref={input}
          {...field}
          maxFontSizeMultiplier={CONTROL_TEXT_MAX}
          value={masked}
          onChangeText={(t) => {
            const d = t.replace(/\D/g, '').replace(/^0+/, '').slice(0, 6);
            setDigits(d);
            onChange(parseClockDigits(d));
          }}
          keyboardType="number-pad"
          placeholder={panel.options.placeholder ?? '00:00.00'}
          placeholderTextColor={theme.textMuted}
          style={[styles.numberText, { color: invalid ? theme.danger : theme.text }]}
          accessibilityLabel={panel.title}
          accessibilityHint="Type the digits only, for example 13245 for 1 minute 32.45 seconds"
          // Digits fill from the right, so keep the caret at the end; otherwise reformatting
          // can leave the text selected and the next backspace clears everything.
          selection={{ start: masked.length, end: masked.length }}
        />
        <MicButton dictation={dictation} title={panel.title} size={28} />
      </View>
      <DictationHint dictation={dictation} />
    </View>
  );
}

const DAY_MS = 86_400_000;

/**
 * A day: the field opens a calendar, and Today and Yesterday set the common ones in one tap.
 * Records noon of the day picked (see dateValue).
 */
function DateInput({ panel, value, onChange }: InputProps) {
  const theme = useDashTheme();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const day = typeof value === 'number' ? value : null;
  const [month, setMonth] = useState(() => new Date(day ?? now));
  const today = dayValue(now);
  const yesterday = dayValue(today - DAY_MS);
  const view = useRef<ViewInstance>(null);
  useFormField(view);
  // A half-width card on a phone has room for the day alone; a bit wider, for Today beside it.
  const [size, onLayout] = useLayout();
  const chips = size.width === 0 || size.width >= 340 ? 2 : size.width >= 250 ? 1 : 0;
  const show = () => {
    const t = Date.now();
    setNow(t);
    setMonth(new Date(day ?? t));
    setOpen(true);
  };
  const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

  return (
    <View ref={view} style={styles.dateRow} onLayout={onLayout}>
      <Pressable
        onPress={show}
        accessibilityRole="button"
        accessibilityLabel={panel.title}
        accessibilityValue={{ text: day == null ? 'Not set' : formatDate(day) }}
        accessibilityHint="Opens a calendar"
        style={({ pressed }) => [styles.dateField, { borderColor: theme.border, backgroundColor: pressed ? theme.grid : undefined }]}
      >
        <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} numberOfLines={1} style={[styles.dateText, { color: day == null ? theme.textMuted : theme.text }]}>
          {day == null ? 'Pick a day' : formatDate(day)}
        </Text>
      </Pressable>
      {chips >= 1 && <Chip label="Today" selected={day === today} onPress={() => onChange(day === today ? null : today)} />}
      {chips >= 2 && <Chip label="Yesterday" selected={day === yesterday} onPress={() => onChange(day === yesterday ? null : yesterday)} />}
      <Modal visible={open} transparent animationType="fade" supportedOrientations={['portrait', 'landscape']} onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.dateBackdrop} onPress={() => setOpen(false)} accessibilityLabel="Close calendar">
          {/* Taps inside the card stay there rather than closing it. */}
          <Pressable style={[styles.dateSheet, { backgroundColor: theme.background, borderColor: theme.border }]} onPress={() => {}} accessible={false}>
            <Text style={[styles.dateSheetTitle, { color: theme.text }]}>{panel.title || 'Date'}</Text>
            <Calendar
              month={month}
              onMonth={setMonth}
              from={day}
              to={day}
              today={midnight(now)}
              onPick={(d) => {
                onChange(dayValue(d));
                setOpen(false);
              }}
            />
            <View style={styles.dateActions}>
              {day != null && !panel.options.required ? (
                <Pressable onPress={() => { onChange(null); setOpen(false); }} accessibilityRole="button" hitSlop={8}>
                  <Text style={[styles.dateAction, { color: theme.danger }]}>Clear</Text>
                </Pressable>
              ) : <View />}
              <Pressable onPress={() => setOpen(false)} accessibilityRole="button" hitSlop={8}>
                <Text style={[styles.dateAction, { color: theme.accent }]}>Done</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

/** "13245" → "01:32.45"; always shows the full mask so the field doesn't jump around. */
function maskClock(digits: string): string {
  const p = digits.slice(-6).padStart(6, '0');
  return `${p.slice(0, 2)}:${p.slice(2, 4)}.${p.slice(4, 6)}`;
}

function StepButton({ label, onPress, compact }: { label: string; onPress(): void; compact?: boolean }) {
  const theme = useDashTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label === '+' ? 'Increase' : 'Decrease'}
      style={({ pressed }) => [styles.stepBtn, compact && styles.stepBtnCompact, { borderColor: theme.border, backgroundColor: pressed ? theme.grid : theme.surface }]}
    >
      <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={[styles.stepText, { color: theme.text }]}>{label}</Text>
    </Pressable>
  );
}

function SliderInput({ panel, value, onChange }: InputProps) {
  const theme = useDashTheme();
  const [size, onLayout] = useLayout();
  const { min = 0, max = 10, step = 1, unit, labels } = panel.options;
  const v = typeof value === 'number' ? value : null;
  const toFrac = (x: number) => (x - min) / (max - min || 1);
  const frac = v == null ? 0 : toFrac(v);
  // Ranges that straddle zero (e.g. understeer ← 0 → oversteer) fill outward from zero.
  const origin = min < 0 && max > 0 ? toFrac(0) : 0;
  const fillStart = Math.min(origin, frac);
  // With labels, a value sitting exactly on one reads as that label.
  const labelAt = (x: number) => {
    if (!labels?.length) return undefined;
    const i = labels.length === 1 ? 0 : toFrac(x) * (labels.length - 1);
    return Number.isInteger(Math.round(i * 1e6) / 1e6) ? labels[Math.round(i)] : undefined;
  };
  const display = v == null ? 'Drag to set' : labelAt(v) ?? `${v}${unit ? ` ${unit}` : ''}`;

  // A drag sends dozens of moves a second, but the value only changes at each step. Passing on only the changes keeps
  // the form from re-rendering on every move, which on a phone queued up enough work to freeze it for seconds.
  const sent = useRef<number | null>(v);
  // Follow the value when it changes from outside the drag (voice fill, Discard, a saved entry).
  useEffect(() => {
    sent.current = v;
  }, [v]);
  const set = (x: number) => {
    if (!size.width) return;
    const raw = min + Math.min(1, Math.max(0, x / size.width)) * (max - min);
    const next = Number((Math.round((raw - min) / step) * step + min).toFixed(decimalsOf(step)));
    if (next === sent.current) return;
    sent.current = next;
    onChange(next);
  };

  const view = useRef<ViewInstance>(null);
  useFormField(view);

  return (
    <View ref={view} style={[styles.sliderWrap, Platform.OS === 'android' && styles.sliderAndroid]}>
      <View style={styles.sliderLabels}>
        {!labels?.length && <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={[styles.minmax, { color: theme.textMuted }]}>{min}</Text>}
        <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={[styles.sliderValue, { color: theme.text }, !!labels?.length && styles.sliderValueCentered]}>{display}</Text>
        {!labels?.length && <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={[styles.minmax, { color: theme.textMuted }]}>{max}</Text>}
      </View>
      <View
        onLayout={onLayout}
        style={styles.sliderHit}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        // Returning true keeps the gesture from the form's scroll view too. Otherwise it could start scrolling under
        // the drag and then take the next tap as "stop scrolling", so that tap did nothing.
        onResponderGrant={(e) => {
          set(e.nativeEvent.locationX);
          return true;
        }}
        onResponderMove={(e) => set(e.nativeEvent.locationX)}
        accessibilityRole="adjustable"
        accessibilityLabel={panel.title}
        accessibilityValue={{ min, max, now: v ?? undefined, text: v == null ? undefined : display }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) =>
          onChange(Math.min(max, Math.max(min, (v ?? min) + (e.nativeEvent.actionName === 'increment' ? step : -step))))
        }
      >
        <View pointerEvents="none" style={[styles.track, { backgroundColor: theme.grid }]}>
          <View
            style={[
              styles.trackFill,
              { left: `${fillStart * 100}%`, width: `${v == null ? 0 : Math.abs(frac - origin) * 100}%`, backgroundColor: theme.accent },
            ]}
          />
        </View>
        {v != null && (
          <View
            pointerEvents="none"
            style={[styles.thumb, { left: frac * size.width - 11, backgroundColor: theme.accent, borderColor: theme.surface }]}
          />
        )}
      </View>
      {!!labels?.length && (
        <View style={styles.tickRow}>
          {labels.map((l, i) => {
            const last = labels.length - 1;
            const edge = i === 0 ? styles.tickStart : i === last ? styles.tickEnd : { left: `${(i / last) * 100}%` as const };
            return (
              <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} key={i} style={[styles.minmax, styles.tick, edge, { color: theme.textMuted }]} numberOfLines={1}>
                {l}
              </Text>
            );
          })}
        </View>
      )}
    </View>
  );
}

function SelectInput({ panel, value, onChange }: InputProps) {
  const theme = useDashTheme();
  const form = useInputForm();
  const { choicesFrom, multi, placeholder } = panel.options;
  const choices = (choicesFrom ? form.choices[choicesFrom] : panel.options.choices) ?? [];
  const selected = Array.isArray(value) ? value : value == null ? [] : [value as string | number];
  const dictation = useDictation(panel, value, onChange, choices);
  const view = useRef<ViewInstance>(null);
  useFormField(view);
  if (!choices.length && placeholder) return <Text style={{ color: theme.textMuted }}>{placeholder}</Text>;
  return (
    <View ref={view} style={styles.selectWrap}>
      <View style={styles.wrap}>
        {choices.map((c) => {
          const on = selected.includes(c.value);
          return (
            <Chip
              key={String(c.value)}
              label={c.label}
              selected={on}
              onPress={() => {
                if (!multi) return onChange(on ? null : c.value);
                const next = on ? selected.filter((s) => s !== c.value) : [...selected, c.value];
                onChange(next.length ? next : null);
              }}
            />
          );
        })}
        {choices.length > 0 && <MicButton dictation={dictation} title={panel.title} />}
      </View>
      <DictationHint dictation={dictation} />
    </View>
  );
}

function ToggleInput({ panel, value, onChange }: InputProps) {
  const theme = useDashTheme();
  const view = useRef<ViewInstance>(null);
  useFormField(view);
  return (
    <View ref={view} style={styles.toggleRow}>
      <Text style={{ color: theme.textSecondary, flex: 1 }}>{value == null ? 'Not set' : value ? 'Yes' : 'No'}</Text>
      <Switch value={!!value} onValueChange={(v) => onChange(v)} trackColor={{ true: theme.accent }} accessibilityLabel={panel.title} />
    </View>
  );
}

/** input-toggle with display "checkbox": the title beside a box, the whole row tappable. Unset reads as unticked. */
function CheckboxInput({ panel, value, onChange }: InputProps) {
  const theme = useDashTheme();
  const view = useRef<ViewInstance>(null);
  useFormField(view);
  const on = !!value;
  return (
    <Pressable
      ref={view}
      onPress={() => onChange(!on)}
      accessibilityRole="checkbox"
      aria-checked={on}
      accessibilityLabel={panel.title}
      style={({ pressed }) => [styles.checkRow, pressed && { opacity: 0.6 }]}
    >
      <View style={[styles.checkBox, { borderColor: on ? theme.accent : theme.textMuted, backgroundColor: on ? theme.accent : 'transparent' }]}>
        {on && <Text style={styles.checkMark}>✓</Text>}
      </View>
      {!!panel.title && (
        <Text
          style={[styles.checkLabel, { color: on ? theme.textMuted : theme.text }]}
          numberOfLines={2}
          maxFontSizeMultiplier={CONTROL_TEXT_MAX}
        >
          {panel.title}
        </Text>
      )}
    </Pressable>
  );
}

/** More dots than this don't fit a phone's width; a config asking for more gets the first ones. */
const MAX_RATING_LEVELS = 10;

function RatingInput({ panel, value, onChange }: InputProps) {
  const theme = useDashTheme();
  const min = Math.round(panel.options.min ?? 1);
  const max = Math.round(panel.options.max ?? 5);
  const levels = Array.from({ length: Math.min(Math.max(0, max - min + 1), MAX_RATING_LEVELS) }, (_, i) => min + i);
  const view = useRef<ViewInstance>(null);
  useFormField(view);
  return (
    <View ref={view} style={styles.rating}>
      {levels.map((n) => {
        const on = typeof value === 'number' && n <= value;
        return (
          <Pressable
            key={n}
            onPress={() => onChange(value === n ? null : n)}
            accessibilityRole="button"
            accessibilityLabel={`${n} of ${max}`}
            accessibilityState={{ selected: value === n }}
            style={[styles.ratingDot, { borderColor: on ? theme.accent : theme.border, backgroundColor: on ? theme.accent : theme.surface }]}
          >
            <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={{ color: on ? '#fff' : theme.textSecondary, fontWeight: '600' }}>{n}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function FreeTextInput({ panel, value, onChange }: InputProps) {
  const theme = useDashTheme();
  const dictation = useDictation(panel, value, onChange);
  const view = useRef<ViewInstance>(null);
  const input = useRef<TextInputInstance>(null);
  const field = useFormField(view, input);
  return (
    <View ref={view} style={styles.dictated}>
      <View style={styles.fill}>
        <TextInput
          ref={input}
          onFocus={field.onFocus}
          onBlur={field.onBlur}
          value={typeof value === 'string' ? value : ''}
          onChangeText={(t) => onChange(t || null)}
          placeholder={panel.options.placeholder ?? 'Type here'}
          placeholderTextColor={theme.textMuted}
          multiline
          accessibilityLabel={panel.title}
          style={[styles.textArea, dictation.available && styles.textAreaWithMic, { color: theme.text, borderColor: theme.border }]}
        />
        {dictation.available && (
          <View style={styles.textAreaMic}>
            <MicButton dictation={dictation} title={panel.title} size={28} />
          </View>
        )}
      </View>
      <DictationHint dictation={dictation} />
    </View>
  );
}

/**
 * One line of text with earlier values offered as chips underneath: the most recent
 * ones to start with, then those matching what's typed. Tapping one fills the field.
 */
function SuggestTextInput({ panel, value, onChange }: InputProps) {
  const theme = useDashTheme();
  const form = useInputForm();
  const { metric, suggestWith, placeholder } = panel.options;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [typed, setTyped] = useState(false);
  const text = typeof value === 'string' ? value : '';

  const { store } = form;
  useEffect(() => {
    let run = 0;
    const load = () => {
      const mine = ++run;
      store.list({ metrics: suggestWith ? [metric, suggestWith] : [metric] }).then((rows) => mine === run && setEntries(rows));
    };
    load();
    const unsubscribe = store.subscribe(load);
    return () => {
      run = -1;
      unsubscribe();
    };
  }, [store, metric, suggestWith]);

  const withText = suggestWith ? form.value(suggestWith) : null;
  const own = entries.filter((e) => e.metric === metric);
  const scoped = suggestWith && typeof withText === 'string' && withText.trim() ? entriesSavedWith(entries, metric, suggestWith, withText) : [];
  // Until something's typed, offer the other recent values rather than filtering by the default.
  const query = typed ? text : '';
  const fromScoped = textSuggestions(scoped, query);
  const suggestions = (fromScoped.length ? fromScoped : textSuggestions(own, query)).filter((s) => s.toLowerCase() !== text.trim().toLowerCase());
  const dictation = useDictation(panel, value, (v) => {
    setTyped(false);
    onChange(v);
  });

  const view = useRef<ViewInstance>(null);
  const input = useRef<TextInputInstance>(null);
  const field = useFormField(view, input);

  return (
    <View ref={view} style={styles.suggest}>
      <View style={styles.lineRow}>
        <TextInput
          ref={input}
          {...field}
          value={text}
          onChangeText={(t) => {
            setTyped(!!t);
            onChange(t || null);
          }}
          placeholder={placeholder ?? 'Type here'}
          placeholderTextColor={theme.textMuted}
          style={[styles.textLine, { color: theme.text, borderColor: theme.border }]}
          accessibilityLabel={panel.title}
          autoCorrect={false}
          autoCapitalize="words"
          selectTextOnFocus
        />
        <MicButton dictation={dictation} title={panel.title} />
      </View>
      <DictationHint dictation={dictation} />
      <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.wrap}>
        {suggestions.map((s) => (
          <Chip
            key={s}
            label={s}
            onPress={() => {
              setTyped(false);
              onChange(s);
            }}
          />
        ))}
      </ScrollView>
    </View>
  );
}

/** Records immediately on each tap and shows today's total. */
/** A score: the value large, a − button, and a + button per increment. Held in the form until Save. */
function ScoreInput({ panel, value, onChange }: InputProps) {
  const theme = useDashTheme();
  const { step = 1, min, max, unit } = panel.options;
  const increments = panel.options.increments?.filter((n) => typeof n === 'number' && n > 0).slice(0, 4) ?? [];
  const ups = increments.length ? increments : [step];
  const current = typeof value === 'number' ? value : null;
  const shown = current ?? (min ?? 0);
  const places = Math.max(decimalsOf(step), ...ups.map(decimalsOf));
  const by = (n: number) => {
    let next = Number((shown + n).toFixed(places));
    if (typeof min === 'number') next = Math.max(min, next);
    if (typeof max === 'number') next = Math.min(max, next);
    if (next !== current) onChange(next);
  };
  const view = useRef<ViewInstance>(null);
  useFormField(view);
  return (
    <View
      ref={view}
      style={styles.score}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={panel.title}
      accessibilityValue={{ text: `${shown}${unit ? ` ${unitFor(shown, unit)}` : ''}` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => by(e.nativeEvent.actionName === 'increment' ? ups[0] : -step)}
    >
      <Pressable
        onPress={() => by(-step)}
        disabled={typeof min === 'number' && shown <= min}
        accessibilityRole="button"
        accessibilityLabel={`Take away ${step}`}
        hitSlop={4}
        style={({ pressed }) => [styles.scoreMinus, { borderColor: theme.border, backgroundColor: pressed ? theme.grid : theme.surface }]}
      >
        <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={[styles.scoreMinusText, { color: theme.text }]}>−</Text>
      </Pressable>
      <Text
        maxFontSizeMultiplier={CONTROL_TEXT_MAX}
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[styles.scoreValue, { color: current == null ? theme.textMuted : theme.text }]}
      >
        {shown}
      </Text>
      {ups.map((n) => (
        <Pressable
          key={n}
          onPress={() => by(n)}
          accessibilityRole="button"
          accessibilityLabel={`Add ${n}`}
          hitSlop={4}
          style={({ pressed }) => [styles.scorePlus, { backgroundColor: theme.accent, opacity: pressed ? 0.8 : 1 }]}
        >
          <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={styles.counterBtnText}>+{n}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function CounterInput({ panel }: { panel: InputPanel }) {
  const theme = useDashTheme();
  const { store } = useInputForm();
  const { metric, increment = 1, unit } = panel.options;
  const [today, setToday] = useState(0);

  useEffect(() => {
    const load = () =>
      store
        .list({ metrics: [metric], from: startOf(new Date(), 'd').getTime() })
        .then((rows) => setToday(rows.reduce((a, e) => a + (e.value ?? 0), 0)));
    load();
    return store.subscribe(load);
  }, [store, metric]);

  return (
    <View style={styles.counter}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.counterValue, { color: theme.text }]}>
          {today}
          {unit ? <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={{ fontSize: 14, color: theme.textMuted }}>{` ${unitFor(today, unit)}`}</Text> : null}
        </Text>
        <Text style={{ color: theme.textMuted, fontSize: 12 }} maxFontSizeMultiplier={CONTROL_TEXT_MAX}>
          today
        </Text>
      </View>
      <Pressable
        onPress={() => store.add([{ metric, ts: Date.now(), value: increment, text: null }])}
        accessibilityRole="button"
        accessibilityLabel={`Add ${increment}`}
        style={({ pressed }) => [styles.counterBtn, { backgroundColor: theme.accent, opacity: pressed ? 0.8 : 1 }]}
      >
        <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={styles.counterBtnText}>+{increment}</Text>
      </Pressable>
    </View>
  );
}

/**
 * A `per: "save"` counter: + adds to the count the form holds, − takes a tap back, and Save records
 * the total, after which it starts again from 0.
 */
function SaveCounterInput({ panel, value, onChange }: InputProps) {
  const theme = useDashTheme();
  const { unit } = panel.options;
  const increment = typeof panel.options.increment === 'number' && Number.isFinite(panel.options.increment) && panel.options.increment > 0 ? panel.options.increment : 1;
  const count = typeof value === 'number' ? value : 0;
  const places = decimalsOf(increment);
  const by = (n: number) => onChange(Math.max(0, Number((count + n).toFixed(places))));
  const view = useRef<ViewInstance>(null);
  useFormField(view);
  return (
    <View
      ref={view}
      style={styles.counter}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={panel.title}
      accessibilityValue={{ text: `${count}${unit ? ` ${unitFor(count, unit)}` : ''}` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => by(e.nativeEvent.actionName === 'increment' ? increment : -increment)}
    >
      <View style={{ flex: 1 }}>
        <Text style={[styles.counterValue, { color: theme.text }]}>
          {count}
          {unit ? <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={{ fontSize: 14, color: theme.textMuted }}>{` ${unitFor(count, unit)}`}</Text> : null}
        </Text>
      </View>
      <Pressable
        onPress={() => by(-increment)}
        disabled={count <= 0}
        accessibilityRole="button"
        accessibilityLabel={`Take away ${increment}`}
        hitSlop={4}
        style={({ pressed }) => [styles.counterMinus, { borderColor: theme.border, backgroundColor: pressed ? theme.grid : theme.surface, opacity: count <= 0 ? 0.4 : 1 }]}
      >
        <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={[styles.counterBtnText, { color: theme.text }]}>−</Text>
      </Pressable>
      <Pressable
        onPress={() => by(increment)}
        accessibilityRole="button"
        accessibilityLabel={`Add ${increment}`}
        style={({ pressed }) => [styles.counterBtn, { backgroundColor: theme.accent, opacity: pressed ? 0.8 : 1 }]}
      >
        <Text maxFontSizeMultiplier={CONTROL_TEXT_MAX} style={styles.counterBtnText}>+{increment}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  dictated: { flex: 1, gap: 4 },
  selectWrap: { gap: 4 },
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  textAreaWithMic: { paddingRight: 44 },
  textAreaMic: { position: 'absolute', top: 8, right: 8 },
  numberRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  numberField: { flex: 1, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, height: 44 },
  // Android gives TextInput default padding that eats into narrow fields.
  numberText: { flex: 1, minWidth: 0, width: '100%', paddingHorizontal: 0, paddingVertical: 0, fontSize: 20, fontWeight: '600', fontVariant: ['tabular-nums'], textAlign: 'center' },
  unit: { fontSize: 14 },
  numberRowCompact: { gap: 4 },
  numberFieldCompact: { paddingHorizontal: 4 },
  numberTextCompact: { fontSize: 17 },
  stepBtnCompact: { width: 32 },
  stepBtn: { width: 44, height: 44, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 22, fontWeight: '500' },
  sliderWrap: { flex: 1, justifyContent: 'center', gap: 6 },
  sliderLabels: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  minmax: { fontSize: 11 },
  sliderValue: { fontSize: 16, fontWeight: '600' },
  sliderValueCentered: { flex: 1, textAlign: 'center' },
  tickRow: { height: 14 },
  // Middle labels are centred on their point along the track; the ends hug the edges.
  tick: { position: 'absolute', width: 120, marginLeft: -60, textAlign: 'center' },
  tickStart: { left: 0, marginLeft: 0, textAlign: 'left' },
  tickEnd: { right: 0, marginLeft: 0, textAlign: 'right' },
  sliderHit: { height: 32, justifyContent: 'center' },
  // Android takes a swipe that starts near either screen edge as Back before the app sees it, so a drag from the low
  // end of the track left the form instead. The form's own padding puts the track 24dp in, inside that zone on most
  // phones; this moves it to 40dp. How wide the zone is depends on the phone and its Back sensitivity setting.
  sliderAndroid: { paddingHorizontal: 16 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  trackFill: { position: 'absolute', height: '100%' },
  thumb: { position: 'absolute', width: 22, height: 22, borderRadius: 11, borderWidth: 2, top: 5 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  toggleRow: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  checkRow: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  checkBox: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  checkMark: { color: '#fff', fontSize: 16, fontWeight: '700', lineHeight: 18 },
  checkLabel: { flex: 1, fontSize: 16 },
  rating: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  ratingDot: { flex: 1, maxWidth: 52, aspectRatio: 1, borderRadius: 26, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  suggest: { flex: 1, gap: 8 },
  textLine: { flex: 1, height: 44, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 0, fontSize: 16 },
  textArea: { flex: 1, borderWidth: 1, borderRadius: 8, padding: 10, fontSize: 15, textAlignVertical: 'top' },
  counter: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  counterValue: { fontSize: 28, fontWeight: '600', fontVariant: ['tabular-nums'] },
  counterBtn: { paddingHorizontal: 20, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  counterBtnText: { color: '#fff', fontSize: 18, fontWeight: '700' },
  counterMinus: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  score: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  scoreMinus: { width: 52, height: 52, borderRadius: 26, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  scoreMinusText: { fontSize: 26, fontWeight: '600' },
  scoreValue: { flex: 1, minWidth: 0, fontSize: 44, fontWeight: '700', fontVariant: ['tabular-nums'], textAlign: 'center' },
  dateRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  dateField: { flex: 1, minWidth: 0, height: 44, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, justifyContent: 'center' },
  dateText: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  dateBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  dateSheet: { width: '100%', maxWidth: 420, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 12, gap: 10 },
  dateSheetTitle: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  dateActions: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6 },
  dateAction: { fontSize: 16, fontWeight: '600' },
  scorePlus: { minWidth: 60, height: 60, paddingHorizontal: 14, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
});
