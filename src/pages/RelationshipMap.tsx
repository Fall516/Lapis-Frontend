import { useEffect, useMemo, useState } from 'react';
import { Waypoints, MessageCircle, X } from 'lucide-react';
import { EditorialHeader } from '../components/EditorialHeader';
import { Expl } from '../components/Expl';
import { RoleAvatar } from '../components/RoleAvatar';
import { useAppStore, type Role } from '../stores/appStore';
import { supabase } from '../utils/supabase';
import { spokeRelationLabel } from '../utils/relationshipMapLabel';
import { StarlightConstellation, FallSeedGlyph } from '../components/StarlightConstellation';

// 角色关系网：把「我」放正中心，各角色头像沿圆周环绕，中心到每个角色画一条连线；
// 同一个群里的角色之间再补一条更淡的「同群/认识」连线。
// 一〇七批·接活水：服务器每周低峰给每对角色蒸"互相的印象"进记忆（category='角色印象'，
// 标签编在 source_id=`rel:<对方id>:<标签>:<周期>`）——这里读出来：角色之间的连线带关系标签、
// 详情卡显示 TA 眼里的别人/别人眼里的 TA，每周随新印象自然演变。没蒸出来之前和从前一样安静。
// Role 目前没有专门的「关系/称呼」字段，取角色 persona 当简介；若日后加了 relation 之类字段会自动读出。
// 五五九〇批：连线上的「未设定」是空壳感真凶——库里其实已有相处认识
// （memory_continuity_cards.relationship_summary，蒸馏接力卡既有字段），只是这页没读。
// 有则写成连线标签+详情正文；没有就留白，绝不写「未设定」。零新调用零新表。

// 一条"谁对谁"的最新印象
interface Impression { label: string; content: string; at: string }
// 读全部角色印象记忆并按 方向(aiId>otherId) 取最新一条
async function fetchImpressions(): Promise<Map<string, Impression>> {
  const out = new Map<string, Impression>();
  try {
    const { data } = await supabase.from('companion_memory')
      .select('ai_id,content,source_id,created_at')
      .eq('category', '角色印象').eq('archived', false)
      .order('created_at', { ascending: false }).limit(200);
    for (const m of (data as any[]) || []) {
      const sm = String(m?.source_id || '').match(/^rel:([^:]+):([^:]+):/);
      if (!sm) continue;
      const key = `${m.ai_id}>${sm[1]}`;
      if (!out.has(key)) out.set(key, { label: sm[2], content: String(m.content || ''), at: String(m.created_at || '') });
    }
  } catch { /* 读不到就当还没蒸过 */ }
  return out;
}

// 五五九〇批：接力卡上「已经形成的相处认识」——蒸馏层既有字段，本页以前没读。
async function fetchBondNotes(aiIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(aiIds.map(String).filter(Boolean))];
  if (!ids.length) return out;
  try {
    const { data, error } = await supabase.from('memory_continuity_cards')
      .select('ai_id,relationship_summary')
      .in('ai_id', ids);
    if (error) return out;
    for (const row of (data as any[]) || []) {
      const text = String(row?.relationship_summary || '').trim();
      if (row?.ai_id && text) out.set(String(row.ai_id), text);
    }
  } catch { /* 表未部署或读失败：连线保持安静，不写未设定 */ }
  return out;
}

// 从角色字段里尽力取一个「关系/称呼」标签（现无此字段→留空，交给相处认识或留白）。做成宽松取值，日后加字段即生效。
function relationOf(r: Role): string {
  const any = r as unknown as Record<string, unknown>;
  const v = any.relation ?? any.relationship ?? any['关系'] ?? any['称呼'] ?? any.identity;
  return typeof v === 'string' ? v.trim() : '';
}

// persona 首句当"一句简介"，截断防溢出。
function introOf(r: Role): string {
  const p = (r.persona || '').trim();
  if (!p) return '';
  const first = p.split(/[。！？!?\n]/)[0]?.trim() || p;
  return first.length > 48 ? first.slice(0, 48) + '…' : first;
}

