// Compiled from web/src. Edit it there, then run `npm run build` in web/.
"use strict";
(() => {
  // src/mermaid.ts
  var loading;
  var drawn = 0;
  function load() {
    loading ??= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/_navmd/mermaid.js";
      script.onload = () => resolve(window.mermaid);
      script.onerror = () => reject(new Error("Could not load Mermaid"));
      document.head.append(script);
    });
    return loading;
  }
  async function drawMermaid(text, dark) {
    const mermaid = await load();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      theme: dark ? "dark" : "default"
    });
    const { svg } = await mermaid.render(`navmd-diagram-${++drawn}`, text);
    return svg;
  }

  // src/patch.ts
  function patch(live, before, after, touched, added) {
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
        patch(liveNodes[old], oldNodes[old], node, touched, added);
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

  // src/urls.ts
  function percentDecode(text) {
    return text.replace(/(?:%[0-9a-f]{2})+/gi, (escapes) => {
      const bytes = escapes.slice(1).split("%").map((hex) => parseInt(hex, 16));
      return new TextDecoder("utf-8", { ignoreBOM: true }).decode(Uint8Array.from(bytes));
    });
  }

  // src/content.ts
  function createContent(element, covered) {
    let sent = element.cloneNode(true);
    const diagrams = /* @__PURE__ */ new Map();
    const darkTheme = matchMedia("(prefers-color-scheme: dark)");
    function keepPlace(change) {
      const { style } = document.documentElement;
      const top = covered();
      const visible = [...element.querySelectorAll("*")].filter((node) => node instanceof HTMLElement).map((node) => ({ node, box: node.getBoundingClientRect() })).filter(({ box }) => box.bottom > top && box.top < innerHeight);
      style.overflowAnchor = "none";
      try {
        const scroll = scrollY;
        const touched = /* @__PURE__ */ new Set();
        change(touched);
        if (scroll > 0) {
          const anchor = visible.find(({ node }) => node.isConnected && !touched.has(node));
          const to = anchor ? scrollY + anchor.node.getBoundingClientRect().top - anchor.box.top : scroll;
          scrollTo({ top: to, behavior: "instant" });
        }
      } finally {
        requestAnimationFrame(() => style.removeProperty("overflow-anchor"));
      }
    }
    function prepare(elements) {
      const all = (selector) => elements.flatMap((element2) => [
        ...element2.matches(selector) ? [element2] : [],
        ...element2.querySelectorAll(selector)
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
    async function draw(diagram) {
      const text = diagrams.get(diagram);
      const result = document.createElement("div");
      try {
        result.innerHTML = await drawMermaid(text, darkTheme.matches);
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
        for (let around = diagram.parentElement; around !== element; around = around.parentElement) touched.add(around);
        diagram.replaceChildren(...result.childNodes);
      });
    }
    function reloadImages(changed) {
      const paths = changed === "all" ? changed : new Set(changed.map(percentDecode));
      for (const img of element.querySelectorAll("img[src]")) {
        if (!URL.canParse(img.src)) continue;
        const url = new URL(img.src);
        if (url.origin !== location.origin) continue;
        if (paths !== "all" && !paths.has(percentDecode(url.pathname))) continue;
        url.searchParams.set("v", String(Date.now()));
        img.src = url.href;
      }
    }
    darkTheme.addEventListener("change", () => {
      for (const diagram of diagrams.keys()) {
        if (diagram.isConnected) draw(diagram);
        else diagrams.delete(diagram);
      }
    });
    prepare([...element.children]);
    return {
      show(next, changed) {
        keepPlace((touched) => {
          const added = [];
          patch(element, sent, next, touched, added);
          sent = next;
          prepare(added);
          reloadImages(changed);
        });
      }
    };
  }

  // src/stored.ts
  function stored(storage, key, fallback) {
    try {
      return JSON.parse(storage().getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }

  // src/explorer.ts
  function createExplorer({ element, panel, filter, root }) {
    const key = `navmd:explorer:${root}`;
    const remembered = () => stored(() => sessionStorage, key, { open: [], scroll: 0 });
    const folders = () => [...element.querySelectorAll("details")];
    let sent = element.innerHTML;
    let openFolders = new Set(remembered().open);
    function arrange() {
      const wanted = filter.value.trim().normalize().toLowerCase();
      for (const link of element.querySelectorAll("a")) {
        link.parentElement.hidden = !link.textContent.normalize().toLowerCase().includes(wanted);
      }
      for (const folder of folders().reverse()) {
        folder.parentElement.hidden = !folder.querySelector(":scope > ul > li:not([hidden])");
        folder.open = wanted !== "" || openFolders.has(folder.dataset.folder);
      }
    }
    function revealCurrentFile() {
      const link = element.querySelector("[aria-current]");
      const isCollapsed = panel.getClientRects().length === 0;
      if (!link || isCollapsed) return;
      const { top, bottom } = link.getBoundingClientRect();
      const box = panel.getBoundingClientRect();
      if (top < box.top + filter.offsetHeight || bottom > box.bottom) {
        panel.scrollTop += top - box.top - box.height / 2;
      }
    }
    element.addEventListener("click", (event) => {
      const folder = event.target.closest("summary")?.parentElement;
      if (!folder || filter.value.trim()) return;
      if (folder.open) openFolders.delete(folder.dataset.folder);
      else openFolders.add(folder.dataset.folder);
    });
    filter.addEventListener("input", arrange);
    filter.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      filter.value = "";
      arrange();
    });
    addEventListener("pagehide", () => {
      const state = { open: [...openFolders], scroll: panel.scrollTop };
      sessionStorage.setItem(key, JSON.stringify(state));
    });
    for (const folder of folders()) if (folder.open) openFolders.add(folder.dataset.folder);
    arrange();
    panel.scrollTop = remembered().scroll;
    revealCurrentFile();
    return {
      show(next) {
        if (next.innerHTML === sent) return;
        sent = next.innerHTML;
        element.innerHTML = sent;
        arrange();
      },
      restore() {
        openFolders = new Set(remembered().open);
        arrange();
      }
    };
  }

  // src/outline.ts
  function createOutline(element, covered) {
    let sent = element.innerHTML;
    function mark() {
      const links = [...element.querySelectorAll("a")];
      const headings = links.map((link) => document.getElementById(percentDecode(link.hash.slice(1))));
      const line = covered() + 80;
      let current = headings.findLastIndex((heading) => heading && heading.getBoundingClientRect().top <= line);
      const atEnd = scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      if (atEnd) current = headings.length - 1;
      links.forEach((link, i) => {
        if (i === Math.max(current, 0)) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
      });
    }
    let marking = false;
    function markSoon() {
      if (marking) return;
      marking = true;
      requestAnimationFrame(() => {
        marking = false;
        mark();
      });
    }
    addEventListener("scroll", markSoon, { passive: true });
    addEventListener("resize", markSoon);
    mark();
    return {
      show(next) {
        if (next.innerHTML !== sent) {
          sent = next.innerHTML;
          element.innerHTML = sent;
        }
        mark();
      }
    };
  }

  // src/sidebars.ts
  var SIDEBARS = ["explorer", "outline"];
  var CHOICES_KEY = "navmd:panels";
  var WIDTHS_KEY = "navmd:widths";
  var storedWidths = () => stored(() => localStorage, WIDTHS_KEY, {});
  var LEAST_WIDTH = 160;
  var MOST_OF_WINDOW = 0.4;
  function choose(sidebar2, choice) {
    const { dataset } = document.documentElement;
    if (choice) dataset[sidebar2] = choice;
    else delete dataset[sidebar2];
  }
  function setWidth(sidebar2, width) {
    const { style } = document.documentElement;
    if (width === void 0) style.removeProperty(`--${sidebar2}-width`);
    else style.setProperty(`--${sidebar2}-width`, `${width}px`);
  }
  function controlSidebars(parts) {
    const isShown = (sidebar2) => getComputedStyle(parts[sidebar2].panel).display !== "none";
    const widthOf = (sidebar2) => parts[sidebar2].panel.getBoundingClientRect().width;
    function describe() {
      for (const sidebar2 of SIDEBARS) {
        const { toggle: toggle2, handle } = parts[sidebar2];
        toggle2.setAttribute("aria-expanded", String(isShown(sidebar2)));
        handle.setAttribute("aria-valuenow", String(Math.round(widthOf(sidebar2))));
        handle.setAttribute("aria-valuemin", String(LEAST_WIDTH));
        handle.setAttribute("aria-valuemax", String(Math.round(innerWidth * MOST_OF_WINDOW)));
      }
    }
    function toggle(sidebar2) {
      const show = !isShown(sidebar2);
      choose(sidebar2);
      if (isShown(sidebar2) !== show) choose(sidebar2, show ? "open" : "closed");
      const { explorer: explorer2, outline: outline2 } = document.documentElement.dataset;
      localStorage.setItem(CHOICES_KEY, JSON.stringify({ explorer: explorer2, outline: outline2 }));
      describe();
    }
    function resize(sidebar2, width) {
      const widths = storedWidths();
      setWidth(sidebar2, width);
      if (width === void 0) {
        delete widths[sidebar2];
      } else {
        widths[sidebar2] = Math.round(widthOf(sidebar2));
        setWidth(sidebar2, widths[sidebar2]);
      }
      localStorage.setItem(WIDTHS_KEY, JSON.stringify(widths));
      describe();
    }
    for (const sidebar2 of SIDEBARS) {
      const { toggle: button, handle } = parts[sidebar2];
      button.addEventListener("click", () => toggle(sidebar2));
      const direction = sidebar2 === "explorer" ? 1 : -1;
      let grabbed;
      handle.addEventListener("mousedown", (event) => event.preventDefault());
      handle.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        handle.setPointerCapture(event.pointerId);
        grabbed = { x: event.clientX, width: widthOf(sidebar2) };
      });
      handle.addEventListener("pointermove", (event) => {
        if (!grabbed || event.clientX === grabbed.x) return;
        resize(sidebar2, grabbed.width + direction * (event.clientX - grabbed.x));
      });
      handle.addEventListener("lostpointercapture", () => grabbed = void 0);
      handle.addEventListener("dblclick", () => resize(sidebar2));
      handle.addEventListener("keydown", (event) => {
        const step = event.key === "ArrowLeft" ? -16 : event.key === "ArrowRight" ? 16 : 0;
        if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        resize(sidebar2, widthOf(sidebar2) + direction * step);
      });
    }
    addEventListener("resize", describe);
    describe();
  }

  // src/app.ts
  var part = (name, within = document) => within.querySelector(`[data-navmd="${name}"]`);
  var html = document.documentElement;
  var bar = part("bar");
  var notice = part("notice");
  var content = createContent(part("content"), () => bar.offsetHeight);
  var outline = createOutline(part("outline"), () => bar.offsetHeight);
  var explorer = createExplorer({
    element: part("explorer"),
    panel: part("explorer-panel"),
    filter: part("filter"),
    root: html.dataset.root
  });
  var sidebar = (name) => ({
    panel: part(`${name}-panel`),
    toggle: document.querySelector(`[data-toggle="${name}"]`),
    handle: document.querySelector(`[data-resize="${name}"]`)
  });
  controlSidebars({ explorer: sidebar("explorer"), outline: sidebar("outline") });
  function showNotice(text) {
    notice.textContent = text;
    notice.hidden = text === "";
  }
  var broken = false;
  async function refresh(changed) {
    if (broken) return;
    let response;
    let text;
    try {
      response = await fetch(location.pathname, { headers: { accept: "text/html" } });
      text = await response.text();
    } catch {
      return;
    }
    try {
      apply(response, text, changed);
    } catch (error) {
      broken = true;
      console.error(error);
      showNotice("This page could not be updated. Reload to see the latest version.");
    }
  }
  function apply(response, text, changed) {
    if (response.redirected) {
      location.replace(response.url);
      return;
    }
    const next = new DOMParser().parseFromString(text, "text/html");
    const { root, status } = next.documentElement.dataset;
    if (root !== html.dataset.root) {
      showNotice("navmd is now serving another folder at this address. Reload to see it.");
      return;
    }
    explorer.show(part("explorer", next));
    if (status !== "200" && html.dataset.status === "200") {
      showNotice("This file no longer exists. You are reading its last version.");
      return;
    }
    showNotice("");
    html.dataset.status = status;
    document.title = next.title;
    content.show(part("content", next), changed);
    outline.show(part("outline", next));
  }
  var refreshing = Promise.resolve();
  function refreshSoon(changed) {
    refreshing = refreshing.then(() => refresh(changed));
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
      refreshSoon(missedImages ? "all" : []);
      missedImages = false;
    };
    stream.onerror = () => missedImages = true;
    stream.onmessage = ({ data }) => refreshSoon(JSON.parse(data));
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
    explorer.restore();
    followChanges();
  });
  followChanges();
})();
