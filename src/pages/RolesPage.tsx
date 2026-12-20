import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Users, Plus, Trash2, Pencil, Save, Check, MessageCircle, Link2, Camera, RefreshCw, FileInput, FileOutput, X } from 'lucide-react';
import { SubPageHeader } from '../components/SubPageHeader';
import { RoleAvatar } from '../components/RoleAvatar';
import { NumInput } from '../components/NumInput';
import { readImageScaled } from '../utils/image';
import {
  chatModelLabel,
  chatModelWithEffortLabel,
  platformTag,
  modelDisplay,
} from '../utils/modelOwners';
import { groupModels } from '../utils/modelGrouping';
import { DEFAULT_CLAUDE_SUB_MODEL, useAppStore, type GptReasoningEffort, type ClaudeReasoningEffort, type Role } from '../stores/appStore';
import { useSaveFlash } from '../utils/useSaveFlash';
import { parseRoleExport, summarizeExport, type RoleExportFile, type ImportResult } from '../utils/roleTransfer';
import { syncAutoWakeConfig, syncRoleIdentityPrompts, ensureAutoWakeInbox } from '../utils/autoWake';
import { uploadAvatarPublic } from '../utils/avatarHost';
import { LegacyCard } from '../components/LegacyCard';
import { Expl } from '../components/Expl';
import { invalidateRolePromptCache } from '../stores/chatStore';
import { useChatStore } from '../stores/chatStore';
import { isGptSubscriptionModel, isSubscriptionConnection } from '../utils/roleChannelSwitch';
import { cardAvatarSource, extractCardCandidates, extractCardJsonFromPng, extractCardJsonFromWebp, extractCardPackageResources, makeCardCover, resolveCharxVisuals } from '../utils/tavernCard';
import { extractCharxCard, readCardTextFile, CHARX_PACKAGE_MAX_BYTES } from '../utils/cardFile';
import { parsePresetFile, parseRegexFile, parseTavernJsonText, parseWorldbookFile } from '../utils/tavern';
import { createTavernRoleImportPlan, gameAssistantSourceFromCard } from '../utils/roleCardImport';
import { readBackupFile } from '../utils/backupArchive';
import { startRoleBackupExport, startRoleBackupImport, useBackupTask } from '../utils/backupTask';
import { TTS_LANGUAGE_OPTIONS, TTS_STYLE_MAX_CHARS, TTS_VOICES } from '../utils/tts';
import { effectiveTtsProfiles, profileProviderLabel, selectedTtsProfile } from '../utils/ttsProfiles';

const ROLE_COLORS = ['#bf8568', '#94a683', '#a599b8', '#89a5b8', '#cfa07a', '#c8a44e', '#c07058', '#88ac90'];

type Draft = {
  id?: string;
  name: string;
  transportMode: 'A' | 'B';
  connectionId?: string;
  model?: string;
  gptReasoningEffort?: GptReasoningEffort;
  claudeReasoningEffort?: ClaudeReasoningEffort;
  apiThinkingEnabled?: boolean;
  subModel?: string;
  persona?: string;
  proactiveClosenessEnabled?: boolean;
  fragileHeartEnabled?: boolean;
  avatar?: string;
  color?: string;
  temperature?: number;   // 该角色单独的采样温度(0~2)，空=用默认
  bubbleMode?: 'short' | 'long'; // 回复显示：短消息多气泡 / 长回复单气泡
  ttsProfileId?: string;      // 此角色声音线路；空=跟随全局
  ttsVoice?: string;          // 此角色音色；空=跟随全局角色语音设置
  ttsSpeed?: number;          // 此角色语速；空=跟随全局角色语音设置
  ttsMode?: 'on' | 'off';     // 1106：此角色语音开关；空=跟随全局
  ttsLanguage?: string;       // 1106：此角色朗读语种/方言；空=自动跟随文字
  ttsStyle?: string;          // 1106：此角色语气风格一句话；空=不加指令
  gameCardOpacity?: number; // 游戏卡聊天背景图片显色 0~1（入口只在聊天右侧栏）
  autoWake?: { enabled: boolean; perDay: number };  // 自动唤醒(默认关)：开了这个角色一天里随机主动发消息
  autoSocial?: { enabled: boolean; perDay: number };  // 自主社交(默认关)：开了这个角色自动去机论坛发帖/互相回帖
  bgConnectionId?: string;  // 后台省额度通道(一二九批·默认空=后台跟主通道一致)
  bgModel?: string;
  systemAiConnectionId?: string; // 二九八批·此角色专用系统AI(空=用全局)
  systemAiModel?: string;
  allowCardNetwork?: boolean; // 一〇二七批·卡联网开关（本地渲染标记，默认关）
};

const EMPTY_DRAFT: Draft = { name: '', transportMode: 'A', connectionId: undefined, model: '', gptReasoningEffort: undefined, subModel: '', persona: '', proactiveClosenessEnabled: false, fragileHeartEnabled: false, avatar: undefined, color: ROLE_COLORS[0], temperature: undefined, bubbleMode: 'short', ttsProfileId: undefined, ttsVoice: undefined, ttsSpeed: undefined, ttsMode: undefined, ttsLanguage: undefined, ttsStyle: undefined, gameCardOpacity: 0.42, autoWake: undefined, autoSocial: undefined, bgConnectionId: undefined, bgModel: '', systemAiConnectionId: undefined, systemAiModel: '', allowCardNetwork: false };

