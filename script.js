const categories = [
  { id: "certificates", label: "Certificates", emptyText: "No certificates added yet." },
  { id: "other", label: "Other documents", emptyText: "No other documents added yet." },
];

const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
const VAULT_KEY = "tabiso-owner-vault";
const FAIL_KEY = "tabiso-owner-fails";
const ROUNDS = 600000;
const MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED = ["pdf", "doc", "docx", "jpg", "jpeg", "png", "webp", "gif"];
const SAVED_MSG = "Saved. Everyone will see it in about a minute.";

const $ = (id) => document.getElementById(id);
const extOf = (name) => (name.split("?")[0].split(".").pop() || "").toLowerCase();
const stripExt = (name) => name.replace(/\.[^.]+$/, "");
const kindOf = (name) => {
  const e = extOf(name);
  if (e === "pdf") return "pdf";
  if (["jpg", "jpeg", "png", "webp", "gif"].includes(e)) return "image";
  return "other";
};
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 40) || "document";
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const readSaved = (key) => { try { return localStorage.getItem(key); } catch (e) { return null; } };
const save = (key, value) => { try { localStorage.setItem(key, value); return true; } catch (e) { return false; } };
const forget = (key) => { try { localStorage.removeItem(key); } catch (e) {} };
const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const normalizeCat = (id) => (categories.some((c) => c.id === id) ? id : "other");
const safeUrl = (u) => { try { const p = new URL(u); return p.protocol === "http:" || p.protocol === "https:"; } catch (e) { return false; } };
const safePath = (p) => typeof p === "string" && p !== "" && !/^[a-z][a-z0-9+.-]*:/i.test(p) && !p.startsWith("//");

const clip = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const cleanList = (v) => (Array.isArray(v) ? v.map((x) => clip(String(x), 40)).filter(Boolean).slice(0, 30) : []);

const emptyData = () => ({
  photoRev: 0,
  bgRev: 0,
  about: "",
  studies: { qualification: "", institution: "", current: "" },
  skills: [],
  tools: [],
  contact: { address: "", linkedin: "", github: "" },
  cvId: "",
  docs: [],
  projects: [],
});

let site = emptyData();
let loading = true;
let isOwner = false;
let token = null;
let cfg = null;
let busy = false;
let activeId = categories[0].id;
let editing = null;
let lastFocus = null;
let toastTimer = null;
const local = new Map();

const resolveUrl = (path) => local.get(path) || path;

function normalize(d) {
  const out = emptyData();
  if (!d || typeof d !== "object") return out;
  out.photoRev = Number(d.photoRev) || 0;
  out.bgRev = Number(d.bgRev) || 0;
  out.about = typeof d.about === "string" ? d.about.trim().slice(0, 1500) : "";
  const st = d.studies && typeof d.studies === "object" ? d.studies : {};
  out.studies = { qualification: clip(st.qualification, 120), institution: clip(st.institution, 120), current: clip(st.current, 120) };
  out.skills = cleanList(d.skills);
  out.tools = cleanList(d.tools);
  const ct = d.contact && typeof d.contact === "object" ? d.contact : {};
  out.contact = {
    address: clip(ct.address, 120),
    linkedin: safeUrl(ct.linkedin) ? clip(ct.linkedin, 200) : "",
    github: safeUrl(ct.github) ? clip(ct.github, 200) : "",
  };
  out.cvId = clip(d.cvId, 80);
  if (Array.isArray(d.docs)) {
    out.docs = d.docs
      .filter((x) => x && x.title && safePath(x.file))
      .map((x) => ({
        id: String(x.id || x.file),
        category: normalizeCat(x.category),
        title: String(x.title),
        details: String(x.details || ""),
        file: String(x.file),
        cover: safePath(x.cover) ? String(x.cover) : "",
        added: Number(x.added) || 0,
      }));
  }
  if (Array.isArray(d.projects)) {
    out.projects = d.projects
      .filter((x) => x && x.title && safeUrl(x.link))
      .map((x) => ({
        id: String(x.id || x.link),
        title: String(x.title),
        description: String(x.description || ""),
        link: String(x.link),
        tags: Array.isArray(x.tags) ? x.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8) : [],
        added: Number(x.added) || 0,
      }));
  }
  return out;
}

function toast(msg, ms = 7000) {
  const el = $("toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

function showModal(modal, focusEl) {
  lastFocus = document.activeElement;
  modal.hidden = false;
  document.body.classList.add("modal-open");
  const target = focusEl || modal.querySelector(".modal-close");
  if (target) target.focus();
}
function hideModal(modal) {
  modal.hidden = true;
  if (modal.id === "preview-modal") $("preview-body").innerHTML = "";
  document.body.classList.toggle("modal-open", !!document.querySelector(".modal:not([hidden])"));
  if (lastFocus && lastFocus.isConnected) lastFocus.focus();
}
document.addEventListener("click", (e) => {
  const closer = e.target.closest("[data-close]");
  if (closer) hideModal(closer.closest(".modal"));
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const open = Array.from(document.querySelectorAll(".modal:not([hidden])")).pop();
  if (open) hideModal(open);
});

document.querySelectorAll('a[href="#top"]').forEach((a) => {
  a.addEventListener("click", (e) => {
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  });
});

const toggle = document.querySelector(".nav-toggle");
const nav = $("nav");
toggle.addEventListener("click", () => {
  const open = nav.classList.toggle("open");
  toggle.setAttribute("aria-expanded", open);
  toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
});
nav.addEventListener("click", (e) => {
  if (e.target.tagName === "A") {
    nav.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
  }
});
$("year").textContent = new Date().getFullYear();

const enc = new TextEncoder();
function bytesToB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function blobToB64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.readAsDataURL(blob);
  });
}

