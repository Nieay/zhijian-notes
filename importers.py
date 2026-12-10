# -*- coding: utf-8 -*-
"""思源笔记 / XMind 导入器：把现有笔记转换为本应用的 Markdown 笔记。

只读取源文件，绝不修改用户的原始笔记。
"""
import os
import re
import time
import html
import json
import zipfile
import hashlib
import shutil
import mimetypes
import datetime
import urllib.request
import xml.etree.ElementTree as ET
from urllib.parse import quote, unquote, urlparse


def now_iso():
    return datetime.datetime.now().isoformat(timespec="seconds")


# 扫描保护：单个目录最多看这么多文件、单个文本最多读这么大，
# 防止误填盘符根目录/超大目录时导入「卡住」很久。
MAX_SCAN_FILES = 20000
MAX_TEXT_BYTES = 8 * 1024 * 1024
# 单次导入的笔记数上限：误填盘符根目录时不至于解析几万个文件
MAX_IMPORT_NOTES = 5000
_TRUNCATED = {"hit": False}


def reset_truncated():
    _TRUNCATED["hit"] = False


def truncated():
    return bool(_TRUNCATED["hit"])

# 导入进度回调（由 server 注册，前端据此显示「已处理 x/y」）
_PROGRESS_CB = None


def set_progress_callback(cb):
    global _PROGRESS_CB
    _PROGRESS_CB = cb


def _notify(done, total, phase=""):
    cb = _PROGRESS_CB
    if cb:
        try:
            cb(done, total, phase)
        except Exception:
            pass


def stable_id(prefix, key):
    return prefix + "-" + hashlib.md5(key.encode("utf-8")).hexdigest()[:16]


def sy_time(value):
    if not value or len(str(value)) < 14:
        return now_iso()
    try:
        return datetime.datetime.strptime(str(value)[:14], "%Y%m%d%H%M%S").isoformat(timespec="seconds")
    except Exception:
        return now_iso()


def file_time(path):
    try:
        return datetime.datetime.fromtimestamp(os.path.getmtime(path)).isoformat(timespec="seconds")
    except Exception:
        return now_iso()


def asset_url(name):
    return "/api/asset/" + quote(os.path.basename(name), safe="")


def copy_assets(src_root, target, prefix=""):
    """把源附件目录复制到应用附件目录，返回源相对路径 -> 目标文件名映射。"""
    mapping = {}
    if not target or not src_root or not os.path.isdir(src_root):
        return mapping
    os.makedirs(target, exist_ok=True)
    for root, dirs, files in os.walk(src_root):
        dirs[:] = [d for d in dirs if d not in (".git", "node_modules")]
        for fn in files:
            src = os.path.join(root, fn)
            rel = os.path.relpath(src, src_root).replace(os.sep, "/")
            name = prefix + fn
            dst = os.path.join(target, name)
            if os.path.isfile(dst) and os.path.abspath(dst) != os.path.abspath(src):
                same = os.path.getsize(dst) == os.path.getsize(src)
                if same:
                    with open(dst, "rb") as f1, open(src, "rb") as f2:
                        while True:
                            b1, b2 = f1.read(65536), f2.read(65536)
                            if b1 != b2:
                                same = False
                                break
                            if not b1:
                                break
                if not same:
                    name = prefix + stable_id("a", rel) + "-" + fn
                    dst = os.path.join(target, name)
            if not os.path.isfile(dst):
                try:
                    shutil.copy2(src, dst)
                except Exception:
                    continue
            mapping[rel] = name
            mapping["assets/" + rel] = name
            mapping.setdefault(fn, name)
    return mapping


def resolve_asset(src, mapping):
    if not src or not mapping:
        return None
    key = unquote(str(src).strip())
    if key.lower().startswith("xap:"):
        key = key[4:]
    key = key.lstrip("/")
    for candidate in (key, key.replace("\\", "/"), os.path.basename(key)):
        if candidate in mapping:
            return mapping[candidate]
    return None


def rewrite_asset_refs(text, mapping):
    """把 Markdown / HTML 里的附件路径改写成本应用附件接口。"""
    if not text or not mapping:
        return text

    def repl(match):
        name = resolve_asset(match.group(2), mapping)
        if not name:
            key = str(match.group(2)).strip()
            if key.startswith("assets/"):
                return match.group(1) + asset_url(os.path.basename(key)) + match.group(3)
            return match.group(0)
        return match.group(1) + asset_url(name) + match.group(3)

    return re.sub(r"(\]\(|src=[\"'])([^\)\"']+)([\)\"'])", repl, text)


