/* 知简笔记前端：无外部依赖，可完全离线运行 */
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

const state = {
  notes: [], allNotes: [], notebooks: [], folders: [], tags: {}, counts: {},
  filter: 'all', filterValue: null, q: '',
  currentId: null, current: null, mode: 'split',
  saveTimer: null, dirty: false,
  collapsedFolders: new Set(),
  mindmap: null, mindmapNoteId: null, iconTarget: null,
};
const NOTE_ICONS = { manual: '✍️', siyuan: '🕰️', xmind: '🧠', other: '📥' };
// 界面文案统一走 i18n 模块，英文缺失时自动回落中文
const T = (s, v) => (window.I18N ? window.I18N.T(s, v) : s);
const isEn = () => !!(window.I18N && window.I18N.isEn());
// 来源元数据：左侧分类按实际导入情况动态出现，未出现过的来源不显示
const SOURCE_META = {
  manual: { label: '我的笔记', icon: '✍️', order: 0 },
  siyuan: { label: '思源导入', icon: '🕰️', order: 1 },
  xmind: { label: 'XMind 导入', icon: '🧠', order: 2 },
  other: { label: '其他导入', icon: '📥', order: 3 },
};
function sourceMeta(src) {
  const key = src || 'manual';
  const meta = SOURCE_META[key];
  if (meta) return { label: T(meta.label), icon: meta.icon, order: meta.order };
  // 未知来源：用通用图标 + 可读名称，保证任何新来源都能显示
  const label = String(key).replace(/[_-]/g, ' ').trim() || '导入';
  return { label: label.charAt(0).toUpperCase() + label.slice(1), icon: '📥', order: 50 };
}
function sourceLabel(src) { return sourceMeta(src).label; }
const QUICK_COLORS = ['#d94040', '#e8791f', '#d9a400', '#2f9a68', '#3b6ef5', '#7b53c7', '#0f8b96', '#5c6470'];
const ICON_CHOICES = ['📁', '📂', '📄', '📝', '📌', '📎', '🧠', '🕰️', '✍️', '📥', '🔖', '⭐', '🔥', '💡', '🔐', '🌐', '📊', '🎯', '🚀', '🧩', '📚', '🛠️', '🧪', '📷'];
try {
  JSON.parse(localStorage.getItem('zhijian.collapsedFolders') || '[]')
    .forEach((id) => state.collapsedFolders.add(id));
} catch (e) { /* 本地存储不可用时忽略 */ }

function saveCollapsedFolders() {
  try {
    localStorage.setItem('zhijian.collapsedFolders',
      JSON.stringify(Array.from(state.collapsedFolders)));
  } catch (e) { /* 忽略 */ }
}

/* ------------------------ 左侧栏 / 笔记列表 收起展开 ------------------------ */
const PANE_KEY = 'zhijian.hiddenPanes';
const hiddenPanes = { nav: false, list: false };
try {
  const saved = JSON.parse(localStorage.getItem(PANE_KEY) || '{}') || {};
  hiddenPanes.nav = !!saved.nav;
  hiddenPanes.list = !!saved.list;
} catch (e) { /* 本地存储不可用时忽略 */ }

function saveHiddenPanes() {
  try { localStorage.setItem(PANE_KEY, JSON.stringify(hiddenPanes)); } catch (e) { /* 忽略 */ }
}

function applyPanes() {
  const app = document.querySelector('.app');
  if (!app) return;
  app.classList.toggle('hide-sidebar', hiddenPanes.nav);
  app.classList.toggle('hide-list', hiddenPanes.list);
  const nav = $('#btnToggleNav');
  if (nav) {
    nav.classList.toggle('off', hiddenPanes.nav);
    nav.title = T(hiddenPanes.nav ? '展开左侧栏（Alt+1）' : '收起左侧栏（Alt+1）');
  }
  const list = $('#btnToggleList');
  if (list) {
    list.classList.toggle('off', hiddenPanes.list);
    list.title = T(hiddenPanes.list ? '展开笔记列表（Alt+2）' : '收起笔记列表（Alt+2）');
  }
}

function togglePane(which) {
  if (!(which in hiddenPanes)) return;
  hiddenPanes[which] = !hiddenPanes[which];
  saveHiddenPanes();
  applyPanes();
  toast((hiddenPanes[which] ? T('已收起') : T('已展开')) + ' ' + T(which === 'nav' ? '左侧栏' : '笔记列表'));
  // 栏宽变化后，脑图/预览需要重新计算尺寸
  if (state.mode === 'mindmap' && typeof renderMindmapEditor === 'function') {
    try { renderMindmapEditor(); } catch (e) { /* 忽略 */ }
  } else {
    updatePreview();
  }
}

