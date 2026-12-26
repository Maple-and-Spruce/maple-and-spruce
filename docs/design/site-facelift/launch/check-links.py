"""Find broken links and missing #anchors on every page. Usage: python3 check-links.py https://site"""
import sys,re,subprocess,html,concurrent.futures as f,collections
S=sys.argv[1].rstrip('/')
xml=subprocess.run(['curl','-s','https://mapleandsprucefolkarts.com/sitemap.xml'],capture_output=True,text=True).stdout
ps=[re.sub(r'^https://[^/]*','',u) or '/' for u in re.findall(r'<loc>([^<]*)',xml)]
def g(p):return p,subprocess.run(['curl','-s','-L',S+p],capture_output=True,text=True).stdout
with f.ThreadPoolExecutor(8) as x:pages=dict(x.map(g,ps))
use=collections.defaultdict(lambda:collections.defaultdict(list))
for p,h in pages.items():
    h=re.sub(r'<script\b.*?</script>','',h,flags=re.S)
    for m in re.finditer(r'<a\b([^>]*)href="([^"]*)"([^>]*)>(.*?)</a>',h,re.S):
        u=html.unescape(m[2]).split('#')[0].split('?')[0]
        u=re.sub(r'^https://(www\.)?mapleandsprucefolkarts\.com','',u)
        if u.startswith('/'):use[u][re.sub(r'\s+',' ',re.sub('<[^>]+>','',m[4])).strip()[:30]+' .'+(re.search(r'class="([^"]*)',m[1]+m[3]) or ['',''])[1][:40]].append(p)
def c(u):return u,subprocess.run(['curl','-s','-L','-o','/dev/null','-w','%{http_code}',S+u],capture_output=True,text=True).stdout
with f.ThreadPoolExecutor(8) as x:r=list(x.map(c,use))
print(len(pages),'pages,',len(r),'distinct links')
for u,k in r:
    if k!='200':
        print(k,u)
        for t,pp in use[u].items():print('    ',repr(t),len(pp),'pages',sorted(set(pp))[:8])

anch=collections.defaultdict(set)
for p,h in pages.items():
    b=re.sub(r'<script\b.*?</script>','',h,flags=re.S)
    for m in re.finditer(r'href="([^"#]*)#([\w-]+)"',b):
        t=re.sub(r'^https://(www\.)?mapleandsprucefolkarts\.com','',m[1]) or p
        if t in pages:anch[(t,m[2])].add(p)
print(len(anch),'anchors checked')
for (t,a),pp in anch.items():
    if 'id="'+a+'"' not in pages[t] and a!='news':print('MISSING anchor',t+'#'+a,'from',len(pp),'pages',sorted(pp)[:3])
