// ported from: generated.go and the gqlgen executor it runs on
// One GraphQL operation, whichever transport it came over: parse, validate, coerce variables, run. Answers have the
// legacy key order (errors before data) and gqlgen's error objects.
import { type DocumentNode, type ExecutionResult, GraphQLError, GraphQLFloat, GraphQLInt, GraphQLSchema, type OperationDefinitionNode, execute, getOperationAST, parse, subscribe } from 'graphql';
import { type LegacyError, parseError, resolverError, validationErrors, variableError } from './legacy-errors';

export interface Params {
  query?: string;
  operationName?: string | null;
  variables?: Record<string, unknown> | null;
}
export interface Answer {
  errors?: LegacyError[];
  data: unknown;
}

export class Engine {
  private readonly schema: GraphQLSchema;

  constructor(schema: GraphQLSchema) {
    // gqlparser knows every built-in scalar; graphql-js only the ones the schema uses.
    const config = schema.toConfig();
    this.schema = new GraphQLSchema({ ...config, types: [...config.types, GraphQLInt, GraphQLFloat] });
  }

  // Refused before it runs (errors), or an operation ready to run.
  prepare(p: Params): { errors: LegacyError[] } | { document: DocumentNode; operation: OperationDefinitionNode } {
    let document: DocumentNode;
    if (!p.query) return { errors: [{ message: 'no operation provided', extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] };
    try {
      document = parse(p.query);
    } catch (err) {
      return { errors: [parseError(err as GraphQLError)] };
    }
    const invalid = validationErrors(this.schema, document);
    if (invalid.length) return { errors: invalid };
    const operation = getOperationAST(document, p.operationName || undefined);
    if (!operation) return { errors: [{ message: `operation ${p.operationName ?? ''} not found`, extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] };
    const variable = variableError(this.schema, operation, p.variables ?? {});
    return variable ? { errors: [variable] } : { document, operation };
  }

  // Every answer of the operation: one for a query or mutation, one per event for a subscription.
  async *run(p: Params, ready: { document: DocumentNode; operation: OperationDefinitionNode }, signal?: AbortSignal): AsyncGenerator<Answer> {
    const args = { schema: this.schema, document: ready.document, operationName: p.operationName || undefined, variableValues: p.variables ?? {}, contextValue: {} };
    if (ready.operation.operation !== 'subscription') return yield answer(await execute(args));
    const events = await subscribe(args);
    if (!(Symbol.asyncIterator in events)) return yield answer(events);
    const end = () => void events.return?.(undefined);
    signal?.addEventListener('abort', end, { once: true });
    if (signal?.aborted) end();
    try {
      for await (const e of events) yield answer(e);
    } finally {
      signal?.removeEventListener('abort', end);
    }
  }
}

// Numbers in variables stay text, as Go's json.Number: the legacy app accepts 5 or 1.50 where the schema says String.
export const numbersAsText = (_key: string, value: unknown, context?: { source?: string }) => (typeof value === 'number' ? (context?.source ?? String(value)) : value);

const answer = (r: ExecutionResult): Answer => ({ ...(r.errors?.length ? { errors: r.errors.map(resolverError) } : {}), data: r.data ?? null });
export const refused = (errors: LegacyError[]): Answer => ({ errors, data: null });

// encoding/json escapes these in strings.
export const goJson = (v: unknown) => JSON.stringify(v).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
