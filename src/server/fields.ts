import type { DefaultFields } from './definition.js';

function pick(item: object, fields: readonly string[]): Record<string, unknown> {
  const source = item as Record<string, unknown>;
  return Object.fromEntries(
    fields.filter((field) => Object.hasOwn(source, field)).map((field) => [field, source[field]]),
  );
}

export function parseFieldsParam(value: unknown): string[] | undefined {
  if (typeof value !== 'string') return undefined;
  const fields = value
    .split(',')
    .map((field) => field.trim())
    .filter((field) => field !== '');
  return fields.length > 0 ? fields : undefined;
}

/** Returns undefined if the result is to be passed on unchanged. */
function chooseKeys(
  fields: readonly string[] | undefined,
  defaultFields: DefaultFields,
): readonly string[] | undefined {
  if (fields !== undefined && fields.length > 0) return fields;
  return defaultFields === '*' ? undefined : defaultFields;
}

export function selectFields(
  result: object,
  fields: readonly string[] | undefined,
  defaultFields: DefaultFields,
): object {
  const keys = chooseKeys(fields, defaultFields);
  if (keys === undefined) return result;
  return Array.isArray(result)
    ? (result as object[]).map((item) => pick(item, keys))
    : pick(result, keys);
}

function toCell(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value.replaceAll(/[\t\r\n]+/g, ' ');
  if (value instanceof Date) return value.toISOString();
  return JSON.stringify(value);
}

/** Lists become TSV with a header row, single objects and free shapes compact JSON. */
export function toToolText(
  result: object,
  fields: readonly string[] | undefined,
  defaultFields: DefaultFields,
): string {
  const keys = chooseKeys(fields, defaultFields);
  if (keys === undefined || !Array.isArray(result)) {
    return JSON.stringify(selectFields(result, fields, defaultFields));
  }
  const rows = (result as object[]).map((item) => {
    const picked = pick(item, keys);
    return keys.map((key) => toCell(picked[key])).join('\t');
  });
  return [keys.join('\t'), ...rows].join('\n');
}
