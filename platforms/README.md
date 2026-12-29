# Platform and engine verification / 平台与引擎验证

Use the same Skill source and public synthetic cases across platforms. 各平台共用 Skill 源码与公开合成案例。 [Windows 指南](windows/README.md) · [macOS 指南](macos/README.md)

## v2.8.0 · 离线配对筛查 / Offline pair screening

[能力文件](../piezocatalysis-lca-modeling/assets/capabilities.json)声明八个默认离线操作使用 Python 3.11 或 3.12 和标准库。绘图测试需要单独的依赖。平台证据按提交记录，安装包不含网站、引擎和背景库。

The [CLI contract](../piezocatalysis-lca-modeling/assets/capabilities.json) targets Python 3.11 and 3.12 for offline calls. Plotting tests have extra dependencies. Scope each result to its commit and runtime.

[基线 CI](../docs/RELEASE_VALIDATION.md) 的结果仅适用于所列提交。Run all five jobs again on the final commit.

| 环境 / Environment | 已有证据或待验内容 / Evidence and limits |
| --- | --- |
| macOS 27.3 arm64 · CPython 3.11.15 | `5989427` 本地源码包 851 项通过。两个包从独立目录回放 A13 和旧版流程。Local replay covers files and processes, including recovery. |
| Windows、macOS · Python 3.11 | `14deefc` 各通过 849 项，跳过 2 项。Windows hosted CI and the Windows ARM64 embeddable interpreter are separate checks. |
| Linux · Python 3.11 / 3.12 | `14deefc` 各通过 841 项，跳过 10 项，含 8 项绘图测试。Each Linux run skipped eight optional plotting tests and two scanner checks. |
| 网站 / Website | `14deefc` 通过 293 项单测、59 项科研核对、5 项 Pages 检查及两组浏览器回归（170 和 510 项）。These checks cover the workbench in CI. Deployment is separate. |
| 引擎与外部调用 / Engines and callers | A13 无需 IPC。既有 openLCA 2.7.0 实测见下方原提交。No new engine, Brightway, SimaPro or live ActiLCA integration claim. |

[复验范围 / Validation](../docs/RELEASE_VALIDATION.md) · [解包与检查 / Package checks](../docs/source-archive.md) · [迁移和回退 / Migration and rollback](../docs/migration-notes.md)

## v2.7.0 · 核验与实际引擎 / Review and live engine

[功能提交 3df1211](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/commit/3df121163d13d2c134af573b61fc6e1d34ff7449) · [核心 CI / Core CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/51735302522) · [网站 CI / Website CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/51735302532)

| 维护分支 CI / Maintenance CI | Python | 通过 / Passed | 跳过 / Skipped | 新增核验 / Review |
|---|---|---:|---:|---:|
| Windows | 3.11 | 745 | 2 | 15/15 |
| macOS | 3.11 | 745 | 2 | 15/15 |
| Linux | 3.11 | 738 | 9 | 15/15 |
| Linux | 3.12 | 738 | 9 | 15/15 |

各作业缺少 Gitleaks，跳过两项构建检查。Linux 另跳过七项可选绘图检查。网站独立验证根路径 140 项、项目子路径 420 项。Each core job skipped two Gitleaks checks. Both Linux jobs also skipped seven optional plotting checks. The website ran 140 root-path and 420 project-path browser tests separately.

### openLCA 2.7.0 · 实际 IPC / Live IPC

| 环境 / Environment | Python | 实际计算 / Calculations | 就绪轮询 / Readiness polls | 释放确认 / Disposal ACKs |
|---|---|---:|---:|---:|
| macOS arm64 | 3.11.15 | 3 | 3 | 3 |
| Windows 11 ARM64 VM · amd64 JVM | 3.13.17 | 3 | 14 | 3 |
| Native Linux x86_64 | 3.11.2 | 3 | 3 | 3 |

在同一合成库副本上分别运行初始、映射和恢复计算。9 个独立 ID 均返回 35 kg 清单和绝对影响 56。每次 34 项贡献，合计 306 项，逐项最大绝对差为 0。释放后立即和会话末尾共 18 次回查均查无结果。Windows 首次计算在第 11 次查询时仍在调度，第 12 次查询时就绪（2743 ms）。另外两次计算各查询一次。

