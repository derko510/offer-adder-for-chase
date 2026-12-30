(() => {
  if (window !== window.top || document.querySelector("offer-adder-for-chase")) return;
  const { scan, group, add, loadArt, artFor } = globalThis.AutoChase;

  // ---------- state ----------
  let state = null; // { profileId, cards }
  let rows = []; // offers that can still be added
  let addedRows = []; // offers Chase lists as added
  let view = "todo"; // todo | added
  let phase = "idle"; // idle | scanning | adding | checking
  let scope = "all";
  let query = "";
  let sort = { key: "merchant", dir: 1 };
  let picked = new Set();
  let notice = "";
  let result = null; // { text, good }
  let progress = null; // { sent, total, perCard: Map(cardId -> {sent,total}) }
  let aborter = null;
  let open = false;
  let dismissed = false;
  let autoAdd = false;
  let returnFocus = null;

  // ---------- helpers ----------
  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "face") el.style.setProperty("--face", v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    el.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
    return el;
  }
  function icon(d, size = 18) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    for (const [k, v] of Object.entries({
      width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
      "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
    })) svg.setAttribute(k, v);
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", d);
    svg.append(p);
    return svg;
  }
  const ICON = {
    close: "M6 6l12 12M18 6L6 18",
    refresh: "M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7",
    search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
    up: "M12 19V5M6 11l6-6 6 6",
    down: "M12 5v14M6 13l6 6 6-6",
    bank: "M4 10l8-5 8 5M4 10h16M6 10v7M10 10v7M14 10v7M18 10v7M4 20h16",
    check: "M5 12.5l4.5 4.5L19 7.5",
  };
  const plural = (n, one, many = one + "s") => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
  const money = (n) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  // Chase offers end at 11:59 PM Eastern, so show the Eastern date.
  const day = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" });

  function face(card) {
    const n = card.name.toLowerCase();
    if (n.includes("reserve")) return "#1f2b3a";
    if (n.includes("sapphire")) return "#1b3f86";
    if (n.includes("unlimited")) return "#0d6e8c";
    if (n.includes("freedom")) return "#1769b5";
    if (n.includes("prime") || n.includes("amazon")) return "#37506a";
    if (n.includes("ink")) return "#4a3f6b";
    if (/checking|college|savings/.test(n)) return "#0b5cab";
    return "#4b5d70";
  }
  /** The card's real picture, or a plain drawn card when Chase has none (checking accounts). */
  function picture(card, cls) {
    const el = h("span", { class: cls, face: face(card) });
    const src = artFor(card);
    if (!src && cls === "face") el.append(icon(ICON.bank, 34));
    if (src) el.append(h("img", { src, alt: "", decoding: "sync", onerror: (e) => e.target.remove() }));
    return el;
  }
  const cards = () => state?.cards ?? [];
  const cardById = (id) => cards().find((c) => c.id === id);
  const inScope = (row) => (scope === "all" ? row.cardIds : row.cardIds.filter((id) => id === scope));
  const busy = () => phase !== "idle";

  function visibleRows(from = rows) {
    const q = query.trim().toLowerCase();
    const val = (r) => (sort.key === "merchant" ? r.merchant.toLowerCase() : r[sort.key]);
    return from
      .filter((r) => inScope(r).length && (!q || `${r.merchant} ${r.headline}`.toLowerCase().includes(q)))
      .sort((a, b) => {
        const x = val(a), y = val(b);
        if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // blanks last
        const d = typeof x === "string" ? x.localeCompare(y) : x - y;
        return d * sort.dir || a.merchant.localeCompare(b.merchant);
      });
  }
  const jobsFor = (list) => list.flatMap((r) => inScope(r).map((cardId) => ({ cardId, offerId: r.id })));
  const allJobs = () => rows.flatMap((r) => r.cardIds.map((cardId) => ({ cardId, offerId: r.id })));
  const pickedRows = () => visibleRows().filter((r) => picked.has(r.id));

  // ---------- actions ----------
  function take(next) {
    state = next;
    rows = group(next.cards, false);
    addedRows = group(next.cards, true);
    const ids = new Set(rows.map((r) => r.id));
    picked = new Set([...picked].filter((id) => ids.has(id)));
    if (scope !== "all" && !cardById(scope)) scope = "all";
    loadArt(next.cards).then((found) => found && render());
    const failed = next.cards.filter((c) => c.error);
    notice = failed.length ? `Couldn't load ${failed.map((c) => `${c.name} (${c.last4})`).join(", ")}. Scan again to retry.` : "";
  }

  async function doScan() {
    if (busy()) return;
    phase = "scanning"; notice = ""; result = null;
    render();
    try {
      take(await scan());
    } catch (e) {
      notice = e.message;
    }
    phase = "idle";
    render();
  }

  async function doAdd(jobs) {
    if (busy() || !jobs.length) return;
    aborter = new AbortController();
    const perCard = new Map();
    for (const j of jobs) {
      const p = perCard.get(j.cardId) ?? { sent: 0, total: 0 };
      p.total++;
      perCard.set(j.cardId, p);
    }
    progress = { sent: 0, total: jobs.length, perCard };
    phase = "adding"; notice = ""; result = null; dismissed = false;
    render();
    let frame = 0;
    const out = await add(state, jobs, {
      signal: aborter.signal,
      onProgress: ({ sent, cardId }) => {
        progress.sent = sent;
        perCard.get(cardId).sent++;
        frame ||= requestAnimationFrame(() => { frame = 0; renderProgress(); });
      },
      onChecking: () => { phase = "checking"; render(); },
    });
    cancelAnimationFrame(frame);
    take(out.state);
    if (out.notice) notice = out.notice;
    const secs = (out.ms / 1000).toFixed(1);
    if (out.added === null) {
      result = { text: "Requests sent, but Chase couldn't confirm them. Scan again to check.", good: false };
    } else if (out.stopped) {
      result = { text: `Stopped. ${plural(out.added, "offer")} added.`, good: false };
    } else if (out.missed) {
      result = { text: `Added ${out.added.toLocaleString("en-US")} of ${plural(out.added + out.missed, "offer")}. Chase didn't confirm the other ${out.missed}.`, good: false };
    } else {
      result = { text: `Added ${plural(out.added, "offer")} in ${secs} seconds.`, good: true };
      picked.clear();
    }
    phase = "idle"; progress = null; aborter = null;
    render();
  }

  function show() {
    if (open) return;
    open = true;
    returnFocus = root.activeElement;
    render();
    ui.close.focus();
    if (!state) doScan();
  }
  function hide() {
    if (!open) return;
    open = false;
    render();
    returnFocus?.isConnected && returnFocus.focus();
  }

  // ---------- static structure ----------
  const host = document.createElement("offer-adder-for-chase");
  const shadow = host.attachShadow({ mode: "open" });
  const root = shadow;
  // A plain <style>: Firefox content scripts can't use adoptedStyleSheets.
  shadow.append(h("style", {}, globalThis.AutoChaseStyles));

  const ui = {};
  ui.launcherText = h("p", { role: "status" });
  ui.launcherAdd = h("button", { class: "primary", type: "button", "data-ac": "launcher-add", onclick: () => doAdd(allJobs()) });
  ui.launcherOpen = h("button", { class: "quiet", type: "button", "data-ac": "launcher-open", onclick: show }, "See offers");
  ui.launcherClose = h("button", { class: "icon quiet", type: "button", "aria-label": "Hide", onclick: () => { dismissed = true; result = null; render(); } }, icon(ICON.close, 16));
  ui.launcher = h("div", { class: "launcher", "data-ac": "launcher", hidden: true }, ui.launcherText, ui.launcherAdd, ui.launcherOpen, ui.launcherClose);

  ui.summary = h("p", { class: "summary" });
  ui.rescan = h("button", { class: "icon", type: "button", "data-ac": "rescan", "aria-label": "Scan again", title: "Scan again", onclick: doScan }, icon(ICON.refresh));
  ui.close = h("button", { class: "icon", type: "button", "data-ac": "close", "aria-label": "Close", onclick: hide }, icon(ICON.close));
  ui.wallet = h("div", { class: "wallet", role: "radiogroup", "aria-label": "Card" });
  ui.notice = h("p", { class: "notice", role: "alert", hidden: true });
  ui.search = h("input", {
    type: "search", "data-ac": "search", placeholder: "Search offers", "aria-label": "Search offers",
    oninput: (e) => { query = e.target.value; renderList(); renderFooter(); },
  });
  const tab = (id, label) => {
    ui[id] = h("button", { type: "button", "data-ac": "view", "data-view": id, onclick: () => { view = id; renderList(); renderFooter(); } }, label);
    return ui[id];
  };
  ui.views = h("div", { class: "views", role: "group", "aria-label": "Show" }, tab("todo", "To add"), tab("added", "Added"));
  ui.list = h("div", { class: "list" });
  ui.auto = h("input", {
    type: "checkbox", role: "switch", class: "switch", "data-ac": "auto",
    onchange: (e) => { autoAdd = e.target.checked; chrome.storage.local.set({ autoAdd }); },
  });
  ui.status = h("p", { class: "status", "data-ac": "status", role: "status" });
  ui.add = h("button", {
    class: "primary", type: "button", "data-ac": "add",
    onclick: () => { const p = pickedRows(); doAdd(jobsFor(p.length ? p : visibleRows())); },
  });
  ui.stop = h("button", { class: "quiet", type: "button", "data-ac": "stop", hidden: true, onclick: () => aborter?.abort() }, "Stop");
  ui.panel = h("section", { class: "panel", role: "dialog", "aria-modal": "true", "aria-label": "Chase offers", "data-ac": "panel" },
    h("header", { class: "top" },
      h("div", { class: "title" }, h("div", {}, h("h2", {}, "Chase offers"), ui.summary), ui.rescan, ui.close),
      ui.wallet),
    ui.notice,
    h("div", { class: "tools" }, h("div", { class: "search" }, icon(ICON.search), ui.search), ui.views),
    ui.list,
    h("footer", { class: "bottom" },
      h("label", { class: "auto" }, ui.auto, "Add new offers when I open Chase"),
      ui.status, ui.stop, ui.add));
  ui.scrim = h("div", { class: "scrim", hidden: true, onmousedown: (e) => e.target === ui.scrim && hide() }, ui.panel);
  shadow.append(h("div", { class: "root" }, ui.launcher, ui.scrim));

  // Keep typing and shortcuts inside the panel, and Tab within it.
  for (const type of ["keydown", "keyup", "keypress"]) {
    host.addEventListener(type, (e) => {
      if (type === "keydown" && open) {
        if (e.key === "Escape") hide();
        else if (e.key === "Tab") {
          const f = [...ui.panel.querySelectorAll("button, input")].filter((x) => !x.disabled && x.tabIndex >= 0 && x.offsetParent);
          const at = shadow.activeElement;
          if (e.shiftKey ? at === f[0] : at === f[f.length - 1]) {
            e.preventDefault();
            (e.shiftKey ? f[f.length - 1] : f[0]).focus();
          }
        }
      }
      e.stopPropagation();
    });
  }
  ui.wallet.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...ui.wallet.children];
    const next = all[(all.indexOf(shadow.activeElement) + step + all.length) % all.length];
    pickScope(next.dataset.card);
  });

  function pickScope(id) {
    scope = id;
    picked.clear();
    render();
    ui.wallet.querySelector('[aria-checked="true"]')?.focus();
  }

  // ---------- rendering ----------
  function renderWallet() {
    const one = (id, name, count, last4, visual, failed) =>
      h("button", {
        class: "card", type: "button", role: "radio", "data-ac": "card", "data-card": id,
        "aria-checked": String(scope === id), tabindex: scope === id ? 0 : -1, disabled: busy(), title: name,
        "aria-label": `${name}${last4 ? ` ending ${last4}` : ""}, ${failed ? "couldn't load" : plural(count, "offer") + " to add"}`,
        onclick: () => pickScope(id),
      },
        visual,
        h("span", { class: "name" }, name),
        h("span", { class: "foot" },
          h("span", { class: "last4" }, last4 || plural(cards().length, "card")),
          h("span", { class: "count" }, failed ? "!" : left(count))));
    ui.wallet.hidden = !state;
    ui.wallet.replaceChildren(
      one("all", "All cards", allJobs().length, "",
        h("span", { class: "face every" }, cards().slice(0, 6).map((c) => picture(c, "mini")))),
      ...cards().map((c) => {
        const visual = picture(c, "face");
        visual.append(h("span", { class: "veil", hidden: !progress?.perCard.has(c.id) }));
        return one(c.id, c.name, toAdd(c.id), c.last4, visual, !!c.error);
      }));
  }
  const toAdd = (id) => rows.filter((r) => r.cardIds.includes(id)).length;
  const left = (n) => (n ? n.toLocaleString("en-US") : icon(ICON.check, 20));

  function renderProgress() {
    if (!progress) return;
    ui.status.className = "status";
    ui.status.textContent = phase === "checking"
      ? "Checking with Chase"
      : `Adding ${progress.sent.toLocaleString("en-US")} of ${progress.total.toLocaleString("en-US")}`;
    ui.launcherText.textContent = ui.status.textContent;
    for (const [id, p] of progress.perCard) {
      const el = ui.wallet.querySelector(`[data-card="${CSS.escape(id)}"]`);
      if (!el) continue;
      el.style.setProperty("--done", p.sent / p.total);
      el.querySelector(".count").replaceChildren(left(toAdd(id) - p.sent));
    }
    ui.wallet.querySelector('[data-card="all"] .count')?.replaceChildren(left(allJobs().length - progress.sent));
  }

  function renderList() {
    if (!state) {
      ui.list.replaceChildren(phase === "scanning"
        ? h("div", { class: "ghosts", "aria-hidden": "true" }, Array.from({ length: 7 }, () => h("div", {}, h("i"), h("b"), h("u"))))
        : h("div", { class: "empty" }, h("div", {},
          h("strong", {}, "No offers loaded"), h("p", {}, "Use the scan button at the top to try again."))));
      return;
    }
    const showAdded = view === "added";
    const list = visibleRows(showAdded ? addedRows : rows);
    if (!list.length) {
      const total = cards().reduce((n, c) => n + c.offers.size, 0);
      const c = scope !== "all" && cardById(scope);
      const [head, body] = query.trim()
        ? ["No offers match your search", "Try part of the merchant's name."]
        : c?.error ? [`Couldn't load ${c.name}`, "Scan again to retry this card."]
        : showAdded ? ["Nothing added yet", "Offers appear here once Chase lists them as added."]
        : c ? [`${c.name} has every offer`, "Nothing left to add on this card."]
        : ["You have every offer", `All ${total.toLocaleString("en-US")} offers are already on your cards.`];
      const done = !query.trim() && !c?.error && !showAdded;
      ui.list.replaceChildren(h("div", { class: "empty" }, h("div", {}, done && h("span", { class: "seal" }, icon(ICON.check, 34)), h("strong", {}, head), h("p", {}, body),
        done && h("button", { class: "quiet", type: "button", onclick: () => { ui.added.click(); ui.added.focus(); } }, "See added offers"))));
      return;
    }
    const ticked = list.filter((r) => picked.has(r.id)).length;
    const all = h("input", {
      type: "checkbox", "data-ac": "select-all", "aria-label": "Select all", disabled: busy(),
      onchange: () => {
        for (const r of list) ticked === list.length ? picked.delete(r.id) : picked.add(r.id);
        renderList(); renderFooter();
        ui.list.querySelector('[data-ac="select-all"]')?.focus();
      },
    });
    all.checked = ticked === list.length;
    all.indeterminate = ticked > 0 && ticked < list.length;
    const head = (key, label, cls) => {
      const on = sort.key === key;
      return h("th", { class: cls, scope: "col", "aria-sort": on ? (sort.dir > 0 ? "ascending" : "descending") : null },
        h("button", {
          type: "button", class: on ? "on" : "", "data-ac": "sort", "data-key": key,
          onclick: () => {
            sort = { key, dir: on ? -sort.dir : key === "value" ? -1 : 1 };
            renderList();
            ui.list.querySelector(`[data-ac="sort"][data-key="${key}"]`)?.focus();
          },
        }, label, on && icon(sort.dir > 0 ? ICON.up : ICON.down, 13)));
    };
    ui.list.replaceChildren(h("table", {},
      h("thead", {}, h("tr", {},
        !showAdded && h("th", { class: "tick" }, all),
        head("merchant", "Offer"),
        head("value", "Most you get", "num"),
        head("spend", "Minimum spend", "num hide-narrow"),
        head("ends", "Ends", "num"),
        h("th", { class: "hide-narrow", scope: "col" }, h("span", { style: "color:var(--ink-soft);font-size:13px;font-weight:600" }, showAdded ? "Added to" : "Cards")))),
      h("tbody", {}, list.map((r) => renderRow(r, showAdded)))));
  }

  function renderRow(r, isAdded) {
    const box = h("input", { type: "checkbox", "data-ac": "row-check", "aria-label": `Select ${r.merchant}, ${r.headline}`, disabled: busy() });
    box.checked = picked.has(r.id);
    const initial = r.merchant.trim().charAt(0).toUpperCase();
    const logo = h("span", { class: "logo", "aria-hidden": "true" }, initial);
    if (r.logo) {
      const img = h("img", { src: r.logo, alt: "", loading: "lazy", onerror: () => logo.replaceChildren(initial) });
      logo.replaceChildren(img);
    }
    const tr = h("tr", {
      class: isAdded ? "fixed" : box.checked ? "picked" : "", "data-ac": isAdded ? "added-row" : "row", "data-offer": r.id,
      onclick: (e) => {
        if (busy() || isAdded) return;
        if (e.target !== box) box.checked = !box.checked;
        box.checked ? picked.add(r.id) : picked.delete(r.id);
        tr.classList.toggle("picked", box.checked);
        const all = ui.list.querySelector('[data-ac="select-all"]');
        const list = visibleRows();
        const n = list.filter((x) => picked.has(x.id)).length;
        all.checked = n === list.length;
        all.indeterminate = n > 0 && n < list.length;
        renderFooter();
      },
    },
      !isAdded && h("td", { class: "tick" }, box),
      h("td", {}, h("div", { class: "offer" }, logo, h("div", {}, h("div", { class: "merchant" }, r.merchant), h("div", { class: "headline" }, r.headline),
          h("div", { class: "minis" }, inScope(r).map((id) => picture(cards().find((c) => c.id === id), "mini")))))),
      h("td", { class: "num" }, r.value === null ? h("span", { class: "none" }, "No limit listed") : money(r.value)),
      h("td", { class: "num hide-narrow" }, r.spend ? money(r.spend) : h("span", { class: "none" }, "None")),
      h("td", { class: r.daysLeft !== null && r.daysLeft <= 3 ? "num soon" : "num" }, r.ends ? day.format(r.ends) : ""),
      h("td", { class: "hide-narrow" }, h("div", { class: "chips" }, inScope(r).map((id) => {
        const c = cardById(id);
        return h("span", { class: "chip", title: c.name }, picture(c, "mini"), c.last4);
      }))));
    return tr;
  }

  function renderFooter() {
    for (const id of ["todo", "added"]) ui[id].setAttribute("aria-pressed", String(view === id));
    const uses = (list) => list.reduce((n, r) => n + inScope(r).length, 0).toLocaleString("en-US");
    ui.todo.textContent = `To add ${uses(rows)}`;
    ui.added.textContent = `Added ${uses(addedRows)}`;
    ui.views.hidden = !state;
    const p = pickedRows();
    const n = jobsFor(p.length ? p : visibleRows()).length;
    ui.add.disabled = busy() || !n;
    ui.add.textContent = busy() && phase !== "scanning" ? "Adding offers"
      : p.length ? `Add ${n.toLocaleString("en-US")} selected`
      : !n ? "Nothing to add"
      : query.trim() ? `Add ${n.toLocaleString("en-US")} shown`
      : `Add all ${n.toLocaleString("en-US")}`;
    ui.stop.hidden = !progress;
    ui.auto.checked = autoAdd;
    if (!progress) {
      ui.status.textContent = result?.text ?? "";
      ui.status.className = result?.good ? "status good" : "status";
    }
  }

  function render() {
    const total = allJobs().length;
    const withOffers = cards().filter((c) => rows.some((r) => r.cardIds.includes(c.id))).length;
    ui.scrim.hidden = !open;
    ui.launcher.hidden = open || dismissed || !(total || progress || result);
    ui.launcherText.textContent = (result && [result.text, !result.good && notice].filter(Boolean).join(" ")) ?? `${plural(total, "offer")} to add on ${plural(withOffers, "card")}`;
    ui.launcherAdd.textContent = "Add all";
    ui.launcherAdd.hidden = !!progress || !total;
    ui.launcherAdd.disabled = busy();
    ui.launcherClose.hidden = !!progress;
    if (open) {
      ui.summary.textContent = phase === "scanning" ? "Reading offers on all your cards"
        : !state ? "" : total ? `${plural(total, "offer")} to add on ${plural(withOffers, "card")}`
        : `Nothing left to add on ${plural(cards().length, "card")}`;
      ui.rescan.disabled = busy();
      ui.rescan.classList.toggle("spin", phase === "scanning");
      ui.search.disabled = !state;
      ui.notice.hidden = !notice;
      ui.notice.textContent = notice;
      renderWallet();
      renderList();
      renderFooter();
    }
    renderProgress();
  }

  // ---------- start ----------
  document.documentElement.append(host);
  chrome.runtime.onMessage.addListener((m) => { if (m?.type === "open-panel") show(); });
  chrome.storage.local.get({ autoAdd: false }).then(async (s) => {
    autoAdd = s.autoAdd === true;
    render();
    const start = async () => {
      await doScan();
      if (state && autoAdd) await doAdd(allJobs());
    };
    await start();
    // If the first scan ran before sign-in finished, try again as the dashboard changes pages.
    window.addEventListener("hashchange", () => { if (!state && !busy()) start(); });
  });
})();
