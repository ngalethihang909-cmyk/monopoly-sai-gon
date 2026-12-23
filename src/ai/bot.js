// Bot chỉ đọc trạng thái công khai và trả về một hành động hợp lệ; không biết trước xúc xắc hay thứ tự bài.
import { BOARD, GROUPS, groupMembers, mortgageValue } from '../engine/data.js';
import { byId, current, owned, liquidationValue, housesLeft, hotelsLeft, hasMonopoly } from '../engine/game.js';

export const PERSONALITIES = {
  cautious: { name: 'Thận trọng', reserve: 350, greed: 0.9, build: 3, buildReserve: 400 },
  investor: { name: 'Ưa đầu tư', reserve: 150, greed: 1.15, build: 5, buildReserve: 150 },
  reckless: { name: 'Liều lĩnh', reserve: 0, greed: 1.45, build: 5, buildReserve: 30 },
  collector: { name: 'Gom đất', reserve: 80, greed: 1.3, build: 3, buildReserve: 250 },
  saver: { name: 'Giữ tiền mặt', reserve: 500, greed: 0.75, build: 3, buildReserve: 550 },
};
export const LEVELS = { easy: 'Dễ', medium: 'Vừa', hard: 'Khó' };

// Giá trị một ô đối với người chơi `id`.
export function valueOf(g, id, pos, level) {
  const sq = BOARD[pos];
  let v = sq.price;
  if (level === 'easy') return v * 0.9;
  if (sq.group) {
    const others = groupMembers(sq.group).filter((i) => i !== pos);
    const mine = others.filter((i) => g.props[i]?.owner === id).length;
    if (mine === others.length) v *= 2;
    else if (mine > 0) v *= 1.3;
    if (level === 'hard') {
      const owners = new Set(others.map((i) => g.props[i]?.owner));
      const rival = [...owners][0];
      if (owners.size === 1 && rival && rival !== id) v *= 1.5; // chặn đối thủ gom đủ bộ
      if (['orange', 'red'].includes(sq.group)) v *= 1.1;
    }
  } else if (sq.type === 'station') {
    v *= 1 + 0.2 * owned(g, id).filter((i) => BOARD[i].type === 'station').length;
  }
  return v;
}

function raiseMoney(g, p) {
  const mine = owned(g, p.id);
  const free = mine.filter((i) => {
    const group = BOARD[i].group;
    return !g.props[i].mortgaged && !(group && groupMembers(group).some((j) => g.props[j]?.houses));
  });
  // Thế chấp ô lẻ trước, rồi bán công trình, cuối cùng mới thế chấp ô trong bộ.
  const loose = free.filter((i) => !BOARD[i].group || !hasMonopoly(g, p.id, BOARD[i].group));
  if (loose.length) return { type: 'mortgage', pos: loose[0] };
  const built = mine.filter((i) => g.props[i].houses).sort((a, b) => g.props[b].houses - g.props[a].houses);
  if (built.length) {
    const pos = built[0];
    if (g.props[pos].houses === 5 && housesLeft(g) < 4) return { type: 'sellGroup', pos };
    return { type: 'sell', pos };
  }
  if (free.length) return { type: 'mortgage', pos: free[0] };
  return null;
}

function tradeScore(g, me, t, level) {
  const gain = t.give.props.reduce((s, i) => s + valueOf(g, me, i, level), 0) + t.give.cash;
  let loss = t.take.props.reduce((s, i) => s + valueOf(g, me, i, level), 0) + t.take.cash;
  // Đắt hơn nhiều nếu giao dịch giúp đối phương hoàn thành một bộ màu.
  if (level !== 'easy') {
    for (const i of t.take.props) {
      const group = BOARD[i].group;
      if (group && groupMembers(group).every((j) => t.take.props.includes(j) || g.props[j]?.owner === t.from)) {
        loss += BOARD[i].price * (level === 'hard' ? 1.6 : 0.8);
      }
    }
  }
  return gain - loss;
}

function proposeTrade(g, p, per, level) {
  if (level === 'easy' || g.trades.some((t) => t.from === p.id)) return null;
  for (const group of Object.keys(GROUPS)) {
    const members = groupMembers(group);
    const missing = members.filter((i) => g.props[i]?.owner !== p.id);
    if (missing.length !== 1) continue;
    const pos = missing[0];
    const owner = g.props[pos]?.owner;
    if (!owner || byId(g, owner).bankrupt || members.some((i) => g.props[i]?.houses)) continue;
    const price = Math.round(BOARD[pos].price * (level === 'hard' ? 2.2 : 1.8) * per.greed);
    if (p.cash - price < per.reserve) continue;
    return { type: 'trade', to: owner, give: { props: [], cash: price }, take: { props: [pos], cash: 0 } };
  }
  return null;
}

