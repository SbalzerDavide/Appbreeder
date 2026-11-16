import { istantanea, verifica } from '../lib/ciclo/integrita'

// Uso: npm run ciclo:integrita -- istantanea
//        → { "albero": "<hash>" }   fotografia del working tree prima del digest
//      npm run ciclo:integrita -- verifica <albero>
//        → { "integrita": [...], "ripristinati": [...], "rimossi": [...] }
// La verifica rimette com'era nella fotografia ogni file cambiato fuori da `.ciclo/` (l'agente
// del digest scrive solo lì) e rimuove i file nuovi. Stampa sempre un JSON ed esce con 0; con 1
// per errori d'uso o se git non risponde (senza JSON).

const USO = 'Uso: npm run ciclo:integrita -- istantanea | verifica <albero>'

function main(): number {
  const [comando, albero, ...resto] = process.argv.slice(2)
  if (comando === 'istantanea' && albero === undefined) {
    console.log(JSON.stringify(istantanea(process.cwd())))
    return 0
  }
  if (comando === 'verifica' && albero && /^[0-9a-f]{40,64}$/.test(albero) && resto.length === 0) {
    console.log(JSON.stringify(verifica(process.cwd(), albero)))
    return 0
  }
  console.error(USO)
  return 1
}

try {
  process.exitCode = main()
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
}
