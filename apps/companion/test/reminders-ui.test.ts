// D-8 reminder UI guards (AC-R-01..03, 08..14): the reminder preferences shape, the §7.3 browser permission
// state machine and the seven locale files the Preferences and Activity panels read. The browser behaviour
// itself is exercised in apps/web/test/e2e-m3b.mjs.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  allRemindersOff,
  browserStatus,
  readReminders,
  remindersPatch,
  withReminders,
  type BrowserStatusInput,
  type Reminders,
} from '../overlay/app/companion/reminders.ts'

const DEFAULTS: Reminders = { plan: true, deadlines: true, reviews: true, browser: false }

const state = (patch: Partial<BrowserStatusInput> = {}): BrowserStatusInput => ({
  channel: 'available',
  permission: 'default',
  prefOn: false,
  refused: false,
  dismissed: false,
  ...patch,
})

describe('reminder preferences', () => {
  it('treats missing keys as their defaults and ignores garbage values', () => {
    expect(readReminders(null)).toEqual(DEFAULTS)
    expect(readReminders({})).toEqual(DEFAULTS)
    expect(readReminders({ preferences: {} })).toEqual(DEFAULTS)
    expect(readReminders({ preferences: { companion: { reminders: { plan: false, browser: true } } } })).toEqual({
      plan: false,
      deadlines: true,
      reviews: true,
      browser: true,
    })
    expect(readReminders({ preferences: { companion: { reminders: { plan: 'no', deadlines: 0, reviews: null, browser: 'yes' } } } })).toEqual(DEFAULTS)
  })

  it('recognises the all-off state only when every in-app type is off', () => {
    expect(allRemindersOff(DEFAULTS)).toBe(false)
    expect(allRemindersOff({ plan: false, deadlines: false, reviews: false, browser: true })).toBe(true)
    expect(allRemindersOff({ plan: false, deadlines: false, reviews: true, browser: false })).toBe(false)
  })

  it('keeps other preferences when writing reminders, and always sends all four keys', () => {
    const user = { preferences: { companion: { try_first: true, reminders: { plan: false } }, reading: { size: 18 } } }
    const next = withReminders(user, { plan: true, deadlines: false, reviews: true, browser: true })
    expect(next.preferences.companion).toEqual({ try_first: true, reminders: { plan: true, deadlines: false, reviews: true, browser: true } })
    expect(next.preferences.reading).toEqual({ size: 18 })
    expect(remindersPatch({ plan: true, deadlines: false, reviews: true, browser: true })).toEqual({
      preferences: { companion: { reminders: { plan: true, deadlines: false, reviews: true, browser: true } } },
    })
  })
})

describe('browser notifications state machine (§7.3, §10)', () => {
  it('reports U1 / U2 whenever the channel is unavailable, whatever the permission says', () => {
    expect(browserStatus(state({ channel: 'unsupported', permission: 'granted', prefOn: true }))).toBe('U1')
    expect(browserStatus(state({ channel: 'insecure', permission: 'granted', prefOn: true }))).toBe('U2')
  })

  it('maps a saved ON switch to OK, D3 or D1′ from this browser permission', () => {
    expect(browserStatus(state({ prefOn: true, permission: 'granted' }))).toBe('OK')
    expect(browserStatus(state({ prefOn: true, permission: 'default' }))).toBe('D3')
    expect(browserStatus(state({ prefOn: true, permission: 'denied' }))).toBe('D1p')
  })

  it('maps a saved OFF switch to OFF, D1 after a refusal and D2 after a dismissed prompt', () => {
    expect(browserStatus(state({ permission: 'granted' }))).toBe('OFF')
    expect(browserStatus(state({ permission: 'default' }))).toBe('OFF')
    expect(browserStatus(state({ permission: 'denied' }))).toBe('OFF')
    expect(browserStatus(state({ permission: 'denied', refused: true }))).toBe('D1')
    expect(browserStatus(state({ permission: 'default', dismissed: true }))).toBe('D2')
  })
})

describe('seven locales carry every reminder string (AC-R-14)', () => {
  const root = fileURLToPath(new URL('../overlay/i18n/locales', import.meta.url))
  const locales = ['en', 'es', 'fr', 'pt', 'ru', 'tr', 'uz']
  const selfhostedKeys = [
    'reminders.title',
    'reminders.hint',
    'reminders.planLabel',
    'reminders.planSub',
    'reminders.deadlinesLabel',
    'reminders.deadlinesSub',
    'reminders.reviewsLabel',
    'reminders.reviewsSub',
    'reminders.browserLabel',
    'reminders.browserSub',
    'reminders.browserOn',
    'reminders.browserUnsupported',
    'reminders.browserInsecure',
    'reminders.browserDenied',
    'reminders.browserNotAllowed',
    'reminders.browserNeedsPermission',
    'reminders.recheck',
    'reminders.allow',
    'activity.remindersOff',
    'activity.openReminderSettings',
    'activity.error',
    'activity.errorHint',
  ]

  function value(tree: unknown, path: string): unknown {
    return path.split('.').reduce<unknown>((node, key) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined), tree)
  }

  it('has the same locale folders and a non-empty selfhosted string for every new key', () => {
    expect(readdirSync(root).sort()).toEqual([...locales].sort())
    for (const code of locales) {
      const selfhosted = JSON.parse(readFileSync(`${root}/${code}/selfhosted.json`, 'utf8'))
      for (const key of selfhostedKeys) {
        const text = value(selfhosted, key)
        expect(typeof text, `${code}: selfhosted.${key}`).toBe('string')
        expect((text as string).length, `${code}: selfhosted.${key}`).toBeGreaterThan(0)
      }
    }
  })

  it('keeps every reused key in all seven exported locale folders', () => {
    const reused: [string, string][] = [
      ['common.json', 'retry'],
      ['common.json', 'close'],
      ['common.json', 'notSaved'],
      ['settings.json', 'prefs.errSave'],
      ['shell.json', 'activity'],
      ['shell.json', 'activityHint'],
      ['shell.json', 'nothingYet'],
      ['shell.json', 'nothingYetHint'],
      ['shell.json', 'markAllRead'],
    ]
    for (const code of locales) {
      for (const [file, key] of reused) {
        const data = JSON.parse(readFileSync(new URL(`../exported/i18n/locales/${code}/${file}`, import.meta.url), 'utf8'))
        expect(typeof value(data, key), `${code}: ${file} ${key}`).toBe('string')
      }
    }
  })
})
