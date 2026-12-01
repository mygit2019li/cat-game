/* probe_tad_bounds.js — 蝌蚪上下边界贴实际屏幕（安全区）探针
   验：横屏 / 竖屏下 tadBounds 上沿贴 safe.top+6、下沿贴 H-safe.bottom-6，
       且明显比通用 G.bounds 的 ≥96px 顶边距更靠上；左右仍与通用一致。
   用法：node test/probe_tad_bounds.js */
const path = require("path");
const ROOT = path.join(__dirname, "..");
const A = [], ok = (c, m, e) => A.push((c ? "✅ " : "❌ ") + m + (e != null ? "  → " + e : ""));

function load(W, H, safe) {
  const G = {};
  G.platform = {
    S: 1, W, H,
    safe,
    storage: { get: () => null, set: () => {} }
  };
  G.bounds = () => ({ x: 20, y: 96, w: W - 40, h: H - 118 });
  require(path.join(ROOT, "js/config.js"))(G);
  return { b: G.bounds(), t: G.tadBounds() };
}

/* 横屏：灵动岛在右，顶部 safe.top≈4 */
const land = load(844, 390, { top: 4, bottom: 0, left: 0, right: 47 });
ok(land.t.y === 10, "横屏上沿贴 safe.top+6（不再固定 96）", "y=" + land.t.y);
ok(Math.abs(land.t.y + land.t.h - (390 - 6)) < 0.01, "横屏下沿贴屏幕底部", "bottom=" + (land.t.y + land.t.h).toFixed(1));
ok(land.t.x === land.b.x && land.t.w === land.b.w, "左右沿用通用边界", `x=${land.t.x}, w=${land.t.w}`);

/* 竖屏：状态栏 topped≈47、底部 Home 条≈34 */
const port = load(390, 844, { top: 47, bottom: 34, left: 0, right: 0 });
ok(port.t.y === 53, "竖屏上沿贴 safe.top+6", "y=" + port.t.y);
ok(Math.abs(port.t.y + port.t.h - (844 - 40)) < 0.01, "竖屏下沿贴 safe.bottom-6", "bottom=" + (port.t.y + port.t.h).toFixed(1));
ok(port.t.y < port.b.y, "竖屏蝌蚪活动区比通用区更靠上", `${port.t.y} < ${port.b.y}`);

/* 极端安全区不清零时也不该越出屏幕 */
const odd = load(844, 390, { top: 300, bottom: 300, left: 0, right: 0 });
ok(odd.t.y <= 390 * 0.25 && odd.t.y + odd.t.h <= 390 - 2, "脏安全区被夹在屏幕内", `y=${odd.t.y}, bottom=${(odd.t.y + odd.t.h).toFixed(1)}`);

console.log(A.join("\n"));
const bad = A.filter(s => s.startsWith("❌"));
console.log(`\n${A.length - bad.length}/${A.length} passed`);
if (bad.length) process.exit(1);
