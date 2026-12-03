import { stores } from './shared.mjs';

const supported = new Set(['gaminggen', 'vatan']);

export async function readLimited(response, sizeLimit) {
  if (!response.ok) throw Object.assign(new Error('Source unavailable'), { sourceStatus: response.status });
  if (!response.body) throw new Error('Source response has no body');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > sizeLimit) {
      await reader.cancel();
      throw new Error('Source response exceeded its size limit');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString();
}

function nodes(value) {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== 'object') return [];
  return [value, ...nodes(value['@graph'])];
}

function decode(value) {
  if (typeof value !== 'string') return value;
  const named = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt);/gi, (original, entity) => {
    if (!entity.startsWith('#')) return named[entity.toLowerCase()] || original;
    const hex = entity.toLowerCase().startsWith('#x');
    const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : original;
  });
}

function toCents(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return NaN;
  if (!/^\d+(?:\.\d{1,2})?$/.test(String(value))) return NaN;
  return Math.round(Number(value) * 100);
}

export function parseProductPage(body, url, category, allowImplicitNew = false) {
  const products = [];
  const blocks = body.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const block of blocks) {
    try {
      products.push(...nodes(JSON.parse(block[1])).filter(node => [node['@type']].flat().includes('Product')));
    } catch {
      // A page can include unrelated JSON-LD blocks.
    }
  }
  const candidates = products.flatMap(product => [product.offers].flat().filter(Boolean).map(offer => ({ product, offer })));
  const matches = candidates.filter(({ offer }) => offer.url && new URL(offer.url, url).href === url);
  if (matches.length !== 1) throw new Error('Did not find an unambiguous product and offer');
  const { product, offer } = matches[0];
  const name = decode(product.name);
  const availability = String(offer.availability).split('/').pop();
  const condition = String(offer.itemCondition).split('/').pop();
  const explicitNew = condition === 'NewCondition';
  const looksUsed = /yenilenmiş|teşhir|ikinci el|outlet|refurbish/i.test(name);
  if (looksUsed || !(explicitNew || (allowImplicitNew && !offer.itemCondition)) ||
      offer.priceCurrency !== 'TRY' || !['InStock', 'OutOfStock', 'SoldOut'].includes(availability)) {
    throw new Error('Unexpected condition, currency or availability');
  }
  const shipping = [offer.shippingDetails].flat().find(details =>
    details?.shippingRate?.currency === 'TRY' &&
    [details.shippingDestination].flat().some(destination => destination?.addressCountry === 'TR'));
  return {
    name,
    model: decode(product.mpn),
    brand: decode(product.brand?.name ?? product.brand),
    price: toCents(offer.price),
    shipping: toCents(shipping?.shippingRate.value),
    image: [product.image].flat().find(item => typeof item === 'string'),
    category, url, currency: 'TRY', condition: 'new', inStock: availability === 'InStock',
  };
}

export async function readMerchantPages(store, pages, now) {
  if (!supported.has(store) || !Array.isArray(pages) || !pages.length || pages.length > 12) {
    throw new Error('Merchant pages are limited to configured, verified gaminggen and vatan products');
  }
  const allowedHost = 'www.' + stores[store][1];
  const offers = [];
  async function readPage(page) {
    const url = new URL(page.url);
    const validPath = store === 'gaminggen' ? url.pathname.startsWith('/urun/') : url.pathname.endsWith('.html');
    if (url.protocol !== 'https:' || url.hostname !== allowedHost || url.port || url.username ||
        url.password || url.hash || url.search || !validPath) throw new Error('Unapproved product URL');
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000), cache: 'no-store' });
    const body = await readLimited(response, 4_000_000);
    const allowImplicitNew = store === 'gaminggen' && page.verifiedNew === true;
    return parseProductPage(body, url.href, page.category, allowImplicitNew);
  }
  for (let index = 0; index < pages.length; index += 3) {
    offers.push(...await Promise.all(pages.slice(index, index + 3).map(readPage)));
  }
  return { offers, observedAt: now };
}
