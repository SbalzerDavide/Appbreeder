# Più informazioni sull'uso — piano di implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** sei informazioni nuove sull'uso (visite, dispositivo, percorsi, esito dei campi, trascinamenti, esitazioni) nell'estratto che legge l'agente notturno, più personas divise tra telefono e desktop.

**Architecture:** lo script del kernel (`public/kernel/cliente.js`) registra `meta.v`, dati del dispositivo e tre tipi di evento nuovi (`drag`, `invio`, `pausa`); `lib/kernel/telemetry.ts` li valida; un modulo puro nuovo `lib/ciclo/uso.ts` li riassume e `lib/ciclo/estrai.ts` aggiunge il riassunto a ogni `EstrattoRamo`. Nessuna modifica allo schema del DB.

**Tech Stack:** JavaScript ES5 nel cliente (script classico, niente moduli), TypeScript, vitest (happy-dom per il cliente), libSQL.

**Spec:** `docs/superpowers/specs/2026-12-22-uso-dettagliato-design.md`

## Global Constraints

- Nessuna modifica allo schema del DB: tutto in `meta` o in tipi di evento nuovi.
- Niente user agent, niente `pointermove` registrato, nessun testo nei tipi nuovi (`text` scartato).
- `click`, `bozze`, `durate`, `scroll`, `frustrazione` dell'estratto non cambiano calcolo.
- Soglie: trascinamento ≥ 10 px; pausa ≥ 8000 ms; controllo invio 300 ms dopo click/Invio; invio «salvato» entro 3000 ms dall'ultima digitazione; telefono se `screen.width` ≤ 600.
- Tetti: 60 visite (`visiteTotali`), 5 azioni in `prime`, 3 schermi per persona, 15 percorsi (visti in ≥ 2 visite), 20 selettori trascinati, 10 esitazioni (`esitazioniTotali`).
- `cliente.js` resta ES5 (`var`, `function`), come il resto del file.
- Commit: **solo se l'utente lo chiede** (istruzione globale dell'utente). I passi «Commit» qui sotto sono punti di controllo: `git status` pulito dai file estranei e niente altro.

## Review Focus

1. Un trascinamento lungo su un gettone che il seme sposta durante il gesto: un solo `drag`, nessun `click` per quel gesto, e il click successivo normale torna a registrarsi. → test in Task 1.
2. Pagina nascosta (altra scheda) per 20 s e poi un click: nessuna `pausa`. → test in Task 2.
3. Eventi vecchi senza `meta.v` mescolati a eventi nuovi nella stessa finestra: le visite vecchie si ricostruiscono da `seq`, `dispositivo` è `null`, nessun crash. → test in Task 4.
4. Un campo in cui la persona cancella a mano tutto il testo (input con `len` 0) senza click né Invio: nessun `invio`. → test in Task 2.
5. `meta` con valori ostili (`w` negativo, `v` con caratteri non esadecimali, `touch` stringa): ripuliti, l'evento resta. → test in Task 3.

---

### Task 1: cliente — visita, dispositivo, trascinamenti

**Files:**
- Modify: `public/kernel/cliente.js` (funzione `avviaTelemetria`, `push`, listener `click`)
- Test: `tests/kernel/cliente.test.ts` (nuovo `describe('uso: visita, dispositivo, trascinamenti')`, stesso `beforeEach`/`afterEach` e `leggiBlob` del `describe('avvia')`: estrai `leggiBlob` in una funzione di modulo se serve)

**Interfaces:**
- Produces: ogni evento ha `meta.v` (12 caratteri `[0-9a-f]`, uguale per tutta la pagina); `pageview` ha `meta.w`, `meta.h`, `meta.sw` (interi), `meta.touch` (booleano); evento `{ type: 'drag', selector, x, y, meta: { v, x2, y2, ms } }`.

- [ ] **Step 1: test che falliscono**

