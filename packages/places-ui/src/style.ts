// the picker's stylesheet (its shadow root). colours only through the --_<role> tokens of tokens.ts; no font is loaded (the
// host's `--display` and `--mono` stacks when it has them, the system's otherwise). `.narrow` is the phone layout, set by
// the element from its own width; `.full` the full-height sheet it takes on a phone while the search is in use.
// a collection's places (`.places`) fill the body: the split (the map beside the table) is its `1fr` row, so the map is as
// tall as the pane and the table scrolls in its own box (`.scroll`). on a phone the body scrolls, the map a band above the
// table, and the pager (`.pager`) sticks to the bottom of the body while the table is in view (0.3.2; at 0.3.1 it came only
// after the page's 100 rows). it sticks at -2px, the body's padding: a sticky box stops at the scroller's padding, and the
// rows showed through those 2 px below it. 0.3.0 and before sized the split `calc(100% - 44px)` of a parent with no
// height: the map grew to the table's height.
import { OVERLAY_SHADOW, TOKEN_CSS } from './tokens.js'

export const STYLE = `
:host{display:block;${TOKEN_CSS}font-family:var(--om-place-picker-font,inherit);font-size:14px;line-height:1.35}
:host([hidden]){display:none}
p{margin:0}
button{box-sizing:border-box;font:inherit;font-size:13px;font-weight:600;line-height:1.2;min-height:28px;padding:3px 9px;border-radius:6px;cursor:pointer;color:var(--_brand);background:transparent;border:1px solid var(--_edge)}
button:hover{background:var(--_tint)}
button:disabled{opacity:.45;cursor:default}
button:disabled:hover{background:transparent}
:focus-visible{outline:2px solid var(--_focus);outline-offset:2px}
[hidden]{display:none!important}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.pp{color-scheme:light dark;box-sizing:border-box;display:grid;grid-template-rows:auto minmax(0,1fr) auto;gap:8px;height:var(--om-place-picker-height,32rem);min-height:16rem;padding:10px 12px;color:var(--_text);background:var(--_bg);border:1px solid var(--_border);border-radius:8px}
.pp[data-scheme=light]{color-scheme:light}
.pp[data-scheme=dark]{color-scheme:dark}
.head{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 8px;align-items:center}
.head label{grid-column:1/-1;font:600 15px/1.3 var(--display,inherit);color:var(--_strong)}
input[type=search],input.filter{box-sizing:border-box;min-width:0;width:100%;height:34px;padding:0 8px;font:inherit;color:var(--_strong);background:var(--_control);border:1px solid var(--_edge);border-radius:6px}
.say{grid-column:1/-1;font-size:12px;color:var(--_muted)}
.body{min-height:0;overflow:auto;padding:2px}
.cap,.note{font-size:12.5px;color:var(--_muted)}
.note{padding:8px 2px}
h3{margin:0 0 4px;font-size:12px;font-weight:600;color:var(--_muted)}
ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.cols{columns:17rem;column-gap:16px}
.grp{break-inside:avoid;padding-bottom:10px}
.entry{width:100%;display:flex;align-items:center;gap:8px;min-height:40px;padding:4px 8px;border-color:transparent;font-weight:400;font-size:14px;text-align:left;color:var(--_strong)}
.entry.current{border-color:var(--_edge)}
.swatch{flex:none;width:12px;height:12px;border-radius:3px;border:1px solid var(--_edge);background:var(--_brand)}
.etext{flex:1 1 auto;min-width:0;display:flex;flex-direction:column}
.etitle{overflow-wrap:anywhere}
.ewords,.hmeta{color:var(--_muted);font-size:12px;font-weight:400}
.held{flex:none;padding:0 7px;border:1px solid var(--_edge);border-radius:999px;font-size:12px;color:var(--_strong)}
.mark{flex:none;display:inline-block;margin-left:6px;padding:0 6px;border:1px dashed var(--_brand);border-radius:999px;font-size:11.5px;font-weight:600;line-height:1.4;color:var(--_brand);white-space:nowrap}
.found section+section{margin-top:12px}
.hit{display:flex;flex-direction:column;border:1px solid var(--_border);border-radius:6px}
.hbtn{display:flex;align-items:flex-start;gap:8px;width:100%;min-height:40px;padding:6px 8px;border:0;font-weight:400;font-size:14px;text-align:left;color:var(--_strong)}
.box{flex:none;box-sizing:border-box;width:16px;height:16px;margin-top:2px;border:1.5px solid var(--_edge);border-radius:3px;display:grid;place-items:center;font-size:11px;line-height:1;color:var(--_onAction)}
[aria-pressed=true]>.box{background:var(--_action);border-color:var(--_action)}
[aria-pressed=true]>.box::after{content:'✓'}
.htext{display:flex;flex-direction:column;min-width:0}
.hname{font-weight:600;overflow-wrap:anywhere}
.also{padding:0 8px 6px 32px;font-size:12px;color:var(--_muted)}
.also summary{cursor:pointer;width:max-content;max-width:100%}
.places{display:grid;grid-template-rows:auto minmax(16rem,1fr);height:100%}
.top{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin-bottom:8px}
.coll{font-weight:600;color:var(--_strong)}
.coll span{font-weight:400;color:var(--_muted)}
.split{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;min-height:0}
.with-map .split{grid-template-columns:minmax(0,1fr) minmax(0,1.1fr)}
.map{position:relative;min-height:0;height:var(--om-place-picker-map-height,auto);max-height:100%;border:1px solid var(--_edge);border-radius:6px;overflow:hidden}
.map ::slotted(*){display:block;width:100%;height:100%}
.list{display:grid;grid-template-rows:auto auto minmax(0,1fr) auto;gap:6px;min-height:0;min-width:0}
.filt{display:flex;align-items:center;gap:10px}
.only{display:inline-flex;align-items:center;gap:4px;flex:none;white-space:nowrap;font-size:13px;cursor:pointer}
.bulk{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.bulk .cap{margin-left:auto}
.scroll{min-height:0;overflow:auto;border:1px solid var(--_border);border-radius:6px}
table{width:100%;border-collapse:collapse}
thead th{position:sticky;top:0;z-index:1;padding:4px 8px;background:var(--_bg);border-bottom:1px solid var(--_edge);color:var(--_muted);font-size:12px;font-weight:600;text-align:left}
tbody tr{border-bottom:1px solid var(--_border)}
tbody th,tbody td{padding:4px 8px;vertical-align:middle;text-align:left;font-weight:400}
tbody th label{display:block;cursor:pointer;color:var(--_strong);overflow-wrap:anywhere}
tr.on th label{font-weight:600}
tr.hov{background:var(--_tint);box-shadow:inset 3px 0 0 var(--_brand)}
input[type=checkbox]{width:16px;height:16px;margin:0;accent-color:var(--_action)}
.tick{width:1.75rem}
.id,.under{color:var(--_muted);font-family:var(--mono,ui-monospace,Menlo,Consolas,monospace);font-size:12px}
.id{max-width:11rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.under{display:none;overflow-wrap:anywhere}
.area{color:var(--_muted);font-size:12px;text-align:right;white-space:nowrap}
thead th.area{text-align:right}
.go{width:2rem;text-align:right}
.go button{min-width:28px;padding:2px 6px;border-color:transparent;font-weight:400}
.pager{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:12px;color:var(--_muted)}
.foot{display:flex;flex-wrap:wrap;align-items:flex-end;gap:6px 12px;padding-top:8px;border-top:1px solid var(--_border)}
.sum{flex:1 1 16rem;min-width:0;display:flex;flex-direction:column;gap:4px}
.status{font-weight:600;color:var(--_strong)}
.warn{font-weight:400;color:var(--_muted)}
.chips{flex-direction:row;flex-wrap:wrap;gap:4px;max-height:5.1rem;overflow:auto;padding:4px;margin:-4px;scroll-padding:4px}
.chips:empty{display:none}
.chip{display:inline-flex;align-items:center;gap:2px;padding-left:8px;border:1px solid var(--_edge);border-radius:999px;font-size:12.5px;color:var(--_strong)}
.chip.whole{border-style:double;border-width:3px;font-weight:600}
.chip button{min-height:24px;min-width:24px;padding:0 6px;border:0;border-radius:999px;font-weight:400;color:var(--_muted)}
.done{min-height:34px}
.narrow{padding:8px 10px}
.narrow button{min-height:40px}
.narrow .chip button{min-width:40px}
.narrow .chips{max-height:6.6rem}
.narrow .places{display:block;height:auto}
.narrow.with-map .split{grid-template-columns:minmax(0,1fr)}
.narrow .map{height:var(--om-place-picker-map-band,clamp(8rem,25dvh,12rem))}
.narrow .pager:not(:empty){position:sticky;bottom:-2px;z-index:2;padding:6px 0;background:var(--_bg);border-top:1px solid var(--_border)}
.narrow .area,.narrow .id,.narrow .hint{display:none}
.narrow .under{display:block}
.narrow input[type=checkbox]{width:22px;height:22px}
.full{position:fixed;inset:0;z-index:var(--om-place-picker-z,1000);height:100vh;height:100dvh;border:0;border-radius:0;background:var(--_overlay);box-shadow:${OVERLAY_SHADOW}}
.full .foot{display:none}
`
