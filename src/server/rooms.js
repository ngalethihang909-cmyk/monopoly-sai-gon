// Phòng chơi, ghép trận, bot thay người và hẹn giờ. Máy chủ là nơi duy nhất thay đổi trạng thái ván.
import { randomInt, randomBytes, createHash } from 'node:crypto';
import { createGame, act, publicState, current, byId, RuleError } from '../engine/game.js';
import { botAction, PERSONALITIES, LEVELS } from '../ai/bot.js';

export const AVATARS = ['🛵', '🚕', '🚲', '🐱', '🐶', '🍜', '⛵', '🎩', '🐘', '🥖'];
const MAX_SEATS = 6;
const MAX_ROOMS = 500;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const newToken = () => randomBytes(24).toString('hex');
export const publicId = (token) => createHash('sha256').update(token).digest('hex').slice(0, 16);

export function cleanName(name) {
  return String(name ?? '').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Người chơi';
}

export function createRooms({ store, timing = {} }) {
  const T = { bot: 900, roll: 2200, grace: 60_000, turn: 90_000, auction: 20_000, ttl: 48 * 3600_000, ...timing };
  const rooms = new Map();
  const conns = new Map(); // playerId -> {send, profile}
  const seatOf = new Map(); // playerId -> code
  const queues = new Map([[2, []], [3, []], [4, []]]);
  const timers = new Map(); // code -> {bot, idle}
  const offline = new Map(); // playerId -> thời điểm mất kết nối
  const saving = new Map();

  const send = (id, msg) => conns.get(id)?.send(msg);
  const isHumanSeat = (s) => !s.bot && !s.left;
  const connected = (s) => isHumanSeat(s) && conns.has(s.id);
  const botControlled = (s) => Boolean(s.bot) || s.left || (!conns.has(s.id) && Date.now() - (offline.get(s.id) ?? 0) >= T.grace);

  function persist(room) {
    // Ghi tuần tự theo từng phòng để bản cũ không đè bản mới.
    const snapshot = structuredClone({ ...room, memos: {} });
    const next = (saving.get(room.code) ?? Promise.resolve())
      .then(() => (rooms.has(snapshot.code) ? store.save(snapshot) : null))
      .catch((e) => console.error('Lưu ván lỗi:', e.message));
    saving.set(room.code, next);
  }

  function view(room, id) {
    return {
      type: 'room',
      you: id,
      room: {
        code: room.code, kind: room.kind, host: room.host, size: room.size, power: room.power,
        seats: room.seats.map((s) => ({
          id: s.id, name: s.name, avatar: s.avatar, bot: s.bot, left: s.left,
          online: Boolean(s.bot) || connected(s), auto: botControlled(s),
        })),
        game: room.game ? publicState(room.game) : null,
      },
    };
  }

  function broadcast(room) {
    for (const s of room.seats) if (connected(s)) send(s.id, view(room, s.id));
  }

  function changed(room) {
    room.updatedAt = Date.now();
    persist(room);
    broadcast(room);
    schedule(room);
  }

  function clearTimers(code) {
    const t = timers.get(code);
    if (t) { clearTimeout(t.bot); clearTimeout(t.idle); }
    timers.delete(code);
  }

  function destroy(room) {
    clearTimers(room.code);
    rooms.delete(room.code);
    for (const s of room.seats) if (seatOf.get(s.id) === room.code) seatOf.delete(s.id);
    saving.set(room.code, (saving.get(room.code) ?? Promise.resolve())
      .then(() => store.remove(room.code)).catch((e) => console.error(e.message)));
  }

  // Tìm một bot có việc cần làm.
  function nextBotMove(room) {
    for (const s of room.seats) {
      if (!botControlled(s)) continue;
      room.memos ??= {};
      const action = botAction(room.game, s.id, s.bot ?? { level: 'medium', personality: 'cautious' }, (room.memos[s.id] ??= {}));
      if (action) return { id: s.id, action };
    }
    return null;
  }

  function schedule(room) {
    const t = timers.get(room.code) ?? {};
    timers.set(room.code, t);
    clearTimeout(t.bot);
    const g = room.game;
    if (!g || g.phase === 'over' || !room.seats.some(connected)) { clearTimeout(t.idle); return; }

    const delay = room.rolled ? T.roll : T.bot;
    room.rolled = false;
    t.bot = setTimeout(() => {
      const move = nextBotMove(room);
      if (move) apply(room, move.id, move.action);
    }, delay);

    // Hết giờ chờ (chỉ ở ván trực tuyến): máy làm hộ một bước để ván không bị treo.
    const key = `${g.phase}|${g.turn}|${g.rollSeq}|${g.auction?.bid}|${g.auction?.active.length}|${g.debts.length}|${g.tradeSeq}`;
    if (room.kind === 'solo') return;
    if (t.key !== key) {
      t.key = key;
      clearTimeout(t.idle);
      t.idle = setTimeout(() => timeout(room), g.auction ? T.auction : T.turn);
    }
  }

  function timeout(room) {
    const g = room.game;
    if (!g || g.phase === 'over') return;
    const t = timers.get(room.code);
    if (t) t.key = null;
    if (g.auction && !g.debts.length) {
      for (const id of [...g.auction.active]) {
        if (g.auction && id !== g.auction.leader && g.auction.active.includes(id)) apply(room, id, { type: 'pass' }, true);
      }
      broadcast(room);
      return;
    }
    const id = g.debts.length ? g.debts[0].from : current(g).id;
    const action = botAction(g, id, { level: 'medium', personality: 'cautious' }, {});
    if (action) apply(room, id, action);
  }

  function apply(room, id, action, quiet = false) {
    const before = room.game.rollSeq;
    try {
      act(room.game, id, action, randomInt);
    } catch (e) {
      if (!(e instanceof RuleError)) throw e;
      console.warn(`Hành động máy bị từ chối (${action.type}): ${e.message}`);
      return;
    }
    if (room.game.rollSeq !== before) { room.rolled = true; room.power = 0.5; }
    if (!quiet) changed(room); else { persist(room); schedule(room); }
  }

  function uniqueSeat(room, id, profile, bot = null) {
    const names = new Set(room.seats.map((s) => s.name.toLowerCase()));
    const base = cleanName(profile.name);
    let name = base;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = `${base.slice(0, 13)} ${n}`;
    const used = new Set(room.seats.map((s) => s.avatar));
    const avatar = AVATARS.includes(profile.avatar) && !used.has(profile.avatar) ? profile.avatar : AVATARS.find((a) => !used.has(a));
    return { id, name, avatar, bot, left: false };
  }

  function newRoom(kind, host, size = MAX_SEATS) {
    if (rooms.size >= MAX_ROOMS) throw new RuleError('Máy chủ đang đầy, hãy thử lại sau');
    let code;
    do code = Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
    while (rooms.has(code));
    const room = { code, kind, host, size, seats: [], game: null, memos: {}, updatedAt: Date.now() };
    rooms.set(code, room);
    return room;
  }

  function addHuman(room, id) {
    room.seats.push(uniqueSeat(room, id, conns.get(id).profile));
    seatOf.set(id, room.code);
  }

  function addBot(room, level, personality) {
    if (room.seats.length >= MAX_SEATS) throw new RuleError('Phòng đã đủ người');
    const p = Object.hasOwn(PERSONALITIES, personality) ? personality : 'investor';
    const l = Object.hasOwn(LEVELS, level) ? level : 'medium';
    const id = `bot-${randomBytes(6).toString('hex')}`;
    room.seats.push(uniqueSeat(room, id, { name: `Máy ${PERSONALITIES[p].name}` }, { level: l, personality: p }));
  }

  function start(room) {
    if (room.seats.length < 2) throw new RuleError('Cần ít nhất 2 người chơi');
    room.game = createGame(room.seats.map((s) => ({ id: s.id, name: s.name, token: s.avatar })), randomInt);
    changed(room);
  }

  function unqueue(id) {
    for (const [size, q] of queues) {
      const i = q.indexOf(id);
      if (i >= 0) { q.splice(i, 1); notifyQueue(size); }
    }
  }
  const notifyQueue = (size) => queues.get(size).forEach((id) => send(id, { type: 'queue', size, waiting: queues.get(size).length }));

  function leave(id) {
    unqueue(id);
    const room = rooms.get(seatOf.get(id));
    seatOf.delete(id);
    if (!room) return;
    const seat = room.seats.find((s) => s.id === id);
    if (!room.game) room.seats = room.seats.filter((s) => s !== seat);
    else if (seat) seat.left = true;
    if (!room.seats.some(isHumanSeat)) { destroy(room); return; }
    if (room.host === id) room.host = room.seats.find(isHumanSeat).id;
    changed(room);
  }

  const free = (id) => {
    const room = rooms.get(seatOf.get(id));
    if (room && room.game?.phase !== 'over') throw new RuleError('Bạn đang ở trong một phòng khác');
    if (room) leave(id);
    unqueue(id);
  };

  function mine(id) {
    const room = rooms.get(seatOf.get(id));
    if (!room) throw new RuleError('Bạn chưa ở trong phòng nào');
    return room;
  }
  function hostLobby(id) {
    const room = mine(id);
    if (room.host !== id) throw new RuleError('Chỉ chủ phòng mới làm được');
    if (room.game) throw new RuleError('Ván đã bắt đầu');
    return room;
  }

  const HANDLERS = {
    profile(id, m) { conns.get(id).profile = { name: cleanName(m.name), avatar: m.avatar }; },
    createSolo(id, m) {
      const bots = Array.isArray(m.bots) ? m.bots.slice(0, MAX_SEATS - 1) : [];
      if (!bots.length) throw new RuleError('Chọn ít nhất một đối thủ máy');
      free(id);
      const room = newRoom('solo', id);
      addHuman(room, id);
      bots.forEach((b) => addBot(room, b?.level, b?.personality));
      start(room);
    },
    createRoom(id) {
      free(id);
      const room = newRoom('private', id);
      addHuman(room, id);
      changed(room);
    },
    joinRoom(id, m) {
      const code = String(m.code ?? '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) throw new RuleError('Không tìm thấy phòng');
      const seat = room.seats.find((s) => s.id === id);
      if (!seat) {
        if (room.game) throw new RuleError('Ván đã bắt đầu');
        if (room.kind !== 'private') throw new RuleError('Không thể vào phòng này');
        if (room.seats.length >= MAX_SEATS) throw new RuleError('Phòng đã đủ người');
      }
      if (seatOf.get(id) !== code) free(id);
      if (seat) { seat.left = false; seatOf.set(id, code); }
      else addHuman(room, id);
      changed(room);
    },
    addBot(id, m) { const room = hostLobby(id); addBot(room, m.level, m.personality); changed(room); },
    removeBot(id, m) {
      const room = hostLobby(id);
      room.seats = room.seats.filter((s) => !(s.bot && s.id === m.id));
      changed(room);
    },
    start(id) { start(hostLobby(id)); },
    leave(id) { leave(id); send(id, { type: 'left' }); },
    queue(id, m) {
      const size = [2, 3, 4].includes(m.size) ? m.size : 2;
      free(id);
      const q = queues.get(size);
      q.push(id);
      if (q.length < size) { notifyQueue(size); return; }
      const players = q.splice(0, size);
      const room = newRoom('match', players[0], size);
      players.forEach((p) => { addHuman(room, p); send(p, { type: 'matched' }); });
      start(room);
    },
    cancelQueue(id) { unqueue(id); send(id, { type: 'left' }); },
    action(id, m) {
      const room = mine(id);
      if (!room.game) throw new RuleError('Ván chưa bắt đầu');
      const before = room.game.rollSeq;
      act(room.game, id, m.action, randomInt);
      if (room.game.rollSeq !== before) {
        room.rolled = true;
        // Lực lắc chỉ dùng cho hoạt ảnh, không ảnh hưởng kết quả.
        room.power = Math.min(1, Math.max(0, Number(m.power) || 0));
      }
      changed(room);
    },
  };

  return {
    async restore() {
      for (const room of await store.loadAll()) {
        if (Date.now() - room.updatedAt > T.ttl) { await store.remove(room.code); continue; }
        room.memos = {};
        rooms.set(room.code, room);
        for (const s of room.seats) if (isHumanSeat(s)) { seatOf.set(s.id, room.code); offline.set(s.id, Date.now()); }
      }
      return rooms.size;
    },

    connect(id, conn) {
      const old = conns.get(id);
      if (old && old !== conn) old.close?.();
      conns.set(id, conn);
      offline.delete(id);
      const room = rooms.get(seatOf.get(id));
      if (room) { broadcast(room); schedule(room); }
      else conn.send({ type: 'left' });
    },

    disconnect(id, conn) {
      if (conns.get(id) !== conn) return;
      conns.delete(id);
      offline.set(id, Date.now());
      unqueue(id);
      const room = rooms.get(seatOf.get(id));
      if (!room) return;
      if (!room.game && room.host === id) room.host = room.seats.find(connected)?.id ?? id;
      broadcast(room);
      schedule(room);
      // Hết thời gian chờ kết nối lại thì máy chơi thay.
      setTimeout(() => { if (rooms.has(room.code) && !conns.has(id)) { broadcast(room); schedule(room); } }, T.grace + 50).unref();
    },

    handle(id, msg) {
      try {
        if (!Object.hasOwn(HANDLERS, msg?.type)) throw new RuleError('Yêu cầu không hợp lệ');
        HANDLERS[msg.type](id, msg);
      } catch (e) {
        if (!(e instanceof RuleError)) console.error(e);
        send(id, { type: 'error', message: e instanceof RuleError ? e.message : 'Yêu cầu không hợp lệ' });
      }
    },

    sweep() {
      for (const room of [...rooms.values()]) {
        if (Date.now() - room.updatedAt > T.ttl && !room.seats.some(connected)) destroy(room);
      }
    },

    stats: () => ({ rooms: rooms.size, players: conns.size }),
    async flush() { await Promise.all(saving.values()); },
    close() { for (const code of [...timers.keys()]) clearTimers(code); },
  };
}
