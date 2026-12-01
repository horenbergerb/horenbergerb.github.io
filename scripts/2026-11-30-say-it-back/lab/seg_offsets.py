"""How far ahead of the model's whole-frame count is each kind of boundary? (aligner minus count, ms)
usage: python3 seg_offsets.py data/seg/<dir> [...]    -> data/seg_offsets.json
"""
import json, sys
import numpy as np
rows = []
for d in sys.argv[1:]:
    J = json.load(open(d + "/lines.json")); A = {l["n"]: l for l in json.load(open(d + "/aligned.json"))["lines"]}
    for line in J["lines"]:
        fr = np.maximum(1, np.round(np.array(line["frames"]))); exact = (np.concatenate([[0], np.cumsum(fr)]) * 0.025)[1:]
        ph = A[line["n"]]["phones"]; by = {p["c0"]: p for p in ph}; order = sorted(by)
        for k, s in enumerate(line["syl"]):
            marked = s["ivs"] != s["iv"]; ons = [by[c] for c in order if s["i0"] <= c < s["iv"]]; v = by.get(s["iv"])
            if v is None: continue
            for j, p in enumerate(ons):
                if k == 0 and j == 0: continue
                rows.append((f"{J['voice']} {J['speed']}", "cut" if j == 0 else "inside", p["kind"], marked, (p["align"] - exact[p["c0"]]) * 1000))
            if k or ons: rows.append((f"{J['voice']} {J['speed']}", "vowel" if ons else "cut-vowel", "vowel", marked, (v["align"] - exact[s["ivs"]]) * 1000))
voices = sorted(set(r[0] for r in rows)); out = {}
cats = [("syllable starts with a stop, unstressed", lambda r: r[1] == "cut" and r[2] in ("stop", "affricate") and not r[3]), ("... with a hiss, unstressed", lambda r: r[1] == "cut" and r[2] == "fricative" and not r[3]), ("... with m, n, l, r, w or y, unstressed", lambda r: r[1] == "cut" and r[2] in ("nasal", "liquid") and not r[3]),
        ("syllable starts with a stop, stressed", lambda r: r[1] == "cut" and r[2] in ("stop", "affricate") and r[3]), ("... with a hiss, stressed", lambda r: r[1] == "cut" and r[2] == "fricative" and r[3]), ("... with m, n, l, r, w or y, stressed", lambda r: r[1] == "cut" and r[2] in ("nasal", "liquid") and r[3]),
        ("syllable starts with its vowel", lambda r: r[1] == "cut-vowel"), ("second or third consonant", lambda r: r[1] == "inside"), ("vowel after a consonant, unstressed", lambda r: r[1] == "vowel" and not r[3]), ("vowel after a consonant, stressed (from the stress mark)", lambda r: r[1] == "vowel" and r[3])]
print(" " * 58 + "  ".join(v.ljust(16) for v in voices + ["all"]))
for name, f in cats:
    out[name] = {}; line = name.ljust(58)
    for vo in voices + ["all"]:
        x = [r[4] for r in rows if f(r) and (vo == "all" or r[0] == vo)]
        out[name][vo] = {"n": len(x), "median": float(np.median(x)), "q25": float(np.percentile(x, 25)), "q75": float(np.percentile(x, 75))}
        line += "%5.0f (%4.0f,%4.0f) n%-4d" % (np.median(x), np.percentile(x, 25), np.percentile(x, 75), len(x))
    print(line)
json.dump(out, open("data/seg_offsets.json", "w"), indent=1)
