<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { image } from '../api'
import { contents, moveTo, moving, newProject, sheetsWith, state } from '../store'
import Pic from './Pic.vue'

const box = useTemplateRef('box')
const name = ref('')
const busy = ref(false)
const others = computed(() => state.projects?.filter((q) => q.id !== state.project) ?? [])
const sheets = computed(() => sheetsWith(moving.value ?? []))
const what = computed(() => (moving.value?.length === 1 ? moving.value[0]!.name : `${moving.value?.length} pictures`))

watch(moving, async (m) => {
  name.value = ''
  await nextTick()
  if (m) box.value?.showModal()
  else box.value?.close()
})
async function go(to?: string) {
  if (busy.value || !moving.value) return
  busy.value = true
  const id = to ?? (await newProject(name.value))?.id
  if (id && (await moveTo(moving.value, id))) moving.value = null
  busy.value = false
}
</script>

<template>
  <dialog ref="box" class="ask" aria-labelledby="move-to" @cancel.prevent="moving = null" @click.self="moving = null" @keydown.stop>
    <form v-if="moving" method="dialog" @submit.prevent="go()">
      <h2 id="move-to">Move {{ what }} to</h2>
      <p v-if="sheets.length">{{ moving.length === 1 ? 'It leaves' : 'They leave' }} {{ sheets.join(', ') }}.</p>
      <ul v-if="others.length" class="places">
        <li v-for="q in others" :key="q.id">
          <button type="button" :disabled="busy" @click="go(q.id)">
            <Pic v-if="q.faces[0]" :src="image(q.faces[0], 'thumb')" alt="" /><i v-else />
            <span><strong>{{ q.name }}</strong><small>{{ contents(q) || 'Empty' }}</small></span>
          </button>
        </li>
      </ul>
      <label class="field">{{ others.length ? 'Or a new project' : 'A new project' }}
        <span class="row"><input v-model="name" type="text" maxlength="80" placeholder="New project" autocomplete="off" spellcheck="false" /><button type="submit" class="btn" :disabled="busy">Make and move</button></span>
      </label>
      <button type="button" class="btn wide" @click="moving = null">Cancel</button>
    </form>
  </dialog>
</template>
