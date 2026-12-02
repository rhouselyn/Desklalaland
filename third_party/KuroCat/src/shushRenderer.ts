import atlasUrl from './assets/shush.png';

let atlas: HTMLImageElement | undefined;
export function shushAtlas(): HTMLImageElement {
  if (!atlas) {
    atlas = new Image();
    atlas.src = atlasUrl;
  }
  return atlas;
}

function eye(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, gazeX: number, gazeY: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.11);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width, 0);
  ctx.quadraticCurveTo(width - 6, 42, width - 18, 42);
  ctx.lineTo(31, 42);
  ctx.closePath();
  ctx.strokeStyle = '#141114';
  ctx.lineWidth = 9;
  ctx.stroke();
  ctx.clip();
  ctx.fillStyle = '#fafaff';
  ctx.fillRect(0, 0, width, 44);
  const pupilX = width * 0.55 + gazeX * width * 0.28;
  const pupilY = 17 + gazeY * 12;
  ctx.fillStyle = '#100f12';
  ctx.beginPath();
  ctx.ellipse(pupilX, pupilY, 19, 23, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'white';
  ctx.beginPath();
  ctx.arc(pupilX - 7, pupilY - 9, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export interface ChestStrike {
  x: number;
  y: number;
  vk: number;
  at: number;
  released: number;
}

let headLayers: {head: Path2D; torso: Path2D; finger: Path2D} | undefined;
function shushHeadLayers() {
  if (!headLayers) {
    // Paths use the atlas pixel coordinates and follow the ink along the jaw and finger.
    const head = new Path2D('M0 0 H627 V382 H466 Q466 398 448 410 L369 454 Q350 461 316 460 L239 449 L184 419 Q173 413 168 405 H0 Z');
    const torso = new Path2D('M0 0 H627 V574 H0 Z');
    torso.addPath(head);
    const finger = new Path2D('M269 427 Q283 409 287 381 Q288 364 290 358 Q296 350 304 355 Q316 359 313 380 Q312 405 303 425 Z');
    headLayers = {head, torso, finger};
  }
  return headLayers;
}

export function drawShushHead(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, gazeX: number, gazeY: number, nod: number) {
  const image = shushAtlas();
  if (!image.naturalWidth) return;
  const {head, finger} = shushHeadLayers();
  ctx.save();
  ctx.translate(x, y + 44 * nod * scale);
  ctx.scale(scale, scale);
  ctx.save();
  ctx.scale(2, 2);
  ctx.clip(head);
  ctx.drawImage(image, 0, 0, 627, 574, 0, 0, 627, 574);
  // Fill the lip segment covered by the fixed finger in the original drawing.
  ctx.clip(finger);
  ctx.fillStyle = '#ffb17e';
  ctx.fillRect(268, 350, 48, 78);
  ctx.fillStyle = '#dd7966';
  ctx.beginPath();
  ctx.moveTo(268, 383);
  ctx.quadraticCurveTo(293, 354, 350, 379);
  ctx.quadraticCurveTo(327, 408, 290, 393);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#1b100c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(265, 385);
  ctx.quadraticCurveTo(305, 350, 352, 381);
  ctx.stroke();
  ctx.restore();
  eye(ctx, 366, 566, 183, gazeX, gazeY);
  eye(ctx, 662, 527, 192, gazeX, gazeY);
  ctx.restore();
}

// Composite the tailored jacket and sleeve once in the original sprite coordinates.
let suitAtlas: HTMLCanvasElement | undefined;
function dressedAtlas(image: HTMLImageElement) {
  if (suitAtlas) return suitAtlas;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d')!;
  const ink = '#171b30';
  function panel(path: string, color: string, edge = ink) {
    const shape = new Path2D(path);
    ctx.fillStyle = color;
    ctx.fill(shape);
    ctx.strokeStyle = edge;
    ctx.lineWidth = 2.8;
    ctx.lineJoin = 'round';
    ctx.stroke(shape);
  }
  panel('M231 419 Q182 423 148 440 Q130 450 124 486 L101 571 L497 573 L526 572 Q514 501 491 450 Q479 431 394 414 Z', '#213778');
  panel('M255 424 L379 417 L399 453 L339 574 L272 574 L231 456 Z', '#edf1fc');
  panel('M313 447 L329 462 L317 573 L310 573 Z', '#d4dded', '#c5cede');
  panel('M245 419 L309 444 L281 470 L248 443 Z M375 416 L320 444 L344 465 L385 435 Z', '#ffffff', '#9baac4');
  panel('M224 423 L246 416 L308 574 L281 558 L209 477 L224 461 L201 456 Z M395 414 L420 428 L444 451 L418 460 L430 471 L336 574 L370 461 Z', '#304c98');
  panel('M453 506 L489 499 L488 506 L451 514 Z', '#182d63');
  ctx.save();
  ctx.clip(shushHeadLayers().head);
  ctx.drawImage(image, 0, 0);
  ctx.restore();

  // The sprite stores the raised hand and forearm on a separate row.
  ctx.save();
  ctx.translate(0, 576);
  ctx.save();
  ctx.clip(new Path2D('M124 57 L149 22 L164 2 Q190 -6 218 0 L238 17 L236 48 L209 71 L167 96 L146 94 Z'));
  ctx.drawImage(image, 0, -576);
  ctx.restore();
  panel('M120 68 L141 49 L163 77 L145 101 Z', '#f5f7fc');
  panel('M12 105 Q21 75 60 71 Q93 66 127 55 L151 89 Q118 128 73 155 Q39 174 18 163 Q2 148 12 105 Z', '#294387');
  panel('M17 145 Q68 138 134 83 Q101 128 69 148 Q38 169 19 158 Z', '#1b3069', '#1b3069');
  ctx.restore();
  suitAtlas = canvas;
  return canvas;
}

export function drawShushBody(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, gazeX: number, gazeY: number, nod: number, suited: boolean) {
  const image = shushAtlas();
  if (!image.naturalWidth) return;
  const sprite = suited ? dressedAtlas(image) : image;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  // Expose the torso underneath when a muscle stretches away from its resting pose.
  const ribShade = ctx.createLinearGradient(690, 970, 910, 1065);
  ribShade.addColorStop(0, suited ? '#dce4f3' : '#f6a775');
  ribShade.addColorStop(0.72, suited ? '#bbc8df' : '#e39668');
  ribShade.addColorStop(1, suited ? '#243974' : '#c47e57');
  ctx.fillStyle = ribShade;
  ctx.beginPath();
  ctx.moveTo(432, 1020);
  ctx.lineTo(618, 914);
  ctx.quadraticCurveTo(767, 889, 878, 943);
  ctx.bezierCurveTo(927, 978, 911, 1079, 939, 1148);
  ctx.lineTo(687, 1148);
  ctx.lineTo(546, 1100);
  ctx.lineTo(445, 1080);
  ctx.fill();
  if (nod > 0) {
    ctx.scale(2, 2);
    ctx.clip(shushHeadLayers().torso, 'evenodd');
    ctx.drawImage(sprite, 0, 0, 627, 574, 0, 0, 627, 574);
  } else {
    ctx.drawImage(sprite, 0, 0, 627, 574, 0, 0, 1254, 1148);
    eye(ctx, 366, 566, 183, gazeX, gazeY);
    eye(ctx, 662, 527, 192, gazeX, gazeY);
  }
  ctx.restore();
}

// Draw both muscles from the same silhouette. The local +Y axis always points
// from the upper chest to the contact point, so sideways reaches cannot shear
// the contour or leave the underside lighting behind on the torso.
export function drawChest(ctx: CanvasRenderingContext2D, side: 'left'|'right', x: number, y: number, scale: number, strike: ChestStrike | null, now: number, suited: boolean) {
  const left = side === 'left';
  const rootX = left ? 527 : 749;
  const rootY = 936;
  let dx = left ? -10 : 10;
  let dy = 159;
  if (strike) {
    const age = Math.max(0, now - strike.at);
    const releaseAge = Math.max(0, now - Math.max(strike.at + 120, strike.released));
    const amount = Math.min(1, age / 58) * Math.exp(-releaseAge / 99) * Math.cos(releaseAge / 45);
    dx += ((strike.x - x) / scale - rootX - dx) * amount;
    dy += ((strike.y - y) / scale - rootY - dy) * amount;
  }
  const length = Math.hypot(dx, dy);
  const width = 138 * Math.min(1.12, Math.max(0.72, Math.sqrt(159 / length)));
  ctx.save();
  ctx.translate(x + rootX * scale, y + rootY * scale);
  ctx.scale(scale, scale);
  ctx.rotate(-Math.atan2(dx, dy));
  ctx.beginPath();
  const hem = length - (suited ? 0 : 12);
  ctx.moveTo(-width * .63, 0);
  ctx.bezierCurveTo(-width * 1.23, length * .15, -width, length * .67, -width * .62, length - 43);
  ctx.bezierCurveTo(-width * .36, length - 16, -24, length - 12, 0, hem);
  ctx.bezierCurveTo(width * .43, length - 12, width, length * .70, width, length * .38);
  ctx.bezierCurveTo(width, length * .10, width * .67, -18, width * .29, -19);
  ctx.bezierCurveTo(0, -26, -width * .41, -22, -width * .63, 0);
  ctx.closePath();
  if (suited) {
    // Keep the lapel and its crease attached as the fabric reaches for a key.
    ctx.save();
    ctx.fillStyle = '#f1f4fc';
    ctx.fill();
    ctx.strokeStyle = '#23304d';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.clip();
    if (left) ctx.scale(-1, 1);
    const cloth = ctx.createLinearGradient(-width, 0, width, length);
    cloth.addColorStop(0, '#4963ac');
    cloth.addColorStop(.55, '#2c4588');
    cloth.addColorStop(1, '#192c60');
    ctx.fillStyle = cloth;
    ctx.beginPath();
    ctx.moveTo(-width * .28, -32);
    ctx.lineTo(width * .18, length * .32);
    ctx.lineTo(width * .04, length * .36);
    ctx.lineTo(width * .28, length * .43);
    ctx.lineTo(-width * .25, length);
    ctx.lineTo(width * 1.3, length);
    ctx.lineTo(width * 1.3, -32);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#23386e';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
    ctx.restore();
    return;
  }
  const volume = ctx.createLinearGradient(-width, 0, width * .9, length * .54);
  volume.addColorStop(0, '#ffd0a0');
  volume.addColorStop(.44, '#ffb683');
  volume.addColorStop(1, '#ee9d6d');
  ctx.fillStyle = volume;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#ffc998';
  ctx.beginPath();
  ctx.moveTo(-width * .78, length * .25);
  ctx.quadraticCurveTo(-width * .65, 0, -width * .17, -6);
  ctx.quadraticCurveTo(-width * .49, length * .08, -width * .78, length * .25);
  ctx.fill();
  ctx.fillStyle = '#d3855d';
  ctx.beginPath();
  ctx.moveTo(width * .79, length * .18);
  ctx.bezierCurveTo(width * .93, length * .64, width * .29, length - 13, -width * .56, length - 47);
  ctx.lineTo(-width, length + 12);
  ctx.lineTo(width * 1.2, length + 12);
  ctx.lineTo(width * 1.2, 0);
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(-width * .97, length * .43);
  ctx.bezierCurveTo(-width * .85, length * .83, -width * .32, length - 12, 0, hem);
  ctx.bezierCurveTo(width * .48, length - 12, width * .99, length * .66, width, length * .38);
  ctx.strokeStyle = '#271811';
  ctx.lineWidth = 5;
  ctx.stroke();
  // The protruding tip ends exactly on the projected key, below the muscle rim.
  ctx.fillStyle = '#a95740';
  ctx.beginPath();
  ctx.ellipse(0, length - 12, 19, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-3, length - 16, 9, 4, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#d78c72';
  ctx.fill();
  ctx.restore();
}

export function drawShushArm(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, nodding: boolean, suited: boolean) {
  const image = shushAtlas();
  if (!image.naturalWidth) return;
  if (nodding) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale * 2, scale * 2);
    ctx.clip(shushHeadLayers().finger);
    ctx.drawImage(image, 0, 0, 627, 574, 0, 0, 627, 574);
    ctx.restore();
  }
  ctx.drawImage(suited ? dressedAtlas(image) : image, 0, 576, 236, 172, x + 178 * scale, y + 844 * scale, 472 * scale, 344 * scale);
}
