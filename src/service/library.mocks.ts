import { vi, type Mock } from 'vitest';
import type { ActivityWatchClient } from '@oliverlorenz/lib-activitywatch';

type Mocks<Names extends string> = Record<Names, Mock>;

function mocks<Names extends string>(...names: Names[]): Mocks<Names> {
  return Object.fromEntries(
    names.map((name) => [name, vi.fn().mockResolvedValue({})]),
  ) as Mocks<Names>;
}

export const client = {
  serverInfo: mocks('getInfoOrFail'),
  buckets: mocks('getBucketsOrFail', 'getBucket', 'ensureBucket', 'deleteBucket'),
  events: mocks(
    'getEvents',
    'countEvents',
    'getEvent',
    'insertEvents',
    'replaceEvents',
    'heartbeat',
    'deleteEvent',
    'deleteEvents',
  ),
  activity: mocks('getActiveTimeByAppOrFail'),
  queries: mocks('runQueryOrFail'),
  settings: mocks('getSettingsOrFail', 'getSetting', 'setSetting'),
  transfer: mocks('exportBucket', 'exportAllOrFail', 'importBuckets'),
};

client.events.countEvents.mockResolvedValue(3);
client.activity.getActiveTimeByAppOrFail.mockResolvedValue([]);

export const createInstance = vi.fn(() => client as unknown as ActivityWatchClient);
