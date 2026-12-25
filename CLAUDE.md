# CLAUDE.md

REST API and MCP server for `@oliverlorenz/lib-activitywatch`, generated from
[oliverlorenz/.lib-server-template](https://github.com/oliverlorenz/.lib-server-template).

## Commands

```bash
npm run dev           # run with tsx, restarts on change
npm run build         # tsc → dist/
npm test              # build + vitest with coverage (pre-push)
npm run lint          # eslint + prettier + types + knip + markdownlint (pre-commit)
npm run lint:audit    # fail on high-severity vulnerabilities
npm run lint:links    # links in README.md
```

ESM only: relative imports need explicit `.js` extensions.

## Architecture

The one rule: **every capability of the library is both a REST route and an MCP
tool.** It is defined once as an operation; route, OpenAPI entry and tool are
generated from it. Never add a hand-written route or tool.

```text
src/
  service/          everything specific to this library — the part you edit
    index.ts        service definition (name, credentials, factory, operations)
    credentials.ts  credential schema + form labels (single source of truth)
    operations.ts   one defineOperation() per capability
  server/           framework from the template: REST, MCP, OAuth, tokens
```

Change `src/server/` in the template, not here, so all servers stay alike.

The server does no business logic. It validates input, enforces scopes and
delegates to the library.

### First steps in a new server

1. Read the `.d.ts` exports of the library and list every public method.
2. `credentials.ts`: what the library needs to be constructed.
3. `operations.ts`: one operation per public method.
4. In `index.ts` use the library in `createService`, then delete `library.ts`, the
   example tests in `service.test.ts` that no longer apply and the
   `ignoreDependencies` entry in `knip.json`.
5. Try it against a real instance of the service, not only against mocks.

### Operations

```ts
defineOperation({
  name: 'items_get',            // MCP tool name, <resource>_<verb>
  description: 'Get a single item',
  method: 'get',
  path: '/items/:id',           // below /api/v1
  access: 'read',               // becomes scope <name>:read
  input: z.object({ id: z.string() }),
  run: (library: ItemService, { id }) => library.getItem(id),  // undefined → 404
  defaultFields: ['id', 'title'],
});
```

- `GET`/`DELETE` input comes from path and query, so use `z.coerce` for numbers.
  Input schemas must not change types with transforms (MCP parses twice).
- `fields` is reserved: the framework adds it to every operation.
- `run` must return an object or list. Wrap numbers and strings (`{ count }`), and
  answer void methods with `{ ok: true }`; `undefined` means 404.
- Results with a free shape (query results, settings, exports) use
  `defaultFields: '*'`. Never use it where the fields are known.
- Give lists a default `limit`. MCP refuses answers above 50 000 characters.
- Errors of the library keep status 400, 404, 409 and 422, everything else is 502.
- Reject ids like `.` or `..` if the library puts them into a URL path.
- Use the library's `OrFail` variant where absence is an error, the base variant
  where it means "not found".

### Credentials and auth

- MCP clients use OAuth: the consent page asks for the access password, the
  credentials from `credentials.ts` and the scopes.
- REST clients send a token from `POST /api/v1/token`, optionally overriding the
  credentials with `x-<name>-<field>` headers.
- Never take credentials as operation input: they would end up in the model's context.
- Tokens are encrypted JWTs. Never log tokens, codes or credentials.

### MCP responses and size

Responses must stay small enough for a model's context window.

- `defaultFields` is the smallest useful set, never the whole object.
- Strip API noise (`etag`, `sequence`, internal ids, colors, …).
- Lists are returned as TSV, single objects as compact JSON.
- ISO 8601 timestamps. One stable schema across operations beats per-endpoint tuning.

### Updating the library

Diff the `.d.ts` exports between old and new version (`npm pack` both). For every
new or changed public method check whether an operation must be added or changed,
and read the release notes (`gh release view <tag> --repo oliverlorenz/lib-activitywatch`).

## Deployment

- Every route lives below `BASE_PATH`; build URLs with `baseUrl(config)` or
  `config.basePath`, never as absolute paths.
- The container runs unprivileged with a read-only file system. Do not write to
  disk and do not add a shell or package manager to the image. CI starts it that way.

## Code rules (enforced by ESLint)

- Explicit return types and member accessibility; member order: static fields →
  static methods → constructor → instance fields → public → private methods
- No `any`, no `!` outside tests, no floating or misused promises
- `import type` for type-only imports
- No implicit boolean coercion, `??` instead of `||`, no unnecessary conditions
- Exhaustive `switch`; `async` functions contain `await`
- Files kebab-case, classes and types PascalCase, variables camelCase or UPPER_CASE
- No `test.only` / `describe.only`

## Coding principles

- Single responsibility, stateless services, dependency injection via constructor or
  parameters
- Function names say what they do; comments explain why, not what

## Testing

- Vitest, tests colocated as `*.test.ts`, shared fixtures in `*.mocks.ts`
- `supertest` against `createApp()`; mock the library, never call real systems
- Coverage threshold 80 % for branches, functions, lines and statements
- Arrange-Act-Assert, one behaviour per test

## Workflow

- **Every change starts with a GitHub issue.** No code, branch or PR before the
  requirements are written down.
- **All changes land via pull request**, never directly on `main`.
- At the start of a session check `git branch` and `git status`.
- Keep `README.md` in line with behaviour and configuration.

## Release

The PR title becomes the squash commit and drives `semantic-release`:

| Title                                                        | Release |
| ------------------------------------------------------------ | ------- |
| `feat:`                                                      | minor   |
| `fix:`, `perf:`, `revert:`                                   | patch   |
| `feat!:` or `BREAKING CHANGE:` in the body                   | major   |
| `refactor:`, `docs:`, `chore:`, `ci:`, `test:`, `build:`     | none    |

A release creates a tag and GitHub release and pushes the image to
`ghcr.io/oliverlorenz/activitywatch-server`. Do not edit `version` in `package.json` and do
not create a `CHANGELOG.md`.

Required checks on `main`: `CI result` and `Validate PR title`
(`scripts/setup-ruleset.sh`). Dependabot patch and minor updates merge
automatically once CI passed.
