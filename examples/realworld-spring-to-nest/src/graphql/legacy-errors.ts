// ported from: src/main/java/io/spring/graphql/exception/GraphQLCustomizeExceptionHandler.java (and the error
// output of the legacy GraphQL engine, graphql-java under Netflix DGS)
// The legacy API's GraphQL errors, in its shape and wording:
// - resolver errors: { message, locations: [], path, extensions: { errorType } }; an exception the legacy handler
//   does not know is written "<java class>: <message>" with errorType INTERNAL;
// - syntax and validation errors: { message, locations, extensions: { classification } } in graphql-java's words;
// - variables that do not fit their type: { message, extensions: { classification } }, no locations.
// graphql-js (under Apollo) finds the same problems; this file only rewords them, in one place.
import { GraphQLError, type GraphQLFormattedError, parse, type DocumentNode, type ASTNode, Kind, type GraphQLSchema, type GraphQLInputType, typeFromAST, isNonNullType, isListType, isInputObjectType, GraphQLString, GraphQLID } from 'graphql';
import { hashKeyOrder } from '../common/text';

// An error a resolver raises in the legacy format. extensions come first or last as the legacy map orders them.
export class LegacyGraphQLError extends Error {
  constructor(
    message: string,
    readonly errorType: 'INTERNAL' | 'UNAUTHENTICATED' | 'BAD_REQUEST',
    readonly fields: Record<string, string[]> = {},
  ) {
    super(message);
  }
}
// An exception the legacy handler does not map: DGS writes its class name and message (Java's "null" when none).
export const javaError = (javaClass: string, message: string | null = null) => new LegacyGraphQLError(`${javaClass}: ${message ?? 'null'}`, 'INTERNAL');
export const Legacy = {
  notFound: () => javaError('io.spring.api.exception.ResourceNotFoundException'),
  noAuthorization: () => javaError('io.spring.api.exception.NoAuthorizationException'),
  authentication: () => javaError('io.spring.graphql.exception.AuthenticationException'),
  invalidLogin: () => new LegacyGraphQLError('invalid email or password', 'UNAUTHENTICATED'),
  // Bean Validation on a service call: "<method>.<param>.<field>: <message>, ..." and the messages by field.
  // Both orders come from java.util.HashMap/HashSet; the extensions map is copied once more with errorType added.
  constraint: (prefix: string, errors: [string, string][]) => {
    const byField: Record<string, string[]> = {};
    for (const [f, m] of errors) (byField[f] ??= []).push(m);
    const fields = hashKeyOrder(Object.keys(byField));
    return new LegacyGraphQLError(fields.flatMap((f) => byField[f].map((m) => `${prefix}.${f}: ${m}`)).join(', '), 'BAD_REQUEST', Object.fromEntries(fields.map((f) => [f, byField[f]])));
  },
};

// java.util.HashMap(Map) sizes its table from the source map, so the copy with errorType iterates in this order.
function copiedMapOrder(keys: string[]) {
  let cap = 1;
  while (cap < Math.floor(keys.length / 0.75) + 1) cap *= 2;
  return hashKeyOrder(keys, cap);
}

// Apollo's formatError: resolver errors in the legacy shape; the rest is reworded in the plugin below, which also
// sees the query and the variables.
export function formatError(formatted: GraphQLFormattedError, error: unknown): GraphQLFormattedError {
  const original = error instanceof GraphQLError ? error.originalError : undefined;
  if (original instanceof LegacyGraphQLError) {
    const ext: Record<string, unknown> = { ...original.fields, errorType: original.errorType };
    const extensions = Object.fromEntries(copiedMapOrder(Object.keys(ext)).map((k) => [k, ext[k]]));
    return { message: original.message, locations: [], path: formatted.path, extensions } as GraphQLFormattedError;
  }
  if (formatted.path) {
    // Anything else thrown in a resolver: an unexpected exception (DGS: INTERNAL with the exception's text).
    return { message: `java.lang.RuntimeException: ${formatted.message}`, locations: [], path: formatted.path, extensions: { errorType: 'INTERNAL' } } as GraphQLFormattedError;
  }
  return { message: formatted.message, ...(formatted.locations ? { locations: formatted.locations } : {}), extensions: { code: formatted.extensions?.code } };
}

