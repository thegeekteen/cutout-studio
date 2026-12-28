<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import type { Kind } from '../api'
import { VIEW_ICONS } from '../icons'
import { isPdf } from '../pdf'
import { VIEWS, toProject } from '../route'
import { addFiles, naming, newProject } from '../store'

const box = useTemplateRef('box')
const name = ref('')
const kind = ref<Kind>('sticker')
const busy = ref(false)
const pdf = computed(() => !!naming.value?.files.some(isPdf))
const what = computed(() => (pdf.value ? 'file' : 'picture'))

watch(naming, async (n) => {
  if (n) { name.value = ''; kind.value = pdf.value ? 'photo' : 'sticker' }
  await nextTick()
  if (n) box.value?.showModal()
  else box.value?.close()
})
async function make() {
  if (busy.value || !naming.value) return
  busy.value = true
  const { files } = naming.value
  const q = await newProject(name.value)
  busy.value = false
  if (!q) return // the reason is on the screen, and the files are still here
  naming.value = null
  toProject(q.id, kind.value)
  if (files.length) addFiles(files, kind.value, q.id)
}
</script>

<template>
  <dialog ref="box" class="ask" aria-labelledby="new-project" @cancel.prevent="naming = null" @click.self="naming = null" @keydown.stop>
    <form v-if="naming" method="dialog" @submit.prevent="make">
      <h2 id="new-project">New project</h2>
      <p v-if="naming.files.length">{{ naming.files.length === 1 ? `Your ${what} goes` : `Your ${naming.files.length} ${what}s go` }} into it.{{ pdf ? ' You choose the pages of a PDF next.' : '' }}</p>
      <label class="field">Name<input v-model="name" type="text" maxlength="80" placeholder="New project" autocomplete="off" spellcheck="false" autofocus /></label>
      <div class="field">
        {{ naming.files.length ? 'Add as' : 'Start with' }}
        <div class="seg" role="group" :aria-label="naming.files.length ? 'Add as' : 'Start with'">
          <button v-for="(label, k) in VIEWS" :key="k" type="button" :aria-pressed="kind === k" @click="kind = k"><component :is="VIEW_ICONS[k]" />{{ label }}</button>
        </div>
      </div>
      <p class="hint">Every project has room for both.</p>
      <div class="row">
        <button type="button" class="btn grow" @click="naming = null">Cancel</button>
        <button type="submit" class="btn main grow" :disabled="busy">Make project</button>
      </div>
    </form>
  </dialog>
</template>