```ts
it('ogni evento porta lo stesso id di visita; il pageview porta lo schermo', async () => {
  E.avvia()
  document.getElementById('b')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  window.dispatchEvent(new Event('pagehide'))
  const ev = await leggiBlob() as any[]
  const v = ev[0].meta.v
  expect(v).toMatch(/^[0-9a-f]{12}$/)
  expect(ev.every((e) => e.meta?.v === v)).toBe(true)
  const pv = ev.find((e) => e.type === 'pageview')
  expect(pv.meta).toMatchObject({ w: window.innerWidth, h: window.innerHeight, sw: screen.width })
  expect(typeof pv.meta.touch).toBe('boolean')
})
it('pointerdown → pointerup a ≥ 10 px è un drag, e il click dello stesso gesto non si registra', ...)
  // dispatch PointerEvent pointerdown (clientX 10, clientY 10, pointerId 1) su #b, pointermove a (40,10),
  // pointerup a (40,10), poi click su #b: un evento drag { selector contiene '#b', x: 10, y: 10, meta.x2: 40, meta.y2: 10 },
  // nessun click; un secondo click normale dopo → registrato.
it('sotto i 10 px è solo un click')                       // pointerdown (10,10) → pointerup (15,10) → click: 1 click, 0 drag
it('pointercancel dopo ≥ 10 px è un drag')                // pointerdown, pointermove (40,10), pointercancel: 1 drag
it('dragstart … dragend nativo è un drag')                 // dragstart su #b (clientX 10), dragend (clientX 60): 1 drag
it('se la pagina scorre durante il gesto non è un drag')  // pointerdown, scroll su window, pointermove (40,10), pointerup: 0 drag
```

- [ ] **Step 2: verifica che falliscano** — `npx vitest run tests/kernel/cliente.test.ts` → i test nuovi falliscono (`meta` undefined / nessun `drag`).

- [ ] **Step 3: implementa in `cliente.js`**
  - `var visita` generata in `avviaTelemetria` con `crypto.getRandomValues(new Uint8Array(6))` in esadecimale (ripiego `Math.random` se `crypto` manca); `push` aggiunge `ev.meta = ev.meta || {}; ev.meta.v = visita`.
  - il `pageview` (caricamento e cambi di path) porta `meta { w, h, sw, touch }`.
  - un oggetto `gesto` per `pointerId`: inizio (x, y, t, elemento), ultima posizione (da `pointermove`, solo per aggiornarla: nessun evento), `scorso` (true se arriva `scroll` durante il gesto). A `pointerup`/`pointercancel`: se distanza ≥ 10 e non `scorso` → `push({ type: 'drag', selector: buildSelector(elemento), x, y, meta: { x2, y2, ms } })` e `saltaClick = true`. `dragstart`/`dragend` fanno lo stesso con le coordinate dei due eventi.
  - nel listener `click`: se `saltaClick`, azzeralo e non registrare. Azzeralo anche al `pointerdown` successivo (il click di un drag arriva subito dopo `pointerup`; se non arriva, il prossimo gesto non deve perdere il suo click).
  - tutti i listener nuovi passano da `ascolta` (così `ferma()` li toglie).

- [ ] **Step 4: verifica** — `npx vitest run tests/kernel/cliente.test.ts` → tutti verdi.

- [ ] **Step 5: punto di controllo** (niente commit senza richiesta).

### Task 2: cliente — invio dei campi ed esitazioni

**Files:**
- Modify: `public/kernel/cliente.js` (`avviaTelemetria`, `creaOggettoRamo`)
- Test: `tests/kernel/cliente.test.ts` (nuovo `describe('uso: invio e pause')`, con `vi.useFakeTimers()`)

**Interfaces:**
- Consumes: `push`, `meta.v` (Task 1).
- Produces: `{ type: 'invio', selector, meta: { v, len, come: 'svuotato' | 'salvato' } }`; `{ type: 'pausa', selector, meta: { v, ms } }`. In `creaOggettoRamo`, `crea`/`aggiorna`/`incrementa` chiamano la funzione di modulo `segnalaScrittura()` (no-op senza telemetria avviata).

