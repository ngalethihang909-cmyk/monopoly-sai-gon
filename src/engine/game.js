// Bộ luật. Trạng thái là JSON thuần để lưu và khôi phục được; chỉ máy chủ gọi các hàm này.
import {
  BOARD, OWNABLE, GROUPS, CHANCE, CHEST, CARDS, POS, START_CASH, SALARY, LUXURY_TAX,
  HOUSE_SUPPLY, HOTEL_SUPPLY, groupMembers, mortgageValue,
} from './data.js';

export class RuleError extends Error {}
const fail = (msg) => { throw new RuleError(msg); };
const need = (cond, msg) => { if (!cond) fail(msg); };

// rng(n) trả số nguyên trong [0, n). Máy chủ truyền crypto.randomInt.
const defaultRng = (n) => Math.floor(Math.random() * n);

function shuffle(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function createGame(players, rng = defaultRng) {
  need(players.length >= 2 && players.length <= 6, 'Cần từ 2 đến 6 người chơi');
  const g = {
    players: players.map((p) => ({
      id: p.id, name: p.name, token: p.token, cash: START_CASH, pos: 0, bankrupt: false,
      inJail: false, jailRolls: [], skipSalary: false, freeRent: false, doubles: 0,
    })),
    props: {}, // pos -> {owner, houses (5 = khách sạn), mortgaged}
    turn: 0,
    phase: 'roll', // roll | buy | auction | casino | court | wrongway | end | over
    extraRoll: false,
    dice: null,
    rollSeq: 0,
    decks: {
      chance: { draw: shuffle(CHANCE.map((c) => c.id), rng), discard: [] },
      chest: { draw: shuffle(CHEST.map((c) => c.id), rng), discard: [] },
    },
    card: null, // thẻ vừa rút (hiển thị)
    cardSeq: 0,
    pendingBuy: null,
    auction: null,
    auctionQueue: [],
    debts: [], // {from, to (id | null = ngân hàng), amount, reason, grant?, release?}
    trades: [],
    tradeSeq: 0,
    winner: null,
    log: [],
  };
  g.turn = rng(players.length);
  log(g, `Ván mới bắt đầu. ${current(g).name} đi trước.`);
  return g;
}

export const byId = (g, id) => g.players.find((p) => p.id === id);
export const current = (g) => g.players[g.turn];
export const alive = (g) => g.players.filter((p) => !p.bankrupt);
export const owned = (g, id) => OWNABLE.filter((i) => g.props[i]?.owner === id);

function log(g, text) {
  g.log.push(text);
  if (g.log.length > 80) g.log.shift();
}

export function houseCount(g) {
  return Object.values(g.props).reduce((n, p) => n + (p.houses < 5 ? p.houses : 0), 0);
}
export function hotelCount(g) {
  return Object.values(g.props).filter((p) => p.houses === 5).length;
}
export const housesLeft = (g) => HOUSE_SUPPLY - houseCount(g);
export const hotelsLeft = (g) => HOTEL_SUPPLY - hotelCount(g);

export const hasMonopoly = (g, id, group) => groupMembers(group).every((i) => g.props[i]?.owner === id);

export function rentFor(g, pos, diceTotal) {
  const sq = BOARD[pos];
  const pr = g.props[pos];
  if (!pr || pr.mortgaged) return 0;
  if (sq.type === 'station') {
    const n = OWNABLE.filter((i) => BOARD[i].type === 'station' && g.props[i]?.owner === pr.owner).length;
    return 25 * 2 ** (n - 1);
  }
  if (sq.type === 'utility') {
    const n = OWNABLE.filter((i) => BOARD[i].type === 'utility' && g.props[i]?.owner === pr.owner).length;
    return diceTotal * (n === 2 ? 10 : 4);
  }
  if (pr.houses) return sq.rent[pr.houses];
  return hasMonopoly(g, pr.owner, sq.group) ? sq.rent[0] * 2 : sq.rent[0];
}

export function taxBase(g, id) {
  return owned(g, id).reduce((sum, i) => {
    const pr = g.props[i];
    const land = pr.mortgaged ? 0 : mortgageValue(i);
    const buildings = pr.houses ? (pr.houses * GROUPS[BOARD[i].group].house) / 2 : 0;
    return sum + land + buildings;
  }, 0);
}
export function taxRate(base) {
  if (base < 500) return 5;
  if (base < 1000) return 10;
  if (base < 2000) return 15;
  if (base < 3000) return 20;
  return 25;
}
export const incomeTax = (g, id) => {
  const base = taxBase(g, id);
  return Math.round((base * taxRate(base)) / 100);
};

// Số tiền tối đa xoay được: tiền mặt + bán công trình + thế chấp.
export function liquidationValue(g, id) {
  return owned(g, id).reduce((sum, i) => {
    const pr = g.props[i];
    const buildings = pr.houses ? (pr.houses * GROUPS[BOARD[i].group].house) / 2 : 0;
    return sum + buildings + (pr.mortgaged ? 0 : mortgageValue(i));
  }, byId(g, id).cash);
}

// ---------- Tiền và nợ ----------
function charge(g, from, to, amount, reason, extra = {}) {
  if (amount <= 0) { applyGrant(g, extra); return; }
  g.debts.push({ from, to, amount, reason, ...extra });
  settleDebts(g);
}

function applyGrant(g, debt) {
  if (debt.grant != null) {
    g.props[debt.grant] = { owner: debt.from, houses: 0, mortgaged: false };
    log(g, `${byId(g, debt.from).name} sở hữu ${BOARD[debt.grant].name}.`);
  }
  if (debt.release) {
    const p = byId(g, debt.from);
    p.inJail = false;
    p.jailRolls = [];
    log(g, `${p.name} đã nộp phạt và ra tù.`);
  }
}

// Trả lần lượt các khoản nợ; dừng ở khoản đầu tiên chưa đủ tiền.
function settleDebts(g) {
  while (g.debts.length) {
    const d = g.debts[0];
    const p = byId(g, d.from);
    if (p.cash < d.amount) return;
    g.debts.shift();
    p.cash -= d.amount;
    if (d.to) byId(g, d.to).cash += d.amount;
    log(g, `${p.name} trả ${d.amount} cho ${d.to ? byId(g, d.to).name : 'ngân hàng'} (${d.reason}).`);
    applyGrant(g, d);
  }
  maybeStartAuction(g);
}

// ---------- Di chuyển ----------
function rollDie(rng) { return rng(6) + 1; }
function rollDice(g, rng, purpose) {
  const d = [rollDie(rng), rollDie(rng)];
  g.dice = d;
  g.rollSeq++;
  log(g, `${current(g).name} đổ ${d[0]} + ${d[1]}${purpose ? ` (${purpose})` : ''}.`);
  return d;
}

function paySalary(g, p) {
  if (p.skipSalary) {
    p.skipSalary = false;
    log(g, `${p.name} đang bị cắt giảm nhân sự nên không nhận lương lần này.`);
  } else {
    p.cash += SALARY;
    log(g, `${p.name} nhận lương ${SALARY}.`);
  }
}

// steps dương: tiến (qua Xuất phát có lương); âm: lùi (không lương).
function moveBy(g, p, steps, rng, diceTotal) {
  if (steps === 0) return;
  const raw = p.pos + steps;
  p.pos = ((raw % 40) + 40) % 40;
  if (steps > 0 && raw >= 40) paySalary(g, p);
  land(g, p, rng, diceTotal);
}
function moveTo(g, p, pos, rng) {
  const steps = (pos - p.pos + 40) % 40;
  moveBy(g, p, steps, rng, null);
}

function sendToJail(g, p) {
  p.pos = POS.JAIL;
  p.inJail = true;
  p.jailRolls = [];
  p.doubles = 0;
  g.extraRoll = false;
  log(g, `${p.name} bị đưa vào Nhà tù.`);
}

function land(g, p, rng, diceTotal) {
  const sq = BOARD[p.pos];
  log(g, `${p.name} đến ${sq.name}.`);
  switch (sq.type) {
    case 'street': case 'station': case 'utility': {
      const pr = g.props[p.pos];
      if (!pr) { g.pendingBuy = p.pos; g.phase = 'buy'; return; }
      if (pr.owner === p.id || pr.mortgaged) return;
      if (p.freeRent) {
        p.freeRent = false;
        log(g, `${p.name} dùng quyền miễn tiền thuê.`);
        return;
      }
      let total = diceTotal;
      // Đến công ty tiện ích bằng thẻ: đổ xúc xắc mới để tính tiền thuê.
      if (sq.type === 'utility' && total == null) {
        const d = rollDice(g, rng, 'tính tiền dịch vụ');
        total = d[0] + d[1];
      }
      charge(g, p.id, pr.owner, rentFor(g, p.pos, total), `tiền thuê ${sq.name}`);
      return;
    }
    case 'incomeTax': {
      const base = taxBase(g, p.id);
      log(g, `Tài sản tính thuế ${base}, thuế suất ${taxRate(base)}%.`);
      charge(g, p.id, null, incomeTax(g, p.id), 'thuế thu nhập');
      return;
    }
    case 'luxuryTax': charge(g, p.id, null, LUXURY_TAX, 'thuế xa xỉ'); return;
    case 'chance': drawCard(g, p, 'chance', rng); return;
    case 'chest': drawCard(g, p, 'chest', rng); return;
    case 'casino':
      if (p.cash > 0) g.phase = 'casino';
      else log(g, `${p.name} không có tiền mặt để đặt cược.`);
      return;
    case 'court': g.phase = 'court'; return;
    default:
  }
}

function drawCard(g, p, deckName, rng) {
  const deck = g.decks[deckName];
  if (!deck.draw.length) {
    deck.draw = shuffle(deck.discard, rng);
    deck.discard = [];
    log(g, 'Đã xáo lại bộ bài.');
  }
  const id = deck.draw.shift();
  deck.discard.push(id);
  applyCard(g, p, id, rng);
}

export function applyCard(g, p, id, rng = defaultRng) {
  const card = CARDS[id];
  const [kind, value] = card.effect;
  g.card = { id, player: p.id };
  g.cardSeq++;
  log(g, `${p.name} rút thẻ: ${card.title} ${card.text}`);
  const others = alive(g).filter((o) => o.id !== p.id);
  switch (kind) {
    case 'gain': p.cash += value; break;
    case 'pay': charge(g, p.id, null, value, card.title); break;
    case 'collectEach': others.forEach((o) => charge(g, o.id, p.id, value, card.title)); break;
    case 'payEach': others.forEach((o) => charge(g, p.id, o.id, value, card.title)); break;
    case 'payPerProperty': charge(g, p.id, null, value * owned(g, p.id).length, card.title); break;
    case 'payPerHouse': {
      const n = owned(g, p.id).reduce((s, i) => s + (g.props[i].houses < 5 ? g.props[i].houses : 0), 0);
      charge(g, p.id, null, value * n, card.title);
      break;
    }
    case 'patron': {
      if (!others.length) break;
      const max = Math.max(...others.map((o) => o.cash));
      const richest = others.filter((o) => o.cash === max);
      richest.forEach((o) => charge(g, o.id, p.id, richest.length > 1 ? 50 : 100, card.title));
      break;
    }
    case 'loseSalary': p.skipSalary = true; break;
    case 'freeRent': p.freeRent = true; break;
    case 'goToJail': sendToJail(g, p); break;
    case 'moveTo': moveTo(g, p, value, rng); break;
    case 'moveBy': moveBy(g, p, value, rng, null); break;
    case 'nearestNotOwned': {
      for (let step = 1; step < 40; step++) {
        const pos = (p.pos + step) % 40;
        if (BOARD[pos].price && g.props[pos]?.owner !== p.id) { moveBy(g, p, step, rng, null); break; }
      }
      break;
    }
    case 'wrongWay': g.phase = 'wrongway'; break;
    default: fail('Thẻ không hợp lệ');
  }
}

const WAITING = ['buy', 'auction', 'casino', 'court', 'wrongway'];
// Sau khi xử lý xong một nước đi: đổ tiếp nếu được đôi, nếu không thì chờ kết thúc lượt.
function finishMove(g) {
  if (g.phase === 'over' || WAITING.includes(g.phase)) return;
  const p = current(g);
  g.phase = g.extraRoll && !p.inJail && !p.bankrupt ? 'roll' : 'end';
  g.extraRoll = false;
}

// ---------- Đấu giá ----------
// Được trả cao hơn tiền mặt; mức trần này chỉ để chặn dữ liệu vô nghĩa.
const MAX_BID = 100_000;
function startAuction(g, pos, arriving) {
  g.auction = {
    pos, arriving, bid: 0, leader: null,
    active: alive(g).map((p) => p.id),
  };
  log(g, `Đấu giá ${BOARD[pos].name}.`);
  checkAuction(g);
}

function checkAuction(g) {
  const a = g.auction;
  if (!a) return;
  if (a.leader && a.active.every((id) => id === a.leader)) {
    g.auction = null;
    const winner = byId(g, a.leader);
    // Nhận đất ngay, nhờ đó có thể thế chấp chính ô này để trả tiền đấu giá.
    g.props[a.pos] = { owner: winner.id, houses: 0, mortgaged: false };
    log(g, `${winner.name} thắng đấu giá ${BOARD[a.pos].name} với giá ${a.bid}.`);
    if (winner.cash < a.bid) log(g, `${winner.name} còn thiếu ${a.bid - winner.cash}, phải xoay tiền.`);
    charge(g, winner.id, null, a.bid, `đấu giá ${BOARD[a.pos].name}`);
    afterAuction(g, a);
  } else if (!a.leader && !a.active.length) {
    g.auction = null;
    if (a.arriving) {
      // Không ai trả giá: người đến ô phải mua theo giá niêm yết.
      log(g, `Không ai trả giá. ${byId(g, a.arriving).name} phải mua ${BOARD[a.pos].name}.`);
      g.phase = 'resolving';
      charge(g, a.arriving, null, BOARD[a.pos].price, `buộc mua ${BOARD[a.pos].name}`, { grant: a.pos });
    } else {
      log(g, `Không ai trả giá, ${BOARD[a.pos].name} thuộc ngân hàng.`);
    }
    afterAuction(g, a);
  }
}

function afterAuction(g, a) {
  if (a.arriving) { g.phase = 'resolving'; finishMove(g); }
  else g.phase = g.resumePhase || 'end';
  maybeStartAuction(g);
}

// Đấu giá tài sản trả về ngân hàng sau phá sản, từng ô một.
function maybeStartAuction(g) {
  if (g.auction || g.debts.length || !g.auctionQueue.length || g.phase === 'over' || WAITING.includes(g.phase)) return;
  g.resumePhase = g.phase;
  g.phase = 'auction';
  startAuction(g, g.auctionQueue.shift(), null);
}

// ---------- Phá sản ----------
function bankrupt(g, p) {
  const debt = g.debts[0];
  const creditor = debt?.to ? byId(g, debt.to) : null;
  p.bankrupt = true;
  log(g, `${p.name} phá sản.`);
  const mine = owned(g, p.id);
  // Công trình được bán lại cho ngân hàng với nửa giá.
  for (const i of mine) {
    const pr = g.props[i];
    if (pr.houses) p.cash += (pr.houses * GROUPS[BOARD[i].group].house) / 2;
    pr.houses = 0;
  }
  const grant = debt?.grant;
  g.debts = g.debts.filter((d) => d.from !== p.id).map((d) => (d.to === p.id ? { ...d, to: null } : d));
  if (creditor) {
    creditor.cash += p.cash;
    for (const i of mine) g.props[i].owner = creditor.id;
  } else {
    for (const i of mine) delete g.props[i];
    g.auctionQueue.push(...mine);
    if (grant != null) g.auctionQueue.push(grant);
  }
  p.cash = 0;
  g.trades = g.trades.filter((t) => t.from !== p.id && t.to !== p.id);
  if (g.auction) {
    g.auction.active = g.auction.active.filter((id) => id !== p.id);
    if (g.auction.leader === p.id) { g.auction.leader = null; g.auction.bid = 0; }
  }
  const left = alive(g);
  if (left.length === 1) {
    g.phase = 'over';
    g.winner = left[0].id;
    g.auction = null;
    g.auctionQueue = [];
    g.debts = [];
    log(g, `${left[0].name} chiến thắng!`);
    return;
  }
  if (creditor) {
    const interest = mine.filter((i) => g.props[i].mortgaged).reduce((s, i) => s + Math.ceil(mortgageValue(i) / 10), 0);
    if (interest) g.debts.push({ from: creditor.id, to: null, amount: interest, reason: 'lãi 10% tài sản thế chấp' });
  }
  if (current(g).id === p.id) {
    g.pendingBuy = null;
    g.extraRoll = false;
    nextTurn(g);
  }
  checkAuction(g);
  settleDebts(g);
}

function nextTurn(g) {
  do { g.turn = (g.turn + 1) % g.players.length; } while (current(g).bankrupt);
  current(g).doubles = 0;
  g.phase = 'roll';
  g.extraRoll = false;
  g.card = null;
}

// ---------- Giao dịch ----------
function checkTradeSide(g, id, props, cash) {
  need(Number.isInteger(cash) && cash >= 0 && cash <= byId(g, id).cash, 'Số tiền giao dịch không hợp lệ');
  need(Array.isArray(props) && new Set(props).size === props.length, 'Danh sách tài sản không hợp lệ');
  for (const i of props) {
    need(g.props[i]?.owner === id, 'Tài sản không thuộc người giao dịch');
    const group = BOARD[i].group;
    need(!group || groupMembers(group).every((j) => !g.props[j]?.houses), 'Phải bán hết công trình trong nhóm màu trước khi giao dịch');
  }
}

function executeTrade(g, t) {
  checkTradeSide(g, t.from, t.give.props, t.give.cash);
  checkTradeSide(g, t.to, t.take.props, t.take.cash);
  const a = byId(g, t.from);
  const b = byId(g, t.to);
  a.cash += t.take.cash - t.give.cash;
  b.cash += t.give.cash - t.take.cash;
  const interest = { [a.id]: 0, [b.id]: 0 };
  for (const [list, owner] of [[t.give.props, b.id], [t.take.props, a.id]]) {
    for (const i of list) {
      g.props[i].owner = owner;
      if (g.props[i].mortgaged) interest[owner] += Math.ceil(mortgageValue(i) / 10);
    }
  }
  log(g, `${a.name} và ${b.name} đã giao dịch.`);
  for (const [id, amount] of Object.entries(interest)) {
    if (amount) g.debts.push({ from: id, to: null, amount, reason: 'lãi 10% tài sản thế chấp' });
  }
}

// ---------- Hành động của người chơi ----------
function requireTurn(g, p, ...phases) {
  need(current(g).id === p.id, 'Chưa đến lượt bạn');
  need(phases.includes(g.phase), 'Không thể làm việc này lúc này');
  need(!g.debts.length, 'Phải giải quyết khoản nợ trước');
}

function requireOwnStreet(g, p, pos) {
  need(BOARD[pos]?.price && g.props[pos]?.owner === p.id, 'Bạn không sở hữu ô này');
  return g.props[pos];
}

const ACTIONS = {
  roll(g, p, _a, rng) {
    requireTurn(g, p, 'roll');
    g.card = null;
    const d = rollDice(g, rng);
    const total = d[0] + d[1];
    const double = d[0] === d[1];
    g.phase = 'resolving';
    if (p.inJail) {
      p.jailRolls.push(total);
      if (double) {
        p.inJail = false;
        p.jailRolls = [];
        log(g, `${p.name} đổ được đôi và ra tù.`);
        moveBy(g, p, total, rng, total);
      } else if (p.jailRolls.length >= 2) {
        const fine = p.jailRolls.reduce((s, n) => s + n, 0) * 10;
        charge(g, p.id, null, fine, 'tiền phạt ra tù', { release: true });
      } else log(g, `${p.name} chưa thoát được, chờ lượt sau.`);
    } else {
      p.doubles = double ? p.doubles + 1 : 0;
      if (p.doubles >= 3) {
        log(g, `${p.name} đổ đôi ba lần liên tiếp.`);
        sendToJail(g, p);
      } else {
        g.extraRoll = double;
        moveBy(g, p, total, rng, total);
      }
    }
    finishMove(g);
  },

  // Đổ xúc xắc cho Sòng bạc, Tòa án, thẻ Đi nhầm hướng.
  special(g, p, _a, rng) {
    requireTurn(g, p, 'casino', 'court', 'wrongway');
    const phase = g.phase;
    g.card = null;
    const d = rollDice(g, rng, { casino: 'Sòng bạc', court: 'Tòa án', wrongway: 'đi nhầm hướng' }[phase]);
    const double = d[0] === d[1];
    g.phase = 'resolving';
    if (phase === 'casino') {
      const stake = p.cash;
      if (double) {
        p.cash = stake * 2;
        log(g, `${p.name} thắng bạc, nhận lại ${stake * 2}.`);
      } else {
        log(g, `${p.name} thua bạc: mất ${stake} đã cược và nợ thêm ${stake * 2}.`);
        charge(g, p.id, null, stake * 3, 'thua bạc');
      }
    } else if (phase === 'court') {
      if (double) log(g, `${p.name} thắng kiện.`);
      else { log(g, `${p.name} thua kiện.`); sendToJail(g, p); }
    } else {
      moveBy(g, p, 8 - d[0] - d[1], rng, null);
    }
    finishMove(g);
  },

  buy(g, p) {
    requireTurn(g, p, 'buy');
    const pos = g.pendingBuy;
    need(p.cash >= BOARD[pos].price, 'Không đủ tiền mua');
    g.pendingBuy = null;
    p.cash -= BOARD[pos].price;
    g.props[pos] = { owner: p.id, houses: 0, mortgaged: false };
    log(g, `${p.name} mua ${BOARD[pos].name} giá ${BOARD[pos].price}.`);
    g.phase = 'resolving';
    finishMove(g);
    maybeStartAuction(g);
  },

  decline(g, p) {
    requireTurn(g, p, 'buy');
    const pos = g.pendingBuy;
    g.pendingBuy = null;
    g.phase = 'auction';
    startAuction(g, pos, p.id);
  },

  bid(g, p, { amount }) {
    const a = g.auction;
    need(a && a.active.includes(p.id), 'Bạn không tham gia đấu giá này');
    need(!g.debts.length, 'Đang chờ giải quyết nợ');
    need(Number.isInteger(amount) && amount > a.bid, 'Giá phải cao hơn giá hiện tại');
    need(amount <= MAX_BID, 'Giá quá lớn');
    a.bid = amount;
    a.leader = p.id;
    log(g, `${p.name} trả ${amount}.`);
    checkAuction(g);
  },

  pass(g, p) {
    const a = g.auction;
    need(a && a.active.includes(p.id), 'Bạn không tham gia đấu giá này');
    need(a.leader !== p.id, 'Bạn đang dẫn giá');
    a.active = a.active.filter((id) => id !== p.id);
    log(g, `${p.name} bỏ đấu giá.`);
    checkAuction(g);
  },

  build(g, p, { pos }) {
    const pr = requireOwnStreet(g, p, pos);
    const sq = BOARD[pos];
    need(!g.auction, 'Không thể xây khi đang đấu giá');
    need(!g.debts.some((d) => d.from === p.id), 'Phải trả nợ trước khi xây');
    need(sq.type === 'street' && hasMonopoly(g, p.id, sq.group), 'Cần sở hữu đủ nhóm màu');
    const group = groupMembers(sq.group);
    need(group.every((i) => !g.props[i].mortgaged), 'Nhóm màu có ô đang thế chấp');
    need(pr.houses < 5, 'Đã có khách sạn');
    need(pr.houses === Math.min(...group.map((i) => g.props[i].houses)), 'Phải xây đều trong nhóm màu');
    if (pr.houses === 4) need(hotelsLeft(g) > 0, 'Ngân hàng hết khách sạn');
    else need(housesLeft(g) > 0, 'Ngân hàng hết nhà');
    const cost = GROUPS[sq.group].house;
    need(p.cash >= cost, 'Không đủ tiền xây');
    p.cash -= cost;
    pr.houses++;
    log(g, `${p.name} xây ${pr.houses === 5 ? 'khách sạn' : 'nhà'} tại ${sq.name}.`);
  },

  sell(g, p, { pos }) {
    const pr = requireOwnStreet(g, p, pos);
    const sq = BOARD[pos];
    need(pr.houses > 0, 'Không có công trình để bán');
    const group = groupMembers(sq.group);
    need(pr.houses === Math.max(...group.map((i) => g.props[i].houses)), 'Phải bán đều trong nhóm màu');
    if (pr.houses === 5) need(housesLeft(g) >= 4, 'Ngân hàng thiếu nhà, hãy bán cả nhóm');
    pr.houses--;
    p.cash += GROUPS[sq.group].house / 2;
    log(g, `${p.name} bán công trình tại ${sq.name}.`);
    settleDebts(g);
  },

  sellGroup(g, p, { pos }) {
    requireOwnStreet(g, p, pos);
    const sq = BOARD[pos];
    need(sq.group, 'Ô này không có công trình');
    let total = 0;
    for (const i of groupMembers(sq.group)) {
      const pr = g.props[i];
      if (pr?.owner === p.id && pr.houses) { total += (pr.houses * GROUPS[sq.group].house) / 2; pr.houses = 0; }
    }
    need(total > 0, 'Không có công trình để bán');
    p.cash += total;
    log(g, `${p.name} bán toàn bộ công trình nhóm ${GROUPS[sq.group].name}.`);
    settleDebts(g);
  },

  mortgage(g, p, { pos }) {
    const pr = requireOwnStreet(g, p, pos);
    const group = BOARD[pos].group;
    need(!g.auction, 'Không thể thế chấp khi đang đấu giá');
    need(!pr.mortgaged, 'Đã thế chấp');
    need(!group || groupMembers(group).every((i) => !g.props[i]?.houses), 'Phải bán hết công trình trong nhóm trước');
    pr.mortgaged = true;
    p.cash += mortgageValue(pos);
    log(g, `${p.name} thế chấp ${BOARD[pos].name}.`);
    settleDebts(g);
  },

  unmortgage(g, p, { pos }) {
    const pr = requireOwnStreet(g, p, pos);
    need(pr.mortgaged, 'Ô này không thế chấp');
    need(!g.auction, 'Không thể chuộc khi đang đấu giá');
    need(!g.debts.some((d) => d.from === p.id), 'Phải trả nợ trước');
    const cost = Math.round(mortgageValue(pos) * 1.1);
    need(p.cash >= cost, 'Không đủ tiền chuộc');
    p.cash -= cost;
    pr.mortgaged = false;
    log(g, `${p.name} chuộc ${BOARD[pos].name} với ${cost}.`);
  },

  trade(g, p, { to, give, take }) {
    const other = byId(g, to);
    need(!g.auction, 'Không thể giao dịch khi đang đấu giá');
    need(other && !other.bankrupt && other.id !== p.id, 'Đối tác không hợp lệ');
    need(give && take, 'Thiếu nội dung giao dịch');
    checkTradeSide(g, p.id, give.props, give.cash);
    checkTradeSide(g, to, take.props, take.cash);
    need(give.props.length + take.props.length > 0, 'Giao dịch phải có ít nhất một tài sản');
    need(!g.trades.some((t) => t.from === p.id), 'Bạn đang có một đề nghị chờ trả lời');
    g.trades.push({
      id: ++g.tradeSeq, from: p.id, to,
      give: { props: [...give.props], cash: give.cash }, take: { props: [...take.props], cash: take.cash },
    });
    log(g, `${p.name} gửi đề nghị giao dịch cho ${other.name}.`);
  },

  answerTrade(g, p, { id, accept }) {
    const t = g.trades.find((x) => x.id === id);
    need(t && t.to === p.id, 'Không tìm thấy đề nghị');
    need(!g.auction, 'Không thể giao dịch khi đang đấu giá');
    if (accept) executeTrade(g, t);
    else log(g, `${p.name} từ chối giao dịch.`);
    g.trades = g.trades.filter((x) => x !== t);
    settleDebts(g);
  },

  cancelTrade(g, p, { id }) {
    const t = g.trades.find((x) => x.id === id);
    need(t && t.from === p.id, 'Không tìm thấy đề nghị');
    g.trades = g.trades.filter((x) => x !== t);
  },

  bankrupt(g, p) {
    const d = g.debts[0];
    need(d && d.from === p.id, 'Bạn không có khoản nợ cần xử lý');
    need(liquidationValue(g, p.id) < d.amount, 'Bạn vẫn đủ khả năng trả bằng cách bán hoặc thế chấp');
    bankrupt(g, p);
  },

  endTurn(g, p) {
    requireTurn(g, p, 'end');
    nextTurn(g);
  },
};

// Người chơi rời ván vĩnh viễn không được xử lý ở đây: máy chủ cho bot chơi thay.
export function act(g, playerId, action, rng = defaultRng) {
  need(g.phase !== 'over', 'Ván đã kết thúc');
  const p = byId(g, playerId);
  need(p && !p.bankrupt, 'Bạn không còn trong ván');
  const type = action?.type;
  need(Object.hasOwn(ACTIONS, type), 'Hành động không hợp lệ');
  ACTIONS[type](g, p, action, rng);
  // Nợ được trả xong sau một nước đi có thể cần mở lại đấu giá hoặc đổi pha.
  if (g.phase !== 'over') maybeStartAuction(g);
  return g;
}

// Bản gửi cho trình duyệt: giấu thứ tự bộ bài.
export function publicState(g) {
  const { decks, ...rest } = g;
  return {
    ...rest,
    log: g.log.slice(-40),
    supply: { houses: housesLeft(g), hotels: hotelsLeft(g) },
    taxes: Object.fromEntries(g.players.map((p) => {
      const base = taxBase(g, p.id);
      return [p.id, { base, rate: taxRate(base), tax: incomeTax(g, p.id) }];
    })),
  };
}
