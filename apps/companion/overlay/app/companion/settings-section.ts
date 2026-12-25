/**
 * Settings tab resolution for the `?section=` query (DEV-126 D-3). A known id selects that tab; a missing
 * id keeps the platform default without touching the URL; an unknown id falls back to the default and
 * asks the page to rewrite `?section=`, so the address bar never names a tab that is not on screen.
 */
export interface SettingsSectionState {
  active: string
  /** The default id to write back into `?section=` when the query was not a known id, else null. */
  normalizedTo: string | null
}

export function resolveSettingsSection(ids: readonly string[], raw: unknown, fallback: string): SettingsSectionState {
  if (raw === undefined) return { active: fallback, normalizedTo: null }
  if (typeof raw === 'string' && ids.includes(raw)) return { active: raw, normalizedTo: null }
  return { active: fallback, normalizedTo: fallback }
}
