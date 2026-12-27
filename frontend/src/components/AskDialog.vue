<script setup lang="ts">
import { nextTick, useTemplateRef, watch } from 'vue'
import { answer, question } from '../store'
import Pic from './Pic.vue'

const box = useTemplateRef('box')
watch(question, async (q) => {
  await nextTick()
  if (q) box.value?.showModal()
  else box.value?.close()
})
</script>

<template>
  <dialog ref="box" class="ask" @cancel.prevent="answer(false)" @click.self="answer(false)" @keydown.stop>
    <form v-if="question" method="dialog" @submit.prevent="answer(true)">
      <div v-if="question.images?.length" class="faces">
        <Pic v-for="src in question.images.slice(0, 5)" :key="src" :src="src" alt="" />
        <span v-if="question.images.length > 5">+{{ question.images.length - 5 }}</span>
      </div>
      <h2>{{ question.title }}</h2>
      <p>{{ question.text }}</p>
      <div class="row">
        <button type="button" class="btn grow" @click="answer(false)">{{ question.no }}</button>
        <button type="submit" class="btn grow" :class="question.calm ? 'main' : 'danger'" autofocus>{{ question.yes }}</button>
      </div>
    </form>
  </dialog>
</template>
