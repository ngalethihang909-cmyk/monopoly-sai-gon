import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD, CHANCE, CHEST, OWNABLE, groupMembers } from '../src/engine/data.js';
import { createGame, act, applyCard, current, byId, taxBase, incomeTax, taxRate, rentFor, publicState } from '../src/engine/game.js';

// rng cho xúc xắc: mỗi lần gọi trả mặt tiếp theo trong danh sách.
const dice = (...faces) => () => faces.shift() - 1;
function game(n = 3) {
  const g = createGame(Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, token: i })), () => 0);
  g.turn = 0;
  return g;
}
const own = (g, pos, id, houses = 0, mortgaged = false) => { g.props[pos] = { owner: id, houses, mortgaged }; };
const P = (g, i = 0) => g.players[i];

test('bàn cờ đúng 40 ô, 22 ô đất, 4 góc, giá chuẩn', () => {
  assert.equal(BOARD.length, 40);
  assert.equal(BOARD.filter((s) => s.type === 'street').length, 22);
  assert.equal(OWNABLE.length, 28);
  assert.deepEqual([0, 10, 20, 30].map((i) => BOARD[i].name), ['Xuất phát', 'Nhà tù', 'Sòng bạc', 'Tòa án']);
  assert.equal(new Set(BOARD.filter((s) => s.price).map((s) => s.name)).size, 28);
  assert.ok(BOARD.every((s) => !s.name.startsWith('Đường')));
});

test('mỗi bộ 20 thẻ đủ ba loại', () => {
  for (const deck of [CHANCE, CHEST]) {
    assert.equal(deck.length, 20);
    assert.deepEqual(new Set(deck.map((c) => c.kind)), new Set(['lucky', 'unlucky', 'action']));
  }
});

test('từ chối mua thì đấu giá, người vừa đến vẫn được trả giá', () => {
  const g = game();
  act(g, 'p0', { type: 'roll' }, dice(1, 2));
  assert.equal(g.phase, 'buy');
  assert.throws(() => act(g, 'p0', { type: 'endTurn' }));
  act(g, 'p0', { type: 'decline' });
  assert.ok(g.auction.active.includes('p0'));
  act(g, 'p1', { type: 'bid', amount: 10 });
  act(g, 'p0', { type: 'bid', amount: 20 });
  act(g, 'p1', { type: 'pass' });
  act(g, 'p2', { type: 'pass' });
  assert.equal(g.props[3].owner, 'p0');
  assert.equal(P(g).cash, 1480);
  assert.equal(g.phase, 'end');
});

test('không ai trả giá thì người đến ô phải mua', () => {
  const g = game();
  act(g, 'p0', { type: 'roll' }, dice(1, 2));
  act(g, 'p0', { type: 'decline' });
  for (const id of ['p0', 'p1', 'p2']) act(g, id, { type: 'pass' });
  assert.equal(g.props[3].owner, 'p0');
  assert.equal(P(g).cash, 1440);
});

test('buộc mua nhưng thiếu tiền: thế chấp rồi nhận đất', () => {
  const g = game(2);
  P(g).cash = 10; own(g, 39, 'p0');
  act(g, 'p0', { type: 'roll' }, dice(1, 2));
  act(g, 'p0', { type: 'decline' });
  act(g, 'p0', { type: 'pass' }); act(g, 'p1', { type: 'pass' });
  assert.equal(g.debts[0].amount, 60);
  act(g, 'p0', { type: 'mortgage', pos: 39 });
  assert.equal(g.props[3].owner, 'p0');
  assert.equal(P(g).cash, 150);
  assert.equal(g.phase, 'end');
});

test('tù: đôi thì ra và đi, không được đổ thêm', () => {
  const g = game();
  P(g).pos = 10; P(g).inJail = true;
  act(g, 'p0', { type: 'roll' }, dice(3, 3));
  assert.equal(P(g).pos, 16);
  assert.equal(P(g).inJail, false);
  act(g, 'p0', { type: 'decline' });
  for (const id of ['p0', 'p1', 'p2']) act(g, id, { type: 'pass' });
  assert.equal(g.phase, 'end');
});

