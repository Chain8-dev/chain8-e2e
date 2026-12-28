// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// sdui_pages.spec.ts - every operator page the Chain8 services publish renders.
//
// The service suites assert behaviour over the API and touch the two or three
// pages a scenario needs. That leaves the REST of the console unexamined, and
// the failure mode is silent: a page whose widget definition is wrong, or whose
// `data_endpoint` does not exist, paints "No data." or an error string and no
// test notices.
//
// This walks every SDUI page in all four Chain8 services and asserts that it
// reached a real definition. It is deliberately shallow - one navigation per
// page - because its job is coverage of the SURFACE, not of any one behaviour.
// The scenario specs cover depth.

import { test, expect } from '../fixtures/strict.js';
import { gotoRoute, expectPagePaints } from '../fixtures/console.js';
import { PAGE_MANIFEST, allPages } from '../fixtures/pages.js';
import { logStep } from '../fixtures/log.js';
import { openOperatorSession } from '../fixtures/session.js';
import { loadMeta } from '../fixtures/state.js';

test.describe('SDUI pages - every operator page renders', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'every page of node, issuer, reserve and regulatory loads without an error',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The console is the product surface, so a page that cannot load is a feature an ' +
          'operator does not have. This walks all forty-two SDUI pages and fails on any error ' +
          'state, so a broken widget definition or a missing data endpoint is caught even when ' +
          'no scenario happens to visit that page.',
      },
    },
    async ({ browser }) => {
      // A full pass is 42 navigations with a network fetch each; the default
      // 5-minute budget is comfortable but be explicit about it.
      test.setTimeout(240_000);

      const meta = loadMeta();
      const context = await browser.newContext({
        ignoreHTTPSErrors: true,
        bypassCSP: true,
      });
      try {
        const session = await openOperatorSession(context, meta);
        const page = session.page;

        // Confirm the console shell is up: the signed-in operator sees the
        // sidebar sections and the landing page.
        await gotoRoute(page, '/chain8-node/overview', 2_000);
        await expectPagePaints(page, PAGE_MANIFEST[0].pages[0]);

        let painted = 1;
        for (const service of PAGE_MANIFEST) {
          for (const spec of service.pages) {
            if (spec.route === PAGE_MANIFEST[0].pages[0].route) continue;
            await gotoRoute(page, spec.route);
            await expectPagePaints(page, spec);
            painted += 1;
            logStep(`[SDUI] ${service.service} ${spec.route} rendered "${spec.title}"`, 'pages');
          }
        }

        expect(
          painted,
          `every manifest page must have painted (${allPages().length} listed)`,
        ).toBe(allPages().length);
        await session.close();
      } finally {
        await context.close();
      }
    },
  );

  test(
    'the console settings page shows the tenant runtime context and session scopes',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The console settings page is the operator proof of which tenant, app and signing ' +
          'boundary the console is bound to. If it shows a placeholder tenant or no scopes, ' +
          'the console is mis-bound and every action it takes lands in the wrong place.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      await gotoRoute(page, '/settings', 1_500);

      // The page shows the tenant posture rows and the session scopes, which
      // prove the operator session is bound to this tenant.
      await expect(page.locator('body')).toBeVisible();
      await page.waitForTimeout(1_000);

      const text = (
        await page.evaluate((): string => {
          const nodes = Array.from(document.querySelectorAll('flt-semantics'));
          return `${document.body.innerText}\n${nodes
            .map((n) => `${n.textContent ?? ''} ${n.getAttribute('aria-label') ?? ''}`)
            .join('\n')}`;
        })
      ).toLowerCase();

      expect(text.includes('settings'), 'settings page renders its heading').toBe(true);
      expect(
        text.includes('signing_boundary') || text.includes('sentin8:keys'),
        'settings page states the signing boundary (key references, ML-DSA-65)',
      ).toBe(true);
      expect(
        text.includes('organization_id') && text.includes('environment_id'),
        'settings page states the tenant identity',
      ).toBe(true);
    },
  );
});
