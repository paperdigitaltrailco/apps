// Checks that the calculator page's fee math gives the same numbers as Shop Profit Desk.
// Run from the workspace root: node shop/site/etsy-fee-calculator/check.js
// (or set PROFIT_LOGIC=/path/to/apps/etsy-profit/src/logic.js)
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const pagePath = path.join(__dirname, 'index.html');
const logicPath = process.env.PROFIT_LOGIC || path.resolve(__dirname, '../../../apps/etsy-profit/src/logic.js');
const App = require(logicPath);

const html = fs.readFileSync(pagePath, 'utf8');
const m = /<script id="fee-math">([\s\S]*?)<\/script>/.exec(html);
if (!m) throw new Error('fee-math script not found in index.html');
const sandbox = {}; sandbox.globalThis = sandbox;
vm.runInNewContext(m[1], sandbox);
const Page = sandbox.FeeMath;

// Page constants must equal the app's.
assert.deepStrictEqual({ ...Page.FEE_DEFAULTS }, { ...App.FEE_DEFAULTS }, 'fee constants differ');

const cases = [
  { name: 'plain $20 item, free shipping', price: 20, qty: 1, shipping: 0, discount: 0, salesTax: 0, materials: 0, packaging: 0, postage: 0 },
  { name: 'shipping included + costs', price: 28, qty: 1, shipping: 4.5, discount: 0, salesTax: 0, materials: 6, packaging: 1.2, postage: 4.1 },
  { name: 'discount + sales tax', price: 35, qty: 1, shipping: 5.95, discount: 7, salesTax: 2.71, materials: 9.5, packaging: 0.8, postage: 5.25 },
  { name: 'quantity 3 with shipping', price: 12.99, qty: 3, shipping: 6.5, discount: 0, salesTax: 0, materials: 2.15, packaging: 1.1, postage: 5.4 },
  { name: 'offsite ads 15%, $100 cap hit', price: 450, qty: 2, shipping: 40, discount: 25, salesTax: 0, materials: 120, packaging: 6, postage: 32, offsiteAds: true, offsitePct: 15 },
  { name: 'offsite ads 12%, under cap, qty 2 + discount', price: 24, qty: 2, shipping: 3.99, discount: 4.8, salesTax: 1.9, materials: 5, packaging: 1, postage: 3.99, offsiteAds: true, offsitePct: 12 },
  { name: 'offsite ads 12%, cap hit exactly region', price: 800, qty: 1, shipping: 33.34, discount: 0, salesTax: 0, materials: 300, packaging: 10, postage: 30, offsiteAds: true, offsitePct: 12 },
  { name: 'loss-making sale', price: 5, qty: 1, shipping: 0, discount: 0, salesTax: 0, materials: 4, packaging: 1, postage: 4.5 }
];

