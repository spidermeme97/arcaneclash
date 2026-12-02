// Logger con livelli e buffer circolare esportabile ("copia log diagnostici").
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface Entry {
  t: number;
  level: LogLevel;
  cat: string;
  msg: string;
}

const ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };
const MAX = 500;

class Logger {
  level: LogLevel = 'info';
  private buffer: Entry[] = [];

  private write(level: LogLevel, cat: string, msg: string, extra: unknown[]): void {
    const entry: Entry = { t: Date.now(), level, cat, msg };
    this.buffer.push(entry);
    if (this.buffer.length > MAX) this.buffer.shift();
    if (ORDER[level] < ORDER[this.level]) return;
    const line = `[${cat}] ${msg}`;
    if (level === 'error') console.error(line, ...extra);
    else if (level === 'warn') console.warn(line, ...extra);
    else console.log(line, ...extra);
  }

  debug(cat: string, msg: string, ...extra: unknown[]): void { this.write('debug', cat, msg, extra); }
  info(cat: string, msg: string, ...extra: unknown[]): void { this.write('info', cat, msg, extra); }
  warn(cat: string, msg: string, ...extra: unknown[]): void { this.write('warn', cat, msg, extra); }
  error(cat: string, msg: string, ...extra: unknown[]): void { this.write('error', cat, msg, extra); }

  dump(): string {
    return this.buffer
      .map((e) => `${new Date(e.t).toISOString()} ${e.level.toUpperCase()} [${e.cat}] ${e.msg}`)
      .join('\n');
  }
}

export const log = new Logger();