/* ---------------------------- Markdown 渲染 ---------------------------- */
function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function inlineMd(text) {
  const codes = [];
  let out = text.replace(/`([^`]+)`/g, (_, c) => {
    codes.push('<code>' + c + '</code>');
    return '\u0000CODE' + (codes.length - 1) + '\u0000';
  });
  out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g,
    '<img alt="$1" src="$2">');
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener">$1</a>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/==([^=]+)==/g, '<mark>$1</mark>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  // 文字样式：{{f:字体|s:字号|c:颜色|b:1|i:1|u:1|文字}}
  out = out.replace(/\{\{([^{}]+)\}\}/g, (_, inner) => {
    const bits = inner.split('|');
    const text = bits.pop();
    let css = '';
    for (const bit of bits) {
      const i = bit.indexOf(':');
      if (i < 0) continue;
      const k = bit.slice(0, i), v = bit.slice(i + 1);
      if (k === 'f' && /^[\w\u4e00-\u9fa5 ,-]+$/.test(v)) css += 'font-family:' + v + ';';
      else if (k === 's' && /^\d{1,2}$/.test(v)) css += 'font-size:' + v + 'px;';
      else if (k === 'c' && /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)$/.test(v)) css += 'color:' + v + ';';
      else if (k === 'b' && v === '1') css += 'font-weight:bold;';
      else if (k === 'i' && v === '1') css += 'font-style:italic;';
      else if (k === 'u' && v === '1') css += 'text-decoration:underline;';
    }
    return css ? '<span style="' + css + '">' + text + '</span>' : text;
  });
  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codes[Number(i)]);
  return out;
}

function unescapeHtml(s) {
  const el = document.createElement('textarea');
  el.innerHTML = s || '';
  return el.value;
}

function mindmapSvgHtml(tree) {
  const positions = [];
  let leaf = 0;
  const layout = (node, depth) => {
    const children = (node.children || []).filter((c) => c && typeof c === 'object');
    let y;
    if (!children.length) { y = 34 + leaf * 54; leaf++; }
    else {
      const ys = children.map((c) => layout(c, depth + 1));
      y = (ys[0] + ys[ys.length - 1]) / 2;
    }
    positions.push({ node, x: 26 + depth * 210, y });
    return y;
  };
  layout(tree, 0);
  const width = Math.max(900, ...positions.map((p) => p.x + 190));
  const height = Math.max(260, 70 + leaf * 54);
  let out = '<div class="mm-preview"><svg viewBox="0 0 ' + width + ' ' + height +
    '" width="' + width + '" height="' + height + '" xmlns="http://www.w3.org/2000/svg">';
  positions.forEach((p) => {
    (p.node.children || []).forEach((child) => {
      const cp = positions.find((x) => x.node === child);
      if (!cp) return;
      const x1 = p.x + 160, y1 = p.y, x2 = cp.x, y2 = cp.y, mx = (x1 + x2) / 2;
      out += '<path d="M' + x1 + ' ' + y1 + ' C' + mx + ' ' + y1 + ' ' + mx + ' ' + y2 + ' ' + x2 + ' ' + y2 +
        '" fill="none" stroke="#c8d3e8" stroke-width="2"/>';
    });
  });
  positions.forEach((p) => {
    const text = String(p.node.text || '');
    const label = escapeHtml(text.length > 16 ? text.slice(0, 16) + '…' : text);
    const fill = p.node === tree ? '#e8f0ff' : '#f6f8fc';
    const note = p.node.noteId ? ' data-note-id="' + escapeHtml(p.node.noteId) + '" class="mm-hit"' : '';
    out += '<g' + note + '><rect x="' + p.x + '" y="' + (p.y - 18) +
      '" width="160" height="36" rx="9" fill="' + fill + '" stroke="#9db6ee"/>' +
      '<text x="' + (p.x + 10) + '" y="' + (p.y + 5) +
      '" font-family="Microsoft YaHei,sans-serif" font-size="13" fill="#25324a">' + label + '</text></g>';
  });
  return out + '</svg></div>';
}

function renderMarkdown(src, options) {
  const showMindmap = !options || options.showMindmap !== false;
  const text = escapeHtml(src || '');
  const fences = [];
  let lines = text.split('\n').map((line) => {
    const fence = line.match(/^```([\w+#.-]*)\s*$/);
    if (fence) {
      fences.push({ lang: fence[1] });
      return '\u0000FENCE' + (fences.length - 1) + '\u0000';
    }
    return line;
  });
  // 把成对围栏之间的内容收进占位符
  const rebuilt = [];
  let openIdx = -1;
  let buf = [];
  lines.forEach((line, i) => {
    if (openIdx < 0 && /^\u0000FENCE\d+\u0000$/.test(line)) {
      openIdx = Number(line.match(/\d+/)[0]);
      buf = [];
      return;
    }
    if (openIdx >= 0) {
      if (/^\u0000FENCE\d+\u0000$/.test(line)) {
        const lang = fences[openIdx].lang;
        const id = 'BLOCK' + openIdx;
        if (lang === 'mindmap' && showMindmap) {
          try {
            const tree = JSON.parse(unescapeHtml(buf.join('\n')));
            fences[openIdx].html = mindmapSvgHtml(tree);
          } catch (e) {
            fences[openIdx].html = '<pre><code class="lang-mindmap">' + buf.join('\n') + '</code></pre>';
          }
        } else if (lang === 'mindmap') {
          // 分屏模式下不展示脑图，只保留正文大纲；切到「脑图 / 预览」再看
          fences[openIdx].html = '';
        } else {
          fences[openIdx].html =
            '<pre><code class="lang-' + lang + '">' + buf.join('\n') + '</code></pre>';
        }
        rebuilt.push('\u0000' + id + '\u0000');
        openIdx = -1; buf = [];
      } else {
        buf.push(line);
      }
      return;
    }
    rebuilt.push(line);
  });
  if (openIdx >= 0) {
    fences[openIdx].html = '<pre><code>' + buf.join('\n') + '</code></pre>';
    rebuilt.push('\u0000BLOCK' + openIdx + '\u0000');
  }
  lines = rebuilt;

  let html = '';
  let listStack = [];
  let para = [];
  const flushPara = () => {
    if (para.length) {
      html += '<p>' + para.map(inlineMd).join('<br>') + '</p>';
      para = [];
    }
  };
  const closeLists = () => {
    while (listStack.length) {
      const item = listStack.pop();
      html += (item.hasLi ? '</li>' : '') + '</' + item.type + '>';
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) { flushPara(); closeLists(); continue; }
    const fenceMatch = line.match(/^\u0000BLOCK(\d+)\u0000$/);
    if (fenceMatch) { flushPara(); closeLists(); html += fences[Number(fenceMatch[1])].html; continue; }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushPara(); closeLists();
      const lv = heading[1].length;
      html += '<h' + lv + '>' + inlineMd(heading[2]) + '</h' + lv + '>';
      continue;
    }
    if (/^(---|\*\*\*|___)\s*$/.test(line)) { flushPara(); closeLists(); html += '<hr>'; continue; }
    if (/^&gt;\s?/.test(line)) {
      flushPara(); closeLists();
      const quote = [];
      while (i < lines.length && /^&gt;\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^&gt;\s?/, '')); i++;
      }
      i--;
      html += '<blockquote>' + quote.map(inlineMd).join('<br>') + '</blockquote>';
      continue;
    }
    // 表格
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|/.test(lines[i + 1])) {
      flushPara(); closeLists();
      const split = (s) => s.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((x) => x.trim());
      const head = split(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(split(lines[i])); i++;
      }
      i--;
      html += '<table><thead><tr>' + head.map((x) => '<th>' + inlineMd(x) + '</th>').join('') +
        '</tr></thead><tbody>' + rows.map((r) => '<tr>' +
        r.map((x) => '<td>' + inlineMd(x) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
      continue;
    }
    const listMatch = line.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
    if (listMatch) {
      flushPara();
      const indent = listMatch[1].replace(/\t/g, '  ').length;
      const type = /\d+\./.test(listMatch[2]) ? 'ol' : 'ul';
      while (listStack.length && listStack[listStack.length - 1].indent > indent) {
        const item = listStack.pop();
        html += (item.hasLi ? '</li>' : '') + '</' + item.type + '>';
      }
      const top = listStack[listStack.length - 1];
      if (top && top.indent === indent) {
        if (top.hasLi) { html += '</li>'; top.hasLi = false; }
        if (top.type !== type) {
          const old = listStack.pop();
          html += '</' + old.type + '>';
          listStack.push({ indent, type, hasLi: false });
          html += '<' + type + '>';
        }
      } else {
        listStack.push({ indent, type, hasLi: false });
        html += '<' + type + '>';
      }
      const task = listMatch[3].match(/^\[([ xX])\]\s+(.*)$/);
      if (task) {
        html += '<li class="md-task"><input type="checkbox" disabled' +
          (/x/i.test(task[1]) ? ' checked' : '') + '> ' + inlineMd(task[2]);
      } else {
        html += '<li>' + inlineMd(listMatch[3]);
      }
      listStack[listStack.length - 1].hasLi = true;
      continue;
    }
    closeLists();
    para.push(line);
  }
  flushPara(); closeLists();
  return html;
}

/* ---------------------------- 数据请求 ---------------------------- */
async function api(path, options = {}) {
  const res = await fetch(path, options);
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || '请求失败');
  return data.data;
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 2400);
}

async function loadState() {
  const [s, folders, all] = await Promise.all([
    api('/api/state'), api('/api/folders'), api('/api/notes'),
  ]);
  state.notebooks = s.notebooks;
  state.folders = folders;
  state.tags = s.tags;
  state.counts = s.counts || {};
  state.allNotes = all;
  renderNav();
}

async function loadNotes() {
  const query = new URLSearchParams();
  if (state.q) query.set('q', state.q);
  if (state.filter === 'notebook') query.set('notebook', state.filterValue);
  if (state.filter === 'folder') query.set('folder', state.filterValue);
  if (state.filter === 'tag') query.set('tag', state.filterValue);
  state.notes = await api('/api/notes?' + query.toString());
  // 来源筛选：支持任意来源（思源 / XMind / 其他文档 / 以后新增的格式）
  const isSourceFilter = state.filter !== 'all' &&
    !['folder', 'tag', 'notebook'].includes(state.filter);
  if (isSourceFilter) {
    state.notes = state.notes.filter((n) => (n.source || 'manual') === state.filter);
  }
  renderList();
}

function renderNoteRow(n, depth) {
  const active = n.id === state.currentId ? ' active' : '';
  const icon = n.icon || NOTE_ICONS[n.source] || '📝';
  return '<div class="note-row' + active + '" data-note="' + escapeHtml(n.id) + '"' +
    ' data-depth="' + depth + '" style="padding-left:' + (28 + depth * 18) + 'px"' +
    ' draggable="true" title="' + escapeHtml(n.title || T('无标题笔记')) + '">' +
    '<span class="nr-icon">' + escapeHtml(icon) + '</span>' +
    '<span class="nr-title">' + escapeHtml(n.title || T('无标题笔记')) + '</span>' +
    '<div class="note-actions">' +
    '<button class="note-more" data-more-note="' + escapeHtml(n.id) + '" title="' + T('更多操作') + '">⋯</button>' +
    '<div class="note-menu">' +
    '<button data-nact="rename" data-id="' + escapeHtml(n.id) + '" title="' + T('重命名笔记') + '">' + T('✏️ 重命名') + '</button>' +
    '<button data-nact="icon" data-id="' + escapeHtml(n.id) + '" title="' + T('设置笔记图标') + '">' + T('🔖 设置图标') + '</button>' +
    '<button data-nact="move" data-id="' + escapeHtml(n.id) + '" title="' + T('移动到文件夹') + '">' + T('↗️ 移动到文件夹') + '</button>' +
    '<button data-nact="del" data-id="' + escapeHtml(n.id) + '" title="' + T('删除笔记') + '">' + T('🗑️ 删除笔记') + '</button>' +
    '</div></div></div>';
}

function renderSourceNav() {
  const box = $('#sourceNav');
  if (!box) return;
  const counts = state.counts || {};
  const total = Object.keys(counts).reduce((sum, k) => sum + (Number(counts[k]) || 0), 0);
  // 只有确实存在笔记的来源才显示分类；空库时仅留「全部笔记」
  const sources = Object.keys(counts)
    .filter((src) => src && src !== 'skipped' && Number(counts[src]) > 0)
    .sort((a, b) => sourceMeta(a).order - sourceMeta(b).order ||
      String(a).localeCompare(String(b)));
  // 当前选中的来源已没有笔记时，回落到「全部笔记」，避免界面卡在空列表
  const treeFilters = ['all', 'folder', 'tag', 'notebook'];
  if (!treeFilters.includes(state.filter) && !sources.includes(state.filter)) {
    state.filter = 'all';
    state.filterValue = null;
  }
  const rows = ['<div class="nav-item' + (state.filter === 'all' ? ' active' : '') +
    '" data-filter="all"><span>📚 ' + T('全部笔记') + '</span><span class="count">' + total + '</span></div>'];
  sources.forEach((src) => {
    const meta = sourceMeta(src);
    rows.push('<div class="nav-item' + (state.filter === src ? ' active' : '') +
      '" data-filter="' + escapeHtml(src) + '"><span>' + meta.icon + ' ' +
      escapeHtml(meta.label) + '</span><span class="count">' + counts[src] + '</span></div>');
  });
  box.innerHTML = rows.join('');
}

