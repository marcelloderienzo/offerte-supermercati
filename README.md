# Offerte Supermercati — app mobile (PWA) + backend scraper PromoQui

App mobile vera, installabile sul telefono, per cercare e confrontare le
migliori offerte dei supermercati a Roma (e in qualsiasi città), partendo
dai dati di PromoQui.

> **Stato v1 — PWA funzionante con refresh reale testato.**
> Il refresh reale da PromoQui pubblico funziona: test del 10 dic 2026,
> ore 21:26 Roma → **67 offerte reali da 9/12 catene** (vedi
> `backend/REFRESH_REPORT.md`). Il dataset in `data/seed-offers.json`
> (123 offerte) resta solo come **fallback** se il refresh reale trova
> 0 offerte, ed è marcato in UI con il badge «Dati demo». **Non sono
> dati live PromoQui.** Il livello ottimale (API ufficiale ShopFully)
> richiede invece una chiave autorizzata — vedi §5.1.
>
> **APK Android v1.2.0 (11 dic 2026):**
> [`Offerte-Supermercati-1.2.0.apk`](Offerte-Supermercati-1.2.0.apk) —
> release firmata (stessa firma delle versioni precedenti: si installa
> sopra senza disinstallare), package `it.offerte.supermercati` v1.2.0,
> con **2.417 offerte reali PromoQui embedded (Roma, refresh 11/12/2026)**
> da 31 catene con offerte (supermercati + elettronica) e 679 negozi reali OSM — funziona offline: ricerca fuzzy, Hero Card, ordinamenti
> onesti €/kg-L, GPS, lista spesa con condivisione.
> **Nessuna configurazione richiesta:** l'app si aggiorna da sola da
> `https://marcelloderienzo.github.io/offerte-supermercati/offers.json`
> (URL di produzione predefinito). **GitHub Actions fa il lavoro ogni
> mattina da solo (~06:30 Roma in inverno / 05:30 UTC); nessuno deve
> fare calcoli giornalieri** (vedi §5.4). L'override username è solo in
> Impostazioni → Avanzate. Dettagli in
> [`apps/android/README.md`](apps/android/README.md).

## Novità v1.2.0 — volantini completi, negozi reali, copertura (11 dic 2026)

- **Volantini completi PromoQui, non solo prodotti in evidenza:** lo scraper
  scopre i singoli volantini attivi di ogni catena a Roma
  (`/volantino/<slug>/<id>`, fino a 6 utili per catena) e ne legge tutti i
  prodotti strutturati. Refresh reale 11/12/2026: **2.417 offerte caricate
  da 89 volantini attivi, 35 catene tentate** (28 complete, 3 parziali,
  4 fallite: Tuodì e Aldi senza volantino attivo a Roma su PromoQui,
  Bruno e Gaer con volantino senza prodotti leggibili). Prima: 125.
- **Elettronica inclusa:** Unieuro, MediaWorld, Euronics, Expert, Trony,
  Comet (+ Bruno/Gaer tentate) con macrocategoria Elettronica in home.
- **Negozi reali OpenStreetMap:** 679 negozi a Roma con coordinate reali
  (`data/stores-roma.json`, generato da `backend/scripts/fetch-stores-osm.mjs`
  via Overpass; © OpenStreetMap contributors, licenza ODbL). L'app calcola
  la distanza dal **negozio reale più vicino** della catena; dove OSM non ha
  negozi per quella catena (es. Famila, Dpiù) la distanza resta stimata e
  marcata con `~`.
- **Statistica di copertura in Impostazioni:** offerte caricate su prodotti
  diversi trovati nelle fonti lette, variazione rispetto all'ultimo
  aggiornamento, per catena (supermercati ed elettronica) caricate/fallite
  con motivo in parole povere e sezione "Non più caricate". I dati stanno
  in `coverage` dentro `docs/offers.json` e `docs/meta.json`, quindi il
  robot giornaliero li aggiorna da solo con la riga esistente
  `git add docs/offers.json docs/meta.json` — nessun nuovo file da
  committare. Onestà: "trovate" = prodotti visti nelle pagine lette, non
  il totale reale PromoQui (non misurabile); i duplicati rimossi sono
  contati a parte e non abbassano la percentuale.
