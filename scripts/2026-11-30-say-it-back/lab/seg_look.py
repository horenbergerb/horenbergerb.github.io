"""First look: the aligner's start of each sound minus the speech model's own (unshifted) start, by kind of sound."""
import json, sys, numpy as np
for d in sys.argv[1:]:
    A = json.load(open(f"{d}/aligned.json")); rows = []
    for l in A["lines"]:
        ph = l["phones"]
        for k, p in enumerate(ph):
            prev = ph[k - 1]["kind"] if k and not p["after_break"] else "break"
            rows.append((p["kind"], prev, (p["align"] - p["model"]) * 1000, p["conf"], p["voiceless"], k == 0))
    q = lambda v: "n=%4d  median %6.1f  quartiles %6.1f %6.1f  10-90%% %6.1f %6.1f" % (len(v), np.median(v), *np.percentile(v, [25, 75, 10, 90]))
    print(d, A["voice"], A["speed"])
    print("  all sounds          ", q([r[2] for r in rows if not r[5]]))
    for kind in ["vowel", "stop", "affricate", "fricative", "nasal", "liquid"]:
        print(f"  {kind:10s} (any)    ", q([r[2] for r in rows if r[0] == kind and not r[5]]))
    print("  vowel after stop    ", q([r[2] for r in rows if r[0] == "vowel" and r[1] in ("stop", "affricate")]))
    print("  vowel after fricat. ", q([r[2] for r in rows if r[0] == "vowel" and r[1] == "fricative"]))
    print("  vowel after sonorant", q([r[2] for r in rows if r[0] == "vowel" and r[1] in ("nasal", "liquid")]))
    print("  after a word break  ", q([r[2] for r in rows if r[1] == "break" and not r[5]]))
    print("  consonant after vowel", q([r[2] for r in rows if r[0] != "vowel" and r[1] == "vowel"]))
    print("  first sound of line ", q([r[2] for r in rows if r[5]]))
    print("  confident (>0.8)    ", q([r[2] for r in rows if r[3] > 0.8 and not r[5]]))
