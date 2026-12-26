import assert from 'node:assert/strict';
import { suggest } from '../src/domain/upsell';
import type { Dish } from '../src/domain/types';

const dish = (id: string, categoryId: string, extra: Partial<Dish> = {}) =>
  ({ id, categoryId, isAvailable: true, isFeatured: false, variants: [], kind: 'SINGLE', ...extra }) as unknown as Dish;
const dishes = [dish('momo', 'main'), dish('thukpa', 'main'), dish('coke', 'drink'), dish('tea', 'drink'), dish('combo', 'drink', { kind: 'COMBO' }), dish('off', 'drink', { isAvailable: false }), dish('pudding', 'dessert', { isFeatured: true }), dish('cake', 'dessert', { isFeatured: true })];
const ids = (l: Dish[]) => l.map((d) => d.id);

// Pairs win, in rank order; combos, sold-out and carted dishes never appear.
assert.deepEqual(ids(suggest(['momo'], { momo: ['off', 'coke', 'combo', 'momo', 'tea'] }, dishes)), ['coke', 'tea']);
// Two mains already carted: no third main, even though paired.
assert.deepEqual(ids(suggest(['momo', 'thukpa'], { momo: ['thukpa'] }, dishes)).includes('thukpa'), false);
// No history: featured dishes from categories the cart lacks.
assert.deepEqual(ids(suggest(['momo'], {}, dishes)), ['pudding', 'cake']);
assert.deepEqual(suggest([], { momo: ['coke'] }, dishes), []);
// A lone drink in the cart can't pull three more drinks into the strip.
const drinks = [dish('momo', 'main'), dish('d1', 'drink'), dish('d2', 'drink'), dish('d3', 'drink'), dish('d4', 'drink')];
assert.deepEqual(ids(suggest(['momo'], { momo: ['d1', 'd2', 'd3', 'd4'] }, drinks)), ['d1', 'd2']);
console.log('upsell ok');
