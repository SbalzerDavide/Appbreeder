# Vivaio di semi — catalogo per le prossime semine

**Data:** 2026-07-22
**Stato:** approvato (impianto + 7 schede)
**Autore:** Davide Sbalzer + Claude

## 1. Scopo

Un catalogo di semi candidati da cui pescare alla prossima semina (seme 3 del rosso,
o un ramo parallelo). Nessuna implementazione ora: ogni scheda è abbastanza sviluppata
da poter diventare una spec di semina con un passaggio di dettaglio (schema DB
definitivo, contratto coi test e2e, reset).

Criteri di «interessante» (scelti dallo sperimentatore):

1. **Comportamento emergente** — la cerchia inventa usi non previsti.
2. **Evoluzione ricca e continua** — molti limiti raggiungibili, l'agente non stagna.
3. **Provocare il primo fork** — zero fork in due esperimenti; ogni scheda deve
   dichiarare perché potrebbe far divergere i segmenti.

## 2. Assi di diversità

Ogni seme occupa una combinazione diversa; nessun doppione genetico nel vivaio.

- **Intenzione**: neutro (semantica emergente) ↔ dichiarato (una tensione minima,
  mai istruzioni).
- **Meccanica**: accumulo · consumo/decadimento · territorio · curation/competizione.
- **Simmetria**: tutti vedono/possono le stesse cose ↔ asimmetrico (visibilità o
  azioni divergono).
- **Tempo**: istantaneo ↔ ritmato (il tempo reale è un attore: decadimento, reveal,
  crescita).

## 3. Principi ereditati e nuovi

Dalle lezioni dell'esperimento 1 (vedi spec seme-muro §1):

1. Ogni gene emette click/input/scroll — ciò che la telemetria non vede muore.
2. Serve contenuto che si accumula da solo — i loop chiudibili convergono.
3. Stato condiviso su DB di ramo — il localStorage individuale non forka mai.
4. Almeno un gene vive sotto la piega.

Nuovo principio dai dati dell'esperimento 2 (**margine sommerso**): l'agente notturno
non può provare il DB di ramo (vincolo ambiente della costituzione), quindi le
mutazioni toccano quasi solo la superficie. Ogni seme deve nascere con lo stato
condiviso già più ricco di ciò che mostra: tabelle e colonne pronte a riaffiorare
per amplificazione (es. `spinte` per i trend del peso, `istantanee` per la galleria
del pixel).

Ogni scheda ha una colonna obbligatoria: **perché potrebbe forkare**.

## 4. Formato scheda

1. Nome + posizione sugli assi
2. Geni (2–3, ognuno osservabile; include il gene sotto la piega)
3. Stato condiviso (schema in una riga)
4. Direzioni di evoluzione (≥3 limiti raggiungibili)
5. Perché potrebbe forkare
6. Rischi (una riga)

## 5. Le schede

### 5.1 · La fune — neutro · competizione/decadimento · simmetrico · istantaneo+tempo

- **Geni**: due grandi zone cliccabili ai lati opposti, senza etichette; ogni click
  sposta un indicatore verso quel lato. L'indicatore decade verso il centro col
  passare del tempo (calcolato alla lettura da `(valore, aggiornato_a)` — niente
  cron). Sotto la piega: la **striscia dei giorni**, posizione finale di ogni giorno
  passato, che si accumula da sola.
- **Stato condiviso**: `fune(id=1, valore, aggiornato_a)` +
  `fune_storia(giorno, valore_finale)`.
- **Direzioni di evoluzione**: forza del tiro (click ravvicinati di più utenti
  spingono di più), estremi raggiungibili (cap toccato → estendere la corsa), ritmo
  di decadimento, lunghezza della striscia storica.
- **Perché potrebbe forkare**: è il seme-fazione. Se i segmenti spingono
  sistematicamente da lati opposti, la telemetria lo vede subito (click zona
  sinistra vs destra per utente) — la divergenza più leggibile mai messa davanti
  al digest.
- **Rischi**: se un lato «vince» stabilmente, apatia; è quasi un mono-gene.

### 5.2 · La candela — neutro · consumo/cura · simmetrico · ritmato