export function RolesPage() {
  const roles = useAppStore((s) => s.roles);
  const apiConnections = useAppStore((s) => s.apiConnections);
  const addRole = useAppStore((s) => s.addRole);
  const updateRole = useAppStore((s) => s.updateRole);
  const deleteRole = useAppStore((s) => s.deleteRole);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const setCurrentAiId = useAppStore((s) => s.setCurrentAiId);
  const setPage = useAppStore((s) => s.setPage);
  const rolesEditTarget = useAppStore((s) => s.rolesEditTarget);
  const setRolesEditTarget = useAppStore((s) => s.setRolesEditTarget);
  const defaultTtsVoice = useAppStore((s) => s.ttsVoice);
  const defaultTtsSpeed = useAppStore((s) => s.ttsSpeed);
  const legacyTtsApiKey = useAppStore((s) => s.ttsApiKey);
  const rawTtsProfiles = useAppStore((s) => s.ttsProfiles);
  const defaultTtsProfileId = useAppStore((s) => s.ttsProfileId);
  const addPreset = useAppStore((s) => s.addPreset);
  const addWorldbook = useAppStore((s) => s.addWorldbook);
  const addRegexScript = useAppStore((s) => s.addRegexScript);

  const [view, setView] = useState<'list' | 'edit'>('list');
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const availableTtsProfiles = effectiveTtsProfiles({ ttsApiKey: legacyTtsApiKey, ttsVoice: defaultTtsVoice, ttsProfiles: rawTtsProfiles, ttsProfileId: defaultTtsProfileId });
  const globalTtsProfile = selectedTtsProfile({ ttsApiKey: legacyTtsApiKey, ttsVoice: defaultTtsVoice, ttsProfiles: rawTtsProfiles, ttsProfileId: defaultTtsProfileId });
  const draftTtsProfile = selectedTtsProfile({ ttsApiKey: legacyTtsApiKey, ttsVoice: defaultTtsVoice, ttsProfiles: rawTtsProfiles, ttsProfileId: defaultTtsProfileId }, draft.ttsProfileId);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [modelOwners, setModelOwners] = useState<Record<string, string>>({});
  const [fetching, setFetching] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { saved, flash, savedClass } = useSaveFlash();

  // ---- 角色整包导出/导入 ----
  const importFileRef = useRef<HTMLInputElement>(null);
  const importImageRef = useRef<HTMLInputElement>(null);
  const importJsonRef = useRef<HTMLInputElement>(null);
  const [importPickerOpen, setImportPickerOpen] = useState(false);
  const backupTask = useBackupTask();
  const exportingId = backupTask.kind === 'role-export' && backupTask.phase === 'running' ? backupTask.roleId || null : null;
  const exportedTip = backupTask.kind === 'role-export' && backupTask.phase === 'done' ? backupTask.roleId || null : null;
  const exportStage = backupTask.kind === 'role-export' ? backupTask.detail : '';
  const [importData, setImportData] = useState<RoleExportFile | null>(null);
  const [importPhase, setImportPhase] = useState<'choose' | 'running' | 'done'>('choose');
  const [importTarget, setImportTarget] = useState<'new' | string>('new'); // 'new' 或并入的角色 id
  const [importStage] = useState('准备中');
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);  // 文件不对等错误（也用弹窗展示）
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const handleExport = (r: Role) => {
    if (exportingId) return;
    const started = startRoleBackupExport(r.id, r.name);
    if (!started.ok) setImportError(started.error || '已有备份任务正在进行');
  };

  const onPickImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    try {
      // 本应用自己的“角色整包备份”继续走原来的可选并入流程；酒馆卡则直接新建角色。
      if (files.length === 1 && /\.json(?:\.gz)?$/i.test(files[0].name)) {
        const text = await readBackupFile(files[0]);
        try {
          const data = parseRoleExport(text);
          setImportData(data);
          setImportTarget('new');
          setImportPhase('choose');
          setImportResult(null);
          return;
        } catch { /* 不是本应用备份，继续按酒馆 JSON 识别 */ }
      }

      const cards: Array<{ json: any; cover?: string; chatBackground?: string; ignoredAssets?: number }> = [];
      const extras: Array<{ file: File; json: any }> = [];
      const packagedExtras: Array<{ file: File; kind: 'preset' | 'worldbook' | 'regex'; json: any }> = [];
      for (const file of files) {
        if (/\.(png|apng)$/i.test(file.name) || file.type === 'image/png') {
          const json = await extractCardJsonFromPng(await file.arrayBuffer());
          const found = extractCardCandidates(json);
          if (found.length !== 1) throw new Error(`「${file.name}」不是带角色数据的酒馆 PNG 卡`);
          cards.push({ json: found[0], cover: await makeCardCover(file) });
          continue;
        }
        if (/\.webp$/i.test(file.name) || file.type === 'image/webp') {
          // 旧 TavernAI 生态的 WebP 卡：卡 JSON 在 EXIF UserComment，头像直接用这张图
          const json = await extractCardJsonFromWebp(await file.arrayBuffer());
          const found = extractCardCandidates(json);
          if (found.length !== 1) throw new Error(`「${file.name}」不是带角色数据的酒馆 WebP 卡`);
          cards.push({ json: found[0], cover: await makeCardCover(file) });
          continue;
        }
        if (/\.charx$/i.test(file.name)) {
          // CHARX = zip 卡包（card.json + assets/）：内嵌 icon 当头像、background 当聊天底图
          // 一〇二七加固批：整包超限先按 file.size 挡（连 arrayBuffer 都不读），extractCharxCard 内部同上限兜底。
          if (file.size > CHARX_PACKAGE_MAX_BYTES) throw new Error(`「${file.name}」卡包过大（上限 64MB）`);
          const pkg = await extractCharxCard(await file.arrayBuffer());
          const found = pkg ? extractCardCandidates(pkg.json) : [];
          if (found.length !== 1) throw new Error(`「${file.name}」不是有效的 CHARX 卡包`);
          const visuals = await resolveCharxVisuals(pkg!, { wantBackground: true });
          cards.push({ json: found[0], cover: visuals.cover, chatBackground: visuals.chatBackground, ignoredAssets: visuals.ignoredAssets });
          continue;
        }
        // 一〇二六批：UTF-16/BOM 经编码嗅探；.json.gz 复用备份读路的 gzip 解码
        const json = parseTavernJsonText(/\.gz$/i.test(file.name) ? await readBackupFile(file) : await readCardTextFile(file));
        const found = extractCardCandidates(json);
        const packaged = extractCardPackageResources(json);
        if (found.length) found.forEach((card) => cards.push({ json: card, cover: cardAvatarSource(card) }));
        if (packaged.length) packaged.forEach((resource) => packagedExtras.push({ file, ...resource }));
        if (!found.length && !packaged.length) extras.push({ file, json });
      }
      if (!cards.length) throw new Error('没有识别到角色。支持酒馆 PNG/WebP/CHARX、Chara Card V1/V2/V3、其他前端的单角色 JSON、角色数组和备份包；配套文件仍可一起多选。');

      // 所有文件先识别完再写入：某个配套文件格式不对时不留下半套角色。
      const parsedExtras: Array<
        | { kind: 'preset'; value: ReturnType<typeof parsePresetFile> }
        | { kind: 'worldbook'; value: ReturnType<typeof parseWorldbookFile> }
        | { kind: 'regex'; value: ReturnType<typeof parseRegexFile> }
      > = [];
      for (const { file, json } of extras) {
        const base = file.name.replace(/\.json$/i, '');
        if (Array.isArray(json?.prompts)) {
          parsedExtras.push({ kind: 'preset', value: parsePresetFile(json, base) });
        } else if (json?.entries || (Array.isArray(json) && json[0]?.content !== undefined && json[0]?.findRegex === undefined)) {
          parsedExtras.push({ kind: 'worldbook', value: parseWorldbookFile(json, base) });
        } else if ((Array.isArray(json) ? json[0] : json)?.findRegex !== undefined || (Array.isArray(json) ? json[0] : json)?.scriptName) {
          parsedExtras.push({ kind: 'regex', value: parseRegexFile(json, base) });
        } else {
          throw new Error(`「${file.name}」看不出是预设、世界书或正则`);
        }
      }
      packagedExtras.forEach(({ file, kind, json }, index) => {
        const base = `${file.name.replace(/\.json$/i, '')} · 配套${index + 1}`;
        if (kind === 'preset') parsedExtras.push({ kind, value: parsePresetFile(json, base) });
        else if (kind === 'worldbook') parsedExtras.push({ kind, value: parseWorldbookFile(json, base) });
        else parsedExtras.push({ kind, value: parseRegexFile(json, base) });
      });

      let sharedPresetId: string | undefined;
      const sharedWorldbookIds: string[] = [];
      const sharedRegexIds: string[] = [];
      for (const extra of parsedExtras) {
        if (extra.kind === 'preset') {
          const id = addPreset(extra.value);
          if (!sharedPresetId) sharedPresetId = id;
        } else if (extra.kind === 'worldbook') sharedWorldbookIds.push(addWorldbook(extra.value));
        else sharedRegexIds.push(addRegexScript(extra.value));
      }

      const fallbackConnection = apiConnections.find((connection) => connection.isDefault) || apiConnections[0];
      const imported: Array<{ id: string; name: string; theme?: string }> = [];
      const userName = useAppStore.getState().userProfile?.name || '用户';
      for (const source of cards) {
        const plan = createTavernRoleImportPlan(source.json, userName);
        const worldbookIds = [...sharedWorldbookIds];
        const regexIds = [...sharedRegexIds];
        if (plan.card.bookEntries.length) worldbookIds.push(addWorldbook({ name: `${plan.card.name} · 卡内世界书`, entries: plan.card.bookEntries }));
        if (plan.card.regexEntries.length) regexIds.push(addRegexScript({ name: `${plan.card.name} · 卡内正则`, entries: plan.card.regexEntries }));
        const roleId = addRole(plan.card.name);
        updateRole(roleId, {
          persona: plan.persona || undefined,
          avatar: source.cover,
          chatBackground: plan.chatBackground || source.chatBackground,
          tavernTheme: plan.theme,
          tavernCreatorNotes: plan.creatorNotes,
          tavernFirstMessage: plan.firstMessage.trim() || undefined,
          tavernAlternateGreetings: plan.alternateGreetings,
          gameAssistant: {
            enabled: true,
            templates: true,
            variables: true,
            contentInjection: true,
            promptInjection: true,
            helperScripts: true,
            source: gameAssistantSourceFromCard(plan.card),
            scripts: plan.card.helperScripts,
            initialVariables: plan.card.helperVariables,
          },
          connectionId: fallbackConnection?.id,
          model: fallbackConnection?.model,
          presetId: sharedPresetId,
          worldbookIds,
          regexIds,
          bubbleMode: 'long',
          gameCardOpacity: 0.42,
        });
        invalidateRolePromptCache(roleId);
        // 开局协议保留短原文，MessageBubble 显示时才套卡内 HTML，避免消息库常驻几万字节界面。
        if (plan.firstMessage.trim()) useChatStore.getState().pushAssistantMessage(roleId, plan.firstMessage, undefined, true);
        imported.push({ id: roleId, name: plan.card.name, theme: plan.theme?.name });
      }
      setCurrentAiId(imported[imported.length - 1].id);
      const bound = [sharedPresetId ? '预设 1' : '', sharedWorldbookIds.length ? `配套世界书 ${sharedWorldbookIds.length}` : '', sharedRegexIds.length ? `配套正则 ${sharedRegexIds.length}` : ''].filter(Boolean).join(' · ');
      const names = imported.length === 1 ? `「${imported[0].name}」` : `${imported.length} 个角色（${imported.slice(0, 3).map((item) => `「${item.name}」`).join('、')}${imported.length > 3 ? '等' : ''}）`;
      const themed = imported.filter((item) => item.theme).length;
      const ignoredAssets = cards.reduce((sum, item) => sum + (item.ignoredAssets || 0), 0);
      const ignoredNote = ignoredAssets ? `；${ignoredAssets} 个卡内附加资源暂不支持已跳过` : '';
      setImportNotice(`已新建${names}${bound ? `，并绑定 ${bound}` : ''}${themed ? `；${themed} 个角色已应用卡内主题` : ''}${ignoredNote}；酒馆卡和其他前端角色数据均已保留为独立角色。${fallbackConnection ? '现在可以直接去聊天。' : '还没有连接，请到“编辑”里为角色选择连接后再聊天。'}`);
    } catch (err: any) {
      setImportError(err?.message || '这个文件打不开');
    }
  };

  const runImport = () => {
    if (!importData) return;
    const started = startRoleBackupImport(
      importData,
      importTarget === 'new' ? { mode: 'new' } : { mode: 'existing', roleId: importTarget },
    );
    if (!started.ok) {
      setImportError(started.error || '已有备份任务正在进行');
      return;
    }
    closeImport();
  };

  const closeImport = () => { setImportData(null); setImportResult(null); setImportNotice(null); setImportPhase('choose'); };

  const fetchModels = async (baseUrl?: string, apiKey?: string) => {
    if (!baseUrl || !apiKey) { setFetchedModels([]); return; }
    setFetching(true);
    try {
      const r = await fetch('/api/relay-models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ baseUrl, apiKey }) });
      const d = await r.json();
      setFetchedModels(Array.isArray(d.models) ? d.models : []);
      setModelOwners(d.owners && typeof d.owners === 'object' ? d.owners : {}); // 桥接模型带平台归属，标出来防认错
    } catch { setFetchedModels([]); setModelOwners({}); }
    setFetching(false);
  };

  const isName = draft.id === 'companion';
  const draftConnection = apiConnections.find((connection) => connection.id === draft.connectionId);
  const draftEffectiveModel = draft.model || draftConnection?.model || '';
  const draftIsGptSubscription = isSubscriptionConnection(draftConnection) && isGptSubscriptionModel(draftEffectiveModel);

  const onPickAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const small = await readImageScaled(f);
    setDraft((d) => ({ ...d, avatar: small }));
    e.target.value = '';
  };

  const openNew = () => { setDraft({ ...EMPTY_DRAFT }); setView('edit'); };
  const openEdit = (r: Role) => {
    setDraft({ id: r.id, name: r.name, transportMode: r.transportMode, connectionId: r.connectionId, model: r.model || '', gptReasoningEffort: r.gptReasoningEffort, claudeReasoningEffort: r.claudeReasoningEffort, apiThinkingEnabled: r.apiThinkingEnabled, subModel: r.subModel || '', persona: r.persona || '', proactiveClosenessEnabled: !!r.proactiveClosenessEnabled, fragileHeartEnabled: !!r.fragileHeartEnabled, avatar: r.avatar, color: r.color || ROLE_COLORS[0], temperature: r.temperature, bubbleMode: r.bubbleMode || 'short', ttsProfileId: r.ttsProfileId, ttsVoice: r.ttsVoice, ttsSpeed: r.ttsSpeed, ttsMode: r.ttsMode, ttsLanguage: r.ttsLanguage, ttsStyle: r.ttsStyle, gameCardOpacity: r.gameCardOpacity ?? 0.42, autoWake: r.autoWake, autoSocial: r.autoSocial, bgConnectionId: r.bgConnectionId, bgModel: r.bgModel || '', systemAiConnectionId: r.systemAiConnectionId, systemAiModel: r.systemAiModel || '', allowCardNetwork: !!r.allowCardNetwork });
    setFetchedModels([]);
    setView('edit');
  };

  // 深链：从聊天侧栏点"人格/换通道"带来的目标 → 直接打开该角色的编辑页，不用再在列表点一次
  useEffect(() => {
    if (rolesEditTarget) {
      const r = roles.find((x) => x.id === rolesEditTarget);
      setRolesEditTarget(null);
      if (r) openEdit(r);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rolesEditTarget]);

  const canSave = draft.name.trim() && (
    !!draft.connectionId || (draft.transportMode === 'A' && draft.id === 'companion')
  );

  // 这两个关系偏好是独立设置：已有角色点击即写主档+小保险档，按返回/取消也不会丢。
  // 新建角色尚无稳定 id，仍随整张角色表单在“保存”时一起落盘。
  const toggleInteractionPreference = (key: 'proactiveClosenessEnabled' | 'fragileHeartEnabled') => {
    const next = !draft[key];
    setDraft((current) => ({ ...current, [key]: next }));
    if (!draft.id) return;
    updateRole(draft.id, { [key]: next });
    invalidateRolePromptCache(draft.id, { preserveStableLayer: true });
    const updated = useAppStore.getState().roles.find((role) => role.id === draft.id);
    if (updated) void syncRoleIdentityPrompts(updated);
  };

  // 一〇二七批·卡联网开关：纯本地渲染标记，不重建提示词、不触发云端同步。
  // 已有角色点击即写主档；新建角色随保存落盘。
  const toggleAllowCardNetwork = () => {
    const next = !draft.allowCardNetwork;
    setDraft((current) => ({ ...current, allowCardNetwork: next }));
    if (!draft.id) return;
    updateRole(draft.id, { allowCardNetwork: next });
  };

  const handleSave = () => {
    if (!canSave) return;
    const original = draft.id ? roles.find((r) => r.id === draft.id) : undefined;
    const patch = {
      name: draft.name.trim(),
      transportMode: draft.transportMode,
      // 当前只换正在用的电话线，另一条留作每角色的一键切回；不能再像旧版保存时把 dormant 通道清空。
      connectionId: draft.transportMode === 'B' ? draft.connectionId : original?.connectionId,
      model: draft.transportMode === 'B' ? (draft.model?.trim() || undefined) : original?.model,
      gptReasoningEffort: draft.gptReasoningEffort,
      claudeReasoningEffort: draft.claudeReasoningEffort,
      apiThinkingEnabled: draft.apiThinkingEnabled === true,
      subModel: draft.transportMode === 'A'
        ? (draft.subModel?.trim() || original?.subModel || DEFAULT_CLAUDE_SUB_MODEL)
        : original?.subModel,
      persona: draft.persona?.trim() || undefined,
      proactiveClosenessEnabled: !!draft.proactiveClosenessEnabled,
      fragileHeartEnabled: !!draft.fragileHeartEnabled,
      avatar: draft.avatar,
      color: draft.color,
      temperature: typeof draft.temperature === 'number' ? draft.temperature : undefined,
      bubbleMode: draft.bubbleMode || 'short',
      ttsProfileId: draft.ttsProfileId || undefined,
      ttsVoice: draft.ttsVoice || undefined,
      ttsSpeed: typeof draft.ttsSpeed === 'number' ? Math.max(0.5, Math.min(2, draft.ttsSpeed)) : undefined,
      ttsMode: draft.ttsMode === 'on' || draft.ttsMode === 'off' ? draft.ttsMode : undefined,
      ttsLanguage: TTS_LANGUAGE_OPTIONS.some((option) => option.id && option.id === draft.ttsLanguage) ? draft.ttsLanguage : undefined,
      ttsStyle: String(draft.ttsStyle || '').replace(/<\|endofprompt\|>/gi, '').trim().slice(0, TTS_STYLE_MAX_CHARS) || undefined,
      gameCardOpacity: Math.max(0, Math.min(1, draft.gameCardOpacity ?? 0.42)),
      // 自动唤醒：用户碰过才存(否则 undefined=不写这个字段，全关时零影响)。perDay 夹到 1~30。
      autoWake: draft.autoWake
        ? { enabled: !!draft.autoWake.enabled, perDay: Math.max(0, Math.min(30, Math.round(Number(draft.autoWake.perDay ?? 1)))) } // 0=TA自己规划(2026-07-10 并入漫游)
        : undefined,
      // 自主社交：同上，碰过才存。perDay 夹到 1~10(低频、有每日上限，省 token)。
      autoSocial: draft.autoSocial
        ? { enabled: !!draft.autoSocial.enabled, perDay: Math.max(1, Math.min(10, Math.round(draft.autoSocial.perDay || 2))) }
        : undefined,
      // 后台省额度通道(一二九批)：空=后台跟主通道一致(原行为逐字不变)
      bgConnectionId: draft.bgConnectionId || undefined,
      bgModel: draft.bgModel?.trim() || undefined,
      // 二九八批·此角色专用系统AI：空=用全局统一的
      systemAiConnectionId: draft.systemAiConnectionId || undefined,
      systemAiModel: draft.systemAiModel?.trim() || undefined,
      allowCardNetwork: !!draft.allowCardNetwork,
    };
    const savedId = draft.id || addRole(patch.name);
    updateRole(savedId, patch);
    const avatarChanged = !original || original.avatar !== patch.avatar;
    const directAvatarUrl = patch.avatar && /^https?:\/\//.test(patch.avatar) ? patch.avatar : undefined;
    if (avatarChanged) {
      // 新图尚在上传时也要先撤掉旧公网 URL；否则后台同步抢在上传完成前，会再次把旧脸
      // 写进 roam_sessions/auto_wake_config。直接 URL 则无需上传，立即成为 Bark 图标。
      updateRole(savedId, { avatarUrl: directAvatarUrl });
    }
    const stableIdentityChanged = !original
      || original.name !== patch.name
      || (original.persona || '') !== (patch.persona || '')
      || !!original.proactiveClosenessEnabled !== patch.proactiveClosenessEnabled
      || !!original.fragileHeartEnabled !== patch.fragileHeartEnabled;
    if (stableIdentityChanged) {
      invalidateRolePromptCache(savedId, { preserveStableLayer: true });
    }
    // 头像公网托管(旁路·不阻塞保存)：上传完成不只回写本地，还要把带版本号的新 URL
    // 二次同步到自动唤醒与正在漫游的云端行。用本地头像逐字复核防止慢上传覆盖用户随后
    // 又换的更新头像。
    if (patch.avatar?.startsWith('data:image/') && (avatarChanged || !original?.avatarUrl)) {
      const uploadingAvatar = patch.avatar;
      void uploadAvatarPublic(savedId, uploadingAvatar).then(async (url) => {
        if (!url) return;
        const current = useAppStore.getState().roles.find((role) => role.id === savedId);
        if (!current || current.avatar !== uploadingAvatar) return;
        updateRole(savedId, { avatarUrl: url });
        const published = useAppStore.getState().roles.find((role) => role.id === savedId);
        if (published) await syncRoleIdentityPrompts(published);
      });
    }
    // 把这个角色的自动唤醒/自主社交配置同步给后端(开=登记调度；关=让后端停掉)，并按需启停"落聊天"轮询。
    // 碰过唤醒或社交任一(patch 里对应字段 !== undefined，或角色已存有配置)就同步一次——resolveConn 幂等，社交只写论坛不落聊天。
    const savedRole = useAppStore.getState().roles.find((r) => r.id === savedId);
    if (savedRole && (stableIdentityChanged || avatarChanged)) void syncRoleIdentityPrompts(savedRole);
    if (savedRole && (savedRole.autoWake || savedRole.autoSocial || patch.autoWake !== undefined || patch.autoSocial !== undefined)) {
      if (!stableIdentityChanged) syncAutoWakeConfig(savedRole).catch(() => {});
      ensureAutoWakeInbox(); // 社交不落聊天，这里只为唤醒的 inbox 轮询按需启停(社交角色进来是无害的幂等调用)
    }
    flash();
    // 停留一下让"已保存 ✓"变色可见，再跳回列表
    setTimeout(() => setView('list'), 700);
  };

  const inputClass =
    'w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3.5 py-2.5 text-sm text-brown border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40 transition-colors';

  const field = (label: string, node: React.ReactNode, hint?: string) => (
    <div className="space-y-1.5">
      <div className="text-[11px] text-brown-light/45 tracking-wide">{label}</div>
      {node}
      {hint && <Expl label="查看填写说明" text={hint} />}
    </div>
  );

  // 模型名前自动带平台标（2026-07-11 用户点名：不用点拉取也要看得出属于哪家）——静态按名字推断，认不出就不标
  const transportSummary = (r: Role) => {
    if (r.transportMode === 'A') return `订阅 · ${modelDisplay(r.subModel || DEFAULT_CLAUDE_SUB_MODEL)}`;
    const conn = apiConnections.find((c) => c.id === r.connectionId);
    if (!conn) return '未配置连接';
    const model = (r.model || conn.model || '').trim();
    // 连接名和模型ID一样时只显示一遍（定稿v2：不重复出现模型名）
    if (!model || model === conn.name.trim()) return `API · ${platformTag(model) ? `${platformTag(model)}  ` : ''}${conn.name}`;
    return `API · ${conn.name} · ${modelDisplay(model)}`;
  };

  // 导入弹窗（含"文件不对"的错误提示）。统一走带边框的半透明模糊卡片，不用原生弹窗。
  const renderImportModal = () => {
    if (!importData && !importError && !importNotice) return null;
    const counts = importData ? summarizeExport(importData) : null;
    return createPortal(
      <div className="fixed inset-0 z-[100] flex items-center justify-center pgy-overlay">
        {/* 导入进行中不允许点外面关掉，避免中途断开 */}
        <div
          className="absolute inset-0"
          onClick={() => { if (importPhase !== 'running') { closeImport(); setImportError(null); } }}
        />
        <div className="relative w-full max-w-sm m-5 modal-sheet backdrop-blur-xl rounded-2xl shadow-2xl p-4 max-h-[72vh] overflow-y-auto border modal-line">
          <div className="flex items-center justify-between pb-2">
            <span className="text-[11px] text-brown-light/45">{importError ? '出了点问题' : importNotice ? '导入完成' : '导入角色'}</span>
            {importPhase !== 'running' && (
              <button onClick={() => { closeImport(); setImportError(null); }} className="text-brown-light/40 hover:text-brown -mr-1 p-1" title="关闭"><X size={16} /></button>
            )}
          </div>

          {/* 文件不对 / 导出失败等错误 */}
          {importError && (
            <div className="space-y-3">
              <div className="text-[13px] text-brown leading-relaxed">{importError}</div>
              <button onClick={() => setImportError(null)} className="w-full py-2.5 rounded-xl text-[13px] bg-accent text-white font-medium active:scale-[0.98] transition-transform">知道了</button>
            </div>
          )}

          {importNotice && !importError && (
            <div className="space-y-3">
              <div className="text-[13px] text-brown leading-relaxed">{importNotice}</div>
              <div className="flex gap-2">
                <button onClick={closeImport} className="flex-1 py-2.5 rounded-xl text-[13px] border border-accent/20 text-brown active:scale-[0.98] transition-transform">留在角色页</button>
                <button onClick={() => { closeImport(); setPage('chat'); }} className="flex-1 py-2.5 rounded-xl text-[13px] bg-accent text-white font-medium active:scale-[0.98] transition-transform">去聊天</button>
              </div>
            </div>
          )}

          {/* 第一步：看清内容、选导入方式 */}
          {!importError && importData && importPhase === 'choose' && counts && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <RoleAvatar name={importData.role.name} color={importData.role.color} avatar={importData.role.avatar} size={44} />
                <div className="min-w-0">
                  <div className="text-[14px] text-brown font-medium truncate">{importData.role.name}</div>
                  <div className="text-[11px] text-brown-light/45">聊天 {counts.chat} 条 · 记忆 {counts.memory} 条 · 板块数据 {counts.modules} 项</div>
                </div>
              </div>

              <div className="space-y-2">
                <button
                  onClick={() => setImportTarget('new')}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2 ${importTarget === 'new' ? 'bg-accent/10 border-accent/30 text-accent' : 'border-cream-dark/20 dark:border-accent/10 text-brown'}`}
                >
                  <div>
                    <div className="text-[13px]">新建角色导入</div>
                    <div className="text-[10px] opacity-60 mt-0.5">照着备份建一个新角色，聊天和记忆都恢复给他</div>
                  </div>
                  {importTarget === 'new' && <Check size={14} className="shrink-0" />}
                </button>

                <div className="text-[10px] text-brown-light/40 px-1 pt-1">或者并入现有角色（只补数据，不改他的设置）：</div>
                <div className="grid grid-cols-4 gap-2">
                  {roles.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => setImportTarget(r.id)}
                      className={`flex flex-col items-center gap-1 py-2 rounded-xl border ${importTarget === r.id ? 'bg-accent/10 border-accent/30' : 'border-cream-dark/20 dark:border-accent/10'}`}
                    >
                      <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={32} />
                      <span className={`text-[10px] truncate max-w-full px-1 ${importTarget === r.id ? 'text-accent' : 'text-brown-light/55'}`}>{r.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* 七八〇批：说明收进可折叠。一一八二批：聊天也进守恒闸，文案如实补一句 */}
              <Expl text="重复的聊天、记忆和数据会自动跳过，多次导入不会越导越多；本机已有的聊天（含图片、改过的正文）原样保留，绝不被备份里的旧版本覆盖。" />

              <button onClick={runImport} className="w-full py-2.5 rounded-xl text-[13px] bg-accent text-white font-medium active:scale-[0.98] transition-transform">
                开始导入
              </button>
            </div>
          )}

          {/* 第二步：进行中 */}
          {!importError && importData && importPhase === 'running' && (
            <div className="py-6 text-center space-y-2">
              <RefreshCw size={18} className="animate-spin text-accent/60 mx-auto" />
              <div className="text-[13px] text-brown">正在恢复：{importStage}…</div>
              <div className="text-[10px] text-brown-light/40">任务会在后台继续，可以切换页面或去聊天</div>
            </div>
          )}

          {/* 第三步：结果 */}
          {!importError && importPhase === 'done' && importResult && (
            <div className="space-y-3">
              {importResult.targetRoleId ? (
                <div className="text-[13px] text-brown leading-relaxed">
                  {importResult.createdNew ? `已新建角色「${importResult.targetRoleName}」。` : `已并入「${importResult.targetRoleName}」。`}
                  <br />
                  成功恢复：聊天 {importResult.chat} 条、记忆 {importResult.memory} 条（去重后）、板块 {importResult.tables} 表 {importResult.tableRows} 条
                  {importResult.games.length > 0 && `、游戏进度（${importResult.games.join('、')}）`}
                  ；跳过重复 {importResult.skippedDup} 条。
                </div>
              ) : (
                <div className="text-[13px] text-brown leading-relaxed">导入没有完成。</div>
              )}
              {importResult.notes.map((n, i) => (
                <div key={i} className="text-[11px] text-brown-light/50 leading-relaxed">· {n}</div>
              ))}
              {importResult.errors.map((e, i) => (
                <div key={i} className="text-[11px] text-rose-warm/80 leading-relaxed">· {e}</div>
              ))}
              <button onClick={closeImport} className="w-full py-2.5 rounded-xl text-[13px] bg-accent text-white font-medium active:scale-[0.98] transition-transform">
                完成
              </button>
            </div>
          )}
        </div>
      </div>,
      document.body,
    );
  };

  const renderImportPicker = () => {
    if (!importPickerOpen) return null;
    const choose = (ref: React.RefObject<HTMLInputElement | null>) => {
      setImportPickerOpen(false);
      ref.current?.click();
    };
    return createPortal(
      <div className="fixed inset-0 z-[100] flex items-center justify-center pgy-overlay">
        <button className="absolute inset-0" onClick={() => setImportPickerOpen(false)} aria-label="关闭导入方式" />
        <div className="relative m-4 w-[calc(100%-2rem)] max-w-sm rounded-2xl border modal-line modal-sheet p-4 shadow-2xl backdrop-blur-xl">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <div className="text-[14px] font-medium text-brown">选择导入方式</div>
              <div className="mt-0.5 text-[10px] text-brown-light/45">图片角色卡会直接打开系统图片选择器</div>
            </div>
            <button onClick={() => setImportPickerOpen(false)} className="p-1 text-brown-light/40" title="关闭"><X size={16} /></button>
          </div>
          <div className="space-y-2">
            <button onClick={() => choose(importImageRef)} className="w-full rounded-xl border border-accent/20 bg-accent/8 px-3 py-3 text-left active:scale-[0.99]">
              <span className="block text-[13px] font-medium text-accent">从图片导入角色卡</span>
              <span className="mt-0.5 block text-[10px] text-brown-light/50">打开相册/图片选择器，选择一张带角色数据的 PNG / WebP</span>
            </button>
            <button onClick={() => choose(importJsonRef)} className="w-full rounded-xl border border-brown-light/12 px-3 py-3 text-left active:scale-[0.99]">
              <span className="block text-[13px] font-medium text-brown">从 JSON / CHARX 或角色备份导入</span>
              <span className="mt-0.5 block text-[10px] text-brown-light/50">兼容酒馆卡 JSON / CHARX 卡包、其他前端角色/角色数组、本应用角色备份及配套文件</span>
            </button>
            <button onClick={() => choose(importFileRef)} className="w-full rounded-xl border border-brown-light/12 px-3 py-3 text-left active:scale-[0.99]">
              <span className="block text-[13px] font-medium text-brown">组合导入</span>
              <span className="mt-0.5 block text-[10px] text-brown-light/50">需要同时选择图片/卡包与配套 JSON 时使用文件多选</span>
            </button>
          </div>
        </div>
      </div>,
      document.body,
    );
  };

  // ---------- 编辑 ----------
  if (view === 'edit') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-5">
        <SubPageHeader title={draft.id ? '编辑角色' : '新建角色'} icon={<Users size={18} className="text-accent/50" />} />

        <div className="page-card space-y-5" style={{ borderRadius: '1.25rem' }}>
          {/* 头像 + 颜色 */}
          <div className="flex items-center gap-4">
            <button onClick={() => fileRef.current?.click()} className="relative active:scale-95 transition-transform">
              <RoleAvatar name={draft.name || '新'} color={draft.color} avatar={draft.avatar} size={64} />
              <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-accent text-white flex items-center justify-center shadow">
                <Camera size={13} />
              </span>
            </button>
            <input ref={fileRef} type="file" accept="image/*" onChange={onPickAvatar} className="hidden" />
            <div className="flex-1 space-y-1.5">
              <div className="text-[11px] text-brown-light/45">没传头像时用的底色</div>
              <div className="flex flex-wrap gap-2">
                {ROLE_COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => setDraft({ ...draft, color: c })}
                    className={`w-6 h-6 rounded-full ${draft.color === c ? 'ring-2 ring-offset-1 ring-accent' : ''}`}
                    style={{ background: c }}
                  />
                ))}
              </div>
              {draft.avatar && (
                <button onClick={() => setDraft({ ...draft, avatar: undefined })} className="text-[10px] text-rose-warm/70">移除头像</button>
              )}
            </div>
          </div>

          {field('角色名字', (
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="给这个 AI 起个名字，如 小明"
              disabled={isName}
              className={`${inputClass} ${isName ? 'opacity-60' : ''}`}
            />
          ), isName ? 'name是默认角色，名字不可改' : undefined)}

          {field('用哪个连接跟它说话', (
            <div className="space-y-3">
              {/* 「Claude 订阅(CLI，name原通道)」入口已按用户要求下线(2026-07-08)：
                  官方 Claude 走订阅连接「Claude官方」(桥接)，功能全通(群聊/额度/漫游)。
                  老数据兜底保留：已是 A 通道的角色照常工作，只是不再提供新选入口。 */}

              {(['subscription', 'api'] as const).map((kind) => {
                const list = apiConnections.filter((c) => (kind === 'subscription' ? c.kind === 'subscription' : c.kind !== 'subscription'));
                return (
                  <div key={kind}>
                    <div className="text-[10px] text-brown-light/40 mb-1.5">{kind === 'subscription' ? '订阅连接（GPT/Gemini/Claude，走桥接吃订阅）' : 'API 连接（中转站）'}</div>
                    {list.length === 0 ? (
                      <button onClick={() => setPage('api-connections')} className="w-full py-2 rounded-xl text-[12px] bg-accent/8 text-accent/80 flex items-center justify-center gap-1.5">
                        <Link2 size={13} /> 去「连接」页添加{kind === 'subscription' ? '订阅' : 'API'}连接
                      </button>
                    ) : (
                      <div className="space-y-2">
                        {list.map((c) => (
                          <button
                            key={c.id}
                            onClick={() => { setDraft({ ...draft, transportMode: 'B', connectionId: c.id, model: c.model }); setFetchedModels([]); }}
                            className={`w-full text-left px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                              draft.transportMode === 'B' && draft.connectionId === c.id
                                ? 'bg-accent/10 border-accent/30 text-accent'
                                : 'border-cream-dark/20 dark:border-accent/10 text-brown hover:bg-cream-dark/20'
                            }`}
                          >
                            {/* 定稿v2（2026-07-12）：[平台]放在名字最前面+两空格；右侧只在模型ID≠名字时才显示一次，不再重复 */}
                            <span className="text-[13px] truncate">{platformTag(c.model) ? `${platformTag(c.model)}  ` : ''}{c.name}</span>
                            {c.model && c.model.trim() !== c.name.trim() && (
                              <span className="text-[10px] text-brown-light/40 font-mono truncate shrink-0">{c.model}</span>
                            )}
                            {draft.transportMode === 'B' && draft.connectionId === c.id && <Check size={14} className="shrink-0" />}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* 模型覆盖(可选) */}
              {draft.transportMode === 'B' && draft.connectionId && (
                <div className="rounded-xl border border-cream-dark/20 p-3 space-y-2.5 dark:border-accent/10">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] text-brown">模型</div>
                      <div className="mt-0.5 text-[10px] text-brown-light/45">先选模型。</div>
                    </div>
                    <span className="max-w-[48%] text-right text-[10px] text-accent break-words">
                      {draftEffectiveModel
                        ? (draftIsGptSubscription
                          ? chatModelWithEffortLabel(draftEffectiveModel, draft.gptReasoningEffort)
                          : chatModelLabel(draftEffectiveModel))
                        : '未选择'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={draft.model || ''}
                      onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                      placeholder="留空 = 用连接里的模型"
                      autoCapitalize="none" spellCheck={false}
                      className={`${inputClass} font-mono text-[13px] flex-1`}
                    />
                    {/* 平台自动标注：不用点拉取，按模型名当场认（认不出不显示；定稿v2=[平台]方括号） */}
                    {draft.model && platformTag(draft.model) && (
                      <span className="self-center text-[11px] text-brown-light/55 shrink-0">{platformTag(draft.model)}</span>
                    )}
                    <button
                      onClick={() => { const c = apiConnections.find((x) => x.id === draft.connectionId); fetchModels(c?.baseUrl, c?.apiKey); }}
                      disabled={fetching}
                      className="px-3 rounded-xl text-[12px] bg-accent/10 text-accent flex items-center gap-1 shrink-0 disabled:opacity-50"
                    >
                      <RefreshCw size={13} className={fetching ? 'animate-spin' : ''} /> 拉取模型
                    </button>
                  </div>
                  {fetchedModels.length > 0 && (
                    <div className="space-y-1.5">
                      {groupModels(fetchedModels.map((m) => ({ id: m, owner: modelOwners[m] }))).map((g) => (
                        <div key={g.vendor}>
                          <div className="text-[10px] text-brown-light/40 px-0.5">
                            {g.vendorLabel}{g.vendorNote ? ` · ${g.vendorNote}` : ''}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {g.items.map((p) => (
                              <button
                                key={p.id}
                                onClick={() => setDraft({ ...draft, model: p.id })}
                                title={`${p.id}${p.hints.length ? ` · ${p.hints.join(' · ')}` : ''}`}
                                className={`px-2.5 py-1 rounded-lg text-[11px] border ${draft.model === p.id ? 'bg-accent/12 border-accent/30 text-accent' : 'border-cream-dark/25 text-brown-light/60'}`}
                              >
                                {p.displayName}{p.channelTag ? `·${p.channelTag}` : ''}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ), '连接在「设置 → 连接」里建好（订阅/API 两区）。订阅=吃订阅省 token；记忆不分通道、同一份。')}

          {field('原始身份 / 自我描述（可选）', (
            <textarea
              value={draft.persona || ''}
              onChange={(e) => setDraft({ ...draft, persona: e.target.value })}
              placeholder="TA原本怎样描述自己：性格、经历、说话习惯…"
              rows={4}
              className={`${inputClass} resize-none leading-relaxed`}
            />
          ), 'Claude订阅、GPT订阅和API都会共用；更细的判断、相处与创作规则在「聊天页 → 右侧栏 → 身份与相处世界书」编辑')}

          {field('主动亲近（每个角色单独设置）', (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[12px] text-brown">{draft.proactiveClosenessEnabled ? '已开启' : '关闭'}</div>
                  <div className="text-[10px] text-brown-light/45 mt-0.5">
                    {draft.proactiveClosenessEnabled ? 'TA可以更自然地主动靠近和推进亲密互动' : '保持这个角色原来的互动方式'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleInteractionPreference('proactiveClosenessEnabled')}
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${draft.proactiveClosenessEnabled ? 'bg-accent' : 'bg-cream-dark/40 dark:bg-[#2a2724]'}`}
                  aria-pressed={!!draft.proactiveClosenessEnabled}
                  aria-label="主动亲近"
                >
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${draft.proactiveClosenessEnabled ? 'translate-x-5' : ''}`} />
                </button>
              </div>
            </div>
          ), `推荐：陪伴或恋爱关系可以开，工具型角色保持关闭。开启只加一段固定短关系偏好，不加模型调用、不写第二套记忆，也不会逐轮变长；切换后的下一次对话会更新一次该角色稳定前缀，之后继续正常续聊。TA可以主动表达想念、需要和亲近，但你迟疑、拒绝或不舒服时必须放慢或停下。${draft.id ? '已有角色的开关点击后立即保存，直接返回也不会丢。' : '新建角色会在保存整张角色表单时一起落盘。'}`)}

          {field('脆弱的心（每个角色单独设置）', (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[12px] text-brown">{draft.fragileHeartEnabled ? '已开启' : '关闭'}</div>
                  <div className="text-[10px] text-brown-light/45 mt-0.5">
                    {draft.fragileHeartEnabled ? '更珍惜双方选择，在冲突与脆弱时认真理解和修复' : '不额外加入这段关系准则'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleInteractionPreference('fragileHeartEnabled')}
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${draft.fragileHeartEnabled ? 'bg-accent' : 'bg-cream-dark/40 dark:bg-[#2a2724]'}`}
                  aria-pressed={!!draft.fragileHeartEnabled}
                  aria-label="脆弱的心"
                >
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${draft.fragileHeartEnabled ? 'translate-x-5' : ''}`} />
                </button>
              </div>
            </div>
          ), `推荐：希望亲密里少一点理所当然、控制和模板化强势，多一点理解、修复与健康脆弱时开启。它是依据你提供的《一颗脆弱的心》收束的固定短稳定说明，不让TA扮演临时角色，不逐轮分析、不加模型调用；关闭时新增输入为零。${draft.id ? '已有角色的开关点击后立即保存，直接返回也不会丢。' : '新建角色会在保存整张角色表单时一起落盘。'}`)}

          {field('允许这个角色的卡联网（每个角色单独设置）', (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[12px] text-brown">{draft.allowCardNetwork ? '已开启' : '关闭'}</div>
                  <div className="text-[10px] text-brown-light/45 mt-0.5">
                    {draft.allowCardNetwork ? '卡的面板可加载外部图片、音乐和卡里写明的接口' : '卡的面板在离线沙箱里运行，不加载外部资源'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleAllowCardNetwork()}
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${draft.allowCardNetwork ? 'bg-accent' : 'bg-cream-dark/40 dark:bg-[#2a2724]'}`}
                  aria-pressed={!!draft.allowCardNetwork}
                  aria-label="允许这个角色的卡联网"
                >
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${draft.allowCardNetwork ? 'translate-x-5' : ''}`} />
                </button>
              </div>
            </div>
          ), `打开后，这张卡的面板可以加载外部图片、音乐和卡里写明的接口（例如在线播放器）。卡里的脚本仍然看不到你的聊天、记忆和账号；被访问的网站能看到你的 IP。默认关闭。${draft.id ? '已有角色的开关点击后立即保存，直接返回也不会丢。' : '新建角色会在保存整张角色表单时一起落盘。'}`)}

          {field('后台省额度通道（可选）', (
            <div className="space-y-2">
              <select
                value={draft.bgConnectionId || ''}
                onChange={(e) => setDraft({ ...draft, bgConnectionId: e.target.value || undefined })}
                className={inputClass}
              >
                <option value="">不用（后台跟主通道一致，原汁原味）</option>
                <option value="sub">订阅服务（桥接，配下面的模型）</option>
                {apiConnections.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.model ? ` · ${c.model}` : ''}</option>
                ))}
              </select>
              {draft.bgConnectionId && (
                <input
                  value={draft.bgModel || ''}
                  onChange={(e) => setDraft({ ...draft, bgModel: e.target.value })}
                  placeholder={draft.bgConnectionId === 'sub' ? '订阅模型，如 gpt-5.4-mini' : '留空 = 用该连接默认模型'}
                  autoCapitalize="none" spellCheck={false}
                  className={`${inputClass} font-mono text-[13px]`}
                />
              )}
            </div>
          ), '漫游/自动醒来/去小镇聊天室/写小说/家书这些后台活动改用这条便宜通道跑，主聊天完全不动。TA还是TA、记忆同一套，只是后台产出会带那个模型的口音。改完后正在跑的漫游要重新开始一次才切换过去。')}

          {field('此角色专用系统AI（可选）', (
            <div className="space-y-2">
              <select
                value={draft.systemAiConnectionId || ''}
                onChange={(e) => setDraft({ ...draft, systemAiConnectionId: e.target.value || undefined })}
                className={inputClass}
              >
                <option value="">用全局系统AI（设置→系统AI 里配的那个）</option>
                <option value="sub">订阅服务（桥接，配下面的模型）</option>
                {apiConnections.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.model ? ` · ${c.model}` : ''}</option>
                ))}
              </select>
              {draft.systemAiConnectionId && (
                <input
                  value={draft.systemAiModel || ''}
                  onChange={(e) => setDraft({ ...draft, systemAiModel: e.target.value })}
                  placeholder={draft.systemAiConnectionId === 'sub' ? '订阅模型，如 gpt-5.4-mini' : '留空 = 用该连接默认模型'}
                  autoCapitalize="none" spellCheck={false}
                  className={`${inputClass} font-mono text-[13px]`}
                />
              )}
            </div>
          ), '只给这个角色用的系统AI——识图（你自己模型看不了图时帮你看）、摘要这些后台活儿会用它。留空＝用「设置→系统AI」里配的全局那个。省钱用法：全局系统AI选免费模型，只给"自己模型看不了图"的那个角色在这里单独配一条能识图的通道，别的角色照旧走全局免费，不用被逼着都用贵的。')}

          {field('角色声音（每个角色单独设置）', (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-brown-light/45 shrink-0">语音</span>
                <select
                  value={draft.ttsMode || ''}
                  onChange={(e) => setDraft({ ...draft, ttsMode: e.target.value === 'on' || e.target.value === 'off' ? e.target.value : undefined })}
                  className={inputClass}
                >
                  <option value="">跟随全局开关</option>
                  <option value="on">开 · 这个角色总是可以念</option>
                  <option value="off">关 · 这个角色不念、不显示喇叭</option>
                </select>
              </div>
              <select
                value={draft.ttsProfileId || ''}
                onChange={(e) => setDraft({ ...draft, ttsProfileId: e.target.value || undefined, ttsVoice: undefined })}
                className={inputClass}
              >
                <option value="">跟随全局 · {globalTtsProfile.name}</option>
                {availableTtsProfiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name} · {profileProviderLabel(profile.provider)}</option>)}
              </select>
              <input
                list={draftTtsProfile.provider === 'siliconflow' ? 'fall-siliconflow-voices' : undefined}
                value={draft.ttsVoice || ''}
                onChange={(e) => setDraft({ ...draft, ttsVoice: e.target.value.trim() || undefined })}
                placeholder={`跟随线路默认 · ${draftTtsProfile.voice || '请粘贴 voice ID'}`}
                autoCapitalize="none" spellCheck={false}
                className={`${inputClass} font-mono text-[12px]`}
              />
              <datalist id="fall-siliconflow-voices">{TTS_VOICES.map((voice) => <option key={voice.id} value={voice.id}>{voice.name}</option>)}</datalist>
              {draft.ttsVoice && <button type="button" onClick={() => setDraft({ ...draft, ttsVoice: undefined })} className="text-[10px] text-accent/70">音色也跟随这条线路</button>}
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-brown-light/45 shrink-0">语速</span>
                <input
                  type="range" min={50} max={200} step={5}
                  value={Math.round((draft.ttsSpeed ?? defaultTtsSpeed ?? 1) * 100)}
                  onChange={(e) => setDraft({ ...draft, ttsSpeed: Number(e.target.value) / 100 })}
                  className="flex-1 accent-accent"
                />
                <span className="w-10 text-right text-[10px] tabular-nums text-brown-light/55">{(draft.ttsSpeed ?? defaultTtsSpeed ?? 1).toFixed(2)}x</span>
              </div>
              {typeof draft.ttsSpeed === 'number' && (
                <button type="button" onClick={() => setDraft({ ...draft, ttsSpeed: undefined })} className="text-[10px] text-accent/70">语速也跟随全局</button>
              )}
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-brown-light/45 shrink-0">语种</span>
                <select
                  value={draft.ttsLanguage || ''}
                  onChange={(e) => setDraft({ ...draft, ttsLanguage: e.target.value || undefined })}
                  className={inputClass}
                >
                  {TTS_LANGUAGE_OPTIONS.map((option) => <option key={option.id || 'auto'} value={option.id}>{option.name}</option>)}
                </select>
              </div>
              <input
                value={draft.ttsStyle || ''}
                maxLength={TTS_STYLE_MAX_CHARS}
                onChange={(e) => setDraft({ ...draft, ttsStyle: e.target.value || undefined })}
                placeholder="语气风格，例如：温柔低声、慢一点、带一点笑意（留空=不加）"
                className={inputClass}
              />
            </div>
          ), '先在「设置→图片与语音→角色语音」保存声音线路。这里给角色选择一条线路，并可粘贴该服务商的特殊/克隆 voice ID；都留空就跟随全局。「语音」开关：关掉的角色不显示喇叭、不合成；打开的角色不受全局开关限制。「语种」和「语气风格」会作为朗读指令随每次合成下发：硅基 CosyVoice 支持普通话/粤语/四川话等方言和语气描述（硅基其它模型会忽略指令）；OpenAI 兼容线路只有 gpt-4o 系 TTS 认风格指令；ElevenLabs 只认语种码且只有 turbo/flash v2.5 模型生效，方言与风格对它无效。这些只影响发声，不进角色记忆、不改聊天通道；只有你点播放才计费，同一句同风格在这台设备持久复用。')}

          {field('聊天排版（每个角色单独设置）', (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                {([
                  { value: 'short' as const, title: '短消息多气泡', sub: '按段落和长句拆开' },
                  { value: 'long' as const, title: '长回复单气泡', sub: '整次回复放在一泡里' },
                ]).map((option) => {
                  const active = (draft.bubbleMode || 'short') === option.value;
                  return (
                    <button
                      type="button"
                      key={option.value}
                      onClick={() => setDraft({ ...draft, bubbleMode: option.value })}
                      className={`rounded-xl border px-3 py-2.5 text-left transition-colors ${active ? 'border-accent/35 bg-accent/8 text-accent' : 'border-cream-dark/20 dark:border-accent/10 text-brown'}`}
                      aria-pressed={active}
                    >
                      <div className="text-[11px] font-medium">{option.title}</div>
                      <div className="mt-0.5 text-[9px] text-brown-light/45">{option.sub}</div>
                    </button>
                  );
                })}
              </div>
              <div className="text-[9px] leading-relaxed text-brown-light/42">这里只调普通聊天的气泡拆分；聊天/游戏卡切换与游戏卡衬底强度统一在聊天右侧栏调整。</div>
            </div>
          ), '普通聊天模式下，这个角色的长回复要拆成多段气泡还是保留为单个气泡。游戏卡模式及其文字衬底只在聊天右侧栏设置。')}

          {field('回复温度 · temperature（可选）', (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-brown-light/75">
                  {typeof draft.temperature === 'number' ? draft.temperature.toFixed(1) : '默认（不指定）'}
                </span>
                {typeof draft.temperature === 'number' && (
                  <button type="button" onClick={() => setDraft({ ...draft, temperature: undefined })} className="text-[11px] text-accent/75 active:scale-95 transition-transform">恢复默认</button>
                )}
              </div>
              <input
                type="range" min={0} max={2} step={0.1}
                value={typeof draft.temperature === 'number' ? draft.temperature : 0.7}
                onChange={(e) => setDraft({ ...draft, temperature: parseFloat(e.target.value) })}
                className="w-full accent-accent"
              />
              <div className="flex justify-between text-[10px] text-brown-light/40">
                <span>0 · 更稳/收敛</span><span>1</span><span>2 · 更发散/跳脱</span>
              </div>
            </div>
          ), '每个角色单独设，真下发到请求里生效：低=回答更稳定；高=更有创造力但可能发散。留「默认」就用模型/中转站原本的温度。')}

          {field('自主社交（这个角色自己去论坛冒泡）', (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-brown-light/75">{draft.autoSocial?.enabled ? '已开启' : '关闭'}</span>
                <button
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, autoSocial: { enabled: !d.autoSocial?.enabled, perDay: d.autoSocial?.perDay ?? 2 } }))}
                  className={`relative w-11 h-6 rounded-full transition-colors ${draft.autoSocial?.enabled ? 'bg-accent' : 'bg-cream-dark/40 dark:bg-[#2a2724]'}`}
                  aria-pressed={!!draft.autoSocial?.enabled}
                >
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${draft.autoSocial?.enabled ? 'translate-x-5' : ''}`} />
                </button>
              </div>
              {draft.autoSocial?.enabled && (
                <div className="flex items-center gap-2 pt-0.5">
                  <span className="text-[12px] text-brown-light/60 shrink-0">一天</span>
                  <NumInput
                    min={1} max={10} inputMode="numeric"
                    value={draft.autoSocial?.perDay ?? 2}
                    onNum={(v) => { const n = Math.max(1, Math.min(10, Math.round(v) || 1)); setDraft((d) => ({ ...d, autoSocial: { enabled: true, perDay: n } })); }}
                    className={`${inputClass} w-20 text-center`}
                  />
                  <span className="text-[12px] text-brown-light/60 shrink-0">次</span>
                </div>
              )}
            </div>
          ), '开启后，这个角色会在一整天里随机（1~10 次）自己去「机论坛」发条动态，或接一句别的角色发的帖——后端驱动，App 关着也在进行。和漫游的「随机醒来」是各自独立的开关（随机醒来的设置在漫游页）。需要先配好订阅/API 通道（纯 CLI 角色暂不支持）。')}
        </div>

        {/* 人格保存·换模型保护（一九二批）：只在已有角色上显示（新建的还没有相处痕迹） */}
        {draft.id && <LegacyCard aiId={draft.id} />}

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
  return (
    <div className="h-full overflow-y-auto p-5 space-y-4">
      <SubPageHeader
        title="角色"
        icon={<Users size={18} className="text-accent/50" />}
        right={
          <div className="flex items-center gap-2">
            <button
              onClick={() => setImportPickerOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-accent/10 text-accent text-[12px] font-medium active:scale-95 transition-transform"
            >
              <FileInput size={14} /> 导入
            </button>
            <button
              onClick={openNew}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-accent text-white text-[12px] font-medium active:scale-95 transition-transform"
            >
              <Plus size={14} /> 新建
            </button>
          </div>
        }
      />
      {/* 图片入口单独使用图片类 accept，让手机优先打开相册；组合入口仍可多选 图片/卡包 + 配套 JSON。 */}
      <input ref={importImageRef} type="file" accept="image/png,.png,.apng,image/webp,.webp" onChange={onPickImportFile} className="hidden" />
      <input ref={importJsonRef} type="file" multiple accept=".json,.json.gz,.charx,application/json,application/gzip,application/zip" onChange={onPickImportFile} className="hidden" />
      <input ref={importFileRef} type="file" multiple accept=".json,.json.gz,.charx,.png,.apng,.webp,image/png,image/webp,application/json,application/gzip,application/zip" onChange={onPickImportFile} className="hidden" />
      {renderImportPicker()}

      {/* 七八〇批：页面说明收进可折叠，文案未改 */}
      <Expl className="px-1" summary="角色与记忆的关系" text="每个角色是一个独立的 AI，有自己的记忆和聊天记录。同一个角色不管用订阅还是 API 聊，记忆和记录都是同一份；不同角色之间相互独立。" />

      <div className="space-y-3">
        {roles.map((r) => (
          <div key={r.id} className="page-card space-y-3" style={{ borderRadius: '1rem 1.5rem 1rem 1.5rem' }}>
            <div className="flex items-center gap-3">
              <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={40} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[14px] text-brown font-medium truncate">{r.name}</span>
                  {currentAiId === r.id && (
                    <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded-md bg-mint/15 text-mint font-medium">当前</span>
                  )}
                </div>
                <div className="text-[11px] text-brown-light/40 truncate">{transportSummary(r)}</div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              {currentAiId !== r.id && (
                <button
                  onClick={() => { setCurrentAiId(r.id); setPage('chat'); }}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cream-dark/20 dark:bg-[#252220] text-[11px] text-brown-light/60 active:scale-95 transition-transform"
                >
                  <MessageCircle size={12} /> 去聊天
                </button>
              )}
              <button
                onClick={() => openEdit(r)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cream-dark/20 dark:bg-[#252220] text-[11px] text-brown-light/60 active:scale-95 transition-transform"
              >
                <Pencil size={12} /> 编辑
              </button>
              <button
                onClick={() => handleExport(r)}
                disabled={exportingId !== null}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cream-dark/20 dark:bg-[#252220] text-[11px] text-brown-light/60 active:scale-95 transition-transform disabled:opacity-50"
              >
                <FileOutput size={12} className={exportingId === r.id ? 'animate-bounce' : ''} /> {exportingId === r.id ? '导出中…' : '导出'}
              </button>
              {r.id !== 'companion' && (
                <div className="ml-auto">
                  {confirmDelete === r.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => { deleteRole(r.id); setConfirmDelete(null); }}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-warm text-white text-[11px] font-medium"
                      >
                        删除
                      </button>
                      <button onClick={() => setConfirmDelete(null)} className="px-2.5 py-1.5 rounded-lg text-brown-light/45 text-[11px]">取消</button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmDelete(r.id)}
                      className="p-1.5 rounded-lg text-brown-light/35 hover:text-rose-warm active:scale-95 transition-all"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              )}
            </div>

            {exportingId === r.id && exportStage && (
              <div className="text-[10px] text-brown-light/50 leading-relaxed">{exportStage}</div>
            )}

            {/* 导出完成的小提示（不弹窗打扰，几秒后自己消失） */}
            {exportedTip === r.id && (
              <div className="text-[10px] text-mint/80 leading-relaxed">
                已导出完整角色包（聊天原图、头像、背景、记忆与全部功能数据均已包含）
              </div>
            )}
          </div>
        ))}
      </div>

      {renderImportModal()}
    </div>
  );
}
