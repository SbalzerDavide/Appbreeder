# Esperimenti indipendenti: `ESPERIMENTO` e `ESPERIMENTI_DIR`

Data: 2026-12-21. Stato: approvato da Davide in conversazione («sì, procedi con ESPERIMENTO e
ESPERIMENTI_DIR»).

## Perché

Davide vuole provare 4-5 semi, uno per volta, ciascuno con la sua simulazione di un mese, e poterli
riprendere quando vuole. Oggi l'engine ha un solo stato: un DB, una `rami/`, una `lineage/`, un giorno
virtuale e un set di profili delle personas. Piantare un secondo seme lo mette accanto al primo, nello
stesso esperimento; archiviare il primo lo chiude per sempre.

Lo stesso serve a chi forka: clonare l'engine così com'è, tenere i propri esperimenti in una repo
propria, provarne più d'uno senza che si mescolino.

## Obiettivi

- Un **esperimento** è una cartella con tutto il suo stato: DB, pagine vive, lineage (storico
  compreso), stato della simulazione, caratteristiche del fork.
- Si sceglie con **una variabile**, `ESPERIMENTO=<nome>`: kernel, comandi del ciclo, storico e skill di
  simulazione usano tutti le cartelle di quell'esperimento.
- **`ESPERIMENTI_DIR`** dice dove stanno gli esperimenti: di default `./esperimenti` nella repo
  dell'engine, oppure un percorso fuori, tipicamente un'altra repo git.
- Riprendere un esperimento = sceglierlo, riavviare il server, rilanciare la simulazione: riparte dal
  giorno virtuale in cui era rimasto.
- Senza `ESPERIMENTO` tutto funziona come oggi.

## Non obiettivi

- **Il cloud.** Il workflow notturno resta per un solo esperimento, senza `ESPERIMENTO`, con le
  pagine nella repo dell'engine. Separare la repo esperimenti in cloud (checkout di due repo, commit
  nell'altra, deploy con pagine esterne) è un lavoro a parte.
- Un DB remoto (Turso) per esperimento: un esperimento usa sempre il suo file `kernel.db`.
- Copiare, rinominare, cancellare esperimenti: sono cartelle, si fa a mano.

## Anti-obiettivi

