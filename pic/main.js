// =============================================================
// PIC / Legolink visualizer
// =============================================================
// Six interactive SVG visualizations, one per test in the spans /
// Legolink suite. No build step, no framework - vanilla DOM + SVG.
// =============================================================

const SVG_NS = "http://www.w3.org/2000/svg";
const BLOCK_SIZE = 16;

// short fake hex hashes, deterministically derived from a string
function fakeHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ("00000000" + (h >>> 0).toString(16)).slice(-8);
}

function el(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, v);
  }
  if (parent) parent.appendChild(node);
  return node;
}

function svgRoot(parent, vbW, vbH) {
  parent.innerHTML = "";
  const svg = el("svg", {
    viewBox: `0 0 ${vbW} ${vbH}`,
    preserveAspectRatio: "xMidYMid meet",
  }, parent);
  // arrow marker
  const defs = el("defs", {}, svg);
  const m = el("marker", {
    id: "arrow",
    viewBox: "0 0 10 10",
    refX: 9, refY: 5,
    markerWidth: 7, markerHeight: 7,
    orient: "auto-start-reverse",
  }, defs);
  el("path", { d: "M0,0 L10,5 L0,10 z", fill: "var(--hash-a)" }, m);
  return svg;
}

// ----- helpers to draw blocks of tokens -----------------------
function drawTokens(svg, x, y, count, opts = {}) {
  const w = opts.tokW ?? 14;
  const gap = opts.tokGap ?? 1;
  const h = opts.tokH ?? 18;
  for (let i = 0; i < count; i++) {
    el("rect", {
      x: x + i * (w + gap),
      y,
      width: w,
      height: h,
      class: "tok-rect",
    }, svg);
  }
  return { x, y, w: count * (w + gap) - gap, h };
}

function drawBlock(svg, x, y, w, h, kind = "blk", label = null) {
  el("rect", {
    x, y, width: w, height: h,
    rx: 3,
    class: kind + "-rect",
  }, svg);
  if (label) {
    el("text", {
      x: x + w / 2,
      y: y + h / 2 + 4,
      "text-anchor": "middle",
      class: "lbl",
    }, svg).textContent = label;
  }
}

function drawHashPill(svg, cx, cy, hash, klass = "match-a") {
  const w = 78, h = 22;
  el("rect", {
    x: cx - w / 2, y: cy - h / 2,
    width: w, height: h, rx: 11,
    class: "hash-pill " + klass,
  }, svg);
  el("text", {
    x: cx, y: cy + 4,
    "text-anchor": "middle",
    class: "lbl mono",
  }, svg).textContent = hash;
}

function drawText(svg, x, y, text, klass = "lbl") {
  const t = el("text", { x, y, class: klass }, svg);
  t.textContent = text;
  return t;
}

// =============================================================
// Concept widgets (section 0)
// =============================================================
(function conceptWidgets() {
  // Block: 16 tokens grouped together
  const sBlk = svgRoot(document.getElementById("concept-block"), 240, 60);
  drawTokens(sBlk, 4, 12, BLOCK_SIZE, { tokW: 13, tokGap: 1 });
  el("rect", {
    x: 2, y: 8, width: 14 * BLOCK_SIZE + 4, height: 26,
    rx: 4, fill: "none", stroke: "var(--blk-stroke)",
    "stroke-width": 1.5,
  }, sBlk);
  drawText(sBlk, 4, 52, "1 block = 16 tokens", "lbl lbl-soft");

  // PIC: yellow block, hash arrow with no parent
  const sPic = svgRoot(document.getElementById("concept-pic"), 240, 60);
  drawBlock(sPic, 6, 8, 100, 26, "pic", "PIC chunk");
  el("path", { d: "M 110,21 L 150,21", class: "hash-line" }, sPic);
  drawHashPill(sPic, 190, 21, fakeHash("pic"), "match-a");
  drawText(sPic, 6, 52, "no parent → fan-in", "lbl lbl-soft");

  // Span starts: marker on a row of blocks
  const sSpan = svgRoot(document.getElementById("concept-span"), 240, 60);
  for (let i = 0; i < 4; i++) {
    drawBlock(sSpan, 6 + i * 56, 14, 50, 22, i === 2 ? "pic" : "blk");
  }
  el("path", {
    d: "M 116,8 L 116,42",
    stroke: "var(--recomp)",
    "stroke-width": 2,
    "stroke-dasharray": "3 2",
  }, sSpan);
  drawText(sSpan, 100, 52, "span_starts = [32]", "lbl lbl-soft");

  // Legolink: gap interval over blocks
  const sLego = svgRoot(document.getElementById("concept-legolink"), 240, 60);
  for (let i = 0; i < 4; i++) {
    drawBlock(sLego, 6 + i * 56, 14, 50, 22, "blk");
  }
  el("rect", {
    x: 116, y: 10, width: 112, height: 30,
    class: "gap-rect", rx: 3,
  }, sLego);
  drawText(sLego, 6, 52, "gap interval → recompute", "lbl lbl-soft");
})();

