# KAPAN — Kiralık Hesap Analiz Platformu ve Ağ Nesnesi

Teknofest Finansal Teknolojiler Yarışması — AML Karar Destek Sistemi

🥈 **TEKNOFEST 2026 Finansal Teknolojiler Yarışması — Türkiye 2.'si**

**Takım PARGE:TURNA:** Begüm Çetin (takım kaptanı), Ömer Faruk Demirel, Şermin Kara, Eren Gönel · **Danışman:** Öğr. Gör. Dr. Orkun Teke · Manisa Celal Bayar Üniversitesi

> **In English:** KAPAN is a real-time anti-money-laundering (AML) decision support platform that detects money-mule account networks. Each transaction gets 24 features computed over a 24-hour sliding window, an XGBoost risk score, transaction-graph metrics (NetworkX) and SHAP explanations, and alerts are mapped to laundering typologies such as smurfing, money mules and star topologies. The stack is FastAPI, PostgreSQL, Redis and a React + TypeScript dashboard, all runnable with Docker Compose. On synthetic scenarios the model reaches a test ROC-AUC of 0.96 with 0.90 precision. The project won 2nd place in Türkiye at the TEKNOFEST 2026 Financial Technologies Competition.

## Proje Özeti

KAPAN, işlem bazlı anlık analiz akışında **24 özellik çıkarımı**, **XGBoost** tabanlı risk skorlaması, **NetworkX** graf analizi ve **SHAP** açıklanabilirlik katmanı kullanarak sentetik test etiketleriyle işaretlenmiş şüpheli işlemleri değerlendiren ve **KPN (Kara Para Nitelendirme) tipolojilerine** göre sınıflandıran bir AML karar destek sistemidir.

## Model Metrikleri

Özellikler, canlı API ile **aynı** tanımla üretilir: işlemin anında biten 24 saatlik
pencere, o pencereden kurulan graf. Aşağıdaki rakamlar bu yolla ölçülmüştür.

| Metrik | Validation | Test |
|--------|------------|------|
| **Avg Precision** | 0.7948 | **0.7528** |
| **ROC-AUC** | 0.9625 | 0.9569 |
| **Precision (eşik 0.55)** | 0.906 | 0.897 |
| **Recall (eşik 0.55)** | 0.632 | 0.608 |
| **N örnekler** | 14,865 | 14,866 |
| **Pozitif oranı** | 2.27% | 2.02% |

Bu metrikler sentetik veri üreticisinin `is_suspicious` etiketine göre hesaplanmıştır; gerçek banka vakası veya üretim başarısı garantisi değildir.

Eğitim kümesi: 69,370 örnek, pozitif oranı 2.11%.
CV avg precision (TimeSeriesSplit(n_splits=5)): 0.7443 ± 0.0325

**Karar eşiği:** 0.55 — yalnız validation katında seçildi (precision >= 0.9 kısıtı altında en yüksek recall); backend bunu `model/artifacts/metrics.json`'dan okur (`MODEL_THRESHOLD` ortam değişkeniyle ezilebilir).
**Özellik sayısı:** 24
**Eğitim**: XGBoost GridSearchCV (TimeSeriesSplit(n_splits=5)), max_depth 4, 300 ağaç, yeniden örnekleme yok (`scale_pos_weight=1`)
**Temporal split**: %70 train, %15 val, %15 test

## Mimari

```
Kullanıcı → FastAPI Backend → SQLite (local dev)
                           → Redis    (24h kayan pencere, fallback: in-process)
                           → XGBoost  (risk skoru)
                           → SHAP     (açıklama)
                           → NetworkX (graf topoloji)
Frontend (React/TS) ← REST API ← Backend
```

## Kurulum

### Gereksinimler

- Docker & Docker Compose
- Python 3.12+ (yerel geliştirme için)
- Node.js 20+ (frontend geliştirme için)

### 1. Depoyu Klonla

```bash
git clone <repo-url>
cd kapan
```

### 2. Docker ile Tüm Servisleri Başlat

```bash
# Veritabanı şifresi (depo kökünde, .env git'e girmez)
echo "POSTGRES_PASSWORD=$(openssl rand -hex 16)" > .env

docker compose up --build
```

Bu komut şu servisleri ayağa kaldırır:

| Servis    | Port  | Açıklama                     |
|-----------|-------|------------------------------|
| postgres  | 5432  | Ana veritabanı               |
| redis     | 6379  | 24h kayan pencere önbelleği  |
| backend   | 8000  | FastAPI AML motoru           |
| frontend  | 3000  | React analiz paneli          |

### 3. API Dökümantasyonu

- **Swagger UI**: http://localhost:8000/docs
- **ReDoc**: http://localhost:8000/redoc
- **Sağlık kontrolü**: http://localhost:8000/health

## Yerel Geliştirme

### Backend

