/*  ══════════════════════════════════════════════════════
    ICE DRIFT RUNNER  ·  script.js
    Vanilla JS · No libraries · requestAnimationFrame loop
    ══════════════════════════════════════════════════════ */

'use strict';

/* ═══════════════════════  CONSTANTS  ═══════════════════════ */
const C = {
  // Physics
  BASE_SPEED:        2.8,      // minimum forward speed (px/frame @ 60fps)
  MAX_SPEED:         9.0,
  ACCEL:             0.018,    // natural forward acceleration
  STEER_FORCE:       0.22,     // lateral force per frame while key held
  ICE_FRICTION:      0.985,    // normal ice lateral friction
  FAST_FRICTION:     0.996,    // fast ice (less damping)
  SNOW_FRICTION:     0.96,     // snow (more damping)
  TURN_SPEED_DAMP:   0.07,     // higher speed → less lateral control
  TRAIL_LEN:         22,

  // World
  LANE_W:            80,       // width of each tile column (px on canvas)
  COLS:              7,        // number of columns
  TILE_H:            90,       // tile height in world-px
  CHUNK_ROWS:        10,       // rows generated per chunk
  VISIBLE_ROWS:      14,

  // Score
  SCORE_PER_TILE:    3,
  SCORE_PER_SEC:     1,

  // Power-up durations (ms)
  PU_BOOST_DUR:      3000,
  PU_BRAKE_DUR:      4000,
  PU_FLIP_DUR:       2500,
  PU_SLOW_DUR:       3500,
};

/* ═══════════════════  SURFACE TYPES  ═══════════════════════ */
const SURF = {
  ICE:   { id: 0, friction: C.ICE_FRICTION,  color: '#023e8a', glow: 'rgba(0,180,216,0.15)' },
  FAST:  { id: 1, friction: C.FAST_FRICTION, color: '#0077b6', glow: 'rgba(0,255,234,0.22)' },
  SNOW:  { id: 2, friction: C.SNOW_FRICTION, color: '#0a2545', glow: 'rgba(202,240,248,0.08)'},
};

/* ═══════════════════  OBJECT TYPES  ════════════════════════ */
const OBJ = {
  SPIKE:  'spike',
  BLOCK:  'block',
  CRACK:  'crack',
  WIND:   'wind',
  BOOST:  'pu_boost',
  BRAKE:  'pu_brake',
  FLIP:   'pu_flip',
  SLOW:   'pu_slow',
};

/* ═══════════════════════  DOM REFS  ════════════════════════ */
const $ = id => document.getElementById(id);
const screenMenu   = $('screen-menu');
const screenGame   = $('screen-game');
const screenOver   = $('screen-over');
const bgCanvas     = $('bg-canvas');
const gameCanvas   = $('game-canvas');
const scoreVal     = $('score-val');
const speedBar     = $('speed-bar');
const noticeEl     = $('notice');
const finalScore   = $('final-score');
const bestScoreEl  = $('best-score');
const finalDist    = $('final-dist');

/* ══════════════════  MENU BACKGROUND  ═════════════════════ */
(function menuBg() {
  const bc  = bgCanvas;
  const bx  = bc.getContext('2d');
  const pts = [];
  let W, H;
  function resize() {
    W = bc.width  = bc.offsetWidth;
    H = bc.height = bc.offsetHeight;
    pts.length = 0;
    for (let i = 0; i < 80; i++) pts.push({
      x: Math.random() * W, y: Math.random() * H,
      vx: (Math.random() - 0.5) * 0.4,
      vy: Math.random() * 0.5 + 0.2,
      r: Math.random() * 2 + 0.5,
      a: Math.random(),
    });
  }
  resize();
  window.addEventListener('resize', resize);

  function frame() {
    bx.clearRect(0, 0, W, H);
    // deep gradient bg
    const g = bx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#010b1f');
    g.addColorStop(1, '#03045e');
    bx.fillStyle = g; bx.fillRect(0, 0, W, H);

    // drifting snowflakes
    for (const p of pts) {
      p.x += p.vx; p.y += p.vy;
      if (p.y > H) { p.y = -4; p.x = Math.random() * W; }
      bx.beginPath();
      bx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      bx.fillStyle = `rgba(144,224,239,${p.a * 0.6})`;
      bx.fill();
    }

    // scanline feel
    for (let y = 0; y < H; y += 4) {
      bx.fillStyle = 'rgba(0,0,0,0.04)';
      bx.fillRect(0, y, W, 1);
    }
    requestAnimationFrame(frame);
  }
  frame();
})();

