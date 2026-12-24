import type { Uuid } from './types'

/** The place an upload files under: its course, and the class or topic it belongs to. */
export interface UploadWhere {
  subject_id?: Uuid
  session_id?: Uuid
  topic_id?: Uuid
}

/** Where an upload made from a course files: the course always, the class and its topic when the place names them. */
export function uploadWhere(subjectId: Uuid, filing: { session_id: Uuid | null; topic_id: Uuid | null }): UploadWhere {
  return {
    subject_id: subjectId,
    ...(filing.session_id ? { session_id: filing.session_id } : {}),
    ...(filing.topic_id ? { topic_id: filing.topic_id } : {}),
  }
}

/** The multipart body of `POST /companion/items/upload`: the file and the place it files under. */
export function uploadForm(file: File, where: UploadWhere): FormData {
  const form = new FormData()
  form.append('file', file)
  if (where.subject_id) form.append('subject_id', where.subject_id)
  if (where.session_id) form.append('session_id', where.session_id)
  if (where.topic_id) form.append('topic_id', where.topic_id)
  return form
}
