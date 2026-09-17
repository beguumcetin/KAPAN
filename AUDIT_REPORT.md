# KAPAN Kapsamlı Teknik Denetim Raporu

Denetim tarihi: 17 Eylül 2026  
İncelenen çalışma ağacı: `/Users/begumcetin/Documents/kapan`  
Yöntem: kaynak kod incelemesi, artefakt doğrulaması, model değerlendirmesini iki kez çalıştırma, özellik ablasyonu, izole bellek veritabanında demo koşuları, doğrudan endpoint çağrıları, TypeScript/üretim derlemesi ve API-kapalı tarayıcı testi. Kaynak kod değiştirilmemiştir; `evaluate.py` tarafından değiştirilen `metrics.json` denetim sonunda özgün haline döndürülmüştür.

## 1. Yönetici özeti

KAPAN mevcut haliyle jüri sunumuna hazır değildir.
En kritik sorun, eğitim özelliklerinin train/test ayrımından önce bütün yılın grafı ve hesap geçmişiyle hesaplanması; test geleceği eğitim satırlarına sızmaktadır.
Canlı çıkarım 24 saatlik grafik kullanırken eğitim bütün yıllık grafik kullanır; bu train–serve uyumsuzluğu çevrimdışı metriklerin üretim başarısını temsil etmesini engeller.
Repo temiz bir klonda derlenemez: frontend'in beş zorunlu `src/lib` dosyası genel `lib/` gitignore kuralı nedeniyle izlenmemektedir.
“Model eşiği + bağımsız KPN kuralı” kapısı gerçek değildir; kural yoksa KPN-106 sentetik olarak eklenir. Dört kural testte hiç çalışmamaktadır.
Bildirilen AP/ROC-AUC/recall/F1 yeniden üretilemedi; iki koşu birbirinden de farklı çıktı. Bunun nedeni seedsiz yaklaşık betweenness hesabıdır.
Demo 16 işlem ve 16 alert üretmiştir; 79 alert ve yaklaşık 30 saniye iddiaları yanlıştır. Tüm alert'lerin birincil kodu KPN-999'dur.
Sunum öncesi asgari koşul: sızıntısız/past-only özellik hattı, canlı-parite, temiz klon doğrulaması ve doğru demo/metrik anlatısı.

## 2. Doğrulanan iddialar tablosu

| İddia | Durum | Kanıt |
|---|---|---|
| Beklenen dosya yapısı kullanılıyor | YANLIŞ | Model kodu `model/` altında; backend `backend/app/` altında. Servisler `ml_engine.py`, `graph_engine.py`, `feature_engine.py`; web demo `backend/app/api/routes/demo.py` içindedir. |
| Model 25 özellikle eğitildi | DOĞRULANDI | `model/artifacts/feature_names.json`; Booster `num_features=25`; `model/train.py:32-61`. |
| Başlangıçtaki 35 özellikten 10'u çıkarıldı | DOĞRULANDI | 25 model özelliği + `model/train.py:64-70` içindeki dokuz rule-only özellik + çıkarıldığı belirtilen `geo_dispersion_score` toplam 35 eder. Çıkarma gerekçelerinin doğruluğu ayrıca bu raporda sorgulanmıştır. |
| Model eşiği 0.75 | DOĞRULANDI | `backend/app/core/config.py:57-61`; `model/evaluate.py:45-46`. |
| Test kümesi 14.866 işlem | DOĞRULANDI | Yeniden çalıştırılan değerlendirme ve `model/train.py:373-379`. |
| Test pozitif oranı %2,12 | YANLIŞ | 301/14.866 = %2,0248. %2,12 tüm 99.101 satırın oranıdır. |
| Test kümesine SMOTE uygulanmadı | DOĞRULANDI | `model/train.py:418-453`: SMOTETomek yalnız pipeline içindeki `fit(X_train)` sırasında; test ham kalıyor. |
| AP 0.6309 | YANLIŞ | İki koşu: 0.5741 ve 0.5726. Commit edilmiş `metrics.json` ise 0.6674 yazıyordu. |
| ROC-AUC 0.9139 | YANLIŞ | İki koşu: 0.9062 ve 0.9077. Commit edilmiş `metrics.json`: 0.9187. |
| Precision 0.998 | YANLIŞ | Eşik 0.75'te TP=154, FP=0; precision=1.0000. |
| Recall 0.552 | YANLIŞ | Eşik 0.75'te recall=154/301=0.5116. |
| F1 0.7117 | YANLIŞ | Eşik 0.75'te F1=0.6769. |
| Yanlış pozitif sayısı 0 | DOĞRULANDI | Eşik 0.75'te confusion matrix: TP=154, FP=0, TN=14.565, FN=147. |
| Demo 16 işlem üretir | DOĞRULANDI | İzole DB koşusu; `backend/app/api/routes/demo.py:185-365`. |
| Demo 79 alert üretir | YANLIŞ | 16 işlemden 16 alert. Mimari işlem başına en çok bir Alert kaydı oluşturur: `backend/app/services/aml_engine.py:133-149`. |
| Demo yaklaşık 30 saniye sürer | YANLIŞ | Gerçek sleep'lerle 13,160 sn; bunun 13,0 sn'si kasıtlı beklemedir. |
| Demo 0 analiz hatası verir | DOĞRULANDI | İzole koşuda 16/16 skorlandı, `risk_score=0.00` kalan işlem yoktu. |
| Hop 1 grafı 11 düğüm | DOĞRULANDI | İzole demo DB: 11 düğüm, 10 kenar. |
| Hop 2 grafı 14 düğüm | DOĞRULANDI | İzole demo DB: 14 düğüm, 13 kenar. |
| Hop 3 grafı 16 düğüm | DOĞRULANDI | İzole demo DB: 16 düğüm, 16 kenar. |
| Bölme oversampling'den önce yapılır | DOĞRULANDI | `model/train.py:365-379` bölme; `model/train.py:418-453` pipeline ve yalnız train fit'i. |
| Dış train/validation/test bölmesi stratified'dır | YANLIŞ | Dış bölme zamansal/konumsal %70/%15/%15'tir; `model/train.py:365-379`. Yalnız iç CV stratified'dır: `model/train.py:445`. |
| Model ile canlı servis aynı özellik sırası kullanır | DOĞRULANDI, KIRILGAN | Mevcut 25 isim/sıra birebir aynı; fakat Booster feature adlarını gömmemiş ve servis artefakt listesini başarılı model yüklemesinde kullanmıyor: `backend/app/services/ml_engine.py:41-75`. |
| Smurfing ve star_topology recall %100 | DOĞRULANDI | Smurfing 47/47; star_topology 85/85. |
| Money_mule recall yaklaşık %10 | DOĞRULANDI | 11/113 = %9,73. |
| Station_account recall yaklaşık %17 | YANLIŞ | 11/56 = %19,64. |
| Dokuz KPN kuralının tümü canlıdır | YANLIŞ | KPN-105/106/107 eksik girdiler nedeniyle, KPN-108 erişilemez eşik nedeniyle testte sıfır kez tetiklendi. |
| “Önce/sonra” metrikleri aynı test popülasyonunu karşılaştırır | YANLIŞ | `metrics_leaked.json`: 17.293 örnek, %16,34 pozitif; güncel test: 14.866 örnek, %2,02 pozitif. |
| Vaka rozeti max alert severity kullanır | DOĞRULANDI | `frontend/src/pages/CaseDetail.tsx:180,218-231`. |
| Primary reason yalnız pozitif SHAP'tan seçilir | DOĞRULANDI | `backend/app/services/case_narrative.py:303-320`. |
| Tüm alert durumları Kanban'da yer alır | DOĞRULANDI | Beş backend enum'u `backend/app/models/alert.py:17-22`; beş sütun `frontend/src/pages/AlertsPage.tsx:19-25`. |
| Frontend API hatasında veri kaynağını görünür biçimde açıklar | DOĞRULANDI, ÇELİŞKİLİ | Zorla kapalı API testinde “Demo verisi gösteriliyor — API'ye bağlanılamadı” şeridi görüldü; aynı ekranda statik “Sistem Aktif” ibaresi de kaldı. |

## 3. Bulgular

### Bölüm 1 — Veri sızıntısı

#### B1.1 — Test geleceği bütün grafik ve hesap özelliklerine sızıyor

