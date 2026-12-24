<script setup lang="ts">
/**
 * Usage on a self-hosted instance: the real AI spend from the local ledger, which the
 * engine, the Spending tab and the CLI all read. No plan, credits or packs exist here,
 * so none are drawn.
 */
import { toApiError } from '~/composables/useApi'
import { stageLabelKey } from '~/companion/integrations/usage-stages'

interface UsageStage {
  stage: string
  usd: number
  percent: number
}

interface UsageWindow {
  percent: number
  resets_at: string | null
}

interface SelfHostedUsage {
  plan?: string
  plan_ai?: boolean
  own_key?: boolean
  session?: UsageWindow
  week?: UsageWindow
  credits?: number
  credits_expire_at?: string | null
  packs?: unknown[]
  on?: UsageStage[]
  today_usd: number
  week_usd: number
  caps?: { run_usd: number; day_usd: number }
}

const { t } = useI18n()
const api = useApi()
const credentials = useCredentials()

const loading = ref(true)
const error = ref<string | null>(null)
const usage = ref<SelfHostedUsage | null>(null)
const hasKey = ref(true)

function money(value: number): string {
  if (!Number.isFinite(value)) return '$0.00'
  return value > 0 && value < 0.01 ? '<$0.01' : `$${value.toFixed(2)}`
}

const todayUsd = computed(() => usage.value?.today_usd ?? 0)
const weekUsd = computed(() => usage.value?.week_usd ?? 0)
const dayCap = computed(() => usage.value?.caps?.day_usd ?? 0)

const percent = computed(() => {
  if (dayCap.value <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((todayUsd.value / dayCap.value) * 100)))
})
const limitReached = computed(() => dayCap.value > 0 && todayUsd.value >= dayCap.value)
const resetWhen = computed(() => {
  const iso = usage.value?.session?.resets_at ?? null
  return iso ? fmtDate(iso, { hour: 'numeric', minute: '2-digit' }) : ''
})
const isEmpty = computed(() => todayUsd.value === 0 && weekUsd.value === 0)

const byStage = computed(() => {
  const shares = new Map<string, { usd: number; percent: number }>()
  for (const row of usage.value?.on ?? []) {
    const key = stageLabelKey(row.stage)
    const current = shares.get(key) ?? { usd: 0, percent: 0 }
    shares.set(key, { usd: current.usd + row.usd, percent: current.percent + row.percent })
  }
  return [...shares]
    .map(([key, value]) => ({ name: t(key), percent: value.percent, usd: value.usd }))
    .sort((a, b) => b.percent - a.percent)
    .filter((row) => row.percent > 0 || row.usd > 0)
})

async function load(): Promise<void> {
  loading.value = true
  error.value = null
  try {
    const [view] = await Promise.all([api.get<SelfHostedUsage>('/companion/usage'), credentials.load()])
    usage.value = view
    // A failed credentials read is not proof there is no key: show the ledger instead of guidance.
    hasKey.value = Boolean(credentials.error.value) || credentials.items.value.length > 0
  } catch (raw) {
    const apiError = toApiError(raw)
    if (apiError.status === 401) return
    error.value = apiError.message || t('selfhosted.m4.usage.loadFailed')
  } finally {
    loading.value = false
  }
}

onMounted(() => void load())
</script>

