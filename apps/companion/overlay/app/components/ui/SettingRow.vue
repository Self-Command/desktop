<script setup lang="ts">
/** A settings row: label and explanation on the left, the control on the right, optional detail under the text. */
const props = defineProps<{
  id?: string
  label: string
  sub?: string
}>()

const uid = useId()
const labelId = computed(() => props.id ?? uid)
</script>

<template>
  <div class="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 py-3.5">
    <div class="min-w-0">
      <p
        :id="labelId"
        class="text-[16px] font-semibold"
      >
        {{ label }}
      </p>
      <p
        v-if="sub"
        class="mt-1 text-[14px] leading-relaxed text-text-muted"
      >
        {{ sub }}
      </p>
      <div
        v-if="$slots.detail"
        class="mt-2.5"
      >
        <slot name="detail" />
      </div>
    </div>
    <slot />
  </div>
</template>