function renderNav() {
  renderSourceNav();

  // 左侧目录树始终显示全部笔记，不受顶部来源分类/标签/搜索联动影响
  const notesByFolder = {};
  const topNotes = [];
  state.allNotes.forEach((n) => {
    if (n.folder_id) (notesByFolder[n.folder_id] = notesByFolder[n.folder_id] || []).push(n);
    else topNotes.push(n);
  });
  const sortNotes = (arr) => arr.slice().sort((a, b) =>
    String(b.updated_at || '').localeCompare(String(a.updated_at || '')));

  const byParent = {};
  state.folders.forEach((f) => {
    const key = f.parent_id || "root";
    (byParent[key] = byParent[key] || []).push(f);
  });
  const renderTree = (parent, depth) => (byParent[parent] || []).map((f) => {
    const active = state.filter === 'folder' && state.filterValue === f.id;
    const collapsed = state.collapsedFolders.has(f.id);
    const count = (notesByFolder[f.id] || []).length;
    // 所有目录（含只有笔记的子目录）都可展开/收起，折叠时连里面的笔记一起隐藏
    const toggle = '<span class="folder-toggle' + (collapsed ? ' collapsed' : '') + '" data-toggle="' +
      escapeHtml(f.id) + '" title="' + (collapsed ? T('展开文件夹') : T('收起文件夹')) + '">' +
      (collapsed ? '▸' : '▾') + '</span>';
    const row = '<div class="folder-row" draggable="true">' +
      '<div class="nav-item' + (active ? ' active' : '') + '" data-filter="folder" data-value="' + f.id + '"' +
      ' data-depth="' + depth + '">' +
      toggle + '<span class="nav-icon">' + escapeHtml(f.icon || '📁') + '</span>' +
      '<span class="nav-name">' + escapeHtml(f.name) + '</span><span class="count">' + count + '</span></div>' +
      '<div class="folder-actions">' +
      '<button class="folder-more" data-more="' + escapeHtml(f.id) + '" title="' + T('更多操作') + '">⋯</button>' +
      '<div class="folder-menu">' +
      '<button data-act="sub" data-id="' + f.id + '" title="' + T('新建子文件夹') + '">' + T('＋ 新建子文件夹') + '</button>' +
      '<button data-act="note" data-id="' + f.id + '" title="' + T('在此文件夹新建笔记') + '">' + T('📝 新建笔记') + '</button>' +
      '<button data-act="rename" data-id="' + f.id + '" title="' + T('重命名文件夹') + '">' + T('✏️ 重命名') + '</button>' +
      '<button data-act="icon" data-id="' + f.id + '" title="' + T('设置文件夹图标') + '">' + T('🎨 设置图标') + '</button>' +
      '<button data-act="move" data-id="' + f.id + '" title="' + T('移动文件夹') + '">' + T('↗️ 移动文件夹') + '</button>' +
      '<button data-act="del" data-id="' + f.id + '" title="' + T('删除文件夹') + '">' + T('🗑️ 删除文件夹') + '</button>' +
      '</div></div></div>';
    if (collapsed) return row;
    const noteRows = sortNotes(notesByFolder[f.id] || []).map((n) => renderNoteRow(n, depth + 1)).join('');
    return row + noteRows + renderTree(f.id, depth + 1).join('');
  });
  const topHtml = sortNotes(topNotes).map((n) => renderNoteRow(n, 0)).join('');
  const fb = $('#folders');
  fb.innerHTML = topHtml + (renderTree('root', 0).join('') ||
    (topHtml ? '' : '<div class="folder-empty">' + T('暂无文件夹') + '</div>'));

  const toggleAll = $('#foldersToggleAll');
  if (toggleAll) {
    const hasOpen = state.folders.some((f) => !state.collapsedFolders.has(f.id));
    toggleAll.textContent = hasOpen ? T('全部收起') : T('全部展开');
  }
  const tg = $('#tags');
  tg.innerHTML = Object.keys(state.tags).sort().map((t) =>
    '<div class="nav-item" data-filter="tag" data-value="' + escapeHtml(t) + '">' +
    '<span>#' + escapeHtml(t) + '</span><span class="count">' + state.tags[t] + '</span></div>').join('');
  $$('.nav-item').forEach((el) => el.onclick = (e) => {
    const toggle = e.target.closest('.folder-toggle[data-toggle]');
    if (toggle) {
      e.stopPropagation();
      const id = toggle.dataset.toggle;
      if (state.collapsedFolders.has(id)) state.collapsedFolders.delete(id);
      else state.collapsedFolders.add(id);
      saveCollapsedFolders();
      renderNav();
      return;
    }
    $$('.nav-item').forEach((x) => x.classList.remove('active'));
    el.classList.add('active');
    state.filter = el.dataset.filter;
    state.filterValue = el.dataset.value || null;
    loadNotes();
  });
  // 双击文件夹（含子文件夹）名称，也可直接改名字
  $$('#folders .nav-item[data-filter="folder"]').forEach((el) => {
    el.ondblclick = (e) => {
      if (e.target.closest('.folder-toggle') || e.target.closest('.folder-more')) return;
      renameFolder(el.dataset.value);
    };
  });
  $$('.note-row').forEach((el) => {
    el.onclick = (e) => {
      // 「⋯」菜单和菜单项交给 #folders 的委托处理，不触发打开笔记
      if (e.target.closest('.note-actions')) return;
      selectNote(el.dataset.note);
    };
    el.ondragstart = (e) => {
      e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'note', id: el.dataset.note }));
      e.dataTransfer.effectAllowed = 'move';
      el.classList.add('dragging');
    };
    el.ondragend = () => el.classList.remove('dragging');
  });
}

// 关闭中间列表卡片上的「⋯」菜单
function closeCardMenus() {
  $$('.nc-actions.open').forEach((x) => x.classList.remove('open'));
}

// 关闭左侧目录树里的「⋯」菜单（文件夹与笔记共用）
function closeFolderMenusGlobal() {
  $$('.folder-actions.open').forEach((x) => {
    x.classList.remove('open');
    const row = x.closest('.folder-row');
    if (row) row.classList.remove('menu-open');
  });
  $$('.note-actions.open').forEach((x) => {
    x.classList.remove('open');
    const row = x.closest('.note-row');
    if (row) row.classList.remove('menu-open');
  });
}

const LABELS = { manual: '原创', siyuan: '思源', xmind: 'XMind', other: '其他' };
const badgeLabel = (src) => T(LABELS[src] || sourceLabel(src));
function renderList() {
  const box = $('#noteList');
  if (!box) return;
  const treeFilters = ['all', 'folder', 'tag', 'notebook'];
  $('#listTitle').textContent = state.filter === 'all' ? T('全部笔记')
    : state.filter === 'folder' ? ((state.folders.find((f) => f.id === state.filterValue) || {}).name || T('文件夹'))
    : state.filter === 'tag' ? '#' + state.filterValue
    : treeFilters.includes(state.filter) ? T('全部笔记')
    : sourceLabel(state.filter);
  $('#listSub').textContent = T('共 {n} 篇', { n: state.notes.length });
  if (!state.notes.length) {
    box.innerHTML = '<div class="empty">' + T('没有找到笔记') + '<br>' + T('换个关键词，或新建一篇吧') + '</div>';
    return;
  }
  box.innerHTML = state.notes.map((n) => {
    const date = (n.updated_at || '').slice(0, 10);
    const matched = state.folders.find((f) => f.id === n.folder_id);
    const folderName = matched ? matched.name : (n.folder ? n.folder.split('\\').pop() : '');
    return '<div class="note-card' + (n.id === state.currentId ? ' active' : '') + '" data-id="' + n.id + '">' +
      '<div class="nc-top"><span class="nc-icon">' + escapeHtml(n.icon || NOTE_ICONS[n.source] || '📝') + '</span>' +
      '<span class="nc-title">' + escapeHtml(n.title || T('无标题笔记')) + '</span></div>' +
      (folderName ? '<div class="nc-folder">📁 ' + escapeHtml(folderName) + '</div>' : '') +
      '<div class="nc-snippet">' + escapeHtml(n.snippet || T('（空笔记）')) + '</div>' +
      '<div class="nc-meta"><span class="badge ' + n.source + '">' + badgeLabel(n.source) + '</span>' +
      '<span>' + date + '</span><span class="spacer" style="flex:1"></span>' +
      '<span class="nc-actions"><button class="nc-more" title="' + T('更多操作') + '">⋯</button>' +
      '<span class="card-menu">' +
      '<button data-nact="rename" data-id="' + n.id + '" title="' + T('重命名笔记') + '">' + T('✏️ 重命名') + '</button>' +
      '<button data-nact="icon" data-id="' + n.id + '" title="' + T('设置笔记图标') + '">' + T('🔖 设置图标') + '</button>' +
      '<button data-nact="move" data-id="' + n.id + '" title="' + T('移动到文件夹') + '">' + T('↗️ 移动到文件夹') + '</button>' +
      '<button data-nact="del" data-id="' + n.id + '" title="' + T('删除笔记') + '">' + T('🗑️ 删除笔记') + '</button>' +
      '</span></span></div></div>';
  }).join('');
  $$('.note-card').forEach((el) => {
    el.onclick = (e) => {
      // 卡片行尾的「⋯」菜单，与左侧目录树、文件夹菜单一致
      const more = e.target.closest('.nc-more');
      if (more) {
        e.stopPropagation();
        const actBox = el.querySelector('.nc-actions');
        const wasOpen = actBox.classList.contains('open');
        closeCardMenus();
        closeFolderMenusGlobal();
        if (!wasOpen) actBox.classList.add('open');
        return;
      }
      const item = e.target.closest('.card-menu button');
      if (item) {
        e.stopPropagation();
        closeCardMenus();
        const nid = item.dataset.id;
        const nact = item.dataset.nact;
        if (nact === 'move') openMove('note', nid);
        else if (nact === 'rename') renameNote(nid);
        else if (nact === 'icon') openIconPicker('note', nid);
        else if (nact === 'del') deleteNoteById(nid);
        return;
      }
      selectNote(el.dataset.id);
    };
    el.draggable = true;
    el.ondragstart = (e) => {
      e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'note', id: el.dataset.id }));
      e.dataTransfer.effectAllowed = 'move';
      el.classList.add('dragging');
    };
    el.ondragend = () => el.classList.remove('dragging');
  });
}

