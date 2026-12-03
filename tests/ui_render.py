import os
import tempfile
# Renders EVERY question in every view and checks for overflow / clipped text
import json, sys
from playwright.sync_api import sync_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3460/"
CHECK = """(sel)=>{const de=document.documentElement,bad=[];
 if(de.scrollHeight>innerHeight+2)bad.push('vscroll+'+(de.scrollHeight-innerHeight));
 if(de.scrollWidth>innerWidth+2)bad.push('hscroll+'+(de.scrollWidth-innerWidth));
 document.querySelectorAll(sel).forEach(e=>{if(e.offsetParent&&(e.scrollWidth>e.clientWidth+2))bad.push('text:'+e.textContent.slice(0,40))});
 return bad}"""
PROJ = [(1920, 1080), (1366, 768), (1280, 720), (1024, 768)]
PHONES = [(320, 568, "iPhone SE 1"), (360, 740, "Android small"), (375, 667, "iPhone 8"), (390, 844, "iPhone 14"), (844, 390, "Landscape")]
fails = {}
def note(view, size, item, bad):
    if bad: fails.setdefault(f"{view} {size}", []).append((item, bad))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
    errs = []
    for (w, h) in PROJ:
        pg = b.new_page(viewport={"width": w, "height": h}); pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(URL); pg.wait_for_timeout(300)
        note("Start", f"{w}x{h}", "start page", [x for x in pg.evaluate(CHECK, ".quiz,.mpBtn") if not x.startswith("vscroll")])
        n = pg.evaluate("POOL.length")
        # single player: question + longest explanation (state after answering)
        pg.evaluate("startGame('c1')")
        for i in range(n):
            bad = pg.evaluate("""([i,chk])=>{const [level,cat,q,ans,expl]=POOL[i];S.level=14;S.qs[14]={level,cat,q,answers:ans,correct:0,expl};showQuestion();
              showFeedback('bad','✘ Leider falsch. Richtig ist A: '+ans[0]);setActions([['Ergebnis anzeigen',()=>{},'gold']]);return (0,eval)('('+chk+')')('#game .answer .txt,#game .question .inner')}""", [i, CHECK])
            note("Single player", f"{w}x{h}", POOL_Q := pg.evaluate(f"POOL[{i}][2]"), bad)
        # host: reveal (tallest state) with counters
        for i in range(n):
            bad = pg.evaluate("""([i,chk])=>{const [level,cat,q,ans,expl]=POOL[i];
              renderHost({t:'state',role:'host',phase:'reveal',pin:'123456',quizName:'x',idx:14,total:15,players:[],question:{q,answers:ans,level,cat:CATS[cat]},answered:120,online:120,correct:0,expl,counts:[118,1,1,0]});
              return (0,eval)('('+chk+')')('#host .answer .txt,#host .question .inner')}""", [i, CHECK])
            note("Host reveal", f"{w}x{h}", pg.evaluate(f"POOL[{i}][2]"), bad)
        # lobby with 120 long names, leaderboard, podium
        bad = pg.evaluate("""(chk)=>{renderHost({t:'state',role:'host',phase:'lobby',pin:'123456',quizName:'Bis C1 (A2 → C1)',idx:0,total:15,
            players:Array.from({length:120},(_,i)=>({name:'WWWWWWWWWWWW'+String(i).padStart(4,'0'),online:i%7!==0}))});
            const r=(0,eval)('('+chk+')')('.chip'); const s=document.querySelector('#hStart').getBoundingClientRect();
            if(s.bottom>innerHeight)r.push('Startknopf unsichtbar'); return r}""", CHECK)
        note("Lobby 120 players", f"{w}x{h}", "lobby", bad)
        board = "Array.from({length:120},(_,i)=>({name:'WWWWWWWWWWWWWWWW',score:15000-i*100,gained:999}))"
        bad = pg.evaluate("(chk)=>{renderHost({t:'state',role:'host',phase:'board',pin:'1',quizName:'',idx:3,total:15,players:[],board:" + board + "});const r=(0,eval)('('+chk+')')('.brow .nm');const n=document.querySelector('#hNext').getBoundingClientRect();if(n.bottom>innerHeight)r.push('Weiter-Knopf unsichtbar');return r}", CHECK)
        note("Leaderboard", f"{w}x{h}", "board", [x for x in bad if not x.startswith("text:")])
        bad = pg.evaluate("(chk)=>{renderHost({t:'state',role:'host',phase:'final',pin:'1',quizName:'',idx:14,total:15,players:[],board:" + board + "});const r=(0,eval)('('+chk+')')('.xx');const n=document.querySelector('#hMenu').getBoundingClientRect();if(n.bottom>innerHeight)r.push('menu button not visible');return r}", CHECK)
        note("Podium", f"{w}x{h}", "final", bad)
        pg.screenshot(path=f"{tempfile.gettempdir()}/ui_final_{w}.png")
        pg.close()
    # phone views
    for (w, h, label) in PHONES:
        pg = b.new_page(viewport={"width": w, "height": h}, is_mobile=w < h, has_touch=True); pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(URL); pg.wait_for_timeout(300)
        n = pg.evaluate("POOL.length")
        for i in range(n):
            bad = pg.evaluate("""([i,chk])=>{const [level,cat,q,ans,expl]=POOL[i];
              renderPlayer({t:'state',role:'player',phase:'question',pin:'1',name:'WWWWWWWWWWWWWWWW',score:12345,rank:1,count:120,idx:14,total:15,fiftyUsed:false,question:{q,answers:ans,level,cat:CATS[cat]},answer:null,removed:[],remainingMs:10000,limitMs:20000});
              const r=(0,eval)('('+chk+')')('.pBtn .tx,.pQ').filter(x=>!x.startsWith('vscroll'));
              const f=document.querySelector('#pFifty').getBoundingClientRect(); const lastBtn=document.querySelectorAll('.pBtn')[3].getBoundingClientRect();
              if(lastBtn.bottom>innerHeight)r.push('answer D below the screen edge ('+Math.round(lastBtn.bottom)+'>'+innerHeight+')');
              renderPlayer({t:'state',role:'player',phase:'reveal',pin:'1',name:'x',score:12345,rank:118,count:120,idx:14,total:15,fiftyUsed:true,question:{q,answers:ans,level,cat:CATS[cat]},answer:1,removed:[],correct:0,gained:0,expl});
              (0,eval)('('+chk+')')('.pInfo,.feedback').filter(x=>x.startsWith('hscroll')||x.startsWith('text')).forEach(x=>r.push('reveal '+x));
              return r}""", [i, CHECK])
            note("Phone", f"{label} {w}x{h}", pg.evaluate(f"POOL[{i}][2]"), bad)
        # join page
        pg.evaluate("show('player');sub('player','pJoin')")
        note("Phone join", f"{label} {w}x{h}", "join", [x for x in pg.evaluate(CHECK, ".field input") if not x.startswith("vscroll")])
        pg.close()
    b.close()
total = sum(len(v) for v in fails.values())
print("Page errors (JS):", errs or "none")
print("Total problems:", total)
for k, v in fails.items():
    print(f"\n[{k}] {len(v)} problem(s)")
    for item, bad in v[:6]: print("   -", item[:70], "->", bad[:3])
