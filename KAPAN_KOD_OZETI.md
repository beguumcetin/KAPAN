# KAPAN — Kod Envanteri

> Salt-okunur inceleme. Kaynak: `/Users/begumcetin/Documents/kapan` (tarih: 2026-09-09)

## 1. Dizin yapısı

```
kapan/
├── backend/app/
│   ├── main.py              FastAPI uygulaması, router kaydı, /ws/demo, /health
│   ├── api/routes/          6 router modülü (aşağıda)
│   ├── core/                config.py (pydantic-settings) + database.py (async SQLAlchemy)
│   ├── models/              SQLAlchemy ORM tabloları: Account, Transaction, Alert, Case
│   ├── schemas/             Pydantic request/response şemaları (alert, transaction)
│   └── services/            İş mantığı: aml_engine, graph_engine, ml_engine,
│                            explainer, sliding_window, feature_engine, demo_manager
├── model/                   Eğitim/değerlendirme scriptleri + artifacts/ (xgboost, shap, metrics)
├── simulation/              Sentetik veri üretici (amls_generator) + senaryolar + data/*.csv
├── frontend/src/
│   ├── pages/               9 sayfa bileşeni (route hedefleri)
│   ├── components/          NetworkGraph, ShapWaterfall, RiskGauge, Sidebar, DemoModal…
│   ├── components/ui/       Ortak kütüphane: button, card, badge, dialog, input, select…
│   ├── lib/                 api.ts (tek client), mockData.ts, kpnData.ts, utils.ts
│   ├── store/               alertStore.ts (Zustand)
│   └── hooks/               useDashboard.ts
├── docker-compose.yml, requirements.txt, kapan_dev.db (SQLite)
```

## 2. Backend — FastAPI

**Router organizasyonu:** Ayrı router modülleri. `main.py` sadece kurulum yapıyor; her modül kendi `APIRouter(prefix=..., tags=...)` nesnesini tanımlıyor ve `settings.API_V1_PREFIX = "/api/v1"` ile bağlanıyor.

| Metot | Yol | Döndürdüğü | Dosya |
|---|---|---|---|
| POST | `/api/v1/transactions/analyze` | `TransactionScoreResponse` (risk, KPN, SHAP, alert) | `routes/transactions.py:25` |
| POST | `/api/v1/transactions/` | aynı (gizli legacy alias) | `transactions.py:87` |
| GET | `/api/v1/transactions/` | `TransactionListResponse` | `transactions.py:100` |
| GET | `/api/v1/transactions/{id}` | `TransactionRead` | `transactions.py:138` |
| GET | `/api/v1/alerts/` | `AlertListResponse` (status/severity/kpn filtresi) | `routes/alerts.py:23` |
| GET | `/api/v1/alerts/stats` | `AlertStatsResponse` | `alerts.py:66` |
| GET | `/api/v1/alerts/{id}` | `AlertRead` (SHAP + açıklama dahil) | `alerts.py:98` |
| PATCH | `/api/v1/alerts/{id}/status` | `AlertRead` (analist kararı) | `alerts.py:120` |
| PATCH | `/api/v1/alerts/{id}` | aynı (gizli alias) | `alerts.py:157` |
| GET | `/api/v1/accounts/` | `AccountListResponse` | `routes/accounts.py:65` |
| GET | `/api/v1/accounts/{iban}/profile` | `AccountProfileResponse` (hacim, alert sayısı, risk geçmişi) | `accounts.py:94` |
| GET | `/api/v1/accounts/{iban}/graph` | `NetworkResponse` (D3 nodes/links) | `accounts.py:164` |
| GET | `/api/v1/accounts/{iban}` | `AccountRead` | `accounts.py:209` |
| POST | `/api/v1/accounts/{iban}/cases` | `CaseRead` | `accounts.py:221` |
| POST | `/api/v1/accounts/{iban}/cases/{case_id}/notes` | `CaseRead` | `accounts.py:238` |
| GET | `/api/v1/analytics/dashboard` | `DashboardStats` | `routes/analytics.py:52` |
| GET | `/api/v1/analytics/timeseries` | `list[TimeSeriesPoint]` | `analytics.py:117` |
| GET | `/api/v1/analytics/shadow-comparison` | `ShadowComparison` (ML vs kural) | `analytics.py:156` |
| POST | `/api/v1/simulation/run` | `SimulationResult` | `routes/simulation.py:52` |
| POST | `/api/v1/simulation/demo` | `DemoResponse` (arka planda 8 adımlı senaryo) | `routes/demo.py:308` |
| WS | `/ws/demo` | demo adımları JSON yayını | `main.py:76` |
| GET | `/health`, `/` | sağlık/karşılama dict | `main.py:86,95` |