- **Seviye:** KRİTİK
- **Yer:** `model/train.py:157-310`, bölme `model/train.py:365-379`
- **Sorun:** Grafik, merkezilikler, community, hesap bakiyeleri/oranları ve zamansal özetler 99.101 satırın tamamında hesaplandıktan sonra matris bölünüyor. Bir eğitim satırının feature değeri Kasım–Aralık test işlemlerinden etkileniyor. Temporal split yapılmış olması bu feature-level geleceğe bakışı düzeltmiyor; tüm performans rakamları metodolojik olarak geçersizdir.
- **Kanıt:** Ham CSV zaman sıralıydı: train 2024-01-01–2024-09-12, validation 2024-09-12–2024-11-06, test 2024-11-06–2024-12-30. Buna rağmen `build_graph(df)` ve bütün groupby hesapları split'ten önce çağrılıyor.
- **Öneri:** Split'i ham işlem tablosunda yapın; her satırın özelliklerini yalnız `timestamp < current_transaction.timestamp` geçmişinden üretin. Validation/test grafına düğüm ve kenarları kronolojik ekleyin. Efor: 3–5 gün + yeniden eğitim/değerlendirme.

#### B1.2 — Entity sızıntısı çok yüksek

- **Seviye:** YÜKSEK
- **Yer:** `model/train.py:365-414`, `model/artifacts/split_indices.json`
- **Sorun:** Testteki 2.187 benzersiz hesabın 2.000'i train'de de vardır (%91,45). Model aynı hesabın/ağın önceki örneklerini görerek ağ kimliğini ezberleyebilir; “yeni ağ yakalama” iddiası ölçülmüyor.
- **Kanıt:** Kaydedilmiş UUID split'leri ham veriye bağlanarak sender/receiver birleşimleri karşılaştırıldı.
- **Öneri:** Temporal sonuca ek olarak entity/network-disjoint bir holdout raporlayın; connected component veya grup bazlı split kullanın. Efor: 1–2 gün.

#### B1.3 — Split artefaktı sağlam kimlik kullanıyor fakat notu yanlış

- **Seviye:** DÜŞÜK
- **Yer:** `model/train.py:394-414`, `model/artifacts/split_indices.json`
- **Sorun:** Split konumsal indeks değil transaction UUID'si kaydediyor; bu doğru. Ancak artefakt notu “Stratified split” diyor, gerçek dış split zamansal dilimdir. Denetim ve tekrar üretimde yanlış varsayım yaratır.
- **Kanıt:** Üç listedeki değerler UUID ve uzunluklar 69.370/14.865/14.866; kod `id_column="id"` kullanıyor.
- **Öneri:** Notu gerçek split stratejisi, veri hash'i ve timestamp sınırlarıyla üretin. Efor: 1 saat.

#### B1.4 — `feature_baselines.json` tüm normal popülasyondan geliyor ve üretimi izlenemiyor

- **Seviye:** ORTA
- **Yer:** `model/artifacts/feature_baselines.json`, `backend/app/services/case_narrative.py:27-40`
- **Sorun:** Artefakt `population_size=97000` ile tüm normal veriyi, dolayısıyla test dönemini de içeriyor. Skorlamada değil anlatıda kullanıldığı için model metriğine doğrudan sızıntı değildir; fakat test vakasının “baseline'a göre” açıklaması geleceği bilir. Üreten kod bulunamadı.
- **Kanıt:** Kod tabanında dosya adına yalnız anlatı okuyucusu referans veriyor; oluşturucu yok.
- **Öneri:** Baseline'ı yalnız train geçmişinden, sürümlü üretim betiğiyle üretin. Efor: 0,5 gün.

#### B1.5 — Ablasyon, en önemli iki özelliğin ölçüme katkı vermediğini gösteriyor

- **Seviye:** YÜKSEK
- **Yer:** `model/train.py:32-61`; denetim ablasyon koşusu
- **Sorun:** Gain öneminde 1. olan `triangle_count` çıkarılınca AP arttı; 3. olan `fan_out_score` çıkarılınca AP değişmedi. Bu, önem grafiğinin açıklama olarak güvenilmez olduğunu ve güçlü yedeklilik/sızıntı olasılığını gösterir.
- **Kanıt:** Base AP 0.575425; `triangle_count` olmadan 0.579101; `channel_encoded` olmadan 0.565243; `fan_out_score` olmadan 0.575843. Gain sırası: triangle_count 3180,6; channel_encoded 712,0; fan_out_score 486,0.
- **Öneri:** Sızıntısız hattın ardından permutation/SHAP önemini entity-disjoint testte ve ablation ile raporlayın. Efor: 1 gün.

**Bölüm özdenetimi:** Bu bölümde 26 maddeden 24'ünü kanıtla doğruladım, 2'sini doğrulayamadım.

### Bölüm 2 — Model bütünlüğü

#### B2.1 — Eğitim ile canlı çıkarım aynı problemi hesaplamıyor

- **Seviye:** KRİTİK
- **Yer:** `model/train.py:157-310`; `backend/app/services/aml_engine.py:84-107`; `backend/app/services/graph_engine.py:94-223`
- **Sorun:** Eğitim bütün yıllık/global graf ve bütün hesap geçmişini kullanıyor; canlı servis Redis'ten 24 saatlik pencere alıp her işlemde grafı temizliyor. Eğitimde sender-only pandas std (`ddof=1`), canlıda iki yönlü hesap işlemleri ve NumPy std (`ddof=0`) var. Aynı işlem iki ortamda farklı feature vektörü alır; offline metrik canlı kalite kanıtı değildir.
- **Kanıt:** Eğitim `build_graph(df)`; canlı `get_all_recent()` + `update_graph()`; `update_graph()` içinde `graph.clear()`. Tutar normalizasyonu `model/train.py:248-253` ve `graph_engine.py:185-187` arasında farklıdır.
- **Öneri:** Tek, point-in-time doğru feature üreticisini eğitim ve servis için ortaklaştırın; golden-vector parity testi ekleyin. Efor: 4–7 gün.

#### B2.2 — Dokuz “rule-only” girdiden çoğu canlı sözlükten kayboluyor

- **Seviye:** KRİTİK
- **Yer:** `backend/app/services/graph_engine.py:123-223`; `backend/app/services/explainer.py:30-149`
- **Sorun:** Velocity, burst, baseline, new-counterparty ve historical-risk değerleri kısmen hesaplanıyor; fakat döndürülen feature dict'e konmuyor. KPN-105, 106 ve 107 gerçek özelliklerle hiçbir zaman tetiklenemiyor. `counterparty_alert_count` parametresi de sonuç sözlüğüne girmiyor.
- **Kanıt:** Test taraması: KPN-105=0, KPN-106=0, KPN-107=0. `RULE_ONLY_FEATURE_NAMES` içindeki alanlar `return` sözlüğünde yok.
- **Öneri:** Kural girdilerini ayrı, tipli bir `RuleContext` olarak üretin; her kural için pozitif/negatif unit test ekleyin. Efor: 1–2 gün.

#### B2.3 — KPN-108'in eşiği veri ölçeğinin dışında

- **Seviye:** YÜKSEK
- **Yer:** `backend/app/services/explainer.py:135-142`
- **Sorun:** KPN-108 `betweenness_centrality > 0.10` ister; eğitim verisinde maksimum 0.00858'dir. Kural testte ve demoda hiç tetiklenmez.
- **Kanıt:** 99.101 satırlık feature dağılımı maksimum 0.00857977; test tetik sayısı 0.
- **Öneri:** Eşiği sızıntısız train dağılımında percentile/iş gereksinimiyle kalibre edin veya ölçeği açıkça dönüştürün. Efor: 0,5 gün.

#### B2.4 — Model+kural hibrit kapısı sentetik fallback ile etkisizleştirilmiş

- **Seviye:** KRİTİK
- **Yer:** `backend/app/services/explainer.py:152-157`; `backend/app/services/aml_engine.py:127-149`
- **Sorun:** Hiç gerçek KPN kuralı tetiklenmezse ve model skor eşiğini aşarsa KPN-106 zorla ekleniyor. Dolayısıyla “hem model hem bağımsız kural” şartı fiilen yalnız model eşiğidir; üstelik KPN-106'nın kendi baseline/new-counterparty koşulu gerçekleşmemişken kullanıcıya gerçekleşmiş gibi sunulur.
- **Kanıt:** `if not triggered and risk_score >= threshold: triggered.append("KPN-106")` yolu.
- **Öneri:** Fallback'i kaldırın veya dürüstçe `MODEL_ONLY` neden kodu kullanın; alert politikasını ayrı ve testli hale getirin. Efor: 0,5 gün.

#### B2.5 — KPN katalog eşikleri API'de hep 0 dönüyor

- **Seviye:** YÜKSEK
- **Yer:** `backend/app/services/explainer.py:20-28`; `backend/app/api/routes/kpn.py:45-59`
- **Sorun:** Dokuz kural nesnesinin `threshold` alanı varsayılan 0,0 bırakılmış; gerçek eşikler evaluator fonksiyonlarının içine gömülü. `/kpn/rules` kullanıcıya her kural için 0 gösterir. KPN-103 açıklaması “≥%90” derken kod `station_score > 0.6` uygular.
- **Kanıt:** Denetim çıktısında KPN-101…999 `threshold_field 0.0`; gerçek kontroller `explainer.py:39-149` içinde.
- **Öneri:** Eşiği/operatörü/özellikleri tek deklaratif kural tanımında tutun; endpoint ve evaluator aynı nesneden okusun. Efor: 1 gün.

