---
name: simula-giorni
description: Da usare quando l'utente chiede di simulare giorni di utilizzo dell'app, generare traffico/telemetria con gli utenti finti, o far girare il ciclo evolutivo (interazioni → estrazione → digest e proposta → applicazione, fork, archiviazione) per N giorni virtuali su questo progetto experiment_loop.
---

# Simula giorni di utilizzo

## Panoramica

Simula N giorni virtuali di attività della cerchia di 10 utenti (personas per tratti, con demografie diverse) sui rami vivi, tramite un Workflow con subagent Sonnet, e ogni notte fa girare il ciclo evolutivo del nucleo dell'engine. Due modalità: `full` (default — ogni giorno: interazioni, poi la notte) e `solo-utenti` (solo interazioni/telemetria, nessuna notte).

La notte non ha logica propria: usa i comandi deterministici `npm run ciclo:*` (lanciati da un agente esecutore che segue `engine/prompt/esegui.md`) e l'agente di `engine/prompt/digest.md`:

1. `ciclo:estrai -- --out .ciclo/giorno-<N> --da auto --chiudi locale` → `riepilogo.json` + `estratto-<id>.json`; la finestra si chiude nella tabella `cicli` del DB kernel. Poi `stato.mjs chiudi` registra il giorno virtuale in `state.json`.
2. Nessun ramo sopra soglia → tutti «salta», niente digest.
3. Digest e proposta (effort high): l'agente scrive solo in `.ciclo/giorno-<N>/<id>/` (`proposta.html`, `changelog.md`, `digest.md`, ed eventualmente `figlio.html`, `figlio-changelog.md`).
4. Per ogni ramo con proposta: `ciclo:applica` (validatore, `npm test`, health check con la sonda, registro in `lineage/`); se il digest chiede il fork, `ciclo:fork` (max 4 rami vivi).
5. Rami senza sessioni da 7 giorni virtuali → `ciclo:archivia`.
6. Timeline con gli esiti: `gen N`, `scartata: <motivo>` (la proposta non ha passato i controlli), `infrastruttura: <motivo>` (server giù, test non eseguibili…: non è una mutazione cattiva), `fork in <id>`, `fork annullato: <motivo>`, `salta`, `archiviato`.

**Argomenti:** `<giorni>` (intero, 1–60) e opzionale `solo-utenti`. Es.: `/simula-giorni 7`, `/simula-giorni 3 solo-utenti`.

## Fatti chiave (non riscoprirli)

- Il server è di **produzione**: `npm run build && npm start`. È l'unico modo di servire l'app supportato su questa macchina (`next start`). I semi sono serviti a ogni richiesta da `rami/<id>/index.html`: dopo una mutazione o un fork **non serve né rebuild né riavvio**.
- Stato persistente in `.sim-utenti/` (radice progetto, gitignorata):
  - `state.json` = `{ day, branchLastActive }`: ultimo giorno virtuale registrato e, per ramo, l'ultimo giorno virtuale con sessioni (serve all'archiviazione). La finestra della notte **non** sta qui: è nella tabella `cicli`. Lo legge e scrive solo `stato.mjs` (campi vecchi come `lastDigestTs` vengono scartati alla prima notte).
  - `profiles/<nick>.json`: storageState Playwright (cookie di sessione + localStorage) di ogni utente. **Non cancellarli e non ricrearli se esistono**: contengono la continuità della coorte.
