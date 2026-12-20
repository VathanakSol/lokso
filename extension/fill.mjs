// Chrome serializes this function into the active document's isolated world.
export function fillLogin(origin, login) {
  if (window.top !== window || location.origin !== origin || location.protocol !== "https:") return false;
  const visible = input => !input.disabled && !input.readOnly && input.getClientRects().length &&
    getComputedStyle(input).visibility === "visible" && !input.closest("[inert]");
  const passwords = [...document.querySelectorAll('input[type="password"]')].filter(visible);
  const password = passwords[0];
  if (passwords.length !== 1 || password.autocomplete.includes("new-password")) return false;
  const form = password.form;
  if (!form || form.method !== "post" || new URL(form.action).origin !== origin ||
      form.querySelector("[formaction],[formmethod]")) return false;
  const fields = [...form.elements].filter(el => el instanceof HTMLInputElement &&
    ["email", "text"].includes(el.type) && visible(el) && !el.autocomplete.includes("one-time-code"));
  const username = fields.find(el => el.autocomplete.includes("username") || el.type === "email") ??
    (fields.length === 1 ? fields[0] : null);
  if (!login) return true;
  const set = (field, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value);
    for (const event of ["input", "change"]) field.dispatchEvent(new Event(event, { bubbles: true }));
  };
  if (username && login.username) set(username, login.username);
  if (!password.isConnected || password.type !== "password" || password.form !== form ||
      !visible(password) || form.method !== "post" || new URL(form.action).origin !== origin) return false;
  set(password, login.password);
  return true;
}
