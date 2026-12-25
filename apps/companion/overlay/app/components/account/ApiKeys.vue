<script setup lang="ts">
import type { MenuAction } from '~/components/ui/Menu.vue'
import { ApiError, toApiError } from '~/composables/useApi'
import type { Credential } from '~/composables/useCredentials'
import { canSignInWithOpenRouter, startOpenRouterSignIn } from '~/companion/openrouter'
import { storageFailureText } from '~/companion/storage-error'

/**
 * Bring your own key. A learner who hands over their own model key gets lessons and
 * answers written against it, and those are never counted. Since 7 Nov 2026 that is
 * true on Free as well, where it is one of the ways to AI at all (Free has none of
 * its own), so "Sign in with OpenRouter" sits first: one click, no key to copy
 * (companion/openrouter.ts). The secret is only ever sent up — the list shows the
 * last four characters, never the whole thing.
 *
 * Overlay difference (DEV-93): a third provider, Custom (OpenAI-compatible), stores a
 * base URL + fast/smart model ids + key on the server (DEV-89 contract). The "In use"
 * summary names the active provider and models; a saved key is never echoed back.
 */
type CredentialRow = Credential & {
  base_url?: string | null
  models?: { fast: string; smart: string } | null
}

const credentials = useCredentials()
const toast = useToast()
const { t } = useI18n()

const DEFAULT_PROVIDER = 'openrouter'

const providers = computed(() => [
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'deepseek', label: 'DeepSeek' },
  { value: 'custom', label: t('selfhosted.m4.provider.customOption') },
])

const items = computed(() => credentials.items.value as CredentialRow[])
const active = computed(() => items.value.find((item) => item.active) ?? null)
const isCustom = computed(() => provider.value === 'custom')

const adding = ref(false)
const provider = ref<string>(DEFAULT_PROVIDER)
const key = ref('')
const label = ref('')
const baseUrl = ref('')
const fastModel = ref('')
const smartModel = ref('')

const addError = ref<string | null>(null)
const errors = reactive<Record<'provider' | 'baseUrl' | 'fast' | 'smart' | 'key' | 'label', string | null>>({
  provider: null,
  baseUrl: null,
  fast: null,
  smart: null,
  key: null,
  label: null,
})

function clearErrors(): void {
  errors.provider = null
  errors.baseUrl = null
  errors.fast = null
  errors.smart = null
  errors.key = null
  errors.label = null
}

watch(provider, () => {
  clearErrors()
  addError.value = null
})

// Client-only: the desktop app's app:// origin can't be come back to from openrouter.ai.
const openRouterSignIn = ref(false)
const signingIn = ref(false)
onMounted(() => {
  openRouterSignIn.value = canSignInWithOpenRouter()
})

async function signInWithOpenRouter(): Promise<void> {
  signingIn.value = true
  try {
    await startOpenRouterSignIn()
  } catch {
    signingIn.value = false
    toast.error('Could not open OpenRouter. Try again, or paste a key instead.')
  }
}

onMounted(() => {
  if (credentials.items.value.length === 0) void credentials.load()
})

