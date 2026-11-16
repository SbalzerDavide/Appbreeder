# Contratto del seme

Questo documento è tutto ciò che serve per costruire un **seme**: una pagina HTML che l'engine di
Experiment Loop serve a un gruppo di persone, misura e fa evolvere ogni notte. È scritto per
essere consegnato a un'AI che costruisce il seme e, identico, all'agente notturno che lo modifica.
È autosufficiente: non serve leggere il codice dell'engine.

## Cosa succede al seme

- Il seme è un solo file, `semi/<nome>/index.html`. Con `npm run semina` l'engine lo copia in una
  cartella viva e lo serve come **ramo** a chi entra nell'esperimento.
- Prima di servirlo, l'engine **inietta in testa al documento** uno script del kernel. Quello
  script fa due cose:
  1. **telemetria**: registra pageview, click, testo digitato nei campi (tutto tranne le password),
     scroll, errori JavaScript e un battito periodico. Il seme non deve fare nulla per averla;
  2. crea l'oggetto globale **`ramo`**, l'unico canale del seme verso il server (vedi sotto).
- La pagina è servita con una **Content-Security-Policy** rigida: script e stili solo inline, dal
  kernel o dagli URL esatti delle librerie ammesse; rete solo verso il kernel; immagini solo
  `data:` e `blob:`; nessun frame, nessun `eval`. Ciò che il contratto vieta, il browser lo blocca.
- Ogni notte l'agente legge la telemetria (compresi i testi scritti dalle persone), i documenti
  condivisi del ramo e il blocco di dichiarazione, e riscrive il file per migliorare l'esperienza.
  Ogni nuova versione deve passare lo stesso validatore.

## Le regole

1. **Un solo file**: `semi/<nome>/index.html`, con JavaScript e CSS inline. Dimensione massima
   200 000 byte (oltre 100 000 byte il validatore avvisa: tienilo snello, l'agente lo rilegge
   e lo riscrive ogni notte).
2. **Blocco di dichiarazione** in testa al file, in un `<script type="application/json"
   id="seme">`, con: nome, una riga di descrizione, le **leve** (costanti che l'agente può
   muovere, con significato e valore iniziale), le **librerie** usate (URL esatti dalla lista).
   L'agente lo mantiene aggiornato.
3. **Risorse esterne**: solo gli URL esatti presenti in `engine/librerie-ammesse.json`. Nessun
   altro indirizzo assoluto in `src`, `href`, `fetch`, `import()`, `WebSocket`, CSS `url()`.
4. **Stato**: condiviso solo tramite `ramo.*`; individuale solo tramite `ramo.locale.*`. Niente
   `localStorage`/`sessionStorage`/`indexedDB`/cookie diretti.
5. **Niente tracking proprio**: la telemetria la fa il kernel.
6. **Il seme non conosce il proprio nome**: nessun riferimento al proprio id, colore o percorso.
7. **Primo contatto senza attrito** (lezione di quattro semi): ogni elemento che sembra
   cliccabile risponde al click; bersagli ampi; ritmi a evento, non a orologio; almeno un
   elemento che accumula contenuto condiviso dalla prima sessione.
8. Comprensibile senza istruzioni; pagina utilizzabile in < 3 s.

Le regole 1–6 sono verificate dal validatore, che le tratta come errori; le regole 7–8 sono linee
guida (il validatore può segnalarne alcune come avvisi).

### Regole di sicurezza (obbligatorie)

Queste regole non sono tutte verificabili dal validatore, ma valgono quanto le altre:

- **Il testo scritto da altre persone si mostra solo con `textContent`** (o `createTextNode`,
  o come valore di un `<input>`). Mai con `innerHTML`, `outerHTML`, `insertAdjacentHTML`,
  `document.write`, né passandolo a `marked` e poi a `innerHTML`: altrimenti una persona potrebbe
  far girare codice nella sessione di un'altra. Lo stesso vale per qualunque campo letto dai
  documenti condivisi (`dati.*`), che chiunque nel ramo può scrivere. `innerHTML` è accettabile
  solo per markup scritto dal seme stesso, senza dati degli utenti dentro.
- **Non toccare il kernel**: niente riferimenti a `Esperimento`, `__ESPERIMENTO` o ad altri interni
  dello script iniettato (il validatore rifiuta `__ESPERIMENTO` ovunque e `Esperimento` usato da
  codice; la parola nel testo visibile è libera); non ridefinire né mascherare `ramo` (niente `var`/`let`/`const ramo` né
  parametri chiamati `ramo`), non sovrascrivere `fetch`, `history` o i listener globali.
