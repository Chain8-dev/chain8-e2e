// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// Strict browser assertions: every console error and every HTTP failure
// during a UI journey fails the test. The suite drives only the browser and
// the BFF proxy - never SQL or a direct backend call.

import { test as base, expect, type Page } from '@playwright/test';

export interface StrictFixtures {
  page: Page;
  problems: string[];
}

export const test = base.extend<StrictFixtures>({
  problems: async ({}, use) => {
    await use([]);
  },
  page: async ({ page, problems }, use) => {
    page.on('console', (message) => {
      if (message.type() === 'error') {
        problems.push(`console: ${message.text()}`);
      }
    });
    page.on('response', (response) => {
      if (response.status() >= 400) {
        problems.push(`http ${response.status()}: ${response.url()}`);
      }
    });
    await use(page);
  },
});

export { expect };

/** Fail when a journey produced a console error or an HTTP failure. */
export function assertClean(problems: string[]): void {
  expect(problems, problems.join('\n')).toEqual([]);
}
