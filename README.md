English | [Türkçe](README.tr.md)

# KAPAN: Rented-Account Analysis Platform and Network Object

Teknofest Financial Technologies Competition, AML decision support system. (The name is a Turkish acronym for "Kiralık Hesap Analiz Platformu ve Ağ Nesnesi"; "kapan" also means "trap".)

🥈 **TEKNOFEST 2026 Financial Technologies Competition: 2nd place in Türkiye**

**Team PARGE:TURNA:** Begüm Çetin (team captain), Ömer Faruk Demirel, Şermin Kara, Eren Gönel · **Advisor:** Lecturer Dr. Orkun Teke · Manisa Celal Bayar University

KAPAN is a real-time anti-money-laundering (AML) decision support platform that detects money-mule account networks. Each transaction gets 24 features computed over a 24-hour sliding window, an XGBoost risk score, transaction-graph metrics (NetworkX) and SHAP explanations, and alerts are mapped to laundering typologies such as smurfing, money mules and star topologies. The stack is FastAPI, PostgreSQL, Redis and a React + TypeScript dashboard, all runnable with Docker Compose. On synthetic scenarios the model reaches a test ROC-AUC of 0.96 with 0.90 precision.

## Overview

In a transaction-by-transaction streaming flow, KAPAN uses **24-feature extraction**, **XGBoost** risk scoring, **NetworkX** graph analysis and a **SHAP** explainability layer to evaluate suspicious transactions, which are flagged by synthetic test labels, and classifies them by **KPN (Kara Para Nitelendirme, "money laundering characterisation") typologies**.

## Model metrics

Features are produced with the **same** definition as the live API: a 24-hour window that ends at the moment of the transaction, and the graph built from that window. The figures below were measured that way.

| Metric | Validation | Test |
|--------|------------|------|
| **Average precision** | 0.7948 | **0.7528** |
| **ROC-AUC** | 0.9625 | 0.9569 |
| **Precision (threshold 0.55)** | 0.906 | 0.897 |
| **Recall (threshold 0.55)** | 0.632 | 0.608 |
| **Samples** | 14,865 | 14,866 |
| **Positive rate** | 2.27% | 2.02% |

These metrics are computed against the synthetic data generator's `is_suspicious` label. They are not a real bank case and not a guarantee of production performance.

Training set: 69,370 samples, positive rate 2.11%.
Cross-validated average precision (TimeSeriesSplit, 5 splits): 0.7443 ± 0.0325

**Decision threshold:** 0.55, chosen on the validation fold only (the highest recall under a precision ≥ 0.9 constraint). The backend reads it from `model/artifacts/metrics.json`, and the `MODEL_THRESHOLD` environment variable can override it.
**Features:** 24
**Training:** XGBoost GridSearchCV (TimeSeriesSplit, 5 splits), max_depth 4, 300 trees, no resampling (`scale_pos_weight=1`)
**Temporal split:** 70% train, 15% validation, 15% test

## Architecture

```
User → FastAPI backend → SQLite (local dev)
                       → Redis    (24h sliding window, fallback: in-process)
                       → XGBoost  (risk score)
                       → SHAP     (explanation)
                       → NetworkX (graph topology)
Frontend (React/TS) ← REST API ← Backend
```

## Setup

### Requirements

- Docker and Docker Compose
- Python 3.12+ (for local development)
- Node.js 20+ (for frontend development)

### 1. Clone the repository

```bash
git clone <repo-url>
cd kapan
```

### 2. Start all services with Docker

```bash
# Database password (at the repo root; .env is not committed)
echo "POSTGRES_PASSWORD=$(openssl rand -hex 16)" > .env

docker compose up --build
```

This brings up the following services:

| Service   | Port  | Description                     |
|-----------|-------|---------------------------------|
| postgres  | 5432  | Main database                   |
| redis     | 6379  | 24h sliding-window cache        |
| backend   | 8000  | FastAPI AML engine              |
| frontend  | 3000  | React analysis dashboard        |

### 3. API documentation

- **Swagger UI**: http://localhost:8000/docs
- **ReDoc**: http://localhost:8000/redoc
- **Health check**: http://localhost:8000/health

## Local development

### Backend

