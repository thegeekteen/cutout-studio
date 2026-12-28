<script setup lang="ts">
const { addFiles, changeNew, changeSome, doAgain, remove } = usePictures()
const { beforehand, chosen, enter, get, making, state, waiting } = useStudio()
const { moving, settings } = useDialogs()
const { newSheet, svgToo } = useSheets()
const { renameProject } = useProjects()

definePageMeta({ key: (route) => `p/${String((route.params as { project: string }).project)}` }) // made anew for each project, and stays below its pictures

const { projectId, view, covered: inside, show, home } = useWhere()
const { open: menu } = useMenu()
const here = projectId.value
enter(here)
const project = computed(() => state.projects?.find((q) => q.id === here)) // not known yet while the page loads
const picker = ref<HTMLInputElement>()
const panel = ref(false) // on phones the settings are only there when asked for

const of = (kind: Kind) => state.pictures.filter((p) => p.kind === kind)
const pictures = computed(() => of(view.value))
const ready = computed(() => pictures.value.filter((p) => p.status === 'ready'))
const unfinished = computed(() => waiting.value.filter((p) => p.kind === view.value && p.fresh))

// ---------- choosing several ----------

const selected = computed(() => pictures.value.filter((p) => chosen.value.has(p.id)))
const ids = computed(() => selected.value.map((p) => p.id))
const selectedReady = computed(() => selected.value.filter((p) => p.status === 'ready'))
let last = ''
function select(id: string, e: MouseEvent) {
  const next = new Set(ids.value)
  const on = !next.has(id)
  const order = pictures.value.map((p) => p.id)
  const from = e.shiftKey ? order.indexOf(last) : -1
  const to = order.indexOf(id)
  const range = from < 0 ? [id] : order.slice(Math.min(from, to), Math.max(from, to) + 1)
  range.forEach((i) => (on ? next.add(i) : next.delete(i)))
  last = id
  chosen.value = next
}
const everything = () => (chosen.value = new Set(pictures.value.map((p) => p.id)))
const nothing = () => (chosen.value = new Set())
const zip = (of?: { id: string }[]) => get((w) => api.downloadSome(state.project, view.value, svgToo.value, of?.map((p) => p.id) ?? null, w))

const forSheet = computed(() => (selectedReady.value.length ? selectedReady.value : ready.value))
const arranging = ref(false)
async function makeSheet() {
  if (arranging.value) return
  arranging.value = true
  const project = state.project
  const id = await newSheet(forSheet.value.map((p) => p.id))
  arranging.value = false
  if (!id || project !== state.project) return
  nothing()
  show(`sheet/${id}`)
}
watch(() => !!selected.value.length, () => (panel.value = false)) // it would be about other pictures

function picked(e: Event) {
  const input = e.target as HTMLInputElement
  addFiles(input.files ?? [], view.value)
  input.value = ''
}

const progress = computed(() => {
  if (state.uploading) return `Adding ${state.uploading}…`
  return waiting.value.length ? `${waiting.value.length} to go` : ''
})

useKeys((e) => {
  if (inside.value) return
  if (e.key === 'Escape') nothing()
  if (e.key === 'Delete' && selected.value.length) remove(selected.value)
  if (e.key === 'a' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); everything() }
})
const finished = computed(() => selected.value.filter((p) => p.status === 'ready' || p.status === 'failed'))
const what = computed(() => (view.value === 'photo' ? 'photos' : 'stickers'))
const title = computed(() => (!selected.value.length ? `New ${what.value}` : selected.value.length > 1 ? `${selected.value.length} ${what.value}` : selected.value[0]!.name))
const about = computed(() => {
  if (selected.value.length) return selected.value.length > 1 ? 'Changes count for all of them.' : 'Click the picture to open it.'
  return pictures.value.length ? `For the ones you add next. To change ${what.value} that are here already, tick them.` : `Choose how your ${what.value} start. You can still change each one later.`
})
</script>

