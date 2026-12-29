"""Download the public trademark listings this app indexes, from IMPI's own search tool.

Source: Marcanet 2.0 (https://marcanet2.impi.gob.mx), the public trademark search of the
Mexican Institute of Industrial Property (IMPI). No account and no captcha: the page hands
every visitor an anti-forgery cookie, and its "Excel" button exports a whole search.
This script presses that button once per calendar month, politely (one request at a time,
a pause between requests), and keeps ONLY these public registry fields:

    file number, kind of filing, kind of mark, name, registration number, Nice class(es),
    registration date, expiry date

It deliberately drops the owner column while parsing: no owner name is ever written to disk.

Passes (filings, filed, protected, live; "pending" is kept only to rebuild the index of 29 December 2026):
  live      every registration whose expiry date falls in the window (default: from nine
            months ago, six of renewal grace plus the three IMPI may take to grant a renewal,
            to eleven years ahead; the last month is open-ended). Run it LAST: an application granted between two passes would
            otherwise be in neither.
  filings   every application published for opposition in the window (default: last 12
            months). Rows without a registration number are applications on file.
  pending   older applications that IMPI still lists as pending ("En trámite") and that have
            no registration number, by the month they were published for opposition. Without
            them the light said green to names already applied for: many Madrid designations
            wait two years or more (found on 29 December 2026).
  filed     the same pending applications, asked for by the month they were FILED. The newest
            ones are already in IMPI's search but have no publication date yet, so the two
            passes above never see them: 1,960 names filed in December 2026 came out green
            (found on 29 December 2026). It replaces "pending"; "filings" stays because it
            gives the publication month shown next to each hit.
  protected two lists IMPI shows in the same search and nobody can register: the marks it declared
            famous, and the common names of medicines reserved worldwide (INN).

Usage:
    python fetch_impi.py live    [--from YYYY-MM] [--to YYYY-MM]
    python fetch_impi.py filings [--from YYYY-MM] [--to YYYY-MM]
    python fetch_impi.py filed   [--from YYYY-MM] [--to YYYY-MM]
    python fetch_impi.py protected

Output: data-raw/<pass>/<YYYY-MM>.tsv (one file per month; months already there are skipped,
so an interrupted run resumes where it stopped).
"""
from __future__ import annotations

import argparse
import calendar
import datetime as dt
import http.cookiejar
import io
import json
import pathlib
import sys
import time
import urllib.parse
import urllib.request

import openpyxl

BASES = ("https://marcanet2.impi.gob.mx", "https://marcanet.impi.gob.mx")
API = "/ApiBusquedaMarcas"
PAUSE_SECONDS = 4.0
EXPORT_LIMIT = 50_000  # IMPI cuts the spreadsheet here and does not say so (seen on 29 December 2026)
OUT = pathlib.Path(__file__).resolve().parents[2] / "data-raw"

FIELD = {"live": "FECHA_VIGENCIA", "filings": "FECHA_GACETA_OPOSICION", "pending": "FECHA_GACETA_OPOSICION", "filed": "FECHA_PRESENTACION"}
ONLY_PENDING = ("pending", "filed")
PROTECTED = {"famous": "16", "inn": "13"}  # TIPO_SOLICITUD: MARCAS FAMOSAS, DENOMINACIONES COMUNES INTERNACIONALES
PENDING = {"Type": 0, "Field": "FT_ESTATUS_SOLICITUD", "Operator": 0, "Value": "1", "Threshold": None}
# Columns we keep, by the header text of IMPI's spreadsheet.
KEEP = ["Expediente", "Tipo de solicitud", "Tipo de marca", "Denominación", "Registro",
        "Clase(s)", "Fecha de registro", "Vigencia"]

_jar = http.cookiejar.CookieJar()
_opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(_jar))
_opener.addheaders = [("User-Agent", "Mozilla/5.0 (semaforo-de-marca index builder)"),
                      ("Accept", "application/json, text/plain, */*")]
_headers: dict[str, str] = {}
_base = ""


def open_session() -> str:
    """Get the anti-forgery token from whichever address answers."""
    global _base
    last = None
    for base in BASES:
        try:
            _jar.clear()
            with _opener.open(base + API + "/antiforgery/token", timeout=30) as r:
                r.read()
                u = urllib.parse.urlsplit(r.geturl())
                base = f"{u.scheme}://{u.netloc}"
            token = [c.value for c in _jar if c.name == "XSRF-TOKEN"]
            if token:
                _headers.clear()
                _headers.update({"Content-Type": "application/json",
                                 "X-XSRF-TOKEN": urllib.parse.unquote(token[-1]),
                                 "Origin": base, "Referer": base + "/"})
                _base = base
                return base
        except OSError as e:  # try the next address
            last = e
    raise ConnectionError(f"Marcanet 2.0 does not answer ({last})")