# ---------------------------------------------------------------------------
# 网络图片下载（默认关闭，带条数与时长预算）
# ---------------------------------------------------------------------------
# 导入时联网抓图，在网络不通、走系统代理或图片站点挂起时会让整个导入
# 看起来「永远卡在导入中」。所以默认不联网：只改写在本地真实存在的附件，
# 网络图片保留原始链接。用户勾选后才会下载，且有条数和总时长上限。
_WEB_IMG = {"allow": False, "left": 0, "deadline": 0.0}
_NO_PROXY_OPENER = None
_WEB_IMG_MAX_BYTES = 20 * 1024 * 1024


def configure_web_images(allow=False, max_count=30, max_seconds=20.0):
    """每次导入开始前调用：是否联网抓图、最多抓几张、最长抓多久。"""
    _WEB_IMG["allow"] = bool(allow)
    _WEB_IMG["left"] = int(max_count) if allow else 0
    _WEB_IMG["deadline"] = time.monotonic() + float(max_seconds)


def web_images_allowed():
    return bool(_WEB_IMG["allow"])


def _web_opener():
    """不使用系统代理的 opener，避免代理隧道握手挂死。"""
    global _NO_PROXY_OPENER
    if _NO_PROXY_OPENER is None:
        _NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    return _NO_PROXY_OPENER


def download_web_images(text, target):
    """把笔记里引用的网络图片下载到本地，失败的引用保持原样。"""
    if not target or not text or not _WEB_IMG["allow"]:
        return text
    os.makedirs(target, exist_ok=True)
    cache = {}

    def repl(match):
        url = match.group(2).strip().replace("&amp;", "&")
        if not re.match(r"^https?://", url, re.I):
            return match.group(0)
        key = hashlib.md5(url.encode("utf-8")).hexdigest()[:16]
        name = cache.get(url)
        if not name:
            existing = [f for f in os.listdir(target) if f.startswith("webimg-" + key + ".")]
            if existing:
                name = existing[0]
            else:
                # 预算用尽就不再多等一秒，直接保留原链接
                if _WEB_IMG["left"] <= 0 or time.monotonic() > _WEB_IMG["deadline"]:
                    return match.group(0)
                _WEB_IMG["left"] -= 1
                try:
                    parsed = urlparse(url)
                    referer = parsed.scheme + "://" + parsed.netloc + "/"
                    req = urllib.request.Request(url, headers={
                        "User-Agent": "Mozilla/5.0", "Referer": referer,
                    })
                    with _web_opener().open(req, timeout=6) as resp:
                        data = resp.read(_WEB_IMG_MAX_BYTES)
                        ctype = resp.headers.get("Content-Type", "")
                    if not data or len(data) >= _WEB_IMG_MAX_BYTES or not ctype.lower().startswith("image/"):
                        return match.group(0)
                    ext = resource_ext(parsed.path, data, ctype)
                    name = "webimg-" + key + ext
                    with open(os.path.join(target, name), "wb") as f:
                        f.write(data)
                except Exception:
                    return match.group(0)
            cache[url] = name
        return match.group(1) + asset_url(name) + match.group(3)

    return re.sub(r"(\]\(|src=[\"'])((?:https?://)[^\)\"'\s]+)([\)\"'])", repl, text)


# ---------------------------------------------------------------------------
# 思源笔记 .sy -> Markdown
# ---------------------------------------------------------------------------

def sy_inline_basic(children):
    parts = []
    for node in children or []:
        t = node.get("Type")
        if t == "NodeText":
            parts.append(node.get("Data", "") or "")
        elif t == "NodeTextMark":
            txt = node.get("TextMarkTextContent", "") or ""
            marks = set((node.get("TextMarkType") or "").split())
            if "code" in marks:
                txt = "`" + txt + "`"
            if "mark" in marks:
                txt = "==" + txt + "=="
            if "em" in marks:
                txt = "*" + txt + "*"
            if "strong" in marks:
                txt = "**" + txt + "**"
            parts.append(txt)
        elif t == "NodeBr":
            parts.append("\n")
        elif t == "NodeImage":
            src = ""
            for c in node.get("Children", []) or []:
                if c.get("Type") == "NodeLinkDest":
                    src = c.get("Data", "") or ""
            if src:
                parts.append("![image](%s)" % src)
        elif t == "NodeLinkDest":
            parts.append("(" + (node.get("Data", "") or "") + ")")
        elif t in ("NodeKramdownSpanIAL", "NodeBackslash"):
            continue
    return "".join(parts)


