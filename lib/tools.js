// Agent-facing tools. Everything is registered once; each call waits for provisioning.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { provision, status, paths, run, qpdfEnv, pyEnv } from './provision.js'

let mupdfMod = null
let mupdfLoading = null

async function mupdf() {
  if (mupdfMod) return mupdfMod
  if (!mupdfLoading) {
    mupdfLoading = (async () => {
      const p = paths().mupdf
      if (!fs.existsSync(p)) throw new Error('MuPDF 尚未安装完成')
      mupdfMod = await import(pathToFileURL(p).href)
      return mupdfMod
    })()
  }
  return mupdfLoading
}

async function ready() {
  const s = status()
  if (s.phase === 'ready') return s
  await provision()
  return status()
}

function py(args, opts = {}) {
  return run('python3', [path.join(path.dirname(new URL(import.meta.url).pathname), 'pdfops.py'), ...args], {
    env: pyEnv(), timeout: opts.timeout || 180_000,
  })
}

function text(value) {
  return [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }]
}

function parsePages(spec, count) {
  if (!spec) return Array.from({ length: count }, (_, i) => i)
  const out = []
  for (const part of String(spec).split(',')) {
    const p = part.trim()
    if (!p) continue
    if (p.includes('-')) {
      const [a, b] = p.split('-')
      for (let i = Number(a) - 1; i < Number(b); i++) out.push(i)
    } else out.push(Number(p) - 1)
  }
  return out.filter((i) => i >= 0 && i < count)
}

const outSchema = (extra = {}) => ({
  type: 'object',
  additionalProperties: true,
  properties: { ok: { type: 'boolean' }, ...extra },
})

