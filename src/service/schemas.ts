import { z } from 'zod';

const MAX_EVENTS = 10_000;

/** The library puts ids into URL paths, where "." and ".." would change the route. */
export const identifier = z
  .string()
  .min(1)
  .refine((value) => value !== '.' && value !== '..', 'must not be "." or ".."');

export const bucketId = identifier.describe(
  "Bucket id, e.g. 'aw-watcher-window_myhost' (see buckets_list)",
);

export const eventId = z.coerce.number().int().min(0);

export const timestamp = z.iso
  .datetime({ offset: true })
  .describe('ISO 8601 with offset, e.g. 2026-01-01T00:00:00Z');

export const timeperiods = z
  .array(z.strictObject({ start: timestamp, end: timestamp }))
  .min(1)
  .max(100)
  .describe('One result per period');

export const newEvent = z.strictObject({
  timestamp,
  duration: z.number().min(0).optional().describe('Seconds'),
  data: z.record(z.string(), z.unknown()),
});

export const eventList = z.array(newEvent).min(1).max(MAX_EVENTS);

export const replacementList = z
  .array(newEvent.extend({ id: z.number().int().min(0) }))
  .min(1)
  .max(MAX_EVENTS);

export const eventIds = z.array(z.number().int().min(0)).min(1).max(MAX_EVENTS);

export const settingValue = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.unknown()),
  z.record(z.string(), z.unknown()),
]);

export const exportedBuckets = z.record(
  z.string(),
  z.looseObject({ id: z.string(), events: z.array(z.unknown()).optional() }),
);

export function toDate(value: string | undefined): Date | undefined {
  return value === undefined ? undefined : new Date(value);
}
