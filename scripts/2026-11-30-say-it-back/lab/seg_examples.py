"""What does the recogniser hear in particular syllables, played each way? Prints the sounds it reports, in order.
usage: python3 seg_examples.py data/seg/<dir> label [label ...]
"""
import json, sys
import numpy as np
from seg_score import hear, runs
from seg_align import read_wav
d, want = sys.argv[1], [w.lower() for w in sys.argv[2:]]
M = json.load(open(f"{d}/render.json")); out = []
for line in M["lines"]:
    heard = {c: hear(*read_wav(f"{d}/render/{c}/{line['n']}.wav")) for c in line["at"]}
    for k, s in enumerate(line["syl"]):
        if want and s["label"].lower().strip(",.!?") not in want: continue
        row = {"label": s["label"], "phon": s["phon"], "spoken_lead_ms": round((s["now"]["tv"] - s["now"]["t0"]) * 1000), "press_lead_ms": round(s["now"]["leadTight"] * 1000), "listen_lead_ms": round(s["now"]["lead"] * 1000)}
        for c, (a, n) in ((c, line["at"][c][k]) for c in line["at"]):
            row[c] = " ".join(p for p, m in runs(heard[c][max(0, int(a * 100) - 6):int((a + n) * 100) + 8]))
        out.append(row)
        print(f"{row['label']:10s} {row['phon']:10s} spoken {row['spoken_lead_ms']:3d} ms before the vowel, pressed {row['press_lead_ms']:3d}, scheduled {row['listen_lead_ms']:3d} | first version pressed: [{row['old-press']}]  whole: [{row['old-whole']}] | now pressed: [{row['press']}]  scheduled: [{row['listen']}]")
json.dump(out, open(f"{d}/examples.json", "w"), indent=1)
