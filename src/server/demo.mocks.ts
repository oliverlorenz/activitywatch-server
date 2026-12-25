import { z } from 'zod';
import type { Config } from './config.js';
import { defineOperation, type Operation, type ServiceDefinition } from './definition.js';

/** Independent of src/service, so these tests keep passing in generated repositories. */
type Credentials = { baseUrl: string; apiKey: string };
type Note = { id: string; text: string; owner: string };

class NoteLibrary {
  constructor(private readonly credentials: Credentials) {}

  public async list(): Promise<Note[]> {
    return await Promise.resolve([this.note('1')]);
  }

  public async find(id: string): Promise<Note | undefined> {
    return await Promise.resolve(id === '1' ? this.note(id) : undefined);
  }

  private note(id: string): Note {
    return { id, text: `line\tone\nfrom ${this.credentials.baseUrl}`, owner: 'me' };
  }
}

const operations: Operation<NoteLibrary>[] = [
  defineOperation({
    name: 'notes_list',
    description: 'List notes',
    method: 'get',
    path: '/notes',
    access: 'read',
    input: z.object({ limit: z.coerce.number().int().optional() }),
    run: (library: NoteLibrary) => library.list(),
    defaultFields: ['id', 'text'],
  }),
  defineOperation({
    name: 'notes_get',
    description: 'Get a note',
    method: 'get',
    path: '/notes/:id',
    access: 'read',
    input: z.object({ id: z.string() }),
    run: (library: NoteLibrary, { id }) => library.find(id),
    defaultFields: ['id'],
  }),
  defineOperation({
    name: 'notes_update',
    description: 'Update a note',
    method: 'put',
    path: '/notes/:id',
    access: 'write',
    input: z.object({ id: z.string(), text: z.string() }),
    run: (library: NoteLibrary, { id }) => library.find(id),
    defaultFields: ['id'],
  }),
  // Registered after /notes/:id on purpose: the static path still has to win.
  defineOperation({
    name: 'notes_dump',
    description: 'Free-form result',
    method: 'get',
    path: '/notes/dump',
    access: 'read',
    input: z.object({
      size: z.coerce.number().int().default(1),
      fail: z.coerce.number().int().optional(),
    }),
    run: async (_library: NoteLibrary, { size, fail }) => {
      if (fail !== undefined) throw Object.assign(new Error('upstream'), { status: fail });
      return await Promise.resolve({ blob: 'x'.repeat(size), nested: { a: 1 } });
    },
    defaultFields: '*',
  }),
];

export const demoService: ServiceDefinition<Credentials, NoteLibrary> = {
  name: 'demo',
  title: 'Demo <server>',
  credentialsSchema: z.strictObject({ baseUrl: z.url(), apiKey: z.string().min(1) }),
  credentialFields: {
    baseUrl: { label: 'Base URL', secret: false, target: true },
    apiKey: { label: 'API key', secret: true, target: false },
  },
  createService: (credentials) => new NoteLibrary(credentials),
  verifyCredentials: (library) => library.list(),
  operations,
};

export const demoConfig: Config = {
  port: 0,
  publicUrl: 'http://localhost:3000',
  basePath: '',
  jwtSecret: 'test-jwt-secret-0123456789',
  masterSecret: 'test-master-secret-0123456789',
  trustProxy: 0,
  fixedCredentials: {},
};

export const demoCredentials: Credentials = { baseUrl: 'https://notes.example.com', apiKey: 'k' };
