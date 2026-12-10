/* 知简笔记 · 中英文切换（无外部依赖）
 * 用法：
 *   I18N.T('新建笔记')            → 按当前语言返回文本，英文缺失时回落中文
 *   I18N.T('共 {n} 篇', {n: 3})   → 支持 {占位符} 替换
 *   I18N.set('en') / I18N.set('zh')
 * 静态 HTML 文案：自动遍历页面文本节点与 title / placeholder 属性翻译（原文缓存后可来回切换）。
 */
(function () {
  'use strict';

  var EN = {
    /* ---------- 侧栏 ---------- */
    '新建笔记': 'New note',
    '新建项目文件夹': 'New folder',
    '搜索标题或正文…': 'Search title or text…',
    '项目文件夹': 'FOLDERS',
    '标签': 'TAGS',
    '全部收起': 'Collapse all',
    '全部展开': 'Expand all',
    '导入笔记': 'Import',
    '使用帮助': 'Help',
    '全部笔记': 'All notes',
    '我的笔记': 'My notes',
    '思源导入': 'SiYuan',
    'XMind 导入': 'XMind',
    '其他导入': 'Other',
    '导入': 'Import',
    '原创': 'Original',
    '思源': 'SiYuan',
    '其他': 'Other',
    '暂无文件夹': 'No folders yet',
    '共 {n} 篇': '{n} note|{n} notes',
    '没有找到笔记': 'No notes found',
    '换个关键词，或新建一篇吧': 'Try another keyword, or create a new note.',
    '（空笔记）': '(empty note)',
    '无标题笔记': 'Untitled note',
    '无标题': 'Untitled',

    /* ---------- 目录菜单 ---------- */
    '展开文件夹': 'Expand folder',
    '收起文件夹': 'Collapse folder',
    '更多操作': 'More actions',
    '重命名笔记': 'Rename note',
    '删除笔记': 'Delete note',
    '🔖 设置图标': '🔖 Set icon',
    '↗️ 移动到文件夹': '↗️ Move to folder',
    '🗑️ 删除笔记': '🗑️ Delete note',
    '修改笔记标题：': 'Rename note:',
    '标题不能为空': 'Title cannot be empty',
    '+ 新建笔记': '+ New note',
    '+ 新建项目文件夹': '+ New folder',
    '微软雅黑': 'Microsoft YaHei',
    '宋体': 'SimSun',
    '黑体': 'SimHei',
    '楷体': 'KaiTi',
    '切换为中文界面': 'Switch to Chinese',
    '切换为英文界面': 'Switch to English',
    '同时下载笔记里的网络图片（默认关闭：不联网更快，外链图片保留原地址）':
      'Also download external images in notes (off by default — faster, links are kept)',
    '正在扫描文件…': 'Scanning files…',
    '已处理 {d}/{t}': '{d}/{t} processed',
    '{p}，已用 {s} 秒': '{p} · {s}s elapsed',
    '正在写入笔记…已用 {s} 秒': 'Writing notes… {s}s elapsed',
    '扫描中': 'Scanning',
    '解析文档': 'reading documents',
    '解析思维导图': 'reading mind maps',
    '思源笔记': 'SiYuan notes',
    '（数量太多，只导入了前 5000 篇；建议按子文件夹分批导入）':
      ' (too many items — only the first 5000 were imported; import subfolders in batches)',
    '立即完整备份数据库': 'Back up the whole database now',
    '＋ 新建子文件夹': '＋ New subfolder',
    '新建子文件夹': 'New subfolder',
    '📝 新建笔记': '📝 New note',
    '在此文件夹新建笔记': 'New note in this folder',
    '✏️ 重命名': '✏️ Rename',
    '重命名文件夹': 'Rename folder',
    '🎨 设置图标': '🎨 Set icon',
    '设置文件夹图标': 'Set folder icon',
    '↗️ 移动文件夹': '↗️ Move folder',
    '移动文件夹': 'Move folder',
    '🗑️ 删除文件夹': '🗑️ Delete folder',
    '删除文件夹': 'Delete folder',
    '移动到文件夹': 'Move to folder',
    '移至…': 'Move',
    '移': 'Move',

    /* ---------- 编辑区 ---------- */
    '🔖 图标': '🔖 Icon',
    '图标': 'Icon',
    '编辑': 'Edit',
    '分屏': 'Split',
    '预览': 'Preview',
    '脑图': 'Mind map',
    '🕗 历史版本': '🕗 Versions',
    '历史版本': 'Version history',
    '导出': 'Export',
    '删除': 'Delete',
    '字体': 'Font',
    '字号': 'Size',
    '颜色': 'Color',
    '更多': 'Custom',
    '标题': 'Heading',
    '列表': 'List',
    '代码': 'Code',
    '链接': 'Link',
    '表格': 'Table',
    '查找替换': 'Find & replace',
    '清除样式': 'Clear style',
    '☰ 侧栏': '☰ Panes',
    '☰ 列表': '☰ List',
    '无标题笔记（标题）': 'Untitled note',
    '在这里写笔记，支持 Markdown…': 'Write here, Markdown supported…',
    '用逗号分隔，例如：网络, 安全': 'Comma separated, e.g. network',
    '来源：—': 'Source: —',
    '来源：': 'Source: ',
    '文件夹：': 'Folder: ',
    '目录：': 'Path: ',
    '更新：': 'Updated: ',
    '已保存': 'Saved',
    '保存中…': 'Saving…',
    '保存失败：': 'Save failed: ',
    '未保存': 'Unsaved',
    '已收起': 'Collapsed',
    '已展开': 'Expanded',
    '左侧栏': 'sidebar',
    '笔记列表': 'note list',
    '收起左侧栏（Alt+1）': 'Collapse sidebar (Alt+1)',
    '展开左侧栏（Alt+1）': 'Expand sidebar (Alt+1)',
    '收起笔记列表（Alt+2）': 'Collapse note list (Alt+2)',
    '展开笔记列表（Alt+2）': 'Expand note list (Alt+2)',
    '收起左侧栏': 'Collapse sidebar',
    '收起笔记列表': 'Collapse note list',

    /* ---------- 导入弹窗 ---------- */
    '导入已有笔记': 'Import existing notes',
    '支持思源工作库、XMind 脑图，以及 Markdown / TXT / HTML / DOCX / CSV 等常见笔记文件，可自动识别类型。导入只读取源文件，不会修改原文件；重复导入会更新同一篇笔记，不会产生副本。':
      'Works with SiYuan workspaces, XMind mind maps and common note files (Markdown / TXT / HTML / DOCX / CSV). File type is detected automatically. Import only reads the source files; re-importing updates the same note instead of creating a copy.',
    '文件或目录路径（每行一个）': 'File or folder paths (one per line)',
    '导入类型': 'Import type',
    '自动识别（推荐）': 'Auto detect (recommended)',
    '思源笔记工作库': 'SiYuan workspace',
    'XMind 脑图': 'XMind mind map',
    '其他文档（md / txt / html / docx / csv）': 'Other documents (md / txt / html / docx / csv)',
    '同时导入思源历史版本（单独放在「思源历史版本」笔记本）': 'Also import SiYuan history (stored in a separate notebook)',
    '导入后的笔记全部可编辑：打开笔记直接改标题、正文和标签，修改会自动保存到本地数据库。原文件不会被改动。':
      'Imported notes are fully editable: open one and change its title, content and tags — changes are saved to the local database. Source files are never modified.',
    '取消': 'Cancel',
    '开始导入': 'Start import',
    '请先填写要导入的文件或目录路径': 'Please enter at least one file or folder path',
    '导入中…': 'Importing…',
    '导入完成：': 'Import finished: ',
    '没有识别到可导入的内容': 'Nothing importable was found',
    '（无法识别：': ' (not recognized: ',
    '导入失败：': 'Import failed: ',
    '思源 ': 'SiYuan ',
    '其他笔记 ': 'Other notes ',

    /* ---------- 导出弹窗 ---------- */
    '导出当前笔记': 'Export current note',
    '按需要选择笔记格式或思维导图格式，全部在本地生成。': 'Pick a note format or a mind map format — everything is generated locally.',
    '笔记 · Markdown（.md，可保留文字样式）': 'Note · Markdown (.md, keeps text styles)',
    '笔记 · 纯文本（.txt）': 'Note · plain text (.txt)',
    '思维导图 · 数据（.json）': 'Mind map · data (.json)',
    '思维导图 · 图片（.svg）': 'Mind map · image (.svg)',
    '思维导图 · XMind（.xmind）': 'Mind map · XMind (.xmind)',
    '下载': 'Download',

    /* ---------- 图标弹窗 ---------- */
    '选择图标': 'Choose an icon',
    '选择一个图标用于区分项目或笔记。': 'Pick an icon to tell folders and notes apart.',
    '选择项目文件夹图标，设置后会立即保存。': 'Pick an icon for this folder — saved immediately.',
    '选择这篇笔记的图标，设置后会立即保存。': 'Pick an icon for this note — saved immediately.',
    '图标已更新': 'Icon updated',

    /* ---------- 查找替换 ---------- */
    '在当前笔记正文中查找；可逐个替换或一键全部替换。': 'Search inside the current note; replace one at a time or all at once.',
    '查找': 'Find',
    '替换为': 'Replace with',
    '输入要查找的文字': 'Text to find',
    '留空表示删除查找到的文字': 'Leave empty to delete matches',
    '区分大小写': 'Match case',
    '输入查找内容后显示匹配数': 'Enter something to see the match count',
    '上一个': 'Previous',
    '下一个': 'Next',
    '替换': 'Replace',
    '全部替换': 'Replace all',
    '关闭': 'Close',
    '请先输入查找内容': 'Please enter something to find',
    '没有找到匹配内容': 'No matches',
    '已替换 {n} 处': 'Replaced {n}',
    '{n} 处匹配，当前第 {i} 处': '{n} matches, current #{i}',
    '{n} 处匹配': '{n} match|{n} matches',
    '读取失败：': 'Read failed: ',

    /* ---------- 插入表格 ---------- */
    '插入表格': 'Insert table',
    '选择行数和列数，在光标处插入 Markdown 表格。': 'Choose rows and columns to insert a Markdown table at the cursor.',
    '列数': 'Columns',
    '行数': 'Rows',
    '插入': 'Insert',
    '表格已插入': 'Table inserted',

    /* ---------- 移动弹窗 ---------- */
    '选择目标文件夹，也可直接拖拽笔记或文件夹到左侧目录树上。': 'Pick a destination folder, or drag notes/folders onto the tree on the left.',
    '📁 顶层（未分类）': '📁 Top level (uncategorized)',
    '移动到这里': 'Move here',
    '不能移动到自己的子文件夹下': 'Cannot move a folder into its own subfolder',
    '已移动': 'Moved',
    '移动失败：': 'Move failed: ',
    '请先选择一篇笔记': 'Select a note first',
    '也可直接拖到左侧目录树上。': 'You can also drag it onto the tree on the left.',
    '其子文件夹和笔记会一起移动。': 'Its subfolders and notes move with it.',

    /* ---------- 历史版本 ---------- */
    '每次修改、重新导入或删除前，都会自动保存一份当时的内容。选中任意版本即可恢复。':
      'Before every edit, re-import or delete, the current content is saved automatically. Pick any version to restore it.',
    '版本统计加载中…': 'Loading version stats…',
    '立即备份数据库': 'Back up database now',
    '加载中…': 'Loading…',
    '点击左侧版本查看当时内容': 'Pick a version on the left to see its content',
    '恢复到选中版本': 'Restore selected version',
    '本篇 {n} 个版本 · 全库共 {total} 个版本（覆盖 {notes} 篇笔记）':
      '{n} version here · {total} in total (covering {notes} notes)|{n} versions here · {total} in total (covering {notes} notes)',
    '暂无历史版本': 'No versions yet',
    '自动保存': 'autosave',
    '（当时内容为空）': '(content was empty)',
    '确定把这篇笔记恢复到所选版本吗？恢复前会先备份当前内容。':
      'Restore this note to the selected version? The current content will be backed up first.',
    '已恢复': 'Restored',
    '已恢复，恢复前的内容也存成了历史版本': 'Restored — the previous content was kept as a version',
    '恢复失败：': 'Restore failed: ',
    '已备份：': 'Backed up: ',
    '备份失败：': 'Backup failed: ',

    /* ---------- 其它提示 ---------- */
    '确定删除这篇笔记吗？此操作不可撤销。': 'Delete this note? This cannot be undone.',
    '已删除': 'Deleted',
    '删除失败：': 'Delete failed: ',
    '删除该文件夹？里面的笔记会移动到上级文件夹（根目录则留在顶层）。':
      'Delete this folder? Its notes will move to the parent folder (or to the top level).',
    '文件夹已删除': 'Folder deleted',
    '请输入文件夹名称：': 'Folder name:',
    '文件夹已创建': 'Folder created',
    '修改文件夹名称：': 'Rename folder:',
    '文件夹名称不能为空': 'Folder name cannot be empty',
    '同一级下已有同名文件夹，换一个名称吧': 'A folder with this name already exists here — pick another name',
    '已重命名为「{n}」': 'Renamed to “{n}”',
    '重命名失败：': 'Rename failed: ',
    '已开始下载': 'Download started',
    '请求失败': 'Request failed',
    '已应用': 'Applied',
    '请先选中文字，或把光标放到文字上': 'Select some text first, or place the cursor in a word',
    '请逐行选中文字设置样式': 'Select text line by line to apply styles',
    '请先选中带样式的文字': 'Select the styled text first',
    '样式已清除': 'Style cleared',
    '表头': 'Header',
    '未命名思维导图': 'Untitled mind map',
    '未命名': 'Untitled',
    '暂无思维导图': 'No mind map yet',
    '🧠 思维导图（修改后自动写回正文，与大纲联动）': '🧠 Mind map (writes back to the note, synced with the outline)',
    '＋': '＋',
    '新节点': 'New node',
    '根节点不能删除': 'The root node cannot be deleted',
    '已关联：': 'Linked: ',
    '🔗 打开笔记': '🔗 Open note',
    '🔗 关联笔记': '🔗 Link note',
    '新建子节点': 'Add child node',
    '删除节点': 'Delete node',
    '（空）': '(empty)',

    /* ---------- 帮助 ---------- */
    '使用帮助': 'Help',
    '知简笔记是一款完全运行在本地的轻量知识库，数据只保存在这台电脑上。':
      'Zhijian Notes is a lightweight, fully local knowledge base — your data never leaves this computer.',
    '知道了': 'Got it',
    '如 Git 未配置身份，先执行 git config 再提交。': 'Configure git identity before committing.',
    '中文': '中文',
    'English': 'English',
    '切换界面语言（中文 / English）': 'Switch language (中文 / English)',

    /* ---------- 补充：动态文案与提示 ---------- */
    '文件夹': 'Folder',
    '其他笔记': 'Other notes',
    '加载失败：': 'Load failed: ',
    '《{n}》将移动到所选文件夹；': '“{n}” will be moved to the selected folder. ',
    '《{n}》的每次修改、重新导入或删除前，都会自动保存当时的完整内容。选中任意版本即可恢复。':
      '“{n}” — the full content is saved before every edit, re-import or delete. Pick any version to restore it.',
    '{n} 字': '{n} char|{n} chars',
    '{l}已应用': '{l} applied',
    '已备份：{n}（{s} KB）': 'Backed up: {n} ({s} KB)',
    '{src} {n} 篇': '{src}: {n}',
    '输入要关联的笔记序号：': 'Number of the note to link:',
    '打开笔记': 'Open note',
    '关联笔记': 'Link note',

    /* ---------- 工具栏提示与下拉项 ---------- */
    '设置笔记图标': 'Set note icon',
    '查看并恢复历史版本': 'View and restore versions',
    '导出当前笔记': 'Export current note',
    '删除当前笔记': 'Delete current note',
    '加粗选中文字 Ctrl+B': 'Bold (Ctrl+B)',
    '斜体选中文字 Ctrl+I': 'Italic (Ctrl+I)',
    '下划线选中文字': 'Underline',
    '字体（先选中文字）': 'Font (select text first)',
    '字号（先选中文字）': 'Font size (select text first)',
    '更多颜色（先选中文字）': 'More colours (select text first)',
    '插入标题': 'Insert heading',
    '插入列表': 'Insert list',
    '代码块': 'Code block',
    '查找替换 Ctrl+F': 'Find & replace (Ctrl+F)',
    '清除选中文字的样式': 'Clear text style',
    'H1 一级': 'H1', 'H2 二级': 'H2', 'H3 三级': 'H3',
    'H4 四级': 'H4', 'H5 五级': 'H5', 'H6 六级': 'H6',
    '• 无序': '• Bullet', '1. 有序': '1. Numbered', '☑ 任务': '☑ Task',
    '☑ 已完成': '☑ Done', '❝ 引用': '❝ Quote',
    '展开或收起所有文件夹': 'Expand or collapse all folders',
    '收起或展开左侧栏': 'Collapse or expand sidebar',
    '收起或展开笔记列表': 'Collapse or expand note list'
  };

  var PATTERNS = [
    [/^共 1 篇$/, '1 note'],
    [/^共 (\d+) 篇$/, '$1 notes'],
    [/^1 处匹配$/, '1 match'],
    [/^1 字$/, '1 char'],
    [/^来源：(.*)$/, 'Source: $1'],
    [/^文件夹：(.*)$/, 'Folder: $1'],
    [/^目录：(.*)$/, 'Path: $1'],
    [/^更新：(.*)$/, 'Updated: $1'],
    [/^本篇 (\d+) 个版本 · 全库共 (\d+) 个版本（覆盖 (\d+) 篇笔记）$/, '$1 versions here · $2 in total (covering $3 notes)'],
    [/^已重命名为「(.*)」$/, 'Renamed to “$1”'],
    [/^(\d+) 处匹配，当前第 (\d+) 处$/, '$1 matches, current #$2'],
    [/^(\d+) 处匹配$/, '$1 matches'],
    [/^已替换 (\d+) 处$/, 'Replaced $1'],
    [/^（无法识别：(.*)$/, ' (not recognized: $1'],
    [/^已备份：(.*)$/, 'Backed up: $1'],
    [/^已关联：(.*)$/, 'Linked: $1'],
    [/^(\d+) 字$/, '$1 chars']
  ];

  var state = { lang: 'zh' };
  try {
    var saved = localStorage.getItem('zhijian.lang');
    if (saved === 'en' || saved === 'zh') state.lang = saved;
  } catch (e) { /* 忽略 */ }

  function exact(s) {
    if (Object.prototype.hasOwnProperty.call(EN, s)) return EN[s];
    for (var i = 0; i < PATTERNS.length; i++) {
      var m = s.match(PATTERNS[i][0]);
      if (m) return s.replace(PATTERNS[i][0], PATTERNS[i][1]);
    }
    return null;
  }

  function T(s, vars) {
    var out = s == null ? '' : String(s);
    if (state.lang === 'en') {
      var hit = exact(out);
      if (hit != null) out = hit;
    }
    if (vars) {
      Object.keys(vars).forEach(function (k) {
        out = out.split('{' + k + '}').join(vars[k]);
      });
      // 英文单复数：「单数|复数」按 n 取其一
      if (out.indexOf('|') !== -1 && vars.n !== undefined) {
        var parts = out.split('|');
        out = Number(vars.n) === 1 ? parts[0] : parts[parts.length - 1];
      }
    }
    return out;
  }

  /* ---- 静态 DOM 翻译：缓存原文，支持中英来回切换 ---- */
  var origText = new WeakMap();
  var origAttr = new WeakMap();
  var ATTRS = ['title', 'placeholder', 'aria-label'];

  function translateTextNodes(root) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var node;
    while ((node = walker.nextNode())) {
      var parent = node.parentNode;
      if (parent && /^(SCRIPT|STYLE)$/.test(parent.nodeName)) continue;
      var raw = node.nodeValue;
      if (!raw || !raw.trim()) continue;
      if (!origText.has(node)) origText.set(node, raw);
      var zh = origText.get(node);
      var lead = zh.match(/^\s*/)[0];
      var tail = zh.match(/\s*$/)[0];
      var core = zh.trim();
      var out = state.lang === 'en' ? T(core) : core;
      var next = lead + out + tail;
      if (node.nodeValue !== next) node.nodeValue = next;
    }
  }

  function translateAttrs(root) {
    var els = root.querySelectorAll('*');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var store = origAttr.get(el);
      if (!store) { store = {}; origAttr.set(el, store); }
      for (var j = 0; j < ATTRS.length; j++) {
        var name = ATTRS[j];
        if (!el.hasAttribute(name)) continue;
        if (!(name in store)) store[name] = el.getAttribute(name);
        var zh = store[name];
        if (!zh || !zh.trim()) continue;
        var out = state.lang === 'en' ? T(zh) : zh;
        if (el.getAttribute(name) !== out) el.setAttribute(name, out);
      }
    }
  }

  function apply(root) {
    var scope = root || document.body;
    if (!scope) return;
    translateTextNodes(scope);
    translateAttrs(scope);
    document.documentElement.lang = state.lang === 'en' ? 'en' : 'zh-CN';
    document.title = state.lang === 'en'
      ? 'Zhijian Notes · Local KB'
      : '知简笔记 · 本地知识库';
    var btn = document.getElementById('btnLang');
    if (btn) {
      // 按钮显示「可切换到的语言」
      btn.textContent = state.lang === 'en' ? '🌐 中' : '🌐 EN';
      btn.title = T(state.lang === 'en' ? '切换为中文界面' : '切换为英文界面');
    }
  }

  function set(lang) {
    state.lang = lang === 'en' ? 'en' : 'zh';
    try { localStorage.setItem('zhijian.lang', state.lang); } catch (e) { /* 忽略 */ }
    if (typeof window.__relang === 'function') {
      try { window.__relang(); } catch (e) { /* 忽略 */ }
    }
    apply();
  }

  window.I18N = {
    T: T,
    apply: apply,
    set: set,
    get lang() { return state.lang; },
    isEn: function () { return state.lang === 'en'; },
    dict: EN
  };
})();
