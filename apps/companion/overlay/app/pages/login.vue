<script setup lang="ts">
import { toApiError } from '~/composables/useApi'

/**
 * The sign-in door: one operator-set password for a single-user self-hosted instance.
 * The global guard already sends signed-out visits here with `?next=`; `useAuth` owns the
 * session, so this page owns only the form and its states.
 */
definePageMeta({ layout: false })
useAppTheme()

const { t } = useI18n()
const route = useRoute()
const auth = useAuth()
const toast = useToast()

useHead({ title: () => t('auth.login.seoTitle') })

const password = ref('')
const passwordError = ref('')
const errorMessage = ref('')
const rateLimited = ref(false)
const submitting = ref(false)
const cooldown = ref(0)
const passwordField = useTemplateRef<{ focus: () => void; $el?: HTMLElement } | null>('passwordField')

let cooldownTimer: ReturnType<typeof setInterval> | null = null

/** `next` comes from the URL and is untrusted: same-origin path only, never back to an auth page. */
function safeNext(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return null
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null
  if (/^\/(login|register)(?:[/?#]|$)/.test(raw)) return null
  return raw
}

const nextTarget = computed(() => safeNext(route.query.next))
const hasNext = computed(() => nextTarget.value !== null)

const formError = computed(() => {
  if (rateLimited.value && cooldown.value > 0) {
    return `${t('selfhosted.login.rateLimited')} ${t('selfhosted.login.retryIn', { n: cooldown.value })}`
  }
  return errorMessage.value
})

watch(password, () => {
  if (passwordError.value) passwordError.value = ''
})

function stopCooldown(): void {
  if (cooldownTimer !== null) {
    clearInterval(cooldownTimer)
    cooldownTimer = null
  }
}

function startCooldown(seconds: number): void {
  stopCooldown()
  cooldown.value = Math.max(1, Math.ceil(seconds))
  cooldownTimer = setInterval(() => {
    cooldown.value = Math.max(0, cooldown.value - 1)
    if (cooldown.value === 0) {
      stopCooldown()
      rateLimited.value = false
      errorMessage.value = ''
    }
  }, 1000)
}

async function focusPassword(select = false): Promise<void> {
  await nextTick()
  passwordField.value?.focus()
  if (select) passwordField.value?.$el?.querySelector('input')?.select()
}

function handleFailure(error: unknown): void {
  const err = toApiError(error)
  if (err.status === 401) {
    errorMessage.value = t('auth.login.mismatchError')
    void focusPassword(true)
  } else if (err.status === 429) {
    const body = err.data as { retry_after?: unknown } | null
    const retry = typeof body?.retry_after === 'number' ? body.retry_after : 0
    if (retry > 0) {
      rateLimited.value = true
      startCooldown(retry)
    } else {
      errorMessage.value = t('selfhosted.login.rateLimited')
    }
  } else if (err.status === 0) {
    errorMessage.value = t('selfhosted.login.network')
  } else if (err.status === 422) {
    const fieldMessage = err.first('password')
    if (fieldMessage) {
      passwordError.value = fieldMessage
      void focusPassword()
    } else {
      errorMessage.value = err.message || t('selfhosted.login.server')
    }
  } else {
    errorMessage.value = err.message || t('selfhosted.login.server')
  }
}

async function submit(): Promise<void> {
  if (submitting.value || cooldown.value > 0) return
  errorMessage.value = ''
  rateLimited.value = false
  if (!password.value) {
    passwordError.value = t('selfhosted.login.requiredPassword')
    void focusPassword()
    return
  }
  submitting.value = true
  try {
    // The single-user host validates only the password; `email` keeps the shared LoginPayload shape.
    await auth.login({ email: '', password: password.value })
    toast.success(t('selfhosted.login.signedIn'))
    await navigateTo(nextTarget.value ?? '/app', { replace: true })
  } catch (error) {
    handleFailure(error)
  } finally {
    submitting.value = false
  }
}

onBeforeUnmount(stopCooldown)
</script>

<template>
  <div class="flex min-h-dvh flex-col bg-bg text-text">
    <main class="flex flex-1 items-center justify-center px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-12">
      <div class="w-full max-w-[420px]">
        <UiCard
          pad="lg"
          class="shadow-[var(--shadow-raised)]"
        >
          <div class="flex items-center gap-2.5">
            <UiBrandMark class="size-10" />
            <span class="font-display text-[20px] font-semibold tracking-[-0.025em]">BiliMind</span>
            <UiBadge
              tone="outline"
              size="xs"
            >
              {{ t('selfhosted.badge') }}
            </UiBadge>
          </div>

          <h1 class="t-head mt-5 text-[28px] sm:text-[32px]">
            {{ t('auth.login.title') }}
          </h1>
          <p class="mt-1 text-[14.5px] leading-relaxed text-text-muted">
            {{ t('auth.login.sub') }}
          </p>

          <p
            v-if="hasNext"
            class="mt-4 rounded-[12px] border border-border-rule bg-surface-mute px-3.5 py-2.5 text-[13px] leading-relaxed text-text-muted"
          >
            {{ t('selfhosted.login.continue') }}
          </p>

          <form
            class="mt-5 grid gap-4"
            novalidate
            @submit.prevent="submit"
          >
            <p
              v-if="formError"
              role="alert"
              class="flex items-start gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-text"
            >
              <UiIcon
                name="alert"
                :size="14"
                class="mt-0.5 shrink-0"
              />
              <span>{{ formError }}</span>
            </p>

            <UiTextField
              id="login-password"
              ref="passwordField"
              v-model="password"
              type="password"
              :label="t('auth.login.password')"
              size="lg"
              autocomplete="current-password"
              :placeholder="t('auth.login.passwordPh')"
              :error="passwordError"
              :disabled="submitting"
              :required="true"
              autofocus
            />

            <UiBtn
              type="submit"
              variant="primary"
              size="lg"
              block
              :loading="submitting"
              :disabled="cooldown > 0"
              :aria-busy="submitting || undefined"
            >
              {{ t('auth.login.signIn') }}
            </UiBtn>

            <p
              role="status"
              class="sr-only"
            >
              {{ submitting ? t('selfhosted.login.working') : '' }}
            </p>
          </form>

          <p class="mt-4 text-[12.5px] leading-relaxed text-text-muted">
            {{ t('selfhosted.login.singleUser') }}
          </p>
        </UiCard>

        <CompanionSelfhostedNotice
          compact
          class="mt-5 px-1"
        />
      </div>
    </main>
  </div>
</template>
