"""Score ways of placing the two times the game needs for every syllable: where it starts (the cut) and where its
vowel starts. The reference is the Charsiu forced alignment. Candidates:
  old      what the game did: fractional durations stretched to the audio's length, moved 50 ms / speed earlier
  frames   whole-frame durations, moved 75 ms earlier
  refined  frames, then moved to the nearest strong change in the sound's spectrum (prototype of engine.js refine)
usage: python3 seg_eval.py data/seg/<voice>_<speed> [...]     -> data/seg_eval.json
"""
import json, sys, wave
import numpy as np
HOP = 0.0025
SHIFT = float(dict(a.split("=") for a in sys.argv[1:] if "=" in a).get("shift", 0.075))
WIN = float(dict(a.split("=") for a in sys.argv[1:] if "=" in a).get("win", 0.04))
SD = float(dict(a.split("=") for a in sys.argv[1:] if "=" in a).get("sd", 0.03))

def read_wav(path):
    with wave.open(path) as w:
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float64) / 32768, w.getframerate()

def spectrum(x, sr, nb=10):
    """log energy in nb bands spaced evenly on a mel-like scale up to 8 kHz, every 2.5 ms from 256-sample windows"""
    n = 256; hop = int(sr * HOP); win = np.hanning(n)
    pad = np.concatenate([np.zeros(n // 2), x, np.zeros(n)])
    idx = np.arange(0, len(x), hop)
    F = np.abs(np.fft.rfft(np.stack([pad[i:i + n] * win for i in idx]), axis=1)) ** 2
    f = np.fft.rfftfreq(n, 1 / sr); mel = 2595 * np.log10(1 + f / 700); edges = np.linspace(0, 2595 * np.log10(1 + 8000 / 700), nb + 1)
    B = np.stack([F[:, (mel >= edges[b]) & (mel < edges[b + 1])].sum(1) for b in range(nb)], axis=1)
    return np.log(B + 1e-7)

def flux(S, d=3):
    """how much the spectrum changes across each moment: distance between the averages of the d frames after and before"""
    c = np.cumsum(np.concatenate([np.zeros((1, S.shape[1])), S]), axis=0)
    out = np.zeros(len(S))
    for t in range(d, len(S) - d):
        out[t] = np.sqrt((((c[t + d] - c[t]) - (c[t] - c[t - d])) / d) ** 2).sum()
    return out

def refine(fl, t, lo, hi):
    """move t to the strongest spectral change within WIN of it, weighted towards t; lo and hi fence it in"""
    a, b = int(round(max(lo, t - WIN) / HOP)), int(round(min(hi, t + WIN) / HOP))
    if b - a < 3: return t
    ts = np.arange(a, b + 1) * HOP
    w = fl[a:b + 1] * np.exp(-0.5 * ((ts - t) / SD) ** 2)
    return float(ts[int(np.argmax(w))])

def stats(e):
    e = np.asarray(e, float)
    return {"n": len(e), "median": round(float(np.median(e)), 1), "iqr": round(float(np.subtract(*np.percentile(e, [75, 25]))), 1), "within20": round(100 * float(np.mean(np.abs(e) <= 20)), 1), "within40": round(100 * float(np.mean(np.abs(e) <= 40)), 1), "late30": round(100 * float(np.mean(e > 30)), 1), "early30": round(100 * float(np.mean(e < -30)), 1)}
show = lambda s: "n=%4d  median %+6.1f  IQR %5.1f  within 20 ms %5.1f%%  within 40 ms %5.1f%%  over 30 ms late %4.1f%%  over 30 ms early %4.1f%%" % tuple(s.values())

out = {}
for d in [a for a in sys.argv[1:] if "=" not in a]:
    J = json.load(open(f"{d}/lines.json")); A = {l["n"]: l for l in json.load(open(f"{d}/aligned.json"))["lines"]}
    speed = J["speed"]; E = {k: [] for k in ["cut old", "cut frames", "cut refined", "vowel old", "vowel frames (stress mark)", "vowel frames (vowel)", "vowel refined"]}
    kinds = {}
    for line in J["lines"]:
        if line["n"] not in A: continue
        x, sr = read_wav(f"{d}/{line['n']}.wav"); fl = flux(spectrum(x, sr))
        frac = np.array(line["start"]); fr = np.maximum(1, np.round(np.array(line["frames"]))); exact = (np.concatenate([[0], np.cumsum(fr)]) * 0.025)[1:]
        ph = A[line["n"]]["phones"]; by = {p["c0"]: p for p in ph}; order = sorted(by)
        syl = line["syl"]
        cuts = [exact[s["i0"]] - SHIFT for s in syl]; vows = [exact[s["iv"]] - SHIFT for s in syl]
        for k, s in enumerate(syl):
            v = by.get(s["iv"]); first = next((by[c] for c in order if c >= s["i0"]), None)
            if v is None or first is None: continue
            if k:  # the first syllable of a line starts where the sound starts, which the game finds another way
                ref = first["align"]; prevv = vows[k - 1]
                r = refine(fl, cuts[k], prevv + 0.02, vows[k] - 0.0) if first is not v else refine(fl, cuts[k], prevv + 0.02, cuts[k] + WIN)
                for name, t in [("cut old", frac[s["i0"]] - 0.05 / speed), ("cut frames", cuts[k]), ("cut refined", r)]: E[name].append((t - ref) * 1000)
                kinds.setdefault(first["kind"], {"frames": [], "refined": []}); kinds[first["kind"]]["frames"].append((cuts[k] - ref) * 1000); kinds[first["kind"]]["refined"].append((r - ref) * 1000)
            if first is not v:
                ref = v["align"]
                r = refine(fl, vows[k], cuts[k] + 0.01, vows[k] + WIN)
                for name, t in [("vowel old", frac[s["ivs"]] - 0.05 / speed), ("vowel frames (stress mark)", exact[s["ivs"]] - SHIFT), ("vowel frames (vowel)", vows[k]), ("vowel refined", r)]: E[name].append((t - ref) * 1000)
    res = {k: stats(v) for k, v in E.items()}; res["cut by first sound"] = {k: {m: stats(v[m]) for m in v} for k, v in kinds.items()}
    out[f"{J['voice']}_{speed}"] = res
    print(f"\n{J['voice']} speed {speed}, shift {SHIFT*1000:.0f} ms: candidate minus aligner, ms (positive = the game's time is late, so the start is cut)")
    for k in E: print(f"  {k:28s} {show(res[k])}")
    for k, v in kinds.items(): print(f"    cut before a {k:9s} frames: {show(stats(v['frames']))}\n    {'':24s}refined: {show(stats(v['refined']))}")
json.dump(out, open("data/seg_eval.json", "w"), indent=1)