// =============================================================
// TEST 2 · span_boundary_resets_block_hash_chain_e2e
// 4-block prompt; slider chooses span_starts position.
// Top row: warmup'd chunk slot. Middle row: baseline (no spans) - hashes
// chain through prefix, block at span position MISSES warmup. Bottom row:
// marked - block at span position HITS warmup via PIC reset.
// =============================================================
const T2 = (function () {
  const root = document.getElementById("viz-t2");
  const slider = document.getElementById("t2-slider");
  const label = document.getElementById("t2-pos-label");

  function render() {
    const spanIdx = parseInt(slider.value, 10); // 0..3 → block index for span_starts
    const W = 980, H = 460;
    const svg = svgRoot(root, W, H);

    const blkW = 100, blkH = 36, gap = 12;
    const xs = i => 30 + i * (blkW + gap);
    const yWarmup = 50, yBase = 180, yMarked = 320;

    // The warmup-cached "target chunk" hash — hash(NONE_HASH, target_tokens).
    // This is what the test pre-warms; baseline misses it, marked hits it.
    const warmupHash = fakeHash("warmup-pic|" + spanIdx);

    // === WARMUP row (top) ===
    drawText(svg, 30, yWarmup - 24,
      `step 0: warmup chunk at position ${spanIdx * 16} (standalone request, parent=∅)`,
      "lbl");
    drawBlock(svg, xs(0), yWarmup, blkW, blkH, "pic",
      `[${spanIdx*16}..${spanIdx*16+15}]`);
    drawHashPill(svg, xs(0) + blkW / 2, yWarmup + blkH + 22, warmupHash, "match-b");
    drawText(svg, xs(0) + blkW + 16, yWarmup + blkH / 2 + 4,
      "→ cached as hash(NONE_HASH, chunk_tokens)", "lbl lbl-soft");

    // === BASELINE row (middle) ===
    drawText(svg, 30, yBase - 24, "step 1: baseline run - span_starts = None", "lbl");
    const baseHashes = [];
    for (let i = 0; i < 4; i++) {
      drawBlock(svg, xs(i), yBase, blkW, blkH, "blk", `[${i*16}..${i*16+15}]`);
      const parent = i === 0 ? "∅" : baseHashes[i - 1];
      const h = fakeHash("base|" + parent + "|" + i);
      baseHashes.push(h);
      drawHashPill(svg, xs(i) + blkW / 2, yBase + blkH + 22, h, "match-a");
      if (i > 0) {
        el("path", {
          d: `M ${xs(i - 1) + blkW},${yBase + blkH / 2} L ${xs(i)},${yBase + blkH / 2}`,
          class: "hash-line",
        }, svg);
      }
    }
    // Annotate baseline block at spanIdx position — does it match warmup hash?
    const baseBlockMiss = baseHashes[spanIdx] !== warmupHash;  // always true
    drawText(svg, xs(spanIdx), yBase + blkH + 50,
      `block ${spanIdx}: ${baseBlockMiss ? "✗ MISS" : "HIT"} on warmup`,
      "lbl");
    drawText(svg, xs(spanIdx), yBase + blkH + 66,
      "(chained hash ≠ warmup hash)", "lbl lbl-tiny lbl-soft");

    // === MARKED row (bottom) ===
    drawText(svg, 30, yMarked - 24,
      `step 2: marked run - span_starts = [${spanIdx * 16}]`, "lbl");
    const markedHashes = [];
    for (let i = 0; i < 4; i++) {
      const isPic = i === spanIdx;
      drawBlock(svg, xs(i), yMarked, blkW, blkH,
        isPic ? "pic" : "blk",
        `[${i*16}..${i*16+15}]`);
      let parent;
      if (i === 0) parent = "∅";
      else if (i === spanIdx) parent = "∅"; // chain reset via PIC
      else parent = markedHashes[i - 1];
      // At the span block, use the warmup hash so it visually matches.
      const h = isPic ? warmupHash : fakeHash("marked|" + parent + "|" + i);
      markedHashes.push(h);
      drawHashPill(svg, xs(i) + blkW / 2, yMarked + blkH + 22, h,
        isPic ? "match-b" : "match-a");
      if (i > 0) {
        el("path", {
          d: `M ${xs(i - 1) + blkW},${yMarked + blkH / 2} L ${xs(i)},${yMarked + blkH / 2}`,
          class: "hash-line" + (i === spanIdx ? " cut" : ""),
        }, svg);
      }
    }

    // span_starts marker arrow above marked row
    const markerX = xs(spanIdx);
    el("path", {
      d: `M ${markerX},${yMarked - 8} L ${markerX},${yMarked - 50}`,
      stroke: "var(--recomp)",
      "stroke-width": 2,
      "stroke-dasharray": "3 2",
    }, svg);
    drawText(svg, markerX + 6, yMarked - 36,
      `span_starts = [${spanIdx * 16}]  →  PIC reset here`, "lbl");

    // Connect warmup pill to marked block at spanIdx position
    const warmupX = xs(0) + blkW / 2;
    const warmupY = yWarmup + blkH + 22;
    const markedPicX = xs(spanIdx) + blkW / 2;
    const markedPicY = yMarked + blkH + 22;
    el("path", {
      d: `M ${warmupX},${warmupY}
          C ${warmupX},${(warmupY + markedPicY) / 2}
            ${markedPicX},${(warmupY + markedPicY) / 2}
            ${markedPicX},${markedPicY}`,
      fill: "none",
      stroke: "var(--hash-b)",
      "stroke-width": 1.6,
      "stroke-dasharray": "5 3",
    }, svg);
    drawText(svg, (warmupX + markedPicX) / 2 - 40, (warmupY + markedPicY) / 2 - 4,
      "PIC fan-in → HIT", "lbl");

    // Bottom takeaway
    drawText(svg, 30, H - 18,
      `baseline block ${spanIdx}: chain hash ≠ warmup hash → MISS → fresh K/V written  ·  ` +
      `marked block ${spanIdx}: PIC hash = warmup hash → HIT → cached K/V reused`,
      "lbl lbl-soft");

    label.textContent = `span_starts = [${spanIdx * 16}]`;
  }

  slider.addEventListener("input", render);
  render();
  return { render };
})();

// =============================================================
// TEST 3 · repeated_pic_span_reuse_and_gap_recompute
// One prompt contains the same 2-block PIC span twice.
// =============================================================
const T3 = (function () {
  const root = document.getElementById("viz-t3");
  let showGapReplay = false;

  function render() {
    const W = 980, H = 330;
    const svg = svgRoot(root, W, H);

    const blkW = 76, blkH = 34, gap = 8, x0 = 30;
    const labels = ["prefix", "PIC 0", "PIC 1", "cross", "regular",
      "PIC 0", "PIC 1", "cross", "regular", "cold"];
    const kinds = ["blk", "pic", "pic", "blk", "blk",
      "pic", "pic", "blk", "blk", "recomp"];
    const xs = labels.map((_, i) => x0 + i * (blkW + gap));

    drawText(svg, x0, 28, "req_A prompt layout", "lbl");
    for (let i = 0; i < labels.length; i++) {
      drawBlock(svg, xs[i], 50, blkW, blkH, kinds[i], labels[i]);
      drawText(svg, xs[i] + 8, 100, `b${i}`, "lbl lbl-tiny");
    }

    // span_starts (orange) and cross_span_starts (blue) - both marked the same
    // way so the cross boundary is always as visible as the span boundary.
    for (const i of [1, 5]) {
      el("path", {
        d: `M ${xs[i]},43 L ${xs[i]},91`,
        stroke: "var(--recomp)",
        "stroke-width": 2,
        "stroke-dasharray": "3 2",
      }, svg);
      drawText(svg, xs[i] - 4, 39, "span_start", "lbl lbl-tiny");
    }
    for (const i of [3, 7]) {
      el("path", {
        d: `M ${xs[i]},43 L ${xs[i]},91`,
        stroke: "var(--hash-a)",
        "stroke-width": 2,
        "stroke-dasharray": "3 2",
      }, svg);
      drawText(svg, xs[i] - 4, 39, "cross_start", "lbl lbl-tiny");
    }

    const pic0 = fakeHash("pic-500-515");
    const pic1 = fakeHash("pic-516-531");
    const crossA = fakeHash("cross-after-first-span");
    const crossB = fakeHash("cross-after-second-span");
    const hashY = 146;
    const pills = [
      [1, pic0, "match-b"], [2, pic1, "match-b"],
      [5, pic0, "match-b"], [6, pic1, "match-b"],
      [3, crossA, "match-a"], [7, crossB, "match-a"],
    ];
    for (const [i, hash, klass] of pills) {
      drawHashPill(svg, xs[i] + blkW / 2, hashY, hash, klass);
    }
    el("path", {
      d: `M ${xs[1] + blkW / 2},${hashY + 15}
          C ${xs[2]},${184} ${xs[5]},${184} ${xs[5] + blkW / 2},${hashY + 15}`,
      fill: "none",
      stroke: "var(--hash-b)",
      "stroke-width": 2,
      "stroke-dasharray": "5 3",
    }, svg);
    drawText(svg, 374, 192, "same 2-block PIC hash appears twice", "lbl");

    if (!showGapReplay) {
      drawText(svg, x0, 252,
        "SPANS-PC: warm span + reachable prefix/bridge → req_A reports 7 cached blocks, then stops at the next cold cross block",
        "lbl lbl-soft");
      drawText(svg, x0, 276,
        "The cold suffix keeps the request from becoming a full-prompt cache hit.",
        "lbl lbl-soft");
    } else {
      drawText(svg, x0, 226, "LL-32 replay: gap_length = 2 blocks (the chunk exactly)", "lbl");
      for (const i of [1, 2, 5, 6]) {
        el("rect", {
          x: xs[i] - 3,
          y: 238,
          width: blkW + 6,
          height: 42,
          rx: 4,
          class: "gap-rect",
        }, svg);
        drawText(svg, xs[i] + 8, 263, "recompute", "lbl lbl-tiny");
      }
      drawHashPill(svg, xs[1] + blkW / 2, 306, fakeHash("kv-span-1-prefix-A"), "match-a");
      drawHashPill(svg, xs[5] + blkW / 2, 306, fakeHash("kv-span-2-prefix-B"), "match-b");
      drawText(svg, 356, 310,
        "same tokens, different left context → recomputed chunk K/V bytes must differ",
        "lbl lbl-soft");
    };
  }

  document.querySelector('[data-action="t3-shuffle"]').addEventListener("click", () => {
    showGapReplay = !showGapReplay;
    render();
  });
  render();
  return { render };
})();

