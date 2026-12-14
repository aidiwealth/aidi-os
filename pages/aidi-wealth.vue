<script setup lang="ts">
// The old address of the Aidi sign-up: sends visitors (and any link already shared) on to /aidi, keeping the query.
definePageMeta({ layout: false })
const route = useRoute()
await navigateTo({ path: '/aidi', query: route.query, hash: route.hash }, { redirectCode: 301, replace: true })
</script>

<template><div /></template>
