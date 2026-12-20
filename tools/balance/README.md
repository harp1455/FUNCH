# tools/balance — `node tools/balance/ult-sim.mjs` (Node 22.18+, no build): AUTO simulations of the shipped hunt (`data/base`, run `ch1_hunt1`, the Muscle Factory) over seeds 1-200.

- No flags: the ultimate gauge per party size, with data/config.json's values (`--act`/`--hit`/`--max` to try others, `--sweep` to rank pairs; ruling R9).
- `--party taeho,ijun`: one party by character ids; prints the hunt's win rate. A new game's party is `taeho,ijun`.

Hunt balance record (seeds 1-200, `--party taeho,ijun`): 200/200 won (100 %, target ≥ 95 %) with `smith` at its shipped hp 110 (brute's numbers), so smith's hp was not lowered. The ultimate numbers for the full five-member party: an ultimate in 200/200 runs, 0.72 per battle (R9 target unchanged: ≥ 90 % of runs); the solo party fires 1.74 per battle against R9's "about 1 or fewer", recorded, not retuned here.
