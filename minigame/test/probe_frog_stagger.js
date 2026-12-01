/* probe_frog_stagger.js — 青蛙「多只错峰起跳」逻辑仿真
   验：多只青蛙任意两次起跳至少隔开 0.34s / 不会整排在蓄力后同时蹦 /
       个体节奏差异让周期自然错开 / 阶段③连跳仍存在 / 单只青蛙不被闸门拖慢
   用法：node test/probe_frog_stagger.js */
const path = require("path");
const ROOT = path.join(__dirname, "..");

/* 固定随机种子，保证节奏系数与落点选择可复现 */
let __seed = 20261130;
Math.random = () => { __seed = (__seed * 1664525 + 1013904223) >>> 0; return __seed / 4294967296; };

const G = {};
G.platform = {
  S: 1, W: 1200, H: 800,
  safe: { top: 0, bottom: 0, left: 0, right: 0 },
  storage: { get: () => null, set: () => {} }
};
G.bounds = () => ({ x: 20, y: 96, w: 1160, h: 660 });
require(path.join(ROOT, "js/config.js"))(G);
require(path.join(ROOT, "js/prey.js"))(G);

/* 最小荷叶布景：8 片浮叶（stageTargetCount 会留 1 片空叶 → 最多 5 只） */
const pads = [];
for (let i = 0; i < 8; i++) {
  pads.push({ x: 130 + (i % 4) * 310, y: 210 + Math.floor(i / 4) * 300, r: 52,
    sinkState: "float", small: false, ph: i * 0.7, hint: 0 });
}
G.scene = { type: "frog", pads, mouseBg: "room", padNeighborDist: 310 };
G.padSlotPos = (p, slot) => slot === 1 ? { dx: -p.r * 0.42, dy: p.r * 0.10 }
  : slot === 2 ? { dx: p.r * 0.42, dy: -p.r * 0.04 } : { dx: 0, dy: -p.r * 0.05 };
G.padOccupants = (idx) => (G.preys || []).filter(f =>
  f.type === "frog" && f.padIdx === idx && f.slot >= 0 &&
  f.fState !== "drown" && !(f.vanishT > 0) && !(f.rspT > 0));
G.padFreeSlot = (idx, self, includeLeaping) => {
  const used = [0, 0, 0];
  (G.preys || []).forEach(f => {
    if (f === self || f.type !== "frog") return;
    if (f.fState === "drown" || f.vanishT > 0 || f.rspT > 0) return;
    if (f.padIdx === idx && f.slot >= 0) used[f.slot] = 1;
    if (includeLeaping && f.fState === "leap" && f.targetPadIdx === idx && f.targetSlot >= 0) used[f.targetSlot] = 1;
  });
  for (let s = 0; s < 3; s++) if (!used[s]) return s;
  return -1;
};
G.padSink = () => {};            // 探针不模拟荷叶沉没，专注起跳节奏
G.padSplash = () => {}; G.padSway = () => {};
G.playFrogCroak = () => {}; G.playFrogLandCroak = () => {};
G.draw = new Proxy({}, { get: () => () => {} });

const dt = 1 / 60;
const A = [], ok = (c, m, e) => A.push((c ? "✅ " : "❌ ") + m + (e != null ? "  → " + e : ""));

function run(seconds, stage) {
  const starts = [];
  let maxAir = 0, maxChain = 0;
  let t = 0;
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    G.session.stage = stage;
    let air = 0;
    G.preys.forEach((p, idx) => {
      const before = p.fState;
      p.update(dt, t);
      if (before !== "leap" && p.fState === "leap") starts.push({ idx, t });
      if (p.fState === "leap") air++;
      maxChain = Math.max(maxChain, p.chain || 0);
    });
    maxAir = Math.max(maxAir, air);
    t += dt;
  }
  return { starts, maxAir, maxChain };
}

/* ---------- 1. 五只同屏：任意两次起跳的间隔 ---------- */
G.config = { targetType: "frog", preyCount: 5, difficulty: "normal", duration: 60, infinite: false, adaptive: false };
G.session = { time: 0, stage: 1, running: true, hits: 0, combo: 0, missStreak: 0, adaptiveTier: 0 };
G.buildPreys();
const N = G.preys.length;
ok(N === 5, "荷叶够用时同屏 5 只青蛙", "n=" + N);
const rhythms = G.preys.map(p => +(p.fRhythm || 1).toFixed(3));
ok(new Set(rhythms).size === N, "每只青蛙有各自的节奏系数", rhythms.join(" / "));

const r1 = run(60, 3);
ok(r1.starts.length >= 30, "60s 内起跳活跃（≥30 次）", "leaps=" + r1.starts.length);
let minGap = Infinity, sameFrame = 0;
for (let i = 1; i < r1.starts.length; i++) {
  const gap = r1.starts[i].t - r1.starts[i - 1].t;
  if (gap < 1e-6) sameFrame++;
  if (r1.starts[i].idx !== r1.starts[i - 1].idx) minGap = Math.min(minGap, gap);
}
ok(sameFrame === 0, "没有任何两只在同一起跳帧起跳", "sameFrame=" + sameFrame);
ok(minGap >= 0.32, "不同青蛙起跳至少隔 0.34s（留 1 帧误差）", "minGap=" + minGap.toFixed(3) + "s");
ok(r1.maxAir < N, "不会整排同时在空中", `maxAir=${r1.maxAir}/${N}`);
ok(r1.maxChain >= 1, "阶段③连跳仍然保留", "maxChain=" + r1.maxChain);

/* ---------- 2. 单只：闸门不拖慢原本节奏 ---------- */
G.config.preyCount = 1;
G.buildPreys();
const solo = G.preys[0];
const first = run(10, 1).starts[0];
const expect = 0.6 * (solo.fRhythm || 1);    // 阶段① crouch=0.60
ok(!!first && first.t >= expect - 0.02 && first.t <= expect + 0.06,
  "单只青蛙首跳仍按自身蓄力时长（无额外等待）",
  first ? `t=${first.t.toFixed(3)}s / 预期≈${expect.toFixed(3)}s` : "未起跳");

const bad = A.filter(s => s.startsWith("❌"));
console.log(A.join("\n"));
console.log(`\n${A.length - bad.length}/${A.length} passed`);
if (bad.length) process.exit(1);
