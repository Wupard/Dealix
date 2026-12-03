# Dealix
Dealix, Wupard için donanım ve elektronik fırsatlarını takip eden bir web uygulamasıdır. Uygulama satıcı fiyatları ile kendi fiyat geçmişini karşılaştırır. Ürün akışında yalnızca doğrulanmış teklifler görüntülenir.

## Yerelde çalıştırma

```sh
npm ci
npm test
npm run build
npm run dev
```

Uygulamayı `http://localhost:3000/dealix/` adresinde aç. Firebase ayarları olmadan katalog boş ve hesap özellikleri kapalı başlar.

## Veri kaynakları

| Mağaza | Doğrulanan erişim |
| --- | --- |
| Gaming.Gen.TR | Ürün sitemap'i ve [GenXP iş ortaklığı](https://www.gaming.gen.tr/gaming-gen-tr-genxp-affiliate/) yayımlanıyor. Örnek bir ürün sayfasında fiyat, stok, kargo ve üretici modeli okundu. Sürekli bir fiyat ve stok beslemesi doğrulanmadı. |
| İtopya | [robots.txt](https://www.itopya.com/robots.txt) sitemap'e işaret ediyor. Bu ortamda sitemap 404 döndü, fiyat ve stok beslemesi doğrulanmadı. |
| Trendyol | [Marketplace API](https://developers.trendyol.com/docs/getting-started) satıcı entegrasyonuna yönelik. Pazar genelinde fiyat izleme erişimi doğrulanmadı. |
| Amazon Türkiye | [Creators API](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/locale-reference) Türkiye'yi listeliyor. [Onaylı Associates hesabı](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/onboarding/register-for-creators-api) ve lisansın kullanım koşullarını doğrulamak gerekiyor. |
| Hepsiburada | [Listeleme API'si](https://developers.hepsiburada.com/tr/companies/hepsiburada?category=baslangic&op=Listing+Bilgilerini+Sorgulama&product=listeleme&version=v1&view=endpoint) satıcı fiyatı ve stoğu sağlıyor ve Basic Auth kullanıyor. Pazar genelinde fiyat izleme erişimi doğrulanmadı. |
| Sinerji | [Ürün sitemap'i](https://www.sinerji.gen.tr/sitemap.xml) yayımlanıyor. Fiyat ve stok beslemesi doğrulanmadı. |
| İncehesap | [Ürün sitemap'i](https://www.incehesap.com/sitemap/) ve [satış ortaklığı programı](https://www.incehesap.com/blog/index.php/incehesap-paylastikca-kazan-ile-kazanmaya-basla/) mevcut. Programın otomatik veri erişimi doğrulanmadı. |
| Vatan Bilgisayar | [Ürün sitemap'i](https://www.vatanbilgisayar.com/sitemap.axd) yayımlanıyor. Örnek bir ürün sayfasında fiyat, stok, kargo ve üretici modeli okundu. Resmî bir toplu besleme doğrulanmadı. |

Sitemap kontrolleri 3 Aralık 2026'da yapıldı. Sitemap'ler ürün adreslerini keşfetmeye yarar. Her besleme, yayın ve fiyat geçmişi için gerekli erişim koşulları doğrulandıktan sonra eklenir.

## Üretim bağlantıları

1. Dealix'e ayrılmış Firebase projesinde Cloud Firestore Standard, Google Authentication ve Web Push sertifikasını yapılandır. Auth için `www.wupard.xyz` alan adını yetkilendir. `firebase deploy --project <dealix-proje-kimliği> --only firestore:rules` ile bu depodaki kuralları uygula. Canlı veri katmanı bu adım bitmeden etkinleşmez.
2. `.env.example` dosyasındaki `NEXT_PUBLIC_` değerlerini Vercel'de ayarla ve yeniden derle. Yetkili işçi için Google uygulama varsayılan kimliğini veya `FIREBASE_SERVICE_ACCOUNT_JSON` değerini gizli olarak yapılandır. İşçinin Firestore, Firebase Messaging ve e-posta için Firebase Auth kullanıcı okuma yetkisi gerekir.
3. `DEALIX_FEEDS` değerini mağaza kimliğine göre `{ "store": { "url": "...", "token": "..." } }` şeklinde yapılandır. Token isteğe bağlıdır. Kaynak sözleşmesi `{ observedAt, offers }` biçiminde HTTPS JSON döndürür. Tarihler milisaniye cinsindendir. KDV dahil `price` ve `shipping` tam sayı kuruş, `currency` TRY ve `condition` new olmalıdır. Her teklif `name`, `brand`, eşleştirilen varyanta ait `model`, `category`, `inStock`, `url` ve isteğe bağlı `description`, `image`, `coupon` taşır. Kuponun herkese açık olması, koşulları, doğrulanmış fiyatı ve bitiş zamanı gerekir. Desteklenen mağaza ve kategori kimlikleri `lib/shared.mjs` dosyasındadır. Mağaza başına en fazla 200 teklif kabul edilir.
   Gaming.Gen.TR ve Vatan için doğrulanmış ürün adresleriyle sınırlı bir izleme listesi kullanılabilir. Mağaza ayarına `pages: [{ url, category }]` ekle. Gaming.Gen.TR sayfası ürün durumunu yayınlamıyorsa yalnızca ürünün yeni olduğunu doğruladıktan sonra o adres için `verifiedNew: true` ekle. Mağaza başına en fazla 12 doğrulanmış ürün sayfası kabul edilir.
4. Zamanlayıcıdan `POST /dealix/api/sync/` çağrısını `Authorization: Bearer <DEALIX_SYNC_SECRET>` ile yap veya yetkili işçide `node scripts/sync.mjs` çalıştır. Mağazanın izin verdiği yenileme hızını kullan. Başlangıç eşiği %12'dir. Kargo dahil en iyi teklif diğer mağazaların medyanıyla ve yeterli geçmiş oluştuğunda son 30 günlük günlük dip fiyatların medyanıyla karşılaştırılır. Hedef fiyat alarmı piyasa farkı eşiğinden bağımsızdır.
5. İsteğe bağlı e-posta için doğrulanmış gönderen alanı, Resend anahtarı ve gönderen adresi ayarla. Ardından `NEXT_PUBLIC_DEALIX_EMAIL=true` ile yeniden derle.

Arayüzde etkin katalog bir görünümde en çok 200 ürün, arşiv son 100 fırsatı gösterir. Firebase, mağaza beslemeleri ve zamanlayıcı bağlanana kadar Dealix fiyat izlemez veya bildirim göndermez. Resmî bir bağlantı doğrulanmadığında test verileri yayın zincirine eklenmez.