<template>
  <div class="relative grid h-full grid-cols-[minmax(0,1fr)_300px] grid-rows-[auto_auto_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_320px] max-md:grid-cols-[minmax(0,1fr)] max-md:grid-rows-[auto_auto_minmax(0,1fr)_auto_auto]">
    <header class="@container col-start-1" :inert="inside">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2.5 px-5.5 py-3.5 max-md:gap-x-1.5 max-md:px-3 max-md:py-2.5">
        <UButton :icon="MenuIcon" variant="ghost" class="size-11 px-0 lg:hidden" aria-label="Menu" @click="menu = true" />
        <h1 class="-ml-1.5 max-w-80 min-w-0 @max-[560px]:max-w-none @max-[560px]:flex-1"><BaseNameField v-if="project" class="field-sizing-content max-w-full min-w-20 text-[21px]/7 font-bold tracking-tight max-md:text-[19px]" :name="project.name" :save="(name) => renameProject(project!.id, name)" aria-label="Project name" /></h1>
        <BaseChoice class="@max-[560px]:order-last @max-[560px]:w-full" label="What to make" :options="choices(VIEWS, VIEW_ICONS)" :model-value="view" @pick="home">
          <template #default="{ option }">{{ option.label }}<b v-if="of(option.value).length" class="font-medium tabular-nums" :class="{ 'text-soft': option.value !== view }">{{ of(option.value).length }}</b></template>
        </BaseChoice>
        <span class="flex-1 @max-[560px]:hidden" />
        <div class="flex items-center gap-x-3 max-md:gap-x-1.5">
          <UButton :icon="AddIcon" label="Add" :aria-label="`Add ${view === 'photo' ? 'photos' : 'pictures'}`" :color="ready.length ? 'neutral' : 'primary'" :variant="ready.length ? 'soft' : 'solid'" @click="picker?.click()" />
          <UButton v-if="ready.length" :icon="DownloadIcon" color="primary" variant="solid" class="@max-[720px]:aspect-square @max-[720px]:px-0" aria-label="Download all" title="Download all" :disabled="!!making.length" @click="zip()"><span class="@max-[720px]:hidden">Download all</span></UButton>
          <ProjectMenu v-if="project" :project="project" />
        </div>
        <input ref="picker" type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" hidden @change="picked" />
      </div>
    </header>
    <ProjectBanner class="col-start-1" />

    <main v-if="pictures.length || state.defaults" :inert="inside" class="thin-scroll col-start-1 row-start-3 grid content-start gap-3.5 overflow-y-auto px-5.5 pb-6 max-md:px-3.5" :class="{ 'md:pb-24': selected.length }">
      <div v-if="progress" class="flex items-center gap-2">
        <span class="text-soft tabular-nums" role="status">{{ progress }}</span>
        <UButton v-if="unfinished.length" :icon="CloseIcon" variant="ghost" size="sm" :label="unfinished.length > 1 ? 'Cancel all' : 'Cancel'" @click="remove(unfinished)" />
      </div>
      <button v-if="!selected.length" type="button" class="flex min-h-11 items-center gap-2.5 rounded-xl border border-line bg-panel px-3.5 font-semibold md:hidden" :aria-expanded="panel" @click="panel = !panel">
        <SettingsIcon class="text-accent" /><span class="flex-1 text-left">New {{ what }}</span><DownIcon class="text-soft transition-transform" :class="{ 'rotate-180': panel }" />
      </button>
      <template v-if="view === 'sticker' && (state.sheets.length || ready.length)">
        <h2 class="text-[15px] font-bold text-soft">Sticker sheets</h2>
        <ul class="grid grid-cols-[repeat(auto-fill,minmax(min(250px,100%),1fr))] gap-3">
          <ProjectSheetTile v-for="s in state.sheets" :key="s.id" :sheet="s" @open="show(`sheet/${s.id}`)" />
          <li v-if="ready.length">
            <button type="button" class="flex size-full min-h-14 items-center justify-center gap-2 rounded-[14px] border-[1.5px] border-dashed border-line px-5 font-semibold text-soft transition-colors enabled:hover:border-accent enabled:hover:text-ink disabled:opacity-45" :disabled="arranging" @click="makeSheet">
              <AddIcon />{{ arranging ? 'Arranging…' : selectedReady.length ? `New sheet with ${selectedReady.length === 1 ? 'this one' : `these ${selectedReady.length}`}` : 'New sheet with all' }}
            </button>
          </li>
        </ul>
        <h2 class="mt-2 text-[15px] font-bold text-soft">Stickers</h2>
      </template>
      <ul v-if="pictures.length" class="grid grid-cols-[repeat(auto-fill,minmax(186px,1fr))] gap-x-4.5 gap-y-5.5 p-[3px] max-md:grid-cols-2 max-md:gap-x-3">
        <ProjectPictureTile v-for="p in pictures" :key="p.id" :picture="p" :selected="chosen.has(p.id)" @open="show(p.id)" @select="(e) => select(p.id, e)" />
      </ul>
      <AppBig v-else :title="view === 'photo' ? 'Drop photos here' : 'Drop pictures here'" :icon="DropIcon" @click="picker?.click()">
        <span>{{ view === 'photo' ? 'to make them sharper and larger, change the background, crop them, or add text.' : 'to turn them into stickers with an outline, ready to print and cut.' }}</span>
        <span>Or click to choose them. JPG, PNG, WebP or the pages of a PDF, as many as you like.</span>
      </AppBig>
    </main>

    <aside
      v-if="selected.length || state.defaults" :aria-label="title" :inert="inside"
      class="thin-scroll col-start-2 row-span-full flex flex-col gap-6 overflow-y-auto border-l border-line bg-panel p-5 max-md:col-start-1 max-md:row-span-1 max-md:row-start-4 max-md:h-[45dvh] max-md:border-t max-md:border-l-0 max-md:p-4" :class="{ 'max-md:hidden': !panel }"
    >
      <div class="flex items-center gap-3">
        <span v-if="selected.length" class="flex flex-none"><BasePic v-for="(p, i) in selected.slice(0, 3)" :key="p.id" :src="image(p, 'thumb')" alt="" class="size-9 rounded-lg bg-mat object-contain p-[3px] ring-2 ring-panel" :class="{ '-ml-5': i }" /></span>
        <BaseTitle :title="title" :hint="about" class="min-w-0" />
      </div>
      <template v-if="selected.length">
        <template v-if="view === 'photo'">
          <PanelPhoto :settings="(selected as Photo[]).map((p) => p.settings)" :back="(selected as Photo[]).every((p) => p.back)" :ids="ids" @change="(s, ids) => changeSome(here, 'photo', ids, s)" />
          <BaseFold label="Light and colour" class="-mt-6 border-b"><PanelLight :settings="(selected as Photo[]).map((p) => p.settings)" :ids="ids" @change="(s, ids) => changeSome(here, 'photo', ids, s)" /></BaseFold>
        </template>
        <PanelSticker v-else :settings="(selected as Sticker[]).map((p) => p.settings)" :ids="ids" @change="(s, ids) => changeSome(here, 'sticker', ids, s)" />
        <div v-if="finished.length" class="mt-auto grid gap-2 border-t border-line pt-4">
          <UButton :icon="AgainIcon" label="Do again" @click="doAgain(finished)" />
          <p class="text-[13px] text-soft">Once more from the start, with the <button type="button" class="font-semibold underline" @click="settings = 'speed'">speed and quality</button> chosen now.</p>
        </div>
      </template>
      <template v-else-if="state.defaults">
        <PanelPhoto v-if="view === 'photo'" key="photo" fresh :settings="[{ ...state.defaults.photo, ...beforehand }]" :ids="[]" @change="(s) => changeNew(here, 'photo', s)" />
        <PanelSticker v-else key="sticker" :settings="[state.defaults.sticker]" :ids="[]" @change="(s) => changeNew(here, 'sticker', s)" />
        <UButton class="mt-auto" :icon="SpeedIcon" variant="ghost" label="Speed and quality" @click="settings = 'speed'" />
      </template>
    </aside>

    <ProjectSelectionBar
      v-if="selected.length && !inside" v-model:panel="panel" :count="selected.length" :of="pictures.length" :ready="selectedReady.length" :sheets="view === 'sticker'" :arranging="arranging" :making="!!making.length"
      @all="everything" @clear="nothing" @sheet="makeSheet" @move="moving = selected" @download="zip(selectedReady)" @remove="remove(selected)"
    />
    <NuxtPage />
  </div>
</template>
