# Expo / React Native — scaffold v1

Questa cartella è **solo lo scaffold** per la futura versione nativa.

La PWA in `apps/pwa/` è il deliverable funzionante: stessa API, stessi tipi
(`shared/types.ts`), stesso backend. Per la versione Expo:

1. `npm install` qui dentro (serve `npx expo`).
2. Riusare `shared/types.ts` e `apps/pwa/src/lib/api.ts` (il client HTTP è
   identico: `fetch` verso `/api/*`).
3. Sostituire i componenti web con equivalenti React Native
   (`FlatList`, `BottomSheet`, `expo-location` al posto di
   `navigator.geolocation`).
4. Non duplicare logica di categorizzazione: resta nel backend
   (`backend/src/categorize.ts`).

Non avviare da qui finché la PWA non è validata: è la stessa app, solo
con un guscio nativo.