- **Limiti rimasti:** PromoQui espone al massimo ~50 prodotti strutturati
  per volantino; molti titoli elettronica sono solo marca+modello e non
  vengono riconosciuti (scartati e contati, mai inventati); distanze in
  linea d'aria; firma APK locale, non Play Store.

## 1. Stack scelto — e perché

| Pezzo | Scelta | Perché |
|---|---|---|
| Frontend | **PWA mobile-first: Vite + React + TypeScript + CSS proprio** | Installabile su Android e iOS senza store, aggiornabile subito, avvolta con Capacitor per l'APK Android. Niente UI finta: componenti reali collegati alle API. |
| Backend | **Node + TypeScript + Express** | Endpoint puliti, modulo scraper isolato, tipi condivisi con la PWA. |
| Provider dati | **3 livelli in `backend/src/providers/` + `scraper/`** | (1) ShopFully Delivery API ufficiale — serve chiave; (2) PromoQui pubblico — fetch server-side + parsing JSON-LD/`__NEXT_DATA__` (funziona oggi); (3) seed demo solo se 1 e 2 danno 0 offerte. Mai dati inventati. |
| Tipi condivisi | `shared/types.ts` | Offer, Store, Location, filtri: una sola fonte di verità per PWA e backend. |
| Nativo | **Capacitor 6** (`apps/android/`) | APK Android vera senza store né servizi a pagamento. |

**Perché non React Native subito:** la PWA si installa oggi sul telefono
di Marcello senza account sviluppatore, build store o review, e Capacitor la avvolge in un APK installabile.

## 2. Architettura

```
┌────────────────────── PWA (apps/pwa) ──────────────────────┐
│ Home search-first · LocationBar (GPS/manuale + raggio)     │
│ SearchResults (Hero Card + ordinamenti) · OfferDetail       │
│ ShoppingList smart (localStorage, raggruppata per store)   │
│  ↓ fetch SOLO verso /api/* (mai verso PromoQui: CORS)       │
└──────────────────────────────┬──────────────────────────────┘
                               │ HTTP
┌────────────────────── Backend (backend/) ──────────────────┐
│ GET /api/health · /api/offers · /api/search/suggest         │
│ GET /api/stores · GET /api/categories · POST /api/refresh   │
│  ↓                                                          │
│ categorize.ts (pipeline 3 livelli, pura e testata)          │
│ providers/index.ts (orchestratore: prova 1, poi 2, poi 3)  │
│  ├─ providers/shopfully.ts (Livello 1, API ufficiale)      │
│  └─ scraper/promoqui.ts (Livello 2, pagine pubbliche)       │
│  ↓                                                           │
│ ShopFully Delivery API (se SHOPFULLY_API_KEY) · PromoQui    │
│  ↓ se 1 e 2 danno 0 offerte                                 │
│ data/seed-offers.json (fallback DEMO, dichiarato)           │
└─────────────────────────────────────────────────────────────┘
```

### Pipeline di categorizzazione (3 livelli)

1. **Macrocategoria** — Latticini, Bibite, Dispensa, Carne e Pesce,
   Ortofrutta, Surgelati, Casa, Igiene.
2. **Categoria Atomica** — Latte, Ricotta, Mozzarella, Coca-Cola, Fanta,
   Pasta, Olio EVO… (`backend/src/categorize.ts`, catalogo con keyword;
   il match più lungo vince).
3. **Dettaglio Prodotto** — brand, formato (`parseQuantity`: "500 g",
   "1 L", "6x330 ml"), prezzo assoluto, prezzo normalizzato €/kg o €/L
   (`pricePerUnit`), supermercato, indirizzo, distanza in km
   (`haversineKm`), scadenza offerta.