async function flushSave() {
  if (!state.dirty || !state.currentId) return;
  clearTimeout(state.saveTimer);
  await saveCurrent();
}

async function selectNote(id) {
  if (id === state.currentId) return;
  await flushSave();
  const note = await api('/api/note?id=' + encodeURIComponent(id));
  state.currentId = id;
  state.current = note;
  state.mindmap = null;
  state.mindmapNoteId = null;
  state.dirty = false;
  $('#btnNoteIcon').textContent = (note.icon || NOTE_ICONS[note.source] || '📝') + ' ' + T('图标');
  $('#titleInput').value = note.title || '';
  $('#editor').value = note.content || '';
  $('#tagInput').value = (note.tags || []).join(', ');
  $('#metaSource').textContent = T('来源：') + sourceLabel(note.source);
  const folderName = (state.folders.find((f) => f.id === note.folder_id) || {}).name;
  $('#metaFolder').textContent = folderName ? T('文件夹：') + folderName : (note.folder ? T('目录：') + note.folder : '');
  $('#metaTime').textContent = T('更新：') + (note.updated_at || '').slice(0, 16).replace('T', ' ');
  $('#saveStatus').textContent = T('已保存');
  $('#saveStatus').classList.add('saved');
  updatePreview();
  renderList();
  // 同步左侧目录树里笔记行的高亮（不重绘整棵树，保留折叠状态）
  $$('.note-row').forEach((x) => x.classList.toggle('active', x.dataset.note === id));
}

function updatePreview() {
  $('#preview').innerHTML = renderMarkdown($('#editor').value, { showMindmap: state.mode !== 'split' });
}

