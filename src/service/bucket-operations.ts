import type { ActivityWatchClient } from '@oliverlorenz/lib-activitywatch';
import { z } from 'zod';
import { defineOperation, type Operation } from '../server/definition.js';
import { bucketId, identifier } from './schemas.js';

export const bucketOperations: Operation<ActivityWatchClient>[] = [
  defineOperation({
    name: 'server_info',
    description: 'Get hostname and version of the ActivityWatch server',
    method: 'get',
    path: '/info',
    access: 'read',
    input: z.object({}),
    run: (client: ActivityWatchClient) => client.serverInfo.getInfoOrFail(),
    defaultFields: ['hostname', 'version'],
  }),
  defineOperation({
    name: 'buckets_list',
    description: 'List all buckets (one per watcher and host)',
    method: 'get',
    path: '/buckets',
    access: 'read',
    input: z.object({}),
    run: (client: ActivityWatchClient) => client.buckets.getBucketsOrFail(),
    defaultFields: ['id', 'type', 'hostname'],
  }),
  defineOperation({
    name: 'buckets_get',
    description: 'Get a single bucket',
    method: 'get',
    path: '/buckets/:bucketId',
    access: 'read',
    input: z.object({ bucketId }),
    run: (client: ActivityWatchClient, input) => client.buckets.getBucket(input.bucketId),
    defaultFields: ['id', 'type', 'hostname', 'created', 'lastUpdated'],
  }),
  defineOperation({
    name: 'buckets_ensure',
    description: 'Create a bucket unless it already exists',
    method: 'put',
    path: '/buckets/:bucketId',
    access: 'write',
    input: z.object({
      bucketId,
      type: z.string().min(1).describe("Event type, e.g. 'currentwindow'"),
      client: identifier.describe('Name of the watcher'),
      hostname: z.string().min(1),
    }),
    run: (client: ActivityWatchClient, { bucketId: id, ...bucket }) =>
      client.buckets.ensureBucket(id, bucket),
    defaultFields: ['alreadyExisted'],
  }),
  defineOperation({
    name: 'buckets_delete',
    description: 'Delete a bucket including ALL its events',
    method: 'delete',
    path: '/buckets/:bucketId',
    access: 'write',
    input: z.object({ bucketId }),
    run: async (client: ActivityWatchClient, input) => {
      const deleted = await client.buckets.deleteBucket(input.bucketId);
      return deleted === undefined ? undefined : { ok: true };
    },
    defaultFields: ['ok'],
  }),
];