La home **non** elenca le atomiche: alimentano la ricerca con
completamento automatico istantaneo (`GET /api/search/suggest`).

## 3. Avvio rapido

```bash
# Backend (porta 3001)
cd backend && npm install && npm run build && npm start
# in un altro terminale — PWA (porta 5173, proxy /api -> backend)
cd apps/pwa && npm install && npm run build && npm run preview
# oppure in sviluppo: npm run dev
# Test backend
cd backend && npm test
```

Verifica rapida:

```bash
curl "http://localhost:3001/api/health"
curl "http://localhost:3001/api/offers?lat=41.9028&lng=12.4964&radius_km=5&q=latte&sort=best"
curl "http://localhost:3001/api/search/suggest?q=ric"
```

## 4. Installare la PWA sul telefono

La PWA va servita via HTTPS (o `localhost` in sviluppo). Poi:

- **Android (Chrome):** apri l'URL della PWA → menu ⋮ → «Installa app» /
  «Aggiungi a schermata Home». Icona e avvio a tutto schermo.
- **iPhone (Safari):** apri l'URL → Condividi → «Aggiungi a Home».
  (Su iOS il service worker ha limiti noti: l'app funziona, l'offline
  completo è ridotto.)
- Per uso reale serve un hosting HTTPS per la PWA + il backend
  raggiungibile (es. VPS / Render / Fly.io): imposta `VITE_API_URL`
  con l'URL del backend prima di `npm run build`.

## 5. Perché PromoQui ci riesce e noi (quasi) — la soluzione ottimale

**La risposta breve:** PromoQui non fa scraping. PromoQui **è** ShopFully
SpA: i retailer le mandano direttamente volantini e feed (accordi
commerciali, pubblicità a pagamento). Noi non abbiamo quel feed — leggiamo
le pagine pubbliche che PromoQui espone. La soluzione ottimale è quindi
**diventare noi stessi un destinatario autorizzato dei dati**, non
aggirare blocchi. L'app è costruita a 3 livelli, in quest'ordine:

| Livello | Fonte | Stato |
|---|---|---|
| **1 — ShopFully Delivery API (ufficiale)** | Volantini + negozi con coordinate reali, aggiornati ogni ora | Serve chiave autorizzata (vedi §5.1) |
| **2 — PromoQui pubblico** | Pagine volantino pubbliche, parsing JSON-LD + `__NEXT_DATA__` lato server | **Funziona oggi: 67 offerte reali, test 10 dic 2026** |
| **3 — Seed demo locale** | `data/seed-offers.json` (123 offerte) | Solo se 1 e 2 danno 0 offerte; dichiarato in UI |

Un refresh che trova 0 offerte **non cancella mai** i dati buoni già in
memoria: resta l'ultimo dataset valido e il report lo dichiara.

### 5.1 Livello 1 — ShopFully Delivery API (la via ottimale e stabile)

La stessa ShopFully espone i dati ai publisher autorizzati con la
Delivery API. Documentazione (GitBook, riservata agli autorizzati — la
pagina diretta risponde 401 senza accesso):
<https://shopfully.gitbook.io/api-integration-getting-started-for-publishers/>

- Content API stage: `https://delivery.ws-stage.offerista.com/offers`
- Content API produzione: `https://delivery.offerista.com/offers`
- Doc endpoint: `https://delivery.offerista.com/documentation/index.html`
- Endpoint documentati (verificati via ricerca, dic 2026):
  `GET /offers?with_store=true&with_company=true&geo=<lat>,<long>`,
  `GET /offers?geo=<lat>,<long>&type=brochure&limit=0,20&sort=popularity,desc`,
  `GET /stores?first_by_company=true&geo=<lat>,<long>&has_offers=true&limit=,10&sort=distance,asc`,
  `GET /offers/brochures/<id>?geo=<lat>,<long>&with_company=true&with_store=true`
