# Kernel hardening design

## Obiettivo

Correggere i finding della review relativi ad accesso, attribuzione dei rami,
brute force, consegna della telemetria e test E2E, mantenendo il contratto per cui
qualsiasi applicazione ospitata sotto `/b/<id>` funziona senza integrare componenti,
hook o attributi specifici del kernel.

È esplicitamente fuori scope il finding secondo cui il testo di una voce creata
dall'utente può essere raccolto quando la voce è resa come elemento cliccabile. Il
comportamento di selezione e persistenza del testo degli eventi `click` non cambia.

## Vincoli

- I rami restano cartelle indipendenti sotto `app/b/<id>` e possono avere layout,
  componenti client, server action e route handler propri.
- Autenticazione, scelta del ramo e telemetria non devono richiedere modifiche al
  markup o al codice applicativo di un ramo.
- I token bearer di sessione continuano a essere memorizzati nel database soltanto
  come hash SHA-256.
- Le risposte di login non devono rivelare se un nickname esiste.
- Le modifiche locali già presenti e non correlate restano escluse.

## Accesso su invito

Il cookie di invito non conterrà più un semplice valore booleano. Un modulo
Edge-compatible produrrà e verificherà un token HMAC versionato, firmato con una
chiave derivata da `INVITE_CODE`. Il middleware verificherà la firma prima di
considerare acquisito l'invito.

La server action di registrazione ripeterà la verifica del cookie. In questo modo
la registrazione non dipende esclusivamente dal fatto che una richiesta abbia
attraversato il middleware. Cookie assenti, malformati o con firma errata producono
lo stesso redirect verso `/invito`.

## Sessioni e protezione generica dei rami

Il token scritto nel cookie di sessione sarà un involucro firmato e versionato del
token casuale già usato dal kernel. La firma usa una nuova variabile
`SESSION_SECRET`; l'applicazione rifiuta l'avvio del flusso di autenticazione se il
segreto manca. Il database continua a ricevere esclusivamente l'hash del token
casuale interno, non il cookie firmato.

Il middleware verifica struttura e firma prima di impostare `hasSession`. Questo
impedisce di superare il gate con `exp_sid=x` e protegge in modo trasparente pagine,
server action e route handler sotto `/b/<id>`. La verifica completa sul database
resta affidata a `requireSession`, così un token firmato ma inesistente nel database
non concede accesso alle pagine server protette.

Sul runtime Node, `readSessionCookie` verifica lo stesso involucro e restituisce al
data-access soltanto il token casuale interno. `getSession` mantiene quindi il
contratto attuale: riceve il bearer interno, ne calcola l'hash e interroga il DB.

Un layout server condiviso `app/b/layout.tsx` avvolge tutti i rami. Il middleware
sovrascrive un header interno con l'id ricavato esclusivamente dal path; il layout
usa tale id per verificare sessione, esistenza e stato `alive` del ramo. Nessuna
cartella di ramo deve importare il kernel. Layout aggiuntivi definiti dai rami
restano annidati normalmente sotto quello condiviso.

## Attribuzione di ramo e generazione

Il path catturato dal provider (`/b/<id>/...`) diventa la fonte per attribuire ogni
evento al ramo visitato. La route di ingestione estrae l'id con una funzione pura,
accetta soltanto path locali conformi al contratto e risolve sul database il ramo
`alive` e la sua generazione corrente. Eventi non associabili a un ramo conservano
contesto nullo; non possono ereditare per errore il ramo visitato in precedenza.

Gli eventi vengono raggruppati per coppia ramo/generazione prima dell'inserimento,
così un batch che attraversa una navigazione non viene attribuito in blocco a un
solo ramo. Il layout aggiorna anche il ramo della sessione per mantenere coerenti le
funzioni esistenti, ma la correttezza della telemetria non dipende da tale stato.

## Protezione dal brute force

Lo schema aggiunge una tabella di tentativi di login persistente, indicizzata per
nickname normalizzato. Ogni richiesta consuma atomicamente un tentativo prima della
verifica del PIN, evitando che richieste concorrenti aggirino il limite.

Una finestra consente cinque tentativi ogni quindici minuti. I tentativi successivi
sono rifiutati con lo stesso messaggio usato per credenziali errate. Un login valido
cancella lo stato del nickname. Record scaduti vengono eliminati opportunisticamente
per evitare crescita indefinita. Il limite si applica anche a nickname inesistenti e
la verifica con hash fittizio continua a pareggiare il percorso normale quando il
tentativo è consentito.

Nickname e PIN ricevono inoltre limiti server-side coerenti con il form prima di
qualsiasi operazione costosa.

## Consegna della telemetria

Il flush considera `navigator.sendBeacon` riuscito soltanto quando restituisce
`true`. Se l'API è assente, solleva un'eccezione o restituisce `false`, viene eseguito
un `fetch` POST con `keepalive: true` e `Content-Type: application/json`. L'errore del
fallback viene assorbito perché la telemetria non deve interrompere l'applicazione.

## Test e compatibilità

- Test unitari per firma/verifica di invito e sessione, inclusi token alterati.
- Test del middleware per cookie validi, inventati e malformati.
- Test della server action o del relativo helper per la seconda verifica invito.
- Test database del rate limit, inclusi reset, scadenza e concorrenza.
- Test dell'estrazione del ramo dal path e dell'attribuzione di batch misti.
- Test client per `sendBeacon` riuscito, rifiutato, assente e in errore.
- Il test E2E della privacy viene aggiornato da `main > input` a
  `main > textarea`.
- Un E2E verifica che un cookie inventato non apra un ramo e che una navigazione
  diretta con sessione valida produca eventi attribuiti al ramo del path.

Unit test, type-check, build ed E2E devono passare. La configurazione E2E potrà usare
una porta configurabile per non dipendere dalla disponibilità della porta 3000.

## Configurazione e rollout

`.env.example` e README documentano `SESSION_SECRET`. Lo schema usa
`CREATE TABLE IF NOT EXISTS`, quindi `npm run db:init` applica in modo idempotente la
nuova tabella anche a un database esistente. I cookie di sessione creati prima del
rilascio non hanno firma e vengono invalidati: gli utenti dovranno effettuare
nuovamente il login. I cookie invito precedenti vengono analogamente riacquisiti dal
link di invito.
