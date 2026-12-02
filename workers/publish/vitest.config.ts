import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

// the tests run in workerd (miniflare) over the real local R2 bucket and KV namespace of wrangler.toml's staging
// environment; the network (Resend, Turnstile, Stripe, GitHub, the node registry), the clock and Analytics Engine are
// fakes passed in (test/helpers.ts)
export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: './wrangler.toml', environment: 'staging' } })],
})
