// Invented data, for trying the page without a token.
export function demoData() {
  const entries = []; let n = 0; const add = e => entries.push({ id: 'd' + n++, note: '', ...e });
  const ms = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'];
  add({ type: 'purchase', date: '2026-01-02', kg: 5, paid: 95, discount: 0 });
  add({ type: 'weigh', date: '2026-01-03', kg: 5 });
  ms.forEach((m, i) => {
    add({ type: 'cups', payer: 'Team A', months: [m], amount: 18 + i * 1.8, price: .6, paid_on: m + '-28' });
    add({ type: 'cups', payer: 'Guest', months: [m], amount: 4.8, price: .6, paid_on: i < 5 ? m + '-25' : null });
  });
  add({ type: 'expense', date: '2026-03-10', amount: 24, category: 'Filters', note: 'demo' });
  add({ type: 'weigh', date: '2026-03-31', kg: 1.4 });
  add({ type: 'purchase', date: '2026-04-01', kg: 6, paid: 108, discount: 8 });
  return { version: 1, settings: { price: .6, dose: 23 }, payers: ['Team A', 'Guest'], entries };
}
