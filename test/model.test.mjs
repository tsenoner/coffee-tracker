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
test('parseMoney reads euros with comma or point, in whole cents', () => {
  for (const [s, c] of [['18,30', 1830], ['18.30', 1830], ['18,3', 1830], ['€18,30', 1830], ['18,30 €', 1830], ['18.30 EUR', 1830], ['20', 2000], ['0,50', 50], ['18,', 1800], ['1.234,50', 123450], ['1,234.50', 123450]]) assert.equal(M.parseMoney(s), c, s);
  for (const s of ['', 'abc', '1.500', '1,500', '18,305', '1,2,3', '12.34.56', '-5']) assert.equal(M.parseMoney(s), null, s);
});
test('cupsFor divides cents by the price without float noise', () => { assert.equal(M.cupsFor(1830, .6), 30.5); near(M.cupsFor(890, .6), 14.8333, 1e-4); assert.equal(M.cupsFor(240, .6), 4); });
test('foldName ignores case, accents and letters that do not decompose', () => {
  assert.equal(M.foldName('Søren Ødegaard'), 'soren odegaard'); assert.equal(M.foldName('José  Núñez-Pons'), 'jose nunez pons');
  assert.equal(M.foldName("Ann O'Brien"), 'ann obrien'); assert.equal(M.foldName('Łukasz Weiß'), 'lukasz weiss');
  assert.ok(M.sameName('jose nunez pons', 'José Núñez-Pons')); assert.ok(!M.sameName('Jose', 'José Núñez'));
});
test('findPeople: word starts in any order, first names first, initials last, recent order kept', () => {
  const ps = ['Michael Heinzinger', 'Tim Karl', 'Alfred Ferrer Florensa', 'Tobias Olenyi', 'Kiana Seraj', 'Gagneurlab', 'Elias Kahl'];
  assert.deepEqual(M.findPeople(ps, 'hein'), ['Michael Heinzinger']);
  assert.deepEqual(M.findPeople(ps, 'k'), ['Kiana Seraj', 'Tim Karl', 'Elias Kahl']);
  assert.deepEqual(M.findPeople(ps, 'karl tim'), ['Tim Karl']);
  assert.deepEqual(M.findPeople(ps, 'FLORÉNSA'), ['Alfred Ferrer Florensa']);
  assert.deepEqual(M.findPeople(ps, 'aff'), ['Alfred Ferrer Florensa']);
  assert.deepEqual(M.findPeople(ps, 'to'), ['Tobias Olenyi']);
  assert.deepEqual(M.findPeople(ps, 'an'), []); assert.deepEqual(M.findPeople(ps, '  '), []);
});
test('payerFor matches a typed new name to an existing one, ignoring accents', () => assert.deepEqual(M.payerFor(['José Núñez'], 'Jose Nunez', 'Jose Nunez'), { payer: 'José Núñez' }));
test('empty data works', () => { const s = M.summary(base([]), '2026-01-01'); near(s.cash, 0); assert.deepEqual(M.resultSeries(base([])), []); });
test('validate', () => { assert.ok(M.validate({ type: 'cups', months: [] })); assert.equal(M.validate({ ...cups('2026-01', 6) }), null); });
test('demo is consistent', () => demoData().entries.forEach(e => assert.equal(M.validate(e), null)));
test('store retries on conflict and re-applies the change', async () => {
  const enc = o => Buffer.from(JSON.stringify(o)).toString('base64'); let puts = 0, sent;
  globalThis.fetch = async (u, o = {}) => o.method === 'PUT' ? (puts++ ? (sent = JSON.parse(o.body), { ok: true, json: async () => ({ content: { sha: 'z' } }) }) : { ok: false, status: 409 }) : { ok: true, json: async () => ({ sha: 's' + puts, content: enc({ entries: puts ? ['other'] : [], n: 'ü' }) }) };
  const d = await new GitHubStore({ repo: 'a/b', token: 't' }).save(x => x.entries.push('mine'), 'm');
  assert.deepEqual(d.entries, ['other', 'mine']); assert.equal(sent.sha, 's1'); assert.equal(JSON.parse(Buffer.from(sent.content, 'base64')).n, 'ü');
});

