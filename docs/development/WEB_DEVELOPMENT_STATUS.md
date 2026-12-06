# 网站开发验收与交接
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

M5 · 已加入独立网站 CI 与手动 Pages 部署流程，actionlint 1.7.12 通过。部署先复跑网站测试，再读取同 SHA 的四项既有核心 push CI，全部成功才上传 dist。仅部署作业取得 Pages 写权限。框架、科学模型、跨平台 workflow 与归档元数据无变更；源码打包器排除独立网站源码。v2.4.0 同标签以旧、新打包器在临时目录分别重建，两份 334 文件清单及 ZIP SHA-256 一致。合成批次 38 件产物逐字节一致。最终候选验收见下方签收记录。
