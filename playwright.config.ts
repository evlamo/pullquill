import { defineConfig } from '@playwright/test'

/** One worker, so memory use stays small. The app is the built one, served as plain files under /pullquill/ on 4356, a port `npm run preview` does not use. The lab page for the drawing code is on 4354. */
const app = 'http://localhost:4356/pullquill/'
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  fullyParallel: false,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: { baseURL: app, trace: 'off', screenshot: 'only-on-failure', acceptDownloads: true },
  projects: [
    { name: 'computer', testMatch: ['journey.spec.ts', 'computer.spec.ts', 'keep.spec.ts', 'says.spec.ts'], use: { viewport: { width: 1280, height: 800 } } },
    { name: 'phone', testMatch: ['journey.spec.ts', 'phone.spec.ts', 'says.spec.ts'], use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
    { name: 'drawing', testMatch: 'drawing.spec.ts', use: { baseURL: 'http://localhost:4354', viewport: { width: 512, height: 512 } } },
  ],
  webServer: [
    { command: 'node scripts/serve.ts 4356', url: app, reuseExistingServer: false },
    { command: 'npx vite --port 4354 --strictPort', url: 'http://localhost:4354/lab/index.html', reuseExistingServer: false },
  ],
})
