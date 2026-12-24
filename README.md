# Sayım Kontrol Kulesi

Yıl sonu tam stok sayımı için bağımsız, tarayıcıda çalışan uygulama. Sunucu, hesap ve internet gerekmez.

**Canlı adres:** https://mertyagcii.github.io/sayim-kontrol-kulesi/ (veri sunucuya gitmez, her cihazın tarayıcısında kalır)

## Kurulum

1. Depoyu indirin (GitHub → **Code → Download ZIP**) veya `git clone`.
2. `index.html` dosyasını Edge ya da Chrome ile açın.
3. **Örnek Veri Yükle** ile deneyin.

Tabletlerde en sorunsuz yol, klasörü yerel ağda bir web sunucusundan açmaktır (örn. `python -m http.server 8080`, tablette `http://BILGISAYAR-IP:8080`). Python sunucusu ağdaki herkese açıktır; yalnızca güvenilen ağda kullanın.

## Roller

| Rol | Görür | Sistem bakiyesi |
|---|---|---|
| Sayımcı | Sayım görevleri, palet/koli/adet girişi, yeni buluntu | Gizli |
| Alan Sorumlusu | Bölge ilerlemesi, boş raf teyidi, 2. sayım ataması, cut-off logu | Gizli |
| Audit / Kalite | Fark satırları, 3. sayım, sebep kodu, not, onay | Görünür |
| Yönetici | KPI, cut-off, veri yükleme, sihirbaz, kapanış, ayarlar | Görünür |

PIN’ler: Yönetici → Ayarlar.

## Sayım günü akışı

1. **Veri Yükleme:** CSV/Excel → kolon eşleştir → Pre-Flight → yükle.
2. **Cut-Off kilitle.** Sonraki zorunlu sevk/kabul/transferler “Cut-Off hareketi” olarak girilir.
3. **Sayım** (aşağıdaki iki yöntemden biri).
4. Farklar: 2. sayım → Audit sayımı → sebep kodu → onay.
5. **Kapanış Paketi:** `WMS_Duzeltme_Fisi.csv`, `Audit_Raporu_Ozet.csv`, `Tam_Denetim_Izi.json`.

### Tek cihaz
Roller üst bardan değiştirilir.

### Birden çok tablet
Cihazlar birbirini **otomatik görmez**. Dosyayla çalışılır:
1. Yönetici → Kapanış Paketi → bölge seç → **Tablet paketi indir** (bakiye ve maliyet içermez).
2. Tablette **Geri Yükle** → sayım → **Sonuçları İndir**.
3. Ana bilgisayarda Yönetici → **Geri Yükle** → sonuçlar birleşir.
4. 2. sayım görevleri için yeni paket üretin.

Aynı bölgenin paketini aynı anda iki tablete vermeyin; iki kayıt da saklanır ama sonuncusu geçerli olur.

## Ekip ve SKT

- **Ekip:** personel ekle → **Sayılmamış satırları eşit dağıt**. Sayımcı yalnızca kendi payını görür. Her kişi için ayrı tablet paketi indirilir.
- **SKT Raporu:** tarihi geçmiş ve 6 aydan az kalan stok, adet ve tutarıyla; CSV alınır.

## Geçen yılla karşılaştırma

Yönetici → **Geçen Yıl** → dosya seç. Excel/CSV’de sayılan tüm satırlar olmalı (`location, sku, system_qty, counted_qty`; isteğe bağlı `zone, unit_cost`). Bu yılın `Tam_Denetim_Izi.json` dosyasını saklayın; gelecek yıl doğrudan yüklenir.

## Kozmetik test verisi

**Kozmetik testi (500 adres)** düğmesi (Yönetici → Veri Yükleme) uydurma 500 adreslik depoyu yükler, rastgele sayar ve rastgele bir geçen yıl üretir. Kod: `js/cosmetics.js`.

## Karar kuralları

- Sayım = sistem ve lot/SKT uyumlu → `CLOSED_OK`.
- Tolerans içi fark (varsayılan ≤ %0,5) → farklı sayımcıya kör 2. sayım. Aynı fark doğrulanırsa onaya düşer.
- Eşik üstü fark, birim maliyet ≥ 1000, fark tutarı ≥ 5000, lot/SKT çelişkisi veya yeni buluntu → Audit sayımı.
- Düzeltme fişi; sayılmamış satır, bekleyen sayım, sebepsiz veya onaysız fark varken kilitlidir.

## Bilmeniz gereken sınırlar

- **Güvenlik:** Rol ve PIN ekran kilididir, şifreleme değildir. Aynı cihazın tarayıcı verisine erişen biri bakiyeyi görebilir. Gerçek kör sayım için sayımcıya tablet paketi verin.
- **Veri cihazdadır (IndexedDB).** Tarayıcı verisi silinirse kayıt gider. Gün içinde düzenli JSON yedek alın; gizli pencere kullanmayın.
- **Denetim izi** zincirli özet (SHA-256) ile değişikliği belli eder; dosyayı baştan yeniden üreten birine karşı koruma değildir. Resmi delil için kapanış JSON’unu ayrıca arşivleyin.
- **Entegrasyon:** Mock testi ve dosya yöntemi çalışır. REST gerçek uç noktaya CORS izni ister. SFTP ve Staging DB için ayrıca küçük bir aktarım servisi yazılmalıdır.
- Gerçek depo verisini ve yedek dosyalarını bu depoya eklemeyin.

## Test

    node --test tests/core.test.js
