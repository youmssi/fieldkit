/**
 * The service's log lines (DNK-116): one JSON object per line on standard output, with
 * `timestamp`, `level` and `message` first, then the line's fields, as every Donka service writes.
 */
export interface JsonLog {
  info: (message: string, fields?: Record<string, unknown>) => void;
  warn: (message: string, fields?: Record<string, unknown>) => void;
  error: (message: string, fields?: Record<string, unknown>) => void;
}

export function jsonLog(
  write: (line: string) => void = (line) => process.stdout.write(line),
  now: () => Date = () => new Date(),
): JsonLog {
  const line = (level: string, message: string, fields: Record<string, unknown> = {}) => {
    write(`${JSON.stringify({ timestamp: now().toISOString(), level, message, ...fields })}\n`);
  };
  return {
    info: (message, fields) => {
      line('INFO', message, fields);
    },
    warn: (message, fields) => {
      line('WARN', message, fields);
    },
    error: (message, fields) => {
      line('ERROR', message, fields);
    },
  };
}
