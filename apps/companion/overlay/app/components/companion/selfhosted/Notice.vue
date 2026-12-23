<script setup lang="ts">
/**
 * Self-hosted identity: an unofficial build of the open-source BiliMind repository, under AGPL-3.0.
 * Compact is the two-line login footer; the full form is the "About this instance" block in Settings.
 */
const { t } = useI18n()

const props = withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })

const SOURCE_URL = 'https://github.com/bilimind/desktop'
const version = ref<string | null>(null)

/** The web host serves `/api/health`; the desktop shell's in-process API does not, so desktop must not ask. */
function isWebHost(): boolean {
  const base = String(useRuntimeConfig().public.apiBase ?? '')
  return /^https?:\/\//i.test(base) || base.replace(/\/+$/, '') === '/api'
}

onMounted(async () => {
  if (props.compact || !isWebHost()) return
  try {
    const health = await useApi().get<{ ok?: boolean; version?: unknown }>('/health')
    if (typeof health?.version === 'string' && health.version.trim()) version.value = health.version.trim()
  } catch {
    // No health answer: omit the Version row rather than show a made-up value.
  }
})
</script>

<template>
  <div
    v-if="compact"
    class="text-center text-[12.5px] leading-relaxed text-text-muted"
  >
    <p>{{ t('selfhosted.identity.footer') }}</p>
    <p class="mt-1">
      <a
        :href="SOURCE_URL"
        target="_blank"
        rel="noopener noreferrer"
        class="font-medium text-text underline underline-offset-4 hover:no-underline"
      >{{ t('selfhosted.identity.source') }}</a>
      · {{ t('selfhosted.identity.license') }}
    </p>
  </div>

  <section
    v-else
    class="mt-8 border-t border-border-rule pt-6"
  >
    <h2 class="text-[15px] font-semibold text-text">
      {{ t('selfhosted.identity.aboutTitle') }}
    </h2>
    <p class="mt-1 text-[14px] leading-relaxed text-text-muted">
      {{ t('selfhosted.identity.aboutText') }}
    </p>
    <dl class="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[13.5px]">
      <dt class="text-text-muted">
        {{ t('selfhosted.identity.basedOn') }}
      </dt>
      <dd class="min-w-0 text-text">
        <a
          :href="SOURCE_URL"
          target="_blank"
          rel="noopener noreferrer"
          class="font-medium break-words text-text underline underline-offset-4 hover:no-underline"
        >{{ t('selfhosted.identity.basedOnValue') }}</a>
      </dd>
      <dt class="text-text-muted">
        {{ t('selfhosted.identity.licenseLabel') }}
      </dt>
      <dd class="text-text">
        {{ t('selfhosted.identity.license') }}
      </dd>
      <template v-if="version">
        <dt class="text-text-muted">
          {{ t('selfhosted.identity.version') }}
        </dt>
        <dd class="num text-text">
          v{{ version }}
        </dd>
      </template>
    </dl>
  </section>
</template>
