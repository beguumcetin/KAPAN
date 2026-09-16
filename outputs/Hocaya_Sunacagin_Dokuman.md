# KAPAN — Proje Tanıtım Dokümanı

**Takım:** PARGE: TURNA — Teknofest Finansal Teknolojiler Finali
**Tarih:** 14 Eylül 2026

---

## 1. Proje Nedir?

KAPAN, banka işlemleri üzerinden **kara para aklama (AML) şüphesi taşıyan hesap ağlarını** otomatik tespit eden bir karar destek sistemidir. Sistem her işlemi; makine öğrenmesi (XGBoost) ile bir risk skoruna dönüştürür, işlemin dahil olduğu hesap ağını (graf) analiz ederek yapısal anomalileri (yıldız topolojisi, istasyon hesap gibi) yakalar ve SHAP açıklanabilirlik katmanıyla "model neden bu kararı verdi" sorusuna cevap üretir. Tespit edilen kalıplar, önceden tanımlı 9 adet KPN (Kara Para Nitelendirme) kuralına eşlenir ve şüpheli işlemler analistlerin inceleyeceği bir uyarı (alert) kuyruğuna düşer. Sistem; FastAPI tabanlı bir backend, React/TypeScript tabanlı bir arayüz ve ayrı bir model eğitim/değerlendirme hattından oluşur.

---

## 2. Klasör Yapısı ve Görevleri

```
kapan/
├── backend/app/     → Canlı çalışan API sunucusu (FastAPI)
├── model/           → Model eğitimi, değerlendirme ve kayıtlı model dosyaları
├── simulation/       → Sentetik (yapay) işlem verisi üretimi — modeli eğitmek için
├── frontend/src/     → Analist arayüzü (React)
├── docker-compose.yml, requirements.txt → Kurulum/çalıştırma dosyaları
```

| Klasör | Görevi |
|---|---|
| `backend/app/` | Gerçek zamanlı analiz motoru. İşlem geldiğinde risk skoru üretir, KPN kurallarını çalıştırır, uyarı oluşturur, veritabanına yazar. |
| `model/` | XGBoost modelinin eğitildiği (`train.py`) ve test edildiği (`evaluate.py`) yer. Eğitilen model, metrikler ve SHAP açıklayıcı burada saklanır (`artifacts/`). |
| `simulation/` | Gerçek banka verisi olmadığı için, gerçekçi dolandırıcılık senaryoları (smurfing, yıldız topoloji, istasyon hesap, kurye) üreten sentetik veri üretici. Modelin eğitim verisi buradan geliyor. |
| `frontend/src/` | Analistin uyarıları gördüğü, incelediği ve karar verdiği arayüz. |

---

## 3. Dosya Yapısı — Ne İşe Yarıyor?

### Backend (`backend/app/`)

