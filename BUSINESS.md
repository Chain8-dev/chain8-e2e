<!--
SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
SPDX-License-Identifier: Apache-2.0
-->

# Chain8:E2E - Business Requirements & Functionality

> Audience: product owners and business analysts. See
> [architecture](https://github.com/Chain8-dev/chain8-e2e/blob/main/README.md)
> and [detailed design](DESIGN.md).

## 1. Business Purpose

Chain8:E2E is the **operator-truth plane** of a Chain8 deployment: it proves
that the parties operating the settlement rail can actually do their jobs
through the product - at the tenant domain, in a real browser, over the BFF
proxy - rather than in a unit test.

It delivers:

- **Proof the console works for the operator, not just the service.** A page
  that renders an error string, or a BFF path that only works against a
  localhost fallback, fails here.
- **Coverage of the whole published surface.** Every page the four services
  publish is walked and every one must paint its title and card without an
  error state.
- **The operator journeys end to end** - the asset registry and operation
  intake (node), mint and redemption intake and claim reconciliation (issuer),
  the reserve classes and the daily par verdict (reserve), and the jurisdiction
  registry, notices, complaints, policies, retention records and filings
  (regulatory).
- **The boundaries that protect the data** - a foreign tenant origin, an
  unauthenticated read, a CSRF-less mutation and a cross-instance session are
  all refused.
- **Genericity** - a second stablecoin is a registry row usable through the same
  surfaces, with no code change.

## 2. Business Scope

| # | Capability | What the business gets |
|---|---|---|
| 1 | Console access | A staff operator signs in once at the tenant domain and works |
| 2 | Page coverage | Every service-published console page loads; a broken page is caught even when no scenario visits it |
| 3 | Node journeys | Seed the deployment asset profile, register a second asset, move an asset's status, submit an operation; refusals for a duplicate asset and a retired asset |
| 4 | Issuer journeys | Submit a mint and a redemption request, set a daily limit, dispatch/settle/return a claim; refusals for an over-gross fee and a malformed day |
| 5 | Reserve journeys | Seed the reserve classes, pin a close and record covered and breached valuations, record a custodian attestation; refusal for a duplicate version |
| 6 | Regulatory journeys | Seed the jurisdiction profile, record incident/change/complaint, publish a policy, hold and release a retention record, generate and submit a filing |
| 7 | Boundaries | Foreign tenant origin, unauthenticated read, CSRF-less mutation, cross-instance session all refused |
| 8 | Genericity | A second stablecoin works through the generic asset path |

**What the suite does NOT own**

| Out of scope | Owner |
|---|---|
| The console application | Chain8:Admin |
| The services' operator pages and admin data endpoints | the four Chain8 services (`src/admin_ui.rs`) |
| Provisioning the platform (org, env, app instance, users) | `sentin8-cli` and the platform admin APIs |
| Browser/session/guard mechanics | `@sentin8/e2e-engine` |
| Protocol validity and state | the services' own suites |

## 3. Business Capabilities

| Capability | Business rule |
|---|---|
| Run isolation | Each run provisions its own tenant and staff operator; a run needs no database reset |
| UI-only | Every journey is driven through the browser and the BFF proxy; no direct SQL and no direct backend call |
| Strict pass | An unexpected console error or HTTP status at or above 400 fails the journey; an expected refusal is declared in the spec that owns it |
| Explainable failure | Every scenario carries the business consequence of its failure, enforced before the run starts |
| Surface coverage | The page manifest mirrors the services; the page walk fails naming the exact page |

## 4. Business Events

The suite emits no domain event. Operator actions it drives cause the owning
service to emit its own events (`chain8:issuer:redemption:requested`,
`chain8:issuer:redemption:settled`, `chain8:regulatory:filing:submitted`, and
the node and reserve events). The suite asserts the state those events
represent through the service's own read surface.

## 5. Business Rules & Invariants

1. **UI + BFF proxy only** - a setup step the product cannot perform is a gap
   filed as a backend story, never worked around with SQL.
2. **The operator's session is earned** through the console's SSO redirect and
   the tenant Auth sign-in - never seeded.
3. **Every tenant coordinate is derived** from the deployment's domain and the
   run's org/env; nothing is hardcoded.
4. **No secret in any fixture, log or artifact.**
5. **The refusal expectations are visible** in the spec that declares them.

## 6. Target-User Roles & Use Cases

| Role | Use case the suite proves |
|---|---|
| Issuer operator | Submits a mint or redemption, sets a daily limit, dispatches and settles a claim |
| Validator operator | Seeds the asset profile, registers a second asset, moves an asset through its statuses, submits an operation |
| Custodian operations | Seeds reserve classes, records valuations (covered and breached) and an attestation |
| Compliance officer | Records an incident, a significant change and a complaint, publishes a policy, holds and releases a retention record, generates and submits a filing |
| Platform operator | Reads the console's tenant and session posture; sees a foreign tenant refused |

## 7. KPIs & Success Criteria

| KPI | Success |
|---|---|
| Page coverage | Every page of the four services paints its title and card with no error state |
| Journey coverage | Each of the four services has its operator journeys with their refusal boundaries |
| Boundary coverage | Foreign origin, unauthenticated read, CSRF-less mutation and cross-instance session are refused |
| Integrity | `npm run guards` is clean: no backdoor, every scenario explains itself |
| Type safety | `npm run lint` is clean |

## 8. Dependencies

| Dependency | Role |
|---|---|
| A booted Chain8 fleet and the platform CLI | The tenant is provisioned through the CLI and enabled through Sys |
| `chain8-admin` console app | The operator surface the browser drives |
| The four Chain8 services | The published pages, data endpoints and operator actions |
| `@sentin8/e2e-engine` | Run configuration, CLI runner, session/proxy client, Flutter helpers, guards |

## 9. Acceptance Criteria

- A fresh run provisions its tenant and operator, walks every published page,
  and completes the operator journeys for node, issuer, reserve and regulatory.
- Every refusal boundary the suite declares is refused by the service.
- A spec that reaches a database or a raw port, or that lacks its business
  subtitle, fails the run before a browser launches.

## 10. Open Business Questions

- **Account admission, freeze and transfer** have no service HTTP endpoint: they
  are protocol operations executed through the signed block path. The console
  therefore has no page for them and the suite has no operator journey for them.
- **A live run needs the tenant's TLS leaves issued.** On a host whose
  certificate issuance budget for the window is exhausted, the console origin
  does not get a leaf until the window resets.
