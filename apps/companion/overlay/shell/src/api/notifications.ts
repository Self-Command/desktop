// Reminders (docs/product/reminders-notifications.md §6, §11.2–§11.3). Rows are materialized lazily on read, in the
// same transaction as the list, and deduplicated by `dedupe_key`. T1 calls `ensure()` so the day's plan exists before
// it is announced; the switch gates that call too, so a disabled reminder has no side effect.
import { currentZone, dayKey } from '../../../app/companion/time.ts'
import { ensure, reviewMinutes, when } from './planner.ts'
import { wireTime, type Store } from './store.ts'
import { dayEnd } from './zone.ts'

const DAY = 86_400_000
const LIMIT = 50
const COLUMNS = 'id, type, title, body, payload, dedupe_key, created_at, read_at'
const at = (iso: string) => Date.parse(iso)

export type Notify = (event: { kind: string; action: string; outcome: string; [key: string]: unknown }) => void

export interface Notification {
  id: number
  type: string
  title: string
  body: string | null
  payload: Record<string, unknown> | null
  read_at: string | null
  created_at: string
}

interface Stored {
  id: number
  type: string
  title: string
  body: string | null
  payload: string | null
  dedupe_key: string
  created_at: string
  read_at: string | null
}

interface Candidate {
  type: string
  title: string
  body: string
  payload: Record<string, unknown>
  dedupe_key: string
}

function wireNotification(row: Stored): Notification {
  let payload: Record<string, unknown> | null = null
  if (row.payload) {
    try { payload = JSON.parse(row.payload) as Record<string, unknown> } catch { payload = null }
  }
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body ?? null,
    payload,
    read_at: row.read_at ?? null,
    created_at: row.created_at,
  }
}

/** Missing switches take their defaults: the three reminder types are on unless explicitly `false`. */
function reminderPrefs(store: Store): Record<string, unknown> {
  const reminders = store.getMeta<{ preferences?: { companion?: { reminders?: unknown } } }>('user')?.preferences?.companion?.reminders
  return reminders && typeof reminders === 'object' && !Array.isArray(reminders) ? (reminders as Record<string, unknown>) : {}
}

function candidates(store: Store, now: number): Candidate[] {
  const zone = currentZone()
  const date = dayKey(now)
  const prefs = reminderPrefs(store)
  const out: Candidate[] = []

  // T1 plan.ready: build the day's plan on first sight (ensure) and announce it once per local day when it has work.
  if (prefs.plan !== false) {
    const tasks = ensure(store, date, now)
    if (tasks.length > 0) {
      const minutes = tasks.reduce((sum, t) => sum + t.minutes, 0)
      out.push({
        type: 'plan.ready',
        title: "Today's plan is ready",
        body: `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'} · about ${minutes} min`,
        payload: { date, tasks: tasks.length, minutes, href: '/app' },
        dedupe_key: `plan.ready:${date}`,
      })
    }
  }

  // T2 deadline.due_soon: one per live upcoming deadline inside the next 24 hours; missed windows are not refilled.
  if (prefs.deadlines !== false) {
    const subjects = new Map(store.live('subjects').map((s) => [s.id, s]))
    const due = store.live('deadlines')
      .filter((d) => d.status === 'upcoming' && d.due_at && at(d.due_at) > now && at(d.due_at) - now <= DAY)
      .sort((a, b) => at(a.due_at) - at(b.due_at) || String(a.id).localeCompare(String(b.id)))
    for (const d of due) {
      const subject = subjects.get(d.subject_id)
      out.push({
        type: 'deadline.due_soon',
        title: `${d.title} is due ${when(d, date)}`,
        body: [subject?.title, d.kind].filter(Boolean).join(' · '),
        payload: { deadline_id: d.id, due_at: d.due_at, kind: d.kind, subject_id: d.subject_id, href: `/app/d/${d.id}` },
        dedupe_key: `deadline.due_soon:${d.id}:${d.due_at}`,
      })
    }
  }

  // T3 reviews.due: the same cards Today counts as due (today.ts:99).
  if (prefs.reviews !== false) {
    const until = dayEnd(date, zone)
    const cards = store.live('cards').filter((c) => !c.suspended && c.kind !== 'question' && at(c.due_at) <= until).length
    if (cards > 0) {
      const minutes = reviewMinutes(cards)
      out.push({
        type: 'reviews.due',
        title: 'Flashcards are due today',
        body: `${cards} ${cards === 1 ? 'card' : 'cards'} to review · about ${minutes} min`,
        payload: { date, cards, minutes, href: '/app/practice' },
        dedupe_key: `reviews.due:${date}`,
      })
    }
  }

  return out
}

/** Insert the reminders that are due now; a row that already has the same `dedupe_key` is left as it is. */
export function materialize(store: Store, now: number, note?: Notify): void {
  const insert = store.db.prepare('INSERT OR IGNORE INTO notifications (type, title, body, payload, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?)')
  const createdAt = wireTime(now)
  const generated = new Map<string, number>()
  for (const item of candidates(store, now)) {
    const added = Number(insert.run(item.type, item.title, item.body, JSON.stringify(item.payload), item.dedupe_key, createdAt).changes)
    if (added > 0) generated.set(item.type, (generated.get(item.type) ?? 0) + 1)
  }
  for (const [type, count] of generated) note?.({ kind: 'reminder', action: 'generate', outcome: 'ok', type, count })
}

/** The latest 50 notifications, newest first, after materializing what is due. */
export function listNotifications(store: Store, now = Date.now(), note?: Notify): Notification[] {
  materialize(store, now, note)
  const rows = store.db.prepare(`SELECT ${COLUMNS} FROM notifications ORDER BY created_at DESC, id DESC LIMIT ${LIMIT}`).all() as unknown as Stored[]
  return rows.map(wireNotification)
}

/** Mark one notification read. Unknown ids return null; an already-read row comes back unchanged. */
export function markRead(store: Store, id: number, now = Date.now()): Notification | null {
  const row = store.db.prepare(`SELECT ${COLUMNS} FROM notifications WHERE id = ?`).get(id) as unknown as Stored | undefined
  if (!row) return null
  if (row.read_at !== null) return wireNotification(row)
  const readAt = wireTime(now)
  store.db.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND read_at IS NULL').run(readAt, id)
  return wireNotification({ ...row, read_at: readAt })
}
