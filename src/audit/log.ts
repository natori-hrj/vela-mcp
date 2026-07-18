import { appendFileSync } from "node:fs";
import type { QuerySpec } from "../semantic/schema.js";

/**
 * Append-only audit trail: who asked, what structured query ran, how many rows
 * came back, and whether it errored. Writes JSONL to VELA_AUDIT_LOG if set,
 * otherwise to stderr. A must-have for enterprise adoption.
 */
export interface AuditEntry {
  role: string;
  model: string;
  spec: QuerySpec;
  rowCount?: number;
  durationMs: number;
  error?: string;
}

export function audit(entry: AuditEntry): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...entry });
  const target = process.env.VELA_AUDIT_LOG;
  if (target) {
    try {
      appendFileSync(target, line + "\n");
      return;
    } catch {
      // fall through to stderr
    }
  }
  process.stderr.write(`[vela:audit] ${line}\n`);
}
