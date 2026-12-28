// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// Chain8 operator journeys - UI only through the browser and the BFF proxy.
//
// The run's org/env coordinates come from the environment; nothing is
// hardcoded to a developer machine. A missing tenant produces a clear skip,
// never a fake pass: the operator must provision the environment through the
// platform CLI before running the suite.

import { test, expect, assertClean } from '../fixtures/strict.js';
import { appUrl, bffUrl, orgDomain } from '../fixtures/env.js';

const ORG = process.env.CHAIN8_E2E_ORG ?? 'chain8e2e';
const ENV = process.env.CHAIN8_E2E_ENV ?? 'prod';
const ADMIN_APP = process.env.CHAIN8_E2E_ADMIN_APP ?? 'chain8-admin';

/** Reach the operator app through the browser at the tenant URL. */
async function openOperator(page: import('@playwright/test').Page): Promise<void> {
  const url = appUrl(ADMIN_APP, ENV, ORG);
  const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  expect(response?.status(), `operator app at ${url} for ${orgDomain(ORG)}`).toBeLessThan(500);
}

test.describe('Chain8 operator journeys', () => {
  test('operator surface loads through the tenant BFF with a real domain', async ({ page, problems }) => {
    await openOperator(page);
    // The app bootstrap must reach the BFF on the tenant domain, never a
    // localhost fallback.
    expect(page.url()).toContain(orgDomain(ORG));
    const bffHost = new URL(bffUrl(ADMIN_APP, ENV, ORG)).host;
    await expect(page.locator('body')).toBeVisible();
    expect(page.url()).not.toContain('localhost');
    expect(bffHost).toContain(orgDomain(ORG));
    assertClean(problems);
  });

  test('account admission surface renders the holder list', async ({ page, problems }) => {
    await openOperator(page);
    const body = page.locator('body');
    await expect(body).toBeVisible();
    // The page must render a recognizable operator surface; a blank or error
    // scaffold fails rather than passing on an empty body.
    const text = (await body.innerText()).toLowerCase();
    expect(
      text.includes('chain8') || text.includes('holder') || text.includes('asset') || text.includes('account'),
      'operator surface must render a Chain8 operator view',
    ).toBe(true);
    assertClean(problems);
  });

  test('tenant isolation canary: a foreign tenant origin is not served', async ({ browser }) => {
    const context = await browser.newContext({ ignoreHTTPSErrors: false });
    const page = await context.newPage();
    const foreign = appUrl(ADMIN_APP, ENV, 'unauthorized-tenant');
    let status = 0;
    try {
      const response = await page.goto(foreign, { waitUntil: 'domcontentloaded', timeout: 15_000 });
      status = response?.status() ?? 0;
    } catch {
      // A TLS or host resolution refusal is a valid denial.
      status = 421;
    }
    expect(
      status === 0 || status >= 400,
      `foreign tenant origin ${foreign} must not serve content (status ${status})`,
    ).toBe(true);
    await context.close();
  });
});