function providerLabel(value: string): string {
  return providers.value.find((p) => p.value === value)?.label ?? value
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

function providerDisplay(item: CredentialRow): string {
  if (item.provider === 'custom') {
    const host = item.base_url ? hostOf(item.base_url) : ''
    return host ? `${t('selfhosted.m4.provider.customBadge')} (${host})` : t('selfhosted.m4.provider.customBadge')
  }
  return providerLabel(item.provider)
}

const summary = computed(() => {
  const current = active.value
  if (!current) return ''
  const name = providerDisplay(current)
  const fast = current.models?.fast?.trim() ?? ''
  const smart = current.models?.smart?.trim() ?? ''
  if (fast || smart) {
    return t('selfhosted.m4.provider.currentWithModels', {
      provider: name,
      fast: fast || smart,
      smart: smart || fast,
    })
  }
  return t('selfhosted.m4.provider.current', { provider: name })
})

function reset(): void {
  key.value = ''
  label.value = ''
  baseUrl.value = ''
  fastModel.value = ''
  smartModel.value = ''
  provider.value = DEFAULT_PROVIDER
  addError.value = null
  clearErrors()
  adding.value = false
}

function normaliseBaseUrl(value: string): { url?: string; error?: string } {
  const raw = value.trim()
  if (!raw) return { error: t('selfhosted.m4.provider.errUrlRequired') }
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return { error: t('selfhosted.m4.provider.errUrlInvalid') }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { error: t('selfhosted.m4.provider.errUrlInvalid') }
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { error: t('selfhosted.m4.provider.errUrlInvalid') }
  }
  if (!parsed.hostname) return { error: t('selfhosted.m4.provider.errUrlInvalid') }
  if (/(^|\.)bilimind\.com$/i.test(parsed.hostname)) {
    return { error: t('selfhosted.m4.provider.errOfficial') }
  }
  const path = parsed.pathname.replace(/\/+$/, '')
  return { url: `${parsed.protocol}//${parsed.host}${path}` }
}

function focusField(id: string): void {
  if (!import.meta.client) return
  void nextTick(() => document.getElementById(id)?.focus())
}

function validate(): boolean {
  let firstInvalid: string | null = null
  const mark = (id: string): void => {
    if (!firstInvalid) firstInvalid = id
  }

  if (isCustom.value) {
    const url = normaliseBaseUrl(baseUrl.value)
    if (url.error) {
      errors.baseUrl = url.error
      mark('cred-base-url')
    }
    const fast = fastModel.value.trim()
    if (!fast || /\s/.test(fast) || fast.length > 200) {
      errors.fast = t('selfhosted.m4.provider.errFastRequired')
      mark('cred-fast-model')
    }
    const smart = smartModel.value.trim()
    if (smart && (/\s/.test(smart) || smart.length > 200)) {
      errors.smart = t('selfhosted.m4.provider.errSmartRequired')
      mark('cred-smart-model')
    }
    const secret = key.value.trim()
    if (!secret || /\s/.test(secret) || secret.length > 500) {
      errors.key = t('selfhosted.m4.provider.errKeyRequired')
      mark('cred-key')
    }
  } else if (key.value.trim().length < 8) {
    errors.key = 'That key looks too short.'
    mark('cred-key')
  }

  if (firstInvalid) {
    focusField(firstInvalid)
    return false
  }
  return true
}

async function submit(): Promise<void> {
  if (credentials.working.value) return
  addError.value = null
  clearErrors()
  if (!validate()) return

  try {
    if (isCustom.value) {
      const url = normaliseBaseUrl(baseUrl.value)
      const smart = smartModel.value.trim()
      const payload = {
        provider: 'custom',
        base_url: url.url,
        models: smart ? { fast: fastModel.value.trim(), smart } : { fast: fastModel.value.trim() },
        key: key.value.trim(),
        ...(label.value.trim() ? { label: label.value.trim() } : {}),
      } as unknown as Parameters<typeof credentials.add>[0]
      await credentials.add(payload)
      toast.success(t('selfhosted.m4.provider.saved'))
      reset()
      return
    }

    await credentials.add({
      provider: provider.value,
      key: key.value.trim(),
      label: label.value.trim() || undefined,
    })
    toast.success('Key added. Your AI now runs on it.')
    reset()
  } catch (raw) {
    const error = raw instanceof ApiError ? raw : toApiError(raw)
    if (error.status === 401) return
    if (error.isValidation) {
      errors.provider = error.first('provider') ?? null
      errors.baseUrl = error.first('base_url') ?? null
      errors.fast = error.first('models.fast') ?? null
      errors.smart = error.first('models.smart') ?? null
      errors.key = error.first('key') ?? null
      errors.label = error.first('label') ?? null
      const firstId = errors.provider
        ? 'cred-provider'
        : errors.baseUrl
          ? 'cred-base-url'
          : errors.fast
            ? 'cred-fast-model'
            : errors.smart
              ? 'cred-smart-model'
              : errors.key
                ? 'cred-key'
                : errors.label
                  ? 'cred-label'
                  : null
      if (firstId) {
        focusField(firstId)
      } else {
        addError.value = error.message
      }
      return
    }
    const storage = storageFailureText(error)
    if (storage) {
      addError.value = storage
      return
    }
    if (isCustom.value) {
      addError.value = `${t('selfhosted.m4.provider.errSave')} ${error.message}`.trim()
    } else {
      errors.key = error.first('key') ?? null
      if (!errors.key) addError.value = error.message
    }
  }
}

