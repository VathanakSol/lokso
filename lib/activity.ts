// What can appear in the activity log, shared by the server and the Security screen.

/** Null means everything. */
export const ACTIVITY_KINDS = {
  everything: null,
  copied: ["password_copied", "code_copied", "key_copied"],
  viewed: ["password_viewed", "key_viewed", "link_opened"],
  changed: [
    "item_created",
    "items_imported",
    "item_updated",
    "item_moved_out",
    "item_moved_in",
    "change_checked",
    "change_unchecked",
    "item_trashed",
    "item_restored",
    "item_deleted",
    "backup_authorized",
    "backup_restored",
    "space_created",
    "space_deleted",
    "space_key_replaced",
    "member_added",
    "member_removed",
    "member_left",
    "role_changed",
    "link_created",
    "link_cancelled",
    "person_invited",
    "person_removed",
    "person_restored",
  ],
  signIns: [
    "signed_in",
    "session_revoked",
    "sign_in_failed",
    "sign_in_unfinished",
    "two_step_failed",
    "confirm_failed",
    "recovery_failed",
    "account_created",
    "account_recovered",
    "backup_code_used",
    "backup_codes_renewed",
    "phone_changed",
    "phone_reset_asked",
    "phone_reset_approved",
    "phone_reset_declined",
    "phone_reset_stopped",
    "phone_reset_used",
    "password_changed",
  ],
};
export type ActivityKind = keyof typeof ACTIVITY_KINDS;

type Names = {
  /** Null for things done by someone unknown, such as opening a private link. */
  actor: string | null;
  isMe: boolean;
  subject: string;
  item: string;
  space: string;
};

/** Attempts that failed. The account they were aimed at is stored as the actor. */
const FAILED: Record<string, string> = {
  sign_in_failed: "with a wrong password",
  two_step_failed: "with a wrong code",
  recovery_failed: "with a wrong recovery key",
  confirm_failed: "with a wrong master password on a signed-in device",
};
export const FAILED_ACTIONS = Object.keys(FAILED);
export const isWarning = (action: string) => action in FAILED || action === "sign_in_unfinished";

/** One event as a sentence: who, then what. */
export function describe(action: string, { actor, isMe, subject, item, space }: Names) {
  if (isWarning(action)) {
    const target = isMe ? "you" : (actor ?? "someone who left");
    if (action === "sign_in_unfinished") {
      return { who: "Someone", what: `passed the first step of signing in as ${target}, but not the rest` };
    }
    return { who: "Someone", what: `tried to get in as ${target} ${FAILED[action]} (blocked)` };
  }
  const whose = isMe ? "your" : "their";
  const sentences: Record<string, string> = {
    password_copied: `copied the password for ${item}`,
    password_viewed: `looked at the password for ${item}`,
    code_copied: `copied the login code for ${item}`,
    key_copied: `copied the SSH key or passphrase for ${item}`,
    key_viewed: `looked at the SSH key or passphrase for ${item}`,
    item_created: `added ${item}`,
    items_imported: `imported passwords into ${space}`,
    item_updated: `changed ${item}`,
    item_moved_out: `moved ${item} out of ${space}`,
    item_moved_in: `moved ${item} into ${space}`,
    change_checked: `marked ${item} as changed after ${subject} left`,
    change_unchecked: `put ${item} back on the list to change after ${subject} left`,
    item_trashed: `moved a password from ${space} to Trash`,
    item_restored: `restored ${item} to ${space}`,
    item_deleted: `deleted a password from ${space}`,
    backup_authorized: `requested an encrypted backup of ${space}`,
    backup_restored: `restored a backup into ${space}`,
    space_created: `made the space ${space}`,
    space_deleted: "deleted a space and everything in it",
    space_key_replaced: `put a new lock on ${space}`,
    member_added: `gave ${subject} access to ${space}`,
    member_removed: `removed ${subject} from ${space}`,
    member_left: `left ${space}`,
    role_changed: `changed what ${subject} can do in ${space}`,
    link_created: `made a private link to ${item}`,
    link_cancelled: `cancelled a private link to ${item}`,
    link_opened: `opened ${item} with a private link`,
    person_invited: "invited someone to the team",
    person_removed: `removed ${subject} from the team`,
    person_restored: `let ${subject} back into the team`,
    signed_in: "signed in",
    session_revoked: "signed out other sessions",
    account_created: "joined",
    account_recovered: `got back in with ${whose} recovery key`,
    backup_code_used: "used a backup code",
    backup_codes_renewed: "made new backup codes",
    phone_changed: "connected a new phone",
    phone_reset_asked: "asked an admin to replace a lost phone",
    phone_reset_approved: `approved a new phone for ${subject}`,
    phone_reset_declined: `declined a new phone for ${subject}`,
    phone_reset_stopped: `used a working code, which stopped the request to replace ${whose} phone`,
    phone_reset_used: "connected a new phone with a reset code",
    password_changed: `changed ${whose} master password`,
  };
  return {
    who: isMe ? "You" : (actor ?? "Someone"),
    what: sentences[action] ?? "did something",
  };
}

/**
 * A CSV cell. Text a spreadsheet would run as a formula gets an apostrophe in front, also after
 * characters that some spreadsheets split cells at.
 */
const cell = (text: string) =>
  `"${text.replace(/(^|[;\t\r\n"])(\s*)([=+\-@])/g, "$1$2'$3").replaceAll('"', '""')}"`;

export const toCsv = (rows: string[][]) => rows.map((row) => row.map(cell).join(",")).join("\r\n");
