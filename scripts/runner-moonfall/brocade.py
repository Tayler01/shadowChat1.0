"""Blender 4.5 background bake for Ren, the guards, crowns and blades.

blender -b --factory-startup --python-exit-code 1 -P scripts/runner-moonfall/brocade.py
The detail layer is evaluated per texel. It does not rescale a source image.
The red thread is luminance, green and alpha are tangent directions Y/X,
and blue stores a signed roughness bias, as required by Babylon PBR.
"""
from pathlib import Path
import subprocess

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/runner-moonfall/detail'
OUT.mkdir(exist_ok=True)
N = 4096
PI = np.float32(np.pi)
plate = np.empty((N, N, 4), dtype=np.uint8)
x = np.arange(N, dtype=np.float32)[None, :]
# Damascent lozenges inside braided safety stitching, with asymmetric
# picks and a hammered middle. The negatives become rough under raking light.
for row in range(0, N, 128):
    y = np.arange(row-1, row+129, dtype=np.float32)[:, None]
    u = x + 1.7*np.sin(PI*y/256)
    v = y + 1.3*np.cos(PI*x/512)
    s = (u + v) * PI/128
    t = (u - v) * PI/128
    a = np.cos(s) * np.cos(t)
    rib = np.cos(PI*u/3.2) * np.sin(PI*v/4)
    weave = np.sin(PI*u/8)*np.cos(PI*v/8) + .6*rib
    ridge = np.exp(-((np.abs(a)-.59)*22)**2)
    diamond = np.exp(-((np.abs(a)-.73)*34)**2)
    thread = .5 + .5*np.cos(12*(s+t))
    knot = (np.abs(a)**24)*np.cos(9*(t-s))
    seam = np.exp(-(np.sin(s)*21)**2) + np.exp(-(np.sin(t)*21)**2)
    damask = (1.5*ridge*(.5+thread) + diamond*.77 + knot*1.7 - seam*1.08)
    grain = .45*np.cos(12*t + np.sin(7*s)) + .27*np.sin(PI*u/32)
    height = damask + .36*weave + grain*.48
    dy, dx = np.gradient(height)
    light = 124 + 25*damask + 12*weave + 12*grain
    rough = 131 - 35*damask + 19*grain
    # Quantize slopes to preserve sharp facets after block compression.
    for i, channel in enumerate((light,128-dy*71,rough,128+np.round(dx*1.8)*32)):
        plate[row:row+128,:,i] = np.clip(channel[1:-1], 0, 255)

# Preserve data channels as linear RGBA. Blender color management is only
# for the shader preview. Encode directly to avoid any premultiplication.
assert bpy.app.version >= (4, 5, 0)
encoder = """
const sharp=require('sharp')
const src=require('fs').readFileSync(0)
sharp(src,{raw:{width:4096,height:4096,channels:4}})
  .webp({quality:80,alphaQuality:54,effort:5}).toFile('public/runner-moonfall/detail/brocade.webp')
  .then(info=>console.log(info.size,'bytes')).catch(e=>{console.error(e);process.exitCode=1})
"""
subprocess.run(['node','-e',encoder],cwd=ROOT,input=plate.tobytes(),check=True)
# Downfilter the linear channels independently. Alpha here is the normal's X slope.
compact=plate.reshape(2048,2,2048,2,4).mean(axis=(1,3),dtype=np.float32).astype(np.uint8)
small=encoder.replace("4096","2048").replace("brocade.webp","weave.webp")
subprocess.run(['node','-e',small],cwd=ROOT,input=compact.tobytes(),check=True)
