import { Router, type Request, type Response } from 'express';
import { readAuth } from './auth/bearer.js';
import { formatIssues, scopeFor, type ServiceDefinition } from './definition.js';
import { parseFieldsParam, selectFields } from './fields.js';

export function credentialHeader(serviceName: string, field: string): string {
  return `x-${serviceName}-${field.replaceAll(/[A-Z]/g, (c) => `-${c}`)}`.toLowerCase();
}

/** Credential headers override the token and must then be complete. */
function headerCredentials<C extends Record<string, unknown>, S>(
  definition: ServiceDefinition<C, S>,
  req: Request,
): Record<string, unknown> | undefined {
  const entries = Object.keys(definition.credentialFields).flatMap((field) => {
    const value = req.headers[credentialHeader(definition.name, field)];
    return typeof value === 'string' ? [[field, value] as const] : [];
  });
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/** Static segments win over parameters, so `/items/count` is not read as `/items/:id`. */
function precedence(path: string): string {
  return path
    .split('/')
    .map((segment) => (segment.startsWith(':') ? '1' : '0'))
    .join('');
}

export function createRestRouter<C extends Record<string, unknown>, S>(
  definition: ServiceDefinition<C, S>,
): Router {
  const router = Router();

  const operations = [...definition.operations].sort((a, b) =>
    precedence(a.path).localeCompare(precedence(b.path)),
  );

  for (const operation of operations) {
    const scope = scopeFor(definition.name, operation.access);
    router[operation.method](operation.path, async (req: Request, res: Response) => {
      const auth = readAuth(res);
      if (!auth.scopes.includes(scope)) {
        res.status(403).json({ error: `Missing required scope: ${scope}` });
        return;
      }
      const credentials = definition.credentialsSchema.safeParse(
        headerCredentials(definition, req) ?? auth.credentials ?? {},
      );
      if (!credentials.success) {
        res.status(400).json({
          error: `Missing or invalid credentials: ${formatIssues(credentials.error)}`,
        });
        return;
      }
      const { fields, ...query } = req.query;
      const result = await operation.execute(definition.createService(credentials.data), {
        ...query,
        ...(req.body as object | undefined),
        ...req.params,
      });
      if (result === undefined) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      const selected = selectFields(result, parseFieldsParam(fields), operation.defaultFields);
      res.json(Array.isArray(selected) ? { items: selected as unknown[] } : selected);
    });
  }

  return router;
}
