import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer, type AuthInfo } from '@modelcontextprotocol/server';
import type { Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { readAuth } from './auth/bearer.js';
import { describeDefaultFields, scopeFor, type ServiceDefinition } from './definition.js';
import { toToolText } from './fields.js';

/** Larger answers would flood the model's context window. */
const MAX_RESPONSE_CHARS = 50_000;

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

function text(value: string, isError = false): ToolResult {
  return { content: [{ type: 'text', text: value }], isError };
}

/** Only tools allowed by the token are registered, which also keeps the tool list small. */
function createServer<C extends Record<string, unknown>, S>(
  definition: ServiceDefinition<C, S>,
  authInfo: AuthInfo | undefined,
): McpServer {
  const server = new McpServer({
    name: `${definition.name}-server`,
    version: process.env['APP_VERSION'] ?? 'dev',
  });
  const operations = definition.operations.filter(
    (op) => authInfo?.scopes.includes(scopeFor(definition.name, op.access)) === true,
  );

  for (const operation of operations) {
    server.registerTool(
      operation.name,
      {
        description: operation.description,
        inputSchema: operation.input.extend({
          fields: z
            .array(z.string())
            .optional()
            .describe(
              `Fields to return. Default: ${describeDefaultFields(operation.defaultFields)}`,
            ),
        }),
        annotations: { readOnlyHint: operation.access === 'read' },
      },
      async (args: Record<string, unknown>): Promise<ToolResult> => {
        const credentials = definition.credentialsSchema.safeParse(
          authInfo?.extra?.['credentials'] ?? {},
        );
        if (!credentials.success) {
          return text('The token holds no valid credentials. Reconnect this server.', true);
        }
        const { fields, ...input } = args;
        const result = await operation.execute(definition.createService(credentials.data), input);
        if (result === undefined) return text('Not found', true);
        const answer = toToolText(result, fields as string[] | undefined, operation.defaultFields);
        if (answer.length > MAX_RESPONSE_CHARS) {
          return text(
            `Response too large (${String(answer.length)} characters). Narrow it with fields, ` +
              'a limit or a time range, or use the REST API.',
            true,
          );
        }
        return text(answer);
      },
    );
  }

  return server;
}

/** Stateless Streamable HTTP: a fresh server per request, built for the caller's token. */
export function createMcpRequestHandler<C extends Record<string, unknown>, S>(
  definition: ServiceDefinition<C, S>,
): RequestHandler {
  const handler = toNodeHandler(createMcpHandler((ctx) => createServer(definition, ctx.authInfo)));
  return async (req: Request, res: Response): Promise<void> => {
    const { token, scopes, credentials } = readAuth(res);
    const authInfo: AuthInfo = { token, clientId: 'token', scopes, extra: { credentials } };
    await handler(Object.assign(req, { auth: authInfo }), res, req.body);
  };
}
