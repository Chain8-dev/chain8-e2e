// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/pages.ts - every operator page the Chain8 services publish.
//
// The console is a rendering host: each service defines its admin pages in
// `src/admin_ui.rs` and publishes them at `GET /v1/admin/ui/{page}`; the console
// paints `#/{service}/{page}`. This manifest mirrors the services' page
// dispatch so a page added to a service that never reaches this list is an
// obvious omission at review time, and so a failure names the exact page.
//
// It is deliberately data, not prose. The page-walk spec visits every entry and
// asserts the page reaches a real definition - coverage of the SURFACE; the
// scenario specs cover depth.

import type { ConsoleRoute } from './console.js';

/** The Chain8 services the console renders. */
export const SERVICES = [
  'chain8-node',
  'chain8-issuer',
  'chain8-reserve',
  'chain8-regulatory',
] as const;

/** One service's pages, in the order the service dispatches them. */
export interface ServicePages {
  /** The service leaf (also the hash-route segment and the BFF proxy leaf). */
  service: (typeof SERVICES)[number];
  /** The label the console sidebar renders for this service section. */
  label: string;
  /** Every page the service publishes. */
  pages: ConsoleRoute[];
}

/** Every published page, per service. */
export const PAGE_MANIFEST: ServicePages[] = [
  {
    service: 'chain8-node',
    label: 'Node',
    pages: [
      { route: '/chain8-node/overview', title: 'Node Overview', card: 'Settlement chain' },
      { route: '/chain8-node/assets', title: 'Assets', card: 'Registered assets' },
      { route: '/chain8-node/assets/new', title: 'Register Asset', card: 'Asset registry row' },
      { route: '/chain8-node/accounts', title: 'Accounts', card: 'Admitted accounts' },
      { route: '/chain8-node/blocks', title: 'Blocks', card: 'Certified history' },
      { route: '/chain8-node/operations', title: 'Operations', card: 'Operation intake' },
      {
        route: '/chain8-node/operations/new',
        title: 'Submit Operation',
        card: 'Operation intake',
      },
      { route: '/chain8-node/validators', title: 'Validators', card: 'Validator sets' },
      { route: '/chain8-node/votes', title: 'Votes', card: 'Vote journal' },
      { route: '/chain8-node/day-closes', title: 'Day Closes', card: 'Pinned exposure' },
    ],
  },
  {
    service: 'chain8-issuer',
    label: 'Issuer',
    pages: [
      { route: '/chain8-issuer/overview', title: 'Issuer Overview', card: 'Issuance and redemption' },
      { route: '/chain8-issuer/requests', title: 'Requests', card: 'Intake requests' },
      { route: '/chain8-issuer/mints/new', title: 'Mint Request', card: 'Authority-signed mint' },
      {
        route: '/chain8-issuer/redemptions/new',
        title: 'Redemption Request',
        card: 'Holder-signed redemption',
      },
      { route: '/chain8-issuer/claims', title: 'Claims', card: 'Redemption claims' },
      { route: '/chain8-issuer/funding', title: 'Funding', card: 'Fiat funding references' },
      { route: '/chain8-issuer/limits', title: 'Daily Limits', card: 'Per-asset daily limits' },
      { route: '/chain8-issuer/limits/new', title: 'Set Daily Limit', card: 'Daily limit' },
      { route: '/chain8-issuer/settings', title: 'Issuer Settings', card: 'Configuration' },
    ],
  },
  {
    service: 'chain8-reserve',
    label: 'Reserve',
    pages: [
      { route: '/chain8-reserve/overview', title: 'Reserve Overview', card: 'Reserve backing' },
      { route: '/chain8-reserve/closes', title: 'Pinned Closes', card: 'Immutable closes' },
      { route: '/chain8-reserve/valuations', title: 'Valuations', card: 'Par verdicts' },
      { route: '/chain8-reserve/attestations', title: 'Attestations', card: 'Custodian attestations' },
      {
        route: '/chain8-reserve/valuations/new',
        title: 'Record Valuation',
        card: 'Valuation entry',
      },
      {
        route: '/chain8-reserve/attestations/new',
        title: 'Record Attestation',
        card: 'Attestation entry',
      },
      { route: '/chain8-reserve/classes', title: 'Reserve Classes', card: 'Eligible reserve classes' },
      { route: '/chain8-reserve/settings', title: 'Reserve Settings', card: 'Configuration' },
    ],
  },
  {
    service: 'chain8-regulatory',
    label: 'Regulatory',
    pages: [
      { route: '/chain8-regulatory/overview', title: 'Regulatory Overview', card: 'Regulatory surfaces' },
      { route: '/chain8-regulatory/filings', title: 'Filings', card: 'Periodic filings' },
      { route: '/chain8-regulatory/filings/new', title: 'Generate Filing', card: 'Periodic filing generation' },
      { route: '/chain8-regulatory/incidents', title: 'Incidents', card: 'Incident notices' },
      { route: '/chain8-regulatory/incidents/new', title: 'Record Incident', card: 'Incident notice' },
      { route: '/chain8-regulatory/changes', title: 'Significant Changes', card: 'Significant-change notices' },
      {
        route: '/chain8-regulatory/changes/new',
        title: 'Record Significant Change',
        card: 'Significant-change notice',
      },
      { route: '/chain8-regulatory/complaints', title: 'Complaints', card: 'Holder complaints' },
      { route: '/chain8-regulatory/complaints/new', title: 'Record Complaint', card: 'Complaint intake' },
      { route: '/chain8-regulatory/policies', title: 'Policies', card: 'Published policies' },
      { route: '/chain8-regulatory/policies/new', title: 'Publish Policy', card: 'Policy publication' },
      { route: '/chain8-regulatory/records', title: 'Retention Records', card: 'Retention ledger' },
      {
        route: '/chain8-regulatory/records/new',
        title: 'Record Retention Entry',
        card: 'Retention entry',
      },
      { route: '/chain8-regulatory/registry', title: 'Jurisdiction Registry', card: 'Jurisdiction profile' },
      { route: '/chain8-regulatory/settings', title: 'Regulatory Settings', card: 'Configuration' },
    ],
  },
];

/** Every page the console must render, flattened. */
export function allPages(): ConsoleRoute[] {
  return PAGE_MANIFEST.flatMap((s) => s.pages);
}