async function deriveKey(password, salt, rounds) {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}
async function sealToken(secret, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ROUNDS);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(secret));
  return { rounds: ROUNDS, salt: bytesToB64(salt), iv: bytesToB64(iv), data: bytesToB64(new Uint8Array(data)) };
}
async function openToken(vault, password) {
  const key = await deriveKey(password, fromB64(vault.salt), vault.rounds);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(vault.iv) }, key, fromB64(vault.data));
  return new TextDecoder().decode(plain);
}
function readVault() {
  try { return JSON.parse(readSaved(VAULT_KEY)); } catch (e) { return null; }
}

function readFails() {
  try { return JSON.parse(readSaved(FAIL_KEY)) || { count: 0, until: 0 }; } catch (e) { return { count: 0, until: 0 }; }
}
const waitSeconds = () => Math.max(0, Math.ceil((readFails().until - Date.now()) / 1000));
function registerFail() {
  const f = readFails();
  f.count += 1;
  if (f.count % 5 === 0) f.until = Date.now() + 60000;
  save(FAIL_KEY, JSON.stringify(f));
}

function guessRepo() {
  const host = location.hostname;
  if (!host.endsWith(".github.io")) return "";
  const user = host.split(".")[0];
  const first = location.pathname.split("/").filter(Boolean)[0];
  const repo = first && !first.includes(".") ? first : `${user}.github.io`;
  return `${user}/${repo}`;
}

class GhError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function gh(method, path, body) {
  if (!token || !cfg) throw new GhError(401, "Please log in first.");
  const url = `https://api.github.com/repos/${cfg.repo}` + (path ? "/" + path : "");
  const headers = {
    Authorization: "Bearer " + token,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (body) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    throw new GhError(0, "Could not reach GitHub. Check your connection and try again.");
  }
  let json = null;
  try { json = await res.json(); } catch (e) {}
  if (!res.ok) throw new GhError(res.status, (json && json.message) || "GitHub error " + res.status);
  return json;
}

function explain(err) {
  if (err.status === 401) return "GitHub rejected the token. It may have expired. Disconnect this device and connect again.";
  if (err.status === 403) return "GitHub says this token cannot write to the repository, or you hit a limit. Try again in a minute.";
  if (err.status === 404) return "Repository or branch not found. Check the names and that the token can access this repository.";
  if (err.status === 409 || err.status === 422) return "The repository changed while saving. Please try again.";
  return err.message || "Something went wrong. Please try again.";
}

