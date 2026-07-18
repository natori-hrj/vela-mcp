/**
 * Defense-in-depth. The compiler only ever emits a single parameterized SELECT,
 * but we assert that invariant before anything reaches a data source — so a
 * future bug can't silently turn into an injection or a mutation.
 */

const FORBIDDEN = /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|attach|copy|call|merge)\b/i;

export function assertReadOnlySelect(sql: string): void {
  const trimmed = sql.trim();

  if (!/^select\b/i.test(trimmed)) {
    throw new Error("Refusing to run: compiled statement is not a SELECT.");
  }
  // No statement stacking. (Our compiler never emits ';'.)
  if (trimmed.replace(/;\s*$/, "").includes(";")) {
    throw new Error("Refusing to run: multiple statements are not allowed.");
  }
  if (FORBIDDEN.test(trimmed)) {
    throw new Error("Refusing to run: statement contains a write/DDL keyword.");
  }
}
