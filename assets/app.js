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
  function createContent(element, covered2) {
    let sent = element.cloneNode(true);
    const diagrams = /* @__PURE__ */ new Map();
    const darkTheme = matchMedia("(prefers-color-scheme: dark)");
    function keepPlace(change) {
      const { style } = document.documentElement;
      const top = covered2();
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

  // src/page.ts
  function find(selector, within) {
    const element = within.querySelector(selector);
    if (!element) throw new Error(`The page has no ${selector}`);
    return element;
  }
  var part = (name, within) => find(`[data-navmd="${name}"]`, within);
  var rootOf = (page2) => page2.documentElement.dataset.root;
  function readPage(page2) {
    return {
      title: page2.title,
      exists: page2.documentElement.dataset.status === "200",
      content: part("content", page2),
      explorer: part("explorer", page2),
      outline: part("outline", page2)
    };
  }
  function readFrame(page2) {
    const sidebar = (name) => ({
      panel: part(`${name}-panel`, page2),
      toggle: find(`[data-toggle="${name}"]`, page2),
      handle: find(`[data-resize="${name}"]`, page2)
    });
    return {
      bar: part("bar", page2),
      notice: part("notice", page2),
      filter: part("filter", page2),
      sidebars: { explorer: sidebar("explorer"), outline: sidebar("outline") }
    };
  }
  var folderPath = (folder) => folder.dataset.folder;
  var currentFile = (explorer2) => explorer2.querySelector("[aria-current]");

  // src/stored.ts
  function stored(storage, key, fallback) {
    try {
      return JSON.parse(storage().getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }

  // src/explorer.ts
  function createExplorer({ element, panel, filter: filter2, root: root2 }) {
    const key = `navmd:explorer:${root2}`;
    const remembered = () => stored(() => sessionStorage, key, { open: [], scroll: 0 });
    const folders = () => [...element.querySelectorAll("details")];
    let sent = element.innerHTML;
    let openFolders = new Set(remembered().open);
    function arrange() {
      const wanted = filter2.value.trim().normalize().toLowerCase();
      for (const link of element.querySelectorAll("a")) {
        link.parentElement.hidden = !link.textContent.normalize().toLowerCase().includes(wanted);
      }
      for (const folder of folders().reverse()) {
        folder.parentElement.hidden = !folder.querySelector(":scope > ul > li:not([hidden])");
        folder.open = wanted !== "" || openFolders.has(folderPath(folder));
      }
    }
    function revealCurrentFile() {
      const link = currentFile(element);
      const isCollapsed = panel.getClientRects().length === 0;
      if (!link || isCollapsed) return;
      const { top, bottom } = link.getBoundingClientRect();
      const box = panel.getBoundingClientRect();
      if (top < box.top + filter2.offsetHeight || bottom > box.bottom) {
        panel.scrollTop += top - box.top - box.height / 2;
      }
    }
    element.addEventListener("click", (event) => {
      const folder = event.target.closest("summary")?.parentElement;
      if (!folder || filter2.value.trim()) return;
      if (folder.open) openFolders.delete(folderPath(folder));
      else openFolders.add(folderPath(folder));
    });
    filter2.addEventListener("input", arrange);
    filter2.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      filter2.value = "";
      arrange();
    });
    addEventListener("pagehide", () => {
      const state = { open: [...openFolders], scroll: panel.scrollTop };
      sessionStorage.setItem(key, JSON.stringify(state));
    });
    for (const folder of folders()) if (folder.open) openFolders.add(folderPath(folder));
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

  // src/live.ts
  function followChanges({ root: root2, exists, notice: notice2, content: content2, explorer: explorer2, outline: outline2 }) {
    function showNotice(text) {
      notice2.textContent = text;
      notice2.hidden = text === "";
    }
    let unshown = [];
    function apply(text) {
      const sent = new DOMParser().parseFromString(text, "text/html");
      if (rootOf(sent) !== root2) {
        showNotice("navmd is now serving another folder at this address. Reload to see it.");
        return;
      }
      const next = readPage(sent);
      explorer2.show(next.explorer);
      if (exists && !next.exists) {
        showNotice("This file no longer exists. You are reading its last version.");
        return;
      }
      showNotice("");
      exists = next.exists;
      document.title = next.title;
      content2.show(next.content, unshown);
      unshown = [];
      outline2.show(next.outline);
    }
    let stream;
    let missed = false;
    let broken = false;
    async function refresh(changed) {
      if (broken) return;
      unshown = unshown === "all" || changed === "all" ? "all" : [...unshown, ...changed];
      let response;
      let text;
      try {
        response = await fetch(location.pathname, { headers: { accept: "text/html" } });
        text = await response.text();
      } catch {
        return;
      }
      try {
        if (response.redirected) location.replace(response.url);
        else apply(text);
      } catch (error) {
        broken = true;
        console.error(error);
        showNotice("This page could not be updated. Reload to see the latest version.");
      }
    }
    let refreshing = Promise.resolve();
    function refreshSoon(changed) {
      refreshing = refreshing.then(() => refresh(changed));
    }
    function letGo() {
      stream?.close();
      stream = void 0;
      missed = true;
    }
    function listenIfVisible() {
      if (document.visibilityState !== "visible") {
        letGo();
        return;
      }
      if (stream) return;
      stream = new EventSource("/_navmd/changes");
      stream.addEventListener("open", () => {
        refreshSoon(missed ? "all" : []);
        missed = false;
      });
      stream.addEventListener("error", () => missed = true);
      stream.addEventListener("message", ({ data }) => refreshSoon(JSON.parse(data)));
      stream.addEventListener("missed-changes", () => refreshSoon("all"));
    }
    document.addEventListener("visibilitychange", listenIfVisible);
    addEventListener("pagehide", letGo);
    addEventListener("pageshow", ({ persisted }) => {
      if (persisted) listenIfVisible();
    });
    listenIfVisible();
  }

  // src/outline.ts
  function createOutline(element, covered2) {
    let sent = element.innerHTML;
    function mark() {
      const links = [...element.querySelectorAll("a")];
      const headings = links.map((link) => document.getElementById(percentDecode(link.hash.slice(1))));
      const line = covered2() + 80;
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
  function choose(sidebar, choice) {
    const { dataset } = document.documentElement;
    if (choice) dataset[sidebar] = choice;
    else delete dataset[sidebar];
  }
  function controlSidebars(parts) {
    const isShown = (sidebar) => getComputedStyle(parts[sidebar].panel).display !== "none";
    const widthOf = (sidebar) => parts[sidebar].panel.getBoundingClientRect().width;
    function limitsOf(sidebar) {
      const { minWidth, maxWidth } = getComputedStyle(parts[sidebar].panel);
      return { min: parseFloat(minWidth), max: parseFloat(maxWidth) };
    }
    function describe() {
      for (const sidebar of SIDEBARS) {
        const { toggle: toggle2, handle } = parts[sidebar];
        const { min, max } = limitsOf(sidebar);
        toggle2.setAttribute("aria-expanded", String(isShown(sidebar)));
        handle.setAttribute("aria-valuenow", String(Math.round(widthOf(sidebar))));
        handle.setAttribute("aria-valuemin", String(Math.round(min)));
        handle.setAttribute("aria-valuemax", String(Math.round(max)));
      }
    }
    function toggle(sidebar) {
      const show = !isShown(sidebar);
      choose(sidebar);
      if (isShown(sidebar) !== show) choose(sidebar, show ? "open" : "closed");
      const { explorer: explorer2, outline: outline2 } = document.documentElement.dataset;
      localStorage.setItem(CHOICES_KEY, JSON.stringify({ explorer: explorer2, outline: outline2 }));
      describe();
    }
    function setWidth(sidebar, width, { min, max }) {
      const allowed = Math.round(Math.max(min, Math.min(width, max)));
      parts[sidebar].panel.style.flexBasis = `${allowed}px`;
      return allowed;
    }
    function keepWidth(sidebar, width) {
      if (width === void 0) {
        document.documentElement.style.removeProperty(`--${sidebar}-width`);
        parts[sidebar].panel.style.removeProperty("flex-basis");
      }
      localStorage.setItem(WIDTHS_KEY, JSON.stringify({ ...storedWidths(), [sidebar]: width }));
      describe();
    }
    for (const sidebar of SIDEBARS) {
      const { toggle: button, handle } = parts[sidebar];
      button.addEventListener("click", () => toggle(sidebar));
      const direction = sidebar === "explorer" ? 1 : -1;
      let grabbed;
      handle.addEventListener("mousedown", (event) => event.preventDefault());
      handle.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        handle.setPointerCapture(event.pointerId);
        grabbed = { from: event.clientX, width: widthOf(sidebar), limits: limitsOf(sidebar) };
      });
      const follow = ({ from, to = from, width, limits }) => setWidth(sidebar, width + direction * (to - from), limits);
      handle.addEventListener("pointermove", (event) => {
        if (!grabbed) return;
        if (grabbed.to === void 0 && event.clientX === grabbed.from) return;
        const held = grabbed;
        held.to = event.clientX;
        held.frame ??= requestAnimationFrame(() => {
          held.frame = void 0;
          follow(held);
        });
      });
      handle.addEventListener("lostpointercapture", () => {
        if (grabbed?.to !== void 0) {
          if (grabbed.frame !== void 0) cancelAnimationFrame(grabbed.frame);
          keepWidth(sidebar, follow(grabbed));
        }
        grabbed = void 0;
      });
      handle.addEventListener("dblclick", () => keepWidth(sidebar));
      handle.addEventListener("keydown", (event) => {
        const step = event.key === "ArrowLeft" ? -16 : event.key === "ArrowRight" ? 16 : 0;
        if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        keepWidth(sidebar, setWidth(sidebar, widthOf(sidebar) + direction * step, limitsOf(sidebar)));
      });
    }
    addEventListener("resize", describe);
    describe();
  }

  // src/app.ts
  var page = readPage(document);
  var { bar, notice, filter, sidebars } = readFrame(document);
  var root = rootOf(document);
  var covered = () => bar.offsetHeight;
  controlSidebars(sidebars);
  var explorer = createExplorer({ element: page.explorer, panel: sidebars.explorer.panel, filter, root });
  var outline = createOutline(page.outline, covered);
  var content = createContent(page.content, covered);
  addEventListener("pageshow", ({ persisted }) => {
    if (persisted) explorer.restore();
  });
  followChanges({ root, exists: page.exists, notice, content, explorer, outline });
})();
