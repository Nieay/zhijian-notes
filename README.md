# 知简笔记 · Zhijian Notes

一款**纯本地运行**的轻量知识库：三栏布局、Markdown 编辑、思维导图、历史版本，数据全部保存在你自己的电脑上。

![Python](https://img.shields.io/badge/Python-3.8%2B-3776AB?logo=python&logoColor=white)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
[![License](https://img.shields.io/badge/license-MIT-blue)](https://github.com/Nieay/zhijian-notes/blob/main/LICENSE)
[![GitHub](https://img.shields.io/badge/GitHub-Nieay%2Fzhijian--notes-181717?logo=github)](https://github.com/Nieay/zhijian-notes)

> 项目地址：<https://github.com/Nieay/zhijian-notes>
>
> 后端只用 Python 标准库（无 Flask / Django / 任何 pip 包），前端只用原生 HTML/CSS/JS，克隆下来就能跑。

---

## 目录

- [功能特性](#功能特性)
- [运行环境](#运行环境)
- [快速开始](#快速开始)
- [第一次使用](#第一次使用)
- [使用指南](#使用指南)
- [数据、备份与迁移](#数据备份与迁移)
- [配置项](#配置项)
- [项目结构](#项目结构)
- [上传到 GitHub](#上传到-github)
- [常见问题](#常见问题)
- [HTTP API](#http-api)
- [许可证](#许可证)

---

## 功能特性

| 功能 | 说明 |
| --- | --- |
| 本地优先 | 服务只监听 `127.0.0.1`，数据存本地 SQLite，不联网、不上传 |
| 零第三方依赖 | 只需 Python 3.8+，无需 `pip install` |
| 中英双语 | 左下角 🌐 一键切换中文 / English，界面、菜单、提示、帮助全部跟随，选择会被记住 |
| 应用图标 | 自带图标（紫色书本），已设为网页 favicon，可另存为桌面快捷方式图标（`web/icon.ico`） |
| 三栏布局 | 左侧目录树 / 中间笔记列表 / 右侧编辑器，左右两栏可分别收起展开（Alt+1 / Alt+2），状态自动记住 |
| 多级目录 | 项目文件夹可无限嵌套，逐级缩进，每个目录（含子目录）都能展开收起 |
| 目录操作菜单 | 目录行尾「⋯」可新建子文件夹、新建笔记、重命名、设置图标、移动、删除 |
| 笔记操作菜单 | 笔记行尾同样是「⋯」：重命名、设置图标、移动到文件夹、删除（删除前确认），左侧树与中间列表都支持 |
| 拖拽移动 | 笔记和文件夹都能拖到任意目录；也可用弹窗选择目标目录，文件夹移动带整棵子树且防环 |
| Markdown 编辑 | 编辑 / 分屏 / 预览 / 脑图四种模式，自动保存 |
| 富文本格式 | 标题 H1–H6、无序/有序/任务/已完成/引用列表、表格、加粗斜体下划线、字体字号颜色 |
| 查找替换 | `Ctrl+F` 在当前笔记内查找、定位、逐个或全部替换，可区分大小写 |
| 思维导图 | 脑图节点可直接增删改，与 Markdown 大纲双向联动，节点可关联到其他笔记 |
| 历史版本 | 每次修改/删除/重新导入前自动存档，可预览任意版本并一键恢复 |
| 自动备份 | 每次启动自动备份数据库，也可手动一键备份 |
| 迁移导入 | 通用导入：填路径自动识别思源（.sy）、XMind（.xmind）、Markdown/TXT/HTML/DOCX/CSV；实时显示导入进度，默认不联网抓外链图片 |
| 图片本地化 | 思源附件、XMind 内嵌图片、网络图片都会复制到本地 `data/assets/` |
| 多格式导出 | 笔记导出 Markdown/TXT；脑图导出 JSON/SVG/XMind |
| 图标区分 | 文件夹和笔记都可设置 emoji 图标 |

---

## 运行环境

- **Python 3.8 或更高版本**（Windows / macOS / Linux 均可）
- 任意现代浏览器（Chrome / Edge / Firefox / Safari）
- 不需要数据库服务、不需要 Node.js、不需要联网

检查 Python 是否就绪：

```bash
python --version     # Windows
python3 --version    # macOS / Linux
```

输出 `Python 3.8.x` 及以上即可。

---

## 快速开始

### 方式一：Windows（推荐）

1. 安装 Python：到 <https://www.python.org/downloads/> 下载安装包，安装时**务必勾选 `Add Python to PATH`**。
2. 获取项目（任选其一）：
   - 下载本仓库 ZIP 并解压；
   - 或执行 `git clone https://github.com/Nieay/zhijian-notes.git`（项目地址：<https://github.com/Nieay/zhijian-notes>）。
3. 进入项目目录，**双击 `start.bat`**。
4. 浏览器会自动打开 <http://127.0.0.1:8765>；若没有自动打开，手动在地址栏输入该地址。
5. 关闭黑色命令行窗口（或按 `Ctrl+C`）即停止服务。

> 首次启动会在项目目录下自动生成 `data/`（数据库 + 附件），无需手动创建。

### 方式二：macOS / Linux

```bash
cd zhijian-notes
chmod +x start.sh      # 只需执行一次
./start.sh
```

然后浏览器访问 <http://127.0.0.1:8765>，`Ctrl+C` 停止。

### 方式三：命令行（任意平台）

```bash
cd zhijian-notes
python server.py --open        # --open 表示启动后自动打开浏览器
```

常用变体：

```bash
python server.py               # 只启动，不自动开浏览器
python server.py 9000 --open   # 使用 9000 端口
python server.py --help        # 查看帮助
```

### 局域网 / 手机访问（可选）

默认只允许本机访问。如需同一 Wi-Fi 下的手机或另一台电脑访问：

```bash
# macOS / Linux
ZHIJIAN_HOST=0.0.0.0 python server.py

# Windows PowerShell
$env:ZHIJIAN_HOST="0.0.0.0"; python server.py

# Windows CMD
set ZHIJIAN_HOST=0.0.0.0 && python server.py
```

然后在手机浏览器访问 `http://电脑的局域网IP:8765`（如 `http://192.168.1.10:8765`）。

> ⚠️ 本项目**没有登录和权限控制**，只建议在家庭/公司内网等可信环境开启，不要直接暴露到公网。

---

## 第一次使用

### 1. 新建一个项目文件夹

左侧栏点击 **「新建项目文件夹」**，输入名称（例如「工作笔记」）回车。

### 2. 在文件夹里建笔记

鼠标移到文件夹上，行尾出现 **「⋯」** → 点开 → **「📝 新建笔记」**。也可以点左上「新建」直接建一篇（默认在顶层）。

### 3. 编辑

- 点击标题栏改标题，正文区直接写 Markdown，**自动保存**（右上显示「已保存」）。
- 顶部工具栏可设置标题级别、列表、表格、字体/字号/颜色、加粗斜体下划线。
- 右上角切换 **编辑 / 分屏 / 预览 / 脑图** 四种模式。
- `Ctrl+F` 打开查找替换。

### 4. 导入旧笔记（可选）

点击左下角 **「导入笔记」**，把要导入的**文件或目录路径**填进去（**每行一个**），类型默认「自动识别」，无需区分格式：

| 你填的路径 | 自动识别为 |
| --- | --- |
| 思源「设置 → 关于」里的工作空间路径，例如 `C:\Users\你的用户名\SiYuan\data` | 思源笔记 |
| `.xmind` 文件，或放脑图的目录 | XMind 脑图 |
| `.md` / `.txt` / `.html` / `.docx` / `.csv` 文件或目录 | 其他笔记 |
| 同时放了脑图和文档的目录 | 两类都导入 |

也可以在「导入类型」里手动指定，适合路径结构特殊的情况。

- 导入**只读取**源文件，不会修改或删除你原来的思源 / XMind 数据。
- **不会卡在「导入中」**：默认**不联网**抓取笔记里的外链图片（图片保留原地址，正文照常导入），只在本地复制真实存在的附件；需要本地化外链图片时，才勾选「同时下载笔记里的网络图片」（最多 30 张 / 20 秒，超时自动跳过）。
- 导入时按钮上会实时显示进度（如 `导入中… 已处理 281/311`），文件多时也能看出还在动。
- 单次最多导入 5000 篇，超出会提示按子文件夹分批导入；超大目录（如整个盘）建议选具体子目录。
- 重复导入会按来源路径**更新**已有笔记，不会产生重复副本。
- 路径中包含「模板」或 `template` 的 XMind 会自动归入顶层「模板」目录。
- 需要思源的历史快照时，勾选「同时导入思源历史版本」。

---

## 使用指南

### 界面布局

```
┌──────────────┬──────────────┬────────────────────────────┐
│  目录树       │  笔记列表     │  编辑器                     │
│  全部/我的笔记 │  筛选结果     │  标题 + 工具栏 + 正文        │
│  项目文件夹    │              │  历史版本 / 导出 / 删除      │
└──────────────┴──────────────┴────────────────────────────┘
```

- **左侧目录树**：始终显示全部文件夹和笔记，不受来源筛选影响。
- **中间列表**：点来源分类（全部笔记 / 我的笔记 / 思源导入 / XMind 导入 / 其他导入…）或标签、搜索时，只刷新这一列。
- **来源分类只显示有内容的**：没导入过思源就不会出现「思源导入」，删空了某个来源它也会自动消失；空库时只剩「全部笔记」。以后支持更多来源时也会按同样规则自动出现。
- **右侧编辑器**：打开当前笔记。

### 目录与笔记

- 目录按层级缩进，每个目录（含只有笔记的子目录）前的 **▾/▸** 都能折叠，折叠时连里面的笔记一起隐藏。
- 顶部「全部展开 / 全部收起」可一键切换。
- **切换语言**：左下角 **🌐 EN / 🌐 中** 一键切换界面语言，菜单、提示、弹窗、帮助都会跟着变，记住你的选择；笔记内容本身不会被翻译。
- **收起分栏**：编辑区左上角「☰ 侧栏」「☰ 列表」分别收起左侧目录树和笔记列表，快捷键 `Alt+1` / `Alt+2`；侧栏标题右侧的 `«`、列表右上角的 `«` 也能一步收起，再点一次展开。
- 目录行尾 **「⋯」** 菜单：新建子文件夹、新建笔记、重命名、设置图标、移动文件夹、删除文件夹。
- 笔记行尾也同样是 **「⋯」** 菜单：重命名、设置图标、移动到文件夹、删除笔记（删除前会确认；右上角「删除」按钮效果相同）。
- 文件夹和子文件夹都支持改名：菜单里点「✏️ 重命名」，或直接**双击目录名**；同一级下重名会被提示，不会覆盖。
- 删除文件夹时，里面的笔记会移到上级目录，不会被删除。

### 移动与整理

- **拖拽**：把笔记行或文件夹行直接拖到左侧任意文件夹上。
- **弹窗**：笔记行尾「⋯」→「移动到文件夹」，或目录「⋯」→「移动文件夹」，树形选择目标。
- 文件夹移动会带着全部子文件夹和笔记一起走，且不能移到自己的子目录里（防止成环）。
- 移动笔记前会自动保存一个历史版本。

### 编辑与格式

| 操作 | 说明 |
| --- | --- |
| 标题 | 工具栏「标题」下拉选择 H1–H6 |
| 列表 | 「列表」下拉：无序、有序、任务、已完成、引用 |
| 表格 | 「表格」选择行列数（2–6）插入 Markdown 表格 |
| 文字样式 | 选中文字后设字体、字号、颜色、B/I/U；「更多」可自定义颜色 |
| 查找替换 | `Ctrl+F`，支持上一个/下一个/替换/全部替换/区分大小写 |

### 思维导图

1. 切换到 **「脑图」** 模式。
2. 节点右侧按钮：`＋` 加子节点、`✎` 改名、`🔗` 关联笔记、`×` 删除节点。
3. 脑图数据保存在正文的 ` ```mindmap ` 代码块里，同时自动生成「## 思维导图大纲」，两者双向同步。
4. 在 **「预览」** 模式可看到渲染后的 SVG 脑图，带链接的节点可点击跳转。

### 历史版本与备份

- 编辑器右上 **「🕗 历史版本」**：
  - 查看这篇笔记的所有历史版本（时间、原因、字数）；
  - 点任意版本预览当时内容，**一键恢复**；
  - 恢复前会自动把当前内容再存一份，双向可回溯。
- 同一弹窗里点 **「立即备份数据库」** 可手动全量备份。
- 服务每次启动都会自动备份到 `data/backups/`（保留最近 10 份）。

### 导出

点「导出」：

- 笔记：Markdown（.md，保留文字样式）、纯文本（.txt）
- 思维导图：JSON、SVG 图片、XMind 文件

### 快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl + S` | 保存当前笔记 |
| `Ctrl + N` | 新建笔记 |
| `Ctrl + B` | 加粗 |
| `Ctrl + F` | 查找 / 替换 |

---

## 数据、备份与迁移

### 数据放在哪

```
data/
├── notes.db          # SQLite 数据库：全部笔记、文件夹、历史版本
├── notes.db-wal      # 运行时日志文件（正常现象）
├── assets/           # 图片等附件（导入时自动本地化）
└── backups/          # 启动时/手动备份的数据库
```

### 备份

- 简单可靠：**停止服务后，复制整个 `data/` 目录**。
- 或用「历史版本 → 立即备份数据库」，备份文件在 `data/backups/`。

### 换电脑

1. 在新电脑装好 Python，克隆/解压本项目；
2. 把旧电脑的整个 `data/` 目录复制到新项目目录下；
3. 启动即可，笔记、附件、历史版本都在。

### 重置为空白库

停止服务，删除 `data/` 目录，重新启动会自动初始化空库。**删除前请确认已备份**。

---

## 配置项

### 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `ZHIJIAN_PORT` | `8765` | 监听端口 |
| `ZHIJIAN_HOST` | `127.0.0.1` | 监听地址，局域网访问改为 `0.0.0.0` |
| `ZHIJIAN_DATA_DIR` | `./data` | 数据目录，可指到任意位置（如移动硬盘） |

示例：把数据放到 D 盘

```bash
# Windows CMD
set ZHIJIAN_DATA_DIR=D:\my-notes-data && python server.py

# macOS / Linux
ZHIJIAN_DATA_DIR=/Volumes/USB/notes python server.py
```

### 命令行参数

```
python server.py [端口] [--open]
```

| 参数 | 说明 |
| --- | --- |
| `端口` | 数字，覆盖默认 8765 |
| `--open` | 启动后自动打开浏览器 |
| `--help` | 显示帮助 |

---

## 项目结构

```
zhijian-notes/
├── server.py          # HTTP 服务、路由、SQLite、导入导出调度
├── importers.py       # 思源 / XMind / 通用格式解析与图片本地化
├── versions.py        # 独立的历史版本模块（快照、恢复、清理）
├── web/
│   ├── index.html     # 页面结构
│   ├── app.js         # 前端逻辑（无框架）
│   ├── i18n.js        # 中英文文案与切换逻辑
│   ├── style.css      # 样式
│   ├── icon.svg/.png  # 应用图标（favicon / 桌面快捷方式）
│   └── icon.ico       # Windows 图标
├── start.bat          # Windows 一键启动
├── start.sh           # macOS / Linux 一键启动
├── requirements.txt   # 说明：无第三方依赖
├── README.md
├── LICENSE
├── .gitignore         # 已排除 data/ 等本地数据
└── .gitattributes     # 统一换行符（.sh 用 LF，.bat 用 CRLF）
```

> 首次启动后会自动生成 `data/` 目录（数据库、附件、备份），该目录不进版本库。

---

## 上传到 GitHub

> 本项目已发布在 **<https://github.com/Nieay/zhijian-notes>**，直接用 `git clone` 即可。
> 下面这节是给**想把它放自己账号下**（备份 / 二次开发 / 提 PR）的人看的，只是本地使用的话可以跳过。

`.gitignore` 已经排除了 `data/`、`__pycache__/` 等，**你的笔记不会被上传**。
仓库已经 `git init -b main` 并完成首次提交（远端指向 `https://github.com/Nieay/zhijian-notes.git`），你只需配置身份、提交、推送自己的改动。

### 1. 配置 Git 身份并提交

首次使用 Git 需要先配置作者信息（已配置可跳过）：

```bash
git config --global user.name "你的名字"
git config --global user.email "你的邮箱"
```

然后提交（在项目目录下执行）：

```bash
git commit -m "feat: 知简笔记 v1.0.0"
```

> 如果目录里没有 `.git`（例如你复制了文件而不是克隆仓库），先补上：
>
> ```bash
> git init -b main
> git add .
> git commit -m "feat: 知简笔记 v1.0.0"
> ```

### 2. 确认敏感数据没有进入版本库

```bash
git ls-files | grep -i data     # 应为空
```

如果误加了 `data/`，执行：

```bash
git rm -r --cached data
git commit -m "chore: 移除本地数据目录"
```

### 3. 在 GitHub 创建仓库

浏览器打开 <https://github.com/new>：

- **Repository name**：`zhijian-notes`
- **Description**：`纯本地运行的轻量知识库，零第三方依赖`
- **不要**勾选 “Add a README file”、“Add .gitignore”、“Choose a license”（项目里已有）
- 点击 **Create repository**

### 4. 关联远程仓库并推送

```bash
# 本项目的官方仓库是 https://github.com/Nieay/zhijian-notes
# 若要上传到自己的账号，把下面 URL 里的 Nieay 换成你的 GitHub 用户名
git remote add origin https://github.com/Nieay/zhijian-notes.git
git push -u origin main
```

> 推荐用 SSH：`git remote add origin git@github.com:Nieay/zhijian-notes.git`（同样把 `Nieay` 换成你的用户名）
> 首次推送需要配置 GitHub 账号的 Personal Access Token 或 SSH Key。

### 5. 完善仓库信息（建议）

- 仓库页右侧 **About** → 填简介，勾选 **Topics**（`notes` `markdown` `sqlite` `self-hosted` `knowledge-base`）
- 打一个版本标签：

```bash
git tag v1.0.0
git push origin v1.0.0
```

之后在 GitHub **Releases** 里基于该标签发布，附上 ZIP 源码包，别人下载解压就能用。

---

## 常见问题

**Q：双击 `start.bat` 闪一下就没了？**

说明没找到可用的 Python。打开命令行执行 `python --version`：

- 提示「不是内部或外部命令」→ 重新安装 Python 并勾选 `Add Python to PATH`；
- 能输出版本号 → 在项目目录执行 `python server.py` 查看具体报错。

**Q：提示端口被占用？**

多半是已经启动了一个实例。直接访问 <http://127.0.0.1:8765> 即可；需要同时跑多个实例时换端口：`python server.py 9001`。

**Q：会修改我的思源 / XMind 原始文件吗？**

不会。导入过程只读取源文件，解析后写入本项目自己的 `data/notes.db`，原始文件不受影响。

**Q：数据存在云端吗？**

不存在。服务只监听本机回环地址，所有数据都在你电脑的 `data/` 目录里，断网也能用。

**Q：怎么备份 / 换电脑？**

停止服务，复制整个 `data/` 目录。详见[数据、备份与迁移](#数据备份与迁移)。

**Q：图片会丢吗？**

不会。导入时思源附件、XMind 内嵌图片会自动复制到 `data/assets/` 并改写为本地地址；笔记里的**外链图片默认保留原地址**（不联网抓取，避免网络不通时导出卡住），需要本地化时在导入框勾选「同时下载笔记里的网络图片」。备份时连同 `data/assets/` 一起复制即可。

**Q：杀毒软件报毒 / 拦截？**

`.bat` 只是调用 `python server.py`，部分杀软对脚本较敏感。可手动执行 `python server.py --open` 启动，或把项目目录加入信任。

**Q：支持多用户、登录、协作吗？**

不支持。这是个人本地知识库，没有账号体系。局域网开放访问前请确认网络环境可信。

---

## HTTP API

前端调用的是普通 JSON 接口，也可用于脚本/自动化：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/state` | 笔记本、标签、来源统计 |
| GET | `/api/folders` | 全部目录（含层级与笔记数） |
| GET | `/api/notes?q=&source=&folder=&tag=` | 笔记列表（带筛选） |
| GET | `/api/note?id=` | 单篇笔记全文 |
| POST | `/api/note` | 新建或更新笔记（`id` 为空则新建） |
| DELETE | `/api/note?id=` | 删除笔记（删除前自动存版本） |
| POST | `/api/folder` | 新建目录（`name`、`parent_id`） |
| DELETE | `/api/folder?id=` | 删除目录（笔记移到上级） |
| POST | `/api/folder/move` | 移动目录（`id`、`parent_id`） |
| POST | `/api/note/move` | 移动笔记（`id`、`folder_id`） |
| POST | `/api/import/run` | 执行导入（通用：`{paths, kind, downloadImages}`，kind 可为 auto/siyuan/xmind/other） |
| GET | `/api/import/progress` | 导入进度（`running / phase / done / total`），导入时可轮询 |
| GET | `/api/versions?id=` | 某篇笔记的历史版本列表 |
| POST | `/api/version/restore` | 恢复到指定版本（`id`） |
| GET | `/api/export?id=&format=` | 导出（`md`/`txt`/`json`/`svg`/`xmind`） |
| GET | `/api/asset?name=` | 读取本地附件 |

---

## 许可证

[MIT](LICENSE) © 2026 Zhijian Notes contributors

欢迎提 Issue 和 PR：<https://github.com/Nieay/zhijian-notes/issues>

仓库地址：<https://github.com/Nieay/zhijian-notes>
