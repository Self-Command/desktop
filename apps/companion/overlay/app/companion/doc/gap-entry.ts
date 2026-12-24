/**
 * Whether a page offers "What did I miss?".
 *
 * A class note always does: if its material has not arrived yet, the panel
 * says there is nothing to compare against without calling the model. A note
 * filed under a course topic offers it only when that topic already has
 * material to compare against — the kinds the server's gaps route reads
 * (`notes-ai.ts` `MATERIAL_KINDS`): a file, recording, link, or a page not
 * made here, under the same course and topic.
 */
import type { CompanionStore } from '../store'
import type { Item } from '../types'

const MATERIAL_KINDS = new Set<Item['kind']>(['file', 'recording', 'page', 'link'])

export function canCompareGaps(item: Item, store: CompanionStore): boolean {
  if (item.session_id) return true
  if (!item.subject_id || !item.topic_id) return false
  return store.items.value.some(
    (other) =>
      other.id !== item.id &&
      other.subject_id === item.subject_id &&
      other.topic_id === item.topic_id &&
      MATERIAL_KINDS.has(other.kind) &&
      (other.kind !== 'page' || other.source !== 'made'),
  )
}
