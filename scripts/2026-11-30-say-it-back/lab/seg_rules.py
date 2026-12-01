"""Prototype of the cut rules that went into engine.js, scored against the aligner.
  table     offsets by kind of boundary (from seg_offsets: stressed or not, hiss or not, vowel)
  +fall     table, then a cut before a voiceless consonant that follows a voiced sound is moved to where the
            low-frequency energy drops fastest (the voicing stops)
usage: python3 seg_rules.py data/seg/<dir> [...]
"""
import json, sys, wave
import numpy as np
from scipy.signal import butter, lfilter
VOW = set('aeiouɑɐɒæɔəɚɛɜɪʊʌᵻ'); SON = set('mnŋlɹwj'); VL = set('ptkfθsʃh'); FR = set('szʃʒfvθðh'); MARK = set('ˈˌ')
T = dict(cut_un=0.072, cut_st=0.09, cut_st_fric=0.112, deep=0.02, cut_vowel=0.075, vow_un=0.065, vow_st=0.040)  # engine.js LEAD_OF
HOP = 0.0025
def read_wav(p):
    with wave.open(p) as w: return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float64) / 32768, w.getframerate()
def lowband(x, sr):
    b, a = butter(2, 900 / (sr / 2)); y = lfilter(b, a, x) ** 2
    n = int(sr * 0.01); c = np.cumsum(np.concatenate([[0], y])); hop = int(sr * HOP); idx = np.arange(0, len(x) - n, hop)
    return 10 * np.log10((c[idx + n] - c[idx]) / n + 1e-10)      # value i covers [i*hop, i*hop + 10 ms]
def fall(low, t, back=0.05, fwd=0.05):
    a, b = max(0, int((t - back) / HOP)), min(len(low) - 7, int((t + fwd) / HOP))
    if b - a < 6: return None
    s = low[a:b] - low[a + 6:b + 6]; k = int(np.argmax(s))
    return ((a + k + 3) * HOP + 0.005, float(s[k]))
def stats(e):
    e = np.asarray(e, float); return "n=%4d  median %+6.1f  IQR %5.1f  within 20 ms %5.1f%%  40 ms %5.1f%%  over 30 late %4.1f%%  over 30 early %4.1f%%" % (len(e), np.median(e), np.subtract(*np.percentile(e, [75, 25])), 100 * np.mean(abs(e) <= 20), 100 * np.mean(abs(e) <= 40), 100 * np.mean(e > 30), 100 * np.mean(e < -30))
tot = {}
for d in sys.argv[1:]:
    J = json.load(open(f"{d}/lines.json")); A = {l["n"]: l for l in json.load(open(f"{d}/aligned.json"))["lines"]}
    E = {k: [] for k in ["cut: flat 80 ms", "cut: table", "cut: table +fall", "  (cuts the fall rule moved) before", "  (cuts the fall rule moved) after", "vowel: flat 80 ms", "vowel: table"]}
    for line in J["lines"]:
        x, sr = read_wav(f"{d}/{line['n']}.wav"); low = lowband(x, sr); phon = line["phon"]
        fr = np.maximum(1, np.round(np.array(line["frames"]))); exact = (np.concatenate([[0], np.cumsum(fr)]) * 0.025)[1:]
        by = {p["c0"]: p for p in A[line["n"]]["phones"]}; order = sorted(by)
        for k, s in enumerate(line["syl"]):
            v = by.get(s["iv"]); first = next((by[c] for c in order if c >= s["i0"]), None)
            if v is None or first is None: continue
            marked = s["ivs"] != s["iv"]; c0 = phon[first["c0"]]
            tv = exact[s["ivs"]] - (T["vow_st"] if marked else T["vow_un"])
            if first is v: t0 = exact[s["ivs"]] - T["cut_vowel"]
            else: t0 = exact[s["i0"]] - (T["cut_un"] if not marked else (T["cut_st_fric"] if c0 in FR else T["cut_st"]) + (T["deep"] if J["voice"][1] == "m" else 0))
            if first is not v:
                E["vowel: flat 80 ms"].append((exact[s["iv"]] - 0.08 - v["align"]) * 1000); E["vowel: table"].append((tv - v["align"]) * 1000)
            if not k: continue
            ref = first["align"]; E["cut: flat 80 ms"].append((exact[s["i0"]] - 0.08 - ref) * 1000); E["cut: table"].append((t0 - ref) * 1000)
            t = t0
            j = s["i0"] - 1
            while j >= 0 and (phon[j] in MARK or phon[j] in " ː"): j -= 1
            if c0 in VL and j >= 0 and (phon[j] in VOW or phon[j] in SON):
                f = fall(low, t0)
                if f and f[1] > 10: t = f[0] - 0.008; E["  (cuts the fall rule moved) before"].append((t0 - ref) * 1000); E["  (cuts the fall rule moved) after"].append((t - ref) * 1000)
            E["cut: table +fall"].append((t - ref) * 1000)
    print(f"\n{J['voice']} {J['speed']}: rule minus aligner, ms (positive = late: the start of the sound is cut)")
    for k, v in E.items(): print(f"  {k:36s} {stats(v)}"); tot.setdefault(k, []).extend(v)
print("\nALL"); [print(f"  {k:36s} {stats(v)}") for k, v in tot.items()]
