import { fetchRelayCompletion } from '../utils/relayCompletionTransport';
import { create } from 'zustand';
import { useAppStore } from './appStore';
import { apiRelayEconomyFields } from '../utils/gameAi';
import { useArcade } from './arcadeStore';
import { noteStreak, gameEchoLine } from '../utils/gameMilestone';
import { makeDeck, shuffle, isBlackjack, dealerShouldHit, settle, type Card, type Outcome } from '../utils/blackjack';

// 21点对局：算法发牌/判点/管庄家/定胜负，角色只当"庄家/牌友"说句符合性格的话(不给它看你的牌里有什么、不作弊)。
interface Conn { baseUrl: string; apiKey: string; model: string }
// echo：二七五〇批·按桶冻结的往局回忆行（页面开局经 bucketEcho 取，同桶字节不变）
export interface BjRole { aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string }

export const OUTCOME_TXT: Record<Outcome, string> = {
  player_bj: '黑杰克！你赢了', player_win: '你赢了', dealer_bust: '庄家爆牌，你赢了',
  push: '平局', dealer_win: '这局庄家赢', player_bust: '你爆了',
};
const CANNED: Record<Outcome, string[]> = {
  player_bj: ['哇，黑杰克！服了你～', '开局王炸，运气真好'],
  player_win: ['这局你赢，厉害', '算你厉害，下局再战'],
  dealer_bust: ['哎我爆了…便宜你了', '啧，手气差，你赢'],
  push: ['打平，谁也不欠谁', '平局，再来一把？'],
  dealer_win: ['这局我赢啦，嘿嘿', '承让承让～'],
  player_bust: ['爆咯，是不是太贪心啦', '哎呀爆了，下把稳一点'],
};
function cannedSay(o: Outcome, seed: number): string { const p = CANNED[o]; return p[seed % p.length]; }

// 连胜记账(角色=庄家)：庄家赢/玩家爆=角色赢；平局不动。破自己的连胜纪录时自动留一条里程碑记忆。
function noteBjStreak(aiId: string, o: Outcome): void {
  const r = (o === 'dealer_win' || o === 'player_bust') ? 'win' : o === 'push' ? 'draw' : 'lose';
  noteStreak(aiId, 'blackjack', r);
}

// 二二四一批·点评通道经济化：这局结果从 system 挪进 user(user 本来就带)，system 字节稳定；
// 一局只说一句、"再来一局"是重新 startGame——钥匙用漫游同款 2 小时桶 bg:blackjack:<aiId>:<小时桶>，
// 同一角色两小时内连玩几把共用一条桥接线程，人设只付一次，庄家还记得刚才几把的输赢。
async function fetchSay(role: BjRole, o: Outcome, seed: number): Promise<string> {
  if (!role.conn || !role.conn.baseUrl || !role.conn.apiKey) return cannedSay(o, seed);
  const system = `你在陪ta玩21点，你是牌桌对面的「${role.name}」(庄家)。${role.persona ? '关于你：' + role.persona.slice(0, 1800) + '。' : ''}${role.echo ? gameEchoLine(role.echo) + ' ' : ''}每局结束，你用自己的语气说**一句**短短的反应(得意/安慰/调侃都行)，不超过22字。只回这一句，别解释、别引号。`;
  const conversationKey = `bg:blackjack:${role.aiId}:${Math.floor(Date.now() / (2 * 3600 * 1000))}`;
  try {
    const resp = await fetchRelayCompletion('/api/relay-complete', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: role.conn.baseUrl, apiKey: role.conn.apiKey, model: role.conn.model, system, purpose: 'game-background', ...apiRelayEconomyFields(role.conn), conversationKey, messages: [{ role: 'user', content: `结果：${OUTCOME_TXT[o]}，说句话吧` }], maxTokens: 50 }),
      relayTimeoutMs: 12000,
    }, { fetcher: fetch });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok) return cannedSay(o, seed);
    const u = res?.usage; if (u) useAppStore.getState().addRelayTokenUsage(u, role.aiId);
    const say = String(res?.text || '').replace(/^["「『]|["」』]$/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);
    return say || cannedSay(o, seed);
  } catch { return cannedSay(o, seed); }
}

interface BjState {
  phase: 'idle' | 'player' | 'over';
  deck: Card[]; player: Card[]; dealer: Card[];
  outcome: Outcome | null; revealed: boolean;
  aiId: string; name: string; color?: string; persona?: string; conn?: Conn; echo?: string;
  say: string; thinking: boolean;
  startGame: (role: BjRole) => void;
  hit: () => void;
  stand: () => void;
  reset: () => void;
}

export const useBlackjack = create<BjState>((set, get) => ({
  phase: 'idle', deck: [], player: [], dealer: [], outcome: null, revealed: false,
  aiId: '', name: '', color: undefined, persona: undefined, conn: undefined, say: '', thinking: false,

  startGame: (role) => {
    useArcade.getState().recordPlay(role.aiId, 'blackjack'); // 局数入档 + 首次玩留里程碑记忆
    const deck = shuffle(makeDeck());
    const player = [deck.pop()!, deck.pop()!];
    const dealer = [deck.pop()!, deck.pop()!];
    const immediate = isBlackjack(player) || isBlackjack(dealer);
    const base = { deck, player, dealer, aiId: role.aiId, name: role.name, color: role.color, persona: role.persona, conn: role.conn, echo: role.echo, say: '' };
    if (immediate) {
      const o = settle(player, dealer);
      noteBjStreak(role.aiId, o);
      set({ ...base, phase: 'over', outcome: o, revealed: true, thinking: true });
      void fetchSay(role, o, player.length + dealer.length).then((say) => set({ say, thinking: false }));
    } else {
      set({ ...base, phase: 'player', outcome: null, revealed: false, thinking: false });
    }
  },

  hit: () => {
    const st = get();
    if (st.phase !== 'player') return;
    const deck = [...st.deck]; const player = [...st.player, deck.pop()!];
    const o = settle(player, st.dealer); // 只有爆了才会在这步定胜负
    if (o === 'player_bust') {
      noteBjStreak(st.aiId, o);
      set({ deck, player, phase: 'over', outcome: o, revealed: true, thinking: true });
      const role: BjRole = { aiId: st.aiId, name: st.name, color: st.color, persona: st.persona, conn: st.conn, echo: st.echo };
      void fetchSay(role, o, player.length).then((say) => set({ say, thinking: false }));
    } else {
      set({ deck, player });
    }
  },

  stand: () => {
    const st = get();
    if (st.phase !== 'player') return;
    const deck = [...st.deck]; const dealer = [...st.dealer];
    while (dealerShouldHit(dealer) && deck.length) dealer.push(deck.pop()!);
    const o = settle(st.player, dealer);
    noteBjStreak(st.aiId, o);
    set({ deck, dealer, phase: 'over', outcome: o, revealed: true, thinking: true });
    const role: BjRole = { aiId: st.aiId, name: st.name, color: st.color, persona: st.persona, conn: st.conn, echo: st.echo };
    void fetchSay(role, o, dealer.length).then((say) => set({ say, thinking: false }));
  },

  reset: () => set({ phase: 'idle', deck: [], player: [], dealer: [], outcome: null, revealed: false, say: '', thinking: false }),
}));
