#!/usr/bin/env node
// Launches the patched Orca fully isolated in a sandbox dir. Prints JSON {pid, cdpPort}.
//   node launch-isolated.mjs --app <folder with Orca.exe> --sandbox <dir> [--port 9555] [--exe <alt exe, e.g. electron.exe>] [--extra <arg>]...
// Isolation: --user-data-dir, APPDATA/LOCALAPPDATA/USERPROFILE/HOME/TEMP redirected into <sandbox>/home,
// clean env (no inherited ORCA_*/CLAUDE_*/...), app.getPath('home') shimmed, telemetry off, ORCA_BACKGROUND_LAUNCH=1.
import { spawn } from 'node:child_process'
import { mkdirSync, openSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const argv = process.argv.slice(2)
const get = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d }
const app = resolve(get('app'))
const sb = resolve(get('sandbox'))
const port = get('port', '9555')
const exe = get('exe', join(app, 'Orca.exe'))
const extra = argv.flatMap((a, i) => (a === '--extra' ? [argv[i + 1]] : []))
const home = join(sb, 'home')
for (const d of ['AppData/Roaming', 'AppData/Local', 'tmp', '../userdata', '../logs']) mkdirSync(join(home, d), { recursive: true })

const keep = ['SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATHEXT', 'PATH', 'Path', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)',
  'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432', 'PUBLIC', 'ALLUSERSPROFILE', 'USERNAME',
  'USERDOMAIN', 'COMPUTERNAME', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'PROCESSOR_LEVEL',
  'PROCESSOR_REVISION', 'OS', 'DriverData', 'HOMEDRIVE', 'LANG']
const env = {}
for (const k of keep) if (process.env[k] !== undefined) env[k] = process.env[k]
Object.assign(env, {
  APPDATA: join(home, 'AppData/Roaming'), LOCALAPPDATA: join(home, 'AppData/Local'), USERPROFILE: home, HOME: home,
  HOMEPATH: home.slice(2), TEMP: join(home, 'tmp'), TMP: join(home, 'tmp'),
  ORCA_BACKGROUND_LAUNCH: '1', DO_NOT_TRACK: '1', ORCA_TELEMETRY_DISABLED: '1',
  QA_SANDBOX_HOME: home,
  NODE_OPTIONS: `--require=${join(dirname(fileURLToPath(import.meta.url)), 'qa-home-shim.cjs').split(sep).join('/')}`
})
const log = openSync(join(sb, 'logs', `main-${Date.now()}.log`), 'a')
const child = spawn(exe, [`--user-data-dir=${join(sb, 'userdata')}`, `--remote-debugging-port=${port}`, ...extra], {
  env, stdio: ['ignore', log, log], detached: true, windowsHide: true
})
child.unref()
writeFileSync(join(sb, 'launched.pid'), String(child.pid))
console.log(JSON.stringify({ pid: child.pid, cdpPort: Number(port) }))