def sy_inline(children):
    """处理普通文本与 `![图片](assets/...)` 组合。"""
    children = children or []
    types = {n.get("Type") for n in children}
    if "NodeBang" in types:
        alt = ""
        src = ""
        for n in children:
            if n.get("Type") == "NodeLinkText" and not alt:
                alt = n.get("Data", "") or ""
            if n.get("Type") == "NodeLinkDest" and not src:
                src = n.get("Data", "") or ""
        skip = {
            "NodeBang", "NodeOpenBracket", "NodeLinkText", "NodeCloseBracket",
            "NodeOpenParen", "NodeLinkDest", "NodeCloseParen", "NodeKramdownSpanIAL",
        }
        rest = sy_inline_basic([n for n in children if n.get("Type") not in skip])
        return rest.strip() + ("\n\n" if rest.strip() else "") + "![%s](%s)" % (alt, src)
    return sy_inline_basic(children)


def render_list(node, indent=0):
    out = []
    ordered = (node.get("ListData") or {}).get("Typ") == 1
    idx = 0
    for li in node.get("Children", []) or []:
        if li.get("Type") != "NodeListItem":
            continue
        idx += 1
        marker = ("%d. " % idx) if ordered else "- "
        text_parts = []
        nested = []
        for child in li.get("Children", []) or []:
            ct = child.get("Type")
            if ct == "NodeList":
                nested.append(render_list(child, indent + 1))
            elif ct == "NodeParagraph":
                txt = sy_inline(child.get("Children", [])).strip()
                if txt:
                    text_parts.append(txt)
            else:
                sub = sy_blocks([child], indent + 1)
                if sub:
                    nested.append(sub)
        out.append("  " * indent + marker + " ".join(text_parts))
        for block in nested:
            out.extend(block)
    return out


def render_table(node):
    rows = []
    for row in node.get("Children", []) or []:
        rt = row.get("Type")
        if rt == "NodeTableRow":
            rows.append(row)
        else:
            # 有些版本把行包在 NodeTableHead / 其它容器里
            for inner in row.get("Children", []) or []:
                if inner.get("Type") == "NodeTableRow":
                    rows.append(inner)
    def cell_text(cell):
        parts = []
        for c in cell.get("Children", []) or []:
            ct = c.get("Type")
            if ct == "NodeParagraph":
                txt = sy_inline(c.get("Children", [])).strip()
            elif ct in ("NodeText", "NodeTextMark", "NodeImage", "NodeBr",
                        "NodeLinkDest", "NodeBang", "NodeInlineElement", "NodeSpan"):
                txt = sy_inline([c]).strip()
            else:
                txt = " ".join(x.strip() for x in sy_blocks([c]) if x.strip())
            if txt:
                parts.append(txt.replace("\n", " "))
        return " ".join(parts).strip()

    table = []
    for row in rows:
        cells = []
        for cell in row.get("Children", []) or []:
            if cell.get("Type") != "NodeTableCell":
                continue
            cells.append(cell_text(cell).replace("|", "\\|"))
        if cells:
            table.append(cells)
    if not table:
        return []
    width = max(len(r) for r in table)
    table = [r + [""] * (width - len(r)) for r in table]
    lines = ["| " + " | ".join(table[0]) + " |", "| " + " | ".join(["---"] * width) + " |"]
    for row in table[1:]:
        lines.append("| " + " | ".join(row) + " |")
    lines.append("")
    return lines


def sy_blocks(children, indent=0):
    lines = []
    for node in children or []:
        t = node.get("Type")
        if t == "NodeDocument":
            continue
        if t == "NodeHeading":
            level = max(1, min(6, int(node.get("HeadingLevel") or 1)))
            lines.append("#" * level + " " + sy_inline(node.get("Children", [])).strip())
            lines.append("")
        elif t == "NodeParagraph":
            txt = sy_inline(node.get("Children", [])).strip()
            if txt:
                lines.append("  " * indent + txt)
                if indent == 0:
                    lines.append("")
        elif t == "NodeList":
            lines.extend(render_list(node, indent))
            if indent == 0:
                lines.append("")
        elif t == "NodeCodeBlock":
            lang = ""
            code = []
            for c in node.get("Children", []) or []:
                if c.get("Type") == "NodeCodeBlockFenceInfoMarker":
                    lang = "".join(x.get("Data", "") or "" for x in c.get("Children", []) or [])
                elif c.get("Type") == "NodeCodeBlockCode":
                    code.append(c.get("Data", "") or "")
            lines.append("```" + lang.strip())
            lines.append("".join(code).rstrip("\n"))
            lines.append("```")
            lines.append("")
        elif t == "NodeTable":
            lines.extend(render_table(node))
        elif t == "NodeThematicBreak":
            lines.append("---")
            lines.append("")
        elif t == "NodeBlockquote":
            inner = sy_blocks(node.get("Children", []), indent)
            lines.extend(("  " * indent + "> " + x) if x else "> " for x in inner)
            lines.append("")
        elif t in ("NodeHTMLBlock", "NodeMathBlock"):
            raw = node.get("Data") or ""
            if raw.strip():
                lines.append("```")
                lines.append(raw.strip())
                lines.append("```")
                lines.append("")
        elif node.get("Children"):
            lines.extend(sy_blocks(node.get("Children"), indent))
    return lines


