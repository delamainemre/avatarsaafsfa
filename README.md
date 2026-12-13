# Element Arena 3D — Prototip

Üçüncü şahıs element bükme prototipi (Three.js, kurulum gerektirmez).

## Çalıştırma
- **baslat.bat**'a çift tıkla → tarayıcıda http://localhost:5173 açılır. (Node.js gerekir.)
- Ya da: `node tools/serve.js` → http://localhost:5173
- İlk açılışta Three.js internetten (jsDelivr CDN) yüklenir.
- Başlangıç ekranında mod seç → fare kilitlenir. Esc → duraklat ve mod değiştir.
- Fare kilidine izin vermeyen pencerelerde (ör. gömülü önizleme): imleci ekranın kenarına götürerek dön.

## Modlar
- **Tek Element:** Hava, Toprak, Ateş ya da Su'dan birini seçersin; diğerlerine geçilemez.
- **Avatar Modu:** dört element serbest (1-4 / tekerlek). **AVATAR** göstergesi hasar verdikçe dolar.
  Dolunca **V = Avatar Durumu**:
  - Havaya yükselirsin ve dört elementli bir şok dalgası patlar: ateş halkası, su, toprak dikenleri ve rüzgâr.
  - 14 saniye boyunca: hasar ×1.5, soğumalar ×2.5 hızlı, çi ×3 hızlı dolar, su her yerde dolar, uçuş bedava.
  - Gözlerin parlar, etrafında dört element küresi döner.
  - Uçarken başka elemente geçip saldırmaya devam edebilirsin.

## Düşmanlar (dalga sistemi)
Düşmanlar dalgalar halinde arenanın kenarından gelir: dalga *n*'de *1+n* düşman (en fazla 7) ve her dalga biraz daha dayanıklı. Dalga bitince 30 can kazanırsın, 6 saniye sonra sıradaki gelir. **K** düşmanları açıp kapar (başlangıç ekranında da var). **R** her şeyi sıfırlar ve dalga 1'den başlatır.

| Düşman | Tarz | Saldırılar |
|---|---|---|
| **Ateş Savaşçısı** | Orta-uzak mesafe, sık saldırır | 3'lü ateş topu (yakar) · yakına gelirsen alev püskürtme |
| **Toprak Savaşçısı** | Yavaş, dayanıklı, ağır | Yerden kaya koparıp fırlatır · yakına gelirsen yere vurup seni havaya fırlatır |
| **Su Savaşçısı** | Orta mesafe | Su akıntısı (ıslatır) · her 3. saldırı buz parçaları (ıslaksan seni dondurur, yavaşlarsın) |
| **Hava Savaşçısı** | Çok hızlı, sık kaçar | Hava bıçağı · yakına gelirsen rüzgârla seni savurur |

- Her saldırıdan önce düşmanın altında **element renginde bir halka** belirir ve can çubuğunun altında "SALDIRIYOR!" yazar. Bu, kaçmak ya da saldırıyı bozmak için senin işaretin.
- Güçlü bir vuruş ya da sersemletme saldırıyı **bozar**.
- Düşmanlar senin mermilerinden yana atılarak kaçar. En sık Hava, en az Toprak kaçar.
- Sersemlemiş, donmuş, su hapsinde ya da hortumdaki düşman hiçbir şey yapamaz.
- Tüm bükme yeteneklerin ve element etkileşimlerin düşmanlarda da çalışır.

**Savunma:**
- **Hava patlaması** ya da **girdap kalkanı** düşman mermisini geri saptırır; saptırılan mermi düşmana 2 kat hasar verir.
- **Toprak duvarı** mermileri durdurur.
- **Su kırbacı** ateş toplarını söndürür. **Alev püskürtme** buz parçalarını eritir. **Fırlatılan kaya** ateş ve buz mermilerini ezer.
- Girdap kalkanı açıkken aldığın hasar yarıya iner, Avatar Durumu'nda %40 azalır.

**Can:** 100 can. 5 saniye hasar almazsan yavaşça yenilenir. Ölürsen 3,5 saniye sonra yeniden doğarsın ve 2 saniye dokunulmaz olursun.

