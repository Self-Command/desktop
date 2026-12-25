<script setup lang="ts">
/**
 * `/app/class/:id` — the landing for a link into a class. A single-user instance has no classes,
 * teachers or classmates (they belong to the hosted service), so the link stops here with the
 * truth, instead of a 404 or a blank page. The id is deliberately not read: there is no class
 * row to look up, and a guessed id must not behave differently from a real one.
 */
definePageMeta({ layout: 'companion' })

const { t } = useI18n()
useHead({ title: () => `${t('selfhosted.m5.class.pageTitle')} · BiliMind` })
</script>

<template>
  <div class="mx-auto w-full max-w-[720px] px-5 py-8 min-[900px]:py-10">
    <h1 class="t-head text-[28px] min-[900px]:text-[36px]">
      {{ t('selfhosted.m5.class.pageTitle') }}
    </h1>

    <UiCard
      tone="sunken"
      pad="md"
      class="mt-6 grid gap-3"
    >
      <div class="flex items-start gap-3">
        <span
          class="grid size-9 shrink-0 place-items-center rounded-full bg-surface-sunken text-text-soft"
          aria-hidden="true"
        >
          <UiIcon
            name="users"
            :size="16"
          />
        </span>
        <div class="min-w-0">
          <h2 class="text-[15px] font-semibold text-text">
            {{ t('selfhosted.m5.class.pageCardTitle') }}
          </h2>
          <p class="mt-1 text-[14px] leading-relaxed text-text-muted">
            {{ t('selfhosted.m5.class.pageBody') }}
          </p>
        </div>
      </div>

      <div class="mt-1 flex flex-col-reverse gap-2 sm:flex-row">
        <UiBtn
          variant="primary"
          to="/app"
        >
          {{ t('selfhosted.m5.class.backToday') }}
        </UiBtn>
        <UiBtn
          variant="secondary"
          to="/app/courses"
        >
          {{ t('selfhosted.m5.class.backCourses') }}
        </UiBtn>
      </div>
    </UiCard>
  </div>
</template>