test('tù: trượt hai lần nộp tổng bốn xúc xắc nhân 10', () => {
  const g = game(2);
  P(g).pos = 10; P(g).inJail = true;
  act(g, 'p0', { type: 'roll' }, dice(1, 6));
  act(g, 'p0', { type: 'endTurn' });
  g.turn = 0; g.phase = 'roll';
  act(g, 'p0', { type: 'roll' }, dice(2, 3));
  assert.equal(P(g).cash, 1500 - 120);
  assert.equal(P(g).inJail, false);
  assert.equal(P(g).pos, 10);
});

test('sòng bạc: đôi nhận gấp đôi; thua mất tổng cộng ba lần tiền cược', () => {
  let g = game();
  P(g).pos = 17; P(g).cash = 500;
  act(g, 'p0', { type: 'roll' }, dice(1, 2));
  assert.equal(g.phase, 'casino');
  act(g, 'p0', { type: 'special' }, dice(4, 4));
  assert.equal(P(g).cash, 1000);
  g = game();
  P(g).pos = 17; P(g).cash = 500; own(g, 39, 'p0', 5); own(g, 34, 'p0', 5);
  act(g, 'p0', { type: 'roll' }, dice(1, 2));
  act(g, 'p0', { type: 'special' }, dice(1, 4));
  assert.equal(g.debts[0].amount, 1500);
  assert.throws(() => act(g, 'p0', { type: 'bankrupt' }), /đủ khả năng/);
});

test('sòng bạc: không trả nổi thì phá sản, đất đem đấu giá', () => {
  const g = game();
  P(g).pos = 17; own(g, 1, 'p0');
  act(g, 'p0', { type: 'roll' }, dice(1, 2));
  act(g, 'p0', { type: 'special' }, dice(1, 4));
  act(g, 'p0', { type: 'bankrupt' });
  assert.ok(P(g).bankrupt);
  assert.equal(g.auction.pos, 1);
  assert.equal(current(g).id, 'p1');
  act(g, 'p1', { type: 'bid', amount: 5 }); act(g, 'p2', { type: 'pass' });
  assert.equal(g.props[1].owner, 'p1');
  assert.equal(g.phase, 'roll');
});

test('tòa án: đôi thắng, khác nhau vào tù, không phạt tiền', () => {
  for (const [faces, jailed] of [[[5, 5], false], [[5, 4], true]]) {
    const g = game();
    P(g).pos = 27;
    act(g, 'p0', { type: 'roll' }, dice(1, 2));
    act(g, 'p0', { type: 'special' }, dice(...faces));
    assert.equal(P(g).inJail, jailed);
    assert.equal(P(g).pos, jailed ? 10 : 30);
    assert.equal(P(g).cash, 1500);
  }
});

test('đổ đôi ba lần vào tù', () => {
  const g = game();
  P(g).doubles = 2;
  act(g, 'p0', { type: 'roll' }, dice(2, 2));
  assert.ok(P(g).inJail);
  assert.equal(g.phase, 'end');
});

test('thuế lũy tiến một bậc, đất thế chấp tính 0', () => {
  assert.deepEqual([499, 500, 999, 1000, 2000, 3000].map(taxRate), [5, 10, 10, 15, 20, 25]);
  const g = game();
  own(g, 37, 'p0', 5); own(g, 39, 'p0', 5); own(g, 1, 'p0', 0, true);
  assert.equal(taxBase(g, 'p0'), 175 + 200 + 1000);
  assert.equal(incomeTax(g, 'p0'), Math.round(1375 * 0.15));
  P(g).pos = 1;
  act(g, 'p0', { type: 'roll' }, dice(1, 2));
  assert.equal(P(g).cash, 1500 - 206);
});

test('tiền thuê: nhóm đủ màu, ga, công ty', () => {
  const g = game();
  own(g, 1, 'p1'); assert.equal(rentFor(g, 1, 7), 2);
  own(g, 3, 'p1'); assert.equal(rentFor(g, 1, 7), 4);
  own(g, 5, 'p1'); own(g, 15, 'p1'); own(g, 25, 'p1'); assert.equal(rentFor(g, 5, 7), 100);
  own(g, 12, 'p1'); assert.equal(rentFor(g, 12, 7), 28);
  own(g, 28, 'p1'); assert.equal(rentFor(g, 12, 7), 70);
});

