#!/usr/bin/env node
// Refresh giornaliero: chiama POST /api/refresh sul backend in esecuzione.
// Uso:  node scripts/refresh-daily.mjs [http://localhost:3001]
// Cron (ogni mattina alle 07:30, backend già avviato):
//   30 7 * * * /usr/bin/node /percorso/offerte-app/backend/scripts/refresh-daily.mjs >> /var/log/offerte-refresh.log 2>&1
// In alternativa (senza backend sempre attivo) il cron può avviare il backend,
// attendere 2 s, lanciare questo script e poi fermarlo — vedi README §5.3.
// Esce con codice 1 se il refresh reale trova 0 offerte (resta il fallback demo).
const base = process.argv[2] ?? process.env.BACKEND_URL ?? "http://localhost:3001";
const res = await fetch(`${base}/api/refresh`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ city: "Roma" }),
});
const body = await res.json();
console.log(JSON.stringify({ at: new Date().toISOString(), ...body }, null, 2));
if (!body.ok) {
  console.error("Refresh reale a 0 offerte — attivo il fallback demo dichiarato. Vedi backend/REFRESH_REPORT.md");
  process.exit(1);
}
