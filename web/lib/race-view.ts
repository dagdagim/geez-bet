// Draws a race on a canvas from the images in public/race, as a trackside camera would see it.
// The camera stands 1.63 m up and looks straight across the track. Anything `metres` away is drawn at
// FOCAL / metres pixels to the metre, so near things are bigger and slide past faster than far ones.
import { createGround, type Ground, type Surface } from './race-ground';
import { METRE, PACE, distance, noise, orderAt, planRace, type RacePlan, type RunResult } from './race-plan';
import { isMotor, numbersTo, SPORTS, type Sport } from './sports';

export type RaceView = {
  /** Gives them a race to run. Until then they wait in the traps. */
  setResult(result: RunResult): void;
  /** The viewer's own zoom, on top of what the camera does. 1 is none. */
  setZoom(zoom: number): void;
  destroy(): void;
};

/** How one sport looks. Distances are in units of 165 to a metre, unless it says metres. */
type Look = {
  /**
   * The runners' pictures: this and the number. An animal's has one full gallop, taken from photographs of a real one.
   * A motorbike's or car's is one picture, whose wheels are turned as it goes.
   */
  sheet: string;
  /** Null for motor races, whose shadow is drawn. */
  shadow: string | null;
  frames: number;
  /** Frames in a row. */
  columns: number;
  /** In picture pixels. `middle` is where the animal is placed by, and `ground` is under its feet. */
  cell: { width: number; height: number; middle: number; ground: number; shadow: number };
  /** Units per picture pixel. */
  unit: number;
  /** Ground covered in one gallop. */
  stride: number;
  /** From the middle to the nose. */
  nose: number;
  /** Metres from the camera to each number's path, in a race of `field`. 1 is on the rail. */
  lane: (n: number, field: number) => number;
  pack: number;
  rail: number;
  /** Metres above the ground. */
  camera: number;
  /** Metres over which the track gets lighter. */
  near: [number, number];
  /** Once this far out, nothing of an animal is left in its trap. */
  clear: number;
  surface: Surface;
  /** Asphalt only: metres from the camera to the near side of the track. */
  edge: number;
  hare: boolean;
  /** Motor races: in picture pixels, the middle and radius of each wheel, which turns. */
  wheels: { x: number; y: number; r: number }[];
  /**
   * Motor races: a picture the size of each runner's, opaque where the wheels show. Only that turns; whatever is in
   * front of a wheel, such as a swingarm or a brake caliper, is drawn over it again.
   */
  mask: string | null;
  /** What the feet throw up. */
  dust: { soft: number; grain: string; size: number };
  /** How far ahead of the leader the camera may get on its way to the line, as a part of what it sees on that side. */
  early: number;
  /** The point of the opening picture to push in on, as parts of its width and height. */
  focus: [number, number];
  /**
   * Pictures that differ. The rail's are 4 m wide, from `railFoot` metres up. Motor races have no opening picture and
   * no traps: they wait on the line, under the start lights.
   */
  scenery: { start: string | null; stadium: string; infield: string; rail: string; railMoving: string; traps: string | null };
  railFoot: number;
};
const LOOKS: Record<Sport, Look> = {
  dogs: {
    sheet: 'dog-', shadow: 'shadow', frames: 23, columns: 5,
    cell: { width: 740, height: 336, middle: 374, ground: 322, shadow: 40 },
    unit: 0.45, stride: 740, nose: 126,
    lane: (n) => 8.3 + (6 - n) * 0.9, pack: 10.5, rail: 14, camera: 1.63, near: [6.8, 9.6], clear: 520,
    surface: 'sand', edge: 0, hare: true, wheels: [], mask: null, dust: { soft: 0.62, grain: '#8f7150', size: 1 }, early: 0.45, focus: [0.4, 0.66],
    scenery: {
      start: 'start', stadium: 'stadium', infield: 'infield', rail: 'rail', railMoving: 'rail-moving', traps: 'traps',
    },
    railFoot: -0.015,
  },
  horses: {
    sheet: 'horse-', shadow: 'horse-shadow', frames: 16, columns: 4,
    cell: { width: 690, height: 454, middle: 393, ground: 440, shadow: 40 },
    unit: 0.84, stride: 1032, nose: 234,
    lane: (n) => 14.2 + (8 - n) * 0.95, pack: 17.5, rail: 22, camera: 2.6, near: [11.5, 15.5], clear: 900,
    surface: 'turf', edge: 0, hare: false, wheels: [], mask: null, dust: { soft: 0.1, grain: '#2f2c17', size: 1.6 }, early: 0.1, focus: [0.46, 0.5],
    scenery: {
      start: 'h-start', stadium: 'h-stadium', infield: 'h-infield', rail: 'h-rail', railMoving: 'h-rail-moving', traps: 'h-traps',
    },
    railFoot: -0.03,
  },
  motorbikes: {
    sheet: 'bike-', shadow: null, frames: 1, columns: 1,
    // From art/render/bike.json: 0.00303 m to the picture pixel.
    cell: { width: 900, height: 540, middle: 450, ground: 486.8, shadow: 0 },
    unit: 0.4997, stride: 1, nose: 172,
    // Six bikes are 1.6 m apart; more close up, so fifteen still fit inside the wall.
    lane: (n, field) => 11 + (field - n) * Math.min(1.6, 10.5 / (field - 1)), pack: 15, rail: 22.5, camera: 2.2, near: [10, 16], clear: 0,
    surface: 'asphalt', edge: 9.2, hare: false,
    wheels: [{ x: 217, y: 387.7, r: 104.3 }, { x: 689.7, y: 392.6, r: 99.3 }], mask: 'bike-mask',
    dust: { soft: 0.34, grain: '#262626', size: 1.2 }, early: 0.2, focus: [0.5, 0.5],
    scenery: { start: null, stadium: 'm-stadium', infield: 'h-infield', rail: 'm-rail', railMoving: 'm-rail-moving', traps: null },
    railFoot: -0.09,
  },
  cars: {
    sheet: 'car-', shadow: null, frames: 1, columns: 1,
    // From art/render/car.json: 0.00407 m to the picture pixel.
    cell: { width: 1400, height: 460, middle: 712.3, ground: 401, shadow: 0 },
    unit: 0.6721, stride: 1, nose: 417,
    // Six cars are 2.4 m apart; more close up, so fifteen still fit inside the wall.
    lane: (n, field) => 12 + (field - n) * Math.min(2.4, 14 / (field - 1)), pack: 18, rail: 27.5, camera: 2.4, near: [11, 19], clear: 0,
    surface: 'asphalt', edge: 9.8, hare: false,
    wheels: [{ x: 356.5, y: 347.4, r: 91.3 }, { x: 1051.4, y: 347.4, r: 91.3 }], mask: 'car-mask',
    dust: { soft: 0.4, grain: '#262626', size: 2 }, early: 0.2, focus: [0.5, 0.5],
    scenery: { start: null, stadium: 'm-stadium', infield: 'h-infield', rail: 'm-rail', railMoving: 'm-rail-moving', traps: null },
    railFoot: -0.09,
  },
};
const GRAINS = 26;

