import { reactive } from 'vue'
import type { StorageFailureInfo } from './storage-error'

/**
 * The unsaved storage failure of each open page or whiteboard, keyed by item
 * id. Persistence writes it when a save is refused for a storage reason and
 * clears it once a save lands, so a status label can say "Not saved" (with the
 * server's message and hint as its title) instead of claiming the edit is only
 * offline.
 */
const failures = reactive(new Map<string, StorageFailureInfo>())

export function saveFailureOf(id: string | null | undefined): StorageFailureInfo | null {
  return id ? (failures.get(id) ?? null) : null
}

export function setSaveFailure(id: string, failure: StorageFailureInfo): void {
  failures.set(id, failure)
}

export function clearSaveFailure(id: string): void {
  failures.delete(id)
}
