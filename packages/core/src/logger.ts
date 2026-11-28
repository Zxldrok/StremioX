export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  scope: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface Logger {
  debug(message: string, details?: Record<string, unknown>): void;
  info(message: string, details?: Record<string, unknown>): void;
  warn(message: string, details?: Record<string, unknown>): void;
  error(message: string, details?: Record<string, unknown>): void;
  entries(): readonly LogEntry[];
}

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export interface LoggerOptions {
  scope?: string;
  minimumLevel?: LogLevel;
  onEntry?: (entry: LogEntry) => void;
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const scope = options.scope ?? "stremiox";
  const minimumLevel = options.minimumLevel ?? "info";
  const collected: LogEntry[] = [];

  function log(level: LogLevel, message: string, details?: Record<string, unknown>): void {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[minimumLevel]) return;
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      scope,
      message,
    };
    if (details !== undefined) entry.details = details;
    collected.push(entry);
    options.onEntry?.(entry);
  }

  return {
    debug: (message, details) => log("debug", message, details),
    info: (message, details) => log("info", message, details),
    warn: (message, details) => log("warn", message, details),
    error: (message, details) => log("error", message, details),
    entries: () => collected,
  };
}