**Servis katmanı var.** `aml_engine.analyze_transaction()` 10 adımlık pipeline'ı yürütüyor (sliding window → graf → feature → XGBoost → SHAP → KPN kuralları → alert + DB). Endpoint'ler ince; istisna: `analytics.py` içindeki bucket'lama ve shadow-comparison kural mantığı doğrudan endpoint gövdesinde, `simulation.py`/`demo.py` içindeki veri üretimi de route dosyasında.

**Veri kaynağı:** SQLAlchemy 2.0 async ORM. Varsayılan `sqlite+aiosqlite:///./kapan_dev.db`; `ENVIRONMENT=production` olduğunda `DATABASE_URL` otomatik Postgres+asyncpg'ye çevriliyor (`core/config.py:41`). Ek olarak Redis sorted-set tabanlı 24 saatlik kayan pencere (`sliding_window.py`), Redis yoksa süreç-içi dict'e düşüyor. `simulation/data/*.csv` yalnızca model eğitimi için; API onu okumuyor.

**Pydantic modelleri (aynen):**

```python
# backend/app/schemas/transaction.py
class TransactionBase(BaseModel):
    sender_iban: str = Field(..., min_length=15, max_length=34)
    receiver_iban: str = Field(..., min_length=15, max_length=34)
    amount: float = Field(..., gt=0)
    currency: str = Field(default="TRY", pattern=r"^[A-Z]{3}$")
    channel: TransactionChannel
    description: str | None = Field(default=None, max_length=500)
    timestamp: datetime

class TransactionCreate(TransactionBase): pass

class TransactionRead(TransactionBase):
    model_config = {"from_attributes": True}
    id: uuid.UUID
    risk_score: float
    kpn_codes: list[str] | None = None
    feature_vector: dict[str, Any] | None = None
    created_at: datetime

class TransactionScoreResponse(BaseModel):
    transaction_id: uuid.UUID
    risk_score: float
    kpn_codes: list[str]
    severity: str
    explanation: str
    shap_values: dict[str, float]
    alert_created: bool
    alert_id: uuid.UUID | None = None

class TransactionListResponse(BaseModel):
    items: list[TransactionRead]; total: int; page: int; size: int
```

```python
# backend/app/schemas/alert.py
class AlertRead(BaseModel):
    model_config = {"from_attributes": True}
    id: uuid.UUID
    transaction_id: uuid.UUID
    kpn_code: str
    kpn_description: str | None
    severity: AlertSeverity
    shap_values: dict[str, float] | None
    explanation: str | None
    analyst_note: str | None
    status: AlertStatus
    assigned_to: str | None
    created_at: datetime
    updated_at: datetime
    closed_at: datetime | None

class AlertUpdate(BaseModel):
    status: AlertStatus | None = None
    analyst_note: str | None = Field(default=None, max_length=5000)
    assigned_to: str | None = None

class AlertListResponse(BaseModel):
    items: list[AlertRead]; total: int; page: int; size: int

class AlertStatsResponse(BaseModel):
    total: int; open: int; investigating: int; escalated: int
    closed: int; false_positive: int
    by_severity: dict[str, int]; by_kpn: dict[str, int]

class CaseCreate(BaseModel):
    account_id: uuid.UUID; analyst_id: str | None = None; summary: str | None = None

class CaseRead(BaseModel):
    model_config = {"from_attributes": True}
    id: uuid.UUID; account_id: uuid.UUID; analyst_id: str | None; status: str
    notes: list[dict[str, Any]]; summary: str | None
    created_at: datetime; updated_at: datetime

class CaseNoteAdd(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)
    author: str = Field(..., min_length=1, max_length=255)
```

Route dosyalarında tanımlı ek şemalar: `AccountRead / AccountListResponse / AccountProfileResponse / NetworkResponse` (`accounts.py:25-60`), `DashboardStats / TimeSeriesPoint / ShadowComparison` (`analytics.py:21-47`), `SimulationRequest / SimulationResult` (`simulation.py:37-49`), `AnalysisResult` (`services/aml_engine.py:40`), `KPNRule` (`services/explainer.py:28`).

