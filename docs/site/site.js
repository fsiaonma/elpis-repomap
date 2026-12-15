(function () {
  const KEY = 'repomap.site.lang';
  const CDN_BASE = 'https://cdn.jsdelivr.net/gh/fsiaonma/elpis-repomap@main/docs';

  function setLang(lang) {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.querySelectorAll('[data-lang]').forEach((el) => {
      const show = el.getAttribute('data-lang') === lang;
      if (show) el.removeAttribute('hidden');
      else el.setAttribute('hidden', '');
    });
    document.querySelectorAll('.lang-switch button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.lang === lang);
    });
    try {
      localStorage.setItem(KEY, lang);
    } catch (_) {
      /* ignore */
    }
  }

  /** Large hero media: jsDelivr (more edges in Asia) with same-origin fallback. */
  function mediaUrl(relativePath) {
    return `${CDN_BASE}/${relativePath}`;
  }

  function loadImage(img, primaryUrl, fallbackUrl) {
    return new Promise((resolve) => {
      const probe = new Image();
      probe.decoding = 'async';
      probe.onload = () => {
        img.src = primaryUrl;
        resolve(true);
      };
      probe.onerror = () => {
        if (fallbackUrl && primaryUrl !== fallbackUrl) {
          img.src = fallbackUrl;
          resolve(true);
        } else {
          resolve(false);
        }
      };
      probe.src = primaryUrl;
    });
  }

  function initHeroDemo() {
    const root = document.getElementById('hero-demo');
    const img = document.getElementById('hero-demo-img');
    const playBtn = document.getElementById('hero-demo-play');
    if (!root || !img) {
      return;
    }

    const defer = document.documentElement.classList.contains('defer-hero-demo');
    const posterLocal = 'assets/demo-poster.webp';
    const posterCdn = mediaUrl(posterLocal);
    const animWebpLocal = 'assets/demo.webp';
    const animWebpCdn = mediaUrl(animWebpLocal);
    const animGifLocal = 'assets/demo.gif';
    const animGifCdn = mediaUrl(animGifLocal);

    let animLoaded = false;

    async function loadPoster() {
      await loadImage(img, posterCdn, posterLocal);
    }

    async function loadAnimation() {
      if (animLoaded) {
        return;
      }
      animLoaded = true;
      root.classList.add('is-playing');
      const webpOk = await loadImage(img, animWebpCdn, animWebpLocal);
      if (!webpOk) {
        await loadImage(img, animGifCdn, animGifLocal);
      }
      if (playBtn) {
        playBtn.setAttribute('hidden', '');
      }
    }

    if (defer) {
      loadPoster();
      if (playBtn) {
        playBtn.removeAttribute('hidden');
        playBtn.addEventListener('click', () => {
          loadAnimation();
        });
      }
      const usage = document.getElementById('usage');
      if (usage) {
        requestAnimationFrame(() => {
          usage.scrollIntoView({ block: 'start' });
        });
      }
      window.addEventListener(
        'hashchange',
        () => {
          if (location.hash !== '#usage') {
            document.documentElement.classList.remove('defer-hero-demo');
            maybeAutoload();
          }
        },
        { passive: true },
      );
      return;
    }

    function maybeAutoload() {
      if (animLoaded || document.documentElement.classList.contains('defer-hero-demo')) {
        return;
      }
      loadAnimation();
    }

    loadPoster();

    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              observer.disconnect();
              maybeAutoload();
              break;
            }
          }
        },
        { rootMargin: '120px 0px' },
      );
      observer.observe(root);
    } else {
      maybeAutoload();
    }

    if (playBtn) {
      playBtn.addEventListener('click', loadAnimation);
    }
  }

  document.querySelectorAll('.lang-switch button').forEach((btn) => {
    btn.addEventListener('click', () => setLang(btn.dataset.lang || 'en'));
  });

  let initial = 'en';
  try {
    initial = localStorage.getItem(KEY) || 'en';
  } catch (_) {
    /* ignore */
  }
  if (initial !== 'zh') initial = 'en';
  setLang(initial);

  initHeroDemo();

  document.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const text = btn.getAttribute('data-copy') || '';
      try {
        await navigator.clipboard.writeText(text);
        const prev = btn.textContent;
        btn.textContent = document.documentElement.lang.startsWith('zh') ? '已复制' : 'Copied';
        setTimeout(() => {
          btn.textContent = prev;
        }, 1600);
      } catch (_) {
        /* ignore */
      }
    });
  });
})();