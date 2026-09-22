# KAPAN — Kiralık Hesap Analiz Platformu
## Teknofest 2026 Finansal Teknolojiler Kategorisi

---

## 📋 ÖZET

**KAPAN**, gerçek zamanlı işlem akışlarında finansal dolandırıcılık ağlarını tespit eden **AML (Anti-Money Laundering) karar destek sistemidir.**

- **Teknoloji**: XGBoost (makine öğrenmesi) + NetworkX (ağ analizi) + SHAP (açıklanabilirlik)
- **Özellik**: 24 özellik (canlı sistemle aynı, noktasal-zamanlı tanım)
- **Performans (test)**: AP 0.7528, ROC-AUC 0.9569; eşik 0.55'te recall %61, precision %90
- **Analiz süresi**: 16 işlem 0.35 saniyede (canlı demo; ekrandaki akış sunum için yavaşlatılmıştır)
- **KPN kuralları**: 10 kural — 8 dolandırıcılık tipolojisi, izleme listesi eşleşmesi (KPN-110) ve kritik model skoru (KPN-999)

---

## 🎯 PROBLEM AÇIKLAMASI

Dolandırıcılık ağları giderek sofistike:
1. **Smurfing**: 8 hesaptan Ahmet'e 9.000–9.840 TL (eşik altında)
2. **Gece anomalisi**: 03:12'de 142.500 TL (saatsel anomali)
3. **Para katırı**: Ahmet'ten 138.000 TL çıkışı (işlem topolojisi)

Geleneksel kurallar (tutar > 50K) yeterli değil. KAPAN ağ topolojisinde anomali ve zamansal örüntü ile senaryodaki **16 işlemi 0.35 saniyede** analiz eder.

---

## 📊 MODEL METRIKLERI

