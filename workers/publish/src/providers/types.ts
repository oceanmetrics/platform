// the mail provider adapter: one function (lifted from workers/alerts) ----

export interface Mail {
  to: string
  subject: string
  text: string
  html: string
  /** the provider's idempotency key: a retry with the same key never sends twice */
  idempotencyKey?: string
}

export interface SendResult {
  ok: boolean
  id?: string
  /** the http status of the provider's answer (0 for a network error) */
  status: number
}

export type Send = (mail: Mail) => Promise<SendResult>
