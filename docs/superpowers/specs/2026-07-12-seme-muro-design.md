# Seme 2 — «Il muro»

**Data:** 2026-07-12
**Stato:** approvato (scelta A + reset del rosso)
**Autore:** Davide Sbalzer + Claude

## 1. Perché un nuovo seme

Lezioni dal primo esperimento (30 giorni simulati, 26 generazioni, convergenza a gen 14):

1. **Il selettore reale è la telemetria**: i geni invisibili ai digest (drag) muoiono anche se amati; i geni osservabili (input) vincono. → Ogni gene del nuovo seme emette click/input/scroll.
2. **Geni indipendenti → convergenza rapida**: chiusi i tre loop, l'agente ha smesso di mutare per 11 notti. → Serve contenuto che si accumula da solo.
3. **Esperienza individuale (localStorage) → zero fork**: nessuna divergenza tra segmenti mai visibile. → Geni condivisi tra utenti.
4. **Scroll mai attivato**: pagina sopra la piega per un mese. → Un gene vive sotto la piega.

## 2. Il seme

Tre geni neutri, **tutti a stato condiviso** (DB di ramo), nessuno scopo dichiarato:

1. **Campo che pubblica** — un input + bottone «+»; il testo inviato (max 280 caratteri, trim, vuoto ignorato con nudge) appare in un elenco anonimo con l'ora, visibile a tutti (ultime 50 voci, più recente in alto).
2. **Numero cliccabile** — un grande numero; ogni click di chiunque lo incrementa. Nessuna etichetta: la semantica deve emergere.
3. **Mattonelle** — 30 quadrati grigi sotto la piega (spaziatore ~55vh); un click commuta acceso/spento per tutti.

Contratto con i test kernel e2e (adattati una tantum dallo sperimentatore, non dall'agente):
`seed-input` = input figlio diretto di `<main>` (selettore telemetrico `main > input`);
`seed-button` = bottone di invio, cliccabile a raffica senza submit di form;
`seed-counter` = il numero (sostituisce `seed-draggable`); `seed-tile-N` = mattonelle.

## 3. Dati e infrastruttura

- DB di ramo (convenzione esistente): `TURSO_BRANCH_ROSSO_URL=file:./branch-rosso.db` in `.env`;
  per gli e2e `file:./.test-tmp/e2e-branch-rosso.db` in `playwright.config.ts`.
- Schema creato dal seme stesso al primo accesso (`app/b/rosso/db.ts`):
  `muro(id, testo, creato_a)`, `contatore(id=1, valore)`, `mattonelle(indice 0..29, accesa)`.
- Scritture via server action (`actions.ts`): `pubblica`, `incrementa`, `commuta` + `revalidatePath`.
  Le action passano dal middleware: senza sessione non vengono eseguite.
- Nessun aggiornamento live tra utenti (si vede al ricaricamento): l'eventuale polling è lasciato all'evoluzione.
- Privacy: il testo pubblicato è **dato del ramo** inviato volontariamente (come da design §4.2 del kernel);
  la telemetria del kernel continua a registrare solo lunghezze. Cerchia fidata, niente nomi accanto alle voci.

## 4. Reset dell'esperimento (approvato)

1. Archivio esperimento 1: `lineage/` → `lineage-archivio-esp1/` + copia di `local-kernel.db`.
2. DB kernel: svuotare `events`, `sessions`, `generations`; `branches.rosso` → gen 0 (utenti conservati);
   nuova riga gen 0 in `generations` (`model='seed'`).
3. `branch-rosso.db` nuovo (vuoto, schema al primo accesso).
4. `.sim-utenti/state.json` azzerato (day 0); profili conservati (i cookie muoiono con le sessioni:
   gli agenti ri-loggano con nickname+PIN; anche l'utente reale dovrà rientrare).
5. Nuovo `lineage/rosso/gen-0/` con snapshot e screenshot.

## 5. Gate di accettazione

`npx tsc --noEmit` pulito; `npm test` verde; `npm run test:e2e` verde (col dev server spento);
verifica manuale multi-contesto: una voce pubblicata da un utente è visibile a un altro,
il contatore e le mattonelle si propagano tra contesti.
