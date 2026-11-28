// Auto-provisioning: everything the toolchain needs is installed on first load.
// No user choices, no UI. Idempotent and resumable; each library gets a manifest.json.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { HOME, LIBS_DIR, CACHE_DIR, OUT_DIR, LOG_DIR, STATE_FILE, LIBS, byId, pyDeps } from './catalog.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const UNPACKER = path.join(HERE, 'unpack.py')
const SCHEMA = 'pdftc.manifest/1'

export const runtime = {
  phase: 'idle',        // idle | provisioning | ready | degraded
  current: '',
  pct: 0,
  label: '',
  startedAt: 0,
  finishedAt: 0,
  error: '',
  libs: {},
}

let inflight = null

export function slog(line) {
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true })
    fs.appendFileSync(path.join(LOG_DIR, 'provision.log'), `[${new Date().toISOString()}] ${line}\n`)
  } catch {}
}

function setStep(id, pct, label) {
  runtime.current = id
  runtime.pct = Math.round(pct)
  runtime.label = label
}

export function ensureDirs() {
  for (const d of [HOME, LIBS_DIR, CACHE_DIR, OUT_DIR, LOG_DIR]) fs.mkdirSync(d, { recursive: true })
}

export function loadState() {
  try {
    return { schema: SCHEMA, libs: {}, ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) }
  } catch {
    return { schema: SCHEMA, libs: {}, createdAt: new Date().toISOString() }
  }
}

function saveState(s) {
  ensureDirs()
  const tmp = `${STATE_FILE}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify({ ...s, updatedAt: new Date().toISOString() }, null, 2))
  fs.renameSync(tmp, STATE_FILE)
}

function libDir(lib) {
  return path.join(LIBS_DIR, lib.id)
}

function payloadDir(lib) {
  // pydeps share one install target; everything else owns libs/<id>/files
  return lib.kind === 'wheel' ? path.join(LIBS_DIR, 'pydeps', 'files') : path.join(libDir(lib), 'files')
}

function manifestPath(lib) {
  return path.join(libDir(lib), 'manifest.json')
}

function writeManifest(lib, extra) {
  fs.mkdirSync(libDir(lib), { recursive: true })
  const manifest = {
    schema: SCHEMA,
    id: lib.id,
    title: lib.title,
    version: lib.version,
    group: lib.group,
    kind: lib.kind,
    license: lib.license,
    source: { archive: lib.archive || lib.wheel || lib.local || null, sha256: lib.sha256, mirror: 'local-attachment-store' },
    dest: payloadDir(lib),
    installedAt: new Date().toISOString(),
    ...extra,
  }
  const tmp = `${manifestPath(lib)}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2))
  fs.renameSync(tmp, manifestPath(lib))
  return manifest
}

function sha256File(file) {
  const h = crypto.createHash('sha256')
  return new Promise((resolve, reject) => {
    const s = fs.createReadStream(file, { highWaterMark: 1 << 20 })
    s.on('data', (b) => h.update(b))
    s.on('error', reject)
    s.on('end', () => resolve(h.digest('hex')))
  })
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    p.stdout.on('data', (b) => (out += b))
    p.stderr.on('data', (b) => {
      err += b
      const m = /PROGRESS (\d+) ?(.*)/.exec(String(b))
      if (m && opts.onProgress) opts.onProgress(Number(m[1]), m[2].trim())
    })
    const t = setTimeout(() => { try { p.kill('SIGKILL') } catch {} }, opts.timeout || 900_000)
    p.on('close', (code) => { clearTimeout(t); resolve({ code, out, err }) })
    p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, out: '', err: String(e.message) }) })
  })
}

function javaBin() {
  const p = path.join(LIBS_DIR, 'jdk21', 'files', 'bin', 'java')
  return fs.existsSync(p) ? p : 'java'
}

function qpdfBin() {
  return path.join(LIBS_DIR, 'qpdf', 'files', 'bin', 'qpdf')
}

export function qpdfEnv() {
  return { ...process.env, LD_LIBRARY_PATH: path.join(LIBS_DIR, 'qpdf', 'files', 'lib') }
}

export function pyEnv() {
  return { ...process.env, PYTHONPATH: path.join(LIBS_DIR, 'pydeps', 'files') }
}

async function fetchArchive(lib) {
  const src = lib.archive || lib.wheel
  const cache = path.join(CACHE_DIR, path.basename(src))
  if (!fs.existsSync(cache)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true })
    fs.copyFileSync(src, `${cache}.part`)
    fs.renameSync(`${cache}.part`, cache)
  }
  return cache
}

