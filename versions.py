# -*- coding: utf-8 -*-
"""知简笔记 —— 独立的版本管理模块。

设计目标：任何一次对笔记内容的修改（手动编辑、重新导入、删除），
都会先把「修改前的完整内容」存成一个历史版本。
这样无论哪次改动覆盖了笔记，都能从历史版本里一键找回。

本模块不依赖第三方库，只使用传入的 sqlite3 连接。
"""
import json
import uuid
import datetime

import importers

TABLE = "note_versions"
KEEP_PER_NOTE = 60          # 每篇笔记最多保留的历史版本数
KEEP_TOTAL = 3000           # 全库最多保留的版本数


def init(conn):
    """建表并建立索引；可重复调用。"""
    conn.execute("""
        CREATE TABLE IF NOT EXISTS note_versions (
            id          TEXT PRIMARY KEY,
            note_id     TEXT NOT NULL,
            title       TEXT NOT NULL DEFAULT '',
            content     TEXT NOT NULL DEFAULT '',
            tags        TEXT NOT NULL DEFAULT '[]',
            icon        TEXT NOT NULL DEFAULT '',
            folder_id   TEXT,
            folder      TEXT NOT NULL DEFAULT '',
            notebook_id TEXT,
            source      TEXT NOT NULL DEFAULT '',
            saved_at    TEXT NOT NULL,
            reason      TEXT NOT NULL DEFAULT '',
            char_count  INTEGER NOT NULL DEFAULT 0
        )
    """)
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_versions_note ON note_versions(note_id, saved_at DESC)"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_versions_time ON note_versions(saved_at DESC)"
    )


def _now():
    return datetime.datetime.now().isoformat(timespec="seconds")


def snapshot(conn, note_id, reason="编辑保存", force=False):
    """把笔记当前内容存成一个版本。返回版本 id；无变化或无笔记时返回 None。

    不带 force 时，若与最新历史版本内容完全一致则跳过，避免刷屏。
    """
    row = conn.execute("SELECT * FROM notes WHERE id=?", (note_id,)).fetchone()
    if not row:
        return None
    content = row["content"] or ""
    title = row["title"] or ""
    tags = row["tags"] or "[]"
    icon = row["icon"] or ""
    if not force:
        last = conn.execute(
            """SELECT content,title,tags,icon FROM note_versions
               WHERE note_id=? ORDER BY saved_at DESC LIMIT 1""",
            (note_id,),
        ).fetchone()
        if (last and last["content"] == content and last["title"] == title
                and last["tags"] == tags and last["icon"] == icon):
            return None
    vid = "ver-" + uuid.uuid4().hex[:16]
    conn.execute(
        """INSERT INTO note_versions
           (id,note_id,title,content,tags,icon,folder_id,folder,notebook_id,source,saved_at,reason,char_count)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (vid, note_id, title, content, tags, icon, row["folder_id"], row["folder"] or "",
         row["notebook_id"], row["source"] or "", _now(), reason, len(content)),
    )
    _prune(conn, note_id)
    return vid


def snapshot_all(conn, reason="首次启用版本管理"):
    """为全部笔记建立初始版本，返回新建版本数。"""
    made = 0
    for r in conn.execute("SELECT id FROM notes").fetchall():
        if snapshot(conn, r["id"], reason):
            made += 1
    return made


def _row(row):
    if not row:
        return None
    d = dict(row)
    try:
        d["tags"] = json.loads(d.get("tags") or "[]")
    except Exception:
        d["tags"] = []
    d["content"] = d.get("content") or ""
    d["preview"] = d["content"][:160].replace("\n", " ")
    return d


def list_versions(note_id, limit=100):
    """列出某笔记的历史版本（新→旧）。"""
    import sqlite3
    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute(
            """SELECT id,note_id,title,saved_at,reason,char_count,icon,source,
                      substr(content,1,160) AS content
               FROM note_versions WHERE note_id=? ORDER BY saved_at DESC, rowid DESC LIMIT ?""",
            (note_id, limit),
        ).fetchall()
        return [_row(r) for r in rows]
    finally:
        conn.close()


def get_version(version_id):
    """读取某个历史版本的完整内容。"""
    import sqlite3
    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    try:
        row = conn.execute(
            "SELECT * FROM note_versions WHERE id=?", (version_id,)
        ).fetchone()
        return _row(row)
    finally:
        conn.close()


def restore(conn, version_id):
    """把一个历史版本恢复成当前笔记；恢复前会再存一份当前快照。"""
    v = conn.execute("SELECT * FROM note_versions WHERE id=?", (version_id,)).fetchone()
    if not v:
        return None
    note_id = v["note_id"]
    if not conn.execute("SELECT 1 FROM notes WHERE id=?", (note_id,)).fetchone():
        return None
    snapshot(conn, note_id, "恢复前自动备份", force=True)
    conn.execute(
        """UPDATE notes SET title=?,content=?,tags=?,icon=?,folder_id=?,folder=?,notebook_id=?,updated_at=?
           WHERE id=?""",
        (v["title"], v["content"], v["tags"], v["icon"] or "", v["folder_id"],
         v["folder"] or "", v["notebook_id"], _now(), note_id),
    )
    snapshot(conn, note_id, "从历史版本恢复：" + (v["saved_at"] or ""))
    return note_id


def delete_version(version_id):
    import sqlite3
    conn = sqlite3.connect(DB_PATH, timeout=30)
    try:
        conn.execute("DELETE FROM note_versions WHERE id=?", (version_id,))
        conn.commit()
        return True
    finally:
        conn.close()


def stats():
    import sqlite3
    conn = sqlite3.connect(DB_PATH, timeout=30)
    try:
        total = conn.execute("SELECT COUNT(*) FROM note_versions").fetchone()[0]
        notes = conn.execute(
            "SELECT COUNT(DISTINCT note_id) FROM note_versions"
        ).fetchone()[0]
        return {"versions": total, "notes": notes}
    finally:
        conn.close()


def _prune(conn, note_id):
    rows = conn.execute(
        "SELECT id FROM note_versions WHERE note_id=? ORDER BY saved_at DESC, rowid DESC",
        (note_id,),
    ).fetchall()
    for r in rows[KEEP_PER_NOTE:]:
        conn.execute("DELETE FROM note_versions WHERE id=?", (r["id"],))
    total = conn.execute("SELECT COUNT(*) FROM note_versions").fetchone()[0]
    if total > KEEP_TOTAL:
        old = conn.execute(
            """SELECT id FROM note_versions ORDER BY saved_at ASC, rowid ASC LIMIT ?""",
            (total - KEEP_TOTAL,),
        ).fetchall()
        for r in old:
            conn.execute("DELETE FROM note_versions WHERE id=?", (r["id"],))


# 由 server.py 在导入时注入，避免循环引用
DB_PATH = ""

def configure(db_path):
    global DB_PATH
    DB_PATH = db_path
