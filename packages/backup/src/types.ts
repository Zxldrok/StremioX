export interface BackupFileRecord {
  originalPath: string;
  backupPath: string;
  sha256: string;
  size: number;
  lastModified: string;
}

export interface BackupManifest {
  formatVersion: 1;
  id: string;
  createdAt: string;
  label?: string;
  stremioVersion: string | null;
  installationId: string | null;
  restoreOf?: string;
  files: BackupFileRecord[];
}

export interface BackupSummary {
  id: string;
  createdAt: string;
  label: string | null;
  stremioVersion: string | null;
  fileCount: number;
  readable: boolean;
  integrity: "unknown" | "valid" | "invalid";
}

export interface FileVerification {
  originalPath: string;
  backupHashValid: boolean;
  originalHashValid: boolean | null;
}

export interface BackupVerification {
  id: string;
  valid: boolean;
  issues: string[];
  warnings: string[];
  drift: boolean;
  files: FileVerification[];
}

export interface RestoreReport {
  backupId: string;
  safetyBackupId: string;
  restoredFiles: string[];
}
