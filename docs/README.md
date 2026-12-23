# React ile Ubuntu 24.04

Ubuntu 24.04 LTS masaüstünün (GNOME 46, Yaru, Ubuntu Dock) tarayıcıda çalışan bir kopyası. Uygulamaların hepsi
aynı sanal dosya sistemini kullanır. Terminal'de oluşturduğun dosya Files'ta hemen görünür, orada çift tıklayınca
Text Editor'de açılır, kaydettikten sonra `cat` yeni içeriği basar.

32 uygulama var ve sunucu tarafı yok. Her şey tarayıcıda çalışır ve tarayıcıda saklanır. Yalnızca Weather, Maps ve
Rhythmbox'ın radyoları internetten veri alır ([ayrıntılar](#internete-bağlanan-uygulamalar)).

Canlı demo: <https://mihrimatrix.github.io/ubuntu-react/> (giriş ekranında herhangi bir parola olur).

![Terminal ve Files ile Etkinlikler görünümü](screenshots/overview.jpg)

|                                                                                                                         |                                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Files](screenshots/files.jpg) **Files**: breadcrumb, arama, dikdörtgen seçim, sürükle-bırak, geri alma                | ![neofetch çalıştıran Terminal](screenshots/terminal.jpg) **Terminal**: ortak dosya sistemi üzerinde bash benzeri kabuk, betikler, sekmeler, profil tercihleri |
| ![Text Editor](screenshots/editor.jpg) **Text Editor**: sekmeli ve sözdizimi renklendirmeli CodeMirror 6                | ![Koyu temada Settings](screenshots/dark.jpg) **Settings**: libadwaita panelleri, koyu tema, duvar kâğıtları, dock seçenekleri                                 |
| ![Firefox](screenshots/firefox.jpg) **Firefox**: sekmeler, geçmiş ve yer imi kenar çubuğu, yakınlaştırma, gizli pencere | ![Image Viewer](screenshots/viewer.jpg) **Image Viewer**: Loupe kontrolleri ve Image Properties paneli                                                         |
| ![System Monitor](screenshots/monitor.jpg) **System Monitor**: süreç ağacı, kaynak grafikleri, dosya sistemleri         | ![Calculator](screenshots/calculator.jpg) **Calculator**: beş kip, değişkenler ve birim çevirme                                                                |
| ![Clocks](screenshots/clocks.jpg) **Clocks**: dünya saatleri, alarmlar, kronometre, zamanlayıcı                         | ![Mines](screenshots/mines.jpg) **Mines**: GNOME Mines 40 kuralları, en iyi süreler                                                                            |
| ![App Center](screenshots/appcenter.jpg) **App Center**: uygulama kurma ve kaldırma (`snap install` ile aynı liste)     | ![Disk Usage Analyzer](screenshots/diskusage.jpg) **Disk Usage Analyzer**: klasör ağacı, halka ve ağaç haritası grafikleri                                     |
| ![Masaüstü ikonları](screenshots/desktopicons.jpg) **Masaüstü ikonları**: ızgara, sıralama, alt menülü sağ tık menüsü   | ![Videos](screenshots/videos.jpg) **Videos**: ev klasöründeki video ve müzikler, ekran üstü denetimler                                                         |
| ![LibreOffice Writer](screenshots/writer.jpg) **LibreOffice Writer**: stiller, listeler, tablolar, görseller; `.odt`    | ![LibreOffice Calc](screenshots/calc.jpg) **LibreOffice Calc**: formüller, sayfalar, biçimler; `.ods` ve `.csv`                                                |
| ![Thunderbird](screenshots/thunderbird.jpg) **Thunderbird**: klasörler, okuma bölmesi, yazma penceresi                  | ![Rhythmbox](screenshots/rhythmbox.jpg) **Rhythmbox**: müzikler, çalma listeleri, internet radyosu                                                             |
| ![Weather](screenshots/weather.jpg) **Weather**: gerçek saatlik ve günlük tahmin                                        | ![Maps](screenshots/maps.jpg) **Maps**: © OpenStreetMap katkıcıları                                                                                            |
| ![AisleRiot Solitaire](screenshots/solitaire.jpg) **AisleRiot Solitaire**: Klondike, ipucu ve geri alma                 | ![Mahjongg](screenshots/mahjongg.jpg) **Mahjongg**: her zaman çözülebilen dizilişler                                                                           |
| ![Masaüstü](screenshots/desktop.jpg) **Masaüstü**: uygulama simgeleri                                                   | ![Quadrapassel](screenshots/quadrapassel.jpg) **Quadrapassel**: düşen bloklar                                                                                  |
| ![App Grid](screenshots/grid.jpg) Klasörlü ve aramalı **App Grid**                                                      | ![Quick Settings](screenshots/quick.jpg) Alt menülü **Quick Settings**                                                                                         |

