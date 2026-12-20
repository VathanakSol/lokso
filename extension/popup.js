import vault from "./config.js";
import { fillLogin } from "./fill.mjs";

const status = document.querySelector("p");
const list = document.querySelector("section");
document.querySelector("a").href = vault;
const unlock = "Open and unlock Lokso in this window, then reopen the extension.";
const retry = "The page or vault changed. Reopen the extension to try again.";
let finished = false;
let connection;
const timeout = setTimeout(() => end(unlock), 12000);

function end(message) {
  if (finished) return;
  finished = true;
  clearTimeout(timeout);
  list.replaceChildren();
  status.textContent = message;
  connection?.disconnect();
}

async function start() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab.url?.startsWith("https://")) return end("Open an HTTPS sign-in page to fill a login.");
  const { origin } = new URL(tab.url);
  if (origin === vault) return end("Open the website you want to sign in to.");
  document.querySelector("h1").textContent = new URL(origin).host;
  const [page] = await chrome.scripting.executeScript({
    target: { tabId: tab.id }, func: fillLogin, args: [origin, null],
  });
  if (!page?.result) return end("No supported login form here. Look for a single password field in a same-site POST form.");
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
    port.onDisconnect.addListener(() => end(retry));
    let requested = false;
    port.onMessage.addListener(message => {
      if (finished) return;
      clearTimeout(timeout);
      if (requested && typeof message.password === "string") {
        chrome.scripting.executeScript({
          target: { tabId: tab.id, documentIds: [page.documentId] },
          func: fillLogin, args: [origin, message],
        }).then(([result]) => end(result?.result ? "Login filled. Review it before signing in." : retry),
          () => end(retry));
        return;
      }
      if (!message.choices?.length) return end("No saved logins match this exact site.");
      status.textContent = "Choose a login to fill";
      for (const item of message.choices) {
        const button = document.createElement("button");
        button.textContent = item.name;
        const detail = document.createElement("small");
        detail.textContent = item.username;
        button.append(detail);
        button.onclick = () => {
          requested = true;
          list.replaceChildren();
          status.textContent = "Checking access…";
          setTimeout(() => end(retry), 12000);
          port.postMessage({ origin, id: item.id });
        };
        list.append(button);
      }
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
