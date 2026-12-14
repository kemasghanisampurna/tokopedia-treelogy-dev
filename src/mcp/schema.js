/**
 * Input validation for tool arguments: the small part of JSON Schema the tools use.
 *
 * Kept in house on purpose. The server is read-only and has to stay easy to audit; a
 * schema library for nine tools would be the largest thing in it. Unknown arguments are
 * refused (additionalProperties is false for every tool), and every refusal says what is
 * allowed, so the model can correct itself on the next call instead of guessing.
 */

const typeOk = (type, v) => ({
  string: typeof v === 'string',
  integer: Number.isInteger(v),
  number: typeof v === 'number' && Number.isFinite(v),
  boolean: typeof v === 'boolean',
  array: Array.isArray(v),
}[type] ?? false);

const describe = (spec) => [
  spec.enum ? `one of ${spec.enum.map((e) => `"${e}"`).join(', ')}` : spec.type,
  spec.minimum !== undefined || spec.maximum !== undefined ? `between ${spec.minimum ?? '-inf'} and ${spec.maximum ?? 'inf'}` : '',
  spec.pattern && spec.example ? `e.g. ${spec.example}` : '',
].filter(Boolean).join(', ');

/**
 * @param {{properties: Record<string, object>, required?: string[]}} schema
 * @param {unknown} args
 * @returns {{value: Record<string, unknown>, errors: string[]}}
 */
export function validate(schema, args) {
  const errors = [];
  const input = args === undefined || args === null ? {} : args;
  if (typeof input !== 'object' || Array.isArray(input)) return { value: {}, errors: ['arguments must be an object'] };
  const props = schema.properties ?? {};

  for (const key of Object.keys(input)) {
    if (!(key in props)) errors.push(`unknown argument "${key}" (allowed: ${Object.keys(props).join(', ') || 'none'})`);
  }
  const value = {};
  for (const [key, spec] of Object.entries(props)) {
    let v = input[key];
    if (v === undefined || v === null || v === '') {
      if ((schema.required ?? []).includes(key)) errors.push(`"${key}" is required (${describe(spec)})`);
      else if (spec.default !== undefined) value[key] = spec.default;
      continue;
    }
    if (!typeOk(spec.type, v)) {
      errors.push(`"${key}" must be ${describe(spec)}`);
      continue;
    }
    if (spec.enum && !spec.enum.includes(v)) errors.push(`"${key}" must be ${describe(spec)}`);
    if (spec.minimum !== undefined && v < spec.minimum) errors.push(`"${key}" must be at least ${spec.minimum}`);
    if (spec.maximum !== undefined && v > spec.maximum) errors.push(`"${key}" must be at most ${spec.maximum}`);
    if (spec.maxLength !== undefined && typeof v === 'string' && v.length > spec.maxLength) errors.push(`"${key}" is too long (at most ${spec.maxLength} characters)`);
    if (spec.pattern && typeof v === 'string' && !new RegExp(spec.pattern).test(v)) errors.push(`"${key}" is not valid (${describe(spec)})`);
    value[key] = typeof v === 'string' ? v.trim() : v;
  }
  return { value, errors };
}
