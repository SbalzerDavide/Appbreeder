# Quali semi ottengono di più dall'engine — analisi

**Data:** 2026-12-21
**Stato:** analisi, nessuna decisione presa
**Autore:** Davide Sbalzer + Claude
**Domanda:** quali semi, scritti secondo `engine/CONTRATTO-SEME.md`, ricevono più **modifiche** notturne
e più **fork** dall'engine di `engine-semi-html`? Serve a scegliere il seme per una simulazione di un
mese con gli utenti finti di `simula-giorni`.

**Fonti lette:** `engine/COSTITUZIONE.md`, `engine/prompt/digest.md`, `lib/ciclo/estrai.ts`, le
personas e il calendario di `.claude/skills/simula-giorni/` (`workflow.js`, `registra-utenti.mjs`),
il vivaio del 2026-07-22, e il recap della corsa 3 con il confronto dei quattro semi già provati
(`docs/recap/2026-09-06-recap-corsa-3-e-confronto-semi.md`, nel checkout di `semina-fune-viola`).

## 1. In breve

- **Le modifiche si ottengono progettando il seme.** Il meccanismo che ha funzionato (tela, gen 5)
  è sempre lo stesso: una costante dichiarata come leva, un limite che gli utenti raggiungono in
  pochi giorni, contenuto condiviso che cresce a ogni azione. Con un solo ramo vivo la cerchia
  simulata supera la soglia **24 notti su 30**: c'è spazio per 20+ generazioni in un mese.
- **I fork oggi dipendono più dall'engine che dal seme.** L'agente può collegare un segnale a un
  segmento demografico **solo attraverso il testo digitato**: i click arrivano senza dire chi li ha
  fatti, i documenti senza autore. Un seme senza un canale di scrittura **non può forkare**, per
  quanto i gruppi lo usino in modo diverso. È la spiegazione più probabile dei zero fork in quattro
  semi e 61 notti evolute.
- **Il testo da solo non basta**: il muro aveva testo e non ha mai forkato. Serve anche una
  **risorsa unica e conflittuale**: qualcosa che la pagina può fare in un solo modo, che un gruppo
  vuole in un verso e un altro nel verso opposto. Su un muro, testi lunghi e corti convivono; in una
  storia sola, due registri incompatibili no.
- **Il seme più forte per il test** è uno che faccia parlare le persone della pagina stessa (§5,
  «Il cartello»); il più forte come app vera è «La storia che si biforca». Con l'engine così
  com'è, anche il seme migliore ha probabilità di fork modeste; una piccola modifica
  all'estrattore (§7) le cambierebbe molto.

## 2. Cosa fa scattare una modifica

L'agente, per ogni ramo sopra soglia (≥ 3 sessioni da ≥ 2 utenti nella finestra), sceglie in
quest'ordine: (a) correggere frustrazione ed errori, (b) amplificare un «gene premiato» da almeno 2
notti, (c) non cambiare nulla, giustificandolo. Dai quattro semi provati:

| Criterio | Perché conta | Prova |
|---|---|---|
| **M1. Leve con limiti raggiungibili in giorni** | l'amplificazione nasce quasi sempre da una costante toccata dagli utenti | tela: `LATO` 12→14 a 141/144 celle; muro: tetto 280→560 |
| **M2. Contenuto condiviso che cresce a ogni azione** | i loop che si chiudono convergono su «nessuna modifica» | seme 1 (localStorage): nessuna modifica dalla gen 15 alla 26 |
| **M3. Tempo a evento, non a orologio** | la simulazione comprime un giorno in pochi minuti reali | galleria della tela: 14 istantanee; striscia della fune: 1 riga in 6 giorni |
| **M4. Un «sommerso» pronto** (dati registrati ma non mostrati) | dà all'agente amplificazioni già pronte da far riaffiorare | finora mai riaffiorato; il nuovo prompt lo chiede esplicitamente |
| **M5. Un canale di testo** | i testi sono segnale di prima classe e trattengono gli utenti | semi con testo: migliaia di input e scroll più alti |
| **M6. Bersagli ampi e robusti** | gli utenti simulati cliccano i contenitori: 3–4 notti si perdono in correzioni | fune 4/4, tela 3/4 mutazioni spese su click a vuoto |

M6 va letto al contrario: un seme fragile ottiene molte «modifiche», ma sono correzioni dello
stesso difetto. L'obiettivo sono le amplificazioni.

## 3. Cosa fa scattare un fork