| Metrik | Değer |
|--------|-------|
| Veri | 99,101 işlem, %2.1 fraud |
| Split | %70 train, %15 val, %15 test (temporal) |
| Özellik | 24 (canlı sistemle aynı 24 saatlik pencere tanımı) |
| CV Avg Precision (TimeSeriesSplit, 5 fold) | 0.7443 ± 0.0325 |
| Validation Avg Precision | 0.7948 |
| **Test Avg Precision** | **0.7528** |
| **Test ROC-AUC** | **0.9569** |
| Karar eşiği | 0.55 (yalnız validation'da seçildi: precision ≥ 0.90 kısıtı altında en yüksek recall) |
| Test Precision (eşik 0.55) | 0.897 |
| Test Recall (eşik 0.55) | 0.608 |

**Sonuç**: Eşik 0.55'te test kümesindeki şüpheli işlemlerin %61'ini yakalar; her 10 alarmdan yaklaşık 9'u doğrudur. Aynı üreticiden farklı seed'le üretilmiş, modelin hiç görmediği yeni bir veri partisinde sonuçlar tutarlıdır (AP 0.79, precision 0.90).

---

## 🎬 CANLI DEMO

**Senaryo**: Smurfing + Gece Anomalisi + Para Katırı + İzleme Listesi

```
KPN-104 (Smurfing)        → 8 × 9.000–9.840 TL; risk her transferde artar, tepe 0.733 (YÜKSEK) — 2 alert
KPN-101 (Gece)            → 03:12, 142.500 TL; kural tetiklenir, risk 0.200 (DÜŞÜK) — alert yok
KPN-102 + KPN-103         → Ahmet'ten 12 dk sonra 138.000 TL çıkış; risk 0.722 (YÜKSEK) — 1 alert
Katmanlama (6 işlem)      → risk 0.748–0.988; KPN-103 × 3 alert, KPN-101 × 1 alert
KPN-110 (İzleme listesi)  → listedeki çıkış hesabına giden 2 transfer — 2 KRİTİK alert
KPN-999 (Kritik skor)     → risk ≥ 0.95 olan katmanlama işlemlerinde tetiklenir

⚠️ SONUÇ: 16 işlem 0.35 saniyede analiz edildi, 6 farklı KPN kodu, 9 alert
   Ahmet'in vakası: 3 alert, en yüksek risk 0.733 (YÜKSEK)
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

Modelimiz sentetik veri üzerinde eğitildi ve bu verinin üretim biçiminden kaynaklanan bir kısayolu öğrendiği tespit edildi: normal işlemler sabit bir hesap havuzundan üretilirken, şüpheli işlemler her senaryoda yeni hesaplarla oluşturuluyor. Dolayısıyla model, işlem davranışından çok "bu hesap havuzun dışında mı" sinyalini kullanıyor; tek başına bu ayrım bile test kümesinde 0.52 ortalama kesinlik (AP) veriyor ve tipoloji bazlı yakalama oranları doğrudan bu orana bağlı kalıyor. Denetim sırasında eğitim ile canlı skorlamanın farklı özellik tanımları kullandığını da tespit ettik (aynı test işlemleri çevrimdışı AP 0.77, canlı yolda 0.24; canlıda normal işlemlerin neredeyse tamamı alarm üretiyordu). Bu uyumsuzluğu giderdik: model artık canlı sistemle aynı 24 saatlik, noktasal-zamanlı özelliklerle eğitiliyor ve yukarıdaki metrikler bu yolla ölçüldü. Yine de sentetik veri nedeniyle çevrimdışı metriklerimizi üretim başarısının garantisi olarak sunmuyoruz.

Gelecek çalışma olarak iki adım planlıyoruz: (1) hesap havuzunun zaman içinde değişmesi, yani şüpheli ve normal hesapların aynı havuzdan gelmesi ve havuzun dönem boyunca yenilenmesi; (2) gönderen/alıcı simetrisi — özelliklerin yalnızca gönderen değil her iki taraf için de hesaplanması ve değerlendirmenin hesap-ayrık bir holdout kümesinde tekrarlanması.

Bunların yanında: IBAN'lar loglarda maskelenmiyor (KVKK için üretimde eklenmeli).

Alarm sayımı: işlem başına en çok bir alarm açılır. Alarm, skor karar eşiğini aşıp en az bir KPN kuralı tetiklendiğinde ya da taraflardan biri izleme listesindeyse (KPN-110) oluşur. Birden fazla kural tetiklenirse alarm tek bir ana kodla kaydedilir; diğer kodlar işlem kaydında durur ama alarm ve vaka özetinde görünmez. Bu yüzden demo senaryosunda 6 farklı KPN kodu tetiklenmesine rağmen 9 alarm 5 ana kod altında listelenir.

### İzleme listesi taraması (KPN-110) — kapsam

KAPAN, hesap (IBAN) bazlı bir iç izleme listesi taraması içerir. Listedeki bir hesap gönderen ya da alıcı olarak işleme girdiğinde KPN-110 tetiklenir ve alarm, model skorundan bağımsız olarak KRİTİK seviyede açılır; izleme listesi eşleşmesi zorunlu inceleme olduğu için skora bırakılmaz. Vaka dosyası, hesabın kendisi listedeyse "eşleşme", vaka ağında listeli bir hesap varsa kaç adım uzakta olduğuyla birlikte "incele" gösterir. Liste analist ekranından yönetilir ve demo senaryosunda çıkış hesaplarından biri listededir.

Gerçek yaptırım listeleri (BM Güvenlik Konseyi, OFAC, AB, MASAK'ın malvarlığı dondurma listeleri) kişi ve kurumları isim, doğum tarihi ve uyruk üzerinden tanımlar; IBAN bu listelerde neredeyse hiç yer almaz. Sentetik veri setimizde hesap sahiplerinin kimlik bilgisi bulunmadığı için isim bazlı tarama yapılamaz, isim üretmek ise gerçek olmayan bir eşleşme uydurmak anlamına gelirdi. İsim bazlı taramayı — müşteri kimlik verisiyle birlikte bulanık eşleştirme, Türkçe karakter dönüşümü ve liste güncelleme süreciyle — gelecek çalışma olarak planlıyoruz; mevcut KPN-110 altyapısı bu eşleşmeleri aynı alarm yoluna bağlayacak şekilde kuruldu.

### Model kararları

Daha sade bir model yapılandırması (derinlik 2-3 + erken durdurma) denendi. CV'de anlamlı fark yok (0.0033, std 0.03 içinde); validation (AP 0.7829'a karşı 0.7948) ve test (0.7379'a karşı 0.7528) sonuçlarında mevcut yapılandırma (derinlik 4, 300 ağaç) daha iyi, üstelik demo senaryosundaki ana vaka boşalıyordu. Kanıta dayanarak derinlik 4, 300 ağaçlık modelde kalındı.

---

## ✅ STATUS

- Faz 1 (Güvenlik): 7/9 ✅ — 2 madde (API anahtarı, Docker sertleştirmesi) yerel demo kurulumu için bilinçli olarak atlandı
- Faz 2 (Model): ✅ Canlı sistemle aynı özelliklerle yeniden eğitildi (test AP 0.7528, ROC-AUC 0.9569)
- Faz 3 (Backend ve demo): 6/11 ✅ — deterministik demo, vaka kapsamı (gelen ve giden işlemler), gerçek sonuçlardan üretilen demo metinleri; açık: KPN-105/106/107 kurallarının girdileri (özellik çıkarımı bu alanları döndürmüyor), eşzamanlılık kilidi ve 3 ertelenmiş madde
- Faz 5 (Dokümantasyon): 4/4 ✅

**Durum (22 Eylül 2026):** Demo deterministik ve uçtan uca doğrulandı; 13 otomatik backend testi geçiyor.

---

**MCBÜ Veri Bilimi (SSD 1216)** | 22 Eylül 2026
