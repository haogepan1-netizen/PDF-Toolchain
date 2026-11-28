// 本地验收：跑完整 provisioning + 逐个能力实测，不依赖插件宿主。
import fs from 'node:fs'
import { provision, status, paths, run, qpdfEnv, pyEnv } from '../lib/provision.js'

const t0 = Date.now()
await provision()
const s = status()
console.log('phase:', s.phase, 'pct:', s.pct, 'elapsed', ((Date.now() - t0) / 1000).toFixed(1) + 's')
for (const l of s.libs) console.log(` ${l.status.padEnd(8)} ${l.id.padEnd(16)} ${l.version || ''} ${l.error || ''}`)

const p = paths()
console.log('qpdf:', p.qpdf, fs.existsSync(p.qpdf))
console.log('mupdf:', p.mupdf, fs.existsSync(p.mupdf))
console.log('verapdf:', p.verapdf, fs.existsSync(p.verapdf))
console.log('java:', p.java, fs.existsSync(p.java))

const sample = '/root/pdfbuild/inspect/sample.pdf'
const checks = []
const add = (n, ok, d) => { checks.push({ n, ok, d }); console.log(ok ? 'OK  ' : 'FAIL', n, '-', String(d).slice(0, 80)) }

let r = await run('python3', ['lib/pdfops.py', 'info', sample], { env: pyEnv(), timeout: 120000 })
add('info', r.code === 0 && /"pages"/.test(r.out), r.out.slice(0, 120))

r = await run(p.qpdf, ['--check', sample], { env: qpdfEnv(), timeout: 120000 })
add('qpdf check', r.code === 0, (r.out + r.err).trim().split('\n')[0])

r = await run(p.java, ['-cp', p.verapdf, 'org.verapdf.apps.GreenfieldCliWrapper', '--format', 'text', '--flavour', '1b', sample], { timeout: 300000 })
add('verapdf 1b', /\b(PASS|FAIL)\b/.test(r.out), (r.out.match(/\b(PASS|FAIL)\b/) || ['none'])[0] + ' (exit ' + r.code + ')')

const m = await import(p.mupdf)
const doc = m.Document.openDocument(fs.readFileSync(sample), 'application/pdf')
add('mupdf pages', doc.countPages() === 2, doc.countPages())
const pix = doc.loadPage(0).toPixmap(m.Matrix.scale(1.5, 1.5), m.ColorSpace.DeviceRGB, false)
add('mupdf render', pix.asPNG().length > 500, pix.asPNG().length + ' bytes')

const failed = checks.filter((c) => !c.ok)
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`)
process.exitCode = failed.length ? 1 : 0