// =============================================================
// TEST 4 · pic_spans_preserve_prefix_caching_across_requests
// Three rows, one per request:
//   req_A = prefix_X + chunk + suffix
//   req_B = prefix_X + chunk + suffix   (identical to A)
//   req_C = prefix_Y + chunk + suffix   (different prefix, same chunk + tail)
// Each row shows 6 blocks + their hash pills. Pills are color-coded by
// equivalence class so cache reuse is read-off-able:
//   green pill - hash matches across all three requests
//   blue pill  - hash matches in A & B only
//   pink pill  - C-specific hash (differs from A & B)
// Toggle PIC on/off to show how the chain reset turns chunk + tail green.
// =============================================================
const T4 = (function () {
  const root = document.getElementById("viz-t4");
  const stateEl = document.getElementById("viz-t4-state");
  let picOn = true;

  // 7 blocks: 2 prefix · 2 PIC chunks · 3 suffix
  const SPAN_AT_BLOCK = 2;
  const CHUNK_LEN = 2;
  const NUM_BLOCKS = 7;

  // helper: tag string for each (request, block) - modelling the actual hash chain
  // - prefix blocks (i < SPAN_AT_BLOCK): hash depends on prefix tokens only.
  //   Same regardless of picOn - toggling PIC does not change pre-span hashes.
  // - span block + downstream:
  //     PIC ON  → chain reset at span; hash depends only on chunk + tail content,
  //               not on prefix → identical across A, B, C
  //     PIC OFF → chain continues through prefix; hash depends on prefix → A=B but ≠ C
  function blockHashTag(req, i) {
    const prefix = req === "C" ? "Y" : "X";
    if (i < SPAN_AT_BLOCK) {
      // pre-span: prefix-only chain, never depends on picOn
      return `prefix_${prefix}|i=${i}`;
    }
    if (picOn) {
      // chain reset at span boundary → only depends on block index (chunk + tail content)
      return `picreset|i=${i}`;
    }
    // no PIC: chain continues from prefix
    return `chained|prefix_${prefix}|i=${i}`;
  }

  // colour class: "all" | "ab" | "c"
  function pillClass(i) {
    const ha = fakeHash(blockHashTag("A", i));
    const hb = fakeHash(blockHashTag("B", i));
    const hc = fakeHash(blockHashTag("C", i));
    if (ha === hb && hb === hc) return "all";
    if (ha === hb) return "ab";
    return "c";
  }

  function render() {
    const W = 1040, H = 480;
    const svg = svgRoot(root, W, H);

    // --- layout ----------------------------------------------------------
    const blkW = 100, blkH = 34, gap = 14;
    const labelCol = 220;        // left column for "Request A:" labels - wide enough for sublabels
    const xs = i => labelCol + i * (blkW + gap);
    const rowSpacing = 130;
    const rowYs = { A: 60, B: 60 + rowSpacing, C: 60 + 2 * rowSpacing };

    // --- column headers (block tokens) ----------------------------------
    const headerY = 30;
    const colTitles = [
      "prefix[0]", "prefix[1]",
      "chunk (PIC)", "chunk (PIC)",
      "suffix[0]", "suffix[1]", "suffix[2]",
    ];
    for (let i = 0; i < NUM_BLOCKS; i++) {
      const t = el("text", {
        x: xs(i) + blkW / 2, y: headerY,
        "text-anchor": "middle",
        class: "lbl lbl-tiny lbl-soft",
      }, svg);
      t.textContent = colTitles[i];
    }
    // span boundary marker (between block 1 and block 2)
    const spanLineX = xs(SPAN_AT_BLOCK) - gap / 2;
    el("path", {
      d: `M ${spanLineX},${headerY + 8} L ${spanLineX},${rowYs.C + blkH + 50}`,
      stroke: "var(--recomp)",
      "stroke-width": 1.5,
      "stroke-dasharray": "4 3",
    }, svg);
    const spanT = el("text", {
      x: spanLineX, y: headerY + 16,
      "text-anchor": "middle",
      class: "lbl lbl-tiny",
      fill: "var(--recomp)",
    }, svg);
    spanT.textContent = "span_starts = [32]";

    // --- helper: pill styling by class ----------------------------------
    function drawPillForClass(cx, cy, hash, klass) {
      const w = 78, h = 22;
      let stroke = "var(--hash-a)";
      let fill = "#fff";
      if (klass === "all") { stroke = "var(--kv-stroke)"; fill = "var(--kv)"; }
      else if (klass === "ab") { stroke = "var(--hash-a)"; fill = "#fff"; }
      else if (klass === "c") { stroke = "var(--hash-b)"; fill = "#fff"; }
      el("rect", {
        x: cx - w / 2, y: cy - h / 2, width: w, height: h, rx: 11,
        fill, stroke, "stroke-width": 1.4,
      }, svg);
      const t = el("text", {
        x: cx, y: cy + 4,
        "text-anchor": "middle",
        class: "lbl mono",
      }, svg);
      t.textContent = hash;
    }

    // --- draw each request row ------------------------------------------
    function drawRow(req, label, sublabel) {
      const y = rowYs[req];
      // row label
      const lbl1 = el("text", {
        x: 12, y: y + blkH / 2 - 2,
        class: "lbl",
      }, svg);
      lbl1.textContent = label;
      const lbl2 = el("text", {
        x: 12, y: y + blkH / 2 + 14,
        class: "lbl lbl-tiny lbl-soft",
      }, svg);
      lbl2.textContent = sublabel;

      // blocks
      for (let i = 0; i < NUM_BLOCKS; i++) {
        // is this a prefix block (its content depends on req=A/B vs C)?
        const isPic = i >= SPAN_AT_BLOCK && i < SPAN_AT_BLOCK + CHUNK_LEN;
        const isPrefix = i < SPAN_AT_BLOCK;
        const usesPrefY = req === "C" && isPrefix;
        let kind = isPic ? "pic" : "blk";
        let txt;
        // absolute token positions in the prompt - prevents the "S[32..47]
        // overlaps the chunk?" confusion that relative offsets caused
        const tokStart = i * 16;
        const tokEnd = tokStart + 15;
        if (isPrefix) {
          txt = usesPrefY ? `Y[${tokStart}..${tokEnd}]` : `X[${tokStart}..${tokEnd}]`;
        } else if (isPic) {
          txt = `chunk[${tokStart}..${tokEnd}]`;
        } else {
          txt = `tail[${tokStart}..${tokEnd}]`;
        }
        drawBlock(svg, xs(i), y, blkW, blkH, kind, txt);
        // pill below block
        const klass = pillClass(i);
        // for the pill colouring of req row, we want to render each request's
        // own pill - but since A == B by construction, and C may differ from
        // them, every row uses the same colour CLASS per column except that
        // C uses "c" where klass is "ab". Translate:
        let rowClass = klass;
        if (klass === "ab" && req === "C") rowClass = "c";
        const myHash = fakeHash(blockHashTag(req, i));
        drawPillForClass(xs(i) + blkW / 2, y + blkH + 24, myHash, rowClass);
      }
    }

    drawRow("A", "Request A", "prefix_X + chunk + tail");
    drawRow("B", "Request B", "= A (different request_id)");
    drawRow("C", "Request C", "prefix_Y + chunk + tail");

    // --- A↔B equality bars (always full match) --------------------------
    for (let i = 0; i < NUM_BLOCKS; i++) {
      el("line", {
        x1: xs(i) + blkW / 2, y1: rowYs.A + blkH + 36,
        x2: xs(i) + blkW / 2, y2: rowYs.B + blkH - 12,
        stroke: "var(--kv-stroke)",
        "stroke-width": 2,
      }, svg);
      // small "=" glyph
      const eqT = el("text", {
        x: xs(i) + blkW / 2 + 6,
        y: (rowYs.A + rowYs.B) / 2 + blkH / 2 + 8,
        class: "lbl lbl-tiny",
        fill: "var(--kv-stroke)",
      }, svg);
      eqT.textContent = "=";
    }

    // --- B↔C equality / divergence indicators --------------------------
    for (let i = 0; i < NUM_BLOCKS; i++) {
      const klass = pillClass(i);
      const matches = klass === "all";
      const cx = xs(i) + blkW / 2;
      const y1 = rowYs.B + blkH + 36;
      const y2 = rowYs.C + blkH - 12;
      if (matches) {
        el("line", {
          x1: cx, y1, x2: cx, y2,
          stroke: "var(--kv-stroke)",
          "stroke-width": 2,
        }, svg);
        const eqT = el("text", {
          x: cx + 6, y: (y1 + y2) / 2 + 4,
          class: "lbl lbl-tiny",
          fill: "var(--kv-stroke)",
        }, svg);
        eqT.textContent = "=";
      } else {
        // dashed red, with ✗
        el("line", {
          x1: cx, y1, x2: cx, y2,
          stroke: "var(--recomp)",
          "stroke-width": 2,
          "stroke-dasharray": "4 3",
        }, svg);
        const cy = (y1 + y2) / 2;
        el("circle", { cx, cy, r: 8, fill: "#fff" }, svg);
        const r = 5;
        el("line", {
          x1: cx - r, y1: cy - r, x2: cx + r, y2: cy + r,
          stroke: "var(--recomp)", "stroke-width": 2,
          "stroke-linecap": "round",
        }, svg);
        el("line", {
          x1: cx - r, y1: cy + r, x2: cx + r, y2: cy - r,
          stroke: "var(--recomp)", "stroke-width": 2,
          "stroke-linecap": "round",
        }, svg);
      }
    }

    // --- bottom annotations --------------------------------------------
    // Stack layout: pills (rowYs.C+blkH+~36) → annotation → @-arc → caveat
    const annotY = rowYs.C + blkH + 70;
    const t = el("text", {
      x: labelCol, y: annotY,
      class: "lbl",
      fill: picOn ? "var(--ink)" : "var(--recomp)",
    }, svg);
    t.textContent = picOn
      ? "→ chunk + tail block hashes collide across A, B, C  ·  the cache reuses A's stored K/V bytes for those 5 lookups"
      : "✗ without spans: every block downstream of the prefix change has a different hash, no cross-request reuse";

    // --- state readout --------------------------------------------------
    const aHashes = Array.from({length: NUM_BLOCKS}, (_, i) => fakeHash(blockHashTag("A", i)));
    const bHashes = Array.from({length: NUM_BLOCKS}, (_, i) => fakeHash(blockHashTag("B", i)));
    const cHashes = Array.from({length: NUM_BLOCKS}, (_, i) => fakeHash(blockHashTag("C", i)));
    const det = JSON.stringify(aHashes) === JSON.stringify(bHashes);
    const fanIn = aHashes[2] === cHashes[2];
    const tailShare = JSON.stringify(aHashes.slice(2)) === JSON.stringify(cHashes.slice(2));
    const scopedDiv = aHashes.slice(0, 2).every((h, i) => h !== cHashes[i]);

    const ok = (b) => b ? "✓ PASS" : "✗ FAIL";
    const header = picOn
      ? "spans: ON   VLLM_V1_SPANS_ENABLED=True · span_starts=[32]   ← what the test runs"
      : "spans: OFF  VLLM_V1_SPANS_ENABLED=False / no span_starts    ← shown for contrast (test does not run this branch)";
    stateEl.textContent =
      header + "\n" +
      "\n" +
      "structural test (block-hash equality):\n" +
      `  req_a.block_hashes == req_b.block_hashes             ${ok(det)}\n` +
      `  req_a.block_hashes[2] == req_c.block_hashes[2]       ${ok(fanIn)}    (chunk)\n` +
      `  req_a.block_hashes[2:] == req_c.block_hashes[2:]     ${ok(tailShare)}    (chunk + tail)\n` +
      `  req_a.block_hashes[0:2] != req_c.block_hashes[0:2]   ${ok(scopedDiv)}    (prefixes differ)\n` +
      "\n" +
      "e2e test (regression-pin · CURRENTLY FAILS) — H100, Qwen3-0.6B:\n" +
      "  test_pic_tail_not_reused_across_prefixes_e2e\n" +
      (picOn
        ? "  step 0: warmup the chunk alone (llm.generate({prompt_token_ids: chunk}, max_tokens=1))\n" +
          "    → cache gains 2 chunk K/V slots + decode-step block(s)\n" +
          "  then req_A → req_B → req_C in mode SPANS-PC:\n" +
          "    |warmup|=3 · |A|=10 · |B|=10 · |C|=13\n" +
          "    A == B   ✓ (identical prompt → full reuse)\n" +
          "    warmup ⊆ A, B, C   ✓ (chunk slot survives)\n" +
          "    A ⊆ C    ✓ (no eviction)\n" +
          "    |C \\ A| >= 5   ✗ FAIL  (observed: 3)\n" +
          "      → req_C should add 2 prefix_Y blocks PLUS 3 fresh tail blocks\n" +
          "        (tail K/V must NOT be reused across different prefixes -\n" +
          "         cross-attention sees prefix_Y, not prefix_X).\n" +
          "      → observed 3 new slots means vLLM silently reuses A's tail K/V\n" +
          "        for C. The test is RED on purpose: it pins the correctness\n" +
          "        gap until the cache lookup is fixed (cut hash chain at every\n" +
          "        block, or force gap-policy recompute on cross-prefix hits)."
        : "  spans off → no hash collision → C fills its own slots end-to-end, no reuse");

    // flip button label so it always describes the action (the *other* state)
    const btn = document.getElementById("t4-toggle-btn");
    if (btn) btn.textContent = picOn ? "show with spans off" : "show with spans on";
  }

  document.querySelector('[data-action="t4-toggle"]').addEventListener("click", () => {
    picOn = !picOn;
    render();
  });
  render();
  return { render };
})();

