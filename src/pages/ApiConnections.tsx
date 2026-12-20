import { useMemo, useState } from 'react';
import { Link2, Plus, Trash2, Check, Pencil, Eye, EyeOff, Save, Star, RefreshCw, Mic } from 'lucide-react';
import { SubPageHeader } from '../components/SubPageHeader';
import { SearchField } from '../components/SearchField';
import { Expl } from '../components/Expl';
import { DragList } from '../components/DragList';
import { useAppStore, type ApiConnection } from '../stores/appStore';
import { useSaveFlash } from '../utils/useSaveFlash';
import { platformTag } from '../utils/modelOwners';
import { groupModels, parseModelId } from '../utils/modelGrouping';
import { ensureCacheProbe } from '../utils/cacheProbe';

type Draft = Omit<ApiConnection, 'id'> & { id?: string };

const EMPTY_DRAFT: Draft = {
  name: '',
  baseUrl: '',
  apiKey: '',
  model: '',
  kind: 'api',
  billingMode: 'request',
};
const BRIDGE_DEFAULT_URL = 'http://127.0.0.1:8787/v1';

// 六二〇批·转写自检：生成约0.35秒 16kHz 单声道 440Hz“哔”声的 WAV（约11KB），
// 发给 /api/relay-transcribe——与真实录音走完全相同的服务端代理与限制；
// HTTP 200（哪怕没识别出字）即证明这条连接能做语音转写。费用按秒计，忽略不计。
function buildProbeWav(): Blob {
  const sampleRate = 16000;
  const total = Math.floor(sampleRate * 0.35);
  const buffer = new ArrayBuffer(44 + total * 2);
  const view = new DataView(buffer);
  const writeAscii = (offset: number, textValue: string) => {
    for (let i = 0; i < textValue.length; i += 1) view.setUint8(offset + i, textValue.charCodeAt(i));
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + total * 2, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, total * 2, true);
  for (let i = 0; i < total; i += 1) {
    const fade = Math.min(1, i / 320, (total - i) / 320);
    const sample = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.28 * fade;
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export function ApiConnections() {
  const connections = useAppStore((s) => s.apiConnections);
  const addApiConnection = useAppStore((s) => s.addApiConnection);
  const updateApiConnection = useAppStore((s) => s.updateApiConnection);
  const deleteApiConnection = useAppStore((s) => s.deleteApiConnection);
  const setDefaultApiConnection = useAppStore((s) => s.setDefaultApiConnection);
  const reorderApiConnections = useAppStore((s) => s.reorderApiConnections);

  const [view, setView] = useState<'list' | 'edit'>('list');
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [showKey, setShowKey] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const { saved, flash, savedClass } = useSaveFlash();
  // 六二〇批：聊天框麦克风工作方式（全局本机偏好）+ 编辑页转写自检状态。
  const voiceInputMode = useAppStore((s) => s.voiceInputMode ?? 'auto');
  const setVoiceInputMode = useAppStore((s) => s.setVoiceInputMode);
  const [speechTest, setSpeechTest] = useState<{ status: 'testing' | 'ok' | 'fail'; message: string } | null>(null);

  const testSpeechTranscription = async () => {
    const baseUrl = draft.baseUrl.trim().replace(/\/+$/, '');
    const apiKey = draft.apiKey.trim();
    // 一〇七〇批：地址密钥没填全 → 测服务器内置免费转写线（不带 x-stt-* 头）；填全了 → 测这条连接本身。
    const usingFreeLine = !baseUrl || !apiKey;
    setSpeechTest({ status: 'testing', message: usingFreeLine ? '地址密钥没填全，正在测服务器内置的免费转写线…' : '正在发一小段测试音…' });
    try {
      const headers: Record<string, string> = { 'Content-Type': 'audio/wav' };
      if (!usingFreeLine) {
        headers['x-stt-base-url'] = baseUrl;
        headers['x-stt-api-key'] = apiKey;
        headers['x-stt-model'] = (draft.speechModel || '').trim() || 'whisper-1';
        headers['x-stt-mode'] = 'test';
      }
      const response = await fetch('/api/relay-transcribe', {
        method: 'POST',
        headers,
        body: buildProbeWav(),
        signal: AbortSignal.timeout(30_000),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
      setSpeechTest({ status: 'ok', message: usingFreeLine
        ? '内置免费转写线可用 ✓ 不配API连接语音也能直接用；这里填好地址密钥则优先走你自己的连接'
        : '这条连接可以做语音转写 ✓（测试音不含人声，识别结果为空属正常）' });
    } catch (error: any) {
      const message = error?.name === 'TimeoutError'
        ? '测试超时：中转站响应太慢或不支持这个语音模型'
        : String(error?.message || error).slice(0, 140);
      setSpeechTest({ status: 'fail', message: usingFreeLine
        ? `内置免费线暂时不可用：${message}。可稍后再试，或填好上面的地址密钥用你自己的连接`
        : `暂时不可用：${message}。可把语音模型名换成中转站支持的（看它的文档/客服），或换一条连接再测；这条连接坏了语音也能用，会自动落到内置免费线` });
    }
  };

  // 拉取中转站可用模型，避免手填出错
  const [models, setModels] = useState<string[]>([]);
  const [modelOwners, setModelOwners] = useState<Record<string, string>>({}); // 桥接模型的平台归属(codex/claude/gemini/agy)
  const [modelFilter, setModelFilter] = useState('');
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  // 一〇二六：按厂商分组、版本新→旧、基础版在前变体紧随；owned_by 只兜底认厂商（中转站不可靠）
  const groupedModels = useMemo(
    () => groupModels(models.map((id) => ({ id, owner: modelOwners[id] }))),
    [models, modelOwners],
  );

  const fetchModels = async () => {
    setModelsError(null);
    if (!draft.baseUrl.trim() || !draft.apiKey.trim()) {
      setModelsError('请先填好上面的接口地址和密钥');
      return;
    }
    setLoadingModels(true);
    setModels([]);
    try {
      const resp = await fetch('/api/relay-models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: draft.baseUrl.trim().replace(/\/+$/, ''), apiKey: draft.apiKey.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) { setModelsError(data?.error || `HTTP ${resp.status}`); return; }
      const list: string[] = data?.models || [];
      if (list.length === 0) { setModelsError('这个中转站没返回模型列表，可能要手动填'); return; }
      setModels(list);
      setModelOwners(data?.owners && typeof data.owners === 'object' ? data.owners : {});
    } catch (e: any) {
      setModelsError(e?.message || '拉取失败');
    } finally {
      setLoadingModels(false);
    }
  };

  const resetModelPicker = () => { setModels([]); setModelFilter(''); setModelsError(null); setLoadingModels(false); };

  const openNew = (kind: 'subscription' | 'api' = 'api') => {
    setDraft({ ...EMPTY_DRAFT, kind, baseUrl: kind === 'subscription' ? BRIDGE_DEFAULT_URL : '' });
    setShowKey(false);
    resetModelPicker();
    setSpeechTest(null);
    setView('edit');
  };

  const openEdit = (c: ApiConnection) => {
    setDraft({ ...c, billingMode: c.kind === 'subscription' ? undefined : (c.billingMode === 'token' ? 'token' : 'request') });
    setShowKey(false);
    resetModelPicker();
    setSpeechTest(null);
    setView('edit');
  };

  const canSave = draft.name.trim() && draft.baseUrl.trim() && draft.apiKey.trim() && draft.model.trim();

  const handleSave = () => {
    if (!canSave) return;
    const payload: Omit<ApiConnection, 'id'> = {
      name: draft.name.trim(),
      baseUrl: draft.baseUrl.trim().replace(/\/+$/, ''),
      apiKey: draft.apiKey.trim(),
      model: draft.model.trim(),
      speechModel: draft.kind === 'subscription' ? '' : (draft.speechModel || '').trim(),
      kind: draft.kind || 'api',
      billingMode: draft.kind === 'subscription' ? undefined : (draft.billingMode === 'token' ? 'token' : 'request'),
      anthropicCache: draft.kind !== 'subscription' && draft.billingMode === 'token' ? draft.anthropicCache !== false : false,
    };
    if (draft.id) updateApiConnection(draft.id, payload);
    else addApiConnection(payload);
    // 勾了缓存断点就立刻后台探一次这家支不支持→下次聊天就能确认后开打(省得等到聊时才探)。
    if (payload.billingMode === 'token' && payload.anthropicCache && payload.baseUrl && payload.apiKey && payload.model) {
      ensureCacheProbe({ baseUrl: payload.baseUrl, apiKey: payload.apiKey, model: payload.model });
    }
    flash();
    // 停留一下让"已保存 ✓"变色可见，再跳回列表
    setTimeout(() => setView('list'), 700);
  };

  const field = (label: string, node: React.ReactNode, hint?: string) => (
    <div className="space-y-1.5">
      <div className="text-[11px] text-brown-light/45 tracking-wide">{label}</div>
      {node}
      {hint && <Expl label="查看填写说明" text={hint} />}
    </div>
  );

  const inputClass =
    'w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3.5 py-2.5 text-sm text-brown border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40 transition-colors';

  // ---------- 编辑/新建 ----------
  if (view === 'edit') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-5">
        <SubPageHeader title={`${draft.id ? '编辑' : '新建'}${draft.kind === 'subscription' ? '订阅连接' : 'API 连接'}`} icon={<Link2 size={18} className="text-accent/50" />} />

        <div className="page-card space-y-5" style={{ borderRadius: '1.25rem' }}>
          {field('名称', (
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="给这个连接起个名字，如 gemini"
              className={inputClass}
            />
          ))}

          {field('模型平台', (
            <div className="w-full rounded-xl px-3.5 py-2.5 text-sm text-brown bg-accent/8 border border-accent/15">
              自定义 (OpenAI 协议)
            </div>
          ), '中转站基本都是 OpenAI 协议，保持这个即可')}

          {field('API 接口地址', (
            <input
              value={draft.baseUrl}
              onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
              placeholder="https://xxx.com/v1"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className={`${inputClass} font-mono text-[13px]`}
            />
          ), '中转站给你的网址，通常以 /v1 结尾')}

          {field('API 密钥', (
            <div className="relative">
              <input
                value={draft.apiKey}
                onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                placeholder="sk-..."
                type={showKey ? 'text' : 'password'}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className={`${inputClass} font-mono text-[13px] pr-11`}
              />
              <button
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-brown-light/35 hover:text-brown transition-colors"
              >
                {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          ), '中转站给你的钥匙，注册后能拿到')}

          {field('模型', (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  value={draft.model}
                  onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                  placeholder="点右边「拉取模型」自动获取，或手填"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className={`${inputClass} font-mono text-[13px] flex-1`}
                />
                {/* 一〇二六：按模型名认厂商（不是叠[方括号]前缀），渠道前缀剥成可读小字 */}
                {draft.model && parseModelId(draft.model).vendor !== 'other' && (
                  <span className="self-center text-[11px] text-brown-light/55 shrink-0">{parseModelId(draft.model).vendorLabel}</span>
                )}
                <button
                  onClick={fetchModels}
                  disabled={loadingModels}
                  className="shrink-0 px-3 rounded-xl bg-accent/12 text-accent text-[12px] font-medium flex items-center gap-1.5 active:scale-95 transition-transform disabled:opacity-50"
                >
                  <RefreshCw size={13} className={loadingModels ? 'animate-spin' : ''} />
                  {loadingModels ? '拉取中' : '拉取模型'}
                </button>
              </div>
              {/* 输入框里存的是发请求用的原始id；下面一行给用户看干净名+渠道，不再拼成「Relay[channel]…」 */}
              {draft.model && (() => { const p = parseModelId(draft.model); return (
                <div className="text-[10px] text-brown-light/45 leading-snug">
                  显示为：{p.displayName}{p.channelTag ? ` · 渠道 ${p.channelTag}` : ''}{p.hints.length ? ` · ${p.hints.join(' · ')}` : ''}
                </div>); })()}

              {modelsError && (
                <div className="text-[11px] text-rose-warm/80 leading-relaxed">{modelsError}</div>
              )}

              {models.length > 0 && (
                <div className="rounded-xl border border-cream-dark/25 dark:border-accent/10 overflow-hidden">
                  <div className="p-2 border-b border-cream-dark/20 dark:border-accent/10 bg-cream-dark/15 dark:bg-[#1c1a17]">
                    <SearchField
                      size="sm"
                      value={modelFilter}
                      onChange={(e) => setModelFilter(e.target.value)}
                      placeholder={`搜索 ${models.length} 个模型…`}
                      autoCapitalize="none"
                      spellCheck={false}
                      onClear={() => setModelFilter('')}
                      clearLabel="清空模型搜索"
                    />
                  </div>
                  <div className="max-h-52 overflow-y-auto">
                    {groupedModels.map((g) => {
                      const items = g.items.filter((p) => !modelFilter || p.searchText.includes(modelFilter.toLowerCase()));
                      if (items.length === 0) return null;
                      return (
                        <div key={g.vendor}>
                          <div className="px-3 pt-2 pb-1 text-[10px] text-brown-light/45 border-b border-cream-dark/10 dark:border-accent/5 flex items-baseline gap-1.5">
                            <span className="shrink-0">{g.vendorLabel}</span>
                            {g.vendorNote && <span className="min-w-0 text-[10px] text-brown-light/30 truncate" title={g.vendorNote}>{g.vendorNote}</span>}
                          </div>
                          {items.map((p) => (
                            <button
                              key={p.id}
                              onClick={() => setDraft({ ...draft, model: p.id })}
                              title={p.id}
                              className={`w-full text-left px-3 py-2 text-[12px] flex items-center justify-between gap-2 border-b border-cream-dark/10 dark:border-accent/5 last:border-0 ${draft.model === p.id ? 'bg-accent/10 text-accent' : 'text-brown hover:bg-cream-dark/20 dark:hover:bg-[#252220]'}`}
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate">{p.displayName}</span>
                                {(p.channelTag || p.hints.length > 0) && (
                                  <span className="block text-[10px] text-brown-light/40 leading-snug truncate">
                                    {[p.channelTag ? `渠道 ${p.channelTag}` : '', ...p.hints].filter(Boolean).join(' · ')}
                                  </span>
                                )}
                                <span className="block text-[10px] font-mono text-brown-light/30 truncate">{p.id}</span>
                              </span>
                              {draft.model === p.id && <Check size={13} className="shrink-0" />}
                            </button>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ), '先填好上面的地址和密钥，再点「拉取模型」从这个中转站选；点选即填入，不会填错符号')}

          {draft.kind !== 'subscription' && field('PWA语音转文字模型（可选）', (
            <div className="space-y-2">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Mic size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brown-light/35" />
                  <input
                    value={draft.speechModel || ''}
                    onChange={(e) => setDraft({ ...draft, speechModel: e.target.value })}
                    placeholder="whisper-1"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    className={`${inputClass} font-mono text-[13px] pl-9`}
                  />
                </div>
                <button
                  onClick={testSpeechTranscription}
                  disabled={speechTest?.status === 'testing'}
                  className="shrink-0 px-3 rounded-xl bg-accent/12 text-accent text-[12px] font-medium flex items-center gap-1.5 active:scale-95 transition-transform disabled:opacity-50"
                >
                  {speechTest?.status === 'testing' ? <RefreshCw size={13} className="animate-spin" /> : <Mic size={13} />}
                  {speechTest?.status === 'testing' ? '测试中' : '测一下转写'}
                </button>
              </div>
              {speechTest && speechTest.status !== 'testing' && (
                <div className={`text-[11px] leading-relaxed ${speechTest.status === 'ok' ? 'text-mint' : 'text-rose-warm/80'}`}>{speechTest.message}</div>
              )}
            </div>
          ), '聊天框麦克风录的音，用当前聊天的API连接转成文字（订阅聊天则用默认API连接）。留空默认 whisper-1；中转站给了别的语音模型名就填在这里。点「测一下转写」发一段0.4秒的测试音验证这条连接能不能转写（费用忽略不计）。这条连接欠费或出错时语音不会断：会自动落到服务器内置的免费转写线（硅基流动 SenseVoice，计价0元）。文字只进输入框，不会自动发送。')}
        </div>

        {draft.kind !== 'subscription' && (
          <div className="space-y-2 rounded-2xl border border-cream-dark/25 dark:border-accent/12 px-3.5 py-3">
            <div className="text-[12px] text-brown">计费方式（决定省额策略）</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, billingMode: 'request', anthropicCache: false }))}
                className={`rounded-xl border px-2.5 py-2 text-left transition-colors ${draft.billingMode !== 'token' ? 'border-accent/45 bg-accent/10 text-accent' : 'border-cream-dark/25 text-brown-light/55'}`}
              >
                <div className="text-[11px] font-medium">按次固定价</div>
                <div className="mt-0.5 text-[9px] opacity-70">质量优先，不做 token 省额</div>
              </button>
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, billingMode: 'token', anthropicCache: d.anthropicCache !== false }))}
                className={`rounded-xl border px-2.5 py-2 text-left transition-colors ${draft.billingMode === 'token' ? 'border-accent/45 bg-accent/10 text-accent' : 'border-cream-dark/25 text-brown-light/55'}`}
              >
                <div className="text-[11px] font-medium">按量 / token</div>
                <div className="mt-0.5 text-[9px] opacity-70">只省重复输入，不减回复质量</div>
              </button>
            </div>
            <Expl text="按次连接每次价格固定，默认保持完整质量，不探测缓存、不缩回复、不减少群聊轮次。按量连接才会对稳定前缀使用服务商支持的缓存断点；记忆、人设、发言顺序、漫游和小游戏回合数都不改变。旧连接未标计费方式时一律按“按次固定价”处理。" />
          </div>
        )}

        {/* 缓存断点只属于按量连接；按次固定价绝不探测，也不发送 cache_control。 */}
        {draft.kind !== 'subscription' && (
          <div className={`flex items-start gap-2.5 rounded-2xl border border-cream-dark/25 dark:border-accent/12 px-3.5 py-3 ${draft.billingMode === 'token' ? '' : 'opacity-45'}`}>
            <div className="flex-1 min-w-0">
              <div className="text-[12px] text-brown">缓存断点省钱（仅按量连接）</div>
              <div className="mt-0.5"><Expl text="只有选择“按量 / token”才会探测。确认中转站支持后，只给稳定的系统提示和历史前缀打缓存断点；不支持就不发送该字段。按次固定价模式下此功能硬关闭。" /></div>
            </div>
            <button disabled={draft.billingMode !== 'token'} onClick={() => setDraft((d) => ({ ...d, anthropicCache: d.anthropicCache === false ? true : false }))} className={`w-10 h-6 rounded-full relative transition-colors shrink-0 mt-0.5 ${draft.billingMode === 'token' && draft.anthropicCache !== false ? 'bg-accent' : 'bg-cream-dark'}`}>
              <div className={`w-4 h-4 rounded-full bg-white shadow-sm absolute top-1 transition-transform ${draft.anthropicCache !== false ? 'translate-x-5' : 'translate-x-1'}`} />
            </button>
          </div>
        )}

        <div className="flex gap-3">
          <button
            onClick={() => setView('list')}
            className="flex-1 py-3 rounded-2xl text-[13px] text-brown-light/55 border border-cream-dark/30 dark:border-accent/15 active:scale-[0.98] transition-transform"
          >
            取消
          </button>
          <button
            onClick={handleSave}
            disabled={!canSave}
            className={`flex-1 py-3 rounded-2xl text-[13px] font-medium bg-accent text-white flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[0.98] transition-all ${saved ? savedClass : ''}`}
          >
            {saved ? '已保存 ✓' : <><Save size={15} /> 保存</>}
          </button>
        </div>
      </div>
    );
  }

  // ---------- 列表 ----------
  const renderCard = (c: ApiConnection) => (
    <div key={c.id} className="page-card space-y-3" style={{ borderRadius: '1rem 1.5rem 1rem 1.5rem' }}>
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-accent/10 flex items-center justify-center shrink-0">
          <Link2 size={16} className="text-accent/55" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[14px] text-brown font-medium truncate">{platformTag(c.model) ? `${platformTag(c.model)}  ` : ''}{c.name}</span>
            {c.isDefault && (
              <span className="shrink-0 text-[9px] px-1.5 py-0.5 rounded-md bg-accent/15 text-accent font-medium">默认</span>
            )}
          </div>
          {/* 一〇二六：模型显示干净名+渠道小字，不再直接摆「[vertex逆次]gemini-…」原id；悬停可见原id */}
          {c.model && c.model.trim() !== c.name.trim() && (() => { const p = parseModelId(c.model); return (
            <div className="text-[11px] text-brown-light/40 truncate" title={c.model}>
              {p.displayName}{p.channelTag ? ` · 渠道 ${p.channelTag}` : ''}
            </div>); })()}
          {c.kind !== 'subscription' && (
            <>
              <div className="text-[10px] text-brown-light/40 mt-0.5">{c.billingMode === 'token' ? '按量 token · 稳定前缀省额' : '按次固定价 · 质量优先'}</div>
              <div className="text-[10px] text-brown-light/35 mt-0.5 flex items-center gap-1">
                <Mic size={10} /> PWA语音：{c.speechModel?.trim() || 'whisper-1'}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="text-[10px] text-brown-light/30 font-mono truncate">{c.baseUrl}</div>

      <div className="flex items-center gap-2 pt-1">
        {!c.isDefault && (
          <button
            onClick={() => setDefaultApiConnection(c.id)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cream-dark/20 dark:bg-[#252220] text-[11px] text-brown-light/60 active:scale-95 transition-transform"
          >
            <Star size={12} /> 设为默认
          </button>
        )}
        {c.isDefault && (
          <span className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-mint/10 text-[11px] text-mint">
            <Check size={12} /> 使用中
          </span>
        )}
        <button
          onClick={() => openEdit(c)}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cream-dark/20 dark:bg-[#252220] text-[11px] text-brown-light/60 active:scale-95 transition-transform"
        >
          <Pencil size={12} /> 编辑
        </button>
        <div className="ml-auto">
          {confirmDelete === c.id ? (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => { deleteApiConnection(c.id); setConfirmDelete(null); }}
                className="px-2.5 py-1.5 rounded-lg bg-rose-warm text-white text-[11px] font-medium"
              >
                删除
              </button>
              <button
                onClick={() => setConfirmDelete(null)}
                className="px-2.5 py-1.5 rounded-lg text-brown-light/45 text-[11px]"
              >
                取消
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmDelete(c.id)}
              className="p-1.5 rounded-lg text-brown-light/35 hover:text-rose-warm active:scale-95 transition-all"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  const subList = connections.filter((c) => c.kind === 'subscription');
  const apiList = connections.filter((c) => c.kind !== 'subscription');

  const section = (title: string, hint: string, kind: 'subscription' | 'api', list: ApiConnection[]) => (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between px-1">
        <div>
          <div className="text-[13px] text-brown font-medium">{title}</div>
          <Expl label="查看连接说明" text={hint} />
        </div>
        <button
          onClick={() => openNew(kind)}
          className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-full bg-accent text-white text-[12px] font-medium active:scale-95 transition-transform"
        >
          <Plus size={14} /> 新建
        </button>
      </div>
      {list.length === 0
        ? <div className="text-[11px] text-brown-light/30 px-1 py-2">还没有，点右上「新建」添加。</div>
        : (
          <>
            {list.length > 1 && <div className="text-[10px] text-brown-light/30 text-center -my-1">长按拖动可调整顺序</div>}
            <DragList items={list} keyOf={(c) => c.id} onReorder={(next) => reorderApiConnections(kind, next)} className="space-y-3" renderItem={(c) => renderCard(c)} />
          </>
        )}
    </div>
  );

  return (
    <div className="h-full overflow-y-auto p-5 space-y-6">
      <SubPageHeader title="连接" icon={<Link2 size={18} className="text-accent/50" />} />
      {section('订阅连接', '用 GPT/Gemini/Claude 订阅(走桥接，省 token)。地址默认已填好桥接，填密钥+拉模型即可。', 'subscription', subList)}
      {section('API 连接', '你的中转站(OpenAI 兼容)。填网址、钥匙、模型。', 'api', apiList)}
      {/* 六二〇批：聊天框麦克风的工作方式。默认「自动」最省心；网页听写旧设计保留可选，不删。 */}
      <div className="space-y-2.5">
        <div className="px-1">
          <div className="text-[13px] text-brown font-medium">聊天语音输入方式</div>
          <Expl label="查看语音输入说明" text="聊天框麦克风怎么工作。「自动」(推荐)：点一下直接录音，说完停约1.5秒自动结束，转成文字填回输入框——不会自动发送、不会走Claude订阅、也不占GPT订阅额度。转文字优先用上面的API连接；没配连接、或连接欠费出错，都会自动走服务器内置的免费转写线（硅基流动 SenseVoice，官方计价0元，密钥在服务器上不经过你的设备）——也就是说不配任何连接语音也能直接用。「网页听写」是浏览器自带听写（要连谷歌服务器，国内Chrome基本连不上；Edge或海外网络可选，好处是边说边出字）。「直接录音」=永远录音，不试听写。" />
        </div>
        <div className="page-card" style={{ borderRadius: '1.25rem' }}>
          <div className="flex rounded-xl overflow-hidden border border-cream-dark/25 dark:border-accent/12">
            {([['auto', '自动（推荐）'], ['recorder', '直接录音'], ['dictation', '网页听写']] as const).map(([mode, label]) => (
              <button
                key={mode}
                onClick={() => setVoiceInputMode(mode)}
                className={`flex-1 py-2 text-[12px] transition-colors ${voiceInputMode === mode ? 'bg-accent text-white font-medium' : 'text-brown-light/60 hover:bg-cream-dark/15 dark:hover:bg-[#252220]'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {/* 三六四〇批：麦克风免弹窗指引。用户06:14「每次重新进App点语音都要请求权限」——
            主屏幕App每次冷启动首用必弹窗是苹果隐私硬规定（网页侧无API可绕；麦克风常开可躲但
            录音灯常亮更吓人，不做）；Safari有一次性根治口。指引收在设置页折叠条里，录音流程零新增文字。 */}
        <div className="px-1">
          <Expl label="每次都问「允许使用麦克风」？一次设置免弹窗" text="这是苹果对网页麦克风的隐私规定：从主屏幕图标打开的App，每次重新启动后第一次用麦克风都会问一句，任何网页都替你记不住（同一次打开期间基本只问头一次）。想彻底免弹窗：用 Safari 打开本站，点地址栏左侧的 aA 按钮→网站设置→麦克风→改成「允许」，以后在 Safari 里录音就一次都不会再问，包括录完隔一会儿再录。" />
        </div>
      </div>
    </div>
  );
}
