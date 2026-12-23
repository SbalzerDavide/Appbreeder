# Più informazioni sull'uso, per l'agente notturno

Data: 2026-12-22. Stato: da approvare. Rivisto da un revisore (domande risolte come scelte segnate nel testo).

## Perché

L'agente notturno decide le mutazioni da un riassunto della telemetria (`estratto-<id>.json`):
click per elemento, ultima bozza di ogni campo, durata e scroll per sessione, errori, rage click,
documenti. Nel mese del seme «tavolo» ha dovuto indovinare cose che una persona che osserva
vedrebbe subito: se una bozza è stata inviata («non so se inviata o abbandonata»), in che ordine
le persone fanno le cose («non so dire se abbiano trovato da sole il gettone»), i trascinamenti
(dedotti dai documenti modificati), le visite (dedotte dai salti nel tempo: una «sessione» è il
cookie d'accesso e dura giorni). E ora che guarda lo schermo anche sul telefono, non sa chi usa
davvero il telefono.

Le informazioni servono **solo all'agente che propone le modifiche**: non sono un'analisi per
l'utente, né un cruscotto.

## Obiettivi

Sei informazioni nuove nell'estratto, per ogni ramo, per persona dove serve a segmentare:

1. **Visite**: ogni apertura della pagina è una visita, con durata, numero di azioni, dispositivo,
   prime azioni e ultima azione prima di andarsene.
2. **Dispositivo**: telefono o desktop, larghezza e altezza dello schermo, touch.
3. **Percorsi**: le sequenze di azioni più frequenti dentro le visite.
4. **Esito dei campi**: per campo, bozze inviate e abbandonate.
5. **Trascinamenti**: cosa viene trascinato, da chi, quanto lontano.
6. **Esitazioni**: pause lunghe senza azioni, e dove avvengono.

Più: le personas della simulazione si dividono tra telefono (4) e desktop (6), così il dispositivo
è un dato vero anche in simulazione.

## Non obiettivi

- Nessun cruscotto o analisi per l'utente; lo storico (`ciclo:storico`) non cambia.
- Il dispositivo **non** diventa una caratteristica del fork (`segmentiFork` resta demografico):
  l'agente lo usa per le proposte (per esempio il layout sul telefono), non per staccare rami.
- Nessuna ricostruzione per le notti passate: i dati nuovi esistono da quando lo script cambia.
- Nessun evento dichiarato dal seme (`ramo.segna` o simili): il contratto vieta ai semi un
  tracciamento proprio, e l'engine resta indipendente dal seme.

## Anti-obiettivi

- Un estratto così lungo che l'agente non lo legge tutto: ogni sezione nuova ha un tetto.
- Raccogliere dati personali nuovi: niente user agent, niente posizione del mouse continua, nessun
  testo oltre a quelli già raccolti (bozze e testo degli elementi cliccati).
- Cambiare il significato dei campi che esistono: `click`, `bozze`, `durate`, `scroll`,
  `frustrazione` restano come sono (unica eccezione: un trascinamento non conta più anche come
  click, vedi sotto).

## Approcci

- **A. Raccolta nel kernel, riassunto in `ciclo:estrai`** (scelto). Lo script del kernel
  (`public/kernel/cliente.js`) registra campi ed eventi nuovi; il server li valida; l'estrazione
  li riassume in sezioni nuove. Vale per ogni seme senza toccarli.
- B. Solo dai dati esistenti: visite e percorsi sì, ma dispositivo, trascinamenti ed esito dei
  campi no, e le esitazioni solo come buchi tra battiti da 15 s. Scartato: copre metà
  dell'obiettivo.
- C. Eventi dichiarati dal seme. Scartato: vietato dal contratto, e ogni seme dovrebbe farlo.

## Design

### 1. Raccolta (`public/kernel/cliente.js`)

Tutto in `meta` (colonna esistente) o in tipi di evento nuovi: **nessuna modifica allo schema del
DB**.

- **Visita**: a ogni caricamento lo script genera un id casuale corto (12 caratteri esadecimali,
  `crypto.getRandomValues`) e lo mette in `meta.v` di ogni evento della pagina.
- **Dispositivo**: il `pageview` porta `meta.w` e `meta.h` (`innerWidth`, `innerHeight`, la
  finestra in cui la pagina è disegnata), `meta.sw` (`screen.width`) e `meta.touch`
  (`matchMedia('(pointer: coarse)').matches`). *Scelta di chi ha scritto il design:* il
  dispositivo si decide da `screen.width`, non da `innerWidth`, perché un seme senza
  `<meta name="viewport">` sul telefono viene disegnato largo 980 px e sembrerebbe un desktop.
- **Trascinamento**, tipo nuovo `drag`: da `pointerdown` alla fine dello stesso puntatore
  (`pointerup` o `pointercancel`), se il puntatore si è spostato di almeno 10 px; oppure un
  trascinamento HTML nativo (`dragstart` … `dragend`, che in Chromium chiude il puntatore con
  `pointercancel`). Selettore dell'elemento su cui è iniziato, `x`/`y` di partenza,
  `meta.x2`/`meta.y2` di arrivo (ultima posizione vista), `meta.ms` durata. Un gesto durante il
  quale la pagina ha scorso è uno scroll, non un trascinamento, e non si registra come `drag`. Il
  `click` che il browser genera alla fine dello stesso gesto **non** viene registrato: un
  trascinamento non è un click. *Scelte di chi ha scritto il design:* `pointercancel`, il
  trascinamento nativo e la regola dello scroll, perché i semi implementano il trascinamento in
  modi diversi e sul telefono un trascinamento senza `touch-action: none` finisce in
  `pointercancel`.
- **Invio di un campo**, tipo nuovo `invio`, con il selettore del campo e `meta.len` (lunghezza
  del testo inviato), `meta.come` = `svuotato` o `salvato`. Nessun testo: il testo è già
  nell'ultima bozza. Due modi di riconoscerlo, il primo che arriva:
  - `svuotato`: dopo ogni `click` e ogni `keydown` Invio, dopo 300 ms, un campo in cui la persona
    ha scritto in questa visita e che aveva un valore ora è vuoto;
  - `salvato`: la pagina chiama `ramo.crea`, `ramo.aggiorna` o `ramo.incrementa` (l'oggetto
    `ramo` è del kernel, non del seme) entro 3 s dall'ultima digitazione in un campo: quel campo
    è inviato, anche se non si svuota (salvataggio automatico, modifica sul posto, impostazioni).
  Dopo un invio la digitazione apre una bozza nuova se dall'ultima digitazione c'è stato un click
  o Invio, o sono passati 3 s; altrimenti continua la bozza già inviata (un seme che salva a ogni
  tasto conta un invio per digitazione continua, non uno per tasto). `ciclo:estrai` applica la
  stessa regola per decidere le bozze abbandonate. *Aggiunto dopo la revisione finale.* I campi si seguono per
  selettore, non per elemento: un seme che ridisegna il campo ne crea uno nuovo con lo stesso
  selettore. *Scelte di chi ha scritto il design*, per non contare come abbandonate le bozze dei
  campi che non si svuotano mai.
- **Esitazione**, tipo nuovo `pausa`: se per almeno 8 s non arriva nessuna azione della persona
  con la pagina visibile, alla prima azione successiva lo script registra
  `pausa` con `meta.ms` (durata) e il selettore dell'elemento dell'azione che la interrompe. Una
  pausa che finisce con l'uscita non si registra: la vede la visita (ultima azione). Contano come
  azioni `pointerdown`, `keydown`, `scroll`, `wheel` e `dragstart`; **non** il movimento del mouse
  (`pointermove`), che sul telefono non esiste: così una pausa significa la stessa cosa su
  telefono e desktop. Il tempo con la pagina nascosta (altra scheda) non conta. *Scelta di chi ha
  scritto il design.*

### 2. Validazione (`lib/kernel/telemetry.ts`)

`EVENT_TYPES` aggiunge `drag`, `invio`, `pausa`. Per i tipi nuovi `text` è sempre scartato (nessun
testo nuovo). `meta` resta sotto il tetto di 1 KB; le chiavi numeriche (`w`, `h`, `x2`, `y2`, `ms`,
`len`) devono essere interi in un intervallo plausibile, `v` una stringa di 1–16 caratteri
`[0-9a-f]`, `touch` un booleano: il resto di `meta` per questi campi viene scartato.

### 3. Estrazione (`lib/ciclo/estrai.ts`)

Sezioni nuove in `EstrattoRamo`, ognuna con un tetto. Le azioni di una visita sono `click`,
`input` (uno per campo, il primo), `drag`, `invio`, `scroll` (uno per visita): un'etichetta
`<tipo> <selettore>` (per esempio `click #aggiungi`, `drag .gettone`).

- `visite`: `[{ visita, sessione, utente, inizio, ms, azioni, dispositivo, prime, ultima }]`.
  `dispositivo`: `telefono` se `screen.width` (`meta.sw`) è al massimo 600 px, altrimenti
  `desktop`, oppure `null` senza `pageview` con `meta.sw` (eventi vecchi). `prime`: le prime 5 azioni; `ultima`:
  l'ultima. Al massimo 60 visite, le più recenti; `visiteTotali` dice quante erano.
- `dispositivi`: `{ <utente>: { telefono, desktop, schermi: ["390x844", ...] } }`, visite per
  dispositivo e schermi distinti (al massimo 3 per persona).
- `percorsi`: le sequenze di 3 azioni consecutive dentro una visita, contate:
  `[{ sequenza: [a, b, c], n, utenti }]`, le 15 più frequenti viste da almeno 2 visite.
- `campi`: `[{ selettore, scritte, inviate, abbandonate, perUtente: { <utente>: { inviate, abbandonate } } }]`.
  Per visita e campo: ogni `invio` conta una bozza inviata; «abbandonata» se la visita finisce con
  testo nel campo digitato dopo l'ultimo `invio` (ultimo `input` con `len` > 0). `scritte` sono
  le visite in cui la persona ha digitato nel campo.
- `trascinamenti`: `{ totale, utenti, perSelettore: [{ selettore, n, utenti, distanzaMedia }] }`,
  i 20 selettori più trascinati; distanza in px arrotondata.
- `esitazioni`: `[{ selettore, n, utenti, msMedi }]` dove si interrompono le pause, le 10 più
  frequenti, più `esitazioniTotali`.

Gli id di persona sono quelli interni già usati (`utenteSessione`, `perUtente`), così tutto si
segmenta con `demografia`.

Il filtro «un trascinamento non è un click» sta nel cliente: `click` non cambia calcolo, e i dati
registrati prima del cambio restano come sono.

### 4. Prompt e costituzione

- `engine/prompt/digest.md`, «Cosa c'è in `estratto-<id>.json`»: le sei sezioni, con la nota che
  per le notti prima del cambio sono vuote. Nel digest, alla voce **uso**, visite, dispositivi,
  percorsi e trascinamenti; alla voce **errori e frustrazione**, abbandoni dei campi ed esitazioni.
- `engine/COSTITUZIONE.md`, «Cosa conta come segnale»: visite, dispositivi, percorsi, esito dei
  campi, trascinamenti, esitazioni nel paragrafo del comportamento; un campo abbandonato spesso e
  le esitazioni ripetute sullo stesso elemento tra i segnali di frustrazione.

### 5. Personas (`.claude/skills/simula-giorni/workflow.js` e `SKILL.md`)

Ogni persona ha un campo `dispositivo`. Telefono: giada_z (18-24, studentessa), fede_nc (18-24,
artista), piero_k (manager frettoloso), chiara_p (25-34, impiegata). Desktop gli altri sei
(roberto_v, «desktop-first», resta tale). La ricetta dice che una persona sul telefono apre il
context con `viewport { width: 390, height: 844 }`, `isMobile: true`, `hasTouch: true` (anche per
lo screenshot di osservazione), e che per lei i bersagli piccoli sono difficili da toccare.
Tabella delle personas in `SKILL.md` con la colonna dispositivo.

### 6. Compatibilità e messa in opera

- Eventi vecchi senza `meta.v`: la visita si ricostruisce come (sessione, catena di `seq`
  crescenti); `dispositivo` è `null`.
- Il server va ricostruito (`npm run build`) perché cambia la validazione della telemetria; lo
  script del kernel è un file statico, ma un ramo già aperto lo ricarica solo alla visita dopo.
- Il cloud usa la stessa estrazione: nessuna modifica all'esecutore.

## Test

- `tests/kernel/cliente.test.ts`: id di visita su ogni evento; `pageview` con `w`/`h`/`touch`;
  `drag` sopra i 10 px (anche con `pointercancel` e con il trascinamento nativo) e nessun `click`
  dello stesso gesto; sotto i 10 px solo `click`; nessun `drag` se la pagina ha scorso; `invio`
  quando un campo scritto si svuota dopo un click o Invio (non quando lo svuota la persona
  cancellando) e quando la pagina salva con `ramo.*` entro 3 s dalla digitazione; il movimento del
  mouse non interrompe una pausa; `pausa` dopo 8 s di inattività, con la durata e il selettore dell'azione dopo.
- `tests/kernel/telemetry.test.ts`: tipi nuovi accettati, testo scartato, `meta` ripulito.
- `tests/ciclo/estrai.test.ts`: ogni sezione nuova, i tetti, gli eventi vecchi senza `meta.v`.
- `tests/engine/prompt.test.ts`: il prompt nomina le sezioni nuove.

## Lasciato a chi costruisce

- I nomi interni delle funzioni e l'ordine delle chiavi nelle sezioni.
- Come si interrompe l'ascolto quando la pagina si nasconde (`visibilitychange`) per non contare
  come esitazione il tempo in un'altra scheda.
