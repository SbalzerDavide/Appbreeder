export const meta = {
  name: 'simula-giorni',
  description: 'Simula N giorni virtuali di utilizzo (e opzionalmente evoluzione) del ramo vivo',
}

// args attesi (vedi SKILL.md): { days, mode, projectDir, simDir, baseUrl, inviteCode }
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
if (!PROJ || !SIM || !INVITE) throw new Error('args.projectDir, args.simDir e args.inviteCode sono obbligatori')
const DB = PROJ + '/local-kernel.db'
const LINEAGE = PROJ + '/lineage'
const COLOR_POOL = ['blu', 'verde', 'giallo']

const PERSONAS = {
  marta_b:   { pin: '4471', brief: "Scrittrice (F, 25-34, creativa). Viene per il campo di testo: frasi lunghe e personali, riscritture. Se il testo persiste tra visite lo nota e ci costruisce sopra come un diario. Ignora quasi il resto. In lobby abitudinaria (resta sul ramo di sempre)." },
  luca_g:    { pin: '8802', brief: "Tecnico IT curioso ma frettoloso: visite brevi 10-20s, testa le novità in modo sistematico (click, comandi brevi tipo 'help'/'test' nel campo, drag). Se una novità lo incuriosisce resta fino a 40s, altrimenti bounce. In lobby prova volentieri il ramo nuovo." },
  anna55:    { pin: '1955', brief: "Poco tecnologica (F, 55-64). Se l'app le risponde in modo chiaro esplora con calma, click lenti. Se qualcosa la confonde: rage click e uscita. In lobby sceglie il rosso (le è familiare)." },
  piero_k:   { pin: '7231', brief: "Manager frettolosissimo: bounce sotto i 15s. Solo se qualcosa cattura l'attenzione nei primi 5 secondi resta fino a 30s. In lobby clicca la prima card che vede." },
  giada_z:   { pin: '2006', brief: "Studentessa 18-24, l'utente più fedele: sessioni 40-70s, gioca con tutto, soprattutto drag e novità visive/ludiche. Scrive messaggi brevi informali. Premia le novità giocose. In lobby prova sempre il ramo nuovo." },
  tom_tom:   { pin: '3141', brief: "Dottorando riflessivo: osserva a lungo prima di agire, poi scrive testi lunghi e analitici nel campo. Sessioni 50-75s. Le gimmick lo lasciano freddo. In lobby abitudinario." },
  silvia_m:  { pin: '6640', brief: "Essenziale (sanità, 35-44): 20-30s, poche azioni mirate, una parola nel campo, dà una chance alle novità senza entusiasmo. In lobby abitudinaria." },
  roberto_v: { pin: '1948', brief: "65+, lento, desktop-first: doppi click, pause lunghe (8-15s), una parola digitata lentamente. Se l'interfaccia si complica si perde: click a vuoto e uscita anticipata. In lobby sceglie il rosso." },
  fede_nc:   { pin: '9345', brief: "Artista (18-24): usa quasi solo l'elemento trascinabile o ciò che di visivo/manipolabile trova, disegna traiettorie. Ignora testo e bottoni. In lobby segue l'istinto estetico (alterna i rami)." },
  chiara_p:  { pin: '5872', brief: "Scettica osservatrice: quasi passiva, 1-2 click in tutto, lunghi silenzi. Si sblocca solo davanti a qualcosa di davvero utile o intrigante. In lobby indecisa, sceglie a caso." },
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
  '- App Next.js GIA in esecuzione su ' + BASE + ' (dev server con hot reload). Non avviarla, fermarla o riavviarla mai.',
  '- VIETATO: leggere o modificare i sorgenti del progetto (' + PROJ + '), toccare il database, usare npm. Conosci l\'app SOLO attraverso il browser: e un esperimento di evoluzione automatica e la tua ignoranza del codice e parte del metodo.',
  '- Playwright disponibile: scrivi lo script in ' + SIM + '/run-dayN-gK.mjs (N=giorno, K=tuo gruppo) e lancialo con node. Import:',
  '    import { createRequire } from "node:module"',
  '    const require = createRequire("' + PROJ + '/package.json")',
  '    const { chromium } = require("playwright")',
  '- PROFILI PERSISTENTI: ogni utente ha (o avra) uno storageState in ' + SIM + '/profiles/<nickname>.json. Se il file esiste: browser.newContext({ storageState: path }) — l\'utente ha cookie di sessione valido e il localStorage delle visite precedenti. Se non esiste o la sessione risulta scaduta (si finisce su /invito o /login): context fresco, goto "' + BASE + '/?invite=' + INVITE + '", poi goto "' + BASE + '/login", compila input[name="nickname"] e input[name="pin"], submit. TUTTI gli utenti sono GIA registrati: non registrare mai nessuno.',
  '- FINE di OGNI sessione (obbligatorio): page.goto("about:blank") → waitForTimeout(800) → context.storageState({ path: <path profilo> }) → context.close(). Il goto flusha il beacon di telemetria; lo storageState conserva cookie e localStorage per i giorni successivi.',
  '- Arrivo in app: goto "' + BASE + '/" → con un solo ramo vivo si atterra su /b/<id>; con piu rami compare la LOBBY (titolo "Scegli", una card-bottone per ramo): scegli il ramo secondo la persona.',
  '- L\'APP EVOLVE OGNI NOTTE: la pagina di oggi puo essere diversa da ieri. Prima di scrivere lo script, osserva davvero il DOM di oggi (page.content() o screenshot con un context usa-e-getta) e adatta il comportamento della persona a cio che trovi: premia con piu engagement le novita che servono alla persona, punisci con disinteresse o uscita cio che la confonde. Se la pagina e rotta (errore, pagina bianca): e un dato — la persona si frustra e se ne va; non tentare MAI di aggiustare nulla.',
  '- Ritmo umano: pause 400-2500ms tra azioni, digitazione 60-150ms/carattere. Sessioni tra 8 e 50 secondi (i bounce anche meno). L\'intera esecuzione deve stare sotto ~4 minuti: piu sessioni dello stesso utente vanno in sequenza riusando il profilo.',
].join('\n')

