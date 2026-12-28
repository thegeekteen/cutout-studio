<script setup lang="ts">
const { unit } = useUnits()

const props = defineProps<{ settings: Settings[]; ids: string[] }>()
const emit = defineEmits<{ change: [Partial<Settings>, string[]] }>()
const { mine, set, flush } = usePanel<Settings>(props, (s, ids) => emit('change', s, ids), () => showSize())
defineExpose({ flush })

const sizeText = ref('')
watch(unit, () => showSize())
// "fit" and "exact" can be the same for all while the exact sizes differ
const fits = computed(() => mine.size_in === null)
const exactly = computed(() => typeof mine.size_in === 'number' || (mine.size_in === undefined && props.settings.every((s) => s.size_in !== null)))

const factor = computed(() => (unit.value === 'in' ? 1 : 2.54))
const typing = ref(false)
function showSize() {
  if (!typing.value) sizeText.value = mine.size_in == null ? '' : String(+(mine.size_in * factor.value).toFixed(2))
}
showSize()
const wrongSize = ref(false)
function typeSize(text: string) {
  sizeText.value = text
  const v = parseFloat(text.replace(',', '.')) / factor.value
  wrongSize.value = !(v >= 1 && v <= 23)
  if (!wrongSize.value) set({ size_in: +v.toFixed(4) }, 350)
}
function exact() {
  if (!exactly.value) set({ size_in: 6 })
  wrongSize.value = false
  showSize()
}
function fit() {
  wrongSize.value = false
  set({ size_in: null })
}

</script>

<template>
  <div class="grid gap-6">
    <BaseGroup label="Size" :mixed="mine.size_in === undefined">
      <BaseChoice label="Size" :options="choices({ fit: 'Fit the page', exact: 'Exact size' })" :model-value="exactly ? 'exact' : fits ? 'fit' : undefined" @pick="(v) => (v === 'fit' ? fit() : exact())" />
      <label v-if="exactly" class="flex items-center gap-2.5">
        <span class="flex-1">Longest side</span>
        <UInput
          class="w-20" inputmode="decimal" :model-value="sizeText" :placeholder="mine.size_in === undefined ? 'Mixed' : ''" :aria-invalid="wrongSize" :color="wrongSize ? 'error' : undefined" :highlight="wrongSize"
          @focus="typing = true" @blur="((typing = false), (wrongSize = false), showSize())" @update:model-value="(v) => typeSize(String(v))"
        />
        <BaseUnitSwitch />
      </label>
      <p v-if="wrongSize" class="text-[13px] text-warn" role="alert">Between {{ (1 * factor).toFixed(1) }} and {{ (23 * factor).toFixed(1) }} {{ unit }}.</p>
      <BaseRow label="Paper" :mixed="mine.paper === undefined">
        <BaseChoice label="Paper" small :options="choices(PAPER)" :model-value="mine.paper" @pick="(paper) => set({ paper })" />
      </BaseRow>
    </BaseGroup>

    <BaseGroup label="Outline">
      <BaseToggle label="Add an outline" :model-value="mine.outline" @update:model-value="(outline) => set({ outline })" />
      <template v-if="mine.outline !== false">
        <BaseAmount label="Thickness" :model-value="mine.outline_mm" :text="`${mine.outline_mm} mm`" :min="0.5" :max="10" :step="0.5" :start="5" @update:model-value="(outline_mm) => set({ outline_mm }, 120)" />
        <BaseAmount label="Smoothness" :model-value="mine.smooth" :step="10" :start="50" @update:model-value="(smooth) => set({ smooth }, 120)" />
        <BaseColourPick :color="mine.color" @pick="(color, wait) => set({ color }, wait)" />
        <BaseRow label="Enclosed gaps" :mixed="mine.fill_holes === undefined">
          <BaseChoice label="Enclosed gaps" small :options="[{ value: true, label: 'Fill' }, { value: false, label: 'Cut out' }]" :model-value="mine.fill_holes" @pick="(fill_holes) => set({ fill_holes })" />
        </BaseRow>
      </template>
    </BaseGroup>
  </div>
</template>
