# Accesso pubblico senza invito

**Data:** 2026-07-24

## Obiettivo

Rimuovere completamente la gestione dell'accesso solo su invito. Un visitatore
senza sessione deve poter aprire direttamente la registrazione; chi possiede già
un account deve poter usare il login senza acquisire prima un invito.

## Ambito

La modifica comprende:

- rendere pubbliche `/register` e `/login`;
- reindirizzare a `/register` le pagine applicative richieste senza una sessione
  valida;
- rimuovere query parameter, cookie firmato, moduli, pagina e configurazione
  dedicati all'invito;
- rimuovere la seconda verifica dell'invito dalla server action di registrazione;
- aggiornare documentazione, test end-to-end e workflow locali che oggi
  costruiscono URL con il codice d'invito.

Restano invariati:

- autenticazione con nickname e PIN;
- firma, validazione e scadenza delle sessioni;
- validazione dei dati demografici e consenso in registrazione;
- rate limit del login;
- protezione separata dell'area admin tramite `ADMIN_TOKEN`;
- schema e contenuto dei database.

## Routing e middleware

L'area admin mantiene la precedenza e le regole esistenti: token valido in query,
cookie admin valido oppure risposta `401`.

Per le altre pagine, il resolver applica queste regole:

1. `/register` e `/login` sono sempre accessibili;
2. il vecchio percorso `/invito` reindirizza a `/register`, così eventuali link
   salvati non terminano in una pagina mancante;
3. una sessione valida permette l'accesso alle normali pagine applicative;
4. in assenza di una sessione valida, ogni altra pagina reindirizza a
   `/register`.

Dal contesto del resolver spariscono stato del cookie d'invito e query parameter
`invite`. Dalle decisioni sparisce l'azione che creava il cookie d'invito. Il
middleware non firma, verifica o scrive più dati relativi all'invito.

## Flussi

### Nuovo partecipante

1. Il visitatore apre `/` o una pagina di ramo.
2. Il middleware non trova una sessione valida e lo manda a `/register`.
3. La registrazione valida campi e consenso, crea utente e sessione e torna a
   `/`.
4. Il routing autenticato prosegue verso il ramo vivo o la lobby secondo le
   regole esistenti.

### Partecipante esistente

1. Il visitatore apre direttamente `/login`.
2. Il login mantiene il comportamento corrente e crea una sessione valida.
3. Il partecipante prosegue verso il ramo o la lobby.

### Sessione assente o non valida

Un cookie di sessione inventato, alterato o scaduto non concede accesso e porta a
`/register`. Questa modifica cambia solo la destinazione rispetto a `/invito`,
non il livello di protezione.

## Rimozioni

Saranno eliminati i moduli dedicati al codice e al cookie d'invito e la pagina
`/invito`. `INVITE_CODE` sarà tolto da `.env.example`, configurazione Playwright
e documentazione attiva.

I workflow di simulazione non richiederanno più `inviteCode`: per utenti senza
sessione apriranno `/login`, mentre la sonda non ancora registrata aprirà
`/register`. Gli artefatti storici in `docs/superpowers` e negli archivi lineage
non saranno riscritti, perché descrivono correttamente lo stato del progetto nel
momento in cui furono prodotti.

## Errori e compatibilità

- Gli errori di validazione della registrazione restano su
  `/register?err=...`.
- Gli errori di login restano su `/login?err=...`.
- Se non esistono rami vivi, la home autenticata reindirizza alla lobby, che
  mostra naturalmente una lista vuota senza reintrodurre dipendenze
  dall'invito.
- I cookie d'invito già presenti diventano inerti e possono scadere
  naturalmente: non occorre cancellarli lato server.
- Non è richiesta alcuna migrazione del database.

## Verifica

I test unitari del resolver copriranno:

- accesso pubblico a registrazione e login;
- redirect delle pagine protette a `/register` senza sessione;
- accesso alle pagine applicative con sessione;
- redirect compatibile da `/invito` a `/register`;
- invariabilità della protezione admin.

I test end-to-end copriranno:

- apertura di `/` senza invito e arrivo su `/register`;
- rifiuto di un cookie di sessione inventato;
- registrazione diretta e arrivo alla lobby;
- accesso diretto al login;
- contratti esistenti di ramo e telemetria senza query `invite`.

La verifica finale eseguirà test unitari, type-check e suite end-to-end.
