# Lokso documentation

Lokso is a team password vault for storing, sharing and auditing logins, API keys and 2FA codes.
Secrets are locked and unlocked only in the user's browser, so the server stores data it cannot read.

These documents are for people working on Lokso. The rules for AI coding agents are in
[`CLAUDE.md`](../CLAUDE.md) and [`AGENTS.md`](../AGENTS.md); read those too before changing security code.

## Start here

| Read | What it tells you | Best for |
| --- | --- | --- |
| 1. [architecture.html](architecture.html) | The big picture: browser, server, database, extension and CLI, what the server can see, the key hierarchy. Open it in a browser. | Everyone |
| 2. [user-flows.md](user-flows.md) | What a person does, screen by screen, and where each step lives in the code | New developers, testers, designers |

## Planned

These are not written yet. Add them here when they are.

| File | What it will cover |
| --- | --- |
| `development.md` | Setup, environment variable names, the checks to run, migrations, building the extension |
| `security-model.md` | What Lokso promises and what it does not protect against, and the open decisions |
| `data-model.md` | Each table in `db/schema.ts`, and which columns are encrypted |
| `decisions/` | One short note per big design choice: context, decision, trade-offs |
| `runbooks/` | Steps for admins when something goes wrong |

## Words we use

- **Item**: one stored secret: a login, server, database, Wi-Fi network or API key.
- **Space**: a group of items and the people who can see them.
- **Roles** (each includes the ones before it):
  - **view**: see and copy.
  - **edit**: add and change.
  - **manage**: delete, and choose who has access.
- **Vault**: everything a person can open. It is *locked* until they sign in or unlock it, and locks again on reload or after time away.
- **Private link**: a one-off link to a single item for someone without an account.

## Keeping these up to date

- When a feature changes how someone uses Lokso, update [user-flows.md](user-flows.md) in the same change.
- Link to code paths and to `CLAUDE.md` instead of copying rules, so these documents don't go stale.
- Use made-up examples only (`example.test`, `synthetic-…`). Never paste real passwords, keys, links or emails.
