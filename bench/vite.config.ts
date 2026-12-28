import { defaultClientConditions, defineConfig } from 'vite'

// The speed test, a page of its own: npx vite build bench
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }
export default defineConfig({
  worker: { format: 'es' },
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions] },
  server: { headers },
  preview: { headers },
  build: { target: 'es2022', outDir: '../dist-bench', emptyOutDir: true },
})
