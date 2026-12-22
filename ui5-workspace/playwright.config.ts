import {defineConfig, devices} from '@playwright/test';
export default defineConfig({
  testDir: './tests', timeout: 30000, fullyParallel: false,
  use: {baseURL: process.env.WORKSPACE_URL || 'http://127.0.0.1:7932/workspace/', channel: 'chrome', trace: 'retain-on-failure'},
  projects: [
    {name: 'desktop', use: {...devices['Desktop Chrome'], viewport: {width: 1440, height: 1000}}},
    {name: 'phone', use: {...devices['iPhone 13'], defaultBrowserType: 'chromium', channel: 'chrome'}},
    {name: 'tablet', use: {...devices['iPad Mini'], defaultBrowserType: 'chromium', channel: 'chrome'}}
  ]
});
