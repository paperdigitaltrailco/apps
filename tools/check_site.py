#!/usr/bin/env python3
"""Release gate for paperdigitaltrailco.github.io/apps (ledger rows E1, E2, E4).

Fails (exit 1) when:
  E1  a public (indexable) page lacks the GoatCounter snippet, or a shop link on it
      lacks a data-goatcounter-click="etsy-click-..." event;
  E1  a noindex page (paid buyer apps, root) loads analytics: the apps promise privacy;
  E2  any page links a listing or the shop through www.etsy.com instead of the
      Share & Save form paperdigitaltrailco.etsy.com (4% fee credit).
With --pipeline DIR (the scratch shop/ folder) it also checks:
  E2  every pin link in pipeline/pins-posting.json uses the Share & Save form;
  E4  every listing in listings/*.md records its silent walkthrough video.
Runs in CI (.github/workflows/site-check.yml) and in the local pre-push hook.
"""
import json, pathlib, re, sys

GC = 'data-goatcounter="https://paperdigitaltrailco.goatcounter.com/count"'
SHOP = 'paperdigitaltrailco.etsy.com'
RAW_ETSY = re.compile(r'(?:www\.)?etsy\.com/(?:listing/\d|shop/PaperDigitalTrailCo)', re.I)
A_TAG = re.compile(r'<a\b[^>]*>', re.I)

def check_site(root):
    errs = []
    for f in sorted(root.rglob('*.html')):
        rel = f.relative_to(root)
        if rel.parts[0].startswith('.') or re.fullmatch(r'google[0-9a-f]+\.html', f.name):
            continue
        s = f.read_text(encoding='utf-8', errors='replace')
        noindex = re.search(r'<meta[^>]+name="robots"[^>]+noindex', s, re.I)
        for m in RAW_ETSY.finditer(s):
            start = max(0, m.start() - 30)
            if SHOP not in s[start:m.end()]:
                errs.append(f'{rel}: raw Etsy link "{s[start:m.end()+20]}" - use https://{SHOP}/... (Share & Save)')
        if noindex:
            if 'goatcounter' in s.lower():
                errs.append(f'{rel}: noindex buyer page loads analytics (privacy promise)')
            continue
        if GC not in s:
            errs.append(f'{rel}: public page without the GoatCounter snippet')
        for a in A_TAG.findall(s):
            if SHOP in a and not re.search(r'data-goatcounter-click="etsy-click-[\w-]+"', a):
                errs.append(f'{rel}: shop link without data-goatcounter-click="etsy-click-...": {a[:120]}')
    return errs

def check_pipeline(shop):
    errs = []
    pins = shop / 'pipeline' / 'pins-posting.json'
    for i, p in enumerate(json.loads(pins.read_text())):
        link = p.get('link', '')
        if 'etsy.com' in link and SHOP not in link:
            errs.append(f'pins-posting.json[{i}]: link {link} is not a Share & Save ({SHOP}) link')
    for md in sorted((shop / 'listings').glob('*.md')):
        t = md.read_text()
        if 'LIVE' in t and not re.search(r'^Video: \S+\.mp4', t, re.M):
            errs.append(f'listings/{md.name}: live listing without a "Video: <file>.mp4" line (silent 5-15 s walkthrough)')
    return errs

def main(argv):
    root = pathlib.Path(__file__).resolve().parent.parent
    errs = check_site(root)
    if '--pipeline' in argv:
        errs += check_pipeline(pathlib.Path(argv[argv.index('--pipeline') + 1]).resolve())
    for e in errs:
        print('FAIL', e)
    print(f'check_site: {"FAILED" if errs else "OK"} ({len(errs)} problem(s))')
    return 1 if errs else 0

if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
