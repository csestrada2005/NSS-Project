/** Type surface for src/utils/migrationOrder.js (plain JS so node tests import it). 2026-10-21. */
export function reorderMigrations(migrations: { path: string; sql: string }[]): {
  migrations: { path: string; sql: string }[];
  moved: { statement: string; from: string; to: string }[];
  cycles: string[][];
};
