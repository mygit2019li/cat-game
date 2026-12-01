/* probe_mouse_slide.js — 室内房间老鼠「出洞 / 入洞」动画与阶段③轮换节奏探针
   验：阶段③（快速轮换）出洞冒头与入洞缩回动画为 0.375s（0.15s → 0.25s 降速 40% → 2026-12-01 再慢 50%），
       探头停留拉长到 1.4s（原 0.85s）、洞内等待 0.30–0.56s（原 0.18–0.34s，同 ÷0.6 幅度）；
       阶段①仍为 0.225s / peek 2.2s / 等待 0.36–0.66s。
   用法：node test/probe_mouse_slide.js */
const path = require("path");
const ROOT = path.join(__dirname, "..");
let __seed = 20261201;
Math.random = () => { __seed = (__seed * 1664525 + 1013904223) >>> 0; return __seed / 4294967296; };

const G = {};
G.platform = { S: 1, W: 1200, H: 800, safe: { top: 0, bottom: 0, left: 0, right: 0 }, storage: { get: () => null, set: () => {} } };
G.bounds = () => ({ x: 20, y: 96, w: 1160, h: 660 });
G.draw = new Proxy({}, { get: () => () => {} });
G.pawPrint = () => {}; G.dustBurst = () => {};
require(path.join(ROOT, "js/config.js"))(G);
require(path.join(ROOT, "js/prey.js"))(G);

const holes = [];
for (let i = 0; i < 6; i++) holes.push({ x: 200 + (i % 3) * 300, y: 300 + Math.floor(i / 3) * 200 });
G.scene = { type: "mouse", mouseBg: "room", holes, holeOwners: holes.map(() => null), holeHeat: holes.map(() => []) };
G.config = { targetType: "mouse", preyCount: 1, difficulty: "normal", duration: 60, infinite: false, adaptive: false };
G.session = { time: 0, stage: 3, running: true, hits: 0, combo: 0, missStreak: 0, adaptiveTier: 0 };

const A = [], ok = (c, m, e) => A.push((c ? "✅ " : "❌ ") + m + (e != null ? "  → " + e : ""));
const dt = 1 / 60;
/* lift 语义：64 = 完全缩在洞里，0 = 完全探出。
   冒头动画 lift 64→0（cubic ease，末端渐缓），完成后进入 ±1.4 的呼吸 bob（lift 回升）。
   所以「动画完成」= 出现第一次回升（局部极小值）。 */

function measurePeek(stage) {
  G.session.stage = stage;
  const p = G.preys[0];
  p.vanishT = 0; p.rspT = 0; p.fade = 1;
  p.state = "hole"; p.mState = "peek"; p.mT = 0;          // 强制走 hole→peek 转换
  let t = 0, peekAt = -1, prevLift = null, fullAt = -1;
  for (let i = 0; i < 200; i++) {
    p.update(dt, t); t += dt;
    if (p.state === "peek" && peekAt < 0) peekAt = t;      // 刚转入 peek
    if (peekAt >= 0 && p.state === "peek") {
      if (prevLift != null && prevLift <= 3 && p.lift > prevLift + 0.05 && fullAt < 0) {
        fullAt = t - dt - peekAt;                          // 回升前一帧 = 动画完成
      }
      prevLift = p.lift;
    }
    if (fullAt >= 0) break;
  }
  return fullAt;
}
function measureSink(stage) {
  G.session.stage = stage;
  const p = G.preys[0];
  p.vanishT = 0; p.fade = 1;
  p.state = "hole"; p.mState = "peek"; p.mT = 0;          // 强制走 hole 转换（缩回）
  let t = 0, goneAt = -1, first = true;
  for (let i = 0; i < 200; i++) {
    p.update(dt, t); t += dt;
    if (first) { p.holeWait = 1.0; first = false; }        // 钉住洞内等待，避免它提前再探头干扰测量
    if (p.state === "hole" && p.fade <= 0.01 && goneAt < 0) goneAt = t;   // 缩回动画完成（隐身）
    if (goneAt >= 0) break;
  }
  return goneAt;
}

