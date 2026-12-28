// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// refusals.spec.ts - the operator console's refusal boundaries.
//
// A Chain8 operator surface must fail closed. These journeys prove the
// boundaries that protect it: an unauthenticated browser cannot read a Chain8
// admin surface through the app BFF, a mutation without the CSRF token is
// refused, and the console does not paint an unknown page as if it existed.
//
// Every call rides the app's own BFF origin, carrying the browser's session
// cookies exactly as the console does - never a direct backend call.

import { test, expect } from '../fixtures/strict.js';
import { gotoRoute, visibleText, expectPagePaints } from '../fixtures/console.js';
import { logStep } from '../fixtures/log.js';
import { PAGE_MANIFEST } from '../fixtures/pages.js';

test.describe('Chain8 operator refusal boundaries', () => {
  test(
    'an unauthenticated browser cannot read a Chain8 admin surface through the app BFF',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The Chain8 admin surfaces read tenant-scoped supply, reserve and regulatory data. ' +
          'If an unauthenticated request were served, anyone who can reach the tenant hostname ' +
          'could read the tenant private records - the entire access model would be void.',
      },
    },
    async ({ browser, meta }) => {
      const context = await browser.newContext({ ignoreHTTPSErrors: true });
      const page = await context.newPage();
      const url = `https://${meta.adminBffHostname}/proxy/chain8-node/v1/admin/assets`;
      const res = await page.request.get(url, { failOnStatusCode: false });

      expect(
        res.status(),
        `an unauthenticated GET ${url} must be refused (401 or 403, never 2xx)`,
      ).toBeGreaterThanOrEqual(400);
      expect([401, 403].includes(res.status()), `refusal status was ${res.status()}`).toBe(true);
      logStep(`unauthenticated proxy read refused with HTTP ${res.status()}`, 'refusals');
      await context.close();
    },
  );

  test(
    'a mutation through the app BFF without the CSRF token is refused',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Every Chain8 admin mutation (mint, redemption, reserve valuation, regulatory notice) ' +
          'rides a session cookie. Without the double-submit CSRF token a malicious page could ' +
          'drive those mutations through an operator browser - a cross-site request would move ' +
          'supply or records.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      // The page request context carries the BFF session cookie but we omit the
      // CSRF header the proxy requires on a mutation.
      const url = `${operator.bff}/proxy/chain8-node/v1/admin/assets/seed`;
      const res = await page.request.post(url, {
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        data: '{}',
        failOnStatusCode: false,
      });
      expect(
        res.status(),
        `a POST ${url} without x-bff-csrf must be refused (403)`,
      ).toBe(403);
      logStep('CSRF-less mutation refused with HTTP 403', 'refusals');
    },
  );

  test(
    'the console paints an unknown SDUI page as an error, never as a working page',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A console route the service does not publish must fail visibly. If the console ' +
          'painted an empty or fabricated page for an unknown route, an operator could believe ' +
          'a surface exists and act on nothing.',
      },
    },
    async ({ operator, strict }) => {
      const page = operator.page;
      // The console GETs the unknown page definition through its own BFF; the
      // service answers 404, so the page is EXPECTED to fail.
      strict.expectHttpFailure(/\/v1\/admin\/ui\/does-not-exist$/, 404);
      strict.expectConsoleFailure('does-not-exist');

      await gotoRoute(page, '/chain8-node/does-not-exist', 2_000);
      const text = await visibleText(page);
      // The renderer surfaces a load failure (or the service's unknown-page
      // message); a working page with a title is the failure.
      expect(
        text.toLowerCase().includes('unknown') ||
          text.toLowerCase().includes('error') ||
          text.toLowerCase().includes('not found'),
        `an unknown page route must paint an error, got:\n${text.slice(0, 400)}`,
      ).toBe(true);
      void expectPagePaints;
      // The known pages still paint after the failed route: the shell recovers.
      await gotoRoute(page, PAGE_MANIFEST[0].pages[0].route, 1_500);
      await expectPagePaints(page, PAGE_MANIFEST[0].pages[0]);
      logStep('unknown SDUI route painted an error and the shell recovered', 'refusals');
    },
  );
});
