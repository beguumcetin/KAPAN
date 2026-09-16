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

- [ ] **T1.1 Girdi doğrulama** — `schemas/transaction.py`, `schemas/alert.py`, `routes/cases.py`:
  IBAN `^TR\d{24}$`; `amount` üst sınır (ör. 1e9); timestamp 2000–2100; `CaseUpdate.status` Enum; `CaseCreate.summary`, `assigned_to` için `max_length`.
  Kabul: test — `9999` timestamp → 422 (500 değil), `HACKED` status → 422, HTML'li IBAN → 422.
- [ ] **T1.2 Hata mesajı sızıntısı** — `analytics.py:256` exception metnini döndürmesin.
- [ ] **T1.3 Production'da tehlikeli uçları kapat** — `ENVIRONMENT=production` iken `/simulation/*`, `/simulation/demo`, `/docs` devre dışı; `n_transactions` üst sınırı 2000.
- [ ] 🔶 **T1.4 API-key middleware** — `X-API-Key` başlığı, anahtar env'den; `/health` muaf; frontend `VITE_API_KEY` ile gönderir.
  Karar: jüri demosu localhost'ta mı, yoksa açık bir adreste mi?
- [ ] 🔶 **T1.5 Docker sertleştirme** — Postgres/Redis `ports:` kaldır, şifreler `env_file`, Redis `requirepass`, Dockerfile'larda `USER`, `--workers 1` (bellek içi singleton'lar yüzünden).
  Karar: demo Docker ile mi sunulacak?
- [ ] **T1.6 nginx güvenlik header'ları + WS adresi** — CSP/X-Frame-Options/nosniff; `DemoModal.tsx:174` → `location.host` + `/ws/demo`.
- [ ] **T1.7 WebSocket origin kontrolü** — `main.py` `/ws/demo`, `ALLOWED_ORIGINS` dışını reddet.
- [ ] **T1.8 Pickle kaldır** — `explainer.load` TreeExplainer'ı JSON modelden üretsin; `.pkl` artefaktları kullanılmasın.
  Kabul: startup log'unda SHAP yüklendi, SHAP değerleri eskisiyle aynı (test).
- [ ] **T1.9 Git temizliği** — `node_modules`, `__pycache__`, `*.db`, `*.pkl`, `.DS_Store`, `frontend/dist` → `git rm --cached` + `.gitignore`.
  Not: geçmişten silmez (repo private; public yapılacaksa ayrıca `git filter-repo`).

## FAZ 2 — Model (en kritik)

- [ ] **T2.1 Sıralama hatası** — `train.py` `_batch_velocity_and_temporal` sonuçlarını `feat_df` indeksine hizala.
  Kabul: test — karışık sıralı CSV ile sıralı CSV aynı X'i üretir.
- [ ] 🔶 **T2.2 Model/özellik kararı**
  (a) 25 özellik: AP 0.62 / R@0.75 %55 — savunulabilir, hızlı.
  (b) 34 özellik: 9 özelliği geçmişe dayalı ve serve ile aynı tanımla yeniden yaz, sonra ölç (T2.3).
- [ ] **T2.3 Train/serve eşitliği** — CSV'yi zaman sırasıyla `GraphEngine` + kayan pencereden geçirerek eğitim matrisini üreten fonksiyon (as-of özellikler); `train.py` ve `aml_engine` aynı fonksiyonu kullanır.
  Kabul: test — aynı işlem için eğitim satırı == canlı `extract_features` çıktısı (tolerans 1e-6).
- [ ] **T2.4 Zamansal bölme** — son %15 zaman test; validation ondan önceki %15.
- [ ] **T2.5 Overfit düzeltme** — early stopping (validation, 30 tur), `reg_lambda`/`gamma`/`min_child_weight` grid'e; SMOTE veya `scale_pos_weight`'ten yalnızca biri.
  Kabul: train–test AP farkı < 0.05.
- [ ] **T2.6 Eşik seçimi** — 0.75 yerine validation setinde iş kuralıyla seç (ör. 10k işlemde ≤ X alert), `config.py` + `metrics.json`'a gerekçesiyle yaz.
- [ ] **T2.7 Ölü özellikleri çıkar** — `round_amount_flag`, `sender/receiver_historical_risk`, `counterparty_alert_count` modelden; `GRAPH_FEATURE_NAMES` yorumu gerçeğe uysun.
- [ ] **T2.8 Yeniden eğit + değerlendir + dondur** — `train` → `evaluate`; `feature_baselines.json` yalnız train'den; eski `train_full.log` sil.
  Kabul: `metrics.json`, README, `outputs/Hocaya_Sunacagin_Dokuman.md` aynı rakamlar.
