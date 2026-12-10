# -*- coding: utf-8 -*-
"""知简笔记 —— 纯本地知识库，零第三方依赖。

启动： python server.py
访问： http://127.0.0.1:8765
"""
import os
import io
import re
import sys
import html
import json
import sqlite3
import zipfile
import mimetypes
import time
import threading
import webbrowser
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs, unquote, quote

import importers
import versions

APP_NAME = "知简笔记"
APP_VERSION = "1.0.0"

BASE = os.path.dirname(os.path.abspath(__file__))
# 数据目录可用环境变量 ZHIJIAN_DATA_DIR 覆盖，默认在项目目录下的 data/
DATA_DIR = os.path.abspath(os.environ.get("ZHIJIAN_DATA_DIR") or os.path.join(BASE, "data"))
WEB_DIR = os.path.join(BASE, "web")
ASSET_DIR = os.path.join(DATA_DIR, "assets")
DB_PATH = os.path.join(DATA_DIR, "notes.db")
os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(ASSET_DIR, exist_ok=True)
versions.configure(DB_PATH)
BACKUP_DIR = os.path.join(DATA_DIR, "backups")
os.makedirs(BACKUP_DIR, exist_ok=True)

WRITE_LOCK = threading.Lock()

# 导入进度（前端轮询 /api/import/progress 显示「已处理 x/y」）
IMPORT_PROGRESS = {"running": False, "phase": "", "done": 0, "total": 0, "started": 0.0}
MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
}


def db():
    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    return conn


def init_db():
    with db() as conn:
        conn.executescript("""
        CREATE TABLE IF NOT EXISTS notebooks (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL UNIQUE,
            source TEXT DEFAULT 'manual',
            created_at TEXT
        );
        CREATE TABLE IF NOT EXISTS folders (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            parent_id TEXT,
            source TEXT DEFAULT 'manual',
            created_at TEXT
        );
        CREATE TABLE IF NOT EXISTS notes (
            id TEXT PRIMARY KEY,
            notebook_id TEXT NOT NULL,
            title TEXT NOT NULL,
            content TEXT NOT NULL DEFAULT '',
            folder TEXT NOT NULL DEFAULT '',
            folder_id TEXT,
            tags TEXT NOT NULL DEFAULT '[]',
            source TEXT NOT NULL DEFAULT 'manual',
            source_path TEXT NOT NULL DEFAULT '',
            created_at TEXT,
            updated_at TEXT,
            pinned INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_notes_notebook ON notes(notebook_id);
        CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(updated_at DESC);
        """)
        columns = [r["name"] for r in conn.execute("PRAGMA table_info(notes)")]
        if "folder_id" not in columns:
            conn.execute("ALTER TABLE notes ADD COLUMN folder_id TEXT")
        if "icon" not in columns:
            conn.execute("ALTER TABLE notes ADD COLUMN icon TEXT NOT NULL DEFAULT ''")
        fcolumns = [r["name"] for r in conn.execute("PRAGMA table_info(folders)")]
        if "icon" not in fcolumns:
            conn.execute("ALTER TABLE folders ADD COLUMN icon TEXT NOT NULL DEFAULT ''")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id)")
        versions.init(conn)
        migrate_folders(conn)
        # 给所有尚无历史版本的笔记建立基线；以后新建/导入的笔记下次启动也会自动补上
        covered = {r["note_id"] for r in conn.execute(
            "SELECT DISTINCT note_id FROM note_versions"
        ).fetchall()}
        missing = [r["id"] for r in conn.execute("SELECT id FROM notes").fetchall()
                   if r["id"] not in covered]
        for note_id in missing:
            versions.snapshot(conn, note_id, "初始版本（启用版本管理时自动创建）")


def row_note(row):
    d = dict(row)
    try:
        d["tags"] = json.loads(d.get("tags") or "[]")
    except Exception:
        d["tags"] = []
    d["content"] = d.get("content") or ""
    d["snippet"] = re.sub(r"\s+", " ", re.sub(r"[#*`>\[\]()!|]", "", d["content"]))[:120]
    return d


def ensure_notebook(conn, name, source="manual"):
    name = (name or "").strip() or "未分类"
    row = conn.execute("SELECT id FROM notebooks WHERE name=?", (name,)).fetchone()
    if row:
        return row["id"]
    nb_id = importers.stable_id("nb", name)
    conn.execute(
        "INSERT OR IGNORE INTO notebooks(id,name,source,created_at) VALUES(?,?,?,?)",
        (nb_id, name, source, importers.now_iso()),
    )
    return nb_id


