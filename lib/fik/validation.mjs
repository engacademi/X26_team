import params from "../../contracts/design-params.json" with { type: "json" };

export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function check(condition, message, status = 400) {
  if (!condition) throw new Problem(status, message);
}
export function record(value) {
  check(
    value && typeof value === "object" && !Array.isArray(value),
    "Expected a JSON object.",
  );
  return value;
}
export function only(obj, allowed) {
  record(obj);
  for (const key of Object.keys(obj))
    check(allowed.includes(key), "Unknown field: " + key);
}
export function textField(value, name, limit = 300) {
  check(
    typeof value === "string" &&
      value.trim().length > 0 &&
      value.length <= limit,
    "Invalid " + name,
  );
  return value.trim();
}
export function numberField(value, name) {
  // VoiceOS editable fields can return strings.
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value))
    value = Number(value);
  check(typeof value === "number" && Number.isFinite(value), "Invalid " + name);
  return value;
}
export const parameterNames = Object.keys(params.properties);
export const defaults = Object.fromEntries(
  Object.entries(params.properties).map(([k, p]) => [k, p.default]),
);
export function parameters(args, base) {
  const out = { ...base };
  for (const name of parameterNames) {
    if (!Object.hasOwn(args, name)) continue;
    let value = args[name];
    const rule = params.properties[name];
    if (rule.type === "number")
      value = Math.min(
        rule.maximum,
        Math.max(rule.minimum, numberField(value, name)),
      );
    if (rule.type === "boolean")
      check(typeof value === "boolean", "Invalid " + name);
    if (rule.enum) check(rule.enum.includes(value), "Invalid " + name);
    out[name] = value;
  }
  return out;
}
