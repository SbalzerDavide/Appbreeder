import { describe, it, expect } from 'vitest'
import { ambienteBrowser, ambienteTest } from '@/lib/ciclo/ambiente'

const SEGRETI = {
  TURSO_KERNEL_URL: 'libsql://prod', TURSO_KERNEL_TOKEN: 't', ANTHROPIC_API_KEY: 'k', ANTHROPIC_BASE_URL: 'http://x',
  SONDA_PIN: '4242', INVITE_CODE: 'i', SESSION_SECRET: 's', GITHUB_TOKEN: 'g', ADMIN_TOKEN: 'a', CICLO_PUSH_TOKEN: 'p',
}

describe('ambienteBrowser', () => {
  it('solo PATH, HOME, TMPDIR, LANG, LC_*, DISPLAY, XDG_*; nessun segreto', () => {
    const env = ambienteBrowser({
      PATH: '/bin', HOME: '/h', TMPDIR: '/t', LANG: 'it_IT.UTF-8', LC_ALL: 'C', LC_CTYPE: 'UTF-8', DISPLAY: ':0',
      XDG_RUNTIME_DIR: '/run/user/1', XDG_CONFIG_HOME: '/h/.config',
      ...SEGRETI,
      // fuori elenco
      NODE_OPTIONS: '--x', USER: 'u', GITHUB_REPOSITORY: 'a/b', ACTIONS_RUNTIME_TOKEN: 'r', RUNNER_TEMP: '/r',
      // nell'elenco ma con un nome da segreto
      LC_PASSWORD: 'x', XDG_TOKEN: 'y',
      VUOTA: undefined,
    })
    expect(env).toEqual({
      PATH: '/bin', HOME: '/h', TMPDIR: '/t', LANG: 'it_IT.UTF-8', LC_ALL: 'C', LC_CTYPE: 'UTF-8', DISPLAY: ':0',
      XDG_RUNTIME_DIR: '/run/user/1', XDG_CONFIG_HOME: '/h/.config',
    })
  })

  it('i nomi devono coincidere per intero', () => {
    expect(ambienteBrowser({ MYPATH: 'x', PATH_EXTRA: 'y', HOMEDIR: 'z', LC_: 'w' })).toEqual({})
  })
})

describe('ambienteTest', () => {
  it('toglie i segreti dell\'esecutore e lascia il resto', () => {
    const env = ambienteTest({
      ...SEGRETI, TURSO_ALTRO: 'x', ANTHROPIC_AUTH_TOKEN: 'o',
      PATH: '/bin', HOME: '/h', NODE_ENV: 'test', CI: 'true', RAMI_DIR: '/r', VUOTA: undefined,
    })
    expect(env).toEqual({ PATH: '/bin', HOME: '/h', NODE_ENV: 'test', CI: 'true', RAMI_DIR: '/r' })
  })
})
