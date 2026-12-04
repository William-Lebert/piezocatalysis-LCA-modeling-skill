# 开发状态

[路线图与完整执行计划](ROADMAP.md)


## 当前状态

| 范围 | 状态与依据 |
| --- | --- |
| 仓库维护基线 | `e85c2a5` 的四项主分支 CI 和三平台 openLCA 2.7.0 实测已复核。批量 IPC 连续断线及清理期限耗尽均有故障、释放与恢复证据。[平台范围](../../platforms/README.md) · [补丁更新记录](../../CHANGELOG.md) |
| 正式归档 v2.2.0 | 归档范围为科研软件、双语文档和已验证的合成案例。 [版本 DOI](https://doi.org/10.5281/zenodo.24811947) · [发布验收](../RELEASE_VALIDATION.md) |
| 历史兼容与回退 | T-2002 已复跑 v1.8.0、v1.9.0、v2.0.0 的旧 CLI。合成交付重组、Unicode 路径迁移和旧版回退通过。[迁移说明](../migration-notes.md) |
| 公开合成案例 | T-903、T-904 已验收。T-905 已交付三模式合成前景和复现材料，第三方独立复验仍为 **NOT_EVALUATED**，待原始输出及签审。 |
| 真实案例 | T-902 **PARTIAL**。冻结模型软件复现已留证，待同批原始计量、处置边界、领域研究者签审及独立 LCA 审查。BiOCl 缺测继续作有出处的确定性情景。 |

## v2.2.0 · T-904 多案例前景与科研交付

以维护分支和主分支四项 CI 均通过的 `7e8b644` 为基线。新增 `piezolca.py batch`，从带原始输入摘要的清单运行现有逐循环前景、清单交接和科研交付验证。失败按例记录，继续运行其余案例。删失和缺测保留，按已声明的功能单位及系统边界报告可比性。五材料历史输入仅在本机用于回归，源码包示例为合成输入。功能冻结提交 `aaab3c9` 的四项 CI 通过，正式归档提交在其基础上更新引用、正式验收说明及相应元数据测试。

## v2.1.9 · T-803 审查导出的密度换算校验

以维护分支和主分支四项 CI 均通过的 `209673b` 为基线。候选审查导出和科研交付重放沿用候选筛选与清单交接的换算校验。密度换算溢出或下溢时，在写出前报告活动 ID 和原因。有效换算、证据字段和原始输入摘要沿用原规则。`7e8b644` 已通过维护分支和主分支的四项 GitHub CI。

## v2.1.8 · T-803 候选决策 CSV 核对

以维护分支和主分支四项 CI 均通过的 `c3aa2dd` 为基线。候选审查导出和科研交付重放共用决策 CSV 读取规则。行内多格、缺格或引号未闭合时，在写出前报告行号并拒绝。合法的 UTF-8 BOM、列重排和多行文本沿用原有格式，记录继续使用原始字节摘要。`209673b` 已通过维护分支和主分支的四项 GitHub CI。

## v2.1.7 · T-803 映射分类追溯

以维护分支和主分支四项 CI 均通过的 `1c1edf5` 为基线。同时附候选审查和模型计划的科研交付，核对所选映射为精确、代理或构建中的哪一类。计划采用与重放审查不同的分类时，报告活动 ID 并拒绝组包。分类一致的代理映射沿用原待审提示；独立预检状态按既有流程登记。`c3aa2dd` 已通过维护分支和主分支的四项 GitHub CI。

## v2.1.6 · T-803 背景库审查追溯

以已通过维护分支和主分支四项 CI 的 `9062a77` 为基线。科研交付重放候选审查时核对决策记录的背景库声明，同时核对所选过程在模型计划中使用的数据库名称、版本和系统模型。声明一致时继续组包，分歧时报告相应记录字段或活动 ID。历史已生成交付包继续按原摘要校验。`1c1edf5` 已通过维护分支和主分支四项 GitHub CI。

## v2.1.5 · T-803 密度换算审查追溯

以已通过维护分支和主分支四项 CI 的 `c8d7da3` 为基线。科研交付同时提供候选决策和模型计划时，核对计划采用的换算方式、因子及密度出处与审查记录一致。合法同量纲历史映射及相同数值的不同写法均可交付。发现不一致时，按活动 ID 返回差异，避免生成错误交付包。`9062a77` 已通过维护分支和主分支的四项 GitHub CI。

## v2.1.4 · T-803 密度换算核对

以已完成维护分支和主分支 CI 的 `9802153` 为基线。候选发现与清单交接共用所声明换算的核对逻辑。合法体积到质量换算可列出待审候选。来源空白、占位符、证据分类无效或换算因子矛盾时，该条映射依据不足，保留前景量与待审状态。现有公式、CLI 及正式引用沿用。`c8d7da3` 已通过维护分支和主分支的四项 GitHub CI。

## v2.1.3 · T-803 清单 CSV 校验

以已发布到主分支的 `302f01f`（v2.1.2 维护基线）为起点。清单备注的引号未闭合时，旧校验器与缩放入口均可能接受内容，并将后续清单记录误读为备注。清单校验和用于缩放、映射及清单交接的共用 CSV 读取启用严格解析。合法的多行备注及历史手算量由回归核对。`9802153` 已通过维护分支和主分支的四项 GitHub CI。正式引用仍为 v2.1.0。

## v2.1.0 环境目标筛查

以 v2.0.4 的 `2deb56d` 为基线。T-1105 的可选 LCIA 目标筛查已实现并本地验收，复用工程情景的绝对 LCIA、单位、来源和结果 ID。原规格与 Pareto 视图继续适用。T-905 的公开三模式说明补齐复验记录字段，独立第三方复验以审查者实际运行的证据为准。

BiOCl 缺测继续采用确定性情景，T-902 的真实案例审查以原件和签审为准。

## Phase 0 · 2026-11-27 · DONE

以干净的正式检出 `main` 建立基线。本地 `HEAD`、远端 `main` 和 `v1.8.0` 标签均为 `42b58c52b486ae2dff3a34e67c7d32f254b38170`。Git 状态和差异为空，现有标签截至 v1.8.0。开发使用本地分支 `codex/t-801-release-evidence`。旧外层检出的未跟踪内容保留在原处。

| 范围 | 基线 |
| --- | --- |
| 源码 | 250 个跟踪文件，核心 Skill、Agent 配置、37 个 Python 工具、方法参考、模板与合成案例。现有功能包括证据分类和追溯、逐循环、H₂O₂、处理服务、背景映射和 LCIA coverage、情景绑定和复算、交付与重组、显式阶段依赖及合成不确定性示例。 |
| 平台 | macOS 27.2.1（26B131），arm64。仓库 CI 定义为 Windows/macOS、Python 3.11。 |
| Python | 系统 Python 3.9.6，实测用隔离 CPython 3.11.15 和既有绘图依赖 matplotlib 3.9.4。 |
| openLCA | 已安装 2.7.0。基线检查未发现运行进程或 IPC 监听。本轮未启动服务或数据库。 |
| 可选联调 | 实测虚拟环境未安装 Brightway 或 openLCA Python 扩展。Brightway 与 SimaPro 未执行。 |

| 基线命令（仓库根目录） | 状态 | 退出码 | 数量 |
| --- | --- | --- | --- |
| `python -m unittest discover -s tests -p test_zenodo_metadata.py` | PASS | 0 | 1 |
| `python -m unittest discover -s tests -p test_model_spec.py` | PASS | 0 | 8 |
| `python -m unittest discover -s tests -p test_workflow_state.py` | PASS | 0 | 4 |
| `python -m unittest discover -s tests` | PASS | 0 | 339，0 失败、0 跳过 |
| openLCA 集成和跨平台 CI | NOT_RUN | — | 仅核对现状。本轮不触及 IPC 与 CI。 |

全量测试有 matplotlib/pyparsing 的既有弃用提示。v1.8.0 的 [双平台 CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/45955893016)与[复算记录](../RELEASE_v1.8.0_zh.md)属于历史结果。

## T-801 · 版本与发布证据一致性

状态 **DONE**。本地开发仅涉及文档、现有发布元数据测试和开发状态。公开 CLI、Schema、旧数据、科研公式、LCIA 路径与软件适配均沿用 v1.8.0。

审查确认归档版本、日期、DOI、许可和人员角色一致。现有测试只核对 Zenodo 角色和两个禁用字段，未覆盖归档引用之间的语义一致性。历史验证报告缺少醒目标识，v1.8.0 的回滚说明仍把 v1.7.0 称为最近一次正式归档。

| 待核字段 | 权威来源与仓库位置 |
| --- | --- |
| 已归档版本、日期 | GitHub 标签与 Zenodo 公开记录。CITATION.cff 保存版本和日期，CHANGELOG 保存历史版本与日期。 |
| 版本 DOI、概念 DOI | Zenodo 版本记录和其父记录。CITATION.cff 与 README 的软件引用使用版本 DOI，README 的归档列表和徽章使用概念 DOI。 |
| 标题、类型、许可 | Zenodo 公开记录。CITATION.cff 与 .zenodo.json 的标题和软件类型对应，MIT 写法可按语义比较。 |
| 唯一作者、ORCID、角色 | Zenodo 公开记录与 .zenodo.json。CITATION.cff 列入 Pu, Xiaoyu（ORCID 0009-0002-3687-7560），Zenodo 标注 Project leader。Gu, Jing 在 Zenodo 列为 Related person。 |
| 当前开发 | Git 分支、提交和本页。未归档的改动列在 CHANGELOG 的 Unreleased 条目。 |

读时复核的正式版本为 **v1.8.0 · 2026-11-27**，版本 DOI `10.5281/zenodo.24579934`，概念 DOI `10.5281/zenodo.23813629`。GitHub 发布和 Zenodo 归档保留原快照。[GitHub v1.8.0](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/releases/tag/v1.8.0) · [Zenodo v1.8.0](https://doi.org/10.5281/zenodo.24579934)

README 明确引用正式归档，开发变动进入 CHANGELOG 的 Unreleased。历史报告只修改标题和导读，保留原报告正文和数值。v1.8.0 回滚说明明确 v1.7.0 为上一正式归档。扩展既有元数据测试覆盖标题、软件类型、MIT、作者与 ORCID、角色、版本、日期和两种 DOI，并验证较新 CHANGELOG 条目可与正式引用并存。

### 本轮验证 · 2026-11-27

环境为同一台 macOS arm64，隔离 CPython 3.11.15 和 3.9.6，使用既有绘图依赖 matplotlib 3.9.4。下列命令从仓库根目录执行。

| 命令或证据 | 状态 | 退出码 | 结果 |
| --- | --- | --- | --- |
| `python -m unittest discover -s tests -p test_zenodo_metadata.py` | PASS | 0 | 两个 Python 环境各 7 项。修复 README 前的新测试退出 1，报告 4 个预期的引用区块相关失败。原基线 1 项通过。 |
| `python -m unittest discover -s tests` | PASS | 0 | 两个 Python 环境各 345 项，0 失败、0 跳过。Matplotlib/pyparsing 仍有既有弃用提示。 |
| `git diff --check` 与 `git diff --cached --check` | PASS | 0 | 工作树和拟提交改动的空白检查通过。 |
| `git diff --exit-code v1.8.0 -- .zenodo.json CITATION.cff LICENSE NOTICE.md piezocatalysis-lca-modeling platforms .github` | PASS | 0 | 引用元数据、许可、科研源码、平台及 CI 配置与 v1.8.0 相同。历史报告正文另经字节比较保持原样。 |
| v1.8.0 Zenodo 公开 API、DataCite 注册和远端 Git 标签 | PASS | 0 | 版本、发布日期、具体版本及概念 DOI、角色、许可与正式标签一致。本项为只读核对历史发布。 |
| 新候选的其他操作系统 CI、openLCA 实际复算、Brightway 和 SimaPro | NOT_RUN | — | 本轮为本地元数据与文档任务。 |
| 授权真实实验及独立科学审查 | NOT_EVALUATED | — | 无供本轮验证的新研究数据。 |

离线元数据测试按本仓库使用的单行 CFF 字段和作者列表检查，并用核验过的正式归档值阻止错误 DOI 自洽。未来正式归档经人工核对后，同步更新测试基准和正式引用。基线及验收日志存于本地诊断目录 `20261127_Phase0_T-801`，主要日志为 `baseline-unittest.log`、`t801-metadata-311.log`、`t801-metadata-39.log`、`t801-unittest-311.log` 和 `t801-unittest-39.log`。

版本建议为 **v1.8.1 PATCH**，理由是文档和测试维护，兼容现有接口。当前开发条目为 Unreleased，发布状态为 **NOT_PUBLISHED**，最近正式归档仍为 v1.8.0。

T-801 完成后转入 T-802，见下节。T-1105 默认 DEFERRED。T-902 需完成 T-901 并获得授权真实资料。

## T-802 · 跨平台 CI 与环境声明

状态 **DONE（本地实现与复核）**。GitHub runner 验收待授权后执行。2026-11-27 从干净的本地 T-801 提交 `cd7eb73f3d7f3d2f6d838ba10461165c383e4ba7` 建立本轮基线，远端 `main` 和 `v1.8.0` 均为 `42b58c5`。共 254 个跟踪文件，科研源码沿用 v1.8.0。开发分支为 `codex/t-802-platform-ci`。

- 基线为 macOS 27.2.1（26B131）arm64、CPython 3.11.15、matplotlib 3.9.4。`python -m unittest discover -s tests` 通过 345 项，退出码 0，0 跳过。已安装 openLCA 2.7.0，未发现该进程或本机 IPC 监听。
- 改动范围为现有 GitHub Actions 矩阵、平台与安装说明、CHANGELOG 和本页。预期对 CLI、Schema、旧产物、科研模型和计算结果无影响。
- 保留 Windows/macOS 的 Python 3.11 渲染覆盖和检查名称。新增 Linux 标准库测试并评估 Python 3.12。风险是把本地 Python 3.12 试验、工作流静态校验或合成案例误当成真实平台 CI 和引擎联调。

### 本轮验证 · 2026-11-27

| 环境与命令 | 状态 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 本机 CPython 3.11.15，matplotlib 3.9.4，`python -m unittest discover -s tests -v` | PASS | 0 | 345 项通过，0 跳过 |
| 本机 CPython 3.11.15，干净虚拟环境，`python -m unittest discover -s tests -v` | PASS | 0 | 338 项通过，7 项绘图或图表交付用例因未安装 matplotlib 跳过 |
| 本机 CPython 3.12.16，干净虚拟环境，`python -m unittest discover -s tests -v` | PASS | 0 | 338 项通过，7 项同样跳过 |
| `actionlint .github/workflows/platform-tests.yml`（1.7.12）与 `git diff --check` | PASS | 0 | 工作流静态检查和 Git 空白检查通过 |
| 本轮 GitHub Actions（Windows、macOS、Ubuntu 3.11/3.12） | NOT_RUN | — | 仅本地提交。v1.8.0 的历史 Windows/macOS CI 仍可核对 |
| openLCA IPC、Brightway、SimaPro | NOT_RUN | — | 单独环境验收。默认测试范围为单元和合成用例 |
| 真实实验及独立科学审查 | NOT_EVALUATED | — | 本轮未引入真实实验和计算改动 |

Linux 两项配置在干净虚拟环境执行。Python 3.12 为试验配置。Windows/macOS 保留 Python 3.11 与绘图用例，检查名称继续兼容既有 CI。真实平台能否通过由该提交的 GitHub Actions 决定。本地日志在诊断目录 `20261127_Phase0_T-802`，包括 `baseline-unittest.log`、`t802-python311-rendering.log`、`t802-python311-core.log`、`t802-python312-core.log`、`actionlint.log`。

CLI、Schema、旧数据、科研模型、正式引用及作者元数据沿用基线。版本建议继续为 **v1.8.1 PATCH**。状态 **NOT_PUBLISHED**。待授权后可在维护分支执行本矩阵并记录真实 runner 结果。T-803 的执行记录见下节。

## T-803 · 公共校验、单位换算和模型 Schema

状态 **DONE（本地候选）**。Phase 0 从干净的本地 T-802 提交 `a74054a79645e9bf5e9958d4e25c22f0041ff540` 开始。远端 `main` 与 `v1.8.0` 均为 `42b58c5`。本机 macOS 27.2.1 arm64、CPython 3.11.15、matplotlib 3.9.4 基线执行 `python -m unittest discover -s tests`，345 项通过，退出码 0。已安装 openLCA 2.7.0，基线未发现运行进程或本地 IPC 监听。

先固定 30 次 CLI 调用，记录帮助文本、退出码、stdout/stderr、JSON、CSV 和 manifest。输入包括 v1.0.0 模型模板和 v1.8.0 已归档的公开合成案例。全部 10 个正式标签都使用模型 Schema 字符串 `1.0`。基线和复验脚本在本地诊断目录 `20261127_Phase0_T-803`。

本轮只补版本、数字及单位边界的校验和测试，沿用现有 CLI、转换因子、物理模型和数据格式。回归以旧输入的输出逐项对照为准。只允许已验证的源码摘要随实现变更，保留历史原始摘要。注意区分非法数据拒绝与旧版有效缺测和删失语义。

模型校验只支持历史模板使用的 Schema 字符串 `1.0`，版本声明两侧的空白仍允许。其他版本明确退出 1。保留自定义 Schema 的原文件，先确认格式兼容再在副本处理。模型、循环和证据 JSON 拒绝溢出成非有限浮点数的数值。逐循环先完成报告验证，再写 CSV 和 manifest。证据换算复用既有安全乘法，并对同量纲换算和别名补测试。计算函数拒绝布尔值。清单校验、重复 ID、缺测和删失负例采用既有规则。

### 本轮验证 · 2026-11-27

| 命令或证据 | 状态 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 修复前运行新增负例 | FAIL（预期） | 1 | 模型、计算、循环和证据四组复现缺陷，合计 13 个失败断言。清单边界已有保护 |
| `python -m unittest discover -s tests -p 'test_<模块>.py'` | PASS | 0 | 分别运行 `model_spec`、`validate_inventory`、`calculations`、`cyclic_foreground`、`evidence_chain`，合计 67 项 |
| `python -m unittest discover -s tests -v` | PASS | 0 | CPython 3.9.6 和 3.11.15 各 358 项通过，0 跳过。3.12.16 干净环境 351 项通过，7 项因未安装 matplotlib 跳过 |
| `python replay.py REPO CANDIDATE_OUTPUT BASELINE_OUTPUT` 与 `python verify_replay.py REPO BASELINE_OUTPUT CANDIDATE_OUTPUT SUMMARY` | PASS | 0 | 本地诊断脚本。30 次 CLI 调用退出码一致。72 个输出中 65 个逐字节一致，7 个仅已核验的源代码哈希不同。历史证据和 H₂O₂ 两套原 CSV + manifest 可直接复验 |
| `git diff --check` 与 `git diff --cached --check` | PASS | 0 | 空白检查通过 |
| 新候选的 GitHub CI 与真实 openLCA IPC/LCIA | NOT_RUN | — | 仅本地结构、证据及数值边界验证 |
| 真实实验及独立科学审查 | NOT_EVALUATED | — | 无新增科研输入 |

历史回归覆盖模型模板、两份批次前景、三份逐循环案例、证据和 H₂O₂、处理服务 CSV/JSON 和四个数值子命令。保持转换因子、公式、CLI 参数、有效输出以及原始清单与证据摘要。结构校验仍不能判定科研完整性。日志和候选对照结果位于 `20261127_Phase0_T-803`。

版本建议 **v1.8.1 PATCH**，理由是校验修复和回归测试，无新增接口。状态 **NOT_PUBLISHED**，开发条目仍为 `Unreleased`。T-804 的执行记录见下节。

## T-804 · openLCA 回归、缓存及超时恢复

状态 **DONE（本地候选）**。Phase 0 基线为干净的 T-803 `b897d75e1794b868ba24d774bcd1268f94970c8a`。本机 macOS 27.2.1 arm64、CPython 3.11.15、matplotlib 3.9.4 全量 358 项通过。设备安装已核验的 openLCA 2.7.0，基线无打开的测试 IPC。远端 `main` 与正式标签仍为 v1.8.0。

两份历史情景归档分别固定原始哈希、数据库指纹和方法，合计八个情景。仅启动隔离的只读副本，保留原库和私有输出。真实复算稳定字段逐项相等，沿用 benchmark 既有的运行派生字段排除规则。原查询与描述符回退另用同一虚构 33 供应过程检查。风险集中在错误响应被当作释放成功、待计算结果过早释放，以及缓存跨数据库或方法复用。

IPC 客户端要求清理响应确认请求的结果 ID。空响应、其他 ID 或带错误的回复会使计算命令失败。等待结算与释放都不确定时保留两项诊断。已取得 ID 的中断仍会尝试释放。提交连接中断前若未取得 ID，客户端不自动重复提交。缓存实现、实例作用域、接口和守护 JAR 沿用基线。

针对性测试覆盖断连、清理回执、复算和缓存作用域。真实虚构库验证切换 LCIA 方法、参数覆盖后恢复、1 kg 和 1000 g 等量、500 g 减半，以及两个数据库使用相同分类 ID 时因子仍分别读取。重复因子回退和 33 供应过程描述符回退进行了实际比较。

### 本轮验证 · 2026-11-27

| 命令或证据 | 状态 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 修复前的新增清理负例 | FAIL（预期） | 1 | 4 个失败断言 |
| `python -m unittest discover -s tests -p 'test_<模块>.py'` | PASS | 0 | IPC、情景套件、基准入口和运行时副本合计 45 项 |
| `python -m unittest discover -s tests -v` | PASS | 0 | Mac CPython 3.9.6 和 3.11.15 各 362 项通过。3.12.16 干净环境 355 项通过，7 项可选绘图跳过 |
| `python tests/integration_openlca_guard.py` | PASS | 0 | 真实缓存作用域、方法与参数、单位、只读守护和退出回收 |
| `python tests/integration_openlca_descriptor_fallback.py` | PASS | 0 | 33 供应过程，32 次按 ID 查询后执行 1 次全量查询，与原路径的 56.0 LCIA、快照、贡献和总流量一致 |
| `python tests/integration_openlca_parameters.py` | PASS | 0 | 参数联调的基线 4.8、功率 8、时间 8、复用 4，重复结果匹配 |
| `integration_openlca_manual_ipc.verify(port, ids)` | PASS | 0 | Mac 隔离 IPC，LCIA 56.0 与 112.0 匹配历史快照及稳定载荷，1 ms 等待预算触发超时，恢复后旧 ID 仍查不到 |
| `python tests/benchmark_scenario_suite.py --rounds 2` 配合两份固定归档 | PASS | 0 | 8 个情景、200 项 LCIA、1,416 条贡献、17,456 条清单流和七类快照字段逐项一致 |
| `git diff --check` 与 `git diff --cached --check` | PASS | 0 | 空白检查通过 |
| 新候选 GitHub CI、Windows/Linux 实际 IPC | NOT_RUN | — | 本次本地真实联调环境为 macOS arm64 |
| 独立科学审查 | NOT_EVALUATED | — | 使用既有案例验证计算路径 |

两轮端到端均值为合成 16.04 → 15.46 秒，BiOCl 15.60 → 14.63 秒，轮次间有波动。另用同一合成归档做单轮独立采样，前后各有 204 次 IPC 请求、80 次客户端实体缓存命中。候选首情景 6.13 秒，其后三个为 0.61–0.64 秒（包含各自采集，冷启动及克隆不计入这组分项）。JVM RSS 每 0.5 秒采样，单次观测峰值约 940 → 989 MiB。以上数据用于回归记录，尚不足以判定性能趋势。

前后两个原数据库及输入归档的 SHA-256 一致，测试 IPC 已关闭。诊断目录 `20261127_Phase0_T-804` 保存基准、隔离 IPC 验收及日志。版本建议为 **v1.8.1 PATCH**。状态 **NOT_PUBLISHED**，开发记录仍为 `Unreleased`。

T-805 的执行记录见下节。

## T-805 · 发布构建、依赖与安全

状态 **DONE（本地候选）**。Phase 0 基线为干净的 T-804 `0cd11ea9adc110fc716c93229eab6ab4d9181075`，254 个跟踪文件。远端 `main` 与 `v1.8.0` 仍同指 `42b58c5`。本机 macOS 27.2.1 arm64，CPython 3.11.15、matplotlib 3.9.4，全量 362 项通过，退出码 0。openLCA 2.7.0 已安装，基线无启动中的测试 IPC。

核对现有 Git 源码归档、MIT 与 NOTICE、三份依赖文件及守护 JAR。基线导出树的 Gitleaks 未报告凭证，工作树中的忽略日志未入包。现有 `git archive` 会照常包含误被提交的文件，发布前需要核对提交边界和包内容。新入口复用 Git 导出与本地 Gitleaks，保留 Skill 目录安装。开发与验收只在本机进行。

`tools/build_source_archive.py` 从固定提交调用 Git，核对公开路径、文件模式、ZIP 成员及 Git 逐字节一致性，扫描凭证并核验守护 JAR。清单在包外记录每个文件和 ZIP 的 SHA-256。普通 Skill 的复制安装和科研接口沿用原方案。源码归档、公开合成数据、私有交付的边界见[源码归档说明](../source-archive.md)。

许可证核对覆盖根目录 MIT、NOTICE、CITATION.cff 和 Zenodo 元数据。包内唯一 JAR 的固定摘要与启动器一致，内容只含项目自有类和 JAR 清单。没有随包安装 Python 第三方库或外部 Java 运行组件。

### 验证记录 · 2026-11-27

| 命令或证据 | 状态 | 退出码 | 结果 |
| --- | --- | --- | --- |
| `python -m unittest discover -s tests -p test_build_source_archive.py -v` | PASS | 0 | 9 项。拒绝强制跟踪的数据库、伪装二进制、个人路径、符号链接、合成凭证和异常嵌套资源 |
| `python tools/build_source_archive.py --ref HEAD --output NEW_DIR`，两次独立目录 | PASS | 0 | 257 份源文件和包外 SHA-256 清单。本机两次清单及 ZIP 字节相同 |
| 干净解包后 `python -m unittest discover -s tests -v` | PASS | 0 | Mac CPython 3.11.15 含绘图依赖，371 项通过。标准库 CPython 3.12.16 环境，357 项通过，7 项可选绘图、7 项依赖 Git 的构建测试按条件跳过 |
| 当前 Brightway 清单与隔离示例 `python calculate.py` | PASS | 0 | 本机 Python 3.12 环境匹配声明的 49 个版本，虚构案例 3.2 和 6.4 与手算一致 |
| OSV 查询已解析绘图依赖和两个 Brightway 清单 | PASS | 0 | 61 个不同的包版本对。命中集中在历史 Brightway 记录的 asteval 1.0.6、fsspec 2025.10.0、python-dotenv 1.2.1。当前清单及实测绘图环境没有查询命中 |
| `git diff --check` 与 `git diff --cached --check` | PASS | 0 | 空白检查通过 |
| GitHub CI、openLCA/SimaPro 联调 | NOT_RUN | — | 本轮核对源码分发及本机最小运行 |

自动检查覆盖已提交源码、常见凭证和路径以及已知依赖公告。公开案例若变更，仍须逐项核对来源和许可。跨工具链的 ZIP 字节一致性不在本轮实测范围。候选包和验收记录位于本地诊断目录 `20261127_Phase0_T-805`。建议继续采用 **v1.8.1 PATCH**，本轮状态 **NOT_PUBLISHED**。

T-806 的执行记录见下节。

## T-806 · Agent 路由与使用体验修复

状态 **DONE（本地候选）**。Phase 0 基线是干净的 T-805 提交 `43358acf68876cb18b378012d4b2263f73170dc5`，共 257 个跟踪文件。远端 `main` 与 `v1.8.0` 同指 `42b58c5`。macOS 27.2.1 arm64、CPython 3.11.15、matplotlib 3.9.4 下已有 371 项通过，0 跳过。已安装 openLCA 2.7.0，基线无测试 IPC。

默认提示改为按用户指定任务工作。Skill、路由参考和手册明确快速审查、引导建模、科研交付、单工具调用各自所需的输入和人工门槛。修正交付示例中要求补跑计算的指引。组包缺必要文件则停止并请求已有文件，缺可选 LCIA 则保留缺口。保留原有离线复核和哈希完整性检查。

功能单位核对的文字相同时，旧实现仍可能放过不同的已声明类型。现在任一案例声明 `functional_unit_type`，各案例都需给出一致类型。冲突和部分缺失沿用退出码 2。所有案例均无类型时沿用原检查。CLI 参数、Schema、有效历史输入、科研公式和 LCIA 数值均沿用既有实现。文本声明匹配、文件完整性和独立科学审查分别记录。

### 本轮验证

| 命令或证据 | 状态 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 修复前 `python -m unittest discover -s tests -p test_scenario_comparability.py -v` | FAIL（预期） | 1 | 8 项中 2 项重现已声明类型冲突及部分缺失被放行 |
| `python -m unittest discover -s tests -p 'test_<模块>.py' -v` | PASS | 0 | `experimental_quality`、`scenario_comparability`、`research_delivery`、`workflow_state`、`calculations` 合计 56 项 |
| `python replay_routes.py REPO FIXTURES OUTPUT` | PASS | 0 | 基线和候选各 17 次 CLI 调用。不同或部分缺失的功能单位类型从退出 0 改为 2。有效历史声明、研究交付输入摘要及批次用电 0.16 kWh 一致 |
| `python -m unittest discover -s tests -v` | PASS | 0 | macOS CPython 3.11.15，375 项，0 跳过 |
| `git diff --check` 与 `git diff --cached --check` | PASS | 0 | 空白检查通过 |
| 真实 Agent 执行、GitHub CI、openLCA IPC 联调 | NOT_RUN | — | 本轮为路由规则和本机离线工具验收 |
| 独立科学审查 | NOT_EVALUATED | — | 使用公开合成案例。状态记录的文件完整性 `PASS` 和组包的 `hashes_match` 只覆盖各自的文件检查 |

组包、校验和重组期间没有调用网络连接或启动子进程。已有 LCIA 样本保留原值，缺少 LCIA 的样本无结果表。原始前景、清单及 manifest 的摘要一致。基线、命令、四条路由输出及验收见本地诊断目录 `20261127_Phase0_T-806`。

建议 **v1.8.1 PATCH**。候选分支 `codex/t-806-agent-routing`，开发条目为 `Unreleased`，状态 **NOT_PUBLISHED**。Phase 1 本地维护任务已收尾，T-802 的 GitHub runner 及 T-804 未实测平台的 IPC 验收仍按各节原有范围记录。下一项仅推荐 **T-901 · 真实案例准入与交付协议**，可先用合成数据验证来源定位、手算锚点、缺失及删失负例和研究者审查表。真实验证依赖获授权原始资料。

## T-901 · 真实案例准入与交付协议

状态 **DONE（本地合成候选）**。2026-11-28 从干净的 T-806 `8ed9ef54a768ddd352af0eed9d6f33dfaa14d294` 建立 Phase 0。远端 main 和正式版本 v1.8.0 同为 `42b58c5`。macOS 27.2.1 arm64、CPython 3.11.15、matplotlib 3.9.4 基线 375 项通过，0 跳过。已安装 openLCA 2.7.0，本轮为离线前景和交付验证。

复用准入模板与公开合成逐循环案例。补充[准入指南](../real-case-intake_zh.md)、[验证协议](../real-case-validation-protocol.md)、[研究者审查表](../../piezocatalysis-lca-modeling/assets/templates/qa_checklist.template.md#real-case-review-record)及[合成手算与负例](../../piezocatalysis-lca-modeling/assets/examples/synthetic-intake/README.md#synthetic-hand-checks)。手算和实测对照包括去除量 20 与 12.5 mg、合计 32.5 mg/组、65 mg 功能单位等于 2 组/功能单位、干催化剂 0.2 制备批次/组、制备用电 0.8 kWh/FU、两次处理用电分别为 0.12 与 0.18 kWh/FU。

以电表原件的 90 Wh 定位到 R24，核对转换为 0.09 kWh 的前景量及缩放为 0.18 kWh/FU 的清单行。证据回放覆盖 26 个数量、8 条前景清单活动，并绑定清单和 manifest。缺用时、干产量、回收量分别保留受影响的未知量。检出限案例保留 35.9–38 mg 区间，清单数量字段留空，暂不进行精确缩放。非正限值、超量回收及循环衔接失败均退出 1 且不留下输出目录。

| 命令或证据 | 状态 | 退出码 | 结果 |
| --- | --- | --- | --- |
| `python -m unittest discover -s tests -p 'test_<模块>.py' -v` | PASS | 0 | 准入 7、循环前景 15、证据链 18、实验质量 7、交付 26，共 73 项 |
| `python replay_t901.py REPO OUTPUT` | PASS | 0 | 基线和候选各 16 次 CLI 调用，包括 3 次预期拒绝。112 份数据与证据逐字节一致 |
| `python -m unittest discover -s tests -v` | PASS | 0 | 本机候选 378 项，0 跳过 |
| `git diff --check` 与 `git diff --cached --check` | PASS | 0 | Git 空白检查通过 |
| GitHub CI、外部引擎和独立 LCIA 对照 | NOT_RUN | — | 本轮只执行合成前景与离线交付验证 |
| 真实案例验证 | BLOCKED | — | 需要获授权的真实原始资料。科学模型和结论均 NOT_EVALUATED |

原准入 JSON 模板、脚本、合成输入及公式沿用基线。文件完整性和前景计算回放已核对。研究者审查表将科学模型及结论单独留待签审。交付验收保留证据引用与缺项，原电表文件仅在单独的合成源档中留存。

分支为 `codex/t-901-real-case-intake`，候选、复验脚本及日志位于本地诊断目录 `20261128_Phase0_T-901`。开发条目为 `Unreleased`，状态 **NOT_PUBLISHED**。本项文档与测试兼容 PATCH，路线图归入 v1.9.x 准备。下一项仅推荐 **T-902 · 首例真实案例独立验证**，须在真实资料使用授权后执行。

## T-902 · 部分证据下的条件性验收

2026-11-28 从干净的 T-901 `e64d050e7c7b6d8d447fc3a83782f65906e8d02a` 建立基线。本机 Python 3.11.15，`python -m unittest discover -s tests -v` 基线和候选各 378 项通过，0 跳过。更新 Skill 路由、案例协议、研究者审查表及 Unreleased 记录。允许对有明确功能单位、边界、模型及必要输入的案例继续完成条件性结果和交付。给出支持每项结论的证据、范围和限制。缺少可辩护依据时对受影响的量或结论记录阻塞。

在授权本地副本实际完成同一冻结产品系统的 openLCA 2.7.0 GUI 与 IPC 确定性计算，18 项 ReCiPe 和 12 项 CED 的绝对值逐类别对齐。使用清单基本流和同一方法数据独立重算两个类别的表征加总。按三个水热能耗情景形成一项敏感性范围；其余物理测量和结构缺口仍需核验。精确方法、数据与签审缺口保存在受控本地验收记录。

状态 **PARTIAL**。软件复现和指定类别表征复核已完成，原始计量核验及独立科研签审待办。验收结果按现有 CLI、Schema 和计算公式生成。建议纳入 v1.9.x 的开发文档，状态 **NOT_PUBLISHED**。下一步仅为 T-902 补原始计量与独立签审，按新证据调整受影响结论。

### 跨学科方法衔接 · 2026-11-28

基于本地文献索引和论文抽查，新增 [机器学习辅助 LCA](../../piezocatalysis-lca-modeling/references/ml-assisted-lca.md) 并接入 Skill、任务路由及文献参考。方法用于文献抽取、补测优先级、情景筛选及后续过程探索。要求先建立简单基线，再按独立来源或留出情景验证误差、区间和耗时。方法开发继续使用既有 T-1003、T-1004 和 T-1105。

以 T-902 `071898e` 为基线，全量 378 项通过。仅使用已保存的同一 BiOCl 模型情景，以两个水热用电端点预测留出的中间情景，30 项 LCIA 匹配既定数值容差。本次只核对简单基线，模型训练、跨批次验证和节省耗时均未评估。文献原件和案例数值留在本地。开发状态 **NOT_PUBLISHED**。

## T-1001 · 参数登记和分布契约

状态 **DONE（本地候选）**。基线为干净的 75ba445，本机 Python 3.11.15，Phase 0 全量 378 项通过。候选全量 392 项通过，零跳过，旧 CLI 的五组输出、错误输出与退出码逐字节一致。

沿用 uncertainty_readiness.py 入口和既有模型量、确定性情景结构，增加有版本的[参数登记契约](../../piezocatalysis-lca-modeling/references/parameter-register.md)。校验明确的单位、取值支持域、来源、删失、共享变量、依赖和相关矩阵。支持固定值、确定性情景、未知、经验分布和未截断的正值对数正态声明。报告模型绑定、转换值、适用范围、未表示项及输入文件摘要。概率依据不足时可继续用有来源的确定性设置，记录证据缺项。

BiOCl 水热用电和干基产量本机案例保留两项缺测及六个有效确定性设置，未赋概率。另将公开合成案例的缺失投加量按指定假设补为 1.25 g，以现有前景入口得到每功能单位 10 次运行、1.25 批制备和 2.5 kWh 制备用电。私有案例和验收证据留在本机。没有执行概率拟合、联合抽样或 LCIA 传播。开发状态 **NOT_PUBLISHED**。下一项为 T-1002 联合抽样，使用已登记且具备证据的输入。

## T-1002 · 前景联合抽样

状态 **DONE（本地候选）**。基线为干净的 b85918e，Phase 0 全量 392 项通过，本机 macOS arm64、Python 3.11.15。候选全量 402 项通过，零跳过。五组历史 CLI 回归输出及退出码一致。

新增 [配对经验行前景抽样](../../piezocatalysis-lca-modeling/references/foreground-sampling.md)。复用 T-1001 的分布、绑定和来源校验。用一个有依据的行索引同时抽取已配对观测，每个共享量统一换算到各字段后送现有前景构建器。固定设置保留来源，每个无效样本保留行号、参数和失败原因，统计量基于有效前景。保持随机种子、算法、输入摘要和前景结果可追溯。

公开三行合成例手算前驱体有效行 10 和 16 g/FU，第三行因回收质量高于装载而无效。种子 37 的 120 次尝试得到 71 次有效和 49 次无效，保留全部记录。284 项手算核对一致，同种子 JSON 字节一致。以 60 min 显式补足合成缺失时长，固定分布极限与原模型一致。BiOCl 私有登记六条确定性设置的输出和 T-1001 一致。此轮结果为前景不确定性，LCIA 传播属于 T-1003。开发状态 **NOT_PUBLISHED**。

## T-1003 · 前景联合样本的 LCIA 传播

状态 **DONE（本地候选）**。Phase 0 干净基线 `5697e23`，macOS arm64、Python 3.11.15，全量 402 项通过。复用 T-1002 种子 37 和同一份 120 次抽样记录；候选全量 407 项通过。五组历史 CLI 输出与退出码一致。

新增 [逐样本 openLCA 复算](../../piezocatalysis-lca-modeling/references/foreground-lcia.md)。本机 openLCA 2.7.0 在同一合成库、100 mg 表观去除功能单位和同一影响方法下复算 71 个有效样本，另保留 49 条无效记录和原始原因。142 项绝对 LCIA 对照与 639 项实际清单核对通过，LCIA 最大绝对误差 3.553e−15。确定性锚点为 A 13.5、B 17.0。验证了缺因子、真实超时、恢复后原结果 ID 仍不可查及数据库摘要不变。

统计量以成功复算为条件。验证覆盖合成单过程的前景不确定性。BiOCl 六条确定性设置与基线字节一致，真实案例 LCIA 不确定性未评估。状态 **NOT_PUBLISHED**，建议按计划纳入 v1.10.x，正式版本及归档引用保持 v1.8.0。下一项 T-1004 全局敏感性，先验证已知模型并区分独立与相关输入适用的方法。

## T-1004 · 有限输入分布的全局敏感性

状态 **DONE（本地候选）**。干净 Phase 0 基线 `eb3142b`，macOS arm64、Python 3.11.15，407 项通过。原 openLCA OAT 参数接口、加和 OAT 的 JSON／CSV，以及 T-1002 样本和 BiOCl 确定性登记保持一致。

新增 [全局敏感性](../../piezocatalysis-lca-modeling/references/global-sensitivity.md)。独立有限设计要求完整组合和可分解权重，报告 Sobol 一阶及总效应。相关及配对输入用同一联合分布的 Shapley 效应。线性、交互、零贡献、恒定响应、跳变和相关例与解析对照通过。新合成库 openLCA 原样逐点复验 71 个有效样本；原 49 个无效记录保留原因。合成 A/B 两个类别中三项联动输入各占 1/3，固定时长为 0。固定种子联合重抽的区间反映观测支持域及前景有效条件，无法区分完全联动输入的单独作用。

候选全量 413 项通过，定向 6 项在本机 Python 3.9.6 和 3.11.15 通过。背景和真实 BiOCl 概率敏感性未评估。状态 **NOT_PUBLISHED**，建议纳入 v1.10.x，延续现有正式版本与归档引用。下一项 T-1005，先在同一功能单位、方法及类别下构造有验证锚点的配对绝对 LCIA，验收优势概率的方向和边界。

## T-1005 · 环境优势概率与排名稳定性

状态 **DONE（本地候选）**。Phase 0 干净基线 `5567fea`，macOS arm64、Python 3.11.15，全量 413 项通过。候选全量 421 项通过。原 OAT、T-1004 敏感性、历史联合抽样以及 BiOCl 的确定性登记输出均匹配。

新增 [配对绝对 LCIA 与排名](../../piezocatalysis-lca-modeling/references/paired-lcia.md)，复用 T-1003 引擎输出与 T-1002 抽样链接。校验共同抽样、功能单位、方法、类别和单位。逐类声明方向与平局容差，报告绝对差、事件比例、Wilson 区间、缺失结果界及实际反转。保留逐样本失败和无效原因。

本机 openLCA 2.7.0 在同一 100 mg 表观去除功能单位、合成库和方法下执行五批 355 次调用。566 项配对差值和 40 个区间通过核对。相同路线两类各 71 平局，支配例两类均 71 对支持 A，反转例类别 A 为 40/31、类别 B 为 71/0。结果读取故障受控注入后保留失败、释放结果并继续，剩余 70 个完整配对。BiOCl 两项缺测延续确定性情景。背景、结构变化及真实案例概率未评估。状态 **NOT_PUBLISHED**，建议纳入 v1.10.x 的前景不确定性范围。后续 T-1101，启动前按 M2 核对冻结候选、声明范围和科学审查。

## M2 · 冻结候选范围核对

冻结 `5c8f403` 和本地 280 文件源码包，核对提交及目录摘要、有限合成解析基准、固定种子复验、早段／全段诊断以及逐样本失败留档。本地证据支持合成单过程、固定库和影响方法下的前景不确定性。背景、结构变动、真实 BiOCl 概率及一般收敛未评估。正式版本与引文维持原状态，M2 核查限本地证据。

## T-1101 · 单参数环境盈亏平衡

状态 **DONE（本地候选）**。Phase 0 干净基线 `5c8f403`，本机 macOS arm64、Python 3.11.15，421 项通过。新增[盈亏平衡](../../piezocatalysis-lca-modeling/references/break-even.md)，复用情景可比性和单参数 openLCA OAT 输出。声明分段仿射时逐段核对两端、中点和其余观测点，整数循环全枚举。报告多交点、等值段、全域优劣、计算不完整与外推。

本机 openLCA 2.7.0 在同一 100 mg 表观去除功能单位、方法和类别下独立复算。计算与手算的阈值均为 1.25 kWh/FU，1.24 与 1.26 处差值为 −0.02 与 +0.02，在 1.5–2.5 kWh/FU 申报域内无交点且候选影响更高。既有循环构建器支持离散案例，非单调多交点、同号接触、无根和不兼容 FU 均经检验。候选全量 430 项通过。BiOCl 水热用电和干基产量仍为确定性情景。状态 **NOT_PUBLISHED**，建议纳入 v1.11.x。下一项 T-1102 催化剂寿命与循环优化。

## T-1102 · 催化剂寿命与循环优化

状态 **DONE（本地候选）**。Phase 0 干净基线 `1840b93`，macOS arm64、Python 3.11.15，430 项通过。新增[催化剂寿命与循环优化](../../piezocatalysis-lca-modeling/references/cycle-lifetime.md)，复用原逐循环前景、服务判据和固定模型 openLCA 计算。逐停止点核对干基初装、补充、回收和末端去向，以显式组归并再生等各轮消耗，保留失败和删失。条件最优按类别和观察／情景范围分别报告。

合成本机 openLCA 2.7.0 验收为 100 mg 表观去除。恒定例 A/B 各为 4 轮最优。衰减例观测窗口 A/B 分别为 3/2 轮，加入第 4 轮延伸情景后为 4/2 轮。10 项引擎计算核对 20 项 LCIA、60 项清单、70 项干基及去除量，已确认结果释放。验证有限寿命、寿命右删失、浓度删失、回收失衡、无流向和留存无抵扣。候选 438 项通过。BiOCl 两项缺测仍为确定性设置，正式版本和引用维持原状态。建议纳入 v1.11.x，状态 **NOT_PUBLISHED**。下一项 T-1103 能耗、产率及环境设计目标。

## T-1103 · 能耗、产率及环境设计目标

状态 **DONE（本地候选）**。Phase 0 干净基线 `816a5a0`，macOS arm64、Python 3.11.15，438 项通过。新增[环境设计目标](../../piezocatalysis-lca-modeling/references/design-targets.md)，复用 T-1101 域求解和 T-1102 固定循环前景/引擎。产率使用倒数坐标，制备用电使用原单位，按类别报告阈值、两侧、不可达及同一参数可行区间冲突。校验零／负产率、负用电、类别单位和来源。

本机 openLCA 2.7.0 同一 100 mg 表观去除 FU 和方法，18 个实际结果均确认释放，36 项 LCIA、108 项清单与手算核对。A/B 最低干基产率 5／6 g/批，最高制备用电 2.5／2.0 kWh/批。B 类更严目标在产率域内不可达，另验同一参数分类别的冲突。候选全量 446 项通过，旧 T-1101 报告兼容。BiOCl 缺测仍按确定性情景。建议纳入 v1.11.x，状态 **NOT_PUBLISHED**。下一项 T-1104 实验室至中试／工程放大。

## T-1104 · 实验室至中试／工程放大

状态 **DONE（本地候选）**。Phase 0 干净基线 `3beeb69`，macOS arm64、Python 3.11.15，446 项通过。扩展 [工程放大](../../piezocatalysis-lca-modeling/references/engineering-scale.md)，显式绑定批量、功率密度与工作体积、洗水、废水和再生。保留模板及有效摘要、各项范围与证据。未绑定参数只记录，超范围标为情景。新命令可选本机固定模型 openLCA，电网、边界或 FU 改变则要求独立核对。

本机 openLCA 2.7.0 同一 100 mg 表观去除功能单位及方法，基准、绑定和未绑定对照三项实算均释放结果 ID。24 项清单、6 项绝对 LCIA 与手算一致。绑定组合 A 16.900→13.3625，B 13.100→20.325。只改名义容量、换热及传质的对照与基准逐项一致。旧工程情景报告匹配，除预期代码摘要变化；候选 452 项通过。BiOCl 缺测按确定性情景。建议归入 v1.11.x，状态 **NOT_PUBLISHED**。下一项 T-1105 多目标决策与 LCA-TEA／前瞻 LCA 探索。

## T-1105 · 多目标决策与 LCA-TEA／前瞻 LCA 探索

状态 **DONE（本地候选，合成筛选范围）**。Phase 0 干净基线 `d57f6f4`，macOS arm64、Python 3.11.15，452 项通过。新增[多目标筛选](../../piezocatalysis-lca-modeling/references/pareto-decision.md)。同一边界及 FU 下按类别、单位与方向分别比较，保留精确并列、支配、权衡和缺项。附成本或前瞻值时声明来源、共同经济口径或情景期年及电力来源，比较视图独立，假设单列。

复用 T-1104 固定 openLCA 报告的六个绝对 LCIA。环境视图三方案均非支配，基准与未绑定并列，绑定在 A/B 各有优劣。另一视图加入假设成本后基准支配未绑定。无前瞻来源的方案仅在相关视图排除，缺项不填零。候选全量 460 项通过。BiOCl 缺测仍按确定性情景。真实 TEA 与未来背景复算未评估。状态 **NOT_PUBLISHED**。下一项 T-2001 软件中立核心与后端能力接口，正式 v2.0.0 依据 M3 冻结与第 10 节验收。

## T-2001 · 软件中立的建模核心与后端能力接口

状态 **DONE（本地候选）**。从干净基线 `317217b` 建立 Phase 0。本机 macOS arm64、CPython 3.11.15 全量 460 项通过。新增[模型和后端能力契约](../../piezocatalysis-lca-modeling/references/backend-contract.md)，沿用模型 Schema 1.0 和现有 IPC。离线输出模型规划、待审查项与后端能力。通过已审查的显式绑定读取现有系统并执行确定性绝对 LCIA，可选导出原生总流。持久数据库写入不在客户端允许范围内。

同一合成库、同一方法和类别，分别在 1 kg 与 2 kg 功能单位下比较冻结的 v1.8.0 CLI、当前旧 CLI 与新接口，绝对 LCIA 为 3.2 与 6.4，原生总流 2 与 4 kg，快照及原库摘要一致。确认成功结果释放、错误类别与功能单位绑定拒绝、影响类别单位错误后的清理，以及超时结果在恢复后仍不可查。候选及干净解包各 469 项通过，其中 9 项为新增独立契约测试。BiOCl 两个缺测量仍按确定性情景，复现原登记。Brightway 仅验证独立合成示例，SimaPro 仅有手动指南。新接口 Windows 真机、远端 CI 及真实案例跨引擎比较待验。

发布建议是将连续的 Unreleased 工作作为候选 **v1.9.0 MINOR**，以 v1.8.0 为直接升级起点。路线图主题编号保留为历史上下文。状态 **NOT_PUBLISHED**。下一项 T-2002 端到端验证、迁移与性能审查，先冻结历史有效输入和同口径性能基准；v2.0.0 仍以 M3 和第 10 节为准。

## T-2002 · 端到端验证、迁移与性能审查

状态 **DONE（本地候选）**。干净 Phase 0 为 `e2fb531`，macOS arm64 / Python 3.11.15 / openLCA 2.7.0，469 项通过。对照正式 `v1.8.0` 快照 `42b58c5`。30 次旧 CLI 调用的退出码一致，72 个产物中 65 个逐字节相同，7 个仅代码摘要发生可追溯变动。批次制备、处理服务、逐循环（含删失）、H₂O₂、前景抽样和 BiOCl 六条确定性设置通过。两份 v1.8.0 交付的原数据可由候选读取及重组，两份此前留存的交付分别核对 24 个文件。改动副本校验失败，原件未改写，可在新目录用旧脚本回退。具体操作见 [v1.8.0 兼容性与本地回退](V1_8_0_COMPATIBILITY.md)。

旧入口以相同合成与 BiOCl 情景各执行四轮交替配对，精确匹配 200 项 LCIA、1,416 项贡献、17,456 个原生清单行及快照。合成平均由 15.967 s 降至 15.120 s。BiOCl 第一批平均慢 3.21%，独立复跑平均快 0.47%，八对各四轮快慢，未观察到可重复的性能退化。新后端自动守护接入的大库摘要另测，11.89 GB 两次扫描合计 7.82 s。T-902 冻结的 1 mg 四环素表观去除模型在两版 IPC 上 ReCiPe/CED 30 类及总流一致，确认结果释放和原库不变，GUI 沿用已有记录。真实缺测和独立科学审核状态沿用。

本轮只改兼容说明、CHANGELOG 和开发状态。依赖一致性、工作流静态检查、源包边界与解包用例已核验。Windows/macOS 候选远端 CI 未执行。状态 **NOT_PUBLISHED**，建议累积为 v1.9.0。下一项 T-2003 双语文档、案例库和发布材料。

## T-2003 · 双语文档、案例库、论文准备与可持续维护

状态 **DONE（本地候选）**。干净 Phase 0 `3a70fc2`，macOS arm64、CPython 3.11.15，469 项通过。更新 [README](../../README.md)、[双语手册](../../USER_MANUAL_BILINGUAL.md)、Skill 入口和[模型规格](../../piezocatalysis-lca-modeling/references/model-spec-schema.md)。新增[最小示例与案例库](../../piezocatalysis-lca-modeling/references/quick-start.md)、[工具索引](../../piezocatalysis-lca-modeling/references/tool-index.md)和[软件论文工作提纲](SOFTWARE_PAPER_NOTES.md)。明确[授权真实案例复现](../real-case-validation-protocol.md)所需的版本、参数、对照容差和复核依据，以及 [v1.8.0 → v1.9.0 升级及回退](V1_8_0_COMPATIBILITY.md)。

从干净解包核对相对链接及 33 个 CLI 帮助。两条快速开始命令的输出达到合成锚点，制备 1 kg 需 200 批，处理功能单位需 10 次运行和 1 kWh 超声电力。合成接入和证据复核给出 32.5 mg／组及 2 组/FU。用指南中的命令验证两份旧交付的升级和回退，原始证据与清单保持原始字节。实际 openLCA 合成联调使用可独立重建的数据库。论文材料区分软件计算证据、真实数据可用性和科学审查，尚未提交期刊。

本轮只改文档。CLI、Schema 实现、公式、建模输入和正式引用元数据沿用基线。公开案例为合成输入，真实资料按授权单独管理，BiOCl 缺测仍按确定性情景。状态 **NOT_PUBLISHED**。下一项 T-2004 候选冻结和门槛审查。建议先冻结从 v1.8.0 直接升级的 v1.9.0 累积范围，Windows/macOS CI 待授权；v2.0.0 正式归档仍按 M3 门槛。

## T-2004 · 候选冻结与发布门槛

本地冻结 **v1.9.0-rc.1**，分支 `codex/v1.9.0-rc.1`。新增[发布验收表](../RELEASE_VALIDATION.md)，按工程、科学、归档三项记录实际通过与未评估状态。Phase 0 为干净 `743b96e`，macOS arm64、Python 3.11.15、openLCA 2.7.0，469 项通过。冻结范围只更新验收文档，沿用已复核的 CLI、Schema 与科研结果。

本轮冻结及本地验收完成，正式归档任务仍为 **PARTIAL**。Windows、macOS 和 Linux 候选远端 CI 未运行。T-902 的原始计量核验与独立签审仍是 M3 待办。v1.8.0 主分支、正式标签、作者信息和已有归档引用保持有效，v1.9.0 无新 DOI。状态 **NOT_PUBLISHED**。下一步经授权把冻结候选推到维护分支，核对同一提交的跨平台 CI。

### v1.9.0-rc.2 · Windows CI 阻塞修复

第一候选 `640af42` 的 Windows CI 有四项失败。三项源自 Git 为归档使用本机 CRLF 首选项，归档字节未匹配提交中的原件。另一项依赖微秒级时钟导致排队结果测试误过等待预算。归档命令现明确使用稳定换行默认值，仍逐文件核对 Git 对象。超时测试只替换客户端计时，保留实际本机 HTTP、等待结束和结果释放断言。LCIA 运行代码及科研格式未改。第二候选 `codex/v1.9.0-rc.2` 和新的包外 SHA-256 清单一并冻结。远端验收记录采用对应候选的实际 CI。

## v1.9.0 · M1 科研软件归档范围

项目方批准将 v1.9.0 作为科研软件框架及已验证的合成案例归档，基于 GitHub 已验证的 `abe9df4`。归档提交只更新版本说明、引用和元数据校验测试。版本 DOI [10.5281/zenodo.24689036](https://doi.org/10.5281/zenodo.24689036) 与既有概念 DOI 关联。BiOCl 实测证据与独立科研签审沿 T-902 继续，M3 独立执行。T-903 使用单独的开发候选，T-904 接续本地开发。

## T-903 · 可迁移工作流状态与显式依赖

状态 **DONE（本地候选）**。Phase 0 为 v1.9.0 仓库更新后的干净提交 `abe9df4`，macOS arm64、Python 3.11.15，469 项通过。在原 `workflow_state.py` 上扩展可选依赖图、只读计划与状态、已验证旧记录迁移和离线前景恢复。新记录限定项目相对路径与显式外部只读输入，逐阶段核对工具、配置、上游及软件／数据库／方法证据。恢复写入全新目录，人工审批绑定本次依赖与输出目录。已有 openLCA 结果可登记，运行或写入数据库需另行授权。

本机候选全量 479 项通过。合成案例的前景 JSON 和清单 CSV 与直接构建逐字节一致，手算用电为 200 kWh。输入加倍后重跑得到 400 kWh，独立范围阶段仍有效。验证了整体搬移、同内容异路径、软件／数据库／方法身份改变、循环、缺失、失败、部分输出及审批撤销。对照正式 v1.8.0，旧 `record` 与 `check` 在有效及失效样例上的输出一致，原记录可保留和迁移。使用范围见[可迁移阶段记录](../../piezocatalysis-lca-modeling/references/workflow-portability.md)。

软件阶段校验覆盖已声明的文件证据。科研审批和未登记背景内容仍需单独核验。Windows、Linux 及远端 CI 本轮未运行。T-902 的同批计量证据与独立签审仍待补，BiOCl 缺测沿用确定性情景。T-903 状态 **NOT_PUBLISHED**，该轮验收时正式引用为 v1.8.0。新增可选 CLI 适合下一次 MINOR。下一项 **T-904**，复用现有检查和计划，先完成只读 `doctor` 与 `plan` 的入口及契约测试。

## T-904 · 统一工具入口与诊断

状态 **DONE（本地候选）**。以正式 v1.9.0 和已验收的 T-903 合并基线 `4c404ba` 启动，macOS arm64、CPython 3.11.15 全量 479 项通过。新增 [只读统一入口](../../piezocatalysis-lca-modeling/references/tool-index.md#read-only-entry-point--只读统一入口) `piezolca.py doctor|plan`。复用现有后端能力、守护启动前核对及 DAG 规划。保留原脚本、退出码、审批请求和文件副作用边界。

定向 5 项、候选全量 484 项通过。合成案例在任意工作目录的相对路径与带空格绝对路径可用，新旧计划的 JSON 字节及退出码一致。已安装 openLCA 的原 app 严格签名检查阻断，既有启动器生成的临时副本通过；合成库 204 个文件前后摘要一致。未启动引擎或修改数据库。状态 **NOT_PUBLISHED**，适合后续向后兼容 MINOR。下一项 T-905 可从公开合成对照案例开始。

## T-905 · 三种催化模式合成案例

状态 **PARTIAL（案例交付 DONE，第三方复现待评估）**。Phase 0 为 T-904 候选 `e652110`，macOS arm64、Python 3.11.15，全量 484 项通过。新增[三种催化模式前景对照](../../piezocatalysis-lca-modeling/assets/examples/synthetic-mode-comparison/README.md)，复用现有合成前景与可比性审查。公开场景记录共用功能单位、输入量纲、假设、手算锚点和复验入口。

同为 100 mg 表观去除。PZC、PC、PPC 分别需 10、12.5、6.25 轮，前景总用电为 3.00、3.25、2.25 kWh/FU，与手算一致。类型不兼容时，即使功能单位标题相同，仍在构建前阻断。共同声明与模型功能单位不符时拒绝。新增定向 3 项，候选全量 487 项通过。结果仅为虚构条件下的前景清单，真实引擎复算与第三方验收待独立核对。状态 **NOT_PUBLISHED**。下一项优先保留 T-902 同批计量和独立签审；T-905 有可用第三方后按复验清单收集实测。

## T-2002 · v1.9.0 至 M3 候选的本机回归与回退

状态 **DONE（本机兼容与计算复核）**。正式 v1.9.0 `6b6cf89` 对照本地软件快照 `ca8d78f`，macOS arm64、CPython 3.11.15、openLCA 2.7.0。30 条旧 CLI 的退出码相同，72 份产物逐字节一致。v1.8.0 的同批历史用例中 65 份字节一致、7 份差异限已核实的源码摘要。保存的逐循环和 H₂O₂ 交付可在两个历史版本及候选间验证、重组和回退。篡改副本被拒，新输出与原件隔离。增加[迁移说明](../migration-notes.md)。

用正式 v1.9.0 生成前景和审查阶段记录，再按依赖迁移到候选，三份产物字节一致。搬移后可校验，更改合成用电值只使依赖阶段失效。新旧规划入口一致，离线恢复在新目录运行，缺失或过期审批均在输出前拒绝，原记录与首轮产物保留。样例的审批是合成验证输入。

本机合成 IPC 和契约接口以相同功能单位、数据库和方法校验绝对 LCIA、原生流、快照、超时清理及恢复。批准的冻结 BiOCl 软件复现中 30 类绝对 LCIA 和两方法合计 4,368 条总流在两版一致，保留原库。真实原始计量、边界与独立签审继续按 T-902 管理。另用原四情景合成归档跑四对交替计时，128 项 LCIA、1,056 项贡献、8,728 条清单流及七类快照字段一致。该机本批均值 15.84 s 和 15.05 s，配对结果有快有慢，计算路径和守护组件字节相同。

本轮源代码差异限文档，状态 **NOT_PUBLISHED**。候选平台 CI、Windows 实机 IPC 与第三方复现仍依实际环境验收。下一项 **T-2003** 汇总 v2.0.0 的双语复现材料、升级与回退路径、支持矩阵及各项公开声明的证据。

## T-2003 · M3 双语复现与软件论文证据

状态 **DONE（本地候选）**。干净 Phase 0 `a9f86f8`，macOS arm64、Python 3.11.15，487 项通过。更新[双语手册](../../USER_MANUAL_BILINGUAL.md)、[离线复现和案例入口](../../piezocatalysis-lca-modeling/references/quick-start.md)、[迁移与回退](../migration-notes.md)、[平台与引擎证据](../../platforms/README.md)及[软件论文提纲](SOFTWARE_PAPER_NOTES.md)。模型规格仍为 Schema 1.0，README 正式引用为 v1.9.0。

本机复跑文档中的合成清单、三模式用电、工作流计划与恢复和旧版交付回退。复用公开合成循环库在 macOS openLCA 2.7.0 复算，手算基准 35.2 合成影响单位，超声翻倍增加 1.6。平台说明分别列明已发布 v1.9.0 的 CI、当前 macOS 本机实算、v1.8.0 Windows 历史手动 IPC 与待验项目；Brightway 为独立合成算例，SimaPro 为手动指引。分开声明条件性模型计算、原件质量与独立科研审查。

本轮 Git 差异限文档，状态 **NOT_PUBLISHED**。BiOCl 同批原始计量与独立科研签审、当前候选远端 CI 及第三方复现按实际证据核对。下一项 **T-2004** 先固定唯一候选并逐项核对工程、科学和归档门槛，正式归档需按批准范围和发布授权执行。

## T-2004 · rc.1 本地冻结与发布条件复核

状态 **PARTIAL（本地冻结完成，综合归档待验）**。干净 Phase 0 为 `a86349b`，macOS arm64、CPython 3.11.15，487 项通过。将 `codex/v2.0.0-rc.1` 对应的候选、软件验证和科学声明分别绑定到包外清单及[发布验收](../RELEASE_VALIDATION.md)。冻结后仅处理阻塞问题。本轮差异限三份状态和验收文档。

重跑合成前景不确定性和设计目标。71 个有效样本实际复算，49 个无效样本留因，142 项绝对 LCIA 和 639 项清单核对通过。设计目标 18 个实际结果及 36 项绝对 LCIA 与手算一致，原有合成源库校验一致。现行绘图和独立合成 Brightway 环境的 PyPI 查询无匹配。正式归档仍为 v1.9.0，引用元数据和 DOI 实际核对。

状态 **NOT_PUBLISHED**。当前候选的远端 CI、Windows/Linux 引擎证据、独立第三方复现尚待核对。综合科学门槛待真实案例的原始计量与独立签审。下一项 **T-902**，用授权同批原件补足可信的真实链路；若资料仍缺，按原计划保留条件性结论与待审范围。