#### B2.6 — KPN-102 seçici değildir

- **Seviye:** YÜKSEK
- **Yer:** `backend/app/services/explainer.py:54-66`
- **Sorun:** `star_topology_score > .4 OR fan_in_score > .5` testi 14.866 test satırının 14.724'ünde (%99,04), 14.565 normal satırın tamamında tetiklenmiştir. Model kapısı FP'leri şimdilik engelliyor; kural bağımsız doğrulama sağlamıyor.
- **Kanıt:** Test kural taraması: all=14.724, fraud=159, normal=14.565.
- **Öneri:** Kuralı hesap/ağ olayı seviyesinde kalibre edin; test normal popülasyonunda precision/coverage raporlayın. Efor: 1 gün.

#### B2.7 — Özellik sırası bugün eşleşiyor, fakat korunmuyor

- **Seviye:** ORTA
- **Yer:** `model/artifacts/feature_names.json`; `backend/app/services/ml_engine.py:41-75`
- **Sorun:** 25 isim ve sıra şu an birebir aynı, model de 25 sütun bekliyor. Ancak XGBoost artefaktında `feature_names=None`; servis başarılı model yüklemesinde artefakt listesini doğrulamaz. Kod listesi değişirse yanlış sırayı hata vermeden skorlar.
- **Kanıt:** Booster `num_features=25`; JSON ve kod listesi eşit; gömülü feature adı yok.
- **Öneri:** DMatrix/DataFrame'e isim verin, model metadata'sına şema hash'i yazın ve başlangıçta tam eşitliği assert edin. Efor: 0,5 gün.

#### B2.8 — Eğitim/değerlendirme deterministik değil

- **Seviye:** YÜKSEK
- **Yer:** `backend/app/services/graph_engine.py:230-249`
- **Sorun:** Yaklaşık betweenness `k=200` ile fakat `seed` olmadan hesaplanıyor. Aynı artefakt/veriyle iki `evaluate.py` koşusu farklı feature'lar ve metrikler üretti. Bildirilen rakamlar tekrar üretilebilir değildir.
- **Kanıt:** Koşu 1 AP/ROC=0.5741/0.9062; koşu 2=0.5726/0.9077. Split, SMOTE, CV, XGBoost ve Louvain seed'li; ayrışan seedsiz yol betweenness'tir.
- **Öneri:** NetworkX çağrısına seed verin; bütün RNG durumunu manifest'e kaydedin ve determinism testi ekleyin. Efor: 1–2 saat.

#### B2.9 — Eşik 0.75'in seçim gerekçesi kanıtlanamıyor

- **Seviye:** YÜKSEK
- **Yer:** `backend/app/core/config.py:57-61`; `model/evaluate.py:45-46`
- **Sorun:** Ayrı validation üzerinde business-cost/precision-recall hedefiyle eşik seçen kod veya kayıt yok. Evaluator yalnız sabit 0.75/0.85/0.95'i testte raporluyor. Teste bakılarak seçilip seçilmediği doğrulanamadı.
- **Kanıt:** Kod tabanında `0.75` için gerekçe veya threshold-search bulunmadı; üç eşikte de aynı confusion matrix çıkması model skorlarının keskin doygunluğunu gösteriyor.
- **Öneri:** Eşiği validation'da önceden tanımlı maliyet/recall kısıtıyla seçip kilitleyin; testte yalnız bir kez ölçün. Efor: 0,5 gün.

**Bölüm özdenetimi:** Bu bölümde 32 maddeden 30'unu kanıtla doğruladım, 2'sini doğrulayamadım.

### Bölüm 3 — Metrikler ve değerlendirme

#### B3.1 — Yayınlanan metrikler yeniden üretilemiyor ve tek bir “doğru” sayı yok

- **Seviye:** KRİTİK
- **Yer:** `model/evaluate.py:35-184`; `model/artifacts/metrics.json`
- **Sorun:** Kullanıcıya bildirilen değerler, commit edilmiş JSON ve yeniden hesaplanan değerler üç farklı seri. Değerlendirme ayrıca nondeterministiktir. Jüriye sunulabilecek izlenebilir bir model kartı yoktur.
- **Kanıt:** Bildirilen AP 0.6309; commit 0.6674; koşular 0.5741/0.5726. Bildirilen ROC 0.9139; commit 0.9187; koşular 0.9062/0.9077.
- **Öneri:** Sızıntı/parite düzeltildikten sonra sabit çevrede yeniden eğitin; immutable evaluation manifest ve CI doğrulaması üretin. Efor: düzeltmeler hariç 1 gün.

#### B3.2 — `evaluate.py` commit edilmiş metriği yerinde değiştiriyor

- **Seviye:** ORTA
- **Yer:** `model/evaluate.py:139-184`
- **Sorun:** Salt-okunur değerlendirme beklenirken `metrics.json` güncelleniyor; her koşu working tree'yi ve sunulan rakamı değiştiriyor. Öte yandan metrik/curve değerleri hardcoded değildir.
- **Kanıt:** Denetim koşusundan sonra JSON 912 satıra ve yeni AP/ROC'ye değişti; denetim sonunda özgün dosya geri yüklendi. ROC/PR eğrileri sklearn çıktısından 200 noktaya örnekleniyor: `evaluate.py:47-57`.
- **Öneri:** Çıktıyı ayrı, timestamp/hash'li dosyaya yazın; `--write` açıkça istenmedikçe artefaktı değiştirmeyin. Efor: 2 saat.

#### B3.3 — “Önce/sonra” karşılaştırması elmayla armudu karşılaştırıyor

- **Seviye:** YÜKSEK
- **Yer:** `model/artifacts/metrics_leaked.json`; `frontend/src/pages/Analytics.tsx:264-300`
- **Sorun:** Sızıntılı ölçümün değerlendirme seti 17.293 örnek ve %16,34 pozitif; düzeltilmiş set 14.866 ve %2,02 pozitif. UI bunu aynı mimarinin metodoloji öncesi/sonrası gibi yan yana gösteriyor; farkın ne kadarı popülasyondan bilinmiyor.
- **Kanıt:** Leaked: AP .9911, ROC .9965, TP2663/FP6/FN163/TN14461. Güncel: AP .5726, ROC .9077, TP154/FP0/FN147/TN14565.
- **Öneri:** Aynı immutable test UUID'leri ve aynı eşikte iki pipeline'ı ölçün; değilse karşılaştırmayı kaldırın. Efor: 0,5–1 gün.

#### B3.4 — Analytics ekranı birbiriyle çelişen, eski rakamlar gösteriyor

- **Seviye:** YÜKSEK
- **Yer:** `frontend/src/pages/Analytics.tsx:42-75`
- **Sorun:** Dinamik kaynak satırı örnek sayısı, pozitif oranı ve SMOTE bilgisini doğru gösterebilirken üst rozet `ROC-AUC 0.9966` ve “99.101 Eğitim Örneği” değerini sabit yazıyor. Bu sızıntılı eski ROC'dur ve test metriği bağlamıyla karışır.
- **Kanıt:** Aynı ekranda dinamik `/analytics/model-metrics` kullanımı ve sabit JSX değerleri birlikte mevcut.
- **Öneri:** Tüm metrikleri tek API/model-card kaynağından alın; evaluation-set etiketini her sayının yanında gösterin. Efor: 0,5 gün.

#### B3.5 — Sıfır FP gerçek, fakat sonucu model kalitesinden çok aşırı temkinlilik taşıyor

- **Seviye:** ORTA
- **Yer:** `model/evaluate.py:73-102`; denetim confusion matrix'i
- **Sorun:** Precision 1,0 ve FP=0 doğru; aynı anda dolandırıcılıkların %48,84'ü kaçırılıyor. Money-mule recall %9,73'tür. “Sıfır yanlış alarm” tek başına başarı olarak sunulursa operasyonel maliyet gizlenir.
- **Kanıt:** TP154, FP0, TN14565, FN147; 0.75, 0.85 ve 0.95'te aynı sonuç.
- **Öneri:** Precision-recall eğrisi, tipoloji recall ve beklenen kaçırma maliyetini birlikte sunun. Efor: 0,5 gün.

#### B3.6 — Tipoloji başarısı aşırı dengesiz

- **Seviye:** YÜKSEK
- **Yer:** test etiketi `fraud_type`; denetim tipoloji hesabı
- **Sorun:** Smurfing/star tam yakalanırken money mule ve station büyük ölçüde kaçıyor. Tek toplam recall ürün kapsamasını yanlış temsil ediyor.
- **Kanıt:** smurfing 47/47; star 85/85; money_mule 11/113; station_account 11/56.
- **Öneri:** Her tipoloji için asgari recall kabul kriteri belirleyin; özellik ve örnekleme tasarımını zayıf sınıflara göre düzeltin. Efor: 2–4 gün.

