export const categories = [
  ['gpu', 'Ekran kartı'], ['cpu', 'İşlemci'], ['motherboard', 'Anakart'],
  ['memory', 'RAM'], ['storage', 'Depolama'], ['monitor', 'Monitör'],
  ['laptop', 'Dizüstü'], ['accessory', 'Çevre birimi'], ['other', 'Diğer'],
];

export const stores = {
  gaminggen: ['Gaming.Gen.TR', 'gaming.gen.tr'],
  itopya: ['İtopya', 'itopya.com'],
  trendyol: ['Trendyol', 'trendyol.com'],
  amazon: ['Amazon Türkiye', 'amazon.com.tr'],
  hepsiburada: ['Hepsiburada', 'hepsiburada.com'],
  sinerji: ['Sinerji', 'sinerji.gen.tr'],
  incehesap: ['İncehesap', 'incehesap.com'],
  vatan: ['Vatan Bilgisayar', 'vatanbilgisayar.com'],
};

const currency = new Intl.NumberFormat('tr-TR', {
  style: 'currency', currency: 'TRY', minimumFractionDigits: 0, maximumFractionDigits: 2,
});
export const price = amount => Number.isFinite(amount) ? currency.format(amount / 100) : '—';