## Hızlı başlangıç

### GitHub Pages

`main`'e her push'ta `.github/workflows/pages.yml` uygulamayı Bun ile derleyip GitHub Pages'e yükler. Workflow
`SITE_URL`'i `https://mihrimatrix.github.io/ubuntu-react` olarak verir, böylece link önizlemeleri doğru görseli
bulur. Fork'ta kullanacaksan bu değeri kendi adresinle değiştir ve repo ayarlarında Pages kaynağını
"GitHub Actions" yap.

### Docker Compose

```bash
echo "SITE_URL=https://ubuntu.example.com" > .env   # isteğe bağlı, aşağıya bak
docker compose up -d --build
# http://localhost:8080 adresini aç ve herhangi bir parolayla giriş yap
```

| `.env` değişkeni | Varsayılan | Amaç                                                                                                                        |
| ---------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------- |
| `SITE_URL`       | boş        | Build sırasında gömülen genel URL; link önizlemeleri mutlak görsel URL'si alır (Facebook, LinkedIn, X ve Slack bunu ister). |
| `PORT`           | `8080`     | Sunucudaki port.                                                                                                            |

Container uygulamayı yalnızca düz HTTP ile sunar. Alan adı ve TLS için önüne bir reverse proxy koy.
Nginx Proxy Manager kullanıyorsan sunucunun IP'sine ve `PORT`'a (NPM aynı Docker ağındaysa `ubuntu-react:8080`'e)
yönlendiren bir Proxy Host ekle ve SSL sertifikasını orada al.

İmaj iki aşamalıdır: Bun bundle'ı derler, aynı Bun imajı da `server.ts`'yi `node_modules` olmadan, root olmayan
`bun` kullanıcısıyla çalıştırır. `HEALTHCHECK` tanımlıdır.

### Yerel geliştirme

Bun ya da npm (Node ≥ 22) yeterlidir. Bun, `devDependencies` içinde de bulunduğu için npm kullanırken ayrıca kurman
gerekmez.

```bash
bun install          # ya da: npm install
bun dev              # HMR'li geliştirme sunucusu (ya da: npm run dev)
bun test             # birim + happy-dom bileşen testleri
bun run check        # tip denetimi, lint, biçim, testler ve güvenlik taraması
bun run build        # dist/ içine production bundle (mutlak sosyal URL'ler için SITE_URL=…)
bun run e2e          # gerçek Chrome'da uçtan uca senaryo (`bun dev` açık olmalı)
bun run e2e:smoke    # bütün uygulamaları açar; ekran görüntüsü, App Center, snap ve gsettings'i dener
bun run e2e:mouse    # masaüstü ikonu ve pencere başlık çubuğu fare kontrolleri (başka sunucu için URL=…)
bun run shots        # her sahnenin ekran görüntüsünü e2e/shots/ içine kaydeder
```

`e2e`, `e2e:mouse` ve `shots`, kurulu Google Chrome'u `playwright-core` ile sürer (tarayıcı indirmez). Chrome
yoksa `CHROME=/yol/chromium` ile herhangi bir Chromium kullanılabilir.
README görselleri de aynı betikten gelir (sahneler dörder dörder çekilir, `JOBS=` ile değişir):

```bash
DIR=docs/screenshots EXT=jpg bun e2e/shot.ts overview files terminal editor dark grid quick \
  firefox viewer monitor calculator clocks mines appcenter diskusage desktopicons videos \
  desktop writer calc thunderbird rhythmbox weather maps solitaire mahjongg quadrapassel
SIZE=1200x630 DIR=public bun e2e/shot.ts overview && mv public/overview.png public/og.png
```

### Paketler ve güvenlik

Bütün paketler en son sürümdedir ve `bun audit` ile `npm audit` açık bulmaz. Dependabot haftalık güncelleme PR'ı
açar; `.github/workflows/pages.yml` her PR'da tip denetimi, lint, biçim ve testleri çalıştırır.

Tek istisna TypeScript'tir. `tsc` TypeScript 7'yi (`@typescript/native`) çalıştırır, ama typescript-eslint henüz 6.1'den
eski bir API ister. Bu yüzden `typescript` adı TypeScript 6'ya takma addır. `npm install`'ın verdiği ERESOLVE hatası
bu uyuşmazlıktan geliyordu.

Tek lockfile `bun.lock`'tur; `.npmrc` npm'in ikinci bir tane yazmasını engeller.

## Performans ve sunum

Bun'ın CSS bundler'ı her `url()`'i base64 olarak gömer; @fontsource'un tüm alt kümeleri bu yüzden 1,7 MB'lık CSS'e
dönüşüyordu. `build.ts` woff2 fontları yeniden ayrı dosyalara çıkarır ve woff yedeklerini atar. Tarayıcı da
`unicode-range` sayesinde yalnızca sayfanın kullandığı alt kümeleri indirir.

Duvar kâğıtları ve Yaru ikonları WebP'dir; Settings'teki önizlemeler ayrı küçük dosyalar kullanır. Masaüstünün ilk
yüklemesi yaklaşık 157 KB JS ve 16 KB CSS'tir (gzip).

Her uygulama `lazy()` ile yüklenir. CodeMirror (≈730 KB) ve xterm (≈580 KB), Text Editor ya da Terminal ilk kez
açılana kadar inmez.

Docker imajındaki `server.ts`, build sırasında gzip'lenen (seviye 9) dosyaların `.gz` kopyasını gzip kabul eden
istemciye gönderir. Hash'li dosyaları bir yıl `immutable` olarak önbelleğe aldırır, `index.html`'i her yüklemede
yeniden doğrulatır ve `X-Content-Type-Options` ile `Referrer-Policy` başlıklarını ekler. Olmayan dosyaya 404,
kodlanmış `..` içeren ya da bozuk kodlanmış yola 400 döner. Source map'ler imaja girmez.

## SEO ve link önizlemeleri

`index.html` açıklama, canonical URL, `theme-color`, SVG favicon, Open Graph ve Twitter kart etiketleri ile bir
`<noscript>` yedeği içerir. Önizleme görseli `public/og.png` (1200×630). Build, `%SITE_URL%` ifadesini `SITE_URL`
değeriyle değiştirir.

## Ek bağımlılıklar

| Paket                                                                                                         | Neden                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@codemirror/state`, `/view`, `/commands`, `/language`, `/search`, `lang-*`, `legacy-modes`, `theme-one-dark` | Editörün doğrudan kullandığı CodeMirror 6 parçaları. `legacy-modes` kendi paketi olmayan dilleri (shell, Go, Rust, SQL, TOML…) getirir.                                                                  |
| `@xterm/addon-webgl`                                                                                          | Resmi xterm renderer'ı. DOM renderer Ubuntu Sans Mono karakterlerini yanlış ölçüp sütunları kaydırıyordu (`neofetch`'te görünür); WebGL her karakteri kendi hücresine çizer. Desteklenmezse DOM'a döner. |
| `@happy-dom/global-registrator` (dev)                                                                         | `bun test` içindeki bileşen testleri için DOM.                                                                                                                                                           |
| `playwright-core` (dev)                                                                                       | e2e kontrolleri ve ekran görüntüleri için kurulu Chrome'u sürer.                                                                                                                                         |

## Mimari

```mermaid
flowchart LR
  subgraph Saf mantık, birim testli
    fs[os/fs.ts<br/>VFS]
    shell[lib/syntax + expand + shell + *-commands<br/>bash yorumlayıcısı]
    calc[lib/calc.ts<br/>shunting-yard]
    snap[lib/snap.ts, shell/desktopGrid.ts<br/>pencere ve ikon geometrisi]
    mines[lib/mines.ts, sudoku.ts, klondike.ts,<br/>mahjongg.ts, blocks.ts]
    office[lib/sheet.ts, odt.ts, ods.ts<br/>formüller ve OpenDocument]
  end
  store[(os/store.ts<br/>zustand + persist)]
  storage[os/storage.ts<br/>localStorage adaptörü]
  registry[apps/registry.ts<br/>AppDef listesi]
  shellui[shell/*<br/>Desktop, TopBar, Dock, Window,<br/>Overview, AppGrid, AltTab, Session]
  apps[apps/*<br/>lazy yüklenen bileşenler]
  keyboard[os/keyboard.ts<br/>kısayol tablosu]

  fs --> store
  store --> storage
  shell --> apps
  calc --> apps
  office --> apps
  snap --> shellui
  registry --> shellui
  registry --> apps
  store <--> shellui
  store <--> apps
  keyboard --> store
```

Uygulamalar, dock, App Grid, arama, "Open With" ve MIME yönlendirmesi `apps/registry.ts` içindeki `APPS`
listesinden okunur. Yeni bir uygulama eklemek için registry'ye bir kayıt ve bir bileşen dosyası yeter. Kısayollar
tek bir tabloda durur (`os/keyboard.ts`), sağ tık menüleri de tek bir `ContextMenu`'ye verilen düz dizilerdir.

VFS, kabuk, hesap makinesi, pencere geometrisi, Overview yerleşimi, Files'taki seçim ve sıralama, URL
normalleştirme ve Mines, testleri olan düz fonksiyonlardır. Arayüz bunları çağırır ve sonucu store'a yazar.

Store iki dosyada: `os/store.ts` VFS'i, ayarları, bildirimleri, oturumu ve menüleri tutar, `os/windows.ts` pencere
yöneticisinin dilimidir. Kalıcı olan yalnızca VFS, ayarlar, terminal geçmişi ve masaüstü ikon konumlarıdır; bunlar
`version` ve `migrate` ile saklanır. Storage adaptörü kalıcı bir şey değişmediyse yazmaz ve 5 MB'a yaklaşınca uyarır.
IndexedDB'ye geçmek istersen yalnızca `os/storage.ts`'yi değiştirmen gerekir.

Pencere taşıma ve boyutlandırma, masaüstü ikonu sürükleme ve masaüstünde dikdörtgen seçim `os/useDragResize.ts`
içindeki `track()`'i paylaşır. İşaretçi ancak sürükleme eşiği aşılınca yakalanır, bu yüzden düz tıklamalar başlık
çubuğundaki düğmelere ulaşır. Yakalandıktan sonra hareket iframe'lerin ve terminallerin üstünde de sürer. Pencere
sürüklenirken yalnızca CSS `transform` değişir; store'a `pointerup`'ta yazılır. `rect` her zaman pencerenin normal
geometrisini tutar, maksimize ve snap halleri bundan hesaplanır. Küçültülen pencereler mount'lu kalır, böylece
terminal geçmişi ve editörün geri alma geçmişi kaybolmaz.

Terminal'deki kabuk dört adımda çalışır: `lib/syntax.ts` satırı adımlara ayırır, `lib/expand.ts` değişkenleri ve
jokerleri açar, `lib/shell.ts` adımları bir kuyruktan yürütür, komutların kendisi `*-commands.ts` dosyalarındadır.
`if`, döngüler, fonksiyonlar ve betikler kendi adımlarını kuyruğun başına ekler. Bu sayede döngü içindeki bir `sleep`
terminali kilitlemeden bekler, sonsuz bir döngü de Ctrl+C ile durur.

Masaüstü ikonlarının ölçüleri, menüleri ve kısayolları Ubuntu'nun kullandığı Desktop Icons NG eklentisinin kaynağından
alındı. Izgara (`shell/desktopGrid.ts`) seçilen köşeden başlayarak sütun sütun dolar. İkonlar bırakıldıkları hücrede
kalır; hücre doluysa en yakın boş hücreye geçer. Seçim topluca sürüklenir ve bir klasöre, Files penceresine ya da
Çöp'e bırakılabilir. Dışarıdan bırakılan dosyalar işaretçinin altına yerleşir.

## Uygulamalar

Ubuntu 24.04'ün varsayılan masaüstünden Files, Terminal, Text Editor, Firefox, Thunderbird, LibreOffice Writer ve Calc,
Rhythmbox, Calculator, Image Viewer, Videos, Document Viewer, Settings, System Monitor, Clocks, App Center, Help,
Characters, Disk Usage Analyzer, Logs, Camera ve Software Updater vardır. Bunlar kaldırılamaz. Calendar, Weather, Maps,
Mines, Sudoku, AisleRiot Solitaire ve Mahjongg da kurulu gelir, ama App Center'dan ya da `snap remove` ile kaldırılabilir.
To Do, Sound Recorder ve Quadrapassel'i oradan ya da `snap install` ile sen kurarsın. Her biri Ubuntu 24.04'ün gönderdiği sürüme göre çizilir ve davranır; sürüm numaraları `apps/registry.ts`'te
durur ve uygulamanın About penceresinde görünür. F11, destekleyen uygulamaları tam ekran yapar.

Uygulamalar iki ortak katmanı kullanır. `shell/chrome.tsx` header bar yuvalarını, diyalogları, sürükleyerek
sıralanabilen sekme şeritlerini, segmentli seçicileri ve hata sınırını verir; bir uygulama çökerse masaüstü ayakta
kalır, pencerede "has stopped" mesajı çıkar. `shell/adw.tsx` libadwaita 1.5 parçalarını verir: About penceresi ve
Keyboard Shortcuts penceresi (Ctrl+?) açan ☰ ana menü, "Undo" eylemli toast'lar, boş durumlar için status page,
dar pencerede alta inen view switcher ve boxed-list tercih satırları.

| Uygulama                                    | Öne çıkanlar                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Files                                       | Nautilus 46: konum çubuğu ve breadcrumb, ızgara ve liste görünümü, süzgeçli arama, yer imleri, Move to / Copy to, zip sıkıştırma ve açma, Ctrl+Z ile geri alma, Çöp, Özellikler, sekmeler, gerçek bilgisayarla dosya alışverişi                                                                                           |
| Terminal                                    | GNOME Terminal 3.52: sekmeler, arama çubuğu, profil tercihleri. Bash gibi değişken, `$(…)`, joker, yönlendirme, here-doc, `if`/`for`/`while`/`case`, fonksiyon, `[[ ]]`, `(( ))`, `read`, `~/.bashrc` ve çalıştırılabilir betik; çok satırlı komut, Ctrl+R; `nano`, `less`, `top`, `watch`, `ping` ve 100'den fazla komut |
| Text Editor                                 | GNOME Text Editor 46: Open açılır listesi, sekmeler, "Save Changes?" uyarısı, yeniden yüklemede geri gelen taslaklar, ara/değiştir, satıra git, 20'den fazla dil, küçük harita, yazdırma, tercihler                                                                                                                       |
| Settings                                    | GNOME Settings 46 + Ubuntu Desktop paneli: Wi-Fi, Bluetooth, Displays, Sound, Power, Multitasking, Appearance, Apps, Notifications, Search, Keyboard ve diğerleri                                                                                                                                                         |
| Firefox                                     | Kimlik kutusu, öneri veren adres çubuğu, yer imi yıldızı ve çubuğu, geçmiş ve yer imi kenar çubuğu, arama motoru seçimi, yakınlaştırma, gizli pencere, kapatılan sekmeyi geri açma, sanal dosya sistemindeki sayfaları `file://` ile açma                                                                                 |
| Image Viewer                                | Loupe 46: ekran üstü önceki/sonraki ve yakınlaştırma düğmeleri, tam ekran, Image Properties paneli, döndürme, yazdırma, geri alınabilir çöpe atma, arka plan yapma, panoya kopyalama                                                                                                                                      |
| Videos                                      | Totem 43: ev klasöründeki video ve müzikler, zaman çubuğu, hız, tekrar, tam ekran                                                                                                                                                                                                                                         |
| Document Viewer                             | Evince 46: ev klasöründeki PDF'ler; sayfaları tarayıcının kendi PDF görüntüleyicisi çizer                                                                                                                                                                                                                                 |
| System Monitor                              | Sıralanabilir süreç tablosu, süreç ağacı ve sütun seçimi, End/Kill/Stop onayları, öncelik değiştirme, süreç özellikleri, CPU/bellek/ağ grafikleri, dosya sistemleri, güncelleme aralığı ve birim tercihleri                                                                                                               |
| Calculator                                  | Basic, Advanced, Financial, Programming ve Keyboard kipleri, saklanan geçmiş, değişkenler (`x = 5`), birim çevirme (`5 km in mi`); üst çubuktaki arama da hesap ve çevirme yapar                                                                                                                                          |
| Clocks                                      | Dünya saatleri, tekrar eden ve ertelenebilen alarmlar, turlu kronometre, zamanlayıcı; alarm ve zamanlayıcı pencere kapalıyken de çalar                                                                                                                                                                                    |
| Mines                                       | GNOME Mines 40: üç klasik alan ve özel boyut, chording, soru işareti bayrakları, klavyeyle oynama, duraklatma, alan başına en iyi on süre                                                                                                                                                                                 |
| App Center                                  | Kategoriler, arama, kurulum ilerlemesi, kaldırma; kurulan uygulama App Grid'e ve aramaya hemen gelir                                                                                                                                                                                                                      |
| Disk Usage Analyzer                         | Sanal dosya sisteminin gerçek klasör boyutları; açılır klasör ağacı, halka ve ağaç haritası grafikleri                                                                                                                                                                                                                    |
| Logs                                        | Oturumun günlüğü: uygulamalar, bildirimler, ağ, snap ve `sudo`; alana ve zamana göre arama, ayrıntılar, dışa aktarma. `journalctl` da aynısını okur                                                                                                                                                                       |
| Characters                                  | Kategoriler, son kullanılanlar, ada göre arama, kod noktası, panoya kopyalama                                                                                                                                                                                                                                             |
| Calendar                                    | Hafta ve ay görünümü, saatli ve tekrar eden etkinlikler, takvim renkleri, hatırlatıcılar; bugünküler üst çubuktaki takvimde de görünür                                                                                                                                                                                    |
| Sudoku                                      | Tek çözümlü bulmacalar, notlar, ipucu, geri alma, süre                                                                                                                                                                                                                                                                    |
| LibreOffice Writer                          | Metin belgeleri (`.odt`): paragraf stilleri, yazı tipleri, renkler, listeler, tablolar, görseller, bağlantılar, sayfa sonu, ara/değiştir, yazım denetimi, yakınlaştırma, yazdırma                                                                                                                                         |
| LibreOffice Calc                            | Hesap tabloları (`.ods`, `.csv`): birden çok sayfa, işlev önerili formüller, hücreleri tıklayarak formül yazma, doldurma tutamacı, sıralama, sayı biçimleri, satır ve sütun ekleme, ara/değiştir                                                                                                                          |
| Thunderbird                                 | Klasörler, okuma bölmesi, yazma penceresi, yanıtlama ve iletme, yıldızlar, arama, taslaklar. Posta sunucusu yoktur                                                                                                                                                                                                        |
| Rhythmbox                                   | Ev klasöründeki müzikler, etiketler, çalma kuyruğu, listeler, puanlar, internet radyosu; çalan parça üst çubuktaki takvimde de yönetilir                                                                                                                                                                                  |
| Weather                                     | Open-Meteo'dan saatlik ve 10 günlük tahmin, birden çok yer, °C ve °F                                                                                                                                                                                                                                                      |
| Maps                                        | OpenStreetMap haritası: sürükleme, yakınlaştırma, şehir arama, konumum, yıldızlı yerler                                                                                                                                                                                                                                   |
| Camera                                      | Bilgisayarın kamerasıyla fotoğraf ve video; `Pictures/Camera` ve `Videos/Camera` klasörlerine kaydeder                                                                                                                                                                                                                    |
| Sound Recorder                              | Mikrofon kaydı, dalga biçimi, oynatma; `Recordings` klasörüne kaydeder                                                                                                                                                                                                                                                    |
| To Do                                       | Listeler, tarihler, notlar, önem işareti                                                                                                                                                                                                                                                                                  |
| AisleRiot Solitaire, Mahjongg, Quadrapassel | Klondike (ipucu, geri alma, istatistik); her zaman çözülebilen Mahjongg; düşen bloklar ve en iyi puanlar                                                                                                                                                                                                                  |
| Help, Software Updater                      | Bu masaüstünü anlatan kısa kılavuz; güncelleme denetimi                                                                                                                                                                                                                                                                   |

### Masaüstündeki simgeler

Masaüstü, uygulamaların çoğu için bir simgeyle gelir; gerçek Ubuntu'da yalnızca ev klasörü durur. Bunlar gerçek `.desktop`
dosyalarıdır: taşınır, silinir, Text Editor'de açılır ve `os/launchers.ts`'teki `DESKTOP_APPS` listesinden oluşturulur.
Dock'ta ya da App Grid'de bir uygulamaya sağ tıklayınca "Add to Desktop" ve "Remove from Desktop" çıkar. Elle yazılan bir
`.desktop` dosyası, Ubuntu'daki gibi, "Allow Launching" seçilene kadar uygulama başlatmaz.

### İnternete bağlanan uygulamalar

| Uygulama  | Nereye bağlanır                                          | Ne gönderir                                                               |
| --------- | -------------------------------------------------------- | ------------------------------------------------------------------------- |
| Weather   | `api.open-meteo.com`, `geocoding-api.open-meteo.com`     | Seçilen yerin koordinatları, aranan ad. İlk açılışta saat diliminin şehri |
| Maps      | `tile.openstreetmap.org`, `geocoding-api.open-meteo.com` | Görünen harita kareleri, aranan ad                                        |
| Rhythmbox | Radio Paradise, KEXP, NPO ya da eklenen istasyon         | Yalnızca bir istasyon çalarken                                            |

Bu istekler uygulama açılınca başlar. Open-Meteo ücretsiz kullanımı ticari olmayan sitelerle sınırlar, OpenStreetMap da
yoğun trafiğe izin vermez ([kurallar](https://operations.osmfoundation.org/policies/tiles/)). Siteyi ticari amaçla ya da
çok ziyaretçiyle yayımlayacaksan kendi sağlayıcını kullan: `lib/weather.ts` ve `lib/mercator.ts`.

Varsayılanlar gerçek bir 24.04 kurulumunun `ubuntu-settings` paketinden okundu: sabitlenmiş uygulamalar, sağ alttan
dizilen masaüstü ikonları, kapalı sıcak köşe, açık ve koyu temada ayrı duvar kâğıdı, Ubuntu Sans yazı tipi.

GNOME'dan alınıp sonuna kadar çalışır hale getirilen davranışlar şunlar: seçim, ekran ya da pencere yakalayan ekran
görüntüsü aracı, geri sayımlı Power Off penceresi, sıcak köşe, Screen Blank süresi dolunca
otomatik kilit, kaçırılan bildirimleri sayan kilit ekranı, pencere menüsünde Always on Top ve Move to Workspace,
dock'un yüzen (panel olmayan) modu ve pencere önizlemeleri, sürükle-bırak ile çalışan Çöp ve OSD gösteren ses ve parlaklık tuşları. Tarayıcı
Battery Status API'yi destekliyorsa pil durumu da gerçektir.

## Bilinen kısıtlar

- Birçok site `X-Frame-Options` ya da CSP `frame-ancestors` gönderdiği için iframe içinde açılmaz (Google, GitHub,
  ubuntu.com, MDN, kernel.org…). Firefox bu durumda "Open in New Tab" düğmeli bir hata sayfası gösterir. Ana sayfa
  ve yer imlerinde yalnızca gömülmeye izin verdiğini doğruladığım siteler var (Wikipedia, OpenStreetMap, DuckDuckGo
  HTML, Internet Archive, Hacker News, info.cern.ch, wiki.ubuntu.com). Başka origin'den gelen bir sayfanın içinde
  gezinince adres çubuğu güncellenmez.
- Super, Alt+Tab, Alt+F4 ve Ctrl+Alt+T'yi işletim sistemi ya da tarayıcı önce yakalayabilir. Tam ekranda
  Chromium'un Keyboard Lock API'si bunları sayfaya iletir. Her kısayolun tarayıcıyla çakışmayan bir karşılığı da var
  ve Settings › Keyboard'da listelenir; örneğin Etkinlikler için Ctrl+Shift+Space, Alt+Tab için Alt+\`.
- System Monitor'deki süreçler ve CPU, bellek ve ağ değerleri gerçek değildir. Süreç listesi açık pencerelerden ve
  Ubuntu'nun tipik servislerinden türetilir. File Systems sekmesi tarayıcının depolama tahminini
  (`navigator.storage.estimate`) gösterir.
- Clocks'taki alarmlar ve zamanlayıcılar yalnızca sekme açıkken çalar. Arka plandaki sekmelerde tarayıcı
  zamanlayıcıları yavaşlatabildiği için bildirim birkaç saniye gecikebilir.
- Ekran görüntüsü tarayıcının ekran paylaşımı API'siyle alınır, bu yüzden her seferinde tarayıcı izin sorar. Kayıt
  yerden kazanmak için PNG değil WebP'dir.
- App Center, `apt` ve Software Updater gerçek bir depoya bağlanmaz; yalnızca bu projedeki uygulamaları tanır.
- Terminal'de diziler, `trap`, iş denetimi (`fg`, `bg`) ve dosya indiren komutlar (`curl`, `wget`) yoktur. Tarayıcı ICMP
  gönderemediği için `ping`'in yanıtları temsilidir.
- Thunderbird'ün posta sunucusu yoktur: kendine yazdığın ileti gelir, başka adrese yazılan geri döner.
- Maps'te arama şehir ve bölge düzeyindedir; sokak ve adres aranmaz, yol tarifi yoktur.
- Writer ve Calc yalnızca OpenDocument (Calc ayrıca CSV) açar; `.docx` ve `.xlsx` açılmaz. Başka programların yazdığı
  belgelerde bu uygulamaların tanımadığı öğeler (dipnot, grafik, sayfa stili) kaydedince kaybolur.
- Camera ve Sound Recorder tarayıcıdan izin ister ve yalnızca HTTPS'te ya da `localhost`'ta çalışır.
- `localStorage` yaklaşık 5 MB'tır ve metin dosyaları orada durur. Gerçek bilgisayardan getirilen görsel, müzik, video ve
  PDF'ler IndexedDB'ye yazılır; bu sınıra girmezler.
- Videos ve Document Viewer dosyayı tarayıcıya çizdirir; yalnızca tarayıcının tanıdığı biçimler açılır.
- Masaüstü istemci tarafında çizildiği için JavaScript çalıştırmayan arama motoru botları yalnızca meta
  etiketlerini ve `<noscript>` metnini görür.

## Lisans ve emeği geçenler

Kod MIT lisanslıdır. İkonlar [Yaru](https://github.com/ubuntu/yaru) ikon temasından, duvar kâğıtları Ubuntu 24.04'ün
`ubuntu-wallpapers` paketlerinden gelir. İkisi de CC BY-SA 4.0 lisanslıdır; yazarları
`public/yaru-icons/LICENSE.md`, `public/wallpapers/LICENSE.md` ve uygulamadaki Help › Credits sayfasındadır. Fontlar
@fontsource üzerinden gelen Ubuntu Sans ve Ubuntu Sans Mono'dur.

Harita verisi © OpenStreetMap katkıcıları (ODbL), hava durumu Open-Meteo.com'dandır (CC BY 4.0).

Firefox ve Thunderbird adları ve logoları Mozilla Foundation'ın, LibreOffice The Document Foundation'ın ticari markasıdır.
Bu logolar CC BY-SA kapsamında değildir.

Ubuntu ve Circle of Friends logosu Canonical Ltd.'nin ticari markalarıdır. Bu kişisel ve eğitim amaçlı bir projedir;
Canonical, Mozilla ya da The Document Foundation ile bağlantılı değildir ve onlar tarafından onaylanmamıştır.
