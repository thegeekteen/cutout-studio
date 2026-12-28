<script setup lang="ts">
const { svgToo } = useSheets()
</script>

<template>
  <div class="grid gap-6">
    <BaseGroup label="Units"><BaseRow label="Sizes in"><BaseUnitSwitch /></BaseRow></BaseGroup>
    <BaseGroup label="Downloads">
      <BaseToggle v-model="svgToo" label="Add cut lines (SVG) to downloads" />
      <p class="text-[13px] text-soft">Most cutting programs find the edge of a PNG by themselves, so most people do not need them.</p>
    </BaseGroup>
  </div>
</template>
