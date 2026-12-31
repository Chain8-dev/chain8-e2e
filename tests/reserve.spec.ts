// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// reserve.spec.ts - the reserve operator journeys: the reserve-class profile,
// the pinned close, the per-asset valuation verdict and the custodian
// attestation.
//
// Every action is the operator's own path through the console and the app BFF.
// The proxied client is the app's transport, used to assert what the action
// produced and to arrange the protocol fixtures the reserve pages do not own
// (a pinned close is pinned from the finalized node day-close).

import { test, expect, proxyApi } from '../fixtures/strict.js';
import {
  gotoRoute,
  expectPagePaints,
  submitForm,
  submitExpectingRefusal,
  expectInView,
} from '../fixtures/console.js';
import { logStep } from '../fixtures/log.js';
import { PAGE_MANIFEST } from '../fixtures/pages.js';
import { uniqueInRange, dayOrdinal, hex32, runIdSuffix } from '../fixtures/testdata.js';

const CLOSES = PAGE_MANIFEST[2].pages[1];
const VALUATIONS = PAGE_MANIFEST[2].pages[2];
const ATTESTATIONS = PAGE_MANIFEST[2].pages[3];
const VALUATION_NEW = PAGE_MANIFEST[2].pages[4];
const ATTESTATION_NEW = PAGE_MANIFEST[2].pages[5];
const CLASSES = PAGE_MANIFEST[2].pages[6];

