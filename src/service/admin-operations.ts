import type { ActivityWatchClient } from '@oliverlorenz/lib-activitywatch';
import { z } from 'zod';
import { defineOperation, type Operation } from '../server/definition.js';
import { bucketId, exportedBuckets, identifier, settingValue } from './schemas.js';

export const adminOperations: Operation<ActivityWatchClient>[] = [
  defineOperation({
    name: 'settings_list',
    description: 'Get all settings',
    method: 'get',
    path: '/settings',
    access: 'read',
    input: z.object({}),
    run: (client: ActivityWatchClient) => client.settings.getSettingsOrFail(),
    defaultFields: '*',
  }),
  defineOperation({
    name: 'settings_get',
    description: "Get one setting, e.g. 'startOfDay'",
    method: 'get',
    path: '/settings/:key',
    access: 'read',
    input: z.object({ key: identifier }),
    run: async (client: ActivityWatchClient, { key }) => {
      const value = await client.settings.getSetting(key);
      return value === undefined ? undefined : { key, value };
    },
    defaultFields: ['key', 'value'],
  }),
  defineOperation({
    name: 'settings_set',
    description: 'Change one setting',
    method: 'put',
    path: '/settings/:key',
    access: 'write',
    input: z.object({ key: identifier, value: settingValue }),
    run: async (client: ActivityWatchClient, { key, value }) => {
      await client.settings.setSetting(key, value);
      return { ok: true };
    },
    defaultFields: ['ok'],
  }),
  defineOperation({
    name: 'buckets_export',
    description: 'Export one bucket with all events (large; prefer events_list)',
    method: 'get',
    path: '/buckets/:bucketId/export',
    access: 'read',
    input: z.object({ bucketId }),
    run: (client: ActivityWatchClient, input) => client.transfer.exportBucket(input.bucketId),
    defaultFields: '*',
  }),
  defineOperation({
    name: 'export_all',
    description: 'Export all buckets with all events (very large; use the REST API)',
    method: 'get',
    path: '/export',
    access: 'read',
    input: z.object({}),
    run: (client: ActivityWatchClient) => client.transfer.exportAllOrFail(),
    defaultFields: '*',
  }),
  defineOperation({
    name: 'import_buckets',
    description: 'Import buckets in the format of the export operations',
    method: 'post',
    path: '/import',
    access: 'write',
    input: z.object({ buckets: exportedBuckets }),
    run: async (client: ActivityWatchClient, input) => {
      await client.transfer.importBuckets(input);
      return { ok: true };
    },
    defaultFields: ['ok'],
  }),
];