```bash
cd kapan
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt

# Optional: the defaults are enough for local development. To change
# settings, copy the example (.env is not committed).
cp backend/.env.example backend/.env

cd backend
uvicorn app.main:app --reload --port 8000
```

### Generate synthetic data

```bash
cd kapan
python -m simulation.amls_generator
# Output: simulation/data/transactions.csv
```

### Train the model

```bash
python -m model.train --data simulation/data/transactions.csv
# Model: model/artifacts/xgboost_model.json
```

### Evaluate the model

```bash
python -m model.evaluate --data simulation/data/transactions.csv
# Plots: model/artifacts/plots/
```

### Tests and verification

```bash
# Backend tests
cd backend
pytest tests/ -v

# Jury demo: the demo button in the interface sidebar
# (or directly: curl -X POST http://localhost:8000/api/v1/simulation/demo)
# The steps are streamed over the /ws/demo WebSocket; it is disabled when ENVIRONMENT=production.
```

## API endpoints

### Transactions

| Method | Endpoint                          | Description                              |
|--------|-----------------------------------|------------------------------------------|
| POST   | `/api/v1/transactions/`           | Submit a transaction and get a live risk score |
| GET    | `/api/v1/transactions/`           | List transactions (filterable)           |
| GET    | `/api/v1/transactions/{id}`       | Transaction detail                       |

### Alerts

| Method | Endpoint                          | Description                              |
|--------|-----------------------------------|------------------------------------------|
| GET    | `/api/v1/alerts/`                 | List alerts (filterable)                 |
| GET    | `/api/v1/alerts/stats`            | Dashboard statistics                     |
| GET    | `/api/v1/alerts/{id}`             | Alert detail with SHAP values            |
| PATCH  | `/api/v1/alerts/{id}`             | Update status / add an analyst note      |

### Accounts

| Method | Endpoint                                    | Description                    |
|--------|---------------------------------------------|--------------------------------|
| GET    | `/api/v1/accounts/`                         | List accounts                  |
| GET    | `/api/v1/accounts/{iban}`                   | Account profile                |
| GET    | `/api/v1/accounts/{iban}/network`           | Cytoscape.js network graph     |
| POST   | `/api/v1/accounts/{iban}/cases`             | Open a case                    |
| POST   | `/api/v1/accounts/{iban}/cases/{id}/notes`  | Add a case note                |

### Analytics

| Method | Endpoint                          | Description                              |
|--------|-----------------------------------|------------------------------------------|
| GET    | `/api/v1/analytics/dashboard`     | Summary dashboard metrics                |
| GET    | `/api/v1/analytics/timeseries`    | Time series (volume and risk)            |
| GET    | `/api/v1/analytics/risk-heatmap`  | Hour × day risk heatmap                  |

## KPN typology codes

| Code | Typology | Severity |
|------|----------|----------|
| KPN-101 | Midnight anomaly | MEDIUM |
| KPN-102 | Star topology / fan-in | HIGH |
| KPN-103 | Station account | HIGH |
| KPN-104 | Smurfing pattern | HIGH |
| KPN-105 | Velocity anomaly | MEDIUM |
| KPN-106 | Behavioural deviation | MEDIUM |
| KPN-107 | High-risk counterparty | HIGH |
| KPN-108 | Network centrality, transit hub | MEDIUM |
| KPN-110 | Watch-list match | CRITICAL |
| KPN-999 | Critical risk score | CRITICAL |

Source: `backend/app/services/explainer.py` (`_ALL_RULES`). The live catalogue is at `GET /api/v1/kpn/rules`.

## Security

Measures in place:

- **Input validation:** IBAN `TR` + 24 digits, amount 0 < x ≤ 1e9, timestamp year 2000 to 2100 (`backend/app/schemas/transaction.py`).
- **Error responses** do not show internal detail (stack traces, server file paths); the detail goes only to the server log.
- **`ENVIRONMENT=production`:** `/docs`, `/redoc`, the demo and simulation endpoints and `/ws/demo` are turned off.
- **CORS** allows only the `ALLOWED_ORIGINS` list, and the `/ws/demo` connection is checked against the `Origin` header.
- **nginx** adds `X-Content-Type-Options`, `X-Frame-Options` and `Content-Security-Policy` to responses (`frontend/nginx.conf`).
- **Secrets** are kept in `.env`, which is not committed (example: `backend/.env.example`).
- **The database password is not written in code.** With `ENVIRONMENT=production`, the backend does not start without `POSTGRES_PASSWORD`, and `docker compose` also stops if the variable is not defined. The old default password (`kapan_secret`) remains in the git history and must not be used on any database.

