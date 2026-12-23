import { BOARD, GROUPS, CARDS, groupMembers, mortgageValue } from './data.js';

const $ = (s) => document.querySelector(s);
const AVATARS = ['🛵', '🚕', '🚲', '🐱', '🐶', '🍜', '⛵', '🎩', '🐘', '🥖'];
const COLORS = ['#d32f2f', '#1565c0', '#2e7d32', '#f9a825', '#6a1b9a', '#00838f'];
const PERSONAS = { cautious: 'Thận trọng', investor: 'Ưa đầu tư', reckless: 'Liều lĩnh', collector: 'Gom đất', saver: 'Giữ tiền mặt' };
const LEVELS = { easy: 'Dễ', medium: 'Vừa', hard: 'Khó' };
const ICONS = { go: '⬅️', jail: '🚔', casino: '🎰', court: '⚖️', chance: '❓', chest: '🎁', incomeTax: '💵', luxuryTax: '💎', station: '🚉', utility: '💡' };
const icon = (i) => ({ 5: '🚂', 15: '🚌', 25: '🚢', 35: '✈️', 28: '🚰' }[i] ?? ICONS[BOARD[i].type]);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const load = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* chế độ riêng tư */ } };

let ws; let myId; let room; let queued = false; let retry = 500;
let name = load('name') || '';
let avatar = load('avatar') || AVATARS[0];
let editing = !name;
let invite = new URLSearchParams(location.search).get('room');
let seenRoll = null; let seenCard = null; let animating = false; let shownCode = null;
const shownPos = new Map(); let walker = null;
let bots = [{ level: 'medium', personality: 'investor' }, { level: 'medium', personality: 'cautious' }];

// ---------- Kết nối ----------
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', token: load('token'), name, avatar }));
  ws.onmessage = (e) => receive(JSON.parse(e.data));
  ws.onclose = (e) => {
    if (e.code === 4000) { $('#net').textContent = 'Trò chơi đã được mở ở thẻ khác. Tải lại trang để chơi ở đây.'; $('#net').hidden = false; return; }
    $('#net').hidden = false;
    setTimeout(connect, retry);
    retry = Math.min(retry * 2, 5000);
  };
}
const send = (msg) => { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)); else toast('Chưa kết nối được máy chủ'); };
const action = (a, extra = {}) => send({ type: 'action', action: a, ...extra });

function receive(m) {
  if (m.type === 'welcome') { myId = m.id; save('token', m.token); retry = 500; $('#net').hidden = true; }
  else if (m.type === 'error') toast(m.message);
  else if (m.type === 'queue') { queued = m; render(); }
  else if (m.type === 'matched') { queued = false; toast('Đã tìm được đối thủ!'); navigator.vibrate?.(200); }
  else if (m.type === 'left') {
    room = null; queued = false; render();
    if (invite && name) { send({ type: 'joinRoom', code: invite }); invite = null; }
  } else if (m.type === 'room') {
    queued = false;
    room = m.room;
    if (invite === room.code) invite = null;
    update();
  }
}

let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

// ---------- Xúc xắc ----------
const PIPS = [[], [5], [1, 9], [1, 5, 9], [1, 3, 7, 9], [1, 3, 5, 7, 9], [1, 3, 4, 6, 7, 9]];
function drawDice(values) {
  document.querySelectorAll('.die').forEach((die, i) => {
    die.innerHTML = Array.from({ length: 9 }, (_, k) => (PIPS[values[i]].includes(k + 1) ? '<i></i>' : '<span></span>')).join('');
    die.setAttribute('aria-label', `Xúc xắc ${values[i]}`);
  });
}

