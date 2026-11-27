# 平台开发与测试

各平台使用同一套 Skill 源码和合成案例。[Windows 开发与手动 IPC](windows/README.md) · [macOS 开发与受控 IPC](macos/README.md)

## GitHub Actions 覆盖

| Runner | Python | 配置的测试 |
| --- | --- | --- |
| Windows | 3.11 | 单元及合成测试，安装 matplotlib 后包含绘图和图表交付 |
| macOS | 3.11 | 单元及合成测试，安装 matplotlib 后包含绘图和图表交付 |
| Linux（Ubuntu） | 3.11、3.12 | 在干净虚拟环境中运行标准库单元及合成测试，3.12 为试验配置 |

测试入口为 `python -m unittest discover -s tests -v`。依赖 matplotlib 的测试在未安装时由现有测试标记跳过，日志显示原因。平台若禁止创建文件符号链接，相应用例也会给出跳过原因。具体提交的执行结果见[开发状态](../docs/development/DEVELOPMENT_STATUS.md)。

Brightway 有独立的[合成示例和依赖环境](../piezocatalysis-lca-modeling/assets/examples/synthetic-brightway/README.md)。真实 openLCA IPC 使用单独的 `tests/integration_*.py` 入口，需要相应平台的安装和授权数据库。SimaPro 的接入条件见[双语手册](../USER_MANUAL_BILINGUAL.md#7-simapro-quick-start--simapro-快速开始)。这些联调在默认 CI 之外运行。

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
