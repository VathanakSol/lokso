# User flows

What a person does in Lokso, screen by screen, and where each step lives in the code.
For how the parts fit together, see [architecture.html](architecture.html).

**Where each step runs:**
- 🖥️ in the browser, where secrets are visible.
- 🗄️ on the server, which sees only encrypted data, ids and roles.

Paths are relative to the repository root.

## Contents

1. [Joining the team](#1-joining-the-team)
2. [Signing in and unlocking](#2-signing-in-and-unlocking)
3. [Finding a password](#3-finding-a-password)
4. [Using a password](#4-using-a-password)
5. [Adding passwords](#5-adding-passwords)
6. [Changing, moving and deleting](#6-changing-moving-and-deleting)
7. [Sharing with the team](#7-sharing-with-the-team)
8. [Sharing with someone outside](#8-sharing-with-someone-outside)
9. [Keeping the account safe](#9-keeping-the-account-safe)
10. [When something goes wrong](#10-when-something-goes-wrong)
11. [Admin tasks](#11-admin-tasks)
12. [Browser extension and CLI](#12-browser-extension-and-cli)

---

## 1. Joining the team

**First person (becomes the admin)**
1. Opens `/sign-up`. No invite is needed for the very first account.
2. 🖥️ Chooses a master password. The browser makes the account key and key pair, and wraps them. The password itself never leaves the browser.
3. Connects a phone authenticator app and saves the recovery key and backup codes.
4. Lands on `/welcome`, then Home.

**Everyone else**
1. An admin creates an invite on the **Account** page (`/account`). With email set up, the invite is emailed and the admin never sees the link. Without email, the admin sends the link themselves.
2. The person opens the link. It's valid for one use, 7 days and one email address. The token sits after `#`, so it stays out of server logs.
3. They finish the same steps as above.

Code: `app/(auth)/sign-up`, `app/(auth)/actions.ts`, `lib/crypto/keys.ts`, `app/(vault)/welcome`.

## 2. Signing in and unlocking

1. Opens `/sign-in` and types the master password.
2. 🖥️ The browser turns it into a sign-in proof. 🗄️ The server checks the proof.
3. Enters the 6-digit code from the phone, or a backup code. The code is sent automatically once all six digits are typed.
4. 🖥️ The vault opens: the account key is unwrapped and items are decrypted in memory.

**Unlocking again later.** The vault locks on reload, with the **Lock** button (all tabs), or after 15 minutes away. To open it again, the person types the master password, or uses a face or fingerprint if they turned that on in this browser.

**New sign-in emails.** A sign-in from a browser not seen before sends a security email.

Code: `app/(auth)/sign-in`, `components/auth/`, `lib/auth/`, `components/vault-provider.tsx`, `lib/device-unlock.ts`.

## 3. Finding a password

| Where | What it shows |
| --- | --- |
| **Home** (`/`) | Search, recently accessed or favorite items, spaces, and the security score |
| **Passwords** (`/passwords`) | Every item the person can see, with filters, tags, and a list or grid view |
| **Quick search** (`Ctrl K`, anywhere) | Jump to any item by name |

Favorites, recently accessed items and the list view are kept only in this browser, encrypted.

Code: `components/vault/home.tsx`, `components/vault/passwords.tsx`, `components/vault/library.tsx`.

## 4. Using a password

On a password's details page (`/items/[id]`):
1. **Reveal** shows the secret, which hides again after 10 seconds or when the page is hidden.
2. **Copy** puts it on the clipboard, which is cleared after 30 seconds unless the person turned that off.
3. A **login code** for 2FA shows when the item has one, with a countdown.
4. **Open website**, the **SSH command** for servers, a **connection string** for databases, and a **QR code** for Wi-Fi.
5. **Access** and **Activity** show who can see it, and who viewed, copied or changed it.

Every reveal and copy is recorded in the activity log.

Code: `components/vault/item-details.tsx`, `components/use-secret-visibility.ts`, `lib/clipboard.ts`.

## 5. Adding passwords

**One at a time: Add a password (`/add`)**
1. **What is it?** Picks a template, or a type: login, server, database, Wi-Fi or API key.
2. **Details.** Fills in the fields. A strong password is generated, and can be changed. Generator settings a site needs, such as "16 characters, no symbols", can be saved by name under **Saved settings** and picked next time. Up to 10, kept only in this browser.
3. **Who can see it?** Picks a space, or makes a new one.
4. 🖥️ The item is encrypted with the space key. 🗄️ The server checks the person has **edit** access, then saves it.

**From an existing item**
- **Duplicate** (edit role and up): a new item in the same space with the same address, username, tags and field names. The password, login code, notes, SSH key and field values are never copied.
- **Save as template** (any role): saves the same shape, without secrets, as a personal template in this browser. It then shows at the top of Add a password. Up to 20 templates.

**Many at once: Import (`/import`)**
1. Chooses a CSV file. 🖥️ It's read only in the browser.
2. Reviews every entry that was left out or changed.
3. Items are saved in batches.

**From a website.** The browser extension can save a login typed on a page. See [section 12](#12-browser-extension-and-cli).

Code: `components/vault/add-password.tsx`, `components/vault/item-fields.tsx`, `components/vault/password-picker.tsx`, `lib/duplicate.ts`, `lib/templates.ts`, `lib/presets.ts`, `lib/import.ts`.

## 6. Changing, moving and deleting

| Action | Who | Notes |
| --- | --- | --- |
| **Edit** | edit and up | The last five passwords are kept as versions. A save is refused if someone else changed the item since it was opened. |
| **Move to another space** | manage in the old space, edit in the new one | Keeps the item id. Deletes its private links. Earlier activity stays with the old space. |
| **Move to Trash / restore** | manage | Can be restored from Trash. |
| **Delete a space** | the space's managers only | Not team admins. Every member is told in their activity log. |

Code: `components/vault/item-details.tsx`, `components/vault/move-item.tsx`, `components/vault/delete-space.tsx`, `app/(vault)/actions.ts`.

## 7. Sharing with the team

On **Shared** (`/shared`, then `/shared/[id]` for one space):
1. A manager adds a teammate and picks a role: view, edit or manage. Access can have an end date, except for managers.
2. 🖥️ The first time, the manager checks the teammate's **safety code**, a code they get from the teammate in person or by phone. This proves the server didn't swap the teammate's key.
3. 🖥️ The space key is sent to the teammate, sealed so only they can open it. If the teammate hasn't checked the manager, the space shows as *pending* until they do.

**Removing someone** ends their access at once. A manager's browser then re-encrypts the whole space with a new key.

**After someone leaves the team**, admins get a list of passwords to change on the Security page. Items tick themselves off when the password is changed.

A space always keeps at least one manager.

Code: `components/vault/shared-spaces.tsx`, `components/vault/space-sharing.tsx`, `components/vault/member-access.tsx`, `components/vault/safety-code.tsx`, `app/(vault)/shared/actions.ts`, `lib/crypto/identity.ts`.

## 8. Sharing with someone outside

**Private links**
1. A manager creates a link to one item, with an expiry date and a limit on how many times it can be opened.
2. 🖥️ The key is after `#` in the link, so the server never has it.
3. The recipient opens `/link` and clicks to reveal it. Each opening counts toward the limit.
4. The maker gets an alert when the link is opened.
5. The link stops working when it expires, runs out of opens, is cancelled, or its maker can no longer manage the space.

Code: `app/link`, `app/(vault)/shared/actions.ts`.

## 9. Keeping the account safe

On **Security** (`/security`):

| Feature | What it does |
| --- | --- |
| **Security score** | Weak, reused and old passwords, worked out in the browser |
| **Leaked password check** | After a click, checks passwords against Have I Been Pwned. The browser sends only 5 characters of each password's hash. |
| **Was this you?** | Alerts for new sign-ins, backup codes used, password or phone changes, and private links opened. Dismissing one only affects this browser. |
| **Activity log** | Sign-ins and changes, with filters and CSV export |
| **Sessions** | Every signed-in browser, and a button to sign out the others |
| **Safety settings** | Auto-lock time and clipboard clearing, kept on this device |
| **Backup reminders** | Reminders to save a backup |

On **Account** (`/account`): change the master password or phone, make new backup codes, and turn on face or fingerprint unlock. Changing the password or phone asks for the master password again and signs out all other browsers.

Code: `components/vault/security.tsx`, `components/vault/security-alerts.tsx`, `lib/alerts.ts`, `lib/password-health.ts`, `lib/leaks.ts`, `components/vault/account.tsx`.

## 10. When something goes wrong

| Problem | What the person does |
| --- | --- |
| **Forgot the master password** | Uses the recovery key on `/recover`, then sets a new password. The vault stays the same. |
| **Lost the phone** | Signs in with a backup code, then connects a new phone on the Account page. |
| **Lost the phone and the backup codes** | On sign-in, asks for a reset. This needs the master password, an admin who compares the first 4 characters of the reset code, and a 24-hour wait. Any working code cancels the request. |
| **An alert they don't recognise** | Follows the advice in the alert: change the master password (signs out other browsers), then change passwords in the vault. |

Code: `app/(auth)/recover`, `components/auth/phone-reset.tsx`, `lib/auth/phone-reset.ts`.

## 11. Admin tasks

The first account is the only admin for now.

| Task | Where |
| --- | --- |
| Invite people | Account page |
| Approve a phone reset | Security page. The admin compares the first 4 characters only. |
| Remove or restore a person | Security page. If the person was a space's only manager, someone who stays takes over. A restored person has to be added to shared spaces again. |
| Passwords to change after someone left | Security page |
| See everyone's sign-ins | Activity log. Admins never see other people's spaces. |

Removing, restoring and inviting people all ask for the master password again.

Code: `components/vault/remove-person.tsx`, `components/vault/phone-resets.tsx`, `components/vault/change-lists.tsx`.

## 12. Browser extension and CLI

**Chrome and Edge extension** (`extension/`; setup is in the repository [README](../README.md))
1. On a sign-in page, the person opens the extension popup.
2. A Lokso tab in the same window must be open and unlocked. The extension holds no keys and stores nothing.
3. The person picks a login for that exact HTTPS site, and the extension fills the form. It never submits the form.
4. It can also save or update a login the person typed on the page, after they click to save. When saving a new one, the person can pick one of their login templates. It adds the template's tags, environment and field names, but the site, username and password are always the ones from the page.

**Developer CLI** (`cli/lokso.mts`): reads a private link from standard input and decrypts it locally. Use it in scripts that need one secret. See the repository [README](../README.md).

Code: `extension/`, `components/extension-bridge.ts`, `lib/extension.ts`, `cli/`, `app/api/v1/links/open`.

---

## Not built yet

These features are not built yet:
- signing in with Google or Microsoft
- sharing with groups
- limiting a private link to one email address
- a second admin
- asking for the password before showing a space's contents