export function RelationshipMap() {
  const roles = useAppStore((s) => s.roles);
  const rooms = useAppStore((s) => s.rooms);
  const userProfile = useAppStore((s) => s.userProfile);
  const userAvatarFallback = useAppStore((s) => s.avatar.user);

  const [selected, setSelected] = useState<Role | null>(null);
  const [impressions, setImpressions] = useState<Map<string, Impression>>(new Map());
  const [bonds, setBonds] = useState<Map<string, string>>(new Map());
  const roleIdsKey = roles.map((r) => r.id).join('|');
  useEffect(() => {
    const ids = roleIdsKey ? roleIdsKey.split('|') : [];
    void Promise.all([fetchImpressions(), fetchBondNotes(ids)]).then(([imp, notes]) => {
      setImpressions(imp);
      setBonds(notes);
    });
  }, [roleIdsKey]);

  const N = roles.length;

  // 节点数越多→头像越小、半径越大，始终塞得下不溢出。r 为半径(占正方形边长的百分比)。
  const sizing = useMemo(() => {
    if (N <= 5) return { av: 54, r: 32 };
    if (N <= 8) return { av: 46, r: 35 };
    if (N <= 12) return { av: 39, r: 37 };
    if (N <= 18) return { av: 32, r: 39 };
    return { av: 26, r: 40 };
  }, [N]);
  const centerAv = Math.min(76, Math.max(56, Math.round(sizing.av * 1.4)));

  // 各角色节点在正方形里的百分比坐标（12点方向起，顺时针均分）。
  const nodes = useMemo(() => {
    return roles.map((r, i) => {
      const ang = ((-90 + (360 * i) / Math.max(1, N)) * Math.PI) / 180;
      const x = 50 + sizing.r * Math.cos(ang);
      const y = 50 + sizing.r * Math.sin(ang);
      // 关系标签落在中心与节点之间偏外一点。
      const lf = 0.6;
      const lx = 50 + sizing.r * lf * Math.cos(ang);
      const ly = 50 + sizing.r * lf * Math.sin(ang);
      return { role: r, x, y, lx, ly };
    });
  }, [roles, N, sizing.r]);

  // 角色两两之间的淡连线：同群的，加上"蒸出过互相印象"的（不同群但打过交道也该有线）。
  // 有印象的线在中点带一枚关系标签小药丸（两个方向哪个新用哪个）。
  const groupLines = useMemo(() => {
    const posById = new Map(nodes.map((n) => [n.role.id, n]));
    const seen = new Set<string>();
    const lines: { x1: number; y1: number; x2: number; y2: number; mx: number; my: number; label: string }[] = [];
    const pushPair = (idA: string, idB: string) => {
      const key = idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
      if (seen.has(key) || !posById.has(idA) || !posById.has(idB)) return;
      seen.add(key);
      const a = posById.get(idA)!;
      const b = posById.get(idB)!;
      const i1 = impressions.get(`${idA}>${idB}`);
      const i2 = impressions.get(`${idB}>${idA}`);
      const label = (i1 && i2) ? (i1.at >= i2.at ? i1.label : i2.label) : (i1?.label || i2?.label || '');
      lines.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, label });
    };
    for (const room of rooms) {
      const mem = (room.memberIds || []).filter((id) => posById.has(id));
      for (let i = 0; i < mem.length; i++) {
        for (let j = i + 1; j < mem.length; j++) pushPair(mem[i], mem[j]);
      }
    }
    for (const key of impressions.keys()) {
      const [a, b] = key.split('>');
      if (a && b) pushPair(a, b);
    }
    return lines;
  }, [nodes, rooms, impressions]);

  const relationSphereItems = useMemo(() => roles.map((r) => {
    const links = groupLines.filter((line) => {
      const node = nodes.find((n) => n.role.id === r.id);
      return node && (Math.abs(line.x1 - node.x) < 0.01 || Math.abs(line.x2 - node.x) < 0.01);
    }).length;
    return {
      id: r.id,
      label: r.name,
      value: links,
      color: r.color || '#bf8568',
      detail: bonds.get(r.id) || relationOf(r) || introOf(r) || '还没有形成可展示的相处认识。',
    };
  }), [roles, groupLines, nodes, bonds]);

  const enterChat = (id: string) => {
    const st = useAppStore.getState();
    st.setCurrentAiId(id);
    st.setPage('chat');
  };

  const userName = userProfile.name?.trim() || '我';
  const userAvatar = userProfile.avatar || userAvatarFallback || '';

  return (
    <div className="h-full overflow-y-auto overflow-x-hidden px-5 pt-3 pb-5 space-y-4 geo-pattern">
      {/* 一一四〇批：旧 SubPageHeader 平头换全站统一编辑刊头（金焦点=在网里的角色数） */}
      <EditorialHeader
        kicker="Relations"
        title="关系网"
        subtitle="我在Fall花心，真实相处沿绒丝连向大家"
        focusValue={N}
        focusLabel="souls"
      />

      {/* 七八〇批：图例说明收进可折叠，文案未改 */}
      <Expl className="px-0.5" summary="这张图怎么读" text="「我」是Fall花心，各角色像绒籽环绕四周。实线是我与每个人的关系，线上的字来自已经形成的相处认识（没有就不写）。淡淡的虚线表示他们在同一个群里、彼此认识；不会为了画面好看凭空连线。点头像看详情。" />

      <StarlightConstellation
        items={relationSphereItems}
        center={N}
        centerSub="关系节点"
        ariaLabel="关系网3DFall绒籽星球"
        caption="有连接的角色更亮；进入完整3D后可点绒簇回到原角色详情"
        onSelect={(item) => {
          const target = roles.find((r) => r.id === item.id);
          if (target) setSelected(target);
        }}
      />

      {/* 关系网画布：细线玻璃卡，日夜都好看 */}
      <div className="hidden glass-v4 rounded-3xl p-3" data-memory-overview="starlight-constellation" aria-hidden="true">
        <div className="relative mx-auto w-full max-w-[420px]" style={{ aspectRatio: '1 / 1' }}>
          {/* 连线层（SVG 在底，头像在上）。viewBox 0-100 映射到正方形；线用 non-scaling-stroke 保持细。 */}
          <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden>
            {/* 同群淡虚线：neutral hairline，日夜各一档，深色底也看得见 */}
            <g className="text-[#6e6052]/40 dark:text-white/30" stroke="currentColor">
              {groupLines.map((l, i) => (
                <line
                  key={`g${i}`}
                  x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2}
                  strokeWidth={1}
                  strokeDasharray="1.6 2.6"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </g>
            {/* 中心→角色实线：用各自 color 点缀，克制的透明度；两端各留出头像半径不戳进头像里 */}
            {nodes.map((n) => (
              <line
                key={`c${n.role.id}`}
                x1={50} y1={50} x2={n.x} y2={n.y}
                stroke={n.role.color || '#bf8568'}
                strokeOpacity={0.55}
                strokeWidth={1.6}
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {/* Fall绒冠只包住已有角色节点；真正的关系仍只由上面的既有实线/虚线表达。 */}
            <FallSeedGlyph x={50} y={50} size={8} color="#c8a470" opacity={0.2} emphasis />
            {nodes.map((n) => (
              <FallSeedGlyph key={`seed-${n.role.id}`} x={n.x} y={n.y} size={N > 12 ? 3.2 : 4.8} color={n.role.color || '#bf8568'} opacity={0.3} emphasis={N <= 8} />
            ))}
          </svg>

          {/* 角色之间的关系标签（一〇七批·每周印象蒸馏出的，落在他们连线中点） */}
          {groupLines.filter((l) => l.label).map((l, i) => (
            <div
              key={`rl${i}`}
              className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
              style={{ left: `${l.mx}%`, top: `${l.my}%` }}
            >
              <span className="inline-block px-1.5 py-[1px] rounded-full text-[8.5px] leading-tight whitespace-nowrap bg-white/60 dark:bg-black/30 backdrop-blur-sm border border-[#6e6052]/12 dark:border-white/12 v4-faint">
                {l.label}
              </span>
            </div>
          ))}

          {/* 关系标签（HTML 小药丸，落在连线上）。五五九〇：没字就不画，禁「未设定」。 */}
          {N > 0 && nodes.map((n) => {
            const rel = spokeRelationLabel(relationOf(n.role), bonds.get(n.role.id) || '');
            if (!rel) return null;
            return (
              <div
                key={`lb${n.role.id}`}
                className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                style={{ left: `${n.lx}%`, top: `${n.ly}%` }}
              >
                <span
                  className="inline-block px-1.5 py-[1px] rounded-full text-[9px] leading-tight whitespace-nowrap bg-white/70 dark:bg-black/35 backdrop-blur-sm border border-[#6e6052]/15 dark:border-white/15 v4-sub"
                >
                  {rel}
                </span>
              </div>
            );
          })}

          {/* 中心：我 */}
          <div className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center" style={{ left: '50%', top: '50%' }}>
            <div className="v4-avatar-ring">
              <RoleAvatar name={userName} avatar={userAvatar} color="#9b8b7a" size={centerAv} />
            </div>
            <span className="mt-1 text-[11px] v4-ink font-serif max-w-[84px] truncate text-center">{userName}</span>
          </div>

          {/* 各角色节点 */}
          {nodes.map((n) => (
            <button
              key={n.role.id}
              onClick={() => setSelected(n.role)}
              className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center active:scale-95 transition-transform"
              style={{ left: `${n.x}%`, top: `${n.y}%` }}
            >
              <div className="v4-avatar-ring">
                <RoleAvatar name={n.role.name} color={n.role.color} avatar={n.role.avatar} size={sizing.av} />
              </div>
              <span className="mt-0.5 text-[10px] v4-sub max-w-[68px] truncate text-center">{n.role.name}</span>
            </button>
          ))}

          {N === 0 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 v4-faint">
              <Waypoints size={26} />
              <span className="text-[12px]">还没有角色</span>
            </div>
          )}
        </div>
      </div>

      {N <= 1 && (
        <p className="text-[11px] v4-faint text-center px-4 leading-relaxed">
          多添几位角色、把他们拉进同一个群，这张关系网就会热闹起来。
        </p>
      )}

      {/* 角色详情小卡（glass 细线卡） */}
      {selected && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center pgy-overlay" onClick={() => setSelected(null)}>
          <div className="absolute inset-0" />
          <div className="relative w-full max-w-xs m-5 modal-sheet backdrop-blur-xl rounded-2xl p-5 space-y-3 border modal-line" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setSelected(null)} className="absolute right-2 top-2 min-w-9 min-h-9 inline-flex items-center justify-center v4-faint hover:v4-ink" aria-label="关闭关系详情"><X size={18} /></button>
            <div className="flex items-center gap-3">
              <div className="v4-avatar-ring">
                <RoleAvatar name={selected.name} color={selected.color} avatar={selected.avatar} size={48} />
              </div>
              <div className="min-w-0">
                <div className="text-[15px] v4-ink font-serif truncate">{selected.name}</div>
                {spokeRelationLabel(relationOf(selected), bonds.get(selected.id) || '') ? (
                  <div className="text-[11px] v4-faint mt-0.5">
                    关系 · {spokeRelationLabel(relationOf(selected), bonds.get(selected.id) || '')}
                  </div>
                ) : null}
              </div>
            </div>

            <p className="text-[12.5px] v4-sub leading-relaxed max-h-[38vh] overflow-y-auto whitespace-pre-wrap">
              {introOf(selected) || '还没有写下简介。'}
            </p>

            {bonds.get(selected.id) ? (
              <p className="text-[11.5px] v4-sub leading-relaxed border-t border-[#6e6052]/12 dark:border-white/10 pt-2.5">
                <span className="v4-faint">TA 眼里的我们 · </span>
                {bonds.get(selected.id)}
              </p>
            ) : null}

            {/* TA 和其他人（一〇七批）：每周蒸出的互相印象，有才显示 */}
            {(() => {
              const items: { title: string; label: string; content: string }[] = [];
              for (const other of roles) {
                if (other.id === selected.id) continue;
                const mine = impressions.get(`${selected.id}>${other.id}`);
                const theirs = impressions.get(`${other.id}>${selected.id}`);
                if (mine) items.push({ title: `TA 眼里的${other.name}`, label: mine.label, content: mine.content });
                if (theirs) items.push({ title: `${other.name} 眼里的 TA`, label: theirs.label, content: theirs.content });
              }
              if (!items.length) return null;
              return (
                <div className="space-y-1.5 max-h-[26vh] overflow-y-auto border-t border-[#6e6052]/12 dark:border-white/10 pt-2.5">
                  {items.map((it, i) => (
                    <div key={i} className="text-[11px] leading-relaxed">
                      <span className="v4-faint">{it.title}</span>
                      <span className="ml-1.5 inline-block px-1.5 rounded-full text-[9px] bg-white/60 dark:bg-black/30 border border-[#6e6052]/12 dark:border-white/12 v4-faint">{it.label}</span>
                      <div className="v4-sub mt-0.5">{it.content}</div>
                    </div>
                  ))}
                </div>
              );
            })()}

            <button
              onClick={() => { enterChat(selected.id); setSelected(null); }}
              className="w-full py-2.5 rounded-xl bg-accent/15 hover:bg-accent/25 text-accent text-[13px] flex items-center justify-center gap-1.5 transition-colors"
            >
              <MessageCircle size={15} /> 进入聊天
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
