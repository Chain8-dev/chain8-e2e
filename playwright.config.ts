// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// Chain8 e2e - Playwright TypeScript configuration.
//
// The suite drives only the browser and the BFF proxy. Platform setup is the
// operator's responsibility (sentin8-cli); no direct database access, no direct
// backend calls and no certificate-verification bypass exist in these specs.

import { defineConfig, devices } from '@playwright/test';
import { platformDomain } from './fixtures/env.js';

const DOMAIN = platformDomain();
const HEADLESS = process.env.PLAYWRIGHT_HEADED !== 'true';
const WORKERS = Number.parseInt(process.env.PLAYWRIGHT_WORKERS ?? '1', 10);
const MAX_FAILURES = Number.parseInt(process.env.PLAYWRIGHT_MAX_FAILURES ?? '1', 10);

export default defineConfig({
  testDir: './tests',
  maxFailures: MAX_FAILURES,
  fullyParallel: false,
  workers: WORKERS,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 10_000 },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ['json', { outputFile: 'playwright-report/results.json' }],
  ],
  use: {
    baseURL: `https://chain8-admin.prod.chain8.${DOMAIN}`,
    headless: HEADLESS,
    ignoreHTTPSErrors: false,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
