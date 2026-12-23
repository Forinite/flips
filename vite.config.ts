import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
export default defineConfig({
  base: './', // the same files load from file://, capacitor:// and the web
  plugins: [react()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
  server: { port: 5199 }, preview: { port: 5199 },
  test: { include: ['tests/**/*.test.ts'] },
})
