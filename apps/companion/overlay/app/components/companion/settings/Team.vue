<script setup lang="ts">
/**
 * Team on a self-hosted instance: one account. Teams, classes and invitations are hosted
 * services this instance doesn't run, so nothing here invites or adds anyone.
 */
const { t } = useI18n()
const auth = useAuth()

const displayName = computed(() => auth.user.value?.name?.trim() || t('selfhosted.m4.team.you'))
const initials = computed(() => {
  const parts = displayName.value.split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  return parts.slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join('')
})
</script>

<template>
  <section class="grid gap-4">
    <h2 class="t-head text-[19px]">
      {{ t('settings.tabs.team') }}
    </h2>
    <div>
      <p class="text-[15px] font-semibold text-text">
        {{ t('selfhosted.m4.team.title') }}
      </p>
      <p class="mt-1 text-[14px] leading-relaxed text-text-muted">
        {{ t('selfhosted.m4.team.body') }}
      </p>
    </div>

    <div>
      <h3 class="text-[15px] font-semibold text-text">
        {{ t('selfhosted.m4.team.members') }}
      </h3>
      <ul class="mt-2 divide-y divide-border-rule border-y border-border-rule">
        <li class="flex items-center gap-3 py-3.5">
          <span
            class="grid size-10 shrink-0 place-items-center rounded-full bg-brand-soft text-[13.5px] font-semibold text-brand"
            aria-hidden="true"
          >{{ initials }}</span>
          <div class="min-w-0">
            <p class="truncate text-[14px] font-medium text-text">
              {{ displayName }}
            </p>
            <p class="text-[13px] text-text-muted">
              {{ t('selfhosted.m4.team.owner') }}
            </p>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>
