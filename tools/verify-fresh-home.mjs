#!/usr/bin/env node
/**
 * Fresh-home install verification.
 *
 * Builds a throwaway DSH home, installs this plugin into one profile exactly the
 * way a tarball install lays it out (package plus the locked Host dependencies), and
 * then exercises the enable/disable path at the manifest level:
 *
 *   1. install  → every published runtime file is present and byte-identical, the
 *                 profile dependency and bundle list are set;
 *   2. disable  → dropping the bundle row makes the verifier report it, which is
 *                 the same manifest-driven switch DSH reads;
 *   3. re-enable → the checks pass again.
 *
 * What this cannot cover: rendering inside the GUI, clicking a card, reopening a
 * session and paging history — those need a running Host with a browser. The
 * script prints that limit rather than implying coverage.
 *
 * Usage: node tools/verify-fresh-home.mjs [--keep]
 */
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { verifyInstall } from './verify-install.mjs'
import { publishedFiles } from './lib/published-files.mjs'

const root = resolve(import.meta.dirname, '..')
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const NAME = manifest.name
const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'))
const hostDependencies = Object.entries(lock.packages)
  .filter(([relative, entry]) => relative.startsWith('node_modules/') && !entry.dev && !entry.peer)
  .map(([relative]) => relative)

async function installInto(profileDir, files, { withHostDependencies = true } = {}) {
  const target = join(profileDir, 'node_modules', NAME)
  for (const relative of files) {
    const destination = join(target, relative)
    await mkdir(join(destination, '..'), { recursive: true })
    await cp(join(root, relative), destination)
  }
  if (withHostDependencies) {
    for (const relative of hostDependencies) {
      await cp(join(root, relative), join(profileDir, relative), { recursive: true, dereference: true })
    }
  }
  const profileManifest = {
    name: `dsh-profile-${manifest.name}-review`,
    private: true,
    version: '0.0.0',
    dependencies: { [NAME]: `file:node_modules/${NAME}` },
    dsh: { profile: { bundles: [NAME] } },
  }
  await writeFile(join(profileDir, 'package.json'), `${JSON.stringify(profileManifest, null, 2)}\n`, 'utf8')
}

function report(label, result, expectation) {
  const ok = expectation === 'pass' ? result.failures.length === 0 : result.failures.length > 0
  console.log(`\n[${ok ? 'ok' : 'FAIL'}] ${label}`)
  for (const line of result.passes) console.log(`   PASS  ${line}`)
  for (const line of result.failures) console.log(`   FAIL  ${line}`)
  return ok
}

const home = await mkdtemp(join(tmpdir(), 'dsh-a2ui-fresh-home-'))
const profile = 'review'
const profileDir = join(home, 'profiles', profile)
await mkdir(profileDir, { recursive: true })

const files = publishedFiles(root, manifest)
console.log(`fresh DSH home : ${home}`)
console.log(`published files: ${files.length} (from package.json "files")`)

await installInto(profileDir, files)
let failures = 0
const installed = verifyInstall({ dshHome: home, profile })
if (!report('install', installed, 'pass')) failures += 1
const entry = await import(pathToFileURL(join(installed.installedDir, 'index.js')).href)
if (typeof entry.apply !== 'function' || entry.name !== NAME) {
  console.error('[FAIL] installed Host entry did not load the plugin')
  failures += 1
} else console.log('[ok] installed Host entry imports with the locked dependencies')

const withoutDependency = 'missing-host-dependencies'
await installInto(join(home, 'profiles', withoutDependency), files, { withHostDependencies: false })
const missingDependency = verifyInstall({ dshHome: home, profile: withoutDependency })
if (Object.keys(manifest.dependencies ?? {}).length > 0) {
  if (missingDependency.passes.some((pass) => pass.startsWith('installed Host dependency resolves:'))) {
    console.log('[skip] temp directory inherits Host dependencies from a parent; use a temp directory outside the repository for this scenario')
  } else if (!report('missing Host dependencies are detected', missingDependency, 'fail') ||
      !missingDependency.failures.some((failure) => failure.startsWith('installed Host dependency resolves:'))) failures += 1
}

