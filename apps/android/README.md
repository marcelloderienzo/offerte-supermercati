# Offerte Supermercati — APK Android (Capacitor)

App Android vera, installabile sul telefono, costruita con **Capacitor 6**
(open-source, gratuito) attorno alla PWA in `../pwa/`. Niente EAS a pagamento,
niente account Expo, niente store: l'APK si installa direttamente dal file.

- **Package:** `it.offerte.supermercati` — **Versione:** 1.2.0 (versionCode 5)
- **APK release (firmata, verificata con apksigner v1+v2, stessa firma
  delle versioni precedenti: si installa sopra senza disinstallare):**
  `android/app/build/outputs/apk/release/app-release.apk` —
  **3.513.129 byte (3,4 MB)**, SHA-256
  `aa5dca357cb429263401fc921435d7310356fe8490af71dcf82b2486a6fa1c1e`,
  build `assembleRelease --offline` riuscita l'11/12/2026 (BUILD SUCCESSFUL).
- **Copia per la consegna (release):**
  `~/workspace/offerte-app/Offerte-Supermercati-1.2.0.apk`
- **Verifica eseguita:** `aapt2 dump badging` → package
  `it.offerte.supermercati`, versionCode 5, versionName 1.2.0, minSdk 22,
  targetSdk 34, permessi INTERNET + ACCESS_FINE_LOCATION +
  ACCESS_COARSE_LOCATION, label "Offerte Supermercati"; `unzip -l`
  → 542 file; `apksigner verify` → v1+v2 OK, 1 firmatario, stessa
  impronta SHA-256 delle versioni precedenti (`a3dd2a9b…5dba`).
  Screenshot headless light/dark di Home/Risultati/Dettaglio/Lista/
  Impostazioni in `../../screenshots-v110/`; backend 74/74 test.

## Cosa funziona OFFLINE (senza backend)

L'APK include i dati embedded in `../pwa/src/data/offers-embedded.json`:
**125 offerte reali PromoQui di Roma, refresh dell'11/12/2026**
(9 catene: Eurospin 21, Pam 19, MD 15, Todis 15, Lidl 15, Tigre 14,
Penny 12, Carrefour 9, Conad 5; Coop/Tuodì/Aldi a 0 — pagine senza
prodotti strutturati, segnalate in Impostazioni).

Funziona senza rete e senza backend:
- home search-first, ricerca fuzzy con suggerimenti e sinonimi
- Hero Card con badge sconto, prezzo €/kg-L onesto (verificati prima,
  offerte al pezzo/peso non indicato separate in coda)
- ordinamenti: più conveniente (€/kg-L), più vicino, in scadenza, sconto %
- GPS nativo con fallback browser; posizione/raggio in bottom sheet;
  distanze stimate con prefisso ~
- dettaglio offerta in bottom sheet con Indicazioni e + Lista
- lista spesa raggruppata per supermercato con subtotali, totale,
  risparmio, checkbox "nel carrello" e condivisione
- tema Chiaro/Scuro/Sistema, icone Lucide, cache offerte in IndexedDB

L'icona Aggiorna scarica in silenzio da GitHub Pages e mostra un
breve messaggio; in caso di errore un banner non tecnico con Riprova.
Un refresh vuoto/invalido non cancella mai i dati buoni.

## Installazione sul telefono

1. Copia `Offerte-Supermercati-1.2.0.apk` sul telefono (USB, Drive, Telegram, …).
2. Sul telefono apri il file APK e consenti **"Installa app sconosciute"**
   per l'app che lo apre (Chrome / Gestore file).
3. Apri "Offerte Supermercati" e concedi il permesso **Posizione**
   quando lo chiede (serve per "Più vicino a me" e per le distanze).
   Senza GPS puoi inserire città/CAP manualmente.
4. Per aggiornare l'app: installa la nuova versione sopra la vecchia
   (stesso package, i dati della lista spesa restano).

## Refresh giornaliero — lo fa GitHub Actions, l'app scarica in silenzio

**v1.2.0 — volantini completi, negozi reali OSM, elettronica e statistica di copertura in Impostazioni. Nessuna configurazione richiesta.** Ogni mattina
(~06:30 ora di Roma in inverno / 05:30 UTC; 07:30 in estate)
**GitHub Actions fa tutto da solo**
(`.github/workflows/update-offers.yml`): refresh PromoQui,
validazione del dataset e aggiornamento di `docs/offers.json` +
`docs/meta.json`. Premendo l'icona **Aggiorna**, l'app scarica in
background dall'URL di produzione predefinito
`https://marcelloderienzo.github.io/offerte-supermercati/offers.json`
in silenzio: nessuna pagina GitHub visibile, nessun nome utente da
scrivere. In avvio, se sono passate più di 6 ore, controlla
`meta.json` e si aggiorna da sola se ci sono dati nuovi.

Il pulsante **non** avvia GitHub Actions direttamente: servirebbe un
token GitHub segreto dentro l'APK, estraibile da chiunque.
**Nell'app non c'è nessun token**; Actions gira in schedulazione e
l'app scarica il risultato già pronto. L'override username è solo in
Impostazioni → Avanzate (con "Salva e testa connessione"); se
fallisce, l'app ricade sull'URL di produzione.
Catena: `backend (VITE_API_URL)` → `override Avanzate` →
`URL di produzione GitHub Pages` → `VITE_OFFERS_URL` →
`embedded / ultimo dataset buono in IndexedDB`.

**Test 11/12/2026:** refresh reale PromoQui 60 → **125 offerte**
(categorie atomiche espanse a 92 voci + fallback macrocategoria +
peso dal testo OCR del volantino); backend **74/74 test**; refresh
end-to-end in Chrome headless contro server locale same-origin con
lo stesso codice (la sandbox blocca il cross-origin verso github.io;
l'URL Pages reale è verificato live separatamente).

**Via backend online (alternativa).** Per avere ogni giorno i prezzi
aggiornati serve il backend online:

1. Ospita il backend (`~/workspace/offerte-app/backend/`) su un hosting HTTPS
   gratuito (es. Render / Fly.io free tier) con `PROMOQUI_ENABLED=true`.
2. Ricostruisci la PWA con `VITE_API_URL=https://<tuo-backend>` e rifai
   `npx cap sync android` + build APK. L'app userà allora il backend
   (`/api/offers`, `/api/refresh`) e il pulsante Aggiorna funzionerà davvero.
3. In alternativa, refresh automatico lato server:
   `30 6 * * * node backend/scripts/refresh-daily.mjs` (06:30 Roma in inverno).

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
~/gradle-8.2.1/bin/gradle -I ../gradle-init-local-repo.gradle assembleDebug --offline --no-daemon --max-workers=1
~/gradle-8.2.1/bin/gradle -I ../gradle-init-local-repo.gradle assembleRelease --offline --no-daemon --max-workers=1
```

Serve il repo locale `~/maven-local` (dipendenze scaricate con `curl`)
+ init script passato esplicitamente con `-I ../gradle-init-local-repo.gradle`
(in questa VM `~/.gradle/init.d/` non viene caricato; la forma corretta
è `gradle.allprojects { ... }`). Se manca Java: `apt install
openjdk-17-jdk-headless` (il JDK in /usr è effimero). Memoria Gradle:
`-Xmx768m -XX:MaxMetaspaceSize=256m` in `gradle.properties`
(384m/128m danno `OutOfMemoryError: Metaspace` in questa VM).