function update() {
  const g = room.game;
  if (shownCode !== room.code) { shownCode = room.code; seenRoll = g?.rollSeq ?? null; seenCard = g?.cardSeq ?? null; shownPos.clear(); }
  if (g && seenRoll !== null && g.rollSeq !== seenRoll && g.dice) {
    seenRoll = g.rollSeq;
    animating = true;
    const power = room.power ?? 0.5;
    const dice = [...document.querySelectorAll('.die')];
    dice.forEach((d) => { d.classList.add('rolling'); d.style.setProperty('--spin', `${0.55 - power * 0.35}s`); d.style.setProperty('--amp', 0.5 + power * 2.5); });
    $('#hold').hidden = true;
    $('#actions').innerHTML = '';
    const flicker = setInterval(() => drawDice([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)]), 90);
    setTimeout(() => {
      clearInterval(flicker);
      dice.forEach((d) => d.classList.remove('rolling'));
      animating = false;
      render();
    }, 550 + power * 850);
    return;
  }
  seenRoll = g?.rollSeq ?? null;
  if (!animating) render();
}

// Quân cờ đi từng ô đến vị trí máy chủ báo.
function walk() {
  if (walker) return;
  walker = setInterval(() => {
    let moving = false;
    for (const p of room?.game?.players ?? []) {
      const at = shownPos.get(p.id);
      if (at === p.pos) continue;
      const forward = (p.pos - at + 40) % 40;
      if (p.inJail) shownPos.set(p.id, p.pos);
      else shownPos.set(p.id, (at + (forward <= 30 ? 1 : 39)) % 40);
      moving = true;
    }
    if (moving) drawTokens();
    else { clearInterval(walker); walker = null; }
  }, 110);
}

// ---------- Nhấn giữ để lắc ----------
const hold = $('#hold');
let holdStart = null; let holdFrame;
const HOLD_MS = 900;
const holdPower = () => Math.min(1, (performance.now() - holdStart) / HOLD_MS);
function startHold() {
  if (holdStart !== null || hold.hidden) return;
  holdStart = performance.now();
  hold.classList.add('holding');
  $('#power').hidden = false;
  const tick = () => {
    const p = holdPower();
    $('#power i').style.width = `${p * 100}%`;
    document.querySelectorAll('.die').forEach((d) => { d.classList.add('shaking'); d.style.setProperty('--amp', 0.4 + p * 2.6); d.style.setProperty('--spin', `${0.28 - p * 0.18}s`); });
    holdFrame = requestAnimationFrame(tick);
  };
  tick();
}
function endHold(release) {
  if (holdStart === null) return;
  const power = holdPower();
  holdStart = null;
  cancelAnimationFrame(holdFrame);
  hold.classList.remove('holding');
  $('#power').hidden = true;
  $('#power i').style.width = '0';
  document.querySelectorAll('.die').forEach((d) => d.classList.remove('shaking'));
  if (!release) return;
  navigator.vibrate?.(30 + power * 70);
  action({ type: hold.dataset.type }, { power });
}
hold.addEventListener('pointerdown', (e) => { if (e.button === 0) { hold.setPointerCapture(e.pointerId); startHold(); } });
hold.addEventListener('pointerup', () => endHold(true));
hold.addEventListener('pointercancel', () => endHold(false));
hold.addEventListener('contextmenu', (e) => e.preventDefault());
hold.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); startHold(); } });
hold.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); endHold(true); } });
hold.addEventListener('blur', () => endHold(false));

// ---------- Bàn cờ ----------
function cell(i) {
  // Xuất phát góc dưới phải, đi ngược sang trái, lên, sang phải, xuống.
  if (i <= 10) return [11, 11 - i];
  if (i <= 20) return [11 - (i - 10), 1];
  if (i <= 30) return [1, 1 + (i - 20)];
  return [1 + (i - 30), 11];
}
const board = $('#board');
BOARD.forEach((sq, i) => {
  const el = document.createElement('button');
  el.className = `sq ${sq.type}${i % 10 === 0 ? ' corner' : ''}`;
  [el.style.gridRow, el.style.gridColumn] = cell(i);
  el.dataset.pos = i;
  el.title = sq.name;
  el.addEventListener('click', () => showDeed(i));
  board.append(el);
});