const omitted = 'lib/shared/display-data.js'
const incomplete = 'missing-runtime'
await installInto(join(home, 'profiles', incomplete), files.filter((file) => file !== omitted))
const incompleteResult = verifyInstall({ dshHome: home, profile: incomplete })
const detected = incompleteResult.failures.some((failure) => failure.includes(omitted))
if (!report('a missing transitive runtime module is detected', incompleteResult, 'fail') || !detected) failures += 1

// Disable: the bundle row is what DSH reads to load a bundle.
const manifestPath = join(profileDir, 'package.json')
const profileManifest = JSON.parse(await readFile(manifestPath, 'utf8'))
profileManifest.dsh.profile.bundles = []
await writeFile(manifestPath, `${JSON.stringify(profileManifest, null, 2)}\n`, 'utf8')
if (!report('disable (bundle row removed)', verifyInstall({ dshHome: home, profile }), 'fail')) failures += 1

// Re-enable.
profileManifest.dsh.profile.bundles = [NAME]
await writeFile(manifestPath, `${JSON.stringify(profileManifest, null, 2)}\n`, 'utf8')
if (!report('re-enable', verifyInstall({ dshHome: home, profile }), 'pass')) failures += 1

// A Git checkout may convert newlines, but content changes still fail verification.
const convertedFile = 'locale/en.json'
const convertedPath = join(profileDir, 'node_modules', NAME, convertedFile)
const original = await readFile(convertedPath, 'utf8')
const converted = original.includes('\r\n') ? original.replace(/\r\n/gu, '\n') : original.replace(/\n/gu, '\r\n')
await writeFile(convertedPath, converted)
const convertedResult = verifyInstall({ dshHome: home, profile })
if (!report('a Git newline conversion is accepted', convertedResult, 'pass') ||
    !convertedResult.passes.includes(`same after newline normalization: ${convertedFile}`)) failures += 1
await writeFile(convertedPath, converted.replace(/"([^"]+)"/u, '"changed"'))
const changedResult = verifyInstall({ dshHome: home, profile })
if (!report('changed runtime contents are detected', changedResult, 'fail') ||
    !changedResult.failures.includes(`byte-identical: ${convertedFile}`)) failures += 1
await writeFile(convertedPath, original)

// A version skew must be caught (the checks compare against the repository).
const installedManifestPath = join(profileDir, 'node_modules', NAME, 'package.json')
const installedManifest = JSON.parse(await readFile(installedManifestPath, 'utf8'))
installedManifest.version = '0.0.1-skew'
await writeFile(installedManifestPath, `${JSON.stringify(installedManifest, null, 2)}\n`, 'utf8')
if (!report('version skew is detected', verifyInstall({ dshHome: home, profile }), 'fail')) failures += 1

installedManifest.version = manifest.version
installedManifest.dsh.bundle.patch = './missing.patch.yml'
await writeFile(installedManifestPath, `${JSON.stringify(installedManifest, null, 2)}\n`, 'utf8')
const manifestResult = verifyInstall({ dshHome: home, profile })
if (!report('same-version metadata changes are detected', manifestResult, 'fail') ||
    !manifestResult.failures.includes('package metadata matches source')) failures += 1

console.log('\nNot covered by this harness (needs a running Host + browser):')
console.log('  · rendering a card in the GUI, clicking an action, and the queued user message')
console.log('  · reopening a session and paging history')
if (process.argv.includes('--keep') === false) console.log(`\n(the throwaway home is kept at ${home}; delete it with your file rules if unwanted)`)

if (failures > 0) {
  console.error(`\n${failures} scenario(s) failed.`)
  process.exit(1)
}
console.log('\nAll fresh-home scenarios behaved as expected.')
