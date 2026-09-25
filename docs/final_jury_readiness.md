# KAPAN — Final Jüri Hazırlık Notu

Bu not, final sunumunda yalnız doğrulanmış yeteneklerin anlatılması ve açıkların
net biçimde ayrıştırılması için hazırlanmıştır.

## Finalden sonra tamamlananlar

- Demo senaryosu 16 ana işlem ve normal arka plan hacmi üretir; KPN-101'in
  gece saati korunurken takvim tarihi her **Demo Başlat** çalıştırmasında tazelenir.
- KPN katalogu frontend'de elle tutulan bir kopya yerine kural motorundan
  servis ediliyor (`GET /api/v1/kpn/rules`).
- KPN-105 (hız), KPN-106 (davranışsal sapma) ve KPN-107 (riskli karşı taraf)
  için hesaplanan bağlamsal sinyaller kural motoruna iletildi. Bu alanlar model
  artefaktına eklenmedi; model girişleri ve ölçülmüş model metrikleri değişmedi.
- KPN rehberinde her kural için tetikleyici ve analistin izleyeceği adım görünür.
- Network grafiğinde düğüm riskleri yüzde ile gösterilir.
- Yeni işlem, simülasyon veya demo sonrasında vaka ego-grafı cache'i temizlenir;
  sunum ekranında önceki provadan kalma ağ görünümü kullanılmaz.
- Paylaşılan graph engine state erişimleri `RLock` ile serileştirilir; eşzamanlı
  analizlerde graf ve merkezilik cache'i yarış koşuluna bırakılmaz.
- Sidebar, kullanıcı tarafından sağlanan KAPAN logosunu kırpmadan ve koyu
  zeminde okunabilir kontrastla gösterir.

## Jüri sorularına net yanıtlar

### Yaptırım ve AML listeleri

KAPAN bugün **IBAN tabanlı iç izleme listesi** tarar. Gönderen veya alıcı listede
ise KPN-110 tetiklenir ve model skoru düşük olsa bile kritik alarm açılır.

KAPAN bugün BM, OFAC, AB veya MASAK listelerine canlı bağlı değildir. Demo arayüzü,
bu kaynakların biçimini temsil eden açık etiketli sentetik yaptırım kayıtlarıyla
normalizasyon, alias, benzerlik puanı ve analist kararını gösterir. Bu listeler
çoğunlukla kişi/kurum adı, takma ad, doğum tarihi, uyruk ve kimlik bilgileriyle
eşleşir; IBAN listesi değildir. Üründe bu kimlik alanları ve onaylı veri sağlayıcı
entegrasyonu olmadan isim eşleşmesi yapmak yanlış pozitif üretir.

Planlanan üretim akışı: resmi liste indirimi ve sürümleme → Türkçe karakter ve
alias normalizasyonu → aday üretimi → Jaro-Winkler + token-set benzerliği → doğum
tarihi/uyruk/kimlik ile doğrulama → analist onayı. Kesin eşleşme olmadan otomatik
blokaj uygulanmaz.