async function saveCurrent() {
  if (!state.currentId) return;
  const payload = {
    id: state.currentId,
    title: $('#titleInput').value.trim() || '无标题笔记',
    content: $('#editor').value,
    tags: $('#tagInput').value.split(/[,，]/).map((x) => x.trim()).filter(Boolean),
    folder_id: state.current && state.current.folder_id,
    icon: (state.current && state.current.icon) || NOTE_ICONS[(state.current || {}).source] || '📝',
  };
  $('#saveStatus').textContent = T('保存中…');
  $('#saveStatus').classList.remove('saved');
  try {
    const saved = await api('/api/note', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    state.current = saved;
    state.dirty = false;
    $('#saveStatus').textContent = T('已保存');
    $('#saveStatus').classList.add('saved');
    await loadNotes();
    await loadState();
  } catch (e) {
    $('#saveStatus').textContent = T('保存失败：') + e.message;
  }
}

function markDirty() {
  state.dirty = true;
  $('#saveStatus').textContent = T('未保存');
  $('#saveStatus').classList.remove('saved');
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(saveCurrent, 800);
}

async function newNote(folderId) {
  await flushSave();
  const untitled = T('无标题笔记');
  const payload = { title: untitled, content: '# ' + untitled + '\n\n', tags: [], source: 'manual', icon: '📝' };
  if (folderId) payload.folder_id = folderId;
  const note = await api('/api/note', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  await loadState();
  await loadNotes();
  await selectNote(note.id);
  $('#titleInput').focus();
  $('#titleInput').select();
}

/* ---------------------------- 移动到文件夹 ---------------------------- */
let moveType = null;       // 'note' | 'folder'
let moveId = null;
let moveTargetId = null;   // null 表示顶层

function descendantsOf(folderId) {
  const out = new Set([folderId]);
  let changed = true;
  while (changed) {
    changed = false;
    state.folders.forEach((f) => {
      if (f.parent_id && out.has(f.parent_id) && !out.has(f.id)) {
        out.add(f.id); changed = true;
      }
    });
  }
  return out;
}

function openMove(type, id) {
  moveType = type;
  moveId = id;
  moveTargetId = null;
  const name = type === 'note'
    ? (state.notes.find((n) => n.id === id) || {}).title
    : (state.folders.find((f) => f.id === id) || {}).name;
  $('#moveDesc').textContent = T('《{n}》将移动到所选文件夹；', { n: name || '' }) +
    (type === 'folder' ? T('其子文件夹和笔记会一起移动。') : T('也可直接拖到左侧目录树上。'));
  const forbidden = type === 'folder' ? descendantsOf(id) : new Set();
  const byParent = {};
  state.folders.forEach((f) => {
    (byParent[f.parent_id || 'root'] = byParent[f.parent_id || 'root'] || []).push(f);
  });
  const lines = [{ id: null, name: T('📁 顶层（未分类）'), depth: 0, disabled: false }];
  const walk = (parent, depth) => (byParent[parent] || []).forEach((f) => {
    lines.push({ id: f.id, name: (f.icon || '📁') + ' ' + f.name, depth, disabled: forbidden.has(f.id) });
    walk(f.id, depth + 1);
  });
  walk('root', 1);
  $('#moveTree').innerHTML = lines.map((l) =>
    '<div class="move-opt' + (l.disabled ? ' disabled' : '') + '" data-id="' + escapeHtml(l.id || '') +
    '" style="padding-left:' + (10 + l.depth * 16) + 'px">' + escapeHtml(l.name) + '</div>'
  ).join('');
  $$('#moveTree .move-opt:not(.disabled)').forEach((el) => {
    el.addEventListener('click', () => {
      $$('#moveTree .move-opt').forEach((x) => x.classList.remove('active'));
      el.classList.add('active');
      moveTargetId = el.dataset.id || null;
      $('#btnMoveConfirm').disabled = false;
    });
  });
  $('#btnMoveConfirm').disabled = true;
  $('#moveOverlay').classList.add('show');
}

async function doMove(type, id, targetId) {
  if (type === 'folder' && targetId && descendantsOf(id).has(targetId)) {
    toast(T('不能移动到自己的子文件夹下')); return;
  }
  try {
    await api(type === 'note' ? '/api/note/move' : '/api/folder/move', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(type === 'note' ? { id, folder_id: targetId } : { id, parent_id: targetId }),
    });
    $('#moveOverlay').classList.remove('show');
    await loadState(); await loadNotes();
    if (type === 'note' && state.currentId === id) {
      const fresh = await api('/api/note?id=' + encodeURIComponent(id));
      state.current = fresh;
      $('#metaFolder').textContent = (state.folders.find((f) => f.id === fresh.folder_id) || {}).name
        ? T('文件夹：') + state.folders.find((f) => f.id === fresh.folder_id).name : '';
    }
    toast(T('已移动'));
  } catch (e) { toast(T('移动失败：') + e.message); }
}

/* ---------------------------- 历史版本 ---------------------------- */
let selectedVersionId = null;
let selectedVersionNoteId = null;

async function openVersions() {
  if (!state.currentId) { toast(T('请先选择一篇笔记')); return; }
  await flushSave();
  selectedVersionId = null;
  selectedVersionNoteId = state.currentId;
  $('#versionDesc').textContent = T('《{n}》的每次修改、重新导入或删除前，都会自动保存当时的完整内容。选中任意版本即可恢复。',
    { n: (state.current && state.current.title) || '' });
  $('#versionPreview').innerHTML = '<div class="empty">' + T('点击左侧版本查看当时内容') + '</div>';
  $('#btnVersionRestore').disabled = true;
  $('#versionOverlay').classList.add('show');
  try {
    const [list, stats] = await Promise.all([
      api('/api/versions?id=' + encodeURIComponent(state.currentId)),
      api('/api/version/stats'),
    ]);
    $('#versionStats').textContent = T('本篇 {n} 个版本 · 全库共 {total} 个版本（覆盖 {notes} 篇笔记）',
      { n: list.length, total: stats.versions, notes: stats.notes });
    renderVersions(list);
  } catch (e) {
    $('#versionList').innerHTML = '<div class="empty">' + T('加载失败：') + escapeHtml(e.message) + '</div>';
  }
}

function renderVersions(list) {
  if (!list.length) {
    $('#versionList').innerHTML = '<div class="empty">' + T('暂无历史版本') + '</div>';
    return;
  }
  $('#versionList').innerHTML = list.map((v, i) =>
    '<div class="version-item' + (i === 0 ? ' active' : '') + '" data-id="' + escapeHtml(v.id) + '">' +
      '<span class="vtime">' + escapeHtml((v.saved_at || '').replace('T', ' ')) + '</span>' +
      '<span class="vreason">' + escapeHtml(T(v.reason || '自动保存')) + '</span>' +
      '<span class="vtitle">' + escapeHtml(v.title || T('无标题')) + ' — ' + escapeHtml(v.preview || '') + '</span>' +
      '<span class="vsize">' + T('{n} 字', { n: v.char_count || 0 }) + '</span>' +
    '</div>'
  ).join('');
  $$('#versionList .version-item').forEach((el) => {
    el.addEventListener('click', async () => {
      $$('#versionList .version-item').forEach((x) => x.classList.remove('active'));
      el.classList.add('active');
      selectedVersionId = el.dataset.id;
      $('#btnVersionRestore').disabled = false;
      try {
        const v = await api('/api/version?id=' + encodeURIComponent(selectedVersionId));
        $('#versionPreview').textContent = (v && v.content) || T('（当时内容为空）');
      } catch (e) {
        $('#versionPreview').textContent = T('读取失败：') + e.message;
      }
    });
  });
  // 默认选中最新一个
  const first = $('#versionList .version-item');
  if (first) first.click();
}

/* ---------------------------- 交互 ---------------------------- */
function insertAtCursor(before, after = '') {
  const el = $('#editor');
  const start = el.selectionStart, end = el.selectionEnd;
  const selected = el.value.slice(start, end);
  el.value = el.value.slice(0, start) + before + selected + after + el.value.slice(end);
  el.focus();
  el.selectionStart = start + before.length;
  el.selectionEnd = start + before.length + selected.length;
  markDirty();
  updatePreview();
}

/* ---------------------------- 查找替换 ---------------------------- */
function findOccurrences(haystack, needle, caseSensitive) {
  if (!needle) return [];
  const text = caseSensitive ? haystack : haystack.toLowerCase();
  const key = caseSensitive ? needle : needle.toLowerCase();
  const out = [];
  let from = 0;
  while (from <= text.length - key.length) {
    const idx = text.indexOf(key, from);
    if (idx < 0) break;
    out.push({ start: idx, end: idx + key.length });
    from = idx + Math.max(key.length, 1);
  }
  return out;
}

function refreshFindCount() {
  const query = $('#findText').value;
  const hits = findOccurrences($('#editor').value, query, $('#findCase').checked);
  $('#findCount').textContent = query ? T('{n} 处匹配', { n: hits.length }) : T('输入查找内容后显示匹配数');
  return hits;
}

function openFind() {
  const el = $('#editor');
  const selected = el.value.slice(el.selectionStart, el.selectionEnd);
  if (selected && !selected.includes('\n')) $('#findText').value = selected;
  $('#findOverlay').classList.add('show');
  refreshFindCount();
  $('#findText').focus();
  $('#findText').select();
}

function gotoMatch(direction) {
  const el = $('#editor');
  const hits = refreshFindCount();
  if (!hits.length) { toast(T('没有找到匹配内容')); return; }
  const pos = el.selectionStart;
  let target;
  if (direction > 0) {
    target = hits.find((m) => m.start >= pos) || hits[0];
  } else {
    const previous = hits.filter((m) => m.start < pos);
    target = previous.length ? previous[previous.length - 1] : hits[hits.length - 1];
  }
  el.focus();
  el.setSelectionRange(target.start, target.end);
  $('#findCount').textContent = T('{n} 处匹配，当前第 {i} 处', { n: hits.length, i: hits.indexOf(target) + 1 });
}

function replaceSelection() {
  const el = $('#editor');
  const query = $('#findText').value;
  if (!query) { toast(T('请先输入查找内容')); return; }
  const selected = el.value.slice(el.selectionStart, el.selectionEnd);
  const matched = $('#findCase').checked ? selected === query : selected.toLowerCase() === query.toLowerCase();
  if (!matched) { gotoMatch(1); return; }
  const replacement = $('#replaceText').value;
  const start = el.selectionStart;
  el.value = el.value.slice(0, start) + replacement + el.value.slice(el.selectionEnd);
  el.focus();
  el.setSelectionRange(start, start + replacement.length);
  markDirty();
  updatePreview();
  refreshFindCount();
}

function replaceAllMatches() {
  const query = $('#findText').value;
  if (!query) { toast(T('请先输入查找内容')); return; }
  const el = $('#editor');
  const hits = findOccurrences(el.value, query, $('#findCase').checked);
  if (!hits.length) { toast(T('没有找到匹配内容')); return; }
  const replacement = $('#replaceText').value;
  let value = el.value;
  for (let i = hits.length - 1; i >= 0; i--) {
    value = value.slice(0, hits[i].start) + replacement + value.slice(hits[i].end);
  }
  el.value = value;
  markDirty();
  updatePreview();
  refreshFindCount();
  toast(T('已替换 {n} 处', { n: hits.length }));
}

function insertTable(rows, cols) {
  const el = $('#editor');
  const start = el.selectionStart, end = el.selectionEnd;
  const head = Array.from({ length: cols }, (_, i) => T('表头') + (i + 1));
  const sep = Array.from({ length: cols }, () => '---');
  const lines = ['| ' + head.join(' | ') + ' |', '| ' + sep.join(' | ') + ' |'];
  for (let r = 1; r < rows; r++) {
    lines.push('| ' + Array.from({ length: cols }, () => '  ').join(' | ') + ' |');
  }
  el.value = el.value.slice(0, start) + '\n' + lines.join('\n') + '\n' + el.value.slice(end);
  const pos = start + 3;
  el.focus();
  el.setSelectionRange(pos, pos + 3);
  markDirty();
  updatePreview();
}

// 给选中文字套用样式；可叠加多种样式（字体/字号/颜色/下划线）
function applyStyle(prop, value, label) {
  const el = $('#editor');
  const start = el.selectionStart, end = el.selectionEnd;
  let selected = el.value.slice(start, end);
  if (!selected.trim()) {
    // 没有选区时，自动取光标所在的词，避免“点了颜色没反应”
    let s = start, e = end;
    while (s > 0 && /\S/.test(el.value[s - 1])) s--;
    while (e < el.value.length && /\S/.test(el.value[e])) e++;
    if (s === e) { toast(T('请先选中文字，或把光标放到文字上')); return; }
    selected = el.value.slice(s, e); start = s; end = e;
  }
  if (selected.includes('\n')) { toast(T('请逐行选中文字设置样式')); return; }
  let bits = [];
  const wrapped = selected.match(/^\{\{([^{}]*)\}\}$/);
  if (wrapped) {
    bits = wrapped[1].split('|');
    selected = bits.pop();
  }
  bits = bits.filter((b) => b && !b.startsWith(prop + ':'));
  bits.push(prop + ':' + value);
  const text = '{{' + bits.join('|') + '|' + selected + '}}';
  el.value = el.value.slice(0, start) + text + el.value.slice(end);
  el.focus();
  el.setSelectionRange(start, start + text.length);
  markDirty();
  updatePreview();
  toast(T('{l}已应用', { l: T(label) }));
}

function clearStyle() {
  const el = $('#editor');
  const start = el.selectionStart, end = el.selectionEnd;
  let selected = el.value.slice(start, end);
  if (!selected.trim()) { toast(T('请先选中带样式的文字')); return; }
  const m = selected.match(/^\{\{([^{}]*)\}\}$/);
  if (m) selected = m[1].split('|').pop();
  el.value = el.value.slice(0, start) + selected + el.value.slice(end);
  el.focus();
  el.setSelectionRange(start, start + selected.length);
  markDirty();
  updatePreview();
  toast(T('样式已清除'));
}

/* ---------------------------- 思维导图 ---------------------------- */
function plainMindText(s) {
  return String(s || '')
    .replace(/\{\{([^{}]*)\}\}/g, (_, x) => x.split('|').pop())
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s*/, '')
    .replace(/[`*_~>]/g, '')
    .trim();
}

function outlineToTree(title, content) {
  const root = { text: plainMindText(title) || T('未命名思维导图'), children: [] };
  const stack = [{ depth: -1, node: root }];
  (content || '').split('\n').forEach((line) => {
    if (line.trim().startsWith('```')) return;
    let m = line.match(/^(#{1,6})\s+(.*)$/);
    if (m) {
      const depth = m[1].length - 1;
      const node = { text: plainMindText(m[2]), children: [] };
      while (stack.length > 1 && stack[stack.length - 1].depth >= depth) stack.pop();
      stack[stack.length - 1].node.children.push(node);
      stack.push({ depth, node });
      return;
    }
    m = line.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
    if (m) {
      const depth = 1 + m[1].replace(/\t/g, '  ').length / 2;
      const node = { text: plainMindText(m[3]), children: [] };
      while (stack.length > 1 && stack[stack.length - 1].depth >= depth) stack.pop();
      stack[stack.length - 1].node.children.push(node);
      stack.push({ depth, node });
    }
  });
  return root;
}

function mindmapFromEditor() {
  const content = $('#editor').value || '';
  const m = content.match(/```mindmap\s*\n([\s\S]*?)\n```/);
  if (m) {
    try {
      const tree = JSON.parse(m[1]);
      if (tree && tree.text) return tree;
    } catch (e) { /* 回退到大纲解析 */ }
  }
  return outlineToTree($('#titleInput').value, content);
}

function stripMindmapBlocks(text) {
  return String(text || '')
    .replace(/```mindmap[\s\S]*?```\s*/g, '')
    .replace(/\n## 思维导图大纲[\s\S]*?(?=\n## |$)/, '')
    .trimEnd();
}

function commitMindmap() {
  const base = stripMindmapBlocks($('#editor').value);
  const lines = ['', '## 思维导图大纲', ''];
  const walk = (node, depth) => {
    lines.push('  '.repeat(depth) + '- ' + (node.text || T('未命名')));
    (node.children || []).forEach((c) => walk(c, depth + 1));
  };
  walk(state.mindmap, 0);
  lines.push('', '```mindmap', JSON.stringify(state.mindmap, null, 2), '```', '');
  $('#editor').value = base + '\n' + lines.join('\n');
  markDirty();
  updatePreview();
}

function renderMindmapEditor() {
  const box = $('#mindmapEditor');
  if (!state.mindmap) { box.innerHTML = '<div class="mm-empty">' + T('暂无思维导图') + '</div>'; return; }
  let html = '<div class="mm-title">' + T('🧠 思维导图（修改后自动写回正文，与大纲联动）') + '</div>';
  const walk = (node, path, depth) => {
    const link = node.noteId
      ? '<span class="mm-link" data-act="open" data-id="' + escapeHtml(node.noteId) + '">' + T('🔗 打开笔记') + '</span>'
      : '<span class="mm-link" data-act="link" data-path="' + path + '">' + T('🔗 关联笔记') + '</span>';
    html += '<div class="mm-row" style="padding-left:' + (depth * 20) + 'px">' +
      '<input class="mm-node-input" data-path="' + path + '" value="' + escapeHtml(node.text || '') + '">' +
      '<button class="mm-btn" data-act="add" data-path="' + path + '" title="' + T('新建子节点') + '">＋</button>' +
      '<button class="mm-btn" data-act="del" data-path="' + path + '" title="' + T('删除节点') + '">×</button>' + link + '</div>';
    (node.children || []).forEach((c, i) => walk(c, path + '.' + i, depth + 1));
  };
  walk(state.mindmap, '0', 0);
  box.innerHTML = html;
}

function mindNodeAt(path) {
  const parts = String(path).split('.').map(Number);
  let node = state.mindmap;
  parts.slice(1).forEach((i) => { node = (node.children || [])[i] || node; });
  return node;
}

function setMode(mode) {
  if (mode === 'mindmap') {
    if (!state.mindmap || state.mindmapNoteId !== state.currentId) {
      state.mindmap = mindmapFromEditor();
      state.mindmapNoteId = state.currentId;
    }
    renderMindmapEditor();
  } else {
    // 离开脑图模式时清空编辑区，避免切回分屏后残留脑图界面
    $('#mindmapEditor').innerHTML = '';
  }
  state.mode = mode;
  $('#editorBody').className = 'editor-body mode-' + mode;
  $$('.segment button').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  updatePreview();
}

async function createFolder(parentId) {
  const name = prompt(T('请输入文件夹名称：'));
  if (!name || !name.trim()) return;
  await api('/api/folder', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: name.trim(), parent_id: parentId || null }),
  });
  if (parentId) state.collapsedFolders.delete(parentId);
  saveCollapsedFolders();
  await loadState();
  toast(T('文件夹已创建'));
}

