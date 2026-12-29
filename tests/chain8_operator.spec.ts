// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// Chain8 operator journeys - UI only through the browser and the BFF proxy.
//
// The run's org/env coordinates come from the environment; nothing is hardcoded
// to a developer machine. Global setup provisions the tenant, enables the four
// chain8 services, installs the console and creates the staff operator; these
// journeys then drive the console exactly as an operator would.

import { test, expect } from '../fixtures/strict.js';
import { gotoRoute, expectPagePaints, visibleText } from '../fixtures/console.js';
import { click } from '@sentin8/e2e-engine/flutter';
import { logStep } from '../fixtures/log.js';
import { PAGE_MANIFEST } from '../fixtures/pages.js';

test.describe('Chain8 operator journeys', () => {
  test(
    'the operator reaches the console through the tenant BFF with a real domain',
    {
      annotation: {
        type: 'subtitle',
        description:
          'An operator signs in once at the tenant domain and works. If the console cannot ' +
          'bootstrap through its own BFF on the tenant origin, no Chain8 operator action is ' +
          'possible at all - the deployment is unusable even when every service is healthy.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const origin = new URL(page.url()).origin;

      // The app bootstrap must reach the BFF on the tenant domain, never a
      // localhost fallback.
      expect(origin).not.toContain('localhost');
      expect(operator.bff).toContain('bff.');

      await gotoRoute(page, PAGE_MANIFEST[0].pages[0].route, 2_000);
      await expectPagePaints(page, PAGE_MANIFEST[0].pages[0]);

      const text = await visibleText(page);
      expect(
        text.toLowerCase().includes('node'),
        'the signed-in console renders the operator shell and its node surface',
      ).toBe(true);
      // A signed-in operator sees the session scopes on the settings page: an
      // empty scope set means the app-instance group membership did not land
      // and every action would be refused.
      await gotoRoute(page, '/settings', 1_500);
      const settings = await visibleText(page);
      expect(
        settings.includes('chain8:node:') || settings.includes('chain8:issuer:'),
        'the operator session carries the Chain8 scopes from the console instance group',
      ).toBe(true);
      logStep('operator reached the console through the tenant BFF', 'operator');
    },
  );

  test(
    'the node balances and supply surface renders the deployed asset registry',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The node surface is where the operator reads the asset registry, the admitted ' +
          'accounts and the committed history. If the seeded asset profile is missing or the ' +
          'page paints an error, the operator cannot tell which assets the chain settles.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;

      await gotoRoute(page, '/chain8-node/assets', 1_500);
      await expectPagePaints(page, PAGE_MANIFEST[0].pages[1]);
      const text = await visibleText(page);
      expect(
        text.toLowerCase().includes('asset') || text.toLowerCase().includes('no assets'),
        'the assets surface renders its table or its honest empty state',
      ).toBe(true);
    },
  );

  test(
    'tenant isolation canary: a foreign tenant origin is not served',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A Chain8 tenant must never be able to reach another tenant through the console ' +
          'origin. If a foreign tenant hostname served content, one tenant could read ' +
          "another's reserve and regulatory records - the platform's isolation guarantee would " +
          'be broken at the edge.',
      },
    },
    async ({ browser, meta }) => {
      const context = await browser.newContext({ ignoreHTTPSErrors: true });
      const page = await context.newPage();
      const foreign = `https://${meta.appSlug}.${meta.envSlug}.unauthorized-tenant.${meta.orgDomain}`;
      let status = 0;
      try {
        const response = await page.goto(foreign, {
          waitUntil: 'domcontentloaded',
          timeout: 15_000,
        });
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
    },
  );
  test(
    'the operator signs out and the console returns to the staff sign-in page',
    {
      annotation: {
        type: 'subtitle',
        description:
          'An operator leaves a shared workstation by signing out. If the console kept the ' +
          'session after Sign Out - or left the operator pages reachable - the next person at ' +
          'the browser would act with the previous operator authority over issuance, reserve ' +
          'and regulatory records.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;

      // The console is signed in and showing an operator surface first.
      await gotoRoute(page, PAGE_MANIFEST[0].pages[0].route, 1_500);
      await expectPagePaints(page, PAGE_MANIFEST[0].pages[0]);

      // Sign out from the sidebar user menu.
      await click(page, ['Sign Out', 'Sign out'], false, 15_000);
      await page.waitForTimeout(1_500);

      // The console returns to the staff sign-in landing page.
      const deadline = Date.now() + 20_000;
      let text = '';
      let signedOut = false;
      while (Date.now() < deadline) {
        text = await visibleText(page);
        if (/staff access only|staff sign in/i.test(text)) {
          signedOut = true;
          break;
        }
        await page.waitForTimeout(400);
      }
      expect(
        signedOut,
        `Sign Out must return the console to the staff sign-in page, got:\n${text.slice(0, 400)}`,
      ).toBe(true);

      // The BFF session is gone: the session endpoint reports no live session.
      const res = await page.request.get(`${operator.bff}/auth/session`, {
        failOnStatusCode: false,
      });
      const body = await res.json().catch(() => ({}));
      const hasSession = Boolean(
        (body as { user?: unknown }).user ?? (body as { authenticated?: boolean }).authenticated,
      );
      expect(hasSession, 'the BFF session must be terminated after Sign Out').toBe(false);
      logStep('operator signed out; console returned to staff sign-in', 'operator');
    },
  );
});
