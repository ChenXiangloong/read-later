/* Read Later — 极简文字流
   数据由 scripts/sync_feishu.py 生成到 data/library.json */

const TABS = [
  { key: 'all', label: '全部' },
  { key: 'article', label: '文章' },
  { key: 'video', label: '视频' },
  { key: 'podcast', label: '播客' },
  { key: 'site', label: '网站' },
];

// 平台图标：值对应 index.html 里 <symbol id="i-xxx"> 的 id
const LOGOS = {
  '公众号': 'wechat',
  'YouTube': 'youtube',
  '小宇宙': 'cosmos',
  'Substack': 'substack',
  '小红书': 'xiaohongshu',
  'GitHub': 'github',
  'Bilibili': 'bilibili',
  'TikTok': 'tiktok',
  '知乎': 'zhihu',
  'X': 'x',
  'App 链接': 'app',
};

// 少数平台用现成的位图图标（官方 favicon，自带品牌配色）
const IMG_LOGOS = {
  '豆瓣': { src: './assets/icons/douban.png', key: 'douban' },
};

// App 链接按自定义 scheme 认平台，比如微信读书用微信的图标
const SCHEME_LOGOS = {
  weread: 'wechat',
};

// 只放行 http(s) 和已知的 App 自定义 scheme，避免 javascript: 之类伪协议
const HTTP_URL = /^https?:\/\//i;
const APP_URL = /^(weread|bilibili|xhs|xiaohongshu|obsidian|notion|raycast|zotero|marginnote|things|bear|craft):/i;

function linkAttrs(url) {
  const u = url || '';
  if (HTTP_URL.test(u)) return ` href="${esc(u)}" target="_blank" rel="noopener noreferrer"`;
  if (APP_URL.test(u)) return ` href="${esc(u)}"`;
  return '';
}

const state = { tab: 'all', tag: '', status: 'all', q: '', sort: 'desc' };
let library = { items: [], counts: {}, generatedAt: '' };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

/* ── 地址栏状态 ───────────────────────── */

