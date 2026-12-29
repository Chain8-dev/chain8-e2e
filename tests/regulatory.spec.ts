// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// regulatory.spec.ts - the regulatory operator journeys: the jurisdiction
// registry, the incident / change / complaint / policy / retention records, the
// filing run and its submit action, and the legal hold.
//
// Every action is the operator's own path through the console and the app BFF.
// The proxied client is the app's transport, used to assert what the action
// produced and to inspect the rows a journey created.

import { test, expect, proxyApi } from '../fixtures/strict.js';
import {
  gotoRoute,
  expectPagePaints,
  submitForm,
  rowAction,
  expectInView,
  visibleText,
} from '../fixtures/console.js';
import { logStep } from '../fixtures/log.js';
import { click } from '@sentin8/e2e-engine/flutter';
import { PAGE_MANIFEST } from '../fixtures/pages.js';
import { uniqueInRange, isoDay, runIdSuffix } from '../fixtures/testdata.js';

const FILINGS = PAGE_MANIFEST[3].pages[1];
const FILING_NEW = PAGE_MANIFEST[3].pages[2];
const INCIDENTS = PAGE_MANIFEST[3].pages[3];
const INCIDENT_NEW = PAGE_MANIFEST[3].pages[4];
const CHANGES = PAGE_MANIFEST[3].pages[5];
const CHANGE_NEW = PAGE_MANIFEST[3].pages[6];
const COMPLAINTS = PAGE_MANIFEST[3].pages[7];
const COMPLAINT_NEW = PAGE_MANIFEST[3].pages[8];
const POLICIES = PAGE_MANIFEST[3].pages[9];
const POLICY_NEW = PAGE_MANIFEST[3].pages[10];
const RECORDS = PAGE_MANIFEST[3].pages[11];
const RECORD_NEW = PAGE_MANIFEST[3].pages[12];
const REGISTRY = PAGE_MANIFEST[3].pages[13];