async function renameFolder(id) {
  const folder = state.folders.find((f) => f.id === id);
  if (!folder) return;
  const input = prompt(T('修改文件夹名称：'), folder.name);
  if (input === null) return;
  const name = (input || '').trim();
  if (!name) { toast(T('文件夹名称不能为空')); return; }
  if (name === folder.name) return;
  const parent = folder.parent_id || null;
  const dup = state.folders.some((f) =>
    f.id !== id && (f.parent_id || null) === parent && (f.name || '').trim() === name);
  if (dup) { toast(T('同一级下已有同名文件夹，换一个名称吧')); return; }
  try {
    await api('/api/folder/rename', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, name }),
    });
    await loadState();
    await loadNotes();
    toast(T('已重命名为「{n}」', { n: name }));
  } catch (e) {
    toast(T('重命名失败：') + e.message);
  }
}

// 笔记行「⋯」菜单：重命名（只改标题，正文不动）
async function renameNote(id) {
  const meta = (state.allNotes || []).find((x) => x.id === id) ||
    (state.notes || []).find((x) => x.id === id);
  if (!meta) return;
  const input = prompt(T('修改笔记标题：'), meta.title || '');
  if (input === null) return;
  const title = (input || '').trim();
  if (!title) { toast(T('标题不能为空')); return; }
  if (title === (meta.title || '').trim()) return;
  try {
    if (state.currentId !== id) await selectNote(id); // 先载入正文，避免只改标题反而丢内容
    $('#titleInput').value = title;
    await saveCurrent();
    await loadState();
    await loadNotes();
    toast(T('已重命名为「{n}」', { n: title }));
  } catch (e) {
    toast(T('重命名失败：') + e.message);
  }
}

// 笔记行「⋯」菜单里的删除：与顶部「删除」按钮同一套逻辑
async function deleteNoteById(id) {
  if (!id) { toast(T('请先选择一篇笔记')); return; }
  if (!confirm(T('确定删除这篇笔记吗？此操作不可撤销。'))) return;
  try {
    await api('/api/note?id=' + encodeURIComponent(id), { method: 'DELETE' });
    if (state.currentId === id) {
      state.currentId = null;
      state.current = null;
      state.dirty = false;
      $('#titleInput').value = '';
      $('#editor').value = '';
      $('#tagInput').value = '';
      $('#metaSource').textContent = '';
      $('#metaFolder').textContent = '';
      $('#metaTime').textContent = '';
      updatePreview();
    }
    await loadState();
    await loadNotes();
    toast(T('已删除'));
  } catch (e) {
    toast(T('删除失败：') + e.message);
  }
}

function renderQuickColors() {
  const box = $('#colorSwatches');
  box.innerHTML = QUICK_COLORS.map((c) =>
    '<button class="color-swatch" data-color="' + c + '" style="background:' + c + '" title="' + c + '"></button>').join('');
}

function openIconPicker(type, id) {
  state.iconTarget = { type, id };
  $('#iconDesc').textContent = T(type === 'folder'
    ? '选择项目文件夹图标，设置后会立即保存。'
    : '选择这篇笔记的图标，设置后会立即保存。');
  $('#iconGrid').innerHTML = ICON_CHOICES.map((icon) =>
    '<button data-icon="' + escapeHtml(icon) + '">' + icon + '</button>').join('');
  $('#iconOverlay').classList.add('show');
}

async function chooseIcon(icon) {
  const target = state.iconTarget;
  if (!target) return;
  $('#iconOverlay').classList.remove('show');
  if (target.type === 'folder') {
    const folder = state.folders.find((f) => f.id === target.id);
    if (!folder) return;
    await api('/api/folder/rename', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: folder.id, name: folder.name, icon }),
    });
    await loadState();
  } else if (target.type === 'note' && state.current) {
    state.current.icon = icon;
    $('#btnNoteIcon').textContent = icon + ' ' + T('图标');
    renderList();
    await saveCurrent();
  }
  state.iconTarget = null;
  toast(T('图标已更新'));
}

