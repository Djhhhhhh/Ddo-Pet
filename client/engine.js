'use strict';

(function () {
  var canvas = document.getElementById('stage');
  var ctx = canvas.getContext('2d', { alpha: false });

  // Logical exact 2:1 coordinate system matching Huawei Mate 10 Pro (2160x1080)
  var W = 600;
  var H = 300;
  var PAD = 16;
  var FLOOR_Y = H - 18;
  var LEFT_WALL = 18;
  var RIGHT_WALL = W - 18;
  var SHELF_Y = 152;
  var WAVE_Y = 232;
  var CORE_X = 162;
  var CORE_Y = 150;
  var RING_R = 90;
  var GRAVITY = 0.23;

  // Performance tuning for 2017 Kirin 970 GPU:
  // Cap backing DPR at 1.5 (900x450 native buffer -> razor sharp, 4x less GPU fill vs 3x)
  var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Pre-rendered static offscreen background substrate (eliminates 300+ fillRects/frame)
  var bgCanvas = document.createElement('canvas');
  bgCanvas.width = canvas.width;
  bgCanvas.height = canvas.height;
  var bgCtx = bgCanvas.getContext('2d', { alpha: false });
  bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

  function bakeBackground() {
    bgCtx.fillStyle = '#04060A';
    bgCtx.fillRect(0, 0, W, H);
    bgCtx.fillStyle = 'rgba(204, 226, 238, 0.055)';
    for (var gx = 28; gx < W - 20; gx += 22) {
      for (var gy = 28; gy < H - 20; gy += 22) {
        bgCtx.fillRect(gx, gy, 1, 1);
      }
    }
    bgCtx.strokeStyle = 'rgba(204, 226, 238, 0.13)';
    bgCtx.lineWidth = 0.8;
    bgCtx.strokeRect(PAD, PAD, W - PAD * 2, H - PAD * 2);
  }
  bakeBackground();

  // --- 3D Geometries + Pre-Allocated Projection Buffers (Zero per-frame GC!) ---
  function createIcosahedron(subdivide) {
    var phi = (1 + Math.sqrt(5)) / 2;
    var raw = [
      [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
      [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
      [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1]
    ];
    var verts = [];
    for (var i = 0; i < raw.length; i++) {
      var v = raw[i];
      var l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
      verts.push([v[0] / l, v[1] / l, v[2] / l]);
    }
    var faces = [
      [0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],
      [1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],
      [3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],
      [4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]
    ];
    if (subdivide) {
      var cache = {};
      var mid = function (a, b) {
        var k = a < b ? a + '_' + b : b + '_' + a;
        if (cache[k] !== undefined) return cache[k];
        var m0 = (verts[a][0] + verts[b][0]) * 0.5;
        var m1 = (verts[a][1] + verts[b][1]) * 0.5;
        var m2 = (verts[a][2] + verts[b][2]) * 0.5;
        var ml = Math.sqrt(m0 * m0 + m1 * m1 + m2 * m2);
        verts.push([m0 / ml, m1 / ml, m2 / ml]);
        cache[k] = verts.length - 1;
        return cache[k];
      };
      var nf = [];
      for (var f = 0; f < faces.length; f++) {
        var fa = faces[f][0], fb = faces[f][1], fc = faces[f][2];
        var ab = mid(fa, fb), bc = mid(fb, fc), ca = mid(fc, fa);
        nf.push([fa, ab, ca], [fb, bc, ab], [fc, ca, bc], [ab, bc, ca]);
      }
      faces = nf;
    }
    var set = {};
    var edges = [];
    for (var fi = 0; fi < faces.length; fi++) {
      var tri = faces[fi];
      var pairs = [[tri[0], tri[1]], [tri[1], tri[2]], [tri[2], tri[0]]];
      for (var pi = 0; pi < 3; pi++) {
        var u = pairs[pi][0], w = pairs[pi][1];
        var ek = u < w ? u + '_' + w : w + '_' + u;
        if (!set[ek]) { set[ek] = true; edges.push([u, w]); }
      }
    }
    var proj = [];
    for (var p = 0; p < verts.length; p++) proj.push({ x: 0, y: 0, z: 0 });
    return { verts: verts, edges: edges, proj: proj };
  }

  function createLattice() {
    var s = 0.62;
    var verts = [
      [-s,-s,-s],[s,-s,-s],[s,s,-s],[-s,s,-s],
      [-s,-s,s],[s,-s,s],[s,s,s],[-s,s,s],
      [1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]
    ];
    var edges = [
      [0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],
      [0,4],[1,5],[2,6],[3,7],
      [8,10],[8,11],[8,12],[8,13],[9,10],[9,11],[9,12],[9,13],
      [10,12],[12,11],[11,13],[13,10],
      [0,9],[1,8],[2,10],[4,12],[6,8],[7,10]
    ];
    var proj = [];
    for (var p = 0; p < verts.length; p++) proj.push({ x: 0, y: 0, z: 0 });
    return { verts: verts, edges: edges, proj: proj };
  }

  function createRing(segs, tiltX, tiltZ) {
    var verts = [], edges = [], proj = [];
    for (var i = 0; i < segs; i++) {
      var a = (i / segs) * Math.PI * 2;
      var x = Math.cos(a), y = Math.sin(a), z = 0;
      var y1 = y * Math.cos(tiltX) - z * Math.sin(tiltX);
      var z1 = y * Math.sin(tiltX) + z * Math.cos(tiltX);
      var x2 = x * Math.cos(tiltZ) - y1 * Math.sin(tiltZ);
      var y2 = x * Math.sin(tiltZ) + y1 * Math.cos(tiltZ);
      verts.push([x2, y2, z1]);
      edges.push([i, (i + 1) % segs]);
      proj.push({ x: 0, y: 0, z: 0 });
    }
    return { verts: verts, edges: edges, proj: proj };
  }

  function createChristmasTree() {
    var verts = [];
    var edges = [];
    var ornaments = [];
    var apexIdx = 0;
    verts.push([0, -0.92, 0]); // 0: tree tip
    var starIdx = 1;
    verts.push([0, -1.07, 0]); // 1: floating star anchor

    // 4 architectural conical pine tiers (collar -> wider skirt + CAD diagonal trusses)
    var tiers = [
      { segs: 8,  topY: -0.92, topR: 0.0,  botY: -0.46, botR: 0.34, isApex: true },
      { segs: 8,  topY: -0.54, topR: 0.16, botY: -0.06, botR: 0.56, isApex: false },
      { segs: 10, topY: -0.16, topR: 0.27, botY:  0.32, botR: 0.78, isApex: false },
      { segs: 12, topY:  0.22, topR: 0.40, botY:  0.68, botR: 0.96, isApex: false }
    ];

    for (var ti = 0; ti < tiers.length; ti++) {
      var tr = tiers[ti];
      var topStart = -1;
      if (!tr.isApex) {
        topStart = verts.length;
        for (var i = 0; i < tr.segs; i++) {
          var aTop = (i / tr.segs) * Math.PI * 2 + ti * 0.22;
          verts.push([Math.cos(aTop) * tr.topR, tr.topY, Math.sin(aTop) * tr.topR]);
        }
        for (var j = 0; j < tr.segs; j++) {
          edges.push([topStart + j, topStart + ((j + 1) % tr.segs)]);
        }
      }
      var botStart = verts.length;
      for (var k = 0; k < tr.segs; k++) {
        var aBot = (k / tr.segs) * Math.PI * 2 + ti * 0.22;
        verts.push([Math.cos(aBot) * tr.botR, tr.botY, Math.sin(aBot) * tr.botR]);
      }
      for (var m = 0; m < tr.segs; m++) {
        var nextM = (m + 1) % tr.segs;
        edges.push([botStart + m, botStart + nextM]);
        if (tr.isApex) {
          edges.push([apexIdx, botStart + m]);
        } else {
          edges.push([topStart + m, botStart + m]);
          if (m % 2 === 0) edges.push([topStart + m, botStart + nextM]);
        }
        // Place restrained micro jewel ornaments around skirt rims
        if ((m + ti) % 2 === 0 && ornaments.length < 16) {
          ornaments.push({ idx: botStart + m, kind: ornaments.length % 3, phase: ornaments.length * 1.15 });
        }
      }
    }

    // Minimalist hexagonal trunk & glowing architectural pedestal base
    var trunkEdges = [];
    var trunkTop = verts.length;
    for (var tk = 0; tk < 6; tk++) {
      var ta = (tk / 6) * Math.PI * 2;
      verts.push([Math.cos(ta) * 0.15, 0.68, Math.sin(ta) * 0.15]);
    }
    var trunkBot = verts.length;
    for (var tb = 0; tb < 6; tb++) {
      var tba = (tb / 6) * Math.PI * 2;
      verts.push([Math.cos(tba) * 0.19, 0.90, Math.sin(tba) * 0.19]);
    }
    var baseRing = verts.length;
    for (var br = 0; br < 12; br++) {
      var bra = (br / 12) * Math.PI * 2;
      verts.push([Math.cos(bra) * 0.36, 0.90, Math.sin(bra) * 0.36]);
    }
    for (var te = 0; te < 6; te++) {
      var tn = (te + 1) % 6;
      trunkEdges.push([trunkTop + te, trunkTop + tn]);
      trunkEdges.push([trunkTop + te, trunkBot + te]);
      trunkEdges.push([trunkBot + te, trunkBot + tn]);
    }
    for (var bre = 0; bre < 12; bre++) {
      trunkEdges.push([baseRing + bre, baseRing + ((bre + 1) % 12)]);
    }

    var proj = [];
    for (var p = 0; p < verts.length; p++) proj.push({ x: 0, y: 0, z: 0, zr: 0 });
    return { verts: verts, edges: edges, trunkEdges: trunkEdges, proj: proj, starIdx: starIdx, ornaments: ornaments };
  }

  var geodesicOuter = createIcosahedron(true);
  var innerCore = createIcosahedron(false);
  var latticeMesh = createLattice();
  var treeMesh = createChristmasTree();
  var gyroRings = [
    createRing(36, 0.3, 0.0),
    createRing(36, 1.35, 0.7),
    createRing(36, -1.1, 1.45)
  ];

  // --- Palettes & Accents ---
  var PALETTES = {
    cyanAmber: { primary: [82, 212, 202], secondary: [232, 166, 72], wire: [204, 226, 238] },
    iceViolet: { primary: [110, 198, 255], secondary: [182, 132, 255], wire: [212, 226, 244] },
    tactical:  { primary: [232, 164, 68], secondary: [238, 118, 92],  wire: [224, 216, 202] },
    frostPine: { primary: [94, 214, 168], secondary: [242, 201, 125], wire: [212, 236, 234] }
  };
  var ACCENT_MAP = {
    cyan: [79, 209, 197],
    amber: [229, 164, 70],
    emerald: [88, 201, 154],
    coral: [224, 122, 104],
    mono: [214, 224, 236]
  };
  var XMAS_RUBY = [234, 94, 110];
  var XMAS_GOLD = [242, 201, 125];
  var XMAS_FROST = [226, 244, 255];

  // --- Host-Synced State ---
  var hostState = {
    connected: false,
    mode: 'focus',
    label: 'LINK // STANDBY',
    text: 'SYSTEM: NOMINAL',
    accent: 'cyan',
    palette: 'cyanAmber',
    theme: 'default',
    intensity: 0.35,
    coreShape: 'auto',
    dwellSeconds: 9,
    hostOverlay: null
  };

  var xmasAlpha = 0; // Smooth 0..1 fade for pluggable Christmas decorations
  var snowGust = 0;
  var SNOW_COUNT = 34;
  var snowflakes = [];
  for (var sfi = 0; sfi < SNOW_COUNT; sfi++) {
    snowflakes.push({
      x: PAD + 8 + Math.random() * (W - PAD * 2 - 16),
      y: PAD + Math.random() * (FLOOR_Y - PAD),
      vy: 0.22 + Math.random() * 0.42,
      vx: (Math.random() - 0.5) * 0.14,
      r: sfi % 3 === 0 ? (2.6 + Math.random() * 1.4) : (0.9 + Math.random() * 1.1),
      rot: Math.random() * Math.PI,
      vrot: (Math.random() - 0.5) * 0.014,
      phase: Math.random() * Math.PI * 2,
      kind: sfi % 3 === 0 ? 1 : 0, // 1 = 6-spoke crystal, 0 = crisp snow dot
      alpha: 0.35 + Math.random() * 0.55
    });
  }

  var cPri = [82, 212, 202];
  var cSec = [232, 166, 72];
  var cWire = [204, 226, 238];
  var liveDim = 1.0;
  var liveInt = 0.35;

  // OLED Anti-Burn-In Pixel Shift (moves ±2px every 5 minutes)
  var SHIFT_PATTERN = [[0, 0], [2, 0], [2, 2], [0, 2], [-2, 2], [-2, 0], [-2, -2], [0, -2]];
  var shiftIdx = 0;
  var shiftX = 0, shiftY = 0, targetShiftX = 0, targetShiftY = 0;
  setInterval(function () {
    shiftIdx = (shiftIdx + 1) % SHIFT_PATTERN.length;
    targetShiftX = SHIFT_PATTERN[shiftIdx][0];
    targetShiftY = SHIFT_PATTERN[shiftIdx][1];
  }, 5 * 60 * 1000);

  // Core Shape Autonomous Morphing (60 seconds real-device cycle!)
  var SHAPES = ['geodesic', 'gyro', 'lattice'];
  var ALL_SHAPES = ['geodesic', 'gyro', 'lattice', 'tree'];
  var shapeAlphas = { geodesic: 1, gyro: 0, lattice: 0, tree: 0 };
  var shapeSwitchMs = Date.now();
  var autoShapeIdx = 0;

  // Physics & FX State
  var coreOffX = 0, coreVelX = 0, coreOffY = 0, coreVelY = 0;
  var coreSpinBoost = 0, coreFlash = 0, pulseRing = 0;
  var waveWeight = 0, waveWeightX = 0.5, waveBounce = 0, screenShake = 0;
  var digitTilt = [0, 0, 0, 0, 0], digitTiltTarget = [0, 0, 0, 0, 0], digitDip = [0, 0, 0, 0, 0];
  var clockGlitch = 0;

  var effects = [];
  var ghostTrail = [];
  var zzzParticles = [];
  var joySparks = [];

  // Right-Side Pet/System Temporary Takeover (9s post-typing dwell + 2-line feed!)
  var petTerminal = null; // { label, prevLine, text, tone, typed, holdLeft, maxHold, fade, persistent }

  function setPetTerminal(label, text, tone, appendPrev, persistent, force) {
    // Do not interrupt an active pushed host message with autonomous cat chatter
    if (hostState.hostOverlay && !persistent && !force) return;
    var hold = (hostState.dwellSeconds || 9) * 60;
    var prev = (appendPrev && petTerminal) ? petTerminal.text : '';
    petTerminal = {
      label: label,
      prevLine: prev,
      text: text,
      tone: tone || 'cyan',
      typed: 0,
      holdLeft: hold,
      maxHold: hold,
      fade: 1,
      persistent: !!persistent,
      forced: !!force
    };
  }

  function clearPetTerminal() {
    petTerminal = null;
  }

  // --- NEKO-01 Full Newtonian Physics State ---
  var cat = {
    x: 340, y: FLOOR_Y, vx: 0, vy: 0,
    surface: 'floor', ringAngle: -Math.PI / 2, ringVel: 0, surfRot: 0,
    dir: -1, pose: 'sit', airPitch: 0,
    squashX: 1, squashY: 1, sqVelX: 0, sqVelY: 0,
    tailTip: 0, tailVel: 0,
    walkPhase: 0, earTwitch: 0, blink: 0, blinkTimer: 200,
    batReach: 0, batAngle: -0.5, headTiltVal: 0,
    kneadPhase: 0, groomPhase: 0, yawnProg: 0, stretchProg: 0,
    facingViewer: false,
    queue: [], curStep: null, stepTime: 0, pendingCue: null,
    waitFrames: 240,
    lastCues: []
  };

  var t = 0, rotY = 0, rotX = 0.35;
  var midnightNotifiedDate = '';

  function lerp(a, b, k) { return a + (b - a) * k; }
  function rgba(c, a) {
    return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + a.toFixed(3) + ')';
  }
  function ringPoint(ang) {
    return { x: CORE_X + coreOffX + Math.cos(ang) * RING_R, y: CORE_Y + coreOffY + Math.sin(ang) * RING_R };
  }
  function solveBallisticJump(x0, y0, x1, y1, clearance) {
    var apexY = Math.min(y0, y1) - clearance;
    var hUp = Math.max(8, y0 - apexY);
    var hDown = Math.max(8, y1 - apexY);
    var vy0 = -Math.sqrt(2 * GRAVITY * hUp);
    var tUp = -vy0 / GRAVITY;
    var tDown = Math.sqrt((2 * hDown) / GRAVITY);
    var totalT = Math.max(22, tUp + tDown);
    return { vx0: (x1 - x0) / totalT, vy0: vy0, totalT: totalT, impactVy: GRAVITY * tDown };
  }

  function spawnRipple(x, y, rot, small) {
    if (effects.length > 14) return;
    effects.push({ type: 'ripple', x: x, y: y, r: small ? 2.2 : 4, alpha: small ? 0.6 : 0.82, rot: rot || 0, small: !!small });
  }
  function spawnGlassKnock(x, y) {
    effects.push({ type: 'glass', x: x, y: y, r: 3, alpha: 0.92 });
    effects.push({ type: 'glass', x: x, y: y, r: 10, alpha: 0.52 });
    screenShake = 2.0;
  }
  function spawnTouchTarget(x, y) {
    effects.push({ type: 'touchRing', x: x, y: y, r: 2, alpha: 0.88 });
  }
  function spawnTapSpark(x, y) {
    effects.push({ type: 'spark', x: x, y: y, r: 2, alpha: 0.85 });
  }
  function spawnJoyDiamond(x, y) {
    joySparks.push({ x: x, y: y, vy: -0.45, alpha: 0.95, s: 4 });
  }
  function kickSquash(sx, sy) { cat.squashX = sx; cat.squashY = sy; }
  function applyLandingCushion(impactVy) {
    var mag = Math.min(0.3, Math.max(0.1, impactVy * 0.036));
    kickSquash(1 + mag, 1 - mag * 0.9);
    cat.tailVel += impactVy;
  }

  // --- Zero-Teleport Continuous Route Planner ---
  function appendRouteToFloor(q, preferredX) {
    if (cat.surface === 'floor') return;
    if (cat.pose === 'nap') q.push({ type: 'sit', dur: 24 });
    if (cat.surface === 'ring') {
      var exitAng = preferredX < CORE_X ? -Math.PI * 0.82 : -Math.PI * 0.18;
      var landX = preferredX < CORE_X ? 58 : 270;
      q.push({ type: 'ringWalk', toAng: exitAng });
      q.push({ type: 'crouch', dur: 20 });
      q.push({ type: 'jump', toX: landX, toY: FLOOR_Y, targetSurface: 'floor', clearance: 22 });
    } else if (cat.surface === 'leftWall') {
      q.push({ type: 'jump', toX: 64, toY: FLOOR_Y, targetSurface: 'floor', clearance: 18 });
    } else if (cat.surface === 'rightWall') {
      q.push({ type: 'jump', toX: 514, toY: FLOOR_Y, targetSurface: 'floor', clearance: 18 });
    } else {
      var dropX = Math.max(284, Math.min(520, cat.x + (preferredX < cat.x ? -32 : 32)));
      q.push({ type: 'crouch', dur: 20 });
      q.push({ type: 'jump', toX: dropX, toY: FLOOR_Y, targetSurface: 'floor', clearance: 22, onStart: function () {
        if (cat.surface === 'wave') { waveBounce = 12; waveWeight = 0; }
      }});
    }
  }

  function requestCue(cue) {
    if (cat.curStep && (cat.curStep.type === 'jump' || cat.curStep.type === 'jumpToRing' || cat.curStep.type === 'wallStick')) {
      cat.pendingCue = cue;
      return;
    }
    buildCueSequence(cue);
  }

  function buildCueSequence(cue) {
    cat.pendingCue = null;
    cat.queue = [];
    cat.curStep = null;
    cat.stepTime = 0;
    cat.facingViewer = false;
    cat.waitFrames = Math.round(420 + Math.random() * 480); // Calm 7–15s desk pacing

    cat.lastCues.unshift(cue);
    if (cat.lastCues.length > 2) cat.lastCues.pop();

    var q = cat.queue;

    if (cue === 'headpat') {
      spawnJoyDiamond(cat.x, cat.y - 38);
      setPetTerminal('TOUCH // HEADPAT_LOCAL', '> [本地摸头] 发出 26Hz 咕噜共振 ✦', 'cyan', false, false, true);
      if (cat.pose === 'nap') q.push({ type: 'sit', dur: 16 });
      q.push({ type: 'knead', dur: 145 });
      q.push({ type: 'headTilt', dur: 85 });
    } else if (cue === 'offlineSleep' || cue === 'sleepMode') {
      if (cue === 'offlineSleep') {
        setPetTerminal('LINK // STANDBY', '> 主机离线 · 等你回来，我先去球上睡会', 'cyan', false, true, true);
      }
      if (cat.surface !== 'ring') {
        appendRouteToFloor(q, 270);
        q.push({ type: 'walk', toX: 272 });
        q.push({ type: 'face', dir: -1 });
        q.push({ type: 'crouch', dur: 24 });
        q.push({ type: 'jumpToRing', toAng: -Math.PI * 0.25, clearance: 26 });
      }
      q.push({ type: 'ringWalk', toAng: -Math.PI * 0.5 });
      q.push({ type: 'yawn', dur: 80 });
      q.push({ type: 'nap', dur: 999999 });
    } else if (cue === 'reconnectWake') {
      pulseRing = 1.0; coreFlash = 0.65;
      setPetTerminal('LINK // RECONNECTED', '> 主机已重连 · 欢迎回来', 'cyan', false, false, true);
      q.push({ type: 'sit', dur: 24 });
      q.push({ type: 'stretch', dur: 130 });
    } else if (cue === 'glassKnock') {
      appendRouteToFloor(q, 336);
      q.push({ type: 'walk', toX: 336 });
      q.push({ type: 'faceViewer', on: true });
      q.push({ type: 'sit', dur: 24 });
      q.push({ type: 'glassTap', dur: 44, onTap: function () {
        spawnGlassKnock(cat.x + 8, cat.y - 24);
        setPetTerminal('SENSOR // INNER_GLASS_KNOCK', '> [敲敲玻璃] 喂，屏幕外面那个。', 'cyan', false);
      }});
      q.push({ type: 'sit', dur: 95 });
      q.push({ type: 'glassTap', dur: 44, onTap: function () {
        spawnGlassKnock(cat.x + 8, cat.y - 24);
        setPetTerminal('NEKO-01 // DIRECT_LINK', '> 盯主屏很久了，看我一眼？', 'cyan', true);
      }});
      q.push({ type: 'headTilt', dur: 135 });
      q.push({ type: 'faceViewer', on: false });
    } else if (cue === 'midnightCare') {
      appendRouteToFloor(q, 336);
      q.push({ type: 'walk', toX: 336 });
      q.push({ type: 'faceViewer', on: true });
      q.push({ type: 'glassTap', dur: 44, onTap: function () {
        spawnGlassKnock(cat.x + 8, cat.y - 24);
        var now = new Date();
        var hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
        setPetTerminal('NEKO-01 // LATE_NIGHT', '> 已经 ' + hm + ' 了，还不睡吗？', 'cyan', false);
      }});
      q.push({ type: 'sit', dur: 105 });
      q.push({ type: 'glassTap', dur: 44, onTap: function () {
        spawnGlassKnock(cat.x + 8, cat.y - 24);
        setPetTerminal('NEKO-01 // GOODNIGHT', '> 我先去 3D 球顶睡了，晚安。', 'cyan', true);
      }});
      q.push({ type: 'sit', dur: 70 });
      q.push({ type: 'faceViewer', on: false });
      q.push({ type: 'walk', toX: 272 });
      q.push({ type: 'face', dir: -1 });
      q.push({ type: 'crouch', dur: 24 });
      q.push({ type: 'jumpToRing', toAng: -Math.PI * 0.25, clearance: 26 });
      q.push({ type: 'ringWalk', toAng: -Math.PI * 0.5 });
      q.push({ type: 'nap', dur: 420 });
    } else if (cue === 'tiltDigit') {
      if (cat.surface !== 'shelf') {
        appendRouteToFloor(q, 502);
        q.push({ type: 'walk', toX: 502 });
        q.push({ type: 'face', dir: -1 });
        q.push({ type: 'crouch', dur: 24 });
        q.push({ type: 'jump', toX: 486, toY: SHELF_Y, targetSurface: 'shelf', clearance: 34 });
      }
      q.push({ type: 'walk', toX: 468 });
      q.push({ type: 'face', dir: -1 });
      q.push({ type: 'gentleBat', dur: 50, angle: -0.78, onTap: function () {
        digitTiltTarget[4] = -0.17; digitDip[4] = 5; clockGlitch = 0.45;
        spawnTapSpark(448, 128);
        setPetTerminal('WARN // DIGIT_SKEW -9.5°', '> 有人把分钟位戳歪了...', 'amber', false);
      }});
      q.push({ type: 'headTilt', dur: 160 });
      q.push({ type: 'action', fn: function () {
        digitTiltTarget[4] = 0;
        setPetTerminal('SYS // AUTO_ALIGNING...', '> 正在把数字掰回正位 ✓', 'cyan', true);
      }});
      q.push({ type: 'sit', dur: 110 });
    } else if (cue === 'orbitDrift') {
      appendRouteToFloor(q, 260);
      q.push({ type: 'walk', toX: 260 });
      q.push({ type: 'face', dir: -1 });
      var lines = hostState.theme === 'christmas' ? [
        ['XMAS // TREE_CHECK',        '> 检测到猫爪正在拨弄 3D 圣诞树彩灯'],
        ['XMAS // ORNAMENT_SWAY',     '> 别光盯着圣诞树看，也摸摸戴帽子的我'],
        ['SYS // FESTIVE_STABILIZED', '> 算了，圣诞节允许你随便玩。']
      ] : [
        ['WARN // ORBIT_DRIFT -3.1°', '> 检测到未知爪印触碰轨道核心'],
        ['WARN // ORBIT_DRIFT -6.8°', '> 请把你的爪子从核心上拿开...'],
        ['SYS // GYRO_STABILIZING',   '> 算了，你开心就好。']
      ];
      for (var i = 0; i < 3; i++) {
        (function (idx) {
          q.push({ type: 'gentleBat', dur: 50, angle: -0.52, onTap: function () {
            coreVelX -= 1.3; coreSpinBoost += 0.012; coreFlash = 0.45;
            if (idx === 2) pulseRing = 0.65;
            spawnTapSpark(238, 236);
            setPetTerminal(lines[idx][0], lines[idx][1], idx < 2 ? 'amber' : 'cyan', idx > 0);
          }});
          q.push({ type: 'sit', dur: 90 });
        })(i);
      }
      q.push({ type: 'headTilt', dur: 100 });
    } else if (cue === 'orbClaim' || cue === 'orbNap') {
      if (cat.surface !== 'ring') {
        appendRouteToFloor(q, 270);
        q.push({ type: 'walk', toX: 272 });
        q.push({ type: 'face', dir: -1 });
        q.push({ type: 'crouch', dur: 24 });
        q.push({ type: 'jumpToRing', toAng: -Math.PI * 0.25, clearance: 26 });
      }
      q.push({ type: 'ringWalk', toAng: -Math.PI * 0.5 });
      q.push({ type: 'yawn', dur: 88 });
      q.push({ type: 'action', fn: function () {
        setPetTerminal('ORBITAL // LOAD +4.2kg', '> 核心已被征用为猫窝 · 转速下调', 'cyan', false);
      }});
      q.push({ type: 'nap', dur: 380 });
    } else if (cue === 'strumTalk') {
      appendRouteToFloor(q, 398);
      q.push({ type: 'walk', toX: 398 });
      q.push({ type: 'face', dir: 1 });
      for (var si = 0; si < 3; si++) {
        (function (idx) {
          q.push({ type: 'gentleBat', dur: 50, angle: -1.05, onTap: function () {
            waveWeightX = (cat.x + 14 - 310) / 244;
            waveBounce = 8 + idx * 2.2;
            spawnTapSpark(cat.x + 16, WAVE_Y + 2);
            if (idx === 0) setPetTerminal('AUDIO // STRING_PLUCKED', '> 喂，那不是你的毛线球...', 'amber', false);
            if (idx === 2) setPetTerminal('AUDIO // HARMONIC_DRIFT', '> 别把我的声纹线拨断了！', 'amber', true);
          }});
          q.push({ type: 'sit', dur: 85 });
        })(si);
      }
      q.push({ type: 'headTilt', dur: 90 });
    } else if (cue === 'quietCare') {
      appendRouteToFloor(q, 368);
      q.push({ type: 'walk', toX: 368 });
      q.push({ type: 'knead', dur: 120 });
      q.push({ type: 'faceViewer', on: true });
      q.push({ type: 'action', fn: function () {
        setPetTerminal('PORT :27182 // QUIET', '> 端口好安静，还在写代码吗？', 'cyan', false);
      }});
      q.push({ type: 'headTilt', dur: 145 });
      q.push({ type: 'action', fn: function () {
        setPetTerminal('NEKO-01 // REMINDER', '> 写完这段记得起来喝口水。', 'cyan', true);
      }});
      q.push({ type: 'sit', dur: 110 });
      q.push({ type: 'faceViewer', on: false });
    } else if (cue === 'orbWalk') {
      if (cat.surface !== 'ring') {
        appendRouteToFloor(q, 270);
        q.push({ type: 'walk', toX: 272 });
        q.push({ type: 'face', dir: -1 });
        q.push({ type: 'crouch', dur: 24 });
        q.push({ type: 'jumpToRing', toAng: -Math.PI * 0.22, clearance: 26 });
      }
      q.push({ type: 'ringWalk', toAng: -Math.PI * 0.8 });
      q.push({ type: 'headTilt', dur: 90 });
      q.push({ type: 'ringWalk', toAng: -Math.PI * 0.5 });
      q.push({ type: 'knead', dur: 105 });
    } else if (cue === 'leftClimb') {
      appendRouteToFloor(q, 56);
      q.push({ type: 'walk', toX: 56 });
      q.push({ type: 'face', dir: -1 });
      q.push({ type: 'crouch', dur: 22 });
      q.push({ type: 'jump', toX: LEFT_WALL, toY: 226, targetSurface: 'leftWall', clearance: 14 });
      q.push({ type: 'climbLeft', toY: 114, dur: 94 });
      q.push({ type: 'sit', dur: 24 });
      q.push({ type: 'jumpToRing', toAng: -Math.PI * 0.72, clearance: 22 });
      q.push({ type: 'ringWalk', toAng: -Math.PI * 0.5 });
      q.push({ type: 'sit', dur: 65 });
    } else if (cue === 'wallKick') {
      appendRouteToFloor(q, 452);
      q.push({ type: 'walk', toX: 452 });
      q.push({ type: 'run', toX: 520 });
      q.push({ type: 'crouch', dur: 18 });
      q.push({ type: 'jump', toX: RIGHT_WALL, toY: 188, targetSurface: 'rightWall', clearance: 18 });
      q.push({ type: 'wallStick', dur: 14 });
      q.push({ type: 'jump', toX: 482, toY: SHELF_Y, targetSurface: 'shelf', clearance: 30 });
      q.push({ type: 'face', dir: -1 });
      q.push({ type: 'groom', dur: 110 });
    } else if (cue === 'trampoline') {
      appendRouteToFloor(q, 466);
      q.push({ type: 'walk', toX: 466 });
      q.push({ type: 'crouch', dur: 24 });
      q.push({ type: 'jump', toX: 428, toY: WAVE_Y, targetSurface: 'wave', clearance: 26 });
      q.push({ type: 'compressWave', dur: 36 });
      q.push({ type: 'jump', toX: 392, toY: SHELF_Y, targetSurface: 'shelf', clearance: 42, onStart: function () {
        waveBounce = 18; waveWeight = 0;
      }});
      q.push({ type: 'walk', toX: 492 });
      q.push({ type: 'face', dir: -1 });
      q.push({ type: 'sit', dur: 65 });
    } else if (cue === 'floorNap') {
      appendRouteToFloor(q, 512);
      q.push({ type: 'walk', toX: 512 });
      q.push({ type: 'face', dir: -1 });
      q.push({ type: 'yawn', dur: 94 });
      q.push({ type: 'nap', dur: 380 });
      q.push({ type: 'stretch', dur: 140 });
    } else if (cue === 'knead') {
      if (cat.pose === 'nap') q.push({ type: 'sit', dur: 22 });
      q.push({ type: 'knead', dur: 180 });
    } else if (cue === 'stretch') {
      if (cat.pose === 'nap') q.push({ type: 'sit', dur: 22 });
      q.push({ type: 'stretch', dur: 145 });
    } else if (cue === 'groomYawn') {
      if (cat.pose === 'nap') q.push({ type: 'sit', dur: 22 });
      q.push({ type: 'groom', dur: 135 });
      q.push({ type: 'yawn', dur: 95 });
    } else if (cue === 'xmasSnow') {
      snowGust = 1.0;
      pulseRing = 0.88;
      coreFlash = 0.55;
      appendRouteToFloor(q, 336);
      q.push({ type: 'walk', toX: 336 });
      q.push({ type: 'face', dir: -1 });
      q.push({ type: 'gentleBat', dur: 52, angle: -1.15, onTap: function () {
        snowGust = 0.9;
        spawnTapSpark(cat.x - 16, cat.y - 34);
        setPetTerminal('XMAS // SNOWFALL_DETECTED', '> [伸爪接雪] 检测到桌面飘雪 · 圣诞快乐 ❄', 'cyan', false);
      }});
      q.push({ type: 'faceViewer', on: true });
      q.push({ type: 'headTilt', dur: 125 });
      q.push({ type: 'knead', dur: 110 });
      q.push({ type: 'faceViewer', on: false });
    }
  }

  function pickAutonomousCue() {
    // Late-night gentle care easter egg once per night between 00:00 and 02:30
    var now = new Date();
    var h = now.getHours();
    var dayKey = now.getFullYear() + '-' + now.getMonth() + '-' + now.getDate();
    if (h >= 0 && h < 3 && midnightNotifiedDate !== dayKey && hostState.mode !== 'sleep') {
      midnightNotifiedDate = dayKey;
      return 'midnightCare';
    }
    var pool = [
      'orbitDrift', 'orbitDrift',
      'strumTalk', 'strumTalk',
      'tiltDigit',
      'glassKnock',
      'quietCare',
      'knead', 'knead',
      'groomYawn', 'groomYawn',
      'stretch',
      'orbWalk', 'orbClaim',
      'leftClimb', 'wallKick', 'trampoline', 'floorNap'
    ];
    if (hostState.theme === 'christmas') {
      pool.push('xmasSnow', 'xmasSnow');
    }
    var filtered = pool.filter(function (c) { return cat.lastCues.indexOf(c) === -1; });
    return filtered[Math.floor(Math.random() * filtered.length)];
  }

  function stepCat(dt) {
    cat.sqVelX = (cat.sqVelX + (1 - cat.squashX) * 0.14) * Math.pow(0.74, dt);
    cat.sqVelY = (cat.sqVelY + (1 - cat.squashY) * 0.14) * Math.pow(0.74, dt);
    cat.squashX += cat.sqVelX * dt;
    cat.squashY += cat.sqVelY * dt;

    var tailForce = (Math.sin(t * 0.032) * 5.5 - cat.tailTip) * 0.06 - cat.vx * 0.14;
    cat.tailVel = (cat.tailVel + tailForce * dt) * Math.pow(0.88, dt);
    cat.tailTip += cat.tailVel * dt;

    cat.blinkTimer -= dt;
    if (cat.blinkTimer <= 0) { cat.blink = 1; cat.blinkTimer = 210 + Math.random() * 220; }
    else cat.blink *= Math.pow(0.84, dt);
    if (Math.random() < 0.005 * dt) cat.earTwitch = 1;
    cat.earTwitch *= Math.pow(0.86, dt);

    if (cat.surface === 'ring' && (!cat.curStep || (cat.curStep.type !== 'jump' && cat.curStep.type !== 'jumpToRing'))) {
      var pt = ringPoint(cat.ringAngle);
      cat.x = pt.x; cat.y = pt.y;
      cat.surfRot = lerp(cat.surfRot, cat.ringAngle + Math.PI / 2, Math.min(1, 0.2 * dt));
    } else if (cat.surface === 'leftWall' && (!cat.curStep || (cat.curStep.type !== 'jump' && cat.curStep.type !== 'jumpToRing'))) {
      cat.x = LEFT_WALL; cat.surfRot = lerp(cat.surfRot, Math.PI / 2, Math.min(1, 0.2 * dt));
    } else if (cat.surface === 'rightWall' && (!cat.curStep || cat.curStep.type !== 'jump')) {
      cat.x = RIGHT_WALL; cat.surfRot = lerp(cat.surfRot, -Math.PI / 2, Math.min(1, 0.2 * dt));
    } else if (cat.surface !== 'air') {
      cat.surfRot = lerp(cat.surfRot, 0, Math.min(1, 0.18 * dt));
    }

    if (cat.pose === 'nap' && Math.floor(t / 76) !== Math.floor((t - dt) / 76)) {
      zzzParticles.push({ x: cat.x + cat.dir * 8, y: cat.y - 20, alpha: 0.78, size: 9 + Math.random() * 3, phase: Math.random() * 6 });
    }

    if (!cat.curStep) {
      if (cat.pendingCue) { buildCueSequence(cat.pendingCue); return; }
      if (cat.queue.length > 0) {
        cat.curStep = cat.queue.shift();
        cat.stepTime = 0; cat.curStep._tapped = false;
        if (cat.curStep.type === 'jump' || cat.curStep.type === 'jumpToRing') {
          cat.curStep.fromX = cat.x; cat.curStep.fromY = cat.y; cat.curStep.fromRot = cat.surfRot;
          var tx = cat.curStep.toX, ty = cat.curStep.toY;
          if (cat.curStep.type === 'jumpToRing') {
            var rpt = ringPoint(cat.curStep.toAng);
            tx = rpt.x; ty = rpt.y; cat.curStep.toX = tx; cat.curStep.toY = ty;
            cat.curStep.toRot = cat.curStep.toAng + Math.PI / 2;
          } else {
            cat.curStep.toRot = cat.curStep.targetSurface === 'leftWall' ? Math.PI / 2
                              : cat.curStep.targetSurface === 'rightWall' ? -Math.PI / 2 : 0;
          }
          var bal = solveBallisticJump(cat.x, cat.y, tx, ty, cat.curStep.clearance || 26);
          cat.vx = bal.vx0; cat.vy = bal.vy0; cat.curStep.totalT = bal.totalT; cat.curStep.impactVy = bal.impactVy;
          cat.dir = tx >= cat.x ? 1 : -1; cat.surface = 'air';
          kickSquash(0.8, 1.24);
          if (cat.curStep.onStart) cat.curStep.onStart();
        } else if (cat.curStep.type === 'climbLeft') {
          cat.curStep.fromY = cat.y;
        }
      }
    }

    var st = cat.curStep;
    if (!st) {
      cat.vx *= Math.pow(0.75, dt); cat.vy = 0; cat.pose = 'sit';
      cat.airPitch = lerp(cat.airPitch, 0, Math.min(1, 0.16 * dt));
      cat.batReach *= Math.pow(0.84, dt);
      cat.headTiltVal = lerp(cat.headTiltVal, 0, Math.min(1, 0.1 * dt));
      cat.yawnProg *= Math.pow(0.84, dt);

      if (hostState.mode !== 'sleep') {
        cat.waitFrames -= dt;
        if (cat.waitFrames <= 0) {
          buildCueSequence(pickAutonomousCue());
        }
      }
      return;
    }

    cat.stepTime += dt;

    if (st.type === 'action') {
      if (st.fn) st.fn(); cat.curStep = null;
    } else if (st.type === 'faceViewer') {
      cat.facingViewer = st.on; cat.curStep = null;
    } else if (st.type === 'walk' || st.type === 'run') {
      var isRun = st.type === 'run';
      cat.pose = isRun ? 'run' : 'walk';
      var dx = st.toX - cat.x, dist = Math.abs(dx), desiredDir = dx >= 0 ? 1 : -1;
      cat.dir = desiredDir;
      var maxSpd = isRun ? 2.25 : 0.98;
      var targetVx = desiredDir * Math.max(0.28, maxSpd * Math.min(1, dist / 26));
      cat.vx = lerp(cat.vx, targetVx, Math.min(1, (isRun ? 0.18 : 0.12) * dt));
      if (dist <= Math.abs(cat.vx * dt) + 0.7) { cat.x = st.toX; cat.vx = 0; cat.curStep = null; }
      else { var stepDx = cat.vx * dt; cat.x += stepDx; cat.walkPhase += Math.abs(stepDx) * (isRun ? 0.115 : 0.135); }
    } else if (st.type === 'ringWalk') {
      cat.pose = 'walk'; cat.surface = 'ring';
      var dAng = st.toAng - cat.ringAngle;
      var targetV = (dAng >= 0 ? 1 : -1) * Math.max(0.003, 0.0115 * Math.min(1, Math.abs(dAng) / 0.25));
      cat.ringVel = lerp(cat.ringVel, targetV, Math.min(1, 0.14 * dt));
      if (Math.abs(dAng) <= Math.abs(cat.ringVel * dt) + 0.006) { cat.ringAngle = st.toAng; cat.ringVel = 0; cat.curStep = null; }
      else { var sa = cat.ringVel * dt; cat.dir = sa >= 0 ? 1 : -1; cat.ringAngle += sa; cat.walkPhase += Math.abs(sa) * RING_R * 0.135; rotY -= sa * 0.65; }
      var rp = ringPoint(cat.ringAngle);
      cat.x = rp.x; cat.y = rp.y; cat.surfRot = cat.ringAngle + Math.PI / 2;
    } else if (st.type === 'climbLeft') {
      cat.pose = 'climbLeft'; cat.surface = 'leftWall';
      var uc = Math.min(1, cat.stepTime / st.dur);
      var ec = uc < 0.5 ? 2 * uc * uc : 1 - Math.pow(-2 * uc + 2, 2) / 2;
      var prevY = cat.y;
      cat.x = LEFT_WALL; cat.y = lerp(st.fromY, st.toY, ec); cat.surfRot = Math.PI / 2; cat.dir = -1;
      cat.walkPhase += Math.abs(cat.y - prevY) * 0.14;
      if (uc >= 1) cat.curStep = null;
    } else if (st.type === 'face') { cat.dir = st.dir; cat.curStep = null; }
    else if (st.type === 'crouch') { cat.vx *= Math.pow(0.7, dt); cat.pose = 'crouch'; if (cat.stepTime >= st.dur) cat.curStep = null; }
    else if (st.type === 'wallStick') { cat.vx = 0; cat.vy = 0; cat.pose = 'wallStick'; if (cat.stepTime >= st.dur) cat.curStep = null; }
    else if (st.type === 'glassTap') {
      cat.pose = 'glassTap';
      var ug = Math.min(1, cat.stepTime / st.dur);
      cat.batReach = Math.sin(ug * Math.PI);
      if (ug >= 0.45 && !st._tapped) { st._tapped = true; if (st.onTap) st.onTap(); }
      if (ug >= 1) { cat.batReach = 0; cat.curStep = null; }
    } else if (st.type === 'gentleBat') {
      cat.pose = 'bat'; cat.batAngle = st.angle;
      var ub = Math.min(1, cat.stepTime / st.dur);
      if (ub < 0.42) cat.batReach = Math.sin((ub / 0.42) * Math.PI * 0.5);
      else if (ub < 0.58) cat.batReach = 1.0;
      else cat.batReach = Math.cos(((ub - 0.58) / 0.42) * Math.PI * 0.5);
      if (ub >= 0.44 && !st._tapped) { st._tapped = true; if (st.onTap) st.onTap(); }
      if (ub >= 1) { cat.batReach = 0; cat.curStep = null; }
    } else if (st.type === 'headTilt') {
      cat.pose = 'headTilt';
      var uh = Math.min(1, cat.stepTime / st.dur);
      var tgt = 0;
      if (uh < 0.18) tgt = -0.32 * (uh / 0.18);
      else if (uh < 0.44) tgt = -0.32;
      else if (uh < 0.62) tgt = lerp(-0.32, 0.26, (uh - 0.44) / 0.18);
      else if (uh < 0.84) tgt = 0.26;
      else tgt = 0.26 * (1 - (uh - 0.84) / 0.16);
      cat.headTiltVal = lerp(cat.headTiltVal, tgt, Math.min(1, 0.14 * dt));
      if (Math.abs(uh - 0.26) < 0.02 || Math.abs(uh - 0.7) < 0.02) cat.earTwitch = 0.9;
      if (uh >= 1) { cat.headTiltVal = 0; cat.curStep = null; }
    } else if (st.type === 'knead') {
      cat.pose = 'knead';
      var pk = Math.floor(cat.kneadPhase / Math.PI);
      cat.kneadPhase += 0.055 * dt;
      if (Math.floor(cat.kneadPhase / Math.PI) !== pk) spawnRipple(cat.x + cat.dir * 8, cat.y, cat.surfRot, true);
      if (cat.stepTime >= st.dur) cat.curStep = null;
    } else if (st.type === 'groom') {
      cat.pose = 'groom'; cat.groomPhase += 0.088 * dt;
      if (cat.stepTime >= st.dur) cat.curStep = null;
    } else if (st.type === 'yawn') {
      cat.pose = 'yawn';
      var uy = Math.min(1, cat.stepTime / st.dur);
      if (uy < 0.35) cat.yawnProg = Math.sin((uy / 0.35) * Math.PI * 0.5);
      else if (uy < 0.68) cat.yawnProg = 1.0;
      else cat.yawnProg = Math.cos(((uy - 0.68) / 0.32) * Math.PI * 0.5);
      if (uy >= 1) { cat.yawnProg = 0; cat.curStep = null; }
    } else if (st.type === 'stretch') {
      cat.pose = 'stretch';
      var us = Math.min(1, cat.stepTime / st.dur);
      if (us < 0.32) cat.stretchProg = Math.sin((us / 0.32) * Math.PI * 0.5);
      else if (us < 0.72) cat.stretchProg = 1.0;
      else cat.stretchProg = Math.cos(((us - 0.72) / 0.28) * Math.PI * 0.5);
      if (us >= 1) { cat.stretchProg = 0; cat.curStep = null; }
    } else if (st.type === 'compressWave') {
      cat.pose = 'crouch';
      var uw = Math.min(1, cat.stepTime / st.dur);
      waveWeight = Math.sin(uw * Math.PI * 0.65) * 18;
      waveWeightX = (cat.x - 310) / 244;
      cat.y = WAVE_Y + waveWeight * 0.92;
      if (cat.stepTime >= st.dur) cat.curStep = null;
    } else if (st.type === 'jump' || st.type === 'jumpToRing') {
      cat.pose = 'jump';
      var uj = Math.min(1, cat.stepTime / st.totalT);
      var prevVy = cat.vy;
      cat.vy += GRAVITY * dt;
      cat.x += cat.vx * dt;
      cat.y += (prevVy + cat.vy) * 0.5 * dt;
      if (st.type === 'jumpToRing') { var jpt = ringPoint(st.toAng); st.toX = jpt.x; st.toY = jpt.y; }
      cat.airPitch = lerp(cat.airPitch, Math.max(-0.56, Math.min(0.56, Math.atan2(cat.vy, Math.max(1.4, Math.abs(cat.vx))) * 0.65)), Math.min(1, 0.25 * dt));
      cat.surfRot = lerp(st.fromRot, st.toRot, uj * uj);
      if (Math.floor(cat.stepTime / 6) !== Math.floor((cat.stepTime - dt) / 6) && ghostTrail.length < 3) {
        ghostTrail.push({ x: cat.x, y: cat.y, dir: cat.dir, pitch: cat.airPitch, surfRot: cat.surfRot, alpha: 0.24 });
      }
      if (uj >= 1) {
        cat.x = st.toX; cat.y = st.toY; cat.vx = 0; cat.vy = 0; cat.airPitch = 0; cat.surfRot = st.toRot;
        applyLandingCushion(st.impactVy);
        if (st.type === 'jumpToRing') {
          cat.surface = 'ring'; cat.ringAngle = st.toAng;
          coreVelY += st.impactVy * 0.52; coreFlash = 0.65; pulseRing = 0.78;
          spawnRipple(cat.x, cat.y, cat.surfRot);
        } else {
          cat.surface = st.targetSurface;
          spawnRipple(cat.x, cat.y, cat.surfRot);
        }
        if (st.onEnd) st.onEnd();
        cat.curStep = null;
      }
    } else if (st.type === 'nap') { cat.vx = 0; cat.pose = 'nap'; if (cat.stepTime >= st.dur) cat.curStep = null; }
    else if (st.type === 'sit') { cat.vx *= Math.pow(0.7, dt); cat.pose = 'sit'; if (cat.stepTime >= st.dur) cat.curStep = null; }
  }

  // --- Fast Zero-ShadowBlur Glow Dot Helper (10x faster on Kirin 970!) ---
  function drawGlowDot(x, y, r, colorArr, alpha) {
    ctx.fillStyle = rgba(colorArr, alpha * 0.22);
    ctx.beginPath(); ctx.arc(x, y, r * 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = rgba(colorArr, alpha);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }

  function drawSantaHat(x, y, scaleX, aMul) {
    if (xmasAlpha < 0.05) return;
    var ha = xmasAlpha * aMul;
    var bob = cat.tailTip * 0.22;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scaleX, 1);
    // Crisp ruby-coral geometric cap
    ctx.fillStyle = '#05080E';
    ctx.strokeStyle = rgba(XMAS_RUBY, 0.95 * ha);
    ctx.lineWidth = 1.25;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-6.2, 0);
    ctx.quadraticCurveTo(-1.5, -10.5, -10.5 + bob * 0.4, -7.8 + bob * 0.2);
    ctx.quadraticCurveTo(1.5, -12.5, 6.2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Frost-white geometric trim brim
    ctx.strokeStyle = rgba(XMAS_FROST, 0.95 * ha);
    ctx.lineWidth = 2.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-6.6, 0.2);
    ctx.lineTo(6.6, 0.2);
    ctx.stroke();
    // Glowing pom-pom dot
    ctx.fillStyle = rgba(XMAS_GOLD, 0.96 * ha);
    ctx.beginPath();
    ctx.arc(-10.8 + bob * 0.4, -7.5 + bob * 0.2, 2.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawFrontCatHead(hx, hy, tilt) {
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(tilt);
    var earTw = cat.earTwitch * 2.2;
    ctx.fillStyle = '#05080E'; ctx.strokeStyle = rgba(cWire, 0.95 * liveDim);
    ctx.lineWidth = 1.25; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -6); ctx.lineTo(9 + earTw * 0.4, -14 + earTw); ctx.lineTo(10, -2); ctx.lineTo(11, 3);
    ctx.lineTo(0, 7.5); ctx.lineTo(-11, 3); ctx.lineTo(-10, -2); ctx.lineTo(-9, -14); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.strokeStyle = rgba(cPri, 0.55 * liveDim); ctx.lineWidth = 0.85;
    ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(0, 2); ctx.stroke();
    if (cat.blink > 0.5) {
      ctx.strokeStyle = rgba(cSec, 0.92 * liveDim); ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(-7, -1); ctx.lineTo(-2.5, -1); ctx.moveTo(2.5, -1); ctx.lineTo(7, -1); ctx.stroke();
    } else {
      ctx.fillStyle = rgba(cSec, 0.96 * liveDim);
      ctx.beginPath(); ctx.moveTo(-7.2, -2.2); ctx.lineTo(-2.5, -0.5); ctx.lineTo(-5.8, 1.2); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(7.2, -2.2); ctx.lineTo(2.5, -0.5); ctx.lineTo(5.8, 1.2); ctx.closePath(); ctx.fill();
    }
    drawSantaHat(0, -7.2, 1, liveDim);
    ctx.restore();
  }

  function drawCatHead(hx, hy, rot, closedEyes, yawnOpen, isGhost, aMul) {
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(rot);
    var earTw = cat.earTwitch * 2.3, jawDrop = yawnOpen * 4.2;
    ctx.fillStyle = isGhost ? 'rgba(0,0,0,0)' : '#05080E';
    ctx.strokeStyle = rgba(isGhost ? cPri : cWire, 0.95 * aMul);
    ctx.lineWidth = 1.25; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-6, -3); ctx.lineTo(-5 - earTw * 0.4, -12 + earTw); ctx.lineTo(0, -6);
    ctx.lineTo(5 + earTw * 0.3, -12); ctx.lineTo(8, -4); ctx.lineTo(11, 0);
    if (jawDrop > 0.5) { ctx.lineTo(7, 1.2); ctx.lineTo(10, 2.5 + jawDrop); ctx.lineTo(6, 4 + jawDrop * 0.6); }
    else ctx.lineTo(7, 4);
    ctx.lineTo(-5, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
    if (!isGhost) {
      if (jawDrop > 1.2) {
        ctx.fillStyle = rgba(cSec, 0.45 * yawnOpen * liveDim);
        ctx.beginPath(); ctx.ellipse(8.2, 2.2 + jawDrop * 0.35, 2.2, jawDrop * 0.4, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = rgba(cPri, 0.95 * liveDim);
      ctx.beginPath(); ctx.arc(-5 - earTw * 0.4, -12 + earTw, 1.2, 0, Math.PI * 2); ctx.arc(5 + earTw * 0.3, -12, 1.2, 0, Math.PI * 2); ctx.fill();
      if (closedEyes || cat.blink > 0.5) {
        ctx.strokeStyle = rgba(cSec, 0.92 * liveDim); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(2, -1); ctx.lineTo(7.5, -1); ctx.stroke();
      } else {
        ctx.fillStyle = rgba(cSec, 0.25 * liveDim);
        ctx.beginPath(); ctx.arc(5, -1, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = rgba(cSec, 0.98 * liveDim);
        ctx.beginPath(); ctx.moveTo(2.2, -2.5); ctx.lineTo(7.8, -1.2); ctx.lineTo(4.2, 0.8); ctx.closePath(); ctx.fill();
      }
      drawSantaHat(0, -7.0, 0.92, liveDim);
    }
    ctx.restore();
  }

  function drawCatSilhouette(x, y, dir, pose, pitch, surfRot, sqX, sqY, ghostAlpha) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(surfRot);
    var useFront = !!(cat.facingViewer && ghostAlpha > 0.9 && (pose === 'sit' || pose === 'headTilt' || pose === 'glassTap'));
    if (useFront) ctx.scale(sqX, sqY);
    else if (pose === 'wallStick') ctx.scale(-1, 1);
    else { ctx.scale(dir * sqX, sqY); ctx.rotate(pitch); }

    var isGhost = ghostAlpha < 0.99;
    var aMul = ghostAlpha * liveDim;
    var darkFill = isGhost ? 'rgba(0,0,0,0)' : '#05080E';
    var edgeStroke = rgba(isGhost ? cPri : cWire, (isGhost ? 0.8 : 0.94) * aMul);
    var cyanStroke = rgba(cPri, 0.85 * aMul);
    var amberFill = rgba(cSec, 0.98 * aMul);

    if (!isGhost && pose !== 'jump') {
      ctx.fillStyle = rgba(cPri, 0.16 * liveDim);
      ctx.beginPath(); ctx.ellipse(0, 0, 17, 2.3, 0, 0, Math.PI * 2); ctx.fill();
    }

    if (useFront) {
      var fbr = Math.sin(t * 0.03) * 0.8;
      ctx.strokeStyle = cyanStroke; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-10, -3); ctx.bezierCurveTo(-22, -4, -26, -16, -18 + cat.tailTip * 0.6, -24); ctx.stroke();
      ctx.fillStyle = darkFill; ctx.strokeStyle = edgeStroke; ctx.lineWidth = 1.25; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(-10, -21 - fbr); ctx.lineTo(10, -21 - fbr); ctx.lineTo(12, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = rgba(cPri, 0.5 * liveDim); ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.moveTo(-4, -14); ctx.lineTo(-4, 0); ctx.moveTo(4, -14); ctx.lineTo(4, 0); ctx.stroke();
      if (pose === 'glassTap' && cat.batReach > 0.05) {
        var lift = cat.batReach;
        ctx.strokeStyle = edgeStroke; ctx.lineWidth = 2.0; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(6, -14); ctx.lineTo(9, -18 - lift * 7); ctx.stroke();
        ctx.fillStyle = amberFill; ctx.beginPath(); ctx.arc(9, -18 - lift * 7, 2.6 + lift * 1.2, 0, Math.PI * 2); ctx.fill();
      }
      drawFrontCatHead(0, -26 - fbr, pose === 'headTilt' ? cat.headTiltVal : 0);
      ctx.restore(); return;
    }

    if (pose === 'nap') {
      var nbr = Math.sin(t * 0.026) * 1.25;
      ctx.fillStyle = darkFill; ctx.strokeStyle = edgeStroke; ctx.lineWidth = 1.25;
      ctx.beginPath(); ctx.moveTo(-18, 0); ctx.bezierCurveTo(-20, -14 - nbr, -4, -18 - nbr, 10, -14 - nbr); ctx.bezierCurveTo(18, -11, 20, -4, 17, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = cyanStroke; ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.moveTo(-13, -7 - nbr * 0.7); ctx.quadraticCurveTo(-2, -13 - nbr, 9, -9 - nbr * 0.6); ctx.stroke();
      ctx.fillStyle = darkFill; ctx.strokeStyle = edgeStroke; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(4, -3); ctx.lineTo(6, -13); ctx.lineTo(11, -10); ctx.lineTo(15, -14); ctx.lineTo(18, -6); ctx.lineTo(15, 0); ctx.lineTo(5, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = rgba(cSec, 0.72 * liveDim); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(10, -5); ctx.lineTo(15, -5); ctx.stroke();
      ctx.strokeStyle = cyanStroke; ctx.lineWidth = 1.5; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-16, -2); ctx.quadraticCurveTo(-6, 3, 6, -1); ctx.stroke();
      if (!isGhost) drawSantaHat(10, -11.5, 0.78, liveDim);
      ctx.restore(); return;
    }

    if (pose === 'stretch') {
      var s = cat.stretchProg, hipY = -15 - s * 7, chestY = -13 + s * 7;
      ctx.strokeStyle = cyanStroke; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-16, hipY); ctx.bezierCurveTo(-24, hipY - 12, -20 + Math.sin(t * 0.14) * 1.5, hipY - 24, -12, hipY - 26); ctx.stroke();
      ctx.strokeStyle = edgeStroke; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(-14, hipY + 3); ctx.lineTo(-16, 0); ctx.moveTo(8, chestY + 2); ctx.lineTo(22 + s * 5, 0); ctx.stroke();
      ctx.fillStyle = darkFill; ctx.strokeStyle = edgeStroke; ctx.lineWidth = 1.25; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-17, hipY); ctx.lineTo(-8, hipY - 4); ctx.lineTo(10, chestY - 2); ctx.lineTo(14, chestY + 3); ctx.lineTo(-10, hipY + 5); ctx.closePath(); ctx.fill(); ctx.stroke();
      drawCatHead(15 + s * 2, chestY - 3, 0.22 * s, s > 0.5, 0, isGhost, aMul);
      ctx.restore(); return;
    }

    if (pose === 'knead') {
      var lLift = Math.max(0, Math.sin(cat.kneadPhase)) * 5.2, rLift = Math.max(0, -Math.sin(cat.kneadPhase)) * 5.2, sway = Math.sin(cat.kneadPhase);
      ctx.strokeStyle = cyanStroke; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-15, -13); ctx.bezierCurveTo(-26, -15, -30, -24, -22 + cat.tailTip * 0.4, -28); ctx.stroke();
      ctx.strokeStyle = edgeStroke; ctx.lineWidth = 1.75; ctx.beginPath(); ctx.moveTo(-12, -10); ctx.lineTo(-14, 0); ctx.stroke();
      ctx.strokeStyle = rgba(cWire, 0.45 * liveDim); ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(9, -10); ctx.lineTo(13, -lLift); ctx.stroke();
      ctx.fillStyle = darkFill; ctx.strokeStyle = edgeStroke; ctx.lineWidth = 1.25; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-16, -13); ctx.lineTo(-8, -19 + sway * 0.4); ctx.lineTo(9, -18 - sway * 0.4); ctx.lineTo(14, -12); ctx.lineTo(10, -7); ctx.lineTo(-12, -8); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = cyanStroke; ctx.lineWidth = 0.95; ctx.beginPath(); ctx.moveTo(-11, -14); ctx.lineTo(9, -14); ctx.stroke();
      ctx.strokeStyle = edgeStroke; ctx.lineWidth = 1.85; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(10, -10); ctx.lineTo(14, -rLift); ctx.stroke();
      ctx.fillStyle = cyanStroke; ctx.beginPath(); ctx.arc(14, -rLift, 1.7, 0, Math.PI * 2); ctx.fill();
      drawCatHead(16, -20 + sway * 0.5, 0.14, true, 0, isGhost, aMul);
      ctx.restore(); return;
    }

    if (pose === 'sit' || pose === 'bat' || pose === 'headTilt' || pose === 'groom' || pose === 'yawn') {
      var br = Math.sin(t * 0.03) * 0.8 + (pose === 'yawn' ? cat.yawnProg * 1.8 : 0);
      var drapeDown = cat.surface === 'shelf';
      ctx.strokeStyle = cyanStroke; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-11, -3);
      if (drapeDown) ctx.bezierCurveTo(-22, -2, -24, 14, -18 + cat.tailTip * 0.65, 26);
      else ctx.bezierCurveTo(-24, -4, -28, -18, -20 + cat.tailTip * 0.65, -26);
      ctx.stroke();

      ctx.fillStyle = darkFill; ctx.strokeStyle = edgeStroke; ctx.lineWidth = 1.25; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(-14, -11); ctx.lineTo(-4 - (pose === 'yawn' ? cat.yawnProg * 2 : 0), -22 - br); ctx.lineTo(7, -23 - br); ctx.lineTo(10, -10); ctx.lineTo(9, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      if (!isGhost) { ctx.strokeStyle = rgba(cPri, 0.55 * liveDim); ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(-10, -10); ctx.lineTo(-2, -19 - br); ctx.lineTo(6, -19 - br); ctx.stroke(); }

      if (pose === 'bat' && cat.batReach > 0.02) {
        var rLen = 10 + cat.batReach * 15, px = 8 + Math.cos(cat.batAngle) * rLen, py = -15 + Math.sin(cat.batAngle) * rLen;
        ctx.strokeStyle = edgeStroke; ctx.lineWidth = 2.0; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(8, -15); ctx.quadraticCurveTo(8 + Math.cos(cat.batAngle) * rLen * 0.5, -16 + Math.sin(cat.batAngle) * rLen * 0.5 - 3, px, py); ctx.stroke();
        ctx.fillStyle = amberFill; ctx.beginPath(); ctx.arc(px, py, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      if (pose === 'groom') {
        var wipe = Math.sin(cat.groomPhase);
        drawCatHead(8, -25 - br, 0.28 + wipe * 0.08, true, 0, isGhost, aMul);
        ctx.strokeStyle = edgeStroke; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(8, -15); ctx.lineTo(14 + wipe * 2, -23 - wipe * 3.2); ctx.stroke();
        ctx.fillStyle = cyanStroke; ctx.beginPath(); ctx.arc(14 + wipe * 2, -23 - wipe * 3.2, 1.8, 0, Math.PI * 2); ctx.fill();
      } else if (pose === 'yawn') drawCatHead(7, -27 - br, -0.32 * cat.yawnProg, cat.yawnProg > 0.25, cat.yawnProg, isGhost, aMul);
      else if (pose === 'headTilt') drawCatHead(7, -27 - br, cat.headTiltVal, false, 0, isGhost, aMul);
      else drawCatHead(7, -27 - br, pose === 'bat' ? cat.batAngle * 0.22 : 0, false, 0, isGhost, aMul);
      ctx.restore(); return;
    }

    var isWalk = pose === 'walk' || pose === 'climbLeft', isRun = pose === 'run';
    var isCrouch = pose === 'crouch' || pose === 'wallStick', isJump = pose === 'jump';
    var bodyY = isCrouch ? -8.5 : isJump ? -14 : isRun ? -15 + Math.sin(cat.walkPhase * 2) * 1.8 : -14 + Math.sin(cat.walkPhase * 2) * 0.9;
    ctx.save(); ctx.translate(0, bodyY);
    var tailOff = isCrouch ? Math.sin(t * 0.24) * 4.5 : isJump ? -pitch * 22 + cat.tailTip * 0.5 : cat.tailTip;
    ctx.strokeStyle = cyanStroke; ctx.lineWidth = 1.75; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-16, -2);
    if (isJump || isRun) ctx.bezierCurveTo(-26, -2 + tailOff * 0.3, -34, -4 + tailOff * 0.7, -40, -2 + tailOff);
    else ctx.bezierCurveTo(-26, -6 + tailOff * 0.35, -32, -16 + tailOff * 0.7, -24, -22 + tailOff * 0.7);
    ctx.stroke();

    function drawLeg(hipX, hipY, phaseOff, isFront, isNear) {
      var swing = 0, lift = 0;
      if (isWalk || isRun) {
        var amp = isRun ? 9.5 : 6.0;
        swing = Math.sin(cat.walkPhase + phaseOff) * amp;
        lift = Math.max(0, -Math.cos(cat.walkPhase + phaseOff)) * (isRun ? 5.8 : 4.0);
      } else if (isJump) {
        if (pitch < -0.08) { swing = isFront ? 13 : -14; lift = isFront ? 7 : 4; }
        else if (pitch > 0.12) { swing = isFront ? 9 : -8; lift = isFront ? -1 : 6; }
        else { swing = isFront ? 11 : -11; lift = 5; }
      } else if (isCrouch) swing = isFront ? 5 : -5;
      var footX = hipX + swing, footY = -bodyY - lift;
      var kneeX = (hipX + footX) * 0.5 + (isFront ? 2.5 : -3.5), kneeY = (hipY + footY) * 0.5;
      ctx.strokeStyle = isNear ? edgeStroke : rgba(isGhost ? cPri : cWire, 0.4 * aMul);
      ctx.lineWidth = isNear ? 1.8 : 1.3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(hipX, hipY); ctx.lineTo(kneeX, kneeY); ctx.lineTo(footX, footY); ctx.stroke();
      if (!isGhost) { ctx.fillStyle = isNear ? cyanStroke : rgba(cPri, 0.35 * liveDim); ctx.beginPath(); ctx.arc(footX, footY, 1.5, 0, Math.PI * 2); ctx.fill(); }
    }
    drawLeg(-12, 2, Math.PI, false, false); drawLeg(11, 2, 0, true, false);
    ctx.fillStyle = darkFill; ctx.strokeStyle = edgeStroke; ctx.lineWidth = 1.25; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-17, -2); ctx.lineTo(-10, -7); ctx.lineTo(8, -7); ctx.lineTo(15, -2); ctx.lineTo(11, 4); ctx.lineTo(-9, 3); ctx.lineTo(-16, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
    if (!isGhost) { ctx.strokeStyle = cyanStroke; ctx.lineWidth = 1.0; ctx.beginPath(); ctx.moveTo(-12, -3.5); ctx.lineTo(10, -3.5); ctx.stroke(); }
    drawLeg(-12, 2, 0, false, true); drawLeg(11, 2, Math.PI, true, true);
    drawCatHead(17, isCrouch ? -6 : -9, isCrouch ? -0.1 : 0, false, 0, isGhost, aMul);
    ctx.restore(); ctx.restore();
  }

  // Zero-allocation 3D wireframe projection + batched path drawing!
  function drawMeshFast(mesh, r, rx, ry, cx, cy, baseA, nodes, colorArr) {
    if (baseA < 0.02) return;
    var cy1 = Math.cos(ry), sy1 = Math.sin(ry);
    var cx1 = Math.cos(rx), sx1 = Math.sin(rx);
    var verts = mesh.verts, proj = mesh.proj;
    for (var i = 0; i < verts.length; i++) {
      var v = verts[i];
      var x = v[0] * cy1 - v[2] * sy1;
      var z = v[0] * sy1 + v[2] * cy1;
      var y2 = v[1] * cx1 - z * sx1;
      var z2 = v[1] * sx1 + z * cx1;
      var p = 260 / (260 - z2 * r);
      proj[i].x = cx + x * r * p;
      proj[i].y = cy + y2 * r * p;
      proj[i].z = z2;
    }

    // Batch into 2 depth buckets (back dim + front bright) -> only 2 stroke() calls instead of 120!
    var edges = mesh.edges;
    ctx.lineWidth = 0.85;
    ctx.strokeStyle = rgba(colorArr, 0.16 * baseA * liveDim);
    ctx.beginPath();
    for (var ei = 0; ei < edges.length; ei++) {
      var a = proj[edges[ei][0]], b = proj[edges[ei][1]];
      if (a.z + b.z < 0) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    }
    ctx.stroke();

    ctx.strokeStyle = rgba(colorArr, 0.58 * baseA * liveDim);
    ctx.beginPath();
    for (var ej = 0; ej < edges.length; ej++) {
      var a2 = proj[edges[ej][0]], b2 = proj[edges[ej][1]];
      if (a2.z + b2.z >= 0) { ctx.moveTo(a2.x, a2.y); ctx.lineTo(b2.x, b2.y); }
    }
    ctx.stroke();

    if (nodes) {
      ctx.fillStyle = rgba(colorArr, 0.72 * baseA * liveDim);
      ctx.beginPath();
      for (var ni = 0; ni < proj.length; ni++) {
        if (proj[ni].z > -0.1) {
          ctx.moveTo(proj[ni].x + 1.3, proj[ni].y);
          ctx.arc(proj[ni].x, proj[ni].y, 1.3, 0, Math.PI * 2);
        }
      }
      ctx.fill();
    }
  }

  function drawChristmasTreeMesh(r, rx, ry, cx, cy, baseA) {
    if (baseA < 0.02) return;
    // Dedicated balanced projection using radial pre-tilt depth (zr) so top crown & bottom tier never dim out!
    var cy1 = Math.cos(ry), sy1 = Math.sin(ry);
    var cx1 = Math.cos(rx), sx1 = Math.sin(rx);
    var verts = treeMesh.verts, proj = treeMesh.proj;
    var treeCy = cy + 3;
    for (var i = 0; i < verts.length; i++) {
      var v = verts[i];
      var x = v[0] * cy1 - v[2] * sy1;
      var z = v[0] * sy1 + v[2] * cy1;
      var y2 = v[1] * cx1 - z * sx1;
      var z2 = v[1] * sx1 + z * cx1;
      var p = 260 / (260 - z2 * r);
      proj[i].x = cx + x * r * p;
      proj[i].y = treeCy + y2 * r * p;
      proj[i].z = z2;
      proj[i].zr = z;
    }

    var treeCol = coreFlash > 0.3 ? cSec : cPri;
    var edges = treeMesh.edges;
    // Back canopy ribs (visible depth separation, crisp even at night dim)
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = rgba(treeCol, 0.42 * baseA * liveDim);
    ctx.beginPath();
    for (var ei = 0; ei < edges.length; ei++) {
      var a = proj[edges[ei][0]], b = proj[edges[ei][1]];
      if (a.zr + b.zr < -0.02) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    }
    ctx.stroke();

    // Front canopy ribs + top crown (bright, sharp architectural frost-pine)
    ctx.lineWidth = 1.15;
    ctx.strokeStyle = rgba(treeCol, 0.92 * baseA * liveDim);
    ctx.beginPath();
    for (var ej = 0; ej < edges.length; ej++) {
      var a2 = proj[edges[ej][0]], b2 = proj[edges[ej][1]];
      if (a2.zr + b2.zr >= -0.02) { ctx.moveTo(a2.x, a2.y); ctx.lineTo(b2.x, b2.y); }
    }
    ctx.stroke();

    // Trunk & glowing pedestal base in crisp Champagne Gold
    var tEdges = treeMesh.trunkEdges;
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = rgba(XMAS_GOLD, 0.82 * baseA * liveDim);
    ctx.beginPath();
    for (var ti = 0; ti < tEdges.length; ti++) {
      var ta = proj[tEdges[ti][0]], tb = proj[tEdges[ti][1]];
      ctx.moveTo(ta.x, ta.y); ctx.lineTo(tb.x, tb.y);
    }
    ctx.stroke();

    // Twinkling micro ornament jewels on front-facing canopy rims
    var orns = treeMesh.ornaments;
    for (var oi = 0; oi < orns.length; oi++) {
      var o = orns[oi];
      var pt = proj[o.idx];
      if (pt.zr > -0.18) {
        var twk = 0.45 + 0.55 * Math.sin(t * 0.055 + o.phase);
        var col = o.kind === 0 ? XMAS_GOLD : (o.kind === 1 ? XMAS_RUBY : XMAS_FROST);
        drawGlowDot(pt.x, pt.y, 1.8 + twk * 0.5, col, baseA * (0.68 + twk * 0.32) * liveDim);
      }
    }

    // Crowning 8-point holographic champagne-gold star
    var st = proj[treeMesh.starIdx];
    var pulseS = 1 + Math.sin(t * 0.05) * 0.14;
    var sLong = 8.4 * pulseS, sShort = 4.2 * pulseS;
    ctx.save();
    ctx.translate(st.x, st.y);
    ctx.strokeStyle = rgba(XMAS_GOLD, 0.96 * baseA * liveDim);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(-sLong, 0); ctx.lineTo(sLong, 0);
    ctx.moveTo(0, -sLong); ctx.lineTo(0, sLong);
    ctx.moveTo(-sShort, -sShort); ctx.lineTo(sShort, sShort);
    ctx.moveTo(-sShort, sShort); ctx.lineTo(sShort, -sShort);
    ctx.stroke();
    drawGlowDot(0, 0, 2.4, XMAS_GOLD, 0.98 * baseA * liveDim);
    ctx.restore();
  }

  function stepAndDrawSnow(dt) {
    if (xmasAlpha < 0.02) return;
    snowGust *= Math.pow(0.975, dt);
    var gustVx = snowGust * 1.45;
    var catSpeed = Math.abs(cat.vx) + Math.abs(cat.vy);

    ctx.lineWidth = 0.85;
    for (var i = 0; i < snowflakes.length; i++) {
      var f = snowflakes[i];
      var sway = Math.sin(t * 0.018 + f.phase) * 0.22;
      f.x += (f.vx + sway + gustVx) * dt;
      f.y += (f.vy + snowGust * 0.28) * dt;
      f.rot += (f.vrot + snowGust * 0.03) * dt;

      // Subtle wake swirl when NEKO-01 jumps or runs past snowflakes
      if (catSpeed > 1.2) {
        var ddx = f.x - cat.x, ddy = f.y - (cat.y - 14);
        var d2 = ddx * ddx + ddy * ddy;
        if (d2 < 784 && d2 > 4) {
          var inv = 1 / Math.sqrt(d2);
          f.x += ddx * inv * 0.65 * dt;
          f.y += ddy * inv * 0.45 * dt;
        }
      }

      if (f.y >= FLOOR_Y - 2) {
        f.y = PAD + 3;
        f.x = PAD + 8 + Math.random() * (W - PAD * 2 - 16);
      } else if (f.x < PAD + 4) {
        f.x = W - PAD - 6;
      } else if (f.x > W - PAD - 4) {
        f.x = PAD + 6;
      }

      var fa = f.alpha * xmasAlpha * liveDim;
      if (f.kind === 1) {
        var cr = f.r;
        ctx.strokeStyle = rgba(XMAS_FROST, fa * 0.82);
        ctx.beginPath();
        for (var k = 0; k < 3; k++) {
          var ang = f.rot + k * 1.0471975;
          var cx2 = Math.cos(ang) * cr, sy2 = Math.sin(ang) * cr;
          ctx.moveTo(f.x - cx2, f.y - sy2);
          ctx.lineTo(f.x + cx2, f.y + sy2);
        }
        ctx.stroke();
      } else {
        ctx.fillStyle = rgba(XMAS_FROST, fa * 0.72);
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Precompute static polar dial tick coordinates & waveform LUT (zero trig per frame!)
  var POLAR_TICKS = [];
  for (var pti = 0; pti < 36; pti++) {
    var ptAng = (pti / 36) * Math.PI * 2;
    var ptMaj = pti % 3 === 0;
    var ptR1 = ptMaj ? 84 : 88, ptR2 = ptMaj ? 94 : 91.5;
    var ptCos = Math.cos(ptAng), ptSin = Math.sin(ptAng);
    POLAR_TICKS.push([ptCos * ptR1, ptSin * ptR1, ptCos * ptR2, ptSin * ptR2]);
  }
  var WAVE_LEN = 244;
  var WAVE_LUT = [];
  for (var wli = 0; wli <= WAVE_LEN; wli += 4) {
    var wNorm = wli / WAVE_LEN;
    var wEnv = Math.sin(wNorm * Math.PI);
    WAVE_LUT.push({ wx: wli, norm: wNorm, env: wEnv, env2: wEnv * wEnv, k1: wli * 0.075, k2: wli * 0.14 });
  }

  // Cached text & clock layout (avoids slow Android WebView Skia measureText() calls every frame!)
  var CLOCK_FONT = '500 64px ui-monospace, "SF Mono", Menlo, monospace';
  var MAIN_FONT = '500 13.5px ui-monospace, "PingFang SC", sans-serif';
  var lastClockCheckMs = -1000;
  var cachedHour = 12;
  var cachedClockKey = '';
  var cachedClockChars = ['0', '0', ':', '0', '0'];
  var cachedClockWidths = [38, 38, 38, 38, 38];

  var cachedWrapKey = '';
  var cachedWrapLines = [''];
  var cachedWrapWidth0 = 0;

  function updateClockCache(nowMs) {
    if (nowMs - lastClockCheckMs < 500) return;
    lastClockCheckMs = nowMs;
    var nowD = new Date();
    cachedHour = nowD.getHours();
    var hh = String(cachedHour).padStart(2, '0');
    var mm = String(nowD.getMinutes()).padStart(2, '0');
    var key = hh + ':' + mm;
    if (key !== cachedClockKey) {
      cachedClockKey = key;
      cachedClockChars = [hh[0], hh[1], ':', mm[0], mm[1]];
      ctx.font = CLOCK_FONT;
      for (var i = 0; i < 5; i++) {
        cachedClockWidths[i] = ctx.measureText(cachedClockChars[i]).width;
      }
    }
  }

  function wrapLinesCached(str, maxW, font) {
    if (str === cachedWrapKey) return cachedWrapLines;
    cachedWrapKey = str;
    ctx.font = font;
    var wFull = ctx.measureText(str).width;
    if (wFull <= maxW) {
      cachedWrapLines = [str];
      cachedWrapWidth0 = wFull;
      return cachedWrapLines;
    }
    var out = [], cur = '';
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (ctx.measureText(cur + ch).width > maxW && cur.length > 0) {
        out.push(cur);
        cur = ch;
        if (out.length === 2) break;
      } else {
        cur += ch;
      }
    }
    if (cur && out.length < 2) out.push(cur);
    cachedWrapLines = out;
    cachedWrapWidth0 = ctx.measureText(out[0] || '').width;
    return cachedWrapLines;
  }

  function getCircadianDim() {
    if (hostState.mode === 'sleep') return 0.36;
    if (!hostState.connected && getSavedHost()) return 0.56;
    if (cachedHour >= 23 || cachedHour < 7) return 0.68;
    if (cachedHour >= 19) return 0.88;
    return 1.0;
  }

  // --- Locked 60fps VSync Render Loop (30fps only in explicit sleep mode) ---
  var lastFrameMs = 0;
  function tick(nowMs) {
    requestAnimationFrame(tick);
    if (document.hidden) { lastFrameMs = nowMs; return; }

    var isSleepMode = hostState.mode === 'sleep';
    if (isSleepMode && lastFrameMs && (nowMs - lastFrameMs) < 28) return; // Clean 30fps in sleep mode

    var rawDt = lastFrameMs ? (nowMs - lastFrameMs) / 16.6667 : 1.0;
    lastFrameMs = nowMs;
    var dt = Math.min(2.0, Math.max(0.25, rawDt));

    updateClockCache(nowMs);
    t += dt;

    // Color & intensity interpolation
    var pal = PALETTES[hostState.palette] || PALETTES.cyanAmber;
    var targetSec = ACCENT_MAP[hostState.accent] || pal.secondary;
    for (var ci = 0; ci < 3; ci++) {
      cPri[ci] = lerp(cPri[ci], pal.primary[ci], Math.min(1, 0.05 * dt));
      cSec[ci] = lerp(cSec[ci], targetSec[ci], Math.min(1, 0.05 * dt));
      cWire[ci] = lerp(cWire[ci], pal.wire[ci], Math.min(1, 0.05 * dt));
    }
    liveDim = lerp(liveDim, getCircadianDim(), Math.min(1, 0.03 * dt));
    liveInt = lerp(liveInt, hostState.intensity, Math.min(1, 0.05 * dt));
    xmasAlpha = lerp(xmasAlpha, hostState.theme === 'christmas' ? 1 : 0, Math.min(1, 0.035 * dt));
    shiftX = lerp(shiftX, targetShiftX, Math.min(1, 0.05 * dt));
    shiftY = lerp(shiftY, targetShiftY, Math.min(1, 0.05 * dt));

    // Autonomous 60-second 3D core shape morphing
    if (hostState.coreShape === 'auto' && nowMs - shapeSwitchMs > 60000) {
      shapeSwitchMs = nowMs;
      autoShapeIdx = (autoShapeIdx + 1) % SHAPES.length;
    }
    var activeShape = hostState.coreShape === 'auto'
      ? (hostState.theme === 'christmas' ? 'tree' : SHAPES[autoShapeIdx])
      : hostState.coreShape;
    for (var si = 0; si < ALL_SHAPES.length; si++) {
      var sn = ALL_SHAPES[si];
      shapeAlphas[sn] = lerp(shapeAlphas[sn], sn === activeShape ? 1 : 0, Math.min(1, 0.04 * dt));
    }

    // Sphere spring response
    var ringLoadY = cat.surface === 'ring' ? (cat.pose === 'nap' ? 6 + Math.sin(t * 0.026) * 1.4 : 5) : 0;
    var ringLoadX = cat.surface === 'ring' ? Math.cos(cat.ringAngle) * 4.5 : 0;
    coreVelX = (coreVelX + (ringLoadX - coreOffX) * 0.065) * Math.pow(0.86, dt);
    coreVelY = (coreVelY + (ringLoadY - coreOffY) * 0.065) * Math.pow(0.86, dt);
    coreOffX += coreVelX * dt; coreOffY += coreVelY * dt;
    coreSpinBoost *= Math.pow(0.96, dt); coreFlash *= Math.pow(0.95, dt);
    pulseRing *= Math.pow(0.96, dt); clockGlitch *= Math.pow(0.95, dt);
    waveBounce *= Math.pow(0.962, dt); screenShake *= Math.pow(0.84, dt);
    for (var di = 0; di < 5; di++) {
      digitTilt[di] = lerp(digitTilt[di], digitTiltTarget[di], Math.min(1, 0.14 * dt));
      digitDip[di] *= Math.pow(0.88, dt);
    }
    if (!cat.curStep || cat.curStep.type !== 'compressWave') waveWeight *= Math.pow(0.88, dt);

    // Pet terminal typewriter & post-typing dwell
    if (petTerminal) {
      if (petTerminal.typed < petTerminal.text.length) {
        petTerminal.typed = Math.min(petTerminal.text.length, petTerminal.typed + 0.45 * dt);
      } else if (!petTerminal.persistent) {
        petTerminal.holdLeft -= dt;
        petTerminal.fade = petTerminal.holdLeft < 48 ? Math.max(0, petTerminal.holdLeft / 48) : 1;
        if (petTerminal.holdLeft <= 0) clearPetTerminal();
      }
    }

    // Advance & expire host TTL overlay locally (immune to Mac vs Phone clock skew!)
    if (hostState.hostOverlay) {
      var hov = hostState.hostOverlay;
      if (hov.typed < hov.text.length) {
        hov.typed = Math.min(hov.text.length, hov.typed + 0.55 * dt);
      }
      var remMs = hov.localExpiresAt - Date.now();
      if (remMs <= 0) {
        hostState.hostOverlay = null;
      } else {
        hov.fade = remMs < 800 ? Math.max(0, remMs / 800) : 1;
        hov.progress = Math.max(0, Math.min(1, remMs / hov.totalMs));
      }
    }

    var baseSpin = isSleepMode ? 0.0008 : (0.0018 + liveInt * 0.0022);
    rotY += (baseSpin + coreSpinBoost) * dt;
    rotX = 0.35 + Math.sin(t * 0.0035) * 0.14 + coreOffY * 0.02;

    stepCat(dt);

    // === RENDER ===
    ctx.drawImage(bgCanvas, 0, 0, W, H);

    ctx.save();
    var shkX = screenShake > 0.15 ? (Math.random() - 0.5) * screenShake : 0;
    var shkY = screenShake > 0.15 ? (Math.random() - 0.5) * screenShake : 0;
    ctx.translate(shiftX + shkX, shiftY + shkY);

    var cx = CORE_X + coreOffX, cy = CORE_Y + coreOffY;

    // Bottom catwalk rail & reactive ticks
    ctx.strokeStyle = rgba(cPri, 0.22 * liveDim);
    ctx.lineWidth = 0.85;
    ctx.beginPath(); ctx.moveTo(PAD, FLOOR_Y); ctx.lineTo(W - PAD, FLOOR_Y); ctx.stroke();

    ctx.strokeStyle = rgba(cWire, 0.15 * liveDim);
    ctx.beginPath();
    for (var rxT = PAD + 16; rxT < W - PAD - 16; rxT += 16) {
      var th = rxT % 64 === 0 ? 5 : 2.5;
      ctx.moveTo(rxT, FLOOR_Y); ctx.lineTo(rxT, FLOOR_Y - th);
    }
    ctx.stroke();

    // Subtle corner micro labels
    ctx.fillStyle = rgba(cWire, 0.28 * liveDim);
    ctx.font = '500 8.5px ui-monospace, monospace';
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText(xmasAlpha > 0.5 ? 'DDO-PET // XMAS ❄' : 'DDO-PET // 18:9', PAD + 8, PAD + 7);
    ctx.textAlign = 'right';
    ctx.fillText(hostState.connected ? 'LAN ●' : 'LOCAL ○', W - PAD - 8, PAD + 7);

    // Polar Dial
    ctx.save(); ctx.translate(cx, cy);
    ctx.strokeStyle = rgba(cWire, 0.14 * liveDim); ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(0, 0, 74, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = rgba(cat.surface === 'ring' || coreFlash > 0.2 ? cSec : cPri, (0.24 + coreFlash * 0.4) * liveDim);
    ctx.beginPath(); ctx.arc(0, 0, RING_R, 0, Math.PI * 2); ctx.stroke();

    var a1 = t * 0.0015;
    ctx.strokeStyle = rgba(cSec, 0.62 * liveDim); ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.arc(0, 0, RING_R + 6, a1, a1 + 0.62); ctx.stroke();
    ctx.strokeStyle = rgba(cPri, 0.52 * liveDim);
    ctx.beginPath(); ctx.arc(0, 0, RING_R + 6, a1 + Math.PI, a1 + Math.PI + 0.62); ctx.stroke();

    // Batched polar ticks (precomputed coordinates, only 1 stroke call!)
    ctx.strokeStyle = rgba(coreFlash > 0.25 ? cSec : cWire, 0.24 * liveDim);
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    for (var ti = 0; ti < 36; ti++) {
      var tk = POLAR_TICKS[ti];
      ctx.moveTo(tk[0], tk[1]);
      ctx.lineTo(tk[2], tk[3]);
    }
    ctx.stroke();
    ctx.restore();

    // 3D Core Shapes (Geodesic / Gyro / Lattice)
    var r = 57 + Math.sin(t * 0.022) * (1.2 + liveInt * 2.0) + coreFlash * 3;
    if (shapeAlphas.geodesic > 0.02) {
      drawMeshFast(geodesicOuter, r, rotX, rotY, cx, cy, shapeAlphas.geodesic, true, coreFlash > 0.3 ? cSec : cWire);
      drawMeshFast(innerCore, r * 0.48, -rotX * 0.85, -rotY * 1.45, cx, cy, shapeAlphas.geodesic * 1.15, false, cPri);
    }
    if (shapeAlphas.gyro > 0.02) {
      for (var gi = 0; gi < gyroRings.length; gi++) {
        var mult = gi % 2 === 0 ? 1 : -1.2;
        drawMeshFast(gyroRings[gi], r * (0.98 - gi * 0.14), rotX * (gi + 1) * 0.5, rotY * mult, cx, cy, shapeAlphas.gyro, false, gi === 1 ? cSec : cWire);
      }
      drawMeshFast(innerCore, r * 0.36, rotX, -rotY * 1.6, cx, cy, shapeAlphas.gyro * 1.15, true, cPri);
    }
    if (shapeAlphas.lattice > 0.02) {
      drawMeshFast(latticeMesh, r * 0.96, rotX * 0.9, rotY * 0.9, cx, cy, shapeAlphas.lattice, true, cWire);
      drawMeshFast(innerCore, r * 0.42, -rotX, rotY * 1.5, cx, cy, shapeAlphas.lattice * 0.95, false, cPri);
    }
    if (shapeAlphas.tree > 0.02) {
      var treeRx = 0.18 + Math.sin(t * 0.003) * 0.05 + coreOffY * 0.012;
      drawChristmasTreeMesh(r * 1.02, treeRx, rotY * 1.15, cx, cy, shapeAlphas.tree);
    }

    if (pulseRing > 0.02) {
      ctx.strokeStyle = rgba(cSec, pulseRing * 0.7 * liveDim); ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.arc(cx, cy, 56 + (1 - pulseRing) * 58, 0, Math.PI * 2); ctx.stroke();
    }

    // Per-Digit Clock (zero measureText per frame)
    var rx = 310;
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = CLOCK_FONT;
    var charX = rx;
    for (var ki = 0; ki < 5; ki++) {
      var ch = cachedClockChars[ki];
      var cw = cachedClockWidths[ki];
      var tilt = digitTilt[ki], dip = digitDip[ki];
      if (Math.abs(tilt) > 0.003 || Math.abs(dip) > 0.05 || clockGlitch > 0.08) {
        ctx.save(); ctx.translate(charX + cw * 0.5, 134 + dip); ctx.rotate(tilt);
        if (clockGlitch > 0.08 && ki >= 3) {
          ctx.fillStyle = rgba(cPri, 0.55 * clockGlitch * liveDim); ctx.fillText(ch, -cw * 0.5 - 2, 0);
          ctx.fillStyle = rgba(cSec, 0.55 * clockGlitch * liveDim); ctx.fillText(ch, -cw * 0.5 + 2, 0);
        }
        ctx.fillStyle = Math.abs(tilt) > 0.04 ? rgba(cSec, 0.96 * liveDim) : 'rgba(240, 246, 252, ' + (0.96 * liveDim).toFixed(2) + ')';
        ctx.fillText(ch, -cw * 0.5, 0);
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(240, 246, 252, ' + (0.96 * liveDim).toFixed(2) + ')';
        ctx.fillText(ch, charX, 134);
      }
      charX += cw;
    }

    // Right-Side Terminal Readout Priority:
    // 1) Persistent/forced Pet Takeover (offline/headpat) -> 2) Host TTL Message -> 3) Autonomous Pet Chatter -> 4) Host Base
    var hostOv = hostState.hostOverlay;
    var ov = (petTerminal && (petTerminal.persistent || petTerminal.forced || !hostOv)) ? petTerminal : null;
    var activeToneColor = ov ? (ov.tone === 'cyan' ? cPri : cSec)
                        : hostOv ? (ACCENT_MAP[hostOv.accent] || cPri) : cSec;

    ctx.strokeStyle = rgba(ov || hostOv || cat.surface === 'shelf' ? activeToneColor : cWire, (ov || hostOv || cat.surface === 'shelf' ? 0.52 : 0.2) * liveDim);
    ctx.lineWidth = ov || hostOv || cat.surface === 'shelf' ? 1.15 : 0.8;
    ctx.beginPath(); ctx.moveTo(rx, SHELF_Y); ctx.lineTo(rx + 244, SHELF_Y); ctx.stroke();

    var dispLabel = ov ? ov.label : (hostOv ? hostOv.label : hostState.label);
    var dispFull  = ov ? ov.text  : (hostOv ? hostOv.text  : hostState.text);
    var dispShown = ov ? dispFull.slice(0, Math.floor(ov.typed))
                  : hostOv ? dispFull.slice(0, Math.floor(hostOv.typed)) : dispFull;
    var showCaret = (ov && ov.typed < dispFull.length) || (!ov && hostOv && hostOv.typed < dispFull.length);
    var txtAlpha  = (ov ? ov.fade : (hostOv ? hostOv.fade : 1)) * liveDim;

    ctx.save();
    ctx.globalAlpha = txtAlpha;
    ctx.fillStyle = (ov || hostOv) ? rgba(activeToneColor, 0.95) : 'rgba(176, 194, 212, 0.8)';
    ctx.font = '500 11px ui-monospace, monospace';
    ctx.fillText(dispLabel, rx, 170);

    var wrapped = wrapLinesCached(dispShown + (showCaret ? '▋' : ''), 242, MAIN_FONT);

    if (ov && ov.prevLine && wrapped.length === 1) {
      ctx.fillStyle = 'rgba(182, 198, 216, 0.46)';
      ctx.font = '400 11.5px ui-monospace, "PingFang SC", sans-serif';
      ctx.fillText(ov.prevLine.slice(0, 24), rx, 188);
      ctx.fillStyle = 'rgba(244, 249, 255, 0.98)';
      ctx.font = MAIN_FONT;
      ctx.fillText(wrapped[0], rx, 206);
    } else if (wrapped.length === 2) {
      ctx.fillStyle = 'rgba(244, 249, 255, 0.98)';
      ctx.font = MAIN_FONT;
      ctx.fillText(wrapped[0], rx, 189);
      ctx.fillText(wrapped[1], rx, 207);
    } else {
      ctx.fillStyle = (ov || hostOv) ? 'rgba(244, 249, 255, 0.98)' : 'rgba(232, 240, 248, 0.94)';
      ctx.font = MAIN_FONT;
      ctx.fillText(wrapped[0], rx, 195);
      if (!ov && !hostOv) {
        drawGlowDot(rx + Math.min(cachedWrapWidth0, 224) + 11, 190.5, 3.2, activeToneColor, (0.65 + 0.35 * Math.sin(t * 0.035)) * liveDim);
      }
    }

    if (ov && !ov.persistent) {
      ctx.fillStyle = rgba(activeToneColor, 0.42);
      ctx.fillRect(rx, 215, 244 * Math.max(0, ov.holdLeft / ov.maxHold), 1.5);
    } else if (!ov && hostOv) {
      ctx.fillStyle = rgba(activeToneColor, 0.48);
      ctx.fillRect(rx, 215, 244 * Math.max(0, hostOv.progress), 1.5);
    }
    ctx.restore();

    // Elastic Dual-Track Waveform (LUT-accelerated 60fps)
    var waveAmp = isSleepMode ? 0.5 : (1.2 + liveInt * 9.5) * (0.75 + 0.25 * Math.sin(t * 0.014));
    var hasWeight = waveWeight > 0.1, hasBounce = waveBounce > 0.2;
    var t1 = t * 0.042, t2 = t * 0.028, t3 = t * 0.28;
    var drawWave = function (colorArr, phaseOff, ampScale, width) {
      ctx.strokeStyle = rgba(colorArr, 0.58 * liveDim);
      ctx.lineWidth = width;
      ctx.beginPath();
      var amp = waveAmp * ampScale;
      for (var wi = 0; wi < WAVE_LUT.length; wi++) {
        var wp = WAVE_LUT[wi];
        var yOff = (Math.sin(wp.k1 - t1 + phaseOff) * 0.6 + Math.sin(wp.k2 + t2) * 0.4) * amp * wp.env2;
        if (hasWeight || hasBounce) {
          var dNorm = Math.abs(wp.norm - waveWeightX);
          if (hasWeight) yOff += waveWeight * Math.exp(-dNorm * 6.0) * wp.env;
          if (hasBounce) yOff += Math.sin(t3 - dNorm * 14 + phaseOff) * waveBounce * Math.exp(-dNorm * 5.8) * wp.env;
        }
        if (wi === 0) ctx.moveTo(rx + wp.wx, WAVE_Y + yOff); else ctx.lineTo(rx + wp.wx, WAVE_Y + yOff);
      }
      ctx.stroke();
    };
    drawWave(cPri, 0, 1.0, 1.2);
    if (!isSleepMode) drawWave(cSec, 1.4, 0.6, 0.8);

    // Atmospheric drifting snowflakes (pluggable Christmas theme)
    stepAndDrawSnow(dt);

    // Jump Afterimages
    for (var gi2 = ghostTrail.length - 1; gi2 >= 0; gi2--) {
      var gh = ghostTrail[gi2];
      gh.alpha *= Math.pow(0.9, dt);
      drawCatSilhouette(gh.x, gh.y, gh.dir, 'jump', gh.pitch, gh.surfRot, 1, 1, gh.alpha);
      if (gh.alpha < 0.03) ghostTrail.splice(gi2, 1);
    }

    drawCatSilhouette(cat.x, cat.y, cat.dir, cat.pose, cat.airPitch, cat.surfRot, cat.squashX, cat.squashY, 1.0);

    // Foreground Effects
    for (var fi2 = effects.length - 1; fi2 >= 0; fi2--) {
      var ef = effects[fi2];
      if (ef.type === 'glass' || ef.type === 'touchRing') {
        ef.r += 1.3 * dt; ef.alpha *= Math.pow(0.93, dt);
        ctx.strokeStyle = rgba(ef.type === 'touchRing' ? cSec : cPri, ef.alpha * liveDim);
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(ef.x, ef.y, ef.r, 0, Math.PI * 2); ctx.stroke();
      } else if (ef.type === 'ripple') {
        ef.r += (ef.small ? 0.55 : 1.05) * dt; ef.alpha *= Math.pow(0.92, dt);
        ctx.save(); ctx.translate(ef.x, ef.y); ctx.rotate(ef.rot || 0);
        ctx.strokeStyle = rgba(ef.small ? cPri : cSec, ef.alpha * liveDim); ctx.lineWidth = ef.small ? 1.0 : 1.2;
        ctx.beginPath(); ctx.ellipse(0, 0, ef.r, ef.r * 0.28, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      } else if (ef.type === 'spark') {
        ef.r += 0.85 * dt; ef.alpha *= Math.pow(0.9, dt);
        ctx.strokeStyle = rgba(cSec, ef.alpha * liveDim); ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(ef.x, ef.y, ef.r, 0, Math.PI * 2); ctx.stroke();
      }
      if (ef.alpha < 0.03) effects.splice(fi2, 1);
    }

    for (var ji = joySparks.length - 1; ji >= 0; ji--) {
      var jp = joySparks[ji];
      jp.y += jp.vy * dt; jp.alpha -= 0.015 * dt;
      ctx.save(); ctx.translate(jp.x, jp.y); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = rgba(cSec, Math.max(0, jp.alpha) * liveDim);
      ctx.fillRect(-jp.s * 0.5, -jp.s * 0.5, jp.s, jp.s);
      ctx.restore();
      if (jp.alpha <= 0) joySparks.splice(ji, 1);
    }

    for (var zi = zzzParticles.length - 1; zi >= 0; zi--) {
      var zp = zzzParticles[zi];
      zp.y -= 0.22 * dt; zp.x += Math.sin(t * 0.03 + zp.phase) * 0.14 * dt; zp.alpha -= 0.005 * dt;
      ctx.fillStyle = rgba(cPri, Math.max(0, zp.alpha) * liveDim);
      ctx.font = '500 ' + Math.round(zp.size) + 'px ui-monospace, monospace';
      ctx.fillText('z', zp.x, zp.y);
      if (zp.alpha <= 0) zzzParticles.splice(zi, 1);
    }

    ctx.restore();
  }

  // --- Direct Screen Touch (Local Headpat + Finger-Look) ---
  canvas.addEventListener('click', function (e) {
    var rect = canvas.getBoundingClientRect();
    var mx = ((e.clientX - rect.left) / rect.width) * W;
    var my = ((e.clientY - rect.top) / rect.height) * H;
    spawnTouchTarget(mx, my);

    if (Math.hypot(mx - cat.x, my - (cat.y - 16)) < 42) {
      requestCue('headpat');
      return;
    }
    if (hostState.mode !== 'sleep') {
      cat.dir = mx >= cat.x ? 1 : -1;
      cat.earTwitch = 1.0;
      if (my > 225 && cat.surface === 'floor' && (!cat.curStep || cat.curStep.type === 'sit')) {
        var clampedX = Math.max(54, Math.min(W - 54, mx));
        cat.queue = [{ type: 'walk', toX: clampedX }, { type: 'headTilt', dur: 85 }];
        cat.curStep = null;
      }
    }
  });

  // --- Host Connection Management (SSE with Seamless Offline Fallback) ---
  var STORAGE_KEY = 'ddo_pet_host';
  var es = null;
  var reconnectTimer = null;
  var connStatusText = '等待连接';

  function getNativeBridge() {
    return window.DdoPetNative || window.DdoOrbNative || null;
  }

  function hasNativeSseBridge() {
    try {
      var nb = getNativeBridge();
      return !!(nb && typeof nb.hasNativeSse === 'function' && nb.hasNativeSse());
    } catch (_) { return false; }
  }

  function setConnDiagnostic(connected, msg) {
    connStatusText = msg || (connected ? '已连接' : '未连接');
    var stEl = document.getElementById('cfgStatus');
    if (stEl) {
      stEl.textContent = '状态: ' + connStatusText;
      stEl.style.color = connected ? '#58C99A' : '#E5A446';
    }
  }

  function onNativeStatus(connected, detail) {
    var wasConnected = hostState.connected;
    hostState.connected = !!connected;
    setConnDiagnostic(hostState.connected, detail);
    if (hostState.connected) {
      if (petTerminal && petTerminal.persistent) clearPetTerminal();
      if (!wasConnected && cat.pose === 'nap') requestCue('reconnectWake');
    } else if (wasConnected) {
      requestCue('offlineSleep');
    }
  }
  window.DdoPetOnNativeStatus = onNativeStatus;
  window.DdoOrbOnNativeStatus = onNativeStatus;

  function onNativeEvent(eventType, jsonStr) {
    hostState.connected = true;
    setConnDiagnostic(true, '已连接 ' + getSavedHost());
    if (petTerminal && petTerminal.persistent) clearPetTerminal();
    try {
      applyServerPayload(JSON.parse(jsonStr));
    } catch (_) {}
  }
  window.DdoPetOnNativeEvent = onNativeEvent;
  window.DdoOrbOnNativeEvent = onNativeEvent;

  function normalizeHost(raw) {
    var s = String(raw || '').trim().replace(/\/+$/, '');
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    // Append default port 27182 if no port specified
    if (!/:\d+$/.test(s)) s += ':27182';
    return s;
  }

  function getSavedHost() {
    if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
      return window.location.origin;
    }
    try {
      var nb = getNativeBridge();
      if (nb && typeof nb.getHost === 'function') {
        var nh = nb.getHost();
        if (nh) return normalizeHost(nh);
      }
    } catch (_) {}
    try {
      var stored = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('ddo_orb_host') || '';
      if (stored) return normalizeHost(stored);
    } catch (_) {}
    return '';
  }

  function saveHost(val) {
    var norm = normalizeHost(val);
    try { localStorage.setItem(STORAGE_KEY, norm); } catch (_) {}
    try {
      var nb = getNativeBridge();
      if (nb && typeof nb.setHost === 'function') {
        nb.setHost(norm);
      }
    } catch (_) {}
    return norm;
  }

  function applyServerPayload(payload) {
    if (!payload) return;
    var snap = payload.snapshot;
    if (snap && snap.base) {
      var prevMode = hostState.mode;
      hostState.mode = snap.base.mode || 'focus';
      hostState.label = snap.base.label || 'LINK // ACTIVE';
      hostState.text = snap.base.text || 'STATUS: DEEP WORK';
      hostState.accent = snap.base.accent || 'amber';
      hostState.palette = snap.base.palette || 'cyanAmber';
      hostState.theme = snap.base.theme || 'default';
      hostState.intensity = Number(snap.base.intensity || 0.45);
      hostState.coreShape = snap.base.coreShape || 'auto';
      hostState.dwellSeconds = Number(snap.base.dwellSeconds || 9);

      if (snap.overlay) {
        var remMs = snap.overlay.remainingMs != null
          ? Number(snap.overlay.remainingMs)
          : Math.max(0, Number(snap.overlay.ttl || 20) * 1000);
        if (remMs > 0) {
          var prevOv = hostState.hostOverlay;
          var isSame = prevOv && prevOv.createdAt === snap.overlay.createdAt && prevOv.text === snap.overlay.text;
          var totalMs = Number(snap.overlay.totalMs || (snap.overlay.ttl || 20) * 1000);
          hostState.hostOverlay = {
            label: snap.overlay.label || 'MAC // DISPATCH',
            text: snap.overlay.text || '',
            accent: snap.overlay.accent || 'cyan',
            createdAt: snap.overlay.createdAt || Date.now(),
            totalMs: Math.max(1000, totalMs),
            localExpiresAt: Date.now() + remMs,
            typed: isSame ? prevOv.typed : 0,
            fade: 1,
            progress: Math.max(0, Math.min(1, remMs / Math.max(1000, totalMs)))
          };
          if (!isSame && petTerminal && !petTerminal.persistent) {
            clearPetTerminal();
          }
        } else {
          hostState.hostOverlay = null;
        }
      } else {
        hostState.hostOverlay = null;
      }

      if (hostState.mode === 'sleep' && prevMode !== 'sleep') {
        requestCue('sleepMode');
      } else if (prevMode === 'sleep' && hostState.mode !== 'sleep') {
        requestCue('reconnectWake');
      }
    }
    if (payload.pulse) {
      pulseRing = 1.0;
      coreFlash = 0.65;
      if (hostState.theme === 'christmas') snowGust = Math.max(snowGust, 0.55);
    }
    if (payload.cue) {
      requestCue(payload.cue);
    }
  }

  function connectHost() {
    if (hasNativeSseBridge()) {
      var saved = getSavedHost();
      if (saved) setConnDiagnostic(hostState.connected, hostState.connected ? ('已连接 ' + saved) : ('正在连接 ' + saved + ' ...'));
      else setConnDiagnostic(false, '未设置 Mac 地址');
      return;
    }

    if (es) { try { es.close(); } catch (_) {} es = null; }
    clearTimeout(reconnectTimer);

    var baseUrl = getSavedHost();
    if (!baseUrl) {
      hostState.connected = false;
      setConnDiagnostic(false, '未设置 Mac 地址');
      return;
    }

    try {
      setConnDiagnostic(false, '正在连接 ' + baseUrl + ' ...');
      es = new EventSource(baseUrl + '/events');
      var wasOffline = !hostState.connected;

      es.addEventListener('init', function (ev) {
        hostState.connected = true;
        setConnDiagnostic(true, '已连接 ' + baseUrl);
        if (petTerminal && petTerminal.persistent) clearPetTerminal();
        try { applyServerPayload(JSON.parse(ev.data)); } catch (_) {}
        if (wasOffline && cat.pose === 'nap') requestCue('reconnectWake');
      });
      es.addEventListener('state', function (ev) {
        hostState.connected = true;
        try { applyServerPayload(JSON.parse(ev.data)); } catch (_) {}
      });
      es.addEventListener('action', function (ev) {
        hostState.connected = true;
        try { applyServerPayload(JSON.parse(ev.data)); } catch (_) {}
      });
      es.addEventListener('client_update', function () {
        window.location.reload();
      });
      es.onerror = function () {
        if (hostState.connected) {
          hostState.connected = false;
          requestCue('offlineSleep');
        }
        setConnDiagnostic(false, '连接断开，3s 后自动重连...');
        try { es.close(); } catch (_) {}
        es = null;
        reconnectTimer = setTimeout(connectHost, 3000);
      };
    } catch (_) {
      hostState.connected = false;
      setConnDiagnostic(false, '无法建立连接');
      reconnectTimer = setTimeout(connectHost, 3000);
    }
  }

  // --- 3-Tap Top-Left Settings Modal ---
  var modal = document.getElementById('cfgModal');
  var hostInput = document.getElementById('cfgHostInput');
  var tapCount = 0, tapTimer = null;

  function openModal() {
    var saved = getSavedHost().replace(/^https?:\/\//i, '');
    hostInput.value = saved || '192.168.1.10:27182';
    setConnDiagnostic(hostState.connected, connStatusText);
    modal.classList.add('open');
  }
  function closeModal() { modal.classList.remove('open'); }

  document.getElementById('cfgHotspot').addEventListener('click', function () {
    tapCount++;
    clearTimeout(tapTimer);
    if (tapCount >= 3) { tapCount = 0; openModal(); }
    else tapTimer = setTimeout(function () { tapCount = 0; }, 700);
  });
  document.getElementById('cfgCancel').addEventListener('click', closeModal);
  document.getElementById('cfgSave').addEventListener('click', function () {
    saveHost(hostInput.value);
    closeModal();
    connectHost();
  });

  // Expose minimal hook for Android native menu / long-press if needed
  window.DdoPetOpenSettings = openModal;
  window.DdoOrbOpenSettings = openModal;

  // Browser WakeLock fallback when opened in Chrome/PWA
  if (navigator.wakeLock && navigator.wakeLock.request) {
    navigator.wakeLock.request('screen').catch(function () {});
  }

  // Show brief confirmation when APK just hot-updated client bundle over Wi-Fi
  try {
    var nbOta = getNativeBridge();
    if (nbOta && typeof nbOta.consumeOtaFlag === 'function' && nbOta.consumeOtaFlag()) {
      pulseRing = 1.0;
      coreFlash = 0.72;
      setPetTerminal('SYS // OTA_UPDATED', '> 客户端已热更新至最新版本 ✓', 'cyan', false, false, true);
    }
  } catch (_) {}

  // Auto-connect immediately using built-in default Mac LAN host (no popup needed)
  connectHost();
  requestAnimationFrame(tick);
})();
