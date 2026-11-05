#!/usr/bin/env python3
# tools/make-sfx.py
#
# Generates the hand reel editor's sound effects into assets/sfx/ with ffmpeg:
# every sound is synthesized from formulas and noise, so the set has no
# licence to track. Re-run after changing a recipe; lib/hand/sfx.ts lists the
# files and their lengths (this script prints them).
#
#   python3 tools/make-sfx.py

import json
import os
import subprocess

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'sfx')
AAC = ['-ar', '44100', '-ac', '2', '-c:a', 'aac', '-b:a', '160k']
LIMIT = 'alimiter=limit=0.89:level=false'


def tone(expr, dur, post=''):
    """A sound from one aevalsrc expression of t."""
    return ['-f', 'lavfi', '-i', f"aevalsrc='{expr}':s=44100:d={dur}"], post


def make(name, inputs, graph, dur):
    path = os.path.join(OUT, f'{name}.m4a')
    cmd = ['ffmpeg', '-loglevel', 'error', '-y', *inputs, '-filter_complex', graph, '-t', str(dur), *AAC, path]
    subprocess.run(cmd, check=True)
    return path


def clicks(times, partials, decay):
    """Short struck clicks at `times`: each a few decaying sine partials."""
    terms = []
    for t0 in times:
        x = f'(t-{t0})'
        body = '+'.join(f'{a}*sin(2*PI*{f}*{x})' for f, a in partials)
        terms.append(f'gte(t,{t0})*exp(-{decay}*{x})*({body})')
    return '+'.join(terms)


def notes(seq, partials, decay, vibrato=0.0):
    """Notes (freq, start, length) each held to its length, with optional vibrato."""
    terms = []
    for f, t0, ln in seq:
        x = f'(t-{t0})'
        vib = f'*(1+{vibrato}*sin(2*PI*5.5*{x}))' if vibrato else ''
        body = '+'.join(f'{a}*sin(2*PI*{f}*{k}{vib}*{x})' for k, a in partials)
        terms.append(f'between(t,{t0},{t0 + ln})*exp(-{decay}*{x})*({body})')
    return '+'.join(terms)


