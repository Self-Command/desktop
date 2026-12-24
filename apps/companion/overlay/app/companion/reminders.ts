/**
 * Reminder preferences and the browser notification channel
 * (docs/product/reminders-notifications.md §7, §9, §11.1).
 */

export interface Reminders {
  plan: boolean
  deadlines: boolean
  reviews: boolean
  browser: boolean
}

export type ReminderKey = keyof Reminders
export type TypedReminderKey = 'plan' | 'deadlines' | 'reviews'
export type BrowserChannel = 'unsupported' | 'insecure' | 'available'
export type BrowserStatus = 'OFF' | 'OK' | 'D1' | 'D1p' | 'D2' | 'D3' | 'U1' | 'U2'

type WithPreferences = { preferences?: unknown } | null | undefined

/** Missing keys take their defaults: the three reminder types are on, browser notifications off. */
export function readReminders(user: WithPreferences): Reminders {
  const preferences = user?.preferences
  const companion = preferences && typeof preferences === 'object' ? (preferences as { companion?: unknown }).companion : null
  const raw = companion && typeof companion === 'object' ? (companion as { reminders?: unknown }).reminders : null
  const saved = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  return {
    plan: saved.plan !== false,
    deadlines: saved.deadlines !== false,
    reviews: saved.reviews !== false,
    browser: saved.browser === true,
  }
}

/** True when every in-app reminder type is off (the N2 empty state in Activity). */
export function allRemindersOff(reminders: Reminders): boolean {
  return !reminders.plan && !reminders.deadlines && !reminders.reviews
}

/** Optimistic copy of the user with new reminders, keeping every other preference. */
export function withReminders<T extends WithPreferences>(user: T, reminders: Reminders): T {
  const preferences = (user?.preferences && typeof user.preferences === 'object' ? user.preferences : {}) as Record<string, unknown>
  const companion = (preferences.companion && typeof preferences.companion === 'object' ? preferences.companion : {}) as Record<string, unknown>
  return { ...user, preferences: { ...preferences, companion: { ...companion, reminders } } } as T
}

/**
 * PATCH /auth/profile body: all four keys, not only the one that changed. The host merges reminders key by
 * key now, but an older host replaces the whole object (spec §7.2).
 */
export function remindersPatch(reminders: Reminders): { preferences: { companion: { reminders: Reminders } } } {
  return { preferences: { companion: { reminders: { ...reminders } } } }
}

/* -- Browser notification channel (§9) ------------------------------------------------------- */

export function browserChannel(): BrowserChannel {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') return 'unsupported'
  if (!window.isSecureContext) return 'insecure'
  return 'available'
}

export function browserPermission(): NotificationPermission | null {
  if (browserChannel() !== 'available') return null
  return window.Notification.permission
}

/** Ask the browser for permission. Only ever called from a click (the switch or Allow notifications). */
export async function requestBrowserPermission(): Promise<NotificationPermission | 'unavailable'> {
  if (browserChannel() !== 'available') return 'unavailable'
  try {
    return await window.Notification.requestPermission()
  } catch {
    return 'default'
  }
}

export interface BrowserStatusInput {
  channel: BrowserChannel
  permission: NotificationPermission | null
  /** Saved preference is on. */
  prefOn: boolean
  /** The learner tried to turn the switch on and the browser refused it. */
  refused: boolean
  /** The permission prompt was dismissed, leaving permission at its default. */
  dismissed: boolean
}

/** The §7.3 state machine as a pure function of the saved switch and this browser's permission. */
export function browserStatus({ channel, permission, prefOn, refused, dismissed }: BrowserStatusInput): BrowserStatus {
  if (channel === 'unsupported') return 'U1'
  if (channel === 'insecure') return 'U2'
  if (prefOn) {
    if (permission === 'granted') return 'OK'
    if (permission === 'denied') return 'D1p'
    return 'D3'
  }
  if (permission === 'denied' && refused) return 'D1'
  if (permission === 'default' && dismissed) return 'D2'
  return 'OFF'
}
