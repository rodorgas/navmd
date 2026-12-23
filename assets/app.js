// Compiled from web/src. Edit it there, then run `npm run build` in web/.
"use strict";
(() => {
  // src/app.ts
  var part = (name, within = document) => within.querySelector(`[data-navmd="${name}"]`);
  var html = document.documentElement;
  var bar = part("bar");
  var content = part("content");
  var explorer = part("explorer");
  var explorerPanel = part("explorer-panel");
  var outline = part("outline");
  var filter = part("filter");
  var notice = part("notice");
  function stored(storage, key, fallback) {
    try {
      return JSON.parse(storage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }
  var toggles = [...document.querySelectorAll("[data-toggle]")];
  var isShown = (panel) => getComputedStyle(part(`${panel}-panel`)).display !== "none";
  function togglePanel(panel) {
    const show = !isShown(panel);
    delete html.dataset[panel];
    if (isShown(panel) !== show) html.dataset[panel] = show ? "open" : "closed";
    const { explorer: explorer2, outline: outline2 } = html.dataset;
    localStorage.setItem("navmd:panels", JSON.stringify({ explorer: explorer2, outline: outline2 }));
    describeToggles();
    describeHandles();
  }
  function describeToggles() {
    for (const button of toggles) button.setAttribute("aria-expanded", String(isShown(button.dataset.toggle)));
  }
  for (const button of toggles) button.addEventListener("click", () => togglePanel(button.dataset.toggle));
  addEventListener("resize", describeToggles);
  describeToggles();
  var handles = [...document.querySelectorAll("[data-resize]")];
  var widthOf = (panel) => part(`${panel}-panel`).getBoundingClientRect().width;
  function resizePanel(panel, width) {
    const property = `--${panel}-width`;
    const widths = stored(localStorage, "navmd:widths", {});
    if (width === void 0) {
      html.style.removeProperty(property);
      delete widths[panel];
    } else {
      html.style.setProperty(property, `${width}px`);
      widths[panel] = Math.round(widthOf(panel));
      html.style.setProperty(property, `${widths[panel]}px`);
    }
    localStorage.setItem("navmd:widths", JSON.stringify(widths));
    describeHandles();
  }
  function describeHandles() {
    for (const handle of handles) {
      handle.setAttribute("aria-valuenow", String(Math.round(widthOf(handle.dataset.resize))));
      handle.setAttribute("aria-valuemin", "160");
      handle.setAttribute("aria-valuemax", String(Math.round(innerWidth * 0.4)));
    }
  }
  for (const handle of handles) {
    const panel = handle.dataset.resize;
    const direction = panel === "explorer" ? 1 : -1;
    let grabbed;
    handle.addEventListener("mousedown", (event) => event.preventDefault());
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      handle.setPointerCapture(event.pointerId);
      grabbed = { x: event.clientX, width: widthOf(panel) };
    });
    handle.addEventListener("pointermove", (event) => {
      if (!grabbed || event.clientX === grabbed.x) return;
      resizePanel(panel, grabbed.width + direction * (event.clientX - grabbed.x));
    });
    handle.addEventListener("lostpointercapture", () => grabbed = void 0);
    handle.addEventListener("dblclick", () => resizePanel(panel));
    handle.addEventListener("keydown", (event) => {
      const step = { ArrowLeft: -16, ArrowRight: 16 }[event.key];
      if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      resizePanel(panel, widthOf(panel) + direction * step);
    });
  }
  addEventListener("resize", describeHandles);
  describeHandles();
  var explorerKey = `navmd:explorer:${html.dataset.root}`;
  var rememberedExplorer = () => stored(sessionStorage, explorerKey, { open: [], scroll: 0 });
  var openFolders = new Set(rememberedExplorer().open);
  var folders = () => [...explorer.querySelectorAll("details")];
  function noteOpenFolders() {
    for (const folder of folders()) if (folder.open) openFolders.add(folder.dataset.folder);
  }
  function arrangeExplorer() {
    const wanted = filter.value.trim().normalize().toLowerCase();
    for (const link of explorer.querySelectorAll("a")) {
      link.parentElement.hidden = !link.textContent.normalize().toLowerCase().includes(wanted);
    }
    for (const folder of folders().reverse()) {
      folder.parentElement.hidden = !folder.querySelector(":scope > ul > li:not([hidden])");
      folder.open = wanted !== "" || openFolders.has(folder.dataset.folder);
    }
  }
  explorer.addEventListener("click", (event) => {
    const folder = event.target.closest("summary")?.parentElement;
    if (!folder || filter.value.trim()) return;
    if (folder.open) openFolders.delete(folder.dataset.folder);
    else openFolders.add(folder.dataset.folder);
  });
  filter.addEventListener("input", arrangeExplorer);
  filter.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    filter.value = "";
    arrangeExplorer();
  });
  function revealCurrentFile() {
    const link = explorer.querySelector("[aria-current]");
    if (!link || !isShown("explorer")) return;
    const { top, bottom } = link.getBoundingClientRect();
    const panel = explorerPanel.getBoundingClientRect();
    if (top < panel.top + filter.offsetHeight || bottom > panel.bottom) {
      explorerPanel.scrollTop += top - panel.top - panel.height / 2;
    }
  }
  var shownExplorer = explorer.innerHTML;
  noteOpenFolders();
  arrangeExplorer();
  explorerPanel.scrollTop = rememberedExplorer().scroll;
  revealCurrentFile();
  addEventListener("pagehide", () => {
    const state = { open: [...openFolders], scroll: explorerPanel.scrollTop };
    sessionStorage.setItem(explorerKey, JSON.stringify(state));
  });
  var shownOutline = outline.innerHTML;
  function markCurrentHeading() {
    const links = [...outline.querySelectorAll("a")];
    const headings = links.map((link) => document.getElementById(decodeURIComponent(link.hash.slice(1))));
    const line = bar.offsetHeight + 80;
    let current = headings.findLastIndex((heading) => heading && heading.getBoundingClientRect().top <= line);
    const atEnd = scrollY > 0 && scrollY + innerHeight >= html.scrollHeight - 2;
    if (atEnd) current = headings.length - 1;
    links.forEach((link, i) => {
      if (i === Math.max(current, 0)) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    });
  }
  var marking = false;
  function markSoon() {
    if (marking) return;
    marking = true;
    requestAnimationFrame(() => {
      marking = false;
      markCurrentHeading();
    });
  }
  addEventListener("scroll", markSoon, { passive: true });
  addEventListener("resize", markSoon);
  markCurrentHeading();
  function keepPlace(change) {
    const visible = [...content.querySelectorAll("*")].filter((node) => node instanceof HTMLElement).map((node) => ({ node, box: node.getBoundingClientRect() })).filter(({ box }) => box.bottom > bar.offsetHeight && box.top < innerHeight);
    html.style.overflowAnchor = "none";
    const scroll = scrollY;
    const touched = /* @__PURE__ */ new Set();
    change(touched);
    if (scroll > 0) {
      const anchor = visible.find(({ node }) => node.isConnected && !touched.has(node));
      const top = anchor ? scrollY + anchor.node.getBoundingClientRect().top - anchor.box.top : scroll;
      scrollTo({ top, behavior: "instant" });
    }
    requestAnimationFrame(() => html.style.removeProperty("overflow-anchor"));
  }
  var sent = content.cloneNode(true);
  function replaceContent(next, touched) {
    const added = [];
    update(content, sent, next, touched, added);
    sent = next;
    prepare(added);
  }
  function update(live, before, after, touched, added) {
    touched.add(live);
    const liveNodes = [...live.childNodes];
    const oldNodes = [...before.childNodes];
    const newNodes = [...after.childNodes];
    const kept = matchUp(oldNodes.map(source), newNodes.map(source));
    const keptOld = new Set(kept.values());
    let old = 0;
    const removeUntil = (end) => {
      while (old < end) liveNodes[old++].remove();
    };
    newNodes.forEach((node, i) => {
      if (kept.has(i)) {
        removeUntil(kept.get(i));
        old++;
        return;
      }
      let gapEnd = old;
      while (gapEnd < oldNodes.length && !keptOld.has(gapEnd)) gapEnd++;
      const sameBlock = oldNodes.findIndex((other, j) => j >= old && j < gapEnd && isSameBlock(other, node));
      if (sameBlock !== -1) {
        removeUntil(sameBlock);
        update(liveNodes[old], oldNodes[old], node, touched, added);
        old++;
      } else {
        const copy = document.importNode(node, true);
        live.insertBefore(copy, liveNodes[old] ?? null);
        if (copy instanceof Element) added.push(copy);
      }
    });
    removeUntil(oldNodes.length);
  }
  var source = (node) => node.outerHTML ?? node.data;
  var BLOCKS = "ul, ol, li, table, thead, tbody, blockquote, details, div, section";
  function isSameBlock(a, b) {
    return a instanceof Element && a.matches(BLOCKS) && a.cloneNode(false).isEqualNode(b.cloneNode(false));
  }
  function matchUp(before, after) {
    const pairs = /* @__PURE__ */ new Map();
    let start = 0;
    while (start < before.length && start < after.length && before[start] === after[start]) {
      pairs.set(start, start++);
    }
    let oldEnd = before.length;
    let newEnd = after.length;
    while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
      pairs.set(--newEnd, --oldEnd);
    }
    const rows = oldEnd - start;
    const columns = newEnd - start;
    if (rows * columns > 1e7) return pairs;
    const width = columns + 1;
    const longest = new Uint32Array((rows + 1) * width);
    for (let i = rows - 1; i >= 0; i--) {
      for (let j = columns - 1; j >= 0; j--) {
        longest[i * width + j] = before[start + i] === after[start + j] ? longest[(i + 1) * width + j + 1] + 1 : Math.max(longest[(i + 1) * width + j], longest[i * width + j + 1]);
      }
    }
    for (let i = 0, j = 0; i < rows && j < columns; ) {
      if (before[start + i] === after[start + j]) pairs.set(start + j++, start + i++);
      else if (longest[(i + 1) * width + j] >= longest[i * width + j + 1]) i++;
      else j++;
    }
    return pairs;
  }
  function prepare(elements) {
    const all = (selector) => elements.flatMap((element) => [
      ...element.matches(selector) ? [element] : [],
      ...element.querySelectorAll(selector)
    ]);
    for (const link of all("a[href]")) {
      if (/^https?:$/.test(link.protocol) && link.origin !== location.origin) {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }
    }
    for (const code of all("pre > code.language-mermaid")) {
      const diagram = document.createElement("div");
      diagram.className = "diagram";
      const pre = code.parentElement;
      pre.replaceWith(diagram);
      diagram.append(pre);
      diagrams.set(diagram, code.textContent);
      draw(diagram);
    }
  }
  var diagrams = /* @__PURE__ */ new Map();
  var darkTheme = matchMedia("(prefers-color-scheme: dark)");
  var mermaidLoading;
  var drawn = 0;
  function loadMermaid() {
    mermaidLoading ??= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/_navmd/mermaid.js";
      script.onload = () => resolve(window.mermaid);
      script.onerror = () => reject(new Error("Could not load Mermaid"));
      document.head.append(script);
    });
    return mermaidLoading;
  }
  async function draw(diagram) {
    const text = diagrams.get(diagram);
    const result = document.createElement("div");
    try {
      const mermaid = await loadMermaid();
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        suppressErrorRendering: true,
        theme: darkTheme.matches ? "dark" : "default"
      });
      const { svg } = await mermaid.render(`navmd-diagram-${++drawn}`, text);
      result.innerHTML = svg;
    } catch (error) {
      const reason = document.createElement("p");
      reason.setAttribute("role", "alert");
      reason.textContent = `This diagram could not be drawn: ${error.message ?? error}`;
      const pre = document.createElement("pre");
      pre.textContent = text;
      result.append(reason, pre);
    }
    if (!diagram.isConnected) return;
    keepPlace((touched) => {
      for (let around = diagram.parentElement; around !== content; around = around.parentElement) touched.add(around);
      diagram.replaceChildren(...result.childNodes);
    });
  }
  darkTheme.addEventListener("change", () => {
    for (const diagram of diagrams.keys()) {
      if (diagram.isConnected) draw(diagram);
      else diagrams.delete(diagram);
    }
  });
  prepare([...content.children]);
  var ANY = /* @__PURE__ */ Symbol("any image");
  function reloadImages(changed) {
    for (const img of content.querySelectorAll("img[src]")) {
      const url = new URL(img.src);
      if (url.origin !== location.origin) continue;
      if (changed !== ANY && !changed.includes(decodeURIComponent(url.pathname))) continue;
      url.searchParams.set("v", String(Date.now()));
      img.src = url.href;
    }
  }
  function showNotice(text) {
    notice.textContent = text;
    notice.hidden = text === "";
  }
  async function refresh(changed) {
    const response = await fetch(location.pathname, { headers: { accept: "text/html" } });
    if (response.redirected) {
      location.replace(response.url);
      return;
    }
    const next = new DOMParser().parseFromString(await response.text(), "text/html");
    const { root, status } = next.documentElement.dataset;
    if (root !== html.dataset.root) {
      showNotice("navmd is now serving another folder at this address. Reload to see it.");
      return;
    }
    const newExplorer = part("explorer", next).innerHTML;
    if (newExplorer !== shownExplorer) {
      shownExplorer = newExplorer;
      explorer.innerHTML = newExplorer;
      arrangeExplorer();
    }
    if (status !== "200" && html.dataset.status === "200") {
      showNotice("This file no longer exists. You are reading its last version.");
      return;
    }
    showNotice("");
    html.dataset.status = status;
    document.title = next.title;
    keepPlace((touched) => {
      replaceContent(part("content", next), touched);
      reloadImages(changed);
    });
    const newOutline = part("outline", next).innerHTML;
    if (newOutline !== shownOutline) {
      shownOutline = newOutline;
      outline.innerHTML = newOutline;
    }
    markCurrentHeading();
  }
  var refreshing = Promise.resolve();
  function refreshSoon(changed) {
    refreshing = refreshing.then(() => refresh(changed)).catch(() => {
    });
  }
  var stream;
  var missedImages = false;
  function followChanges() {
    if (document.visibilityState !== "visible") {
      stopFollowing();
      return;
    }
    if (stream) return;
    stream = new EventSource("/_navmd/changes");
    stream.onopen = () => {
      refreshSoon(missedImages ? ANY : []);
      missedImages = false;
    };
    stream.onerror = () => missedImages = true;
    stream.onmessage = ({ data }) => refreshSoon(JSON.parse(data).map(decodeURIComponent));
  }
  function stopFollowing() {
    stream?.close();
    stream = void 0;
    missedImages = true;
  }
  document.addEventListener("visibilitychange", followChanges);
  addEventListener("pagehide", stopFollowing);
  addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    openFolders = new Set(rememberedExplorer().open);
    arrangeExplorer();
    followChanges();
  });
  followChanges();
})();
