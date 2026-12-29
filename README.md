# Başvuru asistanı

İş ve staj başvuruları için şirket bulup kısa liste hazırlayan, kendi bilgisayarında çalışan bir uygulama. Kampanyaya şehir, sektör ve koşulları yazarsın. Uygulama uyan şirketleri eşleşme nedenleri ve kaynaklarıyla gösterir, seçtiklerini o kampanyanın kısa listesine kaydeder.

Şimdilik yalnız uygulamanın içindeki örnek şirketlerle çalışır. Canlı arama ve e-posta gönderimi henüz yok.

## Kurulum

Docker gerekir: Windows ve macOS'ta Docker Desktop, Linux'ta Docker Engine ve Compose eklentisi.

1. Repoyu indir ve komutları repo klasöründe çalıştır.
2. Ayar dosyasını oluştur. macOS ve Linux'ta komut `cp .env.example .env` olur.

   ```powershell
   Copy-Item .env.example .env
   ```

3. Uygulamayı kur ve başlat. İlk seferinde paketler indirildiği için birkaç dakika sürer.

   ```powershell
   docker compose up -d --build --wait
   ```

4. Tarayıcıda <http://127.0.0.1:3000> adresini aç.

Uygulama ve veritabanı yalnız bu bilgisayardan erişilebilir. Sayfa yalnız `127.0.0.1` ve `localhost` adresleriyle açılır, başka bir adla gelen istekler reddedilir. Örnek parolaları değiştirmek istersen bunu ilk açılıştan önce yap ve yalnız harf ile rakam kullan.

## Çalıştırma

| İş | Komut |
|---|---|
| Durdurma | `docker compose down` |
| Yeniden başlatma | `docker compose up -d --wait` |
| Kod değişince yeniden kurma | `docker compose build`, ardından `docker compose up -d --wait` |
| Uygulamanın günlüğü | `docker compose logs app` |

Kod değişince iki komutu da çalıştır. Docker Compose'un 2.39'dan eski sürümlerinde tek başına `docker compose up --build`, uygulamayı uyarı vermeden eski kodda bırakabilir.

Kampanyalar ve kısa listeler `basvuru-asistani_pgdata` adlı Docker volume'unda durur. Durdurup yeniden başlatmak onları silmez.

> `docker compose down -v` volume'u, yani kayıtlı bütün verileri siler.

Uygulama açılırken eksik veritabanı değişikliklerini (migration) uygular, veritabanını sıfırlamaz. Bir değişiklik uygulanamazsa uygulama açılmaz ve nedenini günlüğe yazar.

`3000` veya `5433` portunu başka bir program kullanıyorsa Docker uygulamayı başlatamaz. O programı kapat ya da `compose.yaml` içinde `127.0.0.1:` ile başlayan satırdaki ilk port numarasını değiştir.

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

E2E testleri açık veritabanı ister. Yalnız `basvuru_test` veritabanını kullanır, kampanyalarına dokunmaz.

## Lisans

[MIT](LICENSE)
