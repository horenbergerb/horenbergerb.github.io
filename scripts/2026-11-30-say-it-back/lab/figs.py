# Figures for the report. usage: python3 figs.py   (after measure.mjs has written data/corpus_*.json)
import json, glob, wave, os
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

INK, MUTED, GRID, SURF = "#0b0b0b", "#52514e", "#e4e3df", "#fcfcfb"
SERIES = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4"]
plt.rcParams.update({"font.size": 11, "axes.edgecolor": GRID, "axes.labelcolor": MUTED, "xtick.color": MUTED, "ytick.color": MUTED,
                     "figure.facecolor": SURF, "axes.facecolor": SURF, "axes.spines.top": False, "axes.spines.right": False})
os.makedirs("figs", exist_ok=True)
HOP = 0.005
SHIFT = lambda speed: -0.05 / speed

def load(name):
    D = json.load(open(name))
    for l in D["lines"]:  # back to the model's own timing, whatever the engine applied when the file was written
        d = -(l.get("shift") or 0)
        for k, p in enumerate(l["pieces"]):
            p["t0"] += d; p["tv"] += d
            if k + 1 < len(l["pieces"]): p["t1"] += d
    return D

# ---- figure 1: one line, cut where the model says and cut 50 ms / speed earlier
D = load("data/corpus_af_heart_0.85.json")
line = D["lines"][4]
w = wave.open("data/keep_af_heart_0.85_4.wav")
x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16) / 32768.0
t = np.arange(len(x)) / 24000
fig, axes = plt.subplots(2, 1, figsize=(9, 4.6), sharex=True)
for ax, shift, title in ((axes[0], 0.0, "Cut where the model's durations say"), (axes[1], SHIFT(0.85), "The same cuts moved %d ms earlier" % round(-SHIFT(0.85) * 1000))):
    ax.fill_between(t, -np.abs(x), np.abs(x), color="#9aa3b2", linewidth=0)
    for k, p in enumerate(line["pieces"]):
        a = p["t0"] + shift
        ax.axvline(a, color=SERIES[0], linewidth=1.6)
        ax.text(a + 0.012, 0.86, p["label"], color=INK, fontsize=10, va="top")
    ax.set_ylim(-1, 1); ax.set_yticks([]); ax.spines["left"].set_visible(False)
    ax.set_title(title, loc="left", fontsize=11, color=INK)
axes[1].set_xlabel("seconds")
axes[1].set_xlim(line["pieces"][0]["t0"] - 0.2, line["pieces"][-1]["t1"] + 0.1)
fig.tight_layout(); fig.savefig("figs/cuts.png", dpi=170); plt.close(fig)

# ---- figure 2: how loud is the sound at the cuts, as every cut is slid by the same amount
fig, ax = plt.subplots(figsize=(7.2, 4.2))
names = {"af_heart": "Heart", "am_michael": "Michael", "bm_george": "George"}
files = sorted(glob.glob("data/corpus_*.json"))
table = {}
for i, f in enumerate(files):
    D = load(f)
    if "env" not in D["lines"][0]: continue
    shifts = np.arange(-140, 81, 5)
    ys = []
    for d in shifts:
        s = n = 0
        for l in D["lines"]:
            e = np.array(l["env"]); m = e.mean()
            for k, p in enumerate(l["pieces"]):
                if k:
                    j = int(round((p["t0"] + d / 1000) / HOP))
                    s += (e[j] if 0 <= j < len(e) else 0) / m; n += 1
        ys.append(s / n)
    ys = np.array(ys)
    label = "%s, speed %s" % (names.get(D["voice"], D["voice"]), D["speed"])
    ax.plot(shifts, ys, color=SERIES[i % 5], linewidth=2, label=label)
    j = ys.argmin(); ax.plot([shifts[j]], [ys[j]], "o", color=SERIES[i % 5], markersize=7, markeredgecolor=SURF, markeredgewidth=1.5)
    table[label] = (int(shifts[j]), float(ys[j]), float(ys[list(shifts).index(0)]))
ax.axvline(0, color=MUTED, linewidth=1, linestyle=(0, (3, 3)))
ax.text(2, ax.get_ylim()[1] * 0.995, "model's own timing", color=MUTED, fontsize=9, va="top")
ax.set_xlabel("every cut moved by this many milliseconds (negative = earlier)")
ax.set_ylabel("loudness at the cuts\n(1 = the line's average)")
ax.grid(axis="y", color=GRID, linewidth=0.8); ax.legend(frameon=False, fontsize=9, loc="lower right")
fig.tight_layout(); fig.savefig("figs/shift.png", dpi=170); plt.close(fig)
print(json.dumps(table, indent=1))
