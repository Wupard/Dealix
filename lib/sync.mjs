import { createHash, randomUUID } from 'node:crypto';
import { services } from './admin.mjs';
import { evaluateProduct, freshFor, normalizeFeed } from './engine.mjs';
import { price } from './shared.mjs';

const minute = 60_000;

async function withLease(db, operation) {
  const lease = db.doc('internal/collector');
  const owner = randomUUID();
  const acquired = await db.runTransaction(async transaction => {
    const current = (await transaction.get(lease)).data();
    if (current?.until > Date.now()) return false;
    transaction.set(lease, { owner, until: Date.now() + 8 * minute });
    return true;
  });
  if (!acquired) return { busy: true };
  try {
    return await operation();
  } finally {
    await db.runTransaction(async transaction => {
      if ((await transaction.get(lease)).data()?.owner === owner) transaction.delete(lease);
    });
  }
}

async function loadFeeds(db, now) {
  const inputs = JSON.parse(process.env.DEALIX_FEEDS || '{}');
  if (!Object.keys(inputs).length) return [];
  const results = await Promise.all(Object.entries(inputs).map(async ([store, input]) => {
    const ref = db.doc('sourceSnapshots/' + store);
    try {
      const url = new URL(input.url);
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid feed URL');
      const headers = input.token ? { Authorization: 'Bearer ' + input.token } : {};
      const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(12_000), cache: 'no-store' });
      if (!response.ok || !response.body) throw new Error('Feed unavailable');
      const reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 900_000) { await reader.cancel(); throw new Error('Feed is too large'); }
        chunks.push(Buffer.from(value));
      }
      const data = JSON.parse(Buffer.concat(chunks).toString());
      const offers = normalizeFeed(store, data, now);
      const snapshot = { store, observedAt: data.observedAt, offers };
      await ref.set(snapshot);
      return snapshot;
    } catch {
      console.warn('Dealix feed unavailable:', store);
      const previous = (await ref.get()).data();
      return previous && now - previous.observedAt <= freshFor ? previous : null;
    }
  }));
  return results.filter(Boolean);
}

async function updateCatalog(db, feeds, now) {
  const groups = new Map();
  for (const feed of feeds) {
    for (const offer of feed.offers) {
      const grouped = groups.get(offer.id) || [];
      grouped.push(offer);
      groups.set(offer.id, grouped);
    }
  }
  const old = await db.collection('catalog').get();
  const previous = new Map(old.docs.map(document => [document.id, document.data()]));
  const products = new Map();
  const writer = db.bulkWriter();
  try {
    for (const id of new Set([...previous.keys(), ...groups.keys()])) {
      const before = previous.get(id);
      const offers = groups.get(id) || [];
      const source = offers[0] || before;
      const next = {
        name: source.name, model: source.model, category: source.category,
        image: source.image || null, description: source.description || '',
        ...evaluateProduct(offers, before, now),
      };
      products.set(id, { ...next, id });
      if (before?.active && !next.active) {
        const key = createHash('sha256').update(id + ':' + before.publishedAt).digest('hex').slice(0, 32);
        await writer.set(db.doc('archive/' + key), { ...before, productId: id, archivedAt: now });
      }
      const unique = offer => offer && { ...offer, observedAt: 0 };
      const stable = entry => entry && JSON.stringify({
        ...entry, updatedAt: 0,
        offer: unique(entry.offer), alternatives: entry.alternatives.map(unique),
      });
      if (stable(before) !== stable(next)) await writer.set(db.doc('catalog/' + id), next);
    }
    await writer.set(db.doc('publicMeta/sources'), { active: feeds.length });
  } finally {
    await writer.close();
  }
  return products;
}

