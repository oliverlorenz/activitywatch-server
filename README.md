# <REPO_NAME>

REST API and MCP server for `@oliverlorenz/<LIB_NAME>`.

## Endpoints

| Path            | Purpose                                           |
| --------------- | ------------------------------------------------- |
| `/mcp`          | MCP (Streamable HTTP)                             |
| `/api/v1/...`   | REST API, one route per MCP tool                  |
| `/docs`         | Swagger UI                                        |
| `/api/v1/token` | Issues long-lived tokens for scripts              |
| `/authorize`    | OAuth 2.1 server, discovery under `/.well-known/` |
| `/health`       | Health check                                      |

## Run

```bash
cp .env.example .env   # fill in both secrets
npm ci
npm run dev
```

With Docker, using [compose.yaml](compose.yaml):

```bash
docker compose up -d
```

The container runs as uid 65532 in a distroless image and writes nothing to disk.
`compose.yaml` therefore uses a read-only file system, drops all capabilities and
forbids new privileges; keep these settings with other runtimes. If a library needs
to write, add a `tmpfs` or volume for exactly that directory. A library that needs
system binaries needs another base image.

| Variable              | Purpose                                                     |
| --------------------- | ----------------------------------------------------------- |
| `PUBLIC_URL`          | Public origin without path (https, except localhost)        |
| `BASE_PATH`           | Path prefix for all routes, default none                    |
| `JWT_SECRET`          | Source of the token encryption key                          |
| `TOKEN_MASTER_SECRET` | Access password on the consent page and for `/api/v1/token` |
| `TRUST_PROXY`         | Number of reverse proxies in front of the server            |
| `PORT`                | Default `3000`                                              |

### Base path

With `BASE_PATH=/nextcloud` all paths above start with `/nextcloud`; the MCP URL is
`https://<your-host>/nextcloud/mcp`. A reverse proxy must forward the prefix
unchanged and additionally route the OAuth discovery paths, which the standards
place at the host root:

- `/.well-known/oauth-protected-resource/nextcloud`
- `/.well-known/oauth-authorization-server/nextcloud`

Changing `PUBLIC_URL` or `BASE_PATH` invalidates all issued tokens.

## Connect an MCP client

Add `https://<your-host>/mcp` as a remote MCP server, for example
`claude mcp add --transport http <REPO_NAME> https://<your-host>/mcp`.
The client opens the consent page. Enter the access password and the service
credentials, choose the permissions, done. The credentials are stored only inside
the encrypted tokens held by the client; the server has no database.

## REST

```bash
curl -X POST https://<your-host>/api/v1/token -H 'Content-Type: application/json' -d '{
  "masterSecret": "...",
  "scopes": ["<name>:read"],
  "credentials": { "...": "..." }
}'
```

Send the result as `Authorization: Bearer <token>`. Credentials can also be sent
per request as `x-<name>-<field>` headers, which override the token.

## Limits

- Access tokens of the OAuth flow live 1 hour, a grant 90 days. After that the
  client has to authorize again.
- Single use of codes and refresh tokens is tracked in memory: run one instance.
- Individual tokens cannot be revoked. Changing `JWT_SECRET` revokes all of them.

<!-- template-bootstrap:remove-start -->
## Using this template

```bash
scripts/create-server.sh lib-nextcloud            # creates nextcloud-server, private
scripts/create-server.sh lib-gowa whatsapp-server --public
```

This creates the repository from the template, replaces the placeholders, installs
the library, pushes, and applies merge settings and the `main` ruleset (needs `gh`
logged in; private libraries need a token with `read:packages` in `~/.npmrc`).

After "Use this template" on GitHub instead: clone, run
`scripts/init-from-template.sh <lib-name>`, push, run `scripts/setup-ruleset.sh`.
<!-- template-bootstrap:remove-end -->