- Paginazione: default 10 risultati, max 1000. Rate limit dichiarato:
  600 richieste / 5 minuti per IP. La doc **sconsiglia la cache**
  (offerte dipendenti dalla posizione, aggiornate ogni ora).

**Come chiedere l'accesso, passo-passo:**

1. Contatta Shopfully (sito shopfully.com → sezione business/partnership,
   o il referente commerciale per l'Italia) e chiedi l'accesso publisher
   alla **Delivery API (Content API)** per un'app personale/non commerciale
   che mostra volantini con link alla fonte.
2. Chiedi esplicitamente: credenziali con ruolo **`offers`** (Content API),
   ambiente **produzione** (`delivery.offerista.com`) + **stage** per i test,
   e conferma di quali endpoint sono inclusi (offers, stores, brochures).
3. Quando arrivano le credenziali, impostale come variabili d'ambiente
   (mai nel codice): `SHOPFULLY_API_KEY=...` e, se serve,
   `SHOPFULLY_API_BASE=https://delivery.offerista.com` (default).
4. Riavvia il backend: il livello 1 viene provato per primo a ogni refresh.
5. **Verità sui tempi e sui costi:** è un accordo commerciale, non un
   signup self-service — richiede autorizzazione, può non essere gratuito
   né immediato, e ShopFully può chiedere requisiti (tracking obbligatorio,
   attribuzione, volumi minimi). Non c'è una scorciatoia lecita per
   saltare questo passaggio.

**Limite da sapere:** la Delivery API restituisce volantini e negozi —
non righe prodotto "Latte €0,99". I prezzi per prodotto restano affidati
al livello 2 (o al parsing delle pagine volantino). Il livello 1 dà
però l'elenco autorevole dei volantini attivi e le coordinate reali dei
negozi, che è ciò che rende fragile lo scraping da solo.

### 5.2 Livello 2 — PromoQui pubblico (funziona oggi)

Il backend prova, per ogni catena, `www.promoqui.it/<città>/<slug>`,
`api.promoqui.it/<città>/<slug>` e la variante `/volantino`, e parsa
JSON-LD (anche `@graph`) + gli oggetti "gib" di `__NEXT_DATA__`
(`title` + `settings.price`, con prezzo vecchio e sconto) e la validità
del volantino hero (`start_date`/`end_date`). Ritardo educato 600 ms
tra catene, timeout 10 s, cache 1 ora, UA onesto. Se una catena cambia
markup, si aggiorna solo `parseVolantino()` in `scraper/promoqui.ts`.

Per attivarlo (è il default; per disattivarlo: `PROMOQUI_ENABLED=false`):

```bash
PROMOQUI_ENABLED=true npm start   # nel backend
# oppure premi "Aggiorna offerte" nella PWA -> POST /api/refresh
```

Risultato testato il 10 dic 2026 (dettagli in `backend/REFRESH_REPORT.md`):
**67 offerte reali da 9/12 catene**; fallite Coop, Tuodì, Aldi (pagine
HTTP 200 senza prodotti strutturati). La landing di catena espone solo
~25 prodotti in evidenza, non l'intero volantino.

### 5.3 Refresh giornaliero — tasto Aggiorna + automatico

**Dal telefono (tasto Aggiorna):** nella PWA c'è il pulsante
"🔄 Aggiorna offerte": chiama `POST /api/refresh` e mostra subito
numero di offerte aggiornate, fonte (`promoqui`/`shopfully`/`demo`) e
catene non riuscite. Se il refresh reale trova 0 offerte, l'app resta
sui dati precedenti e lo dice.

**Automatico ogni mattina (cron):** con il backend in esecuzione:

```bash
# crontab — ogni giorno alle 06:30 (ora di Roma, inverno)
30 6 * * * /usr/bin/node /percorso/offerte-app/backend/scripts/refresh-daily.mjs >> /var/log/offerte-refresh.log 2>&1
# oppure con npm (dalla cartella backend):
npm run refresh:daily
```

Lo script chiama `POST /api/refresh` e stampa il report JSON; esce con
codice 1 se il refresh reale è a 0 offerte (resta il fallback demo).
Se il backend non è sempre attivo, il cron deve prima avviarlo, attendere
qualche secondo, lanciare lo script e poi fermarlo.

### 5.4 Refresh giornaliero — lo fa GitHub Actions, l'app scarica in silenzio

**In parole povere:** ogni mattina (~06:30 ora di Roma in inverno,
05:30 UTC; 07:30 in estate) **GitHub Actions fa tutto da solo**:
esegue il refresh PromoQui e aggiorna il file pubblico
`docs/offers.json` nel repo. **Rino non fa nessun calcolo ogni
mattina.** Quando premi l'icona **Aggiorna** nell'app, l'app si
collega a GitHub Pages e scarica quel file **in background, in
silenzio**: non vedi nessuna pagina GitHub, nessun passaggio manuale,
solo un breve messaggio (es. "Aggiornato oggi · 125 offerte"). Un refresh a 0 offerte o un errore non cancella mai i dati
buoni già sul telefono.

**Perché il pulsante non avvia GitHub Actions direttamente:** per
avviare un workflow da un'app servirebbe un token GitHub segreto
dentro l'APK — e chiunque potrebbe estrarlo e abusare del repo.
**Nell'app non c'è nessun token.** Non serve: Actions gira già da
solo in schedulazione, e il pulsante scarica il risultato già pronto.

**Nessuna attivazione richiesta all'utente.** Il repo pubblico
`marcelloderienzo/offerte-supermercati` è già attivo con Pages su
`/docs`, e l'URL
`https://marcelloderienzo.github.io/offerte-supermercati/offers.json`
è predefinito nell'app: premi Aggiorna e scarica in silenzio.
Chi vuole puntare a un altro repo può farlo in Impostazioni →
Avanzate (nome utente GitHub + "Salva e testa connessione"); se
quell'URL fallisce, l'app ricade automaticamente su quello di
produzione. In avvio, se sono passate più di 6 ore, l'app controlla
il leggero `docs/meta.json` e si aggiorna da sola se ci sono dati
nuovi (stale-while-revalidate, cache in IndexedDB).

Catena di fonti del refresh: `backend (VITE_API_URL, se compilato)` →
`override Avanzate (se impostato)` → `URL di produzione GitHub Pages`
→ `file JSON alternativo (VITE_OFFERS_URL, se compilato)` →
`dati embedded / ultimo dataset buono in IndexedDB`.
`publish-offers.mjs` valida il dataset (minimo offerte, campi critici)
prima di scrivere `docs/offers.json` + `docs/meta.json`: un refresh
rotto non sovrascrive mai i dati buoni.

Generare il file a mano (solo per sviluppo locale, non serve ogni
giorno): `node backend/scripts/publish-offers.mjs` (aggiungi
`--also-embedded` per aggiornare anche i dati offline dell'APK).
Per i test locali esiste un override documentato: impostando in
localStorage la chiave `offers-url-override` l'app usa quell'URL al
posto di GitHub Pages — **mai impostato nella build finale**.

## 6. Limiti onesti — CORS, anti-bot, ToS

- **PromoQui non ha un'API pubblica gratuita.** L'API ufficiale è la
  Delivery API di ShopFully per publisher autorizzati (§5.1). Lo
  scraper di livello 2 legge pagine pubbliche e dati strutturati già
  esposti dal sito; nessun endpoint ufficiale è stato inventato.
- **Il fetch diretto dal browser è bloccato da CORS e da difese
  anti-bot**: per questo la PWA non chiama mai PromoQui, ma solo il
  backend. Un fetch dal browser fallirebbe o verrebbe bloccato.
- **Anti-bot / rate-limit:** user-agent onesto, ritardi educati tra
  richieste (600 ms), cache, timeout 10 s. Se PromoQui blocca, lo
  scraper ritorna un errore esplicito — mai dati inventati — e il
  server resta sull'ultimo dataset valido (demo solo se non ce n'è).
  **Non si aggirano CAPTCHA o difese: niente headless stealth, proxy
  rotanti o evasione anti-bot.**
- **Rispetto di robots.txt, ToS e rate-limit di PromoQui/ShopFully.**
- **Catene difficili (verificato nel refresh del 10 dic 2026):** Coop,
  Tuodì e Aldi non espongono prodotti strutturati nelle loro landing
  page (HTTP 200, 0 offerte); lo scraper le segnala in `failed` a ogni
  refresh invece di inventare offerte.
- **Coordinate approssimate (livello 2):** le pagine PromoQui espongono
  indirizzi e distanze, non lat/lng — le coordinate sono approssimate
  attorno al centro città. Le distanze mostrate sono "circa". Le
  coordinate reali arrivano solo col livello 1 (ShopFully).
- **Copertura parziale (livello 2):** la landing di catena espone solo
  ~25 prodotti in evidenza; per l'intero volantino servono le pagine
  dei singoli volantini o il livello 1.

## 7. API

| Endpoint | Descrizione |
|---|---|
| `GET /api/health` | Stato, modalità (`demo`/`promoqui`), n. offerte |
| `GET /api/offers?lat&lng&radius_km&city&cap&q&macro&atomic&chain&sort=best\|nearest\|expiring` | Offerte filtrate, con distanza |
| `GET /api/search/suggest?q=` | Completamento automatico sulle atomiche |
| `GET /api/stores?lat&lng&radius_km` | Supermercati nel raggio |
| `GET /api/categories` | Catalogo macro/atomiche + catene |
| `POST /api/refresh` `{"city":"Roma","chains":[...]}` | Riscarica da PromoQui (solo se attivo; in demo risponde 503 esplicito) |

## 8. Struttura

```
offerte-app/
├── README.md
├── shared/types.ts
├── data/seed-offers.json          # 123 offerte demo Roma, dic 2026
├── backend/                       # Express + TS
│   ├── src/server.ts              # endpoint /api/* (orchestra i provider)
│   ├── src/categorize.ts          # pipeline 3 livelli + prezzi/distanza
│   ├── src/providers/shopfully.ts # Livello 1: Delivery API ufficiale
│   ├── src/providers/index.ts     # orchestratore 1 -> 2 -> 3
│   ├── src/scraper/promoqui.ts    # Livello 2: pagine pubbliche PromoQui
│   ├── scripts/refresh-daily.mjs  # cron giornaliero (POST /api/refresh)
│   ├── REFRESH_REPORT.md          # report vero dell'ultimo refresh testato
│   └── tests/                     # node:test (74 test)
├── apps/pwa/                      # Vite + React + TS (deliverable v1)
│   ├── public/manifest.json, sw.js
│   └── src/App.tsx, design-system.css, components/, lib/api.ts
└── apps/android/                  # Capacitor: APK Android
```

## 9. Cosa resta da fare

1. **Chiedere l'accesso ShopFully** (§5.1) per il livello 1: volantini
   completi + coordinate reali dei negozi.
2. Verificare gli slug di Coop, Tuodì e Aldi su PromoQui (fallite nel
   refresh del 10 dic 2026) e, se serve, aggiungere le pagine dei
   singoli volantini per coprire l'intero volantino e non solo i ~25
   prodotti in evidenza.
3. Geocoding reale per città/CAP manuali (oggi: centro di Roma come
   fallback; con lo scraper reale, coordinate dei punti vendita dalle
   pagine PromoQui / drivetostore.promoqui.it).
4. Coordinate reali dei negozi via OpenStreetMap statico (Overpass in
   GitHub Actions, mai geocoding dal telefono): oggi distanze stimate (~).
5. Integrazione pipeline prezzi-gdo (PDF volantini + Open Food Facts/EAN)
   per Coop, Tuodì, Aldi e volantini completi.
6. Icone PWA definitive (ora placeholder).