La costituzione (§4) concede il fork solo per una **divergenza reale e osservata tra segmenti
demografici** (età, sesso, istruzione, professione): comportamenti incompatibili oppure testi con
temi o richieste incompatibili. Il fork crea un figlio con una mutazione rivolta al segmento; tetto
4 rami vivi.

### 3.1 I quattro colli di bottiglia attuali

1. **Solo il testo porta il nome di chi l'ha scritto.** In `estratto-<id>.json` i `click` sono
   `{ selettore, testo, n, utenti }`: quanti utenti, non quali. `durate` e `scroll` sono per
   sessione, e una sessione si collega a una persona solo se in quella sessione ha scritto
   qualcosa (`bozze` ha `utente`). I `documenti.ultimi` hanno `id`, `creato_a` e `dati`, senza
   autore. Quindi l'agente può dire «le persone 55+ hanno scritto X» ma non «le persone 55+ hanno
   cliccato Y».
2. **Pochi utenti per notte.** Il calendario dà in media 3,4 utenti e 3,9 sessioni al giorno: ogni
   segmento, in una notte, è quasi sempre una persona sola. La divergenza va accumulata su più
   notti nei digest (l'agente rilegge gli ultimi 3).
3. **Dopo un fork la soglia si spezza.** Con due rami vivi la corsa 3 ha avuto una notte sopra
   soglia su quattro per ramo. Un primo fork rallenta l'evoluzione di entrambi i rami.
4. **Il segmento deve essere demografico.** Due gruppi di comportamento («chi scrive» e «chi
   disegna») contano solo se coincidono con un gruppo per età, sesso, istruzione o professione.

### 3.2 I segmenti che la simulazione può davvero mostrare

Le personas sono costruite in modo che i tratti seguano in parte la demografia. Contando solo chi
**scrive** (l'unico canale segmentabile) e i giorni di presenza in 30 giorni:

| Segmento | Chi scrive | Come scrive | Giorni/mese |
|---|---|---|---|
| istruzione: laurea magistrale o più | marta_b, tom_tom, silvia_m | lungo e personale; lungo e analitico; una parola | 16, 8, 9 |
| istruzione: diploma o meno | giada_z, luca_g, anna55, roberto_v | breve e informale; comandi di prova; due righe semplici; poche parole | 22, 13, 5, 6 |
| età 25–34 | marta_b, tom_tom (chiara_p quasi passiva) | lungo | 16, 8 |
| età 55+ | anna55, roberto_v | breve, lento, si perde se la pagina si complica | 5, 6 (mai nello stesso giorno) |
| età 18–24 | giada_z (fede_nc non scrive: cerca solo il visivo) | breve, giocoso, commenta cosa le piace | 22 |
| sesso F / M | 4 e 4 personas | misto | — |

Il segmento più promettente è **l'istruzione**: due gruppi con almeno due persone che scrivono,
presenti quasi ogni settimana, con registri opposti (lungo e riflessivo contro breve e immediato).
Il secondo è **55+ contro tutti**: due persone, poco presenti, ma con un bisogno netto (semplicità,
bersagli grandi) che si scontra con ciò che premiano giada e fede.

### 3.3 Quindi, per un seme che forka

- **F1. Un canale di testo usato da quasi tutti**, possibilmente sulla pagina stessa (cosa piace,
  cosa manca): è l'unico modo in cui una divergenza diventa visibile all'agente con il nome del
  segmento.
- **F2. Una risorsa unica e conflittuale**: una cosa sola, condivisa da tutti, che non può
  soddisfare due gruppi insieme (un registro, un ritmo, una densità, una lunghezza). Se la pagina
  può accontentare tutti aggiungendo un'opzione, l'agente amplificherà invece di forkare.
- **F3. Il conflitto si vede nella lunghezza e nei temi dei testi**: `bozze.len` per persona è
  un numero che l'agente può confrontare tra segmenti notte dopo notte.
- **F4. Un figlio con un'identità chiara**: il fork deve poter produrre «la stessa cosa per
  l'altro gruppo» con una mutazione sola.

## 4. Come ho valutato i semi

Ogni seme ha un voto **M** (modifiche) e **F** (fork) da basso a alto, motivato con i criteri M1–M6
e F1–F4. «Alto» su F significa: con l'engine di oggi un fork è plausibile in un mese; non che sia
probabile.

## 5. I semi ipotetici

### 5.1 Il cartello — una pagina che chiede di essere cambiata

**Cosa è.** Una bacheca di desideri sulla pagina stessa: «Cosa dovrebbe fare questa pagina?».
Ognuno scrive un desiderio (max 120 caratteri, leva) o dà un «+1» a quello di un altro. I desideri
più votati salgono; quelli realizzati dall'agente passano in una colonna «fatto» sotto la piega.

- **Leve:** lunghezza massima, desideri mostrati (10), +1 per persona al giorno (3), soglia per
  «in cima».
- **Stato:** `desideri { testo, voti }`, `fatti { desiderio, generazione }`.
- **Perché modifiche (alto):** ogni notte arrivano richieste esplicite: è il carburante della
  priorità (a). I limiti (lunghezza, lista) si raggiungono in pochi giorni. Il sommerso è pronto:
  desideri non mostrati, storico dei voti.
- **Perché fork (alto):** le personas chiedono cose opposte per costruzione: giada e fede più gioco
  e colore, anna e roberto più semplicità e caratteri grandi, marta e tom più spazio per scrivere.
  Sono testi, con il nome del segmento. La risorsa conflittuale è la pagina stessa.
- **Rischi:** l'agente diventa un esecutore di richieste, e l'app non ha un contenuto proprio;
  ottimo per collaudare l'engine, debole come esempio per chi forka. Va tenuto d'occhio che i
  desideri restino entro la costituzione (niente dark pattern su richiesta).

### 5.2 La storia che si biforca

**Cosa è.** Un racconto scritto a più mani, un paragrafo alla volta. Si legge la storia, si scrive
il seguito (max 400 caratteri, leva). Una regola sola: non si scrivono due paragrafi di fila.
Sotto la piega, i seguiti proposti e non scelti.

- **Leve:** lunghezza del paragrafo, paragrafi visibili prima del «leggi tutto», attesa tra due
  paragrafi della stessa persona, numero di seguiti proposti tra cui si vota.
- **Stato:** `paragrafi { testo, dopo }`, `proposte { testo, voti }`.
- **Perché modifiche (alto):** il contenuto cresce a ogni sessione di scrittura; i limiti di
  lunghezza e di paragrafi visibili si toccano presto; il sommerso (proposte non scelte) è pronto.
- **Perché fork (alto):** **una storia sola non regge due registri**. I paragrafi lunghi e
  riflessivi di marta e tom e quelli brevi e giocosi di giada (con anna e roberto che si perdono
  nei testi lunghi) sono incompatibili nello stesso racconto, e la divergenza si misura in
  `bozze.len` per segmento di istruzione. Il fork ha un significato naturale: la trama si divide.
- **Rischi:** fede e piero non hanno nulla da fare; la regola dei turni può frustrare se la
  cerchia è piccola (con 3–4 persone al giorno va tenuta morbida).

### 5.3 Questo o quello

**Cosa è.** Un dilemma alla volta, due scelte grandi («mare o montagna»), il risultato appare dopo
aver scelto. Un campo facoltativo «perché?». Il dilemma successivo arriva dopo N risposte (a
evento); i dilemmi passati con i risultati stanno sotto la piega.

- **Leve:** risposte per cambiare dilemma, lunghezza del perché, dilemmi in archivio visibili.
- **Stato:** `dilemmi { a, b }`, `scelte { dilemma, lato, perche }`.
- **Perché modifiche (medio-alto):** ritmo a evento, archivio che cresce, leve semplici. Rischio di
  convergenza se i dilemmi finiscono: serve una coda lunga, o una leva «proponi un dilemma».
- **Perché fork (medio):** le scelte sono click (non segmentabili), solo i «perché» lo sono. Le
  opinioni divergenti tra gruppi **non sono un bisogno incompatibile**: la pagina le serve
  entrambe. Forka solo se il conflitto riguarda la forma (dilemmi frivoli contro dilemmi seri).
- **Rischi:** è quello che più rischia di produrre sondaggi carini senza evoluzione.

### 5.4 Il dizionario inventato

**Cosa è.** Si inventano parole con una definizione; gli altri le votano o propongono
un'altra definizione. Una «parola del giorno» in alto (la più votata delle ultime 24 ore,
a evento).

- **Leve:** lunghezza della definizione, parole per pagina, definizioni alternative per parola.
- **Stato:** `parole { parola, definizione, voti }`, `alternative { parola, definizione }`.
- **Perché modifiche (alto):** contenuto testuale che cresce, più limiti (lunghezza, paginazione,
  alternative), un sommerso naturale (alternative mai mostrate).
- **Perché fork (medio):** registri diversi (gergo giovane, definizioni elaborate), ma un
  dizionario li ospita tutti senza conflitto. La risorsa conflittuale c'è solo nella «parola del
  giorno», che è una sola.
- **Rischi:** fede non partecipa; testi brevi possono rendere poco leggibili i segmenti.

### 5.5 Il giardino a parole

**Cosa è.** Si pianta una pianta scrivendo una parola; la pianta cresce quando altri la
«annaffiano» (un click, uno a testa al giorno). Visivo e testuale insieme.

- **Leve:** acqua per crescere, piante per riga, stadi di crescita, annaffiature per persona.
- **Stato:** `piante { parola, acqua }`, `annaffiature { pianta }`.
- **Perché modifiche (alto):** attira sia chi scrive sia chi cerca il visivo (fede, giada); molte
  leve con limiti raggiungibili; la crescita è a evento.
- **Perché fork (medio-basso):** la divergenza più naturale (visivo contro testo) passa dai click,
  che non hanno segmento; i testi sono una parola sola.
- **Rischi:** bersagli piccoli (le piante) → il costo fisso delle correzioni di click (M6).

### 5.6 La stanza — un'atmosfera condivisa

**Cosa è.** Una stanza con un'atmosfera unica per tutti (colore, ritmo di un suono con Tone.js,
densità di forme) che ognuno sposta di un passo; una riga «com'è la stanza oggi?».