## 3. Graf katmanı

- **Dosya:** `backend/app/services/graph_engine.py` (426 satır). NetworkX `DiGraph`; kenar ağırlığı = tutar toplamı, `count` = işlem adedi (`_add_edge`).
- **Metrikler:** `degree_centrality`, **`betweenness_centrality` ZATEN VAR** (`nx.betweenness_centrality(g, k=min(n,200), weight="weight", normalized=True)`, satır 212), `closeness_centrality`, `pagerank`, `eigenvector_centrality` (hata durumunda degree-oranı fallback). Ayrıca Louvain topluluk tespiti, üçgen sayısı, kümelenme katsayısı.
- **KPN-108 kuralı doğrudan betweenness eşiğine bağlı:** `betweenness_centrality > 0.10`.
- **Ego-network çıkarma var:** `get_subgraph(iban, radius=2)` → `nx.ego_graph(..., undirected=True)`. Export: `to_d3()` ve `to_cytoscape()`.
- **Önbellek yok denecek kadar az.** Merkezilikler `_dirty` bayrağıyla tembel hesaplanıyor ama `aml_engine` her işlemde `graph_engine.update_graph(all_recent)` çağırıyor; bu `graph.clear()` yapıp grafı sıfırdan kuruyor ve `_dirty=True` işaretliyor → pratikte her işlemde tüm merkezilikler yeniden hesaplanıyor. `/accounts/{iban}/graph` endpoint'i ise her istekte **yeni bir `GraphEngine()`** yaratıyor (`accounts.py:193`); o örnekte merkezilik hiç hesaplanmadığı için `to_d3` içindeki `pagerank`/`betweenness` alanları 0 dönüyor.

## 4. Model ve SHAP

**XGBoost feature listesi (35 özellik, `GRAPH_FEATURE_NAMES` = `model/artifacts/feature_names.json` ile birebir aynı):**

`degree_centrality, betweenness_centrality, closeness_centrality, pagerank, eigenvector_centrality, triangle_count, clustering_coefficient, community_id, tx_velocity_1h, tx_velocity_24h, avg_incoming_interval, burst_score, incoming_ratio, outgoing_ratio, net_flow, max_single_tx_ratio, night_tx_ratio, weekend_ratio, inter_tx_variance, fan_in_score, fan_out_score, star_topology_score, station_score, amount_vs_baseline_ratio, new_counterparty_ratio, geo_dispersion_score, log_amount, structuring_score, round_amount_flag, sender_historical_risk, receiver_historical_risk, counterparty_alert_count, amount_normalized, channel_encoded, cross_bank_flag`

> Not: `services/feature_engine.py` içinde `V_/B_/A_/N_/T_` önekli **ikinci, ayrı bir** `FEATURE_NAMES` listesi var; hiçbir yerden import edilmiyor (ölü kod). Model bu listeyle değil yukarıdaki grafik listesiyle çalışıyor. Eğitim metrikleri: ROC-AUC 0.9966, avg precision 0.9913 (`model/artifacts/metrics.json`).

**SHAP çıktı formatı** (`services/explainer.py:185`) — iki alanlı dict; model/pickle yoksa `|shap|/toplam` normalizasyonuyla fallback üretiliyor:

```python
{
  "shap_values": {"structuring_score": 0.412, "night_tx_ratio": 0.088, ...},  # 35 özelliğin tamamı
  "top_features": [
    {"feature": "structuring_score", "shap": 0.41200, "value": 0.95000},
    {"feature": "station_score",     "shap": 0.18700, "value": 0.82000}
  ]   # abs(shap) sıralı ilk 10
}
```

API'ye `shap_values` düz `dict[str, float]` olarak çıkıyor (`TransactionScoreResponse`, `AlertRead`) ve `alerts.shap_values` JSON kolonunda saklanıyor. Metin açıklaması `generate_explanation()` ile üretiliyor: *"Risk skoru: 0.941. Öne çıkan özellikler: structuring score=+0.412; …. Tespit edilen KPN tipolojileri: KPN-104 (Smurfing Deseni)."*

