import { describe, it, expect } from 'vitest'
import {
  decadi, spinta, prossimaMezzanotte, chiaveGiorno, percento,
  PASSO, LIMITE, EMIVITA_MS,
} from '@/app/b/viola/fisica'

describe('fisica della fune', () => {
  it('decadi dimezza il valore a ogni emivita', () => {
    expect(decadi(80, 0, EMIVITA_MS)).toBeCloseTo(40)
    expect(decadi(80, 0, 2 * EMIVITA_MS)).toBeCloseTo(20)
    expect(decadi(-60, 0, EMIVITA_MS)).toBeCloseTo(-30)
    expect(decadi(0, 0, EMIVITA_MS)).toBe(0)
  })

  it('decadi non cambia il valore se il tempo non avanza', () => {
    expect(decadi(50, 1000, 1000)).toBe(50)
    expect(decadi(50, 2000, 1000)).toBe(50)
  })

  it('spinta somma PASSO nella direzione e clampa a ±LIMITE', () => {
    expect(spinta(0, 1)).toBe(PASSO)
    expect(spinta(0, -1)).toBe(-PASSO)
    expect(spinta(LIMITE - 1, 1)).toBe(LIMITE)
    expect(spinta(-LIMITE, -1)).toBe(-LIMITE)
  })

  it('prossimaMezzanotte è la prima mezzanotte locale strettamente successiva', () => {
    const meta = new Date(2026, 6, 22, 13, 30).getTime()
    const mezzanotte = prossimaMezzanotte(meta)
    const d = new Date(mezzanotte)
    expect([d.getHours(), d.getMinutes(), d.getSeconds()]).toEqual([0, 0, 0])
    expect(mezzanotte).toBeGreaterThan(meta)
    // da una mezzanotte esatta si passa alla mezzanotte del giorno dopo
    expect(prossimaMezzanotte(mezzanotte)).toBeGreaterThan(mezzanotte)
  })

  it('chiaveGiorno usa il giorno locale in formato YYYY-MM-DD', () => {
    const meta = new Date(2026, 6, 22, 13, 30).getTime()
    expect(chiaveGiorno(meta)).toBe('2026-07-22')
    const mezzanotte = prossimaMezzanotte(meta)
    expect(chiaveGiorno(mezzanotte - 1)).toBe('2026-07-22')
  })

  it('percento mappa [-LIMITE, +LIMITE] su [0%, 100%]', () => {
    expect(percento(0)).toBe('50%')
    expect(percento(-LIMITE)).toBe('0%')
    expect(percento(LIMITE)).toBe('100%')
    expect(percento(PASSO)).toBe('52%')
    // valori fuori scala (es. mutazioni future dei limiti) restano sulla traccia
    expect(percento(LIMITE * 2)).toBe('100%')
    expect(percento(-LIMITE * 2)).toBe('0%')
  })
})
