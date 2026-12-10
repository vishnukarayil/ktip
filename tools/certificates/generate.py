#!/usr/bin/env python3
"""KTIP certificate and EQA report generator.

Usage (from this folder):
  export SUPABASE_URL=https://xxxx.supabase.co
  export SUPABASE_SERVICE_KEY=...            # service role key, keep it on your computer only
  python generate.py --session STP2026                 # participation certificates for all paid delegates
  python generate.py --session STP2026 --eqa           # also EQA reports (needs scores)
  python generate.py --session STP2026 --only email@x  # one delegate
  python generate.py --session STP2026 --dry-run       # write PDFs to ./out, upload nothing
  python generate.py --session STP2026 --force         # regenerate files that already exist (same cert id)

Fonts: drop Cinzel-Regular.ttf, Cinzel-Bold.ttf, EBGaramond-Regular.ttf, EBGaramond-Italic.ttf into assets/fonts.
Signatures: assets/signatures/mentor.png and organizer.png (transparent PNG). All optional; falls back to built in fonts.
"""
import argparse, io, os, sys, re
from pathlib import Path
import requests
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.colors import HexColor, white
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import ImageReader

HERE = Path(__file__).parent
NAVY, SILVER, INK, SOFT = HexColor("#1f2e4a"), HexColor("#8e9ab0"), HexColor("#1c2433"), HexColor("#eef1f6")
URL, KEY = os.environ.get("SUPABASE_URL", "").rstrip("/"), os.environ.get("SUPABASE_SERVICE_KEY", "")
SITE = os.environ.get("SITE_URL", "https://ktip.pathonotes.in")

def font(name, file, fallback):
    p = HERE / "assets" / "fonts" / file
    if p.exists():
        pdfmetrics.registerFont(TTFont(name, str(p))); return name
    return fallback
F_HEAD = font("Cinzel", "Cinzel-Regular.ttf", "Times-Roman")
F_HEADB = font("CinzelB", "Cinzel-Bold.ttf", "Times-Bold")
F_BODY = font("Garamond", "EBGaramond-Regular.ttf", "Times-Roman")
F_ITAL = font("GaramondI", "EBGaramond-Italic.ttf", "Times-Italic")

H = lambda: {"apikey": KEY, "Authorization": f"Bearer {KEY}"}
def get(path, **params):
    r = requests.get(f"{URL}/rest/v1/{path}", headers=H(), params=params, timeout=60); r.raise_for_status(); return r.json()
def upsert(table, rows, conflict):
    r = requests.post(f"{URL}/rest/v1/{table}?on_conflict={conflict}", headers={**H(), "Content-Type": "application/json", "Prefer": "resolution=merge-duplicates,return=representation"}, json=rows, timeout=60); r.raise_for_status(); return r.json()
def put_file(path, data):
    r = requests.post(f"{URL}/storage/v1/object/certificates/{path}", headers={**H(), "Content-Type": "application/pdf", "x-upsert": "true"}, data=data, timeout=120); r.raise_for_status()

def centered(c, text, y, fnt, size, color=INK, w=None):
    c.setFont(fnt, size); c.setFillColor(color); c.drawCentredString((w or c._pagesize[0]) / 2, y, text)

def fit(c, text, fnt, size, maxw):
    while pdfmetrics.stringWidth(text, fnt, size) > maxw and size > 12: size -= 1
    return size

def sig(c, file, x, y, name, role):
    p = HERE / "assets" / "signatures" / file
    if p.exists(): c.drawImage(ImageReader(str(p)), x - 60, y + 6, width=120, height=44, mask="auto", preserveAspectRatio=True)
    c.setStrokeColor(SILVER); c.line(x - 90, y, x + 90, y)
    centered(c, name, y - 16, F_HEADB, 11, NAVY, None) if False else (c.setFont(F_HEADB, 11), c.setFillColor(NAVY), c.drawCentredString(x, y - 16, name))
    c.setFont(F_ITAL, 11); c.setFillColor(INK); c.drawCentredString(x, y - 30, role)

def border(c, w, h):
    c.setStrokeColor(NAVY); c.setLineWidth(3); c.rect(22, 22, w - 44, h - 44)
    c.setStrokeColor(SILVER); c.setLineWidth(1); c.rect(30, 30, w - 60, h - 60)
    for x, y in [(30, 30), (w - 30, 30), (30, h - 30), (w - 30, h - 30)]:
        c.setFillColor(NAVY); c.circle(x, y, 4, fill=1, stroke=0)

