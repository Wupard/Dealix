import { categories, stores } from './shared.mjs';

export const freshFor = 20 * 60 * 1000;
const historyFor = 30 * 24 * 60 * 60 * 1000;
const categoryIds = new Set(categories.map(([id]) => id));

function identifier(input) {
  return typeof input === 'string' ? input.trim().toLowerCase().replace(/[^a-z0-9-]/g, '') : '';
}
function label(input, limit) {
  return typeof input === 'string' ? input.trim().slice(0, limit) : '';
}
function cents(input, minimum = 1) {
  return Number.isSafeInteger(input) && input >= minimum && input <= 1_000_000_000;
}
function https(input, domain) {
  try {
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (domain && url.hostname !== domain && !url.hostname.endsWith('.' + domain)) return null;
    return url.href.length <= 1800 ? url.href : null;
  } catch {
    return null;
  }
}

export function normalizeFeed(store, data, now) {
  if (!Object.hasOwn(stores, store) || !Array.isArray(data?.offers) || data.offers.length > 200) throw new Error('Invalid offers payload');
  if (!Number.isSafeInteger(data.observedAt) || data.observedAt > now + 60_000 || data.observedAt < now - freshFor) {
    throw new Error('Price feed timestamp is stale or invalid');
  }
  const known = new Set();
  return data.offers.map(raw => {
    const model = label(raw?.model, 100);
    const brand = identifier(raw?.brand);
    const name = label(raw?.name, 140);
    const id = identifier(brand + '-' + model);
    const url = https(raw?.url, stores[store][1]);
    if (!brand || !model || id.length > 64 || !name || !url || raw.currency !== 'TRY' ||
      raw.condition !== 'new' || !cents(raw.price) || !cents(raw.shipping, 0) ||
      typeof raw.inStock !== 'boolean' || !categoryIds.has(raw.category) || known.has(id)) throw new Error('Invalid or duplicate offer');
    known.add(id);
    const couponCode = label(raw.coupon?.code, 40);
    const couponTerms = label(raw.coupon?.terms, 180);
    const coupon = raw.coupon?.public === true && couponCode && couponTerms &&
      cents(raw.coupon.price) && raw.coupon.price < raw.price &&
      Number.isSafeInteger(raw.coupon.endsAt) && raw.coupon.endsAt > now
      ? { code: couponCode, terms: couponTerms, price: raw.coupon.price, endsAt: raw.coupon.endsAt }
      : null;
    return {
      id, name, model, category: raw.category, description: label(raw.description, 200),
      image: https(raw.image, stores[store][1]),
      store, url, price: raw.price, shipping: raw.shipping, inStock: raw.inStock,
      observedAt: data.observedAt, coupon,
    };
  });
}

const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
};

const localDay = timestamp => Math.floor((timestamp + 3 * 60 * 60 * 1000) / 86_400_000);

export function evaluateProduct(sources, previous, now) {
  const listed = sources.filter(offer => offer.inStock && now - offer.observedAt <= freshFor)
    .map(({ store, price, shipping, observedAt, url, coupon }) => {
      const validCoupon = coupon?.endsAt > now ? coupon : null;
      return {
        store, price: price + shipping, total: (validCoupon?.price ?? price) + shipping,
        observedAt, url, coupon: validCoupon,
      };
    }).sort((a, b) => a.total - b.total || a.store.localeCompare(b.store));
  const [offer, ...competitors] = listed;
  const historical = (previous?.history || []).filter(point => point.at >= now - historyFor);
  const day = localDay(now);
  const priorDays = historical.filter(point => localDay(point.at) < day);
  const market = competitors.length >= 2 ? median(competitors.map(entry => entry.total)) : null;
  const past = priorDays.length >= 3 ? median(priorDays.map(entry => entry.total)) : null;
  const reference = market && past ? Math.min(market, past) : market || (competitors.length ? past : null);
  const discount = offer && reference ? Math.max(0, Math.floor(100 - offer.total * 100 / reference)) : 0;
  const active = discount >= 12;
  const history = [...historical];
  if (offer) {
    const last = history.at(-1);
    if (!last || localDay(last.at) < day) history.push({ at: now, total: offer.total });
    else if (offer.total < last.total) history[history.length - 1] = { at: now, total: offer.total };
  }
  return {
    offer: offer || null,
    alternatives: competitors.slice(0, 3),
    active, reference, discount, history,
    publishedAt: active ? (previous?.active ? previous.publishedAt : now) : previous?.publishedAt || null,
    updatedAt: now,
  };
}
