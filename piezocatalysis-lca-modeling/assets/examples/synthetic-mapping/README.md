# Synthetic process mapping / 合成数据集映射

All flows, processes, IDs and locations in this folder are invented. From the skill directory:

```sh
python scripts/dataset_candidates.py \
  --inventory assets/examples/synthetic-mapping/inventory.csv \
  --mapping assets/examples/synthetic-mapping/mapping.csv \
  --descriptors assets/examples/synthetic-mapping/processes.json \
  --database 'Synthetic DB' --database-version 1.0 --system-model synthetic \
  --format csv
```

Electricity has two candidates (`ambiguous`); water has one (`needs_review`); the reagent has an unavailable explicit process UUID (`not_found`) even though a name match exists; wastewater has no match (`not_found`). No candidate is automatically selected. These are examples of candidate discovery, not LCIA results.

电力有两个候选，水有一个待审核候选；试剂指定的过程 UUID 不存在，废水没有候选。不会自动选定数据集，也不会把缺失项视为零。

For a volume foreground with a mass-based candidate, declare `conversion_type=density`, the density in kg/L, its source and evidence class. The declared conversion factor must agree with the volume unit, density and mass unit. An unresolved conversion appears as `unit_mismatch`.

体积清单匹配按质量计量的数据集时，填写 `conversion_type=density`、kg/L 密度值、出处和证据类别。换算因子需与前景体积单位、密度和数据集质量单位吻合。换算依据不足时，该条候选标记为 `unit_mismatch`。
