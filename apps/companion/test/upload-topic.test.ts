import { describe, expect, it } from 'vitest'
import { uploadForm, uploadWhere } from '../merged/app/companion/upload.ts'

const SUBJECT = '11111111-1111-4111-8111-111111111111'
const SESSION = '22222222-2222-4222-8222-222222222222'
const TOPIC = '33333333-3333-4333-8333-333333333333'

const file = () => new File(['A left join keeps every row from the left table.'], 'joins.txt', { type: 'text/plain' })

describe('an upload from a place in a course', () => {
  it('names the topic when the place is a lesson or path step on it', () => {
    expect(uploadWhere(SUBJECT, { session_id: null, topic_id: TOPIC })).toEqual({ subject_id: SUBJECT, topic_id: TOPIC })
  })

  it('names the class and its topic when the place is a class', () => {
    expect(uploadWhere(SUBJECT, { session_id: SESSION, topic_id: TOPIC })).toEqual({
      subject_id: SUBJECT,
      session_id: SESSION,
      topic_id: TOPIC,
    })
  })

  it('names only the course when the place is the course itself', () => {
    expect(uploadWhere(SUBJECT, { session_id: null, topic_id: null })).toEqual({ subject_id: SUBJECT })
  })

  it('puts the place into the multipart body, omitting what the place did not name', () => {
    const form = uploadForm(file(), uploadWhere(SUBJECT, { session_id: null, topic_id: TOPIC }))
    expect(form.get('file')).toBeInstanceOf(File)
    expect(form.get('subject_id')).toBe(SUBJECT)
    expect(form.get('topic_id')).toBe(TOPIC)
    expect(form.has('session_id')).toBe(false)
  })

  it('keeps an upload filed under the course alone as it was', () => {
    const form = uploadForm(file(), uploadWhere(SUBJECT, { session_id: null, topic_id: null }))
    expect([...form.keys()].sort()).toEqual(['file', 'subject_id'])
  })
})
