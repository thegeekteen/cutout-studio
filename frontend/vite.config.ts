import vue from '@vitejs/plugin-vue'
import { defaultClientConditions } from 'vite'
import { defineConfig } from 'vitest/config'

// "Cross-origin isolated": only then may the processor use several cores at once
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }

export default defineConfig(({ mode }) => ({
  plugins: [vue()],
  worker: { format: 'es' },
  // the page fetches the 28 MB program itself, in parts, with the models
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] },
  test: { testTimeout: 30_000 },
  server: { headers },
  preview: { headers },
  build: { target: 'es2022', ...(mode === 'bench' && { outDir: 'dist-bench', rollupOptions: { input: 'bench/index.html' } }) },
}))
