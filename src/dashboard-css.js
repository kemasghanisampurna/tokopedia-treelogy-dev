import { DIRECT_PRINT_CSS } from './direct-print.js';

/**
 * The dashboard stylesheet, served once as a file instead of inside every page.
 *
 * It used to sit in a <style> block in shell(), about 125 KB, so every click downloaded
 * it again and nothing could cache it. src/assets.js serves this text under a name that
 * carries its hash, with a year-long immutable cache, so a browser fetches it once per
 * deploy. Per-page rules still travel inline through shell({ style }).
 *
 * A function rather than a constant so the import order of the modules does not matter.
 */
export function dashboardCss() {
  return `/* --- Treelogy palette, taken from the live storefront (treelogy.com) rather than
   invented: #526547 sage is the brand primary, #2b3c35 the deep forest it sits on,
   #f8f8f2 the warm off-white, #108474 the teal accent. Inter is the storefront face.

   The chrome is three surfaces deep: a slate-green backdrop, frosted glass panels on it,
   and one ink slab per page for the numbers that matter. The only warm colour on screen
   is the commit button, so the eye finds the one thing that writes. --- */
:root{
  --bg:#121A18; --bg-2:#1E2A27; --glow:#526547;
  --panel:#1A2320; --panel-2:#222D29; --line:#2C3934;
  --glass:rgba(255,255,255,.045); --glass-2:rgba(255,255,255,.085); --glass-line:rgba(255,255,255,.09);
  --ink:#141B19; --ink-2:#1C2522; --ink-line:rgba(255,255,255,.08);
  --fg:#F1F3EE; --muted:#A7B3A6; --dim:#839187;
  --brand:#8FA97F; --brand-deep:#526547; --accent:#3FB8A4;
  --fill-a:#5E7352; --fill-b:#3C4C36;
  /* White on #C2531C is 4.6:1. The brighter --cta-hi is for orange text on ink only. */
  --cta-a:#C2531C; --cta-b:#9E4216; --cta-hi:#F08A4B;
  --good:#6FBF8B; --info:#5FB3C9; --warn:#E2B252; --act:#F08A4B; --bad:#E08573; --done:#9D8FC4;
  --radius:18px; --radius-s:12px; --blur:18px; --top-offset:4.75rem;
  --shadow:0 1px 2px rgba(0,0,0,.35), 0 18px 44px -26px rgba(0,0,0,.75);
  /* power3.out from the motion doctrine: the house entrance curve. Smooth, never bouncy. */
  --ease-out:cubic-bezier(.25,1,.5,1);
  --ease-soft:cubic-bezier(.37,0,.63,1);
  --t-fast:160ms; --t-base:240ms; --t-slow:420ms;
  color-scheme:dark;
}
@media (prefers-color-scheme:light){
  :root:not([data-theme="dark"]){
    --bg:#E8EBE4; --bg-2:#F3F4EF; --glow:#8FA97F;
    --panel:#FFFFFF; --panel-2:#F3F5EF; --line:#DADFD3;
    --glass:rgba(255,255,255,.66); --glass-2:rgba(255,255,255,.88); --glass-line:rgba(30,42,36,.10);
    --ink:#161E1B; --ink-2:#1F2926; --ink-line:rgba(255,255,255,.09);
    --fg:#1B2621; --muted:#4F5D53; --dim:#66746A;
    --brand:#526547; --brand-deep:#3C4C36; --accent:#0E7A6B;
    --fill-a:#526547; --fill-b:#3C4C36;
    --cta-a:#B9491A; --cta-b:#8F3812; --cta-hi:#D9692F;
    --good:#2F7D4F; --info:#1C6E86; --warn:#8A5A12; --act:#B4471A; --bad:#A8412E; --done:#5B4A93;
    --shadow:0 1px 2px rgba(43,60,53,.06), 0 18px 44px -28px rgba(43,60,53,.4);
    color-scheme:light;
  }
}
:root[data-theme="light"]{
  --bg:#E8EBE4; --bg-2:#F3F4EF; --glow:#8FA97F;
  --panel:#FFFFFF; --panel-2:#F3F5EF; --line:#DADFD3;
  --glass:rgba(255,255,255,.66); --glass-2:rgba(255,255,255,.88); --glass-line:rgba(30,42,36,.10);
  --ink:#161E1B; --ink-2:#1F2926; --ink-line:rgba(255,255,255,.09);
  --fg:#1B2621; --muted:#4F5D53; --dim:#66746A;
  --brand:#526547; --brand-deep:#3C4C36; --accent:#0E7A6B;
  --fill-a:#526547; --fill-b:#3C4C36;
  --cta-a:#B9491A; --cta-b:#8F3812; --cta-hi:#D9692F;
  --good:#2F7D4F; --info:#1C6E86; --warn:#8A5A12; --act:#B4471A; --bad:#A8412E; --done:#5B4A93;
  --shadow:0 1px 2px rgba(43,60,53,.06), 0 18px 44px -28px rgba(43,60,53,.4);
  color-scheme:light;
}
*{box-sizing:border-box}
html,body{margin:0}
body{
  color:var(--fg); min-height:100vh; padding:.75rem 1.25rem 1.5rem;
  background-color:var(--bg);
  background-image:
    radial-gradient(70rem 34rem at 8% -12%, color-mix(in srgb,var(--glow) 30%,transparent), transparent 62%),
    radial-gradient(48rem 26rem at 104% 4%, color-mix(in srgb,var(--accent) 12%,transparent), transparent 60%),
    linear-gradient(180deg,var(--bg-2),var(--bg) 46rem);
  background-attachment:fixed;
  font:400 15px/1.6 "Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
  -webkit-font-smoothing:antialiased;
}
.wrap{max-width:1400px; margin:0 auto}
.mono{font-family:"Fira Code",ui-monospace,SFMono-Regular,Menlo,monospace; font-size:.86em; font-variant-numeric:tabular-nums}
.dim{color:var(--dim)} .nowrap{white-space:nowrap} .num{text-align:right}
.ico{width:20px;height:20px;flex:none}
/* The ink slab is dark in both themes, so everything inside it takes pinned tokens
   rather than the page's. A chip or a search box dropped into it just works. */
.kpis,.strip{
  --panel:#1F2926; --panel-2:#27322E; --line:rgba(255,255,255,.09);
  --glass:rgba(255,255,255,.06); --glass-2:rgba(255,255,255,.11); --glass-line:rgba(255,255,255,.11);
  --fg:#F1F3EE; --muted:#A3AFA5; --dim:#8C9A90; --brand:#8FA97F; --accent:#3FB8A4;
  --good:#6FBF8B; --info:#5FB3C9; --warn:#E2B252; --act:#F08A4B; --bad:#E08573; --done:#9D8FC4;
  color:var(--fg); color-scheme:dark;
  background:linear-gradient(180deg,var(--ink-2),var(--ink)); border:1px solid var(--ink-line);
  box-shadow:var(--shadow), inset 0 1px 0 rgba(255,255,255,.05)}

/* ---- the pill: brand, the pages and who is here, floating in one piece of glass ---- */
.top{position:sticky; top:.75rem; z-index:40; display:flex; align-items:center; gap:.4rem;
  padding:.4rem .5rem; margin:0 0 1.4rem; border-radius:999px;
  background:color-mix(in srgb,var(--panel) 72%,transparent);
  backdrop-filter:blur(var(--blur)) saturate(1.5); -webkit-backdrop-filter:blur(var(--blur)) saturate(1.5);
  border:1px solid var(--glass-line);
  box-shadow:var(--shadow), inset 0 1px 0 rgba(255,255,255,.06)}
.brandline{display:flex; align-items:center; gap:.55rem; padding:.15rem .7rem .15rem .15rem; flex:none;
  text-decoration:none; color:inherit; border-radius:999px}
.logo{width:36px;height:36px;border-radius:50%;flex:none;display:grid;place-items:center;
  background:linear-gradient(155deg,var(--fill-a),var(--fill-b)); color:#fff;
  font-weight:600; font-size:.95rem; letter-spacing:-.01em;
  box-shadow:0 0 0 1px rgba(255,255,255,.08) inset, 0 6px 14px -8px color-mix(in srgb,var(--brand) 70%,transparent)}
.brand__n{font-size:.92rem; font-weight:600; letter-spacing:-.01em; white-space:nowrap}
.tools{display:flex; gap:.25rem; align-items:center; flex:none; margin-left:auto}
.promo-chip{display:inline-flex; align-items:center; gap:.35rem; flex:none; white-space:nowrap; padding:.3rem .7rem;
  border-radius:999px; font-size:.78rem; font-weight:600; letter-spacing:-.01em; color:#213d29; background:#f5d053;
  box-shadow:0 0 0 1px rgba(33,61,41,.18) inset}
.promo-chip b{font-weight:700; font-variant-numeric:tabular-nums}
.promo-chip.is-live{animation:promo-pulse 2.4s ease-in-out infinite}
@keyframes promo-pulse{50%{box-shadow:0 0 0 1px rgba(33,61,41,.18) inset, 0 0 0 6px rgba(245,208,83,.25)}}
@media (prefers-reduced-motion:reduce){.promo-chip.is-live{animation:none}}
.p12s{display:flex; flex-wrap:wrap; align-items:center; gap:.6rem 2rem; margin:0 0 1rem; padding:.9rem 1.2rem;
  border-radius:var(--radius); background:color-mix(in srgb,#f5d053 12%,var(--panel)); border:1px solid color-mix(in srgb,#f5d053 45%,transparent)}
.p12s__tag{padding:.25rem .6rem; border-radius:999px; font-size:.78rem; font-weight:700; color:#213d29; background:#f5d053}
.p12s__m{display:flex; flex-direction:column; gap:.2rem; min-width:0}
.p12s__v{font-size:1.45rem; font-weight:600; letter-spacing:-.03em; line-height:1.1; font-variant-numeric:tabular-nums}
.p12s__l{font-size:.68rem; letter-spacing:.08em; text-transform:uppercase; color:var(--muted)}
.p12s__l i,.p12s__at i{font-style:normal; font-variant-numeric:tabular-nums}
.p12s__at{margin-left:auto; font-size:.75rem; color:var(--dim)}
.p12{display:inline-block; margin-left:.4rem; padding:.12rem .45rem; border-radius:6px; font-size:.68rem; font-weight:700;
  letter-spacing:-.01em; white-space:nowrap; vertical-align:middle; color:#213d29; background:#f5d053; box-shadow:0 0 0 1px rgba(33,61,41,.18) inset}
.iconbtn{width:38px;height:38px;border-radius:50%;border:1px solid transparent;background:transparent;
  color:var(--muted); display:grid; place-items:center; cursor:pointer;
  transition:color var(--t-fast) var(--ease-out),background var(--t-fast) var(--ease-out)}
.iconbtn:hover{color:var(--fg); background:var(--glass-2)}
.iconbtn.is-on{color:var(--bg); background:var(--fg)}
:where(a,button,input,select,textarea):focus-visible{outline:2px solid var(--brand); outline-offset:2px}

/* The pages sit inside the pill. Under 1280px the row drops beneath the brand and scrolls
   sideways rather than widening the page. */
.views{display:flex; gap:2px; flex:1 1 auto; min-width:0; justify-content:center; padding:0 .25rem;
  overflow-x:auto; scrollbar-width:none; -webkit-overflow-scrolling:touch}
.views::-webkit-scrollbar{display:none}
.viewtab{flex:none; padding:.5rem .95rem; border-radius:999px; font-size:.85rem; font-weight:500; text-decoration:none;
  color:var(--muted); white-space:nowrap;
  transition:background var(--t-fast) var(--ease-out),color var(--t-fast) var(--ease-out)}
.viewtab:hover{color:var(--fg); background:var(--glass-2)}
.viewtab.is-on{color:var(--bg); background:var(--fg); font-weight:600; box-shadow:0 8px 18px -12px rgba(0,0,0,.6)}
.viewtab__n{display:inline-grid; place-items:center; min-width:1.15rem; height:1.15rem; margin-left:.4rem; padding:0 .3rem;
  border-radius:999px; font-size:.68rem; font-weight:700; line-height:1; vertical-align:.1em;
  color:var(--bg); background:var(--warn); font-variant-numeric:tabular-nums}
@media (max-width:1280px){
  :root{--top-offset:7.6rem}
  .top{flex-wrap:wrap; border-radius:26px}
  .views{order:3; flex-basis:100%; justify-content:flex-start; margin-top:.35rem; padding:.4rem .1rem .1rem;
    border-top:1px solid var(--glass-line)}
}

/* ---- page head: the title at display size, and the controls that shape the page ---- */
.pagehead{display:flex; flex-wrap:wrap; align-items:flex-end; justify-content:space-between; gap:.9rem 1.5rem;
  margin:0 .15rem 1.1rem; animation:rise var(--t-slow) var(--ease-out) both}
.pagehead__t{min-width:0}
h1{margin:0; font-size:clamp(1.55rem,2.6vw,2.1rem); font-weight:600; letter-spacing:-.03em; line-height:1.1}
.sub{margin:.4rem 0 0; font-size:.82rem; color:var(--muted)}
.pagehead__acts{display:flex; gap:.5rem; align-items:center; flex-wrap:wrap}
.wins{display:flex; gap:2px; padding:3px; border-radius:999px; background:var(--glass); border:1px solid var(--glass-line)}
.win{padding:.35rem .8rem; border-radius:999px; font-size:.8rem; color:var(--muted); text-decoration:none;
  min-height:32px; display:flex; align-items:center; cursor:pointer;
  transition:background var(--t-fast) var(--ease-out),color var(--t-fast) var(--ease-out)}
.win:hover{color:var(--fg); background:var(--glass-2)}
.win.is-on{background:var(--fg); color:var(--bg); font-weight:600}

/* ---- alerts ---- */
.alert{display:flex; gap:.6rem; align-items:center; padding:.75rem 1rem; margin-bottom:.75rem;
  border:1px solid color-mix(in srgb,var(--bad) 40%,transparent); border-radius:10px;
  background:color-mix(in srgb,var(--bad) 12%,transparent); color:var(--fg); font-size:.88rem}
.alert .ico{color:var(--bad)}
.alert__btn{margin-left:auto; flex:none; display:inline-flex; align-items:center; gap:.35rem;
  font-size:.82rem; font-weight:500; padding:.35rem .7rem; min-height:34px; border-radius:8px;
  text-decoration:none; color:var(--fg); background:var(--panel-2); border:1px solid var(--line);
  transition:border-color .2s,color .2s}
.alert__btn:hover{border-color:var(--brand)}
.alert__btn .ico{width:16px; height:16px; color:inherit}

.viewadd{flex:none; display:inline-flex; align-items:center; gap:.4rem; padding:.5rem 1rem; min-height:38px; border-radius:999px;
  font-size:.82rem; font-weight:600; color:#fff; text-decoration:none; border:1px solid transparent;
  background:linear-gradient(155deg,var(--fill-a),var(--fill-b)); transition:filter var(--t-base) var(--ease-out)}
.viewadd:hover{filter:brightness(1.12)}
.viewadd .ico{width:16px; height:16px}
.viewlog{flex:none; display:inline-flex; align-items:center; gap:.4rem; padding:.5rem .9rem; min-height:38px; border-radius:999px;
  font-size:.82rem; font-weight:500; color:var(--muted); text-decoration:none;
  border:1px solid var(--glass-line); background:var(--glass);
  transition:color var(--t-fast), border-color var(--t-fast), background var(--t-fast)}
.viewlog:hover{color:var(--fg); background:var(--glass-2)}
.viewlog .ico{width:16px; height:16px}
@media (max-width:640px){
  .pagehead__acts{width:100%}
  .viewlog,.viewadd{flex:1; justify-content:center}
  .wins{width:100%; justify-content:space-between} .win{flex:1; justify-content:center; padding:.35rem .4rem}
  .daterange{width:100%; border-radius:20px; padding:.5rem .6rem; gap:.4rem}
  .dr__in{flex:1; min-width:0} .dr__go{flex-basis:100%; min-height:36px}
}
.ok{color:var(--good)} .flag{color:var(--warn)} .stop{color:var(--bad)}
${DIRECT_PRINT_CSS}
.pq{display:grid; gap:.75rem}
.pq__bar{display:flex; align-items:center; justify-content:space-between; gap:.75rem; padding:.2rem .1rem; font-size:.88rem; color:var(--muted)}
.pq__status{display:inline-flex; align-items:center; gap:.5rem; min-width:0} .pq__count{font-variant-numeric:tabular-nums; margin-left:auto}
.pq__link{margin-left:auto; white-space:nowrap; min-height:40px; padding:0 1rem; border-radius:999px; border:1px solid var(--brand); background:transparent; color:var(--fg); font:inherit; font-size:.88rem; font-weight:600; cursor:pointer}
.pq__dot{width:.55rem; height:.55rem; border-radius:50%; background:var(--dim); flex:none} .pq__dot.is-on{background:var(--good); box-shadow:0 0 8px var(--good)} .pq__dot.is-busy{background:var(--warn)} .pq__dot.is-off{background:var(--bad)}
.pq__list{list-style:none; margin:0; padding:0; display:grid; gap:.6rem}
.pq__row{display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:1rem; padding:.9rem 1rem; border:1px solid var(--line); border-radius:14px; background:var(--panel); transition:opacity .2s, border-color .2s}
.pq__find{position:relative; display:flex; align-items:center} .pq__find > .ico{position:absolute; left:.9rem; width:18px; height:18px; color:var(--muted); pointer-events:none}
.pq__find input{width:100%; min-height:48px; padding:0 3rem 0 2.6rem; border:1px solid var(--line); border-radius:14px; background:var(--panel); color:var(--fg); font:inherit; font-size:16px; transition:border-color .15s, box-shadow .15s}
.pq__find input::placeholder{color:var(--muted)} .pq__find input:focus{outline:none; border-color:var(--brand); box-shadow:0 0 0 3px color-mix(in srgb, var(--brand) 25%, transparent)}
.pq__find input::-webkit-search-cancel-button{display:none}
.pq__find-x{position:absolute; right:.25rem; display:grid; place-items:center; width:44px; height:44px; border:0; border-radius:12px; background:none; color:var(--muted); cursor:pointer} .pq__find-x[hidden]{display:none} .pq__find-x .ico{width:16px; height:16px}
.pq__none{margin:0; padding:.2rem .1rem; font-size:.88rem; color:var(--muted)} .pq__none[hidden]{display:none}
.pq__row[hidden], .pq__day[hidden]{display:none}
.pq__tabs{position:sticky; top:0; z-index:10; display:grid; grid-template-columns:1fr 1fr; padding:4px; border:1px solid var(--line); border-radius:14px; background:var(--panel); isolation:isolate}
.pq__tab{position:relative; z-index:1; min-height:44px; display:inline-flex; align-items:center; justify-content:center; gap:.5rem; padding:0 .6rem; border:0; border-radius:10px; background:transparent; color:var(--muted); font:inherit; font-size:.95rem; font-weight:600; cursor:pointer; transition:color .2s; -webkit-tap-highlight-color:transparent}
.pq__tab[aria-selected="true"]{color:var(--fg)}
.pq__tab:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.pq__badge{min-width:1.7rem; padding:.1rem .45rem; border-radius:999px; background:color-mix(in srgb, var(--fg) 8%, transparent); font-size:.8rem; text-align:center; font-variant-numeric:tabular-nums; transition:background .2s, color .2s}
.pq__tab[aria-selected="true"] .pq__badge{background:color-mix(in srgb, var(--brand) 28%, transparent); color:var(--fg)}
.pq__ink{position:absolute; z-index:0; top:4px; bottom:4px; left:4px; width:calc(50% - 4px); border-radius:10px; background:var(--panel-2); box-shadow:0 1px 3px rgba(0,0,0,.25), inset 0 0 0 1px var(--line); transition:transform .22s var(--ease-out, ease-out)}
.pq__tabs[data-on="done"] .pq__ink{transform:translateX(100%)}
.pq__panel{display:grid; gap:.6rem} .pq__panel[hidden]{display:none}
.pq__empty{display:flex; align-items:center; justify-content:center; gap:.5rem; margin:0; padding:2.5rem 1rem; border:1px dashed var(--line); border-radius:14px; color:var(--muted); text-align:center}
.pq__empty[hidden]{display:none} .pq__empty .ico{width:18px; height:18px; color:var(--good)}
.pq__days{list-style:none; margin:0; padding:0; display:grid; gap:1.1rem}
.pq__day{display:grid; gap:.5rem}
.pq__dayh{display:flex; align-items:center; justify-content:space-between; margin:0; padding:0 .25rem; color:var(--muted); font-size:.78rem; font-weight:600; letter-spacing:.06em; text-transform:uppercase}
.pq__row--done{display:block; padding:0}
.pq__row--done.is-new{animation:pq-in .3s var(--ease-out, ease-out)}
@keyframes pq-in{from{opacity:0; transform:translateY(-6px)} to{opacity:1; transform:none}}
.pq__open{width:100%; min-height:44px; display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:1rem; padding:.85rem 1rem; border:0; border-radius:14px; background:transparent; color:inherit; font:inherit; text-align:left; cursor:pointer; transition:background .2s}
.pq__open:hover{background:color-mix(in srgb, var(--fg) 3%, transparent)}
.pq__open:focus-visible{outline:2px solid var(--brand); outline-offset:-2px}
.pq__open .pq__buyer,.pq__open .pq__sum{display:block}
.pq__stamp{display:inline-flex; align-items:center; gap:.45rem; color:var(--good); font-size:.92rem; font-weight:600}
.pq__tick{width:24px; height:24px; border-radius:50%; display:grid; place-items:center; background:color-mix(in srgb, var(--good) 18%, transparent)}
.pq__tick .ico{width:14px; height:14px}
.pq__acts{display:grid; grid-template-columns:1fr 1fr; gap:.6rem}
.pq__acts:has(.pq__retry[hidden]){grid-template-columns:1fr}
.pq__acts .pq__close[hidden]{display:none}
.pq__acts:has(.pq__shut:not([hidden])){grid-template-columns:56px 1fr}
.pq__shut{width:56px; min-height:56px; display:grid; place-items:center; padding:0; border:1px solid var(--line); border-radius:16px; background:transparent; color:var(--fg); cursor:pointer; transition:background .15s, border-color .15s}
.pq__shut:hover{background:color-mix(in srgb, var(--fg) 6%, transparent)} .pq__shut:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.pq__shut[hidden]{display:none} .pq__shut .ico{width:20px; height:20px}
.pq__head{display:flex; align-items:center; justify-content:space-between; gap:.75rem}
.pq__x{width:44px; height:44px; margin:-.4rem -.5rem -.4rem 0; flex:none; display:grid; place-items:center; border:0; border-radius:50%; background:color-mix(in srgb, var(--fg) 8%, transparent); color:var(--fg); cursor:pointer; transition:background .2s, color .2s}
.pq__x:hover{background:color-mix(in srgb, var(--fg) 6%, transparent); color:var(--fg)}
.pq__x:disabled{opacity:.35; cursor:default} .pq__x .ico{width:20px; height:20px}
.pq__next{min-height:56px; display:flex; align-items:center; justify-content:space-between; gap:.75rem; padding:.5rem 1.1rem; text-align:left; cursor:pointer}
.pq__next[hidden]{display:none}
.pq__next-t{display:grid; min-width:0} .pq__next-t b{font-size:1rem; font-weight:700; line-height:1.2}
.pq__next-t small{font-size:.8rem; font-weight:500; opacity:.85; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.pq__next .ico{width:22px; height:22px; flex:none; transition:transform .2s var(--ease-out, ease-out)}
.pq__next:hover .ico{transform:translateX(3px)}
.pq__next:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.pq__retry{min-height:48px; justify-content:center; cursor:pointer} .pq__retry[hidden]{display:none}
.pq__steps[hidden]{display:none}
/* Printed: one line is enough, the room goes to what has to be packed. */
.pq__steps.is-all .pq__step:not([data-step="3"]){display:none}
.pq__main{display:grid; gap:.2rem; min-width:0}
.pq__top{display:flex; align-items:center; gap:.5rem} .pq__id{font-weight:600}
.pq__buyer{font-size:1.05rem; font-weight:600; line-height:1.3; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.pq__sum{font-size:.85rem; color:var(--muted)}
.pq__go{min-height:48px; min-width:96px; justify-content:center; font-size:1rem; cursor:pointer}
.pq__go:disabled{cursor:default}
.pq__go .ico{display:none; width:18px; height:18px}
.pq__go[data-mode="pair"]{background:transparent; color:var(--fg); border:1px solid var(--brand); box-shadow:none}
.pq__go[data-mode="pair"] .ico{display:block}
.pq__link{display:inline-flex; align-items:center; gap:.4rem} .pq__link .ico{width:16px; height:16px}
.pq__link[hidden]{display:none}
.pq__row.is-short{border-color:color-mix(in srgb, var(--bad) 45%, var(--line))}
.pq__row.is-short .pq__go{background:transparent; color:var(--dim); border:1px solid var(--line); box-shadow:none; opacity:1}
.pq__short{display:flex; align-items:flex-start; gap:.4rem; margin-top:.35rem; color:var(--bad); font-size:.85rem; line-height:1.35}
.pq__short[hidden]{display:none}
.pq__short .ico{width:16px; height:16px; flex:none; margin-top:.1rem}
.pq__sheet{width:min(620px, 100%); max-height:90dvh; margin:auto auto 0; padding:0; border:0; border-radius:20px 20px 0 0; background:var(--panel); color:var(--fg); box-shadow:0 -20px 60px rgba(0,0,0,.5)}
@media (min-width:700px){.pq__sheet{margin:auto; border-radius:20px}}
.pq__sheet:focus,.pq__sheet:focus-visible{outline:none}
.pq__sheet::backdrop{background:rgba(0,0,0,.55); backdrop-filter:blur(2px)}
.pq__sheet[open]{animation:pq-up .22s var(--ease-out, ease-out)}
@keyframes pq-up{from{transform:translateY(24px); opacity:0} to{transform:none; opacity:1}}
.pq__sheet-in{display:flex; flex-direction:column; gap:.9rem; padding:.75rem 1.25rem 1.25rem; overflow:auto; max-height:90dvh}
.pq__sheet-in > *{flex:none}
.pq__sheet-in > .pq__goods-list{flex:0 1 auto; min-height:0; overflow:auto; overscroll-behavior:contain}
/* A phone, or a short screen, scrolls the sheet as one page with the buttons held at the
   bottom; a list two rows tall would hide what is in the box. */
@media (max-height:640px),(max-width:480px){
  .pq__sheet-in{padding-bottom:0}
  .pq__sheet-in > .pq__goods-list{flex:none; overflow:visible}
  /* How the label is doing, and why it failed, stay above a long list. */
  .pq__sheet-in > .pq__grab,.pq__sheet-in > .pq__head,.pq__sheet-in > .pq__sub{order:-2}
  .pq__sheet-in > .pq__steps,.pq__sheet-in > .pq__err{order:-1}
  .pq__sheet-in > .pq__acts{position:sticky; bottom:0; z-index:2; margin:0 -1.25rem; padding:.75rem 1.25rem 1.25rem; background:var(--panel); box-shadow:0 -14px 18px -14px rgba(0,0,0,.45)}
}
.pq__grab{align-self:center; width:40px; height:4px; border-radius:2px; background:var(--line)}
.pq__title:focus{outline:none} .pq__title{margin:0; font-size:1.15rem; font-weight:600} .pq__sub{margin:-.6rem 0 0; color:var(--muted); font-size:.85rem}
.pq__goods-list{list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.6rem}
/* Never squeezed: a card shorter than its contents would hide an item from the packer. */
.pq__goods-list > *{flex:none}
.pq__goods-list.has-more{-webkit-mask-image:linear-gradient(#000 calc(100% - 44px), transparent); mask-image:linear-gradient(#000 calc(100% - 44px), transparent)}
.pq__total{display:flex; align-items:baseline; justify-content:space-between; gap:.75rem; margin:0; padding:.6rem .9rem; border-radius:12px; background:color-mix(in srgb, var(--brand) 16%, transparent); font-size:.95rem; font-weight:500}
.pq__total[hidden]{display:none} .pq__total b{font-size:1.05rem; font-weight:700; white-space:nowrap} .pq__total .mono{font-size:1.35rem}
.pq__good{border:1px solid var(--line); border-radius:16px; background:var(--panel-2); overflow:hidden}
.pq__take{display:grid; grid-template-columns:72px minmax(0,1fr) auto; align-items:center; gap:.95rem; padding:.65rem}
.pq__pic{width:72px; height:72px; border-radius:12px; overflow:hidden; display:grid; place-items:center; background:color-mix(in srgb, var(--brand) 16%, var(--panel)); color:var(--brand)}
.pq__pic img{width:100%; height:100%; object-fit:cover; display:block} .pq__pic .ico{width:52%; height:52%; stroke-width:1.3}
.pq__gname{display:grid; justify-items:start; gap:.3rem; min-width:0} .pq__gname b{font-size:1.05rem; font-weight:600; line-height:1.25; overflow-wrap:anywhere}
.pq__gname small{color:var(--muted); font-size:.85rem}
.pq__size{padding:.14rem .6rem; border-radius:8px; background:var(--fg); color:var(--panel); font-size:1rem; font-weight:700; line-height:1.35}
.pq__qty{display:grid; justify-items:center; gap:.15rem; min-width:3.4rem; text-align:center}
.pq__qty b{min-width:3.2rem; padding:.3rem .5rem; border-radius:12px; border:1.5px solid var(--line); font-size:1.35rem; font-weight:700; line-height:1.2}
.pq__qty.is-many b{border-color:var(--warn); background:color-mix(in srgb, var(--warn) 18%, transparent); color:var(--warn)}
.pq__qty small{font-size:.75rem; color:var(--muted); white-space:nowrap}
/* A bundle: what was sold on top, what to take grouped and stepped in underneath it. */
.pq__bhead{display:grid; grid-template-columns:52px minmax(0,1fr) auto; align-items:center; gap:.85rem; padding:.65rem .85rem .65rem .65rem}
.pq__bhead .pq__pic{width:52px; height:52px; border-radius:10px} .pq__bhead .pq__gname{gap:.15rem} .pq__bhead .pq__gname b{font-size:1rem}
.pq__btag{padding:.06rem .45rem; border-radius:6px; background:color-mix(in srgb, var(--done) 20%, transparent); color:var(--done); font-size:.72rem; font-weight:700; letter-spacing:.06em; text-transform:uppercase}
.pq__btag--gift{background:color-mix(in srgb, var(--warn) 22%, transparent); color:var(--warn); margin-right:.3rem}
.pq__bqty{color:var(--muted); font-size:.85rem; white-space:nowrap} .pq__bqty b{color:var(--fg); font-size:1rem}
.pq__inside{--rail:1.1rem; position:relative; margin:0 .65rem .65rem 2.25rem}
.pq__ihead{margin:0 0 .5rem; font-size:.9rem; font-weight:600; color:var(--fg)}
.pq__parts{list-style:none; margin:0; padding:0; display:grid; gap:.5rem}
.pq__part{position:relative; border-radius:14px; background:var(--panel); border:1px solid var(--line)}
/* The rail: every item hangs off the bundle it belongs to, down to the last one. */
.pq__part::before{content:''; position:absolute; left:calc(var(--rail) * -1); top:-.55rem; bottom:50%; width:var(--rail); box-sizing:border-box; border-left:2px solid var(--brand); border-bottom:2px solid var(--brand); border-bottom-left-radius:12px; pointer-events:none}
.pq__part:not(:last-child)::after{content:''; position:absolute; left:calc(var(--rail) * -1); top:-.55rem; bottom:-.55rem; border-left:2px solid var(--brand); pointer-events:none}
.pq__part:first-child::before,.pq__part:first-child::after{top:-1.9rem}
@media (max-width:480px){
  .pq__take{grid-template-columns:60px minmax(0,1fr) auto; gap:.7rem; padding:.55rem} .pq__take .pq__pic{width:60px; height:60px}
  .pq__inside{--rail:.8rem; margin-left:1.5rem; margin-right:.5rem}
  .pq__qty{min-width:2.8rem} .pq__qty b{min-width:2.7rem; font-size:1.2rem}
}
.pq__steps{display:grid; gap:.45rem; padding:.75rem .9rem; border-radius:12px; background:color-mix(in srgb, var(--fg) 4%, transparent)}
.pq__step{display:flex; align-items:center; gap:.6rem; color:var(--dim); font-size:.92rem}
.pq__step i{width:18px; height:18px; border-radius:50%; border:2px solid var(--line); flex:none; display:grid; place-items:center}
.pq__step.is-now{color:var(--fg)} .pq__step.is-now i{border-color:var(--warn); border-top-color:transparent; animation:pq-spin .8s linear infinite}
.pq__step.is-done{color:var(--good)} .pq__step.is-done i{border-color:var(--good); background:var(--good)}
.pq__step.is-done i::after{content:''; width:5px; height:9px; border:solid var(--panel); border-width:0 2px 2px 0; transform:translateY(-1px) rotate(45deg)}
.pq__step.is-fail{color:var(--bad)} .pq__step.is-fail i{border-color:var(--bad)}
@keyframes pq-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion: reduce){.pq__sheet[open],.pq__step.is-now i,.pq__row--done.is-new{animation:none} .pq__ink{transition:none}}
.pq__err{margin:0; font-size:.9rem}
.pq__again{width:min(420px, calc(100% - 2rem)); margin:auto; padding:0; border:1px solid var(--line); border-radius:20px; background:var(--panel); color:var(--fg); box-shadow:0 30px 80px -20px rgba(0,0,0,.65)}
.pq__again::backdrop{background:rgba(0,0,0,.6); backdrop-filter:blur(3px)}
.pq__again[open]{animation:pq-pop .22s var(--ease-out, ease-out)}
@keyframes pq-pop{from{transform:scale(.96); opacity:0} to{transform:none; opacity:1}}
.pq__again-in{display:grid; gap:.85rem; padding:1.4rem 1.3rem 1.2rem; text-align:center}
.pq__again-ico{justify-self:center; width:52px; height:52px; border-radius:16px; display:grid; place-items:center; color:var(--warn);
  background:color-mix(in srgb, var(--warn) 14%, transparent); border:1px solid color-mix(in srgb, var(--warn) 32%, transparent)}
.pq__again-ico .ico{width:26px; height:26px}
.pq__again-h{margin:0; font-size:1.12rem; font-weight:650; letter-spacing:-.01em}
.pq__again-id{margin:-.35rem 0 0; display:grid; gap:.15rem}
.pq__again-id b{font-size:1.5rem; font-weight:700; letter-spacing:.01em}
.pq__again-id span{color:var(--muted); font-size:.9rem}
.pq__again-facts{margin:0; display:grid; grid-template-columns:1fr 1fr; border:1px solid var(--line); border-radius:14px; overflow:hidden; text-align:left}
.pq__again-facts div{padding:.65rem .8rem; display:grid; gap:.15rem}
.pq__again-facts div + div{border-left:1px solid var(--line)}
.pq__again-facts dt{font-size:.72rem; letter-spacing:.05em; text-transform:uppercase; color:var(--dim)}
.pq__again-facts dd{margin:0; font-size:.95rem; font-weight:600}
.pq__again-facts div:last-child dd{color:var(--warn)}
.pq__again-p{margin:0; font-size:.9rem; line-height:1.5; color:var(--muted)}
.pq__again-p b{color:var(--fg)}
.pq__again-acts{display:grid; grid-template-columns:1fr 1.4fr; gap:.6rem; margin-top:.2rem}
.pq__again-acts .pq__close,.pq__again-go{min-height:50px; justify-content:center}
.pq__again-go{gap:.5rem}
@media (prefers-reduced-motion: reduce){.pq__again[open]{animation:none}}
.pq__close{min-height:48px; border-radius:999px; border:1px solid var(--line); background:transparent; color:var(--fg); font:inherit; font-weight:600; cursor:pointer}
.pq__close:disabled{opacity:.45; cursor:default}
.lb-short{display:inline-flex; align-items:flex-start; gap:.3rem; white-space:normal; font-size:.85rem} .lb-short .ico{width:15px; height:15px; margin-top:.15rem}
.lb-to{display:inline-flex; align-items:center; gap:.45rem; padding:.18rem .55rem .18rem .2rem; border-radius:999px; font-size:.84rem; font-weight:500;
  color:var(--fg); background:color-mix(in srgb,var(--accent) 12%,transparent); border:1px solid color-mix(in srgb,var(--accent) 26%,transparent)}
.lb-to__a{width:1.4rem; height:1.4rem; border-radius:50%; display:grid; place-items:center; font-size:.7rem; font-weight:700;
  color:var(--accent); background:color-mix(in srgb,var(--accent) 18%,transparent)}
.lb-none{font-size:.82rem; color:var(--dim)}
.lb-free{display:inline-grid; place-items:center; width:1.75rem; height:1.75rem; margin:-.4rem -.35rem -.4rem .1rem; padding:0; border:0; border-radius:999px; background:none; color:var(--muted); cursor:pointer; transition:background-color .15s, color .15s} .lb-free:hover, .lb-free:focus-visible{background:color-mix(in srgb, var(--stop, #e5484d) 14%, transparent); color:var(--stop, #e5484d); outline:none} .lb-free .ico{width:.8rem; height:.8rem}
.lb-assign{display:inline-flex; align-items:center; gap:.4rem} .lb-assign .dr__in{min-width:9rem}
.lb-packers{gap:.4rem}
.lb-tip{position:relative; display:inline-flex; vertical-align:-.2em; color:var(--muted); cursor:help; border-radius:50%}
.lb-tip .ico{width:1rem; height:1rem}
.lb-tip:hover, .lb-tip:focus-visible{color:var(--fg); outline:none}
.lb-tip::after{content:attr(data-tip); position:absolute; right:0; bottom:calc(100% + 6px); z-index:5;
  white-space:nowrap; padding:.35rem .55rem; border-radius:6px; font-size:.8rem; line-height:1.3;
  background:var(--panel-2); color:var(--fg); border:1px solid var(--line); box-shadow:0 4px 14px rgba(0,0,0,.25);
  opacity:0; transform:translateY(2px); pointer-events:none; transition:opacity .12s, transform .12s}
.lb-tip:hover::after, .lb-tip:focus-visible::after{opacity:1; transform:none}
.note{font-size:.75rem; color:var(--muted)}
/* --- the ink slab: this page's numbers at display size, hairlines between them --- */
.strip{display:flex; align-items:center; gap:.5rem 0; flex-wrap:wrap; padding:.25rem 1.1rem; margin-bottom:1rem;
  border-radius:var(--radius)}
.strip__grow{flex:1}
.backbar{margin:0 0 .85rem}
.stat{display:flex; flex-direction:column-reverse; gap:.3rem; white-space:nowrap; padding:1rem 1.6rem 1rem 0; margin-right:1.6rem;
  border-right:1px solid var(--ink-line)}
.stat__n{font-size:clamp(1.45rem,2vw,1.9rem); font-weight:600; letter-spacing:-.03em; line-height:1;
  font-variant-numeric:tabular-nums}
.stat__l{font-size:.66rem; letter-spacing:.1em; text-transform:uppercase; color:var(--muted)}
.strip .search{min-width:190px}
@media (max-width:640px){ .stat{padding:.7rem 1rem .7rem 0; margin-right:1rem} .strip{padding:.15rem .9rem} }

/* --- product cards: three across on a desktop, one on a phone --- */
/* 190px, not 300px. The picture is square and spans the card, so the column width sets
   the card height twice over - at 300px a row of five filled the screen and everything
   else was a scroll away. At this width a 1900px screen shows nine across and three rows
   deep, which is most of the catalogue at once. */
.cards{display:grid; grid-template-columns:repeat(auto-fill,minmax(190px,1fr)); gap:.55rem; padding:1rem}
.grp{grid-column:1/-1; margin:.6rem 0 -.1rem; font-size:.72rem; letter-spacing:.08em;
  text-transform:uppercase; color:var(--muted); font-weight:500}
.grp:first-child{margin-top:0}
.grp__n{margin-left:.5rem; opacity:.55; letter-spacing:0}
.grp--fam{margin:.35rem 0 -.2rem; font-size:.84rem; letter-spacing:0; text-transform:none; font-weight:600; color:var(--fg)}
.grp--fam .grp__n{font-weight:400; font-size:.72rem; letter-spacing:.06em; text-transform:uppercase}
.grp[hidden],.card[hidden]{display:none}

.card{position:relative}
.card__link{display:flex; flex-direction:column; gap:.25rem; color:inherit; text-decoration:none; border-radius:inherit}
.card__link:focus-visible{outline:2px solid var(--brand); outline-offset:3px}
.card__pick{position:absolute; top:.95rem; left:.95rem; z-index:2; display:grid; place-items:center; width:28px; height:28px; border-radius:8px; cursor:pointer;
  background:color-mix(in srgb, var(--panel) 82%, transparent); border:1px solid var(--line); opacity:0; transition:opacity var(--t-fast)}
.card:hover .card__pick, .card__pick:focus-within, .cards.is-picking .card__pick, .card.is-picked .card__pick{opacity:1}
.card__pick input{accent-color:var(--brand); width:16px; height:16px; margin:0; cursor:pointer}
.card.is-picked{border-color:var(--brand); box-shadow:0 0 0 1px var(--brand) inset}
.card__dots{display:inline-flex; gap:.3rem; align-items:center}
.dot{width:8px; height:8px; border-radius:50%; display:inline-block; background:var(--dim)}
.dot--live{background:var(--good, #6fbf73)}
.dot--off{background:transparent; border:1.5px solid var(--muted)}
.dot--none{background:transparent; border:1.5px dashed var(--dim)}
.pl__bar{display:flex; align-items:center; gap:.75rem; flex-wrap:wrap; padding:1rem 1rem 0}
.pl__filters{display:flex; flex-wrap:wrap; gap:.35rem; flex:1}
.pl__view{display:inline-flex; border:1px solid var(--line); border-radius:9px; overflow:hidden}
.pl__vbtn{display:grid; place-items:center; width:40px; height:36px; border:0; background:transparent; color:var(--muted); cursor:pointer}
.pl__vbtn.is-on{background:var(--panel-2); color:var(--fg)}
.pl__vbtn .ico{width:17px; height:17px}
.pl__vbtn:focus-visible{outline:2px solid var(--brand); outline-offset:-2px}
/* Table view: the same cards, laid out as rows - nothing re-rendered, just restyled. */
.cards.is-table{grid-template-columns:minmax(0,1fr); gap:.3rem}
.cards.is-table .card{padding:.4rem .6rem .4rem 3rem}
.cards.is-table .card__pick{top:50%; left:.7rem; transform:translateY(-50%); opacity:1}
.cards.is-table .card__link{display:grid; grid-template-columns:44px minmax(0,2.2fr) minmax(0,1.1fr) minmax(0,1.6fr) minmax(0,1fr); align-items:center; gap:.9rem}
.cards.is-table .card__img{width:44px; height:44px; aspect-ratio:1; font-size:0}
.cards.is-table .card__top{grid-column:2; grid-row:1}
.cards.is-table .card__sku{grid-column:3; grid-row:1}
.cards.is-table .card__stock{grid-column:4; grid-row:1; border:0; padding:0; margin:0}
.cards.is-table .card__foot{grid-column:5; grid-row:1}
.cards.is-table .card:hover{transform:none}
.bk{position:sticky; bottom:0; z-index:20; margin:1rem; padding:.75rem .9rem; border:1px solid color-mix(in srgb, var(--brand) 45%, var(--line)); border-radius:var(--radius);
  background:color-mix(in srgb, var(--panel) 92%, transparent); backdrop-filter:blur(var(--blur)); box-shadow:0 18px 40px -24px rgba(0,0,0,.6)}
.bk__row{display:flex; align-items:center; gap:.45rem; flex-wrap:wrap}
.bk__n{font-size:.86rem; margin-right:.4rem}
.bk__btn{font:inherit; font-size:.8rem; min-height:38px; padding:.35rem .8rem; border-radius:999px; border:1px solid var(--line); background:var(--panel-2); color:var(--fg); cursor:pointer;
  transition:border-color var(--t-fast)}
.bk__btn:hover{border-color:var(--brand)}
.bk__btn.is-on{border-color:var(--brand); color:var(--brand)}
.bk__btn--bad:hover{border-color:var(--bad); color:var(--bad)}
.bk__btn:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.bk[hidden], .bk__f[hidden]{display:none}
.bk__f{display:flex; align-items:flex-end; gap:.6rem; flex-wrap:wrap; margin-top:.75rem; padding-top:.75rem; border-top:1px solid var(--line)}
.bk__in{display:flex; flex-direction:column; gap:.25rem; font-size:.74rem; color:var(--muted)}
.bk__in input, .bk__in select{font:inherit; font-size:.88rem; color:var(--fg); background:var(--panel-2); border:1px solid var(--line); border-radius:9px; padding:.45rem .6rem; min-height:40px; min-width:9rem}
.bk__chs{display:flex; gap:.4rem; flex-wrap:wrap}
.bk__chs label, .bk__chk{display:inline-flex; align-items:center; gap:.35rem; font-size:.8rem; padding:.35rem .6rem; min-height:40px; border:1px solid var(--line); border-radius:999px; cursor:pointer}
.bk__chs input, .bk__chk input{accent-color:var(--brand); margin:0}
.bk__note{font-size:.8rem; color:var(--muted); align-self:center}
@media (max-width:760px){.cards.is-table .card__link{grid-template-columns:44px minmax(0,1fr); row-gap:.2rem} .cards.is-table .card__sku,.cards.is-table .card__stock,.cards.is-table .card__foot{grid-column:2; grid-row:auto}}
.card{display:flex; flex-direction:column; gap:.25rem; padding:.55rem .6rem; text-decoration:none;
  color:var(--fg); background:var(--glass-2); border:1px solid var(--glass-line); border-radius:var(--radius-s);
  transition:border-color var(--t-base) var(--ease-out),background var(--t-base) var(--ease-out),transform var(--t-base) var(--ease-out)}
.card:hover{border-color:var(--brand); background:var(--panel); transform:translateY(-2px);
  box-shadow:0 8px 20px -14px color-mix(in srgb,var(--brand) 70%,transparent)}
.card:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.card__top{display:flex; align-items:baseline; gap:.35rem; flex-wrap:wrap}
.card__name{font-size:.82rem; font-weight:500; line-height:1.25}
.card__sku{font-size:.64rem; color:var(--dim)}
/* Label above number rather than beside it. Three channels side by side as "TOKPED 199"
   needs more width than a 190px card has, and wrapping them put the Shopify count on a
   line of its own at random. Stacked, all three fit in one tidy row at any width. */
.card__stock{display:grid; grid-auto-flow:column; grid-auto-columns:1fr; gap:.25rem;
  padding:.3rem 0; border-top:1px solid var(--line); border-bottom:1px solid var(--line); margin-top:.1rem}
.qty{display:flex; flex-direction:column; align-items:center; gap:.05rem; font-size:.82rem; min-width:0}
.qty i{font-style:normal; font-size:.58rem; letter-spacing:.04em; text-transform:uppercase; color:var(--muted);
  font-family:"Inter",sans-serif}
.qty b{font-weight:600; font-variant-numeric:tabular-nums}
.card__foot{display:flex; align-items:center; justify-content:space-between; gap:.35rem;
  flex-wrap:wrap; font-size:.76rem}
.badge{font-size:.63rem; letter-spacing:.04em; text-transform:uppercase;
  padding:.1rem .35rem; border-radius:4px; background:var(--panel); color:var(--muted)}
.badge--b{color:var(--done); background:color-mix(in srgb,var(--done) 16%,transparent)}
.row{cursor:pointer}

/* --- dense tables: two lines of content in the height one used to take --- */
.dense td{padding:.5rem 1rem; vertical-align:middle}
.dense th{padding:.55rem 1rem}
.pick__n{display:block; font-size:.88rem; line-height:1.35}
.pick__s{display:block; font-size:.72rem; color:var(--dim); line-height:1.3; margin-top:.05rem}
.pick__q{font-size:1.25rem; font-weight:600; font-variant-numeric:tabular-nums;
  text-align:right; width:1%; white-space:nowrap; color:var(--fg)}
.pick__c{white-space:nowrap}
.pick__c .mini{border:1px solid color-mix(in srgb,var(--chip,var(--line)) 45%,transparent);
  color:var(--chip,var(--muted)); background:transparent; margin-right:.25rem}
.strip .note{font-size:.76rem}
/* --- worklist --- */
.wl__bar{display:flex; align-items:center; gap:.45rem; flex-wrap:wrap; padding:0 1rem 1rem}
.wl__sep{width:1px; height:22px; background:var(--line); margin:0 .25rem}
/* The commit button follows the list down the page - on a thirty-order day the action
   should never be something you have to scroll back to find. */
.wl__go{position:sticky; bottom:0; padding:1rem; margin-top:.5rem;
  background:linear-gradient(to top,color-mix(in srgb,var(--bg) 94%,transparent) 65%,transparent);
  display:flex; justify-content:center}
.wl__go .wo__go{max-width:24rem}

/* --- the queue, one row per parcel --- */
.wtab__wrap{padding:0 1rem}
.wtab{width:100%; border-collapse:separate; border-spacing:0; font-size:.86rem}
/* Not sticky. The wrapper scrolls sideways on a narrow screen, and a horizontal scroll
   container is a scroll container in both directions - a header pinned to it lands part
   way down the table instead of at the top of the viewport. The commit bar follows the
   page down; the header does not need to. */
.wtab thead th{text-align:left;
  font-size:.68rem; font-weight:600; letter-spacing:.07em; text-transform:uppercase; color:var(--dim);
  padding:.55rem .7rem; white-space:nowrap; border-bottom:1px solid var(--line)}
.wtab tbody td{padding:.6rem .7rem; border-bottom:1px solid var(--line); vertical-align:middle}
.wtab tbody tr:last-child td{border-bottom:0}
.wtab .num{text-align:right; font-variant-numeric:tabular-nums}
.wtab__pick{width:1%; padding-right:0}
.wtab__who{max-width:14rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.wtab__car{display:inline-flex; align-items:center; gap:.35rem; color:var(--muted)}
.wtab__retry{display:flex; align-items:center; gap:.35rem; margin-top:.3rem; font-size:.8rem; font-weight:600; color:var(--warn); text-decoration:underline; text-underline-offset:2px}
.wtab__retry .ico{width:14px; height:14px; flex:none}
.wtab__sla{width:1%}
.wo{cursor:pointer; transition:background var(--t-fast)}
.wo:hover td{background:var(--glass-2)}
.wo:focus-within td{background:var(--glass-2)}
/* Selected is the resting state here - everything arrives ticked - so the mark is a
   quiet rail down the left rather than a wash of colour across forty rows. */
.wo:has(.wo__pick:checked) td:first-child{box-shadow:inset 3px 0 0 var(--brand)}
.wo:not(:has(.wo__pick:checked)) td{color:var(--dim)}
.wo__pick{width:17px; height:17px; flex:none; cursor:pointer; accent-color:var(--brand)}
/* --- the SLA chip: how long is left, and how loudly to say so --- */
.sla{display:inline-flex; align-items:center; gap:.38rem; align-self:flex-start; white-space:nowrap;
  padding:.24rem .6rem .24rem .45rem; border-radius:999px; font-size:.73rem; font-weight:600;
  border:1px solid color-mix(in srgb,var(--sla) 42%,transparent);
  background:color-mix(in srgb,var(--sla) 13%,transparent); color:var(--sla);
  --sla:var(--muted); transition:color var(--t-base), border-color var(--t-base), background var(--t-base)}
.sla .ico{width:13px; height:13px; flex:none}
.sla__at{font-weight:400; font-size:.69rem; opacity:.72; white-space:nowrap}
.sla[data-tone="calm"]{--sla:var(--muted)}
.sla[data-tone="soon"]{--sla:var(--warn)}
.sla[data-tone="now"]{--sla:var(--cta-hi)}
.sla[data-tone="over"]{--sla:var(--bad)}
/* Only the two that need a decision now pull the eye; a five-day deadline must not. */
.sla[data-tone="now"],.sla[data-tone="over"]{animation:slaPulse 2.4s var(--ease-soft) infinite}
@keyframes slaPulse{0%,100%{box-shadow:0 0 0 0 color-mix(in srgb,var(--sla) 34%,transparent)}
  55%{box-shadow:0 0 0 5px color-mix(in srgb,var(--sla) 0%,transparent)}}
@media (max-width:640px){ .sla__at{display:none} }
@media (prefers-reduced-motion:reduce){ .sla{animation:none !important} }
.wtab__car .ico{width:14px; height:14px; color:var(--muted)}
/* A row outside the chosen courier stays readable but steps back. */
.wo--dim td{opacity:.42}
.wo--dim:hover td{opacity:1}
@media (max-width:820px){ .wtab__who{max-width:9rem} }
.wl__bar .chip b{margin-left:.25rem; font-weight:600; font-variant-numeric:tabular-nums}
.wo__in{display:flex; gap:.35rem}
.wo__in .trk{flex:1; width:auto; min-width:0}
.wo__in .trk--s{flex:0 0 6.5rem}
.wo__go{font:inherit; font-size:.86rem; font-weight:600; padding:.55rem 1rem; min-height:42px;
  width:100%; border-radius:999px; cursor:pointer; color:#fff; border:1px solid transparent;
  background:linear-gradient(155deg,var(--cta-a),var(--cta-b));
  box-shadow:0 1px 0 rgba(255,255,255,.14) inset, 0 12px 26px -14px color-mix(in srgb,var(--cta-a) 85%,transparent);
  transition:filter var(--t-base) var(--ease-out), transform var(--t-fast) var(--ease-out)}
.wo__go:hover{filter:brightness(1.08); transform:translateY(-1px)}
.wo__go:active{transform:none}
.wo__go:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.wo__go:disabled{opacity:.45; cursor:not-allowed; filter:none}
/* Cards arrive as one wave, same cap as the product grid. */
.wl__grid .wo{animation:rise 340ms var(--ease-out) both}
.wl__grid .wo:nth-child(6n+1){animation-delay:120ms}
.wl__grid .wo:nth-child(6n+2){animation-delay:160ms}
.wl__grid .wo:nth-child(6n+3){animation-delay:200ms}
.wl__grid .wo:nth-child(6n+4){animation-delay:240ms}
.wl__grid .wo:nth-child(6n+5){animation-delay:280ms}
.wl__grid .wo:nth-child(6n){animation-delay:320ms}
@media (max-width:640px){ .wl__grid{padding:0 .75rem} }

/* --- stock editing --- */
/* --- stock as a table: every channel under its own heading --- */
.stt__wrap{padding:0 1rem}
.stt{width:100%; border-collapse:separate; border-spacing:0; font-size:.86rem}
.stt thead th{text-align:left; padding:.5rem .6rem; border-bottom:1px solid var(--line);
  font-size:.68rem; font-weight:600; letter-spacing:.07em; text-transform:uppercase; color:var(--dim)}
.stt thead th.stt__q{text-align:right}
.stt thead .cm{border:0; background:transparent; padding:0; font-size:.7rem}
.stt tbody td{padding:.45rem .6rem; border-bottom:1px solid var(--line); vertical-align:middle}
.stt tbody tr:last-child td{border-bottom:0}
.st:hover td{background:var(--glass-2)}
/* The state colours the left edge instead of the whole row: forty rows washed in amber
   is a page that reads as one alarm rather than the four that need attention. */
.st td:first-child{box-shadow:inset 3px 0 0 transparent}
.st--new td:first-child{box-shadow:inset 3px 0 0 var(--warn)}
.st--held td:first-child{box-shadow:inset 3px 0 0 var(--act)}
.st--drift td:first-child{box-shadow:inset 3px 0 0 var(--info)}
.st--ready td:first-child{box-shadow:inset 3px 0 0 var(--good)}
.st--blind td:first-child{box-shadow:inset 3px 0 0 var(--bad)}
.st--dirty td{background:color-mix(in srgb,var(--brand) 9%,transparent)}
.stt__pic{width:1%; padding-right:0}
.stt__pic img,.stt__nopic{width:38px; height:38px; border-radius:9px; object-fit:cover; display:block;
  background:var(--panel-2); border:1px solid var(--line)}
.stt__name{min-width:12rem}
.stt__t{display:block; font-weight:600; letter-spacing:-.01em}
.stt__sku{display:block; font-size:.72rem; color:var(--dim)}
.stt__q{width:1%; text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap}
/* A number that disagrees with the master is the whole point of the column. */
.stt__q--off{color:var(--act); font-weight:600}
.stt__q--bad{color:var(--bad); font-weight:600}
.stt__edit{width:1%; white-space:nowrap}
/* In a card the field stretched to fill the width. In a row it only has to hold four
   digits, and anything wider pushes the status column off a laptop screen. */
.stt__edit .st__edit{margin:0; display:inline-flex}
.stt__edit .st__in{flex:none; width:5.5rem}
.stt__edit .st__fix{margin-left:.3rem; vertical-align:middle}
.stt__note{font-size:.78rem; min-width:11rem}
.stt__note .st__vouch{margin-top:.2rem}
tr.grp td{padding:.9rem .6rem .35rem; border-bottom:1px solid var(--line);
  font-size:.74rem; letter-spacing:.06em; text-transform:uppercase; color:var(--muted)}
tr.grp .grp__t{font-weight:600; color:var(--fg); letter-spacing:.02em; text-transform:none; font-size:.9rem}
tr.grp .grp__n{margin-left:.5rem; font-size:.7rem; color:var(--dim)}
/* A person's name is not a label: the uppercase on tr.grp is right for "KAPSUL 90" and
   wrong for "Vanya". Both of these opt out of it. */
tr.grp .grp__by{margin-left:.55rem; font-size:.8rem; font-weight:500; letter-spacing:0;
  text-transform:none; color:var(--muted)}
tr.grp .grp__n--batch{text-transform:none; letter-spacing:0}
tr.grp .grp__sel{display:inline-flex; align-items:center; gap:.5rem; cursor:pointer}
.rpf{margin-bottom:.35rem}
.rpf__quick{display:inline-flex; gap:.35rem; align-items:center; flex-wrap:wrap;
  padding-right:.6rem; margin-right:.2rem; border-right:1px solid var(--glass-line)}
.rpf__to{color:var(--dim); padding:0 .1rem}
.rpf__n{font-size:.8rem; color:var(--muted); white-space:nowrap}
.lbs__in{min-width:16rem; flex:0 1 22rem}
.lbf__row{display:inline-flex; align-items:center; gap:1.1rem}
.lbf{position:relative; display:inline-flex; align-items:center; gap:.4rem; margin:-.3rem -.5rem; padding:.3rem 1.6rem .3rem .5rem; border-radius:9px; cursor:pointer;
  transition:background-color .15s, color .15s}
.lbf::after{content:""; position:absolute; right:.6rem; top:50%; width:5px; height:5px; margin-top:-4px; border-right:1.5px solid currentColor; border-bottom:1.5px solid currentColor;
  transform:rotate(45deg); opacity:.7; pointer-events:none}
.lbf:hover{background:color-mix(in srgb,var(--fg) 6%,transparent); color:var(--fg)}
.lbf:focus-within{outline:2px solid var(--brand); outline-offset:1px}
.lbf__w::after{content:attr(data-pick); margin-left:.4rem; text-transform:none; letter-spacing:0; font-weight:600; color:var(--brand)}
.lbf.is-on{background:color-mix(in srgb,var(--brand) 12%,transparent); color:var(--fg)}
/* Produk: the same heading pill, opening a list of checkboxes. The summary is the whole
   pill, so a click anywhere on it opens the list. */
.lbm{padding:0}
.lbm > summary{display:block; padding:.3rem 1.6rem .3rem .5rem; list-style:none; cursor:pointer; border-radius:9px}
.lbm > summary::-webkit-details-marker{display:none}
.lbm > summary:focus-visible{outline:2px solid var(--brand); outline-offset:1px}
.lbm:focus-within{outline:none}
.lbm__pop{position:fixed; z-index:80; font-size:1rem; min-width:17rem; max-width:min(24rem,calc(100vw - 1rem)); overflow:auto;
  padding:.4rem; border-radius:14px; border:1px solid var(--line); background:var(--panel); color:var(--fg);
  box-shadow:0 24px 60px -20px rgba(0,0,0,.6); text-transform:none; letter-spacing:0; font-weight:400; cursor:default}
.lbm__o{display:flex; align-items:center; gap:.65rem; min-height:40px; padding:.45rem .6rem; border-radius:9px; cursor:pointer; font-size:.86rem}
.lbm__o:hover{background:color-mix(in srgb,var(--fg) 6%,transparent)}
.lbm__c{width:17px; height:17px; margin:0; flex:none; accent-color:var(--brand); cursor:pointer}
.lbm__t{flex:1; min-width:0}
.lbm__t small{display:block; font-size:.72rem; color:var(--dim)}
.lbm__n{font-weight:500; color:var(--muted); font-variant-numeric:tabular-nums}
.lbm__pop[hidden]{display:none}
.lbm__o.is-zero{opacity:.45}
.lbm__none{margin:.4rem .6rem; font-size:.82rem; color:var(--dim)}
.lbm__list{display:flex; flex-direction:column}
.lbm__o--other{margin-top:.3rem; border-top:1px solid var(--line); border-radius:0 0 9px 9px}
.lbm__clr{display:block; width:100%; margin-top:.3rem; min-height:38px; font:inherit; font-size:.8rem; font-weight:600;
  border-radius:9px; border:1px solid var(--line); background:transparent; color:var(--muted); cursor:pointer}
.lbm__clr:hover{color:var(--fg); background:color-mix(in srgb,var(--fg) 6%,transparent)}
.lbm__clr:focus-visible{outline:2px solid var(--brand); outline-offset:1px}
.rpf__hint{margin:0 .15rem 1rem; font-size:.78rem; color:var(--dim)}
.xp__c{display:inline-block; padding:.12rem .5rem; border-radius:999px; font-size:.78rem;
  color:var(--act); background:color-mix(in srgb,var(--act) 14%,transparent);
  border:1px solid color-mix(in srgb,var(--act) 32%,transparent)}
@media (max-width:900px){ .stt__note{display:none} .stt thead th:last-child{display:none} }

.st{transition:background var(--t-fast)}
.st[hidden]{display:none}
.filters .chip b{margin-left:.3rem; font-weight:600; font-variant-numeric:tabular-nums}
.filters .chip b.ok{color:var(--good)}
.filters .chip b.flag{color:var(--warn)}
.chip.is-on b{color:inherit}
.cm{display:inline-flex; align-items:center; gap:.3rem; font-size:.84rem; padding:.2rem .45rem;
  border-radius:7px; background:var(--panel); border:1px solid var(--line)}
.cm__i{width:13px; height:13px; flex:none; fill:var(--accent)}
/* The combined storefront glyph is a line drawing, not a filled brand logo. */
.cm__i--o{fill:none; stroke:var(--accent); stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round}
.cm i{font-style:normal; font-size:.66rem; letter-spacing:.03em; text-transform:uppercase;
  color:var(--muted); font-family:"Inter",sans-serif}
.cm b{font-family:"Fira Code",ui-monospace,monospace; font-weight:500; font-variant-numeric:tabular-nums}
/* A channel that already disagrees with the master is the thing worth spotting. */
.cm--off{border-color:color-mix(in srgb,var(--warn) 45%,transparent)}
.cm--off b{color:var(--warn)}
/* Read-only channels are drawn hollow: sync never writes them, and a card that looked
   identical to the others would quietly imply that it does. */
.cm--ro{border-style:dashed}
.cm--ro .cm__i{fill:none; stroke:var(--accent); stroke-width:1.4}
.cm--ro b{color:var(--muted)}
.cm__l{width:11px; height:11px; flex:none; margin-left:.1rem; fill:none; stroke:var(--muted);
  stroke-width:2; stroke-linecap:round; stroke-linejoin:round}
.st__edit{display:flex; align-items:center; gap:.3rem}
.st__b{width:34px; height:34px; flex:none; font:inherit; font-size:1.05rem; line-height:1; cursor:pointer;
  border-radius:8px; border:1px solid var(--line); background:var(--panel); color:var(--muted);
  transition:color var(--t-fast) var(--ease-out), border-color var(--t-fast) var(--ease-out)}
.st__b:hover{color:var(--fg); border-color:var(--brand)}
.st__b:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.st__in{flex:1; min-width:0; font:inherit; font-family:"Fira Code",ui-monospace,monospace;
  font-size:.95rem; text-align:center; padding:.35rem; min-height:34px; border-radius:8px;
  border:1px solid var(--line); background:var(--panel); color:var(--fg); font-variant-numeric:tabular-nums}
.st__in:focus-visible{outline:2px solid var(--brand); outline-offset:1px; border-color:transparent}
.st__fix{font:inherit; font-size:.74rem; padding:.3rem .5rem; min-height:34px; flex:none; cursor:pointer;
  border-radius:8px; border:1px solid var(--line); background:var(--panel); color:var(--muted); white-space:nowrap;
  transition:color var(--t-fast) var(--ease-out), border-color var(--t-fast) var(--ease-out)}
.st__fix:hover{color:var(--fg); border-color:var(--brand)}
.st__note{margin:0; font-size:.76rem; line-height:1.4}
.st__vouch{display:flex; align-items:center; gap:.45rem; font-size:.76rem; color:var(--muted);
  cursor:pointer; padding:.35rem .5rem; border-radius:8px; background:var(--panel);
  border:1px solid var(--line); transition:color var(--t-fast) var(--ease-out)}
.st__vouch:hover{color:var(--fg)}
.st__vouch input{width:15px; height:15px; flex:none; cursor:pointer; accent-color:var(--brand)}
.st__bar{gap:.75rem; flex-wrap:wrap}
.st__apply{display:flex; align-items:center; gap:.5rem}
@media (max-width:640px){ .st__grid{padding:.75rem} }

.act{gap:.3rem}
.trk{font:inherit; font-family:"Fira Code",ui-monospace,monospace; font-size:.8rem; width:9rem;
  padding:.3rem .45rem; min-height:34px; border-radius:7px; text-align:left;
  border:1px solid var(--line); background:var(--panel-2); color:var(--fg)}
.trk--s{width:6.5rem; font-family:"Inter",sans-serif}
.trk:focus-visible{outline:2px solid var(--brand); outline-offset:1px}

/* --- sync bar: what the Stok tab used to be, folded into one line --- */
.sync{display:flex; align-items:center; gap:1rem; flex-wrap:wrap; margin:0 1rem 0;
  padding:.75rem 1rem; border:1px solid var(--glass-line); border-radius:14px; background:var(--glass)}
.sync__txt{font-size:.86rem; flex:1; min-width:14rem}
.sync__d{font-size:.8rem}
.sync__d summary{cursor:pointer; color:var(--muted); list-style:none; padding:.3rem .6rem;
  border:1px solid var(--line); border-radius:8px; min-height:32px; display:inline-flex; align-items:center}
.sync__d summary:hover{color:var(--fg); border-color:var(--brand)}
.sync__d[open]{flex-basis:100%; order:9}
.sync__d[open] summary{margin-bottom:.6rem}
.sync__go{font:inherit; font-size:.85rem; font-weight:600; padding:.45rem 1.1rem; min-height:38px;
  border-radius:999px; cursor:pointer; color:#fff; border:1px solid transparent;
  background:linear-gradient(155deg,var(--cta-a),var(--cta-b)); transition:filter var(--t-base) var(--ease-out)}
.sync__go:hover{filter:brightness(1.12)}
.sync__go:disabled{opacity:.4; cursor:not-allowed; filter:none}

@media (max-width:640px){ .cards{grid-template-columns:repeat(auto-fill,minmax(150px,1fr)); padding:.75rem; gap:.5rem} .dense td,.dense th{padding:.45rem .7rem} }
.plink{color:var(--fg); text-decoration:none; border-bottom:1px solid transparent; transition:border-color .2s}
.plink:hover{border-bottom-color:var(--brand)}
.kv{display:grid; grid-template-columns:auto 1fr; gap:.4rem 1rem; margin:0}
.kv dt{color:var(--muted); font-size:.78rem}
.kv dd{margin:0; font-size:.88rem; overflow-wrap:anywhere}
.visually-hidden{position:absolute; width:1px; height:1px; margin:-1px; padding:0; overflow:hidden;
  clip:rect(0 0 0 0); white-space:nowrap; border:0}
.sec{margin:0; padding:1rem; font-size:.8rem; letter-spacing:.06em; text-transform:uppercase;
  color:var(--muted); border-bottom:1px solid var(--line); background:var(--panel-2)}
.alert--soft{border-color:color-mix(in srgb,var(--warn) 40%,transparent);
  background:color-mix(in srgb,var(--warn) 12%,transparent)}
.alert--soft .ico{color:var(--warn)}
.alert.fz{margin:.75rem 1rem 0}
.alert--ok{border-color:color-mix(in srgb,var(--good) 40%,transparent);
  background:color-mix(in srgb,var(--good) 12%,transparent)}
.alert--ok .ico{color:var(--good)}
/* A success is a toast: floating under the menu wherever the page was scrolled, so it is
   seen; two seconds (as asked), longer while pointed at, or closed by hand. An error stays in the page until it is read. */
.alert--toast{position:fixed; z-index:70; top:5.6rem; left:0; right:0; margin:0 auto;
  width:max-content; max-width:min(560px, calc(100vw - 32px)); background:var(--panel);
  background-image:linear-gradient(color-mix(in srgb,var(--good) 14%,transparent), color-mix(in srgb,var(--good) 14%,transparent));
  box-shadow:0 18px 40px -12px rgba(0,0,0,.45); animation:toast-in 220ms var(--ease-out) both}
.alert--toast.is-going{animation:toast-in 220ms var(--ease-out) reverse both}
@keyframes toast-in{from{opacity:0; transform:translateY(-8px)} to{opacity:1; transform:none}}
.alert__x{display:inline-grid; place-items:center; width:32px; height:32px; margin-left:.25rem; flex:none; border:0; border-radius:8px; background:none; color:var(--muted); cursor:pointer}
.alert__x:hover{color:var(--fg); background:color-mix(in srgb,var(--fg) 8%,transparent)}
.alert__x .ico{width:15px; height:15px}
@media (max-width:700px){.alert--toast{top:auto; bottom:calc(1rem + env(safe-area-inset-bottom, 0px))}}
@media (prefers-reduced-motion:reduce){.alert--toast, .alert--toast.is-going{animation:none}}
.alert.is-going{animation:rise 260ms var(--ease-out) reverse both; pointer-events:none}

.edit{display:flex; gap:.3rem; align-items:center; margin:0}
.edit input{font:inherit; font-family:"Fira Code",ui-monospace,monospace; font-size:.82rem;
  width:6.5rem; padding:.3rem .45rem; min-height:34px; text-align:right; border-radius:7px;
  border:1px solid var(--line); background:var(--panel-2); color:var(--fg)}
.edit input:focus-visible{outline:2px solid var(--brand); outline-offset:1px}
.edit button{font:inherit; font-size:.76rem; padding:.3rem .6rem; min-height:34px; border-radius:7px;
  cursor:pointer; border:1px solid var(--line); background:var(--panel-2); color:var(--muted);
  transition:color var(--t-base) var(--ease-out),border-color var(--t-base) var(--ease-out)}
.edit button:hover{color:var(--fg); border-color:var(--brand)}
/* The commit bar follows the list down the page: on a thirty-label day the button is
   never something you have to scroll back for. */
.apply{position:sticky; bottom:0; z-index:5; display:flex; gap:.75rem; align-items:center; flex-wrap:wrap; padding:1rem;
  border-top:1px solid var(--line); background:color-mix(in srgb,var(--panel) 82%,transparent);
  backdrop-filter:blur(14px); -webkit-backdrop-filter:blur(14px)}
.apply button{font:inherit; font-size:.85rem; font-weight:600; padding:.55rem 1.25rem; min-height:42px;
  border-radius:999px; cursor:pointer; color:#fff; border:1px solid transparent;
  background:linear-gradient(155deg,var(--cta-a),var(--cta-b));
  box-shadow:0 1px 0 rgba(255,255,255,.14) inset, 0 12px 26px -14px color-mix(in srgb,var(--cta-a) 85%,transparent);
  transition:filter var(--t-base) var(--ease-out)}
.apply button:hover{filter:brightness(1.08)}
.apply .chip{color:var(--muted); font-weight:500; background:var(--glass); border:1px solid var(--glass-line); box-shadow:none}
.apply .chip:hover{color:var(--fg); background:var(--glass-2); filter:none}
.apply button:disabled{opacity:.45; cursor:not-allowed; filter:none}
.pick,#head,.grp__pick{width:17px; height:17px; cursor:pointer; accent-color:var(--brand)}
select.dr__in{width:auto; text-align:left; cursor:pointer}

.daterange{display:flex; align-items:center; gap:.4rem; background:var(--glass);
  border:1px solid var(--glass-line); border-radius:999px; padding:3px 3px 3px .8rem; flex-wrap:wrap}
.dr__lbl{font-size:.78rem; color:var(--muted)}
.dr__in{font:inherit; font-size:.8rem; padding:.3rem .5rem; min-height:32px; border-radius:999px;
  border:1px solid transparent; background:var(--glass-2); color:var(--fg); color-scheme:inherit}
.dr__in:hover{border-color:var(--glass-line)}
.dr__go{font:inherit; font-size:.8rem; font-weight:600; padding:.35rem .9rem; min-height:32px;
  border-radius:999px; cursor:pointer; border:1px solid color-mix(in srgb,var(--brand) 55%,transparent);
  background:color-mix(in srgb,var(--brand) 20%,transparent); color:var(--fg);
  transition:background .2s,border-color .2s}
.dr__go:hover{background:color-mix(in srgb,var(--brand) 32%,transparent)}

/* ---- kpi: one ink slab, four figures, hairlines between ---- */
.kpis{display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); margin-bottom:1rem; border-radius:var(--radius); overflow:hidden}
.kpi{position:relative; display:flex; flex-direction:column; gap:.6rem; padding:1.35rem 1.4rem 1.25rem; min-width:0}
.kpi+.kpi{border-left:1px solid var(--ink-line)}
.kpi__ico{position:absolute; top:1.05rem; right:1.05rem; width:32px;height:32px;border-radius:50%;display:grid;place-items:center;
  background:var(--glass); border:1px solid var(--glass-line); color:var(--brand)}
.kpi__ico .ico{width:16px; height:16px}
.kpi.is-act .kpi__ico{color:var(--act); border-color:color-mix(in srgb,var(--act) 40%,transparent)}
.kpi__body{display:flex; flex-direction:column-reverse; gap:.45rem; min-width:0; padding-right:2.4rem}
.kpi__label{margin:0; font-size:.68rem; letter-spacing:.1em; text-transform:uppercase; color:var(--muted)}
.kpi__value{margin:0; font-size:clamp(1.6rem,2.3vw,2.3rem); font-weight:600; letter-spacing:-.035em; line-height:1;
  font-variant-numeric:tabular-nums; overflow-wrap:anywhere}
.kpi.is-act .kpi__value{color:var(--act)}
@media (max-width:900px){
  .kpis{grid-template-columns:1fr 1fr}
  .kpi:nth-child(3){border-left:0}
  .kpi:nth-child(n+3){border-top:1px solid var(--ink-line)}
}
@media (max-width:640px){
  .kpi{padding:1rem 1.1rem}
  .kpi__ico{display:none}
  .kpi__body{padding-right:0}
  .kpi__value{font-size:1.35rem; letter-spacing:-.02em; overflow-wrap:normal}
}

/* ---- channels ---- */
.chs{display:grid; grid-template-columns:repeat(auto-fit,minmax(280px,1fr)); gap:.85rem; margin-bottom:1.5rem}
.ch{padding:1.15rem 1.2rem; background:var(--glass); backdrop-filter:blur(var(--blur)); -webkit-backdrop-filter:blur(var(--blur));
  border:1px solid var(--glass-line); border-radius:var(--radius);
  box-shadow:var(--shadow), inset 0 1px 0 rgba(255,255,255,.04), inset 0 2px 0 var(--accent)}
.ch__head{display:flex; align-items:center; gap:.5rem; margin-bottom:.5rem}
.ch__dot{width:9px;height:9px;border-radius:50%;background:var(--accent);flex:none}
.ch__head h3{margin:0; font-size:.95rem; font-weight:600; flex:1}
.ch__count{font-family:"Fira Code",monospace; font-size:.9rem; color:var(--muted)}
.ch__rev{margin:0 0 .75rem; font-size:1.55rem; font-weight:600; letter-spacing:-.03em; line-height:1.1;
  font-variant-numeric:tabular-nums}
.bar{display:flex; height:7px; border-radius:99px; overflow:hidden; background:var(--panel-2); gap:2px}
.bar--empty{opacity:.5}
.seg{display:block}
.seg--good{background:var(--good)} .seg--info{background:var(--info)} .seg--warn{background:var(--warn)}
.seg--act{background:var(--act)} .seg--bad{background:var(--bad)} .seg--done{background:var(--done)}
.ch__pills{display:flex; flex-wrap:wrap; gap:.35rem; margin-top:.75rem}
.mini{font-size:.72rem; padding:.2rem .5rem; border-radius:6px; background:var(--panel-2); color:var(--muted)}
.mini b{color:var(--fg); font-weight:600}
.mini--good{color:var(--good)} .mini--info{color:var(--info)} .mini--warn{color:var(--warn)}
.mini--act{color:var(--act)} .mini--bad{color:var(--bad)} .mini--done{color:var(--done)}

/* ---- filters + table ---- */
.panel{background:var(--glass); backdrop-filter:blur(var(--blur)) saturate(1.2); -webkit-backdrop-filter:blur(var(--blur)) saturate(1.2);
  border:1px solid var(--glass-line); border-radius:var(--radius);
  box-shadow:var(--shadow), inset 0 1px 0 rgba(255,255,255,.04); overflow:clip}
.filters{display:flex; flex-wrap:wrap; gap:.45rem; padding:1rem; border-bottom:1px solid var(--line); align-items:center}
.chip{font:inherit; font-size:.8rem; padding:.4rem .85rem; min-height:34px; border-radius:999px; cursor:pointer;
  border:1px solid var(--glass-line); background:var(--glass); color:var(--muted); transition:color .2s,border-color .2s,background .2s}
.chip:hover{color:var(--fg); border-color:var(--chip,var(--brand))}
.chip.is-on{background:color-mix(in srgb,var(--chip,var(--brand)) 18%,transparent);
  border-color:color-mix(in srgb,var(--chip,var(--brand)) 55%,transparent); color:var(--fg); font-weight:600}
.chip b{font-weight:600}
.grow{flex:1}
.search{font:inherit; font-size:.85rem; padding:.45rem .9rem; min-height:34px; min-width:200px;
  border-radius:999px; border:1px solid var(--glass-line); background:var(--panel-2); color:var(--fg)}
.search::placeholder{color:var(--dim)}
.scroll{overflow-x:auto}
table{width:100%; border-collapse:collapse; font-size:.88rem}
th{position:sticky; top:0; background:color-mix(in srgb,var(--panel) 90%,transparent); backdrop-filter:blur(10px); text-align:left; font-weight:500; font-size:.74rem;
  letter-spacing:.06em; text-transform:uppercase; color:var(--muted); padding:.7rem 1rem; white-space:nowrap}
th.num{text-align:right}
td{padding:.7rem 1rem; border-top:1px solid var(--line); vertical-align:middle}
tbody tr{transition:background .15s}
tbody tr:hover{background:var(--panel-2)}
.tag{--accent-text:color-mix(in srgb,var(--accent) 85%,#fff); font-size:.72rem; font-weight:600; padding:.2rem .55rem; border-radius:6px; white-space:nowrap;
  color:var(--accent-text); background:color-mix(in srgb,var(--accent) 14%,transparent);
  border:1px solid color-mix(in srgb,var(--accent) 35%,transparent)}
@media (prefers-color-scheme:light){
  :root:not([data-theme="dark"]) .tag{--accent-text:color-mix(in srgb,var(--accent) 62%,#000)}
}
:root[data-theme="light"] .tag{--accent-text:color-mix(in srgb,var(--accent) 62%,#000)}
.pill{font-size:.74rem; padding:.2rem .55rem; border-radius:6px; white-space:nowrap; font-weight:500}
.pill--good{color:var(--good); background:color-mix(in srgb,var(--good) 15%,transparent)}
.pill--info{color:var(--info); background:color-mix(in srgb,var(--info) 15%,transparent)}
.pill--warn{color:var(--warn); background:color-mix(in srgb,var(--warn) 15%,transparent)}
.pill--act{color:var(--act); background:color-mix(in srgb,var(--act) 18%,transparent)}
.pill--bad{color:var(--bad); background:color-mix(in srgb,var(--bad) 15%,transparent)}
.pill--done{color:var(--done); background:color-mix(in srgb,var(--done) 15%,transparent)}
.await{font-size:.78rem; color:var(--warn); font-style:italic}
.empty{padding:3rem 1rem; text-align:center; color:var(--dim); font-size:.9rem}
.foot{padding:.85rem 1rem; border-top:1px solid var(--line); font-size:.78rem; color:var(--dim);
  display:flex; justify-content:space-between; gap:1rem; flex-wrap:wrap}

@media (max-width:640px){
  body{padding:.75rem}
  .kpi__value{font-size:1.35rem}
  th,td{padding:.6rem .7rem}
}
/* Sync health: one chip per path, coloured by whether its silence is normal. */
.hbs{display:flex; flex-wrap:wrap; gap:.4rem .6rem; padding:.7rem 1rem; border-bottom:1px solid var(--line); font-size:.76rem}
.hb{display:inline-flex; gap:.35rem; align-items:baseline; padding:.25rem .6rem; border-radius:999px; border:1px solid var(--line); color:var(--muted)}
.hb b{font-weight:600; color:var(--fg)}
.hb--ok{border-color:color-mix(in srgb,var(--good) 45%,transparent)}
.hb--ok b::before{content:''; display:inline-block; width:.45rem; height:.45rem; border-radius:50%; background:var(--good); margin-right:.35rem}
.hb--flag{border-color:color-mix(in srgb,var(--warn) 55%,transparent)}
.hb--flag b::before{content:''; display:inline-block; width:.45rem; height:.45rem; border-radius:50%; background:var(--warn); margin-right:.35rem}
.hb--muted b::before{content:''; display:inline-block; width:.45rem; height:.45rem; border-radius:50%; background:var(--dim); margin-right:.35rem}
.hb--stop{border-color:color-mix(in srgb,var(--bad) 60%,transparent); color:var(--fg)}
.hb--stop b::before{content:''; display:inline-block; width:.45rem; height:.45rem; border-radius:50%; background:var(--bad); margin-right:.35rem}

/* Product pictures. Fixed boxes so a card never reflows when a picture arrives late, and
   object-fit keeps a square product shot square whatever Shopify sent. */
.card__img{display:block; width:100%; aspect-ratio:4/3; border-radius:7px; object-fit:cover;
  background:var(--panel-2); border:1px solid var(--line); margin-bottom:.25rem}
.card__img--none{display:grid; place-items:center; color:var(--dim); font-size:.6rem; letter-spacing:.06em; text-transform:uppercase}
.pd__hero{display:grid; grid-template-columns:200px minmax(0,1fr); gap:1.1rem; align-items:start; padding:1rem 1rem 0}
.pd__cap{display:flex; flex-direction:column; gap:.25rem; font-size:.9rem; padding-top:.2rem}
.pd__img{width:200px; height:200px; border-radius:12px; object-fit:cover; background:var(--panel-2); border:1px solid var(--line)}
.ch__toggle{margin-top:.75rem; display:flex; justify-content:flex-end}
.ch__btn{display:inline-flex; align-items:center; gap:.35rem; font:inherit; font-size:.78rem; padding:.4rem .75rem; min-height:34px; cursor:pointer;
  border-radius:8px; border:1px solid var(--line); background:transparent; color:var(--muted); transition:color var(--t-fast), border-color var(--t-fast)}
.ch__btn:hover{color:var(--fg); border-color:var(--muted)}
.ch__btn--on{color:var(--brand); border-color:color-mix(in srgb, var(--brand) 45%, var(--line))}
.ch__btn .ico{width:14px; height:14px}
.chp{display:flex; flex-wrap:wrap; gap:.4rem; border:0; margin:0; padding:0}
.chp__opt{display:inline-flex; align-items:center; gap:.4rem; font-size:.8rem; padding:.35rem .65rem; min-height:34px; border:1px solid var(--line);
  border-radius:999px; cursor:pointer; background:var(--panel-2)}
.chp__opt:has(input:checked){border-color:color-mix(in srgb, var(--brand) 55%, var(--line)); color:var(--fg)}
.chp__opt.is-off{opacity:.45; cursor:not-allowed}
.chp__opt input, .edit .chp__opt input{accent-color:var(--brand); margin:0; width:15px; height:15px; min-height:0; padding:0; border:0; background:none}
.le__go button{font:inherit; font-size:.85rem; font-weight:600; padding:.55rem 1.25rem; min-height:42px; border-radius:999px; cursor:pointer;
  color:#fff; border:1px solid transparent; background:linear-gradient(155deg,var(--cta-a),var(--cta-b));
  box-shadow:0 1px 0 rgba(255,255,255,.14) inset, 0 12px 26px -14px color-mix(in srgb,var(--cta-a) 85%,transparent); transition:filter var(--t-base) var(--ease-out)}
.le__go button:hover{filter:brightness(1.08)}
.le__go button:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.le__f input[type=file]{font-size:.78rem; color:var(--muted)}
.le{padding:1rem; display:flex; flex-direction:column; gap:1rem}
.le__top{display:flex; flex-wrap:wrap; align-items:center; gap:.6rem 1rem}
.le__grid{display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:.85rem 1rem}
.le__f{display:flex; flex-direction:column; gap:.35rem; font-size:.78rem; color:var(--muted)}
.le__f > span:first-child{font-weight:500}
.le__f--wide{grid-column:1/-1}
.le__f input:not([type=file]), .le__f textarea{font:inherit; font-size:.88rem; color:var(--fg); background:var(--panel-2); border:1px solid var(--line);
  border-radius:10px; padding:.55rem .7rem; min-height:40px}
.le__f textarea{resize:vertical; line-height:1.55; min-height:12rem}
.le__f input:focus-visible, .le__f textarea:focus-visible{outline:2px solid var(--brand); outline-offset:1px}
.le__dims{display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:.5rem}
.le__hint{font-size:.72rem; color:var(--dim)}
.le__pics{display:flex; flex-wrap:wrap; gap:.4rem}
.le__pics img{width:64px; height:64px; object-fit:cover; border-radius:8px; border:1px solid var(--line); background:var(--panel)}
.le__go{display:flex; justify-content:flex-end}
@media (max-width:640px){.le__grid{grid-template-columns:minmax(0,1fr)}}
.pd__hero--bx{grid-template-columns:200px minmax(9rem,.7fr) minmax(0,1.6fr)}
.bx{align-self:stretch; display:flex; flex-direction:column; gap:.55rem; padding:.85rem .9rem; border:1px solid var(--line);
  border-radius:var(--radius-s); background:color-mix(in srgb, var(--panel-2) 70%, transparent)}
.bx__head{display:flex; align-items:baseline; justify-content:space-between; gap:.75rem}
.bx__h{margin:0; font-size:.7rem; font-weight:600; letter-spacing:.08em; text-transform:uppercase; color:var(--muted)}
.bx__make{font-size:.78rem; color:var(--muted)}
.bx__list{list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.15rem}
.bx__row{display:grid; grid-template-columns:44px minmax(0,1fr) auto 4.5rem; align-items:center; gap:.75rem; padding:.4rem .45rem;
  border-radius:10px; color:inherit; text-decoration:none; cursor:pointer; transition:background-color var(--t-fast, 160ms)}
.bx__row:hover{background:color-mix(in srgb, var(--fg) 5%, transparent)}
.bx__row:focus-visible{outline:2px solid var(--brand); outline-offset:1px}
.bx__pic{width:44px; height:44px; border-radius:9px; object-fit:cover; background:var(--panel); border:1px solid var(--line)}
.bx__id{display:flex; flex-direction:column; min-width:0; gap:.1rem}
.bx__name{font-size:.86rem; font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.bx__var{color:var(--muted); font-weight:400}
.bx__sku{font-size:.7rem; color:var(--dim)}
.bx__qty{font-size:.8rem; color:var(--muted); padding:.15rem .45rem; border:1px solid var(--line); border-radius:6px}
.bx__stock{display:flex; flex-direction:column; align-items:flex-end; line-height:1.15}
.bx__stock b{font-size:.95rem; font-weight:600}
.bx__stock span{font-size:.66rem; letter-spacing:.06em; text-transform:uppercase; color:var(--dim)}
@media (max-width:980px){.pd__hero--bx{grid-template-columns:160px minmax(0,1fr)} .pd__hero--bx .bx{grid-column:1/-1} .pd__hero--bx .pd__img{width:160px; height:160px}}
@media (prefers-reduced-motion:reduce){.bx__row{transition:none}}
@media (max-width:640px){.pd__hero{grid-template-columns:minmax(0,1fr)} .pd__img{width:100%; height:auto; aspect-ratio:1}}
.ln__pic{width:38px; height:38px; border-radius:7px; object-fit:cover; background:var(--panel-2); border:1px solid var(--line); flex:none}
.ln__pic[hidden]{display:none}
.ln__prod{display:flex; gap:.45rem; align-items:center; min-width:0}
.ln__prod select{flex:1; min-width:0}

/* ------------------------------------------------------ prakiraan stok ------ */
/* Built to be scanned in the order the decision is made: how urgent, how long the stock
   lasts, how much to order - and only then how the number was arrived at. */
.fc__u{display:inline-flex; align-items:center; gap:.35rem; font-size:.72rem; font-weight:600;
  padding:.18rem .5rem; border-radius:999px; white-space:nowrap}
.fc__u::before{content:''; width:.4rem; height:.4rem; border-radius:50%; background:currentColor}
.fc__u--stockout{color:var(--bad); background:color-mix(in srgb,var(--bad) 16%,transparent)}
.fc__u--critical{color:var(--bad); background:color-mix(in srgb,var(--bad) 12%,transparent)}
.fc__u--watch{color:var(--warn); background:color-mix(in srgb,var(--warn) 15%,transparent)}
.fc__u--ok{color:var(--good); background:color-mix(in srgb,var(--good) 14%,transparent)}
.fc__u--idle{color:var(--dim); background:var(--panel-2)}

.fc__spark{display:block; width:92px; height:26px; overflow:visible}
.fc__spark path{fill:none; stroke:var(--brand); stroke-width:1.6; stroke-linejoin:round; stroke-linecap:round}
.fc__spark rect{fill:color-mix(in srgb,var(--brand) 14%,transparent)}

.fc__range{font-family:"Fira Code",ui-monospace,monospace; font-size:.74rem; color:var(--dim); white-space:nowrap}
.fc__p50{color:var(--fg); font-size:.84rem}
.fc__qty{font-family:"Fira Code",ui-monospace,monospace; font-weight:600}
.fc__mase{font-family:"Fira Code",ui-monospace,monospace; font-size:.74rem}
.fc__mase--good{color:var(--good)} .fc__mase--poor{color:var(--warn)}
.fc__why{font-size:.7rem; color:var(--dim)}
.fc__note{padding:.9rem 1rem; border-bottom:1px solid var(--line); font-size:.78rem; color:var(--muted); line-height:1.5}
.fc__note b{color:var(--fg)}

/* ------------------------------------------------- cta ---------------------- */
.cta{position:relative; display:inline-flex; align-items:center; gap:.5rem; min-height:42px; padding:.5rem 1.15rem .5rem .95rem; border-radius:999px;
  font-size:.85rem; font-weight:600; color:#fff; text-decoration:none; white-space:nowrap; cursor:pointer; isolation:isolate;
  background:linear-gradient(155deg,var(--cta-a),var(--cta-b)); border:1px solid color-mix(in srgb,var(--cta-b) 70%,#000 30%);
  box-shadow:0 1px 0 rgba(255,255,255,.12) inset, 0 1px 2px rgba(0,0,0,.25), 0 8px 20px -10px color-mix(in srgb,var(--cta-a) 80%,transparent);
  transition:transform var(--t-fast) var(--ease-out), box-shadow var(--t-base) var(--ease-out), filter var(--t-fast) var(--ease-out)}
.cta::after{content:""; position:absolute; inset:0; border-radius:inherit; background:linear-gradient(180deg,rgba(255,255,255,.14),rgba(255,255,255,0) 55%); pointer-events:none; z-index:-1}
.cta .ico{width:1.05rem; height:1.05rem; stroke-width:2}
.cta:hover{filter:brightness(1.08); box-shadow:0 1px 0 rgba(255,255,255,.14) inset, 0 2px 4px rgba(0,0,0,.25), 0 14px 28px -12px color-mix(in srgb,var(--cta-a) 90%,transparent); transform:translateY(-1px)}
.cta:active{transform:translateY(0); filter:brightness(.98)}
.cta:focus-visible{outline:2px solid var(--accent); outline-offset:3px}
@media (prefers-reduced-motion:reduce){ .cta,.cta:hover{transition:none; transform:none} }

/* ------------------------------------------------- pager -------------------- */
.pager{display:flex; flex-wrap:wrap; align-items:center; gap:.6rem 1.25rem; padding:.7rem 1rem; border-top:1px solid var(--line); font-size:.8rem; color:var(--muted)}
.pager--top{border-top:0; border-bottom:1px solid var(--line); padding:.5rem 1rem}
.pager__sum b{color:var(--fg); font-variant-numeric:tabular-nums}
.pager__pages{display:inline-flex; align-items:center; gap:.2rem; margin-left:auto}
.pager__n,.pager__btn,.pager__size{display:inline-grid; place-items:center; min-width:2.25rem; height:2.25rem; padding:0 .5rem; border-radius:8px; border:1px solid transparent; color:var(--muted); text-decoration:none; font-variant-numeric:tabular-nums; cursor:pointer; transition:background var(--t-fast) var(--ease-out), color var(--t-fast) var(--ease-out), border-color var(--t-fast) var(--ease-out)}
a.pager__n:hover,a.pager__btn:hover,a.pager__size:hover{background:var(--panel-2); color:var(--fg); border-color:var(--line)}
.pager__n.is-on,.pager__size.is-on{background:color-mix(in srgb,var(--brand) 18%,transparent); color:var(--fg); font-weight:600; border-color:color-mix(in srgb,var(--brand) 45%,transparent); cursor:default}
.pager__btn.is-off{color:var(--line); cursor:default}
.pager__btn .ico{width:1.05rem; height:1.05rem}
.pager__gap{display:inline-grid; place-items:center; min-width:1.5rem; height:2.25rem; color:var(--dim)}
.pager__sizes{display:inline-flex; align-items:center; gap:.15rem}
.pager__lbl{margin-right:.35rem; color:var(--dim)}
.pager__size{min-width:2.5rem}
a.pager__n:focus-visible,a.pager__btn:focus-visible,a.pager__size:focus-visible{outline:2px solid var(--accent); outline-offset:2px}
@media (max-width:760px){ .pager__pages{margin-left:0} }
.searchform{display:inline-flex; align-items:stretch; gap:.35rem; margin-left:auto}
.searchform .search{min-width:220px}
.searchform button{font:inherit; font-size:.8rem; min-height:34px; padding:0 .8rem; border:1px solid var(--glass-line); border-radius:999px; background:var(--glass); color:var(--fg); cursor:pointer; display:inline-grid; place-items:center; transition:border-color var(--t-fast) var(--ease-out)}
.searchform button:hover{border-color:var(--brand)}
.searchform button .ico{width:1rem; height:1rem}
.filters a.chip{text-decoration:none; display:inline-flex; align-items:center}

/* ------------------------------------------------- ulasan ------------------- */
.rv__top{display:grid; grid-template-columns:minmax(16rem,22rem) 1fr; gap:1rem 2rem; padding:1rem 1.1rem; border-bottom:1px solid var(--line); align-items:center}
@media (max-width:760px){ .rv__top{grid-template-columns:1fr} }
.rv__about{font-size:.8rem; color:var(--muted); line-height:1.55; max-width:60ch}
.rv__about p{margin:0}
.rv__about b{color:var(--fg)}
.rv__about a{color:var(--accent); text-decoration:none; font-weight:500}
.rv__about a:hover{text-decoration:underline}
.rv__dist{display:flex; flex-direction:column; gap:.3rem}
.rv__dist-row{display:grid; grid-template-columns:2.4rem 1fr 7.5rem; gap:.6rem; align-items:center; text-decoration:none; color:inherit; padding:.15rem .35rem; margin:0 -.35rem; border-radius:8px; cursor:pointer; transition:background var(--t-fast) var(--ease-out)}
.rv__dist-row:hover{background:var(--panel-2)}
.rv__dist-row:focus-visible{outline:2px solid var(--accent); outline-offset:1px}
.rv__dist-label{display:inline-flex; align-items:center; gap:.15rem; font-family:"Fira Code",ui-monospace,monospace; font-size:.78rem; color:var(--muted)}
.rv__dist-bar{display:block; height:8px; border-radius:99px; background:var(--panel-2); overflow:hidden}
.rv__dist-fill{display:block; height:100%; border-radius:99px; background:linear-gradient(90deg,var(--brand),var(--accent)); min-width:2px; transition:width var(--t-slow) var(--ease-out)}
.rv__dist-fill.is-low{background:linear-gradient(90deg,var(--warn),var(--bad))}
.rv__dist-n{font-size:.76rem; text-align:right; white-space:nowrap}

.rv__filters{display:flex; flex-wrap:wrap; gap:.6rem .9rem; align-items:center; padding:.75rem 1.1rem; border-bottom:1px solid var(--line); font-size:.8rem;
  position:sticky; top:calc(var(--top-offset) - .75rem); z-index:10; background:color-mix(in srgb,var(--panel) 92%,transparent); backdrop-filter:blur(10px)}
.rv__field{display:inline-flex; align-items:center; gap:.4rem; color:var(--muted)}
.rv__field select,.rv__btn{font:inherit; font-size:.8rem; min-height:2.25rem; padding:.3rem .65rem; border:1px solid var(--line); border-radius:9px; background:var(--panel-2); color:var(--fg); cursor:pointer; transition:border-color var(--t-fast) var(--ease-out), background var(--t-fast) var(--ease-out)}
.rv__field select:hover,.rv__btn:hover{border-color:var(--brand)}
.rv__field select:focus-visible,.rv__btn:focus-visible,.rv__check input:focus-visible{outline:2px solid var(--accent); outline-offset:2px}
.rv__check{display:inline-flex; align-items:center; gap:.4rem; color:var(--muted); cursor:pointer; min-height:2.25rem}
.rv__check input{width:1rem; height:1rem; accent-color:var(--brand); cursor:pointer}
.rv__btn{display:inline-flex; align-items:center; gap:.35rem; font-weight:500}
.rv__btn .ico{width:1rem; height:1rem}
.rv__count{margin-left:auto; color:var(--dim); font-variant-numeric:tabular-nums}
/* The two things to do with reviews sit on the slab, beside when they were last read. */
.rv__acts{display:flex; align-items:center; gap:.6rem; flex-wrap:wrap; padding:.6rem 0}
.rv__sync{margin:0; display:inline-flex}
.rv__csv{display:inline-flex; align-items:center; gap:.4rem; text-decoration:none}
.rv__csv .ico{width:1rem; height:1rem}
.rv__csv.is-off{opacity:.55; cursor:default}

.rv__list{display:flex; flex-direction:column}
.rv{position:relative; padding:1rem 1.1rem 1.05rem 1.35rem; border-bottom:1px solid var(--line); transition:background var(--t-fast) var(--ease-out)}
.rv:hover{background:color-mix(in srgb,var(--panel-2) 55%,transparent)}
.rv::before{content:""; position:absolute; left:0; top:.9rem; bottom:.9rem; width:3px; border-radius:0 3px 3px 0; background:transparent}
.rv--low::before{background:var(--bad)}
.rv--open{background:color-mix(in srgb,var(--bad) 6%,transparent)}
.rv__head{display:grid; grid-template-columns:minmax(10rem,14rem) auto 1fr auto; gap:.6rem 1.1rem; align-items:center}
@media (max-width:900px){ .rv__head{grid-template-columns:1fr auto} .rv__sku{grid-column:1 / -1} }
.rv__who{display:flex; align-items:center; gap:.6rem; min-width:0}
.rv__avatar{flex:0 0 auto; width:2.1rem; height:2.1rem; border-radius:50%; display:grid; place-items:center; font-weight:600; font-size:.85rem; color:#fff; background:linear-gradient(135deg,var(--fill-a),var(--fill-b))}
.rv__name{display:block; font-size:.86rem; font-weight:600; line-height:1.3; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.rv__when{display:block; font-family:"Fira Code",ui-monospace,monospace; font-size:.7rem; color:var(--dim); line-height:1.3}
.rv__approx{color:var(--warn); font-weight:700}
.rv__stars{display:inline-flex; gap:1px}
.rv__star{width:1.05rem; height:1.05rem; fill:var(--panel-2); stroke:var(--line); stroke-width:1.2}
.rv__star.is-on{fill:#D9A400; stroke:#B68900}
.rv__stars--low .rv__star.is-on{fill:var(--bad); stroke:var(--bad)}
.rv__star--sm{width:.8rem; height:.8rem}
.rv__sku{display:flex; align-items:center; gap:.5rem; min-width:0; flex-wrap:wrap}
.rv__chip{font-size:.72rem; padding:.18rem .5rem; border-radius:6px; background:var(--panel-2); border:1px solid var(--line); color:var(--fg); white-space:nowrap}
.rv__chip--none{color:var(--dim); border-style:dashed}
.rv__ch{display:inline-flex; align-items:center; gap:.35rem; font-size:.72rem; font-weight:500; color:var(--muted); white-space:nowrap}
.rv__ch-dot{width:.55rem; height:.55rem; border-radius:50%; background:var(--ch); box-shadow:0 0 0 2px color-mix(in srgb,var(--ch) 22%,transparent)}
.rv__status{display:flex; gap:.35rem; align-items:center; justify-self:end}
.rv__product{display:inline-flex; align-items:center; gap:.25rem; font-size:.78rem; color:var(--muted); text-decoration:none; min-width:0; max-width:28rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; transition:color var(--t-fast) var(--ease-out)}
a.rv__product:hover{color:var(--accent)}
.rv__ext{width:.8rem; height:.8rem; flex:0 0 auto; opacity:.7}
.rv__pill{display:inline-flex; align-items:center; gap:.3rem; font-size:.72rem; font-weight:500; padding:.25rem .6rem; border-radius:99px; white-space:nowrap; background:var(--panel-2); color:var(--muted)}
.rv__pill .ico{width:.85rem; height:.85rem}
.rv__pill--done{color:var(--done); background:color-mix(in srgb,var(--done) 12%,transparent)}
.rv__pill--warn{color:var(--warn); background:color-mix(in srgb,var(--warn) 12%,transparent)}
.rv__pill--bad{color:var(--bad); background:color-mix(in srgb,var(--bad) 12%,transparent)}

.rv__body{margin-top:.6rem; padding-left:2.7rem; display:flex; flex-direction:column; gap:.55rem}
@media (max-width:900px){ .rv__body{padding-left:0} }
.rv__text{margin:0; max-width:68ch; font-size:.92rem; line-height:1.6; white-space:pre-wrap; overflow-wrap:anywhere}
.rv__text--none{color:var(--dim); font-style:italic}
.rv__reason{margin:0; font-size:.76rem; color:var(--bad)}
.rv__gallery{display:flex; flex-wrap:wrap; gap:.45rem; align-items:center}
.rv__photo{padding:0; border:1px solid var(--line); border-radius:10px; overflow:hidden; background:var(--panel-2); width:84px; height:84px; cursor:zoom-in; display:block;
  transition:border-color var(--t-fast) var(--ease-out), box-shadow var(--t-base) var(--ease-out)}
.rv__photo img{display:block; width:100%; height:100%; object-fit:cover; transition:transform var(--t-base) var(--ease-out)}
.rv__photo:hover{border-color:var(--brand); box-shadow:var(--shadow)}
.rv__photo:hover img{transform:scale(1.05)}
.rv__photo:focus-visible{outline:2px solid var(--accent); outline-offset:2px}
.rv__video{display:inline-flex; align-items:center; gap:.3rem; height:84px; padding:0 .8rem; border:1px dashed var(--line); border-radius:10px; font-size:.76rem; color:var(--muted); text-decoration:none; transition:border-color var(--t-fast) var(--ease-out), color var(--t-fast) var(--ease-out)}
.rv__video:hover{border-color:var(--brand); color:var(--fg)}
.rv__video .ico{width:1rem; height:1rem}
.rv__likes{display:inline-flex; align-items:center; gap:.3rem; font-size:.72rem; color:var(--dim)}
.rv__likes .ico{width:.85rem; height:.85rem}
.rv__reply{margin:.1rem 0 0; padding:.6rem .8rem; border-left:3px solid var(--brand); border-radius:0 10px 10px 0; background:var(--panel-2); font-size:.8rem; line-height:1.5; color:var(--muted); max-width:68ch; white-space:pre-wrap; overflow-wrap:anywhere}
.rv__reply-tag{display:flex; align-items:center; gap:.3rem; font-size:.7rem; font-weight:600; letter-spacing:.02em; text-transform:uppercase; color:var(--brand); margin-bottom:.25rem}
.rv__reply-tag .ico{width:.85rem; height:.85rem}

.rv__lb{border:0; padding:0; background:transparent; max-width:min(96vw,1100px); max-height:96vh; width:auto; color:#fff}
.rv__lb::backdrop{background:rgba(8,12,10,.82); backdrop-filter:blur(6px)}
.rv__lb[open]{display:grid; grid-template-columns:auto 1fr auto; align-items:center; gap:.5rem}
.rv__lb-fig{margin:0; display:flex; flex-direction:column; align-items:center; gap:.6rem; min-width:0}
.rv__lb-fig img{max-width:min(88vw,900px); max-height:80vh; border-radius:12px; box-shadow:0 30px 80px -20px rgba(0,0,0,.8); background:#111}
.rv__lb-fig figcaption{display:flex; gap:1rem; align-items:center; font-size:.8rem; color:rgba(255,255,255,.85)}
.rv__lb-btn{width:2.75rem; height:2.75rem; border-radius:50%; border:1px solid rgba(255,255,255,.18); background:rgba(255,255,255,.08); color:#fff; display:grid; place-items:center; cursor:pointer; transition:background var(--t-fast) var(--ease-out)}
.rv__lb-btn:hover{background:rgba(255,255,255,.18)}
.rv__lb-btn:focus-visible{outline:2px solid #fff; outline-offset:2px}
.rv__lb-btn .ico{width:1.2rem; height:1.2rem}
.rv__lb-close{position:fixed; top:1rem; right:1rem}
.rv__lb[open]{animation:rvIn var(--t-base) var(--ease-out)}
@keyframes rvIn{from{opacity:0; transform:translateY(6px)} to{opacity:1; transform:none}}
@media (prefers-reduced-motion:reduce){
  .rv__lb[open]{animation:none}
  .rv__photo img,.rv__dist-fill,.rv,.rv__photo{transition:none}
  .rv__photo:hover img{transform:none}
}

/* ------------------------------------------------- transaksi manual ---------- */
/* A data-entry form, so it is built for one hand on the keyboard: every field is
   reachable by tab in reading order, the running total never leaves the screen, and the
   money columns are monospaced so a missing zero is visible rather than merely present. */
.mx{display:grid; grid-template-columns:minmax(0,1fr) 300px; gap:1.1rem; align-items:start}
@media (max-width:900px){.mx{grid-template-columns:minmax(0,1fr)}}

.mx__side{position:sticky; top:var(--top-offset); display:flex; flex-direction:column; gap:.7rem}
@media (max-width:900px){.mx__side{position:static}}

.src{display:grid; grid-template-columns:repeat(auto-fit,minmax(132px,1fr)); gap:.5rem}
.src__o{position:relative; cursor:pointer}
.src__o input{position:absolute; inset:0; opacity:0; margin:0; cursor:pointer}
.src__b{display:flex; flex-direction:column; gap:.2rem; padding:.65rem .75rem; border-radius:10px;
  border:1px solid var(--line); background:var(--panel-2);
  transition:border-color var(--t-fast) var(--ease-out), background var(--t-fast) var(--ease-out)}
.src__o:hover .src__b{border-color:var(--brand)}
.src__o input:focus-visible + .src__b{outline:2px solid var(--brand); outline-offset:2px}
.src__o input:checked + .src__b{border-color:var(--brand); background:color-mix(in srgb,var(--brand) 16%,var(--panel-2))}
.src__p{font-family:"Fira Code",ui-monospace,monospace; font-weight:600; font-size:.9rem; color:var(--brand)}
.src__o input:checked + .src__b .src__p{color:var(--fg)}
.src__l{font-size:.74rem; color:var(--muted); line-height:1.25}
.src__t{font-size:.68rem; color:var(--dim)}

.fset{padding:1rem; border-top:1px solid var(--line)}
.fset:first-child{border-top:0}
.fset__h{font-size:.72rem; letter-spacing:.08em; text-transform:uppercase; color:var(--dim); margin:0 0 .7rem}
/* The two halves of a resend the operator has to set by hand, marked so neither is missed:
   an accent bar and tint on the section, an icon, and a badge that turns once it is done. */
.fset--key{--k:var(--act); box-shadow:inset 3px 0 0 var(--k);
  background:linear-gradient(90deg,color-mix(in srgb,var(--k) 9%,transparent),transparent 55%)}
.fset--sent{--k:var(--warn)}
.fset__h .fset__i,.fset__h .req{display:none}
.fset--key .fset__h{display:flex; align-items:center; gap:.55rem; font-size:.8rem; font-weight:600; color:var(--fg)}
.fset--key .fset__i{display:grid; place-items:center; width:28px; height:28px; border-radius:8px; flex:none;
  color:var(--k); background:color-mix(in srgb,var(--k) 18%,transparent)}
.fset--key .fset__i .ico{width:16px; height:16px}
.fset--key .req{display:inline-flex; align-items:center; padding:.15rem .5rem; border-radius:999px;
  font-size:.66rem; letter-spacing:.04em; font-weight:600; color:var(--k);
  border:1px solid color-mix(in srgb,var(--k) 55%,transparent)}
.fset--key .req.is-ok{color:var(--good); border-color:color-mix(in srgb,var(--good) 55%,transparent)}

.flds{display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:.7rem}
.flds--one{grid-template-columns:1fr; margin-top:.7rem}
.fld{display:flex; flex-direction:column; gap:.28rem; min-width:0}
.fld label{font-size:.74rem; color:var(--muted)}
.fld input,.fld select,.fld textarea{width:100%; font:inherit; font-size:.86rem; padding:.5rem .65rem;
  min-height:40px; border-radius:9px; border:1px solid var(--line); background:var(--panel-2); color:var(--fg)}
.fld input:focus-visible,.fld select:focus-visible,.fld textarea:focus-visible{
  outline:2px solid var(--brand); outline-offset:1px; border-color:transparent}
.fld--mono input{font-family:"Fira Code",ui-monospace,monospace; letter-spacing:.02em}
.fld__hint{font-size:.68rem; color:var(--dim)}

/* Line rows: product wide, money narrow and monospaced, remove last so tabbing through
   a row never lands on the destructive control on the way to the next field. */
.ln{display:grid; grid-template-columns:minmax(0,1fr) 68px 116px 138px 92px 36px; gap:.4rem; align-items:center;
  padding:.4rem 0; animation:rise 260ms var(--ease-out) both}
.ln + .ln{border-top:1px solid color-mix(in srgb,var(--line) 60%,transparent)}
.ln select,.ln input{width:100%; font:inherit; font-size:.82rem; padding:.42rem .5rem; min-height:38px;
  border-radius:8px; border:1px solid var(--line); background:var(--panel-2); color:var(--fg)}
.ln input[type="number"]{font-family:"Fira Code",ui-monospace,monospace; text-align:right}

/* The discount cell holds two controls: how much, and of what. They read as one field. */
.ln__disc{display:flex; align-items:stretch; gap:.25rem; min-width:0}
.ln__disc input[type="number"]{flex:1; min-width:0}
.seg{display:flex; flex:none; padding:2px; gap:2px; border-radius:8px; border:1px solid var(--line);
  background:var(--panel-2)}
.seg__b{font:inherit; font-size:.72rem; font-weight:600; line-height:1; width:24px; padding:0; cursor:pointer;
  border:0; border-radius:6px; background:transparent; color:var(--dim); transition:color var(--t-fast), background var(--t-fast)}
.seg__b:hover{color:var(--fg)}
.seg__b.is-on{color:#fff; background:linear-gradient(155deg,var(--fill-a),var(--fill-b))}
.seg__b:focus-visible{outline:2px solid var(--brand); outline-offset:1px}
.ln select:focus-visible,.ln input:focus-visible{outline:2px solid var(--brand); outline-offset:1px; border-color:transparent}
.ln__t{font-family:"Fira Code",ui-monospace,monospace; font-size:.82rem; text-align:right; color:var(--muted)}
.ln__x{display:grid; place-items:center; width:32px; height:32px; border-radius:8px; cursor:pointer;
  border:1px solid transparent; background:none; color:var(--dim); font-size:1.1rem; line-height:1;
  transition:color var(--t-fast) var(--ease-out), border-color var(--t-fast) var(--ease-out)}
.ln__x:hover{color:var(--bad); border-color:var(--bad)}
.ln__x:focus-visible{outline:2px solid var(--brand); outline-offset:1px}
/* One column narrower than a sale line: a wrong parcel has no discount to give. */
.ln--wrong,.lnh--wrong{grid-template-columns:minmax(0,1fr) 68px 116px 92px 36px}
.rs__note{margin:.1rem 0 .9rem; max-width:58rem}

/* ---- picking the order a mistake belongs to ----
   The list sits under the field rather than over the page: it never covers the rows the
   operator is about to fill in, and at z-20 it stays below the sticky nav at z-40. */
.rsf{position:relative}
.pick0s{list-style:none; margin:.35rem 0 0; padding:.25rem; max-height:19rem; overflow-y:auto;
  background:var(--panel-2); border:1px solid var(--line); border-radius:11px; z-index:20;
  box-shadow:var(--shadow)}
.pick0s[hidden]{display:none}
.pick0{display:grid; grid-template-columns:auto 1fr auto; gap:.2rem .6rem; align-items:center;
  padding:.5rem .6rem; min-height:46px; border-radius:8px; cursor:pointer;
  transition:background var(--t-fast) var(--ease-out)}
.pick0:hover,.pick0.is-on{background:var(--glass-2)}
.pick0.is-on{outline:1px solid var(--brand); outline-offset:-1px}
.pick0__head{grid-column:1/-1; display:flex; align-items:center; gap:.45rem; flex-wrap:wrap}
.pick0__id{font-size:.86rem; font-weight:600}
.pick0__when,.pick0__who{font-size:.78rem; color:var(--muted)}
.pick0__what{grid-column:1/-1; font-size:.78rem; color:var(--dim);
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.pick0__none{margin:.45rem 0 0; font-size:.82rem; color:var(--muted)}

/* The chosen one, shown in full so a mistake is recorded against the right order.
   A left edge in the brand colour rather than a border all round: it reads as attached to
   the field above it, which is what it is. */
.rsprev{margin:.7rem 0 0; padding:.85rem 1rem; border-radius:12px;
  background:var(--glass); border:1px solid var(--glass-line); border-left:3px solid var(--brand);
  animation:rise var(--t-base) var(--ease-out) both}
.rsprev[hidden]{display:none}
.prev{display:block}
.prev__top{display:flex; align-items:center; gap:.6rem; margin-bottom:.45rem}
.prev__eyebrow{font-size:.68rem; letter-spacing:.07em; text-transform:uppercase; color:var(--brand); font-weight:600}
.prev__swap{margin-left:auto; font:inherit; font-size:.76rem; padding:.3rem .7rem; min-height:32px;
  border-radius:999px; cursor:pointer; color:var(--muted);
  background:transparent; border:1px solid var(--line);
  transition:color var(--t-fast) var(--ease-out), border-color var(--t-fast) var(--ease-out)}
.prev__swap:hover{color:var(--fg); border-color:var(--brand)}
.prev__h{display:flex; align-items:center; gap:.5rem; flex-wrap:wrap; font-size:.86rem}
.prev__id{font-size:.98rem; font-weight:600}
.prev__t{margin-left:auto; font-weight:600; font-size:.98rem}
.prev__g{display:flex; flex-wrap:wrap; gap:.35rem 1.6rem; margin:.6rem 0 0}
.prev__f dt{font-size:.66rem; letter-spacing:.06em; text-transform:uppercase; color:var(--dim)}
.prev__f dd{margin:0; font-size:.86rem}
.prev__a{margin:.55rem 0 0; font-size:.82rem; color:var(--muted); max-width:52rem; line-height:1.55}
.prev__lh{display:block; margin:.75rem 0 .3rem; font-size:.7rem; letter-spacing:.06em;
  text-transform:uppercase; color:var(--muted)}
.prev__l{list-style:none; margin:0; padding:.45rem 0 0; border-top:1px solid var(--glass-line);
  font-size:.84rem; display:grid; gap:.3rem}
.prev__l li{display:grid; grid-template-columns:1fr auto auto; gap:.3rem .8rem; align-items:baseline}
.prev__sku{font-size:.72rem; color:var(--dim)}
.prev__l b{text-align:right; min-width:2rem}
/* The shortcut that makes the card worth reading: what they ordered is what to send. */
.prev__use{margin:.75rem 0 0; font:inherit; font-size:.82rem; font-weight:500; width:100%;
  padding:.55rem .9rem; min-height:42px; border-radius:9px; cursor:pointer;
  color:var(--fg); background:var(--panel-2); border:1px dashed var(--line);
  transition:border-color var(--t-fast) var(--ease-out), color var(--t-fast) var(--ease-out)}
.prev__use:hover{border-color:var(--brand); border-style:solid; color:var(--brand)}
.prev__use.is-done{border-style:solid; border-color:var(--good); color:var(--good); cursor:default}
.sum__r--wrong b{color:var(--warn)}
.lnh{display:grid; grid-template-columns:minmax(0,1fr) 68px 116px 116px 92px 36px; gap:.4rem;
  font-size:.68rem; letter-spacing:.06em; text-transform:uppercase; color:var(--dim); padding-bottom:.35rem;
  border-bottom:1px solid var(--line)}
.lnh span:nth-child(n+2){text-align:right}
@media (max-width:720px){
  /* One column narrower than a sale line: a wrong parcel has no discount to give. */
.ln--wrong,.lnh--wrong{grid-template-columns:minmax(0,1fr) 68px 116px 92px 36px}
.rs__note{margin:.1rem 0 .9rem; max-width:58rem}

/* ---- picking the order a mistake belongs to ----
   The list sits under the field rather than over the page: it never covers the rows the
   operator is about to fill in, and at z-20 it stays below the sticky nav at z-40. */
.rsf{position:relative}
.pick0s{list-style:none; margin:.35rem 0 0; padding:.25rem; max-height:19rem; overflow-y:auto;
  background:var(--panel-2); border:1px solid var(--line); border-radius:11px; z-index:20;
  box-shadow:var(--shadow)}
.pick0s[hidden]{display:none}
.pick0{display:grid; grid-template-columns:auto 1fr auto; gap:.2rem .6rem; align-items:center;
  padding:.5rem .6rem; min-height:46px; border-radius:8px; cursor:pointer;
  transition:background var(--t-fast) var(--ease-out)}
.pick0:hover,.pick0.is-on{background:var(--glass-2)}
.pick0.is-on{outline:1px solid var(--brand); outline-offset:-1px}
.pick0__head{grid-column:1/-1; display:flex; align-items:center; gap:.45rem; flex-wrap:wrap}
.pick0__id{font-size:.86rem; font-weight:600}
.pick0__when,.pick0__who{font-size:.78rem; color:var(--muted)}
.pick0__what{grid-column:1/-1; font-size:.78rem; color:var(--dim);
  overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.pick0__none{margin:.45rem 0 0; font-size:.82rem; color:var(--muted)}

/* The chosen one, shown in full so a mistake is recorded against the right order.
   A left edge in the brand colour rather than a border all round: it reads as attached to
   the field above it, which is what it is. */
.rsprev{margin:.7rem 0 0; padding:.85rem 1rem; border-radius:12px;
  background:var(--glass); border:1px solid var(--glass-line); border-left:3px solid var(--brand);
  animation:rise var(--t-base) var(--ease-out) both}
.rsprev[hidden]{display:none}
.prev{display:block}
.prev__top{display:flex; align-items:center; gap:.6rem; margin-bottom:.45rem}
.prev__eyebrow{font-size:.68rem; letter-spacing:.07em; text-transform:uppercase; color:var(--brand); font-weight:600}
.prev__swap{margin-left:auto; font:inherit; font-size:.76rem; padding:.3rem .7rem; min-height:32px;
  border-radius:999px; cursor:pointer; color:var(--muted);
  background:transparent; border:1px solid var(--line);
  transition:color var(--t-fast) var(--ease-out), border-color var(--t-fast) var(--ease-out)}
.prev__swap:hover{color:var(--fg); border-color:var(--brand)}
.prev__h{display:flex; align-items:center; gap:.5rem; flex-wrap:wrap; font-size:.86rem}
.prev__id{font-size:.98rem; font-weight:600}
.prev__t{margin-left:auto; font-weight:600; font-size:.98rem}
.prev__g{display:flex; flex-wrap:wrap; gap:.35rem 1.6rem; margin:.6rem 0 0}
.prev__f dt{font-size:.66rem; letter-spacing:.06em; text-transform:uppercase; color:var(--dim)}
.prev__f dd{margin:0; font-size:.86rem}
.prev__a{margin:.55rem 0 0; font-size:.82rem; color:var(--muted); max-width:52rem; line-height:1.55}
.prev__lh{display:block; margin:.75rem 0 .3rem; font-size:.7rem; letter-spacing:.06em;
  text-transform:uppercase; color:var(--muted)}
.prev__l{list-style:none; margin:0; padding:.45rem 0 0; border-top:1px solid var(--glass-line);
  font-size:.84rem; display:grid; gap:.3rem}
.prev__l li{display:grid; grid-template-columns:1fr auto auto; gap:.3rem .8rem; align-items:baseline}
.prev__sku{font-size:.72rem; color:var(--dim)}
.prev__l b{text-align:right; min-width:2rem}
/* The shortcut that makes the card worth reading: what they ordered is what to send. */
.prev__use{margin:.75rem 0 0; font:inherit; font-size:.82rem; font-weight:500; width:100%;
  padding:.55rem .9rem; min-height:42px; border-radius:9px; cursor:pointer;
  color:var(--fg); background:var(--panel-2); border:1px dashed var(--line);
  transition:border-color var(--t-fast) var(--ease-out), color var(--t-fast) var(--ease-out)}
.prev__use:hover{border-color:var(--brand); border-style:solid; color:var(--brand)}
.prev__use.is-done{border-style:solid; border-color:var(--good); color:var(--good); cursor:default}
.sum__r--wrong b{color:var(--warn)}
.lnh{display:none}
  .ln{grid-template-columns:minmax(0,1fr) 36px; grid-auto-rows:auto; gap:.35rem;
    padding:.7rem 0; border-top:1px solid var(--line)}
  .ln select{grid-column:1}
  .ln__x{grid-row:1; grid-column:2}
  .ln input,.ln__t{grid-column:1/-1}
}

.fld__warn{margin:.4rem 0 0; font-size:.74rem; line-height:1.45; color:var(--warn)}
.addln{margin-top:.6rem; font:inherit; font-size:.8rem; font-weight:600; padding:.45rem .8rem; min-height:38px;
  border-radius:9px; cursor:pointer; border:1px dashed var(--line); background:none; color:var(--muted);
  transition:color var(--t-fast) var(--ease-out), border-color var(--t-fast) var(--ease-out)}
.addln:hover{color:var(--fg); border-color:var(--brand)}
.addln:focus-visible{outline:2px solid var(--brand); outline-offset:1px}

.sum{padding:1rem}
.sum__r{display:flex; justify-content:space-between; gap:1rem; font-size:.8rem; padding:.3rem 0; color:var(--muted)}
.sum__r b{font-family:"Fira Code",ui-monospace,monospace; font-weight:500; color:var(--fg)}
.sum__t{margin-top:.5rem; padding-top:.6rem; border-top:1px solid var(--line);
  display:flex; justify-content:space-between; align-items:baseline; gap:1rem}
.sum__t span{font-size:.78rem; color:var(--muted)}
.sum__t b{font-family:"Fira Code",ui-monospace,monospace; font-size:1.25rem; font-weight:600; color:var(--fg)}
.sum__go{width:100%; margin-top:.9rem; font:inherit; font-size:.88rem; font-weight:600; padding:.7rem 1rem;
  min-height:46px; border-radius:999px; cursor:pointer; border:1px solid transparent; color:#fff;
  background:linear-gradient(155deg,var(--cta-a),var(--cta-b));
  box-shadow:0 1px 0 rgba(255,255,255,.14) inset, 0 12px 26px -14px color-mix(in srgb,var(--cta-a) 85%,transparent);
  transition:filter var(--t-fast) var(--ease-out)}
.sum__go:hover:not(:disabled){filter:brightness(1.08)}
.sum__go:disabled{opacity:.45; cursor:not-allowed}
.sum__go:focus-visible{outline:2px solid var(--brand); outline-offset:2px}

/* ---------------------------------------------------- motion & loading -------- */
/* Entrances follow the motion doctrine: power3.out, no overshoot, and a stagger whose
   total stays under ~0.5s so an arrival reads as one beat rather than a queue. */
@keyframes rise{from{opacity:0; transform:translateY(10px)}to{opacity:1; transform:none}}
@keyframes pop{from{opacity:0; transform:translateY(12px) scale(.96)}to{opacity:1; transform:none}}
@keyframes veil{from{opacity:0}to{opacity:1}}
@keyframes sheen{from{transform:translateX(-100%)}to{transform:translateX(100%)}}
@keyframes sweep{from{transform:translateX(-100%)}to{transform:translateX(0)}}
@keyframes dot{0%,80%,100%{transform:translateY(0); opacity:.35}40%{transform:translateY(-4px); opacity:1}}

.kpis,.strip,.chs,.panel,.cards,.scroll,.sync,.alert{animation:rise var(--t-slow) var(--ease-out) both}
.kpis,.strip{animation-delay:40ms}
.chs,.sync{animation-delay:90ms}
.panel,.cards,.scroll{animation-delay:140ms}
/* Cards arrive as one wave: six steps of 40ms is 240ms end to end, inside the cap. */
.cards .card{animation:rise 340ms var(--ease-out) both}
.cards .card:nth-child(6n+1){animation-delay:130ms}
.cards .card:nth-child(6n+2){animation-delay:170ms}
.cards .card:nth-child(6n+3){animation-delay:210ms}
.cards .card:nth-child(6n+4){animation-delay:250ms}
.cards .card:nth-child(6n+5){animation-delay:290ms}
.cards .card:nth-child(6n){animation-delay:330ms}

/* Navigation takes seconds against four marketplaces, so the click has to answer
   immediately: a determinate-looking sweep plus a skeleton of the page being fetched. */
#nav-progress{position:fixed; inset:0 0 auto; height:2px; z-index:60; pointer-events:none;
  background:linear-gradient(90deg,var(--brand),var(--cta-hi)); transform:translateX(-100%);
  opacity:0; transition:opacity var(--t-fast)}
#nav-progress.on{opacity:1; animation:sweep 9s var(--ease-soft) forwards}

#loader{position:fixed; inset:0; z-index:55; display:none; padding:.75rem 1.25rem; overflow:hidden;
  background:color-mix(in srgb,var(--bg) 82%,transparent); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px)}
#loader.on{display:block; animation:veil var(--t-base) var(--ease-out) both}
/* The skeleton is the page's own silhouette - pill, title, ink slab, panels - so the
   wait already looks like where you are going. Each piece lands 40ms after the last. */
.sk{position:relative; overflow:hidden; border-radius:var(--radius); background:var(--glass-2); border:1px solid var(--glass-line);
  animation:rise 320ms var(--ease-out) both}
.sk::after{content:''; position:absolute; inset:0;
  background:linear-gradient(100deg,transparent 20%,color-mix(in srgb,var(--fg) 8%,transparent) 50%,transparent 80%);
  animation:sheen 1.4s var(--ease-soft) infinite}
.sk--pill{height:54px; border-radius:999px; margin-bottom:1.4rem}
.sk--head{display:flex; justify-content:space-between; align-items:flex-end; gap:1rem; margin-bottom:1.1rem}
.sk--title{width:min(18rem,50%); height:40px; border-radius:12px; animation-delay:40ms}
.sk--ctl{width:14rem; height:38px; border-radius:999px; animation-delay:80ms}
.sk--ink{display:grid; grid-template-columns:repeat(4,1fr); height:104px; margin-bottom:1rem; animation-delay:120ms;
  background:linear-gradient(180deg,var(--ink-2),var(--ink)); border-color:var(--ink-line)}
.sk--ink>span{border-left:1px solid var(--ink-line)}
.sk--ink>span:first-child{border-left:0}
.sk--grid{display:grid; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); gap:.7rem}
.sk--grid>.sk{height:112px}
.sk--grid>.sk:nth-child(1){animation-delay:160ms}
.sk--grid>.sk:nth-child(2){animation-delay:200ms}
.sk--grid>.sk:nth-child(3){animation-delay:240ms}
.sk--grid>.sk:nth-child(4){animation-delay:280ms}
.sk--grid>.sk:nth-child(5){animation-delay:320ms}
.sk--grid>.sk:nth-child(6){animation-delay:360ms}
.loader__note{display:flex; align-items:center; gap:.6rem; justify-content:center; margin:1.4rem 0 0;
  font-size:.86rem; color:var(--muted); animation:rise 320ms var(--ease-out) 200ms both}
.loader__dots{display:inline-flex; gap:4px}
.loader__dots i{width:6px; height:6px; border-radius:50%; background:var(--cta-hi); animation:dot 1.1s var(--ease-soft) infinite}
.loader__dots i:nth-child(2){animation-delay:150ms}
.loader__dots i:nth-child(3){animation-delay:300ms}
@media (max-width:900px){ .sk--ink{grid-template-columns:1fr 1fr; height:150px} .sk--ctl{display:none} }

/* --- confirmation: the question every irreversible button asks, in the house voice.
   Frosted glass over a dimmed page, lands with a short settle, and the commit is the
   one warm thing on screen. --- */
.cf{width:min(27rem,calc(100vw - 2rem)); padding:0; border:1px solid var(--glass-line); border-radius:22px;
  background:color-mix(in srgb,var(--panel) 90%,transparent);
  backdrop-filter:blur(24px) saturate(1.4); -webkit-backdrop-filter:blur(24px) saturate(1.4); color:var(--fg);
  box-shadow:0 40px 90px -30px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.07)}
.cf::backdrop{background:color-mix(in srgb,#0A0F0D 62%,transparent); backdrop-filter:blur(6px)}
.cf[open]{animation:pop 280ms var(--ease-out) both}
.cf[open]::backdrop{animation:veil 240ms var(--ease-out) both}
.cf__box{padding:1.6rem 1.6rem 1.5rem}
.cf__ico{width:44px; height:44px; border-radius:50%; display:grid; place-items:center; margin-bottom:1rem;
  color:var(--warn); background:color-mix(in srgb,var(--warn) 14%,transparent);
  border:1px solid color-mix(in srgb,var(--warn) 35%,transparent)}
.cf__ico .ico{width:20px; height:20px}
.cf--bad .cf__ico{color:var(--bad); background:color-mix(in srgb,var(--bad) 14%,transparent);
  border-color:color-mix(in srgb,var(--bad) 35%,transparent)}
.cf__title{margin:0; font-size:1.2rem; font-weight:600; letter-spacing:-.02em}
.cf__text{margin:.5rem 0 0; font-size:.9rem; line-height:1.55; color:var(--muted); overflow-wrap:anywhere}
.cf__row{display:flex; gap:.6rem; margin-top:1.5rem}
.cf__no,.cf__yes{flex:1; font:inherit; font-size:.9rem; font-weight:600; padding:.7rem; min-height:46px;
  border-radius:999px; cursor:pointer;
  transition:filter var(--t-base) var(--ease-out), background var(--t-fast), transform var(--t-fast) var(--ease-out)}
.cf__no{border:1px solid var(--glass-line); background:var(--glass); color:var(--fg)}
.cf__no:hover{background:var(--glass-2)}
.cf__yes{border:1px solid transparent; color:#fff; background:linear-gradient(155deg,var(--cta-a),var(--cta-b));
  box-shadow:0 1px 0 rgba(255,255,255,.14) inset, 0 12px 26px -14px color-mix(in srgb,var(--cta-a) 85%,transparent)}
.cf__yes:hover{filter:brightness(1.08); transform:translateY(-1px)}
.cf__yes:active{transform:none}
.cf--bad .cf__yes{background:linear-gradient(155deg,color-mix(in srgb,var(--bad) 80%,#000),color-mix(in srgb,var(--bad) 55%,#000)); box-shadow:none}
.cf__no:focus-visible,.cf__yes:focus-visible{outline:2px solid var(--brand); outline-offset:2px}

/* --- the moment after a save: one beat of celebration, then back to work.
   Choreography on one clock: veil 0ms, disc settles from 80ms, check draws from 380ms,
   confetti leaves at 300ms as the check lands, words rise from 520ms, gone at 3.2s. --- */
@keyframes yay-disc{from{opacity:0; transform:scale(.55)}to{opacity:1; transform:none}}
@keyframes yay-ring{from{opacity:.55; transform:scale(.7)}to{opacity:0; transform:scale(1.7)}}
@keyframes yay-draw{to{stroke-dashoffset:0}}
@keyframes yay-glow{0%{opacity:0; transform:scale(.6)}35%{opacity:.9}100%{opacity:0; transform:scale(1.9)}}
@keyframes yay-x{0%{opacity:0}8%{opacity:1}72%{opacity:1}100%{opacity:0; transform:translateX(var(--x))}}
@keyframes yay-y{0%{transform:translateY(0) scale(0) rotate(0); animation-timing-function:cubic-bezier(.2,.8,.3,1)}
  10%{transform:translateY(calc(var(--y) * .3)) scale(1) rotate(calc(var(--r) * .1))}
  42%{transform:translateY(var(--y)) scale(1) rotate(calc(var(--r) * .45)); animation-timing-function:cubic-bezier(.5,0,.85,.4)}
  100%{transform:translateY(calc(var(--y) + 170px)) scale(.9) rotate(var(--r))}}
.yay{position:fixed; inset:0; z-index:70; display:grid; place-items:center; padding:1rem;
  background:color-mix(in srgb,#0A0F0D 58%,transparent); backdrop-filter:blur(8px); -webkit-backdrop-filter:blur(8px);
  animation:veil 240ms var(--ease-out) both}
.yay.is-out{animation:veil 260ms var(--ease-out) reverse both; pointer-events:none}
.yay__card{width:min(24rem,calc(100vw - 2rem)); padding:1.6rem 1.6rem 1.5rem; text-align:center; border-radius:26px;
  border:1px solid var(--glass-line); background:color-mix(in srgb,var(--panel) 90%,transparent);
  backdrop-filter:blur(24px) saturate(1.4); -webkit-backdrop-filter:blur(24px) saturate(1.4);
  box-shadow:0 40px 90px -30px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.07);
  animation:pop 320ms var(--ease-out) both}
.yay__stage{position:relative; width:168px; height:168px; margin:.2rem auto .9rem; display:grid; place-items:center}
.yay__disc{position:relative; z-index:2; width:118px; height:118px; border-radius:50%; display:grid; place-items:center;
  background:#45D19B; box-shadow:0 18px 40px -16px rgba(69,209,155,.75), inset 0 1px 0 rgba(255,255,255,.35);
  animation:yay-disc 520ms cubic-bezier(.16,1,.3,1) 80ms both}
.yay__disc svg{width:64px; height:64px}
.yay__check{stroke-dasharray:36; stroke-dashoffset:36; animation:yay-draw 420ms var(--ease-out) 380ms forwards}
.yay__ring{position:absolute; z-index:1; width:118px; height:118px; border-radius:50%; border:2px solid #45D19B;
  animation:yay-ring 900ms var(--ease-out) 320ms both}
.yay__ring--2{animation-delay:480ms}
.yay__glow{position:absolute; z-index:0; width:150px; height:150px; border-radius:50%;
  background:radial-gradient(circle,rgba(69,209,155,.55),rgba(255,176,32,.25) 55%,transparent 72%);
  animation:yay-glow 1100ms var(--ease-out) 300ms both}
.yay__field{position:absolute; z-index:1; left:50%; top:50%; width:0; height:0; pointer-events:none}
.pt{position:absolute; left:0; top:0; display:block; width:var(--s); height:var(--s); margin:calc(var(--s) / -2) 0 0 calc(var(--s) / -2);
  opacity:0; animation:yay-x 1150ms cubic-bezier(.15,.6,.35,1) calc(300ms + var(--d)) both; will-change:transform,opacity}
.pt i{display:block; width:100%; height:100%; animation:yay-y 1150ms calc(300ms + var(--d)) both; will-change:transform}
.pt--dot i{border-radius:50%; background:var(--c)}
.pt--chip i{border-radius:2px; background:var(--c); height:60%}
.pt--arc i{border-radius:50%; border:3px solid transparent; border-top-color:var(--c); border-right-color:var(--c); background:none}
.yay__title{margin:0; font-size:1.35rem; font-weight:600; letter-spacing:-.025em; animation:rise 360ms var(--ease-out) 520ms both}
.yay__text{margin:.4rem 0 0; font-size:.88rem; line-height:1.5; color:var(--muted); overflow-wrap:anywhere; animation:rise 360ms var(--ease-out) 580ms both}
.yay__ok{margin-top:1.25rem; width:100%; font:inherit; font-size:.9rem; font-weight:600; min-height:46px; padding:.7rem; border-radius:999px;
  cursor:pointer; color:#fff; border:1px solid transparent; background:linear-gradient(155deg,var(--fill-a),var(--fill-b));
  animation:rise 360ms var(--ease-out) 640ms both; transition:filter var(--t-fast) var(--ease-out)}
.yay__ok:hover{filter:brightness(1.1)}
.yay__ok:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
@media (prefers-reduced-motion:reduce){ .yay__field{display:none} .yay__check{stroke-dashoffset:0} }

/* --- the pickup step: one question, asked once, for a whole batch --- */
.pu{width:min(40rem,calc(100vw - 2rem)); max-height:min(88vh,50rem); padding:0; border:1px solid var(--glass-line);
  border-radius:22px; background:color-mix(in srgb,var(--panel) 92%,transparent); color:var(--fg);
  backdrop-filter:blur(24px) saturate(1.4); -webkit-backdrop-filter:blur(24px) saturate(1.4);
  box-shadow:0 40px 90px -30px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.07)}
.pu::backdrop{background:color-mix(in srgb,#0A0F0D 62%,transparent); backdrop-filter:blur(6px)}
.pu[open]{animation:pop 280ms var(--ease-out) both}
.pu[open]::backdrop{animation:veil 240ms var(--ease-out) both}
/* Open without JavaScript the dialog is not modal, so it carries its own veil. */
.pu:not(:modal){position:fixed; inset:auto; top:50%; left:50%; transform:translate(-50%,-50%); z-index:70}
.pu__box{display:flex; flex-direction:column; gap:.9rem; padding:1.6rem; max-height:min(88vh,50rem); overflow:auto}
.pu__ico{width:44px; height:44px; border-radius:50%; display:grid; place-items:center; flex:none;
  color:var(--cta-hi); background:color-mix(in srgb,var(--cta-a) 16%,transparent);
  border:1px solid color-mix(in srgb,var(--cta-a) 40%,transparent)}
.pu__ico .ico{width:20px; height:20px}
.pu__title{margin:0; font-size:1.2rem; font-weight:600; letter-spacing:-.02em}
.pu__text{margin:0; font-size:.88rem; line-height:1.55; color:var(--muted)}
.pu__at{display:flex; align-items:center; gap:.45rem; margin:0; font-size:.78rem; color:var(--dim)}
.pu__at .ico{width:15px; height:15px; flex:none}
.pu__all{display:flex; align-items:center; gap:.6rem; padding:.7rem .85rem; border-radius:14px;
  background:var(--glass); border:1px solid var(--glass-line); font-size:.82rem; color:var(--muted)}
.pu__all select{margin-left:auto}
.pu__list{border:1px solid var(--glass-line); border-radius:14px; overflow:auto; max-height:22rem}
.pu__list th{background:color-mix(in srgb,var(--panel) 92%,transparent)}
.pu__slot{font:inherit; font-size:.82rem; padding:.4rem .6rem; min-height:38px; border-radius:999px;
  border:1px solid var(--glass-line); background:var(--panel-2); color:var(--fg); cursor:pointer; min-width:11rem}
.pu__slot:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.pu__row{display:flex; gap:.6rem; margin-top:.3rem}
.pu__no,.pu__yes{flex:1; font:inherit; font-size:.9rem; font-weight:600; padding:.7rem; min-height:46px;
  border-radius:999px; cursor:pointer; text-align:center; text-decoration:none;
  transition:filter var(--t-base) var(--ease-out), background var(--t-fast), transform var(--t-fast) var(--ease-out)}
.pu__no{border:1px solid var(--glass-line); background:var(--glass); color:var(--fg); display:grid; place-items:center}
.pu__no:hover{background:var(--glass-2)}
.pu__yes{border:1px solid transparent; color:#fff; background:linear-gradient(155deg,var(--cta-a),var(--cta-b));
  box-shadow:0 1px 0 rgba(255,255,255,.14) inset, 0 12px 26px -14px color-mix(in srgb,var(--cta-a) 85%,transparent)}
.pu__yes:hover{filter:brightness(1.08); transform:translateY(-1px)}
.pu__yes:active{transform:none}
.pu__no:focus-visible,.pu__yes:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
@media (max-width:640px){ .pu__box{padding:1.1rem} .pu__slot{min-width:8rem} }

/* --- who is signed in: a small identity chip that doubles as a link to their own trail --- */
.who{display:inline-flex; align-items:center; gap:.5rem; padding:.2rem .75rem .2rem .2rem; min-height:38px; border-radius:999px;
  border:1px solid transparent; background:transparent; text-decoration:none; color:inherit;
  transition:background var(--t-fast), border-color var(--t-fast)}
.who:hover{background:var(--glass-2); border-color:var(--glass-line)}
.who__av{width:30px; height:30px; border-radius:50%; display:grid; place-items:center; flex:none;
  font-size:.68rem; font-weight:700; letter-spacing:.02em; color:#fff;
  background:linear-gradient(155deg,var(--fill-a),var(--fill-b))}
.who__t{display:flex; flex-direction:column; line-height:1.15; min-width:0}
.who__n{font-size:.8rem; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:11rem}
.who__r{font-size:.62rem; color:var(--muted); letter-spacing:.06em; text-transform:uppercase}
/* Below a wide desktop the name and role fold into the avatar, so every tab and tool still fits. */
@media (max-width:1440px){ .who__t{display:none} .who{padding:.2rem} }
/* ---- the doorbell: an instant order arriving while somebody is looking elsewhere ----
   Fixed, top right, under the pill rather than over it - the navigation must never be
   the thing an alert covers. Not auto-dismissed: a parcel does not stop needing packing
   because nobody watched the screen for eight seconds. */
.alerts{position:fixed; top:calc(var(--top-offset) + .5rem); right:1.25rem; z-index:60;
  display:flex; flex-direction:column; gap:.6rem; width:min(23rem,calc(100vw - 2.5rem));
  pointer-events:none}
.al{pointer-events:auto; padding:.85rem .95rem; border-radius:var(--radius-s);
  background:color-mix(in srgb,var(--panel) 92%,transparent);
  backdrop-filter:blur(var(--blur)) saturate(1.4); -webkit-backdrop-filter:blur(var(--blur)) saturate(1.4);
  border:1px solid var(--glass-line); border-left:3px solid var(--act);
  box-shadow:var(--shadow); animation:alin var(--t-base) var(--ease-out) both}
.al--warn{border-left-color:var(--warn)}
.al.is-out{animation:alout .24s var(--ease-soft) both}
@keyframes alin{from{opacity:0; transform:translate3d(12px,-6px,0) scale(.98)} to{opacity:1; transform:none}}
@keyframes alout{to{opacity:0; transform:translate3d(12px,0,0)}}
@media (prefers-reduced-motion:reduce){ .al,.al.is-out{animation:none} }
.al__top{display:flex; align-items:center; gap:.45rem; margin-bottom:.35rem}
.al__tag{font-size:.68rem; letter-spacing:.06em; text-transform:uppercase; font-weight:600;
  padding:.15rem .45rem; border-radius:999px; color:var(--fg);
  background:color-mix(in srgb,var(--act) 20%,transparent)}
.al--warn .al__tag{background:color-mix(in srgb,var(--warn) 20%,transparent)}
.al__id{font-family:"Fira Code",ui-monospace,monospace; font-size:.76rem; color:var(--muted)}
.al__x{margin-left:auto; width:26px; height:26px; flex:none; border:0; border-radius:50%;
  background:transparent; color:var(--dim); font-size:1.1rem; line-height:1; cursor:pointer}
.al__x:hover{color:var(--fg); background:var(--glass-2)}
.al__h{margin:0 0 .5rem; font-size:.92rem; font-weight:600; letter-spacing:-.01em}
.al__d{display:grid; grid-template-columns:auto 1fr; gap:.15rem .6rem; margin:0; font-size:.8rem}
.al__d dt{color:var(--dim)}
.al__d dd{margin:0; color:var(--fg)}
.al__go{display:inline-block; margin-top:.6rem; font-size:.8rem; font-weight:500;
  text-decoration:none; color:var(--fg); padding:.3rem .7rem; border-radius:999px;
  background:var(--glass); border:1px solid var(--glass-line)}
.al__go:hover{border-color:var(--brand)}
.al__snd{margin:.6rem 0 0 .4rem; font:inherit; font-size:.8rem; font-weight:500; cursor:pointer;
  padding:.3rem .7rem; border-radius:999px; color:var(--fg);
  background:color-mix(in srgb,var(--act) 18%,transparent); border:1px solid color-mix(in srgb,var(--act) 45%,transparent)}
.al__snd:hover{border-color:var(--act)}
@media (max-width:640px){ .alerts{left:1.25rem; right:1.25rem; width:auto} }
`;
}
