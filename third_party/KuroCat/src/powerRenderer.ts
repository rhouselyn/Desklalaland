import imageUrl from './assets/shush-power.webp';
import suitUrl from './assets/shush-power-suit.webp';
import nodUrl from './assets/shush-power-nod.webp';
import suitNodUrl from './assets/shush-power-suit-nod.webp';
import type { ChestStrike } from './shushRenderer';

const images = new Map<string, HTMLImageElement>();
function loadImage(url: string) {
  let image = images.get(url);
  if (!image) {
    image = new Image();
    image.src = url;
    images.set(url, image);
  }
  return image;
}


export function powerAtlas(suited: boolean) {
  return loadImage(suited ? suitUrl : imageUrl);
}

// The ellipse is the footprint glued to the rib cage, in illustration pixels.
const pecs = {
  left: {cx: 170, cy: 316, rx: 48, ry: 44},
  right: {cx: 276, cy: 312, rx: 58, ry: 52},
};
const lapels = {
  left: {cx: 168, cy: 321, rx: 44, ry: 43},
  right: {cx: 284, cy: 309, rx: 55, ry: 56},
};
type Side = keyof typeof pecs;

const textures = new WeakMap<HTMLImageElement, Uint8ClampedArray>();
function texture(art: HTMLImageElement) {
  let data = textures.get(art);
  if (!data) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 450;
    const g = canvas.getContext('2d')!;
    g.drawImage(art, 0, 0, 450, 450);
    data = g.getImageData(0, 0, 450, 450).data;
    textures.set(art, data);
  }
  return data;
}

export function hitsPowerBody(x: number, y: number, suited: boolean) {
  if (x < 0 || x >= 450 || y < 0 || y >= 450) return false;
  const art = powerAtlas(suited);
  return art.naturalWidth > 0 && texture(art)[(Math.floor(y) * 450 + Math.floor(x)) * 4 + 3] > 80;
}

export function preparePowerNod(suited: boolean) {
  return loadImage(suited ? suitNodUrl : nodUrl);
}

function strikeAmount(strike: ChestStrike, now: number) {
  const release = Math.max(0, now - Math.max(strike.at + 95, strike.released));
  if (release > 500) return 0;
  const t = Math.min(1, Math.max(0, now - strike.at) / 86);
  const attack = t * t * (3 - 2 * t);
  const spring = Math.exp(-release / 78) * (Math.cos(release / 38) + 38 / 78 * Math.sin(release / 38));
  return attack * spring;
}


const bodyOutsideHead = new Path2D('M0 0H115V210H320V0H450V450H0Z');

// Trace the inside of the eyelids in the same 450-unit space as the head.
const eyes = [
  {lid: new Path2D('M167 113.45 Q175 110.8 185.9 109 Q187 112.6 184.5 114.4 Q178 117 172.15 117.2 Q169.8 116.6 167 113.45Z'), x: 177, y: 113.4, rx: 3.05, ry: 3.15, travel: 6.1},
  {lid: new Path2D('M207.8 108.65 L209.7 103.7 Q222.2 99.75 234.55 98 Q232.9 103.7 228.3 105.4 Q217.8 108.9 207.8 108.65Z'), x: 221.1, y: 103.35, rx: 4.0, ry: 4.1, travel: 8.3},
];

