import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Keyboard, Platform, type KeyboardTypeOptions, type TextInputInstance, type ViewInstance } from 'react-native';

/**
 * Scrolls a view inside the form's scroll view into sight. DashboardView provides it, so inputs can hand
 * the form a way to show them without the form owning the scroll view.
 */
export const RevealContext = createContext<((view: ViewInstance) => void) | null>(null);

/** One input on screen, in the order the keyboard's Next steps through. */
export interface FormField {
  /** The input's outer view, measured to put the fields in screen order. */
  view: RefObject<ViewInstance | null>;
  /** Its text field, for inputs typed into. Missing for sliders, choices and the like. */
  input?: RefObject<TextInputInstance | null>;
  reveal(): void;
}

export interface FormFields {
  register(field: FormField): () => void;
  /** Called when a field's text input takes focus. */
  focused(field: FormField): void;
  /** Called when a field's text input loses it, to another field or to something outside the form. */
  left(field: FormField): void;
  /** Moves to the field after the focused one: focuses its text input, or closes the keyboard and shows it. */
  next(): void;
  /** Whether a registered field has focus: false while typing somewhere outside the form. */
  current: boolean;
  /** Whether the focused field is the form's last. */
  atLast: boolean;
  /** Whether `field` is the form's last, known before it takes focus so its return key is right from the start. */
  isLast(field: FormField): boolean;
}

export const FormFieldsContext = createContext<FormFields | null>(null);

const PADS = new Set<KeyboardTypeOptions>(['number-pad', 'decimal-pad', 'numeric', 'phone-pad']);

/** Rows in a phone layout put side-by-side cards' inputs at slightly different heights; treat these as one row. */
const SAME_ROW = 12;

const position = (field: FormField) =>
  new Promise<{ field: FormField; x: number; y: number } | null>((resolve) => {
    const view = field.view.current;
    if (!view) return resolve(null);
    view.measureInWindow((x, y, w, h) => resolve(w || h ? { field, x, y } : null));
  });

/** The fields in reading order: top to bottom, then left to right within a row. */
async function inOrder(fields: Set<FormField>): Promise<FormField[]> {
  const placed = (await Promise.all([...fields].map(position))).filter((p) => p !== null);
  placed.sort((a, b) => (Math.abs(a.y - b.y) <= SAME_ROW ? a.x - b.x : a.y - b.y));
  return placed.map((p) => p.field);
}

/** The form's side of the field order: what InputForm provides as FormFieldsContext. */
export function useFormFieldOrder(): FormFields {
  const fields = useRef(new Set<FormField>()).current;
  const focusedField = useRef<FormField | null>(null);
  const [focus, setFocus] = useState<FormField | null>(null);
  // The last field in screen order, kept up to date as fields come and go and whenever one takes focus.
  const [last, setLast] = useState<FormField | null>(null);

  const remeasure = useCallback(async () => {
    const order = await inOrder(fields);
    setLast(order[order.length - 1] ?? null);
  }, [fields]);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remeasureSoon = useCallback(() => {
    if (pending.current) clearTimeout(pending.current);
    pending.current = setTimeout(() => {
      pending.current = null;
      remeasure();
    }, 50);
  }, [remeasure]);
  useEffect(() => () => {
    if (pending.current) clearTimeout(pending.current);
  }, []);

  const blur = useCallback(() => {
    focusedField.current = null;
    setFocus(null);
  }, []);
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', blur);
    return () => sub.remove();
  }, [blur]);

  const next = useCallback(async () => {
    const from = focusedField.current;
    if (!from) return;
    const order = await inOrder(fields);
    setLast(order[order.length - 1] ?? null);
    const to = order[order.indexOf(from) + 1];
    if (!to) return;
    const input = to.input?.current;
    if (input) {
      input.focus();
      // Android scrolls a focused field into view itself; iOS doesn't when the keyboard is already up.
      if (Platform.OS === 'ios') to.reveal();
      return;
    }
    // A slider or choices takes no keyboard: close it, then show the field in the room it leaves.
    blur();
    let shown = false;
    const show = () => {
      if (shown) return;
      shown = true;
      sub.remove();
      to.reveal();
    };
    const sub = Keyboard.addListener('keyboardDidHide', show);
    setTimeout(show, 500);
    Keyboard.dismiss();
  }, [fields, blur]);

  // Stable, so fields don't register again each time the focus moves.
  const register = useCallback(
    (field: FormField) => {
      fields.add(field);
      remeasureSoon();
      return () => {
        fields.delete(field);
        if (focusedField.current === field) blur();
        remeasureSoon();
      };
    },
    [fields, remeasureSoon, blur],
  );
  const focused = useCallback(
    (field: FormField) => {
      focusedField.current = field;
      setFocus(field);
      remeasure();
    },
    [remeasure],
  );
  // Moving to the next field blurs one field before focusing the other: wait a moment, so the form doesn't
  // flicker to having no field in between.
  const left = useCallback(
    (field: FormField) => {
      setTimeout(() => focusedField.current === field && blur(), 0);
    },
    [blur],
  );

  return useMemo(
    () => ({ register, focused, left, next, current: focus !== null, atLast: focus !== null && focus === last, isLast: (field) => field === last }),
    [register, focused, left, next, focus, last],
  );
}

/**
 * An input's side of the field order: `view` is the ref on its outer view, `input` the ref on its text field
 * when it has one, and `keyboardType` that field's keyboard. Spread what it returns on the text field. Outside an InputForm it does nothing.
 */
export function useFormField(view: RefObject<ViewInstance | null>, input?: RefObject<TextInputInstance | null>, keyboardType?: KeyboardTypeOptions) {
  const fields = useContext(FormFieldsContext);
  const reveal = useContext(RevealContext);
  const field = useMemo<FormField>(
    () => ({
      view,
      input,
      reveal: () => {
        if (view.current) reveal?.(view.current);
      },
    }),
    [view, input, reveal],
  );
  const register = fields?.register;
  useEffect(() => register?.(field), [register, field]);

  const last = !fields || fields.isLast(field);
  const onFocus = () => fields?.focused(field);
  const onBlur = () => fields?.left(field);
  // iOS number pads have no return key; given a return key type, iOS floats one over the pad, a second Next beside the
  // footer's. Leave it to the footer there.
  if (Platform.OS === 'ios' && keyboardType && PADS.has(keyboardType)) return { onFocus, onBlur };
  return {
    onFocus,
    onBlur,
    // The return key goes on to the next field like the Next button, except on the last one.
    returnKeyType: last ? ('done' as const) : ('next' as const),
    submitBehavior: last ? ('blurAndSubmit' as const) : ('submit' as const),
    onSubmitEditing: last ? undefined : () => fields?.next(),
  };
}
