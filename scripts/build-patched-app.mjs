#!/usr/bin/env node
// Rebuilds <app>/resources/app.asar (+ app.asar.unpacked) from the official app with the
// out/{main,preload,renderer} bundles of a patched Orca source checkout.
//
//   node build-patched-app.mjs --repo <orca source repo> --app <extracted app folder, the one with Orca.exe>
//
// Prerequisite: the repo bundle was built (node config/scripts/desktop-build/execution/run-electron-vite-build.mjs).
// Re-runnable: the official files are kept as app.asar.official / app.asar.official.unpacked. If the
// app folder is replaced by a newer official one (app.asar no longer matches what this script
// produced), the new official files become the new baseline automatically.
// Only dependency outside Node: `npx @electron/asar`.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const opt = (name) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? resolve(args[i + 1]) : null
}
const repo = opt('repo')
const app = opt('app')
if (!repo || !app) {
  console.error('usage: node build-patched-app.mjs --repo <repo> --app <app folder with Orca.exe>')
  process.exit(2)
}

const resources = join(app, 'resources')
const asar = join(resources, 'app.asar')
const unpacked = `${asar}.unpacked`
const officialAsar = `${asar}.official`
const officialUnpacked = `${officialAsar}.unpacked`
const stateFile = join(resources, '.javanav-build-state.json')
const work = `${app}.build-tmp`
const stage = join(work, 'stage')
const proj = join(work, 'proj')
const packed = join(work, 'app.asar')

