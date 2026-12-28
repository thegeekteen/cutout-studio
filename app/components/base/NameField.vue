<script setup lang="ts">
// A name that can be changed in place. The lists are read again all the time, so what is being typed
// is kept here: a name from outside waits until the field is left.

const props = defineProps<{ name: string; save: (name: string) => unknown }>()
const text = ref(props.name)
let typing = false
watch(() => props.name, (name) => { if (!typing) text.value = name })

async function left() {
  typing = false
  const name = text.value.trim()
  if (name && name !== props.name) {
    await props.save(name)
    await nextTick()
  }
  if (!typing) text.value = props.name // it may have become another one, such as "Party (2)"
}
</script>

<template>
  <input
    v-model="text" type="text" spellcheck="false" maxlength="80"
    class="min-w-0 rounded-md bg-transparent px-1.5 py-1 font-semibold text-ellipsis transition-colors hover:bg-raised focus:bg-raised"
    @focus="typing = true" @blur="left" @keydown.enter="($event.target as HTMLElement).blur()"
  />
</template>
