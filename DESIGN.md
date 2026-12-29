<!--
SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
SPDX-License-Identifier: Apache-2.0
-->

# Chain8:E2E - Detailed Design Document

> Wire-level construction of the Chain8 operator end-to-end suite. Overview in
> `README.md`; the business framing in `BUSINESS.md`.

## 1. Scope & Context

The suite is the Chain8 vertical's **operator-truth plane**: it asserts what a
real operator's browser and the real BFF proxy achieve. Its defining constraint
(AGENTS.md "E2E tests - UI only") is also its architecture:

- **No direct database access** - no `psql`, no SQL, no direct writes.
- **No direct backend HTTP** (except the BFF proxy) - test state is built
  through real console flows or the app's own `/proxy/chain8-*` transport.
- **No bypassed authorization** - the operator session is earned through the
  console's SSO redirect and the tenant Auth sign-in, never seeded.

**What the suite owns:** the run-scoped tenant and staff operator it
provisions; the console journey specs; the SDUI page manifest; the shared BFF
proxy fixtures; the strict console/HTTP recorder.

**What the suite does NOT own (delegates):** the console app itself
(`chain8-admin/`), the services' operator surfaces (`*/src/admin_ui.rs`), the
platform provisioning plane (`sentin8-cli`), and the shared browser/session
mechanics (`@sentin8/e2e-engine`).

```mermaid
graph TD
    SPEC["Playwright specs"] -->|"browser, tenant origin"| CONSOLE["Chain8:Admin console"]
    SPEC -->|"app BFF proxy, session cookie + CSRF"| BFF["Sentin8:BFF /proxy/chain8-*"]
    CONSOLE -->|"BFF session"| BFF
    BFF --> NODE["Chain8:Node"]
    BFF --> ISS["Chain8:Issuer"]
    BFF --> RES["Chain8:Reserve"]
    BFF --> REG["Chain8:Regulatory"]
    SETUP["tests/global-setup.ts"] -->|"sentin8-cli + Sys/App/Auth admin APIs"| PLAT["tenant org, env, services, console instance, operator"]
    AUTH["Tenant Auth"] -->|"hosted sign-in (test bridge)"| SPEC
```

## 2. Runtime Architecture

| Element | Role |
|---|---|
| `playwright.config.ts` | One Chromium project; `globalSetup`/`globalTeardown`; base URL derived from the tenant coordinates; traces on failure. |
| `tests/global-setup.ts` | Provisions the tenant (org, prod env, four chain8 services, console instance, staff operator and its two groups), runs the preflight guards, writes `.tmp/test-meta.json`, warms the tenant TLS leaves. |
| `tests/global-teardown.ts` | Releases the fleet lock the guards took. |
| `fixtures/env.ts` | Every origin derived from `SENTIN8_DOMAIN` and the run's org/env coordinates through the engine; no literal hostname. |
| `fixtures/cli.ts` | `sentin8-cli` runner (engine-owned) plus the headless device-flow sign-in and token refresh for the operator persona. |
| `fixtures/state.ts` | Typed run meta (`TestMeta`) written once by global setup and read by every spec. |
| `fixtures/session.ts` | The operator credential step (console "Staff Sign In" → Auth test bridge `window.sentin8TestSignIn`), the signed-in `AuthSession`, and the per-service `ProxiedApi` client. |
| `fixtures/console.ts` | Hash-route navigation (`#/{service}/{page}`), the SDUI title/card paint check, labelled form filling, redirect-on-submit, refusal detection, row actions scoped to one row card. |
| `fixtures/pages.ts` | The manifest of every published page of the four services (route, title, card). |
| `fixtures/strict.ts` | The Playwright `test` with the console-session fixtures and the strict recorder; `strict.expectHttpFailure(...)` declares an expected 4xx. |
| `fixtures/testdata.ts` | Run-scoped identifiers (asset ids, actor ids, day ordinals, 32-byte hex values) derived from the engine's persisted run id. |
| `fixtures/warmup.ts` | The on-demand TLS warm-up barrier for a fresh tenant's hosts. |
| `tests/*.spec.ts` | The journeys, grouped by surface (operator, SDUI pages, node, issuer, reserve, regulatory, refusals, tenancy). |

