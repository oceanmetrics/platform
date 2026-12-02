// the confirmation mail and the two small pages of GET/POST /v1/confirm. plain text and html, the same words ----
import { apiBase, DEFAULTS } from './env.js'
import type { Env } from './env.js'

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export const confirmUrl = (env: Env, code: string) => `${apiBase(env)}/v1/confirm?c=${code}`

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light dark"><meta name="robots" content="noindex"><title>${esc(title)}</title></head>` +
    `<body style="margin:0;padding:24px 16px;font:16px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif">` +
    `<div style="max-width:640px;margin:0 auto">${body}</div></body></html>`
}

export interface Rendered { subject: string; text: string; html: string }

/** the double opt-in mail of a signup, or of a recovery when the address already has an account */
export function confirmMail(env: Env, code: string, user: string, existing: boolean): Rendered {
  const url = confirmUrl(env, code)
  const subject = existing ? 'Your Ocean Metrics publish token' : 'Confirm your Ocean Metrics publish account'
  const what = existing
    ? `Someone, hopefully you, asked for a new publish token for the account "${user}".`
    : `Someone, hopefully you, asked for an Ocean Metrics publish account ("${user}") at this address.`
  const then = existing
    ? 'Opening the page below and pressing the button shows a new token once and ends the old one.'
    : 'Opening the page below and pressing the button creates the account and shows its token once.'
  const terms = env.TERMS_URL || DEFAULTS.TERMS_URL
  const text = [what, then, '', url, '', 'If you did not ask, ignore this mail: nothing happens, and the request is deleted in 48 hours.', `Terms: ${terms}`].join('\n')
  const html = page(subject,
    `<h1 style="font-size:20px">${esc(subject)}</h1><p>${esc(what)}</p><p>${esc(then)}</p>` +
    `<p><a href="${esc(url)}" style="display:inline-block;padding:10px 18px;border-radius:6px;background:#0b5c8a;color:#fff;text-decoration:none">Open the confirmation page</a></p>` +
    `<p style="font-size:13px;opacity:.8">If you did not ask, ignore this mail: nothing happens, and the request is deleted in 48 hours. <a href="${esc(terms)}">Terms</a></p>`)
  return { subject, text, html }
}

const HTML_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
}

export const html = (body: string, status = 200) => new Response(body, { status, headers: HTML_HEADERS })

/** GET /v1/confirm in a browser: a button, so a mail scanner that only opens the link spends nothing */
export function confirmPage(code: string): Response {
  return html(page('Confirm your Ocean Metrics publish account',
    `<h1 style="font-size:20px">Show my publish token</h1>` +
    `<p>The token is shown once, on the next page. Have a place ready to keep it (a password manager, or the <code>STACSDM_TOKEN</code> environment variable).</p>` +
    `<form method="post" action="/v1/confirm"><input type="hidden" name="c" value="${esc(code)}">` +
    `<button type="submit" style="padding:10px 18px;border:0;border-radius:6px;background:#0b5c8a;color:#fff;font:inherit;cursor:pointer">Confirm and show the token</button></form>`))
}

export function tokenPage(o: { user: string; token: string; api: string; recovered: boolean }): Response {
  return html(page('Your Ocean Metrics publish token',
    `<h1 style="font-size:20px">${o.recovered ? 'Your new publish token' : 'Your account is ready'}</h1>` +
    `<p>Account <strong>${esc(o.user)}</strong>. This token is shown <strong>once</strong>: copy it now. Only its fingerprint is kept, so it cannot be shown again${o.recovered ? '; the old token no longer works' : ''}.</p>` +
    `<pre style="padding:12px;border:1px solid #8886;border-radius:6px;overflow:auto;user-select:all">${esc(o.token)}</pre>` +
    `<p>Use it from R or Python by setting an environment variable for the session (do not save it in a script):</p>` +
    `<pre style="padding:12px;border:1px solid #8886;border-radius:6px;overflow:auto">STACSDM_TOKEN=${esc(o.token)}\nSTACSDM_API=${esc(o.api)}/v1</pre>` +
    `<p style="font-size:13px;opacity:.8">Lost it? Sign up again with the same address to get a new one.</p>`))
}

export function messagePage(title: string, message: string, status: number): Response {
  return html(page(title, `<h1 style="font-size:20px">${esc(title)}</h1><p>${esc(message)}</p>`), status)
}
