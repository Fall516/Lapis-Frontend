// 一二四〇批·Bark 钥匙换新一键传播。
// 立法背景：一一九〇批（默认 barkKey 泄漏根治）要求用户轮换 Bark 设备钥匙，巡查随即发现真缺口——
// 设置页保存新钥只写本地 store（setBarkKey 全项目唯一调用点就是那颗保存钮），而服务器侧有六处
// 各自存了一份钥匙副本，无一跟着更新：
//   ① auto_wake_config（唤醒/社交推送的钥匙，也是 体检哨兵/记忆结构哨兵/家书/工作台 的取钥源）
//   ② roam_sessions（进行中的漫游，回程 Bark 用行里冻结的钥匙）
//   ③ 督促台 cfg（服务器 data 文件，到点提醒推送）
//   ④ 续费提醒（每条 item 冻结一把钥匙）
//   ⑤ 宠物自主出门自动档（含在途自主行程）
//   ⑥ 每日规划自动档（data/app-kv.json 'auto-dayplan'，走 PEEK 钥匙门禁）
// 用户轮换后这些推送与医生告警全拿死钥静默失败——有的等 App 重启才自愈（①），有的永不自愈（③④⑥）。
// 现行法：保存钥匙时六路 best-effort 扇出（互不阻塞、单路失败不拦别路），返回一份人话报告给设置页做微提示。
// 边界：只同步"服务器侧存档"；别的设备浏览器里的本地钥匙管不到，仍需各自在 设置→通知→Bark 重填。
import { useAppStore } from '../stores/appStore';
import { supabase } from './supabase';
import { syncAllAutoWake } from './autoWake';
import { syncPetAutoConnectionIfEnabled } from './petConnections';

export interface BarkPropagateReport { ok: string[]; failed: string[]; skipped: string[] }

export async function propagateBarkKeyToServer(): Promise<BarkPropagateReport> {
  const report: BarkPropagateReport = { ok: [], failed: [], skipped: [] };
  const key = useAppStore.getState().barkKey || '';
  const step = async (name: string, fn: () => Promise<void>) => {
    try { await fn(); report.ok.push(name); } catch { report.failed.push(name); }
  };

  // ① 唤醒/社交（auto_wake_config）＝哨兵与家书/工作台的取钥源。复用启动时的全量同步。
  await step('唤醒与社交', () => syncAllAutoWake());

  // ② 进行中的漫游会话：与 syncRoleIdentityPrompts 更新 system_prompt 同款直写。
  await step('漫游', async () => {
    const { error } = await supabase.from('roam_sessions').update({ bark_key: key || null }).not('ai_id', 'is', null);
    if (error) throw error;
  });

  // ③ 督促台：cfg 合并只认传入的字符串字段，最小载荷只换钥匙、不动角色/头像配置。
  await step('督促台', async () => {
    const r = await fetch('/api/assistant/op', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'cfg', cfg: { barkKey: key } }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  });

  // ④ 续费提醒：走专用 rekey 操作。绝不能拿 upsert 换钥——它会按"今天"重算 days 模式的到期日。
  await step('续费提醒', async () => {
    const r = await fetch('/api/renewals/op', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'rekey', barkKey: key }),
      signal: AbortSignal.timeout(10000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d?.ok !== true) throw new Error(String(d?.error || `HTTP ${r.status}`));
  });

  // ⑤ 宠物自主出门：既有"开着才刷新"的同步（payload 自带当前 barkKey，顺带修在途自主行程的钥匙）。
  await step('宠物出门', async () => { await syncPetAutoConnectionIfEnabled(); });

  // ⑥ 每日规划自动档：配置在服务器 app-kv（PEEK 钥匙门禁）。没配 peek 钥匙的设备够不着，如实记跳过。
  const peek = (localStorage.getItem('peek-key') || '').trim();
  if (!peek) {
    report.skipped.push('每日规划自动档');
  } else {
    await step('每日规划自动档', async () => {
      const q = `key=${encodeURIComponent(peek)}`;
      const cur = await (await fetch(`/api/app-kv?${q}&k=auto-dayplan`, { signal: AbortSignal.timeout(10000) })).json();
      const all = (cur?.value && typeof cur.value === 'object') ? cur.value : null;
      if (!all) return; // 从没开过自动档＝无档可换
      let changed = false;
      for (const id of Object.keys(all)) {
        if (all[id] && typeof all[id] === 'object' && all[id].barkKey !== key) { all[id].barkKey = key; changed = true; }
      }
      if (!changed) return;
      const d = await (await fetch(`/api/app-kv?${q}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ k: 'auto-dayplan', value: all }),
        signal: AbortSignal.timeout(10000),
      })).json();
      if (d?.ok !== true) throw new Error(String(d?.error || '写回失败'));
    });
  }

  return report;
}
