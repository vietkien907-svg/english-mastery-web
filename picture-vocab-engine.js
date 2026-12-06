/**
 * PictureVocabEngine (v109.0)
 * Visual Vocabulary Practice ("Nhìn Hình Đoán Từ") + Flashcard Illustration Support.
 * - Prioritizes words studied/assigned TODAY, with scope switchers (Today 20, Cumulative, Weak/Forgotten, Unit).
 * - Hybrid visual resolver: Browser cache -> Backend Wikimedia/Wikipedia real photo API -> Instant contextual SVG scene + optional Groq AI scene hint + custom image attachment.
 * - Two interactive guess modes (4-choice quiz & spelling typing) + Vietnamese meaning hide/show toggle.
 * - Directly syncs results to EMH_SRS_MAP_V3, /api/study/rate, forgotten words, daily streak/deadline & real XP stats.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.PictureVocabEngine = api;
  }
  if (typeof window !== 'undefined' && window !== root) {
    window.PictureVocabEngine = api;
  }
})(typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : globalThis), function () {
  'use strict';

  var IMG_CACHE_KEY = 'EMH_WORD_IMAGE_CACHE_V1';
  var CUSTOM_IMG_KEY = 'EMH_CUSTOM_WORD_IMAGES_V1';
  var PIC_STATS_KEY = 'EMH_PIC_QUIZ_STATS_V1';

  var memImageCache = {};

  var state = {
    initialized: false,
    scope: 'today_learned', // today_learned | today_full | cumulative | forgotten | unit
    unitIndex: 0,
    mode: 'quiz', // quiz | typing
    showMeaningHint: true,
    preferSvgOnly: false,
    roundActive: false,
    roundFinished: false,
    deckMeta: {
      label: '',
      studiedTodayCount: 0,
      usedFallbackToday20: false,
      totalAvailable: 0
    },
    queue: [],
    currentIndex: 0,
    currentOptions: [],
    answered: false,
    lastResult: null,
    revealedIndices: [],
    usedHintOnCurrent: false,
    showExampleHintOnCurrent: false,
    aiSceneHint: '',
    aiSceneLoading: false,
    correctCount: 0,
    wrongCount: 0,
    score: 0,
    maxRequeuesLeft: 4,
    missedWordsInRound: [],
    history: []
  };

  function getGlobal() {
    if (typeof window !== 'undefined') return window;
    return globalThis;
  }

  function getStudyRuntime() {
    var g = getGlobal();
    if (typeof g.getActiveStudyState === 'function') {
      return g.getActiveStudyState() || {};
    }
    var regFallback = g.missionRegistry;
    if (!regFallback && typeof localStorage !== 'undefined') {
      try {
        regFallback = JSON.parse(localStorage.getItem('EMH_MISSION_REGISTRY_V4') || 'null');
      } catch (e) {}
    }
    return { appState: g.appState, missionRegistry: regFallback };
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getLocalDateKey(dateObj) {
    var d = dateObj || new Date();
    var g = getGlobal();
    if (typeof g.getLocalDateStr === 'function') {
      return g.getLocalDateStr(d);
    }
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function shuffleArray(arr) {
    var copy = arr.slice();
    for (var i = copy.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function normalizeWordKey(word) {
    return String(word || '').trim().toLowerCase();
  }

  function maskWordInSentence(sentence, targetWord) {
    var s = String(sentence || '').trim();
    var w = String(targetWord || '').trim();
    if (!s) return '';
    if (!w) return s;
    var escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var rx = new RegExp('\\b' + escaped + '(?:s|es|ed|ing|d)?\\b', 'gi');
    var masked = s.replace(rx, '_______');
    if (masked === s && w.indexOf(' ') >= 0) {
      var parts = w.split(/\s+/).filter(Boolean);
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].length > 2) {
          var rxp = new RegExp('\\b' + parts[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi');
          masked = masked.replace(rxp, '____');
        }
      }
    }
    return masked;
  }

  // ==================== VISUAL CONCEPT & SVG SCENE GENERATOR ====================

  var CONCEPT_THEMES = [
    {
      id: 'material',
      rx: /material|leather|cotton|denim|glass|gold|silver|wood|metal|plastic|silk|wool|rubber|fabric|stone|brick|da thuộc|vải|thủy tinh|vàng|bạc|gỗ|kim loại/i,
      bg1: '#78350f',
      bg2: '#d97706',
      accent: '#fde68a',
      badge: 'Vật liệu & Đồ vật',
      glyph: '<polygon points="160,34 202,58 202,104 160,128 118,104 118,58" fill="rgba(255,255,255,0.16)" stroke="#fde68a" stroke-width="3"/><polygon points="160,34 202,58 160,82 118,58" fill="rgba(253,230,138,0.35)"/><line x1="160" y1="82" x2="160" y2="128" stroke="#fde68a" stroke-width="2.5"/><circle cx="234" cy="52" r="8" fill="#fef3c7" opacity="0.7"/><circle cx="92" cy="108" r="5" fill="#fde68a" opacity="0.6"/>'
    },
    {
      id: 'people',
      rx: /relation|classmate|friend|family|people|person|colleague|partner|team|neighbor|bạn|gia đình|người|đồng nghiệp|học sinh|giáo viên|cộng đồng/i,
      bg1: '#312e81',
      bg2: '#4f46e5',
      accent: '#a5b4fc',
      badge: 'Con người & Giao tiếp',
      glyph: '<circle cx="132" cy="64" r="18" fill="#e0e7ff"/><path d="M102,118 C102,94 162,94 162,118 Z" fill="#c7d2fe"/><circle cx="188" cy="68" r="16" fill="#fde68a"/><path d="M160,118 C160,96 216,96 216,118 Z" fill="#fcd34d" opacity="0.9"/><path d="M150,42 Q160,28 170,42" stroke="#93c5fd" stroke-width="3" fill="none"/>'
    },
    {
      id: 'nature',
      rx: /nature|environment|climate|weather|tree|plant|forest|river|ocean|animal|earth|green|môi trường|thiên nhiên|khí hậu|thời tiết|cây|biển|động vật/i,
      bg1: '#064e3b',
      bg2: '#059669',
      accent: '#6ee7b7',
      badge: 'Thiên nhiên & Môi trường',
      glyph: '<circle cx="218" cy="48" r="16" fill="#fde047" opacity="0.9"/><path d="M68,124 Q120,66 168,118 Q208,76 254,124 Z" fill="rgba(110,231,183,0.28)"/><path d="M144,124 L144,82" stroke="#d1fae5" stroke-width="4" stroke-linecap="round"/><ellipse cx="131" cy="74" rx="18" ry="11" transform="rotate(-24 131 74)" fill="#6ee7b7"/><ellipse cx="158" cy="70" rx="18" ry="11" transform="rotate(24 158 70)" fill="#34d399"/>'
    },
    {
      id: 'tech',
      rx: /tech|digital|computer|internet|device|software|data|network|robot|machine|công nghệ|máy tính|mạng|dữ liệu|kỹ thuật số|thiết bị/i,
      bg1: '#0f172a',
      bg2: '#0284c7',
      accent: '#38bdf8',
      badge: 'Công nghệ & Kỹ thuật',
      glyph: '<rect x="112" y="42" width="96" height="64" rx="8" fill="rgba(15,23,42,0.55)" stroke="#38bdf8" stroke-width="3"/><line x1="128" y1="62" x2="184" y2="62" stroke="#7dd3fc" stroke-width="3" stroke-linecap="round"/><line x1="128" y1="76" x2="170" y2="76" stroke="#38bdf8" stroke-width="3" stroke-linecap="round"/><line x1="128" y1="90" x2="152" y2="90" stroke="#bae6fd" stroke-width="3" stroke-linecap="round"/><path d="M144,108 L176,108 L184,122 L136,122 Z" fill="#7dd3fc"/>'
    },
    {
      id: 'health',
      rx: /health|medical|body|doctor|medicine|mental|exercise|sleep|diet|sức khỏe|bác sĩ|y tế|thuốc|cơ thể|tinh thần|thể dục/i,
      bg1: '#881337',
      bg2: '#e11d48',
      accent: '#fda4af',
      badge: 'Sức khỏe & Đời sống',
      glyph: '<path d="M160,118 C160,118 106,86 106,58 C106,42 122,34 136,42 C148,49 160,62 160,62 C160,62 172,49 184,42 C198,34 214,42 214,58 C214,86 160,118 160,118 Z" fill="rgba(255,255,255,0.22)" stroke="#fecdd3" stroke-width="3"/><polyline points="118,76 140,76 149,58 159,92 170,66 178,76 202,76" fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    {
      id: 'travel',
      rx: /travel|transport|city|trip|journey|flight|hotel|road|vehicle|map|du lịch|giao thông|thành phố|chuyến đi|máy bay|đường/i,
      bg1: '#0c4a6e',
      bg2: '#0d9488',
      accent: '#5eead4',
      badge: 'Di chuyển & Địa điểm',
      glyph: '<circle cx="160" cy="76" r="38" fill="rgba(255,255,255,0.12)" stroke="#5eead4" stroke-width="2.5"/><path d="M122,76 L198,76 M160,38 L160,114" stroke="rgba(94,234,212,0.45)" stroke-width="2"/><path d="M160,48 C172,48 180,56 180,68 C180,82 160,104 160,104 C160,104 140,82 140,68 C140,56 148,48 160,48 Z" fill="#fde047"/><circle cx="160" cy="67" r="6" fill="#0f172a"/>'
    },
    {
      id: 'work',
      rx: /work|business|office|career|money|finance|economy|company|job|market|công việc|kinh doanh|văn phòng|tiền|tài chính|kinh tế|nghề nghiệp/i,
      bg1: '#1e293b',
      bg2: '#334155',
      accent: '#fbbf24',
      badge: 'Công việc & Kinh tế',
      glyph: '<rect x="114" y="54" width="92" height="62" rx="8" fill="rgba(251,191,36,0.15)" stroke="#fbbf24" stroke-width="3"/><path d="M142,54 L142,42 L178,42 L178,54" fill="none" stroke="#fbbf24" stroke-width="3"/><polyline points="128,96 148,78 164,88 192,64" fill="none" stroke="#34d399" stroke-width="3.5" stroke-linecap="round"/><circle cx="192" cy="64" r="4" fill="#34d399"/>'
    },
    {
      id: 'education',
      rx: /study|school|learn|book|exam|write|read|research|knowledge|học|trường|sách|kiến thức|nghiên cứu|thi|đọc|viết/i,
      bg1: '#4c1d95',
      bg2: '#7c3aed',
      accent: '#ddd6fe',
      badge: 'Học tập & Tri thức',
      glyph: '<path d="M104,48 Q132,40 160,54 L160,116 Q132,102 104,110 Z" fill="rgba(255,255,255,0.22)" stroke="#ddd6fe" stroke-width="2.5"/><path d="M216,48 Q188,40 160,54 L160,116 Q188,102 216,110 Z" fill="rgba(221,214,254,0.16)" stroke="#ddd6fe" stroke-width="2.5"/><line x1="118" y1="68" x2="146" y2="70" stroke="#ffffff" stroke-width="2.5"/><line x1="118" y1="84" x2="146" y2="86" stroke="#ffffff" stroke-width="2.5"/><line x1="174" y1="70" x2="202" y2="68" stroke="#ffffff" stroke-width="2.5"/><line x1="174" y1="86" x2="202" y2="84" stroke="#ffffff" stroke-width="2.5"/>'
    },
    {
      id: 'food',
      rx: /food|eat|drink|cook|meal|restaurant|fruit|coffee|tea|thức ăn|đồ ăn|nấu|bữa|nhà hàng|cà phê|trà|trái cây/i,
      bg1: '#7c2d12',
      bg2: '#ea580c',
      accent: '#fed7aa',
      badge: 'Ẩm thực & Sinh hoạt',
      glyph: '<circle cx="160" cy="80" r="38" fill="rgba(255,255,255,0.18)" stroke="#fed7aa" stroke-width="3"/><circle cx="160" cy="80" r="24" fill="none" stroke="#ffedd5" stroke-width="2" stroke-dasharray="4 4"/><path d="M96,46 L96,114 M88,46 L88,72 Q96,78 104,72 L104,46" stroke="#fed7aa" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M222,46 L222,114 M222,46 C234,52 234,74 222,78" stroke="#fed7aa" stroke-width="3" fill="none" stroke-linecap="round"/>'
    },
    {
      id: 'action',
      rx: /^v\b|verb|action|make|create|inherit|build|move|change|develop|hành động|tạo|thay đổi|phát triển|làm/i,
      bg1: '#1e1b4b',
      bg2: '#6366f1',
      accent: '#a5f3fc',
      badge: 'Động từ & Hành động',
      glyph: '<polygon points="156,36 128,82 158,82 146,124 194,72 162,72" fill="#fde047" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/><circle cx="112" cy="58" r="6" fill="#67e8f9" opacity="0.7"/><circle cx="212" cy="96" r="8" fill="#a5b4fc" opacity="0.7"/>'
    }
  ];

  var DEFAULT_THEME = {
    id: 'general',
    bg1: '#1e293b',
    bg2: '#4338ca',
    accent: '#93c5fd',
    badge: 'Minh họa Ngữ cảnh',
    glyph: '<rect x="108" y="42" width="104" height="72" rx="14" fill="rgba(255,255,255,0.12)" stroke="#93c5fd" stroke-width="2.5"/><circle cx="138" cy="68" r="10" fill="#fde047"/><polyline points="116,104 146,78 168,94 188,70 204,104" fill="rgba(147,197,253,0.45)" stroke="#e0f2fe" stroke-width="2.5" stroke-linejoin="round"/>'
  };

  function classifyConceptTheme(wordObj) {
    var haystack = [
      wordObj && wordObj.topic,
      wordObj && wordObj.meaning_en,
      wordObj && wordObj.meaning_vi,
      wordObj && wordObj.pos,
      wordObj && wordObj.unitTitle,
      wordObj && wordObj.word
    ].join(' | ');
    for (var i = 0; i < CONCEPT_THEMES.length; i++) {
      if (CONCEPT_THEMES[i].rx.test(haystack)) {
        return CONCEPT_THEMES[i];
      }
    }
    return DEFAULT_THEME;
  }

  function buildContextualSvgDataUrl(wordObj, opts) {
    var options = opts || {};
    var theme = classifyConceptTheme(wordObj);
    var wText = String((wordObj && wordObj.word) || '').trim();
    var pos = String((wordObj && wordObj.pos) || 'vocab').trim();
    var topic = String((wordObj && wordObj.topic) || theme.badge || 'Vocabulary').trim();
    var maskedEx = maskWordInSentence((wordObj && wordObj.example) || '', wText);
    var snippet = maskedEx.length > 58 ? (maskedEx.slice(0, 55) + '...') : maskedEx;

    var labelRight = options.revealWord && wText ? wText.toUpperCase() : (pos.toUpperCase() + ' • ' + String((wordObj && wordObj.level) || 'B1'));
    var safeTopic = escapeHtml(topic.slice(0, 32));
    var safeRight = escapeHtml(labelRight.slice(0, 26));
    var safeSnippet = escapeHtml(snippet || 'Nhìn ngữ cảnh minh họa và đoán từ tiếng Anh tương ứng');

    var svg = ''
      + '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="320" height="180">'
      + '<defs>'
      + '<linearGradient id="g_' + theme.id + '" x1="0%" y1="0%" x2="100%" y2="100%">'
      + '<stop offset="0%" stop-color="' + theme.bg1 + '"/>'
      + '<stop offset="100%" stop-color="' + theme.bg2 + '"/>'
      + '</linearGradient>'
      + '</defs>'
      + '<rect width="320" height="180" rx="16" fill="url(#g_' + theme.id + ')"/>'
      + '<circle cx="42" cy="36" r="46" fill="rgba(255,255,255,0.05)"/>'
      + '<circle cx="288" cy="146" r="54" fill="rgba(255,255,255,0.06)"/>'
      + '<rect x="14" y="12" rx="9" width="166" height="20" fill="rgba(0,0,0,0.28)"/>'
      + '<text x="24" y="25" font-family="Segoe UI, Arial, sans-serif" font-size="10" font-weight="700" fill="' + theme.accent + '">' + safeTopic + '</text>'
      + '<rect x="198" y="12" rx="9" width="108" height="20" fill="rgba(255,255,255,0.16)"/>'
      + '<text x="252" y="25" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="10" font-weight="700" fill="#ffffff">' + safeRight + '</text>'
      + theme.glyph
      + '<rect x="14" y="138" rx="8" width="292" height="28" fill="rgba(15,23,42,0.45)"/>'
      + '<text x="160" y="156" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="10.5" font-weight="600" fill="#f8fafc">' + safeSnippet + '</text>'
      + '</svg>';

    return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
  }

  // ==================== HYBRID IMAGE CACHE & FETCHER ====================

  function readCustomImagesMap() {
    try {
      return JSON.parse(localStorage.getItem(CUSTOM_IMG_KEY) || '{}') || {};
    } catch (e) {
      return {};
    }
  }

  function saveCustomWordImage(wordStr, imageUrl) {
    var key = normalizeWordKey(wordStr);
    if (!key) return false;
    var cleanUrl = String(imageUrl || '').trim();
    try {
      var map = readCustomImagesMap();
      if (!cleanUrl) {
        delete map[key];
      } else {
        map[key] = cleanUrl;
      }
      localStorage.setItem(CUSTOM_IMG_KEY, JSON.stringify(map));
      delete memImageCache[key];
      return true;
    } catch (e) {
      return false;
    }
  }

  function readLocalImageCache() {
    try {
      return JSON.parse(localStorage.getItem(IMG_CACHE_KEY) || '{}') || {};
    } catch (e) {
      return {};
    }
  }

  function writeLocalImageCacheEntry(key, url, source) {
    try {
      var cache = readLocalImageCache();
      var keys = Object.keys(cache);
      if (keys.length > 350) {
        // Trim oldest entries cleanly
        for (var i = 0; i < 60; i++) {
          delete cache[keys[i]];
        }
      }
      cache[key] = { url: url || '', source: source || 'none', ts: Date.now() };
      localStorage.setItem(IMG_CACHE_KEY, JSON.stringify(cache));
    } catch (e) {}
  }

  function resolveWordImageSync(wordObj) {
    var key = normalizeWordKey(wordObj && wordObj.word);
    var customMap = readCustomImagesMap();
    if (key && customMap[key]) {
      return { url: customMap[key], source: 'custom', isFallbackSvg: false, svgUrl: buildContextualSvgDataUrl(wordObj) };
    }
    if (state.preferSvgOnly) {
      var svg = buildContextualSvgDataUrl(wordObj);
      return { url: svg, source: 'svg_scene', isFallbackSvg: true, svgUrl: svg };
    }
    if (key && memImageCache[key] && memImageCache[key].url) {
      return { url: memImageCache[key].url, source: memImageCache[key].source || 'photo', isFallbackSvg: false, svgUrl: buildContextualSvgDataUrl(wordObj) };
    }
    var lsCache = readLocalImageCache();
    var entry = key && lsCache[key];
    if (entry && entry.url && (Date.now() - (entry.ts || 0) < 14 * 86400 * 1000)) {
      memImageCache[key] = { url: entry.url, source: entry.source || 'photo' };
      return { url: entry.url, source: entry.source || 'photo', isFallbackSvg: false, svgUrl: buildContextualSvgDataUrl(wordObj) };
    }
    var fallback = buildContextualSvgDataUrl(wordObj);
    return { url: fallback, source: 'svg_scene', isFallbackSvg: true, svgUrl: fallback };
  }

  async function fetchWordRealImageAsync(wordObj) {
    var key = normalizeWordKey(wordObj && wordObj.word);
    if (!key || state.preferSvgOnly) return null;

    var customMap = readCustomImagesMap();
    if (customMap[key]) return { url: customMap[key], source: 'custom' };

    if (memImageCache[key] !== undefined) {
      return memImageCache[key];
    }

    var lsCache = readLocalImageCache();
    var cached = lsCache[key];
    if (cached && (Date.now() - (cached.ts || 0) < (cached.url ? 14 : 3) * 86400 * 1000)) {
      memImageCache[key] = { url: cached.url || '', source: cached.source || 'none' };
      return memImageCache[key];
    }

    try {
      var topic = encodeURIComponent(String((wordObj && wordObj.topic) || ''));
      var qWord = encodeURIComponent(String((wordObj && wordObj.word) || ''));
      var apiBase = '';
      var g = getGlobal();
      if (typeof g.API_BASE_URL === 'string') apiBase = g.API_BASE_URL;
      var resp = await fetch(apiBase + '/api/study/word-image?word=' + qWord + '&topic=' + topic);
      if (resp && resp.ok) {
        var data = await resp.json();
        var result = { url: (data && data.image_url) || '', source: (data && data.source) || 'none' };
        memImageCache[key] = result;
        writeLocalImageCacheEntry(key, result.url, result.source);
        return result;
      }
    } catch (e) {}
    return null;
  }

  function applyResolvedVisualToImg(imgEl, badgeEl, wordObj) {
    if (!imgEl || !wordObj) return;
    var reqWordKey = normalizeWordKey(wordObj.word);
    imgEl.setAttribute('data-word-key', reqWordKey);

    var syncInfo = resolveWordImageSync(wordObj);
    imgEl.onerror = function () {
      if (imgEl.getAttribute('data-word-key') === reqWordKey) {
        imgEl.onerror = null;
        imgEl.src = syncInfo.svgUrl;
        if (badgeEl) badgeEl.innerText = '🎨 Thẻ cảnh minh họa';
      }
    };
    imgEl.src = syncInfo.url;
    if (badgeEl) {
      badgeEl.innerText = syncInfo.source === 'custom'
        ? '📷 Ảnh tự chọn'
        : (syncInfo.isFallbackSvg ? '🎨 Thẻ cảnh minh họa (đang tìm ảnh thật...)' : '🖼️ Ảnh thực tế (' + syncInfo.source + ')');
    }

    if (syncInfo.isFallbackSvg && !state.preferSvgOnly) {
      fetchWordRealImageAsync(wordObj).then(function (remote) {
        if (!imgEl || imgEl.getAttribute('data-word-key') !== reqWordKey) return;
        if (remote && remote.url) {
          imgEl.onerror = function () {
            imgEl.onerror = null;
            imgEl.src = syncInfo.svgUrl;
            if (badgeEl) badgeEl.innerText = '🎨 Thẻ cảnh minh họa';
          };
          imgEl.src = remote.url;
          if (badgeEl) badgeEl.innerText = '🖼️ Ảnh thực tế (' + (remote.source || 'Wikimedia') + ')';
        } else if (badgeEl) {
          badgeEl.innerText = '🎨 Thẻ cảnh minh họa ngữ cảnh';
        }
      });
    }
  }

  // ==================== TODAY LEARNED WORDS COLLECTOR ====================

  function getAllUnitsVocabularyPool() {
    var g = getGlobal();
    var units = (g.APP_DATA && Array.isArray(g.APP_DATA.units)) ? g.APP_DATA.units : [];
    var pool = [];
    var seen = {};
    for (var u = 0; u < units.length; u++) {
      var unit = units[u];
      var days = unit.days || [];
      for (var d = 0; d < days.length; d++) {
        var words = days[d].words || [];
        for (var w = 0; w < words.length; w++) {
          var item = words[w];
          var lw = normalizeWordKey(item && item.word);
          if (lw && !seen[lw]) {
            seen[lw] = true;
            pool.push(Object.assign({}, item, { unitTitle: unit.unitTitle || ('Unit ' + (u + 1)) }));
          }
        }
      }
    }
    return pool;
  }

  function findWordObjectByKey(wordKey, pool) {
    var list = pool || getAllUnitsVocabularyPool();
    for (var i = 0; i < list.length; i++) {
      if (normalizeWordKey(list[i].word) === wordKey) {
        return list[i];
      }
    }
    return null;
  }

  function collectDeckByScope(scope, unitIdxOverride) {
    var g = getGlobal();
    var rt = getStudyRuntime();
    var rtApp = rt.appState || g.appState;
    var rtMission = rt.missionRegistry || g.missionRegistry;
    var pool = getAllUnitsVocabularyPool();
    var curDay = (rtMission && parseInt(rtMission.currentDay, 10)) || 1;
    var todayStr = getLocalDateKey(new Date());

    var dayPlan = (typeof g.getDailyAssignedVocab === 'function') ? g.getDailyAssignedVocab(curDay) : { words: [], unitTitle: 'Ngày ' + curDay };
    var todayAssignedWords = Array.isArray(dayPlan && dayPlan.words) ? dayPlan.words : [];

    var seen = {};
    var items = [];
    function pushWord(obj, originTag) {
      if (!obj || !obj.word) return;
      var k = normalizeWordKey(obj.word);
      if (!k || seen[k]) return;
      seen[k] = true;
      items.push(Object.assign({}, obj, { _picOrigin: originTag || obj.cardOrigin || 'today' }));
    }

    if (scope === 'today_learned') {
      var studiedKeys = [];

      // 1. In-memory dayVocabStudied[curDay] + missionRegistry.history[curDay].studiedIndices
      var dayHist = (rtMission && rtMission.history && rtMission.history[String(curDay)]) || {};
      var memSet = (rtApp && rtApp.dayVocabStudied && rtApp.dayVocabStudied[curDay]) || null;
      var combinedEntries = [];
      if (memSet && typeof memSet.forEach === 'function') {
        memSet.forEach(function (v) { combinedEntries.push(v); });
      }
      if (Array.isArray(dayHist.studiedIndices)) {
        for (var si = 0; si < dayHist.studiedIndices.length; si++) {
          combinedEntries.push(dayHist.studiedIndices[si]);
        }
      }
      for (var ci = 0; ci < combinedEntries.length; ci++) {
        var entry = combinedEntries[ci];
        if (typeof entry === 'number' && todayAssignedWords[entry]) {
          studiedKeys.push(normalizeWordKey(todayAssignedWords[entry].word));
        } else if (typeof entry === 'string') {
          var trimmed = entry.trim();
          if (/^\d+$/.test(trimmed) && todayAssignedWords[parseInt(trimmed, 10)]) {
            studiedKeys.push(normalizeWordKey(todayAssignedWords[parseInt(trimmed, 10)].word));
          } else if (trimmed) {
            studiedKeys.push(trimmed.toLowerCase());
          }
        }
      }

      // If vocabDone true for curDay, include all today's 20 words
      if (dayHist.vocabDone) {
        for (var ti = 0; ti < todayAssignedWords.length; ti++) {
          pushWord(todayAssignedWords[ti], 'Ngày ' + curDay + ' (đã học)');
        }
      } else {
        for (var sk = 0; sk < studiedKeys.length; sk++) {
          var foundDayW = null;
          for (var tw = 0; tw < todayAssignedWords.length; tw++) {
            if (normalizeWordKey(todayAssignedWords[tw].word) === studiedKeys[sk]) {
              foundDayW = todayAssignedWords[tw];
              break;
            }
          }
          pushWord(foundDayW || findWordObjectByKey(studiedKeys[sk], pool), 'Lật thẻ hôm nay');
        }
      }

      // 2. Words reviewed/rated TODAY in EMH_SRS_MAP_V3
      try {
        var srsMap = JSON.parse(localStorage.getItem('EMH_SRS_MAP_V3') || '{}') || {};
        Object.keys(srsMap).forEach(function (k) {
          var rec = srsMap[k];
          if (rec && rec.updatedAt && getLocalDateKey(new Date(rec.updatedAt)) === todayStr) {
            var obj = findWordObjectByKey(normalizeWordKey(k), pool);
            if (obj) pushWord(obj, 'Ôn SRS hôm nay');
          }
        });
      } catch (e) {}

      // 3. Words added to notebook/custom saved words today (if timestamp matches today)
      try {
        var customSaved = (typeof g.getSavedCustomWords === 'function')
          ? g.getSavedCustomWords()
          : JSON.parse(localStorage.getItem('EMH_CUSTOM_SAVED_WORDS_V2') || '[]');
        if (Array.isArray(customSaved)) {
          customSaved.forEach(function (cw) {
            if (!cw || !cw.word) return;
            var addedToday = !cw.addedAt || getLocalDateKey(new Date(cw.addedAt)) === todayStr;
            if (addedToday) pushWord(cw, 'Sổ tay hôm nay');
          });
        }
      } catch (e) {}

      var studiedCount = items.length;
      var usedFallback = false;
      if (items.length === 0) {
        usedFallback = true;
        for (var fi = 0; fi < todayAssignedWords.length; fi++) {
          pushWord(todayAssignedWords[fi], 'Mục tiêu Ngày ' + curDay);
        }
      }

      return {
        words: shuffleArray(items),
        meta: {
          label: studiedCount > 0
            ? ('Từ hôm nay đã học (' + studiedCount + ' từ)')
            : ('Bộ 20 từ Ngày ' + curDay + ' (hôm nay)'),
          studiedTodayCount: studiedCount,
          usedFallbackToday20: usedFallback,
          totalAvailable: items.length
        }
      };
    }

    if (scope === 'today_full') {
      for (var tf = 0; tf < todayAssignedWords.length; tf++) {
        pushWord(todayAssignedWords[tf], 'Mục tiêu Ngày ' + curDay);
      }
      return {
        words: shuffleArray(items),
        meta: {
          label: 'Trọn bộ Ngày ' + curDay + ' (' + items.length + ' từ)',
          studiedTodayCount: items.length,
          usedFallbackToday20: false,
          totalAvailable: items.length
        }
      };
    }

    if (scope === 'cumulative') {
      var cumDeck = (typeof g.getWordsUpToDay === 'function') ? g.getWordsUpToDay(curDay) : todayAssignedWords;
      for (var cm = 0; cm < cumDeck.length; cm++) {
        pushWord(cumDeck[cm], 'Ôn tích lũy');
      }
      var picked = shuffleArray(items).slice(0, 25);
      return {
        words: picked,
        meta: {
          label: 'Ôn tích lũy tới Ngày ' + curDay + ' (chọn 25/' + items.length + ' từ)',
          studiedTodayCount: picked.length,
          usedFallbackToday20: false,
          totalAvailable: items.length
        }
      };
    }

    if (scope === 'forgotten') {
      try {
        var forg = JSON.parse(localStorage.getItem('EMH_FORGOTTEN_WORDS_V1') || '[]') || [];
        forg.forEach(function (fw) { pushWord(fw, 'Từ hay quên'); });
      } catch (e) {}
      try {
        var srsM = JSON.parse(localStorage.getItem('EMH_SRS_MAP_V3') || '{}') || {};
        Object.keys(srsM).forEach(function (k) {
          if (srsM[k] && (srsM[k].level || 1) <= 2) {
            var found = findWordObjectByKey(normalizeWordKey(k), pool);
            if (found) pushWord(found, 'SRS Cấp 1–2');
          }
        });
      } catch (e) {}
      if (items.length === 0) {
        for (var ff = 0; ff < todayAssignedWords.length; ff++) {
          pushWord(todayAssignedWords[ff], 'Ngày ' + curDay);
        }
      }
      return {
        words: shuffleArray(items).slice(0, 25),
        meta: {
          label: 'Từ hay quên & cần củng cố (' + items.length + ' từ)',
          studiedTodayCount: items.length,
          usedFallbackToday20: false,
          totalAvailable: items.length
        }
      };
    }

    // scope === 'unit'
    var units = (g.APP_DATA && Array.isArray(g.APP_DATA.units)) ? g.APP_DATA.units : [];
    var uIdx = Math.max(0, Math.min(units.length - 1, parseInt(unitIdxOverride !== undefined ? unitIdxOverride : state.unitIndex, 10) || 0));
    var chosenUnit = units[uIdx];
    if (chosenUnit && Array.isArray(chosenUnit.days)) {
      chosenUnit.days.forEach(function (d) {
        (d.words || []).forEach(function (wObj) {
          pushWord(Object.assign({}, wObj, { unitTitle: chosenUnit.unitTitle }), chosenUnit.unitTitle);
        });
      });
    }
    var uPicked = shuffleArray(items).slice(0, 25);
    return {
      words: uPicked,
      meta: {
        label: (chosenUnit ? chosenUnit.unitTitle : 'Unit') + ' (' + uPicked.length + '/' + items.length + ' từ)',
        studiedTodayCount: uPicked.length,
        usedFallbackToday20: false,
        totalAvailable: items.length
      }
    };
  }

  // ==================== QUIZ DISTRACTORS & ROUND LIFECYCLE ====================

  function buildQuizOptions(targetWord, roundQueue) {
    var pool = getAllUnitsVocabularyPool();
    var targetKey = normalizeWordKey(targetWord && targetWord.word);
    var targetPos = String((targetWord && targetWord.pos) || '').split(' ')[0].toLowerCase();

    var samePosCandidates = [];
    var otherCandidates = [];
    var seen = {};
    seen[targetKey] = true;

    var combined = (roundQueue || []).concat(shuffleArray(pool).slice(0, 120));
    for (var i = 0; i < combined.length; i++) {
      var c = combined[i];
      if (!c || !c.word) continue;
      var k = normalizeWordKey(c.word);
      if (!k || seen[k]) continue;
      seen[k] = true;
      var cPos = String(c.pos || '').split(' ')[0].toLowerCase();
      if (targetPos && cPos === targetPos) {
        samePosCandidates.push(c);
      } else {
        otherCandidates.push(c);
      }
    }

    var distractors = shuffleArray(samePosCandidates).slice(0, 3);
    if (distractors.length < 3) {
      var need = 3 - distractors.length;
      distractors = distractors.concat(shuffleArray(otherCandidates).slice(0, need));
    }

    var options = [targetWord].concat(distractors).map(function (item) {
      return {
        word: item.word,
        pos: item.pos || '',
        meaning_vi: item.meaning_vi || ''
      };
    });
    return shuffleArray(options);
  }

  function prepareCurrentCardState() {
    var cur = state.queue[state.currentIndex] || null;
    state.answered = false;
    state.lastResult = null;
    state.revealedIndices = [];
    state.usedHintOnCurrent = false;
    state.showExampleHintOnCurrent = false;
    state.aiSceneHint = '';
    state.aiSceneLoading = false;
    state.currentOptions = cur ? buildQuizOptions(cur, state.queue) : [];
  }

  function startRound(options) {
    var opts = options || {};
    if (opts.scope) state.scope = opts.scope;
    if (opts.unitIndex !== undefined) state.unitIndex = parseInt(opts.unitIndex, 10) || 0;
    if (opts.mode) state.mode = opts.mode;

    if (Array.isArray(opts.customDeck) && opts.customDeck.length > 0) {
      state.queue = opts.customDeck.slice(0, 20);
      state.deckMeta = { scope: 'custom', label: opts.scopeLabel || 'Tổng Ôn Unit 1–8', totalPool: state.queue.length };
    } else {
      var deck = collectDeckByScope(state.scope, state.unitIndex);
      state.queue = deck.words;
      state.deckMeta = deck.meta;
    }
    state.currentIndex = 0;
    state.correctCount = 0;
    state.wrongCount = 0;
    state.score = 0;
    state.maxRequeuesLeft = 4;
    state.missedWordsInRound = [];
    state.history = [];
    state.roundActive = state.queue.length > 0;
    state.roundFinished = false;

    prepareCurrentCardState();
    render();
    preloadUpcomingImages();
  }

  function preloadUpcomingImages() {
    if (state.preferSvgOnly || !state.queue || state.queue.length === 0) return;
    var limit = Math.min(state.queue.length, state.currentIndex + 3);
    for (var i = state.currentIndex + 1; i < limit; i++) {
      fetchWordRealImageAsync(state.queue[i]).catch(function () {});
    }
  }

  // ==================== SRS + BACKEND REAL STUDY RECORDING ====================

  function persistPicQuizStats(earnedXp, accuracy) {
    try {
      var prev = JSON.parse(localStorage.getItem(PIC_STATS_KEY) || '{}') || {};
      var next = {
        totalPlayed: (parseInt(prev.totalPlayed || 0, 10) || 0) + 1,
        totalAnswered: (parseInt(prev.totalAnswered || 0, 10) || 0) + state.history.length,
        totalCorrect: (parseInt(prev.totalCorrect || 0, 10) || 0) + state.correctCount,
        totalXp: (parseInt(prev.totalXp || 0, 10) || 0) + earnedXp,
        bestAccuracy: Math.max(parseInt(prev.bestAccuracy || 0, 10) || 0, accuracy),
        lastPlayedAt: new Date().toISOString()
      };
      localStorage.setItem(PIC_STATS_KEY, JSON.stringify(next));
    } catch (e) {}
  }

  function recordAnswerToRealStudyData(wordObj, isCorrect, usedHint) {
    if (!wordObj || !wordObj.word) return;
    var g = getGlobal();
    var rt = getStudyRuntime();
    var rtApp = rt.appState || g.appState;
    var scoreVal = isCorrect ? (usedHint ? 3 : 4) : 1;

    try {
      var srsMap = JSON.parse(localStorage.getItem('EMH_SRS_MAP_V3') || '{}') || {};
      var key = normalizeWordKey(wordObj.word);
      var prev = srsMap[key] || { level: 1, reps: 0, nextReviewSession: 'morning', history: [] };
      var nextLevel = isCorrect
        ? (usedHint ? Math.max(3, prev.level || 1) : Math.max(4, Math.min(5, (prev.level || 3) + 1)))
        : 1;
      var hist = Array.isArray(prev.history) ? prev.history.slice(-20) : [];
      hist.push(scoreVal);
      srsMap[key] = {
        ...prev,
        level: nextLevel,
        reps: (prev.reps || 0) + 1,
        nextReviewSession: isCorrect ? '3_days' : 'immediate',
        history: hist,
        updatedAt: Date.now()
      };
      localStorage.setItem('EMH_SRS_MAP_V3', JSON.stringify(srsMap));
    } catch (e) {}

    if (isCorrect) {
      if (typeof g.removeForgottenWord === 'function') g.removeForgottenWord(wordObj.word);
      if (typeof g.removeSkippedWord === 'function') g.removeSkippedWord(wordObj.word);
    } else {
      if (typeof g.saveForgottenWord === 'function') g.saveForgottenWord(wordObj);
    }

    var authTok = (rtApp && rtApp.authToken) || (typeof localStorage !== 'undefined' ? (localStorage.getItem('EMH_AUTH_TOKEN_V2') || localStorage.getItem('EMH_AUTH_TOKEN') || '') : '');
    if (authTok && typeof g.apiCall === 'function') {
      var slug = key_to_slug(wordObj.word);
      g.apiCall('/api/study/rate', 'POST', {
        item_id: wordObj.id || ('word_' + slug),
        word: String(wordObj.word || '').trim(),
        pos: String(wordObj.pos || '').trim(),
        pron: String(wordObj.pron || '').trim(),
        meaning_vi: String(wordObj.meaning_vi || '').trim(),
        meaning_en: String(wordObj.meaning_en || '').trim(),
        example: String(wordObj.example || '').trim(),
        level: String(wordObj.level || 'B1').trim(),
        unit: String(wordObj.unitTitle || wordObj.unit || 'Picture Quiz').trim(),
        test_type: 'picture_recall',
        rating: scoreVal,
        used_hint: !!usedHint,
        response_time_ms: 1500,
        client_event_id: 'pic_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
        device_id: (typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent.substring(0, 30) : 'web')
      }).catch(function () {});
    }

    if (typeof g.notifyLearnerStudyActivity === 'function') {
      g.notifyLearnerStudyActivity('picture_quiz');
    } else if (typeof g.refreshProfileVocabularyStatsUI === 'function') {
      g.refreshProfileVocabularyStatsUI();
    }
  }

  function key_to_slug(w) {
    return String(w || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  }

  function evaluateGuess(userInput) {
    if (!state.roundActive || state.roundFinished || state.answered) return null;
    var cur = state.queue[state.currentIndex];
    if (!cur) return null;

    var rawGuess = String(userInput || '').trim();
    if (!rawGuess) {
      if (typeof getGlobal().showToast === 'function') {
        getGlobal().showToast('Hãy chọn đáp án hoặc gõ từ tiếng Anh bạn đoán từ hình ảnh!', 'warning');
      }
      return null;
    }

    var normGuess = rawGuess.toLowerCase().replace(/\s+/g, ' ').replace(/[.,!?;:'"()]+$/g, '');
    var normTarget = normalizeWordKey(cur.word).replace(/\s+/g, ' ').replace(/[.,!?;:'"()]+$/g, '');

    var isCorrect = normGuess === normTarget;
    state.answered = true;
    if (isCorrect) {
      var pts = state.usedHintOnCurrent ? 70 : 100;
      state.correctCount += 1;
      state.score += pts;
    } else {
      state.wrongCount += 1;
      state.missedWordsInRound.push(cur);
      if (state.maxRequeuesLeft > 0) {
        state.maxRequeuesLeft -= 1;
        var insertAt = Math.min(state.queue.length, state.currentIndex + 3);
        state.queue.splice(insertAt, 0, Object.assign({}, cur, { _isRetry: true }));
      }
    }

    state.lastResult = {
      isCorrect: isCorrect,
      userGuess: rawGuess,
      targetWord: cur.word,
      meaningVi: cur.meaning_vi || '',
      meaningEn: cur.meaning_en || '',
      pron: cur.pron || '',
      example: cur.example || ''
    };
    state.history.push(state.lastResult);

    recordAnswerToRealStudyData(cur, isCorrect, state.usedHintOnCurrent);

    // Speak word gently on answer
    var g = getGlobal();
    if (isCorrect && typeof g.speakTextWithCustomPron === 'function') {
      try { g.speakTextWithCustomPron(cur.word, cur.custom_pron || cur.pron || '', cur.audioUrl); } catch (e) {}
    }

    render();
    return state.lastResult;
  }

  function nextCard() {
    if (!state.roundActive) return;
    if (state.currentIndex + 1 >= state.queue.length) {
      finishRound();
      return;
    }
    state.currentIndex += 1;
    prepareCurrentCardState();
    render();
    preloadUpcomingImages();
  }

  function finishRound() {
    state.roundFinished = true;
    var total = state.correctCount + state.wrongCount;
    var acc = total > 0 ? Math.round((state.correctCount / total) * 100) : 0;
    var earnedXp = state.correctCount > 0 ? Math.max(10, state.correctCount * 10) : 0;
    persistPicQuizStats(earnedXp, acc);

    var g = getGlobal();
    if (state.correctCount > 0 && typeof g.markDailyStreakTaskCompleted === 'function') {
      try { g.markDailyStreakTaskCompleted('picture_quiz'); } catch (e) {}
    }
    if (typeof g.notifyLearnerStudyActivity === 'function') {
      g.notifyLearnerStudyActivity('picture_quiz_finish');
    }
    render();
  }

  function revealOneLetterHint() {
    var cur = state.queue[state.currentIndex];
    if (!cur || !cur.word || state.answered) return;
    var word = cur.word;
    var unrevealed = [];
    for (var i = 0; i < word.length; i++) {
      if (/[a-zA-Z0-9]/.test(word[i]) && state.revealedIndices.indexOf(i) === -1) {
        unrevealed.push(i);
      }
    }
    if (unrevealed.length > 0) {
      var pick = unrevealed[Math.floor(Math.random() * unrevealed.length)];
      state.revealedIndices.push(pick);
      state.usedHintOnCurrent = true;
      render();
    }
  }

  function toggleExampleHint() {
    state.showExampleHintOnCurrent = !state.showExampleHintOnCurrent;
    if (state.showExampleHintOnCurrent) state.usedHintOnCurrent = true;
    render();
  }

  function toggleVietnameseHint() {
    state.showMeaningHint = !state.showMeaningHint;
    render();
  }

  function setMode(newMode) {
    state.mode = newMode === 'typing' ? 'typing' : 'quiz';
    render();
    if (state.mode === 'typing' && typeof document !== 'undefined') {
      var inp = document.getElementById('picGuessTypingInput');
      if (inp) inp.focus();
    }
  }

  function toggleSvgMode() {
    state.preferSvgOnly = !state.preferSvgOnly;
    render();
  }

  async function requestAiVisualHint() {
    var cur = state.queue[state.currentIndex];
    if (!cur || state.aiSceneLoading) return;
    var apiKey = '';
    try { apiKey = (localStorage.getItem('user_groq_api_key') || '').trim(); } catch (e) {}
    if (!apiKey) {
      if (typeof getGlobal().openGroqApiKeyModal === 'function') {
        getGlobal().openGroqApiKeyModal();
      }
      if (typeof getGlobal().showToast === 'function') {
        getGlobal().showToast('Hãy nhập Groq API key để dùng gợi ý cảnh bằng AI (hệ thống vẫn chấm & minh họa bình thường không cần key).', 'info');
      }
      return;
    }

    state.aiSceneLoading = true;
    state.usedHintOnCurrent = true;
    render();

    try {
      var prompt = 'Bạn là giáo viên tiếng Anh. Hãy mô tả một khung cảnh trực quan dễ hình dung bằng tiếng Việt (1–2 câu ngắn gọn) giúp học viên liên tưởng và đoán ra từ tiếng Anh có nghĩa là "'
        + (cur.meaning_vi || '') + '" (' + (cur.pos || '') + '). TUYỆT ĐỐI KHÔNG nhắc tới từ tiếng Anh "' + cur.word + '" hay viết chữ tiếng Anh nào trong câu trả lời.';
      var resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + apiKey
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.5,
          max_tokens: 140
        })
      });
      if (resp.ok) {
        var json = await resp.json();
        var raw = (json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content) || '';
        state.aiSceneHint = maskWordInSentence(raw.trim(), cur.word);
      } else {
        state.aiSceneHint = 'Không gọi được Groq AI lúc này — bạn xem ảnh minh họa hoặc bật gợi ý ví dụ nhé.';
      }
    } catch (e) {
      state.aiSceneHint = 'Không kết nối được Groq AI — bạn xem ảnh minh họa nhé.';
    } finally {
      state.aiSceneLoading = false;
      render();
    }
  }

  function promptCustomImageForCurrentWord() {
    var cur = state.queue[state.currentIndex];
    if (!cur || typeof prompt !== 'function') return;
    var url = prompt('Dán link ảnh (https://...) cho từ "' + cur.word + '" (để trống để khôi phục ảnh tự động):', '');
    if (url === null) return;
    saveCustomWordImage(cur.word, url.trim());
    render();
  }

  function speakCurrentTargetAudio() {
    var cur = state.queue[state.currentIndex];
    var g = getGlobal();
    if (!cur) return;
    if (typeof g.speakTextWithCustomPron === 'function') {
      g.speakTextWithCustomPron(cur.word, cur.custom_pron || cur.pron || '', cur.audioUrl);
    }
  }

  // ==================== FLASHCARD VISUAL HELPER ====================

  function renderInlineCardVisual(containerEl, wordObj) {
    if (!containerEl || !wordObj || !wordObj.word) {
      if (containerEl) containerEl.innerHTML = '';
      return;
    }
    containerEl.innerHTML = ''
      + '<div class="relative rounded-xl overflow-hidden border border-slate-700/70 bg-slate-950/60 group">'
      + '  <img id="flashcardVisualImg" alt="Minh họa từ vựng" class="w-full h-24 sm:h-28 object-cover transition duration-300" />'
      + '  <span id="flashcardVisualBadge" class="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-md bg-slate-950/75 text-[10px] font-semibold text-slate-200 border border-slate-700/80 backdrop-blur-xs">🖼️ Đang tải ảnh...</span>'
      + '</div>';
    var img = containerEl.querySelector('#flashcardVisualImg');
    var badge = containerEl.querySelector('#flashcardVisualBadge');
    applyResolvedVisualToImg(img, badge, wordObj);
  }

  // ==================== MAIN TAB UI RENDERER ====================

  function renderLetterPatternHtml(wordStr, revealedIndices) {
    var chars = String(wordStr || '').split('');
    return chars.map(function (ch, idx) {
      if (ch === ' ') return '<span class="inline-block w-3"></span>';
      if (!/[a-zA-Z0-9]/.test(ch)) return '<span class="inline-flex items-center justify-center px-1 font-mono font-bold text-slate-400">' + escapeHtml(ch) + '</span>';
      var shown = revealedIndices.indexOf(idx) !== -1;
      return '<span class="inline-flex items-center justify-center w-7 h-8 sm:w-8 sm:h-9 rounded-lg border font-mono font-extrabold text-sm sm:text-base '
        + (shown
          ? 'bg-indigo-600/30 border-indigo-400 text-amber-300'
          : 'bg-slate-900/70 border-slate-700 text-slate-500')
        + '">' + (shown ? escapeHtml(ch.toUpperCase()) : '_') + '</span>';
    }).join('');
  }

  function render() {
    if (typeof document === 'undefined') return;
    var rootEl = document.getElementById('tab-pictureguess');
    if (!rootEl) return;

    var g = getGlobal();
    var rt = getStudyRuntime();
    var units = (g.APP_DATA && Array.isArray(g.APP_DATA.units)) ? g.APP_DATA.units : [];
    var curDay = (rt.missionRegistry && rt.missionRegistry.currentDay) || 1;

    var scopes = [
      { id: 'today_learned', label: '🎯 Hôm nay đã học' },
      { id: 'today_full', label: '📘 20 từ Ngày ' + curDay },
      { id: 'cumulative', label: '🔁 Ôn tích lũy' },
      { id: 'forgotten', label: '⚠️ Từ hay quên' },
      { id: 'unit', label: '📚 Theo Unit' }
    ];

    var headerHtml = ''
      + '<div class="glass-card rounded-2xl p-4 sm:p-5 space-y-4">'
      + '  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">'
      + '    <div>'
      + '      <div class="flex items-center gap-2 flex-wrap">'
      + '        <span class="px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 text-xs font-bold">🖼️ Luyện Nhớ Hình Ảnh</span>'
      + '        <span class="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-bold">' + escapeHtml(state.deckMeta.label || ('Ngày ' + curDay)) + '</span>'
      + '      </div>'
      + '      <h2 class="text-xl sm:text-2xl font-black text-white mt-1">Nhìn Hình Đoán Từ Đã Học Hôm Nay</h2>'
      + '      <p class="text-xs text-slate-400 mt-0.5">Nhìn ảnh thực tế / minh họa ngữ cảnh → đoán đúng từ tiếng Anh · Tự động đồng bộ vào SRS, Từ hay quên &amp; Điểm thực học.</p>'
      + '    </div>'
      + '    <div class="flex items-center gap-2 shrink-0 flex-wrap">'
      + '      <button type="button" onclick="PictureVocabEngine.startRound({ scope: PictureVocabEngine.getState().scope })" class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow transition cursor-pointer">🔀 Đảo lại &amp; Bắt đầu mới</button>'
      + '    </div>'
      + '  </div>'
      + '  <div class="flex flex-wrap items-center gap-2">'
      + scopes.map(function (sc) {
          var active = state.scope === sc.id;
          return '<button type="button" onclick="PictureVocabEngine.startRound({ scope: \'' + sc.id + '\' })" class="px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer '
            + (active
              ? 'bg-indigo-600 text-white border-indigo-400 shadow'
              : 'bg-slate-900/70 text-slate-300 border-slate-700 hover:border-slate-500')
            + '">' + sc.label + '</button>';
        }).join('')
      + (state.scope === 'unit'
          ? '<select id="picGuessUnitSelect" onchange="PictureVocabEngine.startRound({ scope: \'unit\', unitIndex: this.value })" class="bg-slate-900 border border-indigo-500/50 text-xs font-bold text-amber-300 rounded-xl px-3 py-1.5 outline-none max-w-[240px]">'
            + units.map(function (u, idx) {
                return '<option value="' + idx + '"' + (idx === state.unitIndex ? ' selected' : '') + '>' + escapeHtml(u.unitTitle || ('Unit ' + (idx + 1))) + '</option>';
              }).join('')
            + '</select>'
          : '')
      + '  </div>'
      + '  <div class="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">'
      + '    <div class="flex items-center gap-1.5 flex-wrap">'
      + '      <button type="button" id="btnPicModeQuiz" onclick="PictureVocabEngine.setMode(\'quiz\')" class="px-3 py-1.5 rounded-lg font-bold border transition cursor-pointer '
      + (state.mode === 'quiz' ? 'bg-emerald-600 text-white border-emerald-400' : 'bg-slate-900/70 text-slate-300 border-slate-700') + '">🅰️ Trắc nghiệm 4 đáp án</button>'
      + '      <button type="button" id="btnPicModeTyping" onclick="PictureVocabEngine.setMode(\'typing\')" class="px-3 py-1.5 rounded-lg font-bold border transition cursor-pointer '
      + (state.mode === 'typing' ? 'bg-emerald-600 text-white border-emerald-400' : 'bg-slate-900/70 text-slate-300 border-slate-700') + '">⌨️ Gõ chính tả</button>'
      + '    </div>'
      + '    <div class="flex items-center gap-2 flex-wrap">'
      + '      <button type="button" id="btnPicToggleMeaning" onclick="PictureVocabEngine.toggleVietnameseHint()" class="px-3 py-1.5 rounded-lg font-bold border transition cursor-pointer '
      + (state.showMeaningHint ? 'bg-amber-500/20 text-amber-300 border-amber-500/40' : 'bg-slate-900/70 text-slate-400 border-slate-700') + '">'
      + (state.showMeaningHint ? '👁️ Đang hiện gợi ý Việt' : '🙈 Đang ẩn nghĩa Việt (Nhìn hình 100%)') + '</button>'
      + '      <button type="button" onclick="PictureVocabEngine.toggleSvgMode()" class="px-2.5 py-1.5 rounded-lg font-bold border bg-slate-900/70 text-slate-300 border-slate-700 hover:border-slate-500 cursor-pointer">'
      + (state.preferSvgOnly ? '🎨 Đang dùng Thẻ SVG' : '🖼️ Ảnh thật + Dự phòng SVG') + '</button>'
      + '    </div>'
      + '  </div>'
      + (state.scope === 'today_learned' && state.deckMeta.usedFallbackToday20
          ? '<div class="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">💡 Hôm nay bạn chưa bấm lật thẻ nào bên tab <strong>Thẻ Từ</strong>, nên hệ thống tự động nạp sẵn <strong>20 từ mục tiêu Ngày ' + curDay + '</strong> để bạn nhìn hình luyện trước!</div>'
          : '')
      + '</div>';

    var bodyHtml = '';
    if (!state.queue || state.queue.length === 0) {
      bodyHtml = ''
        + '<div class="glass-card rounded-2xl p-8 text-center space-y-3">'
        + '  <div class="text-4xl">🖼️</div>'
        + '  <h3 class="text-lg font-bold text-white">Chưa có từ nào trong bộ lọc này</h3>'
        + '  <p class="text-xs text-slate-400">Hãy chuyển sang bộ 20 từ Ngày ' + curDay + ' hoặc sang tab Thẻ Từ lật vài từ hôm nay nhé.</p>'
        + '  <button type="button" onclick="PictureVocabEngine.startRound({ scope: \'today_full\' })" class="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs">Nạp 20 từ Ngày ' + curDay + '</button>'
        + '</div>';
      rootEl.innerHTML = headerHtml + bodyHtml;
      return;
    }

    if (state.roundFinished) {
      var totalAttempts = state.correctCount + state.wrongCount;
      var accPct = totalAttempts > 0 ? Math.round((state.correctCount / totalAttempts) * 100) : 0;
      bodyHtml = ''
        + '<div class="glass-card rounded-2xl p-6 sm:p-8 text-center space-y-5 border border-emerald-500/40">'
        + '  <div class="text-4xl">🏆</div>'
        + '  <div>'
        + '    <h3 class="text-2xl font-black text-white">Hoàn Thành Lượt Nhìn Hình Đoán Từ!</h3>'
        + '    <p class="text-xs text-slate-400 mt-1">Đã ghi nhận toàn bộ kết quả vào SRS, Sổ từ hay quên và Điểm thực học (XP).</p>'
        + '  </div>'
        + '  <div class="grid grid-cols-3 gap-3 max-w-md mx-auto">'
        + '    <div class="p-3 rounded-xl bg-slate-900/70 border border-slate-800"><div class="text-[11px] text-slate-400">Đúng</div><div class="text-2xl font-black text-emerald-400">' + state.correctCount + '</div></div>'
        + '    <div class="p-3 rounded-xl bg-slate-900/70 border border-slate-800"><div class="text-[11px] text-slate-400">Chính xác</div><div class="text-2xl font-black text-cyan-400">' + accPct + '%</div></div>'
        + '    <div class="p-3 rounded-xl bg-slate-900/70 border border-slate-800"><div class="text-[11px] text-slate-400">Điểm</div><div class="text-2xl font-black text-amber-400">' + state.score + '</div></div>'
        + '  </div>'
        + (state.missedWordsInRound.length > 0
            ? '<div class="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-left max-w-lg mx-auto">'
              + '<div class="text-xs font-bold text-rose-300 mb-1.5">⚠️ Các từ vừa đoán nhầm (đã tự lưu vào Từ Hay Quên để ôn lại):</div>'
              + '<div class="flex flex-wrap gap-1.5">'
              + state.missedWordsInRound.map(function (mw) {
                  return '<span class="px-2 py-1 rounded-lg bg-slate-900/80 border border-rose-500/40 text-xs text-white font-semibold">' + escapeHtml(mw.word) + ' <span class="text-slate-400 font-normal">(' + escapeHtml(mw.meaning_vi || '') + ')</span></span>';
                }).join('')
              + '</div></div>'
            : '')
        + '  <div class="flex flex-wrap items-center justify-center gap-3">'
        + '    <button type="button" onclick="PictureVocabEngine.startRound({ scope: PictureVocabEngine.getState().scope })" class="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow cursor-pointer">🔄 Chơi Lượt Mới (Đảo Từ)</button>'
        + '    <button type="button" onclick="switchTab(\'profile\')" class="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold text-xs border border-amber-500/40 cursor-pointer">📊 Xem Số Liệu Thực Học</button>'
        + '  </div>'
        + '</div>';
      rootEl.innerHTML = headerHtml + bodyHtml;
      return;
    }

    var cur = state.queue[state.currentIndex];
    var pct = Math.round(((state.currentIndex + (state.answered ? 1 : 0)) / Math.max(1, state.queue.length)) * 100);
    var maskedExample = maskWordInSentence(cur.example || '', cur.word);

    bodyHtml = ''
      + '<div class="glass-card rounded-2xl p-4 sm:p-6 space-y-4 border border-indigo-500/30 max-w-2xl mx-auto">'
      + '  <div class="flex items-center justify-between gap-2 text-xs flex-wrap">'
      + '    <span class="font-bold text-slate-300">Thẻ <strong class="text-amber-300">' + (state.currentIndex + 1) + ' / ' + state.queue.length + '</strong>'
      + (cur._isRetry ? ' <span class="ml-1 px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px]">🔁 Ôn lại từ vừa sai</span>' : '')
      + ' <span class="ml-1 px-2 py-0.5 rounded-full bg-slate-800 text-cyan-300 text-[10px]">' + escapeHtml(cur._picOrigin || '') + '</span></span>'
      + '    <div class="flex items-center gap-3 font-mono font-bold">'
      + '      <span class="text-emerald-400">✓ ' + state.correctCount + '</span>'
      + '      <span class="text-rose-400">✗ ' + state.wrongCount + '</span>'
      + '      <span class="text-amber-300">⭐ ' + state.score + 'đ</span>'
      + '    </div>'
      + '  </div>'
      + '  <div class="w-full bg-slate-800 h-2 rounded-full overflow-hidden">'
      + '    <div class="h-full bg-gradient-to-r from-indigo-500 via-cyan-400 to-emerald-400 transition-all duration-300" style="width:' + pct + '%;"></div>'
      + '  </div>'
      // Visual Stage
      + '  <div class="relative rounded-2xl overflow-hidden border border-slate-700/80 bg-slate-950/70 shadow-lg">'
      + '    <img id="picQuizMainImg" alt="Nhìn hình đoán từ" class="w-full h-52 sm:h-64 object-contain bg-slate-950/50 mx-auto" />'
      + '    <div class="flex items-center justify-between gap-2 px-3 py-2 bg-slate-900/90 border-t border-slate-800 text-[11px] flex-wrap">'
      + '      <span id="picQuizImgSourceBadge" class="text-slate-300 font-semibold">🖼️ Đang tải ảnh minh họa...</span>'
      + '      <div class="flex items-center gap-1.5">'
      + '        <button type="button" onclick="PictureVocabEngine.speakCurrentTargetAudio()" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-indigo-600 text-slate-200 font-bold transition cursor-pointer" title="Nghe phát âm để đoán kèm thính giác">🔊 Nghe từ</button>'
      + '        <button type="button" onclick="PictureVocabEngine.promptCustomImageForCurrentWord()" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 font-bold transition cursor-pointer" title="Tự dán link ảnh cá nhân cho từ này">📷 Đổi ảnh</button>'
      + '        <button type="button" onclick="PictureVocabEngine.requestAiVisualHint()" class="px-2.5 py-1 rounded-lg bg-indigo-600/30 hover:bg-indigo-600 text-indigo-200 font-bold border border-indigo-500/40 transition cursor-pointer">' + (state.aiSceneLoading ? '⏳ AI...' : '🤖 AI gợi ý cảnh') + '</button>'
      + '      </div>'
      + '    </div>'
      + '  </div>'
      // Meaning & Context Hint Bar
      + '  <div class="p-3 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1.5 text-center">'
      + (state.showMeaningHint
          ? '<div class="text-sm sm:text-base font-bold text-amber-300">🇻🇳 ' + escapeHtml(cur.meaning_vi || 'Hãy đoán từ tiếng Anh phù hợp') + ' <span class="text-xs font-mono text-indigo-300">(' + escapeHtml(cur.pos || 'word') + ')</span></div>'
          : '<div class="text-xs font-bold text-slate-400">🙈 Chế độ thử thách: Đã ẩn nghĩa tiếng Việt — Loại từ: <span class="text-indigo-300 font-mono">' + escapeHtml(cur.pos || 'word') + '</span></div>')
      + (state.showExampleHintOnCurrent && maskedExample
          ? '<div class="text-xs text-emerald-300 italic">“' + escapeHtml(maskedExample) + '”</div>'
          : '')
      + (state.aiSceneHint
          ? '<div class="text-xs text-cyan-300 bg-cyan-950/40 border border-cyan-500/30 rounded-lg p-2 mt-1">🤖 <strong>Gợi ý cảnh AI:</strong> ' + escapeHtml(state.aiSceneHint) + '</div>'
          : '')
      + '  </div>';

    if (state.mode === 'quiz') {
      bodyHtml += ''
        + '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5" id="picQuizOptionsGrid">'
        + state.currentOptions.map(function (opt, idx) {
            var isTarget = normalizeWordKey(opt.word) === normalizeWordKey(cur.word);
            var isUserPicked = state.lastResult && normalizeWordKey(state.lastResult.userGuess) === normalizeWordKey(opt.word);
            var btnCls = 'p-3.5 rounded-xl border text-left font-bold transition flex items-center justify-between gap-2 cursor-pointer ';
            if (state.answered) {
              if (isTarget) {
                btnCls += 'bg-emerald-600/25 border-emerald-400 text-emerald-200 ring-2 ring-emerald-400/50';
              } else if (isUserPicked && !state.lastResult.isCorrect) {
                btnCls += 'bg-rose-600/25 border-rose-400 text-rose-200';
              } else {
                btnCls += 'bg-slate-900/50 border-slate-800 text-slate-500 opacity-70';
              }
            } else {
              btnCls += 'bg-slate-900/80 border-slate-700 text-white hover:border-indigo-400 hover:bg-indigo-950/50 active:scale-98';
            }
            return '<button type="button" ' + (state.answered ? 'disabled' : '') + ' data-pic-opt="' + escapeHtml(opt.word) + '" onclick="PictureVocabEngine.evaluateGuess(this.getAttribute(\'data-pic-opt\'))" class="' + btnCls + '">'
              + '<span class="flex items-center gap-2.5"><span class="w-6 h-6 rounded-lg bg-slate-800 border border-slate-700 text-[11px] font-mono text-amber-300 flex items-center justify-center shrink-0">' + (idx + 1) + '</span>'
              + '<span class="text-sm sm:text-base">' + escapeHtml(opt.word) + '</span></span>'
              + '<span class="text-[11px] font-mono text-slate-400">' + escapeHtml(opt.pos || '') + '</span>'
              + '</button>';
          }).join('')
        + '</div>'
        + (!state.answered
            ? '<div class="flex justify-center pt-1"><button type="button" onclick="PictureVocabEngine.toggleExampleHint()" class="text-xs font-semibold text-cyan-300 hover:underline cursor-pointer">' + (state.showExampleHintOnCurrent ? 'Ẩn câu ví dụ' : '📝 Hiện câu ví dụ che từ') + '</button></div>'
            : '');
    } else {
      bodyHtml += ''
        + '<div class="space-y-3">'
        + '  <div class="flex flex-wrap items-center justify-center gap-1.5">' + renderLetterPatternHtml(cur.word, state.revealedIndices) + '</div>'
        + '  <form onsubmit="event.preventDefault(); PictureVocabEngine.evaluateGuess(document.getElementById(\'picGuessTypingInput\').value);" class="flex flex-col sm:flex-row gap-2">'
        + '    <input id="picGuessTypingInput" type="text" autocomplete="off" spellcheck="false" ' + (state.answered ? 'disabled' : '') + ' placeholder="Gõ từ tiếng Anh bạn đoán..." class="flex-1 bg-slate-900 border border-indigo-500/40 rounded-xl px-4 py-2.5 text-sm font-bold text-white outline-none focus:border-cyan-400" value="' + (state.lastResult ? escapeHtml(state.lastResult.userGuess) : '') + '" />'
        + (!state.answered
            ? '<button type="submit" class="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow transition cursor-pointer">✓ Kiểm tra</button>'
            : '')
        + '  </form>'
        + (!state.answered
            ? '<div class="flex flex-wrap items-center justify-center gap-2 text-xs">'
              + '<button type="button" onclick="PictureVocabEngine.revealOneLetterHint()" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 font-bold cursor-pointer">💡 Gợi ý 1 chữ cái</button>'
              + '<button type="button" onclick="PictureVocabEngine.toggleExampleHint()" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/30 font-bold cursor-pointer">' + (state.showExampleHintOnCurrent ? 'Ẩn câu ví dụ' : '📝 Câu ví dụ che từ') + '</button>'
              + '</div>'
            : '')
        + '</div>';
    }

    if (state.answered && state.lastResult) {
      var r = state.lastResult;
      bodyHtml += ''
        + '<div class="p-3.5 rounded-xl border ' + (r.isCorrect ? 'bg-emerald-950/40 border-emerald-500/50' : 'bg-rose-950/40 border-rose-500/50') + ' space-y-2">'
        + '  <div class="flex items-center justify-between gap-2 flex-wrap">'
        + '    <span class="font-extrabold text-sm ' + (r.isCorrect ? 'text-emerald-300' : 'text-rose-300') + '">'
        + (r.isCorrect ? '🎉 Chính xác! ' : '✗ Chưa đúng! Đáp án chuẩn là: ')
        + '<strong class="text-white underline">' + escapeHtml(r.targetWord) + '</strong> '
        + '<span class="font-mono text-xs text-indigo-300">' + escapeHtml(r.pron || '') + '</span>'
        + '    </span>'
        + '    <button type="button" onclick="PictureVocabEngine.speakCurrentTargetAudio()" class="px-2.5 py-1 rounded-lg bg-slate-800 text-cyan-300 text-xs font-bold cursor-pointer">🔊 Nghe lại</button>'
        + '  </div>'
        + (r.meaningVi ? '<div class="text-xs text-amber-300 font-semibold">🇻🇳 ' + escapeHtml(r.meaningVi) + '</div>' : '')
        + (r.meaningEn ? '<div class="text-xs text-slate-300">🇬🇧 ' + escapeHtml(r.meaningEn) + '</div>' : '')
        + (r.example ? '<div class="text-xs text-emerald-300/90 italic">“' + escapeHtml(r.example) + '”</div>' : '')
        + '  <button type="button" id="btnPicQuizNext" onclick="PictureVocabEngine.nextCard()" class="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow transition cursor-pointer">'
        + (state.currentIndex + 1 >= state.queue.length ? '🏁 Hoàn thành & Xem tổng kết' : '➡️ Câu tiếp theo') + '</button>'
        + '</div>';
    }

    bodyHtml += '</div>';
    rootEl.innerHTML = headerHtml + bodyHtml;

    var mainImg = document.getElementById('picQuizMainImg');
    var srcBadge = document.getElementById('picQuizImgSourceBadge');
    applyResolvedVisualToImg(mainImg, srcBadge, cur);
  }

  function init(options) {
    var opts = options || {};
    if (!state.initialized || opts.forceReload || opts.scope) {
      state.initialized = true;
      startRound(opts);
    } else {
      render();
    }
  }

  return {
    init: init,
    startRound: startRound,
    evaluateGuess: evaluateGuess,
    nextCard: nextCard,
    finishRound: finishRound,
    revealOneLetterHint: revealOneLetterHint,
    toggleExampleHint: toggleExampleHint,
    toggleVietnameseHint: toggleVietnameseHint,
    setMode: setMode,
    toggleSvgMode: toggleSvgMode,
    requestAiVisualHint: requestAiVisualHint,
    promptCustomImageForCurrentWord: promptCustomImageForCurrentWord,
    saveCustomWordImage: saveCustomWordImage,
    speakCurrentTargetAudio: speakCurrentTargetAudio,
    collectDeckByScope: collectDeckByScope,
    resolveWordImageSync: resolveWordImageSync,
    buildContextualSvgDataUrl: buildContextualSvgDataUrl,
    renderInlineCardVisual: renderInlineCardVisual,
    getState: function () { return state; }
  };
});
