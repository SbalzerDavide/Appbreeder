# Semina 3 — «La fune» sul ramo parallelo `viola`

**Data:** 2026-07-22
**Stato:** approvato (sezioni A e B)
**Autore:** Davide Sbalzer + Claude
**Origine:** scheda 5.1 del vivaio (`2026-07-22-vivaio-semi-design.md`)

## 1. Perché questo seme, perché un ramo parallelo

Dal vivaio: la fune è il seme-fazione, il candidato più forte al **primo fork**
(zero fork in due esperimenti). Meccanica opposta al muro del rosso — zero
scrittura, pura competizione — quindi non cannibalizza l'esperimento 2, che è vivo
e sano (gen-15, mutazioni in corso) e continua indisturbato. Con due rami vivi la
lobby si attiva da sola e la cerchia si divide l'attenzione: la competizione tra
semi è parte dell'esperimento.

Il ramo si chiama **viola**: fuori da `COLOR_POOL = ['blu','verde','giallo']` di
simula-giorni, così i tre colori di fork restano liberi (col cap di 4 rami vivi
restano 2 slot di fork).

## 2. Il seme

Tre geni neutri, tutti a stato condiviso (DB di ramo), nessuno scopo dichiarato:

1. **Le due zone** — sopra la piega, due grandi aree cliccabili senza etichette ai
   lati opposti (aria-label `sinistra`/`destra` per la sola accessibilità). Ogni
   click sposta l'ago verso quel lato.
2. **L'ago** — indicatore su una traccia orizzontale, posizione ∈ [−100, +100],
   parte da 0. Ogni click vale ±`PASSO` (4). Il tempo lo riporta verso il centro:
   **decadimento esponenziale con emivita 6 ore**, calcolato alla lettura da
   `(valore, aggiornato_a)` — niente cron. `PASSO` ed `EMIVITA` sono costanti
   nominate in testa al file: leve pronte per l'amplificazione notturna.
3. **La striscia dei giorni** — sotto la piega (spaziatore ~55vh come nel rosso):
   una mini-traccia per ogni giorno passato con un punto sulla posizione di fine
   giornata. Si accumula da sola; scritta pigramente alla prima azione o lettura
   del giorno nuovo, **prima** di applicare l'eventuale spinta, così la
   ricostruzione al confine di mezzanotte è sempre esatta (a quel punto
   `aggiornato_a` precede sempre la mezzanotte da ricostruire). Più giorni
   saltati vengono ricostruiti tutti in un colpo: il decadimento è deterministico,
   una riga `INSERT OR IGNORE` per ogni mezzanotte mancante.

**Fisica della spinta**: al click il server calcola il valore decaduto ad adesso,
somma ±PASSO, clampa a ±100, scrive `(nuovo, adesso)`. Costanti (`PASSO`,
`EMIVITA`) e funzione pura di decadimento vivono in `app/b/viola/fisica.ts`,
esportate → test unitario (vitest).

