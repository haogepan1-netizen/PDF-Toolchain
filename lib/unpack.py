#!/usr/bin/env python3
"""Isolated extractor for PDF-Toolchain.

Usage: unpack.py <kind> <archive> <destdir>
kinds: zip tar.gz verapdf-pack
Prints "PROGRESS <0-100> <note>" on stderr. Everything stays under destdir.
"""
import io, os, sys, tarfile, zipfile, stat

def prog(p, note=""):
    sys.stderr.write("PROGRESS %d %s\n" % (p, note)); sys.stderr.flush()

def safe(dest, name):
    name = name.replace("\\", "/").lstrip("/")
    p = os.path.normpath(os.path.join(dest, name))
    if p != os.path.normpath(dest) and not p.startswith(os.path.normpath(dest) + os.sep):
        raise RuntimeError("unsafe path: " + name)
    return p

def extract_zip(src, dest):
    with zipfile.ZipFile(src) as z:
        items = z.infolist(); total = max(1, len(items))
        for i, it in enumerate(items, 1):
            p = safe(dest, it.filename)
            mode = (it.external_attr >> 16) & 0xFFFF
            if it.is_dir():
                os.makedirs(p, exist_ok=True); continue
            os.makedirs(os.path.dirname(p), exist_ok=True)
            if stat.S_ISLNK(mode):
                target = z.read(it).decode("utf8", "replace")
                if os.path.lexists(p): os.remove(p)
                os.symlink(target, p)
            else:
                with open(p, "wb") as f: f.write(z.read(it))
                if mode: os.chmod(p, mode & 0o777)
            if i % 100 == 0 or i == total: prog(int(i * 100 / total), it.filename[-50:])

def extract_tar(src, dest):
    with tarfile.open(src, "r:gz") as t:
        members = t.getmembers(); total = max(1, len(members))
        for i, m in enumerate(members, 1):
            t.extract(m, dest, set_attrs=True)
            if i % 200 == 0 or i == total: prog(int(i * 100 / total), m.name[-50:])

def extract_verapdf(src, dest):
    """The installer zip embeds the CLI as resources/packs/pack-veraPDF CLI (a jar)."""
    os.makedirs(dest, exist_ok=True)
    with zipfile.ZipFile(src) as outer:
        jars = [n for n in outer.namelist() if "izpack-installer" in n and n.endswith(".jar")]
        if not jars: raise RuntimeError("verapdf installer jar not found")
        prog(10, "open installer")
        installer = zipfile.ZipFile(io.BytesIO(outer.read(jars[0])))
        packs = [n for n in installer.namelist() if n.startswith("resources/packs/") and "CLI" in n]
        if not packs: raise RuntimeError("verapdf CLI pack not found")
        prog(50, packs[0])
        data = installer.read(packs[0])
    with open(os.path.join(dest, "verapdf-cli.jar"), "wb") as f: f.write(data)
    prog(100, "verapdf-cli.jar")

def flatten(dest):
    entries = [e for e in os.listdir(dest) if e != ".DS_Store"]
    if len(entries) == 1:
        p = os.path.join(dest, entries[0])
        if os.path.isdir(p):
            tmp = dest + ".flat"; os.rename(p, tmp)
            for e in os.listdir(dest):
                q = os.path.join(dest, e)
                if os.path.isdir(q): os.rmdir(q) if not os.listdir(q) else None
            os.rmdir(dest) if not os.listdir(dest) else None
            os.rename(tmp, dest)

def main():
    kind, src, dest = sys.argv[1], sys.argv[2], sys.argv[3]
    os.makedirs(dest, exist_ok=True)
    prog(1, "open " + os.path.basename(src))
    if kind == "zip": extract_zip(src, dest); flatten(dest)
    elif kind == "tar.gz": extract_tar(src, dest); flatten(dest)
    elif kind == "verapdf-pack": extract_verapdf(src, dest)
    else: raise SystemExit("unknown kind " + kind)
    prog(100, "DONE")

if __name__ == "__main__":
    main()