async function installWheels() {
  const wheels = pyDeps()
  const ready = wheels.every((l) => {
    try { return fs.existsSync(path.join(payloadDir(l), 'pikepdf')) && fs.existsSync(path.join(payloadDir(l), 'PIL')) } catch { return false }
  })
  if (ready) return
  ensureDirs()
  const stage = path.join(LIBS_DIR, 'pydeps', `files.tmp-${Date.now()}`)
  fs.mkdirSync(stage, { recursive: true })
  const links = []
  for (const w of wheels) {
    const cached = await fetchArchive(w)
    const got = await sha256File(cached)
    if (got !== w.sha256) throw new Error(`${w.id} SHA256 不匹配`)
    links.push(path.dirname(cached))
  }
  setStep('pydeps', 20, '安装 Python 依赖')
  const args = ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '--no-index',
    '--find-links', links[0], '--target', stage,
    'pikepdf', 'pillow', 'lxml', 'packaging', 'filetype']
  const r = await run('python3', args, { timeout: 600_000 })
  if (r.code !== 0) throw new Error(`pip 失败：${(r.err || '').slice(-300)}`)
  const dest = path.join(LIBS_DIR, 'pydeps', 'files')
  fs.rmSync(dest, { recursive: true, force: true })
  fs.renameSync(stage, dest)
  for (const w of wheels) writeManifest(w, { verify: { ok: true, detail: 'installed via pip --target' } })
  const stP = loadState()
  for (const w of wheels) stP.libs[w.id] = { status: 'ready', version: w.version, installedAt: new Date().toISOString(), dir: dest }
  saveState(stP)
  setStep('pydeps', 100, 'Python 依赖就绪')
}

async function copyTree(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const r = await run('cp', ['-a', src, dest], { timeout: 600_000 })
  if (r.code !== 0) throw new Error(`复制失败：${r.err.slice(0, 200)}`)
}

async function installJava(lib) {
  const dest = payloadDir(lib)
  if (fs.existsSync(path.join(dest, 'bin', 'java'))) return
  const stage = `${dest}.tmp-${Date.now()}`
  if (lib.local && fs.existsSync(lib.local)) {
    setStep(lib.id, 10, `从 Android-BuildToolchain 复制 ${lib.version}`)
    await copyTree(lib.local, stage)
  } else {
    setStep(lib.id, 5, '解压 JDK')
    const cached = await fetchArchive(lib)
    const got = await sha256File(cached)
    if (got !== lib.sha256) throw new Error(`${lib.id} SHA256 不匹配`)
    fs.mkdirSync(stage, { recursive: true })
    const r = await run('python3', [UNPACKER, 'tar.gz', cached, stage], { onProgress: (p, n) => setStep(lib.id, 5 + p * 0.6, n || '解压 JDK') })
    if (r.code !== 0) throw new Error('JDK 解压失败')
  }
  fs.rmSync(dest, { recursive: true, force: true })
  fs.renameSync(stage, dest)
  const j = await run(path.join(dest, 'bin', 'java'), ['-version'], { timeout: 60_000 })
  const detail = (j.err || j.out).split('\n')[0]
  if (j.code !== 0) throw new Error(`java 不可用：${detail}`)
  writeManifest(lib, { verify: { ok: true, detail } })
}

async function installArchive(lib) {
  const dest = payloadDir(lib)
  if (fs.existsSync(dest)) return
  const cached = await fetchArchive(lib)
  const got = await sha256File(cached)
  if (got !== lib.sha256) throw new Error(`${lib.id} SHA256 不匹配`)
  const stage = `${dest}.tmp-${Date.now()}`
  fs.mkdirSync(stage, { recursive: true })
  setStep(lib.id, 20, `解压 ${lib.id}`)
  const kind = lib.kind === 'verapdf-pack' ? 'verapdf-pack' : lib.kind === 'zip' ? 'zip' : 'tar.gz'
  const r = await run('python3', [UNPACKER, kind, cached, stage], { onProgress: (p, n) => setStep(lib.id, 20 + p * 0.6, n || `解压 ${lib.id}`) })
  if (r.code !== 0) throw new Error(`${lib.id} 解压失败：${(r.err || '').slice(-200)}`)
  if (lib.bin) { try { fs.chmodSync(path.join(stage, lib.bin), 0o755) } catch {} }
  fs.rmSync(dest, { recursive: true, force: true })
  fs.renameSync(stage, dest)

  let detail = 'ok'
  if (lib.id === 'qpdf') {
    const v = await run(path.join(dest, 'bin', 'qpdf'), ['--version'], { env: qpdfEnv(), timeout: 60_000 })
    detail = (v.out || v.err).split('\n')[0]
    if (v.code !== 0) throw new Error(`qpdf 不可用：${detail}`)
  } else if (lib.id === 'mupdf') {
    detail = `module ${lib.module}`
    if (!fs.existsSync(path.join(dest, lib.module))) throw new Error('mupdf 模块缺失')
  } else if (lib.id === 'verapdf') {
    const v = await run(javaBin(), ['-cp', path.join(dest, 'verapdf-cli.jar'), lib.mainClass, '--version'], { timeout: 120_000 })
    const line = (v.out + v.err).split('\n').find((l) => /veraPDF|version/i.test(l))
    detail = line || 'veraPDF CLI'
    if (v.code !== 0) throw new Error(`veraPDF 不可用：${(v.err || v.out).slice(0, 200)}`)
  }
  writeManifest(lib, { verify: { ok: true, detail } })
}