- **Leve:** passo di ogni spinta, velocità del ritorno all'equilibrio, campi della riga.
- **Stato:** `stato { colore, ritmo, densita }` (un documento con `incrementa`), `righe { testo }`.
- **Perché modifiche (alto):** risorsa unica che si muove a ogni azione, leve molto chiare.
- **Perché fork (medio):** è la risorsa conflittuale perfetta (F2: giovani verso ritmo e colore,
  55+ verso calma), ma le spinte sono click e quindi non segmentabili; tutto pesa sulla riga di
  testo, che le personas meno verbali usano poco.
- **Rischi:** suono e animazioni possono rallentare il primo contatto (< 3 s).

### 5.7 Controesempio: la tela o qualunque seme solo visivo

Ottiene modifiche (la tela: 4 in 30 giorni, 1 amplificazione) ma **non può forkare** con l'engine
attuale: nessun testo, quindi nessun segmento. Va scelto solo se l'estrattore cambia (§7).

## 6. Classifica

| Seme | M | F | Note |
|---|---|---|---|
| 5.1 Il cartello | alto | alto | il migliore per collaudare l'engine; povero come app |
| 5.2 La storia che si biforca | alto | alto | il migliore come app; fork con un significato |
| 5.4 Il dizionario inventato | alto | medio | molte modifiche, conflitto debole |
| 5.6 La stanza | alto | medio | conflitto forte, ma passa dai click |
| 5.3 Questo o quello | medio-alto | medio | divergenze di opinione, non di bisogno |
| 5.5 Il giardino a parole | alto | medio-basso | piace a tutti, segmenta poco |
| 5.7 Seme solo visivo | medio | nullo | finché l'estrattore non cambia |

