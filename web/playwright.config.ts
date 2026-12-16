// Playwright UAT for KosmoStream. Run from web/:  npm run test:uat
// Builds the app into uat-dist/ with a placeholder weather key, serves it with "vite preview",
// and checks it at a 390x844 phone viewport and a 400px-wide viewport. Weather, location and
// space-weather APIs are mocked in tests/uat.spec.ts, so the run is free, offline-safe for those
// services and repeatable (Bootstrap CSS still loads from its CDN).
import { defineConfig } from '@playwright/test';

// The real key is never needed: every OpenWeatherMap call is answered by the mocks.
process.env.VITE_OWM_API_KEY = process.env.UAT_OWM_KEY || 'uat-placeholder-key';
const PORT = 4179;

export default defineConfig({
  testDir: './tests',
  timeout: 45_000,
  retries: 0,
  workers: 2,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}/KosmoStream/`,
    timezoneId: 'America/New_York',
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npx vite build --outDir uat-dist --emptyOutDir && npx vite preview --outDir uat-dist --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/KosmoStream/`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    { name: 'phone-390x844', use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } },
    { name: 'narrow-400', use: { browserName: 'chromium', viewport: { width: 400, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
  ],
});
