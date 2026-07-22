# Costituzione propositiva sui geni premiati — design

Data: 2026-07-12
Stato: approvato (mandato «equilibrato»)

## Problema

Nella corsa di 20 giorni virtuali (gen 1–13 del ramo `rosso`) il ciclo evolutivo non ha
mai applicato una mutazione: tutti i changelog terminano con «Cambiato: nulla». La
costituzione nel prompt del digest (`.claude/skills/simula-giorni/workflow.js`,
`digestPrompt`) dice «Evolvi ciò che i dati premiano, correggi ciò che frustra», ma
l'agente la interpreta come «agisci solo se qualcosa frustra»: con telemetria sana
(zero errori JS, zero rage-click) converge su «nessuna modifica» ogni notte, anche
davanti a segnali di reward ripetuti (mattonelle dominanti per 10+ notti, tetto dei
280 caratteri del muro toccato due volte dallo stesso utente).

## Decisione

Mandato **equilibrato**: un gene premiato da ≥2 notti rende l'amplificazione il
default della notte; «nessuna modifica» resta legittima ma con onere della prova
invertito (il changelog deve giustificare perché nessun gene premiato merita
amplificazione stanotte). Scartata la variante «forte anti-stagnazione» (mutazione
obbligatoria dopo 2 notti ferme) e quella «soft» (solo chiarimento senza soglie).

## Modifica

Solo testo del prompt in `digestPrompt` (`workflow.js`). Nessun cambio a schema di
output, soglia di attività, pipeline di applicazione, gate o personas.

1. **COMPITI, punto 1 (digest)** — aggiungere il calcolo esplicito dei _geni
   premiati_: elementi con engagement dominante o in crescita, o con reazioni
   testuali positive, in almeno 2 delle ultime notti. La memoria tra notti viene dai
   changelog del lineage (il digest già li legge). Alternativa scartata: tracciare i
   geni premiati in `state.json` — macchinario in più per un dato già presente nei
   changelog.

2. **COSTITUZIONE, punto 3** — sostituire le frasi «Evolvi ciò che i dati premiano,
   correggi ciò che frustra, non fare redesign gratuiti. "Nessuna modifica" è una
   scelta legittima se i dati non chiedono nulla.» con la priorità a tre livelli:
   - (a) frustrazione o errori reali → correggerli viene prima di tutto;
   - (b) altrimenti, se esiste un gene premiato da ≥2 notti, l'amplificazione è il
     default: mutazione piccola e reversibile che approfondisce quel gene
     (estenderlo, dargli più spazio, rimuovere un suo limite che gli utenti
     raggiungono), massimo un gene amplificato per notte, mai un redesign;
   - (c) «nessuna modifica» resta legittima solo se il changelog giustifica
     esplicitamente perché nessun gene premiato merita amplificazione stanotte.

## Invarianti

Restano intatti: changelog onesto (osservato / cambio / perché), divieto di dark
pattern, niente nuove dipendenze npm, pagina <3s, comprensibile senza istruzioni,
fork solo su divergenza osservata nei dati, soglia ≥3 sessioni / ≥2 utenti.

## Verifica

Corsa breve (3 giorni virtuali, modalità `full`) sulla coorte esistente: con le
mattonelle premiate da 10+ notti e il tetto 280 toccato due volte, la prima notte
sopra soglia deve produrre una mutazione reale (changelog con «Cambiato:» non
vuoto e snapshot diverso dalla generazione precedente).