- **Geni**: una fiamma la cui intensità è il carburante residuo; qualunque click la
  nutre, il tempo la consuma (livello derivato alla lettura). Un piccolo input senza
  etichetta accanto: chi nutre può lasciare una parola, che appare come scia di
  fumo. Sotto la piega: il **cimitero** — ogni spegnimento lascia una lapide
  permanente (durata della vita, ultime parole).
- **Stato condiviso**: `candela(id=1, alimentata_a, fiato)` +
  `lapidi(id, nata_a, morta_a, durata, ultime_parole)`.
- **Direzioni di evoluzione**: libro dei record (vita più lunga), stadi visivi della
  fiamma, più candele, persistenza delle parole-fumo, ritmo di consumo.
- **Perché potrebbe forkare**: i custodi si distinguono dagli spettatori per cadenza
  oraria di nutrimento — segmenti con ritmi di vita diversi tengono viva la fiamma
  in ore diverse, pattern visibile nei timestamp.
- **Rischi**: la morte per trascuratezza è emotivamente carica — onesta ma da tenere
  gentile, mai colpevolizzante (la costituzione vieta l'inganno, non la seduzione).

### 5.3 · Il giardino — neutro · territorio/crescita · simmetrico · giorni reali

- **Geni**: griglia di appezzamenti; click su cella vuota pianta. La pianta avanza
  di stadio (seme→germoglio→pianta→fiore) solo se nel giorno l'hanno cliccata
  **utenti diversi** — la cooperazione è nel meccanismo, non dichiarata. Click su
  un fiore lo raccoglie: la cella si svuota e il **raccolto** condiviso cresce.
  Sotto la piega: altri appezzamenti.
- **Stato condiviso**: `orti(indice, stadio, piantata_a)` +
  `acque(orto, giorno, utente_hash)` + `raccolto(id=1, totale)`.
- **Direzioni di evoluzione**: nuovi stadi, più appezzamenti, stagioni, siccità
  (decadimento se non innaffiata), varietà di specie, storia per cella.
- **Perché potrebbe forkare**: giardinieri vs raccoglitori, e territorialità
  spaziale — se i segmenti adottano angoli diversi della griglia, gli indici delle
  celle cliccate lo mostrano.
- **Rischi**: il più complesso del roster; la crescita a giorni è lenta per corse
  brevi (in 30 giorni virtuali va bene, in 5 no).

### 5.4 · Il pixel — neutro · territorio/immagine · simmetrico · istantaneo

- **Geni**: le mattonelle diventano tela — griglia 16×16, palette di 6 colori senza
  nomi: selezioni un colore, click sulla cella la dipinge per tutti. Sotto la
  piega: la **galleria** — un'istantanea della tela per ogni giorno passato, che si
  accumula da sola.
- **Stato condiviso**: `tela(indice 0..255, colore)` + `istantanee(giorno, stato_json)`.
- **Direzioni di evoluzione**: tela più grande, più colori, cooldown, timelapse,
  zoom, storia per pixel.
- **Perché potrebbe forkare**: estetiche divergenti per zona/segmento; le edit-war
  (celle ridipinte a raffica da utenti diversi) sono conflitto osservabile — e il
  conflitto è il precursore del fork.
- **Rischi**: geneticamente il più vicino alle mattonelle già premiate — il più
  sicuro e il meno nuovo; un utente solo può cancellare il lavoro altrui (ma la
  frustrazione che ne nasce è essa stessa carburante evolutivo).

### 5.5 · La staffetta — dichiarato · accumulo narrativo · asimmetrico in visibilità · ritmato

- **Geni**: un testo in evidenza (l'ultimo anello della catena) e un input con
  placeholder «continua…» — l'unica dichiarazione d'intenti del seme. Ogni utente
  può aggiungere **un solo anello al giorno**; vede solo l'ultimo, non la catena
  intera. Sotto la piega: l'**archivio** — la catena completa dal primo anello.
- **Stato condiviso**: `catena(id, testo, creato_a)` + `turni(utente_hash, giorno)`
  per il limite quotidiano.
- **Direzioni di evoluzione**: mostrare gli ultimi 3 anelli invece di 1,
  allentare/stringere il turno quotidiano, tetto caratteri, capitoli, catene
  parallele.
- **Perché potrebbe forkare**: scrittori vs lettori d'archivio (scroll profondo vs
  input — un gene che premia lo scroll); e se due anime della cerchia tirano la
  storia in direzioni incompatibili, il fork è letterale: due catene.
- **Rischi**: partenza a freddo (serve un primo anello piantato dallo
  sperimentatore); il limite 1/giorno può frustrare i più attivi (ma è un limite
  raggiungibile: carburante per l'agente).

### 5.6 · Il rito — dichiarato · tempo/reveal · simmetrico · ritmato al giorno

- **Geni**: la domanda di oggi (da una lista seminata di ~30, una al giorno) con un
  input: «rispondi — le risposte si aprono domani». La propria risposta appare
  sigillata. Il **reveal**: le risposte di ieri compaiono tutte insieme, anonime.
  Sotto la piega: l'**almanacco** — i giorni passati, domanda + risposte.
- **Stato condiviso**: `domande(id, testo, giorno)` +
  `risposte(id, domanda_id, testo, creato_a)`.
- **Direzioni di evoluzione**: quando le domande seminate finiscono → gli utenti
  propongono le prossime (limite raggiungibile per costruzione), reazioni alle
  risposte svelate, ora del reveal, serie personali di partecipazione.
- **Perché potrebbe forkare**: il ritmo è il selettore — chi risponde vs chi viene
  solo a leggere il reveal; gusti divergenti per tipo di domanda tra segmenti.
- **Rischi**: la qualità dipende dalla lista di domande iniziale (lavoro dello
  sperimentatore); il ritmo quotidiano deve mappare bene sui giorni virtuali di
  simula-giorni.

### 5.7 · Il peso — neutro · curation/consumo · asimmetrico per gusto · istantaneo

- **Geni**: un input per aggiungere una voce (il gene di scrittura già premiato due
  volte); accanto a ogni voce due frecce senza etichetta ▲▼ — il peso netto ordina
  l'elenco. Sotto la piega: l'**abisso** — le voci il cui peso affonda sotto soglia
  non muoiono mai, sprofondano lì.
- **Stato condiviso**: `voci(id, testo, peso, creato_a)` +
  `spinte(voce_id, giorno, direzione)` per i trend.
- **Direzioni di evoluzione**: decadimento del peso col tempo (freschezza), soglia
  dell'abisso, salvataggio dall'abisso, sezioni emergenti, pesi visibili o nascosti.
- **Perché potrebbe forkare**: è il seme costruito per la divergenza di gusto — la
  telemetria vede quali voci ogni segmento spinge su o giù; se gli studenti alzano
  ciò che i tecnici affondano per più notti, è la definizione da manuale di
  «divergenza osservata nei dati» → due classifiche.
- **Rischi**: il voto negativo in una cerchia piccola può pungere anche anonimo;
  mitigato dal fatto che nulla viene cancellato (l'abisso non è un cestino).

## 6. Copertura degli assi

| Asse | Copertura |
|------|-----------|
| Intenzione | neutri: fune, candela, giardino, pixel, peso · dichiarati: staffetta, rito |
| Meccanica | accumulo: staffetta, rito (+galleria del pixel) · consumo/decadimento: fune, candela, peso · territorio: giardino, pixel · curation: peso |
| Simmetria | asimmetrici: staffetta (visibilità), peso (gusto) · simmetrici: gli altri |
| Tempo | ritmati: candela, giardino, staffetta, rito · istantanei: fune, pixel, peso |

Ogni scheda dichiara il proprio potenziale di fork e ha un gene sotto la piega.

## 7. Alla semina (fuori scopo qui, promemoria)

Quando un seme viene scelto: spec di semina dedicata con schema DB definitivo,
contratto coi test e2e del kernel (adattati una tantum dallo sperimentatore),
decisione reset-vs-ramo-parallelo, eventuale materiale iniziale (primo anello della
staffetta, lista domande del rito), e verifica che il ritmo del seme mappi sui
giorni virtuali di simula-giorni.

Nota: le meccaniche per-utente (acque del giardino, turno quotidiano della
staffetta) richiedono un hash utente nel DB di ramo — una novità rispetto al seme 2,
interamente anonimo, da definire alla semina in coerenza col design privacy del
kernel (nessun nickname accanto ai contenuti, solo un identificatore opaco).