async function getFile(path) {
  try {
    return await gh("GET", `contents/${path}?ref=${encodeURIComponent(cfg.branch)}`);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}
function putFile(path, contentB64, message, sha) {
  const body = { message, content: contentB64, branch: cfg.branch };
  if (sha) body.sha = sha;
  return gh("PUT", `contents/${path}`, body);
}
async function removeFile(path, message) {
  const f = await getFile(path);
  if (f && f.sha) await gh("DELETE", `contents/${path}`, { message, sha: f.sha, branch: cfg.branch });
}
async function removeQuietly(paths, message) {
  for (const p of paths) {
    if (!p) continue;
    try { await removeFile(p, message); } catch (e) {}
  }
}

async function readRemoteData() {
  const f = await getFile("data.json");
  if (!f || typeof f.content !== "string") return { data: emptyData(), sha: undefined };
  let parsed = null;
  try { parsed = JSON.parse(new TextDecoder().decode(fromB64(f.content.replace(/\s/g, "")))); } catch (e) {}
  return { data: normalize(parsed), sha: f.sha };
}

async function updateData(mutate) {
  for (let attempt = 0; ; attempt++) {
    const current = await readRemoteData();
    const next = normalize(mutate(normalize(current.data)));
    try {
      await putFile("data.json", bytesToB64(enc.encode(JSON.stringify(next, null, 2))), "Update portfolio data", current.sha);
      return next;
    } catch (err) {
      if ((err.status === 409 || err.status === 422) && attempt < 2) continue;
      throw err;
    }
  }
}

async function loadPublicData() {
  try {
    const res = await fetch("data.json?t=" + Math.floor(Date.now() / 60000), { cache: "no-store" });
    if (!res.ok) return emptyData();
    return normalize(await res.json());
  } catch (e) {
    return emptyData();
  }
}

const PLUS = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`;

function actionButton(label, onClick, edit, onDark) {
  const btn = document.createElement("button");
  btn.type = "button";
  const style = edit ? (onDark ? "btn-outline-light" : "btn-outline") : "btn-primary";
  btn.className = "btn btn-add " + style;
  btn.innerHTML = (edit ? PENCIL : PLUS) + "<span></span>";
  btn.querySelector("span").textContent = label;
  btn.addEventListener("click", onClick);
  return btn;
}
function renderOwnerActions() {
  const slot = (id) => {
    const el = $(id);
    el.innerHTML = "";
    return el;
  };
  const docs = slot("doc-actions");
  const projects = slot("project-actions");
  const about = slot("about-actions");
  const studies = slot("studies-actions");
  const contact = slot("contact-actions");
  if (!isOwner) return;
  docs.appendChild(actionButton("Add document", () => openDocForm(null)));
  projects.appendChild(actionButton("Add project", () => openProjectForm(null)));
  about.appendChild(actionButton("Edit about", () => openAboutForm(), true));
  studies.appendChild(actionButton("Edit studies", () => openStudiesForm(), true));
  contact.appendChild(actionButton("Edit contact", () => openContactForm(), true, true));
}

function setOwner(on) {
  isOwner = on;
  if (!on) token = null;
  document.body.classList.toggle("owner", on);
  $("owner-dot").hidden = !on;
  renderOwnerActions();
  refresh();
}

const authModal = $("auth-modal");
const authForm = $("auth-form");
let authMode = "login";

function setAuthError(msg) {
  const el = $("auth-error");
  el.textContent = msg || "";
  el.hidden = !msg;
}
function setAuthBusy(on, label) {
  const btn = $("auth-submit");
  btn.disabled = on;
  if (on) btn.textContent = label;
  else btn.textContent = { connect: "Connect and create password", login: "Log in", change: "Save password" }[authMode] || "";
}
function showAuth(mode) {
  authMode = mode;
  const titles = { connect: "Connect your GitHub", login: "Owner login", change: "Change password", menu: "Owner mode" };
  authForm.reset();
  setAuthError("");
  $("menu-msg").textContent = "";
  $("auth-title").textContent = titles[mode];
  authForm.hidden = mode === "menu";
  $("auth-menu").hidden = mode !== "menu";
  const connect = mode === "connect";
  $("auth-repo-wrap").hidden = !connect;
  $("auth-branch-wrap").hidden = !connect;
  $("auth-token-wrap").hidden = !connect;
  $("auth-help").hidden = !connect;
  $("auth-current-wrap").hidden = mode !== "change";
  $("auth-confirm-wrap").hidden = !(connect || mode === "change");
  $("auth-forgot").hidden = mode !== "login";
  $("auth-pass-text").textContent = mode === "change" ? "New password" : connect ? "Choose a password" : "Password";
  $("auth-pass").setAttribute("autocomplete", mode === "login" ? "current-password" : "new-password");
  $("auth-note").textContent = connect || mode === "change"
    ? "Your password (at least 8 characters) encrypts the token, which stays only in this browser."
    : "";
  if (connect) {
    $("auth-repo").value = guessRepo();
    $("auth-branch").value = "main";
  }
  setAuthBusy(false);
}
function focusAuth() {
  if (authMode === "menu") return $("menu-change");
  if (authMode === "connect") return $("auth-repo").value ? $("auth-token") : $("auth-repo");
  return authMode === "change" ? $("auth-current") : $("auth-pass");
}

$("brand-btn").addEventListener("click", () => {
  showAuth(isOwner ? "menu" : readVault() ? "login" : "connect");
  showModal(authModal, focusAuth());
});

async function enterOwnerMode() {
  const remote = await readRemoteData();
  site = remote.data;
  setOwner(true);
}

authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  setAuthError("");
  if (!window.crypto || !crypto.subtle) {
    return setAuthError("Secure login is not available here. Open the site over https.");
  }
  const pass = $("auth-pass").value;

  if (authMode === "login") {
    const wait = waitSeconds();
    if (wait > 0) return setAuthError(`Too many attempts. Try again in ${wait} seconds.`);
    if (!pass) return setAuthError("Enter your password.");
    const vault = readVault();
    setAuthBusy(true, "Checking...");
    try {
      let secret;
      try {
        secret = await openToken(vault, pass);
      } catch (err) {
        registerFail();
        return setAuthError("Wrong password.");
      }
      forget(FAIL_KEY);
      token = secret;
      cfg = { repo: vault.repo, branch: vault.branch };
      try {
        await enterOwnerMode();
      } catch (err) {
        token = null;
        return setAuthError(explain(err));
      }
      hideModal(authModal);
    } finally {
      setAuthBusy(false);
    }
    return;
  }

  if (authMode === "change") {
    const vault = readVault();
    setAuthBusy(true, "Saving...");
    try {
      let secret;
      try {
        secret = await openToken(vault, $("auth-current").value);
      } catch (err) {
        return setAuthError("Your current password is wrong.");
      }
      if (pass.length < 8) return setAuthError("Use at least 8 characters.");
      if (pass !== $("auth-confirm").value) return setAuthError("The two passwords do not match.");
      const sealed = await sealToken(secret, pass);
      if (!save(VAULT_KEY, JSON.stringify(Object.assign({ repo: vault.repo, branch: vault.branch }, sealed)))) {
        return setAuthError("Your browser blocked saving the password.");
      }
      showAuth("menu");
      $("menu-msg").textContent = "Password changed.";
    } finally {
      setAuthBusy(false);
    }
    return;
  }

  const repo = $("auth-repo").value.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/$/, "");
  const branch = $("auth-branch").value.trim() || "main";
  const secret = $("auth-token").value.trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return setAuthError("Enter the repository as your-username/your-repository.");
  if (!secret) return setAuthError("Paste your GitHub access token.");
  if (pass.length < 8) return setAuthError("Use at least 8 characters for the password.");
  if (pass !== $("auth-confirm").value) return setAuthError("The two passwords do not match.");

  setAuthBusy(true, "Checking GitHub...");
  try {
    token = secret;
    cfg = { repo, branch };
    const info = await gh("GET", "");
    if (info && info.permissions && info.permissions.push === false) {
      throw new GhError(403, "This token can only read the repository. It needs Contents: Read and write.");
    }
    await gh("GET", `branches/${encodeURIComponent(branch)}`);
    const sealed = await sealToken(secret, pass);
    if (!save(VAULT_KEY, JSON.stringify(Object.assign({ repo, branch }, sealed)))) {
      throw new Error("Your browser blocked saving the connection.");
    }
    forget(FAIL_KEY);
    await enterOwnerMode();
    hideModal(authModal);
  } catch (err) {
    token = null;
    setAuthError(explain(err));
  } finally {
    setAuthBusy(false);
  }
});

$("auth-forgot").addEventListener("click", () => {
  if (!confirm("Remove the saved connection from this device and connect again with a token?")) return;
  forget(VAULT_KEY);
  showAuth("connect");
  focusAuth().focus();
});
$("menu-change").addEventListener("click", () => {
  showAuth("change");
  focusAuth().focus();
});
$("menu-disconnect").addEventListener("click", () => {
  if (!confirm("Disconnect this device? You will need your token again to edit.")) return;
  forget(VAULT_KEY);
  setOwner(false);
  hideModal(authModal);
});
$("menu-logout").addEventListener("click", () => {
  setOwner(false);
  hideModal(authModal);
});

const heroBg = $("hero-bg");
const photo = $("profile-img");
const initials = $("avatar-initials");

function setPhotoState(hasPhoto) {
  photo.hidden = !hasPhoto;
  initials.hidden = hasPhoto;
}
photo.addEventListener("load", () => setPhotoState(true));
photo.addEventListener("error", () => setPhotoState(false));

function setBackground(url) {
  heroBg.style.setProperty("--bg-url", `url("${url}")`);
  heroBg.classList.add("has-image");
}
function tryBackground(url) {
  const test = new Image();
  test.onload = () => setBackground(url);
  test.src = url;
}
function applySiteImages() {
  photo.src = "images/profile.jpg" + (site.photoRev ? "?v=" + site.photoRev : "");
  tryBackground("images/background.jpg" + (site.bgRev ? "?v=" + site.bgRev : ""));
}

function resizeToBlob(file, maxSize) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const pic = new Image();
    pic.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That file could not be read as an image. Please choose a JPG or PNG."));
    };
    pic.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(pic.width, pic.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(pic.width * scale);
      canvas.height = Math.round(pic.height * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(pic, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not process that image."))), "image/jpeg", 0.85);
    };
    pic.src = url;
  });
}

function handleSiteImage(inputId, maxSize, path, revKey, label, apply) {
  const input = $(inputId);
  input.addEventListener("change", async () => {
    const file = input.files[0];
    input.value = "";
    if (!file || !isOwner || busy) return;
    busy = true;
    toast(`Saving ${label}...`, 0);
    try {
      const blob = await resizeToBlob(file, maxSize);
      const existing = await getFile(path);
      await putFile(path, await blobToB64(blob), `Update ${label}`, existing ? existing.sha : undefined);
      site = await updateData((d) => { d[revKey] = Date.now(); return d; });
      apply(URL.createObjectURL(blob));
      toast(SAVED_MSG);
    } catch (err) {
      toast(explain(err), 9000);
    } finally {
      busy = false;
    }
  });
}
handleSiteImage("photo-input", 700, "images/profile.jpg", "photoRev", "profile photo", (url) => { photo.src = url; });
handleSiteImage("bg-input", 1800, "images/background.jpg", "bgRev", "background", setBackground);

let pdfjsPromise = null;
function loadPdfJs() {
  if (pdfjsPromise) return pdfjsPromise;
  pdfjsPromise = new Promise((resolve, reject) => {
    if (window.pdfjsLib) return resolve(window.pdfjsLib);
    const s = document.createElement("script");
    s.src = PDFJS + "pdf.min.js";
    s.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js";
      resolve(window.pdfjsLib);
    };
    s.onerror = reject;
    document.head.appendChild(s);
  });
  return pdfjsPromise;
}
async function renderPdfCover(url, coverEl) {
  const lib = await loadPdfJs();
  const pdf = await lib.getDocument(url).promise;
  const page = await pdf.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: 420 / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
  canvas.className = "cover-art";
  canvas.setAttribute("aria-hidden", "true");
  coverEl.appendChild(canvas);
}
function addImageCover(src, coverEl, onFail) {
  const img = document.createElement("img");
  img.className = "cover-art";
  img.alt = "";
  img.onload = () => coverEl.appendChild(img);
  img.onerror = onFail || (() => {});
  img.src = src;
}
function addCoverArt(item, coverEl) {
  const auto = () => {
    if (item.kind === "image") addImageCover(item.url, coverEl);
    else if (item.kind === "pdf") renderPdfCover(item.url, coverEl).catch(() => {});
  };
  if (item.coverUrl) addImageCover(item.coverUrl, coverEl, auto);
  else auto();
}

const readModal = $("read-modal");

function openReadMore(title, text) {
  $("read-title").textContent = title;
  $("read-text").textContent = text;
  showModal(readModal);
}

function clampBlock(text, title, cls) {
  const wrap = document.createElement("div");
  wrap.className = "clamp-wrap";
  if (!text) return wrap;
  const p = document.createElement("p");
  p.className = "clamp-text " + cls;
  p.dataset.clamp = "1";
  p.textContent = text;
  const more = document.createElement("button");
  more.type = "button";
  more.className = "more-btn";
  more.textContent = "More";
  more.hidden = true;
  more.setAttribute("aria-label", "Read more about " + title);
  more.addEventListener("click", () => openReadMore(title, text));
  wrap.append(p, more);
  return wrap;
}

function updateClamps() {
  document.querySelectorAll("[data-clamp]").forEach((el) => {
    const more = el.parentElement.querySelector(".more-btn");
    if (!more) return;
    const clamped = el.clientHeight > 0 ? el.scrollHeight > el.clientHeight + 1 : el.textContent.length > 100;
    more.hidden = !clamped;
  });
}
let clampTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(clampTimer);
  clampTimer = setTimeout(updateClamps, 120);
});

const tabsEl = $("tabs");
const panel = $("doc-panel");

function itemsFor(catId) {
  return site.docs
    .filter((d) => d.category === catId)
    .map((d) => ({
      id: d.id,
      title: d.title,
      details: d.details,
      url: resolveUrl(d.file),
      kind: kindOf(d.file),
      ext: extOf(d.file),
      coverUrl: d.cover ? resolveUrl(d.cover) : "",
    }));
}

function renderTabs() {
  tabsEl.innerHTML = "";
  categories.forEach((cat) => {
    const btn = document.createElement("button");
    btn.className = "tab";
    btn.type = "button";
    btn.id = "tab-" + cat.id;
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", cat.id === activeId);
    btn.setAttribute("aria-controls", "doc-panel");
    btn.dataset.id = cat.id;
    btn.textContent = cat.label;
    const count = document.createElement("span");
    count.className = "count";
    count.textContent = loading ? "" : itemsFor(cat.id).length;
    btn.appendChild(count);
    tabsEl.appendChild(btn);
  });
}

const EYE = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
const PENCIL = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>`;

function buildBook(item, cat, index) {
  const book = document.createElement("article");
  book.className = "book";

  const canPreview = item.kind !== "other";
  const cover = document.createElement(canPreview ? "button" : "div");
  cover.className = "cover";
  if (canPreview) {
    cover.type = "button";
    cover.dataset.index = index;
    cover.setAttribute("aria-label", "Preview " + item.title);
  }
  cover.innerHTML = `
    <div class="cover-fallback" aria-hidden="true">
      <span class="cover-cat"></span>
      <span class="cover-title"></span>
      <span class="cover-type"></span>
    </div>`;
  cover.querySelector(".cover-cat").textContent = cat.label;
  cover.querySelector(".cover-title").textContent = item.title;
  cover.querySelector(".cover-type").textContent = (item.ext || "file").toUpperCase();
  book.appendChild(cover);

  if (isOwner) {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "cover-edit";
    edit.dataset.edit = item.id;
    edit.title = "Edit";
    edit.setAttribute("aria-label", "Edit " + item.title);
    edit.innerHTML = PENCIL;
    book.appendChild(edit);
  }

  const h3 = document.createElement("h3");
  h3.textContent = item.title;
  book.append(h3, clampBlock(item.details, item.title, "meta"));

  const actions = document.createElement("div");
  actions.className = "book-actions";
  const dl = document.createElement("a");
  dl.className = "btn btn-primary";
  dl.textContent = "Download";
  dl.href = item.url;
  dl.setAttribute("download", slug(item.title) + (item.ext ? "." + item.ext : ""));
  actions.appendChild(dl);
  if (canPreview) {
    const eye = document.createElement("button");
    eye.type = "button";
    eye.className = "icon-btn";
    eye.dataset.index = index;
    eye.title = "Preview";
    eye.setAttribute("aria-label", "Preview " + item.title);
    eye.innerHTML = EYE;
    actions.appendChild(eye);
  }
  book.appendChild(actions);

  addCoverArt(item, cover);
  return book;
}

function renderPanel() {
  const cat = categories.find((c) => c.id === activeId);
  panel.setAttribute("aria-labelledby", "tab-" + cat.id);
  panel.innerHTML = "";

  if (loading) {
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent = "Loading documents...";
    panel.appendChild(p);
    return;
  }
  const items = itemsFor(cat.id);
  if (!items.length) {
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent = cat.emptyText + (isOwner ? " Use the Add document button to add one." : "");
    panel.appendChild(p);
    return;
  }
  const grid = document.createElement("div");
  grid.className = "book-grid";
  items.forEach((item, i) => grid.appendChild(buildBook(item, cat, i)));
  panel.appendChild(grid);
}

function refresh() {
  renderContent();
  renderTabs();
  renderPanel();
  renderProjects();
  requestAnimationFrame(updateClamps);
}

function selectTab(id) {
  activeId = id;
  refresh();
  $("tab-" + id).focus();
}
tabsEl.addEventListener("click", (e) => {
  const btn = e.target.closest(".tab");
  if (btn) selectTab(btn.dataset.id);
});
tabsEl.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
  const ids = categories.map((c) => c.id);
  const step = e.key === "ArrowRight" ? 1 : -1;
  selectTab(ids[(ids.indexOf(activeId) + step + ids.length) % ids.length]);
});

