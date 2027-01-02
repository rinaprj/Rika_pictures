// Rina settings (family page) — one app, hash routes, Hebrew + English.
// Families sign in with their family code (picks the tablet). The Nirdi console (#admin) signs in with
// email + password and can open any tablet; requests then carry x-rina-admin + x-rina-tablet.
"use strict";

const SERVER = "https://hpuideedlqxbhfeletyl.supabase.co/functions/v1/";
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const store = {
  get(k) { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
  set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} },
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const icon = (id, extra = "") => `<svg class="i" ${extra}><use href="#${id}"/></svg>`;

// ---------- language ----------
const EN = (() => {
  const q = new URLSearchParams(location.search).get("lang");
  if (q === "en" || q === "he") store.set("rina-lang", q);
  return store.get("rina-lang") === "en";
})();
const T = (he, en) => (EN ? en : he);
document.documentElement.lang = EN ? "en" : "he";
document.documentElement.dir = EN ? "ltr" : "rtl";
document.title = T("רינה · הגדרות", "Rina · Settings");
function setLang(l) { store.set("rina-lang", l); location.reload(); }

// ---------- session ----------
const S = {
  code: store.get("rina-code"),
  name: store.get("rina-name"),
  admin: store.get("nirdi-admin"),
  adminEmail: store.get("nirdi-admin-email"),
  adminRole: store.get("nirdi-admin-role"),
  tablet: store.get("nirdi-tablet"),
  info: null,          // { name, app_version, last_seen, channel, battery }
  data: {},            // cached loads per area
  dirty: null,         // { label, save: async () => void }
};
// Short addresses: family.nirdi.co (families) and console.nirdi.co (Nirdi staff) serve these same files.
// On the old github.io address we forward people there, but only once the new address answers /ping,
// so nothing breaks before Cloudflare is set up. A saved family code travels in the link (#k=…), so
// families stay signed in; staff sign in once more on the console.
const CONSOLE_HOST = location.hostname.startsWith("console.");
if (location.hostname === "rinaprj.github.io") {
  const h0 = (location.hash || "").slice(1).split("?")[0];
  const staff = !!S.admin || ["admin", "tablets", "words", "staff", "requests"].includes(h0);
  const host = staff ? "https://console.nirdi.co" : "https://family.nirdi.co";
  const hash = staff ? "" : /k=/.test(location.hash) ? location.hash : S.code ? "#k=" + encodeURIComponent(S.code) : location.hash;
  fetch(host + "/ping", { cache: "no-store" }).then((r) => (r.ok ? r.text() : "")).then((t) => {
    if (t.trim() === "nirdi-settings-ok" && !S.dirty) location.replace(host + "/" + location.search + hash);
  }).catch(() => {});
}
// Personal link …#k=CODE signs in by itself; the code then stays in this browser.
{ const m = location.hash.match(/k=([^&]+)/); if (m) { S.code = decodeURIComponent(m[1]).trim().toUpperCase(); store.set("rina-code", S.code); S.admin = ""; history.replaceState(null, "", location.pathname + location.search + "#home"); } }
const asAdmin = () => !!(S.admin && S.tablet);

