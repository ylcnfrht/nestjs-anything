// ported from: gqlparser (gqlerror, validator/vars.go), which words the legacy app's GraphQL errors
import { type ASTNode, type DocumentNode, type FragmentDefinitionNode, type GraphQLError, type GraphQLSchema, Kind, type OperationDefinitionNode, type SelectionSetNode, getLocation, isNonNullType, specifiedRules, typeFromAST, validate, visit } from 'graphql';

export interface LegacyError {
  message: string;
  path?: readonly (string | number)[];
  locations?: readonly { line: number; column: number }[];
  extensions?: Record<string, unknown>;
}

export const parseError = (e: GraphQLError): LegacyError => ({
  message: e.message.replace(/^Syntax Error: /, '').replace(/\.$/, ''),
  locations: e.locations,
  extensions: { code: 'GRAPHQL_PARSE_FAILED' },
});

// The checks and their words are graphql-js's; which errors come, in what order and how often, is gqlparser's: rules in
// alphabetical order at every node, children first, and a fragment is walked where it is spread and again on its own.
const RULES = [...specifiedRules].sort((a, b) => (a.name < b.name ? -1 : 1));
export function validationErrors(schema: GraphQLSchema, document: DocumentNode): LegacyError[] {
  const found = RULES.flatMap((rule) => validate(schema, document, [rule]));
  if (!found.length) return [];
  const out: LegacyError[] = [];
  const reported = new Set<GraphQLError>();
  // Reports the errors found on these nodes, located at `at` (an argument's error is reported on its field).
  const report = (nodes: (ASTNode | undefined)[], at?: ASTNode) => {
    for (const e of found) {
      const node = e.nodes?.[0];
      if (!node || !nodes.includes(node)) continue;
      reported.add(e);
      const loc = (at ?? node).loc!;
      out.push({ message: e.message, locations: [getLocation(loc.source, loc.start)], extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } });
    }
  };
  const within = (node: ASTNode) => {
    const nodes: ASTNode[] = [];
    visit(node, { enter: (n) => void nodes.push(n) });
    return nodes;
  };
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const d of document.definitions) if (d.kind === Kind.FRAGMENT_DEFINITION && !fragments.has(d.name.value)) fragments.set(d.name.value, d);
  const walk = (set: SelectionSetNode, spread: Set<string>) => {
    for (const s of set.selections) {
      if (s.kind === Kind.FIELD) {
        for (const a of s.arguments ?? []) report(within(a.value));
        for (const d of s.directives ?? []) report(within(d));
        if (s.selectionSet) walk(s.selectionSet, spread);
        report([s, s.name, ...(s.arguments ?? [])], s);
      } else if (s.kind === Kind.INLINE_FRAGMENT) {
        walk(s.selectionSet, spread);
        report([s, s.typeCondition]);
      } else {
        const fragment = fragments.get(s.name.value);
        if (fragment && !spread.has(s.name.value)) walk(fragment.selectionSet, spread.add(s.name.value));
        report([s, s.name]);
      }
    }
  };
  for (const d of document.definitions)
    if (d.kind === Kind.OPERATION_DEFINITION) {
      for (const v of d.variableDefinitions ?? []) report(within(v).slice(1));
      for (const x of d.directives ?? []) report(within(x));
      walk(d.selectionSet, new Set());
      report([d, ...(d.variableDefinitions ?? [])]);
    }
  for (const d of document.definitions)
    if (d.kind === Kind.FRAGMENT_DEFINITION) {
      walk(d.selectionSet, new Set());
      report([d, d.name, d.typeCondition]);
    }
  for (const e of found) if (!reported.has(e)) report([e.nodes?.[0]]);
  return out;
}

export const resolverError = (e: GraphQLError): LegacyError => ({ message: e.message, ...(e.path ? { path: e.path } : {}) });

// Numbers are not here: Go decodes them as json.Number, a string type, so the legacy app takes them for a String (readParams).
const goKind = (v: unknown) => (typeof v === 'boolean' ? 'bool' : Array.isArray(v) ? 'slice' : typeof v === 'object' ? 'map' : 'string');

// This schema's variables are scalars only: String arguments.
export function variableError(schema: GraphQLSchema, operation: OperationDefinitionNode, values: Record<string, unknown>): LegacyError | null {
  for (const v of operation.variableDefinitions ?? []) {
    const name = v.variable.name.value;
    const type = typeFromAST(schema, v.type as never);
    const fail = (message: string): LegacyError => ({ message, path: ['variable', name], extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } });
    const value = values[name];
    if (value === undefined) {
      if (isNonNullType(type) && !v.defaultValue) return fail('must be defined');
    } else if (value === null) {
      if (isNonNullType(type)) return fail('cannot be null');
    } else if (typeof value !== 'string' && String(type).replace('!', '') === 'String') return fail(`cannot use ${goKind(value)} as String`);
  }
  return null;
}
