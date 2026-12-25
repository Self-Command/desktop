<script setup lang="ts">
/**
 * The official invitation link shape (`/join/<code>`). On a single-user instance there is no
 * class to join: the same read-only course opens, with one line saying why there is no Join.
 */
import ShareCoursePage from '~/components/companion/selfhosted/ShareCoursePage.vue'

definePageMeta({ layout: false })

const route = useRoute()
const code = computed(() => String(route.params.code ?? ''))
</script>

<template>
  <ShareCoursePage
    :code="code"
    join-notice
  />
</template>
