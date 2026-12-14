#!/usr/bin/env python3
"""Reads the official monthly petrol 95 price (inland + coast) from news feeds and writes data/fuel.json.
Runs daily in GitHub Actions. Fails loudly (=> GitHub e-mails the owner) when the stored price is over 40 days old."""
import json, re, sys, html, datetime, urllib.request, xml.etree.ElementTree as ET

FEEDS = ["https://businesstech.co.za/news/energy/feed/", "https://www.carmag.co.za/feed/",
         "https://businesstech.co.za/news/feed/", "https://www.autotrader.co.za/cars/news-and-advice/feed/", "https://www.carmag.co.za/news/industry-news/feed/", "https://www.timeslive.co.za/motoring/rss/", "https://www.sanews.gov.za/rss.xml"]
OUT = "data/fuel.json"
MONTHS = "january february march april may june july august september october november december".split()

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Easy2 fuel price check)"})
    return urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "replace")

def text_of(s):
    s = re.sub(r"<(script|style)[\s\S]*?</\1>", " ", s)
    s = re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", html.unescape(s))

def num(x): return float(x.replace(",", "."))

def price_after(txt, key, nxt_keys):
    """First 'Petrol 95' price in a segment that starts at an occurrence of key (and ends at the next key)."""
    low = txt.lower(); start = 0
    while True:
        i = low.find(key, start)
        if i < 0: return None
        start = i + 1
        seg = txt[i:i + 700]
        for k in nxt_keys:
            j = seg.lower().find(k, len(key))
            if j > 0: seg = seg[:j]
        m = re.search(r"95[^0-9]{0,40}?R\s?(\d{2}[.,]\d{2})(?:\s*\|?\s*R\s?(\d{2}[.,]\d{2}))?", seg, re.I)
        if m: return num(m.group(2) or m.group(1))

def diesel_after(txt, key, nxt_keys):
    """First 'Diesel 0.005% / 50ppm' price in a segment starting at key (the month's price is the last one on a table row)."""
    low = txt.lower(); start = 0
    while True:
        i = low.find(key, start)
        if i < 0: return None
        start = i + 1
        seg = txt[i:i + 900]
        for k in nxt_keys:
            j = seg.lower().find(k, len(key))
            if j > 0: seg = seg[:j]
        m = re.search(r"(?:0[.,]005\s?%|50\s?ppm)[^R]{0,70}?R\s?(\d{2}[.,]\d{2})(?:\s*\|?\s*R\s?(\d{2}[.,]\d{2}))?", seg, re.I)
        if m: return num(m.group(2) or m.group(1))

def parse_diesel(txt):
    inl = diesel_after(txt, "inland", ["coast"]); co = diesel_after(txt, "coast", ["inland"])
    if inl is None or co is None: return None
    if not (12 <= inl <= 50 and 12 <= co <= 50 and 0 <= inl - co <= 3.5): return None
    return inl, co

def parse(txt):
    inland = price_after(txt, "inland", ["coast"])
    coast = price_after(txt, "coast", ["inland"])
    if inland is None or coast is None: return None
    if not (12 <= coast <= 45 and 12 <= inland <= 45 and 0 <= inland - coast <= 2.5): return None
    return inland, coast

def effective(txt, fallback):
    m = re.search(r"(\d{1,2})\s+(%s)\s+(\d{4})" % "|".join(MONTHS), txt, re.I)
    if m:
        try: return datetime.date(int(m.group(3)), MONTHS.index(m.group(2).lower()) + 1, int(m.group(1)))
        except ValueError: pass
    return fallback

cur = json.load(open(OUT))
today = datetime.date.today()
best = None
for f in FEEDS:
    try:
        root = ET.fromstring(get(f))
    except Exception as e:
        print("feed failed", f, e); continue
    for it in root.iter("item"):
        title = (it.findtext("title") or "")
        print("item:", title[:90])
        if not re.search(r"(fuel|petrol)\W+prices?|prices?\W+(for|of|in)\W+(petrol|fuel)", title, re.I): continue
        if re.search(r"forecast|expected|could|predict|projection|early data|mid-month|looking", title, re.I): continue
        body = it.findtext("{http://purl.org/rss/1.0/modules/content/}encoded") or it.findtext("description") or ""
        txt = text_of(body)
        if len(txt) < 600:
            try: txt = text_of(get(it.findtext("link")))
            except Exception as e: print("article failed", title, e); continue
        pr = parse(txt)
        pub = it.findtext("pubDate") or ""
        try: pd = datetime.datetime.strptime(pub[:25], "%a, %d %b %Y %H:%M:%S").date()
        except Exception: pd = today
        print("candidate:", title, pr, pd)
        if not pr: continue
        eff = effective(txt, pd)
        if (today - eff).days > 45: continue
        dz = parse_diesel(txt)
        if best is None or eff > best[0]: best = (eff, pr, f, title, dz)

if best:
    eff, (inl, co), f, title, dz = best
    new = {"inland": inl, "coast": co, "effective": eff.isoformat(), "month": eff.strftime("%Y-%m"),
           "source": title[:80], "checked": today.isoformat()}
    if dz: new["diesel"] = {"inland": dz[0], "coast": dz[1], "grade": "0.005% (50ppm), wholesale"}
    elif cur.get("diesel") and cur.get("month") == new["month"]: new["diesel"] = cur["diesel"]
    if eff.isoformat() >= cur.get("effective", ""):
        if (inl, co) != (cur["inland"], cur["coast"]) or eff.isoformat() != cur["effective"] or new.get("diesel") != cur.get("diesel"):
            print("updated:", new)
        else:
            new["source"] = cur["source"]
        json.dump(new, open(OUT, "w"), ensure_ascii=False)
        open(OUT, "a").write("\n")
else:
    print("no newer official price found")

age = (today - datetime.date.fromisoformat(json.load(open(OUT))["effective"])).days
print("stored price is", age, "days old")
if age > 40:
    print("ERROR: price is over 40 days old - the automatic check is not finding the new price"); sys.exit(1)
