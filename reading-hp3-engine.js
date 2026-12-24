/**
 * ReadingHp3Engine
 * Renders BỘ 28 ĐỀ THI THỬ TIẾNG ANH (HP3) — PHẦN READING (840 câu, 14 ngày 18/12–31/12)
 * Matches the official HP3 exam paper structure (Part 1 Cloze, Part 2 True/False A/B, Part 3 Reading MCQ)
 * with 40-minute timer, daily deadline tracking, instant /10.0 scoring, and detailed explanations.
 */
(function (window) {
  'use strict';

  const STORAGE_KEY_BASE = 'EMH_HP3_READING_PROGRESS_V1';

  const state = {
    currentExamId: 1,
    timerInterval: null,
    secondsLeft: 40 * 60,
    timerRunning: false,
    scheduleOpen: false,
    draftAnswers: {} // { [examId]: { p1_1: 'A', ... } }
  };

  function getActiveEmail() {
    try {
      const em = (window.appState && window.appState.currentUser && window.appState.currentUser.email)
        || localStorage.getItem('EMH_ACTIVE_ACCOUNT_EMAIL')
        || 'guest';
      return String(em).trim().toLowerCase() || 'guest';
    } catch (e) {
      return 'guest';
    }
  }

  function getStorageKey() {
    return `${STORAGE_KEY_BASE}_${getActiveEmail()}`;
  }

  function loadProgress() {
    try {
      const raw = localStorage.getItem(getStorageKey());
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  function saveProgress(prog) {
    try {
      localStorage.setItem(getStorageKey(), JSON.stringify(prog || {}));
    } catch (e) {}
  }

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getData() {
    return window.READING_HP3_DATA || { title: 'BỘ 28 ĐỀ THI THỬ TIẾNG ANH (HP3) — PHẦN READING', days: [], exams: [] };
  }

  function getTodayDdMm() {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}`;
  }

  function getTodayDayObj() {
    const data = getData();
    if (!data.days || !data.days.length) return null;
    const ddmm = getTodayDdMm();
    const exact = data.days.find(d => d.date === ddmm);
    if (exact) return exact;
    // Before 18/12 -> Day 1; after 31/12 -> Day 14
    const now = new Date();
    const m = now.getMonth() + 1;
    const d = now.getDate();
    if (m === 12 && d < 18) return data.days[0];
    if (m === 12 && d > 31) return data.days[data.days.length - 1];
    return data.days[0];
  }

  function getScheduleStatus() {
    const data = getData();
    const prog = loadProgress();
    const todayDay = getTodayDayObj();
    const todayExams = todayDay
      ? todayDay.examIds.map(id => data.exams.find(e => e.id === id)).filter(Boolean)
      : [];
    const completedTodayCount = todayExams.filter(e => prog[e.id] && prog[e.id].submitted).length;
    const allDoneExams = (data.exams || []).filter(e => prog[e.id] && prog[e.id].submitted);
    const avgScore = allDoneExams.length
      ? (allDoneExams.reduce((acc, e) => acc + (Number(prog[e.id].score) || 0), 0) / allDoneExams.length).toFixed(1)
      : null;

    return {
      todayDateStr: todayDay ? todayDay.date : getTodayDdMm(),
      todayDayNum: todayDay ? todayDay.day : 1,
      todayExams: todayExams.map(e => ({
        id: e.id,
        code: e.code,
        date: e.date,
        topics: e.topics,
        done: Boolean(prog[e.id] && prog[e.id].submitted),
        score: prog[e.id] && prog[e.id].submitted ? prog[e.id].score : null
      })),
      completedTodayCount,
      totalTodayCount: todayExams.length || 2,
      totalExamsDone: allDoneExams.length,
      totalExams: (data.exams || []).length || 28,
      avgScore
    };
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  function stopTimer() {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
    state.timerRunning = false;
  }

  function updateTimerDisplay() {
    const el = document.getElementById('hp3ExamTimerDisplay');
    const btn = document.getElementById('hp3ExamTimerBtn');
    if (el) {
      el.textContent = formatTime(state.secondsLeft);
      el.className = state.secondsLeft <= 300
        ? 'font-mono font-extrabold text-sm sm:text-base text-rose-600'
        : 'font-mono font-extrabold text-sm sm:text-base text-indigo-700';
    }
    if (btn) {
      btn.textContent = state.timerRunning ? '⏸️ Tạm dừng' : '▶️ Bắt đầu 40:00';
    }
  }

  function toggleTimer() {
    if (state.timerRunning) {
      stopTimer();
      updateTimerDisplay();
      return;
    }
    state.timerRunning = true;
    updateTimerDisplay();
    state.timerInterval = setInterval(() => {
      if (state.secondsLeft > 0) {
        state.secondsLeft -= 1;
        updateTimerDisplay();
      } else {
        stopTimer();
        updateTimerDisplay();
        if (typeof window.showToast === 'function') {
          window.showToast('⏰ Đã hết 40 phút làm bài! Hãy bấm Nộp bài để xem điểm.', 'warning');
        }
      }
    }, 1000);
  }

  function resetTimer() {
    stopTimer();
    state.secondsLeft = 40 * 60;
    updateTimerDisplay();
  }

  function getExamAnswersMap(examId) {
    const prog = loadProgress();
    if (prog[examId] && prog[examId].submitted && prog[examId].answers) {
      return prog[examId].answers;
    }
    if (!state.draftAnswers[examId]) state.draftAnswers[examId] = {};
    return state.draftAnswers[examId];
  }

  function selectAnswer(examId, qKey, letter) {
    const prog = loadProgress();
    if (prog[examId] && prog[examId].submitted) return; // locked until retry
    if (!state.draftAnswers[examId]) state.draftAnswers[examId] = {};
    state.draftAnswers[examId][qKey] = letter;
    render();
  }

  function submitExam(examId) {
    const data = getData();
    const exam = (data.exams || []).find(e => e.id === examId);
    if (!exam) return;

    const answers = { ...(state.draftAnswers[examId] || {}) };
    const p1Correct = exam.part1.questions.filter(q => answers[`p1_${q.num}`] === q.answer).length;
    const p2Correct = exam.part2.questions.filter(q => answers[`p2_${q.num}`] === q.answer).length;
    const p3Correct = exam.part3.questions.filter(q => answers[`p3_${q.num}`] === q.answer).length;

    const totalCorrect = p1Correct + p2Correct + p3Correct;
    const rawScore = p1Correct * 0.3 + p2Correct * 0.4 + p3Correct * 0.3;
    const score = Number(rawScore.toFixed(1));
    const durationSec = Math.max(0, 40 * 60 - state.secondsLeft);

    stopTimer();

    const prog = loadProgress();
    prog[examId] = {
      submitted: true,
      score,
      totalCorrect,
      p1Correct,
      p2Correct,
      p3Correct,
      answers,
      durationSec,
      completedAt: new Date().toISOString()
    };
    saveProgress(prog);

    // Update daily mission & streak engine: require completing BOTH 2 assigned exams for the day
    const sched = getScheduleStatus();
    if (sched.completedTodayCount >= sched.totalTodayCount) {
      if (typeof window.markDailyStreakTaskCompleted === 'function') {
        try {
          window.markDailyStreakTaskCompleted('reading');
        } catch (e) {}
      }
      if (typeof window.setDayMissionStatus === 'function' && window.missionRegistry) {
        try {
          window.setDayMissionStatus(window.missionRegistry.currentDay || 1, {
            readingDone: true,
            readingDoneCount: sched.completedTodayCount
          }, { skipStreakHook: true });
        } catch (e) {}
      }
    } else if (typeof window.setDayMissionStatus === 'function' && window.missionRegistry) {
      try {
        window.setDayMissionStatus(window.missionRegistry.currentDay || 1, {
          readingDone: false,
          readingDoneCount: sched.completedTodayCount
        }, { skipStreakHook: true });
      } catch (e) {}
    }

    if (typeof window.updateDailyMissionUI === 'function') {
      try { window.updateDailyMissionUI(); } catch (e) {}
    }
    if (typeof window.showToast === 'function') {
      const msg = sched.completedTodayCount >= sched.totalTodayCount
        ? `🎉 Đã chấm Đề ${exam.code}: ${score}/10.0 (${totalCorrect}/30 câu đúng) — Hoàn thành đủ 2/2 đề Reading hôm nay!`
        : `✓ Đã chấm Đề ${exam.code}: ${score}/10.0 (${totalCorrect}/30 câu đúng) — Tiến độ hôm nay: ${sched.completedTodayCount}/${sched.totalTodayCount} đề.`;
      window.showToast(msg, 'success');
    }

    render();
    const resBanner = document.getElementById('hp3ExamResultBanner');
    if (resBanner && typeof resBanner.scrollIntoView === 'function') {
      resBanner.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function retryExam(examId) {
    const prog = loadProgress();
    delete prog[examId];
    saveProgress(prog);
    state.draftAnswers[examId] = {};
    resetTimer();
    render();
  }

  function openExam(examId) {
    const id = parseInt(examId, 10) || 1;
    if (state.currentExamId !== id) {
      stopTimer();
      state.secondsLeft = 40 * 60;
      state.currentExamId = id;
    }
    if (typeof window.switchTab === 'function') {
      const curTab = window.appState && window.appState.activeTab;
      if (curTab !== 'reading' && curTab !== 'reader') {
        window.switchTab('reading');
        return;
      }
    }
    render();
  }

  function selectDay(dayNum) {
    const data = getData();
    const dayObj = (data.days || []).find(d => d.day === Number(dayNum));
    if (dayObj && dayObj.examIds && dayObj.examIds.length) {
      openExam(dayObj.examIds[0]);
    }
  }

  function toggleScheduleDrawer() {
    state.scheduleOpen = !state.scheduleOpen;
    render();
  }

  function renderPart1TextWithBlanks(paragraphs, answers, submitted, questions) {
    const qByNum = {};
    questions.forEach(q => { qByNum[q.num] = q; });

    return paragraphs.map(p => {
      const html = esc(p).replace(/\((\d{1,2})\)_+/g, (_, numStr) => {
        const n = parseInt(numStr, 10);
        const q = qByNum[n];
        const chosen = answers[`p1_${n}`];
        if (!q) return `<strong>(${n})_____</strong>`;
        if (submitted) {
          const isOk = chosen === q.answer;
          const cls = isOk
            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
            : 'bg-rose-100 text-rose-800 border-rose-300';
          const text = isOk
            ? `${q.answer}. ${esc(q.options[q.answer])}`
            : `${chosen ? chosen + ' ✗ → ' : ''}${q.answer}. ${esc(q.options[q.answer])}`;
          return `<span class="inline-flex items-center px-1.5 py-0.5 rounded border text-xs font-bold ${cls}">(${n}) ${text}</span>`;
        }
        if (chosen) {
          return `<span class="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-300 text-xs font-bold">(${n}) ${chosen}. ${esc(q.options[chosen])}</span>`;
        }
        return `<span class="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-300 text-xs font-bold">(${n}) _____</span>`;
      });
      return `<p class="text-sm leading-relaxed text-[#221c2b] mb-3">${html}</p>`;
    }).join('');
  }

  function render() {
    const container = document.getElementById('tab-reading') || document.getElementById('tab-reader');
    if (!container) return;

    const data = getData();
    const exams = data.exams || [];
    if (!exams.length) {
      container.innerHTML = `<div class="pv-card p-6 text-center text-sm text-slate-600">Đang tải bộ 28 đề Reading HP3...</div>`;
      return;
    }

    const prog = loadProgress();
    const sched = getScheduleStatus();
    const exam = exams.find(e => e.id === state.currentExamId) || exams[0];
    state.currentExamId = exam.id;
    const examProg = prog[exam.id];
    const submitted = Boolean(examProg && examProg.submitted);
    const answers = getExamAnswersMap(exam.id);
    const answeredCount = Object.keys(answers).filter(k => answers[k]).length;

    // 1. Top Today Deadline & Roadmap Bar
    const todayPillsHtml = sched.todayExams.map(te => {
      const isCur = te.id === exam.id;
      const badgeCls = te.done
        ? 'bg-emerald-600 text-white border-emerald-700'
        : (isCur ? 'bg-indigo-600 text-white border-indigo-700' : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50');
      return `
        <button type="button" onclick="ReadingHp3Engine.openExam(${te.id})"
          class="px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${badgeCls}">
          <span>${te.done ? '✓' : '📝'} Đề ${esc(te.code)}</span>
          ${te.done ? `<span class="px-1.5 py-0.5 rounded bg-white/20 text-[10px]">${te.score}/10</span>` : ''}
        </button>
      `;
    }).join('');

    // 2. 14-Day Schedule Table (matching PDF Pages 1-2)
    const scheduleRowsHtml = exams.map(ex => {
      const ep = prog[ex.id];
      const isDone = Boolean(ep && ep.submitted);
      const isToday = ex.date === sched.todayDateStr;
      const isCur = ex.id === exam.id;
      const rowCls = isCur
        ? 'bg-indigo-50/90 border-l-4 border-l-indigo-600'
        : (isToday ? 'bg-amber-50/70' : 'hover:bg-slate-50');
      return `
        <tr onclick="ReadingHp3Engine.openExam(${ex.id})" class="border-b border-slate-200 cursor-pointer transition ${rowCls}">
          <td class="py-2 px-2.5 text-xs font-bold whitespace-nowrap ${isToday ? 'text-amber-800' : 'text-slate-700'}">
            ${esc(ex.date)} ${isToday ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 text-[10px]">Hôm nay</span>' : ''}
          </td>
          <td class="py-2 px-2.5 text-xs font-extrabold whitespace-nowrap text-indigo-700">Đề ${esc(ex.code)}</td>
          <td class="py-2 px-2.5 text-xs text-slate-700">${esc(ex.topics)}</td>
          <td class="py-2 px-2.5 text-xs font-bold whitespace-nowrap text-center ${isDone ? 'text-emerald-700' : 'text-slate-400'}">
            ${isDone ? `${ep.score} / 10` : '___ / 10'}
          </td>
          <td class="py-2 px-2.5 text-right whitespace-nowrap">
            <span class="px-2 py-1 rounded-lg text-[11px] font-bold ${isDone ? 'bg-emerald-100 text-emerald-800' : (isCur ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700')}">
              ${isDone ? 'Xem lại' : (isCur ? 'Đang làm' : 'Làm bài')}
            </span>
          </td>
        </tr>
      `;
    }).join('');

    // 3. Exam Quick Select Options
    const selectOptionsHtml = exams.map(ex => {
      const ep = prog[ex.id];
      const mark = (ep && ep.submitted) ? `✓ (${ep.score}/10) ` : (ex.date === sched.todayDateStr ? '🎯 [Hôm nay] ' : '');
      return `<option value="${ex.id}" ${ex.id === exam.id ? 'selected' : ''}>${mark}Ngày ${esc(ex.date)} · Mã đề ${esc(ex.code)} — ${esc(ex.topics)}</option>`;
    }).join('');

    // 4. Question Pills Strip (30 questions)
    const buildPills = (prefix, count) => {
      let html = '';
      for (let i = 1; i <= count; i++) {
        const k = `${prefix}_${i}`;
        const chosen = answers[k];
        let cls = 'bg-slate-100 text-slate-600 border-slate-200';
        if (submitted) {
          const qObj = (prefix === 'p1' ? exam.part1 : prefix === 'p2' ? exam.part2 : exam.part3).questions[i - 1];
          cls = (chosen === qObj.answer)
            ? 'bg-emerald-600 text-white border-emerald-700'
            : 'bg-rose-600 text-white border-rose-700';
        } else if (chosen) {
          cls = 'bg-indigo-600 text-white border-indigo-700';
        }
        html += `<a href="#hp3_${k}" class="w-6 h-6 rounded text-[11px] font-bold border flex items-center justify-center ${cls}">${i}</a>`;
      }
      return html;
    };

    // 5. Part 1 Table Rows (matching PDF table)
    const p1RowsHtml = exam.part1.questions.map(q => {
      const k = `p1_${q.num}`;
      const chosen = answers[k];
      const cellsHtml = ['A', 'B', 'C', 'D'].map((letter, idx) => {
        const isChosen = chosen === letter;
        const isCorrect = q.answer === letter;
        let cellCls = 'bg-white hover:bg-indigo-50/70 text-[#221c2b] border-slate-300';
        if (submitted) {
          if (isCorrect) cellCls = 'bg-emerald-100 text-emerald-900 border-emerald-500 font-bold';
          else if (isChosen && !isCorrect) cellCls = 'bg-rose-100 text-rose-900 border-rose-500 line-through';
        } else if (isChosen) {
          cellCls = 'bg-indigo-600 text-white border-indigo-700 font-bold shadow-xs';
        }
        const prefix = idx === 0 ? `${q.num}. ` : '';
        return `
          <td class="p-0 border border-slate-300">
            <button type="button" onclick="ReadingHp3Engine.selectAnswer(${exam.id}, '${k}', '${letter}')"
              class="w-full text-left px-2.5 py-2 text-xs transition cursor-pointer ${cellCls}">
              ${prefix}${letter}. ${esc(q.options[letter])}
            </button>
          </td>
        `;
      }).join('');

      const expRow = submitted ? `
        <tr class="bg-slate-50">
          <td colspan="4" class="px-3 py-1.5 text-[11px] border border-slate-300 ${chosen === q.answer ? 'text-emerald-800 bg-emerald-50/60' : 'text-rose-800 bg-rose-50/60'}">
            <strong>Câu ${q.num}:</strong> ${esc(q.explanation)}
          </td>
        </tr>
      ` : '';

      return `<tr id="hp3_${k}">${cellsHtml}</tr>${expRow}`;
    }).join('');

    // 6. Part 2 Statements (1..10) + Passage below
    const p2QuestionsHtml = exam.part2.questions.map(q => {
      const k = `p2_${q.num}`;
      const chosen = answers[k];
      const mkBtn = (letter, label) => {
        const isChosen = chosen === letter;
        const isCorrect = q.answer === letter;
        let cls = 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50';
        if (submitted) {
          if (isCorrect) cls = 'bg-emerald-600 text-white border-emerald-700';
          else if (isChosen && !isCorrect) cls = 'bg-rose-600 text-white border-rose-700';
        } else if (isChosen) {
          cls = 'bg-indigo-600 text-white border-indigo-700';
        }
        return `
          <button type="button" onclick="ReadingHp3Engine.selectAnswer(${exam.id}, '${k}', '${letter}')"
            class="px-2.5 py-1 rounded-lg border text-xs font-bold transition cursor-pointer shrink-0 ${cls}">
            ${label}
          </button>
        `;
      };
      const expHtml = submitted ? `
        <div class="mt-1.5 p-2 rounded-lg text-[11px] border ${chosen === q.answer ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}">
          <strong>Đáp án:</strong> ${esc(q.explanation)}
        </div>
      ` : '';

      return `
        <div id="hp3_${k}" class="p-2.5 rounded-xl bg-slate-50/70 border border-slate-200/90 space-y-1.5">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div class="text-xs sm:text-sm text-[#221c2b] font-medium leading-snug">
              <strong class="text-indigo-800">${q.num}.</strong> ${esc(q.statement)}
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              ${mkBtn('A', 'A · Correct')}
              ${mkBtn('B', 'B · Incorrect')}
            </div>
          </div>
          ${expHtml}
        </div>
      `;
    }).join('');

    // 7. Part 3 Passage + 10 MCQ Questions
    const p3QuestionsHtml = exam.part3.questions.map(q => {
      const k = `p3_${q.num}`;
      const chosen = answers[k];
      const optsHtml = ['A', 'B', 'C', 'D'].map(letter => {
        const isChosen = chosen === letter;
        const isCorrect = q.answer === letter;
        let cls = 'bg-white text-slate-800 border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40';
        if (submitted) {
          if (isCorrect) cls = 'bg-emerald-50 text-emerald-900 border-emerald-500 font-bold';
          else if (isChosen && !isCorrect) cls = 'bg-rose-50 text-rose-900 border-rose-500';
        } else if (isChosen) {
          cls = 'bg-indigo-600 text-white border-indigo-700 font-bold';
        }
        return `
          <button type="button" onclick="ReadingHp3Engine.selectAnswer(${exam.id}, '${k}', '${letter}')"
            class="w-full text-left px-3 py-2 rounded-lg border text-xs sm:text-sm transition cursor-pointer ${cls}">
            <span class="font-extrabold mr-1">${letter}.</span> ${esc(q.options[letter])}
          </button>
        `;
      }).join('');

      const expHtml = submitted ? `
        <div class="mt-2 p-2.5 rounded-lg text-[11px] border ${chosen === q.answer ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}">
          <strong>Giải thích:</strong> ${esc(q.explanation)}
        </div>
      ` : '';

      return `
        <div id="hp3_${k}" class="p-3 rounded-xl bg-slate-50/70 border border-slate-200 space-y-2">
          <div class="text-xs sm:text-sm font-bold text-[#221c2b]">
            ${q.num}. ${esc(q.prompt)}
          </div>
          <div class="grid grid-cols-1 gap-1.5">${optsHtml}</div>
          ${expHtml}
        </div>
      `;
    }).join('');

    container.innerHTML = `
      <!-- 1. HERO & DAILY DEADLINE SCHEDULE BAR -->
      <div class="pv-card p-4 sm:p-5 space-y-3">
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div class="space-y-1">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                📖 BỘ 28 ĐỀ READING HP3 (840 CÂU)
              </span>
              <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                Đã xong: ${sched.totalExamsDone}/${sched.totalExams} đề ${sched.avgScore ? `· TB ${sched.avgScore}/10` : ''}
              </span>
            </div>
            <h2 class="text-lg sm:text-xl font-extrabold text-[#221c2b]">${esc(data.title)}</h2>
            <p class="text-xs text-[#5f5870]">${esc(data.subtitle)}</p>
          </div>

          <button type="button" onclick="ReadingHp3Engine.toggleScheduleDrawer()"
            class="ni-nav-btn text-xs font-bold shrink-0 self-start md:self-center">
            📅 ${state.scheduleOpen ? 'Thu gọn Lộ trình 14 ngày' : 'Xem Bảng Lộ trình 14 ngày (18/12–31/12)'}
          </button>
        </div>

        <!-- Today's Deadline Strip -->
        <div class="p-3 rounded-xl bg-amber-50/80 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <div class="text-xs font-extrabold text-amber-900 flex items-center gap-1.5 flex-wrap">
              <span>🎯 Deadline Hôm Nay (${esc(sched.todayDateStr)} · Ngày ${sched.todayDayNum}/14 · Hạn 23:59):</span>
              <span class="px-2 py-0.5 rounded-full text-[10px] ${sched.completedTodayCount >= sched.totalTodayCount ? 'bg-emerald-600 text-white' : 'bg-white text-amber-800 border border-amber-300'}">
                ${sched.completedTodayCount}/${sched.totalTodayCount} đề hoàn thành
              </span>
            </div>
            <div class="text-[11px] text-amber-800 mt-0.5">Mỗi ngày hoàn thành 2 đề được phân công để tích Streak và ôn phủ đủ 8 Unit Speakout B1+.</div>
          </div>
          <div class="flex items-center gap-2 flex-wrap shrink-0">${todayPillsHtml}</div>
        </div>

        <!-- Exam Selector Dropdown -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div class="flex items-center gap-2 flex-1 min-w-0">
            <label class="text-xs font-bold text-slate-600 shrink-0">Chọn đề:</label>
            <select id="hp3ExamSelect" onchange="ReadingHp3Engine.openExam(this.value)"
              class="ni-input text-xs font-semibold py-1.5 px-2.5 flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-lg">
              ${selectOptionsHtml}
            </select>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="text-xs font-bold text-slate-600">⏱️</span>
            <span id="hp3ExamTimerDisplay" class="font-mono font-extrabold text-sm sm:text-base text-indigo-700">${formatTime(state.secondsLeft)}</span>
            <button type="button" id="hp3ExamTimerBtn" onclick="ReadingHp3Engine.toggleTimer()" class="ni-nav-btn text-xs font-bold py-1 px-2.5">
              ${state.timerRunning ? '⏸️ Tạm dừng' : '▶️ Bắt đầu 40:00'}
            </button>
            <button type="button" onclick="ReadingHp3Engine.resetTimer()" class="ni-nav-btn text-xs py-1 px-2" title="Đặt lại 40 phút">↺</button>
          </div>
        </div>

        <!-- Collapsible 14-Day Schedule Table (Pages 1-2 of PDF) -->
        ${state.scheduleOpen ? `
          <div class="overflow-x-auto border border-slate-200 rounded-xl mt-2">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="bg-indigo-50 text-indigo-950 text-xs font-extrabold border-b border-slate-300">
                  <th class="py-2 px-2.5">Ngày</th>
                  <th class="py-2 px-2.5">Mã đề</th>
                  <th class="py-2 px-2.5">Chủ đề trọng tâm (Speakout B1+ &amp; Ma trận HP3)</th>
                  <th class="py-2 px-2.5 text-center">Điểm / 10</th>
                  <th class="py-2 px-2.5 text-right">Làm bài</th>
                </tr>
              </thead>
              <tbody>${scheduleRowsHtml}</tbody>
            </table>
          </div>
        ` : ''}
      </div>

      <!-- 2. RESULT BANNER (IF SUBMITTED) -->
      ${submitted ? `
        <div id="hp3ExamResultBanner" class="pv-card p-4 border-2 border-emerald-400 bg-emerald-50/70 space-y-2">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div class="text-xs font-bold text-emerald-700 uppercase">Kết quả chấm bài · Mã đề ${esc(exam.code)}</div>
              <div class="text-2xl font-black text-emerald-900">${examProg.score} / 10.0 điểm <span class="text-sm font-bold text-emerald-700">(${examProg.totalCorrect}/30 câu đúng)</span></div>
            </div>
            <button type="button" onclick="ReadingHp3Engine.retryExam(${exam.id})" class="ni-nav-btn text-xs font-bold bg-white border-emerald-300 text-emerald-800">
              🔄 Làm lại Đề ${esc(exam.code)}
            </button>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <div class="p-2 rounded-lg bg-white border border-emerald-200 font-semibold text-slate-700">Part 1 (0.3đ/câu): <strong>${examProg.p1Correct}/10</strong> (${(examProg.p1Correct * 0.3).toFixed(1)}đ)</div>
            <div class="p-2 rounded-lg bg-white border border-emerald-200 font-semibold text-slate-700">Part 2 (0.4đ/câu): <strong>${examProg.p2Correct}/10</strong> (${(examProg.p2Correct * 0.4).toFixed(1)}đ)</div>
            <div class="p-2 rounded-lg bg-white border border-emerald-200 font-semibold text-slate-700">Part 3 (0.3đ/câu): <strong>${examProg.p3Correct}/10</strong> (${(examProg.p3Correct * 0.3).toFixed(1)}đ)</div>
          </div>
        </div>
      ` : ''}

      <!-- 3. OFFICIAL EXAM PAPER (EXACT PDF FORMAT) -->
      <div class="pv-card p-4 sm:p-6 space-y-6">
        <!-- Official Exam Header -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-4 border-b-2 border-slate-300 text-xs">
          <div class="text-center sm:text-left space-y-0.5">
            <div class="font-bold text-slate-700 uppercase">BỘ CÔNG AN</div>
            <div class="font-extrabold text-[#221c2b] uppercase">HỌC VIỆN KỸ THUẬT VÀ CÔNG NGHỆ AN NINH</div>
          </div>
          <div class="text-center sm:text-right space-y-0.5">
            <div class="font-extrabold text-[#221c2b] uppercase">ĐỀ THI THỬ KẾT THÚC HỌC PHẦN</div>
            <div class="text-slate-700 font-semibold">Học phần: Tiếng Anh (HP3) - Phần Reading</div>
            <div class="text-slate-600">Hình thức: Trắc nghiệm | Số câu: 30 câu | Thời gian làm bài: 40 phút</div>
          </div>
        </div>

        <div class="text-center space-y-1">
          <h3 class="text-lg sm:text-xl font-black text-[#221c2b]">Mã đề: ${esc(exam.code)}</h3>
          <p class="text-xs italic text-slate-600">(Ngày ${esc(exam.date)} — ${esc(exam.topics)})</p>
          <p class="text-xs font-bold text-slate-700">Thời gian làm bài: 40 phút | Tổng số câu hỏi: 30 câu | Thang điểm: 10</p>
        </div>

        <!-- Quick 30-Question Navigation Strip -->
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <div class="flex items-center justify-between flex-wrap gap-2 text-[11px] font-bold text-slate-600">
            <span>Bảng điều hướng 30 câu (${answeredCount}/30 đã chọn)</span>
            <span class="text-indigo-700">Part 1 (3đ) · Part 2 (4đ) · Part 3 (3đ)</span>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <div class="flex items-center gap-1 flex-wrap"><span class="text-[11px] font-extrabold text-slate-700 mr-1">P1:</span>${buildPills('p1', 10)}</div>
            <div class="flex items-center gap-1 flex-wrap"><span class="text-[11px] font-extrabold text-slate-700 mr-1">P2:</span>${buildPills('p2', 10)}</div>
            <div class="flex items-center gap-1 flex-wrap"><span class="text-[11px] font-extrabold text-slate-700 mr-1">P3:</span>${buildPills('p3', 10)}</div>
          </div>
        </div>

        <!-- PART 1 -->
        <div class="space-y-3 pt-2">
          <h4 class="text-sm sm:text-base font-extrabold text-[#221c2b] border-b border-slate-200 pb-1.5">${esc(exam.part1.instruction)}</h4>
          <h5 class="text-sm sm:text-base font-extrabold text-center text-indigo-900">${esc(exam.part1.title)}</h5>
          <div>${renderPart1TextWithBlanks(exam.part1.paragraphs, answers, submitted, exam.part1.questions)}</div>
          <div class="overflow-x-auto rounded-xl border border-slate-300">
            <table class="w-full border-collapse table-fixed min-w-[320px]">
              <tbody>${p1RowsHtml}</tbody>
            </table>
          </div>
        </div>

        <!-- PART 2 -->
        <div class="space-y-3 pt-4 border-t-2 border-slate-200">
          <h4 class="text-sm sm:text-base font-extrabold text-[#221c2b] border-b border-slate-200 pb-1.5">${esc(exam.part2.instruction)}</h4>
          <div class="text-xs text-slate-700 font-semibold space-y-0.5 pl-2">
            <div>• If it is correct, mark <strong>A</strong> on your answer sheet.</div>
            <div>• If it is not correct, mark <strong>B</strong> on your answer sheet.</div>
          </div>
          <div class="space-y-2">${p2QuestionsHtml}</div>
          <div class="pt-3 space-y-2">
            <h5 class="text-sm sm:text-base font-extrabold text-center text-indigo-900">${esc(exam.part2.title)}</h5>
            ${exam.part2.paragraphs.map(p => `<p class="text-sm leading-relaxed text-[#221c2b]">${esc(p)}</p>`).join('')}
          </div>
        </div>

        <!-- PART 3 -->
        <div class="space-y-3 pt-4 border-t-2 border-slate-200">
          <h4 class="text-sm sm:text-base font-extrabold text-[#221c2b] border-b border-slate-200 pb-1.5">${esc(exam.part3.instruction)}</h4>
          <div class="space-y-2">
            <h5 class="text-sm sm:text-base font-extrabold text-center text-indigo-900">${esc(exam.part3.title)}</h5>
            ${exam.part3.paragraphs.map(p => `<p class="text-sm leading-relaxed text-[#221c2b]">${esc(p)}</p>`).join('')}
          </div>
          <div class="space-y-3 pt-2">${p3QuestionsHtml}</div>
        </div>

        <!-- SUBMIT BAR -->
        <div class="pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div class="text-xs text-slate-600 font-semibold">
            Đã trả lời: <strong>${answeredCount}/30</strong> câu · Part 1 (0.3đ) + Part 2 (0.4đ) + Part 3 (0.3đ)
          </div>
          ${submitted
            ? `<button type="button" onclick="ReadingHp3Engine.retryExam(${exam.id})" class="ni-submit-btn w-full sm:w-auto justify-center text-xs">🔄 Làm Lại Đề ${esc(exam.code)}</button>`
            : `<button type="button" id="hp3SubmitBtn" onclick="ReadingHp3Engine.submitExam(${exam.id})" class="ni-submit-btn w-full sm:w-auto justify-center text-xs">📝 Nộp Bài &amp; Chấm Điểm (${answeredCount}/30)</button>`
          }
        </div>
      </div>
    `;
  }

  function init() {
    // Auto-select today's first unfinished exam if first visit
    const sched = getScheduleStatus();
    if (sched.todayExams && sched.todayExams.length) {
      const nextUnfinished = sched.todayExams.find(e => !e.done) || sched.todayExams[0];
      if (nextUnfinished && state.currentExamId === 1) {
        const prog = loadProgress();
        if (!prog[1]) {
          state.currentExamId = nextUnfinished.id;
        }
      }
    }
    render();
  }

  window.ReadingHp3Engine = {
    init,
    render,
    openExam,
    selectDay,
    selectAnswer,
    submitExam,
    retryExam,
    toggleTimer,
    resetTimer,
    toggleScheduleDrawer,
    getScheduleStatus
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => setTimeout(init, 50));
    } else {
      setTimeout(init, 50);
    }
  }
})(window);