panel.addEventListener("click", (e) => {
  const edit = e.target.closest("[data-edit]");
  if (edit) {
    const doc = site.docs.find((d) => d.id === edit.dataset.edit);
    if (doc) openDocForm(doc);
    return;
  }
  const trigger = e.target.closest("[data-index]");
  if (trigger) openPreview(itemsFor(activeId)[Number(trigger.dataset.index)]);
});

const previewModal = $("preview-modal");
const previewBody = $("preview-body");

function openPreview(item) {
  if (!item) return;
  $("preview-title").textContent = item.title;
  $("preview-meta").textContent = item.details;
  previewBody.innerHTML = "";

  if (item.kind === "pdf") {
    const frame = document.createElement("iframe");
    frame.title = "Preview of " + item.title;
    frame.src = item.url + "#view=FitH";
    previewBody.appendChild(frame);
    const note = document.createElement("p");
    note.className = "modal-note";
    note.textContent = "Preview not showing on your device? Use Open in new tab or Download.";
    previewBody.appendChild(note);
  } else {
    const pic = document.createElement("img");
    pic.src = item.url;
    pic.alt = item.title;
    previewBody.appendChild(pic);
  }
  $("preview-open").href = item.url;
  const dl = $("preview-download");
  dl.href = item.url;
  dl.setAttribute("download", slug(item.title) + (item.ext ? "." + item.ext : ""));
  showModal(previewModal);
}