```bash
cd kapan
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt

# İsteğe bağlı: varsayılanlar yerel geliştirme için yeterli. Ayarları
# değiştirmek için örneği kopyalayın (.env git'e girmez).
cp backend/.env.example backend/.env

cd backend
uvicorn app.main:app --reload --port 8000
```

### Sentetik Veri Üretimi

```bash
cd kapan
python -m simulation.amls_generator
# Çıktı: simulation/data/transactions.csv
```

### Model Eğitimi

```bash
python -m model.train --data simulation/data/transactions.csv
# Model: model/artifacts/xgboost_model.json
```

### Model Değerlendirme

```bash
python -m model.evaluate --data simulation/data/transactions.csv
# Grafikler: model/artifacts/plots/
```

### Test & Doğrulama

```bash
# Backend testleri
cd backend
pytest tests/ -v

# Jüri demosu: arayüzde kenar çubuğundaki demo butonu
# (veya doğrudan: curl -X POST http://localhost:8000/api/v1/simulation/demo)
# Adımlar /ws/demo WebSocket'i üzerinden yayınlanır; ENVIRONMENT=production'da kapalıdır.
```

## API Endpoint Listesi

### İşlemler

| Metod  | Endpoint                          | Açıklama                              |
|--------|-----------------------------------|---------------------------------------|
| POST   | `/api/v1/transactions/`           | İşlem gönder & anlık risk skoru      |
| GET    | `/api/v1/transactions/`           | İşlemleri listele (filtreli)          |
| GET    | `/api/v1/transactions/{id}`       | İşlem detayı                          |

### Uyarılar

| Metod  | Endpoint                          | Açıklama                              |
|--------|-----------------------------------|---------------------------------------|
| GET    | `/api/v1/alerts/`                 | Uyarıları listele (filtreli)          |
| GET    | `/api/v1/alerts/stats`            | Dashboard istatistikleri              |
| GET    | `/api/v1/alerts/{id}`             | Uyarı detayı + SHAP değerleri         |
| PATCH  | `/api/v1/alerts/{id}`             | Durum güncelle / analist notu ekle    |

### Hesaplar

| Metod  | Endpoint                                    | Açıklama                          |
|--------|---------------------------------------------|-----------------------------------|
| GET    | `/api/v1/accounts/`                         | Hesapları listele                 |
| GET    | `/api/v1/accounts/{iban}`                   | Hesap profili                     |
| GET    | `/api/v1/accounts/{iban}/network`           | Cytoscape.js ağ grafiği           |
| POST   | `/api/v1/accounts/{iban}/cases`             | Vaka aç                           |
| POST   | `/api/v1/accounts/{iban}/cases/{id}/notes`  | Vaka notu ekle                    |

### Analitik

| Metod  | Endpoint                          | Açıklama                              |
|--------|-----------------------------------|---------------------------------------|
| GET    | `/api/v1/analytics/dashboard`     | Özet dashboard metrikleri             |
| GET    | `/api/v1/analytics/timeseries`    | Zaman serisi (hacim & risk)           |
| GET    | `/api/v1/analytics/risk-heatmap`  | Saat × gün risk ısı haritası          |

## KPN Tipoloji Kodları

| Kod | Tipoloji | Önem |
|-----|----------|------|
| KPN-101 | Gece Yarısı Anomalisi | MEDIUM |
| KPN-102 | Yıldız Topolojisi / Fan-In | HIGH |
| KPN-103 | İstasyon Hesap | HIGH |
| KPN-104 | Smurfing Deseni | HIGH |
| KPN-105 | Hız Anomalisi | MEDIUM |
| KPN-106 | Davranışsal Sapma | MEDIUM |
| KPN-107 | Yüksek Riskli Karşı Taraf | HIGH |
| KPN-108 | Ağ Merkeziliği — Transit Hub | MEDIUM |
| KPN-110 | İzleme Listesi Eşleşmesi | CRITICAL |
| KPN-999 | Kritik Risk Skoru | CRITICAL |

Kaynak: `backend/app/services/explainer.py` (`_ALL_RULES`); canlı katalog `GET /api/v1/kpn/rules`.

## Güvenlik

Mevcut önlemler:

- **Girdi doğrulama:** IBAN `TR` + 24 rakam, tutar 0 < x ≤ 1e9, zaman damgası yılı 2000–2100 (`backend/app/schemas/transaction.py`).
- **Hata yanıtları** iç ayrıntı (stack trace, sunucu dosya yolu) göstermez; ayrıntı yalnız sunucu log'una yazılır.
- **`ENVIRONMENT=production`:** `/docs`, `/redoc`, demo ve simülasyon uçları ile `/ws/demo` kapanır.
- **CORS** yalnız `ALLOWED_ORIGINS` listesine izin verir; `/ws/demo` bağlantısı `Origin` başlığıyla denetlenir.
- **nginx** yanıtlarına `X-Content-Type-Options`, `X-Frame-Options` ve `Content-Security-Policy` eklenir (`frontend/nginx.conf`).
- **Gizli bilgiler** `.env` dosyasında tutulur; `.env` git'e girmez (örnek: `backend/.env.example`).
- **Veritabanı şifresi koda yazılmaz.** `ENVIRONMENT=production`'da `POSTGRES_PASSWORD` yoksa backend başlamaz; `docker compose` da değişken tanımlı değilse durur. Eski varsayılan şifre (`kapan_secret`) git geçmişinde duruyor; hiçbir veritabanında kullanılmamalıdır.

