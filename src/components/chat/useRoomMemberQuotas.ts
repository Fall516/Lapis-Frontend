import { useEffect, useRef, useState } from 'react';
import { DEFAULT_CLAUDE_SUB_MODEL, type ApiConnection, type Role } from '../../stores/appStore.ts';
import { isClaudeOfficialModelId } from '../../utils/modelOwners.ts';
import { fetchRelayQuota } from '../../utils/relayQuotaClient.ts';
import { fetchSubQuota } from '../../utils/subQuotaClient.ts';
import { sortedBodyKey } from '../../utils/quotaClientCore.ts';
import { formatRoomApiQuota, formatRoomSubscriptionQuota, isGptSubscription } from './roomMemberQuotaFormat.ts';
import { conversationKeyFor } from '../../stores/chatStore.ts';

export { formatRoomApiQuota, formatRoomSubscriptionQuota } from './roomMemberQuotaFormat.ts';

export type RoomMemberQuotaRow = {
  roleId: string;
  name: string;
  color?: string;
  avatar?: string;
  channel: string;
  remaining: string;
  compactRemaining?: string;
  reset?: string;
  note?: string;
  warn?: boolean;
  loading?: boolean;
};

type SubscriptionTarget = {
  kind: 'subscription';
  channel: string;
  model: string;
  body: { baseUrl?: string; model: string; internalBridge: boolean; conversationKey?: string };
};

type ApiTarget = {
  kind: 'api';
  channel: string;
  billingMode: 'token' | 'request';
  body: { baseUrl: string; apiKey: string; model: string; billingMode: 'token' | 'request' };
};

type MissingTarget = {
  kind: 'missing';
  channel: string;
  reason: string;
};

type MemberTarget = SubscriptionTarget | ApiTarget | MissingTarget;

function resolveMemberTarget(
  role: Role,
  apiConnections: ApiConnection[],
  subscriptionService: { baseUrl?: string },
  roomId?: string,
): MemberTarget {
  if (role.transportMode === 'A') {
    const model = role.subModel || DEFAULT_CLAUDE_SUB_MODEL;
    return {
      kind: 'subscription',
      channel: isGptSubscription(model) ? 'GPT订阅' : isClaudeOfficialModelId(model) ? 'Claude订阅' : '内置订阅',
      model,
      // 内置订阅始终交给同源后端转发；Claude 的静态 IP 保险丝仍由服务端统一执行。
      body: { baseUrl: subscriptionService.baseUrl || undefined, model, internalBridge: true, ...(roomId ? { conversationKey: conversationKeyFor(role.id, roomId) } : {}) },
    };
  }

  const connection = apiConnections.find((item) => item.id === role.connectionId);
  if (!connection) return { kind: 'missing', channel: '未配置线路', reason: '这个角色还没有选择 API/订阅连接。' };

  const subscription = connection.kind === 'subscription' || /:8787(\/|$)/.test(connection.baseUrl || '');
  if (subscription) {
    const model = role.model || connection.model || DEFAULT_CLAUDE_SUB_MODEL;
    return {
      kind: 'subscription',
      channel: isGptSubscription(model) ? 'GPT订阅' : isClaudeOfficialModelId(model) ? 'Claude订阅' : `${connection.name || '订阅'}线路`,
      model,
      body: { baseUrl: connection.baseUrl || undefined, model, internalBridge: /:8787(\/|$)/.test(connection.baseUrl || ''), ...(roomId ? { conversationKey: conversationKeyFor(role.id, roomId) } : {}) },
    };
  }

  if (!connection.baseUrl || !connection.apiKey) {
    return { kind: 'missing', channel: connection.name || 'API线路', reason: '这条连接缺少地址或密钥，暂时不能查询余额。' };
  }
  return {
    kind: 'api',
    channel: connection.name ? `API · ${connection.name}` : 'API线路',
    billingMode: connection.billingMode === 'token' ? 'token' : 'request',
    body: {
      baseUrl: connection.baseUrl,
      apiKey: connection.apiKey,
      model: role.model || connection.model || '',
      billingMode: connection.billingMode === 'token' ? 'token' : 'request',
    },
  };
}

