"""Where do sounds really start? Three views of every phone in the test lines:
  model   the speech model's own timing: cumulative whole-frame durations (25 ms frames), no shift
  align   Charsiu forced alignment (seg_align.py)
  sound   landmarks read off the waveform, for the cases where one exists: the jump in low-frequency energy where a
          vowel starts after a voiceless consonant, and the drop where a voiceless consonant starts after a vowel
usage: python3 seg_analyze.py data/seg/<voice>_<speed> [...]      -> data/seg_analysis.json
"""
import json, sys, wave
import numpy as np

HOP = 0.0025

def read_wav(path):
    with wave.open(path) as w:
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float64) / 32768, w.getframerate()

def bands(x, sr):
    """low (< 1 kHz) and high (> 3 kHz) band energy in dB, every 2.5 ms, from 15 ms windows"""
    n = int(sr * 0.015); hop = int(sr * HOP); win = np.hanning(n)
    pad = np.concatenate([np.zeros(n // 2), x, np.zeros(n)])
    idx = np.arange(0, len(x), hop)
    F = np.abs(np.fft.rfft(np.stack([pad[i:i + n] * win for i in idx]), axis=1)) ** 2
    f = np.fft.rfftfreq(n, 1 / sr)
    db = lambda v: 10 * np.log10(v + 1e-10)
    return db(F[:, f < 1000].sum(1)), db(F[:, f > 3000].sum(1)), db(F.sum(1))

def landmark(low, t, sign, before=0.16, after=0.06):
    """time of the steepest rise (sign +1) or fall (-1) of low-band energy over 15 ms, within a window around model time t"""
    a, b = max(0, int((t - before) / HOP)), min(len(low) - 7, int((t + after) / HOP))
    if b - a < 8: return None, 0
    slope = sign * (low[a + 6:b + 6] - low[a:b])
    k = int(np.argmax(slope))
    return (a + k + 3) * HOP, float(slope[k])

def q(v):
    v = np.asarray(v, float)
    if len(v) < 5: return {"n": len(v)}
    m = float(np.median(v))
    return {"n": len(v), "median": round(m, 1), "q25": round(float(np.percentile(v, 25)), 1), "q75": round(float(np.percentile(v, 75)), 1), "p10": round(float(np.percentile(v, 10)), 1), "p90": round(float(np.percentile(v, 90)), 1), "within20": round(100 * float(np.mean(np.abs(v - m) <= 20))), "within40": round(100 * float(np.mean(np.abs(v - m) <= 40)))}
fmt = lambda s: "n=%4d median %6.1f  quartiles %6.1f %6.1f  10-90%% %6.1f %6.1f  within 20 ms of median %3d%%, 40 ms %3d%%" % (s["n"], s["median"], s["q25"], s["q75"], s["p10"], s["p90"], s["within20"], s["within40"]) if s.get("n", 0) >= 5 else "n=%d" % s.get("n", 0)

out = {}
for d in sys.argv[1:]:
    J = json.load(open(f"{d}/lines.json")); A = {l["n"]: l for l in json.load(open(f"{d}/aligned.json"))["lines"]}
    rows = []
    for line in J["lines"]:
        if line["n"] not in A: continue
        x, sr = read_wav(f"{d}/{line['n']}.wav"); low, high, tot = bands(x, sr)
        fr = np.maximum(1, np.round(np.array(line["frames"]))); cum = np.concatenate([[0], np.cumsum(fr)]) * 0.025
        ph = A[line["n"]]["phones"]
        for k, p in enumerate(ph):
            model = cum[p["c0"] + 1]; prev = None if k == 0 or p["after_break"] and False else (ph[k - 1] if k else None)
            row = {"kind": p["kind"], "arp": p["arp"], "first": k == 0, "after_break": p["after_break"], "prev": prev["kind"] if prev else None, "prev_voiceless": bool(prev and prev["voiceless"]), "voiceless": p["voiceless"],
                   "pos": model / line["seconds"], "last": k >= len(ph) - 2, "align": (p["align"] - model) * 1000, "old": (p["align"] - line["start"][p["c0"]]) * 1000, "conf": p["conf"], "sound": None}
            if k and p["kind"] == "vowel" and prev["voiceless"]:
                t, s = landmark(low, model - 0.075, +1, 0.1, 0.1)
                if t is not None and s > 12: row["sound"] = (t - model) * 1000
            if k and p["voiceless"] and prev["kind"] == "vowel":
                t, s = landmark(low, model - 0.075, -1, 0.1, 0.1)
                if t is not None and s > 12: row["sound"] = (t - model) * 1000
            rows.append(row)
    R = [r for r in rows if not r["first"]]
    res = {"voice": J["voice"], "speed": J["speed"], "phones": len(rows)}
    res["align_minus_model"] = q([r["align"] for r in R]); res["align_minus_fractional"] = q([r["old"] for r in R])
    for kind in ["vowel", "stop", "fricative", "nasal", "liquid"]: res["align_" + kind] = q([r["align"] for r in R if r["kind"] == kind])
    res["align_not_last"] = q([r["align"] for r in R if not r["last"] and r["pos"] < 0.8]); res["align_last_two"] = q([r["align"] for r in R if r["last"]])
    V = [r for r in R if r["sound"] is not None and r["kind"] == "vowel"]; C = [r for r in R if r["sound"] is not None and r["kind"] != "vowel"]
    res["sound_vowel_after_voiceless"] = q([r["sound"] for r in V]); res["align_vowel_after_voiceless"] = q([r["align"] for r in V]); res["sound_minus_align_vowel"] = q([r["sound"] - r["align"] for r in V])
    res["sound_voiceless_after_vowel"] = q([r["sound"] for r in C]); res["align_voiceless_after_vowel"] = q([r["align"] for r in C]); res["sound_minus_align_cons"] = q([r["sound"] - r["align"] for r in C])
    out[f"{J['voice']}_{J['speed']}"] = res
    print(f"\n{J['voice']} speed {J['speed']}: {len(rows)} phones. Each line: (start by some other view) minus (speech model's whole-frame start), ms")
    for k, v in res.items():
        if isinstance(v, dict): print(f"  {k:30s} {fmt(v)}")
json.dump(out, open("data/seg_analysis.json", "w"), indent=1)