Initial, mapping and recovery runs used copies of the same synthetic database. Nine distinct results each gave 35 kg and 56 synthetic impact units. All 306 process contributions matched exactly. All 18 immediate and end-of-session checks found the disposed IDs absent. Windows needed 12 polls for the first result (ready at 2743 ms) and one for each subsequent result.

每端复用三个结果作 15 份只读报告对照，含 6 组客户端回包变体及 6 次恢复。撤销后报告与原对照相同。实验数据与计算证据须分别核对。Each platform reused three results for 15 report checks, including six client-side response variants and six exact recoveries. This did not add calculations or modify the source database.

另在每个平台用保存结果副本验证 3 个贡献反例和 3 种无效单位，再用类别回包副本验证单位冲突。每次还原后都复现原报告。Each platform also checked six modified result copies and one altered category response. Restoring the original inputs reproduced the clean report in all seven cases.

Windows 与 Linux 的验收驱动使用本机只读服务，常规用户仍须启动 IPC 并指定端口。macOS 使用已核验的独立运行时。Windows/Linux live checks used test-launched local servers. For ordinary use, start IPC and specify its port. Guarded automatic startup remains limited to verified macOS installations. No GUI equivalence or native Windows ARM64 JVM claim is made.

## v2.6.0 · 平台范围 / Platform scope

**定稿候选 / Release candidate**　[6c6f49a](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/commit/6c6f49a66660dda5ff23a4c55910d50995390734) 已通过[跨平台](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/50320067287)和[网站](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/50320067393)检查。同提交复验下述 openLCA 2.7.0 合成压力条件。macOS ARM64、Windows 11 ARM64 虚拟机及原生 Linux x86_64 的原生未就绪跨度依次为 31.721、31.689、31.687 秒，分别轮询 155、144、158 次。Each platform reproduced one late result and confirmed a second disposal. All nine recovery inventories and eighteen absolute impact scores matched the controls exactly. This independent batch used the same synthetic workload and process-specific JVM settings described below. The release keeps the tested calculation code unchanged.

**RC1 自动测试 / RC1 CI**　下表为 RC1 维护分支 `afe0636b7733bfdc5b721d952f70eb38ce7b865b` 的五项作业。These five jobs verified RC1. Verify any subsequent build against its own commit.

| 环境 / Environment | 通过 / Passed per job | 跳过 / Skipped per job |
|---|---|---|
| Windows, macOS · Python 3.11 | 各 675 | 各 2 (Gitleaks) |
| Ubuntu · Python 3.11, 3.12 | 各 668 | 各 9 (2 Gitleaks, 7 matplotlib) |
| [Website](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/50306404763) | 5 Pages, 179 unit, 59 parity, 126 root + 378 project-path browser checks | — |

[四项核心作业 / Core jobs](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/50306400169) 均运行三项迟到结果回归。All four ran the three late-result tests against a loopback server. For macOS ZIP extraction use [Python or ditto](../docs/source-archive.md) and check the manifest before testing. macOS 系统 unzip 存在中文文件名兼容风险，建议用 Python 或 ditto 并逐项核验。

**早期压力试验 / Earlier live engine runs**　`2d4cb3d8d04cdb9a80673e7773ac5c645cb6fbd5` 的 Skill 和测试与 RC1 一致。三端使用 openLCA 2.7.0 的独立双类别合成压力库，仅压力进程对表达式包启用 JVM 解释执行。The Skill and tests match RC1. The stress runs used a separate synthetic database and interpreted expression evaluation, without injected network delay. The stress database is outside the source ZIP.

| 平台 / Platform | 同一 ID 持续未就绪 / Observed pending span (s) | 状态轮询 / Polls |
|---|---:|---:|
| macOS arm64 | 31.669 | 155 |
| Windows 11 ARM64 VM, x64 engine | 31.602 | 146 |
| Native Linux x86_64 | 31.707 | 158 |

