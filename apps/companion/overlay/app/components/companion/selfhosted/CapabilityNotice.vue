<script setup lang="ts">
/**
 * One way to say "this ability isn't available here": what's off, why, the link that changes it,
 * and a Try again that re-reads the capability from the server (so a setting changed in another
 * tab shows up without a reload). Static text on purpose — an unconfigured ability is a state,
 * not a fault, so it is never an alert and never announces itself; a real failure gets its own.
 */
import { useCapabilities, type CapabilityId } from '~/companion/capabilities'

const props = withDefaults(
  defineProps<{
    capability?: 'tts' | 'stt' | 'image' | 'vision'
    /** `off` = the service is there and switched off; default = no service is set up. */
    status?: 'blocked' | 'off'
    title?: string
    body?: string
    /** Link label; '' hides the link. */
    action?: string
    actionTo?: string
    icon?: string
    compact?: boolean
    /** Show the Try again button that re-reads the capability state. */
    retry?: boolean
  }>(),
  { status: 'blocked', actionTo: '/app/settings?section=keys', compact: true, retry: true },
)

const { t } = useI18n()
const caps = useCapabilities()

const ICON: Record<'tts' | 'stt' | 'image' | 'vision', string> = {
  tts: 'speaker',
  stt: 'mic',
  image: 'image',
  vision: 'image',
}

const ACTION_KEY: Record<'tts' | 'stt' | 'image' | 'vision', string> = {
  tts: 'selfhosted.m5.voice.settingsLink',
  stt: 'selfhosted.m5.voice.settingsLink',
  image: 'selfhosted.m5.illustration.settingsLink',
  vision: 'selfhosted.m5.vision.openSettings',
}

const ID_OF: Record<'tts' | 'stt' | 'image' | 'vision', CapabilityId> = {
  tts: 'tts',
  stt: 'stt',
  image: 'image_generation',
  vision: 'vision',
}

const checking = ref(false)
const stillOff = ref(false)

const iconName = computed(() => props.icon ?? (props.capability ? ICON[props.capability] : 'lock'))

const titleText = computed(() => {
  if (props.title) return props.title
  if (!props.capability) return ''
  return props.status === 'off'
    ? t(`selfhosted.m5.capabilities.notice.${props.capability}.offTitle`)
    : t(`selfhosted.m5.capabilities.notice.${props.capability}.title`)
})

const bodyText = computed(() => {
  if (props.body) return props.body
  if (!props.capability) return ''
  return props.status === 'off'
    ? t(`selfhosted.m5.capabilities.notice.${props.capability}.offBody`)
    : t(`selfhosted.m5.capabilities.notice.${props.capability}.body`)
})

const actionText = computed(() => {
  if (props.action !== undefined) return props.action
  return props.capability ? t(ACTION_KEY[props.capability]) : ''
})

function hideRetry(): void {
  stillOff.value = false
}

/** Re-read the capability from the server; if it is ready now the parent swaps to the real control. */
async function retry(): Promise<void> {
  if (checking.value) return
  checking.value = true
  stillOff.value = false
  try {
    await caps.ensure(true)
  } finally {
    checking.value = false
  }
  if (props.capability && caps.gate(ID_OF[props.capability]).state === 'blocked') stillOff.value = true
}

watch(
  () => [props.capability, props.status, props.title, props.body],
  hideRetry,
)
</script>

<template>
  <div
    class="grid gap-1 rounded-[12px] border border-border-rule bg-surface-mute px-3.5 py-2.5"
    :class="compact ? '' : 'px-4 py-3'"
  >
    <p class="flex items-start gap-2 text-[13px] leading-relaxed text-text-muted">
      <UiIcon
        :name="iconName"
        :size="14"
        class="mt-0.5 shrink-0 text-text-soft"
      />
      <span><strong class="font-semibold text-text">{{ titleText }}</strong><template v-if="bodyText">{{ ' ' }}{{ bodyText }}</template></span>
    </p>
    <div
      v-if="actionText || retry"
      class="ml-[22px] flex flex-wrap items-center gap-x-3 gap-y-1"
    >
      <NuxtLink
        v-if="actionText"
        :to="actionTo"
        class="justify-self-start text-[12.5px] font-semibold text-brand underline underline-offset-4 hover:no-underline"
      >
        {{ actionText }}
      </NuxtLink>
      <button
        v-if="retry"
        type="button"
        class="cursor-pointer text-[12.5px] font-semibold text-text-muted underline underline-offset-4 hover:text-text disabled:opacity-60"
        :disabled="checking"
        :aria-busy="checking || undefined"
        @click="retry"
      >
        {{ t('common.retry') }}
      </button>
    </div>
    <p
      v-if="stillOff"
      role="status"
      class="ml-[22px] text-[12px] leading-relaxed text-text-muted"
    >
      {{ t('selfhosted.m5.capabilities.recheckStillOff') }}
    </p>
  </div>
</template>
