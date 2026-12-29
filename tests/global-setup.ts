// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// tests/global-setup.ts - runs ONCE before all test files.
//
// Platform setup for the Chain8 vertical, entirely through the sentin8-cli
// binary + the platform admin APIs (no Dash browser flows - Dash coverage lives
// in the platform's own suite):
//
//   1. CLI sign-in (Chain8 Operator, a platform operator) via headless device flow.
//   2. Tenant org + prod env via `sys org create` / `sys env create`.
//   3. chain8:node, chain8:issuer, chain8:reserve, chain8:regulatory enabled on
//      the tenant env (one enable event each).
//   4. The Chain8:Admin console instance installed from the store listing.
//   5. The staff operator account created in the tenant's Auth env and joined to
//      the two groups the console session needs: `sentin8:env:admins` (the
//      platform-seeded vertical admin scopes) and the app instance's group
//      `sentin8:app:{instance_id}` (the F-A app gate, which carries the listing's
//      chain8 scope set).
//
// The resulting org/env/hostname data is written to .tmp/test-meta.json and read
// by every spec (fixtures/state.ts). The specs then drive ONLY the console
// through a real browser and the BFF proxy.

import { join } from 'node:path';
import {
  platformDomain,
  suiteOrgSlug,
  suiteEnvSlug,
  adminAppSlug,
  orgDomain,
  bffUrl,
} from '../fixtures/env.js';
import {
  runCli,
  cliSignIn,
  cliRefreshToken,
  cliCall,
  cliCallSettled,
  cliDoSettled,
  assertCliOk,
  jsonObj,
  extractId,
} from '../fixtures/cli.js';
import { logStep } from '../fixtures/log.js';
import { writeMeta, type TestMeta } from '../fixtures/state.js';
import { treeRoot } from '../fixtures/env.js';
import { ensureTenantWarm } from '../fixtures/warmup.js';
// Engine: persist ONE run id for the whole run (global setup + every worker read
// the same value), run the preflight guards (no-backdoor, subtitle coverage)
// BEFORE any test executes, and hold the fleet lock for the run.
import { writeRunId } from '@sentin8/e2e-engine/run-id';
import { runPreflightGuards, type FleetLock } from '@sentin8/e2e-engine/guards';

const OPERATOR_PASSWORD = 'E2E-Operator-Passw0rd!';

/** The Chain8 vertical services enabled on the tenant env (the service flags). */
const CHAIN8_SERVICES = ['chain8:node', 'chain8:issuer', 'chain8:reserve', 'chain8:regulatory'];

let _done = false;
let fleetLock: FleetLock | undefined;

