# Report refresh reale — Roma, 10 dicembre 2026

**Data/ora test:** 2026-12-10, refresh eseguito alle 20:26 UTC (21:26 Roma),
dopo correzione del parser. Backend avviato con `PROMOQUI_ENABLED=true`.
**Comando:** `POST /api/refresh {"city":"Roma"}` — durata ~28 s (12 catene,
ritardi educati 600 ms + 3 URL per catena).

## Risultato finale: 67 offerte REALI da 9/12 catene

| Catena | Offerte reali | Stato |
|---|---|---|
| Conad | 4 | OK |
| Coop | 0 | FALLITA — vedi sotto |
| Carrefour | 1 | OK |
| Lidl | 10 | OK |
| Eurospin | 9 | OK |
| MD | 10 | OK |
| Penny | 6 | OK |
| Pam | 12 | OK |
| Tigre | 3 | OK |
| Todis | 12 | OK |
| Tuodì | 0 | FALLITA — vedi sotto |
| Aldi | 0 | FALLITA — vedi sotto |
| **Totale** | **67** | servite 67/67 entro 10 km da Roma centro |

Verifica API dopo il refresh: `GET /api/health` → `mode: "promoqui"`,
`offers: 67`; `GET /api/offers?q=latte&sort=best&radius_km=5` → 4 offerte,
migliore "Latte Pugliese" Todis €0,99 a 3,4 km, scadenza 2026-12-27.
Esempi reali: Passata Di Pomodoro Eurospin €0,69 (scad. 2026-12-24),
Panna UHT MD €0,69 (scad. 2026-12-13). Lo script `scripts/refresh-daily.mjs`
contro il backend attivo ha ripetuto il refresh con successo (67 offerte).

## Catene fallite (0 offerte strutturate, HTTP 200 — non un blocco)

- **Coop, Tuodì, Aldi:** le pagine rispondono HTTP 200 ma i loro slug
  (`/roma/coop`, `/roma/tuodi`, `/roma/aldi`) non espongono prodotti
  strutturati nella landing page; la variante `/volantino` risponde 404.
  Probabile slug diverso o volantino non in evidenza oggi. Da ritentare
  verificando lo slug reale su promoqui.it (es. `coop` potrebbe essere
  `coop-...` o la pagina di città). Lo scraper le segnala in `failed` a
  ogni refresh invece di inventare offerte.

## Primo tentativo fallito — e perché (onestà completa)

Il primo refresh di oggi (20:21 UTC) ha restituito **0 offerte su 12
catene**, pur con HTTP 200 ovunque. Ispezionando la pagina grezza di
Conad si è scoperto che i dati C'ERANO, ma in una forma diversa da quella
attesa: non JSON-LD `Product/Offer`, bensì oggetti "gib" dentro
`__NEXT_DATA__` (`title` + `settings.price`, es.
`retailerHeroFlyerGibs`, `flyerGibsData.flyerGibs`, `topOffers`), con
validità nel volantino hero (`start_date`/`end_date`).
Il parser è stato corretto (`walkGibs` + `offerFromGib` in
`backend/src/scraper/promoqui.ts`) e il refresh successivo ha dato 67.

## Limiti di questo livello (2) — cosa NON fa

- La landing page di catena espone solo ~25 prodotti in evidenza per
  catena (hero + top offers), non l'intero volantino. Di questi, solo
  quelli che il catalogo atomico riconosce diventano offerte (es. cesti
  natalizi e spumante vengono scartati). Per l'intero volantino servono
  le pagine dei singoli volantini (`/volantino/<id>`) o il livello 1.
- Le pagine espongono indirizzi e distanze, NON lat/lng: le coordinate
  sono approssimate attorno al centro città (jitter deterministico per
  punto vendita). Le distanze mostrate sono "circa". Il livello 1
  (ShopFully) dà le coordinate reali.
- Due correzioni fatte durante i test: (1) negozi senza indirizzo
  parsabile (Eurospin, Penny: 15 offerte) finivano a lat/lng 0 e venivano
  filtrati fuori dal raggio — ora hanno un punto vendita di default al
  centro città; (2) jitter ridotto per restare entro 10 km.

## Livello 1 — ShopFully Delivery API

**Stato: NON configurato** (nessuna chiave in questo ambiente).
`GET /api/health` riporta `shopfully: missing-key`. Il client esiste in
`backend/src/providers/shopfully.ts` e viene provato per primo a ogni
refresh; senza chiave si salta con motivo esplicito. È la soluzione
ottimale e stabile (volantini + negozi con coordinate reali, aggiornati
ogni ora, rate limit 600 req/5 min), ma richiede l'accesso publisher
autorizzato da ShopFully — vedi README §5.1 per come chiederlo.
La doc GitBook diretta risponde 401 (materiale riservato agli autorizzati);
gli endpoint sono stati verificati via ricerca (vedi README §5.1).

## Cosa serve per il refresh giornaliero

1. Backend sempre attivo (o avviato dal cron) + `POST /api/refresh`
   (tasto "Aggiorna offerte" nella PWA) oppure
   `node backend/scripts/refresh-daily.mjs` in cron alle 07:30.
2. Se il refresh reale trova 0 offerte, il server NON cancella i dati
   buoni: resta l'ultimo dataset valido e il report lo dichiara.
3. Per i dati completi (tutti i volantini, coordinate reali): chiave
   ShopFully (livello 1).