def ensure_folder(conn, name, parent_id=None, source="manual"):
    name = (name or "").strip() or "未命名文件夹"
    if parent_id:
        row = conn.execute(
            "SELECT id FROM folders WHERE name=? AND parent_id=?", (name, parent_id)
        ).fetchone()
    else:
        row = conn.execute(
            "SELECT id FROM folders WHERE name=? AND parent_id IS NULL", (name,)
        ).fetchone()
    if row:
        return row["id"]
    folder_id = importers.stable_id("fd", (parent_id or "") + "|" + name)
    conn.execute(
        "INSERT OR IGNORE INTO folders(id,name,parent_id,source,created_at) VALUES(?,?,?,?,?)",
        (folder_id, name, parent_id, source, importers.now_iso()),
    )
    return folder_id


def folder_id_for(conn, notebook_name, folder_path=""):
    """根据笔记本名和目录路径取得（必要时创建）对应的文件夹 id。"""
    root = ensure_folder(conn, notebook_name, None, "notebook-root")
    parent = root
    for segment in (folder_path or "").replace("\\", "/").split("/"):
        segment = segment.strip()
        if segment:
            parent = ensure_folder(conn, segment, parent, "import")
    return parent


def notebook_for_folder(conn, folder_id):
    """找到文件夹所属的根文件夹，并映射到笔记本。"""
    current = folder_id
    seen = set()
    while current and current not in seen:
        seen.add(current)
        row = conn.execute("SELECT name,parent_id FROM folders WHERE id=?", (current,)).fetchone()
        if not row:
            break
        if row["parent_id"] is None:
            return ensure_notebook(conn, row["name"])
        current = row["parent_id"]
    return None


def migrate_folders(conn):
    """把现有笔记本和导入笔记的目录路径转换成文件夹树。"""
    for nb in conn.execute("SELECT id,name FROM notebooks").fetchall():
        if nb["name"] in ("我的笔记", "未分类"):
            continue
        has_notes = conn.execute(
            "SELECT 1 FROM notes WHERE notebook_id=? LIMIT 1", (nb["id"],)
        ).fetchone()
        if not has_notes:
            continue
        root = ensure_folder(conn, nb["name"], None, "notebook-root")
        conn.execute("UPDATE folders SET source='notebook-root' WHERE id=?", (root,))
    for note in conn.execute(
        "SELECT id,notebook_id,folder,folder_id FROM notes"
    ).fetchall():
        if note["folder_id"]:
            continue
        nb = conn.execute("SELECT name FROM notebooks WHERE id=?", (note["notebook_id"],)).fetchone()
        nb_name = nb["name"] if nb else ""
        if nb_name in ("我的笔记", "未分类"):
            continue  # 这两个是兜底笔记本，不生成同名目录
        target = folder_id_for(conn, nb_name, note["folder"])
        conn.execute("UPDATE notes SET folder_id=? WHERE id=?", (target, note["id"]))


def move_folder(folder_id, new_parent_id):
    """把文件夹（连同子树和笔记）移动到新的上级文件夹下。"""
    with WRITE_LOCK, db() as conn:
        row = conn.execute("SELECT id FROM folders WHERE id=?", (folder_id,)).fetchone()
        if not row:
            return False
        if new_parent_id:
            if new_parent_id == folder_id:
                raise ValueError("文件夹不能移动到自己下面")
            # 目标不能是自己后代，避免形成环
            current = new_parent_id
            seen = set()
            while current and current not in seen:
                if current == folder_id:
                    raise ValueError("文件夹不能移动到自己的子文件夹下面")
                seen.add(current)
                parent = conn.execute(
                    "SELECT parent_id FROM folders WHERE id=?", (current,)
                ).fetchone()
                current = parent["parent_id"] if parent else None
        conn.execute("UPDATE folders SET parent_id=? WHERE id=?", (new_parent_id, folder_id))
    return True


def move_note(note_id, new_folder_id):
    """把笔记移动到目标文件夹，并同步笔记本映射。"""
    with WRITE_LOCK, db() as conn:
        row = conn.execute("SELECT id FROM notes WHERE id=?", (note_id,)).fetchone()
        if not row:
            return False
        folder_name = ""
        nb_id = None
        if new_folder_id:
            target = conn.execute(
                "SELECT name FROM folders WHERE id=?", (new_folder_id,)
            ).fetchone()
            if not target:
                raise ValueError("目标文件夹不存在")
            folder_name = target["name"] or ""
            nb_id = notebook_for_folder(conn, new_folder_id)
        conn.execute(
            "UPDATE notes SET folder_id=?,folder=?,updated_at=? WHERE id=?",
            (new_folder_id or None, folder_name, importers.now_iso(), note_id),
        )
        if nb_id:
            conn.execute("UPDATE notes SET notebook_id=? WHERE id=?", (nb_id, note_id))
        versions.snapshot(conn, note_id, "移动到文件夹前")
    return True