/* ════════════════════════  AUDIO  ══════════════════════════ */
const Audio = (() => {
  const ctx = window.AudioContext ? new AudioContext() : null;
  let bgGain, slideGain, crackGain;
  let bgOsc1, bgOsc2, slideOsc;
  let started = false;

  function makeGain(v) {
    const g = ctx.createGain();
    g.gain.value = v;
    g.connect(ctx.destination);
    return g;
  }

  function start() {
    if (!ctx || started) return;
    started = true;
    ctx.resume();

    // ── Background ambient wind drone ──
    bgGain   = makeGain(0.08);
    bgOsc1   = ctx.createOscillator();
    bgOsc1.type = 'sawtooth'; bgOsc1.frequency.value = 55;
    bgOsc1.connect(bgGain); bgOsc1.start();

    bgOsc2   = ctx.createOscillator();
    bgOsc2.type = 'sine'; bgOsc2.frequency.value = 82;
    bgOsc2.connect(bgGain); bgOsc2.start();

    // subtle LFO on bg
    const lfo = ctx.createOscillator();
    const lfoG = ctx.createGain();
    lfo.frequency.value = 0.12; lfoG.gain.value = 8;
    lfo.connect(lfoG); lfoG.connect(bgOsc1.frequency); lfo.start();

    // ── Slide hiss ──
    slideGain = makeGain(0);
    const bufLen = ctx.sampleRate * 0.5;
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const d   = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass'; hpf.frequency.value = 3000;
    src.connect(hpf); hpf.connect(slideGain);
    src.start();

    // ── Crack ──
    crackGain = makeGain(0);
  }

  function setSlide(v) {
    if (!ctx || !slideGain) return;
    slideGain.gain.setTargetAtTime(Math.min(v, 0.15), ctx.currentTime, 0.1);
  }

  function playCrack() {
    if (!ctx) return;
    const g = ctx.createGain();
    g.gain.value = 0.4;
    g.connect(ctx.destination);
    const osc = ctx.createOscillator();
    osc.type = 'square'; osc.frequency.value = 200;
    osc.connect(g); osc.start();
    osc.frequency.exponentialRampToValueAtTime(40, ctx.currentTime + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
    osc.stop(ctx.currentTime + 0.16);
  }

  function playPowerup() {
    if (!ctx) return;
    const freqs = [440, 550, 660, 880];
    freqs.forEach((f, i) => {
      const g = ctx.createGain();
      g.gain.value = 0.12;
      g.connect(ctx.destination);
      const o = ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = f;
      o.connect(g);
      o.start(ctx.currentTime + i * 0.07);
      g.gain.setTargetAtTime(0, ctx.currentTime + i * 0.07 + 0.08, 0.05);
      o.stop(ctx.currentTime + i * 0.07 + 0.18);
    });
  }

  function playBang() {
    if (!ctx) return;
    const g = ctx.createGain();
    g.gain.value = 0.35;
    g.connect(ctx.destination);
    const o = ctx.createOscillator();
    o.type = 'sawtooth'; o.frequency.value = 100;
    o.connect(g); o.start();
    o.frequency.exponentialRampToValueAtTime(20, ctx.currentTime + 0.3);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    o.stop(ctx.currentTime + 0.36);
  }

  return { start, setSlide, playCrack, playPowerup, playBang };
})();

/* ═════════════════════════  GAME  ══════════════════════════ */
const Game = (() => {

  /* ── canvas / ctx ── */
  const cv  = gameCanvas;
  let   ctx, W, H, DPR;

  /* ── state ── */
  let running  = false;
  let raf      = null;
  let lastTime = 0;
  let slowMult = 1;      // 1 = normal, 0.3 = slow-motion

  /* ── world ── */
  let worldY   = 0;      // how many world-px we've scrolled
  let chunks   = [];     // array of chunk objects
  let nextChunkY = 0;    // world-y of top of next chunk to generate
  let chunkSeed = 0;

  /* ── player ── */
  const P = {
    x: 0, y: 0,          // canvas-space position
    vx: 0, vy: 0,        // velocity (canvas-px per frame @ 60fps)
    trail: [],
    angle: 0,            // visual lean angle
    alive: true,
  };

  /* ── particles ── */
  let particles = [];

  /* ── powerups active ── */
  const PU = { boost: 0, brake: 0, flip: 0, slow: 0 };

  /* ── score ── */
  let score = 0, bestScore = 0, distance = 0;

  /* ── input ── */
  const keys = { left: false, right: false };
  let touchStartX = null;
  let touchActive = false;
  let touchDir    = 0;   // -1, 0, +1

  /* ── notice timer ── */
  let noticeTimer = 0;

  /* ══════════════  RESIZE  ══════════════ */
  function resize() {
    DPR = window.devicePixelRatio || 1;
    W   = cv.clientWidth;
    H   = cv.clientHeight;
    cv.width  = W * DPR;
    cv.height = H * DPR;
    ctx = cv.getContext('2d');
    ctx.scale(DPR, DPR);
    P.x = W / 2;
    P.y = H * 0.65;
  }

  /* ══════════════  PRNG  ══════════════ */
  function seededRand(seed) {
    // simple Mulberry32
    return function() {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* ══════════════  WORLD GENERATION  ══════════════ */
  function genChunk(worldTopY) {
    const rng   = seededRand(chunkSeed++);
    const rows  = [];
    const diffFactor = Math.min(worldY / 2000, 1); // 0→1 over 2000px

    for (let r = 0; r < C.CHUNK_ROWS; r++) {
      const rowY   = worldTopY + r * C.TILE_H;
      const tiles  = [];
      const objects = [];

      // surface pattern
      for (let c = 0; c < C.COLS; c++) {
        const rv = rng();
        let surf;
        if (rv < 0.12) surf = SURF.FAST;
        else if (rv < 0.28) surf = SURF.SNOW;
        else surf = SURF.ICE;
        tiles.push(surf);
      }

      // place objects (avoid row 0 of first chunk = spawn safe zone)
      const isSpawnRow = (worldTopY === 0 && r < 3);
      if (!isSpawnRow) {
        const objChance = 0.18 + diffFactor * 0.22;
        if (rng() < objChance) {
          const col  = Math.floor(rng() * C.COLS);
          const objX = col * C.LANE_W + C.LANE_W / 2;
          const objY = rowY + C.TILE_H / 2;
          const type = pickObjType(rng, diffFactor);
          const obj  = { type, x: objX, y: objY, col, alive: true, t: 0 };
          if (type === OBJ.BLOCK) {
            obj.vx = (rng() < 0.5 ? 1 : -1) * (1 + rng() * 2);
            obj.vy = 0;
          }
          if (type === OBJ.WIND) {
            obj.dir  = rng() < 0.5 ? -1 : 1;
            obj.str  = 0.8 + rng() * 0.8;
          }
          objects.push(obj);
        }
      }
      rows.push({ worldY: rowY, tiles, objects });
    }
    return { worldTopY, rows };
  }

  function pickObjType(rng, diff) {
    const r = rng();
    // power-ups ~20%, obstacles ~80%
    if (r < 0.05) return OBJ.BOOST;
    if (r < 0.09) return OBJ.BRAKE;
    if (r < 0.12) return OBJ.FLIP;
    if (r < 0.15) return OBJ.SLOW;
    // obstacles weighted by difficulty
    if (r < 0.15 + 0.3 * (1 - diff)) return OBJ.SPIKE;
    if (r < 0.55) return OBJ.CRACK;
    if (r < 0.75) return OBJ.WIND;
    return OBJ.BLOCK;
  }

  function ensureChunks() {
    // we need chunks covering worldY .. worldY + H + extra
    const need = worldY + H + C.TILE_H * 4;
    while (nextChunkY < need) {
      chunks.push(genChunk(nextChunkY));
      nextChunkY += C.CHUNK_ROWS * C.TILE_H;
    }
    // discard old chunks far above viewport
    const purge = worldY - C.TILE_H * 4;
    chunks = chunks.filter(ch => ch.worldTopY + C.CHUNK_ROWS * C.TILE_H > purge);
  }

  /* ══════════════  INIT / RESET  ══════════════ */
  function init() {
    worldY    = 0;
    chunks    = [];
    nextChunkY = 0;
    chunkSeed = Date.now() & 0xffff;
    score     = 0;
    distance  = 0;
    particles = [];
    P.x       = W / 2;
    P.y       = H * 0.65;
    P.vx      = 0;
    P.vy      = -C.BASE_SPEED;  // moving "up" the canvas = forward
    P.trail   = [];
    P.angle   = 0;
    P.alive   = true;
    PU.boost  = PU.brake = PU.flip = PU.slow = 0;
    slowMult  = 1;
    updatePUHUD();
    ensureChunks();
  }

  /* ══════════════  CANVAS-WORLD TRANSFORMS  ══════════════ */
  // world-Y → canvas-Y
  function toCanvasY(wy) { return wy - worldY; }

  /* ══════════════  PHYSICS UPDATE  ══════════════ */
  function updatePhysics(dt) {
    const sm     = slowMult;
    const hasBrk = PU.brake > 0;
    const hasBst = PU.boost > 0;
    const hasFlp = PU.flip  > 0;

    // surface friction at player's position
    const surf   = getSurfaceAt(P.x, worldY + P.y);
    let friction  = surf ? surf.friction : C.ICE_FRICTION;
    if (hasBrk) friction = 0.93;
    if (hasBst) friction = Math.min(friction + 0.01, 0.999);

    // steer input
    let steerX = 0;
    if (keys.left  || touchDir === -1) steerX = -1;
    if (keys.right || touchDir ===  1) steerX =  1;
    if (hasFlp) steerX = -steerX;

    const speed = Math.sqrt(P.vx * P.vx + P.vy * P.vy);
    const speedFactor = 1 - Math.min((speed - C.BASE_SPEED) / (C.MAX_SPEED - C.BASE_SPEED), 1) * C.TURN_SPEED_DAMP;
    const steerAmt = C.STEER_FORCE * speedFactor * sm;

    P.vx += steerX * steerAmt;

    // friction
    P.vx *= friction;

    // forward speed (vy is negative = upward)
    const targetFwdSpeed = hasBst ? C.MAX_SPEED : C.BASE_SPEED;
    const fwdSpeed       = -P.vy;  // positive value
    if (fwdSpeed < targetFwdSpeed) {
      P.vy -= C.ACCEL * sm;
    }
    // cap max
    if (-P.vy > C.MAX_SPEED) P.vy = -C.MAX_SPEED;

    // clamp minimum (never truly stop)
    if (-P.vy < C.BASE_SPEED * 0.5) P.vy = -C.BASE_SPEED * 0.5;

    // move player
    P.x += P.vx * sm;
    P.y += P.vy * sm;

    // wall bounce / clamp
    const totalW = C.COLS * C.LANE_W;
    const leftBound  = (W - totalW) / 2;
    const rightBound = leftBound + totalW;
    if (P.x < leftBound + 10) {
      P.x = leftBound + 10; P.vx = Math.abs(P.vx) * 0.6;
    }
    if (P.x > rightBound - 10) {
      P.x = rightBound - 10; P.vx = -Math.abs(P.vx) * 0.6;
    }

    // scroll world when player advances (keep player near 65% of screen)
    const targetY = H * 0.65;
    if (P.y < targetY) {
      const scroll = targetY - P.y;
      worldY += scroll;
      P.y     = targetY;
      distance += scroll;
    }

    // visual angle from lateral velocity
    P.angle = P.vx * 0.06;

    // trail
    P.trail.push({ x: P.x, y: P.y, vx: P.vx });
    if (P.trail.length > C.TRAIL_LEN) P.trail.shift();

    // frost particles when turning hard
    if (Math.abs(P.vx) > 1.5 && Math.random() < 0.4) {
      spawnFrost(P.x, P.y, -P.vx * 0.6);
    }

    // slide audio
    const slideVol = Math.abs(P.vx) / 4 + (-P.vy) / C.MAX_SPEED * 0.08;
    Audio.setSlide(slideVol);
  }

  /* ══════════════  SURFACE QUERY  ══════════════ */
  function getSurfaceAt(cx, wy) {
    const totalW   = C.COLS * C.LANE_W;
    const leftBound = (W - totalW) / 2;
    const col = Math.floor((cx - leftBound) / C.LANE_W);
    if (col < 0 || col >= C.COLS) return SURF.ICE;
    for (const chunk of chunks) {
      for (const row of chunk.rows) {
        if (wy >= row.worldY && wy < row.worldY + C.TILE_H) {
          return row.tiles[col] || SURF.ICE;
        }
      }
    }
    return SURF.ICE;
  }

  /* ══════════════  COLLISION  ══════════════ */
  function checkCollisions() {
    const pWY  = worldY + P.y; // player world-Y
    const pR   = 14;           // player radius

    for (const chunk of chunks) {
      for (const row of chunk.rows) {
        // only check rows near player
        if (Math.abs(row.worldY + C.TILE_H / 2 - pWY) > C.TILE_H * 1.5) continue;

        for (const obj of row.objects) {
          if (!obj.alive) continue;
          const dx = P.x - obj.x;
          const dy = pWY - obj.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const hitR = getHitRadius(obj.type);
          if (dist > pR + hitR) continue;

          handleHit(obj, dx, dy, dist);
        }
      }
    }
  }

  function getHitRadius(type) {
    if (type === OBJ.SPIKE) return 12;
    if (type === OBJ.BLOCK) return 16;
    if (type === OBJ.CRACK) return 20;
    if (type === OBJ.WIND)  return 30;
    return 18; // powerups
  }

  function handleHit(obj, dx, dy, dist) {
    obj.alive = false;

    switch (obj.type) {
      case OBJ.SPIKE:
        P.vx *= 0.4; P.vy *= 0.7;
        showNotice('⚠ SPIKE!');
        Audio.playCrack();
        spawnImpact(obj.x, toCanvasY(obj.y), '#ff4060', 14);
        score = Math.max(0, score - 50);
        break;

      case OBJ.BLOCK:
        // elastic-ish bounce
        P.vx = -dx / dist * 3 + P.vx * 0.3;
        P.vy = -dy / dist * 2 + P.vy * 0.5;
        showNotice('💥 BLOCK!');
        Audio.playBang();
        spawnImpact(obj.x, toCanvasY(obj.y), '#00b4d8', 12);
        break;

      case OBJ.CRACK:
        showNotice('❄ CRACKED!');
        Audio.playCrack();
        obj.cracking = true;
        obj.alive    = true;  // keep alive to show cracking animation
        setTimeout(() => { obj.alive = false; }, 500);
        // slight slowdown
        P.vy *= 0.88;
        spawnImpact(obj.x, toCanvasY(obj.y), '#caf0f8', 10);
        break;

      case OBJ.WIND:
        P.vx += obj.dir * obj.str * (PU.brake ? 0.3 : 1);
        showNotice(obj.dir < 0 ? '💨 WIND ←' : '💨 WIND →');
        spawnImpact(obj.x, toCanvasY(obj.y), '#90e0ef', 8);
        break;

      // ── Power-ups ──
      case OBJ.BOOST:
        PU.boost = C.PU_BOOST_DUR;
        showNotice('⚡ SPEED BOOST!');
        Audio.playPowerup();
        spawnImpact(obj.x, toCanvasY(obj.y), '#ffd60a', 16);
        score += 100;
        break;

      case OBJ.BRAKE:
        PU.brake = C.PU_BRAKE_DUR;
        showNotice('🧊 ICE BRAKE!');
        Audio.playPowerup();
        spawnImpact(obj.x, toCanvasY(obj.y), '#00e5ff', 16);
        score += 100;
        break;

      case OBJ.FLIP:
        PU.flip = C.PU_FLIP_DUR;
        showNotice('↩ DRIFT FLIP!');
        Audio.playPowerup();
        spawnImpact(obj.x, toCanvasY(obj.y), '#f72585', 16);
        score += 100;
        break;

      case OBJ.SLOW:
        PU.slow = C.PU_SLOW_DUR;
        showNotice('⏳ SLOW-MO!');
        Audio.playPowerup();
        spawnImpact(obj.x, toCanvasY(obj.y), '#7b2fff', 16);
        score += 100;
        break;
    }
  }

  /* ══════════════  POWERUP TIMERS  ══════════════ */
  function updatePowerups(dt) {
    const ms = dt * 1000;
    if (PU.boost > 0) { PU.boost = Math.max(0, PU.boost - ms); }
    if (PU.brake > 0) { PU.brake = Math.max(0, PU.brake - ms); }
    if (PU.flip  > 0) { PU.flip  = Math.max(0, PU.flip  - ms); }
    if (PU.slow  > 0) { PU.slow  = Math.max(0, PU.slow  - ms); }

    slowMult = PU.slow > 0 ? 0.32 : 1;
    updatePUHUD();
  }

  function updatePUHUD() {
    const slots = [
      { el: $('pu-boost'), val: PU.boost, max: C.PU_BOOST_DUR, fill: $('pu-boost-fill') },
      { el: $('pu-brake'), val: PU.brake, max: C.PU_BRAKE_DUR, fill: $('pu-brake-fill') },
      { el: $('pu-flip'),  val: PU.flip,  max: C.PU_FLIP_DUR,  fill: $('pu-flip-fill')  },
      { el: $('pu-slow'),  val: PU.slow,  max: C.PU_SLOW_DUR,  fill: $('pu-slow-fill')  },
    ];
    for (const s of slots) {
      const active = s.val > 0;
      s.el.classList.toggle('active', active);
      s.fill.style.width = active ? (s.val / s.max * 100) + '%' : '0%';
    }
  }

  /* ══════════════  MOVING OBJECTS  ══════════════ */
  function updateObjects(dt) {
    const sm = slowMult;
    for (const chunk of chunks) {
      for (const row of chunk.rows) {
        for (const obj of row.objects) {
          if (!obj.alive) continue;
          if (obj.type === OBJ.BLOCK) {
            obj.x += obj.vx * sm;
            const totalW    = C.COLS * C.LANE_W;
            const leftBound = (W - totalW) / 2;
            if (obj.x < leftBound + 14 || obj.x > leftBound + totalW - 14) {
              obj.vx *= -1;
            }
          }
          obj.t += dt;
        }
      }
    }
  }

  /* ══════════════  PARTICLES  ══════════════ */
  function spawnFrost(x, y, baseVx) {
    for (let i = 0; i < 3; i++) {
      particles.push({
        x, y,
        vx: baseVx + (Math.random() - 0.5) * 2,
        vy: (Math.random() - 0.5) * 1.5,
        life: 1, decay: 0.05 + Math.random() * 0.05,
        r: 2 + Math.random() * 3,
        color: `hsl(${190 + Math.random() * 30},100%,${75 + Math.random() * 20}%)`,
        type: 'frost',
      });
    }
  }

  function spawnImpact(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1 + Math.random() * 4;
      particles.push({
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 1, decay: 0.04 + Math.random() * 0.06,
        r: 2 + Math.random() * 4,
        color,
        type: 'impact',
      });
    }
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x    += p.vx * slowMult;
      p.y    += p.vy * slowMult;
      p.life -= p.decay;
      p.vx   *= 0.92;
      p.vy   *= 0.92;
      if (p.life <= 0) particles.splice(i, 1);
    }
  }

  /* ══════════════  SCORE  ══════════════ */
  function updateScore(dt) {
    score += C.SCORE_PER_SEC * dt * 60 * slowMult;
    scoreVal.textContent = Math.floor(score);

    const spd = Math.sqrt(P.vx * P.vx + P.vy * P.vy);
    const pct  = Math.min((spd - C.BASE_SPEED) / (C.MAX_SPEED - C.BASE_SPEED), 1);
    speedBar.style.width = (20 + pct * 80) + '%';
    const r = Math.round(pct * 255);
    const g = Math.round((1 - pct) * 200 + 55);
    speedBar.style.background = `linear-gradient(90deg, #00b4d8, rgb(${r},${g},50))`;
  }

  /* ══════════════  NOTICE  ══════════════ */
  function showNotice(msg) {
    noticeEl.textContent = msg;
    noticeEl.classList.add('show');
    noticeTimer = 1400;
  }

  function updateNotice(dt) {
    if (noticeTimer > 0) {
      noticeTimer -= dt * 1000;
      if (noticeTimer <= 0) noticeEl.classList.remove('show');
    }
  }

  /* ══════════════════════  DRAW  ══════════════════════ */
  function draw() {
    ctx.clearRect(0, 0, W, H);

    // sky / deep background
    const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
    skyGrad.addColorStop(0, '#010b1f');
    skyGrad.addColorStop(1, '#03045e');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, H);

    drawTiles();
    drawObjects();
    drawTrail();
    drawPlayer();
    drawParticles();
  }

  /* ── TILES ── */
  function drawTiles() {
    const totalW    = C.COLS * C.LANE_W;
    const leftBound = (W - totalW) / 2;

    for (const chunk of chunks) {
      for (const row of chunk.rows) {
        const cy = toCanvasY(row.worldY);
        if (cy > H + C.TILE_H || cy < -C.TILE_H * 2) continue;

        for (let c = 0; c < C.COLS; c++) {
          const surf = row.tiles[c];
          const tx   = leftBound + c * C.LANE_W;

          // base fill
          ctx.fillStyle = surf.color;
          ctx.fillRect(tx, cy, C.LANE_W, C.TILE_H);

          // surface glow overlay
          ctx.fillStyle = surf.glow;
          ctx.fillRect(tx, cy, C.LANE_W, C.TILE_H);

          // tile border
          ctx.strokeStyle = 'rgba(0,180,216,0.12)';
          ctx.lineWidth = 1;
          ctx.strokeRect(tx + 0.5, cy + 0.5, C.LANE_W - 1, C.TILE_H - 1);

          // surface detail lines (ice cracks pattern)
          if (surf === SURF.ICE || surf === SURF.FAST) {
            ctx.strokeStyle = surf === SURF.FAST
              ? 'rgba(0,255,234,0.08)'
              : 'rgba(0,229,255,0.05)';
            ctx.lineWidth = 0.5;
            ctx.beginPath();
            // deterministic from tile position
            const seed = (c * 7 + Math.floor(row.worldY / C.TILE_H) * 13) % 17;
            const x1 = tx + (seed * 23 % C.LANE_W);
            const y1 = cy + (seed * 11 % C.TILE_H);
            ctx.moveTo(x1, y1);
            ctx.lineTo(x1 + (seed % 3 - 1) * 18, y1 + (seed % 5) * 12);
            ctx.stroke();
          }
          if (surf === SURF.SNOW) {
            // snow dots
            ctx.fillStyle = 'rgba(202,240,248,0.06)';
            for (let i = 0; i < 6; i++) {
              const sdx = (c * 31 + i * 7 + Math.floor(row.worldY / C.TILE_H) * 11) % C.LANE_W;
              const sdy = (i * 13 + Math.floor(row.worldY / C.TILE_H) * 7) % C.TILE_H;
              ctx.beginPath();
              ctx.arc(tx + sdx, cy + sdy, 1.5, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
    }
  }

  /* ── OBJECTS ── */
  function drawObjects() {
    const t = performance.now() / 1000;

    for (const chunk of chunks) {
      for (const row of chunk.rows) {
        for (const obj of row.objects) {
          if (!obj.alive && obj.type !== OBJ.CRACK) continue;
          const cy = toCanvasY(obj.y);
          if (cy < -40 || cy > H + 40) continue;
          drawObj(obj, cy, t);
        }
      }
    }
  }

  function drawObj(obj, cy, t) {
    ctx.save();
    ctx.translate(obj.x, cy);

    switch (obj.type) {

      case OBJ.SPIKE:
        ctx.shadowColor = '#ff4060'; ctx.shadowBlur = 14;
        ctx.fillStyle   = '#ff4060';
        ctx.beginPath();
        ctx.moveTo(0, -16);
        ctx.lineTo(6,  8);
        ctx.lineTo(-6, 8);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ff8fa3';
        ctx.beginPath();
        ctx.moveTo(0, -16); ctx.lineTo(2, 0); ctx.lineTo(-2, 0);
        ctx.closePath(); ctx.fill();
        break;

      case OBJ.BLOCK:
        ctx.shadowColor = '#00b4d8'; ctx.shadowBlur = 16;
        ctx.strokeStyle = '#00e5ff'; ctx.lineWidth = 2;
        ctx.fillStyle   = 'rgba(0,70,120,0.7)';
        const s = 16 + Math.sin(t * 3 + obj.x) * 2;
        ctx.fillRect(-s, -s, s * 2, s * 2);
        ctx.strokeRect(-s, -s, s * 2, s * 2);
        // inner cross
        ctx.strokeStyle = 'rgba(0,229,255,0.4)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(-s + 4, 0); ctx.lineTo(s - 4, 0); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, -s + 4); ctx.lineTo(0, s - 4); ctx.stroke();
        break;

      case OBJ.CRACK:
        ctx.globalAlpha = obj.alive ? 1 : (obj.cracking ? 0.5 : 0);
        ctx.shadowColor = '#caf0f8'; ctx.shadowBlur = 8;
        ctx.strokeStyle = '#caf0f8'; ctx.lineWidth = 1.5;
        // star crack pattern
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * 18, Math.sin(a) * 18);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(202,240,248,0.15)';
        ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill();
        break;

      case OBJ.WIND:
        ctx.globalAlpha = 0.6 + Math.sin(t * 4) * 0.2;
        ctx.shadowColor = '#90e0ef'; ctx.shadowBlur = 12;
        ctx.fillStyle   = '#90e0ef';
        ctx.font        = '22px serif';
        ctx.textAlign   = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(obj.dir < 0 ? '←' : '→', 0, 0);
        // ripple
        ctx.strokeStyle = 'rgba(144,224,239,0.3)';
        ctx.lineWidth   = 1;
        const rr = (t % 1) * 30;
        ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke();
        break;

      // ── POWER-UPS ──
      case OBJ.BOOST:
        drawPowerup(ctx, t, '⚡', '#ffd60a', obj.x, cy);
        break;
      case OBJ.BRAKE:
        drawPowerup(ctx, t, '🧊', '#00e5ff', obj.x, cy);
        break;
      case OBJ.FLIP:
        drawPowerup(ctx, t, '↩', '#f72585', obj.x, cy);
        break;
      case OBJ.SLOW:
        drawPowerup(ctx, t, '⏳', '#7b2fff', obj.x, cy);
        break;
    }

    ctx.restore();
  }

  function drawPowerup(ctx, t, icon, color, _x, _y) {
    // already translated to 0,0
    const pulse = Math.sin(t * 3) * 0.12;
    ctx.shadowColor = color; ctx.shadowBlur = 20;
    ctx.strokeStyle = color; ctx.lineWidth = 2;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(0, 0, 14 + pulse * 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font        = '20px serif';
    ctx.textAlign   = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(icon, 0, 1);
  }

  /* ── TRAIL ── */
  function drawTrail() {
    if (P.trail.length < 2) return;
    for (let i = 1; i < P.trail.length; i++) {
      const prev = P.trail[i - 1];
      const curr = P.trail[i];
      const alpha = (i / P.trail.length) * 0.55;
      const width = (i / P.trail.length) * 8;
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(curr.x, curr.y);
      ctx.strokeStyle = `rgba(0,229,255,${alpha})`;
      ctx.lineWidth   = width;
      ctx.lineCap     = 'round';
      ctx.shadowColor = '#00e5ff';
      ctx.shadowBlur  = 8;
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  }

  /* ── PLAYER ── */
  function drawPlayer() {
    ctx.save();
    ctx.translate(P.x, P.y);
    ctx.rotate(P.angle);

    // outer glow ring
    const spd    = Math.sqrt(P.vx * P.vx + P.vy * P.vy);
    const glow   = 10 + spd * 3;
    const grad   = ctx.createRadialGradient(0, 0, 4, 0, 0, glow + 8);
    grad.addColorStop(0,   'rgba(0,255,234,0.8)');
    grad.addColorStop(0.5, 'rgba(0,229,255,0.3)');
    grad.addColorStop(1,   'rgba(0,100,180,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, glow + 8, 0, Math.PI * 2);
    ctx.fill();

    // body (skater silhouette — simple rounded diamond)
    ctx.shadowColor = '#00ffea'; ctx.shadowBlur = 22;
    ctx.fillStyle   = '#00e5ff';
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.bezierCurveTo( 8, -8,  8,  8, 0, 14);
    ctx.bezierCurveTo(-8,  8, -8, -8, 0, -14);
    ctx.closePath(); ctx.fill();

    // core white highlight
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(0, -3, 5, 0, Math.PI * 2); ctx.fill();

    // blade line
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-7, 10); ctx.lineTo(7, 10); ctx.stroke();

    ctx.restore();
  }

  /* ── PARTICLES ── */
  function drawParticles() {
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = p.life * (p.type === 'frost' ? 0.7 : 0.9);
      ctx.shadowColor = p.color; ctx.shadowBlur = 8;
      ctx.fillStyle   = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /* ══════════════════════  GAME LOOP  ══════════════════════ */
  function loop(ts) {
    if (!running) return;
    const rawDt = Math.min((ts - lastTime) / 1000, 0.05);
    lastTime    = ts;

    ensureChunks();
    updatePhysics(rawDt);
    updateObjects(rawDt);
    updatePowerups(rawDt);
    checkCollisions();
    updateParticles(rawDt);
    updateScore(rawDt);
    updateNotice(rawDt);
    draw();

    raf = requestAnimationFrame(loop);
  }

  /* ══════════════  PUBLIC API  ══════════════ */
  function start() {
    resize();
    init();
    Audio.start();
    running  = true;
    lastTime = performance.now();
    raf      = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    if (raf) { cancelAnimationFrame(raf); raf = null; }
  }

  function getStats() {
    return {
      score: Math.floor(score),
      dist:  Math.floor(distance / 10),
    };
  }

  function setBest(b) { bestScore = b; }

  return { start, stop, getStats, setBest, keys, setTouchDir: d => { touchDir = d; } };

})(); // end Game IIFE

/* ═══════════════════  INPUT HANDLERS  ══════════════════════ */
// Keyboard
document.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft'  || e.key === 'a' || e.key === 'A') Game.keys.left  = true;
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') Game.keys.right = true;
});
document.addEventListener('keyup', e => {
  if (e.key === 'ArrowLeft'  || e.key === 'a' || e.key === 'A') Game.keys.left  = false;
  if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') Game.keys.right = false;
});

// Touch / swipe
let tStartX = 0;
gameCanvas.addEventListener('touchstart', e => {
  tStartX = e.touches[0].clientX;
}, { passive: true });

gameCanvas.addEventListener('touchmove', e => {
  const dx = e.touches[0].clientX - tStartX;
  if (Math.abs(dx) > 12) {
    Game.setTouchDir(dx < 0 ? -1 : 1);
  }
}, { passive: true });

gameCanvas.addEventListener('touchend', () => {
  Game.setTouchDir(0);
  tStartX = 0;
}, { passive: true });

/* ═══════════════════  SCREEN TRANSITIONS  ══════════════════ */
function showScreen(el) {
  [screenMenu, screenGame, screenOver].forEach(s => s.classList.remove('active'));
  el.classList.add('active');
}

function startGame() {
  showScreen(screenGame);
  Game.start();
}

function endGame() {
  Game.stop();
  const { score, dist } = Game.getStats();
  let best = parseInt(localStorage.getItem('idr_best') || '0', 10);
  if (score > best) {
    best = score;
    localStorage.setItem('idr_best', best);
  }
  finalScore.textContent  = score;
  bestScoreEl.textContent = best;
  finalDist.textContent   = dist + 'm';
  showScreen(screenOver);
}

/* ── buttons ── */
$('btn-start').addEventListener('click', startGame);
$('btn-restart').addEventListener('click', startGame);
$('btn-menu').addEventListener('click', () => {
  Game.stop();
  showScreen(screenMenu);
});

/* ── resize ── */
window.addEventListener('resize', () => {
  if (screenGame.classList.contains('active')) {
    const cv = document.getElementById('game-canvas');
    const DPR = window.devicePixelRatio || 1;
    cv.width  = cv.clientWidth  * DPR;
    cv.height = cv.clientHeight * DPR;
  }
});

/* ════════════════════  DEATH DETECTION  ════════════════════ */
// Patch Game loop to detect player going off-screen (fell behind)
// We do this by monkey-patching via a periodic check
setInterval(() => {
  if (!screenGame.classList.contains('active')) return;
  // If player somehow gets much below the target — they've stalled/crashed
  // In this implementation the player can't really "die" from forward motion
  // but we trigger game over via spike damage accumulation or a fall-off
  // (For a richer experience we track HP below)
}, 200);

/* ═══════════════  HEALTH / DEATH SYSTEM PATCH  ═════════════ */
// We inject a lightweight HP overlay on top of the Game module's draw
// by extending the collision handler logic with a global HP tracker.

(function patchHP() {
  let hp = 100;
  let hpBar = null;

  // Create HP bar in HUD
  const hud = $('hud');
  const hpWrap = document.createElement('div');
  hpWrap.id = 'hud-hp';
  hpWrap.innerHTML = `
    <div class="hud-label">HP</div>
    <div id="hp-bar-wrap" style="width:80px;height:8px;background:rgba(255,0,60,0.15);border:1px solid rgba(255,64,96,0.3);border-radius:2px;overflow:hidden;">
      <div id="hp-fill" style="height:100%;width:100%;background:linear-gradient(90deg,#ff4060,#ff8fa3);box-shadow:0 0 8px #ff4060;border-radius:2px;transition:width .15s linear;"></div>
    </div>`;
  hpWrap.style.cssText = 'flex:0 0 auto;';
  hud.insertBefore(hpWrap, hud.children[1]);
  hpBar = $('hp-fill');

  // Intercept collisions by wrapping the Game's internal loop via a shared flag
  // Since everything is in closures we use a message-passing approach via CustomEvent
  window.addEventListener('idr_damage', e => {
    hp = Math.max(0, hp - (e.detail || 20));
    hpBar.style.width = hp + '%';
    hpBar.style.background = hp > 50
      ? 'linear-gradient(90deg,#00e5ff,#00ffea)'
      : hp > 25
        ? 'linear-gradient(90deg,#ffd60a,#ffaa00)'
        : 'linear-gradient(90deg,#ff4060,#ff8fa3)';

    if (hp <= 0 && screenGame.classList.contains('active')) {
      setTimeout(endGame, 400);
    }
  });

  window.addEventListener('idr_heal', e => {
    hp = Math.min(100, hp + (e.detail || 20));
    hpBar.style.width = hp + '%';
  });

  window.addEventListener('idr_reset_hp', () => {
    hp = 100;
    hpBar.style.width = '100%';
    hpBar.style.background = 'linear-gradient(90deg,#00e5ff,#00ffea)';
  });
})();

/* ═════  BRIDGE: fire damage events from collision handlers  ═════ */
// We patch the Game object's collision side-effects by overriding
// the audio calls as proxies (since the JS is all in same scope):
const _origBang  = Audio.playBang.bind(Audio);
const _origCrack = Audio.playCrack.bind(Audio);
const _origPU    = Audio.playPowerup.bind(Audio);

Audio.playBang = function() {
  _origBang();
  window.dispatchEvent(new CustomEvent('idr_damage', { detail: 15 }));
};
Audio.playCrack = function() {
  _origCrack();
  window.dispatchEvent(new CustomEvent('idr_damage', { detail: 10 }));
};
Audio.playPowerup = function() {
  _origPU();
  window.dispatchEvent(new CustomEvent('idr_heal', { detail: 15 }));
};

// Reset HP on game start
const _origStart = Game.start.bind(Game);
Game.start = function() {
  window.dispatchEvent(new CustomEvent('idr_reset_hp'));
  _origStart();
};
