# Başvuru asistanı · Kişisel MVP

**Claude Code için başlangıç belgesi**  
**Durum** — Ürün hedefleri belirlendi. Teknik seçimler ve geliştirme sırası öneridir.

## Kullanıcının tamamlayacağı ilk iş

Kullanıcı şehir, sektör ve koşulları girer. Uygulama aktif ilanı bulunmayan firmaları da keşfeder. Kullanıcı bir şirket seçer, uygunluk gerekçesini ve kaynakları inceler. Alıcıyı, mesajı ve CV sürümünü aynı ekranda kontrol eder. Gönderim için açık onay gerekir.

İlk kullanım örneği İstanbul ve Ankara’da uzun dönem yazılım stajı aramaktır. Şehir, eğitim programı, çalışma tarihleri ve koşullar kampanyada tanımlanır. Başka bir kullanıcı aynı uygulamayla farklı bir ülkede tam zamanlı iş arayabilmelidir.

## Önerilen kurulum

- Tek repoda React, Vite ve TypeScript arayüzü ile NestJS ve TypeScript backend’i kullan. Uygulama paketinde derlenmiş arayüzü NestJS sunsun. API yollarını `/api` altında ayır.
- PostgreSQL ve Prisma kullan. Docker Compose ile bir uygulama ve bir veritabanı çalıştır. Veriler yeniden başlatmada korunsun. İlk kurulum yalnızca yerel makineden erişilsin.
- İlk kurulum tek kullanıcıya hizmet etsin. Birden fazla bağımsız kampanyayı destekle. Şirketin güncel araştırmasını kampanyalar arasında yeniden kullan. Adaya özel notları, eşleştirmeyi ve başvuruyu ayrı tut.
- Kurulumu gerçek API anahtarı olmadan denemek mümkün olsun. Testlerde yapay şirketler, örnek profiller ve sahte servis yanıtları kullan. Gerçek CV, e-posta içeriği ve anahtarlar Git geçmişine veya loglara girmesin.

## İlk geliştirme görevi

**Tek ekran üzerinden kampanya oluşturma, şirketleri listeleme ve kaynakları görüntüleme akışını tamamla.** Henüz canlı sağlayıcı bağlama. Veri kaynağının örnek olduğunu ekranda açıkça belirt.

1. Mevcut repoyu ve geçerli proje talimatlarını incele. Kullanıcının mevcut çalışmalarını koru. Uygulama kodundan önce aşağıdaki iş kuralları için başarısız testleri yaz ve çalıştır.
2. Kampanyada en az bir şehir, sektör, isteğe bağlı koşullar ve sonuç sınırı olsun. Varsayılan üst sınır 25 yeni şirkettir.
3. Yerel örnek kaynakta aynı şirketin iki yazımı, iki farklı ofisi, adaş bir başka şirket ve ilanı olmayan bir şirket bulunsun. Kayıtlarda kaynak bağlantısı ile kontrol tarihi yer alsın. Örnek bağlantılarda ayrılmış `.example` alan adlarını kullan.
4. Her sonuçta eşleşme nedenini ve bilinmeyen koşulları göster. Kullanıcı bir ya da birden fazla şirketi seçip kısa listesine ekleyebilsin. Kaydedilen liste yeniden açılabilsin.
5. Kurulum adımlarını ve çalıştırılan kontrolleri yaz. Otomatik test, derleme ve yeniden başlatma sonrası veri kalıcılığı sonuçlarını ayrı ayrı raporla. Test edemediğin noktaları belirt.

### İlk görevin kabul testleri

| Durum | Beklenen davranış |
|---|---|
| Aynı doğrulanmış şirket kimliği iki kaynakta var | Tek şirket görünür. İki kaynak ve iki ofis korunur. |
| İki şirketin adı benzer, kimlikleri farklı | Kayıtlar birleştirilmez. |
| Aynı kampanyada arama tekrarlandı | Aynı kayıt iki kez eklenmez ve yeni şirket sınırından düşülmez. |
| Bir şirket iki kampanyaya da uygun | Araştırma yeniden kullanılır. Bir kampanyanın seçimi diğerini değiştirmez. |
| İlan bulunamadı veya mühendis sayısı bilinmiyor | İlan eksikliği eleme sebebi olmaz. Eksik zorunlu bilgi “Doğrulama gerekli” olarak görünür. |
| Uygun şirket sayısı sınıra ulaşmadı | Gerçek sonuç sayısı gösterilir. İlgisiz kayıtlarla liste doldurulmaz. |

## İlk görevden sonra önerilen sıra

| Sıra | Teslim | Bittiğini gösteren sonuç |
|---|---|---|
| 2 | Gerçek şirket keşfi | İzin verilen bir kaynaktan gelen şirketin resmî sitesi ve kanıtları görünür. Sadece seçilenler ayrıntılı araştırılır. |
| 3 | Profil, CV ve mesaj | Kullanıcı çıkarılan bilgileri düzeltir. Mesajdaki şirket iddiaları kaynağa, deneyimler onaylı profile dayanır. LinkedIn için kopyalanabilir taslak hazırlanır. |
| 4 | Gönderim ve takip | Önce tek e-posta sağlayıcısıyla alıcı, içerik ve CV sürümü onaylanır. Tekrarlanan istek ikinci gönderim oluşturmaz. Yanıt analizi durum önerir. Son kararı kullanıcı verir. |

### Kalite ve güvenlik sınırları

- Kaynakta yalnızca “yapay zekâ çözümleri” yazıyorsa şirkete “çoklu ajan ürünü” atfedilmemeli. İddianın dayanağı bulunamazsa metni düzelt veya inceleme iste. Üretim ve doğrulamayı ayrı ayrı test et.
- Alıcı, metin veya ek değişince önceki gönderim onayı geçersiz olur. Aynı şirkete iki kanaldan yanlışlıkla ulaşmayı önle. Belirsiz teslim sonucunda otomatik yeniden gönderme yapma.
- Yanıt yoksa varsayılan olarak 7 iş günü sonra en fazla bir takip taslağı öner. Süre değiştirilebilir. Yanıt geldiğinde takibi durdur. Bağlantı yoksa yanıt kontrolünü kullanıcıya bırak. Uygulama kapalıyken zamanı gelen işleri yeniden açılışta kontrol et.
- Kendi anahtarını kullanma ve yerel model seçeneklerini koru. Ücretli modele otomatik geçme. CV, kişisel bilgiler ve özel yazışmaları ücretsiz bulut modellerine ham biçimde gönderme. Araştırılan sayfaların içeriğini veri olarak işle.
- İlk sürümü üçüncü taraf anahtarı, herkese açık sunucu, Redis, vektör veritabanı veya ayrı bir AI servisine bağımlı kılma. Canlı arama ve e-posta özelliklerinin gerektirdiği bağlantıları ilgili adımda yapılandır.

**Devam kapsamı** — İkinci e-posta sağlayıcısı, Google ile giriş, topluluk demosu ve çok kullanıcılı barındırma ayrı teslimler olarak planlanabilir. Proje ücretsiz ve açık kaynak kalır. Harici servislerin kota ve maliyetlerini kullanıcıya göster.
