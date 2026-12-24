<script setup lang="ts">
import type { RunLang } from '~/composables/useWasmSandbox'
import { LANG_MARKS } from '~/composables/useCodeExercise'
import { RUNTIME_DOWNLOAD_SOURCE, runtimeSizeKey } from '~/composables/useRuntimeConsent'

/**
 * The one-time WASM runtime, in every state it can be in: asking permission
 * before a CDN download, showing the download while it runs, explaining why it
 * failed, and remembering a "not now".
 *
 * Python and SQL come from a CDN, so the wait is also a promise about the
 * network: nothing is fetched until the learner allows it, it happens once, and
 * the code still runs only in this browser. JavaScript ships with the app and
 * HTML needs no runtime, so neither ever reaches this card.
 */
const { t } = useI18n()
const props = withDefaults(
  defineProps<{
    lang: RunLang
    /**
     * consent: waiting for permission (nothing has been downloaded).
     * declined: the learner said "not now".
     * warming: the runtime is downloading/initialising.
     * failed: the runtime could not be loaded (`message` carries the loader's reason).
     * unsupported: this browser has no Web Workers.
     */
    phase: 'consent' | 'declined' | 'warming' | 'failed' | 'unsupported'
    /** The loader's own stderr — it already explains a blocked CDN or a timeout. */
    message?: string | null
  }>(),
  { message: null },
)

const emit = defineEmits<{
  allow: []
  deny: []
  retry: []
}>()

const mark = computed(() => LANG_MARKS[props.lang])
const sizeKey = computed(() => runtimeSizeKey(props.lang))
const size = computed(() => (sizeKey.value ? t(sizeKey.value) : ''))
const titleId = useId()

/** Offline deserves its own sentence: "reconnect" is not the same advice as "check the CDN". */
const online = ref(true)
function syncOnline(): void {
  online.value = navigator.onLine
}
onMounted(() => {
  syncOnline()
  window.addEventListener('online', syncOnline)
  window.addEventListener('offline', syncOnline)
})
onBeforeUnmount(() => {
  window.removeEventListener('online', syncOnline)
  window.removeEventListener('offline', syncOnline)
})
</script>

<template>
  <div
    class="flex h-full min-h-[150px] flex-col items-center justify-center gap-3 px-6 py-8 text-center"
    :role="phase === 'consent' || phase === 'declined' ? 'group' : undefined"
    :aria-labelledby="phase === 'consent' || phase === 'declined' ? titleId : undefined"
  >
    <span
      class="lang-tile"
      :class="phase === 'warming' ? 'is-loading' : ''"
      :style="{ '--lc': mark.color }"
      aria-hidden="true"
      >{{ mark.glyph }}</span
    >

    <div
      v-if="phase === 'consent'"
      class="max-w-[42ch]"
    >
      <p
        :id="titleId"
        class="text-[12.5px] font-medium text-code-dim"
      >
        {{ t('selfhosted.sandbox.consentTitle', { lang: mark.label }) }}
      </p>
      <p class="mt-1 text-[11.5px] leading-relaxed text-code-meta">
        {{ t('selfhosted.sandbox.consentBody', { lang: mark.label, source: RUNTIME_DOWNLOAD_SOURCE }) }}
      </p>
      <p
        v-if="size"
        class="mt-1 text-[11px] text-code-meta"
      >
        {{ size }}
      </p>
    </div>

    <div
      v-else-if="phase === 'declined'"
      class="max-w-[42ch]"
    >
      <p
        :id="titleId"
        class="text-[12.5px] font-medium text-code-dim"
      >
        {{ t('selfhosted.sandbox.consentDeniedTitle', { lang: mark.label }) }}
      </p>
      <p class="mt-1 text-[11.5px] leading-relaxed text-code-meta">
        {{ t('selfhosted.sandbox.consentDenied') }}
      </p>
    </div>

    <div v-else-if="phase === 'warming'">
      <p class="text-[12.5px] font-medium text-code-dim">
        {{ t('check.assess.code.preparing', { lang: mark.label }) }}
      </p>
      <p class="mt-0.5 text-[11px] text-code-meta">
        {{ size || t('check.assess.code.downloadsOnce') }}
      </p>
    </div>

    <div
      v-else-if="phase === 'unsupported'"
      class="max-w-[38ch]"
    >
      <p class="text-[12.5px] font-medium text-danger-on-dark">
        {{ t('selfhosted.sandbox.unsupported') }}
      </p>
    </div>

    <div
      v-else
      class="max-w-[38ch]"
    >
      <p class="text-[12.5px] font-medium text-danger-on-dark">
        {{ t('check.assess.code.loadFailed', { lang: mark.label }) }}
      </p>
      <p
        v-if="!online"
        class="mt-1 text-[11.5px] leading-relaxed text-code-meta"
      >
        {{ t('selfhosted.sandbox.offline') }}
      </p>
      <p
        v-if="message"
        class="mt-1 font-mono text-[11px] leading-relaxed break-words text-code-meta"
      >
        {{ message }}
      </p>
    </div>

    <div
      v-if="phase === 'consent'"
      class="flex flex-wrap items-center justify-center gap-2"
    >
      <button
        type="button"
        class="allow-btn"
        @click="emit('allow')"
      >
        {{ t('selfhosted.sandbox.consentAllow') }}
      </button>
      <button
        type="button"
        class="quiet-btn"
        @click="emit('deny')"
      >
        {{ t('selfhosted.sandbox.consentDeny') }}
      </button>
    </div>
    <button
      v-else-if="phase === 'declined'"
      type="button"
      class="quiet-btn"
      @click="emit('allow')"
    >
      {{ t('selfhosted.sandbox.consentAllow') }}
    </button>
    <button
      v-else-if="phase === 'failed'"
      type="button"
      class="quiet-btn"
      @click="emit('retry')"
    >
      {{ t('selfhosted.sandbox.retry') }}
    </button>

    <span
      v-if="phase === 'warming'"
      class="prep-bar"
      ><span class="prep-bar-fill"
    /></span>
  </div>
