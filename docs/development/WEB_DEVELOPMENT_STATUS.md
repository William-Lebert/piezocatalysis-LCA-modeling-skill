# 网站开发验收与交接

## WEB-201 / WEB-501 · 多通道电表与用电警示追溯

2026-12-27 UTC，本地分支 `codex/web-meter-channels` 从 main `dce06a1b4a4d2d44c0c7241dcc47491dc6de3180` 建立，验收期间同步至 v2.7.8 `282f23276b9adeee9f259177841b25e3ac7c0d87`。上游更新了隔离 CLI 和科研对照摘要。快进前后本轮补丁逐字节一致。未改动核心、公式、CLI、科研 JSON 字段、目标 CSV 列或归档。

- [AL01—AL06](../../website/tests/fixtures/AL.csv) 与[双语复验步骤](../../website/README.md)。主表及附加设备可分别指定通道，核查同列连续性、跨设备区间和同次重复计入。L-22 的 A/A 通道能定位 AL01 搅拌与 AL02 水泵重复 9 Wh，A/B 独立通道不误报。主表和设备可共用表号列。未映射通道沿用表号检查，已映射却缺值则标记漏查，通道 0 有效。
- Quick Audit 经 CLI 导回逐次审查，AL02 进入 Guided LCA，前景用电来源携带净值、起止差与采用值。以 120 mg 水相表观去除为目标，AL02 每次 24 mg，误录 40 Wh 时 (36 + 5 + 40) × 5 Wh = 0.405 kWh。只切换该行水泵到 (8.813 − 8.809) kWh = 4 Wh 后为 0.225 kWh。制备另计 0.030 kWh。其余行用电、AL06 实测零值、六行表观去除及 15 项证据缺口均保留。
- 用独立副本运行 openLCA 2.7.0 和虚构 VisitorAL 模型。两种方案均核对 6/7 和 7/7 连接，完整模型用量均为 7/7。合成指标分别为 0.27225 和 0.18225，双倍目标线性复核通过。关联证据的过程贡献图和 PNG、SVG 保留差异与所选读数，单独上传 Excel 保持未核验。浏览器回归使用[合成快照](../../website/tests/fixtures/al/README.md)，独立引擎复验按实际前景重新生成核验报告。
- 项目 v1 可选通道映射及 `study.trackMeterReview` 随输入摘要复验。旧项目按原字节恢复并从原表重新计算提示。三种浏览器双向恢复新旧项目、两种来源 24/24，重新下载的 case.json 均与原摘要一致。用电诊断不会替用户修改采用值，也不代表独立科学审查。
- macOS arm64、Node 24.23.0、Python 3.11.15。初始内置 Node 无法加载原生依赖，切换到已校验的官方 Node 24 后通过。清理首轮 lint 提示。原基线核心 768/768、网站 208/208。变更后项目子路径三浏览器 426/426，根路径 Chromium 142/142，双路径构建和链接检查通过。同步 v2.7.8 后核心 772/772、网站 211/211、科研对照 59/59、发布保护 5/5，类型检查、lint 和依赖审计通过。
- 复验命令、提交后下载复核和日志保存在本地 `website/.local-evidence/al-channels/`。仅验证合成案例，未使用商业库、真实实验或独立签审。未推送、未触发远端 CI、未部署或发布。下一步 WEB-501 需单独授权推送和草案 PR。

## 网站依赖审计 · SVGO 选择器依赖

提交 `3a54d09` 的网站审计在 `svgo → css-select → domutils` 依赖链上失败。为 SVGO 指定 css-select 7.0.0，锁定 domutils 4.1.2。Windows / Node 24 的 npm audit 返回 0 项，npm ci 试算通过。隔离安装 SVGO 4.1.0 后，使用类选择器的合成 SVG 优化后保留红色填充。

## WEB-201 / WEB-501 · 跨设备电表重复计量核验与主表逐实验选源

2026-12-21 UTC，分支 `codex/web-cross-meter-source` 从已核实的 main `03830ce47b83e79a48e7bb9ae30ebbc6cc54ba3e` 建立。仅本地提交。原表行号绑定主表选择，项目 v1 的可选 `study.mainByRow` 随原表和任务输入摘要复验。未选择时沿用原默认来源。原核心公式、CLI、任务 JSON 字段及目标 CSV 列序不变。

- [合成 AK01—AK06](../../website/tests/fixtures/AK.csv) 与[复验步骤](../../website/README.md)。对已映射的主表及附加设备，在同表号、有效正区间间检查重复和重叠。AK01 搅拌与 AK02 水泵 K-11 的副本分别复现重复 8 Wh、重叠 2 Wh。K-99 对照与首尾相接均未误报。诊断不自动调整清单。表号或端点缺失、复位和独立通道需回查原始证据。
- AK01 主表净值 34 Wh，AK05 起止读数 8.169 − 8.133 kWh = 36 Wh。加入搅拌和水泵后六行依次 46、42、41、39、45、37 Wh，AK06 水泵实测 0 Wh 保留。以下载的输入运行 `experimental_quality.py`，导回后 15 项缺口，AK04 低于 LOQ 的表观去除区间 39.9–40 mg。AK02 经 Guided LCA 和 `workflow_state.py resume` 生成前景，处理用电 (35 + 4 + 3) Wh × 120/30 = 0.168 kWh，制备另计 0.020 kWh。
- macOS arm64、Python 3.11.15、Node 24.23.0。新增两项回归在原实现上失败，修复后通过。核心 706/706、网站 208/208、科研对照 59/59、发布保护 5/5。依赖审计、类型、lint、双路径构建和链接核对通过。根路径 Chromium 140/140，项目子路径 Chromium、Firefox、WebKit 420/420。逐份复核八组双语下载的来源摘要、科研文件结构及用电数值，新旧项目跨语言恢复 12/12。
- 本地证据 `website/.local-evidence/ak-meter-checks/`。仅合成工作流验收，未运行真实数据库核算，独立科研签审未评估。未推送、未触发远端 CI、未部署或归档。下一步 WEB-501 须另获推送与草案 PR 授权。

## WEB-201 / WEB-501 · 附加设备跨实验核查与单次读数来源

2026-12-20 UTC，本地分支 `codex/web-device-source` 基于 main `7cb5c2c22c986fa725c082acced35e03d68385ac`（核心 v2.6.6）。Quick Audit 和 Guided LCA 复用主表十进制区间检查。按设备、表号分组，缺编号或端点时提示漏查，未映射表号不跨行推断。重复、重叠、回退和间断仅供核对，不调整用量。设备有两种来源时可逐行选择，按原表行号保存到项目 v1 的可选设置。预览、方案对比、交接、恢复与导出使用同一有效来源。未变动核心计算、CLI、科研 JSON 字段、CSV 列或归档。

- [合成 AJ01—AJ06](../../website/tests/fixtures/AJ.csv) 在中英文工作流检出 P-A 的 AJ02/AJ03 重复 6 Wh、AJ02/AJ04 重叠 2 Wh 和 AJ04/AJ06 间断 5 Wh。P-B 的 AJ05 无跨表误报。AJ01 缺终值，水泵核查 5/6，仍可明确采用 5 Wh 净值。AJ05 净值缺测可取 6 Wh 差值。AJ06 实测 0 Wh。
- [校正步骤](../../website/README.md) 仅在副本改动 AJ03 和 AJ04 的水泵记录。六次处理用电 33、35、35、34、33、28 Wh，表观去除 27、30、36、35.85–36、30、33 mg。AJ03 目标 120 mg 对应 120/36 × 0.035 ≈ 0.11667 kWh。由下载的 Quick Audit 输入运行 `experimental_quality.py`，导回报告，再从 AJ03 进入 Guided LCA，运行 `workflow_state.py` 生成前景，核对目标映射 CSV。独立数值对照绝对误差上限 1e-12 kWh。
- macOS arm64，Python 3.11.15，Node 24.23.0。旧实现上新增的两个回归按预期失败，修复后通过。核心 706/706，网站 204/204，科研一致性 59/59，发布校验 5/5。依赖审计、类型检查、lint、双路径构建与链接检查通过。根路径 Chromium 138/138。项目子路径 Chromium、Firefox、WebKit 414/414。双语 AJ 的 8 组下载逐份比对源表及任务摘要、导出结构、数值和来源。三浏览器跨语言恢复旧版与新版项目 12/12，恢复后两个任务输入的字节摘要保持一致。
- 本地证据 `website/.local-evidence/aj-meter-source/`。仅合成软件验收，未写数据库，未进行独立科研签审。无推送、远端 CI 或部署。下一步 WEB-501 待另行授权后推送本地提交并创建草案 PR。

## WEB-201 / WEB-501 · 附加设备起止读数与覆盖核验

2026-12-20，分支 `codex/web-device-coverage` 从 main `170f05ab657f2703019dcf9e2bc965ddd0669746` 建立。本轮仅本地提交。沿用主表十进制求差、去除量、目标折算与计量范围规则。核心脚本、JSON 计算字段、CSV 列与历史归档未改。项目 v1 中分表配置可选，使用原表和输入摘要恢复，旧版报告不重写。

- [合成 AI01—AI06](../../website/tests/fixtures/AI.csv) 双语实测。目标为 160 mg 水相表观去除。AI02 水泵 1.009 − 1.005 kWh 得 4 Wh，每次 27 + 7 + 4 = 38 Wh，四次共 0.152 kWh。AI03 同表同笔只计一次，AI04 保留实测零。AI05 主表已含搅拌，水泵净值 5 Wh 与起止差值 6 Wh 相差 1 Wh，分别对应 0.156 和 0.160 kWh。AI06 净值缺测时仍为 null，明确选用起止差值时为 3 Wh。六次去除量分别为 38、40、42、39.9–40、40、41 mg。
- 删除净值列的副本仍可用起止读数折算。若漏选水泵，AI02 降至 0.136 kWh。两套隔离合成库副本用 openLCA 2.7.0 只读重算，中英文前景清单、连接报告和核算摘要逐份核对。6/7 与 7/7 均保留漏选提示，已连接 7/7 且用量一致 7/7 也只覆盖已声明交换。独立 Excel、关联报告及附加审核三种状态共 12 对贡献图 PNG、SVG 渲染一致。无原表记录或单位不明的设备仍须人工核实。
- macOS arm64，Python 3.11.15，Node 24.23.0。单测初稿的非空断言已按 lint 修正。核心 698/698，网站 201/201，科研一致性 59/59，发布校验 5/5，类型检查、lint、依赖审计及双路径构建和链接检查通过。根路径 Chromium 136/136，项目路径三浏览器 408/408。另测仅有起止列及优先净值两种来源 12/12，旧版与新版项目跨语言恢复 24/24。
- 本地证据 `website/.local-evidence/ai-device/`。合成案例仅核验软件行为，未使用真实研究数据库，未作独立科学签审。无推送、远端 CI 或部署。下一步 WEB-501 待维护者另行授权后推送并创建草案 PR。

## WEB-201 / WEB-501 · 分表查重与单次计量范围

2026-12-20，分支 `codex/web-device-meter-scope` 基于 main `81aeebf734d6a95d7b45b526be15b67f91237f33`。本地验收 DONE，网站未发布增量。未变更核心公式、CLI、清单列名、历史版本及归档。项目文件沿用 v1，表号列和行级例外均为可选项。

- [合成 AH01—AH06](../../website/tests/fixtures/AH.csv) 选净用电和 144 mg 表观去除目标。AH01 不同分表各 5 Wh 正常计入。AH03 同一 SP3 的 6 Wh 重复记录须先核实，选择共享读数后目标用电从 0.144 降至 0.120 kWh。独立通道可明确保留。AH05 净用电比起止差多 6 Wh，提示核对搅拌器。仅本行设为已含后从 0.164 降至 0.140 kWh，AH02 保持 35 Wh/次。表号缺失无法查重，仪器、时段和边界须人工核验。
- 中英文审核各保留 14 项缺口，六行去除量为 33、36、36、32.85–33、36、35 mg。AH04 泵为实测零，AH06 缺测仍为空。恢复项目后逐次交接，24 份目标映射表均与前景摘要、单次用电和折算结果一致。旧项目和新项目的跨语言恢复 12/12，手动映射与撤销例外等 6/6。
- macOS arm64，Python 3.11.15，Node 24.23.0。核心 698/698，网站 192/192，科研一致性 59/59，发布校验 5/5。首轮类型与 lint 问题已修正。AG02 精度回归暴露错误附带明细时可能漏拦，已显式检查错误状态并保留原断言。修正后类型检查、lint、依赖审计、双路径构建和链接检查通过，根路径 Chromium 132/132，项目路径三浏览器 396/396。
- 本地证据 `website/.local-evidence/ah-meter/`，含首次日志、逐项核验和交接。未运行真实数据库、独立科研签审或远端 CI，未推送或部署。下一步 WEB-501 需另获授权后进行草案 PR 验收。

## WEB-201 / WEB-501 · 多设备处理用电与催化剂复用依据

2026-12-20，分支 `codex/web-device-reuse`，基线 main `ec6c62229fcfbb74f8e313de243a6b4e5b48b5f6`。本轮仅获本地提交授权。网站未发布增量，不改变核心版本、计算公式、CLI、清单列名或历史证据。

