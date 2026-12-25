<script setup lang="ts">
/**
 * Plan & billing on a self-hosted instance: there is no plan, payment, subscription or credit
 * balance, so the screen says that plainly, states that upgrades and credit packs belong to the
 * hosted service, and points at the real numbers (usage, limits, AI keys).
 */
interface UsageTotals {
  today_usd: number
  week_usd: number
  caps?: { run_usd: number; day_usd: number } | null
}

const { t } = useI18n()
const api = useApi()
const totals = ref<UsageTotals | null>(null)

function money(value: number): string {
  if (!Number.isFinite(value)) return '$0.00'
  return value > 0 && value < 0.01 ? '<$0.01' : `$${value.toFixed(2)}`
}

const hasSpend = computed(() => Boolean(totals.value && (totals.value.today_usd > 0 || totals.value.week_usd > 0)))
const caps = computed(() => (totals.value?.caps ?? null))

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
        <template v-if="hasSpend && totals">
          <dt class="text-text-muted">
            {{ t('selfhosted.m5.plan.spendLabel') }}
          </dt>
          <dd class="num text-text">
            {{ t('selfhosted.m5.plan.spendValue', { today: money(totals.today_usd), week: money(totals.week_usd) }) }}
          </dd>
        </template>
        <template v-if="hasSpend && caps">
          <dt class="text-text-muted">
            {{ t('selfhosted.m5.plan.limitsLabel') }}
          </dt>
          <dd class="num text-text">
            {{ t('selfhosted.m5.plan.limitsValue', { day: money(caps.day_usd), run: money(caps.run_usd) }) }}
          </dd>
        </template>
        <dt class="text-text-muted">
          {{ t('selfhosted.m5.plan.ordersLabel') }}
        </dt>
        <dd class="text-text">
          {{ t('selfhosted.m5.plan.ordersValue') }}
        </dd>
      </dl>

      <div class="border-t border-border-rule pt-4">
        <h3 class="text-[15px] font-semibold text-text">
          {{ t('selfhosted.m5.plan.upgradesTitle') }}
        </h3>
        <p class="mt-1 text-[14px] leading-relaxed text-text-muted">
          {{ t('selfhosted.m5.plan.upgradesBody') }}
        </p>
      </div>

      <div class="flex flex-wrap gap-2">
        <UiBtn
          variant="secondary"
          to="/app/settings?section=usage"
          class="max-sm:min-h-11 max-sm:w-full"
        >
          {{ t('selfhosted.m4.plan.usageBtn') }}
        </UiBtn>
        <UiBtn
          variant="ghost"
          to="/app/settings?section=spending"
          class="max-sm:min-h-11 max-sm:w-full"
        >
          {{ t('selfhosted.m4.plan.spendingBtn') }}
        </UiBtn>
        <UiBtn
          variant="ghost"
          to="/app/settings?section=keys"
          class="max-sm:min-h-11 max-sm:w-full"
        >
          {{ t('selfhosted.m5.plan.keysBtn') }}
        </UiBtn>
      </div>
    </UiCard>
  </section>
</template>
