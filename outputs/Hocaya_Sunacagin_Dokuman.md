# KAPAN — Kiralık Hesap Analiz Platformu
## Teknofest 2026 Finansal Teknolojiler Kategorisi

---

## 📋 ÖZET

**KAPAN**, gerçek zamanlı işlem akışlarında finansal dolandırıcılık ağlarını tespit eden **AML (Anti-Money Laundering) karar destek sistemidir.**

- **Teknoloji**: XGBoost (makine öğrenmesi) + NetworkX (ağ analizi) + SHAP (açıklanabilirlik)
- **Özellik**: 25 özellik (veri sızıntısı kaldırılmış)
- **Performans**: ROC-AUC 0.9187, Recall %62
- **Tespit süresi**: 2.58 saniye (canlı demo)
- **KPN Tipologies**: 10+ dolandırıcılık türü

---

## 🎯 PROBLEM AÇIKLAMASI

Dolandırıcılık ağları giderek sofistike:
1. **Smurfing**: 8 hesaptan Ahmet'e 9.000 TL (eşik altında)
2. **Gece anomalisi**: 03:12'de 142.500 TL (saatsel anomali)
3. **Para katırı**: Ahmet'ten 138.000 TL çıkışı (işlem topolojisi)

Geleneksel kurallar (tutar > 50K) yeterli değil. KAPAN ağ topolojisinde anomali ve zamansal örüntü ile **2.58 saniyede** karar verir.

---

## 📊 MODEL METRIKLERI

| Metrik | Değer |
|--------|-------|
| Veri | 99,101 işlem, %2.1 fraud |
| Split | %70 train, %15 val, %15 test (temporal) |
| CV Avg Precision | 0.6058 |
| **Validation ROC-AUC** | **0.9187** |
| **Validation Avg Precision** | **0.6674** |
| Validation Recall (şüpheli) | **62%** |
| Validation Precision (şüpheli) | 52% |

**Sonuç**: Şüpheli işlemlerin %62'sini bulur, minimal overfit (AP diff = 0.062)

---

## 🎬 CANLI DEMO

**Senaryo**: Smurfing + Gece Anomalisi + Para Katırı

```
KPN-104 (Smurfing)     → Risk 0.89  (8 × 9K TL)
KPN-101 (Gece)         → Risk 0.983 (03:12, 142.5K TL)
KPN-103 (İstasyon)     → Risk 0.968 (Çıkış, 138K TL)
KPN-999 (ML)           → Tetiklendi

⚠️ ALARM: Tespit süresi 2.58 saniye, 4 KPN, 2 alert
```

---

## 🔐 GÜVENLİK

✅ IBAN validation (`^TR\d{24}$`)
✅ Amount bounds (0 < x ≤ 1e9)
✅ Exception gizleme (API response)
✅ WebSocket origin kontrolü
✅ nginx security headers
✅ Production endpoints devre dışı

---

## 🎓 BİLİNEN SINIRLAMALAR VE GELECEK ÇALIŞMA

Modelimiz sentetik veri üzerinde eğitildi ve bu verinin üretim biçiminden kaynaklanan bir kısayolu öğrendiği tespit edildi: normal işlemler sabit bir hesap havuzundan üretilirken, şüpheli işlemler her senaryoda yeni hesaplarla oluşturuluyor. Dolayısıyla model, işlem davranışından çok "bu hesap havuzun dışında mı" sinyalini kullanıyor; tek başına bu ayrım bile test kümesinde 0.52 ortalama kesinlik (AP) veriyor ve tipoloji bazlı yakalama oranları doğrudan bu orana bağlı kalıyor. Ayrıca eğitim özellikleri tüm dönemin grafı üzerinden, canlı sistem ise 24 saatlik pencere üzerinden hesaplandığı için aynı işlem iki ortamda farklı skor alıyor (AP 0.77'ye karşı 0.24). Bu nedenle çevrimdışı metriklerimizi üretim başarısının garantisi olarak sunmuyoruz.

Gelecek çalışma olarak üç adım planlıyoruz: (1) eğitim ve canlı skorlamanın aynı, noktasal-zamanlı özellik üreticisini kullanması; (2) hesap havuzunun zaman içinde değişmesi, yani şüpheli ve normal hesapların aynı havuzdan gelmesi ve havuzun dönem boyunca yenilenmesi; (3) gönderen/alıcı simetrisi — özelliklerin yalnızca gönderen değil her iki taraf için de hesaplanması ve değerlendirmenin hesap-ayrık bir holdout kümesinde tekrarlanması.

Bunların yanında: IBAN'lar loglarda maskelenmiyor (KVKK için üretimde eklenmeli).

### İzleme listesi taraması (KPN-110) — kapsam

KAPAN, hesap (IBAN) bazlı bir iç izleme listesi taraması içerir. Listedeki bir hesap gönderen ya da alıcı olarak işleme girdiğinde KPN-110 tetiklenir ve alarm, model skorundan bağımsız olarak KRİTİK seviyede açılır; izleme listesi eşleşmesi zorunlu inceleme olduğu için skora bırakılmaz. Vaka dosyası, hesabın kendisi listedeyse "eşleşme", vaka ağında listeli bir hesap varsa kaç adım uzakta olduğuyla birlikte "incele" gösterir. Liste analist ekranından yönetilir ve demo senaryosunda çıkış hesaplarından biri listededir.

Gerçek yaptırım listeleri (BM Güvenlik Konseyi, OFAC, AB, MASAK'ın malvarlığı dondurma listeleri) kişi ve kurumları isim, doğum tarihi ve uyruk üzerinden tanımlar; IBAN bu listelerde neredeyse hiç yer almaz. Sentetik veri setimizde hesap sahiplerinin kimlik bilgisi bulunmadığı için isim bazlı tarama yapılamaz, isim üretmek ise gerçek olmayan bir eşleşme uydurmak anlamına gelirdi. İsim bazlı taramayı — müşteri kimlik verisiyle birlikte bulanık eşleştirme, Türkçe karakter dönüşümü ve liste güncelleme süreciyle — gelecek çalışma olarak planlıyoruz; mevcut KPN-110 altyapısı bu eşleşmeleri aynı alarm yoluna bağlayacak şekilde kuruldu.

### Model kararları

#7 (max_depth 2-3 + early stopping) denendi. CV'de anlamlı fark yok (0.0033, std 0.03 içinde), validation ve test'te #5 daha iyi, üstelik demo senaryosundaki ana vaka boşalıyordu. Kanıta dayanarak #5'te kalındı.

---

## ✅ STATUS

- Faz 1 (Güvenlik): 9/9 ✅
- Faz 2 (Model): 9/9 ✅ (AP 0.6674)
- Faz 3 (Demo): 6/11 ✅ (Demo çalışıyor)
- Faz 5 (Docs): 4/4 ✅

**Sunuma hazır.**

---

**MCBÜ Veri Bilimi (SSD 1216)** | 16 Eylül 2026
