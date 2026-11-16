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
        var corpo = id === undefined ? { dati: dati } : { dati: dati, id: id }
        return chiama(seg(collezione), 'POST', corpo).then(function (r) { return r.documento })
      },
      aggiorna: function (collezione, id, campi) {
        return chiama(seg(collezione) + seg(id), 'PATCH', { campi: campi }).then(function (r) {
          return r.documento
        })
      },
      incrementa: function (collezione, id, campo, delta) {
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
      queue.push(ev)
      if (queue.length >= 20) flush()
    }

    ascolta(document, 'click', function (ev) {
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
      push({ type: 'input', selector: buildSelector(t), text: text, len: len })
    }, true)
    ascolta(g, 'scroll', throttle(function () {
      var depth = Math.round(
        (g.scrollY / Math.max(1, document.body.scrollHeight - g.innerHeight)) * 100
      )
      push({ type: 'scroll', text: String(isFinite(depth) ? depth : 0) })
    }, 1000), { passive: true })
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
      push({ type: 'pageview' })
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
    push({ type: 'pageview' })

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
