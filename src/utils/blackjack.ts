// 21点(Blackjack)纯逻辑引擎。「算法管对错·角色管个性」：发牌/点数/庄家规则/胜负全由算法定，
// 角色只当庄家说句符合性格的话。纯函数、可单测。
export interface Card { rank: number; suit: number } // rank 1-13(A=1,J=11,Q=12,K=13)，suit 0-3

export function makeDeck(): Card[] {
  const d: Card[] = [];
  for (let r = 1; r <= 13; r++) for (let s = 0; s < 4; s++) d.push({ rank: r, suit: s });
  return d;
}
export function shuffle(deck: Card[]): Card[] {
  const d = [...deck];
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}

// 一手牌的点数：A 先当 11，爆了再降成 1；soft=还有一张 A 当着 11(可安全再要牌)。
export function handValue(cards: Card[]): { total: number; soft: boolean } {
  let total = 0, aces = 0;
  for (const c of cards) {
    if (c.rank === 1) { total += 11; aces++; }
    else total += c.rank >= 10 ? 10 : c.rank;
  }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return { total, soft: aces > 0 };
}

export function isBlackjack(cards: Card[]): boolean {
  return cards.length === 2 && handValue(cards).total === 21;
}

// 庄家规则：点数 < 17 就要牌(所有 17 都停，含软17)。
export function dealerShouldHit(cards: Card[]): boolean {
  return handValue(cards).total < 17;
}

export type Outcome = 'player_bj' | 'player_win' | 'dealer_bust' | 'push' | 'dealer_win' | 'player_bust';

export function settle(player: Card[], dealer: Card[]): Outcome {
  const p = handValue(player).total;
  const d = handValue(dealer).total;
  const pbj = isBlackjack(player), dbj = isBlackjack(dealer);
  if (p > 21) return 'player_bust';
  if (pbj && !dbj) return 'player_bj';
  if (dbj && !pbj) return 'dealer_win';
  if (d > 21) return 'dealer_bust';
  if (p > d) return 'player_win';
  if (p < d) return 'dealer_win';
  return 'push';
}

const RANK_NAME = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♥', '♦', '♣'];
export function cardLabel(c: Card): string { return `${RANK_NAME[c.rank]}${SUITS[c.suit]}`; }
export function cardIsRed(c: Card): boolean { return c.suit === 1 || c.suit === 2; }
export const playerWins = (o: Outcome): boolean => o === 'player_bj' || o === 'player_win' || o === 'dealer_bust';