async function call(fn, body) {
  const h = { "content-type": "application/json" };
  if (S.admin) { h["x-rina-admin"] = S.admin; if (S.tablet) h["x-rina-tablet"] = S.tablet; }
  else h["x-rina-family"] = S.code;
  const r = await fetch(SERVER + fn, { method: "POST", headers: h, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (j.error === "admin_login") { signOutAdmin(true); }
    throw new Error(j.error || "http_" + r.status);
  }
  return j;
}
const photosApi = (b) => call("rina-photos", b);
const eventsApi = (b) => call("rina-events", b);
const medsApi = (b) => call("rina-meds", { lang: T("he", "en"), ...b });
// Nirdi console only (staff sign-in): pronunciation list and technical settings.
async function consoleApi(body) {
  const r = await fetch(SERVER + "rina-console", { method: "POST", headers: { "content-type": "application/json", "x-rina-admin": S.admin }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (j.error === "admin_login") signOutAdmin(true); throw new Error(j.error || "http_" + r.status); }
  return j;
}

// ---------- small UI helpers ----------
function toast(text, bad) {
  const d = document.createElement("div");
  d.className = "toast"; if (bad) d.style.background = "#b3261e";
  d.textContent = text; document.body.append(d); setTimeout(() => d.remove(), bad ? 6000 : 2600);
}
const SAVED = () => T("נשמר. הטאבלט יקבל את זה תוך כמה דקות.", "Saved. The tablet gets it within a few minutes.");
const FAILED = () => T("השמירה נכשלה. נסו שוב.", "Saving failed. Try again.");
// Why a save failed, as far as the page knows; the code at the end helps Nirdi find it.
function whyFailed(err) {
  const code = String(err?.message || "");
  if (err instanceof TypeError) return T("השמירה נכשלה: אין חיבור לשרת. בדקו את האינטרנט ונסו שוב.", "Saving failed: can't reach the server. Check the internet and try again.");
  if (code === "wrong_code" || code === "no_code") return T("השמירה נכשלה: קוד המשפחה כבר לא בתוקף. היכנסו שוב.", "Saving failed: the family code is no longer valid. Sign in again.");
  return T("השמירה נכשלה בגלל תקלה אצלנו, ולא בגלל מה שכתבתם. נסו שוב.", "Saving failed because of a problem on our side, not what you typed. Try again.") + (/^[a-z0-9_]{3,40}$/.test(code) ? ` (${code})` : "");
}
function sheet(html, onMount) {
  const host = $("#sheetHost");
  host.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="box">${html}</div></div>`;
  const el = $(".sheet", host);
  el.addEventListener("click", (e) => { if (e.target === el || e.target.closest("[data-close]")) closeSheet(); });
  onMount && onMount($(".box", el));
  setTimeout(() => $("input,select,button", el)?.focus(), 30);
}
function closeSheet() { $("#sheetHost").innerHTML = ""; }
function confirmSheet(title, text, okLabel, danger) {
  return new Promise((res) => {
    sheet(`<h2 style="margin-bottom:8px">${esc(title)}</h2><p style="color:var(--soft);margin:0 0 18px">${esc(text)}</p>
      <div style="display:flex;gap:10px"><button class="btn ${danger ? "coral" : ""}" style="flex:1" id="cOk">${esc(okLabel)}</button><button class="btn quiet" data-close>${T("ביטול", "Cancel")}</button></div>`,
    (b) => { $("#cOk", b).onclick = () => { closeSheet(); res(true); }; $("[data-close]", b).addEventListener("click", () => res(false)); });
  });
}
const toggle = (attrs, on) => `<label class="tg"><input type="checkbox" ${attrs} ${on ? "checked" : ""}><i></i></label>`;
const helpBox = (summary, body) => `<details class="help"><summary>${icon("i-q", 'style="width:18px;height:18px"')}${summary}</summary><div style="margin-top:8px">${body}</div></details>`;
function setDirty(label, save) { S.dirty = save ? { label, save } : null; renderSaveBar(); }
function renderSaveBar() {
  const host = $("#saveHost"); if (!host) return;
  host.innerHTML = S.dirty ? `<div class="savebar"><span>${esc(S.dirty.label || T("יש שינויים שלא נשמרו", "You have unsaved changes"))}</span><button class="btn" id="saveNow">${T("שמירה", "Save")}</button></div>` : "";
  if (S.dirty) $("#saveNow").onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; b.innerHTML = `<span class="spin"></span>`;
    try { await S.dirty.save(); S.dirty = null; renderSaveBar(); toast(SAVED()); }
    catch (err) { b.disabled = false; b.textContent = T("שמירה", "Save"); toast(err.message === "check" ? err.detail : whyFailed(err), true); }
  };
}
window.addEventListener("beforeunload", (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ""; } });

function ago(iso) {
  if (!iso) return T("עוד לא התחבר", "never connected");
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 2) return T("עכשיו", "just now");
  if (m < 60) return T(`לפני ${m} דק׳`, `${m} min ago`);
  const h = Math.round(m / 60);
  if (h < 24) return T(`לפני ${h} שע׳`, `${h} h ago`);
  const d = Math.round(h / 24);
  return T(`לפני ${d} ימים`, `${d} days ago`);
}
function health(iso) {
  if (!iso) return "dead";
  const m = (Date.now() - new Date(iso).getTime()) / 60000;
  return m < 20 ? "ok" : m < 180 ? "off" : "dead";
}
// Why a tablet isn't on the official build (what the main channel offers); "" when it is, or when unknown.
function versionGap(t, official) {
  if (!official || !t.active || t.app_version === official.version) return "";
  if (t.update_channel === "test") return T("טאבלט בדיקה: מקבל גרסאות ניסיון לפני כולם", "Test tablet: gets trial versions before everyone");
  if (!t.app_version) return T("עוד לא הותקנה בו רינה, או שלא התחבר לשרת", "Rina isn't installed yet, or it never connected");
  if (t.app_version > official.version) return T("גרסה חדשה מהרשמית, הותקנה ידנית", "Newer than the official version, installed by hand");
  if (Number(t.status?.update_held) === official.version) return T("העדכון ירד ומחכה לאישור בטאבלט. להדליק: Settings ← Apps ← רינה ← Install unknown apps, ולוודא ש-Play Protect כבוי", "The update is downloaded and waits for approval on the tablet. Turn on: Settings → Apps → רינה → Install unknown apps, and check Play Protect is off");
  if (health(t.last_seen) !== "ok") return T("לא מחובר, יתעדכן כשיידלק ויתחבר לאינטרנט", "Offline, will update when it's on and online");
  if (official.at && Date.now() - new Date(official.at).getTime() < 3600e3) return T("הגרסה יצאה עכשיו, הטאבלט אמור להתעדכן בקרוב", "The version just came out, the tablet should update soon");
  return T("העדכון עוד לא הותקן, והטאבלט לא דיווח למה. לבדוק אותו", "The update isn't installed yet and the tablet didn't say why. Check it");
}
// Tablet settings that are off and stop Rina from doing something, from the last check-in. Tablets on a
// build without "setup" report only the first ones. A setting that wasn't reported is not listed.
function setupGaps(t) {
  const st = t.status || {}, su = st.setup || {};
  return [
    [su.mic, T("המיקרופון: רינה לא שומעת", "Microphone: Rina can't hear")],
    [su.calls ?? st.wa_send_helper, T("לחיצה בוואטסאפ: אין שיחות, אין שליחת הודעות ואין ״רינה, עזרה״", "Pressing in WhatsApp: no calls, no sending and no \"Rina, help\"")],
    [su.messages ?? st.whatsapp_listener, T("קריאת וואטסאפ: אין הודעות חדשות ואין מענה אוטומטי", "WhatsApp access: no new messages and no automatic answer")],
    [su.calendar, T("היומן", "Calendar")],
    [su.home ?? st.default_home, T("מסך הבית: אולי לא תחזור לבד אחרי כיבוי", "Home screen: may not come back by herself after power-off")],
    [su.on_top ?? st.appear_on_top, T("הצגה מעל אפליקציות: אולי לא תחזור לבד אחרי כיבוי", "Appear on top: may not come back by herself after power-off")],
    [su.updates, T("התקנת עדכונים לבד", "Installing updates by herself")],
  ].filter(([ok]) => ok === false).map(([, text]) => text);
}
const displayName = () => S.info?.name || T("הטאבלט", "the tablet");

// ---------- navigation ----------
// Small link for Nirdi staff to the console (sign-in by email). Families never need it.
const CONSOLE_LINK = () => asAdmin()
  ? `<a href="#tablets" class="staff">${T("← כל הטאבלטים (Nirdi)", "← All tablets (Nirdi)")}</a>`
  : `<a href="#admin" class="staff">${T("כניסת צוות Nirdi", "Nirdi staff sign-in")}</a>`;
const NAV = () => [
  ["home", T("בית", "Home"), "i-home"], ["photos", T("תמונות", "Photos"), "i-photo"], ["people", T("אנשי קשר וחירום", "Contacts & emergency"), "i-people"],
  ["meds", T("תרופות", "Medications"), "i-pill"], ["schedule", T("תוכן אישי", "Personal content"), "i-cal"],
  ["rina", T("איך רינה מתנהגת", "How Rina behaves"), "i-spark"], ["account", T("קוד וגישה", "Code & access"), "i-key"],
  ...(asAdmin() ? [["adoption", T("שימוש והטמעה (Nirdi)", "Adoption (Nirdi)"), "i-spark"], ["tech", T("טכני (Nirdi)", "Technical (Nirdi)"), "i-key"], ["words", T("הגייה, לכל הטאבלטים (Nirdi)", "Pronunciation, all tablets (Nirdi)"), "i-spark"]] : []),
];
const TABS = () => [["home", T("בית", "Home"), "i-home"], ["photos", T("תמונות", "Photos"), "i-photo"], ["people", T("אנשים", "People"), "i-people"],
  ["meds", T("תרופות", "Meds"), "i-pill"], ["more", T("עוד", "More"), "i-more"]];
const VIEWS = { home: vHome, photos: vPhotos, people: vPeople, meds: vMeds, schedule: vSchedule, rina: vRina, account: vAccount, more: vMore, tech: vTech, adoption: vAdoption };

function route() {
  closeSheet();
  const h = (location.hash || (CONSOLE_HOST ? "#admin" : "#home")).slice(1).split("?")[0];
  if (h === "admin" || h === "tablets") return S.admin ? vTablets() : vAdminLogin();
  if (h === "words") return S.admin ? vWords() : vAdminLogin();
  if (h === "staff") return S.admin ? vStaff() : vAdminLogin();
  if (h === "requests") return S.admin ? vRequests() : vAdminLogin();
  if ((h === "tech" || h === "adoption") && !asAdmin()) { location.hash = "#home"; return; }
  if (S.admin && !S.tablet) { location.hash = "#tablets"; return; }
  if (!S.code && !asAdmin()) return vLogin();
  if (!S.info) return boot(h);
  const v = VIEWS[h] ? h : "home";
  shell(v);
  S.dirty = null;
  VIEWS[v]($("#view"));
  renderSaveBar();
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", async (e) => {
  if (S.dirty && !(await confirmSheet(T("לצאת בלי לשמור?", "Leave without saving?"), T("השינויים בעמוד הזה עוד לא נשמרו.", "Changes on this page are not saved yet."), T("לצאת", "Leave"), true))) {
    history.replaceState(null, "", e.oldURL.slice(e.oldURL.indexOf("#"))); return;
  }
  S.dirty = null; route();
});

function shell(active) {
  const h = health(S.info?.last_seen);
  const status = { ok: T("מחובר", "Online"), off: T("לא מחובר כרגע", "Offline now"), dead: T("לא מחובר", "Offline") }[h];
  const sub = asAdmin() ? T("מסוף Nirdi", "Nirdi console") : T("הגדרות", "Settings");
  $("#root").innerHTML = `
  ${asAdmin() ? `<div class="adminbar"><div class="in">${icon("i-key", 'style="width:16px;height:16px"')}<span style="flex:1">${T("מסוף Nirdi · אתה רואה את", "Nirdi console · you are viewing")} <b>${esc(displayName())}</b></span><a href="#tablets">${T("כל הטאבלטים", "All tablets")}</a></div></div>` : ""}
  <header class="top"><div class="in">
    <a class="brand" href="#home"><img src="nirdi-icon.svg" alt=""><div><b>${T("רינה", "Rina")}</b><small>${esc(sub)} · ${esc(displayName())}</small></div></a>
    <div class="sp"></div>
    <div class="status" title="${esc(status)}"><i class="dot ${h === "ok" ? "" : h}"></i><span>${esc(status)} · ${esc(ago(S.info?.last_seen))}</span></div>
    <button class="pill" id="langBtn">${EN ? "עברית" : "English"}</button>
  </div></header>
  <div class="wrap">
    <nav class="side">${NAV().map(([k, t, i], n) => (n === 5 ? "<hr>" : "") + `<a href="#${k}" class="${k === active ? "on" : ""}">${icon(i)}${esc(t)}</a>`).join("")}${CONSOLE_LINK()}</nav>
    <main><div id="view"></div><div id="saveHost"></div></main>
  </div>
  <nav class="tabs">${TABS().map(([k, t, i]) => `<a href="#${k}" class="${(k === active || (k === "more" && ["schedule", "rina", "account", "more", "tech", "adoption"].includes(active))) ? "on" : ""}">${icon(i)}${esc(t)}</a>`).join("")}</nav>`;
  $("#langBtn").onclick = () => setLang(EN ? "he" : "en");
}

async function boot(h) {
  $("#root").innerHTML = `<div class="login"><div class="box" style="text-align:center"><span class="spin" style="color:var(--coral)"></span></div></div>`;
  try {
    S.info = await photosApi({ mode: "check" });
    S.data = {};
    route();
  } catch (e) {
    if (asAdmin()) { store.set("nirdi-tablet", ""); S.tablet = ""; location.hash = "#tablets"; return; }
    vLogin(e.message === "wrong_code" ? T("הקוד שנשמר כבר לא נכון. הקלידו את הקוד החדש.", "The saved code is no longer valid. Type the new code.") : T("אין חיבור כרגע. נסו שוב.", "No connection right now. Try again."));
  }
}

// ---------- data loading (cached per visit) ----------
async function load(key, fn) {
  if (!(key in S.data)) S.data[key] = await fn();
  return S.data[key];
}
const loadPhotos = () => load("photos", async () => (await photosApi({ mode: "recent" })).photos || []);
const loadContacts = () => load("contacts", async () => (await eventsApi({ mode: "contacts_get" })).contacts || []);
const loadTalk = () => load("talk", async () => (await eventsApi({ mode: "talk_get" })).proactive || null);
const loadButtons = () => load("buttons", async () => (await eventsApi({ mode: "buttons_get" })).buttons || null);
const loadBasics = () => load("basics", async () => (await eventsApi({ mode: "basics_get" })).basics || null);
const loadMeds = () => load("meds", async () => await medsApi({ mode: "get" }));
const loadEvents = () => load("events", async () => await eventsApi({ mode: "get" }));

// ======================================================================
// Sign in
// ======================================================================
function vLogin(err) {
  $("#root").innerHTML = `<div class="login"><div class="box">
    <div class="logo"><img src="nirdi-icon.svg" alt=""><b>Nirdi</b><span style="flex:1"></span><button class="link" id="langBtn" style="font-weight:500">${EN ? "עברית" : "English"}</button></div>
    <h1>${T("ההגדרות של רינה", "Rina's settings")}</h1>
    <p>${T("כאן מעלים תמונות, מעדכנים אנשי קשר ותרופות, ומחליטים איך רינה מתנהגת. מכל מקום.", "Upload photos, update contacts and medications, and decide how Rina behaves. From anywhere.")}</p>
    <form id="lf" autocomplete="on">
      <input type="text" autocomplete="username" value="Rina family" style="display:none" aria-hidden="true" tabindex="-1">
      <div class="field" style="margin-top:20px"><label for="lc">${T("קוד המשפחה", "Family code")}</label><input id="lc" type="password" autocomplete="current-password" autocapitalize="characters" placeholder="3FA9C21B" dir="ltr" value="${esc(S.code)}"></div>
      <div class="field"><label for="ln">${T("השם שלך", "Your name")}</label><input id="ln" autocomplete="given-name" placeholder="${T("למשל אורנה", "e.g. Sarah")}" value="${esc(S.name)}"></div>
      <button class="btn coral block" type="submit">${T("כניסה", "Sign in")}</button>
      <div class="msg err" id="lm">${esc(err || "")}</div>
    </form>
    <p class="foot">${T("אין לכם קוד? בקשו אותו ממי שהתקין את הטאבלט.", "No code? Ask whoever set up the tablet.")}<br><a href="#admin" style="color:var(--muted)">${T("כניסת צוות Nirdi", "Nirdi staff sign-in")}</a></p>
  </div></div>`;
  $("#langBtn").onclick = () => setLang(EN ? "he" : "en");
  $("#lf").onsubmit = async (e) => {
    e.preventDefault();
    S.code = $("#lc").value.trim().toUpperCase(); S.name = $("#ln").value.trim(); S.admin = "";
    $("#lm").className = "msg"; $("#lm").textContent = T("בודק…", "Checking…");
    try {
      S.info = await photosApi({ mode: "check" });
      store.set("rina-code", S.code); store.set("rina-name", S.name); S.data = {};
      location.hash = "#home"; route();
    } catch (err2) {
      $("#lm").className = "msg err";
      $("#lm").textContent = err2.message === "wrong_code" ? T("הקוד לא נכון. בדקו אותו מול מי ששלח לכם.", "Wrong code. Check it with whoever sent it to you.") : T("אין חיבור כרגע. נסו שוב.", "No connection right now. Try again.");
    }
  };
}

// ======================================================================
// Nirdi console
// ======================================================================
function vAdminLogin() {
  $("#root").innerHTML = `<div class="login" style="background:var(--plum)"><div class="box">
    <div class="logo"><img src="nirdi-icon.svg" alt=""><b>Nirdi</b></div>
    <h1>${T("מסוף Nirdi", "Nirdi console")}</h1>
    <p>${T("לצוות בלבד. משפחות נכנסות עם קוד המשפחה.", "Staff only. Families sign in with their family code.")}</p>
    <form id="af">
      <div class="field" style="margin-top:20px"><label for="ae">${T("מייל", "Email")}</label><input id="ae" type="email" autocomplete="username" dir="ltr" value="${esc(S.adminEmail)}"></div>
      <div class="field"><label for="ap">${T("סיסמה", "Password")}</label><input id="ap" type="password" autocomplete="current-password" dir="ltr"></div>
      <button class="btn coral block" type="submit">${T("כניסה", "Sign in")}</button>
      <div class="msg err" id="am"></div>
    </form>
    <p class="foot">${T("אין לכם חשבון? מנהל Nirdi מזמין אנשי צוות.", "No account? A Nirdi owner invites staff.")} · <a href="#home" style="color:var(--muted)">${T("כניסת משפחה", "Family sign-in")}</a></p>
  </div></div>`;
  $("#af").onsubmit = async (e) => {
    e.preventDefault();
    $("#am").className = "msg"; $("#am").textContent = T("בודק…", "Checking…");
    const email = $("#ae").value.trim(), password = $("#ap").value;
    try {
      const j = await consoleLogin({ mode: "login", email, password });
      if (j.must_change) return vChangePassword(email, password, true);
      consoleSignedIn(j);
    } catch (err) { $("#am").className = "msg err"; $("#am").textContent = loginError(err.message); }
  };
}
const loginError = (m) => m === "wrong" ? T("מייל או סיסמה לא נכונים.", "Wrong email or password.")
  : m === "locked" ? T("יותר מדי ניסיונות. נסו שוב בעוד רבע שעה.", "Too many tries. Try again in 15 minutes.")
  : m === "weak" ? T("סיסמה של 10 תווים לפחות.", "At least 10 characters.")
  : m === "same" ? T("הסיסמה החדשה צריכה להיות שונה מהקודמת.", "The new password must differ from the old one.")
  : T("אין חיבור כרגע.", "No connection right now.");
async function consoleLogin(body) {
  const r = await fetch(SERVER + "rina-console", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "net");
  return j;
}
function consoleSignedIn(j) {
  S.admin = j.token; S.adminEmail = j.email; S.adminRole = j.role || "";
  store.set("nirdi-admin", j.token); store.set("nirdi-admin-email", j.email); store.set("nirdi-admin-role", S.adminRole);
  if (!["#requests", "#words", "#staff"].includes(location.hash)) location.hash = "#tablets";   // a saved link opens its page
  route();
}
// First sign-in with a temporary password, or "change my password" later (then the old one is typed here).
function vChangePassword(email, oldPassword, first) {
  $("#root").innerHTML = `<div class="login" style="background:var(--plum)"><div class="box">
    <div class="logo"><img src="nirdi-icon.svg" alt=""><b>Nirdi</b></div>
    <h1>${first ? T("בחירת סיסמה", "Choose your password") : T("החלפת סיסמה", "Change password")}</h1>
    <p>${first ? T("נכנסתם עם סיסמה זמנית. בחרו עכשיו סיסמה משלכם.", "You signed in with a temporary password. Choose your own now.") : esc(email)}</p>
    <form id="cf">
      <input type="email" autocomplete="username" value="${esc(email)}" style="display:none" aria-hidden="true" tabindex="-1">
      ${first ? "" : `<div class="field" style="margin-top:20px"><label for="co">${T("הסיסמה הנוכחית", "Current password")}</label><input id="co" type="password" autocomplete="current-password" dir="ltr"></div>`}
      <div class="field" ${first ? 'style="margin-top:20px"' : ""}><label for="cn1">${T("סיסמה חדשה (לפחות 10 תווים)", "New password (10+ characters)")}</label><input id="cn1" type="password" autocomplete="new-password" dir="ltr"></div>
      <div class="field"><label for="cn2">${T("שוב, לבדיקה", "Again, to check")}</label><input id="cn2" type="password" autocomplete="new-password" dir="ltr"></div>
      <button class="btn coral block" type="submit">${T("שמירה וכניסה", "Save and sign in")}</button>
      <div class="msg err" id="cm"></div>
    </form>
    ${first ? "" : `<p class="foot"><a href="#tablets" style="color:var(--muted)">${T("ביטול", "Cancel")}</a></p>`}
  </div></div>`;
  $("#cf").onsubmit = async (e) => {
    e.preventDefault();
    const a = $("#cn1").value, b = $("#cn2").value, m = $("#cm");
    if (a.length < 10) { m.textContent = loginError("weak"); return; }
    if (a !== b) { m.textContent = T("שתי הסיסמאות לא זהות.", "The two passwords don't match."); return; }
    m.className = "msg"; m.textContent = T("שומר…", "Saving…");
    try { consoleSignedIn(await consoleLogin({ mode: "change_password", email, password: first ? oldPassword : $("#co").value, new_password: a })); toast(T("הסיסמה נשמרה", "Password saved")); }
    catch (err) { m.className = "msg err"; m.textContent = loginError(err.message); }
  };
}

// Staff: everyone sees the list; only the owner invites and removes.
async function vStaff() {
  $("#root").innerHTML = `<header class="top"><div class="in"><a class="brand" href="#tablets"><img src="nirdi-icon.svg" alt=""><div><b>Nirdi</b><small>${T("מסוף", "Console")} · ${esc(S.adminEmail)}</small></div></a><div class="sp"></div>
    <a class="pill" href="#tablets" style="text-decoration:none">${T("כל הטאבלטים", "All tablets")}</a><button class="pill" id="langBtn">${EN ? "עברית" : "English"}</button></div></header>
    <div class="wrap" style="display:block;max-width:820px"><div class="ph"><h1>${T("צוות Nirdi", "Nirdi staff")}</h1>
    <p>${T("מי יכול להיכנס למסוף ולפתוח כל טאבלט.", "Who can sign in to the console and open any tablet.")}</p></div>
    <div class="card" style="padding:6px 20px" id="sl"><div class="empty"><span class="spin"></span></div></div>
    <div class="card" id="inv" hidden><h2>${T("הזמנת איש צוות", "Invite a staff member")}</h2>
      <p class="lead">${T("קובעים מייל וסיסמה זמנית ומוסרים לו אותם. בכניסה הראשונה הוא יבחר סיסמה משלו. לא נשלח מייל.", "Set an email and a temporary password and give them to the person. At first sign-in they choose their own. No email is sent.")}</p>
      <div class="row2"><div class="field"><label for="ie">${T("מייל", "Email")}</label><input id="ie" type="email" dir="ltr" autocomplete="off"></div>
      <div class="field"><label for="ip">${T("סיסמה זמנית", "Temporary password")}</label><input id="ip" dir="ltr" autocomplete="off"></div></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn quiet" id="gen">${T("יצירת סיסמה אקראית", "Make a random password")}</button><button class="btn coral" id="isend">${T("הוספה", "Add")}</button></div>
      <div class="msg" id="im"></div></div>
    <button class="btn quiet" id="chpw">${T("החלפת הסיסמה שלי", "Change my password")}</button></div>`;
  $("#langBtn").onclick = () => setLang(EN ? "he" : "en");
  $("#chpw").onclick = () => vChangePassword(S.adminEmail, "", false);
  let list;
  try { list = await consoleApi({ mode: "staff" }); } catch { $("#sl").innerHTML = `<div class="empty">${T("לא הצלחתי לטעון.", "Couldn't load.")}</div>`; return; }
  const owner = list.role === "owner";
  S.adminRole = list.role || ""; store.set("nirdi-admin-role", S.adminRole);
  $("#inv").hidden = !owner;
  const draw = () => {
    $("#sl").innerHTML = (list.staff || []).map((u) => `<div class="person"><div class="av" style="background:${u.role === "owner" ? "#d9482b" : "#5d4a5f"}">${esc((u.email || "?")[0].toUpperCase())}</div>
      <div class="nm"><b class="ltr">${esc(u.email)}</b><div class="chips"><span class="chip ${u.role === "owner" ? "sos on" : ""}">${u.role === "owner" ? T("בעלים", "Owner") : T("צוות", "Staff")}</span>${u.must_change ? `<span class="chip">${T("עוד לא בחר סיסמה", "Hasn't chosen a password yet")}</span>` : ""}${u.email === S.adminEmail ? `<span class="chip on">${T("זה אתה", "You")}</span>` : ""}</div></div>
      ${owner && u.role !== "owner" ? `<button class="btn quiet" data-rm="${esc(u.email)}" style="min-height:40px;padding:6px 14px">${T("הסרה", "Remove")}</button>` : ""}</div>`).join("");
    $$("[data-rm]").forEach((b) => b.onclick = async () => {
      if (!(await confirmSheet(T("להסיר מהצוות?", "Remove from staff?"), b.dataset.rm + T(" לא יוכל להיכנס יותר למסוף.", " won't be able to sign in to the console anymore."), T("הסרה", "Remove"), true))) return;
      try { await consoleApi({ mode: "remove", email: b.dataset.rm }); list = await consoleApi({ mode: "staff" }); draw(); toast(T("הוסר", "Removed")); } catch { toast(FAILED(), true); }
    });
  };
  draw();
  $("#gen").onclick = () => { const a = "abcdefghjkmnpqrstuvwxyz23456789", r = crypto.getRandomValues(new Uint8Array(12)); $("#ip").value = [...r].map((x, i) => a[x % a.length] + (i % 4 === 3 && i < 11 ? "-" : "")).join(""); };
  $("#isend").onclick = async () => {
    const email = $("#ie").value.trim(), pw = $("#ip").value.trim(), m = $("#im");
    try {
      await consoleApi({ mode: "invite", email, password: pw });
      list = await consoleApi({ mode: "staff" }); draw();
      m.className = "msg ok"; m.textContent = T(`נוסף. מסרו ל-${email} את המייל והסיסמה הזמנית ואת הכתובת `, `Added. Give ${email} the email, the temporary password and the address `) + location.origin + location.pathname + "#admin";
      $("#ie").value = ""; $("#ip").value = "";
    } catch (err) {
      m.className = "msg err";
      m.textContent = { bad_email: T("מייל לא תקין.", "Invalid email."), weak: loginError("weak"), exists: T("המייל הזה כבר בצוות.", "That email is already on the staff."), owner_only: T("רק הבעלים יכול להזמין.", "Only the owner can invite.") }[err.message] || FAILED();
    }
  };
}

// Files staff attach to a report. The browser's own type is often empty or odd (WhatsApp, iPhone), so
// anything the server doesn't take is looked up by the file's ending.
const REPORT_MIMES = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", "3gp": "video/3gpp", mkv: "video/x-matroska",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif",
  mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg", opus: "audio/ogg", oga: "audio/ogg", wav: "audio/wav", amr: "audio/amr" };
const REPORT_MAX = 500 * 1024 * 1024, REPORT_MAX_FILES = 10;
function reportMime(f) {
  const t = (f.type || "").toLowerCase().split(";")[0];
  return Object.values(REPORT_MIMES).includes(t) || t === "audio/webm" ? t : REPORT_MIMES[(f.name.split(".").pop() || "").toLowerCase()] || "";
}
const fileSize = (n) => n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB";
function reportError(m) {
  return m === "bad_type" ? T("אפשר לצרף רק סרטון, תמונה או הקלטה.", "Only a video, photo or recording can be attached.")
    : m === "too_big" ? T("הקובץ גדול מ־500 מגה. אפשר לחתוך אותו או לצלם קצר יותר.", "The file is over 500 MB. Trim it or film a shorter one.")
    : m === "too_many" ? T("עד 10 קבצים לדיווח אחד.", "Up to 10 files per report.")
    : m === "empty" ? T("הקובץ ריק.", "The file is empty.")
    : T("ההעלאה נקטעה.", "The upload was cut off.");
}
function putPart(url, blob, mime, onProgress) {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();   // fetch can't report upload progress
    x.open("PUT", new URL(url, SERVER).href);
    x.setRequestHeader("content-type", mime); x.setRequestHeader("x-upsert", "true");
    x.upload.onprogress = (e) => onProgress(e.loaded);
    x.onload = () => (x.status >= 200 && x.status < 300 ? res() : rej(new Error("http_" + x.status)));
    x.onerror = x.onabort = () => rej(new Error("net"));
    x.send(blob);
  });
}
/** Uploads one file to a report, in parts, retrying a part up to 3 times. onProgress gets 0..1. */
async function uploadReportFile(id, file, onProgress) {
  const mime = reportMime(file);
  const a = await consoleApi({ mode: "report_attach", id, name: file.name, mime, size: file.size });
  for (let i = 0; i < a.urls.length; i++) {
    const from = i * a.part_size, blob = file.slice(from, from + a.part_size, mime);
    for (let n = 1; ; n++) {
      try { await putPart(a.urls[i], blob, mime, (b) => onProgress(Math.min(1, (from + b) / file.size))); break; }
      catch (e) { if (n === 3) throw e; await new Promise((r) => setTimeout(r, n * 2000)); }
    }
  }
  await consoleApi({ mode: "report_attached", file: a.file });
}
/** Opens an attached video, photo or recording. */
async function openReportFile(f) {
  let blobUrl = "";
  sheet(`<div style="display:flex;align-items:center;gap:10px;margin-bottom:12px"><h2 style="flex:1;min-width:0;font-size:17px;overflow-wrap:anywhere"><bdi>${esc(f.name)}</bdi></h2><button class="ibtn" data-close aria-label="${T("סגירה", "Close")}">${icon("i-x")}</button></div>
    <div id="rfv" class="empty"><span class="spin"></span></div>`, async (box) => {
    const v = $("#rfv", box);
    try {
      const g = await consoleApi({ mode: "report_file", file: f.id });
      let src = new URL(g.urls[0], SERVER).href, dl = src + "&download=" + encodeURIComponent(g.name);
      if (g.urls.length > 1) {   // a big video is stored in parts: put it back together here
        const parts = [];
        for (const u of g.urls) {
          v.innerHTML = `<span class="spin"></span><div style="margin-top:8px">${T("טוען סרטון גדול", "Loading a big video")} · ${parts.length + 1}/${g.urls.length}</div>`;
          const r = await fetch(new URL(u, SERVER)); if (!r.ok) throw new Error("http_" + r.status);
          parts.push(await r.blob());
          if (!v.isConnected) return;
        }
        src = dl = blobUrl = URL.createObjectURL(new Blob(parts, { type: g.mime }));
      }
      const kind = g.mime.split("/")[0];
      const el = document.createElement(kind === "image" ? "img" : kind);
      if (kind !== "image") { el.controls = true; el.playsInline = true; }
      el.className = "rmedia";
      const a = document.createElement("a"); a.className = "btn quiet block"; a.href = dl; a.download = g.name; a.textContent = T("הורדה", "Download");
      const m = document.createElement("div"); m.className = "msg";
      el.onerror = () => { el.remove(); m.textContent = T("הדפדפן הזה לא יודע להציג את הקובץ. אפשר להוריד אותו.", "This browser can't show the file. You can download it."); };
      el.src = src;
      v.className = ""; v.replaceChildren(el, m, a);
    } catch { v.textContent = T("לא הצלחתי לטעון את הקובץ. נסו שוב.", "Couldn't load the file. Try again."); }
  });
  const gone = new MutationObserver(() => { if (!$("#rfv")) { gone.disconnect(); if (blobUrl) URL.revokeObjectURL(blobUrl); } });
  gone.observe($("#sheetHost"), { childList: true });
}

// Nirdi list: bugs and requests. Staff write them here with videos; people also tell them to Rina on any tablet.
async function vRequests() {
  $("#root").innerHTML = `<header class="top"><div class="in"><a class="brand" href="#tablets"><img src="nirdi-icon.svg" alt=""><div><b>Nirdi</b><small>${T("מסוף", "Console")} · ${esc(S.adminEmail)}</small></div></a><div class="sp"></div>
    <a class="pill" href="#tablets" style="text-decoration:none">${T("כל הטאבלטים", "All tablets")}</a><button class="pill" id="langBtn">${EN ? "עברית" : "English"}</button></div></header>
    <div class="wrap" style="display:block;max-width:820px"><div class="ph"><h1>${T("רשימת נירדי", "Nirdi list")}</h1>
    <p>${T("תקלות ובקשות: מה שכותבים כאן, ומה שאמרו לרינה בטאבלטים (״רינה, תרשמי ברשימת נירדי ש…״).", "Bugs and requests: what you write here, and what people told Rina on the tablets (“Rina, put on the Nirdi list that…”).")}</p></div>
    <form class="card" id="rf"><h2>${T("דיווח חדש", "New report")}</h2>
      <p class="lead">${T("מה עשיתם, מה רינה עשתה, ומתי בערך.", "What you did, what Rina did, and roughly when.")}</p>
      <div class="field"><label for="rt">${T("מה קרה?", "What happened?")}</label><textarea id="rt" rows="4" maxlength="4000" dir="auto"></textarea></div>
      <div class="field"><label for="rd">${T("באיזה טאבלט?", "Which tablet?")}</label><select id="rd"><option value="">${T("לא קשור לטאבלט מסוים", "Not about one tablet")}</option></select></div>
      <div id="rfiles"></div>
      <input type="file" id="rfi" accept="video/*,image/*,audio/*" multiple hidden>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn quiet" type="button" id="rfa">${icon("i-camera")}${T("צירוף סרטון או תמונה", "Attach a video or photo")}</button><button class="btn coral" type="submit" id="rgo" style="flex:1 1 140px">${T("שליחה", "Send")}</button></div>
      <div class="msg" id="rm" role="status"></div></form>
    <div class="card" style="padding:6px 20px" id="rl"><div class="empty"><span class="spin"></span></div></div>
    <p class="lead" style="color:var(--muted);font-size:14px;margin:0 4px 16px">${T("רק צוות Nirdi רואה את הדף ואת הקבצים. קבצים נמחקים 30 יום אחרי שהפריט סומן ״טופל״; הטקסט נשאר.", "Only Nirdi staff see this page and its files. Files are deleted 30 days after an item is marked handled; the text stays.")}</p>
    <div class="card"><h2>${T("גם בוואטסאפ", "Also on WhatsApp")}</h2>
      <p class="lead">${T("מספר וואטסאפ של צוות Nirdi. כל מה שאומרים לרינה נשלח אליו גם מהוואטסאפ של הטאבלט. ריק = רק כאן.", "A Nirdi staff WhatsApp number. What people tell Rina is also sent to it from the tablet's WhatsApp. Empty = only here.")}</p>
      <div class="row2"><div class="field"><label for="rw">${T("מספר עם קידומת מדינה", "Number with country code")}</label><input id="rw" dir="ltr" inputmode="tel" placeholder="972501234567"></div><div style="display:flex;align-items:flex-end"><button class="btn coral" id="rws">${T("שמירה", "Save")}</button></div></div>
      <div class="msg" id="rwm"></div></div></div>`;
  $("#langBtn").onclick = () => setLang(EN ? "he" : "en");
  const here = $("#rf");   // a late answer must not draw into another page
  let r;
  const load = async () => {
    try { r = await consoleApi({ mode: "requests" }); } catch { if (here.isConnected) $("#rl").innerHTML = `<div class="empty">${T("לא הצלחתי לטעון.", "Couldn't load.")}</div>`; return; }
    if (!here.isConnected) return;
    const sel = $("#rd");
    if (sel.options.length === 1) {
      for (const d of r.tablets || []) sel.add(new Option(d.name, d.id));
      sel.value = store.get("nirdi-report-tablet"); if (sel.selectedIndex < 0) sel.value = "";
      $("#rw").value = r.whatsapp || "";
    }
    const items = r.requests || [], all = new Map();
    const open = items.filter((x) => !x.done_at), done = items.filter((x) => x.done_at);
    const fileChip = (f) => {
      all.set(f.id, f);
      if (f.removed) return `<span class="chip"><bdi>${esc(f.name)}</bdi> · ${T("נמחק", "deleted")}</span>`;
      if (!f.uploaded) return `<span class="chip bad"><bdi>${esc(f.name)}</bdi> · ${T("ההעלאה לא הסתיימה", "upload not finished")}</span>`;
      const mine = f.by === S.adminEmail || S.adminRole === "owner";
      return `<span class="rfile"><button type="button" data-open="${esc(f.id)}">${icon(f.mime.startsWith("image/") ? "i-photo" : f.mime.startsWith("audio/") ? "i-mic" : "i-play")}<bdi>${esc(f.name)}</bdi><small dir="ltr">${fileSize(f.size)}</small></button>${mine ? `<button type="button" data-del="${esc(f.id)}" aria-label="${T("מחיקת הקובץ", "Delete file")}">${icon("i-x")}</button>` : ""}</span>`;
    };
    const status = (v) => v === "test" ? `<span class="chip on">${T("מוכן לבדיקה", "Ready to test")}</span>` : v === "working" ? `<span class="chip test">${T("בטיפול", "Being worked on")}</span>` : `<span class="chip">${T("התקבל", "Received")}</span>`;
    // An upload that failed and then worked leaves its first try behind for a day: don't show it.
    const shown = (x) => (x.files || []).filter((f) => f.uploaded || !x.files.some((g) => g.uploaded && g.name === f.name && g.size === f.size));
    const row = (x) => `<div class="person rrow"><div class="nm"><b dir="auto">${esc(x.text)}</b>${shown(x).length ? `<div class="chips">${shown(x).map(fileChip).join("")}</div>` : ""}${x.reply ? `<div class="reply"><small>${T("תשובה מ־Nirdi", "Reply from Nirdi")}${x.reply_at ? " · " + esc(ago(x.reply_at)) : ""}</small><div dir="auto">${esc(x.reply)}</div></div>` : ""}<div class="chips"><span class="chip">#${esc(x.id)}</span>${x.done_at ? "" : status(x.status)}${x.tablet_name ? `<span class="chip">${esc(x.tablet_name)}</span>` : ""}<span class="chip">${x.written ? esc(x.by) : T("נאמר לרינה", "Told to Rina") + (x.by ? " · " + esc(x.by) : "")}</span><span class="chip">${esc(ago(x.at))}</span>${x.done_at ? `<span class="chip on">${T("טופל", "Handled")}${x.done_by ? " · " + esc(x.done_by) : ""}</span>` : ""}</div></div>
      <button class="btn quiet" data-id="${esc(x.id)}" data-done="${x.done_at ? "0" : "1"}" style="min-height:40px;padding:6px 14px">${x.done_at ? T("לפתוח שוב", "Reopen") : T("סימון כטופל", "Mark handled")}</button></div>`;
    $("#rl").innerHTML = (open.length ? open.map(row).join("") : `<div class="empty">${T("אין פריטים פתוחים.", "Nothing open.")}</div>`) +
      (done.length ? `<div class="sec" style="margin:14px 0 4px">${T("טופלו", "Handled")}</div>` + done.slice(0, 50).map(row).join("") : "");
    $$("[data-id]", $("#rl")).forEach((b) => b.onclick = async () => {
      try { await consoleApi({ mode: "request_done", id: Number(b.dataset.id), done: b.dataset.done === "1" }); await load(); } catch { toast(FAILED(), true); }
    });
    $$("[data-open]").forEach((b) => b.onclick = () => openReportFile(all.get(b.dataset.open)));
    $$("[data-del]").forEach((b) => b.onclick = async () => {
      if (!(await confirmSheet(T("למחוק את הקובץ?", "Delete this file?"), all.get(b.dataset.del).name, T("מחיקה", "Delete"), true))) return;
      try { await consoleApi({ mode: "report_file_delete", file: b.dataset.del }); await load(); } catch { toast(T("המחיקה נכשלה. נסו שוב.", "Couldn't delete. Try again."), true); }
    });
  };

  // ---- the form ----
  let files = [], sent = 0, busy = false;   // sent = id of a report whose text is saved but some files are not
  const msg = (cls, text) => { $("#rm").className = "msg " + cls; $("#rm").textContent = text; };
  const mark = () => { S.dirty = busy || sent || files.length || $("#rt").value.trim() ? { label: "", save: async () => {} } : null; };   // asks before leaving
  const drawFiles = () => {
    $("#rfiles").innerHTML = files.map((f, i) => `<div class="upl"><div class="t"><bdi>${esc(f.file.name)}</bdi><small><span dir="ltr" style="unicode-bidi:isolate">${fileSize(f.file.size)}</span>${f.error ? ` · <span class="bad">${esc(f.error)}</span>` : ""}</small><div class="bar" ${f.on ? "" : "hidden"}><i style="width:${Math.round(f.p * 100)}%"></i></div></div>${busy ? "" : `<button type="button" class="ibtn" data-drop="${i}" aria-label="${T("הסרה", "Remove")}">${icon("i-x")}</button>`}</div>`).join("");
    $$("[data-drop]").forEach((b) => b.onclick = () => { files.splice(Number(b.dataset.drop), 1); if (sent && !files.length) finish(); else { drawFiles(); mark(); } });
  };
  const lock = (on) => {
    busy = on;
    $("#rfa").disabled = on; $("#rgo").disabled = on; $("#rt").disabled = $("#rd").disabled = on || !!sent;
    $("#rgo").innerHTML = on ? `<span class="spin"></span>` : sent ? T("ניסיון נוסף", "Try again") : T("שליחה", "Send");
  };
  const finish = () => { files = []; sent = 0; $("#rt").value = ""; lock(false); drawFiles(); mark(); };
  $("#rt").oninput = mark;
  $("#rfa").onclick = () => $("#rfi").click();
  $("#rfi").onchange = (e) => {
    msg("", "");
    for (const file of e.target.files) {
      const why = !reportMime(file) ? "bad_type" : !file.size ? "empty" : file.size > REPORT_MAX ? "too_big" : files.length >= REPORT_MAX_FILES ? "too_many" : "";
      if (why) msg("err", `${file.name}: ${reportError(why)}`); else files.push({ file, p: 0 });
    }
    e.target.value = ""; drawFiles(); mark();
  };
  here.onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const text = $("#rt").value.trim();
    if (!text) { msg("err", T("כתבו במשפט אחד מה קרה.", "Write in a sentence what happened.")); $("#rt").focus(); return; }
    lock(true); mark(); msg("", "");
    if (!sent) {
      try { sent = (await consoleApi({ mode: "report_add", text, tablet: $("#rd").value })).id; store.set("nirdi-report-tablet", $("#rd").value); }
      catch { if (here.isConnected) { lock(false); msg("err", T("השליחה נכשלה. הטקסט עדיין כאן, נסו שוב.", "Sending failed. Your text is still here, try again.")); } return; }
    }
    if (files.length) msg("", T("מעלה. השאירו את הדף פתוח עד הסוף.", "Uploading. Keep this page open until it's done."));
    for (const f of [...files]) {
      f.on = true; f.p = 0; f.error = ""; drawFiles();
      try {
        await uploadReportFile(sent, f.file, (p) => { f.p = p; const bar = $$("#rfiles .bar i")[files.indexOf(f)]; if (bar) bar.style.width = Math.round(p * 100) + "%"; });
        files.splice(files.indexOf(f), 1);
      } catch (err) { f.on = false; f.error = reportError(err.message); }
      if (!here.isConnected) return;
      drawFiles();
    }
    const left = files.length;
    if (left) { lock(false); drawFiles(); mark(); msg("err", T("הטקסט נשמר, אבל לא כל הקבצים עלו. בדקו את החיבור ולחצו ״ניסיון נוסף״, או הסירו אותם.", "Your text is saved, but not every file went up. Check the connection and press “Try again”, or remove them.")); }
    else { finish(); msg("ok", T("נשלח, תודה.", "Sent, thank you.")); }
    await load();
  };

  $("#rws").onclick = async () => {
    const m = $("#rwm");
    try { const x = await consoleApi({ mode: "nirdi_whatsapp", whatsapp: $("#rw").value }); $("#rw").value = x.whatsapp || ""; m.className = "msg ok"; m.textContent = T("נשמר. הטאבלטים יקבלו את זה תוך כמה דקות.", "Saved. Tablets get it within a few minutes."); }
    catch (err) { m.className = "msg err"; m.textContent = err.message === "bad_phone" ? T("מספר לא תקין.", "Invalid number.") : FAILED(); }
  };
  await load();
}

function signOutAdmin(expired) {
  if (S.admin) fetch(SERVER + "rina-console", { method: "POST", headers: { "content-type": "application/json", "x-rina-admin": S.admin }, body: '{"mode":"logout"}' }).catch(() => {});
  S.admin = ""; S.tablet = ""; S.info = null; S.data = {};
  store.set("nirdi-admin", ""); store.set("nirdi-tablet", "");
  if (expired) toast(T("הכניסה למסוף פגה. היכנסו שוב.", "Console session ended. Sign in again."), true);
  location.hash = "#admin";
}

async function vTablets() {
  S.tablet = ""; store.set("nirdi-tablet", ""); S.info = null; S.data = {};
  $("#root").innerHTML = `<header class="top"><div class="in"><a class="brand" href="#tablets"><img src="nirdi-icon.svg" alt=""><div><b>Nirdi</b><small>${T("מסוף", "Console")} · ${esc(S.adminEmail)}</small></div></a><div class="sp"></div>
    <a class="pill" href="#requests" style="text-decoration:none">${T("רשימת נירדי", "Nirdi list")}</a><a class="pill" href="#words" style="text-decoration:none">${T("הגייה (לכל הטאבלטים)", "Pronunciation (all tablets)")}</a><a class="pill" href="#staff" style="text-decoration:none">${T("צוות", "Staff")}</a><button class="pill" id="langBtn">${EN ? "עברית" : "English"}</button><button class="pill" id="out">${T("יציאה", "Sign out")}</button></div></header>
    <div class="wrap" style="display:block;max-width:820px"><div class="ph"><h1>${T("כל הטאבלטים", "All tablets")}</h1><p>${T("לוחצים על טאבלט כדי לפתוח את ההגדרות שלו, בדיוק כמו שהמשפחה רואה.", "Tap a tablet to open its settings, exactly as its family sees them.")}</p></div>
    <p id="official" class="lead" style="margin:0 0 10px"></p>
    <div class="card" style="padding:6px 20px" id="list"><div class="empty"><span class="spin"></span></div></div>
    <div class="sec">${T("לכל הטאבלטים", "For all tablets")}</div>
    <div class="card" style="padding:6px 20px">
      <a class="sw" href="#requests" style="text-decoration:none;align-items:center;border-top:0">${icon("i-spark")}<div class="t"><b>${T("רשימת נירדי: תקלות ובקשות", "Nirdi list: bugs and requests")}</b><span>${T("כאן כותבים מה לא עבד ומצרפים סרטון. גם מה שאמרו לרינה בכל הטאבלטים.", "Write what didn't work and attach a video. Also what people told Rina on every tablet.")}</span></div>${icon("i-chev", 'style="color:var(--muted)' + (EN ? ";transform:scaleX(-1)" : "") + '"')}</a>
      <a class="sw" href="#words" style="text-decoration:none;align-items:center">${icon("i-spark")}<div class="t"><b>${T("הגייה של שמות ומילים", "How names and words are pronounced")}</b><span>${T("רשימה אחת לכל הטאבלטים, רק לצוות. הוספה, תיקון, מחיקה והיסטוריה.", "One list for every tablet, staff only. Add, fix, delete, history.")}</span></div>${icon("i-chev", 'style="color:var(--muted)' + (EN ? ";transform:scaleX(-1)" : "") + '"')}</a>
      <a class="sw" href="#staff" style="text-decoration:none;align-items:center">${icon("i-people")}<div class="t"><b>${T("צוות Nirdi", "Nirdi staff")}</b><span>${T("מי יכול להיכנס למסוף", "Who can sign in to the console")}</span></div>${icon("i-chev", 'style="color:var(--muted)' + (EN ? ";transform:scaleX(-1)" : "") + '"')}</a>
    </div></div>`;
  $("#langBtn").onclick = () => setLang(EN ? "he" : "en");
  $("#out").onclick = () => signOutAdmin();
  try {
    const r = await fetch(SERVER + "rina-console", { method: "POST", headers: { "content-type": "application/json", "x-rina-admin": S.admin }, body: '{"mode":"tablets"}' });
    const j = await r.json();
    if (!r.ok) { if (j.error === "admin_login") return signOutAdmin(true); throw new Error(); }
    const colors = ["#d9482b", "#5d4a5f", "#5f7f5c", "#b5654a", "#6b7fa8"];
    const gaps = (j.tablets || []).filter((t) => versionGap(t, j.official)).length;
    $("#official").innerHTML = j.official ? `${T("הגרסה הרשמית", "Official version")}: <b>${esc(j.official.version)}</b> · ${gaps ? `<b style="color:#a8321a">${T(gaps === 1 ? "טאבלט אחד לא בגרסה הרשמית" : `${gaps} טאבלטים לא בגרסה הרשמית`, gaps === 1 ? "1 tablet isn't on it" : `${gaps} tablets aren't on it`)}</b>` : T("כל הטאבלטים מעודכנים", "All tablets are up to date")}` : "";
    $("#list").innerHTML = (j.tablets || []).map((t, i) => {
      const h = health(t.last_seen), st = t.status || {}, gap = versionGap(t, j.official), off = t.active ? setupGaps(t) : [];
      return `<button class="tabletrow" data-id="${esc(t.id)}"><div class="av" style="background:${colors[i % colors.length]}">${esc((t.name || "?").trim()[0] || "?")}</div>
        <div class="nm" style="flex:1;min-width:0"><b style="display:block">${esc(t.name || T("ללא שם", "No name"))}</b>
        <span style="color:var(--muted);font-size:14px">${T("גרסה", "Version")} ${esc(t.app_version ?? "–")} · ${t.update_channel === "test" ? T("ערוץ בדיקה", "test channel") : T("ערוץ יציב", "stable channel")}${t.active ? "" : " · " + T("מושבת", "disabled")}</span>
        <div class="chips"><span class="chip ${h === "ok" ? "on" : "bad"}">${h === "ok" ? "●" : "○"} ${esc(ago(t.last_seen))}</span>${st.battery != null ? `<span class="chip">${T("סוללה", "Battery")} ${esc(st.battery)}%${st.charging ? " ⚡" : ""}</span>` : ""}${t.update_channel === "test" ? `<span class="chip test">${T("בדיקה", "Test")}</span>` : ""}${t.week ? `<span class="chip" title="${T("7 הימים האחרונים", "Last 7 days")}">${T("השבוע", "7 days")}: ${esc(t.week.conversations)} ${T("שיחות", "talks")} · ${esc(t.week.active_days)}/7 ${T("ימים", "days")}</span>` : ""}</div>
        ${gap ? `<div class="vergap"><b>${T("לא בגרסה הרשמית", "Not on the official version")}:</b> ${esc(gap)}</div>` : ""}${off.length ? `<div class="vergap"><b>${T("כבוי בטאבלט", "Off on the tablet")}:</b> ${off.map(esc).join(" · ")}</div>` : ""}</div>
        ${icon("i-chev", 'style="color:var(--muted)' + (EN ? ';transform:scaleX(-1)' : '') + '"')}</button>`;
    }).join("") || `<div class="empty">${T("אין טאבלטים.", "No tablets.")}</div>`;
    $$(".tabletrow").forEach((b) => b.onclick = () => { S.tablet = b.dataset.id; store.set("nirdi-tablet", S.tablet); S.info = null; location.hash = "#home"; });
  } catch { $("#list").innerHTML = `<div class="empty">${T("לא הצלחתי לטעון. נסו שוב.", "Couldn't load. Try again.")}</div>`; }
}

// ======================================================================
// Home
// ======================================================================
async function vHome(v) {
  const h = health(S.info.last_seen);
  const first = (S.name || "").trim();
  v.innerHTML = `
  <div class="card hello"><div class="ava" aria-hidden="true">${esc((displayName()[0] || "R"))}</div>
    <div><h1>${first ? T("שלום ", "Hello ") + esc(first) : T("שלום", "Hello")}</h1>
    <div class="meta">${esc(displayName())} · ${h === "ok" ? T("מחובר", "online") : T("לא מחובר", "offline")}, ${T("עודכן", "seen")} ${esc(ago(S.info.last_seen))}${S.info.app_version ? " · " + T("גרסה", "version") + " " + esc(S.info.app_version) : ""}${S.info.battery != null ? " · " + T("סוללה", "battery") + " " + esc(S.info.battery) + "%" : ""}</div></div></div>
  ${h === "dead" ? `<div class="note" style="margin-bottom:16px">${icon("i-alert")}<div><b>${T("הטאבלט לא התחבר כבר זמן מה.", "The tablet hasn't connected for a while.")}</b> ${T("כדאי לבדוק שהוא דולק ומחובר לחשמל ול-Wi-Fi. שינויים כאן יגיעו אליו כשיתחבר.", "Check that it is on, charging and on Wi-Fi. Changes made here reach it when it reconnects.")}</div></div>` : ""}
  <div class="tiles">
    ${tile("photos", "i-photo", T("תמונות", "Photos"))}${tile("people", "i-people", T("אנשי קשר וחירום", "Contacts & emergency"))}${tile("meds", "i-pill", T("תרופות", "Medications"))}
    ${tile("schedule", "i-cal", T("תוכן אישי", "Personal content"))}${tile("rina", "i-spark", T("איך רינה מתנהגת", "How Rina behaves"))}${tile("account", "i-key", T("קוד וגישה", "Code & access"), T("קישור אישי, החלפת קוד", "Personal link, change code"), " ")}
  </div>`;
  const fill = (k, line, tag, warn) => { const t = $(`[data-tile=${k}]`, v); if (!t) return; $(".v", t).textContent = line; $(".tag", t).textContent = tag || " "; $(".tag", t).classList.toggle("w", !!warn); };
  loadPhotos().then((p) => fill("photos", T(`${p.length} תמונות במסגרת`, `${p.length} photos in the frame`), p[0] ? T("אחרונה: ", "Latest: ") + (p[0].from || "") + " · " + shortDay(p[0].at) : "")).catch(() => {});
  loadContacts().then((c) => { const sos = c.filter((x) => x.emergency).map((x) => x.name); fill("people", T(`${c.length} אנשי קשר`, `${c.length} contacts`), sos.length ? T("בחירום: ", "Emergency: ") + sos.join(", ") : T("אף אחד לא מסומן לחירום", "Nobody marked for emergency"), true); }).catch(() => {});
  loadMeds().then((m) => { const n = nextDose(m.meds || []); const wk = weekStats(m.log || []); fill("meds", n ? T("הבאה: ", "Next: ") + n : T("אין רשימה עדיין", "No list yet"), wk.total ? T(`השבוע: ${wk.taken} מתוך ${wk.total} אושרו`, `This week: ${wk.taken} of ${wk.total} confirmed`) : "", wk.total && wk.taken < wk.total); }).catch(() => {});
  loadEvents().then((r) => { const on = (r.events || []).filter((e) => e.enabled); fill("schedule", on.length ? T(`${on.length} פעילים`, `${on.length} active`) : T("עוד לא הוגדר", "Not set yet"), ""); }).catch(() => {});
  Promise.all([loadTalk(), loadButtons()]).then(([t, b]) => fill("rina", t?.mode === "proactive" ? T("יוזמת", "Proactive") : t?.mode === "brief" ? T("עונה קצר ולעניין", "Short, to-the-point answers") : T("רק עונה כשפונים אליה", "Answers only when spoken to"), b?.enabled ? T("כפתורים גדולים: פעילים", "Big buttons: on") : "")).catch(() => {});
}
function tile(k, ic, title, line = "…", tag = " ") {
  return `<a class="tile" href="#${k}" data-tile="${k}"><div class="ic">${icon(ic)}</div><b>${esc(title)}</b><div class="v">${esc(line)}</div><div class="tag">${esc(tag)}</div></a>`;
}
function shortDay(iso) {
  if (!iso) return "";
  const d = new Date(iso), today = new Date();
  const diff = Math.round((new Date(today.toDateString()) - new Date(d.toDateString())) / 86400000);
  if (diff === 0) return T("היום", "today"); if (diff === 1) return T("אתמול", "yesterday");
  return d.toLocaleDateString(T("he-IL", "en-GB"), { day: "numeric", month: "numeric" });
}

// ======================================================================
// Photos
// ======================================================================
async function vPhotos(v) {
  v.innerHTML = `<div class="ph"><div class="row"><h1>${T("תמונות במסגרת", "Photos in the frame")}</h1><label class="btn coral" for="pf">${icon("i-plus")}${T("הוספת תמונות", "Add photos")}</label></div>
    <p>${T("תמונות שמעלים כאן מופיעות על הטאבלט תוך כמה דקות. אפשר לבחור כמה בבת אחת.", "Photos added here show on the tablet within a few minutes. You can pick several at once.")}</p></div>
    <input id="pf" type="file" accept="image/*" multiple hidden>
    <div class="drop" id="drop">${icon("i-photo", 'style="width:34px;height:34px;color:var(--coral)"')}<p>${T("גררו לכאן תמונות, או", "Drag photos here, or")}</p><label class="btn" for="pf">${T("בחירה מהטלפון או מהמחשב", "Choose from phone or computer")}</label><div class="msg" id="upMsg"></div></div>
    <div style="display:flex;align-items:center;gap:12px;margin:22px 0 12px;flex-wrap:wrap"><h2 style="flex:1" id="cnt">&nbsp;</h2>
      <div class="seg" role="group"><button class="on" data-f="all">${T("הכל", "All")}</button><button data-f="mine">${T("שהעליתי", "Mine")}</button></div></div>
    <div class="photos" id="grid"><div class="empty" style="grid-column:1/-1"><span class="spin"></span></div></div>`;
  let filter = "all";
  const draw = (photos) => {
    const list = filter === "mine" ? photos.filter((p) => S.name && p.from === S.name) : photos;
    $("#cnt", v).textContent = T(`${photos.length} תמונות`, `${photos.length} photos`);
    $("#grid", v).innerHTML = list.length ? list.map((p) => `<figure class="ph-it" style="margin:0"><img src="${esc(p.url)}" alt="" loading="lazy">
      <button class="x" data-id="${esc(p.id)}" aria-label="${T("הסרה מהטאבלט", "Remove from tablet")}">${icon("i-x")}</button>
      <figcaption class="by">${esc(p.from || "")}${p.from ? " · " : ""}${esc(shortDay(p.at))}</figcaption></figure>`).join("")
      : `<div class="empty" style="grid-column:1/-1">${T("עוד אין תמונות.", "No photos yet.")}</div>`;
    $$(".x", v).forEach((b) => b.onclick = async () => {
      if (!(await confirmSheet(T("להסיר את התמונה?", "Remove this photo?"), T("היא תרד מהמסגרת בטאבלט.", "It will leave the tablet's photo frame."), T("הסרה", "Remove"), true))) return;
      await photosApi({ mode: "remove", id: b.dataset.id }).catch(() => {});
      delete S.data.photos; draw(await loadPhotos());
    });
  };
  $$(".seg button", v).forEach((b) => b.onclick = async () => { filter = b.dataset.f; $$(".seg button", v).forEach((x) => x.classList.toggle("on", x === b)); draw(await loadPhotos()); });
  const upload = async (files) => {
    files = files.filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    let added = 0, dup = 0, failed = 0;
    const m = $("#upMsg", v);
    for (let i = 0; i < files.length; i++) {
      m.className = "msg"; m.innerHTML = `<span class="spin"></span> ` + esc(T(`מעלה ${i + 1} מתוך ${files.length}…`, `Uploading ${i + 1} of ${files.length}…`));
      try { const p = await preparePhoto(files[i]); const r = await photosApi({ mode: "upload", image: p.image, dhash: p.dhash, from: S.name || (asAdmin() ? "Nirdi" : "") }); r.duplicate ? dup++ : added++; }
      catch { failed++; }
    }
    const parts = [];
    if (added) parts.push(added === 1 ? T("תמונה אחת נוספה", "1 photo added") : T(`${added} תמונות נוספו`, `${added} photos added`));
    if (dup) parts.push(dup === 1 ? T("אחת כבר הייתה, לא הוספתי שוב", "1 was already there") : T(`${dup} כבר היו, לא הוספתי שוב`, `${dup} were already there`));
    if (failed) parts.push(failed === 1 ? T("אחת לא עלתה", "1 failed") : T(`${failed} לא עלו`, `${failed} failed`));
    m.className = "msg " + (failed ? "err" : "ok"); m.textContent = parts.join(". ") + ".";
    $("#pf", v).value = ""; delete S.data.photos; draw(await loadPhotos());
  };
  $("#pf", v).onchange = (e) => upload([...e.target.files]);
  const drop = $("#drop", v);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("dropping"); };
  drop.ondragleave = () => drop.classList.remove("dropping");
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("dropping"); upload([...e.dataTransfer.files]); };
  try { draw(await loadPhotos()); } catch { $("#grid", v).innerHTML = `<div class="empty" style="grid-column:1/-1">${T("לא הצלחתי לטעון.", "Couldn't load.")}</div>`; }
}
// Resize on the phone (long side 1920px, JPEG) so uploads are small and EXIF (incl. location) is dropped.
async function preparePhoto(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  const s = document.createElement("canvas"); s.width = 9; s.height = 8;
  const sx = s.getContext("2d"); sx.drawImage(bmp, 0, 0, 9, 8);
  const px = sx.getImageData(0, 0, 9, 8).data;
  const grey = (x, y) => { const i = (y * 9 + x) * 4; return px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114; };
  let bits = "";
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += grey(x, y) > grey(x + 1, y) ? "1" : "0";
  let dhash = "";
  for (let i = 0; i < 64; i += 4) dhash += parseInt(bits.slice(i, i + 4), 2).toString(16);
  const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
  const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result.split(",")[1]); r.readAsDataURL(blob); });
  return { image: b64, dhash };
}

