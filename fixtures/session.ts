// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/session.ts - signing the Chain8 operator into the console.
//
// The console has no sign-in form of its own: its landing page offers "Staff
// Sign In", which redirects through the BFF's `/auth/login` to the tenant Auth
// hosted sign-in, which is itself a Flutter app. So the browser is authenticated
// by driving Auth's page, and the sanctioned way to do that is Auth's own test
// bridge rather than the canvas: `window.sentin8TestSignIn(email, password)`
// fills the fields and submits through the same widget code a person's click
// would - the real two-step path (identify, then credential).
//
// Nothing here calls an API behind the app's back. The bridge is the Auth UI
// exposing the submit a user would perform; the session it produces is the
// session the app reads from its cookies.

import type { BrowserContext, Page } from '@playwright/test';
import { openSession, type AuthSession, type CredentialStep } from '@sentin8/e2e-engine/session';
import { ProxiedApi } from '@sentin8/e2e-engine/proxied-api';
import { appBffUrl, appUrl } from '@sentin8/e2e-engine/urls';
import { logStep } from '@sentin8/e2e-engine/log';
import type { TestMeta } from './state.js';

/**
 * The Chain8 services the console proxies through the app's BFF.
 *
 * The proxy path is `/proxy/{service}`, so a caller addresses the service leaf
 * (the dash form the console's own BffApiClient uses).
 */
export const PROXY_SERVICES = [
  'chain8-node',
  'chain8-issuer',
  'chain8-reserve',
  'chain8-regulatory',
] as const;

/** One proxied Chain8 service leaf. */
export type ProxyService = (typeof PROXY_SERVICES)[number];

/** The operator persona global setup created in the tenant's Auth env. */
export interface OperatorPersona {
  email: string;
  password: string;
}

/** The operator persona for a run, read from the recorded tenant meta. */
export function operatorPersona(meta: TestMeta): OperatorPersona {
  return { email: meta.operatorEmail, password: meta.operatorPassword };
}

/** Wait until the browser context carries both session cookies. */
async function hasBffSession(page: Page): Promise<boolean> {
  const cookies = await page.context().cookies().catch(() => []);
  return cookies.some((c) => c.name === 'bff-session' && c.value);
}

/**
 * Drive the hosted sign-in for the console's OAuth chain.
 *
 * The console's landing page offers "Staff Sign In" (a Flutter semantics
 * button). The Auth hosted UI - and its test bridge - only exists after that
 * action redirects through the BFF's OAuth chain, so the click is part of the
 * credential step. Two legitimate endings are handled: the Auth form renders
 * and the bridge submits the credentials, or a live Auth session makes the
 * chain complete silently back at the app.
 */
export function operatorCredentialStep(appOrigin: string): CredentialStep {
  return async (page: Page, persona) => {
    /** Click Staff Sign In when the landing page is showing. */
    let lastClick = 0;
    const clickSignIn = async (): Promise<boolean> => {
      const button = page
        .getByRole('button', { name: 'Staff Sign In', exact: false })
        .first();
      const visible = await button
        .waitFor({ state: 'visible', timeout: 15_000 })
        .then(() => true)
        .catch(() => false);
      if (!visible) return false;
      if (Date.now() - lastClick < 20_000) return false;
      lastClick = Date.now();
      await button.click({ timeout: 15_000 }).catch(() => undefined);
      logStep(`sign-in: clicked Staff Sign In on ${appOrigin}`, 'session');
      return true;
    };

    await clickSignIn();

    const deadline = Date.now() + 180_000;
    let submitted = false;
    while (Date.now() < deadline) {
      const url = page.url();
      if (url.startsWith(appOrigin)) {
        if (await hasBffSession(page)) {
          logStep(`signed in: ${persona.email}`, 'session');
          return;
        }
        await clickSignIn();
      } else {
        // On the Auth origin: drive the form through its test bridge once the
        // page is ready. The bridge returns true only when it accepted the
        // submit, so false is simply "not ready yet".
        const accepted = await page
          .waitForFunction(
            ({ email, password }) => {
              const fn = (window as unknown as {
                sentin8TestSignIn?: (e: string, p: string) => boolean;
              }).sentin8TestSignIn;
              if (typeof fn !== 'function') return false;
              return fn(email, password) === true;
            },
            { email: persona.email, password: persona.password },
            { timeout: 3_000, polling: 300 },
          )
          .then(() => true)
          .catch(() => false);
        if (accepted) {
          submitted = true;
          logStep(`signed in: ${persona.email}`, 'session');
          break;
        }
      }
      await page.waitForTimeout(600);
    }

    if (submitted) {
      await page
        .waitForURL((u) => u.origin === new URL(appOrigin).origin, { timeout: 120_000 })
        .catch(() => {
          throw new Error(
            `sign-in did not return to the console; the page was still ${page.url()}`,
          );
        });
      return;
    }
    throw new Error(
      `sign-in did not complete for ${persona.email}; the page was ${page.url()}`,
    );
  };
}

/**
 * Open an authenticated console session for the recorded operator.
 *
 * Returns the engine's {@link AuthSession}: the page carrying the session
 * cookies, the BFF origin, and the headers a BFF mutation must carry. A spec
 * that needs a signed-in operator uses this instead of `page.goto('/')`.
 */
export async function openOperatorSession(
  context: BrowserContext,
  meta: TestMeta,
): Promise<AuthSession> {
  const origin = appUrl(meta.appSlug, meta.envSlug, meta.orgSlug);
  return openSession(context, {
    appSlug: meta.appSlug,
    envSlug: meta.envSlug,
    org: meta.orgSlug,
    persona: operatorPersona(meta),
    credentialStep: operatorCredentialStep(origin),
  });
}

/** One proxied client for a signed-in operator session. */
export function operatorApi(session: AuthSession, service: ProxyService): ProxiedApi {
  return ProxiedApi.forSession(session, service);
}

/**
 * The console origin for a recorded tenant - the app instance the operator
 * drives. Derived from the tenant coordinates, never hardcoded.
 */
export function consoleOrigin(meta: TestMeta): string {
  return appUrl(meta.appSlug, meta.envSlug, meta.orgSlug);
}

/**
 * The console's BFF origin (`bff.` prefix, never `bff8.`) - the app's own
 * transport for the proxied service calls.
 */
export function consoleBffOrigin(meta: TestMeta): string {
  return appBffUrl(meta.appSlug, meta.envSlug, meta.orgSlug);
}
