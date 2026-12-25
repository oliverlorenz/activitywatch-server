import type { ActivityWatchClient } from '@oliverlorenz/lib-activitywatch';
import type { Operation } from '../server/definition.js';
import { adminOperations } from './admin-operations.js';
import { analysisOperations } from './analysis-operations.js';
import { bucketOperations } from './bucket-operations.js';
import { eventOperations } from './event-operations.js';

export const operations: Operation<ActivityWatchClient>[] = [
  ...bucketOperations,
  ...eventOperations,
  ...analysisOperations,
  ...adminOperations,
];