// ======================================================================
// Contacts & emergency
// ======================================================================
const AV = ["#d9482b", "#5f7f5c", "#5d4a5f", "#b5654a", "#6b7fa8", "#a87d9a"];
const showPhone = (p) => (p && p.startsWith("972") ? "0" + p.slice(3) : p || "");
async function vPeople(v) {
  v.innerHTML = `<div class="ph"><div class="row"><h1>${T("אנשי קשר וחירום", "Contacts & emergency")}</h1><button class="btn coral" id="add">${icon("i-plus")}${T("איש קשר", "Contact")}</button></div>
    <p>${T("למי רינה יכולה לשלוח הודעה או להתקשר בוואטסאפ, למשל \"רינה, תתקשרי לאורנה\". היא תמיד שואלת \"לשלוח?\" או \"להתקשר?\" קודם.", "Who Rina can message or call on WhatsApp, e.g. \"Rina, call Sarah\". She always asks \"Send it?\" or \"Call?\" first.")}</p></div>
    <div class="card" id="list"><div class="empty"><span class="spin"></span></div></div>
    <div class="card"><h2>${T("כשאומרים \"רינה, עזרה\"", "When someone says \"Rina, help\"")}</h2>
      <p class="lead">${T("רינה שולחת הודעה לכל המסומנים \"בחירום\" ומתקשרת אליהם לפי הסדר ברשימה, עד שמישהו עונה (עד שני סבבים). אם אף אחד לא מסומן, היא מתקשרת לכל הרשימה.", "Rina messages everyone marked \"Emergency\" and calls them in list order until someone answers (up to two rounds). If nobody is marked, she calls the whole list.")}</p>
      <div class="note">${icon("i-alert")}<div><b>${T("לטאבלט אין כרטיס SIM,", "The tablet has no SIM card,")}</b> ${T("ולכן הוא לא יכול לחייג למד״א (101). זו תוספת, לא תחליף ללחצן מצוקה.", "so it cannot dial emergency services. This is an extra, not a replacement for a medical alert button.")}</div></div>
      ${helpBox(T("איך בודקים בלי להבהיל?", "How to test without alarming anyone?"), T("אומרים לרינה \"בדיקת חירום\". היא עוברת על כל השלבים ושולחת הודעה שמסומנת כבדיקה.", "Say \"Rina, emergency test\". She runs every step and marks the message as a test."))}
      ${helpBox(T("מה זה \"עונה לבד\"?", "What is \"Auto-answer\"?"), T("כשהאדם הזה מתקשר בוואטסאפ, רינה עונה בעצמה אחרי כמה צלצולים, בלי שצריך לגעת בטאבלט. השם צריך להיות כמו בוואטסאפ, או שהמספר יתאים.", "When this person calls on WhatsApp, Rina answers by herself after a few rings, no touch needed. The name must match WhatsApp, or the number must match."))}
    </div>`;
  let list;
  try { list = (await loadContacts()).map((c) => ({ ...c })); } catch { $("#list", v).innerHTML = `<div class="empty">${T("לא הצלחתי לטעון.", "Couldn't load.")}</div>`; return; }
  const save = async (next) => {
    const r = await eventsApi({ mode: "contacts_save", contacts: next.map((c) => ({ name: c.name, phone: c.phone, auto_answer: !!c.auto_answer, emergency: !!c.emergency })) });
    const dropped = next.length - (r.contacts || []).length;
    S.data.contacts = r.contacts || []; list = S.data.contacts.map((c) => ({ ...c })); draw();
    toast(dropped ? T(`נשמר, אבל ${dropped} בלי שם או מספר תקין לא נשמרו.`, `Saved, but ${dropped} without a name or valid number were skipped.`) : SAVED(), dropped);
  };
  const draw = () => {
    let sosN = 0;
    $("#list", v).innerHTML = list.length ? list.map((c, i) => {
      const n = c.emergency ? ++sosN : 0;
      return `<div class="person"><div class="order"><button data-up="${i}" aria-label="${T("למעלה", "Up")}" ${i ? "" : "disabled"}>${icon("i-up")}</button><button data-down="${i}" aria-label="${T("למטה", "Down")}" ${i < list.length - 1 ? "" : "disabled"}>${icon("i-down")}</button></div>
      <div class="av" style="background:${AV[i % AV.length]}">${esc((c.name || "?")[0])}</div>
      <div class="nm"><b>${esc(c.name)}</b><span>${esc(showPhone(c.phone))}</span><div class="chips">
        <span class="chip ${c.auto_answer ? "on" : ""}">${c.auto_answer ? "✓ " : ""}${T("עונה לבד", "Auto-answer")}</span>
        <span class="chip sos ${c.emergency ? "on" : ""}">${c.emergency ? "✓ " : ""}${T("בחירום", "Emergency")}${n ? " · " + n : ""}</span></div></div>
      <button class="ibtn" data-edit="${i}" aria-label="${T("עריכה", "Edit")}">${icon("i-edit")}</button></div>`;
    }).join("") : `<div class="empty">${T("עוד אין אנשי קשר. הוסיפו את מי שרינה צריכה להכיר.", "No contacts yet. Add the people Rina should know.")}</div>`;
    $$("[data-edit]", v).forEach((b) => b.onclick = () => edit(+b.dataset.edit));
    const move = async (i, d) => { const n = list.slice(); [n[i], n[i + d]] = [n[i + d], n[i]]; try { await save(n); } catch { toast(FAILED(), true); } };
    $$("[data-up]", v).forEach((b) => b.onclick = () => move(+b.dataset.up, -1));
    $$("[data-down]", v).forEach((b) => b.onclick = () => move(+b.dataset.down, 1));
  };
  const edit = (i) => {
    const c = i >= 0 ? list[i] : { name: "", phone: "", auto_answer: false, emergency: false };
    sheet(`<div style="display:flex;align-items:center;margin-bottom:16px"><h2 style="flex:1">${i >= 0 ? esc(c.name) : T("איש קשר חדש", "New contact")}</h2><button class="ibtn" data-close aria-label="${T("סגירה", "Close")}">${icon("i-x")}</button></div>
      <div class="field"><label for="cn">${T("שם, כמו שהוא מופיע בוואטסאפ", "Name, as it appears in WhatsApp")}</label><input id="cn" value="${esc(c.name)}" placeholder="${T("למשל אייל", "e.g. Sarah")}"></div>
      <div class="field"><label for="cp">${T("טלפון", "Phone")}</label><input id="cp" type="tel" dir="ltr" value="${esc(showPhone(c.phone))}" placeholder="050-1234567"></div>
      <div class="sw"><div class="t"><b>${T("עונה לבד", "Auto-answer")}</b><span>${T("כשמתקשרים ממנו בוואטסאפ, רינה עונה אחרי כמה צלצולים", "When they call on WhatsApp, Rina answers after a few rings")}</span></div>${toggle('id="ca"', c.auto_answer)}</div>
      <div class="sw"><div class="t"><b>${T("בחירום", "Emergency")}</b><span>${T("מקבל הודעה ושיחה כשאומרים \"רינה, עזרה\". הסדר נקבע לפי הרשימה.", "Gets a message and a call on \"Rina, help\". Order follows the list.")}</span></div>${toggle('id="ce"', c.emergency)}</div>
      <div class="msg err" id="cm"></div>
      <div style="display:flex;gap:10px;margin-top:10px"><button class="btn coral" style="flex:1" id="cs">${T("שמירה", "Save")}</button>${i >= 0 ? `<button class="btn quiet" id="cd">${T("מחיקה", "Delete")}</button>` : ""}</div>`, (b) => {
      $("#cs", b).onclick = async () => {
        const n = { name: $("#cn", b).value.trim(), phone: $("#cp", b).value.trim(), auto_answer: $("#ca", b).checked, emergency: $("#ce", b).checked };
        if (!n.name || !n.phone) { $("#cm", b).textContent = T("צריך שם ומספר טלפון.", "A name and a phone number are needed."); return; }
        const next = list.slice(); i >= 0 ? (next[i] = n) : next.push(n);
        $("#cs", b).disabled = true;
        try { await save(next); closeSheet(); } catch { $("#cs", b).disabled = false; $("#cm", b).textContent = FAILED(); }
      };
      if (i >= 0) $("#cd", b).onclick = async () => { const next = list.filter((_, k) => k !== i); try { await save(next); closeSheet(); } catch { $("#cm", b).textContent = FAILED(); } };
    });
  };
  $("#add", v).onclick = () => edit(-1);
  draw();
}

