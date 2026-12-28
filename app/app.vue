<script setup lang="ts">
const { here, take } = useOneTab()
const secure = isSecureContext
useAppearance()
</script>

<template>
  <UApp>
    <NuxtLayout v-if="here === 'working'"><NuxtPage /></NuxtLayout>
    <AppElsewhere v-else-if="here === 'elsewhere'" @take="take" />
    <main v-else-if="here === 'missing'" class="p-5">
      <AppBig as="div" title="This browser cannot run Cutout Studio">{{ secure ? 'Use a current version of Chrome, Edge, Firefox or Safari.' : 'The address must start with https://, or be localhost.' }}</AppBig>
    </main>
  </UApp>
</template>
