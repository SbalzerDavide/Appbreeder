export const meta = {
  name: 'simula-giorni',
  description: 'Simula N giorni virtuali di utilizzo e, di notte, il ciclo evolutivo del nucleo (estrai, archivia, digest e proposta, applica e fork, chiudi la finestra)',
}

// args attesi (vedi SKILL.md): { days, mode, projectDir, simDir, baseUrl, inviteCode, lavoro?, modello? }
// simDir e lavoro vengono da `npm run esperimento -- attivo` (sim, lavoro): all'avvio si ricontrollano.
// Tollera args arrivati come stringa JSON invece che come oggetto.
let A = args
if (typeof A === 'string') { try { A = JSON.parse(A) } catch { A = null } }
if (!A || !Number.isInteger(Number(A.days)) || Number(A.days) < 1) throw new Error('args.days mancante o non valido')
const DAYS = Math.min(Number(A.days), 60)
const MODE = A.mode === 'solo-utenti' ? 'solo-utenti' : 'full'
const PROJ = A.projectDir
const SIM = A.simDir
const BASE = A.baseUrl || 'http://localhost:3000'
const INVITE = A.inviteCode
// Modello registrato in ogni generazione (`--modello` dei comandi del ciclo).
const MODELLO = A.modello || 'claude-sonnet-5-5'
if (!PROJ || !SIM || !INVITE) throw new Error('args.projectDir, args.simDir e args.inviteCode sono obbligatori')
// Cartella di lavoro delle notti: .ciclo senza esperimento, .ciclo/<nome> con ESPERIMENTO=<nome>.
const LAVORO = A.lavoro || '.ciclo'
if (!/^\.ciclo(\/[a-z0-9][a-z0-9-]{0,31})?$/.test(LAVORO)) throw new Error('args.lavoro non valido: ' + LAVORO)
const HASH = /^[0-9a-f]{40,64}$/
const SOGLIA_ARCHIVIO = 7

// Personas definite per TRATTI (ritmo, propensione, reazione all'attrito, lobby), mai per gli
// elementi di un seme: l'app evolve e cambia seme, la persona deve sapersi orientare in
// qualunque pagina. Demografie coerenti con le righe users del DB kernel.
const PERSONAS = {
  marta_b:   { dispositivo: 'desktop', pin: '4471', brief: "Scrittrice (F, 25-34, creativa). Cerca ovunque un modo di esprimersi a parole: se c'è un campo di testo scrive frasi lunghe e personali, le rilegge e le riscrive. Se ciò che scrive resta e ritrova le tracce delle visite precedenti, ci costruisce sopra come un diario. Senza un canale di scrittura si annoia presto. In lobby abitudinaria: torna al ramo dell'ultima volta." },
  luca_g:    { dispositivo: 'desktop', pin: '8802', brief: "Tecnico IT curioso ma frettoloso (M, 35-44): visite brevi 10-20s, prova ogni elemento interattivo in modo sistematico per capire come funziona (click ripetuti, comandi brevi tipo 'help'/'test' se c'è un campo). Se una novità lo incuriosisce resta fino a 40s, altrimenti bounce. In lobby prova il ramo cambiato di più dall'ultima volta." },
  anna55:    { dispositivo: 'desktop', pin: '1955', brief: "Poco tecnologica (F, 55-64). Se l'app le fa capire subito cosa fare esplora con calma, click lenti, e scrive volentieri due righe semplici se può. Se qualcosa la confonde o non risponde: rage click e uscita. In lobby sceglie la card che le sembra più semplice e familiare." },
  piero_k:   { dispositivo: 'telefono', pin: '7231', brief: "Manager frettolosissimo (M, 45-54): bounce sotto i 15s. Solo se qualcosa cattura l'attenzione nei primi 5 secondi resta fino a 30s e fa un paio di azioni. In lobby clicca la prima card che vede." },
  giada_z:   { dispositivo: 'telefono', pin: '2006', brief: "Studentessa (F, 18-24), l'utente più fedele: sessioni 40-70s, gioca con tutto ciò che reagisce, soprattutto novità visive e ludiche. Se può scrivere, scrive messaggi brevi e informali, anche commenti su cosa le piace. Premia le novità giocose. In lobby prova sempre il ramo nuovo o cambiato." },
  tom_tom:   { dispositivo: 'desktop', pin: '3141', brief: "Dottorando riflessivo (M, 25-34): osserva a lungo e scorre tutta la pagina prima di agire, poi interviene in modo ponderato; se può scrivere, testi lunghi e analitici. Sessioni 50-75s. Le trovate superficiali lo lasciano freddo. In lobby abitudinario." },
  silvia_m:  { dispositivo: 'desktop', pin: '6640', brief: "Essenziale (F, 35-44, sanità): 20-30s, poche azioni mirate, una parola se c'è da scrivere; dà una chance alle novità senza entusiasmo. In lobby abitudinaria." },
  roberto_v: { dispositivo: 'desktop', pin: '1948', brief: "65+ (M), lento, desktop-first: doppi click, pause lunghe (8-15s), digita lentamente poche parole. Se l'interfaccia si complica o i bersagli sono piccoli si perde: click a vuoto e uscita anticipata. In lobby sceglie la card che gli sembra più leggibile." },
  fede_nc:   { dispositivo: 'telefono', pin: '9345', brief: "Artista (18-24, design): ignora testo e bottoni etichettati, cerca ciò che è visivo e manipolabile (trascinare, disegnare, comporre, colorare) e ci passa il tempo creando forme. Se la pagina non offre nulla di visivo esce presto. In lobby segue l'istinto estetico dello screenshot (alterna i rami)." },
  chiara_p:  { dispositivo: 'telefono', pin: '5872', brief: "Scettica osservatrice (25-34, impiegata): quasi passiva, legge e scorre, 1-2 click in tutto, lunghi silenzi. Si sblocca solo davanti a qualcosa di davvero utile o intrigante. In lobby indecisa, sceglie a caso." },
}

