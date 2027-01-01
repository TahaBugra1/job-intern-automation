# Başvuru asistanı

İş ve staj başvuruları için şirket bulup kısa liste hazırlayan, kendi bilgisayarında çalışan bir uygulama. Kampanyaya şehir, sektör ve koşulları yazarsın. Uygulama uyan şirketleri eşleşme nedenleri ve kaynaklarıyla gösterir, seçtiklerini o kampanyanın kısa listesine kaydeder.

Kendiliğinden yalnız uygulamanın içindeki örnek verilerle çalışır: şirketler uydurmadır, kaynak bağlantıları gerçek bir siteye gitmez. İstersen Overture Places açık verisinden, Ankara'da yazılım veya bilişim kategorisindeki [doğrulanmamış şirket ve yer adaylarını](#doğrulanmamış-şirket-adayları) içe aktarabilirsin. CV ve e-posta özellikleri henüz yok.

## Kurulum

Docker gerekir: Windows ve macOS'ta Docker Desktop, Linux'ta Docker Engine ve Compose eklentisi.

1. Repoyu indir ve komutları repo klasöründe çalıştır.
2. Ayar dosyasını oluştur. `.env` dosyan zaten varsa bu adımı atla: komut sormadan üzerine yazar ve parolaların kaybolur. macOS ve Linux'ta komut `cp .env.example .env` olur.

   ```powershell
   Copy-Item .env.example .env
   ```

3. Uygulamayı kur ve başlat. İlk seferinde paketler indirildiği için birkaç dakika sürer.

   ```powershell
   docker compose up -d --build --wait
   ```

4. Tarayıcıda <http://127.0.0.1:3000> adresini aç.

Uygulama ve veritabanı yalnız bu bilgisayardan erişilebilir. Sayfa yalnız `127.0.0.1` ve `localhost` adresleriyle açılır, başka bir adla gelen istekler reddedilir.

Örnek parolaları değiştirmek istersen bunu ilk açılıştan önce `.env` içinde yap ve yalnız harf ile rakam kullan.

## Çalıştırma

| İş | Komut |
|---|---|
| Durdurma | `docker compose down` |
| Yeniden başlatma | `docker compose up -d --wait` |
| Kod değişince yeniden kurma | `docker compose build`, ardından `docker compose up -d --wait` |
| Uygulamanın günlüğü | `docker compose logs app` |

Kod değişince iki komutu da çalıştır. Docker Compose'un 2.39'dan eski sürümlerinde tek başına `docker compose up --build`, uygulamayı uyarı vermeden eski kodda bırakabilir.

Kampanyalar, kısa listeler ve değerlendirmeler `basvuru-asistani_pgdata` adlı Docker volume'unda durur. Durdurup yeniden başlatmak onları silmez.

> `docker compose down -v` volume'u, yani kayıtlı bütün verileri siler.

`.env` içindeki parola sonradan değişirse veritabanı eski parolada kalır. Uygulama açılmaz ve günlüğe `P1000: Authentication failed` yazar. Kayıtların durur, volume'u silme. `.env` dosyasına eski parolayı geri yaz. Eski parolayı bilmiyorsan aşağıdaki komut yeni parolayı sorar, `.env` içindeki `POSTGRES_PASSWORD` değerini gir ve uygulamayı yeniden başlat.

```powershell
docker compose exec db psql -U basvuru -c "\password"
```

Uygulama açılırken eksik veritabanı değişikliklerini (migration) uygular, veritabanını sıfırlamaz. Bir değişiklik uygulanamazsa uygulama açılmaz ve nedenini günlüğe yazar.

`3000` veya `5433` portunu başka bir program kullanıyorsa Docker uygulamayı başlatamaz. O programı kapat ya da `compose.yaml` içinde `127.0.0.1:` ile başlayan satırdaki ilk port numarasını değiştir.

## Doğrulanmamış şirket adayları

