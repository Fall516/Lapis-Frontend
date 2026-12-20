import { useCallback, useEffect, useRef, useState } from 'react';
import { getCache, setCache, getCacheTimestamp } from './dataCache';

/**
 * 缓存优先、只手动刷新的页面数据 Hook（用户硬需求：所有页面别自动反复刷新）。
 *
 * 行为：
 *  - mount 时**先读缓存直接显示**（ttl=0 永不过期），界面瞬间出内容、不闪空。
 *  - **只有第一次完全没缓存**才自动拉一次网络；有缓存就只显示、**不自动刷新**。
 *  - 切页 / 切后台 / 关掉重开都保留（缓存在 localStorage，按角色命名空间）。
 *  - 想要最新数据 → 调 `refresh()`（绑到页面的"手动刷新"按钮）。
 *
 * 返回 updatedAt 可用于显示"上次更新时间"。setData 供页面本地乐观更新后写回缓存。
 */
export function useCachedData<T>(key: string, fetcher: () => Promise<T>, initial: T) {
  const [data, setDataState] = useState<T>(() => {
    const c = getCache<T>(key, 0);
    return c == null ? initial : c;
  });
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(() => getCacheTimestamp(key));
  const fetchingRef = useRef(false);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const refresh = useCallback(async () => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    setLoading(true);
    try {
      const fresh = await fetcherRef.current();
      setDataState(fresh);
      setCache(key, fresh);
      setUpdatedAt(Date.now());
    } finally {
      setLoading(false);
      fetchingRef.current = false;
    }
  }, [key]);

  // 本地更新后写回缓存（乐观更新用）：既改内存、也持久化，避免下次进来又回到旧缓存。
  const setData = useCallback(
    (next: T | ((prev: T) => T)) => {
      setDataState((prev) => {
        const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
        setCache(key, v);
        return v;
      });
    },
    [key],
  );

  // 只在"完全没缓存"时首拉一次；有缓存就不自动联网。
  useEffect(() => {
    if (getCache<T>(key, 0) == null) refresh();
    // 仅 mount 跑一次，刻意不依赖 refresh/key 以免重复触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { data, setData, loading, updatedAt, refresh };
}