def export(field: str, first: dt.date | None, last: dt.date | None, extra: list | None = None) -> bytes:
    between = [{"Type": 0, "Field": field, "Operator": 3,  # 3 = between
                "Value": f"{first.isoformat()},{last.isoformat()}", "Threshold": None}] if first and last else []
    body = {"SearchGroup": {"GroupOperator": 0, "SubGroups": [], "Conditions": [*between, *(extra or [])]},
        "OrderBy": None, "NumeroPagina": 1, "LargoPagina": 100}
    req = urllib.request.Request(_base + API + "/api/search/advanced-unified/export",
                                 data=json.dumps(body).encode(), headers=_headers, method="POST")
    with _opener.open(req, timeout=600) as r:
        data = r.read()
    if data[:2] != b"PK":
        raise ValueError(f"not a spreadsheet: {data[:200]!r}")
    return data


def rows(xlsx: bytes):
    """Yield the kept columns of each data row; the owner column never reaches the output."""
    ws = openpyxl.load_workbook(io.BytesIO(xlsx), read_only=True).active
    idx = None
    for row in ws.iter_rows(values_only=True):
        if idx is None:
            if row and "Expediente" in row and "Denominación" in row:
                idx = [row.index(h) for h in KEEP]
            continue
        if not row or row[idx[0]] is None:
            continue
        out = []
        for i in idx:
            v = row[i]
            if isinstance(v, (dt.datetime, dt.date)):
                v = v.strftime("%Y-%m-%d")
            elif v is None:
                v = ""
            out.append(str(v).replace("\t", " ").replace("\r", " ").replace("\n", " ").strip())
        yield out
    if idx is None:
        raise ValueError("header row not found: the spreadsheet layout changed")


def months(first: dt.date, last: dt.date):
    y, m = first.year, first.month
    while (y, m) <= (last.year, last.month):
        yield y, m
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def ym(text: str) -> dt.date:
    y, m = text.split("-")
    return dt.date(int(y), int(m), 1)


def main() -> int:
    today = dt.date.today()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("which", choices=[*FIELD, "protected"])
    ap.add_argument("--from", dest="start", type=ym)
    ap.add_argument("--to", dest="end", type=ym)
    a = ap.parse_args()
    if a.which == "live":
        start = a.start or (today.replace(day=1) - dt.timedelta(days=270)).replace(day=1)
        end = a.end or dt.date(today.year + 11, today.month, 1)
    else:
        # "filed" goes back to August 2016, when IMPI began to publish applications for opposition
        start = a.start or (dt.date(2016, 8, 1) if a.which == "filed" else dt.date(today.year - 1, today.month, 1))
        end = a.end or today
    folder = OUT / a.which
    folder.mkdir(parents=True, exist_ok=True)
    open_session()
    if a.which == "protected":
        for name, kind in PROTECTED.items():
            got = list(rows(export("", None, None, [{"Type": 0, "Field": "TIPO_SOLICITUD", "Operator": 0, "Value": kind, "Threshold": None}])))
            if not 0 < len(got) < EXPORT_LIMIT:
                print(f"{name}: {len(got)} rows, something is wrong", flush=True)
                return 1
            (folder / f"{name}.tsv").write_text("\n".join("\t".join(r) for r in [KEEP, *got]) + "\n", encoding="utf-8", newline="\n")
            print(f"{name}: {len(got)} rows", flush=True)
            time.sleep(PAUSE_SECONDS)
        return 0
    total = 0
    for y, m in months(start, end):
        target = folder / f"{y:04d}-{m:02d}.tsv"
        if target.exists():
            continue
        first = dt.date(y, m, 1)
        last = dt.date(y, m, calendar.monthrange(y, m)[1])
        if a.which == "live" and not a.end and (y, m) == (end.year, end.month):
            last = dt.date(2199, 12, 31)  # a few hundred old registrations carry later expiry dates
        for attempt in (1, 2, 3):
            try:
                data = export(FIELD[a.which], first, last, [PENDING] if a.which in ONLY_PENDING else None)
                break
            except Exception as e:  # noqa: BLE001 - report and retry with a fresh session
                print(f"{y}-{m:02d}: attempt {attempt} failed ({type(e).__name__}: {e})", flush=True)
                time.sleep(20 * attempt)
                try:
                    open_session()
                except OSError:
                    pass
        else:
            print(f"{y}-{m:02d}: giving up; run again later to resume", flush=True)
            return 1
        n = got = 0
        tmp = target.with_suffix(".part")
        with tmp.open("w", encoding="utf-8", newline="\n") as f:
            f.write("\t".join(KEEP) + "\n")
            for r in rows(data):
                got += 1
                if a.which in ONLY_PENDING and r[KEEP.index("Registro")] not in ("", "0", "-1"):
                    continue  # already registered: the "live" pass has it
                f.write("\t".join(r) + "\n")
                n += 1
        if got >= EXPORT_LIMIT:
            tmp.unlink()
            print(f"{y}-{m:02d}: {got} rows, the most IMPI exports at once: the list is cut. Ask for less than a month.", flush=True)
            return 1
        tmp.replace(target)
        total += n
        print(f"{y}-{m:02d}: {n} rows", flush=True)
        time.sleep(PAUSE_SECONDS)
    print(f"done: {total} new rows in {folder}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
