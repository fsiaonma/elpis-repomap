(function () {
  const DATA_URL = 'gallery/gallery.json';

  const MESSAGES = {
    en: {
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

  let rows = null;
  let loadFailed = false;

  function getLang() {
    return document.documentElement.lang && document.documentElement.lang.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }

  function t(key) {
    const dict = MESSAGES[getLang()] || MESSAGES.en;
    return dict[key] !== undefined ? dict[key] : key;
  }

  function formatTime(iso) {
    if (!iso) return '-';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return (TIME_FORMATS[getLang()] || TIME_FORMATS.en).format(date);
  }

  function escapeHtml(text) {
    return String(text)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  function renderHeaders() {
    document.querySelectorAll('[data-list-i18n]').forEach((el) => {
      el.textContent = t(el.getAttribute('data-list-i18n'));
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

  function refresh() {
    renderHeaders();
    renderTable();
  }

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

  // Follow language changes triggered by site.js (which updates <html lang="...">).
  const langObserver = new MutationObserver(refresh);
  langObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

  refresh();

  fetch(DATA_URL, { cache: 'no-cache' })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then((data) => {
      const list = Array.isArray(data && data.reports) ? data.reports.slice() : [];
      list.sort((a, b) => String(b.analysedAt || '').localeCompare(String(a.analysedAt || '')));
      rows = list;
      renderTable();
    })
    .catch(() => {
      loadFailed = true;
      renderTable();
    });
})();
