import argparse
import json
import math
import os
import urllib.error
import urllib.request

import numpy as np

REC = np.dtype(
    [
        ("pub", "<u4"), ("year", "<u2"), ("date", "<u2"), ("cpv", "<u4"), ("value", "<f4"), ("winners", "<u4", (3,)),
        ("buyer", "<u4"), ("country", "u1"), ("size", "u1"), ("bids", "u1"), ("source", "u1"), ("pad", "<u4"),
        ("code", "<u4", (8,)),
    ]
)
NEAR_K = 400
NEAR_DIST = 112
NAMES = ["sem", "group", "division", "value"]
HAND_SET = np.array([1.0, 0.3, 0.12, 0.06])


def download(url, key, cache):
    os.makedirs(os.path.dirname(cache), exist_ok=True)
    parts = []
    seg = 0
    while True:
        req = urllib.request.Request(f"{url}/admin/segment/1/{seg}", headers={"authorization": f"Bearer {key}", "user-agent": "tenderfoot-eval"})
        try:
            parts.append(urllib.request.urlopen(req, timeout=120).read())
        except urllib.error.HTTPError as e:
            if e.code == 404:
                break
            raise
        seg += 1
    data = b"".join(parts)
    with open(cache, "wb") as f:
        f.write(data)
    return data


def load(args):
    if args.refresh or not os.path.exists(args.cache):
        raw = download(args.url, args.key, args.cache)
    else:
        raw = open(args.cache, "rb").read()
    rec = np.frombuffer(raw, dtype=REC)
    rec = rec[np.argsort(rec["date"], kind="stable")]
    bits = np.unpackbits(rec["code"].view("u1").reshape(len(rec), 32), axis=1, bitorder="little")
    return rec, bits.astype(np.float32) * 2 - 1


def suppliers(rec, history, target, min_history):
    wins = {}
    for idx in np.flatnonzero(history | target):
        for w in rec["winners"][idx]:
            if w:
                wins.setdefault(int(w), ([], []))[0 if history[idx] else 1].append(idx)
    return {w: (np.array(h), np.array(t)) for w, (h, t) in wins.items() if len(h) >= min_history and len(t) >= 1}


def features(rec, signs, history_idx, cand_idx, profiles):
    hist = signs[history_idx]
    cand = signs[cand_idx]
    hist_group = rec["cpv"][history_idx] // 100000
    hist_div = rec["cpv"][history_idx] // 1000000
    hist_value = rec["value"][history_idx]
    cand_group = rec["cpv"][cand_idx] // 100000
    cand_div = rec["cpv"][cand_idx] // 1000000
    cand_value = rec["value"][cand_idx]
    out = []
    for own in profiles:
        query = np.sign(signs[own].mean(axis=0))
        query[query == 0] = 1
        dist = (256 - hist @ query) / 2
        near = np.argpartition(dist, min(NEAR_K, len(dist) - 1))[:NEAR_K]
        near = near[dist[near] <= NEAR_DIST]
        total = max(1, len(near))
        groups = dict(zip(*np.unique(hist_group[near][hist_group[near] > 0], return_counts=True)))
        divisions = dict(zip(*np.unique(hist_div[near][hist_div[near] > 0], return_counts=True)))
        values = hist_value[near][hist_value[near] > 0]
        typical = float(np.median(values)) if len(values) else 0.0
        cos = np.cos(np.pi * ((256 - cand @ query) / 2) / 256)
        sem = np.clip((cos - 0.35) / 0.45, 0, 1)
        group = np.array([groups.get(g, 0) for g in cand_group], dtype=np.float32) / total
        division = np.array([divisions.get(d, 0) for d in cand_div], dtype=np.float32) / total
        value = np.full(len(cand_idx), 0.4, dtype=np.float32)
        if typical > 0:
            known = cand_value > 0
            value[known] = np.exp(-np.abs(np.log(cand_value[known] / typical)) / 2)
        out.append(np.stack([sem, group, division, value], axis=1))
    return out


def fit(x, y, steps=400, rate=0.5):
    w = np.zeros(x.shape[1])
    b = 0.0
    for _ in range(steps):
        p = 1 / (1 + np.exp(-(x @ w + b)))
        w -= rate * (x.T @ (p - y)) / len(y)
        b -= rate * float(np.mean(p - y))
    return w


def metrics(scores, positive):
    order = np.argsort(-scores, kind="stable")
    rank = np.empty(len(order), dtype=np.int64)
    rank[order] = np.arange(1, len(order) + 1)
    best = int(rank[positive].min())
    return {"hit10": best <= 10, "hit50": best <= 50, "hit100": best <= 100, "mrr": 1 / best, "rank": best}