def participation(s, name, cert_id, issued):
    buf = io.BytesIO(); w, h = landscape(A4); c = canvas.Canvas(buf, pagesize=(w, h)); border(c, w, h)
    centered(c, "KRISHNA'S TUTORIALS IN PATHOLOGY", h - 86, F_HEAD, 15, SILVER)
    centered(c, "CERTIFICATE OF PARTICIPATION", h - 128, F_HEADB, 30, NAVY)
    c.setStrokeColor(SILVER); c.line(w/2 - 110, h - 142, w/2 + 110, h - 142)
    centered(c, "This is to certify that", h - 180, F_ITAL, 16)
    sz = fit(c, name, F_HEADB, 34, w - 160); centered(c, name, h - 228, F_HEADB, sz, NAVY)
    c.setStrokeColor(SILVER); c.line(120, h - 240, w - 120, h - 240)
    centered(c, "has participated in", h - 272, F_ITAL, 16)
    t = s["title"]; centered(c, t, h - 306, F_HEAD, fit(c, t, F_HEAD, 22, w - 160), INK)
    sub = f'{s["case_count"]} {s["case_type"]} cases with expert discussion'
    if s.get("cpd_points"): sub += f'  |  CPD {s["cpd_points"]} points'
    centered(c, sub, h - 332, F_BODY, 14)
    sig(c, "mentor.png", w * 0.28, 118, s["mentor_name"], s["mentor_role"])
    sig(c, "organizer.png", w * 0.72, 118, s["evaluator_name"], s["evaluator_role"])
    c.setFont(F_BODY, 10); c.setFillColor(SILVER); c.drawString(48, 46, f"Certificate ID {cert_id}"); c.drawCentredString(w/2, 46, f"Issued {issued}")
    c.drawRightString(w - 48, 46, f"Verify at {SITE.replace('https://','')}/verify.html")
    c.showPage(); c.save(); return buf.getvalue()

