# KAPAN — Prova Kontrol Listesi

Jüri sunumu öncesi uçtan uca prova. Beklenen değerler 24 Eylül 2026'da doğrulanmış
koşulardan alınmıştır; demo sabit bir senaryo saatiyle çalıştığı için her provada aynı
skorları/alarmları vermelidir. Farklı bir sayı görürseniz sunuma geçmeden nedenini bulun.

Süre ölçümü: her bölümün sonundaki kutuya provadaki sürenizi yazın.

**Sunum akışı:** Demo → Alert Yönetimi (Kanban) → Vaka dosyası → Analist kararı.
Dashboard'un 24 saatlik bölümleri (trend grafiği, sayaçlar) **yalnızca demo
2026-09-30 04:15 UTC'den (TR saatiyle 07:15) önce çalıştırılmışsa** dolu görünür —
bkz. "Demo tarihinin tazeliği".

---

## 1. Servisleri başlat (sunumdan en az 10 dk önce)

Backend (depo kökünden):

```bash
cd ~/Documents/kapan
venv/bin/python -m uvicorn app.main:app --app-dir backend --port 8000
```

Frontend (ayrı terminal):

```bash
cd ~/Documents/kapan/frontend
npm run dev
```

Kontrol:

- [ ] `curl localhost:8000/health` → `"loaded": true`, `"feature_count": 24`, `"expected_features": 24`
- [ ] Başlangıç log'unda `Resolved paths — ... db=.../kapan/kapan_dev.db` (depo kökündeki veritabanı)
- [ ] Tarayıcıda `http://localhost:5173` açılıyor, üstte **"Demo verisi gösteriliyor"** şeridi **yok**

Süre: ______

## 2. Veritabanı durumu

Demo her başlatıldığında önceki demo işlemlerini ve alarmlarını kendisi temizler, yani
tekrar tekrar çalıştırmak güvenlidir. Vakalar ve izleme listesi kayıtları ise kalır.

Tamamen temiz bir başlangıç isterseniz (isteğe bağlı):

1. Backend'i durdurun.
2. `kapan_dev.db` dosyasını silmeyin, **yeniden adlandırın** (ör. `kapan_dev.prova-oncesi.db`).
3. Backend'i başlatın; tablolar otomatik oluşturulur.

- [ ] Karar verildi: mevcut veritabanı / temiz başlangıç

## 3. Demo

