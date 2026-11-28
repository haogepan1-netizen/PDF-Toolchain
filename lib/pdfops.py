#!/usr/bin/env python3
"""PDF structural operations for PDF-Toolchain (pikepdf + lxml + filetype).

Subcommands (all print one JSON object):
  info   <file> [--password PW]
  edit   --in FILE [FILE...] --out OUT --op merge|split|rotate|delete|select
         [--pages 1,3-5] [--angle 90] [--password PW]
"""
import argparse, json, os, sys

def out(obj):
    json.dump(obj, sys.stdout, ensure_ascii=False, indent=1)
    sys.stdout.write("\n")

def open_pdf(path, password=None):
    import pikepdf
    if password:
        return pikepdf.open(path, password=password)
    return pikepdf.open(path)

def cmd_info(args):
    import pikepdf, filetype
    res = {"file": os.path.abspath(args.file), "exists": os.path.exists(args.file)}
    if not res["exists"]:
        return out({**res, "ok": False, "error": "file not found"})
    res["size"] = os.path.getsize(args.file)
    kind = filetype.guess(args.file)
    res["magic"] = kind.extension if kind else None
    with open(args.file, "rb") as f:
        head = f.read(1024)
    res["header"] = head.split(b"\n", 1)[0][:16].decode("latin-1", "replace")
    try:
        pdf = open_pdf(args.file, args.password)
    except Exception as e:
        return out({**res, "ok": False, "encrypted": "password" in str(e).lower(), "error": str(e)[:300]})
    with pdf:
        res["ok"] = True
        res["pages"] = len(pdf.pages)
        ver = str(getattr(pdf, "pdf_version", "") or "")
        res["pdf_version"] = ver
        # 1.x vs 2.0: both are supported end to end.
        res["format_family"] = "PDF 2.0" if ver.startswith("2") else "PDF 1.x"
        res["encrypted"] = pdf.is_encrypted
        try:
            res["linearized"] = bool(pdf.is_linearized)
        except Exception:
            res["linearized"] = None
        info = {}
        for k, v in (pdf.docinfo or {}).items():
            try:
                info[k.lstrip("/")] = str(v)
            except Exception:
                pass
        res["docinfo"] = info
        try:
            with pdf.open_metadata() as meta:
                pdfa = {}
                for key in ("pdfaid:part", "pdfaid:conformance"):
                    if key in meta:
                        pdfa[key.split(":")[1]] = str(meta[key])
                res["pdfa_metadata"] = pdfa or None
                res["xmp_present"] = bool(meta)
        except Exception as e:
            res["xmp_present"] = None
            res["xmp_error"] = str(e)[:120]
        res["attachments"] = len(pdf.attachments) if hasattr(pdf, "attachments") else 0
        sizes = []
        for p in pdf.pages[:5]:
            try:
                b = [float(x) for x in p.MediaBox]
                sizes.append({"w": round(b[2] - b[0], 1), "h": round(b[3] - b[1], 1)})
            except Exception:
                pass
        res["page_sizes"] = sizes
        try:
            res["has_signature"] = "/AcroForm" in str(pdf.Root) and "/SigFlags" in str(pdf.Root.AcroForm)
        except Exception:
            res["has_signature"] = None
        res["outlines"] = len(pdf.open_outline().root) if hasattr(pdf, "open_outline") else 0
    out(res)

def parse_pages(spec, count):
    if not spec:
        return list(range(count))
    picked = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            picked += list(range(int(a) - 1, int(b)))
        else:
            picked.append(int(part) - 1)
    return [i for i in picked if 0 <= i < count]

def cmd_edit(args):
    import pikepdf
    out_path = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    try:
        if args.op == "merge":
            dst = pikepdf.new()
            added = 0
            for f in args.inputs:
                src = open_pdf(f, args.password)
                with src:
                    dst.pages.extend(src.pages)
                    added += len(src.pages)
            dst.save(out_path)
            return out({"ok": True, "out": out_path, "pages": added})
        src = open_pdf(args.inputs[0], args.password)
        with src:
            n = len(src.pages)
            if args.op == "rotate":
                for i in parse_pages(args.pages, n):
                    src.pages[i].rotate(args.angle, relative=True)
                src.save(out_path)
                return out({"ok": True, "out": out_path, "pages": n, "angle": args.angle})
            if args.op in ("select", "delete", "split"):
                keep = parse_pages(args.pages, n)
                if args.op == "delete":
                    keep = [i for i in range(n) if i not in keep]
                if args.op == "split":
                    made = []
                    for i in keep:
                        dst = pikepdf.new()
                        dst.pages.append(src.pages[i])
                        p = out_path if len(keep) == 1 else out_path.replace(".pdf", f"-p{i+1}.pdf")
                        dst.save(p)
                        made.append(p)
                    return out({"ok": True, "out": made, "pages": len(made)})
                dst = pikepdf.new()
                for i in keep:
                    dst.pages.append(src.pages[i])
                dst.save(out_path)
                return out({"ok": True, "out": out_path, "pages": len(keep)})
        return out({"ok": False, "error": "unknown op"})
    except Exception as e:
        return out({"ok": False, "error": str(e)[:300]})

def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p1 = sub.add_parser("info")
    p1.add_argument("file")
    p1.add_argument("--password")
    p2 = sub.add_parser("edit")
    p2.add_argument("--in", dest="inputs", nargs="+", required=True)
    p2.add_argument("--out", required=True)
    p2.add_argument("--op", required=True, choices=["merge", "split", "rotate", "delete", "select"])
    p2.add_argument("--pages")
    p2.add_argument("--angle", type=int, default=90)
    p2.add_argument("--password")
    args = ap.parse_args()
    if args.cmd == "info":
        cmd_info(args)
    else:
        cmd_edit(args)

if __name__ == "__main__":
    main()
