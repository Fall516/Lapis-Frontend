// ── 二二四〇批：备份体检（只验不导） ──
// 备份文件在用户手里是个死物：恢复前没法知道包里有什么、缺什么、是不是半截包——
// exportAllData 遇到断网/服务器不在线会**静默跳过** __supabase__（云端记忆）和 __server__ 块，
// 文件照样生成、看起来一切正常；而恢复对设置/角色是覆盖式且不可撤销。
// 这里做纯解析体检：不写任何存储、不发任何请求，产一张人话体检单。
// 结构口径与 utils/cache.ts 的 exportAllData/importAllData 对齐（七大块+meta键跳过表）。

import { assertWorkbenchArchiveEnvelope } from './workbenchOriginalsBackup.ts';

export interface BackupSectionReport {
  label: string;
  present: boolean;
  detail: string;
}

export interface BackupInspection {
  /** JSON 能解析且认得出是Fall备份 */
  ok: boolean;
  /** good=三大支柱齐全 partial=认得出但有缺 bad=解析失败或根本不是备份 */
  verdict: 'good' | 'partial' | 'bad';
  sections: BackupSectionReport[];
  warnings: string[];
  /** 字符数（备份以 ASCII/base64 为主，约等于字节数） */
  chars: number;
}

const mb = (chars: number) => `${Math.max(0.1, Math.round((chars / 1024 / 1024) * 10) / 10)} MB`;

export function inspectBackup(jsonStr: string): BackupInspection {
  try { return inspectBackupData(JSON.parse(jsonStr), jsonStr.length); } catch {
    return {
      ok: false, verdict: 'bad', sections: [], chars: jsonStr.length,
      warnings: ['文件不是合法 JSON——可能下载不完整或被改动过，这份不能用来恢复'],
    };
  }
}

