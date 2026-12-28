<script setup lang="ts">
const { here, take } = useOneTab()
const secure = isSecureContext
</script>

<template>
  <Studio v-if="here === 'working'" />
  <AppElsewhere v-else-if="here === 'elsewhere'" @take="take" />
  <main v-else-if="here === 'missing'" class="empty">
    <p class="drop">
      <strong>This browser cannot run Cutout Studio</strong>
      <span>{{ secure ? 'Use a current version of Chrome, Edge, Firefox or Safari.' : 'The address must start with https://, or be localhost.' }}</span>
    </p>
  </main>
</template>