- 用[合成 AG01—AG06](../../website/tests/fixtures/AG.csv)从双语数据工作台进入 Quick Audit，AG04 选 LOQ，目标 160 mg。审核报告仍有 13 项缺口，六次表观去除量依次是 38、40、42、31.84–32、31 和 0 mg。电表起止差值或净用量作为主读数，附加设备按每次 Wh 或 kWh 显式选择计量范围。AG02 独立搅拌时每次 32 + 8 Wh，总表已含时每次 40 Wh，均得到目标处理用电 0.160 kWh。制备用电另列。差值恰好等于追加量时提醒重复风险。已含设备合计超过主表时定位原行。独立设备缺测使合计缺测，实测零保留。功率估算不与主表叠加。
- 导回审核报告后，AG03 回收 0 mg、使用 4 次时要求核对末次循环、历史记录或情景假设。AG04 缺测另列。按同一目标比较，前驱体为 0.7619047619 g 与单次使用的 3.047619048 g。显示值取近似数，下载保留原精度。未推断损失去向，核验要求保留。来源沿用现有字段，研究项目仅新增可选设置。旧项目可恢复。
- macOS arm64、Python 3.11.15、Node 24.23.0。基线网站 179 通过，核心 691 项中 7 项缺少可选绘图依赖而跳过，隔离补齐 matplotlib 3.9.4 后核心 691/691。网站单元 188、科学一致性 59、发布校验 5 项通过。类型、lint、依赖审计、两条路径的 37 页与 18 对语言链接检查通过。根路径 Chromium 130/130，项目子路径 Chromium、Firefox、WebKit 390/390，含 AG 双语专项 16/16。32 份目标映射表均与前景文件摘要、原始清单和独立手算相符。
- 未启用新增设备时，双语两套历史合成输入的 32 份下载及本地结果逐字节一致。三浏览器双向切换和新旧研究项目恢复 12/12，保留原报告，重导 case.json 摘要一致。证据位于本地 `website/.local-evidence/ag-boundary/`，包括 CLI、浏览器下载、合成对照、截图和复核记录。本轮未运行真实 openLCA、独立科研签审或远端 CI。未推送、合并或部署。下一步由维护者决定是否进入草案 PR 验收。

## WEB-201 / WEB-501 · 多电表核查与催化剂处置缺口

2026-12-18，分支 `codex/web-meter-catalyst-review` 基于 main `34fe0af126419ca240236b9d834062a053bcdb90`。本轮授权到本地提交。保留科研算法、CLI、清单与导出契约，旧研究项目可用原表恢复。

- [合成 AF01—AF06](../../website/tests/fixtures/AF.csv) 用两块交替记录的表。编号列可自动识别或手选，候选不唯一时等待指定。正常核查 6/6，无跨表误报。复制同表区间后定位 AF02 和 AF04 的 36 Wh。清空 AF02 表号后显示 5/6 和第 2 行，可跳转查看。漏查提醒保留到导回报告后，用电量不作自动修正。
- Quick Audit 共 13 项缺口。AF02 每次表观去除 45 mg，135 mg 目标需三次。单次干基投入 300 mg、回收 180 mg、回收率 60%、未核清 120 mg。处置映射缺口从审查、交接、项目恢复延续到前景和背景核查。连接与用量均为 7/7 时仍需独立核实处置，不能将差量推定为排放。AF04 回收量缺测，AF05 实测零。仅同源同一行且催化剂列及单位相符时关联报告。
- 用历史合成 openLCA 输出在 360 px 下回放中英文 6/7 和 7/7，三个浏览器均保留提示。贡献图可选择原表及含两份报告的项目，核验前景 SHA-256 后显示单次质量和缺口。错配项目不带入，保留独立 Excel 绘图。英文提示改为按内容分行后，逐组复核 6 对 PNG 和 SVG，重编码同一 SVG 后像素一致，去掉提示的对照均不同。合成总值仍为 0.1116。
- macOS arm64，Python 3.11.15、Node 24.23.0。核心 674、网站 179、科学一致性 59、发布校验 5 项通过。类型、lint、依赖审计、双路径构建与链接检查通过。首轮根路径 122/126，AA04 的去除量选择器误匹配新增卡片，AC02 回退时两个提示同时占用紧急通告。限定摘要断言，将漏查汇总改为普通提示，保留阻断错误，定向 8/8。根路径 Chromium 重跑 126/126，项目子路径三浏览器 378/378，含双语 AF 专项合计 16/16。8 组下载及本地 CLI 输出的 40 份文件与上一版逐字节一致。随后仅调整图注分行并复核上述图像、网站单元、类型与 lint。
- 原始日志、首轮失败轨迹及复验记录保存在本地 `website/.local-evidence/af-review/`。本轮未新跑真实引擎或独立科学签审，未触发远端 CI、推送或部署。下一步由维护者决定。

## WEB-201 / WEB-501 · 方案对照与跨实验电表连续性

2026-12-18，分支 `codex/web-plan-meter-checks` 基于 main `90ae1ea17a62798d6070198ab33ebdd9af83fc8e`。本轮授权限本地提交。保留科研算法、CLI、导出、研究项目格式和独立核验要求。

- [合成 AE01—AE06](../../website/tests/fixtures/AE.csv) 以 160 mg 为目标，AE04 选择 LOQ。AE02 单次表观去除 40 mg，电表起止差值 0.028 kWh 与平均功率估算 0.030 kWh 分别得到 0.112 和 0.120 kWh。方案卡片并列对照同一原表、同一行和实验编号的已应用设置，可定位到审查记录。确认替换前保留原方案和报告，确认更新后拒收原前景报告。独立 JSON 不推断关联。
- AE03 的起止读数改为 18.435–18.464 kWh 后，选用电来源前即提示与 AE02 重叠 20 Wh、与 AE04 间断 20 Wh。复制 AE02 整段读数时提示重复 28 Wh。支持按电表编号分组；无编号列时按单表筛查。核对计量顺序、复位、换表与其他用途，不能直接推断重复计入。量值不自动扣减。
- macOS arm64、Python 3.11.15、Node 24.23.0。基线核心 674 项、网站 166 项通过。最终网站 174 项、科研对照 59 项、发布校验 5 项通过。类型、lint、依赖审计、双构建和链接检查通过。首轮根路径 120/122，双语 T04 在目标变化和旧报告错误同时出现时定位器命中两条提示。改为分别断言目标 45/46 mg、缺测和 SHA-256 报错，单独复测 2/2，根路径 Chromium 重跑 122/122，项目子路径三浏览器 366/366，含两种路径合计 AE 专项 16/16。
- 与上一轮线上样例对照，8 组浏览器下载与本地 CLI 生成的共 64 份文件逐字节一致。另核对原表及两种异常副本的 20 份导出、恢复历史项目 6 次，均一致。证据和首次失败轨迹保存在本地 `website/.local-evidence/ae-consistency/`。未运行真实数据库、独立科学签审或远端 CI，未推送或部署。后续按维护者授权推进。

## WEB-201 / WEB-501 · 电表交叉核验与研究项目恢复

2026-12-18，分支 `codex/web-meter-project` 基于 main `50392a8f0ac8e32b369e14b8ba98de3432691c81`。本轮授权到本地提交。未改核心、科研计算、既有输入输出结构、CI、版本标签及归档。

- [合成 AD01—AD06](../../website/tests/fixtures/AD.csv) 以 120 mg 为目标，AD04 选择 LOQ。原表去除量依次为 35、40、35、29.8–30、0、27 mg。按起止差值生成的中英文 campaigns.json、case.json、workflow.json、experiment-context.json 和目标映射 CSV，与上轮线上同输入的十份文件逐字节相同。
- 在副本去掉功率与时长，AD02 净用电改为 0.360 kWh，起止差值 42.154 − 42.118 = 0.036 kWh。预检显示 10 倍差异，目标用电 1.08 与 0.108 kWh。仅忽略浮点换算噪声，用户按设备精度、时段和计量范围确认来源。保持单一选源，不按两种读数叠加。
- 保存项目显式下载 `piezolca.research-project/1`，仅含同原表已应用的任务设置、补录、审批要求、报告及摘要。原表另存，各文件上限 1 MiB。恢复重读原始字节、还原列映射、重建输入并按原接口核对报告。两任务均通过后才更新。文件摘要不替代来源信任或科学审查。独立 JSON 草稿、批次及未应用编辑不在本次范围。
- 新会话换入同名异表时要求重新核验。恢复后补录 AD02 的 K02，拒绝旧报告，重新运行审查并由该实验继续 Guided LCA。两任务和报告再次保存、重载通过。另测中文保存、英文恢复，取消覆盖或摘要失败保留已有草稿。360 px 页面无横向溢出。恢复期间未观察到网络请求或浏览器持久存储写入。
- macOS arm64，Python 3.11.15、Node 24.23.0。基线核心 668、网站单测 161 通过。初次类型检查发现恢复任务类型推断过宽，已修复。混合单位单测初用严格相等比较 36 Wh 的浮点换算，按既有换算误差改为小数点后 16 位，实测零仍严格相等。最终核心 668、单测 166、科学对照 59、发布校验 5 通过。类型、lint、依赖审计、两种构建和链接检查通过。根路径 Chromium 118/118，子路径 Chromium、Firefox、WebKit 共 354/354，双语专项合计 8/8。
- 测试入口见 [网站说明](../../website/README.md)，本地日志与交接在 `website/.local-evidence/ad-project/`。只使用合成样例、浏览器和本地 CLI。本轮未运行真实数据库、独立科研签审或远端 CI，未推送、合并或部署。后续发布按新授权推进。

## WEB-201 / WEB-501 · 电表起止读数与实验背景

2026-12-18，分支 `codex/web-meter-context` 从本地 `07b16734660e32119d5806cffcd5c0c59de36430` 创建，包含上一轮未发布的电表补录。只变更网站、测试和文档。CLI、科研公式、原有 JSON 结构和映射 CSV 表头不变。

- [合成 AC01—AC06](../../website/tests/fixtures/AC.csv) 同时提供净用电、起止读数和功率。在 Quick Audit 选起止差值，AC04 选择低于 LOQ。六次表观去除量为 24、30、30、23.7–24、0、26 mg。AC02 从报告进入 Guided LCA，12.542 − 12.500 = 0.042 kWh。目标 90 mg 需处理 3 次，前景和下载的映射表均为 0.126 kWh，未叠加功率或净用量。
- 原表头、改名后的表头或已指定的起止列提示累计语义时，拦截把表底当作单次用量。360 像素宽度下删去净用量列，起始值改用 Wh，读数倒退时定位 AC02，修正后得到同一差值。计量时段、设备和换表需人工核对。
- 下载的 experiment-context.json 单独记录导入文件原始字节与任务输入的 SHA-256、条件来源列和选中实验。仅改变同名文件 AC02 的污染物、水基质、处理路线和 pH，旧记录对照指出 AC02 并提示重新核验。原审查报告、前景状态和合成连接报告均不能复用，七项目标用量保持一致。比较前仍需核验处理服务等价性。
- macOS arm64，Python 3.11.15，Node 24.23.0。核心 658 项、网站单测 161 项、科学对照 59 项、发布校验 5 项通过。类型检查、lint、依赖审计、两种路径构建与链接检查通过。首轮预览期间另一构建覆盖 dist，旧脚本 404 导致 5 项 WebKit 失败，另一次预览启动超时。改为串行验收，根路径 Chromium 116/116，项目子路径 Chromium、Firefox、WebKit 348/348。未放宽断言或增加等待时间。
- 证据在 `website/.local-evidence/ac-context/`，以 verified 目录的日志为准。仅合成数据及本地 CLI。未运行真实数据库、远端 CI 或独立科研签审，未推送、合并或部署。

## WEB-201 / WEB-501 · 实验补录与电表读数

2026-12-18，基于 main 的 `71fb644cc0255aeb4346d90f20b8ad1cf12b3c81`，本地分支 `codex/web-meter-supplement`。预览与补录共用来源行号，独立保留审查范围。电表模式只补空白，读数绑定原行、列和映射单位。原表不变，已有零值只读，空白不推算。导出沿用 quantity 和 source，保留原证据类别。未改科研公式、CLI、Schema、数据库和独立签审要求。

- [合成 AB01—AB05](../../website/tests/fixtures/AB.csv) 的 AB04 指定为低于 LOQ。中英文基线均复现打开 AB03 却预览 AB01。修正后 AB03 预览 22 mg，补入 29 Wh 后显示 0.029 kWh。再次确认，旧报告因输入 SHA-256 不同被拒绝。重新审计后仅消除处理电表缺测，核查项 9 → 8。读数依次为 25、38、29、28、0 Wh。表观去除量保持 18、25、22、17.88–18、25 mg。AB04 点值仍为空。
- 用 Guided LCA 下载的 AB03 案例运行 experimental_foreground.py，清单仅一条处理用电 29 Wh。目标 100 mg 对应 0.029 × 100 / 22 kWh。另用两个空白 kWh 单元格验证逐行补入 0.029 和 0。改选功率时使用原功率与时长，补录不叠加。
- macOS arm64，Python 3.11.15，Node 24.23.0。核心基线和复跑各 658 项，网站单测 157 项，科学对照 59 项，网站目录的发布校验 5 项。类型检查、lint、依赖审计、两种路径构建与链接检查通过。根路径 Chromium 112/112，项目子路径 Chromium、Firefox、WebKit 336/336。双语下载对照中仅 AB03 的处理电表 value 与 source 改变。另核对 72 份 AA 和 Z 历史输入，字节一致。
- 证据在 `website/.local-evidence/ab-meter/`。本地候选，未推送、合并或部署。合成测试不代替科研签审。未执行远端 CI 或真实数据库核算。