每端约 2 秒超时后耗尽 30 秒清理期限，保留原始错误。首次释放后查无记录的 ID 又就绪，同客户端在恢复计算后核对 ID 和状态，二次释放。至末次观察仍查不到。共 24 个不同 ID，27 次确认，含 3 次补释放。Each original ID reappeared after early disposal. All three were released again and remained absent through final observation. Later completion on the same client and port is required. Each recheck considers up to eight pending IDs within one shared one-second request budget. 每轮复查最多八个待处理 ID，共用一秒请求预算。Exit, sustained disconnection or no further calculation leaves cleanup unconfirmed. 进程退出、持续断线或无后续计算时不能保证最终释放。

种子 37，每 1 kg 合成服务的恢复清单输出分别为 35、17.5、70 kg（样本 1、2、4）。类别 A、B 的因子各为 1.6、0.4。Absolute scores (A-unit, B-unit) were (56, 14), (28, 7) and (112, 28). All nine inventories and eighteen scores matched exactly. Sample 3 lacked an input and had no result ID. 样本 3 缺测，未填零。该记录仅覆盖合成压力条件，不能外推至任意用户数据库。

下列历史记录保留各自版本与测试条件。Historical evidence below remains tied to its stated revisions.

## v2.1.2 · Automated checks / 自动测试

All four jobs below passed on the same main-branch commit, `e85c2a5390f514ba4394e31075d1fb2386cd7947`. Each exercised repeated cleanup disconnects and expiry of the cleanup deadline. / 下列四项 CI 均检出同一主分支提交并通过，均执行清理查询连续断线和清理期限耗尽的回归。[主分支 CI / Main-branch CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/47046209899)

| Runner | Python | Checks / 检查范围 | Passed / 通过 | Skipped / 跳过 |
| --- | --- | --- | ---: | ---: |
| Windows | 3.11 | Unit, synthetic and plotting tests / 单元、合成和绘图测试 | 500 | 2 |
| macOS | 3.11 | Unit, synthetic and plotting tests / 单元、合成和绘图测试 | 500 | 2 |
| Linux (Ubuntu) | 3.11 | Standard-library unit and synthetic tests / 标准库单元及合成测试 | 493 | 9 |
| Linux (Ubuntu) | 3.12 | Standard-library unit and synthetic tests / 标准库单元及合成测试 | 493 | 9 |

Each job skipped two Gitleaks-dependent tests. Each Linux job also skipped seven optional plotting tests. / 各作业跳过两项依赖 Gitleaks 的测试，两项 Linux 作业各另跳过七项可选绘图测试。

Run `python -m unittest discover -s tests -v` from the repository root. The jobs above exercise the listed unit and synthetic tests. The following section records separate runs against the installed engine. / 从仓库根目录运行该命令。上表记录单元与合成测试，实际引擎联调见下一节。

## v2.1.2 · Engine evidence / 实际引擎验证

For the same commit, all three environments below ran openLCA 2.7.0 on the same synthetic database and the same 120 foreground samples (seed 37). Each normal batch had 71 valid and 49 invalid samples. The invalid rows kept their reasons. The 142 absolute LCIA values and 639 inventory values matched across platforms.

同一提交在下列三个环境使用 openLCA 2.7.0、同一合成库及种子 37 的 120 个前景样本。各正常批均有 71 个有效样本和 49 个无效样本，无效原因保留，142 项绝对 LCIA 与 639 项清单值跨平台逐项一致。

Both controlled loopback faults, two consecutive status disconnects and a cleanup deadline expiry, preserved later calculations and matched the recovered result to the normal batch. The engine acknowledged disposal in each case. All six original timeout IDs remained absent at the four recorded checkpoints, including after recovery. All 24 model snapshots matched.

两种受控回环故障分别为连续两次状态查询断线和清理期限耗尽。后续样本及恢复结果与正常批逐项一致，实际引擎均确认释放。六个原超时 ID 在包括恢复后在内的四个观测时点均查不到，24 份模型快照一致。