Sunuma **Alert Yönetimi** sayfasından başlayın (Dashboard'dan değil). Sol menüde
**Demo Başlat** → açılan pencerede **Demo Başlat**.

Beklenen (yaklaşık 14 saniye, 9 adım):

- [ ] Adım 3: "8 hesaptan 7 dakikada 75.360 TL aktı. Model tepe riski 0.733 (YÜKSEK); KPN motoru: KPN-104."
- [ ] Adım 4: gece transferi, risk 0.200 (DÜŞÜK), KPN-101
- [ ] Adım 5: 138.000 TL çıkış, risk 0.722 (YÜKSEK), KPN-102 + KPN-103, 6 katmanlama işlemi
- [ ] Adım 6: "KAPAN Tespiti — 16 işlem, … sn analiz" (~0.3–0.5 sn arası normal; süre makinenin yüküne göre oynar, skorlar ve alarmlar değişmez), 6 KPN kodu, en yüksek risk 0.988
- [ ] Adım 7: "9 alert kaydı oluşturdu; 3 tanesi TR33...0001 hesabında (en yüksek 0.733, YÜKSEK)"
- [ ] Bitiş ekranında analiz süresi ~0.3–0.5 s

Pencere "Canlı demo servisine bağlanılamadı" derse: backend ayakta mı (`/health`) ve
frontend `npm run dev` ile mi çalışıyor, kontrol edin.

Süre: ______

## 4. Alert Yönetimi (Kanban)

- [ ] Toplam **9** alarm: KPN-103 × 3, KPN-104 × 2, KPN-110 × 2, KPN-101 × 1, KPN-102 × 1
- [ ] İki **KPN-110** alarmı **KRİTİK**

Süre: ______

## 5. Vaka dosyaları

Bir alarm kartına tıklayınca hesabın vakası açılır; vaka yoksa otomatik oluşturulur.

**Ahmet (TR33…0001)** — Ahmet'in alarm kartlarından birine tıklayın:

- [ ] Rozet **YÜKSEK**, risk 73, 3 açık alarm, kodlar KPN-102 ve KPN-104
- [ ] Graf, SHAP gerekçeleri ve zaman çizelgesi dolu
- [ ] Adım seçicisini **3** yapın → izleme listesi şeridi: **"İNCELE — vaka ağında listeli hesap var"**, satırda `TR7800****7001 · ağda, 3 adım uzaklıkta`

**ÇIKIŞ-1 (TR7800****7001)** — KPN-110 alarm kartlarından birine tıklayın:

- [ ] Kırmızı şerit: **"İzleme listesi: EŞLEŞME — bu hesap listede (KPN-110)"**, 2 alarm

Süre: ______

## 6. Analist kararı

Ahmet'in vaka dosyasında **Analist Kararı** kartı:

- [ ] Karar: **Gerçek Pozitif** seçin, kısa bir gerekçe yazın → **Kararı kaydet**
- [ ] Vaka durumu **Eskalasyon** olur, not listede görünür

(Gerçek Pozitif → Eskalasyon, Yanlış Pozitif → Kapatıldı, İnceleniyor → İnceleniyor.)

Süre: ______

## 7. Analitik ve diğer ekranlar

- [ ] **Analytics:** ROC-AUC 0.9569 (Test), CV Average Precision 0.7443 ± 0.0325, "üretim eşiği 0.55" (Canlı Çalışma Karşılaştırması kartını atlayın)
- [ ] **Eşik Seçimi (validation)** kartında 0.55'te kesikli çizgi
- [ ] **İzleme Listesi** sayfasında `TR780015000444555666777001` kaydı (gerekçe: demo senaryosu)
- [ ] **API Docs** sayfası yenilemede de açılıyor; "Risk Skoru Al" kartında eşik 0.55

Süre: ______

## Anlatıda dikkat

- Ahmet'in vakası **YÜKSEK**, KRİTİK değil. Hikâye: risk para zincirde ilerledikçe
  artıyor, sonunda izleme listesine takılıyor.
- 8 smurfing işleminin hepsi alarm üretmiyor; risk her transferde yükseliyor, son ikisi
  alarm veriyor.
- Süre: analizin kendisi **~0.3–0.5 saniye** (ekranda görünen değeri söyleyin). Ekrandaki ~14 saniye sunum için konan
  beklemelerdir.
- Metrikler sentetik veri üzerindedir; sınırlamalar jüri dokümanında
  (`outputs/Hocaya_Sunacagin_Dokuman.md`).

## Demo tarihinin tazeliği

Demo senaryosu sabit takvim tarihlerinde çalışır (`backend/app/api/routes/demo.py`,
`DEMO_SMURFING_START` = 2026-09-28 15:00 UTC, `DEMO_NIGHT_TIME` = 2026-09-29 03:12 UTC).
Bu, **göreli değil sabit**: gece transferi KPN-101 kuralının gerçek saat aralığı
(02:00–05:00) kontrolüne girsin diye literal olarak gece saatinde olmak zorunda —
"şimdiye göre 12 saat önce" gibi göreli bir zamana çevrilemez.

Sonuç: "son 24 saat"e bakan ekranlar (Dashboard'un 24 Saatlik Risk Trendi, Toplam
İşlem, Riskli İşlem, Ortalama Risk Skoru göstergesi; Analytics'in Canlı Çalışma
Karşılaştırması kartı) yalnızca demo şu pencerede çalıştırılmışsa dolu görünür:

**2026-09-29 04:15 UTC (`DEMO_WINDOW_AS_OF`) ile 2026-09-30 04:15 UTC arası**
(Türkiye saatiyle 29 Eylül 07:15 – 30 Eylül 07:15).

Bu pencerenin dışında demoyu çalıştırırsanız — ya da hiç çalıştırmazsanız — yukarıdaki
kartlar boş/sıfır kalır; diğer her şey (Kanban, vaka dosyaları, izleme listesi,
Alert Yönetimi, Analytics'in offline metrikleri) etkilenmez.

**Sunum tarihi 30 Eylül'ü geçerse:** `demo.py`'deki dört `DEMO_*` sabitini ve
`backend/tests/test_demo_determinism.py`'deki karşılık gelen değerleri sunum
tarihine yakın yeni bir takvim tarihine taşıyın (aynı göreli yapıyı koruyarak:
öğleden sonra smurfing → ertesi gün 03:12 gece transferi → +12 dk çıkış), testleri
ve demoyu uçtan uca (POST /api/v1/simulation/demo + WebSocket adımları + alert kayıtları) tekrar doğrulayıp bu bölümü güncelleyin.

Dashboard'da pencereden bağımsız, her zaman normal görünenler: Aktif Alert, KPN Kod
Dağılımı, Canlı İşlem Akışı, Model AUC.

## Sunum sırasında yapmayın

- Backend'i yeniden başlatmayın; demo penceresi açıkken bağlantı kopar.
- `python -m model.evaluate` çalıştırmayın; `metrics.json`'ı yeniden yazar.

## Sorun giderme

| Belirti | Kontrol |
|---|---|
| Üstte "Demo verisi gösteriliyor" şeridi ya da kartlarda "yüklenemedi" | Backend kapalı ya da bir uç hata veriyor: `curl localhost:8000/health`, backend terminalindeki log. Ekranlar uydurma sayı göstermez; API'ye ulaşılamazsa "—" ya da hata mesajı çıkar |
| Demo penceresi bağlanamıyor | Backend ayakta mı; frontend `npm run dev` ile mi çalışıyor (WebSocket `/ws` yönlendirmesi) |
| Sayfa açılmıyor | `lsof -iTCP:5173 -sTCP:LISTEN` boşsa frontend'i yeniden başlatın |
| Sayılar bu listeden farklı | `git status` temiz mi, `git log -1` beklenen commit mi; `/health` 24/24 mü |

Toplam prova süresi: ______