## WEB-201 / WEB-501 · 处理用电来源与出水限值

2026-12-18，基于 main 的 `985b5744c4d7c5d453990fd9d02282548e40ad4b`，分支 `codex/web-meter-limits`。本地验收完成。仅网站输入、反馈、回归和文档。参考 PR #31 的用电字段与铭牌约定，未整合其余改动。核心、CLI、Schema 和独立签审要求不变。

- [合成 AA01—AA05](../../website/tests/fixtures/AA.csv) 的 AA02 每次表观去除 24 mg，96 mg 对应 4 次。电表与功率法单选，分别生成 quantity 或 power 与 duration。42 Wh × 4 对应 0.168 kWh，120 W × 30 min × 4 对应 0.240 kWh，制备用电 0.021 kWh 单列。电表缺测不回填，实测零保留。铭牌按情景处理。
- AA04 副本的出水浓度为 `<0.05` mg/L。按原始依据选择 LOD 或 LOQ，保留正限值和 null。Quick Audit 逐次导回 18、24、32、18.95–19、20 mg。直接用 Guided LCA 复验 AA04 时保留区间，目标次数为空。没有强行折算。双语混合样本另验限值类型、缺测与零、语言切换后重开记录。
- macOS arm64，Python 3.11.15，Node 24.23.0。核心基线及最终各 652 项、网站单测 155 项、科学对照 59 项、Pages 发布校验 5 项均通过。类型、lint、依赖审计及两种路径构建与链接检查通过。根路径 Chromium 108/108，项目路径 Chromium、Firefox、WebKit 324/324。逐份核对 16 组双语下载与本地报告、8 份限值前景。旧版 Z 系列 24 份输入摘要保持一致。
- 首轮专项误读输出字段，改按阶段与能量单位检查唯一一条处理用电。首轮根路径 S01 双语在改正单位后确认勾选意外重置，下载超时。缩小重置范围后原测试步骤通过。360 px 英文限值选项已缩短。证据在 `website/.local-evidence/aa-meter-limit/`。未运行真实数据库或独立科研签审。未推送或部署，后续跨平台 CI 需另行授权。


## WEB-201 / WEB-501 · 回收量补录单位与干基质量预检

2026-12-17，基线 `main` 的 `3d82004407c8f3077c9f3ab3c7325ec789bfbccf`，本地分支 `codex/web-recovery-balance`。仅网站、测试和文档。保留 CLI、科学公式、JSON 字段和 Guided LCA 契约。

- [Z01—Z05 合成表](../../website/tests/fixtures/Z.csv) 在旧版复现两个问题。Z05 的回收超量到本地审查才发现。Z04 手动补录固定用 mg，与原列 g 不同，触发 `unit_mismatch_no_aggregation`。
- [Quick Audit](../../website/src/lib/workflows/table-input.ts) 在单次干基、无中途补投的条件下对比克数，沿用核心相对容差 1e-7 和绝对容差 1e-12 g。Z05 投入 400 mg、回收 460 mg，提前显示超出 60 mg 并阻止提交。点击定位后修正为 360 mg，保留原始值和修正来源。本地审查得到 30 mg 表观去除量。
- 修正 Z05 后，Z04 从缺测补入 185 mg，导出 0.185 g。与原表直接填 0.185 g 的计算、统计、缺口清单一致，保留不同来源。缺口 10 → 9，仍需校准、处置、去向、独立性和分布依据核验。五次表观去除量为 20、21、36、24、30 mg。Z02 保持零。旧报告不能复用。
- macOS arm64，Python 3.11.15、Node 24.23.0。核心基线和最终均 646 项通过。类型、lint、依赖审计、153 项单测、59 项科学对照均通过。两种路径各 37 页链接检查通过。根路径 Chromium 104/104，项目子路径 Chromium、Firefox、WebKit 共 312/312。双语 24 组下载与审查报告逐份核对，另用核心 CLI 检查 6 组质量边界。首轮新增测试漏写脚本扩展名、类型检查和 lint 问题均修正后复测。
- 证据在 `website/.local-evidence/z-recovery/`。本轮只做本地提交，未推送、部署或运行真实数据库，未替代独立科研签审。后续推送和草案 PR 另行授权。

## WEB-201 · Quick Audit 回收记录、证据映射与逐行补录

2026-12-17，基于 `main` 的 `0b921acd0e6aac1aa05224e66ee62492ac1128b8`，本地分支 `codex/web-audit-recovery`。范围为网站、测试与文档。未改核心科学公式、CLI、报告格式或 Guided LCA 用量契约。

- 从[合成 Y01—Y05](../../website/tests/fixtures/Y.csv)导入干基回收量、去向、地点、日期或时段和校准记录编号。按任务提示未使用列。导回匹配报告后可从原表进入[逐行补录](../../website/src/components/AuditEntry.tsx)，保留审查范围，优先采用来源值。取消不更改原报告，应用不同输入后旧报告失效，需重新本地审查。
- 保留零值、缺测及手动回收量来源。合成案例中 `stored` 映射为留存，未自动确认校准、处置过程、独立性、分布依据或有效使用次数。手动选择处置去向不代表已完成处置映射。
- 中英文使用网页导出文件运行现有 `experimental_quality.py` 并导回。未映射五列的输入与旧样例逐字节一致。恢复四列并逐行补录校准编号，结果与五列自动继承一致，缺口 29 → 10。回收量依次为 230、0、270、缺测、320 mg，表观去除量保持 17、22、30、18、17 mg。另将 Y03 五项留空后补录，确认语言切换保留。Y03 继续 Guided LCA，双语 case、workflow、foreground 及目标映射 CSV 分别与改动前一致。
- macOS arm64，Python 3.11.15、Node 24.23.0。核心 643、网站单元 151、科学一致性 59、发布校验 5 项通过。已修复标签关联和测试文本读取的静态检查问题。根路径首次 Chromium 98 项通过，4 项失败。收窄确认重置范围恢复 S 系列单位冲突聚焦顺序，T 系列负值与零去除量断言改为仅允许补录并禁止 Guided LCA 折算。S、T、Y 双语专项复测 6/6，根路径重跑 102/102。项目子路径 Chromium、Firefox、WebKit 各 102/102。两种路径均通过 37 页链接检查，类型和 lint 通过，依赖审计 0 项漏洞。
- 本地证据在 `website/.local-evidence/y-audit/`，包括首轮失败日志、下载文件、CLI 报告及各路径回归记录。本轮未推送、合并或部署，未执行真实数据库核算或独立科研签审。后续远端验收另行授权。

## WEB-201 / WEB-202 · 模型差异诊断与证据缺口分类

2026-12-16，基于 `main` 的 `1c233fb9c920763e62d202d45d1e7fb197fe80d9`，本地分支 `codex/web-review-diagnostics`。本轮只改网站、测试与文档，不更改核心计算、报告格式、核验容差或图件导出契约。

- [用量诊断](../../website/src/components/AmountReview.tsx)复用既有核验结果，展示目标、模型、差值、相对偏差及原始来源。相对偏差仅对正目标计算。X04 两种语言下，100 mg 目标对应 0.10 kWh，模型 0.15 kWh，差值 +0.05 kWh，偏差 +50%。连接 7/7、用量一致 6/7。错配报告不显示用量诊断，可对照完整 SHA-256。合成边界回放确认零目标不显示百分比，缺测量不当作零。
- [逐次审查](../../website/src/components/AuditSummary.tsx)按字段和状态索引实验缺口，按实验编号去重定位，单独核查跨实验事项。X01—X06 表观去除量 18、21、32、20、24、16 mg，报告 34 项缺口分为五组各六项和四项共享记录。保留原始 JSON，X03 不进入等体积折算，X04 可继续 Guided LCA。
- macOS arm64，Python 3.11.15、Node 24.23.0。核心基线 619 项，网站单元 145 → 147 项，科学一致性 59 项。类型、lint、依赖审计、根路径和项目子路径构建与链接核对通过。修正首次静态检查的非空断言、列表键注释位置和测试正文读取。双语三浏览器专项 18/18，根路径 Chromium 100/100。项目子路径 Chromium、Firefox、WebKit 各 100/100。
- 提交对应日志、合成数据回放及截图留在本地 `website/.local-evidence/review-diagnostics/`。本轮没有远端操作、生产部署、真实研究数据库改动或科学签审。后续若与其他用电或绘图分支整合，须重新核对核验状态、来源提示和导出警示。

## WEB-501 · X01—X06 分列体积和绘图报告核验

2026-12-16，基于 `main` 的 `fdba424cb0c5baff59a4c3c5a53bd157b304e2b8`，分支 `codex/web-model-snapshot-volumes`。仅本地提交。未推送、合并或部署。

- [合成 X 表](../../website/tests/fixtures/X.csv)在两种语言中完成预检和真实 Quick Audit 脚本回读。X03 进水 2 L、出水 1.8 L，水相表观去除量从误用共同体积的 30 mg 更正为 2 × 25 − 1.8 × 10 = 32 mg。六行依次为 18、21、32、20、24、16 mg。缺测的已选出水列不可静默回填。Guided LCA 保持等体积契约，X03 不进入该折算，X04 可继续。
- X04 对应 100 mg 目标。openLCA 2.7.0 隔离合成库，处理用电分别为 0.10 与 0.15 kWh，系统 UUID 相同。Excel 和核算 JSON 更新后，旧连接报告曾误报 7/7 用量一致。新实现按核算时重新读取的连接报告摘要核对。旧报告显示不匹配，缺少摘要时显示未核验，换入对应报告后显示 7/7 连接和 0.15 对 0.10 kWh 的用量冲突。两种语言分别检查独立上传、原模型、旧报告、无摘要和新报告的 PNG 与 SVG。数值仅为合成对照。模型摘要覆盖产品系统与所读过程，不能替代完整数据库溯源或科学签审。
- macOS arm64，Python 3.11.15、Node 24。核心 617 → 618 项，网站单元 137 → 139 项，科学一致性 59 项通过。类型检查、lint、依赖审计和双路径构建、链接检查通过。初次类型检查的 JSX 标签错误已修复。根路径 Chromium 首轮中英文 S 系列修正单位后确认框重置，焦点回归已修复。子路径三引擎首轮 293/294，Chromium 中文 U02 在连续第 11 次下载等待 SVG 超时。已将新旧报告与工作簿切换拆为独立会话，保留各下载断言。复测使用 `npm run test:e2e`，根路径设置 `SITE_BASE=/` 并指定 `--project=chromium`。原始轨迹、最终运行与提交对应记录保存在本地 `website/.local-evidence/x-model/`。
- 实现提交 `680b248ee541` 的根路径 Chromium 100/100、提交后项目子路径 Chromium、Firefox、WebKit 各 100/100。上轮原始错配文件亦在双语页面显示未核验。验收期间主分支更新至 `fa2a2486b96446afc4580faa8557468ca1b11ad5`，本地任务分支保留双方开发记录并整合映射评审观测值类型检查。后续复验按整合提交单独记录。
- 后续整合时核对其他未合并分支对表格预检与绘图来源的变更。远端 CI 未运行，正式发布和归档未授权。

## WEB-202 · 计算设置标签唯一性

2026-12-16，本地基线 `fdba424`。在公开 U02 工作簿的 Calculation setup 同一行中重复填写 Amount，交换 1 和 2 service 的先后顺序，旧版会把同一个 0.08282 合成分结果读成两个目标点。过程贡献图和目标比较现共用[设置值读取函数](../../website/src/lib/io/contributions.ts)，取值前确认所需标签所在行和行内位置均唯一。保留可空的参考过程地点和无关备注。

[回归](../../website/tests/plot-source.test.ts)覆盖冲突值两种顺序、同值重复、产品系统、影响方法及可空地点。两份冲突工作簿均被两个入口拒绝。中英文界面换件失败时保留上一份有效图件，重新载入原件后 U02 仍为 0.08282，连接核对 7/7。三份 N17 和两份 U02 工作簿的解析结果与基线一致。修复只涉及网站导入与提示，既有导出图件不会自动重验。

## WEB-501 · 计算器加载期间的编辑与语言切换

2026-12-15，本地整合基线 `a05f9ab` 保留 PR #30（`a2c55db`）和表头校验（`ea36dd5`）。原换算页回归在 macOS WebKit 正常加载时 12 次通过。暂停计算器脚本、在原生表单中编辑后恢复加载，换算、用电、去除量三个页面均复现了中文切换后草稿被默认值覆盖。去除量示例还会在接管时覆盖用户输入并生成示例报告。上次 Linux WebKit 的失败没有录制轨迹，尚不能确认时序相同。