def sy_document_to_markdown(data):
    props = data.get("Properties") or {}
    children = data.get("Children") or []
    body = "\n".join(sy_blocks(children)).strip()
    body = re.sub(r"\n{4,}", "\n\n\n", body)
    return (props.get("title") or "未命名文档"), body


def sy_readable_folder(siyuan_data_dir, nb_key, folder):
    """把思源目录里的文档 ID 路径转换成可读的文档标题路径。"""
    if not folder:
        return ""
    labels = []
    current = os.path.join(siyuan_data_dir, nb_key)
    for segment in folder.split(os.sep):
        if not segment:
            continue
        label = segment
        sy_file = os.path.join(current, segment + ".sy")
        if os.path.isfile(sy_file):
            try:
                with open(sy_file, encoding="utf-8") as f:
                    data = json.load(f)
                label = (data.get("Properties") or {}).get("title") or segment
            except Exception:
                pass
        labels.append(label)
        current = os.path.join(current, segment)
    return os.sep.join(labels)


def collect_siyuan(siyuan_data_dir, asset_target=None, include_history=False,
                   history_notebook="思源历史版本"):
    """扫描思源工作库，返回标准化笔记列表。

    include_history=True 时连 history/ 目录下的历史快照一起导入。
    """
    siyuan_data_dir = os.path.abspath(siyuan_data_dir)
    notes = []
    if not os.path.isdir(siyuan_data_dir):
        return notes

    # 笔记本名称来自 .siyuan/conf.json
    notebook_names = {}
    for entry in os.listdir(siyuan_data_dir):
        conf = os.path.join(siyuan_data_dir, entry, ".siyuan", "conf.json")
        if os.path.isfile(conf):
            try:
                with open(conf, encoding="utf-8") as f:
                    notebook_names[entry] = (json.load(f).get("name") or entry)
            except Exception:
                notebook_names[entry] = entry

    sy_files = []
    for root, dirs, files in os.walk(siyuan_data_dir):
        dirs[:] = [d for d in dirs if d not in ("history", ".siyuan", "assets", "storage", "widgets", "plugins", "templates")]
        for fn in files:
            if fn.lower().endswith(".sy"):
                sy_files.append((os.path.join(root, fn), False))

    if include_history:
        history_dir = os.path.join(os.path.dirname(siyuan_data_dir.rstrip("/\\")), "history")
        if os.path.isdir(history_dir):
            for root, dirs, files in os.walk(history_dir):
                for fn in files:
                    if fn.lower().endswith(".sy"):
                        sy_files.append((os.path.join(root, fn), True))

    # 复制附件（含子目录），建立源路径到目标文件名的映射
    asset_map = copy_assets(os.path.join(siyuan_data_dir, "assets"), asset_target)

    for _i, (path, is_history) in enumerate(sy_files, 1):
        if len(notes) >= MAX_IMPORT_NOTES:
            _TRUNCATED["hit"] = True
            break
        if _i % 20 == 1:
            _notify(_i, len(sy_files), "思源笔记")
        try:
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
        except Exception:
            continue
        title, body = sy_document_to_markdown(data)
        if not body and not title:
            continue
        if is_history:
            notebook = history_notebook
            folder = ""
        else:
            rel = os.path.relpath(path, siyuan_data_dir)
            parts = rel.split(os.sep)
            nb_key = parts[0] if len(parts) > 1 else "思源笔记"
            notebook = notebook_names.get(nb_key, nb_key)
            folder = os.path.dirname(os.path.relpath(path, os.path.join(siyuan_data_dir, nb_key)))
            folder = sy_readable_folder(siyuan_data_dir, nb_key, folder)
        # 下载网络图片，并把思源附件路径改写成本应用的附件接口
        body = download_web_images(body, asset_target)
        body = rewrite_asset_refs(body, asset_map)
        props = data.get("Properties") or {}
        notes.append({
            "id": stable_id("syh" if is_history else "sy", path),
            "notebook": notebook,
            "title": title + ("（历史版本）" if is_history else ""),
            "content": "# " + title + "\n\n" + body + "\n" if body else "# " + title + "\n",
            "folder": folder,
            "tags": ["思源", "历史版本"] if is_history else ["思源"],
            "source": "siyuan",
            "icon": "🕰️" if is_history else "📄",
            "source_path": path,
            "created_at": sy_time(props.get("created") or props.get("updated")),
            "updated_at": sy_time(props.get("updated")),
        })
    return notes