// The picture is planned 520 pixels high and scaled to fit.
const HEIGHT = 520;
/** Screens wider or narrower than this, for that height, show less or more above and below. */
const WIDEST = 1040;
const NARROWEST = 560;
const MOST_PIXELS = 2_600_000;
const HORIZON = 0.35;
const FOCAL = 1452;
const TRAP_FRONT = 25; // the gates stand just ahead of the waiting noses
const TRAP_VIEW = TRAP_FRONT + 1.9 * METRE; // where the traps were photographed from
const GRID_VIEW = -1.1 * METRE; // where the camera waits on a motor race's grid: the noses a little right of the middle, the lights beyond
const CUT = -2.6; // seconds before the off when the picture changes from the traps to the trackside camera
const GATES_OPEN = 0.14; // seconds
const HARE_LEAD = 3 * METRE;
/** Moments drawn out of sight beforehand: the traps opening, everyone coming out, and in full flight. */
const REHEARSAL = [0.1, 0.25, 0.6, 1.5, 4];
const AFTER = 5.4; // seconds shown after the last one is home

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const mod = (v: number, n: number) => ((v % n) + n) % n;
const smooth = (v: number, from: number, to: number) => {
  const t = clamp((v - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ images

/** The pictures for a race, except the animals. */
const sceneryOf = (look: Look) => [
  ...Object.values(look.scenery), 'sand', 'grass', 'post', look.shadow, look.mask, ...(look.hare ? ['lure'] : []),
  ...(look.surface === 'asphalt' ? ['asphalt'] : []),
].filter((name): name is string => name !== null);

// Kept unpacked between races. An ordinary image is only unpacked when it is first drawn, which would stop the
// picture just as they come out.
const pictures = new Map<string, ImageBitmap>();
const loading = new Map<string, Promise<void>>();

/** Fetches and unpacks a picture. Asked for again, it is the same one, unless it failed. */
function load(name: string) {
  let job = loading.get(name);
  if (!job) {
    job = fetch(`/race/${name}.webp`)
      .then((response) => {
        if (!response.ok) throw new Error(`${name}: ${response.status}`);
        return response.blob();
      })
      .then((blob) => createImageBitmap(blob))
      .then((picture) => void pictures.set(name, picture));
    loading.set(name, job);
    job.catch(() => loading.delete(name));
  }
  return job;
}

// Setting up the ground takes a moment too, so one is made while there is time and kept for every race.
let ground: Ground | null | undefined;

/** `asphalt`: whether the track needs its picture. A ground made without it is made again once it is here. */
function getGround(asphalt = false) {
  if (ground?.lost()) ground = undefined;
  const sand = pictures.get('sand'), grass = pictures.get('grass'), tarmac = pictures.get('asphalt');
  if (ground && asphalt && tarmac && !ground.hasAsphalt) ground = undefined;
  if (ground === undefined && sand && grass) ground = createGround({ sand, grass, asphalt: tarmac });
  return ground;
}

/** Gets every picture ready ahead of the race, so that it starts without a wait. `numbers`: those the runners wear. */
export function preloadPictures(sport: Sport, numbers: number[]) {
  const look = LOOKS[sport];
  // Those of the other sport, or of bikes not in this race, would only take up memory.
  const names = [...sceneryOf(look), ...numbers.map((n) => look.sheet + n)];
  for (const name of pictures.keys()) {
    if (names.includes(name)) continue;
    pictures.get(name)!.close();
    pictures.delete(name);
    loading.delete(name);
  }
  for (const name of names) load(name).catch(() => {}); // asked for again at the race
  const asphalt = look.surface === 'asphalt';
  Promise.all(['sand', 'grass', ...(asphalt ? ['asphalt'] : [])].map(load)).then(() => getGround(asphalt), () => {});
}

// ------------------------------------------------------------------ view

export function createRaceView(
  canvas: HTMLCanvasElement,
  options: {
    sport: Sport;
    traps: number[];
    /** The number each of `traps` wears, which picks its picture: a bike's or car's own, when races draw from a pool. */
    numbers: number[];
    seconds: number;
    /** Running speed in percent: how far they run in `seconds`. Their legs keep step, as they go by the ground covered. */
    pace: number;
    /** Seconds since the traps opened. Negative before that. */
    clock: () => number;
    /** For visitors who asked for less motion: the traps, and nothing moving. */
    still: boolean;
    onOrder: (traps: number[]) => void;
    /** Called every frame with the race clock. */
    onTime: (clock: number) => void;
  },
): RaceView {
  const { sport } = options;
  const look = LOOKS[sport];
  const { length } = PACE[sport];
  const SPEED = (PACE[sport].speed * options.pace) / 100; // the hare and the motion blur keep up with them
  const PACK = look.pack;
  const RAIL = look.rail;
  const { scenery } = look;
  const pictureOf = new Map(options.traps.map((trap, i) => [trap, look.sheet + options.numbers[i]]));
  const wanted = [...sceneryOf(look), ...pictureOf.values()];
  const bigger = length / PACE.dogs.length; // than a dog, for which the camera work was made
  const screen = canvas.getContext('2d')!;
  let ctx = screen;
  const traps = [...options.traps].sort((a, b) => a - b);
  const lane = (n: number) => look.lane(n, traps.length);
  let race: RacePlan | null = null;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gone = false;
  let shown = '';
  let lastNow = 0;
  let userZoom = 1;
  let wantedUserZoom = 1;
  // Pictures the graphics card has not had yet.
  const unseen = wanted.filter((name) => name !== scenery.start);
  const motor = isMotor(sport);
  // The wheels of each runner, cut from its picture once it is here: sharp, and blurred for when they spin fast.
  const wheels = new Map<number, Wheel[]>();
  const rehearsal = options.still ? [] : [...REHEARSAL];

  const redraw = () => {
    if (!frame && !gone) frame = requestAnimationFrame(render);
  };
  for (const name of wanted) load(name).then(redraw, () => {});
  const dust = makeDust(motor ? '215,215,220' : '190,158,120'); // tyre smoke, or sand

  function render(now: number) {
    frame = 0;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return redraw(); // not on screen, or just taken off the page
    // Sharp, but never more pixels than a slow device can fill at full screen.
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MOST_PIXELS / (w * h)));
    if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio);
    if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio);
    ctx.imageSmoothingQuality = 'high';

    const t = options.still ? -Infinity : options.clock();
    const dt = clamp((now - lastNow) / 1000, 0, 0.1);
    lastNow = now;
    userZoom += (wantedUserZoom - userZoom) * (1 - Math.exp(-dt * 8));
    const easing = Math.abs(wantedUserZoom - userZoom) > 0.002;

    if (motor) {
      // On the line under the lights, then racing: the same camera all along.
      drawRace(w, h, ratio, Math.max(t, -12));
      if (t < 0) warmUp(w, h, ratio);
      if (t > -14 || easing || (race && t < race.last + AFTER)) redraw();
      else if (Number.isFinite(t)) wakeAt(-14 - t);
    } else if (t < CUT || (!race && t > 4)) {
      drawStart(w, h, ratio, t);
      warmUp(w, h, ratio);
      if (t > -10 || easing) redraw();
      else if (Number.isFinite(t)) wakeAt(-10 - t);
    } else {
      drawRace(w, h, ratio, t);
      redraw();
      if (race && t > race.last + AFTER && !easing) {
        cancelAnimationFrame(frame); // everyone has run out of view
        frame = 0;
      }
    }
    options.onTime(t);
  }

  /**
   * Gets the graphics card ready while they are still in the traps, a little in each frame. First the race
   * pictures, one at a time, then a rehearsal. Both are drawn over the waiting picture, too faint to see.
   */
  function warmUp(w: number, h: number, ratio: number) {
    if (unseen.length === 0) return rehearse(w, h, ratio);
    const at = unseen.findIndex((name) => pictures.has(name));
    if (at === -1) return;
    const [name] = unseen.splice(at, 1);
    const img = pictures.get(name)!;
    ctx.globalAlpha = 0.004;
    ctx.drawImage(img, 0, 0, w, h);
    ctx.globalAlpha = 1;
    redraw();
  }

  /** Draws a moment of a made-up race out of sight. Anything drawn for the first time can hold the picture up. */
  function rehearse(w: number, h: number, ratio: number) {
    const t = rehearsal.shift();
    if (t === undefined) return;
    const real = race;
    const hidden = document.createElement('canvas');
    hidden.width = canvas.width;
    hidden.height = canvas.height;
    ctx = hidden.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    race = planRace(sport, { order: traps, times: traps.map((_, i) => 30 + i * 0.1) }, options.seconds, options.pace);
    drawRace(w, h, ratio, t);
    race = real;
    ctx = screen;
    ctx.globalAlpha = 0.004;
    ctx.drawImage(hidden, 0, 0, w, h);
    ctx.globalAlpha = 1;
    redraw();
  }

  function wakeAt(seconds: number) {
    clearTimeout(timer);
    timer = setTimeout(redraw, seconds * 1000);
  }

  /** The traps before the race, with a slow push in as the off gets near. */
  function drawStart(w: number, h: number, ratio: number, t: number) {
    const img = scenery.start ? pictures.get(scenery.start) : undefined;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#0d1526';
    ctx.fillRect(0, 0, w, h);
    if (!img) return;
    const push = lerp(1, 1.24, smooth(t, -10, CUT + 1)) * userZoom;
    const size = Math.max(w / img.width, h / img.height) * push;
    const [x, y] = look.focus;
    const wide = img.width * size, high = img.height * size;
    ctx.drawImage(img, clamp(w * 0.46 - wide * x, w - wide, 0), clamp(h * 0.6 - high * y, h - high, 0), wide, high);
  }

  /** The point across the picture that zooming keeps in place: the gates at first, then the middle. */
  const anchorAt = (opening: number) => lerp(0.5, 0.2, opening);

  /** What the camera operator does: how close, and where the camera points, in units along the track. */
  function shotAt(time: number, w: number, scale: number) {
    const seconds = options.seconds;
    const last = race ? race.last : Infinity;
    const t = Math.min(time, last + AFTER - 1.6); // then stand still while they pull away
    const ahead = traps.map((trap) => (race ? distance(race, trap, t) : 0)).sort((a, b) => b - a);
    const lead = ahead[0], third = ahead[2], tail = ahead[ahead.length - 1];
    const view = w / scale;

    // Close on the gates, then pull back with them. A motor race has no gates: the whole grid is in the picture.
    const opening = motor ? 0 : 1 - smooth(t, 0.3, 2.1);
    const closing = smooth(t, seconds - 2.6, seconds - 0.4); // tighten for the line
    const middle = smooth(t, 3.6, 5.6) * (1 - smooth(t, 7.8, 9.6)); // a closer look at the leaders
    const wish = 1.1 + opening * 0.45 + middle * 0.35 + closing * 0.16;
    const room = Math.max(1, (view * 0.94) / (lead - third + 380 * bigger)); // keep the first three in the picture
    const zoom = Math.min(Math.min(wish, lerp(room, wish, opening)) * userZoom, 3);

    // How much track is in the picture left and right of where the camera points.
    const anchor = anchorAt(opening) * view;
    const left = view / 2 - anchor + anchor / zoom;
    const right = (view - anchor) / zoom + anchor - view / 2;

    // Stay with the pack, or with the leaders when close in.
    const tight = clamp(zoom - 1, 0, 1);
    const follow = lerp(lead * 0.6 + tail * 0.4, lead * 0.8 + third * 0.2, tight) - 70 * bigger;
    const aim = Math.max(follow, lead + 60 * bigger - right * 0.92);
    const start = motor ? GRID_VIEW : TRAP_VIEW;
    let camera = lerp(start, Math.max(aim, start), smooth(t, 0.2, 0.9));
    if (race && t > seconds - 3) {
      // Be at the line just before the winner, wait for the last one, then go after them.
      const ready = Math.min(lerp(camera, race.total, smooth(t, seconds - 1.6, seconds - 0.5)), lead + left * look.early, race.total);
      camera = lerp(ready, aim, smooth(t, last - 0.05, last + 0.95));
    }
    return { zoom, opening, camera };
  }

  function drawRace(w: number, h: number, ratio: number, t: number) {
    const s = clamp(h / HEIGHT, w / WIDEST, w / NARROWEST);
    const spare = h - HEIGHT * s;
    const top = spare * (spare > 0 ? 0.6 : 0.45); // of the planned picture
    const horizon = top + HEIGHT * s * HORIZON;
    const scale = (metres: number) => (FOCAL * s) / (metres * METRE); // pixels per unit
    const floor = (metres: number) => horizon + look.camera * METRE * scale(metres);
    const field = traps.map((trap) => ({ trap, d: race ? distance(race, trap, t) : 0 }));
    const lead = Math.max(...field.map((f) => f.d));
    const finish = race ? race.total : Infinity;

    // The shot follows from the race clock alone, so a slow device drops pictures but never loses the runners.
    const { zoom: z, opening, camera } = shotAt(t, w, scale(PACK));
    const speed = Math.abs(camera - shotAt(t - 1 / 60, w, scale(PACK)).camera) * 60;
    const blur = Math.min(speed, SPEED * 1.2) / 80; // an eightieth of a second per picture
    const anchorX = w * anchorAt(opening);
    const anchorY = top + HEIGHT * s * lerp(0.8, 0.74, opening);
    const X = (d: number, metres: number) => w / 2 + (d - camera) * scale(metres);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#0b1020';
    ctx.fillRect(0, 0, w, h);
    const lens = () => ctx.setTransform(ratio * z, 0, 0, ratio * z, ratio * anchorX * (1 - z), ratio * anchorY * (1 - z));

    // ---- ground, then the far side of the stadium and the infield standing on it
    const floorPicture = getGround()?.draw({
      width: canvas.width, height: canvas.height, zoom: z,
      anchorX: anchorX * ratio, anchorY: anchorY * ratio, horizon: horizon * ratio,
      focal: FOCAL * s * ratio, cameraHeight: look.camera * METRE, cameraX: camera, blur,
      finish: Number.isFinite(finish) ? finish : -1e6,
      rail: RAIL, near: look.near, surface: look.surface, edge: look.edge,
    });
    if (floorPicture) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(floorPicture, 0, 0);
      lens();
    } else {
      lens();
      ctx.fillStyle = '#2f4a26';
      ctx.fillRect(0, horizon, w, h);
      ctx.fillStyle = { sand: '#8a6d4f', turf: '#3f6331', asphalt: '#3b3c40' }[look.surface];
      ctx.fillRect(0, floor(RAIL), w, h);
    }
    const strip = (name: string, metres: number, span: number, bottom: number, crop = 1, start = 0) => {
      const img = pictures.get(name);
      if (!img) return;
      const m = scale(metres) * METRE;
      const perMetre = img.width / span;
      const high = img.height * crop;
      const y = floor(metres) - (bottom + img.height / perMetre) * m;
      const wide = span * m;
      // Only the part on screen: the window in unzoomed pixels.
      const from = anchorX - anchorX / z, to = anchorX + (w - anchorX) / z;
      // Join the copies on whole pixels, or a thin line shows between them.
      const pixel = (x: number) => Math.round(((x - anchorX) * z + anchorX) * ratio);
      const top = ((y - anchorY) * z + anchorY) * ratio;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (let x = from - mod(from - X(start * METRE, metres), wide); x < to; x += wide) {
        ctx.drawImage(
          img, 0, 0, img.width, high,
          pixel(x), top, pixel(x + wide) - pixel(x), (high / perMetre) * m * z * ratio,
        );
      }
      lens();
    };
    strip(scenery.stadium, 84, 120, -0.4, 0.963);
    strip(scenery.infield, 35, 80, -0.2, 1, 32);

    // ---- the rail, the hare running along it, and the winning post
    const moving = clamp(speed / 1500, 0, 1);
    if (moving < 1) strip(scenery.rail, RAIL, 4, look.railFoot);
    ctx.globalAlpha = moving;
    if (moving > 0) strip(scenery.railMoving, RAIL, 4, look.railFoot);
    ctx.globalAlpha = 1;
    const thing = (name: string, d: number, metres: number, wide: number, middle: number, bottom: number) => {
      const img = pictures.get(name);
      if (!img) return;
      const m = scale(metres) * METRE;
      const high = (wide * img.height) / img.width;
      ctx.drawImage(img, X(d, metres) + (middle - wide / 2) * m, floor(metres) - (bottom + high) * m, wide * m, high * m);
    };
    if (Number.isFinite(finish)) thing('post', finish, RAIL + 0.3, 1.4, 0, -0.05);
    // The hare sweeps past the traps just before they open, then stays a few metres ahead of the leader.
    const hare = t < 0.7 ? (t + 0.55) * SPEED * 1.05 : Infinity;
    if (look.hare) thing('lure', Math.min(hare, lead + HARE_LEAD + (race ? Math.sin(t * 0.9) * 60 : 0)), RAIL - 0.14, 1.2, -0.18, 0);

    // ---- starting traps, or the start lights
    if (motor) drawLights(X, floor, scale, t);
    const gates = scenery.traps ? pictures.get(scenery.traps) : undefined;
    const shift = (TRAP_VIEW - camera) * scale(PACK);
    const trapsInView = shift > -w;
    if (trapsInView && gates) {
      const high = gates.height / 5;
      const open = race ? Math.round(clamp((t + 0.06) / (GATES_OPEN + 0.06), 0, 1) * 4) : 0;
      // This picture covers x 0-56% and y 14-98% of a 1040 x 520 frame.
      ctx.drawImage(
        gates, 0, open * high, gates.width, high,
        w / 2 + shift - 520 * s, top + 72.8 * s, 1040 * 0.56 * s, HEIGHT * 0.84 * s,
      );
    }

    // ---- the runners, far side first
    if (motor || (race && t > GATES_OPEN)) {
      for (const { trap, d } of field) {
        const metres = lane(trap);
        const k = scale(metres);
        const x = X(d - look.nose, metres);
        const reach = look.cell.width * look.unit; // a car is longer than an animal
        if (x < -reach * k || x > w + reach * k) continue;
        ctx.save();
        if (d < look.clear) {
          ctx.beginPath(); // hidden by the side of the box until out of it
          ctx.rect(X(TRAP_FRONT, metres - 0.43), 0, w * 2, h);
          ctx.clip();
        }
        if (motor) {
          const before = race ? distance(race, trap, t - 1 / 60) : 0;
          drawVehicle(trap, x, floor(metres), k, d, (d - before) * 60, t);
          // Smoke from the back tyre as it launches.
          const tyre = x + (look.wheels[0].x - look.cell.middle) * look.unit * k;
          if (d > 0 && d < 40 * METRE) drawDust(tyre, floor(metres), k, d, trap, 1 - d / (40 * METRE));
        } else {
          const plan = race!.plans.get(trap)!;
          const phase = mod((d / (look.stride * lerp(0.94, 1.06, noise(trap)))) * plan.cadence + plan.phase, 1);
          drawRunner(trap, x, floor(metres), k * lerp(0.97, 1.04, noise(trap + 8)), Math.floor(phase * look.frames));
          if (d > 60) drawDust(x, floor(metres), k, d, trap);
        }
        ctx.restore();
      }
    }

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawLens(w, h);

    if (race && t > 0.25 && ctx === screen) {
      const order = orderAt(race, t);
      if (order.join() !== shown) {
        shown = order.join();
        options.onOrder(order);
      }
    }
  }

  function drawRunner(trap: number, x: number, y: number, k: number, n: number) {
    const { cell, columns, unit } = look;
    const u = unit * k;
    const shadow = look.shadow ? pictures.get(look.shadow) : undefined;
    const img = pictures.get(pictureOf.get(trap)!);
    if (shadow) {
      // One soft shadow straight below and a longer one away from the lights.
      for (const [alpha, dx, stretch] of [[0.7, 0, 1], [0.28, -34 * bigger, 1.9]]) {
        ctx.globalAlpha = alpha;
        const high = cell.shadow * u * stretch * 1.15;
        ctx.drawImage(
          shadow, 0, n * cell.shadow, cell.width, cell.shadow,
          x - cell.middle * u + dx * k, y - high * 0.5, cell.width * u, high,
        );
      }
      ctx.globalAlpha = 1;
    }
    if (img) {
      ctx.drawImage(
        img, (n % columns) * cell.width, Math.floor(n / columns) * cell.height, cell.width, cell.height,
        x - cell.middle * u, y - cell.ground * u, cell.width * u, cell.height * u,
      );
    }
  }

  /**
   * A motorbike or car: its shadow, the picture, then each wheel turned as far as it has rolled. `speed` is in units
   * a second. A wheel turning faster than the eye can follow is drawn from its blurred copy.
   */
  function drawVehicle(trap: number, x: number, y: number, k: number, d: number, speed: number, t: number) {
    const img = pictures.get(pictureOf.get(trap)!);
    if (!img) return;
    const { cell, unit } = look;
    const u = unit * k;
    // A little shake from the road and the engine, more at speed, and none while they wait.
    const shake = (speed > 0 ? 0.6 + Math.min(speed / 9000, 1) : 0.15) * Math.sin(t * 61 + trap * 7) * Math.sin(t * 23 + trap) * k;
    const left = x - cell.middle * u, top = y - cell.ground * u + shake;
    const shadow = ctx.createRadialGradient(x, y, 0, x, y, cell.width * u * 0.5);
    shadow.addColorStop(0, 'rgba(0,0,0,0.5)');
    shadow.addColorStop(0.7, 'rgba(0,0,0,0.28)');
    shadow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, 0.09);
    ctx.translate(-x, -y);
    ctx.fillStyle = shadow;
    ctx.fillRect(x - cell.width * u * 0.5, y - cell.width * u * 0.5, cell.width * u, cell.width * u);
    ctx.restore();
    ctx.drawImage(img, left, top, cell.width * u, cell.height * u);
    const mask = look.mask ? pictures.get(look.mask) : undefined;
    if (!mask) return; // the wheels stand still until it is here
    let cut = wheels.get(trap);
    if (!cut) wheels.set(trap, (cut = cutWheels(img, mask, look.wheels)));
    look.wheels.forEach((wheel, i) => {
      const r = wheel.r * u;
      const turn = d / (wheel.r * unit); // radians rolled
      const spin = speed / (wheel.r * unit) / 60; // radians in one picture
      ctx.save();
      ctx.translate(left + wheel.x * u, top + wheel.y * u);
      ctx.rotate(turn);
      const blurred = clamp((spin - 0.12) / 0.25, 0, 1);
      if (blurred < 1) ctx.drawImage(cut[i].sharp, -r, -r, r * 2, r * 2);
      if (blurred > 0) {
        ctx.globalAlpha = blurred;
        ctx.drawImage(cut[i].blurred, -r, -r, r * 2, r * 2);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      ctx.drawImage(cut[i].front, left + (wheel.x - wheel.r) * u, top + (wheel.y - wheel.r) * u, r * 2, r * 2);
    });
  }

  /**
   * Five red lights in a box by the wall, just past the line. They come on one a second and all go out for the
   * start, as at a real circuit.
   */
  function drawLights(X: (d: number, metres: number) => number, floor: (metres: number) => number, scale: (metres: number) => number, t: number) {
    const metres = RAIL - 0.6;
    const m = scale(metres) * METRE; // pixels to the metre
    const x = X(TRAP_FRONT + 3 * METRE, metres);
    const ground = floor(metres);
    // Low on a post by the wall, where a trackside camera this close still sees them.
    const width = 2 * m, height = 0.5 * m, top = ground - 2.05 * m;
    ctx.fillStyle = '#22252b';
    ctx.fillRect(x - 0.08 * m, top + height, 0.16 * m, ground - top - height); // the post
    ctx.fillStyle = '#0c0d10';
    ctx.fillRect(x - width / 2, top, width, height);
    ctx.strokeStyle = '#3a3e46';
    ctx.lineWidth = Math.max(1, 0.03 * m);
    ctx.strokeRect(x - width / 2, top, width, height);
    const lit = t < 0 ? clamp(Math.floor(t + 6), 0, 5) : 0;
    for (let i = 0; i < 5; i++) {
      const cx = x - width / 2 + (i + 0.5) * (width / 5), cy = top + height / 2, r = 0.16 * m;
      const on = i < lit;
      if (on) {
        const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 3.2);
        glow.addColorStop(0, 'rgba(255,40,30,0.55)');
        glow.addColorStop(1, 'rgba(255,40,30,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(cx - r * 3.2, cy - r * 3.2, r * 6.4, r * 6.4);
      }
      const lamp = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, 0, cx, cy, r);
      lamp.addColorStop(0, on ? '#ffd2c8' : '#3a1414');
      lamp.addColorStop(0.45, on ? '#ff2a1c' : '#280c0c');
      lamp.addColorStop(1, on ? '#a00800' : '#140606');
      ctx.fillStyle = lamp;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Sand or turf thrown up behind the feet, or smoke from the tyres at the start: soft clouds and a few hard grains. */
  function drawDust(x: number, y: number, scale: number, run: number, seed: number, strength = 1) {
    const k = scale * look.dust.size;
    const beat = run / 420;
    for (let i = 0; i < 9; i++) {
      const age = mod(beat + i / 9, 1);
      const id = Math.floor(beat + i / 9) * 9 + i + seed * 53;
      const size = (16 + age * 70) * (0.6 + noise(id + 3) * 0.7) * k;
      ctx.globalAlpha = look.dust.soft * strength * (1 - age) ** 1.4;
      ctx.drawImage(
        dust,
        x - (50 + age * 250 + noise(id) * 40) * k - size / 2,
        y - (3 + Math.sin(age * 2.4) * (8 + noise(id + 7) * 26)) * k - size * 0.4,
        size * 1.5, size * 0.8,
      );
    }
    ctx.fillStyle = look.dust.grain;
    const kick = run / 300;
    for (let i = 0; i < GRAINS; i++) {
      const age = mod(kick + i / GRAINS, 1);
      const id = Math.floor(kick + i / GRAINS) * GRAINS + i + seed * 71;
      const size = (1.1 + noise(id) * 1.9) * k;
      ctx.globalAlpha = 0.85 * strength * (1 - age);
      const rise = age * (1 - age) * 4 * (12 + noise(id + 5) * 46);
      ctx.fillRect(x - (64 + age * (90 + noise(id + 9) * 170)) * k, y - rise * k, size * 1.8, size);
    }
    ctx.globalAlpha = 1;
  }

  /** A little darker at the edges, as a camera lens gives. */
  function drawLens(w: number, h: number) {
    const edge = ctx.createRadialGradient(w / 2, h * 0.58, h * 0.5, w / 2, h * 0.58, Math.max(w * 0.72, h * 0.75));
    edge.addColorStop(0, 'rgba(4,6,14,0)');
    edge.addColorStop(1, 'rgba(4,6,14,0.42)');
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, w, h);
  }

  window.addEventListener('resize', redraw);
  document.addEventListener('visibilitychange', redraw);
  redraw();

  return {
    setResult(result) {
      race = planRace(sport, result, options.seconds, options.pace);
      redraw();
    },
    setZoom(value) {
      wantedUserZoom = value;
      redraw();
    },
    destroy() {
      gone = true;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      window.removeEventListener('resize', redraw);
      document.removeEventListener('visibilitychange', redraw);
    },
  };
}

