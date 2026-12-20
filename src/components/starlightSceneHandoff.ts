export interface FallSceneFrame {
  canvas: HTMLCanvasElement;
  background: string;
}

export interface FallSceneContinuity {
  frame: FallSceneFrame | null;
  released: Promise<void>;
}

/** Three's built-in async compiler has no cancellation when a context is lost. */
export function waitForFallPrograms(
  context: Pick<WebGLRenderingContext, 'isContextLost' | 'getProgramParameter'>,
  programs: WebGLProgram[],
  completionParameter: number | undefined,
  signal: AbortSignal,
  timeoutMs = 8000,
) {
  return new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = performance.now();
    const finish = (error?: Error) => {
      if (timer != null) clearTimeout(timer);
      signal.removeEventListener('abort', aborted);
      if (error) reject(error); else resolve();
    };
    const aborted = () => finish(new Error('Lapis shader preparation cancelled'));
    const poll = () => {
      if (signal.aborted) return aborted();
      if (context.isContextLost()) return finish(new Error('Lapis WebGL context lost during preparation'));
      if (performance.now() - started > timeoutMs) return finish(new Error('Lapis shader preparation timed out'));
      try {
        if (completionParameter == null || programs.every(program => context.getProgramParameter(program, completionParameter) === true)) return finish();
        timer = setTimeout(poll, 24);
      } catch (error) { finish(error instanceof Error ? error : new Error(String(error))); }
    };
    signal.addEventListener('abort', aborted, { once: true });
    poll();
  });
}

/** Copy only a completed draw; never retain another live WebGL context. */
export function captureFallFrame(source: HTMLCanvasElement, background: string): FallSceneFrame | null {
  if (!source.width || !source.height) return null;
  const canvas = source.ownerDocument.createElement('canvas');
  const ratio = Math.min(1, 1024 / Math.max(source.width, source.height));
  canvas.width = Math.max(1, Math.round(source.width * ratio));
  canvas.height = Math.max(1, Math.round(source.height * ratio));
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return { canvas, background };
}

/** A cancelled mount must never start later, and disposal owns the context until done. */
export function handoffFallScene(
  continuity: FallSceneContinuity,
  initialize: () => (() => Promise<void>) | undefined,
) {
  let cancelled = false;
  let release: (() => Promise<void>) | undefined;
  const ready = continuity.released.then(() => {
    if (!cancelled) release = initialize();
  });
  return {
    ready,
    get cancelled() { return cancelled; },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      if (release) {
        try {
          continuity.released = release().catch(error => { console.warn('Lapis renderer cleanup did not complete normally', error); });
        } catch (error) {
          console.warn('Lapis renderer cleanup did not complete normally', error);
          continuity.released = Promise.resolve();
        }
      }
    },
  };
}