**Bölüm özdenetimi:** Bu bölümde 19 maddeden 18'ini kanıtla doğruladım, 1'ini doğrulayamadım.

### Bölüm 4 — Backend

#### B4.1 — Vaka dosyası gelen yönlü alert'leri kaçırıyor

- **Seviye:** YÜKSEK
- **Yer:** `backend/app/api/routes/cases.py:325-370`
- **Sorun:** Vaka alert sorgusu yalnız `Transaction.sender_iban == account_id` kullanır. Hesabın receiver olduğu şüpheli işlemler/timeline grafikte bulunurken alert listesi, open count, max risk ve KPN özeti dışında kalabilir.
- **Kanıt:** Demo ana hesabı 10'dan fazla işlem bacağına katıldığı halde vaka yanıtında yalnız 1 alert/open alert döndü.
- **Öneri:** Sender OR receiver üzerinden vaka kapsamını tanımlayın; aynı kapsamı alert, timeline ve özetlerde ortak kullanın. Efor: 0,5 gün.

#### B4.2 — Vaka KPN özeti yalnız birincil kodu taşır

- **Seviye:** ORTA
- **Yer:** `backend/app/api/routes/cases.py:351-370`; `backend/app/models/alert.py:26-54`
- **Sorun:** Analiz bir işlem için çok kural döndürse de Alert yalnız tek `kpn_code` saklıyor. Demoda gerçek kurallar tetiklenmesine rağmen vaka dosyasında yalnız KPN-999 görülebilir.
- **Kanıt:** Demo transaction kural dağılımı 101/102/103/104/108/999 iken 16 Alert'in tamamının primary kodu KPN-999.
- **Öneri:** Alert–Rule ilişki tablosu veya JSON kural listesi saklayın; primary nedeni ayrıca tutun. Efor: 1 gün + migration.

#### B4.3 — Vaka endpoint'i küçük demoda hızlı ve N+1 alert sorgusu yok

- **Seviye:** DÜŞÜK (olumlu doğrulama)
- **Yer:** `backend/app/api/routes/cases.py:306-449`
- **Sorun:** Alert başına sorgu gözlenmedi. Hop genişledikçe hesap/işlem sorguları artıyor; büyük ağ yük testi yapılmadığı için ölçek sonucu bilinmiyor.
- **Kanıt:** İzole demo DB doğrudan çağrı: hop1 8 sorgu/8,48 ms; hop2 9/5,97 ms; hop3 10/6,28 ms.
- **Öneri:** 100k+ satır PostgreSQL entegrasyon testi ve p95 ölçümü ekleyin. Efor: 1 gün.

#### B4.4 — Graf cache geçersiz kılma fonksiyonu kullanılmıyor

- **Seviye:** ORTA
- **Yer:** `backend/app/services/account_graph.py:28-30,163-189`
- **Sorun:** TTL 30 saniye ve `invalidate_account_graph()` tanımlı; çağıran yok. Yeni işlem sonrası vaka grafı demo sırasında 30 saniyeye kadar bayat kalabilir.
- **Kanıt:** Kod tabanı çağrı aramasında yalnız fonksiyon tanımı bulundu.
- **Öneri:** Transaction commit sonrası iki uç hesap için cache invalidation çağırın. Efor: 2 saat.

#### B4.5 — Graf her işlemde baştan kuruluyor; Redis yolu ölçeklenmez

- **Seviye:** YÜKSEK
- **Yer:** `backend/app/services/graph_engine.py:94-100`; `backend/app/services/sliding_window.py:139-169`
- **Sorun:** Her analiz `graph.clear()` ile tüm 24 saatlik grafı ve merkezilikleri yeniden hesaplıyor. Redis'te `KEYS` ve hesap başına ardışık `zrange` kullanılıyor. Büyük üretim penceresinde event loop ve Redis bloklanır.
- **Kanıt:** `aml_engine.py:84-107` her işlemde bu yolu çağırır.
- **Öneri:** Incremental graph state, `SCAN`, pipeline/bulk read ve arka plan snapshot kullanın. Efor: 3–5 gün.

#### B4.6 — Model hatası sessizce heuristic skora dönüşüyor

- **Seviye:** KRİTİK
- **Yer:** `backend/app/services/ml_engine.py:45-99`; `backend/app/main.py:94-105`
- **Sorun:** Model yükleme veya inference hatasında servis kapanmak/alert vermek yerine heuristic skor üretir. Kullanıcı aynı alanı “model risk skoru” sanır; model bütünlüğü görünmez şekilde kaybolur.
- **Kanıt:** Her iki exception yolunda `_fallback_predict`; health endpoint'i gerçek fallback nedenini/model hash'ini sunmuyor.
- **Öneri:** Production'da fail-closed veya açık degraded-mode alanı/metric/alarm; her yanıtta model version/mode. Efor: 0,5–1 gün.

#### B4.7 — Model/SHAP başlangıçta bir kez yükleniyor ve tekil tahmin hızlı

- **Seviye:** DÜŞÜK (olumlu doğrulama)
- **Yer:** `backend/app/main.py:26-40`; `backend/app/services/ml_engine.py:132-133`
- **Sorun:** Her istekte yükleme yok. Ancak senkron predict/SHAP async request yolunda çalışıyor; yoğun eşzamanlılık testi yapılmadı.
- **Kanıt:** Model yükleme 1.055 ms; SHAP explainer init 502,6 ms; 100 çağrıda ortalama predict 0,209 ms, SHAP 0,401 ms.
- **Öneri:** Startup singleton'ı koruyun; concurrency/load testi ve gerekirse threadpool sınırı ekleyin. Efor: 0,5 gün.

#### B4.8 — SQLite foreign key'leri fiilen kapalı

- **Seviye:** YÜKSEK
- **Yer:** `backend/app/core/database.py:17-21`; model ForeignKey tanımları
- **Sorun:** Şemada FK var fakat SQLite bağlantısında `PRAGMA foreign_keys=ON` kurulmamış. SQLite varsayılanı kapalı olduğundan yetim kayıtlar engellenmez.
- **Kanıt:** `PRAGMA foreign_keys` sonucu 0. Mevcut kök DB'de alert→transaction ve case→account yetimi bugün 0; bu yalnız mevcut anlık durumdur.
- **Öneri:** SQLAlchemy connect event'inde pragma açın ve cascade/constraint entegrasyon testi ekleyin. Efor: 2 saat.

#### B4.9 — Gerekli index'ler var; idempotency yok

- **Seviye:** ORTA
- **Yer:** `backend/app/models/transaction.py:26-42`; `alert.py:31-49`; `case.py:75-83`; `backend/app/api/routes/transactions.py:53-72`
- **Sorun:** İstenen sender, receiver, timestamp, transaction_id, status ve account_id index'leri şemada/SQLite'ta mevcut. Ancak analiz endpoint'i her POST'ta yeni UUID üretir; kaynak event ID/unique constraint yok, retry aynı finansal işlemi iki kez kaydedebilir ve iki alert üretebilir.
- **Kanıt:** POST gövdesinde idempotency anahtarı yok; route `uuid4()` oluşturuyor.
- **Öneri:** Kaynak transaction ID + unique constraint ve idempotent response ekleyin. Efor: 1 gün.

#### B4.10 — Alert sayfalaması toplamı UI'da gizleniyor

- **Seviye:** YÜKSEK
- **Yer:** `backend/app/api/routes/alerts.py:69-125`; `frontend/src/pages/AlertsPage.tsx:69-87`
- **Sorun:** Backend pagination/filtre sağlıyor; frontend yalnız ilk 50'yi alıyor ve toplam rozetini `alerts.length` ile gösteriyor. 51. alert'ten itibaren kayıtlar görünmez ve sayaç kaybı açıklamaz.
- **Kanıt:** Request `size: 50`; response `total` kullanılmıyor.
- **Öneri:** Server total gösterin; pagination/infinite query ekleyin. Efor: 0,5–1 gün.

#### B4.11 — Hata yutma demo/simülasyon eksiklerini gizleyebilir

- **Seviye:** ORTA
- **Yer:** `backend/app/api/routes/demo.py:157-170`; `simulation/scenarios/demo_scenario.py:76-86`; `backend/app/api/routes/simulation.py:148-181`
- **Sorun:** Analiz exception'ı risk 0 sonucuna çevriliyor. Log var, fakat web demo final özeti failure count sunmuyor; simulation ortalaması başarısızlar dahil tüm işlem sayısına bölünüyor.
- **Kanıt:** Üç catch yolu ve final response alanları incelendi. Çıplak `except: pass` yalnız Redis disconnect'te `sliding_window.py:53-54` bulundu.
- **Öneri:** `failed_count`, işlem kimlikleri ve degraded durumunu response/UI'da gösterin; demo başarısızsa finali başarısız sayın. Efor: 0,5 gün.