const docModal = $("doc-modal");
const docForm = $("doc-form");
const docCat = $("doc-cat");
const docFile = $("doc-file");
const docName = $("doc-name");
const docDetails = $("doc-details");
const docCover = $("doc-cover");

categories.forEach((c) => {
  const opt = document.createElement("option");
  opt.value = c.id;
  opt.textContent = c.label;
  docCat.appendChild(opt);
});

function setDocError(msg) {
  const el = $("doc-error");
  el.textContent = msg || "";
  el.hidden = !msg;
}
function setDocBusy(on) {
  $("doc-submit").disabled = on;
  $("doc-delete").disabled = on;
  $("doc-submit").textContent = on ? "Saving..." : editing ? "Save changes" : "Add document";
}

function openDocForm(doc) {
  if (!isOwner) return;
  editing = doc || null;
  docForm.reset();
  setDocError("");
  setDocBusy(false);
  docCat.value = doc ? doc.category : activeId;
  $("doc-heading").textContent = doc ? "Edit document" : "Add a document";
  $("doc-file-text").textContent = doc ? "Replace file (optional)" : "File (PDF, Word or image)";
  $("doc-delete").hidden = !doc;
  $("doc-cover-clear-wrap").hidden = !(doc && doc.cover);
  $("doc-is-cv").checked = !!doc && site.cvId === doc.id;
  if (doc) {
    docName.value = doc.title;
    docDetails.value = doc.details;
  }
  showModal(docModal, doc ? docName : docFile);
}

