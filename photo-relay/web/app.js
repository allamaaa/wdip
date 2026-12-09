"use strict";

const KEY_URL = "photoRelay.url";
const KEY_TOKEN = "photoRelay.token";

const $ = (id) => document.getElementById(id);
const els = {
  drop: $("drop"),
  picker: $("picker"),
  uploads: $("uploads"),
  empty: $("empty"),
  clear: $("clear"),
  conn: $("conn"),
  dialog: $("settings"),
  form: $("settings-form"),
  url: $("relay-url"),
  token: $("relay-token"),
  testResult: $("test-result"),
};

if (!/Mac|iPhone|iPad/.test(navigator.platform)) $("paste-key").textContent = "Ctrl+V";

// ------------------------------------------------------------ settings

function config() {
  return {
    url: (localStorage.getItem(KEY_URL) || "").replace(/\/+$/, ""),
    token: localStorage.getItem(KEY_TOKEN) || "",
  };
}

function configured() {
  const c = config();
  return Boolean(c.url && c.token);
}

function openSettings() {
  const c = config();
  els.url.value = c.url;
  els.token.value = c.token;
  els.testResult.textContent = "";
  els.dialog.showModal();
}

async function testConnection(url, token) {
  const res = await fetch(`${url.replace(/\/+$/, "")}/pending`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) throw new Error("Token rejected (401)");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  return body.images.length;
}

async function refreshPill() {
  if (!configured()) {
    setPill("Not configured", "bad");
    return;
  }
  try {
    const n = await testConnection(config().url, config().token);
    setPill(n ? `Connected · ${n} waiting for iPad` : "Connected", "ok");
  } catch (e) {
    setPill(e.message.includes("401") ? "Bad token" : "Relay unreachable", "bad");
  }
}

function setPill(text, cls) {
  els.conn.textContent = text;
  els.conn.className = `pill ${cls || ""}`;
}

$("open-settings").addEventListener("click", openSettings);
els.conn.addEventListener("click", openSettings);
$("cancel-settings").addEventListener("click", () => els.dialog.close());

$("test").addEventListener("click", async () => {
  if (!els.url.reportValidity() || !els.token.reportValidity()) return;
  els.testResult.textContent = "Testing…";
  els.testResult.style.color = "";
  try {
    const n = await testConnection(els.url.value.trim(), els.token.value.trim());
    els.testResult.textContent = `✓ Connected. ${n} image(s) waiting for the iPad.`;
    els.testResult.style.color = "var(--ok)";
  } catch (e) {
    els.testResult.textContent = `✗ ${e.message === "Failed to fetch" ? "Couldn't reach the relay (URL or CORS?)" : e.message}`;
    els.testResult.style.color = "var(--bad)";
  }
});

els.form.addEventListener("submit", () => {
  localStorage.setItem(KEY_URL, els.url.value.trim().replace(/\/+$/, ""));
  localStorage.setItem(KEY_TOKEN, els.token.value.trim());
  refreshPill();
});

// ------------------------------------------------------------ input: paste / drop / pick

document.addEventListener("paste", (e) => {
  if (els.dialog.open) return; // let the settings fields paste normally
  const files = [...(e.clipboardData?.items || [])]
    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter(Boolean);
  if (files.length) {
    e.preventDefault();
    sendAll(files);
  }
});

["dragenter", "dragover"].forEach((type) =>
  document.addEventListener(type, (e) => {
    if (![...(e.dataTransfer?.types || [])].includes("Files")) return;
    e.preventDefault();
    els.drop.classList.add("over");
  }),
);
["dragleave", "drop"].forEach((type) =>
  document.addEventListener(type, (e) => {
    if (type === "dragleave" && e.relatedTarget) return;
    els.drop.classList.remove("over");
  }),
);
document.addEventListener("drop", (e) => {
  e.preventDefault();
  sendAll([...(e.dataTransfer?.files || [])]);
});

els.picker.addEventListener("change", () => {
  sendAll([...els.picker.files]);
  els.picker.value = "";
});
els.drop.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    els.picker.click();
  }
});

// ------------------------------------------------------------ upload

function sendAll(files) {
  const images = files.filter((f) => f.type.startsWith("image/"));
  const skipped = files.length - images.length;
  if (skipped) alert(`${skipped} file(s) skipped: not an image.`);
  if (!images.length) return;
  if (!configured()) {
    openSettings();
    return;
  }
  images.forEach((file) => {
    const name = displayName(file);
    send(addRow(file, name), file, name);
  });
}

function addRow(file, filename) {
  const li = document.createElement("li");
  const img = document.createElement("img");
  img.alt = "";
  img.src = URL.createObjectURL(file);
  const text = document.createElement("div");
  const name = document.createElement("div");
  name.className = "name";
  name.textContent = filename;
  const detail = document.createElement("div");
  detail.className = "detail";
  detail.textContent = `${formatBytes(file.size)} · ${file.type}`;
  text.append(name, detail);
  const status = document.createElement("div");
  status.className = "status";
  li.append(img, text, status);
  els.uploads.prepend(li);
  els.empty.hidden = true;
  return { li, status, detail };
}

async function send(row, file, filename) {
  setStatus(row, "sending", "Sending…");
  const { url, token } = config();
  try {
    const res = await fetch(`${url}/upload`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": file.type,
        "X-Filename": encodeURIComponent(filename),
      },
      body: file,
    });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        msg = (await res.json()).error || msg;
      } catch { /* not JSON */ }
      throw new Error(res.status === 401 ? "Bad token" : msg);
    }
    setStatus(row, "sent", "✓ Sent");
    row.li.dataset.done = "1";
    refreshPill();
  } catch (e) {
    const msg = e.message === "Failed to fetch" ? "Relay unreachable" : e.message;
    setStatus(row, "failed", `✗ Failed: ${msg}`, () => send(row, file, filename));
    refreshPill();
  }
  updateClear();
}

function setStatus(row, cls, text, retry) {
  row.status.className = `status ${cls}`;
  row.status.textContent = text;
  delete row.li.dataset.done;
  if (retry) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ghost";
    btn.textContent = "Retry";
    btn.addEventListener("click", retry);
    row.status.append(btn);
  }
}

els.clear.addEventListener("click", () => {
  els.uploads.querySelectorAll("li[data-done]").forEach((li) => {
    URL.revokeObjectURL(li.querySelector("img").src);
    li.remove();
  });
  els.empty.hidden = els.uploads.children.length > 0;
  updateClear();
});

function updateClear() {
  els.clear.hidden = !els.uploads.querySelector("li[data-done]");
}

// Pasted screenshots are all called "image.png"; give them a useful name.
function displayName(file) {
  if (file.name && file.name !== "image.png") return file.name;
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const ext = (file.type.split("/")[1] || "png").replace("jpeg", "jpg");
  return `pasted-${stamp}.${ext}`;
}

function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

refreshPill();
if (!configured()) openSettings();
