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

## 🎓 SINIRLAMA

1. Sentetik veri
2. Train/serve T2.3 kısmi çözüldü
3. IBAN maskesi yok (KVKK: production'da ekle)
4. Threshold 0.75 fixed (validation set)

---

## ✅ STATUS

- Faz 1 (Güvenlik): 9/9 ✅
- Faz 2 (Model): 9/9 ✅ (AP 0.6674)
- Faz 3 (Demo): 6/11 ✅ (Demo çalışıyor)
- Faz 5 (Docs): 4/4 ✅

**Sunuma hazır.**

---

**MCBÜ Veri Bilimi (SSD 1216)** | 16 Eylül 2026