# ---------------------------------------------------------------------------
# XMind -> Markdown
# ---------------------------------------------------------------------------

MIME_EXT = {
    "image/png": ".png", "image/jpeg": ".jpg", "image/jpg": ".jpg",
    "image/gif": ".gif", "image/svg+xml": ".svg", "image/webp": ".webp",
    "image/bmp": ".bmp", "image/tiff": ".tiff",
}


def resource_ext(name, data, media_type=""):
    ext = os.path.splitext(name)[1].lower()
    if ext:
        return ext
    signatures = [
        (b"\x89PNG\r\n\x1a\n", ".png"), (b"\xff\xd8\xff", ".jpg"),
        (b"GIF87a", ".gif"), (b"GIF89a", ".gif"),
    ]
    for sig, value in signatures:
        if data.startswith(sig):
            return value
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    if data.lstrip().startswith(b"<svg"):
        return ".svg"
    media = (media_type or "").split(";")[0].strip().lower()
    if media in MIME_EXT:
        return MIME_EXT[media]
    return mimetypes.guess_extension(media) if media else ".bin"


def xmind_assets(zf, path, target):
    """提取 .xmind 内嵌资源，返回原始资源路径 -> 应用附件文件名映射。"""
    if not target:
        return {}
    names = zf.namelist()
    manifest = {}
    if "manifest.json" in names:
        try:
            manifest = json.loads(zf.read("manifest.json").decode("utf-8", "ignore")).get("file-entries") or {}
        except Exception:
            manifest = {}
    mapping = {}
    os.makedirs(target, exist_ok=True)
    for name in names:
        if not name.lower().startswith("resources/") or name.endswith("/"):
            continue
        data = zf.read(name)
        media = (manifest.get(name) or {}).get("media-type", "")
        ext = resource_ext(name, data, media)
        target_name = "xmimg-" + hashlib.md5((path + "|" + name).encode("utf-8")).hexdigest()[:16] + ext
        dst = os.path.join(target, target_name)
        if not os.path.isfile(dst):
            try:
                with open(dst, "wb") as f:
                    f.write(data)
            except Exception:
                continue
        mapping[name] = target_name
        mapping["xap:" + name] = target_name
        mapping[name.split("/")[-1]] = target_name
    return mapping


def append_topic_images(topic, lines, depth, assets):
    if not assets:
        return
    candidates = []
    image = topic.get("image")
    if isinstance(image, dict):
        candidates.extend([image.get("src"), image.get("href")])
    elif isinstance(image, str):
        candidates.append(image)
    notes = topic.get("notes")
    if isinstance(notes, dict):
        real = notes.get("real") or ""
        for match in re.finditer(r"<img[^>]+src=[\"']([^\"']+)", str(real)):
            candidates.append(match.group(1))
    seen = set()
    for src in candidates:
        name = resolve_asset(src, assets)
        if name and name not in seen:
            seen.add(name)
            lines.append("  " * depth + "![image](" + asset_url(name) + ")")


def topic_text(topic):
    title = topic.get("title", "")
    if isinstance(title, dict):  # 富文本标题
        title = "".join(
            x.get("text", "") for x in title.get("r", [])
        ) if isinstance(title.get("r"), list) else str(title)
    return str(title).replace("\r", "").replace("\n", " / ").strip()


def topics_from_json_topic(topic, depth, lines, assets=None):
    if depth == 0:
        for child in (topic.get("children") or {}).get("attached", []) or []:
            topics_from_json_topic(child, 1, lines, assets)
        for key in ("detached", "summary", "callout"):
            for child in (topic.get("children") or {}).get(key, []) or []:
                topics_from_json_topic(child, 1, lines, assets)
        return
    title = topic_text(topic)
    line = "  " * (depth - 1) + "- " + (title or "（空主题）")
    labels = topic.get("labels") or []
    if labels:
        line += "  " + " ".join("`" + str(x) + "`" for x in labels)
    lines.append(line)
    append_topic_images(topic, lines, depth, assets)
    notes = topic.get("notes")
    if isinstance(notes, dict):
        plain = notes.get("plain") or {}
        content = rewrite_asset_refs(plain.get("content", ""), assets)
        if content and str(content).strip():
            for note_line in str(content).strip().splitlines():
                lines.append("  " * depth + note_line)
    children = topic.get("children") or {}
    for key in ("attached", "detached", "summary", "callout"):
        for child in children.get(key, []) or []:
            topics_from_json_topic(child, depth + 1, lines, assets)


