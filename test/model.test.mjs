import test from 'node:test'; import assert from 'node:assert/strict';
import * as M from '../model.js'; import { demoData } from '../demo.js'; import { GitHubStore } from '../store.js';
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const base = entries => ({ settings: { price: .6, dose: 20 }, payers: [], entries });
const cups = (m, amount, paid_on = null) => ({ type: 'cups', payer: 'A', months: [].concat(m), amount, price: .6, paid_on });
test('late payment does not touch stock after a weigh-in', () => {
  const d = late => base([{ type: 'purchase', date: '2026-07-01', kg: 5, paid: 90 }, cups('2026-07', 30, late), { type: 'weigh', date: '2026-09-07', kg: 3 }]);
  near(M.summary(d('2026-11-12'), '2026-11-30').stock, 3); near(M.summary(d('2026-08-01'), '2026-11-30').stock, 3);
});
test('unrecorded between counts is start + bought - end - recorded - known', () => {
  const g = M.stockSeries(base([{ type: 'weigh', date: '2026-01-31', kg: 2 }, cups('2026-02', 30), { type: 'purchase', date: '2026-02-10', kg: 4, paid: 80 }, { type: 'adjust', date: '2026-02-12', kg: -.5 }, { type: 'weigh', date: '2026-02-28', kg: 4 }]), '2026-02-28').gaps[0];
  near(g.recorded, 1); near(g.unrecorded, 2 + 4 - 4 - 1 - .5);
});
test('unpaid cups are owed, not cash', () => { const s = M.summary(base([cups('2026-01', 6), cups('2026-01', 12, '2026-02-01')]), '2026-03-01'); near(s.cash, 12); near(s.owed, 6); });
test('discount is in list price only', () => { const p = M.purchases(base([{ type: 'purchase', date: '2026-01-01', kg: 6, paid: 103, discount: 10 }]))[0]; near(p.perKg, 103 / 6); near(p.listPerKg, 113 / 6); });
test('multi-month cups split evenly', () => near(M.cupsByPayerMonth(base([cups(['2026-01', '2026-03'], 12)])).A['2026-03'], 10));
test('parseNum', () => { assert.equal(M.parseNum('1,5'), 1.5); assert.equal(M.parseNum('x'), null); assert.equal(M.parseNum(''), null); });
test('empty data works', () => { const s = M.summary(base([]), '2026-01-01'); near(s.cash, 0); assert.deepEqual(M.resultSeries(base([])), []); });
test('validate', () => { assert.ok(M.validate({ type: 'cups', months: [] })); assert.equal(M.validate({ ...cups('2026-01', 6) }), null); });
test('demo is consistent', () => demoData().entries.forEach(e => assert.equal(M.validate(e), null)));
test('store retries on conflict and re-applies the change', async () => {
  const enc = o => Buffer.from(JSON.stringify(o)).toString('base64'); let puts = 0, sent;
  globalThis.fetch = async (u, o = {}) => o.method === 'PUT' ? (puts++ ? (sent = JSON.parse(o.body), { ok: true, json: async () => ({ content: { sha: 'z' } }) }) : { ok: false, status: 409 }) : { ok: true, json: async () => ({ sha: 's' + puts, content: enc({ entries: puts ? ['other'] : [], n: 'ü' }) }) };
  const d = await new GitHubStore({ repo: 'a/b', token: 't' }).save(x => x.entries.push('mine'), 'm');
  assert.deepEqual(d.entries, ['other', 'mine']); assert.equal(sent.sha, 's1'); assert.equal(JSON.parse(Buffer.from(sent.content, 'base64')).n, 'ü');
});
