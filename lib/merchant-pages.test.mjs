import assert from 'node:assert/strict';
import test from 'node:test';
import { parseProductPage } from './merchant-pages.mjs';

const url = 'https://www.vatanbilgisayar.com/test.html';
const offer = {
  url, price: '3000.50', priceCurrency: 'TRY', availability: 'https://schema.org/InStock',
  itemCondition: 'https://schema.org/NewCondition',
  shippingDetails: {
    shippingRate: { value: '20.00', currency: 'TRY' },
    shippingDestination: [{ addressCountry: 'TR' }],
  },
};

function html(offers) {
  const json = { '@graph': [{ '@type': 'Product', name: 'Test Kart&#x131;', mpn: 'TEST-X', brand: { name: 'Test' }, offers }] };
  return '<script type="application/ld+json">' + JSON.stringify(json) + '</script>';
}

test('extracts a matched new item, price, shipping and verified availability', () => {
  const item = parseProductPage(html(offer), url, 'gpu');
  assert.equal(item.name, 'Test Kartı');
  assert.equal(item.model, 'TEST-X');
  assert.equal(item.price, 300050);
  assert.equal(item.shipping, 2000);
  assert.equal(item.inStock, true);
});

test('does not guess variant, item condition, stock or currency', () => {
  for (const example of [
    [{ ...offer }, { ...offer, price: '2000' }],
    { ...offer, priceCurrency: 'USD' },
    { ...offer, itemCondition: undefined },
    { ...offer, availability: 'https://schema.org/PreOrder' },
    { ...offer, url: url + '?another-variant' },
  ]) assert.throws(() => parseProductPage(html(example), url, 'gpu'));
});
