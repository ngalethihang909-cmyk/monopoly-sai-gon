import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { startServer } from '../src/server/index.js';

const timing = { bot: 10, roll: 10, grace: 150, turn: 400, auction: 150 };

function client(port, token, name = 'An') {
  const ws = new WebSocket(`ws://localhost:${port}/ws`);
  const c = { ws, inbox: [], room: null, waiters: [] };
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    c.inbox.push(m);
    if (m.type === 'welcome') { c.token = m.token; c.id = m.id; }
    if (m.type === 'room') c.room = m.room;
    c.waiters = c.waiters.filter((w) => !w());
  });
  c.send = (m) => ws.send(JSON.stringify(m));
  c.until = (pred, ms = 5000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`hết giờ chờ: ${pred}`)), ms);
    const check = () => { if (!pred(c)) return false; clearTimeout(timer); resolve(c); return true; };
    if (!check()) c.waiters.push(check);
  });
  c.ready = new Promise((r) => ws.on('open', () => { c.send({ type: 'hello', token, name, avatar: '🛵' }); r(); }))
    .then(() => c.until((x) => x.id));
  return c;
}
const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'cty-'));

test('phòng riêng: mời bằng mã, đồng bộ, trùng tên, chống giả lượt, kết nối lại, máy chơi thay', async () => {
  const app = await startServer({ port: 0, dataDir: await tmp(), timing });
  const a = client(app.port); await a.ready;
  a.send({ type: 'createRoom' });
  await a.until((c) => c.room);
  const b = client(app.port); await b.ready;
  b.send({ type: 'joinRoom', code: a.room.code.toLowerCase() });
  await a.until((c) => c.room.seats.length === 2);
  assert.deepEqual(a.room.seats.map((s) => s.name), ['An', 'An 2']);
  assert.notEqual(a.room.seats[0].avatar, a.room.seats[1].avatar);
  b.send({ type: 'start' });
  await b.until((c) => c.inbox.some((m) => m.type === 'error'));
  a.send({ type: 'start' });
  await b.until((c) => c.room.game);
  assert.equal(b.room.game.decks, undefined);
  assert.ok(!JSON.stringify(b.inbox).includes(a.token), 'không lộ mã bí mật của người khác');

  const game = a.room.game;
  const [mover, other] = game.players[game.turn].id === a.id ? [a, b] : [b, a];
  const errors = () => other.inbox.filter((m) => m.type === 'error').length;
  const before = errors();
  other.send({ type: 'action', action: { type: 'roll', dice: [6, 6] } });
  await other.until(() => errors() > before);
  mover.send({ type: 'action', action: { type: 'roll', dice: [9, 9] }, power: 99 });
  await other.until((c) => c.room.game.rollSeq >= 1);
  await mover.until((c) => c.room.game.rollSeq >= 1);
  assert.deepEqual(a.room.game.dice, b.room.game.dice);
  assert.ok(a.room.game.dice.every((d) => d >= 1 && d <= 6));

  b.ws.close();
  await a.until((c) => c.room.seats.find((s) => s.id === b.id).auto);
  const b2 = client(app.port, b.token); await b2.ready;
  await b2.until((c) => c.room);
  assert.equal(b2.id, b.id);
  await a.until((c) => !c.room.seats.find((s) => s.id === b.id).auto);

  // Không ai bấm gì: hết giờ thì ván vẫn tiếp tục.
  const rolls = a.room.game.rollSeq;
  await a.until((c) => c.room.game.rollSeq > rolls + 1, 15000);

  b2.send({ type: 'leave' });
  await a.until((c) => c.room.seats.find((s) => s.id === b.id).left);
  a.ws.close(); b2.ws.close();
  await app.close();
});

test('ghép trận ngẫu nhiên, hủy tìm, nhiều phòng và khôi phục sau khi khởi động lại', async () => {
  const dataDir = await tmp();
  let app = await startServer({ port: 0, dataDir, timing });
  const x = client(app.port); await x.ready;
  x.send({ type: 'queue', size: 2 });
  await x.until((c) => c.inbox.some((m) => m.type === 'queue'));
  x.send({ type: 'cancelQueue' });
  const [y, z] = [client(app.port, null, 'Y'), client(app.port, null, 'Z')];
  await Promise.all([y.ready, z.ready]);
  y.send({ type: 'queue', size: 2 });
  z.send({ type: 'queue', size: 2 });
  await y.until((c) => c.room?.game);
  await z.until((c) => c.inbox.some((m) => m.type === 'matched'));
  assert.equal(x.room, null);

  x.send({ type: 'createSolo', bots: [{ level: 'hard', personality: 'reckless' }, { level: 'easy', personality: 'saver' }] });
  await x.until((c) => c.room?.game);
  assert.notEqual(x.room.code, y.room.code);
  const code = y.room.code;
  await app.close();

  app = await startServer({ port: 0, dataDir, timing });
  const y2 = client(app.port, y.token, 'Y'); await y2.ready;
  await y2.until((c) => c.room?.game);
  assert.equal(y2.room.code, code);
  y2.ws.close();
  await app.close();
});
