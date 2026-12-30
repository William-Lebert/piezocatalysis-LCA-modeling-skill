# 源码归档与本地复验

源码包采用同一份提交的 Git 跟踪文件，包含独立可复制安装的 Skill、公开合成样例、回归测试、文档、MIT 许可证和 NOTICE。安装仍可直接复制 `piezocatalysis-lca-modeling/`。再分发时须附带根目录的 LICENSE 和 NOTICE。

公开数据限于仓库模板和 `assets/examples/synthetic-*/` 中的虚构示例。真实实验、私有科研交付、商业背景库及其受许可限制的衍生结果留在项目诊断或用户工作区。源码归档有固定目录边界和文件类型检查。即使本地凭证、缓存或数据库被强制加入 Git，也不能依赖 `.gitignore`，构建入口会再次检查提交。新增公开数据须核对来源、合成属性及许可，目录名本身不能证明数据可分发。

## 从固定提交构建

在正式 Git 检出中使用 Python 3.9 或更高版本、Git 和本地 Gitleaks。Git 和 Gitleaks 供发布构建使用。核心 Skill 的运行仍使用标准库。输出父目录需存在，两个目标目录均须为新目录。

```sh
python tools/build_source_archive.py --ref HEAD --output ../source-a
python tools/build_source_archive.py --ref HEAD --output ../source-b
cmp ../source-a/source-manifest.sha256.json ../source-b/source-manifest.sha256.json
```

构建入口拒绝不在公开源码布局中的文件、不便跨平台提取的路径、符号链接、用户目录路径和未获许可的二进制格式。它逐个核对 ZIP 内文件与 Git 对象，扫描暂存源码的凭证，并核对项目自有守护 JAR 的固定摘要和类清单。这些自动检查的范围是源码归档，发布前仍需核对素材许可和数据来源。

`source-manifest.sha256.json` 在 ZIP 之外，记录提交、ZIP 的 SHA-256 及每个文件的相对路径和 SHA-256。清单不包含自身。优先比较两个目录中清单的文件摘要。ZIP 文件是否逐字节一致以当次实测为准，跨 Git 或压缩实现版本不作保证。

## 能力声明与安装包 / Capabilities and installation

构建工具与调用环境分开核对。v2.8.0 的八个离线操作声明支持 Python 3.11 和 3.12。先从包外清单确认完整提交，`software_version` 指软件版本，`release_stage` 为 `release` 时表示程序按正式版定稿。实际归档以公开记录为准。

The eight offline operations target Python 3.11 and 3.12. Check the full commit and ZIP digest separately from the software version and release stage. The `release` stage identifies finalized software. Check the public record separately for archive status.

修改[操作定义](../piezocatalysis-lca-modeling/scripts/cli_operations.py)后，用以下命令生成[能力文件](../piezocatalysis-lca-modeling/assets/capabilities.json)。将两者一起复核并提交，再按已固定的同一提交分别构建。打包时只解析该提交的数据字面量，不执行目标版本的脚本。缺声明、内容漂移或缺声明引用的样例会使构建失败。历史提交保留原布局。

Regenerate from the registry in the working tree, review the change and commit both files together. Build each archive from the same pinned commit in a fresh directory. Use the --skill option for a separate installation ZIP and checksum manifest.

~~~sh
python -B tools/build_source_archive.py --write-capabilities
python -B -m unittest discover -s tests -p test_capabilities.py -v
# After committing the reviewed registry and generated declaration
python -B tools/build_source_archive.py --ref HEAD --output ../source
python -B tools/build_source_archive.py --ref HEAD --skill --output ../install
~~~

`--skill` 复用源码包的路径、Git 字节、守护 JAR、私有路径及 Gitleaks 检查。`piezocatalysis-lca-modeling.zip` 保留可直接复制的 Skill 目录，另附 `LICENSE`、`NOTICE.md` 和 `CITATION.cff`，包外为 `skill-manifest.sha256.json`。参照下方源码包核对方法，安装包应从解压根目录比对，不加源码包的外层目录。先从独立可信记录确认 ZIP 摘要，清单和版本自报不能单独证明来源。

The installation archive contains the Skill directory and the license, notices and citation metadata at the ZIP root. Verify its external `skill-manifest.sha256.json` against the unpacked root. Check the ZIP digest against a trusted record first. See [offline discovery](../piezocatalysis-lca-modeling/references/quick-start.md) for operating limits.

## 核对原包与提取引用 / Verify a ZIP and retrieve its citation

