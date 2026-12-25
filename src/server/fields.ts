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

export function selectFields(
  result: object,
  fields: readonly string[] | undefined,
  defaultFields: readonly string[],
): Record<string, unknown> | Record<string, unknown>[] {
  const keys = fields !== undefined && fields.length > 0 ? fields : defaultFields;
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

/** Lists become TSV with a header row, single objects compact JSON. */
export function toToolText(
  result: object,
  fields: readonly string[] | undefined,
  defaultFields: readonly string[],
): string {
  const selected = selectFields(result, fields, defaultFields);
  if (!Array.isArray(selected)) return JSON.stringify(selected);
  const keys = fields !== undefined && fields.length > 0 ? fields : defaultFields;
  const rows = selected.map((item) => keys.map((key) => toCell(item[key])).join('\t'));
  return [keys.join('\t'), ...rows].join('\n');
}