// =============================================================
// TEST 5 · legolink_partial_recompute_within_gap_interval
// 6 blocks (2 prefix + 4-block PIC span). gap_length = 2 blocks.
// Span is pre-warmed standalone (stale K/V). On the run, gap (32, 64)
// recomputes blocks 2 + 3; blocks 4 + 5 stay byte-identical to stale.
// =============================================================
const T5 = (function () {
  const root = document.getElementById("viz-t5");
  const stateEl = document.getElementById("viz-t5-state");
  let step = 0;
  const STEPS = [
    "step 0 · pre-warm: span standalone (stale, positions 0-63) + prefix",
    "step 1 · stale span K/V captured for all 4 span blocks",
    "step 2 · marked prompt runs · prefix-cache hits → gap policy fires",
    "step 3 · gap (32, 64) covers only blocks 2 + 3 (first 2 span blocks)",
    "step 4 · blocks 2-3 recomputed against real prefix; blocks 4-5 untouched",
    "step 5 · assert: in-gap differs from stale  AND  outside-gap byte-identical",
  ];

  const NUM_BLOCKS = 6;
  // Logical roles:  0=prefix 1=prefix 2=PIC-span 3=chain 4=chain 5=chain
  // Gap interval covers blocks 2 + 3 (positions 32-63).
  const GAP_FROM = 2, GAP_TO = 4;  // half-open [from, to)

  function render() {
    const W = 980, H = 360;
    const svg = svgRoot(root, W, H);

    const blkW = 90, blkH = 50, gap = 10;
    const xs = i => 40 + i * (blkW + gap);
    const yPrompt = 50, yKV = 180;

    drawText(svg, 40, yPrompt - 22, "prompt blocks", "lbl");
    drawText(svg, 40, yKV - 22, "KV cache (physical slots)", "lbl");

    // prompt blocks - label by role
    const ROLE_KINDS = ["blk", "blk", "pic", "pic", "pic", "pic"];
    const ROLE_LABELS = ["prefix", "prefix", "span 0", "span 1", "span 2", "span 3"];
    for (let i = 0; i < NUM_BLOCKS; i++) {
      drawBlock(svg, xs(i), yPrompt, blkW, blkH, ROLE_KINDS[i], ROLE_LABELS[i]);
    }

    // KV slots
    for (let i = 0; i < NUM_BLOCKS; i++) {
      let kind = "tok";
      let label = "(empty)";
      const inGap = i >= GAP_FROM && i < GAP_TO;
      if (step >= 1) { kind = "kv"; label = "stale K/V"; }
      if (step >= 4 && inGap) { kind = "recomp"; label = "recomputed"; }
      drawBlock(svg, xs(i), yKV, blkW, blkH, kind, label);
      drawText(svg, xs(i) + 4, yKV + blkH + 16,
        `block_id=${100 + i}`, "lbl lbl-tiny lbl-soft");
    }

    // arrows from prompt to KV
    if (step === 1) {
      // pre-warm: all 6 blocks populated (stale span + prefix)
      for (let i = 0; i < NUM_BLOCKS; i++) {
        el("path", {
          d: `M ${xs(i) + blkW / 2},${yPrompt + blkH} L ${xs(i) + blkW / 2},${yKV - 4}`,
          class: "hash-line",
          stroke: "var(--hash-a)",
          "stroke-width": 2,
        }, svg);
      }
    } else if (step === 4) {
      // gap-recompute: only in-gap blocks
      for (let i = GAP_FROM; i < GAP_TO; i++) {
        el("path", {
          d: `M ${xs(i) + blkW / 2},${yPrompt + blkH} L ${xs(i) + blkW / 2},${yKV - 4}`,
          class: "hash-line",
          stroke: "var(--recomp)",
          "stroke-width": 2,
        }, svg);
      }
    }

    // gap interval shadow at step 2-5 (covers only blocks 2-3)
    if (step >= 2) {
      el("rect", {
        x: xs(GAP_FROM) - 4, y: yPrompt - 6,
        width: (GAP_TO - GAP_FROM) * (blkW + gap) - gap + 8,
        height: blkH + 12,
        class: "gap-rect", rx: 4,
      }, svg);
      drawText(svg, xs(GAP_FROM), yPrompt - 32,
        "gap = (32, 64)  ·  only blocks 2 + 3", "lbl");
    }

    // snapshot pills: stale (after warmup) vs after-run
    if (step >= 1) {
      drawText(svg, 40, H - 60, "stale K/V (from warmup):", "lbl");
      for (let i = 0; i < NUM_BLOCKS; i++) {
        drawHashPill(svg, xs(i) + blkW / 2, H - 50, fakeHash("stale-" + i), "match-a");
      }
    }
    if (step >= 5) {
      drawText(svg, 40, H - 24, "after run:", "lbl");
      for (let i = 0; i < NUM_BLOCKS; i++) {
        const inGap = i >= GAP_FROM && i < GAP_TO;
        drawHashPill(svg, xs(i) + blkW / 2, H - 14,
          fakeHash(inGap ? "recomp-" + i : "stale-" + i),
          inGap ? "match-b" : "match-a");
      }
    }

    stateEl.textContent = STEPS[step] +
      (step >= 5
        ? "\n\nassert not allclose(stale[0..1], after[0..1])   ✓ in-gap recomputed\n" +
          "assert torch.equal(stale[2..3], after[2..3])     ✓ outside-gap untouched\n\n" +
          "real run on H100, Qwen3-0.6B, LL-32 mode:\n" +
          "  in-gap blocks 2,3 · K/V differs from stale  ✓ PASS  (recompute fired)\n" +
          "  outside-gap 4,5   · K/V byte-identical      ✓ PASS  (gap bound respected)"
        : "");
  }

  document.querySelector('[data-action="t5-step"]').addEventListener("click", () => {
    step = (step + 1) % STEPS.length;
    render();
  });
  document.querySelector('[data-action="t5-reset"]').addEventListener("click", () => {
    step = 0;
    render();
  });
  render();
  return { render };
})();