function interactionPrompt(day, entries, groupIdx) {
  const userLines = entries.map(e => {
    const p = PERSONAS[e.u]
    return '- ' + e.u + ' (PIN ' + p.pin + ') — ' + e.s + (e.s > 1 ? ' sessioni' : ' sessione') + '. Persona: ' + p.brief + (e.note ? ' OGGI: ' + e.note : '')
  }).join('\n')
  return 'Simuli utenti umani reali (giorno ' + day + ' di ' + DAYS + ' di questa corsa; tempo compresso) su un\'app locale che evolve guidata dalla telemetria comportamentale.\n\n' + RECIPE +
    '\n\nUTENTI DI OGGI (gruppo ' + groupIdx + ', eseguili in sequenza, ciascuno con il numero di sessioni indicato):\n' + userLines +
    '\n\nOUTPUT finale (max 8 righe, italiano): per ogni utente — cosa ha trovato oggi, cosa ha fatto, reazione (soddisfatto/indifferente/frustrato), eventuali errori dell\'app visti.'
}

function digestPrompt(runDay) {
  return 'Sei il digest notturno + agente di evoluzione dell\'esperimento experiment_loop (giorno ' + runDay + ' di ' + DAYS + ' di questa corsa; tempo compresso). Usa Bash con sqlite3 e la lettura dei file. NON modificare NESSUN file tranne lo stato indicato al punto 4. NON toccare il codice dei rami: oggi proponi soltanto.\n\n' +
  'AMBIENTE:\n' +
  '- DB kernel (sqlite): ' + DB + ' (tabelle: users, sessions, events, branches, generations).\n' +
  '- Stato simulazione: ' + SIM + '/state.json → { day, lastDigestTs, branchLastActive }. Il GIORNO ASSOLUTO di oggi = state.day + 1 (il contatore sopravvive tra le corse: usalo per tutto, non il giorno di corsa). Finestra di oggi = eventi con created_at > lastDigestTs.\n' +
  '- Codice dei rami (leggibile): ' + PROJ + '/app/b/<id>/. Registro: ' + LINEAGE + '/<id>/gen-<n>/changelog.md — leggi il piu recente per il confronto con la generazione precedente.\n' +
  '- ESCLUDI SEMPRE l\'utente con nickname hc_probe (sonda di health check) da ogni statistica.\n' +
  '- Eventi: type in (pageview, click, input, scroll, heartbeat, error). Per input la lunghezza e json_extract(meta, \'$.len\') e il testo NON e mai disponibile (privacy: solo lunghezze). text dei click = etichetta UI. path distingue pagine kernel (/, /register, /login, /lobby) dalle pagine ramo (/b/<id>): per l\'uso degli elementi conta SOLO path = /b/<id>. Statistiche lobby su path=/lobby.\n' +
  '- Sessioni attive del giorno = session_id distinti con eventi nella finestra (cookie persistente: una riga di sessione puo vivere piu giorni). Durata: max(client_ts)-min(client_ts) nella finestra per session_id; heartbeat = 15s di permanenza ciascuno.\n\n' +
  'COMPITI in ordine:\n' +
  '1. Per OGNI ramo con branches.status=alive calcola il digest della finestra: sessioni attive e utenti distinti; uso per elemento (click per selettore; input: volume e len max per utente); permanenza e heartbeat; errori JS (type=error: riporta i testi, sono oro); frustrazione (>=5 click stesso selettore in <5s, sessioni <15s); segmentazione demografica dei segnali principali (join users su age_band/profession); se >1 ramo vivo: distribuzione delle scelte in lobby (fitness macro); confronto con la generazione precedente (elementi nuovi usati o ignorati, engagement su/giu); GENI PREMIATI: elenca gli elementi con engagement dominante o in crescita, o con reazioni testuali positive, in almeno 2 delle ultime notti (consulta i changelog recenti del lineage, non solo l\'ultimo).\n' +
  '2. Soglia per ramo: sessioni attive >= 3 E utenti distinti >= 2 → il ramo evolve stanotte; sotto soglia salta il turno (changelog=null, proposal=null).\n' +
  '3. Per ogni ramo sopra soglia, leggi il codice ATTUALE del ramo e scrivi la proposta di evoluzione rispettando la COSTITUZIONE: modifichi solo la cartella del ramo; niente dark pattern ingannevoli (sedurre si, ingannare no); niente contenuti dannosi o raccolta dati oltre il kernel; NESSUNA nuova dipendenza npm (vanilla o vendored); pagina <3s; comprensibile senza istruzioni; changelog onesto (cosa ho osservato / cosa cambio / perche); fork solo motivato da divergenza osservata nei dati. Vincoli ambiente: il DB Turso del ramo NON e disponibile → persistenza solo client-side (localStorage); non aggiungere tracking (la telemetria e gia iniettata dal kernel). La proposta DEVE contenere il contenuto COMPLETO di ogni file nuovo o modificato (blocchi di codice preceduti dal path esatto) piu l\'elenco esplicito di eventuali file da eliminare: un altro agente la applichera ALLA LETTERA senza interpretare. PRIORITA della notte: (a) se i dati mostrano frustrazione o errori reali, correggerli viene prima di tutto; (b) altrimenti, se il digest ha identificato un GENE PREMIATO da almeno 2 notti, l\'AMPLIFICAZIONE e il default di stanotte: proponi una mutazione piccola e reversibile che approfondisce quel gene — estenderlo, dargli piu spazio, rimuovere un suo limite che gli utenti raggiungono — massimo un gene amplificato per notte, mai un redesign; (c) "Nessuna modifica" resta una scelta legittima, ma solo se il changelog giustifica esplicitamente perche NESSUN gene premiato merita un\'amplificazione stanotte. Se osservi divergenza comportamentale REALE tra segmenti puoi chiedere il fork (forkRequested=true con motivazione); il fork duplica il ramo cosi com\'e.\n' +
  '4. Aggiorna ' + SIM + '/state.json: day = state.day + 1 (giorno assoluto); lastDigestTs = timestamp ms di adesso (dopo aver letto gli eventi); branchLastActive[id] = giorno assoluto per ogni ramo con sessioni>0 oggi, conservando i valori esistenti degli altri.\n' +
  '5. archiveRecommended: rami vivi con (giorno assoluto - branchLastActive[id]) >= 7.\n\n' +
  'OUTPUT secondo lo schema: day (il giorno ASSOLUTO); aliveBranches (rami vivi ora); archiveRecommended; branches[] con {id, sessions, users, meetsThreshold, digest (markdown compatto), changelog, proposal, forkRequested, forkMotivation}; summary (2 righe).'
}

