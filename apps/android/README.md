# Offerte Supermercati — APK Android (Capacitor)

App Android vera, installabile sul telefono, costruita con **Capacitor 6**
(open-source, gratuito) attorno alla PWA in `../pwa/`. Niente EAS a pagamento,
niente account Expo, niente store: l'APK si installa direttamente dal file.

- **Package:** `it.offerte.supermercati` — **Versione:** 1.0.1 (versionCode 2)
- **APK release (firmata, verificata con apksigner v1+v2, stessa firma della
  v1.0.0: si installa sopra senza disinstallare):**
  `android/app/build/outputs/apk/release/app-release.apk` —
  **3,4 MB**, SHA-256
  `07e9196c30cd6e4ced662a7a96b163ccb678ed4e5dd0e4aa84e4170c474c3aca`,
  build riuscita `assembleRelease --offline` il 11/12/2026 ore 00:09.
- **Copia per la consegna (release):**
  `~/workspace/offerte-app/Offerte-Supermercati-1.0.1.apk`
- **Verifica eseguita:** `aapt2 dump badging` → package
  `it.offerte.supermercati`, versionCode 2, versionName 1.0.1, minSdk 22,
  targetSdk 34, permessi INTERNET + ACCESS_FINE_LOCATION +
  ACCESS_COARSE_LOCATION, label "Offerte Supermercati"; `unzip -l`
  → 543 file, assets web presenti (codice nuovo con `offers-cache-v1`
  e `hosted-json` verificato nel bundle);
  `apksigner verify` → v1+v2 OK, 1 firmatario, stessa impronta SHA-256
  della v1.0.0. PWA in preview (HTTP 200): UN solo messaggio di stato,
  "Raggio: 5 km" intero, fondo pagina sopra la tabbar; refresh via file
  JSON pubblico testato end-to-end (vedi sotto).
  I dati embedded sono gli stessi dell'APK (refresh 10/12/2026 23:03 UTC).

## Cosa funziona OFFLINE (senza backend)

L'APK non può parlare con `localhost:3001`, quindi la PWA include i dati
embedded in `../pwa/src/data/offers-embedded.json`: **64 offerte reali PromoQui
di Roma, refresh del 10/12/2026 ore 23:03 UTC** (9/12 catene: Pam 12, MD 10,
Lidl 10, Eurospin 9, Todis 9, Penny 6, Conad 4, Tigre 3, Carrefour 1;
Coop/Tuodì/Aldi a 0 — pagine senza prodotti strutturati).

Funziona senza rete e senza backend:
- ricerca per nome/prodotto atomico con completamento automatico
- Hero Card con l'offerta migliore (prezzo, €/kg-L, supermercato, distanza)
- ordinamenti: prezzo €/kg-L, più vicino, in scadenza
- geolocalizzazione GPS nativa (Capacitor Geolocation, permesso
  `ACCESS_FINE_LOCATION`) con fallback al GPS del browser; distanze calcolate
  lato client (Haversine) dal GPS
- selezione manuale città/CAP + raggio 1/3/5/10 km
- scheda offerta con validità, navigatore Google Maps e "+ lista spesa"
- lista della spesa smart (localStorage), raggruppata per supermercato
- Light/Dark mode

L'app mostra UNA sola riga di stato, es. *"Dati PromoQui del 11/12/2026 ·
64 offerte · offline"* (data, numero offerte, fonte).
Il pulsante **"Aggiorna offerte"** mostra **UN solo messaggio**: se
l'aggiornamento riesce, "Aggiornato … — N offerte da PromoQui"; se non
c'è niente da cui aggiornare, una sola riga onesta — mai più "refresh
a 0" + "nessun backend" + "catene fallite" insieme. Un refresh a 0
offerte non cancella mai i dati buoni: restano salvati sul telefono.

## Installazione sul telefono

1. Copia `Offerte-Supermercati-1.0.1.apk` sul telefono (USB, Drive, Telegram, …).
2. Sul telefono apri il file APK e consenti **"Installa app sconosciute"**
   per l'app che lo apre (Chrome / Gestore file).
3. Apri "Offerte Supermercati" e concedi il permesso **Posizione**
   quando lo chiede (serve per "Più vicino a me" e per le distanze).
   Senza GPS puoi inserire città/CAP manualmente.
4. Per aggiornare l'app: installa la nuova versione sopra la vecchia
   (stesso package, i dati della lista spesa restano).

## Refresh giornaliero (dati freschi) — SENZA ricreare l'app

**v1.0.1 — via file JSON pubblico (GitHub Pages, gratis, consigliata).**
I prezzi nuovi viaggiano in `docs/offers.json`, aggiornato ogni mattina
da GitHub Actions (`.github/workflows/update-offers.yml`, ore ~07:30
Europe/Rome). L'app lo scarica da sola: catena `backend (VITE_API_URL)`
→ `file JSON (VITE_OFFERS_URL)` → `embedded` → `ultimo dataset buono
in localStorage`.

Configurazione una tantum (una volta sola, poi basta — dettagli nel
README principale, §5.4): crea un repo GitHub **pubblico**, fai push di
questa cartella, attiva Pages sulla cartella `/docs`, ricostruisci la
PWA **una sola volta** con
`VITE_OFFERS_URL=https://TUO-UTENTE.github.io/offerte-supermercati/offers.json`
(sostituisci `TUO-UTENTE` con il tuo utente GitHub) e rifai l'APK.
Da quel momento i prezzi si aggiornano da soli ogni giorno.

