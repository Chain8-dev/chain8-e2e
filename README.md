<!--
SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
SPDX-License-Identifier: Apache-2.0
-->

# Chain8:E2E - operator journeys over the BFF proxy

Playwright TypeScript suite that drives the Chain8 operator console through a
real browser. It uses only the browser and the Sentin8 BFF proxy: no direct SQL,
no direct backend calls and no certificate-verification bypass.

## 1. Summary

The suite proves the operator journey end to end at the tenant domain: a staff
operator signs in at the tenant Auth, the console bootstraps through its own BFF,
and the operator works the Chain8 surfaces - the asset registry and operation
intake on the node, mint and redemption intake and claim reconciliation on the
issuer, the reserve classes and the daily par verdict on the reserve, and the
jurisdiction registry, notices, complaints, policies, retention records and
filings on the regulatory service. A foreign-tenant origin and an unauthenticated
or CSRF-less request are refused.

## 2. Motivation

A service that answers its own health probe can still be unreachable by a real
operator, and a console page whose widget definition or data endpoint is wrong
renders an error string that no service test notices. The suite runs the same
path a human runs - tenant TLS, BFF session, the console shell, the SDUI pages -
so a deployment that only works in a unit test fails here.

## 3. Architecture & High-Level Design

```mermaid
graph TD
    SPEC["Playwright specs"] -->|"browser (tenant origin)"| CONSOLE["Chain8:Admin console<br/>SDUI rendering host"]
    SPEC -->|"app BFF proxy (session + CSRF)"| BFF["Sentin8:BFF<br/>/proxy/chain8-*"]
    CONSOLE -->|"BFF session"| BFF
    BFF --> NODE["Chain8:Node"]
    BFF --> ISS["Chain8:Issuer"]
    BFF --> RES["Chain8:Reserve"]
    BFF --> REG["Chain8:Regulatory"]
    SETUP["tests/global-setup.ts"] -->|"sentin8-cli"| SYS["Sentin8:Sys<br/>org / env / services / app instance"]
```

Global setup runs once per run: it provisions a fresh tenant org and prod env
through the platform CLI, enables `chain8:node`, `chain8:issuer`,
`chain8:reserve` and `chain8:regulatory` on that env, installs the `chain8-admin`
console instance, creates the staff operator account in the tenant Auth env and
joins it to the two groups the console session needs (`sentin8:env:admins` and
the app instance group `sentin8:app:{instance_id}`). It writes the run meta to
`.tmp/test-meta.json` and warms the tenant's on-demand TLS leaves.

## 4. Key Traits and Data Structures

- `fixtures/env.ts` derives every origin from `SENTIN8_DOMAIN` and the run's
  org/env coordinates through the shared e2e engine; nothing is hardcoded to a
  developer machine.
- `fixtures/session.ts` signs the operator in through the console's own SSO
  redirect and Auth's test bridge (`window.sentin8TestSignIn`), then opens a
  BFF proxy client carrying the session cookies and the CSRF header.
- `fixtures/console.ts` drives the console: hash routes (`#/{service}/{page}`),
  the SDUI page title and card paint check, labelled form filling, refusal
  detection, and row actions scoped to one row card.
- `fixtures/pages.ts` is the manifest of every page the four services publish,
  so a page added to a service that never reaches the page walk is an obvious
  omission.
- `fixtures/strict.ts` records every console error and HTTP failure and fails the
  test if any occurred; a negative journey declares its expected refusal through
  `strict.expectHttpFailure(...)`, so the expectation is visible in the spec.
- `fixtures/state.ts` is the typed run meta global setup writes and every spec
  reads.

## 5. Rationale, Trade-offs, and Alternatives

- **Browser and BFF only.** A direct backend call would bypass the session and
  the tenant resolution the operator depends on. The cost is a real running
  stack; the benefit is that the journey proves the path the operator uses.
- **Proxied API for arrangement and assertion.** The suite's arrangement of the
  protocol fixtures the console pages do not own (an accepted close, a projected
  claim) and its assertions of what an operator action produced ride the app's
  own BFF transport - the same `/proxy/chain8-*` path, cookie and CSRF header
  the console uses - never a direct service host.
- **Strict console and HTTP assertions.** An ignored 500 hides a broken page.
- **Rejected:** seeding rows with direct SQL, bypassing TLS verification, a
  localhost base URL, or a certificate-verification bypass.

## 6. Internal Implementation & Invariants

Every spec navigates to the tenant-derived origin and signs the operator in
through the console. The preflight guards (`assertNoBackdoor`,
`assertSubtitles`) run before any test, so a spec that reached a database or a
raw infra port, or one that explains no business consequence, fails the run
before a browser launches. The fleet lock is held for the run and released at
teardown.

Run through the Makefile: `make install`, `make lint`, `make test` (or a single
surface via `make node`, `make issuer`, `make reserve`, `make regulatory`,
`make pages`, `make contract`, `make refusals`, `make tenancy`). The suite requires a running
Chain8 fleet and the platform CLI; the tenant is provisioned by global setup.

| Suite | File | Coverage |
|---|---|---|
| Operator | `tests/chain8_operator.spec.ts` | console bootstrap through the tenant BFF, the session scope check, the node asset surface, sign-out, the tenant isolation canary |
| SDUI pages | `tests/sdui_pages.spec.ts` | every published page of all four services paints its title and card without an error state; the console settings page reports the tenant and signing boundary |
| SDUI contract | `tests/sdui_contract.spec.ts` | every manifest page resolves to a service-published definition with the manifest title; an unknown page route is refused 404; every page-level action target resolves within its own service |
| Node | `tests/node.spec.ts` | asset-profile seed, second-asset registration, status transitions, operation intake, overview counters, duplicate-asset refusal, retired-asset refusal |
| Issuer | `tests/issuer.spec.ts` | mint and redemption intake, daily limit, funding verification, claim dispatch/reconcile/unpaid, over-gross fee refusal, malformed-day refusal |
| Reserve | `tests/reserve.spec.ts` | reserve-class seed, pinned close and covered valuation, breached valuation, duplicate-version refusal, custodian attestation |
| Regulatory | `tests/regulatory.spec.ts` | jurisdiction registry seed, incident/change/complaint, policy publication, retention hold and release, filing generate and submit, settings posture |
| Refusals | `tests/refusals.spec.ts` | unauthenticated proxy read, CSRF-less mutation, unknown SDUI page paints an error |
| Tenancy | `tests/tenancy.spec.ts` | cross-instance session refusal, a second stablecoin usable through the generic asset path |

## 7. Unresolved Questions / Future Designs

- Account admission, freeze and transfer have no service HTTP endpoint; they are
  protocol operations executed through the signed block path, so the console has
  no page for them and the suite has no operator journey for them.
- A live run needs the tenant's on-demand TLS leaves to be issued. On a host
  whose certificate issuance budget for the window is exhausted the console
  origin does not get a leaf until the window resets; the suite reports the
  concrete fetch failure rather than masking it.
- Which operator app slug is the default in each environment is runtime data; the
  suite reads it from `CHAIN8_E2E_ADMIN_APP` (default `chain8-admin`).