def parse_xmind_json(zf, path="", asset_target=None):
    assets = xmind_assets(zf, path, asset_target)
    sheets = json.loads(zf.read("content.json").decode("utf-8", "ignore"))
    docs = []
    for sheet in sheets:
        root = sheet.get("rootTopic") or {}
        title = sheet.get("title") or topic_text(root) or "未命名脑图"
        if "warning" in title.lower() or "警告" in title:
            continue
        lines = ["# " + title, ""]
        append_topic_images(root, lines, 0, assets)
        topics_from_json_topic(root, 0, lines, assets)
        body = "\n".join(lines).strip()
        body = download_web_images(body, asset_target)
        if len(body.splitlines()) <= 1:
            continue
        docs.append((title, body + "\n"))
    return docs


def parse_xmind_xml(zf, path="", asset_target=None):
    """兼容老版 XMind 8 的 content.xml。"""
    assets = xmind_assets(zf, path, asset_target)
    try:
        root = ET.fromstring(zf.read("content.xml"))
    except Exception:
        return []
    ns = {"x": "urn:xmind:xmap:xmlns:content:2.0"}
    docs = []
    for sheet in root.findall(".//x:sheet", ns):
        topic = sheet.find("x:topic", ns)
        if topic is None:
            continue
        t = topic.find("x:title", ns)
        title = (t.text or "").strip() if t is not None else "未命名脑图"
        if "warning" in title.lower() or "警告" in title:
            continue
        lines = ["# " + title, ""]

        def walk(node, depth):
            if depth == 0:
                for child in node.findall("./x:children/x:topics/x:topic", ns):
                    walk(child, 1)
                return
            tnode = node.find("x:title", ns)
            text = (tnode.text or "").strip() if tnode is not None else "（空主题）"
            lines.append("  " * (depth - 1) + "- " + text.replace("\n", " / "))
            for image in node.findall("x:image", ns):
                src = image.get("{%s}src" % ns["x"]) or image.get("src")
                name = resolve_asset(src, assets)
                if name:
                    lines.append("  " * depth + "![image](" + asset_url(name) + ")")
            notes = node.find("x:notes", ns)
            if notes is not None and (notes.text or "").strip():
                lines.append("  " * depth + rewrite_asset_refs(notes.text.strip(), assets))
            for child in node.findall("./x:children/x:topics/x:topic", ns):
                walk(child, depth + 1)

        walk(topic, 0)
        body = rewrite_asset_refs("\n".join(lines).strip(), assets)
        body = download_web_images(body, asset_target)
        if len(body.splitlines()) <= 1:
            continue
        docs.append((title, body + "\n"))
    return docs


# ---------------------------------------------------------------------------
# 其他笔记导入：Markdown / TXT / HTML / DOCX / CSV
# ---------------------------------------------------------------------------
GENERIC_EXTS = {".md", ".markdown", ".txt", ".text", ".html", ".htm", ".docx", ".csv"}


def copy_local_images(text, base_dir, target):
    """把笔记里引用的本地图片复制到附件目录并改写链接。"""
    if not target or not base_dir:
        return text
    os.makedirs(target, exist_ok=True)

    def repl(match):
        src = match.group(2).strip().strip('"\'')
        if not src or src.lower().startswith(("http://", "https://", "data:")):
            return match.group(0)
        candidate = os.path.join(base_dir, src.split("?")[0].split("#")[0])
        if not os.path.isfile(candidate):
            return match.group(0)
        name = "gen-" + stable_id("img", os.path.abspath(candidate)) + "-" + os.path.basename(candidate)
        dst = os.path.join(target, name)
        if not os.path.isfile(dst):
            try:
                shutil.copy2(candidate, dst)
            except Exception:
                return match.group(0)
        return match.group(1) + asset_url(name) + match.group(3)

    return re.sub(r"(!\[[^\]]*\]\(|<img[^>]*src=[\"'])([^\)\"']+)([\)\"'])", repl, text)


def html_to_markdown(raw):
    text = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", "", raw)
    text = re.sub(r"(?i)<br\s*/?>", "\n", text)
    text = re.sub(r"(?i)</(p|div|li|h[1-6]|tr)>", "\n", text)
    text = re.sub(r"(?i)<img[^>]*src=[\"']([^\"']+)[\"'][^>]*>", r"![](\1)", text)
    text = re.sub(r"(?s)<[^>]+>", "", text)
    return html.unescape(text)


