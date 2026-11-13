# Experiment Loop — kernel

Un esperimento di evoluzione automatica di un'app: un gruppo ristretto di persone
(invitate con un codice) usa piccole app ("rami") che vengono rigenerate ogni notte
da un agente; la telemetria d'uso — che registra tutto, compreso il testo digitato (escluso il PIN),
con consenso esplicito alla registrazione —
alimenta la selezione delle generazioni successive. Questo repository contiene il
kernel: registrazione/login con nickname+PIN, gestione rami e generazioni su
Turso/libSQL, lobby di scelta, ingestione telemetria e registro admin della lineage.

## Setup

Richiede Node ≥ 22.9 (necessario per il flag `--env-file-if-exists` usato da `db:init`).

```bash
npm install
cp .env.example .env   # poi personalizza i valori
npm run db:init        # crea lo schema e il ramo seme (legge .env)
npm run dev
```

> DB creati prima dell'aggiunta dello schema `client_ts`/`seq` non sono compatibili:
> vanno ricreati con `npm run db:init` (non è fornita una migrazione ALTER).

## Test

```bash
npm test              # unit (vitest)
npm run test:e2e      # end-to-end (playwright: build + server di produzione)
npx tsc --noEmit      # type-check
```

## Variabili d'ambiente

Vedi `.env.example`. Le principali:

- `TURSO_KERNEL_URL` / `TURSO_KERNEL_TOKEN` — DB del kernel (in locale: `file:./local-kernel.db`).
- `INVITE_CODE` — codice d'invito condiviso con la cerchia.
- `SESSION_SECRET` — segreto lungo e casuale per firmare i cookie di sessione;
  cambiarlo invalida tutte le sessioni esistenti.
- `ADMIN_TOKEN` — abilita `/admin/lineage`: la prima visita con `?token=<ADMIN_TOKEN>`
  imposta un cookie httpOnly e rimuove il token dall'URL; le visite successive passano
  con il solo cookie.

Dopo questo aggiornamento, esegui nuovamente `npm run db:init` per creare in modo
idempotente la tabella del rate limit. I vecchi cookie non firmati non sono più
validi: gli utenti dovranno effettuare nuovamente il login e riacquisire l'invito.

### Convenzione per-ramo

Ogni ramo ha un proprio DB dedicato tramite coppie di variabili
`TURSO_BRANCH_<ID>_URL` / `TURSO_BRANCH_<ID>_TOKEN`, dove `<ID>` è l'id del ramo in
maiuscolo (es. `TURSO_BRANCH_ROSSO_URL`). Se la variabile URL manca, l'accesso al DB
del ramo fallisce con `BranchDbNotProvisionedError` (nessun fallback silenzioso).