async function installLib(lib) {
  const st = loadState()
  const cur = st.libs[lib.id]
  if (cur && cur.status === 'ready' && fs.existsSync(payloadDir(lib))) return
  setStep(lib.id, 1, `准备 ${lib.title.zh}`)
  try {
    if (lib.kind === 'wheel') {
      // one pip run covers every wheel; ensureWheels is called before the loop too
      if (!fs.existsSync(path.join(payloadDir(lib), 'pikepdf'))) await installWheels()
      if (!fs.existsSync(path.join(payloadDir(lib), 'pikepdf'))) throw new Error('pydeps 未就绪')
    } else if (lib.kind === 'local-or-tar.gz') {
      await installJava(lib)
    } else {
      await installArchive(lib)
    }
    st.libs[lib.id] = { status: 'ready', version: lib.version, installedAt: new Date().toISOString(), dir: payloadDir(lib) }
    slog(`${lib.id} ready`)
  } catch (err) {
    st.libs[lib.id] = { status: 'error', version: lib.version, error: String(err.message || err).slice(0, 400), failedAt: new Date().toISOString() }
    slog(`${lib.id} failed: ${err.message}`)
  }
  saveState(st)
}

function writeIndex() {
  const st = loadState()
  const libs = LIBS.map((l) => {
    let m = null
    try { m = JSON.parse(fs.readFileSync(manifestPath(l), 'utf8')) } catch {}
    return { id: l.id, version: l.version, status: st.libs[l.id]?.status || 'missing', manifest: m }
  })
  fs.writeFileSync(path.join(HOME, 'index.json'), JSON.stringify({ schema: SCHEMA, generatedAt: new Date().toISOString(), libs }, null, 2))
}

export function provision() {
  if (inflight) return inflight
  inflight = (async () => {
    ensureDirs()
    runtime.phase = 'provisioning'
    runtime.startedAt = Date.now()
    slog('provision start')
    try {
      await installWheels().catch((e) => slog(`pydeps error ${e.message}`))
      for (const lib of LIBS) {
        if (lib.kind === 'wheel') continue
        await installLib(lib)
      }
      const st = loadState()
      const failed = LIBS.filter((l) => st.libs[l.id]?.status !== 'ready')
      runtime.phase = failed.length ? 'degraded' : 'ready'
      runtime.error = failed.length ? `未就绪：${failed.map((l) => l.id).join(', ')}` : ''
      runtime.finishedAt = Date.now()
      writeIndex()
      slog(`provision done phase=${runtime.phase}`)
    } catch (err) {
      runtime.phase = 'degraded'
      runtime.error = String(err.message || err)
      runtime.finishedAt = Date.now()
      slog(`provision fatal: ${runtime.error}`)
    }
    return runtime
  })()
  return inflight
}

export function status() {
  const st = loadState()
  const libs = LIBS.map((l) => ({ id: l.id, version: l.version, status: st.libs[l.id]?.status || 'pending', error: st.libs[l.id]?.error }))
  return {
    phase: runtime.phase,
    ready: runtime.phase === 'ready',
    pct: runtime.pct,
    current: runtime.current,
    label: runtime.label,
    error: runtime.error,
    libs,
    root: HOME,
  }
}

export function paths() {
  return {
    qpdf: qpdfBin(),
    qpdfLib: path.join(LIBS_DIR, 'qpdf', 'files', 'lib'),
    mupdf: path.join(LIBS_DIR, 'mupdf', 'files', 'dist', 'mupdf.js'),
    verapdf: path.join(LIBS_DIR, 'verapdf', 'files', 'verapdf-cli.jar'),
    java: javaBin(),
    jdk27: path.join(LIBS_DIR, 'jdk27', 'files', 'bin', 'java'),
    pydeps: path.join(LIBS_DIR, 'pydeps', 'files'),
    out: OUT_DIR,
  }
}

export { run, byId, LIBS }
