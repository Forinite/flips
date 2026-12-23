import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'e2e', timeout: 60_000, expect: { timeout: 8000 }, workers: 1, retries: process.env.CI ? 1 : 0, reporter: [['list']],
  use: { actionTimeout: 8000, baseURL: 'http://localhost:5199', viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure', launchOptions: { executablePath: process.env.CHROME_PATH || undefined, args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } },
  webServer: { command: 'npx vite preview --port 5199 --strictPort', url: 'http://localhost:5199', reuseExistingServer: true },
})