// ---------- graphql-java's wording ----------
// Columns count code points, as graphql-java's lexer does (graphql-js counts UTF-16 units: an emoji is two).
const lineCol = (src: string, offset: number) => {
  const before = src.slice(0, offset).split(/\r\n|\r|\n/);
  return { line: before.length, column: [...before[before.length - 1]].length + 1 };
};
const offsetOf = (src: string, loc: { line: number; column: number }) => {
  const lines = src.split(/(?<=\r\n|\r|\n)/);
  return lines.slice(0, loc.line - 1).join('').length + loc.column - 1;
};
// The same for a column lineCol wrote.
const offsetOfCodePoint = (src: string, loc: { line: number; column: number }) => {
  const line = src.split(/(?<=\r\n|\r|\n)/)[loc.line - 1] ?? '';
  return offsetOf(src, { line: loc.line, column: [...line].slice(0, loc.column - 1).join('').length + 1 });
};
// graphql-java's query path of the node at `offset`: field names from the operation down to it ("article/author").
function queryPath(doc: DocumentNode, offset: number): string[] {
  const path: string[] = [];
  const walk = (node: any): void => {
    for (const sel of node?.selectionSet?.selections ?? []) {
      if (!sel.loc || offset < sel.loc.start || offset >= sel.loc.end) continue;
      if (sel.kind === Kind.FIELD) path.push(sel.name.value);
      if (sel.kind === Kind.FRAGMENT_SPREAD) return;
      return walk(sel);
    }
  };
  for (const def of doc.definitions) {
    if (!def.loc || offset < def.loc.start || offset >= def.loc.end) continue;
    if (def.kind === Kind.FRAGMENT_DEFINITION) path.push(def.name.value); // paths in a fragment start with its name
    walk(def);
  }
  return path;
}
// The argument whose value sits at `offset`.
function argumentAt(doc: DocumentNode, offset: number): { name: string; loc: number; value: any } | null {
  let found: any = null;
  const visit = (n: any) => {
    if (!n || typeof n !== 'object' || found) return;
    if (n.kind === Kind.ARGUMENT && n.value?.loc?.start === offset) found = n;
    for (const k of Object.keys(n)) if (k !== 'loc') (Array.isArray(n[k]) ? n[k].forEach(visit) : typeof n[k] === 'object' && visit(n[k]));
  };
  visit(doc);
  return found && { name: found.name.value, loc: found.loc.start, value: found.value };
}
// graphql-java's AST toString of a literal value.
function astValue(v: any): string {
  switch (v.kind) {
    case Kind.STRING:
      return `StringValue{value='${v.value}'}`;
    case Kind.INT:
      return `IntValue{value=${v.value}}`;
    case Kind.FLOAT:
      return `FloatValue{value=${v.value}}`;
    case Kind.BOOLEAN:
      return `BooleanValue{value=${v.value}}`;
    case Kind.ENUM:
      return `EnumValue{name='${v.value}'}`;
    case Kind.NULL:
      return 'NullValue{}';
    default:
      return String(v.kind);
  }
}
const AST_TYPE: Record<string, string> = { Int: 'IntValue', Float: 'FloatValue', String: 'StringValue', ID: 'StringValue', Boolean: 'BooleanValue' };
// The Java class Jackson gives a JSON value (what graphql-java names in "but was ...").
function javaType(v: unknown): string {
  if (typeof v === 'string') return 'String';
  if (typeof v === 'boolean') return 'Boolean';
  if (typeof v === 'number') {
    if (!Number.isInteger(v)) return 'Double';
    if (v >= -(2 ** 31) && v < 2 ** 31) return 'Integer';
    return Number.isSafeInteger(v) || Math.abs(v) < 2 ** 63 ? 'Long' : 'BigInteger';
  }
  if (Array.isArray(v)) return 'ArrayList';
  return v && typeof v === 'object' ? 'LinkedHashMap' : 'null';
}

type Out = GraphQLFormattedError & { extensions?: Record<string, unknown> };
const validation = (message: string, src: string, offset: number | null): Out => ({ message, ...(offset == null ? {} : { locations: [lineCol(src, offset)] }), extensions: { classification: 'ValidationError' } });

