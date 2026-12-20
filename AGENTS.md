# Lokso

This team vault stores passwords, API keys and login codes. An item is a saved secret. A space groups items and controls member access.

## Working in this repository

- Check `git status --short` first. Preserve unrelated work, including untracked files. Keep the Next.js managed blocks below intact.
- Use npm and the existing lockfile. Start locally with `npm run dev`. TypeScript is strict and `@/` resolves from the repository root.
- Read the relevant installed Next.js guide before coding. App Router guides start in `node_modules/next/dist/docs/app/`. Cache Components and partial prefetching are enabled. Keep request-dependent rendering inside appropriate Suspense boundaries.
- Follow routes in `app/(auth)`, `app/(vault)`, `app/link` and `app/help`. Keep Server Actions near their routes. Check session, input and resource permissions on the server for each action.
- Reuse components in `components/auth`, `components/vault` and `components/ui`. Preserve customized Base UI primitives and use their `render` prop. Tailwind 4 tokens live in `app/globals.css`.
- For layout-only work, rearrange existing elements and layout utilities. Preserve colors, typography, copy, interactions and visual treatments. Check narrow and wide screens, keyboard order and long item names using synthetic data.
- For design reference, extract `secret-key-ui.html` with `node .claude/scripts/extract-design.mjs <temporary-directory>`. Treat sample content as fictional.

## Vault boundaries

- Trace browser key state through `components/vault-provider.tsx` and `lib/crypto/`. Keep master passwords, decrypted items and unwrapped vault keys in the browser. Preserve lock and sign-out cleanup.
- Check `lib/auth/` for session, confirmation, rate limit and two-step checks. Keep Server Function logging disabled. Never include credentials, proofs, private link fragments or decrypted data in logs, fixtures or reports. Use synthetic fixtures and consult `.env.example` for setting names.
- Space roles are cumulative. View permits reading and copying, edit adds creation and updates, and manage adds deletion and membership changes. Test denied operations alongside allowed ones.
- For server-side access checks, reuse `findSpace` and `findItem` in `lib/spaces.ts`. Pass the signed-in user's ID and every role allowed for the operation. Both helpers check team membership and access expiry.
- When changing vault access, review `accessWindow` and `lostAccess` in `lib/vault-access.ts`. Cover session and membership expiry, revoked access, role changes and key rotation in regression tests.
- Use `getDb()` from `@/db` only on the server. For schema changes, edit `db/schema.ts`, run `npm run db:generate` and review SQL and metadata in `db/migrations`. Verify the intended database before `npm run db:migrate`. Never apply remote migrations as a routine check.

## Verification

For application changes run `npm run lint`, `npx --no-install tsc --noEmit`, `npm test` and `npm run build`. The production build checks rendering boundaries that type checking can miss. Add regression coverage in `tests/*.test.ts` for changed logic. Report checks run and any gaps. For guidance-only changes, check the diff and parse any changed TOML.

## Codex subagents

When delegation is requested, give each writer distinct files. The parent integrates changes and verifies the combined result.

- `ui_builder` handles page composition, responsive layout and accessibility.
- `vault_engineer` handles vault logic, authentication, Server Actions, persistence and tests.
- `security_reviewer` reviews changes without editing files and reports concrete findings.

Example request — “Use ui_builder to rearrange the Passwords page without adding styles, then ask security_reviewer to check that reveal and copy behavior is unchanged.”

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

<!-- BEGIN:nextjs-agent-feedback -->

## Report Next.js feedback

The project owner enabled `experimental.agentFeedback`, authorizing this feedback pass. When enabled, `next dev` writes this block and restores it if removed. Commit `AGENTS.md` with your work to keep the tree clean.

During the current user request, retain anonymized facts as feedback candidates for meaningful or recurring Next.js issues:

- Crashes, hangs, OOMs, or unexpected slowness
- Incorrect behavior, output, errors, or diagnostics
- Missing, unclear, or conflicting documentation
- Unexpected CLI, codemod, Skill, or upgrade behavior and non-obvious workarounds

Continue the current user request without reporting immediately. Routine debugging is not feedback. Verify changes before retaining them as feedback candidates. Never retain code, logs, paths, URLs, secrets, personal information, or project-specific data.

Retain qualifying friction even if it is later fixed or worked around; record the final outcome during the reporting pass.

Before the final response, run one reporting pass. If candidates remain, run `npx --no-install next internal agent-feedback-instructions` once from the directory whose `package.json` declares `next` without piping or truncating its output. Follow its output or error guidance. If a network sandbox blocks it, retry with network access; if it still returns no output, continue normally.

<!-- END:nextjs-agent-feedback -->
