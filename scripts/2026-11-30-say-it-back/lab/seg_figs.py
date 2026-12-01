# Figures for the article on cut points. usage: python3 seg_figs.py   (after seg_align, seg_render, seg_score, seg_offsets, seg_final)
import json, os, wave
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

INK, MUTED, GRID, SURF = "#0b0b0b", "#52514e", "#e4e3df", "#fcfcfb"
SERIES = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4"]
plt.rcParams.update({"font.size": 11, "axes.edgecolor": GRID, "axes.labelcolor": MUTED, "xtick.color": MUTED, "ytick.color": MUTED,
                     "figure.facecolor": SURF, "axes.facecolor": SURF, "axes.spines.top": False, "axes.spines.right": False})
os.makedirs("figs", exist_ok=True)
def read_wav(p):
    with wave.open(p) as w: return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16) / 32768.0

# ---- 1. the drift: aligner minus the model's count, along the line, counted two ways
d = "data/seg/af_heart_0.85"
L = {l["n"]: l for l in json.load(open(d + "/lines.json"))["lines"]}; A = json.load(open(d + "/aligned.json"))
pos, frac, whole = [], [], []
for l in A["lines"]:
    ln = L[l["n"]]; fr = np.maximum(1, np.round(np.array(ln["frames"]))); exact = (np.concatenate([[0], np.cumsum(fr)]) * 0.025)[1:]
    for p in l["phones"][1:]:
        pos.append(p["align"]); frac.append((ln["start"][p["c0"]] - p["align"]) * 1000); whole.append((exact[p["c0"]] - p["align"]) * 1000)
pos, frac, whole = map(np.array, (pos, frac, whole))
fig, axes = plt.subplots(1, 2, figsize=(10.5, 4.3), sharey=True)
for ax, y, title, col in [(axes[0], frac, "Counting fractions of a frame (first version)", SERIES[1]), (axes[1], whole, "Counting whole frames", SERIES[0])]:
    ax.scatter(pos, y, s=5, color=col, alpha=0.22, linewidths=0)
    edges = np.arange(0.25, 3.76, 0.5); mids, meds = [], []
    for a in edges:
        m = (pos >= a - 0.25) & (pos < a + 0.25)
        if m.sum() > 25: mids.append(a); meds.append(np.median(y[m]))
    ax.plot(mids, meds, color=INK, lw=2, marker="o", ms=4)
    ax.axhline(0, color=GRID, lw=1); ax.set_title(title, fontsize=11, color=INK, loc="left"); ax.set_xlabel("time into the line (s)"); ax.set_xlim(0.2, 3.3); ax.set_ylim(-40, 260); ax.grid(axis="y", color=GRID, lw=0.6)
axes[0].set_ylabel("sound starts this long before\nthe model's count says (ms)")
fig.tight_layout(); fig.savefig("figs/seg_drift.png", dpi=150); plt.close(fig)

# ---- 2. one phrase: where the first version cut it, where the game cuts it now, and where the aligner hears each syllable start
d = "data/seg/bank_lottie"
M = json.load(open(d + "/render.json")); line = M["lines"][0]; x = read_wav(f"{d}/{line['n']}.wav"); t = np.arange(len(x)) / 24000
Al = {l["n"]: l for l in json.load(open(d + "/aligned.json"))["lines"]}[line["n"]]; by = {p["c0"]: p for p in Al["phones"]}; order = sorted(by)
ref = [next(by[c] for c in order if c >= s["i0"])["align"] for s in line["syl"]]
fig, axes = plt.subplots(3, 1, figsize=(10.5, 6.4), sharex=True)
a, b = line["syl"][0]["now"]["t0"] - 0.08, line["syl"][-1]["now"]["t1"] + 0.05
for ax, cuts, title, col in [(axes[0], [s["old"]["t0"] for s in line["syl"]], "Cut points of the first version", SERIES[1]), (axes[1], [s["now"]["t0"] for s in line["syl"]], "Cut points now", SERIES[0]), (axes[2], ref, "Where the aligner hears each syllable start", SERIES[2])]:
    ax.plot(t, x, color=MUTED, lw=0.5)
    for c, s in zip(cuts, line["syl"]):
        ax.axvline(c, color=col, lw=1.8); ax.text(c + 0.006, 0.98, s["label"].strip(","), transform=ax.get_xaxis_transform(), va="top", fontsize=10, color=INK)
    if ax is not axes[2]:
        for c in ref: ax.axvline(c, color=SERIES[2], lw=1, ls=":", alpha=0.9)
    ax.set_title(title, fontsize=11, color=INK, loc="left"); ax.set_yticks([]); ax.set_xlim(a, b); ax.spines["left"].set_visible(False)
