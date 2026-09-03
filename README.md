# KAPAN — Kiralık Hesap Analiz Platformu ve Ağ Nesnesi

Teknofest Finansal Teknolojiler Yarışması — AML Karar Destek Sistemi

## Proje Özeti

KAPAN, gerçek zamanlı işlem akışları üzerinde **30+ özellik çıkarımı**, **XGBoost** tabanlı risk skorlaması, **NetworkX** graf analizi ve **SHAP** açıklanabilirlik katmanı kullanarak şüpheli işlemleri tespit eden ve **KPN (Kara Para Nitelendirme) tipologilerine** göre sınıflandıran bir AML karar destek sistemidir.

## Mimari

```
Kullanıcı → FastAPI Backend → PostgreSQL (kalıcı veri)
                           → Redis    (24h kayan pencere)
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
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# .env dosyasını oluştur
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

## API Endpoint Listesi

### İşlemler

| Metod  | Endpoint                          | Açıklama                              |
|--------|-----------------------------------|---------------------------------------|
| POST   | `/api/v1/transactions/`           | İşlem gönder & gerçek zamanlı skora  |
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

| Kod    | Açıklama                                          |
|--------|---------------------------------------------------|
| KPN-01 | Eşik değer yakınlığı (structuring)                |
| KPN-02 | Hız anomalisi (velocity burst)                    |
| KPN-03 | Para katırı — yıldız topolojisi                   |
| KPN-04 | Şelaleleme (layering) zinciri                     |
| KPN-05 | Gece saati + yüksek tutar                         |
| KPN-06 | Davranışsal sapma                                 |
| KPN-07 | Yüksek riskli karşı taraf                         |
| KPN-08 | Transit hub (yüksek ağ merkeziliği)               |
| KPN-09 | Smurfing (çok sayıda küçük işlem)                 |
| KPN-10 | Yuvarlak tutar serisi                             |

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
