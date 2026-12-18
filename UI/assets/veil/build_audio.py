"""Build a mono PCM cue bank. Each fixed slot is 0.48 seconds."""
from array import array
from pathlib import Path
from math import sin, pi, exp
from random import Random
import wave
import sys

rate = 24000
rng = Random(22)
cues = [(165,247,330),(247,185),(240,360),(270,180),(245,209),(196,155,155),(420,)]
def boot_voice(t):
    """Original formant synthesis of the brief /v-ei-l/ startup signature."""
    age = max(0, (t-.04)/.34)
    if not 0 < age < 1:
        return 0
    glide = min(1,age/.78)
    f0 = 123 - 17*age
    centers = (510-205*glide, 1690+530*glide, 2710)
    source = sum(sin(2*pi*h*f0*t)*sum(exp(-((h*f0-f)/115)**2) for f in centers)/h
                 for h in range(1,27))
    envelope = min(1,age*12,(1-age)*6)
    return envelope*(.29*source + .023*rng.uniform(-1,1)*exp(-age*15))

bank = array('h')
for index, pitches in enumerate(cues):
    for frame in range(11520):
        time = frame/rate
        value = boot_voice(time) if index == 0 else 0
        for step, pitch in enumerate(pitches):
            t = time - step*.104
            if t < 0:
                continue
            envelope = min(t/.006,1)*exp(-t*23)
            value += envelope*(.30*sin(2*pi*pitch*t)+.095*sin(2*pi*2.01*pitch*t))
            value += .14*rng.uniform(-1,1)*exp(-t*260)
            if index == 0:
                # Filtered, vowel-like resonance handing off to the optical register.
                value += envelope*.07*sin(2*pi*4*pitch*t)
        bank.append(round(32767*value*min(1,(11520-frame)/240)))
if sys.byteorder != 'little':
    bank.byteswap()
target = Path(__file__).resolve().parents[2]/'public/veil/register-cues.wav'
with wave.open(str(target),'wb') as audio:
    audio.setparams((1,2,rate,0,'NONE','not compressed'))
    audio.writeframes(bank.tobytes())