def list_folders():
    with db() as conn:
        rows = conn.execute(
            """SELECT f.id,f.name,f.parent_id,f.source,f.icon,
                      (SELECT COUNT(*) FROM notes n WHERE n.folder_id=f.id) AS note_count
               FROM folders f ORDER BY f.name"""
        ).fetchall()
    return [dict(r) for r in rows]


def delete_folder(folder_id):
    with WRITE_LOCK, db() as conn:
        row = conn.execute("SELECT parent_id FROM folders WHERE id=?", (folder_id,)).fetchone()
        if not row:
            return False
        parent = row["parent_id"]
        if not parent:
            parent = None  # 删除根文件夹时，里面的笔记移到顶层（不重建「我的笔记」）
        ids = []
        stack = [folder_id]
        while stack:
            current = stack.pop()
            ids.append(current)
            stack.extend(
                r["id"] for r in conn.execute(
                    "SELECT id FROM folders WHERE parent_id=?", (current,)
                ).fetchall()
            )
        for current in ids:
            conn.execute("UPDATE notes SET folder_id=? WHERE folder_id=?", (parent, current))
        for current in reversed(ids):
            conn.execute("DELETE FROM folders WHERE id=?", (current,))
    return True


def list_notes(params):
    q = (params.get("q") or [""])[0].strip()
    notebook = (params.get("notebook") or [""])[0]
    folder = (params.get("folder") or [""])[0]
    tag = (params.get("tag") or [""])[0]
    limit = int((params.get("limit") or ["2000"])[0] or 2000)
    with db() as conn:
        rows = conn.execute(
            "SELECT * FROM notes ORDER BY pinned DESC, updated_at DESC LIMIT ?", (limit,)
        ).fetchall()
    items = [row_note(r) for r in rows]
    if notebook:
        items = [n for n in items if n["notebook_id"] == notebook]
    if folder:
        with db() as conn:
            all_folders = [dict(r) for r in conn.execute("SELECT id,parent_id FROM folders")]
        children = {}
        for f in all_folders:
            children.setdefault(f["parent_id"], []).append(f["id"])
        allowed = set()
        stack = [folder]
        while stack:
            current = stack.pop()
            if current in allowed:
                continue
            allowed.add(current)
            stack.extend(children.get(current, []))
        items = [n for n in items if n.get("folder_id") in allowed]
    if tag:
        items = [n for n in items if tag in n["tags"]]
    if q:
        needle = q.lower()
        items = [
            n for n in items
            if needle in n["title"].lower() or needle in n["content"].lower()
        ]
    for n in items:
        n.pop("content", None)
    return items


def save_note(payload):
    note_id = payload.get("id") or importers.stable_id("note", importers.now_iso() + str(payload.get("title", "")))
    title = (payload.get("title") or "无标题笔记").strip()
    content = payload.get("content") or ""
    tags = payload.get("tags") or []
    if isinstance(tags, str):
        tags = [t.strip() for t in tags.split(",") if t.strip()]
    with WRITE_LOCK, db() as conn:
        ts = importers.now_iso()
        existing = conn.execute(
            "SELECT notebook_id, folder, folder_id, icon FROM notes WHERE id=?", (note_id,)
        ).fetchone()
        icon = payload.get("icon", existing["icon"] if existing else "")
        if existing:
            # 修改前先存一份历史版本，避免覆盖后无法找回
            versions.snapshot(conn, note_id, "编辑保存前")
            # 编辑时保留来源、目录等元数据；前端不传就维持原值
            nb_id = existing["notebook_id"]
            folder_id = existing["folder_id"]
            if "folder_id" in payload:
                folder_id = payload.get("folder_id") or None
                if folder_id:
                    mapped = notebook_for_folder(conn, folder_id)
                    if mapped:
                        nb_id = mapped
            elif "notebook" in payload:
                nb_id = ensure_notebook(conn, payload["notebook"])
            folder = payload.get("folder", existing["folder"])
            conn.execute(
                """UPDATE notes SET notebook_id=?,title=?,content=?,tags=?,updated_at=?,folder=?,folder_id=?,icon=?
                   WHERE id=?""",
                (nb_id, title, content, json.dumps(tags, ensure_ascii=False), ts, folder, folder_id, icon, note_id),
            )
        else:
            folder_id = payload.get("folder_id") or None
            nb_id = None
            if folder_id:
                mapped = notebook_for_folder(conn, folder_id)
                if mapped:
                    nb_id = mapped
            if not nb_id:
                nb_id = ensure_notebook(conn, payload.get("notebook") or "未分类")
            conn.execute(
                """INSERT INTO notes(id,notebook_id,title,content,folder,folder_id,tags,source,source_path,created_at,updated_at,icon)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?)""",
                (note_id, nb_id, title, content, payload.get("folder", ""), folder_id,
                 json.dumps(tags, ensure_ascii=False), payload.get("source", "manual"),
                 payload.get("source_path", ""), ts, ts, icon),
            )
    return get_note({"id": [note_id]})


