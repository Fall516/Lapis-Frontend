// 五子棋纯逻辑引擎。「算法管对错·角色管个性」：棋盘/胜负/AI 落子全由算法定，角色只说反应话。
// 15x15 棋盘，0=空 1=玩家 2=AI。纯函数、可单测。
export const SIZE = 15;
export const EMPTY = 0, HUMAN = 1, AI = 2;

export const idx = (r: number, c: number): number => r * SIZE + c;
export const inBoard = (r: number, c: number): boolean => r >= 0 && r < SIZE && c >= 0 && c < SIZE;

const DIRS: [number, number][] = [[0, 1], [1, 0], [1, 1], [1, -1]];

// 在 pos 落了 who 之后，是否连成 5(含 pos)。
export function checkWin(board: number[], pos: number, who: number): boolean {
  const r0 = Math.floor(pos / SIZE), c0 = pos % SIZE;
  for (const [dr, dc] of DIRS) {
    let count = 1;
    for (let s = 1; s < 5; s++) { const r = r0 + dr * s, c = c0 + dc * s; if (inBoard(r, c) && board[idx(r, c)] === who) count++; else break; }
    for (let s = 1; s < 5; s++) { const r = r0 - dr * s, c = c0 - dc * s; if (inBoard(r, c) && board[idx(r, c)] === who) count++; else break; }
    if (count >= 5) return true;
  }
  return false;
}

// 一个连子形状的分值(连子数 + 两端开口)。
function shapeScore(count: number, openEnds: number): number {
  if (count >= 5) return 100000;
  if (count === 4) return openEnds === 2 ? 12000 : openEnds === 1 ? 1200 : 0;
  if (count === 3) return openEnds === 2 ? 1200 : openEnds === 1 ? 120 : 0;
  if (count === 2) return openEnds === 2 ? 120 : openEnds === 1 ? 12 : 0;
  if (count === 1) return openEnds === 2 ? 12 : openEnds === 1 ? 2 : 0;
  return 0;
}

// 假设在 pos 放一枚 who 的棋，评估它在 4 个方向上形成的威胁总分(四方向求和→能抓叉/双活三)。
export function evalCell(board: number[], pos: number, who: number): number {
  const r0 = Math.floor(pos / SIZE), c0 = pos % SIZE;
  let total = 0;
  for (const [dr, dc] of DIRS) {
    let count = 1, open = 0;
    // 正向
    let s = 1; for (; s < 5; s++) { const r = r0 + dr * s, c = c0 + dc * s; if (inBoard(r, c) && board[idx(r, c)] === who) count++; else break; }
    { const r = r0 + dr * s, c = c0 + dc * s; if (inBoard(r, c) && board[idx(r, c)] === EMPTY) open++; }
    // 反向
    let t = 1; for (; t < 5; t++) { const r = r0 - dr * t, c = c0 - dc * t; if (inBoard(r, c) && board[idx(r, c)] === who) count++; else break; }
    { const r = r0 - dr * t, c = c0 - dc * t; if (inBoard(r, c) && board[idx(r, c)] === EMPTY) open++; }
    total += shapeScore(count, open);
  }
  return total;
}

export function emptyCells(board: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < board.length; i++) if (board[i] === EMPTY) out.push(i);
  return out;
}

// 只考虑"离已有棋子近"的空位(减少计算 + 更像人下)。空盘则中心。
function candidateCells(board: number[]): number[] {
  const has = board.some((v) => v !== EMPTY);
  if (!has) return [idx(7, 7)];
  const set = new Set<number>();
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
    if (board[idx(r, c)] === EMPTY) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      const nr = r + dr, nc = c + dc;
      if (inBoard(nr, nc) && board[idx(nr, nc)] === EMPTY) set.add(idx(nr, nc));
    }
  }
  return [...set];
}

// AI 落子：能赢就赢，否则要挡对手；用进攻分 + 防守分挑最好的一格。返回棋盘下标。
export function aiMove(board: number[]): number {
  const cands = candidateCells(board);
  if (!cands.length) { const e = emptyCells(board); return e.length ? e[0] : -1; }
  let best = cands[0], bestScore = -Infinity;
  for (const pos of cands) {
    const mine = evalCell(board, pos, AI);
    const theirs = evalCell(board, pos, HUMAN);
    // 进攻略优先于防守(0.95)，但对手的活四/成五必挡(evalCell 分值已把"成五"顶到很高)。
    let score = mine * 1.0 + theirs * 0.95;
    // 轻微向中心靠(同分时更靠中心，棋形更好)。
    const r = Math.floor(pos / SIZE), c = pos % SIZE;
    score -= (Math.abs(r - 7) + Math.abs(c - 7)) * 0.01;
    if (score > bestScore) { bestScore = score; best = pos; }
  }
  return best;
}

export function findWinningLine(board: number[], pos: number, who: number): number[] | null {
  if (pos < 0 || board[pos] !== who) return null;
  const r0 = Math.floor(pos / SIZE), c0 = pos % SIZE;
  for (const [dr, dc] of DIRS) {
    const cells = [pos];
    for (let s = 1; s < 5; s++) { const r = r0 + dr * s, c = c0 + dc * s; if (inBoard(r, c) && board[idx(r, c)] === who) cells.push(idx(r, c)); else break; }
    for (let s = 1; s < 5; s++) { const r = r0 - dr * s, c = c0 - dc * s; if (inBoard(r, c) && board[idx(r, c)] === who) cells.unshift(idx(r, c)); else break; }
    if (cells.length >= 5) return cells.slice(0, 5);
  }
  return null;
}

export function aiMoveWithStyle(board: number[], relaxed = false): number {
  if (!relaxed) return aiMove(board);
  const cands = emptyCells(board);
  if (!cands.length) return -1;
  const scored = cands
    .map((pos) => ({ pos, score: evalCell(board, pos, AI) * 0.85 + evalCell(board, pos, HUMAN) * 0.78 - (Math.abs(Math.floor(pos / SIZE) - 7) + Math.abs((pos % SIZE) - 7)) * 0.2 }))
    .sort((a, b) => b.score - a.score);
  // 轻松让子模式：若没有必挡活四/成五，在前3个候选点里温和挑选
  if (scored[0].score >= 1100 || scored.length < 2) return scored[0].pos;
  return scored[Math.min(scored.length - 1, (cands.length % 2))].pos;
}