Adaylar [Overture Places](https://docs.overturemaps.org/guides/places/) açık verisinden gelir ve şimdilik yalnız Ankara'da, yazılım veya bilişim kategorisindeki kayıtları kapsar. Uygulama çalışırken içe aktar:

```powershell
docker compose exec app node dist/import-overture.js
```

Sonra yeni bir kampanya oluştur, **Kaynak** alanında "Overture Places" seç ve ara. Her arama, kampanyanın sınırı kadar yeni aday ekler. Her beş adayın dördü yazılım geliştirme (`software_development`), biri genel bilişim (`information_technology_company`) kategorisinden gelir. Sayfa ikisini ayrı başlıklarda gösterir ve neden aynı ölçüde güvenilir olmadıklarını yazar.

Komut yaklaşık 30 MiB indirir ve toplam indirme 200 MiB'ı aşmadan kendini durdurur. Yarıda kalırsa, Overture veri biçimini değiştirdiği için kayıtların önemli bir kısmı okunamazsa ya da aday sayısı son içe aktarmaya göre beşte birden fazla azalmışsa hata verir, önceki adaylar değişmez. Overture ayda bir yeni sürüm yayımlar, komutu yeniden çalıştırınca son sürüm gelir. Kampanyalardaki sonuçlar, kısa listeler ve değerlendirmeler silinmez.

Bu kayıtlar doğrulanmış şirketler değil, doğrulanmamış şirket veya yer adaylarıdır:

- Sektör yalnız Overture'ın kategorisine dayanır ve yanlış olabilir. Listede yazılımla ilgisi olmayan yerler de çıkar. Bu yüzden kart kategoriyi gösterir ve her aday "Doğrulama gerekli" görünür.
- Site adresi yalnız bir adaydır, şirkete ait olmayabilir.
- Kayıt kimliği Overture'ın kendi kaydını gösterir, şirket sicil numarası değildir.
- Aynı siteyi kullanan kayıtlar birleştirilmez, "Olası tekrar" diye işaretlenir.
- Mühendis sayısı ve iş ilanı bu kaynakta yoktur, "bilinmiyor" görünür.

Kaynak ve lisans bilgileri (CDLA Permissive 2.0, Apache 2.0) bu kampanyaların sayfasının altındadır. Veriyi başkalarıyla paylaşacaksan o lisansların koşullarına uy.

### Adayları değerlendirme

Kısa listeye kaydettiğin adayın kartında **Adayı değerlendir** bölümü çıkar. Adayı karttaki bağlantılardan kendin incele, sonra "Uygun", "Uygun değil" ya da "Henüz belirsiz" kararını ver. "Uygun" ve "Uygun değil" için kararın dayandığı sayfanın adresi zorunludur. Hiçbir sayfa bulamadıysan "Henüz belirsiz" kararını adres yazmadan kaydedebilirsin. En fazla 500 karakterlik not her kararda isteğe bağlıdır. Kararını sonradan değiştirebilirsin.

Karar, inceleme zamanıyla birlikte "Kullanıcı değerlendirmesi" diye görünür ve yalnız senin görüşündür:

- Yazdığın adres kartta tıklanabilir bir bağlantıdır. Uygulama o sayfayı kendisi açmaz ve kararını denetlemez. "Uygun" dediğin aday da "Doğrulama gerekli" kalır, sektörü ve site adresi doğrulanmış sayılmaz.
- Değerlendirme tek bir kampanyaya aittir. Aynı aday başka bir kampanyada ayrıca değerlendirilir.
- Yalnız son karar saklanır. Adayı kısa listeden çıkarmak onu silmez, ama değiştirmek için adayı yeniden listeye kaydetmen gerekir.
- Overture kaydı sonradan değişirse değerlendirme aynı kalır. Karttaki içe aktarma tarihi inceleme zamanından yeniyse adaya yeniden bak.
- Örnek şirketler uydurma olduğu için değerlendirilmez.

## Geliştirme

Node.js 22 (en az 22.22.3), 24 (en az 24.15) ya da 26 ve üstü gerekir. Yukarıdaki `.env` dosyası burada da kullanılır.

```powershell
npm install
docker compose up -d --wait db
npm exec -w apps/api -- prisma migrate deploy
```

API ve arayüz iki ayrı terminalde çalışır. Docker'daki uygulama da `3000` portunu kullandığı için önce `docker compose stop app` ile durdurulur.

```powershell
npm run start:dev -w apps/api
npm run dev -w apps/web
```

Sayfa <http://localhost:5173> adresindedir ve değişiklikleri kendiliğinden yansıtır.

Kontroller:

```powershell
npm test -w apps/api
npm run test:e2e -w apps/api
npm run lint -w apps/api
npm run build -w apps/api
npm test -w apps/web
npm run lint -w apps/web
npm run build -w apps/web
```

E2E testleri açık veritabanı ister. Yalnız `basvuru_test` veritabanını kullanır, kampanyalarına dokunmaz. Hiçbir test Overture'a bağlanmaz, uydurma kayıtlar kullanır.

Overture adayları Docker'sız `npm run build -w apps/api` ve ardından `node apps/api/dist/import-overture.js` ile içe aktarılır.

## Lisans

Kod [MIT](LICENSE) lisanslıdır. İçe aktarılan verinin lisansları ayrıdır.