// =============================================================
// TEST 6 · legolink_gap_huge_equals_full_recompute
// Two pipelines side-by-side. Animate prefill on both;
// LL-FULL pipeline does a second run that re-prefills.
// Output text + top-K logprobs match.
// =============================================================
const T6 = (function () {
  const root = document.getElementById("viz-t6");
  const stateEl = document.getElementById("viz-t6-state");
  // false = Qwen3-0.6B (bit-exact) · true = Llama-3.1-8B (near-tied tail reorders)
  let drift = false;

  // illustrative step-0 top-10 next-token distribution (logprobs, descending).
  // ranks 8-10 are deliberately near-tied (within ~1e-2).
  const DIST = [
    ['" the"', -0.36], ['" a"', -1.92], ['" an"', -2.64],
    ['" this"', -3.21], ['" that"', -4.05], ['" each"', -4.77],
    ['" one"', -5.30], ['" some"', -6.08], ['" any"', -6.11],
    ['" no"', -6.14],
  ];
  const TIED_FROM = 7; // 0-based: ranks 8, 9, 10 are the near-tied tail

  function ctext(svg, x, y, s, klass) {
    const t = el("text", { x, y, "text-anchor": "middle", class: klass }, svg);
    t.textContent = s;
    return t;
  }

  function render() {
    const W = 980, H = 380, svg = svgRoot(root, W, H);
    const x0 = 70, baseY = 264, topY = 64, chartW = W - x0 - 40;
    const bw = chartW / DIST.length;
    const maxP = Math.exp(DIST[0][1]);

    drawText(svg, x0 - 10, 34,
      "step-0 top-10 next-token distribution  ·  bar height ∝ probability  ·  FR vs replay",
      "lbl");

    // baseline axis
    el("line", {
      x1: x0 - 10, y1: baseY, x2: x0 + chartW, y2: baseY,
      stroke: "var(--rule)", "stroke-width": 1,
    }, svg);

    for (let i = 0; i < DIST.length; i++) {
      const [tok, lp] = DIST[i];
      const h = Math.max(4, (Math.exp(lp) / maxP) * (baseY - topY));
      const cx = x0 + i * bw + bw / 2;
      const bx = x0 + i * bw + 7;
      const innerW = bw - 14;
      const drifted = drift && i >= TIED_FROM;
      drawBlock(svg, bx, baseY - h, innerW, h, drifted ? "recomp" : "kv");
      ctext(svg, cx, baseY - h - 6, lp.toFixed(2), "lbl lbl-tiny lbl-soft");
      ctext(svg, cx, baseY + 15, `#${i + 1}`, "lbl lbl-tiny");
      ctext(svg, cx, baseY + 29, tok, "lbl lbl-tiny lbl-soft");
      ctext(svg, cx, baseY + 46, drifted ? "↔ reorder" : "= FR",
        drifted ? "lbl lbl-tiny" : "lbl lbl-tiny lbl-soft");
    }

    // bracket over the near-tied tail
    const tx0 = x0 + TIED_FROM * bw + 4, tx1 = x0 + DIST.length * bw - 4;
    el("path", {
      d: `M ${tx0},${baseY + 54} L ${tx0},${baseY + 60} L ${tx1},${baseY + 60} L ${tx1},${baseY + 54}`,
      fill: "none", stroke: drift ? "var(--recomp)" : "var(--kv-stroke)", "stroke-width": 1.5,
    }, svg);
    ctext(svg, (tx0 + tx1) / 2, baseY + 76,
      drift
        ? "near-tied (Δlogprob ~1e-2) → bf16 non-associativity reorders them"
        : "near-tied, but reproduced bit-exactly here",
      "lbl lbl-tiny lbl-soft");

    drawText(svg, x0 - 10, H - 14,
      drift
        ? "Llama-3.1-8B · top-7 exact, ranks 8-10 reorder: candidate SET matches, exact top-K does not"
        : "Qwen3-0.6B · all 8 configs reproduce the full top-10 bit-for-bit → exact compare PASSES",
      "lbl");

    stateEl.textContent =
      "test_all_configs_match_full_recompute\n" +
      "matrix {FR, SPANS, LL-16, LL-FULL} x {no_sp, sp[0]} = 8 configs\n" +
      "each config: cold run + replay · LL replay must report num_cached_tokens == 48 (3/4 blocks)\n" +
      "comparison vs FR is EXACT: text + full top-10 (token order AND logprob floats)\n\n" +
      (drift
        ? "Llama-3.1-8B:\n" +
          "  top-1 .. top-7   identical to FR  ✓\n" +
          "  ranks 8-10       near-tied (Δlogprob ~1e-2) → bf16 reorders them on the reuse path\n" +
          "  → candidate SET matches, but the exact top-K compare is too strict on 8B\n" +
          "    (the meaningful invariant is the set + top-1, not the tail order)"
        : "Qwen3-0.6B (H100):\n" +
          "  all 8 configs reproduce the full top-10 bit-for-bit (order + logprob floats)  ✓\n" +
          "  → every code path (cold prefill, SPANS, LL-16/LL-FULL gap-recompute) reduces\n" +
          "    to identical K/V → identical logits → identical distribution");

    const btn = document.getElementById("t6-toggle-btn");
    if (btn) {
      btn.textContent = drift
        ? "show Qwen3-0.6B (bit-exact)"
        : "show Llama-3.1-8B (tail drifts)";
    }
  }

  document.querySelector('[data-action="t6-toggle"]').addEventListener("click", () => {
    drift = !drift;
    render();
  });
  document.querySelector('[data-action="t6-reset"]').addEventListener("click", () => {
    drift = false;
    render();
  });
  render();
  return { render };
})();

