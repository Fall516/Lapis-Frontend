import { appKeyQuery, notifyLocked } from './appKey';
import { reportChatRequestDiagnostic } from './clientErrorReport';

type EventHandler = (data: any) => void | Promise<void>;

class WsClient {
  private ws: WebSocket | null = null;
  private roleAuthorityReady = false;
  private connectionGeneration = 0;
  private handlers = new Map<string, Set<EventHandler>>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = 1000;
  // 一六五批：退避上限 30秒→8秒。后端重启也就10秒上下，30秒的死窗口让用户以为"发不了了"；
  // 8秒封顶+回前台立即重连，最坏也就灰几秒。
  private maxReconnectDelay = 8000;
  private url: string;
  private backgroundHandshake: WebSocket | null = null;

  constructor() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.url = `${protocol}//${location.host}/ws`;
    // 一六五批·治"动不动发送键灰色显示连接中"：切后台时 iOS 会把 WebSocket 掐死，旧逻辑回前台后
    // 只能干等指数退避定时器(最长30秒)到点才重连——用户回来那半分钟发送键就是灰的。
    // 现在回前台/网络恢复的瞬间立刻清掉退避、马上重连，灰窗从"最长30秒"缩到"握手一个来回"。
    if (typeof document !== 'undefined') {
      const rememberHandshake = () => {
        if (this.ws?.readyState === WebSocket.CONNECTING) this.backgroundHandshake = this.ws;
      };
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) rememberHandshake();
        else this.reconnectNow();
      });
      window.addEventListener('pagehide', rememberHandshake);
      window.addEventListener('online', () => this.reconnectIfClosed());
      window.addEventListener('pageshow', () => this.reconnectNow());
    }
  }

  /** 立刻重连：清退避定时器、退避归零。已连着/正在新鲜握手时 connect() 内部自会跳过，不会造重复连接。 */
  private lastReconnectNowAt = 0;
  private reconnectNow(): void {
    // 二三四批·审计#3：500ms防抖——Android某些机型网络flap时 online/visibilitychange 连环fire，
    // 会把指数退避一次次打回1秒；合并连发调用，真正的"回前台立刻重连"体验不变。
    if (Date.now() - this.lastReconnectNowAt < 500) return;
    this.lastReconnectNowAt = Date.now();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectDelay = 1000;
    // A handshake suspended by the OS uses the old network path. Reopen it on
    // return immediately, instead of waiting for the eight-second watchdog.
    // Established streams and a fresh foreground handshake remain untouched.
    if (this.ws === this.backgroundHandshake && this.ws?.readyState === WebSocket.CONNECTING) {
      this.teardown(this.ws);
      this.ws = null;
    }
    this.backgroundHandshake = null;
    this.connect();
  }

  // ── 二三四批·审计#1 半开连接探活：客户端应用层心跳 ──
  // 服务端15秒ping客户端是WS协议层的，浏览器JS看不见也帮不了反方向：服务器死而没发FIN(掐网/NAT超时/OOM卡死)
  // 时本地 readyState 仍是 OPEN，消息会被静默塞进死socket=黑洞。现在客户端每25秒发一个应用层 {type:'ping'}，
  // 服务器回 {type:'pong'}(任何入站消息都算活)；60秒没动静就拆掉重连，"发出去没人收"的窗口从无限缩到一分钟。
  private lastInboundAt = 0;
  private inboundSequence = 0;
  private authorityFrameTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private ensureHeartbeat(): void {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      if (this.lastInboundAt && Date.now() - this.lastInboundAt > 60000) {
        // 一分钟没有任何入站(含pong)=半开死链，拆掉走正常重连
        const dead = this.ws;
        this.teardown(dead);
        this.ws = null;
        this.emit('connection_status', { connected: false });
        this.scheduleReconnect();
        return;
      }
      try { this.ws.send(JSON.stringify({ type: 'ping' })); } catch { /* 发不出去交给上面的死链判定 */ }
    }, 25000);
  }

  private connectStartedAt = 0;

  connect(): void {
    // 已连接不再新建——否则 StrictMode 下快速两次 connect 会开出两条连接，
    // 后端往两条都广播，前端每个字收到两遍 → 输出重复。这里仍补发一次状态：
    // PWA 从后台恢复时可能底层 socket 还开着，但 Zustand 的 isConnected 已丢成 false，
    // 旧逻辑直接 return 后界面会永远显示“连接中”。
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.emit('connection_status', { connected: true });
      return;
    }
    // 正在连接：新鲜的(<8秒)不打扰；**卡住的必须拆掉重来**——iOS 切后台回来网络路径变了时，
    // 握手包可能石沉大海、onclose/onerror 永远不来，readyState 卡在 CONNECTING，
    // 旧逻辑一看"正在连"就不管 → 输入框永远显示"连接中"（2026-07-11 用户实测点名的 bug）。
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      if (Date.now() - this.connectStartedAt < 8000) return;
      this.teardown(this.ws);
      this.ws = null;
    }

    // CLOSING/CLOSED 的旧 socket 也先安静摘掉回调。否则用户恰好在旧连接收尾时主动重连，
    // 旧 socket 迟到的 onclose/onerror 会把新连接重新标成断线，甚至误关新 socket。
    if (this.ws) {
      this.teardown(this.ws);
      this.ws = null;
    }

    this.connectStartedAt = Date.now();
    // 设备访问锁（二〇一批）：上锁后 WS 也要钥匙——连接串带 ?appkey=（没填钥匙/没上锁=原样连接）
    this.connectionGeneration++;
    this.ws = new WebSocket(`${this.url}${appKeyQuery()}`);
    // 握手看门狗：8秒还在 CONNECTING 就判死，拆掉走正常重连节奏（防卡死也防风暴）。
    const sock = this.ws;
    setTimeout(() => {
      if (this.ws === sock && sock.readyState === WebSocket.CONNECTING) {
        this.teardown(sock);
        this.ws = null;
        this.emit('connection_status', { connected: false });
        this.scheduleReconnect();
      }
    }, 8000);

    sock.onopen = () => {
      if (this.ws !== sock) return;
      this.roleAuthorityReady = false;
      this.reconnectDelay = 1000;
      this.lastInboundAt = Date.now(); // 二三四批：心跳基准从连上算起
      this.ensureHeartbeat();
      this.emit('connection_status', { connected: true });
      // OPEN only confirms transport. A lost initial authority frame must not
      // leave the composer waiting forever while pongs keep the socket alive.
      // Stop this timer on frame arrival, BEFORE durable local reconciliation:
      // slow storage is not permission to interrupt a purge or send a model turn.
      this.authorityFrameTimer = setTimeout(() => {
        this.authorityFrameTimer = null;
        if (this.ws === sock && !this.roleAuthorityReady) this.retryRoleAuthority();
      }, 4000);
    };

    // 重连快照的处理包含本地异步读写；后续增量必须等快照落槽，不能越过它。
    // 队列只属于这只socket，旧连接的迟到帧永远不能回灌新连接。
    let inboundBarrier: Promise<void> | undefined;
    sock.onmessage = (e) => {
      if (this.ws !== sock) return;
      this.lastInboundAt = Date.now(); // 二三四批：任何入站都算"链路活着"
      this.inboundSequence++;
      try {
        const data = JSON.parse(e.data);
        if (data.type === 'connected' || data.type === 'role_session_authority') {
          this.roleAuthorityReady = false;
          if (this.authorityFrameTimer) clearTimeout(this.authorityFrameTimer);
          this.authorityFrameTimer = null;
        }
        if (data.type === 'pong') return; // 心跳回包不进业务分发
        const deliver = () => {
          if (this.ws !== sock) return;
          const settled = this.emit(data.type, data);
          if (data.type === 'connected' || data.type === 'role_session_authority') return settled;
        };
        if (inboundBarrier) inboundBarrier = inboundBarrier.then(deliver);
        else inboundBarrier = deliver();
        const current = inboundBarrier;
        if (current) void current.finally(() => { if (inboundBarrier === current) inboundBarrier = undefined; });
      } catch { /* skip */ }
    };

    sock.onclose = (ev) => {
      if (this.ws !== sock) return;
      this.teardown(sock);
      this.ws = null;
      this.emit('connection_status', { connected: false });
      // 4401=服务器上了设备访问锁而这台设备没钥匙：弹指路横幅，重连节奏放最慢（填上钥匙那次重连就通了）
      if (ev?.code === 4401) { notifyLocked(); this.reconnectDelay = this.maxReconnectDelay; }
      this.scheduleReconnect();
    };

    sock.onerror = () => {
      if (this.ws === sock) sock.close();
    };
  }

  /** 用户已经点了发送但当前还在重连时，立即再催一次连接；消息由上层 outbox 保管。 */
  ensureConnected(): void {
    this.reconnectNow();
  }

  /** Explicit transport retry: never clears drafts, pending replies or role authority. */
  retryConnection(): void {
    this.reconnectNow();
    this.reconnectIfClosed();
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxReconnectDelay);
    }, this.reconnectDelay);
  }

  send(data: any): boolean {
    if (['send_message', 'group_message', 'new_session'].includes(data?.type) && !this.roleAuthorityReady) return false;
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(data));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  // 只有聊天存储已核验权威帧并完成本地消除，才可发送模型动作。
  setRoleAuthorityReady(ready: boolean): void {
    this.roleAuthorityReady = ready === true;
    this.roleAuthorityFailed = false;
    if (this.authorityRetryTimer) clearTimeout(this.authorityRetryTimer);
    this.authorityRetryTimer = null;
    if (ready) this.authorityRetryAttempts = 0;
  }
  private roleAuthorityFailed = false;
  private authorityRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private authorityRetryAttempts = 0;

  // 只在本地权威核验明确失败后重取原握手；仍在清理时不拆连接，也不放开模型发送闸。
  // 同一次恢复最多三次。成功/主动断开撤销定时器，旧socket不能驱动新连接重试。
  retryRoleAuthority(): void {
    if (this.roleAuthorityReady || !this.ws) return;
    this.roleAuthorityFailed = true;
    if (this.authorityRetryTimer || this.authorityRetryAttempts >= 3) return;
    const socket = this.ws;
    const delay = [1000, 3000, 8000][this.authorityRetryAttempts++];
    this.authorityRetryTimer = setTimeout(() => {
      this.authorityRetryTimer = null;
      if (this.ws === socket && this.roleAuthorityFailed && !this.roleAuthorityReady) this.forceReconnect();
    }, delay);
  }
  get connectionEpoch(): number { return this.connectionGeneration; }

  sendMessage(text: string, images?: string[], connection?: unknown, aiId?: string, clientRequestId?: string): boolean {
    // connection 存在 = 走 B（中转站）那条路；不传则后端默认走name(A)。
    // aiId = 这条流属于哪个角色，后端会把它打进事件里，前端据此归到对应会话槽(支持多角色并行流)。
    return this.send({ type: 'send_message', text, images, connection, aiId, clientRequestId });
  }

  // 群聊/单聊B路：把"整理好的完整对话"无状态发给某角色。aiId/roomId 让后端给事件打来源标签。
  sendGroupTurn(payload: { connection: unknown; systemPrompt?: string; minecraftSidecarSystemPrompt?: string; messages: unknown[]; aiId?: string; roomId?: string | null; conversationKey?: string; clientRequestId?: string; purpose?: string; roundPolicy?: 'single' | 'multi'; expectedVision?: boolean; rotateAfter?: number; rotateTokens?: number; rotationEnabled?: boolean; coldMins?: number; coldTokens?: number; rotationSettingsRevision?: number; rotationProfile?: 'normal' | 'light' | 'game'; minecraftRotationProfile?: { enabled: boolean; after: number; tokens: number; coldMins: number; coldTokens: number; revision: number }; coldContinuation?: string; rotationCheckpointPermit?: string; showThinking?: boolean; usageParts?: { rawUserChars?: number; dynamicMemoryChars?: number; otherTailChars?: number; worldbookChars?: number; personaChars?: number; continuityChars?: number; stateChars?: number; rulesChars?: number; deferredChars?: number; frontLightSavedChars?: number; composition?: import('../../shared/promptComposition.mjs').PromptComposition; recallHint?: number; linkSight?: number; ambientMemoryFrame?: import('./ambientMemorySourceFrame').AmbientMemorySourceFrame; chatSurface?: 'private-chat' | 'private-game-assistant' | 'group-chat' | 'group-game-assistant'; quotaMode?: 'normal' | 'light' } }): boolean {
    return this.send({ type: 'group_message', ...payload });
  }

  // 定向打断：connId = 要打断的那条连接(角色连接id / 群成员provider id)。不传则后端打断当前活跃的那条(兜底/老A路)。
  interrupt(connId?: string): void {
    this.send({ type: 'interrupt', connId });
  }

  newSession(opts?: {
    ombreSave?: boolean; ombreRead?: boolean; boardSave?: boolean; boardRead?: boolean;
    requestId?: string; aiId?: string; sourceConversationKey?: string; targetConversationKey?: string; targetEpoch?: number;
    summaryRequested?: boolean;
  }): boolean {
    return this.send({ type: 'new_session', ...opts });
  }

  // 清空所有事件监听器（init 重入时先清，避免重复注册导致同一消息被处理多遍 → 输出结巴）。
  clearHandlers(): void {
    this.handlers.clear();
  }

  on(type: string, handler: EventHandler): () => void {
    if (!this.handlers.has(type)) {
      this.handlers.set(type, new Set());
    }
    this.handlers.get(type)!.add(handler);
    return () => this.handlers.get(type)?.delete(handler);
  }

  private emit(type: string, data: any): Promise<void> {
    const pending: Promise<void>[] = [];
    const report = (error: unknown) => {
      if (type === 'claude_event' && typeof reportChatRequestDiagnostic === 'function') {
        reportChatRequestDiagnostic({ stage: 'handler-error', reason: 'handler-exception', via: 'ws',
          channel: data?.channel, requestId: data?.event?.requestId || data?.requestId, cid: data?.event?.cid || data?.cid });
      }
      console.error(`[ws] ${type} 处理异常（恢复链继续）`, error);
    };
    const run = (handler: EventHandler, payload: any) => {
      try {
        const result = handler(payload);
        if (result) pending.push(Promise.resolve(result).catch(report));
      }
      catch (error) {
        // 业务处理器异常不能被 onmessage 外层静默吞掉；保住其它监听器和后续WS事件，
        // pending/HTTP完成箱会继续把同requestId找回来。日志只记类型与错误，不打印聊天正文。
        report(error);
      }
    };
    this.handlers.get(type)?.forEach((handler) => run(handler, data));
    this.handlers.get('*')?.forEach((handler) => run(handler, { type, ...data }));
    return Promise.all(pending).then(() => {});
  }

  disconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) this.teardown(this.ws);
    this.ws = null;
    this.emit('connection_status', { connected: false });
  }

  // 安静拆掉一个 socket：摘掉回调再 close，不触发它自己的 onclose 重连链。
  private teardown(sock: WebSocket): void {
    if (this.authorityFrameTimer) clearTimeout(this.authorityFrameTimer);
    this.authorityFrameTimer = null;
    if (this.fgProbeTimer) clearTimeout(this.fgProbeTimer);
    this.fgProbeTimer = null;
    if (this.authorityRetryTimer) clearTimeout(this.authorityRetryTimer);
    this.authorityRetryTimer = null;
    sock.onclose = null;
    sock.onerror = null;
    sock.onopen = null;
    sock.onmessage = null;
    try { sock.close(); } catch { /* CONNECTING 状态 close 可能抛，无所谓 */ }
  }

  private forceReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.teardown(this.ws);
      this.ws = null;
    }
    this.reconnectDelay = 1000;
    this.emit('connection_status', { connected: false });
    this.connect();
  }

  private fgProbeTimer: ReturnType<typeof setTimeout> | null = null;
  // 二六四批·"秒现"：由 chatStore 注入"当前有没有在等的回复"，有就把回前台探活判死窗口收紧到 ~0.9 秒，
  // 让那条后台已生成好的回复更快被重连认领回来(平时不折腾用 2.5 秒)。不引 chatStore 防循环依赖。
  private pendingChecker: (() => boolean) | null = null;
  setPendingChecker(fn: () => boolean): void { this.pendingChecker = fn; }

  // 二六三批·根治"切后台回来等半天看不到回复"：
  // iOS 回前台常见"半开死链"——readyState 仍是 OPEN，实则服务器那半段已断。服务器把后台已生成完的回复
  // 只放在【重连的 connected 握手帧】里发(index.ts lastCompleted/streamBuffer)，不重连就永远收不到；
  // 旧逻辑一看 OPEN 就不动，只能干等 25~60 秒应用层心跳判死才重连=用户说的"等半天"。
  // 现在回前台时对 OPEN 的 socket 主动 ping 探活：1秒内没有任何入站(含pong)就判死立刻重连，
  // 把"看到后台回复"从最长一分钟缩到 1~2 秒内。真活着(收到pong)就不动，绝不打断在途流式。
  private probeLiveness(): void {
    const sock = this.ws;
    if (!sock || sock.readyState !== WebSocket.OPEN) return;
    // Coalesce pageshow/visibility/focus bursts without extending a dead socket's deadline.
    if (this.fgProbeTimer) return;
    const before = this.inboundSequence;
    try { sock.send(JSON.stringify({ type: 'ping' })); }
    catch { this.teardown(sock); this.ws = null; this.emit('connection_status', { connected: false }); this.forceReconnect(); return; }
    // 有在等的回复→0.9秒收紧(切后台回来秒看到)；平时2.5秒不折腾。在途流式的字/pong都会推进 lastInboundAt→不误杀。
    let pending = false;
    try { pending = !!this.pendingChecker?.(); } catch { pending = false; }
    // 九一三批·治"每次回前端都连接恢复中很久"：平时判死窗从 2.5s 收到 1s——真活着的连接 pong 在几十毫秒内
    // 就回来，1s 只影响"半开死链"被更快判死重连，不误杀健康连接(入站字/pong 都会推进 lastInboundAt)。
    const probeWindow = pending ? 900 : 1000;
    if (this.fgProbeTimer) clearTimeout(this.fgProbeTimer);
    this.fgProbeTimer = setTimeout(() => {
      this.fgProbeTimer = null;
      // 探测期间没有任何入站(pong也算) = 半开死链，拆掉立刻重连拉回复；否则说明活着，什么都不做。
      if (this.ws === sock && this.inboundSequence === before && document.visibilityState === 'visible') {
        this.teardown(sock);
        this.ws = null;
        this.emit('connection_status', { connected: false });
        this.forceReconnect();
      }
    }, probeWindow);
  }

  private reconnectIfClosed(): void {
    // 切后台/切页面回来时，浏览器可能只是暂停了事件循环，WebSocket 仍然活着。
    // 这时强制 close 会把正在流式生成的回复打断，前端只剩"正在思考"。
    // 但 iOS 回前台的 OPEN 十有八九是半开死链。
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (this.roleAuthorityFailed) {
        // 用户再次返回/网络恢复可以再核验一次有界握手；普通出箱节拍不能重置失败次数。
        if (this.authorityRetryAttempts >= 3 && !this.authorityRetryTimer) this.authorityRetryAttempts = 0;
        this.retryRoleAuthority();
        return;
      }
      // 回前台即使有待回复也先做短探活：直接强拆会在尚未收到 ACK 时制造 404
      // 状态探针和“请求未到服务器”假象。只有 0.9 秒内完全没有入站才重连，
      // 仍通过同一连接/同一 requestId 接收完成箱，不创建第二条模型请求。
      this.probeLiveness(); return;
    }
    // CONNECTING：新鲜的等它握完手；超过8秒=卡死（网络路径变了），强拆重连。
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING && Date.now() - this.connectStartedAt < 8000) return;
    this.forceReconnect();
  }

  initVisibilityHandler(): void {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.reconnectIfClosed();
      }
    });

    const wake = () => {
      if (document.visibilityState === 'visible') {
        this.reconnectNow();
        this.reconnectIfClosed();
      }
    };
    window.addEventListener('pageshow', wake);
    window.addEventListener('focus', wake);
    document.addEventListener('resume', wake);
  }
}

export const wsClient = new WsClient();
wsClient.initVisibilityHandler();
