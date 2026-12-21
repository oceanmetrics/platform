// the card's stylesheet (its shadow root). colours only through the --_<role> tokens of tokens.ts; no font is loaded (the
// host's, or `--om-metric-card-font`). the card fills its container up to `--om-metric-card-width` (22rem); under 16rem the
// sparkline goes under the value (a container query on the card itself).
import { TOKEN_CSS } from './tokens.js'

export const STYLE = `
:host{display:block;${TOKEN_CSS}max-width:var(--om-metric-card-width,22rem);font-family:var(--om-metric-card-font,inherit);font-size:14px;line-height:1.35;container-type:inline-size}
:host([hidden]){display:none}
p{margin:0}
.mc{box-sizing:border-box;color:var(--_text);background:var(--_bg);border:1px solid var(--_border);border-radius:10px;padding:12px 14px;display:grid;gap:6px}
.mc[data-scheme=light]{color-scheme:light}
.mc[data-scheme=dark]{color-scheme:dark}
.mc[data-scheme=auto]{color-scheme:light dark}
.title{color:var(--_strong);font-weight:650;font-size:14px}
.place{color:var(--_muted);font-size:12.5px}
.row{display:flex;align-items:center;justify-content:space-between;gap:12px}
.value{color:var(--_strong);font-size:24px;font-weight:650;line-height:1.15;font-variant-numeric:tabular-nums}
.unit{font-size:14px;font-weight:500;color:var(--_text);white-space:nowrap}
.spark{flex:none;width:120px;height:32px;color:var(--_brand)}
.spark path{fill:none;stroke:currentColor;stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round}
.spark circle{fill:currentColor}
.status{display:flex;align-items:center;gap:6px;color:var(--_strong)}
.status svg{flex:none;width:18px;height:18px;fill:currentColor}
.through{color:var(--_muted);font-size:12.5px}
.cite{color:var(--_muted);font-size:11.5px;line-height:1.35;overflow-wrap:anywhere}
a{color:var(--_brand);font-weight:600;text-decoration:underline;text-underline-offset:2px}
a:focus-visible,button:focus-visible{outline:2px solid var(--_focus);outline-offset:2px;border-radius:3px}
.more{font-size:13px;justify-self:start}
.msg{color:var(--_text)}
.msg a{margin-right:10px}
button{font:inherit;font-size:13px;font-weight:600;color:var(--_brand);background:transparent;border:1px solid var(--_border);border-radius:6px;padding:3px 9px;cursor:pointer}
.skel{height:10px;border-radius:5px;background:var(--_border)}
.skel.wide{height:22px;width:55%}
@container (max-width:16rem){.row{flex-direction:column;align-items:flex-start}}
@media (prefers-reduced-motion:no-preference){.skel{animation:pulse 1.2s ease-in-out infinite alternate}@keyframes pulse{to{opacity:.45}}}
`
