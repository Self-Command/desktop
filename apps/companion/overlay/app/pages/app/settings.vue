<script setup lang="ts">
/**
 * Settings. The desktop app keeps its M1 four sections (AI key, Spending, Preferences,
 * Local logs); the self-hosted web host shows every official tab plus Spending and
 * Local logs (DEV-88 §2). The section lives in the URL (`?section=`) so a link, refresh
 * or second device lands on the same tab.
 */
import { isDesktopApp } from '~/companion/platform'
import { resolveSettingsSection } from '~/companion/settings-section'

definePageMeta({ layout: 'companion' })
useSeoMeta({ title: 'Settings · BiliMind' })

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const desktop = computed(() => isDesktopApp())

const desktopSections = computed(() => [
  { id: 'keys', label: 'AI key' },
  { id: 'spending', label: 'Spending' },
  { id: 'preferences', label: 'Preferences' },
  { id: 'logs', label: t('selfhosted.logs.tab') },
] as const)

const webSections = computed(() => [
  { id: 'usage', label: t('settings.tabs.usage') },
  { id: 'spending', label: t('selfhosted.m4.tabs.spending') },
  { id: 'preferences', label: t('settings.tabs.preferences') },
  { id: 'integrations', label: t('settings.tabs.integrations') },
  { id: 'account', label: t('settings.tabs.account') },
  { id: 'plan', label: t('settings.tabs.plan') },
  { id: 'keys', label: t('settings.tabs.keys') },
  { id: 'team', label: t('settings.tabs.team') },
  { id: 'logs', label: t('selfhosted.logs.tab') },
] as const)

const sections = computed(() => (desktop.value ? desktopSections.value : webSections.value))
const fallback = computed(() => (desktop.value ? 'keys' : 'usage'))
const sectionState = computed(() =>
  resolveSettingsSection(sections.value.map((s) => s.id), route.query.section, fallback.value),
)
const active = computed(() => sectionState.value.active)

function open(id: string): void {
  const query: Record<string, string | string[] | null> = {}
  for (const [key, value] of Object.entries(route.query)) {
    // `open` is an Integrations deep link; leaving that tab drops it so returning doesn't reopen the sheet.
    if (key === 'open' && id !== 'integrations') continue
    if (value !== undefined) query[key] = Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : value
  }
  query.section = id
  void router.replace({ query })
}

watch(
  () => sectionState.value.normalizedTo,
  (id) => {
    if (id !== null) open(id)
  },
  { immediate: true },
)
</script>

<template>
  <div class="mx-auto w-full max-w-[720px] px-5 py-8 min-[900px]:py-10">
    <h1 class="t-head text-[28px] min-[900px]:text-[36px]">
      Settings
    </h1>

    <nav
      class="om-tabs -mx-1 mt-5 flex gap-1 overflow-x-auto border-b border-border-rule px-1"
      aria-label="Settings"
    >
      <button
        v-for="section in sections"
        :key="section.id"
        type="button"
        :aria-current="active === section.id ? 'page' : undefined"
        :class="[
          '-mb-px h-10 shrink-0 cursor-pointer border-b-2 px-3 text-[14px] font-medium transition-colors',
          active === section.id ? 'border-ink text-text' : 'border-transparent text-text-muted hover:text-text',
        ]"
        @click="open(section.id)"
      >
        {{ section.label }}
      </button>
    </nav>

    <div class="mt-6">
      <template v-if="active === 'keys'">
        <CompanionSettingsKeyStorage />
        <AccountApiKeys />
        <CompanionSettingsCapabilities v-if="!desktop" />
      </template>
      <CompanionSettingsSpending v-else-if="active === 'spending'" />
      <template v-else-if="active === 'preferences'">
        <CompanionSettingsPreferences />
        <CompanionSelfhostedNotice />
      </template>
      <CompanionSettingsUsage v-else-if="active === 'usage'" />
      <CompanionSettingsIntegrations v-else-if="active === 'integrations'" />
      <CompanionSettingsAccount v-else-if="active === 'account'" />
      <CompanionSettingsPlanBilling v-else-if="active === 'plan'" />
      <CompanionSettingsTeam v-else-if="active === 'team'" />
      <CompanionSettingsLocalLogs v-else />
    </div>
  </div>
</template>