### Provisioning sequence (global setup)

```mermaid
sequenceDiagram
    participant S as global-setup.ts
    participant CLI as sentin8-cli
    participant SYS as Sentin8:Sys
    participant APP as Sentin8:App
    participant AUTH as Sentin8:Auth
    S->>CLI: signup + device-flow sign-in (platform operator)
    S->>SYS: org create + verify barrier
    S->>SYS: env create (prod) + verify
    S->>SYS: enable chain8:node, chain8:issuer, chain8:reserve, chain8:regulatory
    S->>AUTH: add operator to sentin8:env:admins
    S->>APP: list store listings, install chain8-admin (auth_url = tenant Auth)
    S->>APP: list env instances (match the console hostname, read the instance id)
    S->>AUTH: create staff operator, add to sentin8:app:{instance_id}
    S->>S: write .tmp/test-meta.json, warm tenant TLS leaves
```

### Operator sign-in sequence

```mermaid
sequenceDiagram
    participant P as Playwright page
    participant C as Chain8:Admin
    participant B as Sentin8:BFF
    participant A as Tenant Auth
    P->>C: open the console origin
    C->>B: GET /auth/session (no session yet)
    C-->>P: "Staff Sign In" landing
    P->>C: click Staff Sign In
    C->>B: redirect /auth/login
    B->>A: OAuth authorize
    P->>A: window.sentin8TestSignIn(email, password) (Auth test bridge)
    A->>B: OAuth callback (BFF session)
    B-->>P: back on the console origin with bff-session cookie
    P->>B: GET /auth/session -> csrf_token
```

## 3. Data Model

The suite owns no database table; its state is the run meta file and the
tenant it provisioned. The record shapes it drives are the services' admin
envelopes (`GET /v1/admin/{resource}` returns a JSON array; `GET /v1/admin/ui/{page}`
returns the SDUI page response) and the platform provisioning objects
(`org`, `env`, `app instance`, `staff user`, `group`).

The run's lifecycle state is:

```mermaid
stateDiagram-v2
    [*] --> Configured: loadConfig + assertConfig (tree .env, domain, CLI binary)
    Configured --> Guarded: assertNoBackdoor + assertSubtitles + fleet lock
    Guarded --> Provisioned: tenant org/env/services/console/operator
    Provisioned --> Warm: on-demand TLS leaves for the tenant hosts
    Warm --> Running: specs execute against the tenant
    Running --> [*]: fleet lock released at teardown
```

## 4. API Surface

The specs speak two surfaces only.

| Surface | Where it comes from | Used for |
|---|---|---|
| The console (browser) | the tenant app origin (`{app}.{env}.{org-domain}`) | every operator journey: opening a page, submitting a form, invoking a row action, reading the painted result |
| The app's BFF proxy | `{bff}.{app}.{env}.{org-domain}` `/proxy/chain8-*`, carrying the session cookie and `x-bff-csrf` | arranging a protocol fixture the console page does not own (a pinned close, a projected claim, a verified funding record) and asserting what an operator action produced |

Both call the same service routes the console calls. A spec never addresses a
service host directly.

## 5. Cross-Cutting Concerns

- **Tenant resolution and isolation** - every URL derives from the run's org/env
  coordinates; a foreign tenant origin and a cross-instance session are asserted
  refused.
- **Authentication and authorization** - the operator's session comes from the
  console's own SSO redirect and the tenant Auth test bridge; the session's
  scopes come from the console instance group. The refusal spec proves an
  unauthenticated read and a CSRF-less mutation are refused.
- **Strict recording** - every console error and every HTTP status at or above
  400 fails the test unless the journey declares the expectation
  (`strict.expectHttpFailure`), so a negative case keeps its expectation visible.
- **Secrets** - no key material, token or credential in a fixture, a log or an
  artifact; the operator password is test data, the certificate/private-key
  material stays in the platform.