[计算器](../../website/src/components/Calculator.tsx)首次挂载时沿用制备页读取原生控件的机制。已清空的可选量保持为空，未确认的功率或观测依据仍阻止计算。只有未经修改的去除量示例会自动显示报告。未更改公式、单位表、导出格式或核心代码。[浏览器回归](../../website/tests/e2e/tools.spec.ts)共用脚本延迟控制，复核 0.25 kWh 换算 250 Wh、250 W × 2 h 得 0.5 kWh、2 L × (18 − 6) mg/L 得 24 mg，96 mg 目标需 4 次。缺少实测用电时服务用电保持 null。三种本机浏览器的四类计算器专项共 12 项通过。失败时保留 Playwright 轨迹供后续 CI 排查。

## WEB-202 · openLCA 工作簿必需列唯一性

2026-12-15，本地基线 `acf99bd`。公开 U02 的 Impacts 表中，若第一列与原件一致，后一列同名的 Result 或 Impact category UUID 与之冲突，过程贡献图仍会显示来源相符，目标比较也会采用第一列。两个入口现共用[合计读取](../../website/src/lib/io/contributions.ts)，要求结果、类别 UUID、名称和参考单位列分别唯一。直接贡献表复用三项类别列检查。导入失败时保留先前工作簿并提示表头重复。

[单元回归](../../website/tests/plot-source.test.ts)涵盖冲突列两种顺序、同值重复、无关附加列与空列。原 U02 仍为 0.08282 合成分、来源相符 7/7。四份结果或 UUID 列冲突副本在绘图与目标比较入口全部拒绝。未更改科研计算、数值容差或缺测规则。已导出图件不会自动重验，遇到同名列须回查原始导出。

## WEB-201 / WEB-202 · 有效使用次数与模型用量

2026-12-15，基于 `acf99bddbd313f074c636992c408dd665d6a27c0` 建立 `codex/web-model-amounts`。授权止于本地提交。表格和 Quick Audit 交接按所选行带入 `effective_uses`，缺测提示默认 1，无效值须纠正，变更后重新确认。保留 scenario 分类，原有核心前景公式、映射 CSV 与独立 Excel 绘图入口不变。

V21 为 24 行合成 CSV 的第 21 行。每次 2 L × (18 − 6) mg/L = 24 mg，目标 96 mg 对应 4 次处理。投加 0.2 g，干产量 4 g/批，前驱体 12 g/批。有效使用 4 次时前驱体需求为 0.6 g，改为 1 次时为 2.4 g。中英文均经 Quick Audit、Guided LCA、前景报告和目标映射表实测。只读核对隔离的 openLCA 2.7.0 合成产品系统，1 service 对应本例 96 mg，制备批次按 0.0002 kg ÷ 0.004 kg/批 = 0.05 批独立计算。保留旧模型重新出具报告后，连接 7/7，用量 3/7 一致，前驱体、制备用电、洗水和内部干催化剂均提示差异。贡献图保留 7/7 并标明用量不一致。服务等价性和科研适用性须人工复核。

本地证据见忽略目录 `website/.local-evidence/v21/`。macOS、Node 24.23.0、Python 3.11.15。核心 611 项、网站单测 132 项、科学一致性 59 项和发布门槛 5 项通过。类型检查、lint、根路径与项目子路径构建和链接检查通过。根路径 Chromium 93 项、项目子路径 Chromium、Firefox、WebKit 合计 279 项通过。复现入口为 `tests/test_foreground_links.py`、`website/tests/e2e/workflow.spec.ts` 中的 V21 及 `website/tests/plot-source.test.ts`。无远端 CI、真实实验独立复验或科学签审。

## WEB-202 · 过程贡献图的类别完整性

2026-12-15，基于 PR #29 的 `fa16074e`。在合成 U02 工作簿副本的 Impacts 表增加一个类别，直接贡献表与计算 JSON 不变，原核验仍显示来源相符。现将合计行数与直接贡献类别数、核算类别数对照，再沿用按 UUID 逐项核对的逻辑。允许排序不同，保留 Excel 单独绘图、原有容差与零值规则。对既有图件存疑时请用原件重新核验并导出。

## WEB-201 / WEB-202 · 首次导入与过程贡献图来源核对

2026-12-14，基于远端 main `faf8cdf490ff47935a187079047fab5c8323ffdc` 建立 `codex/web-plot-source`，仅本地候选。保持核心 Skill、科研公式、现有输入输出和历史归档。未推送、合并或部署。

工作流组件就绪前禁用选择和下载，读入时暂停下载。核对本地文件名、总数与前六个编号。保留坏文件报错时的原输入，手改时移除文件标记。用[合成 U 系列](../../website/tests/fixtures/u/README.md)复验，U04 的定量限和 U03 的独立电表读数已在测试 JSON 中明确给出，本轮未增加 CSV 转换规则。四条一起导入后下载字节相同，本地 Quick Audit 复核为 18、24、6 mg 和 29.76 至 30 mg 区间。

过程贡献图可单独读 Excel，也可另选前景清单、连接报告及只读核算 JSON。[核对逻辑](../../website/src/lib/io/plot-source.ts)以原始前景 SHA-256、交换键、报告间系统 UUID、工作簿系统名、方法、参考量、指标、过程 UUID 及逐项贡献做一致性检查。贡献值相对容差 1e-9，零值必须精确对应。单次核验覆盖当前工作簿全部直接贡献指标，切换会重算。Excel 没有产品系统 UUID，报告仅为导入快照。服务与功能单位是否等价、数据库与科研适用性须人工审核。PNG、SVG 标明状态，SVG 增记核验摘要。上游树与多工作簿趋势图标为未核验。

实测复用上次隔离 openLCA 2.7.0 合成数据库导出的 U02 两份工作簿和报告。中英文从原始 CSV 另取三条确值，导回审查后从第二条继续建模，重算的前景文件分别与对应原件逐字节相同。60 mg 目标下漏连 3 L 废水的模型为 6/7、0.07082 合成分，补齐后 7/7、0.08282 合成分。错配、换件、独立上传、PNG 柱色及 SVG 总值和摘要均有[双语回归](../../website/tests/e2e/source.spec.ts)。未使用真实科研库。

基线核心 605 项及网站 125 项通过。两种语言在旧构建上均复现了未初始化即可选文件。新增绘图用例首轮定位清除按钮时也匹配到文件控件，改用按钮名称后三浏览器 12 项通过。首次快速导入专项 Chromium、Firefox 每种语言各 4 次，共 16 次通过。

本地 Python 3.11.15、Node 24.23.0。核心 605 项、网站单测 129 项、科学对照 59 项、发布保护 5 项全部通过，静态检查、lint 和 npm audit 通过。根路径 Chromium 91 项、项目路径三浏览器共 273 项通过，两种路径各检查 37 页、18 对语言页面及 58 个外部目标。提交后的构建证据保留在本地 website/.local-evidence/u。下一步如获授权，按本分支提交逐项验收推送和草案 PR 两组 CI。

## WEB-201 · Firefox 取消交接与失败轨迹

2026-12-14，PR #28 基线 `f642c81536c7a2fd5ac4ab272758793466c5e445`。两组网站 CI 的首次运行与各一次重跑均在 Firefox 中文 T01—T05 用例超时。PR 首次日志显示取消后任务选择框仍隐藏。原测试只核对报告条目数，准备表单打开时隐藏的报告仍在页面中，条目数无法证明已返回。旧运行未保留浏览器轨迹，无法确认是否由 Firefox 原生校验弹层拦截点击。

保留替换确认框的必填约束，使用可读的行内错误和焦点提示。取消后焦点回到原实验的交接按钮。测试通过一次正常点击核对表单移除、任务区可见、原报告内容、草稿与审批设置，再走确认替换流程。未提高超时、重试点击或更改科研计算。工作流浏览器测试仅在失败时保留 Playwright 轨迹，网站 CI 失败时仅上传轨迹 ZIP，保留 7 天。

本机原用例通过，未复现原 CI 超时。用增强断言测试原构建时，两种语言均因缺少行内提示失败，两个轨迹 ZIP 完整可读。修复后 Firefox 中英文各 6 次通过，成功用例无轨迹残留。复验命令见 [website README](../../website/README.md)，本机日志见 `website/.local-evidence/continuity/cancel/`。

本机键盘取消双语通过。核心 605 项、网站单测 125 项、科学对照 59 项、发布校验 5 项、根路径 Chromium 87 项及项目路径三浏览器 261 项全部通过。两条路径均核对 37 页、18 组双语页面，8 组合成输入与历史原件逐字节一致。授权范围为原分支推送与草案验收，不合并、不部署。

## WEB-201 · 从 Quick Audit 原始记录继续 Guided LCA

2026-12-14，从 `main` 的 `2fcd2142da04f51e5b6287c90537db083dbbed51` 建立本地分支 `codex/web-audit-continuity`。上轮走查切换语言再应用同一配置时，行号和缺测注释随界面翻译，导致输入摘要变化。现在把来源注释语言随表格配置保存在当前标签页。重新生成后仍逐字节比较，输入变更会清除对应报告，导回旧报告仍拒绝 SHA-256 不匹配。

选中全部实验时可定位异常行，预览不会缩小选择。保留主线十进制差值和零去除输入导出。Quick Audit 按明确标为缺测的观测定位原实验，不增加缺口计数。仅在本标签页可以追溯原表、编号集合匹配且报告有确定正去除量时提供逐次交接。手改输入解除关联。使用原行、映射、单位和研究参数，重新核对制备条件，替换既有 Guided LCA 草稿需确认。前景用电缺测说明取自通过哈希核验的前景文件。

合成样例 [T.csv](../../website/tests/fixtures/T.csv) 和[双语回归](../../website/tests/e2e/workflow.spec.ts)模拟五次独立实验。按 0.75 L × (32 − 出水浓度) mg/L 手算，T01—T05 依次为 18、−3、0、15、12 mg。实际运行 experimental_quality.py 得到相同结果，30 条缺口中每次各 5 条，另有跨实验 5 条。T04 功率缺测，T05 为明确输入的情景零值。workflow_state.py 对 T04 的 45 mg 目标运行前景阶段，3 次运行，进出水各 2.25 L，前驱体 0.9 g（绝对误差小于 1e-12 g），处理电量为空。两种语言的 campaigns.json 与 case.json 分别和换语言重新应用后、上轮走查同语言原件逐字节一致。

本地核心 605 项、网站单测 125 项、科学对照 59 项、Pages 发布校验 5 项通过。根路径 Chromium 87 项，项目子路径 Chromium、Firefox、WebKit 合计 261 项均通过。两种路径各核对 37 页和 18 组双语链接。类型检查、静态检查和依赖审计通过。额外使用八行合成表核对记录乱序、同名异表、取消和手工编辑后的来源解绑。日志与下载留在本地 `website/.local-evidence/continuity/`。未推送或部署，未执行真实数据库核算或独立科研签审。

## 跨单位浓度预览和引导建模

2026-12-14，基线 `8f300b3`。工作台按十进制位对齐已校验的浓度数值，再判断进出水差值。基于公开 R01 记录的[双语浏览器回归](../../website/tests/e2e/workflow.spec.ts)核对表格预览、下载原始单位及本地前景 CLI 的零去除结果。科学对照由原脚本刷新，仅实验前景脚本摘要变化。输入格式与来源保留，尚未部署。

## WEB-201 · 工作流单位核对与 Quick Audit 逐次审查

2026-12-13 从主分支 `c645945d1efa754a9dc527d9e151c65c11cd25e1` 建立 `codex/web-audit-preview`，范围限本地网站候选。表格转 Quick Audit 或 Guided LCA 时识别明确单位后缀，对照原始列名与映射名。冲突项需改正或逐项确认，改列或改单位后重新核对。首条选中记录复用现有换算、表观去除和用电入口，保留原单位和原值。列名只提供提示，不能证明功率来自实测。

Quick Audit 仅展示通过原有格式和输入 SHA-256 核对的本地报告。按实验编号归组，另列跨实验事项，区分零、区间与不可用值。无法可靠分组时提示查阅原始 JSON。未改核心、导出契约或科研签审状态。

合成回归 `website/tests/fixtures/S.csv` 记录三次 500 mL 实验。原版双语测试复现默认 L 与 mL 不符。改动后取 40 mg/L 进水和 10、12、8 mg/L 出水，实际运行 experimental_quality.py 得到 15、14、16 mg。首行 0.06 kW × 0.5 h 得 0.03 kWh。报告有 19 条缺口，每次 5 条，另有 4 条跨实验事项。中文输入与报告逐字节匹配原始走查中正确选择单位的文件。

本地首轮核心 596、网站单测 110、科学一致性 59、发布校验 5、根路径 Chromium 81、项目路径三浏览器 243 项通过。调整摘要排版并增加错报告保留检查后，双语三浏览器专项 6 项通过。日志、下载和交接见本机 `website/.local-evidence/audit/`。未推送、未部署，未执行真实数据库核算或独立科研签审。

## 多过程绘图 · 本地候选