Known gaps, to close before production:

- **No authentication or authorisation.** Anyone who can reach the API over the network can read and change alert, case, account and watch-list data.
- **IBANs are not masked in the logs**; masking must be added for a GDPR/KVKK-compliant deployment.
- **Foreign-key enforcement in SQLite** (`PRAGMA foreign_keys`) is off, so local development does not prevent orphan records.

## Known limitations

- **Synthetic data:** the demo and the training use `simulation/` data, which may not fully represent real transaction topology.
- **Account-pool shortcut:** in the synthetic generator, normal transactions come from a fixed pool of accounts while suspicious transactions come from new accounts in each scenario, so the model mostly learns that distinction.
- **Alert counting:** at most one alert is opened per transaction. An alert is created when the score exceeds the decision threshold and at least one KPN rule fires, or when a party is on the watch list (KPN-110). If several rules fire, the alert is recorded under a single main code: KPN-110 first, then the first typology rule in the rule engine's priority order (`explainer._ALL_RULES`), and KPN-999 only when no other rule fired. The other codes stay on the transaction record but do not appear in the alert and case summary, so the number of alerts is lower than the number of rules fired.
- **Rule context is separate from the model input:** for KPN-104/105/106/107, transaction velocity, profile deviation and counterparty risk are passed from the live feature extraction to the rule. These signals are not among the 24 model inputs of the training artefact; including them in the model would need retraining and re-validating the metrics.
- **24-hour sliding window:** the graph of the window is rebuilt for every transaction, so latency grows at very high transaction volumes.

## Project structure

```
kapan/
├── backend/app/
│   ├── main.py               # FastAPI app, lifespan, CORS
│   ├── api/routes/           # transactions, alerts, accounts, analytics
│   ├── core/                 # config (Pydantic Settings), database (async SQLAlchemy)
│   ├── models/               # ORM: Account, Transaction, Alert, Case
│   ├── schemas/              # Pydantic v2 request/response schemas
│   └── services/
│       ├── aml_engine.py     # main orchestrator
│       ├── graph_engine.py   # NetworkX graph analysis
│       ├── feature_engine.py # 30+ feature extraction
│       ├── ml_engine.py      # XGBoost inference
│       ├── explainer.py      # SHAP + KPN assignment
│       └── sliding_window.py # Redis-backed 24h window
├── simulation/
│   ├── amls_generator.py     # synthetic transaction dataset
│   ├── smote_balancer.py     # SMOTE-Tomek balancing
│   └── scenarios/            # money_mule, smurfing, station_account, star_topology
├── model/
│   ├── train.py              # XGBoost training pipeline
│   ├── evaluate.py           # threshold analysis, SHAP summary plots
│   └── artifacts/            # trained model and SHAP explainer
├── frontend/src/
│   ├── pages/                # Dashboard, Alerts
│   ├── components/           # NetworkGraph (Cytoscape.js)
│   ├── hooks/                # useDashboard
│   ├── store/                # alertStore (Zustand)
│   └── lib/api.ts            # type-safe API client
├── docker-compose.yml
└── requirements.txt
```

## Tech stack

| Layer          | Technology                               |
|----------------|------------------------------------------|
| Backend        | FastAPI, SQLAlchemy (async), Pydantic v2 |
| Database       | PostgreSQL 16                            |
| Cache          | Redis 7                                  |
| ML             | XGBoost, scikit-learn, SHAP              |
| Graph analysis | NetworkX                                 |
| Data balancing | imbalanced-learn (SMOTE-Tomek)           |
| Synthetic data | Faker, AMLSim scenarios                  |
| Frontend       | React, TypeScript, Zustand, Cytoscape.js |
| Containers     | Docker Compose                           |

## Contact

Begüm Çetin · begumcetin22@gmail.com · [GitHub](https://github.com/beguumcetin)
