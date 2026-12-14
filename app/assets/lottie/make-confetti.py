import json, random, sys
random.seed(7)
W, H, OP = 400, 600, 150
COLORS = [(0.82,0.01,0.09),(0.87,0.17,0.31),(0.91,0.35,0.11),(0.94,0.6,0.35),(0.96,0.94,0.94),(0.78,0.8,0.84)]
def kf(t, s, ease=None, spatial=False):
    k = {"t": t, "s": s}
    if ease:
        (ox, oy), (ix, iy) = ease
        if spatial:
            k["o"] = {"x": ox, "y": oy}; k["i"] = {"x": ix, "y": iy}; k["to"] = [0,0,0]; k["ti"] = [0,0,0]
        else:
            k["o"] = {"x": [ox], "y": [oy]}; k["i"] = {"x": [ix], "y": [iy]}
    return k
OUT = ((0.2, 0.6), (0.3, 1.0))   # fast up, settle
IN = ((0.5, 0.0), (0.8, 0.6))    # fall, accelerating
layers = []
for i in range(60):
    x0 = W/2 + random.uniform(-30, 30); y0 = H*0.92
    x1 = random.uniform(20, W-20); y1 = random.uniform(40, H*0.45)
    x2 = x1 + random.uniform(-60, 60); y2 = H + 40
    t0 = random.randint(0, 10); t1 = t0 + random.randint(28, 40); t2 = OP
    w, h = random.uniform(7, 13), random.uniform(4, 7)
    c = random.choice(COLORS)
    r0 = random.uniform(0, 180); r1 = r0 + random.choice([-1, 1]) * random.uniform(360, 900)
    layers.append({
        "ddd": 0, "ind": i + 1, "ty": 4, "nm": f"piece{i}", "sr": 1, "ao": 0, "bm": 0,
        "ip": 0, "op": OP, "st": 0,
        "ks": {
            "o": {"a": 1, "k": [kf(0, [0], ((0.3,0),(0.7,1))), kf(t0, [100], ((0.3,0),(0.7,1))), kf(OP - 25, [100], ((0.3,0),(0.7,1))), kf(OP, [0])]},
            "r": {"a": 1, "k": [kf(t0, [r0], ((0.4,0),(0.6,1))), kf(t2, [r1])]},
            "p": {"a": 1, "k": [kf(t0, [x0, y0, 0], OUT, True), kf(t1, [x1, y1, 0], IN, True), kf(t2, [x2, y2, 0])]},
            "a": {"a": 0, "k": [0, 0, 0]},
            "s": {"a": 1, "k": [kf(t0, [100, 100, 100], ((0.4,0),(0.6,1))), kf((t1+t2)//2, [100, 30, 100], ((0.4,0),(0.6,1))), kf(t2, [100, 100, 100])]},
        },
        "shapes": [{"ty": "gr", "nm": "g", "it": [
            {"ty": "rc", "nm": "r", "d": 1, "s": {"a": 0, "k": [round(w,1), round(h,1)]}, "p": {"a": 0, "k": [0, 0]}, "r": {"a": 0, "k": 1}},
            {"ty": "fl", "nm": "f", "c": {"a": 0, "k": [c[0], c[1], c[2], 1]}, "o": {"a": 0, "k": 100}, "r": 1},
            {"ty": "tr", "p": {"a": 0, "k": [0, 0]}, "a": {"a": 0, "k": [0, 0]}, "s": {"a": 0, "k": [100, 100]}, "r": {"a": 0, "k": 0}, "o": {"a": 0, "k": 100}, "sk": {"a": 0, "k": 0}, "sa": {"a": 0, "k": 0}},
        ]}],
    })
doc = {"v": "5.7.4", "fr": 60, "ip": 0, "op": OP, "w": W, "h": H, "nm": "crimson-confetti", "ddd": 0, "assets": [], "layers": layers}
json.dump(doc, open(sys.argv[1], "w"), separators=(",", ":"))