- [ ] **T2.9 Model yükleme görünürlüğü** — `/health` model tipi + özellik sayısı döndürsün; `feature_names.json` ile model uyuşmazsa startup hata versin (sessiz heuristic yok).

## FAZ 3 — Backend mantığı ve demo

- [ ] **T3.1 Demo'da eksik hesaplar** — `demo.py` gece göndericisi, `simulation.py` fraud alıcıları için `_ensure_account`.
  Kabul: Postgres (veya `PRAGMA foreign_keys=ON` SQLite) ile demo hatasız biter.
- [ ] **T3.2 İşlem başına tek alert** — `aml_engine` alert'e `kpn_codes` listesi; Kanban/CaseDetail buna uyarlanır (T4.x ile birlikte).
- [ ] **T3.3 KPN kurallarını düzelt** — KPN-106 baseline yokken tetiklenmesin; KPN-107 yalnızca işlemden önceki alert'leri saysın; kural birim testleri (her kural için tetikler/tetiklemez).
- [ ] **T3.4 Vaka alert kapsamı** — `/cases/{id}` hesabın gelen işlemlerindeki alert'leri de içersin.
  Kabul: demo sonrası Ahmet vakasında alert + SHAP dolu.
- [ ] **T3.5 Demo metinleri gerçek veriden** — `STEPS` içindeki sabit risk/KPN/"Case kapatıldı"/"47 saniye" kaldır; çalışma anındaki değerlerle doldur.
- [ ] **T3.6 Demo tekrarlanabilirliği** — demo öncesi sıfırlama (demo IBAN'larına ait kayıtları sil), çalışma kilidi, zaman damgaları sabit referansa göre.
  Kabul: iki ardışık çalıştırma aynı alert sayısını verir.
- [ ] **T3.7 Eşzamanlılık** — `graph_engine` istek başına kopya veya `asyncio.Lock`.
- [ ] **T3.8 `simulation.py` mixed senaryo dalı hatası.**
- [ ] **T3.9 `/alerts/stats` SQL GROUP BY'a.**
- [ ] **T3.10 Vaka tekilliği** — hesap başına tek açık vaka; "varsa getir yoksa aç" endpoint'i.
- [ ] **T3.11 Uçtan uca test** — demo çalıştır → alert sayısı → vaka detayı dolu → karar kaydı.

## FAZ 4 — Frontend

- [ ] **T4.1 `logo.svg` 11 MB → küçült**, `src/logo.svg` kopyasını sil.
- [ ] **T4.2 NetworkGraph tıklamada yeniden çizim** — `selectedId` ana efektten çıkar, stroke'u ayrı efektte güncelle.
- [ ] **T4.3 Hop değişiminde iskelet flaşı** — `placeholderData: keepPreviousData`.
- [ ] **T4.4 Kanban** — tüm alert'ler (sayfalama), T3.2 ile uyum; vaka kararı alert durumlarına yansısın; AlertsPage yorumu düzelt.
- [ ] **T4.5 `resolveCaseId`** → T3.10 endpoint'i.
- [ ] **T4.6 SHAP kaynağı tek** — `ShapWaterfall` en riskli alert'ten.
- [ ] **T4.7 Code splitting** — sayfalar `lazy()`; JS < 500 KB.
- [ ] **T4.8 Kalan sabit renkler** — `DemoModal`, `button.tsx`, `ApiDocs` → token.

## FAZ 5 — Dokümantasyon ve sunum

- [ ] **T5.1 Yanlış yorumları düzelt** — `graph_engine` "çıkarılanlar", `train.py` docstring.
- [ ] **T5.2 README** — kesin metrikler, özellik sayısı, güvenlik notu, test komutu.
- [ ] **T5.3 Sınırlamalar bölümü** — sentetik veri, (düzeltilmediyse) train/serve farkı, alert sayımı tanımı.
- [ ] **T5.4 Prova kontrol listesi** — temiz DB → demo → Kanban → sabit vaka → karar; süre ölçümü.

## İLERİDE (üretim)

- [ ] Artımlı graf / periyodik merkezilik
- [ ] Alembic migration'ları
- [ ] Audit trail tablosu (analist kararları, durum geçmişi)
- [ ] Rate limiting (`slowapi`)
- [ ] Sentry / izleme, sistem sağlığı alarmı
- [ ] IBAN maskeleme (log), KVKK saklama politikası
- [ ] STR PDF, yaptırım listesi taraması, toplu işlem