// One graphql-js syntax/validation/variable error -> graphql-java's.
export function legacyWording(e: Out, src: string, variables: Record<string, unknown> = {}): Out {
  const code = e.extensions?.code;
  const loc = e.locations?.[e.locations.length - 1];
  const at = loc ? offsetOf(src, loc) : null;
  if (code === 'GRAPHQL_PARSE_FAILED') {
    // "Syntax Error: Expected Name, found <EOF>." -> the offending token as ANTLR prints it
    const tok = e.message.match(/found (.+)\.$/)?.[1] ?? e.message.match(/Unexpected (.+)\.$/)?.[1] ?? '<EOF>';
    const text = tok === '<EOF>' ? '<EOF>' : (tok.match(/"(.*)"$/)?.[1] ?? tok);
    const where = at == null ? { line: 1, column: 1 } : lineCol(src, at);
    return { message: `Invalid Syntax : offending token '${text}' at line ${where.line} column ${where.column}`, locations: [where], extensions: { classification: 'InvalidSyntax' } };
  }
  if (code === 'GRAPHQL_VALIDATION_FAILED' && at != null) {
    let doc: DocumentNode | null = null;
    try {
      doc = parse(src);
    } catch {}
    // " @ 'article/author'", or nothing at the top of the operation
    const suffix = (path: string[]) => (path.length ? ` @ '${path.join('/')}'` : '');
    const where = (offset: number) => (doc ? suffix(queryPath(doc, offset)) : '');
    let m: RegExpMatchArray | null;
    if ((m = e.message.match(/^Cannot query field "(\w+)" on type "(\w+)"\./))) return validation(`Validation error of type FieldUndefined: Field '${m[1]}' in type '${m[2]}' is undefined${where(at)}`, src, at);
    if ((m = e.message.match(/^Field "(\w+)" of type "(.+?)" must have a selection of subfields/))) return validation(`Validation error of type SubSelectionRequired: Sub selection required for type ${m[2]} of field ${m[1]}${where(at)}`, src, at);
    if ((m = e.message.match(/^Field "(\w+)" argument "(\w+)" of type "(.+?)" is required, but it was not provided\./))) return validation(`Validation error of type MissingFieldArgument: Missing field argument ${m[2]}${where(at)}`, src, at);
    if ((m = e.message.match(/^Unknown argument "(\w+)" on field "\w+\.(\w+)"\./))) return validation(`Validation error of type UnknownArgument: Unknown field argument ${m[1]}${where(at)}`, src, at);
    if ((m = e.message.match(/^Variable "\$(\w+)" is not defined/))) {
      const used = offsetOf(src, e.locations![0]); // graphql-js names the use, then the operation
      return validation(`Validation error of type UndefinedVariable: Undefined variable ${m[1]}${where(used)}`, src, used);
    }
    if ((m = e.message.match(/^Variable "\$(\w+)" is never used/))) return validation(`Validation error of type UnusedVariable: Unused variable ${m[1]}`, src, at);
    // The field, fragment spread or directive that starts at or before `at` (graphql-js points at names or values).
    const start = (kind: string, name?: string) => {
      let best = -1;
      const visit = (n: any) => {
        if (!n || typeof n !== 'object') return;
        if (n.kind === kind && n.loc && n.loc.start <= at && at < n.loc.end && (!name || n.name?.value === name)) best = Math.max(best, n.loc.start);
        for (const k of Object.keys(n)) if (k !== 'loc') (Array.isArray(n[k]) ? n[k].forEach(visit) : typeof n[k] === 'object' && visit(n[k]));
      };
      visit(doc);
      return best < 0 ? at : best;
    };
    if ((m = e.message.match(/^Unknown fragment "(\w+)"\./))) return validation(`Validation error of type UndefinedFragment: Undefined fragment ${m[1]}${where(start(Kind.FRAGMENT_SPREAD, m[1]))}`, src, start(Kind.FRAGMENT_SPREAD, m[1]));
    if ((m = e.message.match(/^Fragment "(\w+)" is never used\./))) return validation(`Validation error of type UnusedFragment: Unused fragment ${m[1]}`, src, at);
    if ((m = e.message.match(/^Fragment "(\w+)" cannot be spread here as objects of type "(\w+)" can never be of type "(\w+)"\./)))
      return validation(`Validation error of type InvalidFragmentType: Fragment ${m[1]} cannot be spread here as objects of type ${m[2]} can never be of type ${m[3]}${where(start(Kind.FRAGMENT_SPREAD, m[1]))}`, src, start(Kind.FRAGMENT_SPREAD, m[1]));
    if ((m = e.message.match(/^Unknown directive "@(\w+)"\./))) return validation(`Validation error of type UnknownDirective: Unknown directive ${m[1]}${where(at)}`, src, at);
    if ((m = e.message.match(/^Unknown type "(\w+)"\./))) return validation(`Validation error of type UnknownType: Unknown type ${m[1]}`, src, at);
    if ((m = e.message.match(/^Field "(\w+)" must not have a selection since type "(.+?)" has no subfields\./))) {
      const f = start(Kind.FIELD, m[1]);
      return validation(`Validation error of type SubSelectionNotAllowed: Sub selection not allowed on leaf type ${m[2]} of field ${m[1]}${where(f)}`, src, f);
    }
    // shortcut: graphql-java checks list shapes and types first and names those conflicts in other words, and a
    // conflict between the subfields of two fields as "article/a"; only "different fields" and "differing arguments"
    // inside one selection are reworded. Add the others when a client's query needs them.
    if ((m = e.message.match(/^Fields "(\w+)" conflict because (?:"(\w+)" and "(\w+)" are different fields|they have differing arguments)/))) {
      const [o, o2] = (e.locations ?? []).map((l) => offsetOf(src, l));
      const home = doc && conflictAt(doc, o, o2);
      const why = m[2] ? `${m[2]} and ${m[3]} are different fields` : 'they have differing arguments';
      return { message: `Validation error of type FieldsConflict: ${[...(home?.below ?? []), m[1]].join('/')}: ${why}${suffix(home?.path ?? [])}`, locations: [...new Set(home?.order ?? [o, o2])].map((x) => lineCol(src, x)), extensions: { classification: 'ValidationError' } };
    }
    if ((m = e.message.match(/^There can be only one variable named "\$(\w+)"\./))) return validation(`Validation error of type DuplicateVariableName: There can be only one variable named '${m[1]}'`, src, at - 1); // the "$", not the name
    if ((m = e.message.match(/^Variable "\$(\w+)" of type "(.+?)" used in position expecting type "(.+?)"\./))) return validation(`Validation error of type VariableTypeMismatch: Variable type '${m[2]}' doesn't match expected type '${m[3]}'${where(at)}`, src, at);
    if ((m = e.message.match(/^(Int|Float|String|ID|Boolean) cannot represent/)) && doc) {
      const arg = argumentAt(doc, at);
      if (arg) {
        const want = m[1];
        const detail =
          arg.value.kind === Kind.INT && want === 'Int' ? `Expected value to be in the Integer range but it was '${arg.value.value}'` : `Expected AST type '${AST_TYPE[want]}' but was '${astValue(arg.value).split('{')[0]}'.`;
        return validation(`Validation error of type WrongType: argument '${arg.name}' with value '${astValue(arg.value)}' is not a valid '${want}' - ${detail}${where(arg.loc)}`, src, arg.loc);
      }
    }
    return validation(`Validation error: ${e.message}`, src, at);
  }
  if (code === 'BAD_USER_INPUT') {
    let m: RegExpMatchArray | null;
    if ((m = e.message.match(/^Variable "\$(\w+)" of (?:non-null|required) type "(.+?)" (?:must not be null|was not provided)\./)))
      return validation(`Variable '${m[1]}' has coerced Null value for NonNull type '${m[2]}'`, src, at);
    // Inside an input object: a missing or null required field (with an empty path), an unknown field.
    if ((m = e.message.match(/; Field "(\w+)" of required type "(.+?)" was not provided\./) ?? e.message.match(/^Variable "\$\w+" got invalid value null at "(?:[\w.[\]]*\.)?(\w+)"; Expected non-nullable type "(.+?)" not to be null\./)))
      return { message: `Field '${m[1]}' has coerced Null value for NonNull type '${m[2]}'`, path: [], extensions: { classification: 'ValidationError' } };
    if ((m = e.message.match(/; Field "(\w+)" is not defined by type "(\w+)"/)))
      return validation(`The variables input contains a field name '${m[1]}' that is not defined for input object type '${m[2]}' `, src, null);
    if ((m = e.message.match(/^Variable "\$(\w+)" got invalid value .*; (Int|Float|String|ID|Boolean) cannot represent/)))
      return validation(`invalid value : Expected type '${m[2]}' but was '${javaType(variables[m[1]])}'.`, src, null);
    return validation(e.message, src, null);
  }
  if (/^(Unknown operation named|Must provide operation name)/.test(e.message))
    return { message: e.message.replace(/"([^"]*)"/g, "'$1'"), extensions: { classification: 'ValidationError' } };
  return e;
}