基线 `c645945d1efa754a9dc527d9e151c65c11cd25e1`，分支 `codex/web-process-colors`。八过程合成工作簿在中英文页面均复现只有六色。保留前六色，按 OKLab 色差扩展至 80 个色值。同一工作簿先按列为 UUID 建表，柱状图、玫瑰图和雷达图均按 UUID 取色。雷达图调换选项保留过程颜色，线型和标记仍区分选项位置。负贡献继续用红色，玫瑰图另加斜纹。上游树没有过程 UUID，桑基图按树节点独立分配，未分解余额保留灰色。折线图表示处理目标，没有过程分色。跨文件不按名称推断同一过程，长表须结合标签和编号阅读。

新增回归见 `website/tests/plotPalette.test.ts` 和 `website/tests/e2e/process-colors.spec.ts`。覆盖 80 列、超过 80 个节点的分层树、同名不同 UUID、调换雷达过程、双语 SVG 与屏幕序列化结果及 PNG 像素。未改变科学计算和工作簿格式。仅本地验证，未推送、部署或发布。

## v2.5.0 · T-805 网站构建依赖

整合主分支 `7cdc445` 和候选 `a93a3dc`，保留 PR #25 的图表下载及用户批次原文件的二进制下载。两条路径共用文件名检查和下载逻辑。

SVGO 4.1.0 和其下的 css-select 6.0.0 依赖 css-what 7。将 npm 覆盖限定在 SVGO 子树，锁定 css-what 8.1.0。项目沿用 Node 24 与 Astro 7。干净安装后 `npm audit` 的中等风险项从 4 降到 0，五种常用选择器的 SVG 优化输出与原版一致。上游支持修复版本后，移除覆盖前需复核依赖树、审计、SVG 输出和双路径浏览器测试。

## 双语绘图配色

分支 `codex/web-plot-palette` 从 `7cdc4451dfe1c6714ba849e4dd2730d45c6fdde7` 开始，仅调整五种图表的显示和图片配色。内联色值集中在 `website/src/components/plotPalette.ts`，不依赖页面样式。柱状图与玫瑰图按同一工作簿的过程列顺序分配六色，长表循环使用颜色，识别过程以名称和编号为准。负贡献用红色，在玫瑰图中另加斜纹。雷达图用蓝橙两组线型和标记，桑基图保留灰色未分解余额。无计算、数据契约或版本变更。

双语 N17 检查覆盖柱状图与玫瑰图的颜色对应关系、PNG 取样与 SVG 颜色一致性、数值及来源摘要。初测 Chromium 78 项及带可选绘图依赖的核心 595 项通过。首次三浏览器测试中，Firefox 双语柱状图在下载后执行 locator.evaluateAll 时崩溃。改为直接从下载的 SVG 提取非零柱的颜色与顺序，对照 PNG 像素，保留下载后换表和语言切换断言。Firefox 专项复测 6/6 通过。最终构建与三浏览器验收记录留在 `website/.local-evidence/palette/`。本轮仅本地提交。

## openLCA 双语绘图发布候选

本次绘图整合基于 `4b98fe9aa8994ce4a1dabec0b903c047c2f3e840`，目标分支基线为 `6b15ebef2f398839d3e23cf122050ecb93fbf0f6`。工作流和工作台通过新标签页打开绘图，原标签页保留本地草稿和导入数据。三个绘图页面共享导航。柱状图、雷达图和玫瑰图使用直接过程贡献表，折线图使用多份同设置的 Impacts，桑基图使用独立上游树导出。五种图提供 PNG 及含构建和来源标识的 SVG。

贡献表在替换前核对初始显示指标的总值、单位和逐行贡献。三页读取新文件时暂停图片下载。折线图对同名但 UUID 不同的指标提示冲突。新增双语与三浏览器回归覆盖草稿保留、图表源文件一致性、坏表替换与绘图入口互链。原始样例来自下文各轮合成核算。

维护者授权范围为本次网站绘图更新的推送、PR、核验后合并及本次合并提交的 Pages 部署与验收。各阶段按实际检出核验，发布时传入完整合并 SHA。工作树内 `website/.local-evidence/release/` 保留验收与交接记录。

## openLCA 过程贡献雷达图与玫瑰图

本地分支 `codex/web-polar-plots` 基于桑基图候选 `18e4f658b9ca73ea85d69a870632c4afb0d53865`。在 `data/contributions/` 与 `zh/data/contributions/` 导入 openLCA 2.7 英文原生工作簿后，可切换柱状图、雷达图和玫瑰图。页面还提供折线图与桑基图入口。原生输入、直接贡献与总值核对、构建 SHA 和下载沿用已有绘图入口。

雷达图默认选择前八项以内的指标，按各自的 Impacts 总值将过程直接贡献换算为占比。选择 3–8 轴、1–2 个过程，轴范围固定 0–100%。存在负贡献或总值非正时，提示对应指标。玫瑰图按原工作簿过程列顺序等分圆周，每个扇区半径取该列贡献绝对值相对最大绝对值之比的平方根，面积与绝对值成比例。负值带符号与斜纹，零值保留原位置，全零时所有半径均为零。两种图都对未填贡献报错。图底数据表和 SVG 元数据记录换算依据、原始数值与来源。绘图检查沿用下文 scientific-visualization 规范。

[四指标样例](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/7cdc4451dfe1c6714ba849e4dd2730d45c6fdde7/website/public/n17-polar.xlsx)取自隔离的 N17 合成数据库副本，openLCA 2.7.0 运行 1 service（90 mg）并用 ResultExport 原生导出。N 原值为 0.116448。A、B、C 是专供图表验证的虚构指标，分别采用单一合成标记物、单位表征因子。电力、前驱体、废水、供水的需求量依次为 0.15 kWh、0.0018 kg、4.5 L、4.524 L。对应顺序下每单位需求的标记物系数 A 为 1、40、0.03、0.005，B 为 0.2、60、0.001、0.05，C 为 0.9、5、0.002、0.03，得到各自总值 0.37962、0.3687、0.28872。各轴分母独立。站点检查按 SHA-256 固定示例。

[数值测试](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/7cdc4451dfe1c6714ba849e4dd2730d45c6fdde7/website/tests/polar.test.ts)及[双语浏览器测试](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/7cdc4451dfe1c6714ba849e4dd2730d45c6fdde7/website/tests/e2e/polar.spec.ts)覆盖指标选择、工作簿下载再导入、过程身份、负数和缺失语义、切换语言、扇区面积与下载图片。原生脚本、复算记录、预览图片和最终验收在本工作树 `website/.local-evidence/polar/`。授权到本地提交，下一阶段需按维护者的提交授权推进。

## openLCA 上游贡献桑基图

本地分支 `codex/web-native-sankey` 基于折线图候选 `1aebdc3cdb8413de097a54d66856b2ac0632f9fe`。从贡献图或折线图进入双语 `data/sankey/`。选择 openLCA 2.7 贡献树原生导出的 Excel，或载入[合成示例](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/7cdc4451dfe1c6714ba849e4dd2730d45c6fdde7/website/public/n17-upstream.xlsx)。工作表中的层级列、行号决定父子路径，当前层仅绘制直接子行的累计贡献。直接贡献、正负小计和跨导出边界的未分解余额分别标识。原表空白保留，同一过程在不同路径上的出现分别读取。需求量保留原始单位；带宽统一使用当前指标单位。支持 1 MiB 以内的工作簿和每层最多 80 条非零流带。

示例来自独立 N17 合成数据库副本，用 openLCA 2.7.0 SystemCalculator 对 1 个服务（90 mg）重新核算，使用其贡献树页面同一 UpstreamTreeExport 导出器，最大深度 8、贡献阈值 0。处理层四条分支的合成为 0.116448 合成点；其中制备为 0.044448，可展开为用电 0.030、前驱体 0.0144 与供水 0.000048。处理层另有用电 0.045。制备层与根层的同名用电来自不同工作簿行。原生导出、省略分支、空白、零、负值与无效层级有[解析测试](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/7cdc4451dfe1c6714ba849e4dd2730d45c6fdde7/website/tests/upstream.test.ts)；[双语浏览器回归](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/7cdc4451dfe1c6714ba849e4dd2730d45c6fdde7/website/tests/e2e/upstream.spec.ts)覆盖下载再导入、钻取、语言切换及两种图片导出。源工作簿 SHA-256 固定在站点构建检查中。导出的 SVG 记录源哈希、行号与构建 SHA。

原生计算脚本、数据库副本、测试与交接记录保留在本工作树 `website/.local-evidence/sankey/`。授权至本地提交。后续图型为雷达图和玫瑰图，分别需要明确多指标的归一化依据和角度分组含义。

## openLCA 处理目标折线图

本地分支 `codex/web-target-trend` 从柱状图候选 `877c0218106421ce236d4e7f8a8e7df2198e6d2f` 开发。两种语言从工作流或数据工作台进入绘图，再选择折线图，也可直接访问 `data/target-trend/` 和 `zh/data/target-trend/`。可载入 N17 示例或选择 2–20 份原生工作簿。自有文件须填写每参考单位对应的表观去除量。逐份比较产品系统、参考过程、地点、产品、参考单位、方法、归一化与权重、分配和截断设置。工作簿仅提供部分模型信息，使用者仍须核对数据库版本、参数与实际连接。

N17 测试使用 openLCA 2.7.0 在同一合成数据库副本分别计算 0.5 和 2 个服务，与上一轮 1 个服务的原始导出配套。每服务 90 mg，按 45、90、180 mg 排序，对应 0.058224、0.116448、0.232896 合成点。网页直接读取各自 Impacts 总值。SVG 保存源工作簿哈希、构建提交、参考数量、换算与原值。绘图遵循柱状图交接所引用的 scientific-visualization 规范，横轴按数量成比例，空结果在图中断线、数据表标缺测，实测零和负值单独保留。

[解析与边界测试](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/7cdc4451dfe1c6714ba849e4dd2730d45c6fdde7/website/tests/target-trend.test.ts)及[双语浏览器回归](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/7cdc4451dfe1c6714ba849e4dd2730d45c6fdde7/website/tests/e2e/target-trend.spec.ts)覆盖乱序导入、下载并读取两种图片以及中间点缺测。独立引擎日志、导出脚本和本地验收日志保存在该工作树的 `website/.local-evidence/trend/`。授权终点为本地候选。后续绘图待办为桑基图、雷达图和玫瑰图，须分别确认边的来源与单位、多指标归一化、以及角度分组的科学含义。

## openLCA 原生 Excel 直接贡献图

本地分支 `codex/web-contribution-plot` 基于 main `6b15ebef2f398839d3e23cf122050ecb93fbf0f6`。中英文工作流和数据工作台均可进入 `data/contributions/`。浏览器直接读取本地工作簿，按过程 UUID 保留直接贡献矩阵各列，按影响类别 UUID、名称、单位与 Impacts 核对，再按数值降序显示。总和相对容差为 10⁻⁹，以绝对贡献之和和总值绝对值的较大者为尺度。累计上游工作表仅提示其含义；零值、负贡献、缺失值和总和不符各有测试。PNG 与 SVG 使用同一图形，SVG 元数据包含原文件 SHA-256、构建 SHA、产品系统、单位与原始数值。

[公开工作簿](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/7cdc4451dfe1c6714ba849e4dd2730d45c6fdde7/website/public/n17-openlca.xlsx)是 N17 隔离合成数据库由 openLCA 2.7.0 原生导出的 Excel，示例 SHA-256 为 `3ad2db5e9a52d548667cba8f11ed634dff5cd36bad3e63ce042b2f062e27c32f`。90 mg 表观去除服务的电力、废水、前驱体和供水各贡献 0.075、0.018、0.0144、0.009048 合成点；两个前景过程均为 0，六项合计 0.116448。中英文验收从工作流进入页面，下载并导入工作簿，再解析实得 SVG，解码 PNG 并核对非零柱数。[数据测试](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/7cdc4451dfe1c6714ba849e4dd2730d45c6fdde7/website/tests/contributions.test.ts)与[浏览器回归](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/7cdc4451dfe1c6714ba849e4dd2730d45c6fdde7/website/tests/e2e/contributions.spec.ts)随网站 CI 运行。本地核心测试 595 项、网站单元测试 96 项通过；根路径 Chromium 72 项、项目子路径 Chromium/Firefox/WebKit 216 项通过。解析器面向 openLCA 2.7 英文命名的原生结果工作表，单文件 1 MiB、至多 80 个过程。本地证据目录为本工作树 `website/.local-evidence/plot/`。本轮授权至本地实现与提交，其他图型留待后续。

