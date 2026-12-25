// D-3 guards (DEV-126): /app/settings?section= keeps its default tab, its nine legal tabs and the
// desktop four, and an unknown value is normalised back to the default tab with a URL sync instead
// of silently showing the default under the unknown address.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveSettingsSection } from '../overlay/app/companion/settings-section.ts'

const WEB_SECTIONS = ['usage', 'spending', 'preferences', 'integrations', 'account', 'plan', 'keys', 'team', 'logs']
const DESKTOP_SECTIONS = ['keys', 'spending', 'preferences', 'logs']

describe('settings section resolution', () => {
  it('keeps the default tab when no section is in the URL, without rewriting the URL', () => {
    expect(resolveSettingsSection(WEB_SECTIONS, undefined, 'usage')).toEqual({ active: 'usage', normalizedTo: null })
    expect(resolveSettingsSection(DESKTOP_SECTIONS, undefined, 'keys')).toEqual({ active: 'keys', normalizedTo: null })
  })

  it('opens every legal web and desktop tab as-is, without rewriting the URL', () => {
    for (const id of WEB_SECTIONS) {
      expect(resolveSettingsSection(WEB_SECTIONS, id, 'usage'), id).toEqual({ active: id, normalizedTo: null })
    }
    for (const id of DESKTOP_SECTIONS) {
      expect(resolveSettingsSection(DESKTOP_SECTIONS, id, 'keys'), id).toEqual({ active: id, normalizedTo: null })
    }
  })

  it('normalises an unknown section to the default tab and syncs the URL to it', () => {
    expect(resolveSettingsSection(WEB_SECTIONS, 'bogus', 'usage')).toEqual({ active: 'usage', normalizedTo: 'usage' })
    expect(resolveSettingsSection(DESKTOP_SECTIONS, 'bogus', 'keys')).toEqual({ active: 'keys', normalizedTo: 'keys' })
    expect(resolveSettingsSection(WEB_SECTIONS, '', 'usage')).toEqual({ active: 'usage', normalizedTo: 'usage' })
    expect(resolveSettingsSection(WEB_SECTIONS, null, 'usage')).toEqual({ active: 'usage', normalizedTo: 'usage' })
    expect(resolveSettingsSection(WEB_SECTIONS, ['usage', 'plan'], 'usage')).toEqual({ active: 'usage', normalizedTo: 'usage' })
  })

  it('settings.vue routes the query through the resolver and rewrites an unknown section', () => {
    const page = readFileSync(new URL('../overlay/app/pages/app/settings.vue', import.meta.url), 'utf8')
    expect(page).toContain("from '~/companion/settings-section'")
    expect(page).toContain('resolveSettingsSection(')
    expect(page).toContain('route.query.section')
    expect(page).not.toContain('.find((s) => s.id === route.query.section)?.id ?? fallback')
    expect(page).toContain('sectionState.value.normalizedTo')
    expect(page).toContain('router.replace({ query })')
  })
})
