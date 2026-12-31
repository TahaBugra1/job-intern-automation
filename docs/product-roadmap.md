# Başvuru asistanı · Ürün fikirleri

**Durum** — Bu belge onaylanmış geliştirme planı değildir. Değerlendirilmesi gereken fikirleri listeler. Ürün hedefleri ve teslim sırası için `docs/MVP.md` geçerlidir.

## Temel ürün kuralı

Aktif ilanı olmayan uygun şirketler de keşfedilecek. İlan verisi şirket keşfinin tek şartı olmayacak; ilan bulunmaması bir şirketi elemeyecek.

## Öncelikli sonraki teslim

Öncelik, izin verilen bir kaynaktan gerçek şirket keşfi ve kaynak kanıtlarıdır (`docs/MVP.md`, sıra 2). İlk adım, Ankara ve yazılım için Overture Places adaylarıdır; diğer şehirler, sektörler ve aşağıdaki fikirler henüz uygulanmadı. Kapsamları sonraki teslimlerde kararlaştırılacak.

## speedyapply/2027-AI-College-Jobs reposundan öğrenilenler

Kaynak: https://github.com/speedyapply/2027-AI-College-Jobs

Değerlendirilecek fikirler:

- İlan varsa yayın tarihi ve son kontrol tarihiyle güncelliğini gösterme.
- Her bilginin kaynağına doğrudan bağlantı verme.
- Staj, yeni mezun ve diğer başvuru türleri için filtreler.
- Şehir, ülke ve remote çalışma biçimi filtreleri.
- Kaynakların güncelliğini belirli aralıklarla yeniden kontrol etme.

Değerlendirirken dikkat edilecekler:

- v0.1.0 örnek veriyle şehre göre eşleştirir ve her şirket kaydının kaynak bağlantısını ve kontrol tarihini gösterir. İlan tarihi, başvuru türü, ülke, remote ve aralıklı kontrol yoktur.
- Filtre değerleri kampanya verisidir, iş mantığına sabitlenmez. Kampanya en az bir şehir istediği için remote seçeneği ayrıca karara bağlanmalıdır.
- Bu repodan kod veya veri kopyalanmaz. Yeniden kullanım düşünülürse önce lisans ve veri kaynağı izinleri doğrulanır.