def docx_to_markdown(path):
    with zipfile.ZipFile(path) as zf:
        root = ET.fromstring(zf.read("word/document.xml"))
    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    lines = []
    for p in root.findall(".//w:p", ns):
        text = "".join(t.text or "" for t in p.findall(".//w:t", ns)).strip()
        if text:
            lines.append(text)
    return "\n\n".join(lines)


def csv_to_markdown(path):
    import csv
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.reader(f))
    if not rows:
        return ""
    width = max(len(r) for r in rows)
    rows = [r + [""] * (width - len(r)) for r in rows]
    lines = ["| " + " | ".join(rows[0]) + " |",
             "| " + " | ".join(["---"] * width) + " |"]
    lines += ["| " + " | ".join(r) + " |" for r in rows[1:]]
    return "\n".join(lines)


def collect_generic(paths, asset_target=None):
    """导入 Markdown / TXT / HTML / DOCX / CSV 等其他笔记文件。"""
    files = []
    for p in paths or []:
        p = os.path.abspath(os.path.expanduser(str(p)))
        if os.path.isfile(p) and os.path.splitext(p)[1].lower() in GENERIC_EXTS:
            files.append(p)
        elif os.path.isdir(p):
            for root, dirs, names in os.walk(p):
                dirs[:] = [d for d in dirs if d not in ("node_modules", ".git", "assets")]
                for name in names:
                    if os.path.splitext(name)[1].lower() in GENERIC_EXTS:
                        files.append(os.path.join(root, name))
                if len(files) >= MAX_SCAN_FILES:
                    break
    notes = []
    for _i, path in enumerate(files, 1):
        if len(notes) >= MAX_IMPORT_NOTES:
            _TRUNCATED["hit"] = True
            break
        if _i % 20 == 1:
            _notify(_i, len(files), "解析文档")
        ext = os.path.splitext(path)[1].lower()
        try:
            if os.path.getsize(path) > MAX_TEXT_BYTES:
                continue
            if ext in (".md", ".markdown", ".txt", ".text"):
                with open(path, encoding="utf-8-sig", errors="ignore") as f:
                    body = f.read()
            elif ext in (".html", ".htm"):
                with open(path, encoding="utf-8-sig", errors="ignore") as f:
                    body = html_to_markdown(f.read())
            elif ext == ".docx":
                body = docx_to_markdown(path)
            elif ext == ".csv":
                body = csv_to_markdown(path)
            else:
                continue
        except Exception:
            continue
        body = copy_local_images(body, os.path.dirname(path), asset_target)
        body = download_web_images(body, asset_target)
        body = re.sub(r"\n{3,}", "\n\n", body).strip()
        if not body:
            continue
        m = re.search(r"^#\s+(.+)$", body, re.M)
        title = (m.group(1).strip() if m else os.path.splitext(os.path.basename(path))[0])[:120]
        parent = os.path.basename(os.path.dirname(path)) or "其他笔记"
        notes.append({
            "id": stable_id("gen", os.path.abspath(path)),
            "notebook": "其他笔记",
            "title": title,
            "content": body if body.startswith("# ") else "# " + title + "\n\n" + body + "\n",
            "folder": parent,
            "tags": ["导入", ext.lstrip(".")],
            "source": "other",
            "source_path": path,
            "created_at": file_time(path),
            "updated_at": file_time(path),
            "icon": "📥" if ext in (".docx", ".csv") else "📄",
        })
    return notes


def dir_looks_like_siyuan(path):
    """目录是否为思源工作库：存在 .sy 文件，或存在 conf.json + .sy/ 子目录。"""
    try:
        if os.path.isfile(os.path.join(path, "conf.json")):
            return True
        for root, dirs, names in os.walk(path):
            dirs[:] = [d for d in dirs if not d.startswith(".")]
            if any(n.lower().endswith(".sy") for n in names):
                return True
            # 只往下找三层，避免整盘扫描过慢
            if root[len(path):].count(os.sep) >= 2:
                dirs[:] = []
    except Exception:
        return False
    return False


