import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, act, alive, houseCount, hotelCount } from '../src/engine/game.js';
import { botAction, PERSONALITIES, LEVELS } from '../src/ai/bot.js';

function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

test('bot chơi hàng trăm ván không phạm luật và không kẹt', () => {
  const names = Object.keys(PERSONALITIES);
  const levels = Object.keys(LEVELS);
  let finished = 0;
  const GAMES = 300;
  for (let n = 0; n < GAMES; n++) {
    const rand = seeded(n + 7);
    const rng = (k) => Math.floor(rand() * k);
    const count = 2 + (n % 5);
    const g = createGame(Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: `B${i}`, token: i })), rng);
    const cfg = g.players.map((_, i) => ({ level: levels[(n + i) % 3], personality: names[(n + i) % 5] }));
    const memos = g.players.map(() => ({}));
    let steps = 0;
    while (g.phase !== 'over' && steps < 20000) {
      let moved = false;
      for (let i = 0; i < count && !moved; i++) {
        const a = botAction(g, `p${i}`, cfg[i], memos[i], rand);
        if (a) { act(g, `p${i}`, a, rng); moved = true; }
      }
      assert.ok(moved, `ván ${n} kẹt ở pha ${g.phase}: ${g.log.slice(-5).join(' | ')}`);
      assert.ok(g.players.every((p) => p.cash >= 0 && Number.isInteger(p.cash)), `tiền lỗi ván ${n}`);
      assert.ok(houseCount(g) <= 32 && hotelCount(g) <= 12);
      assert.ok(Object.values(g.props).every((pr) => alive(g).some((p) => p.id === pr.owner) || g.phase === 'over'));
      steps++;
    }
    if (g.phase === 'over') finished++;
  }
  console.log(`${finished}/${GAMES} ván kết thúc có người thắng`);
  assert.ok(finished > GAMES * 0.8);
});
