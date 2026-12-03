'use client';

import { useEffect, useRef, useState } from 'react';
import { Activity, ArrowDownRight, ArrowLeft, ArrowUpRight, Bell, ChevronDown, CircleHelp, Clock3, Cpu, Gauge, Heart, LayoutGrid, Monitor, Moon, Radar, Search, Settings, Sun, Tag, X, Zap } from 'lucide-react';
import { collection, deleteDoc, doc, limit, onSnapshot, orderBy, query, setDoc, where } from 'firebase/firestore';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { getMessaging, getToken, isSupported } from 'firebase/messaging';
import { app, auth, configured, db, emailEnabled, pushKey, signIn } from '../lib/client';
import { categories, price, stores } from '../lib/shared.mjs';

const tabs = [
  ['deals', 'Fırsatlar', Zap], ['products', 'Ürünler', LayoutGrid],
  ['coupons', 'Kuponlar', Tag], ['archive', 'Eski fırsatlar', Clock3],
  ['favorites', 'Favoriler', Heart], ['settings', 'Ayarlar', Settings],
];
const themeIcons = { dark: Moon, light: Sun, system: Monitor };
const labels = Object.fromEntries(categories);
const dateFormat = new Intl.DateTimeFormat('tr-TR', { month: 'short', day: 'numeric', timeZone: 'Europe/Istanbul' });
const defaults = { repeat: 0, email: false };
const themes = ['system', 'light', 'dark'];

function rows(snapshot) {
  return snapshot.docs.map(item => ({ ...item.data(), id: item.id }));
}

function Brand() {
  return <span className="brand"><span className="brand-mark"><Zap size={20} fill="currentColor" /></span>Dealix</span>;
}

function ProductCard({ item, archived, saved, onFavorite, onDetails }) {
  const offer = item.offer;
  return <article className="product">
    <div className="product-media">
      {offer?.url && !archived
        ? <a href={offer.url} target="_blank" rel="noopener noreferrer" aria-label={item.name + ' mağaza sayfası'}>{item.image ? <img src={item.image} alt={item.name} loading="lazy" /> : <Cpu size={42} />}</a>
        : item.image ? <img src={item.image} alt={item.name} loading="lazy" /> : <Cpu size={42} />}
      {item.discount > 0 && <span className="discount">%{item.discount} aşağıda</span>}
      <button type="button" className={'icon favorite ' + (saved ? 'selected' : '')} onClick={onFavorite} aria-label={saved ? 'Favorilerden çıkar' : 'Favoriye ekle'} aria-pressed={saved}><Heart size={19} fill={saved ? 'currentColor' : 'none'} /></button>
    </div>
    <div className="product-body">
      <span className="eyebrow">{offer ? stores[offer.store]?.[0] : labels[item.category]}</span>
      <h3>{item.name}</h3>
      <p className="product-description">{item.description || item.model}</p>
      {offer && <div className="product-price">{offer.coupon && <small>{price(offer.price)} normal fiyat</small>}<strong>{price(offer.total)}</strong>{offer.coupon && <small className="accent">Kuponla · {offer.coupon.code}</small>}</div>}
      <div className="product-actions">
        <button className="text-button" onClick={onDetails}>Devamını oku</button>
        {offer?.url && !archived && <a className="pill primary" href={offer.url} target="_blank" rel="noopener noreferrer">Siteye git <ArrowUpRight size={15} /></a>}
      </div>
    </div>
  </article>;
}

