// Nomi dei cookie: modulo di sole costanti, SENZA import.
// Il middleware (Edge) importa i nomi solo da qui: così next/headers
// (usato da session-cookie.ts) resta fuori dal grafo Edge.
export const SESSION_COOKIE = 'exp_sid'
export const ADMIN_COOKIE = 'exp_admin'