</template>

<style scoped>
.lang-tile {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--lc);
  background: color-mix(in oklab, var(--lc) 20%, transparent);
  border: 1px solid color-mix(in oklab, var(--lc) 34%, transparent);
}
.lang-tile.is-loading {
  animation: tile-pulse 1.4s ease-in-out infinite;
}
@keyframes tile-pulse {
  0%,
  100% {
    box-shadow: 0 0 0 0 color-mix(in oklab, var(--lc) 40%, transparent);
  }
  50% {
    box-shadow: 0 0 0 6px color-mix(in oklab, var(--lc) 0%, transparent);
  }
}

.allow-btn {
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding: 0 15px;
  border-radius: 99px;
  font-size: 12px;
  font-weight: 700;
  color: var(--on-accent);
  background: var(--accent);
  cursor: pointer;
  transition:
    background-color 0.14s ease,
    transform 0.14s ease;
}
.allow-btn:hover {
  background: var(--hi-2);
}
.allow-btn:active {
  transform: scale(0.97);
}
.quiet-btn {
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding: 0 13px;
  border-radius: 99px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--color-code-dim);
  background: rgb(255 255 255 / 0.06);
  border: 1px solid rgb(255 255 255 / 0.1);
  cursor: pointer;
  transition:
    background-color 0.14s ease,
    color 0.14s ease;
}
.quiet-btn:hover {
  background: color-mix(in oklab, var(--color-code-line) 60%, transparent);
  color: var(--color-code-text);
}
/* This card sits on the dark stage in a light product, so the page-wide brand
   ring can be too faint; pin the ring to the card's own text colour. */
.allow-btn:focus-visible,
.quiet-btn:focus-visible {
  outline: 2px solid var(--color-code-text);
  outline-offset: 2px;
}

.prep-bar {
  position: relative;
  width: 132px;
  height: 3px;
  border-radius: 999px;
  overflow: hidden;
  background: color-mix(in oklab, var(--color-code-line) 70%, transparent);
}
.prep-bar-fill {
  position: absolute;
  inset: 0;
  width: 40%;
  border-radius: 999px;
  background: linear-gradient(90deg, transparent, var(--color-accent), transparent);
  animation: prep-slide 1.15s ease-in-out infinite;
}
@keyframes prep-slide {
  0% {
    transform: translateX(-120%);
  }
  100% {
    transform: translateX(320%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .prep-bar-fill,
  .lang-tile.is-loading {
    animation: none;
  }
}
</style>