#### B4.12 — Frontend fallback KPN kataloğu backend'den ayrışmış

- **Seviye:** ORTA
- **Yer:** `frontend/src/lib/kpnData.ts:10-65`; `backend/app/services/explainer.py:30-149`
- **Sorun:** API kapalıyken farklı açıklamalar/eşik anlamları gösteriliyor. Örneğin KPN-101 frontend'de günlük ortalama hacim, backend'de gece oranı+tutar; KPN-103 metni %90 derken yürütme .6.
- **Kanıt:** İki katalog satır satır karşılaştırıldı. Backend endpoint tek kaynak `_ALL_RULES` kullanıyor fakat kendi threshold alanı da hatalıdır.
- **Öneri:** Katalogu build-time ortak şemadan üretin; fallback versiyonunu API şema hash'iyle doğrulayın. Efor: 0,5 gün.

**Bölüm özdenetimi:** Bu bölümde 34 maddeden 30'unu kanıtla doğruladım, 4'ünü doğrulayamadım.

### Bölüm 5 — Frontend

#### B5.1 — Temiz klon frontend'i derleyemez

- **Seviye:** KRİTİK
- **Yer:** `.gitignore:13`; `frontend/src/lib/`
- **Sorun:** Genel `lib/` ignore kuralı `frontend/src/lib/adapters.ts`, `emptyViews.ts`, `fetchWithFallback.ts`, `riskPalette.ts`, `useKpnRules.ts` dosyalarını da ignore ediyor. Uygulama bunları import ediyor fakat Git izlemiyor; mevcut makinede build geçse de sunum makinesi/temiz klon başarısız olur.
- **Kanıt:** `git status --ignored` bu beş dosyayı `!!` gösterdi; `git ls-files` içinde yoklar.
- **Öneri:** Ignore desenini köke/istenen dizine daraltın, dosyaları commit edin ve temiz klon CI build'i çalıştırın. Efor: 15–30 dk.

#### B5.2 — API-kapalı fallback görünür, fakat “Sistem Aktif” ile çelişiyor

- **Seviye:** YÜKSEK
- **Yer:** `frontend/src/lib/fetchWithFallback.ts:39-74`; `dataSourceStore.ts:12-46`; Dashboard üst şeridi
- **Sorun:** Fallback banner doğru şekilde demo verisi gösterildiğini bildiriyor ve 404/boş yanıtı bağlantı hatasından ayırıyor. Ancak API zorla erişilemezken ekranda aynı anda “Sistem Aktif” sabit ibaresi görülüyor; jüri canlılık durumunu yanlış anlar.
- **Kanıt:** `VITE_API_URL=http://127.0.0.1:65534` ile tarayıcı testi: görünür hata/fallback şeridi + mock veri + “Sistem Aktif”.
- **Öneri:** Sistem durumunu health query'den türetin; fallback'te “Demo/Offline” olarak değiştirin. Efor: 2 saat.

#### B5.3 — Vaka ekranının temel durum ve erişilebilirlik yolları doğru

- **Seviye:** DÜŞÜK (olumlu doğrulama)
- **Yer:** `frontend/src/pages/CaseDetail.tsx:52-177,330-407,477-520`
- **Sorun:** Loading skeleton, hata+retry, boş graph/timeline/SHAP mesajları, pozitif/negatif SHAP yön metni ve PATCH hata mesajı vardır. Karar mutation hatasında form sessizce kaybolmaz.
- **Kanıt:** İlgili koşullu render ve mutation `onError` yolları incelendi.
- **Öneri:** Bu davranışları component testleriyle kilitleyin. Efor: 0,5 gün.

#### B5.4 — Hop cache anahtarı ve zaman filtresi doğru; seçim grafı yeniden başlatıyor

- **Seviye:** ORTA
- **Yer:** `frontend/src/pages/CaseDetail.tsx:103-138`; `frontend/src/components/NetworkGraph.tsx:64-224`
- **Sorun:** Hop queryKey'e dahildir; slider gerçek min/max yaştan türetilir ve opacity ile filtreler, dolayısıyla slider her adımda tam redraw yapmaz. Ancak D3 çizim efekti `selectedId` değişimine bağlıdır; düğüm seçmek grafı temizleyip force simulation'ı yeniden başlatır ve düğümler zıplar.
- **Kanıt:** Ana çizim efekti `selectAll("*").remove()` içerir; selection dependency'dir. Slider ayrı opacity efektindedir.
- **Öneri:** Selection stilini ayrı effect/state ile uygulayın; graph layout'u yalnız veri/hop değişince kurun. Efor: 0,5 gün.

#### B5.5 — Büyük graf için SVG sınırı yok

- **Seviye:** ORTA
- **Yer:** `frontend/src/components/NetworkGraph.tsx`
- **Sorun:** Etiketler 14 px ve küçük demo için okunabilir; fakat 500+ düğümde Canvas/WebGL geçişi veya düğüm limiti yok. Büyük grafın davranışı çalıştırılarak doğrulanamadı.
- **Kanıt:** Bileşen yalnız SVG/D3 elemanları üretir; eşik bulunmadı.
- **Öneri:** Node/edge cap, progressive disclosure ve Canvas yolu ekleyin. Efor: 2–4 gün.

#### B5.6 — Tipler mevcut örnek yanıtlarla uyumlu ve kaçış cast'i yok

- **Seviye:** DÜŞÜK (olumlu doğrulama)
- **Yer:** `frontend/src/types/api.ts`; backend response modelleri
- **Sorun:** `AlertRead`, `CaseDetailResponse` ve graf alanları karşılaştırıldığında uyumlu. `as unknown as`, `as any`, `@ts-ignore`, `@ts-expect-error` sayısı 0. Bu güven yalnız compile-time; API contract testi yoktur.
- **Kanıt:** Arama sonucu 0; `tsc --noEmit` build içinde hatasız geçti.
- **Öneri:** OpenAPI'den tip üretimi veya contract test ekleyin. Efor: 1 gün.

#### B5.7 — Risk renk sistemi merkezi; build paketi aşırı büyük

- **Seviye:** ORTA
- **Yer:** `frontend/src/lib/riskPalette.ts:18-38`; `frontend/src/assets/logo.svg`; build çıktısı
- **Sorun:** TS/TSX içinde `index.css` dışında hardcoded hex sayısı 0; frontend eşikleri .85/.60/.30 backend ile aynı, KPN badge nötr ve severity badge renk+metin taşır. Buna karşılık 11 MB `logo.svg` gömülü bitmap içerir ve JS chunk 897 KB'dir; ilk yükleme/demo ağı risklidir.
- **Kanıt:** Build: JS 897,41 KB (gzip 267,42), CSS 29,83 KB, logo 11.035 KB (gzip 8.166); Vite >500 KB uyarısı.
- **Öneri:** Logoyu optimize WebP/AVIF/SVG'ye çevirin; route/code splitting uygulayın. Efor: 0,5 gün.

#### B5.8 — Kanban tüm statüleri içeriyor fakat 50 kayıt sonrası kayıp görünmez

- **Seviye:** YÜKSEK
- **Yer:** `frontend/src/pages/AlertsPage.tsx:19-25,69-107`
- **Sorun:** Tüm beş statü sütunu ve iki/ beş kolon responsive düzen vardır. Fakat toplam sayaç yalnız yüklenen ilk 50 elemanı sayar; pagination yoktur.
- **Kanıt:** `size: 50`, sayaç `alerts.length`, `response.total` kullanılmıyor; layout `grid-cols-2 lg:grid-cols-5`.
- **Öneri:** B4.10 ile birlikte server total/pagination düzeltmesi. Efor: 0,5–1 gün.

#### B5.9 — Ölü ve erişilemez sunum kodu eski iddialar taşıyor

- **Seviye:** ORTA
- **Yer:** `frontend/src/components/PresentationPanel.tsx:12-62`; `AlertModal` ve `AlertsPage.tsx:46-64,139-143`
- **Sorun:** `PresentationPanel.tsx` hiçbir yerden import edilmiyor ve ROC .9966/35 özellik gibi eski iddialar içeriyor. `AlertModal` import edilse de `activeAlert` hiçbir zaman non-null yapılmadığı için açılamıyor.
- **Kanıt:** Import referans taraması ve state setter yolları.
- **Öneri:** Ölü kodu kaldırın veya route/etkileşimi testle bağlayın; stale sayıların tek kaynağa bağlandığından emin olun. Efor: 0,5 gün.

**Bölüm özdenetimi:** Bu bölümde 31 maddeden 28'ini kanıtla doğruladım, 3'ünü doğrulayamadım.

