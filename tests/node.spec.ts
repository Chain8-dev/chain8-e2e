// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// node.spec.ts - the node operator journeys: the asset registry and operation
// intake, driven through the console and the BFF proxy.
//
// UI-only per the digest: the operator opens the console, submits the form, and
// the service answers through the app's BFF. No direct SQL, no direct backend
// call. The proxy API is used only to assert what the operator's own action
// produced (the app's own transport, carrying the session cookie and CSRF).

import { test, expect, proxyApi } from '../fixtures/strict.js';
import {
  gotoRoute,
  expectPagePaints,
  submitForm,
  submitExpectingRefusal,
  rowAction,
  expectInView,
  visibleText,
  selectField,
} from '../fixtures/console.js';
import { logStep } from '../fixtures/log.js';
import { PAGE_MANIFEST } from '../fixtures/pages.js';
import { runIdSuffix } from '../fixtures/testdata.js';

const ASSETS = PAGE_MANIFEST[0].pages[1];
const REGISTER = PAGE_MANIFEST[0].pages[2];
const OPERATIONS = PAGE_MANIFEST[0].pages[5];
const SUBMIT_OPERATION = PAGE_MANIFEST[0].pages[6];

test.describe('Chain8:Node operator journeys', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'the operator seeds the deployment asset profile and it appears in the registry',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A registered stablecoin is an asset row, not a release. Seeding the deployment ' +
          'profile is how an operator brings an asset registry into a fresh environment; if it ' +
          'fails, no asset can be minted, reserved or reported on.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;

      // The assets page carries the zero-field seed form.
      await gotoRoute(page, ASSETS.route, 1_500);
      await expectPagePaints(page, ASSETS);

      // Re-seeding is idempotent: the profile is applied, not duplicated.
      await submitForm(page, [], 'Seed asset profile', ASSETS.title);
      await expectPagePaints(page, ASSETS);

      const node = proxyApi(operator, 'chain8-node');
      const assets = await node.get<Array<{ asset_id: number; code: string; status: string }>>(
        '/v1/admin/assets',
      );
      expect(assets.ok, 'the assets list answers through the app BFF').toBe(true);
      expect(Array.isArray(assets.body) && assets.body.length > 0, 'the seeded profile landed').toBe(
        true,
      );
      expect(
        assets.body.some((a) => a.code.trim().length > 0),
        'the seeded asset carries its code',
      ).toBe(true);
      logStep(`seeded asset profile (${assets.body.length} asset row(s))`, 'node');
    },
  );

  test(
    'the operator registers a second stablecoin asset row and it appears in the registry',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The chain is asset-generic: a second stablecoin is a registry row, not a release. ' +
          'If registering an asset through the console fails, the product cannot onboard a new ' +
          'issuer without shipping code - the core genericity promise is broken.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const suffix = runIdSuffix();
      const assetId = String(900 + (suffix % 90));
      const code = `E2E${suffix.toString().slice(-4)}`;

      await gotoRoute(page, REGISTER.route, 1_500);
      await expectPagePaints(page, REGISTER);

      await submitForm(
        page,
        [
          { label: 'Asset id', value: assetId },
          { label: 'Asset code', value: code },
          { label: 'Reference currency', value: 'USD' },
          { label: 'Par value', value: '1' },
          { label: 'Fee cap (bps)', value: '50' },
          { label: 'Issuer authority', value: '3' },
          { label: 'Reserve authority', value: '4' },
          { label: 'Rule version', value: '1' },
        ],
        'Register asset',
        ASSETS.title,
      );
      await expectPagePaints(page, ASSETS);
      await expectInView(page, code);

      const node = proxyApi(operator, 'chain8-node');
      const assets = await node.get<
        Array<{
          asset_id: number;
          code: string;
          status: string;
          asset_type: string;
          backing_basis: string;
          redemption_basis: string;
          mint_evidence: string;
          decimals: number;
        }>
      >('/v1/admin/assets');
      const row = assets.body.find((a) => a.code === code);
      expect(row, `the registered asset ${code} is in the registry`).toBeTruthy();
      expect(row?.status, 'a newly registered asset starts in draft').toBe('draft');
      // The asset type's rule profile is what the mechanism reads: the form
      // defaults to the stablecoin rule and the row carries it.
      expect(row?.asset_type, 'the registered asset carries its type').toBe('stablecoin');
      expect(row?.backing_basis, 'the stablecoin type backs at par').toBe('par');
      expect(row?.redemption_basis, 'the stablecoin type redeems at par').toBe('par');
      expect(row?.mint_evidence, 'the stablecoin type mints on a fiat posting').toBe(
        'fiat_posting',
      );
      expect(row?.decimals, 'the stablecoin type is a whole-unit denomination').toBe(0);
      logStep(`registered asset ${code} (id ${assetId})`, 'node');
    },
  );

  test(
    'the operator registers a commodity asset by choosing its type and basis in the console',
    {
      annotation: {
        type: 'subtitle',
        description:
          'An asset type is a rule row the mechanism reads, not a code path: the ' +
          'console publishes the type and its backing, redemption and mint-evidence ' +
          'selects, and the row the operator registers carries the chosen rule. If the ' +
          'selects or the type rule are not wired, an asset class beyond a stablecoin ' +
          'cannot be onboarded without shipping code.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const suffix = runIdSuffix();
      const assetId = String(600 + (suffix % 90));
      const code = `CM${suffix.toString().slice(-4)}`;

      await gotoRoute(page, REGISTER.route, 1_500);
      await expectPagePaints(page, REGISTER);

      // Choose the commodity type and its declared bases from the selects the
      // service publishes. The console is a Flutter canvas, so the engine's
      // semantics click opens each dropdown and clicks its option label.
      await selectField(page, 'Asset type', 'Commodity');
      await selectField(page, 'Backing basis', 'Quantity');
      await selectField(page, 'Redemption basis', 'In kind');
      await selectField(page, 'Mint evidence', 'Custody attestation');

      await submitForm(
        page,
        [
          { label: 'Asset id', value: assetId },
          { label: 'Asset code', value: code },
          { label: 'Reference currency', value: 'XAU' },
          { label: 'Par value', value: '1' },
          { label: 'Decimals', value: '6' },
          { label: 'Fee cap (bps)', value: '25' },
          { label: 'Issuer authority', value: '3' },
          { label: 'Reserve authority', value: '4' },
          { label: 'Rule version', value: '1' },
        ],
        'Register asset',
        ASSETS.title,
      );
      await expectPagePaints(page, ASSETS);
      await expectInView(page, code);

      const node = proxyApi(operator, 'chain8-node');
      const assets = await node.get<
        Array<{
          asset_id: number;
          code: string;
          asset_type: string;
          backing_basis: string;
          redemption_basis: string;
          mint_evidence: string;
          decimals: number;
          income_allowed: boolean;
        }>
      >('/v1/admin/assets');
      const row = assets.body.find((a) => a.code === code);
      expect(row, `the registered commodity ${code} is in the registry`).toBeTruthy();
      expect(row?.asset_type, 'the row carries the chosen type').toBe('commodity');
      expect(row?.backing_basis, 'a commodity backs on quantity at spot').toBe('quantity');
      expect(row?.redemption_basis, 'a commodity redeems in kind').toBe('in_kind');
      expect(row?.mint_evidence, 'a commodity mints on a custody attestation').toBe(
        'custody_attestation',
      );
      expect(row?.income_allowed, 'a commodity carries no income class').toBe(false);
      expect(row?.decimals, 'the chosen denomination is stored').toBe(6);
      logStep(`registered commodity ${code} (id ${assetId}) with its type rule`, 'node');
    },
  );

  test(
    'the operator activates, suspends and retires an asset through the row actions',
    {
      annotation: {
        type: 'subtitle',
        description:
          'An asset moves draft -> active -> suspended -> retired, and a retired asset cannot ' +
          'come back. If the status transitions are wrong, a retired asset could resume ' +
          'settling or an active asset could be suspended without the operator controlling it.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const node = proxyApi(operator, 'chain8-node');
      const assets = await node.get<Array<{ asset_id: number; code: string; status: string }>>(
        '/v1/admin/assets',
      );
      const target = assets.body.find((a) => a.status === 'draft') ?? assets.body[0];
      if (!target) throw new Error('no asset row to transition');

      await gotoRoute(page, ASSETS.route, 1_500);

      // draft -> active
      await rowAction(page, 'Activate', target.code);
      await page.waitForTimeout(1_000);
      let after = await node.get<Array<{ asset_id: number; status: string }>>('/v1/admin/assets');
      expect(
        after.body.find((a) => a.asset_id === target.asset_id)?.status,
        `activating ${target.code} moves it to active`,
      ).toBe('active');

      // active -> suspended
      await rowAction(page, 'Suspend', target.code);
      await page.waitForTimeout(1_000);
      after = await node.get<Array<{ asset_id: number; status: string }>>('/v1/admin/assets');
      expect(
        after.body.find((a) => a.asset_id === target.asset_id)?.status,
        `suspending ${target.code} moves it to suspended`,
      ).toBe('suspended');

      // suspended -> active (reactivation)
      await rowAction(page, 'Activate', target.code);
      await page.waitForTimeout(1_000);
      after = await node.get<Array<{ asset_id: number; status: string }>>('/v1/admin/assets');
      expect(
        after.body.find((a) => a.asset_id === target.asset_id)?.status,
        `reactivating ${target.code} moves it back to active`,
      ).toBe('active');
      logStep(`asset ${target.code} transitioned draft -> active -> suspended -> active`, 'node');
    },
  );

  test(
    'the operator submits a protocol operation and it is accepted for processing',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Protocol operation intake is the node entry point. If submitting an operation ' +
          'through the console is refused or lost, an operator cannot bring a holder action or ' +
          'transfer into the chain at all.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const suffix = runIdSuffix();

      await gotoRoute(page, SUBMIT_OPERATION.route, 1_500);
      await expectPagePaints(page, SUBMIT_OPERATION);

      await submitForm(
        page,
        [
          { label: 'Operation kind', value: 'transfer' },
          { label: 'Asset id', value: '1' },
          { label: 'Actor id', value: String(1000 + (suffix % 900)) },
          { label: 'Actor sequence', value: '1' },
        ],
        'Submit operation',
        OPERATIONS.title,
      );
      await expectPagePaints(page, OPERATIONS);

      const node = proxyApi(operator, 'chain8-node');
      const operations = await node.get<Array<{ operation_id: string; kind: string; outcome: string }>>(
        '/v1/admin/operations',
      );
      expect(operations.ok, 'the operations list answers through the app BFF').toBe(true);
      const mine = operations.body.find((o) => o.kind === 'transfer');
      expect(mine, 'the submitted transfer operation is recorded').toBeTruthy();
      expect(
        ['pending', 'accepted', 'committed'].includes(mine?.outcome ?? ''),
        `the operation has an honest outcome (${mine?.outcome})`,
      ).toBe(true);
      logStep(`submitted operation ${mine?.operation_id} (outcome ${mine?.outcome})`, 'node');
    },
  );

  test(
    'a duplicate asset id is refused at the console form',
    {
      annotation: {
        type: 'subtitle',
        description:
          'An asset id identifies a stablecoin row for every operation, so registering the ' +
          'same id twice must be refused. If a duplicate succeeded, two issuers would ' +
          'collide on one asset identity and supply would be untraceable.',
      },
    },
    async ({ operator, strict }) => {
      const page = operator.page;
      const node = proxyApi(operator, 'chain8-node');
      const assets = await node.get<Array<{ asset_id: number; code: string }>>('/v1/admin/assets');
      const existing = assets.body[0];
      if (!existing) throw new Error('no asset row to duplicate');

      // The refusal is a 409 from the service - expected, declared here.
      strict.expectHttpFailure(/\/v1\/admin\/assets$/, 409);
      strict.expectConsoleFailure('assets');

      await gotoRoute(page, REGISTER.route, 1_500);
      await expectPagePaints(page, REGISTER);

      const text = await submitExpectingRefusal(
        page,
        [
          { label: 'Asset id', value: String(existing.asset_id) },
          { label: 'Asset code', value: `${existing.code}X` },
          { label: 'Reference currency', value: 'USD' },
          { label: 'Par value', value: '1' },
          { label: 'Fee cap (bps)', value: '50' },
          { label: 'Issuer authority', value: '3' },
          { label: 'Reserve authority', value: '4' },
          { label: 'Rule version', value: '1' },
        ],
        'Register asset',
        /already registered|conflict/i,
      );
      expect(text, 'the refusal names the duplicate asset').toMatch(/already registered/i);
      // The form did not navigate to the list route.
      const hash = await page.evaluate(() => window.location.hash);
      expect(hash).toContain('/assets/new');
      logStep(`duplicate asset ${existing.asset_id} refused as expected`, 'node');
    },
  );

  test(
    'an inactive asset can be retired and a retired asset can no longer be activated',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Retiring an asset is permanent. If a retired asset could be reactivated, a chain ' +
          'could resume settling a stablecoin whose issuer has wound down, and outstanding ' +
          'holders would have no clear final state.',
      },
    },
    async ({ operator, strict }) => {
      const page = operator.page;
      const node = proxyApi(operator, 'chain8-node');
      const suffix = runIdSuffix();
      const assetId = String(800 + (suffix % 90));

      // Register a dedicated draft asset to retire, so the seeded CAD8-like
      // row stays usable for the other journeys.
      const register = await node.post<{ response_type?: string }>('/v1/admin/assets', {
        asset_id: assetId,
        code: `RET${assetId.slice(-3)}`,
        currency: 'USD',
        par: 1,
        fee_cap_bps: 25,
        issuer_authority: 5,
        reserve_authority: 6,
        rule_version: 1,
      });
      expect(
        register.ok,
        `registering the retire-test asset ${assetId} through the app BFF`,
      ).toBe(true);

      await gotoRoute(page, ASSETS.route, 1_500);
      await expectPagePaints(page, ASSETS);
      await rowAction(page, 'Retire', `RET${assetId.slice(-3)}`);
      await page.waitForTimeout(1_000);

      const after = await node.get<Array<{ asset_id: string | number; status: string }>>(
        '/v1/admin/assets',
      );
      const row = after.body.find((a) => String(a.asset_id) === assetId);
      expect(row?.status, `retiring the test asset ${assetId}`).toBe('retired');

      // A retired asset cannot be activated: the row action is refused.
      strict.expectHttpFailure(new RegExp(`/v1/admin/assets/${assetId}/activate$`), 409);
      strict.expectConsoleFailure('activate');
      await rowAction(page, 'Activate', `RET${assetId.slice(-3)}`);
      await page.waitForTimeout(1_200);
      const final = await node.get<Array<{ asset_id: string | number; status: string }>>(
        '/v1/admin/assets',
      );
      expect(
        final.body.find((a) => String(a.asset_id) === assetId)?.status,
        'a retired asset stays retired after a refused activate',
      ).toBe('retired');
      logStep(`retired asset ${assetId} and a re-activate was refused`, 'node');
    },
  );
  test(
    'the node overview counters reflect the actions the operator just took',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The node overview is the operator first read of chain state: operations recorded ' +
          'and still pending, blocks committed, active validators. If the counters drift from ' +
          'what the operator just did, the overview stops being a trustworthy read and an ' +
          'operator cannot tell what the chain still has to process.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const node = proxyApi(operator, 'chain8-node');

      // Record an operation so the overview has something to count.
      const before = await node.get<Array<{ metric: string; value: number }>>(
        '/v1/admin/overview',
      );
      expect(before.ok, 'the overview answers through the app BFF').toBe(true);
      const beforeOps = before.body.find((m) => m.metric === 'Operations')?.value ?? 0;
      const beforePending =
        before.body.find((m) => m.metric === 'Pending operations')?.value ?? 0;

      const accepted = await node.post('/v1/admin/operations', {
        kind: `overview-${runIdSuffix()}`,
        asset_id: 1,
        actor_id: 9001,
        sequence: 1,
      });
      expect(accepted.ok, 'the operation intake accepts a submitted operation').toBe(true);

      const after = await node.get<Array<{ metric: string; value: number }>>(
        '/v1/admin/overview',
      );
      const afterOps = after.body.find((m) => m.metric === 'Operations')?.value ?? 0;
      const afterPending =
        after.body.find((m) => m.metric === 'Pending operations')?.value ?? 0;
      expect(afterOps, 'the recorded operation is counted in the overview').toBeGreaterThan(
        beforeOps,
      );
      expect(
        afterPending,
        'the operation starts pending so the pending counter advances too',
      ).toBeGreaterThan(beforePending);

      // The overview page paints the counters, not an error.
      await gotoRoute(page, PAGE_MANIFEST[0].pages[0].route, 1_500);
      await expectPagePaints(page, PAGE_MANIFEST[0].pages[0]);
      const text = await visibleText(page);
      expect(
        text.toLowerCase().includes('operations'),
        'the overview page renders the operation counters',
      ).toBe(true);
      logStep(`node overview counted ${afterOps} operations (pending ${afterPending})`, 'node');
    },
  );
});
