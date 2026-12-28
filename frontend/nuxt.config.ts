import { cpSync } from 'node:fs'
import { basename } from 'node:path'
import { defaultClientConditions } from 'vite'

// "Cross-origin isolated": only then may the processor use several cores at once
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  telemetry: false,
  ssr: false, // a page of plain files: the browser does everything
  router: { options: { hashMode: true } }, // works on every host, and later without one
  css: ['@fontsource-variable/figtree', '~/assets/css/style.css'],
  components: [{ path: '~/components', pathPrefix: false }],
  app: {
    buildAssetsDir: '/assets/', // nginx.conf and public/_headers know this folder
    head: {
      title: 'Cutout Studio',
      htmlAttrs: { lang: 'en' },
      viewport: 'width=device-width, initial-scale=1',
      meta: [{ name: 'theme-color', content: '#0c2624' }],
      link: [{ rel: 'icon', href: '/icon.svg' }],
    },
  },
  experimental: { appManifest: false }, // would ask the server for news now and then
  devtools: { enabled: false },
  typescript: {
    tsConfig: {
      compilerOptions: {
        lib: ['ES2023', 'DOM', 'DOM.Iterable', 'DOM.AsyncIterable'], types: ['vite/client', '@webgpu/types', 'node'],
        noUnusedLocals: true, noUnusedParameters: true, noUncheckedIndexedAccess: false,
      },
      vueCompilerOptions: { checkUnknownComponents: true }, // a missing one is only an empty spot otherwise
      include: ['../test', '../bench'],
    },
  },
  routeRules: { '/**': { headers } }, // while developing; for the finished page the host sends them
  vite: {
    worker: { format: 'es' },
    // the page fetches the 28 MB program itself, in parts, with the models
    resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] },
    build: { target: 'es2022' },
    server: { headers },
  },
  hooks: {
    /** What is fetched only when it is needed, such as the PDF reader, is not fetched before that. */
    'build:manifest': (manifest) => {
      for (const file of Object.values(manifest)) file.prefetch = file.dynamicImports?.length ? file.prefetch : false
    },
    'prerender:routes': ({ routes }) => routes.clear(), // one page is enough, the rest of the address is after the #
    /** What PDF.js fetches by itself, only for the PDFs that need it: fonts, and decoders for some scans. */
    'nitro:build:public-assets': (nitro) => {
      for (const folder of ['cmaps', 'standard_fonts', 'iccs', 'wasm'])
        cpSync(`node_modules/pdfjs-dist/${folder}`, `${nitro.options.output.publicDir}/pdf/${folder}`, { recursive: true, filter: (f) => !/quickjs/i.test(basename(f)) }) // that one runs scripts in PDFs
    },
  },
})
