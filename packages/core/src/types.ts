export interface Version {
  major: number;
  minor: number;
  patch: number;
}

export type OperationStatus =
  | "ok"
  | "cancelled"
  | "incompatible"
  | "needs-backup"
  | "restoration-required"
  | "error";

export interface OperationResult<T = undefined> {
  status: OperationStatus;
  message: string;
  data?: T;
}

export function ok<T>(data: T, message = "ok"): OperationResult<T> {
  return { status: "ok", message, data };
}

export function fail<T = undefined>(
  status: Exclude<OperationStatus, "ok">,
  message: string,
): OperationResult<T> {
  return { status, message };
}