// Calendario deterministico: d è l'indice del giorno in QUESTA corsa (1-based), wd il giorno della settimana (1=lun).
function rosterFor(d) {
  const wd = ((d - 1) % 7) + 1
  const r = []
  const add = (u, s, note) => r.push(note ? { u, s, note } : { u, s })
  if ([1, 2, 3, 4, 5].includes(wd) && d % 9 !== 0) add('giada_z', d % 2 === 1 ? 2 : 1)
  if (wd === 6 && d % 3 === 0) add('giada_z', 1)
  if ([1, 2, 4, 5].includes(wd) && d % 8 !== 0) add('marta_b', 1)
  if ([1, 3, 5].includes(wd)) add('luca_g', 1)
  if ([3, 7].includes(wd)) add('tom_tom', 1)
  if ([2, 4].includes(wd)) add('silvia_m', 1)
  if (wd === 7 || (wd === 6 && d % 2 === 0)) add('roberto_v', 1)
  if ([2, 4, 6].includes(wd)) add('fede_nc', wd === 6 ? 2 : 1)
  if (wd === 2 || d % 10 === 0) add('chiara_p', 1)
  if (d % 5 === 2 && wd !== 7) add('anna55', 1)
  if (d % 7 === 4) add('piero_k', 1)
  return r
}