// Known quirk, kept: graphql-java's String and ID accept JSON numbers (and String also booleans) as variables and
// use their text ({"slug": 5} looks for the slug "5"); graphql-js refuses them.
export function lenientScalars(type: GraphQLInputType | undefined, v: unknown): unknown {
  if (type == null || v == null) return v;
  if (isNonNullType(type)) return lenientScalars(type.ofType, v);
  if (isListType(type)) return Array.isArray(v) ? v.map((x) => lenientScalars(type.ofType, x)) : lenientScalars(type.ofType, v);
  if (isInputObjectType(type) && typeof v === 'object' && !Array.isArray(v)) {
    const fields = type.getFields();
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fields[k] ? lenientScalars(fields[k].type, x) : x]));
  }
  if (type === GraphQLString && (typeof v === 'number' || typeof v === 'boolean')) return String(v);
  if (type === GraphQLID && typeof v === 'number') return String(v);
  return v;
}

// Where graphql-java finds two conflicting fields: it checks selection sets from the inside out, seeing through
// fragments, and reports at the first one that reaches both. `path`: that set's query path; `below`: the fields from it
// down to the conflict (empty when the two are directly in it); `end`: where the set closes.
function conflictAt(doc: DocumentNode, a: number, b: number): { path: string[]; below: string[]; end: number; order: number[] } | null {
  const fragments = new Map(doc.definitions.flatMap((d) => (d.kind === Kind.FRAGMENT_DEFINITION ? [[d.name.value, d] as const] : [])));
  const fieldsTo = (set: any, offset: number, seen: string[] = []): string[] | null => {
    for (const s of set?.selections ?? []) {
      if (s.kind === Kind.FIELD && s.loc.start === offset) return [];
      const spread = s.kind === Kind.FRAGMENT_SPREAD ? s.name.value : null;
      if (spread && seen.includes(spread)) continue;
      const sub = fieldsTo(spread ? fragments.get(spread)?.selectionSet : s.selectionSet, offset, spread ? [...seen, spread] : seen);
      if (sub) return s.kind === Kind.FIELD ? [s.name.value, ...sub] : sub;
    }
    return null;
  };
  // Every field under a set, in reading order through fragments: the order the two locations are listed in.
  const fieldsIn = (set: any, seen: string[] = []): number[] =>
    (set?.selections ?? []).flatMap((s: any) => {
      if (s.kind === Kind.FRAGMENT_SPREAD) return seen.includes(s.name.value) ? [] : fieldsIn(fragments.get(s.name.value)?.selectionSet, [...seen, s.name.value]);
      return [...(s.kind === Kind.FIELD ? [s.loc.start] : []), ...fieldsIn(s.selectionSet, seen)];
    });
  const visit = (set: any, path: string[]): ReturnType<typeof conflictAt> => {
    for (const s of set?.selections ?? []) {
      const found = s.selectionSet && visit(s.selectionSet, s.kind === Kind.FIELD ? [...path, s.name.value] : path);
      if (found) return found;
    }
    const below = set && fieldsTo(set, a);
    return below && fieldsTo(set, b) ? { path, below, end: set.loc.end, order: fieldsIn(set).filter((o) => o === a || o === b) } : null;
  };
  for (const d of doc.definitions) {
    const found = 'selectionSet' in d ? visit(d.selectionSet, d.kind === Kind.FRAGMENT_DEFINITION ? [d.name.value] : []) : null;
    if (found) return found;
  }
  return null;
}

