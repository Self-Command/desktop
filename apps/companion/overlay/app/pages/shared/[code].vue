<script setup lang="ts">
/** A course share link on a single-user instance: public, read-only, no session needed. */
import ShareCoursePage from '~/components/companion/selfhosted/ShareCoursePage.vue'

definePageMeta({ layout: false })

const route = useRoute()
const code = computed(() => String(route.params.code ?? ''))
</script>

<template>
  <ShareCoursePage :code="code" />
</template>
