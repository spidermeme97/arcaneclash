// Gestore modalità (menu, sandbox, duello...). Ogni modalità è un modulo con enter/exit:
// aggiungerne una nuova non tocca le altre.
import type { System, FrameContext, FixedContext } from '../../kernel/loop';
import { log } from '../../kernel/log';

export interface GameMode {
  id: string;
  enter(params?: unknown): Promise<void> | void;
  exit(): void;
  fixedUpdate?(dt: number): void;
  update?(ctx: FrameContext): void;
}

export class ModeManager implements System {
  readonly id = 'modes';
  readonly phase = 'gameplay' as const;
  readonly order = 50;
  private modes = new Map<string, GameMode>();
  current: GameMode | null = null;
  private switching = false;

  constructor(private onChange: (id: string) => void) {}

  register(m: GameMode): void {
    this.modes.set(m.id, m);
  }

  async switch(id: string, params?: unknown): Promise<void> {
    const next = this.modes.get(id);
    if (!next) throw new Error(`modalità "${id}" non registrata`);
    if (this.switching) return;
    this.switching = true;
    try {
      this.current?.exit();
      this.current = null;
      await next.enter(params);
      this.current = next;
      this.onChange(id);
      log.info('modes', `modalità: ${id}`);
    } finally {
      this.switching = false;
    }
  }

  fixedUpdate(ctx: FixedContext): void {
    this.current?.fixedUpdate?.(ctx.dt);
  }

  update(ctx: FrameContext): void {
    this.current?.update?.(ctx);
  }
}
