Synthetic U01–U04 · local openLCA 2.7.0 · no commercial data

U.csv is the original synthetic table. manual.json is the Quick Audit input
prepared from the three exact rows plus an explicit below_loq qualifier
(U04, limit 0.20 mg/L) and the independent U03 meter reading (22 Wh).
These two manual adjustments are not automatic CSV conversions.

For the U02 foreground, 1.2 L × (25 − 5) mg/L gives 24 mg per run.
The 60 mg target uses 2.5 equivalent runs and 0.1 preparation batches.
The isolated VisitorU model uses fictional factors in synthetic points:
0.0009 kg × 8 + 0.115 kWh × 0.5 + 3.06 L × 0.002 = 0.07082.
Linking 3 L of wastewater at 0.004 adds 0.012, giving 0.08282.
U02-incomplete and U02-openLCA are the original system result exports.
The baseline and system JSON pairs come from foreground_links.py and
openlca_readonly.py calculate for the respective models. The foreground
file is the original, byte-hashed output of the Chinese workflow.
These are test fixtures only. Do not use the factors for research.
