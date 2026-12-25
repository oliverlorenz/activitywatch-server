# activitywatch-server

REST API and MCP server for [ActivityWatch](https://activitywatch.net/), built on
[lib-activitywatch](https://github.com/oliverlorenz/lib-activitywatch).

## Tools

Each MCP tool is also a REST route below `/api/v1`, see `/docs`. Reading needs the
scope `activitywatch:read`, everything that changes data `activitywatch:write`.

| Area     | Read                                          | Write                                                                                                       |
| -------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Analysis | `activity_by_app`, `query_run`                |                                                                                                             |
| Buckets  | `buckets_list`, `buckets_get`                 | `buckets_ensure`, `buckets_delete`                                                                          |
| Events   | `events_list`, `events_count`, `events_get`   | `events_insert`, `events_replace`, `events_heartbeat`, `events_delete`, `events_delete_many`                |
| Settings | `settings_list`, `settings_get`               | `settings_set`                                                                                              |
| Transfer | `buckets_export`, `export_all`                | `import_buckets`                                                                                            |
| Server   | `server_info`                                 |                                                                                                             |

## Reaching ActivityWatch

ActivityWatch has no login by default and listens on `localhost` only. It then also
rejects requests whose `Host` header is not `localhost`.

- **Same machine:** run the container with `network_mode: host` (remove `ports` in
  `compose.yaml`) and enter `http://localhost:5600` as the ActivityWatch URL.
  With host networking the server listens on all interfaces, so restrict port
  3000 with a firewall or reverse proxy.
- **Another machine:** connect through a VPN or tunnel. Never expose ActivityWatch
  itself to an untrusted network.

Request bodies are limited to 1 MB; import larger exports directly into ActivityWatch.
Exports are usually too large for an MCP answer, use the REST API for them.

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
| `ALLOWED_TARGETS`     | Only these servers can be chosen, comma separated           |
| `TRUST_PROXY`         | Number of reverse proxies in front of the server            |
| `PORT`                | Default `3000`                                              |

### Allowed servers, no access password

`ALLOWED_TARGETS=https://one.example.com,https://two.example.com` limits the servers a
client can connect to; this also applies to request headers and older tokens. The
consent page offers them as a choice and asks for no access password: whoever holds
valid credentials of the chosen server may connect. The login is refused if that server
also accepts a random secret. `POST /api/v1/token` still needs `TOKEN_MASTER_SECRET`.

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
`claude mcp add --transport http activitywatch-server https://<your-host>/mcp`.
The client opens the consent page. Enter the access password and the service
credentials, choose the permissions, done. The credentials are checked against the
service first and then stored only inside
the encrypted tokens held by the client; the server has no database.

## REST

```bash
curl -X POST https://<your-host>/api/v1/token -H 'Content-Type: application/json' -d '{
  "masterSecret": "...",
  "scopes": ["activitywatch:read"],
  "credentials": { "baseUrl": "http://localhost:5600" }
}'
```

Send the result as `Authorization: Bearer <token>`. Credentials can also be sent
per request as `x-activitywatch-base-url` / `x-activitywatch-api-key` headers, which override the token.

## Limits

- Access tokens of the OAuth flow live 1 hour, a grant 90 days. After that the
  client has to authorize again.
- Single use of codes and refresh tokens is tracked in memory: run one instance.
- Individual tokens cannot be revoked. Changing `JWT_SECRET` revokes all of them.