- **TLS** - the browser trusts the platform CA (`ignoreHTTPSErrors` is the
  suite's documented posture for the fleet's on-demand leaves) and the tenant
  hosts are warmed before the first browser call.

## 6. Failure Modes & Recovery

| Failure | How the suite reports it |
|---|---|
| Tenant not provisioned / org create conflict | global setup fails loudly naming the CLI result, before any browser launches. |
| Tenant host has no TLS leaf yet (on-demand mint) | `ensureTenantWarm` retries; a host that never answers is named. |
| Console renders an SDUI error state | `expectPagePaints` fails on the renderer's failure strings (`Unknown admin UI page`, `No page definition`, `Unknown service`, `Empty response`, `Unknown widget type`, `Failed to load`, `Page not found`) and names the route. |
| A form submission is refused unexpectedly | `submitForm` reports the visible text; the negative journey uses `submitExpectingRefusal` to assert the domain refusal instead. |
| A row action misses its row | `rowAction` scopes the click to the smallest row container and fails naming the row text. |
| A spec reaches a DB/DSN/raw port | `assertNoBackdoor` fails the run before any test executes. |
| A scenario lacks its business subtitle | `assertSubtitles` fails the run before any test executes. |
| Another run holds the fleet | `takeFleetLock` refuses naming the holder. |

## 7. Concurrency & Performance Model

One worker, no parallelism (`fullyParallel: false`, `workers: 1`), serial inside
each spec file: the journeys build on the tenant's earlier state (a seeded
profile, a registered asset, a pinned close). Files run in a fixed order. The
page walk is a single serial test over the manifest so its per-page failure names
the exact page. A full browser launch per test is bounded by the per-test budget
(`timeout: 300_000`).

## 8. Invariants, Insecure-Defaults Rejected, Unsafe Rationale

1. **UI + BFF proxy only** - a setup step impossible through the UI/API is a
   product gap, filed as a backend story, never worked around with SQL.
2. **Authorization is earned like an operator's** - the session comes from the
   console's SSO and the tenant Auth sign-in.
3. **Every URL is derived** from `SENTIN8_DOMAIN` and the run's org/env
   coordinates; no literal hostname, no localhost fallback.
4. **Strict by default** - an unexpected console error or HTTP >= 400 fails the
   test; an expected refusal is declared in the spec that owns it.
5. **Every scenario explains the business consequence of its failure** - the
   observer's subtitle rule, enforced by the preflight guard.
6. **The page manifest mirrors the services** - a page a service publishes that
   is not in the manifest is a review gap, and the manifest title is asserted
   against the service's own page definition.
7. **No secret in any fixture, log or artifact**: the operator password is test
   data; key material never leaves the platform.

## 9. Testing Strategy

This repo IS the top of the Chain8 test pyramid; its own tests are the product.

```mermaid
graph TD
    E2E["chain8-e2e: operator journeys (browser + BFF proxy)"] --> INT["service integration suites"]
    INT --> UNIT["unit suites (state machine, guards, contracts)"]
```

- `npm run lint` (tsc) and `npm run guards` (no-backdoor, subtitle) gate the
  suite itself.
- `tests/sdui_pages.spec.ts` asserts coverage of the whole published surface;
  the per-surface specs assert depth.
- A live run needs a booted fleet and the platform CLI; global setup provisions
  the tenant the run drives.

## 10. Open Questions

- Account admission, freeze and transfer have no service HTTP endpoint: they
  are protocol operations executed through the signed block path, so the console
  has no page for them and the suite has no operator journey for them.
- A live run needs the tenant's on-demand TLS leaves to be issued; on a host
  whose certificate issuance budget for the window is exhausted the console
  origin does not get a leaf until the window resets.
- Which operator app slug is the default in each environment is runtime data;
  the suite reads it from `CHAIN8_E2E_ADMIN_APP` (default `chain8-admin`).

---

**Architecture & Design:** chain8:e2e and its underlying concepts were designed
by [Hamid Jahanzad](https://www.linkedin.com/in/hamidjahanzad/).
