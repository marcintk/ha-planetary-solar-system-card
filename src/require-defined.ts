export function requireDefined<T>(value: T | null | undefined, name = "value"): T {
  if (value === null || value === undefined) {
    throw new Error(`expected ${name} to be defined, got ${value}`);
  }
  return value;
}