Test end-to-end fatto l'11/12/2026 in questa VM: PWA compilata con
`VITE_OFFERS_URL` verso un server locale che serviva `docs/offers.json`
(come farebbe GitHub Pages) — click su "Aggiorna offerte" →
"Aggiornato 11/12/2026 — 64 offerte da PromoQui · non aggiornate: Coop,
Tuodì, Aldi", 64 offerte salvate in localStorage, ricerca "latte" con
Hero Card funzionante. (Nota: in questa sandbox Chrome non riesce a
fare fetch cross-origin verso altri server locali — limite dell'ambiente
di test, non dell'app: da telefono, GitHub Pages è un normale HTTPS
pubblico e il fetch funziona. La prova same-origin qui sopra usa lo
stesso identico codice.)

**Via backend online (alternativa).** Per avere ogni giorno i prezzi
aggiornati serve il backend online:

1. Ospita il backend (`~/workspace/offerte-app/backend/`) su un hosting HTTPS
   gratuito (es. Render / Fly.io free tier) con `PROMOQUI_ENABLED=true`.
2. Ricostruisci la PWA con `VITE_API_URL=https://<tuo-backend>` e rifai
   `npx cap sync android` + build APK. L'app userà allora il backend
   (`/api/offers`, `/api/refresh`) e il pulsante Aggiorna funzionerà davvero.
3. In alternativa, refresh automatico lato server:
   `30 7 * * * node backend/scripts/refresh-daily.mjs`.

Generare il file JSON a mano (locale):
`node backend/scripts/publish-offers.mjs` (con `--also-embedded`
aggiorna anche i dati offline dell'APK).

Senza chiave ShopFully (livello 1, accordo commerciale) il refresh usa il
livello 2 — pagine pubbliche PromoQui (JSON-LD/`__NEXT_DATA__`) — e copre
solo i prodotti in evidenza per catena, non l'intero volantino.

## Come è stato costruito (toolchain gratuita, in questa VM)

- **JDK 17** (OpenJDK 17.0.21, `apt install openjdk-17-jdk-headless`)
- **Android SDK** in `~/android-sdk` (persistente): Command Line Tools
  scaricati da Google, poi `platform-tools`, `platforms;android-34`,
  `build-tools;34.0.0` (lo `sdkmanager` in questa sandbox fallisce per il
  proxy egress con autenticazione a rotazione: i pacchetti sono stati
  scaricati con `curl` e scompattati a mano; licenze accettate in
  `~/android-sdk/licenses/`).
- **Gradle 8.2.1** scaricato con `curl` in `~/gradle-8.2.1` (il wrapper
  `gradlew` fallisce per lo stesso motivo proxy).
- **Capacitor 6.2.4** (`@capacitor/core`, `cli`, `android`, `geolocation`).
- **Dipendenze Gradle/Maven**: scaricate con `curl` nel repo locale
  `~/maven-local` (script `/tmp/resolve_deps.py`, non conservato nel
  progetto) e iniettate con l'init script `~/.gradle/init.d/local-repo.gradle`
  (copia di riferimento: `gradle-init-local-repo.gradle` in questa cartella).
  Su un PC normale NON serve nulla di tutto questo: basta JDK 17 + SDK +
  `npx cap sync android && ./gradlew assembleDebug`.
- **Problemi di rete di questa sandbox, documentati per chi ricostruisce:**
  1. Java in dual-stack IPv6 instrada anche le connessioni loopback
     (Gradle daemon) verso il proxy egress → si risolve con
     `-Djava.net.preferIPv4Stack=true` (in `gradle.properties`).
  2. Il proxy fa MITM TLS con CA propria → truststore creato con
     `keytool` da `/run/hatch/egress-tls/hatch-egress-ca.pem`
     (`~/egress-truststore.p12`, password `changeit`, solo per la build).
  3. La password del proxy ruota a ogni chiamata → Gradle non riesce a
     scaricare le dipendenze in modo affidabile: da qui il repo locale.

## Firma release

La release è firmata con un keystore **generato localmente solo per
questo build** (`android/offerte-release.keystore`, alias `offerte`,
password `offerte2026` per keystore e chiave — documentata in
`android/keystore.properties`, usata da `app/build.gradle` solo se il
file esiste). Impronta SHA-256 del certificato:
`A3:DD:2A:9B:52:7E:F9:98:5B:E1:EF:05:11:D0:E7:B3:BE:34:1C:EE:0C:F6:D2:F4:F4:6C:B4:59:A9:6C:5D:BA`
(RSA 2048, validità 25 anni, CN=Offerte Supermercati, Roma).
**NON è una firma di produzione**: non usarla per pubblicare sul Play
Store. Per una firma di produzione serve un keystore custodito
separatamente e un account Google Play. Il debug APK è firmato
automaticamente con il debug keystore di Gradle.

## Ricostruire l'APK (in questa VM)

```bash
cd ~/workspace/offerte-app/apps/pwa && npm run build
cd ../android && npx cap sync android
cd android
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
export GRADLE_OPTS="-Djava.net.preferIPv4Stack=true -Djavax.net.ssl.trustStore=/home/hatch/egress-truststore.p12 -Djavax.net.ssl.trustStorePassword=changeit -Djavax.net.ssl.trustStoreType=PKCS12"
~/gradle-8.2.1/bin/gradle assembleDebug --offline --no-daemon --max-workers=1
~/gradle-8.2.1/bin/gradle assembleRelease --offline --no-daemon --max-workers=1
```

Serve il repo locale `~/maven-local` (dipendenze scaricate con `curl`,
script `/tmp/resolve_deps.py`) + init script
`~/.gradle/init.d/local-repo.gradle` (copia di riferimento
`gradle-init-local-repo.gradle` in questa cartella). Memoria Gradle:
`-Xmx768m -XX:MaxMetaspaceSize=256m` in `gradle.properties`
(384m/128m danno `OutOfMemoryError: Metaspace` in questa VM).