async function activate(item: CredentialRow): Promise<void> {
  try {
    await credentials.activate(item.id)
    toast.success(t('selfhosted.m4.provider.switched'))
  } catch (raw) {
    const storage = storageFailureText(raw)
    const fallback = t('selfhosted.m4.provider.errSwitch')
    toast.error(storage ? { title: fallback, body: storage } : fallback)
  }
}

async function remove(item: CredentialRow): Promise<void> {
  try {
    await credentials.remove(item.id)
    toast.info('Key removed.')
  } catch (raw) {
    const storage = storageFailureText(raw)
    toast.error(storage ? { title: 'Could not remove that key.', body: storage } : 'Could not remove that key.')
  }
}

function menuFor(item: CredentialRow): MenuAction[] {
  return [
    {
      label: 'Remove key',
      icon: 'trash',
      destructive: true,
      run: () => remove(item),
    },
  ]
}
</script>

<template>
  <section>
    <header class="mb-5">
      <h2 class="text-[16px] font-semibold tracking-[-0.015em] text-text">
        API keys
      </h2>
      <p class="mt-1 max-w-[60ch] text-[13px] leading-relaxed text-text-muted">
        Lessons and answers are written with your own key. It stays on this computer.
      </p>
    </header>

    <p
      v-if="summary"
      class="mb-3 text-[13.5px] leading-relaxed break-words text-text-muted"
      aria-live="polite"
    >
      {{ summary }}
    </p>

    <div
      v-if="credentials.loading.value && items.length === 0"
      class="flex flex-col gap-2.5"
    >
      <UiSkeleton
        v-for="n in 2"
        :key="n"
        class="h-16 w-full rounded-xl"
      />
    </div>

    <template v-else>
      <ul
        v-if="items.length"
        class="flex flex-col gap-2.5"
      >
        <li
          v-for="item in items"
          :key="item.id"
          class="flex items-center gap-3.5 rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--border),var(--shadow-raised)] p-3.5"
        >
          <span
            class="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-brand"
          >
            <UiIcon
              name="key"
              :size="17"
            />
          </span>

          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <p class="truncate text-[13.5px] font-medium text-text">
                {{ item.label || providerLabel(item.provider) }}
              </p>
              <UiBadge
                v-if="item.active"
                tone="success"
                dot
              >
                In use
              </UiBadge>
            </div>
            <p
              v-if="item.provider === 'custom'"
              class="mt-0.5 text-[12.5px] break-words text-text-muted"
            >
              {{ t('selfhosted.m4.provider.customBadge') }}
              <template v-if="item.base_url">
                · <span :title="item.base_url">{{ hostOf(item.base_url) }}</span>
              </template>
              <template v-if="item.models?.fast">
                · fast: {{ item.models.fast }}
              </template>
              <template v-if="item.models?.smart">
                · smart: {{ item.models.smart }}
              </template>
              <template v-if="item.last_four">
                <span class="text-text-faint">· ends in</span>
                <span class="code-chip ml-1">{{ item.last_four }}</span>
              </template>
            </p>
            <p
              v-else
              class="mt-0.5 text-[12.5px] text-text-muted"
            >
              {{ providerLabel(item.provider) }}
              <span class="text-text-faint">· ends in</span>
              <span class="code-chip ml-1">{{ item.last_four }}</span>
            </p>
          </div>

          <UiBtn
            v-if="!item.active"
            variant="secondary"
            size="sm"
            :loading="credentials.working.value"
            @click="activate(item)"
          >
            Use this key
          </UiBtn>

          <UiMenu
            :actions="menuFor(item)"
            title="Key options"
          />
        </li>
      </ul>

      <UiEmptyState
        v-else
        icon="key"
        title="No key yet"
        :description="t('selfhosted.m4.provider.emptyHint')"
        size="inline"
      />
    </template>

    <!-- Add a key: signed in through OpenRouter, or pasted -->
    <div class="mt-4">
      <div
        v-if="!adding"
        class="flex flex-wrap items-center gap-2"
      >
        <UiBtn
          v-if="openRouterSignIn"
          variant="primary"
          icon="key"
          :loading="signingIn"
          @click="signInWithOpenRouter"
        >
          Sign in with OpenRouter
        </UiBtn>
        <UiBtn
          variant="secondary"
          icon="plus"
          @click="adding = true"
        >
          Paste your own key
        </UiBtn>
      </div>

      <form
        v-else
        class="rounded-[18px] bg-surface shadow-[0_0_0_1px_var(--border),var(--shadow-raised)] p-4 sm:p-5"
        novalidate
        @submit.prevent="submit"
      >
        <p
          v-if="addError"
          class="mb-3 flex items-start gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-text"
          role="alert"
        >
          <UiIcon
            name="alert"
            :size="14"
            class="mt-px shrink-0"
          />
          {{ addError }}
        </p>

        <div class="flex flex-col gap-3.5">
          <div class="flex w-full flex-col gap-1.5">
            <label
              for="cred-provider"
              class="text-[12.5px] font-medium text-text-muted"
            >
              Provider
            </label>
            <div
              class="relative flex items-center rounded-[14px] border border-border-field bg-surface-mute"
            >
              <select
                id="cred-provider"
                v-model="provider"
                class="h-9.5 w-full cursor-pointer appearance-none bg-transparent pr-9 pl-3 text-[13.5px] outline-none"
              >
                <option
                  v-for="p in providers"
                  :key="p.value"
                  :value="p.value"
                >
                  {{ p.label }}
                </option>
              </select>
              <UiIcon
                name="chevron-down"
                :size="15"
                class="pointer-events-none absolute right-3 text-text-faint"
              />
            </div>
            <p
              v-if="errors.provider"
              role="alert"
              class="text-[12.5px] text-danger"
            >
              {{ errors.provider }}
            </p>
          </div>

          <template v-if="isCustom">
            <UiTextField
              id="cred-base-url"
              v-model="baseUrl"
              :label="t('selfhosted.m4.provider.baseUrl')"
              type="url"
              placeholder="https://api.example.com/v1"
              autocomplete="off"
              :error="errors.baseUrl"
            />
            <UiTextField
              id="cred-fast-model"
              v-model="fastModel"
              :label="t('selfhosted.m4.provider.fastModel')"
              placeholder="gpt-4o-mini"
              autocomplete="off"
              :error="errors.fast"
            />
            <UiTextField
              id="cred-smart-model"
              v-model="smartModel"
              :label="t('selfhosted.m4.provider.smartModel')"
              placeholder="gpt-4o"
              autocomplete="off"
              :hint="t('selfhosted.m4.provider.smartHint')"
              :error="errors.smart"
            />
          </template>

          <UiTextField
            id="cred-key"
            v-model="key"
            label="Secret key"
            type="password"
            placeholder="Paste your key"
            autocomplete="off"
            icon="lock"
            :error="errors.key"
          />

          <UiTextField
            id="cred-label"
            v-model="label"
            label="Label"
            placeholder="Optional — e.g. Personal key"
            hint="Just so you can tell your keys apart."
            :error="errors.label"
          />
        </div>

        <div class="mt-4 flex items-center gap-2">
          <UiBtn
            type="submit"
            variant="primary"
            :loading="credentials.working.value"
            :disabled="credentials.working.value"
          >
            Save key
          </UiBtn>
          <UiBtn
            variant="ghost"
            @click="reset"
          >
            Cancel
          </UiBtn>
        </div>
      </form>
    </div>
  </section>
</template>
