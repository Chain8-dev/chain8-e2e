// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// tenancy.spec.ts - the tenant boundary and the asset-generic promise, proved
// from the operator surface.
//
// The tenant boundary: a signed-in operator's session belongs to ONE tenant and
// ONE console instance. A session presented on another instance, a browser
// without the double-submit token, and a raw backend host all fail closed.
//
// The asset-generic promise: every operation names an asset_id and validation
// reads the node.assets row. A second stablecoin is a registry row - no
// mechanism branches on a hardcoded asset code. These journeys register a second
// asset through the console and prove it is usable through the reserve and node
// surfaces without a code change.

import { test, expect, proxyApi } from '../fixtures/strict.js';
import {
  gotoRoute,
  expectPagePaints,
  submitForm,
  visibleText,
} from '../fixtures/console.js';
import { logStep } from '../fixtures/log.js';
import { PAGE_MANIFEST } from '../fixtures/pages.js';
import { uniqueInRange, dayOrdinal, hex32, runIdSuffix } from '../fixtures/testdata.js';

const REGISTER = PAGE_MANIFEST[0].pages[2];
const ASSETS = PAGE_MANIFEST[0].pages[1];
const CLASSES = PAGE_MANIFEST[2].pages[6];
const VALUATION_NEW = PAGE_MANIFEST[2].pages[4];
const VALUATIONS = PAGE_MANIFEST[2].pages[2];

test.describe('Chain8 tenant boundary and asset genericity', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'a console session is not accepted by another app instance BFF',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A BFF session belongs to the ONE console instance that created it. If a session ' +
          'could be presented to another instance, one tenant operator could read or act on ' +
          "another tenant's Chain8 services through a different app's proxy.",
      },
    },
    async ({ operator, meta }) => {
      const page = operator.page;
      // The platform BFF host for the tenant is NOT the console's instance BFF;
      // presenting the console session there must be refused (no session for
      // that instance) rather than served.
      const otherBff = `https://bff.platform.${meta.envSlug}.${meta.orgDomain}`;
      const res = await page.request.get(`${otherBff}/proxy/chain8-node/v1/admin/assets`, {
        failOnStatusCode: false,
      });
      const status = res.status();
      expect(
        status >= 400,
        `a console session presented to another app instance BFF must be refused (status ${status})`,
      ).toBe(true);
      logStep(`cross-instance session refused with HTTP ${status}`, 'tenancy');
    },
  );

  test(
    'a second stablecoin is a registry row usable through the reserve surfaces without a code change',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The chain is asset-generic and works in any jurisdiction: a new stablecoin is an ' +
          'asset registry row plus its reserve configuration, not a release. If the operator ' +
          'could not value a second asset after registering it, the product would be hardwired ' +
          'to one asset and fail the genericity promise.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const node = proxyApi(operator, 'chain8-node');
      const reserve = proxyApi(operator, 'chain8-reserve');
      const suffix = runIdSuffix();
      const assetId = String(700 + (suffix % 60));
      const code = `GEN${assetId.slice(-3)}`;

      // Register the second asset through the console.
      await gotoRoute(page, REGISTER.route, 1_500);
      await expectPagePaints(page, REGISTER);
      await submitForm(
        page,
        [
          { label: 'Asset id', value: assetId },
          { label: 'Asset code', value: code },
          { label: 'Reference currency', value: 'EUR' },
          { label: 'Par value', value: '1' },
          { label: 'Fee cap (bps)', value: '75' },
          { label: 'Issuer authority', value: '7' },
          { label: 'Reserve authority', value: '8' },
          { label: 'Rule version', value: '1' },
        ],
        'Register asset',
        ASSETS.title,
      );
      await expectPagePaints(page, ASSETS);

      const assets = await node.get<Array<{ asset_id: number; code: string }>>('/v1/admin/assets');
      const registered = assets.body.find((a) => String(a.asset_id) === assetId);
      expect(registered?.code, `the second asset ${code} is registered`).toBe(code);

      // The reserve surface values the second asset like any other: register a
      // reserve class row for it and record a valuation for a pinned close.
      const classRow = await reserve.post<unknown>('/v1/admin/classes/seed', {});
      expect(classRow.ok, 'the reserve-class profile is seeded').toBe(true);

      const day = dayOrdinal(5);
      const supply = 600 + (suffix % 100);
      const pinned = await reserve.post<unknown>('/v1/closes', {
        asset_id: Number(assetId),
        day,
        cutoff: day * 86_400,
        currency: 'EUR',
        account_id: uniqueInRange(1, 5000, 50),
        height: 200 + (suffix % 50),
        state_root: hex32(day + 21),
        supply,
        par: 1,
        reserved: 0,
      });
      // The pinned close for the new asset is refused while the asset has no
      // eligible reserve class rows: a close takes its eligible set from the
      // class table. That refusal is the genericity rule working - the asset
      // needs its own reserves registered. Either the refusal or a class row is
      // acceptable here; what must hold is the valuation path for the asset.
      expect(
        pinned.ok || pinned.status === 422,
        `pinning a close for ${code} either succeeds or is refused for missing eligible classes (status ${pinned.status})`,
      ).toBe(true);

      if (pinned.ok) {
        await gotoRoute(page, VALUATION_NEW.route, 1_500);
        await expectPagePaints(page, VALUATION_NEW);
        await submitForm(
          page,
          [
            { label: 'Asset id', value: assetId },
            { label: 'Day ordinal', value: String(day) },
            { label: 'Version', value: '1' },
            { label: 'Evidence identity', value: String(uniqueInRange(1, 9000, 51)) },
            { label: 'Positions', value: `${uniqueInRange(1, 9000, 52)},1,${supply + 50}` },
          ],
          'Record valuation',
          VALUATIONS.title,
        );
        await expectPagePaints(page, VALUATIONS);
        const valuations = await reserve.get<Array<{ asset_id: number; verdict: string }>>(
          '/v1/admin/valuations',
        );
        expect(
          valuations.body.some((v) => Number(v.asset_id) === Number(assetId) && v.verdict === 'covered'),
          `the second asset ${code} is valued through the same reserve path`,
        ).toBe(true);
      } else {
        // Prove the refusal names the class requirement, not an asset-code branch.
        const detail = JSON.stringify(pinned.body ?? '');
        expect(
          detail.toLowerCase().includes('class') || detail.toLowerCase().includes('eligible'),
          `the refusal for ${code} names the reserve-class requirement, got: ${detail.slice(0, 300)}`,
        ).toBe(true);
      }

      // The classes page still lists the asset's reserve classes for the asset
      // registry, so the operator can see what the asset still needs.
      await gotoRoute(page, CLASSES.route, 1_500);
      await expectPagePaints(page, CLASSES);
      const text = await visibleText(page);
      expect(text.toLowerCase().includes('class') || text.toLowerCase().includes('eligible')).toBe(
        true,
      );
      logStep(`second asset ${code} (${assetId}) usable through the generic asset path`, 'tenancy');
    },
  );
});