### Bölüm 6 — Demo senaryosu

#### B6.1 — Demo çıktısı bildirilen sayılarla uyuşmuyor

- **Seviye:** KRİTİK
- **Yer:** `backend/app/api/routes/demo.py:175-365`; `backend/app/services/aml_engine.py:133-149`
- **Sorun:** 16 işlem/16 alert ve 13,16 saniye ölçüldü; 79 alert ve ~30 saniye iddiaları yanlış. Mimari bir transaction için tek Alert eklediğinden 16 işlemden 79 Alert üretilemez.
- **Kanıt:** İzole bellek DB'sinde gerçek sleep'lerle tam koşu; 16 transaction, 16 alert, 0 analiz hatası.
- **Öneri:** Sunum metnini gerçek çıktıya düzeltin veya “79” başka bir kavramsa adını ve hesap yolunu açıkça tanımlayın. Efor: 1–2 saat.

#### B6.2 — Demo tüm alert'leri KPN-999'a indirger

- **Seviye:** YÜKSEK
- **Yer:** `backend/app/api/routes/demo.py`; `explainer.py:145-149`; Alert persist yolu
- **Sorun:** Her skor .95 üstünde olduğundan her Alert primary KPN-999'dur. Kural çeşitliliği işlem yanıtlarında var ama vaka/alert tablosunda görünmez; jüri dokuz kural yerine tek kural görür.
- **Kanıt:** Transaction tetikleri: KPN-101=7, 102=1, 103=6, 104=10, 108=2, 999=16; Alert primary dağılımı KPN-999=16. KPN-105/106/107=0.
- **Öneri:** Tüm tetikleri saklayın/gösterin; 999'u primary seçmek yerine açıklanabilir gerçek kuralı önceliklendirin. Efor: 1 gün.

#### B6.3 — Demo süresinin %98,8'i yapay bekleme

- **Seviye:** ORTA
- **Yer:** `backend/app/api/routes/demo.py:198,202,236,262,326,349,362`
- **Sorun:** Gerçek işlem yaklaşık 0,16 sn; toplam 13,0 sn sleep vardır. “30 saniyede analiz” anlatısı gerçek işlem süresini temsil etmez.
- **Kanıt:** Sleep toplamı 13,0 sn; wall-clock 13,160 sn.
- **Öneri:** UI anlatı gecikmesini “sunum animasyonu” olarak etiketleyin; teknik latency'yi ayrıca ölçün. Efor: 1 saat.

#### B6.4 — Demo deterministik fakat eşiklere özel kurgulanmış

- **Seviye:** YÜKSEK
- **Yer:** `backend/app/api/routes/demo.py:43-48,185-365`
- **Sorun:** İki sleep'siz izole koşu aynı signature/hash'i verdi; random yoktur. Ancak tutarlar, gece saati, 15 dakikalık zincir ve Ahmet'in out-degree'ini 1 tutma yorumu kural eşiklerini geçmek için açıkça tasarlanmıştır. Bu genel veri başarısı kanıtı değildir.
- **Kanıt:** İki imza SHA-256 `5d9e250d…`; tüm 16 skor >.95. Kod yorumu star eşiği için out-degree kısıtını açıklar.
- **Öneri:** Demoyu “deterministik sentetik walkthrough” diye adlandırın; ikinci, kurallara göre elle ayarlanmamış holdout senaryosu gösterin. Efor: 1 gün.

#### B6.5 — İki farklı demo uygulanımı birbirini çürütüyor

- **Seviye:** YÜKSEK
- **Yer:** `simulation/scenarios/demo_scenario.py:76-160,234-236`; `README.md:109-118`
- **Sorun:** README'nin çalıştırdığı standalone senaryo 10 işlem kurguluyor, yalnız son ikisini analiz ediyor ve ROC .9966/AP .9913 gibi eski sızıntılı sayıları hardcode ediyor. Web demo ise 16 işlemdir. Sunum komutuna göre farklı hikâye çıkar.
- **Kanıt:** İki kod yolu ve README komutu karşılaştırıldı.
- **Öneri:** Tek canonical demo entrypoint bırakın; metrikleri runtime model-card'dan alın. Efor: 0,5–1 gün.

#### B6.6 — Demo commit ediyor; final alert sayısı yine eksik raporlanıyor

- **Seviye:** ORTA
- **Yer:** `backend/app/api/routes/demo.py:175-181,351-359`
- **Sorun:** Her analiz sonrası DB commit gerçekten vardır. Ancak final websocket özeti yalnız night+exit alert'lerini sayıp en az 1'e zorlar; DB'deki toplam 16'yı raporlamaz.
- **Kanıt:** Commit ve `alert_count=max(..., 1)` yolu.
- **Öneri:** DB'den gerçek senaryo alert toplamını ve failure count'u sorgulayıp dönün. Efor: 2 saat.

**Bölüm özdenetimi:** Bu bölümde 10 maddeden 10'unu kanıtla doğruladım, 0'ını doğrulayamadım.

### Bölüm 7 — Güvenlik ve gizlilik

#### B7.1 — Kimlik doğrulama/yetkilendirme yok

- **Seviye:** KRİTİK (üretim), ORTA (kapalı prototip)
- **Yer:** `backend/app/main.py` ve tüm `backend/app/api/routes/`
- **Sorun:** Alert, vaka, hesap ve karar mutation endpoint'leri auth dependency içermiyor. Ağa erişen herkes finansal ağ verisini okuyabilir ve analist kararını değiştirebilir.
- **Kanıt:** Router/dependency taramasında OAuth/JWT/API-key/session doğrulaması bulunmadı.
- **Öneri:** En azından reverse-proxy auth + rol bazlı analyst/admin yetkisi; production'da zorunlu. Efor: 2–4 gün.

#### B7.2 — CORS varsayılanı dar, fakat production secret varsayımları güvensiz

- **Seviye:** YÜKSEK
- **Yer:** `backend/app/core/config.py:22-33,80-85`; `docker-compose.yml:8-11,45-51`
- **Sorun:** `allow_origins=["*"]` yok; localhost varsayılanı ve websocket origin kontrolü olumlu. Buna karşılık PostgreSQL kullanıcı/parola `kapan/kapan_secret` kod ve compose içinde varsayılan; production environment override edilmezse tahmin edilebilir credential kullanılır.
- **Kanıt:** Ayar varsayımları ve compose env satırları.
- **Öneri:** Production'da eksik secret ile startup'ı durdurun; secrets manager/CI secret kullanın. Efor: 0,5 gün.

#### B7.3 — Veritabanları ignore edilmiş görünmesine rağmen Git'te izleniyor

- **Seviye:** KRİTİK
- **Yer:** `.gitignore:37-45`; `kapan_dev.db`, `backend/kapan_dev.db`
- **Sorun:** `*.db` ignore kuralı var ama iki DB önceden commit edilmiş ve Git geçmişinde bulunuyor. İçlerinde IBAN, hesap ve işlem kayıtları vardır. Demo/sentetik bile olsa finansal veri olarak yanlış paylaşım ve gizlilik algısı yaratır; gerçek veriyle yer değiştirmesi halinde ciddi ihlaldir. Düz `.env` de ignore edilmiyor; yalnız `.env.local` desenleri var.
- **Kanıt:** Her iki DB `git ls-files` ve geçmişte mevcut; kök DB'de 15 hesap/10 işlem/4 alert görüldü.
- **Öneri:** DB'leri tracking'den çıkarın, sentetik seed kullanın; geçmişte gerçek veri varsa history rewrite ve incident prosedürü uygulayın. `.env` desenini ekleyin. Efor: 0,5 gün; history temizliği koordinasyonlu.

#### B7.4 — Log yolları tam finansal kimlik taşıyabilir

- **Seviye:** YÜKSEK
- **Yer:** `backend/app/api/routes/demo.py:157-170`; model `__repr__`/exception bağlamları; `README.md:178`
- **Sorun:** Normal AML logları çoğunlukla transaction UUID/KPN kullanıyor; fakat demo exception'ı sender/receiver IBAN bağlamıyla loglanabilir. README de log maskelemenin henüz yapılmadığını söylüyor. Merkezi log sistemine tam IBAN düşebilir.
- **Kanıt:** Exception formatı ve maskeleme fonksiyonu bulunmaması.
- **Öneri:** IBAN'ı son 4 hane/hash ile maskeleyin; structured logging redaction testi ekleyin. Efor: 0,5 gün.

#### B7.5 — Hata cevaplarında sınırlı iç bilgi sızıntısı var

- **Seviye:** DÜŞÜK
- **Yer:** `backend/app/api/routes/analytics.py:241-249`; FastAPI varsayılan hata yolu
- **Sorun:** DEBUG kapalıyken stack trace istemciye dönmüyor. Ancak eksik metrik artefaktı hatası yerel dosya yolunu detail içinde açıklayabiliyor.
- **Kanıt:** Route'un `HTTPException.detail` metni incelendi.
- **Öneri:** İstemciye sabit hata kodu, ayrıntıyı yalnız server loguna verin. Efor: 1 saat.