test('xây đều, bán nửa giá, thế chấp và chuộc 110%', () => {
  const g = game();
  own(g, 1, 'p0'); own(g, 3, 'p0');
  act(g, 'p0', { type: 'build', pos: 1 });
  assert.throws(() => act(g, 'p0', { type: 'build', pos: 1 }), /đều/);
  assert.throws(() => act(g, 'p0', { type: 'mortgage', pos: 3 }));
  act(g, 'p0', { type: 'sell', pos: 1 });
  assert.equal(P(g).cash, 1475);
  act(g, 'p0', { type: 'mortgage', pos: 1 });
  act(g, 'p0', { type: 'unmortgage', pos: 1 });
  assert.equal(P(g).cash, 1472);
});

test('giao dịch và đầu vào giả mạo bị từ chối', () => {
  const g = game();
  own(g, 1, 'p0');
  assert.throws(() => act(g, 'p0', { type: 'trade', to: 'p1', give: { props: [1], cash: -5 }, take: { props: [], cash: 0 } }));
  assert.throws(() => act(g, 'p1', { type: 'roll' }));
  assert.throws(() => act(g, 'p0', { type: '__proto__' }));
  assert.throws(() => act(g, 'p0', { type: 'constructor' }));
  act(g, 'p0', { type: 'trade', to: 'p1', give: { props: [1], cash: 0 }, take: { props: [], cash: 100 } });
  act(g, 'p1', { type: 'answerTrade', id: 1, accept: true });
  assert.equal(g.props[1].owner, 'p1');
  assert.equal(P(g).cash, 1600);
  assert.equal(publicState(g).decks, undefined);
});

// ---------- Kiểm thử đủ 40 thẻ ----------
function withCard(id, setup = () => {}, faces = []) {
  const g = game();
  P(g).pos = 7;
  g.phase = 'resolving';
  setup(g);
  applyCard(g, P(g), id, dice(...faces));
  return g;
}

test('thẻ cộng và trừ tiền cố định', () => {
  const delta = { c1: 150, c2: 200, c3: 100, c5: 100, c6: 250, c8: -100, c9: -100, c11: -150, c12: -100,
    k1: 100, k2: 150, k3: 50, k6: 100, k7: -100, k8: -50, k9: -150, k11: -100 };
  for (const [id, d] of Object.entries(delta)) assert.equal(P(withCard(id)).cash, 1500 + d, id);
});

test('thẻ liên quan nhiều người', () => {
  assert.deepEqual(withCard('c4').players.map((p) => p.cash), [1560, 1470, 1470]);
  assert.deepEqual(withCard('k12').players.map((p) => p.cash), [1400, 1550, 1550]);
  assert.deepEqual(withCard('k5').players.map((p) => p.cash), [1600, 1450, 1450]);
  assert.deepEqual(withCard('k5', (g) => { P(g, 2).cash = 2000; }).players.map((p) => p.cash), [1600, 1500, 1900]);
});

test('c7 mất đúng một lần lương', () => {
  const g = withCard('c7');
  applyCard(g, P(g), 'c16');
  assert.equal(P(g).cash, 1500);
  P(g).pos = 7;
  applyCard(g, P(g), 'c16');
  assert.equal(P(g).cash, 1700);
});

test('c10 tính mọi bất động sản, k10 tính số nhà', () => {
  assert.equal(P(withCard('c10', (g) => { own(g, 5, 'p0'); own(g, 12, 'p0'); own(g, 1, 'p0', 0, true); })).cash, 1350);
  assert.equal(P(withCard('k10', (g) => { own(g, 1, 'p0', 3); own(g, 3, 'p0', 5); })).cash, 1350);
});

test('k4 miễn một lần tiền thuê', () => {
  const g = withCard('k4', (x) => own(x, 39, 'p1'));
  applyCard(g, P(g), 'k20');
  assert.equal(P(g).cash, 1500);
  P(g).pos = 7;
  applyCard(g, P(g), 'k20');
  assert.equal(P(g).cash, 1450);
});

