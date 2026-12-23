// Cliente unico (script classico, nessuna dipendenza) per pagine del kernel e semi HTML:
// telemetria + oggetto `ramo`. La telemetria registra TUTTO (testo digitato incluso);
// unica eccezione: input[type=password].
;(function (g) {
  'use strict'

  var INTERACTIVE_SELECTOR = 'button, a, label, summary, [role="button"]'
  // Invio periodico: gli eventi in coda partono entro FLUSH_MS anche senza 20 eventi né
  // pagehide (le schede mobili uccise in background non emettono pagehide).
  var FLUSH_MS = 5000
  var MAX_CLICK_TEXT = 120
  var MAX_INPUT_TEXT = 2000

  function clickText(el) {
    var target = el.closest(INTERACTIVE_SELECTOR) || el
    var text = (target.textContent || '').replace(/\s+/g, ' ').trim().slice(0, MAX_CLICK_TEXT)
    return text || undefined
  }

  function isProtectedInput(el) {
    return el instanceof HTMLInputElement && el.type === 'password'
  }

  function isEditable(el) {
    if (el.isContentEditable) return true
    var attr = el.getAttribute('contenteditable')
    return attr === '' || attr === 'true' || attr === 'plaintext-only'
  }

  function inputText(el) {
    var value =
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
        ? el.value
        : isEditable(el)
          ? el.textContent || ''
          : ''
    return value.slice(0, MAX_INPUT_TEXT)
  }

  function buildSelector(el) {
    var parts = []
    var node = el
    var depth = 0
    while (node && depth < 5 && node.tagName.toLowerCase() !== 'body') {
      if (node.id) {
        parts.unshift('#' + node.id)
        break
      }
      var tag = node.tagName.toLowerCase()
      var parent = node.parentElement
      if (parent) {
        var cur = node
        var sameTag = Array.prototype.filter.call(parent.children, function (c) {
          return c.tagName === cur.tagName
        })
        if (sameTag.length > 1) parts.unshift(tag + ':nth-of-type(' + (sameTag.indexOf(node) + 1) + ')')
        else parts.unshift(tag)
      } else {
        parts.unshift(tag)
      }
      node = parent
      depth++
    }
    return parts.join(' > ')
  }

  function throttle(fn, ms) {
    var last = 0
    var timer = null
    return function () {
      var args = arguments
      var now = Date.now()
      var remaining = ms - (now - last)
      if (remaining <= 0) {
        last = now
        fn.apply(null, args)
      } else if (!timer) {
        timer = setTimeout(function () {
          last = Date.now()
          timer = null
          fn.apply(null, args)
        }, remaining)
      }
    }
  }

  function deliverTelemetry(payload, endpoint) {
    endpoint = endpoint || '/api/telemetry'
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        var blob = new Blob([payload], { type: 'application/json' })
        if (navigator.sendBeacon(endpoint, blob)) return
      }
    } catch (e) {
      // il fallback fetch copre anche sendBeacon difettosi
    }
    try {
      var p = fetch(endpoint, {
        method: 'POST',
        body: payload,
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
      })
      if (p && p.catch) p.catch(function () {})
    } catch (e) {}
  }

  // --- uso: visita e dispositivo ------------------------------------------------

  var SOGLIA_DRAG_PX = 10
  var ATTESA_CANCEL_MS = 150 // dopo un pointercancel: il tempo perché arrivi lo scroll di un pan
  var CONTROLLO_INVIO_MS = 300 // dopo un click o Invio: il tempo di svuotare il campo
  var INVIO_SALVATO_MS = 3000 // una scrittura con ramo.* entro questo tempo dall'ultima digitazione
  var PAUSA_MS = 8000 // senza azioni per almeno questo tempo: un'esitazione

  // Avvisata da ramo.crea/aggiorna/incrementa (l'oggetto ramo è del kernel): una scrittura della
  // pagina subito dopo una digitazione è l'invio di quel campo. Null senza telemetria avviata.
  var alScrivere = null
  function segnalaScrittura() { if (alScrivere) alScrivere() }

  function idVisita() {
    var b = []
    try {
      var a = new Uint8Array(6)
      g.crypto.getRandomValues(a)
      for (var i = 0; i < a.length; i++) b.push(a[i])
    } catch (e) {
      for (var j = 0; j < 6; j++) b.push(Math.floor(Math.random() * 256))
    }
    return b.map(function (x) { return (x < 16 ? '0' : '') + x.toString(16) }).join('')
  }

  // Lo schermo della visita: finestra disegnata (w, h), larghezza dello schermo (sw) e touch.
  function schermo() {
    var touch = false
    try { touch = !!(g.matchMedia && g.matchMedia('(pointer: coarse)').matches) } catch (e) {}
    var sw = g.screen && g.screen.width
    return { w: Math.trunc(g.innerWidth || 0), h: Math.trunc(g.innerHeight || 0), sw: Math.trunc(sw || 0), touch: touch }
  }

  // --- oggetto ramo ---------------------------------------------------------

  function creaOggettoRamo(config, fetchImpl) {
    var doFetch = fetchImpl || function () { return g.fetch.apply(g, arguments) }
    var base = '/api/ramo/' + encodeURIComponent(config.ramo)
    var prefisso = 'ramo:' + config.ramo + ':'

    function chiama(percorso, metodo, corpo, accettaNonTrovato) {
      var init = { method: metodo }
      if (corpo !== undefined) {
        init.headers = { 'Content-Type': 'application/json' }
        init.body = JSON.stringify(corpo)
      }
      return doFetch(base + percorso, init).then(function (res) {
        return res.json().catch(function () { return {} }).then(function (json) {
          if (res.ok) return json
          if (!json || typeof json !== 'object') json = {}
          if (accettaNonTrovato && res.status === 404 && json.errore === 'non_trovato') return null
          // Codice sempre definito: quello del kernel (anche 429 troppe_richieste) o http_<stato>
          // per risposte senza corpo JSON (5xx, 405 di piattaforma...).
          var codice = (typeof json.errore === 'string' && json.errore) || 'http_' + res.status
          var err = new Error(codice)
          err.codice = codice
          err.status = res.status
          throw err
        })
      })
    }
    function seg(s) { return '/' + encodeURIComponent(s) }

    return {
      elenca: function (collezione, opzioni) {
        var qs = []
        var o = opzioni || {}
        ;['limite', 'ordine', 'dopo'].forEach(function (k) {
          if (o[k] !== undefined && o[k] !== null) qs.push(k + '=' + encodeURIComponent(o[k]))
        })
        return chiama(seg(collezione) + (qs.length ? '?' + qs.join('&') : ''), 'GET').then(function (r) {
          return r.documenti
        })
      },
      leggi: function (collezione, id) {
        return chiama(seg(collezione) + seg(id), 'GET', undefined, true).then(function (r) {
          return r ? r.documento : null
        })
      },
      crea: function (collezione, dati, id) {
        segnalaScrittura()
        var corpo = id === undefined ? { dati: dati } : { dati: dati, id: id }
        return chiama(seg(collezione), 'POST', corpo).then(function (r) { return r.documento })
      },
      aggiorna: function (collezione, id, campi) {
        segnalaScrittura()
        return chiama(seg(collezione) + seg(id), 'PATCH', { campi: campi }).then(function (r) {
          return r.documento
        })
      },
      incrementa: function (collezione, id, campo, delta) {
        segnalaScrittura()
        return chiama(seg(collezione) + seg(id) + '/incrementa', 'POST', {
          campo: campo,
          delta: delta === undefined ? 1 : delta,
        }).then(function (r) { return r.documento })
      },
      io: function () { return config.io },
      locale: {
        get: function (chiave) {
          try {
            var v = g.localStorage.getItem(prefisso + chiave)
            return v === null ? null : JSON.parse(v)
          } catch (e) { return null }
        },
        set: function (chiave, valore) {
          try { g.localStorage.setItem(prefisso + chiave, JSON.stringify(valore)) } catch (e) {}
        },
        remove: function (chiave) {
          try { g.localStorage.removeItem(prefisso + chiave) } catch (e) {}
        },
      },
    }
  }

  // --- avvio ----------------------------------------------------------------

  var fermaTutto = null

  function avviaTelemetria() {
    var queue = []
    var seq = 0 // contatore monotono per page-load, insieme a t ricostruisce l'ordine reale
    var visita = idVisita() // una per caricamento della pagina: tutti gli eventi la portano in meta.v
    var saltaClick = false // il click che chiude un trascinamento non è un click
    var gesti = {} // pointerId → { x, y, x2, y2, t, el, scorso }
    var disfa = []
    function ascolta(target, tipo, fn, opz) {
      target.addEventListener(tipo, fn, opz)
      disfa.push(function () { target.removeEventListener(tipo, fn, opz) })
    }

    function flush() {
      if (queue.length === 0) return
      var payload = JSON.stringify({ events: queue })
      queue = []
      deliverTelemetry(payload)
    }
    function push(e) {
      var ev = {}
      for (var k in e) ev[k] = e[k]
      ev.path = g.location.pathname
      ev.t = Date.now()
      ev.seq = seq++
      ev.meta = ev.meta || {}
      ev.meta.v = visita
      queue.push(ev)
      if (queue.length >= 20) flush()
    }

    ascolta(document, 'click', function (ev) {
      if (saltaClick) { saltaClick = false; return }
      var t = ev.target
      if (!t || !t.closest) return
      var text = clickText(t)
      var e = { type: 'click', selector: buildSelector(t), x: Math.trunc(ev.clientX), y: Math.trunc(ev.clientY) }
      if (text) e.text = text
      push(e)
    }, true)
    ascolta(document, 'input', function (ev) {
      var t = ev.target
      if (!t || !t.getAttribute || isProtectedInput(t)) return
      var text = inputText(t)
      var len = t.value && typeof t.value.length === 'number' ? t.value.length : text.length
      var sel = buildSelector(t)
      push({ type: 'input', selector: sel, text: text, len: len })
      // Bozza aperta finché non viene inviata; un campo cancellato a mano chiude la bozza senza invio.
      // Una bozza già inviata continua (un seme che salva a ogni tasto) se dall'ultima digitazione
      // non c'è stato un click o Invio e non sono passati INVIO_SALVATO_MS: altrimenti se ne apre una nuova.
      var ora = Date.now()
      var prima = bozze[sel]
      if (len === 0) delete bozze[sel]
      else if (prima && prima.inviata && !prima.azioneDopo && ora - prima.t <= INVIO_SALVATO_MS) { prima.len = len; prima.t = ora }
      else bozze[sel] = { len: len, t: ora, inviata: false, azioneDopo: false }
    }, true)

    // Invio dei campi: svuotati dalla pagina dopo un click o Invio, o salvati con ramo.*.
    var bozze = {} // selettore → { len, t, inviata, azioneDopo }
    function invia(sel, come) {
      push({ type: 'invio', selector: sel, meta: { len: bozze[sel].len, come: come } })
      bozze[sel].inviata = true
    }
    var timerInvio = null
    function controllaSvuotati() {
      for (var b in bozze) bozze[b].azioneDopo = true
      if (timerInvio) clearTimeout(timerInvio)
      timerInvio = setTimeout(function () {
        timerInvio = null
        for (var sel in bozze) {
          if (bozze[sel].inviata) continue
          var el = null
          try { el = document.querySelector(sel) } catch (e) {}
          if (el && typeof el.value === 'string' && el.value === '') invia(sel, 'svuotato')
        }
      }, CONTROLLO_INVIO_MS)
    }
    disfa.push(function () { if (timerInvio) clearTimeout(timerInvio); timerInvio = null })
    ascolta(document, 'click', controllaSvuotati, true)
    ascolta(document, 'keydown', function (ev) { if (ev.key === 'Enter') controllaSvuotati() }, true)
    alScrivere = function () {
      var ora = Date.now()
      for (var sel in bozze) if (!bozze[sel].inviata && ora - bozze[sel].t <= INVIO_SALVATO_MS) invia(sel, 'salvato')
    }
    disfa.push(function () { alScrivere = null })

    // Esitazioni: nessuna azione (pointerdown, tasti, scroll, rotella, dragstart) per almeno
    // PAUSA_MS con la pagina visibile. Il movimento del mouse non conta: sul telefono non esiste.
    var ultimaAzione = Date.now()
    function azione(ev) {
      var ora = Date.now()
      if (ora - ultimaAzione >= PAUSA_MS) {
        var t = ev.target && ev.target.nodeType === 1 ? ev.target : document.body
        push({ type: 'pausa', selector: buildSelector(t), meta: { ms: ora - ultimaAzione } })
      }
      ultimaAzione = ora
    }
    ;['pointerdown', 'keydown', 'wheel', 'dragstart'].forEach(function (tipo) {
      ascolta(document, tipo, azione, { capture: true, passive: true })
    })
    ascolta(g, 'scroll', azione, { capture: true, passive: true })
    ascolta(document, 'visibilitychange', function () { if (!document.hidden) ultimaAzione = Date.now() })
    ascolta(g, 'scroll', throttle(function () {
      var depth = Math.round(
        (g.scrollY / Math.max(1, document.body.scrollHeight - g.innerHeight)) * 100
      )
      push({ type: 'scroll', text: String(isFinite(depth) ? depth : 0) })
    }, 1000), { passive: true })
    // Trascinamenti: dal pointerdown alla fine dello stesso puntatore (pointerup o pointercancel),
    // o un trascinamento HTML nativo. Il movimento aggiorna solo l'ultima posizione: nessun evento.
    function chiudiDrag(gesto, x2, y2) {
      if (!gesto || gesto.scorso || !gesto.sel) return false
      if (Math.sqrt((x2 - gesto.x) * (x2 - gesto.x) + (y2 - gesto.y) * (y2 - gesto.y)) < SOGLIA_DRAG_PX) return false
      push({ type: 'drag', selector: gesto.sel, x: Math.trunc(gesto.x), y: Math.trunc(gesto.y),
        meta: { x2: Math.trunc(x2), y2: Math.trunc(y2), ms: Date.now() - gesto.t } })
      return true
    }
    function nuovoGesto(ev) {
      // Il selettore si prende all'inizio: un seme può ridisegnare o spostare l'elemento durante il gesto.
      var el = ev.target && ev.target.nodeType === 1 ? ev.target : null
      return { x: ev.clientX, y: ev.clientY, x2: ev.clientX, y2: ev.clientY, t: Date.now(), sel: el ? buildSelector(el) : null, scorso: false }
    }
    ascolta(document, 'pointerdown', function (ev) {
      saltaClick = false
      gesti[ev.pointerId] = nuovoGesto(ev)
    }, true)
    ascolta(document, 'pointermove', function (ev) {
      var gesto = gesti[ev.pointerId]
      if (gesto) { gesto.x2 = ev.clientX; gesto.y2 = ev.clientY }
    }, true)
    // Sul telefono un pan della pagina chiude il puntatore con pointercancel e lo scroll arriva un
    // attimo dopo: la decisione su un gesto cancellato aspetta ATTESA_CANCEL_MS.
    var cancellati = []
    var timerCancel = null
    function fineGesto(ev) {
      var gesto = gesti[ev.pointerId]
      delete gesti[ev.pointerId]
      if (!gesto || gesto.nativo) return
      if (ev.type === 'pointercancel') {
        cancellati.push(gesto)
        if (!timerCancel) timerCancel = setTimeout(function () {
          timerCancel = null
          var l = cancellati
          cancellati = []
          for (var i = 0; i < l.length; i++) chiudiDrag(l[i], l[i].x2, l[i].y2)
        }, ATTESA_CANCEL_MS)
        return
      }
      if (chiudiDrag(gesto, ev.clientX, ev.clientY)) saltaClick = true
    }
    disfa.push(function () { if (timerCancel) clearTimeout(timerCancel); timerCancel = null; cancellati = [] })
    ascolta(document, 'pointerup', fineGesto, true)
    ascolta(document, 'pointercancel', fineGesto, true)
    var nativo = null
    ascolta(document, 'dragstart', function (ev) {
      // Il trascinamento nativo chiude il puntatore con pointercancel: lo conta solo dragend.
      for (var k in gesti) gesti[k].nativo = true
      nativo = nuovoGesto(ev)
    }, true)
    ascolta(document, 'dragend', function (ev) {
      if (nativo && chiudiDrag(nativo, ev.clientX, ev.clientY)) saltaClick = true
      nativo = null
    }, true)
    ascolta(g, 'scroll', function () {
      for (var k in gesti) gesti[k].scorso = true
      for (var i = 0; i < cancellati.length; i++) cancellati[i].scorso = true
      if (nativo) nativo.scorso = true
    }, { passive: true, capture: true })
    ascolta(g, 'error', function (ev) {
      push({ type: 'error', text: ev.message ? String(ev.message).slice(0, 120) : undefined })
    })
    var heartbeat = setInterval(function () { push({ type: 'heartbeat' }) }, 15000)
    var invioPeriodico = setInterval(flush, FLUSH_MS)
    ascolta(document, 'visibilitychange', function () { if (document.hidden) flush() })
    ascolta(g, 'pagehide', flush)

    // pageview: al caricamento e quando cambia il pathname (history API, popstate)
    var ultimoPath = g.location.pathname
    var pageview = function () {
      if (g.location.pathname === ultimoPath) return
      ultimoPath = g.location.pathname
      push({ type: 'pageview', meta: schermo() })
    }
    ;['pushState', 'replaceState'].forEach(function (m) {
      var orig = g.history[m]
      g.history[m] = function () {
        var r = orig.apply(this, arguments)
        pageview()
        return r
      }
      disfa.push(function () { g.history[m] = orig })
    })
    ascolta(g, 'popstate', pageview)
    // Il kernel carica questo script in testa, prima del <meta name="viewport"> del seme: durante il
    // caricamento il telefono disegna largo 980 px. Lo schermo si misura quando il documento è letto.
    if (document.readyState === 'loading') {
      ascolta(document, 'DOMContentLoaded', function () { push({ type: 'pageview', meta: schermo() }) })
    } else {
      push({ type: 'pageview', meta: schermo() })
    }

    return function () {
      clearInterval(heartbeat)
      clearInterval(invioPeriodico)
      disfa.forEach(function (f) { f() })
      flush()
    }
  }

  function avvia() {
    if (fermaTutto) return
    fermaTutto = avviaTelemetria()
    if (g.__ESPERIMENTO) g.ramo = creaOggettoRamo(g.__ESPERIMENTO)
  }

  // Solo per i test: smonta listener e wrapper installati da avvia().
  function ferma() {
    if (fermaTutto) fermaTutto()
    fermaTutto = null
  }

  g.Esperimento = {
    buildSelector: buildSelector,
    clickText: clickText,
    inputText: inputText,
    isProtectedInput: isProtectedInput,
    throttle: throttle,
    deliverTelemetry: deliverTelemetry,
    creaOggettoRamo: creaOggettoRamo,
    avvia: avvia,
    ferma: ferma,
  }

  if (!g.__ESPERIMENTO_NO_AVVIO) avvia()
})(globalThis)