**Bölüm özdenetimi:** Bu bölümde 6 maddeden 5'ini kanıtla doğruladım, 1'ini doğrulayamadım.

### Bölüm 8 — Test, dokümantasyon, tekrarlanabilirlik

#### B8.1 — Çalışan test yok

- **Seviye:** KRİTİK
- **Yer:** `backend/tests/conftest.py`; test komutu
- **Sorun:** Fixture dosyası var fakat test fonksiyonu yok. Özellik hesaplama, model parity, KPN, API schema, demo ve auth yolları regressions'a tamamen açık.
- **Kanıt:** `pytest`: “no tests ran in 0.22s”. Coverage ölçülemedi; fiili otomatik test kapsamı %0 kabul edilmelidir.
- **Öneri:** Öncelik: (1) point-in-time feature/parity, (2) her KPN pozitif-negatif, (3) model artefakt/şema, (4) alert/idempotency/case kapsamı, (5) demo snapshot, (6) frontend contract/fallback. Efor: ilk güvenlik ağı 3–5 gün.

#### B8.2 — README ile çalışan sistem ayrışmış

- **Seviye:** YÜKSEK
- **Yer:** `README.md:11-21,80-170`
- **Sorun:** README olmayan `backend/.env.example` dosyasını kopyalatıyor; eski/sızıntılı metrik ve KPN-01…10 kataloğunu anlatıyor; canonical olmayan standalone demoyu çalıştırıyor. `cd backend` sonrası verilen bazı kök-relative komutlar da olduğu gibi izlenirse yanlış çalışma dizinindedir.
- **Kanıt:** Dosya yokluğu ve gerçek KPN 101…108/999 koduyla karşılaştırma.
- **Öneri:** Temiz makinede birebir smoke-test edilen tek quickstart yazın; CI bunu çalıştırsın. Efor: 0,5–1 gün.

#### B8.3 — Bağımlılıklar büyük ölçüde sabitlenmiş, migration ve model provenance yok

- **Seviye:** YÜKSEK
- **Yer:** `backend/requirements.txt`; `frontend/package-lock.json`; model artefaktları; DB startup
- **Sorun:** Python sürümleri exact pin'li ve package-lock mevcut. Fakat Alembic paketi olmasına rağmen migration dizini/config'i yok; tablolar `create_all` ile kuruluyor. Modelde kod commit'i, veri hash'i, feature şema hash'i, train zamanı ve ortam manifest'i yok.
- **Kanıt:** Migration dosyası bulunmadı; `metrics.json` yalnız metrik/hyperparametre taşır ve `trained_at` UI'da dosya mtime'ından türetilir.
- **Öneri:** Alembic baseline; MLflow-benzeri manifest veya basit JSON model card + Git SHA/data hash. Efor: 1–2 gün.

#### B8.4 — Kritik karar açıklamaları eksik veya yanıltıcı

- **Seviye:** ORTA
- **Yer:** `model/train.py:365-453`; `backend/app/core/config.py:57-61`; `backend/app/services/explainer.py`; `demo.py:43-48`
- **Sorun:** SMOTE'un split sonrası olduğu koddan açık ve çıkarılan feature listesi yorumlu. Ancak 0.75 eşik gerekçesi yok; KPN-102'nin out-degree kısıtı kural motorunda yok, yalnız demo tasarım yorumunda var; çıkarma gerekçeleri canlı feature kaybını açıklamıyor.
- **Kanıt:** İlgili yorum/kod araması.
- **Öneri:** Kararları test/ADR ve model card ile kod davranışına bağlayın; yorum yerine executable invariant kullanın. Efor: 0,5 gün.

#### B8.5 — Repo yerel çalışma ağacına bağımlı

- **Seviye:** KRİTİK
- **Yer:** `.gitignore:13`; izlenmeyen frontend dosyaları; izlenen DB/pycache dosyaları
- **Sorun:** Başarılı build mevcut makinedeki ignore edilmiş kaynaklara bağlıdır; repo aynı anda DB ve bazı `__pycache__` dosyalarını izler. Temiz klon davranışı mevcut çalışma ağacından farklıdır.
- **Kanıt:** Git tracked/ignored envanteri ve başarılı yerel build'in beş ignored modülü import etmesi.
- **Öneri:** Temiz çalışma ağacı/clone CI kapısı ekleyin; generated/runtime dosyalarını tracking'den çıkarın. Efor: 0,5 gün.

**Bölüm özdenetimi:** Bu bölümde 10 maddeden 8'ini kanıtla doğruladım, 2'sini doğrulayamadım.

## 4. Ölçümler

### 4.1 Model değerlendirme koşuları

| Ölçüm | Koşu 1 | Koşu 2 |
|---|---:|---:|
| Test örneği | 14.866 | 14.866 |
| Pozitif | 301 (%2,0248) | 301 (%2,0248) |
| AP | 0.5741 | 0.5726 |
| ROC-AUC | 0.9062 | 0.9077 |
| TP / FP / TN / FN @0.75 | 154 / 0 / 14.565 / 147 | 154 / 0 / 14.565 / 147 |
| Precision / Recall / F1 | 1.0000 / 0.5116 / 0.6769 | 1.0000 / 0.5116 / 0.6769 |
| Alert / 10k | 103,6 | 103,6 |

İki koşu farkı seedsiz yaklaşık betweenness hesabını ampirik olarak doğrular. `metrics.json` değerlendirme sırasında değiştiği için denetim bitiminde commit'teki 0.6674/0.9187 içeriğine geri döndürülmüştür.

### 4.2 Özellik dağılımları

Tam 99.101 satırlık eğitim girdisi üzerinde hesaplandı. `unique=1` veya `std=0` olan model özelliği yoktur.

| Özellik | Min | Max | Unique | Std |
|---|---:|---:|---:|---:|
| degree_centrality | 0.000299 | 0.039497 | 91 | 0.004096 |
| betweenness_centrality | 0 | 0.008580 | 1.151 | 0.001010 |
| closeness_centrality | 0.000898 | 0.327391 | 332 | 0.032019 |
| pagerank_score | 0.000066 | 0.001970 | 2.157 | 0.000123 |
| eigenvector_centrality | 0 | 0.181891 | 2.138 | 0.010285 |
| triangle_count | 0 | 384 | 237 | 49.769 |
| clustering_coefficient | 0 | 0.2 | 1.237 | 0.005896 |
| community_id | 0 | 101 | 102 | 11.282 |
| incoming_ratio | 0 | 0.860856 | 2.168 | 0.131231 |
| outgoing_ratio | 0.139144 | 1 | 2.168 | 0.131231 |
| net_flow_ratio | -1 | 0.721711 | 2.168 | 0.262463 |
| max_single_tx_ratio | 0.056680 | 1 | 2.038 | 0.134618 |
| night_tx_ratio | 0 | 1 | 560 | 0.050512 |
| weekend_tx_ratio | 0 | 1 | 626 | 0.064460 |
| avg_inter_tx_variance | 0 | 359.731 | 2.063 | 33.251 |
| fan_in_score | 0 | 0.683411 | 65 | 0.066481 |
| fan_out_score | 0.111499 | 0.694509 | 54 | 0.054270 |
| star_topology_score | 0 | 1 | 656 | 0.022610 |
| station_score | 0 | 1 | 1.611 | 0.258281 |
| log_amount | 2.3979 | 14.5087 | 91.069 | 1.50424 |
| structuring_score | 0 | 0.999987 | 90.480 | 0.170621 |
| round_amount_flag | 0 | 1 | 2 | 0.005502 |
| amount_normalized | -3.114 | 7.869 | 98.092 | 0.985378 |
| channel_encoded | 0 | 6 | 7 | 1.68144 |
| cross_bank_flag | 0 | 1 | 2 | 0.302604 |

Geçmişte sabit olduğu söylenen 11 özellikten `station_score` ve `max_single_tx_ratio` modelde ve canlıdır. Diğer dokuz alan model dışında “rule-only” olarak tanımlıdır; `tx_velocity_1h`, `tx_velocity_24h`, `burst_score`, `avg_incoming_interval`, `amount_vs_baseline_ratio`, `new_counterparty_ratio`, `sender_historical_risk`, `receiver_historical_risk`, `counterparty_alert_count` canlı return sözlüğünde bulunmadığı için kural motoruna ulaşmaz.

### 4.3 KPN test ve demo dağılımı