<template>
  <section class="grid gap-6">
    <div>
      <h2 class="t-head text-[19px]">
        {{ t('settings.tabs.usage') }}
      </h2>
      <p class="mt-1 max-w-[60ch] text-[14px] leading-relaxed text-text-muted">
        {{ t('selfhosted.m4.usage.intro') }}
      </p>
    </div>

    <div
      v-if="loading"
      role="status"
    >
      <span class="sr-only">{{ t('common.loading') }}</span>
      <div
        class="grid gap-3"
        aria-hidden="true"
      >
        <UiSkeleton
          v-for="n in 3"
          :key="n"
          class="h-12 w-full rounded-xl"
        />
      </div>
    </div>

    <div
      v-else-if="error"
      role="alert"
      class="flex flex-col items-center gap-2 rounded-[22px] bg-surface px-6 py-10 text-center"
    >
      <p class="t-head text-[16px]">
        {{ t('selfhosted.m4.usage.loadFailed') }}
      </p>
      <p class="text-[13.5px] text-text-muted">
        {{ error }}
      </p>
      <UiBtn
        variant="primary"
        size="lg"
        class="mt-2"
        @click="load"
      >
        {{ t('common.retry') }}
      </UiBtn>
    </div>

    <UiEmptyState
      v-else-if="!hasKey"
      icon="key"
      size="inline"
      :title="t('selfhosted.m4.usage.noKeyTitle')"
      :description="t('selfhosted.m4.usage.noKeyBody')"
    >
      <UiBtn
        variant="primary"
        icon="key"
        to="/app/settings?section=keys"
      >
        {{ t('selfhosted.m4.usage.addKey') }}
      </UiBtn>
    </UiEmptyState>

    <template v-else-if="usage">
      <ul class="divide-y divide-border-rule border-y border-border-rule">
        <li class="grid gap-2 py-4">
          <div class="flex items-baseline justify-between gap-4">
            <p class="text-[15.5px] font-semibold">
              {{ t('selfhosted.m4.usage.today') }}
            </p>
            <p
              class="num text-[15.5px] font-semibold"
              :class="limitReached ? 'text-danger-text' : 'text-text'"
            >
              {{ money(todayUsd) }}
              <span class="font-normal text-text-muted">of {{ money(dayCap) }}</span>
            </p>
          </div>
          <div
            class="h-1.5 overflow-hidden rounded-full bg-surface-track"
            role="progressbar"
            :aria-label="t('selfhosted.m4.usage.today')"
            :aria-valuenow="percent"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <div
              class="h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
              :class="limitReached || percent >= 100 ? 'bg-danger-text' : 'bg-inverse'"
              :style="{ width: `${percent}%` }"
            />
          </div>
          <p class="text-[13.5px] text-text-muted">
            {{ t('selfhosted.m4.usage.percentOfLimit', { n: percent }) }}
            <template v-if="resetWhen">
              · {{ t('selfhosted.m4.usage.resetsAt', { when: resetWhen }) }}
            </template>
          </p>
          <p
            v-if="limitReached"
            class="text-[13.5px] font-medium text-danger-text"
          >
            {{ t('selfhosted.m4.usage.limitReached') }}
          </p>
        </li>
        <li class="grid gap-2 py-4">
          <div class="flex items-baseline justify-between gap-4">
            <p class="text-[15.5px] font-semibold">
              {{ t('selfhosted.m4.usage.week') }}
            </p>
            <p class="num text-[15.5px] font-semibold text-text">
              {{ money(weekUsd) }}
            </p>
          </div>
          <p class="text-[13.5px] text-text-muted">
            {{ t('selfhosted.m4.usage.weekSub', { days: 7 }) }}
          </p>
        </li>
      </ul>

      <p
        v-if="isEmpty"
        class="text-[14px] leading-relaxed text-text-muted"
      >
        {{ t('selfhosted.m4.usage.emptyBody') }}
      </p>

      <div>
        <h3 class="t-head text-[19px]">
          {{ t('selfhosted.m4.usage.byStage') }}
        </h3>
        <ul
          v-if="byStage.length"
          class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13.5px] text-text-muted"
          :aria-label="t('settings.usage.spentAria')"
        >
          <li
            v-for="row in byStage"
            :key="row.name"
          >
            {{ row.name }} {{ row.percent }}%
          </li>
        </ul>
        <p
          v-else
          class="mt-2 text-[14px] text-text-muted"
        >
          {{ t('selfhosted.m4.usage.byStageEmpty') }}
        </p>
      </div>

      <div>
        <UiBtn
          variant="ghost"
          to="/app/settings?section=spending"
        >
          {{ t('selfhosted.m4.usage.manageSpending') }}
        </UiBtn>
      </div>
    </template>
  </section>
</template>
