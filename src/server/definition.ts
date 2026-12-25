import { z } from 'zod';

export type Access = 'read' | 'write';
export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

/** `'*'` returns results of a free shape unchanged; use it only if no fields are known. */
export type DefaultFields = readonly string[] | '*';

/** One capability of the library. It is exposed as a REST route and as an MCP tool. */
export type Operation<Service> = {
  /** MCP tool name, snake_case. */
  name: string;
  description: string;
  method: HttpMethod;
  /** Express path below `/api/v1`, e.g. `/items/:id`. */
  path: string;
  access: Access;
  input: z.ZodObject;
  defaultFields: DefaultFields;
  execute: (service: Service, rawInput: unknown) => Promise<object | undefined>;
};

export type CredentialField = {
  label: string;
  /** Renders a password input. */
  secret: boolean;
  /** Decides where requests are sent, e.g. a URL or host name. */
  target: boolean;
};

/** Everything that differs between two generated servers. */
export type ServiceDefinition<Credentials extends Record<string, unknown>, Service> = {
  /** Used as scope prefix and header prefix, e.g. `nextcloud`. */
  name: string;
  title: string;
  credentialsSchema: z.ZodType<Credentials>;
  credentialFields: Record<keyof Credentials & string, CredentialField>;
  createService: (credentials: Credentials) => Service;
  /**
   * Called before the consent page issues a code. Must fail for wrong credentials, so
   * call something the upstream service only answers when authenticated.
   */
  verifyCredentials: (service: Service) => Promise<unknown>;
  operations: readonly Operation<Service>[];
};

class InvalidInputError extends Error {
  public readonly status = 400;
}

/** Statuses of the library that describe the caller's request and are passed on. */
const CALLER_STATUSES = [400, 404, 409, 422];

/** E.g. an upstream 401 must not look like an invalid token of this server. */
class UpstreamError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : 'Upstream request failed', { cause });
    const status = (cause as { status?: number }).status ?? 502;
    this.status = CALLER_STATUSES.includes(status) ? status : 502;
  }

  public readonly status: number;
}

export function describeDefaultFields(fields: DefaultFields): string {
  return fields === '*' ? 'all' : fields.join(', ');
}

export function formatIssues(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
}

type ItemOf<Result> = Result extends readonly (infer Item)[] ? Item : Result;

export function defineOperation<
  Service,
  Input extends z.ZodObject,
  Result extends object | undefined,
>(spec: {
  name: string;
  description: string;
  method: HttpMethod;
  path: string;
  access: Access;
  input: Input;
  run: (service: Service, input: z.output<Input>) => Promise<Result>;
  defaultFields: readonly (keyof ItemOf<NonNullable<Result>> & string)[] | '*';
}): Operation<Service> {
  const { run, ...operation } = spec;
  return {
    ...operation,
    execute: async (service, rawInput): Promise<object | undefined> => {
      const parsed = spec.input.safeParse(rawInput);
      if (!parsed.success) throw new InvalidInputError(formatIssues(parsed.error));
      try {
        return await run(service, parsed.data);
      } catch (error) {
        throw new UpstreamError(error);
      }
    },
  };
}

export function pathParameters(path: string): string[] {
  return [...path.matchAll(/:(\w+)/g)].map((match) => String(match[1]));
}

export function scopeFor(serviceName: string, access: Access): string {
  return `${serviceName}:${access}`;
}

export function availableScopes<C extends Record<string, unknown>, S>(
  definition: ServiceDefinition<C, S>,
): string[] {
  return [
    ...new Set(definition.operations.map((op) => scopeFor(definition.name, op.access))),
  ].sort();
}

/**
 * Forces the operator's values into every set of credentials, wherever it comes from:
 * consent form, request headers or a token issued earlier.
 */
export function withFixedCredentials<C extends Record<string, unknown>, S>(
  definition: ServiceDefinition<C, S>,
  fixed: Record<string, string>,
): ServiceDefinition<C, S> {
  for (const name of Object.keys(fixed)) {
    const field = (definition.credentialFields as Partial<Record<string, CredentialField>>)[name];
    if (field === undefined) throw new Error(`FIXED_CREDENTIALS: unknown field "${name}"`);
    // A secret set by the operator would let every visitor use it.
    if (field.secret) throw new Error(`FIXED_CREDENTIALS: "${name}" is secret and cannot be fixed`);
  }
  if (Object.keys(fixed).length === 0) return definition;
  return {
    ...definition,
    credentialsSchema: z.preprocess(
      (input) => (typeof input === 'object' && input !== null ? { ...input, ...fixed } : input),
      definition.credentialsSchema,
    ),
  };
}

/** True if no client can choose where requests go. The upstream then authenticates users. */
export function isPasswordless<C extends Record<string, unknown>, S>(
  definition: ServiceDefinition<C, S>,
  fixed: Record<string, string>,
): boolean {
  const targets = Object.entries<CredentialField>(definition.credentialFields).filter(
    ([, field]) => field.target,
  );
  return targets.length > 0 && targets.every(([name]) => Object.hasOwn(fixed, name));
}

/** Fails at startup instead of producing a broken REST route or MCP tool. */
export function assertValidDefinition<C extends Record<string, unknown>, S>(
  definition: ServiceDefinition<C, S>,
): void {
  const names = new Set<string>();
  const routes = new Set<string>();
  for (const operation of definition.operations) {
    const route = `${operation.method} ${operation.path}`;
    if (names.has(operation.name)) throw new Error(`Duplicate operation name: ${operation.name}`);
    if (routes.has(route)) throw new Error(`Duplicate route: ${route}`);
    names.add(operation.name);
    routes.add(route);
    if (operation.defaultFields.length === 0) {
      throw new Error(`${operation.name}: defaultFields must not be empty`);
    }
    if ('fields' in operation.input.shape) {
      throw new Error(`${operation.name}: "fields" is a reserved input name`);
    }
    for (const parameter of pathParameters(operation.path)) {
      if (!(parameter in operation.input.shape)) {
        throw new Error(`${operation.name}: path parameter "${parameter}" is missing in input`);
      }
    }
  }
}