从可信的独立发行记录取得 ZIP 的 SHA-256。用可信检出中的脚本读取待验包，不运行包内代码。下例的 `ZIP` 为原始下载文件，`EXPECTED_SHA256` 为已核准的摘要。将标准输出保存为新文件时先确认退出码为 0。

Use a trusted checkout and an independently confirmed digest. Do not run a verifier supplied only by the unverified download. The helper reads the ZIP once, emits the packaged CFF on stdout and reports the Git commit and SHA-256 on stderr. A mismatch exits with an error and no citation.

```sh
python -I -B -S piezocatalysis-lca-modeling/assets/examples/synthetic-capabilities/cite_package.py "$ZIP" --sha256 "$EXPECTED_SHA256"
```

匹配仅证明文件与给定摘要相符。若包和摘要来自同一不可信来源，二者可能一起被替换。该检查不验证发布者签名、安装后文件或科学结论。旧 Skill 包可能没有 CFF，请按实际提交从上游取得。二次开发请同时报告上游版本和修改版的来源。

A matching digest alone cannot authenticate a publisher. For older Skill archives without CFF, use the exact upstream revision. Report both the original work and any modifications.

## macOS extraction / macOS 解压

Use a fresh destination and keep the ZIP and its external `source-manifest.sha256.json` together. The ZIP excludes the workbench source. For the workbench, check out `website/` at the commit recorded in the manifest.

选择全新的解压目录，把 ZIP 和包外清单放在一起。分发 ZIP 不含工作台源码。需要工作台时，按清单中的提交取 Git 仓库的 `website/`。

```sh
python3 -m zipfile -e piezocatalysis-lca-modeling-skill-source.zip source-python
```

On macOS, an alternative is `ditto -x -k piezocatalysis-lca-modeling-skill-source.zip source-ditto`. Apple Info-ZIP 6.00 on the tested Mac exited with code 50 at a Chinese filename. If extraction stops, set the partial directory aside and extract again to a new path. Verify the archive digest and every file before running tests.

在实测 Mac 上，系统 `/usr/bin/unzip` 遇到中文文件名时以 50 退出。可用上面的 Python 命令，或用 `ditto -x -k piezocatalysis-lca-modeling-skill-source.zip source-ditto`。解压中断时保留残缺目录供排查，换新路径重试。运行测试前在 ZIP 所在目录核对包及文件摘要。使用 ditto 时将下方目录名改为 `source-ditto`。

```sh
python3 - <<'PYTHON'
import hashlib, json, unicodedata
from pathlib import Path

manifest = json.loads(Path("source-manifest.sha256.json").read_bytes())
archive = Path("piezocatalysis-lca-modeling-skill-source.zip")
if hashlib.sha256(archive.read_bytes()).hexdigest() != manifest["archive_sha256"]:
    raise SystemExit("ZIP digest mismatch")
root = Path("source-python/piezocatalysis-lca-modeling-skill")
actual = {}
for path in root.rglob("*"):
    if path.is_symlink():
        raise SystemExit(f"Unexpected link: {path}")
    if path.is_file():
        key = unicodedata.normalize("NFC", path.relative_to(root).as_posix())
        if key in actual:
            raise SystemExit(f"Duplicate path: {key}")
        actual[key] = hashlib.sha256(path.read_bytes()).hexdigest()
if actual != manifest["files"]:
    raise SystemExit("Extracted files differ from manifest")
print(manifest["commit"], len(actual), "files verified")
PYTHON
```

## 在干净目录复验

```sh
python -m zipfile -e ../source-a/piezocatalysis-lca-modeling-skill-source.zip ../source-extracted
cd ../source-extracted/piezocatalysis-lca-modeling-skill
python -m unittest discover -s tests -v
```

在标准库环境中，可选绘图测试按各自条件跳过。可使用现有[绘图依赖](../piezocatalysis-lca-modeling/assets/examples/synthetic-plotting/requirements.txt)补测。Git 或 Gitleaks 缺失时，相应的构建工具用例会报告跳过原因。

Matplotlib 与 Brightway 均从独立环境安装，第三方 wheel 和运行时文件不随源码包分发。Brightway 当前示例按 [Python 3.12 依赖清单](../piezocatalysis-lca-modeling/assets/examples/synthetic-brightway/requirements-macos-python312.txt)复现，旧清单用于历史溯源。附带的 Java 守护 JAR 只含本项目生成的类。openLCA、ASM、Trove 和 Java 编译器另行取得，适用各自许可证。[守护 JAR 构建说明](../piezocatalysis-lca-modeling/scripts/openlca_guard/README.md)

GitHub 自动生成的下载包不运行此入口。正式归档前应对拟用标签单独运行检查，再按用户批准的发布路径归档。
