import { fetchRelayCompletion } from './relayCompletionTransport';
import type { GachaPrize } from '../stores/arcadeStore';
import { resolveCabinetIds } from './pixelRoom';
import { apiRelayEconomyFields } from './gameAi';

export interface CabinetRoleConn { baseUrl: string; apiKey: string; model: string }

export async function chooseCabinetByRole(args: {
  conn: CabinetRoleConn;
  roleName: string;
  persona?: string;
  prizes: GachaPrize[];
  currentIds: string[] | null | undefined;
  newlyDrawnIds?: string[];
}): Promise<{ ids: string[]; note: string }> {
  const inventory = args.prizes.slice(0, 80);
  const available = new Set(inventory.map((p) => p.id));
  const current = resolveCabinetIds(inventory, args.currentIds);
  const lines = inventory.map((p) => `${p.id} | ${p.rarity} | ${p.name} | ${p.desc}`).join('\n');
  const system = `${args.persona ? `${args.persona}\n\n` : ''}你是${args.roleName}。现在由你自己决定房间展示架要摆什么。展示架默认是空的，只有你明确选中的收藏品才会显示；你可以不摆、撤下旧的、保留旧的，或换成新的。最多6件。只输出严格JSON：{"ids":["收藏品id"],"note":"一句很短的布置理由"}。ids必须来自清单，可以是空数组。`;
  const user = `目前展示：${current.length ? current.join(', ') : '空'}\n刚抽到：${(args.newlyDrawnIds || []).join(', ') || '无'}\n全部收藏：\n${lines || '（没有收藏）'}`;
  const r = await fetchRelayCompletion('/api/relay-complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      baseUrl: args.conn.baseUrl, apiKey: args.conn.apiKey, model: args.conn.model,
      system, purpose: 'game-background', ...apiRelayEconomyFields(args.conn), messages: [{ role: 'user', content: user }], maxTokens: 180,
    }),
  }, { fetcher: fetch });
  const body: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String(body?.error || '角色暂时没有布置成功'));
  const raw = String(body?.text || '').replace(/```(?:json)?|```/gi, '').trim();
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('角色这次没有给出可用的布置清单');
  const parsed = JSON.parse(match[0]);
  const candidates: string[] = Array.isArray(parsed?.ids)
    ? parsed.ids.map((id: unknown) => String(id)).filter((id: string) => available.has(id))
    : [];
  const ids: string[] = [...new Set<string>(candidates)].slice(0, 6);
  return { ids, note: String(parsed?.note || '').replace(/\s+/g, ' ').slice(0, 100) };
}
