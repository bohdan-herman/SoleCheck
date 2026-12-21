import { Validator, type OutputUnit } from '@cfworker/json-schema';
import { parse } from 'yaml';
import { z } from 'zod';
import specText from '../../../docs/api.yaml?raw';

/** docs/api.yaml, parsed once and checked for the parts the contract test reads. */
const Operation = z.looseObject({
  operationId: z.string(),
  'x-not-implemented-yet': z.string().optional(),
  responses: z.record(z.string(), z.unknown()),
});
const Spec = z.looseObject({
  paths: z.record(z.string(), z.record(z.string(), z.unknown())),
  components: z.looseObject({ schemas: z.record(z.string(), z.unknown()) }),
});

export const spec = Spec.parse(parse(specText));

export const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

export type SpecOperation = z.infer<typeof Operation> & { method: string; path: string };

export function specOperations(): SpecOperation[] {
  return Object.entries(spec.paths).flatMap(([path, item]) =>
    HTTP_METHODS.flatMap((method) =>
      item[method] === undefined ? [] : [{ ...Operation.parse(item[method]), method, path }],
    ),
  );
}

const SPEC_ID = 'https://solecheck.test/api.yaml';

/** RFC 6901: `~` and `/` inside a pointer segment. */
function escapePointer(segment: string): string {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}

const ResponseRef = z.object({ $ref: z.string().startsWith('#/components/responses/') });

/** JSON pointer to the JSON body schema of `method path → status`, following `components/responses` refs. */
export function responseSchemaPointer(method: string, path: string, status: number): string {
  const op = specOperations().find((o) => o.method === method && o.path === path);
  if (!op) throw new Error(`${method.toUpperCase()} ${path} is not in api.yaml`);
  const response = op.responses[String(status)];
  if (response === undefined) throw new Error(`${method.toUpperCase()} ${path} documents no ${status}`);
  const ref = ResponseRef.safeParse(response);
  const base = ref.success
    ? ref.data.$ref.slice(1)
    : `/paths/${escapePointer(path)}/${method}/responses/${status}`;
  return `${base}/content/${escapePointer('application/json')}/schema`;
}

/** Validates `value` against the schema at `pointer` of api.yaml (JSON Schema 2020-12, as OpenAPI 3.1). */
export function validateAgainst(pointer: string, value: unknown): OutputUnit[] {
  const validator = new Validator({ $ref: `${SPEC_ID}#${pointer}` }, '2020-12', false);
  validator.addSchema(spec, SPEC_ID);
  return validator.validate(value).errors;
}

export const ERROR_SCHEMA = '/components/schemas/Error';