def kind_of_path(path):
    """判断一个路径属于哪种导入类型：siyuan / xmind / other / unknown。"""
    p = os.path.abspath(os.path.expanduser(str(path).strip()))
    if os.path.isfile(p):
        ext = os.path.splitext(p)[1].lower()
        if ext == ".xmind":
            return "xmind"
        if ext in GENERIC_EXTS:
            return "other"
        return "unknown"
    if os.path.isdir(p):
        if dir_looks_like_siyuan(p):
            return "siyuan"
        has_xmind = has_generic = False
        seen = 0
        for root, dirs, names in os.walk(p):
            dirs[:] = [d for d in dirs if d not in ("node_modules", ".git")]
            for n in names:
                low = n.lower()
                if low.endswith(".xmind"):
                    has_xmind = True
                elif os.path.splitext(low)[1] in GENERIC_EXTS:
                    has_generic = True
                seen += 1
            if seen >= 6000:  # 判断类型不需要走完整盘
                break
        if has_xmind and has_generic:
            return "mixed"
        if has_xmind:
            return "xmind"
        if has_generic:
            return "other"
        return "unknown"
    return "unknown"


def collect_auto(paths, asset_target=None, include_history=False, history_notebook="思源历史版本"):
    """通用导入入口：自动识别每个路径的类型并分派给对应收集器。

    支持思源工作库目录、.xmind 文件/目录、.md/.txt/.html/.docx/.csv 文件/目录。
    返回的笔记按 id 去重，重复导入不会产生副本。
    """
    notes = []
    for raw in paths or []:
        p = os.path.abspath(os.path.expanduser(str(raw).strip()))
        if not os.path.exists(p):
            continue
        kind = kind_of_path(p)
        batch = []
        if kind == "siyuan":
            batch = collect_siyuan(p, asset_target, include_history=include_history,
                                   history_notebook=history_notebook)
        elif kind == "xmind":
            batch = collect_xmind([p], asset_target=asset_target)
        elif kind == "mixed":
            # 目录里同时有脑图和文档：两类都收，按 id 去重
            batch = (collect_xmind([p], asset_target=asset_target) +
                     collect_generic([p], asset_target=asset_target))
        elif kind == "other":
            batch = collect_generic([p], asset_target=asset_target)
        else:
            # 目录里既没 .sy 也没识别出格式时，再兜底试一次通用文档
            if os.path.isdir(p):
                batch = collect_generic([p], asset_target=asset_target)
        notes.extend(batch)
    dedup = {}
    for n in notes:
        dedup[n["id"]] = n
    return list(dedup.values())


def is_template_xmind(path):
    """判断是否为模板类 XMind：路径或所在目录名包含「模板」/「template」时归入「模板」文件夹。"""
    p = str(path).replace("\\", "/").lower()
    return "模板" in p or "template" in p


def collect_xmind(paths, default_root=None, asset_target=None):
    """paths 可以是多个 .xmind 文件或目录。"""
    files = []
    for p in paths or []:
        p = os.path.abspath(os.path.expanduser(str(p)))
        if os.path.isfile(p) and p.lower().endswith(".xmind"):
            files.append(p)
        elif os.path.isdir(p):
            for root, dirs, names in os.walk(p):
                dirs[:] = [d for d in dirs if d not in ("node_modules", ".git")]
                for name in names:
                    if name.lower().endswith(".xmind"):
                        files.append(os.path.join(root, name))
                if len(files) >= MAX_SCAN_FILES:
                    break
    notes = []
    for _i, path in enumerate(files, 1):
        if len(notes) >= MAX_IMPORT_NOTES:
            _TRUNCATED["hit"] = True
            break
        if _i % 20 == 1:
            _notify(_i, len(files), "解析思维导图")
        try:
            with zipfile.ZipFile(path) as zf:
                names = zf.namelist()
                if "content.json" in names:
                    docs = parse_xmind_json(zf, path, asset_target)
                elif "content.xml" in names:
                    docs = parse_xmind_xml(zf, path, asset_target)
                else:
                    docs = []
        except Exception:
            continue
        parent = os.path.basename(os.path.dirname(path)) or "XMind 笔记"
        folder = ""
        notebook = parent
        template = is_template_xmind(path)
        if template:
            # 模板库统一放进顶层「模板」文件夹，原分类作为子文件夹
            notebook = "模板"
            folder = parent
        elif default_root:
            try:
                folder = os.path.dirname(os.path.relpath(path, os.path.abspath(default_root)))
            except Exception:
                folder = ""
            if folder == ".":
                folder = ""
        for idx, (title, body) in enumerate(docs):
            notes.append({
                "id": stable_id("xm", path + "|" + title + "|" + str(idx)),
                "notebook": notebook,
                "title": title,
                "content": body,
                "folder": folder,
                "tags": ["XMind", "模板"] if template else ["XMind"],
                "source": "xmind",
                "icon": "🧠",
                "source_path": path + "|" + str(idx),
                "created_at": file_time(path),
                "updated_at": file_time(path),
            })
    return notes
