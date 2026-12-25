import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.js';
import { demoConfig } from '../server/demo.mocks.js';
import { assertValidDefinition } from '../server/definition.js';
import { service } from './index.js';
import { client, createInstance } from './library.mocks.js';

vi.mock('@oliverlorenz/lib-activitywatch', async () => {
  const mocks = await import('./library.mocks.js');
  return { ActivityWatchClient: { createInstance: mocks.createInstance } };
});

const START = '2026-01-01T00:00:00Z';
const END = '2026-01-02T00:00:00Z';
const PERIODS = [{ start: START, end: END }];
const EVENT = { timestamp: START, duration: 5, data: { app: 'editor' } };

function run(name: string, input: object): Promise<object | undefined> {
  const operation = service.operations.find((candidate) => candidate.name === name);
  return operation!.execute(createInstance(), input);
}

describe('service definition', () => {
  beforeEach(() => vi.clearAllMocks());

  it('is valid', () => {
    expect(() => assertValidDefinition(service)).not.toThrow();
  });

  it.each([
    ['server_info', {}, () => client.serverInfo.getInfoOrFail],
    ['buckets_list', {}, () => client.buckets.getBucketsOrFail],
    ['buckets_get', { bucketId: 'b' }, () => client.buckets.getBucket],
    [
      'buckets_ensure',
      { bucketId: 'b', type: 't', client: 'c', hostname: 'h' },
      () => client.buckets.ensureBucket,
    ],
    ['buckets_delete', { bucketId: 'b' }, () => client.buckets.deleteBucket],
    ['events_list', { bucketId: 'b', start: START, end: END }, () => client.events.getEvents],
    ['events_count', { bucketId: 'b' }, () => client.events.countEvents],
    ['events_get', { bucketId: 'b', eventId: '1' }, () => client.events.getEvent],
    ['events_insert', { bucketId: 'b', events: [EVENT] }, () => client.events.insertEvents],
    [
      'events_replace',
      { bucketId: 'b', events: [{ ...EVENT, id: 1 }] },
      () => client.events.replaceEvents,
    ],
    ['events_heartbeat', { bucketId: 'b', ...EVENT, pulsetime: 10 }, () => client.events.heartbeat],
    ['events_delete', { bucketId: 'b', eventId: 1 }, () => client.events.deleteEvent],
    ['events_delete_many', { bucketId: 'b', ids: [1] }, () => client.events.deleteEvents],
    [
      'activity_by_app',
      { windowBucketId: 'w', afkBucketId: 'a', timeperiods: PERIODS },
      () => client.activity.getActiveTimeByAppOrFail,
    ],
    [
      'query_run',
      { timeperiods: PERIODS, statements: ['RETURN = 1;'] },
      () => client.queries.runQueryOrFail,
    ],
    ['settings_list', {}, () => client.settings.getSettingsOrFail],
    ['settings_get', { key: 'k' }, () => client.settings.getSetting],
    ['settings_set', { key: 'k', value: false }, () => client.settings.setSetting],
    ['buckets_export', { bucketId: 'b' }, () => client.transfer.exportBucket],
    ['export_all', {}, () => client.transfer.exportAllOrFail],
    ['import_buckets', { buckets: { b: { id: 'b' } } }, () => client.transfer.importBuckets],
  ])('%s calls the library', async (name, input, method) => {
    await run(name, input);

    expect(method()).toHaveBeenCalledOnce();
  });

  it('answers 404 material for unknown resources', async () => {
    client.buckets.deleteBucket.mockResolvedValueOnce(undefined);
    client.events.countEvents.mockResolvedValueOnce(undefined);

    expect(await run('buckets_delete', { bucketId: 'x' })).toBeUndefined();
    expect(await run('events_count', { bucketId: 'x' })).toBeUndefined();
  });

  it('flattens the active time per period and applies the limit', async () => {
    client.activity.getActiveTimeByAppOrFail.mockResolvedValueOnce([
      [
        { app: 'editor', duration: 10.4 },
        { app: 'browser', duration: 3 },
      ],
    ]);

    const result = await run('activity_by_app', {
      windowBucketId: 'w',
      afkBucketId: 'a',
      timeperiods: PERIODS,
      limit: 1,
    });

    expect(result).toEqual([{ start: START, app: 'editor', duration: 10 }]);
  });

  it.each(['.', '..', ''])('rejects the bucket id "%s"', async (id) => {
    await expect(run('buckets_delete', { bucketId: id })).rejects.toThrow('bucketId');
    expect(client.buckets.deleteBucket).not.toHaveBeenCalled();
  });

  it('limits event lists by default', async () => {
    await run('events_list', { bucketId: 'b' });

    expect(client.events.getEvents).toHaveBeenCalledWith(
      'b',
      expect.objectContaining({ limit: 100 }),
    );
  });

  it('passes header credentials to the library and counts events before reading one', async () => {
    const app = createApp(service, demoConfig);
    const token = await request(app)
      .post('/api/v1/token')
      .send({ masterSecret: demoConfig.masterSecret, scopes: ['activitywatch:read'] });

    const response = await request(app)
      .get('/api/v1/buckets/b/events/count')
      .set('Authorization', `Bearer ${(token.body as { token: string }).token}`)
      .set('x-activitywatch-base-url', 'http://aw:5600');

    expect(response.body).toEqual({ count: 3 });
    expect(createInstance).toHaveBeenCalledWith({
      baseUrl: 'http://aw:5600',
      fetch: expect.any(Function) as typeof fetch,
    });

    // Redirects must fail: they would leave the list of allowed servers.
    const [options] = createInstance.mock.lastCall as unknown as [{ fetch: typeof fetch }];
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response());
    await options.fetch('http://aw:5600/api/0/info', { method: 'GET' });
    expect(spy).toHaveBeenCalledWith('http://aw:5600/api/0/info', {
      method: 'GET',
      redirect: 'error',
    });
    spy.mockRestore();
  });
});