| Kural | Kod koşulu özeti | Test tüm satır | Test fraud | Test normal | Demo işlem | Sonuç |
|---|---|---:|---:|---:|---:|---|
| KPN-101 | night>.3 ve log_amount>9 | 18 | 16 | 2 | 7 | Canlı |
| KPN-102 | star>.4 veya fan_in>.5 | 14.724 | 159 | 14.565 | 1 | Aşırı geniş |
| KPN-103 | station>.6 | 9.840 | 118 | 9.722 | 6 | Metin/eşik uyumsuz |
| KPN-104 | structuring>.5 veya velocity/max-single | 305 | 31 | 274 | 10 | Kısmen canlı |
| KPN-105 | burst>.6 veya velocity1h>8 | 0 | 0 | 0 | 0 | Ölü girdi |
| KPN-106 | baseline>5 veya new-counterparty>.8 | 0 | 0 | 0 | 0 | Ölü; ayrıca fallback etiketi |
| KPN-107 | historical-risk>.6 veya alerts>=3 | 0 | 0 | 0 | 0 | Ölü girdi |
| KPN-108 | betweenness>.10 | 0 | 0 | 0 | 2 | Eğitim ölçeğinde erişilemez |
| KPN-999 | model score>=.95 | 154 | 154 | 0 | 16 | Canlı/dominant |

### 4.4 Demo, vaka endpoint'i ve servis ölçümleri

| Ölçüm | Sonuç |
|---|---|
| Web demo gerçek sleep'li wall time | 13,160 sn |
| Toplam explicit sleep | 13,0 sn (%98,8) |
| Transaction / Alert / analiz hatası | 16 / 16 / 0 |
| Risk skoru 0 kalan | 0 |
| İki hızlı tekrarın determinismi | Aynı signature, SHA-256 `5d9e250d…` |
| Hop 1 | 11 node / 10 edge / 8 sorgu / 8,48 ms |
| Hop 2 | 14 node / 13 edge / 9 sorgu / 5,97 ms |
| Hop 3 | 16 node / 16 edge / 10 sorgu / 6,28 ms |
| Model yükleme | 1.055 ms |
| SHAP explainer init | 502,6 ms |
| Predict ortalaması, 100 çağrı | 0,209 ms |
| SHAP ortalaması, 100 çağrı | 0,401 ms |

Endpoint süreleri in-memory SQLite ve doğrudan async route çağrısıdır; HTTP ağı, PostgreSQL, Redis ve üretim veri hacmi sonucu değildir.

### 4.5 Frontend ve test komutları

| Komut/test | Sonuç |
|---|---|
| `npm run build` | Başarılı, 4,39 sn; TypeScript hatası yok |
| JS bundle | 897,41 KB; gzip 267,42 KB; >500 KB uyarısı |
| CSS | 29,83 KB; gzip 6,10 KB |
| Logo asset | 11.035 KB; gzip 8.166 KB |
| `as any` / `as unknown as` / TS ignore | 0 / 0 / 0 |
| TS/TSX hardcoded hex (index.css hariç) | 0 |
| `pytest` | Exit 5; “no tests ran in 0.22s” |
| API-kapalı tarayıcı testi | Mock veri ve görünür fallback banner; ayrıca yanlış “Sistem Aktif” |

## 5. Üç eylem listesi

### Sunumdan önce zorunlu

1. Global/full-history feature üretimini durdurup point-in-time sızıntısız train/validation/test hattı kurun; modeli yeniden eğitip tüm rakamları yenileyin.
2. Eğitim ve canlı servis için tek feature implementation kullanın; golden-vector parity ve şema/sıra hash kontrolü ekleyin.
3. Genel `lib/` ignore hatasını düzeltip beş frontend kaynak dosyasını Git'e alın; temiz klonda backend/frontend smoke test yapın.
4. KPN fallback sahteciliğini kaldırın; 105–108'i canlılaştırın/kalibre edin; endpoint eşiklerini gerçek koşullarla aynı kaynaktan üretin.
5. Demo anlatısını gerçek 16 işlem/16 alert/~13 sn sonucu ile eşitleyin; standalone/web demo ikiliğini kaldırın ve tüm tetiklenen kuralları saklayın.
6. Yanlış/eski Analytics ve README metriklerini kaldırın; tek, sürümlü model card kullanın.
7. En az kritik smoke testleri ekleyin: feature parity, KPN pozitif-negatif, evaluate confusion matrix, clean-clone build.

### Sunumdan sonra, finalden önce

1. Entity/network-disjoint değerlendirme ve tipoloji bazlı kabul eşikleri ekleyin.
2. Vaka kapsamını sender+receiver olarak düzeltin; bütün KPN kodlarını Alert ile ilişkilendirin.
3. Alert pagination/gerçek total ve graf cache invalidation ekleyin.
4. SQLite FK'yi açın; transaction idempotency ve Alembic migration tabanı kurun.
5. Model fallback'i açık degraded-mode/fail-closed davranışına çevirin.
6. Auth/RBAC, secret zorunluluğu ve log PII maskelemesi ekleyin; tracked DB'leri repodan çıkarın.
7. Bundle/logo optimizasyonu ve graf selection redraw düzeltmesi yapın.

### Sonraki sürüm

1. Incremental graph hesaplama, Redis SCAN/pipeline ve büyük grafik Canvas/WebGL yolu.
2. PostgreSQL/Redis ile 100k+ işlem p95 yük ve concurrency testleri.
3. Otomatik OpenAPI type generation/contract testleri.
4. Model registry, veri/kod/feature hash'i, drift ve kural coverage gözlemi.
5. Kurallara göre elle ayarlanmamış gerçekçi holdout demo ve operasyonel maliyet dashboard'u.

## 6. Doğrulanamayanlar

- Full `train.py` iki kez uçtan uca yeniden eğitilmedi; tek eğitim yaklaşık 252,8 sn ve kaynak pipeline sızıntılıydı. Determinizm, iki evaluation koşusu ve seedsiz betweenness koduyla çürütüldü; model dosyalarının byte-eşitliği ayrıca ölçülmedi.
- 0.75 eşiğinin geçmişte hangi veri/iş kararıyla seçildiği repository içinde kanıtlanamadı; commit dışı karar kaydı bulunmuyor.
- XGBoost paylaşılan estimator'ın yüksek eşzamanlı istek altındaki thread davranışı load test edilmedi; mevcut async yolun senkron olduğu koddan doğrulandı.
- Vaka endpoint'inin PostgreSQL/Redis ve üretim veri hacminde p95 süresi doğrulanamadı; verilen süreler izole in-memory ölçümdür.
- 500+ düğümlü grafın gerçek tarayıcı FPS/bellek davranışı çalıştırılmadı; yalnız Canvas eşiğinin bulunmadığı doğrulandı.
- Kanban'ın tam 1280 px projeksiyon görsel QA'sı yapılmadı; responsive class'lar koddan doğrulandı.
- Kapsamlı Git-history secret/entropy taraması yapılmadı. Bilinen DB dosyalarının geçmişte bulunduğu doğrulandı; başka eski sır olmadığı iddia edilemez.
- README talimatları temiz sanal makinede baştan sona uygulanmadı; eksik `.env.example`, yanlış çalışma dizini ve ignored kaynaklar statik/yerel kanıtla tespit edildi.
- Üretim Docker/PostgreSQL/Redis kurulumu ayağa kaldırılmadı; dolayısıyla production deployment, migration ve CORS proxy davranışı doğrulanamadı.
- Verinin gerçek/sentetik kökeni ve hukuki sınıflandırması repo kodundan doğrulanamadı; tracked DB'lerde finansal kimlik biçimli kayıtlar bulundu.

## 7. Kapsama tablosu

Madde sayısı, prompttaki her soru/alt iddia atomik kontrol olarak sayılarak tutulmuştur. “Kanıtla doğrulanan” doğru veya yanlış olduğuna somut kod/çıktıyla karar verilen kontrolleri; “doğrulanamayan” ise yeterli koşu, provenance veya dış bağlam bulunmayanları ifade eder.

| Bölüm | Madde sayısı | Kanıtla doğrulanan | Doğrulanamayan |
|---|---:|---:|---:|
| 1. Veri sızıntısı | 26 | 24 | 2 |
| 2. Model bütünlüğü | 32 | 30 | 2 |
| 3. Metrikler | 19 | 18 | 1 |
| 4. Backend | 34 | 30 | 4 |
| 5. Frontend | 31 | 28 | 3 |
| 6. Demo | 10 | 10 | 0 |
| 7. Güvenlik | 6 | 5 | 1 |
| 8. Test/dokümantasyon | 10 | 8 | 2 |
| **Toplam** | **168** | **153 (%91,1)** | **15 (%8,9)** |

Denetim kapsaması %60'ın üzerindedir; rapor “kısmi denetim” olarak etiketlenmemiştir. Bununla birlikte Bölüm 6'daki üretim dışı ölçüm ve Bölüm 7–8'deki dış bağlam sınırları yukarıda açıkça belirtilmiştir.