const keys = ['base', 'listingFee', 'transactionFee', 'processingFee', 'regulatoryFee', 'offsiteAdsFee', 'etsyFees', 'netReceived'];
let pass = 0;
for (const c of cases) {
  const page = Page.calcOrder(c);
  const fees = { offsitePct: c.offsitePct != null ? c.offsitePct : 15 };
  const sale = { id: 's1', date: '2026-12-01', productId: 'p1', qty: c.qty, price: c.price, shipping: c.shipping,
    discount: c.discount, salesTax: c.salesTax, offsiteAds: !!c.offsiteAds };
  const products = [{ id: 'p1', name: 'Item', unitCost: c.materials }];
  const expenses = [{ id: 'e1', date: '2026-12-01', amount: c.packaging, category: 'Packaging' },
    { id: 'e2', date: '2026-12-01', amount: c.postage, category: 'Postage & labels' }];
  const line = App.calcLineFees(sale, fees, 0, true);          // the app's per-sale fee function
  const order = App.computeOrderLines([sale], products, fees).get(sale); // what the app's fee panel shows
  const sum = App.summarize([sale], expenses, products, fees, null);   // the app's profit + margin
  for (const k of keys) {
    assert.strictEqual(page[k], line[k], `${c.name}: ${k} page ${page[k]} vs app calcLineFees ${line[k]}`);
    assert.strictEqual(page[k], order[k], `${c.name}: ${k} page ${page[k]} vs app computeOrderLines ${order[k]}`);
  }
  assert.strictEqual(page.etsyFees, sum.fees, `${c.name}: fees vs summarize`);
  assert.strictEqual(page.netReceived, sum.net, `${c.name}: kept vs summarize`);
  assert.strictEqual(page.costs, sum.costs, `${c.name}: costs vs summarize`);
  assert.strictEqual(page.profit, sum.profit, `${c.name}: profit vs summarize`);
  assert.ok(Math.abs(page.margin - sum.margin) < 1e-12, `${c.name}: margin vs summarize`);
  pass++;
  console.log(`ok  ${c.name.padEnd(46)} fees ${page.etsyFees.toFixed(2).padStart(7)}  kept ${page.netReceived.toFixed(2).padStart(7)}  profit ${page.profit.toFixed(2).padStart(7)}  margin ${(page.margin * 100).toFixed(1)}%${page.offsiteAdsFee === 100 ? '  (offsite cap hit)' : ''}`);
}

// Specific expectations from Etsy's published rates.
const twenty = Page.calcOrder(cases[0]);
assert.strictEqual(twenty.etsyFees, 2.35); assert.strictEqual(twenty.netReceived, 17.65);
assert.strictEqual(Page.calcOrder(cases[4]).offsiteAdsFee, 100, 'cap not applied');

// Reverse tool: the price it returns reaches the margin, one cent less does not.
for (const [c, target, dp] of [[cases[1], 0.4, null], [cases[3], 0.5, null], [cases[5], 0.3, 20]]) {
  const r = Page.priceForMargin(c, target, dp);
  assert.ok(r && r.result.margin >= target, 'reverse price misses target');
  const q = Math.floor(c.qty);
  const less = Page.calcOrder({ ...c, price: r.price - 0.01, discount: dp != null ? Page.round2((r.price - 0.01) * q * dp / 100) : c.discount });
  assert.ok(less.margin < target, 'reverse price is not the lowest');
  console.log(`ok  reverse: ${(target * 100)}% margin needs $${r.price.toFixed(2)} (gives ${(r.result.margin * 100).toFixed(2)}%)`);
  pass++;
}
assert.strictEqual(Page.priceForMargin(cases[1], 0.95, null), null, 'impossible margin should return null');
// Review cases: cent rounding makes margin wobble, very high targets need more than $100,000, and shipping alone can qualify.
{
  const bare = { price: 0, qty: 1, shipping: 0, discount: 0, salesTax: 0, materials: 0, packaging: 0, postage: 0, offsiteAds: false };
  const r37 = Page.priceForMargin(bare, 0.37, null);
  assert.ok(r37.result.margin >= 0.37 && r37.price <= 0.83, `37% should be met at $0.83 or less, got $${r37.price}`);
  for (let c = 1; c < Math.round(r37.price * 100); c++) assert.ok(Page.calcOrder({ ...bare, price: c / 100 }).margin < 0.37, `$${c / 100} also qualifies`);
  const high = Page.priceForMargin(bare, 0.904996, null);
  assert.ok(high && high.result.margin >= 0.904996, 'a reachable high target was called impossible');
  const ship = Page.priceForMargin({ ...bare, shipping: 10 }, 0.5, null);
  assert.strictEqual(ship.price, 0, 'shipping alone reaches 50%');
  console.log(`ok  reverse edge cases: 37% at $${r37.price.toFixed(2)}, 90.4996% at $${high.price.toFixed(2)}, $10 shipping 50% at $0.00`);
  pass++;
}
console.log(`\n${pass} checks passed; page math matches ${path.relative(process.cwd(), logicPath)} to the cent.`);