test('thẻ di chuyển thực hiện hiệu ứng ô đích', () => {
  for (const [id, phase] of [['c13', 'court'], ['k13', 'court'], ['c14', 'casino'], ['k14', 'casino']]) {
    assert.equal(withCard(id).phase, phase, id);
  }
  assert.ok(P(withCard('c15')).inJail);
  for (const [id, pos] of [['c17', 5], ['k15', 35], ['k16', 15], ['k20', 39]]) {
    const g = withCard(id);
    assert.equal(P(g).pos, pos, id);
    assert.equal(g.phase, 'buy', id);
  }
  assert.equal(P(withCard('c17')).cash, 1700, 'đi qua Xuất phát có lương');
  assert.equal(P(withCard('c16')).cash, 1700);
  const visit = withCard('k17', (g) => { P(g).pos = 17; });
  assert.equal(P(visit).pos, 10);
  assert.equal(P(visit).inJail, false);
  assert.equal(P(withCard('c18')).pos, 3);
  assert.equal(P(withCard('k18')).pos, 3);
  assert.equal(P(withCard('k19')).pos, 11);
  const near = withCard('c19', (g) => { own(g, 8, 'p0'); });
  assert.equal(P(near).pos, 9);
  assert.equal(near.phase, 'buy');
});

test('c20: 8 trừ tổng, tiến, lùi hoặc đứng yên', () => {
  for (const [faces, pos] of [[[1, 1], 13], [[6, 6], 3], [[4, 4], 7]]) {
    const g = withCard('c20');
    assert.equal(g.phase, 'wrongway');
    act(g, 'p0', { type: 'special' }, dice(...faces));
    assert.equal(P(g).pos, pos);
  }
});

test('hết bài thì xáo lại', () => {
  const g = game();
  g.decks.chance = { draw: [], discard: ['c1'] };
  P(g).pos = 4;
  act(g, 'p0', { type: 'roll' }, dice(1, 2));
  assert.equal(g.card.id, 'c1');
});

test('đấu giá quá tiền mặt: nhận đất, thế chấp chính ô đó để trả', () => {
  const g = game(2);
  P(g).cash = 100;
  act(g, 'p0', { type: 'roll' }, dice(2, 3));
  act(g, 'p0', { type: 'decline' });
  act(g, 'p0', { type: 'bid', amount: 180 });
  act(g, 'p1', { type: 'pass' });
  assert.equal(g.props[5].owner, 'p0');
  assert.equal(g.debts[0].amount, 180);
  assert.throws(() => act(g, 'p0', { type: 'endTurn' }));
  assert.throws(() => act(g, 'p0', { type: 'bankrupt' }), /đủ khả năng/);
  act(g, 'p0', { type: 'mortgage', pos: 5 });
  assert.equal(P(g).cash, 20);
  assert.equal(g.debts.length, 0);
  assert.equal(g.phase, 'end');
});

test('đấu giá quá tiền mặt: bán đất cho người khác để bù', () => {
  const g = game(2);
  P(g).cash = 0; own(g, 39, 'p0');
  act(g, 'p0', { type: 'roll' }, dice(1, 2));
  act(g, 'p0', { type: 'decline' });
  act(g, 'p0', { type: 'bid', amount: 300 });
  act(g, 'p1', { type: 'pass' });
  act(g, 'p0', { type: 'trade', to: 'p1', give: { props: [39], cash: 0 }, take: { props: [], cash: 350 } });
  act(g, 'p1', { type: 'answerTrade', id: 1, accept: true });
  assert.equal(P(g).cash, 50);
  assert.equal(g.props[3].owner, 'p0');
});

test('đấu giá quá khả năng: phá sản, đất trả về ngân hàng', () => {
  const g = game();
  act(g, 'p0', { type: 'roll' }, dice(1, 2));
  act(g, 'p0', { type: 'decline' });
  act(g, 'p1', { type: 'bid', amount: 5000 });
  act(g, 'p0', { type: 'pass' }); act(g, 'p2', { type: 'pass' });
  act(g, 'p1', { type: 'bankrupt' });
  assert.ok(P(g, 1).bankrupt);
  assert.equal(g.auction.pos, 3);
});
