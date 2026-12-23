---
name: simula-giorni
description: Da usare quando l'utente chiede di simulare giorni di utilizzo dell'app, generare traffico/telemetria con gli utenti finti, o far girare il ciclo evolutivo (interazioni → estrazione e archiviazione → digest e proposta → applicazione e fork → chiusura della finestra) per N giorni virtuali su questo progetto experiment_loop.
---

# Simula giorni di utilizzo

## Panoramica

Simula N giorni virtuali di attività della cerchia di 10 utenti (personas per tratti, con demografie diverse) sui rami vivi, tramite un Workflow con subagent Sonnet, e ogni notte fa girare il ciclo evolutivo del nucleo dell'engine. Due modalità: `full` (default — ogni giorno: interazioni, poi la notte) e `solo-utenti` (solo interazioni/telemetria, nessuna notte).

La notte non ha logica propria: usa i comandi deterministici `npm run ciclo:*` (lanciati da un agente esecutore che segue `engine/prompt/esegui.md`) e l'agente di `engine/prompt/digest.md`. Ordine di una notte (archivia → estrai → digest → applica/fork → chiudi):

1. **Conteggio**: `ciclo:estrai -- --out .ciclo/giorno-<N> --da auto` → `riepilogo.json` (con la finestra `da`, `a`) + `estratto-<id>.json`. L'estrazione **non chiude** la finestra. Poi `stato.mjs chiudi` registra il giorno virtuale in `state.json`; se fallisce solo lui, il giorno avanza lo stesso e si salta solo l'archiviazione.
2. **Archiviazione**: rami senza sessioni da 7 giorni virtuali → `ciclo:archivia` (mai l'ultimo ramo vivo: `stato.mjs` non lo propone e `ciclo:archivia` lo rifiuta). Se ha archiviato qualcosa, `ciclo:estrai` di nuovo sulla stessa finestra (`--da <da> --a <a>`): il digest vede solo i rami ancora vivi.
3. Nessun ramo sopra soglia → tutti «salta», niente digest, si passa alla chiusura.
4. **Digest e proposta** (effort high; l'agente guarda lo schermo di ogni ramo e di ogni proposta con `ciclo:guarda`, immagini in `.ciclo/…/<id>/schermo-*.png`), tra `ciclo:integrita -- istantanea` e `ciclo:integrita -- verifica <albero>`: l'agente scrive solo in `.ciclo/giorno-<N>/<id>/` (`proposta.html`, `changelog.md`, `digest.md`, ed eventualmente `figlio.html`, `figlio-changelog.md`, `motivazione.txt`). La verifica rimette com'era nella fotografia (non come in HEAD: `rami/` e `lineage/` non committati restano) ogni file cambiato fuori da `.ciclo/` e rimuove i file nuovi; la timeline lo riporta come `integrita: [percorsi]`.
5. Per ogni ramo con proposta: `ciclo:applica` (integrità del file vivo rispetto alla lineage, validatore, `npm test`, health check con la sonda, registro in `lineage/`); se il digest chiede il fork, `ciclo:fork --motivazione-file …/motivazione.txt --segmento …` (max 4 rami vivi).
6. **Chiusura**: `ciclo:chiudi -- --da <da> --a <a> --esecutore locale` registra la finestra nella tabella `cicli`. Una notte interrotta prima (digest fallito, esecutore morto) lascia la finestra aperta: la notte dopo rilegge anche quegli eventi. Subito dopo, `ciclo:storico` riscrive da capo `lineage/<id>/STORICO.md` e `storico.json` di ogni ramo (notti, esiti, generazioni con tipo, leve cambiate e uso); un suo errore finisce nella timeline come `storico non aggiornato` e non ferma la corsa.
7. Timeline con gli esiti: `gen N`, `scartata: <motivo>` (la proposta non ha passato i controlli), `infrastruttura: <motivo>` (server giù, test non eseguibili…: non è una mutazione cattiva), `fork in <id>`, `fork annullato: <motivo>`, `salta`, `archiviato`, `integrita`, `finestra non chiusa`; `ripristinatoDaLineage: true` se il file vivo di un ramo non coincideva con la sua generazione registrata ed è stato rimesso a posto.

**Argomenti:** `<giorni>` (intero, 1–60) e opzionale `solo-utenti`. Es.: `/simula-giorni 7`, `/simula-giorni 3 solo-utenti`.

## Fatti chiave (non riscoprirli)

- **Esperimenti.** Con `ESPERIMENTO=<nome>` nel `.env` tutto lo stato di una prova sta in `<ESPERIMENTI_DIR>/<nome>/` (default `./esperimenti/<nome>/`): `kernel.db`, `rami/`, `lineage/`, `sim/` (al posto di `.sim-utenti/`) e `esperimento.json` (caratteristiche del fork). La cartella di lavoro delle notti diventa `.ciclo/<nome>/`. `npm run esperimento -- attivo` stampa i percorsi in uso (`sim`, `lavoro`, `db`, …): da lì vengono `args.simDir` e `args.lavoro`, e il workflow all'avvio li ricontrolla. Senza `ESPERIMENTO` valgono i percorsi qui sotto. Cambiare esperimento: `npm run esperimento -- usa <nome>` e riavvio del server, mai durante una corsa. Dettagli nel README, «Più esperimenti».

- Il server è di **produzione**: `npm run build && npm start`. È l'unico modo di servire l'app supportato su questa macchina (`next start`). I semi sono serviti a ogni richiesta da `rami/<id>/index.html`: dopo una mutazione o un fork **non serve né rebuild né riavvio**.
- Stato persistente in `.sim-utenti/` (radice progetto, gitignorata), o in `sim/` dell'esperimento attivo:
  - `state.json` = `{ day, branchLastActive }`: ultimo giorno virtuale registrato e, per ramo, l'ultimo giorno virtuale con sessioni (serve all'archiviazione). La finestra della notte **non** sta qui: è nella tabella `cicli`. Lo legge e scrive solo `stato.mjs` (campi vecchi come `lastDigestTs` vengono scartati alla prima notte).
  - `profiles/<nick>.json`: storageState Playwright (cookie di sessione + localStorage) di ogni utente. **Non cancellarli e non ricrearli se esistono**: contengono la continuità della coorte.
- `.ciclo/giorno-<N>/` (con un esperimento `.ciclo/<nome>/giorno-<N>/`) contiene estratti, proposte e digest di ogni notte (gitignorata): utile per capire una notte, non va toccata durante la corsa. È l'unica cartella in cui l'agente del digest può scrivere.
- Nickname/PIN e personas sono in `workflow.js` (`PERSONAS`); le demografie nella tabella sotto. L'utente `hc_probe` (PIN da `SONDA_PIN`, default 9999 solo con un DB locale `file:`; con un DB remoto `SONDA_PIN` è obbligatoria) è la sonda dell'health check: la crea da sola il primo `ciclo:applica`, è esclusa da ogni statistica (eventi e documenti) e il suo nickname non si può registrare dal form.
- Il codice d'invito si legge da `.env` → `INVITE_CODE` (lo usano anche `ciclo:applica` e `ciclo:fork` per la sonda).
- Su quali caratteristiche demografiche si può forkare lo decide `.env` → `CICLO_SEGMENTI_FORK` (con un esperimento: `segmentiFork` in `esperimento.json`, e la variabile resta vuota) (vuota = tutte; per esempio `sex`; `nessuno` = nessun fork), letto da `ciclo:estrai` e `ciclo:fork`. Con 10 personas conviene tenerne attiva una sola: con tutte e quattro quasi ogni persona è un gruppo a sé. Dettagli nel README, «Su cosa si forka».
- Soglia di evoluzione per ramo: ≥3 sessioni attive da ≥2 utenti distinti nella finestra (la calcola `ciclo:estrai`).
- Serve almeno un ramo vivo: se il DB è vuoto, pianta un seme con `npm run semina -- <cartella-o-file> [id]` (e `npm run ciclo:anteprima -- <id> --base http://localhost:3000` per l'anteprima in lobby).

## Utenti simulati

| nickname | PIN | sex | ageBand | education | profession | dispositivo |
|---|---|---|---|---|---|---|
| anna55 | 1955 | F | 55-64 | licenza media | non occupato | desktop |
| chiara_p | 5872 | preferisco non dire | 25-34 | laurea magistrale | impiegato/ufficio | telefono |
| fede_nc | 9345 | altro | 18-24 | laurea triennale | creativo/design | telefono |
| giada_z | 2006 | F | 18-24 | diploma | studente | telefono |
| luca_g | 8802 | M | 35-44 | diploma | tecnico/IT | desktop |
| marta_b | 4471 | F | 25-34 | laurea magistrale | creativo/design | desktop |
| piero_k | 7231 | M | 45-54 | laurea triennale | manager/imprenditore | telefono |
| roberto_v | 1948 | M | 65+ | licenza media | altro | desktop |
| silvia_m | 6640 | F | 35-44 | laurea magistrale | sanità | desktop |
| tom_tom | 3141 | M | 25-34 | dottorato | istruzione | desktop |

I valori sono quelli esatti di `lib/kernel/enums.ts`. Il dispositivo (`dispositivo` in `PERSONAS`) decide il context Playwright: telefono 390×844 con touch, desktop 1280×800; l'estratto lo vede in `dispositivi` e `visite`. Gli stessi dati sono in `registra-utenti.mjs`: se cambi un PIN o una persona, aggiorna tutti e tre i posti (e svuota il profilo di quell'utente).

## Procedura

1. **Pre-flight** (tutto dalla radice del progetto):
   ```bash
   grep INVITE_CODE .env                       # valore per args.inviteCode
   npm run esperimento -- attivo               # esperimento attivo e percorsi: sim → args.simDir, lavoro → args.lavoro
   npm run db:init                             # idempotente: porta lo schema del DB kernel all'ultima versione (tabella cicli compresa)
   npm run build && npm start                  # in background (run_in_background), se il server non è già su
   mkdir -p <sim>/profiles                     # solo al primissimo uso (un esperimento nuovo la ha già)
   test -f <sim>/state.json || node -e "require('fs').writeFileSync('<sim>/state.json', JSON.stringify({day:0,branchLastActive:{}}))"
   node .claude/skills/simula-giorni/registra-utenti.mjs   # solo se il DB kernel è nuovo; idempotente
   node .claude/skills/simula-giorni/warmup.mjs            # health, rami vivi con seme, pagine del kernel, rami aperti dalla sonda
   ```
   `<sim>` è il campo `sim` di `esperimento attivo` (`.sim-utenti` senza esperimento). `warmup.mjs` si ferma se il server serve un esperimento diverso da quello del `.env` (va riavviato). `registra-utenti.mjs` registra dal form `/register` (invito `/?invite=<INVITE>`) chi manca nel DB, con le demografie della tabella, e salva il profilo in `<sim>/profiles/`. Un esperimento nuovo ha un DB nuovo: le personas vanno registrate (una volta per esperimento). Se il DB è nuovo ma i profili sono vecchi, cancella prima i profili: i loro cookie non valgono più. Il build va rifatto solo se cambia il codice dell'app (kernel), non per le mutazioni dei semi.
2. **Lancio** — tool Workflow:
   ```
   Workflow({
     scriptPath: "<radice>/.claude/skills/simula-giorni/workflow.js",
     args: { days: <N>, mode: "full" | "solo-utenti",
             projectDir: "<radice>", simDir: "<sim da esperimento attivo>",
             lavoro: "<lavoro da esperimento attivo>",
             baseUrl: "http://localhost:3000", inviteCode: "<da .env>" }
   })
   ```
   Opzionale `modello` (default `claude-sonnet-5-5`): il valore registrato in ogni generazione.
3. **Attesa**: ~6–10 min per giorno in `full` (di più nelle notti con proposta: `ciclo:applica` esegue `npm test` e l'health check), ~3–4 in `solo-utenti`. I giorni sono sequenziali (ogni giornata usa l'app della notte prima): non parallelizzare, non lanciare due run insieme. Interrotto? Riprendi con `resumeFromRunId`.
4. **A fine corsa, verifica e riporta**: timeline restituita dal workflow; registro in `lineage/<ramo>/gen-N/` (changelog, digest, screenshot); la memoria delle notti non registrate in `lineage/<ramo>/scartate/` (proposte rifiutate: motivo, changelog, digest), `lineage/<ramo>/notti/` (notti non valutate per guasti d'infrastruttura) e `lineage/<ramo>/fork-annullati/`; `.ciclo/giorno-<N>/` per i dettagli di una notte. Riporta all'utente: generazioni applicate/saltate/scartate, guasti d'infrastruttura (separati dalle proposte scartate), mutazioni reali vs notti «nessuna modifica», eventuali fork/archiviazioni. `rami/` e `lineage/` si committano solo se l'utente lo chiede.

## Errori comuni

| Errore | Conseguenza / rimedio |
|---|---|
| Resettare `state.json` a metà esperimento | I giorni virtuali ripartono da 0 e l'archiviazione sbaglia i conti: farlo solo per ricominciare da zero (e allora DB nuovo, profili svuotati, `.ciclo/` svuotata, utenti registrati di nuovo) |
| Usare lo scratchpad di sessione per lo stato | I profili si perdono tra sessioni: usare sempre `<sim>` (`.sim-utenti/` o `sim/` dell'esperimento) |
| Cambiare `ESPERIMENTO` senza riavviare il server, o passare `simDir`/`lavoro` di un altro esperimento | Il server servirebbe rami e DB dell'altro esperimento: `warmup.mjs` e l'avvio del workflow se ne accorgono e si fermano |
| Due run in parallelo | Stato, `cicli` e DB condivisi si corrompono: uno alla volta |
| Cambiare PIN/personas in `workflow.js` senza aggiornare tabella e `registra-utenti.mjs` e svuotare i profili | Login falliti o identità incoerenti |
| Usare un server diverso da `next start` o riavviarlo durante la corsa | Le sessioni Playwright e gli health check in volo falliscono (le notti risultano `infrastruttura: …`): lasciarlo stare |
| Lanciare `ciclo:chiudi` a mano durante un esperimento | Chiude la finestra in `cicli`: la notte successiva del workflow vede solo gli eventi dopo (`ciclo:estrai` invece non chiude nulla: si può lanciare per curiosare) |
| Modificare file della repo mentre gira il digest | La verifica d'integrità li rimette com'erano prima del digest: durante una corsa non si lavora nella repo |
