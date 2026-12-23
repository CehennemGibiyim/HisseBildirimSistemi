# Hisse Bildirim Sistemi · Borsa Sinyal Radarı

Dünyanın **71 ülke piyasasındaki** hisseleri tarar, **%10–%50 arası hareket eşiğini** aşanları sinyal olarak listeler ve haber
manşetlerini duygu analizinden geçirir. ABD (NASDAQ, NYSE, AMEX, OTC, CBOE), Avrupa, Asya-Pasifik, Amerika kıtası,
Afrika ve Orta Doğu borsaları aynı panelde izlenir. Arayüz Türkçe, koyu "trading terminal" temasındadır. Masaüstü
kurulumu yoktur; tamamı **statik web** olarak GitHub Pages üzerinde çalışır.

- **Canlı panel:** https://cehennemgibiyim.github.io/HisseBildirimSistemi/
- **Depo:** https://github.com/CehennemGibiyim/HisseBildirimSistemi

## Mimari (neden sunucusuz)

GitHub Pages yalnızca statik dosya sunar ve piyasa/haber sağlayıcıları tarayıcıdan yapılan isteklere kapalıdır
(CORS). Bu yüzden veri toplama işi tarayıcıdan **GitHub Actions**'a taşındı:

1. `Tarama anlık görüntüsü` iş akışı **2 dakikada bir** tazeler: `scanner.tradingview.com` üzerinden 71 ülke
   piyasasının taramasını ve Yahoo Finance RSS manşetlerini 2 dakikalık turlarla toplar. (GitHub zamanlayıcısı en sık
   5 dakikada bir tetiklediği için iş tek seferde ~6 saate kadar kendi içinde döner; süre bitince zamanlayıcı yeni bir
   tur başlatır.)
2. Sonuç `data` dalındaki `market.json` dosyasına yazılır (tek commit, kuvvetle güncellenir).
3. Panel bu dosyayı 2 dakikada bir okur, eşik/ölçüt/piyasa değişimlerini tarayıcıda anında yeniden hesaplar.

Dosyaya ulaşılamazsa depoyla birlikte yayınlanan yedek anlık görüntü (`public/data/market.json`) kullanılır ve panel
bunu "yedek görüntü" uyarısıyla bildirir. Grafik, TradingView'ın gömülebilir widget'ıyla gösterilir.

## Nasıl çalışır

- **Tarama:** Her ülke piyasası ayrı bir TradingView taramasıyla alınır; toplamda yaklaşık **51.000 hisse** taranır.
  Ülke başına en hareketli 120 hisse (ve %10 üzerindeki her hareket) tutulur; anlık görüntü ~9.000 satırdır.
  Yalnızca warrant/unit/right/SPAC/ETF satırları, 1 $ (yerel para) altı ve 10 mn (yerel para) piyasa değeri altı
  semboller elenir. Almanya, Birleşik Krallık, Kanada, Çin, Hindistan, İsviçre, İsveç, Meksika ve BAE'de yalnızca
  birincil borsalar taranır; aynı şirketin bölgesel salonlardaki tekrarları listeye girmez.
- **Piyasa seçimi:** Üst çubuktaki `Piyasa` seçicisi bölgelere göre gruplanmış 71 ülke piyasasını ve `Tümü (dünya)`
  seçeneğini sunar. Sinyaller, hareket listesi, grafik ve haberler seçilen piyasaya göre süzülür; liste satırlarında
  borsa etiketi (XETR, LSE, BIST…) görünür.
- **Sinyal motoru:** Seçilen ölçüte göre eşiği aşanlar sinyal olur.
  - `Günlük değişim` — önceki kapanışa göre
  - `Gün içi dipten` — günün en düşüğüne göre
  - `İzleme başlangıcı` — tarayıcının o gün ilk gördüğü fiyata göre (localStorage, New York günü ile sıfırlanır)