Bilinen açıklar — üretimden önce kapatılmalı:

- **Kimlik doğrulama ve yetkilendirme yok.** API'ye ağdan erişen herkes alarm, vaka, hesap ve izleme listesi verisini okuyabilir ve değiştirebilir.
- **IBAN'lar log'larda maskelenmiyor**; KVKK uyumlu bir kurulumda maskeleme eklenmelidir.
- **SQLite'ta yabancı anahtar kısıtı** (`PRAGMA foreign_keys`) açık değil; yerel geliştirmede yetim kayıt engellenmez.

## Bilinen Sınırlamalar

- **Sentetik veri:** Demo ve eğitim `simulation/` verisiyle yapılmıştır; gerçek işlem topolojisini tam temsil etmeyebilir.
- **Hesap havuzu kısayolu:** Sentetik üreticide normal işlemler sabit bir hesap havuzundan, şüpheli işlemler her senaryoda yeni hesaplardan geliyor; model ağırlıklı olarak bu ayrımı öğreniyor.
- **Alarm sayımı:** İşlem başına en çok bir alarm açılır. Alarm, skor karar eşiğini aşıp en az bir KPN kuralı tetiklendiğinde ya da taraflardan biri izleme listesindeyse (KPN-110) oluşur. Birden fazla kural tetiklenirse alarm tek bir ana kodla kaydedilir — önce KPN-110, sonra kural motorunun öncelik sırasındaki ilk tipoloji kuralı (`explainer._ALL_RULES`); KPN-999 yalnız başka kural yoksa. Diğer kodlar işlem kaydında durur ama alarm ve vaka özetinde görünmez; bu yüzden alarm sayısı tetiklenen kural sayısından azdır.
- **Kural bağlamı ile model girişi ayrıdır:** KPN-104/105/106/107 için işlem hızı, profil sapması ve karşı taraf riski canlı özellik çıkarımından kurala iletilir. Bu sinyaller eğitim artefaktının 24 model girişine eklenmez; onları modele dahil etmek için yeniden eğitim ve metrik doğrulaması gerekir.
- **24 saatlik kayan pencere:** Her işlemde pencerenin grafı yeniden kuruluyor; çok yüksek işlem hacminde gecikme artar.

## Proje Yapısı

```
kapan/
├── backend/app/
│   ├── main.py               # FastAPI app, lifespan, CORS
│   ├── api/routes/           # transactions, alerts, accounts, analytics
│   ├── core/                 # config (Pydantic Settings), database (async SQLAlchemy)
│   ├── models/               # ORM: Account, Transaction, Alert, Case
│   ├── schemas/              # Pydantic v2 request/response schemas
│   └── services/
│       ├── aml_engine.py     # Ana orkestratör
│       ├── graph_engine.py   # NetworkX graf analizi
│       ├── feature_engine.py # 30+ özellik çıkarımı
│       ├── ml_engine.py      # XGBoost çıkarımı
│       ├── explainer.py      # SHAP + KPN atama
│       └── sliding_window.py # Redis destekli 24h pencere
├── simulation/
│   ├── amls_generator.py     # Sentetik işlem veri seti
│   ├── smote_balancer.py     # SMOTE-Tomek dengeleme
│   └── scenarios/            # money_mule, smurfing, station_account, star_topology
├── model/
│   ├── train.py              # XGBoost eğitim pipeline
│   ├── evaluate.py           # Eşik analizi, SHAP özet grafikleri
│   └── artifacts/            # Eğitilmiş model ve SHAP explainer
├── frontend/src/
│   ├── pages/                # Dashboard, Alerts
│   ├── components/           # NetworkGraph (Cytoscape.js)
│   ├── hooks/                # useDashboard
│   ├── store/                # alertStore (Zustand)
│   └── lib/api.ts            # Tip güvenli API istemcisi
├── docker-compose.yml
└── requirements.txt
```

## Teknoloji Yığını

| Katman        | Teknoloji                              |
|---------------|----------------------------------------|
| Backend       | FastAPI, SQLAlchemy (async), Pydantic v2 |
| Veritabanı    | PostgreSQL 16                          |
| Önbellek      | Redis 7                                |
| ML            | XGBoost, scikit-learn, SHAP            |
| Graf Analizi  | NetworkX                               |
| Veri Dengeleme| imbalanced-learn (SMOTE-Tomek)         |
| Sentetik Veri | Faker, AMLSim senaryoları              |
| Frontend      | React, TypeScript, Zustand, Cytoscape.js |
| Konteyner     | Docker Compose                         |
