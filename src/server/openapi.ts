import type { OpenAPIV3 } from 'openapi-types';
import { z } from 'zod';
import {
  availableScopes,
  describeDefaultFields,
  pathParameters,
  scopeFor,
  type Operation,
  type ServiceDefinition,
} from './definition.js';
import { credentialHeader } from './rest-router.js';

type ObjectSchema = { properties?: Record<string, OpenAPIV3.SchemaObject>; required?: string[] };

function jsonSchema(schema: z.ZodType): ObjectSchema {
  return z.toJSONSchema(schema, { target: 'openapi-3.0', io: 'input' }) as ObjectSchema;
}

function operationObject<S>(
  operation: Operation<S>,
  scope: string,
  headers: OpenAPIV3.ParameterObject[],
): OpenAPIV3.OperationObject {
  const { properties = {}, required = [] } = jsonSchema(operation.input);
  const inPath = pathParameters(operation.path);
  const usesBody = !['get', 'delete'].includes(operation.method);
  const names = Object.keys(properties);
  const parameters: OpenAPIV3.ParameterObject[] = names
    .filter((name) => inPath.includes(name) || !usesBody)
    .map((name) => ({
      name,
      in: inPath.includes(name) ? 'path' : 'query',
      required: inPath.includes(name) || required.includes(name),
      schema: properties[name],
    }));
  const bodyNames = names.filter((name) => usesBody && !inPath.includes(name));

  return {
    operationId: operation.name,
    summary: operation.description,
    description: `Requires scope \`${scope}\`.`,
    parameters: [
      ...parameters,
      {
        name: 'fields',
        in: 'query',
        required: false,
        schema: { type: 'string' },
        description: `Comma-separated fields. Default: ${describeDefaultFields(operation.defaultFields)}`,
      },
      ...headers,
    ],
    ...(bodyNames.length > 0 && {
      requestBody: {
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: Object.fromEntries(bodyNames.map((name) => [name, properties[name]])),
              required: required.filter((name) => bodyNames.includes(name)),
            },
          },
        },
      },
    }),
    responses: {
      200: { description: 'Success' },
      400: { description: 'Invalid input or missing credentials' },
      401: { description: 'Missing or invalid token' },
      403: { description: `Missing scope: ${scope}` },
      404: { description: 'Not found' },
    },
  };
}

export function createOpenApiSpec<C extends Record<string, unknown>, S>(
  definition: ServiceDefinition<C, S>,
  basePath: string,
): OpenAPIV3.Document {
  const headers: OpenAPIV3.ParameterObject[] = Object.keys(definition.credentialFields).map(
    (field) => ({
      name: credentialHeader(definition.name, field),
      in: 'header',
      required: false,
      schema: { type: 'string' },
      description: 'Overrides the credentials embedded in the token',
    }),
  );
  const paths: OpenAPIV3.PathsObject = {
    '/token': {
      post: {
        summary: 'Issue an encrypted API token',
        security: [],
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['masterSecret', 'scopes'],
                properties: {
                  masterSecret: { type: 'string' },
                  scopes: {
                    type: 'array',
                    items: { type: 'string', enum: availableScopes(definition) },
                  },
                  sub: { type: 'string', default: 'api-client' },
                  expiresInDays: { type: 'integer', default: 90, maximum: 365 },
                  credentials: jsonSchema(definition.credentialsSchema) as OpenAPIV3.SchemaObject,
                },
              },
            },
          },
        },
        responses: { 200: { description: 'Token' }, 401: { description: 'Wrong master secret' } },
      },
    },
  };

  for (const operation of definition.operations) {
    const path = operation.path.replaceAll(/:(\w+)/g, '{$1}');
    paths[path] = {
      ...paths[path],
      [operation.method]: operationObject(
        operation,
        scopeFor(definition.name, operation.access),
        headers,
      ),
    };
  }

  return {
    openapi: '3.0.3',
    info: { title: definition.title, version: process.env['APP_VERSION'] ?? 'dev' },
    servers: [{ url: `${basePath}/api/v1` }],
    components: { securitySchemes: { BearerAuth: { type: 'http', scheme: 'bearer' } } },
    security: [{ BearerAuth: [] }],
    paths,
  };
}