RECIPES = {
    # Air rushing past: band-limited pink noise swelling and dying away.
    'whoosh': (0.9, ['-f', 'lavfi', '-i', 'anoisesrc=color=pink:d=0.9:a=0.9'],
               f'[0]highpass=f=400,lowpass=f=5000,afade=t=in:d=0.5:curve=exp,afade=t=out:st=0.5:d=0.4,volume=2.2,{LIMIT}'),
    # Rising sine sweep under rising noise: builds tension before a reveal.
    'riser': (2.6, ['-f', 'lavfi', '-i', "aevalsrc='0.5*(t/2.6)^2*sin(2*PI*(180*t+190*t*t))':s=44100:d=2.6",
                    '-f', 'lavfi', '-i', 'anoisesrc=color=white:d=2.6:a=0.5'],
              f'[1]highpass=f=2500,volume=\'(t/2.6)^3\':eval=frame[n];[0][n]amix=inputs=2:normalize=0,afade=t=out:st=2.5:d=0.1,{LIMIT}'),
    # Low thud with a click on top: the hit when the card lands.
    'boom': (1.8, ['-f', 'lavfi', '-i', "aevalsrc='0.95*exp(-2.2*t)*sin(2*PI*(58*t-9*t*t))':s=44100:d=1.8",
                   '-f', 'lavfi', '-i', 'anoisesrc=color=brown:d=0.06:a=1'],
             f'[1]lowpass=f=900,apad[c];[0][c]amix=inputs=2:normalize=0,asoftclip=type=tanh,{LIMIT}'),
    # A bell: E6 with two partials ringing out.
    'ding': (1.8, *tone('0.5*exp(-2.6*t)*sin(2*PI*1318.5*t)+0.22*exp(-3.6*t)*sin(2*PI*2637*t)+0.08*exp(-5*t)*sin(2*PI*3955*t)', 1.8)),
    # A bubble pop: a quick downward chirp.
    'pop': (0.18, *tone('0.9*exp(-28*t)*sin(2*PI*(950*t-2600*t*t))', 0.18)),
    # Lub-dub at 75 bpm, four beats.
    'heartbeat': (3.2, *tone('0.95*exp(-22*mod(t,0.8))*sin(2*PI*52*mod(t,0.8))'
                             '+0.7*gte(mod(t,0.8),0.24)*exp(-22*(mod(t,0.8)-0.24))*sin(2*PI*46*(mod(t,0.8)-0.24))', 3.2,
                             f',lowpass=f=300,volume=1.6,{LIMIT}')),
    # A clock, tick and tock alternating every half second.
    'tick-tock': (4.0, *tone('0.7*exp(-160*mod(t,0.5))*sin(2*PI*if(mod(floor(t/0.5),2),1700,2300)*mod(t,0.5))', 4.0)),
    # Clay chips clattering onto a pile.
    'chips': (1.3, *tone(clicks([0, 0.07, 0.13, 0.24, 0.29, 0.41, 0.52, 0.6, 0.74],
                                [(2950, 0.5), (4700, 0.35), (6900, 0.2)], 55), 1.3, f',volume=0.9,{LIMIT}')),
    # A snare roll swelling into a cymbal-ish crash.
    'drum-roll': (2.8, ['-f', 'lavfi', '-i', 'anoisesrc=color=white:d=2.2:a=0.8',
                        '-f', 'lavfi', '-i', 'anoisesrc=color=pink:d=0.6:a=1'],
                  f'[0]bandpass=f=2500:w=3000,tremolo=f=17:d=0.95,volume=\'2.6*(0.25+0.75*t/2.2)\':eval=frame[r];'
                  f'[1]highpass=f=3000,afade=t=out:d=0.6:curve=exp,volume=3[c];[r][c]concat=n=2:v=0:a=1,{LIMIT}'),
    # A sub-bass sweep falling away: the drop after the river.
    'bass-drop': (2.0, *tone('0.95*exp(-1.1*t)*sin(2*PI*(115*t-19*t*t))', 2.0, f',asoftclip=type=tanh,volume=1.3,{LIMIT}')),
    # A low, beating drone with a slow tremolo: hold your breath.
    'suspense': (5.0, *tone('0.32*sin(2*PI*55*t)+0.26*sin(2*PI*55.8*t)+0.14*sin(2*PI*82.4*t)+0.06*sin(2*PI*164.8*t)', 5.0,
                            f',tremolo=f=3.5:d=0.4,afade=t=in:d=1.2,afade=t=out:st=3.8:d=1.2,{LIMIT}')),
    # C–E–G–C up: you won it.
    'win-jingle': (1.6, *tone(notes([(523.3, 0, 0.16), (659.3, 0.14, 0.16), (784, 0.28, 0.16), (1046.5, 0.42, 1.1)],
                                    [(1, 0.45), (2, 0.15), (3, 0.06)], 2.2), 1.6, f',afade=t=out:st=1.3:d=0.3,{LIMIT}')),
    # G–F#–F–E down, the last one wobbling: a bad beat.
    'sad-trombone': (2.6, *tone(notes([(392, 0, 0.42), (370, 0.42, 0.42), (349.2, 0.84, 0.42), (329.6, 1.26, 1.3)],
                                      [(1, 0.4), (2, 0.25), (3, 0.15), (4, 0.08), (5, 0.05)], 0.5, vibrato=0.012),
                                2.6, f',lowpass=f=2400,afade=t=out:st=2.3:d=0.3,{LIMIT}')),
}


def main():
    os.makedirs(OUT, exist_ok=True)
    lengths = {}
    for name, (dur, inputs, graph) in RECIPES.items():
        if not graph.startswith('['):
            graph = f'[0]anull{graph}' if graph.startswith(',') else '[0]anull'
        make(name, inputs, graph, dur)
        lengths[name] = dur
    print(json.dumps(lengths, indent=2))


if __name__ == '__main__':
    main()
