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

// Also runs inside the page. Reads what the person typed, only after they clicked Lokso there.
export function readLogin(origin) {
  if (window.top !== window || location.origin !== origin || location.protocol !== "https:") return null;
  const visible = input => !input.disabled && input.getClientRects().length &&
    getComputedStyle(input).visibility === "visible" && !input.closest("[inert]");
  const filled = [...document.querySelectorAll('input[type="password"]')]
    .filter(input => visible(input) && input.value);
  // Sign-up and change forms ask for the new one twice. If it is unclear which one counts, stop.
  const fresh = filled.filter(input => input.autocomplete.includes("new-password"));
  const values = (fresh.length ? fresh : filled).map(input => input.value);
  const repeated = [...new Set(values.filter((value, i) => values.indexOf(value) !== i))];
  const different = new Set(values).size;
  const password = different === 1 ? values[0]
    : !fresh.length && different === 2 && repeated.length === 1 ? repeated[0] : null;
  if (!password || password.length > 4000) return null;
  const { form } = filled.find(input => input.value === password);
  const fields = [...(form ? form.elements : document.querySelectorAll("input"))].filter(el =>
    el instanceof HTMLInputElement && ["email", "text", "tel"].includes(el.type) && visible(el) &&
    el.value.trim() && !el.autocomplete.includes("one-time-code") &&
    // A "show password" button turns a password box into a text box.
    !el.autocomplete.includes("password") && !filled.some(input => input.value === el.value));
  const username = fields.find(el => el.autocomplete.includes("username")) ??
    fields.find(el => el.type === "email") ?? (fields.length === 1 ? fields[0] : null);
  const name = username?.value.trim() ?? "";
  return { username: name.length > 250 ? "" : name, password };
}