def summarise(rows):
    return {
        "top10": round(float(np.mean([r["hit10"] for r in rows])), 4),
        "top50": round(float(np.mean([r["hit50"] for r in rows])), 4),
        "top100": round(float(np.mean([r["hit100"] for r in rows])), 4),
        "mrr": round(float(np.mean([r["mrr"] for r in rows])), 4),
        "median_rank": int(np.median([r["rank"] for r in rows])),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default=os.environ.get("TENDERFOOT_URL", ""))
    ap.add_argument("--key", default=os.environ.get("TENDERFOOT_ADMIN_KEY", ""))
    ap.add_argument("--cache", default=os.path.join(os.path.dirname(__file__), ".cache", "awards.bin"))
    ap.add_argument("--refresh", action="store_true")
    ap.add_argument("--suppliers", type=int, default=600)
    ap.add_argument("--min-history", type=int, default=3)
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()
    rng = np.random.default_rng(args.seed)
    rec, signs = load(args)
    n = len(rec)
    t1, t2 = rec["date"][int(n * 0.6)], rec["date"][int(n * 0.8)]
    early, tune, test = rec["date"] < t1, (rec["date"] >= t1) & (rec["date"] < t2), rec["date"] >= t2

    tune_sup = suppliers(rec, early, tune, args.min_history)
    keys = rng.permutation(list(tune_sup))[: args.suppliers]
    tune_idx = np.flatnonzero(tune)
    where = {int(i): k for k, i in enumerate(tune_idx)}
    xs, ys = [], []
    for key, feats in zip(keys, features(rec, signs, np.flatnonzero(early), tune_idx, [tune_sup[k][0] for k in keys])):
        pos = np.array([where[int(i)] for i in tune_sup[key][1]])
        neg = rng.choice(len(tune_idx), size=min(len(tune_idx), 150), replace=False)
        xs.append(np.concatenate([feats[pos], feats[neg]]))
        ys.append(np.concatenate([np.ones(len(pos)), np.zeros(len(neg))]))
    w = fit(np.concatenate(xs), np.concatenate(ys)) if xs else np.array([1.0, 0, 0, 0])
    w = np.maximum(w, 0)
    w = w / w[0] if w[0] > 0 else np.array([1.0, 0, 0, 0])

    test_sup = suppliers(rec, ~test, test, args.min_history)
    keys = rng.permutation(list(test_sup))[: args.suppliers]
    test_idx = np.flatnonzero(test)
    where = {int(i): k for k, i in enumerate(test_idx)}
    runs = {"random order": [], "same category as past wins": [], "meaning only": [], "meaning plus award history": [], "hand set weights": []}
    for key, feats in zip(keys, features(rec, signs, np.flatnonzero(~test), test_idx, [test_sup[k][0] for k in keys])):
        pos = np.array([where[int(i)] for i in test_sup[key][1]])
        own_groups = set((rec["cpv"][test_sup[key][0]] // 100000).tolist()) - {0}
        same = np.isin(rec["cpv"][test_idx] // 100000, list(own_groups)).astype(np.float32)
        noise = rng.random(len(test_idx))
        runs["random order"].append(metrics(noise, pos))
        runs["same category as past wins"].append(metrics(same + noise * 1e-3, pos))
        runs["meaning only"].append(metrics(feats[:, 0] + noise * 1e-6, pos))
        runs["meaning plus award history"].append(metrics(feats @ w + noise * 1e-6, pos))
        runs["hand set weights"].append(metrics(feats @ HAND_SET + noise * 1e-6, pos))

    report = {
        "awards": int(n),
        "test_awards": int(test.sum()),
        "test_from_day": int(t2),
        "suppliers_scored": len(keys),
        "weights": {name: round(float(v), 3) for name, v in zip(NAMES, w)},
        "results": {name: summarise(rows) for name, rows in runs.items() if rows},
    }
    print(json.dumps(report, indent=2))
    if args.apply and report["results"]:
        body = json.dumps({"sem": 1, "group": report["weights"]["group"], "division": report["weights"]["division"], "value": report["weights"]["value"]}).encode()
        req = urllib.request.Request(f"{args.url}/admin/weights", data=body, headers={"authorization": f"Bearer {args.key}", "content-type": "application/json", "user-agent": "tenderfoot-eval"})
        print("applied", urllib.request.urlopen(req, timeout=60).read().decode())


if __name__ == "__main__":
    main()
