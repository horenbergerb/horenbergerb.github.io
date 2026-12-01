"""Stand-in ears. Each syllable, rendered the way the game plays it (seg_render.mjs), is given on its own to the same
frame classifier the aligner uses, this time with no text to guide it. Does it hear the consonants the syllable
starts with? Does it hear anything that belongs to the syllable before or after?

Per condition: of the consonants that should come before the vowel, the share heard, in order; the share of syllables
whose first sound is heard; and how many 10 ms frames of other sounds are heard before the first expected sound and
after the last. A reference condition cuts each syllable where the aligner itself puts the boundaries.
usage: python3 seg_score.py data/seg/<dir> [...]        -> data/seg_score.json
"""
import json, os, sys, wave
import numpy as np, torch
from scipy.signal import resample_poly
from transformers import Wav2Vec2ForCTC
from seg_align import VOCAB, parse, read_wav, KIND
ID = {v: k for k, v in VOCAB.items()}
model = Wav2Vec2ForCTC.from_pretrained("charsiu/en_w2v2_fc_10ms").eval()

def hear(x, sr):
    y = resample_poly(x, 2, 3).astype(np.float32) if sr == 24000 else x.astype(np.float32)
    y = (y - y.mean()) / (y.std() + 1e-7)
    with torch.no_grad(): return model(torch.from_numpy(y)[None]).logits[0].argmax(-1).numpy()

def runs(frames):
    out = []
    for f in frames:
        p = ID.get(int(f), "[SIL]")
        if out and out[-1][0] == p: out[-1][1] += 1
        else: out.append([p, 1])
    return [(p, n) for p, n in out if p != "[SIL]"]

def same(a, b): return a == b or (KIND.get(a, "vowel") == "vowel" and KIND.get(b, "vowel") == "vowel")

def match(heard, want):
    """longest in-order match of the expected sounds within the heard ones -> for each expected sound, index heard or None"""
    H, W = len(heard), len(want); L = [[0] * (W + 1) for _ in range(H + 1)]
    for i in range(H - 1, -1, -1):
        for j in range(W - 1, -1, -1):
            L[i][j] = L[i + 1][j + 1] + 1 if same(heard[i][0], want[j]) else max(L[i + 1][j], L[i][j + 1])
    got, i, j = [None] * W, 0, 0
    while i < H and j < W:
        if same(heard[i][0], want[j]) and L[i][j] == L[i + 1][j + 1] + 1: got[j] = i; i += 1; j += 1
        elif L[i + 1][j] >= L[i][j + 1]: i += 1
        else: j += 1
    return got

def score(heard, phones):
    want = [p["arp"] for p in phones]; nv = next(i for i, p in enumerate(phones) if p["kind"] == "vowel")
    got = match(heard, want); hit = [g for g in got if g is not None]
    return {"onset": nv, "onset_heard": sum(g is not None for g in got[:nv]), "first": got[0] is not None, "vowel": got[nv] is not None,
            "before": sum(n for _, n in heard[:hit[0]]) if hit else sum(n for _, n in heard), "after": sum(n for _, n in heard[hit[-1] + 1:]) if hit else 0, "nothing": not hit}

def main():
    out = {}
    for d in sys.argv[1:]:
        M = json.load(open(f"{d}/render.json")); A = {l["n"]: l for l in json.load(open(f"{d}/aligned.json"))["lines"]}
        conds = sorted(M["lines"][0]["at"]); res = {c: [] for c in conds + ["aligner"]}
        for line in M["lines"]:
            ph = A[line["n"]]["phones"]; by = sorted(ph, key=lambda p: p["c0"])
            sylph = [[p for p in by if s["i0"] <= p["c0"] and (k + 1 == len(line["syl"]) or p["c0"] < line["syl"][k + 1]["i0"])] for k, s in enumerate(line["syl"])]
            for c in conds:
                x, sr = read_wav(f"{d}/render/{c}/{line['n']}.wav"); fr = hear(x, sr)
                for k, (a, n) in enumerate(line["at"][c]):
                    if not sylph[k] or not any(p["kind"] == "vowel" for p in sylph[k]): continue
                    r = score(runs(fr[max(0, int(a * 100) - 6):int((a + n) * 100) + 8]), sylph[k]); r["k"] = k; res[c].append(r)
            # reference: the original recording cut where the aligner puts each syllable
            x, sr = read_wav(f"{d}/{line['n']}.wav"); pad = np.zeros(int(0.4 * sr)); parts = [pad]; spans = []
            for k, ps in enumerate(sylph):
                if not ps or not any(p["kind"] == "vowel" for p in ps): spans.append(None); continue
                a = max(0, ps[0]["align"] - 0.005); b = sylph[k + 1][0]["align"] if k + 1 < len(sylph) and sylph[k + 1] else ps[-1]["align_end"] + 0.02
                seg = x[int(a * sr):int(b * sr)].copy(); f = min(len(seg), int(0.004 * sr)); seg[:f] *= np.linspace(0, 1, f); seg[-f:] *= np.linspace(1, 0, f)
                spans.append((sum(len(p) for p in parts) / sr, len(seg) / sr)); parts += [seg, pad]
            fr = hear(np.concatenate(parts), sr)
            for k, sp in enumerate(spans):
                if sp: r = score(runs(fr[max(0, int(sp[0] * 100) - 6):int((sp[0] + sp[1]) * 100) + 8]), sylph[k]); r["k"] = k; res["aligner"].append(r)
        summ = {}
        for c, R in res.items():
            W = [r for r in R if r["onset"] > 0]
            summ[c] = {"syllables": len(R), "with_consonant_first": len(W), "consonants_heard": round(100 * sum(r["onset_heard"] for r in W) / max(1, sum(r["onset"] for r in W)), 1), "all_consonants_heard": round(100 * np.mean([r["onset_heard"] == r["onset"] for r in W]), 1),
                       "first_sound_heard": round(100 * np.mean([r["first"] for r in R]), 1), "vowel_heard": round(100 * np.mean([r["vowel"] for r in R]), 1), "extra_before_ms": round(10 * np.mean([r["before"] for r in R if r["k"] > 0]), 1), "extra_after_ms": round(10 * np.mean([r["after"] for r in R]), 1), "any_extra_before": round(100 * np.mean([r["before"] > 0 for r in R if r["k"] > 0]), 1)}
        out[f"{M['voice']}_{M['speed']}"] = summ
        print(f"\n{M['voice']} {M['speed']}")
        print("  %-12s %s" % ("", "consonants before the vowel heard | all of them | first sound | vowel | other sounds heard before (share of pieces, mean ms) | after (mean ms)"))
        for c in ["old-press", "old-whole", "press", "listen", "aligner"]:
            if c in summ: s = summ[c]; print("  %-12s %5.1f%% %24s %5.1f%% %8s %5.1f%% %4s %5.1f%% %10s %5.1f%%, %5.1f ms %24s %5.1f ms" % (c, s["consonants_heard"], "", s["all_consonants_heard"], "", s["first_sound_heard"], "", s["vowel_heard"], "", s["any_extra_before"], s["extra_before_ms"], "", s["extra_after_ms"]))
    json.dump(out, open("data/seg_score.json", "w"), indent=1)


if __name__ == "__main__":
    main()