const RECIPE = [
  'AMBIENTE (fatti; non toccare nulla oltre a quanto indicato):',
  '- App Next.js GIA in esecuzione su ' + BASE + ' (server di produzione, next start). Non avviarla, fermarla, buildarla o riavviarla mai. Le pagine dei rami sono servite a ogni richiesta: le mutazioni notturne sono gia visibili senza riavvio.',
  '- VIETATO: leggere o modificare i sorgenti del progetto (' + PROJ + '), toccare il database, usare npm. Conosci l\'app SOLO attraverso il browser: e un esperimento di evoluzione automatica e la tua ignoranza del codice e parte del metodo.',
  '- Playwright disponibile: scrivi lo script in ' + SIM + '/run-dayN-gK.mjs (N=giorno, K=tuo gruppo) e lancialo con node. Import:',
  '    import { createRequire } from "node:module"',
  '    const require = createRequire("' + PROJ + '/package.json")',
  '    const { chromium } = require("playwright")',
  '- PROFILI PERSISTENTI: ogni utente ha (o avra) uno storageState in ' + SIM + '/profiles/<nickname>.json. Se il file esiste: browser.newContext({ storageState: path }) — l\'utente ha cookie di sessione valido e il localStorage delle visite precedenti. Se non esiste o la sessione risulta scaduta (si finisce su /invito o /login): context fresco, goto "' + BASE + '/?invite=' + INVITE + '", poi goto "' + BASE + '/login", compila input[name="nickname"] e input[name="pin"], submit. TUTTI gli utenti sono GIA registrati: non registrare mai nessuno.',
  '- FINE di OGNI sessione (obbligatorio): page.goto("about:blank") → waitForTimeout(800) → context.storageState({ path: <path profilo> }) → context.close(). Il goto flusha il beacon di telemetria; lo storageState conserva cookie e localStorage per i giorni successivi.',
  '- Arrivo in app: goto "' + BASE + '/" → con un solo ramo vivo si atterra su /b/<id>; con piu rami compare la LOBBY (/lobby, titolo "Scegli"): ogni ramo e una card-link a[href^="/b/"] con nome, generazione e anteprima. Scegli la card secondo la persona e cliccala (non digitare l\'URL del ramo).',
  '- L\'APP EVOLVE OGNI NOTTE: la pagina di oggi puo essere diversa da ieri. Prima di scrivere lo script, GUARDA LO SCHERMO di oggi come lo vedrebbe la persona: uno script di sola osservazione apre un context con il suo profilo, BLOCCA la telemetria (context.route("**/api/telemetry**", r => r.abort())), va su "' + BASE + '/", aspetta 1500 ms, fa page.screenshot({ path: "' + SIM + '/schermo-dayN-gK.png", fullPage: true }) e chiude SENZA salvare lo storageState. Guarda l\'immagine con Read. Puoi leggere anche il DOM, ma la persona conosce solo cio che si VEDE: un testo coperto da altri elementi non lo legge, un elemento nascosto o coperto non lo clicca, cio che non capisce guardando non lo usa.',
  '- Adatta il comportamento della persona a cio che vede: premia con piu engagement le novita che servono alla persona, punisci con disinteresse o uscita cio che la confonde. Se lo schermo e confuso, illeggibile o troppo fitto, la persona reagisce come farebbe davvero (sessione breve, se ne va, oppure, se e tipo da scrivere, scrive nella pagina che non si capisce niente). Se la pagina e rotta (errore, pagina bianca): e un dato — la persona si frustra e se ne va; non tentare MAI di aggiustare nulla.',
  '- DISPOSITIVO: ogni utente ha il suo (telefono o desktop, indicato accanto al nome) e lo usa in OGNI context, compreso quello dello screenshot di osservazione. Telefono: browser.newContext({ storageState, viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 }); tocca con locator.tap() o page.tap(), trascina con page.mouse (down, move in almeno 5 passi, up); i bersagli piccoli sono difficili da centrare, il testo piccolo e faticoso da leggere. Desktop: browser.newContext({ storageState, viewport: { width: 1280, height: 800 } }), click e trascinamenti con il mouse.',
  '- TOCCHI COME UN DITO: su contenuti, scritte, disegni e superfici tocca il PUNTO dello schermo, non il selettore: const b = await loc.boundingBox(), poi page.mouse.click(x, y) su desktop o page.touchscreen.tap(x, y) su telefono al centro di b (questa regola vale piu di locator.tap() indicato sopra). Se in quel punto c\'e altro sopra, il tocco va a cio che sta sopra, come per una persona vera. I selettori usali solo per campi e pulsanti. Per trascinare parti da un punto visibile preciso. Se la persona vuole posare o inviare qualcosa e la pagina le dice cosa fare, lo script deve prevedere quel passo.',
  '- SCRIPT CHE NON SI BLOCCANO: subito dopo ogni newContext chiama context.setDefaultTimeout(3000). La DIGITAZIONE fa eccezione, perche un testo lungo richiede piu di 3 s e resterebbe mozzo: clicca il campo, poi page.keyboard.type(testo, { delay }) (non ha timeout), e prima di posare o inviare controlla con inputValue() che nel campo ci sia cio che la persona voleva scrivere, salvo i limiti della pagina. Avvolgi OGNI azione in un try/catch che registra l\'errore e passa all\'azione successiva; la chiusura della sessione (about:blank, storageState, close) sta in un finally. Prima di lanciare controlla la sintassi con node --check e i selettori sul DOM visto nell\'osservazione. Una sessione gia cominciata con la telemetria attiva NON si rifa, nemmeno se e venuta male: dillo nell\'output. Conta come sessione solo quella richiesta.',
  '- Ritmo umano: pause 400-2500ms tra azioni, digitazione 60-150ms/carattere. Sessioni tra 8 e 50 secondi (i bounce anche meno). L\'intera esecuzione deve stare sotto ~4 minuti: piu sessioni dello stesso utente vanno in sequenza riusando il profilo.',
].join('\n')

