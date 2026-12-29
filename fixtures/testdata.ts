// SPDX-FileCopyrightText: Copyright Logically Magic Inc. <hello@logicallymagic.com>
// SPDX-FileCopyrightText: Copyright Hamid Jahanzad <Hamid@Jahanzad.com>
// SPDX-FileCopyrightText: Copyright Contributors to the Chain8:E2E
// SPDX-License-Identifier: Apache-2.0

// fixtures/testdata.ts - the run's shared identifiers and payload builders.
//
// A run provisions a fresh tenant and an operator; the run id the engine
// persists distinguishes the run's identifiers from another run's, so the suite
// can re-run without a database reset. Every identifier below derives from that
// run id - none is a fixed literal.

import { currentRunId } from '@sentin8/e2e-engine/run-id';

/** The run id (the global setup persists it; every worker reads it). */
export function runId(): string {
  return currentRunId();
}

/**
 * A numeric suffix derived from the run id, used to make asset ids and actor
 * ids unique per run within the small ranges the protocol fixtures use.
 */
export function runIdSuffix(): number {
  const digits = runId().replace(/\D/g, '');
  const value = Number.parseInt(digits.slice(-6) || '0', 10);
  return value;
}

/**
 * A unique positive integer within `[min, max]` derived from the run id.
 *
 * The protocol identifiers are small integers; a run id maps onto the range so
 * a re-run picks a different id without a fixed literal.
 */
export function uniqueInRange(min: number, max: number, salt = 0): number {
  const span = max - min + 1;
  const seed = (runIdSuffix() + salt * 7919) % span;
  return min + Math.abs(seed);
}

/** A stable calendar day ordinal for the run's reserve and regulatory forms. */
export function dayOrdinal(offsetDays = 0): number {
  const base = 1000;
  return base + ((runIdSuffix() % 500) + offsetDays);
}

/** A `YYYY-MM-DD` date offset from the run's base day (a fixed ordinal). */
export function isoDay(offsetDays = 0): string {
  const ordinal = dayOrdinal(offsetDays);
  const epoch = Date.UTC(2026, 0, 1);
  const date = new Date(epoch + ordinal * 86_400_000);
  return date.toISOString().slice(0, 10);
}

/** A 32-byte hex digest value for attestation and state-root fixtures. */
export function hex32(seed: number): string {
  const chunk = (seed >>> 0).toString(16).padStart(8, '0');
  return `${chunk}`.padEnd(64, '0').slice(0, 64);
}

/**
 * A run-scoped UUID for the fields a service parses as `uuid::Uuid`
 * (for example the issuer's `disclosure_ref`). Derived from the run id and a
 * salt so two runs, or two fields in one run, never collide while every call
 * stays deterministic and needs no clock.
 */
export function runUuid(salt = 0): string {
  const digits = (runId() + String(salt)).replace(/\D/g, '') || '0';
  const hex = digits.padStart(32, '0').slice(-32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
