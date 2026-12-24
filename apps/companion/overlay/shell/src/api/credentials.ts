// The AI keys, sealed by the system's keychain where it has one, in a file only this user can read. The secret never
// comes back out: the list carries the last four characters. Ids are integers because the SPA's Credential says so:
// one per provider, there being one key per provider. The SPA reads `active`.
//
// Two presets (OpenRouter, DeepSeek) plus one custom OpenAI-compatible provider (base URL + fast/smart model ids +
// key). BiliMind's own free provider and hosts are refused here and by the host's egress guard.
//
// Keys already in the settings file the CLI shares (~/.bilimind/config.json) are copied in once. That file is left
// alone because the CLI reads it; the storage notice says it still holds one in plain text.
import { DEFAULT_CAPS, DEFAULT_RESERVE_USD, PRESETS } from '@bilimind/engine/config'
import type { EngineConfig, ProviderId } from '@bilimind/engine/contracts'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isBiliMindHost } from './ask/public-fetch.ts'
import type { KeyState } from './ask/asker.ts'
import { Invalid } from './rules.ts'
import { capsOf } from './spend.ts'

export const PROVIDERS = ['openrouter', 'deepseek', 'custom'] as const
export const PRESET_PROVIDERS = ['openrouter', 'deepseek'] as const
type Provider = (typeof PROVIDERS)[number]
type PresetProvider = (typeof PRESET_PROVIDERS)[number]

const KEY_SHAPE = /^sk-[A-Za-z0-9_-]{16,}$/
const CUSTOM_KEY = /^[^\s\u0000-\u001f\u007f]{1,500}$/
const MODEL_ID = /^[^\s\u0000-\u001f\u007f]{1,200}$/

/** How a key is kept at rest. `available: false` means no real keychain here: the key stays plain, and the UI says so. */
export interface Vault {
  available: boolean
  seal(plain: string): string
  open(sealed: string): string
}

interface Stored {
  sealed: string
  /** False when it went in without a keychain: re-sealed as soon as there is one. */
  encrypted: boolean
  last_four: string
  label: string | null
  created_at: string
  /** Custom provider only. */
  base_url?: string
  models?: { fast: string; smart: string }
}
interface KeyFile { provider?: Provider; keys: Partial<Record<Provider, Stored>> }

/** A base URL for the custom provider: http(s), no credentials/query/hash, never a BiliMind host. Trailing `/` stripped. */
function checkBaseUrl(value: unknown): { url?: string; error?: string } {
  if (typeof value !== 'string' || !value.trim()) return { error: "Enter the provider's base URL, for example https://api.example.com/v1." }
  const raw = value.trim()
  if (raw.length > 500) return { error: 'That base URL is too long.' }
  let parsed: URL
  try { parsed = new URL(raw) } catch { return { error: 'That base URL is not a valid URL.' } }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { error: 'The base URL must start with http:// or https://.' }
  if (parsed.username || parsed.password) return { error: 'Do not put a user name or key in the base URL; use the key field.' }
  if (parsed.search || parsed.hash) return { error: 'The base URL must not have a query string or #fragment.' }
  if (!parsed.hostname) return { error: 'That base URL has no host.' }
  if (isBiliMindHost(parsed.hostname)) return { error: "This self-hosted instance does not use BiliMind's own services as a provider." }
  return { url: `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}` }
}