// =============================================================
// TEST 1 · legolink recompute ordering
// One LL-32 request: the gap recompute of the PIC span runs before
// the cross-tail prefill and the decode, both of which consume it.
// =============================================================
const T7 = (function () {
  const root = document.getElementById("viz-t1");
  const stateEl = document.getElementById("viz-t1-state");
  // 0 idle · 1 warmup · 2 gap opens · 3 recompute · 4 cross-tail prefill
  // · 5 decode · 6 verdict
  let phase = 0;

  const ROLES = [
    "prefix", "prefix", "span", "span", "cross-tail", "cross-tail", "cold",
  ];

  function render() {
    const W = 980, H = 380;
    const svg = svgRoot(root, W, H);

    const blkW = 100, blkH = 40, gap = 8, x0 = 20;
    const xs = i => x0 + i * (blkW + gap);
    const yRow = 104;
    const decodeX = xs(7) + 28;

    drawText(svg, x0, 34, "one LL-32 request · 7-block prompt + decode", "lbl");

    // role headers
    for (let i = 0; i < 7; i++) {
      const t = el("text", {
        x: xs(i) + blkW / 2, y: yRow - 13,
        "text-anchor": "middle", class: "lbl lbl-tiny lbl-soft",
      }, svg);
      t.textContent = ROLES[i];
    }

    // span_starts (orange, block 2) and cross_span_starts (blue, block 4).
    for (const [bi, color, lab] of [[2, "var(--recomp)", "span_starts"],
                                    [4, "var(--hash-a)", "cross_starts"]]) {
      el("path", {
        d: `M ${xs(bi) - gap / 2},${yRow - 8} L ${xs(bi) - gap / 2},${yRow + blkH + 8}`,
        stroke: color, "stroke-width": 1.5, "stroke-dasharray": "4 3",
      }, svg);
      drawText(svg, xs(bi) - gap / 2 + 3, yRow + blkH + 20, lab, "lbl lbl-tiny");
    }

    // prompt blocks
    for (let i = 0; i < 7; i++) {
      const isPrefix = i < 2, isSpan = i === 2 || i === 3;
      const isCross = i === 4 || i === 5;
      let kind = "blk", label = `blk ${i}`;
      if (isPrefix && phase >= 1) { kind = "kv"; label = "cached"; }
      if (isSpan) {
        if (phase >= 3) { kind = "recomp"; label = "K/V′"; }
        else if (phase >= 1) { kind = "pic"; label = "K/V (stale)"; }
      }
      if (isCross && phase >= 4) { kind = "kv"; label = "K/V"; }
      drawBlock(svg, xs(i), yRow, blkW, blkH, kind, label);
    }

    // decode block
    drawBlock(
      svg, decodeX, yRow, blkW, blkH,
      phase >= 5 ? "kv" : "tok", phase >= 5 ? "decode" : "(decode)",
    );

    // gap interval over the span
    if (phase >= 2) {
      el("rect", {
        x: xs(2) - 5, y: yRow - 7,
        width: 2 * blkW + gap + 10, height: blkH + 14,
        class: "gap-rect", rx: 5,
      }, svg);
      const gt = el("text", {
        x: xs(2) + blkW + gap / 2, y: yRow + blkH + 22,
        "text-anchor": "middle", class: "lbl lbl-tiny", fill: "var(--recomp)",
      }, svg);
      gt.textContent = "gap (32, 64)";
    }

    // ordering ladder: 3 steps, each lights up at its phase
    const ladderY = 250;
    const steps = [
      { x: xs(2) + blkW, label: "① recompute span", lit: phase >= 3 },
      { x: xs(4) + blkW, label: "② prefill cross-tail", lit: phase >= 4 },
      { x: decodeX + blkW / 2, label: "③ decode", lit: phase >= 5 },
    ];
    for (let s = 0; s < steps.length; s++) {
      const st = steps[s];
      el("circle", {
        cx: st.x, cy: ladderY, r: 7,
        fill: st.lit ? "var(--recomp)" : "#fff",
        stroke: st.lit ? "var(--recomp)" : "var(--blk-stroke)",
        "stroke-width": 2,
      }, svg);
      const t = el("text", {
        x: st.x, y: ladderY + 26, "text-anchor": "middle",
        class: st.lit ? "lbl lbl-tiny" : "lbl lbl-tiny lbl-soft",
      }, svg);
      t.textContent = st.label;
      if (s < steps.length - 1) {
        const next = steps[s + 1];
        el("path", {
          d: `M ${st.x + 9},${ladderY} L ${next.x - 11},${ladderY}`,
          stroke: next.lit ? "var(--recomp)" : "var(--blk-stroke)",
          "stroke-width": 2, "marker-end": "url(#arrow)",
          "stroke-dasharray": next.lit ? "0" : "3 3",
        }, svg);
        const ht = el("text", {
          x: (st.x + next.x) / 2, y: ladderY - 12,
          "text-anchor": "middle", class: "lbl lbl-tiny lbl-soft",
        }, svg);
        ht.textContent = "happens-after";
      }
    }

    if (phase >= 6) {
      drawText(svg, x0, H - 24,
        "cross-tail K/V == reference  ✓     " +
        "decoded top-1 / top-K == reference  ✓",
        "lbl");
    }

    const phaseLines = [
      "phase 0 · LL-32 engine, 7-block prompt idle",
      "phase 1 · warmup: prefix cached · span warmed standalone → cached span K/V is context-free (stale)",
      "phase 2 · LL request hits prefix+span; the gap policy opens gap (32, 64) over the span",
      "phase 3 · gap recompute: the span K/V is recomputed against the real prefix → K/V′",
      "phase 4 · the cross-rooted tail blocks prefill, reading the recomputed span (K/V′)",
      "phase 5 · decode runs on top of the recomputed K/V",
      "phase 6 · verdict",
    ];
    let txt = phaseLines[phase];
    if (phase >= 6) {
      txt += "\n\n" +
        "real run on llama3.1-8B (LL-32, in-process engine):\n" +
        "  marked request cached            64 tokens (prefix + span) ✓\n" +
        "  premise: stale span K/V != ref   ✓ (recompute has real work)\n" +
        "  gap recompute restored span K/V  ✓\n" +
        "  cross-tail K/V == reference      ✓ (post-cross prefill ran after recompute)\n" +
        "  decoded top-1 / top-K == ref     ✓ (decode ran after recompute)\n" +
        "\n" +
        "  → the gap recompute is consumed by both downstream stages:\n" +
        "    recompute → cross-tail prefill → decode";
    }
    stateEl.textContent = txt;
  }

  document.querySelector('[data-action="t1-step"]').addEventListener("click", () => {
    phase = phase >= 6 ? 0 : phase + 1;
    render();
  });
  document.querySelector('[data-action="t1-reset"]').addEventListener("click", () => {
    phase = 0;
    render();
  });
  render();
  return { render };
})();

