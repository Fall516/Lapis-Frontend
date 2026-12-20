import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
const rawAnonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured = Boolean(
  rawUrl &&
  rawAnonKey &&
  !rawUrl.includes('your-project.supabase.co') &&
  rawAnonKey !== 'your-supabase-anon-key' &&
  /^https?:\/\//i.test(rawUrl),
);

const LOCAL_DB_PREFIX = 'fall-local-db:';

function readLocalTable(table: string): Record<string, any>[] {
  try {
    const raw = localStorage.getItem(LOCAL_DB_PREFIX + table);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalTable(table: string, rows: Record<string, any>[]): void {
  try {
    localStorage.setItem(LOCAL_DB_PREFIX + table, JSON.stringify(rows));
  } catch {
    /* ignore storage quota errors */
  }
}

function nextLocalId(rows: Record<string, any>[]): number {
  let maxId = 0;
  for (const r of rows) {
    const n = Number(r?.id);
    if (Number.isFinite(n) && n > maxId) maxId = n;
  }
  return maxId + 1;
}

function matchLikePattern(val: unknown, pattern: string, caseInsensitive: boolean): boolean {
  const s = String(val ?? '');
  const escaped = String(pattern || '')
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/%/g, '.*')
    .replace(/_/g, '.');
  const re = new RegExp(`^${escaped}$`, caseInsensitive ? 'i' : '');
  return re.test(s);
}

class LocalQueryBuilder implements PromiseLike<any> {
  private table: string;
  private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private payload: any = null;
  private upsertConflict: string | undefined;
  private headOnly = false;
  private wantCount = false;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';
  private filters: Array<(row: Record<string, any>) => boolean> = [];
  private orders: Array<{ col: string; ascending: boolean }> = [];
  private limitNum: number | null = null;
  private rangeBounds: [number, number] | null = null;

  constructor(table: string) {
    this.table = table;
  }

  select(_columns?: string, opts?: { count?: string; head?: boolean }) {
    if (opts?.head) this.headOnly = true;
    if (opts?.count) this.wantCount = true;
    return this;
  }

  insert(values: any) {
    this.op = 'insert';
    this.payload = values;
    return this;
  }

  upsert(values: any, opts?: { onConflict?: string }) {
    this.op = 'upsert';
    this.payload = values;
    this.upsertConflict = opts?.onConflict;
    return this;
  }

  update(values: any) {
    this.op = 'update';
    this.payload = values;
    return this;
  }

  delete() {
    this.op = 'delete';
    return this;
  }

  eq(col: string, val: any) {
    this.filters.push((r) => r?.[col] === val);
    return this;
  }

  neq(col: string, val: any) {
    this.filters.push((r) => r?.[col] !== val);
    return this;
  }

  in(col: string, vals: any[]) {
    const set = new Set(Array.isArray(vals) ? vals : []);
    this.filters.push((r) => set.has(r?.[col]));
    return this;
  }

  gt(col: string, val: any) {
    this.filters.push((r) => r?.[col] > val);
    return this;
  }

  gte(col: string, val: any) {
    this.filters.push((r) => r?.[col] >= val);
    return this;
  }

  lt(col: string, val: any) {
    this.filters.push((r) => r?.[col] < val);
    return this;
  }

  lte(col: string, val: any) {
    this.filters.push((r) => r?.[col] <= val);
    return this;
  }

  is(col: string, val: any) {
    this.filters.push((r) => (val === null ? r?.[col] == null : r?.[col] === val));
    return this;
  }

  not(col: string, operator: string, val: any) {
    if (operator === 'is') {
      this.filters.push((r) => (val === null ? r?.[col] != null : r?.[col] !== val));
    } else if (operator === 'in') {
      const list = Array.isArray(val)
        ? val
        : String(val || '')
            .replace(/^\(|\)$/g, '')
            .split(',')
            .map((s) => s.trim().replace(/^["']|["']$/g, ''));
      const set = new Set(list);
      this.filters.push((r) => !set.has(String(r?.[col] ?? '')));
    } else {
      this.filters.push((r) => r?.[col] !== val);
    }
    return this;
  }

  like(col: string, pattern: string) {
    this.filters.push((r) => matchLikePattern(r?.[col], pattern, false));
    return this;
  }

  ilike(col: string, pattern: string) {
    this.filters.push((r) => matchLikePattern(r?.[col], pattern, true));
    return this;
  }

  contains(col: string, val: any) {
    this.filters.push((r) => {
      const target = r?.[col];
      if (Array.isArray(target) && Array.isArray(val)) {
        return val.every((v) => target.includes(v));
      }
      if (typeof target === 'string') return target.includes(String(val));
      return false;
    });
    return this;
  }

  match(query: Record<string, any>) {
    if (query && typeof query === 'object') {
      for (const [k, v] of Object.entries(query)) this.eq(k, v);
    }
    return this;
  }

  or(expr: string) {
    const clauses = String(expr || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (clauses.length > 0) {
      this.filters.push((r) =>
        clauses.some((cl) => {
          const m = /^([a-zA-Z0-9_]+)\.(eq|neq|ilike|like|gt|gte|lt|lte|is)\.(.+)$/.exec(cl);
          if (!m) return true;
          const [, col, op, rawV] = m;
          const v = rawV === 'null' ? null : rawV === 'true' ? true : rawV === 'false' ? false : rawV;
          if (op === 'eq') return String(r?.[col] ?? '') === String(v ?? '');
          if (op === 'neq') return String(r?.[col] ?? '') !== String(v ?? '');
          if (op === 'ilike') return matchLikePattern(r?.[col], String(rawV), true);
          if (op === 'like') return matchLikePattern(r?.[col], String(rawV), false);
          if (op === 'is') return v === null ? r?.[col] == null : r?.[col] === v;
          if (op === 'gt') return r?.[col] > rawV;
          if (op === 'gte') return r?.[col] >= rawV;
          if (op === 'lt') return r?.[col] < rawV;
          if (op === 'lte') return r?.[col] <= rawV;
          return true;
        }),
      );
    }
    return this;
  }

  filter(col: string, operator: string, val: any) {
    if (operator === 'eq') return this.eq(col, val);
    if (operator === 'neq') return this.neq(col, val);
    if (operator === 'ilike') return this.ilike(col, String(val));
    if (operator === 'like') return this.like(col, String(val));
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, ascending: opts?.ascending !== false });
    return this;
  }

  limit(n: number) {
    this.limitNum = Math.max(0, Number(n) || 0);
    return this;
  }

  range(from: number, to: number) {
    this.rangeBounds = [Math.max(0, from), Math.max(from, to)];
    return this;
  }

  single() {
    this.singleMode = 'single';
    return this;
  }

  maybeSingle() {
    this.singleMode = 'maybeSingle';
    return this;
  }

  returns() {
    return this;
  }

  abortSignal(_signal?: AbortSignal) {
    return this;
  }

  private execute(): { data: any; error: any; count: number | null; status: number; statusText: string } {
    const allRows = readLocalTable(this.table);
    const matches = (row: Record<string, any>) => this.filters.every((fn) => fn(row));
    const nowIso = new Date().toISOString();

    if (this.op === 'insert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      let nextId = nextLocalId(allRows);
      const inserted = items.map((item) => {
        const clone = { ...(item || {}) };
        if (clone.id === undefined || clone.id === null) clone.id = nextId++;
        if (!clone.created_at) clone.created_at = nowIso;
        if (!clone.updated_at) clone.updated_at = clone.created_at;
        return clone;
      });
      writeLocalTable(this.table, [...allRows, ...inserted]);
      return this.formatResult(inserted, inserted.length);
    }

    if (this.op === 'upsert') {
      const items = Array.isArray(this.payload) ? this.payload : [this.payload];
      const conflictCols = (this.upsertConflict || 'id')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const updatedTable = [...allRows];
      let nextId = nextLocalId(updatedTable);
      const touched: Record<string, any>[] = [];

      for (const item of items) {
        const clone = { ...(item || {}) };
        const existingIdx = updatedTable.findIndex((row) =>
          conflictCols.every((c) => clone[c] !== undefined && row?.[c] === clone[c]),
        );
        if (existingIdx >= 0) {
          const merged = { ...updatedTable[existingIdx], ...clone, updated_at: clone.updated_at || nowIso };
          updatedTable[existingIdx] = merged;
          touched.push(merged);
        } else {
          if (clone.id === undefined || clone.id === null) clone.id = nextId++;
          if (!clone.created_at) clone.created_at = nowIso;
          if (!clone.updated_at) clone.updated_at = clone.created_at;
          updatedTable.push(clone);
          touched.push(clone);
        }
      }
      writeLocalTable(this.table, updatedTable);
      return this.formatResult(touched, touched.length);
    }

    if (this.op === 'update') {
      const updated: Record<string, any>[] = [];
      const nextTable = allRows.map((row) => {
        if (!matches(row)) return row;
        const merged = { ...row, ...(this.payload || {}), updated_at: nowIso };
        updated.push(merged);
        return merged;
      });
      writeLocalTable(this.table, nextTable);
      return this.formatResult(updated, updated.length);
    }

    if (this.op === 'delete') {
      const deleted: Record<string, any>[] = [];
      const kept: Record<string, any>[] = [];
      for (const row of allRows) {
        if (matches(row)) deleted.push(row);
        else kept.push(row);
      }
      writeLocalTable(this.table, kept);
      return this.formatResult(deleted, deleted.length);
    }

    // SELECT
    let result = allRows.filter(matches);
    const totalCount = result.length;

    if (this.orders.length > 0) {
      result = [...result].sort((a, b) => {
        for (const { col, ascending } of this.orders) {
          const va = a?.[col];
          const vb = b?.[col];
          if (va === vb) continue;
          if (va == null) return ascending ? 1 : -1;
          if (vb == null) return ascending ? -1 : 1;
          const cmp = va < vb ? -1 : 1;
          return ascending ? cmp : -cmp;
        }
        return 0;
      });
    }

    if (this.rangeBounds) {
      result = result.slice(this.rangeBounds[0], this.rangeBounds[1] + 1);
    } else if (this.limitNum !== null) {
      result = result.slice(0, this.limitNum);
    }

    if (this.headOnly) {
      return { data: null, error: null, count: totalCount, status: 200, statusText: 'OK' };
    }

    return this.formatResult(result, this.wantCount ? totalCount : null);
  }

  private formatResult(rows: Record<string, any>[], count: number | null) {
    if (this.singleMode === 'maybeSingle') {
      return { data: rows[0] ?? null, error: null, count, status: 200, statusText: 'OK' };
    }
    if (this.singleMode === 'single') {
      if (rows.length === 0) {
        return {
          data: null,
          error: { code: 'PGRST116', message: 'No rows found', details: '' },
          count: 0,
          status: 406,
          statusText: 'Not Acceptable',
        };
      }
      return { data: rows[0], error: null, count, status: 200, statusText: 'OK' };
    }
    return { data: rows, error: null, count, status: 200, statusText: 'OK' };
  }

  then<TResult1 = any, TResult2 = never>(
    onfulfilled?: ((value: any) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve().then(() => this.execute()).then(onfulfilled, onrejected);
  }

  catch<TResult = never>(onrejected?: ((reason: any) => TResult | PromiseLike<TResult>) | null) {
    return this.then(undefined, onrejected);
  }

  finally(onfinally?: (() => void) | null) {
    return this.then().finally(onfinally);
  }
}

function createLocalSupabasePolyfill(): SupabaseClient {
  const noopChannel = {
    on() { return noopChannel; },
    subscribe(cb?: (status: string) => void) { cb?.('SUBSCRIBED'); return noopChannel; },
    unsubscribe() { return Promise.resolve('ok'); },
  };
  const polyfill = {
    from(table: string) {
      return new LocalQueryBuilder(table);
    },
    rpc(_fn: string, _args?: Record<string, unknown>) {
      return Promise.resolve({ data: null, error: null, count: null, status: 200, statusText: 'OK' });
    },
    channel(_name: string) {
      return noopChannel;
    },
    removeChannel() {
      return Promise.resolve('ok');
    },
    removeAllChannels() {
      return Promise.resolve([]);
    },
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      getUser: () => Promise.resolve({ data: { user: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    storage: {
      from: (_bucket: string) => ({
        upload: async () => ({ data: null, error: { message: 'Local mode: configure VITE_SUPABASE_URL for cloud bucket upload' } }),
        download: async () => ({ data: null, error: { message: 'Local mode' } }),
        getPublicUrl: (p: string) => ({ data: { publicUrl: p } }),
        list: async () => ({ data: [], error: null }),
        remove: async () => ({ data: [], error: null }),
      }),
    },
  };
  return polyfill as unknown as SupabaseClient;
}

export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey)
  : createLocalSupabasePolyfill();
