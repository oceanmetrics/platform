// the stylesheets: the bar's (its shadow root) and the controls over the map (their own shadow root, in the map's frame).
// colours only through the --_<role> tokens of tokens.ts; no font is loaded (the host's `--display` and `--mono` stacks
// when it has them, the system's otherwise). `.narrow` is the phone layout, set by the element from its own width.
import { OVERLAY_SHADOW, TOKEN_CSS } from './tokens.js'

const BASE = `
p{margin:0}
button{box-sizing:border-box;font:inherit;font-size:13px;font-weight:600;line-height:1.2;min-height:28px;min-width:28px;padding:3px 9px;border-radius:6px;cursor:pointer;color:var(--_brand);background:transparent;border:1px solid var(--_edge)}
button:hover{background:var(--_tint)}
button[aria-pressed=true]{color:var(--_onAction);background:var(--_action);border-color:var(--_action)}
button:disabled{opacity:.45;cursor:default}
button:disabled:hover{background:transparent}
:focus-visible{outline:2px solid var(--_focus);outline-offset:2px}
[hidden]{display:none!important}
`

export const STYLE = `
:host{display:block;${TOKEN_CSS}font-family:var(--om-timebar-font,inherit);font-size:14px;line-height:1.35}
:host([hidden]){display:none}
${BASE}
.tb{color-scheme:light dark;box-sizing:border-box;padding:10px 12px;color:var(--_text);background:var(--_bg);border:1px solid var(--_border);border-radius:8px}
.tb[data-scheme=light]{color-scheme:light}
.tb[data-scheme=dark]{color-scheme:dark}
.head{display:flex;flex-wrap:wrap;gap:2px 20px;align-items:baseline}
.date strong{font:600 1.35rem/1.2 var(--display,system-ui,sans-serif);color:var(--_strong)}
.read{font-size:14px}
.read b{color:var(--_strong);font-family:var(--mono,ui-monospace,Menlo,Consolas,monospace)}
.cap,.none{font-size:12.5px;color:var(--_muted)}
.none{margin-top:8px;color:var(--_text)}
.ctl{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0}
select{font:inherit;font-size:13px;min-height:28px;padding:3px 6px;color:var(--_strong);background:var(--_control);border:1px solid var(--_edge);border-radius:6px}
svg{display:block;overflow:visible}
.chart,.over{touch-action:none;cursor:crosshair;border-radius:4px}
.over{cursor:ew-resize;margin-top:2px}
.grid{stroke:var(--_border)}
.tick{fill:var(--_muted);font-size:11px}
.band{fill:var(--_line);opacity:.18}
.span{fill:var(--_line);opacity:.35}
.line{fill:none;stroke:var(--_line);stroke-width:1.6;stroke-linejoin:round}
.thin{stroke-width:.8}
.usual{fill:none;stroke:var(--_muted);stroke-dasharray:4 3}
.cursor{stroke:var(--_strong);stroke-width:1.5}
.dot{fill:var(--_sun);stroke:var(--_strong);stroke-width:1.5}
.flag{fill:var(--_strong);font-size:11.5px;font-weight:600;stroke:var(--_bg);stroke-width:4;paint-order:stroke}
.brush{fill:var(--_sun);fill-opacity:.25;stroke:var(--_strong)}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.plot{position:relative}
.marks{position:absolute;inset:0;pointer-events:none}
.mk{position:absolute;pointer-events:auto;transform:translate(-50%,-50%);display:grid;place-items:center;width:24px;height:24px;min-width:0;min-height:0;padding:0;border:0;border-radius:50%;color:var(--_strong)}
.mk.out{color:var(--_muted)}
.mk:hover,.mk:focus-visible{z-index:2}
.mk svg,.kg svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.mk .h{stroke:var(--_bg);stroke-width:5}
.g-mark>path{fill:currentColor}
.tip{display:none;position:absolute;left:50%;bottom:100%;transform:translateX(-50%);width:max-content;max-width:14rem;margin:2px 0;padding:3px 7px;font-size:12px;text-align:left;color:var(--_strong);background:var(--_overlay);border-radius:6px;box-shadow:${OVERLAY_SHADOW}}
.mk:hover .tip,.mk:focus-visible .tip{display:block}
.mk.quiet .tip{display:none}
.mk[data-v=d] .tip{bottom:auto;top:100%}
.mk[data-h=l] .tip{left:0;transform:none}
.mk[data-h=r] .tip{left:auto;right:0;transform:none}
.kg{white-space:nowrap}
.kg svg{display:inline;width:12px;height:12px;vertical-align:-1px}
.kg .h{display:none}
.narrow{padding:8px 10px}
.narrow button,.narrow select{min-height:40px;min-width:40px}
.narrow .mk{width:32px;height:32px;min-width:0;min-height:0}
.narrow .date strong{font-size:1.15rem}
`

export const ONMAP_STYLE = `
:host{${TOKEN_CSS}position:absolute;z-index:3;left:50%;bottom:8px;transform:translateX(-50%);width:min(34rem,calc(100% - 17rem));font-family:var(--om-timebar-font,inherit);font-size:13px;line-height:1.3}
${BASE}
.onmap{color-scheme:light dark;box-sizing:border-box;display:flex;align-items:center;gap:6px;padding:4px 8px;color:var(--_text);background:var(--_overlay);border-radius:8px;box-shadow:${OVERLAY_SHADOW}}
.onmap[data-scheme=light]{color-scheme:light}
.onmap[data-scheme=dark]{color-scheme:dark}
input{flex:1;min-width:3rem;margin:0;accent-color:var(--_sun)}
.to{margin-left:auto;white-space:nowrap;color:var(--_strong);border-color:transparent}
@media (max-width:760px){:host{bottom:38px;width:calc(100% - 16px)}button{min-height:40px;min-width:40px}}
`