function readHash() {
  const params = new URLSearchParams(location.hash.replace(/^#\/?/, ''));
  const tab = params.get('tab');
  if (TABS.some((t) => t.key === tab)) state.tab = tab;
  state.tag = params.get('tag') || '';
  state.status = params.get('status') || 'all';
  state.q = params.get('q') || '';
  state.sort = params.get('sort') === 'asc' ? 'asc' : 'desc';
  $('q').value = state.q;
}

function writeHash() {
  const params = new URLSearchParams();
  if (state.tab !== 'all') params.set('tab', state.tab);
  if (state.tag) params.set('tag', state.tag);
  if (state.status !== 'all') params.set('status', state.status);
  if (state.q) params.set('q', state.q);
  if (state.sort !== 'desc') params.set('sort', state.sort);
  const next = params.toString() ? `#${params.toString()}` : location.pathname;
  history.replaceState(null, '', next);
}

/* ── 工具 ─────────────────────────────── */

const maxYear = () => {
  const years = library.items.map((i) => (i.savedAt || '').slice(0, 4)).filter(Boolean);
  return years.sort().pop() || '';
};

function shortDate(savedAt) {
  if (!savedAt) return '';
  const [date] = savedAt.split(' ');
  const [y, m, d] = date.split('-');
  return y === maxYear() ? `${m}/${d}` : `${y}/${m}`;
}

function groupLabel(savedAt) {
  if (!savedAt) return '收藏夹入口';
  const [y, m] = savedAt.split(' ')[0].split('-');
  return `${y} · ${m}`;
}

function hostOf(item) {
  const host = (item.host || '').replace(/^www\./i, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host) ? host : '';
}

// 平台用内嵌 SVG 图标；普通网站用站点 favicon，取不到时退回首字母
function markHTML(item) {
  const imgLogo = IMG_LOGOS[item.platform];
  if (imgLogo) {
    return `<span class="mark" data-p="${imgLogo.key}" aria-hidden="true">` +
      `<img class="fav" src="${esc(imgLogo.src)}" alt="" width="32" height="32"></span>`;
  }

  const scheme = (item.url || '').match(/^([a-z][a-z0-9+.-]*):/i);
  const logo = (scheme && SCHEME_LOGOS[scheme[1].toLowerCase()]) || LOGOS[item.platform];
  if (logo) {
    return `<span class="mark" data-p="${logo}" aria-hidden="true">` +
      `<svg class="logo"><use href="#i-${logo}"></use></svg></span>`;
  }

  const host = hostOf(item);
  const glyph = `<span class="glyph">${esc((item.platform || host || '??').slice(0, 2).toUpperCase())}</span>`;
  if (!host) return `<span class="mark" aria-hidden="true">${glyph}</span>`;

  return `<span class="mark" aria-hidden="true">` +
    `<img class="fav" src="https://favicon.im/${esc(host)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` +
    `${glyph}</span>`;
}

/* ── 渲染：分类与筛选 ─────────────────── */

function renderTabs() {
  $('tabs').innerHTML = TABS.map((t) => {
    const count = t.key === 'all' ? library.items.length : (library.counts[t.key] || 0);
    return `<button class="tab" type="button" role="tab" data-tab="${t.key}"
      aria-selected="${state.tab === t.key}">${t.label}<i>${count}</i></button>`;
  }).join('');
}

function statusOptions() {
  const c = library.counts;
  return [
    { key: 'all', label: '全部' },
    { key: 'todo', label: '待读', count: c.todo },
    { key: 'doing', label: '在读', count: library.items.filter((i) => i.state === 'doing').length },
    { key: 'done', label: '已读', count: c.done },
    { key: 'starred', label: '★ 收藏', count: c.starred },
  ].filter((o) => o.count !== 0);
}

function renderStatusChips() {
  const wrap = $('status-chips');
  // 网站类没有阅读状态，该行筛选无意义
  wrap.hidden = state.tab === 'site';
  wrap.innerHTML = statusOptions().map((o) => `
    <button class="chip" type="button" data-status="${o.key}"
      aria-pressed="${state.status === o.key}">${o.label}${o.count ? `<em>${o.count}</em>` : ''}</button>
  `).join('');
}

function tagList() {
  const map = new Map();
  for (const item of library.items) {
    for (const tag of item.tags) map.set(tag, (map.get(tag) || 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

function renderTagChips() {
  const wrap = $('tag-chips');
  // 网站类不带标签，标签筛选在该分类下只会得到空结果
  wrap.hidden = state.tab === 'site';
  wrap.innerHTML = tagList().map(([tag, count]) => `
    <button class="chip" type="button" data-tag="${esc(tag)}"
      aria-pressed="${state.tag === tag}">${esc(tag)}<em>${count}</em></button>
  `).join('');
}

/* ── 渲染：列表 ───────────────────────── */

function filtered() {
  const q = state.q.trim().toLowerCase();
  const rows = library.items.filter((item) => {
    if (state.tab !== 'all' && item.group !== state.tab) return false;
    if (state.tag && !item.tags.includes(state.tag)) return false;
    if (state.status === 'starred' && !item.starred) return false;
    if (state.status !== 'all' && state.status !== 'starred' && item.state !== state.status) return false;
    if (!q) return true;
    return [item.title, item.source, item.note, item.platform, item.kind, item.tags.join(' '), item.url]
      .join(' ').toLowerCase().includes(q);
  });

  rows.sort((a, b) => {
    const x = a.savedAt || '';
    const y = b.savedAt || '';
    // 无保存时间的条目（网站）按飞书表格行号排，保持你在表里的顺序
    if (!x && !y) return (a.pos || 0) - (b.pos || 0);
    if (!x) return 1;
    if (!y) return -1;
    return state.sort === 'asc' ? x.localeCompare(y) : y.localeCompare(x);
  });
  return rows;
}

function rowHTML(item) {
  const attrs = linkAttrs(item.url);
  const tag = attrs ? 'a' : 'div';
  const meta = [
    item.source ? `<span class="src">${esc(item.source)}</span>` : '',
    item.group === 'site'
      ? `<span>${esc(item.host || '收藏夹')}</span>`
      : (item.kind ? `<span>${esc(item.kind)}</span>` : ''),
    item.savedAt ? `<time datetime="${esc(item.savedAt.replace(' ', 'T'))}">${shortDate(item.savedAt)}</time>` : '',
    item.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join(''),
  ].filter(Boolean).join('<span class="dot">·</span>');

  const star = item.starred ? '<span class="star" title="已收藏">★</span>' : '';

  const flag = item.state === 'doing'
    ? '<span class="doing">在读</span>'
    : item.state === 'done'
      ? '已读'
      : '';

  return `<${tag} class="row${item.state === 'done' ? ' is-done' : ''}"${attrs}>
    ${markHTML(item)}
    <div class="body">
      <span class="title">${esc(item.title)}${star}</span>
      <p class="meta">${meta}</p>
      ${item.note ? `<p class="note">${esc(item.note)}</p>` : ''}
    </div>
    <span class="flag">${flag}</span>
  </${tag}>`;
}

function renderList() {
  const rows = filtered();
  let html = '';
  let lastGroup = null;

  for (const item of rows) {
    const group = groupLabel(item.savedAt);
    if (group !== lastGroup) {
      html += `<h2 class="group-head">${esc(group)}</h2>`;
      lastGroup = group;
    }
    html += rowHTML(item);
  }

  $('list').innerHTML = html;
  $('empty').hidden = rows.length > 0;
  $('result-count').textContent = `${rows.length} / ${library.items.length} 条`;
  $('sort').textContent = state.sort === 'desc' ? '最新在前 ↓' : '最早在前 ↑';
}

function renderAll() {
  renderTabs();
  renderStatusChips();
  renderTagChips();
  renderList();
}

/* ── 事件 ─────────────────────────────── */

function bind() {
  // favicon 加载失败就移除图片，露出底下的首字母
  $('list').addEventListener('error', (e) => {
    if (e.target instanceof HTMLImageElement && e.target.classList.contains('fav')) e.target.remove();
  }, true);

  $('tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    state.tab = btn.dataset.tab;
    writeHash();
    renderTabs();
    renderStatusChips();
    renderTagChips();
    renderList();
  });

  $('status-chips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-status]');
    if (!btn) return;
    state.status = btn.dataset.status;
    writeHash();
    renderStatusChips();
    renderList();
  });

  $('tag-chips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tag]');
    if (!btn) return;
    const tag = btn.dataset.tag;
    state.tag = state.tag === tag ? '' : tag;
    writeHash();
    renderTagChips();
    renderList();
  });

  let timer;
  $('q').addEventListener('input', (e) => {
    clearTimeout(timer);
    const value = e.target.value;
    timer = setTimeout(() => {
      state.q = value;
      writeHash();
      renderList();
    }, 120);
  });

  $('sort').addEventListener('click', () => {
    state.sort = state.sort === 'desc' ? 'asc' : 'desc';
    writeHash();
    renderList();
  });

  $('reset').addEventListener('click', () => {
    state.status = 'all';
    state.tag = '';
    state.q = '';
    $('q').value = '';
    writeHash();
    renderStatusChips();
    renderTagChips();
    renderList();
  });

  $('theme').addEventListener('click', () => {
    const isDark = document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;
    const next = isDark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('rl-theme', next);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== $('q')) {
      e.preventDefault();
      $('q').focus();
    } else if (e.key === 'Escape' && document.activeElement === $('q')) {
      $('q').value = '';
      state.q = '';
      writeHash();
      renderList();
      $('q').blur();
    }
  });

  window.addEventListener('hashchange', () => {
    readHash();
    renderAll();
  });
}

/* ── 启动 ─────────────────────────────── */

async function boot() {
  const saved = localStorage.getItem('rl-theme');
  if (saved) document.documentElement.dataset.theme = saved;

  try {
    const res = await fetch('./data/library.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    library = await res.json();
  } catch (err) {
    $('tagline').textContent = '数据载入失败：请用本地服务器打开（python3 -m http.server）';
    $('list').innerHTML = `<p class="empty" style="padding-left:0">library.json 读取失败（${esc(err.message)}）。<br>
      直接双击 index.html 会被浏览器的跨域策略拦住，请在项目根目录执行
      <code>python3 -m http.server 8000</code> 后访问 http://localhost:8000 。</p>`;
    return;
  }

  const c = library.counts;
  $('tagline').innerHTML = `<b>${c.total}</b> 条收藏 · 待读 ${c.todo} · 更新于 ${esc(library.generatedAt)}`;
  $('stamp').innerHTML = `最后同步 ${esc(library.generatedAt)} · 共 ${c.total} 条 · ` +
    `<a href="${esc(library.source)}" target="_blank" rel="noopener noreferrer">飞书原表</a>`;

  readHash();
  renderAll();
  bind();
}

boot();