/** What turns, sharp and blurred, and what stands in front of it. */
type Wheel = { sharp: HTMLCanvasElement; blurred: HTMLCanvasElement; front: HTMLCanvasElement };

/** Cuts each wheel out of a runner's picture as a disc, and makes a copy blurred round its middle, as a fast wheel looks. */
function cutWheels(img: ImageBitmap, mask: ImageBitmap, wheels: Look['wheels']): Wheel[] {
  return wheels.map(({ x, y, r }) => {
    const size = Math.ceil(r * 2);
    const disc = () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      return canvas;
    };
    const sharp = disc();
    const c = sharp.getContext('2d')!;
    c.beginPath();
    c.arc(size / 2, size / 2, r, 0, Math.PI * 2);
    c.clip();
    c.drawImage(img, x - r, y - r, size, size, 0, 0, size, size);
    const front = disc();
    const f = front.getContext('2d')!;
    f.drawImage(sharp, 0, 0);
    f.globalCompositeOperation = 'destination-out';
    f.drawImage(mask, x - r, y - r, size, size, 0, 0, size, size);
    c.globalCompositeOperation = 'destination-in';
    c.drawImage(mask, x - r, y - r, size, size, 0, 0, size, size);
    const blurred = disc();
    const b = blurred.getContext('2d')!;
    const copies = 18;
    for (let i = 0; i < copies; i++) {
      b.globalAlpha = 1 / (i + 1); // each copy counts the same in the end
      b.setTransform(1, 0, 0, 1, size / 2, size / 2);
      b.rotate((i / copies) * 0.7);
      b.drawImage(sharp, -size / 2, -size / 2);
    }
    return { sharp, blurred, front };
  });
}

/** `rgb`: the colour of the cloud, as three numbers. */
function makeDust(rgb: string) {
  const puff = document.createElement('canvas');
  puff.width = puff.height = 96;
  const c = puff.getContext('2d')!;
  for (let i = 0; i < 26; i++) {
    const r = 10 + noise(i) * 22;
    const x = 48 + (noise(i + 40) - 0.5) * 46, y = 48 + (noise(i + 80) - 0.5) * 40;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},0.2)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g;
    c.fillRect(0, 0, 96, 96);
  }
  return puff;
}
