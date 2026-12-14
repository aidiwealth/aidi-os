<script setup lang="ts">
// app.joinaidi.com/business: Aidi Business lives at business.joinaidi.com. Sends visitors (and links already shared)
// there, keeping the rest of the address.
definePageMeta({ layout: false })
const route = useRoute()
const rest = route.fullPath.replace(/^\/business/, '') || '/'
await navigateTo(String(useRuntimeConfig().public.businessBaseUrl) + (rest.startsWith('/') ? rest : '/' + rest), { external: true, redirectCode: 301 })
</script>

<template><div /></template>