def get_note(params):
    note_id = (params.get("id") or [""])[0]
    with db() as conn:
        row = conn.execute("SELECT * FROM notes WHERE id=?", (note_id,)).fetchone()
    if not row:
        return None
    return row_note(row)


def delete_note(note_id):
    with WRITE_LOCK, db() as conn:
        # 删除前留一份完整快照，误删可从「历史版本」找回
        versions.snapshot(conn, note_id, "删除前备份", force=True)
        conn.execute("DELETE FROM notes WHERE id=?", (note_id,))
    return True


def _as_list(value):
    if not value:
        return []
    if isinstance(value, str):
        return [x.strip().strip('"') for x in value.splitlines() if x.strip()]
    return [str(x).strip() for x in value if str(x).strip()]


def run_import(cfg):
    include_history = bool(cfg.get("includeSiyuanHistory", False))
    IMPORT_PROGRESS.update(running=True, phase="扫描中", done=0, total=0,
                           started=time.time())
    importers.set_progress_callback(
        lambda done, total, phase: IMPORT_PROGRESS.update(done=int(done), total=int(total),
                                                          phase=phase))
    # 默认不联网抓图（网络不通/走系统代理时会长时间挂起，看起来像「卡在导入中」）
    importers.configure_web_images(
        allow=bool(cfg.get("downloadImages", False)),
        max_count=int(cfg.get("maxImages") or 30),
        max_seconds=float(cfg.get("maxImageSeconds") or 20),
    )
    importers.reset_truncated()
    collected = []
    skipped_paths = []

    # 通用导入：一个路径列表 + 可选类型，自动识别思源 / XMind / 其他文档
    auto_paths = _as_list(cfg.get("paths"))
    if auto_paths:
        kind = (cfg.get("kind") or "auto").strip().lower()
        if kind == "siyuan":
            for p in auto_paths:
                collected.extend(importers.collect_siyuan(p, ASSET_DIR, include_history=include_history))
        elif kind == "xmind":
            collected.extend(importers.collect_xmind(auto_paths, asset_target=ASSET_DIR))
        elif kind == "other":
            collected.extend(importers.collect_generic(auto_paths, asset_target=ASSET_DIR))
        else:
            for p in auto_paths:
                if importers.kind_of_path(p) == "unknown" or not os.path.exists(
                        os.path.abspath(os.path.expanduser(p))):
                    skipped_paths.append(p)
            collected.extend(importers.collect_auto(
                auto_paths, asset_target=ASSET_DIR, include_history=include_history))

    # 兼容旧参数：思源路径 / XMind 路径 / 其他文档路径
    sy_path = (cfg.get("siyuanPath") or "").strip()
    if cfg.get("includeSiyuan", False if auto_paths else True) and sy_path:
        collected.extend(importers.collect_siyuan(
            sy_path, ASSET_DIR, include_history=include_history
        ))
    xm_paths = _as_list(cfg.get("xmindPaths"))
    if cfg.get("includeXmind", False if auto_paths else True) and xm_paths:
        collected.extend(importers.collect_xmind(xm_paths, asset_target=ASSET_DIR))
    other_paths = _as_list(cfg.get("otherPaths"))
    if cfg.get("includeOther") and other_paths:
        collected.extend(importers.collect_generic(other_paths, asset_target=ASSET_DIR))

    # 同一批里可能被多个收集器命中同一 id，去重后再入库
    dedup = {}
    for note in collected:
        dedup[note["id"]] = note
    collected = list(dedup.values())
    counts = {"siyuan": 0, "xmind": 0, "other": 0, "skipped": 0}
    with WRITE_LOCK, db() as conn:
        for note in collected:
            nb_id = ensure_notebook(conn, note["notebook"], note["source"])
            target_folder = folder_id_for(conn, note["notebook"], note["folder"])
            exists = conn.execute("SELECT 1 FROM notes WHERE id=?", (note["id"],)).fetchone()
            if exists:
                # 重新导入会覆盖正文，先保存当前内容，避免手动修改被冲掉
                versions.snapshot(conn, note["id"], "重新导入前")
                conn.execute(
                    """UPDATE notes SET notebook_id=?,title=?,content=?,folder=?,folder_id=?,tags=?,updated_at=?,icon=?
                       WHERE id=?""",
                    (nb_id, note["title"], note["content"], note["folder"], target_folder,
                     json.dumps(note["tags"], ensure_ascii=False), note["updated_at"],
                     note.get("icon", ""), note["id"]),
                )
            else:
                conn.execute(
                    """INSERT INTO notes(id,notebook_id,title,content,folder,folder_id,tags,source,source_path,created_at,updated_at,icon)
                       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (note["id"], nb_id, note["title"], note["content"], note["folder"], target_folder,
                     json.dumps(note["tags"], ensure_ascii=False), note["source"],
                     note["source_path"], note["created_at"], note["updated_at"], note.get("icon", "")),
                )
            key = note["source"] if note["source"] in ("siyuan", "xmind") else "other"
            counts[key] = counts.get(key, 0) + 1
    return {"imported": len(collected), "unrecognized": skipped_paths,
            "truncated": importers.truncated(), **counts}


# ---------------------------------------------------------------------------
# 思维导图与导出辅助
# ---------------------------------------------------------------------------
def plain_text(s):
    def style_repl(m):
        parts = m.group(1).split("|")
        return parts[-1]
    s = re.sub(r"\{\{([^{}]*)\}\}", style_repl, str(s or ""))
    s = re.sub(r"!?\[([^\]]*)\]\([^)]+\)", r"\1", s)
    s = re.sub(r"^#{1,6}\s*", "", s, flags=re.M)
    s = re.sub(r"^\s*[-*+]\s+", "· ", s, flags=re.M)
    return re.sub(r"[`*_~>]", "", s).strip()


def outline_to_tree(title, content):
    root = {"text": plain_text(title) or "未命名思维导图", "children": []}
    stack = [(-1, root)]
    for line in (content or "").splitlines():
        if line.strip().startswith("```"):
            continue
        m = re.match(r"^(#{1,6})\s+(.*)$", line)
        if m:
            depth = len(m.group(1)) - 1
            node = {"text": plain_text(m.group(2)), "children": []}
            while len(stack) > 1 and stack[-1][0] >= depth:
                stack.pop()
            stack[-1][1]["children"].append(node)
            stack.append((depth, node))
            continue
        m = re.match(r"^(\s*)([-*+]|\d+\.)\s+(.*)$", line)
        if m:
            indent = len(m.group(1).replace("\t", "  "))
            depth = 1 + indent // 2
            node = {"text": plain_text(m.group(3)), "children": []}
            while len(stack) > 1 and stack[-1][0] >= depth:
                stack.pop()
            stack[-1][1]["children"].append(node)
            stack.append((depth, node))
    return root


def mindmap_from_note(note):
    content = note.get("content") or ""
    m = re.search(r"```mindmap\s*\n(.*?)\n```", content, re.S)
    if m:
        try:
            data = json.loads(html.unescape(m.group(1)))
            if isinstance(data, dict) and "text" in data:
                return data
        except Exception:
            pass
    return outline_to_tree(note.get("title"), content)


def mindmap_svg(tree, title):
    positions = {}
    counter = [0]

    def layout(node, depth):
        children = [c for c in (node.get("children") or []) if isinstance(c, dict)]
        if not children:
            y = 34 + counter[0] * 54
            counter[0] += 1
        else:
            ys = [layout(c, depth + 1) for c in children]
            y = (ys[0] + ys[-1]) / 2
        positions[id(node)] = {"x": 26 + depth * 210, "y": y, "node": node}
        return y

    layout(tree, 0)
    max_depth = max((p["x"] for p in positions.values()), default=26)
    width = max(900, max_depth + 210)
    height = max(260, 70 + counter[0] * 54)
    parts = ['<?xml version="1.0" encoding="UTF-8"?>',
             '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d">' % (width, height, width, height),
             '<rect width="100%" height="100%" fill="#ffffff"/>']

    def edges(node):
        p = positions.get(id(node))
        for child in node.get("children") or []:
            cp = positions.get(id(child))
            if p and cp:
                x1, y1 = p["x"] + 160, p["y"]
                x2, y2 = cp["x"], cp["y"]
                mx = (x1 + x2) / 2
                parts.append('<path d="M%s %s C%s %s %s %s %s %s" fill="none" stroke="#c8d3e8" stroke-width="2"/>' %
                             (x1, y1, mx, y1, mx, y2, x2, y2))
            edges(child)

    edges(tree)
    for p in positions.values():
        n = p["node"]
        text = plain_text(n.get("text") or "")
        label = text[:16] + ("…" if len(text) > 16 else "")
        x, y = p["x"], p["y"]
        fill = "#e8f0ff" if p["node"] is tree else "#f6f8fc"
        parts.append('<g><rect x="%s" y="%s" width="160" height="36" rx="9" fill="%s" stroke="#9db6ee"/>'
                     '<text x="%s" y="%s" font-family="Microsoft YaHei,sans-serif" font-size="13" fill="#25324a">%s</text></g>' %
                     (x, y - 18, fill, x + 10, y + 5, html.escape(label, quote=True)))
    parts.append("</svg>")
    return "\n".join(parts).encode("utf-8")


def mindmap_xmind(tree, title):
    counter = [0]

    def topic(node):
        counter[0] += 1
        children = [topic(c) for c in (node.get("children") or []) if isinstance(c, dict)]
        obj = {"id": importers.stable_id("t", str(counter[0]) + str(node.get("text"))),
               "title": plain_text(node.get("text") or "")}
        if children:
            obj["children"] = {"attached": children}
        return obj

    root = topic(tree)
    sheet = {"id": "sheet-1", "class": "sheet", "title": plain_text(title) or root["title"], "rootTopic": root}
    meta = {"creator": {"name": "ZhijianNotes", "version": "1.0"}}
    manifest = {"file-entries": {"content.json": {}, "metadata.json": {}}, "metadata": meta}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("content.json", json.dumps([sheet], ensure_ascii=False))
        zf.writestr("metadata.json", json.dumps(meta, ensure_ascii=False))
        zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False))
    return buf.getvalue()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "ZhijianNotes/1.0"

    def log_message(self, fmt, *args):
        if os.environ.get("ZJ_DEBUG"):
            super().log_message(fmt, *args)

    def _send(self, status, body, content_type="application/json; charset=utf-8", headers=None):
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def json(self, data, status=200):
        self._send(status, json.dumps(data, ensure_ascii=False))

    def ok(self, data=None):
        self.json({"ok": True, "data": data})

    def fail(self, msg, status=400):
        self.json({"ok": False, "error": str(msg)}, status)

    def body_json(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if not length:
                return {}
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception as e:
            raise ValueError("请求内容解析失败: %s" % e)

    def do_GET(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        params = parse_qs(parsed.query)
        try:
            if path == "/api/import/progress":
                self.ok(dict(IMPORT_PROGRESS))
                return
            if path == "/api/state":
                with db() as conn:
                    notebooks = [dict(r) for r in conn.execute("SELECT * FROM notebooks ORDER BY name")]
                    tags = {}
                    for r in conn.execute("SELECT tags FROM notes"):
                        for t in json.loads(r["tags"] or "[]"):
                            tags[t] = tags.get(t, 0) + 1
                    counts = dict(conn.execute(
                        "SELECT source, COUNT(*) AS c FROM notes GROUP BY source"
                    ).fetchall())
                self.ok({"notebooks": notebooks, "tags": tags, "counts": counts,
                         "dataDir": DATA_DIR})
                return
            if path == "/api/folders":
                self.ok(list_folders())
                return
            if path == "/api/notes":
                self.ok(list_notes(params))
                return
            if path == "/api/note":
                note = get_note(params)
                if note is None:
                    self.fail("笔记不存在", 404)
                else:
                    self.ok(note)
                return
            if path == "/api/versions":
                self.ok(versions.list_versions((params.get("id") or [""])[0]))
                return
            if path == "/api/version":
                self.ok(versions.get_version((params.get("id") or [""])[0]))
                return
            if path == "/api/version/stats":
                self.ok(versions.stats())
                return
            if path == "/api/backups":
                items = []
                for name in sorted(os.listdir(BACKUP_DIR), reverse=True):
                    full = os.path.join(BACKUP_DIR, name)
                    if os.path.isfile(full) and name.lower().endswith(".db"):
                        items.append({"name": name, "size": os.path.getsize(full)})
                self.ok(items)
                return
            if path.startswith("/api/asset/"):
                name = os.path.basename(path[len("/api/asset/"):])
                target = os.path.join(ASSET_DIR, name)
                if not os.path.isfile(target):
                    self.fail("附件不存在", 404)
                    return
                ext = os.path.splitext(name)[1].lower()
                ctype = MIME.get(ext) or mimetypes.guess_type(name)[0] or "application/octet-stream"
                with open(target, "rb") as f:
                    self._send(200, f.read(), ctype)
                return
            if path == "/api/export":
                note = get_note(params)
                if not note:
                    self.fail("笔记不存在", 404)
                    return
                fmt = (params.get("format") or ["md"])[0].lower()
                filename = re.sub(r'[\\/:*?"<>|]', "_", note["title"])[:60] or "note"
                if fmt in ("md", "markdown"):
                    body = note["content"]
                    if not body.lstrip().startswith("# "):
                        body = "# " + note["title"] + "\n\n" + body
                    self._send(200, body, "text/markdown; charset=utf-8",
                               {"Content-Disposition": "attachment; filename*=UTF-8''" +
                                quote(filename + ".md")})
                elif fmt == "txt":
                    self._send(200, "# " + note["title"] + "\n\n" + plain_text(note["content"]),
                               "text/plain; charset=utf-8",
                               {"Content-Disposition": "attachment; filename*=UTF-8''" +
                                quote(filename + ".txt")})
                elif fmt == "json":
                    body = json.dumps(mindmap_from_note(note), ensure_ascii=False, indent=2)
                    self._send(200, body, "application/json; charset=utf-8",
                               {"Content-Disposition": "attachment; filename*=UTF-8''" +
                                quote(filename + "-思维导图.json")})
                elif fmt == "svg":
                    self._send(200, mindmap_svg(mindmap_from_note(note), note["title"]),
                               "image/svg+xml",
                               {"Content-Disposition": "attachment; filename*=UTF-8''" +
                                quote(filename + "-思维导图.svg")})
                elif fmt == "xmind":
                    self._send(200, mindmap_xmind(mindmap_from_note(note), note["title"]),
                               "application/octet-stream",
                               {"Content-Disposition": "attachment; filename*=UTF-8''" +
                                quote(filename + ".xmind")})
                else:
                    self.fail("不支持的导出格式")
                return
            if path == "/api/export/all":
                buf = io.BytesIO()
                with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf, db() as conn:
                    for r in conn.execute("SELECT title,content,folder FROM notes"):
                        name = re.sub(r'[\\/:*?"<>|]', "_", r["title"])[:60] or "note"
                        zf.writestr((r["folder"] + "/" if r["folder"] else "") + name + ".md",
                                    "# " + r["title"] + "\n\n" + r["content"])
                self._send(200, buf.getvalue(), "application/zip",
                           {"Content-Disposition": "attachment; filename=notes-export.zip"})
                return
            # 静态文件
            rel = path.lstrip("/") or "index.html"
            if rel in ("app.js", "style.css", "index.html"):
                target = os.path.join(WEB_DIR, rel)
            else:
                target = os.path.join(WEB_DIR, rel)
            if not os.path.isfile(target):
                self.fail("页面不存在", 404)
                return
            ctype = MIME.get(os.path.splitext(target)[1].lower(), "application/octet-stream")
            with open(target, "rb") as f:
                self._send(200, f.read(), ctype)
        except Exception as e:
            self.fail(e, 500)

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path
        try:
            payload = self.body_json()
            if path == "/api/note":
                self.ok(save_note(payload))
            elif path == "/api/notebook":
                name = (payload.get("name") or "").strip()
                if not name:
                    self.fail("名称不能为空")
                    return
                with WRITE_LOCK, db() as conn:
                    nb_id = ensure_notebook(conn, name)
                self.ok({"id": nb_id, "name": name})
            elif path == "/api/folder":
                name = (payload.get("name") or "").strip()
                if not name:
                    self.fail("文件夹名称不能为空")
                    return
                parent_id = payload.get("parent_id") or None
                icon = payload.get("icon") or "📁"
                with WRITE_LOCK, db() as conn:
                    folder_id = ensure_folder(conn, name, parent_id, "manual")
                    conn.execute("UPDATE folders SET icon=? WHERE id=?", (icon, folder_id))
                self.ok({"id": folder_id, "name": name, "parent_id": parent_id, "icon": icon})
            elif path == "/api/folder/move":
                self.ok(move_folder(payload.get("id"), payload.get("parent_id") or None))
            elif path == "/api/note/move":
                self.ok(move_note(payload.get("id"), payload.get("folder_id") or None))
            elif path == "/api/folder/rename":
                folder_id = payload.get("id")
                name = (payload.get("name") or "").strip()
                if not folder_id or not name:
                    self.fail("参数不完整")
                    return
                icon = payload.get("icon")
                with WRITE_LOCK, db() as conn:
                    row = conn.execute("SELECT name, parent_id FROM folders WHERE id=?", (folder_id,)).fetchone()
                    if not row:
                        self.fail("文件夹不存在")
                        return
                    # 同一级下不允许重名，避免两个同名目录难以区分
                    dup = conn.execute(
                        "SELECT id FROM folders WHERE id<>? AND IFNULL(parent_id,'')=IFNULL(?,'') AND TRIM(name)=?",
                        (folder_id, row["parent_id"], name),
                    ).fetchone()
                    if dup:
                        self.fail("同一级下已有同名文件夹：%s" % name)
                        return
                    if icon is None:
                        conn.execute("UPDATE folders SET name=? WHERE id=?", (name, folder_id))
                    else:
                        conn.execute("UPDATE folders SET name=?,icon=? WHERE id=?", (name, icon, folder_id))
                self.ok({"id": folder_id, "name": name, "renamed": name != row["name"]})
            elif path == "/api/import/run":
                try:
                    self.ok(run_import(payload))
                finally:
                    IMPORT_PROGRESS.update(running=False, phase="", done=0, total=0)
                    importers.set_progress_callback(None)
            elif path == "/api/pin":
                with WRITE_LOCK, db() as conn:
                    conn.execute("UPDATE notes SET pinned=CASE WHEN pinned=1 THEN 0 ELSE 1 END WHERE id=?",
                                 (payload.get("id"),))
                self.ok(True)
            elif path == "/api/version/restore":
                with WRITE_LOCK, db() as conn:
                    restored = versions.restore(conn, payload.get("id"))
                if not restored:
                    self.fail("版本或笔记不存在", 404)
                else:
                    self.ok({"noteId": restored, "note": get_note({"id": [restored]})})
            elif path == "/api/backup/create":
                name = "notes-backup-" + importers.now_iso().replace(":", "-").replace("T", "-") + ".db"
                target = os.path.join(BACKUP_DIR, name)
                with db() as conn:
                    conn.execute("VACUUM INTO ?", (target,))
                self.ok({"name": name, "size": os.path.getsize(target)})
            else:
                self.fail("接口不存在", 404)
        except ValueError as e:
            self.fail(e)
        except Exception as e:
            self.fail(e, 500)

    def do_DELETE(self):
        parsed = urlparse(self.path)
        params = parse_qs(parsed.query)
        try:
            if parsed.path == "/api/note":
                self.ok(delete_note((params.get("id") or [""])[0]))
            elif parsed.path == "/api/folder":
                folder_id = (params.get("id") or [""])[0]
                with db() as conn:
                    target = conn.execute(
                        "SELECT name,parent_id FROM folders WHERE id=?", (folder_id,)
                    ).fetchone()
                self.ok(delete_folder(folder_id))
            elif parsed.path == "/api/notebook":
                nb_id = (params.get("id") or [""])[0]
                with WRITE_LOCK, db() as conn:
                    for r in conn.execute("SELECT id FROM notes WHERE notebook_id=?", (nb_id,)).fetchall():
                        versions.snapshot(conn, r["id"], "删除笔记本前备份", force=True)
                    conn.execute("DELETE FROM notes WHERE notebook_id=?", (nb_id,))
                    conn.execute("DELETE FROM notebooks WHERE id=?", (nb_id,))
                self.ok(True)
            elif parsed.path == "/api/version":
                self.ok(versions.delete_version((params.get("id") or [""])[0]))
            else:
                self.fail("接口不存在", 404)
        except Exception as e:
            self.fail(e, 500)


def backup_on_start():
    """每次启动自动留一份快照，保留最近 10 份，防止误操作。"""
    try:
        name = "notes-autobackup-" + importers.now_iso().replace(":", "-").replace("T", "-") + ".db"
        with db() as conn:
            conn.execute("VACUUM INTO ?", (os.path.join(BACKUP_DIR, name),))
        backups = sorted(
            (os.path.join(BACKUP_DIR, n) for n in os.listdir(BACKUP_DIR)
             if n.startswith("notes-autobackup-") and n.endswith(".db")),
            key=os.path.getmtime,
        )
        for old in backups[:-10]:
            try:
                os.remove(old)
            except OSError:
                pass
    except Exception as e:
        print("自动备份失败（不影响使用）: %s" % e)


def main():
    if "--help" in sys.argv or "-h" in sys.argv:
        print("""%s v%s

用法:
  python server.py [端口] [--open]

参数:
  端口            监听端口，默认 8765（也可用环境变量 ZHIJIAN_PORT）
  --open          启动后自动打开浏览器
  --help          显示本帮助

环境变量:
  ZHIJIAN_PORT       监听端口，默认 8765
  ZHIJIAN_HOST       监听地址，默认 127.0.0.1；如需局域网访问用 0.0.0.0
  ZHIJIAN_DATA_DIR   数据目录，默认 ./data
""" % (APP_NAME, APP_VERSION))
        return

    init_db()
    backup_on_start()
    port = int(os.environ.get("ZHIJIAN_PORT") or 8765)
    host = os.environ.get("ZHIJIAN_HOST") or "127.0.0.1"
    for arg in sys.argv[1:]:
        if arg.isdigit():
            port = int(arg)
    url = "http://127.0.0.1:%d" % port
    try:
        server = ThreadingHTTPServer((host, port), Handler)
    except OSError:
        print("端口 %d 已被占用，可能程序已经在运行。正在打开浏览器…" % port)
        webbrowser.open(url)
        import time
        time.sleep(3)
        return
    print("%s v%s 已启动：%s" % (APP_NAME, APP_VERSION, url))
    print("数据目录：%s" % DATA_DIR)
    print("按 Ctrl+C 停止服务")
    if "--open" in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")
        server.shutdown()


if __name__ == "__main__":
    main()
