# A13 独立回放 / Independent replay

用已核准的 v2.7.0 原始源码 ZIP 与 v2.8.0 分发包练习跨版本读取。只用随项目提供的 MIT 合成数据，限 3 mg/L 的处理水示例。此程序验证公开文件和命令。真实 ActiLCA 适配、实验、LCIA 和独立科研复核另验。

This standard-library example checks two pinned local programs against known answers. It uses the public synthetic fixtures under the project license. It neither imports the process model nor requires a service. Its fixed assertions cover A13, not arbitrary studies.

## 软件引用 / Software citation

单独核对引用时只需从可信检出复制 `cite_package.py` 和 `inspect_package.py`。请独立核准原始 ZIP 的 SHA-256。成功时标准输出为包中的引用原件，标准错误流记录提交号和摘要。引用中没有版本 DOI 时，请另附这两个标识。旧安装包若无引用文件，按上游对应提交查找。

For citation only, run trusted copies of `cite_package.py` and `inspect_package.py` from the same directory. Obtain the expected digest separately. A match checks ZIP integrity against that value, without verifying the publisher or running the downloaded code.

```sh
python -I -B -S "$CALLER/cite_package.py" "$CANDIDATE_ZIP" --sha256 "$APPROVED_SHA256"
```

两条命令都接受大小写十六进制摘要。请传入对应的原始 ZIP 和该 ZIP 的 SHA-256。源码包与 Skill 包即使引用相同，摘要也不同。提取引用不会检查解包目录。要确认安装文件与 ZIP 一致，请另行运行下方回放。

Both commands accept upper- or lowercase hexadecimal digests. Supply the original ZIP and its own SHA-256. The source and Skill ZIPs have different digests even when they contain the same citation. Citation extraction leaves the installation unchecked. Run the replay below to verify the extracted files.

## 运行 / Run

在执行前从可信的交付记录核对两份 ZIP 和调用方。把 `a13_check.py`、`inspect_package.py` 和 `replay_a13.py` 复制到独立位置，指定解包内含 `SKILL.md` 的目录。使用已批准的 Python 3.11 或 3.12，输出路径必须全新且位于安装目录之外。旧版只支持原七条命令，缺少新能力时不回退到别的程序。

Verify the ZIPs and the caller against independent records before execution. Use trusted copies of `a13_check.py`, `inspect_package.py` and `replay_a13.py`. Set the variables below to absolute paths, except for the v2.8.0 ZIP digest. The expected digest comes from the approval record. The selected ZIP alone cannot establish trust.

```sh
python -I -B -S -X utf8 "$CALLER/replay_a13.py" \
  --legacy-archive "$V270_SOURCE_ZIP" --legacy-skill "$V270_SKILL_DIR" \
  --archive "$CANDIDATE_ZIP" --skill "$CANDIDATE_SKILL_DIR" \
  --sha256 "$APPROVED_SHA256" --output-dir "$FRESH_RUN"
```

脚本退出 0 且生成 `accepted.json` 才算本轮正例全部相符。每次子调用独立记录参数、版本、研究与运行号、原始输出、错误、退出码及摘要。回执含本机路径，请留在本地。每次失败保留现场，恢复原件后换新目录。原件、旧结果和严格原生输入均不添加业务字段。

Read `receipt.json`, `stdout` and `stderr` together. The final index links the six checked responses to the two ZIP digests, the original cases and their exact specification bytes. Keep receipts private. A failed or timed-out attempt cannot stand in for a successful run. Recheck raw records against the approved inputs before reuse.

## 安装核验与恢复 / Installation checks and recovery

为回放单独解压两份已核准的 ZIP。源码包选取项目目录内的 `piezocatalysis-lca-modeling/`，Skill 包选取同名顶层目录。核验覆盖该目录下的全部文件，每次调用前都要与对应 ZIP 逐字节相符。把日常测试、调用方副本及输出放在目录外。

| 提示 / Message | 处理 / Action |
|---|---|
| `archive digest mismatch` | 停止并重新核对原始 ZIP 和独立记录中的摘要。Stop and check the ZIP against the independently approved digest. |
| `extra Python bytecode in __pycache__` | 发现归档外的缓存文件。即使原件相符也拒绝执行。Extra bytecode blocks execution even when the original files match. |
| `changed file`、`incomplete installation`、`unexpected file`、`unexpected link` | 文件变更、缺件、额外文件或链接均须核查。Check for edits, missing or extra files and links. |

保留失败目录。将报错版本的已核准 ZIP 解到新的空目录，更新对应的 `--skill` 或 `--legacy-skill` 路径，另选一个尚不存在的 `--output-dir`，重跑上面的命令。不要在旧目录上覆盖解压。若需先检查新版环境，使用 `python -I -B -S "$CANDIDATE_SKILL_DIR/scripts/piezolca.py" doctor`。`-B` 只防止本次解释器写入新缓存，不能清除或核准已有缓存。

Use a dedicated extraction for each version. For a source ZIP, select the `piezocatalysis-lca-modeling/` directory inside the project. For a Skill ZIP, select that top-level directory. Each call checks every file there against the pinned ZIP. Keep tests, caller copies and outputs outside it.