**Raccomandazione.** Per la simulazione di un mese: **La storia che si biforca, con il canale del
cartello dentro** (una riga «cosa cambieresti?» in fondo alla pagina). Prende l'alta probabilità di
modifiche e di richieste esplicite del cartello, e dà all'app un contenuto vero e un fork con un
senso. Se l'obiettivo è solo collaudare l'engine, il cartello puro.

## 7. Prima della simulazione: decisioni aperte

1. **L'estrattore senza segmenti sui click e sui documenti** (§3.1). *Deciso il 2026-12-21:
   realizzato, con in più le caratteristiche attivabili una per una
   (`2026-12-21-segmenti-del-fork-design.md`).* Aggiungere ai click la
   ripartizione per utente (o per segmento), e l'autore interno ai `documenti.ultimi`, renderebbe
   segmentabili anche i semi visivi e le scelte. È un cambio dell'engine, non del seme: va deciso
   prima, perché cambia quali semi conviene provare. Va rispettata la privacy già decisa
   (identificativi opachi verso i semi; l'agente vede già gli id degli utenti nelle `bozze`).
2. **Un solo seme per corsa.** Due rami piantati insieme dimezzano le notti sopra soglia (24/30 con
   un ramo, circa 1 su 4 con due).
3. **La cerchia simulata.** Con 3,4 utenti al giorno ogni segmento è quasi sempre una persona;
   anna e roberto non sono mai presenti lo stesso giorno. Si può aumentare la frequenza dei
   segmenti che interessano senza toccare le personas, cambiando solo il calendario.
4. **Che cosa conta come successo.** Proposta: almeno 8 amplificazioni (non correzioni) e almeno un
   fork chiesto in 30 giorni, con il figlio sopravvissuto ai controlli.
