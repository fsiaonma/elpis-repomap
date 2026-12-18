(function () {
  // Share the same localStorage key as app/pages/dashboard/report/i18n.js
  // so language switches stay in sync between the list and opened reports.
  const STORAGE_KEY = 'repomap.language';
  const LEGACY_SITE_KEY = 'repomap.site.lang';
  const DATA_URL = 'gallery/gallery.json';

  const MESSAGES = {
    en: {
      home: 'Back to analyses list',
      title: 'Analyses',
      subtitle: 'Onboarding reports you can verify: every arrow cites a line of code, every setup step shows where it was read.',
      'col.repo': 'Repository',
      'col.source': 'Source',
      'col.commit': 'Commit',
      'col.status': 'Status',
      'col.detail': 'Detail',
      'col.created': 'Created',
      'col.actions': 'Actions',
      'source.github': 'GitHub',
      'source.local': 'Local folder',
      'status.done': 'done',
      open: 'Open',
      loading: 'Loading analyses…',
      empty: 'No analyses yet.',
      error: 'Failed to load analyses list.',
      total: (n) => `Total ${n}`,
    },
    zh: {
      home: '返回分析列表',
      title: '分析列表',
      subtitle: '可核对的代码上手报告：每条连线都标明代码行，每步启动命令都说明出处。',
      'col.repo': '仓库',
      'col.source': '来源',
      'col.commit': '提交',
      'col.status': '状态',
      'col.detail': '详情',
      'col.created': '创建时间',
      'col.actions': '操作',
      'source.github': 'GitHub',
      'source.local': '本机目录',
      'status.done': '已完成',
      open: '打开',
      loading: '正在加载分析列表…',
      empty: '暂无分析记录。',
      error: '加载分析列表失败。',
      total: (n) => `共 ${n} 条`,
    },
  };

  const TIME_FORMATS = {
    en: new Intl.DateTimeFormat('en', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }),
    zh: new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }),
  };

  let currentLang = readInitialLang();
  let rows = null; // null while loading, array when loaded
  let loadFailed = false;

  function readInitialLang() {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY) || window.localStorage.getItem(LEGACY_SITE_KEY);
      if (stored === 'zh' || stored === 'en') return stored;
    } catch (_) {
      /* ignore */
    }
    return 'en';
  }

  function t(key) {
    const dict = MESSAGES[currentLang] || MESSAGES.en;
    return dict[key] !== undefined ? dict[key] : key;
  }

  function formatTime(iso) {
    if (!iso) return '-';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return (TIME_FORMATS[currentLang] || TIME_FORMATS.en).format(date);
  }

  function escapeHtml(text) {
    return String(text)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  function applyStaticText() {
    document.documentElement.lang = currentLang === 'zh' ? 'zh-CN' : 'en';
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    const brandLink = document.getElementById('brand-link');
    if (brandLink) {
      brandLink.setAttribute('aria-label', t('home'));
    }
    const crumbHere = document.getElementById('crumb-here');
    if (crumbHere) {
      crumbHere.setAttribute('title', t('title'));
    }
    document.querySelectorAll('.lang-switch .option').forEach((btn) => {
      const active = btn.dataset.lang === currentLang;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function renderTable() {
    const tbody = document.getElementById('analysis-tbody');
    const footer = document.getElementById('table-footer');
    if (!tbody || !footer) return;

    if (loadFailed) {
      tbody.innerHTML = `<tr class="table-empty"><td colspan="7">${escapeHtml(t('error'))}</td></tr>`;
      footer.hidden = true;
      return;
    }

    if (rows === null) {
      tbody.innerHTML = `<tr class="table-empty"><td colspan="7">${escapeHtml(t('loading'))}</td></tr>`;
      footer.hidden = true;
      return;
    }

    if (rows.length === 0) {
      tbody.innerHTML = `<tr class="table-empty"><td colspan="7">${escapeHtml(t('empty'))}</td></tr>`;
      footer.hidden = false;
      footer.textContent = t('total')(0);
      return;
    }

    tbody.innerHTML = rows
      .map((entry) => {
        const href = `gallery/${encodeURIComponent(entry.slug)}/`;
        const sourceKey = entry.url ? 'source.github' : 'source.local';
        const commitShort = entry.commit ? entry.commit.slice(0, 7) : '-';
        const createdText = formatTime(entry.analysedAt);
        const createdTitle = entry.analysedAt || '';
        return `
          <tr class="analysis-row" data-href="${escapeHtml(href)}">
            <td class="col-repo" title="${escapeHtml(entry.name)}">${escapeHtml(entry.name)}</td>
            <td class="col-source">${escapeHtml(t(sourceKey))}</td>
            <td class="col-commit" title="${escapeHtml(entry.commit || '')}">${escapeHtml(commitShort)}</td>
            <td class="col-status"><span class="status-pill" data-status="done">${escapeHtml(t('status.done'))}</span></td>
            <td class="col-detail"></td>
            <td class="col-created" title="${escapeHtml(createdTitle)}">${escapeHtml(createdText)}</td>
            <td class="col-actions"><a class="btn-open" href="${escapeHtml(href)}">${escapeHtml(t('open'))}</a></td>
          </tr>
        `;
      })
      .join('');

    footer.hidden = false;
    footer.textContent = t('total')(rows.length);
  }

  function setLang(next) {
    if (next !== 'en' && next !== 'zh') return;
    currentLang = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
      window.localStorage.setItem(LEGACY_SITE_KEY, next);
    } catch (_) {
      /* ignore */
    }
    applyStaticText();
    renderTable();
  }

  document.querySelectorAll('.lang-switch .option').forEach((btn) => {
    btn.addEventListener('click', () => setLang(btn.dataset.lang || 'en'));
  });

  const tbody = document.getElementById('analysis-tbody');
  if (tbody) {
    tbody.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const row = target ? target.closest('tr.analysis-row') : null;
      if (!row || (target && target.closest('a, button, input'))) return;
      if (String(window.getSelection ? window.getSelection() : '') !== '') return;
      const href = row.getAttribute('data-href');
      if (href) {
        window.location.href = href;
      }
    });
  }

  applyStaticText();
  renderTable();

  fetch(DATA_URL, { cache: 'no-cache' })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then((data) => {
      const list = Array.isArray(data && data.reports) ? data.reports.slice() : [];
      // Newest first, matching app/modules/analysis/analysis.store.ts
      list.sort((a, b) => String(b.analysedAt || '').localeCompare(String(a.analysedAt || '')));
      rows = list;
      renderTable();
    })
    .catch(() => {
      loadFailed = true;
      renderTable();
    });
})();
