export type FlatValue = string | number | boolean | null

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const toFlatValue = (value: unknown): FlatValue =>
  typeof value === 'string' ||
  typeof value === 'number' ||
  typeof value === 'boolean'
    ? value
    : value === null
      ? null
      : String(value)

/**
 * Flattens a nested object to dot-separated keys. Arrays of objects become
 * one key per property with the values joined by '; ', arrays of primitives
 * are joined by '; '. Undefined values are dropped.
 */
export const flattenRecord = (
  obj: Record<string, unknown>
): Record<string, FlatValue> => {
  const result: Record<string, FlatValue> = {}

  const visit = (value: unknown, path: string): void => {
    if (value === undefined) return
    if (isRecord(value)) {
      for (const [key, child] of Object.entries(value)) {
        visit(child, path ? `${path}.${key}` : key)
      }
      return
    }
    if (Array.isArray(value)) {
      // Collect the flattened values of every element per key, then join
      const collected = new Map<string, string[]>()
      for (const element of value) {
        if (isRecord(element)) {
          for (const [key, flat] of Object.entries(flattenRecord(element))) {
            const subPath = `${path}.${key}`
            collected.set(subPath, [
              ...(collected.get(subPath) ?? []),
              String(flat ?? ''),
            ])
          }
        } else if (element !== undefined) {
          collected.set(path, [
            ...(collected.get(path) ?? []),
            String(element ?? ''),
          ])
        }
      }
      for (const [key, parts] of collected) result[key] = parts.join('; ')
      return
    }
    result[path] = toFlatValue(value)
  }

  visit(obj, '')
  return result
}