function interactionPrompt(day, entries, groupIdx) {
  const userLines = entries.map(e => {
    const p = PERSONAS[e.u]
    return '- ' + e.u + ' (PIN ' + p.pin + ', dispositivo: ' + p.dispositivo + ') — ' + e.s + (e.s > 1 ? ' sessioni' : ' sessione') + '. Persona: ' + p.brief + (e.note ? ' OGGI: ' + e.note : '')
  }).join('\n')
  return 'Simuli utenti umani reali (giorno ' + day + ' di ' + DAYS + ' di questa corsa; tempo compresso) su un\'app locale che evolve guidata dalla telemetria comportamentale.\n\n' + RECIPE +
    '\n\nUTENTI DI OGGI (gruppo ' + groupIdx + ', eseguili in sequenza, ciascuno con il numero di sessioni indicato):\n' + userLines +
    '\n\nOUTPUT finale (max 8 righe, italiano): per ogni utente — cosa ha visto sullo schermo e cosa ha trovato oggi, cosa ha fatto, reazione (soddisfatto/indifferente/frustrato), eventuali errori dell\'app visti.'
}

// --- La notte: il nucleo dell'engine ----------------------------------------------------------
// I comandi deterministici li lancia un agente esecutore (engine/prompt/esegui.md); la parte
// creativa (digest e proposta) la fa l'agente di engine/prompt/digest.md. Lo script non legge
// file: conosce gli esiti solo dal JSON che i comandi stampano.
//
// Ordine di una notte (lo stesso contratto vale per l'esecutore cloud):
//   1. conteggio: `ciclo:estrai` (NON chiude la finestra) e `stato.mjs chiudi` (giorno virtuale);
//   2. archiviazione dei rami fermi da SOGLIA_ARCHIVIO giorni virtuali (mai l'ultimo vivo); se ne
//      archivia qualcuno, `ciclo:estrai` di nuovo sulla stessa finestra, così `riepilogo.rami`
//      li esclude (la regola dei 4 rami del fork resta giusta);
//   3. digest e proposta, solo se un ramo è sopra soglia, tra `ciclo:integrita istantanea` e
//      `ciclo:integrita verifica` (l'agente scrive solo in .ciclo/);
//   4. per ramo: `ciclo:applica`, poi l'eventuale `ciclo:fork`;
//   5. `ciclo:chiudi`: la finestra si chiude solo a notte finita (o subito, senza rami sopra
//      soglia). Una notte interrotta prima lascia la finestra aperta: la notte dopo la rilegge.
//   6. `ciclo:storico`: lo storico dei rami in lineage/<id>/, rigenerato da capo dopo la chiusura.

const STATO = 'node .claude/skills/simula-giorni/stato.mjs'

