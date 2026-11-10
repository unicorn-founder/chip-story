"""Concatenate the cleaned clips in story order with the source audio of exactly the
frames kept (dropped snap-zoom frames take their audio with them), and export the
no-overlay deliverables."""
import sys, os, json, subprocess
work, src, out = sys.argv[1], sys.argv[2], sys.argv[3]
segs = ['intro', 'flop', 'flopbet', 'turn', 'river', 'shove', 'call', 'win']
runs = []
for s in segs:
    k = json.load(open(f'{work}/kept_{s}.json')); a = prev = k[0]
    for t in k[1:]:
        if t - prev > 1.5 / 30: runs.append((a, prev + 1 / 30)); a = t
        prev = t
    runs.append((a, prev + 1 / 30))
with open(f'{work}/vlist.txt', 'w') as f:
    for s in segs: f.write(f"file '{work}/clean_{s}.mp4'\n")
parts = ''.join(f"[0:a]atrim={a:.4f}:{b:.4f},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st={b - a - 0.02:.4f}:d=0.02[a{i}];" for i, (a, b) in enumerate(runs))
fc = parts + ''.join(f'[a{i}]' for i in range(len(runs))) + f'concat=n={len(runs)}:v=0:a=1[aout]'
run = lambda *a: subprocess.run(['ffmpeg', '-v', 'error', '-y', *a], check=True)
run('-i', src, '-filter_complex', fc, '-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', f'{work}/clean_audio.m4a')
os.makedirs(f'{out}/clean-segments', exist_ok=True)
enc = ['-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']
run('-f', 'concat', '-safe', '0', '-i', f'{work}/vlist.txt', '-i', f'{work}/clean_audio.m4a', '-map', '0:v', '-map', '1:a', *enc, '-c:a', 'copy', '-shortest', f'{out}/clean-no-overlay.mp4')
for i, s in enumerate(segs):
    run('-i', f'{work}/clean_{s}.mp4', *enc, f'{out}/clean-segments/{i + 1:02d}-{s}.mp4')
print(len(runs), 'audio runs')
