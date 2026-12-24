import type { RunLang } from '~/composables/useWasmSandbox'

/**
 * The consent gate for sandbox runtimes that are fetched on first use.
 *
 * `useWasmSandbox` stays a pure loading primitive: it loads what it is told to
 * load, and every surface shares it. This module is the policy in front of it —
 * which languages download from a CDN, whether the learner allowed it, and
 * whether they said "not now" for this session. Permission is remembered per
 * language in localStorage, so allowing Python once is enough everywhere and
 * survives a reload; a decline lasts only for the current page.
 *
 * JavaScript ships with the app and HTML needs no runtime, so neither ever asks.
 */
export const RUNTIME_DOWNLOAD_SOURCE = 'cdn.jsdelivr.net'

const STORAGE_PREFIX = 'bilimind:sandbox-consent:'

/** Languages whose runtime is downloaded from a CDN on first use. */
const CONSENT_LANGS: readonly RunLang[] = ['python', 'sql']

export function runtimeNeedsConsent(lang: RunLang): boolean {
  return CONSENT_LANGS.includes(lang)
}

/** True when this browser can run the WebAssembly worker at all. */
export function sandboxSupported(): boolean {
  return import.meta.client && typeof Worker !== 'undefined'
}

/** The existing `check.assess.code.*` key that names this runtime's first download. */
export function runtimeSizeKey(lang: RunLang): string | null {
  if (lang === 'python') return 'check.assess.code.sizePython'
  if (lang === 'sql') return 'check.assess.code.sizeSql'
  return null
}

function storageKey(lang: RunLang): string {
  return `${STORAGE_PREFIX}${lang}`
}

const granted = reactive<Partial<Record<RunLang, boolean>>>({})
const declined = reactive<Partial<Record<RunLang, boolean>>>({})

if (import.meta.client) {
  try {
    for (const lang of CONSENT_LANGS) {
      if (window.localStorage.getItem(storageKey(lang)) === 'granted') granted[lang] = true
    }
  } catch {
    /* storage may be unavailable (private mode) — the prompt simply asks again */
  }
}

export function useRuntimeConsent() {
  function isGranted(lang: RunLang): boolean {
    if (!runtimeNeedsConsent(lang)) return true
    return granted[lang] === true
  }

  function isDeclined(lang: RunLang): boolean {
    return declined[lang] === true
  }

  function grant(lang: RunLang): void {
    if (!runtimeNeedsConsent(lang)) return
    granted[lang] = true
    declined[lang] = false
    if (!import.meta.client) return
    try {
      window.localStorage.setItem(storageKey(lang), 'granted')
    } catch {
      /* see the module-level read */
    }
  }

  function decline(lang: RunLang): void {
    declined[lang] = true
  }

  return { isGranted, isDeclined, grant, decline }
}