**KPN kural motoru var:** `services/explainer.py`. Her kural bir Pydantic alt sınıfı (`KPNRule.evaluate()`); if-else zinciri değil. Kayıt listesi `_ALL_RULES` (satır 139), tetikleme `evaluate_kpn_rules(features, risk_score)` (satır 152) → `aml_engine.analyze_transaction` adım 7'de çağrılıyor. Eşikler doğrudan `evaluate` gövdelerinde sabit:

| Kod | Ad | Eşik |
|---|---|---|
| KPN-101 | Gece Yarısı Anomalisi | `night_tx_ratio > 0.3` ve `log_amount > 9.0` |
| KPN-102 | Yıldız Topolojisi / Fan-In | `star_topology_score > 0.4` veya `fan_in_score > 0.5` |
| KPN-103 | İstasyon Hesap | `station_score > 0.6` |
| KPN-104 | Smurfing | `structuring_score > 0.5` veya (`tx_velocity_24h > 10` ve `max_single_tx_ratio < 0.3`) |
| KPN-105 | Hız Anomalisi | `burst_score > 0.6` veya `tx_velocity_1h > 8` |
| KPN-106 | Davranışsal Sapma | `amount_vs_baseline_ratio > 5.0` veya `new_counterparty_ratio > 0.8` |
| KPN-107 | Yüksek Riskli Karşı Taraf | geçmiş risk > 0.6 veya `counterparty_alert_count >= 3` |
| KPN-108 | Ağ Merkeziliği | `betweenness_centrality > 0.10` |
| KPN-999 | Kritik Risk | `risk_score >= 0.95` |

Alert yalnızca `risk_score >= settings.MODEL_THRESHOLD` (0.75) **ve** en az bir kural tetiklendiğinde açılıyor; tetiklenen her kural için ayrı Alert satırı yazılıyor. Severity eşikleri `aml_engine._severity()`: 0.85 / 0.60 / 0.30. Global eşikler `core/config.py`'de (`MODEL_THRESHOLD`, `RISK_*_THRESHOLD`) ama kural eşikleri oraya bağlı değil.

## 5. Frontend — React

