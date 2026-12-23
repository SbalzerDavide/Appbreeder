# Storico dei rami, rigenerato a fine notte

**Data:** 2026-12-21
**Stato:** approvato da Davide in conversazione («procedi con lo storico a fine notte»)

## 1. Perché

Davide vuole ragionare sullo storico delle modifiche di ogni ramo dopo una simulazione (o dopo
mesi in cloud). Oggi le informazioni ci sono ma sono sparse: `lineage/<id>/gen-N/` (pagina,
changelog, digest), le note di `scartate/`, `notti/`, `fork-annullati/`, `ORIGINE.md`,
`ARCHIVIATO.md`, la tabella `generations` e la telemetria nel DB. Le notti sotto soglia non
lasciano traccia nel ramo, e `generations.metrics_json` resta sempre vuota.

## 2. Cosa

Ogni ramo che ha una cartella `lineage/<id>/` riceve due file, **riscritti da capo** a ogni notte
a partire da lineage, DB e telemetria (mai aggiunti in coda: restano corretti dopo una notte
interrotta, una riconciliazione in cloud o un fork annullato):

- `lineage/<id>/storico.json`: i dati, per analizzarli;
- `lineage/<id>/STORICO.md`: gli stessi dati da leggere.

Inoltre `generations.metrics_json` di ogni generazione riceve l'uso di quella generazione
(sessioni, persone, gruppi, eventi per tipo), aggiornato ogni notte.

Il file non contiene la data in cui è stato scritto: due notti senza novità producono file
identici, così in git cambia solo ciò che è cambiato davvero.

### 2.1 Le notti

Una notte è una finestra chiusa di `cicli` `(da, a]`, considerata solo se il ramo esisteva
(`created_at ≤ a`) e non era già archiviato. Per ogni notte e ramo:

- `sessioni`, `persone`, `sopraSoglia` (≥ 3 sessioni da ≥ 2 persone, come l'estrattore), sonda
  esclusa;
- `gruppi`: persone per valore di ogni caratteristica attiva in `CICLO_SEGMENTI_FORK` (per
  esempio `{ sex: { F: 2, M: 1 } }`);
- `esiti`: ciò che è successo quella notte, in ordine di tempo. Un esito con momento `q`
  appartiene alla notte con la `a` più grande `≤ q` (gli esiti si scrivono dopo l'estrazione);
  l'archiviazione, che avviene prima dell'estrazione, alla notte con la `a` più piccola `≥ q`;
- `giorno`: dal campo `giorno:` di un esito di quella notte, se c'è.

Esiti possibili: `generazione` (con il tipo), `scartata`, `guasto`, `fork` (figlio e segmento),
`fork annullato`, `archiviato`. Senza esiti: `sotto soglia`, oppure `nessun esito` se il ramo era
sopra soglia (digest fallito o nessuna proposta valida).

### 2.2 Le generazioni

Per ogni `gen-N` della lineage: momento, giorno, modello (da `generations`), e

- `tipo`: `genesi` (la prima generazione di un ramo piantato), `nascita da fork` (la prima
  generazione di un figlio, con la mutazione per il segmento), `nessuna modifica` (pagina identica
  alla precedente), altrimenti dalla priorità scritta nel changelog — `(a)` → `correzione`,
  `(b)` → `amplificazione`, assente → `modifica`;
- `leve`: leve del blocco di dichiarazione cambiate, aggiunte o tolte rispetto alla precedente,
  con valore vecchio e nuovo; `librerie` aggiunte e tolte;
- `righe`: righe aggiunte e tolte rispetto alla precedente (confronto come insiemi di righe: una
  riga spostata non conta);
- `motivo`: la prima frase della sezione «Perché» del changelog;
- `uso`: sessioni, persone, gruppi ed eventi per tipo con quella generazione (gli stessi numeri
  di `metrics_json`).

Per un figlio di fork la generazione precedente della prima generazione è la pagina del padre
alla generazione di nascita (`born_generation`), se è ancora nella lineage del padre.

## 3. Quando gira

- Comando `npm run ciclo:storico` (stampa un JSON con i rami scritti), utilizzabile a mano.
- **Cloud** (`eseguiNotte`): subito dopo la chiusura della finestra; un errore dello storico
  finisce nelle note della notte e non la fa fallire.
- **Locale** (`simula-giorni`): dopo `ciclo:chiudi`, nello stesso passo; un errore è registrato
  nella timeline e non ferma la corsa.

L'agente notturno **non** legge lo storico: il prompt non cambia (scelta di Davide, per non
alterare il comportamento da osservare).

**Aggiornamento 2026-12-23:** su richiesta di Davide ora lo legge, insieme a `storia-<id>.json`.

## 4. Test

- notti sotto soglia, sopra soglia senza esito, con generazione; attribuzione degli esiti alla
  notte giusta, archiviazione compresa;
- tipi di generazione; leve cambiate; righe; motivo;
- gruppi secondo le caratteristiche attive;
- fork: esito nel padre, genesi nel figlio confrontata con la pagina del padre;
- scrittura idempotente (due esecuzioni, file identici) e `metrics_json` aggiornato;
- `eseguiNotte` chiama lo storico dopo la chiusura e sopravvive a un suo errore.