- Pezzi di due esperimenti mescolati (il DB di uno con le cartelle dell'altro): l'engine deve
  rifiutarsi, non indovinare.
- Un esperimento che sfugge alla verifica d'integrità del digest perché sta in un'altra repo.

## Approcci considerati

1. **Un branch git per esperimento.** Scartato: il DB (telemetria) non è in git, cambiando branch
   i dati non seguono; commit dell'engine e degli esperimenti si mescolano.
2. **Una copia della repo per esperimento.** Scartato: ogni aggiornamento dell'engine va portato a
   mano in ogni copia.
3. **Una cartella per esperimento, scelta da una variabile.** Scelto: lo stato di una prova sta in
   un posto, l'engine resta uno solo, e la cartella può stare in un'altra repo.

## Disegno

### Struttura

```
<ESPERIMENTI_DIR>/<nome>/
  esperimento.json   { nome, creato, seme, segmentiFork }        (in git)
  .gitignore         kernel.db*, sim/                             (in git)
  kernel.db          DB del kernel                                (ignorato)
  rami/  lineage/    pagine vive e storia, STORICO.md compreso    (in git, quando lo si chiede)
  sim/               state.json e profiles/ della simulazione     (ignorato: contiene sessioni)
```

- `ESPERIMENTI_DIR` è risolta rispetto alla cartella da cui si lanciano i comandi (la radice
  dell'engine), come oggi `RAMI_DIR`.
- Nome: minuscole, cifre e trattini, 1-32 caratteri, iniziale lettera o cifra; `semi` è riservato
  (cartella suggerita per i semi nella repo esperimenti).
- `segmentiFork` ha la stessa sintassi di `CICLO_SEGMENTI_FORK` (vuoto = tutte, `nessuno`, `sex`,
  `sex,education`). Si cambia modificando il file.

### Esperimento attivo

`esperimentoAttivo(env)` (in `lib/kernel/esperimento.ts`, senza dipendenze dal resto):
- `ESPERIMENTO` vuota o assente → `null`, comportamento di oggi;
- nome non valido → errore;
- `TURSO_KERNEL_URL`, `RAMI_DIR`, `LINEAGE_DIR` o `CICLO_SEGMENTI_FORK` non vuote → errore che dice
  di toglierle: con un esperimento attivo le decide l'esperimento. `TURSO_KERNEL_TOKEN` viene ignorata
  (un DB `file:` non la usa);
- cartella senza `esperimento.json` → errore che suggerisce `npm run esperimento -- nuovo`.

Le funzioni che usano gli stessi percorsi ne tengono conto:
- `dirRami()`, `dirLineage()` → `<radice>/rami`, `<radice>/lineage`;
- `createKernelClient()` senza URL esplicito → `file:<radice>/kernel.db`;
- `segmentiFork()` → il valore di `esperimento.json`;
- `dirLavoro()` (nuova) → `.ciclo/<nome>` invece di `.ciclo`: la cartella di lavoro dell'agente
  resta nella repo dell'engine, così i suoi permessi e l'esclusione dalla verifica d'integrità non
  cambiano, ma due esperimenti non si sovrascrivono le notti.

### Verifica d'integrità

La fotografia del digest copre la repo dell'engine. Se l'esperimento attivo sta in un'altra repo
git, `istantanea` fotografa anche quella (`{ albero, esperimenti }`) e `verifica` rimette a posto
anche lì; i percorsi riportati sono relativi alla radice dell'engine (assoluti per i file della
repo esperimenti). CLI:
`ciclo:integrita -- verifica <albero> [<albero-esperimenti>]`; se serve e manca, errore.

Guasto trovato durante il lavoro, già presente prima: `git add -A -- . ':(exclude).ciclo'` fallisce
quando `.ciclo/` esiste ed è ignorata da git, come nella repo vera dopo l'estrazione di ogni notte.
La fotografia falliva sempre e il digest girava senza verifica («integrita non verificata»); i test
non lo vedevano perché la loro repo di prova non ignora `.ciclo/`. Ora gli esclusi già ignorati non
entrano nel pathspec, con un test che riproduce la repo vera.

Per questo un esperimento deve stare in una repo git e non in una cartella ignorata: `nuovo` e `usa`
lo controllano e si rifiutano spiegando cosa fare (`git init` nella repo esperimenti).

### Comando `npm run esperimento`

- `nuovo <nome> --seme <percorso> [--segmenti <valori>] [--id <ramo>]`: controlla nome, segmenti e
  posizione; crea la cartella, `esperimento.json`, `.gitignore`, `sim/profiles/`; inizializza il DB
  e pianta il seme (stessa `semina` di oggi). Non attiva l'esperimento. Ignora `TURSO_KERNEL_URL` e
  le altre variabili del `.env`: scrive solo nella cartella nuova. Se fallisce a metà, la cartella
  viene rimossa.
- `usa <nome>`: controlla che esista e che il `.env` non abbia le variabili in conflitto (se le ha,
  le elenca e non cambia nulla); scrive `ESPERIMENTO=<nome>` nel `.env`. Ricorda di riavviare il
  server.
- `nessuno`: toglie `ESPERIMENTO` dal `.env`.
- `elenco`: per ogni esperimento, attivo o no, seme, caratteristiche del fork, giorno virtuale, rami
  vivi e generazioni.
- `attivo`: JSON con nome, radice, db, rami, lineage, sim, lavoro e segmenti dell'esperimento attivo
  (o dei percorsi di oggi, senza esperimento). Lo usano gli script della skill e il pre-flight.

### Server e simulazione

- `/api/health` riporta `esperimento` quando è impostato: il pre-flight (`warmup.mjs`) controlla che
  il server serva lo stesso esperimento dell'ambiente, e altrimenti chiede di riavviarlo.
- `warmup.mjs` e `registra-utenti.mjs` leggono DB, rami e profili da `esperimento attivo`.
- Il workflow riceve `lavoro` negli argomenti (default `.ciclo`) e `simDir` dell'esperimento.
- `vitest.config.ts` e `playwright.config.ts` azzerano `ESPERIMENTO`: i test restano ermetici anche
  quando il gate di `ciclo:applica` li lancia con l'ambiente del `.env`.

## Lasciato a chi costruisce

Formato dell'output di `elenco`, messaggi d'errore, dettagli dei test.
