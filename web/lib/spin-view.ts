// Draws the Spin wheel on a canvas from the pictures in public/spin, seen from straight above, and rolls the ball.
// Everything is worked out from the clock and the spin's number, so every screen shows the same spin at the same time.
import { POCKETS, WHEEL } from './spin-rules.ts';

/** Metres across the pictures, and where things are, in metres from the middle. */
const PICTURE = 0.88;
const TRACK = 0.3915; // the ball rolls against the rim here
const DIAMONDS = 0.318;
/** Where the ball first touches the rotor, on its ring of numbers. */
const LANDING = 0.25;
const POCKET = 0.193;
const BALL = 0.0095;
const STEP = (2 * Math.PI) / POCKETS;
/** How far down the slope, as a part of the fall, the ball meets the ring of diamonds. */
const HIT = Math.sqrt((TRACK - DIAMONDS) / (TRACK - LANDING));
const TURN = 2 * Math.PI;

/** The rotor turns clockwise this many times a second, day and night. */
const ROTOR_SPEED = 0.32;
export const rotorAngle = (time: number) => TURN * (((time / 1000) * ROTOR_SPEED) % 1);

/** The same random numbers for the same spin, on every screen. */
function randomFor(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const wrap = (a: number) => a - TURN * Math.round(a / TURN); // to -π..π

/** A moment the ball hits something, for the sound. `hard` is from 0 to 1. */
export type Knock = { at: number; hard: number };

export type SpinPath = {
  /** Seconds from the start: the ball leaves the rim, reaches the rotor, and comes to rest. */
  drop: number;
  land: number;
  rest: number;
  /** Where the ball is, `t` seconds from the start: its angle clockwise from the top, metres from the middle, and how high it is. */
  at: (t: number) => { angle: number; r: number; up: number; speed: number };
  knocks: Knock[];
};

/**
 * How the ball goes round for one spin. It is thrown against the turn of the rotor, slows down on the rim, drops past the
 * diamonds and hops over a few pockets before it stays in the one for `result`. `startsAt` is when it is thrown.
 */
export function planSpin(spinId: number, result: number, startsAt: number): SpinPath {
  const random = randomFor(spinId * 7919 + 17);
  const rotor = (t: number) => rotorAngle(startsAt + t * 1000);
  const w = TURN * ROTOR_SPEED;
  const throwAt = random() * TURN;
  const fast = -TURN * (2.05 + random() * 0.3); // radians a second, the other way to the rotor
  const slow = -TURN * (0.78 + random() * 0.1);
  const drop = 6.6 + random() * 1.2;
  const slowing = (slow - fast) / drop;
  const rolled = (t: number) => throwAt + fast * t + (slowing * t * t) / 2;
  // Off the rim and down the slope, a little faster as it falls in.
  const fall = 1.05;
  const land = drop + fall;
  const fallen = (t: number) => rolled(drop) + slow * (t - drop) * (1 + 0.12 * ((t - drop) / fall) ** 2);
  const hitsDiamond = random() < 0.7;
  const kick = (random() - 0.5) * 0.3;
  // On the rotor: from where it lands, it settles into the right pocket, going round less and less.
  const rest = land + 2.4 + random() * 0.8;
  const span = rest - land;
  const landed = fallen(land) + (hitsDiamond ? kick : 0);
  const relative = (slow * 1.12 - w) * span; // how far it would go round the rotor without slowing
  const wanted = WHEEL.indexOf(result) * STEP;
  const nominal = relative / 3.2;
  const from = landed - rotor(land);
  const go = nominal + wrap(wanted - (from + nominal));
  const ease = (slow * 1.12 - w) * span / go; // speed at landing, so the turn is smooth
  const hops = [0.1, 0.27, 0.47, 0.66, 0.82].map((s, i) => ({ s: s + (random() - 0.5) * 0.06, high: 0.012 * 0.62 ** i }));
  const knocks: Knock[] = [
    ...(hitsDiamond ? [{ at: drop + fall * HIT, hard: 0.9 }] : []),
    { at: land, hard: 0.8 },
    ...hops.map((hop, i) => ({ at: land + hop.s * span, hard: 0.65 * 0.72 ** i })),
    { at: rest - 0.05, hard: 0.15 },
  ];

  const at = (t: number) => {
    if (t < drop) {
      const speed = fast + slowing * t;
      return { angle: rolled(t), r: TRACK - 0.0012 * Math.sin(t * 9.1) ** 2, up: 0, speed };
    }
    if (t < land) {
      const s = (t - drop) / fall;
      let angle = fallen(t);
      let up = 0;
      if (hitsDiamond && s > HIT) {
        // Knocked up and a little sideways by a diamond.
        const k = (s - HIT) / (1 - HIT);
        up = 0.016 * Math.sin(Math.PI * k);
        angle += kick * Math.sin((Math.PI * k) / 2);
      }
      return { angle, r: TRACK - (TRACK - LANDING) * s * s, up, speed: slow };
    }
    if (t < rest) {
      const s = (t - land) / span;
      const moved = go * (1 - (1 - s) ** clamp(ease, 1.2, 6));
      let up = 0;
      let jolt = 0;
      for (const hop of hops) {
        const k = (s - hop.s) / 0.13;
        if (k > 0 && k < 1) {
          up = Math.max(up, hop.high * Math.sin(Math.PI * k));
          jolt += 0.025 * Math.sin(TURN * k) * (1 - k);
        }
      }
      const r = POCKET + (LANDING - POCKET) * (1 - s) ** 2.2 + up * 0.8;
      return { angle: rotor(t) + from + moved + jolt, r, up, speed: (go * ease * (1 - s) ** (ease - 1)) / span };
    }
    return { angle: rotor(t) + wanted, r: POCKET, up: 0, speed: 0 };
  };
  return { drop, land, rest, at, knocks };
}

// ------------------------------------------------------------------ drawing

const pictures = new Map<string, HTMLImageElement>();
function picture(name: string) {
  let image = pictures.get(name);
  if (!image) {
    image = new Image();
    image.decoding = 'async';
    image.src = `/spin/${name}.webp`;
    pictures.set(name, image);
  }
  return image;
}
const ready = (image: HTMLImageElement) => image.complete && image.naturalWidth > 0;

/** Fetches the wheel's pictures ahead of time. */
export const preloadWheel = () => ['wheel-bowl', 'wheel-rotor'].forEach(picture);

export type SpinScene = {
  /** The spin on now, once its number is known; or where the ball lies from the last spin. */
  spin: { id: number; result: number; startsAt: number } | null;
  resting: number | null;
};

export type SpinView = { set(scene: SpinScene): void; destroy(): void };

/** Draws the wheel into `canvas` every frame, by `clock`, until destroyed. */
export function createSpinView(canvas: HTMLCanvasElement, clock: () => number): SpinView {
  const ctx = canvas.getContext('2d')!;
  const bowl = picture('wheel-bowl');
  const rotor = picture('wheel-rotor');
  let scene: SpinScene = { spin: null, resting: null };
  let path: SpinPath | null = null;
  let frame = 0;
  // The pictures, resized once with the browser's best filter to the canvas's size in pixels. Shrinking a big
  // picture on every frame uses a quick filter and looks soft; drawn at its own size, it stays sharp.
  let fitted: { size: number; bowl: ImageBitmap; rotor: ImageBitmap } | null = null;
  let fitting = 0;
  const fit = (size: number) => {
    if (fitted?.size === size || fitting === size || !ready(bowl) || !ready(rotor)) return;
    fitting = size;
    const resize = (image: HTMLImageElement) =>
      createImageBitmap(image, { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' });
    Promise.all([resize(bowl), resize(rotor)]).then(
      ([b, r]) => {
        if (fitting !== size) return void (b.close(), r.close());
        fitted?.bowl.close();
        fitted?.rotor.close();
        fitted = { size, bowl: b, rotor: r };
      },
      () => (fitting = 0),
    );
  };

  const draw = () => {
    frame = requestAnimationFrame(draw);
    const size = Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2));
    if (size === 0) return;
    if (canvas.width !== size) canvas.width = canvas.height = size;
    const now = clock();
    const scale = size / PICTURE;
    fit(size);
    const sharp = fitted?.size === size ? fitted : null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    if (sharp) ctx.drawImage(sharp.bowl, 0, 0);
    else if (ready(bowl)) ctx.drawImage(bowl, 0, 0, size, size);
    const turn = rotorAngle(now);
    if (sharp || ready(rotor)) {
      ctx.setTransform(1, 0, 0, 1, size / 2, size / 2);
      ctx.rotate(turn);
      ctx.drawImage(sharp ? sharp.rotor : rotor, -size / 2, -size / 2, size, size);
    }
    ctx.setTransform(scale, 0, 0, scale, size / 2, size / 2);

    const { spin } = scene;
    const t = spin ? (now - spin.startsAt) / 1000 : -Infinity;
    if (spin && t >= 0 && path) {
      // A very fast ball leaves a faint trail of a few copies just behind it; a slower one is drawn sharp.
      const where = path.at(t);
      const copies = clamp(Math.round(Math.abs(where.speed) * 0.6), 1, 4);
      for (let k = copies - 1; k >= 0; k--) {
        const p = k === 0 ? where : path.at(t - (k / copies) * 0.008);
        drawBall(ctx, p.angle, p.r, p.up, k === 0 ? 1 : 0.25 / copies, k === 0);
      }
    } else if (scene.resting !== null && !(spin && t > -3.5)) {
      drawBall(ctx, turn + WHEEL.indexOf(scene.resting) * STEP, POCKET, 0, 1, true);
    }
  };
  frame = requestAnimationFrame(draw);

  return {
    set(next) {
      const changed = next.spin?.id !== scene.spin?.id || next.spin?.result !== scene.spin?.result;
      scene = next;
      if (changed) path = next.spin ? planSpin(next.spin.id, next.spin.result, next.spin.startsAt) : null;
    },
    destroy() {
      cancelAnimationFrame(frame);
      fitted?.bowl.close();
      fitted?.rotor.close();
    },
  };
}

/** An ivory ball and its shadow. Lit from all round, a little more from the top left of the picture. */
function drawBall(ctx: CanvasRenderingContext2D, angle: number, r: number, up: number, alpha: number, shadow: boolean) {
  const x = r * Math.sin(angle);
  const y = -r * Math.cos(angle);
  const size = BALL * (1 + up * 6);
  ctx.globalAlpha = alpha;
  if (shadow) {
    const spread = size * (1.25 + up * 40);
    const shade = ctx.createRadialGradient(x + up * 0.4, y + up * 0.6, 0, x + up * 0.4, y + up * 0.6, spread);
    shade.addColorStop(0, `rgba(0,0,0,${0.55 / (1 + up * 90)})`);
    shade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(x + up * 0.4, y + up * 0.6, spread, 0, TURN);
    ctx.fill();
  }
  const body = ctx.createRadialGradient(x - size * 0.35, y - size * 0.4, size * 0.05, x, y, size);
  body.addColorStop(0, '#ffffff');
  body.addColorStop(0.35, '#f3efe6');
  body.addColorStop(0.8, '#c9c2b4');
  body.addColorStop(1, '#8e877b');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, y, size, 0, TURN);
  ctx.fill();
  ctx.globalAlpha = 1;
}