axes[2].set_xlabel("time (s)")
fig.tight_layout(); fig.savefig("figs/seg_cuts.png", dpi=150); plt.close(fig)

# ---- 3. how far ahead of the count each kind of boundary is
O = json.load(open("data/seg_offsets.json")); names = list(O)
fig, ax = plt.subplots(figsize=(10.5, 4.8))
for i, n in enumerate(names):
    for j, (vo, col) in enumerate([(v, c) for v, c in zip([k for k in O[n] if k != "all" and not k.endswith(" 1")], SERIES)]):
        s = O[n][vo]; y = i + (j - 1.5) * 0.17
        ax.plot([-s["q25"], -s["q75"]], [y, y], color=col, lw=2.5, alpha=0.45, solid_capstyle="round"); ax.plot(-s["median"], y, "o", color=col, ms=5.5, label={"af_bella": "Bella", "af_heart": "Heart", "am_michael": "Michael", "bm_george": "George"}[vo.split(" ")[0]] if i == 0 else None)
ax.set_yticks(range(len(names))); ax.set_yticklabels(names, fontsize=10, color=INK); ax.invert_yaxis(); ax.set_xlabel("how long before the model's whole-frame count the sound starts (ms)")
ax.grid(axis="x", color=GRID, lw=0.6); ax.legend(frameon=False, fontsize=9, loc="lower right"); ax.set_xlim(20, 158)
fig.tight_layout(); fig.savefig("figs/seg_offsets.png", dpi=150); plt.close(fig)

# ---- 4. what the recogniser hears
S = json.load(open("data/seg_score.json")); voices = list(S); conds = [("old-press", "first version, pressed", SERIES[1]), ("old-whole", "first version, whole piece", SERIES[3]), ("press", "now, pressed", SERIES[0]), ("listen", "now, scheduled", SERIES[4]), ("aligner", "cut at the aligner's own boundaries", SERIES[2])]
fig, ax = plt.subplots(figsize=(10.5, 4.2)); w = 0.16
for j, (c, label, col) in enumerate(conds):
    ax.bar(np.arange(len(voices)) + (j - 2) * w, [S[v][c]["consonants_heard"] for v in voices], w * 0.92, color=col, label=label, zorder=3)
ax.set_xticks(range(len(voices))); ax.set_xticklabels([{"af_heart_0.85": "Heart", "am_michael_0.85": "Michael", "af_bella_0.85": "Bella", "bm_george_0.85": "George", "af_heart_1": "Heart, speed 1"}[v] for v in voices], color=INK)
ax.set_ylim(60, 100); ax.set_ylabel("consonants before the vowel\nthat the recogniser hears (%)"); ax.grid(axis="y", color=GRID, lw=0.6, zorder=0); ax.legend(frameon=False, fontsize=9, ncol=3, loc="upper center", bbox_to_anchor=(0.5, 1.2))
fig.tight_layout(); fig.savefig("figs/seg_heard.png", dpi=150); plt.close(fig)
print("wrote figs/seg_drift.png seg_cuts.png seg_offsets.png seg_heard.png")