test.describe('Chain8:Regulatory operator journeys', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'the operator seeds the jurisdiction registry and it appears on the page',
    {
      annotation: {
        type: 'subtitle',
        description:
          'Every regulatory deadline window and caption is read from the jurisdiction registry, ' +
          'never from code defaults. If the profile cannot be seeded, a missing rule profile ' +
          'fails closed and no notice or complaint clock can be computed.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;

      await gotoRoute(page, REGISTRY.route, 1_500);
      await expectPagePaints(page, REGISTRY);

      await submitForm(page, [], 'Seed regulatory profile', REGISTRY.title);
      await expectPagePaints(page, REGISTRY);

      const regulatory = proxyApi(operator, 'chain8-regulatory');
      const jurisdictions = await regulatory.get<Array<{ jurisdiction_id: number; name: string }>>(
        '/v1/admin/registry/jurisdictions',
      );
      expect(jurisdictions.ok, 'the jurisdiction list answers through the app BFF').toBe(true);
      expect(jurisdictions.body.length > 0, 'the seeded jurisdiction profile landed').toBe(true);

      const profiles = await regulatory.get<Array<{ jurisdiction_id: number; retention_months: number }>>(
        '/v1/admin/registry/rule-profiles',
      );
      expect(profiles.body.length > 0, 'the seeded rule profile landed').toBe(true);
      expect(
        profiles.body.some((p) => Number(p.retention_months) > 0),
        'the rule profile carries a retention horizon',
      ).toBe(true);
      logStep(
        `seeded regulatory profile (${jurisdictions.body.length} jurisdiction(s), ${profiles.body.length} rule profile(s))`,
        'regulatory',
      );
    },
  );

  test(
    'the operator records an incident, a significant change and a complaint',
    {
      annotation: {
        type: 'subtitle',
        description:
          'An incident, a significant change and a holder complaint each start a notification ' +
          'or resolution clock. If the operator cannot record one through the console, the ' +
          'clock never starts and the compliance record has a gap the regulator can find.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const regulatory = proxyApi(operator, 'chain8-regulatory');
      const suffix = runIdSuffix();

      // ── Incident ──────────────────────────────────────────────────────
      const incidentText = `e2e incident ${suffix}`;
      await gotoRoute(page, INCIDENT_NEW.route, 1_500);
      await expectPagePaints(page, INCIDENT_NEW);
      await submitForm(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Occurred at', value: '2026-12-20T10:00:00Z' },
          { label: 'Description', value: incidentText },
          { label: 'Business impact', value: 'settlement delayed for one hour' },
        ],
        'Record incident',
        INCIDENTS.title,
      );
      await expectPagePaints(page, INCIDENTS);
      const incidents = await regulatory.get<Array<{ description: string; state: string }>>(
        '/v1/admin/incidents',
      );
      expect(
        incidents.body.some((i) => i.description === incidentText),
        'the recorded incident is listed',
      ).toBe(true);

      // ── Significant change ────────────────────────────────────────────
      const changeText = `e2e change ${suffix}`;
      await gotoRoute(page, CHANGE_NEW.route, 1_500);
      await expectPagePaints(page, CHANGE_NEW);
      await submitForm(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Jurisdiction id', value: '1' },
          { label: 'Category', value: 'fee-change' },
          { label: 'Effective day', value: isoDay(30) },
          { label: 'Description', value: changeText },
        ],
        'Record change',
        CHANGES.title,
      );
      await expectPagePaints(page, CHANGES);
      const changes = await regulatory.get<Array<{ description: string; due_day: string }>>(
        '/v1/admin/changes',
      );
      expect(
        changes.body.some((c) => c.description === changeText),
        'the recorded significant change is listed',
      ).toBe(true);

      // ── Complaint ─────────────────────────────────────────────────────
      const complaintText = `e2e complaint ${suffix}`;
      await gotoRoute(page, COMPLAINT_NEW.route, 1_500);
      await expectPagePaints(page, COMPLAINT_NEW);
      await submitForm(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Jurisdiction id', value: '1' },
          { label: 'Holder id', value: String(uniqueInRange(1, 5000, 30)) },
          { label: 'Received on', value: isoDay(0) },
          { label: 'Complaint text', value: complaintText },
        ],
        'Record complaint',
        COMPLAINTS.title,
      );
      await expectPagePaints(page, COMPLAINTS);
      const complaints = await regulatory.get<Array<{ complaint_id: string; received_on: string }>>(
        '/v1/admin/complaints',
      );
      expect(complaints.body.length > 0, 'the recorded complaint is listed').toBe(true);
      logStep('incident, change and complaint recorded through the console', 'regulatory');
    },
  );

  test(
    'the operator publishes a policy and the policy page shows it with its senior officer',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A policy names the responsible senior officer and a version. If the console cannot ' +
          'publish one, the issuer has no written governance or recovery policy and cannot ' +
          'evidence accountability for the stablecoin.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const regulatory = proxyApi(operator, 'chain8-regulatory');
      const suffix = runIdSuffix();
      const officer = `Senior Officer ${suffix}`;

      await gotoRoute(page, POLICY_NEW.route, 1_500);
      await expectPagePaints(page, POLICY_NEW);

      // The Policy kind select publishes its option list; pick the governance
      // option. The console is a Flutter canvas, so the engine's semantics
      // click helper (which finds the label point and clicks it) is used for
      // both the select and its menu item - an ARIA role click on the opened
      // menu's overlay does not land on the item and leaves the menu covering
      // the form.
      await click(page, 'Policy kind', false, 15_000);
      await page.waitForTimeout(400);
      await click(page, 'Governance', false, 15_000);
      await page.waitForTimeout(400);

      await submitForm(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Version', value: '1' },
          { label: 'Responsible senior officer', value: officer },
          { label: 'Approved summary', value: 'english and french approved summary' },
        ],
        'Publish policy',
        POLICIES.title,
      );
      await expectPagePaints(page, POLICIES);

      const policies = await regulatory.get<Array<{ senior_officer: string; kind: string }>>(
        '/v1/admin/policies',
      );
      expect(policies.ok, 'the policies list answers through the app BFF').toBe(true);
      expect(
        policies.body.some((p) => p.senior_officer === officer),
        'the published policy is listed with its senior officer',
      ).toBe(true);
      logStep(`published policy version 1 (officer ${officer})`, 'regulatory');
    },
  );

  test(
    'the operator records a retention entry and applies and releases a legal hold',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A compliance record is retained for the jurisdiction retention horizon after it ' +
          'stops demonstrating current compliance, and a legal hold prevents its disposal. If ' +
          'the hold cannot be applied and released, a record could be destroyed in error ' +
          'during an investigation.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const regulatory = proxyApi(operator, 'chain8-regulatory');
      const suffix = runIdSuffix();
      const recordClass = `e2e-retention-${suffix}`;

      await gotoRoute(page, RECORD_NEW.route, 1_500);
      await expectPagePaints(page, RECORD_NEW);
      await submitForm(
        page,
        [
          { label: 'Asset id', value: '1' },
          { label: 'Jurisdiction id', value: '1' },
          { label: 'Record class', value: recordClass },
          { label: 'Ceased on', value: isoDay(0) },
        ],
        'Record retention entry',
        RECORDS.title,
      );
      await expectPagePaints(page, RECORDS);
      await expectInView(page, recordClass);

      // Apply the legal hold from the row action.
      await rowAction(page, 'Hold', recordClass);
      await page.waitForTimeout(1_200);
      const held = await regulatory.get<Array<{ record_class: string; held: boolean }>>(
        '/v1/admin/records',
      );
      expect(
        held.body.find((r) => r.record_class === recordClass)?.held,
        'the legal hold is applied to the retention record',
      ).toBe(true);

      // Release it again.
      await gotoRoute(page, RECORDS.route, 1_200);
      await rowAction(page, 'Release', recordClass);
      await page.waitForTimeout(1_200);
      const released = await regulatory.get<Array<{ record_class: string; held: boolean }>>(
        '/v1/admin/records',
      );
      expect(
        released.body.find((r) => r.record_class === recordClass)?.held,
        'the legal hold is released again',
      ).toBe(false);
      logStep(`retention record ${recordClass} held and released`, 'regulatory');
    },
  );

  test(
    'the operator generates a periodic filing run and submits it',
    {
      annotation: {
        type: 'subtitle',
        description:
          'A periodic filing is generated from pinned evidence for an asset, jurisdiction and ' +
          'period, then submitted once with an artifact reference. If the operator cannot ' +
          'generate and submit it, the regulatory reporting obligation is unmet even when the ' +
          'underlying evidence exists.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const regulatory = proxyApi(operator, 'chain8-regulatory');
      const suffix = runIdSuffix();
      const periodStart = '2026-11-01';
      const periodEnd = '2026-11-30';
      const accountantRef = String(uniqueInRange(1, 9000, 40));

      await gotoRoute(page, FILING_NEW.route, 1_500);
      await expectPagePaints(page, FILING_NEW);
      await submitForm(
        page,
        [
          { label: 'Period label', value: '2026-11' },
          { label: 'Asset id', value: '1' },
          { label: 'Jurisdiction id', value: '1' },
          { label: 'Period start', value: periodStart },
          { label: 'Period end', value: periodEnd },
          { label: 'Certified accountant reference', value: accountantRef },
          { label: 'Issued units', value: '0' },
          { label: 'Redeemed units', value: '0' },
          { label: 'Breached days', value: '0' },
        ],
        'Generate filing',
        FILINGS.title,
      );
      await expectPagePaints(page, FILINGS);

      const generated = await regulatory.get<
        Array<{ run_id?: string; state: string; period_start: string; period_end: string }>
      >('/v1/admin/filings');
      expect(generated.ok, 'the filings list answers through the app BFF').toBe(true);
      const run = generated.body.find(
        (f) => f.period_start === periodStart && f.period_end === periodEnd,
      );
      expect(run, `the generated filing run for ${periodStart}..${periodEnd} is listed`).toBeTruthy();
      expect(run?.state, 'a freshly generated filing run is generated').toBe('generated');

      // Submit it through the row action. The run id is what the row action
      // targets; the row carries the period text.
      await rowAction(page, 'Submit', periodStart);
      await page.waitForTimeout(1_500);

      const after = await regulatory.get<
        Array<{ state: string; period_start: string; period_end: string }>
      >('/v1/admin/filings');
      const submitted = after.body.find(
        (f) => f.period_start === periodStart && f.period_end === periodEnd,
      );
      expect(submitted?.state, `the filing run for ${periodStart} is submitted`).toBe('submitted');
      logStep(`filing ${periodStart}..${periodEnd} generated and submitted`, 'regulatory');
    },
  );

  test(
    'the regulatory settings page reports the service posture',
    {
      annotation: {
        type: 'subtitle',
        description:
          'The regulatory settings page is the operator read of the service posture. If it ' +
          'cannot render, the operator cannot confirm what the regulatory service is bound to ' +
          'before filing an obligation.',
      },
    },
    async ({ operator }) => {
      const page = operator.page;
      const regulatory = proxyApi(operator, 'chain8-regulatory');
      const settings = await regulatory.get<Array<{ key?: string; name?: string; value?: unknown }>>(
        '/v1/admin/settings',
      );
      expect(settings.ok, 'the settings list answers through the app BFF').toBe(true);

      await gotoRoute(page, PAGE_MANIFEST[3].pages[14].route, 1_500);
      await expectPagePaints(page, PAGE_MANIFEST[3].pages[14]);
      const text = await visibleText(page);
      expect(text.toLowerCase().includes('configuration'), 'the settings page paints its card').toBe(
        true,
      );
      logStep('regulatory settings page rendered', 'regulatory');
    },
  );
});