function applyPrompt(absDay, b, forkColor) {
  const forkStep = forkColor
    ? '- FORK APPROVATO dalla pipeline (slot libero): DOPO aver applicato la proposta, cp -R ' + PROJ + '/app/b/' + b.id + ' ' + PROJ + '/app/b/' + forkColor + ' ; poi nel DB: INSERT INTO branches (id,status,parent_id,born_generation,current_generation,created_at) VALUES (\'' + forkColor + '\',\'alive\',\'' + b.id + '\',<N+1>,<N+1>,<ms adesso>); INSERT INTO generations (branch_id,number,model,changelog,status,created_at) VALUES (\'' + forkColor + '\',<N+1>,\'claude-sonnet-5\',\'fork da ' + b.id + ' alla generazione <N+1>. Motivo: ' + String(b.forkMotivation || '').replace(/'/g, ' ') + '\',\'alive\',<ms>); crea anche ' + LINEAGE + '/' + forkColor + '/gen-<N+1>/ con changelog.md e snapshot/. Imposta forkedTo="' + forkColor + '".'
    : '- Nessun fork da eseguire (imposta forkedTo=null).'
  return 'Sei la pipeline deterministica di applicazione dell\'esperimento experiment_loop (giorno virtuale ' + absDay + '). Applica ALLA LETTERA la proposta di evoluzione al ramo ' + b.id + ': sei il braccio, non la mente — niente modifiche di tua iniziativa. Poi esegui i gate e registra la generazione.\n\n' +
  'AMBIENTE: progetto ' + PROJ + ' (Next.js dev server GIA attivo su ' + BASE + ' con hot reload: NON riavviarlo, NON buildare). DB sqlite: ' + DB + '. Registro: ' + LINEAGE + '. Playwright: import via createRequire("' + PROJ + '/package.json"). Utente sonda: nickname hc_probe, PIN 9999 — se il profilo ' + SIM + '/profiles/hc_probe.json non esiste, registralo via browser (' + BASE + '/?invite=' + INVITE + ' → form di /register: sex=altro, ageBand=25-34, education=altro, profession=altro, consenso spuntato) e salva lo storageState in quel path; altrimenti riusa il profilo.\n\n' +
  'La generazione attuale N del ramo la leggi dal DB: sqlite3 ' + DB + ' "SELECT current_generation FROM branches WHERE id=\'' + b.id + '\';" — la nuova sara N+1.\n\n' +
  'PASSI:\n' +
  '1. Backup: cp -R ' + PROJ + '/app/b/' + b.id + ' ' + SIM + '/backup-day' + absDay + '-' + b.id + '\n' +
  '2. Applica la proposta: scrivi i file ESATTAMENTE come nei blocchi di codice, solo dentro ' + PROJ + '/app/b/' + b.id + '/; elimina solo i file che la proposta dichiara esplicitamente da eliminare. VIETATO toccare qualsiasi path fuori da app/b/' + b.id + '/ e ' + LINEAGE + '/: se la proposta lo richiedesse, non farlo e segnalalo in note. Se la proposta dichiara "nessuna modifica al codice", salta i passi 2-3 e il ripristino: esegui solo health check, registro e DB (la generazione avanza comunque).\n' +
  '3. Gate 1 — type check e unit test: cd ' + PROJ + ' && npx tsc --noEmit && npm test (exit 0 obbligatorio per entrambi: una mutazione che rompe i test unitari del kernel o del ramo viene scartata).\n' +
  '4. Gate 2 — health check: mkdir -p ' + LINEAGE + '/' + b.id + '/gen-<N+1> ; con Playwright (profilo hc_probe) apri ' + BASE + '/b/' + b.id + ': la pagina deve renderizzare contenuto reale e non produrre pageerror; salva screenshot full page in ' + LINEAGE + '/' + b.id + '/gen-<N+1>/screenshot.png.\n' +
  '5. Se un gate fallisce: ripristina il backup (rm -rf della cartella ramo + cp -R dal backup), verifica che npx tsc --noEmit && npm test torni pulito, NON aggiornare il DB, scrivi ' + LINEAGE + '/' + b.id + '/gen-<N+1>-scartata.md con il motivo, e rispondi con applied=false e gateFailure=<motivo conciso>.\n' +
  '6. Se i gate passano: scrivi in ' + LINEAGE + '/' + b.id + '/gen-<N+1>/ i file digest.md (il digest sotto), changelog.md (il changelog sotto + riga finale "giorno virtuale ' + absDay + ', modello claude-sonnet-5") e snapshot/ (copia dei file del ramo). Poi DB: UPDATE branches SET current_generation=<N+1> WHERE id=\'' + b.id + '\'; INSERT INTO generations (branch_id, number, model, changelog, metrics_json, screenshot_path, status, created_at) VALUES (\'' + b.id + '\', <N+1>, \'claude-sonnet-5\', <changelog come stringa>, \'{"sessions":' + b.sessions + ',"users":' + b.users + '}\', <path screenshot>, \'alive\', <ms adesso>).\n' +
  forkStep + '\n\n' +
  'PROPOSTA DA APPLICARE:\n' + b.proposal + '\n\n' +
  'CHANGELOG:\n' + b.changelog + '\n\n' +
  'DIGEST DI RIFERIMENTO:\n' + b.digest + '\n\n' +
  'OUTPUT secondo schema: {applied, newGeneration, gateFailure, forkedTo, note (max 3 righe)}.'
}

const DIGEST_SCHEMA = {
  type: 'object',
  required: ['day', 'aliveBranches', 'archiveRecommended', 'branches', 'summary'],
  properties: {
    day: { type: 'integer' },
    aliveBranches: { type: 'array', items: { type: 'string' } },
    archiveRecommended: { type: 'array', items: { type: 'string' } },
    branches: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'sessions', 'users', 'meetsThreshold', 'digest', 'changelog', 'proposal', 'forkRequested', 'forkMotivation'],
        properties: {
          id: { type: 'string' },
          sessions: { type: 'integer' },
          users: { type: 'integer' },
          meetsThreshold: { type: 'boolean' },
          digest: { type: 'string' },
          changelog: { type: ['string', 'null'] },
          proposal: { type: ['string', 'null'] },
          forkRequested: { type: 'boolean' },
          forkMotivation: { type: ['string', 'null'] },
        },
      },
    },
    summary: { type: 'string' },
  },
}