function manage(g, p, per, level) {
  // Xây dựng
  const candidates = owned(g, p.id).filter((i) => {
    const sq = BOARD[i];
    if (!sq.group || !hasMonopoly(g, p.id, sq.group)) return false;
    const members = groupMembers(sq.group);
    const pr = g.props[i];
    return !members.some((j) => g.props[j].mortgaged) && pr.houses < (level === 'easy' ? 3 : per.build)
      && pr.houses === Math.min(...members.map((j) => g.props[j].houses))
      && (pr.houses === 4 ? hotelsLeft(g) > 0 : housesLeft(g) > 0)
      && p.cash - GROUPS[sq.group].house >= per.buildReserve;
  });
  if (candidates.length) {
    candidates.sort((a, b) => g.props[a].houses - g.props[b].houses || BOARD[b].price - BOARD[a].price);
    return { type: 'build', pos: candidates[0] };
  }
  // Chuộc đất
  const redeem = owned(g, p.id).find((i) => g.props[i].mortgaged && p.cash - mortgageValue(i) * 1.1 >= per.reserve + 250);
  if (redeem != null) return { type: 'unmortgage', pos: redeem };
  return null;
}

/**
 * Trả về hành động bot muốn làm, hoặc null nếu không có việc gì của bot.
 * memo: đối tượng nhỏ do máy chủ giữ để bot không gửi lại đề nghị liên tục.
 */
export function botAction(g, id, { level = 'medium', personality = 'investor' } = {}, memo = {}, rng = Math.random) {
  if (g.phase === 'over') return null;
  const p = byId(g, id);
  if (!p || p.bankrupt) return null;
  const per = PERSONALITIES[personality] || PERSONALITIES.investor;

  const offer = g.trades.find((t) => t.to === id);
  if (offer && !g.auction) {
    const margin = level === 'easy' ? -40 : level === 'hard' ? 30 : 0;
    return { type: 'answerTrade', id: offer.id, accept: tradeScore(g, id, offer, level) > margin };
  }

  if (g.debts.length) {
    const d = g.debts[0];
    if (d.from !== id) return null;
    if (liquidationValue(g, id) < d.amount) return { type: 'bankrupt' };
    return raiseMoney(g, p);
  }

  if (g.auction) {
    const a = g.auction;
    if (!a.active.includes(id) || a.leader === id) return null;
    const noise = level === 'easy' ? 0.6 + 0.5 * rng() : level === 'medium' ? 0.95 : 1.05;
    const value = valueOf(g, id, a.pos, level);
    // Ô rất đáng giá (ví dụ đủ bộ màu): bot mạnh dám trả quá tiền mặt rồi thế chấp bù.
    const budget = level !== 'easy' && value >= BOARD[a.pos].price * 1.5
      ? Math.max(p.cash, liquidationValue(g, id) * 0.7)
      : p.cash - Math.min(per.reserve, p.cash / 3);
    const limit = Math.min(budget, value * per.greed * noise);
    const step = a.bid < 100 ? 10 : 20;
    const next = a.bid === 0 ? Math.min(Math.floor(limit), Math.max(1, Math.round(BOARD[a.pos].price * 0.3))) : a.bid + step;
    return next > a.bid && next <= limit ? { type: 'bid', amount: next } : { type: 'pass' };
  }

  if (current(g).id !== id) return null;
  if (g.phase === 'casino' || g.phase === 'court' || g.phase === 'wrongway') return { type: 'special' };
  if (g.phase === 'buy') {
    const price = BOARD[g.pendingBuy].price;
    const keep = valueOf(g, id, g.pendingBuy, level) > price * 1.5 ? 0 : per.reserve;
    const want = level === 'easy' ? rng() < 0.7 && p.cash - price >= keep / 2 : p.cash - price >= keep;
    return want && p.cash >= price ? { type: 'buy' } : { type: 'decline' };
  }
  if (g.phase === 'roll' || g.phase === 'end') {
    const m = manage(g, p, per, level);
    if (m) return m;
    const turnKey = `${g.rollSeq}`;
    if (g.phase === 'end' && memo.asked !== turnKey && (memo.cooldown ?? 0) <= g.rollSeq) {
      memo.asked = turnKey;
      const t = proposeTrade(g, p, per, level);
      if (t) { memo.cooldown = g.rollSeq + 15; return t; }
    }
    return { type: g.phase === 'roll' ? 'roll' : 'endTurn' };
  }
  return null;
}
