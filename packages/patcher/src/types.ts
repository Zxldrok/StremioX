import type { StremioInstallation } from "@stremiox/detector";

export type StrategyId = "managed-launcher" | "shortcut-arguments";

export interface PatchTarget {
  path: string;
  action: "create" | "replace";
  backupId?: string;
  previousHash?: string;
}

export interface PatchPlan {
  strategyId: StrategyId;
  createdAt: string;
  webuiUrl: string;
  targets: PatchTarget[];
  metadata: Record<string, string>;
}

export interface PatchOptions {
  strategyId: StrategyId;
  env?: NodeJS.ProcessEnv;
  installation: StremioInstallation;
  webuiUrl: string;
  confirmed?: boolean;
  processRunning?: () => Promise<boolean>;
  shortcutPath?: string;
  now?: Date;
}

export interface ApplyPatchResult {
  plan: PatchPlan;
  backupIds: string[];
}

export interface RemovePatchResult {
  removed: string[];
  restored: string[];
  backupIds: string[];
}