- `.ciclo/giorno-<N>/` contiene estratti, proposte e digest di ogni notte (gitignorata): utile per capire una notte, non va toccata durante la corsa.
- Nickname/PIN e personas sono in `workflow.js` (`PERSONAS`); le demografie nella tabella sotto. L'utente `hc_probe` (PIN da `SONDA_PIN`, default 9999) è la sonda dell'health check: la crea da sola il primo `ciclo:applica` ed è esclusa da ogni statistica.
- Il codice d'invito si legge da `.env` → `INVITE_CODE` (lo usano anche `ciclo:applica` e `ciclo:fork` per la sonda).
- Soglia di evoluzione per ramo: ≥3 sessioni attive da ≥2 utenti distinti nella finestra (la calcola `ciclo:estrai`).
- Serve almeno un ramo vivo: se il DB è vuoto, pianta un seme con `npm run semina -- <cartella-o-file> [id]` (e `npm run ciclo:anteprima -- <id> --base http://localhost:3000` per l'anteprima in lobby).

## Utenti simulati

| nickname | PIN | sex | ageBand | education | profession |
|---|---|---|---|---|---|
| anna55 | 1955 | F | 55-64 | licenza media | non occupato |
| chiara_p | 5872 | preferisco non dire | 25-34 | laurea magistrale | impiegato/ufficio |
| fede_nc | 9345 | altro | 18-24 | laurea triennale | creativo/design |
| giada_z | 2006 | F | 18-24 | diploma | studente |
| luca_g | 8802 | M | 35-44 | diploma | tecnico/IT |
| marta_b | 4471 | F | 25-34 | laurea magistrale | creativo/design |
| piero_k | 7231 | M | 45-54 | laurea triennale | manager/imprenditore |
| roberto_v | 1948 | M | 65+ | licenza media | altro |
| silvia_m | 6640 | F | 35-44 | laurea magistrale | sanità |
| tom_tom | 3141 | M | 25-34 | dottorato | istruzione |

I valori sono quelli esatti di `lib/kernel/enums.ts`. Gli stessi dati sono in `registra-utenti.mjs`: se cambi un PIN o una persona, aggiorna tutti e tre i posti (e svuota il profilo di quell'utente).

## Procedura

1. **Pre-flight** (tutto dalla radice del progetto):
   ```bash
   grep INVITE_CODE .env                       # valore per args.inviteCode
   npm run build && npm start                  # in background (run_in_background), se il server non è già su
   mkdir -p .sim-utenti/profiles               # solo al primissimo uso
   test -f .sim-utenti/state.json || node -e "require('fs').writeFileSync('.sim-utenti/state.json', JSON.stringify({day:0,branchLastActive:{}}))"
   node .claude/skills/simula-giorni/registra-utenti.mjs   # solo se il DB kernel è nuovo; idempotente
   node .claude/skills/simula-giorni/warmup.mjs            # health, rami vivi con seme, pagine del kernel, rami aperti dalla sonda
   ```
   `registra-utenti.mjs` registra dal form `/register` (invito `/?invite=<INVITE>`) chi manca nel DB, con le demografie della tabella, e salva il profilo in `.sim-utenti/profiles/`. Se il DB è nuovo ma i profili sono vecchi, cancella prima i profili: i loro cookie non valgono più. Il build va rifatto solo se cambia il codice dell'app (kernel), non per le mutazioni dei semi.
2. **Lancio** — tool Workflow:
   ```
   Workflow({
     scriptPath: "<radice>/.claude/skills/simula-giorni/workflow.js",
     args: { days: <N>, mode: "full" | "solo-utenti",
             projectDir: "<radice>", simDir: "<radice>/.sim-utenti",
             baseUrl: "http://localhost:3000", inviteCode: "<da .env>" }
   })
   ```
   Opzionale `modello` (default `claude-sonnet-5-5`): il valore registrato in ogni generazione.
3. **Attesa**: ~6–10 min per giorno in `full` (di più nelle notti con proposta: `ciclo:applica` esegue `npm test` e l'health check), ~3–4 in `solo-utenti`. I giorni sono sequenziali (ogni giornata usa l'app della notte prima): non parallelizzare, non lanciare due run insieme. Interrotto? Riprendi con `resumeFromRunId`.
4. **A fine corsa, verifica e riporta**: timeline restituita dal workflow; registro in `lineage/<ramo>/gen-N/` (changelog, digest, screenshot) e le proposte scartate in `lineage/<ramo>/gen-N-scartata.md`; `.ciclo/giorno-<N>/` per i dettagli di una notte. Riporta all'utente: generazioni applicate/saltate/scartate, guasti d'infrastruttura (separati dalle proposte scartate), mutazioni reali vs notti «nessuna modifica», eventuali fork/archiviazioni. `rami/` e `lineage/` si committano solo se l'utente lo chiede.

## Errori comuni

| Errore | Conseguenza / rimedio |
|---|---|
| Resettare `state.json` a metà esperimento | I giorni virtuali ripartono da 0 e l'archiviazione sbaglia i conti: farlo solo per ricominciare da zero (e allora DB nuovo, profili svuotati, utenti registrati di nuovo) |
| Usare lo scratchpad di sessione per lo stato | I profili si perdono tra sessioni: usare sempre `.sim-utenti/` |
| Due run in parallelo | Stato, `cicli` e DB condivisi si corrompono: uno alla volta |
| Cambiare PIN/personas in `workflow.js` senza aggiornare tabella e `registra-utenti.mjs` e svuotare i profili | Login falliti o identità incoerenti |
| Usare un server diverso da `next start` o riavviarlo durante la corsa | Le sessioni Playwright e gli health check in volo falliscono (le notti risultano `infrastruttura: …`): lasciarlo stare |
| Lanciare `ciclo:estrai` a mano durante un esperimento | Chiude la finestra in `cicli`: la notte successiva del workflow vede solo gli eventi dopo |
