// 两个导出入口共用执行门；拒绝并发创建另一份快照，不复用不同时间/配置的 Blob。
let active: BackupExportRun | null = null;

export function linkExportAbort(parent: AbortSignal, child: AbortController): () => void {
  const abort = () => child.abort(parent.reason);
  if (parent.aborted) abort();
  else parent.addEventListener('abort', abort, { once: true });
  return () => parent.removeEventListener('abort', abort);
}

export class BackupExportRun {
  readonly controller = new AbortController();
  private readonly pending = new Set<Promise<unknown>>();
  private detach: () => void;

  constructor(signal?: AbortSignal) {
    this.detach = signal ? linkExportAbort(signal, this.controller) : () => {};
  }

  get signal(): AbortSignal { return this.controller.signal; }
  fail(error: unknown): void { if (!this.signal.aborted) this.controller.abort(error); }
  throwIfAborted(): void { this.signal.throwIfAborted(); }

  private track<T>(task: Promise<T>, failOnError = true): Promise<T> {
    this.pending.add(task);
    // 两个分支都消费观察 Promise，避免为了清理 pending 产生未处理拒绝。
    void task.then(() => this.pending.delete(task), (error) => {
      if (failOnError) this.fail(error);
      this.pending.delete(task);
    });
    return task;
  }

  read<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    return this.track(Promise.resolve().then(() => {
      this.throwIfAborted();
      return work(this.signal);
    }), false);
  }

  all<const T extends readonly unknown[]>(tasks: T): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
    const group = (async () => {
      const results = await Promise.allSettled(tasks.map((task) => this.track(Promise.resolve(task))));
      this.throwIfAborted();
      return results.map((result) => {
        if (result.status === 'rejected') throw result.reason;
        return result.value;
      }) as { -readonly [K in keyof T]: Awaited<T[K]> };
    })();
    // 本机读取组可能先创建、稍后才汇合；这段间隙也必须接住取消/失败的拒绝。
    return this.track(group);
  }

  async close(): Promise<void> {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
    this.detach();
    if (active === this) active = null;
  }
}

export function beginBackupExport(signal?: AbortSignal): BackupExportRun {
  signal?.throwIfAborted();
  if (active) throw new Error('已有完整导出正在读取或结束，请等它完成或取消后再试；本次未创建另一份快照');
  active = new BackupExportRun(signal);
  return active;
}