- [ ] **Step 1: test che falliscono**

```ts
it('campo scritto e svuotato dalla pagina dopo un click: invio svuotato con la lunghezza', ...)
  // <input id="c"><button id="b">: c.value='ciao' + evento input; click su #b; c.value='' (senza evento);
  // vi.advanceTimersByTime(300); pagehide → un invio { selector contiene '#c', meta.len: 4, meta.come: 'svuotato' }
it('anche con Invio (keydown Enter) al posto del click')
it('la persona che cancella a mano (input con valore vuoto) non è un invio')  // Review Focus 4
it('ramo.crea entro 3 s dalla digitazione: invio salvato, senza svuotare il campo', ...)
  // __ESPERIMENTO = { ramo: 'r', io: 'u' } prima di avvia(); fetch stub che risponde { documento: {} };
  // input su #c, advance 1000, ramo.crea('x', {}) → invio { meta.come: 'salvato', meta.len: 4 }
it('ramo.crea dopo 3 s dalla digitazione: nessun invio')
it('dopo un invio, la stessa bozza non si invia due volte; una digitazione nuova riapre la bozza')
it('8 s senza azioni e poi un click: pausa con durata e selettore del click', ...)
  // advance 9000, click su #b → pausa { selector contiene '#b', meta.ms ≥ 9000 }
it('il movimento del mouse non interrompe la pausa')   // pointermove a 4 s, click a 9 s → una pausa ≥ 9000
it('tempo con la pagina nascosta non conta')             // Review Focus 2: hidden per 20 s, visibile, click dopo 2 s → nessuna pausa
```

- [ ] **Step 2: verifica che falliscano** — `npx vitest run tests/kernel/cliente.test.ts`.

- [ ] **Step 3: implementa**
  - mappa `bozze` per selettore: `{ len, t }` aggiornata dal listener `input` (len 0 → la bozza si chiude senza invio).
  - dopo `click` e `keydown` con `key === 'Enter'`: `setTimeout(300)` che, per ogni selettore con bozza aperta, cerca `document.querySelector(selettore)`; se il valore è vuoto → `invio` `svuotato` con la `len` della bozza, e chiude la bozza.
  - `segnalaScrittura()`: per ogni bozza aperta con `Date.now() - t ≤ 3000` → `invio` `salvato`, chiude la bozza.
  - pausa: `ultimaAzione` aggiornato da `pointerdown`, `keydown`, `scroll`, `wheel`, `dragstart`; prima di aggiornarlo, se `Date.now() - ultimaAzione ≥ 8000` → `pausa` con `ms` e il selettore del bersaglio (per `scroll`/`wheel`: `document.body`). Con `visibilitychange` a nascosta si sospende; al ritorno visibile `ultimaAzione = Date.now()`.
  - il timer del controllo invio va tolto in `ferma()` (registralo in `disfa`).

- [ ] **Step 4: verifica** — `npx vitest run tests/kernel/cliente.test.ts` → verdi.

- [ ] **Step 5: punto di controllo.**

### Task 3: validazione dei tipi nuovi

**Files:**
- Modify: `lib/kernel/telemetry.ts` (`EVENT_TYPES`, `validateEvent`)
- Test: `tests/kernel/telemetry.test.ts`

**Interfaces:**
- Produces: `EVENT_TYPES` include `'drag' | 'invio' | 'pausa'`; `validateEvent` restituisce `meta` ripulito.

- [ ] **Step 1: test che falliscono**

