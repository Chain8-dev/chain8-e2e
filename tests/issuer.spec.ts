// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// issuer.spec.ts - the issuer operator journeys: mint and redemption intake, the
// daily limit, and the claim dispatch/reconcile actions.
//
// Every action is the operator's own path through the console and the app BFF;
// the proxied client is the app's transport, used to assert what that action
// produced and to arrange the protocol fixtures the issuer pages do not own.

import { test, expect, proxyApi } from '../fixtures/strict.js';
import {
  gotoRoute,
  expectPagePaints,
  submitForm,
  submitExpectingRefusal,
  rowAction,
  expectInView,
} from '../fixtures/console.js';
import { logStep } from '../fixtures/log.js';
import { PAGE_MANIFEST } from '../fixtures/pages.js';
import { uniqueInRange, isoDay, dayOrdinal, runIdSuffix, runUuid } from '../fixtures/testdata.js';

const REQUESTS = PAGE_MANIFEST[1].pages[1];
const MINT = PAGE_MANIFEST[1].pages[2];
const REDEEM = PAGE_MANIFEST[1].pages[3];
const CLAIMS = PAGE_MANIFEST[1].pages[4];
const LIMITS = PAGE_MANIFEST[1].pages[6];
const SET_LIMIT = PAGE_MANIFEST[1].pages[7];
const FUNDING = PAGE_MANIFEST[1].pages[5];

