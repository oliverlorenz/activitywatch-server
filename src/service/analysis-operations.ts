import type { ActivityWatchClient, Timeperiod } from '@oliverlorenz/lib-activitywatch';
import { z } from 'zod';
import { defineOperation, type Operation } from '../server/definition.js';
import { bucketId, timeperiods } from './schemas.js';

function toPeriods(periods: z.output<typeof timeperiods>): Timeperiod[] {
  return periods.map(({ start, end }) => ({ start: new Date(start), end: new Date(end) }));
}

export const analysisOperations: Operation<ActivityWatchClient>[] = [
  defineOperation({
    name: 'activity_by_app',
    description:
      'Time per application while the user was active, longest first. The best start for ' +
      '"what did I work on". Needs a window and an AFK bucket (see buckets_list)',
    method: 'post',
    path: '/activity/by-app',
    access: 'read',
    input: z.object({
      windowBucketId: bucketId,
      afkBucketId: bucketId,
      timeperiods,
      limit: z.number().int().min(1).max(500).default(25).describe('Applications per period'),
    }),
    run: async (client: ActivityWatchClient, { limit, ...options }) => {
      const periods = await client.activity.getActiveTimeByAppOrFail({
        ...options,
        timeperiods: toPeriods(options.timeperiods),
      });
      return periods.flatMap((usage, index) =>
        usage.slice(0, limit).map(({ app, duration }) => ({
          start: options.timeperiods[index]?.start,
          app,
          duration: Math.round(duration),
        })),
      );
    },
    defaultFields: ['start', 'app', 'duration'],
  }),
  defineOperation({
    name: 'query_run',
    description:
      'Run an ActivityWatch query (aw-query language), e.g. statements ' +
      '["events = query_bucket(\\"<bucket id>\\");", "RETURN = events;"]',
    method: 'post',
    path: '/query',
    access: 'read',
    input: z.object({ timeperiods, statements: z.array(z.string().min(1)).min(1).max(100) }),
    run: (client: ActivityWatchClient, input) =>
      client.queries.runQueryOrFail(toPeriods(input.timeperiods), input.statements),
    defaultFields: '*',
  }),
];
