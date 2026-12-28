import { readFileSync } from 'node:fs'
import { addComponent, createResolver, defineNuxtModule } from 'nuxt/kit'

/** Makes every icon in app/utils/icons.ts a component, so that templates can say <AddIcon />. */
export default defineNuxtModule({
  meta: { name: 'icons' },
  setup() {
    const filePath = createResolver(import.meta.url).resolve('../app/utils/icons.ts')
    for (const [, name] of readFileSync(filePath, 'utf8').matchAll(/^export const (\w+Icon) /gm)) addComponent({ name: name!, export: name!, filePath })
  },
})