async function sendEmail(uid, message, key, auth) {
  const { RESEND_API_KEY, DEALIX_EMAIL_FROM } = process.env;
  if (!RESEND_API_KEY || !DEALIX_EMAIL_FROM) return;
  const user = await auth.getUser(uid);
  if (user.disabled || !user.email || !user.emailVerified) return;
  const origin = 'https://www.wupard.xyz/dealix/';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({
      from: DEALIX_EMAIL_FROM, to: [user.email], subject: message.title,
      text: message.body + '\n' + origin + '?urun=' + message.product + '\n\nBildirim ayarları: ' + origin + '?sekme=ayarlar',
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error('Could not send email');
}

async function deliver(services, uid, devices, settings, message, state, cycle, now) {
  const { db, messaging, auth } = services;
  const email = Boolean(settings.email && process.env.RESEND_API_KEY && process.env.DEALIX_EMAIL_FROM);
  if (!devices.length && !email) return;
  const ref = db.doc('delivery/' + createHash('sha256').update(uid + ':' + message.id).digest('hex'));
  const previous = (await ref.get()).data();
  if (previous?.cycle === cycle && (previous.sent || previous.started + 2 * minute > now)) return;
  const key = createHash('sha256').update(uid + ':' + message.id + ':' + cycle).digest('hex');
  await ref.set({ cycle, started: now, sent: false });
  const jobs = devices.map(async device => {
    try {
      await messaging.send({ token: device.data().token, data: message, webpush: { headers: { TTL: '120' } } });
    } catch (error) {
      if (['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(error.code)) {
        const attemptedToken = device.data().token;
        await db.runTransaction(async transaction => {
          if ((await transaction.get(device.ref)).data()?.token === attemptedToken) transaction.delete(device.ref);
        });
        return;
      }
      throw error;
    }
  });
  if (email) jobs.push(sendEmail(uid, message, key, auth));
  const outcomes = await Promise.allSettled(jobs);
  if (outcomes.some(result => result.status === 'fulfilled')) await ref.set({ cycle, started: now, sent: true, ...state });
  if (outcomes.some(result => result.status === 'rejected')) console.warn('Dealix notification delivery incomplete');
}

async function notify(services, products, now) {
  const { db } = services;
  const [settings, devices, alarms] = await Promise.all([
    db.collection('users').get(), db.collectionGroup('devices').get(), db.collectionGroup('alarms').get(),
  ]);
  const users = new Map();
  function forUser(uid) {
    if (!users.has(uid)) users.set(uid, { devices: [], alarms: [] });
    return users.get(uid);
  }
  for (const row of settings.docs) forUser(row.id).settings = row.data();
  for (const row of devices.docs) forUser(row.ref.parent.parent.id).devices.push(row);
  for (const row of alarms.docs) forUser(row.ref.parent.parent.id).alarms.push(row);
  const active = [...products.values()].filter(product => product.active);
  for (const [uid, data] of users) {
    const preferences = data.settings || {};
    for (const product of active) {
      const repeat = [15, 30].includes(preferences.repeat) ? preferences.repeat * minute : Infinity;
      const cycle = product.publishedAt + Math.floor((now - product.publishedAt) / repeat) * (Number.isFinite(repeat) ? repeat : 0);
      await deliver(services, uid, data.devices, preferences, {
        id: 'deal-' + product.id, product: product.id, title: 'Dealix · Yeni fırsat',
        body: product.name + ' · ' + price(product.offer.total),
      }, {}, cycle, now);
    }
    for (const alarm of data.alarms) {
      const product = products.get(alarm.id);
      const target = alarm.data().target;
      const ref = db.doc('alarmStates/' + createHash('sha256').update(uid + ':' + alarm.id).digest('hex'));
      const state = (await ref.get()).data();
      const triggered = Boolean(product?.offer && product.offer.total <= target);
      // A stale or missing feed cannot re-arm a previously triggered alarm.
      if (!product?.offer) continue;
      const cycle = state?.triggered && state.target === target ? state.cycle : now;
      if (triggered) {
        await deliver(services, uid, data.devices, preferences, {
          id: 'alarm-' + alarm.id, product: alarm.id, title: 'Dealix · Hedef fiyata ulaşıldı',
          body: product.name + ' · ' + price(product.offer.total) + ' (hedef ' + price(target) + ')',
        }, {}, cycle, now);
      }
      if (state?.triggered !== triggered || state?.target !== target) await ref.set({ triggered, target, cycle });
    }
  }
}

export async function sync() {
  const servicesForSync = services();
  const { db } = servicesForSync;
  return withLease(db, async () => {
    const now = Date.now();
    const feeds = await loadFeeds(db, now);
    const products = await updateCatalog(db, feeds, now);
    await notify(servicesForSync, products, now);
    return { sources: feeds.length, products: products.size };
  });
}