const APPLY_SCHEMA = {
  type: 'object',
  required: ['applied', 'newGeneration', 'gateFailure', 'forkedTo', 'note'],
  properties: {
    applied: { type: 'boolean' },
    newGeneration: { type: ['integer', 'null'] },
    gateFailure: { type: ['string', 'null'] },
    forkedTo: { type: ['string', 'null'] },
    note: { type: 'string' },
  },
}

const timeline = []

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

  if (MODE === 'solo-utenti') { timeline.push({ day, action: 'solo-interazioni', utenti: roster.length }); continue }

  const dig = await agent(digestPrompt(day), { label: 'g' + day + ':digest+proposta', phase: ph, model: 'sonnet', effort: 'high', schema: DIGEST_SCHEMA })
  if (!dig) { log('Giorno ' + day + ': digest fallito, giorno saltato'); timeline.push({ day, action: 'digest-fallito' }); continue }

  for (const bid of (dig.archiveRecommended || [])) {
    await agent('Lifecycle deterministico (giorno virtuale ' + dig.day + '): il ramo ' + bid + ' non ha sessioni da 7 giorni virtuali → archivialo. Esegui: sqlite3 ' + DB + ' "UPDATE branches SET status=\'archived\', archived_at=<ms adesso> WHERE id=\'' + bid + '\';" e scrivi ' + LINEAGE + '/' + bid + '/ARCHIVIATO.md (giorno e motivo). Non toccare nient\'altro. Rispondi: fatto.', { label: 'g' + day + ':archivia-' + bid, phase: ph, model: 'sonnet', effort: 'low' })
    log('Giorno ' + day + ': ramo ' + bid + ' archiviato (7 giorni senza sessioni)')
    timeline.push({ day: dig.day, branch: bid, action: 'archiviato' })
  }

  const aliveIds = (dig.aliveBranches || []).filter(id => !(dig.archiveRecommended || []).includes(id))

  for (const b of (dig.branches || [])) {
    if (!b.meetsThreshold || !b.proposal) {
      log('Giorno ' + day + ': ' + b.id + ' sotto soglia (' + b.sessions + ' sessioni / ' + b.users + ' utenti) — salta il turno')
      timeline.push({ day: dig.day, branch: b.id, action: 'salta', sessions: b.sessions, users: b.users })
      continue
    }
    const freeColors = COLOR_POOL.filter(c => !aliveIds.includes(c))
    const forkColor = (b.forkRequested && aliveIds.length < 4 && freeColors.length > 0) ? freeColors[0] : null
    const res = await agent(applyPrompt(dig.day, b, forkColor), { label: 'g' + day + ':evolvi-' + b.id, phase: ph, model: 'sonnet', schema: APPLY_SCHEMA })
    if (!res) { timeline.push({ day: dig.day, branch: b.id, action: 'apply-fallito' }); continue }
    if (res.applied) {
      log('Giorno ' + day + ': ' + b.id + ' → generazione ' + res.newGeneration + (res.forkedTo ? ' + fork in ' + res.forkedTo : ''))
      if (res.forkedTo) aliveIds.push(res.forkedTo)
      timeline.push({ day: dig.day, branch: b.id, action: 'gen ' + res.newGeneration, forkedTo: res.forkedTo, sessions: b.sessions, users: b.users })
    } else {
      log('Giorno ' + day + ': ' + b.id + ' generazione SCARTATA al gate: ' + res.gateFailure)
      timeline.push({ day: dig.day, branch: b.id, action: 'scartata', motivo: res.gateFailure })
    }
  }
}

return { mode: MODE, giorniSimulati: DAYS, timeline }
