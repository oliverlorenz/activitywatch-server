import { z } from 'zod';
import { defineOperation, type Operation } from '../server/definition.js';
import type { ExampleService } from './library.js';

export const operations: Operation<ExampleService>[] = [
  defineOperation({
    name: 'items_list',
    description: 'List all items',
    method: 'get',
    path: '/items',
    access: 'read',
    input: z.object({}),
    run: (library: ExampleService) => library.listItems(),
    defaultFields: ['id', 'title'],
  }),
  defineOperation({
    name: 'items_get',
    description: 'Get a single item',
    method: 'get',
    path: '/items/:id',
    access: 'read',
    input: z.object({ id: z.string() }),
    run: (library: ExampleService, { id }) => library.getItem(id),
    defaultFields: ['id', 'title'],
  }),
  defineOperation({
    name: 'items_create',
    description: 'Create an item',
    method: 'post',
    path: '/items',
    access: 'write',
    input: z.object({ title: z.string().min(1) }),
    run: (library: ExampleService, { title }) => library.createItem(title),
    defaultFields: ['id'],
  }),
];
