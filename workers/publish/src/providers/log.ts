// `log`: nothing leaves the Worker. the mail is written to the console with every address redacted, so the whole
// signup path runs before a provider exists. the confirmation link is in that log line: a mode for staging only ----
import type { Mail, Send } from './types.js'

/** any text that looks like an address, so a log line never holds one */
export const redact = (s: string) => s.replace(/[^\s<>()"',;:]+@[^\s<>()"',;]+/g, '[address]')

export function logProvider(): Send {
  return async (mail: Mail) => {
    console.log([`[om-sdm-publish log provider] to=[address] subject=${JSON.stringify(redact(mail.subject))}`, redact(mail.text)].join('\n'))
    return { ok: true, id: `log-${mail.idempotencyKey ?? 'mail'}`, status: 200 }
  }
}
