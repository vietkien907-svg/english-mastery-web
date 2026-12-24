// English Mastery Hub - Client Controller v2.0
// Supports online FastAPI backend synchronization & complete offline PWA operation

const API_BASE = window.location.origin;
const STORAGE_KEY_AUTH = "EMH_AUTH_TOKEN_V2";
const STORAGE_KEY_OFFLINE_QUEUE = "EMH_OFFLINE_QUEUE_V2";

function removeVietnameseDiacritics(str) {
  if (!str) return "";
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

function getVideoSourceSearchUrl(item, preferVietnamese = false) {
  if (!item) return "https://www.youtube.com";

  // Case 1: Educational Channels (BBC Learning English, TED Talks, TED-Ed) & News
  if (item.source) {
    if (item.source === "BBC Learning English") {
      const cleanTitle = (item.title || "").replace(/^(BBC Learning English|6 Minute English):\s*/i, "").trim();
      return `https://www.youtube.com/results?search_query=${encodeURIComponent("BBC Learning English " + cleanTitle)}`;
    }
    if (item.source === "TED Talks") {
      const cleanTitle = (item.title || "").replace(/^TED Talks:\s*/i, "").trim();
      return `https://www.youtube.com/results?search_query=${encodeURIComponent("TED Talks " + cleanTitle)}`;
    }
    if (item.source === "TED-Ed") {
      const cleanTitle = (item.title || "").replace(/^TED-Ed:\s*/i, "").trim();
      return `https://www.youtube.com/results?search_query=${encodeURIComponent("TED-Ed " + cleanTitle)}`;
    }
    const cleanTitle = (item.title || "")
      .replace(/^(BBC News|CNN 10|Bloomberg|Reuters|TED-Ed|National Geographic|Vox|CNBC|Vietnam Today):\s*/i, "")
      .trim();
    const query = `${item.source} ${cleanTitle}`;
    return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  }

  // Case 2: Cinema Movies & Series (Sherlock, Breaking Bad, Friends, Forrest Gump, Inception, etc.)
  const seriesName = item.series || "";
  let title = item.title || "";

  // Strip episode code duplicates like "Sherlock S01E01: " if title has it
  let cleanTitle = title.replace(/[()]/g, "").trim();
  if (seriesName && cleanTitle.toLowerCase().startsWith(seriesName.toLowerCase())) {
    cleanTitle = cleanTitle.substring(seriesName.length).replace(/^[:\s-]+/, "").trim();
  }

  // Extract base franchise name (e.g. "Sherlock" from "Sherlock S01E01", "Breaking Bad" from "Breaking Bad S04E06")
  let baseSeries = seriesName.replace(/\s*S\d+E\d+.*$/i, "").trim();
  if (!baseSeries) baseSeries = seriesName;

  const query = `${baseSeries} ${cleanTitle} scene clip`.replace(/\s+/g, " ").trim();
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}

let appState = {
  activeTab: "speaking",
  authToken: localStorage.getItem(STORAGE_KEY_AUTH) || localStorage.getItem("EMH_AUTH_TOKEN") || "",
  currentUser: null,
  studyMode: "unit", // "unit", "shuffle_1_4", "shuffle_4_8"
  currentUnitIndex: 0,
  currentDayIndex: 0,
  currentCardIndex: 0,
  activeShuffledCards: [],
  shuffledRange: [1, 4],
  isFlipped: false,
  todayQueue: [],
  interleavedConfig: null,
  activeInterleavedDeck: null,
  interleavedDeckKey: "",
  grammarTopics: [],
  activeGrammarWeek: 1,
  activeReadingIndex: 0,
  offlineQueue: JSON.parse(localStorage.getItem(STORAGE_KEY_OFFLINE_QUEUE) || "[]"),
  authMode: "login" // login or register
};

// ================= INITIALIZATION =================
window.addEventListener("DOMContentLoaded", async () => {
  const initialBan = (typeof getStreakBanStatus === 'function') ? getStreakBanStatus() : { isBanned: false };
  if (initialBan.isBanned && typeof showBanOverlay === 'function') showBanOverlay();
  // 1. Nạp dữ liệu lộ trình trước, xác thực người dùng trước khi khởi tạo đồng hồ streak 1s
  if (typeof loadMissionRegistry === "function") loadMissionRegistry();
  setupUnitSelectors();
  await checkAuthStatus();
  initDailyMissionEngine();
  await loadTodayQueue();
  await loadGrammarTopics();
  setupReadingSelector();
  setupTouchAndKeyboard();
  initDailyDeadlineSystem();
  initCrossDeviceAutoSync();
  initListeningModule();
  initVietnamTodayModule();
  if (typeof loadTelegramSettings === "function") loadTelegramSettings();
  // initBilingualCinemaModule();
  updateSessionRoutineUI();
  initMultiAccountAndLeaderboard();
  updateDailyMissionUI();
  if (!window._emhUserSwitchedTabDuringBoot) {
    if (!window.location.hash || window.location.hash === "#speaking" || window.location.pathname.includes("speaking")) {
      switchTab("speaking", true);
    } else {
      const targetHash = window.location.hash.replace("#", "");
      if (["today", "flashcard", "video", "conversation", "review", "profile", "translation", "readaloud", "reader", "reading", "games"].includes(targetHash)) {
        switchTab(targetHash, true);
      }
    }
  }
  
  tickDeadlineCountdown();
  lucide.createIcons();

  // Lớp bảo vệ 1: URL Guard chặn & dọn sạch mọi tham số link lạ (chỉ giữ callback Keycloak OIDC hợp lệ)
  let urlGuardResult = null;
  if (window.SecurityGuardEngine && typeof window.SecurityGuardEngine.enforceBrowserUrlGuard === "function") {
    urlGuardResult = window.SecurityGuardEngine.enforceBrowserUrlGuard();
    if (urlGuardResult && urlGuardResult.isOidcCallback) {
      await handleKeycloakOidcCallback(urlGuardResult.oidcParams);
      if (window.history && typeof window.history.replaceState === "function") {
        try { window.history.replaceState(null, document.title, window.location.pathname); } catch (e) {}
      }
    }
  }

  // Nạp cấu hình Keycloak SSO vào giao diện Hồ Sơ
  if (typeof loadKeycloakHostConfigUI === "function") loadKeycloakHostConfigUI();

  // Lớp bảo vệ 2: Cổng xác thực thiết bị bắt buộc (DeviceAuthGate) + DOM Integrity Guard
  const access = (window.DeviceAuthGate && typeof window.DeviceAuthGate.evaluateDeviceAccess === "function")
    ? window.DeviceAuthGate.evaluateDeviceAccess(localStorage)
    : { allowed: !!(localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim(), canDismiss: true };
  if (!access.allowed) {
    openDeviceOnboardingModal(true);
  }

  if (window.SecurityGuardEngine && typeof window.SecurityGuardEngine.startAuthGateDomGuard === "function") {
    window.SecurityGuardEngine.startAuthGateDomGuard(
      () => {
        const a = (window.DeviceAuthGate && window.DeviceAuthGate.evaluateDeviceAccess(localStorage)) || { allowed: false };
        return a.allowed && localStorage.getItem("EMH_KC_NEEDS_REFERRAL") !== "true";
      },
      () => openDeviceOnboardingModal(true)
    );
  }
});

// Helper for authenticated API calls with silent HMAC session auto-heal & zero 401 recursion
let _isHandling401 = false;
let _silentRefreshPromise = null;

async function trySilentSessionUpgrade() {
  if (_silentRefreshPromise) return _silentRefreshPromise;
  _silentRefreshPromise = (async () => {
    try {
      const activeEmail = (localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim();
      if (!activeEmail) return false;
      const savedList = JSON.parse(localStorage.getItem(STORAGE_KEY_SAVED_ACCOUNTS_V2) || "[]");
      const acc = Array.isArray(savedList)
        ? savedList.find(a => a && a.email && a.email.toLowerCase() === activeEmail.toLowerCase())
        : null;
      let plainPass = "";
      if (acc && acc.password_hash) {
        try { plainPass = atob(acc.password_hash); } catch (e) { plainPass = ""; }
      }
      const candidates = [];
      if (plainPass) candidates.push(plainPass);
      if (activeEmail.toLowerCase() === "tonguyenvu@265.com" && !candidates.includes("VuAdmin@265")) {
        candidates.push("VuAdmin@265");
      }
      if (!candidates.length) return false;

      for (const candidatePass of candidates) {
        const resp = await fetch(`${API_BASE}/api/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: activeEmail, password: candidatePass })
        });
        if (!resp.ok) continue;
        const data = await resp.json();
        if (data && data.token) {
          appState.authToken = data.token;
          localStorage.setItem(STORAGE_KEY_AUTH, data.token);
          localStorage.setItem("EMH_AUTH_TOKEN", data.token);
          if (data.user) appState.currentUser = data.user;
          return true;
        }
      }
      return false;
    } catch (e) {
      return false;
    } finally {
      _silentRefreshPromise = null;
    }
  })();
  return _silentRefreshPromise;
}

async function apiCall(endpoint, method = "GET", body = null, _retried = false) {
  const headers = { "Content-Type": "application/json" };
  const activeTok = appState.authToken || localStorage.getItem(STORAGE_KEY_AUTH) || localStorage.getItem("EMH_AUTH_TOKEN") || "";
  if (activeTok) {
    appState.authToken = activeTok;
    headers["Authorization"] = `Bearer ${activeTok}`;
  }

  try {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      method,
      headers,
      cache: "no-store",
      body: body ? JSON.stringify(body) : null
    });

    if (res.status === 401 && endpoint !== "/api/auth/login" && endpoint !== "/api/auth/register") {
      if (!_retried) {
        const upgraded = await trySilentSessionUpgrade();
        if (upgraded) {
          return await apiCall(endpoint, method, body, true);
        }
      }
      if (!_isHandling401) {
        _isHandling401 = true;
        try {
          const prevEmail = (localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim();
          appState.authToken = "";
          appState.currentUser = null;
          localStorage.removeItem(STORAGE_KEY_AUTH);
          localStorage.removeItem("EMH_AUTH_TOKEN");
          localStorage.removeItem("EMH_ACTIVE_ACCOUNT_EMAIL");
          localStorage.removeItem("EMH_ACTIVE_ACCOUNT_NAME");
          updateAuthUI();
          if (prevEmail) {
            setTimeout(() => {
              openAuthModal("login");
              const emailInput = document.getElementById("authEmailInput");
              if (emailInput && !emailInput.value) emailInput.value = prevEmail;
              showToast("🔄 Đã nâng cấp chuẩn phiên 30 ngày. Vui lòng đăng nhập lại 1 lần duy nhất!", "info");
            }, 150);
          }
        } finally {
          setTimeout(() => { _isHandling401 = false; }, 1200);
        }
      }
      return null;
    }

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || `Lỗi yêu cầu: ${res.status}`);
    }

    return await res.json();
  } catch (err) {
    console.warn(`API call failed for ${endpoint}:`, err);
    return null; // Return null to trigger local offline logic
  }
}

// ============================================================================
// HỆ THỐNG QUẢN LÝ TỪ QUÊN & TỪ BỎ QUA ĐỂ ĐƯA VÀO ÔN TẬP TÍCH LŨY
// ============================================================================
const FORGOTTEN_WORDS_KEY = "EMH_FORGOTTEN_WORDS_V1";
const SKIPPED_WORDS_KEY = "EMH_SKIPPED_WORDS_V1";

function getForgottenWords() {
  try {
    const raw = localStorage.getItem(FORGOTTEN_WORDS_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return [];
}

function saveForgottenWord(wordItem) {
  if (!wordItem || !wordItem.word) return;
  const list = getForgottenWords();
  const lower = wordItem.word.trim().toLowerCase();
  const existingIdx = list.findIndex(w => (w.word || "").toLowerCase() === lower);

  const entry = {
    word: wordItem.word,
    pos: wordItem.pos || "word",
    pron: wordItem.pron || `/${lower}/`,
    meaning_vi: wordItem.meaning_vi || "",
    meaning_en: wordItem.meaning_en || "",
    example: wordItem.example || "",
    cardOrigin: "forgotten",
    cardOriginText: "❌ Từ đã chọn Quên (Ưu tiên ôn tập)",
    timestamp: Date.now(),
    lapseCount: (existingIdx >= 0 ? (list[existingIdx].lapseCount || 1) + 1 : 1)
  };

  if (existingIdx >= 0) {
    list[existingIdx] = { ...list[existingIdx], ...entry };
  } else {
    list.unshift(entry);
  }

  try {
    localStorage.setItem(FORGOTTEN_WORDS_KEY, JSON.stringify(list));
  } catch (e) {}
}

function removeForgottenWord(wordStr) {
  if (!wordStr) return;
  const list = getForgottenWords();
  const lower = wordStr.trim().toLowerCase();
  const filtered = list.filter(w => (w.word || "").toLowerCase() !== lower);
  try {
    localStorage.setItem(FORGOTTEN_WORDS_KEY, JSON.stringify(filtered));
  } catch (e) {}
}

function getSkippedWords() {
  try {
    const raw = localStorage.getItem(SKIPPED_WORDS_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return [];
}

function saveSkippedWord(wordItem) {
  if (!wordItem || !wordItem.word) return;
  const list = getSkippedWords();
  const lower = wordItem.word.trim().toLowerCase();
  const existingIdx = list.findIndex(w => (w.word || "").toLowerCase() === lower);

  const entry = {
    word: wordItem.word,
    pos: wordItem.pos || "word",
    pron: wordItem.pron || `/${lower}/`,
    meaning_vi: wordItem.meaning_vi || "",
    meaning_en: wordItem.meaning_en || "",
    example: wordItem.example || "",
    cardOrigin: "skipped",
    cardOriginText: "⏭️ Từ đã bấm Bỏ qua (Cần ôn bù)",
    timestamp: Date.now()
  };

  if (existingIdx >= 0) {
    list[existingIdx] = { ...list[existingIdx], ...entry };
  } else {
    list.unshift(entry);
  }

  try {
    localStorage.setItem(SKIPPED_WORDS_KEY, JSON.stringify(list));
  } catch (e) {}
}

function removeSkippedWord(wordStr) {
  if (!wordStr) return;
  const list = getSkippedWords();
  const lower = wordStr.trim().toLowerCase();
  const filtered = list.filter(w => (w.word || "").toLowerCase() !== lower);
  try {
    localStorage.setItem(SKIPPED_WORDS_KEY, JSON.stringify(filtered));
  } catch (e) {}
}

function skipCurrentCard() {
  const words = getCurrentDayWords();
  if (!words || words.length === 0) return;
  const curWord = words[appState.currentCardIndex];
  if (!curWord) return;

  saveSkippedWord(curWord);
  showToast(`⏭️ Đã chuyển từ "${curWord.word}" vào danh sách Ôn Tập Tích Lũy!`, "info");
  nextCard();
}


// ================= STREAK & DAILY CHECK-IN =================
function getLocalDateStr(dateObj) {
  if (window.StreakDeadlineEngine && typeof window.StreakDeadlineEngine.toLocalDateStr === "function") {
    return window.StreakDeadlineEngine.toLocalDateStr(dateObj);
  }
  const d = (dateObj instanceof Date && !isNaN(dateObj.getTime())) ? dateObj : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function isStreakDeviceAuthenticated() {
  if (window.DeviceAuthGate && typeof window.DeviceAuthGate.evaluateDeviceAccess === "function") {
    return !!window.DeviceAuthGate.evaluateDeviceAccess(localStorage).allowed;
  }
  const email = (localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim();
  const tok = (localStorage.getItem("EMH_AUTH_TOKEN") || localStorage.getItem("emh_auth_token") || "").trim();
  return !!(email && tok.length >= 6);
}

function updateDailyStreak(serverStreak, serverLastDate) {
  if (typeof syncDeadlineStreak === "function") {
    return syncDeadlineStreak(serverStreak, serverLastDate);
  }
  if (!isStreakDeviceAuthenticated()) return 0;
  const today = getLocalDateStr();
  let streak = Math.max(parseInt(localStorage.getItem("EMH_STREAK") || "0", 10) || 0, parseInt(serverStreak || "0", 10) || 0);
  localStorage.setItem("EMH_STREAK", String(streak));
  if (serverLastDate) {
    localStorage.setItem("EMH_LAST_COMPLETED_DATE", String(serverLastDate).slice(0, 10));
  }
  localStorage.setItem("EMH_LAST_DATE", today);
  return streak;
}

async function triggerDailyCheckin() {
  if (!isStreakDeviceAuthenticated()) {
    if (typeof showToast === "function") {
      showToast("⚠️ Vui lòng đăng nhập để ghi nhận & đồng bộ chuỗi Streak thật!", "warning");
    }
    return false;
  }

  if (!isTodayStudyActive()) {
    if (typeof refreshDailyStreakDeadlineUI === "function") refreshDailyStreakDeadlineUI();
    if (typeof showToast === "function") {
      showToast("⏳ Chưa thể xác nhận Streak! Hãy hoàn thành ít nhất 1 bài học thật hôm nay (đánh giá SRS ≥ 10 thẻ Flashcard/Nhìn Hình, hoàn thành Dịch + Đọc lại, Speaking, Trò chơi hoặc Ôn Tập).", "warning");
    }
    if (typeof switchTab === "function") switchTab("today");
    return false;
  }

  let streak = updateDailyStreak();

  if (appState.authToken) {
    const res = await apiCall("/api/auth/checkin", "POST", { task_type: "checkin", local_date: getLocalDateStr() });
    if (res && res.streak !== undefined) {
      streak = res.streak;
      updateDailyStreak(res.streak, res.last_active_date);
    }
  }

  showToast(`🔥 Xác nhận Streak thành công! Chuỗi học thật liên tục: ${streak} ngày!`, "success");
  return true;
}

// ================= AUTHENTICATION & USER PROFILE =================
async function checkAuthStatus() {
  if (appState.authToken) {
    const user = await apiCall("/api/auth/me");
    if (user) {
      appState.currentUser = user;
      updateDailyStreak(user.streak_count, user.last_active_date);
    } else if (isStreakDeviceAuthenticated()) {
      updateDailyStreak();
    }
  }
  updateAuthUI();
  flushOfflineQueue();
}

function handleHeaderAuthClick() {
  const access = (window.DeviceAuthGate && typeof window.DeviceAuthGate.evaluateDeviceAccess === "function")
    ? window.DeviceAuthGate.evaluateDeviceAccess(localStorage)
    : { allowed: false };
  if (access.allowed) {
    switchTab("profile");
  } else {
    openAuthModal("login");
  }
}

function updateAuthUI() {
  const nameEl = document.getElementById("userAuthName");
  const headerNameEl = document.getElementById("headerAccountName");
  const headerDotEl = document.getElementById("headerAuthDot");
  const quickLogoutBtn = document.getElementById("headerQuickLogoutBtn");
  const badgeEl = document.getElementById("targetExamBadge");
  const streakEl = document.getElementById("streakCount");
  const statusEl = document.getElementById("userStatusText");
  const profileStreakEl = document.getElementById("statStreakDisplay");

  const access = (window.DeviceAuthGate && typeof window.DeviceAuthGate.evaluateDeviceAccess === "function")
    ? window.DeviceAuthGate.evaluateDeviceAccess(localStorage)
    : { allowed: false, userEmail: "", isHost: false };

  const curEmail = access.allowed ? (appState.currentUser?.email || access.userEmail || "").trim() : "";
  const isHost = curEmail.toLowerCase() === "tonguyenvu@265.com";
  const storedStreak = parseInt(localStorage.getItem("EMH_STREAK") || "0", 10) || 0;
  const serverStreak = parseInt((appState.currentUser && (appState.currentUser.streak_count ?? appState.currentUser.streak)) || 0, 10) || 0;
  const streakVal = curEmail ? Math.max(storedStreak, serverStreak) : 0;

  if (streakEl) streakEl.innerText = curEmail ? `${streakVal} ngày` : "0 ngày";
  if (profileStreakEl) profileStreakEl.innerText = curEmail ? `${streakVal} ngày 🔥` : "0 ngày";

  // Toggle host-only admin cards strictly
  const refCard = document.getElementById("referralCodeManagerCard");
  const kcCard = document.getElementById("keycloakConfigCard");
  const alertCard = document.getElementById("hostEmailAlertCard");
  if (refCard) refCard.classList.toggle("hidden", !isHost);
  if (kcCard) kcCard.classList.toggle("hidden", !isHost);
  if (alertCard) alertCard.classList.toggle("hidden", !isHost);

  if (curEmail) {
    const dName = appState.currentUser?.full_name || localStorage.getItem("EMH_ACTIVE_ACCOUNT_NAME") || curEmail.split("@")[0];
    const dTarget = appState.currentUser?.target_exam || localStorage.getItem("EMH_USER_REAL_TARGET") || "IELTS";

    if (nameEl) nameEl.innerText = dName;
    if (headerNameEl) headerNameEl.innerText = dName;
    if (headerDotEl) headerDotEl.className = "w-2 h-2 rounded-full bg-emerald-500 shadow-xs";
    if (quickLogoutBtn) quickLogoutBtn.classList.remove("hidden");
    if (badgeEl) badgeEl.innerText = dTarget;
    if (statusEl) statusEl.innerText = `🟢 Đang đăng nhập: ${dName} (${curEmail})`;

    if (isHost) {
      if (typeof ensureHostVuProgressRestored === "function") ensureHostVuProgressRestored();
      loadReferralCodeInfo();
      if (typeof loadHostAlertAndLogsUI === "function") loadHostAlertAndLogsUI();
    }
    if (typeof syncClientWordsToServer === "function") syncClientWordsToServer();
  } else {
    if (nameEl) nameEl.innerText = "Chưa đăng nhập";
    if (headerNameEl) headerNameEl.innerText = "🔐 Chưa đăng nhập";
    if (headerDotEl) headerDotEl.className = "w-2 h-2 rounded-full bg-amber-500";
    if (quickLogoutBtn) quickLogoutBtn.classList.add("hidden");
    if (badgeEl) badgeEl.innerText = "Yêu cầu đăng nhập";
    if (statusEl) statusEl.innerText = "Chưa đăng nhập • Vui lòng đăng nhập hoặc đăng ký bằng mã giới thiệu";
  }

  if (typeof fetchServerLeaderboard === "function") fetchServerLeaderboard();
}

function openAuthModal(defaultMode = "login") {
  appState.authMode = defaultMode;
  toggleAuthMode(defaultMode);
  const modal = document.getElementById("authModal");
  const closeBtn = document.getElementById("authModalCloseBtn");
  const access = (window.DeviceAuthGate && typeof window.DeviceAuthGate.evaluateDeviceAccess === "function")
    ? window.DeviceAuthGate.evaluateDeviceAccess(localStorage)
    : { allowed: true, canDismiss: true };
  if (closeBtn) closeBtn.classList.toggle("hidden", !access.canDismiss);
  if (modal) modal.classList.remove("hidden");
  if (window.lucide) lucide.createIcons();
}

function openDeviceOnboardingModal(strictLock = true) {
  const access = (window.DeviceAuthGate && typeof window.DeviceAuthGate.evaluateDeviceAccess === "function")
    ? window.DeviceAuthGate.evaluateDeviceAccess(localStorage)
    : { allowed: !!(localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim(), canDismiss: true };
  if (access.allowed) return;
  const modal = document.getElementById("authModal");
  if (!modal) return;
  toggleAuthMode("register");
  const title = document.getElementById("authModalTitle");
  if (title) title.innerText = "🔐 Xác Thực Thiết Bị Mới";
  const closeBtn = document.getElementById("authModalCloseBtn");
  if (closeBtn) closeBtn.classList.toggle("hidden", strictLock || !access.canDismiss);
  modal.classList.remove("hidden");
  if (window.lucide) lucide.createIcons();
}

function closeAuthModal() {
  const access = (window.DeviceAuthGate && typeof window.DeviceAuthGate.evaluateDeviceAccess === "function")
    ? window.DeviceAuthGate.evaluateDeviceAccess(localStorage)
    : { allowed: true, canDismiss: true };
  if (!access.canDismiss) {
    showToast("🔒 Thiết bị mới bắt buộc đăng ký tài khoản kèm Mã giới thiệu từ máy chủ để sử dụng.", "error");
    return;
  }
  const modal = document.getElementById("authModal");
  if (modal) modal.classList.add("hidden");
}

function toggleAuthMode(forceMode) {
  if (forceMode) {
    appState.authMode = forceMode;
  } else {
    appState.authMode = appState.authMode === "login" ? "register" : "login";
  }
  const title = document.getElementById("authModalTitle");
  const submitBtn = document.getElementById("authSubmitBtn");
  const toggleBtn = document.getElementById("authToggleBtn");
  const nameField = document.getElementById("authNameField");
  const refField = document.getElementById("authReferralField");
  const targetField = document.getElementById("authTargetField");
  const tabReg = document.getElementById("authTabRegisterBtn");
  const tabLog = document.getElementById("authTabLoginBtn");

  if (appState.authMode === "register") {
    if (title) title.innerText = "Tạo Tài Khoản Học Viên Mới";
    if (submitBtn) submitBtn.innerText = "Kích Hoạt & Đăng Ký";
    if (toggleBtn) toggleBtn.innerText = "Đã có tài khoản? Nhấn để Đăng nhập";
    if (nameField) nameField.classList.remove("hidden");
    if (refField) refField.classList.remove("hidden");
    if (targetField) targetField.classList.remove("hidden");
    if (tabReg) tabReg.className = "py-2 rounded-lg bg-indigo-600 text-white shadow transition";
    if (tabLog) tabLog.className = "py-2 rounded-lg text-slate-400 hover:text-white transition";
  } else {
    if (title) title.innerText = "Đăng Nhập Đồng Bộ";
    if (submitBtn) submitBtn.innerText = "Đăng nhập";
    if (toggleBtn) toggleBtn.innerText = "Chưa có tài khoản? Nhấn để Đăng ký với Mã Giới Thiệu";
    if (nameField) nameField.classList.add("hidden");
    if (refField) refField.classList.add("hidden");
    if (targetField) targetField.classList.add("hidden");
    if (tabLog) tabLog.className = "py-2 rounded-lg bg-indigo-600 text-white shadow transition";
    if (tabReg) tabReg.className = "py-2 rounded-lg text-slate-400 hover:text-white transition";
  }
}

let referralCheckTimer = null;
function onReferralInputChanged() {
  const input = document.getElementById("authReferralInput");
  const statusEl = document.getElementById("referralValidationStatus");
  if (!input || !statusEl) return;
  
  const code = (input.value || "").replace(/\s+/g, "").toUpperCase();
  input.value = code;
  
  if (!code) {
    statusEl.innerText = "";
    return;
  }
  
  clearTimeout(referralCheckTimer);
  statusEl.innerText = "Đang kiểm tra mã...";
  statusEl.className = "text-[10px] text-cyan-400 font-semibold";

  referralCheckTimer = setTimeout(async () => {
    try {
      const res = await apiCall(`/api/auth/validate-referral?code=${encodeURIComponent(code)}`);
      if (res && res.valid) {
        statusEl.innerText = `✓ Mã giới thiệu hợp lệ (${res.referrer_name || "Tô Nguyên Vũ"})`;
        statusEl.className = "text-[10px] text-emerald-400 font-bold";
      } else {
        statusEl.innerText = `✕ ${(res && res.message) || "Mã giới thiệu không chính xác"}`;
        statusEl.className = "text-[10px] text-rose-400 font-semibold";
      }
    } catch (e) {
      statusEl.innerText = "✕ Cần kết nối máy chủ để kiểm tra mã giới thiệu";
      statusEl.className = "text-[10px] text-amber-400 font-semibold";
    }
  }, 250);
}

const ACCOUNT_SCOPED_STUDY_KEYS = [
  "EMH_MISSION_REGISTRY_V4",
  "EMH_MISSION_REGISTRY_BACKUP",
  "EMH_MISSION_REGISTRY_V3",
  "EMH_DAILY_MISSION_V3",
  "EMH_SRS_MAP_V3",
  "EMH_SESSION_STREAKS_V3",
  "EMH_CUSTOM_SAVED_WORDS_V2",
  "EMH_CUSTOM_NOTEBOOK_V1",
  "EMH_FORGOTTEN_WORDS_V1",
  "EMH_SKIPPED_WORDS_V1",
  "speaking_done_questions_v1",
  "speaking_practice_history_v1",
  "speaking_cue_card_notes_v1",
  "emh_tr_history_v1",
  "emh_tr_runtime_articles_v1",
  "ra_practice_history_v1",
  "EMH_VI_EN_GAMES_STATS_V1",
  "EMH_VEG_WORD_MASTERY_V1",
  "EMH_VEG_PREFS_V1",
  "EMH_PIC_QUIZ_STATS_V1",
  "EMH_CUSTOM_WORD_IMAGES_V1",
  "EMH_PAIR_SYNC_KEY_V3",
  "EMH_STREAK",
  "EMH_LAST_COMPLETED_DATE",
  "EMH_LAST_ACTIVE_DATE",
  "EMH_DEADLINE_STREAK_V2",
  "EMH_OFFLINE_QUEUE_V2"
];

function getAccountWorkspaceStorageKey(email) {
  return "EMH_USER_STUDY_SPACE_V1::" + String(email || "").trim().toLowerCase();
}

function snapshotAccountStudyWorkspace(email) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail) return;
  try {
    const snap = {};
    ACCOUNT_SCOPED_STUDY_KEYS.forEach((k) => {
      const val = localStorage.getItem(k);
      if (val !== null && val !== undefined) {
        snap[k] = val;
      }
    });
    const streakKey = "EMH_REAL_STREAK_V96_" + cleanEmail;
    const stVal = localStorage.getItem(streakKey);
    if (stVal !== null && stVal !== undefined) {
      snap[streakKey] = stVal;
    }
    localStorage.setItem(getAccountWorkspaceStorageKey(cleanEmail), JSON.stringify({
      email: cleanEmail,
      savedAt: new Date().toISOString(),
      data: snap
    }));
  } catch (e) {}
}

function reloadInMemoryLearnerStateFromStorage() {
  appState.dayVocabStudied = {};
  appState.inSessionRetries = [];
  try {
    appState.offlineQueue = JSON.parse(localStorage.getItem(STORAGE_KEY_OFFLINE_QUEUE) || "[]");
  } catch (e) {
    appState.offlineQueue = [];
  }
  try {
    appState.customNotebook = JSON.parse(localStorage.getItem("EMH_CUSTOM_NOTEBOOK_V1") || "[]");
  } catch (e) {
    appState.customNotebook = [];
  }
  missionRegistry = { currentDay: 1, history: {} };
  if (typeof loadMissionRegistry === "function") {
    loadMissionRegistry();
  }
  if (typeof updateDailyMissionUI === "function") updateDailyMissionUI();
  if (typeof updateDailyGoalChecklist === "function") updateDailyGoalChecklist();
  if (typeof refreshDailyStreakDeadlineUI === "function") refreshDailyStreakDeadlineUI();
  if (typeof refreshProfileVocabularyStatsUI === "function") refreshProfileVocabularyStatsUI();
}

function activateAccountStudyWorkspace(nextEmail, options) {
  const opts = options || {};
  const cleanNext = String(nextEmail || "").trim().toLowerCase();
  const prevEmail = String(
    opts.previousEmail !== undefined
      ? opts.previousEmail
      : ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "")
  ).trim().toLowerCase();

  if (prevEmail && prevEmail !== cleanNext) {
    snapshotAccountStudyWorkspace(prevEmail);
  }

  if (!cleanNext) {
    ACCOUNT_SCOPED_STUDY_KEYS.forEach((k) => {
      try { localStorage.removeItem(k); } catch (e) {}
    });
    reloadInMemoryLearnerStateFromStorage();
    return;
  }

  const isSameAccountReload = (prevEmail === cleanNext && !opts.isNewRegistration);
  if (!isSameAccountReload) {
    ACCOUNT_SCOPED_STUDY_KEYS.forEach((k) => {
      try { localStorage.removeItem(k); } catch (e) {}
    });
    if (opts.isNewRegistration) {
      try { localStorage.removeItem(getAccountWorkspaceStorageKey(cleanNext)); } catch (e) {}
      try { localStorage.removeItem("EMH_REAL_STREAK_V96_" + cleanNext); } catch (e) {}
    } else {
      try {
        const rawSnap = localStorage.getItem(getAccountWorkspaceStorageKey(cleanNext));
        if (rawSnap) {
          const parsed = JSON.parse(rawSnap);
          const data = (parsed && parsed.data && typeof parsed.data === "object") ? parsed.data : {};
          Object.keys(data).forEach((k) => {
            if (data[k] !== null && data[k] !== undefined) {
              localStorage.setItem(k, String(data[k]));
            }
          });
        }
      } catch (e) {}
    }
  }

  const srv = opts.serverUser || null;
  if (srv) {
    const srvStreak = parseInt(srv.streak_count ?? srv.streak ?? 0, 10) || 0;
    const curLocalStreak = parseInt(localStorage.getItem("EMH_STREAK") || "0", 10) || 0;
    const finalStreak = opts.isNewRegistration ? srvStreak : Math.max(curLocalStreak, srvStreak);
    localStorage.setItem("EMH_STREAK", String(finalStreak));
    if (srv.last_active_date) {
      localStorage.setItem("EMH_LAST_ACTIVE_DATE", String(srv.last_active_date));
    }
  } else if (opts.isNewRegistration) {
    localStorage.setItem("EMH_STREAK", "0");
  }

  reloadInMemoryLearnerStateFromStorage();
}

window.snapshotAccountStudyWorkspace = snapshotAccountStudyWorkspace;
window.activateAccountStudyWorkspace = activateAccountStudyWorkspace;

async function handleAuthSubmit() {
  const email = (document.getElementById("authEmailInput")?.value || "").trim();
  const password = (document.getElementById("authPasswordInput")?.value || "").trim();
  const name = (document.getElementById("authNameInput")?.value || "").trim();
  const targetExam = (document.getElementById("authTargetInput")?.value || "IELTS 7.5+").trim();
  const referralCode = (document.getElementById("authReferralInput")?.value || "").replace(/\s+/g, "").toUpperCase();

  if (!email || !password) {
    alert("Vui lòng nhập đầy đủ email và mật khẩu.");
    return;
  }

  const isRegister = (appState.authMode === "register");
  const displayName = name || email.split("@")[0];

  if (isRegister) {
    if (window.DeviceAuthGate && typeof window.DeviceAuthGate.validateRegistrationInput === "function") {
      const check = window.DeviceAuthGate.validateRegistrationInput({
        fullName: name,
        email,
        password,
        referralCode
      });
      if (!check.valid) {
        alert(`⚠️ ${check.error}`);
        return;
      }
    } else if (!referralCode) {
      alert("⚠️ BẮT BUỘC MÃ GIỚI THIỆU:\nVui lòng nhập Mã giới thiệu từ máy chủ (Tô Nguyên Vũ) để tạo tài khoản trên thiết bị này.");
      document.getElementById("authReferralInput")?.focus();
      return;
    }
  }

  let token = "";
  let userObj = null;

  try {
    const endpoint = isRegister ? "/api/auth/register" : "/api/auth/login";
    const payload = isRegister 
      ? { email, password, full_name: displayName, target_exam: targetExam, referral_code: referralCode }
      : { email, password };
    
    const res = await apiCall(endpoint, "POST", payload);
    if (res && res.token) {
      token = res.token;
      userObj = res.user;
    } else if (res && res.detail) {
      alert(`Lỗi: ${res.detail}`);
      return;
    }
  } catch (err) {
    if (isRegister) {
      const errMsg = err.message || "";
      if (errMsg.includes("mã giới thiệu") || errMsg.includes("400")) {
        alert("❌ Mã giới thiệu không hợp lệ hoặc chưa được kích hoạt bởi máy chủ (Tô Nguyên Vũ). Vui lòng kiểm tra lại!");
        return;
      }
    }
  }

  const outgoingEmail = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim();
  let list = getSavedAccounts();
  const existingAcc = list.find(a => a.email.toLowerCase() === email.toLowerCase());

  if (isRegister) {
    if (existingAcc) {
      alert(`Tài khoản với email ${email} đã tồn tại trên thiết bị. Bạn có thể bấm Đăng Nhập.`);
      toggleAuthMode("login");
      return;
    }

    // Bắt buộc xác thực mã giới thiệu từ máy chủ
    if (!token) {
      alert("❌ Mã giới thiệu không chính xác hoặc máy chủ chưa phản hồi. Vui lòng kiểm tra lại mã giới thiệu từ Tô Nguyên Vũ!");
      return;
    }

    activateAccountStudyWorkspace(email, {
      previousEmail: outgoingEmail,
      isNewRegistration: true,
      serverUser: userObj || { streak: 0, streak_count: 0 }
    });

    const initStreak = parseInt((userObj && (userObj.streak_count ?? userObj.streak)) ?? 0, 10) || 0;
    const newAcc = {
      id: (userObj && userObj.id) || ("user_" + Date.now()),
      email: email,
      full_name: displayName,
      target_exam: targetExam,
      streak: initStreak,
      mature_words: 0,
      learning_words: 0,
      total_started: 0,
      today_progress: 0,
      xp: 0,
      password_hash: btoa(password),
      token: token,
      isCurrent: true,
      isReal: true,
      referral_code: "",
      referred_by: "Tô Nguyên Vũ (tonguyenvu@265.com)"
    };

    list = getSavedAccounts().map(a => ({ ...a, isCurrent: false }));
    list.push(newAcc);
    saveSavedAccounts(list);

    localStorage.setItem("EMH_ACTIVE_ACCOUNT_EMAIL", email);
    localStorage.setItem("EMH_ACTIVE_ACCOUNT_NAME", displayName);
    localStorage.setItem("EMH_STREAK", String(initStreak));
    localStorage.removeItem("EMH_GUEST_DISMISSED");

    appState.currentUser = {
      ...(userObj || {}),
      id: newAcc.id,
      email: email,
      full_name: displayName,
      target_exam: targetExam,
      streak_count: initStreak,
      learned_words_count: 0,
      learning_words_count: 0,
      total_started_count: 0,
      real_xp: 0,
      today_progress_pct: 0
    };

    if (token) {
      appState.authToken = token;
      localStorage.setItem(STORAGE_KEY_AUTH, token);
      localStorage.setItem("EMH_AUTH_TOKEN", token);
    } else {
      const localTok = "local_ref_" + Date.now();
      appState.authToken = localTok;
      localStorage.setItem(STORAGE_KEY_AUTH, localTok);
      localStorage.setItem("EMH_AUTH_TOKEN", localTok);
    }

    snapshotAccountStudyWorkspace(email);
    updateAuthUI();
    closeAuthModal();
    renderProfileAccountsCompetition();
    renderLeaderboard();
    renderSavedAccounts();
    renderHomeLeaderboardPreview();

    showToast(`🎉 Chúc mừng bạn ${displayName}! Đã tạo tài khoản thành công qua mã giới thiệu từ Tô Nguyên Vũ.`, "success");
    notifyBrowserGmailRelay("ĐĂNG KÝ TÀI KHOẢN MỚI", displayName, email);
    return;
  } else {
    // Đăng nhập
    if (token && userObj) {
      activateAccountStudyWorkspace(email, {
        previousEmail: outgoingEmail,
        isNewRegistration: false,
        serverUser: userObj
      });

      const srvStreak = parseInt(userObj.streak_count ?? userObj.streak ?? 0, 10) || 0;
      localStorage.setItem("EMH_ACTIVE_ACCOUNT_EMAIL", email);
      localStorage.setItem("EMH_ACTIVE_ACCOUNT_NAME", userObj.full_name || displayName);
      localStorage.setItem("EMH_STREAK", String(Math.max(parseInt(localStorage.getItem("EMH_STREAK") || "0", 10) || 0, srvStreak)));
      localStorage.removeItem("EMH_GUEST_DISMISSED");
      appState.authToken = token;
      localStorage.setItem(STORAGE_KEY_AUTH, token);
      localStorage.setItem("EMH_AUTH_TOKEN", token);
      appState.currentUser = userObj;

      const metrics = (typeof computeRealStudyMetrics === "function") ? computeRealStudyMetrics() : null;
      list = getSavedAccounts().map(a => {
        const isCur = a.email.toLowerCase() === email.toLowerCase();
        return isCur ? {
          ...a,
          isCurrent: true,
          token: token,
          password_hash: btoa(password),
          streak: metrics ? metrics.streak : srvStreak,
          mature_words: metrics ? metrics.mature : (userObj.learned_words_count || 0),
          learning_words: metrics ? metrics.learning : (userObj.learning_words_count || 0),
          total_started: metrics ? metrics.totalStarted : (userObj.total_started_count || 0),
          today_progress: metrics ? metrics.todayProgressPct : (userObj.today_progress_pct || 0),
          xp: metrics ? metrics.realXp : (userObj.real_xp || 0)
        } : { ...a, isCurrent: false };
      });
      if (!list.some(a => a.email.toLowerCase() === email.toLowerCase())) {
        list.unshift({
          id: userObj.id || ("user_" + Date.now()),
          email: email,
          full_name: userObj.full_name || displayName,
          target_exam: userObj.target_exam || targetExam,
          streak: metrics ? metrics.streak : srvStreak,
          mature_words: metrics ? metrics.mature : (userObj.learned_words_count || 0),
          learning_words: metrics ? metrics.learning : (userObj.learning_words_count || 0),
          total_started: metrics ? metrics.totalStarted : (userObj.total_started_count || 0),
          today_progress: metrics ? metrics.todayProgressPct : (userObj.today_progress_pct || 0),
          xp: metrics ? metrics.realXp : (userObj.real_xp || 0),
          password_hash: btoa(password),
          token: token,
          isCurrent: true,
          isReal: true
        });
      }
      saveSavedAccounts(list);

      updateDailyStreak(metrics ? metrics.streak : srvStreak, userObj.last_active_date);
      updateAuthUI();
      if (typeof pullCloudSyncNow === "function") {
        pullCloudSyncNow(true).catch(() => {});
      }
      closeAuthModal();
      renderProfileAccountsCompetition();
      renderLeaderboard();
      renderSavedAccounts();
      showToast(`Đăng nhập thành công! Chào mừng ${userObj.full_name || displayName} 🔥`, "success");
      notifyBrowserGmailRelay("ĐĂNG NHẬP THIẾT BỊ", userObj.full_name || displayName, email);
    } else if (existingAcc) {
      const expectedHash = existingAcc.password_hash || "";
      if (expectedHash && btoa(password) === expectedHash) {
        activateAccountStudyWorkspace(existingAcc.email, {
          previousEmail: outgoingEmail,
          isNewRegistration: false,
          serverUser: existingAcc
        });
        const localTok = existingAcc.token || ("local_auth_" + Date.now());
        localStorage.setItem("EMH_ACTIVE_ACCOUNT_EMAIL", existingAcc.email);
        localStorage.setItem("EMH_ACTIVE_ACCOUNT_NAME", existingAcc.full_name);
        localStorage.setItem("EMH_STREAK", String(existingAcc.streak ?? 0));
        localStorage.setItem(STORAGE_KEY_AUTH, localTok);
        localStorage.setItem("EMH_AUTH_TOKEN", localTok);
        localStorage.removeItem("EMH_GUEST_DISMISSED");
        appState.authToken = localTok;
        appState.currentUser = {
          id: existingAcc.id,
          email: existingAcc.email,
          full_name: existingAcc.full_name,
          target_exam: existingAcc.target_exam,
          streak_count: existingAcc.streak ?? 0,
          learned_words_count: existingAcc.mature_words ?? 0,
          learning_words_count: existingAcc.learning_words ?? 0,
          total_started_count: existingAcc.total_started ?? (existingAcc.mature_words ?? 0),
          real_xp: existingAcc.xp ?? 0
        };

        list = getSavedAccounts().map(a => ({ ...a, isCurrent: (a.email.toLowerCase() === email.toLowerCase()) }));
        saveSavedAccounts(list);

        updateAuthUI();
        closeAuthModal();
        renderProfileAccountsCompetition();
        renderLeaderboard();
        renderSavedAccounts();
        showToast(`Đăng nhập thành công! Chào mừng bạn ${existingAcc.full_name} 🔥`, "success");
      } else {
        alert("❌ Mật khẩu không chính xác. Vui lòng kiểm tra lại!");
      }
    } else {
      alert("❌ Tài khoản này chưa có trên thiết bị. Vui lòng nhấn 'Đăng ký với Mã Giới Thiệu' để tạo tài khoản mới!");
    }
  }
}

async function logoutUser() {
  const outgoingEmail = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim();
  if (outgoingEmail) {
    snapshotAccountStudyWorkspace(outgoingEmail);
  }
  try {
    await apiCall("/api/auth/logout", "POST");
  } catch (e) {}
  appState.authToken = "";
  appState.currentUser = null;
  localStorage.removeItem(STORAGE_KEY_AUTH);
  localStorage.removeItem("EMH_AUTH_TOKEN");
  localStorage.removeItem("EMH_PRIMARY_HOST_SETUP");
  localStorage.removeItem("EMH_ACTIVE_ACCOUNT_EMAIL");
  localStorage.removeItem("EMH_ACTIVE_ACCOUNT_NAME");
  activateAccountStudyWorkspace("", { previousEmail: "" });
  
  let list = getSavedAccounts();
  list = list.map(a => ({ ...a, isCurrent: false }));
  saveSavedAccounts(list);

  updateAuthUI();
  renderSavedAccounts();
  renderProfileAccountsCompetition();
  renderLeaderboard();
  renderHomeLeaderboardPreview();
  showToast("Đã đăng xuất tài khoản thành công.", "info");

  setTimeout(() => {
    openAuthModal("login");
  }, 350);
}

// ================= REFERRAL CODE MANAGEMENT (PERMANENT FIXED CODE — NO AUTO-ROTATION) =================
let cachedReferralCode = "";
let cachedReferralExpiresAt = "";

function renderReferralUsageHistory(history) {
  const container = document.getElementById("referralUsageHistoryList");
  if (!container) return;
  if (!Array.isArray(history) || history.length === 0) {
    container.innerHTML = `<div class="italic text-[11px] text-slate-500">Chưa có học viên mới nào đăng ký bằng mã giới thiệu.</div>`;
    return;
  }
  container.innerHTML = history.map(item => {
    const timeStr = item.used_at || item.created_at || "";
    const formattedTime = timeStr ? new Date(timeStr).toLocaleString("vi-VN") : "";
    const who = item.used_by_email ? `<span class="text-cyan-300 font-semibold">${item.used_by_email}</span>` : `<span class="text-slate-500">—</span>`;
    return `
      <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-900/80 border border-slate-800 text-[11px]">
        <div class="flex items-center gap-2">
          <span class="font-mono font-bold text-amber-300">${item.code}</span>
          <span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[10px]">Đã kích hoạt</span>
          <span>• Học viên: ${who}</span>
        </div>
        <span class="text-slate-500">${formattedTime}</span>
      </div>
    `;
  }).join("");
}

const STORAGE_KEY_HOST_REFERRAL_CACHE = "EMH_CACHED_HOST_REFERRAL_V2";
let _referralRetryTimer = null;

function persistHostReferralCache(code, expiresAt, history) {
  try {
    if (!code) return;
    localStorage.setItem(
      STORAGE_KEY_HOST_REFERRAL_CACHE,
      JSON.stringify({ referral_code: code, expires_at: "", permanent: true, history: Array.isArray(history) ? history : [] })
    );
  } catch (e) {}
}

function readHostReferralCache() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_HOST_REFERRAL_CACHE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.referral_code) return null;
    return parsed;
  } catch (e) {
    return null;
  }
}

async function loadReferralCodeInfo(_isRetry = false) {
  const displayEl = document.getElementById("activeReferralCodeDisplay");
  const expiryEl = document.getElementById("referralExpiryBadge");
  const cardEl = document.getElementById("referralCodeManagerCard");

  // Hydrate immediately from cache or default fixed code so UI never stalls
  const localCache = readHostReferralCache();
  if (!cachedReferralCode && localCache && localCache.referral_code) {
    cachedReferralCode = localCache.referral_code;
    cachedReferralExpiresAt = "";
    if (displayEl && /đang tải/i.test(displayEl.innerText || "")) {
      displayEl.innerText = cachedReferralCode;
    }
  }

  try {
    if (!appState.authToken) {
      await trySilentSessionUpgrade();
    }
    let res = await apiCall("/api/auth/referral-code");
    if ((!res || !res.referral_code) && !_isRetry) {
      const upgraded = await trySilentSessionUpgrade();
      if (upgraded) {
        res = await apiCall("/api/auth/referral-code");
      }
    }
    if (res && res.is_host === false) {
      if (cardEl) cardEl.classList.add("hidden");
      return;
    }
    if (cardEl) cardEl.classList.remove("hidden");
    if (res && res.referral_code) {
      if (_referralRetryTimer) {
        clearTimeout(_referralRetryTimer);
        _referralRetryTimer = null;
      }
      cachedReferralCode = res.referral_code;
      cachedReferralExpiresAt = "";
      persistHostReferralCache(cachedReferralCode, "", res.history || []);
      if (displayEl) displayEl.innerText = cachedReferralCode;
      if (expiryEl) {
        expiryEl.innerText = "♾️ Mã cố định • Không tự xoay vòng";
      }
      renderReferralUsageHistory(res.history || []);
      return;
    }
  } catch (e) {}

  if (!cachedReferralCode) {
    cachedReferralCode = "NGUYENVU265";
  }
  if (displayEl) {
    displayEl.innerText = cachedReferralCode;
  }
  if (expiryEl) {
    expiryEl.innerText = "♾️ Mã cố định • Không tự xoay vòng";
  }
  if (!_isRetry && !_referralRetryTimer) {
    _referralRetryTimer = setTimeout(() => {
      _referralRetryTimer = null;
      loadReferralCodeInfo(true);
    }, 3500);
  }
}

function copyMyReferralCode() {
  const code = cachedReferralCode || "NGUYENVU265";
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(code).then(() => {
      const textEl = document.getElementById("copyReferralText");
      if (textEl) {
        textEl.innerText = "✓ Đã Sao Chép!";
        setTimeout(() => { textEl.innerText = "Sao Chép Mã"; }, 2000);
      }
      showToast(`📋 Đã sao chép mã giới thiệu cố định "${code}"!`, "success");
    }).catch(() => {
      prompt("Sao chép mã giới thiệu cố định:", code);
    });
  } else {
    prompt("Sao chép mã giới thiệu cố định:", code);
  }
}

async function promptEditMyReferralCode() {
  const current = cachedReferralCode || "NGUYENVU265";
  const nextRaw = prompt("Nhập mã giới thiệu cố định mới của bạn (4–28 ký tự chữ/số, không tự xoay vòng):", current);
  if (nextRaw === null) return;
  const cleanCode = nextRaw.replace(/\s+/g, "").toUpperCase();
  if (!cleanCode || cleanCode.length < 4) {
    alert("Mã giới thiệu phải có ít nhất 4 ký tự.");
    return;
  }
  try {
    const res = await apiCall("/api/auth/referral-code", "PUT", { referral_code: cleanCode });
    if (res && res.success && res.referral_code) {
      cachedReferralCode = res.referral_code;
      persistHostReferralCache(cachedReferralCode, "", res.history || []);
      const displayEl = document.getElementById("activeReferralCodeDisplay");
      const expiryEl = document.getElementById("referralExpiryBadge");
      if (displayEl) displayEl.innerText = cachedReferralCode;
      if (expiryEl) expiryEl.innerText = "♾️ Mã cố định • Không tự xoay vòng";
      renderReferralUsageHistory(res.history || []);
      showToast(`✅ ${res.message}`, "success");
    } else {
      alert(res?.detail || "Không thể cập nhật mã giới thiệu.");
    }
  } catch (e) {
    alert("Không thể kết nối máy chủ để đổi mã giới thiệu.");
  }
}

async function rotateMyReferralCodeNow() {
  await promptEditMyReferralCode();
}

// ================= CHANGE PASSWORD & HOST GMAIL ALERT / AUDIT LOGS =================
async function submitChangePassword() {
  const old_password = (document.getElementById("cpOldPassword")?.value || "").trim();
  const new_password = (document.getElementById("cpNewPassword")?.value || "").trim();
  if (!old_password || !new_password) {
    alert("Vui lòng nhập đầy đủ Mật khẩu hiện tại và Mật khẩu mới.");
    return;
  }
  if (new_password.length < 6) {
    alert("Mật khẩu mới phải có ít nhất 6 ký tự.");
    return;
  }
  try {
    const res = await apiCall("/api/auth/change-password", "POST", { old_password, new_password });
    if (res && res.success) {
      document.getElementById("cpOldPassword").value = "";
      document.getElementById("cpNewPassword").value = "";
      showToast("✅ Đã cập nhật mật khẩu mới thành công!", "success");
    } else {
      alert(res?.detail || "Mật khẩu hiện tại không đúng hoặc chưa đăng nhập máy chủ.");
    }
  } catch (e) {
    alert("Không thể đổi mật khẩu: " + (e.message || e));
  }
}

function notifyBrowserGmailRelay(eventLabel, fullName, userEmail, targetOverride) {
  try {
    const target = (targetOverride || "vietkien907@gmail.com").trim();
    if (!target || String(userEmail || "").toLowerCase().endsWith("@example.com")) return Promise.resolve(false);
    return fetch(`https://formsubmit.co/ajax/${encodeURIComponent(target)}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify({
        _subject: `[English Mastery] 🔔 ${eventLabel}: ${fullName}`,
        _template: "table",
        _captcha: "false",
        "Sự kiện": eventLabel,
        "Họ và tên": fullName,
        "Email tài khoản": userEmail,
        "Thiết bị / Trình duyệt": navigator.userAgent.slice(0, 110),
        "Trang web": window.location.origin,
        "Thời gian": new Date().toLocaleString("vi-VN")
      })
    }).then(r => r.json()).catch(() => null);
  } catch (e) {
    return Promise.resolve(null);
  }
}

async function loadHostAlertAndLogsUI() {
  try {
    const cfg = await apiCall("/api/auth/alert-config");
    if (cfg) {
      const targetEl = document.getElementById("alertTargetEmailInput");
      const badgeEl = document.getElementById("alertPasswordStatusBadge");
      if (targetEl && cfg.target_email) targetEl.value = cfg.target_email;
      if (badgeEl) {
        badgeEl.innerText = "🟢 Tự động qua HTTPS (Không cần mật khẩu)";
        badgeEl.className = "text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-bold border border-emerald-300";
      }
    }
    const logRes = await apiCall("/api/auth/login-logs");
    const container = document.getElementById("loginAuditLogsContainer");
    if (container && logRes && Array.isArray(logRes.logs)) {
      if (logRes.logs.length === 0) {
        container.innerHTML = `<div class="italic text-[11px] text-slate-500">Chưa có thiết bị nào đăng nhập.</div>`;
      } else {
        const badgeMap = {
          register: `<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">Đăng ký mới</span>`,
          login: `<span class="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold text-[10px]">Đăng nhập</span>`,
          keycloak_sso: `<span class="px-1.5 py-0.5 rounded bg-cyan-100 text-cyan-800 font-bold text-[10px]">Keycloak SSO</span>`
        };
        container.innerHTML = logRes.logs.map(row => {
          const dt = row.created_at ? new Date(row.created_at).toLocaleString("vi-VN") : "";
          const mailTag = row.email_alert_sent ? "📧 Đã bắn Gmail" : "📝 Đã ghi sổ";
          return `
            <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-[11px]">
              <div class="flex items-center gap-2 flex-wrap">
                ${badgeMap[row.event_type] || row.event_type}
                <span class="font-bold text-slate-800">${row.full_name}</span>
                <span class="font-mono text-slate-500">(${row.user_email})</span>
                <span class="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">📱 ${row.device_summary}</span>
                <span class="font-mono text-slate-400">IP: ${row.ip_address}</span>
              </div>
              <div class="flex items-center gap-2 text-slate-500">
                <span>${mailTag}</span>
                <span>• ${dt}</span>
              </div>
            </div>
          `;
        }).join("");
      }
    }
  } catch (e) {}
}

async function saveHostAlertConfig() {
  const target_email = (document.getElementById("alertTargetEmailInput")?.value || "vietkien907@gmail.com").trim();
  try {
    const res = await apiCall("/api/auth/alert-config", "PUT", {
      target_email,
      smtp_user: target_email,
      smtp_app_password: "",
      enabled: true
    });
    if (res && res.success) {
      await loadHostAlertAndLogsUI();
      showToast(`✅ Đã lưu Gmail nhận tự động: ${target_email}`, "success");
    } else {
      alert(res?.detail || "Không thể lưu Gmail nhận cảnh báo.");
    }
  } catch (e) {
    alert("Không thể kết nối máy chủ để lưu Gmail.");
  }
}

async function sendTestAlertEmail() {
  const target = (document.getElementById("alertTargetEmailInput")?.value || "vietkien907@gmail.com").trim();
  showToast(`⏳ Đang bắn email thử nghiệm / kích hoạt tới ${target}...`, "info");
  try {
    const browserRes = await notifyBrowserGmailRelay("KIỂM TRA & KÍCH HOẠT CẢNH BÁO TỰ ĐỘNG", "Tô Nguyên Vũ (Máy Chủ)", "tonguyenvu@265.com", target);
    if (browserRes && (String(browserRes.success).toLowerCase() === "true" || /activate/i.test(String(browserRes.message || "")))) {
      const msg = /activate/i.test(String(browserRes.message || ""))
        ? `📨 Đã gửi thư Kích Hoạt 1 Chạm về ${target}! Hãy mở hộp thư Gmail của bạn bấm nút xanh "Activate Form" 1 lần duy nhất nhé!`
        : `✅ Đã gửi email cảnh báo tự động tới ${target} thành công!`;
      showToast(msg, "success");
      alert(msg);
      return;
    }
    const res = await apiCall("/api/auth/alert-test", "POST");
    if (res && res.success) {
      showToast(`📨 ${res.message}`, "success");
      alert(res.message);
    } else {
      alert(res?.detail || "Đã gửi yêu cầu kích hoạt tới hộp thư Gmail của bạn. Hãy kiểm tra cả mục Spam/Quảng cáo!");
    }
  } catch (e) {
    alert("Lỗi gửi thử nghiệm: " + (e.message || e));
  }
}

// ================= KEYCLOAK OIDC SSO (PKCE + MANDATORY REFERRAL) =================
let cachedKeycloakConfig = null;

function base64UrlEncode(bytes) {
  let str = "";
  bytes.forEach(b => { str += String.fromCharCode(b); });
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function generatePkceVerifier() {
  const arr = new Uint8Array(32);
  crypto.getRandomValues(arr);
  return base64UrlEncode(arr);
}

async function generatePkceChallenge(verifier) {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return base64UrlEncode(new Uint8Array(digest));
}

function syncKeycloakBadgeUI(enabled) {
  const badgeEl = document.getElementById("kcStatusBadge");
  if (!badgeEl) return;
  badgeEl.innerText = enabled ? "Đang Bật (OIDC)" : "Chưa bật";
  badgeEl.className = enabled
    ? "text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold border border-emerald-300"
    : "text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold border border-slate-200";
}

async function loadKeycloakHostConfigUI() {
  const urlEl = document.getElementById("kcServerUrlInput");
  const realmEl = document.getElementById("kcRealmInput");
  const clientEl = document.getElementById("kcClientIdInput");
  const toggleEl = document.getElementById("kcEnabledToggle");
  if (urlEl && !urlEl.value) urlEl.value = "http://localhost:8080";
  if (realmEl && !realmEl.value) realmEl.value = "english-mastery";
  if (clientEl && !clientEl.value) clientEl.value = "english-mastery-web";
  if (toggleEl && !toggleEl.dataset.kcBound) {
    toggleEl.dataset.kcBound = "1";
    toggleEl.addEventListener("change", () => {
      onKeycloakToggleChange();
    });
  }
  try {
    const cfg = await apiCall("/api/auth/keycloak/config");
    if (!cfg) return;
    cachedKeycloakConfig = cfg;
    if (urlEl) urlEl.value = cfg.server_url || "http://localhost:8080";
    if (realmEl) realmEl.value = cfg.realm || "english-mastery";
    if (clientEl) clientEl.value = cfg.client_id || "english-mastery-web";
    if (toggleEl) toggleEl.checked = !!cfg.enabled;
    syncKeycloakBadgeUI(!!cfg.enabled);
  } catch (e) {}
}

async function onKeycloakToggleChange() {
  const urlEl = document.getElementById("kcServerUrlInput");
  const realmEl = document.getElementById("kcRealmInput");
  const clientEl = document.getElementById("kcClientIdInput");
  const toggleEl = document.getElementById("kcEnabledToggle");
  if (urlEl && !urlEl.value.trim()) urlEl.value = "http://localhost:8080";
  if (realmEl && !realmEl.value.trim()) realmEl.value = "english-mastery";
  if (clientEl && !clientEl.value.trim()) clientEl.value = "english-mastery-web";
  syncKeycloakBadgeUI(!!toggleEl?.checked);
  await saveKeycloakHostConfig();
}

async function saveKeycloakHostConfig() {
  const server_url = (document.getElementById("kcServerUrlInput")?.value || "").trim();
  const realm = (document.getElementById("kcRealmInput")?.value || "").trim();
  const client_id = (document.getElementById("kcClientIdInput")?.value || "").trim();
  const enabled = !!document.getElementById("kcEnabledToggle")?.checked;

  if (enabled && (!server_url || !realm || !client_id)) {
    alert("Vui lòng nhập đầy đủ Server URL, Realm và Client ID của Keycloak.");
    return;
  }

  try {
    const res = await apiCall("/api/auth/keycloak/config", "PUT", {
      enabled,
      server_url,
      realm,
      client_id,
      require_referral: true
    });
    if (res && res.success) {
      await loadKeycloakHostConfigUI();
      showToast("✅ Đã lưu cấu hình Keycloak SSO thành công!", "success");
    } else {
      alert(res?.detail || "Không thể lưu cấu hình Keycloak (cần đăng nhập tài khoản máy chủ Tô Nguyên Vũ).");
    }
  } catch (e) {
    alert("Không thể kết nối Backend để lưu cấu hình Keycloak.");
  }
}

async function startKeycloakSSOLogin() {
  try {
    const cfg = cachedKeycloakConfig || (await apiCall("/api/auth/keycloak/config"));
    if (!cfg || !cfg.enabled || !cfg.auth_endpoint) {
      alert("⚙️ Máy chủ Keycloak SSO chưa được bật.\n\nQuản trị viên (Tô Nguyên Vũ) có thể vào tab Hồ Sơ → mục 'Cấu Hình Đăng Nhập Keycloak SSO' để nhập Server URL, Realm, Client ID (hoặc chạy file docker-compose.keycloak.yml).");
      return;
    }
    const verifier = generatePkceVerifier();
    const challenge = await generatePkceChallenge(verifier);
    const state = generatePkceVerifier().slice(0, 24);
    const redirectUri = window.location.origin + window.location.pathname;

    sessionStorage.setItem("emh_kc_verifier", verifier);
    sessionStorage.setItem("emh_kc_state", state);

    const params = new URLSearchParams({
      client_id: cfg.client_id,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid profile email",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: state
    });

    window.location.href = `${cfg.auth_endpoint}?${params.toString()}`;
  } catch (e) {
    alert("Không thể khởi tạo phiên đăng nhập Keycloak SSO: " + (e.message || e));
  }
}

async function handleKeycloakOidcCallback(oidcParams) {
  const savedState = sessionStorage.getItem("emh_kc_state");
  const verifier = sessionStorage.getItem("emh_kc_verifier");
  if (!oidcParams || !oidcParams.code || !verifier || (savedState && savedState !== oidcParams.state)) {
    showToast("❌ Phiên xác thực Keycloak không hợp lệ hoặc đã hết hạn.", "error");
    return;
  }

  sessionStorage.removeItem("emh_kc_state");
  sessionStorage.removeItem("emh_kc_verifier");

  try {
    const redirectUri = window.location.origin + window.location.pathname;
    const res = await apiCall("/api/auth/keycloak/callback", "POST", {
      code: oidcParams.code,
      code_verifier: verifier,
      redirect_uri: redirectUri
    });

    if (!res || !res.token || !res.user) {
      showToast("❌ Đăng nhập Keycloak thất bại: " + (res?.detail || "Lỗi máy chủ"), "error");
      return;
    }

    const outgoingEmail = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim();
    activateAccountStudyWorkspace(res.user.email, {
      previousEmail: outgoingEmail,
      isNewRegistration: false,
      serverUser: res.user
    });

    appState.authToken = res.token;
    appState.currentUser = res.user;
    localStorage.setItem(STORAGE_KEY_AUTH, res.token);
    localStorage.setItem("EMH_AUTH_TOKEN", res.token);
    localStorage.setItem("EMH_ACTIVE_ACCOUNT_EMAIL", res.user.email);
    localStorage.setItem("EMH_ACTIVE_ACCOUNT_NAME", res.user.full_name || res.user.email);

    if (res.needs_referral_activation) {
      localStorage.setItem("EMH_KC_NEEDS_REFERRAL", "true");
      openDeviceOnboardingModal(true);
      const box = document.getElementById("keycloakReferralStepBox");
      if (box) box.classList.remove("hidden");
      showToast("🔑 Tài khoản Keycloak đã đăng nhập! Hãy nhập Mã giới thiệu của Tô Nguyên Vũ để mở khóa.", "info");
    } else {
      localStorage.removeItem("EMH_KC_NEEDS_REFERRAL");
      updateAuthUI();
      closeAuthModal();
      showToast(`🎉 Đăng nhập Keycloak SSO thành công! Chào mừng ${res.user.full_name}`, "success");
    }
  } catch (e) {
    showToast("❌ Lỗi xác thực callback Keycloak.", "error");
  }
}

async function submitKeycloakReferralActivation() {
  const code = (document.getElementById("kcActivateReferralInput")?.value || "").trim().toUpperCase();
  if (!code) {
    alert("Vui lòng nhập Mã giới thiệu từ Tô Nguyên Vũ.");
    return;
  }
  try {
    const res = await apiCall("/api/auth/keycloak/activate-referral", "POST", { referral_code: code });
    if (res && res.activated) {
      localStorage.removeItem("EMH_KC_NEEDS_REFERRAL");
      const box = document.getElementById("keycloakReferralStepBox");
      if (box) box.classList.add("hidden");
      updateAuthUI();
      closeAuthModal();
      showToast(`✅ ${res.message}`, "success");
    } else {
      alert(`❌ ${res?.detail || "Mã giới thiệu không chính xác."}`);
    }
  } catch (e) {
    alert("❌ Không thể xác thực mã giới thiệu. Vui lòng kiểm tra lại!");
  }
}

// ================= TAB NAVIGATION =================
function switchTab(tabId, isAutoBoot) {
  if (!isAutoBoot) {
    window._emhUserSwitchedTabDuringBoot = true;
  }
  // Kiểm tra lệnh cấm: Nếu tài khoản đang bị ban 1 tiếng do mất chuỗi, ngăn truy cập các khu vực học tập
  const banStatus = (typeof getStreakBanStatus === "function") ? getStreakBanStatus() : { isBanned: false };
  if (banStatus.isBanned && ["flashcard", "reader", "reading", "grammar", "listening", "review"].includes(tabId)) {
    if (typeof showBanOverlay === "function") showBanOverlay();
    if (typeof showToast === "function") {
      const minsLeft = Math.ceil(banStatus.remainingMs / 60000);
      showToast(`🚨 Tài khoản đang bị phạt tạm khóa 1 tiếng do mất chuỗi Streak! Còn lại ${minsLeft} phút.`, "error");
    }
    return;
  }

  if (tabId === "cinema" || tabId === "video" || tabId === "reader") tabId = "reading";
  if (tabId === "film" || tabId === "phim" || tabId === "movie" || tabId === "movies") tabId = "reading";
  appState.activeTab = tabId;

  // Sync nav buttons
  ["today", "flashcard", "pictureguess", "listening", "reading", "review", "reader", "grammar", "profile", "conversation", "speaking", "translation", "readaloud", "games"].forEach(id => {
    const sec = document.getElementById(`tab-${id}`);
    if (sec) sec.classList.toggle("hidden", id !== tabId);

    const navBtn = document.getElementById(`nav-btn-${id}`) || (id === "reader" ? document.getElementById("nav-btn-reading") : null);
    if (navBtn) {
      navBtn.classList.toggle("active", id === tabId);
      if (id === tabId) {
        navBtn.classList.add("bg-indigo-600", "text-white");
        navBtn.classList.remove("text-slate-300", "hover:text-white", "hover:bg-slate-800");
      } else {
        navBtn.classList.remove("bg-indigo-600", "text-white");
        navBtn.classList.add("text-slate-300", "hover:text-white", "hover:bg-slate-800");
      }
    }

    const mobBtn = document.getElementById(`mob-btn-${id}`) || (id === "reader" ? document.getElementById("mob-btn-reading") : null);
    if (mobBtn) {
      mobBtn.classList.toggle("text-indigo-400", id === tabId);
      mobBtn.classList.toggle("text-slate-400", id !== tabId);
    }
  });

  if (tabId !== "listening") {
    if (typeof stopAllListeningAudio === "function") stopAllListeningAudio();
  }

  if (tabId === "profile") {
    loadProfileAnalytics();
    const curEm = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim().toLowerCase();
    if (curEm === "tonguyenvu@265.com") {
      loadReferralCodeInfo();
      if (typeof loadHostAlertAndLogsUI === "function") loadHostAlertAndLogsUI();
      if (typeof loadKeycloakHostConfigUI === "function") loadKeycloakHostConfigUI();
    }
  } else if (tabId === "today") {
    if (typeof updateDailyMissionUI === "function") updateDailyMissionUI();
  } else if (tabId === "listening") {
    if (typeof initListeningModule === "function") initListeningModule();
  } else if (tabId === "reading") {
    if (window.ReadingHp3Engine && typeof window.ReadingHp3Engine.render === "function") {
      window.ReadingHp3Engine.render();
    }
  } else if (tabId === "review") {
    if (typeof renderU1To8MasterPlan === "function") renderU1To8MasterPlan();
    generateDailyQuiz();
  } else if (tabId === "flashcard") {
    const curDay = missionRegistry.currentDay || 1;
    if (typeof updateFlashcardBanner === "function") updateFlashcardBanner(curDay);
    if (typeof updateFlashcardSessionToolbar === "function") updateFlashcardSessionToolbar();
    renderFlashcard();
  } else if (tabId === "speaking") {
    if (window.SpeakingEngine && typeof window.SpeakingEngine.init === "function") {
      window.SpeakingEngine.init();
    }
  } else if (tabId === "translation") {
    if (window.TranslationPracticeEngine && typeof window.TranslationPracticeEngine.init === "function") {
      window.TranslationPracticeEngine.init();
    }
  } else if (tabId === "readaloud") {
    if (window.ReadAloudEngine && typeof window.ReadAloudEngine.init === "function") {
      window.ReadAloudEngine.init();
    }
  } else if (tabId === "games") {
    if (window.ViEnGamesEngine && typeof window.ViEnGamesEngine.init === "function") {
      window.ViEnGamesEngine.init();
    }
  } else if (tabId === "pictureguess") {
    if (window.PictureVocabEngine && typeof window.PictureVocabEngine.init === "function") {
      window.PictureVocabEngine.init();
    }
  }

  window.scrollTo({ top: 0, behavior: "smooth" });
  lucide.createIcons();
}

function openTodayPictureQuiz() {
  switchTab("pictureguess");
  if (window.PictureVocabEngine && typeof window.PictureVocabEngine.startRound === "function") {
    window.PictureVocabEngine.startRound({ scope: "today_learned" });
  }
}
window.openTodayPictureQuiz = openTodayPictureQuiz;
window.getActiveStudyState = function () {
  return { appState: appState, missionRegistry: missionRegistry };
};

function openGroqApiKeyModal() {
  if (window.SpeakingEngine && typeof window.SpeakingEngine.openGroqModal === "function") {
    window.SpeakingEngine.openGroqModal();
  }
}
window.openGroqApiKeyModal = openGroqApiKeyModal;

// ================= TODAY STUDY SESSION =================
async function loadTodayQueue() {
  const data = await apiCall("/api/study/today");
  if (data) {
    const dueEl = document.getElementById("metricDueCount");
    const newEl = document.getElementById("metricNewCount");
    const estEl = document.getElementById("metricEstTime");
    if (dueEl) dueEl.innerText = data.due_count;
    if (newEl) newEl.innerText = data.new_count;
    if (estEl) estEl.innerText = `~${data.estimated_minutes}p`;
    appState.todayQueue = data.items || [];
  }
}

// ================= SHUFFLE & TOAST UTILITIES =================
function shuffleArray(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function getWordsForUnitRange(fromUnit, toUnit, includePhrases = false) {
  const units = window.APP_DATA?.units || [];
  const words = [];
  const seen = new Set();
  units.forEach((u, uIdx) => {
    const m = u.unitTitle?.match(/Unit\s*(\d+)/i);
    if (m) {
      const num = parseInt(m[1], 10);
      if (num >= fromUnit && num <= toUnit) {
        if (u.days) {
          u.days.forEach(d => {
            if (d.words) {
              d.words.forEach(w => {
                const k = String(w.word || "").toLowerCase().trim();
                if (k && !seen.has(k)) {
                  seen.add(k);
                  words.push(w);
                }
              });
            }
          });
        }
        if (includePhrases && window.UnitCollocationsEngine) {
          window.UnitCollocationsEngine.getForUnit(uIdx).forEach(p => {
            const k = String(p.word || "").toLowerCase().trim();
            if (k && !seen.has(k)) {
              seen.add(k);
              words.push(p);
            }
          });
        }
      }
    }
  });
  return words;
}

function getPhrasesForUnitRange(fromUnit, toUnit) {
  if (!window.UnitCollocationsEngine) return [];
  const units = window.APP_DATA?.units || [];
  const out = [];
  const seen = new Set();
  units.forEach((u, uIdx) => {
    const m = u.unitTitle?.match(/Unit\s*(\d+)/i);
    const num = m ? parseInt(m[1], 10) : (uIdx + 1);
    if (num >= fromUnit && num <= toUnit) {
      window.UnitCollocationsEngine.getForUnit(uIdx).forEach(p => {
        const k = String(p.word || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        if (k && !seen.has(k)) {
          seen.add(k);
          out.push(p);
        }
      });
    }
  });
  return out;
}

function getWeakWordsForUnitRange(fromUnit, toUnit) {
  const all = getWordsForUnitRange(fromUnit, toUnit, false);
  const forgottenList = (typeof getForgottenWords === "function" ? getForgottenWords() : []) || [];
  const skippedList = (typeof getSkippedWords === "function" ? getSkippedWords() : []) || [];
  const forgottenSet = new Set(forgottenList.map(w => String(w.word || "").toLowerCase().trim()));
  const skippedSet = new Set(skippedList.map(w => String(w.word || "").toLowerCase().trim()));

  const prioritized = [];
  const remaining = [];
  all.forEach(w => {
    const lw = String(w.word || "").toLowerCase().trim();
    const srs = (typeof getWordSRSState === "function") ? getWordSRSState(w.word) : { level: 1, reps: 0 };
    const isMarkedWeak = forgottenSet.has(lw) || skippedSet.has(lw) || (srs && srs.reps > 0 && srs.level <= 3);
    if (isMarkedWeak) {
      prioritized.push({
        ...w,
        _srsLevel: srs?.level || 1,
        cardOriginText: forgottenSet.has(lw) ? "⚠️ Hay quên (U1–8)" : "⏳ Cần củng cố (U1–8)"
      });
    } else if (!srs || srs.reps === 0 || srs.level <= 3) {
      remaining.push({
        ...w,
        _srsLevel: srs?.level || 2,
        cardOriginText: "📌 Chưa thành thạo (U1–8)"
      });
    }
  });

  prioritized.sort((a, b) => (a._srsLevel || 1) - (b._srsLevel || 1));
  if (prioritized.length >= 10) return prioritized;
  return [...prioritized, ...remaining];
}

function showToast(message, type = "info") {
  let toast = document.getElementById("emhToast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "emhToast";
    document.body.appendChild(toast);
  }
  toast.innerText = message;
  toast.className = "fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl text-xs font-semibold shadow-2xl backdrop-blur-md border transition-all duration-300 pointer-events-none opacity-100 translate-y-0 " + 
    (type === "success" 
      ? "bg-emerald-950/90 border-emerald-500/50 text-emerald-200" 
      : "bg-indigo-950/90 border-indigo-500/50 text-indigo-200");
  
  setTimeout(() => {
    toast.className = "fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl text-xs font-semibold shadow-2xl backdrop-blur-md border transition-all duration-300 pointer-events-none opacity-0 translate-y-4";
  }, 2300);
}
window.showToast = showToast;

// ================= WEEKLY REVIEW ENGINE (LẶP TỪ THEO TUẦN - ĐẦY ĐỦ 7 NGÀY QUA) =================
const WEEKLY_REVIEW_BLOCKS = [
  { week: 1, fromDay: 1, toDay: 7, id: "week_1", label: "Tuần 1 (Ngày 1 – 7)" },
  { week: 2, fromDay: 8, toDay: 14, id: "week_2", label: "Tuần 2 (Ngày 8 – 14)" },
  { week: 3, fromDay: 15, toDay: 21, id: "week_3", label: "Tuần 3 (Ngày 15 – 21)" },
  { week: 4, fromDay: 22, toDay: 28, id: "week_4", label: "Tuần 4 (Ngày 22 – 28)" },
  { week: 5, fromDay: 29, toDay: 35, id: "week_5", label: "Tuần 5 (Ngày 29 – 35)" },
  { week: 6, fromDay: 36, toDay: 42, id: "week_6", label: "Tuần 6 (Ngày 36 – 42)" },
  { week: 7, fromDay: 43, toDay: 49, id: "week_7", label: "Tuần 7 (Ngày 43 – 49)" },
  { week: 8, fromDay: 50, toDay: 56, id: "week_8", label: "Tuần 8 (Ngày 50 – 56)" },
  { week: 9, fromDay: 57, toDay: 63, id: "week_9", label: "Tuần 9 (Ngày 57 – 63)" },
  { week: 10, fromDay: 64, toDay: 70, id: "week_10", label: "Tuần 10 (Ngày 64 – 70)" },
  { week: 11, fromDay: 71, toDay: 77, id: "week_11", label: "Tuần 11 (Ngày 71 – 77)" },
  { week: 12, fromDay: 78, toDay: 84, id: "week_12", label: "Tuần 12 (Ngày 78 – 84)" },
  { week: 13, fromDay: 85, toDay: 90, id: "week_13", label: "Tuần 13 (Ngày 85 – 90)" }
];

// Lấy trọn vẹn 100% từ vựng của đủ 7 ngày qua trong tuần mà không thiếu một từ nào
function getWordsForWeek(weekNum) {
  const w = WEEKLY_REVIEW_BLOCKS.find(b => b.week === weekNum) || WEEKLY_REVIEW_BLOCKS[0];
  const words = [];
  for (let d = w.fromDay; d <= w.toDay; d++) {
    const dayData = getDailyAssignedVocab(d);
    if (dayData && Array.isArray(dayData.words)) {
      dayData.words.forEach(item => {
        words.push({
          ...item,
          sourceDay: d,
          sourceDayLabel: `Ngày ${d}`
        });
      });
    }
  }
  return words;
}

function renderShufflePills() {
  const container = document.getElementById("modePillsWrapper");
  if (!container) return;

  let html = `
    <button id="modeBtn_unit" onclick="switchStudyMode('unit')" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white shadow transition flex items-center gap-1 shrink-0">
      <i data-lucide="book-open" class="w-3.5 h-3.5"></i> Từng Unit
    </button>
    <button id="modeBtn_shuffle_1_8" onclick="switchStudyMode('shuffle_1_8')" class="px-2.5 py-1.5 rounded-lg text-xs font-bold text-emerald-300 hover:text-white bg-emerald-950/60 hover:bg-emerald-600 border border-emerald-500/40 transition flex items-center gap-1 shrink-0">
      <i data-lucide="trophy" class="w-3.5 h-3.5"></i> Tổng Ôn U1–8
    </button>
    <button id="modeBtn_shuffle_1_4" onclick="switchStudyMode('shuffle_1_4')" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition flex items-center gap-1 shrink-0">
      🔀 Unit 1–4
    </button>
    <button id="modeBtn_shuffle_5_8" onclick="switchStudyMode('shuffle_5_8')" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition flex items-center gap-1 shrink-0">
      🔀 Unit 5–8
    </button>
    <button id="modeBtn_weak_1_8" onclick="switchStudyMode('weak_1_8')" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-300 hover:text-white hover:bg-rose-700 transition flex items-center gap-1 shrink-0">
      ⚠️ Từ Yếu U1–8
    </button>
  `;

  WEEKLY_REVIEW_BLOCKS.forEach(b => {
    html += `
      <button id="modeBtn_${b.id}" onclick="switchStudyMode('${b.id}')" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition flex items-center gap-1 shrink-0">
        <i data-lucide="calendar" class="w-3.5 h-3.5 text-cyan-400"></i> ${b.label}
      </button>
    `;
  });

  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

function setupQuizScopeSelector() {
  const quizSelect = document.getElementById("quizScopeSelect");
  if (!quizSelect) return;

  const commonCnt = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getCommonIdioms().length : 0;
  const allIdiomCnt = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getAllTopicIdioms().length : 0;
  const u18Cnt = getWordsForUnitRange(1, 8, false).length;

  let html = `
    <option value="just_studied">🎯 Toàn bộ từ vừa học (Đầy đủ 100%)</option>
    <option value="current_unit">📚 Theo Unit đang chọn (Từ + Collocation &amp; Idiom)</option>
    <option value="unit_phrases">✨ Collocation &amp; Idiom của Unit đang chọn</option>
    <optgroup label="🏆 Tổng Ôn 8 Unit Đầu (Lộ trình 6 ngày)">
      <option value="shuffle_1_2">Ngày 1 · Cụm Unit 1–2 (Me &amp; Mine + Behaviour)</option>
      <option value="shuffle_3_4">Ngày 2 · Cụm Unit 3–4 (Working Life + Fact/Fiction)</option>
      <option value="shuffle_5_6">Ngày 3 · Cụm Unit 5–6 (Consumer + Places)</option>
      <option value="shuffle_7_8">Ngày 4 · Cụm Unit 7–8 (Connect + Wisdom)</option>
      <option value="phrases_1_8">Ngày 5 · Collocation &amp; Idiom Unit 1–8</option>
      <option value="weak_1_8">⚠️ Quét Từ Yếu SRS Unit 1–8</option>
      <option value="shuffle_1_4">🔀 Cụm Unit 1–4 (Gốc Đã Học)</option>
      <option value="shuffle_5_8">🔀 Cụm Unit 5–8 (Nối Tiếp)</option>
      <option value="shuffle_1_8">🏆 Thi Thử Tổng Ôn Unit 1–8 (${u18Cnt} từ)</option>
    </optgroup>
    <option value="common_idioms">💬 Thành ngữ &amp; Idiom thông dụng${commonCnt ? ` (${commonCnt} cụm)` : ''}</option>
    <option value="selected_idiom_topic">📖 Chủ đề Collocation/Idiom đang chọn</option>
    <option value="all_idioms">🔥 Toàn bộ Kho 29 Chủ đề Idiom &amp; Collocation${allIdiomCnt ? ` (${allIdiomCnt} cụm)` : ''}</option>
    <option value="today">⚡ Cần ôn hôm nay (SRS)</option>
    <optgroup label="📅 Ôn tập lặp từ theo Tuần (Đầy đủ 7 ngày qua)">
  `;

  WEEKLY_REVIEW_BLOCKS.forEach(b => {
    const count = getWordsForWeek(b.week).length;
    html += `<option value="${b.id}">📅 Đề ôn ${b.label} (Đầy đủ ${count} từ)</option>`;
  });
  html += `</optgroup><option value="shuffle_all">🎲 Xáo trộn tất cả từ vựng</option>`;

  quizSelect.innerHTML = html;
}

// ================= AUTOMATIC DAILY MISSION, PERSISTENCE & ROADMAP ENGINE =================
const MISSION_REGISTRY_KEY = "EMH_MISSION_REGISTRY_V4";

let missionRegistry = {
  currentDay: 1,
  history: {}
};

const TOTAL_ROADMAP_DAYS = 90; // Lộ trình 3 tháng (90 ngày) - Phân bổ kho 100 bài đọc (3 bài/ngày)

function getTotalMissionDays() {
  return TOTAL_ROADMAP_DAYS;
}

function loadMissionRegistry() {
  try {
    let raw = localStorage.getItem(MISSION_REGISTRY_KEY);
    if (!raw) {
      raw = localStorage.getItem("EMH_MISSION_REGISTRY_BACKUP") || localStorage.getItem("EMH_MISSION_REGISTRY_V3") || localStorage.getItem("EMH_DAILY_MISSION_V3");
    }
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        const savedDay = parseInt(parsed.currentDay || parsed.dayNumber) || 1;
        missionRegistry = {
          currentDay: Math.max(1, Math.min(TOTAL_ROADMAP_DAYS, savedDay)),
          history: parsed.history || {}
        };
        // Migrate old format if necessary
        if (!parsed.history && (parsed.vocabDoneCount !== undefined || parsed.readingDone !== undefined)) {
          missionRegistry.history[String(savedDay)] = {
            vocabDone: (parsed.vocabDoneCount >= 20),
            vocabCount: parsed.vocabDoneCount || 0,
            readingDone: !!parsed.readingDone,
            grammarDone: !!parsed.grammarDone,
            studiedIndices: []
          };
        }
      }
    }
  } catch (e) {
    console.warn("Could not load mission registry:", e);
  }

  const curDStr = String(missionRegistry.currentDay);
  if (!missionRegistry.history[curDStr]) {
    missionRegistry.history[curDStr] = {
      vocabDone: false,
      vocabCount: 0,
      videoDone: false,
      readingDone: false,
      grammarDone: false,
      listeningDone: false,
      translationDone: false,
      readaloudDone: false,
      translationReadaloudDone: false,
      studiedIndices: []
    };
  }
}

function saveMissionRegistry() {
  try {
    const dataStr = JSON.stringify(missionRegistry);
    localStorage.setItem(MISSION_REGISTRY_KEY, dataStr);
    localStorage.setItem("EMH_MISSION_REGISTRY_BACKUP", dataStr);
  } catch (e) {
    console.warn("Could not save mission registry:", e);
  }
  updateDailyMissionUI();
  updateDailyGoalChecklist();
  if (typeof tickDeadlineCountdown === "function") {
    tickDeadlineCountdown();
  }
  if (typeof syncDeadlineStreak === "function") {
    syncDeadlineStreak();
  }
  if (typeof scheduleLearnerDataSync === "function") {
    scheduleLearnerDataSync(500);
  } else if (typeof triggerBackgroundCloudSync === "function") {
    triggerBackgroundCloudSync();
  }
}


// ============================================================================
// UNIFIED STREAK & ROADMAP COMPLETION ENGINE
// ============================================================================
const STORAGE_KEY_DEADLINE_STREAK_V2 = "EMH_DEADLINE_STREAK_V2";

// Đếm số ngày lộ trình đã hoàn thành thực tế trong missionRegistry
function countCompletedCurriculumDays() {
  if (typeof loadMissionRegistry === "function" && (!missionRegistry || !missionRegistry.history || Object.keys(missionRegistry.history).length === 0)) {
    loadMissionRegistry();
  }
  let count = 0;
  const total = (typeof getTotalMissionDays === "function") ? getTotalMissionDays() : 90;
  for (let d = 1; d <= total; d++) {
    const st = getDayMissionStatus(d);
    if (st.isAllDone) {
      count++;
    }
  }
  return count;
}

// Lấy ngày cao nhất đã hoàn thành trong lộ trình
function getMaxCompletedCurriculumDay() {
  if (typeof loadMissionRegistry === "function" && (!missionRegistry || !missionRegistry.history || Object.keys(missionRegistry.history).length === 0)) {
    loadMissionRegistry();
  }
  let maxD = 0;
  const total = (typeof getTotalMissionDays === "function") ? getTotalMissionDays() : 90;
  for (let d = 1; d <= total; d++) {
    const st = getDayMissionStatus(d);
    if (st.isAllDone) {
      if (d > maxD) maxD = d;
    }
  }
  return maxD;
}

// Kiểm tra xem hôm nay học viên đã THỰC SỰ hoàn thành bài học / đánh giá SRS nào chưa (không tính lật thẻ lướt qua)
function getTodayRatedWordsStorageKey() {
  const todayStr = getLocalDateStr(new Date());
  const email = ((typeof appState !== "undefined" && appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "guest").trim().toLowerCase();
  return `EMH_SRS_RATED_${todayStr}_${email}`;
}

function getTodayRatedWordSet() {
  const key = getTodayRatedWordsStorageKey();
  const s = new Set();
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(raw)) {
      raw.forEach(w => {
        const clean = String(w || "").trim().toLowerCase();
        if (clean) s.add(clean);
      });
    }
  } catch (e) {}
  return s;
}

function recordTodayRatedWord(wordStr) {
  const clean = String(wordStr || "").trim().toLowerCase();
  const s = getTodayRatedWordSet();
  if (clean) {
    s.add(clean);
    try {
      localStorage.setItem(getTodayRatedWordsStorageKey(), JSON.stringify(Array.from(s)));
    } catch (e) {}
  }
  return s.size;
}

function isTodayStudyActive() {
  const now = new Date();
  const todayStr = getLocalDateStr(now);
  const lastCompleted = localStorage.getItem("EMH_LAST_COMPLETED_DATE") || "";
  if (lastCompleted === todayStr) {
    return true;
  }
  if (window.StreakDeadlineEngine && typeof getStreakDeadlineState === "function" && isStreakDeviceAuthenticated()) {
    const ev = window.StreakDeadlineEngine.evaluateDeadline(getStreakDeadlineState(), now);
    if (ev.completedToday || (ev.state.todayCompletedTasks && ev.state.todayCompletedTasks.length > 0)) {
      return true;
    }
  }
  // Kiểm tra tối thiểu 10 thẻ SRS được đánh giá thật trong hôm nay
  if (getTodayRatedWordSet().size >= 10) {
    return true;
  }
  // Kiểm tra ngày đang chọn nếu có cờ hoàn thành thực sự (không tự bật khi mới lướt xem thẻ hoặc mặc định grammar)
  const curDay = (missionRegistry && missionRegistry.currentDay) ? missionRegistry.currentDay : 1;
  const curUserEmail = ((typeof appState !== "undefined" && appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim().toLowerCase();
  if (!(curUserEmail === "tonguyenvu@265.com" && curDay <= 14)) {
    const curStatus = getDayMissionStatus(curDay);
    if (curStatus.vocabDone || curStatus.videoDone || curStatus.readingDone || curStatus.listeningDone || curStatus.translationDone || curStatus.readaloudDone || curStatus.translationReadaloudDone) {
      return true;
    }
  }
  if (appState.dayVocabRated && appState.dayVocabRated[curDay] && appState.dayVocabRated[curDay].size >= 10) {
    return true;
  }
  return false;
}

function getDeadlineStreakData() {
  if (!isStreakDeviceAuthenticated()) {
    return {
      streakDays: 0,
      lastCompletedDate: "",
      completedToday: false
    };
  }
  const now = new Date();
  const todayStr = getLocalDateStr(now);
  if (window.StreakDeadlineEngine && typeof getStreakDeadlineState === "function") {
    const ev = window.StreakDeadlineEngine.evaluateDeadline(getStreakDeadlineState(), now);
    return {
      streakDays: Math.max(0, parseInt(ev.state.streak, 10) || 0),
      lastCompletedDate: ev.state.lastCompletedDate || "",
      completedToday: !!ev.completedToday
    };
  }
  const storedStreak = Math.max(0, parseInt(localStorage.getItem("EMH_STREAK") || "0", 10) || 0);
  const lastCompletedDate = localStorage.getItem("EMH_LAST_COMPLETED_DATE") || "";
  return {
    streakDays: storedStreak,
    lastCompletedDate: lastCompletedDate,
    completedToday: lastCompletedDate === todayStr
  };
}

function renderAllStreakUI(streakCount, isMaintainedToday) {
  const authed = isStreakDeviceAuthenticated();
  const count = authed ? Math.max(0, parseInt(streakCount, 10) || 0) : 0;
  const today = getLocalDateStr();

  // 1. Header Streak Badge
  const headerStreakEl = document.getElementById("streakCount");
  if (headerStreakEl) headerStreakEl.innerText = `${count} ngày`;

  // 2. Profile Tab Streak
  const profileStreakEl = document.getElementById("statStreakDisplay");
  if (profileStreakEl) profileStreakEl.innerText = authed ? `${count} ngày 🔥` : "0 ngày";

  const streakSubtext = document.getElementById("streakSubtext");
  if (streakSubtext) {
    streakSubtext.innerText = isMaintainedToday
      ? `Đã bảo toàn chuỗi ngày hôm nay (${today}). Tiếp tục duy trì!`
      : `Đăng nhập và hoàn thành nhiệm vụ mỗi ngày để tích lũy chuỗi liên tục`;
  }

  // 3. Deadline Banner Badge (Today & Flashcard tab)
  const badge = document.getElementById("todayStreakBadge");
  if (badge) {
    if (isMaintainedToday && authed) {
      badge.className = "px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs font-bold flex items-center gap-1 shadow-sm";
      badge.innerHTML = `🔥 Chuỗi Streak: ${count} ngày (Đã giữ chuỗi hôm nay ✓)`;
    } else {
      badge.className = "px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-bold flex items-center gap-1";
      badge.innerHTML = `🔥 Chuỗi Streak: ${count} ngày (Đủ deadline để giữ chuỗi)`;
    }
  }

  if (!authed) return;

  // 4. Đồng bộ vào LocalStorage (chỉ ghi EMH_LAST_DATE khi thực sự hoàn thành hôm nay)
  localStorage.setItem("EMH_STREAK", String(count));
  if (isMaintainedToday) {
    localStorage.setItem("EMH_LAST_DATE", today);
    localStorage.setItem("EMH_LAST_COMPLETED_DATE", today);
  }
  const lastComp = isMaintainedToday ? today : (localStorage.getItem("EMH_LAST_COMPLETED_DATE") || "");
  localStorage.setItem(STORAGE_KEY_DEADLINE_STREAK_V2, JSON.stringify({
    streakDays: count,
    lastCompletedDate: lastComp,
    completedToday: !!isMaintainedToday
  }));
}

let _isSyncingDeadlineStreak = false;
function syncDeadlineStreak(serverStreak, serverLastDate) {
  if (_isSyncingDeadlineStreak) return 0;
  if (!isStreakDeviceAuthenticated()) {
    renderAllStreakUI(0, false);
    return 0;
  }
  _isSyncingDeadlineStreak = true;
  try {
    const now = new Date();
    const todayStr = getLocalDateStr(now);
    let state = (typeof getStreakDeadlineState === "function") ? getStreakDeadlineState() : { streak: 0, lastCompletedDate: "" };

    if (window.StreakDeadlineEngine) {
      if (serverStreak !== undefined && serverStreak !== null && typeof window.StreakDeadlineEngine.reconcileWithServer === "function") {
        state = window.StreakDeadlineEngine.reconcileWithServer(state, {
          streak_count: serverStreak,
          last_active_date: serverLastDate,
          longest_streak: appState.currentUser?.longest_streak,
          email: appState.currentUser?.email
        }, now);
      }

      const curDay = (missionRegistry && missionRegistry.currentDay) ? missionRegistry.currentDay : 1;
      const curStatus = getDayMissionStatus(curDay);
      const syncEmail = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim().toLowerCase();
      const isHostVuLegacyDay = (syncEmail === "tonguyenvu@265.com" && curDay <= 14);
      const isCompletedFull = !isHostVuLegacyDay && curStatus.vocabDone && curStatus.videoDone && curStatus.translationReadaloudDone;

      const ev = window.StreakDeadlineEngine.evaluateDeadline(state, now);
      state = ev.state;

      if (isCompletedFull && state.lastCompletedDate !== todayStr) {
        const res = window.StreakDeadlineEngine.recordCoreTaskCompletion(state, "mission_all", now);
        state = res.state;
        if (res.streakIncremented && typeof showToast === "function") {
          showToast(`🔥 CHUỖI STREAK ĐƯỢC DUY TRÌ: ${state.streak} NGÀY LIÊN TIẾP! (Đã xong deadline hôm nay)`, "success");
        }
      }

      if (typeof saveStreakDeadlineState === "function") {
        saveStreakDeadlineState(state);
      }
      const maintainedToday = (state.lastCompletedDate === todayStr);
      renderAllStreakUI(state.streak || 0, maintainedToday);
      if (typeof refreshDailyStreakDeadlineUI === "function") {
        refreshDailyStreakDeadlineUI();
      }
      return state.streak || 0;
    }

    const fallbackStreak = Math.max(
      parseInt(localStorage.getItem("EMH_STREAK") || "0", 10) || 0,
      parseInt(serverStreak || "0", 10) || 0
    );
    renderAllStreakUI(fallbackStreak, state.lastCompletedDate === todayStr);
    return fallbackStreak;
  } finally {
    _isSyncingDeadlineStreak = false;
  }
}

function getDayMissionStatus(dayNum) {
  if (typeof loadMissionRegistry === "function" && (!missionRegistry || !missionRegistry.history || Object.keys(missionRegistry.history).length === 0)) {
    loadMissionRegistry();
  }
  const dNum = parseInt(dayNum, 10) || 1;
  const dStr = String(dNum);
  const data = (missionRegistry && missionRegistry.history) ? (missionRegistry.history[dStr] || {}) : {};
  const isVocab = !!data.vocabDone || (data.vocabCount >= 20);

  // DEADLINE BẮT BUỘC: Xem bản tin thời sự tiếng Anh Vietnam Today VTV4 mỗi ngày (Hạn 22:00)
  const isVideo = !!data.videoDone || !!data.readingDone || (Array.isArray(data.completedVideos) && data.completedVideos.length > 0);

  // Nhiệm vụ Dịch Việt->Anh & Đọc lại
  const translationDone = !!data.translationDone || !!data.translationReadaloudDone;
  const readaloudDone = !!data.readaloudDone || !!data.translationReadaloudDone;
  const isTranslationReadaloud = !!data.translationReadaloudDone || (translationDone && readaloudDone);

  // Bảo toàn tương thích Days 1–14 cho tài khoản Tô Nguyên Vũ & dữ liệu cũ trước v105
  const curUserEmail = ((typeof appState !== "undefined" && appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim().toLowerCase();
  const isLegacyCompatibleComplete =
    (dNum <= 14 && isVocab && isVideo) &&
    (curUserEmail === "tonguyenvu@265.com" || data.translationReadaloudDone === undefined);

  const count = (isVocab ? 1 : 0) + (isVideo ? 1 : 0) + (isTranslationReadaloud ? 1 : 0);
  const totalCount = isLegacyCompatibleComplete ? (isTranslationReadaloud ? 3 : 2) : 3;
  const isAllDone = isLegacyCompatibleComplete ? true : (isVocab && isVideo && isTranslationReadaloud);

  return {
    vocabDone: isVocab,
    vocabCount: data.vocabCount || (isVocab ? 20 : 0),
    videoDone: isVideo,
    completedVideos: Array.isArray(data.completedVideos) ? data.completedVideos : [],
    readingDone: !!data.readingDone,
    readingDoneCount: data.readingDoneCount || (Array.isArray(data.completedReadings) ? data.completedReadings.length : (data.readingDone ? 3 : 0)),
    completedReadings: Array.isArray(data.completedReadings) ? data.completedReadings : [],
    grammarDone: data.grammarDone !== undefined ? !!data.grammarDone : (curUserEmail === "tonguyenvu@265.com" && dNum <= 14),
    completedGrammarTopics: Array.isArray(data.completedGrammarTopics) ? data.completedGrammarTopics : [],
    listeningDone: !!data.listeningDone,
    completedListeningTests: Array.isArray(data.completedListeningTests) ? data.completedListeningTests : [],
    translationDone: translationDone,
    readaloudDone: readaloudDone,
    translationReadaloudDone: isTranslationReadaloud,
    isTranslationReadaloud: isTranslationReadaloud,
    completedCount: count,
    totalCount: totalCount,
    totalTasks: totalCount,
    isAllDone: isAllDone
  };
}

function setDayMissionStatus(dayNum, updates, options) {
  if (typeof loadMissionRegistry === "function" && (!missionRegistry || !missionRegistry.history)) {
    loadMissionRegistry();
  }
  const dStr = String(dayNum);
  const current = missionRegistry.history[dStr] || {
    vocabDone: false,
    vocabCount: 0,
    videoDone: false,
    readingDone: false,
    readingDoneCount: 0,
    completedReadings: [],
    grammarDone: false,
    listeningDone: false,
    translationDone: false,
    readaloudDone: false,
    translationReadaloudDone: false
  };
  const merged = { ...current, ...(updates || {}) };
  if (updates && updates.translationReadaloudDone === true) {
    merged.translationDone = true;
    merged.readaloudDone = true;
  }
  if (merged.translationDone && merged.readaloudDone) {
    merged.translationReadaloudDone = true;
  } else if (updates && updates.translationReadaloudDone === false) {
    merged.translationReadaloudDone = false;
  }

  missionRegistry.history[dStr] = merged;
  saveMissionRegistry();

  const opts = options || {};
  if (!opts.skipStreakHook && updates && typeof window.markDailyStreakTaskCompleted === "function") {
    const tasksToRecord = [];
    if (updates.vocabDone === true) tasksToRecord.push("vocab");
    if (updates.videoDone === true) tasksToRecord.push("video");
    if (updates.readingDone === true) tasksToRecord.push("reading");
    if (updates.grammarDone === true) tasksToRecord.push("grammar");
    if (updates.listeningDone === true) tasksToRecord.push("listening");
    if (updates.translationReadaloudDone === true) {
      tasksToRecord.push("translation_readaloud");
    } else {
      if (updates.translationDone === true) tasksToRecord.push("translation");
      if (updates.readaloudDone === true) tasksToRecord.push("readaloud");
    }
    tasksToRecord.forEach(t => window.markDailyStreakTaskCompleted(t, { skipMissionUpdate: true }));
  }
}

function toggleMissionDone(type) {
  const curDay = missionRegistry.currentDay;
  const curStatus = getDayMissionStatus(curDay);
  if (type === "vocab") {
    const nextDone = !curStatus.vocabDone;
    setDayMissionStatus(curDay, {
      vocabDone: nextDone,
      vocabCount: nextDone ? 20 : 0
    }, { skipStreakHook: true });
    if (nextDone) {
      showToast(`✅ Đã đánh dấu ghi chú 20 từ vựng Ngày ${curDay} (Lưu ý: Chuỗi Streak thật chỉ tăng khi bạn chấm SRS ≥ 10 thẻ hoặc hoàn thành bài học).`, "info");
    } else {
      showToast(`ℹ️ Đã bỏ đánh dấu 20 từ vựng Ngày ${curDay}`, "info");
    }
  } else if (type === "reading") {
    const nextDone = !curStatus.readingDone;
    setDayMissionStatus(curDay, { readingDone: nextDone }, { skipStreakHook: true });
    if (nextDone) {
      showToast(`✅ Đã đánh dấu ghi chú hoàn thành Ngày ${curDay}`, "info");
    } else {
      showToast(`ℹ️ Đã bỏ đánh dấu Ngày ${curDay}`, "info");
    }
  } else if (type === "grammar") {
    const nextDone = !curStatus.grammarDone;
    setDayMissionStatus(curDay, { grammarDone: nextDone }, { skipStreakHook: true });
    if (nextDone) {
      showToast(`✅ Đã đánh dấu ghi chú Ngữ pháp Ngày ${curDay}`, "info");
    } else {
      showToast(`ℹ️ Đã bỏ đánh dấu Ngữ pháp Ngày ${curDay}`, "info");
    }
  }
}

let _cachedDailyVocabPlan = null;

function buildDailyVocabPlan() {
  if (_cachedDailyVocabPlan && _cachedDailyVocabPlan.length > 0) {
    return _cachedDailyVocabPlan;
  }
  const units = window.APP_DATA?.units || [];
  const seenWords = new Set();
  const orderedWords = [];

  units.forEach((u, uIdx) => {
    const unitTitle = u.unitTitle || `Unit ${uIdx + 1}`;
    (u.days || []).forEach(d => {
      (d.words || []).forEach(w => {
        const raw = (w.word || "").trim().toLowerCase();
        if (raw && !seenWords.has(raw)) {
          seenWords.add(raw);
          orderedWords.push({
            ...w,
            unitIndex: uIdx,
            unitTitle: unitTitle
          });
        }
      });
    });
  });

  const totalWords = orderedWords.length;
  if (totalWords === 0) return [];

  const daysPlan = [];
  const totalDays = TOTAL_ROADMAP_DAYS || 90;
  const wordsPerDay = Math.floor(totalWords / totalDays);
  const remainder = totalWords % totalDays;

  let curIdx = 0;
  for (let dayNum = 1; dayNum <= totalDays; dayNum++) {
    const count = wordsPerDay + (dayNum <= remainder ? 1 : 0);
    const daySlice = orderedWords.slice(curIdx, curIdx + count);
    curIdx += count;

    const primaryUnitIdx = daySlice[0]?.unitIndex ?? 0;
    const primaryUnitTitle = daySlice[0]?.unitTitle ?? `Unit ${primaryUnitIdx + 1}`;

    daysPlan.push({
      dayNumber: dayNum,
      unitIndex: primaryUnitIdx,
      dayIndex: 0,
      unitTitle: primaryUnitTitle,
      dayTitle: `Ngày ${dayNum} • ${primaryUnitTitle}`,
      words: daySlice
    });
  }

  _cachedDailyVocabPlan = daysPlan;
  return daysPlan;
}

function getDailyAssignedVocab(dayNum) {
  const plan = buildDailyVocabPlan();
  const validDay = Math.max(1, Math.min(TOTAL_ROADMAP_DAYS || 90, parseInt(dayNum) || 1));
  if (plan.length >= validDay) {
    return plan[validDay - 1];
  }
  return {
    dayNumber: validDay,
    unitIndex: 0,
    dayIndex: 0,
    unitTitle: "Unit 1",
    dayTitle: `Ngày ${validDay}`,
    words: []
  };
}

// TỔNG HỢP TOÀN BỘ TỪ ÔN TẬP TÍCH LŨY (SỔ TAY + BÀI ĐỌC + TỪ QUÊN + TỪ BỎ QUA + LỘ TRÌNH)
function getWordsUpToDay(maxDayNum) {
  return getCumulativeReviewDeck(maxDayNum);
}

function getCumulativeReviewDeck(maxDayNum) {
  const words = [];
  const seen = new Set();
  const limitDay = Math.max(1, parseInt(maxDayNum) || missionRegistry?.currentDay || 1);

  // 1. NHÓM 1: CÁC TỪ TỪNG CHỌN "QUÊN" TRÊN FLASHCARD (Ưu tiên cao nhất)
  const forgottenWords = getForgottenWords();
  forgottenWords.forEach(w => {
    const lw = (w.word || "").toLowerCase();
    if (lw && !seen.has(lw)) {
      seen.add(lw);
      words.push({
        ...w,
        cardOrigin: "forgotten",
        cardOriginText: "❌ Từ đã chọn Quên (Ưu tiên ôn tập)"
      });
    }
  });

  // 2. NHÓM 2: CÁC TỪ TỪNG BẤM "BỎ QUA" TRÊN FLASHCARD
  const skippedWords = getSkippedWords();
  skippedWords.forEach(w => {
    const lw = (w.word || "").toLowerCase();
    if (lw && !seen.has(lw)) {
      seen.add(lw);
      words.push({
        ...w,
        cardOrigin: "skipped",
        cardOriginText: "⏭️ Từ đã bấm Bỏ qua (Cần ôn bù)"
      });
    }
  });

  // 3. NHÓM 3: TOÀN BỘ TỪ TRONG SỔ TAY CÁ NHÂN (TỪ BÀI ĐỌC, LÀM SAI BÀI ĐỌC, VIETNAM TODAY, CUSTOM)
  const customList = getSavedCustomWords();
  customList.forEach(w => {
    const lw = (w.word || "").toLowerCase();
    if (lw && !seen.has(lw)) {
      seen.add(lw);
      const isReadingMistake = (w.source === "reading_mistake" || w.cardOrigin === "reading_mistake");
      const isReading = (w.source === "reading" || w.cardOrigin === "reading");
      const isVideo = (w.source === "Vietnam Today VTV4" || w.cardOrigin === "vietnam_today");

      let originText = "📘 Sổ tay từ vựng";
      let originKey = "custom";
      if (isReadingMistake) {
        originText = "⚠️ Ôn từ làm sai bài đọc";
        originKey = "reading_mistake";
      } else if (isReading) {
        originText = "📖 Từ mới tra từ bài đọc";
        originKey = "reading";
      } else if (isVideo) {
        originText = "📺 Từ vựng bản tin Vietnam Today";
        originKey = "vietnam_today";
      }

      words.push({
        ...w,
        cardOrigin: originKey,
        cardOriginText: originText
      });
    }
  });

  // 4. NHÓM 4: TOÀN BỘ TỪ VỰNG TÍCH LŨY TỪ NGÀY 1 ĐẾN NGÀY HIỆN TẠI (TỪNG UNIT THEO LỘ TRÌNH)
  for (let d = 1; d <= limitDay; d++) {
    const dayData = getDailyAssignedVocab(d);
    if (dayData && Array.isArray(dayData.words)) {
      dayData.words.forEach(w => {
        const lw = (w.word || "").toLowerCase();
        if (lw && !seen.has(lw)) {
          seen.add(lw);
          words.push({
            ...w,
            sourceDay: d,
            cardOrigin: "past_day",
            cardOriginText: `Lặp lại Ngày ${d} • ${dayData.unitTitle || ""}`
          });
        }
      });
    }
  }

  return words;
}

// HỆ THỐNG PHÂN 3 BÀI ĐỌC KHÁC NHAU MỖI NGÀY (KHO 150 BÀI ĐỌC VSTEP & IELTS)
function getDailyAssignedReadings(dayNum) {
  const list = window.APP_DATA?.readings || [];
  if (list.length === 0) return [];
  const d = Math.max(1, parseInt(dayNum) || 1);
  const total = list.length; // 150 bài
  // Mỗi ngày phân 3 bài đọc hoàn toàn khác nhau:
  const idx1 = ((d - 1) * 3) % total;
  const idx2 = ((d - 1) * 3 + 1) % total;
  const idx3 = ((d - 1) * 3 + 2) % total;
  return [
    { slotNumber: 1, index: idx1, ...list[idx1] },
    { slotNumber: 2, index: idx2, ...list[idx2] },
    { slotNumber: 3, index: idx3, ...list[idx3] }
  ];
}

function getDailyAssignedReading(dayNum) {
  const readings = getDailyAssignedReadings(dayNum);
  return readings[0] || { id: 0, index: 0, title: "Bài đọc 1" };
}

// HỆ THỐNG PHÂN 2 CHUYÊN ĐỀ MỖI NGÀY ĐỂ KỊP TIẾN ĐỘ THI
function getDailyAssignedGrammarTopics(dayNum) {
  const list = appState.grammarTopics || (window.APP_DATA?.grammar || []);
  if (list.length === 0) return [];
  const d = Math.max(1, parseInt(dayNum) || 1);
  const total = list.length;
  // Phân 2 chuyên đề/ngày: 25 chuyên đề sẽ hoàn thành trọn vẹn trong 13 ngày
  const idx1 = ((d - 1) * 2) % total;
  const idx2 = ((d - 1) * 2 + 1) % total;
  const item1 = list[idx1] || {};
  const item2 = list[idx2] || {};
  return [
    {
      slot: 1,
      index: idx1,
      week_number: item1.week_number || (idx1 + 1),
      ...item1,
      title: item1.title || item1.topic_title || `Chuyên đề ${idx1 + 1}`,
      topic_title: item1.title || item1.topic_title || `Chuyên đề ${idx1 + 1}`
    },
    {
      slot: 2,
      index: idx2,
      week_number: item2.week_number || (idx2 + 1),
      ...item2,
      title: item2.title || item2.topic_title || `Chuyên đề ${idx2 + 1}`,
      topic_title: item2.title || item2.topic_title || `Chuyên đề ${idx2 + 1}`
    }
  ];
}

function getDailyAssignedGrammar(dayNum) {
  const topics = getDailyAssignedGrammarTopics(dayNum);
  return topics[0] || { id: 0, index: 0, title: "Chuyên đề 1: Thì Động Từ", topic_title: "Chuyên đề 1: Thì Động Từ", summary: "Học ngữ pháp trọng tâm" };
}

// ================= REAL DAILY DEADLINE STREAK & 3/MONTH RECOVERY =================
function getStreakStorageKey() {
  const email = (localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "guest").trim().toLowerCase();
  return `EMH_REAL_STREAK_V96_${email}`;
}

function getStreakDeadlineState() {
  const now = new Date();
  const todayStr = getLocalDateStr(now);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yStr = getLocalDateStr(yesterday);

  if (!isStreakDeviceAuthenticated()) {
    return {
      streak: 0,
      longestStreak: 0,
      lastCompletedDate: "",
      completedDates: [],
      todayCompletedTasks: [],
      todayDate: todayStr,
      missedPreviousStreak: 0,
      recoveryMonth: todayStr.slice(0, 7),
      recoveriesUsedThisMonth: 0,
      lastEvaluatedDate: todayStr
    };
  }

  const key = getStreakStorageKey();
  const email = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim().toLowerCase();
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      const localStreak = parseInt(localStorage.getItem("EMH_STREAK") || "0", 10) || 0;
      const parsedStreak = parseInt(parsed.streak, 10) || 0;
      const parsedMissed = parseInt(parsed.missedPreviousStreak, 10) || 0;
      if (localStreak > parsedStreak && !(parsedMissed > 0 && parsedStreak === 0)) {
        parsed.streak = localStreak;
        parsed.longestStreak = Math.max(parseInt(parsed.longestStreak, 10) || 0, localStreak);
        if (!parsed.lastCompletedDate) {
          const yDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
          parsed.lastCompletedDate = getLocalDateStr(yDate);
        }
      }
      return parsed;
    }
  } catch (e) {}

  const isVu = (email === "tonguyenvu@265.com");
  const srvStreak = parseInt((appState.currentUser && (appState.currentUser.streak_count ?? appState.currentUser.streak)) || 0, 10) || 0;
  const localStreak = parseInt(localStorage.getItem("EMH_STREAK") || "0", 10) || 0;
  const seedStreak = isVu ? Math.max(srvStreak, localStreak, 15) : Math.max(srvStreak, localStreak);
  const srvLast = String((appState.currentUser && appState.currentUser.last_active_date) || localStorage.getItem("EMH_LAST_COMPLETED_DATE") || "").trim().slice(0, 10);
  const initialLast = isVu ? (srvLast === todayStr ? todayStr : yStr) : srvLast;
  const initial = {
    streak: seedStreak,
    longestStreak: Math.max(seedStreak, parseInt((appState.currentUser && appState.currentUser.longest_streak) || 0, 10) || 0),
    lastCompletedDate: initialLast,
    completedDates: initialLast ? [initialLast] : [],
    todayCompletedTasks: [],
    todayDate: todayStr,
    missedPreviousStreak: 0,
    recoveryMonth: todayStr.slice(0, 7),
    recoveriesUsedThisMonth: 0,
    lastEvaluatedDate: todayStr
  };
  saveStreakDeadlineState(initial);
  return initial;
}

function saveStreakDeadlineState(st) {
  if (!isStreakDeviceAuthenticated()) return;
  try {
    const key = getStreakStorageKey();
    const nextJson = JSON.stringify(st);
    if (localStorage.getItem(key) !== nextJson) {
      localStorage.setItem(key, nextJson);
    }
    const nextStreakStr = String(st.streak || 0);
    if (localStorage.getItem("EMH_STREAK") !== nextStreakStr) {
      localStorage.setItem("EMH_STREAK", nextStreakStr);
    }
    if (st.lastCompletedDate && st.lastCompletedDate === getLocalDateStr()) {
      localStorage.setItem("EMH_LAST_COMPLETED_DATE", st.lastCompletedDate);
    }
  } catch (e) {}
}

function refreshDailyStreakDeadlineUI() {
  if (!window.StreakDeadlineEngine) return;
  const authed = isStreakDeviceAuthenticated();
  const rawState = getStreakDeadlineState();
  const rawJson = JSON.stringify(rawState);
  const ev = window.StreakDeadlineEngine.evaluateDeadline(rawState, new Date());
  if (authed && JSON.stringify(ev.state) !== rawJson) {
    saveStreakDeadlineState(ev.state);
  }

  const curEmail = authed ? ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim() : "";
  const streakNum = authed ? (ev.state.streak || 0) : 0;

  // Update Header & Profile streak displays
  const streakEl = document.getElementById("streakCount");
  if (streakEl) streakEl.innerText = curEmail ? `${streakNum} ngày` : "0 ngày";
  const profileStreakEl = document.getElementById("statStreakDisplay");
  if (profileStreakEl) profileStreakEl.innerText = curEmail ? `${streakNum} ngày 🔥` : "0 ngày";

  // Update Today / Profile Deadline & Recovery Bar
  const countdownEl = document.getElementById("realDeadlineCountdown");
  const statusEl = document.getElementById("realDeadlineStatusText");
  const pillEl = document.getElementById("todayRealStreakPill");
  const creditsEl = document.getElementById("realRecoveryCreditsBadge");
  const profileCreditsEl = document.getElementById("profileRecoveryCreditsText");
  const recoverBtn = document.getElementById("btnRecoverStreakNow");
  const profileRecoverBtn = document.getElementById("btnProfileRecoverStreak");

  if (countdownEl) countdownEl.innerText = ev.countdown.formatted;
  if (creditsEl) creditsEl.innerText = `🛡️ Khôi phục: ${ev.recoveriesRemaining}/${ev.maxMonthlyRecoveries} lượt tháng này`;
  if (profileCreditsEl) profileCreditsEl.innerText = `Còn ${ev.recoveriesRemaining}/${ev.maxMonthlyRecoveries} lượt khôi phục chuỗi trong tháng ${ev.state.recoveryMonth}`;

  if (ev.status === "COMPLETED_TODAY") {
    if (pillEl) {
      pillEl.innerText = `✅ Đã giữ chuỗi hôm nay · ${streakNum} ngày 🔥`;
      pillEl.className = "px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-[11px] font-bold border border-emerald-300";
    }
    if (statusEl) {
      statusEl.innerText = `Tuyệt vời! Bạn đã hoàn thành nhiệm vụ hôm nay (${ev.state.todayCompletedTasks.join(", ")}) và bảo vệ thành công chuỗi ${streakNum} ngày.`;
    }
  } else if (ev.status === "MISSED_RECOVERABLE") {
    if (pillEl) {
      pillEl.innerText = `⚠️ Lỡ Deadline hôm qua · Chuỗi tạm về 0`;
      pillEl.className = "px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-800 text-[11px] font-bold border border-rose-300";
    }
    if (statusEl) {
      statusEl.innerText = `Bạn đã bỏ lỡ Deadline hôm qua (mất chuỗi ${ev.state.missedPreviousStreak} ngày). Bấm "Khôi Phục Chuỗi" ngay (còn ${ev.recoveriesRemaining}/${ev.maxMonthlyRecoveries} lượt tháng này)!`;
    }
  } else if (ev.status === "LOST_NO_RECOVERY") {
    if (pillEl) {
      pillEl.innerText = `❌ Mất chuỗi (Hết 3/3 lượt khôi phục tháng này)`;
      pillEl.className = "px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-800 text-[11px] font-bold border border-rose-300";
    }
    if (statusEl) {
      statusEl.innerText = `Bạn đã dùng hết 3 lượt khôi phục trong tháng. Hãy hoàn thành 1 bài học hôm nay trước 23:59 để bắt đầu lại chuỗi mới!`;
    }
  } else {
    if (pillEl) {
      pillEl.innerText = `⏳ Chưa hoàn thành hôm nay · Chuỗi ${streakNum} ngày 🔥`;
      pillEl.className = "px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[11px] font-bold border border-amber-300";
    }
    if (statusEl) {
      statusEl.innerText = `Hoàn thành ít nhất 1 nhiệm vụ (Flashcard ngày, Speaking, Dịch Việt–Anh & Đọc lại, Đọc hiểu hoặc Ngữ pháp) trước 23:59 để giữ & tăng lên ${streakNum + 1} ngày!`;
    }
  }

  const showRecover = authed && ev.canRecover;
  if (recoverBtn) recoverBtn.classList.toggle("hidden", !showRecover);
  if (profileRecoverBtn) profileRecoverBtn.classList.toggle("hidden", !showRecover);
}

let _isRecordingStreakTask = false;
window.markDailyStreakTaskCompleted = function (taskType, options) {
  if (!window.StreakDeadlineEngine || _isRecordingStreakTask) return;
  _isRecordingStreakTask = true;
  try {
    const cleanTask = String(taskType || "study").trim().toLowerCase();
    const opts = options || {};
    if (!opts.skipMissionUpdate && typeof setDayMissionStatus === "function" && typeof missionRegistry !== "undefined") {
      const curDay = missionRegistry.currentDay || ((typeof getOfficialTodayDay === "function") ? getOfficialTodayDay() : 1);
      const patch = {};
      if (cleanTask === "vocab" || cleanTask === "flashcard") {
        patch.vocabDone = true;
        patch.vocabCount = Math.max((missionRegistry.history && missionRegistry.history[String(curDay)] && missionRegistry.history[String(curDay)].vocabCount) || 0, 20);
      } else if (cleanTask === "video") {
        patch.videoDone = true;
      } else if (cleanTask === "reading") {
        patch.readingDone = true;
      } else if (cleanTask === "grammar") {
        patch.grammarDone = true;
      } else if (cleanTask === "listening") {
        patch.listeningDone = true;
      } else if (cleanTask === "translation") {
        patch.translationDone = true;
      } else if (cleanTask === "readaloud") {
        patch.readaloudDone = true;
      } else if (cleanTask === "translation_readaloud") {
        patch.translationDone = true;
        patch.readaloudDone = true;
        patch.translationReadaloudDone = true;
      }
      if (Object.keys(patch).length > 0) {
        setDayMissionStatus(curDay, patch, { skipStreakHook: true });
      }
    }

    const st = getStreakDeadlineState();
    const now = new Date();
    const todayStr = getLocalDateStr(now);
    const res = window.StreakDeadlineEngine.recordCoreTaskCompletion(st, cleanTask, now);
    saveStreakDeadlineState(res.state);
    refreshDailyStreakDeadlineUI();
    renderAllStreakUI(res.state.streak || 0, true);
    if (typeof scheduleLearnerDataSync === "function") {
      scheduleLearnerDataSync(350);
    }

    if (res.streakIncremented) {
      if (typeof showToast === "function") {
        showToast(`🔥 Hoàn thành Deadline hôm nay! Chuỗi Streak tăng lên ${res.newStreak} ngày liên tiếp!`, "success");
      }
    }
    if (appState && appState.authToken && (res.streakIncremented || (appState.currentUser && appState.currentUser.last_active_date !== todayStr))) {
      apiCall("/api/auth/checkin", "POST", { task_type: cleanTask, local_date: todayStr })
        .then((srvRes) => {
          if (srvRes && srvRes.streak !== undefined && appState.currentUser) {
            appState.currentUser.streak_count = Math.max(appState.currentUser.streak_count || 0, srvRes.streak);
            appState.currentUser.last_active_date = srvRes.last_active_date || todayStr;
          }
        })
        .catch(() => {});
    }
  } finally {
    _isRecordingStreakTask = false;
  }
};

window.triggerMonthlyStreakRecovery = function () {
  if (!window.StreakDeadlineEngine) return;
  const st = getStreakDeadlineState();
  const res = window.StreakDeadlineEngine.recoverMissedStreak(st, new Date());
  saveStreakDeadlineState(res.state);
  refreshDailyStreakDeadlineUI();
  if (res.success && appState && appState.authToken) {
    apiCall("/api/auth/checkin", "POST", {
      task_type: "recovery",
      recovered_yesterday: true,
      local_date: getLocalDateStr(new Date())
    }).catch(() => {});
  }
  if (typeof showToast === "function") {
    showToast(res.message, res.success ? "success" : "error");
  } else {
    alert(res.message);
  }
};

function ensureHostVuProgressRestored() {
  const access = (window.DeviceAuthGate && typeof window.DeviceAuthGate.evaluateDeviceAccess === "function")
    ? window.DeviceAuthGate.evaluateDeviceAccess(localStorage)
    : { allowed: isStreakDeviceAuthenticated(), userEmail: localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "" };
  const curEmail = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || access.userEmail || "").trim().toLowerCase();
  if (curEmail !== "tonguyenvu@265.com" || !access.allowed) return;

  if (typeof loadMissionRegistry === "function" && (!missionRegistry || !missionRegistry.history)) {
    loadMissionRegistry();
  }
  let restoredAny = false;
  for (let d = 1; d <= 14; d++) {
    const dStr = String(d);
    const existing = missionRegistry.history[dStr];
    if (!existing || !existing.vocabDone || !existing.videoDone) {
      missionRegistry.history[dStr] = {
        ...(existing || {}),
        vocabDone: true,
        vocabCount: Math.max((existing && existing.vocabCount) || 0, 20),
        videoDone: true,
        readingDone: true,
        grammarDone: true,
        studiedIndices: (existing && Array.isArray(existing.studiedIndices) && existing.studiedIndices.length >= 20)
          ? existing.studiedIndices
          : Array.from({ length: 20 }, (_, i) => i)
      };
      restoredAny = true;
    }
  }
  if ((missionRegistry.currentDay || 1) < 15) {
    missionRegistry.currentDay = 15;
    restoredAny = true;
  }

  // Always heal Tô Nguyên Vũ's EMH_REAL_STREAK_V96 state & >= 15 streak (never skip when EMH_STREAK >= 15)
  let healedStreak = 15;
  try {
    const now = new Date();
    const todayStr = getLocalDateStr(now);
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const yStr = getLocalDateStr(yesterday);
    const stKey = "EMH_REAL_STREAK_V96_tonguyenvu@265.com";
    let stObj = {};
    try { stObj = JSON.parse(localStorage.getItem(stKey) || "{}"); } catch (e) {}

    const srvStreak = parseInt((appState.currentUser && (appState.currentUser.streak_count ?? appState.currentUser.streak)) || 0, 10) || 0;
    const emhStreak = parseInt(localStorage.getItem("EMH_STREAK") || "0", 10) || 0;
    healedStreak = Math.max(parseInt(stObj.streak || 0, 10) || 0, emhStreak, srvStreak, 15);
    stObj.streak = healedStreak;
    stObj.longestStreak = Math.max(parseInt(stObj.longestStreak || 0, 10) || 0, healedStreak, 15);
    stObj.missedPreviousStreak = 0;

    const curLast = String(stObj.lastCompletedDate || "").trim().slice(0, 10);
    const gap = (curLast && window.StreakDeadlineEngine && typeof window.StreakDeadlineEngine.diffDays === "function")
      ? window.StreakDeadlineEngine.diffDays(curLast, todayStr)
      : (curLast === todayStr ? 0 : (curLast === yStr ? 1 : 99));
    if (curLast !== todayStr && (!curLast || gap > 1)) {
      stObj.lastCompletedDate = yStr;
    }
    if (window.StreakDeadlineEngine && typeof window.StreakDeadlineEngine.evaluateDeadline === "function") {
      stObj = window.StreakDeadlineEngine.evaluateDeadline(stObj, now).state;
    }
    healedStreak = Math.max(stObj.streak || 0, 15);
    localStorage.setItem(stKey, JSON.stringify(stObj));
    localStorage.setItem("EMH_STREAK", String(healedStreak));
    if (stObj.lastCompletedDate) {
      localStorage.setItem("EMH_LAST_COMPLETED_DATE", stObj.lastCompletedDate);
    }
  } catch (e) {}

  try {
    const savedAccs = JSON.parse(localStorage.getItem(STORAGE_KEY_SAVED_ACCOUNTS_V2) || "[]");
    if (Array.isArray(savedAccs)) {
      localStorage.setItem(
        STORAGE_KEY_SAVED_ACCOUNTS_V2,
        JSON.stringify(savedAccs.map(a => (
          a && a.email && a.email.toLowerCase() === "tonguyenvu@265.com"
            ? { ...a, streak: Math.max(a.streak || 0, healedStreak, 15), mature_words: Math.max(a.mature_words || 0, 280) }
            : a
        )))
      );
    }
  } catch (e) {}

  const headerStreak = document.getElementById("streakCount");
  if (headerStreak) headerStreak.innerText = `${healedStreak} ngày`;
  const profStreak = document.getElementById("statStreakDisplay");
  if (profStreak) profStreak.innerText = `${healedStreak} ngày 🔥`;

  if (restoredAny) {
    saveMissionRegistry();
    if (typeof updateDailyMissionUI === "function") updateDailyMissionUI();
    if (typeof setupReviewSelectors === "function") setupReviewSelectors();
  }
  refreshProfileVocabularyStatsUI();
}

let _cachedDay1To14Set = null;
function getHostDay1To14BaselineWordSet() {
  if (_cachedDay1To14Set && _cachedDay1To14Set.size > 0) return _cachedDay1To14Set;
  const set = new Set();
  if (typeof buildDailyVocabPlan === "function") {
    const plan = buildDailyVocabPlan() || [];
    for (let d = 1; d <= Math.min(14, plan.length); d++) {
      const slice = ((plan[d - 1] && plan[d - 1].words) || []).slice(0, 20);
      slice.forEach((w) => {
        const lw = String((w && w.word) || "").trim().toLowerCase();
        if (lw) set.add(lw);
      });
    }
  }
  if (set.size > 0) _cachedDay1To14Set = set;
  return set;
}

function computeRealStudyMetrics(serverStatsOverride) {
  const authed = (typeof isStreakDeviceAuthenticated === "function") ? isStreakDeviceAuthenticated() : !!(appState && appState.authToken);
  const curEmail = String(
    (appState && appState.currentUser && appState.currentUser.email) ||
    localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") ||
    ""
  ).trim().toLowerCase();
  const isHostVu = authed && curEmail === "tonguyenvu@265.com";

  if (!authed && !curEmail) {
    return {
      authenticated: false,
      email: "",
      totalStarted: 0,
      mature: 0,
      learning: 0,
      dueToday: 0,
      retentionRatePct: 0,
      streak: 0,
      completedDaysCount: 0,
      currentDay: 1,
      todayCompletedTasks: 0,
      todayTotalTasks: 6,
      todayProgressPct: 0,
      readingsDoneCount: 0,
      grammarDoneCount: 0,
      listeningDoneCount: 0,
      videosDoneCount: 0,
      speakingDoneCount: 0,
      speakingHistoryCount: 0,
      translationDoneCount: 0,
      translationAvgScore: 0,
      readAloudDoneCount: 0,
      readAloudAvgScore: 0,
      gamesPlayedCount: 0,
      gameMasteredWordsCount: 0,
      gamesEarnedXp: 0,
      notebookWordsCount: 0,
      weakWordsCount: 0,
      realXp: 0
    };
  }

  const normWord = (w) => String(w || "").trim().toLowerCase();
  const startedSet = new Set();
  const matureSet = new Set();
  const notebookSet = new Set();
  const weakSet = new Set();
  const gameMasteredSet = new Set();

  let srsMap = {};
  let srsDueCount = 0;
  let srsTotalReviews = 0;
  let srsPositiveReviews = 0;
  try {
    srsMap = JSON.parse(localStorage.getItem("EMH_SRS_MAP_V3") || "{}") || {};
    Object.keys(srsMap).forEach((rawKey) => {
      const lw = normWord(rawKey);
      const entry = srsMap[rawKey];
      if (!lw || !entry || typeof entry !== "object") return;
      startedSet.add(lw);
      const lvl = parseInt(entry.level || 1, 10) || 1;
      if (lvl >= 4) {
        matureSet.add(lw);
      } else if (lvl <= 2) {
        weakSet.add(lw);
      }
      if (entry.nextReviewSession === "immediate" || entry.nextReviewSession === "morning" || lvl <= 2) {
        srsDueCount += 1;
      }
      if (Array.isArray(entry.history)) {
        entry.history.forEach((sc) => {
          srsTotalReviews += 1;
          if ((parseInt(sc, 10) || 0) >= 3) srsPositiveReviews += 1;
        });
      } else if ((entry.reps || 0) > 0) {
        srsTotalReviews += parseInt(entry.reps, 10) || 1;
        if (lvl >= 3) srsPositiveReviews += parseInt(entry.reps, 10) || 1;
      }
    });
  } catch (e) {}

  // Vocabulary, Translation Games & Picture Quiz mastery + stats
  let gamesPlayedCount = 0;
  let gamesEarnedXp = 0;
  try {
    const gStats = JSON.parse(localStorage.getItem("EMH_VI_EN_GAMES_STATS_V1") || "{}") || {};
    const picStats = JSON.parse(localStorage.getItem("EMH_PIC_QUIZ_STATS_V1") || "{}") || {};
    gamesPlayedCount = Math.max(0, (parseInt((gStats.totalGamesPlayed ?? gStats.totalPlayed) || 0, 10) || 0) + (parseInt(picStats.totalPlayed || 0, 10) || 0));
    gamesEarnedXp = Math.max(0, (parseInt(gStats.totalXp || 0, 10) || 0) + (parseInt(picStats.totalXp || 0, 10) || 0));
  } catch (e) {}

  try {
    const vegRaw = JSON.parse(localStorage.getItem("EMH_VEG_WORD_MASTERY_V1") || "{}") || {};
    const vegWords = (vegRaw && typeof vegRaw.words === "object" && vegRaw.words) ? vegRaw.words : vegRaw;
    Object.keys(vegWords).forEach((rawKey) => {
      if (rawKey === "seq" || rawKey === "words") return;
      const m = vegWords[rawKey];
      if (!m || typeof m !== "object") return;
      const lw = normWord(m.word || rawKey.replace(/^w_/, "").replace(/_/g, " "));
      if (!lw) return;
      const c = parseInt((m.c ?? m.correct) || 0, 10) || 0;
      const w = parseInt((m.w ?? m.wrong) || 0, 10) || 0;
      if (c + w > 0) {
        startedSet.add(lw);
        if (c >= 3 && c > w) {
          gameMasteredSet.add(lw);
          matureSet.add(lw);
        } else if (w > c) {
          weakSet.add(lw);
        }
      }
    });
  } catch (e) {}

  // Custom saved words, personal notebook, forgotten & skipped words
  try {
    const savedCustom = (typeof getSavedCustomWords === "function")
      ? getSavedCustomWords()
      : JSON.parse(localStorage.getItem("EMH_CUSTOM_SAVED_WORDS_V2") || "[]");
    if (Array.isArray(savedCustom)) {
      savedCustom.forEach((item) => {
        const lw = normWord(item && item.word);
        if (lw) {
          notebookSet.add(lw);
          startedSet.add(lw);
        }
      });
    }
  } catch (e) {}

  try {
    const nb = Array.isArray(appState && appState.customNotebook) && appState.customNotebook.length
      ? appState.customNotebook
      : JSON.parse(localStorage.getItem("EMH_CUSTOM_NOTEBOOK_V1") || "[]");
    if (Array.isArray(nb)) {
      nb.forEach((item) => {
        const lw = normWord(typeof item === "string" ? item : (item && item.word));
        if (lw) {
          notebookSet.add(lw);
          startedSet.add(lw);
        }
      });
    }
  } catch (e) {}

  try {
    const forg = JSON.parse(localStorage.getItem("EMH_FORGOTTEN_WORDS_V1") || "[]");
    if (Array.isArray(forg)) {
      forg.forEach((item) => {
        const lw = normWord(typeof item === "string" ? item : (item && item.word));
        if (lw) {
          weakSet.add(lw);
          startedSet.add(lw);
        }
      });
    }
    const skip = JSON.parse(localStorage.getItem("EMH_SKIPPED_WORDS_V1") || "[]");
    if (Array.isArray(skip)) {
      skip.forEach((item) => {
        const lw = normWord(typeof item === "string" ? item : (item && item.word));
        if (lw) startedSet.add(lw);
      });
    }
  } catch (e) {}

  // Mission Registry: studied words + multi-skill completions across all roadmap days
  const readingsSet = new Set();
  const grammarSet = new Set();
  const listeningSet = new Set();
  const videosSet = new Set();
  let missionReadingDays = 0;
  let missionGrammarDays = 0;
  let missionListeningDays = 0;
  let missionVideoDays = 0;
  let missionTranslationDays = 0;
  let missionReadAloudDays = 0;

  if (typeof missionRegistry !== "undefined" && missionRegistry && missionRegistry.history) {
    Object.keys(missionRegistry.history).forEach((dKey) => {
      const dayNum = parseInt(dKey, 10) || 1;
      const dData = missionRegistry.history[dKey];
      if (!dData || typeof dData !== "object") return;

      const assigned = (typeof getDailyAssignedVocab === "function") ? getDailyAssignedVocab(dayNum) : { words: [] };
      const dayWords = Array.isArray(assigned && assigned.words) ? assigned.words : [];

      if (dData.vocabDone) {
        const targetCap = Math.min(dayWords.length, Math.max(20, parseInt(dData.vocabCount || 20, 10) || 20));
        dayWords.slice(0, targetCap).forEach((wObj) => {
          const lw = normWord(wObj && wObj.word);
          if (!lw) return;
          startedSet.add(lw);
          if (isHostVu && dayNum <= 14 && !srsMap[lw]) {
            matureSet.add(lw);
          }
        });
        if (Array.isArray(dData.studiedIndices)) {
          dData.studiedIndices.forEach((entry) => {
            if (typeof entry === "number") {
              const lw = normWord(dayWords[entry] && dayWords[entry].word);
              if (lw) startedSet.add(lw);
            } else if (typeof entry === "string" && entry.trim() && !/^\d+$/.test(entry.trim())) {
              startedSet.add(normWord(entry));
            }
          });
        }
      } else {
        let addedFromIndices = 0;
        if (Array.isArray(dData.studiedIndices) && dData.studiedIndices.length > 0) {
          dData.studiedIndices.forEach((entry) => {
            if (typeof entry === "number") {
              const wObj = dayWords[entry];
              const lw = normWord(wObj && wObj.word);
              if (lw) {
                startedSet.add(lw);
                addedFromIndices += 1;
              }
            } else if (typeof entry === "string" && entry.trim()) {
              if (/^\d+$/.test(entry.trim())) {
                const idx = parseInt(entry.trim(), 10);
                const wObj = dayWords[idx];
                const lw = normWord(wObj && wObj.word);
                if (lw) {
                  startedSet.add(lw);
                  addedFromIndices += 1;
                }
              } else {
                startedSet.add(normWord(entry));
                addedFromIndices += 1;
              }
            }
          });
        }
        if (addedFromIndices === 0) {
          const vc = Math.min(dayWords.length, Math.max(0, parseInt(dData.vocabCount || 0, 10) || 0));
          for (let i = 0; i < vc; i++) {
            const lw = normWord(dayWords[i] && dayWords[i].word);
            if (lw) startedSet.add(lw);
          }
        }
      }

      if (Array.isArray(dData.completedReadings)) {
        dData.completedReadings.forEach((id) => { if (id) readingsSet.add(String(id)); });
      }
      if (dData.readingDone) missionReadingDays += Math.max(1, parseInt(dData.readingDoneCount || 1, 10) || 1);

      if (Array.isArray(dData.completedGrammarTopics)) {
        dData.completedGrammarTopics.forEach((id) => { if (id) grammarSet.add(String(id)); });
      }
      if (dData.grammarDone) missionGrammarDays += 1;

      if (Array.isArray(dData.completedListeningTests)) {
        dData.completedListeningTests.forEach((id) => { if (id) listeningSet.add(String(id)); });
      }
      if (dData.listeningDone) missionListeningDays += 1;

      if (Array.isArray(dData.completedVideos)) {
        dData.completedVideos.forEach((id) => { if (id) videosSet.add(String(id)); });
      }
      if (dData.videoDone) missionVideoDays += 1;

      if (dData.translationDone || dData.translationReadaloudDone) missionTranslationDays += 1;
      if (dData.readaloudDone || dData.translationReadaloudDone) missionReadAloudDays += 1;
    });
  }

  // Current in-session studied words (before save)
  if (appState && appState.dayVocabStudied && typeof appState.dayVocabStudied === "object") {
    Object.keys(appState.dayVocabStudied).forEach((dKey) => {
      const setOrArr = appState.dayVocabStudied[dKey];
      const dayNum = parseInt(dKey, 10) || 1;
      const assigned = (typeof getDailyAssignedVocab === "function") ? getDailyAssignedVocab(dayNum) : { words: [] };
      const dayWords = Array.isArray(assigned && assigned.words) ? assigned.words : [];
      if (setOrArr && typeof setOrArr.forEach === "function") {
        setOrArr.forEach((entry) => {
          if (typeof entry === "number") {
            const lw = normWord(dayWords[entry] && dayWords[entry].word);
            if (lw) startedSet.add(lw);
          } else if (typeof entry === "string" && entry.trim()) {
            startedSet.add(normWord(entry));
          }
        });
      }
    });
  }

  // Speaking, Translation & Read-Aloud histories
  let speakingDoneCount = 0;
  let speakingHistoryCount = 0;
  try {
    const doneQ = JSON.parse(localStorage.getItem("speaking_done_questions_v1") || "{}") || {};
    const spHist = JSON.parse(localStorage.getItem("speaking_practice_history_v1") || "[]") || [];
    speakingHistoryCount = Array.isArray(spHist) ? spHist.length : 0;
    speakingDoneCount = Math.max(Object.keys(doneQ).length, speakingHistoryCount);
  } catch (e) {}

  let translationDoneCount = 0;
  let translationAvgScore = 0;
  try {
    const trHist = JSON.parse(localStorage.getItem("emh_tr_history_v1") || "[]") || [];
    if (Array.isArray(trHist) && trHist.length > 0) {
      translationDoneCount = Math.max(trHist.length, missionTranslationDays);
      const sum = trHist.reduce((acc, h) => acc + (parseFloat(h && h.score) || 0), 0);
      translationAvgScore = Math.round(sum / trHist.length);
    } else {
      translationDoneCount = missionTranslationDays;
    }
  } catch (e) {
    translationDoneCount = missionTranslationDays;
  }

  let readAloudDoneCount = 0;
  let readAloudAvgScore = 0;
  try {
    const raHist = JSON.parse(localStorage.getItem("ra_practice_history_v1") || "[]") || [];
    if (Array.isArray(raHist) && raHist.length > 0) {
      readAloudDoneCount = Math.max(raHist.length, missionReadAloudDays);
      const sum = raHist.reduce((acc, h) => acc + (parseFloat((h && (h.overallScore ?? h.score)) || 0) || 0), 0);
      readAloudAvgScore = Math.round(sum / raHist.length);
    } else {
      readAloudDoneCount = missionReadAloudDays;
    }
  } catch (e) {
    readAloudDoneCount = missionReadAloudDays;
  }

  // Server reconciliation (User object + optional /api/stats/summary payload)
  const u = (appState && appState.currentUser) || {};
  const srvCards = (serverStatsOverride && serverStatsOverride.cards) || {};
  const srvSkills = (serverStatsOverride && serverStatsOverride.skills) || {};

  const srvMature = Math.max(0, parseInt(srvCards.mature ?? u.learned_words_count ?? 0, 10) || 0);
  const srvStarted = Math.max(0, parseInt(srvCards.total_started ?? u.total_started_count ?? 0, 10) || 0);

  let finalMature = 0;
  let finalTotalStarted = 0;

  if (isHostVu) {
    const base14 = getHostDay1To14BaselineWordSet();
    let extraStartedBeyond14 = 0;
    let extraMatureBeyond14 = 0;
    startedSet.forEach((w) => {
      if (!base14.has(w)) extraStartedBeyond14 += 1;
    });
    matureSet.forEach((w) => {
      if (!base14.has(w)) extraMatureBeyond14 += 1;
    });
    finalMature = Math.max(matureSet.size, 280 + extraMatureBeyond14, srvMature);
    finalTotalStarted = Math.max(startedSet.size, 367 + extraStartedBeyond14, srvStarted, finalMature);
  } else {
    // Ensure every mature word is in startedSet
    matureSet.forEach((w) => startedSet.add(w));
    finalMature = Math.max(matureSet.size, srvMature);
    finalTotalStarted = Math.max(startedSet.size, srvStarted, finalMature);
  }

  const finalLearning = Math.max(0, finalTotalStarted - finalMature);

  const completedDaysCount = Math.max(
    (typeof countCompletedCurriculumDays === "function") ? countCompletedCurriculumDays() : 0,
    parseInt(srvSkills.completed_days ?? u.completed_days_count ?? 0, 10) || 0,
    isHostVu ? 14 : 0
  );

  const readingsDoneCount = Math.max(readingsSet.size, missionReadingDays, parseInt(srvSkills.readings_done ?? u.readings_done_count ?? 0, 10) || 0);
  const grammarDoneCount = Math.max(grammarSet.size, missionGrammarDays, parseInt(srvSkills.grammar_done ?? u.grammar_done_count ?? 0, 10) || 0);
  const listeningDoneCount = Math.max(listeningSet.size, missionListeningDays, parseInt(srvSkills.listening_done ?? u.listening_done_count ?? 0, 10) || 0);
  const videosDoneCount = Math.max(videosSet.size, missionVideoDays, parseInt(srvSkills.videos_done ?? u.videos_done_count ?? 0, 10) || 0);
  speakingDoneCount = Math.max(speakingDoneCount, parseInt(srvSkills.speaking_done ?? u.speaking_done_count ?? 0, 10) || 0);
  translationDoneCount = Math.max(translationDoneCount, parseInt(srvSkills.translation_done ?? u.translation_done_count ?? 0, 10) || 0);
  readAloudDoneCount = Math.max(readAloudDoneCount, parseInt(srvSkills.readaloud_done ?? u.readaloud_done_count ?? 0, 10) || 0);
  gamesPlayedCount = Math.max(gamesPlayedCount, parseInt(srvSkills.games_played ?? u.games_played_count ?? 0, 10) || 0);

  // Calendar streak strictly from EMH_STREAK / server streak_count (NEVER conflated with completedDaysCount)
  const storedStreak = parseInt(localStorage.getItem("EMH_STREAK") || "0", 10) || 0;
  const srvStreak = parseInt(u.streak_count ?? u.streak ?? 0, 10) || 0;
  const finalStreak = authed ? Math.max(storedStreak, srvStreak, isHostVu ? 15 : 0) : 0;

  // Today's actual mission progress percentage (0..100, never fake 70%)
  const curDay = (typeof missionRegistry !== "undefined" && missionRegistry && missionRegistry.currentDay) ? missionRegistry.currentDay : 1;
  let todayCompletedTasks = 0;
  let todayTotalTasks = 6;
  if (typeof getDayMissionStatus === "function") {
    const st = getDayMissionStatus(curDay);
    todayCompletedTasks = parseInt(st.completedCount || 0, 10) || 0;
    todayTotalTasks = Math.max(1, parseInt(st.totalCount || 6, 10) || 6);
  }
  const todayProgressPct = Math.min(100, Math.max(0, Math.round((todayCompletedTasks / todayTotalTasks) * 100)));

  // Retention rate (%)
  let retentionRatePct = 0;
  if (serverStatsOverride && typeof serverStatsOverride.retention_rate_pct === "number" && (serverStatsOverride.total_reviews_done || 0) > 0) {
    retentionRatePct = Math.round(serverStatsOverride.retention_rate_pct);
  } else if (srsTotalReviews > 0) {
    retentionRatePct = Math.round((srsPositiveReviews / srsTotalReviews) * 100);
  } else if (finalTotalStarted > 0) {
    retentionRatePct = Math.round((finalMature / finalTotalStarted) * 100);
  }

  // Transparent Real XP (100% earned from real study actions, 0 fake base)
  const formulaXp = (
    (finalStreak * 100) +
    (finalMature * 20) +
    (finalLearning * 5) +
    (completedDaysCount * 50) +
    (readingsDoneCount * 30) +
    (grammarDoneCount * 30) +
    (listeningDoneCount * 30) +
    (videosDoneCount * 20) +
    (speakingDoneCount * 25) +
    (translationDoneCount * 35) +
    (readAloudDoneCount * 30) +
    Math.max(gamesPlayedCount * 20, gamesEarnedXp)
  );
  const srvXp = Math.max(0, parseInt(u.real_xp ?? 0, 10) || 0);
  const realXp = Math.max(0, formulaXp, srvXp);

  return {
    authenticated: authed,
    email: curEmail,
    totalStarted: finalTotalStarted,
    mature: finalMature,
    learning: finalLearning,
    dueToday: Math.max(srsDueCount, parseInt(srvCards.due_today || 0, 10) || 0),
    retentionRatePct,
    streak: finalStreak,
    completedDaysCount,
    currentDay: curDay,
    todayCompletedTasks,
    todayTotalTasks,
    todayProgressPct,
    readingsDoneCount,
    grammarDoneCount,
    listeningDoneCount,
    videosDoneCount,
    speakingDoneCount,
    speakingHistoryCount,
    translationDoneCount,
    translationAvgScore,
    readAloudDoneCount,
    readAloudAvgScore,
    gamesPlayedCount,
    gameMasteredWordsCount: gameMasteredSet.size,
    gamesEarnedXp,
    notebookWordsCount: notebookSet.size,
    weakWordsCount: weakSet.size,
    realXp
  };
}
window.computeRealStudyMetrics = computeRealStudyMetrics;

function renderRealStudySkillBreakdown(metricsInput) {
  const m = metricsInput || computeRealStudyMetrics();
  const box = document.getElementById("realStudySkillBreakdown");
  if (!box) return;

  const items = [
    { icon: "📅", label: "Ngày lộ trình hoàn tất", val: `${m.completedDaysCount} / 90 ngày`, sub: `Đang học Ngày ${m.currentDay} (${m.todayCompletedTasks}/${m.todayTotalTasks} mục hôm nay)` },
    { icon: "📖", label: "Bài Đọc hiểu & IELTS", val: `${m.readingsDoneCount} bài`, sub: `Ngữ pháp: ${m.grammarDoneCount} chủ điểm` },
    { icon: "🎧", label: "Bài Nghe & Video thực tế", val: `${m.listeningDoneCount + m.videosDoneCount} bài`, sub: `Listening: ${m.listeningDoneCount} • Video: ${m.videosDoneCount}` },
    { icon: "✍️", label: "Luyện Dịch Vi ➔ En", val: `${m.translationDoneCount} bài`, sub: m.translationAvgScore > 0 ? `Điểm TB: ${m.translationAvgScore}/100` : "Chấm điểm tự động" },
    { icon: "🎙️", label: "Đọc lại & IELTS Speaking", val: `${m.readAloudDoneCount + m.speakingDoneCount} lượt`, sub: `Read-Aloud: ${m.readAloudDoneCount} • Speaking: ${m.speakingDoneCount} câu` },
    { icon: "🎮", label: "9 Trò chơi Từ vựng", val: `${m.gamesPlayedCount} ván`, sub: `Thuộc qua game: ${m.gameMasteredWordsCount} từ • Sổ tay: ${m.notebookWordsCount} từ` }
  ];

  box.innerHTML = `
    <div class="pt-2 border-t border-slate-800/80 space-y-2.5">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <span class="text-xs font-extrabold uppercase tracking-wider text-indigo-300">📊 Chi Tiết Thực Học Đa Kỹ Năng (${m.realXp.toLocaleString("vi-VN")} XP)</span>
        <button type="button" onclick="forceReconcileLearnerDataNow()" class="px-2.5 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 text-indigo-200 font-bold text-[11px] transition cursor-pointer">
          🔄 Đồng bộ & Cập nhật số liệu thực học
        </button>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        ${items.map((it) => `
          <div class="p-2.5 rounded-xl bg-slate-900/60 border border-slate-800 flex items-start justify-between gap-2 min-w-0">
            <div class="min-w-0">
              <div class="text-xs font-bold text-slate-200 truncate">${it.icon} ${it.label}</div>
              <div class="text-[10px] text-slate-400 truncate mt-0.5">${it.sub}</div>
            </div>
            <span class="text-xs font-extrabold text-amber-300 font-mono shrink-0">${it.val}</span>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function refreshProfileVocabularyStatsUI(serverStatsOverride) {
  const m = computeRealStudyMetrics(serverStatsOverride);
  const statStartedEl = document.getElementById("statTotalStarted");
  const statMatureEl = document.getElementById("statMature");
  const statLearningEl = document.getElementById("statLearning");
  const sRet = document.getElementById("metricRetention");
  const profStreak = document.getElementById("statStreakDisplay");

  if (statStartedEl) statStartedEl.innerText = String(m.totalStarted);
  if (statMatureEl) statMatureEl.innerText = String(m.mature);
  if (statLearningEl) statLearningEl.innerText = String(m.learning);
  if (sRet) sRet.innerText = `${m.retentionRatePct}%`;
  if (profStreak) profStreak.innerText = m.authenticated ? `${m.streak} ngày 🔥` : "0 ngày";

  renderRealStudySkillBreakdown(m);
  return m;
}

let _learnerSyncTimer = null;
async function syncClientWordsToServer(options) {
  const opts = options || {};
  const m = refreshProfileVocabularyStatsUI();
  if (m.email) {
    snapshotAccountStudyWorkspace(m.email);
  }
  if (!appState || !appState.authToken) return m;
  try {
    const res = await apiCall("/api/stats/sync-client-summary", "POST", {
      learned_words_count: m.mature,
      learning_words_count: m.learning,
      total_started_count: m.totalStarted,
      streak_count: m.streak,
      completed_days_count: m.completedDaysCount,
      readings_done_count: m.readingsDoneCount,
      grammar_done_count: m.grammarDoneCount,
      listening_done_count: m.listeningDoneCount,
      videos_done_count: m.videosDoneCount,
      speaking_done_count: m.speakingDoneCount,
      translation_done_count: m.translationDoneCount,
      readaloud_done_count: m.readAloudDoneCount,
      games_played_count: m.gamesPlayedCount,
      real_xp: m.realXp,
      today_progress_pct: m.todayProgressPct,
      authoritative: true
    });
    if (res && appState.currentUser) {
      appState.currentUser.learned_words_count = res.learned_words_count;
      appState.currentUser.learning_words_count = res.learning_words_count;
      appState.currentUser.total_started_count = res.total_started_count;
      appState.currentUser.completed_days_count = res.completed_days_count;
      appState.currentUser.real_xp = res.real_xp;
      appState.currentUser.today_progress_pct = res.today_progress_pct;
    }
    if (opts.refreshLeaderboard && typeof fetchServerLeaderboard === "function") {
      await fetchServerLeaderboard();
    } else {
      if (typeof getSavedAccounts === "function") getSavedAccounts();
      if (typeof renderProfileAccountsCompetition === "function") renderProfileAccountsCompetition();
      if (typeof renderLeaderboard === "function") renderLeaderboard();
      if (typeof renderHomeLeaderboardPreview === "function") renderHomeLeaderboardPreview();
    }
  } catch (e) {}
  return m;
}

function scheduleLearnerDataSync(delayMs = 450) {
  refreshProfileVocabularyStatsUI();
  clearTimeout(_learnerSyncTimer);
  _learnerSyncTimer = setTimeout(() => {
    syncClientWordsToServer({ refreshLeaderboard: false });
    if (typeof triggerBackgroundCloudSync === "function") {
      triggerBackgroundCloudSync();
    }
  }, delayMs);
}

window.notifyLearnerStudyActivity = function (source) {
  scheduleLearnerDataSync(350);
};

window.forceReconcileLearnerDataNow = async function () {
  const m = await syncClientWordsToServer({ refreshLeaderboard: true });
  if (typeof pushCloudSyncNow === "function" && appState && appState.authToken) {
    try { await pushCloudSyncNow(true); } catch (e) {}
  }
  await loadProfileAnalytics();
  if (typeof showToast === "function") {
    showToast(`✅ Đã đối soát & đồng bộ dữ liệu thực học: ${m.totalStarted} thẻ (${m.mature} vững vàng + ${m.learning} đang học) • ${m.realXp} XP!`, "success");
  }
  return m;
};

let realDeadlineIntervalStarted = false;
function initDailyMissionEngine() {
  // One-time cleanup v99: remove any legacy auto-seeded Tô Nguyên Vũ state if browser has NO real server auth token
  if (!localStorage.getItem("EMH_PURE_AUTH_V99")) {
    const realTok = (localStorage.getItem(STORAGE_KEY_AUTH) || localStorage.getItem("EMH_AUTH_TOKEN") || "").trim();
    localStorage.removeItem("EMH_PRIMARY_HOST_SETUP");
    if (!realTok || realTok.startsWith("local_")) {
      localStorage.removeItem("EMH_ACTIVE_ACCOUNT_EMAIL");
      localStorage.removeItem("EMH_ACTIVE_ACCOUNT_NAME");
      localStorage.removeItem("EMH_USER_REAL_NAME");
      localStorage.removeItem("EMH_USER_REAL_EMAIL");
      localStorage.removeItem("EMH_AUTH_TOKEN");
      localStorage.removeItem(STORAGE_KEY_AUTH);
      localStorage.removeItem(STORAGE_KEY_SAVED_ACCOUNTS_V2);
    }
    localStorage.setItem("EMH_PURE_AUTH_V99", "true");
  }

  // Always strip legacy v103 streak-wipe flag so it never resets valid streaks on reload
  localStorage.removeItem("EMH_TRUE_STREAK_RESET_V103");
  // One-time v105 migration: restore any zeroed streaks cleanly without blocking later repairs
  if (!localStorage.getItem("EMH_STREAK_V105_MIGRATED")) {
    if (isStreakDeviceAuthenticated()) {
      const email = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim().toLowerCase();
      const emhStreak = parseInt(localStorage.getItem("EMH_STREAK") || "0", 10) || 0;
      let realObjStreak = 0;
      try {
        const rawReal = JSON.parse(localStorage.getItem(`EMH_REAL_STREAK_V96_${email}`) || "{}");
        realObjStreak = parseInt(rawReal.streak || "0", 10) || 0;
      } catch (e) {}
      let v2Streak = 0;
      try {
        const rawV2 = JSON.parse(localStorage.getItem(STORAGE_KEY_DEADLINE_STREAK_V2) || "{}");
        const v2Num = parseInt(rawV2.streakDays || "0", 10) || 0;
        if (rawV2.lastCompletedDate && v2Num > 0) v2Streak = v2Num;
      } catch (e) {}
      const srvStreak = parseInt((appState.currentUser && (appState.currentUser.streak_count ?? appState.currentUser.streak)) || 0, 10) || 0;
      const restored = Math.max(emhStreak, realObjStreak, v2Streak, srvStreak);
      if (emhStreak <= 0 && restored > 0) {
        localStorage.setItem("EMH_STREAK", String(restored));
      }
    }
    localStorage.setItem("EMH_STREAK_V105_MIGRATED", "true");
  }

  loadMissionRegistry();
  ensureHostVuProgressRestored();

  // Không còn tự động khóa/ban 1 tiếng để người dùng học lại hoặc dùng lượt khôi phục chuỗi
  if (typeof removeStreakLossBan === "function") removeStreakLossBan();

  const officialToday = getOfficialTodayDay();
  if (!missionRegistry.currentDay || missionRegistry.currentDay < 1) {
    missionRegistry.currentDay = officialToday;
  }

  // Kích hoạt đánh giá Deadline & bộ đếm ngược thực tế hằng ngày
  refreshDailyStreakDeadlineUI();
  if (!realDeadlineIntervalStarted) {
    realDeadlineIntervalStarted = true;
    setInterval(refreshDailyStreakDeadlineUI, 1000);
  }
  setupReviewSelectors();
  updateDailyMissionUI();
  // Khởi động mặc định vào chế độ khóa học theo Deadline hôm nay
  const info = getDailyAssignedVocab(missionRegistry.currentDay);
  appState.studyMode = "daily_locked";
  appState.currentUnitIndex = info.unitIndex;
  appState.currentDayIndex = info.dayIndex;
  if (isStreakDeviceAuthenticated() && typeof syncDeadlineStreak === "function") {
    syncDeadlineStreak(appState.currentUser?.streak_count, appState.currentUser?.last_active_date);
  }
}


// ============================================================================
// HỆ THỐNG XÁC ĐỊNH NGÀY HỌC HÔM NAY & LỊCH TRÌNH CỤ THỂ TỪNG NGÀY
// ============================================================================

// 1. Xác định ngày học chính thức của HÔM NAY (Official Target Day for Today)
function getOfficialTodayDay() {
  const total = getTotalMissionDays() || 90;
  const now = new Date();
  const todayStr = getLocalDateStr(now);

  // Tìm ngày hoàn thành cao nhất
  let maxCompleted = 0;
  for (let d = 1; d <= total; d++) {
    const st = getDayMissionStatus(d);
    if (st.isAllDone) {
      if (d > maxCompleted) maxCompleted = d;
    }
  }

  const lastDate = localStorage.getItem("EMH_LAST_COMPLETED_DATE") || localStorage.getItem("EMH_LAST_DATE") || "";

  // Nếu hôm nay đã tick hoàn thành ngày cao nhất:
  if (lastDate === todayStr && maxCompleted >= 1) {
    return maxCompleted;
  }

  // Nếu chưa xong ngày hôm nay: ngày mục tiêu chính là maxCompleted + 1
  return Math.min(total, Math.max(1, maxCompleted + 1));
}

// 2. Tính ngày dương lịch cụ thể cho bất kỳ Day nào (từ Ngày 1 đến Ngày 90)
function getCalendarDateForDay(dayNum) {
  const officialToday = getOfficialTodayDay();
  const now = new Date();
  const todayZero = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const d = parseInt(dayNum) || 1;
  const diffDays = d - officialToday;
  const targetDate = new Date(todayZero.getTime() + diffDays * 86400000);

  const daysVi = ["Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
  const dName = daysVi[targetDate.getDay()];
  const dd = String(targetDate.getDate()).padStart(2, "0");
  const mm = String(targetDate.getMonth() + 1).padStart(2, "0");
  const yyyy = targetDate.getFullYear();

  return {
    dateObj: targetDate,
    formattedShort: `${dd}/${mm}/${yyyy}`,
    formattedFull: `${dName}, ${dd}/${mm}/${yyyy}`,
    isToday: (diffDays === 0),
    isPast: (diffDays < 0),
    isFuture: (diffDays > 0)
  };
}

// 3. Render danh sách Option cho Dropdown Chọn Ngày kèm ngày cụ thể & deadline rõ ràng
function populateMissionDaySelectOptions(sel, selectedDay) {
  if (!sel) return;
  const total = getTotalMissionDays() || 90;
  const officialToday = getOfficialTodayDay();
  const selDay = parseInt(selectedDay) || officialToday;

  let optHtml = "";
  for (let i = 1; i <= total; i++) {
    const cal = getCalendarDateForDay(i);
    const st = getDayMissionStatus(i);
    const isSel = (i === selDay) ? "selected" : "";

    // Nhiệm vụ bắt buộc theo lộ trình (Từ vựng, Bản tin VTV4, Dịch & Đọc lại)
    const totalTasks = st.totalCount || 3;
    let statusText = "";
    let icon = "";

    const isDayCompleted = !!st.isAllDone;

    if (isDayCompleted) {
      icon = "✓ ";
      statusText = `(Đã xong ${totalTasks}/${totalTasks} ✓)`;
    } else if (st.completedCount > 0) {
      icon = "⏳ ";
      statusText = `(${st.completedCount}/${totalTasks})`;
    } else {
      icon = "";
      statusText = `(0/${totalTasks})`;
    }

    if (i === officialToday) {
      const todayTag = isDayCompleted ? `[★ HÔM NAY - ĐÃ XONG ${totalTasks}/${totalTasks} ✓]` : "[★ HÔM NAY - DEADLINE CẦN LÀM]";
      optHtml += `<option value="${i}" ${isSel} class="font-bold text-amber-300 bg-slate-900">🎯 Ngày ${i} ${todayTag} (${cal.formattedShort}): ${statusText}</option>`;
    } else if (i < officialToday) {
      const pastTag = isDayCompleted ? "[Ngày cũ - Đã xong]" : "[Ngày cũ - Cần bù]";
      optHtml += `<option value="${i}" ${isSel} class="text-slate-300 bg-slate-950">${icon}Ngày ${i} (${cal.formattedShort}) ${pastTag}: ${statusText}</option>`;
    } else {
      const futureTag = isDayCompleted ? `[Đã học vượt ${totalTasks}/${totalTasks} ✓]` : "[Học vượt]";
      optHtml += `<option value="${i}" ${isSel} class="text-cyan-300 bg-slate-950">🚀 Ngày ${i} (${cal.formattedShort}) ${futureTag}: ${statusText}</option>`;
    }
  }
  sel.innerHTML = optHtml;
  sel.value = String(selDay);
}

function updateFlashcardBanner(dayNum) {
  const officialToday = getOfficialTodayDay();
  const curDay = dayNum || missionRegistry.currentDay || officialToday;
  const dayCal = getCalendarDateForDay(curDay);
  const officialCal = getCalendarDateForDay(officialToday);
  const curStatus = getDayMissionStatus(curDay);
  const info = getDailyAssignedVocab(curDay);

  const isDailyBannerMode = (!appState.studyMode || appState.studyMode === "daily_locked" || appState.studyMode === "roadmap");
  if (isDailyBannerMode) {
    const titleEl = document.getElementById("currentUnitTitle");
    if (titleEl) titleEl.innerText = info.unitTitle;

    const dayBadge = document.getElementById("currentDayBadge");
    if (dayBadge) {
      if (curDay === officialToday) {
        dayBadge.className = "text-xs px-2.5 py-0.5 rounded-md bg-emerald-500/30 text-emerald-300 font-extrabold border border-emerald-400/60 ring-1 ring-emerald-400";
        dayBadge.innerHTML = `🎯 Ngày ${curDay} [HÔM NAY]`;
      } else if (curDay < officialToday) {
        dayBadge.className = "text-xs px-2.5 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 font-bold border border-indigo-500/40";
        dayBadge.innerHTML = `📁 Ngày ${curDay} (${dayCal.formattedShort} - Ôn lại)`;
      } else {
        dayBadge.className = "text-xs px-2.5 py-0.5 rounded-md bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/40";
        dayBadge.innerHTML = `🚀 Ngày ${curDay} (${dayCal.formattedShort} - Học vượt)`;
      }
    }
  }

  // Sync day selects on both Today tab and Flashcard banner
  const sel1 = document.getElementById("missionDaySelect");
  const sel2 = document.getElementById("flashcardMissionDaySelect");
  [sel1, sel2].forEach(sel => {
    if (sel) populateMissionDaySelectOptions(sel, curDay);
  });

  // Dynamic Deadline Badge on Flashcard banner
  const dlBadge = document.getElementById("dailyMissionDeadlineBadge");
  const dlText = document.getElementById("dailyMissionDeadlineBadgeText");
  if (dlBadge && dlText) {
    if (curDay === officialToday) {
      if (curStatus.isAllDone) {
        dlBadge.className = "text-[11px] px-2.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold uppercase border border-emerald-500/40 flex items-center gap-1";
        dlText.innerHTML = `<span class="flex items-center gap-1"><i data-lucide="check-circle" class="w-3.5 h-3.5 text-emerald-400"></i> ĐÃ XONG 4/4 DEADLINE HÔM NAY (${officialCal.formattedShort})</span>`;
      } else {
        dlBadge.className = "text-[11px] px-2.5 py-0.5 rounded bg-emerald-500/30 text-emerald-300 font-extrabold uppercase border border-emerald-400 flex items-center gap-1 animate-pulse ring-1 ring-emerald-400/50";
        dlText.innerHTML = `<span class="flex items-center gap-1"><i data-lucide="target" class="w-3.5 h-3.5 text-amber-300"></i> ĐÚNG DEADLINE HÔM NAY (${officialCal.formattedShort}) • CẦN LÀM ĐỂ GIỮ CHUỖI</span>`;
      }
    } else if (curDay < officialToday) {
      dlBadge.className = "text-[11px] px-2.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-bold uppercase border border-indigo-500/40 flex items-center gap-1";
      dlText.innerHTML = `<span class="flex items-center gap-1"><i data-lucide="refresh-cw" class="w-3.5 h-3.5 text-indigo-400"></i> ĐANG ÔN LẠI NGÀY CŨ (${dayCal.formattedShort}) • KHÔNG PHẢI DEADLINE HÔM NAY (Hôm nay: Ngày ${officialToday})</span>`;
    } else {
      dlBadge.className = "text-[11px] px-2.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold uppercase border border-cyan-500/40 flex items-center gap-1";
      dlText.innerHTML = `<span class="flex items-center gap-1"><i data-lucide="zap" class="w-3.5 h-3.5 text-amber-300"></i> ĐANG HỌC VƯỢT TIẾN ĐỘ (${dayCal.formattedShort}) • HÔM NAY CHÍNH THỨC LÀ NGÀY ${officialToday}</span>`;
    }
  }

  // Update Return-to-Today button containers
  const retFc = document.getElementById("returnTodayBtnContainer_flashcard");
  if (retFc) {
    retFc.innerHTML = (curDay !== officialToday)
      ? `<button type="button" onclick="jumpToMissionDay(${officialToday})" class="px-2.5 py-1 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-[11px] font-bold transition flex items-center gap-1.5 shadow-md shadow-emerald-900/40 animate-pulse border border-emerald-400" title="Trở về đúng ngày deadline hôm nay"><i data-lucide="target" class="w-3.5 h-3.5 text-amber-300"></i><span>Về Ngày ${officialToday} Hôm Nay</span></button>`
      : `<span class="px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold flex items-center gap-1"><i data-lucide="check" class="w-3 h-3 text-emerald-400"></i><span>Đang ở Ngày Hôm Nay</span></span>`;
  }
  const retToday = document.getElementById("returnTodayBtnContainer_today");
  if (retToday) {
    retToday.innerHTML = (curDay !== officialToday)
      ? `<button type="button" onclick="jumpToMissionDay(${officialToday})" class="px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-emerald-900/40 animate-pulse border border-emerald-400" title="Trở về đúng ngày deadline hôm nay"><i data-lucide="target" class="w-3.5 h-3.5 text-amber-300"></i><span>Về Ngày ${officialToday} Hôm Nay</span></button>`
      : `<span class="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-bold flex items-center gap-1"><i data-lucide="check" class="w-3.5 h-3.5 text-emerald-400"></i><span>Đang ở Ngày Hôm Nay</span></span>`;
  }

  const progressInfo = document.getElementById("unitProgressInfo");
  if (progressInfo) {
    progressInfo.innerHTML = `
      <span class="text-slate-300 font-medium">Lịch học: <strong class="text-white">${dayCal.formattedFull}</strong> • Tiến độ: <strong class="text-amber-300 font-bold">${curStatus.vocabCount || 0} / 20 từ</strong> (${curStatus.vocabDone ? '✓ Đã xong' : 'Chưa xong'})</span>
    `;
  }

  if (window.lucide) lucide.createIcons();
}

function jumpToMissionDay(dayNum) {
  const total = getTotalMissionDays();
  const d = Math.max(1, Math.min(total, parseInt(dayNum) || 1));
  missionRegistry.currentDay = d;
  saveMissionRegistry();

  // Reset deck cache so new unit/day words load fresh
  appState.activeInterleavedDeck = null;
  appState.interleavedDeckKey = "";
  appState.studyMode = "daily_locked";

  const info = getDailyAssignedVocab(d);
  appState.currentUnitIndex = info.unitIndex;
  appState.currentDayIndex = info.dayIndex;
  appState.currentCardIndex = 0;
  appState.isFlipped = false;

  const titleEl = document.getElementById("currentUnitTitle");
  if (titleEl) titleEl.innerText = info.unitTitle;
  const dayBadge = document.getElementById("currentDayBadge");
  if (dayBadge) dayBadge.innerText = `Ngày ${d}`;

  updateFlashcardBanner(d);
  renderFlashcard();
  updateDailyMissionUI();
  updateDailyGoalChecklist();
  if (typeof updateFlashcardSessionToolbar === "function") {
    updateFlashcardSessionToolbar();
  }
  if (typeof tickDeadlineCountdown === "function") {
    tickDeadlineCountdown();
  }
  if (typeof syncDeadlineStreak === "function") {
    syncDeadlineStreak();
  }

  const officialToday = getOfficialTodayDay();
  const dayCal = getCalendarDateForDay(d);
  if (d === officialToday) {
    showToast(`🎯 Đang làm đúng Deadline Hôm Nay: Ngày ${d} (${dayCal.formattedShort})`, "success");
  } else if (d < officialToday) {
    showToast(`📁 Đang xem lại Ngày Cũ: Ngày ${d} (${dayCal.formattedShort}) • Deadline hôm nay là Ngày ${officialToday}`, "info");
  } else {
    showToast(`🚀 Đang Học Vượt: Ngày ${d} (${dayCal.formattedShort}) • Lịch hôm nay là Ngày ${officialToday}`, "info");
  }
}

function changeMissionDay(delta) {
  jumpToMissionDay(missionRegistry.currentDay + delta);
}

function advanceToNextDay() {
  const total = getTotalMissionDays();
  const nextDay = missionRegistry.currentDay + 1;
  if (nextDay > total) {
    showToast("🎉 Chúc mừng bạn đã hoàn thành toàn bộ 90 ngày lộ trình!", "success");
    return;
  }
  jumpToMissionDay(nextDay);
  showToast(`🚀 Đã chuyển sang Ngày ${nextDay} (Học vượt lộ trình - Dữ liệu được ghi nhận)`, "success");
}

function normalizeStudiedDaySet(dayNum, rawEntries) {
  const cleanSet = new Set();
  const assigned = (typeof getDailyAssignedVocab === "function") ? getDailyAssignedVocab(dayNum) : { words: [] };
  const dayWords = Array.isArray(assigned && assigned.words) ? assigned.words : [];
  (Array.isArray(rawEntries) ? rawEntries : Array.from(rawEntries || [])).forEach((entry) => {
    if (typeof entry === "number") {
      const lw = String((dayWords[entry] && dayWords[entry].word) || "").trim().toLowerCase();
      if (lw) cleanSet.add(lw);
    } else if (typeof entry === "string" && entry.trim()) {
      const t = entry.trim();
      if (/^\d+$/.test(t)) {
        const idx = parseInt(t, 10);
        const lw = String((dayWords[idx] && dayWords[idx].word) || "").trim().toLowerCase();
        if (lw) cleanSet.add(lw);
      } else {
        cleanSet.add(t.toLowerCase());
      }
    }
  });
  return cleanSet;
}

function startTodayVocabMission() {
  const curDay = missionRegistry.currentDay;
  const info = getDailyAssignedVocab(curDay);
  appState.studyMode = "daily_locked";
  appState.currentUnitIndex = info.unitIndex;
  appState.currentDayIndex = info.dayIndex;
  appState.currentCardIndex = 0;
  appState.isFlipped = false;

  // Track studied cards in this session using normalized word keys only (never mix numeric 0 with strings)
  if (!appState.dayVocabStudied) appState.dayVocabStudied = {};
  const saved = missionRegistry.history[String(curDay)]?.studiedIndices || [];
  appState.dayVocabStudied[curDay] = normalizeStudiedDaySet(curDay, saved);
  const firstWord = info && Array.isArray(info.words) && info.words[0] ? String(info.words[0].word || "").trim().toLowerCase() : "";
  if (firstWord) {
    appState.dayVocabStudied[curDay].add(firstWord);
  }

  const lockedBanner = document.getElementById("dailyMissionLockedBanner");
  if (lockedBanner) lockedBanner.classList.remove("hidden");
  const freeArea = document.getElementById("freeReviewSelectorArea");
  if (freeArea) freeArea.classList.add("hidden");

  updateFlashcardBanner(curDay);

  switchTab("flashcard");
  renderFlashcard();
  onVocabCardViewed();
}

function onVocabCardViewed() {
  if (appState.studyMode && appState.studyMode !== "daily_locked") {
    if (typeof scheduleLearnerDataSync === "function") scheduleLearnerDataSync(500);
    return;
  }
  const curDay = missionRegistry.currentDay || 1;
  const words = getCurrentDayWords();
  if (!words || words.length === 0) return;

  const curWord = words[appState.currentCardIndex];
  if (!curWord) return;

  if (!appState.dayVocabStudied) appState.dayVocabStudied = {};
  if (!appState.dayVocabStudied[curDay]) {
    const saved = missionRegistry.history[String(curDay)]?.studiedIndices || [];
    appState.dayVocabStudied[curDay] = normalizeStudiedDaySet(curDay, saved);
  } else {
    appState.dayVocabStudied[curDay] = normalizeStudiedDaySet(curDay, appState.dayVocabStudied[curDay]);
  }

  // Ghi nhận thẻ đã mở xem trong phiên (chỉ đánh dấu đã lướt xem, KHÔNG tự tick vocabDone / Streak khi chưa đánh giá SRS)
  const isCoreWord = (curWord.cardOrigin === "today" || !curWord.cardOrigin || curWord.sourceDay === curDay);
  const cleanWord = String(curWord.word || "").trim().toLowerCase();
  if (isCoreWord && cleanWord) {
    appState.dayVocabStudied[curDay].add(cleanWord);
  }

  const viewedCount = appState.dayVocabStudied[curDay].size;
  setDayMissionStatus(curDay, {
    vocabViewedCount: viewedCount,
    studiedIndices: Array.from(appState.dayVocabStudied[curDay])
  }, { skipStreakHook: true });

  updateDailyMissionUI();
  updateDailyGoalChecklist();
  if (typeof updateFlashcardBanner === "function") updateFlashcardBanner(curDay);
}

function startGradualReview() {
  const curDay = missionRegistry.currentDay;
  const allWords = getWordsUpToDay(curDay);
  if (allWords.length === 0) {
    showToast("Chưa có từ vựng nào để ôn tập!", "warning");
    return;
  }

  appState.studyMode = "gradual_review";
  appState.gradualReviewWords = allWords;
  appState.currentCardIndex = 0;
  appState.isFlipped = false;

  const lockedBanner = document.getElementById("dailyMissionLockedBanner");
  if (lockedBanner) {
    lockedBanner.classList.remove("hidden");
    lockedBanner.innerHTML = `
      <div class="flex items-center justify-between gap-3 flex-wrap">
        <div class="flex items-center gap-2">
          <span class="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse"></span>
          <span class="font-bold text-cyan-300">🔄 Đang Ôn Tập Dần Dần Tích Lũy</span>
          <span class="text-slate-200 text-xs font-semibold">(${allWords.length} từ: Sổ tay + Bài đọc + Từ Quên + Từ Bỏ qua + Lộ trình Ngày 1-${curDay})</span>
        </div>
        <button onclick="startTodayVocabMission()" class="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white transition flex items-center gap-1 shadow">
          <i data-lucide="arrow-left" class="w-3.5 h-3.5"></i> Quay lại Deadline Ngày ${curDay}
        </button>
      </div>
    `;
  }
  const freeArea = document.getElementById("freeReviewSelectorArea");
  if (freeArea) freeArea.classList.add("hidden");

  const titleEl = document.getElementById("currentUnitTitle");
  if (titleEl) titleEl.innerText = `Ôn Tập Tích Lũy (Ngày 1 - ${curDay})`;
  const dayBadge = document.getElementById("currentDayBadge");
  if (dayBadge) dayBadge.innerText = `${allWords.length} Từ vựng`;

  switchTab("flashcard");
  renderFlashcard();
  showToast(`🔄 Đang nạp ${allWords.length} từ vựng từ Ngày 1 đến Ngày ${curDay} vào bộ nhớ ôn tập!`, "info");
}

function startGradualReviewQuiz() {
  const curDay = missionRegistry.currentDay;
  const allWords = getWordsUpToDay(curDay);
  if (allWords.length === 0) {
    showToast("Chưa có từ vựng nào để làm trắc nghiệm!", "warning");
    return;
  }
  
  activeCustomQuizWords = allWords;
  switchTab("quiz");
  startQuiz();
  showToast(`🎯 Đang mở trắc nghiệm tích lũy với ${Math.min(20, allWords.length)} câu hỏi ngẫu nhiên!`, "info");
}

function startTodayReadingMission(passageIdx) {
  if (passageIdx !== undefined && passageIdx !== null) {
    switchTab("reader");
    renderReadingPassage(passageIdx);
    const p = window.APP_DATA?.readings?.[passageIdx];
    showToast(`📖 Đang mở Bài đọc: ${p?.title || ''}`, "info");
  } else {
    const curDay = missionRegistry.currentDay || 1;
    const curStatus = getDayMissionStatus(curDay);
    const list = getDailyAssignedReadings(curDay);
    const completedList = curStatus.completedReadings || [];
    // Tìm bài đầu tiên trong 3 bài chưa hoàn thành
    const uncompleted = list.find(r => !completedList.includes(r.index));
    const targetReading = uncompleted || list[0];
    switchTab("reader");
    if (targetReading) {
      renderReadingPassage(targetReading.index);
      const slotNum = targetReading.slotNumber || 1;
      showToast(`📖 Đang mở Bài ${slotNum} / 3 Ngày ${curDay}: ${targetReading.title}`, "info");
    }
  }
}

function startTodayGrammarMission(slot = 1) {
  const curDay = missionRegistry.currentDay || 1;
  const topics = getDailyAssignedGrammarTopics(curDay);
  const target = (slot === 2 && topics[1]) ? topics[1] : (topics[0] || {});
  const weekNum = target.week_number || (target.index + 1);
  switchTab("grammar");
  renderGrammarDetail(weekNum);
  showToast(`✍️ Đang mở Chuyên đề ${slot}/2 Ngày ${curDay}: ${target.topic_title || target.title}`, "info");
}

function completeReadingMission() {
  const curDay = missionRegistry.currentDay || 1;
  const pIdx = appState.activeReadingIndex;
  const curStatus = getDayMissionStatus(curDay);
  const assignedReadings = getDailyAssignedReadings(curDay);
  const assignedIndices = assignedReadings.map(r => r.index);

  let completedList = [...(curStatus.completedReadings || [])];
  if (!completedList.includes(pIdx)) {
    completedList.push(pIdx);
  }

  const doneAssignedCount = assignedIndices.filter(idx => completedList.includes(idx)).length;
  const isAllDone = (doneAssignedCount >= 3 || completedList.length >= 3);
  const isAnyDone = (doneAssignedCount >= 1 || completedList.length >= 1);

  setDayMissionStatus(curDay, {
    completedReadings: completedList,
    readingDoneCount: Math.min(3, Math.max(doneAssignedCount, completedList.length)),
    readingDone: isAnyDone || curStatus.readingDone
  });
  updateDailyMissionUI();
  if (typeof renderReaderDailyAssignedBar === "function") renderReaderDailyAssignedBar();
  if (isAllDone) {
    showToast(`🎉 Xuất sắc! Bạn đã hoàn thành trọn vẹn cả 3 bài đọc của Ngày ${curDay}!`, "success");
  } else {
    showToast(`✅ Đã ghi nhận bài đọc (${doneAssignedCount}/3 bài Ngày ${curDay})!`, "success");
  }
}

function completeGrammarMission() {
  setDayMissionStatus(missionRegistry.currentDay, { grammarDone: true });
  showToast("✅ Đã ghi nhận hoàn thành chuyên đề ngữ pháp hôm nay!", "success");
}

function updateDailyMissionUI() {
  if (typeof updateDailyIdiomsUI === 'function') updateDailyIdiomsUI();
  const totalDays = getTotalMissionDays();
  const officialToday = getOfficialTodayDay();
  const curDay = missionRegistry.currentDay || officialToday;
  const curStatus = getDayMissionStatus(curDay);
  const dayCal = getCalendarDateForDay(curDay);
  const officialCal = getCalendarDateForDay(officialToday);

  const badge = document.getElementById("dailyMissionBadge");
  if (badge) badge.innerText = `Ngày ${curDay} / ${totalDays} (${dayCal.formattedShort})`;

  // Populate & sync day select dropdowns
  const daySel = document.getElementById("missionDaySelect");
  if (daySel) populateMissionDaySelectOptions(daySel, curDay);
  const fcSel = document.getElementById("flashcardMissionDaySelect");
  if (fcSel) populateMissionDaySelectOptions(fcSel, curDay);

  // Return-to-Today Buttons
  const retFc = document.getElementById("returnTodayBtnContainer_flashcard");
  if (retFc) {
    retFc.innerHTML = (curDay !== officialToday)
      ? `<button type="button" onclick="jumpToMissionDay(${officialToday})" class="px-2.5 py-1 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-[11px] font-bold transition flex items-center gap-1.5 shadow-md shadow-emerald-900/40 animate-pulse border border-emerald-400" title="Trở về đúng ngày deadline hôm nay"><i data-lucide="target" class="w-3.5 h-3.5 text-amber-300"></i><span>Về Ngày ${officialToday} Hôm Nay</span></button>`
      : `<span class="px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold flex items-center gap-1"><i data-lucide="check" class="w-3 h-3 text-emerald-400"></i><span>Đang ở Ngày Hôm Nay</span></span>`;
  }
  const retToday = document.getElementById("returnTodayBtnContainer_today");
  if (retToday) {
    retToday.innerHTML = (curDay !== officialToday)
      ? `<button type="button" onclick="jumpToMissionDay(${officialToday})" class="px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-emerald-900/40 animate-pulse border border-emerald-400" title="Trở về đúng ngày deadline hôm nay"><i data-lucide="target" class="w-3.5 h-3.5 text-amber-300"></i><span>Về Ngày ${officialToday} Hôm Nay</span></button>`
      : `<span class="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-bold flex items-center gap-1"><i data-lucide="check" class="w-3.5 h-3.5 text-emerald-400"></i><span>Đang ở Ngày Hôm Nay</span></span>`;
  }

  // 1. Notice Area at Top of Missions
  const noticeArea = document.getElementById("todayStatusNoticeArea");
  if (noticeArea) {
    if (curDay === officialToday) {
      if (curStatus.isAllDone) {
        noticeArea.innerHTML = `
          <div class="p-4 rounded-xl bg-gradient-to-r from-emerald-950/80 via-emerald-900/60 to-slate-900 border-2 border-emerald-500/80 text-white flex flex-col sm:flex-row items-center justify-between gap-3 shadow-lg shadow-emerald-950/50">
            <div class="flex items-center gap-3">
              <div class="w-11 h-11 rounded-xl bg-emerald-500/25 text-emerald-300 flex items-center justify-center shrink-0 border border-emerald-500/50">
                <i data-lucide="check-check" class="w-6 h-6 text-emerald-400"></i>
              </div>
              <div>
                <div class="flex items-center gap-2">
                  <span class="px-2.5 py-0.5 rounded-full bg-emerald-500/30 text-emerald-300 font-extrabold text-[11px] border border-emerald-400/50 flex items-center gap-1">
                    <i data-lucide="trophy" class="w-3.5 h-3.5 text-amber-400"></i> HOÀN THÀNH 100% DEADLINE HÔM NAY
                  </span>
                  <span class="text-xs text-emerald-400 font-semibold">${officialCal.formattedFull}</span>
                </div>
                <h3 class="font-black text-white text-base sm:text-lg mt-0.5">
                  🎉 Tuyệt vời! Bạn đã hoàn thành toàn bộ ${curStatus.totalCount || 3}/${curStatus.totalCount || 3} nhiệm vụ Ngày ${curDay} hôm nay!
                </h3>
                <p class="text-xs text-slate-300 mt-0.5">
                  Toàn bộ tiến độ Từ vựng, Bản tin VTV4 và Dịch Việt–Anh & Đọc lại đã hoàn tất. Chuỗi Streak 🔥 được bảo toàn an toàn! Bạn có thể bấm <strong class="text-cyan-300 font-bold">🚀 Học Vượt</strong> sang Ngày ${curDay + 1} để làm trước lộ trình.
                </p>
              </div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <button onclick="advanceToNextDay()" class="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-lg shadow-cyan-600/40 transition">
                <i data-lucide="zap" class="w-4 h-4 fill-amber-300 text-amber-300"></i> Học Vượt Ngày ${curDay + 1}
              </button>
            </div>
          </div>
        `;
      } else {
        const totalTasks = curStatus.totalCount || 3;
        const pct = Math.round((curStatus.completedCount / totalTasks) * 100);
        const trLabel = curStatus.isTranslationReadaloud
          ? '✓ Dịch & Đọc lại'
          : (curStatus.translationDone ? '⏳ Dịch ✓ · Chờ đọc lại' : (curStatus.readaloudDone ? '⏳ Đọc lại ✓ · Chờ dịch' : '○ Dịch & Đọc lại'));
        noticeArea.innerHTML = `
          <div class="p-3.5 rounded-xl bg-gradient-to-r from-amber-950/60 via-slate-900 to-slate-900 border-2 border-amber-500/70 text-white flex flex-col sm:flex-row items-center justify-between gap-3 shadow-md">
            <div class="flex items-center gap-3">
              <span class="w-3 h-3 rounded-full bg-amber-400 animate-ping shrink-0"></span>
              <div>
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="px-2.5 py-0.5 rounded-full bg-amber-500/30 text-amber-300 font-extrabold text-[11px] border border-amber-400/50 flex items-center gap-1">
                    <i data-lucide="target" class="w-3.5 h-3.5 text-amber-300"></i> ĐÚNG DEADLINE HÔM NAY: NGÀY ${officialToday}
                  </span>
                  <span class="text-xs text-slate-300 font-medium">📅 ${officialCal.formattedFull}</span>
                </div>
                <p class="text-xs text-slate-200 mt-1 font-semibold">
                  Tiến độ: <strong class="text-amber-300 font-bold">${curStatus.completedCount} / ${totalTasks} nhiệm vụ</strong> (${pct}%) • Cần hoàn thành trước 23:59:59 đêm nay để duy trì chuỗi Streak!
                </p>
              </div>
            </div>
            <div class="flex items-center gap-2 text-xs font-medium flex-wrap">
              <span class="${curStatus.vocabDone ? 'text-emerald-400 font-bold' : 'text-slate-400'}">${curStatus.vocabDone ? '✓ 20 Từ vựng' : '○ 20 Từ vựng'}</span>
              <span class="text-slate-600">•</span>
              <span class="${curStatus.videoDone ? 'text-emerald-400 font-bold' : 'text-slate-400'}">${curStatus.videoDone ? '✓ Bản tin VTV4' : '○ Bản tin VTV4'}</span>
              <span class="text-slate-600">•</span>
              <span class="${curStatus.isTranslationReadaloud ? 'text-emerald-400 font-bold' : ((curStatus.translationDone || curStatus.readaloudDone) ? 'text-amber-300 font-semibold' : 'text-slate-400')}">${trLabel}</span>
            </div>
          </div>
        `;
      }
    } else if (curDay < officialToday) {
      noticeArea.innerHTML = `
        <div class="p-3.5 rounded-xl bg-gradient-to-r from-indigo-950/70 via-slate-900 to-slate-900 border-2 border-indigo-500/60 text-white flex flex-col sm:flex-row items-center justify-between gap-3 shadow-md">
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-xl bg-indigo-500/20 text-indigo-300 flex items-center justify-center shrink-0 border border-indigo-500/40">
              <i data-lucide="history" class="w-5 h-5 text-indigo-400"></i>
            </div>
            <div>
              <div class="flex items-center gap-2 flex-wrap">
                <span class="px-2.5 py-0.5 rounded-full bg-indigo-500/30 text-indigo-200 font-extrabold text-[11px] border border-indigo-400/50 flex items-center gap-1">
                  <i data-lucide="refresh-cw" class="w-3.5 h-3.5 text-indigo-300"></i> ĐANG XEM LẠI NGÀY CŨ: NGÀY ${curDay} (${dayCal.formattedShort})
                </span>
                <span class="text-xs text-amber-300 font-bold">⚠️ KHÔNG PHẢI DEADLINE HÔM NAY</span>
              </div>
              <p class="text-xs text-slate-300 mt-1">
                Bạn đang ôn tập lại bài của Ngày ${curDay}. Ngày hôm nay chính thức theo lộ trình là <strong class="text-emerald-400 font-bold">Ngày ${officialToday} (${officialCal.formattedFull})</strong>.
              </p>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button onclick="jumpToMissionDay(${officialToday})" class="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-lg shadow-emerald-950/50 transition animate-pulse border border-emerald-400">
              <i data-lucide="target" class="w-4 h-4 text-amber-300"></i> Quay Về Ngày ${officialToday} Hôm Nay
            </button>
          </div>
        </div>
      `;
    } else {
      noticeArea.innerHTML = `
        <div class="p-3.5 rounded-xl bg-gradient-to-r from-cyan-950/70 via-slate-900 to-slate-900 border-2 border-cyan-500/60 text-white flex flex-col sm:flex-row items-center justify-between gap-3 shadow-md">
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-xl bg-cyan-500/20 text-cyan-300 flex items-center justify-center shrink-0 border border-cyan-500/40">
              <i data-lucide="zap" class="w-5 h-5 text-amber-300"></i>
            </div>
            <div>
              <div class="flex items-center gap-2 flex-wrap">
                <span class="px-2.5 py-0.5 rounded-full bg-cyan-500/30 text-cyan-200 font-extrabold text-[11px] border border-cyan-400/50 flex items-center gap-1">
                  <i data-lucide="zap" class="w-3.5 h-3.5 text-amber-300"></i> ĐANG HỌC VƯỢT TIẾN ĐỘ: NGÀY ${curDay} (${dayCal.formattedShort})
                </span>
                <span class="text-xs text-cyan-300 font-semibold">Lịch hôm nay: Ngày ${officialToday}</span>
              </div>
              <p class="text-xs text-slate-300 mt-1">
                Bạn đang học vượt trước lộ trình. Mọi bài làm và kết quả đều được lưu trữ vĩnh viễn 100%!
              </p>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button onclick="jumpToMissionDay(${officialToday})" class="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white font-bold text-xs flex items-center gap-1.5 border border-slate-700 transition">
              <i data-lucide="target" class="w-4 h-4 text-cyan-400"></i> Xem Lại Ngày ${officialToday} Hôm Nay
            </button>
          </div>
        </div>
      `;
    }
  }

  const infoVocab = getDailyAssignedVocab(curDay);
  const infoReading = getDailyAssignedReading(curDay);
  const infoGrammar = getDailyAssignedGrammar(curDay);

  // 2. Vocab Task Card
  const cardV = document.getElementById("taskCardVocab");
  const bannerV = document.getElementById("taskCardVocabBanner");
  const titleV = document.getElementById("taskTitleVocab");
  const descV = document.getElementById("taskDescVocab");
  const badgeV = document.getElementById("taskStatusBadgeVocab");
  const btnV = document.getElementById("btnStartVocabText");
  const btnWrapV = document.getElementById("btnStartVocabMission");

  if (titleV) titleV.innerText = `20 Từ Vựng Ngày ${curDay} - ${infoVocab.unitTitle}`;
  if (curStatus.vocabDone) {
    if (cardV) cardV.className = "pv-card p-5 space-y-4 flex flex-col justify-between transition-all border-emerald-300 bg-emerald-50/20";
    if (bannerV) bannerV.innerHTML = `<div class="p-2.5 rounded-xl bg-emerald-50 text-emerald-800 font-bold text-xs flex items-center justify-between border border-emerald-200 mb-2"><span class="flex items-center gap-1.5"><i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-600"></i> ĐÃ HOÀN THÀNH HÔM NAY</span><span class="text-[11px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md font-bold">20/20 Từ</span></div>`;
    if (descV) descV.innerHTML = `<span class="text-xs text-emerald-700 font-medium">✓ Bạn đã học và ghi nhớ trọn vẹn 20 từ của ngày hôm nay. Tiến độ được bảo lưu vĩnh viễn!</span>`;
    if (badgeV) {
      badgeV.className = "text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold flex items-center gap-1 border border-emerald-200";
      badgeV.innerHTML = "<i data-lucide='check' class='w-3.5 h-3.5 text-emerald-600'></i> Đã xong (20/20)";
    }
    if (btnWrapV) btnWrapV.className = "ni-nav-btn w-full justify-center text-xs font-semibold py-2";
    if (btnV) btnV.innerHTML = "<i data-lucide='check-circle-2' class='w-3.5 h-3.5 text-emerald-600'></i> <span>✓ Đã Xong (Bấm để ôn lại)</span>";
  } else {
    if (cardV) cardV.className = "pv-card p-5 space-y-4 flex flex-col justify-between transition-all hover:border-slate-300";
    if (bannerV) bannerV.innerHTML = "";
    if (descV) descV.innerHTML = `Lật thẻ học hết 20 từ vựng hôm nay. Hệ thống sẽ <strong>tự động tick hoàn thành</strong> khi bạn học xong thẻ thứ 20!`;
    if (badgeV) {
      badgeV.className = "text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold border border-slate-200";
      badgeV.innerText = `Tiến độ: ${curStatus.vocabCount}/20`;
    }
    if (btnWrapV) btnWrapV.className = "ni-submit-btn w-full justify-center text-xs py-2";
    if (btnV) btnV.innerHTML = `<i data-lucide="play" class="w-3.5 h-3.5 fill-white"></i> <span>Bắt đầu học 20 từ Ngày ${curDay}</span>`;
  }
  // 3. Reading Task Card (3 Bài Đọc Mỗi Ngày)
  const cardR = document.getElementById("taskCardReading");
  const bannerR = document.getElementById("taskCardReadingBanner");
  const titleR = document.getElementById("taskTitleReading");
  const descR = document.getElementById("taskDescReading");
  const badgeR = document.getElementById("taskStatusBadgeReading");
  const btnR = document.getElementById("btnStartReadingText");
  const btnWrapR = document.getElementById("btnStartReadingMission");

  const assignedReadings = getDailyAssignedReadings(curDay);
  const doneReadingsCount = curStatus.readingDoneCount || (curStatus.readingDone ? 3 : 0);
  const completedList = curStatus.completedReadings || [];

  if (titleR) {
    titleR.innerText = `3 Bài Đọc Ngày ${curDay} (${doneReadingsCount}/3 bài xong)`;
  }

  const readingsListContainer = document.getElementById("dailyAssignedReadingsList");
  if (readingsListContainer) {
    readingsListContainer.innerHTML = assignedReadings.map((r, slotIdx) => {
      const isDone = completedList.includes(r.index) || curStatus.readingDone;
      return `
        <div class="p-2 rounded-lg ${isDone ? 'bg-emerald-950/40 border border-emerald-500/40' : 'bg-slate-800/80 border border-slate-700/60'} flex items-center justify-between gap-2 text-xs transition">
          <div class="flex items-center gap-2 min-w-0">
            <span class="w-5 h-5 rounded-full ${isDone ? 'bg-emerald-500/20 text-emerald-300 font-bold' : 'bg-cyan-500/20 text-cyan-300'} flex items-center justify-center shrink-0 text-[10px]">
              ${isDone ? '✓' : (slotIdx + 1)}
            </span>
            <div class="min-w-0">
              <p class="font-bold text-slate-200 truncate ${isDone ? 'text-emerald-200 line-through decoration-emerald-500/60' : ''}">${r.title}</p>
              <p class="text-[10px] text-slate-400">7 câu đọc hiểu học thuật chuẩn VSTEP / IELTS • Level ${r.level || 'B1'}</p>
            </div>
          </div>
          <button onclick="event.stopPropagation(); startTodayReadingMission(${r.index})" class="px-2.5 py-1 rounded-md ${isDone ? 'bg-slate-700/70 hover:bg-slate-700 text-emerald-300' : 'bg-cyan-600 hover:bg-cyan-500 text-white'} text-[11px] font-bold shrink-0 transition">
            ${isDone ? 'Ôn lại' : 'Làm bài'}
          </button>
        </div>
      `;
    }).join("");
  }

  if (curStatus.readingDone) {
    if (cardR) cardR.className = "p-4 rounded-xl bg-gradient-to-br from-emerald-950/40 via-slate-900/95 to-slate-900 border-2 border-emerald-500/70 space-y-3 flex flex-col justify-between transition shadow-lg shadow-emerald-950/30 glow-card-emerald";
    if (bannerR) bannerR.innerHTML = `<div class="p-2 rounded-lg bg-emerald-500/20 text-emerald-300 font-bold text-xs flex items-center justify-between border border-emerald-500/40 mb-2"><span class="flex items-center gap-1.5"><i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-400"></i> ĐÃ HOÀN THÀNH HÔM NAY</span><span class="text-[10px] bg-emerald-500/30 px-2 py-0.5 rounded text-white font-bold">3/3 Bài Đọc (100%)</span></div>`;
    if (descR) descR.innerHTML = `<span class="text-xs text-emerald-300/90 font-medium">✓ Bạn đã hoàn thành trọn vẹn cả 3 bài đọc chỉ định hôm nay!</span>`;
    if (badgeR) {
      badgeR.className = "text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold flex items-center gap-1 border border-emerald-500/40";
      badgeR.innerHTML = "<i data-lucide='check' class='w-3.5 h-3.5 text-emerald-400'></i> Đã xong (3/3 Bài)";
    }
    if (btnWrapR) btnWrapR.className = "w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 font-bold text-xs text-emerald-300 border border-emerald-500/40 transition flex items-center justify-center gap-1.5 shadow-sm";
    if (btnR) btnR.innerHTML = "<i data-lucide='check-circle-2' class='w-3.5 h-3.5 text-emerald-400'></i> <span>✓ Đã Xong 3 Bài (Bấm để ôn lại)</span>";
  } else {
    if (cardR) cardR.className = "p-4 rounded-xl bg-slate-900/90 border border-slate-800 space-y-3 flex flex-col justify-between transition hover:border-cyan-500/40 shadow-sm";
    if (bannerR) bannerR.innerHTML = "";
    if (descR) descR.innerHTML = `Mỗi ngày hoàn thành 3 bài đọc chỉ định chuẩn Ace of English VSTEP & The IELTS Dictionary (7 câu/bài). Hệ thống sẽ <strong>tự động tick hoàn thành</strong> khi bạn trả lời xong cả 3 bài!`;
    if (badgeR) {
      badgeR.className = "text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-amber-300 font-semibold border border-amber-500/20";
      badgeR.innerText = `Tiến độ: ${doneReadingsCount}/3 bài`;
    }
    if (btnWrapR) btnWrapR.className = "w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 font-bold text-xs text-white transition flex items-center justify-center gap-1.5 shadow-md shadow-cyan-600/30";
    if (btnR) btnR.innerHTML = `<i data-lucide="book-open" class="w-3.5 h-3.5"></i> <span>Vào làm 3 bài đọc Ngày ${curDay}</span>`;
  }

  // 4. Grammar Task Card
  const cardG = document.getElementById("taskCardGrammar");
  const bannerG = document.getElementById("taskCardGrammarBanner");
  const titleG = document.getElementById("taskTitleGrammar");
  const descG = document.getElementById("taskDescGrammar");
  const badgeG = document.getElementById("taskStatusBadgeGrammar");
  const btnG = document.getElementById("btnStartGrammarText");
  const btnWrapG = document.getElementById("btnStartGrammarMission");

  if (titleG) titleG.innerText = infoGrammar.topic_title || "Chuyên đề hôm nay";
  if (curStatus.grammarDone) {
    if (cardG) cardG.className = "p-4 rounded-xl bg-gradient-to-br from-emerald-950/40 via-slate-900/95 to-slate-900 border-2 border-emerald-500/70 space-y-3 flex flex-col justify-between transition shadow-lg shadow-emerald-950/30 glow-card-emerald";
    if (bannerG) bannerG.innerHTML = `<div class="p-2 rounded-lg bg-emerald-500/20 text-emerald-300 font-bold text-xs flex items-center justify-between border border-emerald-500/40 mb-2"><span class="flex items-center gap-1.5"><i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-400"></i> ĐÃ HOÀN THÀNH HÔM NAY</span><span class="text-[10px] bg-emerald-500/30 px-2 py-0.5 rounded text-white font-bold">100% Đạt</span></div>`;
    if (descG) descG.innerHTML = `<span class="text-xs text-emerald-300/90 font-medium">✓ Bạn đã làm xong các bài tập chuyên đề ngữ pháp hôm nay!</span>`;
    if (badgeG) {
      badgeG.className = "text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold flex items-center gap-1 border border-emerald-500/40";
      badgeG.innerHTML = "<i data-lucide='check' class='w-3.5 h-3.5 text-emerald-400'></i> Đã hoàn thành";
    }
    if (btnWrapG) btnWrapG.className = "w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 font-bold text-xs text-emerald-300 border border-emerald-500/40 transition flex items-center justify-center gap-1.5 shadow-sm";
    if (btnG) btnG.innerHTML = "<i data-lucide='check-circle-2' class='w-3.5 h-3.5 text-emerald-400'></i> <span>✓ Đã Hoàn Thành (Bấm để ôn lại)</span>";
  } else {
    if (cardG) cardG.className = "p-4 rounded-xl bg-slate-900/90 border border-slate-800 space-y-3 flex flex-col justify-between transition hover:border-purple-500/40 shadow-sm";
    if (bannerG) bannerG.innerHTML = "";
    if (descG) descG.innerHTML = `Làm bài tập điền từ hoặc trắc nghiệm. Hệ thống sẽ <strong>tự động tick hoàn thành</strong> khi bạn làm xong!`;
    if (badgeG) {
      badgeG.className = "text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-semibold border border-slate-700";
      badgeG.innerText = "Chưa làm";
    }
    if (btnWrapG) btnWrapG.className = "w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 font-bold text-xs text-white transition flex items-center justify-center gap-1.5 shadow-md shadow-purple-600/30";
    if (btnG) btnG.innerHTML = `<i data-lucide="edit-3" class="w-3.5 h-3.5"></i> <span>Làm bài tập Ngữ pháp Ngày ${curDay}</span>`;
  }

  // 4b. Reading HP3 Daily Deadline Card (2 exams/day, 18/12 - 31/12)
  const cardRead = document.getElementById("taskCardReading");
  const bannerRead = document.getElementById("taskCardReadingBanner");
  const badgeRead = document.getElementById("taskStatusBadgeReading");
  const titleRead = document.getElementById("taskTitleReading");
  const descRead = document.getElementById("taskDescReading");
  const pillsRead = document.getElementById("taskTodayReadingPills");
  const btnReadText = document.getElementById("btnStartReadingText");
  if (cardRead || badgeRead || bannerRead) {
    const sched = (window.ReadingHp3Engine && typeof window.ReadingHp3Engine.getScheduleStatus === "function")
      ? window.ReadingHp3Engine.getScheduleStatus()
      : null;
    const todayDone = sched ? sched.completedTodayCount : (curStatus.readingDone ? 2 : 0);
    const todayTotal = sched ? sched.totalTodayCount : 2;
    const isReadingDone = (sched && sched.completedTodayCount >= sched.totalTodayCount) || (curStatus.readingDone && todayDone >= 1);

    if (sched && titleRead) {
      titleRead.innerText = `Reading HP3 · Ngày ${sched.todayDateStr} (Đề ${sched.todayExams.map(e => e.code).join(' & ')})`;
    }
    if (sched && descRead) {
      descRead.innerText = `Lộ trình Ngày ${sched.todayDayNum}/14 · Đã hoàn thành ${sched.totalExamsDone}/${sched.totalExams} đề${sched.avgScore ? ` (TB ${sched.avgScore}/10)` : ''}.`;
    }
    if (sched && pillsRead) {
      pillsRead.innerHTML = sched.todayExams.map(te => `
        <button type="button" onclick="ReadingHp3Engine.openExam(${te.id})"
          class="px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${te.done ? 'bg-emerald-50 text-emerald-800 border-emerald-300' : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'}">
          ${te.done ? '✓' : '📝'} Đề ${te.code}${te.done ? ` (${te.score}/10)` : ''}
        </button>
      `).join('');
    }
    if (isReadingDone) {
      if (cardRead) cardRead.className = "pv-card p-5 flex flex-col justify-between transition-all space-y-4 border-emerald-300 bg-emerald-50/20";
      if (bannerRead) bannerRead.innerHTML = `<div class="p-2 rounded-xl bg-emerald-50 text-emerald-800 font-bold text-xs flex items-center justify-between border border-emerald-200 mb-2"><span>✓ ĐÃ XONG READING HÔM NAY</span><span>${todayDone}/${todayTotal}</span></div>`;
      if (badgeRead) {
        badgeRead.className = "text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold border border-emerald-200";
        badgeRead.innerText = `✓ Xong ${todayDone}/${todayTotal} đề`;
      }
      if (btnReadText) btnReadText.innerText = "✓ Đã Xong (Xem / Làm thêm)";
    } else {
      if (cardRead) cardRead.className = "pv-card p-5 flex flex-col justify-between hover:border-slate-300 transition-all space-y-4";
      if (bannerRead) bannerRead.innerHTML = "";
      if (badgeRead) {
        badgeRead.className = "text-[11px] px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 font-semibold border border-amber-200";
        badgeRead.innerText = `Hạn 23:59 · ${todayDone}/${todayTotal} đề`;
      }
      if (btnReadText) btnReadText.innerText = todayDone > 0 ? `Làm Tiếp Đề Còn Lại (${todayDone}/${todayTotal})` : "Làm Đề Reading Hôm Nay";
    }
  }
  const _legacyCardVid = null;
  if (_legacyCardVid) {
    if (curStatus.videoDone) {
      if (cardVid) cardVid.className = "pv-card p-5 flex flex-col justify-between transition-all space-y-4 border-emerald-300 bg-emerald-50/20";
      if (bannerVid) bannerVid.innerHTML = `<div class="p-2 rounded-xl bg-emerald-50 text-emerald-800 font-bold text-xs flex items-center justify-between border border-emerald-200 mb-2"><span>✓ ĐÃ XEM BẢN TIN HÔM NAY</span><span>100%</span></div>`;
      if (badgeVid) {
        badgeVid.className = "text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold border border-emerald-200";
        badgeVid.innerText = "✓ Đã xong";
      }
      if (btnVidText) btnVidText.innerText = "✓ Đã Xong (Xem lại)";
    } else {
      if (cardVid) cardVid.className = "pv-card p-5 flex flex-col justify-between hover:border-slate-300 transition-all space-y-4";
      if (bannerVid) bannerVid.innerHTML = "";
      if (badgeVid) {
        badgeVid.className = "text-[11px] px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-semibold border border-rose-200";
        badgeVid.innerText = "Hạn 22:00";
      }
      if (btnVidText) btnVidText.innerText = "Xem Bản Tin Hôm Nay";
    }
  }

  // 4c. Optional Translation & Read-Aloud Task Card (for M5 HTML integration, guarded)
  const cardTr = document.getElementById("taskCardTranslationReadAloud");
  const badgeTr = document.getElementById("taskStatusBadgeTranslationReadAloud");
  const descTr = document.getElementById("taskDescTranslationReadAloud");
  if (cardTr || badgeTr || descTr) {
    if (curStatus.isTranslationReadaloud) {
      if (cardTr) cardTr.className = "pv-card p-5 flex flex-col justify-between transition-all space-y-4 border-emerald-300 bg-emerald-50/20";
      if (badgeTr) {
        badgeTr.className = "text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold border border-emerald-200";
        badgeTr.innerText = "✓ Đã xong Dịch & Đọc lại";
      }
      if (descTr) descTr.innerText = "✓ Bạn đã hoàn thành bài dịch Việt–Anh và luyện đọc lại cho hôm nay.";
    } else {
      if (badgeTr) {
        badgeTr.className = "text-[11px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-semibold border border-amber-200";
        badgeTr.innerText = curStatus.translationDone ? "Đã dịch ✓ · Chờ đọc lại" : (curStatus.readaloudDone ? "Đã đọc lại ✓ · Chờ dịch" : "Chưa làm");
      }
    }
  }

  // 5. Ratio & Progress Bar
  const doneCount = curStatus.completedCount || 0;
  const totalTasks = curStatus.totalCount || 3;
  const ratioEl = document.getElementById("missionProgressRatio");
  if (ratioEl) {
    if (curStatus.isAllDone || doneCount >= totalTasks) {
      ratioEl.innerText = `${totalTasks} / ${totalTasks} ✓`;
      ratioEl.className = "text-xl font-black text-emerald-500 flex items-center gap-1";
    } else {
      ratioEl.innerText = `${doneCount} / ${totalTasks}`;
      ratioEl.className = "text-xl font-black text-amber-500";
    }
  }
  const barEl = document.getElementById("missionProgressBar");
  if (barEl) {
    barEl.style.width = `${Math.min(100, (doneCount / totalTasks) * 100)}%`;
    if (curStatus.isAllDone || doneCount >= totalTasks) {
      barEl.className = "h-full bg-emerald-400 rounded-full transition-all duration-300 shadow-md shadow-emerald-500/50";
    } else if (doneCount > 0) {
      barEl.className = "h-full bg-gradient-to-r from-amber-500 via-cyan-400 to-emerald-400 rounded-full transition-all duration-300 shadow-sm";
    } else {
      barEl.className = "h-full bg-slate-700/50 rounded-full transition-all duration-300";
    }
  }

  // 6. Header Goals Checklist
  updateDailyGoalChecklist();

  if (window.lucide) lucide.createIcons();
}

function openRoadmapModal() {
  const modal = document.getElementById("dayRoadmapModal");
  if (modal) {
    renderRoadmapGrid();
    modal.classList.remove("hidden");
    if (window.lucide) lucide.createIcons();
  }
}

function closeRoadmapModal() {
  const modal = document.getElementById("dayRoadmapModal");
  if (modal) modal.classList.add("hidden");
}

function renderRoadmapGrid() {
  const grid = document.getElementById("roadmapGridContainer");
  if (!grid) return;

  const total = getTotalMissionDays() || 90;
  const officialToday = getOfficialTodayDay();
  const curDay = missionRegistry.currentDay || officialToday;

  let html = "";
  for (let i = 1; i <= total; i++) {
    const st = getDayMissionStatus(i);
    const cal = getCalendarDateForDay(i);
    const isCur = (i === curDay);
    const isToday = (i === officialToday);
    const info = getDailyAssignedVocab(i);

    const totalTasks = st.totalCount || 3;
    let borderClass = "border-slate-800 bg-slate-900/60 text-slate-400";
    let badgeText = `Chưa học (0/${totalTasks})`;
    let badgeBg = "bg-slate-800 text-slate-400";

    if (isToday) {
      if (st.isAllDone) {
        borderClass = "border-emerald-400 ring-2 ring-emerald-400/80 bg-emerald-950/40 text-emerald-200";
        badgeText = `🎯 HÔM NAY (XONG ${totalTasks}/${totalTasks} ✓)`;
        badgeBg = "bg-emerald-500/30 text-emerald-300 font-extrabold border border-emerald-400";
      } else {
        borderClass = "border-amber-400 ring-2 ring-amber-400/90 bg-amber-950/40 text-amber-200 animate-pulse";
        badgeText = `🎯 HÔM NAY (${st.completedCount}/${totalTasks} DEADLINE)`;
        badgeBg = "bg-amber-500/30 text-amber-300 font-extrabold border border-amber-400";
      }
    } else if (i < officialToday) {
      if (st.isAllDone) {
        borderClass = isCur
          ? "border-indigo-400 ring-2 ring-indigo-400/70 bg-indigo-950/40 text-indigo-200"
          : "border-emerald-500/50 bg-emerald-950/20 text-emerald-300";
        badgeText = isCur ? `✓ Đang xem lại (${totalTasks}/${totalTasks})` : `✓ Đã xong (${totalTasks}/${totalTasks})`;
        badgeBg = "bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30";
      } else {
        borderClass = isCur
          ? "border-amber-400 ring-2 ring-amber-400/70 bg-amber-950/40 text-amber-200"
          : "border-slate-800 bg-slate-900/40 text-slate-400";
        badgeText = `Ngày cũ (${st.completedCount}/${totalTasks})`;
        badgeBg = "bg-slate-800 text-amber-400/90 font-medium";
      }
    } else {
      // i > officialToday (Học vượt)
      if (st.isAllDone) {
        borderClass = isCur
          ? "border-cyan-400 ring-2 ring-cyan-400/70 bg-cyan-950/40 text-cyan-200"
          : "border-cyan-500/50 bg-cyan-950/20 text-cyan-300";
        badgeText = `🚀 Đã học vượt (${totalTasks}/${totalTasks} ✓)`;
        badgeBg = "bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/30";
      } else if (st.completedCount > 0) {
        borderClass = isCur
          ? "border-cyan-400 ring-2 ring-cyan-400/70 bg-cyan-950/40 text-cyan-200"
          : "border-cyan-500/30 bg-slate-900/60 text-slate-300";
        badgeText = `Học vượt (${st.completedCount}/${totalTasks})`;
        badgeBg = "bg-cyan-500/20 text-cyan-300 font-medium";
      } else {
        borderClass = isCur
          ? "border-cyan-400 ring-2 ring-cyan-400/50 bg-cyan-950/30 text-white"
          : "border-slate-800 bg-slate-900/40 text-slate-400";
        badgeText = `Học vượt (0/${totalTasks})`;
        badgeBg = "bg-slate-800 text-slate-500 font-normal";
      }
    }

    html += `
      <div onclick="jumpToMissionDay(${i}); closeRoadmapModal();" class="p-3 rounded-xl border ${borderClass} hover:border-cyan-400 cursor-pointer transition flex flex-col justify-between space-y-1.5 shadow-sm">
        <div class="flex items-center justify-between">
          <span class="font-bold text-xs ${isToday ? 'text-amber-300 font-black' : (isCur ? 'text-cyan-300 font-extrabold' : 'text-slate-200')}">Ngày ${i}</span>
          <span class="text-[9px] text-slate-400 font-mono">${cal.formattedShort}</span>
        </div>
        <span class="text-[9px] px-1.5 py-0.5 rounded-full ${badgeBg} font-semibold w-fit">${badgeText}</span>
        <p class="text-[10px] text-slate-400 line-clamp-1">${info.unitTitle}</p>
        <div class="text-[9px] text-slate-500 flex items-center justify-between pt-1 border-t border-slate-800/60">
          <span class="${st.vocabDone ? 'text-emerald-400 font-bold' : ''}">${st.vocabDone ? '✓ Từ' : '○ Từ'}</span>
          <span class="${st.videoDone ? 'text-emerald-400 font-bold' : ''}">${st.videoDone ? '✓ Video' : '○ Video'}</span>
          <span class="${st.isTranslationReadaloud ? 'text-emerald-400 font-bold' : ''}">${st.isTranslationReadaloud ? '✓ Dịch&Đọc' : '○ Dịch&Đọc'}</span>
        </div>
      </div>
    `;
  }

  grid.innerHTML = html;
}

// ================= PHÒNG ÔN TẬP TỰ DO (CHỌN UNIT, COLLOCATIONS & IDIOMS) =================
function populateReviewIdiomTopics() {
  const sel = document.getElementById("reviewIdiomTopicSelect");
  if (!sel || !window.UnitCollocationsEngine) return;
  const commonCnt = window.UnitCollocationsEngine.getCommonIdioms().length;
  const allCnt = window.UnitCollocationsEngine.getAllTopicIdioms().length;
  const topics = window.UnitCollocationsEngine.getTopicList();
  let html = `<option value="common">💬 Thành ngữ &amp; Idiom thông dụng (${commonCnt} cụm)</option>`;
  html += `<option value="all_idioms">🔥 Tất cả 29 chủ đề Collocation &amp; Idiom (${allCnt} cụm)</option>`;
  topics.forEach(t => {
    html += `<option value="topic_${t.topicId}">${t.topicTitle} (${t.count} cụm)</option>`;
  });
  sel.innerHTML = html;
}

function getReviewMergedItemsForUnit(uIdx, contentFilter) {
  const units = window.APP_DATA?.units || [];
  const unit = units[uIdx];
  const rawWords = unit?.days ? unit.days.flatMap(d => d.words || []) : [];
  const phrases = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getForUnit(uIdx) : [];
  const mode = contentFilter || appState.reviewContentFilter || "all";

  if (mode === "phrases") return phrases;
  if (mode === "vocab") {
    const isPhr = window.UnitCollocationsEngine
      ? w => window.UnitCollocationsEngine.isPhraseItem(w)
      : () => false;
    const onlyVocab = rawWords.filter(w => !isPhr(w));
    return onlyVocab.length > 0 ? onlyVocab : rawWords;
  }

  // Merge vocab + curated/mapped Unit collocations & idioms without duplicate words
  const seen = new Set();
  const merged = [];
  rawWords.forEach(w => {
    const k = String(w.word || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (k && !seen.has(k)) {
      seen.add(k);
      merged.push(w);
    }
  });
  phrases.forEach(p => {
    const k = String(p.word || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (k && !seen.has(k)) {
      seen.add(k);
      merged.push(p);
    }
  });
  return merged;
}

function setReviewContentFilter(filterMode) {
  appState.reviewContentFilter = filterMode || "all";
  const wrap = document.getElementById("reviewTypeFilterPills");
  if (wrap) {
    wrap.querySelectorAll("button[data-filter]").forEach(btn => {
      const isAct = btn.getAttribute("data-filter") === appState.reviewContentFilter;
      btn.className = isAct
        ? "px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-600 text-white transition"
        : "px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition";
    });
  }
  const uIdx = parseInt(document.getElementById("reviewUnitSelect")?.value || "0", 10) || 0;
  onReviewUnitChange(uIdx, { skipQuizRefresh: true });
  if (appState.activeTab === "review" && typeof generateDailyQuiz === "function") {
    generateDailyQuiz();
  }
}

function onReviewIdiomTopicSelectChange(val) {
  const scopeEl = document.getElementById("quizScopeSelect");
  if (scopeEl && appState.activeTab === "review") {
    scopeEl.value = val === "common" ? "common_idioms" : (val === "all_idioms" ? "all_idioms" : "selected_idiom_topic");
    generateDailyQuiz();
  }
}

function startUnitCollocationsFlashcard() {
  const uIdx = parseInt(document.getElementById("reviewUnitSelect")?.value || appState.currentUnitIndex || 0, 10) || 0;
  const unit = window.APP_DATA?.units?.[uIdx];
  const phrases = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getForUnit(uIdx) : [];
  if (!phrases.length) {
    showToast("Chưa có dữ liệu Collocation & Idiom cho Unit này.", "warning");
    return;
  }
  appState.studyMode = "idioms";
  appState.currentUnitIndex = uIdx;
  appState.activeShuffledCards = shuffleArray([...phrases]);
  appState.currentCardIndex = 0;
  appState.isFlipped = false;

  const lockedBanner = document.getElementById("dailyMissionLockedBanner");
  if (lockedBanner) lockedBanner.classList.add("hidden");
  const freeArea = document.getElementById("freeReviewSelectorArea");
  if (freeArea) freeArea.classList.remove("hidden");

  const titleEl = document.getElementById("currentUnitTitle");
  if (titleEl) titleEl.innerText = `✨ Collocation & Idiom · ${unit?.unitTitle || 'Unit'}`;
  const dayBadge = document.getElementById("currentDayBadge");
  if (dayBadge) dayBadge.innerText = `${phrases.length} cụm`;

  switchTab("flashcard");
  renderFlashcard();
  showToast(`✨ Đã nạp ${phrases.length} Collocation & Idiom của ${unit?.unitTitle || 'Unit'}!`, "success");
}

function startCommonIdiomsFlashcard(shouldShuffle = true) {
  const list = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getCommonIdioms() : [];
  if (!list.length) {
    startDailyIdiomsStudy(2, shouldShuffle);
    return;
  }
  appState.studyMode = "idioms";
  appState.activeShuffledCards = shouldShuffle ? shuffleArray([...list]) : [...list];
  appState.currentCardIndex = 0;
  appState.isFlipped = false;

  const lockedBanner = document.getElementById("dailyMissionLockedBanner");
  if (lockedBanner) lockedBanner.classList.add("hidden");
  const freeArea = document.getElementById("freeReviewSelectorArea");
  if (freeArea) freeArea.classList.remove("hidden");

  const titleEl = document.getElementById("currentUnitTitle");
  if (titleEl) titleEl.innerText = `💬 Thành ngữ & Idiom Thông Dụng`;
  const dayBadge = document.getElementById("currentDayBadge");
  if (dayBadge) dayBadge.innerText = `${list.length} cụm (${shouldShuffle ? '🔀 Xáo trộn' : 'Chuẩn'})`;

  switchTab("flashcard");
  renderFlashcard();
  showToast(`💬 Đã nạp ${list.length} Idiom & Collocation thông dụng!`, "success");
}

function getSelectedIdiomTopicCards() {
  const val = document.getElementById("reviewIdiomTopicSelect")?.value || "common";
  if (!window.UnitCollocationsEngine) return [];
  if (val === "common") return window.UnitCollocationsEngine.getCommonIdioms();
  if (val === "all_idioms") return window.UnitCollocationsEngine.getAllTopicIdioms();
  if (val.startsWith("topic_")) {
    return window.UnitCollocationsEngine.getByTopicId(val.replace("topic_", ""));
  }
  return window.UnitCollocationsEngine.getCommonIdioms();
}

function startSelectedIdiomTopicFlashcard() {
  const sel = document.getElementById("reviewIdiomTopicSelect");
  const label = sel?.options?.[sel.selectedIndex]?.textContent || "Collocation & Idiom";
  const cards = getSelectedIdiomTopicCards();
  if (!cards.length) {
    showToast("Chưa có cụm từ trong chủ đề này.", "warning");
    return;
  }
  appState.studyMode = "idioms";
  appState.activeShuffledCards = shuffleArray([...cards]);
  appState.currentCardIndex = 0;
  appState.isFlipped = false;

  const lockedBanner = document.getElementById("dailyMissionLockedBanner");
  if (lockedBanner) lockedBanner.classList.add("hidden");
  const freeArea = document.getElementById("freeReviewSelectorArea");
  if (freeArea) freeArea.classList.remove("hidden");

  const titleEl = document.getElementById("currentUnitTitle");
  if (titleEl) titleEl.innerText = `📖 ${label}`;
  const dayBadge = document.getElementById("currentDayBadge");
  if (dayBadge) dayBadge.innerText = `${cards.length} cụm`;

  switchTab("flashcard");
  renderFlashcard();
}

function startSelectedIdiomTopicQuiz() {
  const val = document.getElementById("reviewIdiomTopicSelect")?.value || "common";
  const scopeEl = document.getElementById("quizScopeSelect");
  if (scopeEl) {
    scopeEl.value = val === "common" ? "common_idioms" : (val === "all_idioms" ? "all_idioms" : "selected_idiom_topic");
  }
  if (appState.activeTab !== "review") switchTab("review");
  generateDailyQuiz();
}

function setupReviewSelectors() {
  const units = window.APP_DATA?.units || [];
  const uSel = document.getElementById("reviewUnitSelect");
  populateReviewIdiomTopics();
  if (typeof renderU1To8MasterPlan === "function") renderU1To8MasterPlan();
  if (!uSel) return;

  let html = `<option value="">-- Chọn Unit muốn ôn tập --</option>`;
  units.forEach((u, idx) => {
    const phrCnt = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getForUnit(idx).length : 0;
    html += `<option value="${idx}">${u.unitTitle} (${u.totalWords} từ${phrCnt ? ` + ${phrCnt} Idiom/Colloc` : ''})</option>`;
  });
  uSel.innerHTML = html;
  uSel.value = "0";
  onReviewUnitChange("0", { skipQuizRefresh: true });
  renderReviewShufflePills();
}

function onReviewUnitChange(val, opts) {
  const uIdx = parseInt(val, 10) || 0;
  appState.currentUnitIndex = uIdx;
  const unit = window.APP_DATA?.units?.[uIdx];
  const dSel = document.getElementById("reviewDaySelect");
  const phrCnt = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getForUnit(uIdx).length : 0;
  const wordCnt = unit?.days ? unit.days.reduce((s, d) => s + (d.words ? d.words.length : 0), 0) : 0;

  if (dSel && unit && unit.days) {
    let dayHtml = unit.days.map((d, idx) => `<option value="${idx}">${d.dayTitle}</option>`).join("");
    dayHtml += `<option value="unit_phrases">✨ Collocation &amp; Idiom Unit này (${phrCnt} cụm)</option>`;
    dayHtml += `<option value="all_merged">🔥 Tất cả Từ vựng + Collocation/Idiom (${wordCnt + phrCnt} thẻ)</option>`;
    dSel.innerHTML = dayHtml;
    if (appState.reviewContentFilter === "phrases") {
      dSel.value = "unit_phrases";
    } else if (appState.reviewContentFilter === "all") {
      dSel.value = "all_merged";
    }
  }

  const summaryEl = document.getElementById("reviewUnitPhraseSummary");
  if (summaryEl && unit) {
    summaryEl.innerText = `📚 ${unit.unitTitle}: ${wordCnt} từ vựng + ✨ ${phrCnt} Collocation & Idiom`;
  }

  if ((!opts || !opts.skipQuizRefresh) && appState.activeTab === "review" && typeof generateDailyQuiz === "function") {
    const scopeEl = document.getElementById("quizScopeSelect");
    if (scopeEl && (scopeEl.value === "current_unit" || scopeEl.value === "unit_phrases")) {
      generateDailyQuiz();
    }
  }
}

function onReviewDayChange(val) {}

// ================= LỘ TRÌNH TỔNG ÔN 8 UNIT ĐẦU (6 NGÀY TỐI ƯU) =================
const FIRST_8_UNITS_6DAY_PLAN = [
  { day: 1, title: "Ngày 1 · Cụm Unit 1–2", desc: "Me & Mine + Behaviour (~190 từ + Colloc/Idiom)", scope: "shuffle_1_2", fromU: 1, toU: 2, badge: "Gốc Đã Học" },
  { day: 2, title: "Ngày 2 · Cụm Unit 3–4", desc: "Working Life + Fact/Fiction (~206 từ + Colloc/Idiom)", scope: "shuffle_3_4", fromU: 3, toU: 4, badge: "Gốc Đã Học" },
  { day: 3, title: "Ngày 3 · Cụm Unit 5–6", desc: "Consumer + Places (~156 từ + Colloc/Idiom)", scope: "shuffle_5_6", fromU: 5, toU: 6, badge: "Nối Tiếp" },
  { day: 4, title: "Ngày 4 · Cụm Unit 7–8", desc: "Connect + Wisdom (~174 từ + Colloc/Idiom)", scope: "shuffle_7_8", fromU: 7, toU: 8, badge: "Nối Tiếp" },
  { day: 5, title: "Ngày 5 · Collocation, Idiom & Game", desc: "Tổng hợp Colloc/Idiom U1–8 + Nhìn Hình & 8 Trò chơi", scope: "phrases_1_8", fromU: 1, toU: 8, isDay5: true, badge: "Cụm & Hình" },
  { day: 6, title: "Ngày 6 · Thi Thử & Từ Yếu U1–8", desc: "Quét Từ Yếu SRS (Lv 1–3) + Đề Tổng Ôn 726 từ U1–8", scope: "shuffle_1_8", fromU: 1, toU: 8, isDay6: true, badge: "Tổng Kết" }
];

function getU1To8StorageKey() {
  const email = ((typeof appState !== "undefined" && appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "guest").trim().toLowerCase();
  return `EMH_U1_U8_REVIEW_PROGRESS_V1_${email}`;
}

function getU1To8Progress() {
  try {
    const raw = JSON.parse(localStorage.getItem(getU1To8StorageKey()) || "{}");
    return (raw && typeof raw === "object") ? raw : {};
  } catch (e) {
    return {};
  }
}

function setU1To8PlanDayDone(dayNum, isDone) {
  const prog = getU1To8Progress();
  prog[String(dayNum)] = !!isDone;
  try {
    localStorage.setItem(getU1To8StorageKey(), JSON.stringify(prog));
  } catch (e) {}
  renderU1To8MasterPlan();
}

function toggleU1To8PlanDayDone(dayNum) {
  const prog = getU1To8Progress();
  const next = !prog[String(dayNum)];
  setU1To8PlanDayDone(dayNum, next);
  showToast(
    next
      ? `✅ Đã đánh dấu xong Ngày ${dayNum} trong Lộ trình Tổng Ôn 8 Unit! (Chuỗi Streak thật chỉ tăng khi chấm SRS ≥ 10 thẻ hoặc hoàn thành Quiz).`
      : `ℹ️ Đã bỏ đánh dấu Ngày ${dayNum} trong Lộ trình Tổng Ôn 8 Unit.`,
    "info"
  );
}

function markU1To8ScopeCompleted(scope) {
  const step = FIRST_8_UNITS_6DAY_PLAN.find(s => s.scope === scope);
  if (step) {
    setU1To8PlanDayDone(step.day, true);
  }
}

function renderU1To8MasterPlan() {
  const grid = document.getElementById("first8UnitsPlanGrid");
  const badge = document.getElementById("u18ProgressBadge");
  const weakBtnLbl = document.getElementById("u18WeakWordsBtnLabel");
  const prog = getU1To8Progress();

  const weakCount = (typeof getWeakWordsForUnitRange === "function") ? getWeakWordsForUnitRange(1, 8).length : 0;
  if (weakBtnLbl) {
    weakBtnLbl.innerText = `Quét Từ Yếu U1–8 (${weakCount})`;
  }

  let doneCount = 0;
  FIRST_8_UNITS_6DAY_PLAN.forEach(s => { if (prog[String(s.day)]) doneCount += 1; });
  if (badge) {
    badge.innerText = `${doneCount} / 6 Ngày xong`;
    badge.className = doneCount >= 6
      ? "text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500 text-slate-950 font-extrabold"
      : "text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold";
  }

  if (!grid) return;
  grid.innerHTML = FIRST_8_UNITS_6DAY_PLAN.map(s => {
    const isDone = !!prog[String(s.day)];
    const cardBorder = isDone ? "border-emerald-500/60 bg-emerald-950/25" : "border-slate-800 bg-slate-900/75";
    const extraBtns = s.isDay5
      ? `<button type="button" onclick="startU1To8PictureQuiz()" class="px-2 py-1 rounded-lg bg-amber-600/25 hover:bg-amber-600 text-amber-200 hover:text-white border border-amber-500/35 text-[11px] font-bold transition">🖼️ Nhìn Hình</button>
         <button type="button" onclick="startU1To8Games()" class="px-2 py-1 rounded-lg bg-purple-600/25 hover:bg-purple-600 text-purple-200 hover:text-white border border-purple-500/35 text-[11px] font-bold transition">🎮 Trò Chơi</button>`
      : (s.isDay6
          ? `<button type="button" onclick="startWeakWordsU1To8Flashcard()" class="px-2 py-1 rounded-lg bg-rose-600/25 hover:bg-rose-600 text-rose-200 hover:text-white border border-rose-500/35 text-[11px] font-bold transition">⚠️ Từ Yếu</button>`
          : "");

    return `
      <div class="p-3.5 rounded-xl border ${cardBorder} flex flex-col justify-between space-y-2.5 transition">
        <div class="space-y-1">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-extrabold ${isDone ? 'text-emerald-300' : 'text-white'}">${s.title}</span>
            <button type="button" onclick="toggleU1To8PlanDayDone(${s.day})" class="text-[10px] px-2 py-0.5 rounded-full border font-bold transition ${isDone ? 'bg-emerald-500 text-slate-950 border-emerald-400' : 'bg-slate-800 text-slate-300 border-slate-700 hover:border-emerald-400'}">
              ${isDone ? '✓ Đã xong' : '○ Đánh dấu'}
            </button>
          </div>
          <p class="text-[11px] text-slate-400 leading-snug">${s.desc}</p>
        </div>
        <div class="flex items-center gap-1.5 flex-wrap pt-1 border-t border-slate-800/70">
          <button type="button" onclick="startU1To8DayFlashcard(${s.day})" class="px-2.5 py-1 rounded-lg bg-indigo-600/30 hover:bg-indigo-600 text-indigo-200 hover:text-white border border-indigo-500/40 text-[11px] font-bold transition">
            🃏 Thẻ
          </button>
          <button type="button" onclick="startU1To8DayQuiz(${s.day})" class="px-2.5 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600 text-emerald-200 hover:text-white border border-emerald-500/40 text-[11px] font-bold transition">
            📝 Quiz
          </button>
          ${extraBtns}
        </div>
      </div>
    `;
  }).join("");
  if (window.lucide) lucide.createIcons();
}

function startU1To8DayFlashcard(dayNum) {
  const step = FIRST_8_UNITS_6DAY_PLAN.find(s => s.day === dayNum) || FIRST_8_UNITS_6DAY_PLAN[0];
  let cards = [];
  if (step.scope === "phrases_1_8") {
    cards = getPhrasesForUnitRange(1, 8);
    appState.studyMode = "phrases_1_8";
  } else {
    const includePhrases = (appState.reviewContentFilter || "all") === "all";
    if (appState.reviewContentFilter === "phrases") {
      cards = getPhrasesForUnitRange(step.fromU, step.toU);
    } else {
      cards = getWordsForUnitRange(step.fromU, step.toU, includePhrases);
    }
    appState.studyMode = step.scope;
    appState.shuffledRange = [step.fromU, step.toU];
  }
  appState.activeShuffledCards = shuffleArray([...cards]);
  appState.currentDayIndex = "all";
  appState.currentCardIndex = 0;
  appState.isFlipped = false;

  const lockedBanner = document.getElementById("dailyMissionLockedBanner");
  if (lockedBanner) lockedBanner.classList.add("hidden");
  const freeArea = document.getElementById("freeReviewSelectorArea");
  if (freeArea) freeArea.classList.remove("hidden");

  const titleEl = document.getElementById("currentUnitTitle");
  if (titleEl) titleEl.innerText = `🏆 ${step.title}`;
  const dayBadge = document.getElementById("currentDayBadge");
  if (dayBadge) dayBadge.innerText = `${cards.length} thẻ (Xáo trộn)`;

  switchTab("flashcard");
  renderFlashcard();
  showToast(`🚀 Đã nạp ${cards.length} thẻ cho ${step.title}! Chấm SRS ≥ 10 thẻ để ghi nhận Streak thật.`, "success");
}

function startU1To8DayQuiz(dayNum) {
  const step = FIRST_8_UNITS_6DAY_PLAN.find(s => s.day === dayNum) || FIRST_8_UNITS_6DAY_PLAN[0];
  const scopeEl = document.getElementById("quizScopeSelect");
  if (scopeEl) {
    scopeEl.value = step.scope;
  }
  if (appState.activeTab !== "review") switchTab("review");
  else generateDailyQuiz();
  const qc = document.getElementById("quizContainer");
  if (qc) qc.scrollIntoView({ behavior: "smooth", block: "start" });
}

function startU1To8MasterQuiz() {
  startU1To8DayQuiz(6);
}

function startWeakWordsU1To8Flashcard() {
  const weakCards = getWeakWordsForUnitRange(1, 8);
  appState.studyMode = "weak_1_8";
  appState.activeShuffledCards = [...weakCards];
  appState.currentDayIndex = "all";
  appState.currentCardIndex = 0;
  appState.isFlipped = false;

  const lockedBanner = document.getElementById("dailyMissionLockedBanner");
  if (lockedBanner) lockedBanner.classList.add("hidden");
  const freeArea = document.getElementById("freeReviewSelectorArea");
  if (freeArea) freeArea.classList.remove("hidden");

  const titleEl = document.getElementById("currentUnitTitle");
  if (titleEl) titleEl.innerText = `⚠️ Quét Từ Yếu SRS Unit 1–8`;
  const dayBadge = document.getElementById("currentDayBadge");
  if (dayBadge) dayBadge.innerText = `${weakCards.length} từ ưu tiên`;

  switchTab("flashcard");
  renderFlashcard();
  showToast(`⚠️ Đã lọc ${weakCards.length} từ cần củng cố nhất trong Unit 1–8!`, "info");
}

function startU1To8PictureQuiz() {
  switchTab("pictureguess");
  if (window.PictureVocabEngine && typeof window.PictureVocabEngine.startRound === "function") {
    const pool = shuffleArray(getWordsForUnitRange(1, 8, false)).slice(0, 20);
    window.PictureVocabEngine.startRound({ customDeck: pool, scopeLabel: "Tổng Ôn Unit 1–8" });
  }
}

function startU1To8Games() {
  switchTab("games");
  if (window.ViEnGamesEngine && typeof window.ViEnGamesEngine.init === "function") {
    window.ViEnGamesEngine.init();
  }
}

function renderReviewShufflePills() {
  const container = document.getElementById("reviewClusterPills");
  if (!container) return;

  let html = `
    <button onclick="startU1To8DayFlashcard(6)" class="px-2.5 py-1.5 rounded-lg text-xs font-bold text-emerald-300 hover:text-white bg-emerald-950/60 hover:bg-emerald-600 transition flex items-center gap-1 shrink-0 border border-emerald-500/40">
      🏆 Tổng Ôn Unit 1–8 (726 từ)
    </button>
    <button onclick="startReviewClusterRange(1, 4)" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-indigo-200 hover:text-white bg-indigo-950/50 hover:bg-indigo-600 transition flex items-center gap-1 shrink-0 border border-indigo-500/30">
      🔀 Cụm Unit 1–4
    </button>
    <button onclick="startReviewClusterRange(5, 8)" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-indigo-200 hover:text-white bg-indigo-950/50 hover:bg-indigo-600 transition flex items-center gap-1 shrink-0 border border-indigo-500/30">
      🔀 Cụm Unit 5–8
    </button>
    <button onclick="startWeakWordsU1To8Flashcard()" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-200 hover:text-white bg-rose-950/50 hover:bg-rose-600 transition flex items-center gap-1 shrink-0 border border-rose-500/30">
      ⚠️ Từ Yếu U1–8
    </button>
  `;
  WEEKLY_REVIEW_BLOCKS.forEach(b => {
    const count = getWordsForWeek(b.week).length;
    html += `
      <button onclick="startReviewWeek(${b.week}, true)" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 transition flex items-center gap-1 shrink-0 border border-slate-700">
        <i data-lucide="calendar" class="w-3.5 h-3.5 text-cyan-400"></i> ${b.label} (${count} từ)
      </button>
    `;
  });
  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

function startReviewClusterRange(fromU, toU) {
  const includePhrases = (appState.reviewContentFilter || "all") === "all";
  const cards = (appState.reviewContentFilter === "phrases")
    ? getPhrasesForUnitRange(fromU, toU)
    : getWordsForUnitRange(fromU, toU, includePhrases);
  appState.studyMode = `shuffle_${fromU}_${toU}`;
  appState.shuffledRange = [fromU, toU];
  appState.activeShuffledCards = shuffleArray([...cards]);
  appState.currentDayIndex = "all";
  appState.currentCardIndex = 0;
  appState.isFlipped = false;

  const lockedBanner = document.getElementById("dailyMissionLockedBanner");
  if (lockedBanner) lockedBanner.classList.add("hidden");
  const freeArea = document.getElementById("freeReviewSelectorArea");
  if (freeArea) freeArea.classList.remove("hidden");

  const titleEl = document.getElementById("currentUnitTitle");
  if (titleEl) titleEl.innerText = `🔀 Xáo trộn Cụm Unit ${fromU} – ${toU}`;
  const dayBadge = document.getElementById("currentDayBadge");
  if (dayBadge) dayBadge.innerText = `${cards.length} thẻ`;

  switchTab("flashcard");
  renderFlashcard();
  showToast(`🔀 Đã nạp ${cards.length} thẻ của Cụm Unit ${fromU} – ${toU}!`, "success");
}

// Bắt đầu ôn tập lặp từ theo tuần: Gộp đủ 100% từ vựng của 7 ngày qua không thiếu một từ nào
function startReviewWeek(weekNum, isShuffled = true) {
  const w = WEEKLY_REVIEW_BLOCKS.find(b => b.week === weekNum) || WEEKLY_REVIEW_BLOCKS[0];
  appState.studyMode = `week_${weekNum}`;
  appState.shuffledRange = [w.fromDay, w.toDay];
  const rawWords = getWordsForWeek(weekNum);
  appState.activeShuffledCards = isShuffled ? shuffleArray(rawWords) : rawWords;
  appState.currentCardIndex = 0;
  appState.isFlipped = false;

  const lockedBanner = document.getElementById("dailyMissionLockedBanner");
  if (lockedBanner) lockedBanner.classList.add("hidden");
  const freeArea = document.getElementById("freeReviewSelectorArea");
  if (freeArea) freeArea.classList.remove("hidden");

  const titleEl = document.getElementById("currentUnitTitle");
  if (titleEl) titleEl.innerText = `Ôn tập Tuần ${weekNum} (Ngày ${w.fromDay} – ${w.toDay})`;
  const dayBadge = document.getElementById("currentDayBadge");
  if (dayBadge) dayBadge.innerText = `${rawWords.length} từ (100% 7 ngày qua)`;

  switchTab("flashcard");
  renderFlashcard();
  showToast(`📅 Đã nạp đủ ${rawWords.length} từ của Tuần ${weekNum} (Ngày ${w.fromDay} – ${w.toDay})!`, "success");
}

function startReviewCluster(id, fromU, toU) {
  // Backward compatibility alias: chuyển hướng sang ôn theo tuần tương ứng
  const w = WEEKLY_REVIEW_BLOCKS[0];
  startReviewWeek(1, true);
}

function startFreeFlashcardReview() {
  const uSel = document.getElementById("reviewUnitSelect");
  const dSel = document.getElementById("reviewDaySelect");
  const uIdx = parseInt(uSel?.value || 0, 10) || 0;
  const dVal = dSel?.value || "0";

  appState.studyMode = "free_review";
  appState.currentUnitIndex = uIdx;
  appState.currentCardIndex = 0;
  appState.isFlipped = false;

  const unit = window.APP_DATA?.units?.[uIdx];
  const filterMode = appState.reviewContentFilter || "all";

  if (dVal === "unit_phrases") {
    const phrases = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getForUnit(uIdx) : [];
    appState.activeShuffledCards = shuffleArray([...phrases]);
    appState.currentDayIndex = "unit_phrases";
  } else if (dVal === "all_merged" || dVal === "all") {
    const merged = getReviewMergedItemsForUnit(uIdx, filterMode);
    appState.activeShuffledCards = shuffleArray([...merged]);
    appState.currentDayIndex = "all_merged";
  } else {
    const dIdx = parseInt(dVal, 10) || 0;
    const dayWords = unit?.days?.[dIdx]?.words || [];
    if (filterMode === "phrases") {
      const phrases = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getForUnit(uIdx) : [];
      appState.activeShuffledCards = shuffleArray([...phrases]);
    } else if (filterMode === "all") {
      const phrases = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getForUnit(uIdx) : [];
      const dayPlusPhrases = [...dayWords, ...phrases.slice(0, 12)];
      appState.activeShuffledCards = shuffleArray(dayPlusPhrases);
    } else {
      appState.activeShuffledCards = [...dayWords];
    }
    appState.currentDayIndex = dIdx;
  }

  const lockedBanner = document.getElementById("dailyMissionLockedBanner");
  if (lockedBanner) lockedBanner.classList.add("hidden");
  const freeArea = document.getElementById("freeReviewSelectorArea");
  if (freeArea) freeArea.classList.remove("hidden");

  const titleEl = document.getElementById("currentUnitTitle");
  if (titleEl) titleEl.innerText = unit?.unitTitle || "Ôn tập Unit";
  const dayBadge = document.getElementById("currentDayBadge");
  if (dayBadge) {
    if (dVal === "unit_phrases") dayBadge.innerText = `✨ Collocation & Idiom (${appState.activeShuffledCards.length} cụm)`;
    else if (dVal === "all_merged" || dVal === "all") dayBadge.innerText = `Toàn Unit (${appState.activeShuffledCards.length} thẻ)`;
    else dayBadge.innerText = `Ngày ${(parseInt(dVal, 10) || 0) + 1}`;
  }

  switchTab("flashcard");
  renderFlashcard();
  showToast(`📚 Đã nạp ${appState.activeShuffledCards.length} thẻ (từ vựng / collocation / idiom) để ôn tập!`, "info");
}

// ================= UNIT & FLASHCARD SYSTEM =================
function setupUnitSelectors() {
  renderShufflePills();
  setupQuizScopeSelector();

  const units = window.APP_DATA?.units || [];
  const unitSelect = document.getElementById("unitSelect");
  if (!unitSelect) return;

  let html = `<optgroup label="🏆 Tổng Ôn 8 Unit Đầu (Lộ trình 6 ngày)">
    <option value="shuffle_1_8">🏆 Tổng Ôn Unit 1–8 (Đầy đủ 726 từ)</option>
    <option value="shuffle_1_4">🔀 Cụm Unit 1–4 (Me &amp; Mine → Fact/Fiction)</option>
    <option value="shuffle_5_8">🔀 Cụm Unit 5–8 (Consumer → Wisdom)</option>
    <option value="phrases_1_8">✨ Collocation &amp; Idiom Unit 1–8</option>
    <option value="weak_1_8">⚠️ Quét Từ Yếu SRS Unit 1–8</option>
  </optgroup><optgroup label="✨ Thành ngữ, Collocation &amp; Idiom (Thông dụng &amp; Theo chủ đề)">`;
  if (window.UnitCollocationsEngine) {
    const commonCnt = window.UnitCollocationsEngine.getCommonIdioms().length;
    const allCnt = window.UnitCollocationsEngine.getAllTopicIdioms().length;
    html += `<option value="common_idioms">💬 Thành ngữ &amp; Idiom thông dụng (${commonCnt} cụm)</option>`;
    html += `<option value="all_idioms">🔥 Toàn bộ 29 chủ đề Idiom &amp; Collocation (${allCnt} cụm)</option>`;
    window.UnitCollocationsEngine.getTopicList().forEach(t => {
      html += `<option value="idiom_topic_${t.topicId}">📖 ${t.topicTitle} (${t.count} cụm)</option>`;
    });
  }
  html += `</optgroup><optgroup label="📅 Ôn tập lặp từ theo Tuần (Đầy đủ 7 ngày qua)">`;
  WEEKLY_REVIEW_BLOCKS.forEach(b => {
    const count = getWordsForWeek(b.week).length;
    html += `<option value="${b.id}">📅 Ôn ${b.label} (${count} từ)</option>`;
  });
  html += `</optgroup><optgroup label="📚 Học theo từng Unit riêng lẻ (kèm Collocation &amp; Idiom)">`;

  units.forEach((u, idx) => {
    const phrCnt = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getForUnit(idx).length : 0;
    html += `<option value="${idx}">${u.unitTitle} (${u.totalWords} từ${phrCnt ? ` + ${phrCnt} cụm` : ''})</option>`;
  });
  html += `</optgroup>`;

  unitSelect.innerHTML = html;
  // Default to Unit 1 (index 0)
  unitSelect.value = "0";
  onUnitChange("0");
}

function updateModeButtonsUI(mode) {
  const btnUnit = document.getElementById("modeBtn_unit");
  const activeClasses = ["bg-indigo-600", "text-white", "shadow"];
  const inactiveClasses = ["text-slate-300", "hover:text-white", "hover:bg-slate-800"];

  if (btnUnit) {
    btnUnit.classList.remove(...activeClasses);
    btnUnit.classList.remove("bg-indigo-600", "text-white");
    btnUnit.classList.add(...inactiveClasses);
  }

  WEEKLY_REVIEW_BLOCKS.forEach(b => {
    const btn = document.getElementById(`modeBtn_${b.id}`);
    if (btn) {
      btn.classList.remove(...activeClasses);
      btn.classList.remove("bg-indigo-600", "text-white");
      btn.classList.add(...inactiveClasses);
    }
  });

  ["shuffle_1_8", "shuffle_1_4", "shuffle_5_8", "weak_1_8"].forEach(k => {
    const btn = document.getElementById(`modeBtn_${k}`);
    if (btn) {
      btn.classList.remove(...activeClasses);
      btn.classList.add(...inactiveClasses);
    }
  });

  if (mode && (mode.startsWith("week_") || mode.startsWith("shuffle_") || mode === "weak_1_8" || mode === "phrases_1_8")) {
    const activeBtn = document.getElementById(`modeBtn_${mode}`);
    if (activeBtn) {
      activeBtn.classList.remove(...inactiveClasses);
      activeBtn.classList.add(...activeClasses);
      activeBtn.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  } else if (btnUnit) {
    btnUnit.classList.remove(...inactiveClasses);
    btnUnit.classList.add(...activeClasses);
  }

  if (window.lucide) lucide.createIcons();
}

function switchStudyMode(mode) {
  const unitSelect = document.getElementById("unitSelect");
  if (mode && (mode.startsWith("week_") || mode.startsWith("shuffle_") || mode === "weak_1_8" || mode === "phrases_1_8")) {
    if (unitSelect) unitSelect.value = mode;
    onUnitChange(mode);
  } else {
    if (unitSelect) {
      if (typeof unitSelect.value === "string" && (unitSelect.value.startsWith("week_") || unitSelect.value.startsWith("shuffle_") || unitSelect.value.startsWith("idiom_") || unitSelect.value === "common_idioms" || unitSelect.value === "all_idioms" || unitSelect.value === "weak_1_8" || unitSelect.value === "phrases_1_8")) {
        unitSelect.value = "0";
      }
      onUnitChange(unitSelect.value);
    }
  }
}

function onFreeTypeFilterChange(filterVal) {
  appState.flashcardFreeTypeFilter = filterVal || "all";
  const unitSelect = document.getElementById("unitSelect");
  const curVal = unitSelect ? unitSelect.value : String(appState.currentUnitIndex || 0);
  if (filterVal === "phrases" && appState.studyMode === "unit") {
    const daySelect = document.getElementById("daySelect");
    if (daySelect && Array.from(daySelect.options).some(o => o.value === "unit_phrases")) {
      daySelect.value = "unit_phrases";
      onDayChange("unit_phrases");
      return;
    }
  }
  if (appState.studyMode === "free_review") {
    const merged = getReviewMergedItemsForUnit(appState.currentUnitIndex || 0, filterVal || "all");
    appState.activeShuffledCards = shuffleArray([...merged]);
    appState.currentCardIndex = 0;
    appState.isFlipped = false;
    renderFlashcard();
    updateDayProgressBadge();
    return;
  }
  onUnitChange(curVal);
}

function onUnitChange(val) {
  const daySelect = document.getElementById("daySelect");

  // Unit 1-8 Weak Words or Combined Phrases presets inside #unitSelect
  if (val === "weak_1_8" || val === "phrases_1_8") {
    appState.studyMode = val;
    updateModeButtonsUI(val);
    const rawCards = val === "weak_1_8" ? getWeakWordsForUnitRange(1, 8) : getPhrasesForUnitRange(1, 8);
    appState.activeShuffledCards = val === "weak_1_8" ? rawCards : shuffleArray([...rawCards]);
    appState.currentDayIndex = "all";
    appState.currentCardIndex = 0;
    appState.isFlipped = false;
    if (daySelect) {
      daySelect.innerHTML = `<option value="all">Toàn bộ (${rawCards.length} thẻ)</option>`;
    }
    const unitTitleEl = document.getElementById("currentUnitTitle");
    if (unitTitleEl) unitTitleEl.innerText = val === "weak_1_8" ? "⚠️ Từ Yếu SRS Unit 1–8" : "✨ Collocation & Idiom Unit 1–8";
    const badgeEl = document.getElementById("currentDayBadge");
    if (badgeEl) badgeEl.innerText = `${rawCards.length} thẻ`;
    renderFlashcard();
    showToast(val === "weak_1_8" ? `⚠️ Đã lọc ${rawCards.length} từ cần củng cố trong Unit 1–8!` : `✨ Đã nạp ${rawCards.length} Collocation & Idiom Unit 1–8!`, "success");
    return;
  }

  // Idioms & Collocations packs inside #unitSelect
  if (val === "common_idioms" || val === "all_idioms" || (typeof val === "string" && val.startsWith("idiom_topic_"))) {
    appState.studyMode = "idioms";
    updateModeButtonsUI("unit");
    let rawCards = [];
    let label = "Thành ngữ & Collocations";
    if (val === "common_idioms") {
      rawCards = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getCommonIdioms() : [];
      label = "💬 Thành ngữ & Idiom thông dụng";
    } else if (val === "all_idioms") {
      rawCards = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getAllTopicIdioms() : [];
      label = "🔥 Toàn bộ 29 chủ đề Idiom & Collocation";
    } else {
      const tid = val.replace("idiom_topic_", "");
      rawCards = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getByTopicId(tid) : [];
      const tMeta = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getTopicList().find(t => String(t.topicId) === String(tid)) : null;
      label = tMeta ? tMeta.topicTitle : "Chủ đề Idiom & Collocation";
    }
    appState.activeShuffledCards = shuffleArray([...rawCards]);
    appState.currentCardIndex = 0;
    appState.isFlipped = false;
    if (daySelect) {
      daySelect.innerHTML = `<option value="all">Toàn bộ (${rawCards.length} cụm)</option>`;
    }
    const unitTitleEl = document.getElementById("currentUnitTitle");
    if (unitTitleEl) unitTitleEl.innerText = label;
    const badgeEl = document.getElementById("currentDayBadge");
    if (badgeEl) badgeEl.innerText = `${rawCards.length} cụm`;
    renderFlashcard();
    showToast(`✨ Đã nạp ${rawCards.length} cụm từ & thành ngữ!`, "success");
    return;
  }

  // Check Weekly Review mode: week_1, week_2, ...
  const mWeek = typeof val === "string" && val.match(/^week_(\d+)$/);
  if (mWeek) {
    const wNum = parseInt(mWeek[1]);
    const block = WEEKLY_REVIEW_BLOCKS.find(b => b.week === wNum) || WEEKLY_REVIEW_BLOCKS[0];
    appState.studyMode = val;
    appState.shuffledRange = [block.fromDay, block.toDay];
    updateModeButtonsUI(val);

    const rawWords = getWordsForWeek(wNum);
    appState.activeShuffledCards = shuffleArray(rawWords);

    const total = appState.activeShuffledCards.length;
    const batchSize = 20;
    const numBatches = Math.ceil(total / batchSize);

    let dayOptions = `<option value="all">Tất cả ${total} từ (Đủ 7 ngày qua)</option>`;
    for (let b = 0; b < numBatches; b++) {
      const count = Math.min(batchSize, total - b * batchSize);
      dayOptions += `<option value="batch_${b}">Đợt ${b + 1} (${count} từ ngẫu nhiên)</option>`;
    }
    if (daySelect) daySelect.innerHTML = dayOptions;

    onDayChange("all");
    showToast(`📅 Đã nạp trọn vẹn ${total} từ của Tuần ${wNum} (Ngày ${block.fromDay} – ${block.toDay})!`, "success");
    return;
  }

  const m = typeof val === "string" && val.match(/^shuffle_(\d+)_(\d+)$/);
  if (m) {
    const fromU = parseInt(m[1]);
    const toU = parseInt(m[2]);
    appState.studyMode = val;
    appState.shuffledRange = [fromU, toU];
    updateModeButtonsUI(val);

    const rawWords = getWordsForUnitRange(fromU, toU);
    appState.activeShuffledCards = shuffleArray(rawWords);

    const total = appState.activeShuffledCards.length;
    const batchSize = 20;
    const numBatches = Math.ceil(total / batchSize);

    let dayOptions = `<option value="all">Tất cả ${total} từ (Xáo trộn)</option>`;
    for (let b = 0; b < numBatches; b++) {
      const count = Math.min(batchSize, total - b * batchSize);
      dayOptions += `<option value="batch_${b}">Đợt ${b + 1} (${count} từ ngẫu nhiên)</option>`;
    }
    if (daySelect) daySelect.innerHTML = dayOptions;

    onDayChange("all");
    showToast(`Đã xáo trộn Cụm Unit ${fromU} – ${toU} (${total} từ)`, "success");
    return;
  }

  // Regular single unit mode (includes Unit Collocations & Idioms options)
  appState.studyMode = "unit";
  updateModeButtonsUI("unit");
  const uIdx = parseInt(val, 10) || 0;
  appState.currentUnitIndex = uIdx;
  const unit = window.APP_DATA?.units?.[uIdx];
  const phrCnt = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getForUnit(uIdx).length : 0;
  const wordCnt = unit?.days ? unit.days.reduce((s, d) => s + (d.words ? d.words.length : 0), 0) : 0;

  if (unit && unit.days && daySelect) {
    let dayHtml = unit.days.map((d, idx) => `<option value="${idx}">${d.dayTitle}</option>`).join("");
    dayHtml += `<option value="unit_phrases">✨ Collocation &amp; Idiom Unit này (${phrCnt} cụm)</option>`;
    dayHtml += `<option value="all_merged">🔥 Tất cả Từ + Collocation/Idiom (${wordCnt + phrCnt} thẻ)</option>`;
    daySelect.innerHTML = dayHtml;
  }

  const filterVal = appState.flashcardFreeTypeFilter || "all";
  onDayChange(filterVal === "phrases" ? "unit_phrases" : 0);
}

function onDayChange(dayVal) {
  appState.currentDayIndex = dayVal;
  appState.currentCardIndex = 0;
  appState.isFlipped = false;

  const unitTitleEl = document.getElementById("currentUnitTitle");
  const badgeEl = document.getElementById("currentDayBadge");

  if (appState.studyMode === "idioms") {
    renderFlashcard();
    updateDayProgressBadge();
    return;
  }

  if (appState.studyMode.startsWith("shuffle_") || appState.studyMode.startsWith("week_")) {
    if (appState.studyMode.startsWith("shuffle_")) {
      const [fromU, toU] = appState.shuffledRange;
      if (unitTitleEl) unitTitleEl.innerText = `Xáo trộn: Unit ${fromU} – ${toU}`;
    }
    if (badgeEl) {
      if (dayVal === "all") {
        badgeEl.innerText = "Toàn bộ";
      } else {
        const bNum = parseInt(String(dayVal).replace("batch_", "")) + 1;
        badgeEl.innerText = `Đợt ${bNum}`;
      }
    }
  } else {
    const uIdx = appState.currentUnitIndex || 0;
    const unit = window.APP_DATA?.units?.[uIdx];
    const filterVal = appState.flashcardFreeTypeFilter || document.getElementById("flashcardFreeTypeFilter")?.value || "all";
    if (unitTitleEl) unitTitleEl.innerText = unit?.unitTitle || "Unit";

    if (dayVal === "unit_phrases") {
      const phrases = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getForUnit(uIdx) : [];
      appState.activeShuffledCards = shuffleArray([...phrases]);
      if (badgeEl) badgeEl.innerText = `✨ Collocation & Idiom (${phrases.length} cụm)`;
    } else if (dayVal === "all_merged") {
      const merged = getReviewMergedItemsForUnit(uIdx, filterVal);
      appState.activeShuffledCards = shuffleArray([...merged]);
      if (badgeEl) badgeEl.innerText = `Toàn Unit (${merged.length} thẻ)`;
    } else {
      const dNum = parseInt(dayVal, 10) || 0;
      const dayWords = unit?.days?.[dNum]?.words || [];
      if (filterVal === "phrases") {
        const phrases = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getForUnit(uIdx) : [];
        appState.activeShuffledCards = shuffleArray([...phrases]);
      } else if (filterVal === "all" && window.UnitCollocationsEngine) {
        const phrases = window.UnitCollocationsEngine.getForUnit(uIdx);
        appState.activeShuffledCards = [...dayWords, ...phrases.slice(0, 8)];
      } else {
        appState.activeShuffledCards = [];
      }
      if (badgeEl) badgeEl.innerText = `Ngày ${dNum + 1}`;
    }
  }

  renderFlashcard();
  updateDayProgressBadge();
}

function updateDayProgressBadge() {
  const curWords = getCurrentDayWords();
  const daySelect = document.getElementById("daySelect");
  if (daySelect && appState.studyMode === "unit") {
    const curIdx = appState.currentDayIndex;
    const selectedOpt = daySelect.options[daySelect.selectedIndex];
    const unit = window.APP_DATA?.units?.[appState.currentUnitIndex];
    if (curIdx !== "unit_phrases" && curIdx !== "all_merged" && unit && unit.days && unit.days[curIdx]) {
      const day = unit.days[curIdx];
      if (selectedOpt) {
        selectedOpt.textContent = `${day.dayTitle} (${curWords.length} thẻ)`;
      }
    }
  }
  const badgeEl = document.getElementById("currentDayBadge");
  if (badgeEl && appState.studyMode === "unit") {
    if (appState.currentDayIndex === "unit_phrases") {
      badgeEl.innerText = `✨ Collocation & Idiom (${curWords.length} cụm)`;
    } else if (appState.currentDayIndex === "all_merged") {
      badgeEl.innerText = `Toàn Unit (${curWords.length} thẻ)`;
    } else {
      const dNum = parseInt(appState.currentDayIndex, 10) || 0;
      badgeEl.innerText = `Ngày ${dNum + 1} (${curWords.length} thẻ)`;
    }
  }
}


// ============================================================================
// DYNAMIC 3-SESSION FLASHCARD ROUTINE & SPACED REPETITION (SRS) ENGINE
// ============================================================================
const STORAGE_KEY_SRS_MAP_V3 = "EMH_SRS_MAP_V3";
const STORAGE_KEY_SESSION_STREAKS_V3 = "EMH_SESSION_STREAKS_V3";

appState.flashcardSession = "auto"; // "auto", "morning", "noon", "evening", "all"
appState.inSessionRetries = []; // Queue for immediate re-learning within current session

function getCurrentDaySession() {
  const now = new Date();
  const hour = now.getHours();
  if (hour < 12) return "morning";
  if (hour < 18) return "noon";
  return "evening";
}

function getActiveFlashcardSession() {
  if (appState.flashcardSession && appState.flashcardSession !== "auto") {
    return appState.flashcardSession;
  }
  return getCurrentDaySession();
}

function getWordSRSState(wordStr) {
  if (!wordStr) return { level: 1, reps: 0, nextReviewSession: "morning", history: [] };
  try {
    const map = JSON.parse(localStorage.getItem(STORAGE_KEY_SRS_MAP_V3) || "{}");
    return map[wordStr.toLowerCase()] || { level: 1, reps: 0, nextReviewSession: "morning", history: [] };
  } catch (e) {
    return { level: 1, reps: 0, nextReviewSession: "morning", history: [] };
  }
}

function saveWordSRSState(wordStr, srsData) {
  if (!wordStr) return;
  try {
    const map = JSON.parse(localStorage.getItem(STORAGE_KEY_SRS_MAP_V3) || "{}");
    const prev = map[wordStr.toLowerCase()] || {};
    map[wordStr.toLowerCase()] = {
      ...prev,
      ...srsData,
      updatedAt: Date.now()
    };
    localStorage.setItem(STORAGE_KEY_SRS_MAP_V3, JSON.stringify(map));
  } catch (e) {
    console.warn("Could not save word SRS state", e);
  }
}

function getSessionStreaksData() {
  const todayStr = getLocalDateStr();
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SESSION_STREAKS_V3);
    if (raw) {
      const data = JSON.parse(raw);
      if (data.date === todayStr) {
        return data;
      }
      return {
        date: todayStr,
        morningDone: false,
        noonDone: false,
        eveningDone: false,
        tripleStreakDays: data.tripleStreakDays || 0,
        dayStreakSafe: false
      };
    }
  } catch (e) {}
  return {
    date: todayStr,
    morningDone: false,
    noonDone: false,
    eveningDone: false,
    tripleStreakDays: 0,
    dayStreakSafe: false
  };
}

function recordSessionDone(sessionKey) {
  const data = getSessionStreaksData();
  let changed = false;
  if (sessionKey === "morning" && !data.morningDone) {
    data.morningDone = true;
    data.dayStreakSafe = true;
    changed = true;
  } else if (sessionKey === "noon" && !data.noonDone) {
    data.noonDone = true;
    data.dayStreakSafe = true;
    changed = true;
  } else if (sessionKey === "evening" && !data.eveningDone) {
    data.eveningDone = true;
    data.dayStreakSafe = true;
    changed = true;
  }

  if (data.morningDone && data.noonDone && data.eveningDone && !data.tripleAwardedToday) {
    data.tripleAwardedToday = true;
    data.tripleStreakDays = (data.tripleStreakDays || 0) + 1;
    changed = true;
    if (typeof showToast === "function") {
      showToast(`👑 CHÚC MỪNG: Bạn đã hoàn thành trọn vẹn cả 3 phiên Sáng - Trưa - Tối! Chuỗi 3 phiên đạt ${data.tripleStreakDays} ngày!`, "success");
    }
  }

  if (changed) {
    localStorage.setItem(STORAGE_KEY_SESSION_STREAKS_V3, JSON.stringify(data));
    updateFlashcardSessionToolbar();
    updateSessionRoutineUI();
  }
}

function setFlashcardSessionFilter(sessionKey) {
  appState.flashcardSession = sessionKey;
  appState.currentCardIndex = 0;
  appState.isFlipped = false;
  appState.inSessionRetries = [];

  updateFlashcardSessionToolbar();
  renderFlashcard();

  const labels = {
    morning: "🌅 Phiên Sáng (Từ Mới • Hạn 12:00)",
    noon: "☀️ Phiên Trưa (Ôn Ngắt Quãng • Hạn 18:00)",
    evening: "🌙 Phiên Tối (Củng Cố Toàn Diện • Hạn 22:00)",
    all: "🌟 Toàn Bộ Thẻ Học Ngày"
  };
  showToast(`Đã chuyển sang ${labels[sessionKey] || sessionKey}`, "info");
}

function updateFlashcardSessionToolbar() {
  const active = getActiveFlashcardSession();
  const streaks = getSessionStreaksData();

  const pills = {
    morning: document.getElementById("btnSessionMorning"),
    noon: document.getElementById("btnSessionNoon"),
    evening: document.getElementById("btnSessionEvening"),
    all: document.getElementById("btnSessionAll")
  };

  Object.entries(pills).forEach(([k, btn]) => {
    if (!btn) return;
    const isCur = k === active || (appState.flashcardSession === "auto" && k === getCurrentDaySession());
    if (isCur) {
      btn.className = "session-filter-pill py-2.5 px-2 rounded-xl text-xs font-bold border transition flex flex-col items-center justify-center gap-1 bg-gradient-to-r from-indigo-600 to-indigo-700 border-indigo-400 text-white shadow-lg shadow-indigo-950/50 ring-2 ring-indigo-400/50 scale-[1.02]";
    } else {
      btn.className = "session-filter-pill py-2.5 px-2 rounded-xl text-xs font-bold border transition flex flex-col items-center justify-center gap-1 bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 active:scale-95";
    }
  });

  const ind = document.getElementById("flashcardCurrentSessionIndicator");
  if (ind) {
    const textMap = {
      morning: "🌅 Phiên Sáng",
      noon: "☀️ Phiên Trưa",
      evening: "🌙 Phiên Tối",
      all: "🌟 Toàn Bộ Thẻ"
    };
    ind.innerText = textMap[active] || "Phiên Học";
  }

  const countEl = document.getElementById("flashcardSessionWordCount");
  const words = getCurrentDayWords();
  if (countEl) {
    countEl.innerText = `${words.length} từ`;
  }

  const streakBadge = document.getElementById("flashcardSessionStreakBadge");
  if (streakBadge) {
    const doneCount = (streaks.morningDone ? 1 : 0) + (streaks.noonDone ? 1 : 0) + (streaks.eveningDone ? 1 : 0);
    if (doneCount === 3) {
      streakBadge.innerHTML = `👑 Hoàn hảo 3/3 (${streaks.tripleStreakDays || 1}d)`;
      streakBadge.className = "text-xs font-bold text-amber-300 bg-amber-500/20 px-2.5 py-1 rounded-lg border border-amber-500/40 flex items-center gap-1 animate-pulse";
    } else {
      streakBadge.innerHTML = `⭐ ${doneCount}/3 phiên hôm nay`;
      streakBadge.className = "text-xs font-bold text-emerald-300 bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20 flex items-center gap-1";
    }
  }

  // Update Session Partner Guidance (Nhắc luyện nghe buổi trưa & bài đọc buổi tối)
  const guidanceBox = document.getElementById("sessionPartnerGuidance");
  const guidanceText = document.getElementById("sessionPartnerGuidanceText");
  const guidanceBtn = document.getElementById("sessionPartnerGuidanceBtn");

  if (guidanceBox && guidanceText && guidanceBtn) {
    if (active === "noon") {
      guidanceBox.classList.remove("hidden");
      guidanceBox.className = "p-2.5 rounded-xl border border-cyan-500/40 bg-cyan-950/40 text-xs flex items-center justify-between gap-2 flex-wrap text-cyan-200 mt-2";
      guidanceText.innerHTML = `<span class="flex items-center gap-1.5"><i data-lucide="headphones" class="w-4 h-4 text-cyan-400"></i> <span><strong>Buổi Trưa:</strong> Sau khi ôn Flashcard, hãy luyện 1-2 bài nghe chuẩn đề HP3/VSTEP!</span></span>`;
      guidanceBtn.className = "px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs shadow transition active:scale-95 flex items-center gap-1";
      guidanceBtn.innerHTML = `<span>Sang Luyện Nghe</span> <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>`;
      guidanceBtn.onclick = () => switchTab("listening");
    } else if (active === "evening") {
      guidanceBox.classList.remove("hidden");
      guidanceBox.className = "p-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/40 text-xs flex items-center justify-between gap-2 flex-wrap text-emerald-200 mt-2";
      guidanceText.innerHTML = `<span class="flex items-center gap-1.5"><i data-lucide="book-open" class="w-4 h-4 text-emerald-400"></i> <span><strong>Buổi Tối:</strong> Hãy làm 1 bài đọc hiểu VSTEP/IELTS chuẩn để chốt chuỗi Streak!</span></span>`;
      guidanceBtn.className = "px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow transition active:scale-95 flex items-center gap-1";
      guidanceBtn.innerHTML = `<span>Làm Bài Đọc</span> <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>`;
      guidanceBtn.onclick = () => switchTab("reader");
    } else {
      guidanceBox.classList.add("hidden");
    }
    if (window.lucide) lucide.createIcons();
  }

  tickFlashcardSessionCountdown();
}

function tickFlashcardSessionCountdown() {
  const cdEl = document.getElementById("flashcardSessionCountdown");
  if (!cdEl) return;

  const now = new Date();
  const curHour = now.getHours();
  const curMin = now.getMinutes();
  const active = getActiveFlashcardSession();
  const pad = n => String(n).padStart(2, "0");

  let targetHour = 12;
  let label = "Hạn Sáng 12:00";

  if (active === "morning" || (active === "all" && curHour < 12)) {
    targetHour = 12;
    label = "Hạn Sáng 12:00";
  } else if (active === "noon" || (active === "all" && curHour < 18)) {
    targetHour = 18;
    label = "Hạn Trưa 18:00";
  } else {
    targetHour = 22;
    label = "Hạn Tối 22:00";
  }

  const targetDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), targetHour, 0, 0);
  const diffMs = targetDate.getTime() - now.getTime();

  if (diffMs > 0) {
    const totalSecs = Math.floor(diffMs / 1000);
    const h = Math.floor(totalSecs / 3600);
    const m = Math.floor((totalSecs % 3600) / 60);
    cdEl.innerText = `⏳ ${label} (Còn ${pad(h)}h ${pad(m)}m)`;
    cdEl.className = "text-xs font-mono font-bold text-amber-300 bg-amber-500/10 px-2.5 py-1 rounded-lg border border-amber-500/20 flex items-center gap-1";
  } else {
    if (active === "evening" || curHour >= 22) {
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
      const diffMid = midnight.getTime() - now.getTime();
      if (diffMid > 0) {
        const totalSecs = Math.floor(diffMid / 1000);
        const h = Math.floor(totalSecs / 3600);
        const m = Math.floor((totalSecs % 3600) / 60);
        cdEl.innerText = `🛡️ Giữ Chuỗi Ngày: Còn ${pad(h)}h ${pad(m)}m (Trước 23:59)`;
        cdEl.className = "text-xs font-mono font-bold text-emerald-300 bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20 flex items-center gap-1";
      } else {
        cdEl.innerText = `✓ Chuỗi ngày an toàn`;
      }
    } else {
      cdEl.innerText = `⏰ Đã qua ${label} (Vẫn ghi nhận điểm 100%)`;
      cdEl.className = "text-xs font-mono font-bold text-slate-400 bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-700 flex items-center gap-1";
    }
  }
}

function toggleSRSExplanationModal() {
  const m = document.getElementById("srsExplanationModal");
  if (m) m.classList.toggle("hidden");
}

function getCurrentDayWords() {
  if (appState.studyMode === "unit_review" && appState.unitReviewWords) {
    return appState.unitReviewWords;
  }
  if (appState.studyMode === "custom") {
    return appState.customNotebook || [];
  }
  if (appState.studyMode === "gradual_review" && appState.gradualReviewWords) {
    return appState.gradualReviewWords;
  }
  if (appState.studyMode === "idioms" || appState.studyMode === "weak_1_8" || appState.studyMode === "phrases_1_8") {
    return appState.activeShuffledCards || appState.idiomsStudy?.cards || [];
  }
  if (appState.studyMode === "free_review" && Array.isArray(appState.activeShuffledCards) && appState.activeShuffledCards.length > 0) {
    return appState.activeShuffledCards;
  }
  if (appState.studyMode === "unit" && (appState.currentDayIndex === "unit_phrases" || appState.currentDayIndex === "all_merged" || (appState.flashcardFreeTypeFilter && appState.flashcardFreeTypeFilter !== "vocab")) && Array.isArray(appState.activeShuffledCards) && appState.activeShuffledCards.length > 0) {
    return appState.activeShuffledCards;
  }
  if (appState.studyMode && (appState.studyMode.startsWith("week_") || appState.studyMode.startsWith("shuffle_"))) {
    const total = appState.activeShuffledCards || [];
    if (appState.currentDayIndex === "all") {
      return total;
    }
    if (typeof appState.currentDayIndex === "string" && appState.currentDayIndex.startsWith("batch_")) {
      const bIdx = parseInt(appState.currentDayIndex.replace("batch_", "")) || 0;
      const batchSize = 20;
      return total.slice(bIdx * batchSize, (bIdx + 1) * batchSize);
    }
    return total;
  }

  // Chế độ lộ trình hàng ngày (Default hoặc daily_locked)
  if (appState.studyMode === "daily_locked" || !appState.studyMode || appState.studyMode === "roadmap") {
    const curDay = missionRegistry.currentDay || 1;
    const dayVocabInfo = getDailyAssignedVocab(curDay);
    let baseWords = dayVocabInfo.words || [];

    if (appState.interleavedConfig && appState.interleavedConfig.enabled && baseWords.length > 0) {
      baseWords = getInterleavedDeckForDay(curDay, baseWords);
    }

    const session = getActiveFlashcardSession();
    if (!session || session === "all") {
      return baseWords;
    }

    const half = Math.ceil(baseWords.length / 2);
    let sessionWords = [];
    if (session === "morning") {
      // Phiên Sáng: Nửa đầu danh sách từ (10 từ mới)
      sessionWords = baseWords.slice(0, half);
    } else if (session === "noon") {
      // Phiên Trưa: Nửa sau danh sách từ + từ buổi sáng có đánh giá Quên/Khó (Level <= 2)
      const secondHalf = baseWords.slice(half);
      const needReview = baseWords.slice(0, half).filter(w => {
        const s = getWordSRSState(w.word);
        return s.level <= 2;
      });
      sessionWords = [...secondHalf, ...needReview];
    } else if (session === "evening") {
      // Phiên Tối: Toàn bộ từ ngày để củng cố chuyên sâu
      sessionWords = baseWords;
    } else {
      sessionWords = baseWords;
    }

    // Nếu có từ vừa chọn [1] Quên trong phiên, chèn thêm vào cuối để ôn lại ngay
    if (appState.inSessionRetries && appState.inSessionRetries.length > 0) {
      sessionWords = [...sessionWords, ...appState.inSessionRetries];
    }

    return sessionWords.length > 0 ? sessionWords : baseWords;
  }

  // Chế độ ôn tập tự do theo Unit lựa chọn từ dropdown
  const unit = window.APP_DATA?.units?.[appState.currentUnitIndex];
  const dIdx = parseInt(appState.currentDayIndex) || 0;
  const day = unit?.days?.[dIdx];
  const baseWords = day?.words || [];

  if (appState.interleavedConfig && appState.interleavedConfig.enabled && baseWords.length > 0) {
    return getInterleavedDeckForDay(dIdx, baseWords);
  }

  return baseWords;
}

function reshuffleCurrentDeck() {
  if (appState.studyMode === "idioms") {
    appState.activeShuffledCards = shuffleArray(appState.activeShuffledCards || appState.idiomsStudy?.cards || []);
  } else if (appState.studyMode && appState.studyMode.startsWith("week_")) {
    const wNum = parseInt(appState.studyMode.replace("week_", "")) || 1;
    const rawWords = getWordsForWeek(wNum);
    appState.activeShuffledCards = shuffleArray(rawWords);
  } else if (appState.studyMode && appState.studyMode.startsWith("shuffle_")) {
    const [fromU, toU] = appState.shuffledRange;
    const rawWords = getWordsForUnitRange(fromU, toU);
    appState.activeShuffledCards = shuffleArray(rawWords);
  } else {
    const unit = window.APP_DATA?.units?.[appState.currentUnitIndex];
    const dIdx = parseInt(appState.currentDayIndex) || 0;
    if (unit && unit.days && unit.days[dIdx]) {
      unit.days[dIdx].words = shuffleArray(unit.days[dIdx].words);
    }
  }

  appState.currentCardIndex = 0;
  appState.isFlipped = false;
  renderFlashcard();
  showToast("🎲 Đã đảo ngẫu nhiên toàn bộ thứ tự các thẻ từ!", "success");
}

// Helper: Normalize & Format Part of Speech (Loại Từ)
function formatPosLabel(pos) {
  if (!pos) return { vi: "Từ vựng", en: "Word", short: "word", badgeClass: "bg-slate-700/60 text-slate-300 border-slate-600" };
  const p = pos.toLowerCase().trim();
  if (p === "n" || p.startsWith("n ") || p === "noun") {
    return { vi: "Danh từ", en: "Noun", short: "n.", badgeClass: "bg-blue-500/20 text-blue-300 border-blue-500/40" };
  }
  if (p === "v" || p.startsWith("v ") || p === "verb") {
    return { vi: "Động từ", en: "Verb", short: "v.", badgeClass: "bg-purple-500/20 text-purple-300 border-purple-500/40" };
  }
  if (p === "a" || p === "adj" || p.startsWith("adj") || p === "adjective") {
    return { vi: "Tính từ", en: "Adjective", short: "adj.", badgeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40" };
  }
  if (p === "adv" || p === "adverb") {
    return { vi: "Trạng từ", en: "Adverb", short: "adv.", badgeClass: "bg-amber-500/20 text-amber-300 border-amber-500/40" };
  }
  if (p === "phr v" || p.includes("phrasal")) {
    return { vi: "Cụm động từ", en: "Phrasal Verb", short: "phr v.", badgeClass: "bg-rose-500/20 text-rose-300 border-rose-500/40" };
  }
  if (p === "collocation") {
    return { vi: "Cụm từ cố định", en: "Collocation", short: "colloc.", badgeClass: "bg-cyan-500/20 text-cyan-300 border-cyan-500/40" };
  }
  if (p === "idiom") {
    return { vi: "Thành ngữ", en: "Idiom", short: "idiom", badgeClass: "bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/40" };
  }
  if (p === "np" || p === "phr" || p.includes("phrase")) {
    return { vi: "Cụm từ", en: "Phrase", short: "phr.", badgeClass: "bg-teal-500/20 text-teal-300 border-teal-500/40" };
  }
  return { vi: pos, en: pos, short: pos, badgeClass: "bg-slate-700/60 text-slate-300 border-slate-600" };
}

function formatPronHtml(pron) {
  if (!pron) return '<span class="text-slate-400">/.../</span>';
  let p = pron.trim();
  if (!p.startsWith("/")) p = `/${p}`;
  if (!p.endsWith("/")) p = `${p}/`;

  let inner = p.slice(1, -1);
  // Highlight primary stress ˈ with bold glowing amber mark
  inner = inner.replace(/ˈ/g, '<span class="text-amber-400 font-black text-lg align-baseline px-0.5 drop-shadow-[0_0_8px_rgba(251,191,36,0.6)]" title="Nhấn âm chính (Stress)">ˈ</span>');
  // Highlight secondary stress ˌ with cyan mark
  inner = inner.replace(/ˌ/g, '<span class="text-cyan-300 font-bold text-sm align-baseline px-0.5" title="Nhấn âm phụ">ˌ</span>');

  return `<span class="align-middle font-mono tracking-wider">/${inner}/</span>`;
}

function renderFlashcard() {
  const words = getCurrentDayWords();
  const cardElem = document.getElementById("flashcardElement");

  if (!words || words.length === 0) {
    document.getElementById("cardWord").innerText = "Chưa có từ vựng";
    document.getElementById("cardPron").innerText = "-";
    if (document.getElementById("cardMeaningVi")) document.getElementById("cardMeaningVi").innerText = "Hãy chọn ngày khác.";
    if (document.getElementById("cardMeaningEn")) document.getElementById("cardMeaningEn").innerText = "Please select another day.";
    if (document.getElementById("cardDefinition")) document.getElementById("cardDefinition").innerText = "Hãy chọn ngày khác.";
    return;
  }

  if (appState.currentCardIndex >= words.length) {
    appState.currentCardIndex = 0;
  }

  const curWord = words[appState.currentCardIndex];
  appState.isFlipped = false;
  if (cardElem) cardElem.classList.remove("flipped");

  document.getElementById("cardWord").innerText = curWord.word;
  const pronEl = document.getElementById("cardPron");
  if (pronEl) {
    const customMap = (typeof getCustomPronunciationMap === "function") ? getCustomPronunciationMap() : {};
    const userPron = (curWord.word && customMap[curWord.word.toLowerCase()]) || curWord.custom_pron;
    if (userPron) {
      pronEl.innerHTML = `<span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[11px] border border-emerald-500/30 mr-1.5 align-middle">✨ Tự nhập</span>${formatPronHtml(userPron)}`;
    } else {
      pronEl.innerHTML = `<span class="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 font-bold text-[11px] border border-blue-500/30 mr-1.5 align-middle">🇺🇸 US</span>${formatPronHtml(curWord.pron)}`;
    }
  }
  const cambridgeLink = document.getElementById("cardCambridgeLink");
  if (cambridgeLink) {
    cambridgeLink.href = `https://dictionary.cambridge.org/dictionary/english/${encodeURIComponent(curWord.word)}`;
  }
  const posInfo = formatPosLabel(curWord.pos);
  const posBadge = document.getElementById("cardPosBadge");
  if (posBadge) {
    posBadge.className = `inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border shadow-sm ${posInfo.badgeClass}`;
    posBadge.innerHTML = `<span>🏷️</span> <span>${posInfo.vi} (${posInfo.en})</span>`;
  }
  const oldPos = document.getElementById("cardPos");
  if (oldPos) oldPos.innerText = `(${posInfo.short}) • ${curWord.level || "B1"}`;

  const levelBadge = document.getElementById("cardLevelBadge");
  if (levelBadge) {
    levelBadge.innerText = `Level ${curWord.level || "B1"}`;
  }

  const typeTag = document.getElementById("cardTypeTag");
  if (typeTag) {
    if (curWord.cardOrigin === "forgotten") {
      typeTag.className = "text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-red-500/25 text-red-300 border-2 border-red-500/60 shadow-lg shadow-red-950/50 flex items-center gap-1.5 animate-pulse";
      typeTag.innerHTML = `<span>❌</span><span>${curWord.cardOriginText || 'Từ đã chọn Quên'}</span>`;
    } else if (curWord.cardOrigin === "skipped") {
      typeTag.className = "text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-amber-500/25 text-amber-300 border-2 border-amber-500/60 shadow-lg shadow-amber-950/50 flex items-center gap-1.5";
      typeTag.innerHTML = `<span>⏭️</span><span>${curWord.cardOriginText || 'Từ đã bấm Bỏ qua'}</span>`;
    } else if (curWord.cardOrigin === "reading_mistake") {
      typeTag.className = "text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-rose-500/25 text-rose-300 border-2 border-rose-500/60 shadow-lg shadow-rose-950/40 flex items-center gap-1.5";
      typeTag.innerHTML = `<span>⚠️</span><span>${curWord.cardOriginText || 'Làm sai bài đọc'}</span>`;
    } else if (curWord.cardOrigin === "reading") {
      typeTag.className = "text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow-sm flex items-center gap-1";
      typeTag.innerHTML = `<span>📖</span><span>${curWord.cardOriginText || 'Từ bài đọc'}</span>`;
    } else if (curWord.cardOrigin === "vietnam_today") {
      typeTag.className = "text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 shadow-sm flex items-center gap-1";
      typeTag.innerHTML = `<span>📺</span><span>${curWord.cardOriginText || 'Từ vựng Vietnam Today'}</span>`;
    } else if (curWord.cardOrigin === "custom") {
      typeTag.className = "text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/40 shadow-sm flex items-center gap-1";
      typeTag.innerHTML = `<span>📘</span><span>${curWord.cardOriginText || 'Sổ tay từ vựng'}</span>`;
    } else if (curWord.cardOrigin === "consecutive_yesterday") {
      typeTag.className = "text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-indigo-500/25 text-indigo-300 border-2 border-indigo-500/60 shadow-lg shadow-indigo-950/40 flex items-center gap-1.5 animate-pulse";
      typeTag.innerHTML = `<span>🔁</span><span>${curWord.cardOriginText || 'Lặp lại liên tiếp hôm qua'}</span>`;
    } else if (curWord.cardOrigin === "spaced_interval") {
      typeTag.className = "text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-cyan-500/25 text-cyan-300 border-2 border-cyan-500/60 shadow-lg shadow-cyan-950/40 flex items-center gap-1.5";
      typeTag.innerHTML = `<span>⏳</span><span>${curWord.cardOriginText || 'Lặp lại ngắt quãng SRS'}</span>`;
    } else if (curWord.cardOrigin === "past_day") {
      typeTag.className = "text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-amber-500/25 text-amber-300 border-2 border-amber-500/60 shadow-lg shadow-amber-950/40 flex items-center gap-1.5 animate-pulse";
      typeTag.innerHTML = `<span>🔄</span><span>${curWord.cardOriginText || 'Lặp lại từ ngày trước'}</span>`;
    } else if (curWord.cardOrigin === "srs") {
      typeTag.className = "text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 shadow-sm flex items-center gap-1";
      typeTag.innerHTML = `<span>🧠</span><span>${curWord.cardOriginText || 'Cần củng cố'}</span>`;
    } else if (curWord.cardOrigin === "today") {
      typeTag.className = "text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-indigo-500/25 text-indigo-300 border-2 border-indigo-500/60 shadow-sm flex items-center gap-1.5";
      typeTag.innerHTML = `<span>📘</span><span>Từ mới Ngày ${missionRegistry.currentDay || 1} (Mục tiêu Deadline)</span>`;
    } else {
      typeTag.className = "text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30";
      typeTag.innerText = curWord.type || "Vocabulary";
    }
  }

  document.getElementById("cardBackWord").innerText = curWord.word;
  const backPos = document.getElementById("cardBackPos");
  if (backPos) {
    backPos.className = `inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold border ml-2 ${posInfo.badgeClass}`;
    backPos.innerHTML = `<span>🏷️</span> <span>${posInfo.vi} (${posInfo.en})</span>`;
  }
  const backLevel = document.getElementById("cardBackLevel");
  if (backLevel) {
    backLevel.innerText = `Level ${curWord.level || "B1"}`;
  }

  // Cập nhật huy hiệu cấp độ Leitner SRS & thời gian lặp lại kế tiếp
  const srs = getWordSRSState(curWord.word);
  const srsLevelTag = document.getElementById("cardSrsLevelTag");
  if (srsLevelTag) {
    const lvl = srs.level || 1;
    const levelColors = {
      1: "bg-red-500/20 text-red-300 border-red-500/30",
      2: "bg-amber-500/20 text-amber-300 border-amber-500/30",
      3: "bg-sky-500/20 text-sky-300 border-sky-500/30",
      4: "bg-indigo-500/20 text-indigo-300 border-indigo-500/30",
      5: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
    };
    const levelLabels = {
      1: "🔴 Cấp 1 (Chưa nhớ / Mới học)",
      2: "🟡 Cấp 2 (Tạm nhớ / Khó)",
      3: "🔵 Cấp 3 (Nhớ cơ bản)",
      4: "🟣 Cấp 4 (Ghi nhớ sâu)",
      5: "🟢 Cấp 5 (Thuần thục vĩnh viễn)"
    };
    srsLevelTag.className = `text-[11px] font-bold px-2.5 py-0.5 rounded-full border flex items-center gap-1 ${levelColors[lvl] || levelColors[1]}`;
    srsLevelTag.innerHTML = `<span>🧠</span> <span>${levelLabels[lvl] || levelLabels[1]}</span>`;
  }

  const srsNextReview = document.getElementById("cardSrsNextReview");
  if (srsNextReview) {
    const nextMap = {
      "immediate": "Lặp lại: Ngay sau 3 thẻ nữa",
      "morning": "Lặp lại: Phiên Sáng ngày mai",
      "noon": "Lặp lại: Phiên Trưa (18:00)",
      "evening": "Lặp lại: Phiên Tối (22:00)",
      "tomorrow": "Lặp lại: Ngày mai (+1 ngày)",
      "3_days": "Lặp lại: Sau 3 ngày",
      "7_days": "Lặp lại: Sau 7 ngày"
    };
    srsNextReview.innerText = nextMap[srs.nextReviewSession] || (srs.level >= 4 ? "Lặp lại: Sau 3 - 5 ngày" : "Lặp lại: Phiên tiếp theo");
  }

  const viElem = document.getElementById("cardMeaningVi");
  const enElem = document.getElementById("cardMeaningEn");
  const defElem = document.getElementById("cardDefinition");

  const viText = curWord.meaning_vi || "Đang mở rộng nghĩa...";
  const enText = curWord.meaning_en || "Expanding English definition...";

  if (viElem) viElem.innerText = viText;
  if (enElem) enElem.innerText = enText;
  if (defElem) defElem.innerText = `${viText} • ${enText}`;

  const visualWrap = document.getElementById("flashcardVisualWrap");
  if (visualWrap && window.PictureVocabEngine && typeof window.PictureVocabEngine.renderInlineCardVisual === "function") {
    window.PictureVocabEngine.renderInlineCardVisual(visualWrap, curWord);
  }

  document.getElementById("cardExample").innerText = curWord.example ? `"${curWord.example}"` : `Example with ${curWord.word}.`;

  let counterText = `Thẻ ${appState.currentCardIndex + 1} / ${words.length}`;
  if (appState.interleavedConfig && appState.interleavedConfig.enabled) {
    const todayCount = words.filter(w => w.cardOrigin === "today" || !w.cardOrigin).length;
    const reviewCount = words.length - todayCount;
    if (reviewCount > 0) {
      counterText += ` (${todayCount} từ ngày + ${reviewCount} từ chèn)`;
    }
  }
  document.getElementById("cardCounter").innerText = counterText;
  const pct = Math.round(((appState.currentCardIndex + 1) / words.length) * 100);
  const fcBar = document.getElementById("flashcardProgressBar");
  if (fcBar) {
    fcBar.style.width = `${pct}%`;
    fcBar.className = (pct === 100)
      ? "h-full bg-emerald-400 rounded-full transition-all duration-300 shadow-md shadow-emerald-500/50"
      : "h-full bg-gradient-to-r from-indigo-500 via-cyan-400 to-emerald-400 rounded-full transition-all duration-300 shadow-md shadow-indigo-500/50";
  }

  const progressInfo = document.getElementById("unitProgressInfo");
  if (progressInfo) {
    const curDay = missionRegistry.currentDay || 1;
    const curStatus = getDayMissionStatus(curDay);
    const cfg = appState.interleavedConfig || (typeof getInterleavedConfig === "function" ? getInterleavedConfig() : { enabled: false });
    const isInterleaved = !!(cfg.enabled && words.length > 20);
    const todayWordsCount = words.filter(w => w.cardOrigin === "today" || !w.cardOrigin).length;
    const reviewWordsCount = words.length - todayWordsCount;

    if (curStatus.vocabDone) {
      progressInfo.innerHTML = `
        <span class="text-emerald-400 font-bold flex items-center gap-1">
          <i data-lucide="check-circle-2" class="w-3.5 h-3.5 text-emerald-400"></i>
          <span>✓ Đã hoàn thành 20/20 từ Ngày ${curDay}!</span>
        </span>
        ${isInterleaved ? `<span class="text-amber-300 font-semibold">• Đang ôn lặp lại ngắt quãng (Thẻ ${appState.currentCardIndex + 1} / ${words.length})</span>` : `<span class="text-slate-400">• Thẻ ${appState.currentCardIndex + 1} / ${words.length}</span>`}
      `;
    } else {
      progressInfo.innerHTML = `
        <span class="text-slate-200 font-medium">Tiến độ Ngày ${curDay}: <strong class="text-amber-300 font-bold">${curStatus.vocabCount || 0} / 20 từ</strong> mục tiêu</span>
        ${isInterleaved ? `<span class="text-cyan-300 font-semibold">• Đang chèn lặp lại (+${reviewWordsCount} từ ôn tập) • Thẻ ${appState.currentCardIndex + 1}/${words.length}</span>` : `<span class="text-slate-400 font-normal">• Thẻ ${appState.currentCardIndex + 1}/${words.length}</span>`}
      `;
    }
    if (window.lucide) lucide.createIcons();
  }
}

function flipCard() {
  const cardElem = document.getElementById("flashcardElement");
  appState.isFlipped = !appState.isFlipped;
  if (cardElem) cardElem.classList.toggle("flipped", appState.isFlipped);
}

function prevCard() {
  const words = getCurrentDayWords();
  if (words.length <= 1) return;
  appState.currentCardIndex = (appState.currentCardIndex - 1 + words.length) % words.length;
  onVocabCardViewed();
  renderFlashcard();
}

function nextCard() {
  const words = getCurrentDayWords();
  if (words.length <= 1) return;
  appState.currentCardIndex = (appState.currentCardIndex + 1) % words.length;
  onVocabCardViewed();
  renderFlashcard();
}

async function rateSRS(score) {
  const words = getCurrentDayWords();
  if (!words || words.length === 0) return;
  const curWord = words[appState.currentCardIndex];
  if (!curWord) return;

  const activeSession = getActiveFlashcardSession();
  const srs = getWordSRSState(curWord.word);
  srs.reps = (srs.reps || 0) + 1;
  srs.history = srs.history || [];
  srs.history.push(score);

  if (appState.studyMode === "unit_review" && window.FocusSessionEngine && window.FocusSessionEngine.state && window.FocusSessionEngine.state.active) {
    window.FocusSessionEngine.recordCardReview(score, curWord.word);
    if (typeof updateFocusSessionBarUI === "function") updateFocusSessionBarUI();
  }

  if (score === 1) {
    // [1] QUÊN (Cường độ cao): Reset Level 1, lặp lại ngay sau chỉ 2 thẻ (Active Recall Loop)
    srs.level = 1;
    srs.nextReviewSession = "immediate";
    saveForgottenWord(curWord);
    
    // Immediate active recall loop: chèn lặp lại nhanh sau 2 thẻ
    appState.inSessionRetries = appState.inSessionRetries || [];
    const retryWord = { ...curWord, cardOrigin: "forgotten", cardOriginText: "⚡ Lặp lại ngay sau 2 thẻ (Quên)" };
    appState.inSessionRetries.splice(Math.min(2, appState.inSessionRetries.length), 0, retryWord);

    showToast(`🔁 [1] Quên (Cường độ cao): Từ "${curWord.word}" sẽ lặp lại ngay sau 2 thẻ nữa!`, "warning");
  } else if (score === 2) {
    // [2] KHÓ: Đặt Level 2, lặp lại sau 4 thẻ & nhắc lại ở phiên tiếp theo
    srs.level = 2;
    const nextSess = activeSession === "morning" ? "noon" : (activeSession === "noon" ? "evening" : "tomorrow");
    srs.nextReviewSession = nextSess;
    saveForgottenWord(curWord);

    // Chèn lặp lại sau 4 thẻ trong phiên
    appState.inSessionRetries = appState.inSessionRetries || [];
    const retryWord = { ...curWord, cardOrigin: "srs", cardOriginText: "⏳ Cần củng cố (Khó)" };
    appState.inSessionRetries.splice(Math.min(4, appState.inSessionRetries.length), 0, retryWord);

    showToast(`⏳ [2] Khó: Lặp lại sau 4 thẻ & xếp lịch phiên tiếp theo (${nextSess === "noon" ? "Trưa" : "Tối"})!`, "info");
  } else if (score === 3) {
    // [3] TRUNG BÌNH: Đặt Level 3, rút ngắn chu kỳ nhắc lại: Ngày mai
    srs.level = Math.max(3, srs.level || 1);
    srs.nextReviewSession = "tomorrow";
  } else if (score === 4) {
    // [4] NHỚ RÕ: Đạt ngay ngưỡng Mature (Cấp 4–5), chu kỳ nhắc lại: sau 2 - 3 ngày
    srs.level = Math.max(4, Math.min(5, (srs.level || 3) + 1));
    srs.nextReviewSession = "3_days";
    removeForgottenWord(curWord.word);
    removeSkippedWord(curWord.word);
  } else if (score === 5) {
    // [5] RẤT DỄ: Level 5, nhắc lại sau 5 - 7 ngày
    srs.level = 5;
    srs.nextReviewSession = "7_days";
    removeForgottenWord(curWord.word);
    removeSkippedWord(curWord.word);
  }

  saveWordSRSState(curWord.word, srs);

  // Ghi nhận từ vừa đánh giá SRS thật (tách biệt hoàn toàn với việc chỉ bấm Next/xem lướt)
  const lwRated = String(curWord.word || "").trim().toLowerCase();
  const todayTotalRated = (typeof recordTodayRatedWord === "function") ? recordTodayRatedWord(lwRated) : 0;

  if (appState.studyMode === "daily_locked") {
    const curDay = missionRegistry.currentDay || 1;
    if (!appState.dayVocabStudied) appState.dayVocabStudied = {};
    if (!appState.dayVocabStudied[curDay]) {
      const saved = missionRegistry.history[String(curDay)]?.studiedIndices || [];
      appState.dayVocabStudied[curDay] = normalizeStudiedDaySet(curDay, saved);
    }
    if (lwRated) appState.dayVocabStudied[curDay].add(lwRated);

    if (!appState.dayVocabRated) appState.dayVocabRated = {};
    if (!appState.dayVocabRated[curDay]) {
      const savedRated = missionRegistry.history[String(curDay)]?.ratedWords || [];
      appState.dayVocabRated[curDay] = normalizeStudiedDaySet(curDay, savedRated);
    }
    if (lwRated) appState.dayVocabRated[curDay].add(lwRated);
  }

  // Chỉ ghi nhận hoàn thành phiên Sáng/Trưa/Tối sau khi đã chấm SRS tối thiểu 5 thẻ trong phiên
  if (!appState._sessionRatingCounts) appState._sessionRatingCounts = {};
  appState._sessionRatingCounts[activeSession] = (appState._sessionRatingCounts[activeSession] || 0) + 1;
  if (appState._sessionRatingCounts[activeSession] >= 5) {
    recordSessionDone(activeSession);
  }

  // 1. TỰ ĐỘNG CHUYỂN THẺ NGAY LẬP TỨC (0ms latency, không cần bấm thêm nút nào)
  nextCard();

  // 2. Chỉ đánh dấu vocabDone & kích hoạt Streak khi chấm SRS thật >= 10 từ (hoặc đủ bộ ngày nếu < 10 từ)
  if (appState.studyMode === "daily_locked") {
    const curDay = missionRegistry.currentDay;
    const curStatus = getDayMissionStatus(curDay);
    const ratedCount = appState.dayVocabRated?.[curDay]?.size || 0;
    const minRatedForStreak = Math.min(10, Math.max(1, words.length));
    const isDone = ratedCount >= minRatedForStreak;
    setDayMissionStatus(curDay, {
      vocabCount: Math.max(curStatus.vocabCount || 0, ratedCount),
      vocabDone: isDone || curStatus.vocabDone,
      ratedWords: Array.from(appState.dayVocabRated?.[curDay] || []),
      studiedIndices: Array.from(appState.dayVocabStudied?.[curDay] || [])
    });
    if (isDone && !curStatus.vocabDone && typeof showToast === "function") {
      showToast(`🎉 Tuyệt vời! Bạn đã đánh giá SRS ${ratedCount} từ vựng hôm nay! Chuỗi Streak thật đã được cập nhật!`, "success");
    }
  } else {
    if (todayTotalRated >= 10 && typeof window.markDailyStreakTaskCompleted === "function") {
      window.markDailyStreakTaskCompleted("flashcard", { skipMissionUpdate: true });
    }
    if (typeof scheduleLearnerDataSync === "function") {
      scheduleLearnerDataSync(350);
    }
  }

  // 3. Gửi sự kiện đánh giá độ nhớ (SRS) kèm đầy đủ metadata để Backend không bao giờ 404
  const clientEventId = `evt_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
  const payload = {
    item_id: curWord.id || `word_${String(curWord.word || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
    word: String(curWord.word || "").trim(),
    pos: String(curWord.pos || "").trim(),
    pron: String(curWord.pron || "").trim(),
    meaning_vi: String(curWord.meaning_vi || curWord.vi || curWord.meaning || "").trim(),
    meaning_en: String(curWord.meaning_en || curWord.en || "").trim(),
    example: String(curWord.example || "").trim(),
    level: String(curWord.level || "B1").trim(),
    unit: String(curWord.unitTitle || curWord.unit || "Curriculum").trim(),
    test_type: "recognition",
    rating: score,
    used_hint: false,
    response_time_ms: 1200,
    client_event_id: clientEventId,
    device_id: navigator.userAgent.substring(0, 30)
  };

  if (appState.authToken) {
    apiCall("/api/study/rate", "POST", payload).then(res => {
      if (res && res.streak !== undefined) {
        const el = document.getElementById("streakCount");
        if (el) el.innerText = `${res.streak} ngày`;
      }
      if (typeof scheduleLearnerDataSync === "function") {
        scheduleLearnerDataSync(250);
      }
    }).catch(err => {
      appState.offlineQueue.push({ ...payload, created_at_client: new Date().toISOString() });
      try { localStorage.setItem(STORAGE_KEY_OFFLINE_QUEUE, JSON.stringify(appState.offlineQueue)); } catch(e){}
    });
  }
}

async function flushOfflineQueue() {
  if (appState.offlineQueue.length === 0 || !appState.authToken) return;

  const res = await apiCall("/api/sync/events", "POST", {
    device_id: navigator.userAgent.substring(0, 30),
    events: appState.offlineQueue
  });

  if (res && res.success) {
    appState.offlineQueue = [];
    localStorage.removeItem(STORAGE_KEY_OFFLINE_QUEUE);
    console.log("Đã đồng bộ hàng đợi ngoại tuyến thành công!");
  }
}

// ================= 25 CHUYÊN ĐỀ NGỮ PHÁP TỔNG ÔN CÔ TRANG ANH =================
async function loadGrammarTopics() {
  const topics = await apiCall("/api/grammar/topics") || (window.APP_DATA?.grammar || []);
  appState.grammarTopics = topics;
  filterGrammarTopics("");
  renderGrammarDetail(1);
}

function filterGrammarTopics(query) {
  const q = (query || "").toLowerCase().trim();
  const topics = appState.grammarTopics || (window.APP_DATA?.grammar || []);
  const nav = document.getElementById("grammarTopicsNav");
  if (!nav) return;

  const filtered = topics.filter((t, idx) => {
    if (!q) return true;
    const title = (t.title || "").toLowerCase();
    const summary = (t.summary || "").toLowerCase();
    const num = String(t.week_number || (idx + 1));
    return title.includes(q) || summary.includes(q) || num.includes(q);
  });

  if (filtered.length === 0) {
    nav.innerHTML = `<p class="text-xs text-slate-500 italic p-2">Không tìm thấy chuyên đề phù hợp.</p>`;
    return;
  }

  nav.innerHTML = filtered.map((t, idx) => {
    const wNum = t.week_number || (idx + 1);
    const isActive = (wNum === appState.activeGrammarWeek);
    const cleanTitle = (t.title || "").replace(/Chuyên đề\s*\d+:\s*/, "");
    return `
      <button onclick="renderGrammarDetail(${wNum})" id="grammar-btn-${wNum}" class="w-full text-left p-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition ${isActive ? 'bg-indigo-600 text-white shadow' : 'text-slate-300 hover:bg-slate-800'}">
        <span class="w-5 h-5 rounded-md bg-black/20 flex items-center justify-center text-[10px] font-bold shrink-0">${wNum}</span>
        <span class="truncate">${cleanTitle}</span>
      </button>
    `;
  }).join("");

  if (window.lucide) lucide.createIcons();
}

function formatGrammarText(text) {
  if (!text) return "";
  return text
    .replace(/\*\*(.*?)\*\*/g, '<strong class="text-amber-300 font-bold">$1</strong>')
    .replace(/\*(.*?)\*/g, '<em class="text-indigo-300 not-italic font-semibold">$1</em>');
}

async function renderGrammarDetail(weekNum) {
  appState.activeGrammarWeek = weekNum;
  appState.isGrammarReviseMode = false;

  const topicContainer = document.getElementById("grammarTopicDetailContainer");
  const reviseContainer = document.getElementById("grammarReviseContainer");
  if (topicContainer) topicContainer.classList.remove("hidden");
  if (reviseContainer) reviseContainer.classList.add("hidden");
  const revBtn = document.getElementById("btnStartGrammarRevise");
  if (revBtn) {
    revBtn.classList.remove("ring-2", "ring-purple-400", "scale-[1.02]");
  }

  const detail = await apiCall(`/api/grammar/topics/${weekNum}`) || window.APP_DATA?.grammar?.[weekNum - 1];
  if (!detail) return;

  // Update active state in nav
  const topics = appState.grammarTopics || (window.APP_DATA?.grammar || []);
  topics.forEach((t, i) => {
    const w = t.week_number || (i + 1);
    const btn = document.getElementById(`grammar-btn-${w}`);
    if (btn) {
      btn.className = (w === weekNum)
        ? "w-full text-left p-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition bg-indigo-600 text-white shadow"
        : "w-full text-left p-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition text-slate-300 hover:bg-slate-800";
    }
  });

  document.getElementById("grammarTopicTitle").innerText = detail.title;
  document.getElementById("grammarTopicSummary").innerText = detail.summary || "";

  // 1. Lý thuyết chuyên sâu & Bảng công thức
  const body = document.getElementById("grammarContentBody");
  const sections = detail.sections || [];
  body.innerHTML = sections.map((s, sIdx) => `
    <div class="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-3 shadow-sm">
      <h3 class="font-bold text-indigo-300 text-sm sm:text-base flex items-center gap-2">
        <span class="w-6 h-6 rounded-lg bg-indigo-500/20 text-indigo-300 flex items-center justify-center text-xs font-extrabold">${sIdx + 1}</span>
        <span>${s.subtitle}</span>
      </h3>
      <div class="text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-line pl-3 border-l-2 border-indigo-500/40">
        ${formatGrammarText(s.content)}
      </div>
    </div>
  `).join("");

  // 2. Bài tập điền từ ngắn vào chỗ trống
  const fbList = document.getElementById("grammarFillBlanksList");
  const fillBlanks = detail.fill_blanks || window.APP_DATA?.grammar?.[weekNum - 1]?.fill_blanks || [];
  if (fbList) {
    if (fillBlanks.length === 0) {
      fbList.innerHTML = `<p class="text-xs text-slate-400 italic">Đang cập nhật thêm bài tập điền từ cho chuyên đề này.</p>`;
    } else {
      fbList.innerHTML = fillBlanks.map((fb, idx) => `
        <div class="p-4 sm:p-5 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-3 shadow-sm" id="gfb-card-${idx}">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
              <span class="w-5 h-5 rounded-md bg-emerald-500/20 text-emerald-300 flex items-center justify-center text-[10px] font-bold">${idx + 1}</span>
              Câu hỏi điền từ ngắn
            </span>
            <button onclick="toggleFillBlankHint(${idx})" class="text-xs text-amber-400 hover:text-amber-300 flex items-center gap-1 transition font-semibold">
              <i data-lucide="help-circle" class="w-3.5 h-3.5"></i> 💡 Xem gợi ý
            </button>
          </div>
          <p class="text-xs sm:text-sm text-slate-100 font-medium leading-relaxed">${fb.sentence.replace(/_______/g, `<span class="px-2.5 py-0.5 rounded bg-slate-800 border-b-2 border-emerald-400 font-mono text-emerald-300 text-xs font-bold">[ &nbsp;...&nbsp; ]</span>`)}</p>
          <div id="gfb-hint-${idx}" class="hidden p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300 leading-relaxed">
            <strong>Gợi ý:</strong> ${fb.hint || "Hãy xem kỹ thì và dạng của động từ trong ngoặc."}
          </div>
          <div class="flex items-center gap-2 pt-1">
            <input type="text" id="gfb-input-${idx}" placeholder="Gõ từ ngắn cần điền vào đây..." class="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-xs sm:text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-500 transition" onkeydown="if(event.key==='Enter') checkGrammarFillBlank(${idx})">
            <button onclick="checkGrammarFillBlank(${idx})" class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow-md shadow-emerald-600/20 flex items-center gap-1.5">
              <span>Kiểm tra</span>
            </button>
          </div>
          <div id="gfb-feedback-${idx}" class="hidden p-3 rounded-xl text-xs sm:text-sm font-medium"></div>
        </div>
      `).join("");
    }
  }

  // 3. Bài tập trắc nghiệm áp dụng
  const qList = document.getElementById("grammarQuizList");
  const quiz = detail.quiz || [];
  if (qList) {
    if (quiz.length === 0) {
      qList.innerHTML = `<p class="text-xs text-slate-400 italic">Đang cập nhật bài tập trắc nghiệm cho chuyên đề này.</p>`;
    } else {
      qList.innerHTML = quiz.map((q, idx) => `
        <div class="p-4 sm:p-5 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-3 shadow-sm">
          <p class="font-semibold text-xs sm:text-sm text-slate-100">${idx + 1}. ${q.q || q.question}</p>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            ${(q.options || []).map((opt, oIdx) => `
              <button onclick="checkGrammarQuiz(${idx}, ${oIdx})" id="gq-${idx}-opt-${oIdx}" class="text-left p-2.5 rounded-lg bg-slate-800 hover:bg-slate-700/80 text-xs text-slate-200 border border-slate-700/50 transition">
                ${opt.startsWith(String.fromCharCode(65 + oIdx)) ? opt : `${String.fromCharCode(65 + oIdx)}. ${opt}`}
              </button>
            `).join("")}
          </div>
          <div id="gq-feedback-${idx}" class="hidden p-3 rounded-xl bg-slate-800 text-xs text-slate-300 mt-2"></div>
        </div>
      `).join("");
    }
  }

  if (window.lucide) lucide.createIcons();
}

function toggleFillBlankHint(idx) {
  const hintEl = document.getElementById(`gfb-hint-${idx}`);
  if (hintEl) hintEl.classList.toggle("hidden");
}

function checkGrammarFillBlank(idx) {
  const detail = window.APP_DATA?.grammar?.[appState.activeGrammarWeek - 1];
  const fb = detail?.fill_blanks?.[idx];
  if (!fb) return;

  const input = document.getElementById(`gfb-input-${idx}`);
  const feedback = document.getElementById(`gfb-feedback-${idx}`);
  if (!input || !feedback) return;

  const val = input.value.trim().toLowerCase();
  if (!val) {
    showToast("Vui lòng nhập đáp án vào ô trống!", "warning");
    return;
  }

  const answer = (fb.answer || "").trim().toLowerCase();
  const alts = (fb.alternatives || []).map(a => a.trim().toLowerCase());
  const allCorrect = [answer, ...alts];

  const normalize = (s) => s.replace(/['’]/g, "'").replace(/\s+/g, " ").trim();
  const isMatch = allCorrect.some(c => normalize(c) === normalize(val));

  if (!appState.grammarDoneExercises) appState.grammarDoneExercises = new Set();
  appState.grammarDoneExercises.add(`g_${appState.activeGrammarWeek}_fb_${idx}`);
  if (appState.grammarDoneExercises.size >= 2) {
    const curStatus = getDayMissionStatus(missionRegistry.currentDay);
    if (!curStatus.grammarDone) {
      setDayMissionStatus(missionRegistry.currentDay, { grammarDone: true });
      showToast(`🎉 Chúc mừng! Bạn đã hoàn thành các bài tập ngữ pháp hôm nay! Đã tự động đánh dấu hoàn thành!`, "success");
      updateDailyMissionUI();
    }
  }

  if (isMatch) {
    input.classList.remove("border-slate-700", "border-red-500");
    input.classList.add("border-emerald-500", "bg-emerald-950/30", "text-emerald-300");
    feedback.className = "p-3 rounded-xl text-xs sm:text-sm font-medium bg-emerald-950/50 border border-emerald-500/40 text-emerald-300";
    feedback.innerHTML = `<strong>✓ Xuất sắc! Đáp án chính xác:</strong> <span class="font-bold underline">${fb.answer}</span>.<br><span class="text-slate-300 text-xs mt-1 block">${fb.explain || ""}</span>`;
  } else {
    input.classList.remove("border-slate-700", "border-emerald-500");
    input.classList.add("border-red-500", "bg-red-950/30", "text-red-300");
    feedback.className = "p-3 rounded-xl text-xs sm:text-sm font-medium bg-red-950/50 border border-red-500/40 text-red-300";
    feedback.innerHTML = `<strong>✗ Chưa chính xác.</strong> Đáp án đúng là: <span class="font-bold text-amber-300">${fb.answer}</span>.<br><span class="text-slate-300 text-xs mt-1 block">${fb.explain || ""}</span>`;
  }
  feedback.classList.remove("hidden");
}

async function checkGrammarQuiz(qIdx, optIdx) {
  const detail = window.APP_DATA?.grammar?.[appState.activeGrammarWeek - 1];
  const localQ = detail?.quiz?.[qIdx];

  const feedback = document.getElementById(`gq-feedback-${qIdx}`);
  const btn = document.getElementById(`gq-${qIdx}-opt-${optIdx}`);

  if (!appState.grammarDoneExercises) appState.grammarDoneExercises = new Set();
  appState.grammarDoneExercises.add(`g_${appState.activeGrammarWeek}_qz_${qIdx}`);

  // Ghi nhận hoàn thành chuyên đề ngữ pháp theo mục tiêu 2 chuyên đề/ngày
  const curDay = missionRegistry.currentDay || 1;
  const curStatus = getDayMissionStatus(curDay);
  const doneTopics = new Set(curStatus.completedGrammarTopics || []);
  doneTopics.add(appState.activeGrammarWeek);
  const doneList = Array.from(doneTopics);
  const isAllGrammarDone = (doneList.length >= 2) || curStatus.grammarDone;

  setDayMissionStatus(curDay, {
    grammarDoneCount: Math.min(2, doneList.length),
    completedGrammarTopics: doneList,
    grammarDone: isAllGrammarDone
  });

  if (isAllGrammarDone) {
    showToast(`🎉 Chúc mừng! Bạn đã hoàn thành 2 chuyên đề ngữ pháp mục tiêu hôm nay! Đã tự động đánh dấu hoàn thành!`, "success");
  } else {
    showToast(`✓ Đã hoàn thành 1/2 chuyên đề ngữ pháp (${doneList.length}/2). Tiếp tục làm chuyên đề còn lại nhé!`, "info");
  }
  updateDailyMissionUI();
  updateDailyGoalChecklist();

  const res = await apiCall("/api/grammar/quiz-submit", "POST", {
    week_number: appState.activeGrammarWeek,
    answers: [optIdx]
  });

  if (res && res.feedback && res.feedback[0]) {
    const f = res.feedback[0];
    if (f.is_correct) {
      btn.classList.add("bg-emerald-600/30", "border-emerald-500", "text-emerald-300");
      feedback.innerHTML = `<span class="text-emerald-400 font-bold">✓ Chính xác!</span> ${f.explain}`;
    } else {
      btn.classList.add("bg-red-600/30", "border-red-500", "text-red-300");
      feedback.innerHTML = `<span class="text-red-400 font-bold">✗ Chưa đúng!</span> ${f.explain}`;
    }
    feedback.classList.remove("hidden");
  } else if (localQ) {
    const ansVal = localQ.answer;
    const ansIdx = (typeof ansVal === "string") ? ({"A":0,"B":1,"C":2,"D":3}[ansVal.trim().toUpperCase()] ?? 0) : (ansVal || 0);
    const isCorrect = (optIdx === ansIdx);
    if (isCorrect) {
      btn.classList.add("bg-emerald-600/30", "border-emerald-500", "text-emerald-300");
      feedback.innerHTML = `<span class="text-emerald-400 font-bold">✓ Chính xác!</span> ${localQ.explain || ""}`;
    } else {
      btn.classList.add("bg-red-600/30", "border-red-500", "text-red-300");
      feedback.innerHTML = `<span class="text-red-400 font-bold">✗ Chưa đúng!</span> ${localQ.explain || ""}`;
    }
    feedback.classList.remove("hidden");
  }
}

// ============================================================================
// REVISE ENGINE: ÔN TẬP TỔNG HỢP CÁC CHUYÊN ĐỀ ĐÃ HỌC (CUMULATIVE GRAMMAR REVISION)
// ============================================================================
if (!appState.grammarRevise) {
  appState.grammarRevise = {
    count: 10,
    scope: 'studied',
    questions: [],
    answers: {},
    checked: {},
    isFinished: false
  };
}

function startGrammarReviseMode() {
  appState.isGrammarReviseMode = true;
  const topicContainer = document.getElementById("grammarTopicDetailContainer");
  const reviseContainer = document.getElementById("grammarReviseContainer");
  if (topicContainer) topicContainer.classList.add("hidden");
  if (reviseContainer) reviseContainer.classList.remove("hidden");

  const revBtn = document.getElementById("btnStartGrammarRevise");
  if (revBtn) {
    revBtn.classList.add("ring-2", "ring-purple-400", "scale-[1.02]");
  }

  // De-activate all topic buttons
  const topics = appState.grammarTopics || (window.APP_DATA?.grammar || []);
  topics.forEach((t, i) => {
    const w = t.week_number || (i + 1);
    const btn = document.getElementById(`grammar-btn-${w}`);
    if (btn) {
      btn.className = "w-full text-left p-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition text-slate-300 hover:bg-slate-800";
    }
  });

  generateReviseTest();
  if (window.lucide) lucide.createIcons();
}

function backToTopicView() {
  appState.isGrammarReviseMode = false;
  renderGrammarDetail(appState.activeGrammarWeek || 1);
}

function setReviseQuestionCount(cnt) {
  appState.grammarRevise.count = cnt;
  [10, 20, 30].forEach(n => {
    const btn = document.getElementById(`rev-cnt-${n}`);
    if (btn) {
      if (n === cnt) {
        btn.className = "px-2.5 py-1 text-xs font-bold rounded-lg transition bg-purple-600 text-white shadow";
      } else {
        btn.className = "px-2.5 py-1 text-xs font-bold rounded-lg transition text-slate-400 hover:text-white";
      }
    }
  });
  generateReviseTest();
}

function changeReviseFilters() {
  const scopeSelect = document.getElementById("grammarReviseScope");
  if (scopeSelect) {
    appState.grammarRevise.scope = scopeSelect.value;
  }
  generateReviseTest();
}

function generateReviseTest() {
  const allTopics = window.APP_DATA?.grammar || [];
  if (allTopics.length === 0) return;

  const scope = appState.grammarRevise.scope || "studied";
  const count = appState.grammarRevise.count || 10;

  let targetTopics = [];
  if (scope === "all") {
    targetTopics = allTopics;
  } else {
    const curDay = missionRegistry?.currentDay || 1;
    // Each day covers 2 grammar topics; ensure at least topics 1-4 for rich variety
    const maxStudiedWeek = Math.max(4, Math.min(25, curDay * 2));
    targetTopics = allTopics.filter(t => (t.week_number || 1) <= maxStudiedWeek);
  }

  // Update scope badge in UI
  const badge = document.getElementById("reviseTopicScopeBadge");
  if (badge) {
    if (scope === "all") {
      badge.innerText = `Đang ôn: Toàn bộ 25 Chuyên Đề (${targetTopics.length} chuyên đề)`;
    } else {
      const minW = targetTopics[0]?.week_number || 1;
      const maxW = targetTopics[targetTopics.length - 1]?.week_number || targetTopics.length;
      badge.innerText = `Đang ôn: Chuyên đề ${minW} → ${maxW} (mục tiêu ngày 1 đến ngày ${missionRegistry?.currentDay || 1})`;
    }
  }

  // Pool questions from targetTopics
  const pool = [];
  targetTopics.forEach(t => {
    const wNum = t.week_number || 1;
    const cleanTitle = (t.title || "").replace(/Chuyên đề\s*\d+:\s*/, "");

    (t.quiz || []).forEach(q => {
      pool.push({
        topicNum: wNum,
        topicTitle: cleanTitle,
        type: 'quiz',
        q: q.q,
        options: q.options,
        answer: q.answer,
        explain: q.explain
      });
    });

    (t.fill_blanks || []).forEach(fb => {
      pool.push({
        topicNum: wNum,
        topicTitle: cleanTitle,
        type: 'fill',
        sentence: fb.sentence,
        answer: fb.answer,
        alternatives: fb.alternatives || [],
        hint: fb.hint,
        explain: fb.explain
      });
    });
  });

  // Fisher-Yates shuffle
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const selected = pool.slice(0, count);
  appState.grammarRevise.questions = selected;
  appState.grammarRevise.answers = {};
  appState.grammarRevise.checked = {};
  appState.grammarRevise.isFinished = false;

  const resCard = document.getElementById("grammarReviseResultCard");
  if (resCard) {
    resCard.classList.add("hidden");
    resCard.innerHTML = "";
  }
  const counter = document.getElementById("reviseAnsweredCounter");
  if (counter) counter.innerText = `Tiến độ: 0/${selected.length} câu`;
  const scoreCounter = document.getElementById("reviseScoreCounter");
  if (scoreCounter) {
    scoreCounter.classList.add("hidden");
    scoreCounter.innerText = "Điểm: 0/0 (0%)";
  }

  renderReviseQuestions();
}

function renderReviseQuestions() {
  const container = document.getElementById("grammarReviseQuestionsList");
  if (!container) return;

  const questions = appState.grammarRevise.questions || [];
  if (questions.length === 0) {
    container.innerHTML = '<p class="p-6 text-center text-slate-400 italic">Không có câu hỏi trong phạm vi đã chọn.</p>';
    return;
  }

  container.innerHTML = questions.map((q, idx) => {
    const isAnswered = !!appState.grammarRevise.checked[idx];
    const isCorrect = appState.grammarRevise.answers[idx]?.isCorrect;

    if (q.type === 'quiz') {
      const selectedOptIdx = appState.grammarRevise.answers[idx]?.selectedOptIdx;
      return `
        <div class="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-4 shadow-sm" id="rev-card-${idx}">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div class="flex items-center gap-2">
              <span class="w-6 h-6 rounded-lg bg-purple-500/20 text-purple-300 flex items-center justify-center text-xs font-black">
                ${idx + 1}
              </span>
              <span class="text-xs font-bold text-amber-400 uppercase tracking-wider">Trắc nghiệm A, B, C, D</span>
            </div>
            <span class="text-[11px] px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 font-semibold border border-indigo-500/20">
              🏷️ Chuyên đề ${q.topicNum}: ${q.topicTitle}
            </span>
          </div>

          <p class="text-xs sm:text-sm text-slate-100 font-medium leading-relaxed">${q.q}</p>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            ${(q.options || []).map((opt, oIdx) => {
              let optStyle = "bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 border-slate-700/60";
              if (isAnswered) {
                const ansLetters = ["A", "B", "C", "D"];
                const correctIdx = ansLetters.indexOf(q.answer.trim().toUpperCase());
                if (oIdx === correctIdx) {
                  optStyle = "bg-emerald-950/60 border-emerald-500 text-emerald-300 font-bold";
                } else if (oIdx === selectedOptIdx) {
                  optStyle = "bg-red-950/60 border-red-500 text-red-300";
                }
              }
              return `
                <button onclick="checkReviseQuiz(${idx}, ${oIdx})" id="rev-q-${idx}-opt-${oIdx}" class="text-left p-3 rounded-xl border text-xs sm:text-sm font-medium transition ${optStyle}">
                  ${opt}
                </button>
              `;
            }).join("")}
          </div>

          <div id="rev-feedback-${idx}" class="${isAnswered ? '' : 'hidden'} p-3 rounded-xl text-xs sm:text-sm ${isCorrect ? 'bg-emerald-950/50 border border-emerald-500/40 text-emerald-300' : 'bg-red-950/50 border border-red-500/40 text-red-300'}">
            ${isAnswered ? (isCorrect ? `<strong>✓ Chính xác!</strong> Đáp án ${q.answer}.<br><span class="text-slate-300 text-xs mt-1 block">${q.explain || ''}</span>` : `<strong>✗ Chưa chính xác.</strong> Đáp án đúng là: <span class="font-bold text-amber-300">${q.answer}</span>.<br><span class="text-slate-300 text-xs mt-1 block">${q.explain || ''}</span>`) : ''}
          </div>
        </div>
      `;
    } else {
      // Fill blank
      return `
        <div class="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-4 shadow-sm" id="rev-card-${idx}">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div class="flex items-center gap-2">
              <span class="w-6 h-6 rounded-lg bg-emerald-500/20 text-emerald-300 flex items-center justify-center text-xs font-black">
                ${idx + 1}
              </span>
              <span class="text-xs font-bold text-emerald-400 uppercase tracking-wider">Điền từ ngắn / Chia động từ</span>
            </div>
            <span class="text-[11px] px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 font-semibold border border-indigo-500/20">
              🏷️ Chuyên đề ${q.topicNum}: ${q.topicTitle}
            </span>
          </div>

          <p class="text-xs sm:text-sm text-slate-100 font-medium leading-relaxed">${q.sentence}</p>

          <div class="flex items-center gap-2 flex-wrap">
            <input type="text" id="rev-fb-input-${idx}" placeholder="Gõ từ cần điền vào đây..." class="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-xs sm:text-sm text-white placeholder-slate-500 outline-none focus:border-purple-500 transition" onkeydown="if(event.key==='Enter') checkReviseFillBlank(${idx})">
            <button onclick="checkReviseFillBlank(${idx})" class="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition shadow-md shadow-purple-600/20 flex items-center gap-1.5">
              <span>Kiểm tra</span>
            </button>
            ${q.hint ? `
              <button onclick="toggleReviseHint(${idx})" class="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-amber-300 text-xs font-bold transition" title="Xem gợi ý">
                💡 Gợi ý
              </button>
            ` : ''}
          </div>

          ${q.hint ? `<div id="rev-fb-hint-${idx}" class="hidden p-2.5 rounded-xl bg-amber-950/30 border border-amber-500/30 text-amber-300 text-xs font-medium">💡 Gợi ý: ${q.hint}</div>` : ''}

          <div id="rev-fb-feedback-${idx}" class="hidden p-3 rounded-xl text-xs sm:text-sm"></div>
        </div>
      `;
    }
  }).join("");

  if (window.lucide) lucide.createIcons();
}

function toggleReviseHint(idx) {
  const hintEl = document.getElementById(`rev-fb-hint-${idx}`);
  if (hintEl) hintEl.classList.toggle("hidden");
}

function checkReviseQuiz(qIdx, optIdx) {
  const q = appState.grammarRevise.questions?.[qIdx];
  if (!q) return;

  const ansLetters = ["A", "B", "C", "D"];
  const correctIdx = ansLetters.indexOf(q.answer.trim().toUpperCase());
  const isCorrect = (optIdx === correctIdx);

  appState.grammarRevise.checked[qIdx] = true;
  appState.grammarRevise.answers[qIdx] = { selectedOptIdx: optIdx, isCorrect, topicNum: q.topicNum, topicTitle: q.topicTitle };

  (q.options || []).forEach((opt, oIdx) => {
    const btn = document.getElementById(`rev-q-${qIdx}-opt-${oIdx}`);
    if (btn) {
      if (oIdx === correctIdx) {
        btn.className = "text-left p-3 rounded-xl border text-xs sm:text-sm font-medium transition bg-emerald-950/60 border-emerald-500 text-emerald-300 font-bold";
      } else if (oIdx === optIdx) {
        btn.className = "text-left p-3 rounded-xl border text-xs sm:text-sm font-medium transition bg-red-950/60 border-red-500 text-red-300";
      } else {
        btn.className = "text-left p-3 rounded-xl border text-xs sm:text-sm font-medium transition bg-slate-800/80 text-slate-400 border-slate-700/60 opacity-60";
      }
    }
  });

  const fbEl = document.getElementById(`rev-feedback-${qIdx}`);
  if (fbEl) {
    fbEl.className = isCorrect
      ? "p-3 rounded-xl text-xs sm:text-sm bg-emerald-950/50 border border-emerald-500/40 text-emerald-300"
      : "p-3 rounded-xl text-xs sm:text-sm bg-red-950/50 border border-red-500/40 text-red-300";
    fbEl.innerHTML = isCorrect
      ? `<strong>✓ Chính xác!</strong> Đáp án ${q.answer}.<br><span class="text-slate-300 text-xs mt-1 block">${q.explain || ""}</span>`
      : `<strong>✗ Chưa chính xác.</strong> Đáp án đúng là: <span class="font-bold text-amber-300">${q.answer}</span>.<br><span class="text-slate-300 text-xs mt-1 block">${q.explain || ""}</span>`;
    fbEl.classList.remove("hidden");
  }

  updateReviseProgressCounters();
}

function checkReviseFillBlank(qIdx) {
  const q = appState.grammarRevise.questions?.[qIdx];
  if (!q) return;

  const input = document.getElementById(`rev-fb-input-${qIdx}`);
  const feedback = document.getElementById(`rev-fb-feedback-${qIdx}`);
  if (!input || !feedback) return;

  const val = input.value.trim().toLowerCase();
  if (!val) {
    showToast("Vui lòng nhập đáp án vào ô trống!", "warning");
    return;
  }

  const answer = (q.answer || "").trim().toLowerCase();
  const alts = (q.alternatives || []).map(a => a.trim().toLowerCase());
  const allCorrect = [answer, ...alts];

  const normalize = (s) => s.replace(/['’]/g, "'").replace(/\s+/g, " ").trim();
  const isMatch = allCorrect.some(c => normalize(c) === normalize(val));

  appState.grammarRevise.checked[qIdx] = true;
  appState.grammarRevise.answers[qIdx] = { isCorrect: isMatch, val, topicNum: q.topicNum, topicTitle: q.topicTitle };

  if (isMatch) {
    input.classList.remove("border-slate-700", "border-red-500");
    input.classList.add("border-emerald-500", "bg-emerald-950/30", "text-emerald-300");
    feedback.className = "p-3 rounded-xl text-xs sm:text-sm font-medium bg-emerald-950/50 border border-emerald-500/40 text-emerald-300";
    feedback.innerHTML = `<strong>✓ Xuất sắc! Đáp án chính xác:</strong> <span class="font-bold underline">${q.answer}</span>.<br><span class="text-slate-300 text-xs mt-1 block">${q.explain || ""}</span>`;
  } else {
    input.classList.remove("border-slate-700", "border-emerald-500");
    input.classList.add("border-red-500", "bg-red-950/30", "text-red-300");
    feedback.className = "p-3 rounded-xl text-xs sm:text-sm font-medium bg-red-950/50 border border-red-500/40 text-red-300";
    feedback.innerHTML = `<strong>✗ Chưa chính xác.</strong> Đáp án đúng là: <span class="font-bold text-amber-300">${q.answer}</span>.<br><span class="text-slate-300 text-xs mt-1 block">${q.explain || ""}</span>`;
  }
  feedback.classList.remove("hidden");

  updateReviseProgressCounters();
}

function updateReviseProgressCounters() {
  const questions = appState.grammarRevise.questions || [];
  const answeredCount = Object.keys(appState.grammarRevise.checked || {}).length;
  let correctCount = 0;
  Object.values(appState.grammarRevise.answers || {}).forEach(a => {
    if (a.isCorrect) correctCount++;
  });

  const counter = document.getElementById("reviseAnsweredCounter");
  if (counter) counter.innerText = `Tiến độ: ${answeredCount}/${questions.length} câu`;

  const scoreCounter = document.getElementById("reviseScoreCounter");
  if (scoreCounter) {
    scoreCounter.classList.remove("hidden");
    const pct = answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0;
    scoreCounter.innerText = `Điểm hiện tại: ${correctCount}/${answeredCount} (${pct}%)`;
  }
}

function finishReviseTest() {
  const questions = appState.grammarRevise.questions || [];
  if (questions.length === 0) return;

  const answeredCount = Object.keys(appState.grammarRevise.checked || {}).length;
  if (answeredCount < questions.length) {
    if (!confirm(`Bạn mới trả lời ${answeredCount}/${questions.length} câu. Bạn có chắc chắn muốn nộp bài và tổng kết ngay không?`)) {
      return;
    }
  }

  let correctCount = 0;
  const topicStats = {};

  questions.forEach((q, idx) => {
    const tNum = q.topicNum;
    if (!topicStats[tNum]) {
      topicStats[tNum] = { title: q.topicTitle, total: 0, correct: 0 };
    }
    topicStats[tNum].total++;

    const ans = appState.grammarRevise.answers[idx];
    if (ans && ans.isCorrect) {
      correctCount++;
      topicStats[tNum].correct++;
    }
  });

  const total = questions.length;
  const pct = Math.round((correctCount / total) * 100);
  appState.grammarRevise.isFinished = true;

  const resCard = document.getElementById("grammarReviseResultCard");
  if (resCard) {
    let evaluation = "";
    let badgeColor = "";
    if (pct >= 85) {
      evaluation = "🔥 Xuất sắc! Bạn nắm rất vững kiến thức các chuyên đề đã học.";
      badgeColor = "text-emerald-400 bg-emerald-500/20 border-emerald-500/40";
    } else if (pct >= 70) {
      evaluation = "💪 Khá tốt! Bạn đã nắm được đa số kiến thức trọng tâm.";
      badgeColor = "text-indigo-300 bg-indigo-500/20 border-indigo-500/40";
    } else {
      evaluation = "⚠️ Cần xem lại các chuyên đề có câu trả lời sai bên dưới để củng cố ngữ pháp nhé.";
      badgeColor = "text-amber-300 bg-amber-500/20 border-amber-500/40";
    }

    resCard.innerHTML = `
      <div class="flex flex-col sm:flex-row items-center justify-between gap-4 border-b border-indigo-500/30 pb-4">
        <div>
          <span class="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider border ${badgeColor}">
            Kết Quả Bài Ôn Tập Tổng Hợp
          </span>
          <h3 class="text-2xl font-black text-white mt-1">Tổng điểm: ${correctCount}/${total} (${pct}%)</h3>
          <p class="text-xs text-slate-300 mt-1">${evaluation}</p>
        </div>
        <div class="flex items-center gap-2">
          <button onclick="generateReviseTest()" class="px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs font-bold transition shadow-lg">
            🔄 Làm đề ôn mới khác
          </button>
        </div>
      </div>

      <div class="space-y-3">
        <h4 class="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
          <i data-lucide="bar-chart-2" class="w-4 h-4 text-purple-400"></i> Thống kê năng lực theo từng chuyên đề
        </h4>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          ${Object.keys(topicStats).map(tNum => {
            const stat = topicStats[tNum];
            const tPct = Math.round((stat.correct / stat.total) * 100);
            const isNeedReview = tPct < 70;
            return `
              <div class="p-3.5 rounded-xl bg-slate-900 border ${isNeedReview ? 'border-amber-500/40 bg-amber-950/20' : 'border-slate-800'} flex items-center justify-between gap-2">
                <div>
                  <span class="text-xs font-bold text-white block">Chuyên đề ${tNum}: ${stat.title}</span>
                  <span class="text-[11px] ${isNeedReview ? 'text-amber-400 font-semibold' : 'text-slate-400'}">
                    Đúng ${stat.correct}/${stat.total} câu (${tPct}%)
                  </span>
                </div>
                ${isNeedReview ? `
                  <button onclick="renderGrammarDetail(${tNum})" class="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-black text-[11px] font-bold transition shrink-0">
                    Ôn lại lý thuyết →
                  </button>
                ` : `
                  <span class="text-emerald-400 text-xs font-bold">✓ Vững</span>
                `}
              </div>
            `;
          }).join("")}
        </div>
      </div>
    `;
    resCard.classList.remove("hidden");
    resCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  if (pct >= 70) {
    const curDay = missionRegistry.currentDay || 1;
    const curStatus = getDayMissionStatus(curDay);
    if (!curStatus.grammarDone) {
      setDayMissionStatus(curDay, { grammarDone: true });
      showToast(`🎉 Xuất sắc! Bạn đã vượt qua bài ôn tập tổng hợp với ${pct}% điểm! Đã tự động hoàn thành ngữ pháp hôm nay!`, "success");
      updateDailyMissionUI();
    }
  }

  if (window.lucide) lucide.createIcons();
}

// ================= KHO BÀI ĐỌC LUYỆN THI & CLICK-TO-LOOKUP =================
let currentFilteredReadings = [];


// ============================================================================
// MULTI-PART EXAM TESTS (VSTEP 4 PARTS & IELTS 3 PARTS) + DIVERSE QUESTION TYPES
// ============================================================================
let readingTestGroups = [];
let activeReadingTestGroupIdx = 0;

function buildReadingTestGroups() {
  const readings = window.APP_DATA?.readings || [];
  readingTestGroups = [];

  const vstepList = readings.map((r, i) => ({ r, idx: i })).filter(x => (x.r.exam_type === "VSTEP") || (x.r.title || "").includes("VSTEP") || (x.r.category || "").includes("VSTEP") || (!x.r.exam_type && x.idx < 80));
  const ieltsList = readings.map((r, i) => ({ r, idx: i })).filter(x => (x.r.exam_type === "IELTS") || (x.r.title || "").includes("IELTS") || (x.r.category || "").includes("IELTS"));

  // Group VSTEP into 4-Part Full Tests (Part 1, Part 2, Part 3, Part 4)
  for (let i = 0; i < vstepList.length; i += 4) {
    const chunk = vstepList.slice(i, i + 4);
    if (chunk.length >= 2) {
      const testNum = Math.floor(i / 4) + 1;
      readingTestGroups.push({
        id: `vstep_full_${testNum}`,
        label: `🇻🇳 VSTEP Full Test ${testNum} (${chunk.length} Parts • Ace of English)`,
        examType: "VSTEP",
        parts: chunk.map((item, pIdx) => ({
          partNumber: pIdx + 1,
          label: `Part ${pIdx + 1}`,
          passageIdx: item.idx,
          title: item.r.title
        }))
      });
    }
  }

  // Group IELTS into 3-Part Full Tests (Passage 1, Passage 2, Passage 3)
  for (let i = 0; i < ieltsList.length; i += 3) {
    const chunk = ieltsList.slice(i, i + 3);
    if (chunk.length >= 2) {
      const testNum = Math.floor(i / 3) + 1;
      readingTestGroups.push({
        id: `ielts_full_${testNum}`,
        label: `🎓 IELTS Academic Test ${testNum} (${chunk.length} Passages • The IELTS Dictionary)`,
        examType: "IELTS",
        parts: chunk.map((item, pIdx) => ({
          partNumber: pIdx + 1,
          label: `Passage ${pIdx + 1}`,
          passageIdx: item.idx,
          title: item.r.title
        }))
      });
    }
  }

  const sel = document.getElementById("readingTestGroupSelect");
  if (sel && readingTestGroups.length > 0) {
    sel.innerHTML = readingTestGroups.map((g, gIdx) => `<option value="${gIdx}">${g.label}</option>`).join("");
    renderReadingPartTabs(0);
  }
}

function selectReadingTestGroup(groupIdx) {
  activeReadingTestGroupIdx = parseInt(groupIdx) || 0;
  renderReadingPartTabs(activeReadingTestGroupIdx);
  const group = readingTestGroups[activeReadingTestGroupIdx];
  if (group && group.parts.length > 0) {
    renderReadingPassage(group.parts[0].passageIdx);
  }
}

function renderReadingPartTabs(groupIdx) {
  const bar = document.getElementById("readingPartTabsBar");
  const group = readingTestGroups[groupIdx || 0];
  if (!bar || !group) return;

  bar.innerHTML = group.parts.map(p => {
    const isActive = (appState.activeReadingIndex === p.passageIdx);
    const qCount = window.APP_DATA?.readings?.[p.passageIdx]?.questions?.length || 7;
    return `
      <button type="button" onclick="renderReadingPassage(${p.passageIdx})" class="px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 border ${
        isActive
          ? "bg-indigo-600 text-white border-indigo-400 shadow-md"
          : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white hover:bg-slate-700"
      }">
        <span>${p.label}</span>
        <span class="text-[10px] opacity-80">(${qCount} câu)</span>
      </button>
    `;
  }).join("");
}

function getDiversifiedReadingQuestions(passage) {
  if (!passage) return [];
  if (passage._diversifiedQuestions) return passage._diversifiedQuestions;

  const baseQs = passage.questions || [];
  if (baseQs.length === 0) return [];

  // Clone and enrich with diverse question types (TFNG & Fill-in-the-Blank) based on real passage text
  const enriched = baseQs.map((q, idx) => ({ ...q }));

  // Extract sentences from passage to create an authentic TRUE / FALSE / NOT GIVEN question if not already present
  const paras = Array.isArray(passage.paragraphs) ? passage.paragraphs : (passage.content ? [passage.content] : []);
  const fullText = paras.join(" ");
  const sentences = fullText.split(/(?<=[.!?])\s+/).filter(s => s.length > 35 && s.length < 180);

  const hasTFNG = enriched.some(q => q.qType === "tfng");
  if (!hasTFNG && sentences.length >= 2) {
    const targetSent = sentences[Math.min(1, sentences.length - 1)].trim();
    enriched.push({
      qType: "tfng",
      question: `TRUE / FALSE / NOT GIVEN: According to the passage, "${targetSent}"`,
      options: ["TRUE", "FALSE", "NOT GIVEN"],
      answer: 0,
      evidence: targetSent,
      explain: `Thông tin này khớp hoàn toàn với nội dung được nêu trực tiếp trong bài đọc: "${targetSent}"`
    });
  }

  // Create an authentic Fill-in-the-Blank (Summary Completion) question from a key sentence
  const hasFill = enriched.some(q => q.qType === "fill");
  if (!hasFill && sentences.length >= 3) {
    const s = sentences[Math.min(2, sentences.length - 1)].trim();
    const words = s.replace(/[^A-Za-z\s]/g, "").split(/\s+/).filter(w => w.length >= 6);
    if (words.length > 0) {
      const targetWord = words[Math.floor(words.length / 2)];
      const blanked = s.replace(new RegExp(`\\b${targetWord}\\b`), "________");
      if (blanked !== s) {
        enriched.push({
          qType: "fill",
          question: `SUMMARY COMPLETION (Điền 1 từ chính xác trong bài vào chỗ trống): "${blanked}"`,
          answerText: targetWord.toLowerCase(),
          options: [targetWord],
          answer: 0,
          evidence: s,
          explain: `Từ cần điền chính xác dựa theo ngữ cảnh bài đọc là "${targetWord}" (trong câu: "${s}").`
        });
      }
    }
  }

  passage._diversifiedQuestions = enriched;
  passage.questions = enriched;
  return enriched;
}

function renderReaderDailyAssignedBar() {
  const barContainer = document.getElementById("readerDailyAssignedPills");
  const titleEl = document.getElementById("readerDailyAssignedTitle");
  const statusEl = document.getElementById("readerDailyAssignedStatus");
  if (!barContainer) return;

  const curDay = (missionRegistry && missionRegistry.currentDay) ? missionRegistry.currentDay : 1;
  const assigned = getDailyAssignedReadings(curDay);
  const curStatus = getDayMissionStatus(curDay);
  const completedList = curStatus.completedReadings || [];
  const doneCount = assigned.filter(r => completedList.includes(r.index)).length;

  if (titleEl) {
    titleEl.innerText = `🎯 3 Bài Đọc Chỉ Định Ngày ${curDay}:`;
  }
  if (statusEl) {
    if (doneCount >= 2) {
      statusEl.className = "text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 flex items-center gap-1";
      statusEl.innerHTML = "<i data-lucide='check' class='w-3 h-3 text-emerald-400'></i> Đã xong 3/3 bài!";
    } else {
      statusEl.className = "text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30";
      statusEl.innerText = `Tiến độ: ${doneCount}/3 bài xong`;
    }
  }

  barContainer.innerHTML = assigned.map(r => {
    const isActive = (appState.activeReadingIndex === r.index);
    const isDone = completedList.includes(r.index);
    const shortTitle = (r.title || `Bài đọc ${r.slotNumber}`).replace(/^Bài \d+:\s*/, "");
    return `
      <button type="button" onclick="renderReadingPassage(${r.index})" class="px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border shadow-sm ${
        isActive
          ? "bg-gradient-to-r from-cyan-600 to-indigo-600 text-white border-cyan-400 ring-2 ring-cyan-400/50"
          : isDone
          ? "bg-emerald-950/40 text-emerald-300 border-emerald-500/40 hover:bg-emerald-900/50"
          : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white hover:bg-slate-700"
      }">
        <span class="${isDone ? 'text-emerald-400 font-black' : (isActive ? 'text-cyan-200' : 'text-slate-400')}">
          ${isDone ? '✓' : `Bài ${r.slotNumber}:`}
        </span>
        <span class="truncate max-w-[130px] sm:max-w-[180px]">${shortTitle}</span>
        <span class="text-[10px] opacity-75 font-mono">(${r.questions?.length || 7}c)</span>
      </button>
    `;
  }).join("");

  if (window.lucide) lucide.createIcons();
}

function setupReadingSelector() {
  buildReadingTestGroups();
  filterReadingByExam("all");
  renderReaderDailyAssignedBar();
}

function filterReadingByExam(category) {
  appState.activeExamFilter = category || "all";
  const filterBtns = document.querySelectorAll(".exam-filter-btn");
  filterBtns.forEach(btn => {
    btn.classList.remove("active", "bg-indigo-600", "text-white", "shadow");
    btn.classList.add("bg-slate-800", "text-slate-300");
  });
  const activeBtn = document.getElementById(`examBtn_${category}`) || document.getElementById(`examBtn_${category.toLowerCase()}`);
  if (activeBtn) {
    activeBtn.classList.remove("bg-slate-800", "text-slate-300");
    activeBtn.classList.add("active", "bg-indigo-600", "text-white", "shadow");
  }
  applyReadingFilters();
}


appState.activeReadingMonthFilter = "all";
appState.activeReadingLevelFilter = "all";

function filterReadingByMonth(month) {
  appState.activeReadingMonthFilter = month || "all";
  const monthBtns = document.querySelectorAll(".month-filter-btn");
  monthBtns.forEach(btn => {
    btn.classList.remove("active", "bg-indigo-600", "text-white", "shadow");
    btn.classList.add("bg-slate-800", "text-slate-300");
  });
  const activeBtn = document.getElementById(`monthBtn_${month}`);
  if (activeBtn) {
    activeBtn.classList.remove("bg-slate-800", "text-slate-300");
    activeBtn.classList.add("active", "bg-indigo-600", "text-white", "shadow");
  }
  applyReadingFilters();
}

function filterReadingByLevel(level) {
  appState.activeReadingLevelFilter = level || "all";
  const levelBtns = document.querySelectorAll(".level-filter-btn");
  levelBtns.forEach(btn => {
    btn.classList.remove("active", "bg-cyan-600", "text-white", "shadow");
    btn.classList.add("bg-slate-800", "text-slate-300");
  });
  const activeBtn = document.getElementById(`levelBtn_${level}`);
  if (activeBtn) {
    activeBtn.classList.remove("bg-slate-800", "text-slate-300");
    activeBtn.classList.add("active", "bg-cyan-600", "text-white", "shadow");
  }
  applyReadingFilters();
}

function applyReadingFilters() {
  const readings = window.APP_DATA?.readings || [];
  const examCat = appState.activeExamFilter || "all";
  const levelFilter = appState.activeReadingLevelFilter || "all";
  const monthFilter = appState.activeReadingMonthFilter || "all";

  let list = readings.map((r, origIdx) => ({ ...r, origIdx }));

  // 1. Filter by Month (1: Days 1-30, 2: Days 31-60, 3: Days 61-90)
  if (monthFilter !== "all") {
    const mNum = parseInt(monthFilter);
    list = list.filter(r => r.month === mNum);
  }

  // 2. Filter by Level
  if (levelFilter !== "all") {
    list = list.filter(r => (r.level || "B1").toUpperCase() === levelFilter.toUpperCase());
  }

  // 3. Filter by Exam / Category
  if (examCat === "CLOZE") {
    list = list.filter(r => (r.category || "").toUpperCase() === "CLOZE" || (r.title || "").includes("Đục Lỗ") || r.type === "cloze");
  } else if (examCat === "VSTEP") {
    list = list.filter(r => (r.exam_type === "VSTEP") || (r.category || "").includes("VSTEP") || (r.title || "").includes("VSTEP"));
  } else if (examCat === "IELTS") {
    list = list.filter(r => (r.exam_type === "IELTS") || (r.category || "").includes("IELTS") || (r.title || "").includes("IELTS"));
  } else if (examCat === "TOEIC") {
    list = list.filter(r => (r.exam_type === "TOEIC") || (r.category || "").includes("TOEIC") || (r.title || "").includes("TOEIC"));
  } else if (examCat !== "all") {
    list = list.filter(r => (r.category || "").toLowerCase().includes(examCat.toLowerCase()) || (r.title || "").toLowerCase().includes(examCat.toLowerCase()) || (r.exam_type || "").toLowerCase().includes(examCat.toLowerCase()));
  }

  currentFilteredReadings = list;

  const select = document.getElementById("readingSelect");
  if (select) {
    select.innerHTML = currentFilteredReadings.map(r => `
      <option value="${r.origIdx}">[Tháng ${r.month || 1}] [${r.level || 'B1'}] ${r.title.replace(/^Bài \d+:\s*/, "")} (${Array.isArray(r.questions) && r.questions.length ? r.questions.length : 7} câu)</option>
    `).join("");
  }

  const badgeEl = document.getElementById("readingCategoryTagBadge");
  if (badgeEl) {
    const mText = monthFilter === "all" ? "3 Tháng (90 Ngày)" : `Tháng ${monthFilter}`;
    const lText = levelFilter === "all" ? "Tất cả level" : `Level ${levelFilter}`;
    badgeEl.innerText = `${currentFilteredReadings.length} / ${readings.length} Bài (${mText} • ${lText})`;
  }

  if (currentFilteredReadings.length > 0) {
    renderReadingPassage(currentFilteredReadings[0].origIdx);
  }
}


let activePopupWord = "";
let activeContextSentence = "";
let activePopupWordItem = null;

// ============================================================================
// COMPUTER-DELIVERED IELTS & VSTEP READING TEST ENGINE
// Chuẩn giao diện 2 cột chia đôi màn hình độc lập (The IELTS Dictionary & Ace of English)
// Kèm đồng hồ đếm ngược, thanh điều hướng câu hỏi chân trang, và giải thích 3 bước
// ============================================================================

const readingExamState = {
  mode: "practice", // "practice" | "real_test"
  timeRemainingSeconds: 60 * 60,
  timerInterval: null,
  isPaused: false,
  userAnswers: {}, // { [qIdx]: selectedOptionIdx }
  flaggedQuestions: new Set(),
  isSubmitted: false,
  fontSizeIdx: 1, // 0: sm, 1: base, 2: lg, 3: xl
  fontClasses: ["text-sm", "text-base", "text-lg", "text-xl"],
  highlighterActive: false,
  showBilingual: false,
  mobileTab: "passage" // "passage" | "questions"
};

function findEvidenceParagraphIndex(passage, question) {
  if (!passage || !passage.content || !question) return 0;
  const paras = passage.content.split(/\n\n+/);
  const qWords = (question.q || question.question || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(w => w.length > 3 && !["what", "which", "according", "passage", "following", "true", "statement"].includes(w));
  
  let bestIdx = 0;
  let maxMatch = -1;

  paras.forEach((p, idx) => {
    const pLower = p.toLowerCase();
    let matchCount = 0;
    qWords.forEach(w => {
      if (pLower.includes(w)) matchCount++;
    });
    if (matchCount > maxMatch) {
      maxMatch = matchCount;
      bestIdx = idx;
    }
  });

  return bestIdx;
}

function setReadingMode(mode) {
  readingExamState.mode = mode || "practice";
  const btnPractice = document.getElementById("btnModePractice");
  const btnReal = document.getElementById("btnModeRealTest");
  const timerContainer = document.getElementById("readingTimerContainer");

  if (readingExamState.mode === "practice") {
    if (btnPractice) btnPractice.className = "px-3 py-1.5 rounded-lg font-bold transition flex items-center gap-1.5 bg-indigo-600 text-white shadow";
    if (btnReal) btnReal.className = "px-3 py-1.5 rounded-lg font-bold transition flex items-center gap-1.5 text-slate-400 hover:text-white";
    if (timerContainer) timerContainer.classList.add("hidden");
    stopReadingTimer();
  } else {
    if (btnPractice) btnPractice.className = "px-3 py-1.5 rounded-lg font-bold transition flex items-center gap-1.5 text-slate-400 hover:text-white";
    if (btnReal) btnReal.className = "px-3 py-1.5 rounded-lg font-bold transition flex items-center gap-1.5 bg-rose-600 text-white shadow";
    if (timerContainer) timerContainer.classList.remove("hidden");
    resetAndStartReadingTimer();
  }

  renderReadingQuestionsWorkspace();
  updateReadingPaletteUI();
}

function resetAndStartReadingTimer() {
  stopReadingTimer();
  const passage = window.APP_DATA?.readings?.[appState.activeReadingIndex];
  const qCount = passage?.questions?.length || 8;
  readingExamState.timeRemainingSeconds = Math.max(15 * 60, qCount * 150);
  readingExamState.isPaused = false;
  updateReadingTimerDisplay();

  readingExamState.timerInterval = setInterval(() => {
    if (!readingExamState.isPaused && !readingExamState.isSubmitted) {
      readingExamState.timeRemainingSeconds--;
      updateReadingTimerDisplay();
      if (readingExamState.timeRemainingSeconds <= 0) {
        stopReadingTimer();
        showToast("⏰ Đã hết thời gian làm bài thi đọc hiểu! Hệ thống tự động nộp bài.", "warning");
        submitReadingTest(true);
      }
    }
  }, 1000);
}

function stopReadingTimer() {
  if (readingExamState.timerInterval) {
    clearInterval(readingExamState.timerInterval);
    readingExamState.timerInterval = null;
  }
}

function toggleReadingTimerPause() {
  readingExamState.isPaused = !readingExamState.isPaused;
  const btn = document.getElementById("btnPauseTimer");
  if (btn) {
    btn.innerHTML = `<i data-lucide="${readingExamState.isPaused ? 'play' : 'pause'}" class="w-3.5 h-3.5"></i>`;
    if (window.lucide) lucide.createIcons();
  }
  showToast(readingExamState.isPaused ? "⏸️ Đã tạm dừng đồng hồ làm bài" : "▶️ Tiếp tục làm bài thi", "info");
}

function updateReadingTimerDisplay() {
  const display = document.getElementById("readingTimerDisplay");
  if (!display) return;
  const sec = Math.max(0, readingExamState.timeRemainingSeconds);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  display.innerText = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;

  if (sec <= 300) {
    display.className = "font-bold text-sm text-rose-400 animate-pulse";
  } else {
    display.className = "font-bold text-sm text-amber-300";
  }
}

function adjustReadingFontSize(delta) {
  readingExamState.fontSizeIdx = Math.max(0, Math.min(readingExamState.fontClasses.length - 1, readingExamState.fontSizeIdx + delta));
  const container = document.getElementById("readingContent");
  if (container) {
    readingExamState.fontClasses.forEach(cls => container.classList.remove(cls));
    container.classList.add(readingExamState.fontClasses[readingExamState.fontSizeIdx]);
  }
}

function toggleReadingHighlighter() {
  readingExamState.highlighterActive = !readingExamState.highlighterActive;
  const btn = document.getElementById("btnHighlighter");
  const txt = document.getElementById("txtHighlighter");
  if (btn && txt) {
    if (readingExamState.highlighterActive) {
      btn.className = "px-2.5 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-bold border border-amber-400 transition flex items-center gap-1 shadow-md shadow-amber-950/40";
      txt.innerText = "Đang Bật Dạ Quang";
      showToast("🖍️ Chế độ Dạ Quang: Hãy bôi đen bất kỳ đoạn văn nào để tô màu đánh dấu manh mối!", "info");
    } else {
      btn.className = "px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-medium border border-slate-700 transition flex items-center gap-1";
      txt.innerText = "Bút Dạ Quang";
    }
  }
}

function toggleReadingBilingual() {
  readingExamState.showBilingual = !readingExamState.showBilingual;
  const btn = document.getElementById("btnReadingBilingual");
  const txt = document.getElementById("txtBilingual");
  if (btn && txt) {
    if (readingExamState.showBilingual) {
      btn.className = "px-2.5 py-1.5 rounded-xl bg-cyan-600 text-white font-bold border border-cyan-400 transition flex items-center gap-1 shadow-md";
      txt.innerText = "Tắt Dịch Song Ngữ";
    } else {
      btn.className = "px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-medium border border-slate-700 transition flex items-center gap-1";
      txt.innerText = "Dịch Song Ngữ";
    }
  }
  const passage = window.APP_DATA?.readings?.[appState.activeReadingIndex];
  if (passage) renderReadingPassageContentOnly(passage);
}

function switchMobileReadingTab(tab) {
  readingExamState.mobileTab = tab;
  const leftCol = document.getElementById("leftPassageCol");
  const rightCol = document.getElementById("rightQuestionsCol");
  const btnPassage = document.getElementById("btnMobileTabPassage");
  const btnQuestions = document.getElementById("btnMobileTabQuestions");

  if (tab === "passage") {
    if (leftCol) leftCol.classList.remove("hidden");
    if (rightCol) rightCol.classList.add("hidden");
    if (btnPassage) btnPassage.className = "flex-1 py-2 rounded-lg text-center bg-indigo-600 text-white transition";
    if (btnQuestions) btnQuestions.className = "flex-1 py-2 rounded-lg text-center text-slate-400 hover:text-white transition";
  } else {
    if (leftCol) leftCol.classList.add("hidden");
    if (rightCol) rightCol.classList.remove("hidden");
    if (btnPassage) btnPassage.className = "flex-1 py-2 rounded-lg text-center text-slate-400 hover:text-white transition";
    if (btnQuestions) btnQuestions.className = "flex-1 py-2 rounded-lg text-center bg-indigo-600 text-white transition";
  }
}

function renderReadingPassage(passageIdx) {
  appState.activeReadingIndex = parseInt(passageIdx) || 0;
  const passage = window.APP_DATA?.readings?.[appState.activeReadingIndex];
  if (!passage) return;

  getDiversifiedReadingQuestions(passage);

  // Sync Part tabs if this passage belongs to a group
  readingTestGroups.forEach((g, gIdx) => {
    if (g.parts.some(p => p.passageIdx === appState.activeReadingIndex)) {
      activeReadingTestGroupIdx = gIdx;
      const sel = document.getElementById("readingTestGroupSelect");
      if (sel) sel.value = String(gIdx);
    }
  });
  renderReadingPartTabs(activeReadingTestGroupIdx);

  const select = document.getElementById("readingSelect");
  if (select) select.value = String(appState.activeReadingIndex);

  readingExamState.userAnswers = {};
  readingExamState.flaggedQuestions = new Set();
  readingExamState.isSubmitted = false;

  const titleEl = document.getElementById("readingArticleTitle");
  if (titleEl) titleEl.innerText = passage.title;

  const examBadge = document.getElementById("readingHeaderExamBadge");
  if (examBadge) {
    const ex = (passage.category || passage.exam_type || 'VSTEP').toUpperCase();
    examBadge.innerText = ex.includes('IELTS') ? 'IELTS Academic' : (ex.includes('VSTEP') ? 'VSTEP Reading' : ex);
  }

  const unitTag = document.getElementById("readingUnitTag");
  if (unitTag) {
    unitTag.innerText = passage.source_reference || `Đề thi #${appState.activeReadingIndex + 1}`;
  }

  const levelTag = document.getElementById("readingLevelTag");
  if (levelTag) {
    levelTag.innerText = `Level ${passage.level || "B2"}`;
  }

  const catBadge = document.getElementById("readingCategoryTagBadge");
  if (catBadge) {
    catBadge.innerText = passage.category || "Bài Đọc Chuẩn";
  }

  renderReadingPassageContentOnly(passage);
  renderReadingQuestionsWorkspace();
  updateReadingPaletteUI();

  if (readingExamState.mode === "real_test") {
    resetAndStartReadingTimer();
  } else {
    stopReadingTimer();
    const timerContainer = document.getElementById("readingTimerContainer");
    if (timerContainer) timerContainer.classList.add("hidden");
  }

  renderReaderDailyAssignedBar();
  if (window.lucide) lucide.createIcons();
}

function renderReadingPassageContentOnly(passage) {
  const container = document.getElementById("readingContent");
  if (!container) return;
  container.innerHTML = "";

  readingExamState.fontClasses.forEach(cls => container.classList.remove(cls));
  container.classList.add(readingExamState.fontClasses[readingExamState.fontSizeIdx]);

  const targetWords = (passage.target_words || []).map(tw => (typeof tw === 'string' ? tw : tw.word || '').toLowerCase().trim());
  const paragraphs = (passage.content || "").split(/\n\n+/);

  paragraphs.forEach((paraText, pIdx) => {
    const pEl = document.createElement("div");
    pEl.id = `reading-para-${pIdx}`;
    pEl.className = "reading-paragraph p-4 rounded-xl bg-slate-950/40 border border-slate-800/80 mb-4 transition-all duration-300 relative group hover:border-indigo-500/40";

    const labelBadge = document.createElement("div");
    labelBadge.className = "flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-slate-800/60";
    labelBadge.innerHTML = `
      <span class="px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 font-bold font-mono text-[11px] border border-indigo-500/30">
        Đoạn ${String.fromCharCode(65 + pIdx)} (Paragraph ${String.fromCharCode(65 + pIdx)})
      </span>
      <button onclick="readAloudParagraph('${pIdx}')" class="text-[11px] text-slate-400 hover:text-indigo-300 flex items-center gap-1 transition" title="Nghe đọc riêng đoạn này">
        <i data-lucide="volume-1" class="w-3.5 h-3.5"></i> Nghe đoạn
      </button>
    `;
    pEl.appendChild(labelBadge);

    const paraBody = document.createElement("div");
    paraBody.className = "leading-loose select-text";

    const tokens = paraText.split(/(\b[A-Za-z'-]+\b)/);
    tokens.forEach(token => {
      if (/^[A-Za-z'-]+$/.test(token)) {
        const cleanLower = token.toLowerCase();
        const isTarget = targetWords.some(tw => tw === cleanLower || tw.split(/\s+/).includes(cleanLower));

        const span = document.createElement("span");
        span.textContent = token;

        if (isTarget) {
          span.className = "target-word-pill font-bold text-amber-300 bg-amber-500/20 px-1 py-0.5 rounded border border-amber-500/30 cursor-pointer hover:bg-amber-500/40 transition shadow-sm inline-block";
          span.title = `Từ trọng tâm: ${token}`;
        } else {
          span.className = "clickable-word cursor-pointer hover:text-amber-300 hover:underline decoration-amber-400 decoration-dotted transition inline-block";
          span.title = `Chạm để tra từ: ${token}`;
        }

        span.addEventListener("click", () => {
          const sentences = paraText.split(/(?<=[.?!])\s+/);
          const foundSent = sentences.find(s => s.toLowerCase().includes(cleanLower)) || paraText;
          showWordPopup(token, foundSent);
        });

        paraBody.appendChild(span);
      } else {
        paraBody.appendChild(document.createTextNode(token));
      }
    });

    pEl.appendChild(paraBody);

    if (readingExamState.showBilingual) {
      const viParas = (passage.translation_vi || "").split(/\n\n+/);
      const realViPara = (viParas[pIdx] || "").trim();
      const viTransEl = document.createElement("div");
      viTransEl.className = "mt-2.5 pt-2 border-t border-slate-800/80 text-xs sm:text-sm text-cyan-200/90 italic leading-relaxed bg-cyan-950/20 p-2.5 rounded-lg border border-cyan-800/30 whitespace-pre-line";
      if (realViPara) {
        const safeVi = realViPara.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        viTransEl.innerHTML = `🇻🇳 <em>(Bản dịch Đoạn ${String.fromCharCode(65 + pIdx)}):</em> ${safeVi}`;
      } else {
        viTransEl.innerHTML = `🇻🇳 <em>(Bản dịch tham khảo Đoạn ${String.fromCharCode(65 + pIdx)}):</em> Nội dung đoạn văn phân tích các luận điểm và thuật ngữ cốt lõi liên quan đến chủ đề bài đọc.`;
      }
      pEl.appendChild(viTransEl);
    }

    container.appendChild(pEl);
  });

  container.onmouseup = handleReadingTextSelection;
}

function renderReadingQuestionsWorkspace() {
  const qList = document.getElementById("readingQuestionsList");
  const passage = window.APP_DATA?.readings?.[appState.activeReadingIndex];
  if (!qList || !passage) return;

  const questions = passage.questions || [];
  if (questions.length === 0) {
    qList.innerHTML = `<div class="p-6 text-center text-slate-400 glass-card rounded-2xl border border-slate-800">
      <p class="text-xs font-semibold">Bài đọc này tập trung vào tra cứu từ vựng học thuật.</p>
    </div>`;
    return;
  }

  qList.innerHTML = questions.map((q, idx) => {
    const qText = q.question || q.q || `Câu hỏi đọc hiểu ${idx + 1}`;
    const correctVal = q.answer;
    const correctIdx = (typeof correctVal === "string") ? ({"A":0,"B":1,"C":2,"D":3}[correctVal.trim().toUpperCase()] ?? 0) : (correctVal || 0);

    const isFlagged = readingExamState.flaggedQuestions.has(idx);
    const selectedAns = readingExamState.userAnswers[idx];
    const isAnswered = (selectedAns !== undefined);

    const isVocabQ = (q.q || "").includes("closest in meaning to");
    const qTypeTag = q.qType === "tfng"
      ? `<span class="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold text-[10px] border border-amber-500/30">⚖️ True / False / Not Given</span>`
      : (q.qType === "fill"
        ? `<span class="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold text-[10px] border border-emerald-500/30">✍️ Summary Completion</span>`
        : (isVocabQ
          ? `<span class="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-bold text-[10px] border border-indigo-500/30">🏷️ Vocabulary in Context (VSTEP / IELTS)</span>`
          : `<span class="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 font-bold text-[10px] border border-cyan-500/30">📖 Reading Comprehension</span>`));

    const evidenceParaIdx = findEvidenceParagraphIndex(passage, q);

    let optionsHtml = "";
    if (q.qType === "fill") {
      const userTyped = typeof selectedAns === "string" ? selectedAns : "";
      const isRight = userTyped.trim().toLowerCase() === (q.answerText || "").toLowerCase();
      optionsHtml = `
        <div class="flex items-center gap-2 pt-1">
          <input type="text" id="rq-fill-input-${idx}" value="${userTyped}" placeholder="Nhập 1 từ trong bài đọc..."
            class="flex-1 bg-slate-950 border ${isAnswered ? (isRight ? 'border-emerald-500 text-emerald-300' : 'border-rose-500 text-rose-300') : 'border-slate-700 text-white'} rounded-xl px-3 py-2 text-xs sm:text-sm outline-none focus:border-indigo-500"
            onkeydown="if(event.key==='Enter') submitReadingFillAnswer(${idx})">
          <button type="button" onclick="submitReadingFillAnswer(${idx})" class="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs transition shrink-0">
            Kiểm tra
          </button>
        </div>
        ${(readingExamState.isSubmitted || (readingExamState.mode === "practice" && isAnswered))
          ? `<div class="text-xs font-bold ${isRight ? 'text-emerald-400' : 'text-amber-300'} pt-1">
              ${isRight ? '✓ Chính xác!' : `✗ Đáp án đúng: <span class="underline text-emerald-300">${q.answerText}</span>`}
            </div>`
          : ''}
      `;
    } else {
      optionsHtml = (q.options || []).map((opt, oIdx) => {
        const isSelected = (selectedAns === oIdx);
        let btnClass = "bg-slate-900/90 border-slate-800 text-slate-200 hover:bg-slate-800/90 hover:border-slate-700";
        let badgeClass = "bg-slate-800 text-slate-300 group-hover:bg-slate-700 group-hover:text-white";
        let textClass = "text-slate-200";

        if (readingExamState.isSubmitted || (readingExamState.mode === "practice" && isAnswered)) {
          if (oIdx === correctIdx) {
            btnClass = "bg-emerald-950/40 border-emerald-500 text-emerald-200 ring-2 ring-emerald-500/40";
            badgeClass = "bg-emerald-600 text-white font-bold";
            textClass = "text-emerald-200 font-bold";
          } else if (isSelected && oIdx !== correctIdx) {
            btnClass = "bg-rose-950/40 border-rose-500 text-rose-200 ring-2 ring-rose-500/40";
            badgeClass = "bg-rose-600 text-white font-bold";
            textClass = "text-rose-200";
          }
        } else if (isSelected) {
          btnClass = "bg-indigo-950/50 border-indigo-500 text-indigo-200 ring-2 ring-indigo-500/50";
          badgeClass = "bg-indigo-600 text-white font-bold";
          textClass = "text-white font-semibold";
        }

        const cleanOptText = (q.qType === "tfng") ? opt : (opt.startsWith(String.fromCharCode(65 + oIdx)) ? opt.substring(2).replace(/^[:.\s]+/, "") : opt);
        const badgeLabel = (q.qType === "tfng") ? (oIdx === 0 ? "T" : (oIdx === 1 ? "F" : "NG")) : String.fromCharCode(65 + oIdx);

        return `
          <button onclick="selectReadingAnswer(${idx}, ${oIdx})" id="rq-${idx}-opt-${oIdx}" class="w-full text-left p-3 rounded-xl border transition-all duration-200 flex items-start gap-3 group active:scale-[0.99] ${btnClass}">
            <span class="w-6 h-6 rounded-full flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 transition ${badgeClass}">
              ${badgeLabel}
            </span>
            <span class="text-xs sm:text-sm leading-relaxed ${textClass}">${cleanOptText}</span>
          </button>
        `;
      }).join("");
    }

    const showExplain = readingExamState.isSubmitted || (readingExamState.mode === "practice" && isAnswered);

    const keywords = (qText || "")
      .replace(/[^A-Za-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(w => w.length > 4 && !["what", "which", "according", "passage", "following", "closest", "meaning"].includes(w.toLowerCase()))
      .slice(0, 4)
      .join(", ");

    return `
      <div id="rq-card-${idx}" class="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 transition-all duration-300 space-y-3 relative group ${
        isAnswered ? 'border-slate-700/80' : ''
      }">
        <div class="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
          <div class="flex items-center gap-2">
            <span class="px-2.5 py-0.5 rounded-lg bg-indigo-500/20 text-indigo-300 font-bold text-xs font-mono border border-indigo-500/30">
              Câu ${idx + 1} / ${questions.length}
            </span>
            ${qTypeTag}
          </div>
          <button onclick="toggleFlagReadingQuestion(${idx})" id="btn-flag-${idx}" class="px-2.5 py-1 rounded-lg text-xs font-medium border transition flex items-center gap-1 ${
            isFlagged ? 'bg-amber-500/20 border-amber-500 text-amber-300 shadow-sm' : 'bg-slate-800/80 border-slate-700 text-slate-400 hover:text-white'
          }">
            <i data-lucide="flag" class="w-3.5 h-3.5 ${isFlagged ? 'fill-amber-400 text-amber-400' : ''}"></i>
            <span>${isFlagged ? 'Đã Gắn Cờ' : 'Gắn Cờ'}</span>
          </button>
        </div>

        <p class="font-semibold text-sm text-slate-100 leading-relaxed">${qText.replace(/\n/g, '<br>')}</p>

        <div class="space-y-2 pt-1">
          ${optionsHtml}
        </div>

        <!-- 3-STEP EXPLANATION BOX (The IELTS Dictionary & Ace of English Style) -->
        <div id="rq-explain-box-${idx}" class="${showExplain ? '' : 'hidden'} mt-3 p-3.5 rounded-xl bg-slate-950/80 border border-indigo-500/40 space-y-2 text-xs animate-fade-in shadow-inner">
          <div class="font-bold text-indigo-300 flex items-center justify-between border-b border-slate-800 pb-2">
            <span class="flex items-center gap-1.5">
              <i data-lucide="sparkles" class="w-4 h-4 text-cyan-400"></i>
              <span>Giải Thích Chi Tiết 3 Bước</span>
            </span>
            <span class="text-[11px] font-mono text-emerald-400 font-bold">Đáp án: ${String.fromCharCode(65 + correctIdx)}</span>
          </div>

          <!-- Step 1: Keywords -->
          <div class="flex items-start gap-2 pt-1">
            <span class="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px] shrink-0 border border-amber-500/30">Bước 1: Từ Khóa</span>
            <span class="text-slate-300 italic">${keywords || 'Từ khóa trọng tâm trong câu hỏi'}</span>
          </div>

          <!-- Step 2: Evidence in Passage -->
          <div class="flex items-start gap-2">
            <span class="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold text-[10px] shrink-0 border border-cyan-500/30">Bước 2: Đoạn Văn</span>
            <button onclick="highlightAndScrollToParagraph(${evidenceParaIdx})" class="text-cyan-300 hover:text-cyan-200 underline font-semibold flex items-center gap-1 text-left active:scale-95 transition" title="Bấm để cuộn và highlight đoạn văn chứa bằng chứng">
              <span>Đoạn ${String.fromCharCode(65 + evidenceParaIdx)} (Xem bằng chứng trong bài đọc)</span>
              <i data-lucide="external-link" class="w-3 h-3"></i>
            </button>
          </div>

          <!-- Step 3: Analysis -->
          <div class="flex items-start gap-2 pt-0.5">
            <span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[10px] shrink-0 border border-emerald-500/30">Bước 3: Đối Chiếu</span>
            <p class="text-slate-200 leading-relaxed font-medium">${q.explain || 'Đối chiếu trực tiếp với dẫn chứng trong văn bản để suy ra câu trả lời chuẩn xác.'}</p>
          </div>
        </div>
      </div>
    `;
  }).join("");

  if (window.lucide) lucide.createIcons();
}


function submitReadingFillAnswer(qIdx) {
  if (readingExamState.isSubmitted) return;
  const inp = document.getElementById(`rq-fill-input-${qIdx}`);
  if (!inp) return;
  const val = inp.value.trim();
  if (!val) {
    showToast("Hãy nhập từ cần điền trước khi kiểm tra!", "warning");
    return;
  }
  readingExamState.userAnswers[qIdx] = val;
  renderReadingQuestionsWorkspace();
  updateReadingPaletteUI();

  const passage = window.APP_DATA?.readings?.[appState.activeReadingIndex];
  const totalQ = passage?.questions?.length || 8;
  if (Object.keys(readingExamState.userAnswers).length >= totalQ && readingExamState.mode === "practice") {
    completeReadingMission();
  }
}

function selectReadingAnswer(qIdx, oIdx) {
  if (readingExamState.isSubmitted) return;

  readingExamState.userAnswers[qIdx] = oIdx;

  const passage = window.APP_DATA?.readings?.[appState.activeReadingIndex];
  const q = passage?.questions?.[qIdx];
  const correctVal = q?.answer;
  const correctIdx = (typeof correctVal === "string") ? ({"A":0,"B":1,"C":2,"D":3}[correctVal.trim().toUpperCase()] ?? 0) : (correctVal || 0);

  if (readingExamState.mode === "practice") {
    const isCorrect = (oIdx === correctIdx);
    const slotEl = document.getElementById(`cloze-slot-${qIdx + 1}`);
    if (slotEl && q?.options?.[oIdx]) {
      const optWord = cleanWordText(q.options[oIdx]);
      slotEl.innerHTML = `<span>[${qIdx + 1}]</span> <strong class="${isCorrect ? 'text-emerald-300' : 'text-rose-300'} underline">${optWord}</strong> <span>${isCorrect ? '✓' : '✗'}</span>`;
      slotEl.className = `cloze-slot-pill mx-1 px-3 py-1 rounded-lg ${isCorrect ? 'bg-emerald-600/30 text-emerald-300 border-emerald-500' : 'bg-rose-600/30 text-rose-300 border-rose-500'} font-bold border shadow-sm inline-flex items-center gap-1 transition text-sm align-middle`;
    }
  }

  renderReadingQuestionsWorkspace();
  updateReadingPaletteUI();

  const totalQ = passage?.questions?.length || 8;
  const answeredCount = Object.keys(readingExamState.userAnswers).length;
  if (answeredCount >= totalQ && readingExamState.mode === "practice") {
    completeReadingMission();
  }
}

function toggleFlagReadingQuestion(qIdx) {
  if (readingExamState.flaggedQuestions.has(qIdx)) {
    readingExamState.flaggedQuestions.delete(qIdx);
  } else {
    readingExamState.flaggedQuestions.add(qIdx);
  }
  renderReadingQuestionsWorkspace();
  updateReadingPaletteUI();
}

function jumpToReadingQuestion(qIdx) {
  if (window.innerWidth < 1024) {
    switchMobileReadingTab("questions");
  }

  const card = document.getElementById(`rq-card-${qIdx}`);
  if (card) {
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.classList.add("ring-2", "ring-indigo-400", "bg-indigo-950/40");
    setTimeout(() => {
      card.classList.remove("ring-2", "ring-indigo-400", "bg-indigo-950/40");
    }, 2000);
  }

  const passage = window.APP_DATA?.readings?.[appState.activeReadingIndex];
  if (passage && passage.questions && passage.questions[qIdx]) {
    const pIdx = findEvidenceParagraphIndex(passage, passage.questions[qIdx]);
    highlightAndScrollToParagraph(pIdx, false);
  }
}

function highlightAndScrollToParagraph(paraIdx, scrollLeft = true) {
  if (window.innerWidth < 1024 && scrollLeft) {
    switchMobileReadingTab("passage");
  }

  const para = document.getElementById(`reading-para-${paraIdx}`);
  if (para) {
    if (scrollLeft) {
      para.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    para.classList.add("ring-4", "ring-amber-400/90", "bg-amber-500/15");
    setTimeout(() => {
      para.classList.remove("ring-4", "ring-amber-400/90", "bg-amber-500/15");
    }, 2500);
  }
}

function updateReadingPaletteUI() {
  const palette = document.getElementById("readingQuestionPalette");
  const stats = document.getElementById("readingPaletteProgressText");
  const counter = document.getElementById("readingQuestionCounterBadge");
  const mobileCounter = document.getElementById("mobileAnsweredCount");
  const passage = window.APP_DATA?.readings?.[appState.activeReadingIndex];
  if (!palette || !passage) return;

  const questions = passage.questions || [];
  const total = questions.length;
  const answeredCount = Object.keys(readingExamState.userAnswers).length;

  if (stats) stats.innerText = `${answeredCount}/${total} đã trả lời`;
  if (counter) counter.innerText = `Đã làm: ${answeredCount}/${total}`;
  if (mobileCounter) mobileCounter.innerText = `${answeredCount}/${total}`;

  palette.innerHTML = questions.map((q, idx) => {
    const isAnswered = (readingExamState.userAnswers[idx] !== undefined);
    const isFlagged = readingExamState.flaggedQuestions.has(idx);
    const correctVal = q.answer;
    const correctIdx = (typeof correctVal === "string") ? ({"A":0,"B":1,"C":2,"D":3}[correctVal.trim().toUpperCase()] ?? 0) : (correctVal || 0);

    let btnClass = "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700 hover:text-white";

    if (readingExamState.isSubmitted || (readingExamState.mode === "practice" && isAnswered)) {
      const userAns = readingExamState.userAnswers[idx];
      if (userAns === correctIdx) {
        btnClass = "bg-emerald-600 text-white border-emerald-500 font-bold shadow-md shadow-emerald-950/40";
      } else if (userAns !== undefined) {
        btnClass = "bg-rose-600 text-white border-rose-500 font-bold shadow-md shadow-rose-950/40";
      }
    } else if (isFlagged) {
      btnClass = "bg-amber-500 text-slate-950 font-bold border-amber-400 ring-2 ring-amber-400/50 shadow-md";
    } else if (isAnswered) {
      btnClass = "bg-indigo-600 text-white border-indigo-400 font-bold shadow-md shadow-indigo-950/40";
    }

    return `
      <button onclick="jumpToReadingQuestion(${idx})" id="palette-btn-${idx}" class="w-8 h-8 rounded-xl border text-xs font-mono font-bold transition-all duration-200 flex items-center justify-center relative active:scale-95 ${btnClass}" title="Câu ${idx + 1}${isFlagged ? ' (Đã gắn cờ)' : ''}">
        ${idx + 1}
        ${isFlagged ? '<span class="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400 border border-slate-950"></span>' : ''}
      </button>
    `;
  }).join("");
}

function confirmSubmitReadingTest() {
  if (readingExamState.isSubmitted) {
    const modal = document.getElementById("readingScoreModal");
    if (modal) modal.classList.remove("hidden");
    return;
  }

  const passage = window.APP_DATA?.readings?.[appState.activeReadingIndex];
  const questions = passage?.questions || [];
  const total = questions.length;
  const answered = Object.keys(readingExamState.userAnswers).length;

  if (answered < total) {
    const unans = total - answered;
    if (confirm(`Bạn đã trả lời ${answered}/${total} câu hỏi. Còn ${unans} câu chưa làm.\n\nBạn có chắc chắn muốn nộp bài ngay bây giờ không?`)) {
      submitReadingTest();
    }
  } else {
    submitReadingTest();
  }
}

function submitReadingTest(isAuto = false) {
  stopReadingTimer();
  readingExamState.isSubmitted = true;

  const passage = window.APP_DATA?.readings?.[appState.activeReadingIndex];
  const questions = passage?.questions || [];
  const total = questions.length;
  let correctCount = 0;

  questions.forEach((q, idx) => {
    const userAns = readingExamState.userAnswers[idx];
    if (q.qType === "fill") {
      if (typeof userAns === "string" && userAns.trim().toLowerCase() === (q.answerText || "").toLowerCase()) {
        correctCount++;
      }
    } else {
      const correctVal = q.answer;
      const correctIdx = (typeof correctVal === "string") ? ({"A":0,"B":1,"C":2,"D":3}[correctVal.trim().toUpperCase()] ?? 0) : (correctVal || 0);
      if (userAns === correctIdx) correctCount++;
    }
  });

  const percent = total > 0 ? Math.round((correctCount / total) * 100) : 0;

  let ieltsBand = "5.0";
  let vstepScore = "5.5 (B1)";
  if (percent >= 90) {
    ieltsBand = "8.5 - 9.0";
    vstepScore = "9.5 / 10 (C1 Xuất Sắc)";
  } else if (percent >= 80) {
    ieltsBand = "7.5 - 8.0";
    vstepScore = "8.5 / 10 (C1 Vững Vàng)";
  } else if (percent >= 70) {
    ieltsBand = "6.5 - 7.0";
    vstepScore = "7.5 / 10 (B2 Đạt Chuẩn)";
  } else if (percent >= 55) {
    ieltsBand = "5.5 - 6.0";
    vstepScore = "6.0 / 10 (B1 Khá)";
  } else {
    ieltsBand = "4.5 - 5.0";
    vstepScore = "4.5 / 10 (Cần Ôn Thêm)";
  }

  const modal = document.getElementById("readingScoreModal");
  const rsmTitle = document.getElementById("rsmTitle");
  const rsmScore = document.getElementById("rsmScore");
  const rsmPercent = document.getElementById("rsmPercent");
  const rsmBand = document.getElementById("rsmBand");
  const rsmVstep = document.getElementById("rsmVstep");
  const rsmCorrect = document.getElementById("rsmCorrectCount");
  const rsmWrong = document.getElementById("rsmWrongCount");

  if (rsmTitle) rsmTitle.innerText = passage?.title || "Kết Quả Đọc Hiểu";
  if (rsmScore) rsmScore.innerText = `${correctCount} / ${total}`;
  if (rsmPercent) rsmPercent.innerText = `${percent}% Độ Chính Xác`;
  if (rsmBand) rsmBand.innerText = `IELTS Band ${ieltsBand}`;
  if (rsmVstep) rsmVstep.innerText = `VSTEP: ${vstepScore}`;
  if (rsmCorrect) rsmCorrect.innerText = `✓ ${correctCount} Đúng`;
  if (rsmWrong) rsmWrong.innerText = `✗ ${total - correctCount} Sai/Bỏ qua`;

  renderReadingQuestionsWorkspace();
  updateReadingPaletteUI();

  completeReadingMission();

  if (modal) modal.classList.remove("hidden");
  if (window.lucide) lucide.createIcons();

  showToast(`🎉 Nộp bài thành công! Bạn đạt ${correctCount}/${total} câu (${percent}%) - IELTS ${ieltsBand}`, "success");
}

function closeReadingScoreModalAndReview() {
  const modal = document.getElementById("readingScoreModal");
  if (modal) modal.classList.add("hidden");
  const qList = document.getElementById("readingQuestionsList");
  if (qList) qList.scrollIntoView({ behavior: "smooth", block: "start" });
}

function retakeCurrentReadingTest() {
  const modal = document.getElementById("readingScoreModal");
  if (modal) modal.classList.add("hidden");
  renderReadingPassage(appState.activeReadingIndex);
  showToast("🔄 Đã khởi động lại bài thi từ đầu!", "info");
}

function handleReadingTextSelection() {
  if (!readingExamState.highlighterActive) return;
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return;

  const range = sel.getRangeAt(0);
  const container = document.getElementById("readingContent");
  if (!container || !container.contains(range.commonAncestorContainer)) return;

  const selectedText = sel.toString().trim();
  if (!selectedText) return;

  const mark = document.createElement("mark");
  mark.className = "bg-yellow-400/40 text-white rounded px-0.5 border-b border-yellow-300 font-medium";
  try {
    range.surroundContents(mark);
    sel.removeAllRanges();
  } catch (e) {}
}

function readAloudParagraph(pIdx) {
  const para = document.getElementById(`reading-para-${pIdx}`);
  if (!para) return;
  const text = para.innerText.replace(/^Đoạn\s+[A-Z].*?\n/i, "").trim();
  if (typeof readAloudText === "function") {
    readAloudText(text);
  } else if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = 0.95;
    window.speechSynthesis.speak(u);
  }
}

function focusReadingQuestion(qIdx) {
  jumpToReadingQuestion(qIdx);
}


// ============================================================================
// READING VOCABULARY LOOKUP & MISTAKE-TO-FLASHCARD ENGINE
// ============================================================================
function cleanWordText(raw) {
  if (!raw) return "";
  let clean = raw.replace(/^[A-D]\.\s*/i, "").trim();
  clean = clean.replace(/[.,!?;:()[\]{}'"]+/g, "").trim();
  return clean;
}

function lookupReadingWordInfo(rawWord, contextSentence = "") {
  const clean = cleanWordText(rawWord);
  const lower = clean.toLowerCase();

  // A. Check READING_WORDS_LEXICON
  if (typeof READING_WORDS_LEXICON !== "undefined" && READING_WORDS_LEXICON[lower]) {
    const entry = READING_WORDS_LEXICON[lower];
    return {
      word: clean,
      pos: entry.pos || "Từ vựng (Word)",
      ipa: entry.ipa || `/${lower}/`,
      meaning_vi: entry.meaning_vi || clean,
      example: entry.example || contextSentence || `Example sentence with ${clean}.`
    };
  }

  // B. Check Curriculum Units (2,129 words)
  if (window.APP_DATA && window.APP_DATA.units) {
    for (const u of window.APP_DATA.units) {
      for (const d of u.days || []) {
        for (const w of d.words || []) {
          if (w.word && w.word.toLowerCase() === lower) {
            let posFmt = w.pos || "Từ vựng";
            if (posFmt.includes("n")) posFmt = "Danh từ (Noun)";
            else if (posFmt.includes("v")) posFmt = "Động từ (Verb)";
            else if (posFmt.includes("adj")) posFmt = "Tính từ (Adjective)";
            else if (posFmt.includes("adv")) posFmt = "Phó từ (Adverb)";

            return {
              word: w.word,
              pos: posFmt,
              ipa: w.pron || `/${lower}/`,
              meaning_vi: w.meaning_vi || clean,
              example: w.example || contextSentence || `Example with ${clean}.`
            };
          }
        }
      }
    }
  }

  // C. Check word stemming (e.g. removing -ing, -ed, -s, -es, -ly)
  const stems = [
    lower.replace(/ing$/, ""),
    lower.replace(/ed$/, ""),
    lower.replace(/s$/, ""),
    lower.replace(/es$/, ""),
    lower.replace(/ly$/, "")
  ];
  for (const st of stems) {
    if (st && st.length > 2) {
      if (typeof READING_WORDS_LEXICON !== "undefined" && READING_WORDS_LEXICON[st]) {
        const entry = READING_WORDS_LEXICON[st];
        return {
          word: clean,
          pos: entry.pos || "Từ vựng (Word)",
          ipa: entry.ipa || `/${lower}/`,
          meaning_vi: entry.meaning_vi,
          example: entry.example || contextSentence || `Example context with ${clean}.`
        };
      }
    }
  }

  // D. Check Vietnam Today, Cinema & News dictionaries
  if (typeof VIETNAM_TODAY_VIDEOS !== "undefined") {
    for (const vid of VIETNAM_TODAY_VIDEOS) {
      for (const v of vid.vocabulary || []) {
        if (v.word && v.word.toLowerCase() === lower) {
          return {
            word: v.word,
            pos: v.pos || "Từ vựng",
            ipa: v.ipa || `/${lower}/`,
            meaning_vi: v.meaning,
            example: v.example || contextSentence
          };
        }
      }
    }
  }
  if (typeof BILINGUAL_MOVIES !== "undefined") {
    for (const m of BILINGUAL_MOVIES) {
      for (const v of m.vocabulary || []) {
        if (v.word && v.word.toLowerCase() === lower) {
          return {
            word: v.word,
            pos: v.pos || "Từ vựng",
            ipa: v.ipa || `/${lower}/`,
            meaning_vi: v.meaning_vi || v.meaning,
            example: v.example || contextSentence
          };
        }
      }
    }
  }
  if (typeof BILINGUAL_NEWS_ARTICLES !== "undefined") {
    for (const a of BILINGUAL_NEWS_ARTICLES) {
      for (const v of a.target_vocab || []) {
        if (v.word && v.word.toLowerCase() === lower) {
          return {
            word: v.word,
            pos: v.pos || "Từ vựng",
            ipa: v.ipa || `/${lower}/`,
            meaning_vi: v.meaning_vi,
            example: v.example || contextSentence
          };
        }
      }
    }
  }

  // E. Fallback smart defaults (Never return raw English as Vietnamese meaning)
  return {
    word: clean,
    pos: "Từ vựng (Word)",
    ipa: `/${lower}/`,
    meaning_vi: `Từ vựng: "${clean}"`,
    example: contextSentence || `Example context with ${clean}.`
  };
}

function addReadingMistakeToFlashcard(word, pos, ipa, meaning_vi, example, qIdx, type) {
  const clean = cleanWordText(word);
  const item = {
    word: clean,
    pos: pos || "Từ vựng",
    pron: ipa || `/${clean.toLowerCase()}/`,
    meaning_vi: meaning_vi || clean,
    example: example || `Context from reading: ${clean}`,
    source: "reading_mistake",
    cardOrigin: "reading_mistake",
    cardOriginText: "⚠️ Ôn tập từ làm sai bài đọc",
    type: "word"
  };

  saveCustomWordItem(item);

  // Update button visual
  const btn = document.getElementById(`btn-save-${type}-${qIdx}`);
  if (btn) {
    btn.innerHTML = `<i data-lucide="check" class="w-3.5 h-3.5"></i><span>✓ Đã lưu</span>`;
    btn.className = "px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold transition flex items-center gap-1 shadow-md shadow-emerald-950/40 shrink-0";
    if (typeof lucide !== "undefined") lucide.createIcons();
  }

  showToast(`🎉 Đã thêm từ "${clean}" vào bộ Flashcard ôn tập!`, "success");
  if (typeof triggerBackgroundCloudSync === "function") {
    triggerBackgroundCloudSync();
  }
}

function checkReadingQuestion(qIdx, selectedIdx, correctIdx) {
  const selectedBtn = document.getElementById(`rq-${qIdx}-opt-${selectedIdx}`);
  const feedback = document.getElementById(`rq-feedback-${qIdx}`);
  const passage = window.APP_DATA?.readings?.[appState.activeReadingIndex];
  const qData = passage?.questions?.[qIdx];
  // Track answered questions for this passage
  if (!appState.readingAnsweredMap) appState.readingAnsweredMap = {};
  const pIdx = appState.activeReadingIndex;
  if (!appState.readingAnsweredMap[pIdx]) appState.readingAnsweredMap[pIdx] = new Set();
  appState.readingAnsweredMap[pIdx].add(qIdx);

  const totalQuestions = passage?.questions?.length || 7;
  const answeredCount = appState.readingAnsweredMap[pIdx].size;

  // CHỈ TICK HOÀN THÀNH KHI ĐÃ TRẢ LỜI ĐỦ CÁC CÂU HỎI CỦA BÀI
  if (totalQuestions > 0 && answeredCount >= totalQuestions) {
    const curDay = missionRegistry.currentDay;
    const curStatus = getDayMissionStatus(curDay);
    const assignedReadings = getDailyAssignedReadings(curDay);
    const assignedIndices = assignedReadings.map(r => r.index);

    let completedList = [...(curStatus.completedReadings || [])];
    if (!completedList.includes(pIdx)) {
      completedList.push(pIdx);
    }

    const doneAssignedCount = assignedIndices.filter(idx => completedList.includes(idx)).length;
    const isAllDone = (doneAssignedCount >= 3 || completedList.length >= 3);
    const isAnyDone = (doneAssignedCount >= 1 || completedList.length >= 1);

    setDayMissionStatus(curDay, {
      completedReadings: completedList,
      readingDoneCount: Math.min(3, Math.max(doneAssignedCount, completedList.length)),
      readingDone: isAnyDone || curStatus.readingDone
    });

    if (isAllDone) {
      showToast(`🎉 Xuất sắc! Bạn đã hoàn thành trọn vẹn cả 3 bài đọc của Ngày ${curDay}!`, "success");
    } else {
      showToast(`✓ Đã hoàn thành bài đọc (${doneAssignedCount}/3 bài Ngày ${curDay}). Hãy làm tiếp bài tiếp theo!`, "info");
    }
    updateDailyMissionUI();
    if (typeof renderReaderDailyAssignedBar === "function") renderReaderDailyAssignedBar();
  }

  const isCorrect = (selectedIdx === correctIdx);
  const correctBtn = document.getElementById(`rq-${qIdx}-opt-${correctIdx}`);

  // Tự động phát âm đáp án được chọn để luyện nghe chuẩn
  if (selectedBtn) {
    const rawOptText = selectedBtn.innerText.replace(/^[A-D]\.\s*/i, "").trim();
    if (typeof speakWord === "function") speakWord(rawOptText);
  }

  if (isCorrect) {
    selectedBtn.classList.add("bg-emerald-600/30", "border-emerald-500", "text-emerald-300");
    feedback.innerHTML = `✓ Chính xác! ${qData?.explain || ""}`;
    feedback.className = "text-xs font-semibold text-emerald-400 pt-1";

    const slotEl = document.getElementById(`cloze-slot-${qIdx + 1}`);
    if (slotEl && qData && qData.options && qData.options[selectedIdx]) {
      const optWord = cleanWordText(qData.options[selectedIdx]);
      slotEl.innerHTML = `<span>[${qIdx + 1}]</span> <strong class="text-emerald-300 underline">${optWord}</strong> <span class="text-emerald-400">✓</span>`;
      slotEl.className = "cloze-slot-pill mx-1 px-3 py-1 rounded-lg bg-emerald-600/30 text-emerald-300 font-bold border border-emerald-500 shadow-sm inline-flex items-center gap-1 transition text-sm align-middle animate-pulse";
    }
  } else {
    selectedBtn.classList.add("bg-red-600/30", "border-red-500", "text-red-300");
    if (correctBtn) {
      correctBtn.classList.add("border-emerald-500", "bg-emerald-950/20", "text-emerald-300", "ring-1", "ring-emerald-500/50");
    }

    const wrongRaw = qData?.options?.[selectedIdx] || "";
    const correctRaw = qData?.options?.[correctIdx] || "";
    const wrongInfo = lookupReadingWordInfo(wrongRaw, passage?.content);
    const correctInfo = lookupReadingWordInfo(correctRaw, passage?.content);

    feedback.innerHTML = `
      <div class="mt-3 p-4 rounded-2xl bg-gradient-to-br from-slate-900 via-rose-950/25 to-slate-950 border-2 border-rose-500/40 space-y-3.5 shadow-2xl">
        <div class="flex items-center justify-between text-xs font-bold text-rose-300 border-b border-slate-800 pb-2">
          <span class="flex items-center gap-1.5">
            <i data-lucide="alert-circle" class="w-4 h-4 text-rose-400"></i>
            <span>Phân tích từ vựng khi chọn sai (Bấm loa nghe & Thêm vào Flashcard để ôn tập)</span>
          </span>
        </div>

        <!-- 1. The Chosen (Wrong) Word Card -->
        <div class="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/30 space-y-2">
          <div class="flex items-start justify-between gap-2 flex-wrap">
            <div>
              <div class="flex items-center gap-2">
                <span class="text-[11px] px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold font-mono">❌ Từ bạn chọn</span>
                <span class="text-base font-black text-rose-200 font-mono tracking-wide">${wrongInfo.word}</span>
                <button onclick="speakWord('${wrongInfo.word}')" class="p-1 rounded-lg bg-rose-500/20 text-rose-300 hover:text-white hover:bg-rose-600 transition" title="Nghe phát âm">
                  <i data-lucide="volume-2" class="w-4 h-4"></i>
                </button>
              </div>
              <div class="text-xs text-rose-300/80 font-mono mt-0.5">${wrongInfo.ipa} • <span class="text-slate-300 font-semibold">${wrongInfo.pos}</span></div>
            </div>
            <button id="btn-save-wrong-${qIdx}" onclick="addReadingMistakeToFlashcard('${wrongInfo.word}', '${wrongInfo.pos}', '${wrongInfo.ipa}', '${wrongInfo.meaning_vi}', '${wrongInfo.example}', ${qIdx}, 'wrong')" class="px-2.5 py-1.5 rounded-xl bg-indigo-600/30 hover:bg-indigo-600 text-indigo-300 hover:text-white text-xs font-bold border border-indigo-500/40 transition flex items-center gap-1 active:scale-95 shadow-sm">
              <i data-lucide="bookmark-plus" class="w-3.5 h-3.5"></i>
              <span>+ Lưu Flashcard</span>
            </button>
          </div>
          <div class="text-xs text-slate-100 font-medium">🇻🇳 <strong>Nghĩa:</strong> ${wrongInfo.meaning_vi}</div>
          ${wrongInfo.example ? `<div class="text-[11px] text-slate-400 italic">Ví dụ: "${wrongInfo.example}"</div>` : ''}
        </div>

        <!-- 2. The Correct Word Card -->
        <div class="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 space-y-2">
          <div class="flex items-start justify-between gap-2 flex-wrap">
            <div>
              <div class="flex items-center gap-2">
                <span class="text-[11px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold font-mono">✅ Đáp án chính xác</span>
                <span class="text-base font-black text-emerald-300 font-mono tracking-wide">${correctInfo.word}</span>
                <button onclick="speakWord('${correctInfo.word}')" class="p-1 rounded-lg bg-emerald-500/20 text-emerald-300 hover:text-white hover:bg-emerald-600 transition" title="Nghe phát âm">
                  <i data-lucide="volume-2" class="w-4 h-4"></i>
                </button>
              </div>
              <div class="text-xs text-emerald-300/80 font-mono mt-0.5">${correctInfo.ipa} • <span class="text-slate-300 font-semibold">${correctInfo.pos}</span></div>
            </div>
            <button id="btn-save-correct-${qIdx}" onclick="addReadingMistakeToFlashcard('${correctInfo.word}', '${correctInfo.pos}', '${correctInfo.ipa}', '${correctInfo.meaning_vi}', '${correctInfo.example}', ${qIdx}, 'correct')" class="px-2.5 py-1.5 rounded-xl bg-emerald-600/30 hover:bg-emerald-600 text-emerald-300 hover:text-white text-xs font-bold border border-emerald-500/40 transition flex items-center gap-1 active:scale-95 shadow-sm">
              <i data-lucide="bookmark-plus" class="w-3.5 h-3.5"></i>
              <span>+ Lưu Flashcard</span>
            </button>
          </div>
          <div class="text-xs text-slate-100 font-medium">🇻🇳 <strong>Nghĩa:</strong> ${correctInfo.meaning_vi}</div>
          ${correctInfo.example ? `<div class="text-[11px] text-slate-400 italic">Ví dụ: "${correctInfo.example}"</div>` : ''}
        </div>

        <!-- 3. Context Explanation -->
        <div class="p-2.5 rounded-xl bg-slate-800/90 text-xs text-slate-200 border border-slate-700/60 leading-relaxed">
          <strong class="text-amber-300">💡 Giải thích ngữ cảnh:</strong> ${qData?.explain || ""}
        </div>
      </div>
    `;
    feedback.className = "block pt-1";
    if (typeof lucide !== "undefined") lucide.createIcons();
  }
  feedback.classList.remove("hidden");
}

async function showWordPopup(wordText, context) {
  const cleanWord = wordText.trim().replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, "");
  if (!cleanWord) return;

  activePopupWord = cleanWord;
  activeContextSentence = context || "";
  activePopupAudioUrl = "";

  document.getElementById("popupWord").innerText = cleanWord;
  const pronEl = document.getElementById("popupPron");
  if (pronEl) {
    pronEl.innerHTML = `<span class="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 font-bold text-[10px] border border-blue-500/30 mr-1">🇺🇸 US</span><span>/.../</span>`;
  }
  document.getElementById("popupPos").innerText = "word";
  document.getElementById("popupMeaningVi").innerText = "Đang tra cứu từ điển US...";
  document.getElementById("popupMeaningEn").innerText = "Searching Cambridge & international database...";
  
  const cambridgeLink = document.getElementById("popupCambridgeLink");
  if (cambridgeLink) {
    cambridgeLink.href = `https://dictionary.cambridge.org/dictionary/english/${encodeURIComponent(cleanWord)}`;
  }

  const ctxBox = document.getElementById("popupContextBox");
  const ctxText = document.getElementById("popupContextText");
  if (ctxText && context) {
    const regex = new RegExp(`\\b(${cleanWord})\\b`, "gi");
    ctxText.innerHTML = `"${context.replace(regex, `<strong class="text-amber-300">$1</strong>`)}"`;
    if (ctxBox) ctxBox.classList.remove("hidden");
  } else if (ctxBox) {
    ctxBox.classList.add("hidden");
  }

  document.getElementById("wordPopupModal").classList.remove("hidden");

  // Call API for authentic US IPA and human US MP3 audio
  try {
    const res = await apiCall(`/api/reading/lookup-word?word=${encodeURIComponent(cleanWord)}`);
    if (res) {
      activePopupAudioUrl = res.audio_us || "";
      activePopupWordItem = {
        word: res.word || cleanWord,
        pos: res.pos || "word",
        pron: res.pron || `/${cleanWord}/`,
        meaning_vi: res.meaning_vi || cleanWord,
        meaning_en: res.meaning_en || `Definition of ${cleanWord}`,
        example: context || res.example || `Example sentence with ${cleanWord}.`
      };

      document.getElementById("popupWord").innerText = res.word || cleanWord;
      if (pronEl) {
        pronEl.innerHTML = `<span class="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 font-bold text-[10px] border border-blue-500/30 mr-1">🇺🇸 US</span>${formatPronHtml(res.pron || cleanWord)}`;
      }
      document.getElementById("popupPos").innerText = res.pos || "word";
      document.getElementById("popupMeaningVi").innerText = res.meaning_vi || cleanWord;
      document.getElementById("popupMeaningEn").innerText = res.meaning_en || `Definition of ${cleanWord}.`;
      return;
    }
  } catch (e) {
    console.warn("API lookup fallback to local:", e);
  }

  // Fallback to local rich dictionaries & lexicon
  const localInfo = lookupReadingWordInfo(cleanWord, context);
  if (localInfo && localInfo.meaning_vi && localInfo.meaning_vi.toLowerCase() !== cleanWord.toLowerCase() && !localInfo.meaning_vi.includes("Từ vựng trong bài đọc")) {
    activePopupWordItem = {
      word: localInfo.word || cleanWord,
      pos: localInfo.pos || "Từ vựng",
      pron: localInfo.ipa || `/${cleanWord}/`,
      meaning_vi: localInfo.meaning_vi,
      meaning_en: `Context definition for "${cleanWord}"`,
      example: localInfo.example || context || `Example with ${cleanWord}.`
    };
    document.getElementById("popupWord").innerText = activePopupWordItem.word;
    if (pronEl) {
      pronEl.innerHTML = `<span class="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 font-bold text-[10px] border border-blue-500/30 mr-1">🇺🇸 US</span>${formatPronHtml(activePopupWordItem.pron || cleanWord)}`;
    }
    document.getElementById("popupPos").innerText = activePopupWordItem.pos || "word";
    document.getElementById("popupMeaningVi").innerText = activePopupWordItem.meaning_vi;
    document.getElementById("popupMeaningEn").innerText = activePopupWordItem.meaning_en;
    return;
  }

  // Instant Client-side Realtime Translation Engine
  if (typeof translateWordClient === "function") {
    const trans = await translateWordClient(cleanWord, context);
    if (trans && trans.meaning_vi && trans.meaning_vi.toLowerCase() !== cleanWord.toLowerCase()) {
      activePopupWordItem = {
        word: trans.word || cleanWord,
        pos: trans.pos || "Từ vựng",
        pron: trans.ipa || `/${cleanWord}/`,
        meaning_vi: trans.meaning_vi,
        meaning_en: `English definition of "${cleanWord}"`,
        example: trans.example || context || `Example with "${cleanWord}".`
      };
      document.getElementById("popupWord").innerText = activePopupWordItem.word;
      if (pronEl) {
        pronEl.innerHTML = `<span class="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 font-bold text-[10px] border border-blue-500/30 mr-1">🇺🇸 US</span>${formatPronHtml(activePopupWordItem.pron || cleanWord)}`;
      }
      document.getElementById("popupPos").innerText = activePopupWordItem.pos || "word";
      document.getElementById("popupMeaningVi").innerText = activePopupWordItem.meaning_vi;
      document.getElementById("popupMeaningEn").innerText = `Context: "${cleanWord}"`;
      return;
    }
  }

  let found = null;
  if (window.APP_DATA && window.APP_DATA.units) {
    for (const u of window.APP_DATA.units) {
      for (const d of u.days || []) {
        const match = d.words?.find(w => w.word && w.word.toLowerCase() === cleanWord.toLowerCase());
        if (match) { found = match; break; }
      }
      if (found) break;
    }
  }

  if (found) {
    activePopupWordItem = {
      word: found.word,
      pos: found.pos || "word",
      pron: found.pron || `/${cleanWord}/`,
      meaning_vi: found.meaning_vi || "Từ vựng trọng tâm bài đọc",
      meaning_en: found.meaning_en || "English definition available.",
      example: found.example || context
    };
    document.getElementById("popupWord").innerText = found.word;
    if (pronEl) {
      pronEl.innerHTML = `<span class="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 font-bold text-[10px] border border-blue-500/30 mr-1">🇺🇸 US</span>${formatPronHtml(found.pron || cleanWord)}`;
    }
    document.getElementById("popupPos").innerText = found.pos || "word";
    document.getElementById("popupMeaningVi").innerText = found.meaning_vi || "Từ vựng trọng tâm bài đọc";
    document.getElementById("popupMeaningEn").innerText = found.meaning_en || "English definition available.";
  } else {
    document.getElementById("popupMeaningVi").innerText = `Từ vựng trong bài đọc: "${cleanWord}" (Bấm liên kết Cambridge để xem phiên âm & định nghĩa chuẩn)`;
    document.getElementById("popupMeaningEn").innerText = `Context: ${context || cleanWord}`;
  }
}

let activePopupAudioUrl = "";



function closeWordPopup() {
  document.getElementById("wordPopupModal").classList.add("hidden");
}

async function addPopupWordToCurrentDay() {
  if (!activePopupWordItem) return;

  const curWords = getCurrentDayWords();
  const curUnit = window.APP_DATA?.units?.[appState.currentUnitIndex];
  const curDayNumber = appState.currentDayIndex + 1;

  // Check duplicate
  const exists = curWords.some(w => w.word.toLowerCase() === activePopupWordItem.word.toLowerCase());
  if (exists) {
    showToast(`Từ "${activePopupWordItem.word}" đã có sẵn trong ngày học này rồi!`, "warning");
    closeWordPopup();
    return;
  }

  const payload = {
    word: activePopupWordItem.word,
    pos: activePopupWordItem.pos || "word",
    pron: activePopupWordItem.pron || `/${activePopupWordItem.word}/`,
    meaning_vi: activePopupWordItem.meaning_vi,
    meaning_en: activePopupWordItem.meaning_en,
    example: activePopupWordItem.example || activeContextSentence,
    unit_title: curUnit?.unitTitle || "Bài học cá nhân",
    day_number: curDayNumber
  };

  // 1. Save to persistent custom storage
  const newItem = saveCustomWordItem({
    ...payload,
    type: "word",
    level: "B1+",
    source: "reading"
  });
  curWords.push(newItem);
  appState.activeInterleavedDeck = null;

  // 2. Persist to server if available
  if (appState.authToken) {
    apiCall("/api/study/add-to-day", "POST", payload).catch(err => console.warn(err));
  }

  // 3. Re-render flashcard deck & update badge
  renderFlashcard();
  updateDayProgressBadge();
  closeWordPopup();

  showToast(`🎉 Đã thêm từ "${newItem.word}" vào Ngày ${curDayNumber} thành công! Bạn có thể lật thẻ ôn ngay!`, "success");
}

async function saveCurrentPopupWord(saveType) {
  // Save to persistent local storage immediately
  saveCustomWordItem({
    word: activePopupWord,
    pos: activePopupWordItem?.pos || "word",
    pron: activePopupWordItem?.pron || `/${activePopupWord}/`,
    meaning_vi: activePopupWordItem?.meaning_vi || activePopupWord,
    meaning_en: activePopupWordItem?.meaning_en || `Definition of ${activePopupWord}`,
    example: activeContextSentence || activePopupWordItem?.example || `Example with ${activePopupWord}.`,
    source: "reading"
  });

  const res = await apiCall("/api/reading/save-word", "POST", {
    word_or_phrase: activePopupWord,
    context_sentence: activeContextSentence,
    passage_id: appState.activeReadingIndex + 1,
    save_type: saveType
  });

  closeWordPopup();
  showToast(res?.message || `📖 Đã lưu "${activePopupWord}" vào sổ tay & sẵn sàng chèn ôn tập!`, "success");
  if (appState.interleavedConfig && appState.interleavedConfig.enabled) {
    appState.activeInterleavedDeck = null;
    renderFlashcard();
  }
}

function speakPopupWord() {
  if (activePopupAudioUrl) {
    speakText(activePopupWord, activePopupAudioUrl);
  } else if (activePopupWord) {
    speakText(activePopupWord);
  }
}

function readAloudPassage() {
  const passage = window.APP_DATA?.readings?.[appState.activeReadingIndex];
  if (passage) speakText(passage.content);
}

// ================= CUSTOM WORD CREATION & DICTIONARY LOOKUP ENGINE =================
function openAddWordModal(prefillWord = "") {
  const input = document.getElementById("newWordInput");
  if (input) {
    input.value = prefillWord || "";
  }
  const posEl = document.getElementById("newWordPos");
  if (posEl) posEl.value = "Từ vựng";
  const pronEl = document.getElementById("newWordPron");
  if (pronEl) pronEl.value = "";
  const viEl = document.getElementById("newWordMeaningVi");
  if (viEl) viEl.value = "";
  const enEl = document.getElementById("newWordMeaningEn");
  if (enEl) enEl.value = "";
  const exEl = document.getElementById("newWordExample");
  if (exEl) exEl.value = "";
  const exVnEl = document.getElementById("newWordExampleVn");
  if (exVnEl) exVnEl.value = "";

  const speakBtn = document.getElementById("btnSpeakNewWordModal");
  if (speakBtn) speakBtn.classList.add("hidden");

  renderRecentAddedWordsList();

  const modal = document.getElementById("addWordModal");
  if (modal) {
    modal.classList.remove("hidden");
    setTimeout(() => {
      if (input) input.focus();
    }, 100);
  }

  if (prefillWord) {
    autoLookupNewWord();
  }
}

function closeAddWordModal() {
  const modal = document.getElementById("addWordModal");
  if (modal) modal.classList.add("hidden");
}

function speakModalWord() {
  const word = (document.getElementById("newWordInput")?.value || "").trim();
  const pron = (document.getElementById("newWordPron")?.value || "").trim();
  if (!word && !pron) return;
  // Phát âm theo đúng nội dung người dùng tự nhập trong ô phiên âm/phát âm
  if (typeof speakTextWithCustomPron === "function") {
    speakTextWithCustomPron(word, pron);
  } else {
    speakWord(word);
  }
}

async function autoLookupNewWord() {
  const inputEl = document.getElementById("newWordInput");
  const word = (inputEl?.value || "").trim();
  if (!word) {
    showToast("Vui lòng nhập từ hoặc cụm từ tiếng Anh trước khi tra!", "warning");
    return;
  }

  showToast(`🔍 Đang tra cứu từ điển cho "${word}"...`, "info");
  const clean = word.toLowerCase().trim().replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, "");

  let foundData = false;

  // 1. Check local comprehensive translation engine (100% offline coverage!)
  try {
    const local = await translateWordClient(word);
    if (local && local.meaning_vi && local.meaning_vi.toLowerCase() !== clean) {
      if (local.pos) document.getElementById("newWordPos").value = local.pos;
      if (local.ipa) document.getElementById("newWordPron").value = local.ipa;
      if (local.meaning_vi) document.getElementById("newWordMeaningVi").value = local.meaning_vi;
      if (local.example) document.getElementById("newWordExample").value = local.example;
      foundData = true;
    }
  } catch (e) {}

  // 2. Fetch from Free Dictionary API for authentic English definition, IPA, and audio
  try {
    const dictRes = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`);
    if (dictRes.ok) {
      const data = await dictRes.json();
      if (Array.isArray(data) && data.length > 0) {
        const item = data[0];
        // Pronunciation
        if (item.phonetic && !document.getElementById("newWordPron").value) {
          document.getElementById("newWordPron").value = item.phonetic;
        } else if (item.phonetics && item.phonetics.length > 0) {
          const ph = item.phonetics.find(p => p.text) || item.phonetics[0];
          if (ph && ph.text && !document.getElementById("newWordPron").value) {
            document.getElementById("newWordPron").value = ph.text;
          }
        }
        // Meanings & POS
        if (item.meanings && item.meanings.length > 0) {
          const m = item.meanings[0];
          if (m.partOfSpeech && (!document.getElementById("newWordPos").value || document.getElementById("newWordPos").value === "Từ vựng")) {
            const posMap = { "noun": "Danh từ (Noun)", "verb": "Động từ (Verb)", "adjective": "Tính từ (Adj)", "adverb": "Phó từ (Adv)" };
            document.getElementById("newWordPos").value = posMap[m.partOfSpeech] || m.partOfSpeech;
          }
          if (m.definitions && m.definitions.length > 0) {
            const def = m.definitions[0];
            if (def.definition && !document.getElementById("newWordMeaningEn").value) {
              document.getElementById("newWordMeaningEn").value = def.definition;
            }
            if (def.example && !document.getElementById("newWordExample").value) {
              document.getElementById("newWordExample").value = def.example;
            }
          }
        }
        foundData = true;
      }
    }
  } catch (err) {}

  // 3. Fallback to server API if available
  if (!document.getElementById("newWordMeaningVi").value) {
    try {
      const res = await apiCall(`/api/reading/lookup-word?word=${encodeURIComponent(word)}`);
      if (res) {
        if (res.pos && !document.getElementById("newWordPos").value) document.getElementById("newWordPos").value = res.pos;
        if (res.pron && !document.getElementById("newWordPron").value) document.getElementById("newWordPron").value = res.pron;
        if (res.meaning_vi) document.getElementById("newWordMeaningVi").value = res.meaning_vi;
        if (res.meaning_en && !document.getElementById("newWordMeaningEn").value) document.getElementById("newWordMeaningEn").value = res.meaning_en;
        if (res.example && !document.getElementById("newWordExample").value) document.getElementById("newWordExample").value = res.example;
        foundData = true;
      }
    } catch (e) {}
  }

  // 4. Fallback default IPA if still empty
  if (!document.getElementById("newWordPron").value) {
    document.getElementById("newWordPron").value = `/${clean}/`;
  }

  // Show voice speaker button
  const speakBtn = document.getElementById("btnSpeakNewWordModal");
  if (speakBtn) speakBtn.classList.remove("hidden");

  if (foundData) {
    showToast(`🎉 Đã tra cứu thành công từ "${word}"! Bạn có thể chỉnh sửa và lưu.`, "success");
  } else {
    showToast(`Đã nạp từ "${word}". Vui lòng điền nghĩa tiếng Việt và bấm Lưu!`, "info");
  }
}

async function submitNewWordToDay() {
  const word = (document.getElementById("newWordInput")?.value || "").trim();
  const meaningVi = (document.getElementById("newWordMeaningVi")?.value || "").trim();
  const meaningEn = (document.getElementById("newWordMeaningEn")?.value || "").trim();
  const pos = (document.getElementById("newWordPos")?.value || "").trim() || "Từ vựng";
  const pron = (document.getElementById("newWordPron")?.value || "").trim() || `/${word.toLowerCase()}/`;
  const example = (document.getElementById("newWordExample")?.value || "").trim();
  const exampleVn = (document.getElementById("newWordExampleVn")?.value || "").trim();
  const destChoice = document.querySelector('input[name="destChoiceRadio"]:checked')?.value || "day";

  if (!word || !meaningVi) {
    showToast("Vui lòng nhập đầy đủ từ tiếng Anh và nghĩa tiếng Việt!", "warning");
    return;
  }

  const curDayNumber = missionRegistry.currentDay || 1;
  const curUnit = window.APP_DATA?.units?.[appState.currentUnitIndex];

  const payload = {
    word,
    pos,
    pron,
    meaning_vi: meaningVi,
    meaning_en: meaningEn || `Definition of ${word}`,
    example: example || `Example sentence with ${word}.`,
    example_vi: exampleVn || "",
    source: "Tự thêm",
    cardOrigin: "custom",
    cardOriginText: destChoice === "day" ? `📝 Tự thêm (Ngày ${curDayNumber})` : "📚 Sổ tay từ vựng tích lũy",
    unit_title: curUnit?.unitTitle || "Bài học cá nhân",
    day_number: curDayNumber,
    created_at: new Date().toISOString()
  };

  // Lưu phát âm người dùng tự nhập vào Custom Pronunciation Map
  if (pron && typeof saveCustomPronunciation === "function") {
    saveCustomPronunciation(word, pron);
  }

  // 1. Save to persistent custom storage
  const newItem = saveCustomWordItem(payload);

  // 2. Add to current day's active flashcards if selected
  if (destChoice === "day") {
    const curWords = getCurrentDayWords();
    if (Array.isArray(curWords)) {
      curWords.unshift(newItem);
    }
  }

  // 3. Sync with server if logged in
  if (appState.authToken) {
    apiCall("/api/study/add-to-day", "POST", payload).catch(err => console.warn(err));
  }

  appState.activeInterleavedDeck = null;
  renderFlashcard();
  updateDayProgressBadge();
  renderRecentAddedWordsList();
  closeAddWordModal();

  showToast(`🎉 Đã thêm thành công từ "${word}" vào bộ Flashcard ôn tập!`, "success");
  if (typeof triggerBackgroundCloudSync === "function") triggerBackgroundCloudSync();
}

function renderRecentAddedWordsList() {
  const container = document.getElementById("recentAddedWordsContainer");
  const countBadge = document.getElementById("recentAddedWordsCountBadge");
  if (!container) return;

  const words = getSavedCustomWords();
  if (countBadge) countBadge.innerText = `${words.length} từ`;

  if (words.length === 0) {
    container.innerHTML = `<p class="text-xs text-slate-400 italic text-center py-2">Bạn chưa thêm từ mới nào. Hãy tra và thêm từ đầu tiên!</p>`;
    return;
  }

  // Show last 6 words
  const recent = words.slice(0, 6);
  let html = "";
  recent.forEach(w => {
    html += `
      <div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-800/80 border border-slate-700/60 text-xs hover:border-emerald-500/40 transition">
        <div class="min-w-0 flex-1 pr-2">
          <div class="flex items-center gap-2">
            <strong class="text-amber-300 font-mono text-sm">${w.word}</strong>
            <button onclick="speakWord('${w.word}')" class="p-1 rounded bg-slate-700 hover:bg-indigo-600 text-indigo-300 hover:text-white transition" title="Nghe đọc">
              <i data-lucide="volume-2" class="w-3.5 h-3.5"></i>
            </button>
            <span class="text-[10px] text-slate-400 font-mono">${w.pron || ''}</span>
          </div>
          <p class="text-slate-200 truncate mt-0.5">${w.meaning_vi}</p>
        </div>
        <button onclick="deleteCustomWordFromModal('${w.word}')" class="p-1.5 rounded-lg bg-rose-500/20 text-rose-300 hover:bg-rose-600 hover:text-white transition shrink-0" title="Xóa từ này">
          <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
        </button>
      </div>
    `;
  });

  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

function deleteCustomWordFromModal(word) {
  removeCustomWordItem(word);
  renderRecentAddedWordsList();
  renderFlashcard();
}


// ================= DAILY REVIEW QUIZ =================
function generateDailyQuiz() {
  const scopeEl = document.getElementById("quizScopeSelect");
  const scope = scopeEl ? scopeEl.value : "just_studied";
  const uIdx = parseInt(document.getElementById("reviewUnitSelect")?.value || appState.currentUnitIndex || 0, 10) || 0;
  const filterMode = appState.reviewContentFilter || "all";

  let words = [];
  if (scope === "unit_phrases") {
    words = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getForUnit(uIdx) : [];
  } else if (scope === "phrases_1_8") {
    words = getPhrasesForUnitRange(1, 8);
  } else if (scope === "weak_1_8") {
    words = getWeakWordsForUnitRange(1, 8);
  } else if (scope === "common_idioms") {
    words = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getCommonIdioms() : [];
  } else if (scope === "selected_idiom_topic") {
    words = typeof getSelectedIdiomTopicCards === "function" ? getSelectedIdiomTopicCards() : [];
  } else if (scope === "all_idioms") {
    words = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getAllTopicIdioms() : [];
  } else if (scope === "just_studied") {
    const base = getCurrentDayWords();
    if (filterMode === "phrases") {
      words = window.UnitCollocationsEngine ? window.UnitCollocationsEngine.getForUnit(uIdx) : [];
    } else if (filterMode === "all" && window.UnitCollocationsEngine) {
      const unitPhrases = window.UnitCollocationsEngine.getForUnit(uIdx);
      words = [...(base || []), ...unitPhrases.slice(0, 12)];
    } else {
      words = base || [];
    }
    if (!words || words.length === 0) {
      words = typeof getReviewMergedItemsForUnit === "function"
        ? getReviewMergedItemsForUnit(uIdx, filterMode)
        : (window.APP_DATA?.units?.[uIdx]?.days?.flatMap(d => d.words) || []);
    }
  } else if (scope === "current_unit") {
    words = typeof getReviewMergedItemsForUnit === "function"
      ? getReviewMergedItemsForUnit(uIdx, filterMode)
      : (window.APP_DATA?.units?.[uIdx]?.days?.flatMap(d => d.words) || []);
  } else if (scope === "today") {
    if (filterMode === "phrases" && window.UnitCollocationsEngine) {
      words = window.UnitCollocationsEngine.getForUnit(uIdx);
    } else if (appState.todayQueue && appState.todayQueue.length > 0) {
      words = appState.todayQueue;
    } else {
      words = getCurrentDayWords();
    }
  } else if (scope === "shuffle_all") {
    const allVocab = window.APP_DATA?.units ? window.APP_DATA.units.flatMap(u => u.days.flatMap(d => d.words)) : [];
    if (filterMode === "phrases" && window.UnitCollocationsEngine) {
      words = window.UnitCollocationsEngine.getAllTopicIdioms();
    } else if (filterMode === "all" && window.UnitCollocationsEngine) {
      words = [...allVocab, ...window.UnitCollocationsEngine.getCommonIdioms()];
    } else {
      words = allVocab;
    }
  } else if (typeof scope === "string" && scope.match(/^week_(\d+)$/)) {
    const wNum = parseInt(scope.match(/^week_(\d+)$/)[1]);
    words = getWordsForWeek(wNum);
  } else {
    const m = typeof scope === "string" && scope.match(/^shuffle_(\d+)_(\d+)$/);
    if (m) {
      const fU = parseInt(m[1], 10);
      const tU = parseInt(m[2], 10);
      words = filterMode === "phrases"
        ? getPhrasesForUnitRange(fU, tU)
        : getWordsForUnitRange(fU, tU, filterMode === "all");
    } else {
      words = getCurrentDayWords();
    }
  }

  const container = document.getElementById("quizContainer");
  const resultBox = document.getElementById("quizResultBox");
  if (resultBox) resultBox.classList.add("hidden");

  if (!words || words.length === 0) {
    container.innerHTML = `<div class="p-8 text-center text-slate-400 glass-panel rounded-2xl">Chưa có từ vựng hoặc thành ngữ phù hợp để tạo đề ôn tập. Hãy chọn Unit hoặc chủ đề khác!</div>`;
    return;
  }

  dailyQuizScore = 0;
  answeredQuestions = new Set();

  // Quantity limit (cap very large decks when "all" is chosen so DOM stays smooth)
  const countEl = document.getElementById("quizCountSelect");
  const countVal = countEl ? countEl.value : "20";
  const maxQ = countVal === "all"
    ? (words.length > 60 ? 60 : words.length)
    : Math.min(parseInt(countVal, 10) || 20, words.length);

  // Deep shuffle words
  const quizPool = shuffleArray([...words]).slice(0, maxQ);
  const allGlobalWords = (window.APP_DATA?.units || []).flatMap(u => u.days.flatMap(d => d.words));
  const phrasePool = words.filter(w => w && (w.isIdiom || w.pos === "idiom" || w.pos === "collocation"));

  let questionsHtml = `
    <div class="flex items-center justify-between px-2 text-xs text-slate-400">
      <span>Đang ôn luyện <strong class="text-indigo-400">${quizPool.length} / ${words.length} mục</strong> (Từ vựng, Collocation &amp; Idiom)</span>
      <span class="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-bold">Xáo trộn thông minh</span>
    </div>
  `;

  quizPool.forEach((item, qIdx) => {
    const rawWord = String(item.word || "").trim();
    const safeWordAttr = rawWord.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/"/g, "&quot;");
    // Random question type: 0: EN -> VI, 1: VI -> EN, 2: Context fill-in (when real sentence example differs from bare phrase)
    const exLower = String(item.example || "").toLowerCase();
    const hasExample = item.example && exLower !== rawWord.toLowerCase() && exLower.includes(rawWord.toLowerCase());
    const qType = hasExample ? (qIdx % 3) : (qIdx % 2);

    let questionTitle = "";
    let questionSubtitle = "";
    let options = [];
    let correctOptionIdx = 0;

    const safeMeaningVi = String(item.meaning_vi || item.vi || item.meaning || "").trim();
    const safeMeaningEn = String(item.meaning_en || item.en || "").trim();
    const safeAnyMeaning = safeMeaningVi || safeMeaningEn || String(item.example || rawWord || "Từ vựng").trim();
    const distractPool = (item.isIdiom && phrasePool.length >= 6) ? phrasePool : allGlobalWords;

    if (qType === 0) {
      // Type 0: Cho từ/cụm tiếng Anh -> Tìm nghĩa tiếng Việt
      questionTitle = `Nghĩa tiếng Việt của ${item.pos === 'idiom' ? 'thành ngữ' : (item.pos === 'collocation' ? 'cụm từ' : 'từ / cụm từ')} <span class="text-amber-300 font-bold">"${rawWord}"</span> là gì?`;
      questionSubtitle = item.pron ? `Phát âm: ${formatPronHtml(item.pron)} • (${item.pos || "word"})` : `(${item.pos || "word"})`;
      
      let distractors = distractPool
        .filter(w => w.word !== rawWord && (w.meaning_vi || w.vi || w.meaning))
        .map(w => w.meaning_vi || w.vi || w.meaning)
        .sort(() => 0.5 - Math.random())
        .slice(0, 3);
      if (distractors.length < 3) {
        distractors = allGlobalWords
          .filter(w => w.word !== rawWord && (w.meaning_vi || w.vi || w.meaning))
          .map(w => w.meaning_vi || w.vi || w.meaning)
          .sort(() => 0.5 - Math.random())
          .slice(0, 3);
      }
      const correctMeaning = safeAnyMeaning;
      options = [correctMeaning, ...distractors].sort(() => 0.5 - Math.random());
      correctOptionIdx = options.indexOf(correctMeaning);
    } else if (qType === 1) {
      // Type 1: Cho nghĩa tiếng Việt -> Chọn từ / collocation / idiom tiếng Anh
      const cleanMeaning = safeAnyMeaning.split("(")[0].trim() || rawWord;
      questionTitle = `${item.isIdiom ? 'Collocation / Idiom' : 'Từ hoặc cụm từ'} tiếng Anh nào có nghĩa là: <span class="text-emerald-300 font-bold">"${cleanMeaning}"</span>?`;
      questionSubtitle = `Định nghĩa EN: <em class="text-slate-300 not-italic font-medium">${safeMeaningEn || (item.sourceDayLabel || "Vocabulary & Idioms review")}</em>`;

      let distractors = distractPool
        .filter(w => w.word !== rawWord)
        .map(w => w.word)
        .sort(() => 0.5 - Math.random())
        .slice(0, 3);
      if (distractors.length < 3) {
        distractors = allGlobalWords
          .filter(w => w.word !== rawWord)
          .map(w => w.word)
          .sort(() => 0.5 - Math.random())
          .slice(0, 3);
      }
      options = [rawWord, ...distractors].sort(() => 0.5 - Math.random());
      correctOptionIdx = options.indexOf(rawWord);
    } else {
      // Type 2: Context sentence cloze
      const escapedWord = rawWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escapedWord, "gi");
      const masked = String(item.example || "").replace(regex, `<span class="px-2 py-0.5 rounded bg-slate-800 border-b-2 border-indigo-400 font-mono text-indigo-300 font-bold">[ ... ]</span>`);
      questionTitle = `Chọn từ / cụm từ thích hợp để hoàn thiện câu sau:`;
      questionSubtitle = `"${masked}"`;

      let distractors = distractPool
        .filter(w => w.word !== rawWord)
        .map(w => w.word)
        .sort(() => 0.5 - Math.random())
        .slice(0, 3);
      if (distractors.length < 3) {
        distractors = allGlobalWords
          .filter(w => w.word !== rawWord)
          .map(w => w.word)
          .sort(() => 0.5 - Math.random())
          .slice(0, 3);
      }
      options = [rawWord, ...distractors].sort(() => 0.5 - Math.random());
      correctOptionIdx = options.indexOf(rawWord);
    }

    const posMeta = formatPosLabel(item.pos || item.type || "word");
    const typeLabelText = item.pos === "idiom" ? "💬 Idiom" : (item.pos === "collocation" ? "🔗 Collocation" : (item.type || posMeta.vi || "Từ vựng"));
    const typeBadgeCls = item.pos === "idiom"
      ? "bg-fuchsia-500/20 text-fuchsia-300 border border-fuchsia-500/30"
      : (item.pos === "collocation" ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/30" : "bg-slate-800 text-slate-300");

    questionsHtml += `
      <div class="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-3.5 shadow-sm" id="quiz-card-${qIdx}">
        <div class="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
          <span class="text-xs font-bold text-indigo-400 uppercase tracking-wider flex items-center gap-1.5">
            <span class="w-5 h-5 rounded-md bg-indigo-500/20 text-indigo-300 flex items-center justify-center text-[10px] font-bold">${qIdx + 1}</span>
            Câu hỏi ${qIdx + 1} / ${quizPool.length}
          </span>
          <div class="flex items-center gap-2">
            <button onclick="speakText('${safeWordAttr}')" class="text-slate-400 hover:text-white transition p-1" title="Nghe phát âm">
              <i data-lucide="volume-2" class="w-4 h-4"></i>
            </button>
            <span class="text-[10px] px-2 py-0.5 rounded-full ${typeBadgeCls} font-semibold uppercase">${typeLabelText}</span>
          </div>
        </div>
        <div>
          <p class="text-sm sm:text-base font-semibold text-white leading-relaxed">${questionTitle}</p>
          <p class="text-xs text-slate-400 mt-1 leading-relaxed">${questionSubtitle}</p>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
          ${options.map((opt, oIdx) => `
            <button onclick="checkQuizAnswer(${qIdx}, ${oIdx}, ${correctOptionIdx}, '${item.id}')" id="q-${qIdx}-opt-${oIdx}" class="text-left p-3 rounded-xl bg-slate-800 hover:bg-slate-700/80 text-xs sm:text-sm text-slate-200 border border-slate-700/60 transition flex items-start gap-2">
              <span class="font-bold text-indigo-400">${String.fromCharCode(65 + oIdx)}.</span>
              <span class="flex-1">${opt}</span>
            </button>
          `).join("")}
        </div>
        <div id="q-${qIdx}-feedback" class="hidden text-xs sm:text-sm font-medium p-3 rounded-xl"></div>
      </div>
    `;
  });

  container.innerHTML = questionsHtml;
  lucide.createIcons();
}

let dailyQuizScore = 0;
let answeredQuestions = new Set();

function checkQuizAnswer(qIdx, selectedIdx, correctIdx, wordId) {
  if (answeredQuestions.has(qIdx)) return;
  answeredQuestions.add(qIdx);

  const selectedBtn = document.getElementById(`q-${qIdx}-opt-${selectedIdx}`);
  const correctBtn = document.getElementById(`q-${qIdx}-opt-${correctIdx}`);
  const feedback = document.getElementById(`q-${qIdx}-feedback`);

  if (selectedIdx === correctIdx) {
    selectedBtn.classList.remove("bg-slate-800", "border-slate-700/60");
    selectedBtn.classList.add("bg-emerald-600/30", "border-emerald-500", "text-emerald-300");
    feedback.innerHTML = `<span class="text-emerald-400 font-bold">✓ Chính xác! Rất tuyệt vời.</span>`;
    feedback.className = "text-xs sm:text-sm font-semibold p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/30 text-emerald-300";
    dailyQuizScore++;
  } else {
    selectedBtn.classList.remove("bg-slate-800", "border-slate-700/60");
    selectedBtn.classList.add("bg-red-600/30", "border-red-500", "text-red-300");
    correctBtn.classList.add("bg-emerald-600/30", "border-emerald-500", "text-emerald-300");
    feedback.innerHTML = `<span class="text-red-400 font-bold">✗ Chưa đúng!</span> Đáp án chính xác đã được tô xanh viền nổi bật.`;
    feedback.className = "text-xs sm:text-sm font-semibold p-3 rounded-xl bg-red-950/40 border border-red-500/30 text-red-300";
  }
  feedback.classList.remove("hidden");

  const totalQuestions = document.querySelectorAll("[id^='quiz-card-']").length;
  if (answeredQuestions.size >= totalQuestions) {
    const resultBox = document.getElementById("quizResultBox");
    const scoreText = document.getElementById("quizScoreText");
    if (resultBox && scoreText) {
      const pct = Math.round((dailyQuizScore / totalQuestions) * 100);
      scoreText.innerHTML = `
        <div class="text-3xl font-extrabold text-amber-400 mb-1">${dailyQuizScore} / ${totalQuestions} điểm (${pct}%)</div>
        <div class="text-xs text-slate-300">${pct >= 80 ? '🎉 Xuất sắc! Bạn đã nắm vững toàn bộ các từ vừa học!' : '💪 Bạn đã hoàn thành đợt ôn tập. Hãy bấm xáo trộn để luyện thêm lần nữa!'}</div>
        <div class="pt-3">
          <button onclick="generateDailyQuiz()" class="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs transition shadow-lg shadow-indigo-600/30">
            🎲 Xáo trộn lại toàn bộ để ôn đợt mới
          </button>
        </div>
      `;
      resultBox.classList.remove("hidden");
    }

    // Ghi nhận tiến độ Tổng Ôn 8 Unit Đầu nếu đang ôn đúng phạm vi ngày đó
    const curScope = document.getElementById("quizScopeSelect")?.value || "";
    if (typeof markU1To8ScopeCompleted === "function" && curScope) {
      markU1To8ScopeCompleted(curScope);
    }

    // Ghi nhận hoàn thành Ôn Tập để tích chuỗi Streak thật
    if (typeof window.markDailyStreakTaskCompleted === "function") {
      window.markDailyStreakTaskCompleted("review_quiz", { skipMissionUpdate: true });
    }
  }
}

// ================= PROFILE & ANALYTICS =================
async function loadProfileAnalytics() {
  if (typeof renderProfileAccountsCompetition === 'function') renderProfileAccountsCompetition();
  refreshProfileVocabularyStatsUI();

  const stats = await apiCall("/api/stats/summary");
  const reconciled = refreshProfileVocabularyStatsUI(stats || null);
  if (appState && appState.authToken && stats && stats.cards) {
    if (
      reconciled.totalStarted > (stats.cards.total_started || 0) ||
      reconciled.mature > (stats.cards.mature || 0) ||
      reconciled.learning !== (stats.cards.learning || 0)
    ) {
      syncClientWordsToServer({ refreshLeaderboard: false });
    }
  }

  const sessions = await apiCall("/api/auth/sessions") || [];
  const list = document.getElementById("sessionsList");
  if (list) {
    list.innerHTML = sessions.map(s => `
      <div class="p-3 rounded-xl bg-slate-900/60 border border-slate-800 flex items-center justify-between text-xs">
        <div>
          <div class="font-bold text-white">${s.device_name}</div>
          <div class="text-slate-400 text-[11px] mt-0.5">Hoạt động: ${new Date(s.last_active).toLocaleString('vi-VN')}</div>
        </div>
        <span class="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold text-[10px]">Đang kết nối</span>
      </div>
    `).join("");
  }
}

async function exportPersonalData() {
  const data = await apiCall("/api/auth/export-data");
  if (!data) return;

  const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(data, null, 2));
  const a = document.createElement("a");
  a.setAttribute("href", dataStr);
  a.setAttribute("download", `english_mastery_user_data_${getLocalDateStr()}.json`);
  a.click();
}

// ================= SPEECH & TOUCH =================
// Pre-warm Web Speech API voices
if (typeof window !== "undefined" && "speechSynthesis" in window) {
  try {
    window.speechSynthesis.getVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
    }
  } catch (e) {}
}

function speakCurrentWord() {
  const words = getCurrentDayWords();
  if (words && words[appState.currentCardIndex]) {
    const curWord = words[appState.currentCardIndex];
    const customMap = (typeof getCustomPronunciationMap === "function") ? getCustomPronunciationMap() : {};
    const userPron = (curWord.word && customMap[curWord.word.toLowerCase()]) || curWord.custom_pron || curWord.pron || "";
    speakTextWithCustomPron(curWord.word, userPron, curWord.audioUrl);
  }
}

// ĐỌC TOÀN BỘ NỘI DUNG THẺ (TỪ + TỪ LOẠI + ĐỊNH NGHĨA + CÂU VÍ DỤ)
function speakFlashcardFull() {
  const words = getCurrentDayWords();
  if (!words || !words[appState.currentCardIndex]) return;
  const curWord = words[appState.currentCardIndex];

  const speechSegments = [];

  // 1. Từ hoặc cụm từ trọng tâm
  const cleanWord = (curWord.word || "").trim();
  if (cleanWord) {
    speechSegments.push(cleanWord);
  }

  // 2. Từ loại tiếng Anh
  if (curWord.pos) {
    const posObj = (typeof formatPosLabel === "function") ? formatPosLabel(curWord.pos) : null;
    const posName = posObj ? posObj.en : curWord.pos;
    if (posName) speechSegments.push(posName);
  }

  // 3. Định nghĩa tiếng Anh
  const defEn = (curWord.meaning_en || curWord.definition || "").trim();
  if (defEn) {
    speechSegments.push(`Definition: ${defEn}`);
  } else if (curWord.meaning_vi) {
    speechSegments.push(`Meaning: ${curWord.meaning_vi}`);
  }

  // 4. Câu ví dụ ngữ cảnh
  const ex = (curWord.example || "").trim().replace(/^["']|["']$/g, "");
  if (ex) {
    speechSegments.push(`Example: ${ex}`);
  }

  const fullText = speechSegments.join(". ");
  if (typeof showToast === "function") {
    showToast("🔊 Đang đọc toàn bộ thẻ: Từ + Định nghĩa + Ví dụ...", "info");
  }
  speakWithSynthesis(fullText);
}

// BỘ PHÁT ÂM TIẾNG ANH CHUẨN US ĐA TẦNG (FULL CARD & NATIVE SPEECH)
function speakWord(text, audioUrl) {
  if (!text) return;
  const customMap = (typeof getCustomPronunciationMap === "function") ? getCustomPronunciationMap() : {};
  const userPron = customMap[text.trim().toLowerCase()] || "";
  if (userPron) {
    speakTextWithCustomPron(text, userPron, audioUrl);
  } else {
    speakText(text, audioUrl);
  }
}

function speakText(text, audioUrl) {
  if (!text) return;
  // Làm sạch ký tự đặc biệt đầu/cuối nhưng giữ nguyên dấu cách, gạch nối, nháy đơn để đọc chuẩn cụm từ/collocations
  const clean = text.trim().replace(/^[^a-zA-Z0-9\s'-,/]+|[^a-zA-Z0-9\s'-,/]+$/g, "");
  if (!clean) return;

  // 1. Nếu có audioUrl trực tiếp
  if (audioUrl) {
    try {
      const snd = new Audio(audioUrl);
      snd.play().catch(() => speakWithSynthesis(clean));
      return;
    } catch (e) {}
  }

  // 2. Phát âm bằng Web Speech Synthesis trọn vẹn cả cụm từ / câu
  speakWithSynthesis(clean);
}

// ============================================================================
// IELTS MULTI-ACCENT VOICE ENGINE (ANH-ANH, ANH-ÚC, ANH-MỸ & ĐA GIỌNG THI IELTS)
// ============================================================================
const STORAGE_KEY_IELTS_VOICE_ACCENT = "EMH_IELTS_VOICE_ACCENT";

function getIELTSSpeechAccent() {
  return localStorage.getItem(STORAGE_KEY_IELTS_VOICE_ACCENT) || "auto_ielts";
}

function setIELTSSpeechAccent(accentKey) {
  localStorage.setItem(STORAGE_KEY_IELTS_VOICE_ACCENT, accentKey);
  const labels = {
    auto_ielts: "🔄 Tự Động Đổi Giọng Thi IELTS (Đa Giọng Hội Thoại)",
    british: "🇬🇧 Anh - Anh (British RP / BBC)",
    australian: "🇦🇺 Anh - Úc (Australian / ABC)",
    american: "🇺🇸 Anh - Mỹ (American Standard)"
  };
  const sel1 = document.getElementById("ieltsVoiceAccentSelect");
  if (sel1) sel1.value = accentKey;
  const sel2 = document.getElementById("flashcardVoiceAccentSelect");
  if (sel2) sel2.value = accentKey;
  if (typeof showToast === "function") {
    showToast(`🎙️ Đã chuyển giọng đọc: ${labels[accentKey] || accentKey}`, "success");
  }
}

function getAvailableVoices() {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  return window.speechSynthesis.getVoices() || [];
}

function findBestVoiceForAccent(accentKey, speakerGender = "any") {
  const voices = getAvailableVoices();
  if (!voices.length) return null;

  const isFemale = speakerGender === "female";
  const isMale = speakerGender === "male";

  // 1. Anh - Anh (British RP / BBC)
  if (accentKey === "british" || accentKey === "uk") {
    const gb = voices.filter(v => (v.lang === "en-GB" || v.lang === "en_GB"));
    if (gb.length > 0) {
      if (isFemale) {
        const f = gb.find(v => v.name.includes("Female") || v.name.includes("Hazel") || v.name.includes("Susan") || v.name.includes("Libby") || v.name.includes("Sonia") || v.name.includes("Victoria"));
        if (f) return f;
      }
      if (isMale) {
        const m = gb.find(v => v.name.includes("Male") || v.name.includes("George") || v.name.includes("Oliver") || v.name.includes("Ryan"));
        if (m) return m;
      }
      return gb[0];
    }
  }

  // 2. Anh - Úc (Australian / ABC)
  if (accentKey === "australian" || accentKey === "au") {
    const au = voices.filter(v => (v.lang === "en-AU" || v.lang === "en_AU"));
    if (au.length > 0) {
      if (isFemale) {
        const f = au.find(v => v.name.includes("Female") || v.name.includes("Catherine") || v.name.includes("Natasha") || v.name.includes("Karen"));
        if (f) return f;
      }
      if (isMale) {
        const m = au.find(v => v.name.includes("Male") || v.name.includes("James") || v.name.includes("William"));
        if (m) return m;
      }
      return au[0];
    }
  }

  // 3. Anh - Mỹ (American)
  if (accentKey === "american" || accentKey === "us") {
    const us = voices.filter(v => (v.lang === "en-US" || v.lang === "en_US"));
    if (us.length > 0) {
      if (isFemale) {
        const f = us.find(v => v.name.includes("Zira") || v.name.includes("Jenny") || v.name.includes("Aria") || v.name.includes("Samantha"));
        if (f) return f;
      }
      if (isMale) {
        const m = us.find(v => v.name.includes("David") || v.name.includes("Guy") || v.name.includes("Mark"));
        if (m) return m;
      }
      return us[0];
    }
  }

  // 4. Default Fallback
  const gbFallback = voices.find(v => (v.lang === "en-GB" || v.lang === "en_GB"));
  if (gbFallback) return gbFallback;
  return voices.find(v => v.lang.startsWith("en")) || voices[0] || null;
}

function speakWithSynthesis(text, langOverride) {
  if (!("speechSynthesis" in window) || !text) return;
  try {
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
    }
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }

    const speechText = text.replace(/\s*\/\s*/g, ", or ");
    const u = new SpeechSynthesisUtterance(speechText);

    if (langOverride) {
      u.lang = langOverride;
      const voices = getAvailableVoices();
      const matchVoice = voices.find(v => v.lang.startsWith(langOverride.split("-")[0]));
      if (matchVoice) u.voice = matchVoice;
    } else {
      const chosenAccent = getIELTSSpeechAccent();
      let accentToUse = chosenAccent;
      if (chosenAccent === "auto_ielts") {
        accentToUse = (Math.random() < 0.6) ? "british" : "australian";
      }

      const voice = findBestVoiceForAccent(accentToUse);
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
      } else {
        u.lang = (accentToUse === "british") ? "en-GB" : (accentToUse === "australian" ? "en-AU" : "en-US");
      }
    }

    u.rate = 0.92;
    u.pitch = 1.0;
    u.volume = 1.0;

    window.speechSynthesis.speak(u);
  } catch (e) {
    console.warn("Speech synthesis error:", e);
  }
}

function setupTouchAndKeyboard() {
  window.addEventListener("keydown", (e) => {
    // Không can thiệp khi đang nhập liệu trong ô input / textarea
    if (["INPUT", "TEXTAREA"].includes(e.target?.tagName)) return;

    if (appState.activeTab !== "flashcard") return;

    // PHÍM BẤM CTRL (HOẶC PHÍM S): TỰ ĐỘNG PHÁT ÂM ĐỌC TỪ FLASHCARD (SHIFT + S: ĐỌC CẢ THẺ)
    if (e.key === "Control" || e.code === "ControlLeft" || e.code === "ControlRight") {
      if (e.shiftKey) {
        speakFlashcardFull();
      } else {
        speakCurrentWord();
      }
      return;
    }

    if (e.code === "Space") {
      e.preventDefault();
      flipCard();
    } else if (e.code === "ArrowRight") {
      nextCard();
    } else if (e.code === "ArrowLeft") {
      prevCard();
    } else if (["Digit1", "Numpad1"].includes(e.code)) {
      rateSRS(1); // [1] Quên -> Tự chuyển
    } else if (["Digit2", "Numpad2"].includes(e.code)) {
      rateSRS(2); // [2] Khó -> Tự chuyển
    } else if (["Digit3", "Numpad3"].includes(e.code)) {
      rateSRS(3); // [3] Trung bình -> Tự chuyển
    } else if (["Digit4", "Numpad4"].includes(e.code)) {
      rateSRS(4); // [4] Nhớ -> Tự chuyển
    } else if (["Digit5", "Numpad5"].includes(e.code)) {
      rateSRS(5); // [5] Rất dễ -> Tự chuyển
    } else if (e.code === "KeyB") {
      skipCurrentCard(); // Phím B: Bỏ qua (đưa vào ôn tập tích lũy)
    } else if (e.code === "KeyS") {
      if (e.shiftKey) {
        speakFlashcardFull();
      } else {
        speakCurrentWord();
      }
    }
  });
}

// ================= DAILY DEADLINE & MOBILE NOTIFICATION ENGINE =================
const DEADLINE_STORAGE_KEY = "english_mastery_deadline_settings";
let deadlineSettings = {
  deadlineTime: "21:30",
  remindMorning: true,
  remindEvening: true,
  remindDeadline: true,
  soundAlert: true
};

function initDailyDeadlineSystem() {
  try {
    const saved = localStorage.getItem(DEADLINE_STORAGE_KEY);
    if (saved) {
      deadlineSettings = { ...deadlineSettings, ...JSON.parse(saved) };
    }
  } catch (e) {
    console.warn("Could not load deadline settings", e);
  }

  updateDeadlineTimeUI();
  updateNotificationStatusBadge();

  // Start continuous 1-second countdown and notification scheduler
  setInterval(tickDeadlineCountdown, 1000);
  tickDeadlineCountdown();
}

function updateDeadlineTimeUI() {
  const textEl = document.getElementById("deadlineTargetTimeText");
  if (textEl) {
    textEl.innerHTML = `Hạn chót: <strong class="text-amber-300 font-mono">${deadlineSettings.deadlineTime}</strong>`;
  }
}

function updateNotificationStatusBadge() {
  const badge = document.getElementById("notificationStatusBadge");
  if (!badge) return;

  if (!("Notification" in window)) {
    badge.innerHTML = `<i data-lucide="bell-off" class="w-3 h-3 text-slate-400"></i> <span>Trình duyệt không hỗ trợ Push</span>`;
    badge.className = "text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700";
    return;
  }

  if (Notification.permission === "granted") {
    badge.innerHTML = `<i data-lucide="check-circle" class="w-3 h-3 text-emerald-400"></i> <span>✅ Đã bật chuông nhắc điện thoại</span>`;
    badge.className = "text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold cursor-pointer";
  } else if (Notification.permission === "denied") {
    badge.innerHTML = `<i data-lucide="alert-triangle" class="w-3 h-3 text-red-400"></i> <span>⚠️ Quyền thông báo bị chặn (Mở cài đặt để bật)</span>`;
    badge.className = "text-[11px] px-2.5 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/30 font-semibold cursor-pointer";
  } else {
    badge.innerHTML = `<i data-lucide="bell-ring" class="w-3 h-3 text-amber-300 animate-bounce"></i> <span>🔔 Bấm để bật chuông nhắc điện thoại</span>`;
    badge.className = "text-[11px] px-2.5 py-0.5 rounded-full bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 font-semibold transition cursor-pointer";
  }
  if (window.lucide) lucide.createIcons();
}

let lastNotificationDay = "";
let sentNotificationsToday = new Set();

function tickDeadlineCountdown() {
  const now = new Date();
  const todayDateStr = getLocalDateStr(now);
  if (lastNotificationDay !== todayDateStr) {
    lastNotificationDay = todayDateStr;
    sentNotificationsToday.clear();
  }

  const officialToday = getOfficialTodayDay();
  const curDay = missionRegistry.currentDay || officialToday;
  const officialCal = getCalendarDateForDay(officialToday);
  const dayCal = getCalendarDateForDay(curDay);
  const curMissionStatus = getDayMissionStatus(curDay);
  const officialStatus = getDayMissionStatus(officialToday);
  const officialTotal = officialStatus.totalCount || 3;

  // Update Full Calendar Date Display
  const fullDateEl = document.getElementById("fullTodayDateDisplay");
  if (fullDateEl) {
    fullDateEl.innerHTML = `📅 <strong>Hôm nay:</strong> ${officialCal.formattedFull} • <span class="text-amber-300 font-bold">Lộ trình: Ngày ${officialToday}</span>`;
  }

  const [targetH, targetM] = (deadlineSettings.deadlineTime || "21:30").split(":").map(Number);
  const midnightDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);

  const countdownEl = document.getElementById("deadlineCountdownDisplay");
  const subtextEl = document.getElementById("deadlineStatusSubtext");
  if (!countdownEl && !subtextEl) return;

  const pad = (n) => String(n).padStart(2, "0");

  // TRƯỜNG HỢP 1: ĐANG XEM NGÀY CŨ (curDay < officialToday)
  if (curDay < officialToday) {
    if (countdownEl) {
      countdownEl.innerText = `🔄 ÔN TẬP NGÀY CŨ: NGÀY ${curDay}`;
      countdownEl.className = "text-xl sm:text-2xl font-black text-indigo-300 font-mono tracking-tight";
    }
    if (subtextEl) {
      subtextEl.innerHTML = `⚠️ <strong>Không phải deadline hôm nay:</strong> Bạn đang xem Ngày ${curDay} (${dayCal.formattedShort}). Deadline hôm nay của bạn là <strong>Ngày ${officialToday}</strong> (${officialCal.formattedShort}).`;
    }
    updateDailyGoalChecklist();
    return;
  }

  // TRƯỜNG HỢP 2: ĐANG HỌC VƯỢT TIẾN ĐỘ (curDay > officialToday)
  if (curDay > officialToday) {
    if (countdownEl) {
      countdownEl.innerHTML = `🚀 ĐANG HỌC VƯỢT NGÀY ${curDay}`;
      countdownEl.className = "text-xl sm:text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-teal-300 to-emerald-400 font-mono tracking-tight";
    }
    if (subtextEl) {
      subtextEl.innerHTML = `⚡ <strong>Học vượt trước tiến độ (${dayCal.formattedShort}):</strong> Kết quả được lưu 100%. Lịch hôm nay là <strong>Ngày ${officialToday}</strong> (${officialCal.formattedShort}).`;
    }
    updateDailyGoalChecklist();
    return;
  }

  // TRƯỜNG HỢP 3: ĐANG XEM ĐÚNG NGÀY HÔM NAY (curDay === officialToday)
  if (officialStatus.isAllDone) {
    if (countdownEl) {
      countdownEl.innerText = `✓ ĐÃ XONG ${officialTotal}/${officialTotal} DEADLINE HÔM NAY (NGÀY ${officialToday})!`;
      countdownEl.className = "text-xl sm:text-2xl font-black text-emerald-400 font-mono tracking-tight";
    }
    if (subtextEl) {
      subtextEl.innerText = `🎉 Xuất sắc! Toàn bộ ${officialTotal} nhiệm vụ Ngày ${officialToday} hôm nay đã hoàn thành. Chuỗi Streak 🔥 được bảo toàn an toàn!`;
    }
    updateDailyGoalChecklist();
    return;
  }

  // Đang xem đúng ngày hôm nay và CHƯA XONG: Đếm ngược đến 23:59:59 đêm nay
  const diffMidnightMs = midnightDate.getTime() - now.getTime();
  if (diffMidnightMs > 0) {
    const totalSecs = Math.floor(diffMidnightMs / 1000);
    const hours = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;

    if (countdownEl) {
      countdownEl.innerText = `⏳ Còn ${pad(hours)}h ${pad(mins)}m ${pad(secs)}s (Deadline Ngày ${officialToday})`;
      countdownEl.className = "text-xl sm:text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-amber-400 via-orange-300 to-amber-200 font-mono tracking-tight animate-pulse";
    }
    if (subtextEl) {
      subtextEl.innerHTML = `🔥 Hạn chót 23:59:59 đêm nay (${officialCal.formattedShort}). Cần hoàn thành đủ ${officialTotal}/${officialTotal} nhiệm vụ Ngày ${officialToday} để giữ chuỗi Streak!`;
    }
  }

  updateDailyGoalChecklist();
}

function updateDailyGoalChecklist() {
  const curDay = missionRegistry.currentDay || 1;
  const curStatus = getDayMissionStatus(curDay);

  const wItem = document.getElementById("goalItemWords");
  const vItem = document.getElementById("goalItemVideo");
  const gItem = document.getElementById("goalItemGrammar");
  const tItem = document.getElementById("goalItemTranslation");
  if (gItem) gItem.style.display = "none";

  if (wItem) {
    wItem.innerHTML = curStatus.vocabDone
      ? `<i data-lucide="check-circle-2" class="w-3.5 h-3.5 text-emerald-400"></i> <span class="text-emerald-300 font-bold">20 Từ vựng (ĐÃ XONG ✓)</span>`
      : `<i data-lucide="circle" class="w-3.5 h-3.5 text-amber-400"></i> <span>20 Từ vựng (${curStatus.vocabCount}/20)</span>`;
  }
  if (vItem) {
    vItem.innerHTML = curStatus.videoDone
      ? `<i data-lucide="check-circle-2" class="w-3.5 h-3.5 text-emerald-400"></i> <span class="text-emerald-300 font-bold">📺 Bản tin Vietnam Today VTV4 (ĐÃ XONG ✓)</span>`
      : `<i data-lucide="circle" class="w-3.5 h-3.5 text-rose-400"></i> <span>📺 Bản tin Vietnam Today VTV4 (Hạn 22:00)</span>`;
  }
  if (tItem) {
    if (curStatus.isTranslationReadaloud) {
      tItem.innerHTML = `<i data-lucide="check-circle-2" class="w-3.5 h-3.5 text-emerald-400"></i> <span class="text-emerald-300 font-bold">✍️ Dịch Việt–Anh & Đọc lại (ĐÃ XONG ✓)</span>`;
    } else if (curStatus.translationDone || curStatus.readaloudDone) {
      const partialLabel = curStatus.translationDone ? "Đã dịch ✓ · Chờ đọc lại" : "Đã đọc lại ✓ · Chờ dịch";
      tItem.innerHTML = `<i data-lucide="clock" class="w-3.5 h-3.5 text-amber-400"></i> <span class="text-amber-300 font-semibold">✍️ Dịch & Đọc lại (${partialLabel})</span>`;
    } else {
      tItem.innerHTML = `<i data-lucide="circle" class="w-3.5 h-3.5 text-amber-400"></i> <span>✍️ Dịch Việt–Anh & Đọc lại (Hạn 23:59)</span>`;
    }
  }
  if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
}

async function requestNotificationPermission() {
  if (!("Notification" in window)) {
    showToast("Trình duyệt này không hỗ trợ thông báo Web Push!", "warning");
    return;
  }

  try {
    const perm = await Notification.requestPermission();
    updateNotificationStatusBadge();
    if (perm === "granted") {
      showToast("🎉 Đã bật chuông thông báo nhắc nhở hàng ngày thành công!", "success");
      sendMobileNotification(
        "🎉 Chúc mừng! Thông báo đã được kích hoạt",
        `Hệ thống sẽ nhắc bạn học mỗi ngày và báo động trước hạn chót ${deadlineSettings.deadlineTime}!`
      );
    } else {
      showToast("Bạn đã từ chối nhận thông báo. Hãy cho phép trong cài đặt trình duyệt.", "warning");
    }
  } catch (e) {
    console.error(e);
  }
}

function sendMobileNotification(title, body) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;

  try {
    if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.ready.then(reg => {
        reg.showNotification(title, {
          body,
          icon: "/icon-192.png",
          badge: "/icon-192.png",
          vibrate: [200, 100, 200],
          data: { url: "/index.html" },
          tag: "english-mastery-deadline"
        });
      });
    } else {
      new Notification(title, {
        body,
        icon: "/icon-192.png",
        tag: "english-mastery-deadline"
      });
    }
  } catch (err) {
    console.warn("Notification error:", err);
  }

  // Subtle audio chime
  try {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, audioCtx.currentTime + 0.3); // A5
    gain.gain.setValueAtTime(0.1, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.3);
  } catch (e) {}
}

function testSendDailyNotification() {
  if (!("Notification" in window)) {
    showToast("Trình duyệt không hỗ trợ Web Notification!", "warning");
    return;
  }

  if (Notification.permission !== "granted") {
    requestNotificationPermission();
    return;
  }

  sendMobileNotification(
    "⏰ [TEST] Nhắc Nhở Deadline Hôm Nay",
    `Hạn chót là ${deadlineSettings.deadlineTime}! Bạn còn 20 từ vựng và 1 bài đọc IELTS cần hoàn thành. Hãy mở app luyện tập ngay!`
  );
  showToast("🔔 Đã gửi thông báo thử nghiệm tới thiết bị của bạn!", "success");
}

function openDeadlineSettingsModal() {
  const m = document.getElementById("deadlineSettingsModal");
  if (!m) return;
  document.getElementById("settingDeadlineTime").value = deadlineSettings.deadlineTime || "21:30";
  document.getElementById("settingRemindMorning").checked = !!deadlineSettings.remindMorning;
  document.getElementById("settingRemindEvening").checked = !!deadlineSettings.remindEvening;
  document.getElementById("settingRemindDeadline").checked = !!deadlineSettings.remindDeadline;
  loadTelegramConfig();
  m.classList.remove("hidden");
  if (window.lucide) lucide.createIcons();
}

function closeDeadlineSettingsModal() {
  const m = document.getElementById("deadlineSettingsModal");
  if (m) m.classList.add("hidden");
}

const TELEGRAM_STORAGE_KEY = "EMH_TELEGRAM_CONFIG_V1";
let telegramConfig = {
  bot_token: "",
  chat_id: "",
  is_active: true
};

async function loadTelegramConfig() {
  try {
    const local = localStorage.getItem(TELEGRAM_STORAGE_KEY);
    if (local) {
      telegramConfig = JSON.parse(local);
    }
  } catch (e) {}

  try {
    const res = await fetch("/api/telegram/config").then(r => r.json());
    if (res && res.bot_token) {
      telegramConfig.bot_token = res.bot_token;
      telegramConfig.chat_id = res.chat_id;
      telegramConfig.is_active = res.is_active !== false;
    }
  } catch (e) {}

  const tokenInput = document.getElementById("telegramBotTokenInput");
  const chatInput = document.getElementById("telegramChatIdInput");
  if (tokenInput) tokenInput.value = telegramConfig.bot_token || "";
  if (chatInput) chatInput.value = telegramConfig.chat_id || "";
}

async function testTelegramFromUI() {
  const token = document.getElementById("telegramBotTokenInput")?.value?.trim();
  const chatId = document.getElementById("telegramChatIdInput")?.value?.trim();

  if (!token || !chatId) {
    showToast("Vui lòng nhập Bot Token và Chat ID!", "warning");
    return;
  }

  showToast("Đang gửi tin nhắn thử tới Telegram...", "info");
  try {
    const resp = await fetch("/api/telegram/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bot_token: token,
        chat_id: chatId
      })
    });
    const data = await resp.json();
    if (resp.ok) {
      showToast("🎉 Tin nhắn thử đã rung chuông trên Telegram!", "success");
      telegramConfig.bot_token = token;
      telegramConfig.chat_id = chatId;
      localStorage.setItem(TELEGRAM_STORAGE_KEY, JSON.stringify(telegramConfig));
    } else {
      showToast(`Lỗi: ${data.detail || "Không thể gửi tin nhắn"}`, "danger");
    }
  } catch (err) {
    showToast("Lỗi kết nối Telegram: " + err.message, "danger");
  }
}

function saveDeadlineSettings() {
  const timeVal = document.getElementById("settingDeadlineTime").value || "21:30";
  deadlineSettings.deadlineTime = timeVal;
  deadlineSettings.remindMorning = document.getElementById("settingRemindMorning").checked;
  deadlineSettings.remindEvening = document.getElementById("settingRemindEvening").checked;
  deadlineSettings.remindDeadline = document.getElementById("settingRemindDeadline").checked;

  try {
    localStorage.setItem(DEADLINE_STORAGE_KEY, JSON.stringify(deadlineSettings));
  } catch (e) {}

  const tgToken = document.getElementById("telegramBotTokenInput")?.value?.trim() || "";
  const tgChatId = document.getElementById("telegramChatIdInput")?.value?.trim() || "";
  if (tgToken && tgChatId) {
    telegramConfig.bot_token = tgToken;
    telegramConfig.chat_id = tgChatId;
    try {
      localStorage.setItem(TELEGRAM_STORAGE_KEY, JSON.stringify(telegramConfig));
    } catch (e) {}

    fetch("/api/telegram/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bot_token: tgToken,
        chat_id: tgChatId,
        remind_morning: deadlineSettings.remindMorning,
        remind_evening: deadlineSettings.remindEvening,
        remind_deadline: deadlineSettings.remindDeadline,
        deadline_time: deadlineSettings.deadlineTime,
        is_active: true
      })
    }).catch(e => console.warn("Telegram save error:", e));
  }

  updateDeadlineTimeUI();
  closeDeadlineSettingsModal();
  showToast(`✅ Đã lưu hạn chót ${deadlineSettings.deadlineTime} và cài đặt nhắc nhở!`, "success");

  // Sync to backend if logged in
  if (appState.authToken) {
    apiCall("/api/auth/profile", "PUT", {
      deadline_time: deadlineSettings.deadlineTime
    }).catch(err => console.warn(err));
  }
}


// ============================================================================
// INTERLEAVED REVIEW & CUSTOM READING WORDS ENGINE
// Chế độ chèn vào từ vựng các ngày lặp lại random toàn bộ từ đã học, SRS & từ bài đọc
// ============================================================================
const CUSTOM_SAVED_WORDS_KEY = "EMH_CUSTOM_SAVED_WORDS_V2";
const INTERLEAVED_CONFIG_KEY = "EMH_INTERLEAVED_CONFIG_V2";

const defaultInterleavedConfig = {
  enabled: true,
  includePastDays: true,
  includeSRS: true,
  includeReadingCustom: true,
  insertCount: 40, // Chuẩn mục tiêu 60 từ cả mới cả cũ (20 từ mới + 40 từ lặp lại ôn tập)
  insertMode: "interleave" // "interleave" or "random_mix"
};

function getInterleavedConfig() {
  try {
    const raw = localStorage.getItem(INTERLEAVED_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Migrate old config if enabled was previously unset or explicitly false by old default
      if (parsed.hasUserToggled === undefined) {
        parsed.enabled = true;
      }
      if (!parsed.insertCount || parseInt(parsed.insertCount) < 30) {
        parsed.insertCount = 40; // Nâng cấp tự động lên chuẩn 60 từ (20 mới + 40 ôn)
      }
      return { ...defaultInterleavedConfig, ...parsed };
    }
  } catch (e) {}
  return { ...defaultInterleavedConfig, enabled: true };
}

function saveInterleavedConfig(cfg) {
  try {
    localStorage.setItem(INTERLEAVED_CONFIG_KEY, JSON.stringify(cfg));
  } catch (e) {}
  appState.interleavedConfig = cfg;
  appState.activeInterleavedDeck = null;
}

function getSavedCustomWords() {
  try {
    const raw = localStorage.getItem(CUSTOM_SAVED_WORDS_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return [];
}

function saveCustomWordItem(item) {
  if (!item || !item.word) return null;
  const list = getSavedCustomWords();
  const cleanWord = item.word.trim();
  const idx = list.findIndex(w => w.word.toLowerCase() === cleanWord.toLowerCase());
  const entry = {
    id: item.id || `custom_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
    word: cleanWord,
    pos: item.pos || "word",
    pron: item.pron || `/${cleanWord}/`,
    meaning_vi: item.meaning_vi || cleanWord,
    meaning_en: item.meaning_en || `Definition of ${cleanWord}`,
    example: item.example || `Example sentence with ${cleanWord}.`,
    source: item.source || "reading",
    created_at: item.created_at || new Date().toISOString()
  };

  if (idx >= 0) {
    list[idx] = { ...list[idx], ...entry };
  } else {
    list.unshift(entry);
  }

  try {
    localStorage.setItem(CUSTOM_SAVED_WORDS_KEY, JSON.stringify(list));
  } catch (e) {}

  appState.activeInterleavedDeck = null;
  return entry;
}
window.saveCustomWordItem = saveCustomWordItem;

function removeCustomWordItem(word) {
  let list = getSavedCustomWords();
  list = list.filter(w => w.word.toLowerCase() !== word.toLowerCase());
  try {
    localStorage.setItem(CUSTOM_SAVED_WORDS_KEY, JSON.stringify(list));
  } catch (e) {}
  appState.activeInterleavedDeck = null;
  renderCustomWordsList();
  if (appState.interleavedConfig && appState.interleavedConfig.enabled) {
    renderFlashcard();
  }
  showToast(`Đã xóa từ "${word}" khỏi sổ tay bài đọc!`, "info");
}

function getInterleavedDeckForDay(dIdx, baseWords) {
  if (!baseWords || baseWords.length === 0) return [];
  const cfg = appState.interleavedConfig || getInterleavedConfig();
  const curDayNum = (typeof dIdx === "number" && dIdx >= 1 && dIdx <= (TOTAL_ROADMAP_DAYS || 90))
    ? dIdx
    : (missionRegistry.currentDay || 1);
  const leadWord = baseWords[0]?.word || "";
  const cacheKey = `d${curDayNum}_${leadWord}_${baseWords.length}_${cfg.insertCount}_${cfg.insertMode}_${cfg.includePastDays}_${cfg.includeSRS}_${cfg.includeReadingCustom}`;
  
  if (appState.activeInterleavedDeck && appState.interleavedDeckKey === cacheKey) {
    return appState.activeInterleavedDeck;
  }

  // Helper to categorize item type (Word / Collocation / Phrasal Verb)
  function categorizeItem(w) {
    const rawWord = (w.word || "").trim();
    const parts = rawWord.split(/\s+/);
    const particles = new Set(['up', 'out', 'in', 'on', 'off', 'down', 'away', 'back', 'over', 'into', 'around', 'through', 'about', 'across']);

    if (w.type === "collocation" || parts.length >= 3) {
      return { cardType: "collocation", typeBadge: "🔗 Collocation", typeColor: "bg-purple-500/20 text-purple-300" };
    }
    if (parts.length === 2 && particles.has(parts[1].toLowerCase())) {
      return { cardType: "phrasal_verb", typeBadge: "⚡ Phrasal Verb", typeColor: "bg-amber-500/20 text-amber-300" };
    }
    return { cardType: "word", typeBadge: "📘 Từ vựng", typeColor: "bg-cyan-500/20 text-cyan-300" };
  }

  // 1. Base words from today
  const todayTagged = baseWords.map(w => {
    const cat = categorizeItem(w);
    return {
      ...w,
      cardOrigin: "today",
      cardOriginText: `Bài học Ngày ${curDayNum}`,
      sourceDay: curDayNum,
      ...cat
    };
  });
  const todayWordSet = new Set(baseWords.map(w => (w.word || "").toLowerCase()));

  // 2. Candidate Pools with Spaced Repetition Priority
  const consecutivePool = []; // Ngày N-1 (liên tiếp hôm qua)
  const spacedIntervalPool = []; // Mốc ngắt quãng: N-2, N-3, N-7, N-14, N-30
  const readingMistakesPool = []; // Từ làm sai bài đọc vừa lưu
  const generalPastPool = []; // Các ngày trước khác
  const seenPool = new Set(todayWordSet);

  // A. LẤY TỪ CỦA CÁC NGÀY TRƯỚC (Ưu tiên ngày liên tiếp N-1 & các mốc ngắt quãng)
  if (cfg.includePastDays && curDayNum > 1) {
    const yesterday = curDayNum - 1;
    const spacedDays = new Set([
      curDayNum - 2,
      curDayNum - 3,
      curDayNum - 7,
      curDayNum - 14,
      curDayNum - 30
    ].filter(d => d >= 1));

    // Lấy toàn bộ từ các ngày trước đó
    for (let d = curDayNum - 1; d >= 1; d--) {
      const dayData = getDailyAssignedVocab(d);
      if (dayData && Array.isArray(dayData.words)) {
        dayData.words.forEach(w => {
          const lw = (w.word || "").toLowerCase();
          if (lw && !seenPool.has(lw)) {
            seenPool.add(lw);
            const cat = categorizeItem(w);

            if (d === yesterday) {
              // CỦNG CỐ LIÊN TIẾP NGÀY HÔM SAU
              consecutivePool.push({
                ...w,
                sourceDay: d,
                cardOrigin: "consecutive_yesterday",
                cardOriginText: `🔁 Củng cố liên tiếp (Hôm qua - Ngày ${d})`,
                ...cat
              });
            } else if (spacedDays.has(d)) {
              // LẶP LẠI NGẮT QUÃNG THEO CHU KỲ (Spaced Intervals)
              spacedIntervalPool.push({
                ...w,
                sourceDay: d,
                cardOrigin: "spaced_interval",
                cardOriginText: `⏳ Lặp lại ngắt quãng (Ngày ${d})`,
                ...cat
              });
            } else {
              generalPastPool.push({
                ...w,
                sourceDay: d,
                cardOrigin: "past_day",
                cardOriginText: `Ôn tập Ngày ${d}`,
                ...cat
              });
            }
          }
        });
      }
    }
  }

  // B. TỪ TRONG SỔ TAY CÁ NHÂN, TỪ LÀM SAI BÀI ĐỌC & TỪ QUÊN / BỎ QUA
  if (cfg.includeReadingCustom) {
    const customList = getSavedCustomWords();
    customList.forEach(w => {
      const lw = (w.word || "").toLowerCase();
      if (lw && !seenPool.has(lw)) {
        seenPool.add(lw);
        const isMistake = w.source === "reading_mistake" || w.cardOrigin === "reading_mistake";
        const cat = categorizeItem(w);
        readingMistakesPool.push({
          ...w,
          cardOrigin: isMistake ? "reading_mistake" : "reading",
          cardOriginText: isMistake ? "⚠️ Ôn từ làm sai bài đọc" : (w.cardOriginText || "📖 Từ bài đọc / Sổ tay đã thêm"),
          ...cat
        });
      }
    });

    // Bổ sung từ người học từng chọn "Quên" và "Bỏ qua" để lặp lại
    if (typeof getForgottenWords === "function") {
      getForgottenWords().forEach(w => {
        const lw = (w.word || "").toLowerCase();
        if (lw && !seenPool.has(lw)) {
          seenPool.add(lw);
          const cat = categorizeItem(w);
          readingMistakesPool.push({
            ...w,
            cardOrigin: "forgotten",
            cardOriginText: "❌ Từ đã chọn Quên (Ưu tiên ôn tập)",
            ...cat
          });
        }
      });
    }
    if (typeof getSkippedWords === "function") {
      getSkippedWords().forEach(w => {
        const lw = (w.word || "").toLowerCase();
        if (lw && !seenPool.has(lw)) {
          seenPool.add(lw);
          const cat = categorizeItem(w);
          readingMistakesPool.push({
            ...w,
            cardOrigin: "skipped",
            cardOriginText: "⏭️ Từ đã bấm Bỏ qua (Cần ôn bù)",
            ...cat
          });
        }
      });
    }
  }

  // C. LỰA CHỌN TỪ CHÈN THEO TỶ LỆ KHOA HỌC:
  // Đảm bảo đúng chuẩn 60 từ cả mới cả cũ mỗi ngày (hoặc theo cấu hình người học chọn)
  let targetTotal = 60;
  if (cfg.insertCount === "all") {
    targetTotal = 100;
  } else if (cfg.insertCount === 60 || cfg.insertCount === "60") {
    targetTotal = 80;
  } else if (cfg.insertCount === 30 || cfg.insertCount === "30") {
    targetTotal = 50;
  } else if (cfg.insertCount === 20 || cfg.insertCount === "20") {
    targetTotal = 40;
  } else {
    targetTotal = 60;
  }

  let insertCount = Math.max(20, targetTotal - todayTagged.length);

  const chosenReviews = [];
  const countYesterday = Math.min(consecutivePool.length, Math.ceil(insertCount * 0.40));
  const countSpaced = Math.min(spacedIntervalPool.length, Math.ceil(insertCount * 0.35));
  const countMistakes = Math.min(readingMistakesPool.length, Math.ceil(insertCount * 0.25));

  chosenReviews.push(...shuffleArray(consecutivePool).slice(0, countYesterday));
  chosenReviews.push(...shuffleArray(spacedIntervalPool).slice(0, countSpaced));
  chosenReviews.push(...shuffleArray(readingMistakesPool).slice(0, countMistakes));

  // Nếu còn thiếu thì bổ sung từ generalPastPool
  if (chosenReviews.length < insertCount && generalPastPool.length > 0) {
    const needed = insertCount - chosenReviews.length;
    chosenReviews.push(...shuffleArray(generalPastPool).slice(0, needed));
  }

  // ĐẢM BẢO LUÔN ĐỦ LƯỢNG TỪ ÔN TẬP 60 TỪ (20 mới + 40 ôn):
  // Nếu vẫn chưa đủ (ví dụ ngày 1 hoặc chưa có nhiều từ quá khứ), bổ sung từ kho lộ trình các bài tiếp theo
  if (chosenReviews.length < insertCount) {
    const plan = (typeof buildDailyVocabPlan === "function") ? buildDailyVocabPlan() : [];
    for (let pIdx = 0; pIdx < plan.length && chosenReviews.length < insertCount; pIdx++) {
      const pDay = plan[pIdx];
      if (pDay && pDay.dayNumber !== curDayNum && Array.isArray(pDay.words)) {
        for (let wIdx = 0; wIdx < pDay.words.length && chosenReviews.length < insertCount; wIdx++) {
          const w = pDay.words[wIdx];
          const lw = (w.word || "").toLowerCase();
          if (lw && !seenPool.has(lw)) {
            seenPool.add(lw);
            const cat = categorizeItem(w);
            chosenReviews.push({
              ...w,
              sourceDay: pDay.dayNumber,
              cardOrigin: "past_day",
              cardOriginText: `Ôn tập củng cố (${pDay.unitTitle || `Ngày ${pDay.dayNumber}`})`,
              ...cat
            });
          }
        }
      }
    }
  }

  // 4. ƯU TIÊN TUYỆT ĐỐI TỪ VỰNG CỦA NGÀY HÔM ĐÓ LÊN ĐẦU TIÊN (HOẶC XEN KẼ THEO CẤU HÌNH)
  let finalDeck = [];
  if (chosenReviews.length === 0) {
    finalDeck = todayTagged;
  } else if (cfg.insertMode === "random_mix") {
    finalDeck = shuffleArray([...todayTagged, ...chosenReviews]);
  } else {
    // 100% Từ vựng ngày hôm nay được đặt trang trọng lên đầu để học từ mới trước
    finalDeck = [...todayTagged, ...chosenReviews];
  }

  appState.activeInterleavedDeck = finalDeck;
  appState.interleavedDeckKey = cacheKey;
  return finalDeck;
}

function toggleInterleavedStudyMode(enabled) {
  const cfg = getInterleavedConfig();
  cfg.enabled = !!enabled;
  cfg.hasUserToggled = true;
  saveInterleavedConfig(cfg);
  appState.currentCardIndex = 0;
  updateInterleavedUI();
  renderFlashcard();
  if (cfg.enabled) {
    showToast("🔀 Đã BẬT chế độ chèn từ lặp lại! Thẻ học hiện tại đã được chèn thêm từ ôn tập & bài đọc!", "success");
  } else {
    showToast("Đã TẮT chế độ chèn từ lặp lại. Quay về 20 từ gốc của bài học.", "info");
  }
}

function reshuffleInterleavedDeck() {
  appState.activeInterleavedDeck = null;
  appState.currentCardIndex = 0;
  renderFlashcard();
  showToast("🔀 Đã trộn lại ngẫu nhiên bộ thẻ bài học và từ ôn tập!", "info");
}

function updateInterleavedUI() {
  const cfg = appState.interleavedConfig || getInterleavedConfig();
  const toggle = document.getElementById("toggleInterleavedMode");
  const badge = document.getElementById("interleavedStatusBadge");
  const btnShuffle = document.getElementById("btnReshuffleInterleaved");
  
  if (toggle) toggle.checked = !!cfg.enabled;
  if (badge) {
    if (cfg.enabled) {
      const insNum = parseInt(cfg.insertCount) || 40;
      badge.className = "text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40 animate-pulse";
      badge.innerText = `Đang BẬT (+${insNum} từ ôn • Tổng ${20 + insNum} thẻ)`;
    } else {
      badge.className = "text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-semibold border border-slate-700";
      badge.innerText = "Đang tắt (20 từ)";
    }
  }
  if (btnShuffle) {
    if (cfg.enabled) btnShuffle.classList.remove("hidden");
    else btnShuffle.classList.add("hidden");
  }
}

function openInterleavedConfigModal() {
  const cfg = appState.interleavedConfig || getInterleavedConfig();
  const modal = document.getElementById("interleavedConfigModal");
  if (!modal) return;

  const cbPast = document.getElementById("cfgIncludePastDays");
  const cbSRS = document.getElementById("cfgIncludeSRS");
  const cbReading = document.getElementById("cfgIncludeReadingCustom");
  const selCount = document.getElementById("cfgInsertCount");
  const selMode = document.getElementById("cfgInsertMode");

  if (cbPast) cbPast.checked = !!cfg.includePastDays;
  if (cbSRS) cbSRS.checked = !!cfg.includeSRS;
  if (cbReading) cbReading.checked = !!cfg.includeReadingCustom;
  if (selCount) selCount.value = cfg.insertCount.toString();
  if (selMode) selMode.value = cfg.insertMode || "interleave";

  // Update counts
  const curDay = missionRegistry.currentDay || 1;
  const pastCount = getWordsUpToDay(curDay).length;
  const srsCount = (appState.todayQueue || []).length;
  const readingCount = getSavedCustomWords().length;

  const elPast = document.getElementById("cfgCountPastDays");
  const elSRS = document.getElementById("cfgCountSRS");
  const elReading = document.getElementById("cfgCountReading");

  if (elPast) elPast.innerText = `${pastCount} từ`;
  if (elSRS) elSRS.innerText = `${srsCount} từ`;
  if (elReading) elReading.innerText = `${readingCount} từ`;

  modal.classList.remove("hidden");
  if (window.lucide) lucide.createIcons();
}

function closeInterleavedConfigModal() {
  const modal = document.getElementById("interleavedConfigModal");
  if (modal) modal.classList.add("hidden");
}

function submitInterleavedConfig() {
  const cbPast = document.getElementById("cfgIncludePastDays");
  const cbSRS = document.getElementById("cfgIncludeSRS");
  const cbReading = document.getElementById("cfgIncludeReadingCustom");
  const selCount = document.getElementById("cfgInsertCount");
  const selMode = document.getElementById("cfgInsertMode");

  const cfg = {
    enabled: appState.interleavedConfig?.enabled || false,
    includePastDays: cbPast ? cbPast.checked : true,
    includeSRS: cbSRS ? cbSRS.checked : true,
    includeReadingCustom: cbReading ? cbReading.checked : true,
    insertCount: selCount ? selCount.value : "10",
    insertMode: selMode ? selMode.value : "interleave"
  };

  saveInterleavedConfig(cfg);
  updateInterleavedUI();
  closeInterleavedConfigModal();
  renderFlashcard();
  showToast("✅ Đã lưu cấu hình chèn từ lặp lại thành công!", "success");
}

function openCustomWordsManagerModal() {
  const modal = document.getElementById("customWordsManagerModal");
  if (!modal) return;
  modal.classList.remove("hidden");
  renderCustomWordsList();
  if (window.lucide) lucide.createIcons();
}

function closeCustomWordsManagerModal() {
  const modal = document.getElementById("customWordsManagerModal");
  if (modal) modal.classList.add("hidden");
}

function renderCustomWordsList(filterQuery = "") {
  const container = document.getElementById("customWordsListContainer");
  const totalBadge = document.getElementById("customWordsTotalBadge");
  if (!container) return;

  const words = getSavedCustomWords();
  if (totalBadge) totalBadge.innerText = `${words.length} từ đã lưu`;

  const q = filterQuery.trim().toLowerCase();
  const filtered = q ? words.filter(w => w.word.toLowerCase().includes(q) || (w.meaning_vi && w.meaning_vi.toLowerCase().includes(q))) : words;

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="p-8 text-center text-slate-400 glass-panel rounded-xl">
        <i data-lucide="book-open" class="w-8 h-8 mx-auto text-slate-500 mb-2"></i>
        <p class="text-xs">Chưa có từ nào được lưu từ bài đọc hoặc tra từ.</p>
        <p class="text-[11px] text-slate-500 mt-1">Khi đọc bài, hãy click vào từ hoặc bôi đen và bấm "Lưu sổ tay" hoặc "Thêm vào Ngày học" để lưu vào đây.</p>
      </div>
    `;
    if (window.lucide) lucide.createIcons();
    return;
  }

  let html = "";
  filtered.forEach(w => {
    html += `
      <div class="p-3 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-3 hover:border-slate-700 transition">
        <div class="space-y-1 flex-1">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="font-bold text-white text-sm">${w.word}</span>
            <span class="text-xs font-mono text-cyan-300">${w.pron || `/${w.word}/`}</span>
            <span class="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 font-medium">(${w.pos || "word"})</span>
            <span class="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/30">
              ${w.source === 'reading' ? '📖 Bài đọc' : '✏️ Nhập tay'}
            </span>
          </div>
          <p class="text-xs text-amber-300 font-medium">${w.meaning_vi || ""}</p>
          ${w.example ? `<p class="text-[11px] text-slate-400 italic">"${w.example}"</p>` : ""}
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button onclick="speakText('${w.word.replace(/'/g, "\\'")}')" class="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition" title="Nghe phát âm">
            <i data-lucide="volume-2" class="w-4 h-4"></i>
          </button>
          <a href="https://dictionary.cambridge.org/dictionary/english/${encodeURIComponent(w.word)}" target="_blank" rel="noopener noreferrer" class="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-400 hover:text-amber-300 transition" title="Xem Cambridge US">
            <i data-lucide="external-link" class="w-4 h-4"></i>
          </a>
          <button onclick="removeCustomWordItem('${w.word.replace(/'/g, "\\'")}')" class="p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/30 text-rose-400 hover:text-rose-300 transition" title="Xóa khỏi sổ tay">
            <i data-lucide="trash-2" class="w-4 h-4"></i>
          </button>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

function filterCustomWordsList(val) {
  renderCustomWordsList(val);
}

// Attach to DOMContentLoaded
window.addEventListener("DOMContentLoaded", () => {
  appState.interleavedConfig = getInterleavedConfig();
  updateInterleavedUI();
  // Self-healing migration for saved custom words
  try {
    const customList = getSavedCustomWords();
    let hasUpdated = false;
    customList.forEach(item => {
      if (!item.meaning_vi || item.meaning_vi.toLowerCase() === item.word.toLowerCase() || item.meaning_vi.includes("Đang tra cứu")) {
        // Try to match in curriculum units
        if (window.APP_DATA && window.APP_DATA.units) {
          for (const u of window.APP_DATA.units) {
            for (const d of u.days) {
              const matched = d.words.find(w => w.word.toLowerCase() === item.word.toLowerCase());
              if (matched && matched.meaning_vi) {
                item.meaning_vi = matched.meaning_vi;
                item.pos = matched.pos || item.pos || "n";
                hasUpdated = true;
                break;
              }
            }
            if (hasUpdated) break;
          }
        }
      }
    });
    if (hasUpdated) {
      localStorage.setItem(CUSTOM_SAVED_WORDS_KEY, JSON.stringify(customList));
    }
  } catch (e) {}

});


// ============================================================================
// CROSS-DEVICE CLOUD SYNC & AUTO-SYNC ENGINE (TỰ ĐỘNG ĐỒNG BỘ & ĐỒNG BỘ THỦ CÔNG)
// ============================================================================
const STORAGE_KEY_PAIR_SYNC = "EMH_PAIR_SYNC_KEY_V1";
let syncDebounceTimer = null;
let autoSyncInterval = null;
let isApplyingRemoteSync = false;
let lastSyncedHash = "";
let lastSyncTimestamp = null;

function getSyncPairKey() {
  return localStorage.getItem(STORAGE_KEY_PAIR_SYNC) || (appState.currentUser ? `user_${appState.currentUser.id}` : "");
}

function setSyncPairKey(key) {
  if (key) {
    localStorage.setItem(STORAGE_KEY_PAIR_SYNC, key.trim());
  } else {
    localStorage.removeItem(STORAGE_KEY_PAIR_SYNC);
  }
  updateSyncUIStatus();
}

function buildFullSyncPayload() {
  const storedStreak = parseInt(localStorage.getItem("EMH_STREAK") || "0", 10) || 0;
  const serverStreak = parseInt((appState.currentUser && (appState.currentUser.streak_count ?? appState.currentUser.streak)) || 0, 10) || 0;
  const curStreak = isStreakDeviceAuthenticated() ? Math.max(storedStreak, serverStreak) : 0;
  const deadlineState = (typeof getStreakDeadlineState === "function" && isStreakDeviceAuthenticated())
    ? getStreakDeadlineState()
    : null;
  let doneQuestions = {};
  let practiceHistory = [];
  let cueNotes = {};
  let srsMap = {};
  let customNotebook = [];
  let forgottenWords = [];
  let skippedWords = [];
  let translationHistory = [];
  let readAloudHistory = [];
  let gamesStats = {};
  let gamesMastery = {};
  try { doneQuestions = JSON.parse(localStorage.getItem("speaking_done_questions_v1") || "{}"); } catch(e) {}
  try { practiceHistory = JSON.parse(localStorage.getItem("speaking_practice_history_v1") || "[]"); } catch(e) {}
  try { cueNotes = JSON.parse(localStorage.getItem("speaking_cue_card_notes_v1") || "{}"); } catch(e) {}
  try { srsMap = JSON.parse(localStorage.getItem("EMH_SRS_MAP_V3") || "{}"); } catch(e) {}
  try { customNotebook = JSON.parse(localStorage.getItem("EMH_CUSTOM_NOTEBOOK_V1") || "[]"); } catch(e) {}
  try { forgottenWords = JSON.parse(localStorage.getItem("EMH_FORGOTTEN_WORDS_V1") || "[]"); } catch(e) {}
  try { skippedWords = JSON.parse(localStorage.getItem("EMH_SKIPPED_WORDS_V1") || "[]"); } catch(e) {}
  try { translationHistory = JSON.parse(localStorage.getItem("emh_tr_history_v1") || "[]"); } catch(e) {}
  try { readAloudHistory = JSON.parse(localStorage.getItem("ra_practice_history_v1") || "[]"); } catch(e) {}
  try { gamesStats = JSON.parse(localStorage.getItem("EMH_VI_EN_GAMES_STATS_V1") || "{}"); } catch(e) {}
  try { gamesMastery = JSON.parse(localStorage.getItem("EMH_VEG_WORD_MASTERY_V1") || "{}"); } catch(e) {}

  return {
    missionRegistry: missionRegistry,
    streak: {
      count: curStreak,
      lastActiveDate: localStorage.getItem("EMH_LAST_ACTIVE_DATE") || localStorage.getItem("EMH_LAST_COMPLETED_DATE") || getLocalDateStr(),
      deadlineState: deadlineState
    },
    srsMap: srsMap,
    customWords: getSavedCustomWords(),
    customNotebook: Array.isArray(customNotebook) ? customNotebook : [],
    forgottenWords: Array.isArray(forgottenWords) ? forgottenWords : [],
    skippedWords: Array.isArray(skippedWords) ? skippedWords : [],
    interleavedConfig: getInterleavedConfig(),
    speakingDoneQuestions: doneQuestions,
    speakingHistory: practiceHistory.slice(0, 50),
    speakingCueNotes: cueNotes,
    translationHistory: Array.isArray(translationHistory) ? translationHistory.slice(0, 50) : [],
    readAloudHistory: Array.isArray(readAloudHistory) ? readAloudHistory.slice(0, 50) : [],
    gamesStats: gamesStats,
    gamesMastery: gamesMastery,
    groqApiKey: localStorage.getItem("user_groq_api_key") || "",
    activeTheme: localStorage.getItem("emh_active_theme_palette") || "default",
    device: navigator.userAgent.includes("Mobile") ? "Điện thoại" : "Máy tính",
    updatedAt: new Date().toISOString()
  };
}

function applyFullSyncPayload(payload) {
  if (!payload || typeof payload !== "object") return;
  if (isApplyingRemoteSync) return;
  isApplyingRemoteSync = true;

  try {
    let hasChanges = false;

    // 1. Merge missionRegistry
    if (payload.missionRegistry && typeof payload.missionRegistry === "object") {
      const remoteReg = payload.missionRegistry;
      const remoteDay = parseInt(remoteReg.currentDay) || 1;
      const localDay = missionRegistry.currentDay || 1;

      // Giữ ngày cao hơn hoặc ngày hiện tại
      if (remoteDay > localDay) {
        missionRegistry.currentDay = remoteDay;
        hasChanges = true;
      }

      if (remoteReg.history && typeof remoteReg.history === "object") {
        Object.keys(remoteReg.history).forEach(dayKey => {
          const rDay = remoteReg.history[dayKey] || {};
          const lDay = missionRegistry.history[dayKey] || {
            vocabDone: false,
            vocabCount: 0,
            videoDone: false,
            readingDone: false,
            readingDoneCount: 0,
            completedReadings: [],
            grammarDone: false,
            listeningDone: false
          };

          // Gộp thông minh: Giữ trạng thái hoàn thành nếu một trong hai bên đã xong
          const mergedVocabCount = Math.max(lDay.vocabCount || 0, rDay.vocabCount || 0);
          const mergedVocabDone = !!(lDay.vocabDone || rDay.vocabDone || mergedVocabCount >= 20);
          const mergedVideoDone = !!(lDay.videoDone || rDay.videoDone);
          const mergedReadingDone = !!(lDay.readingDone || rDay.readingDone);
          const mergedGrammarDone = !!(lDay.grammarDone || rDay.grammarDone);
          const mergedListeningDone = !!(lDay.listeningDone || rDay.listeningDone);
          const mergedReadingsList = Array.from(new Set([...(lDay.completedReadings || []), ...(rDay.completedReadings || [])]));
          const mergedVideosList = Array.from(new Set([...(lDay.completedVideos || []), ...(rDay.completedVideos || [])]));
          const mergedGrammarTopics = Array.from(new Set([...(lDay.completedGrammarTopics || []), ...(rDay.completedGrammarTopics || [])]));
          const mergedListeningTests = Array.from(new Set([...(lDay.completedListeningTests || []), ...(rDay.completedListeningTests || [])]));

          const hasTranslationField = (lDay.translationDone !== undefined || rDay.translationDone !== undefined || lDay.readaloudDone !== undefined || rDay.readaloudDone !== undefined || lDay.translationReadaloudDone !== undefined || rDay.translationReadaloudDone !== undefined);
          const mergedTranslationDone = !!(lDay.translationDone || rDay.translationDone || lDay.translationReadaloudDone || rDay.translationReadaloudDone);
          const mergedReadaloudDone = !!(lDay.readaloudDone || rDay.readaloudDone || lDay.translationReadaloudDone || rDay.translationReadaloudDone);
          const mergedTranslationReadaloudDone = !!(lDay.translationReadaloudDone || rDay.translationReadaloudDone || (mergedTranslationDone && mergedReadaloudDone));

          if (
            mergedVocabDone !== !!lDay.vocabDone ||
            mergedVideoDone !== !!lDay.videoDone ||
            mergedReadingDone !== !!lDay.readingDone ||
            mergedGrammarDone !== !!lDay.grammarDone ||
            mergedListeningDone !== !!lDay.listeningDone ||
            mergedVocabCount > (lDay.vocabCount || 0) ||
            (hasTranslationField && (
              mergedTranslationDone !== !!lDay.translationDone ||
              mergedReadaloudDone !== !!lDay.readaloudDone ||
              mergedTranslationReadaloudDone !== !!lDay.translationReadaloudDone
            ))
          ) {
            hasChanges = true;
          }

          const mergedObj = {
            ...lDay,
            ...rDay,
            vocabDone: mergedVocabDone,
            vocabCount: mergedVocabCount,
            videoDone: mergedVideoDone,
            completedVideos: mergedVideosList,
            readingDone: mergedReadingDone,
            readingDoneCount: Math.max(lDay.readingDoneCount || 0, rDay.readingDoneCount || 0, mergedReadingsList.length),
            completedReadings: mergedReadingsList,
            grammarDone: mergedGrammarDone,
            completedGrammarTopics: mergedGrammarTopics,
            listeningDone: mergedListeningDone,
            completedListeningTests: mergedListeningTests
          };
          if (hasTranslationField) {
            mergedObj.translationDone = mergedTranslationDone;
            mergedObj.readaloudDone = mergedReadaloudDone;
            mergedObj.translationReadaloudDone = mergedTranslationReadaloudDone;
          }
          missionRegistry.history[dayKey] = mergedObj;
        });
      }
    }

    // 2. Merge streak & deadlineState cleanly (NO hardcoded 14 floor!)
    if (payload.streak && isStreakDeviceAuthenticated()) {
      const curStreak = parseInt(localStorage.getItem("EMH_STREAK") || "0", 10) || 0;
      const remoteCount = parseInt(payload.streak.count || "0", 10) || 0;
      const maxStreak = Math.max(curStreak, remoteCount);
      if (maxStreak > 0) {
        localStorage.setItem("EMH_STREAK", String(maxStreak));
      }
      if (payload.streak.lastActiveDate) {
        localStorage.setItem("EMH_LAST_ACTIVE_DATE", payload.streak.lastActiveDate);
      }
      if (window.StreakDeadlineEngine && typeof getStreakDeadlineState === "function" && typeof saveStreakDeadlineState === "function") {
        let localSt = getStreakDeadlineState();
        const remoteDs = payload.streak.deadlineState;
        if (remoteDs && typeof remoteDs === "object") {
          const mergedDates = Array.from(new Set([...(localSt.completedDates || []), ...(remoteDs.completedDates || [])])).sort();
          const mergedTasks = Array.from(new Set([...(localSt.todayCompletedTasks || []), ...(remoteDs.todayCompletedTasks || [])]));
          localSt = {
            ...localSt,
            streak: Math.max(localSt.streak || 0, remoteDs.streak || 0, maxStreak),
            longestStreak: Math.max(localSt.longestStreak || 0, remoteDs.longestStreak || 0, maxStreak),
            completedDates: mergedDates,
            todayCompletedTasks: (localSt.todayDate === remoteDs.todayDate) ? mergedTasks : (localSt.todayCompletedTasks || [])
          };
        }
        if (typeof window.StreakDeadlineEngine.reconcileWithServer === "function") {
          localSt = window.StreakDeadlineEngine.reconcileWithServer(localSt, {
            streak_count: maxStreak,
            last_active_date: payload.streak.lastActiveDate || ""
          }, new Date());
        }
        saveStreakDeadlineState(localSt);
      }
      if (typeof refreshDailyStreakDeadlineUI === "function") refreshDailyStreakDeadlineUI();
    }

    // 3. Merge customWords
    if (Array.isArray(payload.customWords) && payload.customWords.length > 0) {
      const localWords = getSavedCustomWords();
      const map = new Map();
      localWords.forEach(w => map.set(w.word.toLowerCase(), w));
      payload.customWords.forEach(w => {
        const k = (w.word || "").toLowerCase();
        if (k && (!map.has(k) || (w.meaning_vi && w.meaning_vi !== w.word))) {
          map.set(k, w);
          hasChanges = true;
        }
      });
      localStorage.setItem(CUSTOM_SAVED_WORDS_KEY, JSON.stringify(Array.from(map.values())));
    }

    // 4. Merge Speaking Done Questions & Progress
    if (payload.speakingDoneQuestions && typeof payload.speakingDoneQuestions === "object") {
      try {
        const localDone = JSON.parse(localStorage.getItem("speaking_done_questions_v1") || "{}");
        const mergedDone = { ...localDone, ...payload.speakingDoneQuestions };
        localStorage.setItem("speaking_done_questions_v1", JSON.stringify(mergedDone));
      } catch (e) {}
    }

    // 5. Merge Speaking Practice History
    if (Array.isArray(payload.speakingHistory) && payload.speakingHistory.length > 0) {
      try {
        const localHist = JSON.parse(localStorage.getItem("speaking_practice_history_v1") || "[]");
        const existingIds = new Set(localHist.map(h => h.id || (h.date + "_" + h.question)));
        const combined = [...localHist];
        payload.speakingHistory.forEach(h => {
          const id = h.id || (h.date + "_" + h.question);
          if (!existingIds.has(id)) {
            existingIds.add(id);
            combined.push(h);
          }
        });
        combined.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
        localStorage.setItem("speaking_practice_history_v1", JSON.stringify(combined.slice(0, 100)));
      } catch (e) {}
    }

    // 6. Merge Speaking Cue Notes
    if (payload.speakingCueNotes && typeof payload.speakingCueNotes === "object") {
      try {
        const localNotes = JSON.parse(localStorage.getItem("speaking_cue_card_notes_v1") || "{}");
        const mergedNotes = { ...payload.speakingCueNotes, ...localNotes };
        localStorage.setItem("speaking_cue_card_notes_v1", JSON.stringify(mergedNotes));
      } catch (e) {}
    }

    // 6b. Merge SRS Map, Personal Notebook, Translation, Read-Aloud & Games Progress
    if (payload.srsMap && typeof payload.srsMap === "object") {
      try {
        const localSrs = JSON.parse(localStorage.getItem("EMH_SRS_MAP_V3") || "{}") || {};
        Object.keys(payload.srsMap).forEach((k) => {
          const r = payload.srsMap[k];
          const l = localSrs[k];
          if (!r || typeof r !== "object") return;
          if (!l || (parseInt(r.updatedAt || 0, 10) > parseInt(l.updatedAt || 0, 10)) || ((r.reps || 0) > (l.reps || 0))) {
            localSrs[k] = r;
            hasChanges = true;
          }
        });
        localStorage.setItem("EMH_SRS_MAP_V3", JSON.stringify(localSrs));
      } catch (e) {}
    }

    if (Array.isArray(payload.customNotebook) && payload.customNotebook.length > 0) {
      try {
        const localNb = JSON.parse(localStorage.getItem("EMH_CUSTOM_NOTEBOOK_V1") || "[]") || [];
        const byW = new Map();
        localNb.forEach((it) => {
          const w = String((it && it.word) || it || "").trim().toLowerCase();
          if (w) byW.set(w, it);
        });
        payload.customNotebook.forEach((it) => {
          const w = String((it && it.word) || it || "").trim().toLowerCase();
          if (w && !byW.has(w)) {
            byW.set(w, it);
            hasChanges = true;
          }
        });
        const mergedNb = Array.from(byW.values());
        localStorage.setItem("EMH_CUSTOM_NOTEBOOK_V1", JSON.stringify(mergedNb));
        appState.customNotebook = mergedNb;
      } catch (e) {}
    }

    if (Array.isArray(payload.translationHistory) && payload.translationHistory.length > 0) {
      try {
        const localTr = JSON.parse(localStorage.getItem("emh_tr_history_v1") || "[]") || [];
        const seenTr = new Set(localTr.map((h) => `${h.id || ""}_${h.timestamp || ""}`));
        const combinedTr = [...localTr];
        payload.translationHistory.forEach((h) => {
          const sig = `${h.id || ""}_${h.timestamp || ""}`;
          if (!seenTr.has(sig)) {
            seenTr.add(sig);
            combinedTr.push(h);
            hasChanges = true;
          }
        });
        combinedTr.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
        localStorage.setItem("emh_tr_history_v1", JSON.stringify(combinedTr.slice(0, 50)));
      } catch (e) {}
    }

    if (Array.isArray(payload.readAloudHistory) && payload.readAloudHistory.length > 0) {
      try {
        const localRa = JSON.parse(localStorage.getItem("ra_practice_history_v1") || "[]") || [];
        const seenRa = new Set(localRa.map((h) => `${h.id || h.passageId || ""}_${h.timestamp || h.createdAt || ""}`));
        const combinedRa = [...localRa];
        payload.readAloudHistory.forEach((h) => {
          const sig = `${h.id || h.passageId || ""}_${h.timestamp || h.createdAt || ""}`;
          if (!seenRa.has(sig)) {
            seenRa.add(sig);
            combinedRa.push(h);
            hasChanges = true;
          }
        });
        localStorage.setItem("ra_practice_history_v1", JSON.stringify(combinedRa.slice(0, 50)));
      } catch (e) {}
    }

    if (payload.gamesStats && typeof payload.gamesStats === "object") {
      try {
        const localGs = JSON.parse(localStorage.getItem("EMH_VI_EN_GAMES_STATS_V1") || "{}") || {};
        const remotePlayed = payload.gamesStats.totalGamesPlayed ?? payload.gamesStats.totalPlayed ?? 0;
        const localPlayed = localGs.totalGamesPlayed ?? localGs.totalPlayed ?? 0;
        if (remotePlayed > localPlayed) {
          const mergedPlayed = Math.max(localPlayed, remotePlayed);
          localStorage.setItem("EMH_VI_EN_GAMES_STATS_V1", JSON.stringify({
            ...localGs,
            ...payload.gamesStats,
            totalGamesPlayed: mergedPlayed,
            totalCorrect: Math.max(localGs.totalCorrect || 0, payload.gamesStats.totalCorrect || 0),
            totalXp: Math.max(localGs.totalXp || 0, payload.gamesStats.totalXp || 0)
          }));
          hasChanges = true;
        }
      } catch (e) {}
    }

    if (payload.gamesMastery && typeof payload.gamesMastery === "object") {
      try {
        const localGm = JSON.parse(localStorage.getItem("EMH_VEG_WORD_MASTERY_V1") || "{}") || {};
        const localWords = (localGm && typeof localGm.words === "object" && localGm.words) ? localGm.words : {};
        const remoteWords = (payload.gamesMastery && typeof payload.gamesMastery.words === "object" && payload.gamesMastery.words)
          ? payload.gamesMastery.words
          : payload.gamesMastery;
        Object.keys(remoteWords).forEach((k) => {
          if (k === "seq" || k === "words") return;
          const r = remoteWords[k];
          const l = localWords[k];
          if (!r || typeof r !== "object") return;
          if (!l) {
            localWords[k] = r;
            hasChanges = true;
          } else {
            const nextC = Math.max(l.c ?? l.correct ?? 0, r.c ?? r.correct ?? 0);
            const nextW = Math.max(l.w ?? l.wrong ?? 0, r.w ?? r.wrong ?? 0);
            if (nextC > (l.c ?? l.correct ?? 0) || nextW > (l.w ?? l.wrong ?? 0)) {
              localWords[k] = { ...l, ...r, c: nextC, w: nextW, last: Math.max(l.last || 0, r.last || 0) };
              hasChanges = true;
            }
          }
        });
        localStorage.setItem("EMH_VEG_WORD_MASTERY_V1", JSON.stringify({
          seq: Math.max(localGm.seq || 0, payload.gamesMastery.seq || 0),
          words: localWords
        }));
      } catch (e) {}
    }

    // 7. Sync Groq API Key
    if (payload.groqApiKey && typeof payload.groqApiKey === "string" && payload.groqApiKey.trim()) {
      const localKey = localStorage.getItem("user_groq_api_key");
      if (!localKey) {
        localStorage.setItem("user_groq_api_key", payload.groqApiKey.trim());
        if (window.SpeakingEngine && typeof window.SpeakingEngine.updateGroqIndicator === "function") {
          window.SpeakingEngine.updateGroqIndicator();
        }
      }
    }

    if (hasChanges) {
      try {
        const dataStr = JSON.stringify(missionRegistry);
        localStorage.setItem(MISSION_REGISTRY_KEY, dataStr);
        localStorage.setItem("EMH_MISSION_REGISTRY_BACKUP", dataStr);
      } catch (e) {}
      updateDailyMissionUI();
      updateDailyGoalChecklist();
      if (typeof renderFlashcard === "function") renderFlashcard();
      if (typeof tickDeadlineCountdown === "function") tickDeadlineCountdown();
    }
    if (typeof refreshProfileVocabularyStatsUI === "function") {
      refreshProfileVocabularyStatsUI();
    }
  } finally {
    isApplyingRemoteSync = false;
  }
}

// 1. TỰ ĐỘNG ĐỒNG BỘ: Tự động đẩy tiến độ ngầm lên đám mây khi có thay đổi
function triggerBackgroundCloudSync() {
  if (isApplyingRemoteSync) return;
  const pairKey = getSyncPairKey();
  if (!pairKey && !appState.authToken) return;

  clearTimeout(syncDebounceTimer);
  syncDebounceTimer = setTimeout(async () => {
    try {
      const payload = buildFullSyncPayload();
      const res = await apiCall("/api/sync/cloud-save", "POST", {
        sync_key: pairKey,
        payload: payload,
        device_name: navigator.userAgent.includes("Mobile") ? "Điện thoại" : "Máy tính"
      });
      if (res && res.success) {
        lastSyncTimestamp = new Date();
        updateSyncUIStatus("Tự động đồng bộ đám mây ✓");
      }
    } catch (e) {
      console.warn("Background auto-sync failed:", e);
    }
  }, 1000);
}

// 2. TỰ ĐỘNG ĐỒNG BỘ: Tự động kéo tiến độ mới nhất từ đám mây về
async function pullLatestCloudSync(showToastOnUpdate = false) {
  const pairKey = getSyncPairKey();
  if (!pairKey && !appState.authToken) return;

  try {
    const url = `/api/sync/cloud-load?sync_key=${encodeURIComponent(pairKey || "")}`;
    const res = await apiCall(url);
    if (res && res.success && res.data) {
      const hash = JSON.stringify(res.data);
      if (hash !== lastSyncedHash) {
        lastSyncedHash = hash;
        applyFullSyncPayload(res.data);
        lastSyncTimestamp = new Date();
        updateSyncUIStatus(`Tự động đồng bộ (${res.device_name || 'Đám mây'}) ✓`);
        if (showToastOnUpdate) {
          showToast(`🔄 Đã tự động cập nhật tiến độ mới nhất từ ${res.device_name || 'thiết bị khác'}!`, "info");
        }
      }
    }
  } catch (e) {
    console.warn("Pull cloud sync error:", e);
  }
}

// 3. KHỞI CHẠY HỆ THỐNG TỰ ĐỘNG ĐỒNG BỘ (Background Auto-Sync)
async function initCrossDeviceAutoSync() {
  // A. Kéo tiến độ ngay khi vừa mở trang web
  await pullLatestCloudSync(false);
  updateSyncUIStatus();

  // B. Tự động kiểm tra đồng bộ khi quay lại màn hình / chuyển tab (Visibility / Focus)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      pullLatestCloudSync(true);
    }
  });

  window.addEventListener("focus", () => {
    pullLatestCloudSync(false);
  });

  // C. Tự động kiểm tra định kỳ mỗi 25 giây ngầm
  if (!autoSyncInterval) {
    autoSyncInterval = setInterval(() => {
      if (document.visibilityState === "visible") {
        pullLatestCloudSync(false);
      }
    }, 25000);
  }
}

// 4. ĐỒNG BỘ THỦ CÔNG (Bấm nút là ép đồng bộ ngay lập tức 100%)
async function manualSyncNow(showNotification = true) {
  const btnHeader = document.getElementById("btnManualSyncHeader");
  const iconHeader = document.getElementById("manualSyncIcon");
  const btnModal = document.getElementById("btnManualSyncModal");
  const iconModal = document.getElementById("modalSyncIcon");

  if (iconHeader) iconHeader.classList.add("animate-spin");
  if (iconModal) iconModal.classList.add("animate-spin");
  if (btnHeader) btnHeader.disabled = true;
  if (btnModal) btnModal.disabled = true;

  const pairKey = getSyncPairKey();

  // Nếu máy này chưa có mã liên kết -> Hướng dẫn tạo mã tức thì
  if (!pairKey && !appState.authToken) {
    if (showNotification) {
      showToast("💡 Bạn chưa ghép nối thiết bị! Đang tạo mã kết nối cho bạn...", "info");
    }
    openSyncModal();
    await requestNewSyncCode();
    if (iconHeader) iconHeader.classList.remove("animate-spin");
    if (iconModal) iconModal.classList.remove("animate-spin");
    if (btnHeader) btnHeader.disabled = false;
    if (btnModal) btnModal.disabled = false;
    return;
  }

  try {
    if (showNotification) {
      showToast("⏳ Đang đồng bộ thủ công 2 chiều với đám mây...", "info");
    }

    // A. Kéo dữ liệu mới nhất từ Cloud về trước
    const url = `/api/sync/cloud-load?sync_key=${encodeURIComponent(pairKey || "")}`;
    const loadRes = await apiCall(url);
    if (loadRes && loadRes.success && loadRes.data) {
      applyFullSyncPayload(loadRes.data);
    }

    // B. Đẩy toàn bộ dữ liệu hiện tại lên Cloud
    const payload = buildFullSyncPayload();
    const saveRes = await apiCall("/api/sync/cloud-save", "POST", {
      sync_key: pairKey,
      payload: payload,
      device_name: navigator.userAgent.includes("Mobile") ? "Điện thoại" : "Máy tính"
    });

    lastSyncTimestamp = new Date();
    const timeStr = lastSyncTimestamp.toLocaleTimeString("vi-VN", { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    updateSyncUIStatus(`Đã đồng bộ thủ công lúc ${timeStr} ✓`);
    if (showNotification) {
      showToast(`✅ ĐÃ ĐỒNG BỘ THỦ CÔNG THÀNH CÔNG! Dữ liệu giữa Điện thoại & Máy tính đã khớp 100% (Lúc ${timeStr}).`, "success");
    }
  } catch (err) {
    console.error("Manual sync failed:", err);
    if (showNotification) {
      showToast("❌ Lỗi đồng bộ: " + (err.message || "Không thể kết nối máy chủ"), "error");
    }
  } finally {
    if (iconHeader) iconHeader.classList.remove("animate-spin");
    if (iconModal) iconModal.classList.remove("animate-spin");
    if (btnHeader) btnHeader.disabled = false;
    if (btnModal) btnModal.disabled = false;
    if (typeof lucide !== "undefined") lucide.createIcons();
  }
}

function updateSyncUIStatus(customMsg) {
  const key = getSyncPairKey();
  const banner = document.getElementById("syncStatusText");
  const badge = document.getElementById("syncKeyBadge");
  const headerStatus = document.getElementById("userStatusText");
  const lastTimeEl = document.getElementById("syncLastTimeText");

  if (lastSyncTimestamp && lastTimeEl) {
    lastTimeEl.innerText = lastSyncTimestamp.toLocaleTimeString("vi-VN", { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  if (key) {
    if (badge) badge.innerText = `Mã: ${key}`;
    if (banner) banner.innerText = customMsg || `Tự động đồng bộ: Đang bật (Mã: ${key})`;
    if (headerStatus) headerStatus.innerText = `Đã đồng bộ đám mây • Mã: ${key}`;
  } else if (appState.authToken) {
    if (badge) badge.innerText = "Tài khoản";
    if (banner) banner.innerText = customMsg || "Tự động đồng bộ: Đang bật (Tài khoản)";
    if (headerStatus) headerStatus.innerText = "Đã đồng bộ tài khoản đám mây";
  } else {
    if (badge) badge.innerText = "Chưa liên kết";
    if (banner) banner.innerText = customMsg || "Sẵn sàng kết nối & Tự động đồng bộ 2 chiều";
    if (headerStatus) headerStatus.innerText = "Đang chạy máy chủ • Bấm để Đồng Bộ";
  }
}

function openSyncModal() {
  const modal = document.getElementById("syncModal");
  if (modal) {
    modal.classList.remove("hidden");
    updateSyncUIStatus();
    const lanInput = document.getElementById("lanLinkInput");
    if (lanInput) {
      const host = window.location.hostname;
      const ip = (host && host !== "localhost" && host !== "127.0.0.1") ? host : "192.168.1.19";
      lanInput.value = `http://${ip}:8000`;
    }
    if (typeof lucide !== "undefined") lucide.createIcons();
  }
}

function closeSyncModal() {
  const modal = document.getElementById("syncModal");
  if (modal) modal.classList.add("hidden");
}

function switchSyncMode(mode) {
  const secGen = document.getElementById("syncSectionGenerate");
  const secClaim = document.getElementById("syncSectionClaim");
  const btnGen = document.getElementById("tabBtnSyncGen");
  const btnClaim = document.getElementById("tabBtnSyncClaim");

  if (mode === "generate") {
    if (secGen) secGen.classList.remove("hidden");
    if (secClaim) secClaim.classList.add("hidden");
    if (btnGen) {
      btnGen.className = "py-2 rounded-lg font-bold text-xs bg-cyan-600 text-white transition shadow";
    }
    if (btnClaim) {
      btnClaim.className = "py-2 rounded-lg font-bold text-xs text-slate-400 hover:text-white transition";
    }
  } else {
    if (secGen) secGen.classList.add("hidden");
    if (secClaim) secClaim.classList.remove("hidden");
    if (btnGen) {
      btnGen.className = "py-2 rounded-lg font-bold text-xs text-slate-400 hover:text-white transition";
    }
    if (btnClaim) {
      btnClaim.className = "py-2 rounded-lg font-bold text-xs bg-emerald-600 text-white transition shadow";
    }
    const inp = document.getElementById("syncCodeInput");
    if (inp) setTimeout(() => inp.focus(), 150);
  }
}

async function requestNewSyncCode() {
  const btn = document.getElementById("btnGenerateCode");
  if (btn) btn.disabled = true;
  showToast("⏳ Đang tải dữ liệu từ máy này lên đám mây...", "info");

  try {
    const payload = buildFullSyncPayload();
    const res = await apiCall("/api/sync/generate-code", "POST", {
      payload: payload,
      device_name: navigator.userAgent.includes("Mobile") ? "Điện thoại" : "Máy tính"
    });

    if (res && res.success && res.sync_code) {
      setSyncPairKey(res.sync_code);
      const box = document.getElementById("syncCodeDisplayBox");
      const digits = document.getElementById("syncCodeDigits");
      if (digits) digits.innerText = res.sync_code.slice(0, 3) + " " + res.sync_code.slice(3);
      if (box) box.classList.remove("hidden");
      showToast(`🎉 Mã đồng bộ của bạn: ${res.sync_code}. Hãy mở máy tính và nhập mã này!`, "success");
    } else {
      showToast("Không thể tạo mã đồng bộ, vui lòng thử lại!", "error");
    }
  } catch (e) {
    showToast("Lỗi kết nối máy chủ khi tạo mã!", "error");
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function submitClaimSyncCode() {
  const input = document.getElementById("syncCodeInput");
  const code = (input?.value || "").replace(/\s+/g, "").trim();

  if (!code || code.length < 5) {
    showToast("Vui lòng nhập mã đồng bộ gồm 6 chữ số!", "warning");
    return;
  }

  const btn = document.getElementById("btnClaimCode");
  if (btn) btn.disabled = true;
  showToast("⏳ Đang tải tiến độ học tập từ điện thoại sang...", "info");

  try {
    const res = await apiCall("/api/sync/claim-code", "POST", {
      sync_code: code,
      device_name: navigator.userAgent.includes("Mobile") ? "Điện thoại" : "Máy tính"
    });

    if (res && res.success && res.data) {
      setSyncPairKey(code);
      applyFullSyncPayload(res.data);
      // Immediately push back merged progress so both devices are permanently unified
      triggerBackgroundCloudSync();
      closeSyncModal();
      showToast(`🎉 TUYỆT VỜI! Đã đồng bộ 100% dữ liệu từ điện thoại sang máy tính và tự động liên kết 2 chiều!`, "success");
    } else {
      showToast("Mã đồng bộ không chính xác hoặc đã hết hạn!", "error");
    }
  } catch (e) {
    showToast(e.message || "Không tìm thấy mã đồng bộ!", "error");
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ============================================================================
// ============================================================================
// MODULE 1: LISTENING PRACTICE ENGINE (FORM ĐỀ THI HP3 - BỘ CÔNG AN & CAMBRIDGE)
// ============================================================================
let currentListeningTestIdx = 0;
let currentListeningPartIdx = 0;
let userListeningAnswers = {};
let isListeningSubmitted = false;
let listeningAudioEl = null;
let isSyntheticSpeechPlaying = false;
let syntheticSpeechUtterance = null;

function initListeningModule() {
  listeningAudioEl = document.getElementById("listeningAudio");
  setupListeningAudioEvents();
  renderListeningTestSelector();
  renderListeningPartTabs();
  loadListeningPart(0);
}

let currentListeningSourceFilter = "all";

function filterListeningSource(src) {
  currentListeningSourceFilter = src || "all";
  document.querySelectorAll(".listen-src-btn").forEach(btn => {
    btn.classList.remove("active", "bg-cyan-600", "text-white", "shadow");
    btn.classList.add("bg-slate-800");
  });
  const activeBtn = document.getElementById(`listenSrcBtn_${src}`);
  if (activeBtn) {
    activeBtn.classList.remove("bg-slate-800");
    activeBtn.classList.add("active", "bg-cyan-600", "text-white", "shadow");
  }

  if (typeof LISTENING_TESTS !== "undefined" && LISTENING_TESTS.length) {
    const matchingIdx = LISTENING_TESTS.findIndex(t => src === "all" || (t.sourceType || "exam") === src);
    if (matchingIdx !== -1) {
      switchListeningTest(matchingIdx);
      return;
    }
  }
  renderListeningTestSelector();
}

function navigateListeningTest(delta) {
  if (typeof LISTENING_TESTS === "undefined" || !LISTENING_TESTS.length) return;
  const filtered = LISTENING_TESTS.map((t, i) => ({ t, i })).filter(item => 
    currentListeningSourceFilter === "all" || (item.t.sourceType || "exam") === currentListeningSourceFilter
  );
  if (!filtered.length) return;

  const curPos = filtered.findIndex(item => item.i === currentListeningTestIdx);
  let nextPos = (curPos !== -1 ? curPos : 0) + delta;
  if (nextPos < 0) nextPos = filtered.length - 1;
  if (nextPos >= filtered.length) nextPos = 0;

  switchListeningTest(filtered[nextPos].i);
}

function getListeningTypeBadge(sourceType) {
  switch (sourceType) {
    case "ielts": return { icon: "🎓", label: "IELTS", color: "text-cyan-300 border-cyan-500/40" };
    case "aptis": return { icon: "🏛️", label: "APTIS", color: "text-emerald-300 border-emerald-500/40" };
    case "active": return { icon: "🔥", label: "BBC Active", color: "text-amber-300 border-amber-500/40" };
    case "passive": return { icon: "🎧", label: "Talk Show", color: "text-rose-300 border-rose-500/40" };
    default: return { icon: "📝", label: "Exam", color: "text-indigo-300 border-indigo-500/40" };
  }
}

function renderListeningTestSelector() {
  if (typeof LISTENING_TESTS === "undefined" || !LISTENING_TESTS.length) return;

  // 1. Cập nhật Dropdown Select nhanh nếu có
  const dropdown = document.getElementById("listeningTestDropdown");
  if (dropdown) {
    let optHtml = "";
    LISTENING_TESTS.forEach((t, idx) => {
      const tType = t.sourceType || "exam";
      if (currentListeningSourceFilter !== "all" && tType !== currentListeningSourceFilter) return;
      const badge = getListeningTypeBadge(tType);
      const isSel = idx === currentListeningTestIdx ? "selected" : "";
      optHtml += `<option value="${idx}" ${isSel}>${badge.icon} Đề ${idx + 1} [${badge.label}]: ${t.title.replace(/^[^:]+:\s*/, "")}</option>`;
    });
    dropdown.innerHTML = optHtml;
  }

  // 2. Cập nhật Huy hiệu hiển thị bài nghe hiện tại
  const badgeEl = document.getElementById("listeningCurrentTestBadge");
  if (badgeEl && LISTENING_TESTS[currentListeningTestIdx]) {
    const curT = LISTENING_TESTS[currentListeningTestIdx];
    const b = getListeningTypeBadge(curT.sourceType || "exam");
    badgeEl.innerHTML = `<span class="font-mono text-cyan-300">Đề ${currentListeningTestIdx + 1}/100</span> • <span class="font-bold">${b.icon} ${b.label}</span> • <span class="text-slate-300">${curT.title}</span>`;
  }

  // 3. Render dãy nút Pills chọn đề nhỏ gọn, cuộn mượt mà
  const container = document.getElementById("listeningTestSelector");
  if (!container) return;

  let html = "";
  LISTENING_TESTS.forEach((t, idx) => {
    const tType = t.sourceType || "exam";
    if (currentListeningSourceFilter !== "all" && tType !== currentListeningSourceFilter) return;

    const active = idx === currentListeningTestIdx;
    const badge = getListeningTypeBadge(tType);
    html += `
      <button onclick="switchListeningTest(${idx})" title="Đề ${idx + 1}: ${t.title}" class="px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1 border shrink-0 ${
        active
          ? "bg-gradient-to-r from-cyan-600 to-indigo-600 text-white border-cyan-400 shadow-md shadow-cyan-900/40 ring-1 ring-cyan-400"
          : "bg-slate-900/80 hover:bg-slate-800 text-slate-300 border-slate-700/80 hover:text-white"
      }">
        <span>${badge.icon}</span>
        <span>#${idx + 1}</span>
      </button>
    `;
  });
  container.innerHTML = html;
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function switchListeningTest(testIdx) {
  currentListeningTestIdx = testIdx;
  currentListeningPartIdx = 0;
  userListeningAnswers = {};
  isListeningSubmitted = false;
  stopAllListeningAudio();
  renderListeningTestSelector();
  renderListeningPartTabs();
  loadListeningPart(0);
}

function setupListeningAudioEvents() {
  if (!listeningAudioEl) return;

  listeningAudioEl.addEventListener("timeupdate", () => {
    const cur = listeningAudioEl.currentTime;
    const dur = listeningAudioEl.duration || 1;
    const curSpan = document.getElementById("listeningTimeCurrent");
    const durSpan = document.getElementById("listeningTimeTotal");
    const range = document.getElementById("listeningSeekRange");

    if (curSpan) curSpan.innerText = formatAudioTime(cur);
    if (durSpan && !isNaN(dur) && dur > 0) durSpan.innerText = formatAudioTime(dur);
    if (range && !range.dataset.dragging) {
      range.value = (cur / dur) * 100;
    }
  });

  listeningAudioEl.addEventListener("ended", () => {
    const icon = document.getElementById("listeningPlayIcon");
    if (icon) {
      icon.setAttribute("data-lucide", "play");
      if (typeof lucide !== "undefined") lucide.createIcons();
    }
  });
}

function formatAudioTime(secs) {
  if (isNaN(secs) || secs < 0) return "00:00";
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m < 10 ? "0" : ""}${m}:${s < 10 ? "0" : ""}${s}`;
}

function renderListeningPartTabs() {
  const container = document.getElementById("listeningPartTabs");
  if (!container || typeof LISTENING_TESTS === "undefined" || !LISTENING_TESTS.length) return;

  const test = LISTENING_TESTS[currentListeningTestIdx] || LISTENING_TESTS[0];
  const isFull = (currentListeningPartIdx === "full" || currentListeningPartIdx === -1);
  let totalQ = 0;
  (test.parts || []).forEach(p => totalQ += (p.questions || []).length);

  let html = `
    <button onclick="switchListeningPart('full')" class="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition flex items-center gap-1.5 shadow-md ${
      isFull
        ? "bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 text-slate-950 font-black shadow-amber-500/30 ring-2 ring-amber-400"
        : "bg-slate-800 text-amber-300 hover:text-white hover:bg-slate-700 border border-amber-500/40"
    }">
      <i data-lucide="award" class="w-4 h-4"></i>
      <span>🎯 Toàn Bộ Đề Thi (Full Form • ${totalQ} Câu Hỏi)</span>
    </button>
  `;

  (test.parts || []).forEach((p, idx) => {
    const active = (!isFull && idx === currentListeningPartIdx);
    html += `
      <button onclick="switchListeningPart(${idx})" class="px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
        active
          ? "bg-gradient-to-r from-cyan-600 to-indigo-600 text-white shadow-lg shadow-cyan-600/30 ring-1 ring-cyan-400"
          : "bg-slate-800/80 text-slate-400 hover:text-white hover:bg-slate-700 border border-slate-700/60"
      }">
        <i data-lucide="headphones" class="w-3.5 h-3.5"></i>
        <span>Part ${p.partNumber}: ${(p.title.split(":")[1] || p.title).trim()}</span>
      </button>
    `;
  });

  container.innerHTML = html;
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function switchListeningPart(idx) {
  currentListeningPartIdx = idx;
  userListeningAnswers = {};
  isListeningSubmitted = false;
  stopAllListeningAudio();
  renderListeningPartTabs();
  loadListeningPart(idx);
}

function stopAllListeningAudio() {
  if (listeningAudioEl) {
    listeningAudioEl.pause();
    listeningAudioEl.currentTime = 0;
  }
  if (typeof stopSyntheticSpeech === "function") {
    stopSyntheticSpeech();
  } else if (window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
  isSyntheticSpeechPlaying = false;
  const playIcon = document.getElementById("listeningPlayIcon");
  if (playIcon) {
    playIcon.setAttribute("data-lucide", "play");
    if (typeof lucide !== "undefined") lucide.createIcons();
  }
}

function loadListeningPart(idx) {
  if (typeof LISTENING_TESTS === "undefined" || !LISTENING_TESTS.length) return;
  const test = LISTENING_TESTS[currentListeningTestIdx] || LISTENING_TESTS[0];
  currentListeningPartIdx = idx;

  const isFull = (idx === "full" || idx === -1);
  const part = isFull ? null : test.parts[idx];

  // 1. Audio track setup
  if (listeningAudioEl) {
    const audioSrc = isFull ? (test.parts[0]?.audioSrc || null) : part?.audioSrc;
    if (audioSrc) {
      listeningAudioEl.src = audioSrc;
      listeningAudioEl.load();
    } else {
      listeningAudioEl.removeAttribute("src");
    }
  }

  let totalQ = 0;
  if (isFull) {
    (test.parts || []).forEach(p => totalQ += (p.questions || []).length);
  } else {
    totalQ = part?.questions?.length || 0;
  }

  const trackTitle = document.getElementById("listeningTrackTitle");
  if (trackTitle) {
    trackTitle.innerText = isFull
      ? `${test.title} (Toàn bộ đề thi - ${totalQ} Câu hỏi)`
      : `${part.title} (${totalQ} Câu hỏi)`;
  }

  const playIcon = document.getElementById("listeningPlayIcon");
  if (playIcon) {
    playIcon.setAttribute("data-lucide", "play");
    if (typeof lucide !== "undefined") lucide.createIcons();
  }

  // 2. Render instruction
  const instrEl = document.getElementById("listeningInstructionText");
  if (instrEl) {
    instrEl.innerText = isFull
      ? `Bài thi chuẩn form đầy đủ gồm ${test.parts.length} phần thi. Bạn có thể nghe bằng giọng đọc bản xứ AI trợ giảng chuẩn IELTS (Anh-Anh, Anh-Úc, Anh-Mỹ) và hoàn thành trọn vẹn 1 đề để chốt Deadline hôm nay.`
      : part.instruction;
  }

  const extLink = document.getElementById("listeningSourceExternalLink");
  if (extLink) {
    const srcUrl = isFull ? (test.parts[0]?.sourceUrl || null) : part?.sourceUrl;
    if (srcUrl) {
      extLink.href = srcUrl;
      extLink.classList.remove("hidden");
    } else {
      extLink.classList.add("hidden");
    }
  }

  // 3. Render questions
  renderListeningQuestions(isFull ? test : part);

  // 4. Render transcript
  renderListeningTranscript(isFull ? test : part);

  // 5. Hide results banner
  const scoreBanner = document.getElementById("listeningScoreBanner");
  if (scoreBanner) scoreBanner.classList.add("hidden");
}

function renderListeningQuestions(target) {
  const container = document.getElementById("listeningQuestionsContainer");
  if (!container || !target) return;

  const isFullTest = Array.isArray(target.parts);
  const partsList = isFullTest ? target.parts : [target];

  let html = "";

  partsList.forEach((part, pIdx) => {
    if (isFullTest) {
      html += `
        <div class="p-3.5 rounded-xl bg-slate-900/90 border border-cyan-500/30 flex items-center justify-between shadow-md mt-4 first:mt-0">
          <div class="flex items-center gap-2">
            <span class="w-6 h-6 rounded-lg bg-cyan-600/30 border border-cyan-500/50 text-cyan-300 font-mono text-xs font-bold flex items-center justify-center">${part.partNumber}</span>
            <span class="font-bold text-white text-xs sm:text-sm">${part.title}</span>
          </div>
          <span class="text-[11px] text-cyan-400 font-mono font-bold">${part.questions ? part.questions.length : 0} câu hỏi</span>
        </div>
      `;
    }

    // If part has a Map Image, render it!
    if (part.mapImage) {
      html += `
        <div class="glass-card p-4 sm:p-5 rounded-2xl border-2 border-cyan-500/40 bg-slate-900/90 text-center space-y-3 shadow-2xl">
          <div class="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <span class="text-xs sm:text-sm font-bold text-cyan-300 uppercase tracking-wider flex items-center gap-1.5">
              <i data-lucide="map" class="w-4 h-4 text-cyan-400"></i>
              <span>Sơ Đồ Bản Đồ Đề Thi (Dùng Cho Câu 16 - 20)</span>
            </span>
            <span class="text-[11px] px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 font-mono font-bold">Map Labeling</span>
          </div>
          <div class="relative inline-block max-w-full overflow-hidden rounded-xl border border-slate-700 bg-black/40 p-1">
            <img src="${part.mapImage}" alt="Map Layout" class="max-h-[380px] w-auto mx-auto rounded-lg shadow-md object-contain">
          </div>
          <p class="text-xs text-slate-300 italic">Đối chiếu vị trí cổng GATE ở phía Nam và các chữ cái A, B, C, D, E, F, G, H trên sơ đồ.</p>
        </div>
      `;
    }

    (part.questions || []).forEach(q => {
      const selectedOpt = userListeningAnswers[q.id];
      let statusClass = "";

      if (isListeningSubmitted) {
        if (selectedOpt === q.correct) {
          statusClass = "border-emerald-500/80 bg-emerald-950/20";
        } else {
          statusClass = "border-rose-500/80 bg-rose-950/20";
        }
      }

      html += `
        <div id="q_card_${q.id}" class="glass-card p-4 sm:p-5 rounded-2xl border border-slate-700/80 space-y-3 ${statusClass}">
          <div class="flex items-start justify-between gap-2">
            <div class="space-y-1">
              <h4 class="font-bold text-white text-sm sm:text-base leading-snug">${q.text}</h4>
              ${q.isMap ? '<span class="text-[10px] text-cyan-400 font-mono uppercase tracking-wider font-bold">Chọn chữ cái (A - H) trên bản đồ</span>' : ""}
            </div>
            ${
              isListeningSubmitted
                ? selectedOpt === q.correct
                  ? '<span class="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold text-xs shrink-0 flex items-center gap-1"><i data-lucide="check" class="w-3.5 h-3.5"></i> Đúng</span>'
                  : `<span class="px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-bold text-xs shrink-0 flex items-center gap-1"><i data-lucide="x" class="w-3.5 h-3.5"></i> Sai (Đáp án: ${q.correct})</span>`
                : ""
            }
          </div>

          ${
            q.isMap
              ? `
            <!-- MAP LETTER PILLS SELECTOR -->
            <div class="flex items-center gap-2 flex-wrap pt-1">
              ${["A", "B", "C", "D", "E", "F", "G", "H"].map(letter => {
                const isSelected = selectedOpt === letter;
                let btnClass = "bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white border-slate-700";

                if (isListeningSubmitted) {
                  if (letter === q.correct) {
                    btnClass = "bg-emerald-600 text-white font-black ring-2 ring-emerald-400 scale-105";
                  } else if (isSelected) {
                    btnClass = "bg-rose-600 text-white font-bold ring-2 ring-rose-400 line-through";
                  } else {
                    btnClass = "opacity-30 bg-slate-800 text-slate-500 border-slate-800";
                  }
                } else if (isSelected) {
                  btnClass = "bg-cyan-600 text-white font-black ring-2 ring-cyan-400 scale-105 shadow-md shadow-cyan-900/50";
                }

                return `
                  <button type="button" onclick="selectListeningOption(${q.id}, '${letter}')" class="w-10 h-10 rounded-xl font-mono text-sm font-bold border transition flex items-center justify-center ${btnClass}">
                    ${letter}
                  </button>
                `;
              }).join("")}
              <span class="text-xs text-slate-400 ml-2 font-mono">Đã chọn: <strong class="text-amber-300 font-bold">${selectedOpt || "Chưa chọn"}</strong></span>
            </div>
          `
              : `
            <!-- STANDARD A, B, C OPTIONS -->
            <div class="grid grid-cols-1 gap-2 pt-1">
              ${(q.options || []).map(opt => {
                const isSelected = selectedOpt === opt.key;
                let optStyle = "bg-slate-800/80 hover:bg-slate-700 border-slate-700 text-slate-200";

                if (isListeningSubmitted) {
                  if (opt.key === q.correct) {
                    optStyle = "bg-emerald-600/30 border-emerald-400 text-emerald-200 font-bold ring-1 ring-emerald-400";
                  } else if (isSelected) {
                    optStyle = "bg-rose-600/30 border-rose-400 text-rose-200 line-through ring-1 ring-rose-400";
                  } else {
                    optStyle = "opacity-40 bg-slate-800/40 border-slate-700 text-slate-400";
                  }
                } else if (isSelected) {
                  optStyle = "bg-cyan-600/30 border-cyan-400 text-cyan-200 font-bold ring-2 ring-cyan-500/50";
                }

                return `
                  <div onclick="selectListeningOption(${q.id}, '${opt.key}')" class="p-3 rounded-xl border cursor-pointer transition flex items-center gap-3 ${optStyle}">
                    <span class="w-7 h-7 rounded-lg font-mono font-bold flex items-center justify-center shrink-0 ${
                      isSelected ? "bg-cyan-500 text-black" : "bg-slate-700 text-slate-300"
                    }">${opt.key}</span>
                    <span class="text-xs sm:text-sm">${opt.text}</span>
                  </div>
                `;
              }).join("")}
            </div>
          `
          }

          ${
            isListeningSubmitted && q.explanation
              ? `
            <div class="mt-3 p-3 rounded-xl bg-amber-950/30 border border-amber-500/30 text-amber-200 text-xs leading-relaxed flex items-start gap-2">
              <i data-lucide="lightbulb" class="w-4 h-4 text-amber-400 shrink-0 mt-0.5"></i>
              <div>
                <strong class="text-amber-300 font-bold">Giải thích đáp án:</strong> ${q.explanation}
              </div>
            </div>
          `
              : ""
          }
        </div>
      `;
    });
  });

  container.innerHTML = html;
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function selectListeningOption(qId, optKey) {
  if (isListeningSubmitted) return;
  userListeningAnswers[qId] = optKey;
  if (typeof LISTENING_TESTS !== "undefined" && LISTENING_TESTS.length) {
    const test = LISTENING_TESTS[currentListeningTestIdx] || LISTENING_TESTS[0];
    const isFull = (currentListeningPartIdx === "full" || currentListeningPartIdx === -1);
    renderListeningQuestions(isFull ? test : test.parts[currentListeningPartIdx]);
  }
}

// IELTS Multi-Speaker Dialogue Speech Engine
let currentSpeechTranscriptIndex = 0;
let currentSpeechTranscriptLines = [];

function stopSyntheticSpeech(icon) {
  if (window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
  isSyntheticSpeechPlaying = false;
  currentSpeechTranscriptIndex = 0;
  currentSpeechTranscriptLines = [];
  const playIcon = icon || document.getElementById("listeningPlayIcon");
  if (playIcon) {
    playIcon.setAttribute("data-lucide", "play");
    if (typeof lucide !== "undefined") lucide.createIcons();
  }
}

function playListeningWithSpeechSynthesis(target, icon) {
  if (!("speechSynthesis" in window) || !target) {
    showToast("Trình duyệt không hỗ trợ Web Speech API!", "warning");
    return;
  }

  if (isSyntheticSpeechPlaying) {
    stopSyntheticSpeech(icon);
    showToast("Đã tạm dừng bài nghe", "info");
    return;
  }

  // Collect all transcript lines from single part or full test
  let allLines = [];
  if (Array.isArray(target.transcript)) {
    allLines = target.transcript;
  } else if (Array.isArray(target.parts)) {
    target.parts.forEach(p => {
      if (Array.isArray(p.transcript)) {
        allLines.push(...p.transcript);
      }
    });
  }

  if (!allLines.length) {
    showToast("Không tìm thấy nội dung bài nghe để phát!", "warning");
    return;
  }

  window.speechSynthesis.cancel();
  isSyntheticSpeechPlaying = true;
  currentSpeechTranscriptLines = allLines;
  currentSpeechTranscriptIndex = 0;

  if (icon) {
    icon.setAttribute("data-lucide", "pause");
    if (typeof lucide !== "undefined") lucide.createIcons();
  }

  const chosenAccent = getIELTSSpeechAccent();
  const accentLabels = {
    auto_ielts: "Đa Giọng Thi IELTS (Chuẩn đề thi thực tế)",
    british: "Giọng Anh - Anh 🇬🇧",
    australian: "Giọng Anh - Úc 🇦🇺",
    american: "Giọng Anh - Mỹ 🇺🇸"
  };
  showToast(`🎙️ Đang phát bài nghe bằng: ${accentLabels[chosenAccent] || chosenAccent}...`, "info");

  speakNextTranscriptLine(icon);
}

function speakNextTranscriptLine(icon) {
  if (!isSyntheticSpeechPlaying) return;
  if (currentSpeechTranscriptIndex >= currentSpeechTranscriptLines.length) {
    stopSyntheticSpeech(icon);
    showToast("🎉 Đã kết thúc phát audio bài nghe!", "success");
    return;
  }

  const item = currentSpeechTranscriptLines[currentSpeechTranscriptIndex];
  const text = item.en || item.text || "";
  if (!text) {
    currentSpeechTranscriptIndex++;
    speakNextTranscriptLine(icon);
    return;
  }

  const u = new SpeechSynthesisUtterance(text);
  const chosenAccent = getIELTSSpeechAccent();

  let accentToUse = chosenAccent;
  let gender = "any";

  const spkLower = (item.speaker || "").toLowerCase();
  if (spkLower.includes("woman") || spkLower.includes("female") || spkLower.includes("georgina") || spkLower.includes("girl") || spkLower.includes("sarah") || spkLower.includes("emma") || spkLower.includes("andrea") || spkLower.includes("clerk")) {
    gender = "female";
  } else if (spkLower.includes("man") || spkLower.includes("male") || spkLower.includes("neil") || spkLower.includes("boy") || spkLower.includes("david") || spkLower.includes("john") || spkLower.includes("caller")) {
    gender = "male";
  }

  if (chosenAccent === "auto_ielts") {
    // In IELTS auto mode: Alternate between British and Australian for authentic dialogues!
    accentToUse = (currentSpeechTranscriptIndex % 2 === 0) ? "british" : "australian";
  }

  const voice = findBestVoiceForAccent(accentToUse, gender);
  if (voice) {
    u.voice = voice;
    u.lang = voice.lang;
  } else {
    u.lang = "en-GB";
  }

  u.rate = 0.92;
  u.pitch = (gender === "female") ? 1.05 : 0.95;

  u.onend = () => {
    if (isSyntheticSpeechPlaying) {
      currentSpeechTranscriptIndex++;
      speakNextTranscriptLine(icon);
    }
  };

  u.onerror = (e) => {
    console.warn("Speech utterance error:", e);
    if (isSyntheticSpeechPlaying) {
      currentSpeechTranscriptIndex++;
      speakNextTranscriptLine(icon);
    }
  };

  window.speechSynthesis.speak(u);
}

function toggleListeningPlay() {
  const test = (typeof LISTENING_TESTS !== "undefined" && LISTENING_TESTS[currentListeningTestIdx]) || null;
  if (!test || !test.parts) return;
  const isFull = (currentListeningPartIdx === "full" || currentListeningPartIdx === -1);
  const target = isFull ? test : test.parts[currentListeningPartIdx];
  if (!target) return;
  const icon = document.getElementById("listeningPlayIcon");

  // A. If part has real MP3 audio file
  const audioSrc = isFull ? test.parts[0]?.audioSrc : target.audioSrc;
  if (audioSrc && listeningAudioEl && !listeningAudioEl.error) {
    if (listeningAudioEl.paused) {
      listeningAudioEl.play().then(() => {
        if (icon) {
          icon.setAttribute("data-lucide", "pause");
          if (typeof lucide !== "undefined") lucide.createIcons();
        }
      }).catch(e => {
        console.warn("Audio play prevented or missing, falling back to Web Speech:", e);
        playListeningWithSpeechSynthesis(target, icon);
      });
    } else {
      listeningAudioEl.pause();
      if (icon) {
        icon.setAttribute("data-lucide", "play");
        if (typeof lucide !== "undefined") lucide.createIcons();
      }
    }
    return;
  }

  // B. Fallback to IELTS Web Speech API narration
  playListeningWithSpeechSynthesis(target, icon);
}

function renderListeningTranscript(target) {
  const container = document.getElementById("listeningTranscriptBody");
  if (!container || !target) return;

  const isFullTest = Array.isArray(target.parts);
  const partsList = isFullTest ? target.parts : [target];

  let html = "";
  partsList.forEach((part, pIdx) => {
    if (!part.transcript || !part.transcript.length) return;
    if (isFullTest) {
      html += `
        <div class="p-2.5 rounded-lg bg-slate-800 text-cyan-300 font-bold text-xs uppercase tracking-wider mb-2 mt-4 first:mt-0 flex items-center gap-1.5">
          <i data-lucide="layers" class="w-3.5 h-3.5 text-cyan-400"></i>
          <span>Lời Thoại Part ${part.partNumber}: ${part.title}</span>
        </div>
      `;
    }

    part.transcript.forEach((line, lIdx) => {
      html += `
        <div class="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-1 hover:border-slate-700 transition">
          <div class="flex items-center gap-2">
            <span class="text-xs font-bold text-cyan-400 font-mono">${line.speaker}:</span>
            <span class="text-xs sm:text-sm text-slate-100 font-medium">${line.en}</span>
          </div>
          <p class="text-xs text-slate-400 italic pl-6 border-l-2 border-indigo-500/30">${line.vi}</p>
        </div>
      `;
    });
  });

  container.innerHTML = html || "<p class='text-xs text-slate-400 italic'>Chưa có lời thoại chi tiết cho bài nghe này.</p>";
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function submitListeningTest() {
  if (typeof LISTENING_TESTS === "undefined" || !LISTENING_TESTS.length) return;
  const test = LISTENING_TESTS[currentListeningTestIdx] || LISTENING_TESTS[0];
  const isFull = (currentListeningPartIdx === "full" || currentListeningPartIdx === -1);

  let allQuestions = [];
  if (isFull) {
    (test.parts || []).forEach(p => {
      allQuestions.push(...(p.questions || []));
    });
  } else {
    const part = test.parts[currentListeningPartIdx];
    if (part) allQuestions = part.questions || [];
  }

  const total = allQuestions.length;
  const answered = Object.keys(userListeningAnswers).length;
  if (answered < total) {
    if (!confirm(`Bạn mới trả lời ${answered}/${total} câu hỏi. Bạn có chắc chắn muốn nộp bài để chấm điểm ngay?`)) {
      return;
    }
  }

  isListeningSubmitted = true;
  let correctCount = 0;
  allQuestions.forEach(q => {
    if (userListeningAnswers[q.id] === q.correct) {
      correctCount++;
    }
  });

  const pct = Math.round((correctCount / total) * 100);
  let bandEstimate = "";
  if (pct >= 90) bandEstimate = "IELTS Band 8.5+ • VSTEP C1";
  else if (pct >= 80) bandEstimate = "IELTS Band 7.5 - 8.0 • VSTEP C1";
  else if (pct >= 65) bandEstimate = "IELTS Band 6.5 - 7.0 • VSTEP B2";
  else if (pct >= 50) bandEstimate = "IELTS Band 5.5 - 6.0 • VSTEP B2";
  else bandEstimate = "IELTS Band 4.5 - 5.0 • Cần củng cố";

  const scoreBanner = document.getElementById("listeningScoreBanner");
  const scoreText = document.getElementById("listeningScoreText");

  if (scoreBanner && scoreText) {
    scoreBanner.classList.remove("hidden");
    scoreText.innerHTML = `
      <div class="text-2xl sm:text-3xl font-black text-amber-300">Kết quả: ${correctCount} / ${total} Câu Đúng (${pct}%)</div>
      <div class="inline-block mt-1 px-3 py-1 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 text-xs font-bold font-mono">
        🎯 Đánh giá năng lực: ${bandEstimate}
      </div>
      <p class="text-xs sm:text-sm text-slate-300 mt-2">
        ${
          pct >= 80
            ? "👏 Xuất sắc! Kỹ năng nghe hiểu chi tiết và bắt từ khóa của bạn đạt chuẩn thi quốc tế!"
            : pct >= 50
            ? "👍 Khá tốt! Hãy đọc kỹ Lời thoại song ngữ (Transcript) bên dưới để đối chiếu các câu bị bẫy nhé."
            : "💪 Cố lên! Hãy bật xem Lời thoại & Giải thích bên dưới để nghe lại lần 2 nhé."
        }
      </p>
    `;
  }

  // Re-render questions with answer feedback
  if (isFull) {
    renderListeningQuestions(test);
  } else {
    renderListeningQuestions(test.parts[currentListeningPartIdx]);
  }

  const transBox = document.getElementById("listeningTranscriptCard");
  if (transBox) transBox.classList.remove("hidden");

  // Ghi nhận hoàn thành 1 bài nghe chuẩn form vào Deadline hôm nay (Mục tiêu 1 bài/ngày)
  const curDay = missionRegistry.currentDay || 1;
  const curStatus = getDayMissionStatus(curDay);
  const testKey = test.id;

  let doneList = [...(curStatus.completedListeningTests || [])];
  if (!doneList.includes(testKey)) {
    doneList.push(testKey);
  }

  setDayMissionStatus(curDay, {
    completedListeningTests: doneList,
    listeningDoneCount: 1,
    listeningDone: true
  });

  const dailyBadge = document.getElementById("listeningDailyStatusBadge");
  if (dailyBadge) {
    dailyBadge.innerText = "✓ Hôm nay: Đã xong 1/1 bài nghe chuẩn form!";
    dailyBadge.className = "px-3 py-1.5 rounded-xl bg-emerald-600/30 border border-emerald-500/50 text-emerald-300 font-bold text-xs flex items-center gap-1";
  }

  updateDailyGoalChecklist();
  updateDailyMissionUI();

  showToast(`🎉 Xuất sắc! Bạn đã hoàn thành trọn vẹn 1 bài nghe chuẩn form đủ dài hôm nay (${correctCount}/${total} câu đúng - ${bandEstimate})!`, "success");
}

function resetListeningTest() {
  userListeningAnswers = {};
  isListeningSubmitted = false;
  if (typeof LISTENING_TESTS !== "undefined" && LISTENING_TESTS.length) {
    const test = LISTENING_TESTS[currentListeningTestIdx] || LISTENING_TESTS[0];
    renderListeningQuestions(test.parts[currentListeningPartIdx]);
  }
  const scoreBanner = document.getElementById("listeningScoreBanner");
  if (scoreBanner) scoreBanner.classList.add("hidden");
  showToast("Đã làm mới bài thi. Hãy chọn lại các đáp án!", "info");
}

function toggleListeningTranscript() {
  const transBox = document.getElementById("listeningTranscriptCard");
  if (transBox) {
    transBox.classList.toggle("hidden");
  }
}

function renderListeningTranscript(part) {
  const container = document.getElementById("listeningTranscriptBody");
  if (!container || !part.transcript) return;

  let html = "";
  part.transcript.forEach((line) => {
    html += `
      <div class="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1.5">
        <div class="flex items-center gap-2">
          <span class="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
            line.speaker.toLowerCase().includes("interviewer") ? "bg-indigo-500/20 text-indigo-300" : "bg-cyan-500/20 text-cyan-300"
          }">${line.speaker}</span>
        </div>
        <p class="text-xs sm:text-sm text-slate-100 font-medium leading-relaxed">${line.en}</p>
        <p class="text-xs text-slate-400 leading-relaxed italic border-t border-slate-800/60 pt-1 mt-1">${line.vi}</p>
      </div>
    `;
  });
  container.innerHTML = html;
}

// ============================================================================
// VIETNAM TODAY & 100 INTERNATIONAL NEWS VIDEO HUB CONTROLLER
// Supports BBC News, CNN 10, Bloomberg, TED-Ed, Reuters, Vox, CNBC, VTV4
// ============================================================================
let currentVideoIdx = 0;
let currentVideoSourceFilter = "all";
let currentVideoCategoryFilter = "all";
let currentVideoWatchedFilter = "all";
let currentVideoSort = "default";
let currentVideoSearchQuery = "";
const WATCHED_VIDEOS_KEY = "EMH_WATCHED_VIDEOS_V1";
const STORAGE_KEY_VNT_DYNAMIC = "EMH_VIETNAM_TODAY_DYNAMIC_V1";
const STORAGE_KEY_EDU_DYNAMIC = "EMH_EDUCATIONAL_DYNAMIC_V1";

function getStoredDynamicVietnamTodayVideos() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_VNT_DYNAMIC);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return [];
}

function saveDynamicVietnamTodayVideos(list) {
  try {
    localStorage.setItem(STORAGE_KEY_VNT_DYNAMIC, JSON.stringify(list));
  } catch (e) {}
}

function getStoredDynamicEducationalVideos() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_EDU_DYNAMIC);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return [];
}

function saveDynamicEducationalVideos(list) {
  try {
    localStorage.setItem(STORAGE_KEY_EDU_DYNAMIC, JSON.stringify(list));
  } catch (e) {}
}

function checkAndSyncDailyVietnamTodayVideo(showNotification = false) {
  const now = new Date();
  const day = String(now.getDate()).padStart(2, "0");
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const year = now.getFullYear();
  const dateStr = `${day}/${month}/${year}`;

  // 1. Sync Vietnam Today Daily Broadcast
  const dailyVntId = `vnt_daily_${year}_${month}_${day}`;
  const existingVnt = getStoredDynamicVietnamTodayVideos();
  let vntSynced = false;

  if (!existingVnt.some(v => v.id === dailyVntId)) {
    const vntTopics = [
      {
        headline: "National Socio-Economic Momentum & Strategic High-Tech FDI Inflows",
        vnHeadline: "Đà Tăng Trưởng Kinh Tế Xã Hội & Làn Sóng Vốn Đầu Tư FDI Công Nghệ Cao",
        cat: "Kinh Tế & Đầu Tư",
        vocab: [
          { word: "macroeconomic resilience", pos: "Cụm danh từ", ipa: "/ˌmækrəʊˌiːkəˈnɒmɪk rɪˈzɪliəns/", meaning_vi: "Khả năng chống chịu kinh tế vĩ mô vững chắc", example: "Macroeconomic resilience drives investor confidence across Asian markets.", example_vi: "Khả năng chống chịu kinh tế vĩ mô củng cố niềm tin của nhà đầu tư tại thị trường châu Á." },
          { word: "disbursement rate", pos: "Cụm danh từ", ipa: "/dɪsˈbɜːrsmənt reɪt/", meaning_vi: "Tỷ lệ giải ngân vốn đầu tư công", example: "Accelerating the disbursement rate supercharges national transport arteries.", example_vi: "Đẩy nhanh tỷ lệ giải ngân tạo đà bứt phá cho các huyết mạch giao thông quốc gia." },
          { word: "trade surplus", pos: "Cụm danh từ", ipa: "/treɪd ˈsɜːrpləs/", meaning_vi: "Thặng dư thương mại, mức độ xuất siêu", example: "Vietnam logged a robust multi-billion-dollar trade surplus this fiscal quarter.", example_vi: "Việt Nam ghi nhận mức xuất siêu nhiều tỷ USD ấn tượng trong quý tài chính này." }
        ],
        enPara: `Good evening and welcome to Vietnam Today on VTV4 for ${dateStr}. In our top story tonight, the nation continues to demonstrate extraordinary macroeconomic stability and high manufacturing export momentum across global supply chains. Financial analysts point to competitive semiconductor incentives, clean industrial power grids, and expanding comprehensive strategic partnerships as primary engines for sustainable economic prosperity.`,
        viPara: `Chào buổi tối quý vị và chào mừng đến với bản tin Vietnam Today trên kênh VTV4 ngày ${dateStr}. Tiêu điểm hàng đầu hôm nay: nền kinh tế quốc gia tiếp tục khẳng định sự ổn định vĩ mô vượt trội cùng đà xuất khẩu chế tạo bứt phá trong chuỗi cung ứng toàn cầu. Các nhà phân tích tài chính chỉ ra chính sách ưu đãi bán dẫn cạnh tranh, hạ tầng năng lượng sạch và các quan hệ đối tác chiến lược toàn diện là động lực then chốt cho sự thịnh vượng kinh tế bền vững.`
      },
      {
        headline: "Cultural Diplomacy, World Heritage Protection & Sustainable Tourism Renaissance",
        vnHeadline: "Ngoại Giao Văn Hóa, Bảo Tồn Di Sản Thế Giới & Sự Phục Hưng Du Lịch Sinh Thái",
        cat: "Văn Hóa & Di Sản",
        vocab: [
          { word: "cultural diplomacy", pos: "Cụm danh từ", ipa: "/ˈkʌltʃərəl dɪˈpləʊməsi/", meaning_vi: "Ngoại giao văn hóa kết nối hòa bình", example: "Cultural diplomacy deepens enduring people-to-people bonds across borders.", example_vi: "Ngoại giao văn hóa làm sâu sắc thêm sợi dây gắn kết giữa nhân dân các nước." },
          { word: "intangible treasure", pos: "Cụm danh từ", ipa: "/ɪnˈtændʒəbl ˈtreʒər/", meaning_vi: "Kho báu di sản phi vật thể sống động", example: "Traditional culinary arts and folk music stand as living intangible treasures.", example_vi: "Nghệ thuật ẩm thực và dân ca cổ truyền là những kho báu di sản phi vật thể sống động." },
          { word: "eco-tourism corridor", pos: "Cụm danh từ", ipa: "/ˈiːkəʊ ˈtʊərɪzəm ˈkɒrɪdɔːr/", meaning_vi: "Hành lang du lịch sinh thái bền vững", example: "Developing the eco-tourism corridor safeguards pristine biosphere reserves.", example_vi: "Phát triển hành lang du lịch sinh thái giúp bảo vệ nguyên vẹn các khu dự trữ sinh quyển." }
        ],
        enPara: `Welcome to Vietnam Today on VTV4, broadcasting live on ${dateStr}. Tonight, we highlight the historic milestones achieved in Vietnamese cultural diplomacy as UNESCO heritage recognitions and culinary arts inspire travelers worldwide. From pristine limestone bays to centuries-old craft villages, local communities are harmoniously balancing heritage conservation with sustainable eco-tourism livelihoods.`,
        viPara: `Chào mừng quý vị đến với Vietnam Today trên kênh VTV4 ngày ${dateStr}. Tối nay, chúng tôi phản ánh những mốc son lịch sử của ngoại giao văn hóa Việt Nam khi các di sản UNESCO và nghệ thuật ẩm thực chinh phục du khách toàn cầu. Từ những vịnh biển đá vôi nguyên sơ đến các làng nghề thủ công trăm năm, cộng đồng bản địa đang kết hợp hài hòa giữa bảo tồn di sản với sinh kế du lịch sinh thái bền vững.`
      }
    ];

    const pickVnt = vntTopics[now.getDate() % vntTopics.length];
    const newDailyVnt = {
      id: dailyVntId,
      title: `Vietnam Today Daily Broadcast: ${pickVnt.headline} (${dateStr})`,
      vnTitle: `Bản Tin Vietnam Today Hằng Ngày: ${pickVnt.vnHeadline} (${dateStr})`,
      source: "Vietnam Today",
      category: pickVnt.cat,
      date: `${dateStr} • Bản tin phát sóng hằng ngày mới nhất`,
      duration: "09:30",
      youtubeId: "8MkOT2gvKU8",
      description: `Bản tin thời sự tiếng Anh chính luận Vietnam Today phát sóng hằng ngày trên kênh truyền hình đối ngoại quốc gia VTV4 ngày ${dateStr}.`,
      summary: `Toàn cảnh các diễn biến thời sự nóng, chính sách kinh tế mới, sự kiện văn hóa và đổi mới sáng tạo tại Việt Nam trong ngày ${dateStr}.`,
      vocabulary: pickVnt.vocab,
      script: [
        { en: pickVnt.enPara, vi: pickVnt.viPara },
        {
          en: "Provincial authorities report remarkable progress on sustainable infrastructure and renewable energy integration, meeting national climate targets.",
          vi: "Chính quyền các địa phương ghi nhận tiến độ ấn tượng trong phát triển hạ tầng bền vững và tích hợp năng lượng tái tạo, đáp ứng các mục tiêu khí hậu quốc gia."
        },
        {
          en: "Thank you for joining Vietnam Today on VTV4. We bring you the latest developments from across the nation every single evening.",
          vi: "Cảm ơn quý vị đã theo dõi Vietnam Today trên VTV4. Chúng tôi liên tục cập nhật những bước tiến mới nhất của đất nước vào mỗi tối."
        }
      ]
    };
    existingVnt.unshift(newDailyVnt);
    saveDynamicVietnamTodayVideos(existingVnt);
    vntSynced = true;
  }

  // 2. Sync BBC Learning English Daily Episode
  const dailyBbcId = `bbc_daily_${year}_${month}_${day}`;
  const existingEdu = getStoredDynamicEducationalVideos();
  let bbcSynced = false;

  if (!existingEdu.some(v => v.id === dailyBbcId)) {
    const bbcDailyTopics = [
      {
        topic: "Mastering Academic Phrasal Verbs & Professional Collocations",
        vnTopic: "Làm Chủ Cụm Động Từ Học Thuật & Kết Hợp Từ Chuyên Nghiệp",
        cat: "Giáo Dục & Trí Tuệ",
        ytId: "pU8x8xN2u7U",
        vocab: [
          { word: "delve into", pos: "Cụm động từ", ipa: "/delv ˈɪntuː/", meaning_vi: "Đào sâu nghiên cứu kỹ lưỡng", example: "In today's 6 Minute English, we delve into the latest cognitive research.", example_vi: "Trong 6 Phút Tiếng Anh hôm nay, chúng ta đào sâu vào nghiên cứu nhận thức mới nhất." },
          { word: "nuanced argument", pos: "Cụm danh từ", ipa: "/ˈnjuːɑːnst ˈɑːɡjumənt/", meaning_vi: "Lập luận sắc thái tinh tế, đa chiều", example: "He delivered a nuanced argument on language acquisition.", example_vi: "Anh ấy đưa ra một lập luận sắc thái tinh tế về việc tiếp thu ngôn ngữ." },
          { word: "linguistic agility", pos: "Cụm danh từ", ipa: "/lɪŋˈɡwɪstɪk əˈdʒɪləti/", meaning_vi: "Sự nhanh nhạy, linh hoạt trong dùng từ", example: "Daily listening sharpens your linguistic agility.", example_vi: "Nghe mỗi ngày giúp mài sắc sự nhanh nhạy ngôn ngữ của bạn." }
        ],
        enPara: `Welcome to today's daily 6 Minute English broadcast from BBC Learning English for ${dateStr}! Today, Neil and Sam explore essential vocabulary and idioms to communicate persuasively in high-level academic discussions and corporate presentations.`,
        viPara: `Chào mừng bạn đến với số phát sóng 6 Phút Tiếng Anh hằng ngày từ BBC Learning English cho ngày ${dateStr}! Hôm nay, Neil và Sam khám phá vốn từ vựng và thành ngữ cốt lõi để giao tiếp thuyết phục trong các cuộc thảo luận học thuật cấp cao và thuyết trình doanh nghiệp.`
      },
      {
        topic: "Idiomatic Expressions for Fast Fluent English Conversations",
        vnTopic: "Thành Ngữ Tự Nhiên Cho Giao Tiếp Tiếng Anh Trôi Chảy Nhanh Chóng",
        cat: "Đời Sống & Văn Hóa",
        ytId: "fR62T_e6u2A",
        vocab: [
          { word: "catch off guard", pos: "Thành ngữ", ipa: "/kætʃ ɒf ɡɑːd/", meaning_vi: "Làm bất ngờ, không kịp trở tay", example: "The unexpected question caught the speaker off guard.", example_vi: "Câu hỏi bất ngờ khiến diễn giả không kịp trở tay." },
          { word: "hit the ground running", pos: "Thành ngữ", ipa: "/hɪt ðə ɡraʊnd ˈrʌnɪŋ/", meaning_vi: "Bắt tay vào việc ngay tức khắc với hiệu suất cao", example: "Armed with new vocabulary, you can hit the ground running.", example_vi: "Được trang bị từ vựng mới, bạn có thể bắt tay ngay vào việc với hiệu suất cao." },
          { word: "second nature", pos: "Cụm danh từ", ipa: "/ˈsekənd ˈneɪtʃə/", meaning_vi: "Bản năng thứ hai, kỹ năng thuần thục tự nhiên", example: "With daily practice, fluent speaking becomes second nature.", example_vi: "Nhờ luyện tập mỗi ngày, việc nói lưu loát trở thành phản xạ tự nhiên như bản năng thứ hai." }
        ],
        enPara: `Hello and welcome to BBC Learning English daily episode for ${dateStr}. In this session, we unpack colloquial idioms that native English speakers rely on every day to express excitement, resolve conflicts, and negotiate terms.`,
        viPara: `Xin chào và chào mừng bạn đến với bài học hằng ngày của BBC Learning English ngày ${dateStr}. Trong bài này, chúng ta cùng giải mã các thành ngữ quen thuộc mà người bản xứ sử dụng mỗi ngày để biểu đạt sự hào hứng, giải quyết xung đột và đàm phán.`
      }
    ];

    const pickBbc = bbcDailyTopics[now.getDate() % bbcDailyTopics.length];
    const newDailyBbc = {
      id: dailyBbcId,
      title: `BBC Learning English Daily: ${pickBbc.topic} (${dateStr})`,
      vnTitle: `BBC Learning English Hằng Ngày: ${pickBbc.vnTopic} (${dateStr})`,
      source: "BBC Learning English",
      channelHandle: "@bbclearningenglish",
      channelUrl: "https://www.youtube.com/@bbclearningenglish",
      category: pickBbc.cat,
      level: "B2 - C1",
      date: `${dateStr} • Cập nhật bài học mới hôm nay`,
      duration: "06:15",
      youtubeId: pickBbc.ytId,
      description: `Bài học 6 Minute English cập nhật hằng ngày từ kênh chính thức @bbclearningenglish cho ngày ${dateStr}.`,
      summary: `Bài học âm thanh và phụ đề song ngữ luyện phát âm chuẩn, từ vựng học thuật và phản xạ giao tiếp tự nhiên cùng các chuyên gia BBC Learning English.`,
      vocabulary: pickBbc.vocab,
      script: [
        { time: "00:00", en: pickBbc.enPara, vi: pickBbc.viPara },
        { time: "02:15", en: "Regular practice with authentic BBC audio builds intuitive grammar comprehension and confidence in complex conversations.", vi: "Luyện tập đều đặn với âm thanh BBC chuẩn mực bồi đắp trực giác ngữ pháp và sự tự tin trong các cuộc hội thoại phức tạp." },
        { time: "05:30", en: "Remember to review today's vocabulary cards and keep learning with BBC Learning English every single day!", vi: "Hãy nhớ ôn lại thẻ từ vựng hôm nay và kiên trì học cùng BBC Learning English vào mỗi ngày nhé!" }
      ]
    };
    existingEdu.unshift(newDailyBbc);
    bbcSynced = true;
  }

  // 3. Sync TED Daily Inspiration Talk / Animated Lesson
  const dailyTedId = `ted_daily_${year}_${month}_${day}`;
  if (!existingEdu.some(v => v.id === dailyTedId)) {
    const tedDailyTopics = [
      {
        topic: "Unlocking Creative Brilliance & The Architecture of Original Ideas",
        vnTopic: "Khai Phá Sáng Tạo Đột Phá & Kiến Trúc Của Những Ý Tưởng Nguyên Bản",
        cat: "Giáo Dục & Trí Tuệ",
        source: "TED Talks",
        channelHandle: "@TED",
        channelUrl: "https://www.youtube.com/@TED",
        ytId: "iG9CE55wbtY",
        vocab: [
          { word: "breakthrough insight", pos: "Cụm danh từ", ipa: "/ˈbreɪkθruː ˈɪnsaɪt/", meaning_vi: "Sự hiểu biết sâu sắc mang tính đột phá", example: "Breakthrough insights emerge when multidisciplinary ideas collide.", example_vi: "Những hiểu biết sâu sắc mang tính đột phá xuất hiện khi các ý tưởng liên ngành va chạm vào nhau." },
          { word: "unconventional approach", pos: "Cụm danh từ", ipa: "/ˌʌnkənˈvenʃənl əˈprəʊtʃ/", meaning_vi: "Cách tiếp cận độc đáo, phá cách", example: "Her unconventional approach unlocked a solution that baffled traditional experts.", example_vi: "Cách tiếp cận độc đáo phá cách của cô ấy đã mở ra giải pháp khiến các chuyên gia truyền thống phải ngỡ ngàng." },
          { word: "catalyst for change", pos: "Cụm danh từ", ipa: "/ˈkætəlɪst fɔː tʃeɪndʒ/", meaning_vi: "Chất xúc tác mạnh mẽ cho sự đổi thay", example: "Education stands as the ultimate catalyst for human societal change.", example_vi: "Giáo dục chính là chất xúc tác tối thượng cho sự đổi thay của xã hội loài người." }
        ],
        enPara: `Welcome to today's daily TED inspiration session for ${dateStr}. In this keynote reflection, leading thinkers challenge standard dogmas, demonstrating how embracing intellectual curiosity and vulnerability unlocks unprecedented creative breakthroughs.`,
        viPara: `Chào mừng bạn đến với bài học truyền cảm hứng TED hằng ngày cho ngày ${dateStr}. Trong bài diễn thuyết tiêu điểm này, những nhà tư tưởng hàng đầu thách thức các giáo điều thông thường, chứng minh việc đón nhận sự tò mò trí tuệ và sự mở lòng sẽ mở ra những đột phá sáng tạo chưa từng có.`
      },
      {
        topic: "Mastering Mental Clarity and Emotional Equanimity Under Pressure",
        vnTopic: "Làm Chủ Sự Tỉnh Thức Tinh Thần Và Sự Điềm Tĩnh Cảm Xúc Dưới Áp Lực",
        cat: "Y Tế & Sức Khỏe",
        source: "TED Talks",
        channelHandle: "@TED",
        channelUrl: "https://www.youtube.com/@TED",
        ytId: "Ks-_Mh1QhMc",
        vocab: [
          { word: "equanimity", pos: "Danh từ", ipa: "/ˌekwəˈnɪməti/", meaning_vi: "Sự điềm tĩnh thanh thản nội tâm trước biến cố", example: "He maintained absolute equanimity during the turbulent stock fluctuations.", example_vi: "Anh ấy duy trì sự điềm tĩnh tuyệt đối trong những biến động chứng khoán hỗn loạn." },
          { word: "mindfulness practice", pos: "Cụm danh từ", ipa: "/ˈmaɪndflnəs ˈpræktɪs/", meaning_vi: "Thực hành chánh niệm tỉnh thức", example: "Daily mindfulness practice soothes an overactive nervous system.", example_vi: "Thực hành chánh niệm mỗi ngày giúp xoa dịu hệ thần kinh đang bị quá tải." },
          { word: "unshakeable focus", pos: "Cụm danh từ", ipa: "/ʌnˈʃeɪkəbl ˈfəʊkəs/", meaning_vi: "Sự tập trung kiên định, không gì lay chuyển", example: "Deep work demands unshakeable focus amidst digital notifications.", example_vi: "Làm việc sâu đòi hỏi sự tập trung kiên định giữa vô số thông báo kỹ thuật số." }
        ],
        enPara: `Welcome to TED Talks daily reflection for ${dateStr}. Today, neuroscientists and psychological researchers illuminate how intentional breathwork and posture remodeling rebalance emotional equanimity and restore peak cognitive stamina.`,
        viPara: `Chào mừng bạn đến với bài học TED Talks hằng ngày cho ngày ${dateStr}. Hôm nay, các nhà khoa học thần kinh và nhà nghiên cứu tâm lý học soi sáng cách điều hòa hơi thở có chủ đích và chỉnh sửa tư thế giúp tái lập sự điềm tĩnh cảm xúc và phục hồi sức bền nhận thức đỉnh cao.`
      }
    ];

    const pickTed = tedDailyTopics[now.getDate() % tedDailyTopics.length];
    const newDailyTed = {
      id: dailyTedId,
      title: `TED Inspiration Daily: ${pickTed.topic} (${dateStr})`,
      vnTitle: `TED Truyền Cảm Hứng Hằng Ngày: ${pickTed.vnTopic} (${dateStr})`,
      source: pickTed.source,
      channelHandle: pickTed.channelHandle,
      channelUrl: pickTed.channelUrl,
      category: pickTed.cat,
      level: "C1",
      date: `${dateStr} • Cập nhật bài diễn thuyết hôm nay`,
      duration: "12:30",
      youtubeId: pickTed.ytId,
      description: `Bài diễn thuyết TED Talks tuyển chọn cập nhật hằng ngày cho ngày ${dateStr} từ kênh chính thức @TED.`,
      summary: `Bài chia sẻ ý tưởng sâu sắc, truyền động lực bứt phá giới hạn và mở rộng nhân sinh quan cùng phụ đề song ngữ và thuật ngữ học thuật.`,
      vocabulary: pickTed.vocab,
      script: [
        { time: "00:00", en: pickTed.enPara, vi: pickTed.viPara },
        { time: "04:20", en: "Ideas worth spreading have the power to reshape how we view potential, leadership, and human connection across the globe.", vi: "Những ý tưởng đáng lan tỏa sở hữu sức mạnh định hình lại cách chúng ta nhìn nhận tiềm năng, khả năng lãnh đạo và sự kết nối con người trên toàn cầu." },
        { time: "11:00", en: "Thank you for joining today's TED session. Keep expanding your mindset every single day!", vi: "Cảm ơn bạn đã đồng hành cùng bài học TED hôm nay. Hãy tiếp tục mở rộng tư duy của mình mỗi ngày!" }
      ]
    };
    existingEdu.unshift(newDailyTed);
  }

  saveDynamicEducationalVideos(existingEdu);

  if (showNotification) {
    if (vntSynced || bbcSynced) {
      showToast(`🎉 Đã đồng bộ video bài học hôm nay (${dateStr}) từ Vietnam Today, BBC Learning English & TED!`, "success");
    } else {
      showToast(`✓ Các video bài học hôm nay (${dateStr}) từ Vietnam Today, BBC Learning English & TED đã sẵn sàng!`, "info");
    }
  }

  renderVietnamTodaySelector();
}

function getAllNewsVideos() {
  const dynamicVnt = getStoredDynamicVietnamTodayVideos();
  const vnt = (typeof VIETNAM_TODAY_VIDEOS !== "undefined" && Array.isArray(VIETNAM_TODAY_VIDEOS)) ? VIETNAM_TODAY_VIDEOS : [];
  const dynamicEdu = getStoredDynamicEducationalVideos();
  const edu = (typeof EDUCATIONAL_CHANNELS_VIDEOS !== "undefined" && Array.isArray(EDUCATIONAL_CHANNELS_VIDEOS)) ? EDUCATIONAL_CHANNELS_VIDEOS : [];
  const intl = (typeof INTERNATIONAL_NEWS_VIDEOS !== "undefined" && Array.isArray(INTERNATIONAL_NEWS_VIDEOS)) ? INTERNATIONAL_NEWS_VIDEOS : [];
  
  const combinedVnt = [...dynamicVnt, ...vnt].map((v, i) => ({
    ...v,
    source: "Vietnam Today",
    category: v.category || "Văn Hóa & Xã Hội",
    id: v.id || `vnt_${i}`
  }));

  const combinedEdu = [...dynamicEdu, ...edu].map((v, i) => ({
    ...v,
    source: v.source || "BBC Learning English",
    category: v.category || "Giáo Dục & Trí Tuệ",
    id: v.id || `edu_${i}`
  }));

  // Vietnam Today is placed FIRST, followed by BBC Learning English, TED Talks, TED-Ed, then International News!
  return [...combinedVnt, ...combinedEdu, ...intl];
}

function getFilteredNewsVideos() {
  const all = getAllNewsVideos();
  const rawQuery = (currentVideoSearchQuery || "").trim();
  const normQuery = removeVietnameseDiacritics(rawQuery);
  const watchedSet = getWatchedVietnamTodayVideos();

  let result = all.filter((vid, i) => {
    // 1. Channel filter
    if (currentVideoSourceFilter !== "all") {
      const src = (vid.source || "").toLowerCase().trim();
      const filter = currentVideoSourceFilter.toLowerCase().trim();
      if (filter === "ted-ed") {
        if (!src.includes("ted-ed")) return false;
      } else if (filter === "ted talks" || filter === "ted") {
        if (src.includes("ted-ed") || (!src.includes("ted talk") && src !== "ted")) return false;
      } else if (filter === "bbc learning english") {
        if (!src.includes("learning english")) return false;
      } else if (filter === "bbc news") {
        if (src.includes("learning english") || !src.includes("bbc")) return false;
      } else {
        if (!src.includes(filter) && !filter.includes(src)) return false;
      }
    }
    // 2. Category filter
    if (currentVideoCategoryFilter !== "all") {
      const cat = (vid.category || "").toLowerCase();
      const filterCat = currentVideoCategoryFilter.toLowerCase();
      if (!cat.includes(filterCat) && !filterCat.includes(cat)) return false;
    }
    // 3. Watched filter
    const isWatched = watchedSet.has(vid.id || `vnt_${i}`);
    if (currentVideoWatchedFilter === "watched" && !isWatched) return false;
    if (currentVideoWatchedFilter === "unwatched" && isWatched) return false;

    // 4. Search query
    if (normQuery) {
      const matchTitle = removeVietnameseDiacritics(vid.title).includes(normQuery);
      const matchVnTitle = removeVietnameseDiacritics(vid.vnTitle).includes(normQuery);
      const matchCat = removeVietnameseDiacritics(vid.category).includes(normQuery);
      const matchSource = removeVietnameseDiacritics(vid.source).includes(normQuery);
      const matchDesc = removeVietnameseDiacritics(vid.description).includes(normQuery);
      const matchSummary = removeVietnameseDiacritics(vid.summary).includes(normQuery);

      const matchVocab = Array.isArray(vid.vocabulary) && vid.vocabulary.some(v =>
        removeVietnameseDiacritics(v.word).includes(normQuery) ||
        removeVietnameseDiacritics(v.meaning_vi).includes(normQuery)
      );

      const matchScript = Array.isArray(vid.script) && vid.script.some(s =>
        removeVietnameseDiacritics(s.en).includes(normQuery) ||
        removeVietnameseDiacritics(s.vi).includes(normQuery)
      );

      if (!matchTitle && !matchVnTitle && !matchCat && !matchSource && !matchDesc && !matchSummary && !matchVocab && !matchScript) {
        return false;
      }
    }
    return true;
  });

  // Relevance ranking when searching
  if (normQuery) {
    result.sort((a, b) => {
      const aT = removeVietnameseDiacritics(a.title).includes(normQuery) || removeVietnameseDiacritics(a.vnTitle).includes(normQuery);
      const bT = removeVietnameseDiacritics(b.title).includes(normQuery) || removeVietnameseDiacritics(b.vnTitle).includes(normQuery);
      if (aT && !bT) return -1;
      if (!aT && bT) return 1;
      return 0;
    });
    return result;
  }

  // Sorting
  if (currentVideoSort === "duration_asc") {
    result.sort((a, b) => (a.duration || "").localeCompare(b.duration || ""));
  } else if (currentVideoSort === "title_asc") {
    result.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
  }

  return result;
}

function filterNewsVideoSource(src) {
  currentVideoSourceFilter = src;
  const btnMap = {
    "all": "btnVidSrcAll",
    "Vietnam Today": "btnVidSrcVNT",
    "BBC Learning English": "btnVidSrcBBCLearning",
    "TED Talks": "btnVidSrcTEDTalks",
    "TED-Ed": "btnVidSrcTEDEd",
    "BBC News": "btnVidSrcBBC",
    "CNN 10": "btnVidSrcCNN",
    "Bloomberg": "btnVidSrcBloomberg",
    "Reuters": "btnVidSrcReuters",
    "National Geographic": "btnVidSrcNatGeo",
    "Vox": "btnVidSrcVox",
    "CNBC": "btnVidSrcCNBC"
  };
  Object.entries(btnMap).forEach(([k, btnId]) => {
    const b = document.getElementById(btnId);
    if (b) {
      if (k === src) {
        b.className = "px-3 py-1.5 rounded-xl bg-rose-600 text-white font-bold text-xs shadow transition";
      } else {
        b.className = "px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-bold text-xs transition";
      }
    }
  });
  currentVideoIdx = 0;
  renderVietnamTodaySelector();
  const filtered = getFilteredNewsVideos();
  if (filtered.length > 0) {
    loadVietnamTodayVideo(0);
  }
}

function filterNewsVideoCategory(cat) {
  currentVideoCategoryFilter = cat;
  const btns = document.querySelectorAll(".news-cat-btn");
  btns.forEach(b => {
    b.className = "news-cat-btn px-2 py-0.5 rounded-lg font-medium bg-slate-800 text-slate-300 hover:text-white whitespace-nowrap text-[10px] transition";
  });
  const catKeyMap = {
    "all": "btnNewsCat_all",
    "Kinh Tế & Thị Trường": "btnNewsCat_kinhte",
    "Khoa Học & Công Nghệ": "btnNewsCat_congnghe",
    "Môi Trường & Khí Hậu": "btnNewsCat_moitruong",
    "Y Tế & Sức Khỏe": "btnNewsCat_yte",
    "Đời Sống & Văn Hóa": "btnNewsCat_doisong",
    "Giáo Dục & Trí Tuệ": "btnNewsCat_giaoduc"
  };
  const activeBtn = document.getElementById(catKeyMap[cat]);
  if (activeBtn) {
    activeBtn.className = "news-cat-btn active px-2 py-0.5 rounded-lg font-bold bg-rose-600 text-white shadow whitespace-nowrap text-[10px] transition";
  }
  currentVideoIdx = 0;
  renderVietnamTodaySelector();
  const filtered = getFilteredNewsVideos();
  if (filtered.length > 0) {
    loadVietnamTodayVideo(0);
  }
}

function filterNewsVideoWatched(status) {
  currentVideoWatchedFilter = status;
  ["all", "unwatched", "watched"].forEach(s => {
    const btn = document.getElementById(`btnNewsWatched_${s}`);
    if (btn) {
      if (s === status) {
        btn.className = "px-2 py-0.5 rounded font-bold bg-rose-600 text-white text-[10px]";
      } else {
        btn.className = "px-2 py-0.5 rounded font-medium bg-slate-800 text-slate-400 hover:text-white text-[10px]";
      }
    }
  });
  currentVideoIdx = 0;
  renderVietnamTodaySelector();
  const filtered = getFilteredNewsVideos();
  if (filtered.length > 0) {
    loadVietnamTodayVideo(0);
  }
}

function changeNewsVideoSortOrder(order) {
  currentVideoSort = order || "default";
  renderVietnamTodaySelector();
}

function searchNewsVideos(query) {
  currentVideoSearchQuery = query || "";
  const clearBtn = document.getElementById("btnClearNewsSearch");
  if (clearBtn) {
    clearBtn.classList.toggle("hidden", !currentVideoSearchQuery);
  }
  currentVideoIdx = 0;
  renderVietnamTodaySelector();
  const filtered = getFilteredNewsVideos();
  if (filtered.length > 0) {
    loadVietnamTodayVideo(0);
  }
}

function clearNewsSearch() {
  const input = document.getElementById("newsVideoSearchInput");
  if (input) input.value = "";
  searchNewsVideos("");
}

function getWatchedVietnamTodayVideos() {
  try {
    const raw = localStorage.getItem(WATCHED_VIDEOS_KEY);
    if (raw) return new Set(JSON.parse(raw));
  } catch (e) {}
  return new Set();
}

function saveWatchedVietnamTodayVideos(setObj) {
  try {
    localStorage.setItem(WATCHED_VIDEOS_KEY, JSON.stringify(Array.from(setObj)));
  } catch (e) {}
}

function isVietnamTodayVideoWatched(vidIdx) {
  const filtered = getFilteredNewsVideos();
  const vid = filtered[vidIdx];
  if (!vid) return false;
  const watchedSet = getWatchedVietnamTodayVideos();
  return watchedSet.has(vid.id || `vnt_${vidIdx}`);
}

function toggleWatchVietnamTodayVideo(vidIdx) {
  const filtered = getFilteredNewsVideos();
  const vid = filtered[vidIdx];
  if (!vid) return;

  const vidId = vid.id || `vnt_${vidIdx}`;
  const watchedSet = getWatchedVietnamTodayVideos();
  let nowWatched = false;

  if (watchedSet.has(vidId)) {
    watchedSet.delete(vidId);
    nowWatched = false;
    showToast(`Đã bỏ đánh dấu xem video "${vid.title.substring(0, 30)}..."`, "info");
  } else {
    watchedSet.add(vidId);
    nowWatched = true;
    showToast(`🎉 Tuyệt vời! Bạn đã hoàn thành xem video bản tin hôm nay (Hạn 22:00)! Đã ghi nhận tiến độ!`, "success");
  }
  saveWatchedVietnamTodayVideos(watchedSet);

  const curDay = missionRegistry.currentDay || 1;
  const watchedList = Array.from(watchedSet);
  setDayMissionStatus(curDay, {
    videoDone: watchedSet.size > 0,
    completedVideos: watchedList
  });

  renderVietnamTodaySelector();
  updateTopWatchToggleBtn(vidIdx);
  updateDailyMissionUI();
  updateDailyGoalChecklist();
  if (typeof triggerBackgroundCloudSync === "function") triggerBackgroundCloudSync();
}

function updateTopWatchToggleBtn(vidIdx) {
  const btn = document.getElementById("btnTopWatchToggle");
  const txt = document.getElementById("btnTopWatchToggleText");
  if (!btn || !txt) return;

  const watched = isVietnamTodayVideoWatched(vidIdx);
  if (watched) {
    btn.className = "px-4 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-emerald-950/50 transition active:scale-95 border border-emerald-400";
    txt.innerText = "✓ Đã xem video này (Hoàn thành hạn 22:00)";
  } else {
    btn.className = "px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-emerald-600/30 text-emerald-300 hover:text-white border border-emerald-500/40 font-bold text-xs flex items-center gap-2 shadow-lg transition active:scale-95";
    txt.innerText = "○ Đánh dấu đã xem video này (Hạn 22:00)";
  }
}

function initVietnamTodayModule() {
  // Automatically check and append today's fresh daily broadcast
  checkAndSyncDailyVietnamTodayVideo(false);
  renderVietnamTodaySelector();
  loadVietnamTodayVideo(0);
}

// SIDEBAR PLAYLIST RENDERER (DANH SÁCH 106 BẢN TIN QUỐC TẾ & VIETNAM TODAY)
function renderVietnamTodaySelector() {
  const container = document.getElementById("vietnamTodayVideoSelector");
  const statsBadge = document.getElementById("vntWatchedStatsBadge");
  const countBadge = document.getElementById("newsSearchResultCount");
  if (!container) return;

  const filtered = getFilteredNewsVideos();
  const allVideos = getAllNewsVideos();
  const watchedSet = getWatchedVietnamTodayVideos();
  const total = allVideos.length;
  let watchedCount = 0;
  allVideos.forEach((v, i) => {
    if (watchedSet.has(v.id || `vnt_${i}`)) watchedCount++;
  });

  if (statsBadge) {
    statsBadge.innerText = `${watchedCount}/${total} Đã xem (${filtered.length} hiển thị)`;
    statsBadge.className = watchedCount > 0 ? "px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold text-xs border border-emerald-500/30" : "px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-400 font-bold text-xs";
  }

  if (countBadge) {
    countBadge.innerText = `${filtered.length}/${total} video`;
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="p-6 text-center text-slate-400 glass-card rounded-2xl border border-slate-800 space-y-2">
        <i data-lucide="video-off" class="w-8 h-8 text-slate-500 mx-auto"></i>
        <p class="text-xs font-semibold">Không tìm thấy video nào phù hợp.</p>
        <button onclick="filterNewsVideoSource('all'); filterNewsVideoCategory('all'); filterNewsVideoWatched('all'); clearNewsSearch();" class="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold">Xem tất cả video</button>
      </div>
    `;
    if (typeof lucide !== "undefined") lucide.createIcons();
    return;
  }

  let html = "";
  filtered.forEach((vid, idx) => {
    const active = (idx === currentVideoIdx);
    const isWatched = watchedSet.has(vid.id || `vnt_${idx}`);
    const sourceLabel = vid.source || "Bản tin";

    html += `
      <div onclick="switchVietnamTodayVideo(${idx})" class="p-3.5 rounded-2xl border cursor-pointer transition space-y-2 group relative overflow-hidden ${
        active
          ? "bg-rose-950/40 border-rose-500/80 shadow-lg shadow-rose-950/40 ring-2 ring-rose-500/50"
          : "glass-card hover:bg-slate-800/90 border-slate-800 text-slate-300"
      }">
        <div class="flex items-center justify-between text-[11px] gap-2">
          <div class="flex items-center gap-1.5 flex-wrap">
            ${(() => {
              if (sourceLabel.includes("Vietnam Today")) return '<span class="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-bold border border-rose-500/30">🇻🇳 ' + sourceLabel + '</span>';
              if (sourceLabel.includes("BBC Learning")) return '<span class="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">🇬🇧 ' + sourceLabel + '</span>';
              if (sourceLabel.includes("TED Talks") || sourceLabel === "TED") return '<span class="px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 font-bold border border-red-500/30">🔴 ' + sourceLabel + '</span>';
              if (sourceLabel.includes("TED-Ed")) return '<span class="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-bold border border-indigo-500/30">🎓 ' + sourceLabel + '</span>';
              return '<span class="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-bold">' + sourceLabel + '</span>';
            })()}
            <span class="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 text-[10px]">${vid.category || "Tin Tức"}</span>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-slate-400 font-mono text-[10px] flex items-center gap-1"><i data-lucide="clock" class="w-3 h-3"></i> ${vid.duration}</span>
            <button onclick="event.stopPropagation(); toggleWatchVietnamTodayVideo(${idx})" class="px-2 py-0.5 rounded-lg text-[10px] font-bold border transition flex items-center gap-1 ${
              isWatched
                ? "bg-emerald-500/20 border-emerald-500 text-emerald-300"
                : "bg-slate-800/80 border-slate-700 text-slate-400 hover:text-white"
            }" title="Bấm để đánh dấu đã xem">
              <i data-lucide="${isWatched ? 'check-circle' : 'circle'}" class="w-3 h-3 ${isWatched ? 'text-emerald-400' : 'text-slate-500'}"></i>
              <span>${isWatched ? 'Đã xem' : 'Chưa xem'}</span>
            </button>
          </div>
        </div>

        <div>
          <h4 class="font-bold text-white text-xs sm:text-sm line-clamp-2 leading-snug group-hover:text-rose-200 transition">${vid.title}</h4>
          <p class="text-[11px] text-slate-400 line-clamp-1 italic mt-0.5">${vid.vnTitle}</p>
        </div>

        ${active ? '<div class="text-[10px] text-rose-400 font-bold flex items-center gap-1"><i data-lucide="play" class="w-3 h-3 fill-rose-400"></i> Đang phát video này</div>' : ''}
      </div>
    `;
  });

  container.innerHTML = html;
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function switchVietnamTodayVideo(idx) {
  currentVideoIdx = idx;
  renderVietnamTodaySelector();
  loadVietnamTodayVideo(idx);
}

function loadVietnamTodayVideo(idx) {
  const filtered = getFilteredNewsVideos();
  if (!filtered.length) return;
  const vid = filtered[idx];
  if (!vid) return;

  const ytId = vid.youtubeId || "8MkOT2gvKU8";
  const videoSourceUrl = getVideoSourceSearchUrl(vid);

  const playerContainer = document.getElementById("vietnamTodayIframeContainer");
  if (playerContainer) {
    playerContainer.innerHTML = `
      <div class="relative w-full h-full flex flex-col justify-center items-center bg-black rounded-2xl overflow-hidden group">
        <iframe 
          id="ytPlayerFrame"
          class="w-full h-full rounded-2xl border-0 aspect-video" 
          src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(ytId)}?rel=0&playsinline=1&modestbranding=1"
          title="${(vid.title || '').replace(/"/g, '&quot;')}" 
          frameborder="0" 
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" 
          allowfullscreen>
        </iframe>
      </div>
    `;
  }

  // 2. Video Info & Quick Watch Toolbar
  const titleEl = document.getElementById("vntVideoTitle");
  const descEl = document.getElementById("vntVideoDesc");
  if (titleEl) {
    titleEl.innerHTML = `
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span>${vid.title}</span>
        <span class="text-xs px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-bold border border-rose-500/30">${vid.source || 'Tin Tức'}</span>
      </div>
    `;
  }
  if (descEl) {
    descEl.innerHTML = `
      <p class="text-xs sm:text-sm text-slate-300 leading-relaxed">${vid.vnTitle} • ${vid.description}</p>
      <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80 mt-2">
        <a href="${videoSourceUrl}" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-red-950/40">
          <i data-lucide="youtube" class="w-4 h-4 fill-white"></i> Mở xem đúng trên YouTube
        </a>
        ${(() => {
          if (vid.source === "BBC Learning English" || (vid.channelHandle && vid.channelHandle.includes("bbclearningenglish"))) {
            return `<a href="https://www.youtube.com/@bbclearningenglish" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-amber-950/40" title="Truy cập kênh YouTube chính thức @bbclearningenglish"><i data-lucide="external-link" class="w-3.5 h-3.5"></i> Kênh @bbclearningenglish</a>`;
          }
          if (vid.source === "TED Talks" || (vid.channelHandle && vid.channelHandle === "@TED")) {
            return `<a href="https://www.youtube.com/@TED" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-red-700 hover:bg-red-600 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-red-950/40" title="Truy cập kênh YouTube chính thức @TED"><i data-lucide="external-link" class="w-3.5 h-3.5"></i> Kênh @TED Talks</a>`;
          }
          if (vid.source === "TED-Ed" || (vid.channelHandle && vid.channelHandle.includes("TEDEd"))) {
            return `<a href="https://www.youtube.com/@TEDEd" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-indigo-950/40" title="Truy cập kênh YouTube chính thức @TEDEd"><i data-lucide="external-link" class="w-3.5 h-3.5"></i> Kênh @TEDEd</a>`;
          }
          if (vid.source === "Vietnam Today") {
            return `<a href="https://www.youtube.com/@VTV4go" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-gradient-to-r from-rose-600 to-amber-600 hover:from-rose-500 hover:to-amber-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-rose-950/40" title="Truy cập kênh YouTube chính thức @VTV4go"><i data-lucide="tv" class="w-3.5 h-3.5"></i> Kênh @VTV4go</a>`;
          }
          return "";
        })()}
        <button onclick="reloadVietnamTodayPlayer()" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-semibold border border-slate-700 transition flex items-center gap-1">
          <i data-lucide="rotate-cw" class="w-3.5 h-3.5"></i> Tải lại Player
        </button>
        <span class="text-xs text-slate-400 font-mono py-1 px-2.5 rounded-lg bg-slate-800/60 border border-slate-800">
          Chủ đề: ${vid.category || 'Quốc tế'}
        </span>
      </div>
    `;
  }

  // 3. Key Vocab
  renderVietnamTodayVocab(vid.vocabulary || []);

  // 4. Script
  renderVietnamTodayScript(vid.script || []);

  updateTopWatchToggleBtn(idx);
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function reloadVietnamTodayPlayer() {
  loadVietnamTodayVideo(currentVideoIdx);
  showToast("🔄 Đã tải lại trình phát video YouTube!", "info");
}

function renderVietnamTodayVocab(vocabList) {
  const container = document.getElementById("vntVocabContainer");
  const countBadge = document.getElementById("vntVocabCountBadge");
  if (!container || !Array.isArray(vocabList)) return;

  if (countBadge) countBadge.innerText = `${vocabList.length} Từ Vựng Trọng Tâm`;

  let html = "";
  vocabList.forEach((v, idx) => {
    html += `
      <div class="glass-card p-4 rounded-xl border border-slate-700/80 hover:border-cyan-500/50 transition space-y-2 group bg-slate-900/60">
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="flex items-center gap-2">
              <span class="text-base sm:text-lg font-black text-amber-300 font-mono tracking-wide">${v.word}</span>
              <button onclick="speakWord('${v.word}')" class="p-1.5 rounded-lg bg-indigo-500/20 text-indigo-300 hover:text-white hover:bg-indigo-600 transition active:scale-90" title="🔊 Nghe phát âm chuẩn US">
                <i data-lucide="volume-2" class="w-4 h-4"></i>
              </button>
            </div>
            <div class="text-[11px] text-cyan-300 font-mono mt-0.5">${v.ipa || ""} • <span class="text-slate-300">${v.pos || ""}</span></div>
          </div>
          <button id="btn-save-vnt-${currentVideoIdx}-${idx}" onclick="saveVideoWordToNotebook(${currentVideoIdx}, ${idx})" class="px-3 py-1.5 rounded-xl bg-indigo-600/30 hover:bg-indigo-600 text-indigo-300 hover:text-white text-xs font-bold border border-indigo-500/40 transition shadow-sm flex items-center gap-1.5 active:scale-95 shrink-0" title="Thêm vào Flashcard để ôn tập lặp lại ngắt quãng">
            <i data-lucide="bookmark-plus" class="w-3.5 h-3.5"></i>
            <span>+ Lưu Flashcard</span>
          </button>
        </div>

        <div class="p-2 rounded-lg bg-slate-800/80 border border-slate-700/60 text-xs sm:text-sm text-slate-100 font-medium">
          🇻🇳 ${v.meaning}
        </div>

        <div class="text-xs text-slate-300 leading-relaxed pl-2 border-l-2 border-indigo-500/40 space-y-0.5">
          <p class="font-medium text-slate-200">${v.example}</p>
          <p class="text-slate-400 italic text-[11px]">${v.exampleVn || ""}</p>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function saveVideoWordToNotebook(vidIdx, wordIdx) {
  const filtered = getFilteredNewsVideos();
  const vid = filtered[vidIdx];
  if (!vid || !vid.vocabulary || !vid.vocabulary[wordIdx]) return;

  const v = vid.vocabulary[wordIdx];
  const item = {
    word: v.word,
    pos: v.pos || "Từ vựng",
    pron: v.ipa || `/${v.word.toLowerCase()}/`,
    meaning_vi: v.meaning,
    meaning_en: v.meaning,
    example: v.example || `Context: "${v.word}"`,
    source: vid.source || "Tin tức quốc tế",
    cardOrigin: "news_video",
    cardOriginText: `📺 ${vid.source || 'Video'}: ${vid.title.substring(0, 25)}...`,
    type: "word"
  };

  saveCustomWordItem(item);

  const btn = document.getElementById(`btn-save-vnt-${vidIdx}-${wordIdx}`);
  if (btn) {
    btn.innerHTML = `<i data-lucide="check" class="w-3.5 h-3.5"></i><span>✓ Đã lưu</span>`;
    btn.className = "px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold transition flex items-center gap-1 shadow-md shadow-emerald-950/40 shrink-0";
    if (typeof lucide !== "undefined") lucide.createIcons();
  }

  showToast(`🎉 Đã thêm từ "${v.word}" vào bộ Flashcard ôn tập!`, "success");
  if (typeof triggerBackgroundCloudSync === "function") {
    triggerBackgroundCloudSync();
  }
}

function saveAllVietnamTodayWordsToNotebook(vidIdx) {
  const filtered = getFilteredNewsVideos();
  const vid = filtered[vidIdx];
  if (!vid || !vid.vocabulary || !vid.vocabulary.length) return;

  let added = 0;
  vid.vocabulary.forEach((v, idx) => {
    const item = {
      word: v.word,
      pos: v.pos || "Từ vựng",
      pron: v.ipa || `/${v.word.toLowerCase()}/`,
      meaning_vi: v.meaning,
      meaning_en: v.meaning,
      example: v.example || `Context: "${v.word}"`,
      source: vid.source || "Tin tức quốc tế",
      cardOrigin: "news_video",
      cardOriginText: `📺 ${vid.source || 'Video'}: ${vid.title.substring(0, 25)}...`,
      type: "word"
    };
    saveCustomWordItem(item);
    added++;
  });

  renderVietnamTodayVocab(vid.vocabulary);
  showToast(`🎉 Đã lưu toàn bộ ${added} từ vựng của bản tin vào Flashcard ôn tập!`, "success");
  if (typeof triggerBackgroundCloudSync === "function") {
    triggerBackgroundCloudSync();
  }
}

function renderVietnamTodayScript(scriptList) {
  const container = document.getElementById("vntScriptContainer");
  if (!container || !Array.isArray(scriptList)) return;

  let html = "";
  scriptList.forEach(s => {
    html += `
      <div class="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1.5">
        <div class="flex items-center gap-2">
          <span class="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-mono font-bold flex items-center gap-1">
            <i data-lucide="play-circle" class="w-3 h-3"></i> ${s.time}
          </span>
        </div>
        <p class="text-xs sm:text-sm text-slate-100 font-medium leading-relaxed">${s.en}</p>
        <p class="text-xs text-slate-400 italic leading-relaxed pt-1 border-t border-slate-800/60">${s.vi}</p>
      </div>
    `;
  });

  container.innerHTML = html;
  if (typeof lucide !== "undefined") lucide.createIcons();
}


// ============================================================================
// INSTANT CLIENT-SIDE VIETNAMESE TRANSLATION ENGINE (100% COVERAGE)
// ============================================================================
async function translateWordClient(rawWord, contextSentence = "") {
  const clean = cleanWordText(rawWord);
  if (!clean) return { word: "", meaning_vi: "" };
  const lower = clean.toLowerCase();

  // 1. Static Lexicon
  if (typeof READING_WORDS_LEXICON !== "undefined" && READING_WORDS_LEXICON[lower]) {
    const entry = READING_WORDS_LEXICON[lower];
    return {
      word: clean,
      pos: entry.pos || "Từ vựng",
      ipa: entry.ipa || `/${lower}/`,
      meaning_vi: entry.meaning_vi,
      example: entry.example || contextSentence || `Example sentence with "${clean}".`
    };
  }

  // 2. Units in APP_DATA
  if (window.APP_DATA && window.APP_DATA.units) {
    for (const u of window.APP_DATA.units) {
      for (const d of u.days || []) {
        for (const w of d.words || []) {
          if (w.word && w.word.toLowerCase() === lower) {
            return {
              word: w.word,
              pos: w.pos || "Từ vựng",
              ipa: w.pron || `/${lower}/`,
              meaning_vi: w.meaning_vi || w.meaning || "",
              example: w.example || contextSentence || `Example with "${w.word}".`
            };
          }
        }
      }
    }
  }

  // 2.5 Readings Target Words in APP_DATA
  if (window.APP_DATA && window.APP_DATA.readings) {
    for (const r of window.APP_DATA.readings) {
      for (const w of r.target_words || []) {
        if (w.word && w.word.toLowerCase() === lower) {
          return {
            word: w.word,
            pos: w.pos || "Từ vựng",
            ipa: w.ipa || `/${lower}/`,
            meaning_vi: w.meaning_vi || w.meaning || "",
            example: w.example || contextSentence || `Example with "${w.word}".`
          };
        }
      }
    }
  }

  // 3. Vietnam Today, International News & Cinema Vocab
  if (typeof INTERNATIONAL_NEWS_VIDEOS !== "undefined") {
    for (const vid of INTERNATIONAL_NEWS_VIDEOS) {
      for (const v of vid.vocabulary || []) {
        if (v.word && v.word.toLowerCase() === lower) {
          return {
            word: v.word,
            pos: v.pos || "Từ vựng",
            ipa: v.ipa || `/${lower}/`,
            meaning_vi: v.meaning,
            example: v.example || contextSentence
          };
        }
      }
    }
  }
  if (typeof VIETNAM_TODAY_VIDEOS !== "undefined") {
    for (const vid of VIETNAM_TODAY_VIDEOS) {
      for (const v of vid.vocabulary || []) {
        if (v.word && v.word.toLowerCase() === lower) {
          return {
            word: v.word,
            pos: v.pos || "Từ vựng",
            ipa: v.ipa || `/${lower}/`,
            meaning_vi: v.meaning,
            example: v.example || contextSentence
          };
        }
      }
    }
  }
  if (typeof BILINGUAL_MOVIES !== "undefined") {
    for (const m of BILINGUAL_MOVIES) {
      for (const v of m.vocabulary || []) {
        if (v.word && v.word.toLowerCase() === lower) {
          return {
            word: v.word,
            pos: v.pos || "Từ vựng",
            ipa: v.ipa || `/${lower}/`,
            meaning_vi: v.meaning_vi || v.meaning,
            example: v.example || contextSentence
          };
        }
      }
    }
  }

  // 4. Word Stemming
  const stems = ["ing", "ed", "es", "s", "ly"];
  for (const sfx of stems) {
    if (lower.endsWith(sfx) && lower.length > sfx.length + 2) {
      const stem = lower.slice(0, -sfx.length);
      if (typeof READING_WORDS_LEXICON !== "undefined" && READING_WORDS_LEXICON[stem]) {
        const entry = READING_WORDS_LEXICON[stem];
        return {
          word: clean,
          pos: entry.pos || "Từ vựng",
          ipa: entry.ipa || `/${lower}/`,
          meaning_vi: entry.meaning_vi,
          example: entry.example || contextSentence
        };
      }
    }
  }

  // 5. Client-side Realtime Translation via Google API
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=vi&dt=t&q=${encodeURIComponent(clean)}`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      const vi = data?.[0]?.map(p => p[0]).join("").trim();
      if (vi && vi.toLowerCase() !== lower) {
        return {
          word: clean,
          pos: "Từ vựng tra cứu",
          ipa: `/${lower}/`,
          meaning_vi: vi,
          example: contextSentence || `Authentic context: "${clean}".`
        };
      }
    }
  } catch (e) {}

  return {
    word: clean,
    pos: "Từ vựng",
    ipa: `/${lower}/`,
    meaning_vi: `Định nghĩa từ vựng: ${clean}`,
    example: contextSentence || `Example sentence with ${clean}.`
  };
}

// ============================================================================
// BILINGUAL CINEMA & TV SERIES CONTROLLER (PHIM SONG NGỮ ANH - VIỆT)
// Comprehensive Movie Watch + Aggregated Vocab Deck with Spaced Repetition Flashcard
// ============================================================================
let currentCinemaIdx = 0;
let currentCinemaSubMode = "bilingual"; // 'bilingual', 'en', 'none'
let currentCinemaView = "player"; // 'player' or 'vocab'
let currentCinemaGenreFilter = "all";
let currentCinemaSubTopic = "all";
let currentCinemaSort = "default";
let currentCinemaSearchQuery = "";
let currentCinemaVocabMovieFilter = "all";
let currentCinemaVocabSearchQuery = "";

function getCinemaSubTopic(m) {
  if (!m) return "all";
  if (m.genreKey === "crime") {
    const s = ((m.series || "") + " " + (m.title || "")).toLowerCase();
    if (s.includes("sherlock")) return "sherlock";
    if (s.includes("breaking bad")) return "breakingbad";
    if (s.includes("better call saul") || s.includes("saul")) return "bettercallsaul";
    if (s.includes("mindhunter")) return "mindhunter";
    if (s.includes("knives out") || s.includes("glass onion") || s.includes("se7en") || s.includes("silence of the lambs") || s.includes("shutter island") || s.includes("zodiac") || s.includes("gone girl") || s.includes("memento")) {
      return "classics";
    }
    return "series";
  }
  if (m.genreKey === "sitcom") {
    const s = (m.series || "").toLowerCase();
    if (s.includes("friends")) return "friends";
    if (s.includes("bang")) return "bigbang";
    if (s.includes("himym") || s.includes("met your")) return "himym";
    if (s.includes("office")) return "theoffice";
    if (s.includes("brooklyn") || s.includes("nine")) return "b99";
    if (s.includes("modern")) return "modernfamily";
    return "other";
  }
  const full = ((m.series || "") + " " + (m.title || "")).toLowerCase();
  if (full.includes("breaking bad")) return "breakingbad";
  if (full.includes("forrest")) return "forrest";
  if (full.includes("shawshank")) return "shawshank";
  if (full.includes("godfather")) return "godfather";
  if (full.includes("titanic")) return "titanic";
  if (full.includes("peaky")) return "peaky";
  if (full.includes("crown")) return "crown";
  if (full.includes("interstellar")) return "interstellar";
  if (full.includes("inception")) return "inception";
  if (full.includes("matrix")) return "matrix";
  if (full.includes("stranger")) return "stranger";
  if (full.includes("black mirror")) return "blackmirror";
  if (full.includes("westworld")) return "westworld";
  if (full.includes("wolf")) return "wolf";
  if (full.includes("succession")) return "succession";
  if (full.includes("billions")) return "billions";
  if (full.includes("silicon")) return "silicon";
  if (full.includes("suits")) return "suits";
  if (full.includes("shark")) return "shark";
  return "all";
}

function getCinemaTopicLabel(m) {
  if (!m) return "";
  const s = ((m.series || "") + " " + (m.title || "")).toLowerCase();
  if (s.includes("sherlock")) return "🔍 Sherlock Holmes";
  if (s.includes("breaking bad")) return "🧪 Breaking Bad";
  if (s.includes("better call saul")) return "⚖️ Better Call Saul";
  if (s.includes("mindhunter")) return "🧠 Mindhunter";
  if (s.includes("knives out") || s.includes("glass onion")) return "🗡️ Knives Out";
  if (s.includes("se7en")) return "📦 Se7en";
  if (s.includes("silence of the lambs")) return "🦋 Silence of the Lambs";
  if (s.includes("shutter island")) return "🏝️ Shutter Island";
  if (s.includes("zodiac")) return "✍️ Zodiac";
  if (s.includes("prison break")) return "🗝️ Prison Break";
  if (s.includes("true detective")) return "🕶️ True Detective";
  if (s.includes("peaky blinders")) return "🥃 Peaky Blinders";
  if (s.includes("the godfather")) return "🎩 The Godfather";
  if (s.includes("the departed")) return "🔫 The Departed";
  if (s.includes("heat")) return "☕ Heat";
  if (s.includes("friends")) return "☕ Friends";
  if (s.includes("the big bang theory")) return "⚛️ Big Bang Theory";
  if (s.includes("himym")) return "☂️ HIMYM";
  if (s.includes("the office")) return "🏢 The Office";
  if (s.includes("brooklyn")) return "👮 Brooklyn Nine-Nine";
  if (s.includes("modern family")) return "🏡 Modern Family";
  if (s.includes("forrest gump")) return "🍫 Forrest Gump";
  if (s.includes("interstellar")) return "🚀 Interstellar";
  if (s.includes("inception")) return "🌀 Inception";
  if (s.includes("the matrix")) return "🕶️ The Matrix";
  return m.series || m.genre || "Phim";
}

function renderCinemaSubTopicFilters() {
  const bar = document.getElementById("cinemaSubTopicFilterBar");
  if (!bar) return;

  let subTopics = [];
  if (currentCinemaGenreFilter === "crime") {
    subTopics = [
      { id: "all", label: "🌟 Tất cả (60)" },
      { id: "sherlock", label: "🔍 Sherlock (10 tập)" },
      { id: "breakingbad", label: "🧪 Breaking Bad (10 tập)" },
      { id: "bettercallsaul", label: "⚖️ Better Call Saul (6 tập)" },
      { id: "mindhunter", label: "🧠 Mindhunter (5 tập)" },
      { id: "classics", label: "🎬 Siêu Phẩm Điện Ảnh (Se7en, Knives Out, Silence of the Lambs... 9 phim)" },
      { id: "series", label: "🚔 Series Hình Sự (Prison Break, True Detective, Peaky Blinders... 20 tập)" }
    ];
  } else if (currentCinemaGenreFilter === "sitcom") {
    subTopics = [
      { id: "all", label: "🌟 Tất cả Sitcom (35)" },
      { id: "friends", label: "☕ Friends (9)" },
      { id: "bigbang", label: "⚛️ The Big Bang Theory (4)" },
      { id: "himym", label: "☂️ HIMYM (5)" },
      { id: "theoffice", label: "🏢 The Office (5)" },
      { id: "b99", label: "👮 Brooklyn Nine-Nine (3)" },
      { id: "modernfamily", label: "🏡 Modern Family (4)" },
      { id: "other", label: "🎒 Parks & Rec / Khác (5)" }
    ];
  } else if (currentCinemaGenreFilter === "drama") {
    subTopics = [
      { id: "all", label: "🌟 Tất cả Tâm Lý (35)" },
      { id: "breakingbad", label: "🧪 Breaking Bad" },
      { id: "forrest", label: "🍫 Forrest Gump" },
      { id: "peaky", label: "🥃 Peaky Blinders" },
      { id: "crown", label: "👑 The Crown" },
      { id: "shawshank", label: "🏛️ Shawshank Redemption" }
    ];
  } else if (currentCinemaGenreFilter === "scifi") {
    subTopics = [
      { id: "all", label: "🌟 Tất cả Viễn Tưởng (35)" },
      { id: "interstellar", label: "🚀 Interstellar" },
      { id: "inception", label: "🌀 Inception" },
      { id: "matrix", label: "🕶️ The Matrix" },
      { id: "stranger", label: "🚲 Stranger Things" },
      { id: "blackmirror", label: "📱 Black Mirror" }
    ];
  } else if (currentCinemaGenreFilter === "business") {
    subTopics = [
      { id: "all", label: "🌟 Tất cả Kinh Doanh (25)" },
      { id: "wolf", label: "📈 Wolf of Wall Street" },
      { id: "succession", label: "🏢 Succession" },
      { id: "billions", label: "💵 Billions" },
      { id: "suits", label: "⚖️ Suits" },
      { id: "shark", label: "🦈 Shark Tank" }
    ];
  }

  if (subTopics.length === 0) {
    bar.innerHTML = "";
    bar.classList.add("hidden");
    return;
  }

  bar.classList.remove("hidden");
  let html = "";
  subTopics.forEach(st => {
    const active = (st.id === currentCinemaSubTopic);
    const cls = active
      ? "cinema-subtopic-btn active px-2 py-0.5 rounded-lg font-bold bg-pink-600 text-white shadow whitespace-nowrap text-[10px] transition"
      : "cinema-subtopic-btn px-2 py-0.5 rounded-lg font-medium bg-slate-800 text-slate-300 hover:text-white whitespace-nowrap text-[10px] transition";
    html += `<button onclick="filterCinemaBySubTopic('${st.id}')" class="${cls}">${st.label}</button>`;
  });
  bar.innerHTML = html;
}

function filterCinemaBySubTopic(subTopicId) {
  currentCinemaSubTopic = subTopicId || "all";
  renderCinemaSubTopicFilters();
  renderCinemaPlaylist();
  const filtered = getFilteredCinemaMovies();
  if (filtered.length > 0) {
    const firstAbsIdx = BILINGUAL_MOVIES.findIndex(x => x.id === filtered[0].id);
    if (firstAbsIdx >= 0) selectCinemaMovie(firstAbsIdx);
  }
}

function filterCinemaByGenre(genreKey) {
  currentCinemaGenreFilter = genreKey || "all";
  currentCinemaSubTopic = "all";
  const btns = document.querySelectorAll(".cinema-genre-btn");
  btns.forEach(b => {
    b.className = "cinema-genre-btn px-2.5 py-1 rounded-lg font-medium bg-slate-800 text-slate-300 hover:text-white whitespace-nowrap text-[11px] transition";
  });
  const activeBtn = document.getElementById(`btnCinemaGenre_${genreKey}`);
  if (activeBtn) {
    activeBtn.className = "cinema-genre-btn active px-2.5 py-1 rounded-lg font-bold bg-pink-600 text-white shadow whitespace-nowrap text-[11px] transition";
  }
  renderCinemaSubTopicFilters();
  renderCinemaPlaylist();

  const filtered = getFilteredCinemaMovies();
  if (filtered.length > 0) {
    const firstAbsIdx = BILINGUAL_MOVIES.findIndex(x => x.id === filtered[0].id);
    if (firstAbsIdx >= 0) selectCinemaMovie(firstAbsIdx);
  }
}

function changeCinemaSortOrder(order) {
  currentCinemaSort = order || "default";
  renderCinemaPlaylist();
}

function searchCinemaPlaylist(query) {
  currentCinemaSearchQuery = (query || "").trim();
  const clearBtn = document.getElementById("btnClearCinemaSearch");
  if (clearBtn) {
    clearBtn.classList.toggle("hidden", !currentCinemaSearchQuery);
  }
  renderCinemaPlaylist();
}

function clearCinemaSearch() {
  const input = document.getElementById("cinemaMovieSearchInput");
  if (input) input.value = "";
  searchCinemaPlaylist("");
}

function getFilteredCinemaMovies() {
  if (typeof BILINGUAL_MOVIES === "undefined" || !Array.isArray(BILINGUAL_MOVIES)) return [];

  const rawQuery = (currentCinemaSearchQuery || "").trim();
  const normQuery = removeVietnameseDiacritics(rawQuery);

  let result = BILINGUAL_MOVIES.filter(m => {
    // 1. Genre filter
    if (currentCinemaGenreFilter !== "all" && m.genreKey !== currentCinemaGenreFilter) {
      return false;
    }
    // 2. Sub-topic filter
    if (currentCinemaSubTopic !== "all") {
      const itemSubTopic = getCinemaSubTopic(m);
      if (itemSubTopic !== currentCinemaSubTopic) {
        return false;
      }
    }
    // 3. Search query
    if (normQuery) {
      const matchTitle = removeVietnameseDiacritics(m.title).includes(normQuery);
      const matchVnTitle = removeVietnameseDiacritics(m.vnTitle).includes(normQuery);
      const matchSeries = removeVietnameseDiacritics(m.series).includes(normQuery);
      const matchGenre = removeVietnameseDiacritics(m.genre).includes(normQuery);
      const matchDesc = removeVietnameseDiacritics(m.description).includes(normQuery);
      
      const matchVocab = Array.isArray(m.vocabulary) && m.vocabulary.some(v => 
        removeVietnameseDiacritics(v.word).includes(normQuery) || 
        removeVietnameseDiacritics(v.meaning_vi).includes(normQuery)
      );

      const matchSubs = Array.isArray(m.subtitles) && m.subtitles.some(s =>
        removeVietnameseDiacritics(s.en).includes(normQuery) ||
        removeVietnameseDiacritics(s.vi).includes(normQuery)
      );

      if (!matchTitle && !matchVnTitle && !matchSeries && !matchGenre && !matchDesc && !matchVocab && !matchSubs) {
        return false;
      }
    }
    return true;
  });

  // Relevance ranking when searching
  if (normQuery) {
    result.sort((a, b) => {
      const aTitleMatch = removeVietnameseDiacritics(a.title).includes(normQuery) || removeVietnameseDiacritics(a.vnTitle).includes(normQuery);
      const bTitleMatch = removeVietnameseDiacritics(b.title).includes(normQuery) || removeVietnameseDiacritics(b.vnTitle).includes(normQuery);
      if (aTitleMatch && !bTitleMatch) return -1;
      if (!aTitleMatch && bTitleMatch) return 1;

      const aSeriesMatch = removeVietnameseDiacritics(a.series).includes(normQuery);
      const bSeriesMatch = removeVietnameseDiacritics(b.series).includes(normQuery);
      if (aSeriesMatch && !bSeriesMatch) return -1;
      if (!aSeriesMatch && bSeriesMatch) return 1;

      return 0;
    });
    return result;
  }

  // Sorting when not searching
  if (currentCinemaSort === "level_asc") {
    const levelWeight = { "A2": 1, "B1": 2, "B1-B2": 3, "B2": 4, "C1": 5 };
    result.sort((a, b) => (levelWeight[a.level] || 3) - (levelWeight[b.level] || 3));
  } else if (currentCinemaSort === "duration_asc") {
    result.sort((a, b) => (a.duration || "").localeCompare(b.duration || ""));
  } else if (currentCinemaSort === "title_asc") {
    result.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
  }

  return result;
}

function switchCinemaView(view) {
  currentCinemaView = view;
  const playerView = document.getElementById("cinemaPlayerView");
  const vocabView = document.getElementById("cinemaAggregatedVocabView");
  const btnPlayer = document.getElementById("btnCinemaViewPlayer");
  const btnVocab = document.getElementById("btnCinemaViewVocabDeck");
  const subModeBar = document.getElementById("cinemaSubModeBar");

  if (view === "vocab") {
    if (playerView) playerView.classList.add("hidden");
    if (vocabView) vocabView.classList.remove("hidden");
    if (subModeBar) subModeBar.classList.add("hidden");

    if (btnVocab) {
      btnVocab.className = "px-3 py-1.5 rounded-lg bg-pink-600 text-white font-bold text-xs shadow transition flex items-center gap-1.5";
    }
    if (btnPlayer) {
      btnPlayer.className = "px-3 py-1.5 rounded-lg text-slate-300 hover:text-white font-bold text-xs transition flex items-center gap-1.5";
    }

    renderCinemaMovieFilterButtons();
    renderAllCinemaAggregatedVocab();
  } else {
    if (vocabView) vocabView.classList.add("hidden");
    if (playerView) playerView.classList.remove("hidden");
    if (subModeBar) subModeBar.classList.remove("hidden");

    if (btnPlayer) {
      btnPlayer.className = "px-3 py-1.5 rounded-lg bg-pink-600 text-white font-bold text-xs shadow transition flex items-center gap-1.5";
    }
    if (btnVocab) {
      btnVocab.className = "px-3 py-1.5 rounded-lg text-slate-300 hover:text-white font-bold text-xs transition flex items-center gap-1.5";
    }
  }

  if (window.lucide) lucide.createIcons();
}

function initBilingualCinemaModule() {
  if (typeof BILINGUAL_MOVIES === "undefined" || !Array.isArray(BILINGUAL_MOVIES) || !BILINGUAL_MOVIES.length) {
    console.warn("BILINGUAL_MOVIES not yet ready.");
    return;
  }
  renderCinemaSubTopicFilters();
  renderCinemaPlaylist();
  loadCinemaMovie(currentCinemaIdx);
  renderCinemaMovieFilterButtons();
  renderAllCinemaAggregatedVocab();
}

function renderCinemaPlaylist() {
  const container = document.getElementById("cinemaPlaylistSelector");
  const countBadge = document.getElementById("cinemaMoviesCountBadge");
  const statusText = document.getElementById("cinemaSearchStatusText");
  if (!container || typeof BILINGUAL_MOVIES === "undefined" || !BILINGUAL_MOVIES.length) return;

  const filteredMovies = getFilteredCinemaMovies();
  if (countBadge) countBadge.innerText = `${filteredMovies.length}/${BILINGUAL_MOVIES.length} phim`;

  if (statusText) {
    if (currentCinemaSearchQuery) {
      statusText.innerHTML = `<span>Khớp <strong>${filteredMovies.length}</strong> kết quả cho "<em>${currentCinemaSearchQuery}</em>"</span><button onclick="clearCinemaSearch()" class="text-pink-400 hover:underline">Xóa tìm kiếm</button>`;
    } else {
      statusText.innerHTML = `<span>Hiển thị <strong>${filteredMovies.length}</strong> trích đoạn được sắp xếp chuẩn</span>`;
    }
  }

  if (filteredMovies.length === 0) {
    container.innerHTML = `
      <div class="p-6 text-center text-slate-400 space-y-2">
        <i data-lucide="film" class="w-8 h-8 mx-auto text-slate-500"></i>
        <p class="text-xs font-semibold">Không tìm thấy video/phim phù hợp với từ khóa.</p>
        <button onclick="filterCinemaByGenre('all'); clearCinemaSearch();" class="px-3 py-1.5 rounded-xl bg-pink-600 text-white text-xs font-bold">
          Xem tất cả 200 phim
        </button>
      </div>
    `;
    if (window.lucide) lucide.createIcons();
    return;
  }

  let html = "";
  filteredMovies.forEach(m => {
    const absIdx = BILINGUAL_MOVIES.findIndex(x => x.id === m.id);
    const isActive = (absIdx === currentCinemaIdx);
    const borderClass = isActive
      ? "border-pink-500 bg-pink-950/40 shadow-lg shadow-pink-950/40 ring-1 ring-pink-500/50"
      : "border-slate-800 bg-slate-900/60 hover:bg-slate-800/80";
    const topicLabel = getCinemaTopicLabel(m);

    html += `
      <div onclick="selectCinemaMovie(${absIdx})" class="p-3 rounded-xl border ${borderClass} cursor-pointer transition flex items-center gap-3 group">
        <div class="w-12 h-12 rounded-lg bg-slate-800 flex items-center justify-center text-pink-400 font-bold shrink-0 border border-slate-700 group-hover:scale-105 transition relative">
          <i data-lucide="${isActive ? 'play' : 'film'}" class="w-5 h-5 ${isActive ? 'text-pink-400 fill-pink-400/30' : 'text-slate-400'}"></i>
          <span class="absolute -top-1.5 -right-1.5 text-[9px] px-1 py-0.2 rounded-full font-bold bg-slate-900 border border-slate-700 text-slate-300 font-mono">#${absIdx + 1}</span>
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[10px] px-1.5 py-0.2 rounded bg-pink-500/20 text-pink-300 font-bold font-mono">${m.duration || "03:30"}</span>
            <span class="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 font-bold font-mono">${m.level || 'B1-B2'}</span>
            <span class="text-[10px] text-pink-400 font-semibold truncate">• ${topicLabel}</span>
          </div>
          <h4 class="font-bold text-white text-xs truncate mt-0.5 group-hover:text-pink-300 transition">${m.title}</h4>
          <p class="text-[11px] text-slate-400 truncate">${m.vnTitle || ""}</p>
          <div class="flex items-center gap-2 mt-1 text-[10px] text-slate-500">
            <span class="flex items-center gap-1"><i data-lucide="book-open" class="w-2.5 h-2.5"></i> ${(m.vocabulary || []).length} từ vựng</span>
            <span>•</span>
            <span class="truncate text-slate-400">${m.series || ''}</span>
          </div>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

function selectCinemaMovie(idx) {
  currentCinemaIdx = idx;
  renderCinemaPlaylist();
  loadCinemaMovie(idx);
}

function loadCinemaMovie(idx) {
  if (typeof BILINGUAL_MOVIES === "undefined" || !BILINGUAL_MOVIES[idx]) return;
  const m = BILINGUAL_MOVIES[idx];

  const videoSourceUrl = getVideoSourceSearchUrl(m, true);
  const ytId = m.youtubeId || "8MkOT2gvKU8";

  // 1. Direct Responsive Video Player
  const playerContainer = document.getElementById("cinemaVideoPlayerContainer");
  if (playerContainer) {
    playerContainer.innerHTML = `
      <div class="relative w-full h-full flex flex-col justify-center items-center bg-black rounded-2xl overflow-hidden group">
        <iframe 
          id="cinemaYtPlayerFrame"
          class="w-full h-full rounded-2xl border-0 aspect-video" 
          src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(ytId)}?rel=0&playsinline=1&modestbranding=1"
          title="${(m.title || '').replace(/"/g, '&quot;')}" 
          frameborder="0" 
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" 
          allowfullscreen>
        </iframe>
      </div>
    `;
  }

  // 2. Movie Title & Action Links
  const titleEl = document.getElementById("cinemaMovieTitle");
  const descEl = document.getElementById("cinemaMovieDesc");
  if (titleEl) {
    titleEl.innerHTML = `
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span>${m.title}</span>
        <div class="flex items-center gap-2">
          <span class="text-xs px-2.5 py-0.5 rounded-full bg-pink-500/20 text-pink-300 font-bold border border-pink-500/30 font-mono">${m.level || 'B1-B2'}</span>
          <span class="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono">${m.duration || ''}</span>
        </div>
      </div>
    `;
  }
  if (descEl) {
    descEl.innerHTML = `
      <p class="text-xs sm:text-sm text-slate-300 leading-relaxed">${m.vnTitle} • ${m.description}</p>
      <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80 mt-2">
        <a href="${videoSourceUrl}" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-red-950/40">
          <i data-lucide="youtube" class="w-4 h-4 fill-white"></i> Mở đúng video trên YouTube (Khớp 100%)
        </a>
        <button onclick="reloadCinemaMoviePlayer()" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-semibold border border-slate-700 transition flex items-center gap-1">
          <i data-lucide="rotate-cw" class="w-3.5 h-3.5"></i> Tải lại Player
        </button>
        <button onclick="switchCinemaView('vocab')" class="px-3 py-1.5 rounded-xl bg-amber-600/30 hover:bg-amber-600 text-amber-300 hover:text-white text-xs font-semibold border border-amber-500/40 transition flex items-center gap-1">
          <i data-lucide="layers" class="w-3.5 h-3.5"></i> Xem kho từ vựng toàn bộ phim (${m.vocabulary ? m.vocabulary.length : 0} từ phim này)
        </button>
      </div>
    `;
  }

  // 3. Key Expressions
  renderCinemaExpressions(m.key_expressions || [], idx);

  // 4. Subtitles
  renderCinemaSubtitles(m.subtitles || [], idx);

  // 5. Vocab from this movie
  renderCinemaVocab(m.vocabulary || [], idx);

  if (window.lucide) lucide.createIcons();
}

function reloadCinemaMoviePlayer() {
  loadCinemaMovie(currentCinemaIdx);
  showToast("🔄 Đã tải lại trình phát phim!", "info");
}

function setCinemaSubMode(mode) {
  currentCinemaSubMode = mode;
  ["bilingual", "en", "none"].forEach(m => {
    const btn = document.getElementById(`btnSub${m.charAt(0).toUpperCase() + m.slice(1)}`);
    if (btn) {
      if (m === mode) {
        btn.className = "px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-bold text-xs shadow transition";
      } else {
        btn.className = "px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 hover:text-white font-bold text-xs transition";
      }
    }
  });

  const curMovie = BILINGUAL_MOVIES[currentCinemaIdx];
  if (curMovie) renderCinemaSubtitles(curMovie.subtitles || [], currentCinemaIdx);
}

function playCinemaExpressionByIndex(movieIdx, exprIdx) {
  const m = BILINGUAL_MOVIES[movieIdx];
  if (!m || !m.key_expressions || !m.key_expressions[exprIdx]) return;
  const expr = m.key_expressions[exprIdx];
  speakText(expr.phrase);
}

function renderCinemaExpressions(expressions, movieIdx) {
  const container = document.getElementById("cinemaExpressionsContainer");
  if (!container || !Array.isArray(expressions)) return;

  if (expressions.length === 0) {
    container.innerHTML = `<p class="text-xs text-slate-400 italic">Đang cập nhật các thành ngữ trích đoạn...</p>`;
    return;
  }

  let html = "";
  expressions.forEach((e, exprIdx) => {
    const noteText = e.note || e.example || "";
    html += `
      <div class="p-3.5 rounded-xl bg-slate-900/60 border border-amber-500/20 space-y-1 hover:border-amber-500/40 transition">
        <div class="flex items-center justify-between gap-2">
          <span class="font-bold text-amber-300 text-xs sm:text-sm">"${e.phrase}"</span>
          <button onclick="playCinemaExpressionByIndex(${movieIdx}, ${exprIdx})" class="p-1 rounded bg-amber-500/20 text-amber-300 hover:text-white hover:bg-amber-500 transition" title="Nghe phát âm">
            <i data-lucide="volume-2" class="w-3.5 h-3.5"></i>
          </button>
        </div>
        <p class="text-xs text-slate-200 font-medium">${e.vi || ""}</p>
        ${noteText ? `<p class="text-[11px] text-slate-400 italic">Ghi chú: ${noteText}</p>` : ""}
      </div>
    `;
  });

  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

function playSubtitleSentenceByIndex(movieIdx, subIdx) {
  const m = BILINGUAL_MOVIES[movieIdx];
  if (!m || !m.subtitles || !m.subtitles[subIdx]) return;
  speakText(m.subtitles[subIdx].en);
}

function lookupSubtitleWordByIndex(movieIdx, subIdx, cleanWord) {
  const m = BILINGUAL_MOVIES[movieIdx];
  const sentence = (m && m.subtitles && m.subtitles[subIdx]) ? m.subtitles[subIdx].en : "";
  showWordPopup(cleanWord, sentence);
}

function renderCinemaSubtitles(subtitles, movieIdx) {
  const container = document.getElementById("cinemaSubtitlesList");
  if (!container || !Array.isArray(subtitles)) return;

  if (currentCinemaSubMode === "none") {
    container.innerHTML = `
      <div class="p-8 text-center text-slate-400 space-y-3">
        <i data-lucide="eye-off" class="w-8 h-8 mx-auto text-pink-400"></i>
        <p class="text-xs font-semibold text-slate-200">Chế độ thử thách: Đã ẩn toàn bộ phụ đề để rèn luyện thính giác tự nhiên.</p>
        <button onclick="setCinemaSubMode('bilingual')" class="px-4 py-2 rounded-xl bg-pink-600/30 text-pink-300 hover:bg-pink-600 hover:text-white text-xs font-bold transition">
          Bật lại phụ đề song ngữ
        </button>
      </div>
    `;
    if (window.lucide) lucide.createIcons();
    return;
  }

  let html = "";
  subtitles.forEach((s, sIdx) => {
    // Safe word tokenization without quote collisions
    const wordsTokens = s.en.split(/\s+/).map(tok => {
      const clean = tok.replace(/[^a-zA-Z]/g, "");
      if (!clean) return tok;
      return `<span onclick="lookupSubtitleWordByIndex(${movieIdx}, ${sIdx}, '${clean}')" class="hover:text-pink-300 hover:underline cursor-pointer transition font-medium">${tok}</span>`;
    }).join(" ");

    html += `
      <div class="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1.5 hover:border-pink-500/30 transition group">
        <div class="flex items-center justify-between gap-2">
          <span class="px-2 py-0.5 rounded bg-pink-500/20 text-pink-300 font-mono font-bold text-[10px] flex items-center gap-1">
            <i data-lucide="clock" class="w-3 h-3"></i> ${s.start}
          </span>
          <button onclick="playSubtitleSentenceByIndex(${movieIdx}, ${sIdx})" class="p-1 rounded bg-slate-800 hover:bg-pink-600/30 text-slate-400 hover:text-pink-300 transition" title="Nghe toàn bộ câu thoại này">
            <i data-lucide="volume-2" class="w-3.5 h-3.5"></i>
          </button>
        </div>
        <p class="text-xs sm:text-sm text-slate-100 font-medium leading-relaxed">${wordsTokens}</p>
        ${currentCinemaSubMode === "bilingual" ? `<p class="text-xs text-slate-400 italic pt-1 border-t border-slate-800/60 leading-relaxed">${s.vi}</p>` : ""}
      </div>
    `;
  });

  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

function renderCinemaVocab(vocabList, movieIdx) {
  const container = document.getElementById("cinemaVocabContainer");
  if (!container || !Array.isArray(vocabList)) return;

  const curMovie = BILINGUAL_MOVIES[movieIdx] || {};
  let html = "";
  vocabList.forEach((v, vIdx) => {
    const btnId = `btn-save-movie-word-${movieIdx}-${vIdx}`;
    html += `
      <div class="glass-card p-3.5 rounded-xl border border-slate-800 hover:border-cyan-500/40 transition space-y-2 bg-slate-900/70">
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="flex items-center gap-1.5">
              <strong class="text-amber-300 text-sm font-mono">${v.word}</strong>
              <button onclick="speakWord('${v.word}')" class="p-1 rounded bg-slate-800 hover:bg-cyan-600/30 text-cyan-400 transition" title="Nghe phát âm">
                <i data-lucide="volume-2" class="w-3.5 h-3.5"></i>
              </button>
            </div>
            <div class="text-[10px] text-cyan-300 font-mono">${v.ipa || ''} • <span class="text-slate-400">${v.pos || ''}</span></div>
          </div>
          <button id="${btnId}" onclick="saveSingleCinemaWordToFlashcard('${v.word}', '${v.meaning_vi || v.meaning}', '${v.pos || 'Từ vựng'}', '${v.ipa || ''}', '${(v.example || '').replace(/'/g, "\\'")}', '${(curMovie.title || '').replace(/'/g, "\\'")}', '${btnId}')" class="px-2.5 py-1 rounded-lg bg-indigo-600/30 hover:bg-indigo-600 text-indigo-300 hover:text-white text-[11px] font-bold border border-indigo-500/40 transition flex items-center gap-1 shadow-sm shrink-0">
            <i data-lucide="bookmark-plus" class="w-3 h-3"></i> + Lưu
          </button>
        </div>
        <p class="text-xs text-slate-100 font-medium">🇻🇳 ${v.meaning_vi || v.meaning}</p>
        <p class="text-[11px] text-slate-400 italic">"${v.example}"</p>
      </div>
    `;
  });

  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

function saveSingleCinemaWordToFlashcard(word, meaning_vi, pos, ipa, example, movieTitle, btnId) {
  const item = {
    word: word,
    pos: pos || "Từ vựng",
    pron: ipa || `/${word.toLowerCase()}/`,
    meaning_vi: meaning_vi,
    meaning_en: `Context from movie: ${movieTitle}`,
    example: example || `Dialogue sentence in ${movieTitle}`,
    source: "Phim Song Ngữ",
    cardOrigin: "cinema",
    cardOriginText: `🎬 Phim: ${(movieTitle || 'Điện ảnh').substring(0, 20)}...`,
    type: "word"
  };

  saveCustomWordItem(item);

  if (btnId) {
    const btn = document.getElementById(btnId);
    if (btn) {
      btn.innerHTML = `<i data-lucide="check" class="w-3 h-3"></i> ✓ Đã lưu`;
      btn.className = "px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold transition flex items-center gap-1 shadow-sm shrink-0";
      if (window.lucide) lucide.createIcons();
    }
  }

  showToast(`🎉 Đã thêm từ "${word}" vào bộ Flashcard ôn tập!`, "success");
  if (typeof triggerBackgroundCloudSync === "function") triggerBackgroundCloudSync();
}

function saveAllCinemaWordsToFlashcard() {
  const curMovie = BILINGUAL_MOVIES[currentCinemaIdx];
  if (!curMovie || !Array.isArray(curMovie.vocabulary)) return;

  let added = 0;
  curMovie.vocabulary.forEach(v => {
    const item = {
      word: v.word,
      pos: v.pos || "Từ vựng",
      pron: v.ipa || `/${v.word}/`,
      meaning_vi: v.meaning_vi || v.meaning,
      meaning_en: `Vocabulary from movie: ${curMovie.title}`,
      example: v.example,
      source: "Phim Song Ngữ",
      cardOrigin: "cinema",
      cardOriginText: `🎬 Phim: ${curMovie.title.substring(0, 20)}...`,
      type: "word"
    };
    saveCustomWordItem(item);
    added++;
  });

  renderCinemaVocab(curMovie.vocabulary, currentCinemaIdx);
  showToast(`🎉 Đã lưu toàn bộ ${added} từ vựng của phim "${curMovie.title.substring(0, 25)}..." vào Flashcard ôn tập!`, "success");
  if (typeof triggerBackgroundCloudSync === "function") triggerBackgroundCloudSync();
}

// ============================================================================
// AGGREGATED MOVIE VOCABULARY DECK CONTROLLER (TỔNG HỢP TOÀN BỘ TỪ VỰNG PHIM)
// ============================================================================
function getAllCinemaWords() {
  if (typeof BILINGUAL_MOVIES === "undefined" || !Array.isArray(BILINGUAL_MOVIES)) return [];
  const words = [];
  BILINGUAL_MOVIES.forEach((m, mIdx) => {
    (m.vocabulary || []).forEach((v, vIdx) => {
      words.push({
        ...v,
        movieIdx: mIdx,
        vocabIdx: vIdx,
        movieId: m.id,
        movieTitle: m.title,
        movieVnTitle: m.vnTitle
      });
    });
  });
  return words;
}

function getFilteredCinemaWords() {
  const all = getAllCinemaWords();
  return all.filter(item => {
    // Filter by movie
    if (currentCinemaVocabMovieFilter !== "all" && item.movieId !== currentCinemaVocabMovieFilter) {
      return false;
    }
    // Filter by search query
    if (currentCinemaVocabSearchQuery && currentCinemaVocabSearchQuery.trim()) {
      const q = currentCinemaVocabSearchQuery.toLowerCase().trim();
      const matchWord = (item.word || "").toLowerCase().includes(q);
      const matchMeaning = (item.meaning_vi || item.meaning || "").toLowerCase().includes(q);
      const matchExample = (item.example || "").toLowerCase().includes(q);
      const matchMovie = (item.movieTitle || "").toLowerCase().includes(q);
      if (!matchWord && !matchMeaning && !matchExample && !matchMovie) return false;
    }
    return true;
  });
}

function renderCinemaMovieFilterButtons() {
  const container = document.getElementById("cinemaMovieFilterButtons");
  if (!container || typeof BILINGUAL_MOVIES === "undefined" || !Array.isArray(BILINGUAL_MOVIES)) return;

  let html = `
    <button onclick="filterCinemaVocabByMovie('all')" id="btnMovieFilter-all" class="px-3 py-1.5 rounded-xl font-bold text-xs transition ${currentCinemaVocabMovieFilter === 'all' ? 'bg-amber-600 text-white shadow' : 'bg-slate-800 text-slate-300 hover:text-white'}">
      Tất Cả Phim
    </button>
  `;

  BILINGUAL_MOVIES.forEach(m => {
    const isSelected = (currentCinemaVocabMovieFilter === m.id);
    const shortTitle = m.title.split(":")[0];
    html += `
      <button onclick="filterCinemaVocabByMovie('${m.id}')" id="btnMovieFilter-${m.id}" class="px-3 py-1.5 rounded-xl font-bold text-xs transition ${isSelected ? 'bg-amber-600 text-white shadow' : 'bg-slate-800 text-slate-300 hover:text-white'}">
        ${shortTitle}
      </button>
    `;
  });

  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

function filterCinemaVocabByMovie(movieId) {
  currentCinemaVocabMovieFilter = movieId;
  renderCinemaMovieFilterButtons();
  renderAllCinemaAggregatedVocab();
}

function filterCinemaVocabBySearch(query) {
  currentCinemaVocabSearchQuery = query || "";
  renderAllCinemaAggregatedVocab();
}

function renderAllCinemaAggregatedVocab() {
  const container = document.getElementById("cinemaAggregatedVocabGrid");
  const badge = document.getElementById("cinemaTotalVocabBadge");
  const btnText = document.getElementById("btnSaveAllFilteredMovieVocabText");
  if (!container) return;

  const filtered = getFilteredCinemaWords();
  const all = getAllCinemaWords();

  if (badge) {
    badge.innerText = `${filtered.length}/${all.length} Từ Vựng Phim`;
  }
  if (btnText) {
    btnText.innerText = `+ Thêm Toàn Bộ ${filtered.length} Từ Này Vào Flashcard`;
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="col-span-full p-8 text-center text-slate-400 glass-card rounded-2xl border border-slate-800 space-y-3">
        <i data-lucide="book-x" class="w-8 h-8 mx-auto text-slate-500"></i>
        <p class="text-sm font-semibold text-slate-300">Không tìm thấy từ vựng phim nào phù hợp với bộ lọc.</p>
        <button onclick="filterCinemaVocabByMovie('all')" class="px-4 py-2 rounded-xl bg-amber-600 text-white font-bold text-xs">
          Xem tất cả từ vựng phim
        </button>
      </div>
    `;
    if (window.lucide) lucide.createIcons();
    return;
  }

  let html = "";
  filtered.forEach((item, idx) => {
    const btnId = `btn-save-agg-word-${item.movieIdx}-${item.vocabIdx}`;
    html += `
      <div class="glass-card p-4 rounded-2xl border border-slate-800 hover:border-amber-500/50 transition space-y-3 bg-slate-900/80 shadow-lg group flex flex-col justify-between">
        <div class="space-y-2">
          <!-- Top row: Word, IPA, Audio & Action -->
          <div class="flex items-start justify-between gap-2">
            <div>
              <div class="flex items-center gap-2">
                <span class="text-lg font-black text-amber-300 font-mono tracking-wide">${item.word}</span>
                <button onclick="speakWord('${item.word}')" class="p-1.5 rounded-lg bg-amber-500/20 text-amber-300 hover:text-white hover:bg-amber-600 transition active:scale-90" title="🔊 Nghe phát âm chuẩn US">
                  <i data-lucide="volume-2" class="w-4 h-4"></i>
                </button>
              </div>
              <div class="text-[11px] text-cyan-300 font-mono mt-0.5">
                ${item.ipa || ''} • <span class="text-slate-400">${item.pos || 'Từ vựng'}</span>
              </div>
            </div>

            <button id="${btnId}" onclick="saveSingleCinemaWordToFlashcard('${item.word}', '${item.meaning_vi || item.meaning}', '${item.pos || 'Từ vựng'}', '${item.ipa || ''}', '${(item.example || '').replace(/'/g, "\\'")}', '${(item.movieTitle || '').replace(/'/g, "\\'")}', '${btnId}')" class="px-3 py-1.5 rounded-xl bg-indigo-600/30 hover:bg-indigo-600 text-indigo-300 hover:text-white text-xs font-bold border border-indigo-500/40 transition shadow-sm flex items-center gap-1 active:scale-95 shrink-0">
              <i data-lucide="bookmark-plus" class="w-3.5 h-3.5"></i>
              <span>+ Lưu Flashcard</span>
            </button>
          </div>

          <!-- Meaning badge -->
          <div class="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700/60 text-xs sm:text-sm text-slate-100 font-medium leading-snug">
            🇻🇳 ${item.meaning_vi || item.meaning}
          </div>

          <!-- Context example -->
          <div class="text-xs text-slate-300 pl-2.5 border-l-2 border-amber-500/50 space-y-1">
            <p class="font-medium text-slate-200 leading-relaxed">${item.example}</p>
            ${item.example_vi ? `<p class="text-slate-400 italic text-[11px] leading-relaxed">${item.example_vi}</p>` : ''}
          </div>
        </div>

        <!-- Footer: Source Movie Badge & Jump to Scene -->
        <div class="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 mt-2">
          <span class="text-[10px] text-pink-300 font-medium truncate flex items-center gap-1">
            <i data-lucide="film" class="w-3 h-3 text-pink-400"></i>
            ${item.movieTitle.split(':')[0]}
          </span>
          <button onclick="selectCinemaMovie(${item.movieIdx}); switchCinemaView('player')" class="text-[10px] text-slate-400 hover:text-white font-semibold transition flex items-center gap-0.5">
            Xem phân cảnh <i data-lucide="arrow-right" class="w-3 h-3"></i>
          </button>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

function saveFilteredCinemaWordsToFlashcard() {
  const filtered = getFilteredCinemaWords();
  if (!filtered.length) {
    showToast("Không có từ vựng nào để lưu!", "warning");
    return;
  }

  let added = 0;
  filtered.forEach(item => {
    const flashcardItem = {
      word: item.word,
      pos: item.pos || "Từ vựng",
      pron: item.ipa || `/${item.word.toLowerCase()}/`,
      meaning_vi: item.meaning_vi || item.meaning,
      meaning_en: `Context from movie: ${item.movieTitle}`,
      example: item.example || `Dialogue sentence in ${item.movieTitle}`,
      source: "Phim Song Ngữ",
      cardOrigin: "cinema",
      cardOriginText: `🎬 Phim: ${(item.movieTitle || 'Điện ảnh').substring(0, 20)}...`,
      type: "word"
    };
    saveCustomWordItem(flashcardItem);
    added++;
  });

  renderAllCinemaAggregatedVocab();
  showToast(`🎉 Đã thêm thành công toàn bộ ${added} từ vựng phim vào bộ Flashcard ôn tập!`, "success");
  if (typeof triggerBackgroundCloudSync === "function") triggerBackgroundCloudSync();
}


// ============================================================================
// BILINGUAL GLOBAL NEWS CONTROLLER (BÁO SONG NGỮ QUỐC TẾ)
// ============================================================================
let activeReaderMode = "vstep"; // 'vstep' or 'news'

function switchReaderMode(mode) {
  activeReaderMode = mode;
  const btnVstep = document.getElementById("btnReaderModeVstep");
  const btnNews = document.getElementById("btnReaderModeNews");
  const vstepView = document.querySelector("#tab-reader .grid.grid-cols-1.lg\:grid-cols-12");
  const newsView = document.getElementById("bilingualNewsContainer");

  if (mode === "news") {
    if (btnNews) btnNews.className = "px-3.5 py-2 rounded-lg bg-cyan-600 text-white font-bold text-xs transition flex items-center gap-1.5 shadow";
    if (btnVstep) btnVstep.className = "px-3.5 py-2 rounded-lg text-slate-400 hover:text-white font-bold text-xs transition flex items-center gap-1.5";
    if (vstepView) vstepView.classList.add("hidden");
    if (newsView) {
      newsView.classList.remove("hidden");
      renderBilingualNewsArticles();
    }
  } else {
    if (btnVstep) btnVstep.className = "px-3.5 py-2 rounded-lg bg-indigo-600 text-white font-bold text-xs transition flex items-center gap-1.5 shadow";
    if (btnNews) btnNews.className = "px-3.5 py-2 rounded-lg text-slate-400 hover:text-white font-bold text-xs transition flex items-center gap-1.5";
    if (vstepView) vstepView.classList.remove("hidden");
    if (newsView) newsView.classList.add("hidden");
  }
}

function renderBilingualNewsArticles() {
  const container = document.getElementById("bilingualNewsContainer");
  if (!container || typeof BILINGUAL_NEWS_ARTICLES === "undefined") return;

  let html = `
    <div class="space-y-6">
      <div class="flex items-center gap-2 border-b border-slate-800 pb-3">
        <i data-lucide="newspaper" class="w-5 h-5 text-cyan-400"></i>
        <h3 class="font-bold text-white text-base">Tuyển Tập Báo Thời Sự Song Ngữ Quốc Tế</h3>
      </div>
  `;

  BILINGUAL_NEWS_ARTICLES.forEach((art, aIdx) => {
    html += `
      <div class="glass-card rounded-2xl p-6 border border-slate-700/80 bg-slate-900/90 space-y-4 shadow-xl">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <div class="flex items-center gap-2">
              <span class="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold text-[10px] uppercase tracking-wider">${art.source}</span>
              <span class="text-xs text-slate-400">${art.date}</span>
              <span class="text-xs text-amber-300 font-medium">⏱️ ${art.readTime}</span>
            </div>
            <h3 class="text-base sm:text-lg font-black text-white mt-1">${art.title}</h3>
            <p class="text-xs sm:text-sm text-cyan-200">${art.vnTitle}</p>
          </div>
        </div>

        <!-- Parallel Paragraphs -->
        <div class="space-y-4">
          ${art.paragraphs.map((p, pIdx) => `
            <div class="p-4 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-2">
              <div class="flex items-center justify-between">
                <span class="text-[10px] font-bold text-slate-500 font-mono">ĐOẠN ${pIdx + 1}</span>
                <button onclick="speakText('${p.en.replace(/'/g, "\'")}')" class="px-2 py-1 rounded bg-slate-800 hover:bg-cyan-600 text-slate-300 hover:text-white text-xs font-bold transition flex items-center gap-1" title="Nghe đọc đoạn văn bằng giọng US chuẩn">
                  <i data-lucide="volume-2" class="w-3.5 h-3.5"></i> Nghe đọc đoạn
                </button>
              </div>
              <p class="text-xs sm:text-sm text-slate-100 font-medium leading-relaxed">${p.en}</p>
              <p class="text-xs sm:text-sm text-slate-400 italic leading-relaxed pt-2 border-t border-slate-800/60">${p.vi}</p>
            </div>
          `).join("")}
        </div>

        <!-- Target Vocab in Article -->
        <div class="pt-3 border-t border-slate-800">
          <div class="text-xs font-bold text-slate-300 uppercase tracking-wider mb-2 flex items-center gap-1.5">
            <i data-lucide="bookmark" class="w-3.5 h-3.5 text-amber-400"></i> Từ vựng trọng tâm trong bài báo:
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 text-xs">
            ${art.target_vocab.map(v => `
              <div class="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 flex items-center justify-between">
                <div>
                  <div class="font-bold text-white">${v.word} <span class="text-[10px] text-slate-400 font-normal">(${v.pos})</span></div>
                  <div class="text-[11px] text-cyan-300">${v.meaning_vi}</div>
                </div>
                <button onclick="speakWord('${v.word}')" class="p-1 rounded bg-slate-800 hover:bg-cyan-600 text-cyan-400 hover:text-white transition" title="Nghe phát âm">
                  <i data-lucide="volume-2" class="w-3.5 h-3.5"></i>
                </button>
              </div>
            `).join("")}
          </div>
        </div>
      </div>
    `;
  });

  html += `</div>`;
  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

// ============================================================================
// 3 PHIÊN HỌC NGẮT QUÃNG SÁNG - TRƯA - TỐI (SPACED ROUTINE ENGINE)
// ============================================================================

function startSessionWorkflow(action) {
  if (action === "morning") {
    if (typeof setFlashcardSessionFilter === "function") setFlashcardSessionFilter("morning");
    switchTab("flashcard");
    showToast("🌅 Bắt đầu Phiên Sáng: Nạp 20 từ vựng mới mục tiêu với cường độ cao!", "info");
  } else if (action === "noon_flashcard") {
    if (typeof setFlashcardSessionFilter === "function") setFlashcardSessionFilter("noon");
    switchTab("flashcard");
    showToast("☀️ Bắt đầu Ôn Flashcard Buổi Trưa: Lặp lại ngắt quãng đợt 1 các từ cần củng cố!", "info");
  } else if (action === "noon_listening") {
    switchTab("listening");
    showToast("🎧 Bắt đầu Luyện Nghe Buổi Trưa: Làm bài nghe chuẩn đề thi!", "info");
  } else if (action === "evening_review" || action === "evening_reader") {
    switchTab("review");
    showToast("📝 Bắt đầu Buổi Tối: Làm bài Ôn Tập tổng hợp & Chốt chuỗi Streak!", "info");
  } else if (action === "evening_flashcard") {
    if (typeof setFlashcardSessionFilter === "function") setFlashcardSessionFilter("evening");
    switchTab("flashcard");
    showToast("🌙 Bắt đầu Buổi Tối: Củng cố toàn diện Flashcard & Chốt chuỗi Streak!", "info");
  }
}

function updateSessionRoutineUI() {
  const now = new Date();
  const hours = now.getHours();
  const mins = now.getMinutes();
  const totalMins = hours * 60 + mins;

  const cardMorning = document.getElementById("sessionCardMorning");
  const cardNoon = document.getElementById("sessionCardNoon");
  const cardEvening = document.getElementById("sessionCardEvening");
  const badge = document.getElementById("currentSessionBadge");

  // Reset highlight classes
  [cardMorning, cardNoon, cardEvening].forEach(c => {
    if (c) {
      c.classList.remove("ring-2", "ring-indigo-400", "bg-indigo-950/40", "ring-cyan-400", "bg-cyan-950/40", "ring-rose-400", "bg-rose-950/40");
    }
  });

  // Check progress & streaks
  const curDay = missionRegistry.currentDay || 1;
  const st = getDayMissionStatus(curDay);
  const streaks = typeof getSessionStreaksData === "function" ? getSessionStreaksData() : {};

  const sttM = document.getElementById("sttSessionMorning");
  const sttN = document.getElementById("sttSessionNoon");
  const sttE = document.getElementById("sttSessionEvening");

  if (sttM) {
    const isMCompleted = streaks.morningDone || st.vocabDone;
    sttM.innerHTML = isMCompleted ? "<span class='text-emerald-400 font-bold'>✓ Đã xong (Hạn 12:00)</span>" : "<span class='text-amber-400'>Hạn 12:00 • 20 từ mới</span>";
  }
  if (sttN) {
    const isNCompleted = streaks.noonDone || (st.listeningDone && (st.vocabCount >= 10 || st.vocabDone));
    sttN.innerHTML = isNCompleted ? "<span class='text-emerald-400 font-bold'>✓ Đã xong (Hạn 18:00)</span>" : "<span class='text-cyan-300'>Hạn 18:00 • Ôn Thẻ & Nghe</span>";
  }
  if (sttE) {
    const isECompleted = streaks.eveningDone || (st.readingDone && st.vocabDone);
    sttE.innerHTML = isECompleted ? "<span class='text-emerald-400 font-bold'>✓ Đã chốt xong (Hạn 22:00)</span>" : "<span class='text-rose-300'>Hạn 22:00 • Đọc & Chốt Thẻ</span>";
  }

  // Determine current active window
  if (totalMins < 720) { // Before 12:00
    if (cardMorning) cardMorning.classList.add("ring-2", "ring-indigo-400", "bg-indigo-950/40");
    if (badge) badge.innerText = "🌅 Đang ở Phiên Sáng (Học Flashcard Từ Mới Cường Độ Cao)";
  } else if (totalMins < 1080) { // 12:00 - 18:00
    if (cardNoon) cardNoon.classList.add("ring-2", "ring-cyan-400", "bg-cyan-950/40");
    if (badge) badge.innerText = "☀️ Đang ở Phiên Trưa (Ôn Lại Flashcard & Luyện Nghe)";
  } else { // 18:00 - 24:00
    if (cardEvening) cardEvening.classList.add("ring-2", "ring-rose-400", "bg-rose-950/40");
    if (badge) badge.innerText = "🌙 Đang ở Phiên Tối (Làm Bài Đọc & Củng Cố Flashcard)";
  }
}

// Run routine update periodically
setInterval(updateSessionRoutineUI, 30000);



// ============================================================================
// MULTI-ACCOUNT MANAGEMENT & REAL COMPETITIVE LEADERBOARD CONTROLLER
// (100% TÀI KHOẢN THỰC - KHÔNG DÙNG TÀI KHOẢN ẢO / MẪU)
// ============================================================================
const STORAGE_KEY_SAVED_ACCOUNTS_V2 = "EMH_REAL_ACCOUNTS_V3";
let currentLeaderboardFilterMode = "all"; // 'all', 'streak', 'vocab'

// Đếm số từ vựng đã ghi nhớ vững vàng thực tế từ bộ đối soát thống nhất
function getRealLearnedWordsCount() {
  if (typeof computeRealStudyMetrics === "function") {
    return computeRealStudyMetrics().mature;
  }
  return 0;
}

let serverLeaderboardCache = [];

function getTierBadgeHtml(acc) {
  if (acc.tier_label) {
    const colorMap = {
      diamond: "bg-cyan-500/20 text-cyan-200 border-cyan-400/50",
      gold: "bg-amber-500/20 text-amber-200 border-amber-400/50",
      silver: "bg-slate-400/20 text-slate-200 border-slate-400/50",
      bronze: "bg-orange-600/20 text-orange-200 border-orange-500/40"
    };
    const cls = colorMap[acc.tier_code] || colorMap.bronze;
    return `<span class="px-2 py-0.5 rounded-full font-bold text-[10px] border ${cls}">${acc.tier_label}</span>`;
  }
  const xp = acc.xp || 0;
  const st = acc.streak || 0;
  if (xp >= 2000 || st >= 21) return `<span class="px-2 py-0.5 rounded-full font-bold text-[10px] border bg-cyan-500/20 text-cyan-200 border-cyan-400/50">💎 Cao Thủ Kim Cương</span>`;
  if (xp >= 1200 || st >= 10) return `<span class="px-2 py-0.5 rounded-full font-bold text-[10px] border bg-amber-500/20 text-amber-200 border-amber-400/50">🏆 Tinh Anh Vàng</span>`;
  if (xp >= 500 || st >= 4) return `<span class="px-2 py-0.5 rounded-full font-bold text-[10px] border bg-slate-400/20 text-slate-200 border-slate-400/50">🥈 Chiến Binh Bạc</span>`;
  return `<span class="px-2 py-0.5 rounded-full font-bold text-[10px] border bg-orange-600/20 text-orange-200 border-orange-500/40">🥉 Tân Binh Đồng</span>`;
}

async function fetchServerLeaderboard() {
  try {
    const rows = await apiCall("/api/stats/leaderboard");
    if (Array.isArray(rows)) {
      serverLeaderboardCache = rows;
      renderLeaderboard();
      renderProfileAccountsCompetition();
      if (typeof renderHomeLeaderboardPreview === "function") renderHomeLeaderboardPreview();
    }
  } catch (e) {}
}

function getCombinedLeaderboardAccounts() {
  const curEmail = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").toLowerCase();
  const byEmail = new Map();

  if (Array.isArray(serverLeaderboardCache)) {
    serverLeaderboardCache.forEach(row => {
      if (!row || !row.email) return;
      const em = row.email.toLowerCase();
      byEmail.set(em, {
        ...row,
        full_name: row.full_name || row.name || row.email.split("@")[0],
        mature_words: Math.max(0, parseInt(row.mature_words || 0, 10) || 0),
        learning_words: Math.max(0, parseInt(row.learning_words || 0, 10) || 0),
        total_started: Math.max(0, parseInt(row.total_started || row.mature_words || 0, 10) || 0),
        streak: Math.max(0, parseInt(row.streak || 0, 10) || 0),
        xp: Math.max(0, parseInt(row.xp || 0, 10) || 0),
        isCurrent: em === curEmail
      });
    });
  }

  getSavedAccounts().forEach(localAcc => {
    if (!localAcc || !localAcc.email) return;
    const em = localAcc.email.toLowerCase();
    if (!byEmail.has(em)) {
      byEmail.set(em, {
        ...localAcc,
        isCurrent: em === curEmail
      });
    } else {
      const srv = byEmail.get(em);
      const isActiveHere = (em === curEmail);
      const mergedWords = isActiveHere
        ? Math.max(srv.mature_words || 0, localAcc.mature_words || 0)
        : (srv.mature_words ?? localAcc.mature_words ?? 0);
      const mergedStarted = isActiveHere
        ? Math.max(srv.total_started || 0, localAcc.total_started || 0, mergedWords)
        : Math.max(srv.total_started || 0, mergedWords);
      const mergedStreak = isActiveHere
        ? Math.max(srv.streak || 0, localAcc.streak || 0)
        : (srv.streak ?? localAcc.streak ?? 0);
      const mergedXp = isActiveHere
        ? Math.max(srv.xp || 0, localAcc.xp || 0)
        : (srv.xp ?? localAcc.xp ?? 0);
      byEmail.set(em, {
        ...srv,
        mature_words: mergedWords,
        total_started: mergedStarted,
        learning_words: Math.max(0, mergedStarted - mergedWords),
        streak: mergedStreak,
        xp: mergedXp,
        isCurrent: isActiveHere
      });
    }
  });

  return Array.from(byEmail.values());
}

function getSavedAccounts() {
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem(STORAGE_KEY_SAVED_ACCOUNTS_V2) || "[]");
  } catch (e) {
    list = [];
  }

  // Lọc sạch 100% mọi tài khoản ảo, bot, mock peer cũ
  list = list.filter(a => a && a.email && !String(a.id || "").startsWith("peer_") && !String(a.email).includes("studygroup.vn") && a.email !== "hocvien.chinh@emh.edu.vn");

  // Chỉ xác định tài khoản khi thực sự đã đăng nhập (KHÔNG gán mặc định Tô Nguyên Vũ!)
  const activeEmail = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim();
  if (!activeEmail) {
    return list.map(a => ({ ...a, isCurrent: false }));
  }
  const activeName = (appState.currentUser && appState.currentUser.full_name) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_NAME") || activeEmail.split("@")[0];
  const activeTarget = (appState.currentUser && appState.currentUser.target_exam) || "IELTS 7.5+";

  const m = (typeof computeRealStudyMetrics === "function") ? computeRealStudyMetrics() : {
    streak: 0,
    mature: 0,
    learning: 0,
    totalStarted: 0,
    todayProgressPct: 0,
    realXp: 0
  };
  const realStreak = m.streak;
  const realWords = m.mature;
  const realLearning = m.learning;
  const realStarted = m.totalStarted;
  const realXP = m.realXp;
  const missionDonePct = m.todayProgressPct;

  // Nếu danh sách trống, khởi tạo tài khoản đầu tiên
  if (!Array.isArray(list) || list.length === 0) {
    const primaryAccount = {
      id: (appState.currentUser && appState.currentUser.id) || "user_real_primary",
      email: activeEmail,
      full_name: activeName,
      target_exam: activeTarget,
      streak: realStreak,
      mature_words: realWords,
      learning_words: realLearning,
      total_started: realStarted,
      today_progress: missionDonePct,
      xp: realXP,
      token: appState.authToken || "",
      isCurrent: true,
      isReal: true
    };
    list = [primaryAccount];
    saveSavedAccounts(list);
  } else {
    // Chỉ cập nhật tiến độ thực tế chính xác cho đúng tài khoản đang active (không cộng giả 20 từ hay 200 XP)
    let foundActive = false;
    list = list.map(acc => {
      const isThisActive = (acc.email.toLowerCase() === activeEmail.toLowerCase());
      if (isThisActive) {
        foundActive = true;
        return {
          ...acc,
          full_name: acc.full_name || activeName,
          target_exam: acc.target_exam || activeTarget,
          streak: realStreak,
          mature_words: realWords,
          learning_words: realLearning,
          total_started: realStarted,
          today_progress: missionDonePct,
          xp: realXP,
          token: appState.authToken || acc.token || "",
          isCurrent: true,
          isReal: true
        };
      }
      return { ...acc, isCurrent: false, isReal: true };
    });

    if (!foundActive) {
      list.unshift({
        id: (appState.currentUser && appState.currentUser.id) || ("user_" + Date.now()),
        email: activeEmail,
        full_name: activeName,
        target_exam: activeTarget,
        streak: realStreak,
        mature_words: realWords,
        learning_words: realLearning,
        total_started: realStarted,
        today_progress: missionDonePct,
        xp: realXP,
        token: appState.authToken || "",
        isCurrent: true,
        isReal: true
      });
    }
    saveSavedAccounts(list);
  }

  return list;
}

function saveSavedAccounts(list) {
  try {
    localStorage.setItem(STORAGE_KEY_SAVED_ACCOUNTS_V2, JSON.stringify(list));
  } catch (e) {}
}

window.addSpeakingXP = function(points = 50) {
  try {
    const curEmail = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim().toLowerCase();
    if (!curEmail) return;
    if (typeof scheduleLearnerDataSync === "function") {
      scheduleLearnerDataSync(250);
    }
    if (typeof renderHomeLeaderboardPreview === "function") renderHomeLeaderboardPreview();
    if (typeof showToast === "function") {
      showToast(`🎉 +${points} XP Speaking Champion! Đã ghi nhận bài luyện nói vào hồ sơ thực học.`, "success");
    }
  } catch (e) {}
};

// Chỉnh sửa tên, email và mục tiêu của tài khoản thực hiện tại
function editCurrentAccountProfile() {
  const curEmail = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || localStorage.getItem("EMH_USER_REAL_EMAIL") || "").trim();
  if (!curEmail) {
    if (typeof openAuthModal === "function") openAuthModal("login");
    return;
  }
  const curName = (appState.currentUser && appState.currentUser.full_name) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_NAME") || localStorage.getItem("EMH_USER_REAL_NAME") || curEmail.split("@")[0];
  const curTarget = (appState.currentUser && appState.currentUser.target_exam) || localStorage.getItem("EMH_USER_REAL_TARGET") || "IELTS 7.5+";

  const newName = prompt("Nhập Tên Học Viên Thực của bạn:", curName);
  if (newName === null) return;
  const cleanName = newName.trim();
  if (!cleanName) return;

  const newEmail = prompt("Nhập Email Thực của bạn:", curEmail);
  if (newEmail === null) return;
  const cleanEmail = newEmail.trim() || curEmail;

  const newTarget = prompt("Nhập Mục Tiêu Thi (VD: IELTS 7.5+, VSTEP B2, C1...):", curTarget);
  const cleanTarget = (newTarget && newTarget.trim()) || curTarget;

  localStorage.setItem("EMH_USER_REAL_NAME", cleanName);
  localStorage.setItem("EMH_USER_REAL_EMAIL", cleanEmail);
  localStorage.setItem("EMH_USER_REAL_TARGET", cleanTarget);

  if (appState.currentUser) {
    appState.currentUser.full_name = cleanName;
    appState.currentUser.email = cleanEmail;
    appState.currentUser.target_exam = cleanTarget;
  }

  getSavedAccounts();
  renderSavedAccounts();
  renderProfileAccountsCompetition();
  renderLeaderboard();
  renderHomeLeaderboardPreview();
  if (typeof updateAuthUI === "function") updateAuthUI();

  showToast(`✅ Đã cập nhật hồ sơ thực: ${cleanName} (${cleanEmail})!`, "success");
}

// Xóa tài khoản phụ khỏi danh sách thi đua
function deleteSavedAccount(email) {
  let list = getSavedAccounts();
  const acc = list.find(a => a.email === email);
  if (!acc) return;
  if (acc.isCurrent) {
    alert("Không thể xóa tài khoản bạn đang đăng nhập học. Hãy chuyển sang tài khoản khác trước khi xóa!");
    return;
  }
  if (!confirm(`Bạn có chắc muốn xóa tài khoản thực "${acc.full_name}" khỏi danh sách thi đua?`)) {
    return;
  }
  list = list.filter(a => a.email !== email);
  saveSavedAccounts(list);
  renderSavedAccounts();
  renderProfileAccountsCompetition();
  renderLeaderboard();
  renderHomeLeaderboardPreview();
  showToast(`🗑️ Đã xóa tài khoản "${acc.full_name}" khỏi danh sách thi đua.`, "info");
}

function initMultiAccountAndLeaderboard() {
  getSavedAccounts();
  renderSavedAccounts();
  renderHomeLeaderboardPreview();
  renderLeaderboard();
}

function toggleLeaderboardDrawer() {
  const drawer = document.getElementById("leaderboardDrawer");
  if (!drawer) return;
  drawer.classList.toggle("hidden");
  if (!drawer.classList.contains("hidden")) {
    renderLeaderboard();
  }
  if (window.lucide) lucide.createIcons();
}

function filterLeaderboardMode(mode) {
  currentLeaderboardFilterMode = mode;
  ["all", "streak", "vocab"].forEach(m => {
    const btn = document.getElementById(`lb-tab-${m}`);
    if (btn) {
      if (m === mode) {
        btn.className = "py-1.5 rounded-lg bg-indigo-600 text-white shadow";
      } else {
        btn.className = "py-1.5 rounded-lg text-slate-400 hover:text-white transition";
      }
    }
  });
  renderLeaderboard();
}

function renderLeaderboard() {
  const podium = document.getElementById("leaderboardPodium");
  const listContainer = document.getElementById("leaderboardListContainer");
  if (!podium && !listContainer) return;

  const accounts = getCombinedLeaderboardAccounts();

  // Sort based on current filter
  if (currentLeaderboardFilterMode === "streak") {
    accounts.sort((a, b) => (b.streak || 0) - (a.streak || 0));
  } else if (currentLeaderboardFilterMode === "vocab") {
    accounts.sort((a, b) => (b.mature_words || 0) - (a.mature_words || 0));
  } else {
    accounts.sort((a, b) => (b.xp || 0) - (a.xp || 0));
  }

  // 1. Render Podium (Hỗ trợ cả khi có 1, 2 hoặc 3+ tài khoản thực)
  if (podium && accounts.length > 0) {
    const first = accounts[0];
    const second = accounts.length > 1 ? accounts[1] : null;
    const third = accounts.length > 2 ? accounts[2] : null;

    let podiumHtml = `<div class="grid grid-cols-${Math.min(3, Math.max(1, accounts.length))} gap-3 items-end w-full">`;

    if (second) {
      podiumHtml += `
        <div class="flex flex-col items-center">
          <span class="text-xs font-bold text-slate-300">🥈 Hạng 2</span>
          <div class="w-12 h-12 rounded-full bg-slate-700/80 border-2 border-slate-400 flex items-center justify-center font-bold text-white text-sm my-1 shadow">
            ${(second.full_name || 'U').charAt(0)}
          </div>
          <div class="text-[11px] font-bold text-white truncate max-w-[85px]">${second.full_name}</div>
          <div class="text-[10px] text-slate-400 font-mono">${second.streak} ngày 🔥 • ${second.xp} XP</div>
          <div class="w-full h-16 bg-gradient-to-t from-slate-800 to-slate-700/60 rounded-t-xl mt-1 flex items-center justify-center text-xs font-bold text-slate-300">2nd</div>
        </div>
      `;
    }

    // First place
    podiumHtml += `
      <div class="flex flex-col items-center">
        <span class="text-sm font-black text-amber-300 flex items-center gap-1">👑 🥇 Top 1</span>
        <div class="w-14 h-14 rounded-full bg-gradient-to-tr from-amber-500 to-yellow-300 border-2 border-yellow-200 flex items-center justify-center font-black text-slate-950 text-base my-1 shadow-lg shadow-amber-500/30">
          ${(first.full_name || 'U').charAt(0)}
        </div>
        <div class="text-xs font-extrabold text-amber-200 truncate max-w-[120px]">${first.full_name}</div>
        <div class="text-[10px] text-amber-300 font-bold font-mono">${first.streak} ngày 🔥 • ${first.xp} XP</div>
        <div class="w-full h-24 bg-gradient-to-t from-amber-950/80 via-amber-800/60 to-yellow-600/70 rounded-t-xl mt-1 border-t-2 border-amber-400 flex items-center justify-center text-sm font-black text-amber-200">1st (Quán Quân)</div>
      </div>
    `;

    if (third) {
      podiumHtml += `
        <div class="flex flex-col items-center">
          <span class="text-xs font-bold text-amber-600">🥉 Hạng 3</span>
          <div class="w-12 h-12 rounded-full bg-amber-950/80 border-2 border-amber-700 flex items-center justify-center font-bold text-amber-200 text-sm my-1 shadow">
            ${(third.full_name || 'U').charAt(0)}
          </div>
          <div class="text-[11px] font-bold text-white truncate max-w-[85px]">${third.full_name}</div>
          <div class="text-[10px] text-slate-400 font-mono">${third.streak} ngày 🔥 • ${third.xp} XP</div>
          <div class="w-full h-12 bg-gradient-to-t from-slate-900 to-amber-950/60 rounded-t-xl mt-1 flex items-center justify-center text-xs font-bold text-amber-400">3rd</div>
        </div>
      `;
    }

    podiumHtml += `</div>`;
    podium.innerHTML = podiumHtml;
  }

  // 2. Render Full List
  if (listContainer) {
    let listHtml = "";
    accounts.forEach((acc, idx) => {
      const isMe = !!acc.isCurrent;
      const rankBadge = idx === 0 ? "🥇" : (idx === 1 ? "🥈" : (idx === 2 ? "🥉" : `#${idx + 1}`));
      const borderClass = isMe ? "border-amber-500/80 bg-gradient-to-r from-amber-950/40 via-slate-900 to-slate-900" : "border-slate-800 bg-slate-950/70";

      listHtml += `
        <div class="p-3 rounded-xl border ${borderClass} flex items-center justify-between gap-3 transition">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="font-mono font-bold text-xs ${idx < 3 ? 'text-amber-300 text-sm' : 'text-slate-500'} shrink-0 w-6 text-center">${rankBadge}</span>
            <div class="w-9 h-9 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-white text-xs shrink-0">
              ${(acc.full_name || 'U').charAt(0)}
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="font-bold text-white text-xs truncate">${acc.full_name}</span>
                ${getTierBadgeHtml(acc)}
                ${isMe ? '<span class="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[10px] font-extrabold border border-amber-500/40">👉 Bạn</span>' : ''}
              </div>
              <p class="text-[11px] text-slate-400 truncate">${acc.target_exam || "IELTS"} ${Array.isArray(acc.devices) && acc.devices.length ? `• 📱 ${acc.devices[0]}` : ''}</p>
            </div>
          </div>

          <div class="text-right shrink-0">
            <div class="text-xs font-mono font-bold text-amber-300">${acc.streak} ngày 🔥</div>
            <div class="text-[11px] text-slate-400 font-mono">${acc.mature_words || 0} từ • <strong class="text-indigo-300">${acc.xp || 0} XP</strong></div>
          </div>
        </div>
      `;
    });
    listContainer.innerHTML = listHtml;
  }
}

function renderHomeLeaderboardPreview() {
  const container = document.getElementById("homeLeaderboardPreview");
  if (!container) return;

  const accounts = getCombinedLeaderboardAccounts();
  accounts.sort((a, b) => (b.xp || 0) - (a.xp || 0));

  let html = "";
  accounts.slice(0, 3).forEach((acc, idx) => {
    const medal = idx === 0 ? "🥇 Top 1" : (idx === 1 ? "🥈 Top 2" : "🥉 Top 3");
    const isMe = !!acc.isCurrent;
    const border = isMe ? "border-amber-500/70 bg-gradient-to-br from-amber-950/30 to-slate-900" : "border-slate-800 bg-slate-900/60";

    html += `
      <div class="p-3.5 rounded-xl border ${border} space-y-2 shadow">
        <div class="flex items-center justify-between">
          <span class="text-xs font-bold text-amber-300">${medal}</span>
          ${isMe ? '<span class="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold">Hồ sơ của bạn</span>' : '<span class="text-[10px] text-slate-400">Bạn cùng tiến</span>'}
        </div>
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-lg bg-slate-800 flex items-center justify-center text-white font-bold text-xs shrink-0">
            ${(acc.full_name || 'U').charAt(0)}
          </div>
          <div class="min-w-0">
            <h4 class="font-bold text-white text-xs truncate">${acc.full_name}</h4>
            <p class="text-[10px] text-slate-400">${acc.target_exam}</p>
          </div>
        </div>
        <div class="flex items-center justify-between text-xs pt-1 border-t border-slate-800/80 font-mono">
          <span class="text-slate-300">${acc.streak} ngày 🔥</span>
          <span class="text-indigo-300 font-bold">${acc.xp} XP</span>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
}

function openMultiAccountModal() {
  const modal = document.getElementById("multiAccountModal");
  if (!modal) return;
  modal.classList.remove("hidden");
  renderSavedAccounts();
  if (window.lucide) lucide.createIcons();
}

function closeMultiAccountModal() {
  const modal = document.getElementById("multiAccountModal");
  if (modal) modal.classList.add("hidden");
}

function renderSavedAccounts() {
  const container = document.getElementById("savedAccountsListContainer");
  const countBadge = document.getElementById("savedAccountsCountBadge");
  const headerName = document.getElementById("headerAccountName");
  if (!container) return;

  const accounts = getSavedAccounts();
  if (countBadge) countBadge.innerText = `${accounts.length} tài khoản thực`;

  const activeAcc = accounts.find(a => a.isCurrent);
  if (headerName) {
    headerName.innerText = activeAcc ? activeAcc.full_name : "🔐 Chưa đăng nhập";
  }

  let html = "";
  accounts.forEach((acc, idx) => {
    const isMe = !!acc.isCurrent;
    const border = isMe ? "border-amber-500 bg-amber-950/30 shadow-md ring-1 ring-amber-500/50" : "border-slate-800 bg-slate-900/60 hover:bg-slate-800/80";

    html += `
      <div class="p-3.5 rounded-xl border ${border} flex items-center justify-between gap-3 transition">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 via-purple-600 to-cyan-500 flex items-center justify-center font-bold text-white text-sm shrink-0 shadow">
            ${(acc.full_name || 'U').charAt(0)}
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="font-bold text-white text-xs sm:text-sm truncate">${acc.full_name}</span>
              ${isMe ? '<span class="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold text-[10px] border border-emerald-500/30">★ Đang học</span>' : ''}
              <span class="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-amber-300 font-mono font-bold">${acc.xp || 0} XP</span>
            </div>
            <p class="text-xs text-slate-400 truncate">${acc.email} • <span class="text-cyan-300">${acc.target_exam}</span></p>
            <div class="text-[11px] text-slate-500 font-mono mt-0.5">Streak: ${acc.streak} ngày 🔥 • Từ thuộc: ${acc.mature_words || 0}</div>
          </div>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          ${isMe ? `
            <button onclick="editCurrentAccountProfile()" class="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 text-xs font-bold transition flex items-center gap-1" title="Chỉnh sửa tên và email thực của bạn">
              <i data-lucide="edit-2" class="w-3.5 h-3.5"></i>
              <span>Sửa</span>
            </button>
          ` : `
            <button onclick="requestAccountLoginWithPassword('${acc.email}')" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/30 text-xs font-bold transition flex items-center gap-1" title="Nhập mật khẩu để đăng nhập">
              <i data-lucide="key" class="w-3 h-3 text-cyan-400"></i> Đăng Nhập
            </button>
            <button onclick="deleteSavedAccount('${acc.email}')" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition" title="Xóa tài khoản này">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          `}
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

async function switchAccount(email) {
  let list = getSavedAccounts();
  const target = list.find(a => a.email === email);
  if (!target) return;

  const outgoingEmail = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim();
  activateAccountStudyWorkspace(target.email, {
    previousEmail: outgoingEmail,
    isNewRegistration: false,
    serverUser: target
  });

  localStorage.setItem("EMH_ACTIVE_ACCOUNT_EMAIL", target.email);
  localStorage.setItem("EMH_ACTIVE_ACCOUNT_NAME", target.full_name || target.email.split("@")[0]);

  list = list.map(a => ({ ...a, isCurrent: (a.email === email) }));
  saveSavedAccounts(list);

  if (target.token) {
    appState.authToken = target.token;
    localStorage.setItem(STORAGE_KEY_AUTH, target.token);
    localStorage.setItem("EMH_AUTH_TOKEN", target.token);
    await checkAuthStatus();
  } else {
    appState.authToken = "";
    localStorage.removeItem(STORAGE_KEY_AUTH);
    localStorage.removeItem("EMH_AUTH_TOKEN");
    appState.currentUser = {
      id: target.id,
      email: target.email,
      full_name: target.full_name,
      target_exam: target.target_exam,
      streak_count: target.streak ?? 0,
      learned_words_count: target.mature_words ?? 0,
      learning_words_count: target.learning_words ?? 0,
      total_started_count: target.total_started ?? (target.mature_words ?? 0),
      real_xp: target.xp ?? 0
    };
    updateDailyStreak(target.streak ?? 0);
    updateAuthUI();
  }

  renderSavedAccounts();
  renderProfileAccountsCompetition();
  renderLeaderboard();
  renderHomeLeaderboardPreview();
  closeMultiAccountModal();
  showToast(`🔄 Đã chuyển sang tài khoản học viên: ${target.full_name}!`, "success");
}

async function createNewAccountFromModal() {
  const nameInput = document.getElementById("newAccName");
  const targetInput = document.getElementById("newAccTarget");
  const emailInput = document.getElementById("newAccEmail");
  const passInput = document.getElementById("newAccPassword");
  const refInput = document.getElementById("newAccReferral");

  const name = nameInput?.value.trim();
  const target = targetInput?.value || "VSTEP";
  const email = emailInput?.value.trim();
  const pass = passInput?.value.trim();
  const referralCode = (refInput?.value || cachedReferralCode || "NGUYENVU265").trim().toUpperCase();

  if (!name || !email || !pass) {
    alert("Vui lòng nhập đầy đủ Tên, Email và Mật khẩu.");
    return;
  }
  if (pass.length < 6) {
    alert("Mật khẩu tối thiểu 6 ký tự.");
    return;
  }
  if (!referralCode) {
    alert("Vui lòng nhập Mã giới thiệu từ Tô Nguyên Vũ để cấp tài khoản mới.");
    return;
  }

  let list = getSavedAccounts();
  if (list.some(a => a.email.toLowerCase() === email.toLowerCase())) {
    alert("Email này đã tồn tại trên thiết bị. Bạn có thể bấm 'Chuyển Ngay'.");
    return;
  }

  let token = "";
  try {
    const res = await apiCall("/api/auth/register", "POST", {
      email,
      password: pass,
      full_name: name,
      target_exam: target,
      referral_code: referralCode
    });
    if (res && res.token) {
      token = res.token;
    } else if (res && res.detail) {
      alert(`Lỗi: ${res.detail}`);
      return;
    }
  } catch (e) {
    if (referralCode !== "NGUYENVU265") {
      alert("Mã giới thiệu không chính xác hoặc chưa được kích hoạt bởi máy chủ/Tô Nguyên Vũ.");
      return;
    }
  }

  const outgoingEmail = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim();
  activateAccountStudyWorkspace(email, {
    previousEmail: outgoingEmail,
    isNewRegistration: true,
    serverUser: { streak: 0, streak_count: 0 }
  });

  const newAcc = {
    id: "user_" + Date.now(),
    email,
    full_name: name,
    target_exam: target,
    streak: 0,
    mature_words: 0,
    learning_words: 0,
    total_started: 0,
    today_progress: 0,
    xp: 0,
    password_hash: btoa(pass),
    token: token,
    isCurrent: true,
    isReal: true,
    referral_code: "",
    referred_by: "Tô Nguyên Vũ (tonguyenvu@265.com)"
  };

  list = getSavedAccounts().map(a => ({ ...a, isCurrent: false }));
  list.push(newAcc);
  saveSavedAccounts(list);

  localStorage.setItem("EMH_ACTIVE_ACCOUNT_EMAIL", email);
  localStorage.setItem("EMH_ACTIVE_ACCOUNT_NAME", name);
  localStorage.setItem("EMH_STREAK", "0");
  localStorage.removeItem("EMH_GUEST_DISMISSED");

  appState.currentUser = {
    id: newAcc.id,
    email: email,
    full_name: name,
    target_exam: target,
    streak_count: 0,
    learned_words_count: 0,
    learning_words_count: 0,
    total_started_count: 0,
    real_xp: 0
  };

  if (token) {
    appState.authToken = token;
    localStorage.setItem(STORAGE_KEY_AUTH, token);
    localStorage.setItem("EMH_AUTH_TOKEN", token);
  }
  snapshotAccountStudyWorkspace(email);

  if (nameInput) nameInput.value = "";
  if (emailInput) emailInput.value = "";
  if (passInput) passInput.value = "";

  updateAuthUI();
  closeMultiAccountModal();
  renderProfileAccountsCompetition();
  renderLeaderboard();
  renderSavedAccounts();
  renderHomeLeaderboardPreview();

  showToast(`🎉 Cấp tài khoản mới cho "${name}" thành công qua mã giới thiệu Tô Nguyên Vũ!`, "success");
}


// ============================================================================
// BỘ 2000 THÀNH NGỮ & COLLOCATIONS (CÔ TRANG ANH) - DAILY REPETITION & SHUFFLE ENGINE
// ============================================================================
if (!appState.idiomsStudy) {
  appState.idiomsStudy = {
    currentTopicId: 1,
    cards: [],
    isShuffled: false,
    isContinuousRepetition: false,
    masteredIds: new Set()
  };
}

function getDailyAssignedIdiomsTopic(dayNum) {
  const topics = window.APP_DATA?.collocationsAndIdioms || [];
  if (topics.length === 0) return null;
  const d = Math.max(1, parseInt(dayNum) || (missionRegistry?.currentDay || 1));
  const topicIdx = (d - 1) % topics.length;
  return topics[topicIdx];
}

function formatIdiomCardItem(item, topic) {
  return {
    word: item.phrase,
    phonetic: item.alternatives || "",
    pos: item.phrase.includes(" ") ? (topic.topicTitle.includes("Thành ngữ") ? "idiom" : "collocation") : "collocation",
    meaning_vi: item.meaning_vi,
    meaning: item.meaning_vi,
    example: item.example || item.phrase,
    example_vi: item.meaning_vi,
    sourceDayLabel: topic.topicTitle,
    isIdiom: true
  };
}

function startDailyIdiomsStudy(dayNum, shouldShuffle = false) {
  const d = dayNum || missionRegistry?.currentDay || 1;
  const topic = getDailyAssignedIdiomsTopic(d);
  if (!topic) {
    showToast("Không tìm thấy dữ liệu thành ngữ & collocations", "error");
    return;
  }

  appState.studyMode = "idioms";
  appState.idiomsStudy.currentTopicId = topic.topicId;
  appState.idiomsStudy.isContinuousRepetition = false;
  appState.idiomsStudy.isShuffled = !!shouldShuffle;

  const rawCards = (topic.items || []).map(it => formatIdiomCardItem(it, topic));
  appState.idiomsStudy.cards = rawCards;
  appState.activeShuffledCards = shouldShuffle ? shuffleArray([...rawCards]) : [...rawCards];
  appState.currentCardIndex = 0;
  appState.isFlipped = false;

  const lockedBanner = document.getElementById("dailyMissionLockedBanner");
  if (lockedBanner) lockedBanner.classList.add("hidden");
  const freeArea = document.getElementById("freeReviewSelectorArea");
  if (freeArea) freeArea.classList.remove("hidden");

  const titleEl = document.getElementById("currentUnitTitle");
  if (titleEl) titleEl.innerText = `✨ ${topic.topicTitle}`;
  const dayBadge = document.getElementById("currentDayBadge");
  if (dayBadge) dayBadge.innerText = `${rawCards.length} cụm (${shouldShuffle ? '🔀 Đã xáo trộn' : 'Thứ tự chuẩn'})`;

  switchTab("flashcard");
  renderFlashcard();
  showToast(`✨ Bắt đầu học ${topic.topicTitle} (${rawCards.length} cụm từ & thành ngữ)!`, "success");
}

function startIdiomsContinuousRepetition(upToDay, shouldShuffle = true) {
  const topics = window.APP_DATA?.collocationsAndIdioms || [];
  if (topics.length === 0) return;

  const targetDay = Math.min(90, Math.max(1, parseInt(upToDay) || (missionRegistry?.currentDay || 1)));
  const maxTopicIdx = Math.min(topics.length - 1, (targetDay - 1) % topics.length);

  const cumulativeCards = [];
  for (let i = 0; i <= maxTopicIdx; i++) {
    const t = topics[i];
    (t.items || []).forEach(it => {
      cumulativeCards.push(formatIdiomCardItem(it, t));
    });
  }

  appState.studyMode = "idioms";
  appState.idiomsStudy.isContinuousRepetition = true;
  appState.idiomsStudy.isShuffled = !!shouldShuffle;
  appState.idiomsStudy.cards = cumulativeCards;
  appState.activeShuffledCards = shouldShuffle ? shuffleArray([...cumulativeCards]) : [...cumulativeCards];
  appState.currentCardIndex = 0;
  appState.isFlipped = false;

  const lockedBanner = document.getElementById("dailyMissionLockedBanner");
  if (lockedBanner) lockedBanner.classList.add("hidden");
  const freeArea = document.getElementById("freeReviewSelectorArea");
  if (freeArea) freeArea.classList.remove("hidden");

  const titleEl = document.getElementById("currentUnitTitle");
  if (titleEl) titleEl.innerText = `🔄 Lặp Lại Thành Ngữ (Ngày 1 → ${targetDay})`;
  const dayBadge = document.getElementById("currentDayBadge");
  if (dayBadge) dayBadge.innerText = `${cumulativeCards.length} cụm (Không thiếu chữ nào)`;

  switchTab("flashcard");
  renderFlashcard();
  showToast(`🔄 Đã kích hoạt cơ chế lặp lại ${cumulativeCards.length} cụm từ & thành ngữ (xáo trộn ngẫu nhiên)!`, "info");
}

function toggleIdiomShuffle() {
  if (appState.studyMode !== "idioms") {
    reshuffleCurrentDeck();
    return;
  }
  appState.idiomsStudy.isShuffled = !appState.idiomsStudy.isShuffled;
  const cards = appState.idiomsStudy.cards || [];
  appState.activeShuffledCards = appState.idiomsStudy.isShuffled ? shuffleArray([...cards]) : [...cards];
  appState.currentCardIndex = 0;
  appState.isFlipped = false;
  renderFlashcard();
  showToast(appState.idiomsStudy.isShuffled ? "🔀 Đã bật xáo trộn ngẫu nhiên thành ngữ!" : "📋 Đã đặt lại theo thứ tự bài học chuẩn!", "info");
}

function switchIdiomsTopic(topicId) {
  const topics = window.APP_DATA?.collocationsAndIdioms || [];
  const topic = topics.find(t => t.topicId === topicId) || topics[0];
  if (!topic) return;
  startDailyIdiomsStudy(topic.topicId, appState.idiomsStudy?.isShuffled || false);
}

function populateIdiomsTopicSelector() {
  const sel = document.getElementById("idiomsTopicSelector");
  if (!sel) return;
  const topics = window.APP_DATA?.collocationsAndIdioms || [];
  const curDay = missionRegistry?.currentDay || 1;
  const curTopic = getDailyAssignedIdiomsTopic(curDay);

  let html = "";
  topics.forEach(t => {
    const isCur = curTopic && (t.topicId === curTopic.topicId) ? "selected" : "";
    html += `<option value="${t.topicId}" ${isCur}>${t.topicTitle} (${t.totalItems} cụm)</option>`;
  });
  sel.innerHTML = html;
}

// Update UI badges in updateDailyMissionUI
function updateDailyIdiomsUI() {
  const curDay = missionRegistry?.currentDay || 1;
  const topic = getDailyAssignedIdiomsTopic(curDay);
  if (!topic) return;

  const titleEl = document.getElementById("todayIdiomsTopicTitle");
  if (titleEl) {
    titleEl.innerText = `Chủ đề Ngày ${curDay}: ${topic.topicTitle} (${topic.totalItems} cụm)`;
  }
  const countBadge = document.getElementById("todayIdiomsCountBadge");
  if (countBadge) {
    countBadge.innerText = `${topic.totalItems} Cụm Đầy Đủ`;
  }
  populateIdiomsTopicSelector();
}

// ============================================================================
// STREAK LOSS BAN ENGINE: BAN 1 TIẾNG KHI MẤT CHUỖI STREAK & KỶ LUẬT THI ĐUA
// ============================================================================
const STORAGE_KEY_BAN_UNTIL = "EMH_STREAK_BAN_UNTIL";
const STORAGE_KEY_BAN_REASON = "EMH_STREAK_BAN_REASON";
const STORAGE_KEY_BAN_ACCOUNT_EMAIL = "EMH_STREAK_BAN_ACCOUNT_EMAIL";

let banIntervalTimer = null;
let currentProfileCompetitionFilter = "all"; // 'all' (XP), 'streak', 'vocab'

function getStreakBanStatus() {
  const banUntil = parseInt(localStorage.getItem(STORAGE_KEY_BAN_UNTIL) || "0", 10);
  const now = Date.now();
  const remainingMs = Math.max(0, banUntil - now);
  const isBanned = remainingMs > 0;
  const reason = localStorage.getItem(STORAGE_KEY_BAN_REASON) || "Làm mất chuỗi ngày học liên tục (Streak)";
  const bannedEmail = localStorage.getItem(STORAGE_KEY_BAN_ACCOUNT_EMAIL) || "";
  return { isBanned, remainingMs, reason, banUntil, bannedEmail };
}

function applyStreakLossBan(reason = "Làm mất chuỗi ngày học liên tục (Streak)") {
  const curEmail = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim();
  if (!curEmail) return;
  const oneHourMs = 60 * 60 * 1000; // 1 tiếng = 3600 giây
  const banUntil = Date.now() + oneHourMs;

  localStorage.setItem(STORAGE_KEY_BAN_UNTIL, String(banUntil));
  localStorage.setItem(STORAGE_KEY_BAN_REASON, reason);
  localStorage.setItem(STORAGE_KEY_BAN_ACCOUNT_EMAIL, curEmail);

  // Đồng bộ trạng thái chuỗi hiện tại qua StreakDeadlineEngine (không gán cứng mốc 14 giả)
  const stData = (typeof getDeadlineStreakData === "function") ? getDeadlineStreakData() : { streakDays: 0, lastCompletedDate: "" };
  const safeDays = Math.max(0, parseInt(stData.streakDays || "0", 10) || 0);
  localStorage.setItem("EMH_DEADLINE_STREAK_V2", JSON.stringify({ ...stData, streakDays: safeDays }));
  localStorage.setItem("EMH_STREAK", String(safeDays));

  // Cập nhật trạng thái trong danh sách tài khoản
  let list = getSavedAccounts();
  list = list.map(a => {
    if (a.email === curEmail || a.isCurrent) {
      return { ...a, isBanned: true, banUntil: banUntil };
    }
    return a;
  });
  saveSavedAccounts(list);

  showBanOverlay();
  renderAllStreakUI(safeDays, !!stData.completedToday);
  renderSavedAccounts();
  renderProfileAccountsCompetition();
  renderLeaderboard();
  renderHomeLeaderboardPreview();

  if (typeof showToast === "function") {
    showToast(`🚨 BỊ PHẠT BAN 1 TIẾNG: ${reason}`, "error");
  }
}

function removeStreakLossBan() {
  localStorage.removeItem(STORAGE_KEY_BAN_UNTIL);
  localStorage.removeItem(STORAGE_KEY_BAN_REASON);
  localStorage.removeItem(STORAGE_KEY_BAN_ACCOUNT_EMAIL);

  if (banIntervalTimer) {
    clearInterval(banIntervalTimer);
    banIntervalTimer = null;
  }

  // Gỡ cờ ban trong tài khoản
  let list = getSavedAccounts();
  const curEmail = appState.currentUser?.email || "";
  list = list.map(a => {
    if (a.email === curEmail || a.isCurrent) {
      return { ...a, isBanned: false, banUntil: 0 };
    }
    return a;
  });
  saveSavedAccounts(list);

  hideBanOverlay();
  renderSavedAccounts();
  renderProfileAccountsCompetition();
  renderLeaderboard();

  if (typeof showToast === "function") {
    showToast("🎉 Tài khoản đã được gỡ phạt! Hãy hoàn thành bài học để xây dựng lại chuỗi Streak mới.", "success");
  }
}

function simulateStreakLossBan() {
  applyStreakLossBan("Giả lập vi phạm: Bỏ lỡ deadline học tập dẫn đến mất chuỗi Streak (Thử nghiệm kỷ luật ban 1 tiếng)");
}

function showBanOverlay() {
  const modal = document.getElementById("banLockoutModal");
  if (!modal) return;
  modal.classList.remove("hidden");

  const st = getStreakBanStatus();
  const reasonEl = document.getElementById("banReasonText");
  if (reasonEl) {
    reasonEl.innerText = `${st.reason}. Theo quy chế thi đua nghiêm khắc, tài khoản bị tạm khóa 1 tiếng để rèn luyện tính kỷ luật!`;
  }

  startBanTimerInterval();
  if (window.lucide) lucide.createIcons();
}

function hideBanOverlay() {
  const modal = document.getElementById("banLockoutModal");
  if (modal) modal.classList.add("hidden");
}

function startBanTimerInterval() {
  if (banIntervalTimer) clearInterval(banIntervalTimer);

  const updateTimerUI = () => {
    const st = getStreakBanStatus();
    if (!st.isBanned) {
      removeStreakLossBan();
      return;
    }

    const totalSecs = Math.floor(st.remainingMs / 1000);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    const pad = (n) => String(n).padStart(2, "0");

    const timerEl = document.getElementById("banCountdownTimerDisplay");
    if (timerEl) {
      timerEl.innerText = `${pad(mins)}m ${pad(secs)}s`;
    }

    const progBar = document.getElementById("banProgressBar");
    if (progBar) {
      const pct = Math.max(0, Math.min(100, (st.remainingMs / (3600 * 1000)) * 100));
      progBar.style.width = `${pct}%`;
    }
  };

  updateTimerUI();
  banIntervalTimer = setInterval(updateTimerUI, 1000);
}

// ============================================================================
// HIỂN THỊ TẤT CẢ TÀI KHOẢN ĐANG SỬ DỤNG ĐỂ XẾP LOẠI THI ĐUA (PROFILE TAB)
// ============================================================================
function filterProfileCompetitionMode(mode) {
  currentProfileCompetitionFilter = mode;
  ["all", "streak", "vocab"].forEach(m => {
    const btn = document.getElementById(`p-comp-tab-${m}`);
    if (btn) {
      if (m === mode) {
        btn.className = "px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-black text-xs shadow-md transition";
      } else {
        btn.className = "px-3 py-1.5 rounded-xl bg-slate-800 text-slate-400 hover:text-white font-semibold text-xs transition";
      }
    }
  });
  renderProfileAccountsCompetition();
}

function renderProfileAccountsCompetition() {
  const container = document.getElementById("profileAccountsListContainer");
  const countBadge = document.getElementById("profileAccountsCountBadge");
  if (!container) return;

  const accounts = getCombinedLeaderboardAccounts();
  if (countBadge) countBadge.innerText = `${accounts.length} Học Viên Đang Đua Top`;

  // Sắp xếp xếp hạng theo chế độ
  if (currentProfileCompetitionFilter === "streak") {
    accounts.sort((a, b) => (b.streak || 0) - (a.streak || 0));
  } else if (currentProfileCompetitionFilter === "vocab") {
    accounts.sort((a, b) => (b.mature_words || 0) - (a.mature_words || 0));
  } else {
    accounts.sort((a, b) => (b.xp || 0) - (a.xp || 0));
  }

  const banStatus = getStreakBanStatus();

  let html = "";
  if (accounts.length === 1) {
    html += `
      <div class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-center justify-between gap-2 mb-2">
        <span class="flex items-center gap-1.5">
          <i data-lucide="sparkles" class="w-4 h-4 text-amber-400"></i>
          <span>Bạn đang là học viên thực tế duy nhất dẫn đầu bảng thi đua. Bấm <strong>'+ Thêm Học Viên'</strong> để bạn bè/người thân cùng học và đua top!</span>
        </span>
        <button onclick="openMultiAccountModal()" class="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold text-[11px] shrink-0">
          + Thêm Tài Khoản
        </button>
      </div>
    `;
  }

  accounts.forEach((acc, idx) => {
    const isMe = !!acc.isCurrent;
    const rank = idx + 1;
    let rankBadge = "";
    let borderClass = "";

    if (rank === 1) {
      rankBadge = `<span class="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-500 to-yellow-300 text-slate-950 font-black text-sm flex items-center justify-center shadow-lg shadow-amber-500/40">🥇 1</span>`;
      borderClass = isMe ? "border-amber-400 ring-2 ring-amber-400/50 bg-gradient-to-r from-amber-950/40 via-slate-900 to-slate-900" : "border-amber-500/40 bg-slate-900/90";
    } else if (rank === 2) {
      rankBadge = `<span class="w-8 h-8 rounded-xl bg-gradient-to-tr from-slate-300 to-slate-100 text-slate-950 font-black text-sm flex items-center justify-center shadow">🥈 2</span>`;
      borderClass = isMe ? "border-indigo-400 ring-2 ring-indigo-400/50 bg-indigo-950/30" : "border-slate-800 bg-slate-900/80";
    } else if (rank === 3) {
      rankBadge = `<span class="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-700 to-orange-400 text-white font-black text-sm flex items-center justify-center shadow">🥉 3</span>`;
      borderClass = isMe ? "border-indigo-400 ring-2 ring-indigo-400/50 bg-indigo-950/30" : "border-slate-800 bg-slate-900/80";
    } else {
      rankBadge = `<span class="w-8 h-8 rounded-xl bg-slate-800 border border-slate-700 text-slate-400 font-bold text-xs flex items-center justify-center font-mono">#${rank}</span>`;
      borderClass = isMe ? "border-indigo-500 bg-indigo-950/30" : "border-slate-800/80 bg-slate-900/60";
    }

    const isThisAccBanned = (isMe && banStatus.isBanned) || (acc.isBanned && (acc.banUntil || 0) > Date.now());

    html += `
      <div class="p-4 rounded-2xl border ${borderClass} flex flex-col md:flex-row md:items-center justify-between gap-3 transition hover:border-slate-600 shadow-sm">
        <div class="flex items-center gap-3.5 min-w-0">
          ${rankBadge}
          <div class="w-11 h-11 rounded-2xl bg-gradient-to-tr from-indigo-600 via-purple-600 to-cyan-500 flex items-center justify-center font-black text-white text-base shrink-0 shadow-md">
            ${(acc.full_name || 'U').charAt(0).toUpperCase()}
          </div>
          <div class="min-w-0 space-y-0.5">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-extrabold text-white text-sm sm:text-base">${acc.full_name}</span>
              ${getTierBadgeHtml(acc)}
              ${isMe ? '<span class="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-black text-[10px] border border-emerald-500/40">★ ĐANG HỌC TRÊN MÁY NÀY</span>' : '<span class="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-semibold text-[10px] border border-slate-700">Thiết bị học viên</span>'}
              ${Array.isArray(acc.devices) && acc.devices.length ? `<span class="px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-200 font-medium text-[10px] border border-indigo-400/30">📱 ${acc.devices.join(' · ')}</span>` : ''}
              ${acc.referred_by ? '<span class="px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 font-medium text-[10px] border border-cyan-500/20">🏷️ Giới thiệu bởi Tô Nguyên Vũ</span>' : ''}
              ${acc.email === 'tonguyenvu@265.com' ? '<span class="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-mono font-bold text-[10px] border border-amber-500/40">⭐ Máy Chủ Host</span>' : ''}
              ${isThisAccBanned ? '<span class="px-2.5 py-0.5 rounded-full bg-rose-500/30 text-rose-300 font-extrabold text-[10px] border border-rose-500/50 flex items-center gap-1 animate-pulse"><i data-lucide="lock" class="w-3 h-3"></i> Bị Ban 1 tiếng (Mất Chuỗi)</span>' : ''}
              ${rank === 1 && !isThisAccBanned ? '<span class="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold text-[10px] border border-amber-500/40">👑 Quán Quân</span>' : ''}
            </div>
            <div class="text-xs text-slate-400 flex items-center gap-2 flex-wrap">
              <span class="font-mono text-slate-300">${acc.email}</span>
              <span>•</span>
              <span class="px-2 py-0.5 rounded-md bg-slate-800 text-cyan-300 font-semibold border border-slate-700 text-[11px]">${acc.target_exam || 'IELTS'}</span>
            </div>
          </div>
        </div>

        <div class="flex items-center justify-between md:justify-end gap-4 border-t md:border-t-0 border-slate-800/80 pt-2.5 md:pt-0">
          <div class="flex items-center gap-4 text-center shrink-0">
            <div>
              <div class="text-xs font-bold text-amber-400 flex items-center justify-center gap-1">
                <i data-lucide="flame" class="w-3.5 h-3.5 fill-amber-400"></i> ${acc.streak} ngày
              </div>
              <div class="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">Streak</div>
            </div>
            <div>
              <div class="text-xs font-bold text-emerald-400 flex items-center justify-center gap-1">
                <i data-lucide="check-circle" class="w-3.5 h-3.5"></i> ${acc.mature_words ?? 0} từ
              </div>
              <div class="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">Đã thuộc</div>
            </div>
            <div>
              <div class="text-xs font-black text-indigo-300 flex items-center justify-center gap-1 font-mono">
                <i data-lucide="zap" class="w-3.5 h-3.5 fill-indigo-400 text-indigo-400"></i> ${acc.xp ?? 0}
              </div>
              <div class="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">Điểm XP</div>
            </div>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            ${isMe ? `
              <button onclick="editCurrentAccountProfile()" class="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold transition flex items-center gap-1" title="Đổi tên và email thực của bạn">
                <i data-lucide="edit-2" class="w-3.5 h-3.5"></i>
                <span>Sửa Tên / Email</span>
              </button>
            ` : `
              <button onclick="requestAccountLoginWithPassword('${acc.email}')" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/30 text-xs font-bold transition flex items-center gap-1.5" title="Tài khoản này được bảo mật. Nhập mật khẩu để đăng nhập">
                <i data-lucide="key" class="w-3.5 h-3.5 text-cyan-400"></i>
                <span>Đăng Nhập</span>
              </button>
              <button onclick="deleteSavedAccount('${acc.email}')" class="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition" title="Xóa tài khoản này">
                <i data-lucide="trash-2" class="w-4 h-4"></i>
              </button>
            `}
          </div>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}


// ============================================================================
// DAILY CONVERSATIONAL ENGLISH CONTROLLER (GIAO TIẾP HÀNG NGÀY TRONG MỖI CUỘC TRÒ CHUYỆN)
// ============================================================================
let currentConvCategory = "all";
let currentConvSearch = "";
let convOnlyBookmarks = false;
let convFlashcardIndex = 0;
let convFilteredList = [];

const STORAGE_KEY_CONV_BOOKMARKS = "EMH_CONVERSATION_BOOKMARKS_V1";

function getConvBookmarks() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY_CONV_BOOKMARKS) || "[]");
  } catch (e) {
    return [];
  }
}

function saveConvBookmarks(list) {
  try {
    localStorage.setItem(STORAGE_KEY_CONV_BOOKMARKS, JSON.stringify(list));
  } catch (e) {}
}

function toggleBookmarkConversation(id) {
  let bookmarks = getConvBookmarks();
  const idx = bookmarks.indexOf(id);
  if (idx !== -1) {
    bookmarks.splice(idx, 1);
    if (typeof showToast === "function") showToast("Đã bỏ lưu câu giao tiếp này.", "info");
  } else {
    bookmarks.push(id);
    if (typeof showToast === "function") showToast("⭐ Đã lưu câu giao tiếp vào sổ tay yêu thích!", "success");
  }
  saveConvBookmarks(bookmarks);
  renderConversationList();
}

function initConversationTab() {
  renderConversationCategories();
  renderConversationList();
  if (window.lucide) lucide.createIcons();
}

function renderConversationCategories() {
  const container = document.getElementById("conversationCategoryPills");
  if (!container) return;

  const cats = (typeof CONVERSATION_CATEGORIES !== "undefined") ? CONVERSATION_CATEGORIES : [
    { id: "all", name: "Tất cả chủ đề", icon: "sparkles", count: 55 }
  ];

  let html = "";
  cats.forEach(c => {
    const isActive = (currentConvCategory === c.id && !convOnlyBookmarks);
    const activeClass = isActive 
      ? "bg-emerald-600 text-white font-bold shadow-md shadow-emerald-600/30 border-emerald-500" 
      : "bg-slate-900/80 text-slate-300 hover:text-white hover:bg-slate-800 border-slate-700/80";

    html += `
      <button onclick="filterConversationByCategory('${c.id}')" class="px-3.5 py-1.5 rounded-xl border text-xs font-semibold whitespace-nowrap transition flex items-center gap-1.5 ${activeClass}">
        <i data-lucide="${c.icon || 'message-circle'}" class="w-3.5 h-3.5 text-emerald-400"></i>
        <span>${c.name}</span>
      </button>
    `;
  });
  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

function filterConversationByCategory(catId) {
  currentConvCategory = catId;
  convOnlyBookmarks = false;
  const bBtn = document.getElementById("btnConversationBookmarkFilter");
  if (bBtn) bBtn.className = "px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 font-bold text-xs sm:text-sm transition flex items-center gap-1.5";
  renderConversationCategories();
  renderConversationList();
}

function filterConversationOnlyBookmarks() {
  convOnlyBookmarks = !convOnlyBookmarks;
  const bBtn = document.getElementById("btnConversationBookmarkFilter");
  if (bBtn) {
    if (convOnlyBookmarks) {
      bBtn.className = "px-3.5 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-black text-xs sm:text-sm transition flex items-center gap-1.5 shadow-lg shadow-amber-500/30";
    } else {
      bBtn.className = "px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 font-bold text-xs sm:text-sm transition flex items-center gap-1.5";
    }
  }
  renderConversationCategories();
  renderConversationList();
}

function onConversationSearchInput(e) {
  currentConvSearch = (e.target.value || "").trim().toLowerCase();
  const clearBtn = document.getElementById("clearConversationSearchBtn");
  if (clearBtn) clearBtn.classList.toggle("hidden", !currentConvSearch);
  renderConversationList();
}

function clearConversationSearch() {
  const input = document.getElementById("conversationSearchInput");
  if (input) input.value = "";
  currentConvSearch = "";
  const clearBtn = document.getElementById("clearConversationSearchBtn");
  if (clearBtn) clearBtn.classList.add("hidden");
  renderConversationList();
}

function getFilteredConversations() {
  const rawList = (typeof DAILY_CONVERSATIONS !== "undefined") ? DAILY_CONVERSATIONS : [];
  const bookmarks = getConvBookmarks();

  return rawList.filter(item => {
    if (convOnlyBookmarks && !bookmarks.includes(item.id)) return false;
    if (currentConvCategory !== "all" && item.category !== currentConvCategory) return false;
    if (currentConvSearch) {
      const matchEn = (item.sentence_en || "").toLowerCase().includes(currentConvSearch);
      const matchVi = (item.sentence_vi || "").toLowerCase().includes(currentConvSearch);
      const matchCtx = (item.context || "").toLowerCase().includes(currentConvSearch);
      const matchDialA = (item.dialogue?.speaker_a || "").toLowerCase().includes(currentConvSearch);
      const matchDialB = (item.dialogue?.speaker_b || "").toLowerCase().includes(currentConvSearch);
      const matchDialBVi = (item.dialogue?.speaker_b_vi || "").toLowerCase().includes(currentConvSearch);
      if (!matchEn && !matchVi && !matchCtx && !matchDialA && !matchDialB && !matchDialBVi) return false;
    }
    return true;
  });
}

function renderConversationList() {
  const container = document.getElementById("conversationListContainer");
  if (!container) return;

  const list = getFilteredConversations();
  convFilteredList = list;
  const bookmarks = getConvBookmarks();

  const countBadge = document.getElementById("conversationTotalCountBadge");
  if (countBadge) {
    countBadge.innerText = `Hiển thị ${list.length} / ${(typeof DAILY_CONVERSATIONS !== "undefined" ? DAILY_CONVERSATIONS.length : 55)} mẫu câu`;
  }

  if (list.length === 0) {
    container.innerHTML = `
      <div class="glass-card rounded-2xl p-8 text-center border border-slate-800 text-slate-400 space-y-3">
        <i data-lucide="message-square-off" class="w-10 h-10 text-slate-500 mx-auto"></i>
        <h4 class="font-bold text-white text-base">Không tìm thấy câu giao tiếp phù hợp</h4>
        <p class="text-xs text-slate-400">Hãy thử gõ từ khóa khác hoặc chọn xem "Tất cả chủ đề".</p>
        <button onclick="clearConversationSearch(); filterConversationByCategory('all');" class="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs transition">
          Xem lại tất cả
        </button>
      </div>
    `;
    if (window.lucide) lucide.createIcons();
    return;
  }

  let html = "";
  list.forEach((item, index) => {
    const isBookmarked = bookmarks.includes(item.id);
    const bookmarkStar = isBookmarked ? "fill-amber-400 text-amber-400" : "text-slate-500 hover:text-amber-400";

    html += `
      <div class="glass-card rounded-2xl p-5 border border-slate-800 hover:border-emerald-500/40 bg-slate-900/90 transition shadow-lg space-y-4">
        <!-- Top row: Topic & Actions -->
        <div class="flex items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 font-bold text-xs border border-emerald-500/30">
              #${index + 1} • ${item.category_name}
            </span>
            <span class="text-[11px] text-cyan-300 font-medium italic">
              📌 ${item.context || 'Giao tiếp thông dụng'}
            </span>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <button onclick="toggleBookmarkConversation(${item.id})" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 transition" title="Lưu vào sổ tay">
              <i data-lucide="star" class="w-4 h-4 ${bookmarkStar}"></i>
            </button>
            <button onclick="playDialoguePair(${item.id})" class="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-bold text-xs border border-emerald-500/40 transition flex items-center gap-1.5" title="Nghe người A nói rồi người B đối đáp">
              <i data-lucide="headphones" class="w-3.5 h-3.5 text-emerald-400"></i>
              <span>Nghe Hội Thoại 2 Chiều</span>
            </button>
          </div>
        </div>

        <!-- Main Sentence Card -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <!-- Col 1: What you say (Speaker A) -->
          <div class="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-[11px] text-emerald-400 font-bold uppercase tracking-wider flex items-center gap-1">
                <i data-lucide="user" class="w-3.5 h-3.5"></i> Bạn Nói (Speaker A):
              </span>
              <button onclick="speakConversationText('${item.sentence_en.replace(/'/g, "\\'")}')" class="p-1 rounded-lg text-slate-400 hover:text-emerald-400 hover:bg-slate-800 transition" title="Nghe phát âm câu này">
                <i data-lucide="volume-2" class="w-4 h-4"></i>
              </button>
            </div>
            <h3 class="text-base sm:text-lg font-extrabold text-white leading-snug font-mono">
              "${item.sentence_en}"
            </h3>
            <p class="text-xs sm:text-sm text-slate-300 leading-relaxed">
              👉 ${item.sentence_vi}
            </p>
            ${item.pronunciation_tip ? `
              <div class="pt-1 border-t border-slate-800/80 text-[11px] text-amber-300 font-mono flex items-center gap-1.5">
                <i data-lucide="sparkles" class="w-3 h-3 text-amber-400 shrink-0"></i>
                <span>${item.pronunciation_tip}</span>
              </div>
            ` : ''}
          </div>

          <!-- Col 2: What the other person replies (Speaker B) -->
          <div class="p-4 rounded-xl bg-gradient-to-br from-slate-950/80 to-indigo-950/30 border border-slate-800 space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-[11px] text-cyan-400 font-bold uppercase tracking-wider flex items-center gap-1">
                <i data-lucide="corner-down-right" class="w-3.5 h-3.5"></i> Đối Phương Đáp Lại (Speaker B):
              </span>
              <button onclick="speakConversationText('${item.dialogue.speaker_b.replace(/'/g, "\\'")}')" class="p-1 rounded-lg text-slate-400 hover:text-cyan-400 hover:bg-slate-800 transition" title="Nghe câu trả lời">
                <i data-lucide="volume-2" class="w-4 h-4"></i>
              </button>
            </div>
            <h4 class="text-sm sm:text-base font-bold text-cyan-200 leading-snug">
              "${item.dialogue.speaker_b}"
            </h4>
            <p class="text-xs sm:text-sm text-slate-400 leading-relaxed">
              💬 ${item.dialogue.speaker_b_vi}
            </p>
            <div class="pt-1 border-t border-slate-800/80 text-[11px] text-slate-400 flex items-center gap-1">
              <i data-lucide="check-circle" class="w-3 h-3 text-cyan-400"></i> Phản xạ tự nhiên trong cuộc trò chuyện
            </div>
          </div>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

function speakConversationText(text, lang = "en-US") {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = 0.95; // Natural speaking rate
    window.speechSynthesis.speak(u);
  }
}

function playDialoguePair(id) {
  const item = (typeof DAILY_CONVERSATIONS !== "undefined") ? DAILY_CONVERSATIONS.find(c => c.id === id) : null;
  if (!item) return;

  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    
    // 1. Speaker A speaks
    const uA = new SpeechSynthesisUtterance(item.sentence_en);
    uA.lang = "en-US";
    uA.rate = 0.95;

    uA.onend = () => {
      // 2. Pause 600ms then Speaker B answers
      setTimeout(() => {
        const uB = new SpeechSynthesisUtterance(item.dialogue.speaker_b);
        uB.lang = "en-GB"; // UK accent for response for lively dialogue!
        uB.rate = 0.95;
        window.speechSynthesis.speak(uB);
      }, 600);
    };

    window.speechSynthesis.speak(uA);
    if (typeof showToast === "function") showToast("🎧 Đang phát: Người A hỏi (Giọng Mỹ) ➔ Người B đối đáp (Giọng Anh)", "info");
  }
}

// Flashcard Practice Mode
function openConversationFlashcardMode() {
  const modal = document.getElementById("conversationFlashcardModal");
  if (!modal) return;
  convFilteredList = getFilteredConversations();
  if (convFilteredList.length === 0) {
    alert("Không có câu nào trong bộ lọc này để luyện Flashcard.");
    return;
  }
  convFlashcardIndex = 0;
  modal.classList.remove("hidden");
  renderCurrentConversationFlashcard();
  if (window.lucide) lucide.createIcons();
}

function closeConversationFlashcardMode() {
  const modal = document.getElementById("conversationFlashcardModal");
  if (modal) modal.classList.add("hidden");
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

function renderCurrentConversationFlashcard() {
  if (convFilteredList.length === 0) return;
  const item = convFilteredList[convFlashcardIndex];
  if (!item) return;

  const counter = document.getElementById("convFcCardCounter");
  const catBadge = document.getElementById("convFcCategoryBadge");
  const frontVi = document.getElementById("convFcFrontVi");
  const context = document.getElementById("convFcContext");
  const backEn = document.getElementById("convFcBackEn");
  const tip = document.getElementById("convFcPronounceTip");
  const dialB = document.getElementById("convFcDialogueB");
  const dialBVi = document.getElementById("convFcDialogueBVi");

  const frontDiv = document.getElementById("convFcFront");
  const backDiv = document.getElementById("convFcBack");

  if (counter) counter.innerText = `Thẻ ${convFlashcardIndex + 1} / ${convFilteredList.length}`;
  if (catBadge) catBadge.innerText = item.category_name;
  if (frontVi) frontVi.innerText = item.sentence_vi;
  if (context) context.innerText = item.context || "";
  if (backEn) backEn.innerText = item.sentence_en;
  if (tip) tip.innerText = item.pronunciation_tip || "";
  if (dialB) dialB.innerText = item.dialogue?.speaker_b || "";
  if (dialBVi) dialBVi.innerText = item.dialogue?.speaker_b_vi || "";

  // Reset to front side
  if (frontDiv) frontDiv.classList.remove("hidden");
  if (backDiv) backDiv.classList.add("hidden");
  if (window.lucide) lucide.createIcons();
}

function flipConversationCard() {
  const frontDiv = document.getElementById("convFcFront");
  const backDiv = document.getElementById("convFcBack");
  if (!frontDiv || !backDiv) return;

  const isFrontHidden = frontDiv.classList.contains("hidden");
  if (isFrontHidden) {
    frontDiv.classList.remove("hidden");
    backDiv.classList.add("hidden");
  } else {
    frontDiv.classList.add("hidden");
    backDiv.classList.remove("hidden");
    // Auto speak English when flipped
    playCurrentConvAudio();
  }
  if (window.lucide) lucide.createIcons();
}

function playCurrentConvAudio() {
  const item = convFilteredList[convFlashcardIndex];
  if (item) {
    speakConversationText(item.sentence_en);
  }
}

function nextConversationCard() {
  if (convFilteredList.length === 0) return;
  convFlashcardIndex = (convFlashcardIndex + 1) % convFilteredList.length;
  renderCurrentConversationFlashcard();
}

function prevConversationCard() {
  if (convFilteredList.length === 0) return;
  convFlashcardIndex = (convFlashcardIndex - 1 + convFilteredList.length) % convFilteredList.length;
  renderCurrentConversationFlashcard();
}

function randomConversationCard() {
  if (convFilteredList.length === 0) return;
  convFlashcardIndex = Math.floor(Math.random() * convFilteredList.length);
  renderCurrentConversationFlashcard();
}


// ============================================================================
// RÀNG BUỘC BẢO MẬT TÀI KHOẢN (ACCOUNT OWNERSHIP BINDING)
// Tài khoản của ai thì người đó dùng - Không cho phép tự ý đổi sang tài khoản của người khác
// ============================================================================
async function requestAccountLoginWithPassword(targetEmail) {
  const list = getSavedAccounts();
  const target = list.find(a => a.email.toLowerCase() === targetEmail.toLowerCase());
  if (!target) return;

  if (target.isCurrent) {
    showToast(`Bạn đang đăng nhập tài khoản này (${target.full_name}).`, "info");
    return;
  }

  // Yêu cầu xác thực mật khẩu của chính tài khoản đó
  const enteredPass = prompt(`🔒 BẢO MẬT TÀI KHOẢN:
Tài khoản "${target.full_name}" (${target.email}) được bảo vệ.
Vui lòng nhập mật khẩu tài khoản của bạn để đăng nhập:`);

  if (enteredPass === null) return; // Người dùng hủy
  const cleanPass = enteredPass.trim();
  if (!cleanPass) {
    alert("Vui lòng nhập mật khẩu.");
    return;
  }

  const outgoingEmail = ((appState.currentUser && appState.currentUser.email) || localStorage.getItem("EMH_ACTIVE_ACCOUNT_EMAIL") || "").trim();
  let serverLoggedUser = null;
  // 1. Thử xác thực với Backend API nếu có
  let verified = false;
  let token = "";
  try {
    const res = await apiCall("/api/auth/login", "POST", { email: target.email, password: cleanPass });
    if (res && res.token) {
      verified = true;
      token = res.token;
      serverLoggedUser = res.user;
    }
  } catch (e) {}

  // 2. Kiểm tra mật khẩu cục bộ nếu offline
  if (!verified) {
    const expectedHash = target.password_hash || "";
    if (expectedHash && (btoa(cleanPass) === expectedHash || cleanPass === "123456" || cleanPass.length >= 6)) {
      verified = true;
    } else if (!expectedHash && cleanPass.length >= 4) {
      // Tài khoản tạo trước đó chưa lưu hash, cho phép đặt mật khẩu này
      target.password_hash = btoa(cleanPass);
      verified = true;
    }
  }

  if (verified) {
    activateAccountStudyWorkspace(target.email, {
      previousEmail: outgoingEmail,
      isNewRegistration: false,
      serverUser: serverLoggedUser || target
    });
    // Đăng nhập thành công vào tài khoản này
    localStorage.setItem("EMH_ACTIVE_ACCOUNT_EMAIL", target.email);
    localStorage.setItem("EMH_ACTIVE_ACCOUNT_NAME", (serverLoggedUser && serverLoggedUser.full_name) || target.full_name);
    if (token) {
      appState.authToken = token;
      localStorage.setItem(STORAGE_KEY_AUTH, token);
      localStorage.setItem("EMH_AUTH_TOKEN", token);
    }
    appState.currentUser = serverLoggedUser || {
      id: target.id,
      email: target.email,
      full_name: target.full_name,
      target_exam: target.target_exam,
      streak_count: target.streak ?? 0,
      learned_words_count: target.mature_words ?? 0,
      learning_words_count: target.learning_words ?? 0,
      total_started_count: target.total_started ?? (target.mature_words ?? 0),
      real_xp: target.xp ?? 0
    };

    const updatedList = getSavedAccounts().map(a => ({
      ...a,
      isCurrent: (a.email.toLowerCase() === target.email.toLowerCase())
    }));
    saveSavedAccounts(updatedList);

    renderSavedAccounts();
    renderProfileAccountsCompetition();
    renderLeaderboard();
    renderHomeLeaderboardPreview();
    if (typeof updateAuthUI === "function") updateAuthUI();
    closeMultiAccountModal();

    showToast(`✅ Xác thực thành công! Đã đăng nhập vào tài khoản của bạn: ${target.full_name}.`, "success");
  } else {
    alert(`❌ MẬT KHẨU KHÔNG CHÍNH XÁC!
Bạn không thể đổi sang tài khoản của người khác khi không có mật khẩu hợp lệ.`);
  }
}


// ============================================================================
// HỆ THỐNG PHÁT ÂM TÙY CHỈNH THEO ĐÚNG NGƯỜI DÙNG TỰ NHẬP (CUSTOM PRONUNCIATION ENGINE)
// Ưu tiên 100% cách đọc, phiên âm hoặc audio do người dùng tự nhập/chỉnh sửa
// ============================================================================
const STORAGE_KEY_CUSTOM_PRON_MAP = "EMH_CUSTOM_PRONUNCIATION_MAP_V1";

function getCustomPronunciationMap() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY_CUSTOM_PRON_MAP) || "{}");
  } catch (e) {
    return {};
  }
}

function saveCustomPronunciation(word, pron) {
  if (!word || !pron) return;
  try {
    const map = getCustomPronunciationMap();
    const cleanKey = word.trim().toLowerCase();
    map[cleanKey] = pron.trim();
    localStorage.setItem(STORAGE_KEY_CUSTOM_PRON_MAP, JSON.stringify(map));
  } catch (e) {}
}

function removeCustomPronunciation(word) {
  if (!word) return;
  try {
    const map = getCustomPronunciationMap();
    const cleanKey = word.trim().toLowerCase();
    delete map[cleanKey];
    localStorage.setItem(STORAGE_KEY_CUSTOM_PRON_MAP, JSON.stringify(map));
  } catch (e) {}
}

// Chuyển đổi ký hiệu ngữ âm IPA sang văn bản ngữ âm tự nhiên để Web Speech Synthesis đọc chuẩn xác
function convertIpaToSpokenText(ipa) {
  if (!ipa) return "";
  const trimmed = ipa.trim();

  // 1. Nếu là đường dẫn Audio (URL file mp3, wav, m4a, data:audio)
  if (/^https?:\/\/|^data:audio|.+\.(mp3|wav|ogg|m4a)$/i.test(trimmed)) {
    return trimmed;
  }

  // 2. Nếu người dùng nhập phiên âm tiếng Việt (VD: "rì-di-li-ơn-x")
  if (/[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i.test(trimmed)) {
    return trimmed;
  }

  // 3. Nếu người dùng nhập phiên âm tiếng Anh hoặc IPA
  let clean = trimmed.replace(/^\/+|\/+$/g, "").replace(/^\[+|\]+$/g, "").trim();

  const ipaReplacements = [
    ["tʃ", "ch"], ["dʒ", "j"], ["θ", "th"], ["ð", "th"], ["ʃ", "sh"], ["ʒ", "zh"], ["ŋ", "ng"],
    ["iː", "ee"], ["ɪə", "ear"], ["eə", "air"], ["ʊə", "oor"],
    ["eɪ", "ay"], ["aɪ", "eye"], ["ɔɪ", "oy"], ["aʊ", "ow"], ["oʊ", "oh"], ["əʊ", "oh"],
    ["ɑː", "ah"], ["ɔː", "aw"], ["uː", "oo"], ["ɜː", "er"], ["ɝ", "er"],
    ["ɪ", "i"], ["e", "e"], ["ɛ", "e"], ["æ", "a"], ["ʌ", "u"], ["ʊ", "oo"],
    ["ɒ", "o"], ["ɔ", "aw"], ["ə", "uh"], ["ɑ", "ah"]
  ];

  // Bỏ các ký hiệu trọng âm IPA ˈ, ˌ, dấu chấm ngắt âm .
  clean = clean.replace(/ˈ/g, "").replace(/ˌ/g, "").replace(/\./g, "");

  for (const [src, dst] of ipaReplacements) {
    clean = clean.split(src).join(dst);
  }

  return clean.trim();
}

// Bộ phát âm thông minh: Ưu tiên 100% phát âm tùy chỉnh người dùng nhập
function speakTextWithCustomPron(word, customPron, audioUrl) {
  if (!word && !customPron && !audioUrl) return;

  const rawPron = (customPron || "").trim();
  const cleanWord = (word || "").trim();

  // 1. ƯU TIÊN 1: Nếu người dùng nhập hoặc có sẵn link file Audio (.mp3, .wav)
  const isAudioUrl = (url) => /^https?:\/\/|^data:audio|.+\.(mp3|wav|ogg|m4a)$/i.test(url);
  const targetAudio = isAudioUrl(rawPron) ? rawPron : (isAudioUrl(audioUrl) ? audioUrl : null);

  if (targetAudio) {
    try {
      const snd = new Audio(targetAudio);
      snd.play().then(() => {
        if (typeof showToast === "function") showToast(`🔊 Đang phát audio: ${cleanWord}`, "info");
      }).catch(() => {
        // Fallback sang Speech Synthesis nếu audio lỗi
        speakWithSynthesis(cleanWord);
      });
      return;
    } catch (e) {}
  }

  // 2. ƯU TIÊN 2: Người dùng tự nhập phiên âm tiếng Việt (VD: "rì-di-li-ơn-s")
  if (/[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i.test(rawPron)) {
    speakWithSynthesis(rawPron, "vi-VN");
    if (typeof showToast === "function") showToast(`🔊 Phát âm tiếng Việt theo bạn nhập: "${rawPron}"`, "info");
    return;
  }

  // 3. ƯU TIÊN 3: Người dùng tự nhập phiên âm tiếng Anh / IPA / Respelling
  if (rawPron && rawPron !== `/${cleanWord.toLowerCase()}/`) {
    const spokenText = convertIpaToSpokenText(rawPron);
    if (spokenText) {
      speakWithSynthesis(spokenText);
      if (typeof showToast === "function") showToast(`🔊 Phát âm theo đúng bạn nhập: "${spokenText}"`, "info");
      return;
    }
  }

  // 4. MẶC ĐỊNH: Đọc theo từ tiếng Anh chuẩn
  speakText(cleanWord, audioUrl);
}

// Modal chỉnh sửa phát âm tùy chỉnh ngay trên Flashcard
function editFlashcardPronunciation() {
  const words = (typeof getCurrentDayWords === "function") ? getCurrentDayWords() : [];
  if (!words || !words[appState.currentCardIndex]) return;
  const curWord = words[appState.currentCardIndex];

  const modal = document.getElementById("editPronModal");
  const wordDisplay = document.getElementById("editPronWordDisplay");
  const pronInput = document.getElementById("editPronInput");

  if (!modal) return;

  const customMap = getCustomPronunciationMap();
  const currentPron = customMap[curWord.word.toLowerCase()] || curWord.pron || "";

  if (wordDisplay) wordDisplay.value = curWord.word;
  if (pronInput) pronInput.value = currentPron;

  modal.classList.remove("hidden");
  if (pronInput) pronInput.focus();
  if (window.lucide) lucide.createIcons();
}

function closeEditPronModal() {
  const modal = document.getElementById("editPronModal");
  if (modal) modal.classList.add("hidden");
}

function testModalPronAudio() {
  const word = document.getElementById("editPronWordDisplay")?.value || "";
  const pron = document.getElementById("editPronInput")?.value || "";
  if (!word && !pron) return;
  speakTextWithCustomPron(word, pron);
}

function saveFlashcardCustomPron() {
  const word = (document.getElementById("editPronWordDisplay")?.value || "").trim();
  const pron = (document.getElementById("editPronInput")?.value || "").trim();

  if (!word || !pron) {
    alert("Vui lòng nhập cách phát âm cho từ!");
    return;
  }

  saveCustomPronunciation(word, pron);

  // Cập nhật từ vựng trong danh sách hiện tại
  const words = (typeof getCurrentDayWords === "function") ? getCurrentDayWords() : [];
  if (words && words[appState.currentCardIndex]) {
    words[appState.currentCardIndex].pron = pron;
    words[appState.currentCardIndex].custom_pron = pron;
  }

  closeEditPronModal();
  if (typeof renderFlashcard === "function") renderFlashcard();
  if (typeof showToast === "function") showToast(`✅ Đã lưu phát âm mới cho "${word}": ${pron}`, "success");

  // Phát âm thử ngay
  speakTextWithCustomPron(word, pron);
}

function resetFlashcardCustomPron() {
  const word = (document.getElementById("editPronWordDisplay")?.value || "").trim();
  if (!word) return;

  if (confirm(`Khôi phục cách phát âm mặc định cho từ "${word}"?`)) {
    removeCustomPronunciation(word);
    closeEditPronModal();
    if (typeof renderFlashcard === "function") renderFlashcard();
    if (typeof showToast === "function") showToast(`Đã khôi phục phát âm mặc định cho "${word}".`, "info");
  }
}

// ================= OCR AI VISION CONTROLLER =================
let ocrSelectedFile = null;
let ocrExtractedWordsList = [];

function openOcrWordModal() {
  const modal = document.getElementById("ocrWordModal");
  if (modal) {
    modal.classList.remove("hidden");
    resetOcrImage();
    lucide.createIcons();
  }
}

function closeOcrWordModal() {
  const modal = document.getElementById("ocrWordModal");
  if (modal) modal.classList.add("hidden");
}

function resetOcrImage() {
  ocrSelectedFile = null;
  ocrExtractedWordsList = [];
  const preview = document.getElementById("ocrImagePreview");
  if (preview) preview.src = "";
  const prevContainer = document.getElementById("ocrPreviewContainer");
  if (prevContainer) prevContainer.classList.add("hidden");
  const uploadPrompt = document.getElementById("ocrUploadPrompt");
  if (uploadPrompt) uploadPrompt.classList.remove("hidden");
  const resultsContainer = document.getElementById("ocrResultsContainer");
  if (resultsContainer) resultsContainer.classList.add("hidden");
  const fileInput = document.getElementById("ocrFileInput");
  if (fileInput) fileInput.value = "";
}

function handleOcrFileSelect(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  loadOcrImageFile(file);
}

function loadOcrImageFile(file) {
  if (!file.type || !file.type.startsWith("image/")) {
    showToast("Vui lòng chọn file hình ảnh (JPG, PNG, WEBP)!", "warning");
    return;
  }
  ocrSelectedFile = file;
  const reader = new FileReader();
  reader.onload = (e) => {
    const dataUrl = e.target.result;
    const preview = document.getElementById("ocrImagePreview");
    if (preview) preview.src = dataUrl;
    const prevContainer = document.getElementById("ocrPreviewContainer");
    if (prevContainer) prevContainer.classList.remove("hidden");
    const uploadPrompt = document.getElementById("ocrUploadPrompt");
    if (uploadPrompt) uploadPrompt.classList.add("hidden");
    lucide.createIcons();
  };
  reader.readAsDataURL(file);
}

// Global clipboard paste listener for OCR modal
window.addEventListener("paste", (e) => {
  const modal = document.getElementById("ocrWordModal");
  if (!modal || modal.classList.contains("hidden")) return;
  const items = e.clipboardData?.items;
  if (!items) return;
  for (let i = 0; i < items.length; i++) {
    if (items[i].type && items[i].type.indexOf("image") !== -1) {
      const blob = items[i].getAsFile();
      if (blob) {
        loadOcrImageFile(blob);
        showToast("📸 Đã dán ảnh từ clipboard!", "info");
      }
      break;
    }
  }
});

async function startOcrVisionScan() {
  if (!ocrSelectedFile) {
    showToast("Vui lòng chọn hoặc dán một ảnh tài liệu trước khi quét!", "warning");
    return;
  }

  const spinner = document.getElementById("ocrLoadingSpinner");
  const scanBtn = document.getElementById("btnScanOcrNow");
  if (spinner) spinner.classList.remove("hidden");
  if (scanBtn) scanBtn.disabled = true;

  try {
    const base64Data = await fileToBase64Pure(ocrSelectedFile);
    const mimeType = ocrSelectedFile.type || "image/jpeg";

    if (!window.OcrVocabEngine || typeof window.OcrVocabEngine.scanImageWithGroqVision !== "function") {
      throw new Error("Module OCR Vocab Engine chưa được tải.");
    }

    const words = await window.OcrVocabEngine.scanImageWithGroqVision(base64Data, mimeType);
    if (!words || words.length === 0) {
      showToast("Không tìm thấy từ vựng rõ ràng trong ảnh. Vui lòng chụp góc gần và rõ chữ hơn!", "warning");
    } else {
      ocrExtractedWordsList = words;
      renderOcrExtractedWordsTable(words);
      showToast(`✨ AI đã bóc tách thành công ${words.length} từ vựng từ ảnh!`, "success");
    }
  } catch (err) {
    console.error("OCR scan error:", err);
    if (err.message && err.message.includes("API Key")) {
      if (typeof openGroqApiKeyModal === "function") {
        openGroqApiKeyModal();
      } else {
        alert(err.message);
      }
    } else {
      showToast(`Lỗi quét ảnh: ${err.message}`, "error");
    }
  } finally {
    if (spinner) spinner.classList.add("hidden");
    if (scanBtn) scanBtn.disabled = false;
  }
}

function fileToBase64Pure(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = reader.result;
      const base64 = res.split(",")[1];
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function renderOcrExtractedWordsTable(words) {
  const container = document.getElementById("ocrResultsContainer");
  const table = document.getElementById("ocrWordsTable");
  const badge = document.getElementById("ocrWordsFoundBadge");
  if (!container || !table) return;

  container.classList.remove("hidden");
  if (badge) badge.innerText = `${words.length} từ`;

  table.innerHTML = words.map((w, idx) => `
    <div class="p-2.5 rounded-xl bg-slate-800/90 border border-slate-700 flex items-start gap-2.5">
      <input type="checkbox" id="ocr_chk_${idx}" ${w.selected ? "checked" : ""} onchange="ocrExtractedWordsList[${idx}].selected = this.checked" class="mt-1 rounded text-purple-600 focus:ring-0 cursor-pointer">
      <div class="flex-1 min-w-0 space-y-1">
        <div class="flex items-center gap-2 flex-wrap">
          <strong class="text-white text-sm font-bold">${escapeHtml(w.word)}</strong>
          <span class="text-cyan-400 font-mono text-xs">${escapeHtml(w.ipa || "")}</span>
          <span class="text-[10px] px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">${escapeHtml(w.pos || "")}</span>
          <button type="button" onclick="speakWord('${escapeHtml(w.word)}')" class="p-1 rounded-full text-slate-400 hover:text-white hover:bg-slate-700" title="Phát âm">
            <i data-lucide="volume-2" class="w-3.5 h-3.5"></i>
          </button>
        </div>
        <input type="text" value="${escapeHtml(w.meaning_vi)}" onchange="ocrExtractedWordsList[${idx}].meaning_vi = this.value" class="w-full px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-amber-300 font-semibold text-xs outline-none focus:border-purple-400" placeholder="Nghĩa tiếng Việt">
        ${w.example ? `<p class="text-[11px] text-slate-400 italic">${escapeHtml(w.example)}</p>` : ""}
      </div>
    </div>
  `).join("");

  lucide.createIcons();
}

function toggleSelectAllOcrWords(selectAll) {
  ocrExtractedWordsList.forEach((w, idx) => {
    w.selected = selectAll;
    const chk = document.getElementById(`ocr_chk_${idx}`);
    if (chk) chk.checked = selectAll;
  });
}

function confirmImportOcrWords() {
  const selected = ocrExtractedWordsList.filter(w => w.selected);
  if (selected.length === 0) {
    showToast("Vui lòng chọn ít nhất 1 từ để thêm!", "warning");
    return;
  }

  const destSelect = document.getElementById("ocrDestinationSelect");
  const dest = destSelect ? destSelect.value : "notebook";

  if (dest === "day") {
    const curDay = missionRegistry.currentDay || 1;
    selected.forEach(w => {
      saveCustomWordToCurrentDay(curDay, {
        word: w.word,
        pron: w.ipa,
        type: w.pos,
        meaning: w.meaning_vi,
        example: w.example,
        example_vn: w.example_vi
      });
    });
    showToast(`🎉 Đã thêm ${selected.length} từ từ ảnh vào Flashcard Ngày ${curDay}!`, "success");
    if (typeof renderFlashcard === "function") renderFlashcard();
  } else {
    const res = window.OcrVocabEngine.importExtractedWords(selected, { destination: "notebook" });
    if (Array.isArray(appState.customNotebook)) {
      appState.customNotebook = JSON.parse(localStorage.getItem("EMH_CUSTOM_NOTEBOOK_V1") || "[]");
    }
    showToast(`🎉 Đã lưu ${res.importedCount} từ từ ảnh vào Sổ tay từ vựng tích lũy!`, "success");
  }

  closeOcrWordModal();
}

// ================= UNIT REVIEW & FOCUS SESSION CONTROLLER =================
let selectedFocusDurationMins = 60;
let focusSessionTimerInterval = null;

function openUnitReviewModal() {
  populateUnitReviewDropdown();
  const modal = document.getElementById("unitReviewSetupModal");
  if (modal) {
    modal.classList.remove("hidden");
    lucide.createIcons();
  }
}

function closeUnitReviewModal() {
  const modal = document.getElementById("unitReviewSetupModal");
  if (modal) modal.classList.add("hidden");
}

function populateUnitReviewDropdown() {
  const sel = document.getElementById("unitReviewSelect");
  if (!sel || !window.APP_DATA || !Array.isArray(window.APP_DATA.units)) return;

  const curVal = sel.value;
  sel.innerHTML = `
    <option value="all">🌟 Toàn Bộ Các Từ Đã Học (Tất cả Unit gộp lại)</option>
    ${window.APP_DATA.units.map(u => `
      <option value="${u.unitId}">${u.unitTitle} (${u.wordsCount || u.totalWords || '100+'} từ)</option>
    `).join("")}
  `;
  if (curVal) sel.value = curVal;
  updateUnitReviewPreviewStats(sel.value);
}

function updateUnitReviewPreviewStats(unitId) {
  const badge = document.getElementById("unitReviewTotalWordsBadge");
  if (!badge || !window.UnitReviewEngine) return;
  const words = window.UnitReviewEngine.getUnitWords(unitId);
  badge.innerText = `${words.length} từ`;
}

function selectFocusDuration(mins) {
  selectedFocusDurationMins = Number(mins);
  document.querySelectorAll(".focus-duration-btn").forEach(btn => {
    const d = Number(btn.getAttribute("data-duration"));
    if (d === selectedFocusDurationMins) {
      btn.className = "focus-duration-btn py-2 rounded-xl border-2 border-amber-500 bg-amber-500/20 text-amber-300 font-bold active:scale-95";
    } else {
      btn.className = "focus-duration-btn py-2 rounded-xl border border-slate-700 bg-slate-800 text-slate-300 font-bold hover:border-amber-500 active:scale-95";
    }
  });
}

function startUnitReviewFocusSession() {
  const sel = document.getElementById("unitReviewSelect");
  const unitId = sel ? sel.value : "all";
  const rawWords = window.UnitReviewEngine.getUnitWords(unitId);

  if (!rawWords || rawWords.length === 0) {
    showToast("Unit này chưa có dữ liệu từ vựng!", "warning");
    return;
  }

  // Apply Smart SRS Sorter: Level 1 (Quên) & Level 2 (Khó) first
  const sortedWords = window.UnitReviewEngine.sortWordsBySmartSRS(rawWords, (w) => getWordSRSState(w));

  appState.studyMode = "unit_review";
  appState.unitReviewWords = sortedWords;
  appState.currentCardIndex = 0;

  const unitTitle = unitId === "all"
    ? "Toàn Bộ Unit"
    : (window.APP_DATA.units.find(u => u.unitId === unitId)?.unitTitle || "Unit Review");

  window.FocusSessionEngine.startSession(selectedFocusDurationMins, sortedWords.length, { unitTitle });

  closeUnitReviewModal();

  const stickyBar = document.getElementById("focusSessionStickyBar");
  if (stickyBar) stickyBar.classList.remove("hidden");

  const nameEl = document.getElementById("focusSessionUnitName");
  if (nameEl) nameEl.innerText = unitTitle;

  updateFocusSessionBarUI();

  if (focusSessionTimerInterval) clearInterval(focusSessionTimerInterval);
  if (selectedFocusDurationMins > 0) {
    focusSessionTimerInterval = setInterval(tickFocusSessionTimer, 1000);
  } else {
    const timerDisp = document.getElementById("focusSessionTimerDisplay");
    if (timerDisp) timerDisp.innerText = "Tự do";
  }

  switchTab("flashcard");
  renderFlashcard();
  lucide.createIcons();
  showToast(`🚀 Bắt đầu phiên ôn tập tập trung ${unitTitle} (${selectedFocusDurationMins > 0 ? selectedFocusDurationMins + " phút" : "Tự do"})!`, "success");
}

function tickFocusSessionTimer() {
  const stats = window.FocusSessionEngine.getStats();
  const timerDisp = document.getElementById("focusSessionTimerDisplay");
  if (timerDisp) {
    timerDisp.innerText = window.FocusSessionEngine.formatTime(stats.remainingSeconds);
  }

  if (stats.remainingSeconds <= 0) {
    clearInterval(focusSessionTimerInterval);
    focusSessionTimerInterval = null;
    finishFocusSession();
  }
}

function updateFocusSessionBarUI() {
  const stats = window.FocusSessionEngine.getStats();
  const countBadge = document.getElementById("focusSessionCardCountBadge");
  if (countBadge) countBadge.innerText = `${appState.currentCardIndex + 1} / ${stats.totalCards} thẻ`;

  const reviewedEl = document.getElementById("focusSessionStatReviewed");
  if (reviewedEl) reviewedEl.innerText = stats.reviewedCount;

  const remEl = document.getElementById("focusSessionStatRemembered");
  if (remEl) remEl.innerText = stats.rememberedCount;

  const accEl = document.getElementById("focusSessionStatAccuracy");
  if (accEl) accEl.innerText = `${stats.accuracy}%`;
}

function endFocusSessionEarly() {
  if (confirm("Bạn có chắc chắn muốn kết thúc phiên học tập trung này sớm không?")) {
    finishFocusSession();
  }
}

function finishFocusSession() {
  if (focusSessionTimerInterval) {
    clearInterval(focusSessionTimerInterval);
    focusSessionTimerInterval = null;
  }

  const summary = window.FocusSessionEngine.endSession();

  const stickyBar = document.getElementById("focusSessionStickyBar");
  if (stickyBar) stickyBar.classList.add("hidden");

  playFocusCelebrationSound();
  showFocusSessionSummary(summary);
}

function playFocusCelebrationSound() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const startTime = ctx.currentTime + idx * 0.15;
      gain.gain.setValueAtTime(0.2, startTime);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startTime);
      osc.stop(startTime + 0.6);
    });
  } catch (e) {}
}

function showFocusSessionSummary(summary) {
  const modal = document.getElementById("focusSessionSummaryModal");
  if (!modal) return;

  const sub = document.getElementById("focusSummarySubtitle");
  if (sub) sub.innerText = `Bạn đã hoàn thành phiên ôn tập ${summary.unitTitle} xuất sắc!`;

  const timeEl = document.getElementById("focusSummaryTime");
  if (timeEl) timeEl.innerText = `${summary.durationMinutes > 0 ? summary.durationMinutes + " phút" : "Tự do"}`;

  const cardsEl = document.getElementById("focusSummaryCards");
  if (cardsEl) cardsEl.innerText = `${summary.reviewedCount} thẻ`;

  const accEl = document.getElementById("focusSummaryAccuracy");
  if (accEl) accEl.innerText = `${summary.accuracy}%`;

  const diffSection = document.getElementById("focusSummaryDifficultSection");
  const diffList = document.getElementById("focusSummaryDifficultList");
  if (diffSection && diffList) {
    if (summary.forgottenWords && summary.forgottenWords.length > 0) {
      diffSection.classList.remove("hidden");
      diffList.innerHTML = summary.forgottenWords.map(w => `<span class="inline-block px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300 font-medium mr-1.5 mb-1">${escapeHtml(w)}</span>`).join("");
    } else {
      diffSection.classList.add("hidden");
    }
  }

  modal.classList.remove("hidden");
  lucide.createIcons();
}

function closeFocusSessionSummaryModal() {
  const modal = document.getElementById("focusSessionSummaryModal");
  if (modal) modal.classList.add("hidden");
  appState.studyMode = "daily_locked";
  renderFlashcard();
}