function PriceChart({ history }) {
  const canvas = useRef(null);
  useEffect(() => {
    if (history.length < 2 || !canvas.current) return;
    const target = canvas.current;
    function draw() {
      const width = target.clientWidth;
      const height = 145;
      const scale = window.devicePixelRatio || 1;
      target.width = width * scale;
      target.height = height * scale;
      const ctx = target.getContext('2d');
      ctx.scale(scale, scale);
      const styles = getComputedStyle(target);
      const values = history.map(point => point.total);
      const min = Math.min(...values);
      const max = Math.max(...values);
      const first = history[0].at;
      const span = history.at(-1).at - first || 1;
      ctx.strokeStyle = styles.getPropertyValue('--line');
      ctx.beginPath();
      for (const y of [14, 72, 130]) { ctx.moveTo(8, y); ctx.lineTo(width - 8, y); }
      ctx.stroke();
      ctx.strokeStyle = styles.getPropertyValue('--accent');
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      history.forEach((point, index) => {
        const x = 8 + ((point.at - first) / span) * (width - 16);
        const y = max === min ? 72 : 130 - ((point.total - min) / (max - min)) * 116;
        if (index) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.stroke();
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(target);
    const themeObserver = new MutationObserver(draw);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => { observer.disconnect(); themeObserver.disconnect(); };
  }, [history]);
  if (history.length < 2) return <p className="muted">Grafik için en az iki fiyat kaydı gerekiyor.</p>;
  const low = Math.min(...history.map(point => point.total));
  const high = Math.max(...history.map(point => point.total));
  return <div className="history"><canvas ref={canvas} aria-label={'Fiyat geçmişi. En düşük ' + price(low) + ', en yüksek ' + price(high)} role="img" />
    <div className="history-labels"><span>{dateFormat.format(history[0].at)}</span><span>{price(low)} – {price(high)}</span><span>{dateFormat.format(history.at(-1).at)}</span></div>
  </div>;
}

function Detail({ item, onClose, onSave, target, signedIn }) {
  const modal = useRef(null);
  const [amount, setAmount] = useState(target ? String(target / 100) : '');
  useEffect(() => {
    const dialog = modal.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);
  return <dialog ref={modal} onCancel={onClose} className="detail" aria-labelledby="detail-title">
    <div className="detail-top"><span className="eyebrow">{labels[item.category]}</span><button type="button" className="icon" onClick={onClose} aria-label="Kapat"><X size={21} /></button></div>
    <h2 id="detail-title">{item.name}</h2>
    {item.description && <p>{item.description}</p>}
    {item.reference && <p className="muted">Piyasa referansı {price(item.reference)} · {item.discount || 0}% fark</p>}
    {item.offer?.coupon && <p className="coupon-info">Kupon <strong>{item.offer.coupon.code}</strong> · {item.offer.coupon.terms}</p>}
    <h3>Diğer en ucuz teklifler</h3>
    {item.alternatives?.length ? <ol className="offers">{item.alternatives.map(entry => <li key={entry.store}><a href={entry.url} target="_blank" rel="noopener noreferrer">{stores[entry.store]?.[0]} <ArrowUpRight size={15} /></a><strong>{price(entry.total)}</strong></li>)}</ol> : <p className="muted">Doğrulanmış alternatif teklif bulunamadı.</p>}
    <h3>Fiyat geçmişi</h3>
    <PriceChart history={item.history || []} />
    {!item.archivedAt && <form className="alarm" onSubmit={event => { event.preventDefault(); onSave(Math.round(Number(amount) * 100)); }}>
      <label htmlFor="target">Hedef fiyat (₺)</label>
      <div><input id="target" type="number" min="1" max="10000000" step=".01" value={amount} onChange={event => setAmount(event.target.value)} required />
        <button className="pill primary" type="submit"><Bell size={16} />{signedIn ? 'Alarmı kaydet' : 'Giriş yap ve alarm kur'}</button>
        {target && <button className="pill subtle" type="button" onClick={() => { onSave(null); setAmount(''); }}>Kaldır</button>}
      </div>
    </form>}
  </dialog>;
}

function EmptyState({ view, filtered, status }) {
  const empty = {
    deals: ['Aktif fırsat bekleniyor', 'Piyasa fiyatına göre doğrulanan fırsatlar burada görünecek.', Radar],
    products: ['Ürün kataloğu hazırlanıyor', 'Doğrulanan ürünleri burada arayıp hedef fiyat alarmı kurabilirsin.', Cpu],
    coupons: ['Aktif kupon yok', 'Koşulları ve fiyatı doğrulanan kuponlu teklifler burada görünecek.', Tag],
    archive: ['Arşiv henüz boş', 'Süresi dolan ve stoktan çıkan fırsatlar burada saklanır.', Clock3],
    favorites: ['Takip listen boş', 'Bir ürünün kalbine dokunarak favorilerine ekleyebilirsin.', Heart],
  };
  let [title, copy, Icon] = empty[view];
  if (filtered) [title, copy, Icon] = ['Eşleşen ürün yok', 'Aramayı veya kategori filtresini değiştirebilirsin.', Search];
  if (status === 'loading') [title, copy, Icon] = ['Fırsatlar yükleniyor', 'Son fiyat ve stok bilgisi alınıyor.', Activity];
  if (status === 'error') [title, copy, Icon] = ['Akışa bağlanılamadı', 'Bağlantını kontrol edip sayfayı yeniden açabilirsin.', CircleHelp];
  return <div className="empty"><div className="empty-icon"><Icon size={30} strokeWidth={1.6} /></div><h3>{title}</h3><p>{copy}</p></div>;
}

export default function Dealix() {
  const [tab, setTab] = useState('deals');
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('new');
  const [entries, setEntries] = useState([]);
  const [archive, setArchive] = useState([]);
  const [status, setStatus] = useState(configured ? 'loading' : 'unconfigured');
  const [archiveStatus, setArchiveStatus] = useState(configured ? 'loading' : 'unconfigured');
  const [sourceCount, setSourceCount] = useState(0);
  const [theme, setTheme] = useState('system');
  const [user, setUser] = useState(null);
  const [settings, setSettings] = useState(defaults);
  const [favorites, setFavorites] = useState([]);
  const [alarms, setAlarms] = useState({});
  const [detailId, setDetailId] = useState(null);
  const [notice, setNotice] = useState('');
  const [pushOn, setPushOn] = useState(false);
  const ThemeIcon = themeIcons[theme];
  useEffect(() => {
    const selected = localStorage.getItem('dealix-theme');
    if (themes.includes(selected)) setTheme(selected);
    const params = new URLSearchParams(window.location.search);
    if (params.get('sekme') === 'ayarlar') setTab('settings');
    const id = params.get('urun');
    if (/^[a-z0-9-]{1,64}$/.test(id || '')) setDetailId(id);
  }, []);
  useEffect(() => {
    if (!db) return;
    const stopProducts = onSnapshot(query(collection(db, 'catalog'), limit(200)), snap => {
      setEntries(rows(snap)); setStatus('ready');
    }, () => setStatus('error'));
    const stopMeta = onSnapshot(doc(db, 'publicMeta', 'sources'), snap => setSourceCount(snap.data()?.active || 0));
    const stopAuth = onAuthStateChanged(auth, setUser);
    return () => { stopProducts(); stopMeta(); stopAuth(); };
  }, []);
  useEffect(() => {
    if (!db || tab !== 'archive') return;
    return onSnapshot(query(collection(db, 'archive'), orderBy('archivedAt', 'desc'), limit(100)), snap => {
      setArchive(rows(snap)); setArchiveStatus('ready');
    }, () => setArchiveStatus('error'));
  }, [tab]);
  useEffect(() => {
    if (!user) { setSettings(defaults); setFavorites([]); setAlarms({}); setPushOn(false); return; }
    const base = ['users', user.uid];
    const unsub = [
      onSnapshot(doc(db, ...base), snap => setSettings({ ...defaults, ...snap.data() })),
      onSnapshot(collection(db, ...base, 'favorites'), snap => setFavorites(snap.docs.map(entry => entry.id))),
      onSnapshot(collection(db, ...base, 'alarms'), snap => setAlarms(Object.fromEntries(snap.docs.map(entry => [entry.id, entry.data().target])))),
      onSnapshot(query(collection(db, ...base, 'devices'), where('device', '==', localStorage.getItem('dealix-device') || '')), snap => setPushOn(!snap.empty)),
    ];
    return () => unsub.forEach(stop => stop());
  }, [user]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5200);
    return () => clearTimeout(timer);
  }, [notice]);

  function changeTheme(value) {
    setTheme(value);
    localStorage.setItem('dealix-theme', value);
    document.documentElement.dataset.theme = value;
  }
  async function login() {
    if (!configured) { setNotice('Hesap bağlantısı henüz etkinleştirilmedi.'); return null; }
    try { return (await signIn()).user; }
    catch { setNotice('Google oturumu açılamadı. Tekrar dene.'); return null; }
  }
  async function updateUser(action) {
    const account = user || await login();
    if (!account) return;
    try {
      const userDoc = doc(db, 'users', account.uid);
      await action(userDoc, account);
    } catch { setNotice('Değişiklik kaydedilemedi. Tekrar dene.'); }
  }
  function favorite(id) {
    return updateUser(async userDoc => {
      const ref = doc(userDoc, 'favorites', id);
      if (favorites.includes(id)) await deleteDoc(ref);
      else await setDoc(ref, { saved: true });
    });
  }
  function saveAlarm(id, target) {
    return updateUser(async userDoc => {
      const ref = doc(userDoc, 'alarms', id);
      if (target === null) await deleteDoc(ref);
      else await setDoc(ref, { target });
      setNotice(target === null ? 'Fiyat alarmı kaldırıldı.' : 'Fiyat alarmı kaydedildi.');
    });
  }
  function saveSettings(patch) {
    return updateUser(userDoc => setDoc(userDoc, { repeat: settings.repeat, email: settings.email, ...patch }));
  }
  async function enablePush() {
    if (!user) { setNotice('Önce Google ile giriş yap.'); return; }
    if (!pushKey || !('Notification' in window)) { setNotice('Bu tarayıcıda bildirimler kullanılamıyor. iPhone’da Dealix’i ana ekrana ekle.'); return; }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted' || !await isSupported()) { setNotice('Tarayıcıda bildirim izni açılamadı.'); return; }
      const registration = await navigator.serviceWorker.register('/dealix/push.js', { scope: '/dealix/' });
      const serviceWorkerRegistration = await navigator.serviceWorker.ready;
      if (registration.scope !== serviceWorkerRegistration.scope) throw new Error('Unexpected notification scope');
      const token = await getToken(getMessaging(app), { vapidKey: pushKey, serviceWorkerRegistration });
      const device = localStorage.getItem('dealix-device') || crypto.randomUUID();
      localStorage.setItem('dealix-device', device);
      await setDoc(doc(db, 'users', user.uid, 'devices', device), { device, token });
      setPushOn(true);
      setNotice('Bu cihazda bildirimler açık.');
    } catch { setNotice('Bildirim bağlantısı kurulamadı. Tekrar dene.'); }
  }
  async function disablePush() {
    const device = localStorage.getItem('dealix-device');
    if (!device || !user) return;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'devices', device));
      setPushOn(false);
      setNotice('Bu cihazda bildirimler kapatıldı.');
    } catch { setNotice('Bildirim ayarı kaydedilemedi.'); }
  }
  const active = entries.filter(entry => entry.active);
  const coupons = active.filter(entry => entry.offer?.coupon);
  const tabEntries = { deals: active, products: entries, coupons, archive, favorites: entries.filter(entry => favorites.includes(entry.id)) };
  const normalized = search.trim().toLocaleLowerCase('tr-TR');
  const filtered = (tabEntries[tab] || []).filter(entry => (!category || entry.category === category) &&
    (!normalized || [entry.name, entry.model, labels[entry.category]].some(value => value?.toLocaleLowerCase('tr-TR').includes(normalized))));
  filtered.sort((a, b) => {
    if (sort === 'price') return (a.offer?.total ?? Infinity) - (b.offer?.total ?? Infinity);
    if (sort === 'discount') return (b.discount || 0) - (a.discount || 0);
    return (b.archivedAt || b.publishedAt || b.updatedAt) - (a.archivedAt || a.publishedAt || a.updatedAt);
  });
  const details = (tab === 'archive' ? archive : entries).find(entry => entry.id === detailId);
  const heading = Object.fromEntries(tabs.map(([value, label]) => [value, label]))[tab];
  const currentStatus = tab === 'archive' ? archiveStatus : status;
  return <>
    <header className="top">
      <div className="top-inner">
        <button className="brand-button" onClick={() => { setTab('deals'); setCategory(''); setSearch(''); }} aria-label="Dealix ana sayfa"><Brand /></button>
        <nav className="top-actions" aria-label="Hesap ve tema">
          <a className="hub-link" href="https://www.wupard.xyz/"><ArrowLeft size={14} /> Wupard</a>
          <button type="button" className="icon theme-button" aria-label="Temayı değiştir" title="Temayı değiştir" onClick={() => changeTheme(themes[(themes.indexOf(theme) + 1) % 3])}><ThemeIcon size={19} /></button>
          <button className="pill account" onClick={user ? () => setTab('settings') : login}>{user ? 'Hesabım' : 'Giriş yap'}</button>
        </nav>
      </div>
    </header>
    <main className="shell">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-grid" aria-hidden="true" />
        <div className="radar-art" aria-hidden="true"><div className="radar-disc"><span className="radar-center" /><span className="radar-dot dot-a" /><span className="radar-dot dot-b" /><span className="radar-dot dot-c" /></div></div>
        <div className="hero-copy"><span className="hero-label"><Radar size={14} /> DONANIM VE ELEKTRONİK</span>
          <h1 id="hero-title">Fırsatı<br /> <em>ilk sen yakala.</em></h1>
          <p>Piyasa fiyatını takip et, gerçek indirimleri gör, hedef fiyatına indiğinde haber al.</p>
        </div>
        <div className="hero-stats">
          <div><Zap size={16} /><strong>{active.length}</strong><span>Aktif fırsat</span></div>
          <div><Tag size={16} /><strong>{coupons.length}</strong><span>Kuponlu teklif</span></div>
          <div><Gauge size={16} /><strong>{sourceCount}</strong><span>Bağlı mağaza</span></div>
        </div>
      </section>
      <nav className="section-tabs" aria-label="Dealix bölümleri">{tabs.map(([key, label, Icon]) =>
        <button aria-current={tab === key ? 'page' : undefined} key={key} className={tab === key ? 'current' : ''} onClick={() => { setTab(key); setDetailId(null); }}><Icon size={18} /> {label}</button>)}</nav>
      {tab === 'settings' ? <section className="settings">
        <h2>Ayarlar</h2>
        <div className="setting-box"><h3>Görünüm</h3><label htmlFor="appearance">Tema</label><select id="appearance" value={theme} onChange={event => changeTheme(event.target.value)}><option value="system">Sistem</option><option value="light">Açık</option><option value="dark">Koyu</option></select></div>
        <div className="setting-box"><h3>Bildirimler</h3><p className="muted">Fırsat bildirimi ilk tespitte gönderilir. İstersen aktif fırsatlar için hatırlatma alabilirsin.</p>
          <label htmlFor="repeat">Hatırlatma sıklığı</label><select id="repeat" disabled={!user} value={settings.repeat} onChange={event => saveSettings({ repeat: Number(event.target.value) })}><option value="0">Yalnızca ilk bildirim</option><option value="15">15 dakikada bir</option><option value="30">30 dakikada bir</option></select>
          <div className="setting-actions"><button className="pill primary" disabled={!user || !pushKey} onClick={pushOn ? disablePush : enablePush}><Bell size={16} />{pushOn ? 'Bu cihazda kapat' : 'Bu cihazda bildirimleri aç'}</button>
          <label className="check"><input type="checkbox" disabled={!user || !emailEnabled || !user.emailVerified} checked={settings.email} onChange={event => saveSettings({ email: event.target.checked })} /> E-posta bildirimi</label></div>
          {!user && <p className="muted">Bildirim tercihlerini kaydetmek için giriş yap.</p>}
          {!emailEnabled && <p className="muted">E-posta gönderimi henüz etkin değil.</p>}
        </div>
        <div className="setting-box"><h3>Hesap</h3>{user && <p>{user.email}</p>}<button className="pill subtle" onClick={user ? async () => { if (pushOn) await disablePush(); await signOut(auth); } : login}>{user ? 'Çıkış yap' : 'Google ile giriş yap'}</button></div>
      </section> : <section className="listing" aria-labelledby="section-title">
        <div className="section-heading"><div><h2 id="section-title">{heading}</h2><p>{tab === 'deals' ? 'Piyasa fiyatının altındaki doğrulanmış teklifler' : tab === 'products' ? 'Fiyat geçmişi ve hedef fiyat alarmı' : tab === 'coupons' ? 'Doğrulanmış kuponlarla düşen fiyatlar' : tab === 'archive' ? 'Sona eren fırsatlar' : 'Kaydettiğin ürünler ve fiyat alarmların'}</p></div>
          {tab === 'deals' && <span className="feed-state"><i />{sourceCount ? 'Canlı akış' : 'Kaynak bekleniyor'}</span>}
        </div>
        <div className="tools-row">
          <label className="search"><Search size={18} /><input type="search" value={search} placeholder="Ürün veya model ara" aria-label="Ürün veya model ara" onChange={event => setSearch(event.target.value)} /></label>
          <label className="sort"><ArrowDownRight size={17} /><select aria-label="Sıralama" value={sort} onChange={event => setSort(event.target.value)}><option value="new">En yeni</option><option value="price">En düşük fiyat</option><option value="discount">En yüksek fark</option></select><ChevronDown size={15} /></label>
        </div>
        <div className="filters" aria-label="Kategoriler">
          <button aria-pressed={!category} onClick={() => setCategory('')}>Tümü</button>
          {categories.map(([key, label]) => <button key={key} aria-pressed={category === key} onClick={() => setCategory(key)}>{label}</button>)}
        </div>
        {tab === 'favorites' && Object.keys(alarms).length > 0 && <div className="setting-box alarm-list"><h3>Fiyat alarmları</h3>{Object.entries(alarms).map(([id, target]) => <div key={id}><button className="text-button" onClick={() => setDetailId(id)}>{entries.find(entry => entry.id === id)?.name || id}</button><strong>{price(target)}</strong><button className="icon" aria-label="Alarmı kaldır" onClick={() => saveAlarm(id, null)}><X size={16} /></button></div>)}</div>}
        {filtered.length ? <div className="product-grid">{filtered.map(item =>
          <ProductCard key={item.id} item={item} archived={tab === 'archive'} saved={favorites.includes(item.productId || item.id)} onFavorite={() => favorite(item.productId || item.id)} onDetails={() => setDetailId(item.id)} />)}</div>
          : <EmptyState view={tab} status={currentStatus} filtered={Boolean(category || normalized)} />}
      </section>}
    </main>
    <footer className="footer"><span>Dealix · Wupard</span><a href="https://www.wupard.xyz/">Wupard ekosistemi <ArrowUpRight size={14} /></a></footer>
    {details && <Detail key={details.id} item={details} target={alarms[details.id]} signedIn={Boolean(user)} onClose={() => setDetailId(null)} onSave={target => saveAlarm(details.id, target)} />}
    {notice && <div className="toast" role="status">{notice}<button className="icon" aria-label="Bildirimi kapat" onClick={() => setNotice('')}><X size={16} /></button></div>}
  </>;
}