const colorOf = (id) => COLORS[room.game.players.findIndex((p) => p.id === id)];
const nameOf = (id) => room.game.players.find((p) => p.id === id)?.name ?? '';

function drawBoard() {
  const g = room.game;
  for (const el of board.querySelectorAll('.sq')) {
    const i = Number(el.dataset.pos);
    const sq = BOARD[i];
    const pr = g.props[i];
    const band = sq.group
      ? `<span class="band" style="background:${GROUPS[sq.group].color}">${pr?.houses === 5 ? '<i class="hotel"></i>' : '<i class="house"></i>'.repeat(pr?.houses ?? 0)}</span>` : '';
    el.innerHTML = `${band}${sq.group ? '' : `<span class="ic">${icon(i)}</span>`}<span class="nm">${sq.name}</span>${sq.price ? `<span class="pr">${sq.price}</span>` : ''}${pr ? `<span class="own" style="background:${colorOf(pr.owner)}"></span>` : ''}<span class="tokens"></span>`;
    el.classList.toggle('mort', Boolean(pr?.mortgaged));
    el.classList.toggle('taken', Boolean(pr));
  }
  drawTokens();
}
function drawTokens() {
  const g = room?.game;
  if (!g) return;
  board.querySelectorAll('.tokens').forEach((t) => { t.innerHTML = ''; });
  g.players.forEach((p, n) => {
    if (p.bankrupt) return;
    const at = shownPos.get(p.id) ?? p.pos;
    const tk = document.createElement('span');
    tk.className = `tk${g.turn === n ? ' turn' : ''}`;
    tk.style.setProperty('--c', COLORS[n]);
    tk.textContent = p.token;
    tk.title = `${p.name}${p.inJail ? ' (đang ở tù)' : ''}`;
    board.querySelector(`[data-pos="${at}"] .tokens`).append(tk);
  });
}

function dialog(html) {
  const d = $('#dialog');
  d.innerHTML = `${html}<div class="row"><button class="btn" data-close>Đóng</button></div>`;
  if (!d.open) d.showModal();
  d.querySelector('[data-close]').onclick = () => d.close();
  return d;
}