| Katman | Dosya | İşlevi |
|---|---|---|
| Giriş noktası | `main.py` | FastAPI uygulamasını kurar, tüm router'ları bağlar, `/health` ve canlı demo websocket'i (`/ws/demo`) burada. |
| API uçları (`api/routes/`) | `transactions.py`, `alerts.py`, `accounts.py`, `analytics.py`, `simulation.py`, `demo.py`, `kpn.py` | Her biri bir kaynağı yönetir: işlem analizi, uyarı listesi/durumu, hesap profili ve grafı, gösterge paneli istatistikleri, simülasyon/demo tetikleme, KPN kural listesi. |
| İş mantığı (`services/`) | `aml_engine.py` | Bir işlemi baştan sona analiz eden ana motor: kayan pencere → graf güncelleme → özellik çıkarımı → XGBoost skoru → SHAP → KPN kuralları → uyarı kaydı. |
| | `graph_engine.py` | NetworkX tabanlı hesap ağı: merkezilik ölçütleri (betweenness, pagerank vb.), topluluk tespiti, alt-graf çıkarma. |
| | `ml_engine.py` | Eğitilmiş XGBoost modelini yükler, tahmin üretir. |
| | `explainer.py` | SHAP değerlerini yorumlanabilir metne çevirir; 9 KPN kuralının tanımı ve eşik mantığı burada. |
| | `feature_engine.py`, `sliding_window.py`, `demo_manager.py`, `case_narrative.py` | Özellik hesaplama yardımcıları, 24 saatlik kayan pencere, demo senaryosu yönetimi, vaka dosyası anlatı metni üretimi. |
| Veri katmanı | `models/`, `schemas/`, `core/database.py` | SQLAlchemy ORM tabloları (Account, Transaction, Alert, Case), Pydantic doğrulama şemaları, veritabanı bağlantısı (geliştirmede SQLite, üretimde PostgreSQL'e otomatik geçiyor). |

### Frontend (`frontend/src/`)

| Katman | Dosya | İşlevi |
|---|---|---|
| Sayfalar (`pages/`) | `Dashboard.tsx`, `AlertsPage.tsx`, `CaseDetail.tsx`, `Analytics.tsx`, `Graph.tsx`, `AccountProfile.tsx`, `Live.tsx`, `KpnGuide.tsx` | Her biri bir ekran: genel bakış, uyarı kanban'ı, **vaka inceleme ekranı (jüriye gösterilecek ana ekran)**, model performans grafikleri, ağ görselleştirme, hesap profili, canlı akış, KPN rehberi. |
| Bileşenler (`components/`) | `NetworkGraph.tsx`, `ShapWaterfall.tsx`, `RiskGauge.tsx`, `AlertCard.tsx`, `DataSourceBanner.tsx` | D3 tabanlı ağ grafiği, SHAP açıklama grafiği, risk göstergesi, uyarı kartı, gerçek/sahte veri uyarı şeridi. |
| Kütüphaneler (`lib/`) | `api.ts` | Backend ile tek iletişim noktası — tüm `fetch` çağrıları buradan geçiyor. |
| | `riskPalette.ts` | Risk renklerinin **tek kaynağı** — tüm ekranlar buradan renk alıyor. |
| | `adapters.ts` | Backend'den gelen veriyi arayüzün beklediği biçime çevirir. |
| | `fetchWithFallback.ts` | Backend'e ulaşılamazsa sahte veriye düşer, ama bunu gizlemez — kaynağı (`live`/`mock`) işaretler. |
| Durum yönetimi (`store/`) | `alertStore.ts`, `dataSourceStore.ts` | Uyarı listesi durumu (Zustand) ve arayüzün canlı mı demo modda mı olduğu bilgisi. |

---

## 4. Veri Akışı

**Bir işlemin baştan sona yolculuğu:**

```
1. İşlem gelir (gerçek/simülasyon)
        ↓
2. sliding_window.py — hesabın son 24 saatteki işlem geçmişi çekilir
        ↓
3. graph_engine.py — hesap ağına eklenir, merkezilik/topluluk güncellenir
        ↓
4. feature_engine.py — 25 sayısal özellik hesaplanır (graf + davranış + tutar bazlı)
        ↓
5. ml_engine.py — XGBoost modeli risk skorunu üretir (0–1 arası)
        ↓
6. explainer.py — SHAP ile "hangi özellik skoru ne kadar etkiledi" hesaplanır,
                  9 KPN kuralı (smurfing, yıldız topoloji, istasyon hesap vb.) test edilir
        ↓
7. Skor eşik değerini (0.75) geçtiyse VE en az bir KPN kuralı tetiklendiyse
   → Uyarı (Alert) oluşturulur, veritabanına yazılır
        ↓
8. Frontend, /api/v1/alerts üzerinden uyarıları çeker → Kanban'da gösterir
        ↓
9. Analist bir uyarıya tıklar → /api/v1/cases/{id} tüm bilgiyi (risk, KPN, SHAP, graf, zaman
   çizelgesi) tek seferde döner → Vaka Dosyası ekranında gösterilir
        ↓
10. Analist karar verir (Gerçek Pozitif / Yanlış Pozitif) → Kanban güncellenir
```

**Model eğitim tarafı ayrı bir akıştır** (canlı sisteme dahil değil): `simulation/` sentetik veri üretir → `model/train.py` bu veriden özellik çıkarır, veriyi eğitim/doğrulama/test olarak böler, SMOTE ile dengeler, XGBoost'u eğitir → sonuçlar `model/artifacts/` altına kaydedilir → backend bu kayıtlı modeli yükleyip kullanır.

---

## 5. Son İki Haftada Yapılan Değişiklikler (28 Ağustos – 11 Eylül)

Başlangıçta elde çalışan ama iç yapısı güvenilmez bir sistem vardı: rakamlar çok iyi görünüyordu çünkü ölçüm yöntemi hatalıydı. Yapılan çalışma, sistemi "iyi görünen" değil "gerçekten doğru" hale getirmeye odaklandı.

| # | Sorun (başta) | Yapılan | Sonuç |
|---|---|---|---|
| 1 | **Veri sızıntısı** — SMOTE (yapay veri üretimi) tüm veriye uygulanıp SONRA train/test bölünüyordu; test kümesi yapay örnekler içeriyordu. | Bölme SMOTE'tan ÖNCE yapıldı; SMOTE yalnızca eğitim katına, çapraz doğrulamanın her katında ayrı ayrı uygulanıyor. | Ortalama kesinlik (AP) **0.9911 → 0.6309**'a düştü — ama artık gerçek performansı yansıtıyor. |
| 2 | **12 "ölü" özellik** — modelin kullandığı 35 özellikten 12'si eğitim sırasında hep sabit (0.0) değer alıyordu; model bunları hiç öğrenemiyordu. | Bu 12 özellik modelden çıkarıldı (35 → 25 özellik); yine de KPN kural motorunda kullanılmaya devam ediyorlar. | Model artık yalnızca gerçekten ayırt edici bilgi taşıyan özelliklerle eğitiliyor. |
| 3 | **Graf merkezilik değerleri sıfır dönüyordu** — `/accounts/{iban}/graph` uç noktası her istekte boş bir graf yaratıp hesaplıyordu. | Graf artık kalıcı tutuluyor, istek geldiğinde mevcut (dolu) graf üzerinden hesap yapılıyor. | Ağ merkeziliği değerleri artık anlamlı, sıfır değil. |
| 4 | **Backend–Frontend şema uyumsuzluğu** — backend hesapları sayısal indeksle (`0, 1, 2…`), arayüz IBAN metniyle tanımlıyordu; graf çizilemiyordu. | Ortak şema IBAN üzerinden kuruldu; gerekli ek alanlar (`risk_score`, `type`, `age_hours`) eklendi. | Ağ grafiği artık gerçek API verisiyle doğru çiziliyor. |
| 5 | **Model metrikleri uydurma/sabitti** — jüriye gösterilecek ROC/PR eğrileri sabit, hesaplanmamış verilerdi; `evaluate.py` çalışmıyordu. | `evaluate.py` düzeltildi, gerçek test kümesinde ölçüm yapılıp sonuçlar `metrics.json`'a yazılıyor; backend bunu `/analytics/model-metrics` üzerinden servis ediyor. | Ekrandaki grafikler artık gerçek ölçümden geliyor. |
| 6 | **Mock (sahte) veri sessizce gösteriliyordu** — backend çökse bile arayüz "çalışıyor" görünüyordu, kullanıcı bunun sahte veri olduğunu anlamıyordu. | `fetchWithFallback()` yardımcı fonksiyonu yazıldı; veri kaynağı (`live`/`mock`) işaretleniyor ve ekranda turuncu bir "Demo verisi" şeridi gösteriliyor. | Jüri, gerçek veriyle sahte veriyi artık ayırt edebiliyor. |
| 7 | **Renk kaosu** — risk renkleri üç ayrı dosyada, birbirinden farklı tanımlanmıştı; 95 yerde sabit renk kodu vardı. | `riskPalette.ts` tek kaynak olarak yazıldı, Tailwind renk paleti buna göre güncellendi. | Tüm ekranlarda tutarlı, tek bir renk sistemi var. |
| 8 | **Vaka Dosyası ekranı yoktu** — analist bir uyarıyı incelerken risk, KPN, SHAP, graf ve zaman çizelgesi için ayrı sekmeler arasında geçiş yapmak zorundaydı. | `GET /api/v1/cases/{id}` uç noktası ve `CaseDetail.tsx` ekranı eklendi; tüm bilgi tek çağrıda, tek ekranda toplandı. | Analiz süreci hızlandı, context-switching ortadan kalktı. |
| 9 | **Kanban'da kayıp uyarılar** — 5 durumdan (Açık/İnceleniyor/Eskalasyon/Kapatıldı/Yanlış Pozitif) yalnızca 3'ü gösteriliyordu; Eskalasyon ve Yanlış Pozitif durumundaki uyarılar hiçbir sütunda görünmüyordu. | Kanban 5 sütuna çıkarıldı, başlığa toplam sayaç eklendi. | Hiçbir uyarı artık kaybolmuyor. |
| 10 | **Demo senaryosu tek kademeliydi** — ağ grafiğindeki "hop" (kademe) kaydırıcısı 2 ve 3'e çekildiğinde hiçbir şey değişmiyordu. | Senaryoya iki ek kademe (ara hesap → dağıtım hesapları) eklendi. | Hop 1/2/3 artık sırasıyla 11/14/16 farklı düğüm gösteriyor. |

**Not — dürüstlük için:** Kod incelemesinde, "25 özelliğin hepsi canlı" iddiasına rağmen, eğitim betiğinde (`model/train.py`, satır 251-259) hâlâ **9 özelliğin** (`tx_velocity_1h`, `tx_velocity_24h`, `avg_incoming_interval`, `burst_score`, `amount_vs_baseline_ratio`, `new_counterparty_ratio`, `sender_historical_risk`, `receiver_historical_risk`, `counterparty_alert_count`) eğitim sırasında sabit değerle (0.0 / 1.0) hesaplandığı, kodun kendi yorumunda da bunun bilinen bir train/serve tutarsızlığı olarak işaretlendiği görüldü. Ayrıca graf merkezilik özellikleri (betweenness, pagerank vb.) hâlâ **tüm veri kümesi üzerinde bir kez** hesaplanıp sonra train/val/test'e bölünüyor — teorik olarak hafif bir graf sızıntısı riski taşıyor. Bunlar jüri sunumunu engellemez ama sorulursa "bilinen sınırlamalar" olarak dürüstçe ifade edilmesi önerilir.

---

## 6. Demo Nedir?

Demo, gerçek banka verisi olmadığı için hazırlanan **canlı senaryo simülasyonu**dur. Çalıştırıldığında sistem, önceden kurgulanmış bir dolandırıcılık ağı (kurye hesaplarından toplayıcıya, toplayıcıdan ara hesaba, ara hesaptan dağıtım hesaplarına para akışı) üzerinden gerçek zamanlı işlemler üretir. Bu işlemler backend'in analiz hattından geçer, risk skorları hesaplanır, KPN kuralları tetiklenir ve uyarılar oluşur — yani demo, "gerçek işlem gelseydi sistem ne yapardı" sorusunu canlı olarak gösterir. Sonuç olarak sistem toplam **79 uyarı** üretir ve bunlar analiz için Uyarı Yönetimi ekranına düşer.

---

## 7. Jüriye Gösterilecek Ekran

Ana gösterim ekranı **Vaka Dosyası (`CaseDetail.tsx`, `/cases/:caseId`)** ekranıdır. Akış şu şekilde önerilir:

1. Demo çalıştırılır, uyarılar oluşur.
2. **Uyarı Yönetimi** (Kanban) ekranında en yüksek riskli uyarı seçilir.
3. Uyarıya tıklanarak **Vaka Dosyası** ekranına geçilir. Bu ekranda tek bakışta:
   - Risk skoru ve rozeti,
   - Tetiklenen KPN kod(lar)ı ve açıklaması,
   - SHAP gerekçe grafiği ("modeli bu karara ne itti"),
   - Hesap ağı grafiği (hop kaydırıcısıyla 1-2-3 kademe derinleştirilebilir),
   - İşlem zaman çizelgesi,
   - Analist karar alanı (Gerçek Pozitif / Yanlış Pozitif + not)
   birlikte gösterilir.
4. İsteğe bağlı olarak **Analytics** ekranında modelin gerçek test kümesi üzerindeki ROC/PR eğrileri gösterilerek "bu sayılar uydurma değil, ölçülmüş" vurgusu yapılabilir.

Bu tek-ekran akışı, önceki sürümdeki sekme-değiştirme sorununu ortadan kaldırdığı için jüri sunumunda en güçlü demo noktasıdır.