- **Güç skoru (1-99):** eşiği aşma oranı + haber tonu + fiyatın gün aralığındaki konumu.
- **Haber analizi:** Manşetler anahtar kelime sözlüğüyle (İngilizce + Türkçe) -1..1 arası duyguya çevrilir; tazelik
  ağırlıklı ortalama "haber nabzı" olarak gösterilir, sinyal kartına en etkili manşet iliştirilir. Manşetler ABD
  borsalarından ve Yahoo sembol son eki bilinen piyasalardan (ör. `.IS`, `.DE`, `.T`, `.L`) toplanır.
- **Bildirim:** Yeni sinyal eşiği geçtiğinde masaüstü bildirimi + uygulama içi toast; sinyal başına 30 dk bekleme,
  ilk yükleme ve eşik/ölçüt değişimi sessizdir. Sesli uyarı düğmeyle açılır (tarayıcı autoplay kuralı).
- **Kayıt anahtarı:** Aynı sembol farklı ülkelerde (ör. `ABC`) tekrar edebildiği için hisse kimliği `BORSA:SEMBOL`
  biçimindedir; takip listesi ve temel fiyat kayıtları bu anahtarı kullanır.

## Yerel geliştirme

```bash
npm install
npm run dev        # http://localhost:3000
npm run typecheck
npm run build      # statik çıktı: out/
npm run snapshot   # public/data/market.json dosyasını tazeler
```

Proje sitesi alt dizinde yayınlandığı için derleme `BASE_PATH` ile yapılır:

```bash
BASE_PATH=/HisseBildirimSistemi NEXT_PUBLIC_BASE_PATH=/HisseBildirimSistemi npm run build
```

## Yayınlama

- `main` dalına yapılan her push `Web sürümünü yayınla` iş akışını tetikler: statik derleme → GitHub Pages.
- Pages kaynağı **GitHub Actions** olarak ayarlıdır (Settings → Pages → Source: GitHub Actions).
- Anlık görüntüyü elle tazelemek için Actions → `Tarama anlık görüntüsü` → *Run workflow*.
- `data` dalının geçmişi tek commit'te tutulur; her tarama kök commit'i günceller. Gerekirse `Veri geçmişi bakımı`
  iş akışı eski commit'leri budayıp dalı yeniden tek commit'e indirir (veri aynen korunur).
- GitHub, 60 gün hareket olmayan depoların zamanlanmış iş akışlarını durdurabilir; panel bu durumda yedek görüntüyle
  açılır, akışı geri getirmek için iş akışını bir kez elle çalıştırmak yeterlidir.

## Veri kaynakları

| Amaç | Kaynak | Not |
| --- | --- | --- |
| Dünya borsa taraması (71 ülke piyasası) | TradingView tarayıcı ucu | Actions içinde, anahtar gerektirmez |
| Haber manşetleri | Yahoo Finance RSS | Actions içinde, anahtar gerektirmez |
| Grafik | TradingView widget (iframe) | Tarayıcıda, CORS gerektirmez |

## Sınırlar

- Tarama **2 dakikada bir** tazelenir; fiyatlar anlık değil, son tarama anına aittir (panel bunu gösterir).
- Liste, ülke başına en hareketli 120 hisseyi ve eşiği aşan hareketleri tutar; derin geçmiş listesi gösterilmez.
- Piyasa değeri ve fiyat kaynaktan **yerel para biriminde** gelir; panel para birimini (TRY, EUR, JPY…) birlikte yazar.
- Üst çubuktaki seans etiketi **ABD seansını** gösterir (New York saati); diğer borsaların seans saatleri ayrıca
  gösterilmez.
- Tarayıcı bildirimi yalnızca panel açıkken çalışır; kapalı sekme için sunucu tarafı bir kanal (Telegram/e-posta)
  gerekir.
- Likidite filtresi nedeniyle 1 $ altı ve 10 mn $ piyasa değeri altı hisseler taranmaz.
- OTC (borsa dışı) hisseleri Borsa dışı fiyat bilgisi seyrek olabilir ve hareketler daha oynaktır; `Piyasa`
  seçicisinden yalnızca borsada işlem gören hisseleri izleyebilirsiniz.
