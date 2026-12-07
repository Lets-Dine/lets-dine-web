import assert from 'node:assert/strict';
import { categoryMix, ordersCsv, prepTime, tableTurnover, weekdayHourGrid } from '../src/domain/analyticsExtras';
import { buildReportFromOrders } from '../src/domain/analyticsReport';
import type { Dish, MenuCategory, Order } from '../src/domain/types';

const at = (iso: string) => new Date(iso).toISOString();
const item = (dishId: string, quantity: number, unitPrice: number, status = 'SERVED', statusUpdatedAt = at('2026-03-02T12:20:00')) =>
  ({ dishId, dishNameSnapshot: dishId, quantity, unitPrice, status, statusUpdatedAt }) as unknown as Order['items'][number];
const order = (o: Partial<Order>) =>
  ({ reference: 'A1', orderType: 'DINE_IN', tableId: 't1', tableName: 'T1', status: 'COMPLETED', acceptedAt: null, completedAt: null,
     createdAt: at('2026-03-02T12:00:00'), items: [], subtotal: 0, serviceCharge: 0, tax: 0, discount: 0, total: 0, ...o }) as Order;

const from = Date.parse('2026-03-01T00:00:00');
const to = Date.parse('2026-03-08T00:00:00');
const dishes = [{ id: 'd1', categoryId: 'c1' }, { id: 'd2', categoryId: 'c2' }] as Dish[];
const categories = [{ id: 'c1', name: 'Mains', emoji: '' }, { id: 'c2', name: 'Drinks', emoji: '' }] as MenuCategory[];

const orders = [
  order({ total: 1000, completedAt: at('2026-03-02T12:40:00'), acceptedAt: at('2026-03-02T12:01:00'),
          items: [item('d1', 1, 800, 'READY', at('2026-03-02T12:11:00')), item('d2', 1, 200)] }),
  order({ reference: 'A2', status: 'CANCELLED', total: 500, items: [item('d1', 1, 500)] }),
  order({ reference: 'A3', createdAt: at('2026-02-01T12:00:00'), total: 900, items: [item('d1', 1, 900)] }), // outside window
];

// Monday 12:00 (2026-03-02 is a Monday); the cancelled order and the out-of-window one don't count.
assert.equal(weekdayHourGrid(orders, from, to)[0][12], 1);

const mix = categoryMix(orders, dishes, categories, from, to);
assert.deepEqual(mix.map((m) => m.name), ['Mains', 'Drinks']);
assert.equal(mix[0].share, 0.8);

assert.deepEqual(tableTurnover(orders, from, to).map((t) => [t.name, t.orders, t.revenue, t.avgMinutes]), [['T1', 1, 1000, 40]]);

const prep = prepTime(orders, from, to);
assert.equal(prep.averageMinutes, 10); // accepted 12:01 → READY 12:11; the SERVED line is ignored
assert.equal(prep.samples, 1);

const csv = ordersCsv([order({ reference: '=cmd', tableName: 'a,b', total: 1250 })], from, to).split('\n');
assert.equal(csv.length, 2);
assert.match(csv[1], /^'=cmd,.*"a,b".*,12.5$/); // formula-escaped, comma-quoted, minor → major
// Nearest-rank p90: 10 samples → the 9th, not the maximum.
const ten = Array.from({ length: 10 }, (_, i) =>
  order({ acceptedAt: at('2026-03-02T12:00:00'), items: [item('d1', 1, 100, 'READY', at(`2026-03-02T12:${String(i + 1).padStart(2, '0')}:00`))] }));
assert.equal(prepTime(ten, from, to).p90Minutes, 9);

const tricky = ordersCsv([order({ reference: '\t=1+1', tableName: 'a\rb', deliveryFee: 150, total: 1150 })], from, to);
assert.match(tricky, /"'\t=1\+1"?|'\t=1\+1/); // tab-led formula neutralised
assert.match(tricky, /"a\rb"/); // bare CR quoted
assert.match(tricky, /,1\.5,0,11\.5$/); // delivery fee column present, then discount, total
// Demo mode builds the same report shape the backend returns, from the same fixtures.
const menuDishes = [
  { id: 'd1', name: 'Momo', categoryId: 'c1', isAvailable: true, isArchived: false, stats: { avgRating: null, ratingCount: 0, recommendRate: null } },
  { id: 'd2', name: 'Chiya', categoryId: 'c2', isAvailable: true, isArchived: false, stats: { avgRating: null, ratingCount: 0, recommendRate: null } },
] as unknown as Dish[];
const built = buildReportFromOrders(orders, menuDishes, categories, 'month', Date.parse('2026-03-10T12:00:00'));
assert.equal(built.summary.orders.current, 1); // the cancelled order is not an order
assert.equal(built.summary.cancelled.current, 1);
assert.equal(built.summary.cancelled.tickets, 2);
assert.equal(built.weekdayHours[0][12], 1);
assert.equal(built.dailyRevenue.length, 10); // month to date: 1st to the 10th
assert.equal(built.dailyRevenue.at(-1)?.date, '2026-03-10');
assert.deepEqual(built.dishes.mostOrdered.map((d) => d.dishId), ['d1', 'd2']);
assert.deepEqual(built.tables.map((t) => [t.name, t.averageMinutes]), [['T1', 40]]);
console.log('analytics extras: ok');
