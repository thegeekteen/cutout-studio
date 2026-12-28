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
  modules: ['@nuxt/ui'],
  css: ['@fontsource-variable/figtree', '~/assets/css/main.css'],
  ui: { fonts: false, theme: { colors: ['primary', 'error'] }, experimental: { componentDetection: true } },
  // Nothing is fetched from elsewhere: these few are packed into the page, all others are components (app/utils/icons.ts).
  icon: { provider: 'none', clientBundle: { icons: ['tabler:x', 'tabler:check', 'tabler:loader-2', 'tabler:chevron-down', 'tabler:chevron-right', 'tabler:minus'] } },
  colorMode: { preference: 'dark', fallback: 'dark', storageKey: 'mode' },
  app: {
    buildAssetsDir: '/assets/', // nginx.conf and public/_headers know this folder
    head: {
      title: 'Cutout Studio',
      htmlAttrs: { lang: 'en' },
      viewport: 'width=device-width, initial-scale=1',
      meta: [{ name: 'theme-color', content: '#0c2624' }],
      // the manifest makes it an app that can be installed; its icons are made from icon.svg
      link: [{ rel: 'icon', href: '/icon.svg' }, { rel: 'manifest', href: '/manifest.json' }, { rel: 'apple-touch-icon', href: '/icon-apple.png' }],
      // before anything is drawn, so that the wrong colours never flash; composables/useAppearance.ts does the rest
      script: [{ innerHTML: `document.documentElement.dataset.scheme=localStorage.getItem('scheme')||'mat'`, tagPosition: 'head' }],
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
