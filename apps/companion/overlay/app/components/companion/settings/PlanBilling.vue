<script setup lang="ts">
/**
 * Plan & billing on a self-hosted instance: there is no plan, payment or credit balance,
 * so the screen states that plainly and points at the real numbers (Usage and Spending).
 */
interface UsageTotals {
  today_usd: number
  week_usd: number
}

const { t } = useI18n()
const api = useApi()
const totals = ref<UsageTotals | null>(null)

function money(value: number): string {
  if (!Number.isFinite(value)) return '$0.00'
  return value > 0 && value < 0.01 ? '<$0.01' : `$${value.toFixed(2)}`
}

const hasSpend = computed(() => Boolean(totals.value && (totals.value.today_usd > 0 || totals.value.week_usd > 0)))

onMounted(async () => {
  try {
    totals.value = await api.get<UsageTotals>('/companion/usage')
  } catch {
    totals.value = null
  }
})
</script>

<template>
  <section class="grid gap-4">
    <h2 class="t-head text-[19px]">
      {{ t('settings.tabs.plan') }}
    </h2>

    <UiCard
      tone="sunken"
      pad="md"
      class="grid gap-4"
    >
      <div>
        <p class="text-[15px] font-semibold text-text">
          {{ t('selfhosted.m4.plan.title') }}
        </p>
        <p class="mt-1 text-[14px] leading-relaxed text-text-muted">
          {{ t('selfhosted.m4.plan.body') }}
        </p>
      </div>

      <p
        v-if="hasSpend && totals"
        class="num text-[13.5px] text-text-body"
      >
        {{ t('selfhosted.m4.plan.totals', { today: money(totals.today_usd), week: money(totals.week_usd) }) }}
      </p>

      <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[13.5px]">
        <dt class="text-text-muted">
          {{ t('selfhosted.m4.plan.planLabel') }}
        </dt>
        <dd class="text-text">
          {{ t('selfhosted.m4.plan.planValue') }}
        </dd>
        <dt class="text-text-muted">
          {{ t('selfhosted.m4.plan.paymentLabel') }}
        </dt>
        <dd class="text-text">
          {{ t('selfhosted.m4.plan.paymentValue') }}
        </dd>
      </dl>

      <div class="flex flex-wrap gap-2">
        <UiBtn
          variant="secondary"
          to="/app/settings?section=usage"
        >
          {{ t('selfhosted.m4.plan.usageBtn') }}
        </UiBtn>
        <UiBtn
          variant="ghost"
          to="/app/settings?section=spending"
        >
          {{ t('selfhosted.m4.plan.spendingBtn') }}
        </UiBtn>
      </div>
    </UiCard>
  </section>
</template>