function bind() {
  $('#btnNew').addEventListener('click', () => {
    newNote(state.filter === 'folder' ? state.filterValue : null);
  });
  $('#btnNewFolder').addEventListener('click', () => createFolder(null));
  // 中英文切换
  const langBtn = $('#btnLang');
  if (langBtn && window.I18N) {
    langBtn.addEventListener('click', () => I18N.set(I18N.isEn() ? 'zh' : 'en'));
  }
  // 分栏收起 / 展开（☰ 按钮、栏内 « 按钮、Alt+1 / Alt+2）
  const bindPane = (sel, which) => {
    const el = $(sel);
    if (el) el.addEventListener('click', () => togglePane(which));
  };
  bindPane('#btnToggleNav', 'nav');
  bindPane('#btnToggleList', 'list');
  bindPane('#btnCollapseNav', 'nav');
  bindPane('#btnCollapseList', 'list');
  const toggleAll = $('#foldersToggleAll');
  if (toggleAll) toggleAll.addEventListener('click', () => {
    const hasOpen = state.folders.some((f) => !state.collapsedFolders.has(f.id));
    state.collapsedFolders = new Set(hasOpen ? state.folders.map((f) => f.id) : []);
    saveCollapsedFolders();
    renderNav();
  });
  const closeFolderMenus = () => closeFolderMenusGlobal();
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.folder-actions') && !e.target.closest('.note-actions')) closeFolderMenus();
    if (!e.target.closest('.nc-actions')) closeCardMenus();
  });
  $('#folders').addEventListener('click', async (e) => {
    // 笔记行尾的「⋯」菜单：与文件夹同样的交互
    const nMore = e.target.closest('.note-more');
    if (nMore) {
      e.stopPropagation();
      const box = nMore.closest('.note-actions');
      const wasOpen = box.classList.contains('open');
      closeFolderMenus();
      if (!wasOpen) {
        box.classList.add('open');
        const row = box.closest('.note-row');
        if (row) row.classList.add('menu-open');
      }
      return;
    }
    const nBtn = e.target.closest('.note-menu button');
    if (nBtn) {
      e.stopPropagation();
      closeFolderMenus();
      const nid = nBtn.dataset.id;
      const nact = nBtn.dataset.nact;
      if (nact === 'move') openMove('note', nid);
      else if (nact === 'rename') await renameNote(nid);
      else if (nact === 'icon') openIconPicker('note', nid);
      else if (nact === 'del') await deleteNoteById(nid);
      return;
    }
    const more = e.target.closest('.folder-more');
    if (more) {
      e.stopPropagation();
      const box = more.closest('.folder-actions');
      const wasOpen = box.classList.contains('open');
      closeFolderMenus();
      if (!wasOpen) {
        box.classList.add('open');
        const row = box.closest('.folder-row');
        if (row) row.classList.add('menu-open');
      }
      return;
    }
    const btn = e.target.closest('.folder-menu button');
    if (!btn) { closeFolderMenus(); return; }
    e.stopPropagation();
    closeFolderMenus();
    const id = btn.dataset.id;
    if (btn.dataset.act === 'move') {
      openMove('folder', id);
    } else if (btn.dataset.act === 'rename') {
      await renameFolder(id);
    } else if (btn.dataset.act === 'icon') {
      openIconPicker('folder', id);
    } else if (btn.dataset.act === 'sub') {
      await createFolder(id);
    } else if (btn.dataset.act === 'note') {
      await newNote(id);
    } else if (btn.dataset.act === 'del') {
      if (!confirm(T('删除该文件夹？里面的笔记会移动到上级文件夹（根目录则留在顶层）。'))) return;
      try {
        await api('/api/folder?id=' + encodeURIComponent(id), { method: 'DELETE' });
        await loadState(); await loadNotes();
        toast(T('文件夹已删除'));
      } catch (e) { toast(T('删除失败：') + e.message); }
    }
  });
  // 文件夹树：拖动文件夹/笔记到文件夹行上即可移动
  const folderBox = $('#folders');
  folderBox.addEventListener('dragover', (e) => {
    const row = e.target.closest('.folder-row');
    if (!row) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    $$('.folder-row.drop-target').forEach((x) => { if (x !== row) x.classList.remove('drop-target'); });
    row.classList.add('drop-target');
  });
  folderBox.addEventListener('dragleave', (e) => {
    const row = e.target.closest('.folder-row');
    if (row && !row.contains(e.relatedTarget)) row.classList.remove('drop-target');
  });
  folderBox.addEventListener('drop', (e) => {
    const row = e.target.closest('.folder-row');
    if (!row) return;
    e.preventDefault();
    $$('.folder-row.drop-target').forEach((x) => x.classList.remove('drop-target'));
    let payload;
    try { payload = JSON.parse(e.dataTransfer.getData('text/plain')); } catch (err) { return; }
    if (!payload || !payload.id) return;
    const nav = row.querySelector('.nav-item[data-value]');
    const targetId = nav ? nav.dataset.value : null;
    doMove(payload.type, payload.id, targetId);
  });
  // 文件夹本身也可拖拽
  folderBox.addEventListener('dragstart', (e) => {
    const nav = e.target.closest('.nav-item[data-value]');
    if (!nav || e.target.closest('.folder-actions')) return;
    e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'folder', id: nav.dataset.value }));
    e.dataTransfer.effectAllowed = 'move';
    const row = nav.closest('.folder-row');
    if (row) row.classList.add('dragging');
  });
  folderBox.addEventListener('dragend', (e) => {
    const row = e.target.closest('.folder-row');
    if (row) row.classList.remove('dragging');
    $$('.folder-row.drop-target').forEach((x) => x.classList.remove('drop-target'));
  });
  $('#btnMoveCancel').addEventListener('click', () => $('#moveOverlay').classList.remove('show'));
  $('#btnMoveConfirm').addEventListener('click', () => doMove(moveType, moveId, moveTargetId));
  $('#search').addEventListener('input', (e) => {
    state.q = e.target.value.trim();
    loadNotes();
  });
  $('#titleInput').addEventListener('input', markDirty);
  $('#editor').addEventListener('input', () => { markDirty(); updatePreview(); });
  $('#tagInput').addEventListener('input', markDirty);
  $('#btnBold').addEventListener('click', () => insertAtCursor('**', '**'));
  $('#btnItalic').addEventListener('click', () => insertAtCursor('*', '*'));
  $('#btnUnderline').addEventListener('click', () => insertAtCursor('{{u:1|', '}}'));
  $('#fontFamily').addEventListener('change', (e) => {
    if (e.target.value) applyStyle('f', e.target.value, '字体');
    e.target.value = '';
  });
  $('#fontSize').addEventListener('change', (e) => {
    if (e.target.value) applyStyle('s', e.target.value, '字号');
    e.target.value = '';
  });
  $('#fontColor').addEventListener('change', (e) => applyStyle('c', e.target.value, '颜色'));
  $('#colorSwatches').addEventListener('click', (e) => {
    const btn = e.target.closest('.color-swatch');
    if (btn) applyStyle('c', btn.dataset.color, '颜色');
  });
  $('#btnClearStyle').addEventListener('click', clearStyle);
  $('#btnNoteIcon').addEventListener('click', () => {
    if (!state.currentId) { toast(T('请先选择一篇笔记')); return; }
    openIconPicker('note', state.currentId);
  });
  $('#btnIconCancel').addEventListener('click', () => {
    $('#iconOverlay').classList.remove('show'); state.iconTarget = null;
  });
  $('#iconGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-icon]');
    if (btn) chooseIcon(btn.dataset.icon);
  });
  $('#headingLevel').addEventListener('change', (e) => {
    const n = Number(e.target.value);
    if (n) insertAtCursor('\n' + '#'.repeat(n) + ' ', '');
    e.target.value = '';
  });
  $('#listType').addEventListener('change', (e) => {
    const prefix = {
      ul: '\n- ', ol: '\n1. ', task: '\n- [ ] ', taskdone: '\n- [x] ', quote: '\n> ',
    }[e.target.value];
    if (prefix) insertAtCursor(prefix, '');
    e.target.value = '';
  });
  $('#btnCode').addEventListener('click', () => insertAtCursor('\n```\n', '\n```\n'));
  $('#btnLink').addEventListener('click', () => insertAtCursor('[', '](https://)'));
  $('#btnFind').addEventListener('click', openFind);
  $('#btnFindClose').addEventListener('click', () => $('#findOverlay').classList.remove('show'));
  $('#findText').addEventListener('input', refreshFindCount);
  $('#findText').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); gotoMatch(1); }
  });
  $('#findCase').addEventListener('change', refreshFindCount);
  $('#btnFindNext').addEventListener('click', () => gotoMatch(1));
  $('#btnFindPrev').addEventListener('click', () => gotoMatch(-1));
  $('#btnReplaceOne').addEventListener('click', replaceSelection);
  $('#btnReplaceAll').addEventListener('click', replaceAllMatches);
  $('#btnTable').addEventListener('click', () => $('#tableOverlay').classList.add('show'));
  $('#btnTableCancel').addEventListener('click', () => $('#tableOverlay').classList.remove('show'));
  $('#btnTableInsert').addEventListener('click', () => {
    insertTable(Number($('#tableRows').value), Number($('#tableCols').value));
    $('#tableOverlay').classList.remove('show');
    toast(T('表格已插入'));
  });
  $$('.segment button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $('#btnVersions').addEventListener('click', openVersions);
  $('#btnVersionClose').addEventListener('click', () => $('#versionOverlay').classList.remove('show'));
  $('#btnVersionRestore').addEventListener('click', async () => {
    if (!selectedVersionId) return;
    if (!confirm(T('确定把这篇笔记恢复到所选版本吗？恢复前会先备份当前内容。'))) return;
    try {
      const r = await api('/api/version/restore', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: selectedVersionId }),
      });
      $('#versionOverlay').classList.remove('show');
      await loadState(); await loadNotes();
      state.currentId = r.noteId;
      state.current = r.note;
      state.dirty = false;
      $('#titleInput').value = (r.note && r.note.title) || '';
      $('#editor').value = (r.note && r.note.content) || '';
      $('#saveStatus').textContent = T('已恢复');
      $('#saveStatus').classList.add('saved');
      updatePreview(); renderList();
      toast(T('已恢复，恢复前的内容也存成了历史版本'));
    } catch (e) { toast(T('恢复失败：') + e.message); }
  });
  $('#btnBackupCreate').addEventListener('click', async () => {
    try {
      const r = await api('/api/backup/create', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      });
      toast(T('已备份：{n}（{s} KB）', { n: r.name, s: Math.round(r.size / 1024) }));
    } catch (e) { toast(T('备份失败：') + e.message); }
  });
  $('#btnExport').addEventListener('click', () => {
    if (!state.currentId) { toast(T('请先选择一篇笔记')); return; }
    $('#exportOverlay').classList.add('show');
  });
  $('#btnExportCancel').addEventListener('click', () => $('#exportOverlay').classList.remove('show'));
  $('#btnExportRun').addEventListener('click', async () => {
    await flushSave();
    const fmt = document.querySelector('input[name="exportFormat"]:checked').value;
    location.href = '/api/export?id=' + encodeURIComponent(state.currentId) + '&format=' + fmt;
    $('#exportOverlay').classList.remove('show');
    toast(T('已开始下载'));
  });
  $('#btnDelete').addEventListener('click', () => deleteNoteById(state.currentId));

  $('#btnImport').addEventListener('click', () => $('#importOverlay').classList.add('show'));
  $('#btnImportCancel').addEventListener('click', () => $('#importOverlay').classList.remove('show'));
  $('#btnImportRun').addEventListener('click', async () => {
    const btn = $('#btnImportRun');
    const prog = $('#importProgress');
    const paths = $('#importPaths').value.split('\n').map((x) => x.trim()).filter(Boolean);
    if (!paths.length) { toast(T('请先填写要导入的文件或目录路径')); return; }
    btn.disabled = true; btn.textContent = T('导入中…');
    prog.hidden = false; prog.textContent = T('正在扫描文件…');
    const started = Date.now();
    // 轮询后端进度，避免大目录导入时看起来「卡住」
    const timer = setInterval(async () => {
      try {
        const p = await api('/api/import/progress');
        const secs = Math.round((Date.now() - started) / 1000);
        const detail = p.total
          ? T('已处理 {d}/{t}', { d: p.done, t: p.total }) + (p.phase ? '（' + T(p.phase) + '）' : '')
          : T('正在扫描文件…');
        if (p.running) {
          btn.textContent = T('导入中…') + ' ' + detail;
          prog.textContent = T('{p}，已用 {s} 秒', { p: detail, s: secs });
        } else {
          prog.textContent = T('正在写入笔记…已用 {s} 秒', { s: secs });
        }
      } catch (e) { /* 轮询失败忽略，不影响导入本身 */ }
    }, 900);
    try {
      const result = await api('/api/import/run', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paths,
          kind: $('#importKind').value,
          includeSiyuanHistory: $('#incSyHistory').checked,
          downloadImages: $('#impWebImg').checked,
        }),
      });
      $('#importOverlay').classList.remove('show');
      await loadState(); await loadNotes();
      const parts = [];
      if (result.siyuan) parts.push(T('{src} {n} 篇', { src: T('思源'), n: result.siyuan }));
      if (result.xmind) parts.push(T('{src} {n} 篇', { src: 'XMind', n: result.xmind }));
      if (result.other) parts.push(T('{src} {n} 篇', { src: T('其他笔记'), n: result.other }));
      let msg = T('导入完成：') + (parts.length ? parts.join(isEn() ? ', ' : '，') : T('没有识别到可导入的内容'));
      if ((result.unrecognized || []).length) {
        msg += T('（无法识别：') + result.unrecognized.join(isEn() ? ', ' : '、') + (isEn() ? ')' : '）');
      }
      if (result.truncated) {
        msg += T('（数量太多，只导入了前 5000 篇；建议按子文件夹分批导入）');
      }
      toast(msg);
    } catch (e) {
      toast(T('导入失败：') + e.message);
    } finally {
      clearInterval(timer);
      prog.hidden = true; prog.textContent = '';
      btn.disabled = false; btn.textContent = T('开始导入');
    }
  });
  $('#mindmapEditor').addEventListener('input', (e) => {
    const input = e.target.closest('.mm-node-input');
    if (!input || !state.mindmap) return;
    mindNodeAt(input.dataset.path).text = input.value;
    commitMindmap();
  });
  $('#mindmapEditor').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn || !state.mindmap) return;
    const node = mindNodeAt(btn.dataset.path);
    if (!node && btn.dataset.act !== 'open') return;
    if (btn.dataset.act === 'add') {
      node.children = node.children || [];
      node.children.push({ text: T('新节点'), children: [] });
      renderMindmapEditor(); commitMindmap();
    } else if (btn.dataset.act === 'del') {
      if (btn.dataset.path === '0') { toast(T('根节点不能删除')); return; }
      const parts = btn.dataset.path.split('.').map(Number);
      const parent = mindNodeAt(parts.slice(0, -1).join('.'));
      parent.children.splice(parts[parts.length - 1], 1);
      renderMindmapEditor(); commitMindmap();
    } else if (btn.dataset.act === 'link') {
      const options = state.notes.map((n, i) => (i + 1) + '. ' + n.title);
      const pick = prompt(T('输入要关联的笔记序号：') + '\n' + options.slice(0, 30).join('\n'), '');
      const idx = Number(pick) - 1;
      if (state.notes[idx]) {
        node.noteId = state.notes[idx].id;
        renderMindmapEditor(); commitMindmap();
        toast(T('已关联：') + state.notes[idx].title);
      }
    } else if (btn.dataset.act === 'open') {
      await selectNote(btn.dataset.id);
    }
  });
  $('#preview').addEventListener('click', (e) => {
    const g = e.target.closest('[data-note-id]');
    if (g) selectNote(g.dataset.noteId);
  });
  $('#btnHelp').addEventListener('click', () => $('#helpOverlay').classList.add('show'));
  $('#btnHelpClose').addEventListener('click', () => $('#helpOverlay').classList.remove('show'));
  $$('.overlay').forEach((el) => el.addEventListener('click', (e) => {
    if (e.target === el) el.classList.remove('show');
  }));
  document.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 'f') { e.preventDefault(); openFind(); }
    if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); saveCurrent(); }
    if (ctrl && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      newNote(state.filter === 'folder' ? state.filterValue : null);
    }
    if (ctrl && e.key.toLowerCase() === 'b' && document.activeElement === $('#editor')) {
      e.preventDefault(); insertAtCursor('**', '**');
    }
    if (e.key === 'Escape') $$('.overlay').forEach((el) => el.classList.remove('show'));
    // Alt+1 收起/展开左侧栏，Alt+2 收起/展开笔记列表
    if (e.altKey && !ctrl) {
      if (e.key === '1') { e.preventDefault(); togglePane('nav'); }
      if (e.key === '2') { e.preventDefault(); togglePane('list'); }
    }
  });
}