test.describe('Chain8:Reserve operator journeys', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'the operator seeds the reserve-class profile and the classes appear on the page',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Reserve classes are runtime data: a position must name one of the asset registered ' +
          'classes. If the profile cannot be seeded through the console, no valuation can ' +
          'classify coverage and the par test cannot run.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;

      await gotoRoute(page, CLASSES.route, 1_500);
      await expectPagePaints(page, CLASSES);

      await submitForm(page, [], 'Seed reserve classes', CLASSES.title);
      await expectPagePaints(page, CLASSES);

      const reserve = proxyApi(operator, 'chain8-reserve');
      const classes = await reserve.get<Array<{ class_id: number; code: string; eligible: boolean }>>(
        '/v1/admin/classes',
      );
      expect(classes.ok, 'the reserve classes list answers through the app BFF').toBe(true);
      expect(classes.body.length > 0, 'the seeded class profile landed').toBe(true);
      expect(
        classes.body.some((c) => c.eligible),
        'at least one reserve class counts toward par coverage',
      ).toBe(true);
      logStep(`seeded reserve classes (${classes.body.length} rows)`, 'reserve');
    },
  );

  test(
    'the operator pins a close from the finalized day close and records the par verdict',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The daily par test reads supply at the day-close block height and the reserve value ' +
          'at the same instant, per asset. If a close cannot be pinned or a valuation cannot be ' +
          'recorded through the console, an operator cannot evidence that the reserve backs the ' +
          'outstanding supply.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const reserve = proxyApi(operator, 'chain8-reserve');
      const day = dayOrdinal(0);
      const suffix = runIdSuffix();
      const supply = 1_000 + (suffix % 500);
      const eligibleValue = supply + 250; // covered with headroom

      // Arrange the pinned close: a finalized node day close is pinned for the
      // asset-day. This is the app's proxy transport, not a direct backend call.
      const pinned = await reserve.post<unknown>('/v1/closes', {
        asset_id: 1,
        day,
        cutoff: day * 86_400,
        currency: 'CAD',
        account_id: uniqueInRange(1, 5000, 20),
        height: 10 + (suffix % 50),
        state_root: hex32(day),
        supply,
        par: 1,
        reserved: 0,
      });
      expect(pinned.ok, `pinning the close for day ${day}`).toBe(true);

      // The close appears on the pinned-closes page.
      await gotoRoute(page, CLOSES.route, 1_500);
      await expectPagePaints(page, CLOSES);
      await expectInView(page, 'CAD');

      // Record the valuation through the console form. The positions textarea is
      // one position per line: position id, reserve class id, value.
      await gotoRoute(page, VALUATION_NEW.route, 1_500);
      await expectPagePaints(page, VALUATION_NEW);
      await submitForm(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Day ordinal', value: String(day) },
          { label: 'Version', value: '1' },
          { label: 'Evidence identity', value: String(uniqueInRange(1, 9000, 21)) },
          { label: 'Positions', value: `${uniqueInRange(1, 9000, 22)},1,${eligibleValue}` },
        ],
        'Record valuation',
        VALUATIONS.title,
      );
      await expectPagePaints(page, VALUATIONS);

      const valuations = await reserve.get<
        Array<{ day: string | number; version: number; verdict: string; eligible_value: number }>
      >('/v1/admin/valuations');
      const valuation = valuations.body.find(
        (v) => Number(v.day) === day && Number(v.version) === 1,
      );
      expect(valuation, `the valuation for day ${day} version 1 is recorded`).toBeTruthy();
      expect(valuation?.verdict, 'a reserve above par yields a covered verdict').toBe('covered');
      logStep(`valuation day ${day} v1 -> ${valuation?.verdict} (eligible ${valuation?.eligible_value})`, 'reserve');
    },
  );

  test(
    'a valuation whose eligible positions fall below par is recorded as breached',
    {
      annotation: {
        type: 'subtitle',
        description:
          'No asset surplus offsets another shortfall: a valuation below par must record a ' +
          'breach and a shortfall rather than a coverage. If the console could not record a ' +
          'breached valuation, the reserve test would only ever show the happy path.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const reserve = proxyApi(operator, 'chain8-reserve');
      const day = dayOrdinal(1);
      const suffix = runIdSuffix();
      const supply = 2_000 + (suffix % 300);
      const shortfallValue = 500; // below the par value of the supply

      const pinned = await reserve.post<unknown>('/v1/closes', {
        asset_id: 1,
        day,
        cutoff: day * 86_400,
        currency: 'CAD',
        account_id: uniqueInRange(1, 5000, 23),
        height: 60 + (suffix % 50),
        state_root: hex32(day + 7),
        supply,
        par: 1,
        reserved: 0,
      });
      expect(pinned.ok, `pinning the close for day ${day}`).toBe(true);

      await gotoRoute(page, VALUATION_NEW.route, 1_500);
      await expectPagePaints(page, VALUATION_NEW);
      await submitForm(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Day ordinal', value: String(day) },
          { label: 'Version', value: '1' },
          { label: 'Evidence identity', value: String(uniqueInRange(1, 9000, 24)) },
          { label: 'Positions', value: `${uniqueInRange(1, 9000, 25)},1,${shortfallValue}` },
        ],
        'Record valuation',
        VALUATIONS.title,
      );
      await expectPagePaints(page, VALUATIONS);

      const valuations = await reserve.get<
        Array<{ day: string | number; version: number; verdict: string; shortfall: number | null }>
      >('/v1/admin/valuations');
      const valuation = valuations.body.find(
        (v) => Number(v.day) === day && Number(v.version) === 1,
      );
      expect(valuation?.verdict, 'a reserve below par is recorded as breached').toBe('breached');
      expect(
        Number(valuation?.shortfall),
        'the breach records the shortfall amount',
      ).toBe(supply - shortfallValue);
      logStep(`valuation day ${day} -> breached (shortfall ${valuation?.shortfall})`, 'reserve');
    },
  );

  test(
    'a duplicate valuation version for one asset-day is refused',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A valuation version is unique per asset-day. If the console allowed a duplicate ' +
          'version, two contradictory par verdicts would exist for the same instant and the ' +
          'daily reserve test would be ambiguous.',
      },
    },
    async ({ operator, strict }) => {
      const page = operator.page;
      const reserve = proxyApi(operator, 'chain8-reserve');
      const day = dayOrdinal(2);
      const suffix = runIdSuffix();
      const supply = 400 + (suffix % 50);

      const pinned = await reserve.post<unknown>('/v1/closes', {
        asset_id: 1,
        day,
        cutoff: day * 86_400,
        currency: 'CAD',
        account_id: uniqueInRange(1, 5000, 26),
        height: 120 + (suffix % 50),
        state_root: hex32(day + 14),
        supply,
        par: 1,
        reserved: 0,
      });
      expect(pinned.ok, `pinning the close for day ${day}`).toBe(true);

      // First version succeeds through the form.
      await gotoRoute(page, VALUATION_NEW.route, 1_500);
      await expectPagePaints(page, VALUATION_NEW);
      await submitForm(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Day ordinal', value: String(day) },
          { label: 'Version', value: '1' },
          { label: 'Evidence identity', value: String(uniqueInRange(1, 9000, 27)) },
          { label: 'Positions', value: `${uniqueInRange(1, 9000, 28)},1,${supply + 10}` },
        ],
        'Record valuation',
        VALUATIONS.title,
      );

      // A second submission of the same version is refused by the service.
      strict.expectHttpFailure(/\/v1\/admin\/valuations$/, 409);
      strict.expectConsoleFailure('valuations');

      await gotoRoute(page, VALUATION_NEW.route, 1_500);
      await expectPagePaints(page, VALUATION_NEW);
      const text = await submitExpectingRefusal(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Day ordinal', value: String(day) },
          { label: 'Version', value: '1' },
          { label: 'Evidence identity', value: String(uniqueInRange(1, 9000, 29)) },
          { label: 'Positions', value: `${uniqueInRange(1, 9000, 30)},1,${supply + 10}` },
        ],
        'Record valuation',
        /already recorded|conflict/i,
      );
      expect(text, 'the refusal names the duplicate valuation version').toMatch(
        /already recorded|conflict/i,
      );
      logStep(`duplicate valuation version for day ${day} refused as expected`, 'reserve');
    },
  );

  test(
    'the operator records a custodian attestation and the credential is never shown',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A custodian attestation records an evidence reference and a credential REFERENCE, ' +
          'never the credential value. If the attestation cannot be recorded, the reserve test ' +
          'has no custodian evidence; if the credential leaked onto the page, key material ' +
          'would be exposed.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const reserve = proxyApi(operator, 'chain8-reserve');
      const day = dayOrdinal(3);
      const credentialRef = `secret:chain8/custodian/${runIdSuffix()}`;

      await gotoRoute(page, ATTESTATION_NEW.route, 1_500);
      await expectPagePaints(page, ATTESTATION_NEW);
      await submitForm(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Day ordinal', value: String(day) },
          { label: 'Evidence identity', value: String(uniqueInRange(1, 9000, 31)) },
          { label: 'Evidence digest', value: hex32(day + 3) },
          { label: 'Credential reference', value: credentialRef },
        ],
        'Record attestation',
        ATTESTATIONS.title,
      );
      await expectPagePaints(page, ATTESTATIONS);

      const attestations = await reserve.get<
        Array<{ day: string | number; credential_ref: string; digest: string }>
      >('/v1/admin/attestations');
      expect(attestations.ok, 'the attestations list answers through the app BFF').toBe(true);
      const row = attestations.body.find((a) => Number(a.day) === day);
      expect(row, `the attestation for day ${day} is recorded`).toBeTruthy();
      expect(row?.credential_ref, 'the attestation stores the credential REFERENCE').toBe(
        credentialRef,
      );

      // The rendered page shows the reference (or its column) and never a key
      // block: a PEM header on the page would mean key material leaked.
      const visible = await page.evaluate((): string => {
        const nodes = Array.from(document.querySelectorAll('flt-semantics'));
        return `${document.body.innerText}\n${nodes
          .map((n) => `${n.textContent ?? ''} ${n.getAttribute('aria-label') ?? ''}`)
          .join('\n')}`;
      });
      expect(visible.includes('BEGIN PRIVATE KEY'), 'no private key is shown on the page').toBe(
        false,
      );
      logStep(`attestation day ${day} recorded with credential reference`, 'reserve');
    },
  );

  test(
    'a pinned close carries the backing basis and the verdict reads the declared per-unit value',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The required reserve is supply times the per-unit value on the asset backing basis, ' +
          'not a hardcoded par. A close pinned with basis nav and a per-unit value of 3 must ' +
          'breach at supply*3 minus a small reserve and cover at supply*3. If the basis is ' +
          'dropped, every asset type is valued as a stablecoin and the backing test lies.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const reserve = proxyApi(operator, 'chain8-reserve');
      const day = dayOrdinal(4);
      const suffix = runIdSuffix();
      const supply = 400 + (suffix % 100);
      const nav = 3;
      const required = supply * nav;

      await gotoRoute(page, CLASSES.route, 1_500);
      await expectPagePaints(page, CLASSES);

      // Pin a close with the nav backing basis and the pinned per-unit NAV.
      const pinned = await reserve.post<unknown>('/v1/closes', {
        asset_id: 1,
        day,
        cutoff: day * 86_400,
        currency: 'CAD',
        account_id: uniqueInRange(1, 5000, 26),
        height: 80 + (suffix % 50),
        state_root: hex32(day + 9),
        supply,
        par: nav,
        basis: 'nav',
        reserved: 0,
      });
      expect(pinned.ok, `pinning the nav close for day ${day}`).toBe(true);

      const closes = await reserve.get<
        Array<{ day: string | number; backing_basis: string; par: number }>
      >('/v1/admin/closes');
      const closeRow = closes.body.find((c) => Number(c.day) === day);
      expect(closeRow, `the close for day ${day} is listed`).toBeTruthy();
      expect(closeRow?.backing_basis, 'the pinned close carries the declared basis').toBe('nav');
      expect(Number(closeRow?.par), 'the pinned per-unit value is the NAV').toBe(nav);

      // A valuation of required - 1 breaches (reserve below supply * NAV).
      await gotoRoute(page, VALUATION_NEW.route, 1_500);
      await expectPagePaints(page, VALUATION_NEW);
      await submitForm(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Day ordinal', value: String(day) },
          { label: 'Version', value: '1' },
          { label: 'Evidence identity', value: String(uniqueInRange(1, 9000, 27)) },
          { label: 'Positions', value: `${uniqueInRange(1, 9000, 28)},1,${required - 1}` },
        ],
        'Record valuation',
        VALUATIONS.title,
      );
      await expectPagePaints(page, VALUATIONS);

      const valuations = await reserve.get<
        Array<{ day: string | number; version: number; verdict: string; shortfall: number | null }>
      >('/v1/admin/valuations');
      const breached = valuations.body.find(
        (v) => Number(v.day) === day && Number(v.version) === 1,
      );
      expect(breached?.verdict, 'a reserve below supply*NAV is breached').toBe('breached');
      expect(
        Number(breached?.shortfall),
        'the shortfall is the supply*NAV requirement minus the reserve',
      ).toBe(1);

      // A second evidence version at exactly required covers.
      await gotoRoute(page, VALUATION_NEW.route, 1_500);
      await expectPagePaints(page, VALUATION_NEW);
      await submitForm(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Day ordinal', value: String(day) },
          { label: 'Version', value: '2' },
          { label: 'Evidence identity', value: String(uniqueInRange(1, 9000, 29)) },
          { label: 'Positions', value: `${uniqueInRange(1, 9000, 30)},1,${required}` },
        ],
        'Record valuation',
        VALUATIONS.title,
      );
      await expectPagePaints(page, VALUATIONS);

      const after = await reserve.get<
        Array<{ day: string | number; version: number; verdict: string }>
      >('/v1/admin/valuations');
      const covered = after.body.find((v) => Number(v.day) === day && Number(v.version) === 2);
      expect(covered?.verdict, 'a reserve at supply*NAV covers').toBe('covered');
      logStep(`nav close day ${day}: required ${required}, breached then covered`, 'reserve');
    },
  );
});
