import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import * as nodeModule from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { and, eq } from "drizzle-orm";

// For tests that run the real Server Actions. Only the request (cookies and headers) is replaced.
type Next = (specifier: string, context: unknown) => unknown;
type Hooks = {
  resolve: (specifier: string, context: { parentURL?: string }, next: Next) => unknown;
};
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: Hooks) => void };

export const jar = new Map<string, string>();
Object.assign(globalThis, {
  testCookies: {
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
  },
});
const stub = (code: string) => ({
  url: `data:text/javascript,${encodeURIComponent(code)}`,
  shortCircuit: true,
});
const STUBS: Record<string, string> = {
  "server-only": "",
  "next/headers":
    "export const cookies = async () => globalThis.testCookies; export const headers = async () => new Headers();",
  "next/navigation": "export const redirect = () => { throw new Error('redirect') };",
  "next/server":
    "export const connection = async () => {}; export const after = (work) => { globalThis.testAfter = Promise.all([globalThis.testAfter, work()]); }; export const userAgent = () => ({ browser: { name: 'Test' }, os: {} });",
};
const isFile = (path: string) => existsSync(path) && statSync(path).isFile();
registerHooks({
  resolve(specifier, context, next) {
    if (specifier in STUBS) return stub(STUBS[specifier]);
    const base = specifier.startsWith("@/")
      ? join(process.cwd(), specifier.slice(2))
      : specifier.startsWith(".") && context.parentURL?.startsWith("file:")
        ? fileURLToPath(new URL(specifier, context.parentURL))
        : null;
    const found =
      base && !base.includes("node_modules")
        ? [base, `${base}.ts`, join(base, "index.ts")].find(isFile)
        : null;
    return next(found ? pathToFileURL(found).href : specifier, context);
  },
});

// Set before anything connects, so this can never reach the database in .env.local.
const url = `file:${join(mkdtempSync(join(tmpdir(), "secret-key-test-")), "test.db").replaceAll("\\", "/")}`;
process.env.TURSO_DATABASE_URL = url;
process.env.TURSO_AUTH_TOKEN = "";
process.env.AUTH_SECRET = randomBytes(32).toString("hex");
const setup = createClient({ url });
for (const { tag } of JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8")).entries) {
  const sql = readFileSync(`db/migrations/${tag}.sql`, "utf8");
  await setup.migrate(sql.split("--> statement-breakpoint").filter((part) => part.trim()));
}
setup.close();

export const { getDb } = await import("../db/index.ts");
export const schema = await import("../db/schema.ts");
export const account = await import("../app/(vault)/account/actions.ts");
export const auth = await import("../app/(auth)/actions.ts");
export const security = await import("../app/(vault)/security/actions.ts");
export const { replaceCredentials, stillConfirmed } = await import("../lib/auth/credentials.ts");
export const { totpCode } = await import("../lib/auth/totp.ts");
export const { hashAuthKey, openTotpSecret, sealTotpSecret } = await import("../lib/auth/secrets.ts");
export const { currentTokenHash, startSession } = await import("../lib/auth/session.ts");
export const { createBackupCodes } = await import("../lib/auth/two-step.ts");
export const { KDF } = await import("../lib/crypto/keys.ts");

export const db = getDb();
const { users, auditEvents, backupCodes } = schema;
export const key = (size = 32) => randomBytes(size).toString("base64url");
export const newKeys = () => ({
  kdfSalt: key(16),
  kdf: { ...KDF },
  authKey: key(),
  wrappedAccountKey: `v1.${key(12)}.${key(48)}`,
});

/** Waits for everything the actions left for later, such as emails. */
export async function settled() {
  const shared = globalThis as unknown as { testAfter?: Promise<unknown> };
  for (let last; last !== shared.testAfter; ) {
    last = shared.testAfter;
    await last;
  }
}

export async function person(isAdmin = false) {
  const id = randomUUID();
  const authKey = key();
  await db.insert(users).values({
    id, isAdmin, email: `${id}@example.invalid`, name: "Test", kdfSalt: key(16), kdfMemory: 1,
    kdfIterations: 1, kdfParallelism: 1, authHash: hashAuthKey(authKey), wrappedAccountKey: "old",
    recoveryAuthHash: "recovery-hash", recoveryWrappedAccountKey: "recovery-copy", publicKey: "",
    wrappedPrivateKey: "", totpSecret: sealTotpSecret(randomBytes(20), id), totpConfirmedAt: new Date(),
  });
  const codes = await db.transaction((tx) => createBackupCodes(id, tx));
  const read = async () => (await db.select().from(users).where(eq(users.id, id)))[0];
  await startSession(await read(), "active");
  const codesLeft = () => db.$count(backupCodes, eq(backupCodes.userId, id));
  const logged = (action: string) =>
    db.$count(auditEvents, and(eq(auditEvents.actorId, id), eq(auditEvents.action, action)));
  return { id, authKey, codes, read, codesLeft, logged };
}
