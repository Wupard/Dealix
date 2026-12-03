import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateProduct, normalizeFeed, freshFor } from './engine.mjs';

const now = Date.UTC(2026, 11, 3, 10);
const day = 86400000;
const choice = (store, amount, extras = {}) => ({
  store, price: amount, shipping: 0, inStock: true, observedAt: now, url: 'https://example.test',
  ...extras,
});

test('offers below the market threshold use the median of competitor prices', () => {
  const result = evaluateProduct([choice('one', 350000), choice('two', 400000), choice('three', 400000)], null, now);
  assert.equal(result.active, true);
  assert.equal(result.discount, 12);
  assert.equal(result.reference, 400000);
});

test('recent history prevents inflated comparison prices from producing a deal', () => {
  const history = [1, 2, 3].reverse().map(days => ({ at: now - days * day, total: 340000 }));
  const result = evaluateProduct([choice('one', 350000), choice('two', 400000), choice('three', 400000)], { history }, now);
  assert.equal(result.reference, 340000);
  assert.equal(result.active, false);
});

test('out of stock, stale and expired coupons cannot publish an offer', () => {
  const result = evaluateProduct([
    choice('one', 250000, { inStock: false }),
    choice('two', 250000, { observedAt: now - freshFor - 1 }),
    choice('three', 400000, { coupon: { price: 250000, endsAt: now } }),
    choice('four', 400000), choice('five', 400000),
  ], null, now);
  assert.equal(result.offer.total, 400000);
  assert.equal(result.offer.coupon, null);
  assert.equal(result.active, false);
});

test('total price includes shipping, with or without a valid public coupon', () => {
  const coupon = { code: 'X', price: 250000, endsAt: now + 60000 };
  const result = evaluateProduct([
    choice('one', 300000, { shipping: 1000, coupon }), choice('two', 300000), choice('three', 310000),
  ], null, now);
  assert.equal(result.offer.total, 251000);
  assert.equal(result.offer.price, 301000);
  assert.deepEqual(result.offer.coupon, coupon);
});

test('normalized feed rejects merchant links outside the merchant domain and stale data', () => {
  const raw = {
    brand: 'MSI', model: '5060-X', name: 'MSI 5060', category: 'gpu', url: 'https://www.itopya.com/urun',
    price: 350000, shipping: 0, currency: 'TRY', condition: 'new', inStock: true,
  };
  assert.equal(normalizeFeed('itopya', { observedAt: now, offers: [raw] }, now)[0].id, 'msi-5060-x');
  assert.throws(() => normalizeFeed('itopya', { observedAt: now, offers: [{ ...raw, url: 'https://itopya.com.example.test/urun' }] }, now));
  assert.throws(() => normalizeFeed('itopya', { observedAt: now - freshFor - 1, offers: [raw] }, now));
});