export function registerTools(ctx) {
  const reg = []

  reg.push(ctx.tools.register({
    name: 'pdf_info',
    description: 'Inspect a PDF: spec version (PDF 1.x or 2.0), page count, encryption, metadata, XMP/PDF-A markers, attachments, page sizes.',
    parameters: {
      type: 'object',
      required: ['path'],
      properties: {
        path: { type: 'string', description: 'Absolute path to the PDF file.' },
        password: { type: 'string', description: 'Password for encrypted files.' },
      },
      additionalProperties: false,
    },
    output: { schema: outSchema(), render: (a, v) => text(v) },
    timeoutMs: 300_000,
    isConcurrencySafe: () => true,
    async execute(args) {
      await ready()
      const r = await run('python3', [path.join(path.dirname(new URL(import.meta.url).pathname), 'pdfops.py'), 'info', args.path, ...(args.password ? ['--password', args.password] : [])], { env: pyEnv(), timeout: 120_000 })
      try { return JSON.parse(r.out || '{}') } catch { return { ok: false, error: (r.err || r.out).slice(0, 400) } }
    },
  }))

  reg.push(ctx.tools.register({
    name: 'pdf_text',
    description: 'Extract text from a PDF (PDF 1.x and 2.0 supported). Returns per-page text with page markers.',
    parameters: {
      type: 'object',
      required: ['path'],
      properties: {
        path: { type: 'string' },
        pages: { type: 'string', description: 'Page selection like "1,3-5"; default all.' },
        maxChars: { type: 'number', description: 'Cap the returned characters; default 40000.' },
      },
      additionalProperties: false,
    },
    output: { schema: outSchema(), render: (a, v) => text(v) },
    timeoutMs: 300_000,
    isConcurrencySafe: () => true,
    async execute(args) {
      await ready()
      const m = await mupdf()
      const buf = fs.readFileSync(args.path)
      const doc = m.Document.openDocument(buf, 'application/pdf')
      const count = doc.countPages()
      const idx = parsePages(args.pages, count)
      const cap = args.maxChars || 40_000
      let textOut = ''
      const pages = []
      for (const i of idx) {
        const t = doc.loadPage(i).toStructuredText('preserve-whitespace').asText()
        pages.push({ page: i + 1, chars: t.length })
        if (textOut.length < cap) textOut += `\n=== page ${i + 1} ===\n${t}`
      }
      return { ok: true, pages: count, selected: idx.length, stats: pages, text: textOut.slice(0, cap) }
    },
  }))

  reg.push(ctx.tools.register({
    name: 'pdf_render',
    description: 'Render PDF pages to PNG images (works for old and new PDF versions). Returns absolute output paths.',
    parameters: {
      type: 'object',
      required: ['path'],
      properties: {
        path: { type: 'string' },
        pages: { type: 'string', description: 'Page selection like "1,3-5"; default page 1.' },
        dpi: { type: 'number', description: 'Raster DPI, 72-300; default 150.' },
      },
      additionalProperties: false,
    },
    output: { schema: outSchema(), render: (a, v) => text(v) },
    timeoutMs: 300_000,
    isConcurrencySafe: () => true,
    async execute(args) {
      await ready()
      const m = await mupdf()
      const buf = fs.readFileSync(args.path)
      const doc = m.Document.openDocument(buf, 'application/pdf')
      const count = doc.countPages()
      const idx = args.pages ? parsePages(args.pages, count) : [0]
      const scale = Math.min(300, Math.max(72, args.dpi || 150)) / 72
      const base = path.basename(args.path).replace(/\.pdf$/i, '')
      const dir = paths().out
      fs.mkdirSync(dir, { recursive: true })
      const made = []
      for (const i of idx) {
        const page = doc.loadPage(i)
        const pix = page.toPixmap(m.Matrix.scale(scale, scale), m.ColorSpace.DeviceRGB, false)
        const png = pix.asPNG()
        const file = path.join(dir, `${base}-p${i + 1}.png`)
        fs.writeFileSync(file, png)
        made.push({ page: i + 1, path: file, bytes: png.length, width: pix.getWidth(), height: pix.getHeight() })
      }
      return { ok: true, pages: count, files: made }
    },
  }))

  reg.push(ctx.tools.register({
    name: 'pdf_transform',
    description: 'qpdf-backed structural operations: repair a damaged file, linearize for web, compress streams, decrypt, or encrypt (AES-256).',
    parameters: {
      type: 'object',
      required: ['path', 'action'],
      properties: {
        path: { type: 'string' },
        action: { type: 'string', enum: ['repair', 'linearize', 'compress', 'decrypt', 'encrypt'] },
        out: { type: 'string', description: 'Output path; defaults next to the input with a suffix.' },
        password: { type: 'string', description: 'Input password (decrypt).' },
        userPassword: { type: 'string', description: 'New user password (encrypt).' },
        ownerPassword: { type: 'string', description: 'New owner password (encrypt).' },
      },
      additionalProperties: false,
    },
    output: { schema: outSchema(), render: (a, v) => text(v) },
    timeoutMs: 600_000,
    async execute(args) {
      await ready()
      const qpdf = paths().qpdf
      const inFile = path.resolve(args.path)
      const out = path.resolve(args.out || inFile.replace(/\.pdf$/i, `-${args.action}.pdf`))
      let r
      if (args.action === 'repair') {
        fs.copyFileSync(inFile, out)
        r = await run(qpdf, ['--replace-input'], { env: qpdfEnv(), timeout: 300_000 })
        if (r.code !== 0) { try { fs.copyFileSync(inFile, out) } catch {} }
      } else if (args.action === 'linearize') {
        r = await run(qpdf, ['--linearize', inFile, out], { env: qpdfEnv(), timeout: 300_000 })
      } else if (args.action === 'compress') {
        r = await run(qpdf, ['--object-streams=generate', '--compress-streams=y', '--recompress-flate', inFile, out], { env: qpdfEnv(), timeout: 300_000 })
      } else if (args.action === 'decrypt') {
        r = await run(qpdf, ['--decrypt', ...(args.password ? [`--password=${args.password}`] : []), inFile, out], { env: qpdfEnv(), timeout: 300_000 })
      } else {
        const user = args.userPassword || ''
        const owner = args.ownerPassword || user
        r = await run(qpdf, ['--encrypt', user, owner, '256', '--', inFile, out], { env: qpdfEnv(), timeout: 300_000 })
      }
      const check = await run(qpdf, ['--check', out], { env: qpdfEnv(), timeout: 120_000 })
      const info = await run('python3', [path.join(path.dirname(new URL(import.meta.url).pathname), 'pdfops.py'), 'info', out], { env: pyEnv(), timeout: 120_000 })
      let meta = null
      try { meta = JSON.parse(info.out) } catch {}
      const result = {
        ok: r.code === 0,
        action: args.action,
        out,
        bytes: fs.existsSync(out) ? fs.statSync(out).size : 0,
        qpdfCheck: (check.out + check.err).trim().slice(0, 800),
        pdf_version: meta?.pdf_version ?? null,
        pages: meta?.pages ?? null,
      }
      if (r.code !== 0) result.error = (r.err || r.out).slice(0, 400)
      return result
    },
  }))

  reg.push(ctx.tools.register({
    name: 'pdf_edit',
    description: 'Merge, split, rotate, delete or select PDF pages (pikepdf). Handles both PDF 1.x and PDF 2.0 inputs.',
    parameters: {
      type: 'object',
      required: ['inputs', 'out', 'op'],
      properties: {
        inputs: { type: 'array', items: { type: 'string' }, description: 'Input PDF paths; several for merge.' },
        out: { type: 'string', description: 'Output path (split writes -pN files next to it).' },
        op: { type: 'string', enum: ['merge', 'split', 'rotate', 'delete', 'select'] },
        pages: { type: 'string', description: 'Page selection like "1,3-5".' },
        angle: { type: 'number', description: 'Rotation angle for op=rotate; default 90.' },
        password: { type: 'string' },
      },
      additionalProperties: false,
    },
    output: { schema: outSchema(), render: (a, v) => text(v) },
    timeoutMs: 600_000,
    async execute(args) {
      await ready()
      const pyArgs = ['edit', '--in', ...args.inputs, '--out', args.out, '--op', args.op]
      if (args.pages) pyArgs.push('--pages', args.pages)
      if (args.angle) pyArgs.push('--angle', String(args.angle))
      if (args.password) pyArgs.push('--password', args.password)
      const r = await py(pyArgs)
      try { return JSON.parse(r.out) } catch { return { ok: false, error: (r.err || r.out).slice(0, 400) } }
    },
  }))

  reg.push(ctx.tools.register({
    name: 'pdf_validate',
    description: 'Validate a PDF: PDF/A flavours (1a/1b/2a/2b/2u/3a/3b/3u/4/4e/4f, ua1/ua2) via veraPDF, or "pdf2" for a structural PDF 2.0 / legacy consistency check via qpdf.',
    parameters: {
      type: 'object',
      required: ['path'],
      properties: {
        path: { type: 'string' },
        flavour: { type: 'string', description: 'Default 1b; use pdf2 for a structural check of PDF 2.0/1.x files.' },
      },
      additionalProperties: false,
    },
    output: { schema: outSchema(), render: (a, v) => text(v) },
    timeoutMs: 600_000,
    isConcurrencySafe: () => true,
    async execute(args) {
      await ready()
      const flavour = args.flavour || '1b'
      if (flavour === 'pdf2') {
        const check = await run(paths().qpdf, ['--check', args.path], { env: qpdfEnv(), timeout: 300_000 })
        const info = await run('python3', [path.join(path.dirname(new URL(import.meta.url).pathname), 'pdfops.py'), 'info', args.path], { env: pyEnv(), timeout: 120_000 })
        let meta = null
        try { meta = JSON.parse(info.out) } catch {}
        return { ok: check.code === 0, mode: 'structural', pdf_version: meta?.pdf_version, family: meta?.format_family, output: (check.out + check.err).trim().slice(0, 2000) }
      }
      const r = await run(paths().java, ['-cp', paths().verapdf, 'org.verapdf.apps.GreenfieldCliWrapper', '--format', 'text', '--flavour', flavour, args.path], { timeout: 600_000 })
      const out = (r.out + r.err).trim()
      return { ok: /^\s*PASS/m.test(out), flavour, output: out.slice(0, 2000) }
    },
  }))

  return () => reg.forEach((d) => d())
}