- **TypeScript** (strict açık, `tsconfig.json`; `@/*` → `src/*` alias). Vite + React 18 + Tailwind.
- **Routing:** `react-router-dom` v6. `App.tsx` içinde tek `<BrowserRouter>`, `Layout` altında iç içe route'lar: `/dashboard`, `/live`, `/graph`, `/graph/:iban`, `/alerts`, `/accounts/:iban`, `/analytics`, `/api-docs`, `/kpn-guide`. `/` → `/dashboard` yönlendirmesi. `pages/Alerts.tsx` hiçbir route'a bağlı değil (`AlertsPage.tsx` kullanılıyor) — ölü sayfa.
- **State yönetimi:** karışık. Sunucu verisi için **React Query** (`main.tsx`'te `QueryClientProvider`, staleTime 15s), alert'ler için **Zustand** (`store/alertStore.ts`), geri kalanı bileşen içi `useState`. Redux yok, uygulama Context'i yok.
- **API çağrıları merkezi:** `lib/api.ts` — tek `request<T>()` sarmalayıcı + `api` nesnesi (20 metot). Bileşenler doğrudan `fetch` çağırmıyor; ancak çoğu sayfa çağrıyı `.catch(() => mockData)` ile sarıyor.

| Sayfa | Yol | Satır |
|---|---|---|
| Dashboard | `frontend/src/pages/Dashboard.tsx` | 269 |
| ApiDocs | `frontend/src/pages/ApiDocs.tsx` | 343 |
| Live | `frontend/src/pages/Live.tsx` | 219 |
| AccountProfile | `frontend/src/pages/AccountProfile.tsx` | 216 |
| AlertsPage | `frontend/src/pages/AlertsPage.tsx` | 210 |
| Analytics | `frontend/src/pages/Analytics.tsx` | 208 |
| Graph | `frontend/src/pages/Graph.tsx` | 172 |
| KpnGuide | `frontend/src/pages/KpnGuide.tsx` | 99 |
| Alerts (kullanılmıyor) | `frontend/src/pages/Alerts.tsx` | 74 |

## 6. Network grafiği bileşeni

- **Dosya:** `frontend/src/components/NetworkGraph.tsx` — 220 satır.
- **SVG** (canvas değil). D3 imperatif olarak `useEffect` içinde çalışıyor: `svgRef` → `d3.select` → her render'da `selectAll("*").remove()` ile tam yeniden çizim; `forceSimulation` (link/charge/center/collide), `d3.zoom`, `d3.drag`, ok işaretçisi için `<defs><marker>`. Tooltip React state'iyle (`useState`) yönetiliyor, DOM'a D3 ile basılmıyor.
- **Yeniden kullanılabilir:** props ile veri alıyor, kendi veri çekmiyor. `Graph.tsx` ve `AccountProfile.tsx` olmak üzere iki sayfada kullanılıyor.

```ts
export interface GraphNode {
  id: string;
  label: string;
  pagerank: number;
  betweenness: number;
  community: number;
  risk_score: number;
  type: "suspicious" | "station" | "high_risk" | "fan_out" | "normal";
  x?: number; y?: number; fx?: number | null; fy?: number | null;
}

export interface GraphLink {
  source: string | GraphNode;
  target: string | GraphNode;
  weight: number;
  count: number;
  age_hours: number;
}

interface NetworkGraphProps {
  nodes: GraphNode[];
  links: GraphLink[];
  onNodeClick?: (node: GraphNode) => void;
  selectedId?: string | null;
}
```

## 7. Alert / kanban bileşeni

- **Veri şeması** — `frontend/src/store/alertStore.ts`:

```ts
export interface Alert {
  id: string;
  transaction_id: string;
  kpn_code: string;
  kpn_description: string | null;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  status: "OPEN" | "INVESTIGATING" | "ESCALATED" | "CLOSED" | "FALSE_POSITIVE";
  risk_score: number;
  account_iban: string;
  shap_values: Record<string, number> | null;
  explanation: string | null;
  analyst_note: string | null;
  assigned_to: string | null;
  created_at: string;
}
```

- **Sürükle-bırak YOK.** Kanban (`AlertsPage.tsx:163`) üç sabit sütunlu bir grid; kart taşıma her kartın altındaki "→ İnceleniyor / → Kapatıldı" metin butonlarıyla `moveAlert()` → `updateAlert()` üzerinden yapılıyor. Ne `dnd-kit` ne `react-beautiful-dnd` ne de HTML5 `draggable` kullanımı var (`package.json` ve kaynak taramasında hiçbiri yok).
- **Kart bileşeni:** `frontend/src/components/` altında değil — `AlertsPage.tsx:27` içinde tanımlı yerel `AlertCard` fonksiyonu. Detay modalı da aynı dosyada (`AlertModal`, satır 57).
- Sütunlar sadece OPEN / INVESTIGATING / CLOSED; `ESCALATED` ve `FALSE_POSITIVE` durumundaki alert'ler kanban'da hiçbir sütunda görünmüyor (modaldaki select ile atanabiliyor olmalarına rağmen).

## 8. Stil

- **Tailwind config** (`frontend/tailwind.config.ts`, 30 satır): `darkMode: "class"`, content `./index.html` + `./src/**/*.{ts,tsx}`. **Özel renkler var:** `brand #0EA5E9`, `danger #EF4444`, `warning #F59E0B`, `safe #10B981`. Ayrıca `fontFamily.sans = Inter`, üç keyframe/animasyon (`fade-in`, `slide-in`, `shimmer`). Plugin listesi boş — `tailwindcss-animate` bağımlılıklarda var ama config'e eklenmemiş.
- **Sabit hex renkler:** toplam **95 kullanım, 9 dosyada** — `pages/Analytics.tsx` (34), `pages/Dashboard.tsx` (19), `components/NetworkGraph.tsx` (12), `components/ShapWaterfall.tsx` (10), `pages/AccountProfile.tsx` (6), `components/RiskGauge.tsx` (6), `lib/utils.ts` (4), `index.css` (3), `components/ui/progress.tsx` (1). Çoğu Recharts/D3/inline `style` için; `lib/utils.ts:riskColor()` ise palet ile çakışan bağımsız bir renk kaynağı (`#10B981/#F59E0B/#F97316/#EF4444` — turuncu Tailwind token'ında tanımlı değil).
- **Ortak bileşen kütüphanesi var:** `frontend/src/components/ui/` — `Button`, `Card/CardHeader/CardTitle/CardContent`, `Badge/SeverityBadge/KpnBadge`, `Dialog/DialogContent`, `Input/Textarea`, `Select`, `Progress`, `Skeleton/SkeletonCard/SkeletonTable`, `Tooltip/TooltipProvider`. Radix UI tabanlı, shadcn benzeri ama CLI ile üretilmemiş elle yazılmış sürümler.

## 9. Riskler (yeni ekran eklerken)

1. **Mock veri her yere sızmış.** `lib/mockData.ts` (189 satır) sayfaların `initialData`'sı ve `.catch()` fallback'i olarak kullanılıyor; `alertStore` ise başlangıç state'i olarak doğrudan `mockAlerts` tutuyor. Sonuç: backend çökse bile UI "çalışıyor" görünüyor, hata hiçbir yerde kullanıcıya gösterilmiyor. Yeni bir ekranda aynı deseni kopyalarsanız gerçek/sahte veri ayrımı kaybolur.
2. **Backend graf yanıtı ile `GraphNode` tipi uyuşmuyor.** Backend `{id, index, label, pagerank, betweenness, community}` dönüyor; bileşen ayrıca `risk_score` ve `type` bekliyor, link'lerde de `age_hours` istiyor ve `source/target` backend'de **indeks** iken bileşende **id** olarak ele alınıyor. `Graph.tsx:156`'daki `as unknown as GraphLink[]` bu uyuşmazlığı gizliyor — grafiği gerçek API verisiyle besleyen yeni bir ekran sessizce boş/hatalı çizer.
3. **Tip güvenliği delikleri.** `: any` / `as any` / `as unknown as` toplam 7 yerde: `Dashboard.tsx:51,91,93`, `Live.tsx:34`, `Graph.tsx:156`, `AccountProfile.tsx:206`, `alertStore.ts:33`. `lib/api.ts` metotlarının hiçbiri jenerik dönüş tipi belirtmiyor → tüm çağrılar `unknown`, sonra cast ediliyor. Paylaşılan bir `types/api.ts` yok.
4. **Sayfaya gömülü, yeniden kullanılamayan bileşenler.** `AlertCard` ve `AlertModal` `AlertsPage.tsx` içinde, `NodePanel` `Graph.tsx` içinde, `MetricCard` `Dashboard.tsx` içinde tanımlı. Yeni bir ekranda bunları kullanmak için ya kopyalamanız ya da önce dışarı çıkarmanız gerekir.
5. **Tekrar eden kod.** Risk→renk eşlemesi en az üç yerde ayrı ayrı: `utils.ts:riskColor/riskBg`, `NetworkGraph.NODE_COLOR`, `AlertsPage.SEVERITY_BORDER`. KPN tanımları hem backend `explainer.py`'de hem frontend `lib/kpnData.ts`'te elle çoğaltılmış — eşikler değişirse iki yer birden güncellenmeli, senkronizasyonu sağlayan bir mekanizma yok. Ayrıca `pages/Alerts.tsx` ile `pages/AlertsPage.tsx` aynı işin iki farklı sürümü.
6. **Eksik hata yönetimi.** Yalnızca uygulama kökünde bir `GlobalErrorBoundary` var; sayfa bazında yok, dolayısıyla bir sayfadaki render hatası tüm uygulamayı hata ekranına düşürür. `alertStore.updateAlert()` API hatasında `catch` bloğunda **yine de** local state'i güncelliyor (satır 55) — başarısız kayıt başarılı gibi görünüyor. Backend tarafında `simulation.py:156` ve `demo.py:141` analiz hatalarını sessizce yutuyor.
7. **Performans / önbellek.** Her işlem analizinde tüm graf sıfırdan kuruluyor ve 5 merkezilik metriği yeniden hesaplanıyor (§3). Pencere büyüdükçe `POST /transactions/analyze` gecikmesi doğrusaldan kötü ölçeklenir; graf verisini yoğun kullanan yeni bir ekran (ör. canlı graf) bunu tetikleyebilir.
8. **Yol çakışması riski.** `accounts.py`'de `/{iban}` route'u `/{iban}/profile` ve `/{iban}/graph`'tan **sonra** tanımlanmış; sıralama şu an doğru ama yeni bir `/accounts/...` alt yolu eklerken bu sıraya dikkat edilmeli.
9. **Belirsiz:** `simulation/amls_generator.py`, `model/train.py` ve `docker-compose.yml` içeriğini bu envanter kapsamında incelemedim; deploy/veri üretim akışının çalışır durumda olup olmadığı hakkında yorum yapmıyorum. `frontend/dist/` içindeki derlenmiş çıktının hangi kaynak sürümüne ait olduğu da belirsiz.
