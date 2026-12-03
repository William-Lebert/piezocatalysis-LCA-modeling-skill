# Platform and engine verification / 平台与引擎验证

Use the same Skill source and public synthetic cases across platforms. 各平台共用 Skill 源码与公开合成案例。 [Windows 指南](windows/README.md) · [macOS 指南](macos/README.md)

## Automated checks / 自动测试

All four jobs below passed on the same main-branch commit, `e85c2a5390f514ba4394e31075d1fb2386cd7947`. Each exercised repeated cleanup disconnects and expiry of the cleanup deadline. / 下列四项 CI 均检出同一主分支提交并通过，均执行清理查询连续断线和清理期限耗尽的回归。[主分支 CI / Main-branch CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/47046209899)

| Runner | Python | Checks / 检查范围 | Passed / 通过 | Skipped / 跳过 |
| --- | --- | --- | ---: | ---: |
| Windows | 3.11 | Unit, synthetic and plotting tests / 单元、合成和绘图测试 | 500 | 2 |
| macOS | 3.11 | Unit, synthetic and plotting tests / 单元、合成和绘图测试 | 500 | 2 |
| Linux (Ubuntu) | 3.11 | Standard-library unit and synthetic tests / 标准库单元及合成测试 | 493 | 9 |
| Linux (Ubuntu) | 3.12 | Standard-library unit and synthetic tests / 标准库单元及合成测试 | 493 | 9 |

Each job skipped two Gitleaks-dependent tests. Each Linux job also skipped seven optional plotting tests. / 各作业跳过两项依赖 Gitleaks 的测试，两项 Linux 作业各另跳过七项可选绘图测试。

Run `python -m unittest discover -s tests -v` from the repository root. The jobs above exercise the listed unit and synthetic tests. The following section records separate runs against the installed engine. / 从仓库根目录运行该命令。上表记录单元与合成测试，实际引擎联调见下一节。

## Engine evidence / 实际引擎验证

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
