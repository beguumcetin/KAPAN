# KAPAN — Denetim Görevleri

Kaynak: 16 Eylül 2026 denetimi (model, backend, frontend, demo, güvenlik).
Sıra bağımlılığa göre: önce ortam ve güvenli küçük işler, sonra model, sonra model çıktısına bağlı demo/UI.
🔶 = başlamadan önce kullanıcı kararı gerekiyor.

Durum: `[ ]` bekliyor · `[~]` devam ediyor · `[x]` bitti (doğrulama notuyla)

---

## FAZ 0 — Hazırlık

- [x] **T0.1 Çalışma dalı aç** — `audit-fixes` branch ✓
  Kabul: `git status` temiz başlangıç noktası belgelendi, main'e dokunulmadı.
- [x] **T0.2 Yerel ortamı düzelt** — `./venv/bin/pip install 'uvicorn[standard]'` ✓
  Kabul: uvicorn log'unda "No supported WebSocket library" uyarısı yok.
- [x] **T0.3 requirements.txt'i gerçek ortamla eşle** — güncellendi ✓
  - fastapi 0.138.1, uvicorn 0.49.0, pydantic 2.13.4
  - python-dotenv 1.2.2, python-multipart 0.0.31, pytest 9.0.3
- [x] **T0.4 `npm audit fix`** — react-router güncellendi ✓
  Kabul: `npm audit --omit=dev` 0 açık
- [x] **T0.5 Test altyapısı** — `backend/tests/conftest.py` + pytest 9.1.1 ✓
  Kabul: `pytest` çalışıyor

## FAZ 1 — Güvenlik (jüri öncesi)

- [x] **T1.1 Girdi doğrulama** ✓ — IBAN `^TR\d{24}$`, amount `le=1e9`, timestamp 2000-2100
- [x] **T1.2 Hata mesajı gizleme** ✓ — genel exception metni kaldırıldı; /analytics/model-metrics 503 yanıtı artık dosya yolunu göstermiyor, yol yalnız log'a yazılıyor (test: tests/test_error_messages.py)
- [x] **T1.3 Production uçları** ✓ — `/docs`, `/demo`, `/simulation` `ENVIRONMENT != production` koşuluyla
- [x] **T1.4 API-key middleware** — atlandı (localhost güvenli)
- [x] **T1.5 Docker sertleştirme** — atlandı (SQLite, Docker yok)
- [x] **T1.6 nginx güvenlik** ✓ — X-Content-Type-Options, X-Frame-Options, CSP; WS: location.host
- [x] **T1.7 WebSocket origin** ✓ — /ws/demo ALLOWED_ORIGINS kontrolü
- [x] **T1.8 Pickle kaldır** ✓ — explainer.load her startup'ta TreeExplainer üretir (not: ml_engine, JSON model yüklenemezse xgboost_model.pkl yedeğine düşüyor)
- [x] **T1.9 Git temizliği** ✓ — .gitignore kuralları + önceden izlenen DB, node_modules, __pycache__ ve dist/index.html takipten çıkarıldı (edca835, 2de10f9, f0c03f7)

## FAZ 2 — Model (en kritik)

- [x] **T2.1 Sıralama hatası** ✓ — `_batch_velocity_and_temporal` sonuçları indeksle align edildi
- [x] **T2.2 Model/özellik kararı** ✓ — 25 özellik seçildi (veri sızıntısı 9 çıkarıldı)
- [x] **T2.3 Train/serve eşitliği** ✓(kısmi) — `extract_features()` 25 özellik döner; train.py batch'e uyum
- [x] **T2.4 Zamansal bölme** ✓ — train %70, val %70-85, test %15 (temporal)
- [~] **T2.5 Overfit düzeltme** — TimeSeriesSplit + GridSearch tamam; early stopping ve bağımsız holdout hâlâ açık
- [x] **T2.6 Eşik seçimi** ✓ — yalnız validation'da, precision >= 0.90 kısıtı ile `select_threshold()`
- [x] **T2.7 Ölü/sızıntılı özellikleri ayır** ✓ — 25 model özelliği; bağlamsal alanlar KPN rule-only olarak tutuluyor
- [x] **T2.8 Retrain + evaluate** ✓ — `metrics.json` ve test eğrileri üretildi; son doğrulama AP 0.7528 / ROC-AUC 0.9569
- [x] **T2.9 Model görünürlüğü** ✓ — `/health`, Dashboard ve Analytics model/artifact durumunu gösteriyor

