"""Turn the monthly listings of fetch_impi.py into the index the browser searches.

Input : data-raw/live/*.tsv, data-raw/filings/*.tsv and data-raw/filed/*.tsv (or, for the
        index of 29 December 2026, data-raw/pending/*.tsv)
Output: public/data/cNN.bin  one gzip file per Nice class (01..45): one mark name per line,
                             followed by a tab and the number of filings when three or more
                             filings carry exactly that name, or by a tab and "0" when all it
                             has is doubtful (see OLD_YEARS and GRACE_MONTHS). This is all the
                             browser needs to decide the color of the light.
        public/data/dNN.bin  the details of those same lines, in the same order:
            live registrations <tab> applications on file <tab> file number
                 <tab> registration number <tab> date ("p2026-12" = the month it was FILED,
                 for an application whose publication month is not known)
        src/data/meta.json  what the index covers and up to which date (the page prints it)

Marks with the same name in the same class collapse into one line that counts them; the file
number, registration number and date are those of the most recent one. No owner data exists
in the input, so none can reach the output.

Usage: python build_index.py [--cutoff YYYY-MM-DD]
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
RAW = ROOT / "data-raw"
OUT = ROOT / "public" / "data"
META = ROOT / "src" / "data" / "meta.json"

KINDS = {
    "REGISTRO DE MARCA": "mark",
    "REGISTRO DE AVISO COMERCIAL": "slogan",
    "PUBLICACIÓN DE NOMBRE COMERCIAL": "tradename",
}
MAX_NAME = 100
# An application filed more than this many years ago and still "En trámite" in IMPI's search has
# almost always ended (refused or abandoned; the search does not say so). It is kept, because
# nobody can tell from here, but it is marked so that the light treats it as a caution.
OLD_YEARS = 5
# A registration can be renewed up to six months after it expires (LFPPI, art. 237). Past that,
# it only lives if the renewal was asked for in time and IMPI has not granted it yet: same mark.
GRACE_MONTHS = 6
SPACES = re.compile(r"\s+")
NO_NAME = {"", "SIN DENOMINACIÓN", "SIN DENOMINACION"}


def clean(name: str) -> str:
    name = SPACES.sub(" ", name.replace("\u00a0", " ")).strip().upper()
    return name[:MAX_NAME].rstrip()


def classes(text: str) -> list[int]:
    return sorted({int(x) for x in re.findall(r"\d+", text) if 1 <= int(x) <= 45})


def read(folder: pathlib.Path):
    for path in sorted(folder.glob("*.tsv")):
        month = path.stem
        with path.open(encoding="utf-8") as f:
            header = f.readline().rstrip("\n").split("\t")
            col = {h: i for i, h in enumerate(header)}
            for line in f:
                r = line.rstrip("\n").split("\t")
                if len(r) < len(header):
                    r += [""] * (len(header) - len(r))
                yield month, {h: r[i] for h, i in col.items()}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--cutoff", default=dt.date.today().isoformat(), help="date the listings were downloaded")
    a = ap.parse_args()

    seen: set[tuple[str, str, str, int]] = set()
    reg_files: set[tuple[str, str]] = set()
    app_files: set[tuple[str, str]] = set()
    all_names: set[str] = set()
    grace = 0
    # groups[class][name] = [reg, app, best_date, exp, regno, best_is_registration, live_or_recent, best_is_doubtful]
    groups: dict[int, dict[str, list]] = {n: {} for n in range(1, 46)}
    stats = {"rows": 0, "noName": 0, "noClass": 0, "otherKind": 0, "duplicates": 0,
             "registrations": 0, "applications": 0, "kinds": {k: 0 for k in KINDS.values()}}
    months = {"live": [], "filings": [], "pending": [], "filed": []}
    c = dt.date.fromisoformat(a.cutoff)
    old_before = f"{c.year - OLD_YEARS:04d}-{c.month:02d}"
    y, m = divmod(c.year * 12 + c.month - 1 - GRACE_MONTHS, 12)
    grace_ended = f"{y:04d}-{m + 1:02d}-{min(c.day, 28):02d}"
    past_grace = 0
    old_files: set[tuple[str, str]] = set()

    for which in ("live", "filings", "pending", "filed"):
        folder = RAW / which
        if not folder.is_dir():
            continue
        months[which] = sorted(p.stem for p in folder.glob("*.tsv"))
        for month, row in read(folder):
            stats["rows"] += 1
            kind = KINDS.get(row["Tipo de solicitud"].strip().upper())
            if not kind:
                stats["otherKind"] += 1
                continue
            name = clean(row["Denominación"])
            if name in NO_NAME:
                stats["noName"] += 1
                continue
            cls = classes(row["Clase(s)"])
            if not cls:
                stats["noClass"] += 1
                continue
            exp = row["Expediente"].strip()
            regno = row["Registro"].strip()
            registered = bool(regno) and regno not in ("0", "-1")
            if which == "live" and not registered:
                continue
            if which == "filed" and registered:
                continue
            # (both the month IMPI finds it by and the date it prints must agree that it expired: a few rows differ)
            old = (which == "filed" and month < old_before) or (
                registered and month <= grace_ended[:7] and "" < row["Vigencia"].strip() < grace_ended)
            date = row["Fecha de registro"].strip() if registered else month
            for n in cls:
                key = (kind, exp, regno if registered else "", n)
                if key in seen:
                    stats["duplicates"] += 1
                    continue
                seen.add(key)
                g = groups[n].get(name)
                if g is None:
                    g = groups[n][name] = [0, 0, "", "", "", False, False, True]
                all_names.add(name)
                if registered:
                    g[0] += 1
                    stats["registrations"] += 1
                    reg_files.add((exp, regno))
                    if row["Vigencia"].strip() and row["Vigencia"].strip() < a.cutoff:
                        grace += 1
                    past_grace += old
                else:
                    g[1] += 1
                    stats["applications"] += 1
                    app_files.add((kind, exp))
                    if old:
                        old_files.add((kind, exp))
                stats["kinds"][kind] += 1
                # the representative: the most recent registration, else the most recent application
                g[6] = g[6] or not old
                # …but never a doubtful one over one that is not: the page explains the doubt with it
                better = ((registered and not g[5]) or (registered == g[5] and date > g[2].lstrip("p"))) and (g[7] or not old) or (g[7] and not old)
                if better:
                    g[2], g[3], g[4], g[5] = date, exp, regno if registered else "", registered
                    g[7] = old
                    if which == "filed":
                        g[2] = "p" + date

    # What nobody can register and IMPI shows in the same search. Marks declared famous reach beyond their class: they
    # go in all 45, marked "F" (a caution, not a stop). Reserved names of medicines go in their own class. In the details,
    # the date says which: "F" or "I". They never replace a registration or an application with the same name.
    protected = {"famous": 0, "inn": 0}
    for code, which in (("F", "famous"), ("I", "inn")):
        path = RAW / "protected" / f"{which}.tsv"
        if not path.is_file():
            continue
        with path.open(encoding="utf-8") as f:
            header = f.readline().rstrip("\n").split("\t")
            for line in f:
                row = dict(zip(header, line.rstrip("\n").split("\t")))
                name = clean(row["Denominación"])
                if name in NO_NAME or len(re.sub(r"\W", "", name)) < 3:
                    continue
                for n in (range(1, 46) if code == "F" else classes(row["Clase(s)"])):
                    if name not in groups[n]:
                        groups[n][name] = [0, 1, code, row["Expediente"].strip(), "", False, code == "I", False]
                        all_names.add(name)
                        protected[which] += 1

    OUT.mkdir(parents=True, exist_ok=True)
    per_class = {}
    total_names = 0
    total_bytes = 0
    for n in range(1, 46):
        lines = []
        details = []
        for name in sorted(groups[n]):
            reg, app, date, exp, regno, _, recent, _ = groups[n][name]
            lines.append(f"{name}\tF" if date == "F" else f"{name}\t0" if not recent else name if reg + app < 3 else f"{name}\t{reg + app}")
            details.append(f"{reg}\t{app}\t{exp}\t{regno}\t{date}")
        blob = ("\n".join(lines) + "\n").encode("utf-8")
        # mtime=0 keeps the output byte-identical between runs on the same input
        packed = gzip.compress(blob, compresslevel=9, mtime=0)
        (OUT / f"c{n:02d}.bin").write_bytes(packed)
        packed_details = gzip.compress(("\n".join(details) + "\n").encode("utf-8"), compresslevel=9, mtime=0)
        (OUT / f"d{n:02d}.bin").write_bytes(packed_details)
        per_class[str(n)] = {"names": len(lines), "bytes": len(packed), "detailBytes": len(packed_details), "plainBytes": len(blob),
                             "registrations": sum(g[0] for g in groups[n].values()),
                             "applications": sum(g[1] for g in groups[n].values())}
        total_names += len(lines)
        total_bytes += len(packed) + len(packed_details)

    meta = {
        "cutoff": a.cutoff,
        "source": "IMPI, Marcanet 2.0 (https://marcanet2.impi.gob.mx)",
        "live": {"field": "expiry date", "from": months["live"][0] if months["live"] else None,
                 "to": months["live"][-1] if months["live"] else None},
        "filings": {"field": "date published for opposition", "from": months["filings"][0] if months["filings"] else None,
                    "to": months["filings"][-1] if months["filings"] else None},
        "pending": {"field": "date published for opposition, still pending on the cutoff day", "from": months["pending"][0] if months["pending"] else None,
                    "to": months["pending"][-1] if months["pending"] else None},
        "filed": {"field": "date filed, still pending on the cutoff day", "from": months["filed"][0] if months["filed"] else None,
                  "to": months["filed"][-1] if months["filed"] else None},
        # applications filed more than OLD_YEARS ago (before this month) that IMPI still lists as pending
        "oldBefore": old_before,
        "oldApplicationFiles": len(old_files),
        # entries added from the lists of marks declared famous (all classes) and reserved names of medicines
        "protected": protected,
        # one entry = one name in one class; a filing that covers two classes counts twice
        "registrations": stats["registrations"],
        "applications": stats["applications"],
        "names": total_names,
        # the same things counted once each
        "registrationFiles": len(reg_files),
        "applicationFiles": len(app_files),
        "distinctNames": len(all_names),
        # registration entries whose expiry date had already passed on the cutoff day (renewal grace period)
        "expiredInGrace": grace,
        # ...and those past the six months, which only live if a renewal is still being examined
        "expiredPastGrace": past_grace,
        "bytes": total_bytes,
        "kinds": stats["kinds"],
        "classes": per_class,
    }
    META.parent.mkdir(parents=True, exist_ok=True)
    META.write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({k: v for k, v in stats.items()}, ensure_ascii=False))
    print(f"{total_names} names in 90 files, {total_bytes / 1e6:.1f} MB gzip; biggest name files:",
          sorted(((v['bytes'], k) for k, v in per_class.items()), reverse=True)[:5])
    return 0


if __name__ == "__main__":
    sys.exit(main())
