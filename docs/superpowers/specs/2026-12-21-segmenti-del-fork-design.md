# Segmenti del fork: dati per persona e caratteristiche attivabili

**Data:** 2026-12-21
**Stato:** approvato da Davide in conversazione («procedi»), con l'aggiunta delle caratteristiche
attivabili una per una
**Origine:** `2026-12-21-semi-per-l-engine-analisi.md`, §3.1 e §7

## 1. Perché

La costituzione concede il fork solo per una divergenza tra segmenti demografici, ma l'estratto
della notte collega a una persona solo il testo digitato: click, durate, scroll e documenti
arrivano senza dire di chi sono. Un seme senza testo non può forkare, comunque lo si progetti.

Con le 10 personas della simulazione, inoltre, quasi ogni persona è un segmento a sé su almeno una
caratteristica: per i test Davide vuole poter tenere attive solo alcune caratteristiche (per
esempio solo il sesso).

## 2. Cosa cambia

### 2.1 L'estratto collega i segnali alle persone

In `estratto-<id>.json` (`lib/ciclo/estrai.ts`), solo campi nuovi, nessuno tolto:

- `utenteSessione: { <sessione>: <utente> }`: rende segmentabili `durate`, `scroll`,
  `frustrazione.rageClick` e `sessioniBrevi`, che sono già per sessione;
- `click[].perUtente: { <utente>: <n> }`: quanti click ha fatto ciascuno su quell'elemento;
- `documenti[].ultimi[].autore`: l'id interno dell'autore del documento.

`<utente>` è l'id interno casuale degli utenti, lo stesso che l'agente vede già in `bozze` e in
`demografia`. Niente nickname. L'identificativo anonimo che vedono i semi (`autore` dell'API
`ramo`) resta un'altra cosa e non entra nell'estratto. La sonda dell'health check resta esclusa da
tutto.

### 2.2 Caratteristiche attivabili

Variabile d'ambiente `CICLO_SEGMENTI_FORK`: elenco separato da virgole tra `sex`, `age_band`,
`education`, `profession` (i nomi dei campi di `demografia`).

| Valore | Effetto |
|---|---|
| non impostata o vuota | tutte e quattro (comportamento di oggi) |
| `sex` | solo il sesso |
| `sex,education` | sesso e istruzione |
| `nessuno` | nessun fork |
| un nome sconosciuto | errore: estrazione e fork falliscono con un messaggio chiaro |

Effetti, in due punti, perché valga per entrambi gli esecutori:

1. **Estrazione**: `demografia` contiene solo le caratteristiche attive (l'agente non vede le altre
   e non ci ragiona sopra); `riepilogo.json` ed `estratto-<id>.json` riportano
   `segmentiFork: [...]` (vuoto = fork spento).
2. **Fork** (`forka` in `lib/ciclo/fork.ts`, usata sia da `ciclo:fork` in locale sia dal runner in
   cloud): prima di creare qualunque cosa rifiuta il fork se l'elenco è vuoto, se `segmento` non
   nomina nessuna caratteristica attiva, o se ne nomina una spenta. Il rifiuto non lascia tracce,
   come quello per i 4 rami vivi.

Il `segmento` deve quindi nominare il campo, nella forma `<campo>: <valori>` (per esempio
`sex: F`, `age_band: 55-64, 65+`). Il prompt lo chiede esplicitamente.

### 2.3 Almeno due persone per gruppo

Costituzione §4 e prompt: la divergenza che giustifica un fork deve poggiare su **almeno 2 persone
distinte in ciascuno dei gruppi confrontati**, nella finestra o sommando le notti precedenti dai
digest; il digest e la motivazione dicono quante persone ci sono in ogni gruppo. Non è verificabile
in modo deterministico: è una regola per l'agente.

## 3. Dove si imposta

- In locale: `.env` (letto da `ciclo:estrai` e `ciclo:fork`, quindi anche da `simula-giorni`).
- In cloud: variabile del repo `CICLO_SEGMENTI_FORK` (Settings → Secrets and variables → Actions →
  Variables), passata dal workflow al passo «Notte del ciclo».
- README (tabella «Per chi forka») e `.env.example`.

## 4. Fuori scopo

- Segmenti che non siano demografici (gruppi di comportamento).
- Combinazioni (per esempio «donne 55+»): un segmento può nominare più campi attivi, ma non c'è
  una regola dedicata.

## 5. Test

- `segmentiFork(env)`: default, elenco, spazi, `nessuno`, nome sconosciuto.
- `segmentoAmmesso(segmento, attivi)`: campo attivo, campo spento, nessun campo, fork spento.
- `estraiFinestra`: `utenteSessione`, `click[].perUtente`, `ultimi[].autore`, sonda esclusa,
  `demografia` filtrata, `segmentiFork` nell'estratto e nel riepilogo.
- `forka`: rifiuti senza tracce (fork spento, campo spento, nessun campo); fork concesso con un
  campo attivo.