```ts
it('accetta drag, invio e pausa, scartandone il testo', () => {
  for (const type of ['drag', 'invio', 'pausa']) expect(validateEvent({ type, text: 'segreto', selector: '#a' })).toMatchObject({ type })
  expect(validateEvent({ type: 'invio', text: 'segreto' })!.text).toBeUndefined()
})
it('meta: v esadecimale 1-16, numeri interi plausibili, touch booleano; il resto delle chiavi note scartato', () => {
  const e = validateEvent({ type: 'pageview', meta: { v: 'ZZ<script>', w: -5, h: 844, sw: 390, touch: 'sì' } })!
  expect(e.meta).toEqual({ h: 844, sw: 390 })
  expect(validateEvent({ type: 'drag', meta: { v: 'a1b2', x2: 40, y2: 10, ms: 300 } })!.meta).toEqual({ v: 'a1b2', x2: 40, y2: 10, ms: 300 })
  expect(validateEvent({ type: 'invio', meta: { len: 4, come: 'salvato' } })!.meta).toEqual({ len: 4, come: 'salvato' })
  expect(validateEvent({ type: 'invio', meta: { come: 'altro' } })!.meta).toBeUndefined()
})
```

- [ ] **Step 2: verifica che falliscano** — `npx vitest run tests/kernel/telemetry.test.ts`.

- [ ] **Step 3: implementa** — intervalli: `w`, `h`, `sw` in 1..20000; `x2`, `y2` in -100000..100000; `ms` in 0..86400000; `len` come oggi (0..10000); `come` ∈ {`svuotato`, `salvato`}; `v` `/^[0-9a-f]{1,16}$/`; `touch` booleano. Una chiave nota con valore fuori regola si toglie; le chiavi sconosciute restano soggette al tetto di 1 KB come oggi.

- [ ] **Step 4: verifica** — `npx vitest run tests/kernel/telemetry.test.ts` → verdi.

- [ ] **Step 5: punto di controllo.**

### Task 4: riassunto dell'uso nell'estratto

**Files:**
- Create: `lib/ciclo/uso.ts`
- Modify: `lib/ciclo/estrai.ts` (`Ev` con `meta: Record<string, unknown> | null`; `leggiEventi` lo legge; `costruisciRamo` aggiunge `...riassumiUso(evs)`; tipo `EstrattoRamo` esteso)
- Test: `tests/ciclo/uso.test.ts` (funzione pura), `tests/ciclo/estrai.test.ts` (un test d'integrazione: le sezioni compaiono nell'estratto di un ramo)

**Interfaces:**
- Produces:
```ts
export type EventoUso = { session: string; user: string; type: string; selector: string; ts: number; seq: number; at: number; len: number; meta: Record<string, unknown> | null }
export type Uso = {
  visite: { visita: string; sessione: string; utente: string; inizio: number; ms: number; azioni: number; dispositivo: 'telefono' | 'desktop' | null; prime: string[]; ultima: string | null }[]
  visiteTotali: number
  dispositivi: Record<string, { telefono: number; desktop: number; schermi: string[] }>
  percorsi: { sequenza: [string, string, string]; n: number; utenti: number }[]
  campi: { selettore: string; scritte: number; inviate: number; abbandonate: number; perUtente: Record<string, { inviate: number; abbandonate: number }> }[]
  trascinamenti: { totale: number; utenti: number; perSelettore: { selettore: string; n: number; utenti: number; distanzaMedia: number }[] }
  esitazioni: { selettore: string; n: number; utenti: number; msMedi: number }[]
  esitazioniTotali: number
}
export function riassumiUso(evs: EventoUso[]): Uso
```
  `Ev` di `estrai.ts` diventa compatibile con `EventoUso` (stessi nomi di campo).

