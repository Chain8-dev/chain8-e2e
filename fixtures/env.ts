// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// Tenant-first URL derivation. Every URL comes from the run's org/env
// coordinates; nothing is hardcoded to a developer machine.

/** Platform root domain for the run. */
export function platformDomain(): string {
  return process.env.SENTIN8_DOMAIN ?? 'local.sentin8.dev';
}

/** Org domain derived from the org slug or the explicit override. */
export function orgDomain(orgSlug: string): string {
  return process.env.CHAIN8_E2E_ORG_DOMAIN ?? `${orgSlug}.${platformDomain()}`;
}

/** App origin for one operator surface. */
export function appUrl(appSlug: string, envSlug: string, org: string): string {
  return `https://${appSlug}.${envSlug}.${orgDomain(org)}`;
}

/** BFF origin for one app instance. */
export function bffUrl(appSlug: string, envSlug: string, org: string): string {
  return `https://bff8.${appSlug}.${envSlug}.${orgDomain(org)}`;
}

/** Tenant auth origin. */
export function authUrl(envSlug: string, org: string): string {
  return `https://auth.${envSlug}.${orgDomain(org)}`;
}

/** Service origin for a chain8 service. */
export function serviceUrl(service: string, envSlug: string, org: string): string {
  return `https://${service}.${envSlug}.${orgDomain(org)}`;
}
