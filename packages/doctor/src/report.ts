import { STREMIOX_VERSION } from "@stremiox/core";

/** Read-only diagnostic states. Nothing in a report mutates the machine. */
export type DoctorStatus = "pass" | "warn" | "fail" | "skip";

export interface DoctorCheck {
  id: string;
  label: string;
  status: DoctorStatus;
  detail: string;
  /** Non-sensitive facts only. Never include tokens, credentials or file contents. */
  facts?: Record<string, string | number | boolean | null>;
}

export interface DoctorReport {
  version: string;
  generatedAt: string;
  mode: "full" | "offline";
  status: "ok" | "attention" | "error";
  summary: Record<DoctorStatus, number>;
  checks: DoctorCheck[];
}

export interface DoctorReportOptions {
  checks: readonly DoctorCheck[];
  mode: "full" | "offline";
  generatedAt?: string;
  version?: string;
}

export function buildDoctorReport(options: DoctorReportOptions): DoctorReport {
  const summary: Record<DoctorStatus, number> = { pass: 0, warn: 0, fail: 0, skip: 0 };
  for (const check of options.checks) summary[check.status] += 1;
  return {
    version: options.version ?? STREMIOX_VERSION,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    mode: options.mode,
    status: summary.fail > 0 ? "error" : summary.warn > 0 ? "attention" : "ok",
    summary,
    checks: [...options.checks],
  };
}
