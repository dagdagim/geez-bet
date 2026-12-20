/**
 * Greyhound Runner - original running greyhounds, drawn in code on a canvas.
 * No image files and no dependencies.
 *
 *   GreyhoundRunner.animate(canvas, { trap: 1 })            one dog running on the spot
 *   GreyhoundRunner.createRace(canvas, { dogs, onFinish })  a full side-on race
 *   GreyhoundRunner.draw(ctx, { x, y, scale, phase, trap }) one dog in your own canvas
 *   GreyhoundRunner.spriteSheet({ trap, frames, scale })    a canvas holding every frame
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GreyhoundRunner = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TAU = Math.PI * 2;

  // Ground covered by one full gallop cycle, in dog units. Phase is driven by
  // distance / STRIDE so that planted feet do not slide.
  var STRIDE = 440;
  // Nose to tail, in dog units. Used as "one length" when spacing the finish.
  var DOG_LENGTH = 190;
  // Middle of the dog to its nose. Races are measured at the nose.
  var NOSE = 134;

  var JACKETS = {
    1: { base: '#d3202b', ink: '#ffffff' },
    2: { base: '#1d56b8', ink: '#ffffff' },
    3: { base: '#f4f4f0', ink: '#16181c' },
    4: { base: '#1b1d22', ink: '#ffffff' },
    5: { base: '#f07a13', ink: '#16181c' },
    6: { base: '#f4f4f0', ink: '#d3202b', stripes: '#1b1d22' }
  };

  var COATS = {
    fawn:    { light: '#e2b483', mid: '#bd8752', dark: '#7a4f2b', belly: '#ecd2b0' },
    black:   { light: '#5a5d68', mid: '#2b2d35', dark: '#121318', belly: '#4a4c55' },
    blue:    { light: '#a3afbd', mid: '#6d7988', dark: '#3d4651', belly: '#bcc5cf' },
    brindle: { light: '#c08a54', mid: '#8d5c32', dark: '#4b2e18', belly: '#cfa377', pattern: 'brindle' },
    white:   { light: '#ffffff', mid: '#e0dbd2', dark: '#9b948a', belly: '#f7f4ee', pattern: 'patches', patch: '#8a5a34' },
    red:     { light: '#d08a5b', mid: '#a2562c', dark: '#5f2d15', belly: '#dfae88' }
  };
  var DEFAULT_COATS = ['fawn', 'black', 'brindle', 'white', 'blue', 'red'];

  // ---------------------------------------------------------------- helpers

  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function mod1(v) { return v - Math.floor(v); }
  function mix(p, q, t) { return [lerp(p[0], q[0], t), lerp(p[1], q[1], t)]; }

  // Looping cubic spline through keys of [time, x, y], time in [0, 1).
  function loopSpline(keys, t) {
    var n = keys.length;
    var i = n - 1;
    t = mod1(t);
    for (var k = 0; k < n; k++) {
      if (keys[k][0] <= t) i = k;
    }
    if (t < keys[0][0]) i = n - 1;
    function at(j) {
      var wrap = Math.floor(j / n);
      var key = keys[j - wrap * n];
      return [key[0] + wrap, key[1], key[2]];
    }
    var a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    var tt = t < b[0] ? t + 1 : t;
    var span = c[0] - b[0];
    var u = (tt - b[0]) / span;
    var u2 = u * u, u3 = u2 * u;
    function axis(m) {
      var m0 = (c[m] - a[m]) / (c[0] - a[0]) * span;
      var m1 = (d[m] - b[m]) / (d[0] - b[0]) * span;
      return (2 * u3 - 3 * u2 + 1) * b[m] + (u3 - 2 * u2 + u) * m0 +
             (-2 * u3 + 3 * u2) * c[m] + (u3 - u2) * m1;
    }
    return [axis(1), axis(2)];
  }

  // Two-bone IK. side = +1 bends the joint towards the nose, -1 towards the tail.
  function bend(a, b, l1, l2, side) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var dist = Math.sqrt(dx * dx + dy * dy) || 0.001;
    var d = clamp(dist, Math.abs(l1 - l2) + 0.5, l1 + l2 - 0.2);
    var along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    var off = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    var ux = dx / dist, uy = dy / dist;
    return [a[0] + ux * along + uy * off * side, a[1] + uy * along - ux * off * side];
  }

  function tracePath(ctx, pts, closed, tension) {
    var n = pts.length;
    var k = (tension === undefined ? 1 : tension) / 6;
    function at(i) {
      return closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)];
    }
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 0; i < (closed ? n : n - 1); i++) {
      var a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
      ctx.bezierCurveTo(
        b[0] + (c[0] - a[0]) * k, b[1] + (c[1] - a[1]) * k,
        c[0] - (d[0] - b[0]) * k, c[1] - (d[1] - b[1]) * k,
        c[0], c[1]);
    }
    if (closed) ctx.closePath();
  }

  // Outline of a tapered limb that follows a chain of joints.
  function limbOutline(joints, widths) {
    var left = [], right = [];
    for (var i = 0; i < joints.length; i++) {
      var p = joints[Math.max(0, i - 1)], q = joints[Math.min(joints.length - 1, i + 1)];
      var dx = q[0] - p[0], dy = q[1] - p[1];
      var len = Math.sqrt(dx * dx + dy * dy) || 1;
      var w = widths[i] / 2;
      left.push([joints[i][0] + dy / len * w, joints[i][1] - dx / len * w]);
      right.unshift([joints[i][0] - dy / len * w, joints[i][1] + dx / len * w]);
    }
    return left.concat(right);
  }

  // ---------------------------------------------------------------- gallop

  // Foot paths relative to the hip / shoulder in x, height above ground in y.
  // Greyhounds use a double-suspension gallop: hind feet push, all four leave the
  // ground stretched out, front feet land, all four leave the ground gathered up.
  var HIND_PATH = [
    [0.00, 50, 0], [0.07, 18, 0], [0.14, -14, 0], [0.21, -48, 0], [0.29, -80, 16],
    [0.40, -80, 32], [0.53, -50, 30], [0.68, 2, 24], [0.82, 48, 20], [0.92, 64, 11]
  ];
  var FORE_PATH = [
    [0.02, 8, 40], [0.14, 42, 46], [0.26, 72, 38], [0.36, 82, 18], [0.43, 64, 0],
    [0.50, 34, 0], [0.57, 4, 0], [0.64, -26, 0], [0.71, -50, 5], [0.80, -52, 22], [0.91, -22, 34]
  ];

  // Joint positions for a moment in the stride. Canvas axes: y is negative upwards,
  // 0 is the ground. run = 0 is standing still, 1 is a full gallop.
  function pose(phase, run) {
    phase = mod1(phase);
    run = run === undefined ? 1 : clamp(run, 0, 1);

    // +1 fully stretched, -1 fully gathered.
    var stretch = Math.cos(TAU * (phase - 0.34)) * run;
    var gather = (1 - stretch) / 2 * run;
    var lift = 4.5 * Math.cos(2 * TAU * (phase - 0.34)) * run;
    var pitch = 4 * Math.sin(TAU * (phase - 0.30)) * run;
    var drop = 4 * run;
    var tall = 1 - run;

    var hip = [-43 - 8 * stretch, -(88 + 9 * tall - drop + lift - pitch)];
    var shoulder = [43 + 8 * stretch, -(77 + 9 * tall - drop + lift + pitch)];

    function hind(offset, standX) {
      var f = loopSpline(HIND_PATH, phase + offset);
      var toe = mix([hip[0] + standX, 0], [hip[0] + f[0], -Math.max(0, f[1])], run);
      return hindLeg(hip, toe);
    }
    function fore(offset, standX) {
      var f = loopSpline(FORE_PATH, phase + offset);
      var toe = mix([shoulder[0] + standX, 0], [shoulder[0] + f[0], -Math.max(0, f[1])], run);
      return foreLeg(shoulder, toe);
    }

    return {
      phase: phase, run: run, stretch: stretch, gather: gather, lift: lift,
      hip: hip, shoulder: shoulder,
      hindNear: hind(0, -24), hindFar: hind(0.055, -10),
      foreNear: fore(0, -2), foreFar: fore(-0.085, 8)
    };
  }

  function legFrame(top, toe, reach) {
    var dx = top[0] - toe[0], dy = top[1] - toe[1];
    var dist = Math.sqrt(dx * dx + dy * dy) || 0.001;
    if (dist > reach) {
      toe = [top[0] - dx / dist * reach, top[1] - dy / dist * reach];
      dist = reach;
    }
    return { toe: toe, angle: Math.atan2(dy, dx), fold: 1 - dist / reach };
  }

  function hindLeg(hip, toe) {
    var f = legFrame(hip, toe, 112);
    var a = f.angle - clamp(0.16 + f.fold * 1.9, 0, 1.15);
    var hock = [f.toe[0] + Math.cos(a) * 30, f.toe[1] + Math.sin(a) * 30];
    return { top: hip, mid: bend(hip, hock, 43, 45, 1), low: hock, toe: f.toe };
  }

  function foreLeg(shoulder, toe) {
    var f = legFrame(shoulder, toe, 90);
    var a = f.angle + clamp(f.fold * 2.3 - 0.1, -0.1, 1.5);
    var wrist = [f.toe[0] + Math.cos(a) * 19, f.toe[1] + Math.sin(a) * 19];
    return { top: shoulder, mid: bend(shoulder, wrist, 33, 41, -1), low: wrist, toe: f.toe };
  }

  // ---------------------------------------------------------------- drawing

  function drawLeg(ctx, leg, hind, coat, far) {
    var dx = leg.toe[0] - leg.low[0], dy = leg.toe[1] - leg.low[1];
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var foot = [leg.toe[0] - dx / len * 4, leg.toe[1] - dy / len * 4];
    var joints, widths;
    if (hind) {
      joints = [leg.top, mix(leg.top, leg.mid, 0.5), leg.mid, mix(leg.mid, leg.low, 0.45), leg.low, foot];
      widths = [25, 37, 23, 13, 8.5, 7];
    } else {
      joints = [leg.top, mix(leg.top, leg.mid, 0.55), leg.mid, mix(leg.mid, leg.low, 0.5), leg.low, foot];
      widths = [18, 22, 15, 10, 8, 6.5];
    }

    var g = ctx.createLinearGradient(0, leg.top[1] - 16, 0, Math.max(leg.low[1], leg.top[1] + 40));
    g.addColorStop(0, far ? coat.dark : coat.mid);
    g.addColorStop(1, far ? coat.dark : coat.mid);
    if (!far) {
      g.addColorStop(0.35, coat.light);
    }

    // Paw: toes point forward on the ground, and trail when the leg is folded.
    var planted = clamp(1 + leg.toe[1] / 14, 0, 1);
    var trail = Math.atan2(dy, dx);
    var angle = lerp(trail - (hind ? 0.7 : 0.35), 0, planted);
    ctx.fillStyle = far ? coat.dark : coat.mid;
    ctx.save();
    ctx.translate(foot[0], foot[1]);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.ellipse(4, 0.6, 8, 3.7, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    tracePath(ctx, limbOutline(joints, widths), true, 0.95);
    ctx.fillStyle = g;
    ctx.fill();

    if (!far) {
      // Soft edge down the back of the limb, for roundness.
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = coat.dark;
      ctx.globalAlpha = 0.2;
      ctx.lineWidth = 4;
      var back = limbOutline(joints, widths).slice(joints.length, joints.length + 4);
      tracePath(ctx, back, false);
      ctx.stroke();
      ctx.restore();
    }
  }

  function headPoint(p) {
    return [p.shoulder[0] + 50 + 7 * p.stretch - 8 * (1 - p.run),
            p.shoulder[1] - 47 + 9 * p.stretch - 13 * (1 - p.run)];
  }

  function bodyOutline(p) {
    var H = p.hip, S = p.shoulder, head = headPoint(p);
    var arch = p.gather * 11;
    var mid = (H[0] + S[0]) / 2;
    var midTop = (H[1] + S[1]) / 2;
    return [
      [head[0] - 9, head[1] - 7],                // nape
      [S[0] + 19, S[1] - 45 + 4 * p.stretch],    // neck crest
      [S[0] - 8, S[1] - 37 + 3 * p.stretch],                // withers
      [mid + 4, midTop - 28 - arch * 0.8],       // back
      [H[0] + 20, H[1] - 24 - arch],             // loin
      [H[0] - 5, H[1] - 20 - arch * 0.3],        // croup
      [H[0] - 21, H[1] - 6 + p.gather * 5],      // tail base
      [H[0] - 18, H[1] + 10],                    // rump
      [H[0] + 8, H[1] + 13],                     // under the thigh
      [H[0] + 27, H[1] - 1 - arch * 0.4],        // tuck-up
      [mid + 5, midTop + 13 - arch * 0.3],       // belly
      [S[0] - 16, S[1] + 25],                    // brisket
      [S[0] + 6, S[1] + 20],                     // chest
      [S[0] + 20, S[1] + 1],                     // breastbone
      [S[0] + 29, S[1] - 17],                    // throat base
      [head[0] - 2, head[1] + 9]                 // throat
    ];
  }

  function drawTail(ctx, p, coat) {
    var sway = Math.sin(TAU * (p.phase - 0.15)) * p.run;
    var x = p.hip[0] - 18, y = p.hip[1] - 7 + p.gather * 4;
    var still = 1 - p.run;
    var pts = [
      [x + 5, y],
      [x - 16, y + 8 - 4 * p.stretch + still * 10],
      [x - 38 + still * 20, y + 14 - 10 * sway + still * 24],
      [x - 60 + still * 38, y + 8 - 17 * sway + still * 42],
      [x - 78 + still * 46, y - 4 - 19 * sway + still * 42]
    ];
    tracePath(ctx, limbOutline(pts, [10, 6.5, 4.5, 3, 1.4]), true);
    ctx.fillStyle = coat.mid;
    ctx.fill();
  }

  function drawPattern(ctx, p, coat) {
    var H = p.hip, S = p.shoulder, i;
    if (coat.pattern === 'brindle') {
      ctx.strokeStyle = coat.dark;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 2;
      for (i = 0; i < 24; i++) {
        var u = i / 23;
        var x = lerp(H[0] - 22, S[0] + 46, u);
        var top = lerp(H[1], S[1], u) - 46;
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.quadraticCurveTo(x - 9 + (i % 3) * 3, top + 30, x - 3 + (i % 2) * 6, top + 48 + (i * 7) % 15);
        ctx.stroke();
      }
    } else if (coat.pattern === 'patches') {
      ctx.fillStyle = coat.patch;
      ctx.globalAlpha = 0.92;
      [[H[0] + 2, H[1] - 14, 23, 15, -0.2], [S[0] + 33, S[1] - 34, 13, 8, -0.8]].forEach(function (e) {
        ctx.beginPath();
        ctx.ellipse(e[0], e[1], e[2], e[3], e[4], 0, TAU);
        ctx.fill();
      });
    }
    ctx.globalAlpha = 1;
  }

  function drawBody(ctx, p, coat) {
    var H = p.hip, S = p.shoulder;
    tracePath(ctx, bodyOutline(p), true);
    var g = ctx.createLinearGradient(0, Math.min(H[1], S[1]) - 40, 0, S[1] + 26);
    g.addColorStop(0, coat.mid);
    g.addColorStop(0.22, coat.light);
    g.addColorStop(0.62, coat.mid);
    g.addColorStop(1, coat.dark);
    ctx.fillStyle = g;
    ctx.fill();

    ctx.save();
    ctx.clip();
    drawPattern(ctx, p, coat);
    // Ribs, faint, between the jacket and the loin.
    ctx.strokeStyle = coat.dark;
    ctx.globalAlpha = 0.16;
    ctx.lineWidth = 1.6;
    for (var i = 0; i < 4; i++) {
      var x = lerp(H[0], S[0], 0.36 + i * 0.07);
      var y = lerp(H[1], S[1], 0.5);
      ctx.beginPath();
      ctx.moveTo(x, y - 12);
      ctx.quadraticCurveTo(x - 5, y + 2, x + 3, y + 14);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawJacket(ctx, p, jacket, label) {
    var H = p.hip, S = p.shoulder;
    var arch = p.gather * 11;
    var backX = lerp(H[0], S[0], 0.44);
    var slope = (S[1] - H[1]) / (S[0] - H[0]);
    var backTop = H[1] + slope * (backX - H[0]);

    ctx.save();
    tracePath(ctx, bodyOutline(p), true);
    ctx.clip();

    // Saddle over the ribs, cut away in front of the shoulder.
    ctx.beginPath();
    ctx.moveTo(backX, backTop - 60);
    ctx.lineTo(S[0] + 10, S[1] - 60);
    ctx.lineTo(S[0] + 12, S[1] - 34);
    ctx.quadraticCurveTo(S[0] + 22, S[1] - 12, S[0] + 25, S[1] + 4);
    ctx.lineTo(S[0] + 14, S[1] + 12);
    ctx.quadraticCurveTo(S[0] - 4, S[1] + 15, S[0] - 20, S[1] + 18);
    ctx.quadraticCurveTo(lerp(backX, S[0], 0.35), backTop + 12, backX - 2, backTop + 6);
    ctx.quadraticCurveTo(backX - 6, backTop - 20, backX, backTop - 60);
    ctx.closePath();
    ctx.fillStyle = jacket.base;
    ctx.fill();
    ctx.clip();

    if (jacket.stripes) {
      ctx.fillStyle = jacket.stripes;
      for (var s = 0; s < 6; s++) {
        ctx.fillRect(backX - 8 + s * 15, backTop - 70, 7.5, 110);
      }
    }

    // Cloth shading: lit along the spine, darker underneath.
    var top = Math.min(backTop, S[1]) - 30 - arch * 0.6;
    var g = ctx.createLinearGradient(0, top, 0, S[1] + 14);
    g.addColorStop(0, 'rgba(255,255,255,0.30)');
    g.addColorStop(0.35, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.fillStyle = g;
    ctx.fillRect(backX - 20, top - 30, 130, 140);
    ctx.restore();

    // Number
    var nx = lerp(backX, S[0], 0.53);
    var ny = lerp(backTop, S[1], 0.5) - 10 - arch * 0.35;
    ctx.save();
    ctx.translate(nx, ny);
    ctx.rotate(Math.atan(slope) * 0.8);
    if (jacket.stripes) {
      ctx.fillStyle = jacket.base;
      ctx.beginPath();
      ctx.ellipse(0, 0, 11, 12, 0, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = jacket.ink;
    ctx.font = '800 22px "Arial Black", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(label), 0, 1);
    ctx.restore();
  }

  function drawHead(ctx, p, coat) {
    var head = headPoint(p);
    ctx.save();
    ctx.translate(head[0], head[1]);
    ctx.rotate(0.16 - 0.10 * p.stretch + (1 - p.run) * 0.12);

    // Skull and long muzzle
    tracePath(ctx, [
      [-11, -4], [-3, -10], [8, -9.5], [18, -5.5], [32, -2.5], [40, -0.5],
      [41.5, 3], [37, 6], [24, 8], [10, 11], [-3, 12], [-11, 7]
    ], true);
    var g = ctx.createLinearGradient(0, -10, 0, 12);
    g.addColorStop(0, coat.light);
    g.addColorStop(0.55, coat.mid);
    g.addColorStop(1, coat.dark);
    ctx.fillStyle = g;
    ctx.fill();

    // Mouth, nose
    ctx.strokeStyle = 'rgba(20,12,8,0.55)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(38, 4.2);
    ctx.quadraticCurveTo(28, 5.6, 18, 5);
    ctx.stroke();
    ctx.fillStyle = '#15110f';
    ctx.beginPath();
    ctx.ellipse(40, 0.6, 3, 2.5, 0.2, 0, TAU);
    ctx.fill();

    // Eye
    ctx.beginPath();
    ctx.ellipse(11.5, -3.2, 2.7, 2.1, 0.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(12.4, -3.9, 0.75, 0, TAU);
    ctx.fill();

    // Ear, pinned back at speed
    ctx.save();
    ctx.translate(-2, -7);
    ctx.rotate((1 - p.run) * 0.5 + Math.sin(TAU * p.phase) * 0.12 * p.run);
    tracePath(ctx, [[3, -0.5], [-5, -4], [-14, -3.5], [-18, -0.5], [-10, 2], [-1, 3.5]], true);
    ctx.fillStyle = coat.dark;
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  function drawShadow(ctx, p, strength) {
    var high = clamp((p.lift + 4.5) / 9, 0, 1) * p.run;
    ctx.save();
    ctx.globalAlpha = (0.34 - 0.12 * high) * strength;
    ctx.translate(4, 2);
    ctx.scale(1, 0.085);
    var r = 92 + 12 * p.stretch;
    var g = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, r);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.7)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function coatFor(o) {
    if (o.coat && typeof o.coat === 'object') return o.coat;
    return COATS[o.coat] || COATS[DEFAULT_COATS[((o.trap || 1) - 1) % DEFAULT_COATS.length]];
  }

  /**
   * Draws one dog facing right, feet on (x, y).
   * Options: x, y, scale, phase (0-1 through the stride), run (0 standing - 1 gallop),
   * trap (1-6), label, coat (name or colours), jacket ({ base, ink, stripes }),
   * flip (face left), shadow (0-1).
   */
  function draw(ctx, o) {
    var p = pose(o.phase || 0, o.run);
    var coat = coatFor(o);
    var jacket = o.jacket || JACKETS[o.trap] || JACKETS[1];
    var scale = o.scale || 1;
    ctx.save();
    ctx.translate(o.x || 0, o.y || 0);
    ctx.scale(o.flip ? -scale : scale, scale);
    ctx.lineJoin = ctx.lineCap = 'round';
    if (o.shadow !== 0) drawShadow(ctx, p, o.shadow === undefined ? 1 : o.shadow);
    drawLeg(ctx, p.hindFar, true, coat, true);
    drawLeg(ctx, p.foreFar, false, coat, true);
    drawTail(ctx, p, coat);
    drawBody(ctx, p, coat);
    drawLeg(ctx, p.foreNear, false, coat, false);
    drawJacket(ctx, p, jacket, o.label === undefined ? (o.trap || 1) : o.label);
    drawLeg(ctx, p.hindNear, true, coat, false);
    drawHead(ctx, p, coat);
    ctx.restore();
  }

  /** Transparent canvas with every frame of the gallop, left to right, top to bottom. */
  function spriteSheet(o) {
    o = o || {};
    var frames = o.frames || 24, cols = o.columns || 6, scale = o.scale || 1;
    var w = Math.round(280 * scale), h = Math.round(160 * scale);
    var sheet = document.createElement('canvas');
    sheet.width = w * cols;
    sheet.height = h * Math.ceil(frames / cols);
    var ctx = sheet.getContext('2d');
    for (var i = 0; i < frames; i++) {
      draw(ctx, {
        x: (i % cols) * w + 140 * scale,
        y: Math.floor(i / cols) * h + 146 * scale,
        scale: scale, phase: i / frames, trap: o.trap, coat: o.coat,
        jacket: o.jacket, label: o.label, shadow: o.shadow
      });
    }
    sheet.frame = { width: w, height: h, count: frames, columns: cols };
    return sheet;
  }

  /**
   * Runs one dog on the spot in a canvas.
   * Options: trap, coat, jacket, label, strides (per second), flip.
   * Returns { start, stop }.
   */
  function animate(canvas, o) {
    o = o || {};
    var ctx = canvas.getContext('2d');
    var raf = 0, from = 0;
    function frame(now) {
      if (!from) from = now;
      var size = fitCanvas(canvas);
      var scale = Math.min(size.width / 290, size.height / 165);
      ctx.setTransform(size.ratio, 0, 0, size.ratio, 0, 0);
      ctx.clearRect(0, 0, size.width, size.height);
      draw(ctx, {
        x: size.width / 2, y: size.height / 2 + 68 * scale, scale: scale,
        phase: (now - from) / 1000 * (o.strides || 2.6) + (o.offset || 0),
        trap: o.trap, coat: o.coat, jacket: o.jacket, label: o.label, flip: o.flip
      });
      raf = requestAnimationFrame(frame);
    }
    var api = {
      start: function () { if (!raf) raf = requestAnimationFrame(frame); return api; },
      stop: function () { cancelAnimationFrame(raf); raf = 0; return api; }
    };
    return api.start();
  }

  // Matches the canvas resolution to its CSS size and the screen density.
  function fitCanvas(canvas) {
    var ratio = Math.min(window.devicePixelRatio || 1, 2);
    var width = canvas.clientWidth || canvas.width;
    var height = canvas.clientHeight || canvas.height;
    var w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    return { width: width, height: height, ratio: ratio };
  }

  // ---------------------------------------------------------------- race

  // Repeatable pseudo-random number in [0, 1) from an integer.
  function noise(n) {
    var v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  }

  /**
   * Works out how each dog runs so that it crosses the line in the given order.
   * Distances are in dog units. finishTimes only set the gaps between dogs.
   */
  function planRace(dogs, result, seconds) {
    var order = result && result.finishOrder || shuffle(dogs.map(function (d) { return d.id; }));
    var times = result && result.finishTimes;
    var speed = 1250;
    var total = speed * seconds;

    // 0.07s is one length, as in simulation-engine.js. Long gaps are squeezed
    // so that the whole field stays near the camera.
    var gaps = order.map(function (id, i) {
      return times ? (times[i] - times[0]) / 0.07 : i * 0.8;
    });
    var last = gaps[gaps.length - 1] || 1;
    var squeeze = Math.min(1, 7 / last);

    var plans = {};
    order.forEach(function (id, i) {
      var seed = i * 17 + dogs.length * 5 + Math.round((times ? times[i] : i) * 100);
      plans[id] = {
        place: i + 1,
        finish: seconds + gaps[i] * squeeze * DOG_LENGTH / speed,
        a: (noise(seed) - 0.5) * 0.05,
        b: (noise(seed + 1) - 0.5) * 0.024,
        phase: noise(seed + 2)
      };
    });
    return { order: order, plans: plans, total: total, speed: speed };
  }

  function shuffle(list) {
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
  }

  // Share of the race distance covered at time t. Quick build-up out of the traps,
  // small changes of pace on the way, exactly 1 at the dog's finish time.
  function progress(plan, t) {
    if (t <= 0) return 0;
    var u = t / plan.finish;
    var ease = 0.05;
    function base(v) { return v < ease ? v * v / (2 * ease) : v - ease / 2; }
    if (u >= 1) return 1 + (u - 1) / (1 - ease / 2);
    var f = base(u) / (1 - ease / 2);
    var open = Math.min(1, u / 0.15);
    return f + (plan.a * Math.sin(Math.PI * u) + plan.b * Math.sin(3 * Math.PI * u)) * open * (1 - u);
  }

  /**
   * Side-on race in a canvas.
   * Options:
   *   dogs      [{ id, trap, name, coat }]
   *   seconds   time for the winner to reach the line (default 14)
   *   onUpdate  function ({ order, progress }) while running, leader first
   *   onFinish  function (finishOrder) once every dog is home
   * start(result) takes the object returned by SimulationEngine.simulateRace, so the
   * dogs finish in that order. start() with nothing picks a random order.
   * start(result, elapsed) joins a race that began that many seconds ago.
   */
  function createRace(canvas, o) {
    var ctx = canvas.getContext('2d');
    var dogs = o.dogs.slice().sort(function (a, b) { return a.trap - b.trap; });
    var seconds = o.seconds || 14;
    var race = null, startedAt = 0, raf = 0, done = false, camera = 0, lastNow = 0, snap = true;

    function positions(t) {
      return dogs.map(function (dog) {
        var plan = race && race.plans[dog.id];
        return { dog: dog, plan: plan, d: race ? progress(plan, t) * race.total : 0 };
      });
    }

    function render(now) {
      var t = race ? (now - startedAt) / 1000 : 0;
      var dt = Math.min(0.1, (now - lastNow) / 1000);
      lastNow = now;
      var size = fitCanvas(canvas);
      var field = positions(t);
      var ds = field.map(function (f) { return f.d; });
      var lead = Math.max.apply(null, ds), tail = Math.min.apply(null, ds);

      var scale = Math.min(size.height / 620, size.width / 1050);
      var view = size.width / scale;
      // Follow the pack and favour the leader; hold still once the winner is home.
      var hold = race ? race.total - view * 0.62 : Infinity;
      var target = Math.min(lead * 0.65 + tail * 0.35 - view * 0.6, hold);
      target = Math.max(target, -view * 0.42);
      camera = race && t > 0.1 && !snap ? camera + (target - camera) * (1 - Math.exp(-dt * 9)) : target;
      if (race && t > 0.1) camera = Math.min(Math.max(camera, lead + 40 - view), hold);
      snap = false;

      ctx.setTransform(size.ratio, 0, 0, size.ratio, 0, 0);
      drawScene(ctx, size.width, size.height, scale, camera, race ? race.total : 1e9, t);

      var ground = size.height * 0.56, depth = size.height * 0.37;
      drawTraps(ctx, dogs, ground, depth, scale, camera, t);
      field.forEach(function (f, i) {
        var lane = dogs.length > 1 ? i / (dogs.length - 1) : 0.5;
        var s = scale * lerp(0.74, 1.02, lane);
        var x = (f.d - camera) * scale - NOSE * s;
        if (x < -260 * scale || x > size.width + 260 * scale) return;
        var y = ground + depth * lane;
        var run = race ? clamp((t - 0.05) / 0.35, 0, 1) : 0;
        var phase = f.d / (STRIDE * lerp(0.74, 1.02, lane)) + (f.plan ? f.plan.phase * run : 0);
        if (run > 0.6) drawDust(ctx, x, y, s, f.d, i);
        draw(ctx, {
          x: x, y: y, scale: s, phase: phase, run: run,
          trap: f.dog.trap, coat: f.dog.coat, jacket: f.dog.jacket, label: f.dog.label
        });
      });

      if (race && !done) {
        // Before the line, rank by distance; after it, by finish time.
        var order = field.slice().sort(function (p, q) {
          var ph = t >= p.plan.finish, qh = t >= q.plan.finish;
          if (ph || qh) return p.plan.finish - q.plan.finish;
          return q.d - p.d;
        }).map(function (f) { return f.dog; });
        if (o.onUpdate) o.onUpdate({ order: order, progress: clamp(lead / race.total, 0, 1) });
        if (t >= race.plans[race.order[race.order.length - 1]].finish + 0.4) {
          done = true;
          if (o.onFinish) o.onFinish(race.order.slice());
        }
      }
      // Keep going until every dog has run out of view, then rest.
      if (race && !(done && tail - camera > view + 260)) {
        raf = requestAnimationFrame(render);
      } else {
        raf = 0;
      }
    }

    function redraw() { if (!raf) raf = requestAnimationFrame(render); }
    window.addEventListener('resize', redraw);
    redraw();

    return {
      start: function (result, elapsed) {
        race = planRace(dogs, result, seconds);
        done = false;
        snap = true;
        startedAt = performance.now() - (elapsed || 0) * 1000;
        redraw();
      },
      reset: function () { race = null; done = false; redraw(); },
      destroy: function () {
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', redraw);
      }
    };
  }

  // Repeats paint(x, index) across the view for scenery that scrolls at its own rate.
  function tile(width, step, offset, paint) {
    var first = Math.floor(offset / step) - 1;
    for (var i = first; i * step - offset < width + step; i++) paint(i * step - offset, i);
  }

  function drawScene(ctx, w, h, s, camera, total, t) {
    var rail = h * 0.47;
    var sky = ctx.createLinearGradient(0, 0, 0, rail);
    sky.addColorStop(0, '#16233f');
    sky.addColorStop(0.6, '#4c5b7d');
    sky.addColorStop(1, '#d99a6c');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, rail);

    // Hills
    ctx.fillStyle = '#33405a';
    ctx.beginPath();
    ctx.moveTo(0, rail);
    for (var x = 0; x <= w + 12; x += 12) {
      var g = x / s + camera * 0.05;
      ctx.lineTo(x, rail - s * (92 + 26 * Math.sin(g * 0.0052) + 13 * Math.sin(g * 0.0131 + 1)));
    }
    ctx.lineTo(w + 12, rail);
    ctx.fill();

    // Floodlights
    tile(w, 620 * s, camera * 0.16 * s, function (px) {
      ctx.fillStyle = '#202a3f';
      ctx.fillRect(px - 2 * s, rail - 225 * s, 4 * s, 225 * s);
      ctx.fillRect(px - 30 * s, rail - 238 * s, 60 * s, 18 * s);
      var glow = ctx.createRadialGradient(px, rail - 229 * s, 0, px, rail - 229 * s, 110 * s);
      glow.addColorStop(0, 'rgba(255,240,205,0.5)');
      glow.addColorStop(1, 'rgba(255,240,205,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(px - 110 * s, rail - 339 * s, 220 * s, 220 * s);
      ctx.fillStyle = '#fff4d8';
      for (var b = 0; b < 4; b++) ctx.fillRect(px + (-26 + b * 14) * s, rail - 235 * s, 10 * s, 12 * s);
    });

    // Trees
    tile(w, 74 * s, camera * 0.3 * s, function (px, i) {
      var r = (30 + noise(i) * 24) * s;
      ctx.fillStyle = i % 2 ? '#1f3636' : '#264140';
      ctx.beginPath();
      ctx.ellipse(px + noise(i + 50) * 30 * s, rail - r * 0.8, r * 1.15, r, 0, 0, TAU);
      ctx.fill();
    });

    // Infield grass, then sand
    ctx.fillStyle = '#3d6b3c';
    ctx.fillRect(0, rail - 16 * s, w, 40 * s);
    var sand = ctx.createLinearGradient(0, rail, 0, h);
    sand.addColorStop(0, '#b58a5c');
    sand.addColorStop(1, '#dbb684');
    ctx.fillStyle = sand;
    ctx.fillRect(0, rail + 12 * s, w, h);

    // Raked sand: streaks slide faster towards the viewer
    for (var row = 0; row < 9; row++) {
      var u = row / 8;
      var y = rail + 20 * s + (h - rail - 26 * s) * u * (0.55 + 0.45 * u);
      ctx.fillStyle = row % 2 ? 'rgba(90,58,30,0.20)' : 'rgba(255,236,200,0.22)';
      tile(w, 230 * s, camera * s, function (px, i) {
        var n = noise(i * 13 + row * 101);
        ctx.fillRect(px + n * 190 * s, y, (40 + n * 90) * s, (1.4 + 2.2 * u) * s);
      });
    }

    // Finish line
    var fx = (total - camera) * s;
    if (fx > -60 * s && fx < w + 60 * s) {
      var top = rail + 12 * s, cells = 14, ch = (h - top) / cells;
      for (var c = 0; c < cells; c++) {
        for (var k = 0; k < 2; k++) {
          ctx.fillStyle = (c + k) % 2 ? '#14161b' : '#f7f5ef';
          ctx.fillRect(fx + (k - 1) * 11 * s, top + c * ch, 11 * s, ch + 1);
        }
      }
      ctx.fillStyle = '#f7f5ef';
      ctx.fillRect(fx - 3 * s, rail - 150 * s, 6 * s, 164 * s);
      ctx.fillStyle = '#d3202b';
      ctx.fillRect(fx - 62 * s, rail - 176 * s, 124 * s, 36 * s);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 ' + 22 * s + 'px "Arial Black", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('FINISH', fx, rail - 157 * s);
    }

    // Inside rail
    tile(w, 120 * s, camera * s, function (px) {
      ctx.fillStyle = '#d9dce0';
      ctx.fillRect(px - 2.5 * s, rail - 18 * s, 5 * s, 32 * s);
    });
    ctx.fillStyle = '#f5f6f7';
    ctx.fillRect(0, rail - 24 * s, w, 7 * s);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(0, rail + 13 * s, w, 4 * s);
  }

  // Starting boxes: a roof and side panel per lane, with the front gate lifting.
  function drawTraps(ctx, dogs, ground, depth, s, camera, t) {
    var line = -camera * s;
    if (line < -300 * s) return;
    dogs.forEach(function (dog, i) {
      var lane = dogs.length > 1 ? i / (dogs.length - 1) : 0.5;
      var k = s * lerp(0.74, 1.02, lane);
      var x = line - NOSE * k;
      var y = ground + depth * lane;
      var jacket = dog.jacket || JACKETS[dog.trap] || JACKETS[1];
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(x - 150 * k, y - 3 * k, 290 * k, 6 * k);
      // Number board at the back of the box
      ctx.fillStyle = '#2b3140';
      ctx.fillRect(x - 178 * k, y - 62 * k, 32 * k, 62 * k);
      ctx.fillStyle = jacket.base;
      ctx.fillRect(x - 174 * k, y - 58 * k, 24 * k, 26 * k);
      ctx.fillStyle = jacket.ink;
      ctx.font = '800 ' + 18 * k + 'px "Arial Black", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(dog.label === undefined ? dog.trap : dog.label), x - 162 * k, y - 44 * k);
      // Gate
      var open = clamp(t / 0.25, 0, 1);
      ctx.save();
      ctx.translate(x + 140 * k, y - 62 * k);
      ctx.rotate(-open * 1.5);
      ctx.fillStyle = '#e8eaee';
      for (var b = 0; b < 4; b++) ctx.fillRect(b * 5 * k, 0, 2 * k, 62 * k);
      ctx.fillRect(0, 0, 17 * k, 4 * k);
      ctx.fillRect(0, 58 * k, 17 * k, 4 * k);
      ctx.restore();
    });
  }

  // Sand kicked up behind the hind feet.
  function drawDust(ctx, x, y, s, distance, lane) {
    var beat = distance / 110;
    for (var i = 0; i < 7; i++) {
      var age = mod1(beat / 4 + i / 7);
      var id = Math.floor(beat / 4 + i / 7) * 7 + i + lane * 53;
      ctx.globalAlpha = 0.34 * (1 - age);
      ctx.fillStyle = i % 2 ? '#e8cfa5' : '#a97f52';
      ctx.beginPath();
      ctx.arc(x - (70 + age * 130 + noise(id) * 20) * s,
              y - (Math.sin(age * Math.PI) * (10 + noise(id + 9) * 26)) * s,
              (2 + age * 7 * noise(id + 3)) * s, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  return {
    draw: draw,
    animate: animate,
    createRace: createRace,
    planRace: planRace,
    progress: progress,
    pose: pose,
    spriteSheet: spriteSheet,
    COATS: COATS,
    JACKETS: JACKETS,
    STRIDE: STRIDE,
    DOG_LENGTH: DOG_LENGTH
  };
});