| Engine and platform / 引擎与平台 | Evidence and scope / 证据与范围 |
| --- | --- |
| openLCA 2.7.0 · macOS arm64 | The tested build used x86_64 Java. / 实测构建使用 x86_64 Java。[openLCA workflow / 工作流](../piezocatalysis-lca-modeling/references/openlca-workflow.md) |
| openLCA 2.7.0 x64 · Windows 11 ARM64 VM | The x64 build ran inside a Windows ARM64 UTM guest. / x64 发行包在 Windows ARM64 UTM 来宾中运行。[Manual IPC guide / 手动 IPC 指南](windows/README.md#手动-ipc-真机验收) |
| openLCA 2.7.0 x64 · native Debian 12 x86_64 | The batch ran on a physical host. The earlier v2.0.0-rc.3 default JVM startup check passed six of six starts there. / 在原生主机实跑。此前 v2.0.0-rc.3 在该主机的默认 JVM 冷启动 6/6 通过。 |
| Brightway | Validated as a standalone one-process synthetic example in an isolated project. / 已在隔离项目中验证独立的单过程合成算例。 [Example and versions / 算例与版本](../piezocatalysis-lca-modeling/assets/examples/synthetic-brightway/README.md) |
| SimaPro | Manual import and Excel guidance. COM automation and LCIA equivalence require separate authorized verification. / 提供手动导入与 Excel 指引。COM 自动化及 LCIA 等价性需单独授权验收。 [Manual guide / 手动接入](../piezocatalysis-lca-modeling/references/simapro-workflow.md) |

The [backend capability contract](../piezocatalysis-lca-modeling/references/backend-contract.md) lists inputs, outputs and verification boundaries by entry point. / [后端能力说明](../piezocatalysis-lca-modeling/references/backend-contract.md)列出各入口的输入、输出与验证边界。

### Known QEMU startup limitation / QEMU 默认启动限制

In the v2.0.0-rc.3 check on Apple Silicon with QEMU 11.1.3 TCG and an Ubuntu 24.04.5 x86_64 guest, four of six default JVM starts succeeded. Two stopped with `SIGILL` before IPC was available. An earlier run recorded a separate `SIGSEGV`. A diagnostic batch with `-Xint` passed six of six starts. This emulated setup failed the default startup check. The cause remains undetermined.

v2.0.0-rc.3 在 Apple Silicon 上通过 QEMU 11.1.3 TCG 运行 Ubuntu 24.04.5 x86_64 时，默认配置 6 次启动通过 4 次，2 次在 IPC 就绪前报 `SIGILL`。更早一批另有一次 `SIGSEGV`。仅加 `-Xint` 的诊断对照 6 次全部通过。该模拟环境未通过默认启动验收，故障原因尚未确定。

## Linux

从仓库根目录执行。以下命令复现 Linux 的标准库测试配置。

```sh
python3.11 -m venv .venv
PYTHONUTF8=1 MPLBACKEND=Agg .venv/bin/python -m unittest discover -s tests -v
```

试验 Python 3.12 时，用 `python3.12` 建立独立环境。若需本地验证渲染，先在虚拟环境安装[绘图依赖](../piezocatalysis-lca-modeling/assets/examples/synthetic-plotting/requirements.txt)，再运行同一条测试命令。

## 仓库布局

| 目录 | 放什么 |
| --- | --- |
| `piezocatalysis-lca-modeling/` | 可单独安装的 Skill。包含证据、清单、映射、计算接口、图表、交付代码、模板和示例。 |
| `platforms/` | 操作系统的开发和软件接入说明。 |
| `tests/` | 共用的测试和合成样例。 |
| `docs/` | 版本说明、迁移、科研验收及回滚记录。 |
| `.github/workflows/` | 跨平台测试配置。 |

功能单位、单位换算、科研规则和输出格式的改动放在 Skill 的共有代码中。系统路径、软件安装或进程管理从对应平台入口着手。按开发计划开短期分支，合并前核对适用平台的实际 CI。提交仓库的验证输入采用合成数据。Git 保留证据表和 JSON 的原始字节，使各平台读到相同的文件哈希。
