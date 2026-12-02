# Privacy: Ocean Metrics publish

> **DRAFT for the owner's review, 2026-12-02.** Written by an assistant from how the service is built. It is not legal
> advice and it is not in force. Lines marked **[OWNER]** need the owner: who the controller is, the legal basis,
> retention, and the agreements with the processors named here.

## What is stored about you

| What | Why | How |
|---|---|---|
| Your email address | to confirm the account, to send a new token when you ask, to write to you about your account | encrypted; never in logs or metrics |
| The name and user name you choose | they appear in the public address and metadata of what you publish | plain text, **public** |
| When you accepted the terms | a record of the agreement | with the account |
| A fingerprint (SHA-256) of your token | to recognise the token | the token itself is not stored |
| Your plan, and Stripe's customer and subscription ids if you pay | to apply your quota | with the account |
| How much you store, and what you submitted for review | the quota and the review queue | with the account |
| One usage record per action: the action, its result, your user name, the collection and item, the size | to run and measure the service | no email address, no token, no IP address |

**Not stored:** your password (there is none), your card or bank details (Stripe holds them), your IP address (it is
used in memory to limit abuse, and kept only as a fingerprint, for about ten minutes).

## What is public

Everything you publish is readable by anyone who has its address, and what is approved in review is listed publicly.
That includes anything you write into the metadata, such as author names or contact details. Leave out what you do
not want public.

## Who else handles data

- **Cloudflare** runs the service and stores the files and account records.
- **Resend** delivers the confirmation mail (it sees your address and the mail).
- **Stripe** handles payment if you buy a plan (it sees what you enter at checkout).
- A **GitHub** workflow is told which catalog to re-read when someone asks; no personal data is sent.

**[OWNER: data processing agreements, and where data is stored and transferred]**

## How long

- A signup that is never confirmed is forgotten after 48 hours.
- Account records are kept while the account exists. **[OWNER: and how long after it is closed]**
- Usage records are kept by Cloudflare for about three months. **[OWNER: confirm for the account's plan]**
- Published files are kept until you delete them, or as the terms say when a plan ends.

## Your choices

- Delete any item yourself at any time.
- To close your account, to get a copy of what is stored about you, or to correct it, write to
  `info@oceanmetrics.io`. (Closing an account from the API is not built yet.)
- **[OWNER: the rights that apply (for example under the GDPR), the controller's name and address, and where to
  complain]**

## Contact

`info@oceanmetrics.io`