function drawPowerEyes(ctx: CanvasRenderingContext2D, pose: number, mouseX: number | null, mouseY: number) {
  // Match the rigid transform baked by bake-power-nod.py, including the
  // quantized atlas frame. Convert the pointer to that same head-local space.
  const pitch = -6.5 * Math.PI / 180 * pose;
  const cos = Math.cos(pitch), sin = Math.sin(pitch);
  let dx = 0, dy = 0;
  if (mouseX !== null) {
    const mx = mouseX - 263, my = mouseY - 143 - 1.8 * pose;
    dx = 263 + cos * mx + sin * my - 199;
    dy = 143 - sin * mx + cos * my - 108;
  }
  const distance = Math.max(26, Math.hypot(dx, dy));
  ctx.save();
  ctx.translate(263, 143 + 1.8 * pose);
  ctx.rotate(pitch);
  ctx.translate(-263, -143);
  for (const eye of eyes) {
    ctx.save();
    ctx.clip(eye.lid);
    ctx.fillStyle = '#faf9f7';
    ctx.fillRect(eye.x - 17, eye.y - 8, 34, 16);
    const shift = eye.travel * dx / distance;
    const px = eye.x + shift;
    const py = eye.y - 0.22 * shift + 2.8 * dy / distance;
    ctx.fillStyle = '#181415';
    ctx.beginPath();
    ctx.ellipse(px, py, eye.rx, eye.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = '#fff';
    ctx.arc(px - 0.9, py - 1.1, 0.65, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

export function drawPowerBody(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, nod: number, suited: boolean, mouseX: number | null, mouseY: number, trackEyes: boolean) {
  const art = powerAtlas(suited);
  if (!art.naturalWidth) return;
  const frame = Math.round(nod * 16) - 1;
  const poses = nod > 0 ? preparePowerNod(suited) : undefined;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  if (frame >= 0 && poses?.naturalWidth) {
    ctx.save();
    ctx.clip(bodyOutsideHead, 'evenodd');
    ctx.drawImage(art, 0, 0, 450, 450);
    ctx.restore();
    const w = poses.naturalWidth / 4, h = poses.naturalHeight / 4;
    ctx.drawImage(poses, frame % 4 * w, Math.floor(frame / 4) * h, w, h, 115, 0, 205, 210);
  } else {
    ctx.drawImage(art, 0, 0, 450, 450);
  }
  if (trackEyes) drawPowerEyes(ctx, poses?.naturalWidth ? (frame + 1) / 16 : 0, mouseX, mouseY);
  ctx.restore();
}

// All points on the rim have z=0. The interior rises as a hemisphere and
// displaces towards the key by (sx,sy)*z, with maximum lift at its center.
// Solve the projected surface per pixel, taking the front intersection where
// the inflated surface folds over the stationary rim.
let patch: HTMLCanvasElement | undefined;
let pixels: ImageData | undefined;

type Strikes = Record<Side, ChestStrike | null>;
interface SurfacePose { ax: number; ay: number; k: number }
interface Motion {
  strike: ChestStrike;
  start: SurfacePose;
  pose: SurfacePose;
  at: number;
}
const motions = new WeakMap<Strikes, Partial<Record<Side, Motion>>>();

export function drawPowerChest(ctx: CanvasRenderingContext2D, side: Side, x: number, y: number, scale: number, strikes: Strikes, now: number, suited: boolean) {
  const strike = strikes[side];
  const art = powerAtlas(suited);
  if (!strike || !art.naturalWidth) return;
  const amount = strikeAmount(strike, now);
  if (now > Math.max(strike.at + 95, strike.released) + 500) return;
  const {cx, cy, rx, ry} = (suited ? lapels : pecs)[side];
  const keyY = (strike.y - y) / scale;
  const keyX = (strike.x - x) / scale;
  // A spherical cap can grow wider than its bonded footprint. Its rings
  // obey radius(z)^2 = 1 + 2*k*z - (1+2*k)*z^2. At z=0 the radius is
  // always one. Aim its outer tangent along the line from the base to the key.
  const tx = (keyX - cx) / rx, ty = (keyY - cy) / ry;
  const reach = Math.max(1, Math.hypot(tx, ty));
  const fullSwelling = suited ? Math.min(1.7, (reach - 1) * 1.5) : Math.min(0.46, (reach - 1) * 0.55);
  const travel = (1 + fullSwelling) * Math.sqrt(reach * reach - 1) - fullSwelling * reach;
  let sides = motions.get(strikes);
  if (!sides) { sides = {}; motions.set(strikes, sides); }
  let motion = sides[side];
  if (motion?.strike !== strike) {
    const start = motion && now - motion.at < 100 ? motion.pose : {ax: 0, ay: 0, k: 0};
    sides[side] = motion = {strike, start, pose: {...start}, at: now};
  }
  // Roll directly from one key to the next on rapid same-side strokes.
  const carry = now < strike.at + 86 ? 1 - amount : 0;
  const ax = tx / reach * travel * amount + motion.start.ax * carry;
  const ay = ty / reach * travel * amount + motion.start.ay * carry;
  // Pressure spreads across the footprint early in the downstroke.
  const k = fullSwelling * Math.sin(Math.min(1, Math.abs(amount)) * Math.PI / 2) + motion.start.k * carry;
  motion.pose.ax = ax; motion.pose.ay = ay; motion.pose.k = k;
  motion.at = now;
  if (Math.abs(ax) + Math.abs(ay) + k < 0.002) return;
  const curvature = 1 + 2 * k;
  const quadratic = curvature + ax * ax + ay * ay;
  const zCenter = k / curvature, radius = (1 + k) / Math.sqrt(curvature);
  const midX = cx + rx * ax * zCenter, midY = cy + ry * ay * zCenter;
  const extentX = rx * radius * Math.sqrt(1 + ax * ax / curvature);
  const extentY = ry * radius * Math.sqrt(1 + ay * ay / curvature);
  const x0 = Math.floor(ax > k ? cx - rx : midX - extentX) - 1;
  const x1 = Math.ceil(ax < -k ? cx + rx : midX + extentX) + 1;
  const y0 = Math.floor(ay > k ? cy - ry : midY - extentY) - 1;
  const y1 = Math.ceil(ay < -k ? cy + ry : midY + extentY) + 1;
  const width = x1 - x0, height = y1 - y0;
  patch ??= document.createElement('canvas');
  const g = patch.getContext('2d')!;
  if (!pixels || pixels.width < width || pixels.height < height) {
    patch.width = Math.max(pixels?.width ?? 0, Math.ceil(width / 32) * 32);
    patch.height = Math.max(pixels?.height ?? 0, Math.ceil(height / 32) * 32);
    pixels = g.createImageData(patch.width, patch.height);
  }
  const out = pixels.data, src = texture(art);
  const light = Math.min(1, Math.hypot(ax, ay)) * 0.12;
  const length = Math.hypot(ax, ay);
  const nx = length ? ax / length : 0, ny = length ? ay / length : 1;
  const alongRadius = radius * Math.sqrt(1 + length * length / curvature);
  const alongCenter = length * zCenter;
  const rearCut = k * alongRadius / (radius * radius);
  // Keep the small areola round as the surrounding broad muscle flexes.
  // Locate it in the deformed cross-section once, then preserve its local scale.
  const markX = side === 'left' ? 144 : 292, markY = side === 'left' ? 335 : 337;
  let movedX = 0, movedY = 0;
  if (!suited) {
    const mx = (markX - cx) / rx, my = (markY - cy) / ry;
    const lateral = -ny * mx + nx * my;
    const chord = Math.sqrt(1 - lateral * lateral);
    const across = lateral * radius;
    const near = alongCenter + alongRadius * chord;
    const far = length * chord > rearCut ? -Math.sqrt(Math.max(0, 1-across*across)) : alongCenter - alongRadius*chord;
    const along = far + (near-far) * (0.5 + (nx*mx + ny*my) / (2*chord));
    movedX = cx + rx * (nx*along - ny*across);
    movedY = cy + ry * (ny*along + nx*across);
  }
  for (let row = 0; row < height; row++) {
    const qy = (y0 + row + 0.5 - cy) / ry;
    let outAt = 4 * row * pixels.width;
    for (let col = 0; col < width; col++, outAt += 4) {
      const qx = (x0 + col + 0.5 - cx) / rx;
      const dot = ax * qx + ay * qy + k;
      const disc = dot * dot - quadratic * (qx * qx + qy * qy - 1);
      if (disc < 0) { out[outAt + 3] = 0; continue; }
      const z = (dot + Math.sqrt(disc)) / quadratic;
      if (z <= 0) { out[outAt + 3] = 0; continue; }
      let u: number, v: number;
      if (suited) {
        const materialScale = Math.sqrt((1 + z) / (1 + curvature * z));
        u = (qx - ax * z) * materialScale;
        v = (qy - ay * z) * materialScale;
      } else {
        // Map visible cross-sections to the illustrated front of the pec.
        // Back-projecting skin around the hemisphere folds its under-crease
        // away from the camera and magnifies a sliver of arm or highlight.
        const across = -ny * qx + nx * qy;
        const lateral = across / radius;
        const chord = Math.sqrt(Math.max(0, 1 - lateral * lateral));
        const half = alongRadius * chord;
        const near = alongCenter + half;
        const far = length * chord > rearCut
          ? -Math.sqrt(Math.max(0, 1 - across * across)) : alongCenter - half;
        const t = Math.min(1, Math.max(0, (nx*qx + ny*qy - far) / Math.max(0.0001, near - far)));
        const along = (2*t - 1) * chord;
        u = nx * along - ny * lateral;
        v = ny * along + nx * lateral;
        const dx = x0 + col + 0.5 - movedX, dy = y0 + row + 0.5 - movedY;
        const blend = Math.max(0, Math.min(1, (625 - dx*dx - dy*dy) / 481));
        const rigid = blend * blend * (3 - 2 * blend);
        u += rigid * ((markX + dx - cx) / rx - u);
        v += rigid * ((markY + dy - cy) / ry - v);
      }
      const sample = (Math.floor(cy + ry * v) * 450 + Math.floor(cx + rx * u)) * 4;
      const shade = 1 + light * z * (0.35 - v - 0.45 * u);
      out[outAt] = src[sample] * shade;
      out[outAt + 1] = src[sample + 1] * shade;
      out[outAt + 2] = src[sample + 2] * shade;
      out[outAt + 3] = src[sample + 3];
    }
  }
  g.putImageData(pixels, 0, 0, 0, 0, width, height);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.drawImage(patch, 0, 0, width, height, x0, y0, width, height);
  ctx.restore();
}