export async function globalSetup(): Promise<void> {
  if (_done) return;
  _done = true;

  // Persist a FRESH run id and use it for every run-scoped name below. The
  // engine's contract is "the global setup persists a fresh id and every process
  // reads it"; a module-level value would be a run behind and a re-run would
  // re-create an org whose slug already exists.
  const runId = writeRunId();
  const domain = platformDomain();
  const operator = {
    email: `chain8-operator+${runId}@ops.${domain}`,
    password: OPERATOR_PASSWORD,
  };
  const orgSlug = `${suiteOrgSlug()}${runId}`;
  const envSlug = suiteEnvSlug();
  const tenantDomain = orgDomain(orgSlug);

  // Integrity guards BEFORE any test executes: a spec that reaches a database
  // or a raw infra port, or one that explains no business consequence, fails
  // the run here rather than mid-scenario. The guards also take the fleet lock
  // (one run per fleet; released at teardown).
  fleetLock = runPreflightGuards({
    testsDir: join(process.cwd(), 'tests'),
    treeRoot: treeRoot(),
    label: `chain8-e2e ${runId}`,
  });

  logStep(`[setup] chain8 e2e globalSetup start (run ${runId}, domain ${domain})`);

  // ── 1. CLI sign-in as the platform operator - headless device flow ──
  await cliSignIn(operator.email, operator.password);
  const who = await runCli(['whoami']);
  assertCliOk(who, 'globalSetup: CLI whoami after sign-in');
  const operatorSubject = /Subject:\s*([0-9a-f-]{36})/i.exec(who.stdout)?.[1] ?? '';
  if (!operatorSubject) {
    throw new Error(
      `globalSetup: could not parse operator Subject from whoami: ${who.stdout.slice(0, 200)}`,
    );
  }

  // ── 2. Tenant org + prod env ─────────────────────────────────────────
  const org = await cliDoSettled('sys', 'org', 'create', {
    display_name: `Chain8 ${runId}`,
    name: orgSlug,
    slug: orgSlug,
    domain: tenantDomain,
  });
  assertCliOk(org, 'globalSetup: create Chain8 org');
  const orgId = extractId(org);
  if (!orgId) throw new Error('globalSetup: org create returned no id');
  logStep(`[setup] org created: ${orgId}`);

  // Provisioning barrier (the Flow-workflow grant window).
  assertCliOk(
    await cliCallSettled('sys', 'GET', `/v1/org/${orgId}`),
    'globalSetup: verify Chain8 org (provisioning barrier)',
  );

  // Refresh the CLI operator token - org creation assigns the org-admin role
  // asynchronously and the platform recomputes the scope set live at mint.
  await cliRefreshToken();
  logStep('[setup] CLI token refreshed with the org-admin closure');

  const env = await cliDoSettled('sys', 'env', 'create', {
    org_id: orgId,
    display_name: 'Prod',
    name: envSlug,
    slug: envSlug,
    env_type: 'production',
  });
  assertCliOk(env, 'globalSetup: create Chain8 prod env');
  const envId = extractId(env);
  if (!envId) throw new Error('globalSetup: env create returned no id');
  logStep(`[setup] env created: ${envId}`);

  assertCliOk(
    await cliCallSettled('sys', 'GET', `/v1/env/${envId}`),
    'globalSetup: verify Chain8 prod env',
  );

  // ── 3. Enable the chain8 services on the tenant env ──────────────────
  // ONE enable event per service: the platform fans the event out and the
  // consuming service runs its env-init reaction asynchronously.
  for (const service of CHAIN8_SERVICES) {
    assertCliOk(
      await cliCall('sys', 'PUT', `/v1/env/${envId}/services`, {
        service,
        enabled: true,
        config: {},
      }),
      `globalSetup: enable ${service} on the tenant env`,
    );
    logStep(`[setup] enabled ${service}`);
  }

  // Grant the operator the tenant env's ADMIN role: org creation makes her an
  // org-admin, but the vertical admin actions are gated by the env-admin group
  // the platform seeds, and its role carries the live vertical admin scopes.
  const groups = await cliCall('auth', 'GET', '/v1/admin/groups', undefined, envId);
  assertCliOk(groups, 'globalSetup: list tenant auth groups');
  const groupsRoot = groups.json as
    | { groups?: Array<{ id: string; name: string }> }
    | Array<{ id: string; name: string }>;
  const groupItems = Array.isArray(groupsRoot) ? groupsRoot : (groupsRoot?.groups ?? []);
  const envAdmin = groupItems.find((g) => g.name === 'sentin8:env:admins');
  if (!envAdmin) {
    throw new Error(
      `globalSetup: sentin8:env:admins group not found in env ${envId} ` +
        `(have: ${groupItems.map((g) => g.name).join(', ')})`,
    );
  }
  assertCliOk(
    await cliCall('auth', 'POST', `/v1/admin/groups/${envAdmin.id}/members`, {
      user_id: operatorSubject,
    }, envId),
    'globalSetup: add operator to sentin8:env:admins',
  );
  await cliRefreshToken();
  logStep('[setup] operator -> sentin8:env:admins');

  // ── 4. Install the Chain8:Admin console instance ─────────────────────
  const listings = await cliCall('app', 'GET', '/v1/app/store/listings');
  assertCliOk(listings, 'globalSetup: list app store listings');
  const listingItems = (listings.json as Array<{ id: string; app_slug: string }>) ?? [];
  const appSlug = adminAppSlug();
  const listing = listingItems.find((l) => l.app_slug === appSlug);
  if (!listing) {
    throw new Error(
      `globalSetup: ${appSlug} listing not found in store (${listingItems.length} listings)`,
    );
  }

  // The console signs staff in at the tenant env's Auth host.
  const envAuthUrl = `https://auth.${envSlug}.${tenantDomain}`;
  const install = await cliCall('app', 'POST', '/v1/app/setup', {
    listing_id: listing.id,
    instance_name: 'Chain8 Admin',
    auth_url: envAuthUrl,
  }, envId);
  assertCliOk(install, 'globalSetup: install Chain8:Admin console');

  // Resolve the instance id (the app-id the F-A gate looks up) from the env's
  // own instance list. The setup response is a redirect envelope with no
  // instance id, and sys's `GET /v1/app-instance/auth-mode` is an M2M-only
  // cross-tenant surface (`require_m2m_cross_tenant`) that refuses a user
  // token with 403. The app service's admin data endpoint answers under the
  // caller's env context with the same `id` the F-A gate's
  // `sentin8:app:{instance_id}` group is keyed on.
  const adminAppHostname = `${appSlug}.${envSlug}.${tenantDomain}`;
  const instances = await cliCall(
    'app',
    'GET',
    '/v1/admin/instances',
    undefined,
    envId,
  );
  assertCliOk(instances, 'globalSetup: list app instances for the console');
  const instanceRows =
    (instances.json as Array<{ id: string; domain: string }> | undefined) ?? [];
  const instanceRow = instanceRows.find((row) => row.domain === adminAppHostname);
  if (!instanceRow) {
    throw new Error(
      `globalSetup: console instance ${adminAppHostname} not in the env instance list (` +
        `${instanceRows.map((row) => row.domain).join(', ')})`,
    );
  }
  const instanceId = instanceRow.id;
  const adminBffHostname = new URL(bffUrl(appSlug, envSlug, orgSlug)).host;
  logStep(`[setup] console instance: ${adminAppHostname} (id ${instanceId})`);

  // ── 5. Staff operator in the tenant Auth env ─────────────────────────
  // Staff users live in the env-scoped Auth env the console signs them in at.
  const operatorEmail = `chain8-operator@${tenantDomain}`;
  const created = await cliCall('auth', 'POST', '/v1/admin/users', {
    email: operatorEmail,
    first_name: 'Chain8',
    last_name: 'Operator',
    password: operator.password,
    group_ids: [],
  }, envId);
  let operatorUserId = '';
  if (created.exitCode === 0) {
    operatorUserId = jsonObj(created).id?.toString() ?? '';
  } else {
    const detail = `${created.stderr}${created.stdout}`;
    if (!/409|already/i.test(detail)) {
      assertCliOk(created, 'globalSetup: create the console operator');
    }
    // Same run window: the user exists. Resolve it by email so membership below
    // still runs (it is what grants console access).
    const list = await cliCall('auth', 'GET', '/v1/admin/users?limit=200', undefined, envId);
    assertCliOk(list, 'globalSetup: list tenant auth users');
    const root = list.json as
      | { users?: Array<{ id: string; email: string }> }
      | Array<{ id: string; email: string }>;
    const users = Array.isArray(root) ? root : (root?.users ?? []);
    const hit = users.find((u) => u.email === operatorEmail);
    if (!hit) {
      throw new Error(
        `globalSetup: operator ${operatorEmail} reported a conflict but is not in the user list`,
      );
    }
    operatorUserId = hit.id;
  }
  if (!operatorUserId) {
    throw new Error('globalSetup: operator user id unresolved');
  }
  logStep(`[setup] operator account: ${operatorEmail} (${operatorUserId})`);

  // Join the operator to the console instance's group `sentin8:app:{instance}`
  // - the F-A app gate, whose role carries the listing's chain8 scope set (the
  // live scopes Shield evaluates).
  const instanceGroupName = `sentin8:app:${instanceId}`;
  const groups2 = await cliCall('auth', 'GET', '/v1/admin/groups', undefined, envId);
  assertCliOk(groups2, 'globalSetup: list tenant auth groups (console)');
  const groups2Root = groups2.json as
    | { groups?: Array<{ id: string; name: string }> }
    | Array<{ id: string; name: string }>;
  const groups2Items = Array.isArray(groups2Root) ? groups2Root : (groups2Root?.groups ?? []);
  const instanceGroup = groups2Items.find((g) => g.name === instanceGroupName);
  if (!instanceGroup) {
    throw new Error(
      `globalSetup: console instance group ${instanceGroupName} not found ` +
        `(have: ${groups2Items.map((g) => g.name).join(', ')})`,
    );
  }
  assertCliOk(
    await cliCall('auth', 'POST', `/v1/admin/groups/${instanceGroup.id}/members`, {
      user_id: operatorUserId,
    }, envId),
    `globalSetup: add operator to ${instanceGroupName}`,
  );
  logStep(`[setup] operator -> ${instanceGroupName}`);

  // ── 6. Record the run meta and warm the tenant's TLS leaves ──────────
  const meta: TestMeta = {
    runId,
    domain,
    orgId,
    orgSlug,
    orgDomain: tenantDomain,
    envId,
    envSlug,
    adminAppHostname,
    adminBffHostname,
    appSlug,
    operatorEmail,
    operatorPassword: operator.password,
    operatorUserId,
  };
  writeMeta(meta);

  // The on-demand TLS leaves for the fresh tenant need to exist before the
  // first browser or proxied call touches them.
  await ensureTenantWarm(meta);

  logStep(`[setup] chain8 e2e globalSetup complete - meta written (.tmp/test-meta.json)`);
}

/** Release the fleet lock taken by the preflight guards (called at teardown). */
export function releaseFleetLock(): void {
  fleetLock?.release();
  fleetLock = undefined;
}

export default globalSetup;
