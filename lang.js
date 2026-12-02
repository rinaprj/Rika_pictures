// Language of the family pages: Hebrew (default) or English. Chosen with the link at the top
// (or ?lang=en), remembered in this browser. Static texts carry their English in data-en
// (text), data-en-html (rich text) or data-en-ph (placeholder); scripts use T(hebrew, english).
const RINA_EN = (() => {
  let l = "";
  try {
    const q = new URLSearchParams(location.search).get("lang");
    if (q === "en" || q === "he") localStorage.setItem("rina-lang", q);
    l = localStorage.getItem("rina-lang") || "";
  } catch { /* private mode: Hebrew */ }
  return l === "en";
})();
const T = (he, en) => (RINA_EN ? en : he);
function setLang(l) { try { localStorage.setItem("rina-lang", l); } catch {} location.reload(); }
(function applyLang() {
  if (RINA_EN) {
    document.documentElement.lang = "en"; document.documentElement.dir = "ltr";
    document.querySelectorAll("[data-en]").forEach((el) => { el.textContent = el.dataset.en; });
    document.querySelectorAll("[data-en-html]").forEach((el) => { el.innerHTML = el.dataset.enHtml; });
    document.querySelectorAll("[data-en-ph]").forEach((el) => { el.placeholder = el.dataset.enPh; });
    const t = document.querySelector("title[data-en]"); if (t) document.title = t.dataset.en;
  }
  const sw = document.getElementById("langSwitch");
  if (sw) { sw.textContent = RINA_EN ? "עברית" : "English"; sw.onclick = (e) => { e.preventDefault(); setLang(RINA_EN ? "he" : "en"); }; }
})();
