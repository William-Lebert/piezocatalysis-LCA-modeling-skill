# Piezocatalysis LCA Modeling Skill

[![Zenodo DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.23813629.svg)](https://doi.org/10.5281/zenodo.23813629)

供科研 Agent 使用的生命周期评价（LCA）技能包，适用于压电催化、光催化和压电光催化研究。工作流覆盖实验数据审查、前景清单、背景数据映射、情景复算和科研交付。

An agent skill for life-cycle assessment of piezocatalytic, photocatalytic and piezo-photocatalytic systems. It supports evidence review, foreground inventory, background mapping, scenario recalculation and reproducible reporting.

**v2.7.0** · [版本说明与合成案例验证 / Version notes and synthetic validation](docs/RELEASE_VALIDATION.md) · [从 v2.6.0 迁移 / Upgrade from v2.6.0](docs/migration-notes.md)

## 快速开始 / Quick start

1. 将 `piezocatalysis-lca-modeling/` 加载到支持 Agent Skills 的环境。 / Load the Skill folder in an Agent Skills host.
2. 运行[最小合成示例 / Minimal synthetic example](piezocatalysis-lca-modeling/references/quick-start.md)，或按[双语手册 / Bilingual manual](USER_MANUAL_BILINGUAL.md)准备自己的研究资料。
3. 用 [`review` 核验已有资料 / Review existing evidence](piezocatalysis-lca-modeling/references/research-review.md)，定位缺测、贡献差异及映射问题。Check missing observations, contribution totals and mapping issues without recalculating.
4. 联调前核对[平台与引擎验证范围 / Platform and engine evidence](platforms/README.md)。

## 文档 / Documentation

协作者及其编码模型从[仓库指令 / Agent instructions](AGENTS.md)和[协作开发规范 / Contributor guide](docs/development/CONTRIBUTING.md)开始。

- **研究流程 / Research workflow** · [审查、建模和交付的任务入口](piezocatalysis-lca-modeling/references/task-routing.md) · [真实案例复现流程](docs/real-case-validation-protocol.md) · [工具索引](piezocatalysis-lca-modeling/references/tool-index.md)
- **开发与验证 / Development and validation** · [升级与回退 / Upgrade and rollback](docs/migration-notes.md) · [复算基准与回归检查](docs/openlca-regression-benchmark.md) · [开发状态](docs/development/DEVELOPMENT_STATUS.md)
- **版本与许可 / Changes and licensing** · [更新记录](CHANGELOG.md) · [源码包解压与校验 / Extract and verify the source ZIP](docs/source-archive.md) · [许可证](LICENSE) · [第三方数据与许可说明](NOTICE.md)

双语科研工作台源码位于 Git 仓库的 `website/`。实际部署和验证范围见网站记录。 / The bilingual workbench source is maintained in `website/`. See the website record for deployment and validation details. [网站验收 / Website status](docs/development/WEB_DEVELOPMENT_STATUS.md)

复现尚未归档的源码时，请记录版本、完整提交和源码包 SHA-256。下方版本 DOI 仅适用于对应的已归档版本。

For an unarchived build, record the software version, full commit and source ZIP digest. The version DOI below identifies only the named archive.

## 正式归档引用 / Archived software citation

Pu, X. (2026). *Piezocatalysis LCA Modeling Skill (v2.7.0)* [Computer software]. Zenodo. [版本 DOI / Version DOI](https://doi.org/10.5281/zenodo.25625835)

[历次归档（概念 DOI） / Archived versions (concept DOI)](https://doi.org/10.5281/zenodo.23813629) · [机器可读引用 / Citation metadata](CITATION.cff)