Resmî kaynaklar: [BM Güvenlik Konseyi Konsolide Liste](https://main.un.org/securitycouncil/en/content/un-sc-consolidated-list),
[OFAC Sanctions List Service](https://ofac.treasury.gov/other-ofac-sanctions-lists),
[AB Konsolide Finansal Yaptırım Listesi](https://finance.ec.europa.eu/eu-and-world/sanctions-restrictive-measures/overview-sanctions-and-related-resources_en).

### Benzerlik nasıl hesaplanacak?

İsim araması tek bir yüzdeyle karar vermez. Önce yazım normalleştirilir (büyük/küçük
harf, Türkçe karakter, noktalama, boşluk ve alias'lar). Ardından adaylar token-set
benzerliği ve Jaro-Winkler ile sıralanır. Skor, doğum tarihi, uyruk ve kimlik
numarası gibi bağımsız alanlarla doğrulanır. Eşikler etiketli eşleşme/doğruluk seti
üzerinde precision-recall eğrisiyle seçilir. Bu, gelecekteki entegrimin tasarımıdır;
bugünkü üründe isim taraması varmış gibi gösterilmez.

### Betweenness centrality nasıl hesaplanıyor?

İşlemler yönlü bir graf oluşturur: IBAN'lar düğüm, transferler yönlü kenardır.
Aynı iki IBAN arasındaki transferler tek kenarda toplam tutar ve adet olarak
birleştirilir. NetworkX/Brandes algoritması, bir hesabın diğer hesap çiftleri
arasındaki en kısa yolların ne kadarından geçtiğini hesaplar ve değer 0–1 aralığına
normalize eder. Demo ağında düğüm sayısı 200'ün altında olduğu için hesap tamdır.
200'ün üzerinde kaynak düğüm örneklemesi yapılır; `seed=42` aynı örneklemi tekrar
üretir. KPN-108, normalize skor 0.10'u aştığında uyarı üretir.

Not: Mevcut sürüm kenar tutarını ağırlık olarak kullanır; NetworkX ağırlıkları
mesafe kabul eder. Tutarın ekonomik anlamını "mesafe" olarak yorumlamak için
üretim öncesinde ters-tutar mesafesi veya ağırlıksız topoloji seçimi belirlenmeli,
model yeniden eğitilip metrikler tekrar raporlanmalıdır. Bu değişiklik henüz
yapılmadı.

### Hata oranları nasıl değerlendirildi?

Veri zamansal olarak %70 eğitim, %15 validation ve %15 test ayrıldı. Eşik yalnız
validation'da, precision en az 0.90 koşulu altında en yüksek recall seçilerek 0.55
olarak belirlendi. Testte AP 0.7528, ROC-AUC 0.9569, precision 0.897 ve recall
0.608 ölçüldü. Bu, sentetik test etiketlerine göre alarm precision'ının %89,71
olduğu; fakat pozitif işlemlerin yaklaşık %39'unun kaçabildiği anlamına gelir. Model sentetik veriyle
eğitildiği için bu değerler üretim garantisi değildir.

#### Doğrulanmış test özeti

| Ölçüm | Sonuç | Anlamı |
|---|---:|---|
| Test seti | 14.866 işlem | Ham veriden zaman sıralı ayrılan son %15 |
| Şüpheli oranı | %2,02 | Dengesiz gerçekçi test dağılımı |
| Karar eşiği | 0,55 | Sadece validation katında seçildi |
| Precision | %89,71 | Sentetik test etiketlerine göre alarm doğruluğu |
| Recall | %60,80 | Şüpheli işlemlerin yaklaşık 6/10'u yakalanıyor |
| F1 | %72,48 | Precision–recall dengesi |
| Average Precision | 0,7528 | Dengesiz AML verisinde ana metrik |
| ROC-AUC | 0,9569 | Sınıfları ayırt etme kapasitesi |
| TP / FP / FN / TN | 183 / 21 / 118 / 14.544 | Test eşiğindeki hata dağılımı |
| Yanlış pozitif oranı | %0,1442 | Normal işlemlerde düşük yanlış alarm |
| Alarm yükü | 10.000 işlemde 137,2 | Operasyonel inceleme hacmi |
| Zaman serisi CV | 0,7443 ± 0,0325 AP | 5 fold'da tutarlı sonuç |

**Accuracy burada sunulmaz:** Test işlemlerinin yalnız %2,02'si şüpheli olduğu
için her şeyi “normal” sınıflayan anlamsız bir model bile yaklaşık %98 doğruluk
gösterebilir. Bu nedenle KAPAN precision, recall ve average precision ile
değerlendirilir.

### Sistem işlemi otomatik bloke eder mi?

Hayır. KAPAN karar destek sistemidir: risk skoru, KPN gerekçesi ve kritik alarm
üretir. Blokaj, dondurma, bildirim veya müşteri aksiyonu yetkili uyum/operasyon
ekibinin politikası ve onayıyla yürütülür. KPN-110 zorunlu inceleme açar; transferi
otomatik engellemez.

## Sunumda önerilen cümle

“KAPAN, blokaj kararı veren kapalı kutu bir model değil; ağ sinyali, makine
öğrenmesi ve açık KPN gerekçesini tek vaka akışında birleştiren bir analist karar
destek katmanıdır.”