function loadingRow(role: Role, target: MemberTarget): RoomMemberQuotaRow {
  if (target.kind === 'missing') {
    return {
      roleId: role.id, name: role.name, color: role.color, avatar: role.avatar,
      channel: target.channel, remaining: '暂时无法查询', note: target.reason,
    };
  }
  return {
    roleId: role.id, name: role.name, color: role.color, avatar: role.avatar,
    channel: target.channel,
    remaining: '同步当前额度…',
    note: '正在核对这个群聊的当前读数；不会先展示上次打开时的旧快照。',
    loading: true,
  };
}

function targetFingerprint(role: Role, target: MemberTarget): string {
  if (target.kind === 'missing') return `${role.id}:missing:${target.channel}:${target.reason}`;
  return `${role.id}:${target.kind}:${sortedBodyKey(target.body)}`;
}

export function useRoomMemberQuotas(args: {
  enabled: boolean;
  roles: Role[];
  apiConnections: ApiConnection[];
  subscriptionService: { baseUrl?: string };
  showStreaming: boolean;
  roomId?: string;
}) {
  const { enabled, roles, apiConnections, subscriptionService, showStreaming, roomId } = args;
  const [rows, setRows] = useState<RoomMemberQuotaRow[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const displayedScopeRef = useRef('');

  useEffect(() => {
    if (!enabled) {
      displayedScopeRef.current = '';
      setRows([]);
      setRefreshing(false);
      return;
    }
    let cancelled = false;
    const targets = roles.map((role) => ({ role, target: resolveMemberTarget(role, apiConnections, subscriptionService, roomId) }));
    const scope = `${roomId || 'room'}|${targets.map(({ role, target }) => targetFingerprint(role, target)).join('|')}`;
    const sameDisplayedScope = displayedScopeRef.current === scope;
    displayedScopeRef.current = scope;
    setRows((currentRows) => targets.map(({ role, target }) => {
      const current = sameDisplayedScope ? currentRows.find((row) => row.roleId === role.id) : undefined;
      if (!current || target.kind === 'missing') return loadingRow(role, target);
      return {
        ...current,
        name: role.name,
        color: role.color,
        avatar: role.avatar,
        channel: target.channel,
        loading: true,
      };
    }));
    setRefreshing(targets.some(({ target }) => target.kind !== 'missing'));

    Promise.all(targets.map(async ({ role, target }): Promise<RoomMemberQuotaRow> => {
      const base = { roleId: role.id, name: role.name, color: role.color, avatar: role.avatar, channel: target.channel };
      if (target.kind === 'missing') return { ...base, remaining: '暂时无法查询', note: target.reason };
      try {
        const payload = target.kind === 'subscription'
          ? await fetchSubQuota(target.body)
          : await fetchRelayQuota(target.body);
        const display = target.kind === 'subscription'
          ? formatRoomSubscriptionQuota(payload, target.model)
          : formatRoomApiQuota(payload, target.billingMode);
        return { ...base, ...display };
      } catch {
        return {
          ...base,
          remaining: target.kind === 'subscription' ? '当前额度暂不可读' : '当前余额暂不可读',
          note: '实时查询暂时失败；为避免把旧快照误当成当前值，这里不展示历史数字，稍后可以点刷新重试。',
        };
      }
    })).then((nextRows) => {
      if (!cancelled) setRows(nextRows);
    }).finally(() => {
      if (!cancelled) setRefreshing(false);
    });

    return () => { cancelled = true; };
  }, [enabled, refreshTick, showStreaming, roles, apiConnections, subscriptionService, roomId]);

  return {
    rows,
    refreshing,
    refresh: () => setRefreshTick((value) => value + 1),
  };
}
