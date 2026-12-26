import vault from "./config.js";
import { fillLogin, readLogin } from "./fill.mjs";

const status = document.querySelector("p");
const list = document.querySelector("section");
document.querySelector("a").href = vault;
const unlock = "Open and unlock Lokso in this window, then reopen the extension.";
const retry = "The page or vault changed. Reopen the extension to try again.";
const unsure = "We couldn’t confirm this was saved. Check in Lokso before you try again.";
let finished = false;
let connection;
// What to say if the vault goes quiet, which depends on what was asked.
let lost = retry;
const timeout = setTimeout(() => end(unlock), 12000);

function end(message) {
  if (finished) return;
  finished = true;
  clearTimeout(timeout);
  list.replaceChildren();
  status.textContent = message;
  connection?.disconnect();
}

function add(parent, tag, text, props = {}) {
  const element = Object.assign(document.createElement(tag), props);
  if (text) element.textContent = text;
  parent.append(element);
  return element;
}

function choice(text, detail, onclick) {
  const button = add(list, "button", text, { type: "button", onclick });
  if (detail) add(button, "small", detail);
}

function saveForm({ spaces, templates, host, username, send }) {
  if (!spaces.length) {
    add(list, "p", "To save this login, first make a space in Lokso that you can add to.");
    return;
  }
  const form = add(list, "form", "", { autocomplete: "off" });
  add(form, "h2", "Save as a new login");
  add(form, "small", username ? `${username}, with the password typed here` : "The password typed here, without a username");
  const name = add(add(form, "label", "Name"), "input", "", { value: host.slice(0, 100), maxLength: 100, required: true });
  const space = add(add(form, "label", "Space"), "select");
  for (const { id, name } of spaces) add(space, "option", name, { value: id });
  add(form, "small", "Everyone in the space can see it.");
  let template = null;
  if (templates.length) {
    template = add(add(form, "label", "Template"), "select");
    add(template, "option", "None", { value: "" });
    for (const { id, label } of templates) add(template, "option", label, { value: id });
    add(form, "small", "Adds its tags and fields. The site, username and password stay as typed.");
  }
  add(form, "button", "Save to Lokso", { type: "submit", className: "main" });
  form.onsubmit = event => {
    event.preventDefault();
    if (!name.value.trim()) return;
    send({ name: name.value.trim(), spaceId: space.value, ...(template?.value && { templateId: template.value }) });
  };
}

async function start() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab.url?.startsWith("https://")) return end("Open an HTTPS sign-in page to fill or save a login.");
  const { origin, host } = new URL(tab.url);
  if (origin === vault) return end("Open the website you want to sign in to.");
  document.querySelector("h1").textContent = host;
  const [page] = await chrome.scripting.executeScript({
    target: { tabId: tab.id }, func: fillLogin, args: [origin, null],
  });
  // Stays in this popup until the person chooses to save it.
  const [read] = !page ? [] : await chrome.scripting.executeScript({
    target: { tabId: tab.id, documentIds: [page.documentId] }, func: readLogin, args: [origin],
  });
  const typed = read?.result;
  if (!page?.result && !typed) {
    return end("No login form we can fill here. To save a login, type it on the page first, then reopen the extension.");
  }
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const sources = tabs.filter(t => t.url?.startsWith(vault + "/"));
  if (!sources.length) return end(unlock);
  const name = crypto.randomUUID();
  chrome.runtime.onConnectExternal.addListener(port => {
    const sender = port.sender;
    if (finished || connection || port.name !== name || sender.frameId !== 0 ||
        sender.origin !== vault || !sources.some(t => t.id === sender.tab?.id)) {
      port.disconnect();
      return;
    }
    connection = port;
    port.onDisconnect.addListener(() => end(lost));
    let requested = null;
    function request(kind, message, text) {
      if (requested) return;
      requested = kind;
      lost = kind === "save" ? unsure : retry;
      list.replaceChildren();
      status.textContent = text;
      setTimeout(() => end(lost), 12000);
      port.postMessage({ origin, ...message });
    }
    port.onMessage.addListener(message => {
      if (finished) return;
      clearTimeout(timeout);
      if (requested === "save") {
        return end(message.saved === "same" ? "This login is already saved."
          : message.saved ? "Saved to Lokso."
          : typeof message.error === "string" ? message.error : unsure);
      }
      if (requested === "fill") {
        if (typeof message.password !== "string") return end(retry);
        chrome.scripting.executeScript({
          target: { tabId: tab.id, documentIds: [page.documentId] },
          func: fillLogin, args: [origin, message],
        }).then(([result]) => end(result?.result ? "Login filled. Review it before signing in." : retry),
          () => end(retry));
        return;
      }
      const choices = message.choices ?? [];
      const fillable = page.result ? choices : [];
      if (!fillable.length && !typed) {
        return end("No saved logins match this exact site. To save one, type it on the page first, then reopen the extension.");
      }
      status.textContent = fillable.length ? "Choose a login to fill" : "Save the login typed on this page";
      for (const item of fillable) {
        choice(item.name, item.username, () => request("fill", { id: item.id }, "Checking access…"));
      }
      if (!typed) return;
      const send = more => request("save", { save: { ...typed, ...more } }, "Saving…");
      const known = choices.filter(item => item.canEdit && (!typed.username || item.username === typed.username));
      if (known.length) add(list, "h2", "Already in Lokso?");
      for (const item of known) {
        choice(`Update ${item.name}`, `Replace its password with the one typed here${item.username ? ` (${item.username})` : ""}`,
          () => send({ id: item.id }));
      }
      const templates = (Array.isArray(message.templates) ? message.templates : [])
        .filter(each => typeof each?.id === "string" && typeof each?.label === "string");
      saveForm({ spaces: message.spaces ?? [], templates, host, username: typed.username, send });
    });
    port.postMessage({ origin });
  });
  await Promise.allSettled(sources.map(source => chrome.scripting.executeScript({
    target: { tabId: source.id },
    func: (expected, name) => {
      if (location.origin === expected) window.dispatchEvent(new CustomEvent("lokso-connect", { detail: name }));
    },
    args: [vault, name],
  })));
}

start().catch(() => end("Cannot access this page. Try a regular website sign-in page."));
