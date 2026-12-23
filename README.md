## Developer CLI and API

Use Node 24+ with dependencies installed. Run `npm run lokso -- --help` from the repository. Deploy the matching app version before connecting to a hosted vault.

In Shared, open a space you manage and create a private link for one item. Choose the shortest useful lifetime and open limit. Store the full link in your secret manager. Anyone with it can read the shared snapshot until it expires, runs out of opens or is revoked. Issue a new link after changing the item.

In PowerShell, with the link already on the clipboard from Lokso, capture the result in memory. Replace the example origin with your trusted vault origin.

```powershell
$value = Get-Clipboard -Raw | node cli/lokso.mts get https://vault.example secret
if ($LASTEXITCODE -ne 0) { throw "Lokso read failed" }
```

For scripts, pipe the link from a protected input directly to stdin. Use `node cli/lokso.mts get ORIGIN [field]` or `npm run --silent lokso -- get ORIGIN [field]`. The origin must match exactly, without a trailing slash. HTTP is supported only on loopback. The CLI refuses interactive terminal input and output. Keep stdout out of logs and avoid shell tracing. Clear the clipboard after use.

Fields are `secret` (default), `username`, `address`, `name`, `type` or `json` for all five in one opening. Output has no added newline. Exit codes are 0 for success, 1 for a failed read and 2 for usage errors.

### HTTP contract

Use `readLink(origin, input)` from `cli/client.ts` for a Node client. For other clients, POST to `/api/v1/links/open` with an empty body and `Authorization: Bearer <link-id>`. The ID is the part between the hash and the dot. Never transmit the fragment or its decryption key. Redact Authorization in proxy logs and disable redirects.

Success returns JSON with `ciphertext` and `opensLeft`. Decrypt locally using `openPrivateLink` in `lib/crypto/private-link.ts`. Each successful server opening is audited and consumes one use even if delivery or local decryption fails. Avoid automatic retries. A malformed authorization header returns 401, an unavailable link returns 404 and a storage failure returns 503.

## Lokso browser extension

1. Run `npm run extension` for `http://localhost:3000`. For a deployed vault, use `npm run extension -- https://vault.example.com` with your own trusted Lokso origin. Deploy the updated app too.
2. Open `chrome://extensions` or `edge://extensions`, enable Developer mode, choose **Load unpacked** and select `build/extension`. Pin Lokso. After rebuilding, reload the extension and refresh the vault tab.
3. Unlock Lokso and keep it open in the same browser window. Open a website's HTTPS sign-in page, click Lokso and choose a login. Check the displayed host before filling. The website can read filled fields. Review and submit the form yourself.

To save a login, type it on the website first. Click Lokso **before** you press the site's own sign-in button, because the boxes are empty afterwards. Check the username and name, choose a space and save. If the site already has a login in Lokso with that username, you can update its password instead. The old one stays under previous passwords.

The popup matches the saved website's exact HTTPS origin, including subdomain and port. A bare domain implies HTTPS. Only website logins are eligible. The initial version supports top-level forms with one visible password field and a same-origin POST action. It skips frames, password creation fields and forms with submit overrides.

The extension requests access to the configured vault host and temporary access to the active tab when invoked. The vault checks current access and item versions before listing matches and again before sending the chosen login. The extension reads typed logins only when you open it on a page, and sends them to the vault tab only when you press a save or update button. The vault tab encrypts them. The extension does not persist credentials. It does not watch pages or offer to save by itself, because that needs permission to read every website. Releasing a login is recorded as a password copy in activity history, even if the target form subsequently changes.

The manifest public key keeps the unpacked extension ID stable. A store release with a different ID requires updating the ID in `components/extension-bridge.ts`.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
