/**
 * What an edit to a row this device already holds sends: only the fields whose
 * value differs from the local copy, plus `id` and `created_at` (the http repo
 * reads `created_at` to know it is a PATCH, not a create). A whole-row PATCH
 * would revert every field another device changed since this copy loaded.
 */
export function editFields(before: object, patch: object): Record<string, unknown> {
  const was = before as Record<string, unknown>
  const next = patch as Record<string, unknown>
  const out: Record<string, unknown> = { id: next.id }
  if (was.created_at) out.created_at = was.created_at
  for (const [field, value] of Object.entries(next)) {
    if (field === 'id' || field === 'created_at' || field === 'updated_at' || value === undefined) continue
    if (!same(was[field], value)) out[field] = value
  }
  return out
}

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]))
  }
  const left = a as Record<string, unknown>
  const right = b as Record<string, unknown>
  const keys = Object.keys(left)
  return keys.length === Object.keys(right).length && keys.every((key) => key in right && same(left[key], right[key]))
}
