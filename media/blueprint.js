/* global acquireVsCodeApi */
(function () {
  const vscode = acquireVsCodeApi();

  /** @type {any} */
  let graph = null;
  /** @type {Set<string>} */
  let expanded = new Set();
  let depthLimit = 2;
  let showImports = true;
  /** @type {string | null} */
  let selectedId = null;

  const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById("canvas"));
  const wrap = /** @type {HTMLElement} */ (document.getElementById("canvasWrap"));
  const statusEl = /** @type {HTMLElement} */ (document.getElementById("status"));
  const statsEl = /** @type {HTMLElement} */ (document.getElementById("stats"));
  const depthInput = /** @type {HTMLInputElement} */ (document.getElementById("depth"));
  const depthValue = /** @type {HTMLElement} */ (document.getElementById("depthValue"));
  const showImportsEl = /** @type {HTMLInputElement} */ (document.getElementById("showImports"));
  const inspector = /** @type {HTMLElement} */ (document.getElementById("inspector"));
  const inspTitle = /** @type {HTMLElement} */ (document.getElementById("inspTitle"));
  const inspBody = /** @type {HTMLElement} */ (document.getElementById("inspBody"));

  const cam = { x: 40, y: 40, scale: 1 };
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  /** @type {Array<{id:string,x:number,y:number,w:number,h:number,depth:number}>} */
  let layoutNodes = [];

  const KIND_COLOR = {
    workspace: "#94a3b8",
    folder: "#5b8def",
    file: "#46c2a3",
    class: "#e0b45a",
    function: "#c084fc",
    method: "#a78bfa",
    interface: "#67e8f9",
    type: "#fbbf24",
    variable: "#94a3b8",
    import: "#f87171",
  };

  function setStatus(text, isError) {
    statusEl.textContent = text;
    statusEl.classList.toggle("error", !!isError);
  }

  function visibleNodes() {
    if (!graph) return [];
    const nodes = graph.nodes;
    const root = nodes[graph.rootId];
    if (!root) return [];

    /** @type {string[]} */
    const out = [];
    /** @type {Array<{id:string, depth:number}>} */
    const stack = [{ id: graph.rootId, depth: 0 }];

    while (stack.length) {
      const cur = stack.pop();
      if (!cur) break;
      out.push(cur.id);
      const node = nodes[cur.id];
      if (!node) continue;

      const canExpand =
        cur.depth < depthLimit - 1 || expanded.has(cur.id) || cur.id === graph.rootId;
      if (!canExpand) continue;
      if (cur.depth >= depthLimit && !expanded.has(cur.id) && cur.id !== graph.rootId) continue;

      // Show children if under depthLimit OR manually expanded
      const showChildren =
        cur.depth + 1 < depthLimit || expanded.has(cur.id) || cur.id === graph.rootId;
      if (!showChildren) continue;

      for (let i = node.childIds.length - 1; i >= 0; i--) {
        stack.push({ id: node.childIds[i], depth: cur.depth + 1 });
      }
    }
    return out;
  }

  function computeLayout() {
    layoutNodes = [];
    if (!graph) return;

    const ids = visibleNodes();
    const idSet = new Set(ids);
    const nodes = graph.nodes;

    // Group by parent for layered tree layout (left → right, IDA-ish columns)
    /** @type {Map<number, string[]>} */
    const byDepth = new Map();
    /** @type {Map<string, number>} */
    const depthOf = new Map();

    function walk(id, depth) {
      if (!idSet.has(id)) return;
      depthOf.set(id, depth);
      if (!byDepth.has(depth)) byDepth.set(depth, []);
      byDepth.get(depth).push(id);
      const n = nodes[id];
      if (!n) return;
      for (const child of n.childIds) {
        if (idSet.has(child)) walk(child, depth + 1);
      }
    }
    walk(graph.rootId, 0);

    const colGap = 280;
    const rowGap = 18;
    const boxH = 34;
    const boxW = 220;

    /** @type {Map<string, {x:number,y:number,w:number,h:number,depth:number}>} */
    const pos = new Map();

    const depths = [...byDepth.keys()].sort((a, b) => a - b);
    for (const d of depths) {
      const list = byDepth.get(d) || [];
      // Stable sort by label
      list.sort((a, b) => (nodes[a].label || "").localeCompare(nodes[b].label || ""));
      const totalH = list.length * (boxH + rowGap);
      let y = -totalH / 2;
      for (const id of list) {
        pos.set(id, {
          id,
          x: d * colGap,
          y,
          w: boxW,
          h: boxH,
          depth: d,
        });
        y += boxH + rowGap;
      }
    }

    layoutNodes = [...pos.values()];
  }

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = wrap.getBoundingClientRect();
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    draw();
  }

  function worldToScreen(x, y) {
    return {
      x: (x + cam.x) * cam.scale,
      y: (y + cam.y) * cam.scale,
    };
  }

  function screenToWorld(x, y) {
    return {
      x: x / cam.scale - cam.x,
      y: y / cam.scale - cam.y,
    };
  }

  function hitTest(sx, sy) {
    const p = screenToWorld(sx, sy);
    for (let i = layoutNodes.length - 1; i >= 0; i--) {
      const n = layoutNodes[i];
      if (p.x >= n.x && p.x <= n.x + n.w && p.y >= n.y && p.y <= n.y + n.h) {
        return n.id;
      }
    }
    return null;
  }

  function draw() {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;
    ctx.clearRect(0, 0, w, h);

    // subtle grid
    ctx.save();
    ctx.translate(cam.x * cam.scale, cam.y * cam.scale);
    ctx.scale(cam.scale, cam.scale);
    drawGrid(ctx, w, h);

    if (!graph) {
      ctx.restore();
      return;
    }

    const pos = new Map(layoutNodes.map((n) => [n.id, n]));
    const visible = new Set(layoutNodes.map((n) => n.id));

    // contains edges
    ctx.lineWidth = 1.25;
    for (const e of graph.edges) {
      if (e.kind !== "contains") continue;
      if (!visible.has(e.from) || !visible.has(e.to)) continue;
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      if (!a || !b) continue;
      drawWire(ctx, a.x + a.w, a.y + a.h / 2, b.x, b.y + b.h / 2, "#334155", false);
    }

    // import edges
    if (showImports) {
      ctx.lineWidth = 1;
      for (const e of graph.edges) {
        if (e.kind !== "imports") continue;
        if (!visible.has(e.from) || !visible.has(e.to)) continue;
        const a = pos.get(e.from);
        const b = pos.get(e.to);
        if (!a || !b) continue;
        drawWire(ctx, a.x + a.w / 2, a.y + a.h, b.x + b.w / 2, b.y, "#f8717188", true);
      }
    }

    // nodes
    for (const ln of layoutNodes) {
      const node = graph.nodes[ln.id];
      if (!node) continue;
      const color = KIND_COLOR[node.kind] || "#94a3b8";
      const selected = ln.id === selectedId;
      const hasKids = (node.childIds || []).length > 0;
      const isExp = expanded.has(ln.id);

      // box
      roundRect(ctx, ln.x, ln.y, ln.w, ln.h, 8);
      ctx.fillStyle = selected ? "#1e293b" : "#121826";
      ctx.fill();
      ctx.strokeStyle = selected ? color : "#2b3648";
      ctx.lineWidth = selected ? 2 : 1.25;
      ctx.stroke();

      // accent bar
      ctx.fillStyle = color;
      ctx.fillRect(ln.x, ln.y + 6, 3, ln.h - 12);

      // expand chevron
      if (hasKids) {
        ctx.fillStyle = "#8b97ab";
        ctx.font = "12px sans-serif";
        ctx.fillText(isExp || ln.depth + 1 < depthLimit ? "▾" : "▸", ln.x + 10, ln.y + 22);
      }

      // label
      ctx.fillStyle = "#d7deea";
      ctx.font = "600 12px IBM Plex Sans, Segoe UI, sans-serif";
      const label = truncate(node.label, 24);
      ctx.fillText(label, ln.x + (hasKids ? 26 : 12), ln.y + 21);

      // kind badge
      ctx.fillStyle = color;
      ctx.font = "10px IBM Plex Mono, monospace";
      const badge = node.kind.slice(0, 3).toUpperCase();
      ctx.fillText(badge, ln.x + ln.w - 36, ln.y + 21);
    }

    ctx.restore();
  }

  function drawGrid(ctx, sw, sh) {
    const step = 48;
    const topLeft = screenToWorld(0, 0);
    const bottomRight = screenToWorld(sw, sh);
    const x0 = Math.floor(topLeft.x / step) * step;
    const y0 = Math.floor(topLeft.y / step) * step;
    ctx.strokeStyle = "rgba(43,54,72,0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = x0; x < bottomRight.x; x += step) {
      ctx.moveTo(x, topLeft.y);
      ctx.lineTo(x, bottomRight.y);
    }
    for (let y = y0; y < bottomRight.y; y += step) {
      ctx.moveTo(topLeft.x, y);
      ctx.lineTo(bottomRight.x, y);
    }
    ctx.stroke();
  }

  function drawWire(ctx, x1, y1, x2, y2, color, dashed) {
    const mx = (x1 + x2) / 2;
    ctx.beginPath();
    ctx.strokeStyle = color;
    if (dashed) ctx.setLineDash([6, 5]);
    else ctx.setLineDash([]);
    ctx.moveTo(x1, y1);
    ctx.bezierCurveTo(mx, y1, mx, y2, x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function truncate(s, n) {
    if (!s) return "";
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }

  function fitView() {
    if (!layoutNodes.length) return;
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const n of layoutNodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.w);
      maxY = Math.max(maxY, n.y + n.h);
    }
    const rect = wrap.getBoundingClientRect();
    const pad = 60;
    const bw = maxX - minX || 1;
    const bh = maxY - minY || 1;
    const scale = Math.min((rect.width - pad * 2) / bw, (rect.height - pad * 2) / bh, 1.4);
    cam.scale = Math.max(0.35, scale);
    cam.x = -minX + (rect.width / cam.scale - bw) / 2;
    cam.y = -minY + (rect.height / cam.scale - bh) / 2;
    draw();
  }

  function showInspector(id) {
    if (!graph || !id) {
      inspector.classList.add("hidden");
      return;
    }
    const node = graph.nodes[id];
    if (!node) return;
    selectedId = id;
    inspTitle.textContent = node.label;
    const kids = (node.childIds || []).length;
    inspBody.textContent = [
      `kind: ${node.kind}`,
      node.path ? `path: ${node.path}` : null,
      node.line ? `line: ${node.line}` : null,
      `children: ${kids}`,
      node.meta ? `meta: ${JSON.stringify(node.meta)}` : null,
    ]
      .filter(Boolean)
      .join("\n");
    inspector.classList.remove("hidden");
    draw();
  }

  function toggleExpand(id) {
    if (!graph) return;
    const node = graph.nodes[id];
    if (!node || !(node.childIds || []).length) return;
    if (expanded.has(id)) expanded.delete(id);
    else expanded.add(id);
    computeLayout();
    draw();
  }

  // events
  depthInput.addEventListener("input", () => {
    depthLimit = Number(depthInput.value);
    depthValue.textContent = String(depthLimit);
    computeLayout();
    draw();
  });

  showImportsEl.addEventListener("change", () => {
    showImports = showImportsEl.checked;
    draw();
  });

  document.getElementById("refresh")?.addEventListener("click", () => {
    setStatus("Scanning project…");
    vscode.postMessage({ type: "refresh" });
  });

  document.getElementById("fit")?.addEventListener("click", fitView);

  document.getElementById("inspClose")?.addEventListener("click", () => {
    selectedId = null;
    inspector.classList.add("hidden");
    draw();
  });

  document.getElementById("inspOpen")?.addEventListener("click", () => {
    if (!graph || !selectedId) return;
    const n = graph.nodes[selectedId];
    if (!n?.path) return;
    if (n.line) vscode.postMessage({ type: "openSymbol", path: n.path, line: n.line });
    else vscode.postMessage({ type: "openFile", path: n.path });
  });

  document.getElementById("inspExpand")?.addEventListener("click", () => {
    if (selectedId) toggleExpand(selectedId);
  });

  canvas.addEventListener("pointerdown", (e) => {
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const id = hitTest(sx, sy);
    if (id && e.detail === 2) {
      toggleExpand(id);
      showInspector(id);
      return;
    }
    if (id) {
      showInspector(id);
      return;
    }
    dragging = true;
    wrap.classList.add("dragging");
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = (e.clientX - lastX) / cam.scale;
    const dy = (e.clientY - lastY) / cam.scale;
    cam.x += dx;
    cam.y += dy;
    lastX = e.clientX;
    lastY = e.clientY;
    draw();
  });

  canvas.addEventListener("pointerup", (e) => {
    dragging = false;
    wrap.classList.remove("dragging");
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch (_) {}
  });

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const before = screenToWorld(sx, sy);
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      cam.scale = Math.min(2.5, Math.max(0.25, cam.scale * factor));
      const after = screenToWorld(sx, sy);
      cam.x += after.x - before.x;
      cam.y += after.y - before.y;
      draw();
    },
    { passive: false }
  );

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || !msg.type) return;
    if (msg.type === "status") {
      setStatus(msg.message || "");
      return;
    }
    if (msg.type === "error") {
      setStatus(msg.message || "Error", true);
      return;
    }
    if (msg.type === "graph") {
      graph = msg.graph;
      expanded = new Set([graph.rootId]);
      // auto-expand first-level folders for useful default
      const root = graph.nodes[graph.rootId];
      if (root) {
        for (const id of root.childIds.slice(0, 12)) expanded.add(id);
      }
      computeLayout();
      const s = graph.stats || {};
      statsEl.textContent = `${s.files || 0} files · ${s.symbols || 0} symbols · ${s.imports || 0} imports${
        s.truncated ? " · truncated" : ""
      }`;
      setStatus("Blueprint ready — drag to pan, wheel to zoom, double-click to expand.");
      fitView();
    }
  });

  window.addEventListener("resize", resize);
  resize();
  vscode.postMessage({ type: "ready" });
})();
