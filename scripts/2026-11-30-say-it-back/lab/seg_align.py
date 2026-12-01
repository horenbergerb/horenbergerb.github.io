"""A second opinion on where each sound starts: forced alignment with Charsiu (a wav2vec2 frame classifier, 10 ms frames,
trained on English read speech; https://github.com/lingjzhu/charsiu, model charsiu/en_w2v2_fc_10ms).

The speech model's phoneme string is mapped to the aligner's phone set and aligned to the audio by a Viterbi pass
that allows silence at the ends and between words. Output: for every phone, the characters of the phoneme string it
covers, the speech model's own start time for it (unshifted) and the aligner's.

usage: python3 seg_align.py data/seg/<voice>_<speed> [...]        -> <dir>/aligned.json
"""
import json, sys, wave
import numpy as np
import torch
from scipy.signal import resample_poly
from transformers import Wav2Vec2ForCTC

VOCAB = {"[SIL]": 0, "NG": 1, "F": 2, "M": 3, "AE": 4, "R": 5, "UW": 6, "N": 7, "IY": 8, "AW": 9, "V": 10, "UH": 11, "OW": 12, "AA": 13, "ER": 14, "HH": 15, "Z": 16, "K": 17, "CH": 18, "W": 19, "EY": 20, "ZH": 21, "T": 22, "EH": 23, "Y": 24, "AH": 25, "B": 26, "P": 27, "TH": 28, "DH": 29, "AO": 30, "G": 31, "L": 32, "JH": 33, "OY": 34, "SH": 35, "D": 36, "AY": 37, "S": 38, "IH": 39}
PAIRS = {"aɪ": "AY", "aʊ": "AW", "eɪ": "EY", "oʊ": "OW", "əʊ": "OW", "ɔɪ": "OY", "tʃ": "CH", "dʒ": "JH"}
ONE = {"p": "P", "b": "B", "t": "T", "d": "D", "k": "K", "ɡ": "G", "f": "F", "v": "V", "θ": "TH", "ð": "DH", "s": "S", "z": "Z", "ʃ": "SH", "ʒ": "ZH", "h": "HH",
       "m": "M", "n": "N", "ŋ": "NG", "l": "L", "ɹ": "R", "w": "W", "j": "Y", "ɾ": "D", "ʔ": "T",
       "i": "IY", "ɪ": "IH", "ɛ": "EH", "e": "EH", "æ": "AE", "a": "AE", "ɑ": "AA", "ɒ": "AA", "ɔ": "AO", "o": "OW", "ʌ": "AH", "ə": "AH", "ɐ": "AH", "ᵻ": "IH", "ʊ": "UH", "u": "UW", "ɜ": "ER", "ɚ": "ER"}
KIND = {**{p: "stop" for p in "P B T D K G".split()}, **{p: "affricate" for p in ["CH", "JH"]}, **{p: "fricative" for p in "F V TH DH S Z SH ZH HH".split()},
        **{p: "nasal" for p in "M N NG".split()}, **{p: "liquid" for p in "L R W Y".split()}}
VOICELESS = set("P T K CH F TH S SH HH".split())
SKIP = set("ˈˌː̃ʰ")
BREAK = set(" ;:,.!?—…")


def parse(phon):
    """phoneme string -> phones [{arp, c0, c1, kind}], with a flag on each phone that begins after a word break"""
    out, i, brk = [], 0, True
    while i < len(phon):
        c = phon[i]
        if c in BREAK:
            brk = True; i += 1; continue
        if c in SKIP:
            if c in "ː̃ʰ" and out and not brk: out[-1]["c1"] = i + 1
            i += 1; continue
        two = phon[i:i + 2]
        if two in PAIRS: arp, n = PAIRS[two], 2
        elif c in ONE: arp, n = ONE[c], 1
        else: i += 1; continue
        out.append({"arp": arp, "c0": i, "c1": i + n, "kind": KIND.get(arp, "vowel"), "voiceless": arp in VOICELESS, "after_break": brk})
        brk = False; i += n
    return out


def viterbi(logp, phones):
    """Monotonic alignment of frames to: [sil] p0 [sil at word breaks] p1 ... [sil]. Returns start and end frame of each phone."""
    states, optional = [], []
    for k, p in enumerate(phones):
        if p["after_break"]: states.append((0, -1)); optional.append(True)
        states.append((VOCAB[p["arp"]], k)); optional.append(False)
    states.append((0, -1)); optional.append(True)
    T, S = logp.shape[0], len(states)
    NEG = -1e18
    score = np.full((T, S), NEG); back = np.zeros((T, S), dtype=np.int32)
    emit = logp[:, [s[0] for s in states]]
    score[0, 0] = emit[0, 0]
    if optional[0]: score[0, 1] = emit[0, 1]
    for t in range(1, T):
        for s in range(S):
            best, arg = score[t - 1, s], s
            if s >= 1 and score[t - 1, s - 1] > best: best, arg = score[t - 1, s - 1], s - 1
            if s >= 2 and optional[s - 1] and score[t - 1, s - 2] > best: best, arg = score[t - 1, s - 2], s - 2
            score[t, s] = best + emit[t, s]; back[t, s] = arg
    s = S - 1 if score[T - 1, S - 1] >= score[T - 1, S - 2] else S - 2
    path = np.zeros(T, dtype=np.int32)
    for t in range(T - 1, -1, -1):
        path[t] = s; s = back[t, s]
    spans = [None] * len(phones)
    for t, s in enumerate(path):
        k = states[s][1]
        if k >= 0: spans[k] = [t, t + 1] if spans[k] is None else [spans[k][0], t + 1]
    return spans


def read_wav(path):
    with wave.open(path) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
        return x, w.getframerate()


def main():
    model = Wav2Vec2ForCTC.from_pretrained("charsiu/en_w2v2_fc_10ms").eval()
    for d in sys.argv[1:]:
        J = json.load(open(f"{d}/lines.json"))
        out, bad = [], 0
        for line in J["lines"]:
            x, sr = read_wav(f"{d}/{line['n']}.wav")
            y = resample_poly(x, 2, 3).astype(np.float32) if sr == 24000 else x
            y = (y - y.mean()) / (y.std() + 1e-7)
            with torch.no_grad():
                logits = model(torch.from_numpy(y)[None]).logits[0]
            logp = torch.log_softmax(logits, dim=-1).numpy().astype(np.float64)
            phones = parse(line["phon"])
            spans = viterbi(logp, phones)
            if any(s is None for s in spans): bad += 1; continue
            top = logp.argmax(-1)
            for p, (a, b) in zip(phones, spans):
                p["model"] = line["start"][p["c0"]]; p["model_end"] = line["start"][p["c1"]]
                p["align"] = round(a * 0.01, 3); p["align_end"] = round(b * 0.01, 3)
                p["conf"] = round(float(np.exp(logp[a:b, VOCAB[p["arp"]]]).mean()), 3)
            out.append({"n": line["n"], "phones": phones, "free": [int(v) for v in top]})
        json.dump({"voice": J["voice"], "speed": J["speed"], "lines": out}, open(f"{d}/aligned.json", "w"))
        print(d, len(out), "lines aligned,", bad, "skipped,", sum(len(l["phones"]) for l in out), "phones")


if __name__ == "__main__":
    main()
