# Contributing / 参与贡献

Open an issue with a clear expected result and a small reproducible example. Use the [issue templates](.github/ISSUE_TEMPLATE/) for software defects or accessibility barriers. Follow the [code of conduct](CODE_OF_CONDUCT.md) and use the [security policy](SECURITY.md) for sensitive reports.

请使用可公开的合成样例复现问题。提交前记录基线 SHA，说明变更范围，复用现有的 CLI 和数据格式，并核对旧输入。涉及科研结果时，写清功能单位、系统边界、数据来源、缺测处理和手算锚点。

Run `python -m unittest discover -s tests` from a clean checkout. For website changes, follow the [website test commands](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/main/website/README.md) and report which browsers and base paths ran. Record failures and skips with their reasons. The [development plan](docs/development/ROADMAP.md) describes the project’s technical and scientific review requirements.

请保留贡献者的原提交。代码审查与科研签审分别记录。正式引用沿用已归档版本，补丁更新写入 [CHANGELOG](CHANGELOG.md)。提交与许可证须符合 [LICENSE](LICENSE) 和 [NOTICE](NOTICE.md)，真实实验资料、受限数据库和凭证留在本地。
