#!/usr/bin/env python3
"""Poka-yoke ellenőrzés az élesítés előtt. Hibánál nem-nulla kilépési kóddal áll meg."""
import re, subprocess, sys, tempfile, os
err = []
def fail(m): err.append(m); print('❌', m)
def ok(m): print('✅', m)

idx = open('index.html', encoding='utf-8').read()
tpl = open('index.template.html', encoding='utf-8').read()

# 1) adat: zárójel-egyensúly és téglaszám
a = idx.find('const excelData = [')
b = idx.find('\n\n\n// Budapest dátum', a)
if a < 0 or b < 0: fail('excelData blokk nem található')
else:
    arr = idx[a:b]
    if arr.count('{') != arr.count('}'): fail('excelData: { } nem egyezik')
    n = len(re.findall(r'"TiSZa ígéret":', arr))
    if n < 100: fail(f'túl kevés tégla: {n}')
    else: ok(f'{n} tégla')
    titles = re.findall(r'"TiSZa ígéret":\s*"((?:[^"\\]|\\.)*)"', arr)
    dup = {t for t in titles if titles.count(t) > 1}
    if dup: fail(f'duplikált tégla-címek: {sorted(dup)[:3]}')
    else: ok('nincs duplikált cím')

# 2) sablon: pontosan egy placeholder, az index-ben egy sem
if tpl.count('__DATA_PLACEHOLDER__') != 1: fail('index.template.html: a placeholder száma nem 1')
if '__DATA_PLACEHOLDER__' in idx: fail('index.html-ben bent maradt a placeholder')

# 3) minden inline script szintaxisa
bad = 0
for i, x in enumerate(re.findall(r'<script(?![^>]*src)(?![^>]*ld\+json)[^>]*>(.*?)</script>', idx, re.S)):
    with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False, encoding='utf-8') as f:
        f.write(x); p = f.name
    r = subprocess.run(['node', '--check', p], capture_output=True, text=True); os.unlink(p)
    if r.returncode: bad += 1; fail(f'script #{i} szintaxishiba: {r.stderr.strip().splitlines()[0][:120]}')
if not bad: ok('scriptek szintaxisa rendben')

# 4) privát adat ne kerüljön a publikus repóba
for f in ('notify.html', 'subscribers.json'):
    t = open(f, encoding='utf-8').read()
    mails = [m for m in re.findall(r'[\w.+-]+@[\w-]+\.[\w.]+', t) if not m.endswith('example.com')]
    if mails: fail(f'{f}: email cím a publikus repóban ({len(mails)} db)')
ok('privát adat ellenőrzés lefutott')

sys.exit(1 if err else 0)