/** 已解析备份的体检入口：导入确认页复用同一个对象，避免几十/上百 MB JSON 二次解析。 */
export function inspectBackupData(data: any, chars = 0): BackupInspection {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, verdict: 'bad', sections: [], chars, warnings: ['JSON 结构不是Fall备份的形状（顶层不是对象）'] };
  }

  const sections: BackupSectionReport[] = [];
  const warnings: string[] = [];

  // 支柱一：聊天记录（IndexedDB messages 店）
  const messages = Array.isArray(data.messages) ? data.messages : null;
  const mediaMessages = messages?.filter((message: any) =>
    (Array.isArray(message?.images) && message.images.length > 0)
    || (Array.isArray(message?.content) && message.content.some((part: any) => part?.type === 'image_url' && part?.image_url?.url)),
  ).length || 0;
  const omittedMedia = messages?.filter((message: any) => message?._imgOmitted === true || Number(message?._imgOmitted) > 0).length || 0;
  const mediaComplete = data.__backupMeta__?.includesChatMedia === true;
  sections.push({
    label: '聊天记录', present: !!messages,
    detail: messages ? `${messages.length} 条 · 含图片 ${mediaMessages} 条${mediaComplete ? ' · 原图完整模式' : ''}` : '不在包里',
  });
  if (!messages) warnings.push('聊天记录块缺失——恢复不会带回任何对话');
  else if (messages.length === 0) warnings.push('聊天记录块是空的（0 条）——若这台设备聊过天，这份备份可能不是你想要的那份');
  if (omittedMedia > 0) warnings.push(`这是旧版剥图备份：有 ${omittedMedia} 条消息的图片没有进包；文字仍可恢复，但图片无法从这份文件找回`);

  // 支柱二：角色与设置（__localStorage__ 里的 fall-app 主档）
  const ls = data.__localStorage__ && typeof data.__localStorage__ === 'object' ? data.__localStorage__ : null;
  const roleArchive = data.__roleArchive__ && typeof data.__roleArchive__ === 'object' && !Array.isArray(data.__roleArchive__)
    ? data.__roleArchive__ : null;
  let roleCount = -1;
  if (ls && typeof ls['fall-app'] === 'string') {
    try {
      const app = JSON.parse(ls['fall-app']);
      roleCount = Array.isArray(app?.state?.roles) ? app.state.roles.length : -1;
    } catch { /* 主档存在但解析不了，按下面的告警走 */ }
  }
  const hasApp = !!ls && typeof ls['fall-app'] === 'string';
  const includesLiveSettings = data.__backupMeta__?.includesLiveSettings === true;
  const archivedRoleCount = Array.isArray(roleArchive?.roles) ? roleArchive.roles.length : -1;
  const archivedRoomCount = Array.isArray(roleArchive?.rooms) ? roleArchive.rooms.length : 0;
  if (archivedRoleCount >= 0) roleCount = archivedRoleCount;
  const hasRolePillar = hasApp || archivedRoleCount > 0;
  sections.push({
    label: '角色 / 全部设置', present: hasRolePillar,
    detail: roleArchive
      ? `${hasApp ? `${Object.keys(ls || {}).length} 个设置键${includesLiveSettings ? '（导出瞬间实时全设置）' : ''} · ` : ''}${roleCount} 个实时角色 · ${archivedRoomCount} 个群聊 · 人设/预设/世界书/正则独立校验档`
      : hasApp ? `${Object.keys(ls || {}).length} 个键${roleCount >= 0 ? ` · ${roleCount} 个角色` : ''}（旧版主档）` : '不在包里',
  });
  if (!hasRolePillar) warnings.push('角色与设置主档缺失——恢复不会带回角色、API 连接和主题设置');
  else if (!hasApp && roleArchive) warnings.push('全设置主档缺失，但独立角色档仍可救回角色、人设、群聊及其依赖；主题等其它设置可能不完整');
  else if (roleCount === 0) warnings.push('主档里角色列表是空的');

  // 新版额外从实时 store 抄一份连接与模型快照，防 localStorage 配额写败时主档比页面状态旧。
  // 老包仍由 fall-app 主档恢复同一批字段，体检单明确标成兼容形态，不误报警。
  const connectionSettings = data.__connectionSettings__ && typeof data.__connectionSettings__ === 'object'
    ? data.__connectionSettings__ : null;
  const connectionCount = Array.isArray(connectionSettings?.apiConnections) ? connectionSettings.apiConnections.length : 0;
  const connectionRoleCount = Array.isArray(connectionSettings?.roles) ? connectionSettings.roles.length : 0;
  sections.push({
    label: '连接与模型', present: !!connectionSettings || hasApp,
    detail: connectionSettings
      ? `${connectionCount} 条 API 连接 · ${connectionRoleCount} 个角色通道 · 含密钥/系统AI/生图/TTS`
      : hasApp ? '随角色主设置档兼容恢复（旧版备份）' : '不在包里',
  });

  // 支柱三：云端记忆与功能数据（__supabase__；旧迁移包可能把 companion_memory 直接放顶层）
  const sb = data.__supabase__ && typeof data.__supabase__ === 'object' ? data.__supabase__ : null;
  const legacyMem = !sb && Array.isArray(data.companion_memory) ? data.companion_memory : null;
  let tableCount = 0; let totalRows = 0; let memRows = -1;
  if (sb) {
    for (const [t, rows] of Object.entries(sb)) {
      if (!Array.isArray(rows)) continue;
      tableCount += 1; totalRows += rows.length;
      if (t === 'companion_memory') memRows = rows.length;
    }
  } else if (legacyMem) { tableCount = 1; totalRows = legacyMem.length; memRows = legacyMem.length; }
  const hasCloud = tableCount > 0;
  sections.push({
    label: '云端记忆与功能数据', present: hasCloud,
    detail: hasCloud
      ? `${tableCount} 张表 · ${totalRows} 行${memRows >= 0 ? ` · 记忆主表 ${memRows} 行` : ''}${legacyMem ? '（旧迁移包形态）' : ''}`
      : '不在包里',
  });
  if (!hasCloud) warnings.push('云端记忆块缺失——导出那一刻可能没连上网或数据库没登录，这份备份救不回记忆');
  else if (memRows === 0) warnings.push('记忆主表是空的（0 行）');
  else if (memRows < 0) warnings.push('包里有云端数据但没有记忆主表 companion_memory——留意这份是不是特殊用途的包');

  // 附属块：缺了不算残，但要让用户知道
  const idbTheme = data.__starlightIdb__ && typeof data.__starlightIdb__ === 'object';
  const idbAll = data.__starlightIdbAll__ && typeof data.__starlightIdbAll__ === 'object';
  sections.push({
    label: '主题底图 / 收藏室等本机资产', present: !!(idbTheme || idbAll),
    detail: idbTheme || idbAll ? [idbTheme ? '底图方案' : '', idbAll ? '收藏室等扩展块' : ''].filter(Boolean).join(' + ') : '不在包里（老版本导出属正常）',
  });
  const books = Array.isArray(data.__books__) ? data.__books__.length : 0;
  const voices = Array.isArray(data.__voices__) ? data.__voices__.length : 0;
  sections.push({ label: '共读书 / 声音瞬间', present: books + voices > 0, detail: books + voices > 0 ? `${books} 本书 · ${voices} 段录音` : '不在包里（没导过书/录音属正常）' });
  const srv = data.__server__ && typeof data.__server__ === 'object' ? data.__server__ : null;
  // 四二六〇批：__server__ 扩容——files=服务器功能配置白名单（漫游/自动日记/额度线/世界身份/点歌凭据），
  // ombreMemories=Ombre 记忆桶行化镜像（随包只读资产，恢复不自动回灌）。体检单把每部位点名，
  // 用人话名字而不是键名，缺哪块一眼可见。
  const srvParts: [string, string][] = [
    ['assistant', '督促台'], ['renewals', '续费提醒'], ['workbench', '工作台书稿'], ['workbenchOriginals', '工作台原件'],
    ['files', '功能配置文件'], ['fileInventory', '服务器库存清单'], ['ombreMemories', 'Ombre记忆镜像'],
  ];
  sections.push({
    label: '服务器侧数据', present: !!srv,
    detail: srv
      ? srvParts
          .filter(([k]) => srv[k])
          .map(([k, name]) => (k === 'ombreMemories' && Array.isArray(srv[k]) ? `${name} ${srv[k].length} 条`
            : k === 'files' && typeof srv[k] === 'object' ? `${name} ${Object.keys(srv[k]).length} 个` : name))
          .join(' + ') || '空块'
      : '不在包里',
  });
  if (!srv) warnings.push(Number(data.__backupMeta__?.schemaVersion || 0) >= 3
    ? '服务器侧数据不在 v3 包里——这份不能算完整灾备'
    : '服务器侧数据不在包里——旧版导出时服务器不在线会出现这种情况');

  // v3 起不再接受“少一块也照样成功”。导出端只有三车道全部成功才盖 complete 章；
  // 体检端再把章、实际块与库存清单互相对照，防旧代码/手工改包把残缺文件误标完整。
  const strictV3 = Number(data.__backupMeta__?.schemaVersion || 0) >= 3;
  let strictComplete = true;
  if (strictV3) {
    const components = data.__backupMeta__?.components;
    const requiredServerParts = ['assistant', 'renewals', 'files', 'fileInventory', 'ombreMemories'];
    // 6890 replaced the legacy public workbench snapshot with a private originals manifest.
    // Check either supported representation; never require a removed legacy field in a new export.
    const workbench = srv?.workbenchOriginals;
    let hasWorkbench = !!srv?.workbench && Array.isArray(srv.workbench.projects);
    if (Object.hasOwn(srv || {}, 'workbenchOriginals')) {
      try { assertWorkbenchArchiveEnvelope(workbench); hasWorkbench = true; }
      catch { hasWorkbench = false; }
    }
    const actualServerParts = srv ? Object.keys(srv).sort() : [];
    const declaredServerParts = Array.isArray(components?.serverParts) ? [...components.serverParts].sort() : [];
    const actualCloudTables = sb ? Object.keys(sb).sort() : [];
    const declaredCloudTables = Array.isArray(components?.supabaseTables) ? [...components.supabaseTables].sort() : [];
    const inventoryComplete = srv?.fileInventory?.complete === true
      && Array.isArray(srv?.fileInventory?.unknown) && srv.fileInventory.unknown.length === 0
      && Array.isArray(srv?.fileInventory?.errors) && srv.fileInventory.errors.length === 0;
    const checks: Array<[boolean, string]> = [
      [data.__backupMeta__?.complete === true, '完整性总章缺失'],
      [!!messages, '聊天 IndexedDB 块缺失'],
      [hasApp && !!roleArchive && !!connectionSettings, '实时设置/角色/连接独立档缺失'],
      [!!data.__starlightIdb__ && !!data.__starlightIdbAll__, '主题或本机资产块缺失'],
      [Array.isArray(data.__books__) && Array.isArray(data.__voices__), '共读书或录音清单缺失'],
      [requiredServerParts.every((part) => actualServerParts.includes(part)), '服务器侧部位不齐'],
      [hasWorkbench, '工作台原件或旧版书稿清单缺失或不完整'],
      [inventoryComplete, '服务器文件库存未通过'],
      [JSON.stringify(actualServerParts) === JSON.stringify(declaredServerParts), '服务器部位与清单不一致'],
      [actualCloudTables.length > 0 && JSON.stringify(actualCloudTables) === JSON.stringify(declaredCloudTables), '云端表与清单不一致'],
    ];
    for (const [ok, label] of checks) {
      if (!ok) { strictComplete = false; warnings.push(`v3 完整备份校验失败：${label}`); }
    }
    sections.push({
      label: '完整性封印', present: strictComplete,
      detail: strictComplete
        ? `v3 三车道全部验真 · 云端 ${actualCloudTables.length} 张表 · 服务器 ${srv?.fileInventory?.included?.length || 0} 个文件`
        : 'v3 清单与实际内容不一致，禁止把这份当作完整灾备',
    });
  }

  // 认不认得出：三支柱或任一专属块在场即认
  const recognized = !!messages || hasRolePillar || !!connectionSettings || hasCloud || idbTheme || !!srv;
  if (!recognized) {
    return { ok: false, verdict: 'bad', sections, chars, warnings: ['认不出这是Fall的备份文件（七大块一个都没有）'] };
  }
  const pillars = [!!messages, hasRolePillar, hasCloud];
  const verdict: BackupInspection['verdict'] = pillars.every(Boolean) && (!strictV3 || strictComplete) ? 'good' : 'partial';
  return { ok: true, verdict, sections, warnings, chars };
}

/** 体检单标题行（页面与测试共用口径）。 */
export function inspectionHeadline(r: BackupInspection): string {
  if (r.verdict === 'bad') return '这份文件不能用来恢复';
  if (r.verdict === 'partial') return `能认出是Fall备份（约 ${mb(r.chars)}），但有缺块——恢复前先看清下面的告警`;
  return `备份完整（约 ${mb(r.chars)}）：聊天原文与图片、角色设置、云端记忆三大件都在`;
}
