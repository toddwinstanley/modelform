import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Calendar } from '../TimeRangeSheet';
import { CONTROL_TEXT_MAX } from '../textScale';
import { useDashTheme } from '../theme';

/** When a new save is recorded: an offset from the moment of saving (0 is now), or a time the user picked. */
export type EntryTime = { offset: number } | { at: number };

export const NOW: EntryTime = { offset: 0 };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function entryTimestamp(when: EntryTime, now = Date.now()): number {
  return 'at' in when ? when.at : now + when.offset;
}

const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

/** Whether this device writes times on a 12-hour clock. */
function uses12h(): boolean {
  return !new Date(2000, 0, 1, 13).toLocaleTimeString(undefined, { hour: 'numeric' }).includes('13');
}

function dayLabel(ms: number, now: number): string {
  const day = midnight(ms);
  const today = midnight(now);
  if (day === today) return 'Today';
  if (day === midnight(today - DAY / 2)) return 'Yesterday';
  if (day === midnight(today + DAY * 1.5)) return 'Tomorrow';
  return new Date(ms).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(new Date(ms).getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}),
  });
}

/** The bar above a form: when the next save is recorded, with −1h and a Custom sheet to change it. */
export function EntryTimePicker({ value, onChange }: { value: EntryTime; onChange(when: EntryTime): void }) {
  const theme = useDashTheme();
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const isNow = 'offset' in value && value.offset === 0;
  const when = entryTimestamp(value, now);
  const back = () => onChange('at' in value ? { at: value.at - HOUR } : { offset: value.offset - HOUR });
  const buttons: [string, () => void, boolean][] = [
    ['−1h', back, false],
    ['Custom', () => setOpen(true), 'at' in value],
  ];

  return (
    <View style={[styles.when, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.whenText}>
        <Text style={[styles.whenLabel, { color: theme.textMuted }]} maxFontSizeMultiplier={CONTROL_TEXT_MAX}>
          Recording for
        </Text>
        <Text style={[styles.whenValue, { color: theme.text }]} maxFontSizeMultiplier={CONTROL_TEXT_MAX}>
          {isNow ? 'Now' : new Date(when).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
        </Text>
      </View>
      {buttons.map(([label, onPress, selected]) => (
        <Pressable
          key={label}
          onPress={onPress}
          style={[styles.stepBtn, { borderColor: selected ? theme.accent : theme.border }]}
          accessibilityRole="button"
          accessibilityHint={label === 'Custom' ? 'Pick the day and time to record for' : undefined}
        >
          <Text style={{ color: selected ? theme.accent : theme.text, fontSize: 13 }} maxFontSizeMultiplier={CONTROL_TEXT_MAX}>
            {label}
          </Text>
        </Pressable>
      ))}
      {!isNow && (
        <Pressable onPress={() => onChange(NOW)} style={[styles.stepBtn, { borderColor: theme.accent }]} accessibilityRole="button">
          <Text style={{ color: theme.accent, fontSize: 13, fontWeight: '600' }} maxFontSizeMultiplier={CONTROL_TEXT_MAX}>
            Now
          </Text>
        </Pressable>
      )}
      {open && (
        <EntryTimeSheet
          initial={when}
          onCancel={() => setOpen(false)}
          onSet={(at) => {
            setOpen(false);
            onChange({ at });
          }}
        />
      )}
    </View>
  );
}

/** A card to pick a time of day, under the day it's on; tapping the day swaps in a calendar to change it. */
function EntryTimeSheet({ initial, onCancel, onSet }: { initial: number; onCancel(): void; onSet(at: number): void }) {
  const theme = useDashTheme();
  const [now] = useState(() => Date.now());
  const [draft, setDraft] = useState(() => new Date(initial).setSeconds(0, 0));
  const [picking, setPicking] = useState(false);
  const [month, setMonth] = useState(() => new Date(initial));
  const twelve = uses12h();
  const d = new Date(draft);
  const hour = d.getHours();
  const minute = d.getMinutes();
  const future = draft > now;

  const setTime = (h: number, m: number) => setDraft(new Date(draft).setHours(h, m, 0, 0));
  const stepHour = (by: number) => setTime((hour + by + 24) % 24, minute);
  const stepMinute = (by: number) => setTime(hour, (minute + by + 60) % 60);
  const shownHour = twelve ? hour % 12 || 12 : hour;
  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <Modal visible transparent animationType="fade" supportedOrientations={['portrait', 'landscape']} onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel} accessibilityLabel="Close">
        {/* Taps inside the card stay there rather than closing it. */}
        <Pressable style={[styles.sheet, { backgroundColor: theme.surface, borderColor: theme.border }]} onPress={() => {}} accessible={false}>
          <Pressable
            onPress={() => {
              setMonth(new Date(draft));
              setPicking((p) => !p);
            }}
            accessibilityRole="button"
            accessibilityLabel="Day"
            accessibilityValue={{ text: new Date(draft).toDateString() }}
            accessibilityHint={picking ? 'Closes the calendar' : 'Opens a calendar'}
            style={({ pressed }) => [styles.dayButton, { borderColor: theme.border, backgroundColor: pressed ? theme.grid : theme.background }]}
          >
            <View>
              <Text style={[styles.dayTitle, { color: theme.text }]} maxFontSizeMultiplier={CONTROL_TEXT_MAX}>
                {dayLabel(draft, now)}
              </Text>
              <Text style={[styles.daySub, { color: theme.textMuted }]} maxFontSizeMultiplier={CONTROL_TEXT_MAX}>
                {new Date(draft).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
              </Text>
            </View>
            <Chevron color={theme.textSecondary} up={picking} />
          </Pressable>

          {picking ? (
            <Calendar
              month={month}
              onMonth={setMonth}
              from={draft}
              to={draft}
              today={midnight(now)}
              onPick={(day) => {
                const next = new Date(day);
                next.setHours(hour, minute, 0, 0);
                setDraft(next.getTime());
                setPicking(false);
              }}
            />
          ) : (
            <View style={styles.clock}>
              <Spinner label="Hour" text={twelve ? String(shownHour) : pad(shownHour)} onStep={stepHour} />
              <Text style={[styles.colon, { color: theme.text }]} maxFontSizeMultiplier={CONTROL_TEXT_MAX}>
                :
              </Text>
              <Spinner label="Minute" text={pad(minute)} onStep={stepMinute} />
              {twelve && (
                <View style={styles.meridiem}>
                  {(['AM', 'PM'] as const).map((m) => {
                    const selected = (hour >= 12) === (m === 'PM');
                    return (
                      <Pressable
                        key={m}
                        onPress={() => !selected && stepHour(m === 'PM' ? 12 : -12)}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        style={[styles.meridiemBtn, { borderColor: selected ? theme.accent : theme.border, backgroundColor: selected ? theme.accent : undefined }]}
                      >
                        <Text style={[styles.meridiemText, { color: selected ? '#fff' : theme.text }]} maxFontSizeMultiplier={CONTROL_TEXT_MAX}>
                          {m}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          {future && <Text style={[styles.warning, { color: theme.danger }]}>That’s in the future. Pick a time before now.</Text>}

          <View style={styles.actions}>
            <Pressable onPress={onCancel} accessibilityRole="button" hitSlop={8}>
              <Text style={[styles.action, { color: theme.textSecondary }]}>Cancel</Text>
            </Pressable>
            <Pressable onPress={() => onSet(draft)} disabled={future} accessibilityRole="button" accessibilityState={{ disabled: future }} hitSlop={8}>
              <Text style={[styles.action, { color: future ? theme.textMuted : theme.accent }]}>Set</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** A number between up and down arrows; holding an arrow keeps stepping. */
function Spinner({ label, text, onStep }: { label: string; text: string; onStep(by: number): void }) {
  const theme = useDashTheme();
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  // The latest onStep, so a held arrow steps from the value now rather than the one it started on.
  const step = useRef(onStep);
  useEffect(() => {
    step.current = onStep;
  });
  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  const arrow = (by: number) => (
    <Pressable
      onPress={() => onStep(by)}
      onLongPress={() => {
        stop();
        timer.current = setInterval(() => step.current(by), 90);
      }}
      onPressOut={stop}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={`${by > 0 ? 'Later' : 'Earlier'} ${label.toLowerCase()}`}
      hitSlop={6}
      style={({ pressed }) => [styles.arrow, { backgroundColor: pressed ? theme.grid : undefined }]}
    >
      <Chevron color={theme.textSecondary} up={by > 0} size={22} />
    </Pressable>
  );
  return (
    <View
      style={styles.spinner}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onStep(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
    >
      {arrow(1)}
      <Text style={[styles.number, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]} maxFontSizeMultiplier={CONTROL_TEXT_MAX}>
        {text}
      </Text>
      {arrow(-1)}
    </View>
  );
}

const Chevron = ({ color, up, size = 18 }: { color: string; up: boolean; size?: number }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
    <Path d={up ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} />
  </Svg>
);

const styles = StyleSheet.create({
  // The buttons wrap below the label when Larger Text leaves no room beside it.
  when: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, padding: 12, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth },
  whenText: { flexGrow: 1, flexShrink: 1, minWidth: 120 },
  whenLabel: { fontSize: 11 },
  whenValue: { fontSize: 15, fontWeight: '600' },
  stepBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  sheet: { width: '100%', maxWidth: 420, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 12, gap: 12 },
  dayButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  dayTitle: { fontSize: 17, fontWeight: '600' },
  daySub: { fontSize: 13 },
  clock: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 4 },
  colon: { fontSize: 32, fontWeight: '600' },
  spinner: { alignItems: 'center', gap: 4 },
  arrow: { paddingHorizontal: 18, paddingVertical: 6, borderRadius: 8 },
  number: { fontSize: 32, fontWeight: '600', fontVariant: ['tabular-nums'], minWidth: 72, textAlign: 'center', borderWidth: 1, borderRadius: 10, paddingVertical: 6, overflow: 'hidden' },
  meridiem: { gap: 6, marginLeft: 8 },
  meridiemBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  meridiemText: { fontSize: 15, fontWeight: '600' },
  warning: { fontSize: 13, textAlign: 'center' },
  actions: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6 },
  action: { fontSize: 16, fontWeight: '600' },
});
