"""66 vs assumed HJ ranges on A72r / J turn. Exact enumeration of the remaining cards."""
import sys, itertools, os
sys.argv = ["x", "As Ad", "Ks Kd", "2c 3d 4h"]
sys.path.insert(0, "../reel-recreation/pipeline")
from collections import Counter
R = {r: i for i, r in enumerate("23456789TJQKA", 2)}
exec(open("../reel-recreation/pipeline/equity.py").read().split("def equity")[0])  # rank5, best
RANKS = "23456789TJQKA"; SUITS = "shdc"
def combos(tok):
    a, b = tok[0], tok[1]; kind = tok[2:] if len(tok) > 2 else ""
    out = []
    if a == b:
        for s1, s2 in itertools.combinations(SUITS, 2): out.append([a+s1, b+s2])
    else:
        for s1 in SUITS:
            for s2 in SUITS:
                if kind == "s" and s1 != s2: continue
                if kind == "o" and s1 == s2: continue
                out.append([a+s1, b+s2])
    return out
def rng(spec): return [c for t in spec.split() for c in combos(t)]
def eq(hero, board, villain_range):
    dead = set(hero + board); w = n = 0.0
    deck = [r+s for r in RANKS for s in SUITS]
    for v in villain_range:
        if set(v) & dead: continue
        rest = [c for c in deck if c not in dead and c not in v]
        for run in itertools.combinations(rest, 5 - len(board)):
            b = board + list(run); a, c = best(hero + b), best(v + b)
            n += 1; w += 1 if a > c else 0.5 if a == c else 0
    return 100 * w / n
HERO = ["6h", "6c"]; FLOP = ["As", "7d", "2c"]; TURN = FLOP + ["Jh"]
Ax = "AKs AKo AQs AQo AJs AJo ATs ATo A9s A9o A8s A8o A5s A4s A3s A6s"
flop_bet = rng(Ax + " 77 22 KQs KQo KJs KJo QJs KTs QTs JTs T9s 98s")
turn_jam_all = flop_bet
turn_jam_value = rng(Ax + " 77 22 KJs KJo QJs JTs KQs KQo")
print(f"flop  vs 3/4-pot betting range ({len([c for c in flop_bet if not set(c)&set(HERO+FLOP)])} combos): {eq(HERO, FLOP, flop_bet):.1f}%")
print(f"turn  vs jam = whole flop range: {eq(HERO, TURN, turn_jam_all):.1f}%")
print(f"turn  vs jam w/o the weakest air (T9s 98s KTs QTs): {eq(HERO, TURN, turn_jam_value):.1f}%")