// 切换语言后重绘所有动态内容（静态文案由 i18n 模块处理）
function relang() {
  renderNav();
  renderList();
  if (state.current) {
    $('#btnNoteIcon').textContent = (state.current.icon || NOTE_ICONS[state.current.source] || '📝') + ' ' + T('图标');
    const folderName = (state.folders.find((f) => f.id === state.current.folder_id) || {}).name;
    $('#metaSource').textContent = T('来源：') + sourceLabel(state.current.source);
    $('#metaFolder').textContent = folderName ? T('文件夹：') + folderName
      : (state.current.folder ? T('目录：') + state.current.folder : '');
    $('#metaTime').textContent = T('更新：') + (state.current.updated_at || '').slice(0, 16).replace('T', ' ');
    $('#saveStatus').textContent = state.dirty ? T('未保存') : T('已保存');
  }
  if (state.mode === 'mindmap') renderMindmapEditor();
  updatePreview();
}
window.__relang = relang;

(async function init() {
  bind();
  applyPanes();
  renderQuickColors();
  try {
    await loadState();
    await loadNotes();
    if (state.notes.length) await selectNote(state.notes[0].id);
    setMode('split');
    if (window.I18N) I18N.apply();
  } catch (e) {
    $('#folders').innerHTML = '<div class="folder-empty">加载失败：' + escapeHtml(e.message) + '</div>';
  }
})();
