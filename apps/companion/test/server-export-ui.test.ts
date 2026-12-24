// DEV-106 UI guards: the paths, filename and error shapes the SPA reads from the host's
// server-side exports (DEV-104 offline course page, DEV-105 calendar .ics), the seven
// locale files the menu entries read, and the menus that offer them. The downloads
// themselves are exercised in apps/web/test/e2e-m4b.mjs.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  BAD_EXPORT_RESPONSE,
  SERVER_EXPORT_TYPES,
  ServerExportError,
  filenameFromDisposition,
  serverExportError,
  serverExportPath,
} from '../overlay/app/companion/export/server-export.ts'

describe('server export paths', () => {
  it('sends subject_id for the offline course page, and only when asked for the calendar', () => {
    expect(serverExportPath('offline', 'course-1')).toBe('/companion/export/course-offline.html?subject_id=course-1')
    expect(serverExportPath('calendar', 'course-1')).toBe('/companion/export/calendar.ics?subject_id=course-1')
    expect(serverExportPath('calendar')).toBe('/companion/export/calendar.ics')
    expect(serverExportPath('calendar', '  ')).toBe('/companion/export/calendar.ics')
    expect(serverExportPath('calendar', 'a b&c')).toBe('/companion/export/calendar.ics?subject_id=a%20b%26c')
  })

  it('expects the content type each export is served as', () => {
    expect(SERVER_EXPORT_TYPES.offline).toBe('text/html')
    expect(SERVER_EXPORT_TYPES.calendar).toBe('text/calendar')
  })
})

describe('filename from Content-Disposition', () => {
  const utf8 = 'attachment; filename="Course - offline.html"; filename*=UTF-8\'\'Learning%20how%20to%20learn%20%E2%80%93%20offline.html'

  it('prefers filename* (RFC 5987) and decodes it', () => {
    expect(filenameFromDisposition(utf8, 'fallback.html')).toBe('Learning how to learn – offline.html')
  })

  it('falls back to the ASCII filename when filename* is absent or malformed', () => {
    expect(filenameFromDisposition('attachment; filename="BiliMind - calendar.ics"', 'fallback.ics')).toBe('BiliMind - calendar.ics')
    expect(filenameFromDisposition('attachment; filename="Course - calendar.ics"; filename*=UTF-8\'\'%E0%A4%A', 'fallback.ics')).toBe('Course - calendar.ics')
    expect(filenameFromDisposition('attachment; filename=plain.ics', 'fallback.ics')).toBe('plain.ics')
  })

  it('uses the caller\'s name when the header is missing or names nothing', () => {
    expect(filenameFromDisposition(null, 'BiliMind – calendar.ics')).toBe('BiliMind – calendar.ics')
    expect(filenameFromDisposition('attachment', 'BiliMind – calendar.ics')).toBe('BiliMind – calendar.ics')
    expect(filenameFromDisposition('attachment; filename=""; filename*=UTF-8\'\'', 'fallback.html')).toBe('fallback.html')
  })

  it('keeps path separators and control characters out of the saved name', () => {
    expect(filenameFromDisposition('attachment; filename="../../etc/passwd"', 'x')).toBe('..-..-etc-passwd')
    expect(filenameFromDisposition('attachment; filename="a\r\nb.html"', 'x')).toBe('a--b.html')
  })
})

describe('server export errors', () => {
  it('reads the host error shape (DEV-90) and keeps the actionable message and hint', () => {
    const error = serverExportError(422, {
      code: 'course_empty',
      message: 'This course has no written lessons to export yet.',
      hint: 'Write or generate at least one lesson in this course, then export again.',
      retryable: false,
    })
    expect(error).toBeInstanceOf(ServerExportError)
    expect(error.status).toBe(422)
    expect(error.code).toBe('course_empty')
    expect(error.message).toBe('This course has no written lessons to export yet.')
    expect(error.hint).toBe('Write or generate at least one lesson in this course, then export again.')
    expect(error.retryable).toBe(false)
  })

  it('keeps the status when the body is not the JSON shape, and defaults retryable by status', () => {
    const server = serverExportError(503, { code: 'export_unavailable', message: 'The offline course player is not installed on this server.' })
    expect(server.hint).toBeNull()
    expect(server.retryable).toBe(true)

    const unreadable = serverExportError(500, 'not json')
    expect(unreadable.status).toBe(500)
    expect(unreadable.message).toBe('')
    expect(unreadable.retryable).toBe(true)

    const network = new ServerExportError(0, null)
    expect(network.message).toBe('')
    expect(network.retryable).toBe(true)

    const bad = new ServerExportError(200, { code: BAD_EXPORT_RESPONSE })
    expect(bad.code).toBe(BAD_EXPORT_RESPONSE)
    expect(bad.retryable).toBe(false)
  })
})

describe('seven locales carry the export menu strings and the menus offer them (DEV-106)', () => {
  const root = fileURLToPath(new URL('../overlay/i18n/locales', import.meta.url))
  const locales = ['en', 'es', 'fr', 'pt', 'ru', 'tr', 'uz']
  const keys = ['offlineCourse', 'calendar', 'calendarShort', 'working', 'failed', 'checkConnection', 'badResponse']

  it('has a non-empty selfhosted.m4.export string for every key in all seven locales', () => {
    expect(readdirSync(root).sort()).toEqual([...locales].sort())
    for (const code of locales) {
      const selfhosted = JSON.parse(readFileSync(`${root}/${code}/selfhosted.json`, 'utf8'))
      for (const key of keys) {
        const text = selfhosted?.m4?.export?.[key]
        expect(typeof text, `${code}: selfhosted.m4.export.${key}`).toBe('string')
        expect((text as string).length, `${code}: selfhosted.m4.export.${key}`).toBeGreaterThan(0)
      }
    }
  })

  it('offers the offline page and calendar in the course menu, deadlines and tasks', () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
    const coursePage = read('../overlay/app/pages/app/courses/[id].vue')
    expect(coursePage).toContain('exp.offlineCourse(s)')
    expect(coursePage).toContain('exp.calendar(s.id)')
    const shelfMenu = read('../overlay/app/companion/course-menu.ts')
    expect(shelfMenu).toContain('exp.offlineCourse(s)')
    expect(shelfMenu).toContain('exp.calendar(s.id)')
    const deadlines = read('../overlay/app/components/companion/course/Deadlines.vue')
    expect(deadlines).toContain('exp.calendar(subject.id)')
    const tasks = read('../overlay/app/pages/app/tasks/index.vue')
    expect(tasks).toContain('exp.calendar()')
    const composer = read('../overlay/app/companion/export/use-export.ts')
    expect(composer).toContain('offlineCourse(subject: Subject)')
    expect(composer).toContain('calendar(scope?: string)')
  })
})
