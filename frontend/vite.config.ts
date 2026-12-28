import vue from '@vitejs/plugin-vue'
import { cpSync } from 'node:fs'
import { basename } from 'node:path'
import { defaultClientConditions, type Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// "Cross-origin isolated": only then may the processor use several cores at once
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }

/** What PDF.js fetches by itself, only for the PDFs that need it: fonts, and decoders for some scans. */
const forPdfs = (): Plugin => ({
  name: 'for-pdfs',
  apply: 'build',
  writeBundle({ dir }) {
    for (const folder of ['cmaps', 'standard_fonts', 'iccs', 'wasm'])
      cpSync(`node_modules/pdfjs-dist/${folder}`, `${dir}/pdf/${folder}`, { recursive: true, filter: (f) => !/quickjs/i.test(basename(f)) }) // that one runs scripts in PDFs
  },
})

export default defineConfig(({ mode }) => ({
  plugins: [vue(), mode !== 'bench' && forPdfs()],
  worker: { format: 'es' },
  // the page fetches the 28 MB program itself, in parts, with the models
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] },
  test: { testTimeout: 30_000 },
  server: { headers },
  preview: { headers },
  build: { target: 'es2022', ...(mode === 'bench' && { outDir: 'dist-bench', rollupOptions: { input: 'bench/index.html' } }) },
}))
