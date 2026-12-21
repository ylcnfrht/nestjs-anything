// The live UI: one self-contained page (no CDN, no build). Everything recorded is untrusted text: it is only
// ever inserted escaped. Note: this is a JS template literal, so the page avoids backticks and dollar-brace.
export const PAGE = /* html */ `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#07080b">
<title>nestjs-anything · live</title>
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='7' fill='%23e0234e'/><path d='M9 22V10l7 7 7-7v12' stroke='white' stroke-width='3' fill='none' stroke-linecap='round' stroke-linejoin='round'/></svg>">
<style>
:root {
  --bg:#07080b; --bg1:#0b0d12; --card:#0f1218; --card2:#141821; --card3:#1a1f2a; --line:#1e2430; --line2:#2a3140;
  --text:#eef0f5; --muted:#a0a8b9; --dim:#6b7488;
  --red:#e0234e; --red2:#ff4d73; --red3:#ff8fa8; --green:#3ecf8e; --amber:#f5b14c; --blue:#7aa2ff; --violet:#c08bff; --cyan:#5fd4e6;
  --mono: ui-monospace, "SF Mono", "JetBrains Mono", "Cascadia Code", Menlo, Consolas, monospace;
  --sans: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
  --r:14px;
}
* { box-sizing:border-box; }
html { scroll-behavior:smooth; scroll-padding-top:66px; }
body { margin:0; background:var(--bg); color:var(--text); font:14px/1.5 var(--sans); -webkit-font-smoothing:antialiased; }
body::before { content:""; position:fixed; left:30%; top:-380px; width:1100px; height:700px; pointer-events:none; z-index:0;
  background:radial-gradient(closest-side, rgba(224,35,78,.16), rgba(224,35,78,.04) 60%, transparent); }
code { font-family:var(--mono); font-size:.92em; background:var(--card2); border:1px solid var(--line); border-radius:5px; padding:0 5px; color:#e6e9f0; word-break:break-word; }
:focus-visible { outline:2px solid var(--red2); outline-offset:2px; border-radius:6px; }
button { font:inherit; color:inherit; }
.mut { color:var(--muted); } .dim { color:var(--dim); }
.ok { color:var(--green); } .bad { color:var(--red2); } .warn { color:var(--amber); }

/* shell: one top bar with the tabs, as on the landing page */
.dot { width:7px; height:7px; border-radius:50%; background:var(--dim); flex:none; }
.dot.on { background:var(--green); animation:pulse 1.8s infinite; }
@keyframes pulse { 0% { box-shadow:0 0 0 0 rgba(62,207,142,.55); } 70%,100% { box-shadow:0 0 0 7px rgba(62,207,142,0); } }
.top { position:sticky; top:0; z-index:5; display:flex; align-items:center; gap:12px; min-height:52px; padding:0 24px;
  background:rgba(7,8,11,.82); backdrop-filter:blur(14px); -webkit-backdrop-filter:blur(14px); border-bottom:1px solid var(--line); }
.brand { display:flex; align-items:center; gap:9px; font-weight:750; font-size:14px; letter-spacing:-.01em; white-space:nowrap; }
.brand svg { width:22px; height:22px; flex:none; }
.livepill { display:inline-flex; align-items:center; gap:6px; font:700 10.5px var(--mono); letter-spacing:.05em; color:var(--dim); border:1px solid var(--line2); border-radius:99px; padding:2px 9px; white-space:nowrap; }
.livepill.on { color:var(--green); border-color:rgba(62,207,142,.4); }
.proj { color:var(--dim); font:12px var(--mono); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
.tabs { margin-left:auto; display:flex; gap:2px; overflow-x:auto; scrollbar-width:none; }
.tabs::-webkit-scrollbar { display:none; }
.tabs a { color:var(--dim); text-decoration:none; font-size:12.5px; font-weight:600; padding:6px 10px; border-radius:8px; white-space:nowrap; transition:color .15s, background .15s; }
.tabs a:hover { color:var(--text); }
.tabs a.on { color:var(--text); background:var(--card2); }
.wrap { position:relative; z-index:1; }
main { max-width:1480px; margin:0 auto; padding:20px 24px 80px; display:grid; gap:14px; }
.cols { display:grid; grid-template-columns:minmax(0,1.25fr) minmax(0,1fr) minmax(0,1fr); gap:14px; align-items:start; }
.colm { display:grid; gap:14px; min-width:0; }

.card { background:linear-gradient(180deg, var(--card), var(--bg1)); border:1px solid var(--line); border-radius:var(--r); min-width:0; position:relative; }
.card.col { display:flex; flex-direction:column; }
.card::after { content:""; position:absolute; inset:0; border-radius:inherit; pointer-events:none; box-shadow:inset 0 1px 0 rgba(255,255,255,.035); }
.ch { display:flex; align-items:center; gap:10px; padding:11px 14px; border-bottom:1px solid var(--line); min-height:42px; }
.ch h2 { margin:0; font:650 11px var(--sans); text-transform:uppercase; letter-spacing:.07em; color:var(--muted); }
.ch .aside { margin-left:auto; font:11px var(--mono); color:var(--dim); text-align:right; }
.ch .aside b { color:var(--muted); font-weight:600; }
.cb { padding:12px 14px; }
.eyebrow { font:600 11px var(--mono); color:var(--dim); letter-spacing:.06em; text-transform:uppercase; }

/* hero */
.hero { display:grid; grid-template-columns:auto minmax(0,1fr); gap:22px; align-items:center; padding:16px 20px; overflow:hidden; }
.ring { position:relative; width:124px; height:124px; flex:none; }
.ring svg { width:100%; height:100%; transform:rotate(-90deg); }
.ring circle { fill:none; stroke-width:12; }
.ring .trk { stroke:var(--card3); }
.ring .rdy { stroke:rgba(62,207,142,.22); stroke-linecap:round; }
.ring.anim .rdy, .ring.anim .val { transition:stroke-dashoffset .9s cubic-bezier(.2,.7,.2,1); }
.ring .val { stroke:url(#gRing); stroke-linecap:round; filter:drop-shadow(0 0 6px rgba(255,77,115,.45)); }
.ring.done .val { stroke:var(--green); filter:drop-shadow(0 0 6px rgba(62,207,142,.45)); }
.ring .in { position:absolute; inset:0; display:grid; place-content:center; text-align:center; }
.ring .pct { font-size:30px; font-weight:820; letter-spacing:-.04em; line-height:1; font-variant-numeric:tabular-nums; }
.ring .pct small { font-size:16px; color:var(--muted); font-weight:700; margin-left:1px; }
.ring .lbl { font:600 10px var(--mono); letter-spacing:.06em; color:var(--dim); margin-top:4px; }
.hinfo { display:grid; gap:8px; min-width:0; }
.hrow { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.verdict { display:inline-flex; align-items:center; gap:6px; font:700 10.5px var(--mono); letter-spacing:.06em; text-transform:uppercase; padding:2px 9px; border-radius:99px; border:1px solid; }
.verdict::before { content:""; width:6px; height:6px; border-radius:50%; background:currentColor; box-shadow:0 0 10px currentColor; }
.v-checked { color:var(--green); background:rgba(62,207,142,.1); border-color:rgba(62,207,142,.35); }
.v-review { color:var(--amber); background:rgba(245,177,76,.1); border-color:rgba(245,177,76,.35); }
.v-incomplete { color:var(--blue); background:rgba(122,162,255,.1); border-color:rgba(122,162,255,.35); }
.v-blocked { color:var(--red2); background:rgba(224,35,78,.12); border-color:rgba(255,77,115,.4); }
.htitle { font-size:18px; font-weight:750; letter-spacing:-.02em; line-height:1.2; margin:0; }
.since { font:12px var(--mono); color:var(--dim); }
.since b { color:var(--muted); font-weight:500; }
.cmd { display:flex; align-items:center; gap:10px; background:#08090d; border:1px solid var(--line2); border-radius:9px; padding:4px 4px 4px 10px; min-width:0; margin-top:4px; }
.cmd .pr { color:var(--red2); font:600 11px var(--mono); flex:none; user-select:none; }
.cmd code { flex:1; min-width:0; background:none; border:0; padding:0; font-size:12px; color:#cdd3df; white-space:nowrap; overflow-x:auto; scrollbar-width:none; }
.cmd code::-webkit-scrollbar { display:none; }
.copy { flex:none; font:600 11.5px var(--sans); background:var(--card2); border:1px solid var(--line2); border-radius:7px; padding:4px 10px; cursor:pointer; color:var(--text); transition:border-color .15s, color .15s; }
.copy:hover { border-color:var(--muted); }
.copy.done { color:var(--green); border-color:rgba(62,207,142,.5); }
.pbar { display:flex; height:8px; border-radius:99px; overflow:hidden; background:var(--card3); gap:2px; margin-top:4px; }
.pbar span { height:100%; transition:width .6s; border-radius:2px; }
.kinds { display:grid; grid-template-columns:minmax(150px,1.4fr) 70px minmax(160px,2fr) 70px; gap:0 14px; padding:12px 18px 0; font-size:12.5px; align-items:center; }
.kinds .hd { color:var(--dim); font-size:11px; text-transform:uppercase; letter-spacing:.04em; padding-bottom:4px; border-bottom:1px solid var(--line); }
.kinds > div:not(.hd) { padding:4px 0; border-bottom:1px solid rgba(255,255,255,.03); font-variant-numeric:tabular-nums; }
.kinds .num { text-align:right; color:var(--text); }
.kinds .prog { display:flex; align-items:center; gap:8px; color:var(--muted); }
.kinds .prog .bar { flex:1; height:6px; border-radius:3px; background:#1e2430; overflow:hidden; display:flex; margin:0; gap:0; }
.kinds .prog .bar i { display:block; height:100%; }
.kinds .prog b { color:var(--text); font-weight:600; min-width:44px; }
.legend { display:flex; gap:6px 14px; flex-wrap:wrap; font-size:12px; color:var(--muted); }
.legend i { display:inline-block; width:8px; height:8px; border-radius:2px; margin-right:6px; vertical-align:0; }
.legend b { color:var(--text); font-weight:600; font-variant-numeric:tabular-nums; }
#trend { width:100%; height:70px; display:block; overflow:visible; }
.tsub { font-size:11.5px; color:var(--dim); font-family:var(--mono); margin-top:6px; }

/* the 8 step tiles */
.pipe { display:grid; grid-template-columns:repeat(8, minmax(0,1fr)); gap:8px; }
.stp { background:linear-gradient(180deg, var(--card), var(--bg1)); border:1px solid var(--line); border-radius:11px; padding:10px 11px 9px; display:grid; gap:2px; min-width:0; }
.stp.full { border-color:rgba(62,207,142,.3); }
.stp .n { font-size:10.5px; color:var(--muted); display:flex; justify-content:space-between; gap:6px; }
.stp .n b { font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.stp .n span { font-family:var(--mono); color:var(--dim); }
.stp .v { font-size:20px; font-weight:800; letter-spacing:-.025em; font-variant-numeric:tabular-nums; line-height:1.3; }
.stp .d { font:10.5px var(--mono); color:var(--dim); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.mini { height:3px; border-radius:99px; background:var(--card3); margin-top:6px; overflow:hidden; }
.mini span { display:block; height:100%; border-radius:99px; transition:width .6s; }

.bar { height:6px; border-radius:99px; background:var(--card3); overflow:hidden; display:flex; margin-top:6px; gap:2px; }
.bar > span { display:block; height:100%; transition:width .5s; }
.chip { display:inline-flex; align-items:center; gap:6px; font:600 11px var(--mono); padding:2px 8px; border-radius:99px; border:1px solid var(--line2); color:var(--muted); background:var(--card); white-space:nowrap; }
.chip.k { --c:var(--muted); color:var(--c); border-color:color-mix(in srgb, var(--c) 32%, transparent); background:color-mix(in srgb, var(--c) 8%, transparent); }
.chip.k::before { content:""; width:6px; height:6px; border-radius:50%; background:var(--c); box-shadow:0 0 8px var(--c); }
.k-http { --c:var(--blue); } .k-ws { --c:var(--violet); } .k-socketio { --c:var(--cyan); } .k-sse { --c:var(--amber); } .k-trap { --c:var(--red2); } .k-graphql { --c:#e535ab; }

/* right now */
.pulse { display:inline-flex; align-items:center; gap:7px; }
.pulse.on { color:var(--green); font-weight:600; }
.stage { font-size:13px; font-weight:650; margin-bottom:8px; }
.now { list-style:none; margin:0; padding:0; display:grid; gap:2px; max-height:240px; overflow:auto; }
.now li { display:grid; grid-template-columns:36px minmax(0,1fr) auto; gap:8px; align-items:baseline; padding:3px 0; font-size:12px; color:var(--muted); }
.now li i { font:700 10px var(--mono); font-style:normal; color:var(--violet); }
.now li i.edit { color:var(--blue); } .now li i.gate { color:var(--green); } .now li i.gate.bad { color:var(--red2); }
.now li span { min-width:0; overflow-wrap:anywhere; }
.now li b { font-family:var(--mono); font-weight:500; color:#cfd5e1; font-size:11.5px; word-break:break-all; }
.now li time { color:var(--dim); font:10.5px var(--mono); white-space:nowrap; }
.now li.fresh { animation:flash 1.4s ease-out; }
@keyframes flash { from { background:rgba(224,35,78,.14); } }

/* routes */
.filters { display:flex; gap:4px; flex-wrap:wrap; padding:10px 14px 0; }
.filters button { display:inline-flex; align-items:center; gap:6px; background:transparent; border:1px solid var(--line); border-radius:7px; padding:2px 8px; font:11px var(--mono); cursor:pointer; color:var(--muted); transition:all .15s; }
.filters button:hover { color:var(--text); border-color:var(--line2); }
.filters button.on { color:var(--text); background:var(--card3); border-color:var(--line2); }
.filters button i { font-style:normal; font:600 10.5px var(--mono); color:var(--dim); }
.filters button[disabled] { opacity:.4; cursor:default; }
.tscroll { overflow:auto; max-height:560px; padding:6px 6px 8px; }
table { width:100%; border-collapse:separate; border-spacing:0; }
th { position:sticky; top:0; z-index:1; background:var(--bg1); text-align:left; padding:7px 8px; color:var(--dim); font:600 10.5px var(--mono); text-transform:uppercase; letter-spacing:.06em; border-bottom:1px solid var(--line); }
td { padding:7px 8px; border-bottom:1px solid var(--line); vertical-align:middle; }
tr.rt { cursor:pointer; transition:background .12s; }
tr.rt:hover td, tr.rt:focus-visible td { background:rgba(255,255,255,.025); }
tr.rt:focus-visible { outline:none; } tr.rt:focus-visible td:first-child { box-shadow:inset 2px 0 0 var(--red2); }
tr.rt.open td { background:var(--card2); border-bottom-color:transparent; }
tr.why td { background:var(--card2); padding:4px 14px 16px; font-size:12.5px; }
td.path { font-family:var(--mono); font-size:12.5px; word-break:break-all; color:#dde1ea; }
td.num { font-variant-numeric:tabular-nums; white-space:nowrap; }
.chev { color:var(--dim); display:inline-block; transition:transform .2s; margin-left:4px; }
tr.open .chev { transform:rotate(90deg); color:var(--text); }
.m { display:inline-block; font:700 10.5px var(--mono); padding:2px 6px; border-radius:5px; background:var(--card3); min-width:44px; text-align:center; letter-spacing:.02em; }
.m-GET { color:var(--blue); } .m-POST { color:var(--green); } .m-PUT, .m-PATCH { color:var(--amber); } .m-DELETE { color:var(--red2); } .m-WS { color:var(--violet); } .m-SIO { color:var(--cyan); } .m-GQL { color:#e535ab; }
.m-HEAD, .m-OPTIONS { color:var(--muted); }
.st { display:inline-flex; align-items:center; gap:6px; font-size:11.5px; font-weight:600; padding:2px 9px; border-radius:99px; white-space:nowrap; border:1px solid transparent; }
.st::before { content:""; width:6px; height:6px; border-radius:50%; background:currentColor; }
.s-no-case { color:var(--dim); background:var(--card3); } .s-recorded { color:var(--blue); background:rgba(122,162,255,.1); border-color:rgba(122,162,255,.25); }
.s-failing { color:var(--red2); background:rgba(224,35,78,.12); border-color:rgba(255,77,115,.3); }
.s-passing { color:var(--green); background:rgba(62,207,142,.08); border-color:rgba(62,207,142,.25); }
.s-ported { color:#04140c; background:var(--green); } .s-ported::before { background:#04140c; }
.s-waived { color:var(--amber); background:rgba(245,177,76,.1); border-color:rgba(245,177,76,.3); }
.s-running { color:var(--amber); background:rgba(245,177,76,.1); border-color:rgba(245,177,76,.3); }
.whyhead { display:flex; gap:8px 14px; flex-wrap:wrap; align-items:center; padding-top:8px; color:var(--muted); }
.whyhead b { color:var(--text); }

/* diffs */
.diff { border:1px solid var(--line2); border-radius:10px; margin-top:10px; background:var(--bg1); overflow:hidden; }
.diff .h { display:flex; gap:8px; align-items:center; flex-wrap:wrap; font-size:12.5px; padding:8px 10px; border-bottom:1px solid var(--line); }
.diff .at { font-family:var(--mono); color:var(--text); word-break:break-all; }
.diff .hint { padding:8px 10px; color:var(--muted); border-top:1px solid var(--line); font-size:12px; }
.diff .hint::before { content:"hint  "; font:600 10.5px var(--mono); color:var(--amber); letter-spacing:.05em; text-transform:uppercase; }
.pair { display:grid; grid-template-columns:1fr 1fr; }
.pair pre { margin:0; font:12px/1.55 var(--mono); white-space:pre-wrap; word-break:break-all; padding:10px 12px; max-height:260px; overflow:auto; color:#d6dbe5; }
.pair pre::before { display:block; font:600 10px var(--mono); letter-spacing:.08em; text-transform:uppercase; margin-bottom:4px; }
.pair .e { background:rgba(62,207,142,.045); border-right:1px solid var(--line); } .pair .e::before { content:"expected · legacy"; color:var(--green); }
.pair .g { background:rgba(224,35,78,.05); } .pair .g::before { content:"got · nestjs"; color:var(--red2); }

/* live recording: two columns of recent cases */
.feed { max-height:440px; overflow:auto; padding:6px 8px 10px; display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); column-gap:18px; align-content:start; }
.feed > .empty { grid-column:1 / -1; }
.row { display:grid; grid-template-columns:auto auto minmax(0,1fr) auto; gap:10px; align-items:center; padding:5px 8px; border-radius:8px; cursor:pointer; border:1px solid transparent; border-bottom-color:var(--line); transition:background .12s; min-width:0; }
.row:hover, .row:focus-visible { background:var(--card2); }
.row.open { grid-column:1 / -1; background:var(--card2); border-color:var(--line2); margin:4px 0; }
.row.new { animation:flash 1.4s ease-out; }
.row .u { font:12px var(--mono); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:#dde1ea; }
.row .s { font:600 11.5px var(--mono); font-variant-numeric:tabular-nums; }
.row .s.c2 { color:var(--green); } .row .s.c3 { color:var(--blue); } .row .s.c4 { color:var(--amber); } .row .s.c5 { color:var(--red2); } .row .s.c1 { color:var(--violet); }
.row .chip { min-width:0; }
.detail { grid-column:1 / -1; font:11.5px/1.55 var(--mono); white-space:pre-wrap; word-break:break-all; color:#cfd5e1; background:#08090d; border:1px solid var(--line); border-radius:8px; padding:10px 12px; max-height:320px; overflow:auto; cursor:text; margin-top:4px; }

/* gate */
.gaterow { display:flex; align-items:center; gap:6px 10px; flex-wrap:wrap; }
.gbig { font-size:22px; font-weight:800; letter-spacing:-.02em; font-variant-numeric:tabular-nums; }
.gsub { font:600 11.5px var(--mono); }
.gaterow .btn { margin-left:auto; }
.gin { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:6px; margin-top:10px; }
input { background:#08090d; color:var(--text); border:1px solid var(--line2); border-radius:8px; padding:5px 9px; font:12px var(--mono); min-width:0; width:100%; transition:border-color .15s, box-shadow .15s; }
input::placeholder { color:var(--dim); }
input:focus { outline:none; border-color:var(--red2); box-shadow:0 0 0 3px rgba(224,35,78,.18); }
.btn { display:inline-flex; align-items:center; justify-content:center; gap:7px; border-radius:9px; padding:8px 14px; font-size:13px; font-weight:650; cursor:pointer; border:1px solid var(--line2); background:var(--card2); white-space:nowrap; transition:transform .15s, border-color .15s; }
.btn:hover { border-color:var(--muted); }
.btn.primary { background:linear-gradient(180deg, #ff3d67, var(--red)); border-color:transparent; color:#fff; box-shadow:0 8px 24px -10px rgba(224,35,78,.8), inset 0 1px 0 rgba(255,255,255,.2); }
.btn.primary:hover { transform:translateY(-1px); }
.btn:disabled { opacity:.65; cursor:progress; transform:none; }
.btn.sm { padding:4px 10px; font-size:11.5px; border-radius:7px; font-weight:650; }
.spin { width:12px; height:12px; border-radius:50%; border:2px solid rgba(255,255,255,.35); border-top-color:#fff; animation:spin .7s linear infinite; }
@keyframes spin { to { transform:rotate(360deg); } }
.hist { list-style:none; margin:10px 0 0; padding:0; max-height:150px; overflow:auto; display:grid; gap:5px; font:11.5px var(--mono); color:var(--muted); }
.hist li { display:flex; gap:8px; align-items:center; min-width:0; }
.hist li span:nth-child(2) { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.hist .ic { width:16px; height:16px; border-radius:50%; display:grid; place-content:center; font-size:9.5px; flex:none; }
.hist .ic.ok { background:rgba(62,207,142,.15); color:var(--green); } .hist .ic.bad { background:rgba(255,77,115,.15); color:var(--red2); } .hist .ic.warn { background:rgba(245,177,76,.15); color:var(--amber); }
.hist time { margin-left:auto; color:var(--dim); font-size:10.5px; white-space:nowrap; }
.gres { max-height:520px; overflow:auto; }
.gres > .diff:first-child { margin-top:12px; }
.gnote { font:11px var(--mono); color:var(--dim); margin-top:10px; }
.gerr { margin-top:10px; padding:8px 10px; border-radius:9px; border:1px solid rgba(255,77,115,.3); background:rgba(224,35,78,.06); font-size:12.5px; }
.gchecks { margin-top:10px; font-size:12px; color:var(--muted); }
.gchecks summary { cursor:pointer; font:600 11px var(--mono); color:var(--dim); }
.checks { display:grid; gap:1px; margin:8px 0 4px; background:var(--line); border:1px solid var(--line); border-radius:10px; overflow:hidden; }
.checks div { display:grid; grid-template-columns:44px 110px minmax(0,1fr); gap:8px; padding:6px 10px; background:var(--bg1); font-size:12px; align-items:baseline; }
.checks .tag { font:700 10.5px var(--mono); text-transform:uppercase; letter-spacing:.05em; }
.checks b { font-weight:600; font-family:var(--mono); font-size:11.5px; }
.checks .mut { min-width:0; overflow-wrap:anywhere; }

/* agent rounds */
.runs { display:grid; gap:8px; padding:12px 14px; }
.run { border:1px solid var(--line); border-radius:10px; padding:9px 10px; background:var(--bg1); }
.run .rh { display:flex; align-items:center; gap:6px 8px; flex-wrap:wrap; font-size:12px; }
.run .rh code { font-size:11.5px; }
.rounds { display:flex; gap:5px; flex-wrap:wrap; margin-top:8px; }
.rnd { display:inline-flex; align-items:center; gap:6px; font:600 11px var(--mono); padding:2px 8px; border-radius:6px; background:var(--card2); border:1px solid var(--line2); }
.rnd.okk { border-color:rgba(62,207,142,.45); color:var(--green); } .rnd.no { border-color:rgba(255,77,115,.45); color:var(--red2); }
.rnd.busy { border-color:rgba(245,177,76,.45); color:var(--amber); }
.rnd.busy::before { content:""; width:6px; height:6px; border-radius:50%; background:currentColor; animation:blink 1s infinite; }
@keyframes blink { 50% { opacity:.25; } }

/* front door */
.dbig { font-size:22px; font-weight:800; letter-spacing:-.02em; font-variant-numeric:tabular-nums; }
.dt { width:100%; margin-top:8px; }
.dt td { font-size:12px; }

.empty { display:grid; gap:6px; justify-items:start; color:var(--muted); font-size:12.5px; padding:14px; }
.empty b { color:var(--text); font-weight:600; font-size:13.5px; }
.empty.c { justify-items:center; text-align:center; }

/* project: both apps' files side by side, Nest files light up as they are written */
.pj { position:relative; display:grid; grid-template-columns:minmax(0,1fr) 64px minmax(0,1fr); padding:12px 18px 18px; }
.pjcol { min-width:0; border:1px solid var(--line); border-radius:11px; background:var(--bg1); display:flex; flex-direction:column; overflow:hidden; }
.pjh { display:flex; align-items:center; gap:8px; padding:9px 12px; border-bottom:1px solid var(--line); font-size:12.5px; font-weight:650; min-width:0; }
.pjh span:first-child { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.pjh .n { margin-left:auto; font:600 11px var(--mono); color:var(--dim); white-space:nowrap; }
.tree { max-height:560px; overflow:auto; padding:4px 0 8px; font:12.5px/1.45 var(--mono); }
.fr { display:flex; align-items:center; gap:7px; padding:2px 10px 2px calc(10px + var(--d) * 14px); white-space:nowrap; border-left:2px solid transparent; min-width:0; }
.fr.dir { cursor:pointer; color:var(--muted); }
.fr.dir:hover, .fr.dir:focus-visible { background:var(--card2); outline:none; }
.fr .tw { color:var(--dim); width:10px; flex:none; display:inline-block; transition:transform .15s; }
.fr.dir.open .tw { transform:rotate(90deg); }
.fr .nm { overflow:hidden; text-overflow:ellipsis; min-width:0; color:#d6dbe5; }
.fr.dir .nm { color:var(--muted); }
.fr .ln { margin-left:auto; color:var(--dim); font-size:11px; font-variant-numeric:tabular-nums; padding-left:8px; flex:none; }
.fr .rc { font-size:10.5px; color:var(--dim); flex:none; }
.fi { flex:none; font:700 9px/1.5 var(--mono); min-width:24px; text-align:center; padding:0 3px; border-radius:4px; color:var(--c); background:color-mix(in srgb, var(--c) 14%, transparent); }
.fs-ported { border-left-color:var(--green); } .fs-ported .nm { color:var(--green); }
.fs-partial { border-left-color:var(--amber); } .fs-partial .nm { color:var(--amber); }
.fs-failing { border-left-color:var(--red2); } .fs-failing .nm { color:var(--red2); }
.fs-recorded { border-left-color:var(--blue); } .fs-recorded .nm { color:var(--blue); }
.fs-untouched { border-left-color:var(--line2); } .fs-untouched .nm { color:var(--muted); }
.fs-neutral .nm { color:var(--dim); }
/* Three states, the same on both sides: done, being worked on, not started. */
.fr.st-done { border-left-color:var(--green); } .fr.st-done .nm { color:var(--green); }
.fr.st-wip { border-left-color:var(--amber); } .fr.st-wip .nm { color:var(--amber); }
.fr.st-todo { border-left-color:transparent; } .fr.st-todo .nm { color:var(--muted); }
.fr .failmark { width:6px; height:6px; border-radius:50%; background:var(--red2); flex:none; }
.fr.hot { animation:glow 2.6s ease-out both; }
.fr.linked { background:rgba(167,139,250,.14); border-left-color:#a78bfa; }
.fr.linked .nm { color:#fff; }
.fr.hoversrc { background:rgba(167,139,250,.08); border-left-color:#a78bfa; }
#flows .hov { fill:none; stroke:#a78bfa; stroke-width:1.5; opacity:.75; }
#flows .hovdot { fill:#a78bfa; }
.fr.hot .nm, .fr.born .nm { color:#fff; }
.fr.born { animation:slidein .5s cubic-bezier(.2,.7,.2,1) both, glow 2.6s ease-out both; }
@keyframes glow { 0% { background:rgba(224,35,78,.3); box-shadow:inset 2px 0 0 var(--red2), 0 0 18px rgba(255,77,115,.35); } 35% { background:rgba(224,35,78,.16); box-shadow:inset 2px 0 0 var(--red2), 0 0 8px rgba(255,77,115,.2); } 100% { background:transparent; box-shadow:inset 2px 0 0 transparent; } }
@keyframes slidein { from { transform:translateX(-14px); opacity:0; } }
.nb { flex:none; font:700 9px var(--mono); color:var(--green); border:1px solid rgba(62,207,142,.4); background:rgba(62,207,142,.1); border-radius:99px; padding:0 5px; letter-spacing:.04em; }
.wr { flex:none; font:600 10px var(--mono); color:var(--red2); display:inline-flex; gap:2px; align-items:center; }
.wr i { width:3px; height:3px; border-radius:50%; background:currentColor; animation:blink 1s infinite; }
.wr i:nth-child(2) { animation-delay:.2s; } .wr i:nth-child(3) { animation-delay:.4s; }
.flows { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; overflow:visible; z-index:2; }
.flows .base { fill:none; stroke:rgba(255,77,115,.28); stroke-width:2; }
.flows .run { fill:none; stroke:var(--red2); stroke-width:2.2; stroke-linecap:round; stroke-dasharray:5 13; animation:travel .8s linear infinite; filter:drop-shadow(0 0 4px rgba(255,77,115,.7)); }
.flows circle { fill:var(--red2); }
@keyframes travel { to { stroke-dashoffset:-18; } }
@media (max-width: 900px) { .pj { grid-template-columns:minmax(0,1fr); gap:12px; padding:12px 14px 14px; } .pjgap, .flows { display:none; } }
@media (max-width: 1280px) { .pipe { grid-template-columns:repeat(4, minmax(0,1fr)); } }
@media (max-width: 1200px) { .cols { grid-template-columns:minmax(0,1fr) minmax(0,1fr); } .cols > .colm:last-child { grid-column:1 / -1; grid-template-columns:repeat(3, minmax(0,1fr)); align-items:start; } }
@media (max-width: 900px) {
  html { scroll-padding-top:100px; }
  .top { flex-wrap:wrap; padding:8px 14px 0; gap:8px 10px; }
  .tabs { margin:0 -14px; padding:0 10px 6px; flex-basis:calc(100% + 28px); }
  main { padding:14px 12px 60px; }
  .cols, .cols > .colm:last-child { grid-template-columns:minmax(0,1fr); }
}
@media (max-width: 640px) {
  .hero { grid-template-columns:minmax(0,1fr); justify-items:center; padding:16px 14px; gap:14px; } .hinfo { width:100%; } .htitle { font-size:17px; }
  .pipe { grid-template-columns:repeat(2, minmax(0,1fr)); }
  .feed { grid-template-columns:minmax(0,1fr); }
  .gin { grid-template-columns:1fr; }
  .pair { grid-template-columns:1fr; } .pair .e { border-right:0; border-bottom:1px solid var(--line); }
  .hide-sm, .proj { display:none; }
  .m { min-width:0; } .chev { display:none; }
  td.path { word-break:normal; overflow-wrap:anywhere; }
  .checks div { grid-template-columns:44px minmax(0,1fr); } .checks .mut { grid-column:2; }
}
.fr[data-p] { cursor:pointer; }
.smap { display:grid; grid-template-columns: 150px 1fr 40px 1fr; gap:0; padding:8px 18px 16px; font-size:13px; }
.smap > div { padding:9px 10px; border-bottom:1px solid var(--line); display:flex; align-items:center; gap:8px; min-width:0; }
.smap .lay { color:var(--muted); font-size:11.5px; text-transform:uppercase; letter-spacing:.06em; }
.smap .from { color:#c9d1df; } .smap .to { color:#fff; font-weight:600; }
.smap .arr { justify-content:center; color:var(--red2); font-weight:700; } .smap .arr.same { color:var(--green); }
.smap .tag { font:11px var(--mono); padding:1px 7px; border-radius:99px; border:1px solid var(--line); color:var(--muted); font-weight:400; white-space:nowrap; }
.smap .tag.ok { color:var(--green); border-color:rgba(62,207,142,.4); } .smap .tag.no { color:var(--amber); border-color:rgba(245,176,65,.4); }
.smap .hd { color:var(--muted); font-size:11px; text-transform:uppercase; letter-spacing:.08em; border-bottom:1px solid var(--line2); }
@media (max-width: 760px) { .smap { grid-template-columns: 1fr 24px 1fr; } .smap .lay { grid-column: 1 / -1; border-bottom:0; padding-bottom:0; } }
.viewer { position:fixed; inset:0; z-index:50; background:rgba(4,5,8,.6); backdrop-filter:blur(3px); display:none; padding:24px; }
.viewer.on { display:flex; }
.vbox { margin:auto; width:100%; max-width:860px; height:min(74vh, 760px); background:#0b0d12; border:1px solid var(--line); border-radius:14px; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 30px 80px rgba(0,0,0,.6); }
.vhead { display:flex; align-items:center; gap:12px; padding:10px 14px; border-bottom:1px solid var(--line); font-size:13px; }
.vhead .x { margin-left:auto; }
.vpanes { flex:1; display:grid; grid-template-columns:1fr; min-height:0; }
.vpanes.two { grid-template-columns:1fr 1fr; }
.vbox.two { max-width:1240px; }
@media (max-width: 900px) { .vpanes.two { grid-template-columns:1fr; grid-template-rows:1fr 1fr; } }
.vpane { display:flex; flex-direction:column; min-width:0; min-height:0; border-right:1px solid var(--line); }
.vpane:last-child { border-right:0; }
.vtabs { display:flex; gap:2px; padding:6px 8px 0; background:#0b0d12; border-bottom:1px solid var(--line); overflow-x:auto; }
.vtab { background:none; border:1px solid transparent; border-bottom:0; color:var(--muted); font:12px var(--mono); padding:6px 10px; border-radius:7px 7px 0 0; cursor:pointer; white-space:nowrap; }
.vtab.on { color:var(--text); background:#0d1017; border-color:var(--line); }
.vtab:hover { color:var(--text); }
.vph { display:flex; gap:8px; align-items:center; padding:8px 12px; font:12px var(--mono); color:var(--muted); border-bottom:1px solid var(--line); background:#0d1017; }
.vph b { color:var(--text); font-weight:600; } .vph .tag { padding:1px 7px; border-radius:99px; font-size:11px; }
.vph .tag.legacy { background:rgba(90,169,255,.14); color:#8cc4ff; } .vph .tag.nest { background:rgba(224,35,78,.16); color:var(--red2); }
.vph .live { margin-left:auto; color:var(--green); display:none; } .vph .live.on { display:inline; }
.vcode { flex:1; overflow:auto; display:flex; font:12px/1.55 var(--mono); }
.vgut { flex:none; padding:10px 10px 10px 14px; text-align:right; color:#4a5263; user-select:none; white-space:pre; border-right:1px solid #161a23; }
.vsrc { margin:0; padding:10px 16px; color:#d5dae4; white-space:pre; tab-size:2; }
.vsrc.flash { animation: vflash 1.2s ease-out; } @keyframes vflash { from { background:rgba(224,35,78,.10); } }
.tk-c { color:#6b7487; font-style:italic; } .tk-s { color:#a5d6a7; } .tk-n { color:#f5b041; } .tk-k { color:#c792ea; } .tk-a { color:#22d3ee; } .tk-t { color:#82aaff; }
@media (prefers-reduced-motion: reduce) { .fr.hot, .fr.born { background:rgba(224,35,78,.16); box-shadow:inset 2px 0 0 var(--red2); } *, *::before { animation:none !important; transition:none !important; } html { scroll-behavior:auto; } }
</style>
</head>
<body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
  <linearGradient id="gRing" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8fa8"/><stop offset=".55" stop-color="#ff4d73"/><stop offset="1" stop-color="#e0234e"/></linearGradient>
  <linearGradient id="gArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff4d73" stop-opacity=".28"/><stop offset="1" stop-color="#ff4d73" stop-opacity="0"/></linearGradient>
  <linearGradient id="gAreaOk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3ecf8e" stop-opacity=".22"/><stop offset="1" stop-color="#3ecf8e" stop-opacity="0"/></linearGradient>
  <symbol id="i-logo" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#e0234e"/><path d="M9 22V10l7 7 7-7v12" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></symbol>
</defs></svg>
<div class="wrap">
<header class="top">
  <div class="brand"><svg aria-hidden="true"><use href="#i-logo"/></svg>nestjs-anything · live</div>
  <span class="livepill" id="live" role="status"><span class="dot" id="dot"></span><span id="liveText">connecting…</span></span>
  <span class="proj" id="project"></span>
  <nav class="tabs" id="nav" aria-label="Sections">
    <a href="#overview" class="on">Overview</a><a href="#routes-sec">Routes</a><a href="#recording">Recording</a><a href="#gate">Gate</a><a href="#agents">Agents</a><a href="#door">Front door</a><a href="#stack-sec">Stack</a><a href="#project-sec">Project</a>
  </nav>
</header>
<main>
  <section class="card hero" id="overview" aria-label="Migration progress">
    <div class="ring" id="ring" role="img" aria-label="Migration progress">
      <svg viewBox="0 0 184 184"><circle class="trk" cx="92" cy="92" r="80"/><circle class="rdy" id="ringReady" cx="92" cy="92" r="80" stroke-dasharray="502.65" stroke-dashoffset="502.65"/><circle class="val" id="ringVal" cx="92" cy="92" r="80" stroke-dasharray="502.65" stroke-dashoffset="502.65"/></svg>
      <div class="in"><div class="pct" id="progPct">–</div><div class="lbl">migrated</div></div>
    </div>
    <div class="hinfo">
      <div class="hrow"><h1 class="htitle" id="htitle">Loading…</h1><span class="verdict v-incomplete" id="verdict">…</span></div>
      <div class="since" id="progSub"></div>
      <div class="pbar" id="progBar" aria-hidden="true"></div>
      <div class="legend" id="progLegend"></div>
      <div class="cmd"><span class="pr">next</span><code id="next">loading…</code><button class="copy" id="copyNext" data-copy="">Copy</button></div>
    </div>
  </section>

  <section aria-label="Migration steps"><div class="pipe" id="progSteps"></div></section>

  <div class="cols">
    <div class="colm">
      <section class="card" id="routes-sec" aria-label="Routes">
        <div class="ch"><h2>Routes</h2><span class="aside" id="routeCount"></span></div>
        <div class="filters" id="filters" role="toolbar" aria-label="Filter routes by status"></div>
        <div class="tscroll"><table><thead><tr><th>Method</th><th>Path</th><th class="hide-sm">Cases</th><th>Status</th></tr></thead><tbody id="routes"></tbody></table></div>
      </section>
    </div>
    <div class="colm">
      <section class="card" id="gate" aria-label="Gate">
        <div class="ch"><h2>Gate</h2><span class="aside">replays every recorded case against NestJS</span></div>
        <div class="cb">
          <form id="gateForm">
            <div class="gaterow"><span class="gbig" id="gBig">–</span><span class="gsub" id="gSub"></span><button class="btn primary sm" id="runGate">Run gate</button></div>
            <div class="gin"><input id="target" placeholder="NestJS URL, e.g. http://localhost:3001" aria-label="NestJS URL" required><input id="legacy" placeholder="legacy URL for held-out (optional)" aria-label="Legacy URL for held-out requests (optional)"></div>
          </form>
          <div id="history-sec"><ul class="hist" id="history"></ul></div>
          <div class="gres" id="gateOut"></div>
        </div>
      </section>
      <section class="card" aria-label="Gate pass rate">
        <div class="ch"><h2>Gate pass rate</h2><span class="aside" id="trendNow">–</span></div>
        <div class="cb"><svg id="trend" viewBox="0 0 300 70" preserveAspectRatio="none" aria-label="Gate pass rate trend"></svg><div class="tsub" id="trendSub"></div></div>
      </section>
    </div>
    <div class="colm">
      <section class="card" id="now-sec" aria-label="Right now">
        <div class="ch"><h2>Right now</h2><span class="aside pulse" id="pulse"></span></div>
        <div class="cb"><div class="stage" id="stage"></div><ul class="now" id="activity"></ul></div>
      </section>
      <section class="card" id="agents" aria-label="Agent rounds">
        <div class="ch"><h2>Agent rounds</h2><span class="aside">one chip per round</span></div>
        <div class="runs" id="runs"></div>
      </section>
      <section class="card" id="door" aria-label="Front door">
        <div class="ch"><h2>Front door</h2><span class="aside" id="doorAside"></span></div>
        <div class="cb" id="doorBody"></div>
      </section>
    </div>
  </div>

  <section class="card" id="recording" aria-label="Live recording">
    <div class="ch"><h2>Live recording</h2><span class="aside" id="feedCount"></span></div>
    <div class="filters" id="kindf" role="toolbar" aria-label="Filter cases by kind"></div>
    <div class="feed" id="feed"></div>
  </section>

  <section class="card" id="stack-sec" aria-label="Tech stack">
    <div class="ch"><h2>Stack</h2><span class="aside">legacy → NestJS, layer by layer</span></div>
    <div class="smap" id="smap"></div>
  </section>

  <section class="card" id="project-sec" aria-label="Project files">
    <div class="ch"><h2>Project</h2><span class="aside" id="pjStats"></span></div>
    <div class="legend" id="pjLegend" style="padding:12px 18px 0"></div>
    <div class="kinds" id="pjKinds"></div>
    <div class="pj" id="pj">
      <div class="pjcol"><div class="pjh"><span id="pjLegacyH">Legacy</span><span class="n" id="pjLegacyN"></span></div><div class="tree" id="treeLegacy" role="tree" aria-label="Legacy files"></div></div>
      <div class="pjgap" aria-hidden="true"></div>
      <div class="pjcol"><div class="pjh"><span>NestJS</span><span class="n" id="pjNestN"></span></div><div class="tree" id="treeNest" role="tree" aria-label="NestJS files"></div></div>
      <svg class="flows" id="flows" aria-hidden="true"></svg>
    </div>
  </section>
</main>
<div class="viewer" id="viewer" role="dialog" aria-modal="true" aria-label="File viewer">
  <div class="vbox"><div class="vhead"><b id="vtitle">File</b><span class="mut" id="vsub"></span><button class="btn x" id="vclose" aria-label="Close (Esc)">Close</button></div><div class="vpanes" id="vpanes"></div></div>
</div>
</div>
<script>
const T = new URLSearchParams(location.search).get('t');
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const j = (v) => (v === undefined ? '(missing)' : typeof v === 'string' ? v : JSON.stringify(v, null, 2));
const dec = (u) => { try { return decodeURIComponent(u); } catch { return u; } };
const ago = (iso) => { const s = Math.round((Date.now() - new Date(iso)) / 1000); return s < 60 ? s + 's ago' : s < 3600 ? Math.round(s / 60) + 'm ago' : s < 86400 ? Math.round(s / 3600) + 'h ago' : new Date(iso).toLocaleString(); };
const kindName = (k) => (k === 'socketio' ? 'socket.io' : k);
const chip = (k, extra) => '<span class="chip k k-' + esc(k) + '">' + esc(kindName(k)) + (extra != null ? ' ' + esc(extra) : '') + '</span>';
const empty = (title, body) => '<div class="empty"><b>' + esc(title) + '</b><span>' + body + '</span></div>';
const C = 2 * Math.PI * 80;
let lastAct = 0, ringAnim = false, stage = 'starting';
function pulse() {
  const s = Math.round((Date.now() - lastAct) / 1000);
  const el = $('pulse');
  if (!lastAct) { el.className = 'aside pulse'; el.textContent = 'waiting'; return; }
  if (s < 90) { el.className = 'aside pulse on'; el.innerHTML = '<span class="dot on"></span>working · ' + s + 's ago'; return; }
  el.className = 'aside pulse'; el.textContent = 'last change ' + ago(new Date(lastAct).toISOString());
}
setInterval(pulse, 1000);
let filter = 'all', kf = 'all', seen = new Set(), first = true, open = new Set(), openRoutes = new Set();
const STATUSES = ['all', 'no-case', 'recorded', 'failing', 'passing', 'ported', 'waived'];
const KINDS = [['all', 'all'], ['http', 'HTTP'], ['graphql', 'GraphQL'], ['ws', 'WS'], ['socketio', 'socket.io'], ['sse', 'SSE'], ['trap', 'traps']];
// GraphQL routes are root fields ("QUERY article"): a GQL pill and "query article" as the path.
const GQL = ['QUERY', 'MUTATION', 'SUBSCRIPTION'];
const rMethod = (r) => (GQL.includes(r.method) ? 'GQL' : r.method);
const rPath = (r) => (GQL.includes(r.method) ? r.method.toLowerCase() + ' ' + r.path : r.path);
const fLabel = (f) => (f.graphql ? f.method + ' ' + dec(f.url).split('?')[0] + ' · ' + (f.graphql.op || 'invalid') + ' ' + (f.graphql.fields || []).join(', ') : f.method + ' ' + dec(f.url));
const COL = { ported: 'var(--green)', passing: 'rgba(62,207,142,.45)', failing: 'var(--red)', recorded: 'var(--blue)', 'no case': '#343b4b', waived: 'var(--amber)' };
// The legacy framework, from the Framework row of the stack (e.g. FastAPI); empty when unknown.
const legacyFw = (s) => { const f = (s.stack || []).find((r) => r.layer === 'Framework')?.from; return f && f !== '—' ? f : ''; };
const histText = (a) => a.cmd === 'mutate' ? 'mutate · ' + a.detected + '/' + (a.tried - a.invalid) + ' mutants caught' : 'gate ' + (a.route ? a.route + ' · ' : '· ') + a.passed + '/' + a.total + (a.ok ? ' passed' : ' failed');
const histOk = (a) => a.cmd === 'mutate' ? (a.surviving ? 'warn' : 'ok') : a.ok ? 'ok' : 'bad';

async function load() {
  const r = await fetch('/api/state', { headers: { 'x-token': T } });
  if (!r.ok) { $('next').textContent = (await r.json()).error; $('htitle').textContent = 'Not authorised'; return; }
  // Keep keyboard focus on the same row across re-renders.
  const a = document.activeElement, rk = a?.dataset?.route, lk = a?.dataset?.line, dk = a?.dataset?.dir;
  render(await r.json());
  const el = rk != null ? [...document.querySelectorAll('[data-route]')].find((x) => x.dataset.route === rk) : lk != null ? document.querySelector('[data-line="' + Number(lk) + '"]') : dk != null ? dirEl(dk) : null;
  el?.focus({ preventScroll: true });
}
function render(s) {
  $('project').textContent = s.project;
  const v = s.confidence?.verdict ?? 'incomplete';
  $('verdict').textContent = v; $('verdict').className = 'verdict v-' + esc(v);
  // No recording yet: the next step is to record (this dashboard picks it up as soon as the file appears).
  const next = s.confidence ? s.confidence.next : 'nestjs-anything record --target <legacy url> --inputs inputs.jsonl --legacy <legacy dir> --traps';
  $('next').textContent = next; $('next').title = next; $('copyNext').dataset.copy = next;

  // Routes
  const R = s.routes, cnt = (x) => R.filter((r) => r.status === x).length;
  $('filters').innerHTML = STATUSES.map((x) => { const n = x === 'all' ? R.length : cnt(x); return '<button type="button" aria-pressed="' + (x === filter) + '" class="' + (x === filter ? 'on' : '') + '" data-f="' + x + '"' + (!n && x !== filter ? ' disabled' : '') + '>' + x + ' <i>' + n + '</i></button>'; }).join('');
  const rows = R.filter((r) => filter === 'all' || r.status === filter);
  $('routeCount').textContent = R.length ? (filter === 'all' ? R.length + ' routes · click one to see why' : rows.length + ' of ' + R.length + ' routes') : '';
  $('routes').innerHTML = rows.map((r) => { const o = openRoutes.has(r.key); return '<tr class="rt' + (o ? ' open' : '') + '" tabindex="0" aria-expanded="' + o + '" data-route="' + esc(r.key) + '"><td><span class="m m-' + esc(rMethod(r)) + '">' + esc(rMethod(r)) + '</span></td><td class="path" title="' + esc(r.file ? r.file + ':' + r.line : '') + '">' + esc(rPath(r)) + '</td><td class="num hide-sm dim">' + r.cases + '</td><td style="white-space:nowrap"><span class="st s-' + esc(r.status) + '">' + esc(r.status) + '</span><span class="chev">›</span></td></tr>' + (o ? '<tr class="why"><td colspan="4">' + whyHtml(r) + '</td></tr>' : ''); }).join('') ||
    '<tr><td colspan="4">' + (R.length ? empty('No route is ' + filter, 'Pick another filter.') : empty('No routes yet', 'Start the UI in the project folder after <code>analyze</code> / <code>record</code> (needs <code>--from</code> and a recording made with <code>--legacy</code>).')) + '</td></tr>';

  // Gate: the last result, recent runs, the first differences
  const g = s.lastGate;
  $('gBig').innerHTML = g ? '<span class="' + (g.ok ? 'ok' : 'bad') + '">' + esc(g.passed) + '/' + esc(g.total) + '</span>' : '<span class="dim">–</span>';
  $('gSub').innerHTML = g ? '<span class="' + (g.ok ? 'ok' : 'bad') + '">' + (g.ok ? 'passed' : 'failed') + (g.heldOut ? ' · held-out ' + esc(g.heldOut.compared - g.heldOut.failed) + '/' + esc(g.heldOut.compared) : '') + '</span><span class="dim"> · ' + esc(ago(g.at)) + (g.current ? '' : ' · stale') + '</span>' : '<span class="dim">not run yet</span>';
  $('history').innerHTML = s.history.map((a) => { const cls = histOk(a); return '<li><span class="ic ' + cls + '">' + (cls === 'ok' ? '✓' : cls === 'warn' ? '!' : '✕') + '</span><span>' + esc(histText(a)) + '</span><time title="' + esc(a.at) + '">' + esc(ago(a.at)) + '</time></li>'; }).join('');
  if (!$('gateOut').dataset.own) $('gateOut').innerHTML = g ? gateHtml(g) : empty('No gate result yet', 'Run it here, or from the terminal with <code>nestjs-anything gate --target …</code>: the last result shows up live.');

  // Right now: stage, file edits, notes and gate runs, newest first
  stage = s.stage || stage;
  $('stage').textContent = stage;
  const A = [...(s.activity || []), ...s.history.map((h) => ({ at: h.at, kind: 'gate', cls: histOk(h), text: histText(h) }))].sort((a, b) => (a.at < b.at ? 1 : -1));
  lastAct = A[0] ? Date.parse(A[0].at) : 0;
  pulse();
  $('activity').innerHTML = A.slice(0, 20).map((a) => '<li' + (Date.now() - Date.parse(a.at) < 4000 ? ' class="fresh"' : '') + '><i class="' + (a.kind === 'file' ? 'edit' : a.kind === 'gate' ? 'gate' + (a.cls === 'bad' ? ' bad' : '') : 'note') + '">' + (a.kind === 'file' ? 'edit' : esc(a.kind)) + '</i><span>' + (a.kind === 'file' ? '<b>' + esc(a.file) + '</b>' : esc(a.text)) + '</span><time>' + esc(ago(a.at)) + '</time></li>').join('') || '<li style="display:block">' + empty('Nothing yet', 'File changes in the Nest app, gate runs and <code>nestjs-anything note "…"</code> messages show up here as they happen.') + '</li>';

  // Agent rounds
  $('runs').innerHTML = s.runs.map((r) => '<div class="run"><div class="rh"><code>' + esc(r.route ?? 'run') + '</code><span class="st ' + (r.status === 'passed' ? 's-passing' : r.status === 'running' ? 's-running' : 's-failing') + '">' + esc(r.status) + '</span><span class="dim" style="margin-left:auto">' + esc([r.agent && r.agent + (r.model ? ' (' + r.model + ')' : ''), r.started && ago(r.started)].filter(Boolean).join(' · ')) + '</span></div><div class="rounds">' +
    // One chip per round: its result, or what it is doing now.
    [...new Map(r.steps.map((x) => [x.round, r.steps.filter((y) => y.round === x.round).at(-1)])).values()].map((x) => x.phase === 'result' ? '<span class="rnd ' + (x.ok ? 'okk' : 'no') + '" title="' + esc(x.feedback || '') + '">R' + esc(x.round) + ' · ' + esc(x.passed) + '/' + esc(x.total) + '</span>' : '<span class="rnd busy">R' + esc(x.round) + ' · ' + (x.phase === 'agent' ? 'agent writing' : 'gating') + '</span>').join('') +
    (r.steps.length ? '' : '<span class="dim" style="font-size:12px">no round yet</span>') + '</div>' +
    (r.reason ? '<div class="bad" style="font-size:12px;margin-top:8px">' + esc(r.reason) + '</div>' : '') + '</div>').join('') || empty('No agent runs yet', '<code>nestjs-anything port … --agent claude --target …</code> shows up here round by round.');

  // Front door: share of traffic on NestJS and shadow mismatches
  const d = s.door, tot = d ? d.nest + d.fallback : 0;
  const shadowTxt = d && d.shadow && (d.shadow.matched + d.shadow.mismatched) ? 'shadow ' + d.shadow.matched + ' ok, ' + d.shadow.mismatched + ' differ' : '';
  $('doorAside').textContent = s.shadow.length ? s.shadow.length + ' mismatch' + (s.shadow.length > 1 ? 'es' : '') : '';
  $('doorBody').innerHTML = !d ? '<div class="mut" style="font-size:12.5px">Traffic on NestJS and shadow mismatches appear while <code>nestjs-anything serve --shadow</code> runs.</div>'
    : '<div class="gaterow"><span class="dbig ok">' + (tot ? Math.round(d.nest / tot * 100) + '%' : '–') + '</span><span class="mut">of traffic on NestJS</span></div>' +
      '<div class="bar">' + (tot ? '<span style="width:' + (d.nest / tot * 100) + '%;background:var(--green)"></span><span style="width:' + (d.fallback / tot * 100) + '%;background:var(--dim)"></span>' : '') + '</div>' +
      '<div class="since" style="margin-top:6px">' + esc(d.nest + ' NestJS · ' + d.fallback + ' legacy' + (shadowTxt ? ' · ' + shadowTxt : '')) + '</div>' +
      (s.shadow.length ? '<table class="dt"><tbody>' + s.shadow.map((m) => '<tr><td><span class="m m-' + esc(m.method) + '">' + esc(m.method) + '</span></td><td class="path">' + esc(dec(m.url)) + '</td><td><span class="chip">' + esc(m.diff?.kind ?? '?') + '</span> <span class="mut" style="font-family:var(--mono);font-size:11.5px">' + esc(m.diff?.at ?? '') + '</span></td></tr>').join('') + '</tbody></table>' : '');

  // Live recording, filtered by kind
  const rec = s.recording;
  const kn = (k) => (!rec ? 0 : k === 'all' ? rec.cases : rec.counts[k] || 0);
  $('kindf').innerHTML = KINDS.map(([k, label]) => '<button type="button" aria-pressed="' + (k === kf) + '" class="' + (k === kf ? 'on' : '') + '" data-kf="' + k + '"' + (!kn(k) && k !== kf ? ' disabled' : '') + '>' + label + ' <i>' + kn(k).toLocaleString() + '</i></button>').join('');
  const feed = s.feed.filter((c) => kf === 'all' || (kf === 'trap' ? c.trap : c.kind === kf));
  $('feedCount').textContent = rec ? rec.cases.toLocaleString() + ' cases' + (rec.locked != null ? ' · locked' : ' · not locked') + ' · newest ' + s.feed.length + ' shown' : '';
  $('feed').innerHTML = feed.map((c) => {
    const isNew = !first && !seen.has(c.line), o = open.has(c.line), sc = String(c.status ?? '')[0];
    return '<div class="row' + (isNew ? ' new' : '') + (o ? ' open' : '') + '" tabindex="0" aria-expanded="' + o + '" data-line="' + c.line + '">' + chip(c.trap ? 'trap' : c.kind) + '<span class="m m-' + esc(c.method) + '">' + esc(c.method) + '</span><span class="u" title="' + esc(dec(c.url)) + '">' + esc(dec(c.url)) + '</span><span class="s c' + esc(sc) + '">' + esc(c.status ?? '') + '</span>' +
      (o ? '<div class="detail">' + esc(j(c.detail)) + '</div>' : '') + '</div>';
  }).join('') || (s.feed.length ? empty('No ' + kindName(kf) + ' case among the newest', 'Pick another filter.') : empty('Waiting for traffic', 'Start <code>nestjs-anything record</code> and use the app through it: every request lands here as it happens.'));
  s.feed.forEach((c) => seen.add(c.line));
  first = false;

  renderProgress(s);
  renderStack(s);
  renderProject(s, true);
}
const HINT = {
  'key-order': 'Build the response with keys in the legacy order.', 'number-format': 'The legacy app writes this number differently (1.0 vs 1).',
  'null-vs-missing': 'One side sends null, the other omits the field.', 'missing-field': 'The port omits a field the legacy app sends.',
  'extra-field': 'The port sends a field the legacy app does not.', 'missing-header': 'The legacy app sends this header; the port does not.',
  'extra-header': 'The port sends a header the legacy app does not (Express adds ETag by default).', 'header-value': 'Header value differs.',
  status: 'Different status code.',
  'gql-errors-presence': 'One side answers with errors, the other without.', 'gql-data-presence': 'One side sends data, the other does not (validation errors leave data out).',
  'gql-data-null': 'data: null on one side, missing or an object on the other.', 'gql-error-count': 'A different number of GraphQL errors.',
  'gql-error-message': 'GraphQL error message differs: translate graphql-js wording to the legacy engine in formatError.', 'gql-error-path': 'Error path differs: raised in another resolver.',
  'gql-error-locations': 'Error locations differ (DGS sends [] for resolver errors).', 'gql-error-code': 'extensions.classification / errorType / code differs: map it in formatError.',
  'gql-error-shape': 'Error object keys or their order differ (Apollo adds extensions.code).', 'gql-key-order': 'Top-level order of errors and data differs.', 'gql-selection-order': 'Keys must follow the selection set of the query.', 'content-type': 'Different content type.', 'letter-case': 'Same text, different letter case.', whitespace: 'Same text, different whitespace.',
  unicode: 'Same text, different Unicode form.', 'missing-message': 'The legacy app sent a message here; the port did not.', 'extra-message': 'The port sent a message the legacy app did not.',
};
function renderStack(s) {
  const rows = s.stack || [];
  $('smap').innerHTML = rows.length ? '<div class="hd"></div><div class="hd">Legacy</div><div class="hd"></div><div class="hd">NestJS</div>' + rows.map((r) =>
    '<div class="lay">' + esc(r.layer) + '</div><div class="from">' + esc(r.from) + '</div><div class="arr' + (r.same ? ' same' : '') + '">' + (r.same ? '=' : '→') + '</div>' +
    '<div class="to">' + esc(r.to) + (r.installed === true ? ' <span class="tag ok">installed</span>' : r.installed === false ? ' <span class="tag no">not yet</span>' : '') + (r.note ? ' <span class="tag">' + esc(r.note) + '</span>' : '') + '</div>').join('')
    : empty('No stack yet', 'Start the UI in the project folder (it reads <code>.nestjs-anything/config.json</code>, the legacy app and the Nest package.json).');
}
function renderProgress(s) {
  const p = s.progress; if (!p) return;
  const R = p.routes, TOT = R.total || 1;
  const m = p.migrated, rd = p.ready;
  $('progPct').innerHTML = m == null ? '–' : esc(m) + '<small>%</small>';
  $('ringVal').style.strokeDashoffset = C * (1 - (m ?? 0) / 100);
  $('ringReady').style.strokeDashoffset = C * (1 - (rd ?? 0) / 100);
  $('ring').className = 'ring' + (m >= 100 ? ' done' : '') + (ringAnim ? ' anim' : '');
  if (!ringAnim) requestAnimationFrame(() => requestAnimationFrame(() => { ringAnim = true; $('ring').classList.add('anim'); }));
  $('ring').setAttribute('aria-label', (m ?? 0) + '% of routes migrated');
  $('htitle').textContent = (legacyFw(s) || 'Legacy') + ' → NestJS';
  const g = s.lastGate;
  $('progSub').innerHTML = '<b>' + esc(R.ported) + ' of ' + esc(R.total - R.waived) + '</b> routes ported · last gate ' + (g ? '<span class="' + (g.ok ? 'ok' : 'bad') + '">' + (g.ok ? 'passed' : 'failed') + '</span>' : 'not run yet') + (rd != null && rd !== m ? ' · ' + esc(rd) + '% ready' : '') +
    (p.firstAt ? ' · since ' + esc(new Date(p.firstAt).toLocaleString()) + ' · ' + esc(p.gates) + ' gate run' + (p.gates === 1 ? '' : 's') : '');
  // ported, recorded and failing always; the rest only when there are some.
  const seg = [['ported', R.ported], ['recorded', R.recorded], ['failing', R.failing], ['passing', R.passing], ['no case', R.noCase], ['waived', R.waived]];
  $('progBar').innerHTML = seg.filter(([, v]) => v).map(([n, v]) => '<span title="' + n + ': ' + v + '" style="width:' + (v / TOT * 100) + '%;background:' + COL[n] + '"></span>').join('');
  $('progLegend').innerHTML = seg.filter(([, v], k) => v || k < 3).map(([n, v]) => '<span><i style="background:' + COL[n] + '"></i>' + n + ' <b>' + v + '</b></span>').join('');
  const col = (pc) => pc == null ? 'var(--dim)' : pc >= 100 ? 'var(--green)' : pc >= 80 ? 'var(--amber)' : 'var(--red2)';
  let i = 0;
  const step = (t, val, dsc, pc, c, todo) => '<div class="stp' + (pc >= 100 && !todo ? ' full' : '') + '"><div class="n"><b>' + t + '</b><span>' + String(++i).padStart(2, '0') + '</span></div><div class="v"' + (todo ? ' style="color:var(--dim)"' : '') + '>' + esc(val) + '</div><div class="d">' + esc(dsc) + '</div><div class="mini"><span style="width:' + (pc ?? 0) + '%;background:' + c + '"></span></div></div>';
  const rec = s.recording;
  $('progSteps').innerHTML = [
    step('routes found', R.total || '–', p.covered != null ? p.covered + '% have a case' : 'run analyze', p.covered, col(p.covered), !R.total),
    step('recorded', rec ? rec.cases.toLocaleString() : '–', rec ? (rec.locked != null ? 'locked' : 'not locked yet') : 'run record', rec ? 100 : null, 'var(--blue)', !rec),
    step('traps', rec ? rec.counts.trap : '–', rec && rec.counts.trap ? Math.round(rec.counts.trap / rec.cases * 100) + '% of cases' : 'run traps', rec && rec.counts.trap ? 100 : 0, 'var(--red2)', !(rec && rec.counts.trap)),
    step('cases match', p.cases ? p.cases.pct + '%' : '–', p.cases ? p.cases.passed + ' / ' + p.cases.total : 'run gate', p.cases?.pct, col(p.cases?.pct), !p.cases),
    step('held-out', p.heldOut ? p.heldOut.pct + '%' : '–', p.heldOut ? p.heldOut.ok + ' / ' + p.heldOut.total + ' fresh' : 'gate --legacy-url', p.heldOut?.pct, col(p.heldOut?.pct), !p.heldOut),
    step('mutants caught', p.mutate ? p.mutate.pct + '%' : '–', p.mutate ? p.mutate.detected + ' / ' + p.mutate.total : 'run mutate', p.mutate?.pct, col(p.mutate?.pct), !p.mutate),
    step('routes ported', m != null ? m + '%' : '–', R.ported + ' / ' + (R.total - R.waived), m, col(m), m == null),
    step('traffic on Nest', p.door ? p.door.pct + '%' : '–', p.door ? p.door.nest + ' / ' + p.door.total + ' requests' : 'run serve', p.door?.pct, 'var(--green)', !p.door),
  ].join('');
  const tr = p.trend;
  if (tr.length) {
    const x = (k) => tr.length === 1 ? 150 : (k / (tr.length - 1)) * 292 + 4, y = (v) => 64 - (v ?? 0) / 100 * 58;
    const pts = tr.map((t, k) => x(k) + ',' + y(t.pct)).join(' '), okNow = tr.at(-1).ok;
    $('trend').innerHTML = '<line x1="0" x2="300" y1="' + y(100) + '" y2="' + y(100) + '" stroke="#2a3140" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/><line x1="0" x2="300" y1="' + y(0) + '" y2="' + y(0) + '" stroke="#1e2430" vector-effect="non-scaling-stroke"/>' +
      (tr.length > 1 ? '<polygon points="' + x(0) + ',' + y(0) + ' ' + pts + ' ' + x(tr.length - 1) + ',' + y(0) + '" fill="url(#' + (okNow ? 'gAreaOk' : 'gArea') + ')"/>' : '') +
      '<polyline points="' + pts + '" fill="none" stroke="' + (okNow ? 'var(--green)' : 'var(--red2)') + '" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' +
      tr.map((t, k) => '<circle cx="' + x(k) + '" cy="' + y(t.pct) + '" r="3" fill="' + (t.ok ? 'var(--green)' : 'var(--red)') + '" stroke="#07080b" stroke-width="1.5"><title>' + esc(new Date(t.at).toLocaleTimeString() + ': ' + t.pct + '%') + '</title></circle>').join('');
    $('trendNow').innerHTML = '<span class="' + (tr.at(-1).ok ? 'ok' : 'bad') + '">' + esc(tr.at(-1).pct) + '%</span>';
    $('trendSub').textContent = tr.length + ' full gate' + (tr.length > 1 ? 's' : '') + ' · ' + tr[0].pct + '% → ' + tr.at(-1).pct + '%';
  } else { $('trend').innerHTML = '<text x="150" y="38" fill="#6b7488" font-size="11" text-anchor="middle" font-family="ui-monospace,monospace">no full gate yet</text>'; $('trendNow').textContent = '–'; $('trendSub').textContent = 'run nestjs-anything gate'; }
}
// ---------- Project panel ----------
const EXT = { ts:['TS','var(--blue)'], js:['JS','var(--amber)'], mjs:['JS','var(--amber)'], cjs:['JS','var(--amber)'], json:['{}','var(--amber)'], md:['MD','var(--muted)'], txt:['TXT','var(--dim)'],
  java:['JV','#f89820'], kt:['KT','var(--violet)'], cs:['C#','var(--violet)'], py:['PY','var(--cyan)'], go:['GO','var(--cyan)'], rs:['RS','#e7894f'], php:['PHP','var(--violet)'], rb:['RB','var(--red2)'],
  yml:['YML','var(--dim)'], yaml:['YML','var(--dim)'], html:['&lt;&gt;','var(--red3)'], css:['CSS','var(--blue)'], sql:['SQL','var(--cyan)'], prisma:['PR','var(--cyan)'], graphql:['GQ','var(--violet)'], gql:['GQ','var(--violet)'] };
const STAGES = { done: ['done', 'var(--green)'], wip: ['in progress', 'var(--amber)'], todo: ['not started', 'var(--muted)'] };
// One of three states for a legacy file: from its routes when it declares any, else from its Nest counterparts.
function legacyStage(f, t, s) {
  const nests = t.links.filter((l) => l.legacy === f.path).map((l) => t.nest.find((n) => n.path === l.nest)).filter(Boolean);
  if (f.routes.length) {
    const ok = f.routes.filter((r) => r.status === 'ported' || r.status === 'passing').length;
    if (ok === f.routes.length) return 'done';
    if (ok || f.routes.some((r) => r.status === 'failing') || nests.length) return 'wip';
    return 'todo';
  }
  if (!nests.length) return 'todo';
  return nests.every((n) => nestStage(n, s) === 'done') ? 'done' : 'wip';
}
// A Nest file is done when the last full gate passed after its last edit; edited since (or the gate failed): in progress.
function nestStage(f, s) { return s.lastGate?.ok && f.mtime <= Date.parse(s.lastGate.at) ? 'done' : 'wip'; }
const FCOL = { ported:'var(--green)', partial:'var(--amber)', failing:'var(--red2)', recorded:'var(--blue)', untouched:'var(--muted)', neutral:'var(--dim)' };
const NL = String.fromCharCode(10), HOT_MS = 2600, FLOW_MS = 4500, TWEEN_MS = 700;
const narrow = matchMedia('(max-width: 900px)');
let pjState = null, prevNest = null, closed = new Set(), hot = new Map(), flows = [], flowTimer = 0;
const baseName = (p) => p.split('/').pop();
const icon = (p) => { const e = EXT[baseName(p).split('.').pop().toLowerCase()] || ['·', 'var(--dim)']; return '<span class="fi" style="--c:' + e[1] + '">' + e[0] + '</span>'; };
const dirEl = (id) => [...document.querySelectorAll('[data-dir]')].find((x) => x.dataset.dir === id);
function buildTree(files) {
  const root = { dirs: new Map(), files: [], n: 0 };
  for (const f of files) {
    const parts = f.path.split('/'); let n = root; root.n++;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!n.dirs.has(parts[i])) n.dirs.set(parts[i], { key: parts.slice(0, i + 1).join('/'), dirs: new Map(), files: [], n: 0 });
      n = n.dirs.get(parts[i]); n.n++;
    }
    n.files.push(f);
  }
  return root;
}
function treeHtml(side, node, depth, row) {
  let h = '';
  for (let [name, d] of node.dirs) {
    // One folder holding just one folder (src/main/java/io/…) reads as one row.
    while (d.dirs.size === 1 && !d.files.length) { const [n2, d2] = [...d.dirs][0]; name += '/' + n2; d = d2; }
    const id = side + ':' + d.key, isOpen = !closed.has(id);
    h += '<div class="fr dir' + (isOpen ? ' open' : '') + '" style="--d:' + depth + '" tabindex="0" role="treeitem" aria-expanded="' + isOpen + '" data-dir="' + esc(id) + '"><span class="tw">›</span><span class="nm">' + esc(name) + '/</span><span class="ln">' + d.n + '</span></div>';
    if (isOpen) h += treeHtml(side, d, depth + 1, row);
  }
  return h + node.files.map((f) => row(f, depth)).join('');
}
// Inventory: how many controllers, services, DTOs... each side has, and how many of the legacy ones are ported.
function renderKinds(t, s) {
  const rows = (t.kinds || []).map((k) => {
    const L = t.legacy.filter((f) => f.kind === k.id), N = t.nest.filter((f) => f.kind === k.id);
    const st = { done: 0, wip: 0, todo: 0 }; L.forEach((f) => st[legacyStage(f, t, s)]++);
    return { ...k, legacy: L.length, nest: N.length, st };
  }).filter((r) => r.legacy || r.nest);
  if (!rows.length) { $('pjKinds').innerHTML = ''; return; }
  const all = rows.filter((r) => r.id !== 'test').reduce((a, r) => ({ legacy: a.legacy + r.legacy, nest: a.nest + r.nest, done: a.done + r.st.done, wip: a.wip + r.st.wip }), { legacy: 0, nest: 0, done: 0, wip: 0 });
  const prog = (done, wip, total) => total ? '<div class="prog"><b>' + done + ' / ' + total + '</b><span class="bar"><i style="width:' + (done / total * 100) + '%;background:var(--green)"></i><i style="width:' + (wip / total * 100) + '%;background:var(--amber)"></i></span>' + Math.round(done / total * 100) + '%' + (wip ? ' <span style="color:var(--amber)">· ' + wip + ' in progress</span>' : '') + '</div>' : '<div class="prog dim">no legacy file</div>';
  $('pjKinds').innerHTML = '<div class="hd">Type</div><div class="hd num">Legacy</div><div class="hd">Ported</div><div class="hd num">NestJS</div>' +
    rows.map((r) => '<div>' + esc(r.label) + '</div><div class="num">' + r.legacy + '</div>' + prog(r.st.done, r.st.wip, r.legacy) + '<div class="num">' + r.nest + '</div>').join('') +
    '<div><b>Total</b> <span class="dim">(tests excluded: the gate and recorded e2e tests replace them)</span></div><div class="num"><b>' + all.legacy + '</b></div>' + prog(all.done, all.wip, all.legacy) + '<div class="num"><b>' + all.nest + '</b></div>';
}
function renderProject(s, fromLoad) {
  const t = s.tree; if (!t) return;
  pjState = s;
  const now = Date.now();
  if (fromLoad) {
    // What changed since the last state: new files and newer mtimes light up, linked legacy files get a connector.
    if (prevNest) for (const f of t.nest) {
      const p = prevNest.get(f.path);
      if (p && f.mtime <= p.mtime) continue;
      hot.set(f.path, { at: now, born: !p, from: p ? p.lines : 0 });
      for (const l of t.links) if (l.nest === f.path && !flows.some((x) => x.legacy === l.legacy && x.nest === l.nest)) flows.push({ legacy: l.legacy, nest: l.nest, at: now });
    }
    prevNest = new Map(t.nest.map((f) => [f.path, f]));
  }
  for (const [k, h] of hot) if (now - h.at > HOT_MS) hot.delete(k);
  flows = flows.filter((f) => now - f.at < FLOW_MS).slice(-8);
  const latest = t.nest.reduce((a, f) => (!a || f.mtime > a.mtime ? f : a), null);
  const writing = latest && now - latest.mtime < 20000 ? latest.path : null;
  const routes = t.legacy.reduce((n, f) => n + f.routes.length, 0), lines = t.nest.reduce((n, f) => n + f.lines, 0);
  const touched = [...t.nest, ...t.legacy].filter((f) => now - f.mtime < 600000).length;
  $('pjStats').innerHTML = '<b>' + t.legacy.length + '</b> legacy files · <b>' + routes + '</b> routes  ·  <b>' + t.nest.length + '</b> Nest files · <b>' + lines.toLocaleString() + '</b> lines  ·  <b class="' + (touched ? 'ok' : '') + '">' + touched + '</b> touched in 10 min';
  const lbl = legacyFw(s);
  $('pjLegacyH').textContent = 'Legacy' + (lbl ? ' (' + lbl + ')' : '');
  $('pjLegacyN').textContent = t.legacyDir ? baseName(t.legacyDir) + ' · ' + t.legacy.length + (t.truncated.legacy ? '+' : '') + ' files' : '';
  $('pjNestN').textContent = t.nestDir ? baseName(t.nestDir) + ' · ' + t.nest.length + (t.truncated.nest ? '+' : '') + ' files' : '';
  const byStatus = {}; t.legacy.forEach((f) => { byStatus[f.status] = (byStatus[f.status] || 0) + 1; });
  const lc = { done: 0, wip: 0, todo: 0 }, nc = { done: 0, wip: 0, todo: 0 };
  t.legacy.forEach((f) => lc[legacyStage(f, t, s)]++);
  t.nest.forEach((f) => nc[nestStage(f, s)]++);
  renderKinds(t, s);
  $('pjLegend').innerHTML = Object.entries(STAGES).map(([k, [name, col]]) => '<span><i style="background:' + col + '"></i>' + name + ' <b>' + lc[k] + '</b> legacy' + (k !== 'todo' ? ' · <b>' + nc[k] + '</b> Nest' : '') + '</span>').join('') + (t.links.length ? '<span class="dim">' + t.links.length + ' legacy ↔ Nest file pair' + (t.links.length > 1 ? 's' : '') + ' matched by name · hover a file to see its pair</span>' : '');
  const legacyRow = (f, d) => {
    const tip = f.path + ' · ' + f.lines + ' lines' + (f.routes.length ? NL + f.routes.map((r) => r.method + ' ' + r.path + '  ' + r.status).join(NL) : '');
    const st = legacyStage(f, t, s);
    return '<div class="fr st-' + st + '" style="--d:' + d + '" role="treeitem" data-p="' + esc('legacy:' + f.path) + '" title="' + esc(STAGES[st][0] + ' · ' + tip) + '">' + icon(f.path) + '<span class="nm">' + esc(baseName(f.path)) + '</span>' + (f.routes.some((r) => r.status === 'failing') ? '<span class="failmark" title="a route of this file fails the gate"></span>' : '') + (f.routes.length ? '<span class="rc">' + f.routes.length + ' route' + (f.routes.length > 1 ? 's' : '') + '</span>' : '') + '<span class="ln">' + f.lines + '</span></div>';
  };
  const nestRow = (f, d) => {
    const h = hot.get(f.path), age = h ? now - h.at : 0;
    const tween = h && h.from !== f.lines && age < TWEEN_MS ? ' data-from="' + h.from + '" data-to="' + f.lines + '" data-at="' + h.at + '"' : '';
    return '<div class="fr st-' + nestStage(f, s) + (h ? (h.born ? ' born' : ' hot') : '') + '" style="--d:' + d + (h ? ';animation-delay:-' + age + 'ms' : '') + '" role="treeitem" data-p="' + esc('nest:' + f.path) + '" title="' + esc(f.path + ' · ' + f.lines + ' lines · changed ' + ago(new Date(f.mtime).toISOString())) + '">' + icon(f.path) + '<span class="nm">' + esc(baseName(f.path)) + '</span>' +
      (f.isNew ? '<span class="nb">NEW</span>' : '') + (f.path === writing ? '<span class="wr">writing<i></i><i></i><i></i></span>' : '') + '<span class="ln"' + tween + '>' + (tween ? h.from : f.lines) + '</span></div>';
  };
  $('treeLegacy').innerHTML = t.legacy.length ? treeHtml('legacy', buildTree(t.legacy), 0, legacyRow) : empty(t.legacyDir ? 'No source files found' : 'No legacy folder', t.legacyDir ? 'Nothing with a source extension under <code>' + esc(t.legacyDir) + '</code>.' : 'Start the UI with <code>--watch &lt;legacy dir&gt;</code>, or record with <code>--legacy</code>.');
  $('treeNest').innerHTML = t.nest.length ? treeHtml('nest', buildTree(t.nest), 0, nestRow) : empty('No Nest files yet', 'Files appear here, lit up, the moment they are written.');
  if (document.querySelector('#treeNest [data-to]')) requestAnimationFrame(tween);
  if (hoverKey) applyHover(); else drawFlows();
  refreshViewer();
  openFromHash();
}
// Line counts count up to their new value.
function tween() {
  let more = false;
  for (const el of document.querySelectorAll('#treeNest [data-to]')) {
    const k = Math.min(1, (Date.now() - Number(el.dataset.at)) / TWEEN_MS), a = Number(el.dataset.from), b = Number(el.dataset.to);
    el.textContent = Math.round(a + (b - a) * (1 - Math.pow(1 - k, 3)));
    if (k < 1) more = true; else el.removeAttribute('data-to');
  }
  if (more) requestAnimationFrame(tween);
}
// The row for a file, or the nearest open folder above it when its folder is collapsed.
function rowFor(side, p) {
  const el = [...document.querySelectorAll('[data-p]')].find((x) => x.dataset.p === side + ':' + p);
  if (el) return el;
  const parts = p.split('/');
  for (let i = parts.length - 1; i > 0; i--) { const d = dirEl(side + ':' + parts.slice(0, i).join('/')); if (d) return d; }
  return null;
}
function drawFlows() {
  clearTimeout(flowTimer);
  const svg = $('flows'), now = Date.now();
  flows = flows.filter((f) => now - f.at < FLOW_MS);
  const hov = hoverPairs();
  if ((!flows.length && !hov.length) || narrow.matches) { svg.innerHTML = ''; return; }
  const box = $('pj').getBoundingClientRect(), L = $('treeLegacy').getBoundingClientRect(), N = $('treeNest').getBoundingClientRect();
  const yIn = (el, c) => { const r = el.getBoundingClientRect(); return Math.max(c.top + 6, Math.min(c.bottom - 6, (r.top + r.bottom) / 2)) - box.top; };
  // Hover: a calm line from the file under the pointer to each counterpart.
  const hovSvg = hov.map((f) => {
    const a = rowFor('legacy', f.legacy), b = rowFor('nest', f.nest); if (!a || !b) return '';
    const x1 = L.right - box.left, y1 = yIn(a, L), x2 = N.left - box.left, y2 = yIn(b, N), dx = (x2 - x1) / 2;
    return '<path class="hov" d="M' + x1 + ' ' + y1 + ' C' + (x1 + dx) + ' ' + y1 + ' ' + (x2 - dx) + ' ' + y2 + ' ' + x2 + ' ' + y2 + '"/><circle class="hovdot" cx="' + x1 + '" cy="' + y1 + '" r="3"/><circle class="hovdot" cx="' + x2 + '" cy="' + y2 + '" r="3"/>';
  }).join('');
  svg.innerHTML = hovSvg + flows.map((f) => {
    const a = rowFor('legacy', f.legacy), b = rowFor('nest', f.nest); if (!a || !b) return '';
    const x1 = L.right - box.left, y1 = yIn(a, L), x2 = N.left - box.left, y2 = yIn(b, N), dx = (x2 - x1) / 2;
    const d = 'M' + x1 + ' ' + y1 + ' C' + (x1 + dx) + ' ' + y1 + ' ' + (x2 - dx) + ' ' + y2 + ' ' + x2 + ' ' + y2;
    return '<path class="base" d="' + d + '"/><path class="run" d="' + d + '"/><circle cx="' + x1 + '" cy="' + y1 + '" r="3"/><circle cx="' + x2 + '" cy="' + y2 + '" r="3"/>';
  }).join('');
  if (flows.length) flowTimer = setTimeout(drawFlows, Math.max(50, Math.min(...flows.map((f) => f.at + FLOW_MS - now)) + 20));
}
// Pointer over a file: its counterparts on the other side light up and get a line.
let hoverKey = null;
function hoverPairs() {
  if (!hoverKey || !pjState?.tree) return [];
  const i = hoverKey.indexOf(':'), side = hoverKey.slice(0, i), p = hoverKey.slice(i + 1);
  return pjState.tree.links.filter((l) => (side === 'nest' ? l.nest === p : l.legacy === p));
}
function applyHover() {
  document.querySelectorAll('.fr.linked, .fr.hoversrc').forEach((el) => el.classList.remove('linked', 'hoversrc'));
  const pairs = hoverPairs();
  if (hoverKey) {
    const side = hoverKey.slice(0, hoverKey.indexOf(':'));
    const src = rowFor(side, hoverKey.slice(side.length + 1));
    if (src && pairs.length) src.classList.add('hoversrc');
    for (const l of pairs) rowFor(side === 'nest' ? 'legacy' : 'nest', side === 'nest' ? l.legacy : l.nest)?.classList.add('linked');
  }
  drawFlows();
}
$('pj').addEventListener('mouseover', (e) => {
  const fr = e.target.closest('.fr[data-p]');
  const k = fr ? fr.dataset.p : null;
  if (k !== hoverKey) { hoverKey = k; applyHover(); }
});
$('pj').addEventListener('mouseleave', () => { if (hoverKey) { hoverKey = null; applyHover(); } });
['treeLegacy', 'treeNest'].forEach((id) => $(id).addEventListener('scroll', () => (flows.length || hoverKey) && drawFlows(), { passive: true }));
addEventListener('resize', () => flows.length && drawFlows());
function toggleDir(el) {
  const id = el.dataset.dir;
  closed.has(id) ? closed.delete(id) : closed.add(id);
  if (pjState) renderProject(pjState, false);
  dirEl(id)?.focus({ preventScroll: true });
}
function whyHtml(r) {
  const w = r.why;
  const where = r.file ? '<span>legacy handler <code>' + esc(r.file + ':' + r.line) + '</code></span>' : '';
  if (!w) return '<div class="whyhead">' + where + '<span>' + (r.cases ? esc(r.cases) + ' recorded case(s), not gated yet. Run the gate.' : 'No recorded case: record a request to this route, or waive it with a reason.') + '</span></div>';
  const head = '<div class="whyhead"><span>status from the <b>' + esc(w.from) + '</b> ' + esc(ago(w.at)) + ' · <b>' + esc(w.passed) + '/' + esc(w.total) + '</b> cases matched</span>' + where + '</div>';
  if (!w.failures.length) return head + '<div class="ok" style="margin-top:8px">✓ No failure on this route in that run.</div>';
  return head + w.failures.map((f) => '<div class="diff"><div class="h"><span class="chip">' + esc(f.kind + (f.class && f.class !== f.kind ? '/' + f.class : '')) + '</span><span class="at">' + esc(f.at) + '</span><span class="mut">' + esc(fLabel(f)) + (f.heldOut ? ' · held-out' : '') + '</span></div>' +
    (f.expected !== undefined || f.got !== undefined ? '<div class="pair"><pre class="e">' + esc(f.expected ?? '(missing)') + '</pre><pre class="g">' + esc(f.got ?? '(missing)') + '</pre></div>' : '') +
    (HINT[f.class] ? '<div class="hint">' + esc(HINT[f.class]) + '</div>' : '') + '</div>').join('');
}
function gateHtml(r) {
  const checks = (r.checks || []).map((k) => '<div><span class="tag ' + (k.status === 'pass' ? 'ok' : k.status === 'fail' ? 'bad' : 'warn') + '">' + esc(k.status) + '</span><b>' + esc(k.name) + '</b><span class="mut">' + esc(k.detail) + '</span></div>').join('');
  const groups = r.groups ? r.groups.map((d) => '<div class="diff"><div class="h"><span class="chip">' + esc(d.kind + (d.class && d.class !== d.kind ? '/' + d.class : '')) + '</span><span class="at">' + esc(d.at) + '</span><span class="mut">' + esc(d.count) + ' case' + (d.count > 1 ? 's' : '') + ' · ' + esc(d.method + ' ' + dec(d.url)) + '</span><button class="btn sm" type="button" data-curl="' + esc(d.curl) + '" style="margin-left:auto">Copy curl</button></div><div class="pair"><pre class="e">' + esc(j(d.expected)) + '</pre><pre class="g">' + esc(j(d.got)) + '</pre></div>' + (HINT[d.class] ? '<div class="hint">' + esc(HINT[d.class]) + '</div>' : '') + '</div>').join('')
    : (r.failures || []).slice(0, 15).map((f) => '<div class="diff"><div class="h"><span class="chip">' + esc(f.kind + (f.class ? '/' + f.class : '')) + '</span><span class="at">' + esc(f.at) + '</span><span class="mut">' + esc(fLabel(f)) + (f.heldOut ? ' · held-out' : '') + '</span></div></div>').join('');
  const n = r.groups ? r.groups.length : Math.min(15, (r.failures || []).length);
  return (n ? '<div class="gnote">' + (n === 1 ? 'first difference' : 'first difference of ' + n) + (r.own ? ' · this run: ' + esc(r.passed) + '/' + esc(r.total) + (r.ok ? ' passed' : ' failed') : '') + '</div>' : r.own ? '<div class="gnote">this run: ' + esc(r.passed) + '/' + esc(r.total) + (r.ok ? ' passed' : ' failed') + '</div>' : '') + groups +
    '<div class="gnote">' + esc(r.loosened?.length ? 'comparison loosened: ' + r.loosened.join('; ') : 'comparison: exact') + '</div>' +
    (checks ? '<details class="gchecks"><summary>checks · ' + (r.checks || []).length + '</summary><div class="checks">' + checks + '</div></details>' : '');
}
function copyText(btn, text, label) {
  navigator.clipboard?.writeText(text);
  btn.textContent = 'Copied'; btn.classList.add('done');
  setTimeout(() => { btn.textContent = label; btn.classList.remove('done'); }, 1400);
}
function toggle(el) {
  if (el.dataset.route != null) { const k = el.dataset.route; openRoutes.has(k) ? openRoutes.delete(k) : openRoutes.add(k); }
  else { const n = Number(el.dataset.line); open.has(n) ? open.delete(n) : open.add(n); }
  load();
}
// ---------- code viewer: click a file in the Project trees ----------
const KW = new Set('abstract as async await break case catch class const continue def default defer delete do elif else enum export extends final finally fn for from func function go if impl implements import in instanceof interface is lambda let loop match mod module mut namespace new nil none null package pass private protected pub public raise readonly record return self Self static struct super switch this throw throws trait true false try type typeof use using val var void when where while with yield'.split(' '));
const HASH_COMMENT = /\\.(py|rb|sh|ya?ml|toml|r)$/i;
function highlight(src, file) {
  const hashC = HASH_COMMENT.test(file);
  const tail = String.raw\`|"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\` + '\\x60(?:\\\\\\\\.|[^\\x60\\\\\\\\])*\\x60' + String.raw\`|@[A-Za-z_][\\w.]*|\\b\\d[\\w.]*\\b|\\b[A-Za-z_]\\w*\\b\`;
  const re = new RegExp(String.raw\`\\/\\*[\\s\\S]*?\\*\\/|\` + (hashC ? '#[^\\\\n]*' : String.raw\`\\/\\/[^\\n]*\`) + tail, 'g');
  let out = '', last = 0, m;
  while ((m = re.exec(src))) {
    const t = m[0];
    let cls = '';
    if (t.startsWith('/*') || t.startsWith('//') || (hashC && t.startsWith('#'))) cls = 'c';
    else if (/^["'\\x60]/.test(t)) cls = 's';
    else if (t.startsWith('@')) cls = 'a';
    else if (/^\\d/.test(t)) cls = 'n';
    else if (KW.has(t)) cls = 'k';
    else if (/^[A-Z][a-z]/.test(t)) cls = 't';
    out += esc(src.slice(last, m.index)) + (cls ? '<span class="tk-' + cls + '">' + esc(t) + '</span>' : esc(t));
    last = m.index + t.length;
  }
  return out + esc(src.slice(last));
}
let viewing = null; // { panes: [{side, path, mtime}] }
async function fetchFile(side, p) {
  const r = await fetch('/api/file?side=' + side + '&path=' + encodeURIComponent(p), { headers: { 'x-token': T } });
  return r.json();
}
function paneHtml(side, f, i, tabs) {
  const lines = f.error ? 1 : Math.max(1, f.content.split('\\n').length - (f.content.endsWith('\\n') ? 1 : 0));
  // Several counterparts (Spring splits one resource over ArticleApi, ArticlesApi, ArticleFavoriteApi): one tab each.
  const tabBar = tabs && tabs.list.length > 1 ? '<div class="vtabs">' + tabs.list.map((t) => '<button class="vtab' + (t === tabs.current ? ' on' : '') + '" data-alt="' + esc(tabs.key + '|' + t) + '">' + esc(baseName(t)) + '</button>').join('') + '</div>' : '';
  return '<div class="vpane">' + tabBar + '<div class="vph"><span class="tag ' + side + '">' + (side === 'nest' ? 'NestJS' : 'legacy') + '</span><b>' + esc(f.path || '') + '</b>' + (f.error ? '' : '<span>' + lines + ' lines</span>') + '<span class="live" id="vlive' + i + '">● updating live</span></div>' +
    '<div class="vcode">' + (f.error ? '<pre class="vsrc">' + esc(f.error) + '</pre>' : '<div class="vgut">' + Array.from({ length: lines }, (_, k) => k + 1).join('\\n') + '</div><pre class="vsrc" id="vsrc' + i + '">' + highlight(f.content, f.path) + '</pre>') + '</div></div>';
}
async function openFile(key, pick) {
  const i = key.indexOf(':'), side = key.slice(0, i), p = key.slice(i + 1);
  const t = pjState?.tree || { links: [] };
  // Every counterpart of the clicked file, on the other side; legacy always on the left, NestJS on the right.
  const other = side === 'nest' ? 'legacy' : 'nest';
  const alts = [...new Set(t.links.filter((l) => (side === 'nest' ? l.nest === p : l.legacy === p)).map((l) => l[other]))];
  // Endpoint files (controllers, *Api, views, handlers, routes) before models and data classes.
  const rank = (f) => (/(controller|api|views?|handlers?|routes?|resource|endpoint)s?\\.[a-z]+$/i.test(f) ? 0 : 1);
  alts.sort((a, b) => rank(a) - rank(b));
  const chosen = alts.includes(pick) ? pick : alts[0];
  const how = t.links.some((l) => l.declared && (side === 'nest' ? l.nest === p : l.legacy === p)) ? 'from its "ported from" comment' : 'matched by name';
  const panes = chosen ? (side === 'nest' ? [{ side: 'legacy', path: chosen }, { side: 'nest', path: p }] : [{ side: 'legacy', path: p }, { side: 'nest', path: chosen }]) : [{ side, path: p }];
  const files = await Promise.all(panes.map((x) => fetchFile(x.side, x.path)));
  viewing = { key, pick: chosen, panes: panes.map((x, k) => ({ ...x, mtime: files[k].mtime })) };
  const lp = panes[0].path, np = panes[panes.length - 1].path;
  $('vtitle').textContent = chosen ? baseName(lp) + '  →  ' + baseName(np) : baseName(p);
  $('vsub').textContent = chosen ? (alts.length > 1 ? alts.length + ' ' + other + ' counterparts (' + how + '): pick one above' : 'legacy file and its NestJS counterpart (' + how + ')') : side === 'nest' ? 'NestJS' : 'legacy';
  $('vpanes').className = 'vpanes' + (panes.length > 1 ? ' two' : '');
  document.querySelector('.vbox').classList.toggle('two', panes.length > 1);
  const tabsFor = (x) => (chosen && x.side === other ? { key, list: alts, current: chosen } : null);
  $('vpanes').innerHTML = panes.map((x, k) => paneHtml(x.side, files[k], k, tabsFor(x))).join('');
  $('viewer').classList.add('on');
  $('vclose').focus();
}
// While a file is open, it follows the agent: a newer version replaces it, with a flash.
async function refreshViewer() {
  if (!viewing) return;
  for (const [k, x] of viewing.panes.entries()) {
    const list = x.side === 'nest' ? pjState?.tree?.nest : pjState?.tree?.legacy;
    const f = list && list.find((y) => y.path === x.path);
    if (!f || f.mtime <= x.mtime) continue;
    const nf = await fetchFile(x.side, x.path);
    if (nf.error) continue;
    x.mtime = nf.mtime;
    const pane = $('vpanes').children[k];
    if (!pane) continue;
    const box = pane.querySelector('.vcode'), top = box.scrollTop;
    const tabs = viewing.pick && x.side !== viewing.key.split(':')[0] ? { key: viewing.key, list: [...new Set((pjState?.tree?.links || []).filter((l) => (viewing.key.startsWith('nest:') ? l.nest === viewing.key.slice(5) : l.legacy === viewing.key.slice(7))).map((l) => l[x.side]))], current: x.path } : null;
    pane.outerHTML = paneHtml(x.side, nf, k, tabs);
    const np = $('vpanes').children[k], nb = np.querySelector('.vcode');
    nb.scrollTop = top;
    np.querySelector('.vsrc')?.classList.add('flash');
    const lv = np.querySelector('.live'); lv?.classList.add('on'); setTimeout(() => lv?.classList.remove('on'), 4000);
  }
}
function closeViewer() { viewing = null; $('viewer').classList.remove('on'); }
// #open=nest:src/app.module.ts opens a file straight away (a link to share, or to come back to).
let openedFromHash = false;
function openFromHash() {
  if (openedFromHash || !pjState) return;
  const m = location.hash.match(/^#open=(.+)$/);
  if (!m) return;
  openedFromHash = true;
  openFile(decodeURIComponent(m[1]));
}
$('vclose').addEventListener('click', closeViewer);
$('viewer').addEventListener('click', (e) => { if (e.target.id === 'viewer') closeViewer(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && viewing) closeViewer(); });
document.addEventListener('click', (e) => {
  const alt = e.target.closest('[data-alt]'); if (alt) { const [k, v] = alt.dataset.alt.split('|'); openFile(k, v); return; }
  const fr = e.target.closest('.fr[data-p]'); if (fr) { openFile(fr.dataset.p); return; }
  const f = e.target.closest('[data-f]'); if (f) { filter = f.dataset.f; load(); return; }
  const kb = e.target.closest('[data-kf]'); if (kb) { kf = kb.dataset.kf; load(); return; }
  const dr = e.target.closest('[data-dir]'); if (dr) { toggleDir(dr); return; }
  const c = e.target.closest('[data-curl]'); if (c) { copyText(c, c.dataset.curl, 'Copy curl'); return; }
  const cp = e.target.closest('[data-copy]'); if (cp) { copyText(cp, cp.dataset.copy, 'Copy'); return; }
  if (e.target.closest('.detail')) return;
  const t = e.target.closest('[data-route], .row'); if (t) toggle(t);
});
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.fr[data-p]')) { e.preventDefault(); openFile(e.target.dataset.p); return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-dir]')) { e.preventDefault(); toggleDir(e.target); return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-route], .row')) { e.preventDefault(); toggle(e.target); }
});
// Highlight the section in view.
const links = [...document.querySelectorAll('#nav a')];
// Columns share a band: the leftmost, topmost section entering it wins.
const io = new IntersectionObserver((ents) => { const en = ents.filter((x) => x.isIntersecting).sort((x, y) => x.boundingClientRect.top - y.boundingClientRect.top || x.boundingClientRect.left - y.boundingClientRect.left)[0]; if (en) links.forEach((l) => l.classList.toggle('on', l.getAttribute('href') === '#' + en.target.id)); }, { rootMargin: '-30% 0px -60% 0px' });
links.forEach((l) => { const el = document.querySelector(l.getAttribute('href')); if (el) io.observe(el); });
$('target').value = localStorage.getItem('na-target') || ''; $('legacy').value = localStorage.getItem('na-legacy') || '';
$('gateForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  localStorage.setItem('na-target', $('target').value); localStorage.setItem('na-legacy', $('legacy').value);
  const b = $('runGate'); b.disabled = true; b.innerHTML = '<span class="spin"></span>Running…';
  try {
    const r = await fetch('/api/gate', { method: 'POST', headers: { 'x-token': T, 'content-type': 'application/json' }, body: JSON.stringify({ target: $('target').value, legacyUrl: $('legacy').value }) });
    const body = await r.json();
    $('gateOut').dataset.own = '1';
    $('gateOut').innerHTML = r.ok ? gateHtml({ ...body, own: true }) : '<div class="gerr bad">' + esc(body.error) + '</div>';
  } catch (err) { $('gateOut').innerHTML = '<div class="gerr bad">' + esc(err.message) + '</div>'; }
  b.disabled = false; b.textContent = 'Run gate';
});
function setLive(on, text) { $('live').className = 'livepill' + (on ? ' on' : ''); $('dot').className = 'dot' + (on ? ' on' : ''); $('liveText').textContent = text; }
function live() {
  const es = new EventSource('/api/live?t=' + encodeURIComponent(T));
  es.onopen = () => setLive(true, 'LIVE');
  es.addEventListener('change', load);
  es.onerror = () => setLive(false, 'reconnecting…');
}
load(); live();
</script>
</body>
</html>`;