test('a new day moves only dates that still hold the old default', () => {
  const roll = v => M.rollDefaults(v, '2026-11-30', '2026-12-01');
  assert.deepEqual(roll({ paid_on: '2026-11-30', from: '2026-10', to: '2026-10' }), { paid_on: '2026-12-01', from: '2026-11', to: '2026-11' });
  assert.deepEqual(roll({ date: '2026-11-30' }), { date: '2026-12-01' });
  assert.deepEqual(roll({ paid_on: '', from: '2026-09', to: '2026-10' }), {});
  assert.deepEqual(roll({ date: '2026-11-12' }), {});
  assert.deepEqual(M.rollDefaults({ from: '2026-11', to: '2026-11' }, '2026-12-31', '2027-01-01'), { from: '2026-12', to: '2026-12' });
  assert.deepEqual(M.rollDefaults({ paid_on: '2026-12-01', from: '2026-11', to: '2026-11' }, '2026-12-01', '2026-12-02'), { paid_on: '2026-12-02' });
});

test('a discount that is not a number is refused', () => {
  const p = { type: 'purchase', date: '2026-11-30', kg: 6, paid: 103 };
  assert.equal(M.validate({ ...p, discount: NaN }), 'The discount must be 0 or more.');
  assert.equal(M.validate({ ...p, discount: null }), 'The discount must be 0 or more.');
  assert.equal(M.validate(p), null); assert.equal(M.validate({ ...p, paid: 0 }), null);
});
test('check reports each bad field', () => {
  assert.deepEqual(M.check({ type: 'cups', payer: '', months: [], amount: NaN, price: .6 }).map(x => x.field), ['payer', 'months', 'cups']);
  assert.deepEqual(M.check({ type: 'cups', payer: 'A', months: ['2026-01'], amount: NaN, price: NaN }).map(x => x.field), ['price']);
});
test('month guess follows the payer', () => {
  const g = ms => M.guessMonth(base([cups(ms, 6)]), 'A', '2026-12');
  assert.equal(g(['2026-10']), '2026-11'); assert.equal(g(['2026-12']), '2026-12'); assert.equal(g(['2026-08']), '2026-09');
  assert.equal(g(['2026-07']), '2026-11'); assert.equal(M.guessMonth(base([]), '', '2027-01'), '2026-12');
});
test('months read as words', () => {
  assert.equal(M.monthsText(['2026-06']), 'June 2026'); assert.equal(M.monthsText(['2026-06', '2026-07', '2026-08']), 'June to August 2026');
  assert.equal(M.monthsText(['2025-12', '2026-01']), 'December 2025 to January 2026');
  assert.equal(M.monthsText(['2026-06', '2026-07', '2026-10']), 'Jun, Jul, Oct 2026'); assert.equal(M.monthsText(['2024-12', '2025-03']), 'Dec 2024, Mar 2025');
});
test('search matches words, accents, amounts and state', () => {
  const e = { type: 'cups', payer: 'Zoë', months: ['2026-10'], amount: 18.5, price: .6, paid_on: null, note: '' };
  for (const q of ['zoe', 'october 18,5', '18.50 owed', 'CUPS 2026-10', '']) assert.ok(M.matches(e, q), q);
  assert.ok(!M.matches(e, 'zoe paid')); assert.ok(M.matches({ type: 'expense', date: '2025-04-08', amount: 25, category: 'Equipment', note: 'Wasserkocher' }, 'wasser apr'));
});
test('an unanswered save is marked uncertain, a refused one is not', async () => {
  const real = globalThis.fetch, reply = { sha: 's', content: btoa('{"entries":[]}') };
  const run = async put => { globalThis.fetch = async (u, o) => o.method === 'PUT' ? put() : new Response(JSON.stringify(reply)); try { await new GitHubStore({ repo: 'a/b', token: 't' }).save(() => {}, 'm'); } catch (e) { return e; } };
  try {
    assert.equal((await run(() => { throw new TypeError('x'); })).uncertain, true);
    assert.equal((await run(() => new Response('', { status: 502 }))).uncertain, true);
    assert.equal((await run(() => new Response('', { status: 401 }))).uncertain, false);
  } finally { globalThis.fetch = real; }
});
test('short names: initials of first and last name, one-word names unchanged', () => assert.deepEqual(
  M.shortNames(['Michael Heinzinger', 'Tobias Olenyi', 'Maurice B', 'Gagneurlab', 'Özil  von Ünal']),
  { 'Michael Heinzinger': 'MH', 'Tobias Olenyi': 'TO', 'Maurice B': 'MB', Gagneurlab: 'Gagneurlab', 'Özil  von Ünal': 'ÖÜ' }));
