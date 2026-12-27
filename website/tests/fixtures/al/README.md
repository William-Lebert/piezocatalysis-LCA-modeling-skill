# AL02 · synthetic channel and electricity review

`../AL.csv` contains six fictional runs. In the initial AL02 scenario the pump net reading of 40 Wh conflicts with its 4 Wh register difference. The model deliberately follows the selected 40 Wh. A model match alone cannot validate the reading.

The isolated VisitorAL model uses fictional factors and openLCA 2.7.0. For 120 mg apparent removal, five runs consume 0.405 kWh and preparation consumes 0.030 kWh. The screening total in synthetic points is

`0.001125 × 8 + (0.405 + 0.030) × 0.5 + (7.5 + 0.375) × 0.002 + 7.5 × 0.004 = 0.27225`.

Choosing the 4 Wh difference only for AL02 gives 0.225 kWh of treatment electricity and 0.18225 synthetic points. Do not use these factors for research.

- `AL02-openLCA.xlsx` is the original result workbook for the 40 Wh case.
- `system.json` and `impact.json` are the synthetic connection and calculation reports from `foreground_links.py` and `openlca_readonly.py calculate` for the original Chinese foreground. They contain no commercial database.
- The browser regression checks the seven quantities and units before rebinding the two SHA-256 references **in memory for fixture replay only**. Local engine verification separately generates reports from each downloaded foreground. In real use, regenerate reports for the current input and retain the original hashes.

The channel test uses a copy of the CSV. AL01 stirring and AL02 pumping share the interval 8.800–8.809 kWh on L-22. A/A flags 9 Wh, A/B provides the independent-channel control. The source CSV itself retains the adjacent intervals.
