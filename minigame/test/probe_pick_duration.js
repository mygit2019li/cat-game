/* probe_pick_duration.js — 二级玩法卡底部面板「时长」控件探针
   验：每个玩法二级菜单底部面板都有时长分段（1分/3分/5分/无限），
       与首页设置抽屉读写同一份 G.config（duration / infinite）；
       竖屏三行布局（速度+数量 / 时长整行 / 环境音）、横屏两行（速度+数量+时长 / 环境音）
       均无热区重叠、无运行时错误。附截图供人工核对。
   用法：NODE_PATH=/Users/lipeng/.workbuddy/binaries/node/workspace/node_modules node test/probe_pick_duration.js */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright-core");

const ROOT = path.resolve(__dirname, "..");
const MODS = ["./js/platform.js", "./js/config.js", "./js/rank.js", "./js/audio.js", "./js/draw.js",
  "./js/scenery.js", "./js/prey.js", "./js/ui.js", "./js/sharecard.js", "./js/ad.js", "./js/feedback.js", "./js/feeder.js", "./game.js"];
const modules = {};
for (const n of MODS) modules[n] = fs.readFileSync(path.join(ROOT, n), "utf8");

const findChrome = () => {
  for (const p of ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", process.env.CHROME_PATH || ""])
    if (p && fs.existsSync(p)) return p;
  throw new Error("no chrome found");
};
const A = [], ok = (c, m, e) => A.push((c ? "✅ " : "❌ ") + m + (e != null ? "  → " + e : ""));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/* 页面内执行的分段行定位：全按钮里找「同 y、同宽、x 连续、恰 4 个」的一行，
   多行命中时取按钮最宽的一行（时长整行 / 横屏时长列都比速度 3 段更宽） */
const FIND_ROW = () => {
  const G = window.G;
  const bs = G.ui.buttons.filter(b => b.cb);
  const byY = {};
  bs.forEach(b => { const k = Math.round(b.y) + "_" + Math.round(b.w * 10); (byY[k] = byY[k] || []).push(b); });
  let best = null;
  Object.keys(byY).forEach(k => {
    const row = byY[k];
    if (row.length !== 4) return;
    const ws = row.map(b => Math.round(b.w));
    const sameW = Math.max(...ws) - Math.min(...ws) <= 2;
    const xs = row.map(b => b.x).sort((a, b) => a - b);
    const gapOk = xs.slice(1).every((x, i) => Math.abs(x - xs[i] - row[0].w) <= 6);
    if (sameW && gapOk && (!best || row[0].w > best[0].w)) best = row.sort((a, b) => a.x - b.x);
  });
  return best;
};

(async () => {
  const browser = await chromium.launch({ executablePath: findChrome(), headless: true });

  /* 青蛙组（多卡 + 蝌蚪卡特殊列）横竖屏；激光组（单卡）竖屏。fish/mouse 没有二级卡页。 */
  for (const [name, vw, vh, group] of [
    ["frog-portrait", 390, 844, "frog"],
    ["frog-landscape", 844, 390, "frog"],
    ["laser-portrait", 390, 844, "laser"]
  ]) {
    const page = await browser.newPage({ viewport: { width: vw, height: vh } });
    const errs = [];
    page.on("pageerror", e => errs.push(e.message));
    await page.goto("file://" + path.join(ROOT, "test/harness.html"));
    await page.evaluate(s => { window.__sysInfo = s; }, {
      windowWidth: vw, windowHeight: vh, pixelRatio: 2,
      safeArea: { left: 0, top: 0, right: vw, bottom: vh }
    });
    await page.evaluate(m => Object.assign(window.__MODULES__, m), modules);
    await page.evaluate(() => window.require("./game.js"));
    await sleep(300);
    await page.evaluate(g => { const G = window.G; G.config.sound = false; G.openModePick(g); }, group);
    await sleep(400);
    /* 把分段行定位函数注入页面上下文（evaluate 的闭包变量带不过去） */
    await page.evaluate(src => { window.__findRow = eval("(" + src + ")"); }, FIND_ROW.toString());

    const rows = await page.evaluate(() => {
      const r = window.__findRow();
      return r ? { y: r[0].y, w: Math.round(r[0].w), x0: Math.round(r[0].x) } : null;
    });
    ok(!!rows, name + "：底部面板有 4 档时长分段（1分/3分/5分/无限）", JSON.stringify(rows));
    if (!rows) { await page.close(); continue; }

    /* 依次点「3分」「无限」「1分」，确认写入同一份 G.config */
    const clicked = await page.evaluate(() => {
      const G = window.G;
      const r = window.__findRow();
      r[1].cb();
      const s1 = { duration: G.config.duration, infinite: G.config.infinite };
      r[3].cb();
      const s2 = { duration: G.config.duration, infinite: G.config.infinite };
      r[0].cb();
      const s3 = { duration: G.config.duration, infinite: G.config.infinite };
      return { s1, s2, s3 };
    });
    ok(clicked.s1.duration === 180 && clicked.s1.infinite === false, name + "：点「3分」写入 duration=180", JSON.stringify(clicked.s1));
    ok(clicked.s2.infinite === true, name + "：点「无限」写入 infinite=true", JSON.stringify(clicked.s2));
    ok(clicked.s3.duration === 60 && clicked.s3.infinite === false, name + "：点「1分」写回 duration=60", JSON.stringify(clicked.s3));

    /* 时长行热区不得与面板其他按钮重叠 */
    const overlap = await page.evaluate(() => {
      const G = window.G;
      const r = window.__findRow();
      const set = new Set(r);
      const bs = G.ui.buttons.filter(b => b.cb && !set.has(b));
      const x0 = r[0].x, x3 = r[3].x + r[3].w, y0 = r[0].y, y1 = r[0].y + r[0].h;
      return bs.filter(b => b.x < x3 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0).length;
    });
    ok(overlap === 0, name + "：时长行热区与其他控件无重叠", String(overlap));
    ok(errs.length === 0, name + "：无页面异常", errs.join("; "));

    fs.mkdirSync(path.join(ROOT, "screenshots"), { recursive: true });
    await page.screenshot({ path: path.join(ROOT, "screenshots", "pick-duration-" + name + ".png") });
    await page.close();
  }

  await browser.close();
  console.log(A.join("\n"));
  const bad = A.filter(s => s.startsWith("❌"));
  console.log(bad.length ? `\n${bad.length} 项失败` : "\n✅ 全部通过");
  process.exit(bad.length ? 1 : 0);
})();