export function credentials(dataDir: string, configDir: string, vault: Vault, baseUrl?: string) {
  const file = join(dataDir, 'keys.json')

  function write(data: KeyFile): void {
    mkdirSync(dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, file)
    chmodSync(file, 0o600)
  }

  function sealed(key: string, label: string | null, createdAt = new Date().toISOString(), maskShort = false): Stored {
    const lastFour = maskShort && key.length < 8 ? '' : key.slice(-4)
    return { sealed: vault.available ? vault.seal(key) : key, encrypted: vault.available, last_four: lastFour, label, created_at: createdAt }
  }

  function legacy(): { provider?: string; keys?: Record<string, unknown> } {
    try {
      const value = JSON.parse(readFileSync(join(configDir, 'config.json'), 'utf8').replace(/^﻿/, '')) as unknown
      return value && typeof value === 'object' ? value as { provider?: string; keys?: Record<string, unknown> } : {}
    } catch {
      return {}
    }
  }

  function read(): KeyFile {
    if (existsSync(file)) {
      try {
        const data = JSON.parse(readFileSync(file, 'utf8')) as KeyFile
        // A key written before there was a keychain gets sealed the moment there is one.
        if (vault.available && PROVIDERS.some((p) => data.keys?.[p] && !data.keys[p]!.encrypted)) {
          for (const p of PROVIDERS) {
            const k = data.keys[p]
            if (k && !k.encrypted) data.keys[p] = sealed(k.sealed, k.label, k.created_at, p === 'custom')
          }
          write(data)
        }
        return { provider: data.provider, keys: data.keys ?? {} }
      } catch {
        return { keys: {} }
      }
    }
    const old = legacy()
    const data: KeyFile = { keys: {} }
    for (const p of PRESET_PROVIDERS) {
      const key = old.keys?.[p]
      if (typeof key === 'string' && key.trim()) data.keys[p] = sealed(key.trim(), null)
    }
    if ((PRESET_PROVIDERS as readonly string[]).includes(old.provider ?? '')) data.provider = old.provider as PresetProvider
    if (Object.keys(data.keys).length) write(data)
    return data
  }

  const activeOf = (data: KeyFile): Provider | null =>
    data.provider && data.keys[data.provider] ? data.provider : PROVIDERS.find((p) => data.keys[p]) ?? null

  const view = (provider: Provider, data: KeyFile) => {
    const stored = data.keys[provider]!
    const preset = provider === 'custom' ? null : PRESETS[provider as PresetProvider]
    return {
      id: PROVIDERS.indexOf(provider) + 1,
      provider,
      label: stored.label,
      last_four: stored.last_four,
      active: activeOf(data) === provider,
      created_at: stored.created_at,
      last_used_at: null,
      base_url: provider === 'custom' ? stored.base_url ?? null : null,
      models: provider === 'custom'
        ? { fast: stored.models?.fast ?? '', smart: stored.models?.smart ?? stored.models?.fast ?? '' }
        : { fast: preset!.fast, smart: preset!.smart },
    }
  }

  const providerOf = (id: number): Provider | null => PROVIDERS[id - 1] ?? null

  function addPreset(provider: PresetProvider, input: Record<string, unknown>) {
    const key = typeof input.key === 'string' ? input.key.trim() : ''
    if (key.length > 250 || !KEY_SHAPE.test(key)) throw new Invalid({ key: ['That does not look like an API key.'] })
    const label = typeof input.label === 'string' && input.label.trim() ? input.label.trim().slice(0, 120) : null
    const data = read()
    data.keys[provider] = sealed(key, label)
    data.provider = provider
    write(data)
    return view(provider, data)
  }

  function addCustom(input: Record<string, unknown>) {
    const data = read()
    const existing = data.keys.custom
    const errors: Record<string, string[]> = {}
    const url = checkBaseUrl(input.base_url)
    if (url.error) errors.base_url = [url.error]

    let fast = ''
    let smart = ''
    const models = input.models && typeof input.models === 'object' && !Array.isArray(input.models) ? input.models as Record<string, unknown> : null
    if (!models) {
      errors['models.fast'] = ['Set a model for fast requests (models.fast).']
    } else {
      const rawFast = typeof models.fast === 'string' ? models.fast.trim() : ''
      if (!rawFast) errors['models.fast'] = ['Set a model for fast requests (models.fast).']
      else if (!MODEL_ID.test(rawFast)) errors['models.fast'] = ['That model id is not valid.']
      else fast = rawFast
      const rawSmart = typeof models.smart === 'string' ? models.smart.trim() : ''
      if (rawSmart) {
        if (!MODEL_ID.test(rawSmart)) errors['models.smart'] = ['That model id is not valid.']
        else smart = rawSmart
      } else if (fast) smart = fast
    }

    let key: string | null = null
    if (input.key !== undefined && input.key !== null && input.key !== '') {
      const raw = typeof input.key === 'string' ? input.key.trim() : ''
      if (!raw || !CUSTOM_KEY.test(raw)) errors.key = ['That does not look like an API key. Use one line with no spaces.']
      else key = raw
    } else if (!existing) {
      errors.key = ['Enter the API key for this provider.']
    }

    let label: string | null = existing?.label ?? null
    if (input.label !== undefined) label = typeof input.label === 'string' && input.label.trim() ? input.label.trim().slice(0, 120) : null

    if (Object.keys(errors).length) throw new Invalid(errors)

    const base = key ? sealed(key, label, existing?.created_at ?? new Date().toISOString(), true) : { ...existing!, label }
    data.keys.custom = { ...base, base_url: url.url!, models: { fast, smart } }
    data.provider = 'custom'
    write(data)
    return view('custom', data)
  }

  return {
    list() {
      const data = read()
      return PROVIDERS.filter((p) => data.keys[p]).map((p) => view(p, data))
    },

    add(input: Record<string, unknown>) {
      const wanted = typeof input.provider === 'string' ? input.provider : 'openrouter'
      if (wanted === 'bilimind') throw new Invalid({ provider: ["The BiliMind free provider is not available on a self-hosted instance."] })
      if (!(PROVIDERS as readonly string[]).includes(wanted)) throw new Invalid({ provider: ['That provider is not available.'] })
      if (wanted === 'custom') return addCustom(input)
      return addPreset(wanted as PresetProvider, input)
    },

    /** False when there is no such key. */
    activate(id: number): boolean {
      const provider = providerOf(id)
      const data = read()
      if (!provider || !data.keys[provider]) return false
      data.provider = provider
      write(data)
      return true
    },

    remove(id: number): boolean {
      const provider = providerOf(id)
      const data = read()
      if (!provider || !data.keys[provider]) return false
      delete data.keys[provider]
      write(data)
      return true
    },

    /** What the settings screen says about where keys live. */
    storage() {
      const old = legacy()
      return { encrypted: vault.available, shared_file_has_key: PRESET_PROVIDERS.some((p) => typeof old.keys?.[p] === 'string' && (old.keys[p] as string).trim()) }
    },

    /** The active key as the engine wants it. Only this provider's own service is ever called: never a BiliMind-run one. */
    keyState(): KeyState {
      const data = read()
      const provider = activeOf(data)
      if (!provider) return { state: 'none' }
      const stored = data.keys[provider]!
      let apiKey: string
      try {
        apiKey = stored.encrypted ? vault.open(stored.sealed) : stored.sealed
      } catch {
        return { state: 'unreadable' }
      }
      if (provider === 'custom') {
        const url = checkBaseUrl(stored.base_url)
        const fast = stored.models?.fast ?? ''
        const smart = stored.models?.smart ?? fast
        if (url.error || !url.url || !MODEL_ID.test(fast) || !MODEL_ID.test(smart)) return { state: 'unreadable' }
        const config: EngineConfig = {
          provider: 'custom',
          baseUrl: url.url,
          apiKey,
          keySource: 'user-config',
          models: { fast, reasoning: smart },
          userDir: configDir,
          ledgerPath: join(configDir, 'ledger.jsonl'),
          caps: capsOf(configDir),
          reserveUsd: DEFAULT_RESERVE_USD,
          demoDay: false,
        }
        return { state: 'ok', config }
      }
      const preset = PRESETS[provider as PresetProvider]
      const config: EngineConfig = {
        provider: provider as ProviderId,
        baseUrl: (baseUrl ?? preset.baseUrl).replace(/\/+$/, ''),
        apiKey,
        keySource: 'user-config',
        models: { fast: preset.fast, reasoning: preset.smart },
        userDir: configDir,
        ledgerPath: join(configDir, 'ledger.jsonl'),
        caps: capsOf(configDir),
        reserveUsd: DEFAULT_RESERVE_USD,
        demoDay: false,
      }
      return { state: 'ok', config }
    },
  }
}