// Quoting POSIX per argomenti presi dal testo del digest (segmento del fork).
function shq(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'" }
// Una riga sola, corta: COMANDI è un elenco numerato di righe.
function unaRiga(s) { return String(s).replace(/\s+/g, ' ').trim().slice(0, 200) }

const ESEGUI_SCHEMA = {
  type: 'object',
  required: ['risultati'],
  properties: {
    risultati: { type: 'array', items: { type: 'object' } },
  },
}

// Copia letterale di engine/digest-schema.json: uno script Workflow non può importare file.
// tests/engine/digest-schema.test.ts verifica che le due copie coincidano.
const DIGEST_SCHEMA = {
  type: 'object',
  required: ['day', 'rami', 'riepilogo'],
  properties: {
    day: { type: 'integer' },
    rami: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'sopraSoglia', 'proposta', 'forkRichiesto', 'motivazioneFork', 'segmento'],
        properties: {
          id: { type: 'string' },
          sopraSoglia: { type: 'boolean' },
          proposta: { type: 'boolean' },
          forkRichiesto: { type: 'boolean' },
          motivazioneFork: { type: ['string', 'null'] },
          segmento: { type: ['string', 'null'] },
        },
      },
    },
    riepilogo: { type: 'string' },
  },
}

// Lancia `comandi` tramite l'agente esecutore e restituisce un oggetto per comando, nello stesso
// ordine (un comando fallito senza JSON arriva come { comando, codice, errore }; quelli dopo non
// vengono eseguiti e mancano dall'array). null se l'agente stesso muore.
async function esegui(comandi, label, ph) {
  const prompt = 'Variabili:\n\n' +
    '- PROGETTO: ' + PROJ + '\n' +
    '- COMANDI:\n' + comandi.map((c, i) => '  ' + (i + 1) + '. ' + c).join('\n') + '\n\n' +
    'Leggi ed esegui ' + PROJ + '/engine/prompt/esegui.md con queste variabili. Consegna nel campo risultati dello schema un oggetto per comando eseguito, nello stesso ordine (anche con un solo comando).'
  const r = await agent(prompt, { label, phase: ph, model: 'sonnet', effort: 'low', schema: ESEGUI_SCHEMA })
  return r && Array.isArray(r.risultati) ? r.risultati : null
}

function erroreEsecutore(r, comando) {
  if (!r) return 'esecutore senza risposta (' + comando + ')'
  return r.errore ? String(r.errore).split('\n').slice(-2).join(' ') : 'output inatteso: ' + JSON.stringify(r).slice(0, 200)
}

function digestPrompt(giorno, dir) {
  return 'Variabili:\n\n' +
    '- PROGETTO: ' + PROJ + '\n' +
    '- ESTRATTO_DIR: ' + dir + '\n' +
    '- LAVORO_DIR: ' + dir + '\n' +
    '- GIORNO: ' + giorno + '\n\n' +
    'Leggi ed esegui ' + PROJ + '/engine/prompt/digest.md con queste variabili (i percorsi relativi partono da PROGETTO). Consegna la risposta finale secondo lo schema.'
}

const timeline = []
let giornoAss = null // giorno virtuale assoluto dell'ultima notte registrata in state.json

{
  // L'esperimento attivo (.env) deve essere quello degli args: mai profili o notti di un altro.
  const comandi = ['npm run esperimento -- attivo']
  if (MODE === 'full') comandi.push(STATO + ' leggi ' + SIM)
  const r = await esegui(comandi, 'stato iniziale', 'Avvio')
  const att = r && r[0]
  if (!att || typeof att.lavoro !== 'string' || typeof att.sim !== 'string') {
    throw new Error('Lettura dell\'esperimento attivo fallita: ' + erroreEsecutore(att, 'esperimento attivo'))
  }
  const senzaBarra = p => String(p).replace(/\/+$/, '')
  if (att.lavoro !== LAVORO || senzaBarra(att.sim) !== senzaBarra(SIM)) {
    throw new Error('args.simDir e args.lavoro (' + SIM + ', ' + LAVORO + ') non sono quelli dell\'esperimento attivo (' +
      att.sim + ', ' + att.lavoro + '): rileggili da npm run esperimento -- attivo')
  }
  log('Esperimento: ' + (att.esperimento || 'nessuno (percorsi di sempre)'))
  if (MODE === 'full') {
    const s = r[1]
    if (!s || !Number.isInteger(s.day)) throw new Error('Lettura di state.json fallita: ' + erroreEsecutore(s, 'stato.mjs leggi'))
    giornoAss = s.day
    log('Stato iniziale: ultimo giorno virtuale ' + giornoAss)
  }
}