test.describe('Chain8:Issuer operator journeys', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'the operator submits a mint request and it is accepted for processing',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A mint is the only supply-increasing operation, carrying the reserve attestation and ' +
          'the fiat funding reference. If the operator cannot submit a mint request through the ' +
          'console, an issuer cannot issue its stablecoin.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const suffix = runIdSuffix();

      await gotoRoute(page, MINT.route, 1_500);
      await expectPagePaints(page, MINT);

      await submitForm(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Holder id', value: String(uniqueInRange(1, 5000, 1)) },
          { label: 'Environment number', value: '1' },
          { label: 'Funding posting reference', value: String(uniqueInRange(1, 500000, 2)) },
          { label: 'Reserve snapshot version', value: '1' },
          { label: 'Units', value: String(1000 + (suffix % 900)) },
        ],
        'Submit mint request',
        REQUESTS.title,
      );
      await expectPagePaints(page, REQUESTS);

      const issuer = proxyApi(operator, 'chain8-issuer');
      const requests = await issuer.get<Array<{ kind: string; state: string }>>(
        '/v1/admin/requests',
      );
      expect(requests.ok, 'the requests list answers through the app BFF').toBe(true);
      expect(
        requests.body.some((r) => r.kind === 'mint' && r.state === 'accepted'),
        'the submitted mint request is recorded as accepted',
      ).toBe(true);
      logStep('mint request accepted and visible in the requests list', 'issuer');
    },
  );

  test(
    'the operator submits a redemption request and it is accepted for processing',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Redemption is at par, on request, with no minimum. If the operator cannot submit a ' +
          'redemption request, a holder has no path to redeem their stablecoin at par - the ' +
          'issuer obligation is unmet.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const suffix = runIdSuffix();

      await gotoRoute(page, REDEEM.route, 1_500);
      await expectPagePaints(page, REDEEM);

      await submitForm(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Holder id', value: String(uniqueInRange(1, 5000, 3)) },
          { label: 'Environment number', value: '1' },
          { label: 'Reference', value: String(uniqueInRange(1, 500000, 4)) },
          { label: 'Source account', value: String(uniqueInRange(1, 5000, 5)) },
          { label: 'Beneficiary account', value: String(uniqueInRange(1, 5000, 6)) },
          { label: 'Currency', value: 'CAD' },
          { label: 'Gross amount (minor units)', value: String(500 + (suffix % 400)) },
          { label: 'Fee (minor units)', value: '1' },
          { label: 'Due day', value: isoDay(3) },
        ],
        'Submit redemption request',
        REQUESTS.title,
      );
      await expectPagePaints(page, REQUESTS);

      const issuer = proxyApi(operator, 'chain8-issuer');
      const requests = await issuer.get<Array<{ kind: string; state: string }>>(
        '/v1/admin/requests',
      );
      expect(
        requests.body.some((r) => r.kind === 'redemption' && r.state === 'accepted'),
        'the submitted redemption request is recorded as accepted',
      ).toBe(true);
      logStep('redemption request accepted and visible in the requests list', 'issuer');
    },
  );

  test(
    'the operator sets a daily limit and it appears on the limits page',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The per-asset daily limit bounds how much volume the issuer will accept in a day. ' +
          'If setting it through the console fails, an issuer cannot impose or disclose a ' +
          'daily issuance ceiling.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const day = isoDay(0);
      const limit = String(1_000_000 + uniqueInRange(1, 5000, 7));

      await gotoRoute(page, SET_LIMIT.route, 1_500);
      await expectPagePaints(page, SET_LIMIT);

      await submitForm(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Day', value: day },
          { label: 'Limit (minor units)', value: limit },
          { label: 'Reason', value: 'e2e operator limit' },
          { label: 'Disclosure reference', value: runUuid(3) },
        ],
        'Set limit',
        LIMITS.title,
      );
      await expectPagePaints(page, LIMITS);

      const issuer = proxyApi(operator, 'chain8-issuer');
      const limits = await issuer.get<Array<{ limit_minor: number; day: string }>>(
        '/v1/admin/limits',
      );
      expect(limits.ok, 'the limits list answers through the app BFF').toBe(true);
      expect(
        limits.body.some((l) => Number(l.limit_minor) === Number(limit)),
        'the set daily limit is recorded',
      ).toBe(true);
      logStep(`daily limit ${limit} recorded for ${day}`, 'issuer');
    },
  );

  test(
    'the operator projects a claim and dispatches and reconciles it to settlement',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A redemption claim moves ready -> reconciling -> settled, and a settlement is ' +
          "recorded once. If the claim row actions do not move the phase, the issuer cannot " +
          'evidence that a holder was paid - the redemption obligation would be unproven.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const issuer = proxyApi(operator, 'chain8-issuer');
      const claimId = uniqueInRange(400000, 900000, 9);
      const suffix = runIdSuffix();

      // Arrange the claim at the protocol boundary: the issuer projects a
      // finalized burn into a claim. This is the BFF proxy - the app's own
      // transport - not a direct backend call.
      const projected = await issuer.post<{ claim_id?: number; phase?: string }>('/v1/claims', {
        claim_id: claimId,
        asset_id: 1,
        holder_id: uniqueInRange(1, 5000, 10),
        minor: 250 + (suffix % 200),
        fee: 1,
        currency: 'CAD',
        payout_ref: uniqueInRange(1, 500000, 11),
        due_day: isoDay(3),
      });
      expect(projected.ok, `projecting claim ${claimId}`).toBe(true);

      // The claim is visible on the claims page.
      await gotoRoute(page, CLAIMS.route, 1_500);
      await expectPagePaints(page, CLAIMS);
      await expectInView(page, String(claimId));

      // ready -> reconciling (Dispatch)
      await rowAction(page, 'Dispatch', String(claimId));
      await page.waitForTimeout(1_200);
      let claim = await issuer.get<{ phase: string }>(`/v1/claims/${claimId}`);
      expect(claim.body.phase, `dispatching claim ${claimId}`).toBe('reconciling');

      // reconciling -> settled (Settle)
      await rowAction(page, 'Settle', String(claimId));
      await page.waitForTimeout(1_200);
      claim = await issuer.get<{ phase: string }>(`/v1/claims/${claimId}`);
      expect(claim.body.phase, `settling claim ${claimId}`).toBe('settled');
      logStep(`claim ${claimId} ready -> reconciling -> settled`, 'issuer');
    },
  );

  test(
    'a claim returned unpaid goes back to ready for a new dispatch',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A failed payout returns the claim to ready so the issuer can dispatch it again ' +
          'within its original deadline. If an unpaid payout left the claim stuck in ' +
          'reconciling, the holder would never be paid and the deadline would silently expire.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const issuer = proxyApi(operator, 'chain8-issuer');
      const claimId = uniqueInRange(400000, 900000, 12);

      const projected = await issuer.post<{ claim_id?: number }>('/v1/claims', {
        claim_id: claimId,
        asset_id: 1,
        holder_id: uniqueInRange(1, 5000, 13),
        minor: 100,
        fee: 0,
        currency: 'CAD',
        payout_ref: uniqueInRange(1, 500000, 14),
        due_day: isoDay(2),
      });
      expect(projected.ok, `projecting claim ${claimId}`).toBe(true);

      await gotoRoute(page, CLAIMS.route, 1_500);
      await expectPagePaints(page, CLAIMS);
      await expectInView(page, String(claimId));

      await rowAction(page, 'Dispatch', String(claimId));
      await page.waitForTimeout(1_200);
      await rowAction(page, 'Unpaid', String(claimId));
      await page.waitForTimeout(1_200);

      const claim = await issuer.get<{ phase: string }>(`/v1/claims/${claimId}`);
      expect(claim.body.phase, `unpaid claim ${claimId} returns to ready`).toBe('ready');
      logStep(`claim ${claimId} reconciling -> ready after an unpaid payout`, 'issuer');
    },
  );

  test(
    'a claim projection with a fee above the gross amount is refused at the issuer',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A redemption fee can never exceed the gross amount being redeemed, or a holder ' +
          'would owe the issuer more than they redeem. The issuer refuses an out-of-range fee ' +
          'at the claim boundary, so no claim exists for an impossible fee.',
      },
    },
    async ({ operator, strict }) => {
      // The issuer refuses an out-of-range claim fee with a 400 through the app
      // BFF. The negative journey declares the expected refusal.
      strict.expectHttpFailure(/\/v1\/claims$/, 400);

      const issuer = proxyApi(operator, 'chain8-issuer');
      const claimId = uniqueInRange(400000, 900000, 15);
      const refused = await issuer.post<unknown>('/v1/claims', {
        claim_id: claimId,
        asset_id: 1,
        holder_id: uniqueInRange(1, 5000, 16),
        minor: 100,
        fee: 101,
        currency: 'CAD',
        payout_ref: uniqueInRange(1, 500000, 17),
        due_day: isoDay(3),
      });
      expect(refused.status, 'an over-gross claim fee is refused').toBe(400);
      logStep('over-gross claim fee refused as expected', 'issuer');
    },
  );

  test(
    'a claim projection carries the redemption basis and refuses an undeclared one',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The gross a holder is paid is denominated in the asset redemption basis, not a ' +
          'hardcoded par. A projection that names an undeclared basis is refused at the ' +
          'issuer, and a claim projected with basis nav carries that basis for the payout leg.',
      },
    },
    async ({ operator, strict }) => {
      const issuer = proxyApi(operator, 'chain8-issuer');

      // An undeclared basis is a 400 at the claim boundary.
      strict.expectHttpFailure(/\/v1\/claims$/, 400);
      const refusedClaim = uniqueInRange(400000, 900000, 31);
      const refused = await issuer.post<unknown>('/v1/claims', {
        claim_id: refusedClaim,
        asset_id: 1,
        holder_id: uniqueInRange(1, 5000, 32),
        minor: 100,
        fee: 1,
        currency: 'CAD',
        payout_basis: 'spot',
        payout_ref: uniqueInRange(1, 500000, 33),
        due_day: isoDay(4),
      });
      expect(refused.status, 'an undeclared payout basis is refused').toBe(400);

      // A projected claim with the nav basis carries it on the read view.
      const claimId = uniqueInRange(400000, 900000, 34);
      const projected = await issuer.post<{ payout_basis?: string; phase?: string }>('/v1/claims', {
        claim_id: claimId,
        asset_id: 1,
        holder_id: uniqueInRange(1, 5000, 35),
        minor: 300,
        fee: 1,
        currency: 'CAD',
        payout_basis: 'nav',
        payout_ref: uniqueInRange(1, 500000, 36),
        due_day: isoDay(4),
      });
      expect(projected.ok, `projecting nav claim ${claimId}`).toBe(true);

      const claim = await issuer.get<{ payout_basis: string; phase: string }>(
        `/v1/claims/${claimId}`,
      );
      expect(claim.body.payout_basis, 'the claim carries its redemption basis').toBe('nav');
      expect(claim.body.phase, 'the claim is ready for dispatch').toBe('ready');
      logStep(`nav claim ${claimId} carries its payout basis`, 'issuer');
    },
  );

  test(
    'the operator cannot set a daily limit for a malformed day',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A daily limit is keyed by the asset and the calendar day. If the console accepted a ' +
          'malformed day, the limit would not bound any real day and the disclosure would be ' +
          'meaningless.',
      },
    },
    async ({ operator, strict }) => {
      const page = operator.page;

      strict.expectHttpFailure(/\/v1\/admin\/limits$/, 400);
      strict.expectConsoleFailure('limits');

      await gotoRoute(page, SET_LIMIT.route, 1_500);
      await expectPagePaints(page, SET_LIMIT);

      const text = await submitExpectingRefusal(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Day', value: 'not-a-day' },
          { label: 'Limit (minor units)', value: '1000000' },
          { label: 'Reason', value: 'malformed day' },
        ],
        'Set limit',
        /day|date|invalid|YYY/i,
      );
      expect(text, 'the refusal names the malformed day').toMatch(/day|date|YYY/i);
      logStep('malformed daily-limit day refused as expected', 'issuer');
    },
  );
  test(
    'a verified fiat funding record is listed and is the precondition for a mint',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A mint needs a verified fiat funding posting: the funding record binds the bank ' +
          'posting reference to the asset. If the operator cannot see the verified funding ' +
          'reference on the funding page, an issuer cannot evidence that the cash backing a ' +
          'mint actually arrived.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const issuer = proxyApi(operator, 'chain8-issuer');
      const reference = uniqueInRange(1, 500000, 41);

      // Arrange the funding record at the protocol boundary: the issuer verifies
      // a bank posting reference for the asset. This rides the app's own BFF
      // transport - not a direct backend call.
      const recorded = await issuer.post<{ funding_id?: string; status?: string }>(
        '/v1/funding',
        {
          funding_id: '00000000-0000-0000-0000-000000000000',
          asset_id: 1,
          reference,
          posting_id: null,
          status: 'verified',
        },
      );
      expect(recorded.ok, `verifying funding reference ${reference}`).toBe(true);
      expect(recorded.body.status, 'the recorded funding reference is verified').toBe(
        'verified',
      );

      // The funding page lists the verified reference.
      await gotoRoute(page, FUNDING.route, 1_500);
      await expectPagePaints(page, FUNDING);
      await expectInView(page, String(reference));

      const funding = await issuer.get<Array<{ reference: number; status: string }>>(
        '/v1/admin/funding',
      );
      expect(funding.ok, 'the funding list answers through the app BFF').toBe(true);
      expect(
        funding.body.some(
          (f) => Number(f.reference) === reference && f.status === 'verified',
        ),
        `the verified funding reference ${reference} is listed`,
      ).toBe(true);
      logStep(`verified funding reference ${reference} listed on the funding page`, 'issuer');
    },
  );
});
