/** Type surface for src/utils/statusPin.js (plain JS so node tests import it). 2026-10-21. */

export interface StatusPin {
  path: string;
  policy: string;
  table: string;
  column: string;
  literal: string;
  sent: boolean;
}

export function anonInsertPolicies(sql: unknown): { statement: string; policy: string; table: string; tail: string }[];
export function evaluateStatusPins(
  files: Map<string, string>,
  batch: { path: string; sql: string }[],
): { pins: StatusPin[]; noDefault: { path: string; table: string; column: string }[] };
export function applyStatusPins(sql: string, pins: StatusPin[]): string;