test('short names: clashing initials fall back to the full name', () => assert.deepEqual(
  M.shortNames(['Julius Schlensok', 'Jan Smith', 'IK', 'Ivan Kowalski', 'Elias Kahl']),
  { 'Julius Schlensok': 'Julius Schlensok', 'Jan Smith': 'Jan Smith', IK: 'IK', 'Ivan Kowalski': 'Ivan Kowalski', 'Elias Kahl': 'EK' }));
test('payerFor: known names, case fixed, new only when typed as new', () => {
  const ps = ['Kiana Seraj', 'Gagneurlab'];
  assert.deepEqual(M.payerFor(ps, 'Gagneurlab', null), { payer: 'Gagneurlab' });
  assert.deepEqual(M.payerFor(ps, 'gagneurlab', null), { payer: 'Gagneurlab' });
  assert.deepEqual(M.payerFor(ps, 'Ana Lee', 'Ana Lee'), { payer: 'Ana Lee', added: true });
  assert.deepEqual(M.payerFor(ps, 'Kiana', null), { missing: 'Kiana' });
});
test('settlement: what a payer owes, and what is left of a payment after settling it', () => {
  const d = base([{ id: 'a', ...cups('2026-10', 1.2) }, { id: 'b', ...cups(['2026-11'], 1.8) }, { id: 'c', ...cups('2026-09', 6, '2026-10-01') }, { id: 'x', ...cups('2026-10', 3), payer: 'B' }]);
  const s = M.settlement(d, 'A', 2000);
  assert.deepEqual(s.owed.map(e => e.id), ['a', 'b']); assert.equal(s.owedCents, 300); assert.equal(s.restCents, 1700);
  assert.deepEqual(s.months, ['2026-10', '2026-11']);
  assert.equal(M.settlement(d, 'A', 300).restCents, 0); assert.equal(M.settlement(d, 'A', 100).restCents, -200);
  assert.equal(M.settlement(d, 'Nobody', 500).owed.length, 0);
});
test('runway: this year’s use sets how long the beans last', () => {
  const d = base([{ type: 'weigh', date: '2025-12-02', kg: 5 }, { type: 'purchase', date: '2026-06-01', kg: 7, paid: 120 }, { type: 'weigh', date: '2026-12-02', kg: 6 }]);
  const r = M.runway(d, '2026-12-02');
  near(r.usedKg, 6); near(r.perMonth, 0.5, 0.01); assert.equal(r.until, '2027-12-02');
  assert.equal(M.runway(base([{ type: 'weigh', date: '2026-12-01', kg: 3 }]), '2026-12-02').until, null);
});
test('estimateSpans: estimated cups show as one span over their shown months', () => {
  const ms = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
  const est = { ...cups(['2026-06', '2026-07', '2026-08', '2026-09'], 18.8, '2026-12-02'), payer: 'MH', estimate: true };
  const d = base([est, { ...cups('2026-10', 1.2, '2026-12-02'), payer: 'MH' }, cups('2026-07', 1.8)]);
  const s = M.estimateSpans(d, ms);
  assert.deepEqual(Object.keys(s), ['MH']); assert.deepEqual(s.MH.months, ['2026-06', '2026-07', '2026-08', '2026-09']); near(s.MH.cups, 18.8 / .6);
  // Only the shown part of it, in proportion.
  const later = M.estimateSpans(d, ['2026-08', '2026-09', '2026-10']);
  assert.deepEqual(later.MH.months, ['2026-08', '2026-09']); near(later.MH.cups, 18.8 / .6 / 2);
  assert.deepEqual(M.estimateSpans(d, ['2026-10', '2026-11']), {});
});
test('estimateSpans: no span where the same person also has recorded cups', () => {
  const est = { ...cups(['2026-06', '2026-07'], 6, '2026-08-01'), estimate: true };
  assert.deepEqual(M.estimateSpans(base([est, cups('2026-07', 1.2)]), ['2026-06', '2026-07']), {});
});
test('estimated cups count like any cups for beans and money', () => {
  const est = { ...cups(['2026-06', '2026-07'], 6, '2026-08-01'), estimate: true }, d = base([{ type: 'weigh', date: '2026-05-31', kg: 2 }, est]);
  near(M.summary(d, '2026-08-01').stock, 2 - 10 * .02); near(M.summary(d, '2026-08-01').cupMoney, 6);
});
test('initials: first and last name, or the first two letters of a one-word name', () => {
  assert.equal(M.initials('Michael Heinzinger'), 'MH'); assert.equal(M.initials('Alfred Ferrer Florensa'), 'AF');
  assert.equal(M.initials('Gagneurlab'), 'Ga'); assert.equal(M.initials('Søren Ødegaard'), 'SØ');
});
test('owedByPayer adds up unpaid cups per person in cents, largest first', () => {
  const c = (payer, amount, paid_on = null) => ({ type: 'cups', payer, months: ['2026-01'], amount, price: .6, paid_on });
  assert.deepEqual(M.owedByPayer(base([c('A', .6), c('B', 1.8), c('A', .1), c('A', .2), c('C', 3, '2026-02-01'), { type: 'income', payer: 'D', date: '2026-01-01', amount: 5 }])), [['B', 180], ['A', 90]]);
  assert.deepEqual(M.owedByPayer(base([])), []);
});
test('frequentPayers ranks by cups entries in the last 12 months, then latest, then name, and fills up with the rest', () => {
  const c = (payer, m, paid_on = null) => ({ type: 'cups', payer, months: [m], amount: .6, price: .6, paid_on });
  const d = { ...base([c('Old', '2025-01'), c('Old', '2025-02'), c('Old', '2025-03'), c('Twice', '2026-05'), c('Twice', '2026-06'), c('Late', '2026-10'), c('Early', '2026-03'), c('Tie B', '2026-07'), c('Tie A', '2026-07')]), payers: ['Old', 'Twice', 'Late', 'Early', 'Tie B', 'Tie A', 'Never'] };
  assert.deepEqual(M.frequentPayers(d, '2026-12-03', 5), ['Twice', 'Late', 'Tie A', 'Tie B', 'Early']);
  assert.deepEqual(M.frequentPayers(d, '2026-12-03', 9), ['Twice', 'Late', 'Tie A', 'Tie B', 'Early', 'Old', 'Never']);
});
test('monthsBrief says months the short way and leaves out the current year', () => {
  assert.equal(M.monthsBrief(['2026-10'], '2026'), 'Oct');
  assert.equal(M.monthsBrief(['2025-10'], '2026'), 'Oct 2025');
  assert.equal(M.monthsBrief(['2026-06', '2026-07', '2026-08', '2026-09'], '2026'), 'Jun to Sept');
  assert.equal(M.monthsBrief(['2025-12', '2026-01'], '2026'), 'Dec 2025 to Jan');
  assert.equal(M.monthsBrief(['2026-03', '2026-05'], '2026'), 'Mar, May');
  assert.equal(M.monthsBrief(['2025-03', '2025-05'], '2026'), 'Mar, May 2025');
});
test('chipNames gives first names, and full names where first names clash', () => {
  assert.deepEqual(M.chipNames(['Michael Heinzinger', 'Jan Leusch', 'Gagneurlab', 'Michael Bernhofer', 'jan smith']),
    { 'Michael Heinzinger': 'Michael Heinzinger', 'Jan Leusch': 'Jan Leusch', Gagneurlab: 'Gagneurlab', 'Michael Bernhofer': 'Michael Bernhofer', 'jan smith': 'jan smith' });
  assert.deepEqual(M.chipNames(['Maurice Brenner', 'Julius Schlensok', 'Özil  von Ünal']), { 'Maurice Brenner': 'Maurice', 'Julius Schlensok': 'Julius', 'Özil  von Ünal': 'Özil' });
});
