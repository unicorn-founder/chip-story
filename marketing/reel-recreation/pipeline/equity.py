"""Exact heads-up equity by enumeration (splits count half). equity.py "9c 9s" "Ac Jc" "Td Kc 4s Qs Qh" """
import sys, itertools
from collections import Counter
R = {r: i for i, r in enumerate("23456789TJQKA", 2)}
def rank5(cs):
    rs = sorted((R[c[0]] for c in cs), reverse=True); ss = [c[1] for c in cs]
    flush = len(set(ss)) == 1
    u = sorted(set(rs), reverse=True)
    st = None
    if len(u) == 5 and u[0] - u[4] == 4: st = u[0]
    if u == [14, 5, 4, 3, 2]: st = 5
    cnt = Counter(rs); groups = sorted(cnt.items(), key=lambda x: (x[1], x[0]), reverse=True)
    shape = [g[1] for g in groups]; ordered = [g[0] for g in groups]
    if st and flush: return (8, st)
    if shape == [4, 1]: return (7, *ordered)
    if shape == [3, 2]: return (6, *ordered)
    if flush: return (5, *rs)
    if st: return (4, st)
    if shape == [3, 1, 1]: return (3, *ordered)
    if shape == [2, 2, 1]: return (2, *ordered)
    if shape == [2, 1, 1, 1]: return (1, *ordered)
    return (0, *rs)
def best(cs): return max(rank5(c) for c in itertools.combinations(cs, 5))
def equity(h, v, board):
    deck = [r + s for r in "23456789TJQKA" for s in "shdc"]
    used = set(h + v + board); deck = [c for c in deck if c not in used]
    w = t = n = 0
    for run in itertools.combinations(deck, 5 - len(board)):
        b = board + list(run); a, c = best(h + b), best(v + b)
        n += 1; w += a > c; t += a == c
    return (w + t / 2) / n * 100
h, v = sys.argv[1].split(), sys.argv[2].split(); board = sys.argv[3].split()
for name, k in [("preflop", 0), ("flop", 3), ("turn", 4), ("river", 5)]:
    e = equity(h, v, board[:k]); print(f"{name:8s} hero {e:5.1f}%  villain {100 - e:5.1f}%")