// ======================================================================
// Medications
// ======================================================================
function nextDose(meds) {
  const now = new Date(), hm = now.toTimeString().slice(0, 5);
  const all = meds.flatMap((m) => (m.times || []).map((t) => ({ t, name: m.name }))).sort((a, b) => a.t.localeCompare(b.t));
  if (!all.length) return "";
  const n = all.find((x) => x.t > hm) || all[0];
  return `${n.name.split(" ")[0]} ${T("ב-", "at ")}${n.t}`;
}
function weekStats(log) {
  const slots = {}; for (const l of log) { const k = new Date(l.at).toDateString() + l.slot; if (slots[k] !== "taken") slots[k] = l.status; }
  const v = Object.values(slots); return { total: v.length, taken: v.filter((x) => x === "taken").length };
}
/** Reminders, the round button and the family alert. Each change is saved at once, apart from the list's own Save. */
async function medSettings(v) {
  const box = $("#medSet", v);
  let r, contacts;
  try { [r, contacts] = await Promise.all([eventsApi({ mode: "meds_settings_get" }), loadContacts()]); }
  catch { box.innerHTML = `<div class="empty">${T("לא הצלחתי לטעון את ההגדרות.", "Couldn't load the settings.")}</div>`; return; }
  // Nothing saved yet: what the tablet does by default.
  let s = r.settings || { remind: true, button: !!r.proactive, alert: !!r.proactive, notify: "" };
  let msg = "";
  const draw = () => {
    const names = [...new Set([s.notify, ...contacts.map((c) => c.name)])].filter(Boolean);
    const sw = (key, title, text, off) => `<div class="sw"><div class="t"><b>${title}</b><span>${text}</span></div>${toggle(`data-ms="${key}" aria-label="${title}" ${off ? "disabled" : ""}`, s[key] && !off)}</div>`;
    const noWay = !s.remind && !s.button;
    box.innerHTML = `<h2>${T("איך מוודאים שהתרופה נלקחה", "Making sure they were taken")}</h2><p class="lead">${T("עובד בכל מצב של רינה, גם כשהיא רק עונה.", "Works in every mode, also when Rina only answers.")}</p>
      ${sw("remind", T("תזכורת בקול", "Spoken reminders"), T("בשעת התרופה, ועוד פעמיים בהפרש של רבע שעה אם לא אושר", "At the time, and twice more 15 minutes apart if not confirmed"))}
      ${sw("button", T("כפתור עגול ״לקחתי״ על המסך", "Round \"I took it\" button on the screen"), T("מופיע חצי שעה לפני הזמן. אחרי לחיצה הופך ל״✓ נלקחו ב-8:05״", "Shows half an hour before the time. After a press it turns into \"✓ Taken at 8:05\""))}
      ${sw("alert", T("הודעה למשפחה כשלא אושר", "Tell the family when not confirmed"), noWay ? T("צריך תזכורת או כפתור כדי שיהיה איך לאשר", "Needs reminders or the button, so there is a way to confirm") : T("וואטסאפ כחצי שעה אחרי הזמן. אם אושר אחר כך, מגיע עדכון. נשלח מהטאבלט, אז הוא צריך להיות דלוק ומחובר", "A WhatsApp about half an hour after the time, and an update if it's confirmed later. Sent by the tablet, so it must be on and online"), noWay)}
      ${s.alert && !noWay ? `<div class="field" style="margin-top:10px"><label for="msTo">${T("למי לשלוח", "Send to")}</label><select id="msTo"><option value="" ${s.notify ? "" : "selected"}>${T("מי שמקבל את שאר ההודעות למשפחה", "Whoever gets the other family messages")}</option>${names.map((n) => `<option value="${esc(n)}" ${n === s.notify ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>` : ""}
      <div class="msg" role="status" style="margin-top:8px">${msg}</div>`;
    $$("[data-ms]", box).forEach((c) => c.onchange = () => save({ [c.dataset.ms]: c.checked }));
    const to = $("#msTo", box); if (to) to.onchange = () => save({ notify: to.value });
  };
  const save = async (change) => {
    const before = s; s = { ...s, ...change }; msg = T("שומר…", "Saving…"); draw();
    try { s = (await eventsApi({ mode: "meds_settings_save", settings: s, by: S.name })).settings; msg = T("נשמר. מגיע לטאבלט תוך כמה דקות.", "Saved. Reaches the tablet within a few minutes."); }
    catch { s = before; msg = T("לא נשמר. נסו שוב.", "Not saved. Try again."); }
    draw();
  };
  draw();
}
async function vMeds(v) {
  v.innerHTML = `<div class="ph"><div class="row"><h1>${T("תרופות", "Medications")}</h1><label class="btn ghost" for="mp">${icon("i-camera")}${T("צילום רשימה מקופת החולים", "Photograph the medication list")}</label></div>
    <p>${T("רשימת התרופות, השעות, ואיך רינה מוודאת שהן נלקחו.", "The medicines, their times, and how Rina checks that they were taken.")}</p></div>
    <input id="mp" type="file" accept="image/*" capture="environment" hidden>
    <div class="msg" id="readMsg" style="margin:-6px 0 10px"></div>
    <div class="grid2"><div class="card" id="listCard"><div class="empty"><span class="spin"></span></div></div>
    <div class="card"><h2>${T("השבוע האחרון", "Last 7 days")}</h2><p class="lead">${T("האם אושר שהתרופה נלקחה, לפי תזכורת.", "Whether each reminder was confirmed as taken.")}</p><div id="week"></div></div></div>
    <div class="card" id="medSet"></div>`;
  medSettings(v);
  let m;
  try { m = await loadMeds(); } catch { $("#listCard", v).innerHTML = `<div class="empty">${T("לא הצלחתי לטעון.", "Couldn't load.")}</div>`; return; }
  const meds = m.meds || [];
  const showList = () => {
    const f = m.findings || [];
    $("#listCard", v).innerHTML = `<div style="display:flex;align-items:center"><h2 style="flex:1">${T("הרשימה", "The list")}</h2><button class="link" id="ed">${meds.length ? T("עריכה", "Edit") : ""}</button></div>
      <div style="margin-top:8px">${meds.length ? meds.map((x) => `<div class="med"><div class="pillic">${icon("i-pill")}</div><div class="nm"><b>${esc(x.name)}</b><span>${esc([x.dose, x.with_food, x.purpose].filter(Boolean).join(" · "))}</span></div>
        <div class="times">${(x.times || []).length ? x.times.map((t) => `<span class="time">${esc(t)}</span>`).join("") : `<span class="chip">${T("בלי שעה", "No time")}</span>`}</div></div>`).join("")
        : `<div class="empty">${T("עוד אין רשימה. צלמו את רשימת התרופות מקופת החולים, או ", "No list yet. Photograph the medication list, or ")}<button class="link" id="ed2">${T("הקלידו ידנית", "type it in")}</button>.</div>`}</div>
      ${f.length ? `<div class="find"><b>${T("כדאי לשאול את הרופא:", "Worth asking the doctor:")}</b>${f.map((x) => `<div style="margin-top:6px"><b style="color:var(--ink)">${esc((x.meds || []).join(" + "))}</b> · ${esc(x.note)}</div>`).join("")}
        <small style="color:var(--muted);display:block;margin-top:6px">${T("בדיקה אוטומטית לפי מידע כללי. לא מחליפה רופא או רוקח, ואין לשנות טיפול בלי להתייעץ.", "An automatic check from general information. Not a substitute for a doctor or pharmacist; don't change treatment without asking.")}</small></div>`
        : meds.length && !m.checked_at ? `<p class="msg err" style="margin-top:12px">${T("הרשימה נשמרה, אבל בדיקת השילובים בין התרופות לא הושלמה. כדי לנסות שוב: עריכה, ואז שמירה.", "The list is saved, but the check of how the medicines go together didn't finish. To try again: Edit, then Save.")}</p>`
        : meds.length ? `<p class="lead" style="margin-top:12px">${T("בבדיקת השילובים לא נמצא משהו מיוחד.", "The combination check found nothing special.")}</p>` : ""}`;
    $("#ed", v).onclick = () => editor(meds);
    $("#ed2", v)?.addEventListener("click", () => editor([]));
  };
  const editor = (rows, note) => {
    const row = (x) => `<div class="medrow"><input class="f-name" placeholder="${T("שם התרופה והחוזק", "Name and strength")}" value="${esc(x.name)}">
      <div class="row2"><input class="f-dose" placeholder="${T("כמה (למשל כדור 1)", "How much (e.g. 1 tablet)")}" value="${esc(x.dose)}"><input class="f-times ltr" placeholder="08:00, 20:00" value="${esc((x.times || []).join(", "))}"></div>
      <div class="row2"><input class="f-food" placeholder="${T("לפני/עם/אחרי האוכל", "Before/with/after food")}" value="${esc(x.with_food)}"><button class="btn quiet f-del" type="button">${T("מחיקה", "Delete")}</button></div></div>`;
    $("#listCard", v).innerHTML = `<h2>${T("עריכת הרשימה", "Edit the list")}</h2>${note ? `<p class="msg ok">${esc(note)}</p>` : ""}
      <p class="lead">${T("בדקו כל שורה מול הרשימה המקורית. שעות כמו 08:00, 20:00. בלי שעה = בלי תזכורת.", "Check each line against the original. Times like 08:00, 20:00. No time = no reminder.")}</p>
      <div id="rows">${rows.map(row).join("")}</div><button class="btn quiet" id="addRow">${icon("i-plus")}${T("תרופה", "Medication")}</button>`;
    $("#addRow", v).onclick = () => { $("#rows", v).insertAdjacentHTML("beforeend", row({})); markDirty(); };
    $("#rows", v).onclick = (e) => { if (e.target.closest(".f-del")) { e.target.closest(".medrow").remove(); markDirty(); } };
    $("#rows", v).oninput = () => markDirty();
    const markDirty = () => setDirty(T("רשימת התרופות לא נשמרה", "The medication list is not saved"), async () => {
      const list = $$(".medrow", v).map((el) => ({ name: $(".f-name", el).value.trim(), dose: $(".f-dose", el).value.trim(),
        times: $(".f-times", el).value.split(/[,\s]+/).map((t) => t.trim()).filter(Boolean).map((t) => (/^\d:\d\d$/.test(t) ? "0" + t : t)),
        with_food: $(".f-food", el).value.trim(), purpose: "" })).filter((x) => x.name);
      const bad = list.find((x) => x.times.some((t) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)));
      if (bad) { const e = new Error("check"); e.detail = T(`שעה לא תקינה אצל ${bad.name}. כתבו למשל 08:00.`, `Invalid time for ${bad.name}. Write e.g. 08:00.`); throw e; }
      await medsApi({ mode: "save", meds: list, from: S.name });
      delete S.data.meds; setTimeout(() => vMeds(v), 50);
    });
    markDirty();
  };
  $("#mp", v).onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const msg = $("#readMsg", v); msg.className = "msg"; msg.innerHTML = `<span class="spin"></span> ` + esc(T("קורא את הרשימה… (עד דקה)", "Reading the list… (up to a minute)"));
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas"); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.9));
      const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result.split(",")[1]); r.readAsDataURL(blob); });
      const r = await medsApi({ mode: "read", image: b64 });
      msg.textContent = "";
      if (r.meds?.length) editor(r.meds, T(`זיהיתי ${r.meds.length} תרופות. בדקו כל שורה לפני השמירה.`, `Found ${r.meds.length} medications. Check each line before saving.`));
      else { msg.className = "msg err"; msg.textContent = T("לא הצלחתי לקרוא. נסו צילום ישר וחד יותר.", "Couldn't read it. Try a straighter, sharper photo."); }
    } catch { msg.className = "msg err"; msg.textContent = T("הקריאה נכשלה. נסו שוב.", "Reading failed. Try again."); }
    e.target.value = "";
  };
  // Week grid: rows = reminder times, columns = last 7 days.
  const times = [...new Set(meds.flatMap((x) => x.times || []))].sort();
  const log = m.log || [];
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return d; });
  const cell = (d, t) => {
    const hits = log.filter((l) => l.slot === t && new Date(l.at).toDateString() === d.toDateString());
    if (hits.some((l) => l.status === "taken")) return `<div class="c ok" title="${T("נלקחה", "Taken")}">✓</div>`;
    if (hits.length) return `<div class="c no" title="${T("לא אושרה", "Not confirmed")}">✕</div>`;
    return `<div class="c na"></div>`;
  };
  const dn = (d) => d.toLocaleDateString(T("he-IL", "en-GB"), { weekday: "short" });
  $("#week", v).innerHTML = times.length ? `<div class="week"><div></div>${days.map((d) => `<div class="h">${esc(dn(d))}</div>`).join("")}
    ${times.map((t) => `<div class="s ltr">${esc(t)}</div>` + days.map((d) => cell(d, t)).join("")).join("")}</div>
    <div class="legend"><span><i class="c ok" style="display:inline-block;width:12px;height:12px;vertical-align:middle"></i> ${T("נלקחה", "Taken")}</span><span><i class="c no" style="display:inline-block;width:12px;height:12px;vertical-align:middle"></i> ${T("לא אושרה", "Not confirmed")}</span><span><i class="c na" style="display:inline-block;width:12px;height:12px;vertical-align:middle"></i> ${T("אין מידע", "No data")}</span></div>`
    : `<div class="empty">${T("עוד אין תזכורות.", "No reminders yet.")}</div>`;
  showList();
}

// ======================================================================
// Personal content (weekly program, Shabbat, holidays, birthdays)
// ======================================================================
const HOLIDAYS = [
  ["rosh_hashana", "ראש השנה", "שנה טובה, תפוח בדבש, הנה באה השנה", "Rosh Hashanah", "Rosh Hashanah songs"],
  ["sukkot", "סוכות", "סוכה לי סוכה, ושאבתם מים בששון, שמחת תורה", "Sukkot", "Sukkot songs"],
  ["hanukkah", "חנוכה", "מעוז צור, סביבון סוב סוב סוב, באנו חושך לגרש, חנוכה חג יפה, נר לי נר לי, מי ימלל", "Hanukkah", "Hanukkah songs, Maoz Tzur"],
  ["tu_bishvat", "ט״ו בשבט", "השקדייה פורחת, ט״ו בשבט הגיע", "Tu BiShvat", "Tu BiShvat songs"],
  ["purim", "פורים", "שושנת יעקב, ליצן קטן, חג פורים חג פורים", "Purim", "Purim songs"],
  ["pesach", "פסח", "מה נשתנה, דיינו, אחד מי יודע, חד גדיא", "Passover", "Passover songs, Dayenu, Chad Gadya"],
  ["independence", "יום העצמאות", "ירושלים של זהב, הבאנו שלום עליכם, אנחנו שנינו מאותו הכפר, שיר לשלום", "Israel Independence Day", "Israeli songs, Jerusalem of Gold"],
  ["shavuot", "שבועות", "סלינו על כתפינו, ביכורים", "Shavuot", "Shavuot songs"],
];
const DAYS = () => (EN ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] : ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"]);
const MONTHS = () => (EN ? ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
  : ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"]);
const SHABBAT_Q = () => T("שלום עליכם, לכה דודי, יום זה לישראל, יה ריבון", "Shalom Aleichem, Lecha Dodi, Shabbat songs");
const fmtDate = (d) => { try { return new Date(d + "T12:00:00").toLocaleDateString(T("he-IL", "en-GB"), { day: "numeric", month: "long" }); } catch { return d; } };

async function vSchedule(v) {
  v.innerHTML = `<div class="ph"><div class="row"><h1>${T("תוכן אישי", "Personal content")}</h1><button class="btn coral" id="add">${icon("i-plus")}${T("הוספה", "Add")}</button></div>
    <p>${T("תוכנית קבועה בשבוע, מוזיקה לפני חגים ושבת, וימי הולדת. משפחה או מטפל יכולים לקבוע את זה מכל מקום. רינה אף פעם לא קוטעת שיחה ולא מנגנת בלילה.", "A weekly program, music before holidays and Shabbat, and birthdays. Family or a therapist can set this from anywhere. Rina never interrupts a conversation and doesn't play at night.")}</p></div>
    <div class="card" id="list"><div class="empty"><span class="spin"></span></div></div>`;
  let r;
  try { r = await loadEvents(); } catch { $("#list", v).innerHTML = `<div class="empty">${T("לא הצלחתי לטעון.", "Couldn't load.")}</div>`; return; }
  const dates = Object.fromEntries((r.holidays || []).map((h) => [h.key, h.date]));
  // Working copy: every holiday + Shabbat always present (off by default), like the old page.
  let ev = (r.events || []).map((e) => ({ ...e }));
  for (const [key, , q, , qEn] of HOLIDAYS) if (!ev.find((e) => e.kind === "holiday" && e.holiday === key)) ev.push({ kind: "holiday", holiday: key, enabled: false, days_before: 7, at_time: "11:00", minutes: 15, query: EN ? qEn : q });
  if (!ev.find((e) => e.kind === "shabbat")) ev.push({ kind: "shabbat", enabled: false, minutes: 30, query: SHABBAT_Q() });
  const markDirty = () => setDirty(T("התוכן האישי לא נשמר", "Personal content is not saved"), async () => {
    const bad = ev.find((e) => e.kind === "weekly" && (!e.name || !e.weekdays || !e.query)) || ev.find((e) => e.kind === "birthday" && (!e.name || !e.day));
    if (bad) { const e = new Error("check"); e.detail = bad.kind === "weekly" ? T("בכל תוכן קבוע צריך שם, ימים ומה לנגן.", "Each weekly item needs a name, days and what to play.") : T("בכל יום הולדת צריך שם, יום וחודש.", "Each birthday needs a name, a day and a month."); throw e; }
    const res = await eventsApi({ mode: "save", events: ev, lang: T("he", "en") });
    delete S.data.events; if (res.events) S.data.events = { ...r, events: res.events };
  });
  const hName = (key) => { const h = HOLIDAYS.find((x) => x[0] === key); return h ? (EN ? h[3] : h[1]) : key; };
  const draw = () => {
    const sec = (title, items) => items.length ? `<div class="sec">${title}</div>` + items.join("") : "";
    const row = (e, i, whenBig, whenSmall, title, sub) => `<div class="ev ${e.enabled === false ? "off" : ""}" data-i="${i}"><div class="when"><b>${esc(whenBig)}</b><small>${esc(whenSmall)}</small></div>
      <div class="nm"><b>${esc(title)}</b><span>${esc(sub)}</span></div>${toggle(`data-on="${i}" aria-label="${T("פעיל", "On")}"`, e.enabled !== false)}</div>`;
    const idx = (e) => ev.indexOf(e);
    const weekly = ev.filter((e) => e.kind === "weekly").map((e) => row(e, idx(e), e.at_time || "", String(e.weekdays || "").split(",").filter(Boolean).map((d) => DAYS()[+d]).join(" "), e.name || T("ללא שם", "No name"), `${e.query || ""} · ${e.minutes || 60} ${T("דק׳", "min")}${e.fresh ? " · " + T("רק תוכן חדש", "recent only") : ""}`));
    const sh = ev.filter((e) => e.kind === "shabbat").map((e) => row(e, idx(e), String(e.minutes || 30), T("דק׳ לפני", "min before"), T("שירי שבת", "Shabbat songs"), T("לפני הדלקת נרות · ", "Before candle lighting · ") + (e.query || "")));
    const hol = ev.filter((e) => e.kind === "holiday").map((e) => row(e, idx(e), String(e.days_before ?? 7), T("ימים לפני", "days before"), hName(e.holiday), `${dates[e.holiday] ? fmtDate(dates[e.holiday]) + " · " : ""}${e.at_time || ""} · ${e.minutes || 15} ${T("דק׳", "min")}`));
    const bd = ev.filter((e) => e.kind === "birthday").map((e) => { const [mm, dd] = String(e.day || "").split("-"); return row(e, idx(e), dd && mm ? `${+dd}.${+mm}` : "?", e.year ? String(e.year) : "", e.name || "", `${e.query || ""} · ${e.at_time || ""}`); });
    $("#list", v).innerHTML = sec(T("כל שבוע", "Every week"), weekly) + sec(T("שבת וחגים", "Shabbat & holidays"), [...sh, ...hol]) + sec(T("ימי הולדת", "Birthdays"), bd) || `<div class="empty">—</div>`;
    $$("[data-on]", v).forEach((c) => { c.onclick = (e) => e.stopPropagation(); c.onchange = () => { ev[+c.dataset.on].enabled = c.checked; draw(); markDirty(); }; });
    $$(".ev", v).forEach((el) => el.onclick = (e) => { if (!e.target.closest(".tg")) edit(+el.dataset.i); });
  };
  const edit = (i) => {
    const e = ev[i], k = e.kind;
    const f = (id, label, val, type = "text", extra = "") => `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="${type}" value="${esc(val ?? "")}" ${extra}></div>`;
    let body = "";
    if (k === "weekly") {
      const on = String(e.weekdays || "").split(",");
      body = f("e-name", T("מה זה", "What it is"), e.name, "text", `placeholder="${T("למשל קונצרט קלאסי", "e.g. classical concert")}"`) +
        `<div class="field"><label>${T("באילו ימים", "Which days")}</label><div class="days">${DAYS().map((d, n) => `<label><input type="checkbox" class="e-day" value="${n}" ${on.includes(String(n)) ? "checked" : ""}><span>${d}</span></label>`).join("")}</div></div>` +
        `<div class="row2">${f("e-time", T("בשעה", "At"), e.at_time || "20:00", "time")}${f("e-min", T("כמה דקות", "Minutes"), e.minutes || 60, "number", 'min="5" max="120"')}</div>` +
        f("e-q", T("מה לנגן (חיפוש ביוטיוב)", "What to play (YouTube search)"), e.query, "text", `placeholder="${T("למשל קונצרט פסנתר שופן", "e.g. Chopin piano concert")}"`) +
        `<div class="sw"><div class="t"><b>${T("רק תוכן חדש", "Only recent content")}</b><span>${T("מהשבוע האחרון, לחדשות ואקטואליה", "From the last week, for news and current affairs")}</span></div>${toggle('id="e-fresh"', e.fresh)}</div>`;
    } else if (k === "holiday") {
      body = `<p class="lead">${dates[e.holiday] ? fmtDate(dates[e.holiday]) : ""}</p><div class="row3">${f("e-days", T("ימים לפני", "Days before"), e.days_before ?? 7, "number", 'min="0" max="30"')}${f("e-time", T("בשעה", "At"), e.at_time || "11:00", "time")}${f("e-min", T("דקות", "Minutes"), e.minutes || 15, "number", 'min="5" max="120"')}</div>` + f("e-q", T("מה לנגן", "What to play"), e.query);
    } else if (k === "shabbat") {
      body = `<p class="lead">${T("מתחיל לפני הדלקת הנרות ועוצר בהדלקה.", "Starts before candle lighting and stops at lighting time.")}</p>` + f("e-min", T("כמה דקות לפני", "Minutes before"), e.minutes || 30, "number", 'min="5" max="120"') + f("e-q", T("מה לנגן", "What to play"), e.query);
    } else {
      const [mm, dd] = String(e.day || "").split("-").map((x) => +x || 0);
      body = f("e-name", T("של מי", "Whose"), e.name, "text", `placeholder="${T("למשל אורנה", "e.g. Sarah")}"`) +
        `<div class="row3"><div class="field"><label for="e-d">${T("יום", "Day")}</label><select id="e-d"><option value=""></option>${Array.from({ length: 31 }, (_, n) => `<option ${dd === n + 1 ? "selected" : ""}>${n + 1}</option>`).join("")}</select></div>
        <div class="field"><label for="e-m">${T("חודש", "Month")}</label><select id="e-m"><option value=""></option>${MONTHS().map((n, x) => `<option value="${x + 1}" ${mm === x + 1 ? "selected" : ""}>${n}</option>`).join("")}</select></div>
        ${f("e-y", T("שנת לידה", "Birth year"), e.year || "", "number", `min="1900" max="${new Date().getFullYear()}" placeholder="${T("לא חובה", "optional")}"`)}</div>
        <div class="row2">${f("e-time", T("בשעה", "At"), e.at_time || "09:00", "time")}${f("e-min", T("דקות", "Minutes"), e.minutes || 15, "number", 'min="5" max="120"')}</div>` +
        f("e-q", T("מה לנגן", "What to play"), e.query || T("היום יום הולדת, יום הולדת שמח", "Happy Birthday song"));
    }
    const title = k === "weekly" ? (e.name || T("תוכן קבוע", "Weekly item")) : k === "holiday" ? hName(e.holiday) : k === "shabbat" ? T("שירי שבת", "Shabbat songs") : (e.name || T("יום הולדת", "Birthday"));
    sheet(`<div style="display:flex;align-items:center;margin-bottom:12px"><h2 style="flex:1">${esc(title)}</h2><button class="ibtn" data-close aria-label="${T("סגירה", "Close")}">${icon("i-x")}</button></div>${body}
      <div class="msg err" id="em"></div><div style="display:flex;gap:10px;margin-top:8px"><button class="btn coral" style="flex:1" id="es">${T("אישור", "Done")}</button>${k === "weekly" || k === "birthday" ? `<button class="btn quiet" id="ed">${T("מחיקה", "Delete")}</button>` : ""}</div>`, (b) => {
      const g = (id) => $("#" + id, b);
      $("#es", b).onclick = () => {
        if (g("e-name")) e.name = g("e-name").value.trim();
        if (g("e-time")) e.at_time = g("e-time").value;
        if (g("e-min")) e.minutes = +g("e-min").value || e.minutes;
        if (g("e-q")) e.query = g("e-q").value.trim();
        if (g("e-days")) e.days_before = +g("e-days").value;
        if (k === "weekly") { e.weekdays = $$(".e-day:checked", b).map((c) => c.value).join(","); e.fresh = g("e-fresh").checked; if (!e.name || !e.weekdays || !e.query) { g("em").textContent = T("צריך שם, ימים ומה לנגן.", "A name, days and what to play are needed."); return; } }
        if (k === "birthday") {
          const dd = +g("e-d").value, mm = +g("e-m").value;
          if (!e.name || !dd || !mm || dd > new Date(2000, mm, 0).getDate()) { g("em").textContent = T("צריך שם, יום וחודש (תאריך שקיים).", "A name, a day and a month (a real date) are needed."); return; }
          e.day = String(mm).padStart(2, "0") + "-" + String(dd).padStart(2, "0"); e.year = +g("e-y").value || 0;
        }
        if (e.enabled === undefined) e.enabled = true;
        closeSheet(); draw(); markDirty();
      };
      g("ed")?.addEventListener("click", () => { ev.splice(i, 1); closeSheet(); draw(); markDirty(); });
    });
  };
  $("#add", v).onclick = () => sheet(`<div style="display:flex;align-items:center;margin-bottom:12px"><h2 style="flex:1">${T("מה להוסיף?", "Add what?")}</h2><button class="ibtn" data-close aria-label="${T("סגירה", "Close")}">${icon("i-x")}</button></div>
    <button class="btn quiet block" id="aw" style="margin-bottom:10px">${icon("i-cal")}${T("תוכן קבוע בשבוע", "Weekly program item")}</button>
    <button class="btn quiet block" id="ab">${icon("i-spark")}${T("יום הולדת", "Birthday")}</button>`, (b) => {
    $("#aw", b).onclick = () => { ev.unshift({ kind: "weekly", enabled: true, name: "", weekdays: "", at_time: "20:00", minutes: 60, query: "", fresh: false }); closeSheet(); edit(0); };
    $("#ab", b).onclick = () => { ev.push({ kind: "birthday", enabled: true, name: "", day: "", year: 0, at_time: "09:00", minutes: 15, query: T("היום יום הולדת, יום הולדת שמח", "Happy Birthday song") }); closeSheet(); edit(ev.length - 1); };
  });
  draw();
}

// ======================================================================
// How Rina behaves (talk mode + big buttons)
// ======================================================================
const TALK_DEFAULTS = { mode: "responsive", topics: { morning: true, calendar: true, whatsapp: true, weather: true, quiet_check: true, summary: false },
  max_per_day: 4, quiet_from: "14:00", quiet_to: "16:00", ask_first: true, notify: "", check_by: "11:00", summary_at: "20:00" };
const BTN_COLORS = ["#2E7D32", "#1565C0", "#EF6C00", "#C62828"];
const BTN_ACTIONS = () => [["talk", T("לדבר עם רינה", "Talk to Rina"), "i-mic"], ["call", T("להתקשר ל…", "Call…"), "i-phone"], ["music", T("מוזיקה (שוב לחיצה עוצרת)", "Music (press again to stop)"), "i-music"],
  ["ask", T("שאלה קבועה לרינה", "A fixed question to Rina"), "i-chat"], ["help", T("עזרה (קריאת חירום)", "Help (emergency call)"), "i-alert"], ["stop", T("עצור (גם מנתק שיחה)", "Stop (also hangs up a call)"), "i-stop"]];
const BTN_DEFAULT = { enabled: false, hold_help: true, keys: [{ action: "talk" }, { action: "call" }, { action: "music" }, { action: "help" }] };

async function vRina(v) {
  v.innerHTML = `<div class="ph"><h1>${T("איך רינה מתנהגת", "How Rina behaves")}</h1><p>${T("ההגדרות מגיעות לטאבלט תוך כמה דקות.", "Settings reach the tablet within a few minutes.")}</p></div>
    <div class="card" id="basics"><div class="empty"><span class="spin"></span></div></div>
    <div class="card" id="talk"><div class="empty"><span class="spin"></span></div></div><div class="card" id="btns"><div class="empty"><span class="spin"></span></div></div>
    <div class="card" id="email"><div class="empty"><span class="spin"></span></div></div>`;
  vEmail($("#email", v));
  let talk, btn, basicsRaw, contacts = [];
  try { [talk, btn, basicsRaw] = await Promise.all([loadTalk(), loadButtons(), loadBasics()]); contacts = await loadContacts().catch(() => []); }
  catch { $("#talk", v).innerHTML = `<div class="empty">${T("לא הצלחתי לטעון.", "Couldn't load.")}</div>`; $("#btns", v).innerHTML = ""; $("#basics", v).innerHTML = ""; return; }
  const bs = { language: "he", bilingual: false, owner_name: "", owner_gender: "", wake_word: true, voice_id: true, shopping_to: "", ...(basicsRaw || {}) };
  const t = { ...TALK_DEFAULTS, ...(talk || {}), topics: { ...TALK_DEFAULTS.topics, ...((talk && talk.topics) || {}) } };
  if (!t.notify) t.notify = (contacts.find((c) => c.emergency) || contacts[0] || {}).name || "";
  const b = { ...BTN_DEFAULT, ...(btn || {}) }; b.keys = [0, 1, 2, 3].map((i) => ({ ...BTN_DEFAULT.keys[i], ...((btn?.keys || [])[i] || {}) }));
  const changed = { talk: false, btn: false, basics: false };
  const dirty = (which) => { changed[which] = true; setDirty(null, async () => {
    if (changed.btn) { const miss = b.keys.findIndex((k) => k.action === "call" && !k.name); if (miss >= 0) { const e = new Error("check"); e.detail = T(`בכפתור ${miss + 1} חסר למי להתקשר.`, `Button ${miss + 1}: whom to call is missing.`); throw e; } }
    if (changed.basics) {
      if (!bs.owner_name.trim()) { const e = new Error("check"); e.detail = T("חסר של מי הטאבלט.", "Whose tablet is missing."); throw e; }
      const r = await eventsApi({ mode: "basics_save", basics: bs, by: S.name || S.adminEmail }); S.data.basics = { ...bs, ...(r.basics || {}) }; changed.basics = false;
    }
    if (changed.talk) { const r = await eventsApi({ mode: "talk_save", proactive: t, by: S.name }); S.data.talk = r.proactive || t; changed.talk = false; }
    if (changed.btn) { const r = await eventsApi({ mode: "buttons_save", buttons: b, by: S.name }); S.data.buttons = r.buttons || b; changed.btn = false; }
  }); };
  const TOPICS = [["morning", T("בוקר טוב", "Morning hello"), T("היום, התאריך, מזג האוויר והיומן (מ-8:00)", "Day, date, weather and today's calendar (from 08:00)")],
    ["calendar", T("יומן", "Calendar"), T("שעה לפני תור, ובערב על מה שיש מחר", "An hour before an appointment, and in the evening for tomorrow")],
    ["whatsapp", T("הודעה ממשפחה שלא נקראה", "Unread family message"), T("אחרי יותר משעה", "After more than an hour")],
    ["weather", T("אזהרות מזג אוויר", "Weather warnings"), T("חום, גשם חזק, סערה", "Heat, heavy rain, storm")],
    ["quiet_check", T("בוקר שקט", "Quiet morning"), T("אם עד השעה שנקבעה אף אחד לא דיבר איתה, היא שואלת אם הכל בסדר. אין תשובה פעמיים? וואטסאפ למשפחה.", "If nobody spoke with her by the set time, she asks if all is well. No answer twice? The family gets a WhatsApp.")],
    ["summary", T("סיכום יומי למשפחה", "Daily summary to family"), T("בוואטסאפ, בשעה שנקבעה (היא לא שומעת כלום)", "On WhatsApp at the set time (she hears nothing)")]];
  const drawTalk = () => {
    const pro = t.mode === "proactive", brief = t.mode === "brief";
    $("#talk", v).innerHTML = `<h2>${T("איך ומתי רינה מדברת", "How and when Rina speaks")}</h2><p class="lead">${T("תזכורות תרופות ומוזיקת חגים עובדות בכל מקרה (תרופות מגדירים בדף התרופות).", "Medication reminders and holiday music work either way (medications are set on the Medications page).")}</p>
      <div class="modes three"><button class="mode ${pro || brief ? "" : "on"}" data-mode="responsive" aria-pressed="${!pro && !brief}">${icon("i-ear")}<b>${T("רק עונה", "Responsive")}</b><span>${T("מדברת רק כשפונים אליה, בחום, כמו חברה", "Speaks only when spoken to, warm like a friend")}</span></button>
      <button class="mode ${brief ? "on" : ""}" data-mode="brief" aria-pressed="${brief}">${icon("i-chat")}<b>${T("קצרה ועניינית", "Short and to the point")}</b><span>${T("מדברת רק כשפונים אליה. תשובות קצרות, ישר לעניין", "Speaks only when spoken to. Brief answers, straight to the point")}</span></button>
      <button class="mode ${pro ? "on" : ""}" data-mode="proactive" aria-pressed="${pro}">${icon("i-spark")}<b>${T("יוזמת", "Proactive")}</b><span>${T("גם פונה בעצמה כשיש משהו חשוב", "Also speaks up when something matters")}</span></button>
      <div class="mode soon">${icon("i-chat")}<b>${T("יוזמת עם סיפור חיים", "Proactive with self story")} <i class="tbd">${T("בהמשך", "TBD")}</i></b><span>${T("תאסוף את סיפור החיים מתוך השיחות, לספר זיכרונות למשפחה. עוד לא זמין.", "Will gather the person's life story from conversations, for a family memoir. Not available yet.")}</span></div></div>
      ${pro ? `<div class="sec">${T("על מה היא פונה", "What she speaks up about")}</div>${TOPICS.map(([k, a, s]) => `<div class="sw"><div class="t"><b>${a}</b><span>${s}</span></div>${toggle(`data-topic="${k}"`, t.topics[k])}</div>`).join("")}
      <div class="row2" style="margin-top:12px"><div class="field"><label for="checkBy">${T("בדיקת בוקר שקט בשעה", "Quiet-morning check at")}</label><input id="checkBy" type="time" value="${esc(t.check_by)}"></div>
        <div class="field"><label for="summaryAt">${T("סיכום יומי בשעה", "Daily summary at")}</label><input id="summaryAt" type="time" value="${esc(t.summary_at)}"></div></div>
      ${helpBox(T("עוד הגדרות: למי נשלחות הודעות, כמה פעמים ביום, שעות שקט", "More: who gets messages, times a day, quiet hours"), `
        <div class="row2"><div class="field"><label for="notify">${T("הודעות למשפחה אל", "Family messages go to")}</label><select id="notify">${[...new Set([t.notify, ...contacts.map((c) => c.name)])].filter(Boolean).map((n) => `<option ${n === t.notify ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>
        <div class="field"><label for="maxPerDay">${T("לכל היותר פעמים ביום", "At most times a day")}</label><select id="maxPerDay">${Array.from({ length: 10 }, (_, i) => `<option ${t.max_per_day === i + 1 ? "selected" : ""}>${i + 1}</option>`).join("")}</select></div>
        <div class="field"><label for="quietFrom">${T("שעות שקט מ-", "Quiet hours from")}</label><input id="quietFrom" type="time" value="${esc(t.quiet_from)}"></div>
        <div class="field"><label for="quietTo">${T("עד", "To")}</label><input id="quietTo" type="time" value="${esc(t.quiet_to)}"></div></div>
        <div class="sw"><div class="t"><b>${T("שואלת קודם", "Asks first")}</b><span>${T("\"יש לי משהו לספר לך, רוצה לשמוע?\"", "\"I have something to tell you, want to hear?\"")}</span></div>${toggle('id="askFirst"', t.ask_first !== false)}</div>
        <p style="margin:8px 0 0">${T("מעבר לזה, מצב לילה (22:00 עד 06:00) תמיד שקט. בקול: \"רינה, אל תפריעי לי היום\" משתיקה אותה עד מחר.", "Night mode (22:00 to 06:00) is always quiet. By voice: \"Rina, don't disturb me today\" keeps her quiet until tomorrow.")}</p>`)}` : ""}`;
    $$("[data-mode]", v).forEach((m) => m.onclick = () => { t.mode = m.dataset.mode; drawTalk(); dirty("talk"); });
    $$("[data-topic]", v).forEach((c) => c.onchange = () => { t.topics[c.dataset.topic] = c.checked; dirty("talk"); });
    const bind = (id, key, num) => { const el = $("#" + id, v); if (el) el.onchange = () => { t[key] = num ? +el.value : el.value; dirty("talk"); }; };
    bind("checkBy", "check_by"); bind("summaryAt", "summary_at"); bind("notify", "notify"); bind("maxPerDay", "max_per_day", true); bind("quietFrom", "quiet_from"); bind("quietTo", "quiet_to");
    const af = $("#askFirst", v); if (af) af.onchange = () => { t.ask_first = af.checked; dirty("talk"); };
  };
  const drawBtns = () => {
    const A = BTN_ACTIONS();
    $("#btns", v).innerHTML = `<div style="display:flex;align-items:flex-start;gap:12px"><div style="flex:1"><h2>${T("כפתורים גדולים", "Big buttons")}</h2>
      <p class="lead" style="margin:2px 0 0">${T("למי שקשה לו לדבר או ללחוץ במדויק (פרקינסון, רעד, קול חלש). שורה של 4 כפתורים מתחת לתמונות, וגם קופסת כפתורים בבלוטות'. לחיצה אחת, פעולה אחת.", "For someone who finds talking or precise tapping hard (Parkinson's, tremor, a weak voice). A row of 4 buttons under the photos, and a Bluetooth button box. One press, one action.")}</p></div>${toggle('id="btnOn" aria-label="' + T("להציג את הכפתורים", "Show the buttons") + '"', b.enabled)}</div>
      <div class="keys" style="margin-top:14px;${b.enabled ? "" : "opacity:.45"}">${b.keys.map((k, i) => { const a = A.find((x) => x[0] === k.action) || A[0];
        const label = k.action === "call" && k.name ? T("להתקשר ל", "Call ") + k.name : k.action === "ask" && k.text ? k.text : a[1].replace(/ \(.*\)$/, "");
        return `<button class="key" data-key="${i}" style="background:${BTN_COLORS[i]}">${icon(a[2])}${esc(label)}<small>${T("כפתור", "Button")} ${i + 1}${k.action === "help" && b.hold_help ? " · " + T("החזקה", "hold") : ""}</small></button>`; }).join("")}</div>
      <p class="lead" style="margin:8px 0 0">${T("לוחצים על כפתור כדי לשנות מה הוא עושה.", "Tap a button to change what it does.")}</p>
      <div class="sw" style="margin-top:8px"><div class="t"><b>${T("\"עזרה\" רק בהחזקה של שנייה וחצי", "\"Help\" needs a 1.5-second hold")}</b><span>${T("כדי שלחיצה רועדת לא תזעיק את המשפחה", "So a shaky tap doesn't call the family")}</span></div>${toggle('id="btnHold"', b.hold_help !== false)}</div>
      ${helpBox(T("איך מחברים קופסת כפתורים?", "How to connect a button box?"), T("מחברים בבלוטות' בהגדרות הטאבלט, ואז בטאבלט: הגדרות משפחה ← כפתורים ← ללמד את הכפתורים. קופסה פשוטה של 4 מקשים מספיקה.", "Pair it in the tablet's Bluetooth settings, then on the tablet: Family settings → Buttons → Teach the buttons. A simple 4-key box is enough."))}`;
    $("#btnOn", v).onchange = (e) => { b.enabled = e.target.checked; drawBtns(); dirty("btn"); };
    $("#btnHold", v).onchange = (e) => { b.hold_help = e.target.checked; drawBtns(); dirty("btn"); };
    $$("[data-key]", v).forEach((el) => el.onclick = () => editKey(+el.dataset.key));
  };
  const editKey = (i) => {
    const k = { ...b.keys[i] };
    const draw = (box) => {
      $("#kf", box).innerHTML = (k.action === "call" ? `<div class="field"><label for="kn">${T("למי להתקשר", "Whom to call")}</label><select id="kn"><option value=""></option>${contacts.map((c) => `<option ${c.name === k.name ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>` : "") +
        (k.action === "music" ? `<div class="field"><label for="kt">${T("איזו מוזיקה (ריק = מה שהיא אוהבת)", "What music (empty = what she likes)")}</label><input id="kt" value="${esc(k.text)}"></div>` : "") +
        (k.action === "ask" ? `<div class="field"><label for="kt">${T("מה לשאול את רינה", "What to ask Rina")}</label><input id="kt" value="${esc(k.text)}" placeholder="${T("למשל: מה יש לי היום?", "e.g. What's on today?")}"></div>` : "");
    };
    sheet(`<div style="display:flex;align-items:center;margin-bottom:12px"><span style="width:18px;height:18px;border-radius:5px;background:${BTN_COLORS[i]};margin-inline-end:10px"></span><h2 style="flex:1">${T("כפתור", "Button")} ${i + 1}</h2><button class="ibtn" data-close aria-label="${T("סגירה", "Close")}">${icon("i-x")}</button></div>
      <div class="field"><label for="ka">${T("מה הוא עושה", "What it does")}</label><select id="ka">${BTN_ACTIONS().map(([val, lab]) => `<option value="${val}" ${k.action === val ? "selected" : ""}>${esc(lab)}</option>`).join("")}</select></div>
      <div id="kf"></div><button class="btn coral block" id="ks">${T("אישור", "Done")}</button>`, (box) => {
      draw(box);
      $("#ka", box).onchange = (e) => { k.action = e.target.value; draw(box); };
      $("#ks", box).onclick = () => { k.name = $("#kn", box)?.value || ""; k.text = $("#kt", box)?.value.trim() || ""; b.keys[i] = { action: k.action, name: k.name, text: k.text }; closeSheet(); drawBtns(); dirty("btn"); };
    });
  };
  const drawBasics = () => {
    const people = (bs.people || []).filter((p) => p && p.name && p.name !== bs.owner_name);
    $("#basics", v).innerHTML = `<h2>${T("בסיס", "Basics")}</h2><p class="lead">${T("עד היום הוגדרו בטאבלט עצמו. עכשיו רק כאן.", "These used to be set on the tablet itself. Now only here.")}</p>
      <div class="row2"><div class="field"><label for="bLang">${T("השפה של רינה", "Rina's language")}</label><select id="bLang"><option value="he" ${bs.language !== "en" ? "selected" : ""}>עברית</option><option value="en" ${bs.language === "en" ? "selected" : ""}>English</option></select></div>
        <div class="field"><label for="bShop">${T("רשימת הקניות נשלחת אל", "Shopping list goes to")}</label><input id="bShop" list="bShopL" value="${esc(bs.shopping_to)}" placeholder="${T("למשל: אייל או אורנה", "e.g. Noah or Ruth")}"><datalist id="bShopL">${contacts.map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist></div></div>
      <div class="row2"><div class="field"><label for="bOwner">${T("של מי הטאבלט", "Whose tablet is this")}</label><input id="bOwner" value="${esc(bs.owner_name)}"></div>
        <div class="field"><label for="bG">${T("איך לפנות אליו/אליה", "How to address them")}</label><select id="bG"><option value="" ${!bs.owner_gender ? "selected" : ""}>${T("רינה תשאל", "Rina will ask")}</option><option value="f" ${bs.owner_gender === "f" ? "selected" : ""}>${T("לשון נקבה", "Female forms")}</option><option value="m" ${bs.owner_gender === "m" ? "selected" : ""}>${T("לשון זכר", "Male forms")}</option></select></div></div>
      <div class="sw"><div class="t"><b>${T("גם עברית וגם אנגלית", "Both English and Hebrew")}</b><span>${T("מי שמדבר אנגלית מקבל תשובה באנגלית, ומי שמדבר עברית בעברית. המסך נשאר בשפה שנבחרה למעלה.", "Whoever speaks Hebrew gets an answer in Hebrew, and English in English. The screen stays in the language chosen above.")}</span></div>${toggle('id="bBi"', bs.bilingual === true)}</div>
      <div class="sw"><div class="t"><b>${T("\"היי רינה\"", "\"Hey Rina\"")}</b><span>${T("מתחילה שיחה כשאומרים \"היי רינה\", בלי ללחוץ", "Starts a conversation when someone says \"Hey Rina\", no tapping")}</span></div>${toggle('id="bWake"', bs.wake_word !== false)}</div>
      <div class="sw"><div class="t"><b>${T("זיהוי לפי הקול", "Recognize voices")}</b><span>${T("יודעת מי אמר \"היי רינה\" ופונה בשם. הקולות נשמרים בטאבלט בלבד.", "Knows who said \"Hey Rina\" and uses their name. Voices stay on the tablet only.")}</span></div>${toggle('id="bVoice"', bs.voice_id !== false)}</div>
      ${people.length ? `<p class="lead" style="margin:10px 0 0">${T("אורחים שרינה פגשה", "Visitors Rina has met")}: ${people.map((p) => esc(p.name) + (p.relation ? ` (${esc(p.relation)})` : "")).join(", ")}</p>` : ""}`;
    const bind = (id, key, val) => { const el = $("#" + id, v); el.onchange = () => { bs[key] = val ? val(el) : el.value; dirty("basics"); }; };
    bind("bLang", "language"); bind("bShop", "shopping_to"); bind("bOwner", "owner_name"); bind("bG", "owner_gender");
    bind("bWake", "wake_word", (el) => el.checked); bind("bBi", "bilingual", (el) => el.checked); bind("bVoice", "voice_id", (el) => el.checked);
  };
  drawBasics(); drawTalk(); drawBtns();
}

// Email (inside "How Rina behaves"): connect a mailbox so Rina reads new mail aloud and sends emails
// by voice (after a spoken yes). Gmail through "Sign in with Google"; Outlook later.
// Connect/disconnect act at once; the two options have their own save button.
const emailApi = (b) => call("rina-email", b);
async function vEmail(box) {
  const back = (location.hash.match(/email=([a-z]+)/) || [])[1];
  if (back) {
    history.replaceState(null, "", location.pathname + location.search + "#rina");
    const msg = { ok: T("תיבת המייל חוברה.", "The mailbox is connected."), cancelled: T("החיבור בוטל.", "Connecting was cancelled."),
      scopes: T("צריך לסמן את שתי ההרשאות (קריאה ושליחה). נסו שוב.", "Both permissions (read and send) are needed. Try again."),
      expired: T("עבר יותר מדי זמן. נסו שוב.", "That took too long. Try again.") }[back] || T("החיבור נכשל. נסו שוב.", "Connecting failed. Try again.");
    toast(msg, back !== "ok");
  }
  let r;
  try { r = await emailApi({ mode: "get" }); }
  catch { box.innerHTML = `<h2>${T("אימייל", "Email")}</h2><div class="empty">${T("לא הצלחתי לטעון.", "Couldn't load.")}</div>`; return; }
  const acc = r.account;
  const head = `<div style="display:flex;align-items:center;gap:10px">${icon("i-mail", 'style="color:var(--coral)"')}<h2 style="margin:0">${T("אימייל", "Email")}</h2></div>`;
  const how = helpBox(T("מה רינה עושה עם המייל?", "What does Rina do with email?"), T(
    "שואלים \"יש לי מיילים חדשים?\" והיא אומרת ממי ועל מה. \"תקראי את המייל מאורנה\" והיא מקריאה. \"תעני לה ש...\" או \"תשלחי מייל לאייל ש...\" והיא אומרת את הנוסח ושואלת \"לשלוח?\". שום דבר לא נשלח בלי \"כן\". היא לא מוחקת ולא מסמנת מיילים, לא מקריאה קישורים, ומזהירה ממיילים שמבקשים כסף, סיסמה או קוד. היא קוראת את המיילים רק כשמדברים איתה עליהם.",
    "Ask \"Do I have new emails?\" and she says who wrote and what about. \"Read me the email from Ruth\" and she reads it. \"Reply that...\" or \"Email Noah that...\" and she says the text and asks \"Shall I send it?\". Nothing is sent without a yes. She never deletes or marks mail, never reads out links, and warns about mail asking for money, passwords or codes. She reads the mailbox only while you talk with her about email."));
  if (!acc) {
    box.innerHTML = `${head}<p class="lead">${T("רינה יכולה להקריא מיילים חדשים ולשלוח מיילים בקול. מחברים את תיבת המייל של מי שמשתמש בטאבלט.", "Rina can read new emails aloud and send emails by voice. Connect the mailbox of the person who uses the tablet.")}</p>
      <div class="row2"><div class="field"><label for="eProv">${T("שירות המייל", "Email service")}</label><select id="eProv"><option value="gmail">Gmail</option><option value="outlook" disabled>Outlook / Hotmail (${T("בקרוב", "soon")})</option><option value="other" disabled>${T("אחר", "Other")} (${T("בקרוב", "soon")})</option></select></div>
        <div class="field"><label for="eHint">${T("כתובת המייל (לא חובה)", "Email address (optional)")}</label><input id="eHint" dir="ltr" type="email" placeholder="name@gmail.com"></div></div>
      ${r.ready ? `<button class="btn coral" id="eConn">${icon("i-link")}${T("התחברות עם Google", "Sign in with Google")}</button>
      <p class="lead" style="margin:8px 0 0">${T("נפתח דף של Google. נכנסים לחשבון, מסמנים את שתי ההרשאות (קריאה ושליחה) ומאשרים. אם Google מציגה \"האפליקציה לא אומתה\", לוחצים \"מתקדם\" ואז \"מעבר אל\".", "A Google page opens. Sign in, tick both permissions (read and send) and allow. If Google says the app isn't verified, click Advanced, then Go to.")}</p>`
      : `<div class="note">${icon("i-alert")}<div>${T("החיבור ל-Gmail עוד לא הופעל בשרת. צוות Nirdi עובד על זה.", "Gmail connection isn't switched on in the server yet. The Nirdi team is on it.")}</div></div>`}
      <div class="msg" id="eMsg"></div>${how}`;
    const c = $("#eConn", box);
    if (c) c.onclick = async () => {
      c.disabled = true;
      try {
        const j = await emailApi({ mode: "start", provider: $("#eProv", box).value, login_hint: $("#eHint", box).value.trim(), return_to: location.origin + location.pathname, by: S.name || S.adminEmail || "" });
        location.href = j.url;
      } catch { c.disabled = false; $("#eMsg", box).className = "msg err"; $("#eMsg", box).textContent = T("לא הצלחתי להתחיל. נסו שוב.", "Couldn't start. Try again."); }
    };
    return;
  }
  const st = { can_send: acc.settings?.can_send !== false, signature: acc.settings?.signature || "" };
  const bad = acc.status === "reconnect";
  box.innerHTML = `${head}
    <div class="sw" style="border-top:0"><div class="t"><b dir="ltr" style="text-align:start">${esc(acc.address)}</b><span>${esc(acc.provider === "gmail" ? "Gmail" : acc.provider)} · ${T("חובר", "connected")} ${esc(ago(acc.connected_at))}${acc.connected_by ? " · " + esc(acc.connected_by) : ""}</span></div></div>
    ${bad ? `<div class="note" style="margin:8px 0">${icon("i-alert")}<div><b>${T("הגישה לתיבה פגה.", "Access to the mailbox has expired.")}</b> ${T("צריך לחבר מחדש.", "Please connect it again.")}</div></div>` : ""}
    <div class="sw"><div class="t"><b>${T("רינה יכולה לשלוח מיילים", "Rina may send emails")}</b><span>${T("תמיד אחרי שהיא אומרת את הנוסח ושואלת \"לשלוח?\". כבוי = רק קריאה.", "Always after she says the text and asks \"Shall I send it?\". Off = read only.")}</span></div>${toggle('id="eSend"', st.can_send)}</div>
    <div class="field" style="margin-top:10px"><label for="eSig">${T("שורת חתימה בסוף כל מייל (לא חובה)", "Signature line at the end of every email (optional)")}</label><input id="eSig" value="${esc(st.signature)}" placeholder="${T("למשל: נשלח בעזרת רינה", "e.g. Sent with Rina")}"></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px">
      <button class="btn" id="eSave">${T("שמירה", "Save")}</button>
      <button class="btn quiet" id="eTest">${T("בדיקה: לקרוא את התיבה", "Test: read the mailbox")}</button>
      ${bad ? `<button class="btn coral" id="eRe">${T("חיבור מחדש", "Connect again")}</button>` : ""}
      <button class="btn ghost" id="eOff">${T("ניתוק", "Disconnect")}</button></div>
    <div class="msg" id="eMsg"></div>${how}`;
  const m = $("#eMsg", box), say = (t, ok) => { m.className = "msg " + (ok ? "ok" : "err"); m.textContent = t; };
  $("#eSave", box).onclick = async () => {
    try { await emailApi({ mode: "settings", settings: { can_send: $("#eSend", box).checked, signature: $("#eSig", box).value.trim() } }); say(T("נשמר.", "Saved."), true); }
    catch { say(FAILED()); }
  };
  $("#eTest", box).onclick = async () => {
    say(T("בודקת…", "Checking…"), true);
    try {
      const j = await emailApi({ mode: "test" });
      say(j.newest ? T(`עובד. ${j.count} מיילים אחרונים, ${j.unread} לא נקראו. החדש ביותר: ${j.newest.from}, "${j.newest.subject}".`, `Works. ${j.count} recent emails, ${j.unread} unread. Newest: ${j.newest.from}, "${j.newest.subject}".`)
        : T("עובד. אין מיילים מהשבועיים האחרונים.", "Works. No email from the last two weeks."), true);
    } catch (e) { say(e.message === "reconnect" ? T("הגישה פגה. צריך לחבר מחדש.", "Access expired. Connect again.") : T("הקריאה נכשלה.", "Reading failed.")); }
  };
  const re = $("#eRe", box);
  if (re) re.onclick = async () => { try { location.href = (await emailApi({ mode: "start", provider: acc.provider, login_hint: acc.address, return_to: location.origin + location.pathname, by: S.name || S.adminEmail || "" })).url; } catch { say(T("לא הצלחתי להתחיל.", "Couldn't start.")); } };
  $("#eOff", box).onclick = async () => {
    if (!(await confirmSheet(T("לנתק את תיבת המייל?", "Disconnect the mailbox?"), T("רינה לא תוכל לקרוא או לשלוח מיילים. הגישה שלה בחשבון Google תבוטל.", "Rina won't be able to read or send email. Her access in the Google account is removed."), T("ניתוק", "Disconnect"), true))) return;
    try { await emailApi({ mode: "disconnect" }); toast(T("נותק.", "Disconnected.")); vEmail(box); } catch { say(T("הניתוק נכשל.", "Disconnecting failed.")); }
  };
}

// ======================================================================
// Code & access, More
// ======================================================================
function vAccount(v) {
  const base = location.origin + location.pathname;
  const link = base + "#k=" + encodeURIComponent(S.code || "");
  v.innerHTML = `<div class="ph"><h1>${T("קוד וגישה", "Code & access")}</h1><p>${T("מי שיש לו את הקוד יכול לנהל את הטאבלט הזה.", "Anyone with the code can manage this tablet.")}</p></div>
    ${asAdmin() ? `<div class="note" style="margin-bottom:16px;background:var(--apricot2)">${icon("i-key", 'style="color:var(--plum)"')}<div>${T("אתה במסוף Nirdi. הקוד של המשפחה שמור מוצפן ולא מוצג כאן. אפשר לקבוע להם קוד חדש למטה.", "You're in the Nirdi console. The family's code is stored scrambled and isn't shown. You can set a new code below.")}</div></div>` : `
    <div class="card"><h2>${T("קישור אישי", "Personal link")}</h2><p class="lead">${T("נכנס לבד, בלי להקליד קוד. שמרו אותו במועדפים, ואל תשלחו אותו לזרים.", "Signs in by itself, no code to type. Bookmark it, and don't send it to strangers.")}</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn" id="copy">${icon("i-link")}${T("העתקת הקישור", "Copy the link")}</button>
      <a class="btn quiet" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(T("ההגדרות של רינה: ", "Rina's settings: ") + link)}">${T("שליחה בוואטסאפ", "Send on WhatsApp")}</a></div></div>`}
    <div class="card"><h2>${T("החלפת קוד", "Change the code")}</h2><p class="lead">${T("כל מי שמשתמש בקוד הישן יצטרך את החדש.", "Everyone using the old code will need the new one.")}</p>
      <div class="field"><label for="nc">${T("קוד חדש", "New code")}</label><input id="nc" dir="ltr" autocomplete="new-password" autocapitalize="characters" placeholder="${T("לפחות 6 אותיות או ספרות", "At least 6 letters or digits")}"></div>
      <button class="btn ghost" id="setCode">${T("החלפת הקוד", "Change code")}</button><div class="msg" id="codeMsg"></div></div>
    ${asAdmin() ? `<a class="btn quiet" href="#tablets">${T("חזרה לכל הטאבלטים", "Back to all tablets")}</a>` : `<button class="btn quiet" id="out">${T("יציאה מהדפדפן הזה", "Sign out of this browser")}</button>`}`;
  $("#copy", v)?.addEventListener("click", () => navigator.clipboard.writeText(link).then(() => toast(T("הקישור הועתק", "Link copied"))).catch(() => { $("#codeMsg", v).textContent = link; }));
  $("#out", v)?.addEventListener("click", () => { store.set("rina-code", ""); S.code = ""; S.info = null; location.hash = "#home"; route(); });
  $("#setCode", v).onclick = async () => {
    const c = $("#nc", v).value.trim().toUpperCase(), m = $("#codeMsg", v);
    if (!/^[A-Z0-9\u05D0-\u05EA]{6,32}$/.test(c)) { m.className = "msg err"; m.textContent = T("לפחות 6 אותיות או ספרות, בלי רווחים.", "At least 6 letters or digits, no spaces."); return; }
    if (!(await confirmSheet(T("להחליף את הקוד?", "Change the code?"), T("כל מי שמשתמש בקוד הישן יצטרך את החדש.", "Everyone using the old code will need the new one."), T("החלפה", "Change"), true))) return;
    try {
      await photosApi({ mode: "set_code", code: c });
      if (!asAdmin()) { S.code = c; store.set("rina-code", c); }
      $("#nc", v).value = ""; m.className = "msg ok"; m.textContent = asAdmin() ? T("הקוד הוחלף. מסרו אותו למשפחה.", "Code changed. Give it to the family.") : T("הקוד הוחלף. הדפדפן הזה כבר זוכר אותו.", "Code changed. This browser already remembers it.");
    } catch (e) { m.className = "msg err"; m.textContent = e.message === "taken" ? T("הקוד הזה תפוס. בחרו אחר.", "That code is taken. Choose another.") : T("ההחלפה נכשלה. נסו שוב.", "Changing failed. Try again."); }
  };
}
function vMore(v) {
  const row = (k, ic, a, s) => `<a class="sw" href="#${k}" style="text-decoration:none;align-items:center">${icon(ic)}<div class="t"><b>${a}</b><span>${s}</span></div>${icon("i-chev", 'style="color:var(--muted)' + (EN ? ";transform:scaleX(-1)" : "") + '"')}</a>`;
  v.innerHTML = `<div class="ph"><h1>${T("עוד", "More")}</h1></div><div class="card" style="padding:6px 20px">
    ${row("schedule", "i-cal", T("תוכן אישי", "Personal content"), T("תוכנית שבועית, שבת, חגים, ימי הולדת", "Weekly program, Shabbat, holidays, birthdays"))}
    ${row("rina", "i-spark", T("איך רינה מתנהגת", "How Rina behaves"), T("שפה, של מי הטאבלט, היי רינה, יוזמת, כפתורים, אימייל", "Language, owner, Hey Rina, proactive, buttons, email"))}
    ${row("account", "i-key", T("קוד וגישה", "Code & access"), T("קישור אישי, החלפת קוד, יציאה", "Personal link, change code, sign out"))}
    ${asAdmin() ? row("adoption", "i-spark", T("שימוש והטמעה (Nirdi)", "Adoption (Nirdi)"), T("כמה ואיך משתמשים ברינה, יום אחרי יום", "How much and how Rina is used, day by day")) : ""}
    ${asAdmin() ? row("tech", "i-key", T("טכני (Nirdi)", "Technical (Nirdi)"), T("רגישות, קולות, עלות, מצב הטאבלט", "Sensitivity, voices, cost, tablet status")) : ""}
    ${asAdmin() ? row("words", "i-spark", T("הגייה, לכל הטאבלטים (Nirdi)", "Pronunciation, all tablets (Nirdi)"), T("רשימה אחת לכל הטאבלטים", "One list for every tablet")) : ""}</div>
    <button class="btn quiet block" onclick="setLang('${EN ? "he" : "en"}')">${EN ? "עברית" : "English"}</button>
    <div style="text-align:center;margin-top:18px">${CONSOLE_LINK()}</div>`;
  $(".sw", v).style.borderTop = "0";
}

// ======================================================================
// Nirdi console: technical settings of one tablet (staff only)
// ======================================================================
/** ISO time -> value for <input type="datetime-local"> in the browser's own time. */
function localInput(iso) {
  if (!iso) return "";
  const d = new Date(iso), p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
async function vTech(v) {
  v.innerHTML = `<div class="ph"><h1>${T("טכני", "Technical")}</h1><p>${T("לצוות Nirdi בלבד. המשפחה לא רואה את העמוד הזה.", "Nirdi staff only. The family doesn't see this page.")}</p></div>
    <div class="card" id="tk"><div class="empty"><span class="spin"></span></div></div>
    ${S.adminRole === "owner" ? `<div class="card" id="dl" style="margin-top:16px"><div class="empty"><span class="spin"></span></div></div>` : ""}`;
  let r;
  try { r = await consoleApi({ mode: "tech_get", tablet: S.tablet }); } catch { $("#tk", v).innerHTML = `<div class="empty">${T("לא הצלחתי לטעון.", "Couldn't load.")}</div>`; return; }
  if (S.adminRole === "owner") vDeletion($("#dl", v), r.tablet.name);
  const draw = () => {
    const st = r.status || {}, u = r.usage || {}, t = r.tech || {};
    const ok = (b, he, en) => `<span class="chip ${b ? "on" : "bad"}">${b ? "✓" : "✗"} ${T(he, en)}</span>`;
    const n = (x) => Number(x || 0).toLocaleString();
    $("#tk", v).innerHTML = `<h2>${T("מה שאפשר לשנות רק בטאבלט", "What can only be changed on the tablet")}</h2>
      <p class="lead">${T("אנדרואיד מאפשר את אלה רק בטאבלט עצמו (הגדרות הטאבלט: לחיצה ארוכה על השעון). כאן רואים אם הם תקינים.", "Android allows these only on the tablet itself (tablet settings: long-press the clock). Here you see if they're fine.")}</p>
      <div class="chips">${ok(st.default_home, "רינה מסך הבית", "Rina is home screen")}${ok(st.appear_on_top, "הצגה מעל אפליקציות", "Appear on top")}${ok(st.whatsapp_listener, "קריאת וואטסאפ", "WhatsApp access")}${ok(st.wa_send_helper, "שליחת וואטסאפ", "WhatsApp sending")}${st.setup ? ok(st.setup.mic, "מיקרופון", "Microphone") + ok(st.setup.calendar, "יומן", "Calendar") + ok(st.setup.updates, "התקנת עדכונים", "Installing updates") : ""}${ok(!st.update_held, "אין עדכון תקוע", "No update stuck")}${st.buttons_taught != null ? ok(st.buttons_taught, "מקשי הקופסה לומדו", "Button box taught") : ""}</div>
      <div class="sec">${T("היי רינה", "Hey Rina")}</div>
      <div class="field"><label for="th">${T("רגישות (0.2 עד 0.99). גבוה = פחות התעוררויות בטעות, אולי תפספס לפעמים.", "Sensitivity (0.2 to 0.99). Higher = fewer false wakes, may miss some.")}</label>
        <div style="display:flex;gap:10px"><input id="th" type="number" step="0.01" min="0.2" max="0.99" dir="ltr" value="${esc(t.wake_threshold)}" style="max-width:140px"><button class="btn" id="thSave">${T("שמירה", "Save")}</button></div></div>
      <div class="sec">${T("פעולות חד-פעמיות", "One-time actions")}</div>
      <p class="lead" style="margin:0 0 8px">${T("קולות שנלמדו", "Learned voices")}: ${esc((st.learned_voices || []).join(", ") || "—")} · ${T("מדברת עכשיו עם", "Talking with now")}: ${esc(st.user_name || "—")}</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn ghost" id="fv">${T("לשכוח את הקולות שנלמדו", "Forget learned voices")}</button><button class="btn ghost" id="nu">${T("משתמש/ת חדש/ה (רינה תציג את עצמה)", "New user (Rina introduces herself)")}</button></div>
      <div class="sec">${T("מסירה ללקוח", "Handover to the user")}</div>
      <div class="field"><label for="ho">${T("מתי הטאבלט נמסר. ״שימוש והטמעה״ סופר רק מהרגע הזה (התקנה ובדיקות לפני כן לא נספרות).", "When the tablet was handed over. Adoption counts only from then (setup and tests before it don't count).")}</label>
        <div style="display:flex;gap:10px;flex-wrap:wrap"><input id="ho" type="datetime-local" dir="ltr" value="${esc(localInput(t.handover_at))}" style="max-width:240px"><button class="btn" id="hoSave">${T("שמירה", "Save")}</button>${t.handover_at ? `<button class="btn quiet" id="hoClear">${T("ניקוי", "Clear")}</button>` : ""}</div></div>
      <div class="sec">${T("שימוש ועלות", "Usage and cost")}</div>
      <p style="margin:0">${T("מאז", "Since")} ${esc(new Date(u.from).toLocaleDateString(EN ? "en-GB" : "he-IL"))}: <b>${n(u.replies)}</b> ${T("תשובות", "replies")} · ${T("טוקנים", "tokens")} ${n(u.input)} ${T("נכנסים", "in")}, ${n(u.output)} ${T("יוצאים", "out")}, ${n(u.cache_read)} ${T("מהמטמון", "cached")} · <b>$${esc(u.usd)}</b> ${T("משוער", "estimated")}</p>
      <button class="btn quiet" id="ru" style="margin-top:10px">${T("איפוס מונים", "Reset counters")}</button>
      <p class="lead" style="margin:14px 0 0">${T("גרסה", "Version")} ${esc(r.tablet.app_version ?? "–")} · ${r.tablet.update_channel === "test" ? T("ערוץ בדיקה", "test channel") : T("ערוץ יציב", "stable channel")} · ${T("סוללה", "battery")} ${esc(st.battery ?? "–")}% · Android ${esc(st.android ?? "–")}</p>`;
    const save = async (body, msg, ask) => {
      if (ask && !(await confirmSheet(ask[0], ask[1], ask[2], true))) return;
      try { r = await consoleApi({ mode: "tech_save", tablet: S.tablet, ...body }); draw(); toast(msg); } catch { toast(T("השמירה נכשלה", "Saving failed"), true); }
    };
    $("#thSave", v).onclick = () => { const x = Number($("#th", v).value); if (!(x >= 0.2 && x <= 0.99)) return toast(T("מספר בין 0.2 ל-0.99", "A number from 0.2 to 0.99"), true); save({ wake_threshold: x }, T("נשמר. מגיע לטאבלט תוך כמה דקות.", "Saved. Reaches the tablet within minutes.")); };
    $("#fv", v).onclick = () => save({ forget_voices: true }, T("הטאבלט ישכח את הקולות בבדיקה הבאה.", "The tablet will forget the voices at its next check-in."), [T("לשכוח את הקולות?", "Forget the voices?"), T("רינה תצטרך ללמוד אותם שוב. (הקולות של דודי ואורנה המובנים נשארים.)", "Rina will have to learn them again. (Built-in voices stay.)"), T("לשכוח", "Forget")]);
    $("#nu", v).onclick = () => save({ new_user: true }, T("בשיחה הבאה רינה תציג את עצמה.", "Next conversation Rina will introduce herself."), [T("משתמש/ת חדש/ה?", "New user?"), T("בשיחה הבאה רינה תציג את עצמה ותשאל שם ולשון פנייה.", "In the next conversation Rina introduces herself and asks their name."), T("כן", "Yes")]);
    $("#ru", v).onclick = () => save({ reset_usage: true }, T("המונים אופסו.", "Counters reset."));
    $("#hoSave", v).onclick = () => { const x = $("#ho", v).value; if (!x) return toast(T("בחרו תאריך ושעה", "Pick a date and time"), true); save({ handover_at: new Date(x).toISOString() }, T("נשמר. ״שימוש והטמעה״ סופר מעכשיו מהמסירה.", "Saved. Adoption now counts from the handover.")); };
    if ($("#hoClear", v)) $("#hoClear", v).onclick = () => save({ handover_at: "" }, T("נוקה. ״שימוש והטמעה״ סופר שוב הכול.", "Cleared. Adoption counts everything again."));
  };
  draw();
}

// ======================================================================
// Nirdi console: delete ALL of a tablet's data, only on request (owner only).
// The request waits 30 days (it can be cancelled), then a daily job deletes everything.
// "Delete now" skips the wait. The privacy policy promises deletion within 30 days of a request.
// ======================================================================
async function vDeletion(box, tabletName) {
  let list;
  try { list = (await consoleApi({ mode: "delete_list" })).requests || []; }
  catch { box.innerHTML = `<div class="empty">${T("לא הצלחתי לטעון.", "Couldn't load.")}</div>`; return; }
  const mine = list.filter((q) => q.device_id === S.tablet);
  const open = mine.find((q) => !q.done_at && !q.cancelled_at);
  const day = (iso) => new Date(iso).toLocaleDateString(EN ? "en-GB" : "he-IL", { day: "numeric", month: "long", year: "numeric" });
  box.innerHTML = `<h2>${T("מחיקת כל המידע של הטאבלט", "Delete all of this tablet's data")}</h2>
    <p class="lead">${T("רק לפי בקשה של המשתמש/ת או המשפחה, אף פעם לא אוטומטית. נמחקים: שיחות, זיכרונות, תרופות, תמונות, אנשי קשר, יומן, הקלטות, יומנים וספירות שימוש. אחרי המחיקה הטאבלט מפסיק לעבוד עם השרת. המחיקה מתבצעת 30 יום אחרי הבקשה (אפשר לבטל עד אז), או מיד בלחיצה על ״למחוק עכשיו״.",
      "Only when the user or family asks, never automatically. Deletes conversations, memories, medications, photos, contacts, calendar, recordings, logs and usage counts. After that the tablet no longer works with the server. Deletion happens 30 days after the request (it can be cancelled until then), or at once with \u201cDelete now\u201d.")}</p>
    ${open ? `<p style="margin:0 0 12px"><span class="chip bad">${T("בקשת מחיקה פתוחה", "Deletion requested")}</span> ${T("נרשמה", "Recorded")} ${esc(day(open.requested_at))} ${T("על ידי", "by")} <span class="ltr">${esc(open.requested_by)}</span>${open.requested_for ? ` · ${esc(open.requested_for)}` : ""}. <b>${T("תימחק ב-", "Will be deleted on ")}${esc(day(open.delete_after))}</b>.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn ghost" id="dCancel">${T("ביטול הבקשה", "Cancel the request")}</button><button class="btn coral" id="dNow">${T("למחוק עכשיו", "Delete now")}</button></div>`
    : `<button class="btn coral" id="dReq">${T("רישום בקשת מחיקה", "Record a deletion request")}</button>`}
    ${mine.filter((q) => q !== open).map((q) => `<p class="lead" style="margin:12px 0 0">${esc(day(q.requested_at))}: ${q.done_at ? T("נמחק", "deleted") + " " + esc(day(q.done_at)) : T("בוטל", "cancelled") + " " + esc(day(q.cancelled_at))}</p>`).join("")}`;
  const typed = (title, text, ok, extra) => new Promise((res) => {
    sheet(`<h2 style="margin-bottom:8px">${esc(title)}</h2><p style="color:var(--soft);margin:0 0 14px">${esc(text)}</p>
      ${extra ? `<div class="field"><label for="dFor">${T("מי ביקש ואיך (למשל: אורנה, בת, במייל)", "Who asked and how (e.g. Orna, daughter, by email)")}</label><input id="dFor"></div>` : ""}
      <div class="field"><label for="dName">${T("להקלדת שם הטאבלט לאישור:", "Type the tablet's name to confirm:")} <b>${esc(tabletName)}</b></label><input id="dName" dir="auto" autocomplete="off"></div>
      <div style="display:flex;gap:10px"><button class="btn coral" style="flex:1" id="cOk">${esc(ok)}</button><button class="btn quiet" data-close>${T("ביטול", "Cancel")}</button></div>`,
    (b) => { $("#cOk", b).onclick = () => { const n = $("#dName", b).value.trim(), f = extra ? $("#dFor", b).value.trim() : ""; closeSheet(); res({ n, f }); }; $("[data-close]", b).addEventListener("click", () => res(null)); });
  });
  const fail = (e) => toast(String(e && e.message || "").includes("confirm_name") ? T("השם לא תואם", "The name doesn't match") : T("הפעולה נכשלה", "That didn't work"), true);
  if ($("#dReq", box)) $("#dReq", box).onclick = async () => {
    const a = await typed(T("לרשום בקשת מחיקה?", "Record a deletion request?"), T("כל המידע של הטאבלט יימחק בעוד 30 יום. עד אז אפשר לבטל.", "All of this tablet's data will be deleted in 30 days. You can cancel until then."), T("רישום", "Record"), true);
    if (!a) return;
    try { await consoleApi({ mode: "delete_request", tablet: S.tablet, confirm_name: a.n, requested_for: a.f }); toast(T("נרשם. המחיקה בעוד 30 יום.", "Recorded. Deletion in 30 days.")); vDeletion(box, tabletName); } catch (e) { fail(e); }
  };
  if ($("#dCancel", box)) $("#dCancel", box).onclick = async () => {
    if (!(await confirmSheet(T("לבטל את בקשת המחיקה?", "Cancel the deletion request?"), T("המידע יישאר.", "The data stays."), T("ביטול הבקשה", "Cancel request")))) return;
    try { await consoleApi({ mode: "delete_cancel", id: open.id }); toast(T("הבקשה בוטלה.", "Request cancelled.")); vDeletion(box, tabletName); } catch (e) { fail(e); }
  };
  if ($("#dNow", box)) $("#dNow", box).onclick = async () => {
    const a = await typed(T("למחוק עכשיו את כל המידע?", "Delete all data now?"), T("אי אפשר לבטל את זה. הטאבלט יפסיק לעבוד עם השרת.", "This can't be undone. The tablet will stop working with the server."), T("למחוק הכול", "Delete everything"), false);
    if (!a) return;
    try { await consoleApi({ mode: "delete_now", id: open.id, confirm_name: a.n }); toast(T("כל המידע נמחק.", "All data deleted.")); S.tablet = ""; store.set("nirdi-tablet", ""); S.info = null; S.data = {}; location.hash = "#tablets"; } catch (e) { fail(e); }
  };
}

// ======================================================================
// Nirdi console: adoption of one tablet (staff only; counts only, never words)
// ======================================================================
async function vAdoption(v, days) {
  days = days || Number(store.get("nirdi-adopt-days")) || 28;
  v.innerHTML = `<div class="ph"><h1>${T("שימוש והטמעה", "Adoption")}</h1><p>${T("כמה ואיך משתמשים ברינה. רק ספירות, אף פעם לא מה שנאמר. לצוות Nirdi בלבד.", "How much and how Rina is used. Counts only, never what was said. Nirdi staff only.")}</p></div>
    <div class="chips" style="margin-bottom:14px">${[14, 28, 90].map((d) => `<button class="chip ${d === days ? "on" : ""}" data-days="${d}" style="border:0;cursor:pointer">${d} ${T("ימים", "days")}</button>`).join("")}</div>
    <div id="ad"><div class="card"><div class="empty"><span class="spin"></span></div></div></div>`;
  $$("[data-days]", v).forEach((b) => b.onclick = () => { store.set("nirdi-adopt-days", b.dataset.days); vAdoption(v, Number(b.dataset.days)); });
  let r;
  try { r = await consoleApi({ mode: "adoption", tablet: S.tablet, days }); }
  catch { $("#ad", v).innerHTML = `<div class="card"><div class="empty">${T("לא הצלחתי לטעון.", "Couldn't load.")}</div></div>`; return; }
  const t = r.totals, n = (x) => Number(x || 0).toLocaleString(), loc = EN ? "en-GB" : "he-IL";
  const dShort = (d) => new Date(d + "T12:00:00Z").toLocaleDateString(loc, { day: "numeric", month: "numeric" });
  const dLong = (d) => new Date(d + "T12:00:00Z").toLocaleDateString(loc, { weekday: "short", day: "numeric", month: "numeric" });
  const wk = r.weeks || [], cur = wk[wk.length - 1], prev = wk[wk.length - 2];
  const delta = cur && prev ? cur.conversations - prev.conversations : null;
  const ownerShare = t.owner_replies + t.other_replies ? Math.round((100 * t.owner_replies) / (t.owner_replies + t.other_replies)) : null;
  const stat = (big, label, sub) => `<div class="card" style="margin:0;padding:16px"><div class="serif" style="font-size:30px;line-height:1.1">${big}</div><div style="font-weight:500">${label}</div>${sub ? `<div style="color:var(--muted);font-size:14px">${sub}</div>` : ""}</div>`;
  // One-series bar chart (no legend), hover/tap shows the day.
  const bars = (items, val, tip, label, h = 120) => {
    const max = Math.max(1, ...items.map(val));
    return `<div class="abars" style="height:${h}px">${items.map((x, i) => `<div class="ab" tabindex="0" title="${esc(tip(x))}"><i style="height:${val(x) ? Math.max(4, Math.round((val(x) / max) * (h - 22))) : 2}px;${val(x) ? "" : "background:var(--line)"}"></i><small>${label(x, i)}</small></div>`).join("")}</div>`;
  };
  const list = (obj, names, total) => {
    const rows = Object.entries(obj).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]);
    if (!rows.length) return `<div class="empty" style="padding:10px 0">${T("עדיין אין נתונים.", "No data yet.")}</div>`;
    const max = Math.max(...rows.map((x) => x[1]));
    return rows.map(([k, c]) => `<div class="hrow"><span>${esc(names[k] || k)}</span><span class="hb"><i style="width:${Math.max(3, Math.round((c / max) * 100))}%"></i></span><b>${n(c)}</b></div>`).join("");
  };
  const SRC = { wake: T("״היי רינה״", "\"Hey Rina\""), tap: T("נגיעה במסך", "Tap on screen"), button: T("כפתור", "Button"), rina: T("רינה פתחה (יוזמת / שיעור)", "Rina started it (proactive / lesson)"),
    meds: T("תזכורת תרופות", "Meds reminder"), event: T("מוזיקה מתוזמנת", "Scheduled music"), wake_or_tap: T("היי רינה או נגיעה (גרסה ישנה)", "Hey Rina or tap (older build)") };
  const FEAT = { search: T("חיפוש באינטרנט", "Web search"), music: T("מוזיקה (בקשה)", "Music (asked)"), wa: T("שליחת וואטסאפ", "WhatsApp sent"), call: T("שיחת וואטסאפ", "WhatsApp call"),
    help: T("קריאה לעזרה (רינה)", "Help call (by Rina)"), cal: T("יומן", "Calendar"), shop: T("רשימת קניות", "Shopping list"), new_person: T("אדם חדש הציג את עצמו", "New person introduced"),
    t_music: T("מוזיקה התנגנה", "Music played"), t_wa_new: T("הודעת וואטסאפ נכנסה", "WhatsApp message came in"), t_wa_call: T("שיחה יצאה מהטאבלט", "Call made from tablet"),
    t_shopping: T("שינוי ברשימת הקניות", "Shopping list changed"), t_button: T("לחיצה על כפתור", "Button pressed"), t_emergency: T("חירום הופעל", "Emergency started"),
    t_help_phrase: T("״רינה, עזרה״", "\"Rina, help\""), t_interrupt: T("עצרה את רינה באמצע", "Stopped Rina mid-answer"), t_power_up: T("הטאבלט הודלק", "Tablet powered up"),
    t_nudge_no_answer: T("הצעה של רינה בלי תשובה", "Rina's offer, no answer") };
  const f = r.friction || {};
  const FR = { heard_nothing: T("רינה לא שמעה כלום", "Rina heard nothing"), hearing_error: T("תקלת שמיעה", "Hearing error"), answer_failed: T("תשובה נכשלה", "Answer failed"),
    false_wake: T("התעוררה בטעות (נבדק ונדחה)", "False wake (checked, ignored)"), short_talks: T("שיחה של משפט אחד", "One-line talk") };
  const people = Object.fromEntries(Object.entries(r.people || {}).map(([k, c]) => [k, c]));
  const pNames = Object.fromEntries(Object.keys(people).map((k) => [k, k === r.owner ? `${k} (${T("בעלת הטאבלט", "owner")})` : k]));
  $("#ad", v).innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px">
      ${stat(n(cur?.conversations ?? 0), T("שיחות ב-7 הימים האחרונים", "Talks in the last 7 days"), delta == null ? "" : (delta > 0 ? "▲ " : delta < 0 ? "▼ " : "") + T(`${delta > 0 ? "+" : ""}${delta} מול השבוע שלפני`, `${delta > 0 ? "+" : ""}${delta} vs the week before`))}
      ${stat(`${t.active_days}/${t.days || days}`, T("ימים עם שיחה", "Days with a talk"), T(`ברצף עכשיו: ${t.streak} ימים`, `Current streak: ${t.streak} days`))}
      ${stat(n(t.replies_per_talk), T("תשובות בשיחה (ממוצע)", "Answers per talk (avg)"), T(`${n(t.minutes)} דקות שיחה ב-${days} ימים`, `${n(t.minutes)} talk minutes in ${days} days`))}
      ${stat(ownerShare == null ? "–" : ownerShare + "%", T(`מהתשובות ל${r.owner || "בעלת הטאבלט"}`, `of answers went to ${r.owner || "the owner"}`), T("השאר: משפחה ואורחים", "The rest: family and visitors"))}
    </div>
    <div class="card"><h2>${T("שיחות ביום", "Talks per day")}</h2><p class="lead">${T(`${days} הימים האחרונים. מעבר עם העכבר (או נגיעה) על עמודה מראה את הפרטים.`, `The last ${days} days. Hover (or tap) a bar for details.`)}</p>
      ${bars(r.days, (x) => x.conversations, (x) => `${dLong(x.day)}: ${x.conversations} ${T("שיחות", "talks")}, ${x.replies} ${T("תשובות", "answers")}, ${x.minutes} ${T("דק׳", "min")}${x.owner_replies || x.other_replies ? ` (${r.owner || T("בעלים", "owner")} ${x.owner_replies}, ${T("אחרים", "others")} ${x.other_replies})` : ""}`,
        (x, i) => (i % Math.ceil(r.days.length / 7) === 0 || i === r.days.length - 1) ? dShort(x.day) : "")}</div>
    <div class="card"><h2>${T("מגמה שבועית", "Week by week")}</h2><p class="lead">${T("כל שורה = 7 ימים, מהשימוש הראשון ועד היום.", "Each row = 7 days, from first use to today.")}</p>
      <div style="overflow-x:auto"><table class="atab"><thead><tr><th>${T("שבוע", "Week")}</th><th>${T("שיחות", "Talks")}</th><th>${T("ימים פעילים", "Active days")}</th><th>${T("תשובות", "Answers")}</th><th>${T("דקות", "Minutes")}</th></tr></thead>
      <tbody>${wk.slice().reverse().map((w) => `<tr><td>${dShort(w.start)}–${dShort(w.end)}</td><td><b>${n(w.conversations)}</b></td><td>${w.active_days}/7</td><td>${n(w.replies)}</td><td>${n(w.minutes)}</td></tr>`).join("")}</tbody></table></div></div>
    <div class="card"><h2>${T("באילו שעות מדברים", "What time of day")}</h2><p class="lead">${T(`תשובות לפי שעה, ${days} הימים האחרונים.`, `Answers by hour, last ${days} days.`)}</p>
      ${bars(r.hours.map((c, h) => ({ h, c })), (x) => x.c, (x) => `${String(x.h).padStart(2, "0")}:00 · ${x.c} ${T("תשובות", "answers")}`, (x) => x.h % 3 === 0 ? String(x.h) : "", 90)}</div>
    <div class="card"><h2>${T("מי מדבר עם רינה", "Who talks with Rina")}</h2>${list(people, pNames)}</div>
    <div class="card"><h2>${T("איך מתחילה שיחה", "How a talk starts")}</h2>${list(r.sources || {}, SRC)}
      ${f.rina_offers ? `<p class="lead" style="margin:10px 0 0">${T(`רינה הציעה ${f.rina_offers} פעמים, נענתה ${f.offers_answered}.`, `Rina offered ${f.rina_offers} times, answered ${f.offers_answered}.`)}</p>` : ""}</div>
    <div class="card"><h2>${T("במה משתמשים", "What is used")}</h2>${list(r.features || {}, FEAT)}</div>
    <div class="card"><h2>${T("איפה זה נתקע", "Where it gets stuck")}</h2><p class="lead">${T("ירידה כאן לאורך זמן = רינה ובעלת הטאבלט מבינות זו את זו יותר טוב.", "Going down over time = Rina and the owner understand each other better.")}</p>${list(Object.fromEntries(Object.keys(FR).map((k) => [k, f[k] || 0])), FR)}</div>
    ${r.handover_at ? `<p class="lead" style="font-size:14px">${T(`נספר רק מהמסירה ללקוח: ${new Date(r.handover_at).toLocaleString(loc, { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}. משנים בעמוד ״טכני״.`, `Counted only from the handover: ${new Date(r.handover_at).toLocaleString(loc, { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}. Change it on the Technical page.`)}</p>` : ""}
    <p class="lead" style="color:var(--muted);font-size:14px">${T(`שימוש ראשון: ${r.first_use ? dLong(r.first_use) : "–"}. עד ${dShort(r.notes.starts_known_from)} לא נרשם איך התחילה שיחה ומי דיבר; מספר התשובות לפני כן הוא הערכה ממונה השימוש. ״היי רינה״ מול נגיעה נרשמים מגרסת הטאבלט הבאה.`,
      `First use: ${r.first_use ? dLong(r.first_use) : "–"}. Until ${dShort(r.notes.starts_known_from)}, how a talk started and who spoke weren't recorded; answers before then are estimated from the usage counter. "Hey Rina" vs tap is recorded from the next tablet build.`)}</p>`;
}

// ======================================================================
// Nirdi console: ONE pronunciation list for every tablet (staff only, with history)
// ======================================================================
// ▶ in the console: the browser's own Hebrew voice says the spelling the tablet uses. Close to the
// tablet's voice (Google, on the tablet) but not identical; the tablet's own ▶ is the final check.
function sayLikeTablet(say) {
  const ss = window.speechSynthesis;
  if (!ss) { toast(T("הדפדפן הזה לא יודע להקריא.", "This browser can't read aloud."), true); return; }
  const go = () => {
    const vs = ss.getVoices(), lang = EN ? "en" : "he";
    const v = vs.find((x) => x.lang?.toLowerCase().startsWith(lang) && /google/i.test(x.name)) || vs.find((x) => x.lang?.toLowerCase().startsWith(lang));
    if (!v && !EN) toast(T("אין בדפדפן הזה קול עברי. נסו ב-Chrome או Safari.", "No Hebrew voice in this browser. Try Chrome or Safari."), true);
    const u = new SpeechSynthesisUtterance(say); u.lang = EN ? "en-US" : "he-IL"; if (v) u.voice = v; u.rate = 0.9;
    ss.cancel(); ss.speak(u);
  };
  if (ss.getVoices().length) go(); else { ss.onvoiceschanged = () => { ss.onvoiceschanged = null; go(); }; setTimeout(go, 600); }
}
async function vWords() {
  $("#root").innerHTML = `<header class="top"><div class="in"><a class="brand" href="#tablets"><img src="nirdi-icon.svg" alt=""><div><b>Nirdi</b><small>${T("מסוף", "Console")} · ${esc(S.adminEmail)}</small></div></a><div class="sp"></div>
    <a class="pill" href="#tablets" style="text-decoration:none">${T("כל הטאבלטים", "All tablets")}</a><button class="pill" id="langBtn">${EN ? "עברית" : "English"}</button></div></header>
    <div class="wrap" style="display:block;max-width:820px"><div class="ph"><h1>${T("הגייה של שמות ומילים", "How names and words are pronounced")}</h1>
    <p>${T("רשימה אחת לכל הטאבלטים. רק צוות Nirdi יכול לשנות אותה. כל שינוי נשמר בהיסטוריה, ומילה שנמחקה אפשר להחזיר.", "One list for every tablet. Only Nirdi staff can change it. Every change is kept in the history, and a deleted word can be brought back.")}</p></div>
    <div class="card"><h2>${T("מילה חדשה או תיקון", "New word or a fix")}</h2>
      <div class="row2"><div class="field"><label for="ww">${T("המילה", "The word")}</label><input id="ww" placeholder="${T("למשל ריקה", "e.g. Siobhan")}"></div>
      <div class="field"><label for="ws">${T("איך להגיד אותה", "How to say it")}</label><input id="ws" dir="ltr" placeholder="${T("למשל Rika", "e.g. Shiv-awn")}"></div></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn quiet" id="wplay">▶ ${T("לשמוע לפני שמירה", "Hear before saving")}</button><button class="btn coral" id="wsave">${T("שמירה לכל הטאבלטים", "Save for all tablets")}</button></div>
      <p class="lead" style="margin:10px 0 0">${T("▶ כאן משמיע בקול של הדפדפן, קרוב לקול של רינה אבל לא זהה. הבדיקה הסופית: ▶ בהגדרות הטאבלט. הטאבלטים מקבלים את הרשימה תוך כמה דקות.", "▶ here uses the browser's voice: close to Rina's but not identical. Final check: ▶ in the tablet's settings. Tablets get the list within a few minutes.")}</p></div>
    <div class="card" id="pend" style="display:none"></div>
    <div class="card" style="padding:6px 20px" id="wl"><div class="empty"><span class="spin"></span></div></div>
    <div class="card" id="del" style="display:none"></div>
    <details class="help card"><summary>${T("היסטוריית שינויים", "Change history")}</summary><div id="hist" style="margin-top:10px"><div class="empty"><span class="spin"></span></div></div></details></div>`;
  $("#langBtn").onclick = () => setLang(EN ? "he" : "en");
  const ACT = { add: T("נוספה", "added"), change: T("שונתה", "changed"), delete: T("נמחקה", "deleted"), restore: T("הוחזרה", "restored"), approve: T("אושרה", "approved"), suggest: T("הוצעה מטאבלט", "suggested by a tablet"), snapshot: T("מצב התחלתי", "starting list") };
  const rowHtml = (w, btns) => `<div class="sw" style="align-items:center"><div class="t"><b>${esc(w.word)} → <span dir="ltr">${esc(w.say)}</span></b><span>${esc(w.by || "")}${w.at ? " · " + esc(ago(w.at)) : ""}</span></div>${btns}</div>`;
  const act = async (mode, word, say) => {
    try { await consoleApi({ mode, word, say }); toast(T("נשמר לכל הטאבלטים", "Saved for all tablets")); await draw(); }
    catch (e) { toast(e.message === "no_spelling" ? T("אין איות שמור למילה הזאת.", "No saved spelling for this word.") : T("השמירה נכשלה", "Saving failed"), true); }
  };
  const draw = async () => {
    let words;
    try { words = (await consoleApi({ mode: "pron_list" })).words || []; } catch { $("#wl").innerHTML = `<div class="empty">${T("לא הצלחתי לטעון.", "Couldn't load.")}</div>`; return; }
    const live = words.filter((w) => !w.deleted && !w.pending), pend = words.filter((w) => w.pending && !w.deleted), gone = words.filter((w) => w.deleted);
    $("#wl").innerHTML = `<div class="sec" style="margin-top:12px">${T(`ברשימה (${live.length})`, `On the list (${live.length})`)}</div>` + (live.map((w) => rowHtml(w,
      `<button class="ibtn" data-play="${esc(w.say)}" aria-label="${T("השמעה", "Play")}">▶</button><button class="ibtn" data-edit="${esc(w.word)}" aria-label="${T("תיקון", "Edit")}">✎</button><button class="ibtn" data-del="${esc(w.word)}" aria-label="${T("מחיקה", "Delete")}">✕</button>`)).join("") || `<div class="empty">${T("אין מילים.", "No words.")}</div>`);
    $("#pend").style.display = pend.length ? "" : "none";
    $("#pend").innerHTML = `<h2>${T("הצעות מטאבלטים", "Suggestions from tablets")}</h2><p class="lead">${T("מילים שהיו ברשימה הישנה של טאבלט. לא נשלחות לאף טאבלט עד שמאשרים.", "Words from a tablet's old list. Not sent to any tablet until approved.")}</p>` +
      pend.map((w) => rowHtml(w, `<button class="ibtn" data-play="${esc(w.say)}" aria-label="${T("השמעה", "Play")}">▶</button><button class="btn quiet" data-ok="${esc(w.word)}">${T("אישור", "Approve")}</button><button class="ibtn" data-del="${esc(w.word)}" aria-label="${T("דחייה", "Reject")}">✕</button>`)).join("");
    $("#del").style.display = gone.length ? "" : "none";
    $("#del").innerHTML = `<h2>${T("נמחקו", "Deleted")}</h2>` + gone.map((w) => rowHtml({ ...w, say: w.say || "…" }, `<button class="btn quiet" data-back="${esc(w.word)}">${T("החזרה", "Restore")}</button>`)).join("");
    $$("[data-edit]").forEach((b) => b.onclick = () => { const w = words.find((x) => x.word === b.dataset.edit); $("#ww").value = w.word; $("#ws").value = w.say; $("#ws").focus(); window.scrollTo(0, 0); });
    $$("[data-del]").forEach((b) => b.onclick = async () => { if (await confirmSheet(T(`למחוק את "${b.dataset.del}"?`, `Delete "${b.dataset.del}"?`), T("היא תימחק מכל הטאבלטים. אפשר להחזיר אותה אחר כך.", "It goes away on every tablet. You can bring it back later."), T("מחיקה", "Delete"), true)) act("pron_delete", b.dataset.del); });
    $$("[data-play]").forEach((b) => b.onclick = () => sayLikeTablet(b.dataset.play));
    $$("[data-ok]").forEach((b) => b.onclick = () => act("pron_approve", b.dataset.ok));
    $$("[data-back]").forEach((b) => b.onclick = () => act("pron_restore", b.dataset.back));
    try {
      const h = (await consoleApi({ mode: "pron_history" })).history || [];
      $("#hist").innerHTML = h.map((x) => `<div style="padding:6px 0;border-top:1px solid var(--line);font-size:14px"><b>${esc(x.word)}</b> ${esc(ACT[x.action] || x.action)}${x.before_say ? ` · <span dir="ltr">${esc(x.before_say)}</span>` : ""}${x.after_say && x.after_say !== x.before_say ? ` → <span dir="ltr">${esc(x.after_say)}</span>` : ""} <span style="color:var(--muted)">· ${esc(x.by_email || T("טאבלט", "tablet"))} · ${esc(new Date(x.at).toLocaleString(EN ? "en-GB" : "he-IL"))}</span></div>`).join("") || `<div class="empty">${T("אין עדיין שינויים.", "No changes yet.")}</div>`;
    } catch { $("#hist").innerHTML = ""; }
  };
  $("#wplay").onclick = () => { const w = $("#ww").value.trim(), say = $("#ws").value.trim(); if (say || w) sayLikeTablet(say || w); };
  $("#wsave").onclick = async () => {
    const w = $("#ww").value.trim(), say = $("#ws").value.trim();
    if (!w || !say || w.includes("=")) return toast(T("כתבו גם את המילה וגם איך להגיד אותה.", "Fill in both the word and how to say it."), true);
    await act("pron_save", w, say); $("#ww").value = ""; $("#ws").value = "";
  };
  draw();
}

route();
