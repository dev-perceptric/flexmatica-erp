/** The script that puts a form in a website: <div data-flexmatica-form="key"></div>, or a button that opens one:
 *  data-flexmatica-popup="key". Written for every browser a visitor may have, and it reads nothing from the page except its
 *  address and how the visitor got there. */
export const EMBED = String.raw`(function () {
  var me = document.currentScript;
  if (!me) return;
  // A second copy, as a website that swaps its pages adds, only looks for new forms.
  if (window.__flexmaticaForms) { if (window.__flexmaticaForms.start) window.__flexmaticaForms.start(); return; }
  var base = new URL(me.src).origin;
  var UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];

  // The campaign that brought them counts even when they look around first.
  var first = { page: location.origin + location.pathname, ref: document.referrer };
  var here = new URLSearchParams(location.search);
  UTM.forEach(function (k) { if (here.get(k)) first[k] = here.get(k); });
  try {
    var kept = JSON.parse(sessionStorage.getItem("flexmatica-source") || "null");
    if (kept) { first.ref = kept.ref || first.ref; UTM.forEach(function (k) { if (!first[k] && kept[k]) first[k] = kept[k]; }); }
    sessionStorage.setItem("flexmatica-source", JSON.stringify(first));
  } catch (e) { /* A browser that keeps nothing. */ }

  function frame(key, way) {
    var q = new URLSearchParams({ embed: "1", way: way });
    Object.keys(first).forEach(function (k) { if (first[k]) q.set(k, first[k]); });
    // The page it is on now, which isn't the one they came in on when a website swaps its pages.
    q.set("page", location.origin + location.pathname);
    var f = document.createElement("iframe");
    f.src = base + "/f/" + encodeURIComponent(key) + "?" + q;
    f.title = "Form";
    f.style.cssText = "display:block;width:100%;height:" + (way === "popup" ? "60vh" : "420px") + ";border:0;background:transparent;color-scheme:light";
    f.setAttribute("allowtransparency", "true");
    return f;
  }

  function popup(key) {
    var before = document.activeElement;
    var back = document.createElement("div");
    back.setAttribute("role", "dialog");
    back.setAttribute("aria-modal", "true");
    back.setAttribute("aria-label", "Form");
    back.style.cssText = "position:fixed;inset:0;z-index:2147483000;overflow-y:auto;overscroll-behavior:contain;background:rgba(15,15,20,.55);padding:24px 12px;opacity:0;transition:opacity .2s ease";
    var card = document.createElement("div");
    card.style.cssText = "position:relative;max-width:640px;margin:0 auto;border-radius:16px;overflow:hidden;transform:translateY(12px);transition:transform .24s cubic-bezier(.2,.8,.2,1)";
    var x = document.createElement("button");
    x.type = "button";
    x.setAttribute("aria-label", "Close");
    x.textContent = "\u00d7";
    x.style.cssText = "position:absolute;top:10px;right:10px;z-index:1;width:36px;height:36px;border:0;border-radius:50%;background:rgba(255,255,255,.92);color:#333;box-shadow:0 1px 4px rgba(0,0,0,.2);font:24px/1 sans-serif;cursor:pointer";
    card.appendChild(x);
    card.appendChild(frame(key, "popup"));
    back.appendChild(card);
    document.body.appendChild(back);
    var was = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    requestAnimationFrame(function () { back.style.opacity = "1"; card.style.transform = "none"; });
    x.focus();
    function close() {
      document.removeEventListener("keydown", keys);
      document.documentElement.style.overflow = was;
      back.remove();
      if (before && before.focus) before.focus();
    }
    function keys(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", keys);
    x.onclick = close;
    back.onclick = function (e) { if (e.target === back) close(); };
  }

  // Only what our own frames say counts, and a frame can only change its own height or send the visitor to a secure address.
  addEventListener("message", function (e) {
    if (e.origin !== base || !e.data || !e.data.flexmatica) return;
    var all = document.querySelectorAll("iframe");
    for (var i = 0; i < all.length; i++) {
      if (all[i].contentWindow !== e.source) continue;
      if (e.data.flexmatica === "size") all[i].style.height = Math.min(20000, Math.max(80, Number(e.data.height) || 0)) + "px";
      if (e.data.flexmatica === "top" && all[i].getBoundingClientRect().top < 0) all[i].scrollIntoView({ block: "start" });
      if (e.data.flexmatica === "go" && /^https:\/\//.test(e.data.url)) location.assign(e.data.url);
    }
  });

  function start() {
    document.querySelectorAll("[data-flexmatica-form]").forEach(function (el) {
      if (!el.firstChild) el.appendChild(frame(el.getAttribute("data-flexmatica-form"), "website"));
    });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-flexmatica-popup]");
    if (b) { e.preventDefault(); popup(b.getAttribute("data-flexmatica-popup")); }
  });
  window.__flexmaticaForms = { start: start };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  // Some websites change pages without loading them, so a form's place can appear at any time. Once per frame is enough.
  var soon = false;
  if (window.MutationObserver) new MutationObserver(function () {
    if (soon) return;
    soon = true;
    requestAnimationFrame(function () { soon = false; start(); });
  }).observe(document.documentElement, { childList: true, subtree: true });
})();`;