// Every way an operation reads the fragment field at `offset`: where the operation spreads it, and the query path down
// to it ("article/F/comments"). Undeclared variables are found while the operation is read, once per reading.
function readings(doc: DocumentNode, offset: number): { at: number; path: string[] }[] {
  const fragments = new Map(doc.definitions.flatMap((d) => (d.kind === Kind.FRAGMENT_DEFINITION ? [[d.name.value, d] as const] : [])));
  const read = (set: any, path: string[], at: number | null, seen: string[]): { at: number; path: string[] }[] =>
    (set?.selections ?? []).flatMap((x: any) => {
      if (x.kind === Kind.FRAGMENT_SPREAD) {
        const name = x.name.value;
        return seen.includes(name) ? [] : read(fragments.get(name)?.selectionSet, [...path, name], at ?? x.loc.start, [...seen, name]);
      }
      const here = x.kind === Kind.FIELD ? [...path, x.name.value] : path;
      const inside = read(x.selectionSet, here, at, seen);
      const own = x.kind === Kind.FIELD && at != null && offset >= x.loc.start && offset < (x.selectionSet?.loc.start ?? x.loc.end);
      return own ? [{ at, path: here }, ...inside] : inside;
    });
  return doc.definitions.flatMap((d) => (d.kind === Kind.OPERATION_DEFINITION ? read(d.selectionSet, [], null, []) : []));
}