const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
const run = (cmd, argv, opts = {}) => {
  const r = spawnSync(cmd, argv, { stdio: 'inherit', shell: process.platform === 'win32', ...opts })
  if (r.status !== 0) {
    throw new Error(`${cmd} ${argv.join(' ')} -> exit ${r.status}`)
  }
}
const skipJunk = (src) => !src.endsWith('.map') && !/[\\/]\.vite([\\/]|$)/.test(src)
const listFiles = (dir, prefix = '') =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`]
  )

for (const d of ['main', 'preload', 'renderer']) {
  if (!existsSync(join(repo, 'out', d))) {
    throw new Error(`${join(repo, 'out', d)} missing: build the repo bundle first`)
  }
}
if (!existsSync(join(repo, 'out', 'renderer', '.vite', 'manifest.json'))) {
  throw new Error('out/renderer/.vite/manifest.json missing (needed to project the web client list)')
}

// 1. Keep the official files as baseline.
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {}
if (!existsSync(officialAsar) || sha(asar) !== state.patchedSha) {
  if (existsSync(officialAsar) && sha(asar) === sha(officialAsar)) {
    // already official, baseline up to date
  } else if (existsSync(asar) && sha(asar) !== state.patchedSha) {
    console.log('new official app.asar detected: refreshing baseline')
    rmSync(officialAsar, { force: true })
    rmSync(officialUnpacked, { recursive: true, force: true })
    cpSync(asar, officialAsar)
    cpSync(unpacked, officialUnpacked, { recursive: true })
  }
}
if (!existsSync(officialAsar) || !existsSync(officialUnpacked)) {
  throw new Error('official baseline missing (app.asar.official[.unpacked])')
}

// 2. Extract official and swap the bundles. Own extractor instead of `asar extract`: since ~1.4.3xx
// the official header lists thousands of unpacked files the installer doesn't ship (dead modules,
// test fixtures), and the CLI aborts on them. Missing ones are skipped, as the official app does.
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })
const extractAsar = (archive, unpackedDir, dest) => {
  const buf = readFileSync(archive)
  const headerSize = buf.readUInt32LE(4)
  const header = JSON.parse(buf.toString('utf8', 16, 16 + buf.readUInt32LE(12)))
  const base = 8 + headerSize
  let skipped = 0
  const walk = (node, rel) => {
    for (const [name, entry] of Object.entries(node.files)) {
      const r = rel ? `${rel}/${name}` : name
      if (entry.files) {
        mkdirSync(join(dest, r), { recursive: true })
        walk(entry, r)
      } else if (entry.link) {
        throw new Error(`symlink in asar not supported: ${r}`)
      } else if (entry.unpacked) {
        if (existsSync(join(unpackedDir, r))) cpSync(join(unpackedDir, r), join(dest, r))
        else skipped++
      } else {
        const start = base + Number(entry.offset)
        writeFileSync(join(dest, r), buf.subarray(start, start + entry.size))
      }
    }
  }
  mkdirSync(dest, { recursive: true })
  walk(header, '')
  if (skipped) console.log(`asar extract: ${skipped} unpacked files listed but not shipped, skipped`)
}
extractAsar(officialAsar, officialUnpacked, stage)
const pkg = JSON.parse(readFileSync(join(stage, 'package.json'), 'utf8'))
if (pkg.main !== './out/main/index.js') {
  throw new Error(`unexpected official package.json main: ${pkg.main}`)
}
for (const d of ['main', 'preload', 'renderer']) {
  rmSync(join(stage, 'out', d), { recursive: true, force: true })
  cpSync(join(repo, 'out', d), join(stage, 'out', d), { recursive: true, filter: skipJunk })
}

// 3. Regenerate renderer/.orca-web-client-files.json with the repo's own projection script, run
// on a scratch copy so the repo's out/ stays untouched.
mkdirSync(join(proj, 'out'), { recursive: true })
cpSync(join(repo, 'out', 'renderer'), join(proj, 'out', 'renderer'), { recursive: true })
run('node', [`"${join(repo, 'config/scripts/development/web-client/project-renderer-web-client.mjs')}"`], {
  cwd: proj
})
cpSync(
  join(proj, 'out', 'renderer', '.orca-web-client-files.json'),
  join(stage, 'out', 'renderer', '.orca-web-client-files.json')
)

// 4. Pack with the same asarUnpack set as config/electron-builder.config.cjs. electron-builder's
// patterns are relative to the app root; the asar CLI matches absolute paths, hence the `**/`.
const builderConfig = readFileSync(join(repo, 'config', 'electron-builder.config.cjs'), 'utf8')
const block = builderConfig.match(/asarUnpack:\s*\[([\s\S]*?)\n\s*\],/)
if (!block) {
  throw new Error('asarUnpack not found in electron-builder.config.cjs')
}
let patterns = [...block[1].replace(/^\s*\/\/.*$/gm, '').matchAll(/'([^']+)'/g)]
  .map((m) => m[1])
  .filter((p) => !p.startsWith('!'))
// minimatch skips dotfiles under `**`; the official build unpacks this one.
patterns.push('out/renderer/.orca-web-client-files.json')
run('npx', [
  '--yes',
  '@electron/asar',
  'pack',
  `"${stage}"`,
  `"${packed}"`,
  '--unpack',
  `"**/{${patterns.join(',')}}"`
])

// 5. Sanity: same unpacked layout as the official one (ignoring hashed chunk/asset names).
const volatile = /^out\/(main\/chunks|renderer\/assets)\//
const shape = (dir) => new Set(listFiles(dir).filter((f) => !volatile.test(f)))
const want = shape(officialUnpacked)
const got = shape(`${packed}.unpacked`)
const missing = [...want].filter((f) => !got.has(f))
const extra = [...got].filter((f) => !want.has(f))
console.log(`unpacked files: official=${want.size} patched=${got.size} missing=${missing.length} extra=${extra.length}`)
if (missing.length || extra.length) {
  console.log('missing:', missing.slice(0, 15), '\nextra:', extra.slice(0, 15))
  throw new Error('unpacked layout differs from the official one')
}

// 6. Install.
rmSync(asar, { force: true })
rmSync(unpacked, { recursive: true, force: true })
cpSync(packed, asar)
cpSync(`${packed}.unpacked`, unpacked, { recursive: true })
writeFileSync(stateFile, JSON.stringify({ patchedSha: sha(asar), builtAt: new Date().toISOString() }))
rmSync(work, { recursive: true, force: true })
console.log(`patched ${asar} (${(statSync(asar).size / 1048576).toFixed(1)} MiB), base version ${pkg.version}`)
