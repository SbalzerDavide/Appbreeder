# Experiment Loop — engine

Un engine per far **evolvere da sola una piccola app web**. Un gruppo ristretto di persone
(invitate con un codice) usa uno o più **rami**: pagine HTML nate da un **seme**. Il kernel le
serve, ne registra l'uso — tutto, compreso il testo digitato (escluso il PIN), con consenso
esplicito — e ogni notte un agente legge quella telemetria, riscrive la pagina e, quando i gruppi
di persone divergono, la **forka** in un ramo figlio. L'engine non sa nulla di cosa sia il seme:
ogni seme è una pagina HTML che rispetta un contratto.

## I tre territori

La repo (e ogni suo fork) si divide in tre zone, ognuna con un solo proprietario: così gli
aggiornamenti dell'engine arrivano con un merge dall'upstream senza conflitti.

| Proprietario | Percorsi | Contenuto |
|---|---|---|
| Engine | `app/`, `lib/kernel/`, `engine/`, `public/kernel/`, `middleware.ts`, `scripts/`, `tests/`, `.claude/skills/`, configurazione | kernel (registrazione, lobby, rotta dei rami, API `ramo`, telemetria), contratto del seme, validatore, librerie ammesse |
| Sviluppatore | `semi/<nome>/index.html` | l'originale del tuo seme, che l'engine non tocca mai |
| Agente | `rami/<id>/`, `lineage/<id>/` | le copie vive dei semi e la storia delle loro generazioni |

La repo principale contiene un seme di esempio in `semi/esempio/` ma nessun ramo piantato.
`rami/` e `lineage/` non sono ignorati da git: nel tuo fork li committi quando vuoi conservare
lo stato di un esperimento.

## Dal fork al primo ramo

Richiede Node ≥ 22.9 (per il flag `--env-file-if-exists` usato dai comandi).

1. **Forka la repo** su GitHub e clonala.
   ```bash
   npm install
   cp .env.example .env   # poi personalizza i valori (vedi sotto)
   ```
2. **Fai costruire il seme a un'AI.** Consegnale `engine/CONTRATTO-SEME.md` (è scritto per lei:
   regole, API `ramo`, librerie ammesse con i tag pronti, font, formato del blocco di
   dichiarazione) insieme alla tua idea, e salva il risultato in `semi/<nome>/index.html`.
   `semi/esempio/index.html` è un riferimento piccolo e conforme.
3. **Valida il seme.**
   ```bash
   npm run valida-seme -- semi/<nome>
   ```
   Elenca errori e avvisi con la riga e cosa fare; esce con codice ≠ 0 se ci sono errori.
   Ripassa gli errori all'AI finché non dice «Nessun errore».
4. **Crea lo schema del DB del kernel** (idempotente).
   ```bash
   npm run db:init
   ```
5. **Pianta il seme.**
   ```bash
   npm run semina -- semi/<nome> [id]
   ```
   Valida di nuovo, sceglie un id libero (un colore: `rosso`, `blu`, …, oppure quello indicato),
   copia la pagina in `rami/<id>/index.html`, crea il ramo alla generazione 0 nel DB e la
   genesi in `lineage/<id>/gen-0/`. Per sostituire un seme già piantato si archivia il ramo e se
   ne pianta uno nuovo su un altro id. Il comando di archiviazione (`npm run ciclo:archivia`)
   arriva con il piano 2; fino ad allora si archivia a mano nel DB del kernel:
   `UPDATE branches SET status = 'archived', archived_at = <millisecondi> WHERE id = '<id>';` (cartelle e documenti restano).
6. **Avvia.**
   ```bash
   npm run dev
   ```
   Apri `http://localhost:3000/?invite=<INVITE_CODE>`, registrati ed entri nel ramo (con un solo
   ramo vivo la home porta dritta lì; con più rami passa dalla lobby). Il kernel legge
   `rami/<id>/index.html` dal disco a ogni richiesta: una modifica al file si vede ricaricando,
   senza rebuild.

Il **ciclo notturno** (digest della telemetria, proposta, gate, registro, fork, archiviazione) è
oggetto del piano 2: `docs/superpowers/plans/2026-11-13-engine-2-ciclo-notturno.md`. L'esecuzione
automatica su GitHub Actions con utenti reali è il piano 3:
`docs/superpowers/plans/2026-11-13-engine-3-esecutore-cloud.md`. Il design complessivo è in
`docs/superpowers/specs/2026-11-13-engine-semi-html-design.md`.

## Come il kernel serve un ramo

- `/b/<id>` verifica la sessione e che il ramo sia vivo, legge `rami/<id>/index.html`, ci inietta
  lo script del kernel (`public/kernel/cliente.js`: telemetria + oggetto `ramo`) e risponde con
  una Content-Security-Policy che ammette solo script inline, il kernel e gli URL esatti di
  `engine/librerie-ammesse.json`.
- Lo stato condiviso del ramo vive nel DB del kernel, nella tabella `documenti`, e il seme lo
  raggiunge solo tramite `ramo.elenca/leggi/crea/aggiorna/incrementa` (API in `app/api/ramo/`).
- La lobby mostra per ogni ramo lo screenshot della generazione corrente, se presente in
  `lineage/<id>/gen-N/`.
- La lista delle librerie si estende solo modificando `engine/librerie-ammesse.json` (URL esatto
  con versione fissata e hash SRI): il validatore e la CSP la leggono da lì.

## Test

```bash
npm test              # unit (vitest)
npm run test:e2e      # end-to-end (playwright: build + server di produzione sulla porta 3100)
npx tsc --noEmit      # type-check
```

Gli e2e lavorano in `.test-tmp/`: il setup globale crea un DB nuovo, pianta `semi/esempio` come
ramo `rosso` (con `RAMI_DIR` e `LINEAGE_DIR` puntati lì) e verifica registrazione, stato
condiviso tra due persone, CSP e telemetria. La porta si cambia con `PLAYWRIGHT_PORT`.

## Variabili d'ambiente

Vedi `.env.example`. Le principali:

- `TURSO_KERNEL_URL` / `TURSO_KERNEL_TOKEN` — DB del kernel (in locale: `file:./local-kernel.db`;
  in cloud un DB Turso).
- `INVITE_CODE` — codice d'invito condiviso con la cerchia.
- `SESSION_SECRET` — segreto lungo e casuale per firmare i cookie di sessione e derivare
  l'identificativo opaco degli autori; cambiarlo invalida tutte le sessioni esistenti.
- `ADMIN_TOKEN` — abilita `/admin/lineage`: la prima visita con `?token=<ADMIN_TOKEN>`
  imposta un cookie httpOnly e rimuove il token dall'URL; le visite successive passano
  con il solo cookie.
- `RAMI_DIR` / `LINEAGE_DIR` — facoltative: cartelle dei rami vivi e della lineage (default
  `./rami` e `./lineage`).