- [ ] **Step 1: test che falliscono in `tests/ciclo/uso.test.ts`** (eventi costruiti a mano):
  - `visite`: due pagine con `meta.v` diversi nella stessa sessione → 2 visite; `prime` sono le etichette `click #a`, `input #c`, `drag .g`, `invio #c`, `scroll` nell'ordine; `input` contato una volta per campo; `ultima` è l'ultima etichetta; `dispositivo` `telefono` con `pageview.meta.sw` 390, `desktop` con 1280.
  - eventi senza `meta.v`: la visita cambia quando `seq` torna a 0 o scende; `dispositivo` `null` (Review Focus 3, anche mescolati a eventi con `meta.v`).
  - 70 visite → `visite.length` 60, le più recenti, `visiteTotali` 70.
  - `dispositivi`: `{ u1: { telefono: 1, desktop: 1, schermi: ['390x844', '1280x800'] } }`, al massimo 3 schermi.
  - `percorsi`: sequenza `click #a → input #c → invio #c` in 2 visite di 2 persone → `{ n: 2, utenti: 2 }`; una sequenza vista in 1 visita non compare; al massimo 15.
  - `campi`: visita con input (len 4) e `invio` → inviate 1; visita con input len 3 e nessun invio → abbandonate 1; visita con invio e poi input len 2 → inviate 1, abbandonate 1; `scritte` = visite con input sul campo.
  - `trascinamenti`: 3 drag di 2 persone su `.g` da (0,0) a (30,40) → `distanzaMedia` 50; al massimo 20 selettori.
  - `esitazioni`: pause su `#b` di 9000 e 11000 ms → `{ n: 2, msMedi: 10000 }`; al massimo 10; `esitazioniTotali`.

- [ ] **Step 2: verifica che falliscano** — `npx vitest run tests/ciclo/uso.test.ts` → modulo mancante.

- [ ] **Step 3: implementa `riassumiUso`** — ordine con lo stesso confronto di `estrai.ts` (`ts`, poi `seq`, poi `at`); chiave di visita `meta.v` oppure `<sessione>#<n>` per gli eventi vecchi; etichetta `<tipo> <selettore>` (per `scroll` solo `scroll`, uno per visita); i tipi che non sono azioni (`pageview`, `heartbeat`, `error`, `pausa`) non entrano in `prime`/`ultima`/`percorsi`/`azioni`. Ordinamenti deterministici (n decrescente, poi testo).

- [ ] **Step 4: verifica** — `npx vitest run tests/ciclo/uso.test.ts` → verdi.

- [ ] **Step 5: collega in `estrai.ts` e aggiungi il test d'integrazione** in `tests/ciclo/estrai.test.ts`: un ramo con `pageview` (`meta { v: 'a1', sw: 390, w: 390, h: 844 }`) e un `drag` → nell'estratto `visite[0].dispositivo === 'telefono'` e `trascinamenti.totale === 1`; i test esistenti di `estrai` restano verdi.

- [ ] **Step 6: verifica** — `npx vitest run tests/ciclo/estrai.test.ts tests/ciclo/uso.test.ts && npx tsc --noEmit`.

- [ ] **Step 7: punto di controllo.**

### Task 5: prompt del digest e costituzione