docFile.addEventListener("change", () => {
  const f = docFile.files[0];
  if (f && !docName.value.trim()) docName.value = stripExt(f.name).replace(/[_-]+/g, " ");
});

function checkFile(file) {
  if (!ALLOWED.includes(extOf(file.name))) return "Please choose a PDF, Word document or image.";
  if (file.size > MAX_BYTES) return "That file is larger than 25 MB.";
  return "";
}

docForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!isOwner || busy) return;
  const file = docFile.files[0];
  const coverFile = docCover.files[0];
  if (!editing && !file) return setDocError("Please choose a file first.");
  if (file && checkFile(file)) return setDocError(checkFile(file));
  if (coverFile && !coverFile.type.startsWith("image/")) return setDocError("The cover must be an image.");

  const fields = {
    category: docCat.value,
    title: docName.value.trim() || (file ? stripExt(file.name) : editing.title),
    details: docDetails.value.trim(),
  };
  const before = editing ? { id: editing.id, file: editing.file, cover: editing.cover } : null;
  const clearCover = !!before && !coverFile && $("doc-cover-clear").checked;
  const makeCv = $("doc-is-cv").checked;

  busy = true;
  setDocBusy(true);
  setDocError("");
  try {
    let newFile = "";
    let newCover = "";
    if (file) {
      newFile = `documents/${fields.category}/${uid()}-${slug(fields.title)}.${extOf(file.name)}`;
      await putFile(newFile, await blobToB64(file), "Add file: " + fields.title);
      local.set(newFile, URL.createObjectURL(file));
    }
    if (coverFile) {
      const blob = await resizeToBlob(coverFile, 800);
      newCover = `documents/covers/${uid()}.jpg`;
      await putFile(newCover, await blobToB64(blob), "Add cover: " + fields.title);
      local.set(newCover, URL.createObjectURL(blob));
    }

    const docId = before ? before.id : uid();
    site = await updateData((d) => {
      if (before) {
        const entry = d.docs.find((x) => x.id === docId);
        if (!entry) throw new Error("This document no longer exists.");
        Object.assign(entry, fields);
        if (newFile) entry.file = newFile;
        if (newCover) entry.cover = newCover;
        else if (clearCover) entry.cover = "";
      } else {
        d.docs.push(Object.assign({ id: docId, file: newFile, cover: newCover, added: Date.now() }, fields));
      }
      if (makeCv) d.cvId = docId;
      else if (d.cvId === docId) d.cvId = "";
      return d;
    });

    if (before) {
      const stale = [];
      if (newFile) stale.push(before.file);
      if (newCover || clearCover) stale.push(before.cover);
      await removeQuietly(stale, "Remove replaced file");
    }
    activeId = fields.category;
    hideModal(docModal);
    refresh();
    toast(SAVED_MSG);
  } catch (err) {
    setDocError(explain(err));
  } finally {
    busy = false;
    setDocBusy(false);
  }
});

$("doc-delete").addEventListener("click", async () => {
  if (!isOwner || !editing || busy) return;
  if (!confirm("Delete this document from your portfolio?")) return;
  const gone = { id: editing.id, file: editing.file, cover: editing.cover };
  busy = true;
  setDocBusy(true);
  try {
    site = await updateData((d) => {
      d.docs = d.docs.filter((x) => x.id !== gone.id);
      if (d.cvId === gone.id) d.cvId = "";
      return d;
    });
    await removeQuietly([gone.file, gone.cover], "Delete document");
    editing = null;
    hideModal(docModal);
    refresh();
    toast("Deleted. It will disappear for everyone in about a minute.");
  } catch (err) {
    setDocError(explain(err));
  } finally {
    busy = false;
    setDocBusy(false);
  }
});

const projectPanel = $("project-panel");
const projectModal = $("project-modal");
const projectForm = $("project-form");
let editingProject = null;

