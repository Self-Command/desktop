<script setup lang="ts">
/**
 * The AI capabilities block at the foot of Settings → API keys: what the configured model
 * service can do besides chat (read images, narrate, transcribe, draw). An ability is only on
 * when a service provides it; a service without it shows the reason and keeps the switch off,
 * and turning one on is a real write to `PUT /api/capabilities`.
 */
import { toApiError } from '~/composables/useApi'
import {
  capabilityKey,
  useCapabilities,
  type CapabilityId,
  type CapabilityView,
} from '~/companion/capabilities'

const { t } = useI18n()
const toast = useToast()
const caps = useCapabilities()

const ORDER: CapabilityId[] = ['vision', 'tts', 'stt', 'image_generation']

const ICONS: Record<CapabilityId, string> = {
  vision: 'image',
  tts: 'speaker',
  stt: 'mic',
  image_generation: 'image',
}

const saving = ref<CapabilityId | null>(null)

const rows = computed<CapabilityView[]>(() =>
  ORDER.map((id) => caps.capability(id)).filter((row): row is CapabilityView => row !== null),
)

const loaded = computed(() => caps.state.loaded)
const loadFailed = computed(() => !caps.state.loading && !loaded.value && Boolean(caps.state.error))

const detail = computed(() => caps.state.error ?? '')

function statusText(row: CapabilityView): string {
  const key = capabilityKey(row.id)
  if (row.status === 'ready') return t(`selfhosted.m5.capabilities.status.${key}.on`)
  if (row.status === 'disabled') return t(`selfhosted.m5.capabilities.status.${key}.off`)
  if (row.status === 'not_configured') return t(`selfhosted.m5.capabilities.status.${key}.missing`)
  return row.message || t(`selfhosted.m5.capabilities.status.${key}.missing`)
}

function statusTone(row: CapabilityView): 'ok' | 'muted' | 'warn' {
  if (row.status === 'ready') return 'ok'
  if (row.status === 'unavailable') return 'warn'
  return 'muted'
}

function canSwitch(row: CapabilityView): boolean {
  return row.editable && row.status !== 'unavailable'
}

async function toggle(row: CapabilityView, next: boolean): Promise<void> {
  if (saving.value || !canSwitch(row)) return
  saving.value = row.id
  try {
    await caps.update(row.id, { enabled: next })
  } catch (raw) {
    const error = toApiError(raw)
    if (error.status === 401) return
    toast.error({
      title: t('selfhosted.m5.capabilities.saveFailed'),
      body: error.status === 422 ? error.message : undefined,
    })
  } finally {
    saving.value = null
  }
}

onMounted(() => void caps.ensure())
</script>

<template>
  <section class="mt-8 grid gap-4 border-t border-border-rule pt-6">
    <div>
      <h2 class="t-head text-[19px]">
        {{ t('selfhosted.m5.capabilities.title') }}
      </h2>
      <p class="mt-1 max-w-[60ch] text-[14px] leading-relaxed text-text-muted">
        {{ t('selfhosted.m5.capabilities.intro') }}
      </p>
    </div>

    <div
      v-if="caps.state.loading && !caps.state.loaded"
      role="status"
    >
      <span class="sr-only">{{ t('common.loading') }}</span>
      <div
        class="grid gap-2"
        aria-hidden="true"
      >
        <UiSkeleton
          v-for="n in 4"
          :key="n"
          class="h-14 w-full rounded-xl"
        />
      </div>
    </div>

    <div
      v-else-if="loadFailed"
      role="alert"
      class="grid justify-items-start gap-2 rounded-[16px] border border-danger-line bg-danger-soft px-4 py-3.5 text-danger-text"
    >
      <p class="text-[14px] font-semibold">
        {{ t('selfhosted.m5.capabilities.loadFailed') }}
      </p>
      <p
        v-if="detail"
        class="text-[13px] leading-relaxed"
      >
        {{ detail }}
      </p>
      <UiBtn
        size="sm"
        @click="caps.ensure(true)"
      >
        {{ t('common.retry') }}
      </UiBtn>
    </div>

    <template v-else-if="loaded">
      <ul class="divide-y divide-border-rule border-y border-border-rule">
        <li
          v-for="row in rows"
          :key="row.id"
          :data-capability="row.id"
          class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 py-4"
        >
          <div class="min-w-0">
            <div class="flex items-start gap-3">
              <span
                class="grid size-9 shrink-0 place-items-center rounded-full bg-surface-sunken text-text-soft"
                aria-hidden="true"
              >
                <UiIcon
                  :name="ICONS[row.id]"
                  :size="16"
                />
              </span>
              <div class="min-w-0">
                <p
                  :id="`cap-${row.id}`"
                  class="text-[15px] font-semibold text-text"
                >
                  {{ t(`selfhosted.m5.capabilities.${capabilityKey(row.id)}.name`) }}
                </p>
                <p class="mt-0.5 text-[13.5px] leading-relaxed text-text-muted">
                  {{ t(`selfhosted.m5.capabilities.${capabilityKey(row.id)}.what`) }}
                </p>
              </div>
            </div>
          </div>

          <UiSwitch
            :model-value="row.enabled"
            :labelledby="`cap-${row.id}`"
            :disabled="!canSwitch(row) || saving === row.id"
            @update:model-value="(next: boolean) => toggle(row, next)"
          />

          <div class="col-span-2 mt-1.5 grid gap-1.5 sm:col-span-1 sm:col-start-1 sm:pl-12">
            <UiStatusLine
              :text="statusText(row)"
              :tone="statusTone(row)"
            />
            <p
              v-if="row.status !== 'ready'"
              class="text-[12.5px] leading-relaxed text-text-muted"
            >
              {{ t(`selfhosted.m5.capabilities.hint.${capabilityKey(row.id)}`) }}
            </p>
          </div>
        </li>
      </ul>

      <p class="text-[12.5px] leading-relaxed text-text-muted">
        {{ t('selfhosted.m5.capabilities.footnote') }}
      </p>
    </template>
  </section>
</template>
