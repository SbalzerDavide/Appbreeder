---
name: simula-giorni
description: Da usare quando l'utente chiede di simulare giorni di utilizzo dell'app, generare traffico/telemetria con gli utenti finti, o far girare il ciclo evolutivo (interazioni → digest → proposta → applicazione) per N giorni virtuali su questo progetto experiment_loop.
---

# Simula giorni di utilizzo

## Panoramica

Simula N giorni virtuali di attività della cerchia di 10 utenti registrati (personas con demografie e stili diversi) sul ramo vivo, tramite un Workflow con subagent Sonnet. Due modalità: `full` (default — ogni giorno: interazioni, digest notturno, proposta di evoluzione e applicazione con gate) e `solo-utenti` (solo interazioni/telemetria, nessuna evoluzione).

**Argomenti:** `<giorni>` (intero, 1–60) e opzionale `solo-utenti`. Es.: `/simula-giorni 7`, `/simula-giorni 3 solo-utenti`.

## Fatti chiave (non riscoprirli)

- Stato persistente in `.sim-utenti/` (radice progetto): `state.json` (contatore giorno assoluto, finestra digest, ultima attività per ramo) e `profiles/<nick>.json` (storageState Playwright: cookie di sessione + localStorage di ogni utente). **Non cancellarli e non ricrearli se esistono**: contengono la continuità della coorte.
- I 10 utenti sono già registrati nel DB (`local-kernel.db`); nickname/PIN e personas sono in `workflow.js`. L'utente `hc_probe` (PIN 9999) è la sonda dei gate, esclusa dalle statistiche.
- Il codice d'invito si legge da `.env` → `INVITE_CODE`.
- Soglia di evoluzione per ramo: ≥3 sessioni attive da ≥2 utenti distinti nella giornata.

## Procedura

1. **Pre-flight** (tutto dalla radice del progetto). Il dev server deve essere attivo (`npm run dev` in background se giù); poi OBBLIGATORIO il riscaldamento sequenziale — lanciare gli agent su `.next` fredda corrompe il dev server (compilazioni concorrenti → `Cannot find module './N.js'`):
   ```bash
   node .claude/skills/simula-giorni/warmup.mjs
   # In caso di server corrotto (health 500/HTML): kill $(lsof -ti :3000), rm -rf .next, npm run dev, poi ripetere il warmup.
   grep INVITE_CODE .env                       # valore per args.inviteCode
   mkdir -p .sim-utenti/profiles               # solo al primissimo uso
   test -f .sim-utenti/state.json || node -e "require('fs').writeFileSync('.sim-utenti/state.json', JSON.stringify({day:0,lastDigestTs:Date.now(),branchLastActive:{}}))"
   ```
2. **Lancio** — tool Workflow:
   ```
   Workflow({
     scriptPath: "<radice>/.claude/skills/simula-giorni/workflow.js",
     args: { days: <N>, mode: "full" | "solo-utenti",
             projectDir: "<radice>", simDir: "<radice>/.sim-utenti",
             baseUrl: "http://localhost:3000", inviteCode: "<da .env>" }
   })
   ```
3. **Attesa**: ~6–8 min per giorno in `full`, ~3–4 in `solo-utenti`. I giorni sono sequenziali (ogni giornata usa l'app della notte prima): non parallelizzare, non lanciare due run insieme. Interrotto? Riprendi con `resumeFromRunId`.
4. **A fine corsa, verifica e riporta**: timeline restituita dal workflow; `sqlite3 local-kernel.db "SELECT number, substr(changelog,1,80) FROM generations ORDER BY id DESC LIMIT 5;"`; registro in `lineage/<ramo>/gen-N/` (changelog, digest, snapshot, screenshot). Riporta all'utente: generazioni applicate/saltate/scartate, mutazioni reali vs notti «nessuna modifica», eventuali fork/archiviazioni.

## Errori comuni

| Errore | Conseguenza / rimedio |
|---|---|
| Resettare `state.json` a metà esperimento | La finestra del digest riparte e conteggia eventi vecchi: farlo solo per ricominciare da zero (e allora svuotare anche `profiles/`) |
| Usare lo scratchpad di sessione per lo stato | I profili si perdono tra sessioni: usare sempre `.sim-utenti/` |
| Due run in parallelo | Stato e DB condivisi si corrompono: uno alla volta |
| Cambiare PIN/personas in `workflow.js` senza svuotare i profili | Login falliti o identità incoerenti |
| Riavviare il dev server durante la corsa | Le sessioni Playwright in volo falliscono: lasciarlo stare |
