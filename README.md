# PDF-Toolchain（7z 版 · v1.1.0）

> 本版把隔离解压切换为系统 `7z`，其余逻辑与 v1.0.0 一致；veraPDF 的嵌套 jar 仍用 Python 兜底。

> 给 DeepSeek Harness 用的 PDF 工具链插件。装上即用：**不选库、不勾选、不进设置页**，第一次加载时把依赖全部装好，之后只多出六个 PDF 工具。

插件 ID / 包名：`dsh-pdf-toolchain` · 仓库名：`PDF-Toolchain` · 版本：`1.0.0`

## 它解决什么问题

PDF 处理在手机/无网环境里最麻烦的不是代码，而是依赖：qpdf 要带一堆 `.so`、veraPDF 要 Java、pikepdf 要 wheel、MuPDF 要 WASM。
这个插件把「装好」这一步做成插件启动的一部分：

- 插件加载 → 后台自动拉齐 10 个依赖（逐个 SHA256 校验、独立 manifest、失败不影响其它库）
- 全部就绪 → 六个工具可调用
- 没有设置页、没有勾选界面，安装完成后你只会看到插件已启动

## 工具

| 工具 | 能力 |
| --- | --- |
| `pdf_info` | 识别 PDF 1.x / **PDF 2.0**、页数、加密、元数据、XMP 与 PDF/A 标记、附件、页面尺寸 |
| `pdf_text` | 逐页抽取文本（旧版 1.x 与新版 2.0 都支持），可限页、限字数 |
| `pdf_render` | 按 DPI 渲染成 PNG，输出到 `~/.dsh/pdf-toolchain/out/` |
| `pdf_transform` | qpdf：修复损坏文件、Linearize、压缩流、AES-256 加密 / 解密 |
| `pdf_edit` | pikepdf：合并、拆分、旋转、删页、选页 |
| `pdf_validate` | veraPDF 校验 PDF/A-1a/1b/2a/2b/2u/3a/3b/3u/**4/4e/4f**、UA-1/UA-2；`flavour: pdf2` 走 qpdf 结构自检 |

### 旧版本 / 新版本兼容

- **PDF 1.0 – 1.7** 与 **PDF 2.0** 走同一套解析路径（pikepdf 6 + MuPDF + qpdf 12），`pdf_info` 会直接给出 `format_family`。
- **PDF/A 全代际**：`1a 1b 2a 2b 2u 3a 3b 3u 4 4e 4f`，外加 `ua1 ua2`；不确定时传 `pdf2` 做结构自检。
- 加密文件：`pdf_info --password`、`pdf_transform decrypt/encrypt` 都支持。

## 依赖（自动安装，无需操作）

| 库 | 版本 | 用途 | 许可 |
| --- | --- | --- | --- |
| qpdf | 12.4.2 | 结构修复 / 线性化 / 加密 | Apache-2.0 |
| MuPDF (WASM) | 1.28.6 | 文本抽取 / 光栅化 | AGPL-3.0 |
| veraPDF CLI | 1.31.246 | PDF/A 校验 | GPL-3.0+ / MPL-2.0 |
| pikepdf | 10.18.3 | 页面级编辑 | MPL-2.0 |
| Pillow | 13.0.0 | 图像处理 | MIT-CMU |
| lxml | 6.2.0 | XMP 解析 | BSD-3-Clause |
| packaging | 26.4 | 版本比较 | Apache-2.0 / BSD-2 |
| filetype | 1.2.0 | 文件类型嗅探 | Apache-2.0 |
| JDK 21 | 21.0.12.1 | 运行 veraPDF | GPLv2+CE |
| JDK 27 | 27.0.1.0.3 | 备选运行时 | GPLv2+CE |

安装位置：`~/.dsh/pdf-toolchain/`

```
~/.dsh/pdf-toolchain/
├── libs/<id>/manifest.json   # 每个依赖的版本/来源/SHA256/许可/校验结果
├── libs/<id>/files/          # 载荷
├── index.json                # 汇总清单
├── out/                      # 渲染输出
└── logs/provision.log        # 安装日志
```

`manifest.json` 示例字段：`schema / id / version / group / kind / license / source{archive,sha256,mirror} / dest / installedAt / verify{ok,detail}`。

## 安装

```sh
# 从本仓库安装（插件管理器 / CLI 二选一）
dsh plugin --profile web add /path/to/PDF-Toolchain
```

或在 Harness 里用插件管理器选择本目录。安装后引擎会加载插件；首次调用工具时若依赖尚未装完会自动等待。

## 卸载

```sh
dsh plugin --profile web remove dsh-pdf-toolchain
rm -rf ~/.dsh/pdf-toolchain
```

## 目录结构

```
PDF-Toolchain/
├── index.js            # apply：启动 provisioning + 注册工具
├── lib/
│   ├── catalog.js      # 10 个依赖的来源与校验和
│   ├── provision.js    # 拉取→校验→解压→校验→manifest→状态机
│   ├── tools.js        # 六个工具注册
│   ├── pdfops.py       # pikepdf 结构操作（info / edit）
│   └── unpack.py       # 隔离解压（zip 含软链、tar.gz、veraPDF pack）
├── locale/{en,zh}.json # 插件显示名与描述
├── icon.svg
├── tests/provision.mjs # 本地验收（依赖 + 六项能力）
└── README.md
```

## 验证

```sh
node tests/provision.mjs
```

本机实测（aarch64 / Android proot / Python 3.12）：

```
qpdf 12.4.2          OK
MuPDF 1.28.6         OK（2 页 / 渲染 2056 B）
veraPDF 1.31.246     OK（FAIL on 非 PDF/A 文件 = 校验器正常工作）
info / text / edit / render / transform / validate  6/6 通过
```

## 许可

本插件代码 MIT。各依赖沿用其原始许可（见上表与每个 `manifest.json`）。
MuPDF 为 AGPL-3.0：仅作为独立进程内的 WASM 模块被调用，不分发其源码修改版。