// =============================================================
// TEST 7 · unwarmed_pic_chunk_halts_prefix_cache_reuse
// One 5-block prompt: prefix(2) + PIC chunk(2) + tail(1). Prefix-cache
// reuse is a contiguous run from block 0; the unwarmed NONE_HASH-rooted
// chunk is a miss that halts the run. Three cases cycle on the button.
// =============================================================
const T8 = (function () {
  const root = document.getElementById("viz-t7");
  const stateEl = document.getElementById("viz-t7-state");
  // One engine, three sequential requests A -> B -> C sharing one cache.
  let caseIdx = 0;

  const CASES = [
    {
      title: "A · cold run — full prefill, chunk stored NONE_HASH-rooted",
      states: ["compute", "compute", "store", "store", "compute"],
      labels: ["prefix_a 0", "prefix_a 1", "chunk 0", "chunk 1", "tail"],
      cached: 0,
      note: "nothing warmed → every block is computed; the span chunk lands under its NONE_HASH hash",
    },
    {
      title: "B · new prefix, run as-is (unwarmed) — halts at block 0",
      states: ["halt", "after", "after", "after", "after"],
      labels: ["prefix_b 0", "prefix_b 1", "chunk 0", "chunk 1", "tail"],
      cached: 0,
      note: "the chunk is cached from A, but block 0 misses so the run halts before reaching it → no reuse",
    },
    {
      title: "C · third prefix, warmed first — reuses prefix + chunk",
      states: ["hit", "hit", "hit", "hit", "halt"],
      labels: ["prefix_c 0", "prefix_c 1", "chunk 0", "chunk 1", "tail"],
      cached: 64,
      note: "_warmup_prompt(prefix_c) → prefix hits and the NONE_HASH chunk hits too; only the fresh tail misses",
    },
    {
      title: "D · bit-exact check — in-prompt span vs standalone chunk",
      compare: true,
      note: "is A's prefill of the span position-invariant? compare its K/V to the chunk computed alone",
    },
  ];

  function render() {
    const c = CASES[caseIdx];
    const W = 940, H = 300;
    const svg = svgRoot(root, W, H);

    const btn = document.getElementById("t7-toggle-btn");
    if (btn) btn.textContent = "next case (" + ((caseIdx + 1) % CASES.length + 1) +
      "/" + CASES.length + ")";

    if (c.compare) { renderCompare(svg, W, H); return; }

    const blkW = 110, blkH = 46, gap = 16, x0 = 40;
    const xs = i => x0 + i * (blkW + gap);
    const yRow = 90;

    drawText(svg, x0, 40, c.title, "lbl");

    // span_starts (orange, block 2) and cross_span_starts (blue, block 4/tail).
    el("path", {
      d: `M ${xs(2) - gap / 2},${yRow - 14} L ${xs(2) - gap / 2},${yRow + blkH + 14}`,
      stroke: "var(--recomp)", "stroke-width": 1.5, "stroke-dasharray": "4 3",
    }, svg);
    drawText(svg, xs(2) - gap / 2 + 4, yRow - 18, "span_starts", "lbl lbl-tiny");
    el("path", {
      d: `M ${xs(4) - gap / 2},${yRow - 14} L ${xs(4) - gap / 2},${yRow + blkH + 14}`,
      stroke: "var(--hash-a)", "stroke-width": 1.5, "stroke-dasharray": "4 3",
    }, svg);
    drawText(svg, xs(4) - gap / 2 + 4, yRow - 18, "cross_starts", "lbl lbl-tiny");

    let haltAt = -1;
    for (let i = 0; i < c.states.length; i++) {
      const s = c.states[i];
      // chunk blocks are PIC-yellow when not yet a confirmed hit
      const isChunk = i === 2 || i === 3;
      let kind, sub;
      if (s === "hit") { kind = "kv"; sub = "HIT · reused"; }
      else if (s === "store") { kind = "pic"; sub = "computed → ∅"; }
      else if (s === "halt") { kind = isChunk ? "pic" : "tok"; sub = "✗ MISS"; haltAt = i; }
      else { kind = "tok"; sub = "computed"; }
      drawBlock(svg, xs(i), yRow, blkW, blkH, kind, c.labels[i]);
      drawText(svg, xs(i) + 6, yRow + blkH + 18, sub,
        s === "hit" ? "lbl" : "lbl lbl-soft");
    }

    // halt bar: the contiguous run stops right before the first miss
    if (haltAt >= 0) {
      const hx = xs(haltAt) - gap / 2;
      el("path", {
        d: `M ${hx},${yRow - 30} L ${hx},${yRow + blkH + 40}`,
        stroke: "var(--recomp)", "stroke-width": 2.5,
      }, svg);
      drawText(svg, hx + 6, yRow - 30,
        haltAt === 0 ? "run halts at block 0" : "run halts here", "lbl");
      // everything to the right is computed, not reused
      if (haltAt < c.states.length - 1) {
        drawText(svg, xs(haltAt + 1), yRow + blkH + 36,
          "↑ computed by the forward pass (and stored for later)", "lbl lbl-tiny lbl-soft");
      }
    } else {
      // Case A: full prefill, no halt. Point out the chunk is stored NONE-rooted.
      drawText(svg, xs(2), yRow + blkH + 36,
        "↑ chunk stored under NONE_HASH (∅) — reusable later, see C", "lbl lbl-tiny lbl-soft");
    }

    drawText(svg, x0, H - 26,
      `num_cached_tokens = ${c.cached}` +
      `  (${c.cached / BLOCK_SIZE} block${c.cached === BLOCK_SIZE ? "" : "s"} reused)`,
      "lbl");

    stateEl.textContent =
      c.title + "\n" +
      "  " + c.note + "\n\n" +
      "mode SPANS-PC · one engine · prompt = prefix(2) + PIC chunk(2) + tail(1) · span_starts=[32]\n" +
      `  → num_cached_tokens == ${c.cached}\n\n` +
      "real run on H100 (Qwen3-0.6B + Llama-3.1-8B):\n" +
      "  A cold          → cached == 0   ✓ full prefill, chunk stored NONE_HASH-rooted\n" +
      "  B new prefix    → cached == 0   ✓ block 0 misses, run halts, no reuse\n" +
      "  C warmed prefix → cached == 64  ✓ prefix + chunk both reused\n" +
      "  D bit-exact span → ✗ FAIL  (see case D: span is not position-invariant)";
  }

  // Case D: the 4th check - is A's in-prompt span K/V bit-identical to the
  // chunk computed standalone? (Captured from a second engine.)
  function renderCompare(svg, W, H) {
    drawText(svg, 40, 40, CASES[caseIdx].title, "lbl");
    const bw = 230, bh = 74, y = 96;
    const lx = 70, rx = W - 70 - bw;

    drawText(svg, lx, y - 14, "standalone chunk", "lbl");
    drawBlock(svg, lx, y, bw, bh, "kv", "K/V");
    drawText(svg, lx, y + bh + 18, "positions 0..31 · no prefix", "lbl lbl-tiny lbl-soft");
    drawText(svg, lx, y + bh + 32, "(separate engine)", "lbl lbl-tiny lbl-soft");

    drawText(svg, rx, y - 14, "in-prompt span (A's cold prefill)", "lbl");
    drawBlock(svg, rx, y, bw, bh, "recomp", "K/V′");
    drawText(svg, rx, y + bh + 18, "positions 32..63 · attends prefix_a", "lbl lbl-tiny lbl-soft");
    drawText(svg, rx, y + bh + 32, "(layer 1, prefix-dependent)", "lbl lbl-tiny lbl-soft");

    // big "≠" between the two blocks, with an ✗ badge
    const cx = (lx + bw + rx) / 2, cy = y + bh / 2;
    drawText(svg, cx - 8, cy + 8, "≠", "lbl");
    el("circle", { cx, cy: cy + 34, r: 9, fill: "#fff",
      stroke: "var(--recomp)", "stroke-width": 2 }, svg);
    for (const [dx1, dy1, dx2, dy2] of [[-4, -4, 4, 4], [-4, 4, 4, -4]]) {
      el("line", { x1: cx + dx1, y1: cy + 34 + dy1, x2: cx + dx2, y2: cy + 34 + dy2,
        stroke: "var(--recomp)", "stroke-width": 2, "stroke-linecap": "round" }, svg);
    }

    drawText(svg, 40, H - 26,
      "torch.equal(in-prompt, standalone) → False  ✗  the cold-prefill span is NOT position-invariant",
      "lbl");

    stateEl.textContent =
      "D · 4th check — bit-exact span K/V\n" +
      "  the span is marked span_starts=[32], so its hash is NONE-rooted (prefix-free),\n" +
      "  but its K/V is still computed by normal causal attention over prefix_a.\n\n" +
      "  inprompt = _block_kv(A's chunk blocks)   # positions 32..63, after prefix_a\n" +
      "  standalone = _block_kv(chunk alone)      # positions 0..31, separate engine\n" +
      "  assert torch.equal(inprompt, standalone)\n\n" +
      "real run on H100 — FAILS on both Qwen3-0.6B and Llama-3.1-8B:\n" +
      "  the in-prompt span attends prefix_a → its K/V differs (grossly, not 1 bit)\n" +
      "  → a cold-prefill PIC span is context-aware, only the copy/warmup path is\n" +
      "    prefix-free. This 4th check pins that gap (currently red by design).";
  }

  document.querySelector('[data-action="t7-toggle"]').addEventListener("click", () => {
    caseIdx = (caseIdx + 1) % CASES.length;
    render();
  });
  render();
  return { render };
})();

