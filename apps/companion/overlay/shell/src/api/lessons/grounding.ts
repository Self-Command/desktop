// The excerpts a lesson's prompt is grounded in: a course built from a folder reads its ingest file, a course created
// from the chat reads the files and links attached to its subject.
import type { Chunk } from '@bilimind/core'
import { lessonSources } from '@bilimind/engine/prompts/context'
import type { Reader } from '../ask/grounding.ts'
import type { Rec, Store } from '../store.ts'
import { chunksForLesson } from './folder.ts'
import { MARKER } from './path.ts'

export async function chunksForCourse(store: Store, reader: Reader, course: Rec, node: Rec): Promise<Chunk[]> {
  if (course.folder) return chunksForLesson(course, node)
  const subjectId = course.settings?.[MARKER]
  if (typeof subjectId !== 'string' || !subjectId) return []
  const items = store.live('items')
    .filter((item) => item.subject_id === subjectId)
    .sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')) || String(a.id).localeCompare(String(b.id)))
  const pool = await reader.sourceChunks(items)
  if (!pool.length) return []
  const sources = lessonSources(pool, { title: node.title, summary: node.summary ?? undefined, concept_key: node.concept_key ?? undefined }).chunks
  // A course made from attachments is taught from them even when a lesson's title shares no words with the excerpts.
  return sources.length ? sources : pool.slice(0, 6)
}
