import type { ActivityWatchClient, NewEvent } from '@oliverlorenz/lib-activitywatch';
import { z } from 'zod';
import { defineOperation, type Operation } from '../server/definition.js';
import {
  bucketId,
  eventId,
  eventIds,
  eventList,
  newEvent,
  replacementList,
  timestamp,
  toDate,
} from './schemas.js';

const EVENT_FIELDS = ['id', 'timestamp', 'duration', 'data'] as const;

const range = { start: timestamp.optional(), end: timestamp.optional() };

function toEvent(event: z.output<typeof newEvent>): NewEvent {
  return { ...event, timestamp: new Date(event.timestamp) };
}

export const eventOperations: Operation<ActivityWatchClient>[] = [
  defineOperation({
    name: 'events_list',
    description: 'List events of a bucket, newest first. Durations are in seconds',
    method: 'get',
    path: '/buckets/:bucketId/events',
    access: 'read',
    input: z.object({
      bucketId,
      ...range,
      limit: z.coerce.number().int().min(1).max(10_000).default(100),
    }),
    run: (client: ActivityWatchClient, { bucketId: id, start, end, limit }) =>
      client.events.getEvents(id, { start: toDate(start), end: toDate(end), limit }),
    defaultFields: EVENT_FIELDS,
  }),
  defineOperation({
    name: 'events_count',
    description: 'Count the events of a bucket',
    method: 'get',
    path: '/buckets/:bucketId/events/count',
    access: 'read',
    input: z.object({ bucketId, ...range }),
    run: async (client: ActivityWatchClient, { bucketId: id, start, end }) => {
      const count = await client.events.countEvents(id, {
        start: toDate(start),
        end: toDate(end),
      });
      return count === undefined ? undefined : { count };
    },
    defaultFields: ['count'],
  }),
  defineOperation({
    name: 'events_get',
    description: 'Get a single event',
    method: 'get',
    path: '/buckets/:bucketId/events/:eventId',
    access: 'read',
    input: z.object({ bucketId, eventId }),
    run: (client: ActivityWatchClient, input) =>
      client.events.getEvent(input.bucketId, input.eventId),
    defaultFields: EVENT_FIELDS,
  }),
  defineOperation({
    name: 'events_insert',
    description: 'Insert events into a bucket',
    method: 'post',
    path: '/buckets/:bucketId/events',
    access: 'write',
    input: z.object({ bucketId, events: eventList }),
    run: async (client: ActivityWatchClient, input) => {
      const done = await client.events.insertEvents(input.bucketId, input.events.map(toEvent));
      return done === undefined ? undefined : { ok: true };
    },
    defaultFields: ['ok'],
  }),
  defineOperation({
    name: 'events_replace',
    description: 'Overwrite events identified by their id',
    method: 'put',
    path: '/buckets/:bucketId/events',
    access: 'write',
    input: z.object({ bucketId, events: replacementList }),
    run: async (client: ActivityWatchClient, input) => {
      const done = await client.events.replaceEvents(
        input.bucketId,
        input.events.map(({ id, ...event }) => ({ id, ...toEvent(event) })),
      );
      return done === undefined ? undefined : { ok: true };
    },
    defaultFields: ['ok'],
  }),
  defineOperation({
    name: 'events_heartbeat',
    description: 'Send a heartbeat; equal data within pulsetime extends the last event',
    method: 'post',
    path: '/buckets/:bucketId/heartbeat',
    access: 'write',
    input: z.object({
      bucketId,
      ...newEvent.shape,
      pulsetime: z.number().min(0).describe('Seconds'),
    }),
    run: (client: ActivityWatchClient, { bucketId: id, pulsetime, ...event }) =>
      client.events.heartbeat(id, toEvent(event), { pulsetime }),
    defaultFields: EVENT_FIELDS,
  }),
  defineOperation({
    name: 'events_delete',
    description: 'Delete one event. Succeeds even if the event does not exist',
    method: 'delete',
    path: '/buckets/:bucketId/events/:eventId',
    access: 'write',
    input: z.object({ bucketId, eventId }),
    run: async (client: ActivityWatchClient, input) => {
      const done = await client.events.deleteEvent(input.bucketId, input.eventId);
      return done === undefined ? undefined : { ok: true };
    },
    defaultFields: ['ok'],
  }),
  defineOperation({
    name: 'events_delete_many',
    description: 'Delete several events at once',
    method: 'post',
    path: '/buckets/:bucketId/events/delete',
    access: 'write',
    input: z.object({ bucketId, ids: eventIds }),
    run: async (client: ActivityWatchClient, input) => {
      const deleted = await client.events.deleteEvents(input.bucketId, input.ids);
      return deleted === undefined ? undefined : { deleted };
    },
    defaultFields: ['deleted'],
  }),
];
