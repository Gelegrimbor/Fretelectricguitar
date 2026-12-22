import { defineConfig } from 'vitest/config'
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 2000 }, worker: { format: 'es' }, test: { testTimeout: 30000 } })
