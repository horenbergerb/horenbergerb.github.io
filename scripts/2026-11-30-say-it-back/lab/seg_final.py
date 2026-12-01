"""The engine's own numbers against the aligner: where the game (first version, and now) puts the start of each syllable
and the start of its vowel, as written out by seg_render.mjs, minus where the aligner puts them.
usage: python3 seg_final.py data/seg/<dir> [...]     -> data/seg_final.json
"""
import json, sys
import numpy as np
def stats(e):
    e = np.asarray(e, float)
    return {"n": len(e), "median": round(float(np.median(e)), 1), "iqr": round(float(np.subtract(*np.percentile(e, [75, 25]))), 1), "within20": round(100 * float(np.mean(abs(e) <= 20)), 1), "within40": round(100 * float(np.mean(abs(e) <= 40)), 1), "late30": round(100 * float(np.mean(e > 30)), 1), "early30": round(100 * float(np.mean(e < -30)), 1)}
show = lambda s: "n=%4d  median %+6.1f  IQR %5.1f  within 20 ms %5.1f%%  40 ms %5.1f%%  over 30 ms late %4.1f%%  over 30 ms early %4.1f%%" % tuple(s.values())
out, pool = {}, {}
for d in sys.argv[1:]:
    M = json.load(open(f"{d}/render.json")); A = {l["n"]: l for l in json.load(open(f"{d}/aligned.json"))["lines"]}; L = {l["n"]: l for l in json.load(open(f"{d}/lines.json"))["lines"]}
    E = {k: [] for k in ["cut, first version", "cut, now", "vowel, first version", "vowel, now"]}; bad = 0; quarters = {q: [] for q in range(4)}
    for line in M["lines"]:
        src = L[line["n"]]; fr = np.maximum(1, np.round(np.array(src["frames"])))
        if abs(fr.sum() * 600 - round(src["seconds"] * 24000)) > 1: bad += 1
        by = {p["c0"]: p for p in A[line["n"]]["phones"]}; order = sorted(by)
        for p in A[line["n"]]["phones"][1:]: quarters[min(3, int(4 * p["model"] / src["seconds"]))].append((p["align"] - p["model"]) * 1000)
        for k, s in enumerate(line["syl"]):
            v = by.get(s["iv"]); first = next((by[c] for c in order if c >= s["i0"]), None)
            if v is None or first is None: continue
            if k: E["cut, first version"].append((s["old"]["t0"] - first["align"]) * 1000); E["cut, now"].append((s["now"]["t0"] - first["align"]) * 1000)
            if first is not v: E["vowel, first version"].append((s["old"]["tv"] - v["align"]) * 1000); E["vowel, now"].append((s["now"]["tv"] - v["align"]) * 1000)
    name = f"{M['voice']} {M['speed']}"; out[name] = {k: stats(v) for k, v in E.items()}; out[name]["lines_not_whole_frames"] = bad
    out[name]["fractional_lead_by_quarter_of_line"] = [round(float(np.median(quarters[q])), 1) for q in range(4)]
    print(f"\n{name}: game minus aligner, ms (positive = late). Lines whose length is not the whole-frame sum: {bad} of {len(M['lines'])}. Aligner minus fractional count, by quarter of the line: {out[name]['fractional_lead_by_quarter_of_line']}")
    for k, v in E.items(): print(f"  {k:22s} {show(out[name][k])}"); pool.setdefault(k, []).extend(v)
out["all"] = {k: stats(v) for k, v in pool.items()}
print("\nall five sets"); [print(f"  {k:22s} {show(out['all'][k])}") for k in pool]
json.dump(out, open("data/seg_final.json", "w"), indent=1)