Preserve the failed run. Extract the affected verified ZIP into a new empty directory, update `--skill` or `--legacy-skill`, and rerun with a new, nonexistent `--output-dir`. Extracting over the old tree can leave extra files behind. Use the candidate `doctor` command above for an optional check. The `-B` flag prevents new bytecode writes by that interpreter. Existing caches still cause rejection.

## 来源核验 / Evidence checks

A13 在组批前按清单顺序核对案例数、编号、状态和输入摘要。筛查后，调用方核对检查项路径和单位，并从已核验批次的两份前景报告逐侧核对原始阈值和每次处理的计量记录。矩形情景的补测依据必须指向对应的固定量和两侧原件。若证据不符，请保留失败目录，核对原始清单与回包，再换新目录回放。

若两侧不可比或证据不足，诊断列表须按顺序保留批次中的原因和两侧原值。另按每次处理的计量记录核对处理和分离两阶段的覆盖缺口。合格水量未知与确认未交付须分别报告。补测建议按原诊断索引核对路线、原因、核查项和原件路径。若仅因缺少合格水量而无法计算强度，用电记录完整时无需补查电表，后续建议仍沿用原索引。

Before building a batch, A13 checks the number, order, IDs, status and input digests of the requested cases. After screening, the caller checks field paths and units, then compares the original criterion and per-attempt metering with each side’s verified foreground report. Conditional recommendations for the rectangle must reference the fixed quantity and both inputs. For ineligible pairs, replay preserves the batch issues in order and checks any additional gaps in treatment or separation coverage against the corresponding meter records. Unknown qualifying volume and confirmed non-delivery are distinct. Replay checks the route, reason, field and source paths of each recommendation against the original issue index. Missing volume alone does not require a meter check when the electricity record is complete. Later recommendations retain their original issue indices. Keep failed runs for inspection and replay in a new directory after resolving a mismatch.

## 已知答案 / Expected results

| 入口和原件 | 预期退出与判断 / Expected outcome |
| --- | --- |
| `doctor` 和 [计划](../synthetic-foreground/plan.json) | 0 仅静态检查。计划 2，前景待办，科研审查 `NOT_EVALUATED`。 |
| `review` 和 [实验](../synthetic-quality/synthetic-campaigns.json) | 0 仍需人工审查。76 项确值、1 项缺测和 1 项低于定量限。另指缺失计算文件时 2，计算项阻断。 |
| [逐循环 /1](../synthetic-cycles/batch.json) 与 [配对 /2](../synthetic-paired-water-service/paired-batch.json) | 预检、创建、整批和单例核验均为 0。/1 为 3、1.74、未知 kWh/FU，最后一例含 14 项未知量。向新版提交 /1 筛查退出 1。旧版无筛查，禁止调用。 |
| [无范围](../synthetic-paired-water-service/screen-base.json) | 0。PC 为 1.2 kWh / 1 m³，PPC 为 1 kWh / 0.8 m³。差值 PPC − PC 为 +1/20 kWh/m³。固定净量持平用电 0.96 kWh，固定用电持平净量 5/6 m³。无范围不判稳健。 |
| [矩形](../synthetic-paired-water-service/screen.json) | 0。差值从 −13/215 到 +7/65 kWh/m³，可反转。先核净量，固定净量后为 +1/40 至 +3/40。固定电量则仍跨零。 |
| [离散点](../synthetic-paired-water-service/screen-points.json) | 0。两点为 +11/195 和 +1/70 kWh/m³，不插值。 |

A13 固定样例按原规格与回包核对十进制数，拒绝被浮点舍入掩盖的改动。解析持平值与区间端点按手算分数转为报告数值后核对。持平证据要求差值为零且坐标满足持平方程。无范围时两项持平条件的域内标记均须留空。补测前后的区间、方向与所固定的量需一致。自定义高精度规格请直接使用 `screen-pair` 并保存原件。

For the fixed A13 fixtures the caller rejects decimal changes hidden by float conversion. It checks the reported roots and bounds against the rounded rational answers. A break-even witness requires zero difference and consistent coordinates. Without a domain both root membership flags must be null. Conditional directions must agree with the fixed quantity and interval. Use `screen-pair` directly for custom high-precision specifications.

For approximate comparisons the absolute tolerance is 1e−12, relative tolerance 1e−9. Direction uses an absolute tie tolerance of 1e−12 kWh/m³. Only conditional operating electricity per qualifying cubic metre is comparable. Preparation, physical feasibility, measured savings and environmental superiority remain unverified.

在源码包根目录运行 `python -B -m unittest discover -s tests -p test_independent_replay.py -v` 复验变体。测试用临时 ZIP 检查本树，不代替上述正式旧包回放。PPC 改为 0.96 kWh 持平，0.92 kWh 或 0.85 m³ 时分别为 −1/20 或 −2/85 kWh/m³。阈值、污染物或边界冲突仅报不可比。终点缺证、零服务或计量缺口只报诊断，保留已知原量。负净量、部分失败或输入字节变化不得放行。详细拒收和恢复见同一测试文件。
