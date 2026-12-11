#!/usr/bin/env node
// Pubblica i dati freschi come file JSON statico (docs/offers.json).
// Uso locale:
//   node backend/scripts/publish-offers.mjs [--also-embedded]
// Uso in GitHub Actions: vedi .github/workflows/update-offers.yml
// (ogni mattina alle ~06:30 Europe/Rome in inverno / 05:30 UTC, committa docs/offers.json).
//
// Come funziona: avvia il backend in locale (PROMOQUI_ENABLED=true),
// chiama POST /api/refresh, scarica il dataset completo con
// GET /api/offers?radius_km=50 e scrive docs/offers.json.
// Se il refresh reale trova 0 offerte, NON tocca il file buono esistente
// ed esce con codice 1: l'app continua a usare l'ultimo dataset valido.
// Con --also-embedded aggiorna anche apps/pwa/src/data/offers-embedded.json
// (i dati offline incorporati nel prossimo APK).
import { spawn, execSync } from "node:child_process";
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const backendDir = join(__dirname, "..");
const repoRoot = join(backendDir, "..");
const docsDir = join(repoRoot, "docs");
const PORT = Number(process.env.PUBLISH_PORT ?? 3101);
const BASE = `http://localhost:${PORT}`;
const CITY = process.env.CITY ?? "Roma";
const alsoEmbedded = process.argv.includes("--also-embedded");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHealth(deadlineMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < deadlineMs) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return true;
    } catch { /* server non ancora su */ }
    await sleep(1000);
  }
  return false;
}

async function main() {
  if (!existsSync(join(backendDir, "dist", "backend", "src", "server.js"))) {
    console.log("Build backend in corso…");
    execSync("npm run build", { cwd: backendDir, stdio: "inherit" });
  }
  const server = spawn("node", ["dist/backend/src/server.js"], {
    cwd: backendDir,
    env: { ...process.env, PROMOQUI_ENABLED: "true", PORT: String(PORT) },
    stdio: "ignore",
  });
  const stop = () => { try { server.kill("SIGTERM"); } catch { /* già fermo */ } };
  process.on("exit", stop);
  try {
    if (!(await waitHealth())) throw new Error("Il backend non si è avviato in 45 s");
    console.log(`Backend su ${BASE}, refresh reale di ${CITY}…`);
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 300000);
    let res;
    try {
      res = await fetch(`${BASE}/api/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ city: CITY }),
        signal: ctrl.signal,
      });
    } finally { clearTimeout(t); }
    const body = await res.json();
    console.log(JSON.stringify({ fetched: body.fetched, source: body.source, failed: body.failed }, null, 2));
    if (!body.ok || !body.fetched) {
      console.error("Refresh reale a 0 offerte: docs/offers.json NON toccato (resta l'ultimo buono).");
      process.exitCode = 1;
      return;
    }
    const offersRes = await fetch(`${BASE}/api/offers?lat=41.9028&lng=12.4964&radius_km=50&sort=best`);
    const offersBody = await offersRes.json();
    const doc = {
      refreshedAt: body.refreshedAt,
      source: body.source ?? "promoqui",
      city: CITY,
      generatedAt: new Date().toISOString(),
      failedChains: body.failed ?? [],
      note: body.note ?? "",
      offers: offersBody.offers,
    };
    // Contract test: mai pubblicare un dataset rotto sopra quello buono.
    const MIN_OFFERS = Number(process.env.MIN_OFFERS ?? 20);
    const bad = doc.offers.filter((o) => !o.product || !(o.price > 0) || !o.store?.chain || !o.macro);
    if (doc.offers.length < MIN_OFFERS || bad.length > doc.offers.length * 0.2) {
      console.error(`Validazione fallita: ${doc.offers.length} offerte (min ${MIN_OFFERS}), ${bad.length} con campi critici vuoti. File buono NON toccato.`);
      process.exitCode = 1;
      return;
    }
    mkdirSync(docsDir, { recursive: true });
    writeFileSync(join(docsDir, "offers.json"), JSON.stringify(doc, null, 1));
    // meta.json leggero: l'app lo controlla prima di scaricare tutto.
    writeFileSync(join(docsDir, "meta.json"), JSON.stringify({
      updatedAt: doc.refreshedAt, count: doc.offers.length, city: doc.city,
      failedChains: (doc.failedChains ?? []).map((f) => String(f).split(":")[0].trim()),
    }, null, 1));
    console.log(`docs/offers.json scritto: ${doc.offers.length} offerte, ${doc.failedChains.length} catene fallite. meta.json aggiornato.`);
    if (alsoEmbedded) {
      writeFileSync(join(repoRoot, "apps", "pwa", "src", "data", "offers-embedded.json"), JSON.stringify(doc, null, 1));
      console.log("offers-embedded.json aggiornato con gli stessi dati.");
    }
  } finally {
    stop();
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