G.buildPreys();
if (!G.preys.length || G.preys[0].type !== "mouse") { console.error("没有生成老鼠"); process.exit(1); }

const peek3 = measurePeek(3);
ok(peek3 >= 0.34 && peek3 <= 0.42, "阶段③出洞冒头动画 ≈0.375s（再慢 50%）", peek3.toFixed(3) + "s");
const sink3 = measureSink(3);
ok(sink3 >= 0.34 && sink3 <= 0.42, "阶段③入洞缩回动画 ≈0.375s", sink3.toFixed(3) + "s");

const peek1 = measurePeek(1);
/* 检测点带 bob 相位抖动（±1 帧到 +4 帧），但与 0.375s 档位区间不重叠 */
ok(peek1 >= 0.20 && peek1 <= 0.27, "阶段①出洞动画 ≈0.225s（同步再慢 50%）", peek1.toFixed(3) + "s");
const sink1 = measureSink(1);
ok(sink1 >= 0.20 && sink1 <= 0.27, "阶段①入洞动画 ≈0.225s", sink1.toFixed(3) + "s");

/* 洞内等待：强制走 hole 转换，记录从转入 hole 到再探头的时间（不钉 holeWait） */
function measureWait(stage) {
  G.session.stage = stage;
  const p = G.preys[0];
  p.vanishT = 0; p.fade = 1;
  p.state = "hole"; p.mState = "peek"; p.mT = 0;
  let t = 0, wait = -1;
  for (let i = 0; i < 200; i++) {
    p.update(dt, t); t += dt;
    if (p.state === "peek" && wait < 0) { wait = t; break; }
  }
  return wait;
}

/* 探头停留时长：阶段③从转入 peek 到离开 peek ≈ 1.4s（原 0.85s，÷0.6 同幅降速） */
G.session.stage = 3;
const p3 = G.preys[0];
p3.vanishT = 0; p3.fade = 1;
p3.state = "hole"; p3.mState = "peek"; p3.mT = 0;
let t = 0, peekAt = -1, peekEnd = -1;
for (let i = 0; i < 300; i++) {
  p3.update(dt, t); t += dt;
  if (p3.state === "peek" && peekAt < 0) peekAt = t;
  if (peekAt >= 0 && p3.state !== "peek" && peekEnd < 0) { peekEnd = t - peekAt; break; }
}
ok(peekEnd >= 1.35 && peekEnd <= 1.47, "阶段③探头窗口拉长到 1.4s（原 0.85s）", peekEnd.toFixed(3) + "s");

const wait3 = measureWait(3);
ok(wait3 >= 0.74 && wait3 <= 1.18, "阶段③洞内等待 0.75–1.15s（2026-12-01 再 +0.3s）", wait3.toFixed(3) + "s");
const wait1 = measureWait(1);
ok(wait1 >= 0.84 && wait1 <= 1.28, "阶段①洞内等待 0.85–1.25s（同步 +0.3s）", wait1.toFixed(3) + "s");

/* 被拍中滑回洞里 → 再漏出（scared 路径）：等待 0.60–0.85s，不再秒探头（2026-12-01 再 +0.2s） */
const waitScared = (() => {
  G.session.stage = 3;
  const p = G.preys[0];
  p.vanishT = 0; p.fade = 1; p.scared = true;
  p.state = "hole"; p.mState = "peek"; p.mT = 0;
  let t = 0, w = -1;
  for (let i = 0; i < 200; i++) { p.update(dt, t); t += dt; if (p.state === "peek" && w < 0) { w = t; break; } }
  return w;
})();
ok(waitScared >= 0.59 && waitScared <= 0.88, "被拍回洞后再漏出等待 0.60–0.85s（scared 再 +0.2s）", waitScared.toFixed(3) + "s");

console.log(A.join("\n"));
const bad = A.filter(s => s.startsWith("❌"));
console.log(`\n${A.length - bad.length}/${A.length} passed`);
if (bad.length) process.exit(1);