// =============================================================
// TEST 8 · large_gap_length_does_not_livelock
// LL-FULL, span_starts=[0], 64-block prompt, batch budget 512 tokens.
// The gap covers the whole cached prefix; if gap_overhead >= budget the
// scheduler computes num_new_tokens <= 0 forever. Stepper + buggy/fixed
// toggle shows the livelock vs. the bounded, terminating schedule.
// =============================================================
const T9 = (function () {
  const root = document.getElementById("viz-t8");
  const stateEl = document.getElementById("viz-t8-state");
  let step = 0;
  let buggy = false;
  const STEPS = [
    "step 0 · warmup: cold prefill caches all 64 blocks (1024 tokens)",
    "step 1 · re-run hits the whole prefix; LL-FULL opens gap (0, 1024)",
    "step 2 · scheduler tiles the gap against the 512-token batch budget",
    "step 3 · verdict",
  ];

  const NUM_BLOCKS = 64;
  const BUDGET_BLOCKS = 32; // 512 tokens / 16

  function render() {
    const W = 940, H = 320;
    const svg = svgRoot(root, W, H);

    const x0 = 30, barW = 880, barH = 40, yBar = 80;
    const cellW = barW / NUM_BLOCKS;

    drawText(svg, x0, 44, "prompt · 64 blocks = 1024 tokens", "lbl");

    // the 64-block prefix bar
    for (let i = 0; i < NUM_BLOCKS; i++) {
      const cached = step >= 1;
      el("rect", {
        x: x0 + i * cellW, y: yBar, width: cellW - 0.6, height: barH,
        rx: 1,
        class: (cached ? "kv" : "tok") + "-rect",
      }, svg);
    }
    // span_starts=[0] marker at the very start
    el("path", {
      d: `M ${x0},${yBar - 12} L ${x0},${yBar + barH + 12}`,
      stroke: "var(--recomp)", "stroke-width": 2, "stroke-dasharray": "4 3",
    }, svg);
    drawText(svg, x0 + 4, yBar - 16, "span_starts = [0]", "lbl lbl-tiny");

    // gap interval over the whole prefix (step >= 1)
    if (step >= 1) {
      el("rect", {
        x: x0 - 3, y: yBar - 5, width: barW + 6, height: barH + 10,
        class: "gap-rect", rx: 3,
      }, svg);
      drawText(svg, x0 + barW - 160, yBar - 16, "gap = (0, 1024)", "lbl lbl-tiny");
    }

    // budget window + per-step accounting (step >= 2)
    if (step >= 2) {
      const yB = yBar + barH + 50;
      drawText(svg, x0, yB - 12, "one scheduler step · batch budget = 512 tokens", "lbl");
      // budget window
      el("rect", {
        x: x0, y: yB, width: BUDGET_BLOCKS * cellW, height: 30,
        fill: "none", stroke: "var(--blk-stroke)", "stroke-width": 1.5, rx: 2,
      }, svg);
      drawText(svg, x0 + 4, yB + 46, "512-token budget", "lbl lbl-tiny lbl-soft");

      if (buggy) {
        // gap_overhead fills the entire budget -> 0 tokens left
        el("rect", {
          x: x0, y: yB, width: BUDGET_BLOCKS * cellW, height: 30,
          class: "recomp-rect", rx: 2,
        }, svg);
        drawText(svg, x0 + BUDGET_BLOCKS * cellW + 10, yB + 20,
          "gap_overhead ≥ 512  →  num_new_tokens ≤ 0", "lbl");
        drawText(svg, x0 + BUDGET_BLOCKS * cellW + 10, yB + 38,
          "request never advances · ↻ livelock", "lbl lbl-soft");
      } else {
        // overhead capped -> leaves room for real new tokens
        const ovW = (BUDGET_BLOCKS - 4) * cellW;
        el("rect", {
          x: x0, y: yB, width: ovW, height: 30, class: "recomp-rect", rx: 2,
        }, svg);
        el("rect", {
          x: x0 + ovW, y: yB, width: 4 * cellW, height: 30, class: "kv-rect", rx: 2,
        }, svg);
        drawText(svg, x0 + BUDGET_BLOCKS * cellW + 10, yB + 20,
          "gap_overhead capped  →  num_new_tokens > 0", "lbl");
        drawText(svg, x0 + BUDGET_BLOCKS * cellW + 10, yB + 38,
          "request makes progress every step · terminates", "lbl lbl-soft");
      }
    }

    stateEl.textContent =
      STEPS[step] + "\n" +
      "  toggle: " + (buggy ? "BUGGY — livelock" : "FIXED — bounded overhead") + "\n\n" +
      (step >= 3
        ? "mode LL-FULL · span_starts=[0] · 1024 tokens · max_num_batched_tokens=512\n\n" +
          "  buggy:  gap_overhead >= max_num_batched_tokens every step\n" +
          "          → num_new_tokens <= 0 → generate() never returns ✗ (timeout)\n" +
          "  fixed:  overhead bounded so each step schedules > 0 new tokens\n" +
          "          → generate() returns within 60s ✓\n\n" +
          "  assert done.wait(timeout=60)   ✓ PASS (engine did not livelock)"
        : "");

    const btn = document.getElementById("t8-toggle-btn");
    if (btn) btn.textContent = buggy ? "show fixed (terminates)" : "show buggy (livelock)";
  }

  document.querySelector('[data-action="t8-step"]').addEventListener("click", () => {
    step = (step + 1) % STEPS.length;
    render();
  });
  document.querySelector('[data-action="t8-toggle"]').addEventListener("click", () => {
    buggy = !buggy;
    if (step < 2) step = 2;
    render();
  });
  document.querySelector('[data-action="t8-reset"]').addEventListener("click", () => {
    step = 0;
    render();
  });
  render();
  return { render };
})();

// =============================================================
// Re-render on resize so SVGs scale crisply with viewBox
// =============================================================
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    T2.render();
    T3.render();
    T4.render();
    T5.render();
    T6.render();
    T7.render();
    T8.render();
    T9.render();
  }, 120);
});