**Direzioni di evoluzione pronte** (perché l'agente non stagni): forza del tiro
(spinte ravvicinate di più utenti valgono di più — la tabella `spinte` c'è già),
estremi raggiungibili (cap ±100 toccato → estendere la corsa), ritmo di
decadimento (EMIVITA), lunghezza/resa della striscia storica.

**Potenziale di fork**: se i segmenti spingono sistematicamente da lati opposti,
la telemetria lo vede subito (click zona sinistra vs destra per utente) — la
divergenza più leggibile mai messa davanti al digest.

## 3. Dati e infrastruttura

- DB di ramo (convenzione esistente): `TURSO_BRANCH_VIOLA_URL=file:./branch-viola.db`
  in `.env` e `.env.example`; per gli e2e `file:./.test-tmp/e2e-branch-viola.db`
  in `playwright.config.ts`. Fallimento esplicito senza fallback se manca.
- Schema creato dal seme al primo accesso (`app/b/viola/db.ts`, come il rosso):
  - `fune(id=1, valore REAL, aggiornato_a INTEGER)`
  - `fune_storia(giorno TEXT PK 'YYYY-MM-DD', valore_finale REAL)`
  - `spinte(id, direzione, creato_a)` — **margine sommerso**: ogni spinta
    registrata (nessun utente, nessun testo), non mostrata al giorno 0, pronta a
    riaffiorare per amplificazione.
- Scritture via server action (`actions.ts`): `spingi(direzione: -1 | 1)` +
  `revalidatePath('/b/viola')`. Le action passano dal middleware: senza sessione
  non vengono eseguite.
- Nessun aggiornamento live tra utenti (si vede al ricaricamento): l'eventuale
  polling è lasciato all'evoluzione.
- Privacy: nessun testo, nessun identificatore utente nel DB di ramo; la
  telemetria del kernel resta l'unica raccolta dati.

Contratto coi test e2e (adattato una tantum dallo sperimentatore, non dall'agente):
`seed-zona-sinistra`, `seed-zona-destra` = le due zone; `seed-ago` = l'indicatore;
`seed-giorno-<n>` = le righe della striscia (n = indice progressivo, 0 = la più
recente).

## 4. Innesto nel kernel

1. **Nascita del ramo** (`lib/kernel/db.ts`): `seedGenesis` diventa idempotente
   per-ramo (lista di genesi `[rosso, viola]`: per ciascuno, se il ramo non
   esiste, INSERT in `branches` a gen 0 + riga `generations` con `model='seed'`).
   Rilanciare `npm run db:init` sul DB locale aggiunge il viola a gen-0 senza
   toccare il rosso. Nessun cambio allo schema del kernel.
2. **Adattamento e2e** (una tantum):
   - `register-and-seed.spec.ts`: con due rami vivi la registrazione atterra
     sulla lobby («Scegli») — il test diventa: registrazione → lobby con due
     card → click sulla card rosso → `/b/rosso`.
   - `telemetry.spec.ts`: la navigazione verso il rosso passa esplicitamente
     dalla lobby; i selettori del rosso restano invariati.
   - Nuovo `fune.spec.ts`: dalla lobby al viola; zone, ago e striscia visibili;
     spinta in un contesto → dopo reload in un secondo contesto l'ago si è mosso.
3. **Lineage**: `lineage/viola/gen-0/` con `changelog.md` («Seme: la fune — due
   zone, un ago, la striscia dei giorni»), `snapshot/` e `screenshot.png`.
4. **simula-giorni**: zero modifiche — pipeline già multi-ramo, soglia per ramo,
   personas con comportamenti di lobby già definiti. Effetto collaterale
   accettato: il traffico si divide, alcuni rami salteranno il turno più spesso.
5. **Cosa non cambia**: middleware, telemetria, tutta la cartella
   `app/b/rosso/`; della lobby cambia solo la voce `viola: '#8e44ad'` in
   `COLOR_MAP` (il pallino della card, altrimenti grigio di fallback).

## 5. Nota sulla simulazione (limite noto e accettato)

L'emivita di 6h è scelta perché nel tempo compresso di simula-giorni il
decadimento sia quasi nullo dentro una giornata virtuale e parziale tra una corsa
e l'altra. La striscia dei giorni cresce per giorno di calendario reale: in
simulazione si popola più lentamente dei giorni virtuali.

## 6. Flusso di sviluppo

La semina si implementa su un **feature branch git** (breve, di sviluppo) e
arriva su `main` solo a gate passati. I branch git restano brevi: l'agente
notturno muta i file sul working tree di `main` e la storia dell'esperimento
vive nel lineage, non in git — nessun seme vive a lungo su un branch parallelo.

## 7. Gate di accettazione

`npx tsc --noEmit` pulito; `npm test` verde (incluso il test unitario del
decadimento); `npm run test:e2e` verde col dev server spento; verifica manuale
multi-contesto (spinta di un utente visibile a un altro dopo reload); il rosso
resta alla sua generazione col suo DB intatto.
