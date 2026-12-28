<!--
SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
SPDX-License-Identifier: Apache-2.0
-->

# Chain8:E2E - operator journeys over the BFF proxy

Playwright TypeScript suite that drives the Chain8 operator apps through a real
browser. It uses only the browser and the Sentin8 BFF proxy: no direct SQL, no
direct backend calls and no certificate-verification bypass.

## 1. Summary

The suite proves the operator journey end to end at the tenant domain: the
operator opens an app on its tenant origin, the app bootstraps through the BFF,
and the browser reaches the Chain8 operator surfaces without any localhost
fallback. A foreign-tenant origin is refused.

## 2. Motivation

A service that answers its own health probe can still be unreachable by a real
operator. The suite runs the same path a human runs - tenant TLS, BFF session,
app shell - so a deployment that only works in a unit test fails here.

## 3. Architecture & High-Level Design

```mermaid
graph TD
    B["Operator browser"] -->|"HTTPS tenant domain"| APP["Chain8 operator app"]
    APP -->|"BFF session"| BFF["Sentin8:BFF<br/>/proxy/chain8/*"]
    BFF -->|"user token"| NODE["Chain8:Node"]
    BFF -->|"user token"| ISS["Chain8:Issuer"]
    BFF -->|"user token"| RES["Chain8:Reserve"]
    BFF -->|"user token"| REG["Chain8:Regulatory"]
```

## 4. Key Traits and Data Structures

- `fixtures/env.ts` derives every origin from the run's org/env coordinates;
  nothing is hardcoded to a developer machine.
- `fixtures/strict.ts` records every console error and HTTP failure and fails
  the test if any occurred.
- `tests/chain8_operator.spec.ts` holds the operator journeys.

## 5. Rationale, Trade-offs, and Alternatives

- **Browser and BFF only.** A direct backend call would bypass the session and
  the tenant resolution the operator depends on. The cost is a real running
  stack; the benefit is that the journey proves the path the operator uses.
- **Strict console and HTTP assertions.** An ignored 500 hides a broken page.
- **Rejected:** seeding rows with direct SQL, bypassing TLS verification, or a
  localhost base URL.

## 6. Internal Implementation & Invariants

Every spec navigates to the tenant-derived origin. The tenant-isolation canary
asserts a foreign tenant origin is refused. `assertClean` fails on any console
error or HTTP status at or above 400.

Run through the Makefile: `make install`, `make lint`, `make test`. The suite
requires a running Chain8 fleet and a provisioned tenant.

## 7. Unresolved Questions / Future Designs

- The suite currently proves the operator surface loads and the tenant boundary
  holds. The mint, redeem, claim, reserve and regulatory journeys drive the
  `chain8-admin` pages over the service APIs that exist today; each page is
  published by its owning service (`GET /v1/admin/ui/{page}`), so a service that
  publishes a page gains a console page with no app change. Account admission
  and freeze still have no service endpoint, so they have no page and no
  journey.
- Which operator app slug is the default in each environment is runtime data;
  the suite reads it from `CHAIN8_E2E_ADMIN_APP`.
