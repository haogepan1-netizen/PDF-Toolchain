// Dependency catalog for PDF-Toolchain.
// Everything here is provisioned automatically on first load — the user never picks anything.
import { join } from 'node:path'
import { homedir } from 'node:os'

export const HOME = process.env.PDFTC_HOME || join(homedir(), '.dsh', 'pdf-toolchain')
export const LIBS_DIR = join(HOME, 'libs')
export const CACHE_DIR = join(HOME, 'cache')
export const OUT_DIR = join(HOME, 'out')
export const LOG_DIR = join(HOME, 'logs')
export const STATE_FILE = join(HOME, 'state.json')

const MIRROR = '/root/.dsh/attachments/v1/files'
const ABT = join(homedir(), '.dsh', 'android-buildtoolchain', 'libs')

// `local` means: copy the payload from an already-installed tree instead of re-extracting
// (the JDKs are shared with Android-BuildToolchain; we keep an independent copy here).
export const LIBS = [
  {
    id: 'pydeps-pikepdf',
    title: { zh: 'pikepdf 10.18.3', en: 'pikepdf 10.18.3' },
    version: '10.18.3',
    group: 'python',
    kind: 'wheel',
    target: 'pydeps',
    wheel: `${MIRROR}/b7/b791944e554640f704cb41b835e35eb2d75d75408c674867184051bbf627e0ff/pikepdf-10.18.3-cp312-cp312-manylinux_2_26_aarch64.manylinux_2_28_aarch64.whl`,
    sha256: 'b791944e554640f704cb41b835e35eb2d75d75408c674867184051bbf627e0ff',
    license: 'MPL-2.0',
  },
  {
    id: 'pydeps-pillow',
    title: { zh: 'Pillow 13.0.0', en: 'Pillow 13.0.0' },
    version: '13.0.0',
    group: 'python',
    kind: 'wheel',
    target: 'pydeps',
    wheel: `${MIRROR}/8b/8bf295fe459343bc6093c8e5e0df60bfa189e0fcb775a22e2c2488fdeccc6c0d/pillow-13.0.0-cp312-cp312-manylinux_2_27_aarch64.manylinux_2_28_aarch64.whl`,
    sha256: '8bf295fe459343bc6093c8e5e0df60bfa189e0fcb775a22e2c2488fdeccc6c0d',
    license: 'MIT-CMU',
  },
  {
    id: 'pydeps-lxml',
    title: { zh: 'lxml 6.2.0', en: 'lxml 6.2.0' },
    version: '6.2.0',
    group: 'python',
    kind: 'wheel',
    target: 'pydeps',
    wheel: `${MIRROR}/e8/e8b839786f66fce6aa003767e3c37de9d10293233cd0c9677fb0c679d188c36f/lxml-6.2.0-cp312-cp312-manylinux_2_26_aarch64.manylinux_2_28_aarch64.whl`,
    sha256: 'e8b839786f66fce6aa003767e3c37de9d10293233cd0c9677fb0c679d188c36f',
    license: 'BSD-3-Clause',
  },
  {
    id: 'pydeps-packaging',
    title: { zh: 'packaging 26.4', en: 'packaging 26.4' },
    version: '26.4',
    group: 'python',
    kind: 'wheel',
    target: 'pydeps',
    wheel: `${MIRROR}/81/81383611a09c1bc0b08b76e0fd5829d7c6824c65b27a6aee339da133f4233ea2/packaging-26.4-py3-none-any.whl`,
    sha256: '81383611a09c1bc0b08b76e0fd5829d7c6824c65b27a6aee339da133f4233ea2',
    license: 'Apache-2.0 OR BSD-2-Clause',
  },
  {
    id: 'pydeps-filetype',
    title: { zh: 'filetype 1.2.0', en: 'filetype 1.2.0' },
    version: '1.2.0',
    group: 'python',
    kind: 'wheel',
    target: 'pydeps',
    wheel: `${MIRROR}/7c/7ce71b6880181241cf7ac8697a2f1eb6a8bd9b429f7ad6d27b8db9ba5f1c2d25/filetype-1.2.0-py2.py3-none-any.whl`,
    sha256: '7ce71b6880181241cf7ac8697a2f1eb6a8bd9b429f7ad6d27b8db9ba5f1c2d25',
    license: 'Apache-2.0',
  },
  {
    id: 'qpdf',
    title: { zh: 'qpdf 12.4.2', en: 'qpdf 12.4.2' },
    version: '12.4.2',
    group: 'native',
    kind: 'zip',
    dest: 'qpdf',
    archive: `${MIRROR}/8f/8fd9d009eb0838398180a603f2cf76531e5c68a4ecc8847598e0a1ccb1d3b600/qpdf-12.4.2-bin-linux-aarch64.zip`,
    sha256: '8fd9d009eb0838398180a603f2cf76531e5c68a4ecc8847598e0a1ccb1d3b600',
    license: 'Apache-2.0',
    bin: 'bin/qpdf',
  },
  {
    id: 'mupdf',
    title: { zh: 'MuPDF 1.28.6 (WASM)', en: 'MuPDF 1.28.6 (WASM)' },
    version: '1.28.6',
    group: 'native',
    kind: 'tar.gz',
    dest: 'mupdf',
    archive: `${MIRROR}/5e/5e9b53af1da46bee94fd903d22576c93a52b7bc0cec888ca0e39dbb34c836800/mupdf-1.28.6.tgz`,
    sha256: '5e9b53af1da46bee94fd903d22576c93a52b7bc0cec888ca0e39dbb34c836800',
    license: 'AGPL-3.0',
    module: 'dist/mupdf.js',
  },
  {
    id: 'verapdf',
    title: { zh: 'veraPDF 1.31.246 CLI', en: 'veraPDF 1.31.246 CLI' },
    version: '1.31.246',
    group: 'java',
    kind: 'verapdf-pack',
    dest: 'verapdf',
    archive: `${MIRROR}/c5/c532becc3f65c6aba3ba5819075d4e8af383698d9e7cd00dc145a307148df341/verapdf-installer.zip`,
    sha256: 'c532becc3f65c6aba3ba5819075d4e8af383698d9e7cd00dc145a307148df341',
    license: 'GPL-3.0+ / MPL-2.0',
    mainClass: 'org.verapdf.apps.GreenfieldCliWrapper',
  },
  {
    id: 'jdk21',
    title: { zh: 'JDK 21 (LTS)', en: 'JDK 21 (LTS)' },
    version: '21.0.12.1',
    group: 'java',
    kind: 'local-or-tar.gz',
    dest: 'jdk/21',
    local: join(ABT, 'jdk21', 'files'),
    archive: `${MIRROR}/98/98a0d0ba15d8e21bd80f34af5ba1904bc57c47556b218e4a6a3fcb7112ec962d/jdk-21.0.12.1_linux-aarch64_bin.tar.gz`,
    sha256: '98a0d0ba15d8e21bd80f34af5ba1904bc57c47556b218e4a6a3fcb7112ec962d',
    license: 'GPLv2+CE',
  },
  {
    id: 'jdk27',
    title: { zh: 'JDK 27', en: 'JDK 27' },
    version: '27.0.1.0.3',
    group: 'java',
    kind: 'local-or-tar.gz',
    dest: 'jdk/27',
    local: join(ABT, 'jdk27', 'files'),
    archive: `${MIRROR}/06/065586e3d27f4372756b9e35e72701eb36e78ff2e70816b8610f41e3196cf06f/jdk-27_linux-aarch64_bin.tar.gz`,
    sha256: '065586e3d27f4372756b9e35e72701eb36e78ff2e70816b8610f41e3196cf06f',
    license: 'GPLv2+CE',
  },
]

export const byId = (id) => LIBS.find((l) => l.id === id)
export const pyDeps = () => LIBS.filter((l) => l.kind === 'wheel')
