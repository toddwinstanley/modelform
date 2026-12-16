import type { DataFrame, Field } from './frame';
import { isDateUnit } from './format';
import type { FieldConfig, Panel } from './schema';

/**
 * Effective config for a field: panel defaults, then config the datasource attached
 * to the field, then any matching panel overrides (byName, byRegexp, byFrameRefID, byType).
 * A field of days keeps the date unit it came with unless the panel's default unit is a date
 * format too: a panel's "currencyUSD" is for its other fields, its "dateTimeFromNow" is for this one.
 */
export function resolveFieldConfig(panel: Panel, field: Field, frame: DataFrame, displayName: string): FieldConfig {
  const defaults = panel.fieldConfig?.defaults ?? {};
  let config: FieldConfig = mergeConfig(defaults, field.config ?? {});
  if (isDateUnit(field.config?.unit) && isDateUnit(defaults.unit)) config.unit = defaults.unit;
  for (const o of panel.fieldConfig?.overrides ?? []) {
    if (!fieldMatches(o.matcher, field, frame, displayName)) continue;
    // A property not given a value yet changes nothing.
    for (const p of o.properties) if (p.value !== undefined) config = setPath(config, p.id, p.value);
  }
  return config;
}

/** Whether a Grafana field matcher (byName, byRegexp, byFrameRefID, byType) selects this field. */
export function fieldMatches(matcher: { id: string; options?: unknown }, field: Field, frame: DataFrame, displayName: string) {
  const opt = matcher.options;
  switch (matcher.id) {
    case 'byName':
      return opt === displayName || opt === field.name;
    case 'byRegexp':
      try {
        return new RegExp(String(opt)).test(displayName);
      } catch {
        return false;
      }
    case 'byFrameRefID':
      return opt === frame.refId;
    case 'byType':
      return opt === field.type;
    default:
      return false;
  }
}

function mergeConfig(a: FieldConfig, b: FieldConfig): FieldConfig {
  return { ...a, ...b, custom: { ...a.custom, ...b.custom } };
}

/** Override property ids are dotted paths, e.g. "custom.lineWidth" or "color". */
function setPath(config: FieldConfig, path: string, value: unknown): FieldConfig {
  const keys = path.split('.');
  const root: Record<string, any> = { ...config };
  let node = root;
  keys.forEach((k, i) => {
    if (i === keys.length - 1) node[k] = value;
    else node = node[k] = { ...(node[k] ?? {}) };
  });
  return root as FieldConfig;
}
