(() => {
  // src/viewer/protocol.ts
  var DRAFT_ID = "draft";
  var LIMITS = {
    maxHeadings: 500,
    headingText: 200,
    idLength: 100,
    anchorExact: 2e3,
    anchorContext: 64,
    maxAnchors: 501,
    // 500 thread + bản nháp
    editHtml: 4 * 1024 * 1024,
    // nội dung một khối sửa tại chỗ
    href: 2048
  };

  // src/viewer/anchor.ts
  var NUL = "\0";
  var EXCLUDED_TAGS = /* @__PURE__ */ new Set(["script", "style", "noscript", "template"]);
  function isExcluded(el) {
    return EXCLUDED_TAGS.has(el.localName) || el.hasAttribute("data-marko-ui");
  }
  function collectText(root) {
    const doc = root.ownerDocument;
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (n.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
        return isExcluded(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      }
    });
    const parts = [];
    const nodes = [];
    let len = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const data = n.data;
      if (!data) continue;
      nodes.push({ node: n, start: len });
      parts.push(data);
      len += data.length;
    }
    return { text: parts.join(""), nodes };
  }
  var isHigh = (c) => c >= 55296 && c <= 56319;
  var isLow = (c) => c >= 56320 && c <= 57343;
  function createAnchor(text, start, end) {
    if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
    if (start < 0 || end > text.length || start >= end) return null;
    if (start > 0 && isLow(text.charCodeAt(start)) && isHigh(text.charCodeAt(start - 1))) start--;
    if (end < text.length && isLow(text.charCodeAt(end)) && isHigh(text.charCodeAt(end - 1))) end++;
    if (end - start > LIMITS.anchorExact) return null;
    const exact = text.slice(start, end);
    if (/^\s*$/.test(exact) || exact.includes(NUL)) return null;
    let prefix = text.slice(Math.max(0, start - LIMITS.anchorContext), start);
    if (prefix && isLow(prefix.charCodeAt(0))) prefix = prefix.slice(1);
    let suffix = text.slice(end, end + LIMITS.anchorContext);
    if (suffix && isHigh(suffix.charCodeAt(suffix.length - 1))) suffix = suffix.slice(0, -1);
    return { exact, prefix: prefix.split(NUL).join(""), suffix: suffix.split(NUL).join(""), start, end };
  }
  function commonSuffixLen(a, b) {
    let i = 0;
    while (i < a.length && i < b.length && a.charCodeAt(a.length - 1 - i) === b.charCodeAt(b.length - 1 - i)) i++;
    return i;
  }
  function commonPrefixLen(a, b) {
    let i = 0;
    while (i < a.length && i < b.length && a.charCodeAt(i) === b.charCodeAt(i)) i++;
    return i;
  }
  var EDGE = 16;
  var OWN = 32;
  var SIM_BOTH = 0.6;
  var SIM_ONE = 0.8;
  var NEIGHBOUR = 8;
  var GAP = 0.15;
  var MAX_HITS = 50;
  var INTACT = 64;
  var MARGIN = 8;
  var PLACE = 200;
  function similarity(a, b) {
    const unit = (s) => a.length > 200 ? s.match(/\S+/g) ?? [] : Array.from(s);
    let x = unit(a);
    let y = unit(b);
    const max = Math.max(x.length, y.length);
    let i = 0;
    while (i < x.length && i < y.length && x[i] === y[i]) i++;
    let j = 0;
    while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
    x = x.slice(i, x.length - j);
    y = y.slice(i, y.length - j);
    const row = Array.from({ length: y.length + 1 }, (_, k) => k);
    for (let r = 1; r <= x.length; r++) {
      let diag = row[0];
      row[0] = r;
      for (let c = 1; c <= y.length; c++) {
        const up = row[c];
        row[c] = Math.min(up + 1, row[c - 1] + 1, diag + (x[r - 1] === y[c - 1] ? 0 : 1));
        diag = up;
      }
    }
    return 1 - row[y.length] / max;
  }
  function hits(text, lit) {
    const out = [];
    for (let i = text.indexOf(lit); i !== -1 && out.length <= MAX_HITS; i = text.indexOf(lit, i + 1)) out.push(i);
    return out.length > MAX_HITS ? [] : out;
  }
  function contextScore(text, start, end, { prefix, suffix }) {
    const after = text.slice(end, end + suffix.length);
    return commonSuffixLen(text.slice(Math.max(0, start - prefix.length), start), prefix) + Math.max(commonPrefixLen(after, suffix), commonPrefixLen(after, suffix.trimStart()));
  }
  function fuzzy(text, anchor) {
    const { exact, prefix, suffix } = anchor;
    const len = exact.length;
    const own = len >= OWN;
    const pre = prefix.slice(-EDGE);
    const suf = suffix.slice(0, EDGE);
    const add = (m, p, ctx) => m.set(p, ctx || !!m.get(p));
    const starts = /* @__PURE__ */ new Map();
    if (own) for (const p of hits(text, exact.slice(0, EDGE))) add(starts, p, false);
    if (pre.length < EDGE) {
      if (text.startsWith(pre)) add(starts, pre.length, true);
    } else for (const p of hits(text, pre)) add(starts, p + EDGE, true);
    const cands = [];
    for (const [s, sctx] of starts) {
      const after = text.slice(s, s + 80).trimStart();
      const d = commonPrefixLen(after, suffix.trimStart());
      if (d >= NEIGHBOUR && d > commonPrefixLen(after, exact.trimStart())) continue;
      const win = text.slice(s, s + Math.ceil(len / SIM_BOTH) + EDGE);
      const ends = /* @__PURE__ */ new Map();
      if (own) for (const p of hits(win, exact.slice(-EDGE))) add(ends, s + p + EDGE, false);
      if (suf.length < EDGE) {
        if (win.endsWith(suf) && s + win.length === text.length) add(ends, text.length - suf.length, true);
      } else for (const p of hits(win, suf)) add(ends, s + p, true);
      for (const [e, ectx] of ends) {
        if (!sctx && !ectx || e - s < len * SIM_BOTH) continue;
        const before = text.slice(Math.max(0, e - 80), e).trimEnd();
        const dp = commonSuffixLen(before, prefix.trimEnd());
        if (dp >= NEIGHBOUR && dp > commonSuffixLen(before, exact.trimEnd())) continue;
        const sim = similarity(exact, text.slice(s, e));
        if (sim < (sctx && ectx ? SIM_BOTH : SIM_ONE)) continue;
        cands.push({ start: s, end: e, score: sim + contextScore(text, s, e, anchor) / (prefix.length + suffix.length || 1) });
      }
    }
    cands.sort((x, y) => y.score - x.score);
    const best = cands[0];
    if (!best || cands.some((c) => (c.end <= best.start || c.start >= best.end) && best.score - c.score < GAP)) return null;
    return { start: best.start, end: best.end };
  }
  var preIntact = (text, start, { prefix }) => text.startsWith(prefix, start - prefix.length) && (prefix.length >= EDGE || start === prefix.length);
  function sufIntact(text, end, { suffix }) {
    const lead = suffix.trimStart();
    const ok = (s) => text.startsWith(s, end) && (s.length >= EDGE || end + s.length === text.length);
    return ok(suffix) || ok(lead);
  }
  var isIntact = (text, start, end, a) => preIntact(text, start, a) || sufIntact(text, end, a);
  function placeScore(text, start, end, anchor) {
    return contextScore(text, start, end, anchor) + (isIntact(text, start, end, anchor) ? INTACT : 0);
  }
  function editedPlaces(text, anchor) {
    const { exact, prefix, suffix } = anchor;
    const pre = prefix.slice(-EDGE);
    const suf = suffix.slice(0, EDGE);
    const lead = suffix.trimStart().slice(0, EDGE);
    const out = [];
    let lit = pre;
    let at = pre ? hits(text, lit) : [0];
    if (at.length === 0) at = hits(text, lit = prefix);
    for (const p of at) {
      const start = p + lit.length;
      if (text.startsWith(exact, start)) continue;
      const win = text.slice(start, start + Math.max(PLACE, Math.ceil(exact.length / SIM_BOTH)) + EDGE);
      const j = suf ? win.indexOf(suf) : text.length - start;
      for (const i of /* @__PURE__ */ new Set([(lead ? win.startsWith(lead) : !win.trim() && start + win.length >= text.length) ? 0 : -1, j])) {
        const end = start + i;
        if (i < 0 || end > start + win.length || text.slice(start, end).endsWith(exact) || !isIntact(text, start, end, anchor)) continue;
        out.push({ start, end, score: placeScore(text, start, end, anchor), place: true });
      }
    }
    return out;
  }
  function resolveAnchor(text, anchor) {
    const { exact, prefix, suffix } = anchor;
    if (!exact) return null;
    const len = exact.length;
    const { start, end } = anchor;
    if (Number.isInteger(start) && start >= 0 && end === start + len && end <= text.length && text.startsWith(exact, start) && text.slice(Math.max(0, start - prefix.length), start) === prefix && text.slice(end, end + suffix.length) === suffix) {
      return { start, end };
    }
    const found = [];
    for (let i = text.indexOf(exact); i !== -1; i = text.indexOf(exact, i + 1)) found.push(i);
    const dist = (r) => Math.abs(r.start - (Number.isFinite(start) ? start : 0));
    if (found.length === 0) {
      const r = fuzzy(text, anchor);
      return r && dist(r) > 0 && editedPlaces(text, anchor).some((p) => (p.end <= r.start || p.start >= r.end) && dist(p) < dist(r)) ? null : r;
    }
    const rivals = found.map((pos) => ({ start: pos, end: pos + len, score: placeScore(text, pos, pos + len, anchor), place: false }));
    const moved = found.length === 1 && contextScore(text, found[0], found[0] + len, anchor) < NEIGHBOUR;
    for (const p of editedPlaces(text, anchor)) if (!moved || text.slice(p.start, p.end).trim()) rivals.push(p);
    const best = rivals.reduce((a, b) => b.score > a.score ? b : a, rivals[0]);
    const tops = rivals.filter((r) => r.score === best.score);
    const second = rivals.reduce((m, r) => r.score < best.score ? Math.max(m, r.score) : m, -Infinity);
    const pick = tops.length === 1 ? best : tops.find((r) => r.place && r.start === start);
    if (!pick) return null;
    if (rivals.some((r) => dist(r) < dist(pick) && isIntact(text, r.start, r.end, anchor))) return null;
    if (pick.place && rivals.some((r) => !r.place && isIntact(text, r.start, r.end, anchor))) return null;
    if (pick.place) return similarity(exact, text.slice(pick.start, pick.end)) >= SIM_BOTH ? { start: pick.start, end: pick.end } : null;
    if (pick.score < INTACT && pick.score - second < MARGIN) return null;
    if (len < OWN && pick.score < Math.min(EDGE, prefix.length + suffix.length)) return fuzzy(text, anchor);
    return { start: pick.start, end: pick.end };
  }
  var nodeMapCache = /* @__PURE__ */ new WeakMap();
  function nodeMap(index2) {
    let m = nodeMapCache.get(index2);
    if (!m) {
      m = /* @__PURE__ */ new Map();
      index2.nodes.forEach((n, i) => m.set(n.node, i));
      nodeMapCache.set(index2, m);
    }
    return m;
  }
  function pointToOffset(index2, container, offset) {
    if (container.nodeType === 3) {
      const i = nodeMap(index2).get(container);
      if (i !== void 0) {
        const entry = index2.nodes[i];
        return entry.start + Math.max(0, Math.min(offset, entry.node.data.length));
      }
    }
    const doc = container.ownerDocument ?? container;
    const r = doc.createRange();
    r.setStart(container, offset);
    r.collapse(true);
    let lo = 0;
    let hi = index2.nodes.length;
    while (lo < hi) {
      const mid = lo + hi >> 1;
      if (r.comparePoint(index2.nodes[mid].node, 0) < 0) lo = mid + 1;
      else hi = mid;
    }
    return lo < index2.nodes.length ? index2.nodes[lo].start : index2.text.length;
  }
  function rangeToOffsets(index2, range) {
    if (range.collapsed) return null;
    const start = pointToOffset(index2, range.startContainer, range.startOffset);
    const end = pointToOffset(index2, range.endContainer, range.endOffset);
    return end > start ? { start, end } : null;
  }
  function nodeAt(index2, pos) {
    let lo = 0;
    let hi = index2.nodes.length - 1;
    while (lo < hi) {
      const mid = lo + hi + 1 >> 1;
      if (index2.nodes[mid].start <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }
  function offsetsToRange(index2, start, end) {
    if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
    if (index2.nodes.length === 0 || start < 0 || end <= start || end > index2.text.length) return null;
    const a = index2.nodes[nodeAt(index2, start)];
    const b = index2.nodes[nodeAt(index2, end - 1)];
    const range = a.node.ownerDocument.createRange();
    range.setStart(a.node, start - a.start);
    range.setEnd(b.node, end - b.start);
    return range;
  }
  function trimOffsets(text, start, end) {
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    return { start, end };
  }

  // src/viewer/edit.ts
  var REGION = "[data-marko-e]";
  var TYPING = /* @__PURE__ */ new Set(["insertText", "insertCompositionText", "insertFromComposition", "insertReplacementText", "formatBold", "formatItalic", "formatUnderline"]);
  var esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  var elOf = (n) => n instanceof Element ? n : n?.parentElement ?? null;
  var CSS2 = `
${REGION}{cursor:text}
${REGION}:hover{outline:1px dashed #6b7280;outline-offset:2px}
${REGION}:focus{outline:2px solid #1d4ed8;outline-offset:2px}
${REGION},${REGION} *{user-select:text!important;-webkit-user-select:text!important}
`;
  var keepsBreaks = (el) => /^(pre|pre-wrap|pre-line|break-spaces)$/.test(getComputedStyle(el).whiteSpace);
  var outgoing = (r) => keepsBreaks(r) ? r.innerHTML.replace(/<br>$/, "").replace(/<br>/g, "\n") : r.innerHTML;
  function startEditing(post2, toast2) {
    let own = false;
    let region = null;
    let range = null;
    let lastState = "";
    const exec = (cmd, val) => {
      own = true;
      try {
        return document.execCommand(cmd, false, val);
      } finally {
        own = false;
      }
    };
    document.documentElement.translate = false;
    const style = document.createElement("style");
    style.setAttribute("data-marko-ui", "");
    style.textContent = CSS2;
    (document.head ?? document.documentElement).appendChild(style);
    document.querySelectorAll("details").forEach((d) => {
      d.open = true;
    });
    document.querySelectorAll("[contenteditable]").forEach((e) => e.removeAttribute("contenteditable"));
    for (const el of Array.from(document.querySelectorAll(REGION))) {
      if (el.closest("button")) continue;
      el.contentEditable = "true";
      el.spellcheck = false;
    }
    exec("styleWithCSS", "false");
    const regionOf = (n) => elOf(n)?.closest(REGION) ?? null;
    const fixed = (el) => {
      const s = getComputedStyle(el);
      return { bold: Number(s.fontWeight) >= 600, italic: s.fontStyle === "italic" };
    };
    function postState() {
      const sel = getSelection();
      const r = sel && sel.rangeCount ? regionOf(sel.anchorNode) : null;
      let state = null;
      if (r && regionOf(sel.focusNode) === r) {
        const f = fixed(r);
        const a = elOf(sel.anchorNode)?.closest("a");
        state = {
          bold: f.bold ? null : document.queryCommandState("bold"),
          italic: f.italic ? null : document.queryCommandState("italic"),
          link: a && r.contains(a) ? (a.getAttribute("href") ?? "").slice(0, LIMITS.href) : null
        };
      }
      const m = { type: "marko:edit-state", state, undo: document.queryCommandEnabled("undo"), redo: document.queryCommandEnabled("redo") };
      const key = JSON.stringify(m);
      if (key === lastState) return;
      lastState = key;
      post2(m);
    }
    document.addEventListener("selectionchange", () => {
      const sel = getSelection();
      const r = sel && sel.rangeCount ? regionOf(sel.anchorNode) : null;
      if (r && regionOf(sel.focusNode) === r) {
        region = r;
        range = sel.getRangeAt(0).cloneRange();
      }
      postState();
    });
    const block = (e) => {
      if (elOf(e.target)?.closest("a, area, summary, label, button")) e.preventDefault();
    };
    addEventListener("click", block, true);
    addEventListener("click", (e) => {
      const el = elOf(e.target);
      if (el && !regionOf(el) && Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim())) toast2("\u0110o\u1EA1n n\xE0y ch\u1EC9 s\u1EEDa \u0111\u01B0\u1EE3c b\u1EB1ng m\xE3 ngu\u1ED3n.");
    });
    addEventListener("auxclick", block, true);
    addEventListener("dragstart", (e) => e.preventDefault());
    addEventListener("drop", (e) => e.preventDefault());
    addEventListener("dragover", (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
    });
    document.addEventListener("beforeinput", (e) => {
      if (own || !e.cancelable) return;
      if (e.inputType === "insertParagraph" || e.inputType === "insertLineBreak") {
        e.preventDefault();
        exec("insertLineBreak");
      } else if (!TYPING.has(e.inputType) && !e.inputType.startsWith("delete") && !e.inputType.startsWith("history")) e.preventDefault();
    });
    document.addEventListener("paste", (e) => {
      const r = regionOf(e.target);
      if (!r) return;
      e.preventDefault();
      const t = (e.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n").replace(/\n$/, "");
      if (!t) {
        toast2("Ch\u1EC9 d\xE1n \u0111\u01B0\u1EE3c ch\u1EEF.");
        return;
      }
      if (r.innerHTML.length + 6 * t.length > LIMITS.editHtml) {
        toast2("\u0110o\u1EA1n d\xE1n qu\xE1 d\xE0i.");
        return;
      }
      if (!t.includes("\n")) {
        exec("insertText", t);
        return;
      }
      exec("insertHTML", t.split("\n").map(esc).join(keepsBreaks(r) ? "\n" : "<br>"));
    });
    document.addEventListener("input", (e) => {
      const r = regionOf(e.target);
      if (r) post2({ type: "marko:edit", id: r.getAttribute("data-marko-e") ?? "", html: outgoing(r) });
      postState();
    });
    document.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
      const key = e.key.toLowerCase();
      const r = regionOf(e.target);
      if (mod && (key === "b" || key === "i")) {
        e.preventDefault();
        if (r && !fixed(r)[key === "b" ? "bold" : "italic"]) exec(key === "b" ? "bold" : "italic");
      } else if (mod && key === "k") {
        e.preventDefault();
        if (r) post2({ type: "marko:edit-shortcut", key: "link" });
      } else if (mod && key === "s") {
        e.preventDefault();
        post2({ type: "marko:edit-shortcut", key: "save" });
      } else if (r && !mod && e.target instanceof Element && e.target.closest("summary")) {
        if (e.key === " ") {
          e.preventDefault();
          exec("insertText", " ");
        } else if (e.key === "Enter") {
          e.preventDefault();
          exec("insertLineBreak");
        }
      }
    });
    addEventListener("keyup", (e) => {
      if (e.key === " " && elOf(e.target)?.closest("summary")) e.preventDefault();
    });
    return (m) => {
      const r = region;
      if (!r || !r.isConnected) return;
      const sel = getSelection();
      if (!sel) return;
      if (regionOf(sel.anchorNode) !== r && range) {
        r.focus();
        sel.removeAllRanges();
        sel.addRange(range);
      }
      const f = fixed(r);
      switch (m.command) {
        case "bold":
          if (!f.bold) exec("bold");
          break;
        case "italic":
          if (!f.italic) exec("italic");
          break;
        case "undo":
          exec("undo");
          break;
        case "redo":
          exec("redo");
          break;
        case "link": {
          const a = elOf(sel.anchorNode)?.closest("a");
          if (a && r.contains(a)) sel.selectAllChildren(a);
          if (m.href === "") exec("unlink");
          else if (sel.isCollapsed) exec("insertHTML", `<a href="${esc(m.href)}">${esc(m.href)}</a>`);
          else exec("createLink", m.href);
        }
      }
      postState();
    };
  }

  // src/viewer/viewer.ts
  function makeStorage() {
    const data = /* @__PURE__ */ new Map();
    const api = {
      get length() {
        return data.size;
      },
      key: (i) => Array.from(data.keys())[i] ?? null,
      getItem: (k) => data.has(String(k)) ? data.get(String(k)) : null,
      setItem: (k, v) => {
        data.set(String(k), String(v));
      },
      removeItem: (k) => {
        data.delete(String(k));
      },
      clear: () => data.clear()
    };
    return new Proxy(api, {
      get: (t, p) => p in t ? t[p] : typeof p === "string" && data.has(p) ? data.get(p) : void 0,
      set: (_t, p, v) => {
        if (typeof p === "string") data.set(p, String(v));
        return true;
      },
      deleteProperty: (_t, p) => {
        if (typeof p === "string") data.delete(p);
        return true;
      },
      has: (t, p) => p in t || typeof p === "string" && data.has(p),
      ownKeys: () => Array.from(data.keys()),
      getOwnPropertyDescriptor: (_t, p) => typeof p === "string" && data.has(p) ? { value: data.get(p), writable: true, enumerable: true, configurable: true } : void 0
    });
  }
  for (const name of ["localStorage", "sessionStorage"]) {
    try {
      const store = makeStorage();
      Object.defineProperty(window, name, { configurable: true, get: () => store });
    } catch {
    }
  }
  var scriptEl = document.currentScript ?? document.querySelector("script[data-app-origin]");
  var appOrigin = scriptEl?.getAttribute("data-app-origin") ?? "";
  var editing = scriptEl?.hasAttribute("data-marko-edit") ?? false;
  var runEdit;
  var failedImages = /* @__PURE__ */ new Set();
  window.addEventListener(
    "error",
    (e) => {
      if (e.target instanceof HTMLImageElement) {
        failedImages.add(e.target);
        if (initialized) replaceImage(e.target);
      }
    },
    true
  );
  var initialized = false;
  var index = null;
  var indexDirty = true;
  var anchors = /* @__PURE__ */ new Map();
  var activeId = null;
  var resolved = /* @__PURE__ */ new Map();
  var lastResultsKey = "";
  var lastHeadingsKey = "";
  var lastSelKey = "null";
  var lastActiveHeading;
  var headingEls = [];
  var reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  var getRoot = () => document.querySelector("[data-marko-root]") ?? document.body;
  function getIndex() {
    if (!index || indexDirty) {
      const root = getRoot();
      index = root ? collectText(root) : { text: "", nodes: [] };
      indexDirty = false;
    }
    return index;
  }
  function post(msg) {
    if (window.parent === window || !appOrigin) return;
    try {
      window.parent.postMessage(msg, appOrigin);
    } catch {
    }
  }
  var CSS_TEXT = `
::highlight(marko-thread){background-color:rgba(250,204,21,.38);color:inherit;text-decoration:underline;text-decoration-color:#a16207;text-decoration-thickness:1px}
::highlight(marko-active){background-color:rgba(250,204,21,.75);color:inherit;text-decoration:underline;text-decoration-color:#854d0e;text-decoration-thickness:2px}
::highlight(marko-draft){background-color:rgba(96,165,250,.4);color:inherit;text-decoration:underline dashed;text-decoration-color:#1d4ed8;text-decoration-thickness:2px}
[data-marko-wrap]{display:block;max-width:100%;overflow-x:auto}
.marko-copy{position:absolute!important;top:6px!important;right:6px!important;width:36px!important;height:36px!important;margin:0!important;padding:0!important;display:flex!important;align-items:center!important;justify-content:center!important;border:1px solid #9ca3af!important;border-radius:6px!important;background:#fff!important;color:#1f2937!important;cursor:pointer!important;opacity:.9;user-select:none!important;-webkit-user-select:none!important;font:inherit!important;box-shadow:none!important}
.marko-copy:hover,.marko-copy:focus-visible{opacity:1}
.marko-copy:focus-visible{outline:2px solid #1d4ed8!important;outline-offset:2px!important}
.marko-copy svg{width:18px;height:18px;pointer-events:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.marko-img-fallback{display:inline-flex!important;align-items:center;gap:.5em;max-width:100%;box-sizing:border-box;padding:.5em .75em;border:1px dashed #6b7280;border-radius:6px;background:#f3f4f6!important;color:#374151!important;font:14px/1.4 system-ui,sans-serif!important;font-style:normal!important;vertical-align:middle}
.marko-img-fallback svg{flex:none;width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.marko-toast{position:fixed!important;left:50%!important;bottom:16px!important;transform:translateX(-50%)!important;z-index:2147483647!important;max-width:calc(100vw - 32px);padding:8px 14px!important;border-radius:8px!important;background:#111827!important;color:#fff!important;font:14px/1.4 system-ui,sans-serif!important;pointer-events:none;opacity:0;transition:opacity .15s}
.marko-toast[data-show]{opacity:1}
`;
  var ICON_COPY = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
  var ICON_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 6 9 17l-5-5"/></svg>';
  var ICON_IMAGE = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg>';
  function installCss() {
    const style = document.createElement("style");
    style.setAttribute("data-marko-ui", "");
    style.textContent = CSS_TEXT;
    (document.head ?? document.documentElement).appendChild(style);
  }
  installCss();
  var toastEl = null;
  var toastTimer = 0;
  function toast(message) {
    if (!document.body) return;
    if (!toastEl || !toastEl.isConnected) {
      toastEl = document.createElement("div");
      toastEl.className = "marko-toast";
      toastEl.setAttribute("data-marko-ui", "");
      toastEl.setAttribute("role", "status");
      toastEl.setAttribute("aria-live", "polite");
      document.body.appendChild(toastEl);
    }
    const el = toastEl;
    el.removeAttribute("data-show");
    window.setTimeout(() => {
      el.textContent = message;
      el.setAttribute("data-show", "");
    }, 30);
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.removeAttribute("data-show"), 3e3);
  }
  var highlightsSupported = typeof Highlight !== "undefined" && typeof CSS !== "undefined" && "highlights" in CSS;
  function paintHighlights() {
    if (!highlightsSupported) return;
    const groups = { "marko-thread": [], "marko-active": [], "marko-draft": [] };
    for (const [id, r] of resolved) {
      if (id === DRAFT_ID) groups["marko-draft"].push(r.range);
      else if (id === activeId) groups["marko-active"].push(r.range);
      else groups["marko-thread"].push(r.range);
    }
    const priority = { "marko-thread": 0, "marko-active": 1, "marko-draft": 2 };
    for (const name of Object.keys(groups)) {
      if (groups[name].length === 0) {
        CSS.highlights.delete(name);
        continue;
      }
      const h = new Highlight(...groups[name]);
      h.priority = priority[name];
      CSS.highlights.set(name, h);
    }
  }
  var cacheText = "";
  var posCache = /* @__PURE__ */ new Map();
  function resolveAll(force) {
    const idx = getIndex();
    if (idx.text !== cacheText) {
      cacheText = idx.text;
      posCache.clear();
    }
    const next = /* @__PURE__ */ new Map();
    const results = [];
    for (const [id, anchor] of anchors) {
      const key = JSON.stringify(anchor);
      if (!posCache.has(key)) posCache.set(key, resolveAnchor(idx.text, anchor));
      const pos = posCache.get(key);
      const range = pos ? offsetsToRange(idx, pos.start, pos.end) : null;
      if (pos && range) {
        next.set(id, { ...pos, range });
        results.push({ id, start: pos.start });
      } else {
        results.push({ id, start: null });
      }
    }
    resolved = next;
    paintHighlights();
    const resultsKey = JSON.stringify(results);
    if (force || resultsKey !== lastResultsKey) {
      lastResultsKey = resultsKey;
      post({ type: "marko:anchors-resolved", results });
    }
  }
  function textRects(pos) {
    const idx = getIndex();
    const out = [];
    const tmp = document.createRange();
    for (const { node, start } of idx.nodes) {
      const end = start + node.data.length;
      if (end <= pos.start) continue;
      if (start >= pos.end) break;
      tmp.setStart(node, Math.max(pos.start, start) - start);
      tmp.setEnd(node, Math.min(pos.end, end) - start);
      for (const r of Array.from(tmp.getClientRects())) if (r.width > 0 || r.height > 0) out.push(r);
    }
    return out;
  }
  function lastRect(range) {
    const rects = Array.from(range.getClientRects()).filter((r2) => r2.width > 0 && r2.height > 0);
    const r = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return null;
    return { top: r.top, left: r.left, width: r.width, height: r.height };
  }
  function emitSelection() {
    let payload = null;
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
      const range = sel.getRangeAt(0);
      const idx = getIndex();
      const off = rangeToOffsets(idx, range);
      if (off) {
        const t = trimOffsets(idx.text, off.start, off.end);
        const anchor = createAnchor(idx.text, t.start, t.end);
        const rect = anchor ? lastRect(range) : null;
        if (anchor && rect) payload = { anchor, rect };
      }
    }
    const key = JSON.stringify(payload);
    if (key === lastSelKey) return;
    lastSelKey = key;
    post({ type: "marko:selection", selection: payload });
  }
  var selTimer = 0;
  function scheduleSelection() {
    window.clearTimeout(selTimer);
    selTimer = window.setTimeout(emitSelection, 100);
  }
  var rafPending = false;
  function onScrollOrResize() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      if (lastSelKey !== "null") emitSelection();
      emitActiveHeading();
    });
  }
  function refreshHeadings() {
    const root = getRoot();
    headingEls = root ? Array.from(root.querySelectorAll("h1, h2, h3")).filter((h) => !h.closest("[data-marko-ui]")) : [];
    let n = 0;
    for (const h of headingEls) {
      if (h.id) continue;
      let id;
      do {
        id = `marko-h-${++n}`;
      } while (document.getElementById(id));
      h.id = id;
    }
  }
  function postReady(force) {
    const headings = [];
    for (const h of headingEls) {
      const text = (h.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, LIMITS.headingText);
      if (!text) continue;
      headings.push({ id: h.id, level: Number(h.tagName[1]), text });
      if (headings.length >= LIMITS.maxHeadings) break;
    }
    const key = JSON.stringify(headings);
    if (!force && key === lastHeadingsKey) return;
    lastHeadingsKey = key;
    post({ type: "marko:ready", headings });
  }
  function emitActiveHeading() {
    let current = null;
    for (const h of headingEls) {
      if (h.getBoundingClientRect().top <= 100) current = h.id;
      else break;
    }
    if (current === lastActiveHeading) return;
    lastActiveHeading = current;
    post({ type: "marko:active-heading", id: current });
  }
  function copyText(text) {
    const ta = document.createElement("textarea");
    ta.setAttribute("data-marko-ui", "");
    ta.setAttribute("aria-hidden", "true");
    ta.tabIndex = -1;
    ta.value = text;
    ta.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0";
    const sel = window.getSelection();
    const saved = sel ? Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i)) : [];
    const prevFocus = document.activeElement;
    document.body.appendChild(ta);
    let ok;
    try {
      ta.select();
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    if (sel) {
      sel.removeAllRanges();
      saved.forEach((r) => sel.addRange(r));
    }
    prevFocus?.focus?.({ preventScroll: true });
    return ok;
  }
  function addCopyButtons(root) {
    for (const pre of Array.from(root.querySelectorAll("pre"))) {
      if (pre.closest("[data-marko-ui]") || pre.querySelector(":scope > .marko-copy")) continue;
      if (getComputedStyle(pre).position === "static") pre.style.position = "relative";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "marko-copy";
      btn.setAttribute("data-marko-ui", "");
      btn.setAttribute("aria-label", "Sao ch\xE9p \u0111o\u1EA1n m\xE3");
      btn.title = "Sao ch\xE9p \u0111o\u1EA1n m\xE3";
      btn.innerHTML = ICON_COPY;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const ok = copyText(collectText(pre).text);
        btn.innerHTML = ok ? ICON_CHECK : ICON_COPY;
        toast(ok ? "\u0110\xE3 sao ch\xE9p \u0111o\u1EA1n m\xE3" : "Kh\xF4ng sao ch\xE9p \u0111\u01B0\u1EE3c, h\xE3y ch\u1ECDn v\xE0 sao ch\xE9p th\u1EE7 c\xF4ng");
        window.setTimeout(() => {
          btn.innerHTML = ICON_COPY;
        }, 2e3);
      });
      pre.appendChild(btn);
    }
  }
  function wrapTables(root) {
    if (!root.hasAttribute("data-marko-root")) return;
    for (const table of Array.from(root.querySelectorAll("table"))) {
      if (table.parentElement?.hasAttribute("data-marko-wrap") || table.closest("[data-marko-ui]")) continue;
      const wrap = document.createElement("div");
      wrap.setAttribute("data-marko-wrap", "");
      wrap.tabIndex = 0;
      wrap.setAttribute("role", "region");
      wrap.setAttribute("aria-label", "B\u1EA3ng, cu\u1ED9n ngang \u0111\u1EC3 xem th\xEAm");
      table.replaceWith(wrap);
      wrap.appendChild(table);
    }
  }
  var LOADABLE = /^(https?:|data:|blob:)/i;
  function replaceImage(img) {
    if (img.hasAttribute("data-marko-failed") || img.closest("[data-marko-ui]") || !img.parentNode) return;
    img.setAttribute("data-marko-failed", "");
    const box = document.createElement("span");
    box.className = "marko-img-fallback";
    box.setAttribute("data-marko-ui", "");
    box.setAttribute("role", "img");
    const alt = img.getAttribute("alt")?.trim();
    box.setAttribute("aria-label", alt ? `\u1EA2nh kh\xF4ng t\u1EA3i \u0111\u01B0\u1EE3c: ${alt}` : "\u1EA2nh kh\xF4ng t\u1EA3i \u0111\u01B0\u1EE3c");
    box.innerHTML = ICON_IMAGE;
    const label = document.createElement("span");
    label.setAttribute("data-marko-ui", "");
    label.textContent = alt || "\u1EA2nh kh\xF4ng t\u1EA3i \u0111\u01B0\u1EE3c";
    box.appendChild(label);
    img.parentNode.insertBefore(box, img);
    img.style.setProperty("display", "none", "important");
  }
  function checkImages(root) {
    for (const img of Array.from(root.querySelectorAll("img"))) {
      if (img.hasAttribute("data-marko-failed")) continue;
      const src = img.getAttribute("src") ?? "";
      if (!LOADABLE.test(src.trim()) || failedImages.has(img) || img.complete && img.naturalWidth === 0) replaceImage(img);
    }
  }
  function refreshStructure() {
    const root = getRoot();
    if (!root) return;
    if (!editing) addCopyButtons(root);
    wrapTables(root);
    checkImages(root);
    refreshHeadings();
  }
  function scrollToElement(el) {
    el.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    const h = el;
    if (h.focus) {
      if (!h.hasAttribute("tabindex") && !/^(a|button|input|select|textarea)$/i.test(h.localName)) h.setAttribute("tabindex", "-1");
      h.focus({ preventScroll: true });
    }
  }
  function handleLink(a, e) {
    const raw = (a.getAttribute("href") ?? "").trim();
    if (!raw || raw.toLowerCase().startsWith("javascript:")) {
      e.preventDefault();
      return;
    }
    if (raw.startsWith("#")) {
      e.preventDefault();
      if (raw === "#" || raw === "#top") {
        window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
        return;
      }
      let id = raw.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {
      }
      const target = document.getElementById(id) ?? document.getElementsByName(id)[0];
      if (target) scrollToElement(target);
      return;
    }
    const absolute = /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("//");
    if (absolute) {
      let url;
      try {
        url = new URL(raw, "https://invalid.example");
      } catch {
        url = null;
      }
      if (url && /^(https?:|mailto:)$/.test(url.protocol)) {
        e.preventDefault();
        const win = window.open(raw.startsWith("//") ? `https:${raw}` : raw, "_blank", "noopener,noreferrer");
        if (win) win.opener = null;
        return;
      }
    }
    e.preventDefault();
    toast("Link n\xE0y kh\xF4ng m\u1EDF \u0111\u01B0\u1EE3c trong b\u1EA3n xem");
  }
  var INTERACTIVE = "button, [role=button], input, select, textarea, summary, label, [data-marko-ui]";
  function onClick(e) {
    const t = e.target;
    const el = t instanceof Element ? t : t instanceof Node ? t.parentElement : null;
    if (!el) return;
    const link = el.closest("a[href], area[href]");
    if (link) {
      if (!e.defaultPrevented) handleLink(link, e);
      return;
    }
    if (el.closest(INTERACTIVE)) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    if (e.detail === 0 && e.clientX === 0 && e.clientY === 0) return;
    let best = null;
    for (const [id, r] of resolved) {
      if (id === DRAFT_ID) continue;
      const b = r.range.getBoundingClientRect();
      if (e.clientX < b.left - 1 || e.clientX > b.right + 1 || e.clientY < b.top - 1 || e.clientY > b.bottom + 1) continue;
      const hit = textRects(r).some(
        (q) => e.clientX >= q.left - 1 && e.clientX <= q.right + 1 && e.clientY >= q.top - 1 && e.clientY <= q.bottom + 1
      );
      const size = r.end - r.start;
      if (hit && (!best || size < best.size)) best = { id, size };
    }
    if (best) post({ type: "marko:thread-click", id: best.id });
  }
  var isStr = (v, max) => typeof v === "string" && v.length <= max;
  var isInt = (v) => typeof v === "number" && Number.isInteger(v) && v >= 0;
  function parseAnchor(v) {
    if (typeof v !== "object" || v === null) return null;
    const a = v;
    if (!isStr(a.exact, LIMITS.anchorExact) || !a.exact) return null;
    if (!isStr(a.prefix, LIMITS.anchorContext) || !isStr(a.suffix, LIMITS.anchorContext)) return null;
    if (!isInt(a.start) || !isInt(a.end) || a.end - a.start !== a.exact.length) return null;
    return { exact: a.exact, prefix: a.prefix, suffix: a.suffix, start: a.start, end: a.end };
  }
  function parseParentMessage(data) {
    if (typeof data !== "object" || data === null) return null;
    const m = data;
    switch (m.type) {
      case "marko:set-anchors": {
        if (!Array.isArray(m.anchors) || m.anchors.length > LIMITS.maxAnchors) return null;
        if (m.activeId !== null && !isStr(m.activeId, LIMITS.idLength)) return null;
        const list = [];
        for (const item of m.anchors) {
          const it = item;
          const anchor = it ? parseAnchor(it.anchor) : null;
          if (!it || !isStr(it.id, LIMITS.idLength) || !anchor) return null;
          list.push({ id: it.id, anchor });
        }
        return { type: "marko:set-anchors", anchors: list, activeId: m.activeId };
      }
      case "marko:edit-command":
        if (!["bold", "italic", "undo", "redo", "link"].includes(m.command) || !isStr(m.href, LIMITS.href)) return null;
        return { type: m.type, command: m.command, href: m.href };
      case "marko:focus-thread":
      case "marko:scroll-to-heading":
        return isStr(m.id, LIMITS.idLength) ? { type: m.type, id: m.id } : null;
      default:
        return null;
    }
  }
  function focusThread(id) {
    const r = resolved.get(id);
    if (!r) return;
    const rects = textRects(r);
    if (rects.length === 0) {
      post({ type: "marko:thread-hidden", id });
      return;
    }
    const top = Math.min(...rects.map((q) => q.top));
    const bottom = Math.max(...rects.map((q) => q.bottom));
    let centre = bottom - top <= window.innerHeight * 0.8 ? (top + bottom) / 2 : (rects[0].top + rects[0].bottom) / 2;
    let left = rects[0].left;
    for (let el = r.range.startContainer.parentElement; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      if (/auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight) {
        const before = el.scrollTop;
        el.scrollTop += centre - (box.top + box.height / 2);
        centre -= el.scrollTop - before;
      }
      if (/auto|scroll/.test(style.overflowX) && el.scrollWidth > el.clientWidth && (left < box.left || left > box.right - 40)) {
        const before = el.scrollLeft;
        el.scrollLeft += left - box.left - 24;
        left -= el.scrollLeft - before;
      }
    }
    window.scrollTo({ top: window.scrollY + centre - window.innerHeight / 2, behavior: reducedMotion() ? "auto" : "smooth" });
  }
  function onMessage(e) {
    if (e.source !== window.parent || window.parent === window || !appOrigin || e.origin !== appOrigin) return;
    const m = parseParentMessage(e.data);
    if (!m) return;
    if (m.type === "marko:set-anchors") {
      anchors = new Map(m.anchors.map((a) => [a.id, a.anchor]));
      activeId = m.activeId;
      if (initialized) resolveAll(true);
    } else if (m.type === "marko:focus-thread") {
      focusThread(m.id);
    } else if (m.type === "marko:edit-command") {
      runEdit?.(m);
    } else {
      const el = document.getElementById(m.id);
      if (el) scrollToElement(el);
    }
  }
  function isUiNode(n) {
    const el = n instanceof Element ? n : n.parentElement;
    return !!el?.closest("[data-marko-ui]");
  }
  var mutTimer = 0;
  function onMutations(records) {
    let relevant = false;
    for (const r of records) {
      if (isUiNode(r.target)) continue;
      if (r.type === "childList" && r.addedNodes.length + r.removedNodes.length > 0) {
        const all = [...Array.from(r.addedNodes), ...Array.from(r.removedNodes)];
        if (all.every((n) => n instanceof Element && n.hasAttribute("data-marko-ui"))) continue;
      }
      relevant = true;
      break;
    }
    if (!relevant) return;
    indexDirty = true;
    window.clearTimeout(mutTimer);
    mutTimer = window.setTimeout(() => {
      refreshStructure();
      postReady(false);
      resolveAll(false);
      emitActiveHeading();
    }, 300);
  }
  function init() {
    if (initialized) return;
    initialized = true;
    refreshStructure();
    if (editing) runEdit = startEditing(post, toast);
    postReady(true);
    resolveAll(anchors.size > 0);
    emitActiveHeading();
    new MutationObserver(onMutations).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    if (!editing) document.addEventListener("selectionchange", scheduleSelection);
    window.addEventListener("scroll", onScrollOrResize, { passive: true, capture: true });
    window.addEventListener("resize", onScrollOrResize);
    if (!editing) window.addEventListener("click", onClick);
    window.addEventListener("load", () => {
      indexDirty = true;
      refreshStructure();
      postReady(false);
      resolveAll(false);
    });
  }
  window.addEventListener("message", onMessage);
  window.addEventListener("keydown", (e) => {
    if (!editing && (e.ctrlKey || e.metaKey) && e.altKey && e.code === "KeyM") {
      e.preventDefault();
      post({ type: "marko:comment-shortcut" });
    }
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
