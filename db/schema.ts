import { uniqueIndex, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

// Columns named wrapped*, encrypted* or ciphertext are encrypted in the browser.
// The server stores them but has no key that opens them.

const id = () => text().primaryKey();
const timestamp = () => integer({ mode: "timestamp_ms" });
const createdAt = () =>
  timestamp()
    .notNull()
    .$defaultFn(() => new Date());

export const users = sqliteTable("users", {
  id: id(),
  email: text().notNull().unique(),
  name: text().notNull(),
  // The first account. Admins can invite people; they cannot read other people's spaces.
  isAdmin: integer({ mode: "boolean" }).notNull().default(false),

  kdfSalt: text().notNull(),
  kdfMemory: integer().notNull(),
  kdfIterations: integer().notNull(),
  kdfParallelism: integer().notNull(),
  authHash: text().notNull(),
  wrappedAccountKey: text().notNull(),

  recoveryAuthHash: text().notNull(),
  recoveryWrappedAccountKey: text().notNull(),

  // For sharing. Accounts made before sharing hold an RSA key here until they next unlock.
  publicKey: text().notNull(),
  wrappedPrivateKey: text().notNull(),

  // Goes up when the password changes, which ends every session started before that.
  credentialVersion: integer().notNull().default(1),

  // Encrypted with a server key, because the server has to check the codes.
  totpSecret: text(),
  totpConfirmedAt: timestamp(),
  totpLastStep: integer().notNull().default(0),
  // A new phone that has not yet proved it works.
  pendingTotpSecret: text(),
  pendingTotpExpiresAt: timestamp(),

  // Set when an admin removes someone who left. They cannot sign in, recover or be added anywhere.
  removedAt: timestamp(),

  createdAt: createdAt(),
});

export const sessions = sqliteTable(
  "sessions",
  {
    tokenHash: text().primaryKey(),
    // Independent of the session credential. Used only to identify a row in the device list.
    publicId: text().unique().$defaultFn(() => crypto.randomUUID()),
    device: text(),
    lastSeenAt: timestamp(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    stage: text({
      enum: ["totp_setup", "totp", "recovery_totp", "recovery_reset", "active"],
    }).notNull(),
    credentialVersion: integer().notNull(),
    expiresAt: timestamp().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId), index("sessions_expires_idx").on(t.expiresAt)],
);

/** Each row works once in place of a phone code, then is deleted. */
export const backupCodes = sqliteTable(
  "backup_codes",
  {
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.codeHash] })],
);

/** Someone lost their phone and their backup codes, and asked an admin to let them connect a new phone. */
export const phoneResets = sqliteTable("phone_resets", {
  userId: text()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  // Any change of password or phone makes the request worthless.
  credentialVersion: integer().notNull(),
  codeHash: text().notNull(),
  // What the person reads to the admin. Too short to use in place of the whole code.
  codeStart: text().notNull(),
  approvedBy: text(),
  // When it can be used. Null until an admin approves it.
  readyAt: timestamp(),
  expiresAt: timestamp().notNull(),
  createdAt: createdAt(),
});

/** People whose safety code this user has checked, so their key can be trusted. */
export const contacts = sqliteTable(
  "contacts",
  {
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // No foreign key: spaces this person shared still need their key after they leave.
    contactId: text().notNull(),
    encryptedPublicKey: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.contactId] })],
);

export const invites = sqliteTable("invites", {
  email: text().primaryKey(),
  tokenHash: text().notNull().unique(),
  invitedBy: text()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp().notNull(),
  createdAt: createdAt(),
});

export const rateLimits = sqliteTable("rate_limits", {
  key: text().primaryKey(),
  count: integer().notNull(),
  resetAt: integer().notNull(),
});

export const spaces = sqliteTable("spaces", {
  id: id(),
  encryptedName: text().notNull(),
  // Goes up each time the space key is replaced, such as when a member leaves.
  keyVersion: integer().notNull().default(1),
  // Someone left but still knows the key. Stays on until a manager's browser replaces it.
  needsNewKey: integer({ mode: "boolean" }).notNull().default(false),
  createdBy: text().references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

export const accessRequests = sqliteTable(
  "access_requests",
  {
    id: id(),
    spaceId: text().notNull().references(() => spaces.id, { onDelete: "cascade" }),
    userId: text().notNull().references(() => users.id, { onDelete: "cascade" }),
    role: text({ enum: ["view", "edit"] }).notNull(),
    status: text({ enum: ["pending", "approved", "declined"] }).notNull().default("pending"),
    createdAt: createdAt(),
  },
  t => [
    uniqueIndex("access_requests_space_user").on(t.spaceId, t.userId),
    index("access_requests_user").on(t.userId),
  ],
);

export const spaceMembers = sqliteTable(
  "space_members",
  {
    spaceId: text()
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text({ enum: ["view", "edit", "manage"] }).notNull(),
    expiresAt: timestamp(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.spaceId, t.userId] }),
    index("space_members_user_idx").on(t.userId),
  ],
);

export const spaceKeys = sqliteTable(
  "space_keys",
  {
    spaceId: text()
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    keyVersion: integer().notNull(),
    // Null: encrypted with the user's own account key. Otherwise: with the key that only the user
    // and this sender can work out. No foreign key: the space must outlive the sender's account.
    senderId: text(),
    wrappedKey: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.spaceId, t.userId, t.keyVersion] })],
);

export const items = sqliteTable(
  "items",
  {
    id: id(),
    spaceId: text()
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    keyVersion: integer().notNull(),
    // Name, username, password, website, notes and 2FA secret, as one encrypted value.
    encryptedData: text().notNull(),
    createdBy: text().references(() => users.id, { onDelete: "set null" }),
    updatedBy: text().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: createdAt(),
    trashedAt: timestamp(),
  },
  (t) => [index("items_space_idx").on(t.spaceId)],
);

export const shareLinks = sqliteTable(
  "share_links",
  {
    id: id(),
    itemId: text()
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    createdBy: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // The key is only in the link's #fragment, which browsers do not send to servers.
    ciphertext: text().notNull(),
    recipientEmail: text(),
    maxOpens: integer().notNull(),
    openCount: integer().notNull().default(0),
    expiresAt: timestamp().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("share_links_item_idx").on(t.itemId)],
);

// No foreign keys: history has to outlive the things it describes.
export const auditEvents = sqliteTable(
  "audit_events",
  {
    id: id().$defaultFn(() => crypto.randomUUID()),
    actorId: text(),
    spaceId: text(),
    itemId: text(),
    // The person it happened to, such as a new member, or whose private link was opened.
    subjectId: text(),
    action: text().notNull(),
    // "client" events, such as copying a password, are reported by the browser and can be faked.
    source: text({ enum: ["server", "client"] }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_events_actor_idx").on(t.actorId, t.createdAt),
    index("audit_events_space_idx").on(t.spaceId, t.createdAt),
  ],
);
