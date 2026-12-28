#!/usr/bin/env python3
"""Step 3 of 3 in making the Atlas: keep the best 125 looks of each subject.

    python tools/choose-atlas-presets.py CANDIDATES [--near 0.085] [--dry]

CANDIDATES holds the sheets drawn from tools/list-atlas-candidates.mjs. Pictures
that are empty, flat or very like another one (a candidate or an older preset) are
dropped, then the plainest, until 125 are left. Writes preset-atlas-picks.js and the
collections' sheets in preset-thumbs/. Needs Pillow 11.3 or later and NumPy.
"""
import argparse
import json
import os
import pathlib
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
THUMBS = ROOT / "preset-thumbs"
KEEP = 125
W, H, COLUMNS, LOOKS = 480, 270, 4, 16


def tiles(path):
    sheet = Image.open(path).convert("RGB")
    for k in range(LOOKS):
        x, y = k % COLUMNS * W, k // COLUMNS * H
        yield sheet.crop((x, y, x + W, y + H))


def describe(picture):
    """What the eye compares: colours by place, and fine and coarse detail by place."""
    small = np.asarray(picture.resize((12, 7), Image.BOX), np.float32) / 255
    rgb = np.asarray(picture.resize((240, 135), Image.BOX), np.float32) / 255
    grey = rgb @ np.array([0.3, 0.59, 0.11], np.float32)
    parts, level = [], grey
    for _ in range(4):
        dx, dy = np.diff(level, axis=1)[:-1], np.diff(level, axis=0)[:, :-1]
        for g in (np.abs(dx), np.abs(dy), np.abs(dx + dy), np.abs(dx - dy)):
            h, w = g.shape
            blocks = g[: h // 3 * 3, : w // 4 * 4].reshape(3, h // 3, 4, w // 4).mean((1, 3))
            parts.append(np.sqrt(blocks).ravel())
        h, w = level.shape
        level = level[: h // 2 * 2, : w // 2 * 2].reshape(h // 2, 2, w // 2, 2).mean((1, 3))
    texture = np.concatenate(parts)
    tones = small.reshape(-1, 3)
    chroma = float((rgb.max(2) - rgb.min(2)).mean())
    visible = float((grey > 0.16).mean())
    score = float(grey.std()) * 2 + float(texture.mean()) + 0.35 * chroma + 0.4 * min(visible, 0.35)
    empty = grey.std() < 0.05 or visible < 0.06 or np.percentile(grey, 98) < 0.2 or texture.mean() < 0.1
    vector = np.concatenate([tones.ravel() / np.sqrt(tones.size), 2.2 * texture / np.sqrt(texture.size)])
    return vector.astype(np.float32), score, bool(empty)


def describe_sheet(path):
    return [describe(t) for t in tiles(path)]


def write_sheets(job):
    slug, folder, order = job
    cache = {}
    for n in range(0, len(order), LOOKS):
        sheet = Image.new("RGB", (W * COLUMNS, H * COLUMNS))
        for k, i in enumerate(order[n : n + LOOKS]):
            if i // LOOKS not in cache:
                cache[i // LOOKS] = list(tiles(folder / f"{slug}-{i // LOOKS}.avif"))
            sheet.paste(cache[i // LOOKS][i % LOOKS], (k % COLUMNS * W, k // COLUMNS * H))
        out = THUMBS / f"{slug}-{n // LOOKS}.avif"
        sheet.save(str(out) + ".partial", format="AVIF", quality=26, speed=6, max_threads=1)
        os.replace(str(out) + ".partial", out)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("candidates", type=pathlib.Path)
    parser.add_argument("--near", type=float, default=0.085, help="how close two pictures may be")
    parser.add_argument("--dry", action="store_true", help="only report")
    args = parser.parse_args()
    text = (ROOT / "preset-atlas-picks.js").read_text(encoding="utf-8")
    picks = json.loads(text[text.index("{") : text.rindex("}") + 1])
    counts = {slug: len(p) // 4 for slug, p in picks.items()}
    if min(counts.values()) <= KEEP:
        sys.exit("preset-atlas-picks.js holds the finished selection. Run tools/list-atlas-candidates.mjs first.")
    older = sorted(p for p in THUMBS.glob("*.avif") if not p.name.startswith("atlas-"))
    paths = [args.candidates / f"atlas-{slug}-{n}.avif" for slug in picks for n in range(-(-counts[slug] // LOOKS))]
    with ProcessPoolExecutor(min(16, os.cpu_count() or 4)) as pool:
        old = [d for sheet in pool.map(describe_sheet, older, chunksize=4) for d in sheet]
        new = [d for sheet in pool.map(describe_sheet, paths, chunksize=4) for d in sheet]
        names = [(slug, i) for slug in picks for i in range(counts[slug])]
        score = np.array([d[1] for d in new])
        # The best pictures choose first; each must stand apart from all chosen before it.
        taken = np.stack([d[0] for d in old if not d[2]] + [new[0][0]] * len(new))
        used = len(taken) - len(new)
        chosen = {slug: [] for slug in picks}
        spare = {slug: [] for slug in picks}
        empty = 0
        for at in np.argsort(-score):
            slug, i = names[at]
            vector, _, blank = new[at]
            if blank:
                empty += 1
                continue
            if len(chosen[slug]) == KEEP:
                continue
            near = float(np.sqrt(((taken[:used] - vector) ** 2).sum(1).min()))
            if near < args.near:
                spare[slug].append((near, i))
                continue
            taken[used] = vector
            used += 1
            chosen[slug].append(i)
        short = {s: KEEP - len(c) for s, c in chosen.items() if len(c) < KEEP}
        print(f"{len(new)} candidates, {empty} empty, {sum(map(len, spare.values()))} too alike, {sum(map(len, chosen.values()))} chosen")
        for slug, n in short.items():
            print(f"  {slug}: {n} short, nearest spares {[round(d, 3) for d, _ in sorted(spare[slug], reverse=True)[:n]][-1:]}")
        if short or args.dry:
            return 1 if short else 0
        kept = {}
        for slug, order in chosen.items():
            order.sort()  # the shuffled order of the candidates, so neighbours differ
            kept[slug] = "".join(picks[slug][i * 4 : i * 4 + 4] for i in order)
        list(pool.map(write_sheets, [("atlas-" + slug, args.candidates, chosen[slug]) for slug in picks]))
    body = json.dumps(kept, indent=1)
    (ROOT / "preset-atlas-picks.js").write_text(
        "// Made by tools/choose-atlas-presets.py. Each look has four signs; readPick in\n"
        "// preset-atlas.js explains them. Saved shows name looks by their place here, so\n"
        "// never reorder or remove one.\nexport const PICKS = " + body + ";\n",
        encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