function showDeed(i) {
  const sq = BOARD[i];
  const pr = room.game.props[i];
  const rows = sq.type === 'street' ? [['Tiền thuê', sq.rent[0]], ['Đủ bộ màu', sq.rent[0] * 2], ...[1, 2, 3, 4].map((n) => [`${n} nhà`, sq.rent[n]]), ['Khách sạn', sq.rent[5]], ['Giá mỗi công trình', GROUPS[sq.group].house]]
    : sq.type === 'station' ? [['Sở hữu 1', 25], ['Sở hữu 2', 50], ['Sở hữu 3', 100], ['Sở hữu 4', 200]]
      : sq.type === 'utility' ? [['Sở hữu 1', 'xúc xắc × 4'], ['Sở hữu cả 2', 'xúc xắc × 10']] : [];
  const notes = { go: 'Đi qua hoặc dừng lại nhận lương 200.', jail: 'Chỉ đi ngang là thăm tù. Người bị giam đổ đôi để ra; trượt hai lần thì nộp (tổng 4 xúc xắc) × 10.', casino: 'Cược toàn bộ tiền mặt. Đổ đôi: nhận lại gấp đôi. Không đôi: mất tiền cược và nợ thêm gấp đôi.', court: 'Đổ đôi thì thắng kiện, không thì vào tù.', incomeTax: 'Thuế theo đất chưa thế chấp và công trình: 5% đến 25%.', luxuryTax: 'Nộp 100.', chance: 'Rút một thẻ Cơ hội.', chest: 'Rút một thẻ Khí vận.' };
  const here = room.game.players.filter((p) => !p.bankrupt && p.pos === i).map((p) => `${p.token} ${esc(p.name)}`);
  dialog(`<div class="deed"><div class="head" style="--c:${sq.group ? GROUPS[sq.group].color : '#455a64'};--t:${['yellow', 'lightblue'].includes(sq.group) ? '#222' : '#fff'}">${sq.name}</div>
    ${sq.price ? `<p>Giá ${sq.price} · Thế chấp ${mortgageValue(i)}</p><table>${rows.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table>
    <p>${pr ? `Chủ: ${esc(nameOf(pr.owner))}${pr.mortgaged ? ' (đang thế chấp)' : ''}` : 'Chưa có chủ'}</p>` : `<p>${notes[sq.type]}</p>`}
    ${here.length ? `<p>Đang ở đây: ${here.join(', ')}</p>` : ''}</div>`);
}

function showCard() {
  const { id, player } = room.game.card;
  const card = CARDS[id];
  const chance = id.startsWith('c');
  dialog(`<div class="card ${chance ? 'chance' : 'chest'}"><p>${chance ? '❓ CƠ HỘI' : '🎁 KHÍ VẬN'} · ${esc(nameOf(player))}</p><h3>${card.title}</h3><p>${card.text}</p></div>`);
}

// ---------- Khu giữa bàn cờ ----------
const btn = (label, data, cls = '', disabled = false) => `<button class="btn ${cls}" data-do='${JSON.stringify(data)}' ${disabled ? 'disabled' : ''}>${label}</button>`;

function drawCenter() {
  const g = room.game;
  const me = g.players.find((p) => p.id === myId);
  const turn = g.players[g.turn];
  const mine = turn.id === myId;
  const debt = g.debts[0];
  if (g.dice) drawDice(g.dice); else drawDice([1, 1]);
  $('#turnText').textContent = g.phase === 'over' ? `🏆 ${nameOf(g.winner)} chiến thắng!` : mine ? 'Đến lượt bạn' : `Lượt của ${turn.name}`;
  $('#lastLog').textContent = g.log.slice(-2).join(' ');

  let html = '';
  let special = null;
  if (g.phase === 'over') html = btn('Về trang chủ', { home: true }, 'primary');
  else if (me.bankrupt) html = '<p>Bạn đã phá sản. Bạn có thể ở lại xem.</p>';
  else if (debt) {
    if (debt.from === myId) {
      const can = canRaise(debt.amount);
      html = `<p>Bạn cần trả <b>${debt.amount}</b> (${esc(debt.reason)}). Đang có ${me.cash}, còn thiếu <b>${debt.amount - me.cash}</b>. Bán công trình, thế chấp hoặc giao dịch ở mục Tài sản.</p>${btn('Phá sản', { action: { type: 'bankrupt' } }, 'danger', can)}`;
    } else html = `<p>Đang chờ ${esc(nameOf(debt.from))} trả ${debt.amount}.</p>`;
  } else if (g.auction) {
    const a = g.auction;
    const inIt = a.active.includes(myId);
    html = `<p>Đấu giá <b>${BOARD[a.pos].name}</b> (giá gốc ${BOARD[a.pos].price}): ${a.leader ? `${esc(nameOf(a.leader))} trả <b>${a.bid}</b>` : 'chưa ai trả giá'}</p>`;
    if (inIt && a.leader !== myId) {
      const options = [...new Set([1, 10, 50, 100].map((s) => a.bid + s))];
      html += options.map((v) => btn(`Trả ${v}`, { action: { type: 'bid', amount: v } }, 'primary')).join('');
      html += btn('Giá khác', { customBid: true }) + btn('Bỏ', { action: { type: 'pass' } }, 'danger') + `<p>Tiền mặt ${me.cash}. Được trả cao hơn, phần thiếu phải bù sau khi thắng.</p>`;
    } else html += `<p>${a.leader === myId ? 'Bạn đang dẫn giá.' : 'Bạn đã bỏ lượt đấu giá này.'}</p>`;
  } else if (mine) {
    if (g.phase === 'roll') special = ['roll', me.inJail ? 'Giữ để đổ thoát tù' : 'Giữ để lắc xúc xắc'];
    else if (g.phase === 'casino') special = ['special', 'Giữ để cược tất tay'];
    else if (g.phase === 'court') special = ['special', 'Giữ để ra tòa'];
    else if (g.phase === 'wrongway') special = ['special', 'Giữ để đi nhầm hướng'];
    else if (g.phase === 'buy') {
      const sq = BOARD[g.pendingBuy];
      html = `<p><b>${sq.name}</b> chưa có chủ.</p>${btn(`Mua ${sq.price}`, { action: { type: 'buy' } }, 'primary', me.cash < sq.price)}${btn('Đưa ra đấu giá', { action: { type: 'decline' } })}${btn('Xem giá thuê', { deed: g.pendingBuy })}`;
    } else if (g.phase === 'end') html = btn('Kết thúc lượt', { action: { type: 'endTurn' } }, 'primary');
    if (g.phase === 'casino') html = `<p>Cược toàn bộ <b>${me.cash}</b>. Phải đổ đôi mới thắng.</p>`;
  }
  hold.hidden = !special;
  if (special) { [hold.dataset.type, hold.textContent] = special; } else endHold(false);
  $('#actions').innerHTML = html;
}

function canRaise(amount) {
  const g = room.game;
  const total = Object.entries(g.props).reduce((sum, [i, pr]) => {
    if (pr.owner !== myId) return sum;
    return sum + (pr.houses ? (pr.houses * GROUPS[BOARD[i].group].house) / 2 : 0) + (pr.mortgaged ? 0 : mortgageValue(i));
  }, g.players.find((p) => p.id === myId).cash);
  return total >= amount;
}

// Hỏi lại trước khi trả giá vượt quá tiền mặt.
function confirmBid(amount) {
  const cash = room.game.players.find((p) => p.id === myId).cash;
  if (amount <= cash) return true;
  const warning = canRaise(amount) ? '' : ' Bán công trình và thế chấp cũng KHÔNG đủ: nếu không bán được đất cho ai, bạn sẽ phá sản.';
  return confirm(`Giá ${amount} cao hơn tiền mặt ${amount - cash}.${warning} Vẫn trả giá?`);
}

// ---------- Cột bên ----------
function drawSide() {
  const g = room.game;
  $('#players').innerHTML = g.players.map((p, n) => {
    const seat = room.seats.find((s) => s.id === p.id);
    const count = Object.values(g.props).filter((x) => x.owner === p.id).length;
    const tags = [p.bankrupt && 'Phá sản', p.inJail && 'Đang ở tù', p.skipSalary && 'Mất 1 lần lương', p.freeRent && 'Miễn thuê 1 lần',
      seat?.bot && `Máy ${LEVELS[seat.bot.level]}`, seat && !seat.bot && seat.auto && 'Máy đang chơi thay', seat && !seat.bot && !seat.auto && !seat.online && 'Mất kết nối'].filter(Boolean);
    return `<div class="pl${g.turn === n ? ' turn' : ''}${p.bankrupt ? ' out' : ''}" style="--c:${COLORS[n]}"><span class="av">${p.token}</span><b>${esc(p.name)}${p.id === myId ? ' (bạn)' : ''}</b><span class="money">💵 ${p.cash}</span>
      <small>${count} tài sản · thuế nếu dừng ô Thuế: ${g.taxes[p.id].tax}${tags.length ? ` · ${tags.join(' · ')}` : ''}</small></div>`;
  }).join('');

  const me = g.players.find((p) => p.id === myId);
  const mine = Object.keys(g.props).map(Number).filter((i) => g.props[i].owner === myId);
  const playing = !me.bankrupt && g.phase !== 'over';
  $('#assets').innerHTML = `<h2>Tài sản của bạn</h2><p class="hint">Ngân hàng còn ${g.supply.houses} nhà, ${g.supply.hotels} khách sạn.</p>${mine.length ? mine.map((i) => {
    const sq = BOARD[i]; const pr = g.props[i];
    const members = sq.group ? groupMembers(sq.group) : [];
    const full = sq.group && members.every((j) => g.props[j]?.owner === myId);
    const houses = members.map((j) => g.props[j]?.houses ?? 0);
    const built = houses.some(Boolean);
    let buttons = '';
    if (playing && !g.auction) {
      if (full && !pr.mortgaged && pr.houses < 5) buttons += btn(`Xây ${GROUPS[sq.group].house}`, { action: { type: 'build', pos: i } }, 'small', me.cash < GROUPS[sq.group].house || pr.houses !== Math.min(...houses) || members.some((j) => g.props[j].mortgaged));
      if (pr.houses) buttons += btn(`Bán +${GROUPS[sq.group].house / 2}`, { action: { type: 'sell', pos: i } }, 'small', pr.houses !== Math.max(...houses));
      if (built) buttons += btn('Bán cả nhóm', { action: { type: 'sellGroup', pos: i } }, 'small');
      if (pr.mortgaged) buttons += btn(`Chuộc ${Math.round(mortgageValue(i) * 1.1)}`, { action: { type: 'unmortgage', pos: i } }, 'small', me.cash < Math.round(mortgageValue(i) * 1.1));
      else if (!built) buttons += btn(`Thế chấp +${mortgageValue(i)}`, { action: { type: 'mortgage', pos: i } }, 'small');
    }
    return `<div class="asset"><b style="--c:${sq.group ? GROUPS[sq.group].color : '#607d8b'}">${sq.name}${pr.houses === 5 ? ' 🏨' : pr.houses ? ` 🏠×${pr.houses}` : ''}${pr.mortgaged ? ' (thế chấp)' : ''}</b>${buttons}</div>`;
  }).join('') : '<p>Chưa có bất động sản nào.</p>'}${playing ? `<div class="row">${btn('Đề nghị giao dịch', { tradeDialog: true }, '', Boolean(g.auction))}</div>` : ''}`;

  const describe = (side) => [...side.props.map((i) => BOARD[i].name), side.cash ? `${side.cash} tiền` : ''].filter(Boolean).join(', ') || 'không có gì';
  $('#trades').innerHTML = g.trades.filter((t) => t.to === myId || t.from === myId).map((t) => (t.to === myId
    ? `<div class="panel"><b>${esc(nameOf(t.from))} đề nghị giao dịch</b><p>Bạn nhận: ${describe(t.give)}<br>Bạn đưa: ${describe(t.take)}</p><div class="row">${btn('Đồng ý', { action: { type: 'answerTrade', id: t.id, accept: true } }, 'primary')}${btn('Từ chối', { action: { type: 'answerTrade', id: t.id, accept: false } }, 'danger')}</div></div>`
    : `<div class="panel">Đang chờ ${esc(nameOf(t.to))} trả lời đề nghị của bạn. ${btn('Rút lại', { action: { type: 'cancelTrade', id: t.id } }, 'small')}</div>`)).join('');

  $('#log').innerHTML = [...g.log].reverse().map((l) => `<li>${esc(l)}</li>`).join('');
}

function tradeDialog(to) {
  const g = room.game;
  const others = g.players.filter((p) => !p.bankrupt && p.id !== myId);
  const partner = others.find((p) => p.id === to) ?? others[0];
  const me = g.players.find((p) => p.id === myId);
  const list = (id, key) => Object.keys(g.props).map(Number).filter((i) => g.props[i].owner === id && !(BOARD[i].group && groupMembers(BOARD[i].group).some((j) => g.props[j]?.houses)))
    .map((i) => `<label><input type="checkbox" name="${key}" value="${i}"> ${BOARD[i].name}${g.props[i].mortgaged ? ' (thế chấp)' : ''}</label>`).join('') || '<p class="hint">Không có ô nào giao dịch được.</p>';
  const d = dialog(`<h3>Đề nghị giao dịch</h3><select id="partner">${others.map((p) => `<option value="${p.id}" ${p.id === partner.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
    <div class="cols checks"><div><h4>Bạn đưa</h4>${list(myId, 'give')}<input id="giveCash" type="number" min="0" max="${me.cash}" placeholder="Tiền" style="width:100%"></div>
    <div><h4>Bạn nhận</h4>${list(partner.id, 'take')}<input id="takeCash" type="number" min="0" max="${partner.cash}" placeholder="Tiền" style="width:100%"></div></div>
    <p class="hint">Nhận ô đang thế chấp phải trả lãi 10% cho ngân hàng.</p><div class="row"><button class="btn primary" id="sendTrade">Gửi đề nghị</button></div>`);
  d.querySelector('#partner').onchange = (e) => tradeDialog(e.target.value);
  d.querySelector('#sendTrade').onclick = () => {
    const side = (key) => ({ props: [...d.querySelectorAll(`[name=${key}]:checked`)].map((x) => Number(x.value)), cash: Math.floor(Number(d.querySelector(`#${key}Cash`).value) || 0) });
    action({ type: 'trade', to: partner.id, give: side('give'), take: side('take') });
    d.close();
  };
}

document.body.addEventListener('click', (e) => {
  const el = e.target.closest('[data-do]');
  if (!el) return;
  const cmd = JSON.parse(el.dataset.do);
  if (cmd.action?.type === 'bid' && !confirmBid(cmd.action.amount)) return;
  if (cmd.action) { el.disabled = true; action(cmd.action); setTimeout(() => { el.disabled = false; }, 600); }
  if (cmd.home) send({ type: 'leave' });
  if (cmd.deed !== undefined) showDeed(cmd.deed);
  if (cmd.tradeDialog) tradeDialog();
  if (cmd.customBid) {
    const d = dialog(`<h3>Trả giá</h3><input id="amount" type="number" min="${room.game.auction.bid + 1}" value="${room.game.auction.bid + 1}"><button class="btn primary" id="place">Trả giá</button>`);
    d.querySelector('#place').onclick = () => {
      const amount = Math.floor(Number(d.querySelector('#amount').value));
      if (!confirmBid(amount)) return;
      action({ type: 'bid', amount });
      d.close();
    };
  }
});

// ---------- Màn hình ngoài ván ----------
function drawHome() {
  const inLobby = room && !room.game;
  $('#profile').hidden = !(editing && !inLobby && !queued);
  $('#menu').hidden = editing || inLobby || Boolean(queued);
  $('#searching').hidden = !queued;
  $('#lobby').hidden = !inLobby;
  $('#meBadge').textContent = `${avatar} ${name}`;
  if (queued) $('#searchText').textContent = `Đang tìm đối thủ… ${queued.waiting}/${queued.size} người`;
  if (!inLobby) return;
  const host = room.host === myId;
  $('#lobbyCode').textContent = room.code;
  $('#inviteLink').value = `${location.origin}/?room=${room.code}`;
  $('#members').innerHTML = room.seats.map((s) => `<li><span>${s.avatar} ${esc(s.name)}${s.id === room.host ? ' 👑' : ''}${s.id === myId ? ' (bạn)' : ''}${s.bot ? ` · ${LEVELS[s.bot.level]}` : s.online ? '' : ' · mất kết nối'}</span>${host && s.bot ? `<button class="btn small" data-remove="${s.id}">Bỏ</button>` : ''}</li>`).join('');
  $('#startRoom').hidden = !host;
  $('#startRoom').disabled = room.seats.length < 2;
  $('#lobbyHint').textContent = host ? 'Cần 2 đến 6 người chơi.' : 'Đang chờ chủ phòng bắt đầu.';
  const row = $('#hostBotRow');
  if (host && !row.innerHTML) row.innerHTML = `${select('level', LEVELS, 'medium')}${select('personality', PERSONAS, 'investor')}<button class="btn small" id="lobbyBot">Thêm máy</button>`;
  if (!host) row.innerHTML = '';
}
const select = (key, map, value) => `<select data-key="${key}">${Object.entries(map).map(([k, v]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${v}</option>`).join('')}</select>`;

function drawBotRows() {
  $('#botRows').innerHTML = bots.map((b, i) => `<div class="row" data-row="${i}">${select('level', LEVELS, b.level)}${select('personality', PERSONAS, b.personality)}<button class="btn small" data-drop="${i}" ${bots.length === 1 ? 'disabled' : ''} aria-label="Bỏ đối thủ">✕</button></div>`).join('');
  $('#addBotRow').disabled = bots.length >= 5;
}

function render() {
  const playing = Boolean(room?.game);
  $('#home').hidden = playing;
  $('#game').hidden = !playing;
  if (!playing) { $('#dialog').close(); drawHome(); return; }
  const g = room.game;
  for (const p of g.players) if (!shownPos.has(p.id)) shownPos.set(p.id, p.pos);
  $('#roomTag').textContent = room.kind === 'solo' ? 'Chơi với máy' : `Phòng ${room.code}`;
  drawBoard();
  drawCenter();
  drawSide();
  walk();
  if (g.card && seenCard !== g.cardSeq) showCard();
  seenCard = g.cardSeq;
}

function pickAvatar() {
  $('#avatars').innerHTML = AVATARS.map((a) => `<button type="button" aria-pressed="${a === avatar}" data-avatar="${a}">${a}</button>`).join('');
}
$('#avatars').onclick = (e) => { const a = e.target.dataset.avatar; if (a) { avatar = a; pickAvatar(); } };
$('#saveProfile').onclick = () => {
  const value = $('#name').value.trim();
  if (!value) return toast('Hãy nhập tên hiển thị');
  name = value.slice(0, 16);
  save('name', name); save('avatar', avatar);
  editing = false;
  send({ type: 'profile', name, avatar });
  if (invite) { send({ type: 'joinRoom', code: invite }); invite = null; }
  render();
};
$('#editProfile').onclick = () => { editing = true; render(); };
$('#botRows').onchange = (e) => { bots[e.target.closest('[data-row]').dataset.row][e.target.dataset.key] = e.target.value; };
$('#botRows').onclick = (e) => { if (e.target.dataset.drop !== undefined) { bots.splice(Number(e.target.dataset.drop), 1); drawBotRows(); } };
$('#addBotRow').onclick = () => { bots.push({ level: 'medium', personality: Object.keys(PERSONAS)[bots.length % 5] }); drawBotRows(); };
$('#startSolo').onclick = () => send({ type: 'createSolo', bots });
$('#queue').onclick = () => send({ type: 'queue', size: Number($('#queueSize').value) });
$('#cancelQueue').onclick = () => send({ type: 'cancelQueue' });
$('#createRoom').onclick = () => send({ type: 'createRoom' });
$('#join').onclick = () => send({ type: 'joinRoom', code: $('#code').value });
$('#members').onclick = (e) => { if (e.target.dataset.remove) send({ type: 'removeBot', id: e.target.dataset.remove }); };
$('#hostBotRow').onclick = (e) => {
  if (e.target.id !== 'lobbyBot') return;
  const pick = (k) => $(`#hostBotRow [data-key=${k}]`).value;
  send({ type: 'addBot', level: pick('level'), personality: pick('personality') });
};
$('#startRoom').onclick = () => send({ type: 'start' });
$('#leaveLobby').onclick = () => send({ type: 'leave' });
$('#copyLink').onclick = async () => {
  try { await navigator.clipboard.writeText($('#inviteLink').value); toast('Đã chép liên kết'); }
  catch { $('#inviteLink').select(); toast('Hãy chép liên kết trong ô'); }
};
$('#zoom').onclick = () => { $('#zoom').textContent = board.classList.toggle('zoomed') ? 'Thu nhỏ' : 'Phóng to'; };
$('#quit').onclick = () => {
  const over = room.game.phase === 'over' || room.kind === 'solo';
  if (confirm(over ? 'Thoát ván này?' : 'Thoát ván? Máy sẽ chơi thay bạn. Nhập lại mã phòng để quay lại.')) send({ type: 'leave' });
};

$('#name').value = name;
pickAvatar();
drawBotRows();
render();
connect();
