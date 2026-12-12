"""Bake local head-pitch poses from the two 720px wide-shouldered illustrations."""
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ASSETS = Path(__file__).resolve().parents[1] / 'src' / 'assets'
# Crop in the same 450-unit coordinates as the pet renderer.
X, Y, W, H = 115, 0, 205, 210
SCALE = 1.6
STEPS = 16


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def bake(name):
    rgba = np.array(Image.open(ASSETS / f'{name}.webp').convert('RGBA'))
    h, w = rgba.shape[:2]
    yy, xx = np.indices((h, w), dtype=np.float32) / SCALE
    # Mask the raised index finger and hand before pitching the face behind it.
    hand = np.zeros((h, w), np.uint8)
    outline = [(112,215),(145,202),(166,195),(179,190),(186,176),
               (190,161),(192,147),(194,142),(198,140),(202,142),
               (205,147),(205,157),(202,171),(201,185),(210,182),
               (216,185),(226,199),(230,207),(229,220),(112,220)]
    cv2.fillPoly(hand, [np.rint(np.array(outline) * SCALE).astype('int32')], 255,
                 lineType=cv2.LINE_AA)
    missing = hand.copy()
    missing[round(195*SCALE):] = 0
    backing = rgba.copy()
    for channel in range(4):
        backing[:,:,channel] = cv2.inpaint(rgba[:,:,channel], missing, 4, cv2.INPAINT_TELEA)
    fg = (hand / 255.0)[:,:,None]
    # All the hair and facial landmarks use ONE rigid transform. The only
    # transition to the stationary torso is below the jaw, inside the neck.
    jaw = np.interp(xx, [115, 170, 190, 211, 226, 249, 266, 276, 290, 320],
                         [179, 184, 188, 190, 184, 169, 158, 141, 136, 136])
    weight = smooth((jaw + 17 - yy) / 17).astype(np.float32)
    crop = tuple(round(v*SCALE) for v in (X,Y,X+W,Y+H))
    cw,ch = crop[2]-crop[0],crop[3]-crop[1]
    atlas = Image.new('RGBA', (cw*4,ch*4))
    for i in range(1, STEPS+1):
        angle = np.deg2rad(-6.5*i/STEPS)
        c, s = np.cos(angle), np.sin(angle)
        px, py = xx-263, yy-143
        dx = weight * ((c-1)*px - s*py)
        dy = weight * (s*px + (c-1)*py + 1.8*i/STEPS)
        mapx, mapy = xx.copy(), yy.copy()
        for _ in range(7):
            sx, sy = (mapx*SCALE).astype('float32'), (mapy*SCALE).astype('float32')
            mapx = xx - cv2.remap(dx, sx, sy, cv2.INTER_LINEAR)
            mapy = yy - cv2.remap(dy, sx, sy, cv2.INTER_LINEAR)
        warped = cv2.remap(backing, mapx*SCALE, mapy*SCALE, cv2.INTER_LINEAR)
        # Where the head is static, restore the exact source (including collar).
        affected = smooth((np.abs(dx)+np.abs(dy))/0.8)[:,:,None]
        mixed = rgba + (warped.astype(float)-rgba)*affected*(1-fg)
        frame = Image.fromarray(np.rint(mixed).astype('uint8')).crop(crop)
        atlas.paste(frame, (((i-1)%4)*cw, ((i-1)//4)*ch))
    atlas.save(ASSETS / f'{name}-nod.webp', quality=92, method=6, exact=True)


if __name__ == '__main__':
    for character in ('shush-power', 'shush-power-suit'):
        bake(character)