def eqa_report(s, name, cert_id, issued, cases, scores, answers, keys, stats):
    buf = io.BytesIO(); w, h = A4; c = canvas.Canvas(buf, pagesize=A4)
    def head():
        c.setFillColor(NAVY); c.rect(0, h - 90, w, 90, fill=1, stroke=0)
        c.setFillColor(white); c.setFont(F_HEAD, 11); c.drawString(40, h - 34, "KRISHNA'S TUTORIALS IN PATHOLOGY")
        c.setFont(F_HEADB, 20); c.drawString(40, h - 62, "EQA Performance Report")
        c.setFont(F_BODY, 11); c.drawRightString(w - 40, h - 34, s["title"]); c.drawRightString(w - 40, h - 52, f"Report ID {cert_id}")
    head(); y = h - 120
    c.setFillColor(INK); c.setFont(F_HEADB, 15); c.drawString(40, y, name); y -= 18
    tot = sum(float(x["score"]) for x in scores); mx = sum(float(x["max_score"]) for x in scores) or 1
    c.setFont(F_BODY, 12); c.drawString(40, y, f"Issued {issued}   |   Score {tot:g} of {mx:g}   |   {round(100*tot/mx)} percent"); y -= 14
    if stats.get("n"): c.drawString(40, y, f"Cohort of {stats['n']} delegates: average {stats['avg']:.1f} percent, your rank {stats['rank']} of {stats['n']}"); y -= 10
    y -= 14
    cols = [40, 78, 250, 410, 505]
    def row_head(y):
        c.setFillColor(SOFT); c.rect(36, y - 6, w - 72, 20, fill=1, stroke=0); c.setFillColor(NAVY); c.setFont(F_HEADB, 9)
        for x, t in zip(cols, ["SLIDE", "YOUR DIAGNOSIS", "EXPECTED DIAGNOSIS", "SCORE", "COHORT"]): c.drawString(x, y, t)
        return y - 20
    y = row_head(y)
    for cs in cases:
        n = cs["slide_no"]; a = next((x for x in answers if x["slide_no"] == n), {}); sc = next((x for x in scores if x["slide_no"] == n), None)
        k = keys.get(n, {}); mine = (a.get("diagnosis") or "—")[:44]; key = (k.get("answer_key") or "")[:44]
        if y < 80: c.showPage(); head(); y = row_head(h - 120)
        c.setFont(F_BODY, 10.5); c.setFillColor(INK)
        c.drawString(cols[0] + 6, y, str(n)); c.drawString(cols[1], y, mine); c.drawString(cols[2], y, key)
        full = sc and float(sc["score"]) >= float(sc["max_score"]); c.setFillColor(HexColor("#1b7a43") if full else HexColor("#a33a2c"))
        c.drawString(cols[3], y, f'{float(sc["score"]):g} / {float(sc["max_score"]):g}' if sc else "")
        c.setFillColor(INK); pc = stats.get("slide_pct", {}).get(n); c.drawString(cols[4], y, f"{pc}% right" if pc is not None else "")
        if sc and sc.get("comment"):
            y -= 13; c.setFont(F_ITAL, 9.5); c.setFillColor(SILVER); c.drawString(cols[1], y, sc["comment"][:100])
        y -= 17; c.setStrokeColor(SOFT); c.line(36, y + 10, w - 36, y + 10)
    c.setFont(F_ITAL, 10); c.setFillColor(SILVER); c.drawString(40, 40, f'Evaluated by {s["evaluator_name"]}. Verify at {SITE.replace("https://","")}/verify.html')
    c.showPage(); c.save(); return buf.getvalue()

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--session", required=True); ap.add_argument("--eqa", action="store_true"); ap.add_argument("--only"); ap.add_argument("--dry-run", action="store_true"); ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    if not (URL and KEY): sys.exit("Set SUPABASE_URL and SUPABASE_SERVICE_KEY")
    s = get("sessions", code=f"eq.{a.session}", select="*")[0]
    regs = get("registrations", session_id=f"eq.{s['id']}", status="eq.registered", payment_status="in.(paid,waived)", select="id,user_id,created_at,eqa_participant,profiles(full_name,certificate_name,email),certificates(kind,cert_id)", order="created_at")
    if a.only: regs = [r for r in regs if r["profiles"]["email"].lower() == a.only.lower()]
    existing = {(r["id"], x["kind"]): x["cert_id"] for r in regs for x in r["certificates"]}
    allc = get("certificates", cert_id=f"like.%-{s['code']}-%", select="cert_id")
    nums = [int(m.group(1)) for x in allc if (m := re.search(r"-(\d+)$", x["cert_id"]))]; nxt = max(nums, default=0) + 1
    cases = get("session_cases", session_id=f"eq.{s['id']}", order="slide_no", select="slide_no")
    keys = {k["slide_no"]: k for k in get("case_keys", session_id=f"eq.{s['id']}", select="*")} if cases else {}
    sid = s["id"]
    all_regs = get("registrations", session_id=f"eq.{sid}", select="id")
    ids_csv = ",".join(r["id"] for r in all_regs)
    all_scores = get("scores", registration_id=f"in.({ids_csv})", select="*") if (a.eqa and all_regs) else []
    totals = {}
    for x in all_scores: totals.setdefault(x["registration_id"], [0, 0]); totals[x["registration_id"]][0] += float(x["score"]); totals[x["registration_id"]][1] += float(x["max_score"])
    pct = {k: 100 * v[0] / (v[1] or 1) for k, v in totals.items()}
    slide_pct = {}
    for n in {x["slide_no"] for x in all_scores}:
        ss = [x for x in all_scores if x["slide_no"] == n]; slide_pct[n] = round(100 * sum(1 for x in ss if float(x["score"]) >= float(x["max_score"])) / len(ss))
    out = HERE / "out" / s["code"]; out.mkdir(parents=True, exist_ok=True)
    from datetime import date; issued = date.today().strftime("%d %B %Y")
    made = 0
    for r in regs:
        p = r["profiles"]; name = (p.get("certificate_name") or p["full_name"]).strip()
        jobs = [("participation", "KTP")]
        if a.eqa and r["eqa_participant"] and r["id"] in totals: jobs.append(("eqa_report", "EQA"))
        base = existing.get((r["id"], "participation"))
        num = int(re.search(r"(\d+)$", base).group(1)) if base else None
        for kind, pre in jobs:
            cid = existing.get((r["id"], kind))
            if cid and not a.force: continue
            if not cid:
                if num is None: num = nxt; nxt += 1
                cid = f"{s['cert_prefix'] if kind=='participation' else 'EQA'}-{s['code']}-{num:03d}"
            if kind == "participation": pdf = participation(s, name, cid, issued)
            else:
                mine = [x for x in all_scores if x["registration_id"] == r["id"]]
                ans = get("answers", registration_id=f"eq.{r['id']}", select="slide_no,diagnosis")
                rank = 1 + sum(1 for v in pct.values() if v > pct[r["id"]])
                pdf = eqa_report(s, name, cid, issued, cases, mine, ans, keys, {"n": len(pct), "avg": sum(pct.values()) / len(pct), "rank": rank, "slide_pct": slide_pct})
            (out / f"{cid}_{re.sub(r'[^A-Za-z0-9]+','_',name)}.pdf").write_bytes(pdf)
            if not a.dry_run:
                path = f"{r['user_id']}/{cid}.pdf"; put_file(path, pdf)
                upsert("certificates", [{"registration_id": r["id"], "cert_id": cid, "kind": kind, "storage_path": path}], "registration_id,kind")
            made += 1; print("made", cid, name)
    print(f"Done. {made} files written to {out}" + (" (dry run, nothing uploaded)" if a.dry_run else " and uploaded"))
if __name__ == "__main__": main()