- **Il blocco di dichiarazione è uno `<script type="application/json" id="seme">` di primo
  livello**, il primo `<script>` del `<head>`: non dentro `<svg>`, `<math>` o `<template>`. Ce
  n'è uno solo.
- **Le librerie si caricano con il loro tag `<script>` nel `<head>`**, prima di qualunque
  `<svg>`, `<math>` o `<template>`: un tag di libreria che compare dopo uno di questi elementi non
  è considerato affidabile dal validatore (e per i moduli ES l'import viene rifiutato).
- Scrivi esplicitamente `<!doctype html>`, `<html>` e `<head>`: lo script del kernel viene
  inserito subito dopo `<head>`. Non scrivere `<head` o `<script` dentro un commento prima del vero
  `<head>`.

## L'oggetto `ramo`

`ramo` esiste come globale prima che giri qualunque script del seme. Tutti i metodi che parlano
con il server restituiscono una **Promise**. Il seme non conosce mai il proprio id: `ramo` lo
ricava da solo.

### Lo stato condiviso: collezioni di documenti

Lo stato condiviso tra tutte le persone del ramo è fatto di **documenti JSON** raggruppati in
**collezioni**. Le collezioni non si dichiarano: esistono appena ci si scrive.

Ogni documento restituito ha questa forma:

```js
{
  id: 'k3j9…',            // id del documento nella collezione
  dati: { testo: 'ciao' }, // l'oggetto JSON scritto dal seme
  autore: 'Xy3_…',        // identificativo opaco e stabile di chi l'ha creato (non il nickname)
  mio: true,               // true se l'ha creato chi sta guardando
  creato_a: 1763030000000, // millisecondi; crescente nella collezione
  modificato_da: null,     // identificativo opaco dell'ultimo che l'ha aggiornato, o null
  modificato_a: null,      // millisecondi dell'ultimo aggiornamento, o null
}
```

| Metodo | Cosa fa |
|---|---|
| `ramo.elenca(collezione, opzioni?)` | → array di documenti. Opzioni: `limite` (default 100, massimo 500), `ordine` (`'creato_a'` dal più vecchio, default; `'-creato_a'` dal più nuovo), `dopo` (un `creato_a`: restituisce solo i documenti successivi nell'ordine scelto, per paginare). |
| `ramo.leggi(collezione, id)` | → il documento, oppure `null` se non esiste. |
| `ramo.crea(collezione, dati, id?)` | → il documento creato. `autore` = chi crea, immutabile. Senza `id` l'engine ne genera uno. Con `id` esplicito la creazione **fallisce se l'id esiste già** (errore `esiste`): è il mattone per le regole «uno a testa», per esempio `ramo.crea('voti', { scelta: 2 }, ramo.io())`. |
| `ramo.aggiorna(collezione, id, campi)` | → il documento aggiornato. **Chiunque** nel ramo può aggiornare qualunque documento (lo stato è condiviso: celle, voti, posizioni). Unisce i campi al documento esistente, non lo sostituisce (unione superficiale: un campo che contiene un oggetto viene rimpiazzato per intero). `autore` non cambia; `modificato_da` e `modificato_a` sì. Su un id che non esiste fallisce con `non_trovato`. |
| `ramo.incrementa(collezione, id, campo, delta?)` | → il documento aggiornato. Somma `delta` (default 1, anche negativo o decimale) a un campo numerico, in modo **atomico** sul server: nessun incremento si perde sotto scritture concorrenti. Se il documento non esiste lo crea con `{ [campo]: delta }`; un campo assente o `null` parte da 0. Su un campo che contiene altro (testo, booleano, oggetto) fallisce con `non_valido` e non tocca il documento. Per contatori, punteggi, voti. |
| `ramo.io()` | → (sincrono) l'identificativo opaco di chi sta guardando, lo stesso che compare come `autore` nei suoi documenti. |
| `ramo.locale.get(chiave)` / `.set(chiave, valore)` / `.remove(chiave)` | Stato **individuale** di questo browser (sincrono): preferenze, «ho già visto l'intro», bozze. I valori sono serializzati in JSON; `get` restituisce `null` se la chiave manca. Le chiavi sono separate per ramo automaticamente. |

**Non esiste cancellazione** di documenti né di collezioni: la memoria del ramo cresce soltanto.
Un seme che vuole «nascondere» qualcosa lo marca nei dati (per esempio `{ nascosto: true }`) e lo
filtra nell'interfaccia.

**Concorrenza**: `aggiorna` fonde i campi con l'ultima scrittura che vince **campo per campo**:
due persone che aggiornano insieme campi diversi dello stesso documento li vedono salvati
entrambi; se aggiornano lo stesso campo resta il valore dell'ultima. `incrementa` è atomico e non
perde mai un incremento, anche mescolato ad `aggiorna` sullo stesso documento. Per contatori e
punteggi usa sempre `incrementa`, mai `leggi` + `aggiorna` (il valore letto può essere già
vecchio quando lo riscrivi). Per dati che più persone modificano insieme preferisci comunque un
documento per cella o per voce invece di un unico documento grande: resta piccolo, e il valore di
un campo conteso non dipende da chi scrive per ultimo.

**Permessi**: l'API non impone che solo l'autore modifichi un documento. Se il seme vuole questa
regola, la fa rispettare nella propria interfaccia (per esempio mostrando il pulsante «modifica»
solo quando `documento.mio` è vero).

**Limiti**:
- nome di collezione: minuscole, cifre, `_` e `-`, da 1 a 40 caratteri (`/^[a-z0-9_-]{1,40}$/`);
- id di documento: lettere, cifre, `_` e `-`, da 1 a 64 caratteri (`/^[A-Za-z0-9_-]{1,64}$/`);
  l'identificativo restituito da `ramo.io()` è un id valido;
- nome del campo di `incrementa`: lettere, cifre e `_`, da 1 a 40 caratteri;
- `dati` e `campi` devono essere oggetti JSON (non array, non valori semplici);
- un documento serializzato non supera 16 384 byte;
- una collezione non supera 10 000 documenti;
- un ramo non supera 100 collezioni distinte;
- frequenza di scrittura: ogni persona ha una riserva di 30 scritture (`crea`, `aggiorna`,
  `incrementa`) per ramo, che si ricarica di 10 al secondo. Le letture non contano. Un seme che
  scrive a ogni frame o a ogni movimento del mouse finisce in `troppe_richieste`: scrivi a evento
  (click, invio, fine trascinamento), non in un ciclo.

**Errori**: una Promise rifiutata porta un `Error` con la proprietà `.codice`:

| `.codice` | Quando |
|---|---|
| `non_valido` | nome di collezione, id o campo fuori formato; `dati` non è un oggetto; opzioni di `elenca` non valide; `incrementa` su un campo che non contiene un numero |
| `esiste` | `crea` con un `id` già usato nella collezione |
| `non_trovato` | `aggiorna` su un documento che non esiste (o ramo non più vivo) |
| `troppo_grande` | il documento supererebbe 16 384 byte |
| `pieno` | la collezione ha già 10 000 documenti, oppure si crea una collezione nuova in un ramo che ne ha già 100 |
| `troppe_richieste` | troppe scritture ravvicinate (HTTP 429): aspetta un momento e riprova, e diradale |
| `non_autenticato` | la sessione è scaduta: chiedi di ricaricare la pagina |
| `http_<stato>` | errore del server senza codice del kernel (per esempio `http_500`): riprova più tardi |

Gestisci sempre il rifiuto (`.catch`) e mostra un messaggio breve e comprensibile: un'azione che
fallisce in silenzio è attrito.

### Ritmo

Lo stato condiviso si rilegge **a evento**: al caricamento, dopo ogni azione della persona, quando
la scheda torna visibile (`visibilitychange`). Niente polling a intervalli fissi.

### Telemetria: come renderla utile

La telemetria è automatica, ma l'agente notturno la capisce meglio se gli elementi interattivi
hanno un attributo `id` stabile e parlante (`id="invia-frase"`, `id="voto-si"`): il selettore
registrato per un click o un testo digitato usa l'`id` quando c'è. Un pulsante con testo visibile
viene registrato con quel testo. Non aggiungere telemetria propria.

## Il blocco di dichiarazione

Il primo `<script>` del `<head>`, con JSON valido (virgolette doppie, niente commenti, niente
virgole finali):

```html
<script type="application/json" id="seme">
{
  "nome": "Bacheca",
  "descrizione": "Una bacheca condivisa: chi passa lascia una frase che tutti vedono.",
  "leve": [
    { "nome": "FRASI_VISIBILI", "valore": 30, "significato": "Quante frasi recenti mostra la bacheca." },
    { "nome": "INVITO", "valore": "Lascia una frase", "significato": "Testo mostrato nel campo vuoto." }
  ],
  "librerie": []
}
</script>
```

- `nome`: stringa non vuota.
- `descrizione`: una riga che dice cosa fa il seme.
- `leve`: array (anche vuoto) di oggetti `{ "nome", "valore", "significato" }`. Le leve sono le
  costanti che l'agente notturno può muovere senza riscrivere la logica: ritmi, quantità, testi,
  colori, soglie. Un buon modo di usarle è leggerle dal blocco stesso, così esiste un solo posto
  da cambiare:
  ```js
  var leve = {}
  JSON.parse(document.getElementById('seme').textContent).leve.forEach(function (l) { leve[l.nome] = l.valore })
  ```
- `librerie`: array (anche vuoto) degli URL esatti, presi dalla lista sotto, delle librerie che il
  seme carica. Ogni libreria caricata deve essere elencata qui, e ogni libreria elencata dovrebbe
  essere caricata.

## Librerie ammesse

Puoi usare **qualunque** libreria di questa lista senza chiedere nulla; nessun'altra. Copia il tag
**identico** (URL, `integrity`, `crossorigin`) nel `<head>`, dopo il blocco di dichiarazione, e
aggiungi lo stesso URL a `"librerie"`. Il browser rifiuta un file che non corrisponde all'hash.
La lista si estende solo modificando `engine/librerie-ammesse.json` nella repo dell'engine.

### Chart.js

Grafici (barre, linee, torte, radar) su canvas. Espone la globale `Chart`.

```html
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.9/dist/chart.umd.js" integrity="sha384-4W8gMhOYqk0FPg9sAMkb3g/P2fXtzbUyDUUgMlA1EEig8z/U/13EYUjErc1H382b" crossorigin="anonymous"></script>
```

### D3

Visualizzazioni di dati su SVG o canvas: scale, assi, forze, layout. Espone la globale `d3`.

```html
<script src="https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js" integrity="sha384-CjloA8y00+1SDAUkjs099PVfnY2KmDC2BZnws9kh8D/lX1s46w6EPhpXdqMfjK6i" crossorigin="anonymous"></script>
```

### three.js

Grafica 3D WebGL. È un **modulo ES**: caricalo con il tag `type="module"` qui sotto e poi
importalo dallo stesso URL esatto in uno `<script type="module">` inline (import statico, mai
`import()` dinamico).

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js" integrity="sha384-IDC7sAMAIMB/TZ6dgKKPPAKZ2bXXXP8+FBMBC8cU319eBhKITx+PaalhfDkDNH28" crossorigin="anonymous"></script>
<script type="module">
  import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js'
  // … il codice 3D del seme
</script>
```

### p5.js

Disegno creativo e animazione su canvas (`setup`/`draw`). Espone la globale `p5` e la modalità
globale.

```html
<script src="https://cdn.jsdelivr.net/npm/p5@1.11.13/lib/p5.min.js" integrity="sha384-+4pFSzqrHIcjFoiZQ8s1jUHqNylTGybto+iELDyMA+UQ0UhpTH0B92zF4Bg0mawP" crossorigin="anonymous"></script>
```

### matter.js

Fisica 2D di corpi rigidi (gravità, urti, vincoli). Espone la globale `Matter`.

```html
<script src="https://cdn.jsdelivr.net/npm/matter-js@0.19.0/build/matter.min.js" integrity="sha384-OqQP3UcU7efkEYDRjGmQou2uEvzGFGRtwdYXTjnupeB9cWogSgQ4BOhyklFBYbBR" crossorigin="anonymous"></script>
```

### Tone.js

Audio e musica nel browser (sintetizzatori, sequenze, effetti). Espone la globale `Tone`; l'audio
parte solo dopo un gesto della persona (`Tone.start()` dentro un click).

```html
<script src="https://cdn.jsdelivr.net/npm/tone@14.9.17/build/Tone.js" integrity="sha384-yRqCsPVM7qOD5eE8nkSeglBStE2HatcmQR23AtEma1Z5SoGJeSu1furZPm8YNTnv" crossorigin="anonymous"></script>
```

### GSAP

Animazioni di elementi DOM e SVG (tween, timeline). Espone la globale `gsap`.

```html
<script src="https://cdn.jsdelivr.net/npm/gsap@3.12.7/dist/gsap.min.js" integrity="sha384-pEQB1h4Zmn9xhS6jotzltHSIQq6N0Oh3BXkCNOH5LKI81R2NRbb9efarAJYw9gTY" crossorigin="anonymous"></script>
```

### marked

Da Markdown a HTML. Espone la globale `marked`. **Non ripulisce l'HTML**: usalo solo per testi
scritti dal seme stesso. Il testo scritto dalle persone non passa mai da `marked` verso
`innerHTML`: si mostra con `textContent`.

```html
<script src="https://cdn.jsdelivr.net/npm/marked@18.1.1/lib/marked.umd.js" integrity="sha384-rATToyt6602Jnq8c7w8HZwmyOUgPL7mzxX01FBWoV48ns/EgkakGozpES+PnaYOI" crossorigin="anonymous"></script>
```

## Caratteri

Niente Google Fonts né altri servizi di font. L'engine serve tre famiglie libere (pesi 400 e 700,
alfabeto latino). Caricale con questo tag nel `<head>`, l'unico percorso relativo ammesso:

```html
<link rel="stylesheet" href="/kernel/font.css">
```

| Famiglia | Carattere | Uso |
|---|---|---|
| `'Engine Sans'` | Inter | interfaccia, titoli |
| `'Engine Serif'` | Literata | testi lunghi, tono editoriale |
| `'Engine Mono'` | JetBrains Mono | numeri, codice, tono tecnico |

```css
body { font-family: 'Engine Sans', system-ui, sans-serif; }
```

Puoi anche usare solo i font di sistema (`system-ui`, `Georgia`, `monospace`…) senza caricare nulla.

## Cosa non si può fare (e cosa usare invece)

| Vietato | Al suo posto |
|---|---|
| `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `navigator.sendBeacon`, WebRTC | `ramo.*` |
| `localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`, Cache API | `ramo.locale.*` (individuale) o `ramo.*` (condiviso) |
| `import()` dinamico, `<script type="importmap">`, import da URL non in lista | il tag della libreria e un import statico dall'URL esatto (solo moduli della lista) |
| `eval`, `new Function`, `setTimeout('codice')` | codice scritto direttamente |
| immagini, suoni o file da altri indirizzi o da percorsi del server | SVG inline, canvas, `data:` URI, suoni generati (Tone.js) |
| `<iframe>`, `<frame>`, `<object>`, `<embed>`, `<base>`, `<meta http-equiv="refresh">` | contenuto costruito nel DOM della pagina |
| link verso altre pagine (`<a href="/…">`, `<a href="https://…">`) | `#ancora` interne o pulsanti con `addEventListener` |
| `<form action="…">` che invia la pagina | un listener `submit` con `preventDefault()` e poi `ramo.crea` |
| CSS `url()` verso file; `@import` diversi da `/kernel/font.css` | `data:` URI, gradienti, SVG inline |
| analytics, pixel, telemetria propria | niente: la telemetria la fa il kernel |
| nominare il proprio id, colore o percorso | niente: il seme è lo stesso ovunque venga piantato |

In `src`, `href` e simili sono ammessi solo: `/kernel/font.css`, `#ancora`, `data:`, `blob:` e gli
URL esatti delle librerie della lista.

## Il validatore è severo: come evitare falsi allarmi

Il validatore legge il file come testo, **compresi commenti, stringhe e testi visibili**, e
preferisce un falso allarme a un indirizzo che passa. Quindi:

- **Nessun `https://` o `http://` da nessuna parte**, nemmeno in un commento o in un testo
  mostrato, tranne gli URL esatti delle librerie dichiarate (e i namespace XML
  `http://www.w3.org/2000/svg`, `http://www.w3.org/1999/xlink`, `http://www.w3.org/1999/xhtml`,
  `http://www.w3.org/1998/Math/MathML`). Anche scritti con entità o escape (`&#58;`, `\x2f`).
- **Non scrivere le parole `fetch`, `XMLHttpRequest`, `WebSocket`, `localStorage`,
  `sessionStorage`, `indexedDB`, `sendBeacon`, né le stringhe `/b/` e `/api/`**, nemmeno nei
  commenti o dentro un'espressione regolare (`/a\/b\//` contiene `/b/`).
- **Niente `//qualcosa` dopo virgolette, parentesi o `=`** (`'//TODO'`, `data-x="//nota"`): sembra
  un indirizzo senza schema. Nei commenti JavaScript va bene `// testo` all'inizio di una riga.
- **Niente `export … from` o `import … from` nei commenti**, e nessuna funzione chiamata `url(…)`
  né `eval(…)`.
- **Niente `import (`** come parola seguita da parentesi, nemmeno in un testo.

Se il validatore segnala qualcosa che ti sembra innocuo, riscrivi quel punto in un altro modo: è più
rapido che discutere con un'espressione regolare.

## Verifica

Dalla radice della repo:

```bash
npm run valida-seme -- semi/<nome>
```

Stampa gli `ERRORE:` (regole 1–6: il seme non si può piantare) e gli `AVVISO:` (euristiche),
ciascuno con la riga e cosa fare. Esce con codice diverso da 0 se c'è almeno un errore. Correggi e
rilancia finché non dice «Nessun errore».

Un seme d'esempio completo e conforme è in `semi/esempio/index.html`: una bacheca condivisa con un
campo di testo, una lista che si accumula e un contatore comune.