// graphql-java's order: the document from top to bottom; a conflict is found on leaving its selection set, an unused
// variable on leaving its operation.
function inOrder(errors: Out[], src: string): Out[] {
  let doc: DocumentNode;
  try {
    doc = parse(src);
  } catch {
    return errors;
  }
  const at = (e: Out) => {
    if (!e.locations?.[0]) return Infinity;
    const [o, o2] = e.locations.map((l) => offsetOfCodePoint(src, l));
    if (/of type FieldsConflict/.test(e.message)) return (conflictAt(doc, o, o2)?.end ?? o) - 0.5;
    if (/of type UnusedFragment/.test(e.message)) return src.length + o; // after the whole document
    if (/of type UnusedVariable/.test(e.message)) return (doc.definitions.find((d) => o >= d.loc!.start && o < d.loc!.end)?.loc?.end ?? o) - 0.25;
    // the same field: its arguments are checked before its selection
    return /of type SubSelectionRequired/.test(e.message) ? o + 0.1 : o;
  };
  return errors
    .flatMap((e) => {
      const o = e.locations?.[0] && /of type UndefinedVariable/.test(e.message) ? offsetOfCodePoint(src, e.locations[0]) : null;
      const found = o == null ? [] : readings(doc, o);
      if (!found.length) return [{ e, at: at(e) }];
      return found.map((x) => ({ e: { ...e, message: e.message.replace(/ @ '.*'$/, ` @ '${x.path.join('/')}'`) }, at: x.at + o! / 1e7 }));
    })
    .sort((x, y) => x.at - y.at)
    .map((x) => x.e);
}
// Every answer: graphql-java's wording, its order (document order), HTTP 200 like the legacy endpoint, and
// "data": null when no operation could be picked.
// (typed by shape: @apollo/server's ESM and CJS typings do not mix)
export const legacyResponse = {
  async requestDidStart() {
    return {
      async didResolveOperation({ request, operation, schema }: { request: { variables?: Record<string, unknown> }; operation: any; schema: GraphQLSchema }) {
        const vars = request.variables;
        if (!vars || !operation?.variableDefinitions) return;
        const out = { ...vars };
        for (const d of operation.variableDefinitions) {
          const n = d.variable.name.value;
          if (n in out) out[n] = lenientScalars(typeFromAST(schema, d.type) as GraphQLInputType | undefined, out[n]);
        }
        request.variables = out;
      },
      async willSendResponse({ response, request }: { response: any; request: { query?: string; variables?: Record<string, unknown> } }) {
        response.http.status = 200;
        if (response.body.kind !== 'single') return;
        const r = response.body.singleResult as { errors?: Out[]; data?: unknown };
        if (!r.errors?.length || r.errors.every((e) => e.path)) return;
        const src = request.query ?? '';
        // Two fields whose subfields conflict: graphql-java names the subfields only, and those have their own error.
        const nested = (e: Out) => /^Fields "\w+" conflict because subfields/.test(e.message);
        if (r.errors.some((e) => !nested(e))) r.errors = r.errors.filter((e) => !nested(e));
        let errors = r.errors.map((e) => (e.path ? e : legacyWording(e, src, (request.variables ?? {}) as Record<string, unknown>)));
        // graphql-java stops at the first variable it cannot coerce (an unknown input field is found first);
        // graphql-js reports every one.
        if (r.errors.every((e) => e.extensions?.code === 'BAD_USER_INPUT')) errors = [errors.find((e) => /^The variables input contains/.test(e.message)) ?? errors[0]];
        if (errors.every((e) => !e.path)) errors = inOrder(errors, src);
        r.errors = errors;
        if (errors.some((e) => /^(Unknown operation named|Must provide operation name)/.test(e.message))) r.data = null;
      },
    };
  },
};

export type { ASTNode };