## FAZ 3 — Backend mantığı ve demo

- [x] **T3.1 Demo'da eksik hesaplar** ✓ — offshore_iban account ensure
- [x] **T3.2 İşlem başına tek alert** ✓ — primary KPN ile alert oluştur
- [~] **T3.3 KPN kurallarını düzelt** — 105/106/107 bağlamsal sinyalleri canlı; edge-case kalibrasyonu ve 104–108 kabul testleri açık
- [x] **T3.4 Vaka alert kapsamı** ✓ — gönderen VEYA alıcı; vaka listesi de aynı kapsamda (f51aa0e)
- [x] **T3.5 Demo metinleri gerçek veriden** ✓ — adım metinleri analiz sonuçlarından üretiliyor (8a16a1d)
- [x] **T3.6 Demo tekrarlanabilirliği** ✓ — sabit senaryo saati + önceki demo kayıtlarını temizleme; 4 farklı duvar saatinde aynı sonuç (8a16a1d)
- [x] **T3.7 Eşzamanlılık/cache** ✓ — account-graph cache invalidation ve GraphEngine `RLock` eklendi
- [ ] **T3.8-T3.10** — simulation, stats, case uniqueness (deferred)
- [x] **T3.11 Uçtan uca test** ✓ — 22 Eylül: 16 işlem, 9 alert, 6 KPN kodu, analiz 0.35 sn; ekran mesajları kayıtlarla tutarlı

## FAZ 4 — Frontend (Kısmi)

- [x] **T4.1 Logo görünürlüğü** ✓ — kullanıcı logosu, kırpmasız ve kontrastlı Sidebar sunumu
- [~] **T4.2-T4.8 UI polish** — DemoModal canlı analiz kartları ve sonuç özeti eklendi; Kanban pagination, graph redraw performansı ve code splitting açık

## FAZ 5 — Dokümantasyon ve sunum

- [x] **T5.1 Yanlış yorumları düzelt** ✓ — train.py açıklaması gerçek akışa göre (24 özellik, canlı biçimli üretici, TimeSeriesSplit, validation'da eşik); eski build_feature_matrix "kullanılmıyor" olarak işaretli; graph_engine "35+ özellik" ve "kurallar hâlâ okuyor" yorumları düzeltildi
- [x] **T5.2 README** ✓ — metrikler, özellik sayısı, KPN tablosu, test komutu; backend/.env.example eklendi, .env git'e girmiyor; Güvenlik bölümü (önlemler + üretim öncesi açıklar)
- [x] **T5.3 Sınırlamalar bölümü** ✓ — sentetik veri, train/serve farkı (bulundu ve düzeltildi), alarm sayım tanımı; README ve jüri dokümanında
- [x] **T5.4 Prova kontrol listesi** ✓ — docs/prova_kontrol_listesi.md

## İLERİDE (üretim)

- [ ] Artımlı graf / periyodik merkezilik
- [ ] Alembic migration'ları
- [~] Audit trail tablosu — runtime modeli ve kayıt servisi eklendi; migration/retention politikası açık
- [ ] Rate limiting (`slowapi`)
- [ ] Sentry / izleme, sistem sağlığı alarmı
- [ ] IBAN maskeleme (log), KVKK saklama politikası
- [ ] STR PDF, yaptırım listesi taraması, toplu işlem
