/* prey.js — 四套猎物状态机（鱼三阶段 / 老鼠 peek-dart-hole / 蝴蝶七态 / 激光甩停）
   参数与流转逻辑与 H5 原型 1:1 对齐；渲染改为 Canvas 矢量绘制 */
module.exports = function (G) {
  const rand = G.rand, clamp = G.clamp;
  let preys = [];
  G.preys = preys;
  /* 多只青蛙错峰起跳：全局记下最近一次起跳的会话时刻，任意两只之间至少隔 FROG_LEAP_GAP 秒；
     每只青蛙另有自己的节奏系数 fRhythm，让整轮周期也慢慢错开，不会周期性撞到一起。
     单只青蛙不受闸门影响（自己的两跳间隔远大于这个窗口）。 */
  const FROG_LEAP_GAP = 0.34;
  let frogLeapAt = -1e9;
  /* 暗夜荧光的玩具：第一版固定黄绿小虫；荧光瓢虫卡固定红壳瓢虫；荧光兔子卡固定黄身橙腹的玩具兔
     （两张参考视频里都只有这一种）。 */
  /* 三兽轮巡（ff-mix）：小虫 → 瓢虫 → 兔子 依次登场。
     第一轮（round 0）同屏只放 1 只，顺序取 ORDER[next]；点掉一只，下一只从屏幕外进来。
     第三只（兔子）也被点掉 = 一轮走完 → round=1，之后同屏最多 3 只、每种各一（挑场上没有的那种），不重复、不叠加。 */
  const FF_MIX_ORDER = ["firefly", "ladybug", "rabbit"];
  const isFfMix = () => G.config.ffMode === "ff-mix";
  const ffMixToy = (key) => {
    if (key === "rabbit") return { key: "rabbit", name: "荧光兔子", w: 1, spd: 1, fastP: 0.85, gait: 1, flare: 1, size: 0.69, hitSize: 1.05 };
    if (key === "ladybug") return (G.FF_TOYS || []).find(t => t.key === "ladybug") || { key: "ladybug", size: 0.78, hitSize: 1.15 };
    /* 小虫沿用原「暗夜荧光」卡的节奏参数（原 FF_TOYS[0]），只把 key 改成 firefly 便于分流 */
    const base = (G.FF_TOYS || [])[0] || { key: "firefly", size: 1 };
    return Object.assign({}, base, { key: "firefly", name: "荧光小虫" });
  };
  const pickFfToy = () => {
    if (G.config.ffMode === "ff-ladybug") {
      const lb = (G.FF_TOYS || []).find(t => t.key === "ladybug");
      if (lb) return lb;
    }
    if (G.config.ffMode === "ff-rabbit") {
      return { key: "rabbit", name: "荧光兔子", w: 1, spd: 1, fastP: 0.85, gait: 1, flare: 1, size: 0.69, hitSize: 1.05 };
    }
    if (isFfMix()) {
      const S = G.session || (G.session = {});
      const M = S.ffMix || (S.ffMix = { round: 0, next: 0 });
      const alive = (G.preys || []).filter(p => p && p.type === "pool" && !(p.vanishT > 0) && !(p.darkT > 0) && p.fade > 0.05);
      let key = FF_MIX_ORDER[M.next];
      if (M.round > 0) key = FF_MIX_ORDER.find(k => !alive.some(p => p.species === k)) || "firefly";
      M.next = (M.next + 1) % FF_MIX_ORDER.length;
      // round 不在这里翻：要等第三只（兔子）也被点掉才算一轮走完（见 updateFirefly 的 darkT 分支）
      return ffMixToy(key);
    }
    return (G.FF_TOYS && G.FF_TOYS[0]) || { key: "firefly", size: 1 };
  };
  /* 小河模式判定（历史 key 仍叫 pool）：捕鱼 + 当前海域为小河戏鱼
     （鱼不出屏，区别于水草模式的边界渐隐玩法） */
  const inPoolMode = () => !!(G.session && G.session.sea && G.session.sea.key === "pool");
  /* 鱼群信息：其他鱼的平均位置（聚拢目标），无同伴时返回 null */
  const schoolInfo = (self) => {
    let n = 0, sx = 0, sy = 0;
    preys.forEach(q => {
      if (q === self || q.type !== "fish" || q.vanishT > 0) return;
      n++; sx += q.x; sy += q.y;
    });
    return n ? { n, x: sx / n, y: sy / n } : null;
  };
  /* 鱼群模式判定：捕鱼 + 当前海域为鱼群巡游（boids 结群游动，鱼不出屏） */
  const inSchoolMode = () => !!(G.session && G.session.sea && G.session.sea.key === "school");

  /* 选洞：优先「未被占用 且 非蹲守热点」；不可用时依次放宽 */
  G.pickHoleIdx = (prey, excludeIdx) => {
    const S = G.scene;
    if (!S.holes || !S.holes.length) return -1;
    const now = performance.now();
    const free = [], cool = [], last = [];
    for (let i = 0; i < S.holes.length; i++) {
      if (i === excludeIdx) continue;
      if (S.holeOwners[i] && S.holeOwners[i] !== prey) continue;
      const h = S.holeHeat[i] || [];
      if (h.length >= 3 && now - h[0] < 8000) { cool.push(i); continue; }   // 8s 内被拍偏 ≥3 次
      free.push(i);
    }
    if (!free.length && !cool.length) for (let i = 0; i < S.holes.length; i++) if (i !== excludeIdx) last.push(i);
    const pool = free.length ? free : (cool.length ? cool : last);
    return pool.length ? pool[Math.floor(rand(0, pool.length))] : -1;
  };

  class Prey {
    constructor(type, forcedSpecies) {
      this.type = type;
      this.def = G.PREY_DEF[type];
      this.baseW = this.def.w; this.baseH = this.def.h;
      this.speciesSpeed = 1;
      if (type === "fish") {
        this.pickFishSpecies(forcedSpecies);
      }
      if (type === "laser" || type === "pool") {
        if (type === "laser") {
          // 加权随机花色：红色为主，翠绿光点更快更小（约 1/4 概率）
          const lpool = [];
          G.LASER_VARIANTS.forEach(v => { for (let i = 0; i < (v.w || 1); i++) lpool.push(v); });
          this.laserVar = lpool[Math.floor(rand(0, lpool.length))];
          this.speciesSpeed = this.laserVar.speed;                  // 速度倍率（绿色 1.5）
          if (this.laserVar.size !== 1) {                           // 花色体型差异
            this.baseW = Math.round(this.baseW * this.laserVar.size);
            this.baseH = Math.round(this.baseH * this.laserVar.size);
          }
        } else {
          this.speciesSpeed = 1.1;                                  // 水面光斑：整体比激光再快一档
        }
        this.state = "dart"; this.stateT = 0; this.stateDur = 1.2;
        this.vx = 1; this.vy = 0;
        this.trailAcc = 0; this.lastTrailX = 0; this.lastTrailY = 0;
      }
      if (type === "tadpole") {
        /* 白纸墨影：头 + 5 节尾；航向 tadAng 只在折返时改变，巡航叠一条正弦摆尾 */
        this.speciesSpeed = 1;
        this.segs = []; this.trail = [];
        this.tState = "swim";
        this.tadAng = 0; this.tadSpd = 262; this.tadPhase = rand(0, Math.PI * 2);
        this.tadAmp = 8; this.tadWave = 210;
        this.tadIn = (G.TADPOLE || {}).entryT || 0.26;
        this.tadFold = 0; this.tadFolds = 0; this.tadFoldFrom = 0; this.tadFoldTo = 0;
        this.tadMissed = false; this.tadOut = false; this.tadStartle = 0; this.tadNoFoldT = 0;
        this.tadForceOut = false;
        this.tadTurnGlow = 0; this.tadSide = -1;
        this.invulnT = 0; this.aliveT = 0;
        this.fade = 1; this.vanishT = 0; this.darkT = 0;
      }
      if (type === "butterfly") {
        // 二级卡选择花色：素白只抽白粉蝶；花园保持白/淡黄/虎斑混合（w 权重）
        const whiteOnly = G.config.bflyMode === "bf-white";
        const pool = [];
        G.BFLY_VARIANTS.forEach(v => {
          if (whiteOnly && v.key !== "cabbage") return;
          for (let i = 0; i < (v.w || 1); i++) pool.push(v);
        });
        this.bflyVar = pool[Math.floor(rand(0, pool.length))] || G.BFLY_VARIANTS[0];
        this.speciesSpeed = this.bflyVar.speed;
        this.baseW = Math.round(this.baseW * this.bflyVar.size);   // 命中盒随花色体型
        this.baseH = Math.round(this.baseH * this.bflyVar.size);
        this.speciesScale = this.bflyVar.size;                     // 视觉尺寸（render 用）
        this.state = "FLAP"; this.stateT = 0;
        this.flapDur = rand(0.16, 0.26);
        this.glideDur = rand(1.0, 1.6);
        this.hoverDur = rand(0.6, 1.5);
        this.flapImpulse = 1; this.vx = 0; this.vy = 0;
        this.turnCd = 0; this.flyT = 0;
        this.landInterval = rand(3, 5);
        this.landTarget = null; this.landStartX = 0; this.landStartY = 0;
        this.restDur = 1.2; this.hoverY0 = 0;
        this.fadeInT = 0;                                  // 屏内淡入计时
        this.exitCd = rand(7, 11);                         // 主动飞出屏幕的冷却
        this.exVx = 0; this.exVy = 0;                      // 飞出屏幕的方向速度
      }
      if (type === "mouse") {
        // 变体：swarm 可由外部强制注入（buildPreys/topUpPreys 去重分配），否则随机
        this.mouseVar = forcedSpecies || G.MOUSE_VARIANTS[Math.floor(rand(0, G.MOUSE_VARIANTS.length))];
        this.mSpeed = this.mouseVar.speed || 1;               // 花色冲刺速度差异
        // 群鼠乱窜：整体收小 28%，多只同屏不拥挤，与粮袋/木箱等背景道具比例更协调
        const swarmScale = (G.scene && G.scene.mouseBg === "swarm") ? 0.72 : 1;
        // 花色体型差异：仅群鼠(swarm)生效；室内鼠 sprite 在 vseq 设计空间内尺寸固定，
        // 若再按花色 size 缩放裁剪窗/命中盒，会让小体型花色（如 pup 0.78）被裁边，
        // 且探头/冲刺同一只鼠的可见尺寸会随花色漂移 → 室内恒为 1
        const vSize = (G.scene && G.scene.mouseBg === "swarm") ? (this.mouseVar.size || 1) : 1;
        this.baseW = this.def.w * vSize * swarmScale;
        this.baseH = this.def.h * vSize * swarmScale;
        // 步态权重（swarm 用）：按 gait 调节奏，让 6 只鼠行为有差异（见 updateSwarmMouse）
        const gait = this.mouseVar.gait || "slink";
        // turnAmp 收紧：自发换向只做小幅调整（weave 的 S 弯最夸张，0.85→0.55），
        // 路线整体更"直来直去"，避免满屏乱拐显得太乱（2026-12-01 用户反馈）
        // 走停节奏（2026-12-01 二次反馈）：不能一直跑——跑一小段就停下来，坐姿展示要看得清：
        // scDur 跑段缩短 / pauseP 停驻概率提高 / pauseDur 停驻拉长（实际停驻再 ×rand(0.85,1.3) 抖动）
        // 三次反馈（2026-12-01）：整体尽量走直线——段间换向幅度再收（0.15–0.22 rad ≈ 9–13°），
        // 配合 _turnTo 的高转向速率，跑段起步瞬间微调完方向、之后整段基本笔直
        if (gait === "dash")      { this._scDur = [0.7, 1.4]; this._pauseP = 0.50; this._turnAmp = 0.18; this._pauseDur = 0.60; }
        else if (gait === "slink"){ this._scDur = [1.0, 2.0]; this._pauseP = 0.65; this._turnAmp = 0.15; this._pauseDur = 0.80; }
        else if (gait === "weave"){ this._scDur = [0.7, 1.3]; this._pauseP = 0.55; this._turnAmp = 0.22; this._pauseDur = 0.65; }
        else                      { this._scDur = [0.9, 1.8]; this._pauseP = 0.60; this._turnAmp = 0.18; this._pauseDur = 0.70; }  // stride
        this.holeWait = 0.7; this.holeIdx = -1; this.hole = null;
        this.mState = null; this.mT = 0;
        this.pawAcc = 0; this.scared = false; this.fakeAt = -1;
        this.dartFromY = 0; this.dartStartX = 0; this.dartTarget = null;
        this.lift = 64;
      }
      if (type === "frog") {
        /* 青蛙跳：蹲荷叶 → 蓄力 → 抛物线腾空（唯一 +2 窗口）→ 落水 → 静坐。
           蓄力末尾把落点荷叶点亮（pad.hint），是猫唯一的预判依据 */
        this.fState = "crouch"; this.fT = 0;
        this.padIdx = -1; this.targetPadIdx = -1;
        this.slot = -1; this.targetSlot = -1;   // 荷叶上的座位号（同叶多只错开摆放）
        this.shareScale = 1;                    // 同叶多只时略微缩小，减少相互遮挡
        this.drownK = 0;                        // 沉入水中的进度（渲染用）
        this.jumpH = 0; this.leapK = 0;
        this.chain = 0;                 // 本次跳组已完成的跳跃数（阶段③ 最多 2）
        this.rspT = 0;                  // 被拍后的重生等待
        this.croakCd = rand(1.2, 3.2);
        this.fRhythm = rand(0.82, 1.24);        // 个体节奏：蓄力/静坐时长各不相同，多只时自然错开
        this._visRot = 0; this._squash = 1;
        this.faceDir = 1;
      }
      this.phase = rand(0, Math.PI * 2);
      this.adaptiveScale = 1; this.adaptiveSlow = 1;
      this.comboSpeed = 1; this.comboSpeedTarget = 1; this.comboSize = 1;
      const D0 = G.DIFF[G.config.difficulty];
      this.sizeMul = D0.size;
      this.ffSizeBase = D0.size;                       // 暗夜荧光换玩具时按它重算体型
      this.speedMul = D0.speed * ((D0.typeSpeed || {})[type] || 1);   // 标准/激烈下蝴蝶与老鼠额外提速
      this.applySize();
      this.spawn();
    }
    /* 抽取鱼品种（forced 指定品种用于开局去重；复活/补点时重抽保证一局内种类丰富）
       小河戏鱼由 fishSpeciesList 返回专属河鱼（与深海完全区分），其余海域取全表 */
    pickFishSpecies(forced) {
      const list = (G.fishSpeciesList && G.fishSpeciesList()) || G.FISH_SPECIES;
      this.species = forced || list[Math.floor(rand(0, list.length))];
      // 海域主题游速差异（只乘游速不动命中盒：深海慢幽、冰海快滑）
      this.speciesSpeed = this.species.speed * ((G.seaThemeNow && G.seaThemeNow().speed) || 1);
      this.baseW = this.species.w || this.def.w;
      this.baseH = this.species.h || this.def.h;
      // Peppy Cat 式行为个性：有 behavior 的品种不走"平稳巡游"（cruiser），统一交给行为层管节奏
      this.behavior = this.species.behavior || null;
      this.cruiser = this.behavior ? false : Math.random() < (this.species.speed >= 1.2 ? 0.55 : 0.22);
      const variants = this.species.variants || [{}];
      this.speciesColors = variants[Math.floor(rand(0, variants.length))];
      this.speciesBurst = this.species.burst || 3.1;          // 品种冲刺爆发
      this.dartMul = this.species.dartMul || 1;               // 品种冲刺频率
      this.speciesScale = (this.species.w || 120) / 120;      // 品种视觉尺寸（命中盒用 baseW）
      // 行为状态（hop 的绒线拖尾/弹跳相位；stalk 的潜伏节奏；zigzag 的转向计时）
      this.behT = rand(0.5, 1.4);
      this.stalking = true; this.stalkT = rand(0.8, 1.8);
      this.hopPhase = rand(0, Math.PI * 2); this.hopCyc = null; this.hopOff = 0;
      this.trail = []; this.yarnAcc = 0;
    }
    /* 换一个发光玩具：key 给绘制/音效分支，体型进命中盒，节奏倍率给 updateFirefly */
    applyToy(toy) {
      this.toy = toy;
      this.species = toy.key;
      this.sizeMul = this.ffSizeBase * toy.size;
      // 命中盒体型：视觉缩小后判定不跟着缩太多（宽容判定），手机上仍好拍
      this.hitMul = (toy.hitSize || toy.size) / toy.size;
      this.applySize();
    }
    applySize() {
      const S = G.platform.S || 1;
      const isLaser = this.type === "laser" || this.type === "pool";
      const big = Math.min(1 + (S - 1) * (isLaser ? 0.8 : 0.45), isLaser ? 1.7 : 1.3);
      // 小屏（S<1.15，典型手机尺寸）紧凑系数：鱼和老鼠略缩小，鱼额外收窄横向比例（sx），
      // 避免"又大又胖"；iPad 等大屏（S≥1.15）完全不受影响
      let slim = 1, sx = 1;
      if (S < 1.15) {
        if (this.type === "fish") { slim = 0.9; sx = 0.9; }
        else if (this.type === "mouse") slim = 0.93;
        else if (this.type === "pool") slim = 0.85;   // 手机：荧光虫过大，视觉+光晕+命中盒同缩 15%
      }
      this.sxMul = sx;
      this.sc = this.sizeMul * this.adaptiveScale * this.comboSize * big * slim;
      this.hitScale = this.sc * (this.hitMul || 1);
    }

    /* 兔子：屏内随机换点 + 随机航向（视频里暗场后换处出现，不做边缘进场/往返巡逻） */
    /* 每一趟换一种曲线：sine S 弯 / arc 拱形 / diagonal 斜向换道 / zigzag 折线。
       横向主方向不变，只让纵向路线有变化；到侧边才掉头。 */
    spawn() {
      const b = G.bounds();
      this.faceDir = Math.random() > 0.5 ? 1 : -1;
      this.dirX = this.faceDir;
      this.stage = 0; this.stageSpeed = 1;
      this.fade = 1; this.vanishT = 0;
      this.wagDur = 0.5;
      this.dartCd = rand(this.def.dartMin, this.def.dartMax) * (this.dartMul || 1);
      this.burstT = 0;
      if (this.type === "laser" || this.type === "pool") {
        const s0 = this.laserSpot();
        this.x = s0.x; this.y = s0.y;
        if (this.type === "pool") {
          /* 暗夜荧光：出生点压在屏内边距里，直接进入爬行态。
             造形/步态/亮度全对齐参考视频：慢爬与急爬交替、腹部呼吸、鞘翅周期性张开"闪"一下。 */
          const pad = 34 * Math.pow(G.platform.S || 1, 0.4);
          this.x = Math.min(Math.max(this.x, b.x + pad), b.x + b.w - pad);
          this.y = Math.min(Math.max(this.y, b.y + pad), b.y + b.h - pad);
          this.driftAng = rand(0, Math.PI * 2);        // 行进方向（身体朝向固定朝上，不跟着转）
          this.driftTurn = rand(-0.4, 0.4);
          this.pulseT = rand(0, Math.PI * 2);          // 腹部呼吸相位（每只错开，不同步闪）
          this.ph = rand(0, Math.PI * 2);              // 触须/发光点的相位
          this.vx = Math.cos(this.driftAng); this.vy = Math.sin(this.driftAng);
          this.gaitT = 0; this.fast = false; this.spd = 0; this.moveK = 0;
          this.stepK = rand(0, Math.PI * 2);           // 六足步态相位
          // 三兽轮巡：开局第一只（小虫）原地亮起；之后补进来的都从屏幕外爬/跳进来
          const M0 = G.session && G.session.ffMix;
          const mixEnter = isFfMix() && M0 && (M0.round > 0 || M0.next > 0);
          this.applyToy(pickFfToy());                   // 小狗 / 老鼠 / 瓢虫 随机一种
          if (mixEnter) {
            const e = this.edgeSpot();
            this.x = e.x; this.y = e.y; this.driftAng = e.ang; this.driftTurn = 0;
            this.vx = Math.cos(e.ang); this.vy = Math.sin(e.ang);
            this.crawlAng = e.ang; this._headAng = e.ang; this.entering = true;
          }
          this.elytraK = 0.28; this.flareCd = rand(0.8, 2.2); this.flare = null;
          this.tpNext = rand(9, 13); this.tp = null; this.darkT = 0;
          this.emberAcc = 0;
          this.crawlAng = this.driftAng;               // 兼容旧字段
          this.state = "crawl"; this.stateT = 0; this.stateDur = 99;
          /* 走停节拍（PRD 4.6 V1.3）：敏锐度 poolK 与停顿状态机；freshWalk = 刚亮起先走一段 */
          const K0 = G.POOL_K || {};
          this.poolK = K0.init || 1;
          this.pauseT = 0; this.pauseDur = ((G.FIREFLY[this.stage || 1] || G.FIREFLY[1] || {}).pause) || 0.6;
          this.pauseAng = null; this.pauseTurnTo = null; this.nextAng = null;
          this.tpDue = false; this.aliveT = 0; this.quickN = 0;
          this.freshWalk = true; this.pauseGlow = 0; this.edgeIn = false;
          this.fade = 1;
          return;
        }
        this.baseY = this.y;
        this.state = "dart"; this.stateT = 0;
        this.stateDur = rand(this.def.dartMin, this.def.dartMax);
        const ang = rand(0, Math.PI * 2);
        this.vx = Math.cos(ang); this.vy = Math.sin(ang);
        this.wx = this.x + this.vx * 260; this.wy = this.y + this.vy * 260;
        this.fade = 1;
        return;
      }
      if (this.type === "mouse") {
        // 群鼠模式：无洞口——随机落位（互不重叠）+ 随机初始航向
        if (G.scene.mouseBg === "swarm") {
          for (let attempt = 0; attempt < 6; attempt++) {
            this.x = b.x + rand(0.08, 0.92) * b.w;
            this.y = b.y + rand(0.12, 0.88) * b.h;
            if (!preys.some(q => q !== this && Math.hypot(q.x - this.x, q.y - this.y) < 100)) break;
          }
          this.swimAng = rand(0, Math.PI * 2);
          this.state = "scurry"; this.stateT = 0; this.stateDur = rand(0.7, 1.6);
          this.fade = 1;
          return;
        }
        const idx0 = G.pickHoleIdx(this, -1);
        if (idx0 >= 0) this.setHole(idx0);
        else this.hole = { x: b.x + b.w / 2, y: b.y + b.h * 0.7 };
        this.state = "peek"; this.stateT = 0; this.mT = 0; this.mState = null;
        this.x = this.hole.x; this.y = this.hole.y; this.baseY = this.hole.y;
        this.lift = 64;
        return;
      }
      if (this.type === "butterfly") {
        this.warpIn();               // 从上/左/右屏外飞入（含首只）
        this.applyFlapImpulse();     // 带初始动量，入场即飞
        return;
      }
      if (this.type === "frog") {
        this.spawnOnPad();           // 落到一片空荷叶上开始蓄力
        return;
      }
      if (this.type === "tadpole") {
        /* 性格固定一生（对象跨重生复用，猫能记住每个个体的习惯）：
           30%「撞边回头」型 / 30%「穿过边从附近再露头」型 / 40% 随机型（沿用 foldP） */
        const tr = Math.random();
        this.tadType = tr < 0.3 ? "fold" : tr < 0.6 ? "pass" : "mix";
        this.tadSpawn(); return;
      }
      this.x = b.x + rand(0.15, 0.85) * b.w;
      this.y = b.y + rand(this.def.yMin, this.def.yMax) * b.h;
      this.baseY = this.y;
    }

    /* ============ 青蛙：荷叶跳跃四态机 ============ */
    /* 落到一片荷叶上：优先空叶（避免多只挤在一起），没有空叶则挑最空的一片并坐不同座位 */
    spawnOnPad() {
      const pads = (G.scene && G.scene.pads) || [];
      if (!pads.length) {
        const b = G.bounds();
        this.x = b.x + b.w / 2; this.y = b.y + b.h / 2;
        this.padIdx = -1; this.slot = -1; this.targetSlot = -1;
      } else {
        const occ = pads.map((_, i) => (G.padOccupants ? G.padOccupants(i).length : 0));
        const floating = (i) => (pads[i].sinkState || "float") === "float";   // 正在沉/已沉的叶不能落
        const freeSlot = (i) => (G.padFreeSlot ? G.padFreeSlot(i, this, true) : 0);
        let free = pads.map((_, i) => i).filter(i => i !== this.padIdx && floating(i) && occ[i] < 3 && freeSlot(i) >= 0);
        const empty = free.filter(i => occ[i] === 0);        // 空叶优先：多只青蛙不往同一片叶上堆
        if (empty.length) free = empty;
        else if (free.length) {
          const minOcc = Math.min.apply(null, free.map(i => occ[i]));
          free = free.filter(i => occ[i] === minOcc);
        }
        if (!free.length) free = pads.map((_, i) => i).filter(i => i !== this.padIdx && floating(i));
        if (!free.length) free = [0];
        const pick = free[Math.floor(rand(0, free.length))];
        const slot = freeSlot(pick);
        this.padIdx = pick;
        this.slot = slot >= 0 ? slot : 0;
        this.targetSlot = -1;
        this.shareScale = occ[pick] >= 1 ? 0.88 : 1;
        const off = G.padSlotPos ? G.padSlotPos(pads[pick], this.slot) : { dx: 0, dy: 0 };
        this.x = pads[pick].x + off.dx;
        this.y = pads[pick].y + off.dy;
      }
      this.fState = "crouch"; this.fT = 0; this.leapK = 0; this.jumpH = 0;
      this.chain = 0; this.rspT = 0; this.vanishT = 0; this.fade = 1;
      this.drownK = 0;
      this._visRot = 0; this._squash = 1;
      if (G.session && G.session.stage) this.stage = G.session.stage;
      this.pickTargetPad();
    }
    /* 选下一片落点荷叶：阶段①只挑最近的（短弧线好追），连跳第二跳必跨远 */
    pickTargetPad() {
      const pads = (G.scene && G.scene.pads) || [];
      if (!pads.length) { this.targetPadIdx = -1; this.targetSlot = -1; return; }
      const P = G.FROG_PARAMS[this.stage || 1] || G.FROG_PARAMS[1];
      // 占用：已落定的青蛙（slot ≥ 0 表示蹲在叶上）。跃空中的青蛙把"落点"也预留下来，
      // 否则两只同时跳向同一片叶会叠在一起（之前看到的重叠就是这么来的）
      const occ = pads.map((_, i) => (G.padOccupants ? G.padOccupants(i).length : 0));
      const booked = {};
      preys.forEach(q => {
        if (q === this || q.type !== "frog") return;
        if (q.fState === "leap" && q.targetPadIdx >= 0 && q.targetPadIdx !== this.padIdx) booked[q.targetPadIdx] = 1;
      });
      const freeSlot = (i) => (G.padFreeSlot ? G.padFreeSlot(i, this, true) : 0);
      const floating = (i) => (pads[i].sinkState || "float") === "float";
      const usable = (i) => i !== this.padIdx && floating(i) && occ[i] < 3 && freeSlot(i) >= 0;
      let cands = pads.map((_, i) => i).filter(i => usable(i) && !booked[i]);
      const empty = cands.filter(i => occ[i] === 0);            // 空叶优先
      if (empty.length) cands = empty;
      else if (cands.length) {
        // 只剩别人占着的叶：挑最空的那片（青蛙数多于空叶时才会走到这里）
        const minOcc = Math.min.apply(null, cands.map(i => occ[i]));
        cands = cands.filter(i => occ[i] === minOcc);
      }
      if (!cands.length) {
        // 全被预订：退一步允许与空中的青蛙同叶，但仍避开"已经三只"的叶
        cands = pads.map((_, i) => i).filter(i => usable(i));
      }
      if (!cands.length) cands = pads.map((_, i) => i).filter(i => i !== this.padIdx && floating(i) && occ[i] < 3);
      if (!cands.length) { this.targetPadIdx = this.padIdx; this.targetSlot = this.slot; return; }
      const cur = pads[this.padIdx] || pads[0];
      const dist = (i) => Math.hypot(pads[i].x - cur.x, pads[i].y - cur.y);
      if (P.roam) {
        // ④ 换场：周边 2 片叶距离内的荷叶都能选（gap = 相邻叶间距）
        const gap = (G.scene && G.scene.padNeighborDist) || 160;
        const around = cands.filter(i => dist(i) <= gap * P.roam * 0.9);
        if (around.length) cands = around;
      } else if (P.nearFirst > 0) {
        cands.sort((a, b) => dist(a) - dist(b));
        cands = cands.slice(0, Math.max(1, P.nearFirst));
      } else if (this.chain >= 1) {
        cands.sort((a, b) => dist(b) - dist(a));          // 连跳第二跳：取最远的一半
        cands = cands.slice(0, Math.max(1, Math.ceil(cands.length / 2)));
      }
      this.targetPadIdx = cands[Math.floor(rand(0, cands.length))];
      // 预订落点座位：两只青蛙跳同一片叶时也坐不同位置，不会落到同一个点上
      const ts = freeSlot(this.targetPadIdx);
      this.targetSlot = ts >= 0 ? ts : 0;
    }
    /* 蹲在叶上：跟随荷叶的漂浮（叶在缓慢移动，青蛙不能留在原地漂走） */
    followPad(pads) {
      const p = pads[this.padIdx];
      if (!p || this.slot < 0) return;
      const off = G.padSlotPos ? G.padSlotPos(p, this.slot) : { dx: 0, dy: 0 };
      this.x = p.x + off.dx;
      this.y = p.y + off.dy;
      this.baseY = this.y;
    }
    /* 荷叶被压沉：这只青蛙跟着落水（视觉下沉 + 淡出，随后换叶重生） */
    startDrown(pad) {
      if (this.fState === "drown" || this.vanishT > 0 || this.rspT > 0) return;
      this.slot = -1;
      this.drownX0 = this.x; this.drownY0 = this.y;
      this.drownDepth = (pad ? pad.r : 26) * rand(0.55, 0.9);
      this.drownK = 0; this.fT = 0;
      this.fState = "drown";
      if (G.padSplash) G.padSplash(this.x, this.y, (pad ? pad.r : 26) * 0.55, false);
    }
    startLeap() {
      const pads = (G.scene && G.scene.pads) || [];
      if (this.targetPadIdx < 0 || this.targetPadIdx === this.padIdx || !pads[this.targetPadIdx]) this.pickTargetPad();
      this.leapFromX = this.x; this.leapFromY = this.y;   // 从当前叶上的座位起跳
      this.slot = -1; this.shareScale = 1;                // 离叶即释放座位，别的青蛙可落这里
      this.fState = "leap"; this.fT = 0; this.leapK = 0;
      if (this.targetPadIdx >= 0 && pads[this.targetPadIdx]) pads[this.targetPadIdx].hint = performance.now();
      // 起跳不配音（只留视觉与落点光圈），声音全部留给落地后的"呱呱"
    }
    updateFrog(dt, t) {
      const pads = (G.scene && G.scene.pads) || [];
      const stage = (G.session && G.session.stage) || 1;
      if (this.stage !== stage) this.stage = stage;
      const P = G.FROG_PARAMS[this.stage] || G.FROG_PARAMS[1];
      const rhythm = this.fRhythm || 1;
      const crouchDur = P.crouch * rhythm;      // 这只青蛙自己的蓄力时长
      const settleDur = P.settle * rhythm;      // 静坐也跟着个体节奏走，周期不会整齐划一
      // 被拍中：先淡出（0.3s），再等 0.9s 从另一片荷叶水波里重生
      if (this.vanishT > 0) {
        this.vanishT -= dt;
        if (this.vanishT <= 0) { this.vanishT = 0; this.fade = 0; this.jumpH = 0; this.rspT = 0.9; }
        return;
      }
      if (this.rspT > 0) {
        this.rspT -= dt;
        if (this.rspT <= 0) { this.rspT = 0; this.spawnOnPad(); }
        return;
      }
      // 荷叶被三只青蛙压沉：跟着一起落水（沉下去 → 缩小淡出 → 换叶重生）
      if (this.fState === "drown") {
        this.fT += dt;
        const dk = Math.min(1, this.fT / 0.5);
        this.drownK = dk;
        this.x = this.drownX0;
        this.y = this.drownY0 + this.drownDepth * dk;
        this._squash = 1 - dk * 0.18;
        this._visRot = 0;
        if (dk >= 1) {
          this.drownK = 0; this.fade = 0; this.rspT = 1.0; this.fT = 0;
          this.fState = "crouch";
          if (G.padSplash) G.padSplash(this.x, this.y, 14, false);   // 入水的一小圈
        }
        return;
      }
      this.fade = 1;
      // 时长缩放：难度 / 自适应辅助 / 连击提速 全部压进同一乘子（与现有玩法一致）
      const k = clamp((this.speedMul || 1) * (this.adaptiveSlow || 1) * (this.comboSpeed || 1), 0.45, 2.4);
      this.fT += dt * k;
      const MS = Math.pow(G.platform.S || 1, 0.5);

      if (this.fState === "crouch") {
        this.followPad(pads);                 // 荷叶在漂：蹲着的青蛙跟着走
        // 蓄力末段点亮落点荷叶：猫的预判窗口
        if (crouchDur - this.fT <= P.prep && this.targetPadIdx >= 0 && pads[this.targetPadIdx]) {
          pads[this.targetPadIdx].hint = performance.now();
        }
        this._squash = 1 - Math.min(0.16, this.fT / Math.max(crouchDur, 0.01) * 0.16);
        this._visRot = 0;
        this.croakCd -= dt;
        if (this.croakCd <= 0) { this.croakCd = rand(3, 6); if (G.playFrogCroak) G.playFrogCroak(); }
        if (this.fT >= crouchDur) {
          // 多只青蛙：刚有同伴起跳时停在蓄力末段等一下，避免一整排同时蹦；
          // 等待时预兆光圈继续亮着，猫仍能预判。窗口只有 0.34s，单只完全不受影响。
          const now = (typeof t === "number" && isFinite(t)) ? t : ((G.session && G.session.time) || 0);
          if (now - frogLeapAt >= FROG_LEAP_GAP) {
            frogLeapAt = now;
            this.startLeap();
          } else {
            this.fT = crouchDur;
          }
        }
        return;
      }
      if (this.fState === "leap") {
        const B = pads[this.targetPadIdx];
        this.leapK = Math.min(1, this.fT / P.leap);
        const k2 = this.leapK;
        if (B) {
          // 终点取"预订座位"的当前位置（目标叶也在漂，所以每帧重算，落点始终准）
          const off = G.padSlotPos ? G.padSlotPos(B, this.targetSlot >= 0 ? this.targetSlot : 0) : { dx: 0, dy: 0 };
          const bx = B.x + off.dx, by = B.y + off.dy;
          const ax = this.leapFromX != null ? this.leapFromX : this.x;
          const ay = this.leapFromY != null ? this.leapFromY : this.y;
          this.x = ax + (bx - ax) * k2;
          this.y = ay + (by - ay) * k2;
          this.jumpH = 4 * 66 * MS * k2 * (1 - k2);        // 抛物线：最高点 ~66px
          this.faceDir = bx < ax ? -1 : 1;
        }
        this._visRot = (0.5 - k2) * 0.85;                  // 起跳抬头 → 落地低头
        this._squash = 1 + Math.sin(k2 * Math.PI) * 0.08;
        if (this.leapK >= 1) {
          this.padIdx = this.targetPadIdx;
          this.slot = this.targetSlot >= 0 ? this.targetSlot : 0;
          this.targetSlot = -1;
          const mine = (G.padOccupants ? G.padOccupants(this.padIdx).length : 0);
          this.shareScale = mine >= 2 ? 0.88 : 1;          // 同叶不止一只：略缩一点，少挡彼此
          this.followPad(pads);
          this.fState = "land"; this.fT = 0; this.jumpH = 0; this._squash = 0.82;
          if (G.playFrogLandCroak) G.playFrogLandCroak();   // 落地后"呱呱"两声（不再有起跳音）
          const pad = pads[this.padIdx];
          if (G.padSplash) G.padSplash(this.x, this.y, (pad ? pad.r : 40) * 0.95, false);   // 叶缘一圈水花
          else if (G.ripple) G.ripple(this.x, this.y, false);
          if (G.padSway) G.padSway(this.x, this.y);
          // 小荷叶一踩就沉（且不再浮起）；大荷叶要挤到第三只才压沉
          const landedPad = pads[this.padIdx];
          if (G.padSink && ((landedPad && landedPad.small) || mine >= 3)) G.padSink(this.padIdx);
        }
        return;
      }
      if (this.fState === "land") {
        this.followPad(pads);
        this._squash = 0.82 + Math.min(1, this.fT / 0.18) * 0.18;
        this._visRot = 0;
        if (this.fT >= P.land) {
          this.chain = (this.chain || 0) + 1;
          this.fT = 0;
          if (this.chain < (P.chain || 1)) {
            // 阶段③ 连跳：落地几乎不停顿，再跳一次（光圈立刻亮起，仍有预兆）
            this.pickTargetPad();
            this.fState = "crouch";
            this.fT = Math.max(0, crouchDur - 0.14);
            if (this.targetPadIdx >= 0 && pads[this.targetPadIdx]) pads[this.targetPadIdx].hint = performance.now();
          } else {
            this.chain = 0;
            this.fState = "settle";
          }
        }
        return;
      }
      // settle 静坐：呼吸起伏，随时可拍（+1）
      this.followPad(pads);
      this._squash = 1 + Math.sin(this.fT * 6) * 0.015;
      this._visRot = 0;
      if (this.fT >= settleDur) { this.fState = "crouch"; this.fT = 0; this.pickTargetPad(); }
    }
    /* 平滑泳姿：朝目标点转向——转向速率有上限（慢鱼更缓），近边提前缓弯，
       位置强制夹在屏内。鱼不会突然调头、也不会游出去淡出消失 */
    steerFish(dt, MS, b, sp, tx, ty) {
      if (this.headAng == null) this.headAng = this.dirX === 1 ? 0 : Math.PI;
      const speedK = clamp((this.speciesSpeed || 1) * 1.15, 0.5, 1.8);
      const rate = 1.9 * speedK;                                  // rad/s
      let want = Math.atan2(ty - this.y, tx - this.x);
      // 软边界：进入边缘缓冲带且朝外时，期望航向提前弯回屏内（缓弯，不是折返）
      const pad = 68 * MS;
      const L = b.x + pad, R = b.x + b.w - pad, T = b.y + pad, B = b.y + b.h - pad;
      if (this.x < L && Math.cos(want) < 0) want = 0;
      else if (this.x > R && Math.cos(want) > 0) want = Math.PI;
      if (this.y < T && Math.sin(want) < 0) want = Math.PI * 0.5;
      else if (this.y > B && Math.sin(want) > 0) want = -Math.PI * 0.5;
      // 转向速率上限
      let da = want - this.headAng;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      const maxTurn = rate * dt;
      this.headAng += clamp(da, -maxTurn, maxTurn);
      // 游动 + 硬夹屏内
      this.x += Math.cos(this.headAng) * sp * dt * MS;
      this.y += Math.sin(this.headAng) * sp * dt * MS;
      this.x = clamp(this.x, b.x + 10, b.x + b.w - 10);
      this.y = clamp(this.y, b.y + 10, b.y + b.h - 10);
      this.faceDir = Math.cos(this.headAng) >= 0 ? 1 : -1;
      // 阶段①②沿泳道：完成调头后翻转前进方向，避免目标点来回拉扯（转向本身仍是缓弯）
      if (this.stage < 3 && Math.cos(this.headAng) * (this.dirX || 1) < -0.55) this.dirX = -this.dirX;
    }
    newWaypoint() {
      const b = G.bounds();
      // 航点永远在屏内（鱼不出屏、不淡出消失）
      // 鱼群聚拢：航点围绕鱼群中心取点（不再满屏随机），让整群鱼一起移动
      if (this.type === "fish") {
        const g = schoolInfo(this);
        if (g) {
          this.wx = clamp(g.x + rand(-165, 165), b.x + 0.04 * b.w, b.x + 0.96 * b.w);
          this.wy = clamp(g.y + rand(-120, 120), b.y + this.def.yMin * b.h, b.y + this.def.yMax * b.h);
          return;
        }
      }
      this.wx = b.x + rand(0.04, 0.96) * b.w;
      this.wy = b.y + rand(this.def.yMin, this.def.yMax) * b.h;
    }
    dartNow() {
      this.burstT = 0.45;
      this.dartCd = rand(this.def.dartMin, this.def.dartMax) * (this.dartMul || 1);
      if (this.stage === 3) this.newWaypoint();
    }
    /* ============ Peppy Cat 式行为个性（只调节奏/轨迹/拖尾，不动命中盒） ============
       pulse  忽快忽慢（金鱼/锦鲤）   zigzag 突然转向（神仙鱼/小丑鱼/沙丁鱼）
       hop    弹跳+绒线拖尾（河豚）   stalk  潜伏突进（鲨鱼） */
    behaviorTick(dt, t) {
      if (!this.behavior) return 1;
      const b = this.behavior;
      if (b === "pulse") {
        // 忽快忽慢：速度在 0.72×~1.28× 间正弦波动（收敛到均值 1×，对齐 23 日前的整体游速）
        return 0.72 + 0.56 * (0.5 + 0.5 * Math.sin(t * 1.15 + this.phase));
      }
      if (b === "zigzag") {
        // 灵活换线：周期性换泳道 / 换航点（不再瞬间翻转方向，靠光滑转向完成）
        this.behT -= dt;
        if (this.behT <= 0) {
          this.behT = rand(1.4, 2.6);
          if (this.stage === 3) this.newWaypoint();
          else {
            const b2 = G.bounds();
            const top = b2.y + this.def.yMin * b2.h, bot = b2.y + this.def.yMax * b2.h;
            const lane = this.stage === 2 ? this.midY : this.baseY;
            const shifted = clamp(lane + rand(-95, 95), top + 12, bot - 12);
            if (this.stage === 2) this.midY = shifted; else this.baseY = shifted;
          }
        }
        return 1.05;
      }
      if (b === "hop") {
        // 弹跳：垂直起伏（毛线球式）+ 落地涟漪 + 绒线拖尾
        this.hopPhase += dt * 3.1;
        const cyc = Math.floor(this.hopPhase / Math.PI);
        if (this.hopCyc != null && cyc > this.hopCyc && G.session.running) {
          try { G.ripple(this.x, this.y + this.baseH * 0.4, true); } catch (e) {}
        }
        this.hopCyc = cyc;
        this.hopOff = Math.abs(Math.sin(this.hopPhase)) * 26;
        this.yarnAcc += dt;
        if (this.yarnAcc > 0.06) {
          this.yarnAcc = 0;
          this.trail.push({ x: this.x, y: this.y - this.hopOff });
          if (this.trail.length > 14) this.trail.shift();
        }
        for (let i = this.trail.length - 1; i >= 0; i--) {
          this.trail[i].life = (this.trail[i].life || 1) - dt * 1.15;
          if (this.trail[i].life <= 0) this.trail.splice(i, 1);
        }
        return 1.05 - 0.05 * (1 - Math.abs(Math.cos(this.hopPhase)));
      }
      if (b === "stalk") {
        // 潜伏突进：慢速巡游 2s 上下 → 0.9s 爆发突进，鲨鱼捕猎节奏
        this.stalkT -= dt;
        if (this.stalkT <= 0) {
          if (this.stalking) {
            this.stalking = false;
            this.stalkT = rand(0.7, 1.1);
            this.burstT = Math.max(this.burstT, this.stalkT + 0.25);
          } else {
            this.stalking = true;
            this.stalkT = rand(1.6, 2.8);
          }
        }
        return this.stalking ? 0.58 : 1.25;
      }
      return 1;
    }
    warpIn() {
      if (this.trail) this.trail.length = 0;      // 换位后旧绒线拖尾不能留在原地
      /* 水草森林：鲨鱼被拍掉后换品种重新从屏外游入，进场时播一次出场音乐。
         开局就已在水里的鲨鱼由 game.js 的 beginPlay 补播（开局时还没 running）。 */
      if (this.type === "fish" && this.species && this.species.key === "shark" &&
          G.session && G.session.sea && G.session.sea.key === "kelp" && G.session.running &&
          G.playSharkAppear) G.playSharkAppear();
      if (this.type === "butterfly") { this.butterflyEnter(); return; }
      const b = G.bounds(), m = 110, FD = 120;
      const top = b.y + this.def.yMin * b.h, bot = b.y + this.def.yMax * b.h;
      /* 小河/泳池（鱼不出屏）：从河岸边缘游入——贴着某条边落位、航向朝河内，
         再由 introT 做一小段淡入。原先是在屏内随机点凭空出现，浅水视角下那一下很像"瞬移"，
         改成贴边入场后，读起来就是"又有一条鱼从岸边游进来了"。 */
      if (this.type === "fish" && inPoolMode()) {
        const pad = 16 * Math.pow(G.platform.S || 1, 0.5);
        const others = preys.filter(q => q !== this && q.type === "fish" && q.vanishT <= 0);
        let best = null, bestD = -1;
        for (let attempt = 0; attempt < 5; attempt++) {
          const side = Math.floor(rand(0, 4));
          let x, y, ang;
          if (side === 0)      { x = b.x + pad;                    y = b.y + rand(0.15, 0.85) * b.h; ang = rand(-1.1, 1.1); }
          else if (side === 1) { x = b.x + b.w - pad;              y = b.y + rand(0.15, 0.85) * b.h; ang = Math.PI + rand(-1.1, 1.1); }
          else if (side === 2) { x = b.x + rand(0.15, 0.85) * b.w; y = b.y + pad;                    ang = Math.PI / 2 + rand(-1.1, 1.1); }
          else                 { x = b.x + rand(0.15, 0.85) * b.w; y = b.y + b.h - pad;               ang = -Math.PI / 2 + rand(-1.1, 1.1); }
          let dmin = 9999;
          for (let i = 0; i < others.length; i++) dmin = Math.min(dmin, Math.hypot(others[i].x - x, others[i].y - y));
          if (dmin > bestD) { bestD = dmin; best = { x, y, ang }; }
          if (dmin > 200) break;                 // 离同伴够远就收
        }
        this.x = best.x; this.y = best.y;
        this.swimAng = best.ang; this._visAng = best.ang;
        this.dirX = Math.cos(best.ang) >= 0 ? 1 : -1;
        this.faceDir = this.dirX;
        this.baseY = this.y;
        this.swimTurnCd = rand(1.6, 2.8);         // 入场后先直线游一段，别刚出现就拐弯
        if (this.stage === 2) this.midY = clamp(this.y, top + this.vAmp, bot - this.vAmp);
        this.newWaypoint();
        this.introT = 0.5;                        // 淡入 0.5s（update 里递减）
        this.fade = 0.05;
        if (G.ripple) { try { G.ripple(this.x, this.y, false); } catch (e) {} }
        return;
      }
      // 鱼群模式：第一条随机落位，后续贴着同伴入群（出生即在群里）
      if (this.type === "fish" && inSchoolMode()) {
        const mates = preys.filter(q => q !== this && q.type === "fish" && q.x != null);
        if (mates.length) {
          const m = mates[Math.floor(rand(0, mates.length))];
          this.x = clamp(m.x + rand(-80, 80), b.x + 30, b.x + b.w - 30);
          this.y = clamp(m.y + rand(-80, 80), b.y + 30, b.y + b.h - 30);
        } else {
          this.x = b.x + rand(0.15, 0.85) * b.w;
          this.y = b.y + rand(this.def.yMin, this.def.yMax) * b.h;
        }
        const a = rand(0, Math.PI * 2);
        this.vx = Math.cos(a) * this.def.speed;
        this.vy = Math.sin(a) * this.def.speed;
        this._visAng = a;
        this.faceDir = Math.cos(a) >= 0 ? 1 : -1;
        this.fade = 1;
        return;
      }
      const sides = this.stage === 3 ? [0, 1, 2, 3]
        : this.type === "butterfly"
          ? (Math.random() > 0.5 ? [2, 0, 1] : [1, 0, 2])   // 蝴蝶：上/左/右三向飞入
          : (Math.random() > 0.5 ? [0, 1] : [1, 0]);
      for (let attempt = 0; attempt < 4; attempt++) {
        const side = sides[attempt % sides.length];
        if (side === 0)      { this.x = b.x - m; this.y = b.y + rand(this.def.yMin, this.def.yMax) * b.h; this.dirX = 1; }
        else if (side === 1) { this.x = b.x + b.w + m; this.y = b.y + rand(this.def.yMin, this.def.yMax) * b.h; this.dirX = -1; }
        else if (side === 2) { this.x = b.x + rand(0.1, 0.9) * b.w; this.y = b.y - m; }
        else                 { this.x = b.x + rand(0.1, 0.9) * b.w; this.y = b.y + b.h + m; }
        const crowded = preys.some(q => q !== this && Math.hypot(q.x - this.x, q.y - this.y) < 90);
        if (!crowded) break;
      }
      if (this.dirX) this.faceDir = this.dirX;
      if (this.type === "fish") this.headAng = this.dirX === 1 ? 0 : Math.PI;   // 入场朝向与前进方向一致
      this.baseY = this.y;
      if (this.stage === 2) this.midY = clamp(this.y, top + this.vAmp, bot - this.vAmp);
      this.newWaypoint();
      this.fade = clamp(1 - m / FD, 0, 1);
    }
    /* 鱼群巡游：鲸鱼捕猎式"饵球"——全体小鱼聚成一个致密鱼团，
       群心缓慢漂移（共享虚拟引点），球内鱼群绕心旋转（漩涡），
       叠加局部 boids（质心/对齐/近距分离）与法线漫游，边界软反弹，朝向平滑跟随速度 */
    updateSchoolSwim(dt, t, sp, MS, b) {
      if (this.vx == null) {
        const a = rand(0, Math.PI * 2);
        this.vx = Math.cos(a) * sp; this.vy = Math.sin(a) * sp;
        this._visAng = a;
      }
      // 共享群心（漂移引点）：每帧只由第一条鱼推进（lastT 戳去重）
      const S = G.scene;
      if (!S.schoolC) {
        S.schoolC = {
          x: b.x + b.w * 0.5, y: b.y + b.h * 0.45,
          tx: b.x + b.w * 0.5, ty: b.y + b.h * 0.45,
          cd: 0, dir: Math.random() < 0.5 ? 1 : -1, flipCd: rand(5, 9), lastT: -1
        };
      }
      const C = S.schoolC;
      if (C.lastT !== t) {
        C.lastT = t;
        C.cd -= dt; C.flipCd -= dt;
        if (C.flipCd <= 0) { C.flipCd = rand(5, 9); C.dir = -C.dir; }   // 漩涡定期换向
        const dcx = C.tx - C.x, dcy = C.ty - C.y;
        const dc = Math.hypot(dcx, dcy);
        if (dc < 24 || C.cd <= 0) {                                      // 到点/超时 → 换漂移目标
          C.tx = b.x + rand(0.26, 0.74) * b.w;                           // 目标收在屏幕中部，鱼群不散到边缘
          C.ty = b.y + rand(0.24, 0.66) * b.h;
          C.cd = rand(4, 7);
        } else {
          C.x += dcx / dc * 52 * dt; C.y += dcy / dc * 52 * dt;          // 群心缓慢漂移（过快会拖散队形）
        }
      }
      // 局部 boids：质心 + 对齐 + 近距分离（22px，致密饵球）
      let cx = 0, cy = 0, ax = 0, ay = 0, n = 0, sx = 0, sy = 0;
      preys.forEach(q => {
        if (q === this || q.type !== "fish" || q.vx == null) return;
        const dx = q.x - this.x, dy = q.y - this.y;
        const d2 = dx * dx + dy * dy;
        cx += q.x; cy += q.y; ax += q.vx; ay += q.vy; n++;
        if (d2 < 22 * 22 && d2 > 1) {
          const dd = Math.sqrt(d2);
          sx -= dx / dd * (22 - dd); sy -= dy / dd * (22 - dd);
        }
      });
      let steerX = 0, steerY = 0;
      if (n > 0) {
        steerX += (cx / n - this.x) * 0.55 + (ax / n - this.vx) * 1.2 + sx * 2.6;
        steerY += (cy / n - this.y) * 0.55 + (ay / n - this.vy) * 1.2 + sy * 2.6;
      }
      // 群心聚拢（越远拉力越大）+ 绕心漩涡（饵球旋转，方向随 C.dir 定期翻转）
      const dxc = C.x - this.x, dyc = C.y - this.y;
      const dc = Math.hypot(dxc, dyc) || 1;
      const pull = sp * 2.2 * Math.min(1, dc / 130);           // 聚拢力加强：远处也被快速拉回（鱼群更紧）
      steerX += dxc / dc * pull + -dyc / dc * sp * 0.5 * C.dir;   // 漩涡减弱 → 绕行半径变小
      steerY += dyc / dc * pull + dxc / dc * sp * 0.5 * C.dir;
      // 侧向漫游：球内个体微摆，避免机械同步
      const wob = Math.sin(t * 1.3 + this.phase) * 0.26 * sp;
      steerX += -Math.sin(this._visAng) * wob;
      steerY += Math.cos(this._visAng) * wob;
      // 转向 + 速度钳制
      this.vx += steerX * dt; this.vy += steerY * dt;
      const v = Math.hypot(this.vx, this.vy) || 1;
      const cap = sp, min = sp * 0.65;
      if (v > cap) { this.vx *= cap / v; this.vy *= cap / v; }
      else if (v < min) { this.vx *= min / v; this.vy *= min / v; }
      this.x += this.vx * dt * MS;
      this.y += this.vy * dt * MS;
      // 边界软反弹（不出屏）
      const pad = 16 * MS;
      const L = b.x + pad, R = b.x + b.w - pad, T = b.y + pad, B = b.y + b.h - pad;
      if (this.x < L) { this.x = L; this.vx = Math.abs(this.vx); }
      else if (this.x > R) { this.x = R; this.vx = -Math.abs(this.vx); }
      if (this.y < T) { this.y = T; this.vy = Math.abs(this.vy); }
      else if (this.y > B) { this.y = B; this.vy = -Math.abs(this.vy); }
      // 朝向平滑跟随速度方向
      const ta = Math.atan2(this.vy, this.vx);
      let d = ta - this._visAng;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this._visAng += d * Math.min(1, dt * 8);
      this.faceDir = Math.cos(ta) >= 0 ? 1 : -1;
    }

    /* 泳池巡游：任意方向直线游动——随机航向 + 撞边反射 + 低频随机换向（直线段更长）；
       贴边换向只选"朝池内"的角度、长时间位移不足自动朝池心纠偏（角落不卡死）；
       视觉朝向平滑追赶航向（转身不瞬跳），帶极轻微摆动保持"活"感 */
    updatePoolSwim(dt, t, sp, MS, b) {
      if (this.swimAng == null) { this.swimAng = rand(0, Math.PI * 2); this._visAng = this.swimAng; }
      // 换向计时：间隔拉长（3.2~5.6s）→ 直线段更长；贴边时只允许朝池内的航向
      this.swimTurnCd = (this.swimTurnCd || rand(3.2, 5.6)) - dt;
      if (this.swimTurnCd <= 0) { this.swimTurnCd = rand(3.2, 5.6); this.swimAng = this.pickPoolHeading(b); }
      // 视觉角平滑追赶航向（按最短弧；限速 4.2rad/s，贴边反射时不至于原地猛甩尾）
      let dAng = this.swimAng - this._visAng;
      while (dAng > Math.PI) dAng -= Math.PI * 2;
      while (dAng < -Math.PI) dAng += Math.PI * 2;
      this._visAng += clamp(dAng * Math.min(1, dt * 9), -4.2 * dt, 4.2 * dt);
      // 直线游动 + 极轻微正弦摆动
      const ang = this._visAng + Math.sin(t * 3 + this.phase) * 0.05;
      this.x += Math.cos(ang) * sp * dt * MS;
      this.y += Math.sin(ang) * sp * dt * MS;
      // 撞边反射：只在「确实朝墙外游」时翻转航向（否则贴边会每帧反复翻转 → 尾巴抖动闪动）；
      // 位置无论如何都夹回池内
      const pad = 14 * MS;
      const L = b.x + pad, R = b.x + b.w - pad, T = b.y + pad, B = b.y + b.h - pad;
      if (this.x < L && Math.cos(this.swimAng) < 0)      this.swimAng = Math.PI - this.swimAng;
      else if (this.x > R && Math.cos(this.swimAng) > 0) this.swimAng = Math.PI - this.swimAng;
      if (this.y < T && Math.sin(this.swimAng) < 0)      this.swimAng = -this.swimAng;
      else if (this.y > B && Math.sin(this.swimAng) > 0) this.swimAng = -this.swimAng;
      this.x = clamp(this.x, L, R);
      this.y = clamp(this.y, T, B);
      // 卡死保险：连续 0.5s 位移不足（被夹在角落）→ 立即朝池心纠偏
      const moved2 = (this.x - (this._lx != null ? this._lx : this.x)) ** 2 + (this.y - (this._ly != null ? this._ly : this.y)) ** 2;
      this._stuckT = moved2 < 0.04 ? (this._stuckT || 0) + dt : 0;
      if (this._stuckT > 0.5) {
        this._stuckT = 0;
        this.swimAng = Math.atan2(b.y + b.h / 2 - this.y, b.x + b.w / 2 - this.x);
        this._visAng = this.swimAng;
      }
      this._lx = this.x; this._ly = this.y;
      // 左右朝向：按视觉角的水平分量判断，并留死区（垂直游动时不再每帧来回镜像 → 修复鱼尾闪动）
      const ca = Math.cos(this._visAng);
      if (ca > 0.34) this.faceDir = 1;
      else if (ca < -0.34) this.faceDir = -1;
    }

    /* 挑选航向：远离墙壁（90px 内）时纯随机；贴边时重 roll 到"分量朝池内"的角度，
       roll 不中兜底直接朝池心——保证换向不会把鱼抵在墙上/角落 */
    pickPoolHeading(b) {
      const nearL = this.x - b.x < 90, nearR = b.x + b.w - this.x < 90;
      const nearT = this.y - b.y < 90, nearB = b.y + b.h - this.y < 90;
      for (let i = 0; i < 10; i++) {
        const a = rand(0, Math.PI * 2);
        if (nearL && Math.cos(a) < 0.25) continue;
        if (nearR && Math.cos(a) > -0.25) continue;
        if (nearT && Math.sin(a) < 0.25) continue;
        if (nearB && Math.sin(a) > -0.25) continue;
        return a;
      }
      return Math.atan2(b.y + b.h / 2 - this.y, b.x + b.w / 2 - this.x);
    }

    vanish() {
      if (this.type === "butterfly" && this.state === "STARTLED") return;   // 惊飞中防重入
      // 青蛙：拍中要"干脆消失"，只留 0.16s 残影，观感交给 frogPop 的爆开特效
      if (this.type === "frog") { this.burstT = 0; this.vanishT = 0.16; return; }
      /* 蝌蚪被拍：0.26s 剪影收束（墨点/涟漪由命中层负责），随后进入 0.5–0.8s 重生冷却 */
      if (this.type === "tadpole") {
        this.burstT = 0; this.vanishT = 0.26;
        this.invulnT = (G.TADPOLE || {}).invuln || 0.24;
        this.tadOut = false; this.tadFold = 0; this.tadStartle = 0;
        return;
      }
      // 荧光小虫被拍：0.08s 收光即灭（第一版"一拍就灭"），updateFirefly 内接暗场后在别处亮起
      if (this.type === "pool") {
        this.burstT = 0; this.vanishT = 0.08;
        /* 敏锐度（PRD 4.6）：本只存活越短 = 猫反应越快 → 下次停顿越短；打得慢则放宽回去 */
        const K = G.POOL_K || {};
        const alive = this.aliveT || 0;
        let k = this.poolK == null ? (K.init || 1) : this.poolK;
        if (alive <= (K.quickAlive || 2.5)) {
          k *= (K.quick || 0.82);
          this.quickN = (this.quickN || 0) + 1;
          if (this.quickN >= (K.streakN || 3)) { k *= (K.streak || 0.94); this.quickN = 0; }
        } else if (alive > (K.slowAlive || 6)) {
          k *= (K.slow || 1.10);
          this.quickN = 0;
        } else {
          this.quickN = 0;
        }
        this.poolK = Math.max(K.min || 0.4, Math.min(K.max || 1.5, k));
        return;
      }
      /* 受惊滑回动画：室内老鼠 2026-12-01 再加 0.3s（0.3 → 0.6s），
         群鼠乱窜（swarm）与其他猎物保持 0.3s 不变 */
      this.vanishT = (this.type === "mouse" && !(G.scene && G.scene.mouseBg === "swarm")) ? 0.6 : 0.3;
      this.burstT = 0;
      if (this.type === "butterfly") {
        this.state = "STARTLED"; this.stateT = 0;
        this.landTarget = null;
        this.vx = (this.x > G.platform.W / 2 ? 1 : -1) * rand(180, 260);
        this.vy = -rand(80, 140);
        return;
      }
      if (this.type === "mouse" && !(G.scene && G.scene.mouseBg === "swarm")) {
        this.scared = true;
        this.state = "hole"; this.stateT = 0; this.mT = 0;
        this.x = this.hole.x; this.y = this.hole.y;
      }
      // 鱼群模式：被捕一条 → 邻近小鱼受惊四散（饵球被咬一口的炸开反应），速度上限会自然带回
      if (this.type === "fish" && inSchoolMode()) {
        preys.forEach(q => {
          if (q === this || q.type !== "fish" || q.vx == null) return;
          const dx = q.x - this.x, dy = q.y - this.y;
          const d = Math.hypot(dx, dy);
          if (d > 1) {
            const kk = (130 - Math.min(d, 130)) / 130 * 360 + 90;   // 全群拍散：近炸远也推
            q.vx += dx / d * kk; q.vy += dy / d * kk;
          }
        });
      }
    }
    enterStage(n) {
      this.stage = n;
      if (this.type === "mouse") return;
      const b = G.bounds();
      const top = b.y + this.def.yMin * b.h, bot = b.y + this.def.yMax * b.h;
      const base = n === 1 ? 0.34 : n === 2 ? 0.58 : 0.46;
      this.wagDur = clamp(base / ((this.speciesSpeed || 1) * (this.cruiser ? 1.3 : 1)), 0.22, 0.85);
      if (n === 1) {
        if (!this.dirX) this.dirX = Math.random() > 0.5 ? 1 : -1;
        this.baseY = clamp(this.y, top, bot);
        this.stageSpeed = 1.1;                  // 开局放缓：让猫先抓到、再加速
      } else if (n === 2) {
        this.vAmp = Math.min((bot - top) * 0.28, Math.max(b.h * 0.16, 60));
        this.midY = clamp(this.y, top + this.vAmp, bot - this.vAmp);
        this.stageSpeed = 1.2;
      } else {
        this.stageSpeed = 1.0;
        this.newWaypoint();
      }
    }

    /* ============ 主分发 ============ */
    update(dt, t) {
      const b = G.bounds();
      const MS = Math.pow(G.platform.S || 1, 0.5);   // 大屏下按比例略微提速，保持相对运动手感
      this.comboSpeed += ((this.comboSpeedTarget || 1) - this.comboSpeed) * Math.min(1, dt * 6);
      if (this.despawn != null) {                 // 数量下调：淡出后从场上移除
        this.despawn -= dt;
        this.fade = Math.max(0, this.despawn / 0.3);
        if (this.despawn <= 0) { const di = preys.indexOf(this); if (di >= 0) preys.splice(di, 1); }
        return;
      }
      if (this.type === "mouse")   {
        if (G.scene.mouseBg === "swarm") { this.updateSwarmMouse(dt, t); return; }
        this.updateMouse(dt, t); return;
      }
      if (this.type === "butterfly") { this.updateButterfly(dt, t); return; }
      if (this.type === "frog") { this.updateFrog(dt, t); return; }
      if (this.type === "pool") { this.updateFirefly(dt, t); return; }
      if (this.type === "tadpole") { this.updateTadpole(dt, t); return; }
      if (this.type === "laser") { this.updateLaser(dt, t); return; }
      // ---- 鱼：三阶段 ----
      const d = this.def;
      this.dartCd -= dt; this.burstT -= dt;
      // 冲刺只给「游速快」的鱼种（鲨鱼/沙丁鱼）；慢鱼与普通鱼恒速巡游，不做突然加速
      const canDash = !!(this.species && this.species.burst && this.species.speed >= 1.0);
      // 泳池模式：定时冲刺移除——恒速巡游，节奏靠随机换向计时与撞边反射
      if (this.type === "fish" && inPoolMode()) { this.burstT = 0; this.dartCd = 1; }
      else if (this.cruiser || !canDash) this.burstT = 0;
      else if (this.dartCd <= 0) this.dartNow();
      if (this.stage !== G.session.stage) this.enterStage(G.session.stage);
      if (this.vanishT > 0) {
        this.vanishT -= dt;
        if (this.vanishT <= 0) { this.vanishT = 0; if (this.type === "fish") this.pickFishSpecies(); this.warpIn(); }
      }
      const behSp = this.behaviorTick(dt, t);   // Peppy Cat 式行为节奏（无 behavior 返回 1）
      // 鱼群巡游：屏蔽单体冲刺（burst 会把个别小鱼甩出鱼团，导致队形散开）
      const burstMul = (this.burstT > 0 && canDash && !inSchoolMode()) ? (this.speciesBurst || 3.1) : 1;
      const sp = d.speed * this.speedMul * this.comboSpeed * this.adaptiveSlow * this.speciesSpeed * (this.cruiser ? 1.5 : 1) * this.stageSpeed * behSp * burstMul;
      // 泳池模式：任意方向直线巡游（随机航向 + 撞边反射 + 定时/冲刺换向），不走三阶段
      if (this.type === "fish" && inPoolMode()) {
        this.updatePoolSwim(dt, t, sp, MS, b);
      } else if (this.type === "fish" && inSchoolMode()) {
        this.updateSchoolSwim(dt, t, sp, MS, b);       // 鱼群模式：boids 结群游动
      } else if (this.stage === 3) {
        // 阶段③：朝航点平滑转向（转向速率有上限，绝不瞬间调头）
        this.steerFish(dt, MS, b, sp, this.wx, this.wy);
        const dx = this.wx - this.x, dy = this.wy - this.y;
        if (dx * dx + dy * dy < 3600) this.newWaypoint();
      } else {
        // 阶段①②：沿泳道前进，纵向缓慢收敛到泳道高度（同样的平滑转向模型）
        const laneY = this.stage === 1 ? this.baseY : this.midY;
        this.steerFish(dt, MS, b, sp, this.x + this.dirX * 320, laneY);
      }
      // 边界：位置已在 steerFish 内夹在屏内，鱼不会游出屏幕淡出消失
      if (this.introT > 0) {                    // 小河模式：从岸边游入的一小段淡入
        this.introT = Math.max(0, this.introT - dt);
        this.fade = clamp(1 - this.introT / 0.5, 0.05, 1);
      } else this.fade = 1;
    }

    /* ============ 老鼠：peek → dart → hole ============ */
    setHole(idx) {
      if (idx < 0) return;
      const S = G.scene;
      if (this.holeIdx >= 0 && S.holeOwners[this.holeIdx] === this) S.holeOwners[this.holeIdx] = null;
      this.holeIdx = idx;
      S.holeOwners[idx] = this;
      this.hole = S.holes[idx];
    }
    startDart() {
      const st = G.MOUSE_STAGE[G.session.stage];
      const S = G.scene;
      let idx = -1;
      if (st.adjacent && S.holes.length > 1) {
        const order = S.holes.map((h, i) => i).sort((a, b2) => S.holes[a].x - S.holes[b2].x);
        const cur = order.indexOf(this.holeIdx);
        const cand = [];
        if (cur > 0) cand.push(order[cur - 1]);
        if (cur < order.length - 1) cand.push(order[cur + 1]);
        const ok = cand.filter(i => !S.holeOwners[i] || S.holeOwners[i] === this);
        if (ok.length) idx = ok[Math.floor(rand(0, ok.length))];
      }
      if (idx < 0) idx = G.pickHoleIdx(this, this.holeIdx);
      if (idx < 0 || idx === this.holeIdx) { this.state = "hole"; return; }
      this.dartFromY = this.hole.y;
      this.dartStartX = this.x;
      this.setHole(idx);
      this.dartTarget = this.hole;
      this.state = "dart";
      G.dustBurst(this.x, this.dartFromY + 6, 2);
    }
    /* ============ 群鼠乱窜：俯视群鼠状态机 ============
       无洞口——scurry 直线疾走（随机航向+撞边反射）→ 随机换向或短暂停顿（停顿=主要命中窗口）；
       被拍中走 vanish 动画，结束后随机换位重生，满屏数量恒定 */
    updateSwarmMouse(dt, t) {
      const b = G.bounds(), MS = Math.pow(G.platform.S || 1, 0.5);
      if (this.swimAng == null) this.swimAng = rand(0, Math.PI * 2);
      if (this._visAng == null) this._visAng = this.swimAng;   // 朝向单独初始化（spawn 只给了 swimAng）
      // 步态权重兜底（非 swarm 构造路径或旧数据）
      if (!this._scDur) { this._scDur = [1.4, 2.8]; this._pauseP = 0.45; this._turnAmp = 0.45; this._pauseDur = 0.4; }
      // 消失动画：倒计时结束随机换位重生
      if (this.vanishT > 0) {
        this.vanishT -= dt;
        if (this.vanishT <= 0) {
          this.vanishT = 0;
          for (let attempt = 0; attempt < 5; attempt++) {
            this.x = b.x + rand(0.1, 0.9) * b.w;
            this.y = b.y + rand(0.14, 0.86) * b.h;
            if (!preys.some(q => q !== this && q.vanishT <= 0 && Math.hypot(q.x - this.x, q.y - this.y) < 100)) break;
          }
          this.swimAng = rand(0, Math.PI * 2); this._visAng = this.swimAng;
          this.state = "scurry"; this.stateT = 0; this.stateDur = rand(this._scDur[0], this._scDur[1]);
          this.fade = 1;
        }
        return;                                   // 消失期间不移动
      }
      if (this.state == null) { this.state = "scurry"; this.stateT = 0; this.stateDur = rand(this._scDur[0], this._scDur[1]); }

      const pad = 20 * MS;
      const L = b.x + pad, R = b.x + b.w - pad, T = b.y + pad, B = b.y + b.h - pad;

      // 节奏：直爬一段 → 偶尔停一下；换向只做小幅调整（不画圈）——步态权重驱动
      this.stateT += dt;
      if (this.state === "pause") {
        if (this.stateT >= this.stateDur) { this.state = "scurry"; this.stateT = 0; this.stateDur = rand(this._scDur[0], this._scDur[1]); }
      } else if (this.stateT >= this.stateDur) {
        this.stateT = 0;
        if (Math.random() < this._pauseP) { this.state = "pause"; this.stateDur = this._pauseDur * rand(0.85, 1.3); }   // 停驻嗅探 = 命中窗口（时长带个体抖动，坐姿展示更自然）
        else { this.stateDur = rand(this._scDur[0], this._scDur[1]); this._turnTo = this.swimAng + rand(-this._turnAmp, this._turnAmp); }   // 小幅转向也平滑过渡
      }

      // 邻鼠感知：统计周围同类（含停驻鼠）得到分离方向——移动时平滑绕行，防止互相叠上（2026-12-01 用户反馈）
      const SepR = 96 * MS;                       // 感知半径：略大于两鼠并排宽度（与落位 100px 最小间距同量级）
      let sepX = 0, sepY = 0, sepW = 0;
      preys.forEach(q => {
        if (q === this || q.type !== "mouse" || q.vanishT > 0) return;
        const dx = this.x - q.x, dy = this.y - q.y;
        const d = Math.hypot(dx, dy) || 0.001;
        if (d < SepR) { const w = 1 - d / SepR; sepX += dx / d * w; sepY += dy / d * w; sepW += w; }
      });
      this._sepBrake = 1;
      if (sepW > 0.02 && this.state !== "pause") {
        // 分离方向并入航向：转向速率有上限（≤1.8 rad/s，平滑绕行不突然掉头，路线尽量保持直线）；
        // 与邻鼠对头时略减速让行
        const away = Math.atan2(sepY, sepX);
        let da = away - this.swimAng;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        this.swimAng += clamp(da, -1.8 * dt, 1.8 * dt);
        if (Math.cos(da) < -0.35) this._sepBrake = 0.72;
      }

      if (this.state !== "pause") {
        // SWARM_SLOW 0.85：整体降速（2026-12-01 用户反馈"移动速度减低一点"），跑段短、停驻多
        const sp = this.def.speed * this.speedMul * (1 + ((G.session.stage || 1) - 1) * 0.16)
          * (this.adaptiveSlow || 1) * (this.comboSpeed || 1) * (this.mSpeed || 1) * (this._sepBrake || 1) * 0.85;   // mSpeed：花色速度差异（dash 快 / stride 慢）
        this._moveSp = sp;   // 暴露真实移动速度（px/s）给渲染层，腿部步频与其匹配
        // 撞墙后的新航向：逐步转过去（沿墙滑行），不瞬间甩头
        if (this._turnTo != null) {
          let da = this._turnTo - this.swimAng;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          const step = (3.6 + this._turnAmp * 1.5) * dt;
          this.swimAng += clamp(da, -step, step);
          if (Math.abs(da) < 0.06) this._turnTo = null;
        }
        // 直线前进（位移沿当前朝向，不绕目标点转圈）
        this.x += Math.cos(this.swimAng) * sp * dt * MS;
        this.y += Math.sin(this.swimAng) * sp * dt * MS;
        // 撞墙：夹回屏内 + 指定一个朝屏内的新航向（下面逐步转过去）
        let bumped = false;
        if (this.x < L)      { this.x = L; this._turnTo = rand(-0.7, 0.7); bumped = true; }
        else if (this.x > R) { this.x = R; this._turnTo = Math.PI + rand(-0.7, 0.7); bumped = true; }
        if (this.y < T)      { this.y = T; this._turnTo = Math.PI / 2 + rand(-0.7, 0.7); bumped = true; }
        else if (this.y > B) { this.y = B; this._turnTo = -Math.PI / 2 + rand(-0.7, 0.7); bumped = true; }
        if (bumped) { this.stateT = 0; this.stateDur = rand(this._scDur[0], this._scDur[1]); }
      }

      // 重叠硬性分开（兜底）：停驻鼠原地不动（命中窗口不被推移），移动鼠让位；都在动则各让一半
      const HardR = 60 * MS;
      preys.forEach(q => {
        if (q === this || q.type !== "mouse" || q.vanishT > 0) return;
        const dx = this.x - q.x, dy = this.y - q.y;
        const d = Math.hypot(dx, dy) || 0.001;
        if (d >= HardR) return;
        const push = HardR - d, nx = dx / d, ny = dy / d;
        if (this.state !== "pause") {
          this.x += nx * push * (q.state === "pause" ? 0.85 : 0.5);
          this.y += ny * push * (q.state === "pause" ? 0.85 : 0.5);
          if (q.state !== "pause") { q.x -= nx * push * 0.5; q.y -= ny * push * 0.5; }
        } else if (q.state !== "pause") {
          q.x -= nx * push * 0.85; q.y -= ny * push * 0.85;
        }
      });

      // 位置兜底夹在屏内
      this.x = clamp(this.x, b.x + 16 * MS, b.x + b.w - 16 * MS);
      this.y = clamp(this.y, b.y + 16 * MS, b.y + b.h - 16 * MS);
      // 渲染朝向快速对齐实际航向（撞墙换向时也不会长时间背对前进方向）
      let dv = this.swimAng - this._visAng;
      while (dv > Math.PI) dv -= Math.PI * 2;
      while (dv < -Math.PI) dv += Math.PI * 2;
      this._visAng += clamp(dv, -9 * dt, 9 * dt);
      this.faceDir = Math.cos(this.swimAng) >= 0 ? 1 : -1;
    }

    updateMouse(dt, t) {
      if (this.stage !== G.session.stage) this.enterStage(G.session.stage);
      if (this.vanishT > 0) {
        this.vanishT -= dt;
        const p = 1 - Math.max(this.vanishT, 0) / 0.6;
        this.lift = p * p * 64;
        this.fade = 1;   // 受惊滑回洞里全程可见
        if (this.vanishT <= 0) { this.vanishT = 0; this.state = "hole"; this.lift = 64; this.mT = 0; this.mState = null; }
        return;
      }
      if (this.mState !== this.state) {
        this.mState = this.state; this.mT = 0;
        if (this.state === "hole") {
          /* 洞内等待：2026-12-01 三次反馈整体再 +0.3s（阶段③ 0.45–0.85 → 0.75–1.15，
             阶段① 0.55–0.95 → 0.85–1.25，阶段② 0.42–0.75 → 0.72–1.05）。
             scared（被拍中滑回洞里 → 再漏出）再 +0.2s：0.40–0.65 → 0.60–0.85，不再秒探头 */
          this.holeWait = this.scared ? rand(0.60, 0.85)
            : G.session.stage === 1 ? rand(0.85, 1.25) : G.session.stage === 2 ? rand(0.72, 1.05) : rand(0.75, 1.15);
        }
        if (this.state === "peek") {
          this.scared = false;
          this.peekFirst = Math.random() > 0.5 ? 1 : -1;   // 左右各看一次：先看的方向随机
          const st0 = G.MOUSE_STAGE[G.session.stage];
          const dur0 = st0.peek / Math.sqrt(Math.max(this.comboSpeed || 1, 1));
          /* 假缩回只在阶段①②出现（peek 够久才有意义）；阶段③ peek 虽已拉长到 1.4，
             但保持原有「快速轮换无假动作」的手感，不随降速解锁 */
          this.fakeAt = (G.session.stage !== 3 && st0.fakeP > 0 && Math.random() < st0.fakeP && dur0 > 1.1) ? rand(0.5, dur0 - 0.45) : -1;
        }
      }
      this.mT += dt;
      const stage = G.session.stage;
      /* 出/入洞动画时长：2026-12-01 二次反馈再慢 50%（阶段③ 0.25s → 0.375s，其余 0.15s → 0.225s），
         冒头换头朝向与缩回都更从容；探头停留时长不受影响。 */
      const slideDur = stage >= 3 ? 0.375 : 0.225;
      if (this.state === "peek") {
        this.fade = 1;
        const st = G.MOUSE_STAGE[stage];
        const peekDur = st.peek / Math.sqrt(Math.max(this.comboSpeed || 1, 1));
        // 左右探头各一次即跑：前 45% 看一边、中 45% 看另一边，看完立即进入逃跑判定
        this.faceDir = this.mT < peekDur * 0.45 ? this.peekFirst : -this.peekFirst;
        this.y = this.hole.y;
        const rp = Math.min(this.mT / slideDur, 1);  // 探头动画（原 0.24s → 0.15s；阶段③降速到 0.25s）
        const eased = 1 - Math.pow(1 - rp, 3);
        let lift = (1 - eased) * 64;
        if (rp >= 1) {
          lift += Math.sin(this.mT * 9 + this.phase) * 1.4;
          if (this.fakeAt >= 0 && this.mT >= this.fakeAt) {
            const ft = (this.mT - this.fakeAt) / 0.36;
            if (ft < 1) lift = Math.max(lift, 64 - Math.sin(ft * Math.PI) * 26);
            else this.fakeAt = -1;
          }
        }
        this.lift = lift;
        if (this.mT >= peekDur) {
          if (Math.random() < st.dartP) this.startDart();
          else { this.state = "hole"; }
        }
      } else if (this.state === "dart") {
        this.fade = 1;
        const st = G.MOUSE_STAGE[stage];
        const dir = this.dartTarget.x >= this.x ? 1 : -1;
        this.faceDir = dir;
        const sp = st.dartSpeed * Math.sqrt(Math.max(this.comboSpeed || 1, 1)) * (this.adaptiveSlow || 1) * (this.mSpeed || 1);
        this._moveSp = sp;   // 暴露真实冲刺速度（px/s）给渲染层，腿部步频与其匹配
        this.x += dir * sp * dt * Math.pow(G.platform.S || 1, 0.5);
        // 跨排逃窜 y 插值（同排退化为定值）
        const totalDx = this.dartTarget.x - this.dartStartX;
        const prog = Math.abs(totalDx) > 1 ? Math.min(1, (this.x - this.dartStartX) / totalDx) : 1;
        this.y = this.dartFromY + (this.hole.y - this.dartFromY) * prog - Math.abs(Math.sin(this.mT * 13)) * 3;
        this.lift = Math.abs(Math.sin(this.mT * 22)) * 6;
        this.pawAcc += sp * dt;
        if (this.pawAcc > 34) { this.pawAcc = 0; G.pawPrint(this.x, this.y + 14 + rand(-3, 3), dir); }
        if ((dir > 0 && this.x >= this.dartTarget.x) || (dir < 0 && this.x <= this.dartTarget.x)) {
          this.x = this.dartTarget.x;
          G.dustBurst(this.hole.x, this.hole.y + 6, 3);
          this.state = "hole";
        }
      } else {
        // hole：缩回洞内等待（下滑动画 0.15s，阶段③降速到 0.25s，之后隐身）
        if (this.mT < slideDur) this.lift = Math.pow(this.mT / slideDur, 2) * 64;
        else this.lift = 64;
        this.fade = this.mT < slideDur ? 1 : 0;   // 对齐原型 hole 态 opacity=0
        if (this.mT >= (this.holeWait || 0.7)) {
          const ni = G.pickHoleIdx(this, this.holeIdx);
          if (ni >= 0) this.setHole(ni);
          this.x = this.hole.x; this.y = this.hole.y; this.baseY = this.hole.y;
          this.state = "peek";
        }
      }
    }

    /* ============ 蝴蝶：七态 ============ */
    enterButterflyStage(n) {
      this.stage = n;
      const P = G.BFLY_PARAMS[n];
      this.glideDur = rand(P.glide[0], P.glide[1]);
      if (P.land) this.landInterval = P.land.interval();
      this.flyT = 0;
    }
    applyFlapImpulse() {
      const P = G.BFLY_PARAMS[this.stage] || G.BFLY_PARAMS[1];
      const dir = this.faceDir || 1;
      const aux = this.speedMul * (this.speciesSpeed || 1) * (this.adaptiveSlow || 1) * Math.sqrt(this.comboSpeed || 1);
      this.vx = dir * rand(P.impulse[0], P.impulse[1]) * aux;
      const b = G.bounds();
      const bandTop = b.y + 0.28 * b.h, bandBot = b.y + 0.68 * b.h;
      let up;
      if (this.y < bandTop - 70)      up = rand(-24, -8);
      else if (this.y < bandTop)      up = rand(P.up[0], P.up[1]) * 0.3;
      else if (this.y > bandBot)      up = rand(P.up[1], P.up[1] * 1.6);
      else                            up = rand(P.up[0], P.up[1]);
      this.vy = -up * aux;
      this.flapImpulse = 1.8;
    }
    tryLand() {
      if (!G.gardenFlowers.length) return;
      let best = null, bd = Infinity;
      G.gardenFlowers.forEach(f => {
        const dist = Math.hypot(f.x - this.x, f.y - this.y);
        if (dist < bd) { bd = dist; best = f; }
      });
      if (!best || bd > Math.max(G.platform.W * 0.45, 260)) return;
      this.landTarget = best;
      this.landStartX = this.x; this.landStartY = this.y;
      this.state = "LANDING"; this.stateT = 0;
    }
    /* 蝴蝶入场：四向随机（含底部）+ 一定概率在屏内任意位置淡入 */
    butterflyEnter() {
      const b = G.bounds(), m = 110, FD = 120;
      const crowdedAt = (x, y) => preys.some(q => q !== this && Math.hypot(q.x - x, q.y - y) < 90);
      if (Math.random() < 0.28) {
        // 屏内淡入：任意位置出现，淡入 0.35s
        let x = b.x + b.w / 2, y = b.y + b.h / 2;
        for (let i = 0; i < 6; i++) {
          const nx = b.x + rand(0.12, 0.88) * b.w, ny = b.y + rand(0.30, 0.66) * b.h;
          x = nx; y = ny;
          if (!crowdedAt(nx, ny)) break;
        }
        this.x = x; this.y = y;
        this.faceDir = Math.random() > 0.5 ? 1 : -1;
        this.fadeInT = 0.35;
        this.fade = 0;
        this.baseY = this.y;
        return;
      }
      // 四向飞入：左/右/上/下随机（下方向上飞入也自然）
      const sides = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
      for (let attempt = 0; attempt < 4; attempt++) {
        const side = sides[attempt % sides.length];
        if (side === 0)      { this.x = b.x - m;     this.y = b.y + rand(0.25, 0.68) * b.h; this.dirX = 1;  this.faceDir = 1; }
        else if (side === 1) { this.x = b.x + b.w + m; this.y = b.y + rand(0.25, 0.68) * b.h; this.dirX = -1; this.faceDir = -1; }
        else if (side === 2) { this.x = b.x + rand(0.1, 0.9) * b.w; this.y = b.y - m;      this.faceDir = Math.random() > 0.5 ? 1 : -1; }
        else                 { this.x = b.x + rand(0.1, 0.9) * b.w; this.y = b.y + b.h + m; this.faceDir = Math.random() > 0.5 ? 1 : -1; }
        if (!crowdedAt(this.x, this.y)) break;
      }
      this.fadeInT = 0;
      this.baseY = this.y;
      this.fade = clamp(1 - m / FD, 0, 1);
      const ex = (G.BFLY_PARAMS[this.stage] || {}).exit || [7, 11];
      this.exitCd = rand(ex[0], ex[1]);
    }
    /* 主动飞出屏幕：朝某个边界外侧直线飞走，边界外渐隐后重新入场 */
    startExit() {
      const b = G.bounds();
      const side = Math.floor(rand(0, 4));
      let tx, ty;
      if (side === 0)      { tx = b.x - 200;        ty = this.y + rand(-60, 60); }
      else if (side === 1) { tx = b.x + b.w + 200;  ty = this.y + rand(-60, 60); }
      else if (side === 2) { tx = this.x + rand(-60, 60); ty = b.y - 200; }
      else                 { tx = this.x + rand(-60, 60); ty = b.y + b.h + 200; }
      const d = Math.max(Math.hypot(tx - this.x, ty - this.y), 1);
      const sp = rand(150, 210) * this.speedMul * (this.speciesSpeed || 1) * Math.sqrt(G.platform.S || 1);
      this.exVx = (tx - this.x) / d * sp;
      this.exVy = (ty - this.y) / d * sp;
      if (Math.abs(this.exVx) > 8) this.faceDir = this.exVx > 0 ? 1 : -1;
      this.state = "EXIT"; this.stateT = 0;
      this.landTarget = null;
    }
    takeOff() {
      const P = G.BFLY_PARAMS[this.stage] || G.BFLY_PARAMS[2];
      this.state = "TAKEOFF"; this.stateT = 0;
      this.flyT = 0;
      if (P.land) this.landInterval = P.land.interval();
      if (this.landTarget) this.landTarget.nudgeT = 0.36;   // 离花轻颤
    }
    updateButterfly(dt, t) {
      const b = G.bounds();
      if (this.stage !== G.session.stage) this.enterButterflyStage(G.session.stage);
      const P = G.BFLY_PARAMS[this.stage] || G.BFLY_PARAMS[1];
      // 飞一段时间后，有概率主动飞出屏幕（之后会从任意位置重新入场）
      const st0 = this.state;
      if (st0 === "FLAP" || st0 === "GLIDE" || st0 === "HOVER") {
        this.exitCd -= dt;
        if (this.exitCd <= 0) {
          const ex = P.exit || [7, 11];
          this.exitCd = rand(ex[0], ex[1]);
          if (Math.random() < 0.55 && this.state !== "LANDING") { this.startExit(); this.flyT = 0; }
        }
      }
      if (this.state === "STARTLED") {
        this.stateT += dt;
        const p = Math.min(this.stateT / 0.4, 1);
        this.x += this.vx * dt; this.y += this.vy * dt;
        this.vx *= Math.pow(0.3, dt); this.vy *= Math.pow(0.3, dt);
        this.vanishT = 0.3 * (1 - p);
        if (p >= 1) {
          this.vanishT = 0;
          this.warpIn();
          this.state = "HOVER"; this.stateT = 0;
          this.hoverY0 = this.y;                // 瞬移后必须锚定新位置（GLIDE→HOVER 同款）：否则 HOVER 物理把陈旧 hoverY0(0) 写回，蝶卡到顶后反复重瞬移
          this.hoverDur = 0.3;                  // 惊飞后先悬停 0.3s 再加速（给猫反应窗口）
        }
        return;
      }
      this.stateT += dt;
      if (this.state === "FLAP") {
        if (this.stateT >= this.flapDur) {
          this.state = "GLIDE"; this.stateT = 0;
          this.glideDur = rand(P.glide[0], P.glide[1]);
        }
      } else if (this.state === "GLIDE") {
        this.turnCd -= dt;
        if (this.turnCd <= 0 && Math.random() < P.turn * dt * 60) {
          this.vx = -this.vx * rand(0.6, 1.2);
          this.faceDir = -this.faceDir;
          this.flapImpulse = 2.2;
          this.turnCd = 0.6;
        }
        if (P.land) {
          this.flyT += dt;
          if (this.flyT > this.landInterval) {
            this.flyT = 0; this.landInterval = P.land.interval();
            if (Math.random() < P.land.chance) this.tryLand();
          }
        }
        if (this.state === "GLIDE" && this.stateT >= this.glideDur) {
          this.stateT = 0;
          if (this.stage >= 2 && Math.random() < P.hoverChance) {
            this.state = "HOVER";
            this.hoverDur = this.stage === 3 ? rand(0.4, 0.8) : rand(0.6, 1.5);
            this.hoverY0 = this.y;
          } else {
            this.state = "FLAP";
            this.flapDur = rand(0.16, 0.26);
            this.applyFlapImpulse();
            G.scalesBurst(this.x, this.y + 10, 2);
          }
        }
      } else if (this.state === "HOVER") {
        if (this.stateT >= this.hoverDur) {
          this.state = "FLAP"; this.stateT = 0;
          this.flapDur = rand(0.16, 0.26);
          this.applyFlapImpulse();
          G.scalesBurst(this.x, this.y + 10, 2);
        }
      } else if (this.state === "LANDING") {
        if (!this.landTarget) { this.state = "FLAP"; this.stateT = 0; this.applyFlapImpulse(); }
        else {
          const lp = Math.min(this.stateT / 0.35, 1);
          const eased = 1 - Math.pow(1 - lp, 3);
          const tx = this.landTarget.x, ty = this.landTarget.y - 14;
          this.x = this.landStartX + (tx - this.landStartX) * eased;
          this.y = this.landStartY + (ty - this.landStartY) * eased;
          if (lp >= 1) {
            this.state = "RESTING"; this.stateT = 0;
            this.restDur = P.land ? P.land.dur() : 1.2;
          }
        }
      } else if (this.state === "RESTING") {
        this.x = this.landTarget.x;
        this.y = this.landTarget.y - 14 + Math.sin(t * 3) * 1.2;
        if (Math.random() < 0.015) G.scalesBurst(this.x, this.y + 8, 1);
        if (this.stateT >= this.restDur) this.takeOff();
      } else if (this.state === "TAKEOFF") {
        const tp = Math.min(this.stateT / 0.3, 1);
        this.vy = -rand(40, 60) * (0.4 + tp);
        this.vx = rand(-20, 20);
        this.x += this.vx * dt;
        this.y += this.vy * dt;
        if (tp >= 1) {
          this.state = "FLAP"; this.stateT = 0;
          this.flapDur = rand(0.16, 0.26);
          this.applyFlapImpulse();
          G.pollenBurst(this.x, this.y, 3);
          this.landTarget = null;
        }
      }
      // 物理积分
      const MS = Math.pow(G.platform.S || 1, 0.5);
      if (this.state === "FLAP" || this.state === "GLIDE") {
        this.flapImpulse *= Math.pow(0.12, dt);
        if (this.state === "GLIDE") this.vy += 60 * dt * MS;
        this.vx *= Math.pow(P.drag, dt);
        this.x += this.vx * this.flapImpulse * dt * MS;
        this.y += this.vy * dt * MS;
        if (Math.abs(this.vx) > 8) this.faceDir = this.vx > 0 ? 1 : -1;
      } else if (this.state === "HOVER") {
        this.vx *= Math.pow(0.02, dt); this.vy *= Math.pow(0.02, dt);
        this.x += this.vx * dt * MS;
        this.y = this.hoverY0 + Math.sin(t * 8) * 2;
      } else if (this.state === "EXIT") {
        this.x += this.exVx * dt * MS;
        this.y += this.exVy * dt * MS;              // 直线飞向屏外，带轻微飘摆
        this.y += Math.sin(t * 5 + this.phase) * 10 * dt * MS;
      }
      // 边界渐隐（落花链路豁免）
      if (this.state !== "LANDING" && this.state !== "RESTING" && this.state !== "TAKEOFF") {
        const FD = 120;
        let past = 0;
        if (this.x < b.x) past = b.x - this.x;
        else if (this.x > b.x + b.w) past = this.x - (b.x + b.w);
        if (this.y < b.y) past = Math.max(past, b.y - this.y);
        else if (this.y > b.y + b.h) past = Math.max(past, this.y - (b.y + b.h));
        this.fade = clamp(1 - past / FD, 0, 1);
        if (this.fadeInT > 0) {                       // 屏内淡入：0 → 1
          this.fadeInT = Math.max(this.fadeInT - dt, 0);
          this.fade *= 1 - this.fadeInT / 0.35;
        }
        if (past >= FD) {
          this.warpIn();
          if (this.state === "EXIT") {                // 飞出后重新起飞入场
            this.state = "FLAP"; this.stateT = 0;
            this.flapDur = rand(0.16, 0.26);
            this.applyFlapImpulse();
          }
        }
      } else this.fade = 1;
    }

    /* ============ 激光：dart ↔ hold ============ */
    laserNewWaypoint() {
      const b = G.bounds(), P = G.LASER_PARAMS[G.session.stage] || G.LASER_PARAMS[1];
      this.wx = b.x + rand(0.03, 0.97) * b.w;
      this.wy = b.y + rand(0.03, 0.97) * b.h;
      const dx = this.wx - this.x, dy = this.wy - this.y, len = Math.hypot(dx, dy) || 1;
      this.vx = dx / len; this.vy = dy / len;
      this.stateDur = rand(P.dart[0], P.dart[1]);
    }
    /* 激光落点：随机取点并尽量与其他光点保持距离；重试期间保留"离群最远"候选，
       即使空间拥挤也返回最优解而不是随机凑合。取值范围几乎贴边（0.03~0.97），覆盖全屏 */
    laserSpot(tries) {
      const b = G.bounds(), m = Math.pow(G.platform.S || 1, 0.5);
      const minDist = 150 * m;
      let best = null, bestD = -1;
      const T = tries || 24;
      for (let i = 0; i < T; i++) {
        const x = b.x + rand(0.03, 0.97) * b.w;
        const y = b.y + rand(0.03, 0.97) * b.h;
        let d = Infinity;
        preys.forEach(q => {
          if (q !== this && (q.type === "laser" || q.type === "pool")) d = Math.min(d, Math.hypot(q.x - x, q.y - y));
        });
        if (d >= minDist) return { x, y };
        if (d > bestD) { bestD = d; best = { x, y }; }
      }
      return best || { x: b.x + rand(0.03, 0.97) * b.w, y: b.y + rand(0.03, 0.97) * b.h };
    }
    /* 暗夜荧光：发光玩具在石墙/木地板上左右往返，每趟走 S 弯/拱形/斜向/折线；
       主方向不变，只有到达左右侧终点才掉头；点击或两回趟完成才消失 */
    /* ============ 发光玩具：慢爬/急爬两档 + 亮一下 + 呼吸脉动 ============
       节奏沿用早期 23.9s 猫玩平板视频的逐帧测量，造型则按 Peppy Cat 实机图重画：
         · 帧速度中位 18% 屏宽/秒、90 分位 53%/秒，段落内速度方差高达 2.1
           → 不是"匀速漂移"，而是"走两步、急爬一下"的两档步态；
         · 每只玩具整只朝行进方向旋转（尾巴/翅膀拖在身后），老鼠再额外转 90° 让头朝前；
         · 每 2–4 秒耳朵/翅膀/鞘壳放大"亮一下"，给猫一个动态提示。 */
    /* ============ 兔子模式：一点点往前小跳 + 走停交替 ============
       30fps 逐帧实测：走 0.9–3.1s / 停 0.9–2.0s；走段每帧 4–8px 的小碎步，
       段内移动方向夹角中位 2.7°（整段直线，不随机拐弯；头朝行进方向，撞边才平滑转向）；暗场约 1.4s 换点。 */

    updateFirefly(dt, t) {
      const b = G.bounds();
      if (this.stage !== G.session.stage) this.stage = G.session.stage;
      const baseP = G.FIREFLY[this.stage] || G.FIREFLY[1];
      /* 暗夜荧光二级卡的节奏差异：急爬追光只改运动参数，不改命中盒/判定。 */
      /* 三兽轮巡：同屏三种动物各按自己的参数跑——按物种分流，而不是按卡。 */
      const spKey = this.species;
      const P = G.config.ffMode === "ff-dash"
        ? Object.assign({}, baseP, {
            slow: baseP.slow * 1.28, fast: baseP.fast * 1.34,
            gait: [baseP.gait[0] * .72, baseP.gait[1] * .72],
            fastP: Math.min(.82, (baseP.fastP || 0) + .18),
            pause: Math.max(.34, (baseP.pause || .6) * .6)
          })
        : (G.config.ffMode === "ff-ladybug" || (isFfMix() && spKey === "ladybug"))
        ? Object.assign({}, baseP, (G.FF_LADYBUG || {})[this.stage] || {})
        : (G.config.ffMode === "ff-rabbit" || (isFfMix() && spKey === "rabbit"))
        ? Object.assign({}, baseP, (G.FF_RABBIT || {})[this.stage] || {})
        : baseP;
      const toy = this.toy || { spd: 1, fastP: 0, gait: 1, flare: 1 };
      const S = G.platform.S || 1;
      const MS = Math.pow(S, 0.5);
      const inset = 32 * Math.pow(S, 0.4);
      const L = b.x + inset, Rt = b.x + b.w - inset, T = b.y + inset, Bm = b.y + b.h - inset;

      // 腹部呼吸（绘制层用它做大小/亮度起伏）
      this.pulseT = (this.pulseT || 0) + dt * Math.PI * 2 * (P.pulse || 1.9);
      this.pulseK = 0.5 + 0.5 * Math.sin(this.pulseT);

      /* ---------- 被拍中：0.08s 收光 → 暗 0.1–0.6s → 别处亮起
         视频里 9 段的间隔是 0.1–1.7s，不是拍完立刻原地出现 ---------- */
      if (this.vanishT > 0) {
        this.vanishT -= dt;
        this.fade = Math.max(0, Math.min(1, this.vanishT / 0.08));
        if (this.vanishT <= 0) {
          this.vanishT = 0;
          this.fade = 0;
          this.darkT = rand(0.12, 0.55);
        }
        return;
      }
      if (this.darkT > 0) {
        this.darkT -= dt;
        this.fade = 0;
        if (this.darkT <= 0) {
          this.darkT = 0;
          if (isFfMix()) {
            /* 三兽轮巡：点掉的那只暗下去后，下一只从屏幕外进来（relocate 内分流）；
               第三只（兔子）被点掉 = 一轮走完，这时才把另外两只也补进来（topUpPreys 按同屏上限 3 只补） */
            const M = G.session.ffMix;
            if (M && M.round === 0 && this.species === FF_MIX_ORDER[FF_MIX_ORDER.length - 1]) M.round = 1;
            this.tp = null;
            this.relocate(true);
            this.fade = 1;
            if (G.topUpPreys) G.topUpPreys();
            return;
          }
          this.tp = { phase: "in", t: 0 };
          this.relocate(true);
        }
        return;
      }

      /* ---------- 自发换位：罕见（视频 24 秒只有 2 次）。0.18s 暗下去 → 别处亮起来 ---------- */
      if (this.tp) {
        this.tp.t += dt;
        if (this.tp.phase === "out") {
          this.fade = Math.max(0, 1 - this.tp.t / 0.18);
          if (this.tp.t >= 0.18) { this.tp = { phase: "in", t: 0 }; this.relocate(); }
        } else {
          this.fade = Math.min(1, this.tp.t / 0.26);
          if (this.tp.t >= 0.26) {
            this.tp = null; this.fade = 1;
            this.tpNext = rand(P.tele[0], P.tele[1]);
            if (G.playFireflySpawn) G.playFireflySpawn();      // 亮起来的那一下：细碎噼啪
          }
        }
        return;
      }
      this.fade = 1;

      /* ---------- 走停节拍（PRD 4.6 V1.3）：走一段 → 停一下 → 再走 ----------
         停顿只停「前进」：位置不变（漂移 <4px），身体左右调头张望，并在停顿后段
         定好下一段行进方向；停顿时长 = 阶段基准 × 敏锐度 poolK（本只存活越短 → 越短）。 */
      this.aliveT = (this.aliveT || 0) + dt;                     // 本只存活时长（敏锐度判定用）
      const K = G.POOL_K || {};
      const kRaw = this.poolK == null ? (K.init || 1) : this.poolK;
      // 自适应辅助生效时（失误 ≥3 层）强制把停顿拉长，帮猫一把
      const kEff = (G.session && G.session.adaptiveTier > 0) ? Math.max(1.15, kRaw) : kRaw;
      // 难度倍率：悠闲停顿更长（更好拍）、激烈更短（0.85）
      const difK = ({ easy: 1.2, normal: 1, hard: 0.85 })[G.config.difficulty] || 1;
      const WALK_K = 1.5;              // 行走段整体拉长：与停顿配成约 2.4s 一个节拍（60s 局 ≈ 25 次停顿）
      const pauseWant = Math.max(0.22, Math.min(P.pauseMax == null ? 0.9 : P.pauseMax, (P.pause || 0.6) * kEff * difK));

      if (this.pauseT > 0) {
        /* ===== 停顿中：不前进，身体左右调头 ===== */
        this.pauseT -= dt;
        const D = this.pauseDur || pauseWant;
        const prog = 1 - Math.max(this.pauseT, 0) / D;          // 0..1
        const a0 = this.pauseAng == null ? this.driftAng : this.pauseAng;
        const a1 = this.pauseTurnTo == null ? a0 : this.pauseTurnTo;
        const a2 = this.nextAng == null ? a1 : this.nextAng;
        if (prog < 0.45) {                                      // 前 45%：扭头（约 90–140°/s）
          const u = prog / 0.45, e = u * u * (3 - 2 * u);
          this.driftAng = a0 + (a1 - a0) * e;
        } else if (prog < 0.78) {                               // 中段：定住张望
          this.driftAng = a1;
        } else {                                                // 后 22%：定好下一段方向
          const u = (prog - 0.78) / 0.22, e = u * u * (3 - 2 * u);
          this.driftAng = a1 + (a2 - a1) * e;
        }
        this.fast = false;
        this.pauseGlow = 1;
        this.crawlAng = this.driftAng;
        this.vx = Math.cos(this.driftAng); this.vy = Math.sin(this.driftAng);
        if (this.pauseT <= 0) {
          /* ===== 出停顿：沿新方向起步 ===== */
          this.driftAng = a2;
          this.driftTurn = 0;
          this.pauseAng = null; this.pauseTurnTo = null; this.nextAng = null;
          this.rampT = rand(0.04, 0.08);                          // 起步加速窗口（40–80ms）
          this.fast = Math.random() < clamp((P.fastP || 0.4) + (toy.fastP || 0), 0.05, 0.85);
          this.gaitT = (this.fast ? rand(P.gait[0], P.gait[0] * 1.6) : rand(P.gait[1] * 0.8, P.gait[1] * 1.5)) * (toy.gait || 1) * WALK_K;
          // 换位只在停顿结束的瞬间发生（不在行走途中消失）
          if (this.tpDue) { this.tpDue = false; this.tp = { phase: "out", t: 0 }; return; }
        }
      } else {
        /* ===== 行走中：走满一段就进入停顿 ===== */
        this.pauseGlow = 0;
        this.gaitT = (this.gaitT || 0) - dt;
        if (this.gaitT <= 0) {
          if (this.freshWalk || this.entering) {
            /* 刚亮起：第一段先走。从边缘进场要真的爬进画面（×1.15），屏内重生略短（×0.7）；
               屏幕外进场途中不停顿（否则会停在画面外），进了活动区才恢复正常走停 */
            this.freshWalk = false;
            this.fast = Math.random() < clamp((P.fastP || 0.4) + (toy.fastP || 0), 0.05, 0.85);
            this.gaitT = (this.fast ? rand(P.gait[0], P.gait[0] * 1.6) : rand(P.gait[1] * 0.8, P.gait[1] * 1.5)) * (toy.gait || 1) * (this.edgeIn ? 1.15 : 0.7) * WALK_K;
            this.edgeIn = !!this.entering;
          } else {
            this.pauseDur = pauseWant;
            this.pauseT = pauseWant;
            this.pauseAng = this.driftAng;
            const turnMax = P.turnMax == null ? 0.44 : P.turnMax;
            const turn = Math.min(turnMax, 2.2 * pauseWant * 0.45);   // ±25° 左右，瓢虫停顿只小幅调头
            this.pauseTurnTo = this.driftAng + (Math.random() < 0.5 ? -turn : turn);
            this.nextAng = this.pauseTurnTo + rand(-0.35, 0.35);   // 下一段行进方向 ±20°
            this.fast = false;
            if (G.playFireflyFlare) G.playFireflyFlare();          // 停下那一下：鞘翅亮一下
          }
        }
      }
      const paused = this.pauseT > 0;
      const bunny = spKey === "rabbit";
      // 兔子跳跃节拍：起跳→腾空→落地约 0.45s 一跳（视频 3Hz 的窸窣声就是这个节拍）
      if (bunny) {
        if (paused || (this.spd || 0) < 20) this.hopT = 0;
        else this.hopT = (this.hopT || 0) + dt * (1.3 + this.spd * 0.0045);
      }
      let targetSp = (this.fast ? P.fast : P.slow) * MS * (this.speedMul || 1) * (this.adaptiveSlow || 1) * (toy.spd || 1);
      // 视频里每跳速度在 290–470px/s 间起伏（±~15%），落地那一下最慢、蹬出去最快
      if (bunny && !paused) targetSp *= 1 - 0.14 * Math.cos((this.hopT || 0) * Math.PI * 2);
      if (paused) targetSp = 0;
      // 收速度要快（停顿不该有滑行感，全程漂移 <4px）；起步 40–80ms 快速拉满，像虫子突然窜出去
      this.rampT = Math.max(0, (this.rampT || 0) - dt);
      const spK = paused ? 60 : (this.rampT > 0 ? 45 : 7);
      this.spd = this.spd == null ? targetSp : this.spd + (targetSp - this.spd) * Math.min(1, dt * spK);
      if (paused && this.spd < 18) this.spd = 0;
      const slowRef = Math.max(20, P.slow * MS);
      this.moveK = Math.max(0, Math.min(1.4, this.spd / slowRef - 0.15));
      // 步态相位跟着实际速度走：停在原地时脚也不乱划
      this.stepK = (this.stepK || 0) + dt * (2.6 + this.spd * 0.035) * (0.12 + 0.88 * Math.min(1, this.moveK));

      /* ---------- 缓慢转向 + 边界处理（先软推，贴上再镜像反弹）；停顿中朝向由调头逻辑接管 ---------- */
      /* 从屏幕外进场的这一段：不软推、不夹回屏内，等身体整个进了活动区再接管 */
      if (this.entering) {
        const mi = 14 * MS;
        // 轻轻朝活动区中心修正航向，别被随机转向带得越走越偏
        const wantA = Math.atan2((T + Bm) / 2 - this.y, (L + Rt) / 2 - this.x);
        let dA = wantA - this.driftAng;
        while (dA > Math.PI) dA -= Math.PI * 2;
        while (dA < -Math.PI) dA += Math.PI * 2;
        this.driftAng += dA * Math.min(1, dt * 1.6);
        this.crawlAng = this.driftAng;
        if (this.x > L + mi && this.x < Rt - mi && this.y > T + mi && this.y < Bm - mi) this.entering = false;
      } else if (!paused) {
        this.driftTurn = (this.driftTurn || 0) + rand(-1, 1) * (P.turnJit == null ? 0.75 : P.turnJit) * dt;
        this.driftTurn = Math.max(-0.5, Math.min(0.5, this.driftTurn));
        this.driftAng = (this.driftAng || 0) + this.driftTurn * dt;
        const m = 62 * MS;
        if (this.x < L + m && Math.cos(this.driftAng) < -0.2) this.driftTurn += 1.9 * dt;
        if (this.x > Rt - m && Math.cos(this.driftAng) > 0.2) this.driftTurn -= 1.9 * dt;
        if (this.y < T + m && Math.sin(this.driftAng) < -0.2) this.driftTurn += 1.9 * dt;
        if (this.y > Bm - m && Math.sin(this.driftAng) > 0.2) this.driftTurn -= 1.9 * dt;
        if (this.x <= L + 2 && Math.cos(this.driftAng) < 0) { this.driftAng = Math.PI - this.driftAng; this.driftTurn *= 0.4; }
        if (this.x >= Rt - 2 && Math.cos(this.driftAng) > 0) { this.driftAng = Math.PI - this.driftAng; this.driftTurn *= 0.4; }
        if (this.y <= T + 2 && Math.sin(this.driftAng) < 0) { this.driftAng = -this.driftAng; this.driftTurn *= 0.4; }
        if (this.y >= Bm - 2 && Math.sin(this.driftAng) > 0) { this.driftAng = -this.driftAng; this.driftTurn *= 0.4; }
      }

      /* ---------- 同伴避让：别叠成一坨（轻柔推离，不改航向感） ---------- */
      preys.forEach(q => {
        if (q === this || q.type !== "pool" || q.vanishT > 0) return;
        if (this.entering) return;                      // 进场途中不被同伴推出屏外；进来后再正常避让
        const dx = this.x - q.x, dy = this.y - q.y;
        const d = Math.hypot(dx, dy);
        const keep = 96 * MS;
        if (d > 0.01 && d < keep) {
          // 推力随自身速度加大（兔子冲得快，得推得更急才不会从同伴身上穿过去）
          const push = (1 - d / keep) * (70 + (this.spd || 0) * 0.6) * MS * dt;
          this.x += dx / d * push;
          this.y += dy / d * push;
          // 同时把航向往远离同伴的方向带一点，别顶着推力硬挤
          const cross = Math.cos(this.driftAng) * dy - Math.sin(this.driftAng) * dx;
          this.driftTurn += (cross >= 0 ? 1 : -1) * (1 - d / keep) * 1.2 * dt;
          if (!this.entering) {
            this.x = Math.min(Math.max(this.x, L), Rt);
            this.y = Math.min(Math.max(this.y, T), Bm);
          }
        }
      });

      /* ---------- 位移 ---------- */
      this.x += Math.cos(this.driftAng) * this.spd * dt;
      this.y += Math.sin(this.driftAng) * this.spd * dt;
      if (!this.entering) {
        this.x = Math.min(Math.max(this.x, L), Rt);
        this.y = Math.min(Math.max(this.y, T), Bm);
      }
      this.crawlAng = this.driftAng;
      this.vx = Math.cos(this.driftAng); this.vy = Math.sin(this.driftAng);

      /* ---------- 尾迹：走过的地面留几点金色碎屑（急爬时更密） ---------- */
      this.emberAcc = (this.emberAcc || 0) + this.spd * dt;
      const lady = G.config.ffMode === "ff-ladybug" || (isFfMix() && spKey === "ladybug");
      const emberStep = bunny ? 55 : (lady ? (this.fast ? 24 : 42) : (this.fast ? 26 : 54));
      if (this.emberAcc > emberStep) {
        this.emberAcc = 0;
        if (bunny) {
          // 尾巴下方掉星星：每跳落一颗大的，平时偶尔补小的
          // 尾迹起点挂在尾巴上，随体型缩放（22/16 是原体型下的像素偏移）
          if (G.rabbitTrail) G.rabbitTrail(this.x - Math.cos(this.driftAng) * 22 * this.sc / 1.15, this.y - Math.sin(this.driftAng) * 22 * this.sc / 1.15);
        } else if (lady) {
          if (G.ladybugTrail) G.ladybugTrail(this.x - Math.cos(this.driftAng) * 16 * this.sc / 1.30, this.y - Math.sin(this.driftAng) * 16 * this.sc / 1.30);
        } else if (G.emberTrail) G.emberTrail(this.x - Math.cos(this.driftAng) * 10, this.y + 20);
      }

      /* ---------- "闪一下"：狗甩耳 / 鼠抖杆线 / 瓢虫开鞘翅，常态微亮，周期性放大一档 ---------- */
      this.flareCd = (this.flareCd == null ? rand(P.flare[0], P.flare[1]) * (toy.flare || 1) : this.flareCd) - dt;
      if (this.flareCd <= 0 && !this.flare) {
        this.flare = { t: 0 };
        this.flareCd = rand(P.flare[0], P.flare[1]) * (toy.flare || 1);
        if (G.playFireflyFlare) G.playFireflyFlare();
      }
      let op = 0.28 + 0.05 * Math.sin(t * 1.6 + (this.ph || 0));
      if (paused) op = Math.min(0.98, op * 1.3);          // 停顿中尾灯提亮 ~30%，猫看得出"它停下了"
      if (this.flare) {
        this.flare.t += dt;
        const ft = this.flare.t;
        if (ft < 0.10) op = 0.28 + 0.67 * (ft / 0.10);              // 快速张开
        else if (ft < 0.20) op = 0.95;                              // 保持一下
        else if (ft < 0.58) op = 0.95 - 0.67 * ((ft - 0.20) / 0.38); // 慢慢收回
        else { op = 0.28; this.flare = null; }
      }
      this.elytraK = op;

      /* ---------- 下一次自发换位：只在停顿结束的瞬间触发（不在行走途中消失，PRD 4.6） ---------- */
      this.tpNext = (this.tpNext == null ? rand(P.tele[0], P.tele[1]) : this.tpNext) - dt;
      if (this.tpNext <= 0 && !paused) { this.gaitT = 0; this.tpDue = true; }   // 先走完这段 → 停 → 停完再换位
    }
    /* ============ 蝌蚪快跑 v1.0：白纸墨影 ============
       一只蝌蚪的一生只有三件事：从画外冲进来、沿当前航向横穿、触边折返或离场。
       不再有「闲游 / 逃窜 / 疾冲」的随机状态：猫看到的路线就是它真实的路线，
       难度只由阶段速度、刷新间隔与折返概率控制，预判成本低、手感更接近追光点。 */
    tadSpawn() {
      const T = G.TADPOLE || {}, b = G.tadBounds ? G.tadBounds() : G.bounds();
      const pad = T.entryPad || 30;
      /* pass 型再进场：从刚穿出的同一边、附近（±40px，夹到边 12%–88%）重新露头 */
      const near = this.tadNearBy; this.tadNearBy = null;
      const side = near ? near.side : this.tadPickSide();
      const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      let x, y, ang;
      if (side === 0) { x = b.x - pad; y = near ? clampTo(near.y + rand(-40, 40), b.y + b.h * 0.12, b.y + b.h * 0.88) : rand(b.y + b.h * 0.12, b.y + b.h * 0.88); ang = rand(-0.34, 0.34); }
      else if (side === 1) { x = b.x + b.w + pad; y = near ? clampTo(near.y + rand(-40, 40), b.y + b.h * 0.12, b.y + b.h * 0.88) : rand(b.y + b.h * 0.12, b.y + b.h * 0.88); ang = Math.PI + rand(-0.34, 0.34); }
      else if (side === 2) { x = near ? clampTo(near.x + rand(-40, 40), b.x + b.w * 0.12, b.x + b.w * 0.88) : rand(b.x + b.w * 0.12, b.x + b.w * 0.88); y = b.y - pad; ang = Math.PI / 2 + rand(-0.34, 0.34); }
      else { x = near ? clampTo(near.x + rand(-40, 40), b.x + b.w * 0.12, b.x + b.w * 0.88) : rand(b.x + b.w * 0.12, b.x + b.w * 0.88); y = b.y + b.h + pad; ang = -Math.PI / 2 + rand(-0.34, 0.34); }
      const stage = Math.min(3, (G.session && G.session.stage) || 1);
      const st = (G.TAD && G.TAD[stage]) || { spd: [240, 300] };
      this.tadSide = side;
      this.tadSpd = rand(st.spd[0], st.spd[1]);
      this.tadAng = ang; this.tadFoldFrom = ang; this.tadFoldTo = ang;
      this.tadFold = 0; this.tadFolds = 0; this.tadNoFoldT = 0.18;
      this.tadMissed = false; this.tadOut = false; this.tadStartle = 0;
      this.tadForceOut = false;
      this.tadPassGap = null;
      this.tadStruggle = 0; this.tadStruggleT = 0; this.tadStruggleW = 0;
      this.tadTurnGlow = 0;
      this.tadPhase = rand(0, Math.PI * 2);
      this.tadAmp = rand((T.waveAmp || [5, 12])[0], (T.waveAmp || [5, 12])[1]);
      this.tadWave = rand((T.waveLen || [170, 260])[0], (T.waveLen || [170, 260])[1]);
      this.tadIn = 0;                                  // 露头阶段不淡入：头是"探"进来的，不是"显"出来的
      /* ---- 露头阶段（先探头 → 停驻观察 → 再冲入）：阶段越高停得越短，保留后期压迫感 ---- */
      const peekK = 1 - (stage - 1) * 0.18;
      /* 探头探入量：peekIn 是「头伸进边界」的比例（5%–10%，越小越贴边）。
         新头近正圆（半径 15.5，渲染时整体放大 1.18× ≈ 18.3），且探头时航向垂直于边，
         四边对向边界的有效半径相同，统一用 18.3 换算。
         头心偏移 = 18.3×(1−peekIn) − 2（2px 安全边距，确保头后缘不触边）：
           peekIn=0.05 → 18.3×0.95−2 = 15.4px（头后缘距边 2px）
           peekIn=0.10 → 18.3×0.90−2 = 14.5px（头后缘距边 2px）
         整颗头完整落在框内，尾部从头后缘向后延伸、全部在画外，不露出。 */
      const pr = (Array.isArray(T.peekIn) ? T.peekIn : [T.peekIn || 0.08, T.peekIn || 0.08]);
      const peekRatio = rand(pr[0], pr[1]);
      const peekInD = Math.max(6, 18.3 * (1 - peekRatio) - 2);  // 头心偏移（含 2px 安全边距，四边同一值）
      this.tadPeekSx = x; this.tadPeekSy = y;
      if (side === 0) { this.tadPeekX = b.x + peekInD; this.tadPeekY = y; }
      else if (side === 1) { this.tadPeekX = b.x + b.w - peekInD; this.tadPeekY = y; }
      else if (side === 2) { this.tadPeekX = x; this.tadPeekY = b.y + peekInD; }
      else { this.tadPeekX = x; this.tadPeekY = b.y + b.h - peekInD; }
      this.tadPeekE = rand((T.peekEmerge || [0.8, 1.3])[0], (T.peekEmerge || [0.8, 1.3])[1]) * peekK;
      this.tadPeekHold = rand((T.peekHold || [0.6, 1.2])[0], (T.peekHold || [0.6, 1.2])[1]) * peekK;
      this.tadPeekT = this.tadPeekE + this.tadPeekHold;
      this.tadBlinkSeed = rand(0, 10);                 // 眨眼/张望相位：每只节奏不同
      /* 屏内悬停：不在出生时 roll，改由巡游中按"无命中时长"档位每 0.5s 评估——
         越久没击中，越频繁停驻（updateTadpole 的 swim 分支） */
      this.tadHover = 0;
      this.tadHoverT = 0; this.tadHoverK = 1;
      this.tadHoverN = 0; this.tadHoverAcc = 0;
      this.x = x; this.y = y;
      this.vx = Math.cos(ang); this.vy = Math.sin(ang);
      this.driftAng = ang; this.crawlAng = ang;
      this.trail = []; this.segs = [];
      const nseg = T.segs || 5, gap = T.segGap || 9;
      for (let i = 0; i < nseg; i++) {
        this.segs.push({ x: x - Math.cos(ang) * (i + 1) * gap, y: y - Math.sin(ang) * (i + 1) * gap });
      }
      this.aliveT = 0; this.invulnT = 0;
      this.fade = 1; this.vanishT = 0; this.darkT = 0;
      this.tState = "peek";                             // 先探头停驻，再冲入（updateTadpole 里接管）
    }
    /* 出生边：左 30% / 右 30%（左右横穿读感最好）/ 上 20% / 下 20%；70% 概率避免连续同一边 */
    tadPickSide() {
      const r = Math.random();
      let side = r < 0.3 ? 0 : r < 0.6 ? 1 : r < 0.8 ? 2 : 3;
      if (side === this.tadSide && Math.random() < 0.7) side = (side + 1 + Math.floor(rand(0, 3))) % 4;
      return side;
    }
    updateTadpole(dt, t) {
      const T = G.TADPOLE || {}, S = G.session, b = G.tadBounds ? G.tadBounds() : G.bounds();
      const MS = Math.pow(G.platform.S || 1, 0.5);
      const stage0 = Math.min(3, S.stage || 1);
      const st0 = (G.TAD && G.TAD[stage0]) || (G.TAD && G.TAD[1]) || {};
      if (this.invulnT > 0) this.invulnT -= dt;
      this.aliveT = (this.aliveT || 0) + dt;
      /* 存活上限：一直折返也不许无限赖场，超过上限后下一次触边必定离场（形成漏击压力）。 */
      if (this.aliveT > (st0.alive || 99)) this.tadForceOut = true;

      /* 被拍 / 漏击：先淡出，再冷却，最后从随机一边重新进场 */
      if (this.vanishT > 0) {
        this.vanishT -= dt;
        if (this.tadOut) {
          /* 离场：两阶段——
             ① 全速游出（前 0.3s）：不淡出，身体完整游过边框，
                像"从画框后面穿走"，头先出、尾链留在可见区继续游。
             ② 尾梢淡出（后 0.12s）：头已完全在边外，尾梢残留轻轻淡掉。
             用时间比例 distK 统一控制两阶段切换点，与速度无关。 */
          const caE = Math.cos(this.tadAng), saE = Math.sin(this.tadAng);
          const MS = Math.pow(G.platform.S || 1, 0.5);
          const spdE = (this.tadSpd || 260) * MS
            * (this.speedMul || 1) * (this.comboSpeed || 1);
          this.x += caE * spdE * dt;
          this.y += saE * spdE * dt;
          const totalT = this.vanishT + dt;   // 递减前的值 = 本帧起始剩余
          const elapsed = 0.42 - totalT;      // 已游时间
          const distK = Math.min(1, elapsed / 0.42);
          this.fade = distK < 0.71 ? 1 : Math.max(0, 1 - (distK - 0.71) / 0.29);
          /* 0.71 × 0.42s = 0.30s 全速游出，0.29 × 0.42s = 0.12s 淡出 */
        } else {
          this.fade = Math.max(0, this.vanishT / 0.26);
        }
        if (this.vanishT <= 0) {
          this.vanishT = 0; this.fade = 0;
          /* 刷新节奏：命中后按阶段 gap 重进（0.95s → 1.3s），漏击后回场更快（0.36–0.56s），
             避免"打掉一只就空场等半天"或"漏一只就一直少一只"。 */
          const wasOut = this.tadOut;
          this.tadOut = false;
          this.darkT = wasOut
            ? (this.tadPassGap != null ? this.tadPassGap : rand(0.36, 0.56))
            : rand((st0.gap || [0.95, 1.3])[0], (st0.gap || [0.95, 1.3])[1]);
        }
        return;
      }
      if (this.darkT > 0) {
        this.darkT -= dt; this.fade = 0;
        if (this.darkT <= 0) { this.darkT = 0; this.tadSpawn(); }
        return;
      }
      /* 长按尾巴·挣扎：整体位置冻结（头与尾链都停住），只有尾巴快摆 + 头部扭动，
         像"被抓住在挣"——位置不动，猫的爪子不会跟丢。 */
      if ((this.tadStruggle || 0) > 0) {
        this.tadStruggleT = (this.tadStruggleT || 0) + dt;
        this.tadPhase += dt * 15;
        this.tadStruggleW = Math.sin(this.tadStruggleT * 12.5 + (this.tadBlinkSeed || 0)) * (0.32 + 0.12 * Math.sin(this.tadStruggleT * 5.1));
        return;
      }
      this.tadStruggleW = 0;
      if (this.tadIn > 0) {
        this.tadIn = Math.max(0, this.tadIn - dt);
        if (this.tadIn <= 0) this.tadNoFade = 0;
      }
      /* tadNoFade：露头冲入时探头阶段已全显，只保留 0.72→1 的"蓄力弹出"缩放，不叠透明度闪变 */
      this.fade = this.tadIn > 0 && !this.tadNoFade ? Math.max(0.35, 1 - this.tadIn / (T.entryT || 0.26) * 0.6) : 1;

      /* 折返弧：0.22s smoothstep 插值，是全场唯一的速度低谷 */
      if (this.tadFold > 0) {
        this.tadFold = Math.max(0, this.tadFold - dt / (T.foldDur || 0.22));
        const u = 1 - this.tadFold, e = u * u * (3 - 2 * u);
        this.tadAng = this.tadFoldFrom + (this.tadFoldTo - this.tadFoldFrom) * e;
        this.tadTurnGlow = this.tadFold;
        if (this.tadFold === 0) {
          /* 弧的前半段航向可能仍朝外（大随机偏角时朝外相位占弧的大部分），
             终点偶会漂出边界几个像素——落回界内，保证「折返结束即回场」。 */
          this.x = Math.max(b.x + 3, Math.min(b.x + b.w - 3, this.x));
          this.y = Math.max(b.y + 3, Math.min(b.y + b.h - 3, this.y));
        }
      } else if (this.tadTurnGlow > 0) this.tadTurnGlow = Math.max(0, this.tadTurnGlow - dt * 3.4);
      if (this.tadNoFoldT > 0) this.tadNoFoldT = Math.max(0, this.tadNoFoldT - dt);
      if (this.tadStartle > 0) this.tadStartle = Math.max(0, this.tadStartle - dt);

      const stage = stage0;
      const st = st0;
      /* 入场速度曲线：1.16× → 1.00× 线性回落（"冲进来"然后进入巡航），不是硬切。 */
      const entryK = this.tadIn > 0
        ? 1 + ((T.entryBoost || 1.16) - 1) * (this.tadIn / (T.entryT || 0.26))
        : 1;
      /* 连击提速只走全局 comboSpeed（COMBO_TIERS 最高 1.45×），这里不再叠第二层，
         否则 15 连击时实测会到 1.7×，超出可读上限。 */
      const slowK = T.foldSlow || 0.62;
      const foldK = this.tadFold > 0 ? slowK + (1 - this.tadFold) * (1 - slowK) : 1;
      const spd = (this.tadSpd || 260) * MS * (this.speedMul || 1) * (this.adaptiveSlow || 1)
        * (this.comboSpeed || 1) * foldK
        * entryK
        * (this.tadStartle > 0 ? (T.startleK || 1.24) : 1);

      /* 位移 = 航向速度 + 垂直方向的正弦摆尾（横向 ±5–12px，波长 170–260px） */
      const ca = Math.cos(this.tadAng), sa = Math.sin(this.tadAng);
      if (this.tState === "peek") {
        /* 露头阶段：① 缓缓把头探进画面（ease-out）② 在边缘停驻观察（小幅前后探动 + 尾巴慢摆）③ 冲入巡游 */
        this.tadPeekT = Math.max(0, (this.tadPeekT || 0) - dt);
        const E = this.tadPeekE || 1, H = this.tadPeekHold || 0;
        const sx = this.tadPeekSx, sy = this.tadPeekSy;
        const tx = this.tadPeekX == null ? sx : this.tadPeekX, ty = this.tadPeekY == null ? sy : this.tadPeekY;
        if (this.tadPeekT > H) {
          const u = Math.min(1, (E - (this.tadPeekT - H)) / E);
          const e = 1 - (1 - u) * (1 - u);
          this.x = sx + (tx - sx) * e;
          this.y = sy + (ty - sy) * e;
        } else {
          const s0 = this.tadBlinkSeed || 0;
          /* 停驻：沿航向前后探动几个像素 + 轻微侧摇，像在"嗅"屏幕里有没有动静 */
          const bob = Math.sin((t + s0) * 3.1) * 2.4 + Math.sin((t + s0) * 1.37) * 1.2;
          this.x = tx + ca * bob;
          this.y = ty + sa * bob;
        }
        this.tadPhase += dt * 2.6;                    // 停着也慢摆尾——停住不动的小东西最勾猫
        if (this.tadPeekT <= 0) {
          this.tState = "swim";
          this.tadNoFade = 1; this.tadIn = T.entryT || 0.26;   // 按冲入速度弹进画面；探头时已全显，不再二次淡入
          if (G.tadpoleWake) G.tadpoleWake(this.x, this.y, true);   // 一圈淡环 + 一粒墨点：冲入的一下子
        }
      } else {
        /* 屏内悬停：每 0.5s 按"距上次击中的时长"档位评估一次——
           越久没击中，越频繁地停一拍（骤停比疾走更勾猫，也多是猫没打中，多给静止目标）。 */
        if (this.tadIn <= 0 && this.tadFold <= 0) {
          this.tadHoverAcc = (this.tadHoverAcc || 0) + dt;
          if (this.tadHoverAcc >= 0.5) {
            this.tadHoverAcc = 0;
            const missT = (S.time || 0) - (S.lastHitT || 0);
            const tier = missT < 8 ? [0.06, 1] : missT < 15 ? [0.18, 2] : [0.34, 3];
            if ((this.tadHoverN || 0) < tier[1] && Math.random() < tier[0]) {
              const mx = Math.min(this.x - b.x, b.x + b.w - this.x);
              const my = Math.min(this.y - b.y, b.y + b.h - this.y);
              if (mx > 120 && my > 100) { this.tadHoverT = rand(0.4, 0.72); this.tadHoverN = (this.tadHoverN || 0) + 1; }
            }
          }
        }
        if (this.tadHoverT > 0) this.tadHoverT = Math.max(0, this.tadHoverT - dt);
        const hoverTarget = this.tadHoverT > 0 ? (T.hoverK || 0.05) : 1;
        this.tadHoverK = (this.tadHoverK || 1) + (hoverTarget - (this.tadHoverK || 1)) * Math.min(1, dt * 12);
        const spd2 = spd * (this.tadHoverK || 1);
        /* 悬停时摆尾频率不掉（原地扭尾）；正常时随实际速度 */
        this.tadPhase += dt * 1.5 * (Math.max(spd2, 90 * MS) / (this.tadWave || 210)) * Math.PI * 2;
        const waveV = Math.cos(this.tadPhase) * (this.tadAmp || 8) * (Math.PI * 2 / (this.tadWave || 210)) * spd2;
        this.x += (ca * spd2 - sa * waveV) * dt;
        this.y += (sa * spd2 + ca * waveV) * dt;
        this.vx = ca; this.vy = sa;
        this.driftAng = this.tadAng; this.crawlAng = this.tadAng;

        /* 触边：折返或离场。中心点出界 2px 判定，身体可以完整游出画面（露头阶段不会走到这里）。
           折返弧进行中不做触边判定：角上 U 形弧的扫掠会让中心短暂越出相邻边，
           此时再触发折返/离场属于退化路径——让弧走完、由弧末钳位拉回界内。 */
        if (this.tadIn <= 0 && this.tadNoFoldT <= 0 && this.tadFold <= 0) {
          let side = -1;
          if (this.x < b.x - 2) side = 0;
          else if (this.x > b.x + b.w + 2) side = 1;
          else if (this.y < b.y - 2) side = 2;
          else if (this.y > b.y + b.h + 2) side = 3;
          if (side >= 0) {
            /* 性格决定触边行为：fold 型必回头 / pass 型必穿出（从附近再露头）/ mix 型按 foldP 随机 */
            const wantFold = this.tadType === "fold" ? true
              : this.tadType === "pass" ? false
              : Math.random() < (st.foldP || 0.6);
            if (!this.tadForceOut && (this.tadFolds || 0) < (st.foldMax || 2) && wantFold) this.tadFoldNow(side);
            else this.tadEscape(side);
          }
        }
      }

      /* 尾链：头走过的轨迹按节距采样，尾带与命中判定共用这条链。
         断链保护：头与第一尾节距离过大 = 发生过瞬移/重定位（折返夹回、窗口尺寸变化），
         此时重建尾链，否则会拉出一条横贯屏幕的黑带。 */
      const tr = this.trail || (this.trail = []);
      const s00 = this.segs && this.segs[0];
      if (s00 && Math.hypot(this.x - s00.x, this.y - s00.y) > 120) { tr.length = 0; this.segs.length = 0; }
      const h0 = tr[0];
      if (!h0 || Math.hypot(this.x - h0.x, this.y - h0.y) >= 2) {
        tr.unshift({ x: this.x, y: this.y });
        if (tr.length > 160) tr.length = 160;
      }
      const n = T.segs || 5, gap = (T.segGap || 9);
      const segs = this.segs || (this.segs = []);
      let si = 0, want = gap, ax = this.x, ay = this.y;
      for (let i = 1; i < tr.length && si < n; i++) {
        const d = Math.hypot(tr[i].x - ax, tr[i].y - ay);
        if (d >= want) { si++; segs[si - 1] = { x: tr[i].x, y: tr[i].y }; ax = tr[i].x; ay = tr[i].y; want = gap; }
        else { want -= d; ax = tr[i].x; ay = tr[i].y; }
      }
      while (segs.length < n) segs.push({ x: this.x, y: this.y });
      if (segs.length > n) segs.length = n;
    }
    /* 触边折返：主航向按边反射 + ±0.34 随机，并保证新方向真的朝屏内 */
    tadFoldNow(side) {
      const b = G.tadBounds ? G.tadBounds() : G.bounds(), pad = 7;
      this.tadFolds = (this.tadFolds || 0) + 1;
      this.x = Math.max(b.x + pad, Math.min(b.x + b.w - pad, this.x));
      this.y = Math.max(b.y + pad, Math.min(b.y + b.h - pad, this.y));
      let ang = side <= 1 ? Math.PI - this.tadAng : -this.tadAng;
      ang += rand(-0.34, 0.34);
      const inX = side === 0 ? 1 : side === 1 ? -1 : 0;
      const inY = side === 2 ? 1 : side === 3 ? -1 : 0;
      if (Math.cos(ang) * inX + Math.sin(ang) * inY < 0.2) {
        ang = Math.atan2(inY, inX) + rand(-0.62, 0.62);
      }
      let d = ang - this.tadAng;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.tadFoldFrom = this.tadAng;
      this.tadFoldTo = this.tadAng + d;
      this.tadFold = 1;
      this.tadTurnGlow = 1;
      this.tadNoFoldT = 0.2;
      if (G.tadFoldRing) G.tadFoldRing(this.x, this.y);
    }
    /* 漏击：完整穿出画面。只记一次，交给 game.js 处理连击扣减与提示。
       exitSide：实际穿出的边（不是出生边 tadSide），pass 型据此从同一边附近再露头。
       离场窗口 0.34s（原 0.18s）：期间 tadOut 分支按当前航向继续游动，
       头从边外滑走、尾链留在可见区，整只"从画框后面穿走"而不是瞬间消失。 */
    tadEscape(exitSide) {
      if (this.tadMissed) return;
      this.tadMissed = true; this.tadOut = true;
      if (this.tadType === "pass") {
        /* pass 型：记下穿出点——冷却后从同一边附近重新露头，间隔比普通漏击稍长一点 */
        this.tadNearBy = { side: (exitSide == null ? this.tadSide : exitSide), x: this.x, y: this.y };
        this.tadPassGap = rand(0.55, 0.85);
      }
      if (G.tadpoleEscape) G.tadpoleEscape(this);
      /* 离场窗口 = 游出时间（0.3s 全速）+ 尾梢淡出（0.12s），共 0.42s */
      this.tadExitDist = 0;
      this.tadExitDur = 0.3;
      this.vanishT = 0.42; this.tadFold = 0;
    }
    /* 拍空贴近：短促受惊加速 + 最多 0.5rad 偏转，不整只掉头（保留玩家已读到的路线） */
    fleeFrom(px, py) {
      if (this.vanishT > 0 || this.darkT > 0) return;
      if (Math.hypot(this.x - px, this.y - py) > 120) return;
      /* 正探头时被拍近：立刻缩头冲入——"差点拍中"的反馈比受惊偏转更直接 */
      if (this.tState === "peek") {
        this.tadPeekT = Math.min(this.tadPeekT || 0, 0.1);
        return;
      }
      const T = G.TADPOLE || {};
      this.tadStartle = T.startle || 0.55;
      const away = Math.atan2(this.y - py, this.x - px);
      let d = away - this.tadAng;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.tadAng += Math.max(-0.5, Math.min(0.5, d)) * 0.55;
      if (G.tadpoleWake) G.tadpoleWake(this.x, this.y, true);
    }
    /* 换一个"别处"：pool 只能从屏幕边缘爬进来（不允许屏内凭空出现）；其他模式仍用随机换位 */
    /* 屏幕外进场点：左右为主、上下少量，身体整个在活动区外 40px，朝向屏内（±0.5rad）；
       多只同时进场时挑离同伴最远的边位（最多抽 10 次），避免一进来就挤在一起 */
    edgeSpot() {
      const b = G.bounds(), MS = Math.pow(G.platform.S || 1, 0.5);
      const out = 40 * MS;
      const others = preys.filter(q => q !== this && q.type === "pool" && !(q.darkT > 0) && !(q.vanishT > 0));
      let best = null, bestD = -1;
      for (let i = 0; i < 10; i++) {
        const r = Math.random();
        let cx, cy, ang;
        if (r < 0.36)      { cx = b.x - out;        cy = rand(b.y + b.h * 0.15, b.y + b.h * 0.85); ang = rand(-0.5, 0.5); }
        else if (r < 0.72) { cx = b.x + b.w + out;  cy = rand(b.y + b.h * 0.15, b.y + b.h * 0.85); ang = Math.PI + rand(-0.5, 0.5); }
        else if (r < 0.86) { cx = rand(b.x + b.w * 0.15, b.x + b.w * 0.85); cy = b.y - out;        ang = Math.PI / 2 + rand(-0.5, 0.5); }
        else               { cx = rand(b.x + b.w * 0.15, b.x + b.w * 0.85); cy = b.y + b.h + out;  ang = -Math.PI / 2 + rand(-0.5, 0.5); }
        let dmin = 9999;
        for (let k = 0; k < others.length; k++) dmin = Math.min(dmin, Math.hypot(others[k].x - cx, others[k].y - cy));
        if (dmin > bestD) { bestD = dmin; best = { x: cx, y: cy, ang }; }
        if (dmin > 160 * MS) break;
      }
      return best;
    }
    relocate(fresh) {
      /* 蝌蚪有独立的边缘进场规则：不沿用「离原位最远」的通用换位。 */
      if (this.type === "tadpole") { this.tadSpawn(); return; }
      const b = G.bounds();
      const inset = 40 * Math.pow(G.platform.S || 1, 0.4);
      const far = Math.min(b.w, b.h) * 0.42;
      let nx = this.x, ny = this.y;
      if (fresh && this.type === "pool" && isFfMix()) {
        /* 三兽轮巡：重生 = 从屏幕外爬/跳进来（不是原地亮起） */
        const e = this.edgeSpot();
        nx = e.x; ny = e.y;
        this.driftAng = e.ang;
        this.driftTurn = 0;
        this.entering = true;
        this.edgeIn = true;
      } else if (this.type === "pool" || this.type === "tadpole") {
        /* 荧光/蝌蚪消失后必须从边上爬回来（PRD 4.6）：贴在活动区边缘出生、朝向屏内，
           左右边为主（横屏地面），上下边少量；离原位太近就重抽，避免"原地消失又原地出现" */
        const pad = inset * 0.75;
        let best = null, bestD = -1;
        for (let i = 0; i < 18; i++) {
          const r = Math.random();
          let cx, cy, ang;
          if (r < 0.36) { cx = b.x + pad; cy = rand(b.y + pad, b.y + b.h - pad); ang = rand(-0.42, 0.42); }
          else if (r < 0.72) { cx = b.x + b.w - pad; cy = rand(b.y + pad, b.y + b.h - pad); ang = Math.PI + rand(-0.42, 0.42); }
          else if (r < 0.86) { cx = rand(b.x + pad, b.x + b.w - pad); cy = b.y + pad; ang = Math.PI / 2 + rand(-0.42, 0.42); }
          else { cx = rand(b.x + pad, b.x + b.w - pad); cy = b.y + b.h - pad; ang = -Math.PI / 2 + rand(-0.42, 0.42); }
          const px = this.x == null ? b.x + b.w / 2 : this.x;
          const py = this.y == null ? b.y + b.h / 2 : this.y;
          const d = Math.hypot(cx - px, cy - py);
          if (d > bestD) { bestD = d; best = { x: cx, y: cy, ang }; }
          if (d > far) break;
        }
        nx = best.x; ny = best.y;
        this.driftAng = best.ang;
        this.driftTurn = 0;
        this.edgeIn = true;                    // 这一趟是从边缘爬进来的
      } else {
        for (let i = 0; i < 14; i++) {
          nx = rand(b.x + inset, b.x + b.w - inset);
          ny = rand(b.y + inset, b.y + b.h - inset);
          if (Math.hypot(nx - this.x, ny - this.y) > far) break;
        }
        this.driftAng = rand(0, Math.PI * 2);
        this.driftTurn = rand(-0.4, 0.4);
      }
      this.x = nx; this.y = ny;
      this.crawlAng = this.driftAng;
      if (this.type === "tadpole") {
        /* 从边缘进场的第一段：走久一点（真的爬进画面） */
        this.tState = "wander";
        this.tT = rand(2.4, 3.4);
        this.trail = [];
        const nseg = (G.TADPOLE || {}).segs || 5;
        this.segs = this.segs || [];
        while (this.segs.length < nseg) this.segs.push({ x: this.x, y: this.y });
        this.aliveT = 0; this.invulnT = 0; this.edgeIn = true;
      }
      this.emberAcc = 0;
      this.gaitT = 0; this.spd = 0; this.moveK = 0; this.flare = null;
      /* 走停节拍（PRD 4.6）：换点/重生后先走一段（短 30%），停顿状态整体清空 */
      this.pauseT = 0; this.pauseAng = null; this.pauseTurnTo = null; this.nextAng = null;
      this.tpDue = false; this.aliveT = 0; this.freshWalk = true; this.pauseGlow = 0;
      if (fresh && this.type === "pool") this.applyToy(pickFfToy());   // 荧光重生才换玩具；蝌蚪保持本体
      this.flareCd = rand(0.6, 1.8) * ((this.toy && this.toy.flare) || 1);
      if (G.emberTrail && !fresh) G.emberTrail(this.x, this.y);     // 亮起那一下撒几点冷色火星
    }
    laserTeleport() {      const s0 = this.laserSpot();
      this.x = s0.x; this.y = s0.y;
      if (this.type === "pool") {
        // 荧光瞬移：只散几点荧光碎屑，不出冲击环——环留给真实命中（防满屏圆环抢戏）
        G.sparkBurst(this.x, this.y, "#e8ff9a", 4);
        G.pollenBurst(this.x, this.y, 3);
      } else {
        G.laserFlash(this.x, this.y, this.laserVar && this.laserVar.key);
      }
      this.laserNewWaypoint();
      if (this.type === "pool") this._headAng = Math.atan2(this.vy, this.vx);   // 瞬移后立即朝向新航向
    }
    updateLaser(dt, t) {
      const d = this.def, b = G.bounds();
      if (this.stage !== G.session.stage) this.stage = G.session.stage;
      const baseP = G.LASER_PARAMS[this.stage] || G.LASER_PARAMS[1];
      /* 激光二级卡：疾速红点只调节奏，不恢复绿色变体（猫会误以为激光变色）。 */
      const P = G.config.laserMode === "lz-swift"
        ? Object.assign({}, baseP, {
            hold: [baseP.hold[0] * .68, baseP.hold[1] * .68],
            dart: [baseP.dart[0] * .78, baseP.dart[1] * .78],
            tele: baseP.tele ? Math.min(.32, baseP.tele * 1.25) : 0,
            trail: true
          })
        : baseP;
      if (this.vanishT > 0) {
        this.vanishT -= dt;
        if (this.vanishT <= 0) {
          this.vanishT = 0;
          const s0 = this.laserSpot();
          this.x = s0.x; this.y = s0.y;
          this.state = "dart"; this.stateT = 0;
          this.laserNewWaypoint();
        }
        return;
      }
      this.stateT += dt;
      // 瞬移预警：原地高频闪烁 0.3s（渲染层按 preTele 处理闪烁），结束后瞬移
      if (this.state === "preTele") {
        if (this.stateT >= 0.3) { this.state = "dart"; this.stateT = 0; this.laserTeleport(); }
        this.fade = 1;
        return;
      }
      const inset = 10;
      const L = b.x + inset, Rt = b.x + b.w - inset, T = b.y + inset, B = b.y + b.h - inset;
      if (this.state === "dart") {
        const sp = d.speed * this.speedMul * this.comboSpeed * (this.adaptiveSlow || 1) * (this.speciesSpeed || 1)
          * (G.config.laserMode === "lz-swift" ? 1.16 : 1);
        const MS = Math.pow(G.platform.S || 1, 0.5);
        this.x += this.vx * sp * dt * MS;
        this.y += this.vy * sp * dt * MS;
        let bounced = false;
        if (this.x < L)         { this.x = L;             this.vx = Math.abs(this.vx); bounced = true; }
        else if (this.x > Rt)   { this.x = Rt;            this.vx = -Math.abs(this.vx); bounced = true; }
        if (this.y < T)         { this.y = T;             this.vy = Math.abs(this.vy); bounced = true; }
        else if (this.y > B)    { this.y = B;             this.vy = -Math.abs(this.vy); bounced = true; }
        if (bounced) {
          G.playBounce();
          this.wx = this.x + this.vx * 260; this.wy = this.y + this.vy * 260;
        }
        if (P.trail) {
          this.trailAcc += Math.hypot(this.x - this.lastTrailX, this.y - this.lastTrailY);
          if (this.trailAcc > 22) {
            this.trailAcc = 0;
            G.laserTrail(this.x, this.y, this.laserVar && this.laserVar.key);
          }
        }
        this.lastTrailX = this.x; this.lastTrailY = this.y;
        const near = (this.wx - this.x) * (this.wx - this.x) + (this.wy - this.y) * (this.wy - this.y) < 900;
        if (near || this.stateT >= this.stateDur * 2.2) {
          this.state = "hold"; this.stateT = 0;
          this.stateDur = rand(P.hold[0], P.hold[1]);
        } else if (Math.random() < P.tele * dt * 8) {
          // 激光瞬移前先闪烁预警 0.3s
          this.state = "preTele"; this.stateT = 0;
        }
      } else {
        // hold 停留（主要命中窗口）
        this.x += Math.sin(t * 7 + this.phase) * 2 * dt;
        this.y += Math.cos(t * 8.3 + this.phase) * 2 * dt;
        if (this.stateT >= this.stateDur / Math.sqrt(Math.max(this.comboSpeed || 1, 1))) {
          this.stateT = 0;
          if (Math.random() < P.tele) { this.state = "preTele"; }
          else { this.state = "dart"; this.laserNewWaypoint(); }
        }
      }
      this.fade = 1;
    }

    /* 可见尾巴的唯一坐标源：绘制与命中判定共用，不能再各摆各的。 */
    tailPoints(t) {
      const T = G.TADPOLE || {}, sc = this.sc || 1;
      const n = T.segs || 7;
      const phase = this.tadPhase || 0;
      /* 细长尾的摆幅按"整条尾"控制：梢部约 5–7px，越靠近头越小；
         相位沿节距缓慢后移（0.62rad/节），读起来是水波，而不是鞭子。 */
      /* 柔软尾：摆幅 ×1.6、梢部指数 1.5（越远甩得越开），相位差 0.62→0.45（波更长、像水波而非鞭子） */
      const amp = (1.0 + Math.min(1.8, (this.tadSpd || 260) / 170)) * 1.6 * sc * ((this.tadStruggle || 0) > 0 ? 2.1 : 1);
      const pts = [];
      for (let i = 0; i < n; i++) {
        const base = (this.segs && this.segs[i]) || { x: this.x, y: this.y };
        const prev = i === 0 ? { x: this.x, y: this.y } : ((this.segs && this.segs[i - 1]) || { x: this.x, y: this.y });
        let dx = base.x - prev.x, dy = base.y - prev.y;
        let dl = Math.hypot(dx, dy);
        if (dl < 0.5) { dx = -Math.cos(this.tadAng || 0); dy = -Math.sin(this.tadAng || 0); dl = 1; }
        const off = Math.sin(phase - i * 0.45) * amp * Math.pow((i + 1) / n, 1.5);
        pts.push({
          x: base.x - dy / dl * off, y: base.y + dx / dl * off,
          /* 半径与可见尾带同宽（更细尾版 3.2 起）：不再用粗判定圈，命中宽容度交给 +8px 手指余量。 */
          r: Math.max(1.1, 3.2 - i * 0.42) * sc
        });
      }
      return pts;
    }

    /* ============ 命中判定（对齐 DOM 包围盒点击语义） ============ */
    hittable(x, y) {
      if (this.vanishT > 0 || this.despawn != null) return false;
      if (this.type === "tadpole") {
        /* 头部 ≈ 62×46 设计像素（×1.55），尾节再 +8px 手指余量；
           折返弧中额外放宽 15%——这是唯一的速度低谷，也是 +2 窗口。 */
        if ((this.invulnT || 0) > 0 || this.vanishT > 0 || (this.fade || 1) < 0.4) return false;
        const T = G.TADPOLE || {};
        const foldK = (this.tadFold || 0) > 0 ? (T.foldPad || 1.15) : 1;
        const pad = (T.headPad || 1.55) * foldK;
        const hw = this.baseW * this.sc * 0.5 * pad, hh = this.baseH * this.sc * 0.5 * pad;
        if (Math.abs(x - this.x) <= hw && Math.abs(y - this.y) <= hh) { this._hitPart = "head"; return true; }
        const segs = this.tailPoints();
        for (let i = 0; i < segs.length; i++) {
          const r = segs[i].r * (T.tailPad || 1.3) + 8;
          if (Math.hypot(x - segs[i].x, y - segs[i].y) <= r) { this._hitPart = "tail"; return true; }
        }
        return false;
      }
      if (this.type === "frog") {
        // 重生等待期不可拍；正沉入水里的也不可拍（已经掉进荷塘了）；命中盒外扩 15%（落水瞬间放宽到 25%，只要拍在荷叶上都算）
        if (this.rspT > 0 || this.fade < 0.4 || this.fState === "drown") return false;
        const pad = this.fState === "land" ? 1.25 : 1.15;
        const hw = this.baseW * this.sc * 0.5 * pad, hh = this.baseH * this.sc * 0.5 * pad;
        const cy = this.y - (this.jumpH || 0);
        if (Math.abs(x - this.x) <= hw && Math.abs(y - cy) <= hh) return true;
        // 腾空时水面投影同样可命中（不要求精确压在抛起的身体上）
        return this.fState === "leap" && Math.abs(x - this.x) <= hw && Math.abs(y - this.y) <= hh;
      }
      // 蝴蝶移动快、入场频繁：宽容判定（外扩 1.7 倍 ≈ 可见翅膀再加大圈容错边；半透明期放宽到 0.25）
      // 鱼群小鱼太小：外扩 1.5 倍保证猫拍得中
      const bPad = this.type === "butterfly" ? 1.7
        : (this.type === "fish" && inSchoolMode()) ? 1.5
        : this.type === "laser" ? 1.25
        : this.type === "pool" ? ((this.pauseT || 0) > 0 ? 1.15 : 1)   // 停顿窗口放宽 15%（PRD 4.6）
        : 1;              // 激光光点小：命中区外扩 25% 好拍
      const fMin = this.type === "butterfly" ? 0.25 : 0.4;
      if (this.fade < fMin) return false;
      const hs = this.hitScale || this.sc;            // 兔子/瓢虫：视觉缩小、命中盒按 hitScale
      const hw = this.baseW * hs * (this.sxMul || 1) / 2 * bPad, hh = this.baseH * hs / 2 * bPad;
      const cy = this.y;
      if (Math.abs(x - this.x) > hw || Math.abs(y - cy) > hh) return false;
      if (this.type === "mouse") {
        if (G.scene && G.scene.mouseBg === "swarm") {
          // 群鼠：加高命中盒覆盖头+耳（视觉 120×100，命中 112×84 中心略偏上，覆盖收窄后的肩/臀/尾根）。
          // baseW/baseH 已含 0.72 群鼠缩放，随鼠一起等比缩小。
          const hw2 = this.baseW * this.sc * 0.40, hh2 = this.baseH * this.sc * 0.70;
          return Math.abs(x - this.x) <= hw2 && Math.abs(y - this.y - this.baseH * this.sc * 0.08) <= hh2;
        }
        return (this.state === "peek" || this.state === "dart") && this.lift < 48;
      }
      if (this.type === "butterfly") return this.state !== "TAKEOFF" && this.state !== "STARTLED";
      return true;
    }

    /* ============ 渲染 ============ */
    render(ctx, t) {
      const vs = this.vanishT > 0 ? (0.25 + 0.75 * this.vanishT / 0.3) : 1;
      const alpha = this.fade * (this.vanishT > 0 ? this.vanishT / 0.3 : 1);
      if (alpha <= 0.02) return;
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      if (this.type === "mouse") {
        if (G.scene && G.scene.mouseBg === "swarm") {
          // 群鼠乱窜：俯视鼠——极淡中性柔光（不再用暖白，避免把炭胆/烟尾等深色鼠打白）+ 随游动轻微倾斜
          ctx.translate(this.x, this.y);
          // 柔光半径随视觉尺寸同步收小，避免群鼠缩小后光晕仍过大、互相糊成一团
          const glowR = 66 * this.sc * 0.72;
          const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, glowR);
          gr.addColorStop(0, "rgba(255,246,236,.18)");
          gr.addColorStop(0.5, "rgba(255,240,232,.06)");
          gr.addColorStop(1, "rgba(255,240,232,0)");
          ctx.fillStyle = gr;
          ctx.beginPath(); ctx.arc(0, 0, glowR, 0, Math.PI * 2); ctx.fill();
          // 整只鼠按爬行方向旋转（头朝行进方向）+ 极轻的待机晃动，动作与移动方向一致
          ctx.rotate((this._visAng || 0) + Math.PI / 2 + Math.sin(t * 1.7 + (this.phase || 0)) * 0.03);
          const s = this.sc * vs;
          ctx.scale(s, s);
          ctx.translate(-60, -50);
          G.draw.mouseTop(ctx, this, t);
        } else {
          // 裁剪到猎物包围盒（模拟 overflow:hidden 的洞口钻出效果）。
          // 窗口高度取 max(baseH, 72)：直立"东张西望"(look)姿态耳朵伸到设计 Y≈4.7，
          // 仅 baseH=58（窗口 Y∈[10,68]）会切掉耳尖；加高后 Y∈[3,75] 可容纳。
          const hw = this.baseW * this.sc / 2, hh = Math.max(this.baseH, 72) * this.sc / 2;
          ctx.translate(this.x, this.y);
          ctx.beginPath(); ctx.rect(-hw, -hh + this.lift * this.sc, hw * 2, hh * 2); ctx.clip();
          ctx.translate(0, this.lift * this.sc);
          const s = this.sc;
          ctx.scale(s * (this.def.face ? this.faceDir : 1), s);
          ctx.translate(-60, -39);
          G.draw.mouse(ctx, this, t);
        }
      } else if (this.type === "butterfly") {
        const tilt = this.state === "FLAP" ? -12 : this.state === "GLIDE" ? 6 : this.state === "LANDING" ? -8 : 0;
        ctx.translate(this.x, this.y);
        ctx.rotate(tilt * Math.PI / 180 * (this.faceDir || 1));
        const s = this.sc * vs * (this.speciesScale || 1);
        ctx.scale(s, s);
        ctx.translate(-60, -56);
        G.draw.butterfly(ctx, this, t);
      } else if (this.type === "laser") {
        ctx.translate(this.x, this.y);
        G.draw.laser(ctx, this, t);
      } else if (this.type === "frog") {
        const drownK0 = this.drownK || 0;
        if (drownK0 > 0) ctx.globalAlpha *= Math.max(0.06, 1 - drownK0 * 0.92);   // 沉入水中：整体淡出
        /* 视觉缩放：命中盒仍按 this.sc（宽容判定不变），只把画出来的青蛙收小。
           旧系数 0.85 叠加 easy 体型 ×1.3 与大屏 big 系数后，1080 档青蛙宽 126 vs 荷叶 158（80%），
           矮横屏甚至 106 vs 97（比荷叶还宽，完全盖住叶子）。改成 0.72，并加一道
           「不超过荷叶宽 80%」的自适应上限，任何屏幕都保证荷叶四周露一圈。 */
        const dk = this.drownK || 0;
        let visS = this.sc * vs * 0.72 * (this.shareScale || 1) * (1 - dk * 0.34);
        const pads = (G.scene && G.scene.pads) || [];
        if (pads.length) {
          let rSum = 0, rN = 0;
          for (let i = 0; i < pads.length; i++) {
            const rr = pads[i].r;
            if (rr > 0) { rSum += rr; rN++; }
          }
          if (rN) visS = Math.min(visS, (rSum / rN) * 2 * 0.80 / 96);
        }
        const lift = this.jumpH || 0;
        // 水面投影：与身体分离来表达「跳起来了」（跳跃中影子留在地面并变小），尺寸随视觉同步
        ctx.save();
        ctx.globalAlpha = clamp(alpha * (0.42 - lift / 900), 0.05, 0.42);
        ctx.fillStyle = "#041e22";
        ctx.beginPath();
        ctx.ellipse(this.x, this.y + 8 * visS, this.baseW * visS * (0.30 - lift / 1400),
          this.baseH * visS * (0.12 - lift / 3200), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        // 发光：随视觉尺寸同步收小，避免光晕比青蛙大太多；深色水面上仍负责「亮」出来
        const glowK = this.fState === "leap" ? 1.6 : this.fState === "crouch" ? 1.0 : 0.8;
        const pulse = 0.84 + 0.16 * Math.sin(t * 2.6 + (this.phase || 0));
        const gx = this.x, gy = this.y - lift - 6;
        const gr = 52 * visS * (this.fState === "leap" ? 1.35 : 1);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = clamp(alpha * 0.8 * pulse, 0, 1);
        const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
        glow.addColorStop(0, "rgba(226,255,170," + clamp(0.22 * glowK, 0, 1).toFixed(3) + ")");
        glow.addColorStop(0.5, "rgba(170,240,110," + clamp(0.13 * glowK, 0, 1).toFixed(3) + ")");
        glow.addColorStop(1, "rgba(150,230,120,0)");
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(gx, gy, gr, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.save();
        ctx.translate(this.x, this.y - lift - 6);
        ctx.rotate(this._visRot || 0);
        ctx.scale(visS * (this.faceDir || 1), visS * (this._squash || 1));
        ctx.translate(-48, -39);
        G.draw.frog(ctx, this, t);
        ctx.restore();
      } else if (this.type === "pool") {
        // 第一版荧光 / 荧光瓢虫：都自带底光/旋转/淡入淡出，按二级卡分流到不同画法
        ctx.translate(this.x, this.y - (this.hopOff || 0));
        if (this.species === "ladybug") G.draw.ladybugLight(ctx, this, t);
        else if (this.species === "rabbit") G.draw.rabbitLight(ctx, this, t);
        else G.draw.poolLight(ctx, this, t);
      } else if (this.type === "tadpole") {
        /* D.tadpole 用绝对坐标画尾链；这里不能再 translate，否则会被平移两次画到屏外。 */
        G.draw.tadpole(ctx, this, t);
      } else {
        /* 小河模式：浅水里的两层"环境"——鱼身下方一团柔影（光源在左上，影子朝右下偏）
           + 鱼身外两圈淡淡的水面涟漪（参考图里每条鱼周围都有一圈圈水纹）。
           原来这里是泳池的金色柔光，换成青绿水色后会被读成"发光"，所以整块替掉。 */
        if (this.type === "fish" && inPoolMode()) {
          const sc0 = this.sc || 1, cy2 = this.y - (this.hopOff || 0);
          ctx.save();
          const sx = this.x + 12 * sc0, sy = cy2 + 17 * sc0;
          const sg2 = ctx.createRadialGradient(sx, sy, 0, sx, sy, 55 * sc0);
          sg2.addColorStop(0, "rgba(12,38,28,.34)");
          sg2.addColorStop(0.55, "rgba(12,38,28,.16)");
          sg2.addColorStop(1, "rgba(14,42,32,0)");
          ctx.fillStyle = sg2;
          ctx.beginPath(); ctx.ellipse(sx, sy, 55 * sc0, 27 * sc0, 0, 0, Math.PI * 2); ctx.fill();
          const rr0 = Math.max(this.baseW, this.baseH) * sc0 * 0.42;
          const ph0 = this.phase || 0;
          for (let i = 0; i < 1; i++) {
            const kk = 0.94 + i * 0.40 + 0.05 * Math.sin(t * 1.7 + ph0 + i * 1.6);
            ctx.globalAlpha = clamp(alpha * (0.30 - i * 0.09), 0, 1);
            ctx.strokeStyle = "rgba(242,255,238,.95)";
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.ellipse(this.x, cy2 + 7 * sc0, rr0 * kk, rr0 * kk * 0.42, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();
        } else if (this.type === "fish" && inSchoolMode()) {
          // 深海里的一点体光，压淡：以前是"彗星光点"才需要大白晕，现在要让鱼的轮廓读得出来
          const gr = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, 20 * (this.sc || 1));
          gr.addColorStop(0, "rgba(215,240,255,.12)");
          gr.addColorStop(1, "rgba(205,238,255,0)");
          ctx.fillStyle = gr;
          ctx.beginPath(); ctx.arc(this.x, this.y, 20 * (this.sc || 1), 0, Math.PI * 2); ctx.fill();
        }
        // hop 绒线拖尾（毛线球式轨迹）：画在鱼身后面
        if (this.trail && this.trail.length > 1) {
          const col = (this.speciesColors && this.speciesColors.fin) || "#d9a83f";
          ctx.save();
          ctx.lineCap = "round"; ctx.lineJoin = "round";
          for (let i = 1; i < this.trail.length; i++) {
            const a = (this.trail[i].life != null ? this.trail[i].life : 1) * 0.42 * (i / this.trail.length) * (this.fade || 1);
            if (a <= 0.02) continue;
            ctx.globalAlpha = clamp(a, 0, 1) * (alpha / Math.max(this.fade, 0.01));
            ctx.strokeStyle = col;
            ctx.lineWidth = (1.5 + i * 0.55) * (this.sc || 1);
            ctx.beginPath();
            ctx.moveTo(this.trail[i - 1].x, this.trail[i - 1].y);
            ctx.lineTo(this.trail[i].x, this.trail[i].y);
            ctx.stroke();
          }
          ctx.restore();
        }
        ctx.translate(this.x, this.y - (this.hopOff || 0));
        /* 海域主题的「视觉」缩放：只缩画出来的鱼，命中盒仍按 this.sc 算（与青蛙那套做法一致，
           猫拍起来手感不变）。水草森林的海草占了画面大半，同尺寸的鱼在窄屏上显得偏大，
           该海域 fishVis=0.9；其它海域没有这个字段 → 1，渲染与原来完全一致。 */
        const fishVisK = this.type === "fish" ? ((G.seaThemeNow && G.seaThemeNow().fishVis) || 1) : 1;
        const s = this.sc * vs * (this.speciesScale || 1) * fishVisK;
        if (this.type === "fish" && (inPoolMode() || inSchoolMode()) && this._visAng != null) {
          // 泳池/鱼群：鱼头朝实际航向旋转；向左游时沿航向轴翻肚回正（背鳍始终朝上）
          // 翻面加死区：航向接近垂直时不再每帧正/反来回切（修复贴边时鱼尾闪动）
          const ca2 = Math.cos(this._visAng);
          if (ca2 > 0.12) this._flip = 0;
          else if (ca2 < -0.12) this._flip = 1;
          ctx.rotate(this._visAng);
          if (this._flip) ctx.scale(1, -1);
          ctx.scale(s * (this.sxMul || 1), s);
        } else {
          ctx.scale(s * (this.def.face ? this.faceDir : 1) * (this.sxMul || 1), s);
        }
        ctx.translate(-60, -36);
        G.draw.fish(ctx, this, t);
      }
      ctx.restore();
    }
  }
  G.Prey = Prey;

  /* 群鼠乱窜 · 变体池：洗牌后按序取，保证同屏 6 只花色/体型/步态不重复（阶段③恰好 6 变体 6 鼠）。
     每次 buildPreys（开局/换景/旋转）重建；topUpPreys 补鼠时消费，耗尽回绕。 */
  let swarmVariantPool = [];
  const swarmVariant = () => {
    const V = G.MOUSE_VARIANTS || [];
    if (!V.length) return undefined;
    if (!swarmVariantPool.length) {
      const idxs = V.map((_, i) => i);
      for (let i = idxs.length - 1; i > 0; i--) { const j = Math.floor(rand(0, i + 1)); const tmp = idxs[i]; idxs[i] = idxs[j]; idxs[j] = tmp; }
      swarmVariantPool = idxs.map(i => V[i]);
    }
    return swarmVariantPool.shift();
  };
  const resetSwarmVariantPool = () => { swarmVariantPool = []; };

  /* 每段只出现一种动物；换景淡入结束时同步切换造型和对应动作。 */
  G.buildPreys = () => {
    preys.forEach(p => {
      if (p.holeIdx >= 0 && G.scene.holeOwners && G.scene.holeOwners[p.holeIdx] === p) G.scene.holeOwners[p.holeIdx] = null;
    });
    preys.length = 0;
    if (G.scene.holeOwners) G.scene.holeOwners = G.scene.holeOwners.map(() => null);
    if (G.scene.holeHeat) G.scene.holeHeat = G.scene.holeHeat.map(() => []);
    // 群鼠乱窜：数量走 stageTargetCount（①4/②5/③6），变体去重分配
    const isSwarm = G.config.targetType === "mouse" && G.scene && G.scene.mouseBg === "swarm";
    if (isSwarm) {
      resetSwarmVariantPool();
      const n = G.stageTargetCount();
      for (let i = 0; i < n; i++) preys.push(new Prey("mouse", swarmVariant()));
      return;
    }
    /* 青蛙跳：开局数量跟「猎物数量」设置走（1–5，受荷叶数封顶），与 stageTargetCount 同源；
       场景此时已建好（pads 就位），所以能算出真实上限。 */
    if (G.config.targetType === "frog") {
      frogLeapAt = -1e9;                  // 新一局清掉上一局的起闸门时刻
      const n = G.stageTargetCount();
      for (let i = 0; i < n; i++) preys.push(new Prey("frog"));
      return;
    }
    // 暗夜荧光：数量由二级页面增减（默认 1，最多 7）；
    //   三兽轮巡（ff-mix）：开局固定 1 只（第一轮依次登场），之后由 topUpPreys 按阶段上限补到 3 只；
    // 蝌蚪快跑：按二级卡页「蝌蚪数量」（单条 1 / 多条按阶段 1→3，与 stageTargetCount 同源）；
    // 其余玩法仍按单只/多只两档。
    const n = G.config.targetType === "pool" && isFfMix()
      ? 1
      : G.config.targetType === "pool"
      ? Math.max(1, Math.min(7, Math.round(Number(G.config.ffCount) || 1)))
      : G.config.targetType === "tadpole"
        ? G.stageTargetCount()
        : (Number(G.config.preyCount) === 1 ? 1 : 3);
    if (G.config.targetType === "fish" && n > 1) {
      // 开局鱼种去重：洗牌后按序取，保证同时在场鱼互不相同（泳池走限定鱼种表）
      const list = (G.fishSpeciesList && G.fishSpeciesList()) || G.FISH_SPECIES;
      const idxs = list.map((_, i) => i);
      for (let i = idxs.length - 1; i > 0; i--) {
        const j = Math.floor(rand(0, i + 1));
        const tmp = idxs[i]; idxs[i] = idxs[j]; idxs[j] = tmp;
      }
      for (let i = 0; i < n; i++) preys.push(new Prey("fish", list[idxs[i % idxs.length]]));
    } else {
      for (let i = 0; i < n; i++) preys.push(new Prey(G.config.targetType));
    }
  };
  G.clearPreys = () => { preys.length = 0; frogLeapAt = -1e9; };

  /* 多只模式：猎物同时在场数量随阶段循序渐进（①3 → ②5 → ③7，上限 7）；单只模式不变。
     捕鼠按洞口数封顶（至少留 1 个空洞供轮换）。 */
  G.stageTargetCount = () => {
    // 群鼠乱窜：固定数量（4/5/6），不受「猎物数量」设置影响（俯视群鼠玩法本身即多只）
    if (G.config.targetType === "mouse" && G.scene && G.scene.mouseBg === "swarm") {
      return ({ 1: 4, 2: 5, 3: 6 })[G.session.stage] || 4;
    }
    // 鱼群巡游：小银鱼聚成"饵球"；数量按「猎物数量」设置分两档、随阶段递增。
    // 必须放在下面的单只判断之前——否则单只设置下鱼群也会只剩 1 条，失去结群效果。
    if (G.config.targetType === "fish" && G.session.sea && G.session.sea.key === "school") {
      return Number(G.config.preyCount) === 1
        ? ({ 1: 3, 2: 4, 3: 5 })[G.session.stage] || 3
        : ({ 1: 6, 2: 9, 3: 12 })[G.session.stage] || 6;
    }
    // 暗夜荧光：整局保持二级页面设定的数量（默认 1，最多 7）。
    if (G.config.targetType === "pool") {
      // 三兽轮巡：第一轮 1 只依次登场；一轮走完固定 3 只同台（每种各一，不读数量设置）
      if (isFfMix()) {
        const M = (G.session && G.session.ffMix) || { round: 0 };
        return M.round > 0 ? FF_MIX_ORDER.length : 1;
      }
      return Math.max(1, Math.min(7, Math.round(Number(G.config.ffCount) || 1)));
    }
    /* 青蛙跳：同屏数量直接跟「猎物数量」设置走（单只 1 / 多只 3，二级页还能 ± 到 5），
       不再按阶段自动 3→4→5；仍受荷叶数封顶（留 1 片空叶供轮换，漂着/正沉的叶不计）。
       必须放在下面的 `preyCount===1 → 0` 之前，否则单只设置下会被判成"不补点"。 */
    if (G.config.targetType === "frog") {
      const want = Math.max(1, Math.min(7, Math.round(Number(G.config.preyCount) || 1)));
      const pads = (G.scene && G.scene.pads) || [];
      const padN = pads.length || 6;
      const floatN = pads.filter(p => (p.sinkState || "float") === "float").length || padN;
      return Math.min(want, Math.max(1, floatN - 1));
    }
    /* 蝌蚪快跑：数量由二级卡页「蝌蚪数量」决定（tadCount 两档：1 单条 / 3 多条）。
       单条 —— 全程固定 1 条（tadpoleTick 不再增减，tadCount 字段恒 1）；
       多条 —— 同屏 1→2→3，阶段决定基线，命中表现好可在上限内多加 1 只。 */
    if (G.config.targetType === "tadpole") {
      if (Number(G.config.tadCount) !== 3) return 1;
      const base = Math.min(3, Math.max(1, G.session.stage || 1));
      return Math.max(base, Math.min(3, G.session.tadCount || 1));
    }
    if (Number(G.config.preyCount) === 1) return 0;
    const base = ({ 1: 3, 2: 5, 3: 7 })[G.session.stage] || 3;
    if (G.config.targetType === "mouse") {
      const holeN = (G.scene && G.scene.holes ? G.scene.holes.length : 8);
      return Math.min(base, Math.max(1, holeN - 1));
    }
    return base;
  };
  G.topUpPreys = () => {
    const target = G.stageTargetCount();
    const isSwarm = G.config.targetType === "mouse" && G.scene && G.scene.mouseBg === "swarm";
    while (target && preys.length < target) {
      if (isSwarm) {
        // 群鼠补鼠：优先取「场上未用」的变体，保持同屏不重样；池空则回绕
        const used = {};
        preys.forEach(p => { if (p.type === "mouse" && p.mouseVar) used[p.mouseVar.key] = 1; });
        let v = swarmVariantPool.find(x => !used[x.key]);
        if (!v) { if (!swarmVariantPool.length) resetSwarmVariantPool(); v = swarmVariantPool.find(x => !used[x.key]) || swarmVariant(); }
        preys.push(new Prey("mouse", v));
      } else if (G.config.targetType === "fish") {
        // 补点时避开已在场品种（限定表 5 种 < 上限 7，池内允许复现；海域 10 种可全程不重样）
        const used = {};
        preys.forEach(p => { if (p.type === "fish" && p.species) used[p.species.key] = 1; });
        const list = (G.fishSpeciesList && G.fishSpeciesList()) || G.FISH_SPECIES;
        const pool = list.filter(s => !used[s.key]);
        preys.push(new Prey("fish", pool.length ? pool[Math.floor(rand(0, pool.length))] : undefined));
      } else {
        preys.push(new Prey(G.config.targetType));
      }
    }
  };
  /* 蝌蚪数量动态调节（方案 v0.2 §5）：每 8s 评估一次——
     命中 ≥4 加 1 只（上限 7，新个体从边缘游入）；命中 ≤1 连续两周期减 1 只（下限 1，淡出移除）。
     自适应辅助生效期间冻结加档（场面先变简单）。 */
  G.tadpoleTick = (dt) => {
    const S = G.session, T = G.TADPOLE || {};
    /* 单条模式：数量恒 1，不做动态增减（tadCount 字段恒 1，stageTargetCount 直接按档返回）。 */
    if (Number(G.config.tadCount) !== 3) { S.tadCount = 1; S.tadEval = 0; S.tadDown = 0; return; }
    const base = Math.min(3, Math.max(1, S.stage || 1));       // 阶段基线：1→2→3
    const max = Math.min(3, T.countMax || 3);
    S.tadEval = (S.tadEval || 0) + dt;
    if (S.tadEval < (T.countEval || 8)) return;
    S.tadEval = 0;
    const hits = S.hits - (S.tadMark || 0);
    S.tadMark = S.hits;
    const cur = Math.max(base, Math.min(max, S.tadCount || base));
    if (hits >= (T.countAdd || 4) && cur < max) {
      S.tadDown = 0;
      if (!(S.adaptiveTier > 0)) { S.tadCount = cur + 1; G.topUpPreys(); }   // 新个体走边缘进场
    } else if (hits <= (T.countDrop || 2) && cur > base) {
      S.tadDown = (S.tadDown || 0) + 1;
      if (S.tadDown >= 2) {
        S.tadDown = 0; S.tadCount = cur - 1;
        const cands = G.preys.filter(p => p.type === "tadpole" && p.despawn == null);
        if (cands.length > S.tadCount) cands[0].despawn = 0.3;
      }
    } else S.tadDown = 0;
  };
};