**Files:**
- Modify: `engine/prompt/digest.md` (sezione «Cosa c'è in `estratto-<id>.json`», voci **uso** e **errori e frustrazione** del digest), `engine/COSTITUZIONE.md` (§1 «Cosa conta come segnale»)
- Test: `tests/engine/prompt.test.ts`

**Interfaces:**
- Consumes: i nomi delle sezioni di `Uso` (Task 4).

- [ ] **Step 1: test che fallisce** — il prompt nomina ogni chiave nuova:

```ts
it('il prompt descrive le sezioni dell\'uso', () => {
  for (const k of ['visite', 'visiteTotali', 'dispositivi', 'percorsi', 'campi', 'trascinamenti', 'esitazioni', 'esitazioniTotali'])
    expect(prompt).toContain('`' + k + '`')
})
```

- [ ] **Step 2: verifica che fallisca** — `npx vitest run tests/engine/prompt.test.ts`.

- [ ] **Step 3: scrivi** — in «Cosa c'è», una voce per sezione con la forma esatta dei dati di `Uso`, la differenza visita/sessione, la regola telefono (`screen.width` ≤ 600), cosa conta come inviata/abbandonata, che sono vuote prima del cambio. Nel digest: **uso** cita visite, dispositivi, percorsi e trascinamenti; **errori e frustrazione** cita campi abbandonati ed esitazioni ripetute sullo stesso elemento. Nella costituzione §1: le sei informazioni nel paragrafo del comportamento; campi abbandonati spesso ed esitazioni ripetute sullo stesso elemento tra i segnali di frustrazione.

- [ ] **Step 4: verifica** — `npx vitest run tests/engine` → verdi.

- [ ] **Step 5: punto di controllo.**

### Task 6: personas su telefono e desktop

**Files:**
- Modify: `.claude/skills/simula-giorni/workflow.js` (`PERSONAS`, `RECIPE`, `interactionPrompt`), `.claude/skills/simula-giorni/SKILL.md` (tabella con colonna dispositivo)

**Interfaces:**
- Produces: `PERSONAS[nick].dispositivo` ∈ `'telefono' | 'desktop'`: telefono per `giada_z`, `fede_nc`, `piero_k`, `chiara_p`; desktop per gli altri sei.

- [ ] **Step 1: modifica** — `interactionPrompt` scrive accanto a ogni utente `dispositivo: telefono|desktop`. `RECIPE`: chi è sul telefono apre ogni context (anche quello dello screenshot di osservazione) con `viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, screen: { width: 390, height: 844 }`, tocca con `page.tap` o `locator.tap()`, trascina con `page.mouse` (down, move in più passi, up), e trova difficili i bersagli piccoli; chi è su desktop usa `viewport: { width: 1280, height: 800 }`.

- [ ] **Step 2: verifica** — `node -e "const s=require('fs').readFileSync('.claude/skills/simula-giorni/workflow.js','utf8'); new Function('args','agent','parallel','pipeline','phase','log', s.replace(/^export const meta/m,'const meta'))"` non lancia errori di sintassi; `grep -c "dispositivo: 'telefono'" .claude/skills/simula-giorni/workflow.js` → 4. `npx vitest run tests/engine` (il test che confronta lo schema del digest con `workflow.js`) → verde.

- [ ] **Step 3: punto di controllo.**

### Task 7: verifica d'insieme

- [ ] `npx tsc --noEmit` → nessun errore.
- [ ] `npm test` → tutti verdi.
- [ ] `npm run test:e2e` → verdi (lo script del kernel cambiato gira nel browser vero).
- [ ] Prova reale, in un esperimento usa-e-getta (l'esperimento «tavolo» non si sporca): `ESPERIMENTO= npm run esperimento -- nuovo prova-uso --seme ../experiment_loop-esperimenti/semi/tavolo --segmenti sex`; ferma il server di produzione avviato in questa sessione; `npm run build`; `ESPERIMENTO=prova-uso npm start` in background (la variabile d'ambiente vince sul `.env`); `curl localhost:3000/api/health` → `esperimento: "prova-uso"`. Uno script Playwright usa-e-getta, viewport telefono (390×844, `isMobile`, `hasTouch`, `screen` 390×844): `/?invite=<INVITE_CODE>`, registra un utente di prova, apre `/b/rosso`, trascina un gettone, scrive in `#campo` e preme `+`, aspetta 9 s, tocca un gettone, `about:blank`. Poi `ESPERIMENTO=prova-uso npm run --silent ciclo:estrai -- --out .ciclo/prova-uso/prova --da auto` e controlla nell'estratto: una visita `telefono` con `prime` sensate, `trascinamenti.totale` ≥ 1, `campi` con `#campo` inviate 1, nessuna `pausa` registrata durante il trascinamento, `esitazioni` ≥ 1. Poi ferma quel server, rimuovi `../experiment_loop-esperimenti/prova-uso` e `.ciclo/prova-uso`, e riavvia `npm start` con l'esperimento del `.env` (tavolo).