for (let day = 1; day <= DAYS; day++) {
  const roster = rosterFor(day)
  const ph = 'Giorno ' + day
  log('Giorno ' + day + '/' + DAYS + ': ' + roster.length + ' utenti attivi' + (MODE === 'solo-utenti' ? ' (solo interazioni)' : ''))

  if (roster.length > 0) {
    const g1 = roster.filter((_, i) => i % 2 === 0)
    const g2 = roster.filter((_, i) => i % 2 === 1)
    const groups = g2.length > 0 ? [g1, g2] : [g1]
    await parallel(groups.map((g, i) => () =>
      agent(interactionPrompt(day, g, i + 1), { label: 'g' + day + ':utenti-' + (i + 1), phase: ph, model: 'sonnet', effort: 'low' })
    ))
  }

  if (MODE === 'solo-utenti') { timeline.push({ giorno: day, action: 'solo-interazioni', utenti: roster.length }); continue }

  const giorno = giornoAss + 1
  const dir = LAVORO + '/giorno-' + giorno
  const estrai = (da, a) => 'npm run ciclo:estrai -- --out ' + dir + ' --da ' + da + (a === undefined ? '' : ' --a ' + a)
  const segna = (ev) => timeline.push(Object.assign({ giorno: day, day: giorno }, ev))

  // 1. Conteggio: estrazione (la finestra resta aperta) e giorno virtuale in state.json.
  const notte = await esegui([estrai('auto'), STATO + ' chiudi ' + SIM + ' ' + dir + '/riepilogo.json ' + giorno + ' --soglia ' + SOGLIA_ARCHIVIO], 'g' + day + ':estrai', ph)
  let riep = notte && notte[0]
  const stato = notte && notte[1]
  if (!riep || !Array.isArray(riep.rami) || !Number.isFinite(riep.da) || !Number.isFinite(riep.a)) {
    log('Giorno ' + day + ': estrazione fallita, notte saltata — ' + erroreEsecutore(riep, 'ciclo:estrai'))
    segna({ action: 'estrazione fallita', motivo: erroreEsecutore(riep, 'ciclo:estrai') })
    continue
  }
  // Il giorno virtuale avanza comunque: un guasto di state.json salta solo l'archiviazione.
  giornoAss = giorno
  const finestra = { da: riep.da, a: riep.a }
  let archiviare = []
  if (stato && Array.isArray(stato.archiviare)) archiviare = stato.archiviare
  else {
    log('Giorno ' + day + ': state.json non aggiornato, archiviazione saltata — ' + erroreEsecutore(stato, 'stato.mjs chiudi'))
    segna({ action: 'stato non aggiornato', motivo: erroreEsecutore(stato, 'stato.mjs chiudi') })
  }

  // 2. Archiviazione, prima del digest: i rami archiviati non contano più per la notte.
  const archiviati = []
  if (archiviare.length > 0) {
    const comandi = archiviare.map(id => 'npm run ciclo:archivia -- ' + id + ' --motivo ' + shq(SOGLIA_ARCHIVIO + ' giorni virtuali senza sessioni'))
    const res = await esegui(comandi, 'g' + day + ':archivia', ph)
    archiviare.forEach((id, i) => {
      const a = res && res[i]
      const ok = a && Array.isArray(a.archiviati) && a.archiviati.includes(id)
      if (ok) archiviati.push(id)
      log('Giorno ' + day + ': ramo ' + id + (ok ? ' archiviato (' + SOGLIA_ARCHIVIO + ' giorni virtuali senza sessioni)' : ' NON archiviato — ' + erroreEsecutore(a, 'ciclo:archivia')))
      segna(ok ? { branch: id, action: 'archiviato' } : { branch: id, action: 'archiviazione fallita', motivo: erroreEsecutore(a, 'ciclo:archivia') })
    })
  }

  const rami = riep.rami.filter(r => !archiviati.includes(r.id))
  const numeri = {}
  for (const r of rami) numeri[r.id] = { sessioni: r.sessioni, utenti: r.utenti }
  const salta = (id, motivo) => {
    log('Giorno ' + day + ': ' + id + ' salta il turno (' + numeri[id].sessioni + ' sessioni / ' + numeri[id].utenti + ' utenti)' + (motivo ? ' — ' + motivo : ''))
    segna(Object.assign({ branch: id, action: 'salta' }, numeri[id], motivo ? { motivo } : {}))
  }
  // 5. Chiusura della finestra, solo a notte finita.
  // Poi lo storico dei rami (lineage/<id>/STORICO.md e storico.json), rigenerato da capo: un suo
  // errore resta nella timeline e non ferma la corsa (la notte dopo lo rifà).
  const chiudiNotte = async () => {
    const r = await esegui([
      'npm run ciclo:chiudi -- --da ' + finestra.da + ' --a ' + finestra.a + ' --esecutore locale',
      'npm run ciclo:storico',
    ], 'g' + day + ':chiudi', ph)
    const c = r && r[0]
    if (!c || typeof c.chiusa !== 'boolean') {
      log('Giorno ' + day + ': finestra NON chiusa (la prossima notte la rilegge) — ' + erroreEsecutore(c, 'ciclo:chiudi'))
      segna({ action: 'finestra non chiusa', motivo: erroreEsecutore(c, 'ciclo:chiudi') })
      return
    }
    const st = r[1]
    if (!st || !Array.isArray(st.rami)) {
      log('Giorno ' + day + ': storico NON aggiornato — ' + erroreEsecutore(st, 'ciclo:storico'))
      segna({ action: 'storico non aggiornato', motivo: erroreEsecutore(st, 'ciclo:storico') })
    }
  }

  // Nessun ramo sopra soglia: niente digest, la finestra si chiude subito.
  if (!rami.some(r => r.sopraSoglia)) {
    for (const r of rami) salta(r.id)
    await chiudiNotte()
    continue
  }

  // 3. Digest e proposta. Prima: estrazione di nuovo sulla stessa finestra se qualcosa è stato
  // archiviato, e istantanea d'integrità del progetto.
  const prepara = archiviati.length > 0 ? [estrai(finestra.da, finestra.a)] : []
  prepara.push('npm run ciclo:integrita -- istantanea')
  const pr = await esegui(prepara, 'g' + day + ':prepara', ph)
  if (archiviati.length > 0) {
    const r2 = pr && pr[0]
    if (!r2 || !Array.isArray(r2.rami)) {
      const motivo = 'nuova estrazione dopo l\'archiviazione fallita (finestra lasciata aperta) — ' + erroreEsecutore(r2, 'ciclo:estrai')
      log('Giorno ' + day + ': ' + motivo)
      for (const r of rami) salta(r.id, r.sopraSoglia ? motivo : null)
      continue
    }
    riep = r2
  }
  const ist = pr && pr[prepara.length - 1]
  const alberoPrima = ist && typeof ist.albero === 'string' && HASH.test(ist.albero) ? ist.albero : null
  // Con un esperimento in un'altra repo git c'è anche la sua fotografia.
  const alberoEsp = ist && typeof ist.esperimenti === 'string' && HASH.test(ist.esperimenti) ? ist.esperimenti : null
  if (!alberoPrima) {
    log('Giorno ' + day + ': istantanea d\'integrità fallita, il digest gira senza verifica — ' + erroreEsecutore(ist, 'ciclo:integrita'))
    segna({ action: 'integrita non verificata', motivo: erroreEsecutore(ist, 'ciclo:integrita istantanea') })
  }

  // L'agente scrive solo in <LAVORO>/giorno-<N>/<id>/ (dentro .ciclo/).
  const dig = await agent(digestPrompt(giorno, dir), { label: 'g' + day + ':digest+proposta', phase: ph, model: 'sonnet', effort: 'high', schema: DIGEST_SCHEMA })

  // Integrità: ogni file cambiato fuori da .ciclo/ durante il digest torna com'era.
  if (alberoPrima) {
    const v = await esegui(['npm run ciclo:integrita -- verifica ' + alberoPrima + (alberoEsp ? ' ' + alberoEsp : '')], 'g' + day + ':integrita', ph)
    const vi = v && v[0]
    if (vi && Array.isArray(vi.integrita)) {
      if (vi.integrita.length > 0) {
        log('Giorno ' + day + ': il digest ha toccato file fuori da .ciclo/, rimessi a posto: ' + vi.integrita.join(', '))
        segna({ action: 'integrita', integrita: vi.integrita })
      }
    } else {
      log('Giorno ' + day + ': verifica d\'integrità fallita — ' + erroreEsecutore(vi, 'ciclo:integrita verifica'))
      segna({ action: 'integrita non verificata', motivo: erroreEsecutore(vi, 'ciclo:integrita verifica') })
    }
  }

  if (!dig) {
    log('Giorno ' + day + ': digest fallito, nessuna proposta stanotte (finestra lasciata aperta)')
    for (const r of rami) salta(r.id, r.sopraSoglia ? 'digest fallito' : null)
    continue
  }
  log('Giorno ' + day + ': ' + dig.riepilogo)
  const esiti = {}
  for (const b of (dig.rami || [])) esiti[b.id] = b
  for (const r of riep.rami) {
    if (!numeri[r.id]) continue
    const b = esiti[r.id]
    if (!r.sopraSoglia) { salta(r.id); continue }
    if (!b || !b.proposta) { salta(r.id, 'sopra soglia ma nessuna proposta valida'); continue }

    // 4. Applicazione (gate, registro) ed eventuale fork, in quest'ordine.
    const d = dir + '/' + r.id
    const comandi = ['npm run ciclo:applica -- ' + r.id + ' --proposta ' + d + '/proposta.html --changelog ' + d + '/changelog.md --digest ' + d + '/digest.md --base ' + BASE + ' --modello ' + MODELLO + ' --giorno ' + giorno]
    if (b.forkRichiesto) {
      comandi.push('npm run ciclo:fork -- ' + r.id + ' --figlio ' + d + '/figlio.html --changelog ' + d + '/figlio-changelog.md --digest ' + d + '/digest.md --motivazione-file ' + d + '/motivazione.txt' +
        (b.segmento ? ' --segmento ' + shq(unaRiga(b.segmento)) : '') + ' --base ' + BASE + ' --modello ' + MODELLO + ' --giorno ' + giorno)
    }
    const res = await esegui(comandi, 'g' + day + ':evolvi-' + r.id, ph)
    const app = res && res[0]
    const ev = Object.assign({ branch: r.id }, numeri[r.id])
    if (app && app.applicata === true) {
      ev.action = 'gen ' + app.generazione
      log('Giorno ' + day + ': ' + r.id + ' → generazione ' + app.generazione)
    } else if (app && app.applicata === false) {
      ev.action = app.causa === 'infrastruttura' ? 'infrastruttura: ' + app.motivo : 'scartata: ' + app.motivo
      log('Giorno ' + day + ': ' + r.id + ' — ' + ev.action)
    } else {
      ev.action = 'infrastruttura: ' + erroreEsecutore(app, 'ciclo:applica')
      log('Giorno ' + day + ': ' + r.id + ' — ' + ev.action)
    }
    if (app && app.ripristinatoDaLineage) {
      ev.ripristinatoDaLineage = true
      log('Giorno ' + day + ': ' + r.id + ' — il file vivo non coincideva con la lineage: ripristinato prima del gate')
    }
    if (b.forkRichiesto) {
      const fk = res && res[1]
      if (fk && fk.nato === true) {
        ev.fork = 'fork in ' + fk.figlio
        log('Giorno ' + day + ': ' + r.id + ' → fork in ' + fk.figlio + ' (gen ' + fk.generazione + ', segmento: ' + (b.segmento || '?') + ')')
      } else {
        const motivo = fk && fk.nato === false ? fk.motivo
          : (res && res.length === 1 && !(app && typeof app.applicata === 'boolean')) ? 'non eseguito: ciclo:applica è fallito prima'
            : erroreEsecutore(fk, 'ciclo:fork')
        ev.fork = 'fork annullato: ' + motivo
        log('Giorno ' + day + ': ' + r.id + ' — fork annullato: ' + motivo)
      }
    }
    segna(ev)
  }
  await chiudiNotte()
}

return { mode: MODE, giorniSimulati: DAYS, ultimoGiornoVirtuale: giornoAss, timeline }
