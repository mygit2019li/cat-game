/* scenery.js — 四套布景（海底/花园/室内/暗室）+ 粒子特效系统 */
module.exports = function (G) {
  const rand = G.rand;
  G.scene = { type: null };
  G.gardenFlowers = [];   // 供蝴蝶降落的花（{x,y,color,nudgeT}）

  /* ================= 布景构建 ================= */
  G.buildScene = (type) => {
    const W = G.platform.W, H = G.platform.H;
    const S = { type, W, H, floorY: type === "mouse" ? H * 0.2 : H * 0.68, holes: [], holeOwners: [], holeHeat: [], dark: type === "laser" };
    G.scene = S;
    G.gardenFlowers = [];
    // 捕鼠可选背景：room（室内房间，默认）/ plaid（深色格纹地毯）
    S.mouseBg = type === "mouse" ? G.currentBg() : "default";
    if (type === "mouse" && S.mouseBg === "plaid") {
      // 整屏格纹地毯：格子边长随屏取，横竖屏都好铺
      S.plaid = { cell: Math.max(64, Math.round(Math.min(W, H) / 4.6)) };
    }

    // 只有 room（或激光暗室）才生成墙/窗/家具/地毯；plaid、swarm 是整屏铺满的纯地面背景
    const roomBg = type === "laser" || S.mouseBg === "room";
    if ((type === "mouse" || type === "laser") && roomBg) {
      // 窗户（光柱）：捕鼠模式地台全屏化后墙只剩顶部一条，窗户相应缩小
      const isMouse = type === "mouse";
      S.winW = Math.min(isMouse ? 84 : 118, W * (isMouse ? 0.2 : 0.3));
      S.winH = isMouse ? Math.max(34, Math.min(S.floorY - 44, S.winW * 0.9)) : S.winW * 1.25;
      S.winX = W * rand(0.52, 0.62); S.winY = Math.max(30, S.floorY * rand(0.10, 0.2));
      // 家具：台球桌布局要求四边干净可拦截，捕鼠模式不放家具
      const kinds = ["sofa", "shelf", "plant", "lamp"];
      S.furn = [];
      const n = isMouse ? 0 : Math.floor(rand(2, 3.99));
      for (let i = 0; i < n; i++) {
        const fx = rand(0.04, 0.9) * W;
        S.furn.push({ kind: kinds[Math.floor(rand(0, kinds.length))], x: fx, s: rand(0.85, 1.1) });
      }
      S.rugW = W * rand(0.36, 0.46);
      S.rugX = W * rand(0.1, 0.9) - S.rugW / 2;
    }
    if (type === "mouse" && S.mouseBg === "swarm") {
      // 群鼠乱窜地板：废弃粮仓俯视（L1 暖棕黑底 / L2 木地板 / L3 道具碎粮 / L4 顶光暗角）
      // 位置用 _groundSeed 固定（与 groundCache 同 key），重绘缓存时道具不跳
      S._groundSeed = S._groundSeed || Math.floor(rand(0, 1e9));
      S.swarmSpots = [];
      const nsp = Math.floor(rand(9, 13.99));
      for (let i = 0; i < nsp; i++) S.swarmSpots.push({
        x: rand(0, W), y: rand(0, H), rx: rand(60, 150), ry: rand(40, 110),
        rot: rand(0, Math.PI), a: rand(0.08, 0.2), lite: Math.random() < 0.3
      });
      // L3 道具：粮袋 2–3（四角偏内）+ 木箱 2（边沿），尺寸约鼠 2–3 倍
      S.swarmProps = [];
      const corners = [[0.1, 0.14], [0.9, 0.14], [0.12, 0.84], [0.88, 0.84]];
      for (let i = 0; i < 3; i++) {
        const c = corners[(i * 2 + 1) % 4];
        S.swarmProps.push({ kind: "sack", x: c[0] * W + rand(-0.04, 0.04) * W, y: c[1] * H + rand(-0.03, 0.03) * H, s: rand(0.9, 1.15), rot: rand(-0.3, 0.3) });
      }
      S.swarmProps.push({ kind: "crate", x: W * rand(0.3, 0.4), y: H * rand(0.1, 0.2), s: rand(0.95, 1.1), rot: rand(-0.1, 0.1) });
      S.swarmProps.push({ kind: "crate", x: W * rand(0.6, 0.72), y: H * rand(0.78, 0.88), s: rand(0.95, 1.1), rot: rand(-0.1, 0.1) });
      // L3 碎粮：30–50 个 2–4px 暖点，撒中下部
      S.swarmGrains = [];
      const ng = Math.floor(rand(34, 50.99));
      for (let i = 0; i < ng; i++) S.swarmGrains.push({
        x: rand(0.05, 0.95) * W, y: rand(0.35, 0.95) * H, r: rand(1.2, 2.4), a: rand(0.2, 0.5)
      });
      // L3 木屑条：10–16 条 8–18px 短弧线（沿横向板缝方向）
      S.swarmShavings = [];
      const nsh = Math.floor(rand(10, 16.99));
      for (let i = 0; i < nsh; i++) S.swarmShavings.push({
        x: rand(0.03, 0.97) * W, y: rand(0.08, 0.95) * H, len: rand(8, 18), a: rand(0.18, 0.3)
      });
    }
    if (type === "mouse" && S.mouseBg !== "swarm") {
      // 台球桌布局：四条边各 3 个洞（2 角洞 + 1 边中洞，共 8 个）+ 中场 2 个洞，共 10 个
      // 老鼠从任意洞出现、窜向任意洞，路线横穿台面，猫咪可点击拦截
      const b = G.bounds();
      const L = b.x + 0.07 * b.w, R = b.x + 0.93 * b.w;
      const T = b.y + 0.18 * b.h, B = b.y + 0.86 * b.h, M = b.y + 0.5 * b.h;
      const CX = b.x + 0.5 * b.w;
      const pts = [
        [L, T], [CX, T], [R, T],                        // 上边：左角/中/右角
        [L, M], [R, M],                                 // 左右边中点
        [L, B], [CX, B], [R, B],                        // 下边：左角/中/右角
        [b.x + 0.36 * b.w, M], [b.x + 0.64 * b.w, M]    // 中场两洞
      ];
      pts.forEach(pt => S.holes.push({
        x: pt[0] + rand(-0.012, 0.012) * b.w,
        y: pt[1] + rand(-0.015, 0.015) * b.h
      }));
      S.holeOwners = new Array(S.holes.length).fill(null);
      S.holeHeat = S.holes.map(() => []);
    }
    if (type === "butterfly") {
      // 前景大花：蝴蝶降落目标（5~7 朵，分布在下 1/3）
      const flowerColors = [
        { petal: "#f6a8c0", heart: "#ffd45e" },
        { petal: "#ffffff", heart: "#ffb02e" },
        { petal: "#ffd94d", heart: "#e88a2a" },
        { petal: "#c39be0", heart: "#ffd45e" }
      ];
      const n = Math.floor(rand(5, 7.99));
      for (let i = 0; i < n; i++) {
        const fx = (i + rand(0.15, 0.85)) / n;
        const c = flowerColors[Math.floor(rand(0, flowerColors.length))];
        const f = {
          x: W * fx, y: H * rand(0.64, 0.74), color: c,
          r: rand(13, 20), nudgeT: 0, swayPh: rand(0, Math.PI * 2)
        };
        S.flowers = S.flowers || []; S.flowers.push(f);
        G.gardenFlowers.push(f);
      }
      // 远景花带点缀
      S.backDots = [];
      for (let i = 0; i < 26; i++) S.backDots.push({
        x: rand(0, 1) * W, y: H * rand(0.6, 0.68), r: rand(2, 4.5),
        c: ["#f6a8c0", "#ffd94d", "#c39be0", "#ffffff"][Math.floor(rand(0, 4))]
      });
    }
    if (type === "fish") {
      // 海域主题装饰（珊瑚/荧光/浮冰/水草，由 G.seaThemeNow() 决定）
      const th = G.seaThemeNow();
      S.theme = th;
      // 沙床轮廓
      S.sandPts = [];
      const seg = 8;
      for (let i = 0; i <= seg; i++) S.sandPts.push(rand(6, 16));
      // 石头（泳池主题为开阔池水，不放石头/水草/底床装饰）
      S.stones = [];
      const pool = th.decor === "pool";
      const sn = pool ? 0 : Math.floor(rand(3, 5.99));
      for (let i = 0; i < sn; i++) {
        const w = rand(30, 88);
        S.stones.push({ x: rand(4, Math.max(W - w - 8, 8)), y: H - rand(10, 26) - 14, w, h: w * rand(0.55, 0.75), rot: rand(-8, 8) * Math.PI / 180, tone: rand(0, 1) });
      }
      // 水草（每丛 2~3 叶；水草森林主题加密加高）
      S.plants = [];
      const kelp = th.decor === "kelp";
      const pn = pool ? 0 : Math.floor(rand(kelp ? 7 : 4, kelp ? 10.99 : 6.99));
      for (let i = 0; i < pn; i++) {
        const blades = [];
        const bn = Math.floor(rand(kelp ? 3 : 2, kelp ? 5.99 : 3.99));
        for (let j = 0; j < bn; j++) blades.push({ w: rand(13, 24), h: rand(kelp ? 90 : 52, kelp ? 200 : 120), ph: rand(0, Math.PI * 2), f: rand(0.7, 1.3) });
        S.plants.push({ x: rand(3, Math.max(W - 44, 8)) + 20, y: H - rand(12, 30) - 16, blades, startle: 0 });
      }
      // 主题专属装饰
      S.decor = [];
      if (th.decor === "coral") {
        // 珊瑚丛：分枝剪影，粉/橙/紫三色
        const cols = ["#e86a8a", "#f2955c", "#b06fd0", "#e88a6a"];
        const cn = Math.floor(rand(3, 5.99));
        for (let i = 0; i < cn; i++) {
          S.decor.push({ kind: "coral", x: rand(6, W - 60), y: H - rand(8, 22), s: rand(0.7, 1.25), c: cols[Math.floor(rand(0, cols.length))] });
        }
      } else if (th.decor === "glow") {
        // 荧光珊瑚 + 发光泡泡口：深海发光点
        const cn = Math.floor(rand(4, 7.99));
        for (let i = 0; i < cn; i++) {
          S.decor.push({ kind: "glow", x: rand(10, W - 20), y: H * rand(0.45, 0.92), r: rand(7, 18), ph: rand(0, Math.PI * 2), c: ["#7fe7ff", "#57e0c8", "#9d8cff"][Math.floor(rand(0, 3))] });
        }
      } else if (th.decor === "ice") {
        // 浮冰：上层漂浮冰排 + 底部冰岩
        const cn = Math.floor(rand(3, 5.99));
        for (let i = 0; i < cn; i++) {
          const w2 = rand(70, 150);
          S.decor.push({ kind: "ice", x: rand(4, Math.max(W - w2 - 8, 8)), y: i % 2 ? H * rand(0.1, 0.22) : H - rand(6, 18), w: w2, h: w2 * rand(0.22, 0.34), drift: rand(-4, 4), ph: rand(0, Math.PI * 2) });
        }
      } else if (th.decor === "kelp") {
        // 沉木 + 贝壳：水草森林底床点缀
        const cn = Math.floor(rand(3, 5.99));
        for (let i = 0; i < cn; i++) {
          S.decor.push({
            kind: i % 2 ? "shell" : "wood",
            x: rand(8, W - 60), y: H - rand(6, 20),
            s: rand(0.7, 1.2), rot: rand(-20, 20) * Math.PI / 180
          });
        }
      }
      /* 小河戏鱼专属：卵石河床 / 苔藓 / 河石 / 岸边草丛 / 水下水草 / 浮叶 / 涟漪 / 碎金
         （数据一次性生成，静态部分由 drawCreekBed 画进离屏缓存） */
      if (th.decor === "pool") buildCreekData(S, W, H);
    }
    if (type === "pool") {
      /* 暗夜荧光：石板地小虫 / 枯叶地瓢虫 / 木地板兔子共用一套场景骨架，只是地面画法与萤尘色调不同。 */
      S.ffLadybug = G.config.ffMode === "ff-ladybug";
      S.ffRabbit = G.config.ffMode === "ff-rabbit";
      S._groundSeed = Math.floor(rand(0, 1e9));
      S.poolMix = false;
      S.poolTheme = 0;
      S.poolShift = null;
      S._lastShiftTime = -999;
      // 环境萤尘：微光点缓漂 + 呼吸发光，是暗场里的"夜气"
      S.dust = [];
      const nd = Math.round(G.clamp(Math.min(W, H) / 26, 16, 42));
      for (let i = 0; i < nd; i++) S.dust.push({
        x: rand(0, W), y: rand(0, H), r: rand(0.8, 2.2),
        ph: rand(0, Math.PI * 2), sp: rand(4, 12),
        a: rand(0.10, 0.30), br: rand(0.5, 1.4),
        c: S.ffRabbit ? "255,214,130" : (S.ffLadybug ? "255,196,120" : "214,255,172")
      });
    }
    if (type === "frog") {
      /* 夏夜荷塘：开局 3×2 共 6 片荷叶；第④阶段由 G.rebuildFrogPads(4) 换成连片密布的大小混排布景。 */
      G.rebuildFrogPads(1);
      // 芦苇剪影：贴左右两侧，弱对比不抢戏
      S.reeds = [];
      for (let i = 0; i < 7; i++) {
        const left = i % 2 === 0;
        S.reeds.push({
          x: left ? rand(2, W * 0.06) : rand(W * 0.94, W - 2),
          y: H * rand(0.42, 0.98), h: rand(70, 150), ph: rand(0, Math.PI * 2)
        });
      }
      // 水面微光：暖黄小光点慢漂
      S.pondDust = [];
      const nf = Math.round(G.clamp(Math.min(W, H) / 46, 8, 16));
      for (let i = 0; i < nf; i++) S.pondDust.push({
        x: rand(0, W), y: rand(0, H), r: rand(1.4, 2.8),
        ph: rand(0, Math.PI * 2), sp: rand(3, 8), amp: rand(5, 14),
        hue: Math.random() < 0.7 ? "214,255,170" : "255,238,170"
      });
      // 小浮萍：飘在水面的碎叶，填充空白但不抢戏
      S.duckweed = [];
      for (let i = 0; i < 9; i++) S.duckweed.push({
        x: rand(W * 0.04, W * 0.96), y: rand(H * 0.3, H * 0.95),
        r: rand(6, 13), n: Math.floor(rand(2, 4.99)), rot: rand(0, 6.28), ph: rand(0, 6.28)
      });
      // 远景水波条（横向缓移的高光带）
      S.glints = [];
      for (let i = 0; i < 16; i++) S.glints.push({
        x: rand(0, W), y: rand(0, H), w: rand(18, 64), a: rand(0.03, 0.08), sp: rand(3, 9), ph: rand(0, 6.28)
      });
    }
    if (type === "tadpole") {
      /* 白纸墨影：没有任何背景装饰。只留一层贴边渐暗，
         让「屏幕边界」可被看见（折返与漏击都发生在这里），中心保持纯白。 */
      S.tadBg = "paper";
      S.pads = []; S.dust = []; S.glints = [];
    }
  };

  G.plantsStartle = (x, y) => {
    if (G.scene.plants) G.scene.plants.forEach(p => {
      if (Math.hypot(p.x - x, (p.y - y) * 0.6) < 130) p.startle = 1;
    });
  };

  /* ================= 布景绘制 ================= */
  function drawRoomBody(ctx, t) {
    const S = G.scene, W = S.W, H = S.H, fy = S.floorY;
    // 墙（原型 .room-wall）
    let g = ctx.createLinearGradient(0, 0, 0, fy);
    g.addColorStop(0, "#554b40"); g.addColorStop(0.55, "#61564a"); g.addColorStop(1, "#6b5f51");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, fy);
    // 吊顶阴影
    g = ctx.createLinearGradient(0, 0, 0, 46);
    g.addColorStop(0, "rgba(0,0,0,.30)"); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, 46);
    // 墙纸细条纹
    ctx.fillStyle = "rgba(255,238,206,.035)";
    for (let i = 0; i < W; i += 26) ctx.fillRect(i, 0, 3, fy);
    // 墙角环境光遮蔽
    g = ctx.createLinearGradient(0, fy - 90, 0, fy);
    g.addColorStop(0, "rgba(30,20,10,0)"); g.addColorStop(1, "rgba(30,18,8,.28)");
    ctx.fillStyle = g; ctx.fillRect(0, fy - 90, W, 90);
    // 窗户
    const wW = S.winW, wH = S.winH, wx = S.winX, wy = S.winY;
    ctx.fillStyle = "#4a3624"; ctx.fillRect(wx - 4, wy - 4, wW + 8, wH + 8);
    const sky = ctx.createLinearGradient(wx, wy, wx, wy + wH);
    sky.addColorStop(0, "#a9b7a4"); sky.addColorStop(0.55, "#c1c7a4"); sky.addColorStop(1, "#d9cfa4");
    ctx.fillStyle = sky; ctx.fillRect(wx, wy, wW, wH);
    // 窗棂十字
    ctx.strokeStyle = "#4a3624"; ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(wx + wW / 2, wy); ctx.lineTo(wx + wW / 2, wy + wH);
    ctx.moveTo(wx, wy + wH * 0.46); ctx.lineTo(wx + wW, wy + wH * 0.46);
    ctx.stroke();
    // 玻璃反光
    g = ctx.createLinearGradient(wx, wy, wx + wW, wy + wH);
    g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.36, "rgba(255,255,255,.22)"); g.addColorStop(0.48, "rgba(255,255,255,.05)"); g.addColorStop(0.6, "rgba(255,255,255,0)");
    ctx.fillStyle = g; ctx.fillRect(wx, wy, wW, wH);
    // 窗台
    const sillG = ctx.createLinearGradient(0, wy + wH, 0, wy + wH + 11);
    sillG.addColorStop(0, "#6a5034"); sillG.addColorStop(1, "#523c26");
    ctx.fillStyle = sillG; ctx.fillRect(wx - 9, wy + wH, wW + 18, 11);
    // 光柱
    const lt = wy + wH - 14;
    g = ctx.createLinearGradient(wx - wW * 0.35, lt, wx + wW * 0.35, fy + 46);
    g.addColorStop(0, "rgba(255,238,196,.22)"); g.addColorStop(0.52, "rgba(255,238,196,.08)"); g.addColorStop(1, "rgba(255,238,196,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(wx - wW * 0.35, lt); ctx.lineTo(wx + wW * 1.35, lt);
    ctx.lineTo(wx + wW * 1.9, fy + 46); ctx.lineTo(wx - wW * 0.9, fy + 46);
    ctx.closePath(); ctx.fill();
    // 光柱浮尘
    ctx.fillStyle = "rgba(255,240,200,.6)";
    for (let i = 0; i < 7; i++) {
      const dx = wx + wW * (0.1 + 0.8 * ((i * 37) % 10) / 10);
      const dy = lt + ((t * 9 + i * 53) % (fy + 46 - lt));
      ctx.fillRect(dx, dy, 1.6, 1.6);
    }
    // 地板
    g = ctx.createLinearGradient(0, fy, 0, H);
    g.addColorStop(0, "#bd8a52"); g.addColorStop(0.55, "#a67a48"); g.addColorStop(1, "#8d5f36");
    ctx.fillStyle = g; ctx.fillRect(0, fy, W, H - fy);
    // 木纹肌理
    ctx.fillStyle = "rgba(110,62,26,.10)";
    for (let i = 0; i < W; i += 9) ctx.fillRect(i, fy, 2, H - fy);
    // 地板缝（透视板缝）
    ctx.strokeStyle = "rgba(80,48,22,.34)"; ctx.lineWidth = 3;
    for (let i = 1; i < 6; i++) {
      const yy = fy + (H - fy) * (i / 6) + 4 + i * 2;
      ctx.beginPath(); ctx.moveTo(-30, yy); ctx.lineTo(W + 30, yy); ctx.stroke();
    }
    // 地板远端变暗
    g = ctx.createRadialGradient(W / 2, fy, 0, W / 2, fy, Math.max(W, H - fy));
    g.addColorStop(0, "rgba(60,34,14,0)"); g.addColorStop(1, "rgba(60,34,14,.18)");
    ctx.fillStyle = g; ctx.fillRect(0, fy, W, H - fy);
    // 墙脚接触阴影
    g = ctx.createLinearGradient(0, fy, 0, fy + 30);
    g.addColorStop(0, "rgba(35,20,8,.32)"); g.addColorStop(1, "rgba(35,20,8,0)");
    ctx.fillStyle = g; ctx.fillRect(0, fy, W, 30);
    // 踢脚线
    const skirtG = ctx.createLinearGradient(0, fy - 12, 0, fy);
    skirtG.addColorStop(0, "#8a6a48"); skirtG.addColorStop(1, "#6d5134");
    ctx.fillStyle = skirtG; ctx.fillRect(0, fy - 12, W, 12);
    ctx.fillStyle = "rgba(255,240,210,.14)"; ctx.fillRect(0, fy - 12, W, 2);
    // 家具
    (S.furn || []).forEach(f => drawFurniture(ctx, f, fy));
    // 地毯（前排洞之下）
    if (!S.dark) {
      ctx.save(); ctx.translate(S.rugX + S.rugW / 2, fy + 100 + 27);
      const rugG = ctx.createRadialGradient(0, -10, 4, 0, 0, S.rugW / 2);
      rugG.addColorStop(0, "rgba(148,88,62,.55)"); rugG.addColorStop(0.58, "rgba(122,72,50,.48)"); rugG.addColorStop(1, "rgba(94,54,38,.45)");
      ctx.fillStyle = rugG; ctx.beginPath(); ctx.ellipse(0, 0, S.rugW / 2, 27, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(64,38,26,.4)"; ctx.lineWidth = 3; ctx.setLineDash([]);
      ctx.beginPath(); ctx.ellipse(0, 0, S.rugW / 2, 27, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "rgba(255,228,190,.16)"; ctx.lineWidth = 2; ctx.setLineDash([8, 7]);
      ctx.beginPath(); ctx.ellipse(0, 0, S.rugW / 2 * 0.74, 20, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]); ctx.restore();
    }
  }
  function drawFurniture(ctx, f, fy) {
    ctx.save(); ctx.translate(f.x, fy + 4); ctx.scale(f.s, f.s);
    if (f.kind === "sofa") {
      ctx.fillStyle = "rgba(30,18,8,.3)"; ctx.beginPath(); ctx.ellipse(60, 80, 52, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#4a3527";
      ctx.fillRect(8, 6, 104, 34); r(ctx, 8, 6, 104, 34, 10);
      ctx.fillStyle = "#543d2c"; r(ctx, 2, 30, 16, 34, 7); r(ctx, 102, 30, 16, 34, 7);
      ctx.fillStyle = "#42301f"; r(ctx, 14, 42, 92, 24, 6);
      ctx.fillStyle = "#5c4430"; r(ctx, 18, 30, 40, 16, 5); r(ctx, 62, 30, 40, 16, 5);
      ctx.fillStyle = "#2e2115"; ctx.fillRect(14, 66, 6, 10); ctx.fillRect(100, 66, 6, 10);
    } else if (f.kind === "shelf") {
      ctx.fillStyle = "rgba(30,18,8,.3)"; ctx.beginPath(); ctx.ellipse(42, 112, 36, 3.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#503a28"; r(ctx, 6, 4, 72, 106, 3);
      ctx.fillStyle = "#3a2a1c";
      for (let i = 0; i < 4; i++) ctx.fillRect(12, 22 + i * 24, 60, 3);
      ctx.fillStyle = ["#a0522d", "#8b6b3f", "#6b8e6b", "#a08a5a"][Math.floor(f.x) % 4];
      ctx.fillRect(18, 12, 12, 10); ctx.fillRect(44, 60, 14, 14); ctx.fillRect(20, 84, 10, 12);
    } else if (f.kind === "plant") {
      ctx.fillStyle = "rgba(30,18,8,.3)"; ctx.beginPath(); ctx.ellipse(32, 96, 24, 3.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#7a4a34"; ctx.beginPath(); ctx.moveTo(18, 68); ctx.lineTo(46, 68); ctx.lineTo(42, 94); ctx.lineTo(22, 94); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#8a563c"; ctx.fillRect(16, 64, 32, 6);
      const leaves = ["#3f5a3a", "#48684a", "#3a5236", "#436044", "#4e704e"];
      leaves.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        if (i === 0) ctx.moveTo(32, 64); ctx.quadraticCurveTo(20, 44, 26, 24); ctx.quadraticCurveTo(30, 42, 32, 64);
        if (i === 1) { ctx.moveTo(32, 64); ctx.quadraticCurveTo(44, 42, 40, 20); ctx.quadraticCurveTo(34, 42, 32, 64); }
        if (i === 2) { ctx.moveTo(32, 64); ctx.quadraticCurveTo(14, 52, 10, 36); ctx.quadraticCurveTo(24, 46, 32, 64); }
        if (i === 3) { ctx.moveTo(32, 64); ctx.quadraticCurveTo(50, 54, 56, 40); ctx.quadraticCurveTo(42, 48, 32, 64); }
        if (i === 4) { ctx.moveTo(32, 64); ctx.quadraticCurveTo(28, 36, 32, 14); ctx.quadraticCurveTo(36, 38, 32, 64); }
        ctx.fill();
      });
    } else {
      ctx.fillStyle = "rgba(30,18,8,.3)"; ctx.beginPath(); ctx.ellipse(28, 130, 20, 3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#3a2a1c"; ctx.fillRect(25, 34, 6, 90); ctx.fillRect(12, 122, 32, 6);
      ctx.fillStyle = "rgba(255,220,150,.22)"; ctx.beginPath(); ctx.ellipse(28, 42, 15, 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#5c4328"; ctx.beginPath(); ctx.moveTo(12, 34); ctx.lineTo(44, 34); ctx.lineTo(38, 8); ctx.lineTo(18, 8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#4a3520"; ctx.fillRect(16, 32, 24, 4);
    }
    ctx.restore();
  }
  function r(ctx, x, y, w2, h2, rad) {   // 圆角矩形填充（沿用当前 fillStyle）
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w2, y, x + w2, y + h2, rad); ctx.arcTo(x + w2, y + h2, x, y + h2, rad);
    ctx.arcTo(x, y + h2, x, y, rad); ctx.arcTo(x, y, x + w2, y, rad);
    ctx.closePath(); ctx.fill();
  }
  G.rr = r;

  function drawSea(ctx, t) {
    const S = G.scene, W = S.W, H = S.H;
    const th = S.theme || G.seaThemeNow();
    // 小河戏鱼：整屏溪流布景（青绿透水 + 卵石河床 + 岸边草石 + 水面涟漪 + 碎金）
    if (th.decor === "pool") { drawCreekSea(ctx, t); return; }
    // 背景：主题渐变（珊瑚海=原型色，深海/冰海/水草各自换色系）
    const g = ctx.createRadialGradient(W / 2, 0, 0, W / 2, 0, Math.max(W, H) * 1.1);
    g.addColorStop(0, th.bg[0]); g.addColorStop(0.52, th.bg[1]); g.addColorStop(1, th.bg[2]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // 光柱（深海调暗、冰海偏冷白）
    const rayA = th.key === "abyss" ? 0.05 : th.key === "ice" ? 0.13 : 0.10;
    const rayC = th.key === "ice" ? "220,240,255" : "180,240,255";
    for (let i = 0; i < 3; i++) {
      const lx = W * (0.18 + i * 0.3) + Math.sin(t * 0.3 + i) * 14;
      const lg = ctx.createLinearGradient(lx, 0, lx + 60, H);
      lg.addColorStop(0, "rgba(" + rayC + "," + rayA + ")"); lg.addColorStop(1, "rgba(" + rayC + ",0)");
      ctx.fillStyle = lg;
      ctx.beginPath(); ctx.moveTo(lx, 0); ctx.lineTo(lx + 56, 0); ctx.lineTo(lx + 130, H); ctx.lineTo(lx + 30, H); ctx.closePath(); ctx.fill();
    }
    // 鱼群巡游：鱼团底一圈很淡的"饵球"微光（画在鱼层之下）。
    // 2026-11-30 鱼改成真鱼后，原来 ≥130px/.30 的大白晕会把鱼身洗成一片白，这里压淡收小。
    if (th.decor === "school") {
      const fish = (G.preys || []).filter(q => q.type === "fish" && q.vx != null);
      if (fish.length) {
        let cx = 0, cy = 0;
        fish.forEach(f => { cx += f.x; cy += f.y; });
        cx /= fish.length; cy /= fish.length;
        let r = 0;
        fish.forEach(f => { r = Math.max(r, Math.hypot(f.x - cx, f.y - cy)); });
        const rr = Math.max(r * 1.5, 96);
        const gg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rr);
        gg.addColorStop(0, "rgba(228,246,255,.13)");
        gg.addColorStop(0.55, "rgba(190,232,255,.05)");
        gg.addColorStop(1, "rgba(190,232,255,0)");
        ctx.fillStyle = gg;
        ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.fill();
      }
    }
    // 沙床
    ctx.fillStyle = th.sand;
    ctx.beginPath(); ctx.moveTo(0, H - 14 + S.sandPts[0]);
    const seg = S.sandPts.length - 1, stepX = W / seg;
    for (let i = 1; i <= seg; i++) ctx.quadraticCurveTo(stepX * (i - 0.5), H - 14 + (S.sandPts[i - 1] + S.sandPts[i]) / 2 - 4, stepX * i, H - 14 + S.sandPts[i]);
    ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.12)";
    ctx.beginPath(); ctx.moveTo(0, H - 17 + S.sandPts[0]);
    for (let i = 1; i <= seg; i++) ctx.quadraticCurveTo(stepX * (i - 0.5), H - 17 + (S.sandPts[i - 1] + S.sandPts[i]) / 2 - 4, stepX * i, H - 17 + S.sandPts[i]);
    ctx.lineTo(W, H - 30); ctx.lineTo(0, H - 30); ctx.closePath(); ctx.fill();
    // 石头（冰海偏白、深海偏暗）
    S.stones.forEach(s => {
      ctx.save(); ctx.translate(s.x + s.w / 2, s.y + s.h / 2); ctx.rotate(s.rot);
      ctx.fillStyle = th.key === "ice" ? (s.tone > 0.5 ? "#cfe2ec" : "#b8d2e0")
        : th.key === "abyss" ? (s.tone > 0.5 ? "#1c3446" : "#24425a")
        : (s.tone > 0.5 ? "#3f5c55" : "#4a6b60");
      ctx.beginPath(); ctx.ellipse(0, 0, s.w / 2, s.h / 2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.08)";
      ctx.beginPath(); ctx.ellipse(-s.w * 0.12, -s.h * 0.18, s.w * 0.3, s.h * 0.24, -0.3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    });
    // 主题装饰：珊瑚丛 / 荧光点 / 浮冰
    (S.decor || []).forEach(d => {
      if (d.kind === "coral") {
        // 分枝珊瑚：主干 + 3~4 根分枝
        ctx.save(); ctx.translate(d.x, d.y); ctx.scale(d.s, d.s);
        ctx.fillStyle = d.c; ctx.strokeStyle = d.c; ctx.lineWidth = 7; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -46); ctx.stroke();
        [[-16, -60], [14, -66], [-10, -84], [12, -90]].forEach(pt => {
          ctx.beginPath(); ctx.moveTo(0, -30); ctx.quadraticCurveTo(pt[0] * 0.5, pt[1] * 0.8, pt[0], pt[1]); ctx.stroke();
        });
        ctx.restore();
      } else if (d.kind === "glow") {
        // 荧光球：呼吸发光（深海）
        const a = 0.35 + 0.3 * Math.sin(t * 1.4 + d.ph);
        const rg = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, d.r * 2.2);
        rg.addColorStop(0, d.c); rg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = a; ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(d.x, d.y, d.r * 2.2, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = Math.min(1, a + 0.35); ctx.fillStyle = d.c;
        ctx.beginPath(); ctx.arc(d.x, d.y, d.r * 0.55, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      } else if (d.kind === "ice") {
        // 浮冰排：缓慢漂移 + 白蓝渐变
        const dx = Math.sin(t * 0.35 + d.ph) * 6 + d.drift * t * 0.15;
        ctx.save(); ctx.translate(d.x + dx, d.y);
        const ig = ctx.createLinearGradient(0, -d.h / 2, 0, d.h / 2);
        ig.addColorStop(0, "rgba(240,250,255,.95)"); ig.addColorStop(1, "rgba(170,205,225,.85)");
        ctx.fillStyle = ig;
        G.rr(ctx, -d.w / 2, -d.h / 2, d.w, d.h, d.h * 0.42); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,.5)";
        G.rr(ctx, -d.w * 0.32, -d.h * 0.34, d.w * 0.5, d.h * 0.3, d.h * 0.15); ctx.fill();
        ctx.restore();
      } else if (d.kind === "wood") {
        // 沉木：斜卧的深褐圆木
        ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.rot); ctx.scale(d.s, d.s);
        const wg = ctx.createLinearGradient(0, -10, 0, 12);
        wg.addColorStop(0, "#6b4a2e"); wg.addColorStop(1, "#4a3018");
        ctx.fillStyle = wg;
        G.rr(ctx, -40, -9, 80, 18, 9); ctx.fill();
        ctx.fillStyle = "rgba(255,220,180,.14)";
        G.rr(ctx, -32, -6, 50, 5, 3); ctx.fill();
        ctx.restore();
      } else if (d.kind === "shell") {
        // 贝壳：扇形双色
        ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.rot); ctx.scale(d.s, d.s);
        ctx.fillStyle = "#e8d5b8";
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 14, Math.PI, 0); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "rgba(180,120,80,.35)";
        for (let k = -2; k <= 2; k++) {
          ctx.beginPath(); ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(Math.PI + (k + 2.5) / 5 * Math.PI) * 14, Math.sin(Math.PI + (k + 2.5) / 5 * Math.PI) * 14);
          ctx.lineWidth = 1.4; ctx.strokeStyle = "rgba(180,120,80,.35)"; ctx.stroke();
        }
        ctx.restore();
      }
    });
    // 水草（受惊加剧摇摆；水草森林更绿更深）
    const cols = th.key === "kelp" ? ["#2f8f5e", "#276f4c", "#1d5a3e", "#38a56c"]
      : th.key === "abyss" ? ["#123c4e", "#0f3242", "#0c2a3a", "#16485c"]
      : th.key === "ice" ? ["#6f9fb8", "#5d8aa4", "#4e778f", "#7fb0c8"]
      : ["#1c6157", "#154b46", "#0f3c3e", "#1f7160"];
    S.plants.forEach((p, pi) => {
      if (p.startle > 0) p.startle = Math.max(0, p.startle - (G.lastDt || 0.016));   // dt 缩放：高刷屏衰减不加速
      p.blades.forEach((b, bi) => {
        const sway = Math.sin(t * 1.6 * b.f + b.ph) * (0.16 + p.startle * 0.4);
        ctx.fillStyle = cols[(pi + bi) % cols.length];
        ctx.save(); ctx.translate(p.x + bi * 6, p.y);
        ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(b.w * sway * b.h * 0.012, -b.h * 0.55, b.w * sway * b.h * 0.02, -b.h);
        ctx.quadraticCurveTo(b.w * 0.9 + b.w * sway * b.h * 0.02, -b.h * 0.5, b.w * 0.55, 0);
        ctx.closePath(); ctx.fill(); ctx.restore();
      });
    });
  }

  /* ============ 小河戏鱼布景（对齐参考图：俯视浅溪，玩家是猫，画面只留水景） ============
     构图取自参考图：青绿透水 + 卵石河床 + 苔藓块 + 岸边河石与亮黄绿草丛 + 水下水草 +
     水面一圈圈涟漪 + 漂浮黄叶 + 阳光碎金。
     性能：河床/石头/水草/岸边草全是静态 → 一次性画进离屏缓存（drawCreekBed），
     每帧只 drawImage 一次；动态部分只有焦散光网（~1/24s 重绘一次，走 poolCausticsCache）、
     4 组环境涟漪、6 片浮叶、十几颗碎金，都是描边/小填充，多鱼同屏也不掉帧。 */
  const vhash = (i, j, k) => {                    // 确定性格点杂湊（焦散网顶点漂移相位）
    const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };

  /* ---------- 布景数据（一次生成，缓存层与动态层共用） ---------- */
  function buildCreekData(S, W, H) {
    const cl = G.clamp;
    const C = S.creek = {};
    C.seed = Math.floor(rand(0, 1e9));
    // 焦散光网：格子比泳池大一号（浅水的光网本来就散）、线更淡
    S.poolNet = { cs: Math.round(cl(Math.min(W, H) / 3.4, 96, 230)) };
    function makeBlades(a, b) {
      const arr = [], n = Math.round(rand(a, b));
      for (let i = 0; i < n; i++) arr.push({
        len: rand(0.45, 1), w: rand(2.6, 5.4), lean: rand(-0.85, 0.85),
        tone: Math.floor(rand(0, 4)), ph: rand(0, Math.PI * 2)
      });
      return arr;
    }
    // ---- 卵石：数量跟屏幕面积走（小石铺满 + 少量大卵石），明暗差异要够才看得出"石头" ----
    C.pebbles = [];
    const np = Math.round(cl(W * H / 1500, 220, 460));
    const tones = ["#9da783", "#909a76", "#aab28c", "#828d6a", "#b2b895", "#78835f", "#bcc09e", "#96a078"];
    for (let i = 0; i < np; i++) {
      const big = Math.random() < 0.045;
      const rx = big ? rand(7, 13) : rand(2.2, 6.6);
      C.pebbles.push({
        x: rand(-10, W + 10), y: rand(-10, H + 10),
        rx, ry: rx * rand(0.58, 0.92), rot: rand(0, Math.PI),
        c: tones[Math.floor(rand(0, tones.length))], a: rand(0.42, 0.78)
      });
    }
    // ---- 细砂砾：铺一层 2~3px 的碎粒（近距离看才有的颗粒感）----
    C.grits = [];
    const ng = Math.round(cl(W * H / 900, 260, 620));
    for (let i = 0; i < ng; i++) C.grits.push({
      x: rand(0, W), y: rand(0, H), r: rand(0.8, 2.1),
      c: Math.random() < 0.55 ? "rgba(214,212,180,.55)" : "rgba(52,62,40,.40)"
    });
    // ---- 苔藓/藻斑：卵石缝里的绿 ----
    C.moss = [];
    for (let i = 0; i < 16; i++) C.moss.push({
      x: rand(0, W), y: rand(0, H), rx: rand(26, 96), ry: rand(16, 56),
      rot: rand(0, Math.PI), a: rand(0.16, 0.36),
      c: ["#3f7a34", "#4c8c3c", "#356b2e", "#5a9a44"][Math.floor(rand(0, 4))]
    });
    // ---- 河石：贴边的大石头（上/下/左/右），中间只放两颗沉的 ----
    C.rocks = [];
    for (let i = 0; i < 9; i++) {
      const edge = i < 7;
      let x, y;
      if (edge) {
        const side = i % 4;
        if (side === 0) { x = rand(W * 0.03, W * 0.30); y = rand(-16, H * 0.08); }        // 上
        else if (side === 1) { x = rand(W * 0.70, W * 0.99); y = rand(-12, H * 0.12); }    // 右上
        else if (side === 2) { x = rand(W * 0.02, W * 0.22); y = rand(H * 0.84, H + 14); } // 左下
        else { x = rand(W * 0.76, W * 0.99); y = rand(H * 0.80, H + 14); }                 // 右下
      } else { x = rand(W * 0.26, W * 0.74); y = rand(H * 0.34, H * 0.80); }
      const rx = edge ? rand(32, 70) : rand(18, 30);
      C.rocks.push({
        x, y, rx, ry: rx * rand(0.62, 0.86), rot: rand(-0.5, 0.5),
        tone: rand(0, 1), moss: Math.random() < 0.8, depth: edge ? 0 : 1
      });
    }
    C.rocks.sort((a, b) => a.depth - b.depth);      // 岸石先画、水中石后画
    // ---- 岸边草丛：顶边一横排 + 下缘一排（前景框景，构图同参考图）----
    C.grass = [];
    const gTop = 8;
    for (let i = 0; i < gTop; i++) {
      const x = (i + rand(0.1, 0.9)) / gTop * W;
      C.grass.push({ x, y: rand(2, H * 0.035), h: rand(38, 76), lean: rand(-0.5, 0.5), blades: makeBlades(8, 13) });
    }
    [[0.02, 1.02], [0.10, 0.99], [0.30, 1.03], [0.52, 1.02], [0.73, 1.01], [0.88, 1.03], [0.97, 0.99]].forEach(pt => {
      C.grass.push({ x: W * pt[0], y: H * pt[1], h: rand(56, 118), lean: rand(-0.8, 0.8), blades: makeBlades(8, 13) });
    });
    // ---- 水下水草：贴底/贴边的小丛（参考图左下那株、右边那丛）----
    C.weeds = [];
    for (let i = 0; i < 12; i++) {
      C.weeds.push({
        x: rand(0, W), y: rand(H * 0.58, H + 10),
        s: rand(0.7, 1.3), blades: makeBlades(4, 8), ph: rand(0, Math.PI * 2)
      });
    }
    // ---- 浮叶：水面上缓缓漂的几片黄叶 ----
    C.leaves = [];
    for (let i = 0; i < 6; i++) C.leaves.push({
      x0: rand(0, 1), y0: rand(0.1, 0.92), r: rand(5, 9),
      rot: rand(0, Math.PI * 2), spin: rand(-0.35, 0.35),
      drift: rand(0.006, 0.018) * (Math.random() < 0.5 ? -1 : 1),
      ph: rand(0, Math.PI * 2), c: ["#b9c46a", "#d0cf72", "#a8b95e"][Math.floor(rand(0, 3))]
    });
    // ---- 水面涟漪：少量几组同心圆（鱼身边的涟漪由 prey 单独画，这里只补氛围）----
    C.ripples = [];
    for (let i = 0; i < 3; i++) C.ripples.push({
      x: rand(0.10, 0.90), y: rand(0.16, 0.90), R: rand(28, 66),
      dur: rand(2.8, 4.8), ph: rand(0, 1)
    });
    /* 光斑：几团落在河床上的阳光（缓漂 + 呼吸）。浅水戏水的"亮"主要靠它，
       比整屏网格状的焦散线更像真实水面（那些线只在缓存层留一点点） */
    C.sun = [];
    for (let i = 0; i < 5; i++) C.sun.push({
      x: rand(0.08, 0.92), y: rand(0.06, 0.88), r: rand(0.16, 0.34),
      a: rand(0.13, 0.22), sp: rand(0.10, 0.26), ph: rand(0, Math.PI * 2), amp: rand(10, 26)
    });
    // ---- 阳光碎金（水面反光点）----
    C.glints = [];
    for (let i = 0; i < 15; i++) C.glints.push({
      x: rand(0.02, 0.98), y: rand(0.03, 0.95), r: rand(2.0, 6.0),
      ph: rand(0, Math.PI * 2), f: rand(0.5, 1.6)
    });
  }

  /* ---------- 河床静态层（离屏缓存，仅尺寸/布景变化时重绘） ---------- */
  const creekBedCache = { cv: null, ctx: null, key: "" };
  function drawCreekBed(S, W, H) {
    const C = S.creek;
    const dpr = Math.min(G.platform.dpr || 2, 1.75);       // 柔和纹理，1.75 倍足够，省一半显存
    const key = Math.round(W) + "x" + Math.round(H) + "#" + C.seed;
    if (!creekBedCache.cv) {
      const mk = (typeof wx !== "undefined" && wx.createCanvas) ? () => wx.createCanvas() : () => document.createElement("canvas");
      creekBedCache.cv = mk();
      creekBedCache.ctx = creekBedCache.cv.getContext("2d");
    }
    if (creekBedCache.key === key) return creekBedCache.cv;
    creekBedCache.key = key;
    const cv = creekBedCache.cv, c2 = creekBedCache.ctx;
    cv.width = Math.ceil(W * dpr); cv.height = Math.ceil(H * dpr);
    c2.setTransform(1, 0, 0, 1, 0, 0);
    c2.clearRect(0, 0, cv.width, cv.height);
    c2.scale(dpr, dpr);

    // 1) 砂砾底：浅橄榄灰（透过水看下去的色，深色底让卵石的亮面跳出来）
    let g = c2.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#8b9a70");
    g.addColorStop(0.42, "#77855e");
    g.addColorStop(0.78, "#647253");
    g.addColorStop(1, "#53614a");
    c2.fillStyle = g; c2.fillRect(0, 0, W, H);
    // 2) 苔藓/水深斑（软边大块，给河床起伏）
    C.moss.forEach(m => {
      c2.save(); c2.translate(m.x, m.y); c2.rotate(m.rot);
      const rg = c2.createRadialGradient(0, 0, 0, 0, 0, Math.max(m.rx, m.ry));
      rg.addColorStop(0, m.c); rg.addColorStop(1, "rgba(74,122,62,0)");
      c2.globalAlpha = m.a; c2.fillStyle = rg;
      c2.beginPath(); c2.ellipse(0, 0, m.rx, m.ry, 0, 0, Math.PI * 2); c2.fill();
      c2.restore();
    });
    // 3) 卵石：投影 → 石体 → 上侧受光 → 细边（四道工序才看得出体积）
    C.pebbles.forEach(pb => {
      c2.save(); c2.translate(pb.x, pb.y); c2.rotate(pb.rot);
      // 缝隙投影
      c2.globalAlpha = pb.a * 0.5;
      c2.fillStyle = "rgba(34,42,26,.85)";
      c2.beginPath(); c2.ellipse(1.4, 2.0, pb.rx * 1.04, pb.ry * 1.04, 0, 0, Math.PI * 2); c2.fill();
      // 石体
      c2.globalAlpha = pb.a;
      c2.fillStyle = pb.c;
      c2.beginPath(); c2.ellipse(0, 0, pb.rx, pb.ry, 0, 0, Math.PI * 2); c2.fill();
      // 上侧受光（光从左上来）
      c2.globalAlpha = pb.a * 0.26;
      c2.fillStyle = "rgba(255,255,236,.9)";
      c2.beginPath(); c2.ellipse(-pb.rx * 0.16, -pb.ry * 0.34, pb.rx * 0.56, pb.ry * 0.30, 0, 0, Math.PI * 2); c2.fill();
      // 下缘暗边
      c2.globalAlpha = pb.a * 0.38;
      c2.strokeStyle = "rgba(42,50,32,.9)"; c2.lineWidth = Math.max(0.6, pb.rx * 0.10);
      c2.beginPath(); c2.ellipse(0, 0, pb.rx * 0.96, pb.ry * 0.96, 0, 0.15, Math.PI - 0.15); c2.stroke();
      c2.restore();
    });
    // 4) 细砂砾（颗粒感）
    c2.save();
    C.grits.forEach(gt => {
      c2.fillStyle = gt.c;
      c2.beginPath(); c2.arc(gt.x, gt.y, gt.r, 0, Math.PI * 2); c2.fill();
    });
    c2.restore();
    // 5) 水下水草（细叶丛，压在卵石之上、岸石之下）
    const weedCols = ["#3f6b34", "#4a7a3a", "#35602e", "#548a42"];
    C.weeds.forEach(wd => {
      c2.save(); c2.translate(wd.x, wd.y); c2.scale(wd.s, wd.s);
      wd.blades.forEach(bl => {
        c2.globalAlpha = 0.86;
        c2.fillStyle = weedCols[bl.tone];
        const h = 26 + bl.len * 54, tipX = bl.lean * h * 0.34;
        c2.beginPath();
        c2.moveTo(-bl.w * 0.5, 0);
        c2.quadraticCurveTo(bl.lean * h * 0.12, -h * 0.6, tipX, -h);
        c2.quadraticCurveTo(bl.lean * h * 0.20 + bl.w * 0.2, -h * 0.5, bl.w * 0.5, 0);
        c2.closePath(); c2.fill();
      });
      c2.restore();
    });
    // 6) 河石：不规则轮廓（10 个半径抖动的顶点连成平滑闭合曲线）+ 顶光/底暗 + 苔藓
    C.rocks.forEach(rk => {
      c2.save(); c2.translate(rk.x, rk.y); c2.rotate(rk.rot);
      const base = rk.tone > 0.55 ? "#8f9488" : "#7b8179";
      const mid = rk.tone > 0.55 ? "#a6a99c" : "#8f938c";
      const N = 10, pts = [];
      for (let i = 0; i < N; i++) {
        const a = i / N * Math.PI * 2;
        const jit = 1 + (vhash(i, Math.round(rk.x), 3) - 0.5) * 0.26;
        pts.push([Math.cos(a) * rk.rx * jit, Math.sin(a) * rk.ry * jit]);
      }
      const rockPath = (k) => {                    // k：整体缩放（画高光时略收一点）
        c2.beginPath();
        for (let i = 0; i <= N; i++) {
          const p0 = pts[i % N], p1 = pts[(i + 1) % N];
          const mx = (p0[0] + p1[0]) / 2 * (k || 1), my = (p0[1] + p1[1]) / 2 * (k || 1);
          if (i === 0) c2.moveTo(mx, my);
          else c2.quadraticCurveTo(p0[0] * (k || 1), p0[1] * (k || 1), mx, my);
        }
        c2.closePath();
      };
      if (rk.depth) c2.globalAlpha = 0.96;                 // 水中石
      // 投影（朝右下）
      c2.fillStyle = "rgba(24,36,26,.32)";
      c2.beginPath(); c2.ellipse(5, rk.ry * 0.44, rk.rx * 1.00, rk.ry * 0.80, 0, 0, Math.PI * 2); c2.fill();
      // 石体
      c2.fillStyle = base; rockPath(); c2.fill();
      // 顶面受光（裁进石头里，只亮上半个面）
      c2.save(); rockPath(); c2.clip();
      const sg = c2.createLinearGradient(0, -rk.ry, 0, rk.ry);
      sg.addColorStop(0, "rgba(250,253,236,.62)");
      sg.addColorStop(0.38, "rgba(250,253,236,.16)");
      sg.addColorStop(0.72, "rgba(120,130,112,0)");
      sg.addColorStop(1, "rgba(16,30,20,.42)");
      c2.fillStyle = sg; c2.fillRect(-rk.rx, -rk.ry, rk.rx * 2, rk.ry * 2);
      c2.fillStyle = mid;
      c2.beginPath(); c2.ellipse(-rk.rx * 0.10, -rk.ry * 0.30, rk.rx * 0.62, rk.ry * 0.46, 0, 0, Math.PI * 2); c2.fill();
      // 苔藓：贴着上缘长的一片（不是整齐的"帽子"，而是几个散开的小团）
      if (rk.moss) {
        for (let i = 0; i < 4; i++) {
          const h1 = vhash(i, Math.round(rk.x), 7), h2 = vhash(i, Math.round(rk.y), 11);
          c2.fillStyle = i % 2 ? "rgba(80,134,50,.66)" : "rgba(120,170,66,.52)";
          c2.beginPath();
          c2.ellipse((h1 - 0.5) * rk.rx * 1.1, -rk.ry * (0.42 + h2 * 0.28),
            rk.rx * (0.16 + h1 * 0.20), rk.ry * (0.14 + h2 * 0.12), 0, 0, Math.PI * 2);
          c2.fill();
        }
      }
      c2.restore();
      // 外缘细描（水下的石头边缘会有一道暗）
      rockPath();
      c2.strokeStyle = "rgba(40,54,38,.30)"; c2.lineWidth = 1.2; c2.stroke();
      c2.restore();
    });
    // 7) 岸边湿土带：上下各压一条深色，把画面"框"进水岸里
    g = c2.createLinearGradient(0, 0, 0, H * 0.09);
    g.addColorStop(0, "rgba(26,34,20,.66)"); g.addColorStop(1, "rgba(26,34,20,0)");
    c2.fillStyle = g; c2.fillRect(0, 0, W, H * 0.09);
    g = c2.createLinearGradient(0, H, 0, H * 0.90);
    g.addColorStop(0, "rgba(20,28,18,.60)"); g.addColorStop(1, "rgba(20,28,18,0)");
    c2.fillStyle = g; c2.fillRect(0, H * 0.90, W, H * 0.10);
    // 9) 远景压色：越靠上越"隔着一层水"，越靠下越暗（深度感，别压太重否则整屏发灰）
    g = c2.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "rgba(46,136,98,.24)");
    g.addColorStop(0.34, "rgba(46,136,98,.12)");
    g.addColorStop(0.70, "rgba(18,84,58,.14)");
    g.addColorStop(1, "rgba(10,54,38,.28)");
    c2.fillStyle = g; c2.fillRect(0, 0, W, H);
    // 8) 岸边草丛：亮黄绿长叶（参考图最亮的一层绿，压在最上面）
    const grassCols = ["#94c856", "#aede63", "#74a642", "#cbe184"];
    C.grass.forEach(cl2 => {
      c2.save(); c2.translate(cl2.x, cl2.y);
      cl2.blades.forEach(bl => {
        const h = cl2.h * bl.len, tipX = cl2.lean * h * 0.5 + bl.lean * h * 0.42;
        c2.globalAlpha = 0.96;
        c2.fillStyle = grassCols[bl.tone];
        c2.beginPath();
        c2.moveTo(-bl.w * 0.5, 4);
        c2.quadraticCurveTo(tipX * 0.18, -h * 0.62, tipX, -h);
        c2.quadraticCurveTo(tipX * 0.30 + bl.w * 0.5, -h * 0.55, bl.w * 0.5, 4);
        c2.closePath(); c2.fill();
      });
      c2.restore();
    });
    return cv;
  }

  /* ---------- 每帧：水体 + 河床 + 涟漪 + 浮叶 + 碎金 ---------- */
  function drawCreekSea(ctx, t) {
    const S = G.scene, W = S.W, H = S.H;
    const C = S.creek;
    // 1) 水体底色（河床缓存盖住大部分，这层定调 + 补边角）
    let g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#6fb192");
    g.addColorStop(0.42, "#3f8a6c");
    g.addColorStop(0.78, "#256753");
    g.addColorStop(1, "#14473a");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // 2) 顶部阳光辉光（光源在画面上方偏左，参考图左上最亮）
    g = ctx.createRadialGradient(W * 0.40, -H * 0.24, 0, W * 0.40, -H * 0.24, Math.max(W, H) * 0.96);
    g.addColorStop(0, "rgba(255,255,222,.30)");
    g.addColorStop(0.40, "rgba(238,255,206,.10)");
    g.addColorStop(1, "rgba(238,255,206,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // 3) 河床（离屏缓存：卵石/苔藓/水草/河石/岸边草）
    if (C) {
      const bed = drawCreekBed(S, W, H);
      ctx.drawImage(bed, 0, 0, W, H);
    }
    // 4) 水面流动的宽光带（三条斜向 soft band 缓慢横移，给"活水"感，压得很淡）
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 3; i++) {
      const off = ((t * (10 + i * 5) * (i % 2 ? -1 : 1)) % (W + 400) + W + 400) % (W + 400) - 200;
      const bg2 = ctx.createLinearGradient(off - 170, 0, off + 170, H * 0.4);
      bg2.addColorStop(0, "rgba(232,255,206,0)");
      bg2.addColorStop(0.5, "rgba(232,255,206," + (0.028 + i * 0.008).toFixed(3) + ")");
      bg2.addColorStop(1, "rgba(232,255,206,0)");
      ctx.fillStyle = bg2;
      ctx.fillRect(off - 190, 0, 380, H);
    }
    ctx.restore();
    // 5) 焦散光网（大格、细线、很淡；~1/24s 重绘一次）
    drawPoolCaustics(ctx, t, W, H, {
      net: S.poolNet,
      fillBase: 0.002, fillVar: 0.006,
      linePass: [
        { w: 3.4, c: "rgba(198,255,206,.5)", a: 0.045 },
        { w: 1.0, c: "rgba(244,255,228,.95)", a: 0.065 }
      ],
      nodes: 0
    });
    // 5b) 河床上的光斑：几团柔和的阳光缓漂 + 呼吸（浅水的"亮"由它负责）
    if (C && C.sun) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      C.sun.forEach(sp => {
        const x = sp.x * W + Math.sin(t * sp.sp + sp.ph) * sp.amp;
        const y = sp.y * H + Math.cos(t * sp.sp * 0.8 + sp.ph) * sp.amp * 0.6;
        const r = sp.r * Math.min(W, H);
        const a = sp.a * (0.72 + 0.28 * Math.sin(t * 0.7 + sp.ph * 2));
        const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, "rgba(255,255,214," + a.toFixed(3) + ")");
        rg.addColorStop(0.55, "rgba(240,255,206," + (a * 0.38).toFixed(3) + ")");
        rg.addColorStop(1, "rgba(240,255,206,0)");
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.66, 0, 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();
    }
    // 6) 水面涟漪（镜头里最抢眼的一层）
    if (C) drawCreekRipples(ctx, t, C, W, H);
    // 7) 浮叶
    if (C) drawCreekLeaves(ctx, t, C, W, H);
    // 8) 暗角：四角压深，把注意力收到中间的鱼
    g = ctx.createRadialGradient(W * 0.5, H * 0.46, Math.min(W, H) * 0.40, W * 0.5, H * 0.46, Math.max(W, H) * 0.78);
    g.addColorStop(0, "rgba(10,36,28,0)");
    g.addColorStop(0.60, "rgba(10,36,28,.05)");
    g.addColorStop(1, "rgba(8,28,22,.18)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // 9) 阳光碎金（最上层的亮点，压在最前面才有"反光"的锐度）
    if (C) drawCreekGlints(ctx, t, C, W, H);
  }

  /* 水面涟漪：每组 2 圈，从中心扩散到 R 后淡出；环顶多一道亮弧（参考图里亮在环的上侧） */
  function drawCreekRipples(ctx, t, C, W, H) {
    ctx.save();
    ctx.lineCap = "round";
    C.ripples.forEach(rp => {
      const cx = rp.x * W, cy = rp.y * H;
      for (let k = 0; k < 2; k++) {
        const p = ((t / rp.dur) + rp.ph + k / 2) % 1;
        const r = 8 + p * rp.R;
        const a = Math.pow(1 - p, 2.4) * 0.34;
        if (a < 0.02) continue;
        ctx.globalAlpha = a;
        ctx.strokeStyle = "rgba(238,255,236,.95)";
        ctx.lineWidth = 1.0 + (1 - p) * 1.5;
        ctx.beginPath(); ctx.ellipse(cx, cy, r, r * 0.44, 0, 0, Math.PI * 2); ctx.stroke();
        // 环顶亮弧（水面张力造成的强反光）
        ctx.globalAlpha = a * 0.85;
        ctx.strokeStyle = "rgba(255,255,246,.95)";
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.ellipse(cx, cy, r, r * 0.44, 0, -2.55, -1.80); ctx.stroke();
      }
    });
    ctx.restore();
  }

  /* 浮叶：水面上慢慢漂的几片黄叶（横向漂 + 轻微上下浮动 + 自转） */
  function drawCreekLeaves(ctx, t, C, W, H) {
    C.leaves.forEach(lf => {
      const x = (((lf.x0 + lf.drift * t) % 1) + 1) % 1 * (W + 80) - 40;
      const y = lf.y0 * H + Math.sin(t * 0.6 + lf.ph) * 6;
      const rot = lf.rot + t * lf.spin;
      ctx.save();
      ctx.translate(x, y); ctx.rotate(rot);
      // 叶影（贴在水面上的一层淡影）
      ctx.fillStyle = "rgba(16,44,32,.18)";
      ctx.beginPath(); ctx.ellipse(1.5, 2.5, lf.r * 1.05, lf.r * 0.52, 0, 0, Math.PI * 2); ctx.fill();
      // 叶身：两段弧合成的水滴形
      ctx.fillStyle = lf.c;
      ctx.beginPath();
      ctx.moveTo(-lf.r, 0);
      ctx.quadraticCurveTo(-lf.r * 0.2, -lf.r * 0.62, lf.r, 0);
      ctx.quadraticCurveTo(-lf.r * 0.2, lf.r * 0.62, -lf.r, 0);
      ctx.closePath(); ctx.fill();
      // 主脉
      ctx.strokeStyle = "rgba(120,140,60,.55)"; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(-lf.r * 0.9, 0); ctx.lineTo(lf.r * 0.9, 0); ctx.stroke();
      ctx.restore();
    });
  }

  /* 阳光碎金：暖白小点 + 大颗才带十字星芒（lighter 叠加，闪烁相位各自独立） */
  function drawCreekGlints(ctx, t, C, W, H) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    C.glints.forEach(gl => {
      const tw = 0.5 + 0.5 * Math.sin(t * gl.f + gl.ph);
      const a = 0.18 + 0.72 * tw * tw;
      const x = gl.x * W + Math.sin(t * 0.3 + gl.ph) * 5;
      const y = gl.y * H + Math.cos(t * 0.26 + gl.ph * 1.4) * 3;
      const r = gl.r * (0.72 + 0.5 * tw);
      const rg = ctx.createRadialGradient(x, y, 0, x, y, r * 3);
      rg.addColorStop(0, "rgba(255,255,232," + (a * 0.40).toFixed(2) + ")");
      rg.addColorStop(1, "rgba(255,255,232,0)");
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(x, y, r * 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(255,255,240," + a.toFixed(2) + ")";
      ctx.beginPath(); ctx.arc(x, y, r * 0.48, 0, Math.PI * 2); ctx.fill();
      if (gl.r > 4.4 && tw > 0.74) {                 // 大颗的才带十字星芒，避免满屏星光
        const L = r * 1.4, w = 0.85;
        ctx.beginPath();
        ctx.moveTo(x - L, y); ctx.lineTo(x, y - w); ctx.lineTo(x + L, y); ctx.lineTo(x, y + w);
        ctx.closePath(); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x, y - L); ctx.lineTo(x + w, y); ctx.lineTo(x, y + L); ctx.lineTo(x - w, y);
        ctx.closePath(); ctx.fill();
      }
    });
    ctx.restore();
  }


  /* 网状焦散：格点随时间正弦合成缓漂（无状态、确定性），连成不规则网格；
     每条边两遍描边（宽柔光 + 细亮线），透明度按各自相位呼吸 → 光网流动闪烁。
     性能：整层画到离屏 canvas，每 ~1/24s 才重绘一次（2~3 帧一换），主循环只做一次 drawImage。
     O（可选）是鱼群巡游的调参口：网格更大、线更细更淡、不填充亮斑、格点加小亮点，
     不传 O 时行为与泳池完全一致（默认值即原常量）。 */
  const poolCausticsCache = { cv: null, ctx: null, frame: -1, key: "" };
  function drawPoolCaustics(ctx, t, W, H, O) {
    O = O || {};
    const dpr = G.platform.dpr || 2;
    // key 含尺寸+dpr：旋转/换屏后必须重建离屏画布，否则沿用小画布会被拉伸模糊
    //（同文件河床/地面/群鼠地板缓存都带 key 检查，此前这里漏了）
    const ckey = Math.round(W) + "x" + Math.round(H) + ":" + dpr;
    if (!poolCausticsCache.cv || poolCausticsCache.key !== ckey) {
      const mk = (typeof wx !== "undefined" && wx.createCanvas) ? () => wx.createCanvas() : () => document.createElement("canvas");
      poolCausticsCache.cv = mk();
      poolCausticsCache.cv.width = Math.ceil(W * dpr);
      poolCausticsCache.cv.height = Math.ceil(H * dpr);
      poolCausticsCache.ctx = poolCausticsCache.cv.getContext("2d");
      poolCausticsCache.key = ckey;
      poolCausticsCache.frame = -1;   // 重建后强制下帧整幅重绘（新画布是空的）
    }
    const f = Math.floor(t * 24);
    if (f !== poolCausticsCache.frame) {
      poolCausticsCache.frame = f;
      const c2 = poolCausticsCache.ctx;
      c2.setTransform(1, 0, 0, 1, 0, 0);
      c2.clearRect(0, 0, poolCausticsCache.cv.width, poolCausticsCache.cv.height);
      c2.scale(dpr, dpr);
      const S = G.scene;
      const cs = (O.net && O.net.cs) || (S.poolNet && S.poolNet.cs) || 76;
      const cols = Math.ceil(W / cs), rows = Math.ceil(H / cs);
      const vx = (i, j) => i * cs + Math.sin(t * 0.30 + vhash(i, j, 1) * 6.283 + j * 0.53) * cs * 0.30
                          + Math.sin(t * 0.16 + vhash(i, j, 3) * 6.283) * cs * 0.12;
      const vy = (i, j) => j * cs + Math.cos(t * 0.26 + vhash(i, j, 2) * 6.283 + i * 0.47) * cs * 0.30
                          + Math.cos(t * 0.13 + vhash(i, j, 4) * 6.283) * cs * 0.12;
      const edge = (x1, y1, x2, y2) => {
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
        const bow = Math.sin(t * 0.7 + mx * 0.028 + my * 0.02) * cs * 0.09;
        c2.beginPath();
        c2.moveTo(x1, y1);
        c2.quadraticCurveTo(mx - dy / L * bow, my + dx / L * bow, x2, y2);
        c2.stroke();
      };
      c2.save();
      c2.globalCompositeOperation = "lighter";
      c2.lineCap = "round";
      // 亮斑：格内四边形淡填充（呼吸），对比度压低（长时间看不疲劳）
      const fillBase = O.fillBase == null ? 0.012 : O.fillBase;
      const fillVar = O.fillVar == null ? 0.034 : O.fillVar;
      if (fillBase + fillVar > 0) for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        const sh = 0.5 + 0.5 * Math.sin(t * 1.1 + vhash(i, j, 5) * 6.283);
        const a = fillBase + fillVar * sh * sh;
        const p = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(q => ({ x: vx(q[0], q[1]), y: vy(q[0], q[1]) }));
        const mid = (a2, b2) => ({ x: (a2.x + b2.x) / 2, y: (a2.y + b2.y) / 2 });
        const m = mid(p[3], p[0]);
        c2.beginPath(); c2.moveTo(m.x, m.y);
        for (let k = 0; k < 4; k++) { const n = mid(p[k], p[(k + 1) % 4]); c2.quadraticCurveTo(p[k].x, p[k].y, n.x, n.y); }
        c2.closePath();
        c2.fillStyle = "rgba(170,235,255," + a.toFixed(3) + ")";
        c2.fill();
      }
      // 网线：两遍（宽柔光打底 + 细亮线提神），透明度整体压低
      const passes = O.linePass || [{ w: 4.2, c: "rgba(120,210,255,.35)", a: 0.15 },
                                    { w: 1.5, c: "rgba(200,245,255,.85)", a: 0.22 }];
      for (let pass = 0; pass < passes.length; pass++) {
        c2.strokeStyle = passes[pass].c;
        c2.lineWidth = passes[pass].w;
        for (let i = 0; i <= cols; i++) for (let j = 0; j <= rows; j++) {
          const sh = 0.55 + 0.45 * Math.sin(t * 1.25 + vhash(i, j, 6) * 6.283);
          c2.globalAlpha = passes[pass].a * (0.35 + 0.65 * sh);
          const x1 = vx(i, j), y1 = vy(i, j);
          if (i < cols) edge(x1, y1, vx(i + 1, j), vy(i + 1, j));
          if (j < rows) edge(x1, y1, vx(i, j + 1), vy(i, j + 1));
        }
      }
      // 格点亮斑：线交汇处的小亮点（参考图网格节点的星光感）
      if (O.nodes) {
        c2.fillStyle = "rgba(235,250,255,.85)";
        for (let i = 0; i <= cols; i++) for (let j = 0; j <= rows; j++) {
          const sh = 0.5 + 0.5 * Math.sin(t * 1.4 + vhash(i, j, 7) * 6.283);
          c2.globalAlpha = 0.28 + 0.5 * sh;
          const r2 = O.nodes * (0.6 + 0.7 * sh);
          c2.beginPath(); c2.arc(vx(i, j), vy(i, j), r2, 0, Math.PI * 2); c2.fill();
        }
      }
      c2.globalAlpha = 1;
      c2.restore();
    }
    ctx.drawImage(poolCausticsCache.cv, 0, 0, W, H);
  }

  /* 四角星芒：全屏稀疏的十字星光点，呼吸闪烁 + 缓慢漂移（lighter 叠加） */
  function drawPoolStars(ctx, t) {
    const S = G.scene, W = S.W, H = S.H;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    (S.poolStars || []).forEach(st => {
      const tw = 0.5 + 0.5 * Math.sin(t * st.f + st.ph);
      const a = (0.38 + 0.62 * tw * tw) * 0.95;
      const r = st.r * (0.68 + 0.42 * tw);
      const x = st.x * W + Math.sin(t * 0.22 + st.ph) * st.dx;
      const y = st.y * H + Math.cos(t * 0.17 + st.ph * 1.3) * st.dx * 0.6;
      const rg = ctx.createRadialGradient(x, y, 0, x, y, r * 2.6);
      rg.addColorStop(0, "rgba(215,246,255," + (a * 0.45).toFixed(2) + ")");
      rg.addColorStop(1, "rgba(215,246,255,0)");
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(240,252,255," + a.toFixed(2) + ")";
      const dia = (rx, ry) => {                   // 细长菱形（十字星的一支）
        ctx.beginPath();
        ctx.moveTo(x - rx, y); ctx.lineTo(x, y - ry); ctx.lineTo(x + rx, y); ctx.lineTo(x, y + ry);
        ctx.closePath(); ctx.fill();
      };
      dia(r, r * 0.18); dia(r * 0.18, r);
    });
    ctx.restore();
  }

  function drawGarden(ctx, t) {
    const S = G.scene, W = S.W, H = S.H;
    // 天空：原型 linear-gradient(180deg, #bfe3f5 0%, #e8f4d8 70%, #f5f0c8 100%)
    let g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#bfe3f5"); g.addColorStop(0.7, "#e8f4d8"); g.addColorStop(1, "#f5f0c8");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // 太阳
    const sx = W * 0.8, sy = H * 0.1;
    const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, 70);
    sg.addColorStop(0, "rgba(255,247,208,.95)"); sg.addColorStop(0.6, "rgba(255,233,138,.5)"); sg.addColorStop(1, "rgba(255,233,138,0)");
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, 70, 0, Math.PI * 2); ctx.fill();
    // 远山
    ctx.fillStyle = "#8fbf8a";
    ctx.beginPath(); ctx.moveTo(0, H * 0.6);
    ctx.quadraticCurveTo(W * 0.3, H * 0.5, W * 0.55, H * 0.6);
    ctx.quadraticCurveTo(W * 0.8, H * 0.52, W, H * 0.58);
    ctx.lineTo(W, H * 0.68); ctx.lineTo(0, H * 0.68); ctx.closePath(); ctx.fill();
    // 远景花带
    S.backDots.forEach(d => { ctx.fillStyle = d.c; ctx.beginPath(); ctx.arc(d.x, d.y + Math.sin(t + d.x) * 1.5, d.r, 0, Math.PI * 2); ctx.fill(); });
    // 草地：远浅 #9ec878 opacity .8，近深 gradient #8fbf6a → #6ba14a → #4f8238
    const grassY = H * 0.62;
    ctx.fillStyle = "#9ec878"; ctx.globalAlpha = 0.8;
    ctx.beginPath(); ctx.moveTo(0, grassY); ctx.lineTo(W, grassY); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
    g = ctx.createLinearGradient(0, grassY, 0, H);
    g.addColorStop(0, "#8fbf6a"); g.addColorStop(0.4, "#6ba14a"); g.addColorStop(1, "#4f8238");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, grassY); ctx.lineTo(W, grassY); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    // 前景大花（停花目标，nudge 轻颤回弹；原型五瓣花）
    S.flowers.forEach(f => {
      if (f.nudgeT > 0) f.nudgeT = Math.max(0, f.nudgeT - (G.lastDt || 0.016));   // dt 缩放：高刷屏衰减不加速
      const sway = Math.sin(t * 1.2 + f.swayPh) * 3 + Math.sin(f.nudgeT * 40) * f.nudgeT * 4;
      ctx.strokeStyle = "#4a7a2e"; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(f.x, H); ctx.quadraticCurveTo(f.x + sway, (f.y + H) / 2, f.x + sway, f.y + f.r * 0.5); ctx.stroke();
      // 小叶
      ctx.fillStyle = "#5a8c3a";
      ctx.beginPath(); ctx.moveTo(f.x + sway, (f.y + H) / 2); ctx.quadraticCurveTo(f.x + sway - 6, (f.y + H) / 2 - 2, f.x + sway - 8, (f.y + H) / 2 - 5); ctx.quadraticCurveTo(f.x + sway - 2, (f.y + H) / 2 - 3, f.x + sway, (f.y + H) / 2); ctx.fill();
      ctx.save(); ctx.translate(f.x + sway, f.y);
      for (let i = 0; i < 5; i++) {
        const a = i * 72 * Math.PI / 180;
        ctx.save(); ctx.rotate(a);
        ctx.fillStyle = f.color.petal;
        ctx.beginPath(); ctx.ellipse(0, -f.r * 0.72, f.r * 0.34, f.r * 0.62, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = f.color.heart; ctx.beginPath(); ctx.arc(0, 0, f.r * 0.36, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    });
  }

  G.drawScene = (ctx, t) => {
    const S = G.scene;
    if (!S || !S.type) return;
    if (S.type === "fish") drawSea(ctx, t);
    else if (S.type === "butterfly") drawGarden(ctx, t);
    else if (S.type === "pool") drawPool(ctx, t);
    else if (S.type === "frog") drawPond(ctx, t);
    else if (S.type === "tadpole") drawPaper(ctx, t);
    else if (S.type === "mouse" && S.mouseBg === "swarm") { drawSwarmFloor(ctx, t); }
    else if (S.type === "mouse" && S.mouseBg === "plaid") { drawPlaidFloor(ctx, t); drawHoles(ctx); }
    else { drawRoomBody(ctx, t); drawHoles(ctx); }
  };
  /* 老鼠洞（后排先画，前排盖上面；两个背景共用） */
  function drawHoles(ctx) {
    const S = G.scene;
    S.holes.forEach((h, i) => { if (i % 2 === 0) G.draw.hole(ctx, h.x, h.y); });
    S.holes.forEach((h, i) => { if (i % 2 === 1) G.draw.hole(ctx, h.x, h.y); });
  }

  /* ============ 深色格纹地毯（Peppy Cat 式斜纹格布底） ============
     整屏铺满：墨绿黑底 + 45° 织纹 + 棋盘明暗格 + 格线，顶部压暗保证 HUD 可读。
     暗底让棕色老鼠与洞口边缘仍然清晰 */
  function drawPlaidFloor(ctx, t) {
    const S = G.scene, W = S.W, H = S.H;
    const cell = (S.plaid && S.plaid.cell) || 110;
    // 底色（墨绿黑）
    ctx.fillStyle = "#0f1410"; ctx.fillRect(0, 0, W, H);
    // 织纹：45° 细斜线（布纹感）
    ctx.strokeStyle = "rgba(178,206,178,.045)"; ctx.lineWidth = 1;
    for (let i = -H; i < W + H; i += 11) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + H, H); ctx.stroke();
    }
    // 棋盘明暗格
    for (let ix = 0, gx = 0; gx < W; ix++, gx += cell) {
      for (let iy = 0, gy = 0; gy < H; iy++, gy += cell) {
        ctx.fillStyle = (ix + iy) % 2 === 0 ? "rgba(0,0,0,.34)" : "rgba(150,180,140,.05)";
        ctx.fillRect(gx, gy, cell, cell);
      }
    }
    // 格线
    ctx.strokeStyle = "rgba(0,0,0,.45)"; ctx.lineWidth = 1.6;
    for (let x = 0; x <= W; x += cell) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y <= H; y += cell) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    // 顶部压暗（HUD 区可读）+ 四周暗角
    const tg = ctx.createLinearGradient(0, 0, 0, H * 0.3);
    tg.addColorStop(0, "rgba(0,0,0,.55)"); tg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = tg; ctx.fillRect(0, 0, W, H * 0.3);
    const vg = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.25, W * 0.5, H * 0.5, Math.max(W, H) * 0.8);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,.42)");
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }

  /* ============ 群鼠乱窜地板：废弃粮仓俯视（L1 暖棕黑底 / L2 木地板 / L3 道具碎粮 / L4 顶光暗角）
     参考 docs/design-mouse-swarm.md §背景环境。全部静态内容画进离屏缓存（groundCache["swarm"]），
     运行时只 drawImage 一次；局部照明（drawSwarmLight）在缓存之上逐帧叠加。 ============ */
  /* L2 木地板：横向板条（板高随 H 自适应 5 条左右），板缝暗线 + 磨损高光，板间色阶微差避免死板 */
  function paintSwarmFloor(c2, W, H, S) {
    // ---------- L1 底：深暖棕黑竖渐变 ----------
    let g = c2.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#241c14"); g.addColorStop(1, "#1a140d");
    c2.fillStyle = g; c2.fillRect(0, 0, W, H);

    // ---------- L2 木地板：横向板条 + 板缝 + 磨损高光 + 板间色阶差 ----------
    const nPlanks = 6;
    const ph = Math.ceil(H / nPlanks) + 1;
    for (let i = 0; i < nPlanks; i++) {
      const y = i * ph;
      // 板间色阶微差（±4% 亮度）：奇数板微亮、偶数板微暗
      c2.fillStyle = (i % 2 === 0) ? "rgba(0,0,0,.14)" : "rgba(255,240,210,.055)";
      c2.fillRect(0, y, W, ph);
      // 板缝：暗线（加深，让板条分界清晰）
      c2.fillStyle = "rgba(0,0,0,.62)";
      c2.fillRect(0, y, W, 1.6);
      // 板缝上方 1px 磨损高光（受顶光，上缘亮一丝）
      c2.fillStyle = "rgba(210,180,140,.09)";
      c2.fillRect(0, y + 2, W, 1);
    }
    // 板内横向磨损高光（随机几条细亮带，模拟踩磨；强度提升）
    for (let i = 0; i < 14; i++) {
      const y = Math.floor(rand(0, nPlanks)) * ph + rand(0.2, 0.8) * ph;
      const x = rand(0, W * 0.7), len = rand(W * 0.12, W * 0.4);
      const wg = c2.createLinearGradient(x, 0, x + len, 0);
      wg.addColorStop(0, "rgba(220,190,150,0)");
      wg.addColorStop(0.5, "rgba(220,190,150,.09)");
      wg.addColorStop(1, "rgba(220,190,150,0)");
      c2.fillStyle = wg; c2.fillRect(x, y, len, 2.2);
    }
    // 木节疤：每 2 块板 1 个，深褐椭圆 + 外圈年轮弧（强化"真木头"质感）
    for (let i = 0; i < 3; i++) {
      const y = (i * 2 + 1) * ph + rand(0.25, 0.75) * ph;
      const x = rand(0.1, 0.9) * W;
      const rw = rand(4, 8), rh = rw * 0.62;
      c2.save(); c2.translate(x, y);
      c2.fillStyle = "rgba(20,12,6,.5)";
      c2.beginPath(); c2.ellipse(0, 0, rw, rh, 0, 0, Math.PI * 2); c2.fill();
      c2.strokeStyle = "rgba(0,0,0,.25)"; c2.lineWidth = 1;
      c2.beginPath(); c2.ellipse(0, 0, rw * 1.7, rh * 1.7, 0, 0, Math.PI * 2); c2.stroke();
      c2.restore();
    }
    // 大块斑驳（保留原 swarmSpots 的斑驳质感，画在地板上、道具下；强度提升）
    (S.swarmSpots || []).forEach(s => {
      c2.save(); c2.translate(s.x, s.y); c2.rotate(s.rot);
      c2.fillStyle = s.lite ? "rgba(255,244,224," + (s.a * 0.28).toFixed(3) + ")" : "rgba(0,0,0," + (s.a * 1.25).toFixed(3) + ")";
      c2.beginPath(); c2.ellipse(0, 0, s.rx, s.ry, 0, 0, Math.PI * 2); c2.fill();
      c2.restore();
    });

    // ---------- L3 道具层：粮袋 / 木箱 / 碎粮 / 木屑（地板之上、鼠之下） ----------
    const base = Math.min(W, H); // 尺度锚：道具约为鼠 2–3 倍
    (S.swarmProps || []).forEach(p => {
      c2.save(); c2.translate(p.x, p.y); c2.rotate(p.rot || 0);
      if (p.kind === "sack") {
        // 粮袋：圆头方身 + 袋口扎绳，暖褐 #6b5638（提亮一档 + 轮廓描边，从地板上跳出来）
        const w = base * 0.16 * p.s, h = w * 1.25;
        c2.fillStyle = "rgba(0,0,0,.38)";
        c2.beginPath(); c2.ellipse(0, h * 0.06, w * 0.52, h * 0.52, 0, 0, Math.PI * 2); c2.fill();
        const sg = c2.createLinearGradient(-w * 0.5, 0, w * 0.5, 0);
        sg.addColorStop(0, "#7d6543"); sg.addColorStop(0.5, "#8f7550"); sg.addColorStop(1, "#614d31");
        c2.fillStyle = sg;
        c2.beginPath(); c2.ellipse(0, 0, w * 0.48, h * 0.48, 0, 0, Math.PI * 2); c2.fill();
        // 袋体轮廓（压深描边，让形状在暗地板上可辨）
        c2.strokeStyle = "rgba(0,0,0,.4)"; c2.lineWidth = 1.6;
        c2.beginPath(); c2.ellipse(0, 0, w * 0.48, h * 0.48, 0, 0, Math.PI * 2); c2.stroke();
        // 袋口扎绳
        c2.strokeStyle = "#3a2e1d"; c2.lineWidth = Math.max(1.5, w * 0.05);
        c2.beginPath(); c2.moveTo(-w * 0.28, -h * 0.42); c2.lineTo(w * 0.28, -h * 0.42); c2.stroke();
        // 麻袋纹理（2 道竖弧，加强）
        c2.strokeStyle = "rgba(0,0,0,.3)"; c2.lineWidth = 1.1;
        c2.beginPath(); c2.ellipse(0, 0, w * 0.3, h * 0.44, 0, 0, Math.PI * 2); c2.stroke();
        c2.beginPath(); c2.ellipse(0, 0, w * 0.16, h * 0.4, 0, 0, Math.PI * 2); c2.stroke();
        // 袋面暖光（顶部受仓顶灯）
        const lg2 = c2.createRadialGradient(-w * 0.12, -h * 0.2, 2, 0, 0, w * 0.55);
        lg2.addColorStop(0, "rgba(255,224,170,.14)"); lg2.addColorStop(1, "rgba(255,224,170,0)");
        c2.fillStyle = lg2;
        c2.beginPath(); c2.ellipse(0, 0, w * 0.48, h * 0.48, 0, 0, Math.PI * 2); c2.fill();
      } else {
        // 木箱：方框 + 斜撑，#4a3a28 描边（提亮 + 描边加粗）
        const w = base * 0.15 * p.s, h = w * 0.82;
        c2.fillStyle = "rgba(0,0,0,.38)"; c2.fillRect(-w * 0.5 + 3, -h * 0.5 + 4, w, h);
        c2.fillStyle = "#3c2f20"; c2.fillRect(-w * 0.5, -h * 0.5, w, h);
        const cg = c2.createLinearGradient(-w * 0.5, 0, w * 0.5, 0);
        cg.addColorStop(0, "#6b553a"); cg.addColorStop(0.5, "#7d6444"); cg.addColorStop(1, "#55412c");
        c2.fillStyle = cg; c2.fillRect(-w * 0.5 + 1.5, -h * 0.5 + 1.5, w - 3, h - 3);
        c2.strokeStyle = "#5d4a30"; c2.lineWidth = Math.max(2, w * 0.05);
        c2.strokeRect(-w * 0.5, -h * 0.5, w, h);
        // 斜撑
        c2.beginPath(); c2.moveTo(-w * 0.5, -h * 0.5); c2.lineTo(w * 0.5, h * 0.5); c2.stroke();
        c2.beginPath(); c2.moveTo(w * 0.5, -h * 0.5); c2.lineTo(-w * 0.5, h * 0.5); c2.stroke();
        // 箱面暖光
        const lg3 = c2.createRadialGradient(-w * 0.15, -h * 0.2, 2, 0, 0, w * 0.6);
        lg3.addColorStop(0, "rgba(255,224,170,.12)"); lg3.addColorStop(1, "rgba(255,224,170,0)");
        c2.fillStyle = lg3; c2.fillRect(-w * 0.5, -h * 0.5, w, h);
      }
      c2.restore();
    });
    // 碎粮：30–50 个 2–4px 暖点（#8a6f4a，alpha .2–.5），撒中下部
    (S.swarmGrains || []).forEach(gr => {
      c2.fillStyle = "rgba(138,111,74," + gr.a.toFixed(3) + ")";
      c2.beginPath(); c2.arc(gr.x, gr.y, gr.r, 0, Math.PI * 2); c2.fill();
    });
    // 木屑条：10–16 条 8–18px 短弧线，沿横向板缝方向，强化俯视木纹
    (S.swarmShavings || []).forEach(sh => {
      c2.strokeStyle = "rgba(150,120,80," + sh.a.toFixed(3) + ")";
      c2.lineWidth = 1.4;
      c2.beginPath();
      c2.moveTo(sh.x - sh.len * 0.5, sh.y);
      c2.quadraticCurveTo(sh.x, sh.y - sh.len * 0.16, sh.x + sh.len * 0.5, sh.y);
      c2.stroke();
    });

    // ---------- L4 光影层：顶光晕 + 顶部压暗 + 四周暗角 + 可选光束 ----------
    // 顶光晕：中央偏上暖色径向（仓顶灯洒下，中央鼠群活动区最亮；强度提升，"暖黄"更明确）
    const lg = c2.createRadialGradient(W * 0.5, H * 0.36, 0, W * 0.5, H * 0.36, Math.max(W, H) * 0.62);
    lg.addColorStop(0, "rgba(216,176,104,.17)"); lg.addColorStop(0.6, "rgba(216,176,104,.06)"); lg.addColorStop(1, "rgba(216,176,104,0)");
    c2.fillStyle = lg; c2.fillRect(0, 0, W, H);
    // 可选光束：顶光晕往下 2 道极淡斜向暖光带（强度提升，"夜里有光"的故事感）
    for (let i = 0; i < 2; i++) {
      const bx = W * (0.32 + i * 0.36);
      const bg2 = c2.createLinearGradient(bx, 0, bx + W * 0.1, H * 0.7);
      bg2.addColorStop(0, "rgba(206,166,96,.085)"); bg2.addColorStop(1, "rgba(206,166,96,0)");
      c2.fillStyle = bg2;
      c2.beginPath();
      c2.moveTo(bx - W * 0.05, 0); c2.lineTo(bx + W * 0.07, 0);
      c2.lineTo(bx + W * 0.17, H * 0.7); c2.lineTo(bx - W * 0.03, H * 0.7);
      c2.closePath(); c2.fill();
    }
    // 顶部压暗（HUD 可读，沿用现思路）
    const tg = c2.createLinearGradient(0, 0, 0, H * 0.3);
    tg.addColorStop(0, "rgba(0,0,0,.45)"); tg.addColorStop(1, "rgba(0,0,0,0)");
    c2.fillStyle = tg; c2.fillRect(0, 0, W, H * 0.3);
    // 四周暗角
    const vg = c2.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.3, W * 0.5, H * 0.5, Math.max(W, H) * 0.78);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,.4)");
    c2.fillStyle = vg; c2.fillRect(0, 0, W, H);
  }

  /* 群鼠地板入口：建离屏缓存（key = W×H:seed:swarm），运行时 drawImage 一次 */
  function drawSwarmFloor(ctx, t) {
    const S = G.scene, W = S.W, H = S.H;
    const dpr = Math.min(G.platform.dpr || 2, 2);
    const key = W + "x" + H + ":" + (S._groundSeed || 0) + ":swarm";
    let cache = groundCache["swarm"];
    if (!cache || cache.key !== key) {
      const mk = (typeof wx !== "undefined" && wx.createCanvas) ? () => wx.createCanvas() : () => document.createElement("canvas");
      const cv = (cache && cache.cv) || mk();
      const c2 = cv.getContext("2d");
      if (!c2) return;
      cv.width = Math.ceil(W * dpr); cv.height = Math.ceil(H * dpr);
      c2.setTransform(dpr, 0, 0, dpr, 0, 0);
      c2.clearRect(0, 0, W, H);
      paintSwarmFloor(c2, W, H, S);
      cache = groundCache["swarm"] = { cv, ctx: c2, key };
    }
    ctx.drawImage(cache.cv, 0, 0, W, H);
  }
  /* 局部照明导出给 game.js 的 drawGameFrame 调用（地板之上、鼠之下叠加暖光洞） */
  G.drawSwarmLight = drawSwarmLight;

  /* 群鼠乱窜 · 局部照明：在每只鼠位置挖出暖光洞，鼠处被照亮、其余压暗，
     模拟"顶部光源照着老鼠"。光心用指数平滑跟随鼠群，光洞半径逐帧插值 → 无闪烁。 */
  function drawSwarmLight(ctx, t, dt) {
    const S = G.scene, W = S.W, H = S.H;
    if (!W || !H) return;
    // 1) 建离屏光晕画布（尺寸不足则重建）
    if (!swarmLightC || swarmLightC.width < W || swarmLightC.height < H) {
      // 微信环境无 DOM：必须走 wx.createCanvas，否则真机每帧在此抛错（mouse+swarm 背景整帧卡死）
      const mk = (typeof wx !== "undefined" && wx.createCanvas) ? () => wx.createCanvas() : () => document.createElement("canvas");
      swarmLightC = mk();
      swarmLightC.width = Math.max(1, W); swarmLightC.height = Math.max(1, H);
    }
    const lctx = swarmLightC.getContext("2d");
    lctx.clearRect(0, 0, W, H);
    // 2) 收集活鼠位置 + 质心
    const ms = (G.preys || []).filter(p => p.type === "mouse" && p.x != null && p.vanishT <= 0);
    if (!ms.length) { swarmLightState.init = false; return; }   // 无鼠：不画光晕
    let cx = 0, cy = 0;
    ms.forEach(p => { cx += p.x; cy += p.y; });
    cx /= ms.length; cy /= ms.length;
    // 3) 平滑中心（指数 lerp，dt 帧率无关）
    const dtv = Math.min(dt || 0.016, 0.05);
    if (!swarmLightState.init) { swarmLightState.x = cx; swarmLightState.y = cy; swarmLightState.init = true; }
    const k = 1 - Math.exp(-5.5 * dtv);
    swarmLightState.x += (cx - swarmLightState.x) * k;
    swarmLightState.y += (cy - swarmLightState.y) * k;
    // 4) 整体压暗（局部照明基底）+ 暖光洞
    lctx.globalCompositeOperation = "source-over";
    lctx.fillStyle = "rgba(6,5,3,.60)";
    lctx.fillRect(0, 0, W, H);
    lctx.globalCompositeOperation = "destination-out";
    const baseR = Math.max(W, H) * 0.30;
    // 主光心：随鼠群质心平滑移动
    {
      const rg = lctx.createRadialGradient(swarmLightState.x, swarmLightState.y, 0, swarmLightState.x, swarmLightState.y, baseR);
      rg.addColorStop(0, "rgba(0,0,0,.95)"); rg.addColorStop(0.45, "rgba(0,0,0,.55)"); rg.addColorStop(1, "rgba(0,0,0,0)");
      lctx.fillStyle = rg;
      lctx.beginPath(); lctx.arc(swarmLightState.x, swarmLightState.y, baseR, 0, Math.PI * 2); lctx.fill();
    }
    // 每只鼠各挖一个小光洞（鼠正下方最亮，呼应"顶灯照着它"）
    ms.forEach(p => {
      const r = (72 + 46 * (p.sc || 1)) * (G.platform.S || 1);
      const rg = lctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      rg.addColorStop(0, "rgba(0,0,0,.85)"); rg.addColorStop(0.55, "rgba(0,0,0,.4)"); rg.addColorStop(1, "rgba(0,0,0,0)");
      lctx.fillStyle = rg;
      lctx.beginPath(); lctx.arc(p.x, p.y, r, 0, Math.PI * 2); lctx.fill();
    });
    // 5) 上屏：先暖色微光（screen 提亮鼠区），再暗场（挖出光洞）
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.5;
    ctx.drawImage(swarmLightC, 0, 0, W, H);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    ctx.drawImage(swarmLightC, 0, 0, W, H);
    ctx.restore();
  }

  /* ============ 兔子场所地面（旧草地/石板绘制保留但不再调用） ============
     当前只用 paintStone：深色石板地（第一版荧光场景）；paintRabbitFloor 等 theme 函数是历史备用
     两套都压得很暗（亮度中位数 < 40），让黄色发光玩具跳出来；
     纹理只在离屏 canvas 里画一次并缓存，运行时只 drawImage。 */
  const groundCache = {};
  /* 群鼠乱窜 · 局部照明：离屏光晕画布（每帧按鼠群位置重绘，destination-out 挖光洞）
     + 平滑中心（指数 lerp 跟随鼠群质心，避免光斑闪动/跳变）。 */
  let swarmLightC = null;
  const swarmLightState = { x: 0, y: 0, init: false };
  /* ---------- 主题 0：暗夜草地（兔子） ----------
     深绿/枯黄的草叶 + 少量碎石，整体压暗；兔子蹲守时能融进草里，发光时又跳得出来。 */
  function paintGrass(c2, W, H, S) {
    let g = c2.createLinearGradient(0, 0, W * 0.4, H);
    g.addColorStop(0, "#28351e");
    g.addColorStop(0.52, "#1b2614");
    g.addColorStop(1, "#10170c");
    c2.fillStyle = g;
    c2.fillRect(0, 0, W, H);

    // 土色/草色的斑驳
    for (let i = 0; i < 22; i++) {
      const x = Math.random() * W, y = Math.random() * H, r = (0.10 + Math.random() * 0.26) * Math.max(W, H);
      const rg = c2.createRadialGradient(x, y, 0, x, y, r);
      const dark = Math.random() < 0.55;
      rg.addColorStop(0, dark ? "rgba(10,14,8,.30)" : "rgba(96,100,54,.10)");
      rg.addColorStop(1, "rgba(0,0,0,0)");
      c2.fillStyle = rg;
      c2.beginPath(); c2.arc(x, y, r, 0, Math.PI * 2); c2.fill();
    }

    // 草叶：一次画进缓存（约千余根），长短/方向/颜色都随机
    const n = Math.round(W * H / 135);
    const PAL = ["#4f5e38", "#607047", "#738052", "#879267", "#5b4a2e", "#6b5a38", "#8a9160"];
    c2.lineCap = "round";
    for (let i = 0; i < n; i++) {
      const x = Math.random() * W, y = Math.random() * H;
      const ang = -Math.PI / 2 + rand(-0.62, 0.62);
      const len = rand(7, 24) * (0.7 + Math.random() * 0.8);
      const bend = rand(-5, 5);
      const mx = x + Math.cos(ang) * len * 0.5 - Math.sin(ang) * bend;
      const my = y + Math.sin(ang) * len * 0.5 + Math.cos(ang) * bend;
      c2.globalAlpha = rand(0.22, 0.64);
      c2.strokeStyle = PAL[Math.floor(Math.random() * PAL.length)];
      c2.lineWidth = rand(0.7, 1.7);
      c2.beginPath();
      c2.moveTo(x, y);
      c2.quadraticCurveTo(mx, my, x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      c2.stroke();
    }
    c2.globalAlpha = 1;

    // 成簇的草：从同一个根部扇形长出来，避免全是散乱单根
    const clumps = Math.round(W * H / 16000);
    for (let c = 0; c < clumps; c++) {
      const cx = Math.random() * W, cy = Math.random() * H;
      for (let j = 0; j < 9; j++) {
        const ang = -Math.PI / 2 + rand(-0.95, 0.95);
        const len = rand(9, 23);
        const bend = rand(-3, 3);
        c2.globalAlpha = rand(0.22, 0.55);
        c2.strokeStyle = PAL[Math.floor(Math.random() * PAL.length)];
        c2.lineWidth = rand(0.7, 1.5);
        c2.beginPath();
        c2.moveTo(cx, cy);
        c2.quadraticCurveTo(cx + Math.cos(ang) * len * 0.5 - Math.sin(ang) * bend,
          cy + Math.sin(ang) * len * 0.5 + Math.cos(ang) * bend,
          cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
        c2.stroke();
      }
    }
    c2.globalAlpha = 1;

    // 草籽 / 碎石
    const dots = Math.round(W * H / 2200);
    for (let i = 0; i < dots; i++) {
      c2.fillStyle = Math.random() < 0.6 ? "rgba(120,120,70,.28)" : "rgba(70,62,44,.34)";
      c2.beginPath(); c2.arc(Math.random() * W, Math.random() * H, rand(0.7, 2.4), 0, Math.PI * 2); c2.fill();
    }

    // 中心微暖光 + 四周压暗
    const warm = c2.createRadialGradient(W * 0.5, H * 0.48, 0, W * 0.5, H * 0.48, Math.max(W, H) * 0.6);
    warm.addColorStop(0, "rgba(170,150,80,.07)");
    warm.addColorStop(0.6, "rgba(100,100,50,.025)");
    warm.addColorStop(1, "rgba(0,0,0,0)");
    c2.fillStyle = warm;
    c2.fillRect(0, 0, W, H);
    const vg = c2.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.2, W * 0.5, H * 0.5, Math.max(W, H) * 0.8);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(0,0,0,.30)");
    c2.fillStyle = vg;
    c2.fillRect(0, 0, W, H);
  }

  /* ---------- 备用石板墙（当前暗夜荧光已改用草地，保留给其他场景） ----------
     不规则的深棕灰石块 + 深缝 + 微弱受光边，整体压暗，衬托发光玩具。 */
  /* ---------- 第一版荧光石板地（按用户参考截图复刻） ----------
     暖灰棕大块圆角石板、宽黑缝、石面斜划痕；整体比旧版亮一档，衬暗夜荧光的暖光。 */
  function paintStone(c2, W, H, S) {
    c2.fillStyle = "#141009";
    c2.fillRect(0, 0, W, H);
    const ss = S || 1;

    const cols = Math.max(4, Math.round(W / (232 * ss)));
    const rows = Math.max(4, Math.round(H / (148 * ss)));
    const cw = W / cols, ch = H / rows;
    const seam = 10 * ss;                       // 黑缝宽（石板间留出的暗底）
    const rc = 16 * ss;                         // 石板圆角
    const pts = [];
    for (let r = 0; r <= rows; r++) {
      const row = [];
      for (let c = 0; c <= cols; c++) {
        row.push({
          x: c * cw + (c === 0 || c === cols ? 0 : rand(-0.16, 0.16) * cw),
          y: r * ch + (r === 0 || r === rows ? 0 : rand(-0.14, 0.14) * ch)
        });
      }
      pts.push(row);
    }
    // 暖棕灰石面（明暗随机、偏暖偏深，贴参考图）
    const PAL = ["#71675c", "#655c53", "#5c544b", "#7b7166", "#514a43", "#827768", "#6a6156"];
    // 圆角不规则四边形：顶点带抖动，各角用 arcTo 倒圆
    const rpoly = (P, r) => {
      c2.beginPath();
      for (let i = 0; i < 4; i++) {
        const q = P[i], nx = P[(i + 1) % 4], pv = P[(i + 3) % 4];
        const ex = nx.x - q.x, ey = nx.y - q.y, el = Math.hypot(ex, ey) || 1;
        const px = pv.x - q.x, py = pv.y - q.y, pl = Math.hypot(px, py) || 1;
        const rr2 = Math.min(r, el * 0.4, pl * 0.4);
        const sx = q.x + px / pl * rr2, sy = q.y + py / pl * rr2;
        if (i === 0) c2.moveTo(sx, sy); else c2.lineTo(sx, sy);
        c2.arcTo(q.x, q.y, q.x + ex / el * rr2, q.y + ey / el * rr2, rr2);
      }
      c2.closePath();
    };
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const raw = [pts[r][c], pts[r][c + 1], pts[r + 1][c + 1], pts[r + 1][c]];
        const cx = (raw[0].x + raw[1].x + raw[2].x + raw[3].x) / 4;
        const cy = (raw[0].y + raw[1].y + raw[2].y + raw[3].y) / 4;
        // 各顶点向中心收 seam/2，留出黑缝
        const Q = raw.map(q => {
          const dx = cx - q.x, dy = cy - q.y, dl = Math.hypot(dx, dy) || 1;
          const k = seam * 0.5 / dl;
          return { x: q.x + dx * k, y: q.y + dy * k };
        });
        const x0 = Math.min(Q[0].x, Q[3].x), y0 = Math.min(Q[0].y, Q[1].y);
        const x1 = Math.max(Q[1].x, Q[2].x), y1 = Math.max(Q[3].y, Q[2].y);
        if (x1 - x0 <= rc * 2 || y1 - y0 <= rc * 2) continue;
        const base = PAL[Math.floor(rand(0, PAL.length))];
        const sg = c2.createLinearGradient(x0, y0, x1, y1);
        sg.addColorStop(0, shade(base, 12)); sg.addColorStop(0.55, base); sg.addColorStop(1, shade(base, -14));
        c2.fillStyle = sg;
        rpoly(Q, rc);
        c2.fill();
        // 上沿受光 + 下沿落影
        c2.strokeStyle = "rgba(255,236,200,.10)"; c2.lineWidth = 1.6 * ss;
        c2.beginPath(); c2.moveTo(Q[0].x + rc, Q[0].y); c2.lineTo(Q[1].x - rc, Q[1].y); c2.stroke();
        c2.strokeStyle = "rgba(0,0,0,.30)"; c2.lineWidth = 2.0 * ss;
        c2.beginPath(); c2.moveTo(Q[3].x + rc, Q[3].y); c2.lineTo(Q[2].x - rc, Q[2].y); c2.stroke();
        // 斜划痕：约四成石面有 1~2 条细斜线
        const bw = x1 - x0, bh = y1 - y0;
        const ns = Math.random() < 0.42 ? (Math.random() < 0.3 ? 2 : 1) : 0;
        for (let i = 0; i < ns; i++) {
          const sx = rand(x0 + bw * 0.15, x1 - bw * 0.15), sy = rand(y0 + bh * 0.2, y1 - bh * 0.2);
          const len = rand(bw * 0.18, bw * 0.42), k = rand(-0.5, 0.5);
          c2.strokeStyle = "rgba(46,36,26," + rand(0.14, 0.26).toFixed(2) + ")";
          c2.lineWidth = Math.max(0.8, 1.1 * ss);
          c2.beginPath(); c2.moveTo(sx - len / 2, sy - len / 2 * k - len * 0.2); c2.lineTo(sx + len / 2, sy + len / 2 * k + len * 0.2); c2.stroke();
        }
      }
    }
    // 细碎颗粒噪点
    const n = Math.round(W * H / 900);
    for (let i = 0; i < n; i++) {
      c2.fillStyle = "rgba(215,200,180," + rand(0.02, 0.05).toFixed(3) + ")";
      c2.fillRect(rand(0, W), rand(0, H), rand(0.7, 1.8), rand(0.7, 1.8));
    }
    // 中心暖光 + 轻暗角（drawPool 还会再压一层暗角，这里收着点）
    const warm = c2.createRadialGradient(W * 0.5, H * 0.48, 0, W * 0.5, H * 0.48, Math.max(W, H) * 0.6);
    warm.addColorStop(0, "rgba(255,190,110,.07)");
    warm.addColorStop(0.6, "rgba(150,100,60,.03)");
    warm.addColorStop(1, "rgba(0,0,0,0)");
    c2.fillStyle = warm;
    c2.fillRect(0, 0, W, H);
    const vg = c2.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.30, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(0,0,0,.18)");
    c2.fillStyle = vg;
    c2.fillRect(0, 0, W, H);
  }

  /* 十六进制颜色明暗调整（+亮 / -暗），石面渐变用 */
  function shade(hex, amt) {
    const v = parseInt(hex.slice(1), 16);
    const ch = (v >> 16) + amt, cg = ((v >> 8) & 255) + amt, cb = (v & 255) + amt;
    return "#" + ((1 << 24) + (Math.max(0, Math.min(255, ch)) << 16)
      + (Math.max(0, Math.min(255, cg)) << 8) + Math.max(0, Math.min(255, cb))).toString(16).slice(1);
  }

  function paintMat(c2, W, H, S) {
    /* 底：墨绿到近黑，保留一点布料在夜里的暖色 */
    let g = c2.createLinearGradient(0, 0, W * 0.45, H);
    g.addColorStop(0, "#171c13");
    g.addColorStop(0.55, "#11160f");
    g.addColorStop(1, "#0a0e0a");
    c2.fillStyle = g;
    c2.fillRect(0, 0, W, H);

    /* 斜一点的深色格子：两种近黑交替。为了低端机首帧不卡，格子只做纯色铺底，
       织纹和接缝用几次全局描线完成（不要每格建渐变/描边，900 格会拖慢启动）。 */
    const cs = Math.max(54, Math.min(112, Math.min(W, H) / 6.2));
    const R = Math.hypot(W, H);
    const c0 = Math.floor(-R / cs), c1 = Math.ceil(R / cs);
    c2.save();
    c2.translate(W / 2, H / 2);
    c2.rotate(-0.07);
    for (let r = c0; r <= c1; r++) {
      for (let c = c0; c <= c1; c++) {
        const alt = ((c + r) & 1) === 0;
        c2.fillStyle = alt ? "#1a1e11" : "#0c110c";
        c2.fillRect(c * cs, r * cs, cs + 0.5, cs + 0.5);
      }
    }
    // 斜织纹：整片一次画完（45° 细线，横向约 260 条）
    c2.strokeStyle = "rgba(146,132,82,.045)";
    c2.lineWidth = 1;
    for (let k = -2 * R; k <= 2 * R; k += 7) {
      c2.beginPath();
      c2.moveTo(k - R, -R);
      c2.lineTo(k + R, R);
      c2.stroke();
    }
    // 格子接缝：整片横竖各几十条
    c2.strokeStyle = "rgba(0,0,0,.30)";
    c2.lineWidth = 1.4;
    for (let c = c0; c <= c1 + 1; c++) {
      c2.beginPath(); c2.moveTo(c * cs, c0 * cs); c2.lineTo(c * cs, (c1 + 1) * cs); c2.stroke();
      c2.beginPath(); c2.moveTo(c0 * cs, c * cs); c2.lineTo((c1 + 1) * cs, c * cs); c2.stroke();
    }
    c2.restore();

    /* 布料细颗粒（远看是绒面，近看有杂色） */
    const n = Math.round(W * H / 620);
    for (let i = 0; i < n; i++) {
      const x = Math.random() * W, y = Math.random() * H;
      const a = 0.02 + Math.random() * 0.05;
      c2.fillStyle = (Math.random() < 0.5 ? "rgba(210,190,130," : "rgba(90,150,120,") + a.toFixed(3) + ")";
      c2.fillRect(x, y, 1 + Math.random() * 1.4, 1 + Math.random() * 1.4);
    }

    /* 中心一团很淡的暖光：像玩具本身把垫子照亮了一圈 */
    const warm = c2.createRadialGradient(W * 0.5, H * 0.46, 0, W * 0.5, H * 0.46, Math.max(W, H) * 0.55);
    warm.addColorStop(0, "rgba(150,116,62,.10)");
    warm.addColorStop(0.55, "rgba(110,86,48,.045)");
    warm.addColorStop(1, "rgba(0,0,0,0)");
    c2.fillStyle = warm;
    c2.fillRect(0, 0, W, H);
  }

  function paintWood(c2, W, H, S) {
    /* 底：深棕木色 */
    let g = c2.createLinearGradient(0, 0, W * 0.3, H);
    g.addColorStop(0, "#25150a");
    g.addColorStop(0.55, "#1a0e06");
    g.addColorStop(1, "#100804");
    c2.fillStyle = g;
    c2.fillRect(0, 0, W, H);

    /* 横向木板：板宽固定、板长随机，接缝压在下面 */
    const rowH = Math.max(64, Math.min(112, H / 8));
    const PAL = ["#35200e", "#3d2511", "#2e1c0c", "#422913", "#281609"];
    for (let y = -rowH; y < H + rowH; y += rowH) {
      const base = PAL[Math.floor(Math.random() * PAL.length)];
      c2.fillStyle = base;
      c2.fillRect(0, y, W, rowH - 2);
      // 板面上亮下暗
      const vg = c2.createLinearGradient(0, y, 0, y + rowH);
      vg.addColorStop(0, "rgba(255,206,140,.075)");
      vg.addColorStop(0.5, "rgba(0,0,0,0)");
      vg.addColorStop(1, "rgba(0,0,0,.28)");
      c2.fillStyle = vg;
      c2.fillRect(0, y, W, rowH - 2);
      // 木纹：几条缓慢起伏的深/浅线
      for (let i = 0; i < 9; i++) {
        const gy = y + 4 + Math.random() * (rowH - 10);
        const amp = 1 + Math.random() * 4;
        c2.strokeStyle = Math.random() < 0.5 ? "rgba(18,8,2,.20)" : "rgba(255,196,120,.055)";
        c2.lineWidth = 0.7 + Math.random() * 1.2;
        c2.beginPath();
        c2.moveTo(-10, gy);
        for (let x = 0; x <= W + 20; x += 46) {
          c2.lineTo(x, gy + Math.sin((x + i * 37) * 0.012) * amp);
        }
        c2.stroke();
      }
      // 竖向拼缝（有的板从中间断开）
      if (Math.random() < 0.7) {
        const jx = Math.random() * W;
        c2.strokeStyle = "rgba(10,4,1,.55)";
        c2.lineWidth = 2;
        c2.beginPath(); c2.moveTo(jx, y); c2.lineTo(jx + (Math.random() * 12 - 6), y + rowH); c2.stroke();
      }
      // 板底接缝
      c2.fillStyle = "rgba(8,3,1,.62)";
      c2.fillRect(0, y + rowH - 2, W, 2);
      // 偶尔一个木节
      if (Math.random() < 0.35) {
        const kx = Math.random() * W, ky = y + rowH * (0.35 + Math.random() * 0.3);
        const kg = c2.createRadialGradient(kx, ky, 0, kx, ky, rowH * 0.18);
        kg.addColorStop(0, "rgba(12,5,1,.55)");
        kg.addColorStop(0.55, "rgba(40,20,6,.30)");
        kg.addColorStop(1, "rgba(0,0,0,0)");
        c2.fillStyle = kg;
        c2.beginPath(); c2.ellipse(kx, ky, rowH * 0.18, rowH * 0.10, 0, 0, Math.PI * 2); c2.fill();
      }
    }

    /* 中心暖光 + 轻微暗角（drawPool 还会再压一层暗角） */
    const warm = c2.createRadialGradient(W * 0.5, H * 0.46, 0, W * 0.5, H * 0.46, Math.max(W, H) * 0.6);
    warm.addColorStop(0, "rgba(255,186,104,.065)");
    warm.addColorStop(0.6, "rgba(130,80,30,.025)");
    warm.addColorStop(1, "rgba(0,0,0,0)");
    c2.fillStyle = warm;
    c2.fillRect(0, 0, W, H);
    const vg = c2.createRadialGradient(W * 0.5, H * 0.48, Math.min(W, H) * 0.20, W * 0.5, H * 0.5, Math.max(W, H) * 0.78);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(0,0,0,.30)");
    c2.fillStyle = vg;
    c2.fillRect(0, 0, W, H);
  }

  /* ---------- 兔子场所：深棕竖直木纹地板（按 29.8s 实拍视频取样） ----------
     取样底色 #28170D；木板竖直排列、板缝 1.5px，板内是沿 y 方向缓慢起伏的细纹，
     加少量横向端缝与木节。一次性画进离屏 canvas 缓存，运行时只 drawImage。 */
  function paintRabbitFloor(c2, W, H) {
    const bg = c2.createLinearGradient(0, 0, W * 0.35, H);
    bg.addColorStop(0, "#2c1a0e");
    bg.addColorStop(0.55, "#211309");
    bg.addColorStop(1, "#160b05");
    c2.fillStyle = bg; c2.fillRect(0, 0, W, H);

    const cols = Math.max(7, Math.round(W / 46));
    const cw = W / cols;
    const PAL = ["#33200f", "#3a2512", "#2c1b0c", "#402914", "#2a180b", "#37220f"];
    for (let c = 0; c < cols; c++) {
      const x = c * cw;
      c2.fillStyle = PAL[Math.floor(Math.random() * PAL.length)];
      c2.fillRect(x, 0, cw - 1.6, H);
      // 板面左右明暗（立体感）
      const vg = c2.createLinearGradient(x, 0, x + cw, 0);
      vg.addColorStop(0, "rgba(0,0,0,.24)");
      vg.addColorStop(0.38, "rgba(255,196,120,.055)");
      vg.addColorStop(1, "rgba(0,0,0,.20)");
      c2.fillStyle = vg; c2.fillRect(x, 0, cw - 1.6, H);
      // 竖直木纹：深/浅交替，缓慢起伏
      for (let i = 0; i < 9; i++) {
        const gx = x + 3 + Math.random() * (cw - 7);
        const amp = 0.8 + Math.random() * 2.6;
        c2.strokeStyle = Math.random() < 0.52 ? "rgba(12,5,2,.30)" : "rgba(255,190,110,.06)";
        c2.lineWidth = 0.6 + Math.random() * 1.3;
        c2.beginPath(); c2.moveTo(gx, -10);
        for (let y = 0; y <= H + 20; y += 52) c2.lineTo(gx + Math.sin((y + i * 29) * 0.013) * amp, y);
        c2.stroke();
      }
      // 竖缝 + 偶尔的横向端缝
      c2.fillStyle = "rgba(8,3,1,.62)"; c2.fillRect(x + cw - 1.6, 0, 1.6, H);
      const jy = rand(0, H);
      c2.fillStyle = "rgba(8,3,1,.42)"; c2.fillRect(x, jy, cw - 1.6, 1.4);
      c2.fillStyle = "rgba(255,190,110,.035)"; c2.fillRect(x, jy + 1.4, cw - 1.6, 1);
      // 木节
      if (Math.random() < 0.28) {
        const kx = x + cw * (0.25 + Math.random() * 0.5), ky = rand(0, H);
        const kg = c2.createRadialGradient(kx, ky, 0, kx, ky, cw * 0.30);
        kg.addColorStop(0, "rgba(12,5,1,.55)");
        kg.addColorStop(0.6, "rgba(40,20,6,.24)");
        kg.addColorStop(1, "rgba(0,0,0,0)");
        c2.fillStyle = kg;
        c2.beginPath(); c2.ellipse(kx, ky, cw * 0.28, cw * 0.52, 0, 0, Math.PI * 2); c2.fill();
      }
    }
    // 中心一点暖光 + 四周压暗
    const warm = c2.createRadialGradient(W * 0.5, H * 0.46, 0, W * 0.5, H * 0.46, Math.max(W, H) * 0.62);
    warm.addColorStop(0, "rgba(255,170,90,.06)");
    warm.addColorStop(1, "rgba(0,0,0,0)");
    c2.fillStyle = warm; c2.fillRect(0, 0, W, H);
    const vg2 = c2.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.18, W * 0.5, H * 0.5, Math.max(W, H) * 0.78);
    vg2.addColorStop(0, "rgba(0,0,0,0)"); vg2.addColorStop(1, "rgba(0,0,0,.34)");
    c2.fillStyle = vg2; c2.fillRect(0, 0, W, H);
  }

  /* ---------- 荧光瓢虫场所：深色枯叶覆盖物地面（按 瓢虫1.mp4 逐帧取样） ----------
     底色 #2a1c11；一层压一层的树皮碎块 + 大量细碎麦秸/松针（暖褐到浅沙色），
     零星小石子。全部静态内容一次性画进离屏缓存，运行时只 drawImage。 */
  function paintMulch(c2, W, H) {
    const bg = c2.createLinearGradient(0, 0, W * 0.28, H);
    bg.addColorStop(0, "#3b2918");
    bg.addColorStop(0.45, "#2f2013");
    bg.addColorStop(1, "#1d120a");
    c2.fillStyle = bg; c2.fillRect(0, 0, W, H);

    // 大块明暗斑：让地面不是一片死平
    for (let i = 0; i < 26; i++) {
      const x = rand(0, W), y = rand(0, H), r = rand(Math.min(W, H) * 0.08, Math.min(W, H) * 0.34);
      const g = c2.createRadialGradient(x, y, 0, x, y, r);
      const lite = Math.random() < 0.5;
      g.addColorStop(0, lite ? "rgba(120,84,48,.13)" : "rgba(0,0,0,.20)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      c2.fillStyle = g;
      c2.beginPath(); c2.ellipse(x, y, r, r * rand(0.5, 1.0), rand(0, 3.14), 0, Math.PI * 2); c2.fill();
    }

    // 树皮碎块：扁平多边形，深浅交错
    const BARK = ["#3d2a19", "#46301c", "#2f2013", "#52381f", "#3a2717", "#5c4024", "#241708"];
    for (let i = 0; i < Math.round(W * H / 2600); i++) {
      const x = rand(0, W), y = rand(0, H);
      const len = rand(10, 34), wid = rand(3, 9), ang = rand(0, Math.PI);
      c2.save();
      c2.translate(x, y); c2.rotate(ang);
      c2.fillStyle = BARK[Math.floor(rand(0, BARK.length))];
      c2.globalAlpha = rand(0.35, 0.8);
      c2.beginPath();
      c2.moveTo(-len / 2, -wid / 2);
      c2.lineTo(len / 2, -wid / 2 + rand(-1.5, 1.5));
      c2.lineTo(len / 2 + rand(-2, 2), wid / 2);
      c2.lineTo(-len / 2 + rand(-2, 2), wid / 2 + rand(-1.5, 1.5));
      c2.closePath(); c2.fill();
      // 一侧受光边
      c2.strokeStyle = "rgba(190,146,94,.16)"; c2.lineWidth = 0.8;
      c2.beginPath(); c2.moveTo(-len / 2, -wid / 2); c2.lineTo(len / 2, -wid / 2); c2.stroke();
      c2.restore();
    }
    c2.globalAlpha = 1;

    // 细碎麦秸/松针：视频里最抢眼的质感，数量多、颜色从暖褐到浅沙
    const STRAW = ["#6b4a2c", "#7d5834", "#8f6a41", "#5a3d24", "#a07a4c", "#4a321e", "#b08a58", "#c39a63", "#8a6238"];
    const nStraw = Math.min(760, Math.round(W * H / 430));
    for (let i = 0; i < nStraw; i++) {
      const x = rand(0, W), y = rand(0, H);
      const len = rand(6, 30);
      // 大部分横向铺，少数斜插/竖插
      const ang = Math.random() < 0.72 ? rand(-0.55, 0.55) : rand(0, Math.PI);
      const dx = Math.cos(ang) * len / 2, dy = Math.sin(ang) * len / 2;
      const bend = rand(-3, 3);
      c2.strokeStyle = STRAW[Math.floor(rand(0, STRAW.length))];
      c2.globalAlpha = rand(0.26, 0.78);
      c2.lineWidth = rand(0.6, 1.9);
      c2.lineCap = "round";
      c2.beginPath();
      c2.moveTo(x - dx, y - dy);
      c2.quadraticCurveTo(x + bend, y + bend * 0.4, x + dx, y + dy);
      c2.stroke();
    }
    c2.globalAlpha = 1;

    // 几根弯曲小枝
    for (let i = 0; i < Math.max(4, Math.round(W / 150)); i++) {
      const x = rand(0, W), y = rand(0, H), len = rand(18, 46);
      c2.strokeStyle = "rgba(88,60,34,.75)";
      c2.lineWidth = rand(1.4, 2.6);
      c2.lineCap = "round";
      c2.beginPath();
      c2.moveTo(x, y);
      c2.quadraticCurveTo(x + rand(-12, 12), y + rand(-10, 10), x + rand(-len, len), y + rand(-len, len) * 0.5);
      c2.stroke();
    }

    // 小石子
    const STONE = ["#5c554a", "#6e6558", "#494238", "#7d7263"];
    for (let i = 0; i < Math.round(W * H / 16000); i++) {
      const x = rand(0, W), y = rand(0, H), r = rand(1.6, 4.6);
      c2.fillStyle = STONE[Math.floor(rand(0, STONE.length))];
      c2.globalAlpha = rand(0.35, 0.75);
      c2.beginPath(); c2.ellipse(x, y, r, r * rand(0.55, 0.9), rand(0, 3.14), 0, Math.PI * 2); c2.fill();
      c2.fillStyle = "rgba(255,240,210,.14)";
      c2.beginPath(); c2.ellipse(x - r * 0.25, y - r * 0.25, r * 0.4, r * 0.24, 0, 0, Math.PI * 2); c2.fill();
    }
    c2.globalAlpha = 1;

    // 中心一点暖光 + 四周压暗（视频里画面中心被玩具照亮，边缘很暗）
    const warm = c2.createRadialGradient(W * 0.5, H * 0.46, 0, W * 0.5, H * 0.46, Math.max(W, H) * 0.60);
    warm.addColorStop(0, "rgba(255,168,96,.10)");
    warm.addColorStop(0.55, "rgba(150,86,40,.035)");
    warm.addColorStop(1, "rgba(0,0,0,0)");
    c2.fillStyle = warm; c2.fillRect(0, 0, W, H);
    const vg2 = c2.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.16, W * 0.5, H * 0.5, Math.max(W, H) * 0.78);
    vg2.addColorStop(0, "rgba(0,0,0,0)"); vg2.addColorStop(1, "rgba(0,0,0,.36)");
    c2.fillStyle = vg2; c2.fillRect(0, 0, W, H);
  }

  /* ---------- 荧光兔子场所：深色木地板（按 兔子1.mp4 取样） ----------
     底色约 #2e1b15 的深红褐，木纹细长、明暗过渡柔和，没有明显板缝；
     横屏下木纹顺着长边走，加几道极淡的板缝和零星木节。全部静态内容一次性画进离屏缓存。 */
  function paintWood(c2, W, H) {
    const bg = c2.createLinearGradient(0, 0, W, H * 0.6);
    bg.addColorStop(0, "#33201a");
    bg.addColorStop(0.45, "#2a1a15");
    bg.addColorStop(1, "#1f1210");
    c2.fillStyle = bg; c2.fillRect(0, 0, W, H);

    // 大块明暗：让地板不是一片死平
    for (let i = 0; i < 22; i++) {
      const x = rand(0, W), y = rand(0, H), r = rand(Math.min(W, H) * 0.12, Math.min(W, H) * 0.45);
      const g = c2.createRadialGradient(x, y, 0, x, y, r);
      const lite = Math.random() < 0.5;
      g.addColorStop(0, lite ? "rgba(110,64,44,.14)" : "rgba(0,0,0,.22)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      c2.fillStyle = g;
      c2.beginPath(); c2.ellipse(x, y, r, r * rand(0.4, 0.8), rand(0, 3.14), 0, Math.PI * 2); c2.fill();
    }

    // 木纹：顺着长边（横向）的长弧线，深浅交错、两端渐隐
    const GRAIN = ["#1a0e0b", "#3a241c", "#4a2e22", "#241510", "#5a3a2a", "#2e1b15"];
    const nGrain = Math.min(520, Math.round(W * H / 700));
    for (let i = 0; i < nGrain; i++) {
      const y = rand(0, H);
      const x0 = rand(-W * 0.2, W * 0.9);
      const len = rand(W * 0.08, W * 0.45);
      const amp = rand(1.5, 7);
      const ph = rand(0, Math.PI * 2);
      c2.strokeStyle = GRAIN[Math.floor(rand(0, GRAIN.length))];
      c2.globalAlpha = rand(0.10, 0.32);
      c2.lineWidth = rand(0.5, 1.8);
      c2.lineCap = "round";
      c2.beginPath();
      const seg = 5;
      for (let k = 0; k <= seg; k++) {
        const u = k / seg;
        const x = x0 + len * u;
        const yy = y + Math.sin(ph + u * rand(2.5, 4.5)) * amp + Math.sin(u * 9 + ph) * 0.6;
        if (k) c2.lineTo(x, yy); else c2.moveTo(x, yy);
      }
      c2.stroke();
    }
    c2.globalAlpha = 1;

    // 极淡的板缝：横向三条左右，几乎看不出，只给地板一点尺度感
    for (let i = 0; i < 3; i++) {
      const y = H * (0.22 + i * 0.30) + rand(-8, 8);
      const g = c2.createLinearGradient(0, y - 3, 0, y + 3);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(0.5, "rgba(0,0,0,.28)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      c2.fillStyle = g; c2.fillRect(0, y - 3, W, 6);
      c2.fillStyle = "rgba(120,70,48,.10)"; c2.fillRect(0, y + 3, W, 1.2);
    }

    // 零星木节
    for (let i = 0; i < Math.max(3, Math.round(W / 260)); i++) {
      const x = rand(0, W), y = rand(0, H), r = rand(5, 12);
      c2.strokeStyle = "rgba(20,10,8,.45)";
      c2.lineWidth = 1.2;
      for (let k = 0; k < 3; k++) {
        c2.beginPath(); c2.ellipse(x, y, r * (1 - k * 0.28), r * 0.55 * (1 - k * 0.28), 0, 0, Math.PI * 2); c2.stroke();
      }
      c2.fillStyle = "rgba(12,6,5,.55)";
      c2.beginPath(); c2.ellipse(x, y, r * 0.22, r * 0.14, 0, 0, Math.PI * 2); c2.fill();
    }

    // 中心一点暖光 + 四周压暗（视频里画面被玩具照亮，边缘很暗）
    const warm = c2.createRadialGradient(W * 0.5, H * 0.5, 0, W * 0.5, H * 0.5, Math.max(W, H) * 0.58);
    warm.addColorStop(0, "rgba(255,190,120,.10)");
    warm.addColorStop(0.55, "rgba(160,96,60,.035)");
    warm.addColorStop(1, "rgba(0,0,0,0)");
    c2.fillStyle = warm; c2.fillRect(0, 0, W, H);
    const vg2 = c2.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.18, W * 0.5, H * 0.5, Math.max(W, H) * 0.80);
    vg2.addColorStop(0, "rgba(0,0,0,0)"); vg2.addColorStop(1, "rgba(0,0,0,.40)");
    c2.fillStyle = vg2; c2.fillRect(0, 0, W, H);
  }

  function drawGroundLayer(ctx, theme) {
    const S = G.scene, W = S.W, H = S.H;
    const dpr = Math.min(G.platform.dpr || 2, 2);
    const key = W + "x" + H + ":" + (S._groundSeed || 0) + ":" + theme + ":" +
      (S.ffRabbit ? "wood" : (S.ffLadybug ? "mulch" : "stone"));
    let cache = groundCache[theme];
    if (!cache || cache.key !== key) {
      const mk = (typeof wx !== "undefined" && wx.createCanvas) ? () => wx.createCanvas() : () => document.createElement("canvas");
      const cv = (cache && cache.cv) || mk();
      const c2 = cv.getContext("2d");
      if (!c2) return;
      cv.width = Math.ceil(W * dpr); cv.height = Math.ceil(H * dpr);
      c2.setTransform(dpr, 0, 0, dpr, 0, 0);
      c2.clearRect(0, 0, W, H);
      if (S.ffLadybug) paintMulch(c2, W, H);     // 荧光瓢虫：深色枯叶覆盖物地面
      else if (S.ffRabbit) paintWood(c2, W, H);  // 荧光兔子：深色木地板
      else paintStone(c2, W, H, G.platform.S || 1);   // 第一版荧光：深色石板地
      cache = groundCache[theme] = { cv, ctx: c2, key };
    }
    ctx.drawImage(cache.cv, 0, 0, W, H);
  }

  function drawPool(ctx, t) {
    const S = G.scene, W = S.W, H = S.H;
    drawGroundLayer(ctx, 0);
    // 四周再压一层暗角（石板地边缘明显更暗）
    const vg = ctx.createRadialGradient(W * 0.5, H * 0.46, Math.min(W, H) * 0.16, W * 0.5, H * 0.5, Math.max(W, H) * 0.74);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,.42)");
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    // 环境萤尘：微光点缓漂 + 呼吸（画在暗角之上，像夜里的浮尘）
    (S.dust || []).forEach(d => {
      const x = ((d.x + t * d.sp) % (W + 40)) - 20;
      const y = d.y + Math.sin(t * 0.4 + d.ph) * 6;
      const a = d.a * (0.55 + 0.45 * Math.sin(t * d.br + d.ph * 2));
      ctx.fillStyle = "rgba(" + (d.c || "214,255,172") + "," + Math.max(0, a).toFixed(3) + ")";
      ctx.beginPath(); ctx.arc(x, y, d.r, 0, Math.PI * 2); ctx.fill();
    });
  }

  /* ============ 蝌蚪快跑 · 白纸墨影 ============
     纯白 #ffffff 是唯一底色，黑色剪影直接压在上面（对比度 21:1）。
     只做一件事：贴边极淡渐暗（约 4.5% 黑）标出可玩边界（中间的 1px 内框已移除）。
     不做纸纹/噪点——任何纹理都会让「黑蝌蚪」看起来是脏点。 */
  function drawPaper(ctx, t) {
    const S = G.scene, W = S.W, H = S.H;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
    /* 贴边渐暗：只在外沿 4% 内收一点点灰（≤3%），中心 96% 保持纯白 #ffffff。
       渐变对象按画布尺寸缓存——每帧新建全屏渐变在低端机上会白掉 1–2ms。 */
    if (!S._paperVg || S._paperVgW !== W || S._paperVgH !== H) {
      const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.34,
        W / 2, H / 2, Math.max(W, H) * 0.76);
      vg.addColorStop(0, "rgba(16,18,22,0)");
      vg.addColorStop(0.82, "rgba(16,18,22,.008)");
      vg.addColorStop(1, "rgba(16,18,22,.030)");
      S._paperVg = vg; S._paperVgW = W; S._paperVgH = H;
    }
    ctx.fillStyle = S._paperVg; ctx.fillRect(0, 0, W, H);
    // 中间的白色框线已移除：只保留贴边渐暗作为可玩边界暗示，不再画 1px 内框。
  }

  function drawPond(ctx, t) {
    const S = G.scene, W = S.W, H = S.H;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#0b2b34"); g.addColorStop(0.45, "#12414a"); g.addColorStop(1, "#08222b");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // 水面高光条：横向缓移，制造"水面在动"的底噪
    (S.glints || []).forEach(gl => {
      const x = ((gl.x + t * gl.sp) % (W + gl.w)) - gl.w / 2;
      const y = gl.y + Math.sin(t * 0.5 + gl.ph) * 3;
      ctx.fillStyle = "rgba(190,240,225," + gl.a.toFixed(3) + ")";
      ctx.beginPath(); ctx.ellipse(x, y, gl.w / 2, 2.2, 0, 0, Math.PI * 2); ctx.fill();
    });
    // 芦苇剪影（贴边，弱对比）
    (S.reeds || []).forEach(r => {
      const sway = Math.sin(t * 0.7 + r.ph) * 5;
      ctx.strokeStyle = "rgba(6,26,28,.62)"; ctx.lineWidth = 3; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(r.x, r.y);
      ctx.quadraticCurveTo(r.x + sway * 0.4, r.y - r.h * 0.6, r.x + sway, r.y - r.h);
      ctx.stroke();
    });
    // 小浮萍
    (S.duckweed || []).forEach(d => {
      ctx.save();
      ctx.translate(d.x + Math.sin(t * 0.6 + d.ph) * 4, d.y);
      ctx.rotate(d.rot);
      ctx.fillStyle = "rgba(58,122,84,.55)";
      for (let i = 0; i < d.n; i++) {
        const a = i / d.n * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(Math.cos(a) * d.r * 0.7, Math.sin(a) * d.r * 0.32, d.r * 0.55, d.r * 0.26, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });
    // 荷叶：先画上排（远），再画下排（近），远的被近的遮住更自然
    (S.pads || []).slice().sort((a, b) => a.y - b.y).forEach(p => drawPad(ctx, p, t));
    // 睡莲
    (S.lilies || []).forEach(l => {
      const r = l.r * (1 + Math.sin(t * 1.1 + l.ph) * 0.04);
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2 + l.ph * 0.2;
        ctx.fillStyle = l.c;
        ctx.beginPath();
        ctx.ellipse(l.x + Math.cos(a) * r * 0.52, l.y + Math.sin(a) * r * 0.24, r * 0.5, r * 0.24, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "#ffe9a8";
      ctx.beginPath(); ctx.arc(l.x, l.y, r * 0.24, 0, Math.PI * 2); ctx.fill();
    });
    // 荧光：呼吸 + 慢漂
    (S.pondDust || []).forEach(d => {
      let y = (d.y - t * d.sp) % (H + 40);
      if (y < 0) y += H + 40;
      const x = d.x + Math.sin(t * 0.5 + d.ph) * d.amp;
      const a = 0.16 + 0.14 * Math.sin(t * 1.5 + d.ph);
      if (a <= 0.02) return;
      const rg = ctx.createRadialGradient(x, y, 0, x, y, d.r * 4.2);
      rg.addColorStop(0, "rgba(" + d.hue + "," + (a * 0.8).toFixed(2) + ")");
      rg.addColorStop(1, "rgba(" + d.hue + ",0)");
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(x, y, d.r * 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(" + d.hue + "," + a.toFixed(2) + ")";
      ctx.beginPath(); ctx.arc(x, y, d.r, 0, Math.PI * 2); ctx.fill();
    });
    // 顶部压暗（HUD 区可读）+ 四周暗角
    const tg = ctx.createLinearGradient(0, 0, 0, H * 0.28);
    tg.addColorStop(0, "rgba(0,0,0,.42)"); tg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = tg; ctx.fillRect(0, 0, W, H * 0.28);
    const vg = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.24, W * 0.5, H * 0.5, Math.max(W, H) * 0.8);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,.42)");
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }

  /* 荷叶布景生成：stage < 4 是 3×2 固定 6 片；stage ≥ 4「换场」改为贴叶生长的随机连片布叶
     （20 片左右、中间汇集两边稀疏、允许轻微重叠），其中 3 片小叶被青蛙踩到会沉没且不再浮起；
     padNeighborDist = 相邻叶间距，供第④阶段「周边 2 片叶距离内任选落点」使用。 */
  G.rebuildFrogPads = (stage) => {
    const S = G.scene;
    if (!S || S.type !== "frog") return;
    const W = S.W, H = S.H;
    const b = G.bounds();
    const R0 = G.clamp(Math.min(W, H) * 0.13, 44, 84);
    const roam = stage >= 4;
    const pads = [];
    const makePad = (x, y, r, tone) => ({
      x, y, bx: x, by: y, r,
      rot: rand(-0.16, 0.16),
      notch: rand(0, Math.PI * 2),
      tone,
      ph: rand(0, Math.PI * 2),
      hint: 0, swayT: 0, swayAmt: 0,
      drift: {
        ax: rand(0.16, 0.30), ay: rand(0.11, 0.22),
        px: rand(0, Math.PI * 2), py: rand(0, Math.PI * 2),
        ampX: rand(7, 16), ampY: rand(4, 9)
      },
      sink: 0, sinkState: "float", sinkT: 0,
      small: false, gone: false
    });
    if (roam) {
      /* ④ 换场：随机撒点密集布叶，相邻叶允许轻微重叠（叶与叶尽量挨着，像连片荷塘），
         大小自然混排；再随机挑 3 片压成小叶。横竖屏都按可用区自适应，不怕比例差。 */
      const target = 20;
      let guard = 0;
      while (pads.length < target && guard < 900) {
        guard++;
        const r = R0 * rand(0.80, 1.38);
        if (b.w < r * 1.35 || b.h < r * 0.75) continue;
        // 贴叶生长：大部分新叶沿已有叶边缘落位（椭圆纵向按 0.42 压缩），
        // 放不下再全局随机——叶子自然连成片，而不是均匀撒一地
        let x = 0, y = 0, okPos = false;
        for (let t = 0; t < 8 && !okPos; t++) {
          if (pads.length && Math.random() < 0.8) {
            const q = pads[Math.floor(rand(0, pads.length))];
            const ang = rand(0, Math.PI * 2);
            const d = 0.97 * (r + q.r);
            x = q.bx + Math.cos(ang) * d;
            y = q.by + Math.sin(ang) * d * 0.42;
          } else {
            // 中间汇集：x 用两个均匀随机取平均（三角分布），主簇压在中央 0.16~0.84
            const xn = (rand(0, 1) + rand(0, 1)) / 2;
            x = b.x + b.w * (0.16 + 0.68 * xn);
            y = b.y + rand(r * 0.34, b.h - r * 0.34);
          }
          if (x < b.x + r * 0.55 || x > b.x + b.w - r * 0.55) continue;
          if (y < b.y + r * 0.30 || y > b.y + b.h - r * 0.30) continue;
          // 叶子是扁椭圆（纵向半高 ≈ 0.42r）：间距按椭圆归一化算，纵向也能贴着排
          if (pads.every(p => Math.hypot(x - p.bx, (y - p.by) / 0.42) >= (r + p.r) * 0.92)) okPos = true;
        }
        if (!okPos) continue;
        pads.push(makePad(x, y, r, (y - b.y) / b.h > 0.52 ? 1 : 0));
      }
      // 两边稀疏：左右边缘各点缀 1 片（放得下才放），主簇不外溢
      [[0.055, 0.45], [0.945, 0.55]].forEach(([cx, ry]) => {
        for (let t = 0; t < 20; t++) {
          const r = R0 * rand(0.72, 0.95);
          const x = b.x + b.w * cx + rand(-b.w * 0.02, b.w * 0.02);
          const y = b.y + b.h * ry + rand(-b.h * 0.10, b.h * 0.10);
          if (x < b.x + r * 0.55 || x > b.x + b.w - r * 0.55) continue;
          if (y < b.y + r * 0.30 || y > b.y + b.h - r * 0.30) continue;
          if (!pads.every(p => Math.hypot(x - p.bx, (y - p.by) / 0.42) >= (r + p.r) * 0.92)) continue;
          pads.push(makePad(x, y, r, 1));
          break;
        }
      });
      // 补密：给近邻数为 0 的孤立叶旁边再补一片小一点的叶，保证整片荷塘没有"孤岛"
      for (let pass = 0; pass < 2 && pads.length < target + 3; pass++) {
        const lonely = pads.filter(p => pads.every(q => q === p ||
          Math.hypot(p.bx - q.bx, (p.by - q.by) / 0.42) > (p.r + q.r) * 1.25));
        for (const q of lonely) {
          if (pads.length >= target + 3) break;
          for (let t = 0; t < 30; t++) {
            const r = R0 * rand(0.70, 0.95);
            const ang = rand(0, Math.PI * 2);
            const d = 0.96 * (r + q.r);
            const x = q.bx + Math.cos(ang) * d;
            const y = q.by + Math.sin(ang) * d * 0.42;
            if (x < b.x + r * 0.55 || x > b.x + b.w - r * 0.55) continue;
            if (y < b.y + r * 0.30 || y > b.y + b.h - r * 0.30) continue;
            if (!pads.every(p => Math.hypot(x - p.bx, (y - p.by) / 0.42) >= (r + p.r) * 0.92)) continue;
            pads.push(makePad(x, y, r, (y - b.y) / b.h > 0.52 ? 1 : 0));
            break;
          }
        }
      }
      const idx = pads.map((_, i) => i);
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(rand(0, i + 1));
        const tmp = idx[i]; idx[i] = idx[j]; idx[j] = tmp;
      }
      idx.slice(0, Math.min(3, pads.length)).forEach(i => {
        pads[i].small = true; pads[i].r = R0 * rand(0.48, 0.62);
      });
    } else {
      const cols = [0.17, 0.50, 0.83], rows = [0.22, 0.66];
      rows.forEach((ry, ri) => {
        cols.forEach(cx => {
          const near = ri === rows.length - 1;
          const j = 0.012;
          const bx = b.x + (cx + rand(-j, j)) * b.w;
          const by = b.y + (ry + rand(-j * 1.6, j * 1.6)) * b.h;
          pads.push(makePad(bx, by, R0 * (near ? rand(1.0, 1.07) : rand(0.92, 1.0)), near ? 1 : 0));
        });
      });
    }
    S.pads = pads;
    // 相邻叶间距：取两两距离的低四分位，作为「1 片叶距离」
    const ds = [];
    for (let i = 0; i < pads.length; i++) {
      for (let j = i + 1; j < pads.length; j++) ds.push(Math.hypot(pads[i].x - pads[j].x, pads[i].y - pads[j].y));
    }
    ds.sort((a, c) => a - c);
    S.padNeighborDist = ds.length ? ds[Math.floor(ds.length * 0.25)] : 160;
    // 睡莲重新摆放（避开新荷叶），换场时多摆一朵
    S.lilies = [];
    for (let i = 0; i < (roam ? 3 : 2); i++) {
      for (let attempt = 0; attempt < 30; attempt++) {
        const lx = rand(b.x + b.w * 0.12, b.x + b.w * 0.88);
        const ly = rand(b.y + b.h * 0.34, b.y + b.h * 0.92);
        const clear = pads.every(p => Math.hypot(lx - p.x, (ly - p.y) / 0.45) > p.r * 1.25);
        const apart = S.lilies.every(l => Math.hypot(lx - l.x, ly - l.y) > 90);
        if (!clear || !apart) continue;
        S.lilies.push({
          x: lx, y: ly, r: rand(15, 22), ph: rand(0, Math.PI * 2),
          c: i === 0 ? "#f7c9dc" : "#f6e7f0"
        });
        break;
      }
    }
  };

  /* ===== 青蛙跳：荷叶的漂浮 / 沉浮 / 载蛙 =====
     每帧由主循环调用（不限玩法状态，结算页背景里的荷叶也继续漂）。 */
  G.padsUpdate = (dt, t) => {
    const S = G.scene;
    if (!S || S.type !== "frog" || !S.pads) return;
    S.pads.forEach(p => {
      // 1) 缓慢漂流：两条不同周期的正弦叠加，像被水面环流缓缓推着走
      const d = p.drift || (p.drift = { ax: 0.22, ay: 0.16, px: 0, py: 0, ampX: 10, ampY: 6 });
      p.x = p.bx + Math.sin(t * d.ax + d.px) * d.ampX + Math.sin(t * 0.11 + d.px * 1.7) * d.ampX * 0.32;
      p.y = p.by + Math.sin(t * d.ay + d.py) * d.ampY;
      // 2) 沉浮状态机：被三只青蛙压沉 → 没入水里 1.5s → 缓缓浮起
      if (p.sinkState === "sinking") {
        p.sinkT += dt;
        p.sink = Math.min(1, p.sinkT / 0.55);
        if (p.sink >= 1) { p.sinkState = p.gone ? "gone" : "sunk"; p.sinkT = 0; }
      } else if (p.sinkState === "sunk") {
        p.sinkT += dt;
        if (p.sinkT >= 1.5) { p.sinkState = "rising"; p.sinkT = 0; }
      } else if (p.sinkState === "rising") {
        p.sinkT += dt;
        const k = Math.min(1, p.sinkT / 0.95);
        p.sink = Math.pow(1 - k, 3);                  // 缓出：先快后慢地浮回水面
        if (k >= 1) {
          p.sink = 0; p.sinkState = "float"; p.sinkT = 0;
          G.padSplash(p.x, p.y, p.r * 0.92, false);   // 浮回水面时漾开一圈
        }
      }
    });
  };

  /* 池塘水花：沿荷叶边缘溅起一圈水珠 + 贴水面的扁椭圆波纹（俯视透视，正圆会像肥皂泡） */
  G.padSplash = (x, y, r, strong) => {
    const R = Math.max(10, r || 24);
    const n = strong ? 20 : 11;
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const rr = R * rand(0.86, 1.16);
      PUSH(fx.droplets, {
        x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr * 0.44,
        vx: Math.cos(a) * rand(60, 190), vy: Math.sin(a) * rand(20, 80) - rand(90, strong ? 230 : 170),
        r: rand(1.8, strong ? 4.4 : 3.4), life: rand(0.4, 0.82),
        c0: "#ffffff", c1: "#dcffef", c2: "rgba(130,220,205,.35)"
      }, 90);
    }
    // 贴水面的扁圆波纹：从叶缘向外扩散两圈
    PUSH(fx.shockwaves, { x, y, r: R * 0.94, life: 0.75, speed: strong ? 170 : 120, w: strong ? 2.4 : 1.8, color: "rgba(206,255,236,.8)", flat: true }, 12);
    PUSH(fx.shockwaves, { x, y, r: R * 0.58, life: 0.95, speed: strong ? 90 : 62, w: 1.4, color: "rgba(170,240,222,.55)", flat: true }, 12);
    if (strong) {
      PUSH(fx.ripples, { x, y, r: R * 0.9, life: 1, color: "rgba(206,255,236,.85)", big: true, flat: true }, 30);
    }
  };

  /* 荷叶座位：三只青蛙同叶时错开摆放，避免完全重叠（0 叶心 / 1 左 / 2 右） */
  G.padSlotPos = (p, slot) => {
    const r = p ? p.r : 48;
    if (slot === 1) return { dx: -r * 0.42, dy: r * 0.10 };
    if (slot === 2) return { dx: r * 0.42, dy: -r * 0.04 };
    return { dx: 0, dy: -r * 0.05 };
  };
  /* 叶上已落定的青蛙（占着座位） */
  G.padOccupants = (idx) => (G.preys || []).filter(f =>
    f.type === "frog" && f.padIdx === idx && f.slot >= 0 &&
    f.fState !== "drown" && !(f.vanishT > 0) && !(f.rspT > 0));
  /* 找空座位；includeLeaping=true 时把"正跳向这片叶"的青蛙也视为占位，避免两只同时落同一点 */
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
  /* 三只同叶 → 荷叶被压沉，叶上的青蛙一起落水 */
  G.padSink = (idx) => {
    const S = G.scene;
    const p = S && S.pads && S.pads[idx];
    if (!p || p.sinkState !== "float") return;
    p.gone = !!p.small;      // ④ 换场的小荷叶：一踩就沉，不再浮起
    p.sinkState = "sinking"; p.sinkT = 0;
    G.padSplash(p.x, p.y, p.r * 1.08, true);
    (G.preys || []).forEach(f => {
      if (f.type === "frog" && f.padIdx === idx && f.slot >= 0 && f.startDrown) f.startDrown(p);
    });
  };

  /* 单片荷叶：水下投影 + 叶面双色 + 叶缘缺口 + 叶脉 + 落点预兆光圈 */
  function drawPad(ctx, p, t) {
    const sway = p.swayAmt > 0 ? Math.sin(t * 11) * p.swayAmt : 0;
    if (p.swayAmt > 0) p.swayAmt = Math.max(0, p.swayAmt - 0.09 * ((G.lastDt || 0.016) / 0.016));   // 被拍后约 0.7s 停止晃动（dt 缩放：高刷屏衰减不加速）
    const y = p.y + sway + Math.sin(t * 0.9 + p.ph) * 1.5;
    const sinkK = p.sink || 0;
    if (sinkK >= 0.995) return;                       // 完全没入水下：这一帧不画叶片
    const rx = p.r, ry = p.r * 0.42;
    ctx.save();
    // 下沉：叶片整体往下移、缩小、变暗（水越深越看不清），浮回时反向
    ctx.globalAlpha = 1 - sinkK * 0.88;
    ctx.translate(p.x, y + sinkK * p.r * 1.05);
    const padSc = 1 - sinkK * 0.16;
    ctx.scale(padSc, padSc);
    // 水下投影（荷叶浮在水面，边缘一圈暗）
    ctx.fillStyle = "rgba(3,22,26,.42)";
    ctx.beginPath(); ctx.ellipse(3, ry * 0.62, rx * 1.04, ry * 1.06, 0, 0, Math.PI * 2); ctx.fill();
    // 叶面
    ctx.fillStyle = p.tone ? "#37955a" : "#2d7350";
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    // 受光面（偏上）
    ctx.fillStyle = p.tone ? "#4bb074" : "#3c8560";
    ctx.beginPath(); ctx.ellipse(0, -ry * 0.16, rx * 0.9, ry * 0.72, 0, 0, Math.PI * 2); ctx.fill();
    // 叶缘高光：把荷叶从深水里"托"起来，避免看着像贴纸
    ctx.strokeStyle = "rgba(190,244,214,.14)"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.ellipse(0, 0, rx * 0.99, ry * 0.99, 0, 0, Math.PI * 2); ctx.stroke();
    // 叶缘缺口（V 形通到叶心，用半透明水色挖掉一个楔子）
    const na = p.notch, nw2 = p.r * 0.118;
    ctx.fillStyle = "rgba(9,38,46,.58)";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(na - nw2) * rx * 1.02, Math.sin(na - nw2) * ry * 1.02);
    ctx.lineTo(Math.cos(na + nw2) * rx * 1.02, Math.sin(na + nw2) * ry * 1.02);
    ctx.closePath(); ctx.fill();
    // 叶脉：从叶心放射
    ctx.strokeStyle = "rgba(8,44,34,.34)"; ctx.lineWidth = 1.2;
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2;
      if (Math.abs(((a - na + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.34) continue;
      ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * rx * 0.94, Math.sin(a) * ry * 0.94);
      ctx.stroke();
    }
    // 落点预兆光圈：青蛙蓄力末尾点亮，起跳后 420ms 内自然淡出
    const dt = p.hint ? (performance.now() - p.hint) : 9999;
    if (dt < 420) {
      const k = 1 - dt / 420;
      const pulse = 1 + Math.sin(performance.now() / 110) * 0.03;
      ctx.strokeStyle = "rgba(255,214,102," + (0.85 * k).toFixed(2) + ")";
      ctx.lineWidth = 2.4;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 1.1 * pulse, ry * 1.16 * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  /* 拍偏/落水时荷叶轻晃（场景侧反馈，不影响逻辑） */
  G.padSway = (x, y) => {
    const S = G.scene;
    if (!S || !S.pads) return;
    S.pads.forEach(p => {
      if (Math.hypot(x - p.x, y - p.y) < p.r * 1.25) p.swayAmt = 4;
    });
  };

  /* ================= 粒子特效 ================= */
  const fx = {
    bubbles: [], dust: [], pollen: [], scales: [], sparks: [], ripples: [],
    trails: [], scorches: [], petals: [], paws: [], floats: [], ambientT: 0,
    droplets: [], shockwaves: [], flash: 0, confetti: [], shower: [], glows: [],
    starTrail: []
  };
  G.fx = fx;
  const PUSH = (arr, o, cap) => { arr.push(o); if (arr.length > cap) arr.splice(0, arr.length - cap); };

  /* 兔子跑动时身后偶尔冒一颗小星：视频里是一颗若隐若现的黄星，不是密集拖尾。
     借 droplets 的 star 渲染，给一点向上的初速，0.3s 内明灭。 */
  G.emberTrail = (x, y) => {
    PUSH(fx.droplets, {
      x: x + rand(-5, 5), y: y + rand(-5, 5),
      vx: rand(-10, 10), vy: rand(-90, -50),
      r: rand(4.5, 6.5), life: rand(0.30, 0.45),
      star: true, rot: rand(0, Math.PI * 2), spin: rand(-3, 3),
      c1: Math.random() < 0.35 ? "#fff6b0" : "#ffe36a",
      edge: "rgba(120,70,0,.32)"
    }, 60);
  };
  /* 荧光瓢虫的地面拖痕：不像小虫那样往上飘火星，而是一小团暖橙光留在枯叶上慢慢暗掉。
     视频里瓢虫走过的地方会留下一条很淡的橙色光带。 */
  G.ladybugTrail = (x, y) => {
    PUSH(fx.glows, {
      x: x + rand(-5, 5), y: y + rand(-3, 6),
      r: rand(20, 32), life: rand(0.9, 1.5), max: 1.5,
      c: Math.random() < 0.3 ? "255,206,140" : "255,150,64"
    }, 46);
  };
  /* 荧光兔子跑动时身后撒的橙色小星：留在原地、轻轻闪烁、约 1s 内淡出。
     视频里星星大小不一（大的约 10px、小的约 3px，592 宽），沿路径每隔一段落一颗。 */
  G.rabbitTrail = (x, y) => {
    PUSH(fx.starTrail, {
      x: x + rand(-6, 6), y: y + rand(-6, 6),
      r: Math.random() < 0.35 ? rand(7, 11) : rand(2.5, 6),
      life: rand(0.75, 1.2), max: 1.2,
      rot: rand(0, Math.PI * 2), tw: rand(5, 9), ph: rand(0, Math.PI * 2),
      c: Math.random() < 0.3 ? "#FFD24A" : "#FFA63A"
    }, 40);
  };

  G.bubbleBurst = (x, y, n) => { for (let i = 0; i < n; i++) PUSH(fx.bubbles, { x: x + rand(-14, 14), y: y + rand(-10, 10), r: rand(3, 8), vy: rand(-70, -30), vx: rand(-20, 20), life: rand(0.5, 1) }, 60); };
  G.dustBurst = (x, y, n) => { for (let i = 0; i < n; i++) PUSH(fx.dust, { x, y, vx: rand(-55, 55), vy: rand(-60, -8), r: rand(3, 7), life: rand(0.4, 0.8) }, 60); };
  G.pollenBurst = (x, y, n) => { for (let i = 0; i < n; i++) PUSH(fx.pollen, { x: x + rand(-12, 12), y: y + rand(-12, 12), vx: rand(-24, 24), vy: rand(-34, -6), r: rand(1.5, 3.4), life: rand(0.7, 1.4) }, 80); };
  G.scalesBurst = (x, y, n) => { for (let i = 0; i < n; i++) PUSH(fx.scales, { x, y, vx: rand(-20, 20), vy: rand(4, 26), r: rand(1, 2.4), life: rand(0.6, 1.3) }, 60); };
  /* 兔子被拍中：视频里是一簇橙/蓝/黄/红的实心五角星先聚团、再散成小星点飘走。
     只有命中瞬间出现，不做周边常驻星装饰。 */
  const RB_STAR_COLORS = ["#FF8A1E", "#2E9BFF", "#FFD21E", "#FF3B30", "#FFB03A", "#4FB8FF"];
  G.lightPop = (x, y, big, species, size) => {
    const lady = species === "ladybug";
    // 星星大小跟着被拍的玩具体型走（兔子/瓢虫缩小 40% 后星星不再比身体还大）；
    // 以兔子原体型 sc=1.15 为基准 1.0，夹在 0.55–1.3，手机/平板都不过大过小
    const k = Math.max(0.55, Math.min(1.3, (size || 1.15) / 1.15));
    const bunny = species === "rabbit";          // 荧光兔子：视频结尾是一圈更大的橙/蓝大星星
    const n = bunny ? 26 : (lady ? 20 : (big ? 16 : 12));
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(95, bunny ? 380 : ((big || lady) ? 320 : 255));
      PUSH(fx.droplets, {
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(10, 55),
        r: rand(10, bunny ? 30 : ((big || lady) ? 24 : 18)) * k, life: rand(0.45, 0.80),
        star: true, rot: rand(0, Math.PI * 2), spin: rand(-3.5, 3.5),
        c1: RB_STAR_COLORS[i % RB_STAR_COLORS.length],
        edge: "rgba(78,32,8,.55)"
      }, 90);
    }
    // 随后散开的细碎小星（视频 21.2s 那一帧）
    for (let i = 0; i < (bunny ? 22 : (lady ? 16 : (big ? 12 : 9))); i++) {
      const a = rand(0, Math.PI * 2), sp = rand(120, 330);
      PUSH(fx.droplets, {
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(0, 60),
        r: rand(4.0, bunny ? 12 : (lady ? 10 : 8.0)) * k, life: rand(0.50, 0.90),
        star: true, rot: rand(0, Math.PI * 2), spin: rand(-5, 5),
        c1: RB_STAR_COLORS[(i + 2) % RB_STAR_COLORS.length],
        edge: "rgba(78,32,8,.40)"
      }, 90);
    }
    if (lady || bunny) {
      // 瓢虫被点中：身下那团暖橙光先炸开（视频里最后一秒的亮橙闪），再落星星
      PUSH(fx.shockwaves, { x, y, r: 10 * k, life: 0.45, speed: (bunny ? 320 : 260) * k, w: 26 * k, color: bunny ? "rgba(255,200,110,.60)" : "rgba(255,176,96,.55)", glow: true }, 12);
    }
    fx.flash = Math.max(fx.flash, bunny ? 0.17 : ((big || lady) ? 0.14 : 0.09));
  };
  /* ---------- 换关特效：视频 15.0s 那一下是"满屏金色火花爆散" ---------- */
  G.goldShower = () => {
    const W = G.platform.W / (G.platform.S || 1), H = G.platform.H / (G.platform.S || 1);
    for (let i = 0; i < 110; i++) {
      PUSH(fx.shower, {
        x: rand(0, W), y: rand(0, H),
        vx: rand(-16, 16), vy: rand(-34, -4),
        r: rand(1.0, 3.4), life: rand(0.55, 1.55),
        tw: rand(7, 16), ph: rand(0, Math.PI * 2),
        c: Math.random() < 0.22 ? "#fff4d2" : (Math.random() < 0.5 ? "#ffc45c" : "#ff9a32")
      }, 220);
    }
    fx.flash = Math.max(fx.flash, 0.12);
  };
  /* 自动切换动物与背景：火花 + 1.1s 整屏交叉淡入，完成时同步换动物动作 */
  G.poolShiftTheme = () => {
    const S = G.scene;
    if (!S || S.type !== "pool" || !S.poolMix || S.poolShift) return false;
    const now = G.session ? (G.session.time || 0) : 0;
    if (S._lastShiftTime != null && now - S._lastShiftTime < 18) return false;
    S._lastShiftTime = now;
    const from = S.poolTheme || 0;
    const to = (from + 1) % 2;
    S.poolShift = {
      t0: performance.now(), dur: 1100,
      from, to
    };
    G.goldShower();
    /* 视频里火花不是均匀撒的：拍击点还有一团集中的亮橙爆闪 */
    const W = G.platform.W / (G.platform.S || 1), H = G.platform.H / (G.platform.S || 1);
    const cx = W * 0.5, cy = H * 0.20;
    if (G.lightPop) G.lightPop(cx, cy, true, ["rabbit", "ladybug"][to]);
    for (let i = 0; i < 16; i++) {
      const a = rand(0, Math.PI * 2), r = rand(4, 34);
      PUSH(fx.droplets, {
        x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r * 0.6,
        vx: Math.cos(a) * rand(60, 240), vy: Math.sin(a) * rand(50, 190),
        r: rand(2.4, 5.6), life: rand(0.35, 0.85),
        c0: "#fff8dc", c1: "#ff9a32", c2: "rgba(255,110,20,0)"
      }, 90);
    }
    return true;
  };

  G.sparkBurst = (x, y, color, n) => { for (let i = 0; i < (n || 8); i++) { const a = rand(0, Math.PI * 2), sp = rand(90, 260); PUSH(fx.sparks, { x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(0.3, 0.55), c: color }, 90); } fx.sparkColor = color; };
  /* 彩纸屑爆炸（鱼群巡游命中特效）：多彩小纸条四溅 + 金色扩散环（参考图的彩虹 confetti + 金圈） */
  G.confettiBurst = (x, y) => {
    const COLS = ["#ff5e8a", "#ffe45e", "#5ef0c0", "#5eb8ff", "#c07aff", "#ff9a4d", "#7dff8a"];
    for (let i = 0; i < 18; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(120, 380);
      PUSH(fx.confetti, {
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(40, 160),
        rot: rand(0, 6.28), vr: rand(-9, 9), len: rand(6, 12), w: rand(2.4, 3.6),
        life: rand(0.5, 0.95), c: COLS[i % COLS.length]
      }, 60);
    }
    // 金色扩散环（细圈、慢扩）
    PUSH(fx.shockwaves, { x, y, r: 14, life: 0.65, speed: 300, w: 3.5, color: "rgba(255,202,96,.95)" }, 12);
  };
  /* 群鼠命中爆彩：彩虹纸屑 + 外圈发光彩点 + 白色星芒点（对齐参考图"拍中炸出一圈彩色亮点"） */
  G.swarmPopBurst = (x, y) => {
    G.confettiBurst(x, y);
    const COLS = [["#ffffff", "#7dff8a"], ["#ffffff", "#ffe45e"], ["#ffffff", "#5eb8ff"],
                  ["#ffffff", "#c07aff"], ["#ffffff", "#ff7ad1"], ["#ffffff", "#7dffd4"]];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + rand(-0.18, 0.18), sp = rand(110, 300);
      const c = COLS[i % COLS.length];
      PUSH(fx.droplets, {
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: rand(2.2, 4.6),
        life: rand(0.45, 0.9), c0: c[0], c1: c[1], c2: "rgba(0,0,0,0)"
      }, 90);
    }
    for (let i = 0; i < 7; i++) {
      const a = rand(0, Math.PI * 2), rr = rand(18, 58);
      PUSH(fx.sparks, {
        x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr,
        vx: rand(-14, 14), vy: rand(-14, 14), life: rand(0.35, 0.6), c: "#ffffff"
      }, 90);
    }
  };

  /* 室内房间里的老鼠被拍中：毛屑/饼干屑颗粒炸开 + 灰尘 + 金环。
     与群鼠模式的彩虹纸屑区分开，配色压在家居木地板的暖色里，不抢戏。 */
  G.mousePopBurst = (x, y, big) => {
    const COLS = [
      ["#fffaf0", "#c9a97f", "rgba(0,0,0,0)"],
      ["#e3d2b8", "#7a5438", "rgba(0,0,0,0)"],
      ["#ffe27a", "#d9821a", "rgba(0,0,0,0)"],
      ["#f0dfc8", "#8c6a4a", "rgba(0,0,0,0)"],
      ["#ffffff", "#b98a5a", "rgba(0,0,0,0)"]
    ];
    const FUR = ["#fffaf0", "#e8d8bf", "#6b4a33", "#8c6a4a", "#ffb02e", "#d98b4a", "#c9b28c"];
    const n = big ? 26 : 18;
    // 毛屑/饼干屑：小颗粒四散，落地前有重力
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(100, big ? 360 : 280);
      const c = COLS[i % COLS.length];
      PUSH(fx.droplets, {
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(30, 120),
        r: rand(3.2, big ? 7.4 : 6.0), life: rand(0.42, 0.85),
        c0: c[0], c1: c[1], c2: c[2]
      }, 100);
    }
    // 条状毛/碎屑：比圆点更像“炸开的一团”
    for (let i = 0; i < (big ? 12 : 8); i++) {
      const a = rand(0, Math.PI * 2), sp = rand(90, big ? 320 : 250);
      PUSH(fx.confetti, {
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(40, 140),
        rot: rand(0, 6.28), vr: rand(-10, 10), len: rand(4, 9), w: rand(1.5, 2.8),
        life: rand(0.5, 0.95), c: FUR[i % FUR.length]
      }, 60);
    }
    // 灰尘团：把爆点撑大，避免只有几个小点
    for (let i = 0; i < (big ? 12 : 8); i++) {
      PUSH(fx.dust, {
        x: x + rand(-10, 10), y: y + rand(-6, 6),
        vx: rand(-90, 90), vy: rand(-100, -25),
        r: rand(4, 9), life: rand(0.40, 0.75)
      }, 80);
    }
    // 双层金环 + 中心光斑
    PUSH(fx.shockwaves, {
      x, y, r: 8, life: 0.5, speed: big ? 380 : 300,
      w: big ? 4.0 : 3.0, color: "rgba(120,70,30,.55)"
    }, 12);
    PUSH(fx.shockwaves, {
      x, y, r: 6, life: 0.55, speed: big ? 300 : 240,
      w: 2, color: "rgba(255,250,230,.92)"
    }, 12);
    PUSH(fx.shockwaves, {
      x, y, r: 3, life: 0.30, speed: 80, w: 12,
      color: "rgba(255,240,200,.85)", glow: true
    }, 12);
    G.sparkBurst(x, y, "#ffd76a", big ? 14 : 10);
    fx.flash = Math.max(fx.flash, big ? 0.12 : 0.08);
  };

  /* 夸张水花（银白 / 泳池金橙两套配色）：
     发光碎点四溅 + 双层冲击环 + 闪白 + 大光波 */
  const SPLASH_PAL = {
    lime: { drop: ["#ffffff", "#f2ff9c", "rgba(150,240,130,.5)"], ring1: "rgba(255,248,190,.95)", ring2: "rgba(160,244,190,.9)",
            glow: "rgba(240,255,150,.95)", spark: "#f4ffa8", rip: "rgba(226,255,140,.95)" },
    gold: { drop: ["#ffffff", "#ffe27a", "rgba(255,150,40,.5)"], ring1: "rgba(255,236,170,.95)", ring2: "rgba(255,196,90,.9)",
            glow: "rgba(255,220,120,.95)", spark: "#ffd76a", rip: "rgba(255,224,130,.95)" },
    silver: { drop: ["#ffffff", "#d8f2ff", "rgba(140,200,255,.5)"], ring1: "rgba(238,250,255,.95)", ring2: "rgba(168,220,250,.9)",
            glow: "rgba(205,238,255,.95)", spark: "#cfeaff", rip: "rgba(205,238,255,.95)" },
    /* 小河戏鱼：浅水溅起的水花——亮白碎点带一点青绿反光（泳池那套金橙在绿水里会发脏） */
    creek: { drop: ["#ffffff", "#eaffd0", "rgba(150,215,150,.5)"], ring1: "rgba(255,255,236,.95)", ring2: "rgba(198,244,198,.9)",
            glow: "rgba(240,255,210,.95)", spark: "#f2ffd8", rip: "rgba(234,255,224,.95)" }
  };
  G.splashBurst = (x, y, big, pal) => {
    const P = SPLASH_PAL[pal] || SPLASH_PAL.lime;
    const n = big ? 26 : 16;
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(140, big ? 520 : 360);
      const up = rand(90, big ? 300 : 210);                 // 垂直上抛分量（假 3D 迸溅）
      PUSH(fx.droplets, {
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - up,
        r: rand(2.2, big ? 7.5 : 5.5), life: rand(0.55, 1.05),
        c0: P.drop[0], c1: P.drop[1], c2: P.drop[2]
      }, 90);
    }
    // 双层冲击环（外环快、内环慢）
    PUSH(fx.shockwaves, { x, y, r: 10, life: 1, speed: big ? 560 : 420, w: big ? 7 : 5, color: P.ring1 }, 12);
    PUSH(fx.shockwaves, { x, y, r: 6, life: 1, speed: big ? 330 : 250, w: big ? 4.5 : 3.5, color: P.ring2 }, 12);
    // 命中点爆闪（半径快速外扩的实心光斑）
    PUSH(fx.shockwaves, { x, y, r: 4, life: 1, speed: 240, w: 22, color: P.glow, glow: true }, 12);
    fx.flash = Math.max(fx.flash, big ? 0.26 : 0.16);       // 全屏闪白（短暂，峰值压低护眼）
    // 大光波
    PUSH(fx.ripples, { x, y, r: 8, life: 1, miss: false, color: P.rip, big: true }, 30);
    PUSH(fx.ripples, { x, y, r: 20, life: 0.85, miss: false, color: "rgba(255,255,255,.8)", big: true }, 30);
    G.sparkBurst(x, y, P.spark, big ? 12 : 8);
  };
  /* ============ 青蛙被拍中：一拍炸成草屑 ============
     刻意和捕鱼的水花区分：不做大气泡球，而是"啪"地炸成一圈细环 + 四散草屑 + 上飘荧光。
     空中截击（+2）整体放大一档并多一圈金环，让加分时机看得出区别 */
  G.frogPop = (x, y, aerial) => {
    const LEAF = ["#d9ff9a", "#b9f07a", "#8fdd66", "#5fbf55", "#e9ffd0"];
    const n = aerial ? 16 : 11;
    // 1) 草屑/碎叶：细短线条向外飞散
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(150, aerial ? 450 : 330);
      PUSH(fx.confetti, {
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(40, aerial ? 190 : 140),
        rot: rand(0, 6.28), vr: rand(-12, 12),
        len: rand(5, 11), w: rand(2, 3.2), life: rand(0.42, 0.8), c: LEAF[i % LEAF.length]
      }, 60);
    }
    // 2) 光点（小半径，别糊成一团）
    for (let i = 0; i < (aerial ? 12 : 8); i++) {
      const a = rand(0, Math.PI * 2), sp = rand(120, aerial ? 380 : 280);
      PUSH(fx.droplets, {
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(30, 140),
        r: rand(1.6, aerial ? 4.2 : 3.4), life: rand(0.32, 0.62),
        c0: "#f6ffe0", c1: "#c8f58e", c2: "rgba(120,220,120,0)"
      }, 90);
    }
    // 3) 冲击波：落水面上是压扁的椭圆（正圆会像肥皂泡），空中截击则是正圆爆开
    if (aerial) {
      PUSH(fx.shockwaves, { x, y, r: 8, life: 0.55, speed: 420, w: 2.4, color: "rgba(200,255,160,.95)" }, 12);
      PUSH(fx.shockwaves, { x, y, r: 6, life: 0.7, speed: 210, w: 1.8, color: "rgba(255,214,102,.85)" }, 12);
      // 落点处仍补一圈水面波纹
      PUSH(fx.shockwaves, { x, y: y + 46, r: 8, life: 0.55, speed: 300, w: 2, color: "rgba(198,255,198,.7)", flat: true }, 12);
    } else {
      PUSH(fx.shockwaves, { x, y, r: 8, life: 0.55, speed: 330, w: 2.4, color: "rgba(200,255,160,.95)", flat: true }, 12);
    }
    // 4) 中心小爆闪（短促，不是大光球）
    PUSH(fx.shockwaves, { x, y, r: 3, life: 0.34, speed: 120, w: 9, color: "rgba(244,255,206,.95)", glow: true }, 12);
    // 5) 上飘荧光
    for (let i = 0; i < (aerial ? 5 : 3); i++) {
      PUSH(fx.pollen, {
        x: x + rand(-16, 16), y: y + rand(-8, 8),
        vx: rand(-16, 16), vy: rand(-46, -20),
        r: rand(1.3, 2.4), life: rand(0.55, 1.0), glow: "#d6ff8a"
      }, 80);
    }
    // 6) 荷叶上的涟漪
    PUSH(fx.ripples, { x, y, r: 8, life: 0.8, color: "rgba(198,255,198,.7)", big: true }, 30);
    fx.flash = Math.max(fx.flash, aerial ? 0.15 : 0.07);
    G.sparkBurst(x, y, "#d9ff9a", aerial ? 9 : 6);
  };

  G.ripple = (x, y, miss) => {
    const typ = G.scene.type;
    if (typ !== "fish" && typ !== "frog" && typ !== "tadpole") return;
    const th = G.seaThemeNow();
    const col = typ === "tadpole"
      ? (miss ? "rgba(16,18,22,.16)" : "rgba(16,18,22,.42)")
      : typ === "frog"
      ? (miss ? null : "rgba(190,250,232,.85)")
      : (miss ? null : (th && th.ripple));
    // 荷塘/藕塘是俯视水面：波纹压成扁椭圆更贴合透视
    PUSH(fx.ripples, { x, y, r: 6, life: 1, miss: !!miss, color: col, flat: typ === "frog" || typ === "tadpole" }, 30);
  };
  /* 蝌蚪加速尾迹：白纸上只留一圈很淡的灰环 + 两粒灰色小墨点。 */
  G.tadpoleWake = (x, y, dart) => {
    PUSH(fx.ripples, { x, y, r: 3, life: .5, color: "rgba(16,18,22,.13)", flat: true }, 24);
    for (let i = 0; i < (dart ? 2 : 1); i++) PUSH(fx.droplets, {
      x: x + rand(-5, 5), y: y + rand(-3, 3),
      vx: rand(-46, 46), vy: rand(-54, -14), r: rand(1.1, 2.2), life: rand(.22, .4),
      c0: "rgba(24,26,30,.55)", c1: "rgba(24,26,30,.30)", c2: "rgba(24,26,30,0)"
    }, 48);
  };
  /* 命中墨爆：黑色墨点四散 + 两圈灰色扩散环 + 几粒细雾。
     白底上这是对比最强的反馈，也比绿色水花更符合「白纸」设定。 */
  G.inkBurst = (x, y, ang, strong) => {
    const n = strong ? 22 : 15;
    // 中心墨团：先铺一块快速扩散并淡出的深灰晕，保证白底上"打中了"一眼可见
    PUSH(fx.shockwaves, {
      x, y, r: 9, life: 0.34, speed: 430, w: 0,
      color: strong ? "rgba(16,18,22,.52)" : "rgba(16,18,22,.40)", glow: true
    }, 8);
    for (let i = 0; i < n; i++) {
      const a = (ang || 0) + Math.PI + rand(-1.35, 1.35);
      const sp = rand(80, strong ? 380 : 280);
      PUSH(fx.droplets, {
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        r: rand(1.8, strong ? 5.8 : 4.4), life: rand(0.34, 0.72),
        c0: "rgba(10,11,14,.96)", c1: "rgba(10,11,14,.66)", c2: "rgba(10,11,14,0)"
      }, 90);
    }
    // 顺着游动方向甩出两道细墨线，读得出"从哪边被拍停"
    for (let i = 0; i < 2; i++) {
      const a = (ang || 0) + (i ? 0.28 : -0.28);
      PUSH(fx.droplets, {
        x, y, vx: Math.cos(a) * rand(220, 380), vy: Math.sin(a) * rand(220, 380),
        r: rand(2.2, 3.4), life: rand(0.22, 0.36),
        c0: "rgba(10,11,14,.9)", c1: "rgba(10,11,14,.5)", c2: "rgba(10,11,14,0)"
      }, 90);
    }
    PUSH(fx.shockwaves, { x, y, r: 10, life: 0.56, speed: 360, w: strong ? 3.2 : 2.4, color: "rgba(16,18,22,.58)" }, 16);
    if (strong) PUSH(fx.shockwaves, { x, y, r: 6, life: 0.72, speed: 220, w: 1.4, color: "rgba(16,18,22,.30)" }, 16);
  };
  /* 折返预告：贴边折返瞬间在头侧打一圈淡灰环（0.28s），给猫一个可预判的落点。 */
  G.tadFoldRing = (x, y) => {
    PUSH(fx.ripples, { x, y, r: 8, life: 0.42, color: "rgba(16,18,22,.30)", flat: false }, 18);
    PUSH(fx.ripples, { x, y, r: 2, life: 0.30, color: "rgba(16,18,22,.16)", flat: false }, 18);
  };
  G.laserTrail = (x, y, key) => PUSH(fx.trails, { x, y, life: 0.4, key: key || "red" }, 30);
  G.laserFlash = (x, y, key) => PUSH(fx.scorches, { x, y, life: 0.32, flash: true, key: key || "red" }, 20);
  G.scorch = (x, y) => PUSH(fx.scorches, { x, y, life: 1.05 }, 20);
  G.petalBurst = (x, y, n) => { for (let i = 0; i < n; i++) PUSH(fx.petals, { x, y, vx: rand(-50, 50), vy: rand(-50, 10), rot: rand(0, 6.28), life: rand(0.8, 1.5) }, 40); };
  G.pawPrint = (x, y, dir) => PUSH(fx.paws, { x, y, dir, life: 1 }, 26);
  G.floatText = (x, y, text, kind) => PUSH(fx.floats, { x, y, text, kind: kind || "", life: 1 }, 20);

  fx.update = (dt, t) => {
    // 海底环境粒子：按海域主题分流——气泡 / 荧光浮游 / 雪絮 / 孢子
    if (G.scene.type === "fish" && G.session.running) {
      fx.ambientT += dt;
      const th = G.seaThemeNow();
      const amb = (th && th.amb) || "bubble";
      const interval = amb === "snow" ? 0.35 : amb === "plankton" ? 0.7 : 1.2;
      if (fx.ambientT > interval) {
        fx.ambientT = 0;
        const W = G.platform.W, H = G.platform.H;
        if (amb === "plankton") {
          // 荧光浮游：全屏缓漂的小光点（深海）
          PUSH(fx.pollen, {
            x: rand(0, W), y: rand(H * 0.15, H * 0.95), vx: rand(-6, 6), vy: rand(-9, -2),
            r: rand(1.2, 2.8), life: rand(4, 7), ambient: true, glow: ["#7fe7ff", "#57e0c8", "#9d8cff"][Math.floor(rand(0, 3))]
          }, 90);
        } else if (amb === "snow") {
          // 雪絮：自上而下飘落（冰海）
          PUSH(fx.dust, {
            x: rand(0, W), y: -8, vx: rand(-10, 10), vy: rand(26, 48),
            r: rand(1.6, 3.6), life: rand(5, 8), ambient: true, snow: true
          }, 90);
        } else if (amb === "spore") {
          // 孢子：从水草丛向上飘的绿色小点（水草森林）
          PUSH(fx.pollen, {
            x: rand(0, W), y: H * rand(0.75, 1), vx: rand(-8, 8), vy: rand(-16, -6),
            r: rand(1.4, 3), life: rand(3.5, 6), ambient: true, glow: "#b8f08a"
          }, 90);
        } else {
          // 气泡（珊瑚海，原行为）
          PUSH(fx.bubbles, { x: rand(10, W - 10), y: H + 8, r: rand(2.5, 6), vy: rand(-46, -22), vx: 0, life: rand(3, 5), ambient: true }, 60);
        }
      }
    }
    const step = (arr, fn) => { for (let i = arr.length - 1; i >= 0; i--) { const p = arr[i]; p.life -= dt; if (fn(p, dt) === false || p.life <= 0) arr.splice(i, 1); } };
    step(fx.bubbles, (p, d) => { p.y += p.vy * d; p.x += Math.sin(t * 3 + p.y * 0.05) * 0.5 + (p.vx || 0) * d; if (p.ambient && p.y < G.platform.H * 0.15) return false; });
    step(fx.dust, (p, d) => {
      if (p.snow) { p.x += p.vx * d + Math.sin(t * 1.4 + p.y * 0.03) * 0.6; p.y += p.vy * d; if (p.y > G.platform.H + 8) return false; return; }
      p.x += p.vx * d; p.y += p.vy * d; p.vy += 120 * d;
    });
    step(fx.pollen, (p, d) => {
      p.x += p.vx * d + Math.sin(t * 2 + p.y) * 0.4; p.y += p.vy * d;
      if (p.ambient && (p.y < -10 || p.y > G.platform.H + 10)) return false;
    });
    /* 换关火花：几乎原地明灭，只轻微飘动 */
    step(fx.shower, (p, d) => {
      p.x += p.vx * d; p.y += p.vy * d;
      p.vy *= 0.985;
    });
    step(fx.scales, (p, d) => { p.x += p.vx * d; p.y += p.vy * d; p.vx *= 0.96; });
    step(fx.sparks, (p, d) => { p.x += p.vx * d; p.y += p.vy * d; p.vx *= 0.9; p.vy = p.vy * 0.9 + 300 * d; });
    step(fx.ripples, (p, d) => { p.r += (p.big ? 160 : 90) * d; });
    /* 水珠：抛物线上抛 + 重力回落，落点再补一圈小涟漪 */
    step(fx.droplets, (p, d) => {
      p.x += p.vx * d; p.y += p.vy * d;
      p.vy += 560 * d; p.vx *= 0.995;
      if (p.y > G.platform.H - 4 && p.vy > 0) return false;
    });
    step(fx.glows, () => {});   // step 已统一扣 life；拖痕只淡出，不位移
    step(fx.starTrail, () => {});   // 兔子星尾：留在原地，只淡出
    step(fx.shockwaves, (p, d) => {
      p.r += p.speed * d;
      p.w = Math.max(0.6, p.w - d * (p.glow ? 30 : 10));
    });
    if (fx.flash > 0) fx.flash = Math.max(0, fx.flash - dt * 3.2);   // 闪白 ~0.3s 衰减完
    /* 彩纸屑：抛物线飘落 + 自旋（鱼群命中） */
    step(fx.confetti, (p, d) => {
      p.x += p.vx * d; p.y += p.vy * d;
      p.vx *= 0.985; p.vy = p.vy * 0.985 + 260 * d;
      p.rot += p.vr * d;
    });
    step(fx.trails, () => {});
    step(fx.scorches, () => {});
    step(fx.petals, (p, d) => { p.x += p.vx * d; p.y += p.vy * d; p.vy += 60 * d; p.rot += 3 * d; });
    step(fx.paws, () => {});
    /* 飘字：上浮稍快 + 加速淡出（额外 -0.7*dt），缩短猫咪可追逐窗口 */
    step(fx.floats, (p, d) => { p.y -= 40 * d; p.life -= d * 0.7; });
  };

  fx.draw = (ctx) => {
    const nowT = performance.now() / 1000;            // 渲染层没有 t 参数，自己取时间做闪烁相位
    fx.bubbles.forEach(p => {
      ctx.globalAlpha = Math.min(p.life, 0.8);
      ctx.strokeStyle = "rgba(255,255,255,.28)"; ctx.lineWidth = 1;
      const rg = ctx.createRadialGradient(p.x - p.r * 0.15, p.y - p.r * 0.15, 0, p.x, p.y, p.r);
      rg.addColorStop(0, "rgba(255,255,255,.35)"); rg.addColorStop(1, "rgba(255,255,255,.05)");
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    });
    fx.dust.forEach(p => {
      ctx.globalAlpha = p.snow ? Math.min(p.life * 0.5, 0.8) : Math.min(p.life * 1.4, 0.5);
      ctx.fillStyle = p.snow ? "#ffffff" : "#c9b28c";
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (p.snow ? 1 : (1.4 - p.life * 0.5)), 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    fx.pollen.forEach(p => {
      ctx.globalAlpha = Math.min(p.life, 0.9);
      ctx.fillStyle = p.glow || "#ffe27a";
      if (p.glow) {
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 2.2, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = Math.min(p.life, 0.95);
      }
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    });
    fx.scales.forEach(p => {
      ctx.globalAlpha = Math.min(p.life, 0.85);
      ctx.fillStyle = "#ffd76a";
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    fx.sparks.forEach(p => {
      ctx.globalAlpha = Math.max(p.life * 1.8, 0);
      ctx.fillStyle = p.c || fx.sparkColor || "#ffd76a";   // 逐粒子颜色（多彩爆发靠它）
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    fx.ripples.forEach(p => {
      ctx.globalAlpha = Math.max(p.life * (p.miss ? 0.3 : 0.85), 0);
      const col = p.miss
        ? ((G.scene && G.scene.type === "tadpole") ? "rgba(16,18,22,.18)" : "rgba(255,255,255,.3)")
        : (p.color || "rgba(255,255,255,.85)");
      ctx.strokeStyle = col; ctx.lineWidth = p.miss ? 2 : (p.big ? 4.5 : 3);
      ctx.beginPath();
      // flat=贴水面的水波：俯视透视下压成扁椭圆（池塘/泳池用）
      if (p.flat) ctx.ellipse(p.x, p.y, p.r, p.r * 0.42, 0, 0, Math.PI * 2);
      else ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.stroke();
    });
    /* 换关火花：满屏小金点，各自按自己的相位闪，最后随 life 淡出 */
    fx.shower.forEach(p => {
      const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(nowT * p.tw + p.ph));
      ctx.globalAlpha = Math.min(1, p.life * 1.4) * tw;
      ctx.fillStyle = p.c;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.75 + 0.35 * tw), 0, Math.PI * 2); ctx.fill();
      if (p.r > 2.0 && tw > 0.70) {
        const gr = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3.4);
        gr.addColorStop(0, "rgba(255,208,120,.34)");
        gr.addColorStop(0.4, "rgba(255,170,70,.14)");
        gr.addColorStop(1, "rgba(255,140,40,0)");
        ctx.fillStyle = gr;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 3.4, 0, Math.PI * 2); ctx.fill();
      }
    });
    ctx.globalAlpha = 1;
    /* 瓢虫地面拖痕：贴地的一团团暖橙柔光，随 life 淡出（画在碎光之前，压在地面之上） */
    fx.glows.forEach(p => {
      const k = Math.max(0, p.life / (p.max || 1.7));
      if (k <= 0) return;
      ctx.globalAlpha = Math.min(1, k * 1.25);
      const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
      rg.addColorStop(0, "rgba(" + p.c + "," + (0.22 * k).toFixed(3) + ")");
      rg.addColorStop(0.55, "rgba(" + p.c + "," + (0.10 * k).toFixed(3) + ")");
      rg.addColorStop(1, "rgba(" + p.c + ",0)");
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    /* 兔子星尾：橙色五角星留在跑过的位置，轻轻闪烁、约 1s 淡出（画在碎光之前、地面之上） */
    fx.starTrail.forEach(p => {
      const k = Math.max(0, p.life / (p.max || 1.2));
      if (k <= 0) return;
      const tw = 0.75 + 0.25 * Math.sin((p.max - p.life) * p.tw + p.ph);
      ctx.globalAlpha = Math.min(1, k * 1.3) * tw;
      const rot = p.rot + (1 - k) * 0.6;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const ang = rot + i * Math.PI / 5 - Math.PI / 2;
        const rr = (i % 2 ? 0.44 : 1) * p.r * (0.8 + 0.2 * k);
        const px = p.x + Math.cos(ang) * rr, py = p.y + Math.sin(ang) * rr;
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = p.c; ctx.fill();
      ctx.strokeStyle = "rgba(140,70,0,.35)";
      ctx.lineWidth = Math.max(0.8, p.r * 0.12); ctx.stroke();
    });
    ctx.globalAlpha = 1;
    /* 光爆碎点：发光小球（黄绿=暗夜荧光默认，泳池金橙水花走逐粒自带色） */
    fx.droplets.forEach(p => {
      const a = Math.min(p.life * 1.5, 0.95);
      ctx.globalAlpha = a;
      if (p.star) {
        // 彩色五角星（兔子模式命中特效），带一圈深色描边 + 自转
        const rot = (p.rot || 0) + (1 - p.life) * (p.spin || 0);
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const ang = rot + i * Math.PI / 5 - Math.PI / 2;
          const rr = (i % 2 ? 0.44 : 1) * p.r;
          const px = p.x + Math.cos(ang) * rr, py = p.y + Math.sin(ang) * rr;
          if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = p.c1 || "#ffd75a"; ctx.fill();
        if (p.edge) { ctx.strokeStyle = p.edge; ctx.lineWidth = Math.max(1, p.r * 0.12); ctx.stroke(); }
      } else {
        const rg = ctx.createRadialGradient(p.x - p.r * 0.3, p.y - p.r * 0.3, 0, p.x, p.y, p.r);
        rg.addColorStop(0, p.c0 || "#ffffff");
        rg.addColorStop(0.5, p.c1 || "#f2ff9c");
        rg.addColorStop(1, p.c2 || "rgba(150,240,130,.5)");
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
    });
    /* 冲击环：glow=true 时光斑实心扩散，否则空心环 */
    fx.shockwaves.forEach(p => {
      const a = Math.max(p.life, 0);
      ctx.globalAlpha = a * (p.glow ? 0.55 : 0.9);
      if (p.glow) {
        const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
        rg.addColorStop(0, p.color);
        rg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.strokeStyle = p.color; ctx.lineWidth = p.w;
        ctx.beginPath();
        // flat=贴水面的冲击波：压成椭圆（俯视有透视的水面，正圆会像肥皂泡）
        if (p.flat) ctx.ellipse(p.x, p.y, p.r, p.r * 0.46, 0, 0, Math.PI * 2);
        else ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.stroke();
      }
    });
    ctx.globalAlpha = 1;
    fx.trails.forEach(p => {
      const cs = (G.laserColorSet && G.laserColorSet())[p.key] || G.laserColorSet().red;
      ctx.globalAlpha = Math.max(p.life * 0.8, 0);
      ctx.fillStyle = cs.trail;
      ctx.beginPath(); ctx.arc(p.x, p.y, 4 * p.life, 0, Math.PI * 2); ctx.fill();
    });
    fx.scorches.forEach(p => {
      const a = Math.max(p.life, 0);
      const cs = (G.laserColorSet && G.laserColorSet())[p.key] || G.laserColorSet().red;
      if (p.flash) {
        ctx.globalAlpha = a * 0.9;
        ctx.strokeStyle = cs.flash; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, 34 * (1 - a) + 8, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.globalAlpha = a * 0.55;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 14);
        g.addColorStop(0, cs.burn[0]);
        g.addColorStop(1, cs.burn[1]);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, 14, 0, Math.PI * 2); ctx.fill();
      }
    });
    fx.petals.forEach(p => {
      ctx.globalAlpha = Math.min(p.life, 0.95);
      ctx.fillStyle = "#ffb3c8";
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.beginPath(); ctx.ellipse(0, 0, 5.5, 3, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    });
    fx.paws.forEach(p => {
      ctx.globalAlpha = Math.max(p.life * 0.5, 0);
      ctx.fillStyle = "#7a6753";
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.dir > 0 ? -0.3 : 0.3);
      ctx.beginPath(); ctx.ellipse(0, 0, 3.2, 4, 0, 0, Math.PI * 2); ctx.fill();
      for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(i * 2.8, -5.4, 1.3, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    });
    ctx.globalAlpha = 1;
    /* 彩纸屑：多彩小纸条自旋飘落（鱼群命中） */
    fx.confetti.forEach(p => {
      ctx.globalAlpha = Math.min(p.life * 1.6, 0.95);
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.strokeStyle = p.c; ctx.lineWidth = p.w; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(-p.len / 2, 0); ctx.lineTo(p.len / 2, 0); ctx.stroke();
      ctx.restore();
    });
    ctx.globalAlpha = 1;
    /* 飘字反馈刻意低调：小字号 + 半透明 + 细描边，避免猫咪把"+1"等文字当成猎物追逐 */
    fx.floats.forEach(p => {
      const a = Math.min(p.life * 1.6, 0.62);            // 整体压低不透明度（≤0.62）
      ctx.globalAlpha = a;
      ctx.textAlign = "center";
      if (p.kind === "big") { ctx.font = "14px sans-serif"; ctx.fillStyle = "rgba(255,222,140,.85)"; ctx.strokeStyle = "rgba(30,24,10,.3)"; ctx.lineWidth = 2; ctx.strokeText(p.text, p.x, p.y); }
      else if (p.kind === "hint") { ctx.font = "12px sans-serif"; ctx.fillStyle = "rgba(255,255,255,.78)"; ctx.strokeStyle = "rgba(8,30,44,.4)"; ctx.lineWidth = 2.5; ctx.strokeText(p.text, p.x, p.y); }
      else { ctx.font = "11px sans-serif"; ctx.fillStyle = "rgba(255,255,255,.8)"; ctx.strokeStyle = "rgba(20,30,40,.28)"; ctx.lineWidth = 2; ctx.strokeText(p.text, p.x, p.y); }
      ctx.fillText(p.text, p.x, p.y);
    });
    ctx.globalAlpha = 1;
    /* 命中闪白：全屏罩一层（drawGameFrame 在 UI 之前调 fx.draw，
       所以闪白只盖玩法层、不盖 HUD/结算按钮，亮度峰值已被 splashBurst 压低） */
    if (fx.flash > 0) {
      ctx.globalAlpha = Math.min(fx.flash, 0.3);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, G.platform.W, G.platform.H);
      ctx.globalAlpha = 1;
    }
  };
  fx.clear = () => {
    Object.keys(fx).forEach(k => { if (Array.isArray(fx[k])) fx[k].length = 0; });
    fx.flash = 0;
  };
};
