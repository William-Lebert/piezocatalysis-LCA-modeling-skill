# Platform and engine verification / 平台与引擎验证

Use the same Skill source and public synthetic cases across platforms. 各平台共用 Skill 源码与公开合成案例。 [Windows 指南](windows/README.md) · [macOS 指南](macos/README.md)

## Automated checks / 自动测试

| Runner | Python | Checks / 检查范围 |
| --- | --- | --- |
| Windows | 3.11 | Unit and synthetic tests with optional plotting / 单元、合成和绘图交付测试 |
| macOS | 3.11 | Unit and synthetic tests with optional plotting / 单元、合成和绘图交付测试 |
| Linux (Ubuntu) | 3.11, 3.12 | Standard-library unit and synthetic tests / 标准库单元及合成测试 |

All four jobs passed on the archived v1.9.0 commit `6b6cf89`. For M3, the T-2002 candidate was tested locally on macOS arm64 with Python 3.11 and 3.12. Remote CI for the M3 candidate is currently `NOT_RUN`. [v1.9.0 CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/46453714795) · [Development status / 开发状态](../docs/development/DEVELOPMENT_STATUS.md)

正式 v1.9.0 提交 `6b6cf89` 的四项 CI 均通过。M3 的 T-2002 候选在本机 macOS arm64 上用 Python 3.11 和 3.12 运行。M3 候选远端 CI 当前为 `NOT_RUN`。

Run `python -m unittest discover -s tests -v` from the repository root. Missing matplotlib or unavailable symlink creation causes the corresponding tests to report a skip. Actual engine and database checks use separate integration commands. / 从仓库根目录运行该命令。缺少 matplotlib 或系统限制创建链接时，相应用例会标记跳过。实际引擎和数据库用单独入口验收。

## Engine evidence / 实际引擎验证

| Engine and platform / 引擎与平台 | Evidence and scope / 证据与范围 |
| --- | --- |
| openLCA 2.7.0 · macOS arm64 | T-2002 compared the direct local IPC and optional backend contract on the same synthetic system using the verified guarded runtime. The evidence covers absolute LCIA, native totals, snapshots and timeout cleanup. / T-2002 已用受控运行环境核对同一合成系统的直接 IPC 和后端契约，涵盖绝对 LCIA、原生总流、快照和超时释放。 [openLCA workflow / 工作流](../piezocatalysis-lca-modeling/references/openlca-workflow.md) |
| openLCA 2.7.0 · Windows 11 ARM64 | The v1.8.0 archive covers a synthetic database through manually started IPC in a VM. M3 candidate validation of this path and the optional backend contract is pending. / v1.8.0 曾在虚拟机手动启动 IPC 验证合成库，M3 候选的该路径与可选后端契约待验。 [Historical evidence / 历史记录](../docs/RELEASE_v1.8.0_zh.md) · [Manual IPC / 手动 IPC](windows/README.md#手动-ipc-真机验收) |
| openLCA · Linux | Actual engine and IPC verification for M3 is pending. / M3 的实际引擎和 IPC 待验。 |
| Brightway | Validated as a standalone one-process synthetic example in an isolated project. / 已在隔离项目中验证独立的单过程合成算例。 [Example and versions / 算例与版本](../piezocatalysis-lca-modeling/assets/examples/synthetic-brightway/README.md) |
| SimaPro | Manual import and Excel guidance. COM automation and LCIA equivalence require separate authorized verification. / 提供手动导入与 Excel 指引。COM 自动化及 LCIA 等价性需单独授权验收。 [Manual guide / 手动接入](../piezocatalysis-lca-modeling/references/simapro-workflow.md) |

The [backend capability contract](../piezocatalysis-lca-modeling/references/backend-contract.md) lists inputs, outputs and verification boundaries by entry point. / [后端能力说明](../piezocatalysis-lca-modeling/references/backend-contract.md)列出各入口的输入、输出与验证边界。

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