绘图遵循“科研skills”中 scientific-visualization 的零基线、带单位直标、保留原始数据、灰度可读与输出核对原则。参考 Kassis 等（2026），[Scientific Agent Skills](https://doi.org/10.48550/arXiv.2609.00065)。

## 处理目标映射表与 openLCA 实际连接

本地分支 `codex/web-background-exchanges` 基于 main `2069b08b35cff4198c557cf85e67d557446a5d3d`。Guided LCA 验证前景文件后可下载 `target-mapping.csv`。表内区分原始单位、每批或每次基准、倍率、处理目标用量和内部干催化剂。缺失量导出空单元格，实测零值保留 0。背景映射使用者在本地选择消费过程、交换编号和预期供应方；[只读核对脚本](../../piezocatalysis-lca-modeling/scripts/foreground_links.py)从已有产品系统读取实际连接。页面同时显示预期与实际过程，按前景文件 SHA-256 和逐项标识匹配报告。计数仅涉及选定交换的连线，用量、边界和科学适用性仍需审查。

[公开 N17 合成案例](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/fixtures/n17/case.json)的两份连接报告分别来自本机 openLCA 2.7.0 合成库的对照和完整产品系统。90 mg 对应三次处理、约 0.2 批制备。中英文下载核对前驱体 9 g/批 → 1.8 g、进水和出水各 1.5 L/次 → 4.5 L；内部催化剂 1.2 g。漏连报告显示 6/7，指明 4.5 L 废水未接处理过程；完整报告为 7/7。核对脚本只读，已有科研计算和原始清单导出契约继续沿用。

本地验收覆盖类型、lint、单元、Python 科学一致性、两种路径的构建与链接，以及根路径 Chromium 和项目子路径 Chromium、Firefox、WebKit 的中英文浏览器测试。[回归用例](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/e2e/workflow.spec.ts)从实际下载的输入生成前景，再导入两份真实引擎记录并解析下载的映射表。本工作树的原始下载和日志在 `website/.local-evidence/n17/`。授权终点为本地提交，在线绘图留待后续任务。

## 从实验表到本地前景清单

本地分支 `codex/web-visitor-handoff` 从已上线的 `a54e2b311f1c9f0cd2bff3b8879330e8e9911123` 开发。访客实测曾发现首次文件选择可能早于交互就绪，已确认的工作台 JSON 也无法直接用于任务。数据工作台现在在文件控件就绪后开放选择。确认映射后可在同一标签页把表格交给 Quick Audit 或 Guided LCA，也可在工作流重新选择已保存的表格。原始数据只在浏览器内存中传递。

[三行虚构实验表](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/public/single-run-example.csv)用于单次实验、等进出水体积、确值浓度和干催化剂情形。使用者核对字段、单位、证据来源、边界及适用假设后才生成既有 CLI 的输入。缺失的可选投入保留 null，催化剂回收量与处置去向留待核查。对于非等体积、删失或多轮复用实验，沿用可编辑任务输入。由本地 CLI 计算，网站按工作流报告中声明的输出文件摘要核对 foreground.json，再展示其中的运行次数与用量。openLCA 交接列出本地只读查询、数据库映射与产品系统核对项；源码包和指南链接取构建 SHA。

[浏览器验收](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/e2e/workflow.spec.ts)从中英文首页进入工作台，实际下载、导入、生成输入、运行 Python CLI 并导回结果。Quick Audit 三条表观去除量分别为 36、34、38 mg；Guided LCA 的 R01 按 72 mg 目标折算为两次运行，处理与分摊制备用电各 0.060 kWh，前驱体 1.8 g。两种部署路径均执行链接检查，根路径 Chromium 与子路径 Chromium、Firefox、WebKit 覆盖首次选文件、任务交接及旧表格重新导入。本机 openLCA 2.7.0 在隔离合成库中查询到一个产品系统和一种方法。水处理案例的背景映射及 LCIA 待研究者确认。完整日志位于本工作树 `website/.local-evidence/visitor/`；本次为本地候选，后续按指定提交单独验收远端作业和发布。

## Pages 发布绑定授权提交

本地分支 `codex/web-pages-release-sha` 基于 `c8a6d6aeffbc39cd0c53a4b6b70799245e022ff5`。[发布工作流](../../.github/workflows/website-pages.yml)要求填写完整 `authorized_sha`。发布前比对授权 SHA、实际检出与 main 事件 SHA，再读取该提交的核心及网站 push 运行，核对四个核心作业和网站 web 作业全部成功。网站验收和产物构建均依赖该检查。构建使用已核验的两个 CI 运行 ID，产物检出也要匹配事件 SHA。

本地使用上述 main 提交和真实 GitHub 只读运行记录通过校验。输入上一版完整提交 `5484ef041347abc33661e134e325e2704daf2676`、短 SHA 或空值时，校验失败且不输出运行 ID。两种工作流、实际执行命令及作业依赖均已核对。[回归测试](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/test_pages_release.py)覆盖 CI 缺失、失败、未完成、错误分支、事件或 SHA 等情形。各次本地验证日志存于工作树 `website/.local-evidence/pages-release/`；本轮授权止于本地提交。

## 自有批次换件失败保留草稿

从 v2.5.0 RC2 `2fe2ed1` 建立独立候选。自有批次在新文件全部通过读取及摘要计算后才替换草稿，并移除旧配对和核验。文件超限等读取失败时保留原案例、来源、配对、预检和核验。公开 PC／PPC 浏览器回归同时检查换件失败后仍能导出原清单，以及成功换件后旧证据失效。原始文件、批次格式和 CLI 继续沿用原实现，本轮为本地候选。

RC4 保留网站 PR #22 的授权提交和主分支 CI 核验，以及自有批次的换件行为。网站发布另按工作流授权。

RC5 保留 PR #23 的表格交接和精度检查，自有批次继续按输入文件原始字节计算 SHA-256、下载和核验。浏览器回归使用带 BOM 和 CRLF 的公开合成输入核对摘要及下载。

RC6 保留 PR #24 的处理目标映射和 openLCA 连接报告，复用公开 N17 合成案例，核对倍率、缺失量与实测零值、废水漏连和原始前景文件摘要。

## 工作流报告替换与操作指南版本

本地分支 `codex/web-report-guide-links` 基于 `5484ef041347abc33661e134e325e2704daf2676`。Quick Audit 和 Guided LCA 校验新报告的格式、输入摘要及现有任务约束，通过后替换当前报告。失败时双语界面在报告输入框旁说明原因并提示旧报告仍可查看。输入改变时旧报告失效。

当前学习指南、工作流脚本、软件操作说明及审批格式链接使用构建提交。历史证据卡沿用实测来源，归档 DOI 沿用引用元数据。[双语链接检查](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/scripts/check-site.py)覆盖两种部署路径；[浏览器回归](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/e2e/workflow.spec.ts)使用 CLI 生成的合成报告，覆盖中英文两种任务的拒绝、保留、替换和失效。本机验收记录位于本工作树的 `website/.local-evidence/report-guides/`。本轮授权到本地提交。

## 验证页与版本文档同步

本地分支 `codex/web-version-evidence` 基于 `8ff436c29b8087cefb8fd06fe3a36a5b85188bab`。中英文验证页展示完整构建提交与核心、网站 CI。关于页、学习页、开发者详情和资源目录使用构建版本的手册，关于页变更记录同样跟随构建提交。历史科研记录沿用原来源、日期和验证状态，归档引用沿用既有 DOI。

网站 CI 在两种部署路径构建后校验双语链接，并通过浏览器检查历史状态。Pages 构建复用实际提交的运行记录；本地构建提供按完整 SHA 筛选的查询。[网站维护说明](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/README.md)记录链接生成规则。验收日志位于工作树 `website/.local-evidence/version-evidence/`。本轮交付为本地提交。

## 工作流替换输入时保留已核验报告

本地分支 `codex/web-workflow-import` 基于 `main` 的 `af119a3a5c655b5dfb5c4d51d59f965af0754e3f`。Quick Audit 和 Guided LCA 在候选输入读取、校验成功且内容发生变化后，才替换当前输入并移除旧报告。坏文件保留原输入、已核验报告及 Guided LCA 的审批勾选；重新选择相同输入也保留报告。

[双语浏览器回归](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/e2e/workflow.spec.ts)使用本地 CLI 生成的合成报告，核对语法错误、缺必填字段、相同输入、有效替换和旧报告 SHA-256 不匹配。验收证据保存在工作树的 `website/.local-evidence/workflow-import/`。本轮交付为本地提交。

## 工作流按任务清空草稿

本地分支 `codex/web-workflow-clear` 从 `main` 的 `17c7378767e5b7621ec110dcd2791ed96a135d69` 建立。Quick Audit 与 Guided LCA 的首个清空操作仅处理当前任务的输入、导入报告和所属审批选项。“清空全部任务”遇到有草稿修改、导入报告或已勾选审批选项的任务时，在确认框列出任务名称。取消或按 Esc 可返回原草稿；确认才执行全量清空。未编辑的合成模板可直接清空。批次任务提供静态文件下载。

[双语浏览器回归](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/e2e/workflow.spec.ts)逐份核对当前任务隔离、取消后两个草稿及审批选项保留、确认后全部清空，以及仅导入报告时的保护。本地验收与预览记录在工作树 `website/.local-evidence/workflow-clear/`。本轮截至本地提交。

## 表观去除计算器的不可用结果

本地分支 `codex/web-removal-unavailable` 基于 `main` 的 `13fbaa865a8d774824d3ea114fb0dc038325e792`。中英文计算器在不可用的结果值旁说明缺少的输入或无法计算的原因。按质量归一化的耗电量可同时显示用电量缺失和表观去除量为零两项原因。去除率、运行次数和功能单位耗电量各自说明所依赖的输入。科研公式与导出字段沿用基线定义，JSON 缺值为 `null`，CSV 对应单元格留空，测得的零保留为数值。

[双语浏览器回归](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/e2e/tools.spec.ts)覆盖未填用电量、零去除量、两者同时发生、零进水浓度、未填目标量和实测零用电量。每种情况均检查五行结果及实际下载的 JSON、CSV。本地构建、基线对照和验收交接保存在工作树的 `website/.local-evidence/removal-unavailable/`。本轮截至本地提交。

## 数据工作台列映射重名定位

从 `main` 的 `b9273def3743ca95945fbb1fd1d9a6d97a9e76b7` 建立本地分支 `codex/web-data-mapping-errors`。映射沿用既有列名校验规则，去除首尾空白后同名的非空字段会在各自输入框旁列出冲突的原列和共同目标名。点击确认会聚焦刚编辑的冲突字段。修正后须重新确认，页码与数据保持可用。

[双语浏览器回归](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/e2e/tools.spec.ts)覆盖编辑前列和后列、屏幕阅读器可读的字段提示、切换语言及从末页导出全部 41 行。[列名回归](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/table.test.ts)覆盖多组重名、空白和大小写规则。本地基线复现及提交验收记录在工作树 `website/.local-evidence/mapping-errors/`。

## 数据工作台换表与 CSV 分隔符

从 `main` 的 `8d5d921efa5c9a50b4ac6e0ed30382c9ac45bc0e` 新建 `codex/web-data-import`。换入文件须先通过解析，遇到错误时显示文件名与原因，原表、列映射、确认状态和页码继续可用。表头疑似使用分号时，按逗号和分号分别解析，展示有效读法的列数、表头和首行；选择后才替换原表，新表回到第一页并重新确认映射。

[解析回归](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/table.test.ts)覆盖合法单列、引号内的分隔符和换行、错误列名及大小限制。[双语浏览器回归](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/e2e/tools.spec.ts)用已确认的 41 行数据在末页换入坏文件，核对下载的 JSON 和 CSV；另测取消与两种分隔符选择。本轮本地验收记录在工作树 `website/.local-evidence/data-import/`。

## 数据工作台双向语言切换

分支 `codex/web-data-language` 从 `main` 提交 `6e7e5e15f19b3347c1798f1a00cf16f6922de543` 开始。基线中英文数据页切换后均丢失导入表。数据页现沿用工作流的 Astro 页面切换机制，在同一标签页复用数据工作台组件，更新界面语言，保留已解析的表、列映射、确认状态和页码。映射校验错误按当前语言显示，研究数据仅保存在内存中。

[双向回归](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/e2e/tools.spec.ts)在 360 像素宽度下导入 41 行，确认映射、前往末页并切换语言。中译英与英译中均检验末页的第 41 行、JSON 的原始列名及两种下载的映射列名和全表数据。改成重复列名后再切回，检查未确认状态、错误提示和页码。基线失败及本地验收日志在本工作树的 `website/.local-evidence/data-language/`。本轮截至本地提交。

## 数据工作台分页核对

从 main 合并提交 `aa084cb317e635d9a2f74137422ada5677f5ab02` 建立本地分支 `codex/web-data-preview`。原预览只显示前 20 条记录。中英文数据页现在每页渲染 20 行，显示全表数据行号、当前范围及总数，支持前后翻页和直接到首尾页。映射确认后可在各页核对，导出保留全表。更换文件从第一页重新确认映射。

双语浏览器用例在 360 像素宽度下导入 41 行合成数据，核对跨页边界、列名、末页导出的完整 JSON 和 CSV，以及换入 20 行文件后的状态。复验入口见[数据页测试](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/e2e/tools.spec.ts)，本地构建、测试记录及可试用的合成 CSV 在本工作树 `website/.local-evidence/data-preview/`。本轮为本地预览，远端操作按后续授权执行。

## 计算器导出记录构建提交 · 2026-12-08

本地分支 `codex/web-calculator-build-sha` 基于已上线的 `a2d8d282f89a`。中英文计算器共用构建元数据中的完整 Git SHA。JSON 在顶层追加 `build_git_sha`，CSV 在每条结果的最后一列写入相同值。JSON 保持 `piezolca.web-calculation/1`，既有列和字段沿用原有含义与顺序。

中英文四个计算器在 Chromium 中各下载 JSON 与 CSV，与改动前的 16 份同输入导出逐字段、逐单元格对比。新增的浏览器回归同时核对 JSON 和每条 CSV 记录的构建提交。提交后复验的文件、构建 SHA、对比清单和日志保存在本工作树 `website/.local-evidence/calculator-build-sha/`。本轮授权截至本地提交。

## 双语科研工作台首页 · 2026-12-08

`codex/web-research-homepage` 基于本地工作流草稿提交 `9932f9019fae`。首页按研究任务直达四个现有计算器及数据核对、工作流、验证证据三个页面。合成示例将体积与浓度差的代入式放在表观去除量旁。引用区使用仓库元数据呈现归档版本与专属 DOI，另列网站和核心开发版本。

参考了 RCSB PDB 按任务列出工具、Federal LCA Commons 首屏提供主要操作入口和 ChEMBL 明列引用信息的做法。图表沿用本项目的合成数据和计算函数。[RCSB PDB](https://www.rcsb.org/) · [Federal LCA Commons](https://www.lcacommons.gov/) · [ChEMBL](https://www.ebi.ac.uk/chembl/)

本地预览端口 4349。中英文各覆盖 360 与 1280 像素的深、浅色布局，检查键盘锚点、入口目标、横向溢出和自动无障碍扫描。根路径 Chromium 31/31，项目子路径 Chromium、Firefox、WebKit 共 93/93，网站单测 80 项及科学一致性复验 59 项通过。首页初始 JavaScript 为 0 字节。截图与日志位于本工作树 `website/.local-evidence/research-homepage/`。下一步为用户审阅本地首页。

## 工作流草稿和输入诊断 · 2026-12-08

本地分支 `codex/web-workflow-drafts` 以 `main` 的 `8471df9466a8` 为基线。中英文工作流沿用计算器的页面切换机制，在当前标签页内存中保留任务、终端、独立的 Quick Audit 和 Guided LCA 输入，以及 Guided LCA 的审批选项。切回同一任务可继续查看已导入的证据，编辑输入或审批条件后须重新核对证据。载入示例只替换当前任务，清空工作台会清除所有任务草稿和报告。

输入框、文件选择器及报告导入口各自呈现对应错误并可用键盘定位。JSON 语法错误标出从 1 开始计数的行、列，缺失字段附完整字段路径，报告版本、审批设置和输入 SHA-256 分别核对。双语浏览器回归包含切换任务、语言往返、浏览器后退、新标签页隔离、错误定位以及输入字节改变后的证据核验。根路径 Chromium 31/31、项目子路径 Chromium、Firefox 和 WebKit 合计 93/93 均关闭重试通过，包含三条工作流与真实本地 CLI 的交接。网站单测 80 项、科学一致性复验 59 项、Python 核心测试 570 项通过。构建及测试日志位于本工作树 `website/.local-evidence/workflow-drafts/`。下一步为本地审阅。

## 制备页切换语言时保留早期编辑 · 2026-12-08

从 v2.4.9 冻结候选 `c14a33d` 建立独立本地分支。延迟计算器脚本后，原版 WebKit 确认表单在首次重绘时丢失 React 接管前的输入。制备页现在在首次接管时读入来源、系统边界、产量、目标质量和首个投入流的当前值。继续通过现有标签页中的组件保留草稿和报告。

项目 Pages 路径上，延迟加载负例在原版 4 次均复现。候选 WebKit 正常和延迟加载各 10 次通过。用例核对草稿输入、计算结果和双语 JSON 导出的数值字段。本轮为本地候选。

## 团队名录与计算器动效本地预览 · 2026-12-08

本地分支 `codex/web-local-motion` 基于团队名录提交 `3d16cc772db0`。成员行在指针悬停、键盘聚焦或触屏按下时变色，箭头向右移动 3 像素。计算器按上次成功计算的显示值逐行比较，重算后给变化的数值短暂着色。启用系统“减少动态效果”后，两处均采用静态底色。

本机预览位于 `http://127.0.0.1:4347/piezocatalysis-LCA-modeling-skill/`。打开 `zh/developer/` 试用团队成员行，打开 `zh/tools/removal/?example=removal` 后把共同体积从 1 L 改成 2 L，重算可见去除质量从 15 mg 变为 30 mg，去除率仍为 75%。英文使用相同路径并去掉 `zh/`。下一步由用户查看本机预览。

项目子路径三浏览器共 81 项、根路径 Chromium 27 项均一次通过。网站单测 79 项、科学一致性用例 59 项及 Python 核心测试 564 项通过。测试记录位于本工作树的 `website/.local-evidence/motion-preview/`，包括双语回归、浏览器动效和 360 像素触屏模拟记录。

## 双语开发团队名录 · 2026-12-07

从 `main` 的 `39b053eeddd6` 建立本地分支 `codex/web-developer-team`。`developer/` 和 `zh/developer/` 现在显示团队名录。Xiaoyu Pu 以项目主导人身份列在首位，点击整行或用键盘可进入同语言的 `developer/xiaoyu-pu/`。详情支持直接访问、语言互切和返回名录。旧入口继续指向同语言名录。后续在 `website/src/content/developer.ts` 追加授权资料即可生成双语条目与详情页。

本地根路径及项目子路径构建均生成 31 个 HTML 文件、15 对语言页面并通过链接检查。根路径 Chromium 25 项通过，项目子路径 Chromium、Firefox、WebKit 各 25 项通过。网站单测 79 项、科学一致性复验 59 项通过，Python 核心基线 564 项通过。两种语言在 360 和 1280 像素的浅色、深色下均已点测。在隔离副本添加第二位测试成员后，双语名录顺序、独立详情和链接检查通过。日志与截图位于本工作树 `website/.local-evidence/developer-team/`。本轮为本地候选。

## 资源目录快速筛选 · 2026-12-06

从已上线的 `main` 提交 `3468ca02d9a9` 建立本地分支 `codex/web-resource-filter`。中英文资源目录在接管服务端渲染的控件时读取当前搜索词和类别，保留用户在脚本加载期间完成的操作。

新增的双语回归先暂缓浏览器加载页面脚本，再输入 Brightway 并选择数据库，随后恢复脚本加载。两个用例在原版 WebKit 上都复现了空结果提示超时。修复后，中英文各连续验证 15 次，均显示空结果，切回软件后都只显示 Brightway。根路径按正常加载顺序立即操作，中英文各 5 次通过。所有重复测试均关闭重试。

本地根路径 Chromium 25 项、项目子路径 Chromium、Firefox、WebKit 各 25 项全部通过。两种路径均完成构建和链接检查。网站单测 79 项通过，其中 59 项科学用例另行复验。Python 核心回归 562 项通过。日志和提交验收记录位于本工作树的 `website/.local-evidence/web-resource-filter/`。本轮授权截至本地提交。

## 双语开发者学术主页 · 2026-12-06

本地工作树 `codex/web-developer-profile` 在原占位提交 `6f500bf04d71` 上完成待审修改。正式入口为 `developer/` 和 `zh/developer/`，旧占位深链按原语言跳转。个人内容与更新方式见[网站维护说明](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/README.md#开发者主页--developer-profile)。本轮仅使用任务书授权的个人资料和仓库元数据。

根路径及 Pages 子路径均通过构建与链接检查，生成 29 个 HTML 文件。根路径 Chromium 23 项，子路径三种浏览器共 69 项，网站单测 79 项，Python 核心回归 562 项通过。中英文在 375px 和 1280px 的深浅色、键盘和无障碍检查均通过。日志、截图、隐私核对及签收报告位于本地 `website/.local-evidence/profile-implementation/`。下一步为用户审阅工作区；本轮不提交或发布。

## PR #4 合并与开发者简历占位 · 2026-12-06

[PR #4](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/pull/4) 已将 `2b5401b223993f176e6549a079fcfed0948200db` 合并到 main。合并提交为 `34900e847249c472c030e0f81fac92d17978ad1c`。已逐项核对 [四项核心作业](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/47640447384) 和 [网站作业](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/47640447404) 的 checkout 日志，五项均在该提交首次通过。此次未部署 Pages。

从该合并点建立本地分支 `codex/web-developer-profile`。中英文页脚在 GitHub 和 Zenodo 入口旁增加“开发者学术简历”链接。两个语言版本均为静态占位页，可直接访问并互相切换。正文只预留一行，具体经历待维护者确定。

本地网站单元测试 79 项通过，科学用例复验 59 项通过。根路径 Chromium 23 项、项目子路径 Chromium、Firefox、WebKit 各 23 项通过。构建和内部链接检查覆盖 27 页、13 对语言页面。验收日志在此工作树的 `website/.local-evidence/profile/`。

## 输入错误定位与批次 ZIP · 2026-12-06

从已上线的 main 合并提交 `3c5368fe53150b604012ae26ed2febf8ee13b1ee` 建立独立工作树和本地分支 `codex/web-field-errors-batch-zip`。本轮范围为双语计算器及公开批次示例下载，授权截至本地提交。

四个计算器在提交时标出有误的字段，聚焦该控件并通过无障碍描述关联具体原因。重复时段和投入流分别定位到对应行。纠正后可以重算，选填的未知量仍可留空。批次页面沿用原四个文件入口。构建从同一组示例原始字节生成 `synthetic-batch.zip`，解压到 `study/` 后即可按页面命令运行。

本机验收覆盖中英文、根路径及 Pages 项目子路径。根路径 Chromium 22 项通过，项目子路径 Chromium、Firefox、WebKit 各 22 项通过。三种浏览器均实测双语 ZIP 下载、解压、文件名、逐字节比对、SHA-256 及从解压文件执行 `batch` 与 `verify-batch`。网站单元测试 79 项通过，其中 59 项科学用例随 Python 参考样例独立复验。Python 核心回归 562 项通过。与基线对照科研函数返回值和拒绝代码，6,037 组均一致。

[计算器端到端测试](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/e2e/tools.spec.ts)与[批次下载测试](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/e2e/workflow.spec.ts)随分支提交。完整 SHA、逐文件摘要和本地日志位于工作树的 `website/.local-evidence/field-zip/`。待用户审阅本地交付后，再决定是否推送草案 PR。

## 双语计算器与首页示例 · 2026-12-06

**基线与交付范围**　科研风网站已从 main 合并提交 `1fe0e107a372315b79612a9aebdd20bdf0dd71e6` 发布。[生产部署记录](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/47619475227/job/145987703182)。本轮在独立本地分支 `codex/web-calculator-continuity` 开发，远端 CI、合并及 Pages 发布留待后续授权。

同一标签页切换中英文时，计算器沿用当前组件，保留输入、单位、时段、投入流和结果。用户填写的来源、假设及系统边界按原文保留。普通计算器深链打开空结果表单。首页“查看计算过程”带有固定的公开示例标记，进入后展示 `1 L × (20 − 5) mg/L = 15 mg`。修改参数即撤下旧结果，重新计算可更新代入式、结果表和导出。去除量与单位换算沿用既有科研函数。

**本机验收**　78 项网站单元测试通过，其中 58 项科学一致性用例另用 Python 固定样例独立复验。根路径 Chromium 18 项、项目子路径 Chromium／Firefox／WebKit 各 18 项通过。覆盖双向切换、前进后退、分段与未知量、自填文字、重置、新标签页隔离、导出及示例重新计算。360 和 1440 像素视口实测代入式在首屏可见。类型检查、lint、两种路径的构建与链接检查通过，本机 Python 3.11 核心回归 562 项全过。

源码与回归入口见[计算器](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/src/components/Calculator.tsx)、[双语与示例测试](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/e2e/site.spec.ts)及[输入和结果测试](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/e2e/tools.spec.ts)。本地签收报告、日志及截图位于此工作树的 `website/.local-evidence/calculator/`。

## 科研工作台视觉更新 · 2026-12-06

生产基线为 main 合并提交 `764a22570bf5f6fb42ea498ad43c9ef05dd38fc8`，Pages 部署记录 8321558498 已成功。[已发布网站](https://william-lebert.github.io/piezocatalysis-LCA-modeling-skill/zh/) · [基线发布日志](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/47614832648/job/145973779594)

本地候选分支 `codex/web-research-design` 更新双语页面。首页用同一刻度比较合成进出水浓度，调用现有表观去除函数展示示例质量，并可直接进入同输入的计算器。工作流按输入文件与本地命令分栏，计算器突出公式、参数与结果单位。页面沿用静态构建和本地字体。

本机验证通过 78 项网站单元测试，58 项科学一致性用例独立复验通过。项目子路径三浏览器 39 项端到端测试通过，根路径 Chromium 13 项通过，Python 核心测试 562 项通过。中英文首页、工作流和表观去除计算器覆盖 320 至 1440 像素的五个宽度及浅深两种主题。桌面、手机及与线上基线的对照图保存在 `website/.local-evidence/research-design/`。

候选处于本地预览阶段。下一步为视觉审阅，获准后再推送候选并走 PR 与部署验收。

## 第一阶段本地交付时的记录

**TASK** WEB-000 至 WEB-601，M0–M5。**STATUS** 本地工程验收 DONE，远端 CI 与公开部署 NOT_RUN。**SCOPE** 同一科研项目中的静态工作台、科研契约适配、测试与部署候选。**BASELINE** main `25d94f7e0dcae4d88eed6c541f4af787676e1d6e`。**冻结实现 SHA** `109de861f8fed2c39e3abee3f4595b47f1152c4e`。分支 `codex/web-platform-mvp`。

报告本身随后单独提交。在该交付分支用 `git log -1 --format=%H -- docs/development/WEB_DEVELOPMENT_STATUS.md` 可取得包含报告的交付 SHA。本机签收文件 `website/.local-evidence/交付签收.md` 同时登记实现与交付两个完整 SHA。

## WEB-000 与里程碑记录

TASK WEB-000 · 2026-12-06 · DONE

任务书原件 SHA-256 `4bd5551020678c55b7a55f3578c64824c72da6e92ad4d1fa605b6f691efdda04`。以正式仓库 main `25d94f7e0dcae4d88eed6c541f4af787676e1d6e` 建立网站开发分支 `codex/web-platform-mvp`。入口旧检出 `f36c224` 无远端，12 项未跟踪状态，保留现场。网站开发使用项目同一 Git 对象库的外置工作树，PiezoLCA-Web 为便于打开的目录入口。远端 William-Lebert/piezocatalysis-LCA-modeling-skill，默认 main，标签 v1.0.0 至 v2.4.0。最近五项 25d94f7、d4fec84、1c6ac41、c759c52、e37981e。
归档 v2.4.0，版本 DOI 10.5281/zenodo.24869516，维护 v2.4.1。网站版本 0.1.0。本轮授权本地实施、验证和提交。远端 CI、公开部署、发布和数据库写入无本轮授权。Pages API 与预期站点均返回 HTTP 404。

macOS 27.2.1 arm64，独立 CPython 3.11.15 环境，按 platform-tests 安装绘图 requirements。同 SHA 干净检出基线 `PYTHONUTF8=1 MPLBACKEND=Agg python -m unittest discover -s tests -v` 退出 0，561 项通过，无跳过，37.429 秒。matplotlib 触发四处 pyparsing 弃用提示。Node 24.23.0 LTS，npm 11.21.3。下载工具链核对官方 SHA-256。

|功能|权威文件（Skill 下）|输入、证据和验收|
|---|---|---|
|快速审查|references/task-routing.md、scripts/experimental_quality.py|synthetic-quality/synthetic-campaigns.json → 带原始输入摘要的质量报告|
|引导建模|references/workflow-portability.md、scripts/workflow_plan.py|case-b.json、workflow-plan/1 → plan、离线 resume、status；保留人工审批门槛|
|批次|scripts/piezolca.py、foreground_batch.py|synthetic-cycles/batch.json 和三个原始输入；新目录运行和只读 verify-batch DIRECTORY|
|前景|experimental_foreground.py、piezocatalysis_calculations.py、audit_and_scale_inventory.py|同体积精确浓度、实测输入功率时段、干产量与线性投入、同量纲换算。反向浓度按 Python 拒绝。循环与过氧化氢移交专用 CLI|
|引擎|references/backend-contract.md、platforms/README.md|openLCA 既有绑定系统只读；Brightway 独立示例；SimaPro 人工导入|
|包边界|tools/build_source_archive.py|逐文件白名单拒绝新网站目录，M1 增加精确范围排除和打包回归。历史标签与旧产物保留|

顺序为 M1 静态双语入口，M2 工作流，M3 前景与文件处理，M4 资源与证据，M5 回归及部署候选。科学签审沿 T-902 PARTIAL、T-905 NOT_EVALUATED。

M1 DONE · Astro 静态构建在根路径和项目子路径各生成 17 页。中英文导航、语言切换、404、深浅色响应式布局就绪。12 项源码归档测试通过，包括强制跟踪网站构建产物时从核心源码包排除的回归。后续网站开发沿同一仓库的外置工作树继续。

M2 DONE · Chromium 三条真实往返均通过。快速审查将浏览器下载的 campaigns.json 交给 experimental_quality.py 并回读 evidence_gaps。引导路径从 plan 退出 2 开始，缺审批被拒，提供当前请求摘要后生成工作流状态；重复运行被拒。批次四件与源文件逐字节一致，经 batch 与 verify-batch 实验成功。输入字节改变后浏览器拒绝复用旧结果。7 项契约单测通过。未运行专业引擎。

M3 DONE · 四个计算器和本地表格工作台实现。Python 从实际脚本生成 golden，TS 对齐 5 组去除情形及 40 个同量纲单位对（详见 tests/fixtures/science.json）。76 项累计单元测试和本轮 5 项 Chromium 浏览器验收通过。计算与导入期间 HTTP 请求为零。大小/行数上限取 1 MiB、10,000 行；大表交本地 CLI。循环与 H₂O₂ 沿用原脚本，留待独立网页验证。

M4 DONE · 元数据按白名单取自 CFF、README、NOTICE、CHANGELOG、平台和科学状态记录。官网目录 8 项、16 个 URL 本机 GET 跟随重定向均为 HTTP 200。学习、验证和引用页面含固定提交来源；25 个 HTML、12 对双语页面及全部内部链接通过。Chromium 在 360 与 1440 像素完成导航，键盘跳转、404 恢复、资源筛选和六页 axe 扫描通过。首页没有初始 JS。网站同提交远端验证仍待授权。

M5 DONE · 已加入独立网站 CI 与手动 Pages 部署流程，actionlint 1.7.12 通过。部署先复跑网站测试，再读取同 SHA 的四项既有核心 push CI，全部成功才上传 dist。仅部署作业取得 Pages 写权限。框架、科学模型、跨平台 workflow 与归档元数据无变更；源码打包器排除独立网站源码。v2.4.0 同标签以旧、新打包器在临时目录分别重建，两份 334 文件清单及 ZIP SHA-256 一致。合成批次 38 件产物逐字节一致。最终候选验收见下方签收记录。

## 1. Changes · 交付范围

网站代码与锁文件在 `website/`。12 对页面覆盖总览、工作流、工具索引、四个计算器、数据、资源、学习、验证和项目说明，另有 404 页。浏览器通过下载和导入文件与核心交接；安装说明、输入格式、资源更新与部署回滚见[维护手册](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/README.md)，网站版本见[变更记录](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/CHANGELOG.md)。

本地提交序列为 `6bc8aa1` 任务书与基线、`8b9a039` 静态网站与核心包隔离、`83d3546` CLI 交接、`4fe5b50` 计算与数据、`a2c0d18` 资源与证据、`109de86` CI、发布门槛与最终代码。网页入口已登记在根 README 及项目开发路线图。冻结实现相对基线涉及 55 个文件；完整路径可用 `git diff --name-status 25d94f7 109de86` 查阅。

## 2. Compatibility and scientific impact · 兼容性与科学影响

核心 Skill 目录、四项平台测试的 workflow、CITATION.cff 和 .zenodo.json 与基线逐文件一致。打包器调整仅涉及独立网站目录的排除。以旧、新打包器分别重建 v2.4.0 Git 标签，334 项清单和 ZIP 相同，SHA-256 `1da7baf531d8dac089278cd1855202c4367fbbeefd0aec7dafa570a152886f5f`。这是本轮本地重建对照。以基线与候选分别执行公开合成批次，两边通过 verify-batch，38 个文件逐字节一致。

|公开输入与依据|预期与浏览器实际值|解释|
|---|---|---|
|1 L，20 → 5 mg/L，进出水同体积|15 mg，75%|表观质量变化；矿化需要额外证据|
|测得输入功率 100 W × 1 h（合成输入）|0.1 kWh；按 0.015 g 为 6.666666666666667 kWh/g|仅计声明时段电耗|
|目标表观去除量 150 mg，上述各次条件相同|10 次运行，1 kWh/FU|线性缩放假设须适用于研究问题|
|10 g 有效干产量，目标 100 g，线性投入 20 g|因子 10，投入 200 g/FU|未知用量或未确认可缩放项保留 null|
|进水为零且出水为零；反向浓度；无效功率依据|零去除且百分比不可用；反向浓度 BLOCKED；名义功率 BLOCKED|按实际核心契约处理，不能用缺测替代零|

固定输入、来源文件 SHA-256 和逐项 Python 期望见[科学夹具](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/fixtures/science.json)，对应[生成器](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/scripts/science-fixtures.py)和[科学断言](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/e4027ab77a903457cc63b3c2c6e3ec859e4da353/website/tests/science.test.ts)。40 个单位对覆盖质量、体积、能量、时间和浓度。整数与状态精确匹配；非整数误差界为 8 × binary64 epsilon × |参考值|。合成算例与测量证据的等级分别保留。

## 3. Verification · 本轮执行记录

下表各项均为本机执行，退出码为 0。网站测试针对冻结实现运行；浏览器通过真实下载、CLI 子进程和文件导入覆盖交接全过程。

|检查与命令|结果|
|---|---|
|`npm ci`、`npm audit`|锁文件干净安装，315 个包纳入审计，已知漏洞 0|
|`npm run check`、`npm run lint`|Astro/TypeScript 无错误、警告或提示；Biome 通过|
|`npm test`、`npm run test:parity`|78 项单元测试通过，其中 58 项科学测试独立重跑通过；Python 重新生成的期望与固定文件一致。纯科学模块 60/60 分支、10/10 函数覆盖|
|`npm run build`、`npm run check:links`|根路径与项目子路径均为 25 个 HTML，内部路由、资源、双语控件与固定 commit 目标通过；最终页面 50 个不同外部目标本轮 GET 均为 200|
|`SITE_BASE=/ npm run test:e2e -- --project=chromium`|12 项通过|
|`npm run test:e2e`，项目子路径|Chromium、Firefox、WebKit 各 12 项，共 36 项通过，无跳过|
|无障碍、视口、资源与隐私|360/1440 像素导航、键盘跳转和 404 恢复通过；六个代表页面的 axe 检查通过。macOS WebKit 用 Option-Tab 实测链接焦点。首页初始 JS gzip 为 0 B。导入与计算动作无研究数据 HTTP 请求|
|数据上限实测|Chromium 读入 10,000 行、1,008,913 字节合成 CSV，到确认映射 102 ms，预览 20 行。一次本机观测|
|`PYTHONUTF8=1 MPLBACKEND=Agg python -m unittest discover -s tests -v`|macOS arm64、Python 3.11.15 含绘图依赖，562/562 通过；Python 3.12.16 清洁环境，555 通过、7 项可选绘图跳过|
|`python tools/build_source_archive.py --ref HEAD --output NEW_DIR` 后解包重跑同一套核心命令|冻结实现源码包 338 个文件，未含 website 目录；ZIP SHA-256 `ad1be066ecdc48d9dd95668565434aa38366a44520af9e5f582bfb26e686a6d9`。干净解包 Python 3.11 再次 562/562 通过|
|两份网站 workflow 的 actionlint；Gitleaks 8.30.1 扫描变更与 dist；`git diff --check`|语法、差异检查通过，扫描未发现凭据。网站只分发公开合成输入，构建输出带第三方依赖许可文本|

本机原始记录位于工作树 `website/.local-evidence/`。包括 `website-acceptance.log`、`core-baseline.log`、`core-web.log`、`core-312.log`、`clean-core.log`、`byte-comparison.json`、`external-http.txt` 和 `table-benchmark.json`。原始记录不进入 Git 或部署包。运行日志保留 matplotlib/pyparsing 弃用提示、npm 对可选 fsevents 安装脚本的提示，以及浏览器测试运行器的终端颜色提示。

## 4. Risks and blockers · 证据边界

本轮专业引擎实测 NOT_RUN。T-902 PARTIAL，仍需同批原件、处置证据及科学签审。T-905 NOT_EVALUATED，仍需独立第三方原始复验输出。网站不处理付费数据库或私有实验文件的在线托管。Windows PowerShell 命令已按参数契约生成；本轮浏览器至 CLI 的端到端实测宿主为 macOS。无障碍自动检查仅覆盖上述页面及规则。

## 5. Version and publication · 版本与部署

Web 0.1.0 本地交付，核心开发版 2.4.1，正式归档版 2.4.0。授权动作限本地代码、测试与 Git 提交。候选同 SHA 的 Windows 3.11、macOS 3.11、Linux 3.11、Linux 3.12 四项远端核心 CI 均为 NOT_RUN，网站远端 CI 为 NOT_RUN。GitHub Pages 为 NOT_DEPLOYED，无部署 SHA 或已上线 URL。只读 Pages API 与预期 HTTPS 地址均返回 404。本轮 GitHub Release、tag、Zenodo 发布和数据库写入均未执行。

## 6. Next recommended task · 后续交接

**WEB-601 远端候选验收。** 获准后仅推送网站分支并开草案 PR，核对实际测试检出的 SHA、四项核心 CI 和网站 CI。合并、启用 Pages 与首次公开部署分别按授权执行。上线后验收实际 URL、HTTPS、双语深链、下载及 404，并登记部署 SHA。回滚按维护手册使用 revert 和重新验证的部署流程。