const LINK_ICON = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>`;

function emptyNote(text) {
  const p = document.createElement("p");
  p.className = "empty";
  p.textContent = text;
  return p;
}

function buildProject(p) {
  const card = document.createElement("article");
  card.className = "project";

  if (isOwner) {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "project-edit";
    edit.dataset.editProject = p.id;
    edit.title = "Edit";
    edit.setAttribute("aria-label", "Edit " + p.title);
    edit.innerHTML = PENCIL;
    card.appendChild(edit);
  }

  const h3 = document.createElement("h3");
  h3.textContent = p.title;
  card.appendChild(h3);

  const host = document.createElement("p");
  host.className = "project-host";
  try { host.textContent = new URL(p.link).hostname.replace(/^www\./, ""); } catch (e) { host.textContent = ""; }
  card.appendChild(host);

  if (p.description) card.appendChild(clampBlock(p.description, p.title, "project-desc"));
  if (p.tags.length) {
    const tags = document.createElement("ul");
    tags.className = "project-tags";
    p.tags.forEach((t) => {
      const li = document.createElement("li");
      li.textContent = t;
      tags.appendChild(li);
    });
    card.appendChild(tags);
  }

  const link = document.createElement("a");
  link.className = "btn btn-primary";
  link.href = p.link;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.innerHTML = "View project " + LINK_ICON;
  card.appendChild(link);
  return card;
}

function renderProjects() {
  projectPanel.innerHTML = "";
  if (loading) return projectPanel.appendChild(emptyNote("Loading projects..."));
  if (!site.projects.length) {
    return projectPanel.appendChild(
      emptyNote("My projects will appear here when I add them." + (isOwner ? " Use the Add project button to add one." : ""))
    );
  }
  const grid = document.createElement("div");
  grid.className = "project-grid";
  site.projects.forEach((p) => grid.appendChild(buildProject(p)));
  projectPanel.appendChild(grid);
}

function setProjectError(msg) {
  const el = $("project-error");
  el.textContent = msg || "";
  el.hidden = !msg;
}
function setProjectBusy(on) {
  $("project-submit").disabled = on;
  $("project-delete").disabled = on;
  $("project-submit").textContent = on ? "Saving..." : editingProject ? "Save changes" : "Add project";
}

function openProjectForm(project) {
  if (!isOwner) return;
  editingProject = project || null;
  projectForm.reset();
  setProjectError("");
  setProjectBusy(false);
  $("project-heading").textContent = project ? "Edit project" : "Add a project";
  $("project-delete").hidden = !project;
  if (project) {
    $("project-name").value = project.title;
    $("project-link").value = project.link;
    $("project-desc").value = project.description;
    $("project-tags").value = project.tags.join(", ");
  }
  showModal(projectModal, $("project-name"));
}

projectPanel.addEventListener("click", (e) => {
  const edit = e.target.closest("[data-edit-project]");
  if (!edit) return;
  const project = site.projects.find((p) => p.id === edit.dataset.editProject);
  if (project) openProjectForm(project);
});

projectForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!isOwner || busy) return;
  const title = $("project-name").value.trim();
  let link = $("project-link").value.trim();
  if (!title) return setProjectError("Please enter a project name.");
  if (link && !/^[a-z][a-z0-9+.-]*:/i.test(link)) link = "https://" + link;
  if (!safeUrl(link)) return setProjectError("Enter a valid link, like https://github.com/your-name/your-project.");

  const fields = {
    title,
    link,
    description: $("project-desc").value.trim(),
    tags: $("project-tags").value.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 8),
  };
  const id = editingProject ? editingProject.id : uid();
  const isEdit = !!editingProject;

  busy = true;
  setProjectBusy(true);
  setProjectError("");
  try {
    site = await updateData((d) => {
      if (isEdit) {
        const entry = d.projects.find((x) => x.id === id);
        if (!entry) throw new Error("This project no longer exists.");
        Object.assign(entry, fields);
      } else {
        d.projects.push(Object.assign({ id, added: Date.now() }, fields));
      }
      return d;
    });
    hideModal(projectModal);
    refresh();
    toast(SAVED_MSG);
  } catch (err) {
    setProjectError(explain(err));
  } finally {
    busy = false;
    setProjectBusy(false);
  }
});

$("project-delete").addEventListener("click", async () => {
  if (!isOwner || !editingProject || busy) return;
  if (!confirm("Delete this project from your portfolio?")) return;
  const id = editingProject.id;
  busy = true;
  setProjectBusy(true);
  try {
    site = await updateData((d) => {
      d.projects = d.projects.filter((x) => x.id !== id);
      return d;
    });
    editingProject = null;
    hideModal(projectModal);
    refresh();
    toast("Deleted. It will disappear for everyone in about a minute.");
  } catch (err) {
    setProjectError(explain(err));
  } finally {
    busy = false;
    setProjectBusy(false);
  }
});

const DEFAULTS = {
  aboutHtml: $("about-text").innerHTML,
  about: Array.from($("about-text").querySelectorAll("p")).map((p) => p.textContent).join("\n\n"),
  qualification: $("fact-qualification").textContent,
  institution: $("fact-institution").textContent,
  current: $("fact-current").textContent,
  address: $("contact-address").textContent,
};

function renderAbout() {
  const box = $("about-text");
  if (!site.about) {
    box.innerHTML = DEFAULTS.aboutHtml;
    return;
  }
  box.innerHTML = "";
  site.about.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean).forEach((t) => {
    const p = document.createElement("p");
    p.textContent = t;
    box.appendChild(p);
  });
}

function renderSkills() {
  const facts = $("facts");
  facts.querySelectorAll(".fact-list").forEach((row) => row.remove());
  const groups = [["Skills", site.skills], ["Tools", site.tools]].filter((g) => g[1].length);
  groups.forEach(([label, list]) => {
    const row = document.createElement("div");
    row.className = "fact-list";
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    const ul = document.createElement("ul");
    ul.className = "fact-items";
    list.forEach((name) => {
      const li = document.createElement("li");
      li.textContent = name;
      ul.appendChild(li);
    });
    dd.appendChild(ul);
    row.append(dt, dd);
    facts.appendChild(row);
  });
  $("skill-note").hidden = !(isOwner && !groups.length);
}

function renderContent() {
  renderAbout();
  $("fact-qualification").textContent = site.studies.qualification || DEFAULTS.qualification;
  $("fact-institution").textContent = site.studies.institution || DEFAULTS.institution;
  $("fact-current").textContent = site.studies.current || DEFAULTS.current;
  renderSkills();
  renderContact();
}

function shortLink(url) {
  try {
    const u = new URL(url);
    return (u.hostname.replace(/^www\./, "") + u.pathname).replace(/\/$/, "");
  } catch (e) {
    return url;
  }
}

function renderContact() {
  $("contact-address").textContent = site.contact.address || DEFAULTS.address;
  [["linkedin", site.contact.linkedin], ["github", site.contact.github]].forEach(([key, url]) => {
    const card = $("contact-" + key);
    card.hidden = !url;
    if (url) {
      card.href = url;
      card.querySelector(".value").textContent = shortLink(url);
    }
  });
  const cv = site.cvId && site.docs.find((d) => d.id === site.cvId);
  const btn = $("cv-btn");
  btn.hidden = !cv;
  if (cv) {
    btn.href = resolveUrl(cv.file);
    btn.setAttribute("download", slug(cv.title) + "." + extOf(cv.file));
  }
}

function parseList(raw) {
  const seen = new Set();
  const out = [];
  raw.split(/[,\n]/).forEach((part) => {
    const t = part.trim().slice(0, 40);
    const key = t.toLowerCase();
    if (t && !seen.has(key)) {
      seen.add(key);
      out.push(t);
    }
  });
  return out.slice(0, 30);
}

function formUi(modal, errorId, submitId, idleLabel) {
  return {
    modal,
    error(msg) {
      const el = $(errorId);
      el.textContent = msg || "";
      el.hidden = !msg;
    },
    busy(on) {
      const btn = $(submitId);
      btn.disabled = on;
      btn.textContent = on ? "Saving..." : idleLabel;
    },
  };
}

async function saveOwnerEdit(mutate, ui) {
  if (!isOwner || busy) return;
  busy = true;
  ui.busy(true);
  ui.error("");
  try {
    site = await updateData(mutate);
    hideModal(ui.modal);
    refresh();
    toast(SAVED_MSG);
  } catch (err) {
    ui.error(explain(err));
  } finally {
    busy = false;
    ui.busy(false);
  }
}

const aboutForm = $("about-form");
const studiesForm = $("studies-form");
const aboutUi = formUi($("about-modal"), "about-error", "about-submit", "Save");
const studiesUi = formUi($("studies-modal"), "studies-error", "studies-submit", "Save");
const keepIfChanged = (value, fallback) => (value === fallback ? "" : value);

function openAboutForm() {
  if (!isOwner) return;
  aboutForm.reset();
  aboutUi.error("");
  aboutUi.busy(false);
  $("about-input").value = site.about || DEFAULTS.about;
  showModal(aboutUi.modal, $("about-input"));
}
aboutForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("about-input").value.trim();
  saveOwnerEdit((d) => {
    d.about = keepIfChanged(text, DEFAULTS.about);
    return d;
  }, aboutUi);
});

function openStudiesForm() {
  if (!isOwner) return;
  studiesForm.reset();
  studiesUi.error("");
  studiesUi.busy(false);
  $("studies-qualification").value = site.studies.qualification || DEFAULTS.qualification;
  $("studies-institution").value = site.studies.institution || DEFAULTS.institution;
  $("studies-current").value = site.studies.current || DEFAULTS.current;
  $("studies-skills").value = site.skills.join(", ");
  $("studies-tools").value = site.tools.join(", ");
  showModal(studiesUi.modal, $("studies-current"));
}
studiesForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const studies = {
    qualification: keepIfChanged($("studies-qualification").value.trim(), DEFAULTS.qualification),
    institution: keepIfChanged($("studies-institution").value.trim(), DEFAULTS.institution),
    current: keepIfChanged($("studies-current").value.trim(), DEFAULTS.current),
  };
  const skills = parseList($("studies-skills").value);
  const tools = parseList($("studies-tools").value);
  saveOwnerEdit((d) => {
    d.studies = studies;
    d.skills = skills;
    d.tools = tools;
    return d;
  }, studiesUi);
});

const contactForm = $("contact-form");
const contactUi = formUi($("contact-modal"), "contact-error", "contact-submit", "Save");

function cleanLink(raw) {
  let v = raw.trim();
  if (!v) return "";
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = "https://" + v;
  return safeUrl(v) ? v : null;
}

function openContactForm() {
  if (!isOwner) return;
  contactForm.reset();
  contactUi.error("");
  contactUi.busy(false);
  $("contact-address-input").value = site.contact.address || DEFAULTS.address;
  $("contact-linkedin-input").value = site.contact.linkedin;
  $("contact-github-input").value = site.contact.github;
  showModal(contactUi.modal, $("contact-address-input"));
}
contactForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const linkedin = cleanLink($("contact-linkedin-input").value);
  const github = cleanLink($("contact-github-input").value);
  if (linkedin === null) return contactUi.error("Enter a valid LinkedIn link, like linkedin.com/in/your-name.");
  if (github === null) return contactUi.error("Enter a valid GitHub link, like github.com/your-name.");
  const address = keepIfChanged($("contact-address-input").value.trim(), DEFAULTS.address);
  saveOwnerEdit((d) => {
    d.contact = { address, linkedin, github };
    return d;
  }, contactUi);
});

async function start() {
  refresh();
  site = await loadPublicData();
  loading = false;
  applySiteImages();
  refresh();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(updateClamps);
}
start();