## Kontroller
| Tuş | |
|---|---|
| WASD / Shift / Space | Hareket / koş / zıpla |
| 1-4, tekerlek | Element değiştir (Avatar modu) |
| V | Avatar Durumu |
| R | Arenayı sıfırla: kuklalar, kayalar, duvarlar, dalga 1 (kazılan çukurlar kalır) |
| K | Düşmanları aç/kapa |
| G / H / P | Debug / yardım paneli / sarsıntı |

| | Sol Tık | Sağ Tık | Q | E | F |
|---|---|---|---|---|---|
| **Hava** | Kısa: rüzgâr patlaması · Basılı: **hortum** | Girdap kalkanı | Atılma ×2 | Hava sıçrayışı | **Uçuş** (aç/kapa) |
| **Toprak** | Basılı: toprak kopar + **büyüt**, bırak: fırlat | Duvar · duvara nişanla: **duvarı it** | Sütun | Sarsıntı | **Diken hattı** |
| **Ateş** | Ateş yumruğu, her 4.: **ateş tekmesi** | Alev püskürtme | Ateş itişi | Doldur-bırak patlama | **Yıldırım** (doldur-bırak) |
| **Su** | Kırbaç · Basılı: **dev kırbaç** | Buz parçaları | Su kayağı | Gelgit dalgası | **Su hapsi** (basılı; Sağ Tık: dondur, bırak: fırlat) |

**Uçuş:** WASD (bakış yönüne doğru), Space yüksel, C alçal, Shift hızlan. Çi harcar.
Atılan her şeyin yörüngesi noktalı bir yayla ve hedef halkasıyla önizlenir.

## Her elementin kuralı
| Element | Kural | Gösterge |
|---|---|---|
| **Toprak** | Güç yerden gelir: havadayken toprak koparamaz, duvar ya da diken çıkaramazsın | – |
| **Ateş** | Saldırdıkça ısı birikir: ateş büyür, hasar %60'a kadar artar. Suyun içinde ateş bükülemez | ISI |
| **Su** | Su göle yakınken hızla dolar. Göle yakınken (14 m) saldırılar %35 daha güçlüdür | SU |
| **Hava** | Momentum: hızlı hareket ederken ve havadayken hava saldırıları ×1.8'e kadar güçlenir | HIZ |

## Element etkileşimleri
- **Islak hedef + yıldırım:** hasar 2 kat, yakındaki ıslak hedeflere zincirlenir. Göle şimşek atarsan göldeki ve kıyıdaki herkes çarpılır.
- **Hortum + ateş topu:** hortum ateş hortumuna dönüşür, yakalananları yakar. Hortum gölden geçerse içindekileri ıslatır.
- **Su hapsi + dondurma:** donmuş hedef fırlatılıp yere çarptığında buz kırılır ve bonus hasar verir.
- **Hava + kaya:** rüzgâr uçan ya da yerdeki kayayı hızlandırır. Hortum kayaları içine çekip döndürür.
- **Su + buz:** ıslak hedefe buz atılınca hedef donar. Donmuş hedefe kaya ya da ateş gelirse buz kırılır.
- **Su + yanan hedef:** ateş söner. Ateş su ya da buzla karşılaşınca buhar çıkar.
- **Kaya + mermi:** kaya, ateş ve buz mermilerini ezer.

Sesler kodla üretilir (ses dosyası yok) ve ilk tıklamada açılır.

## Kod yapısı (`src/`)
| Klasör | İçerik |
|---|---|
| `config.js` | Tüm ayar değerleri |
| `engine/` | Renderer, gökyüzü, ışık, kamera, prosedürel dokular, malzemeler |
| `world/` | Deforme edilebilir arazi, doğa, göl, toprak duvarı, sütun, diken hattı |
| `physics/` | Cisimler (kaya, mermi) ve çarpışma |
| `fx/` | Parçacıklar, kırıntılar, halkalar, ışık parlamaları, yörünge önizlemesi |
| `audio/` | Prosedürel ses efektleri |
| `entities/` | Oyuncu (can, durum etkileri), prosedürel insan modeli, kuklalar, düşmanlar (`enemy.js`: yapay zekâ + saldırılar) |
| `combat/` | Ortak vuruş hattı, element etkileşimleri, mermi saptırma, dalga sistemi (`waves.js`) |
| `abilities/` | `air.js`, `earth.js`, `fire.js`, `water.js` (her element bir kit) + `avatar.js` (Avatar modu) |
| `ui/` | HUD, mod seçim ekranı |

Eski 2D sürüm `eski-2d/` klasöründe duruyor.
