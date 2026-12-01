# Platform and engine verification / 平台与引擎验证

Use the same Skill source and public synthetic cases across platforms. 各平台共用 Skill 源码与公开合成案例。 [Windows 指南](windows/README.md) · [macOS 指南](macos/README.md)

## Automated checks / 自动测试

| Runner | Python | Checks / 检查范围 |
| --- | --- | --- |
| Windows | 3.11 | Unit and synthetic tests with optional plotting / 单元、合成和绘图交付测试 |
| macOS | 3.11 | Unit and synthetic tests with optional plotting / 单元、合成和绘图交付测试 |
| Linux (Ubuntu) | 3.11, 3.12 | Standard-library unit and synthetic tests / 标准库单元及合成测试 |

All four CI jobs passed on the frozen v2.0.0-rc.3 commit `6815e4fab4264ec9cd5f72bfeaeabc57707842b7`. Windows and macOS each recorded 491 passes and two Gitleaks-related skips. The two Ubuntu jobs each recorded 484 passes and nine skips, including seven optional plotting tests. The source archive was scanned with Gitleaks locally. [rc.3 CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/46558166218)

v2.0.0-rc.3 冻结提交的四项 CI 均通过。Windows 和 macOS 各通过 491 项，跳过 2 项 Gitleaks 相关测试。Ubuntu 两个作业各通过 484 项，共有 9 项跳过，含 7 项可选绘图测试。源码包在本机通过 Gitleaks 扫描。

Run `python -m unittest discover -s tests -v` from the repository root. The jobs above exercise the listed unit and synthetic tests. The following section records separate runs against the installed engine. / 从仓库根目录运行该命令。上表记录单元与合成测试，实际引擎联调见下一节。

## Engine evidence / 实际引擎验证

| Engine and platform / 引擎与平台 | Evidence and scope / 证据与范围 |
| --- | --- |
| openLCA 2.7.0 · macOS arm64 | T-2002 verified direct IPC and the optional backend contract, including absolute LCIA, inventory totals, snapshots and timeout cleanup. rc.3 uses the same calculation and IPC implementation. / T-2002 已在 macOS 核对直接 IPC 和后端契约，覆盖绝对 LCIA、总清单流、快照和超时释放。rc.3 延用同一计算和 IPC 实现。 [openLCA workflow / 工作流](../piezocatalysis-lca-modeling/references/openlca-workflow.md) |
| openLCA 2.7.0 x64 · Windows 11 ARM64 VM | rc.3 passed three rounds of actual read-only IPC with the synthetic database through the manual IPC path. Absolute LCIA, snapshots and timeout recovery matched the reference. / rc.3 在 Windows 11 ARM64 虚拟机运行 x64 发行包，用合成库完成 3 轮实际只读 IPC，绝对 LCIA、快照和超时恢复与基准一致。 [Manual IPC / 手动 IPC](windows/README.md#手动-ipc-真机验收) |
| openLCA 2.7.0 x64 · native Debian 12 x86_64 | On one physical host, the default JVM passed six of six fresh starts. Absolute LCIA and snapshots matched in all 18 synthetic IPC rounds. All 18 timed-out result IDs remained absent after recovery and in 54 follow-up queries. / 一台原生 Debian 12 x86_64 主机上，默认 JVM 的 6 次新目录冷启动全部通过，18 轮合成 IPC 的绝对 LCIA 与快照一致。恢复后 18 个原超时 ID 均查不到，54 次追加查询结果一致。 |
| Brightway | Validated as a standalone one-process synthetic example in an isolated project. / 已在隔离项目中验证独立的单过程合成算例。 [Example and versions / 算例与版本](../piezocatalysis-lca-modeling/assets/examples/synthetic-brightway/README.md) |
| SimaPro | Manual import and Excel guidance. COM automation and LCIA equivalence require separate authorized verification. / 提供手动导入与 Excel 指引。COM 自动化及 LCIA 等价性需单独授权验收。 [Manual guide / 手动接入](../piezocatalysis-lca-modeling/references/simapro-workflow.md) |

The [backend capability contract](../piezocatalysis-lca-modeling/references/backend-contract.md) lists inputs, outputs and verification boundaries by entry point. / [后端能力说明](../piezocatalysis-lca-modeling/references/backend-contract.md)列出各入口的输入、输出与验证边界。

### Known QEMU startup limitation / QEMU 默认启动限制

On Apple Silicon with QEMU 11.1.3 TCG and an Ubuntu 24.04.5 x86_64 guest, four of six default JVM starts succeeded. Two stopped with `SIGILL` before IPC was available. An earlier run recorded a separate `SIGSEGV`. A diagnostic batch with `-Xint` passed six of six starts. This emulated setup failed the default startup check. The cause remains undetermined.

Apple Silicon 上通过 QEMU 11.1.3 TCG 运行 Ubuntu 24.04.5 x86_64 时，默认配置 6 次启动通过 4 次，2 次在 IPC 就绪前报 `SIGILL`。更早一批另有一次 `SIGSEGV`。仅加 `-Xint` 的诊断对照 6 次全部通过。该模拟环境未通过默认启动验收，故障原因尚未确定。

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
