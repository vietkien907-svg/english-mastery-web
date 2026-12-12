/**
 * speaking-engine.js - IELTS Speaking AI Examiner Studio
 * Complete Suite inspired by Night IELTS Speaking:
 * - 46 Part 1 Topics (523 questions)
 * - 67 Part 2 Cue Cards with 1-min Prep Countdown Timer + Scratchpad Notes + 2-min Speaking Timer
 * - 621 Part 3 In-depth Discussion Questions
 * - Full Simulated Mock Test Mode (Part 1 -> Part 2 Cue Card -> Part 3)
 * - Real-time Search & Filter across all 1,211 questions
 * - Topic Progress Dots (.fc-dots) tracking completed attempts
 * - In-Browser Audio Recording (MediaRecorder) + Audio Playback
 * - Live Web Speech API Speech-to-Text Transcription
 * - Cloud AI Scoring via Groq Whisper + Llama 3 (BYOK - Bring Your Own Key)
 * - Built-in Intelligent Heuristic Evaluator (Runs instantly with zero setup)
 * - 4 Official Criteria (Fluency, Lexical, Grammar, Pronunciation) + Band 8.0+ Model Upgrade
 * - Side-by-side Grammar & Vocabulary Error Correction Table
 * - Practice History & Audio Review
 */

(function (window) {
  'use strict';

  // Storage Keys
  const STORAGE_GROQ_KEY = 'user_groq_api_key';
  const STORAGE_SPEAKING_HISTORY = 'speaking_practice_history_v1';
  const STORAGE_CUE_NOTES = 'speaking_cue_card_notes_v1';
  const STORAGE_DONE_QUESTIONS = 'speaking_done_questions_v1';

  // State Management
  const state = {
    currentPart: '1', // '1', '2', '3', 'mock'
    currentTopicIndex: 0,
    currentQuestionIndex: 0,
    searchQuery: '',
    
    // Mock Test State
    isMockMode: false,
    mockStep: 0,
    mockQuestions: [],
    mockResults: [],
    
    // Media & Recording ('voice' | 'text')
    answerMode: 'voice',
    preferTextTranscript: false,
    mediaRecorder: null,
    pcmStream: null,
    pcmContext: null,
    pcmSource: null,
    pcmProcessor: null,
    pcmGain: null,
    pcmChunks: [],
    pcmSampleRate: 16000,
    usingPcmWav: false,
    audioChunks: [],
    audioBlob: null,
    audioUrl: null,
    isRecording: false,
    recordingStartTime: null,
    recordingTimerInterval: null,
    speakingDurationSec: 0,
    
    // Speech Recognition
    recognition: null,
    liveTranscript: '',
    
    // Prep Timer (Part 2)
    prepTimerInterval: null,
    prepSecondsLeft: 60,
    isPrepRunning: false,

    // Source Switcher: 'speakout' (Speakout B1+ Unit 1-8) or 'forecast' (IELTS Forecast)
    currentSource: 'speakout',
    selectedCueCardIndex: {},

    // Idea & Vocabulary Accordion (Night IELTS)
    ideaBand: '7.5',
    isIdeaOpen: false,
    ideaCache: {},
    isIdeaLoading: false,
    
    // Scoring
    isScoring: false,
    currentEvaluation: null
  };

  // Helper: Groq API Key
  function getGroqKey() {
    try {
      return localStorage.getItem(STORAGE_GROQ_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  function setGroqKey(key) {
    try {
      if (key) localStorage.setItem(STORAGE_GROQ_KEY, key.trim());
      else localStorage.removeItem(STORAGE_GROQ_KEY);
    } catch (e) {}
  }

  // Helper: Completed Questions Registry
  function getDoneQuestions() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_DONE_QUESTIONS) || '{}');
    } catch (e) {
      return {};
    }
  }

  function markQuestionDone(qText, band) {
    if (!qText) return;
    try {
      const done = getDoneQuestions();
      done[qText.trim()] = {
        date: Date.now(),
        band: band || 6.5
      };
      localStorage.setItem(STORAGE_DONE_QUESTIONS, JSON.stringify(done));
    } catch (e) {}
  }


  function getEmbeddedFallbackForecast() {
    return {
      id: 'speakout_b1plus_personal',
      name: 'Lead-in + Unit 1–8 Cá Nhân Hóa (Dễ Nói Band 7.5)',
      range: 'Lead-in + 8 Units · Band 7.5',
      p1: [
        { t: 'Lead-in: Study, Work & Learning English', q: ['Do you work or are you a student?', 'What is your major, and why did you choose it?', 'Do you enjoy learning English? Why or why not?', 'What part of learning English do you find most difficult?'] },
        { t: 'Unit 1: Me & Mine', q: ['What’s the best present you’ve ever received?', 'Are you good at choosing gifts for other people?', 'Do you think it’s important to celebrate birthdays or special days with gifts?', 'Which things in your home are most important to you?'] },
        { t: 'Unit 2: Behaviour', q: ['Are there any bad habits you would like to change?', 'Is there a habit you would like to take up?', 'Do you find it difficult to say ‘no’ when someone asks you for something?', 'What kinds of things really annoy you?'] },
        { t: 'Unit 3: Working Life', q: ['Do you prefer working or studying from home or in an office/university?', 'What are some examples of gig work in your city?', 'Do you see yourself as an introvert or an extrovert?', 'Do you prefer having one main career or doing different types of jobs?'] },
        { t: 'Unit 4: Fact Or Fiction?', q: ['Do you prefer telling the whole truth or a ‘white lie’ in uncomfortable situations?', 'Do you enjoy watching films or documentaries based on true stories?', 'Where do you usually get your daily news from?', 'How can people avoid spreading fake news on social media?'] },
        { t: 'Unit 5: Consumer', q: ['Do advertisements influence what you buy?', 'Do you prefer shopping online or in physical stores?', 'Are you good at resisting sales and special offers?', 'How do you usually deal with bad customer service?'] },
        { t: 'Unit 6: Places', q: ['What makes a city a great place to live?', 'Do you prefer using public transport or your own motorbike/car in your city?', 'Do you enjoy travelling to new and unfamiliar places?', 'Have you ever had to adapt to living or studying in a different city?'] },
        { t: 'Unit 7: Connect', q: ['Do you prefer texting, voice calls, or talking face to face?', 'Do you find it easy to start conversations with strangers?', 'How do you usually protect your privacy online?', 'Why do misunderstandings sometimes happen in text messages?'] },
        { t: 'Unit 8: Wisdom', q: ['What is the most useful piece of advice someone has ever given you?', 'Who is a wise person or mentor you have learnt a lot from?', 'What is one important life lesson you learned outside of school?', 'Do you enjoy learning new skills outside of your main major?'] }
      ],
      p2: [
        { code: '1.1', t: 'Unit 1: Me & Mine', card: 'Describe an object that says something about you.', cue: ['What the object is', 'When and how you got it', 'How you use it', 'Why it is important to you'], ex: '', q: ['‘If you can’t enjoy little things, then you will never be happy.’ What do you think this means?'] },
        { code: '2.5', t: 'Unit 2: Behaviour', card: 'Describe a time when you had to say no to someone (or found it difficult to say “no”).', cue: ['Who you said no to', 'What they asked you to do', 'Why you decided to say no', 'How you said no politely'], ex: 'How you felt afterwards', q: ['Do you think people nowadays have more or fewer good habits than in the past?'] },
        { code: '3.1', t: 'Unit 3: Working Life', card: 'Talk for two minutes about your approach to working or studying from home.', cue: ['How you organise your workspace', 'How you manage distractions', 'How you balance study and rest'], ex: '', q: ['Do you think working from home will stay popular in the future?'] },
        { code: '4.1a', t: 'Unit 4: Fact Or Fiction?', card: 'Describe a film based on a real-life event you really enjoyed.', cue: [], ex: '', q: ['Why do people enjoy films based on true stories?'] },
        { code: '5.1', t: 'Unit 5: Consumer', card: 'Talk about something you bought recently (or researched carefully before buying).', cue: ['What you bought', 'Where you researched or bought it', 'Why you chose that option'], ex: '', q: ['Why do some people regret buying expensive things?'] },
        { code: '6.1', t: 'Unit 6: Places', card: 'Describe a favourite neighbourhood in your city/town.', cue: [], ex: '', q: ['Cities should protect historic buildings. Do you agree or disagree?'] },
        { code: '7.3', t: 'Unit 7: Connect', card: 'Describe a person you know who is a good communicator.', cue: ['Who this person is', 'How you know them', 'What makes them good at communicating'], ex: 'Explain why you admire this skill in them', q: ['What are the dangers of posting photos of yourself and other people online?'] },
        { code: '8.5', t: 'Unit 8: Wisdom', card: 'Describe a piece of advice you remember well.', cue: ['Who gave you the advice', 'When they gave it', 'What the advice was'], ex: 'Why you still remember it', q: ['Do you think older people are always wiser than younger people?'] }
      ]
    };
  }

  // Helper: Get Forecast Data safely
  function getForecast() {
    const buildSpeakoutForecast = (speakoutData) => {
      const units = speakoutData.units;
      const p1 = units.map((u) => ({
        t: u.title,
        q: Array.isArray(u.p1) ? u.p1 : [],
        unitData: u
      }));
      const p2 = units
        .filter(u => (Array.isArray(u.cueCards) && u.cueCards.length > 0) || (Array.isArray(u.p3) && u.p3.length > 0))
        .map((u, i) => {
          const uId = u.id || ('u' + (i + 1));
          const activeCueIndex = (state.selectedCueCardIndex && state.selectedCueCardIndex[uId]) || 0;
          const curCue = (u.cueCards && u.cueCards[activeCueIndex]) || (u.cueCards && u.cueCards[0]) || { t: u.title, cue: [] };
          return {
            t: u.title,
            code: curCue.code || '',
            label: curCue.label || '',
            card: curCue.t || u.title,
            cue: curCue.cue || [],
            ex: curCue.ex || '',
            sampleAnswer: curCue.sampleAnswer || '',
            followUp: curCue.followUp || null,
            q: Array.isArray(u.p3) ? u.p3 : [],
            cueCards: u.cueCards || [],
            unitData: u
          };
        });
      return {
        id: speakoutData.id || 'speakout_b1plus_personal',
        name: speakoutData.name || 'Lead-in + Unit 1–8 Cá Nhân Hóa (Dễ Nói Band 7.5)',
        range: speakoutData.range || 'Lead-in + 8 Units · Band 7.5',
        p1: p1,
        p2: p2
      };
    };

    if (state.currentSource === 'speakout') {
      const speakoutData = window.SPEAKOUT_SPEAKING_DATA;
      if (speakoutData && Array.isArray(speakoutData.units) && speakoutData.units.length > 0) {
        return buildSpeakoutForecast(speakoutData);
      }
    }

    if (state.currentSource === 'forecast' || !window.SPEAKOUT_SPEAKING_DATA) {
      if (window.SP_FORECAST && Array.isArray(window.SP_FORECAST.p1) && window.SP_FORECAST.p1.length > 0) {
        return window.SP_FORECAST;
      }
    }

    if (window.SPEAKOUT_SPEAKING_DATA && Array.isArray(window.SPEAKOUT_SPEAKING_DATA.units) && window.SPEAKOUT_SPEAKING_DATA.units.length > 0) {
      return buildSpeakoutForecast(window.SPEAKOUT_SPEAKING_DATA);
    }

    if (window.SP_FORECAST && Array.isArray(window.SP_FORECAST.p1) && window.SP_FORECAST.p1.length > 0) {
      return window.SP_FORECAST;
    }

    return getEmbeddedFallbackForecast();
  }

  // Get current active topic and question
  function getCurrentItem() {
    if (state.isMockMode && state.mockQuestions.length) {
      const curQ = state.mockQuestions[state.mockStep] || { part: '1', text: 'Tell me about yourself.' };
      return {
        part: curQ.part,
        topicTitle: `Thi Thử Mock Test · Câu ${state.mockStep + 1}/${state.mockQuestions.length} (Part ${curQ.part})`,
        questionText: curQ.text,
        cueCard: curQ.cueCard || null,
        isMock: true,
        step: state.mockStep,
        totalSteps: state.mockQuestions.length
      };
    }

    const f = getForecast();
    if (state.currentPart === '1') {
      const topic = f.p1[state.currentTopicIndex] || f.p1[0] || { t: 'General', q: ['Tell me about yourself.'] };
      const qText = topic.q[state.currentQuestionIndex] || topic.q[0] || '';
      return {
        part: '1',
        topicTitle: topic.t,
        questionText: qText,
        totalQuestionsInTopic: topic.q.length,
        topic: topic
      };
    } else if (state.currentPart === '2') {
      const cue = f.p2[state.currentTopicIndex] || f.p2[0] || { t: 'Describe something', cue: [], ex: '', card: '', q: [] };
      return {
        part: '2',
        topicTitle: cue.t,
        questionText: cue.card || cue.t,
        cueCard: cue,
        topic: cue
      };
    } else if (state.currentPart === '3') {
      const cue = f.p2[state.currentTopicIndex] || f.p2[0] || { t: 'Discussion', q: [] };
      const questions = cue.q && cue.q.length ? cue.q : ['Why do you think that is?'];
      const qText = questions[state.currentQuestionIndex] || questions[0];
      return {
        part: '3',
        topicTitle: 'Part 3 Discussion: ' + cue.t,
        questionText: qText,
        totalQuestionsInTopic: questions.length,
        topic: cue
      };
    }
  }

  // Multi-Accent IELTS Examiner Voice & Speed Settings
  const STORAGE_SP_ACCENT = 'sp_examiner_accent_v1';
  const STORAGE_SP_RATE = 'sp_examiner_rate_v1';
  let spExaminerAccent = (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_SP_ACCENT)) || 'auto';
  let spExaminerRate = parseFloat((typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_SP_RATE)) || '0.95') || 0.95;
  let lastAutoVoiceIdx = -1;

  const ACCENT_META = {
    'auto': { label: '🎲 Auto-Mix IELTS', lang: 'en-GB' },
    'en-GB': { label: '🇬🇧 Anh-Anh (UK)', lang: 'en-GB', nameRx: /google uk|daniel|sonia|libby|ryan|george|hazel|serena|kate|martha|british/i },
    'en-US': { label: '🇺🇸 Anh-Mỹ (US)', lang: 'en-US', nameRx: /google us|aria|jenny|guy|samantha|david|zira|alex|natural/i },
    'en-AU': { label: '🇦🇺 Anh-Úc (AU)', lang: 'en-AU', nameRx: /karen|catherine|natasha|william|gordon|australian/i },
    'en-CA': { label: '🇨🇦 Anh-Canada (CA)', lang: 'en-CA', nameRx: /clara|liam|linda|richard|canadian/i },
    'en-IN': { label: '🇮🇳 Anh-Ấn (IN)', lang: 'en-IN', nameRx: /neerja|prabhat|rishi|veena|heera|ravi|indian/i }
  };

  function pickEnVoice(overrideAccent) {
    try {
      if (!('speechSynthesis' in window)) return { voice: null, lang: 'en-GB', label: 'Mặc định' };
      const allEn = window.speechSynthesis.getVoices().filter(v => /^en[-_]/i.test(v.lang));
      if (!allEn.length) return { voice: null, lang: 'en-US', label: 'Mặc định' };

      const targetAccent = overrideAccent || spExaminerAccent || 'auto';

      if (targetAccent === 'auto') {
        // Rotate across distinct accents/voices so user adapts to diverse IELTS examiners
        const preferredPool = [];
        ['en-GB', 'en-US', 'en-AU', 'en-CA', 'en-IN'].forEach(code => {
          const rx = ACCENT_META[code].nameRx;
          const exact = allEn.filter(v => v.lang.replace('_', '-').toLowerCase().startsWith(code.toLowerCase()));
          if (exact.length) {
            const best = exact.find(v => rx && rx.test(v.name)) || exact[0];
            preferredPool.push({ voice: best, lang: best.lang, label: ACCENT_META[code].label + ' · ' + best.name.split(' ')[0] });
          }
        });
        const pool = preferredPool.length > 0 ? preferredPool : allEn.map(v => ({ voice: v, lang: v.lang, label: v.lang + ' · ' + v.name.split(' ')[0] }));
        let idx = Math.floor(Math.random() * pool.length);
        if (pool.length > 1 && idx === lastAutoVoiceIdx) {
          idx = (idx + 1) % pool.length;
        }
        lastAutoVoiceIdx = idx;
        return pool[idx];
      }

      const meta = ACCENT_META[targetAccent] || ACCENT_META['en-US'];
      const langMatches = allEn.filter(v => v.lang.replace('_', '-').toLowerCase().startsWith(targetAccent.toLowerCase()));
      let chosen = null;
      if (langMatches.length) {
        chosen = langMatches.find(v => meta.nameRx && meta.nameRx.test(v.name)) || langMatches[0];
      } else {
        chosen = allEn.find(v => meta.nameRx && meta.nameRx.test(v.name)) || allEn[0];
      }
      return {
        voice: chosen,
        lang: (chosen && chosen.lang) || targetAccent,
        label: meta.label + (chosen ? ' · ' + chosen.name.split(' ')[0] : '')
      };
    } catch (e) {
      return { voice: null, lang: 'en-US', label: 'Mặc định' };
    }
  }

  function syncVoiceControlsUI() {
    const accentSel = document.getElementById('spExaminerAccentSelect');
    const rateSel = document.getElementById('spExaminerRateSelect');
    if (accentSel && accentSel.value !== spExaminerAccent) accentSel.value = spExaminerAccent;
    if (rateSel && Math.abs(parseFloat(rateSel.value) - spExaminerRate) > 0.01) rateSel.value = String(spExaminerRate);
  }

  function setAccent(accent) {
    spExaminerAccent = accent || 'auto';
    try { localStorage.setItem(STORAGE_SP_ACCENT, spExaminerAccent); } catch (e) {}
    syncVoiceControlsUI();
    const badge = document.getElementById('spActiveVoiceBadge');
    if (badge) badge.textContent = (ACCENT_META[spExaminerAccent] && ACCENT_META[spExaminerAccent].label) || spExaminerAccent;
  }

  function setRate(rate) {
    const parsed = parseFloat(rate);
    if (!isNaN(parsed) && parsed >= 0.6 && parsed <= 1.5) {
      spExaminerRate = parsed;
      try { localStorage.setItem(STORAGE_SP_RATE, String(spExaminerRate)); } catch (e) {}
    }
    syncVoiceControlsUI();
  }

  function testVoice() {
    const sample = 'Good evening. In this part of the IELTS Speaking test, I would like to ask you a few questions about your daily routine and future plans.';
    speakPrompt(sample);
  }

  // Pre-warm voices on load
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.getVoices();
      };
      window.speechSynthesis.getVoices();
    } catch (e) {}
  }

  function speakPrompt(text) {
    if (!text || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(String(text).replace(/\s+/g, ' ').trim());
      const picked = pickEnVoice();
      if (picked && picked.voice) u.voice = picked.voice;
      u.lang = (picked && picked.lang) || 'en-US';
      u.rate = spExaminerRate || 0.95;
      const badge = document.getElementById('spActiveVoiceBadge');
      if (badge && picked && picked.label) {
        badge.textContent = picked.label;
      }
      window.speechSynthesis.speak(u);
    } catch (e) {
      console.warn('speakPrompt error:', e);
    }
  }

  function downsampleAndEncodeWav16k(chunks, inputRate) {
    const total = chunks.reduce((acc, c) => acc + c.length, 0);
    if (!total) return null;
    const mono = new Float32Array(total);
    let offset = 0;
    for (let i = 0; i < chunks.length; i++) {
      mono.set(chunks[i], offset);
      offset += chunks[i].length;
    }

    const targetRate = 16000;
    let samples = mono;
    let outRate = inputRate || targetRate;
    if (inputRate && inputRate > targetRate + 100) {
      const ratio = inputRate / targetRate;
      const newLen = Math.max(1, Math.floor(mono.length / ratio));
      samples = new Float32Array(newLen);
      for (let i = 0; i < newLen; i++) {
        const start = Math.floor(i * ratio);
        const end = Math.min(mono.length, Math.floor((i + 1) * ratio));
        let sum = 0;
        let cnt = 0;
        for (let j = start; j < end; j++) { sum += mono[j]; cnt++; }
        samples[i] = cnt ? (sum / cnt) : mono[start];
      }
      outRate = targetRate;
    }

    const dataLen = samples.length * 2;
    const buf = new ArrayBuffer(44 + dataLen);
    const v = new DataView(buf);
    const ws = (pos, str) => { for (let i = 0; i < str.length; i++) v.setUint8(pos + i, str.charCodeAt(i)); };
    ws(0, 'RIFF');
    v.setUint32(4, 36 + dataLen, true);
    ws(8, 'WAVE');
    ws(12, 'fmt ');
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); // PCM
    v.setUint16(22, 1, true); // Mono
    v.setUint32(24, outRate, true);
    v.setUint32(28, outRate * 2, true);
    v.setUint16(32, 2, true);
    v.setUint16(34, 16, true);
    ws(36, 'data');
    v.setUint32(40, dataLen, true);
    let p = 44;
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      v.setInt16(p, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
      p += 2;
    }
    return new Blob([v], { type: 'audio/wav' });
  }

  function cleanupPcmNodes() {
    try { if (state.pcmProcessor) { state.pcmProcessor.onaudioprocess = null; state.pcmProcessor.disconnect(); } } catch (e) {}
    try { if (state.pcmSource) state.pcmSource.disconnect(); } catch (e) {}
    try { if (state.pcmGain) state.pcmGain.disconnect(); } catch (e) {}
    try { if (state.pcmStream) state.pcmStream.getTracks().forEach(t => t.stop()); } catch (e) {}
    try { if (state.pcmContext && state.pcmContext.state !== 'closed') state.pcmContext.close(); } catch (e) {}
    state.pcmProcessor = null;
    state.pcmSource = null;
    state.pcmGain = null;
    state.pcmStream = null;
    state.pcmContext = null;
    const meter = document.getElementById('spMicLevelFill');
    if (meter) meter.style.width = '0%';
  }

  // Cross-Browser Audio Recording System (Web Audio 16kHz PCM WAV primary for 100% iOS/Whisper reliability)
  async function startRecording() {
    if (state.isRecording) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      state.audioChunks = [];
      state.pcmChunks = [];
      state.pcmStream = stream;
      state.usingPcmWav = false;

      const isAppleInit = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent || '') && !window.MSStream;
      const AC = window.AudioContext || window.webkitAudioContext;

      if (AC) {
        try {
          const ctx = new AC();
          if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
            await ctx.resume();
          }
          state.pcmContext = ctx;
          state.pcmSampleRate = ctx.sampleRate || 44100;
          const src = ctx.createMediaStreamSource(stream);
          const proc = ctx.createScriptProcessor(4096, 1, 1);
          const gain = ctx.createGain();
          gain.gain.value = 0;

          proc.onaudioprocess = function (e) {
            if (!state.isRecording) return;
            const input = e.inputBuffer.getChannelData(0);
            state.pcmChunks.push(new Float32Array(input));
            // Update live Mic level bar
            let peak = 0;
            for (let i = 0; i < input.length; i += 32) {
              const v = Math.abs(input[i]);
              if (v > peak) peak = v;
            }
            const pct = Math.min(100, Math.round(peak * 260));
            const meter = document.getElementById('spMicLevelFill');
            if (meter) meter.style.width = Math.max(4, pct) + '%';
          };

          src.connect(proc);
          proc.connect(gain);
          gain.connect(ctx.destination);
          state.pcmSource = src;
          state.pcmProcessor = proc;
          state.pcmGain = gain;
          state.usingPcmWav = true;
        } catch (pcmErr) {
          console.warn('WebAudio PCM init fell back to MediaRecorder:', pcmErr);
          cleanupPcmNodes();
          state.pcmStream = stream;
        }
      }

      if (!state.usingPcmWav) {
        const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac'];
        const mimeType = (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function')
          ? (candidates.find(t => { try { return MediaRecorder.isTypeSupported(t); } catch (e) { return false; } }) || '')
          : '';
        state.mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        state.mediaRecorder.ondataavailable = function (e) {
          if (e.data && e.data.size > 0) state.audioChunks.push(e.data);
        };
        state.mediaRecorder.onstop = function () {
          stream.getTracks().forEach(t => t.stop());
          const chunkType = state.audioChunks[0] && state.audioChunks[0].type ? state.audioChunks[0].type : '';
          const recType = (state.mediaRecorder && state.mediaRecorder.mimeType) ? state.mediaRecorder.mimeType : '';
          const blobType = chunkType || recType || mimeType || (isAppleInit ? 'audio/mp4' : 'audio/webm');
          state.audioBlob = new Blob(state.audioChunks, { type: blobType });
          if (state.audioUrl) URL.revokeObjectURL(state.audioUrl);
          state.audioUrl = URL.createObjectURL(state.audioBlob);
          renderAudioPlayback();
        };
        if (!isAppleInit && (!mimeType || mimeType.includes('webm'))) {
          state.mediaRecorder.start(250);
        } else {
          state.mediaRecorder.start();
        }
      }

      state.isRecording = true;
      state.answerMode = 'voice';
      state.preferTextTranscript = false;
      state.recordingStartTime = Date.now();
      state.speakingDurationSec = 0;
      state.liveTranscript = '';
      const trInit = document.getElementById('spLiveTranscriptText');
      if (trInit) trInit.value = '';
      const wcInit = document.getElementById('spWordCountBadge');
      if (wcInit) wcInit.textContent = '0 từ';

      if (!isAppleInit) {
        startLiveRecognition();
      }
      updateRecordingUI(true);

      if (state.recordingTimerInterval) clearInterval(state.recordingTimerInterval);
      state.recordingTimerInterval = setInterval(() => {
        state.speakingDurationSec = Math.floor((Date.now() - state.recordingStartTime) / 1000);
        const m = String(Math.floor(state.speakingDurationSec / 60)).padStart(2, '0');
        const s = String(state.speakingDurationSec % 60).padStart(2, '0');
        const timerEl = document.getElementById('spRecTimer');
        if (timerEl) timerEl.textContent = `${m}:${s}`;

        const limit = state.currentPart === '2' ? 130 : 90;
        if (state.speakingDurationSec >= limit) {
          stopRecording();
        }
      }, 500);

    } catch (err) {
      console.error('Microphone error:', err);
      cleanupPcmNodes();
      alert('Không thể truy cập Microphone của bạn. Vui lòng cho phép quyền truy cập Micro trên trình duyệt để ghi âm luyện nói.');
    }
  }

  function stopRecording() {
    if (!state.isRecording) return;
    state.isRecording = false;
    if (state.recordingTimerInterval) {
      clearInterval(state.recordingTimerInterval);
      state.recordingTimerInterval = null;
    }
    if (state.usingPcmWav) {
      const wavBlob = downsampleAndEncodeWav16k(state.pcmChunks, state.pcmSampleRate);
      cleanupPcmNodes();
      if (wavBlob) {
        state.audioBlob = wavBlob;
        if (state.audioUrl) URL.revokeObjectURL(state.audioUrl);
        state.audioUrl = URL.createObjectURL(wavBlob);
        renderAudioPlayback();
      }
    } else if (state.mediaRecorder && state.mediaRecorder.state !== 'inactive') {
      state.mediaRecorder.stop();
    }
    stopLiveRecognition();
    updateRecordingUI(false);
  }

  function startLiveRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;
    try {
      state.recognition = new SpeechRecognition();
      state.recognition.continuous = true;
      state.recognition.interimResults = true;
      state.recognition.lang = 'en-US';

      state.recognition.onresult = function (event) {
        let interim = '';
        let final = '';
        for (let i = 0; i < event.results.length; ++i) {
          if (event.results[i].isFinal) final += event.results[i][0].transcript + ' ';
          else interim += event.results[i][0].transcript;
        }
        state.liveTranscript = (final + interim).trim();
        const trBox = document.getElementById('spLiveTranscriptText');
        if (trBox && state.liveTranscript) {
          trBox.value = state.liveTranscript;
          handleTranscriptInput(state.liveTranscript);
        }
      };

      state.recognition.onerror = function (e) {
        console.warn('Speech recognition warning:', e.error);
      };

      state.recognition.start();
    } catch (e) {
      console.warn('Cannot start live speech recognition:', e);
    }
  }

  function stopLiveRecognition() {
    if (state.recognition) {
      try { state.recognition.stop(); } catch (e) {}
      state.recognition = null;
    }
  }

  // 1-Minute Prep Countdown Timer for Part 2 Cue Cards
  function togglePrepTimer() {
    if (state.isPrepRunning) {
      clearInterval(state.prepTimerInterval);
      state.isPrepRunning = false;
      updatePrepTimerUI();
    } else {
      if (state.prepSecondsLeft <= 0) state.prepSecondsLeft = 60;
      state.isPrepRunning = true;
      updatePrepTimerUI();
      state.prepTimerInterval = setInterval(() => {
        state.prepSecondsLeft--;
        updatePrepTimerUI();
        if (state.prepSecondsLeft <= 0) {
          clearInterval(state.prepTimerInterval);
          state.isPrepRunning = false;
          playBeepSound();
          updatePrepTimerUI();
        }
      }, 1000);
    }
  }

  function resetPrepTimer() {
    if (state.prepTimerInterval) clearInterval(state.prepTimerInterval);
    state.isPrepRunning = false;
    state.prepSecondsLeft = 60;
    updatePrepTimerUI();
  }

  function playBeepSound() {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.6);
    } catch (e) {}
  }

  function updatePrepTimerUI() {
    const btn = document.getElementById('spBtnPrepTimer');
    const display = document.getElementById('spPrepTimerDisplay');
    const bar = document.getElementById('spPrepProgressBar');
    if (!btn || !display) return;
    
    const m = String(Math.floor(state.prepSecondsLeft / 60)).padStart(2, '0');
    const s = String(state.prepSecondsLeft % 60).padStart(2, '0');
    display.textContent = `${m}:${s}`;
    
    if (bar) {
      const pct = Math.max(0, Math.min(100, ((60 - state.prepSecondsLeft) / 60) * 100));
      bar.style.width = pct + '%';
    }

    if (state.isPrepRunning) {
      btn.innerHTML = `<i data-lucide="pause" class="w-4 h-4"></i> Tạm dừng (1 phút)`;
      btn.className = 'px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold flex items-center gap-1.5 transition';
    } else if (state.prepSecondsLeft <= 0) {
      btn.innerHTML = `<i data-lucide="check" class="w-4 h-4"></i> Hết giờ chuẩn bị! Bắt đầu nói`;
      btn.className = 'px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 animate-bounce';
    } else {
      btn.innerHTML = `<i data-lucide="play" class="w-4 h-4"></i> Bấm để đếm ngược 1 phút`;
      btn.className = 'px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 transition';
    }
    if (window.lucide) window.lucide.createIcons();
  }

  // Scratchpad Note Saving
  function loadCueNote(topicTitle) {
    try {
      const notes = JSON.parse(localStorage.getItem(STORAGE_CUE_NOTES) || '{}');
      return notes[topicTitle] || '';
    } catch (e) {
      return '';
    }
  }

  function saveCueNote(topicTitle, text) {
    try {
      const notes = JSON.parse(localStorage.getItem(STORAGE_CUE_NOTES) || '{}');
      notes[topicTitle] = text;
      localStorage.setItem(STORAGE_CUE_NOTES, JSON.stringify(notes));
    } catch (e) {}
  }

  // Strict Pre-Evaluation Input Validator (Blocks numbers, gibberish, Vietnamese & <5 English words)
  const VIETNAMESE_DIACRITIC_RX = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
  const COMMON_EN_ANCHORS = new Set([
    'i', 'a', 'an', 'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
    'to', 'of', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'about', 'as', 'into',
    'my', 'me', 'you', 'your', 'we', 'our', 'they', 'their', 'he', 'she', 'it', 'this', 'that', 'these', 'those',
    'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'can', 'could', 'should', 'may', 'might', 'must',
    'and', 'or', 'but', 'so', 'because', 'although', 'if', 'when', 'while', 'where', 'who', 'which', 'what', 'how',
    'not', 'no', 'yes', 'very', 'really', 'quite', 'more', 'most', 'much', 'many', 'some', 'any', 'all', 'every',
    'like', 'love', 'enjoy', 'prefer', 'think', 'believe', 'feel', 'know', 'want', 'need', 'use', 'make', 'take', 'get', 'go', 'see', 'time', 'people', 'life', 'work', 'study', 'day', 'year', 'way', 'thing', 'place', 'world'
  ]);

  function isPlausibleEnglishWord(rawToken) {
    const clean = String(rawToken || '').toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '');
    if (!clean) return false;
    if (clean === 'i' || clean === 'a') return true;
    if (clean.length < 2 || clean.length > 22) return false;
    if (!/^[a-z'-]+$/.test(clean)) return false;
    // Must contain at least one English vowel
    if (!/[aeiouy]/.test(clean)) return false;
    // Reject keyboard mashing: >= 5 consecutive consonants or >= 4 identical letters in a row
    if (/[bcdfghjklmnpqrstvwxz]{5,}/.test(clean)) return false;
    if (/(.)\1{3,}/.test(clean)) return false;
    return true;
  }

  function validateSpokenResponse(rawText, part) {
    const text = String(rawText || '').trim();
    const minWords = String(part || '1') === '2' ? 12 : 5;

    if (!text) {
      return {
        valid: false,
        reason: 'EMPTY',
        message: 'Câu trả lời đang trống. Vui lòng nói vào micro hoặc nhập câu trả lời tiếng Anh trước khi chấm điểm!'
      };
    }

    // Reject Vietnamese diacritics
    const vnMatches = text.match(new RegExp(VIETNAMESE_DIACRITIC_RX.source, 'gi')) || [];
    if (vnMatches.length >= 2) {
      return {
        valid: false,
        reason: 'VIETNAMESE_TEXT',
        message: 'Câu trả lời không hợp lệ (phát hiện tiếng Việt có dấu). Vui lòng trả lời hoàn toàn bằng tiếng Anh!'
      };
    }

    const rawTokens = text.split(/\s+/).filter(Boolean);
    const validEnWords = rawTokens.filter(isPlausibleEnglishWord);
    const anchorHits = validEnWords.filter(w => COMMON_EN_ANCHORS.has(w.toLowerCase().replace(/[^a-z]/g, ''))).length;
    const uniqueValid = new Set(validEnWords.map(w => w.toLowerCase().replace(/[^a-z]/g, ''))).size;

    if (validEnWords.length < minWords) {
      return {
        valid: false,
        reason: 'TOO_FEW_ENGLISH_WORDS',
        validWordCount: validEnWords.length,
        message: `Câu trả lời không hợp lệ (chỉ có ${validEnWords.length} từ tiếng Anh hợp lệ; số hoặc ký tự vô nghĩa như "${text.slice(0, 24)}" không được chấm). Vui lòng trả lời tối thiểu ${minWords} từ tiếng Anh thực sự!`
      };
    }

    // Prevent pure random English-looking nonsense (e.g. "asdf qwer zxcv poiu lkjh") with zero real English anchor words
    if (anchorHits === 0 || uniqueValid < Math.min(3, minWords)) {
      return {
        valid: false,
        reason: 'GIBBERISH_OR_SPAM',
        validWordCount: validEnWords.length,
        message: 'Câu trả lời không hợp lệ (chuỗi từ lặp lại hoặc ký tự gõ ngẫu nhiên vô nghĩa). Vui lòng nói hoặc viết câu tiếng Anh hoàn chỉnh!'
      };
    }

    return {
      valid: true,
      validWordCount: validEnWords.length,
      uniqueValidCount: uniqueValid,
      validWords: validEnWords
    };
  }

  async function measureAudioActivity(audioBlob, fallbackDur) {
    const dur = Math.max(0, Number(fallbackDur) || 0);
    if (!audioBlob || audioBlob.size < 600) return { hasVoice: false, dur: 0 };
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && typeof audioBlob.arrayBuffer === 'function') {
        const ctx = new AC();
        const buf = await audioBlob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(buf.slice(0));
        try { if (typeof ctx.close === 'function') ctx.close(); } catch (e) {}
        const data = decoded.getChannelData(0);
        let peak = 0;
        const step = Math.max(1, Math.floor(data.length / 4000));
        for (let i = 0; i < data.length; i += step) {
          const v = Math.abs(data[i]);
          if (v > peak) peak = v;
        }
        const realDur = Math.max(dur, Math.round(decoded.duration || 0));
        return { hasVoice: peak >= 0.004 && realDur >= 2, dur: realDur, peak };
      }
    } catch (e) {}
    return { hasVoice: dur >= 2 && audioBlob.size >= 1500, dur: Math.max(dur, 2), peak: 0.05 };
  }

  function evaluateAudioOnly(item, durSec, blobSize, whisperNote) {
    const part = String((item && item.part) || '1');
    const sec = Math.max(2, Number(durSec) || 2);
    const kb = getKnowledgeBankData(item);
    const sampleRef = (kb && (kb.sampleAnswer || kb.sample80 || kb.sample65)) || '';

    let fc = 5.0;
    let targetLabel = '20–40 giây';
    if (part === '2') {
      targetLabel = '90–120 giây';
      if (sec >= 90) fc = 7.0;
      else if (sec >= 55) fc = 6.5;
      else if (sec >= 25) fc = 5.5;
      else fc = 4.5;
    } else if (part === '3') {
      targetLabel = '30–50 giây';
      if (sec >= 30) fc = 6.5;
      else if (sec >= 15) fc = 6.0;
      else fc = 5.0;
    } else {
      if (sec >= 18) fc = 6.5;
      else if (sec >= 10) fc = 6.0;
      else fc = 5.0;
    }
    const overallBand = Math.round(fc * 2) / 2;
    const kbFallback = sampleRef || `Honestly, for ${(item && item.topicTitle) || 'this question'}, keeping it simple and natural with a clear reason works best.`;

    return {
      overallBand: overallBand,
      inputMode: 'voice',
      criteria: {
        fluency: {
          band: fc,
          feedback: `Đã ghi nhận file nói dài ${sec} giây (mức chuẩn Part ${part}: ${targetLabel}). Thời lượng nói đạt yêu cầu trôi chảy cơ bản.`,
          strengths: [`Duy trì lượt nói liên tục ${sec} giây`, 'Không bị ngắt quãng quá sớm'],
          improvements: ['Có thể nghe lại file ghi âm bên trái để tự kiểm tra nhịp độ và độ rõ']
        },
        lexical: {
          band: overallBand,
          feedback: whisperNote
            ? `Chưa tách được chữ từ âm thanh (${whisperNote}), nên tạm ước tính theo thời lượng lượt nói. Bạn có thể so sánh với Bài Mẫu Band 7.5 ngay bên dưới hoặc thêm chữ vào ô nếu muốn chấm chi tiết từng từ.`
            : 'Ước tính theo lượt nói ghi âm trực tiếp.',
          collocationsUsed: [],
          suggestedUpgrades: [
            { original: 'Mở đầu tự nhiên', upgrade: 'To be honest / Honestly', reason: 'Dễ bật ra ngay ở đầu câu, không cần nghĩ từ khó' },
            { original: 'Mở rộng ý', upgrade: 'Mainly because / For example', reason: 'Kéo dài bài nói đủ thời lượng Band 6.5–7.5 rất nhẹ nhàng' }
          ]
        },
        grammar: {
          band: overallBand,
          feedback: 'Chế độ chấm trực tiếp từ file ghi âm — đối chiếu thì & cấu trúc câu với bản mẫu Band 7.5 tự nhiên bên dưới.',
          errors: []
        },
        pronunciation: {
          band: overallBand,
          feedback: `Đã thu âm rõ ràng (${Math.round(blobSize / 1024)} KB · ${sec}s). Hãy bấm nút phát lại để tự nghe độ rõ âm cuối và ngữ điệu.`
        }
      },
      upgradedAnswer: kbFallback,
      topicVocabulary: [
        { phrase: 'To be honest / Honestly', ipa: '/tuː bi ˈɒnɪst/', meaning: 'Thành thật mà nói (mở câu siêu tự nhiên)' },
        { phrase: 'Mainly because', ipa: '/ˈmeɪnli bɪˈkɒz/', meaning: 'Chủ yếu là vì (giải thích lý do nhanh)' }
      ],
      transcript: `(File ghi âm giọng nói · ${sec} giây — chưa có văn bản tách chữ)`,
      speakingDurationSec: sec,
      source: 'Voice Recording Evaluator'
    };
  }

  // AI Evaluation Engine
  async function runAiEvaluation() {
    if (state.isScoring) return;
    if (state.isRecording) {
      stopRecording();
      await new Promise(r => setTimeout(r, 450));
    }
    const cur = getCurrentItem();
    const transcriptInput = document.getElementById('spLiveTranscriptText');
    let transcript = (transcriptInput ? transcriptInput.value : state.liveTranscript || '').trim();
    const useAudio = !!state.audioBlob && state.audioBlob.size > 0 && !state.preferTextTranscript && state.answerMode !== 'text';

    if (!transcript && !useAudio) {
      alert('Vui lòng ghi âm câu trả lời hoặc gõ / dán câu trả lời tiếng Anh vào ô trước khi chấm điểm AI!');
      return;
    }

    // If user typed text (or chose text mode without audio), strictly validate BEFORE scoring!
    if (!useAudio) {
      const check = validateSpokenResponse(transcript, cur.part);
      if (!check.valid) {
        alert('⚠️ KHÔNG THỂ CHẤM ĐIỂM:\n' + check.message);
        return;
      }
    }

    state.isScoring = true;
    updateScoringLoadingUI(true);

    try {
      const groqKey = getGroqKey();
      let evaluation = null;
      const effectiveDur = useAudio ? state.speakingDurationSec : 0;
      const activeAudio = useAudio ? state.audioBlob : null;

      if (groqKey) {
        try {
          evaluation = await evaluateViaGroq(groqKey, cur, activeAudio, transcript);
        } catch (apiErr) {
          if (apiErr && apiErr.isInvalidTranscript) {
            alert('⚠️ KHÔNG THỂ CHẤM ĐIỂM:\n' + apiErr.message);
            return;
          }
          console.warn('Groq API failed, falling back cleanly:', apiErr);
          const curTxt = (transcriptInput ? transcriptInput.value : state.liveTranscript || '').trim();
          const checkFallback = validateSpokenResponse(curTxt, cur.part);
          if (checkFallback.valid) {
            evaluation = evaluateLocally(cur, curTxt, effectiveDur);
            evaluation.source = 'Local Calibrated Examiner (' + (apiErr.shortReason || 'Groq tạm quá tải') + ')';
          } else if (useAudio && activeAudio) {
            const act = await measureAudioActivity(activeAudio, effectiveDur);
            if (!act.hasVoice) {
              alert('⚠️ File ghi âm bị im lặng hoặc quá ngắn (< 2 giây). Vui lòng bấm Ghi lại và nói rõ vào micro nhé!');
              return;
            }
            const reason = (apiErr && apiErr.message) ? apiErr.message : 'Groq Whisper tạm gián đoạn';
            evaluation = evaluateAudioOnly(cur, act.dur, activeAudio.size, reason);
          } else {
            alert('⚠️ KHÔNG THỂ CHẤM ĐIỂM:\n' + checkFallback.message);
            return;
          }
        }
      } else {
        const checkLocal = validateSpokenResponse(transcript, cur.part);
        if (checkLocal.valid) {
          evaluation = evaluateLocally(cur, transcript, effectiveDur);
          evaluation.source = 'Local Calibrated Examiner (Chưa cấu hình Groq Key)';
        } else if (useAudio && activeAudio) {
          const act = await measureAudioActivity(activeAudio, effectiveDur);
          if (!act.hasVoice) {
            alert('⚠️ File ghi âm bị im lặng hoặc quá ngắn (< 2 giây). Vui lòng bấm Ghi lại và nói rõ vào micro nhé!');
            return;
          }
          evaluation = evaluateAudioOnly(cur, act.dur, activeAudio.size, 'Chưa cấu hình Groq Key');
        } else {
          alert('⚠️ KHÔNG THỂ CHẤM ĐIỂM:\n' + checkLocal.message);
          return;
        }
      }

      state.currentEvaluation = evaluation;
      renderEvaluationResult(evaluation);

      // Only mark done & award XP/Streak if candidate produced a legitimate >= Band 4.0 answer
      if (evaluation && evaluation.overallBand >= 4.0) {
        markQuestionDone(cur.questionText, evaluation.overallBand);
        savePracticeHistory(cur, evaluation);
        renderQuestionSelector();
        if (typeof window.addSpeakingXP === 'function') {
          window.addSpeakingXP(50);
        }
        if (typeof window.markDailyStreakTaskCompleted === 'function') {
          window.markDailyStreakTaskCompleted('speaking');
        }
        if (typeof window.notifyLearnerStudyActivity === 'function') {
          window.notifyLearnerStudyActivity('speaking');
        }
      }
    } catch (err) {
      console.error('Scoring error:', err);
      alert('Có lỗi xảy ra trong quá trình chấm điểm: ' + (err.message || 'Vui lòng thử lại.'));
    } finally {
      state.isScoring = false;
      updateScoringLoadingUI(false);
    }
  }

  async function transcribeAudioViaGroq(apiKey, audioBlob) {
    const bType = String((audioBlob && audioBlob.type) || '').toLowerCase();
    const isApple = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent || '') && !window.MSStream;
    let primaryExt = 'webm';
    if (bType.includes('wav')) primaryExt = 'wav';
    else if (bType.includes('mp4') || bType.includes('m4a') || bType.includes('aac')) primaryExt = 'mp4';
    else if (bType.includes('ogg')) primaryExt = 'ogg';
    else if (bType.includes('mpeg') || bType.includes('mp3')) primaryExt = 'mp3';
    else if (isApple) primaryExt = 'mp4';

    const attempts = primaryExt === 'wav'
      ? [
          { model: 'whisper-large-v3-turbo', ext: 'wav' },
          { model: 'whisper-large-v3', ext: 'wav' }
        ]
      : [
          { model: 'whisper-large-v3-turbo', ext: primaryExt },
          { model: 'whisper-large-v3', ext: primaryExt },
          { model: 'whisper-large-v3-turbo', ext: primaryExt === 'mp4' ? 'm4a' : 'mp4' }
        ];

    let lastErr = '';
    for (const att of attempts) {
      try {
        const fd = new FormData();
        fd.append('file', audioBlob, `speech.${att.ext}`);
        fd.append('model', att.model);
        fd.append('language', 'en');
        fd.append('temperature', '0');

        const trResp = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${apiKey}` },
          body: fd
        });
        if (trResp.ok) {
          const trData = await trResp.json();
          const txt = (trData && trData.text) ? String(trData.text).trim() : '';
          if (txt) return { text: txt };
          lastErr = 'Whisper trả về văn bản rỗng (có thể file thu âm bị im lặng hoặc micro quá nhỏ)';
        } else {
          const errText = await trResp.text().catch(() => '');
          lastErr = `Whisper HTTP ${trResp.status}${errText ? ': ' + errText.slice(0, 120) : ''}`;
          if (trResp.status === 401 || trResp.status === 403) break;
        }
      } catch (e) {
        lastErr = e && e.message ? e.message : 'Lỗi kết nối Whisper';
      }
    }
    return { text: '', error: lastErr || 'Whisper không phản hồi' };
  }

  function setScoringStep(msg) {
    const stepEl = document.getElementById('spScoringStepText');
    if (stepEl && msg) stepEl.textContent = msg;
  }

  // Groq Cloud Evaluation Flow
  async function evaluateViaGroq(apiKey, item, audioBlob, fallbackTranscript) {
    let transcriptText = String(fallbackTranscript || '').trim();
    let whisperErr = '';
    if (audioBlob && audioBlob.size > 0) {
      setScoringStep('1/2 · Đang chuyển giọng nói sang chữ (Whisper AI)...');
      const wr = await transcribeAudioViaGroq(apiKey, audioBlob);
      if (wr.text) {
        transcriptText = wr.text;
        state.liveTranscript = transcriptText;
        const trBox = document.getElementById('spLiveTranscriptText');
        if (trBox) trBox.value = transcriptText;
        const badge = document.getElementById('spWordCountBadge');
        if (badge) {
          const wc = transcriptText.split(/\s+/).filter(Boolean).length;
          badge.textContent = wc + ' từ';
        }
      } else if (wr.error) {
        whisperErr = wr.error;
        console.warn('Whisper transcription failed:', whisperErr);
      }
    }

    // Validate transcribed speech strictly ONLY when we actually got text (or when no Whisper error masked audio)
    if (!transcriptText && whisperErr && audioBlob && audioBlob.size > 0) {
      const apiErr = new Error(whisperErr);
      apiErr.shortReason = whisperErr.slice(0, 48);
      throw apiErr;
    }

    const trCheck = validateSpokenResponse(transcriptText, item.part);
    if (!trCheck.valid) {
      const invalidErr = new Error(trCheck.message);
      invalidErr.isInvalidTranscript = true;
      throw invalidErr;
    }

    setScoringStep('2/2 · Đang chấm 4 tiêu chí IELTS & tạo gợi ý sửa...');

    const sysPrompt = `You are a Senior Official IELTS Speaking Examiner accredited by the British Council and IDP, and an elite native English pronunciation coach.

Evaluate the candidate's spoken response strictly according to the Official IELTS Speaking Band Descriptors (Public Version):
1. Fluency & Coherence (FC):
   - Speech rate, continuity, hesitation (content vs language search), repetition, self-correction.
   - Use of cohesive devices, discourse markers, connectors, logical idea development.
2. Lexical Resource (LR):
   - Naturalness, clarity, and ability to paraphrase or explain ideas smoothly using everyday English.
   - Do NOT require rare idioms or academic C2 collocations to reach Band 6.5–7.5 if the candidate expresses clear, natural ideas accurately.
   - Only note repetitive phrasing gently; suggest easy, natural conversational phrasing.
3. Grammatical Range & Accuracy (GRA):
   - Balance of simple and complex sentence structures (relative clauses, conditionals, passive, inversion, cleft sentences).
   - Frequency of error-free sentences, systemic vs non-systemic errors (tense consistency, agreement, prepositions, articles).
4. Pronunciation & Delivery (PR):
   - Intelligibility, sentence stress, rhythm, chunking, and phonological clarity based on the spoken text and speech rate.

STRICT PART-SPECIFIC RULES & LENGTH PENALTIES:
- Part 1 (Short Interview): Expect 2–4 well-developed sentences (approx. 25–50 words). If candidate gives a monosyllabic or 1-sentence answer without development, CAP Overall Band at 4.5–5.0.
- Part 2 (Long Turn / Cue Card): Candidate must address all prompts in the Cue Card and produce sustained speech for 1.5–2 minutes (approx. 130–220 words). If response is under 80 words, CAP Fluency at 4.5 and Overall at 5.0.
- Part 3 (Two-way In-depth Discussion): Expect abstract, balanced reasoning, cause-effect logic, and formal discourse markers. Casual or purely personal anecdotes must be penalized on Coherence.
- Off-topic Penalty: If the response fails to address the question prompt, severely penalize Fluency & Coherence (Band 4.0).

OUTPUT REQUIREMENTS:
Respond ONLY with a valid, clean JSON object matching this exact structure:
{
  "overallBand": 6.5,
  "criteria": {
    "fluency": {
      "band": 6.5,
      "feedback": "Nhận xét tiếng Việt chi tiết về tốc độ nói, độ trôi chảy, cách phát triển ý và các liên từ đã dùng.",
      "strengths": ["Điểm mạnh 1", "Điểm mạnh 2"],
      "improvements": ["Điểm cần khắc phục"]
    },
    "lexical": {
      "band": 6.0,
      "feedback": "Nhận xét tiếng Việt ngắn gọn, dễ hiểu về cách dùng từ theo đúng nội dung bạn vừa nói.",
      "collocationsUsed": ["cụm từ bạn dùng tốt 1", "cụm từ bạn dùng tốt 2"],
      "suggestedUpgrades": [
        {
          "original": "trích đúng 1 cụm bạn đã nói trong bài (tuyệt đối KHÔNG bịa từ không có trong bài)",
          "upgrade": "cách nói tự nhiên, dễ đọc hơn cho chính ý đó (Band 6.5–7.5)",
          "reason": "Giải thích ngắn 1 câu dễ hiểu vì sao hợp với bài nói của bạn"
        }
      ]
    },
    "grammar": {
      "band": 6.5,
      "feedback": "Nhận xét tiếng Việt chi tiết về cấu trúc câu đơn/phức, thì động từ và độ chính xác.",
      "errors": [
        {
          "original": "trích dẫn chính xác câu hoặc cụm sai của thí sinh",
          "correction": "câu đã được sửa chuẩn ngữ pháp",
          "reason": "Giải thích lỗi sai ngữ pháp bằng tiếng Việt một cách dễ hiểu"
        }
      ]
    },
    "pronunciation": {
      "band": 6.5,
      "feedback": "Nhận xét tiếng Việt về tốc độ phát âm (WPM), ngữ điệu, trọng âm câu và độ mượt mà khi nối âm."
    }
  },
  "upgradedAnswer": "Chỉnh mượt lại CHÍNH XÁC nội dung & câu chuyện thí sinh vừa nói (giữ nguyên đồ vật/người/địa điểm thí sinh chọn, sửa lỗi ngữ pháp & câu từ lủng củng để đạt Band 6.5–7.5 dễ đọc, không bịa sang chủ đề khác).",
  "topicVocabulary": [
    { "phrase": "cụm tự nhiên gắn trực tiếp với chủ đề bài nói của thí sinh", "ipa": "/.../", "meaning": "Nghĩa tiếng Việt ngắn gọn" }
  ]
}`;

    const durNote = (audioBlob && audioBlob.size > 0)
      ? `Voice Recording Duration: ${state.speakingDurationSec} seconds.`
      : 'Input Mode: Written Text Answer (do NOT penalize 0s speaking duration in Pronunciation; estimate delivery clarity fairly from sentence flow).';

    const userPrompt = `IELTS Speaking Part: ${item.part}
Target Band Scale: Practical Band 6.0–7.5 (reward clear natural communication; ALL suggestions and rewrites MUST stick 100% to the exact topic/details the candidate actually said — never suggest unrelated idioms or switch their example to a different object/story).
Question / Cue Card:
"${item.questionText}"

Candidate's Response:
"${transcriptText}"

${durNote}
Please provide the rigorous evaluation and JSON response.`;

    const candidateModels = [
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
      'gemma2-9b-it'
    ];
    let lastHttpStatus = 0;
    let chatData = null;
    let usedModel = candidateModels[0];

    for (const modelName of candidateModels) {
      const chatResp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: modelName,
          messages: [
            { role: 'system', content: sysPrompt },
            { role: 'user', content: userPrompt }
          ],
          temperature: 0.2,
          response_format: { type: 'json_object' }
        })
      });

      if (chatResp.ok) {
        chatData = await chatResp.json();
        usedModel = modelName;
        break;
      }
      lastHttpStatus = chatResp.status;
      // If API key itself is invalid (401), no point retrying other models
      if (chatResp.status === 401) {
        const keyErr = new Error('Groq API Key không hợp lệ hoặc đã hết hạn (HTTP 401)');
        keyErr.shortReason = 'Groq Key sai / hết hạn';
        throw keyErr;
      }
    }

    if (!chatData) {
      const rateErr = new Error(`Groq Chat API HTTP ${lastHttpStatus}`);
      rateErr.shortReason = `Groq HTTP ${lastHttpStatus}`;
      throw rateErr;
    }

    const rawContent = chatData.choices?.[0]?.message?.content;
    const parsed = JSON.parse(rawContent);
    const cr = parsed.criteria || {};
    const fcB = clampIeltsBand(cr.fluency && cr.fluency.band, 4.0, 7.5);
    const lrB = clampIeltsBand(cr.lexical && cr.lexical.band, 4.0, 7.5);
    const graB = clampIeltsBand(cr.grammar && cr.grammar.band, 4.0, 7.5);
    const prB = clampIeltsBand(cr.pronunciation && cr.pronunciation.band, 4.0, 7.5);
    if (cr.fluency) cr.fluency.band = fcB;
    if (cr.lexical) cr.lexical.band = lrB;
    if (cr.grammar) cr.grammar.band = graB;
    if (cr.pronunciation) cr.pronunciation.band = prB;
    parsed.overallBand = clampIeltsBand((fcB + lrB + graB + prB) / 4, 4.0, 7.5);
    parsed.inputMode = (audioBlob && audioBlob.size > 0) ? 'voice' : 'text';
    parsed.transcript = transcriptText;
    parsed.source = `Groq Cloud (${usedModel})`;
    return parsed;
  }

  function clampIeltsBand(val, minB = 4.0, maxB = 7.5) {
    const n = Number(val);
    if (!Number.isFinite(n)) return 6.0;
    const rounded = Math.round(n * 2) / 2;
    return Math.max(minB, Math.min(maxB, rounded));
  }

  function polishUserAnswerCleanly(text, errors) {
    let clean = String(text || '').trim().replace(/\s+/g, ' ');
    if (!clean) return '';
    // Apply any detected grammar fixes directly onto the user's own sentences
    if (Array.isArray(errors)) {
      errors.forEach(err => {
        if (err && err.original && err.correction && !err.correction.includes('/')) {
          clean = clean.replace(err.original, err.correction);
        }
      });
    }
    // Capitalize first letter and ensure ending punctuation
    clean = clean.charAt(0).toUpperCase() + clean.slice(1);
    if (!/[.!?]$/.test(clean)) clean += '.';
    return clean;
  }

  function extractRelevantPhrases(item, text, cleanWords, stopWords) {
    // Pick up to 4 clear, easy-to-read phrases directly tied to THIS question & the user's words
    const candidates = [];
    const seen = new Set();
    const pushItem = (phrase, ipa, meaning) => {
      const k = String(phrase || '').toLowerCase();
      if (!k || seen.has(k) || candidates.length >= 4) return;
      seen.add(k);
      candidates.push({ phrase, ipa: ipa || '', meaning });
    };

    // First look in Unit / Study4 KB collocations that match words in questionText or user's answer
    const qLower = ((item && item.questionText) || '').toLowerCase();
    const uLower = String(text || '').toLowerCase();
    const kb = getKnowledgeBankData(item);
    if (kb && Array.isArray(kb.collocations)) {
      const userAndQTokens = new Set((qLower + ' ' + uLower).replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(w => w.length >= 4));
      kb.collocations.forEach(c => {
        const pLower = String(c.phrase || '').toLowerCase();
        const hits = pLower.split(/\s+/).some(w => userAndQTokens.has(w));
        if (hits) pushItem(c.phrase, c.ipa, c.meaning);
      });
    }

    // Add practical spoken phrases matched to what the user didn't yet use or that directly fit the question
    if (!/\b(because|since)\b/.test(uLower)) {
      pushItem('Mainly because ...', '/ˈmeɪnli bɪˈkɒz/', 'Chủ yếu là vì (nối ngay lý do cho câu vừa nói)');
    }
    if (!/\b(for example|for instance)\b/.test(uLower)) {
      pushItem('For example, ...', '/fɔːr ɪɡˈzɑːmpl/', 'Ví dụ như... (chèn 1 chi tiết thật vào bài nói)');
    }
    if (!/\b(honestly|to be honest|personally)\b/.test(uLower)) {
      pushItem('To be honest, ...', '/tuː bi ˈɒnɪst/', 'Thành thật mà nói (mở ý tự nhiên)');
    }
    if (candidates.length < 3 && cleanWords && cleanWords.length) {
      const topicWords = Array.from(new Set(cleanWords.filter(w => w.length >= 5 && !stopWords.has(w)))).slice(0, 3);
      if (topicWords.length) {
        pushItem(topicWords.join(' · '), '', 'Từ khóa chính bạn đã dùng đúng trọng tâm bài');
      }
    }
    return candidates;
  }

  function buildCalibratedRewrite(item, text, errors) {
    const polished = polishUserAnswerCleanly(text, errors);
    const hasOpener = /^(to be honest|honestly|actually|well|personally|for me|in my view)/i.test(polished);
    const hasEnding = /(because|overall|all in all|every day|helpful|useful|important|enjoy|prefer)/i.test(polished);
    let out = polished;
    if (!hasOpener && out) {
      out = 'To be honest, ' + out.charAt(0).toLowerCase() + out.slice(1);
    }
    if (!hasEnding && out.split(/\s+/).length < 30) {
      out += ' That is mainly why it matters to me in daily life.';
    }
    return out;
  }

  // Strictly Calibrated Local IELTS Speaking Evaluator (Band 4.0–7.5, Natural Speech)
  function evaluateLocally(item, transcript, durationSec) {
    const part = String((item && item.part) || '1');
    const validation = validateSpokenResponse(transcript, part);
    if (!validation.valid) {
      return {
        overallBand: 0,
        invalid: true,
        invalidMessage: validation.message,
        criteria: {
          fluency: { band: 0, feedback: validation.message, strengths: [], improvements: ['Trả lời bằng câu tiếng Anh hoàn chỉnh'] },
          lexical: { band: 0, feedback: 'Không có từ vựng tiếng Anh hợp lệ để chấm.', collocationsUsed: [], suggestedUpgrades: [] },
          grammar: { band: 0, feedback: 'Không có cấu trúc câu tiếng Anh hợp lệ.', errors: [] },
          pronunciation: { band: 0, feedback: 'Không đủ dữ liệu giọng nói tiếng Anh.' }
        },
        upgradedAnswer: '',
        topicVocabulary: [],
        transcript: String(transcript || ''),
        speakingDurationSec: 0,
        source: 'Input Validator'
      };
    }

    const text = String(transcript || '').trim();
    const cleanWords = validation.validWords.map(w => w.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '')).filter(Boolean);
    const wordCount = cleanWords.length;
    const dur = Math.max(4, durationSec || Math.round(wordCount / 2.0));
    const wpm = Math.round((wordCount / dur) * 60);

    // Check Topic Relevance against Question & Topic keywords
    const stopWords = COMMON_EN_ANCHORS;
    const promptTokens = `${(item && item.questionText) || ''} ${(item && item.topicTitle) || ''}`
      .toLowerCase()
      .replace(/[^a-z\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 4 && !stopWords.has(w));
    const promptRoots = promptTokens.map(w => w.slice(0, 4));
    let topicHits = 0;
    cleanWords.forEach(cw => {
      if (cw.length >= 4 && promptRoots.some(r => cw.startsWith(r) || r.startsWith(cw.slice(0, 4)))) {
        topicHits++;
      }
    });
    const isOffTopic = promptRoots.length >= 2 && topicHits === 0 && wordCount < 35;

    // 1. Fluency & Coherence (FC) — Fair Band 4.0–7.5 calibration
    let fc = 5.5;
    let fcFeedback = '';
    const fcStrengths = [];
    const fcImprovements = [];
    const discourseCount = (text.match(/\b(however|moreover|furthermore|therefore|consequently|for instance|for example|personally|honestly|frankly|in addition|on the other hand|actually|specifically|because|since|so|mainly|overall|all in all)\b/gi) || []).length;

    if (part === '1') {
      if (wordCount < 10) {
        fc = 4.0;
        fcFeedback = `Câu trả lời quá ngắn (${wordCount} từ). Nên nói 2–3 câu (~25–45 từ) để đạt từ Band 6.0 trở lên.`;
        fcImprovements.push('Trả lời thẳng + 1 lý do ngắn (because...) + 1 ví dụ quen thuộc');
      } else if (wordCount < 18) {
        fc = 5.0;
        fcFeedback = `Câu trả lời hơi ngắn (${wordCount} từ). Ý chính rõ nhưng cần thêm 1 câu giải thích để lên Band 6.0+.`;
        fcImprovements.push('Thêm 1 câu giải thích ngắn (Mainly because... / For example...)');
      } else if (wordCount < 26) {
        fc = 6.0 + (discourseCount >= 1 ? 0.5 : 0);
        fcFeedback = `Độ dài vừa phải (${wordCount} từ), trả lời thẳng ý và dễ hiểu (mức Band ${fc}).`;
        fcStrengths.push(`Độ dài hợp lý (${wordCount} từ)`);
      } else if (wordCount < 42) {
        fc = 6.5 + (discourseCount >= 1 ? 0.5 : 0);
        fcFeedback = `Độ dài chuẩn Part 1 (${wordCount} từ), mạch nói tự nhiên và có liên kết ý.`;
        fcStrengths.push(`Đạt chuẩn độ dài Part 1 (${wordCount} từ)`, 'Mạch ý rõ ràng, dễ theo dõi');
      } else {
        fc = clampIeltsBand(7.0 + (discourseCount >= 2 ? 0.5 : 0), 6.0, 7.5);
        fcFeedback = `Trả lời đầy đặn (${wordCount} từ), phát triển ý mượt và tự nhiên (Band ${fc}).`;
        fcStrengths.push(`Phát triển ý tốt (${wordCount} từ)`, 'Có liên từ nối ý tự nhiên');
      }
    } else if (part === '2') {
      if (wordCount < 35) {
        fc = 4.0;
        fcFeedback = `Bài nói quá ngắn (${wordCount} từ) so với lượt độc thoại 1.5–2 phút của Part 2 (cần ~110–180 từ).`;
        fcImprovements.push('Kể đủ 4 mốc: Là gì -> Gặp khi nào -> Điểm thích nhất -> Cảm nhận');
      } else if (wordCount < 70) {
        fc = 5.0;
        fcFeedback = `Bài nói mới đạt ${wordCount} từ, còn hơi ngắn cho Part 2. Hãy kể thêm chi tiết bối cảnh.`;
        fcImprovements.push('Thêm 2–3 câu kể chuyện cụ thể để kéo dài lên Band 6.0–7.0');
      } else if (wordCount < 110) {
        fc = 6.0 + (discourseCount >= 2 ? 0.5 : 0);
        fcFeedback = `Bài nói đạt ${wordCount} từ, đủ cấu trúc cơ bản. Mở rộng thêm ví dụ/cảm xúc sẽ chắc Band 7.0.`;
        fcStrengths.push('Triển khai được mạch chuyện cơ bản');
      } else if (wordCount < 150) {
        fc = 6.5 + (discourseCount >= 2 ? 0.5 : 0);
        fcFeedback = `Bài độc thoại tốt (${wordCount} từ), kể mạch lạc và đủ ý chính.`;
        fcStrengths.push(`Độ dài tốt cho Part 2 (${wordCount} từ)`);
      } else {
        fc = clampIeltsBand(7.0 + (discourseCount >= 3 ? 0.5 : 0), 6.5, 7.5);
        fcFeedback = `Bài nói đầy đặn (${wordCount} từ), giữ mạch liên tục và tự nhiên (Band ${fc}).`;
        fcStrengths.push(`Lượt nói dài và mạch lạc (${wordCount} từ)`);
      }
    } else {
      if (wordCount < 15) {
        fc = 4.0;
        fcFeedback = `Câu trả lời Part 3 còn quá ngắn (${wordCount} từ). Nên nói ~35–60 từ.`;
        fcImprovements.push('Nêu quan điểm + 1 lý do + 1 ví dụ thực tế');
      } else if (wordCount < 28) {
        fc = 5.0 + (discourseCount >= 1 ? 0.5 : 0);
        fcFeedback = `Độ dài ${wordCount} từ tạm ổn nhưng cần thêm 1 câu giải thích hoặc ví dụ để lên Band 6.5+.`;
        fcImprovements.push('Thêm ví dụ quen thuộc ở Việt Nam để tăng chiều sâu');
      } else if (wordCount < 48) {
        fc = 6.0 + (discourseCount >= 1 ? 0.5 : 0);
        fcFeedback = `Trả lời đúng trọng tâm Part 3 (${wordCount} từ), lập luận rõ ràng.`;
        fcStrengths.push('Có quan điểm và giải thích rõ');
      } else {
        fc = clampIeltsBand(6.5 + (discourseCount >= 2 ? 0.5 : 0) + (wordCount >= 60 ? 0.5 : 0), 6.0, 7.5);
        fcFeedback = `Lập luận chắc chắn (${wordCount} từ), liên kết nguyên nhân — ví dụ tự nhiên.`;
        fcStrengths.push('Phát triển lập luận tốt cho Part 3');
      }
    }

    if (isOffTopic) {
      fc = Math.min(fc, 4.0);
      fcFeedback = `⚠️ Có dấu hiệu lạc đề: câu trả lời chưa bám sát từ khóa câu hỏi "${(item && item.questionText) || ''}". ` + fcFeedback;
      fcImprovements.unshift('Trả lời trực tiếp vào từ khóa chính của câu hỏi');
    }

    // 2. Lexical Resource (LR) — Calibrated Band 4.0–7.5 (no forced collocations)
    const uniqueWordsSet = new Set(cleanWords);
    const ttr = wordCount > 0 ? uniqueWordsSet.size / wordCount : 0;
    const expressiveWords = Array.from(uniqueWordsSet).filter(w => w.length >= 6 && !stopWords.has(w));
    const basicRepeats = (text.match(/\b(good|bad|very|nice|big|small|thing|things|stuff)\b/gi) || []).length;

    let lr = 5.0;
    if (wordCount < 10) {
      lr = 4.0;
    } else if (wordCount < 18) {
      lr = 5.0 + (expressiveWords.length >= 2 ? 0.5 : 0);
    } else if (wordCount < 30) {
      lr = 6.0 + (expressiveWords.length >= 3 ? 0.5 : 0);
    } else if (wordCount < 50) {
      lr = 6.5 + (expressiveWords.length >= 5 ? 0.5 : 0) + (expressiveWords.length >= 8 && ttr >= 0.52 ? 0.5 : 0);
    } else {
      lr = 6.5 + (expressiveWords.length >= 5 ? 0.5 : 0) + (expressiveWords.length >= 9 && ttr >= 0.45 ? 0.5 : 0);
    }
    if (basicRepeats >= 6) lr = Math.max(5.0, lr - 0.5);
    lr = clampIeltsBand(lr, 4.0, 7.5);

    // Optional natural everyday upgrades (easy to speak, never forced academic C2 jargon)
    const suggestedUpgrades = [];
    const lowerText = text.toLowerCase();

    if (/\bvery\s+good\b/.test(lowerText) || /\bgood\b/.test(lowerText)) {
      suggestedUpgrades.push({ original: "good / very good", upgrade: "really helpful / pretty nice / enjoyable", reason: "Gợi ý tự nhiên & dễ nói miệng hơn thay vì lặp 'good' (không bắt buộc)" });
    }
    if (/\bi\s+think\b/.test(lowerText)) {
      suggestedUpgrades.push({ original: "I think", upgrade: "Honestly / For me / In my view", reason: "Đổi gió nhẹ khi mở câu để nghe giống văn nói tự nhiên" });
    }
    if (/\ba\s+lot\s+of\b/.test(lowerText) || /\bmany\b/.test(lowerText)) {
      suggestedUpgrades.push({ original: "a lot of / many", upgrade: "plenty of / quite a few", reason: "Cụm đơn giản hàng ngày nhưng giúp điểm từ vựng lên Band 7.0+ dễ dàng" });
    }
    if (/\bhappy\b/.test(lowerText)) {
      suggestedUpgrades.push({ original: "happy", upgrade: "really glad / excited / felt great", reason: "Diễn đạt tự nhiên, dễ nhớ khi kể chuyện" });
    }
    if (/\bimportant\b/.test(lowerText)) {
      suggestedUpgrades.push({ original: "important", upgrade: "pretty important / makes a big difference", reason: "Nói nhẹ nhàng, tự nhiên như người bản xứ giao tiếp" });
    }
    if (/\bdifficult\b/.test(lowerText) || /\bhard\b/.test(lowerText)) {
      suggestedUpgrades.push({ original: "difficult / hard", upgrade: "a bit tough / pretty tricky", reason: "Ngắn gọn, dễ bật ra ngay mà vẫn ăn điểm tự nhiên" });
    }

    if (suggestedUpgrades.length === 0) {
      const sentsCount = text.split(/[.!?]+/).filter(s => s.trim().length > 2).length;
      if (sentsCount <= 1) {
        suggestedUpgrades.push({
          original: 'Bài đang gộp 1 câu dài',
          upgrade: 'Tách 2–3 câu ngắn: Trả lời thẳng → Because... → For example...',
          reason: 'Ngắt câu ngắn giúp người nghe dễ theo dõi và tránh hụt hơi'
        });
      } else if (!/\b(because|since|so)\b/.test(lowerText)) {
        suggestedUpgrades.push({
          original: 'Chưa thấy cụm nêu lý do',
          upgrade: 'Thêm "Mainly because..." ngay sau ý chính vừa nói',
          reason: 'Giải thích thêm 1 lý do gắn đúng nội dung bạn vừa nói sẽ tăng điểm Fluency & Coherence'
        });
      }
    }

    // 3. Grammatical Range & Accuracy (GRA) — Band 4.0–7.5
    const clauses = (text.match(/\b(because|although|though|even if|which|that|when|while|whereas|since|if|as soon as|in order that)\b/gi) || []).length;
    let gra = 5.0;
    if (wordCount < 10) gra = 4.0;
    else if (wordCount < 19) gra = 5.0 + (clauses >= 1 ? 0.5 : 0);
    else if (wordCount < 35) gra = 6.0 + (clauses >= 1 ? 0.5 : 0) + (clauses >= 2 ? 0.5 : 0);
    else gra = 6.5 + (clauses >= 2 ? 0.5 : 0) + (clauses >= 4 ? 0.5 : 0);

    // Advanced Grammar Error Detection
    const errors = [];
    if (/\b(he|she|it)\s+(don't|have|go|want|make|need|say|like)\b/i.test(text)) {
      const match = text.match(/\b(he|she|it)\s+(don't|have|go|want|make|need|say|like)\b/i)[0];
      errors.push({
        original: match,
        correction: match.replace(/don't/i, "doesn't").replace(/have/i, "has").replace(/go/i, "goes").replace(/want/i, "wants").replace(/make/i, "makes").replace(/need/i, "needs").replace(/say/i, "says").replace(/like/i, "likes"),
        reason: "Hòa hợp chủ vị: Chủ ngữ ngôi thứ ba số ít (he/she/it) phải dùng động từ chia số ít (-s/-es) hoặc trợ động từ 'doesn't'."
      });
    }
    if (/\b(everybody|everyone|nobody|someone)\s+(are|were|have)\b/i.test(text)) {
      const match = text.match(/\b(everybody|everyone|nobody|someone)\s+(are|were|have)\b/i)[0];
      errors.push({
        original: match,
        correction: match.replace(/are/i, "is").replace(/were/i, "was").replace(/have/i, "has"),
        reason: "Đại từ bất định (everyone, everybody,...) luôn được tính là số ít và đi kèm động từ số ít (is, was, has)."
      });
    }
    if (/\bin\s+(the\s+)?(yesterday|tomorrow)\b/i.test(text)) {
      errors.push({
        original: "in yesterday / in tomorrow",
        correction: "yesterday / tomorrow",
        reason: "Trạng từ chỉ thời gian 'yesterday', 'tomorrow' không đi kèm giới từ 'in'."
      });
    }
    if (/\b(listen|listening)\s+([a-z]+)/i.test(text) && !/\b(listen|listening)\s+to\b/i.test(text) && /\b(listen|listening)\s+(music|songs|radio|podcast)/i.test(text)) {
      errors.push({
        original: "listen music",
        correction: "listen to music",
        reason: "Động từ 'listen' là nội động từ, bắt buộc phải có giới từ 'to' trước tân ngữ (listen to something)."
      });
    }
    if (/\bvery\s+(delicious|exhausted|freezing|furious|impossible|vital|essential)\b/i.test(text)) {
      const match = text.match(/\bvery\s+(delicious|exhausted|freezing|furious|impossible|vital|essential)\b/i)[0];
      errors.push({
        original: match,
        correction: match.replace(/very/i, "absolutely / completely"),
        reason: "Tính từ tuyệt đối (Extreme Adjectives) không đi với 'very'. Hãy dùng 'absolutely' hoặc 'completely'."
      });
    }
    if (/\b(can\s+able\s+to|could\s+able\s+to)\b/i.test(text)) {
      errors.push({
        original: "can able to",
        correction: "am able to / can",
        reason: "Lỗi thừa modal verb: Không dùng 'can able to'. Chỉ dùng 'can' hoặc 'be able to'."
      });
    }
    if (/\b(did\s+went|did\s+saw|did\s+bought)\b/i.test(text)) {
      const match = text.match(/\b(did\s+went|did\s+saw|did\s+bought)\b/i)[0];
      errors.push({
        original: match,
        correction: match.replace(/went/i, "go").replace(/saw/i, "see").replace(/bought/i, "buy"),
        reason: "Sau trợ động từ 'did/didn't', động từ chính phải giữ ở dạng nguyên thể không to (bare infinitive)."
      });
    }

    if (errors.length >= 1) gra = Math.max(4.0, gra - 0.5 * Math.min(2, errors.length));
    gra = clampIeltsBand(gra, 4.0, 7.5);

    // 4. Pronunciation & Delivery (PR) — Fair Band 4.0–7.5 for both voice & text
    const isTextOnly = !durationSec || durationSec <= 0 || state.preferTextTranscript || state.answerMode === 'text';
    let pr = 6.0;
    if (isTextOnly) {
      pr = clampIeltsBand((fc + lr + gra) / 3, 4.0, 7.5);
    } else if (wordCount < 12) {
      pr = 4.0;
    } else {
      pr = clampIeltsBand(fc >= 6.5 ? 6.5 : 6.0, 5.0, 7.5);
      if (wpm >= 85 && wpm <= 155 && wordCount >= 25) {
        pr = clampIeltsBand(Math.max(pr, (fc + lr) / 2), 5.5, 7.5);
      }
    }

    // Consistent Band 4.0–7.5 Overall Calibration
    let rawOverall = (fc + lr + gra + pr) / 4;
    if (isOffTopic) rawOverall = Math.min(rawOverall, 4.0);
    if (part === '1' && wordCount < 12) rawOverall = Math.min(rawOverall, 4.5);
    else if (part === '1' && wordCount < 20) rawOverall = Math.min(rawOverall, 5.5);
    if (part === '2' && wordCount < 35) rawOverall = Math.min(rawOverall, 4.0);
    else if (part === '2' && wordCount < 70) rawOverall = Math.min(rawOverall, 5.0);
    else if (part === '2' && wordCount < 110) rawOverall = Math.min(rawOverall, 6.0);
    if (part === '3' && wordCount < 15) rawOverall = Math.min(rawOverall, 4.5);
    else if (part === '3' && wordCount < 28) rawOverall = Math.min(rawOverall, 5.5);
    const overallBand = clampIeltsBand(rawOverall, 4.0, 7.5);

    const upgradedAnswer = buildCalibratedRewrite(item, text, errors);
    const relevantTopicVocab = extractRelevantPhrases(item, text, cleanWords, stopWords);

    return {
      overallBand: overallBand,
      criteria: {
        fluency: {
          band: fc,
          feedback: fcFeedback,
          strengths: fcStrengths.length ? fcStrengths : ['Duy trì được nhịp độ nói tương đối ổn định'],
          improvements: fcImprovements.length ? fcImprovements : ['Sử dụng thêm các liên từ kết nối tự nhiên để bài nói mượt mà hơn']
        },
        lexical: {
          band: lr,
          feedback: `Ghi nhận ${wordCount} từ tiếng Anh hợp lệ (${expressiveWords.length} từ diễn đạt rõ ý). ${wordCount < 18 ? 'Câu hơi ngắn — chỉ cần thêm 1 câu giải thích đơn giản là điểm từ vựng sẽ tăng.' : 'Diễn đạt rõ ràng, tự nhiên — không cần ép nhồi collocation học thuật vẫn đạt Band tốt.'}`,
          collocationsUsed: expressiveWords.slice(0, 4),
          suggestedUpgrades: suggestedUpgrades
        },
        grammar: {
          band: gra,
          feedback: `Phát hiện ${clauses} mệnh đề nối (because, when, which, if...). Chỉ cần nói đúng thì cơ bản và dùng câu ghép ngắn là đủ đạt Band 6.5–7.5.`,
          errors: errors
        },
        pronunciation: {
          band: pr,
          feedback: isTextOnly
            ? `Chế độ trả lời bằng chữ (${wordCount} từ): điểm ước tính theo độ mượt câu chữ. Bạn có thể bấm "🔊 Nghe câu mình viết" để nghe lại cách đọc hoặc dùng 🎤 Ghi âm để AI chấm phát âm.`
            : `Tốc độ nói trung bình đạt ${wpm} từ/phút (chuẩn IELTS tự nhiên: 100–145 WPM). Hãy nói chậm vừa phải, rõ từng ý thay vì cố nói nhanh.`
        }
      },
      inputMode: isTextOnly ? 'text' : 'voice',
      upgradedAnswer: upgradedAnswer,
      topicVocabulary: relevantTopicVocab,
      transcript: text || '(Ghi âm trực tiếp - không có văn bản live)',
      speakingDurationSec: dur,
      source: 'Local Smart Heuristic (Chưa có Groq Key)'
    };
  }

  // Save history
  function savePracticeHistory(item, evaluation) {
    try {
      const hist = JSON.parse(localStorage.getItem(STORAGE_SPEAKING_HISTORY) || '[]');
      hist.unshift({
        id: 'sp_' + Date.now(),
        date: new Date().toISOString(),
        part: item.part,
        title: item.topicTitle,
        question: item.questionText,
        overallBand: evaluation.overallBand,
        criteria: evaluation.criteria,
        transcript: evaluation.transcript,
        durationSec: state.speakingDurationSec
      });
      localStorage.setItem(STORAGE_SPEAKING_HISTORY, JSON.stringify(hist.slice(0, 50)));
      renderHistoryModalList();
    } catch (e) {}
  }

  // Render Topic Selector with Search & Filter
  function renderTopicSelector() {
    const f = getForecast();
    const select = document.getElementById('spTopicSelect');
    if (!select) return;

    const query = (state.searchQuery || '').toLowerCase().trim();
    select.innerHTML = '';

    const doneMap = getDoneQuestions();

    if (state.currentPart === '1') {
      f.p1.forEach((t, idx) => {
        if (query && !t.t.toLowerCase().includes(query)) return;
        const opt = document.createElement('option');
        opt.value = idx;
        const doneCount = t.q.filter(q => !!doneMap[q.trim()]).length;
        const statusIcon = doneCount === t.q.length ? '✓ ' : (doneCount > 0 ? `(${doneCount}/${t.q.length}) ` : '');
        opt.textContent = `${statusIcon}${idx + 1}. ${t.t} (${t.q.length} câu hỏi)`;
        if (idx === state.currentTopicIndex) opt.selected = true;
        select.appendChild(opt);
      });
    } else if (state.currentPart === '2' || state.currentPart === '3') {
      f.p2.forEach((cue, idx) => {
        if (query && !cue.t.toLowerCase().includes(query)) return;
        const opt = document.createElement('option');
        opt.value = idx;
        const isDone = !!doneMap[(cue.card || cue.t).trim()];
        const statusIcon = isDone ? '✓ ' : '';
        const p3Count = cue.q ? cue.q.length : 0;
        opt.textContent = state.currentPart === '2'
          ? `${statusIcon}${idx + 1}. [Cue Card] ${cue.t}`
          : `${statusIcon}${idx + 1}. [Part 3] ${cue.t} (${p3Count} câu)`;
        if (idx === state.currentTopicIndex) opt.selected = true;
        select.appendChild(opt);
      });
    }
  }

  // Render Question Selector with Progress Dots (.fc-dots)
  function renderQuestionSelector() {
    const container = document.getElementById('spQuestionPills');
    if (!container) return;

    if (state.currentPart === '2') {
      const cur = getCurrentItem();
      const doneMap = getDoneQuestions();
      const cueCardsList = (cur && cur.topic && cur.topic.cueCards) || [];
      const uId = (cur && cur.topic && cur.topic.unitData && cur.topic.unitData.id) || ('u' + (state.currentTopicIndex + 1));
      const activeCueIdx = (state.selectedCueCardIndex && state.selectedCueCardIndex[uId]) || 0;

      if (cueCardsList.length > 1) {
        let pillsHtml = '<div class="flex items-center gap-1.5 flex-wrap">';
        cueCardsList.forEach((c, cIdx) => {
          const isCurrent = cIdx === activeCueIdx;
          const doneInfo = doneMap[(c.t || '').trim()];
          const isDone = !!doneInfo;
          const band = doneInfo && typeof doneInfo === 'object' && doneInfo.band ? doneInfo.band : '';
          let cls = 'q-nav-btn is-cue px-2 py-1 text-xs font-bold';
          if (isCurrent) cls += ' current';
          else if (isDone) cls += ' done';
          pillsHtml += `
            <button type="button" onclick="SpeakingEngine.selectCueCard('${uId}', ${cIdx})" class="${cls}" title="${c.t}${band ? ` · Band ${band}` : ''}">
              ${c.code || (cIdx + 1)}
            </button>
          `;
        });
        pillsHtml += '</div>';
        container.innerHTML = pillsHtml;
        return;
      }

      const doneInfo = cur ? doneMap[cur.questionText.trim()] : null;
      const isDone = !!doneInfo;
      const band = doneInfo && typeof doneInfo === 'object' && doneInfo.band ? doneInfo.band : '';
      container.innerHTML = `
        <div class="flex items-center gap-2">
          <span class="q-nav-btn is-cue current">Cue Card</span>
          ${isDone ? `<span class="text-xs font-bold text-[#16a34a] flex items-center gap-1">✓ Đã làm ${band ? `(Band ${band})` : ''}</span>` : ''}
        </div>
      `;
      return;
    }

    const f = getForecast();
    let questions = [];
    if (state.currentPart === '1') {
      const topic = f.p1[state.currentTopicIndex] || f.p1[0];
      questions = topic ? topic.q : [];
    } else if (state.currentPart === '3') {
      const cue = f.p2[state.currentTopicIndex] || f.p2[0];
      questions = cue && cue.q ? cue.q : [];
    }

    const doneMap = getDoneQuestions();
    let html = '';
    questions.forEach((q, idx) => {
      const isCurrent = idx === state.currentQuestionIndex;
      const doneInfo = doneMap[q.trim()];
      const isDone = !!doneInfo;
      const band = doneInfo && typeof doneInfo === 'object' && doneInfo.band ? doneInfo.band : '';
      let cls = 'q-nav-btn';
      if (isCurrent) cls += ' current';
      else if (isDone) cls += ' done';

      html += `
        <button type="button" onclick="SpeakingEngine.selectQuestionIndex(${idx})" class="${cls}" title="Câu ${idx + 1}${band ? ` · Band ${band}` : ''}">
          ${idx + 1}${isDone ? '<span class="text-[9px] ml-0.5 font-bold">✓</span>' : ''}
        </button>
      `;
    });
    container.innerHTML = html;
  }

  function renderCurrentQuestionBoard() {
    const cur = getCurrentItem();
    const titleEl = document.getElementById('spActiveTopicTitle');
    const qBox = document.getElementById('spActiveQuestionBox');
    const cueZone = document.getElementById('spCueCardZone');
    const noteZone = document.getElementById('spScratchpadZone');

    if (titleEl) titleEl.textContent = cur.topicTitle;

    if (state.currentPart === '2' && cur.cueCard) {
      if (qBox) qBox.classList.add('hidden');
      if (cueZone) {
        cueZone.classList.remove('hidden');
        const cue = cur.cueCard;
        const cuesHtml = (cue.cue || []).map(c => `<li class="my-1 font-medium">${c}</li>`).join('');

        const cueCardsList = cur.topic && cur.topic.cueCards ? cur.topic.cueCards : null;
        let cuePickerHtml = '';
        if (cueCardsList && cueCardsList.length > 1) {
          const uId = cur.topic.unitData ? cur.topic.unitData.id : 'default';
          const activeCueIdx = (state.selectedCueCardIndex && state.selectedCueCardIndex[uId]) || 0;
          cuePickerHtml = `
            <div class="flex items-center gap-1.5 flex-wrap mb-3 p-1.5 bg-slate-100/80 rounded-xl border border-slate-200">
              <span class="text-xs font-bold text-slate-500 mr-1 pl-1">Chọn bài Cue Card:</span>
              ${cueCardsList.map((c, cIdx) => `
                <button type="button" onclick="SpeakingEngine.selectCueCard('${uId}', ${cIdx})"
                  class="px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${cIdx === activeCueIdx ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'}">
                  ${c.label || ('Đề ' + (c.code || (cIdx + 1)))}
                </button>
              `).join('')}
            </div>
          `;
        }

        cueZone.innerHTML = `
          ${cuePickerHtml}
          <div class="cue-card-container">
            <div class="flex items-center justify-between gap-2 flex-wrap mb-3 border-b border-[#ece8f1] pb-2">
              <span class="part-chip" style="font-size: 11px; font-weight: 800; color: var(--accent-ink); background: var(--accent-wash); padding: 2px 10px; border-radius: 999px;">
                PART 2 · CUE CARD ${cue.code ? '(' + cue.code + ')' : ''}
              </span>
              <div class="flex items-center gap-1.5">
                <button type="button" onclick="SpeakingEngine.showSampleAnswer()" class="ni-nav-btn" style="padding: 3px 10px; font-size: 12px; background: #ecfdf5; color: #047857; border-color: #a7f3d0;">
                  📖 Xem Mẫu 7.5
                </button>
                <button type="button" onclick="SpeakingEngine.speakCurrentQuestion()" class="ni-nav-btn" style="padding: 3px 8px; font-size: 12px;">
                  🔊 Nghe đề thi
                </button>
              </div>
            </div>
            <h3 class="text-lg md:text-xl font-extrabold text-[#221c2b] mb-2 leading-snug">${cue.card || cue.t}</h3>
            ${cuesHtml ? `<span class="cue-say">You should say:</span><ul class="cue-list mb-3">${cuesHtml}</ul>` : ''}
            ${cue.ex ? `<p class="text-sm font-semibold text-[#5f5870] italic pt-2 border-t border-[#ece8f1]">And explain: ${cue.ex}</p>` : ''}
            ${cue.followUp && cue.followUp.q ? `<div class="mt-3 pt-2.5 border-t border-dashed border-[#dfd8ea] text-xs"><span class="font-extrabold text-indigo-700 uppercase">Follow-up:</span> <span class="font-semibold text-[#221c2b]">${cue.followUp.q}</span></div>` : ''}
          </div>
        `;
      }

      if (noteZone) {
        noteZone.classList.remove('hidden');
        const noteArea = document.getElementById('spScratchpadEditor');
        if (noteArea) {
          noteArea.value = loadCueNote(cur.topicTitle);
          noteArea.oninput = function () {
            saveCueNote(cur.topicTitle, noteArea.value);
          };
        }
        resetPrepTimer();
      }

    } else {
      if (cueZone) cueZone.classList.add('hidden');
      if (noteZone) noteZone.classList.add('hidden');
      if (qBox) {
        qBox.classList.remove('hidden');
        qBox.innerHTML = `
          <div class="pv-card">
            <div class="flex items-center justify-between gap-2 flex-wrap mb-2">
              <span class="text-xs font-bold text-[#5f5870] uppercase tracking-wider">
                ${state.currentPart === '1' ? 'Part 1 · Phỏng vấn ngắn' : 'Part 3 · Thảo luận chuyên sâu'} · Câu ${state.currentQuestionIndex + 1}
              </span>
              <div class="flex items-center gap-1.5">
                <button type="button" onclick="SpeakingEngine.showSampleAnswer()" class="ni-nav-btn" style="padding: 3px 10px; font-size: 12px; background: #ecfdf5; color: #047857; border-color: #a7f3d0;">
                  📖 Xem Mẫu 7.5
                </button>
                <button type="button" onclick="SpeakingEngine.speakCurrentQuestion()" class="ni-nav-btn" style="padding: 3px 8px; font-size: 12px;" title="Nghe phát âm câu hỏi">
                  🔊 Nghe câu hỏi
                </button>
              </div>
            </div>
            <p class="q-text" style="font-size: 20px; line-height: 1.35; font-weight: 700; color: var(--ink); margin: 6px 0 2px;">${cur.questionText}</p>
          </div>
        `;
      }
    }

    if (state.isIdeaOpen) {
      loadIdeaForCurrentQuestion();
    } else {
      renderIdeaBox();
    }
  }

  function updateRecordingUI(isRecording) {
    const btn = document.getElementById('spBtnRecord');
    const statusText = document.getElementById('spRecordingStatus');
    const timerEl = document.getElementById('spRecTimer');
    const liveBox = document.getElementById('spLiveTranscriptBox');
    const meterWrap = document.getElementById('spMicMeterWrap');

    if (!btn) return;

    if (isRecording) {
      btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" class="w-7 h-7 text-white fill-white" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2" ry="2"/></svg>`;
      btn.className = 'rec-btn recording w-20 h-20 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg shadow-rose-600/40 transition transform hover:scale-105 cursor-pointer';
      if (statusText) statusText.innerHTML = '<span class="text-rose-600 font-bold flex items-center justify-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping"></span> Đang thu âm... Nhấn nút vuông để dừng</span>';
      if (timerEl) timerEl.classList.remove('text-slate-400');
      if (meterWrap) meterWrap.classList.remove('hidden');
      if (liveBox) liveBox.classList.remove('hidden');
    } else {
      btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" class="w-8 h-8 text-white fill-none stroke-current stroke-2" viewBox="0 0 24 24" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>`;
      btn.className = 'rec-btn w-20 h-20 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center shadow-lg shadow-indigo-600/40 transition transform hover:scale-105 cursor-pointer';
      if (statusText) statusText.innerHTML = '<span class="text-slate-600 font-medium">Bấm micro để bắt đầu ghi âm câu trả lời</span>';
      if (meterWrap) meterWrap.classList.add('hidden');
    }
    if (window.lucide) window.lucide.createIcons();
  }

  function renderAudioPlayback() {
    const playerZone = document.getElementById('spAudioPlayerZone');
    const audioEl = document.getElementById('spPlaybackAudio');
    const scoreBtn = document.getElementById('spBtnScoreNow');
    
    if (playerZone && audioEl && state.audioUrl) {
      audioEl.src = state.audioUrl;
      playerZone.classList.remove('hidden');
      if (scoreBtn) scoreBtn.classList.remove('hidden');
    }
  }

  function updateScoringLoadingUI(isScoring) {
    ['spBtnScoreNow', 'spBtnScoreText'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) {
        btn.disabled = isScoring;
        btn.classList.toggle('opacity-50', isScoring);
      }
    });
    const loadingZone = document.getElementById('spScoringLoading');
    if (loadingZone) {
      loadingZone.classList.toggle('hidden', !isScoring);
    }
  }

    function renderEvaluationResult(res) {
    const resultZone = document.getElementById('spResultZone');
    if (!resultZone || !res) return;

    resultZone.classList.remove('hidden');
    const pl = document.getElementById('spResultPlaceholder'); if (pl) pl.classList.add('hidden');

    const ob = res.overallBand || 6.5;
    const crits = res.criteria || {};
    const fc = crits.fluency || { band: 6.0, feedback: '', strengths: [], improvements: [] };
    const lr = crits.lexical || { band: 6.0, feedback: '', suggestedUpgrades: [] };
    const gra = crits.grammar || { band: 6.0, feedback: '', errors: [] };
    const pr = crits.pronunciation || { band: 6.0, feedback: '' };

    // Format errors table
    let errorsHtml = '';
    if (gra.errors && gra.errors.length) {
      errorsHtml = gra.errors.map((err, i) => `
        <div class="err-box p-3 rounded-xl bg-rose-50/70 border border-rose-200/80 mb-2.5 text-xs space-y-1.5">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="px-1.5 py-0.5 rounded font-bold bg-rose-200/70 text-rose-800 text-[10px]">Lỗi ${i + 1}</span>
            <del class="text-rose-600 font-semibold line-through">"${err.original || ''}"</del>
            <span class="text-slate-400 font-bold">→</span>
            <ins class="text-emerald-700 font-bold no-underline bg-emerald-100/70 px-1.5 py-0.5 rounded">"${err.correction || ''}"</ins>
          </div>
          <p class="text-slate-600 leading-relaxed font-medium"><strong class="text-slate-800">Giải thích:</strong> ${err.reason || err.rule || 'Cần chỉnh sửa cho đúng ngữ pháp chuẩn.'}</p>
        </div>
      `).join('');
    } else {
      errorsHtml = `<div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 font-medium flex items-center gap-2">
        <span class="text-base">✓</span> <span>Không phát hiện lỗi ngữ pháp nghiêm trọng. Diễn đạt tương đối chính xác và tự nhiên!</span>
      </div>`;
    }

    // Format Vocabulary Upgrade Table
    let vocabUpgradesHtml = '';
    const upgradesList = lr.suggestedUpgrades || [];
    if (upgradesList.length) {
      vocabUpgradesHtml = `
        <div class="pv-card p-3.5 space-y-2">
          <h5 class="font-bold text-xs uppercase tracking-wider text-indigo-700 flex items-center gap-1.5">
            <span>💬 Gợi Ý Diễn Đạt Tự Nhiên Hơn (Không Bắt Buộc)</span>
          </h5>
          <div class="grid grid-cols-1 gap-2 pt-1">
            ${upgradesList.map(u => {
              if (typeof u === 'string') {
                return `<div class="p-2 rounded-lg bg-indigo-50/60 border border-indigo-100 text-xs text-indigo-900 font-semibold">• ${u}</div>`;
              }
              return `
                <div class="p-2.5 rounded-xl bg-indigo-50/50 border border-indigo-100/80 text-xs space-y-1">
                  <div class="flex items-center gap-2 flex-wrap">
                    <span class="text-slate-500 font-medium">Từ cơ bản: <code class="text-rose-600 bg-rose-50 px-1 py-0.5 rounded font-mono">${u.original || ''}</code></span>
                    <span class="text-slate-400">→</span>
                    <span class="text-indigo-700 font-bold bg-white px-2 py-0.5 rounded border border-indigo-200 shadow-sm">✨ ${u.upgrade || ''}</span>
                  </div>
                  ${u.reason ? `<p class="text-[11px] text-slate-500 italic mt-0.5">${u.reason}</p>` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }

    const isLocalEngine = (res.source || '').includes('Local');
    const upg = res.upgradedAnswer || '';

    resultZone.innerHTML = `
      <div class="space-y-3.5">
        <!-- Top Overall Band Score Card -->
        <div class="pv-card p-4">
          <div class="score-line">
            <div class="score-main">
              <b class="text-3xl text-indigo-600">${ob}</b>
              <span class="text-xs font-semibold text-slate-500">Overall Band ước tính</span>
            </div>
            <div class="mini-bands">
              <div class="mini-band">
                <b style="color: var(--fluency)">${fc.band || 6.0}</b>
                <span><i class="dot fluency"></i> Fluency</span>
              </div>
              <div class="mini-band">
                <b style="color: var(--lexical)">${lr.band || 6.0}</b>
                <span><i class="dot lexical"></i> Lexical</span>
              </div>
              <div class="mini-band">
                <b style="color: var(--grammar)">${gra.band || 6.0}</b>
                <span><i class="dot grammar"></i> Grammar</span>
              </div>
              <div class="mini-band">
                <b style="color: var(--pronunciation)">${pr.band || 6.0}</b>
                <span><i class="dot pronunciation"></i> Pronunciation</span>
              </div>
            </div>
          </div>

          <div class="flex items-center justify-between text-xs text-slate-500 pt-3 mt-3 border-t border-slate-200/80">
            <span class="flex items-center gap-1.5">
              <span>Động cơ:</span>
              <strong class="${isLocalEngine ? 'text-amber-700 font-bold' : 'text-emerald-700 font-bold'}">${res.source || 'AI Engine'}</strong>
              <span>· Thời gian: <strong>${res.speakingDurationSec || state.speakingDurationSec}s</strong></span>
            </span>
            <button type="button" onclick="SpeakingEngine.speakText('${upg.replace(/'/g, "\\'")}')" class="ni-nav-btn text-xs py-1 px-2.5 flex items-center gap-1" title="Nghe bài mẫu giọng bản xứ">
              🔊 Nghe bài mẫu
            </button>
          </div>

          ${isLocalEngine ? `
          <div class="mt-3 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center justify-between gap-2">
            <span>💡 Bạn đang dùng bộ chấm Local. Gắn <strong>Groq API Key</strong> miễn phí để mở khóa Llama 3.3 70B chấm sâu chuẩn giám khảo IDP!</span>
            <button type="button" onclick="SpeakingEngine.openGroqModal()" class="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-bold text-[11px] shrink-0 hover:bg-amber-700 transition">
              Cài Key Ngay
            </button>
          </div>
          ` : ''}
        </div>

        <!-- 4 Criteria Detailed Assessment Cards -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <!-- FC Card -->
          <div class="pv-card p-3 space-y-1.5 text-xs border-l-4" style="border-left-color: var(--fluency);">
            <div class="flex items-center justify-between">
              <span class="font-bold text-slate-700">🗣️ Fluency & Coherence</span>
              <span class="font-extrabold text-xs px-2 py-0.5 rounded bg-slate-100" style="color: var(--fluency);">Band ${fc.band || 6.0}</span>
            </div>
            <p class="text-slate-600 leading-relaxed">${fc.feedback || ''}</p>
            ${(fc.strengths && fc.strengths.length) ? `
              <div class="text-[11px] text-emerald-700 pt-1">
                <strong>✓ Điểm cộng:</strong> ${fc.strengths.join(', ')}
              </div>` : ''}
            ${(fc.improvements && fc.improvements.length) ? `
              <div class="text-[11px] text-rose-700">
                <strong>⚠ Cần khắc phục:</strong> ${fc.improvements.join(', ')}
              </div>` : ''}
          </div>

          <!-- LR Card -->
          <div class="pv-card p-3 space-y-1.5 text-xs border-l-4" style="border-left-color: var(--lexical);">
            <div class="flex items-center justify-between">
              <span class="font-bold text-slate-700">📚 Lexical Resource</span>
              <span class="font-extrabold text-xs px-2 py-0.5 rounded bg-slate-100" style="color: var(--lexical);">Band ${lr.band || 6.0}</span>
            </div>
            <p class="text-slate-600 leading-relaxed">${lr.feedback || ''}</p>
          </div>

          <!-- GRA Card -->
          <div class="pv-card p-3 space-y-1.5 text-xs border-l-4" style="border-left-color: var(--grammar);">
            <div class="flex items-center justify-between">
              <span class="font-bold text-slate-700">✍️ Grammatical Range</span>
              <span class="font-extrabold text-xs px-2 py-0.5 rounded bg-slate-100" style="color: var(--grammar);">Band ${gra.band || 6.0}</span>
            </div>
            <p class="text-slate-600 leading-relaxed">${gra.feedback || ''}</p>
          </div>

          <!-- PR Card -->
          <div class="pv-card p-3 space-y-1.5 text-xs border-l-4" style="border-left-color: var(--pronunciation);">
            <div class="flex items-center justify-between">
              <span class="font-bold text-slate-700">🎯 Pronunciation & Delivery</span>
              <span class="font-extrabold text-xs px-2 py-0.5 rounded bg-slate-100" style="color: var(--pronunciation);">Band ${pr.band || 6.0}</span>
            </div>
            <p class="text-slate-600 leading-relaxed">${pr.feedback || ''}</p>
          </div>
        </div>

        <!-- Transcript / Written Answer -->
        ${res.transcript ? `
        <div class="pv-card p-3.5 text-xs space-y-1">
          <span class="font-bold text-slate-500 uppercase tracking-wider block">${res.inputMode === 'text' ? '✍️ Câu Trả Lời Bằng Chữ Của Bạn' : '🎤 Lời Bạn Đã Nói (Transcript)'}</span>
          <p class="text-slate-800 bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 leading-relaxed font-mono text-[12px]">"${res.transcript}"</p>
        </div>` : ''}

        <!-- Detailed Error Correction Table -->
        <div class="pv-card p-3.5 space-y-2">
          <div class="flex items-center justify-between">
            <h5 class="font-bold text-xs uppercase tracking-wider text-rose-700 flex items-center gap-1.5">
              <span>🔍 Chữa Lỗi Ngữ Pháp & Dùng Từ Chi Tiết</span>
            </h5>
            <span class="text-[11px] text-slate-400 font-medium"><del class="text-rose-500">chữ sai</del> → <ins class="text-emerald-600 font-bold no-underline">chữ đúng</ins></span>
          </div>
          <div class="space-y-1.5 pt-1">
            ${errorsHtml}
          </div>
        </div>

        <!-- Vocabulary Upgrades -->
        ${vocabUpgradesHtml}

        <!-- Upgraded Band 8.5+ Model Answer -->
        <div class="pv-card p-4 space-y-2 bg-gradient-to-br from-indigo-50/80 via-white to-purple-50/60 border border-indigo-200/90 shadow-sm">
          <div class="flex items-center justify-between gap-2 border-b border-indigo-100 pb-2.5">
            <span class="font-extrabold text-xs uppercase tracking-wider text-indigo-700 flex items-center gap-1.5">
              <span>✨ Bản Gợi Ý Nói Tự Nhiên (Band 6.5–7.5)</span>
              <span class="text-[10px] px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-bold border border-indigo-200">Chuẩn Mục Tiêu 6–7.5</span>
            </span>
            <div class="flex items-center gap-1.5">
              <button type="button" onclick="SpeakingEngine.copyText('${upg.replace(/'/g, "\\'")}')" class="ni-nav-btn text-[11px] py-1 px-2.5 flex items-center gap-1 cursor-pointer hover:bg-indigo-50" title="Sao chép bài mẫu">
                📋 Sao Chép
              </button>
              <button type="button" onclick="SpeakingEngine.speakText('${upg.replace(/'/g, "\\'")}')" class="py-1 px-2.5 rounded-xl text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition flex items-center gap-1 cursor-pointer shadow-sm" title="Nghe giọng bản ngữ đọc mẫu để luyện Shadowing">
                🔊 Nghe Giọng Mẫu
              </button>
            </div>
          </div>
          <p class="text-xs sm:text-sm text-slate-800 leading-relaxed font-normal pt-1">${upg}</p>
        </div>

        <!-- Topic Collocations -->
        ${(res.topicVocabulary && res.topicVocabulary.length) ? `
        <div class="pv-card p-3.5 space-y-2">
          <span class="font-bold text-xs uppercase tracking-wider text-slate-600 block">📚 Collocations Hay Cho Đề Thi Này</span>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            ${res.topicVocabulary.map(v => `
              <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-col justify-between">
                <div>
                  <span class="font-bold text-indigo-700 block">${v.phrase || ''}</span>
                  <span class="text-[11px] font-mono text-slate-400 block">${v.ipa || ''}</span>
                  <span class="text-slate-600 text-[11px] mt-0.5 block">${v.meaning || ''}</span>
                </div>
                <button type="button" onclick="SpeakingEngine.speakText('${(v.phrase || '').replace(/'/g, "\\'")}')" class="text-left text-[11px] text-indigo-600 hover:underline mt-1 font-semibold">
                  🔊 Nghe phát âm
                </button>
              </div>
            `).join('')}
          </div>
        </div>` : ''}
      </div>
    `;

    if (resultZone && typeof resultZone.scrollIntoView === 'function') {
      try { resultZone.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
    }
  }

  // Switch Speaking Part
  function setPart(part) {
    state.isMockMode = (part === 'mock');
    state.currentPart = part;
    const f = getForecast();
    const targetList = (part === '1') ? (f.p1 || []) : (f.p2 || []);
    if (state.currentTopicIndex < 0 || state.currentTopicIndex >= targetList.length) {
      state.currentTopicIndex = 0;
    }
    state.currentQuestionIndex = 0;

    ['1', '2', '3', 'mock'].forEach(p => {
      const btn = document.getElementById(`spPartTab_${p}`);
      if (btn) {
        if (p === part) {
          btn.className = 'py-1 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer bg-white text-indigo-700 shadow-xs border border-indigo-200';
          if (btn.style) {
            btn.style.borderColor = '';
            btn.style.backgroundColor = '';
            btn.style.boxShadow = '';
          }
        } else {
          btn.className = 'py-1 px-3 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 transition-all cursor-pointer border border-transparent';
          if (btn.style) {
            btn.style.borderColor = '';
            btn.style.backgroundColor = '';
            btn.style.boxShadow = '';
          }
        }
      }
    });

    stopRecording();
    const resultZone = document.getElementById('spResultZone');
    if (resultZone) resultZone.classList.add('hidden');
    const pl = document.getElementById('spResultPlaceholder'); if (pl) pl.classList.remove('hidden');
    const playerZone = document.getElementById('spAudioPlayerZone');
    if (playerZone) playerZone.classList.add('hidden');
    const scoreBtn = document.getElementById('spBtnScoreNow');
    if (scoreBtn) scoreBtn.classList.add('hidden');
    // liveBox remains open for user text entry

    if (part === 'mock') {
      startMockTestMode();
    } else {
      renderTopicSelector();
      renderQuestionSelector();
      renderCurrentQuestionBoard();
    }
  }

  // Mock Test Flow
  function startMockTestMode() {
    const f = getForecast();
    // Build 6 questions strictly from personalized corpus: 3 Part 1, 1 Part 2 Cue Card, 2 Part 3
    const p1Topic = f.p1[Math.floor(Math.random() * f.p1.length)] || f.p1[0];
    const p1Pool = [...(p1Topic.q || [])].sort(() => Math.random() - 0.5);
    const p1Qs = p1Pool.slice(0, 3).map(q => ({ part: '1', text: q }));

    const p2Topic = f.p2[Math.floor(Math.random() * f.p2.length)] || f.p2[0];
    let p2CueObj = p2Topic;
    if (p2Topic && Array.isArray(p2Topic.cueCards) && p2Topic.cueCards.length > 0) {
      const rndSub = p2Topic.cueCards[Math.floor(Math.random() * p2Topic.cueCards.length)];
      p2CueObj = {
        ...p2Topic,
        code: rndSub.code || '',
        label: rndSub.label || '',
        card: rndSub.t || p2Topic.t,
        cue: rndSub.cue || [],
        ex: rndSub.ex || '',
        sampleAnswer: rndSub.sampleAnswer || '',
        followUp: rndSub.followUp || null
      };
    }
    const p2Card = { part: '2', text: p2CueObj.card || p2CueObj.t, cueCard: p2CueObj };

    const p3Pool = [...(p2Topic.q || [])].sort(() => Math.random() - 0.5);
    const p3Qs = p3Pool.slice(0, 2).map(q => ({ part: '3', text: q }));

    state.mockQuestions = [...p1Qs, p2Card, ...p3Qs];
    state.mockStep = 0;
    state.mockResults = [];

    renderTopicSelector();
    renderQuestionSelector();
    renderCurrentQuestionBoard();
  }

  function selectTopicIndex(idx) {
    state.currentTopicIndex = parseInt(idx, 10) || 0;
    state.currentQuestionIndex = 0;
    renderQuestionSelector();
    renderCurrentQuestionBoard();
  }

  function selectQuestionIndex(idx) {
    state.currentQuestionIndex = parseInt(idx, 10) || 0;
    renderQuestionSelector();
    renderCurrentQuestionBoard();
  }

  function handleSearch(query) {
    state.searchQuery = query || '';
    state.currentTopicIndex = 0;
    state.currentQuestionIndex = 0;
    renderTopicSelector();
    renderQuestionSelector();
    renderCurrentQuestionBoard();
  }

  // Random Question Pick
  // Pick random question (supports same-source or cross-source mix)
  function pickRandomQuestion(crossSource = false) {
    if (crossSource) {
      const sources = ['speakout', 'forecast'];
      const chosen = sources[Math.floor(Math.random() * sources.length)];
      if (state.currentSource !== chosen) {
        state.currentSource = chosen;
        updateSourceTabUI();
      }
    }

    const f = getForecast();
    if (state.currentPart === '1' && f.p1.length) {
      state.currentTopicIndex = Math.floor(Math.random() * f.p1.length);
      const top = f.p1[state.currentTopicIndex];
      state.currentQuestionIndex = Math.floor(Math.random() * top.q.length);
    } else if (state.currentPart === '2' && f.p2.length) {
      state.currentTopicIndex = Math.floor(Math.random() * f.p2.length);
      const cue = f.p2[state.currentTopicIndex];
      if (cue && cue.cueCards && cue.cueCards.length > 1) {
        const uId = (cue.unitData && cue.unitData.id) || ('u' + (state.currentTopicIndex + 1));
        state.selectedCueCardIndex[uId] = Math.floor(Math.random() * cue.cueCards.length);
      }
      state.currentQuestionIndex = 0;
    } else if (state.currentPart === '3' && f.p2.length) {
      state.currentTopicIndex = Math.floor(Math.random() * f.p2.length);
      const cue = f.p2[state.currentTopicIndex];
      const qCount = cue.q ? cue.q.length : 1;
      state.currentQuestionIndex = Math.floor(Math.random() * qCount);
    }
    renderTopicSelector();
    renderQuestionSelector();
    renderCurrentQuestionBoard();
  }

  // History Modal
  function renderHistoryModalList() {
    const listEl = document.getElementById('spHistoryList');
    if (!listEl) return;
    try {
      const hist = JSON.parse(localStorage.getItem(STORAGE_SPEAKING_HISTORY) || '[]');
      if (!hist.length) {
        listEl.innerHTML = `<p class="text-xs text-slate-400 text-center py-6">Chưa có bài luyện nói nào được lưu. Hãy thử ghi âm và chấm điểm ngay!</p>`;
        return;
      }
      listEl.innerHTML = hist.map(h => `
        <div class="bg-slate-900 border border-slate-800 rounded-xl p-3 text-xs flex items-center justify-between gap-3 mb-2">
          <div>
            <span class="text-[10px] font-bold text-indigo-400 block">Part ${h.part} · ${new Date(h.date).toLocaleDateString('vi-VN')}</span>
            <h6 class="font-bold text-white text-sm mt-0.5 line-clamp-1">${h.title}</h6>
            <p class="text-slate-400 text-[11px] line-clamp-1 mt-0.5">"${h.transcript || ''}"</p>
          </div>
          <div class="shrink-0 text-center">
            <span class="px-2.5 py-1 rounded-lg font-extrabold text-sm ${h.overallBand >= 7.0 ? 'bg-emerald-950 text-emerald-400 border border-emerald-500/30' : 'bg-indigo-950 text-indigo-300 border border-indigo-500/30'}">
              Band ${h.overallBand}
            </span>
          </div>
        </div>
      `).join('');
    } catch (e) {}
  }

  function openHistoryModal() {
    renderHistoryModalList();
    const modal = document.getElementById('spHistoryModal');
    if (modal) modal.classList.remove('hidden');
  }

  function closeHistoryModal() {
    const modal = document.getElementById('spHistoryModal');
    if (modal) modal.classList.add('hidden');
  }

  // Groq Settings Modal
  function openGroqModal() {
    const modal = document.getElementById('spGroqSettingsModal');
    const input = document.getElementById('spGroqKeyInput');
    if (input) input.value = getGroqKey();
    if (modal) modal.classList.remove('hidden');
  }

  function closeGroqModal() {
    const modal = document.getElementById('spGroqSettingsModal');
    if (modal) modal.classList.add('hidden');
  }

  function saveGroqKeyFromInput() {
    const input = document.getElementById('spGroqKeyInput');
    const msg = document.getElementById('spGroqSaveMsg');
    if (!input) return;
    const key = input.value.trim();
    setGroqKey(key);
    updateGroqIndicator();
    if (msg) {
      msg.textContent = key ? '✅ Đã lưu API Key thành công!' : '🗑️ Đã xóa API Key (Chuyển sang chế độ Local Engine).';
      setTimeout(() => { if (msg) msg.textContent = ''; closeGroqModal(); }, 1200);
    }
  }

  function updateGroqIndicator() {
    const badge = document.getElementById('spGroqStatusBadge');
    if (!badge) return;
    const key = getGroqKey();
    if (key) {
      badge.innerHTML = `<i data-lucide="zap" class="w-3.5 h-3.5 text-amber-400"></i> <span class="text-amber-300 font-bold">Groq AI Active</span>`;
      badge.className = 'px-3 py-1 rounded-full text-xs font-semibold bg-amber-950/60 border border-amber-500/40 flex items-center gap-1.5 cursor-pointer shadow-sm';
    } else {
      badge.innerHTML = `<i data-lucide="key" class="w-3.5 h-3.5 text-slate-400"></i> <span class="text-slate-300">Cấu hình Groq Key</span>`;
      badge.className = 'px-3 py-1 rounded-full text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 flex items-center gap-1.5 cursor-pointer transition';
    }
    if (window.lucide) window.lucide.createIcons();
  }

  function copyToClipboard(text) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text);
      if (typeof window.showToast === 'function') window.showToast('📋 Đã sao chép câu mẫu Band 8.0+!', 'success');
      else alert('Đã sao chép câu mẫu!');
    }
  }


  function renderToolkitDrawer() {
    const drawer = document.getElementById('spToolkitDrawer');
    if (!drawer) return;
    const tk = window.SPEAKING_TOOLKIT || (window.SPEAKOUT_SPEAKING_DATA && window.SPEAKOUT_SPEAKING_DATA.toolkit);
    if (!tk || !Array.isArray(tk.sections)) {
      drawer.classList.add('hidden');
      return;
    }
    drawer.classList.remove('hidden');

    const esc = (s) => String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

    const sectionsHtml = tk.sections.map((sec) => {
      const itemsHtml = (sec.items || []).map(it => {
        const cleanSay = String(it.text || '').replace(/^["“]|["”]$/g, '').replace(/\.\.\./g, '').trim();
        return `
          <div class="p-2 rounded-lg bg-slate-50 border border-slate-200/80 flex items-start justify-between gap-2">
            <div class="min-w-0 flex-1">
              <div class="text-xs font-bold text-slate-800 break-words">${esc(it.text)}</div>
              ${it.example ? `<div class="text-[11px] text-slate-600 mt-0.5 break-words">${esc(it.example)}</div>` : ''}
            </div>
            <button type="button" data-speak="${esc(cleanSay)}" onclick="SpeakingEngine.speakText(this.getAttribute('data-speak'))" class="shrink-0 w-7 h-7 rounded-lg bg-white border border-slate-200 text-indigo-600 hover:bg-indigo-50 flex items-center justify-center text-xs cursor-pointer" title="Nghe mẫu câu">🔊</button>
          </div>
        `;
      }).join('');
      return `
        <div class="space-y-1.5">
          <div class="text-xs font-extrabold text-indigo-800">${esc(sec.title)}</div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">${itemsHtml}</div>
        </div>
      `;
    }).join('');

    const cols = Array.isArray(tk.collocations20) ? tk.collocations20 : [];
    const colsHtml = cols.map((c, idx) => `
      <div class="p-2 rounded-lg bg-emerald-50/70 border border-emerald-200/80 flex items-start justify-between gap-2">
        <div class="min-w-0 flex-1">
          <div class="text-xs font-extrabold text-emerald-900 break-words">${idx + 1}. ${esc(c.phrase)} <span class="font-semibold text-[11px] text-emerald-700">(${esc(c.tag)})</span></div>
          <div class="text-[11px] text-slate-700 mt-0.5 break-words">${esc(c.meaning)}</div>
          ${c.example ? `<div class="text-[11px] italic text-slate-600 mt-0.5 break-words">${esc(c.example)}</div>` : ''}
        </div>
        <button type="button" data-speak="${esc(c.phrase)}" onclick="SpeakingEngine.speakText(this.getAttribute('data-speak'))" class="shrink-0 w-7 h-7 rounded-lg bg-white border border-emerald-200 text-emerald-700 hover:bg-emerald-100 flex items-center justify-center text-xs cursor-pointer" title="Nghe phát âm cụm từ">🔊</button>
      </div>
    `).join('');

    drawer.innerHTML = `
      <summary class="flex items-center justify-between cursor-pointer select-none list-none gap-2 min-w-0">
        <div class="flex items-center gap-2 min-w-0 flex-1">
          <span class="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center text-sm shrink-0">💬</span>
          <div class="min-w-0 flex-1">
            <div class="text-xs sm:text-sm font-extrabold text-[#221c2b] break-words">Khung Câu Dẫn Mở Miệng &amp; ${cols.length} Cụm Tự Nhiên (Band 7.5)</div>
            <div class="text-[11px] text-[#5f5870] break-words">Bấm mở câu chào, câu dẫn Part 1–3, từ nối &amp; collocation (🔊 nghe phát âm)</div>
          </div>
        </div>
        <span class="text-xs font-bold text-indigo-700 shrink-0 px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200">Mở / Đóng</span>
      </summary>
      <div class="mt-3 pt-3 border-t border-slate-200/80 space-y-4 max-h-[420px] overflow-y-auto overflow-x-hidden pr-1">
        ${sectionsHtml}
        ${colsHtml ? `
          <div class="space-y-1.5 pt-2 border-t border-slate-200">
            <div class="text-xs font-extrabold text-emerald-800">10. ${cols.length} Natural Collocations &amp; Idioms (Gắn theo Unit 1–8 &amp; Study4)</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">${colsHtml}</div>
          </div>
        ` : ''}
      </div>
    `;
  }

  // Auto-rehydration logic
  function rehydrate(force) {
    try {
      const select = document.getElementById('spTopicSelect');
      const needRehydrate = force || !select || select.options.length === 0;
      if (needRehydrate) {
        renderTopicSelector();
        renderQuestionSelector();
        renderCurrentQuestionBoard();
        renderToolkitDrawer();
        updateGroqIndicator();
      }
    } catch (e) {
      console.warn('[SpeakingEngine] rehydrate error:', e);
    }
  }

  // Initialize
  function init() {
    updateGroqIndicator();
    renderToolkitDrawer();
    setPart('1');
  }


  // =========================================================================
  // NIGHT IELTS: GỢI Ý Ý TƯỞNG & TỪ VỰNG THEO BAND (ACCORDION & BYOK AI)
  // =========================================================================

  function getIdeaCacheKey() {
    const cur = getCurrentItem();
    const qSig = (cur && (cur.questionText || (cur.cueCard && (cur.cueCard.code || cur.cueCard.card)))) || '';
    const uId = (cur && cur.topic && cur.topic.unitData && cur.topic.unitData.id) || 'default';
    const cueIdx = (state.selectedCueCardIndex && state.selectedCueCardIndex[uId]) || 0;
    return `${state.currentSource}_${state.currentPart}_${state.currentTopicIndex}_${cueIdx}_${state.currentQuestionIndex}_${state.isMockMode ? 'm' + state.mockStep : ''}_${state.ideaBand}_${qSig.slice(0, 48)}`;
  }

  function showSampleAnswer() {
    state.isIdeaOpen = true;
    loadIdeaForCurrentQuestion();
    const box = document.getElementById('spIdeaBoxZone');
    if (box && typeof box.scrollIntoView === 'function') {
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function toggleIdeaAccordion() {
    state.isIdeaOpen = !state.isIdeaOpen;
    renderIdeaBox();
    if (state.isIdeaOpen) {
      loadIdeaForCurrentQuestion();
    }
  }

  function setIdeaBand(band) {
    if (state.ideaBand === band) return;
    state.ideaBand = band;
    renderIdeaBox();
    if (state.isIdeaOpen) {
      loadIdeaForCurrentQuestion();
    }
  }

  function refreshIdea(force) {
    if (force) {
      const key = getIdeaCacheKey();
      delete state.ideaCache[key];
    }
    loadIdeaForCurrentQuestion();
  }

  function lookupPersonalizedAnswer(qText) {
    if (!qText) return null;
    const norm = qText.trim();
    const sources = [window.SPEAKOUT_SPEAKING_DATA, window.SP_FORECAST];
    for (const src of sources) {
      if (src && src.answersByQuestion) {
        if (src.answersByQuestion[norm]) return src.answersByQuestion[norm];
        const lower = norm.toLowerCase();
        for (const k of Object.keys(src.answersByQuestion)) {
          if (k.toLowerCase() === lower) return src.answersByQuestion[k];
        }
      }
    }
    return null;
  }

  function getKnowledgeBankData(cur) {
    const qText = ((cur && (cur.questionText || (cur.cueCard && (cur.cueCard.card || cur.cueCard.t)))) || '').trim();
    const t = ((cur && cur.topicTitle) || '').trim();
    const unitData = cur && cur.topic && cur.topic.unitData ? cur.topic.unitData : null;
    const unitCols = unitData ? [...(unitData.vocabulary || []), ...(unitData.idioms || [])] : [];

    // Priority 1: Exact question or Cue Card lookup in SP_KNOWLEDGE_BANK
    if (window.SP_KNOWLEDGE_BANK) {
      if (qText && window.SP_KNOWLEDGE_BANK[qText]) {
        const hit = window.SP_KNOWLEDGE_BANK[qText];
        return { ...hit, collocations: (hit.collocations && hit.collocations.length) ? hit.collocations : unitCols };
      }
      if (qText) {
        const qLower = qText.toLowerCase();
        for (const k of Object.keys(window.SP_KNOWLEDGE_BANK)) {
          if (k.toLowerCase() === qLower) {
            const hit = window.SP_KNOWLEDGE_BANK[k];
            return { ...hit, collocations: (hit.collocations && hit.collocations.length) ? hit.collocations : unitCols };
          }
        }
      }
    }

    // Priority 2: Direct answersByQuestion lookup or Part 2 CueCard embedded sampleAnswer
    if (cur && cur.cueCard && cur.cueCard.sampleAnswer) {
      return {
        ideas: cur.cueCard.cue && cur.cueCard.cue.length ? cur.cueCard.cue : ['Triển khai theo đúng mạch câu chuyện cá nhân Band 7.5.'],
        collocations: unitCols,
        sampleAnswer: cur.cueCard.sampleAnswer,
        sample65: cur.cueCard.sampleAnswer,
        sample80: cur.cueCard.sampleAnswer,
        followUp: cur.cueCard.followUp || null
      };
    }

    const ansHit = lookupPersonalizedAnswer(qText);
    if (ansHit && ansHit.answer) {
      return {
        ideas: [ansHit.sub ? `Chủ đề ${ansHit.sub}: trả lời tự nhiên, đúng hồ sơ cá nhân.` : 'Trả lời trực tiếp và mở rộng bằng chi tiết cụ thể.'],
        collocations: unitCols,
        sampleAnswer: ansHit.answer,
        sample65: ansHit.answer,
        sample80: ansHit.answer
      };
    }

    // Priority 3: Topic header match in SP_KNOWLEDGE_BANK or unitData
    if (window.SP_KNOWLEDGE_BANK && t) {
      if (window.SP_KNOWLEDGE_BANK[t]) return window.SP_KNOWLEDGE_BANK[t];
      const lower = t.toLowerCase();
      for (const k of Object.keys(window.SP_KNOWLEDGE_BANK)) {
        if (k.toLowerCase() === lower || lower.includes(k.toLowerCase()) || k.toLowerCase().includes(lower)) {
          return window.SP_KNOWLEDGE_BANK[k];
        }
      }
    }

    if (unitData) {
      return {
        ideas: unitData.ideas || [],
        collocations: unitCols,
        sampleAnswer: unitData.sample80 || unitData.sample65 || '',
        sample65: unitData.sample65 || '',
        sample80: unitData.sample80 || ''
      };
    }
    return null;
  }

  async function loadIdeaForCurrentQuestion() {
    const key = getIdeaCacheKey();
    if (state.ideaCache[key]) {
      renderIdeaBox();
      return;
    }

    const cur = getCurrentItem();
    const kbItem = getKnowledgeBankData(cur);

    if (kbItem) {
      const sample = kbItem.sampleAnswer || kbItem.sample80 || kbItem.sample65 || '';
      state.ideaCache[key] = {
        ideas: kbItem.ideas || [],
        vocabulary: kbItem.collocations || [],
        sampleAnswer: sample,
        followUp: kbItem.followUp || (cur && cur.cueCard && cur.cueCard.followUp) || null,
        source: 'knowledge_bank'
      };
      state.isIdeaLoading = false;
      renderIdeaBox();
      return;
    }

    state.isIdeaLoading = true;
    renderIdeaBox();

    let data = generateFallbackIdea(cur, state.ideaBand, state.currentPart);
    state.ideaCache[key] = data;
    state.isIdeaLoading = false;
    renderIdeaBox();
  }

  async function generateAiIdeaWithGroq() {
    const cur = getCurrentItem();
    const groqKey = getGroqKey();
    if (!groqKey) {
      openGroqModal();
      return;
    }

    state.isIdeaLoading = true;
    renderIdeaBox();

    try {
      const data = await fetchIdeaFromGroq(groqKey, cur, state.ideaBand, state.currentPart);
      if (data) {
        data.source = 'groq_ai';
        const key = getIdeaCacheKey();
        state.ideaCache[key] = data;
        if (typeof window.showToast === 'function') {
          window.showToast('✓ Groq Llama-3 đã tạo dàn ý & từ vựng mới!', 'success');
        }
      }
    } catch (err) {
      console.warn('Groq idea generation failed:', err);
      if (typeof window.showToast === 'function') {
        window.showToast('Không thể kết nối Groq. Đang dùng dữ liệu tủ.', 'info');
      }
    } finally {
      state.isIdeaLoading = false;
      renderIdeaBox();
    }
  }

  async function fetchIdeaFromGroq(apiKey, item, band, part) {
    const qText = item.questionText || (item.cueCard ? item.cueCard.t : 'IELTS Speaking Question');
    const topic = item.topicTitle || 'General Speaking';
    const partLabel = part === '2' ? 'Part 2 (Cue Card 2-minute speech)' : `Part ${part}`;

    const prompt = `You are a supportive IELTS Speaking examiner helping a candidate hit Band ${band} (target 6.0–7.5).
Generate an EASY-TO-READ, natural spoken guide that stays 100% focused on THIS exact question — NO distant academic metaphors or forced rare idioms.

Topic: "${topic}"
Question/Prompt (${partLabel}): "${qText}"

Respond ONLY with a valid JSON object matching this schema:
{
  "ideas": [
    "1. Mở câu trực tiếp (tiếng Việt ngắn gọn + gợi ý câu mở dễ nói)",
    "2. Lý do chính dễ nhớ (tiếng Việt đơn giản)",
    "3. Ví dụ đời thường gắn sát câu hỏi (tiếng Việt ngắn gọn)"
  ],
  "vocabulary": [
    {"phrase": "cụm từ đơn giản dễ dùng 1", "ipa": "/.../", "meaning": "nghĩa tiếng Việt ngắn gọn"},
    {"phrase": "cụm từ đơn giản dễ dùng 2", "ipa": "/.../", "meaning": "nghĩa tiếng Việt ngắn gọn"},
    {"phrase": "cụm từ đơn giản dễ dùng 3", "ipa": "/.../", "meaning": "nghĩa tiếng Việt ngắn gọn"}
  ],
  "sampleAnswer": "A clear, easy-to-read everyday spoken answer at Band ${band} (approx 45-70 words for Part 1/3, or 110-145 words for Part 2). Simple everyday words, natural connectors, directly answering the prompt."
}`;

    const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages: [
          { role: 'system', content: 'You are an official IELTS examiner. Output valid JSON only, no markdown markdown formatting or text wrappers.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.7,
        max_tokens: 850,
        response_format: { type: 'json_object' }
      })
    });

    if (!resp.ok) throw new Error(`Groq HTTP ${resp.status}`);
    const resData = await resp.json();
    const content = resData.choices[0].message.content;
    return JSON.parse(content);
  }

  function generateFallbackIdea(item, band, part) {
    const qText = (item.questionText || (item.cueCard ? item.cueCard.t : '')).toLowerCase();
    const topic = (item.topicTitle || '').toLowerCase();
    const combined = topic + ' ' + qText;

    // Detect domain
    let domain = 'general';
    if (/work|job|career|company|boss|office|profession|salary/.test(combined)) domain = 'work';
    else if (/study|school|university|major|student|learn|exam|teacher/.test(combined)) domain = 'study';
    else if (/live|area|city|town|hometown|house|flat|apartment|neighborhood|place/.test(combined)) domain = 'living';
    else if (/music|song|instrument|singer|concert/.test(combined)) domain = 'music';
    else if (/film|movie|cinema|actor|watch/.test(combined)) domain = 'film';
    else if (/book|read|novel|author|library/.test(combined)) domain = 'book';
    else if (/sport|fitness|gym|exercise|game|match|healthy/.test(combined)) domain = 'sport';
    else if (/food|cook|restaurant|eat|meal|dish|diet/.test(combined)) domain = 'food';
    else if (/travel|trip|holiday|vacation|tour|journey|destination/.test(combined)) domain = 'travel';
    else if (/friend|family|people|person|relationship|colleague/.test(combined)) domain = 'people';
    else if (/tech|phone|computer|internet|social|app|ai|website/.test(combined)) domain = 'tech';
    else if (/weather|rain|sun|season|climate|temperature/.test(combined)) domain = 'weather';

    const bank = {
      work: {
        '5.0': {
          ideas: ['Nêu công việc hiện tại của bạn là gì', 'Lý do bạn chọn công việc này (tiền bạc hoặc sự thích thú)', 'Dự định công việc trong tương lai'],
          vocab: [
            { phrase: 'heavy workload', ipa: '/ˈhevi ˈwɜːkləʊd/', meaning: 'khối lượng công việc lớn' },
            { phrase: 'friendly colleagues', ipa: '/ˈfrendli ˈkɒliːɡz/', meaning: 'đồng nghiệp thân thiện' },
            { phrase: 'earn a living', ipa: '/ɜːn ə ˈlɪvɪŋ/', meaning: 'kiếm sống' },
            { phrase: 'career prospects', ipa: '/kəˈrɪər ˈprɒspekts/', meaning: 'triển vọng nghề nghiệp' }
          ],
          sample: "Currently, I'm working as a full-time specialist. To be honest, I really enjoy it because my colleagues are very friendly and supportive. Even though I have a heavy workload sometimes, it allows me to earn a good living and develop myself."
        },
        '6.0': {
          ideas: ['Nêu vai trò và trách nhiệm cụ thể trong môi trường làm việc', 'Phân tích điểm thỏa mãn nhất và thách thức lớn nhất', 'Nhận định về cân bằng giữa công việc và đời sống (work-life balance)'],
          vocab: [
            { phrase: 'demanding schedule', ipa: '/dɪˈmɑːndɪŋ ˈskedʒuːl/', meaning: 'lịch trình áp lực, bận rộn' },
            { phrase: 'climb the career ladder', ipa: '/klaɪm ðə kəˈrɪə ˈlædə/', meaning: 'thăng tiến sự nghiệp' },
            { phrase: 'work-life balance', ipa: '/wɜːk laɪf ˈbæləns/', meaning: 'sự cân bằng công việc - cuộc sống' },
            { phrase: 'hands-on experience', ipa: '/ˌhændz ˈɒn ɪkˈspɪəriəns/', meaning: 'kinh nghiệm thực tế' }
          ],
          sample: "Well, I'm currently holding a position where I handle various projects. What I find most rewarding is gaining hands-on experience on a daily basis. While having a demanding schedule makes it tough to maintain a healthy work-life balance, it really helps me climb the career ladder."
        },
        '6.5': {
          ideas: ['Khẳng định mức độ đam mê và động lực thúc đẩy trong nghề', 'Mô tả môi trường làm việc thúc đẩy năng suất và tư duy sáng tạo', 'Tầm nhìn phát triển năng lực chuyên môn 2-3 năm tới'],
          vocab: [
            { phrase: 'lucrative income', ipa: '/ˈluːkrətɪv ˈɪnkʌm/', meaning: 'thu nhập hậu hĩnh' },
            { phrase: 'fast-paced environment', ipa: '/ˌfɑːst ˈpeɪst ɪnˈvaɪrənmənt/', meaning: 'môi trường nhịp độ nhanh' },
            { phrase: "broaden one's horizon", ipa: '/ˈbrɔːdn wʌnz həˈraɪzn/', meaning: 'mở rộng tầm hiểu biết' },
            { phrase: 'hit the ground running', ipa: '/hɪt ðə ɡraʊnd ˈrʌnɪŋ/', meaning: 'bắt nhịp và làm việc hiệu quả ngay' }
          ],
          sample: "To be completely candid, working in such a fast-paced environment has been a transformative experience for me. It not only yields a lucrative income but also continuously broadens my horizon. Whenever new challenges arise, I always try to hit the ground running."
        },
        '7.0+': {
          ideas: ['Luận điểm triết lý nghề nghiệp: giá trị tạo ra so với áp lực công việc', 'Phân tích sâu về văn hóa doanh nghiệp và cơ hội bứt phá tiềm năng', 'Đánh giá tác động của tự động hóa và công nghệ đối với chuyên môn'],
          vocab: [
            { phrase: 'integral part of my daily grind', ipa: '/ˈɪntɪɡrəl pɑːt əv maɪ ˈdeɪli ɡraɪnd/', meaning: 'phần thiết yếu trong guồng quay hằng ngày' },
            { phrase: 'steep learning curve', ipa: '/stiːp ˈlɜːnɪŋ kɜːv/', meaning: 'quá trình học hỏi đầy thách thức nhưng bổ ích' },
            { phrase: 'foster creative thinking', ipa: '/ˈfɒstə kriˈeɪtɪv ˈθɪŋkɪŋ/', meaning: 'nuôi dưỡng tư duy sáng tạo' },
            { phrase: 'strike a delicate balance', ipa: '/straɪk ə ˈdelɪkət ˈbæləns/', meaning: 'đạt được sự cân bằng tinh tế' }
          ],
          sample: "Truth be told, my profession has become an integral part of my daily grind. Despite the steep learning curve initially, it consistently fosters creative thinking and resilience. I always strive to strike a delicate balance between professional excellence and mental well-being."
        }
      },
      living: {
        '5.0': {
          ideas: ['Nêu rõ khu vực hoặc thành phố bạn đang sống', 'Điều bạn thích nhất (tiện nghi, con người, thức ăn)', 'Điều bạn muốn cải thiện ở nơi này'],
          vocab: [
            { phrase: 'peaceful neighborhood', ipa: '/ˈpiːsfʊl ˈneɪbəhʊd/', meaning: 'khu phố yên bình' },
            { phrase: 'convenient amenities', ipa: '/kənˈviːniənt əˈmiːnətiz/', meaning: 'tiện ích thuận tiện' },
            { phrase: 'friendly residents', ipa: '/ˈfrendli ˈrezɪdənts/', meaning: 'cư dân thân thiện' },
            { phrase: 'public transport', ipa: '/ˈpʌblɪk ˈtrænspɔːt/', meaning: 'phương tiện công cộng' }
          ],
          sample: "I currently reside in a peaceful neighborhood on the outskirts of the city. What I appreciate most is the friendly residents and convenient amenities nearby. It only takes me a few minutes to access public transport."
        },
        '6.0': {
          ideas: ['Mô tả không khí và nhịp sống đặc trưng của khu dân cư', 'So sánh giữa sự nhộn nhịp ban ngày và yên bình ban đêm', 'Tiềm năng phát triển cơ sở hạ tầng trong những năm gần đây'],
          vocab: [
            { phrase: 'bustling streets', ipa: '/ˈbʌslɪŋ striːts/', meaning: 'đường phố nhộn nhịp' },
            { phrase: 'within walking distance', ipa: '/wɪˈðɪn ˈwɔːkɪŋ ˈdɪstəns/', meaning: 'trong khoảng cách đi bộ' },
            { phrase: 'vibrant atmosphere', ipa: '/ˈvaɪbrənt ˈætməsfɪə/', meaning: 'bầu không khí sôi động' },
            { phrase: 'traffic congestion', ipa: '/ˈtræfɪk kənˈdʒestʃən/', meaning: 'ùn tắc giao thông' }
          ],
          sample: "Well, I live in an area known for its vibrant atmosphere and bustling streets. Almost all essential services are within walking distance, which is tremendously convenient. However, traffic congestion during peak hours can be quite a nuisance."
        },
        '6.5': {
          ideas: ['Nhận định về bản sắc văn hóa và sự gắn kết cộng đồng', 'Đánh giá môi trường sống, cây xanh và chất lượng không khí', 'Lý do bạn muốn tiếp tục định cư lâu dài hoặc chuyển đi'],
          vocab: [
            { phrase: 'hustle and bustle', ipa: '/ˈhʌsl ænd ˈbʌsl/', meaning: 'sự hối hả và nhộn nhịp của đô thị' },
            { phrase: 'sense of community', ipa: '/sens əv kəˈmjuːnəti/', meaning: 'tinh thần gắn kết cộng đồng' },
            { phrase: 'leafy green spaces', ipa: '/ˈliːfi ɡriːn ˈspeɪsɪz/', meaning: 'những khoảng không gian xanh rợp bóng cây' },
            { phrase: "stone's throw away", ipa: '/stəʊnz θrəʊ əˈweɪ/', meaning: 'rất gần, cách vài bước chân' }
          ],
          sample: "Speaking of my current vicinity, what truly stands out is the strong sense of community despite the hustle and bustle of city life. Having leafy green spaces just a stone's throw away offers a much-needed breath of fresh air after a long workday."
        },
        '7.0+': {
          ideas: ['Phân tích chiều sâu về sự dung hòa giữa tiện nghi hiện đại và di sản địa phương', 'Tác động của đô thị hóa nhanh chóng lên lối sống cư dân', 'Cảm nhận cá nhân mang tính hoài niệm hoặc triết lý về nơi chốn (sense of place)'],
          vocab: [
            { phrase: 'haven of tranquility', ipa: '/ˈheɪvn əv træŋˈkwɪləti/', meaning: 'chốn bình yên, nơi trú ẩn thanh bình' },
            { phrase: 'unbridled urbanization', ipa: '/ʌnˈbraɪdld ˌɜːbənaɪˈzeɪʃn/', meaning: 'quá trình đô thị hóa ồ ạt' },
            { phrase: 'harmonious blend', ipa: '/hɑːˈməʊniəs blend/', meaning: 'sự pha trộn hài hòa' },
            { phrase: 'second nature', ipa: '/ˈsekənd ˈneɪtʃə/', meaning: 'thói quen tự nhiên như bản năng' }
          ],
          sample: "My neighborhood is, in many respects, a harmonious blend of traditional charm and urban vibrancy. While unbridled urbanization has inevitably altered its quiet corners, it remains a haven of tranquility for me whenever I need to recharge my batteries."
        }
      },
      general: {
        '5.0': {
          ideas: ['Nêu câu trả lời trực tiếp cho câu hỏi', 'Cung cấp lý do cụ thể và dễ hiểu', 'Đưa ra ví dụ đơn giản từ thói quen cá nhân'],
          vocab: [
            { phrase: 'play a vital role', ipa: '/pleɪ ə ˈvaɪtl rəʊl/', meaning: 'đóng vai trò quan trọng' },
            { phrase: 'broaden my knowledge', ipa: '/ˈbrɔːdn maɪ ˈnɒlɪdʒ/', meaning: 'mở rộng kiến thức' },
            { phrase: 'have a great time', ipa: '/hæv ə ɡreɪt taɪm/', meaning: 'có khoảng thời gian tuyệt vời' },
            { phrase: 'daily routine', ipa: '/ˈdeɪli ruːˈtiːn/', meaning: 'thói quen hằng ngày' }
          ],
          sample: "To be honest, this plays a very vital role in my life. It really helps me broaden my knowledge and relax after stressful study hours. That's why I include it in my daily routine whenever I have free time."
        },
        '6.0': {
          ideas: ['Mở đầu tự nhiên bằng từ nối bản xứ', 'Phân tích hai mặt hoặc sở thích theo hoàn cảnh', 'Kết luận nêu cảm nhận thực tế'],
          vocab: [
            { phrase: 'recharge my batteries', ipa: '/riːˈtʃɑːdʒ maɪ ˈbætəriz/', meaning: 'nạp lại năng lượng' },
            { phrase: 'from time to time', ipa: '/frəm taɪm tə taɪm/', meaning: 'thỉnh thoảng, đôi khi' },
            { phrase: 'have a soft spot for', ipa: '/hæv ə sɒft spɒt fə/', meaning: 'rất có thiện cảm, có sở thích đặc biệt với' },
            { phrase: 'let my hair down', ipa: '/let maɪ heə daʊn/', meaning: 'thư giãn thoải mái' }
          ],
          sample: "Well, generally speaking, I have a real soft spot for this. Whenever I feel overwhelmed with deadlines, it serves as the ideal way to let my hair down and recharge my batteries. I indulge in it from time to time on weekends."
        },
        '6.5': {
          ideas: ['Khẳng định quan điểm cá nhân với ngôn từ phong phú', 'So sánh trải nghiệm trong quá khứ với hiện tại', 'Lập luận logic liên hệ đến lối sống hiện đại'],
          vocab: [
            { phrase: 'integral component', ipa: '/ˈɪntɪɡrəl kəmˈpəʊnənt/', meaning: 'thành phần không thể thiếu' },
            { phrase: 'lean towards', ipa: '/liːn təˈwɔːdz/', meaning: 'có xu hướng nghiêng về' },
            { phrase: 'blow off steam', ipa: '/bləʊ ɒf stiːm/', meaning: 'xả bớt áp lực, giải tỏa căng thẳng' },
            { phrase: 'without a shadow of a doubt', ipa: '/wɪˈðaʊt ə ˈʃædəʊ əv daʊt/', meaning: 'chắc chắn không mảy may nghi ngờ' }
          ],
          sample: "Without a shadow of a doubt, I tend to lean towards this whenever the opportunity presents itself. It has evolved into an integral component of my lifestyle, enabling me to blow off steam and maintain a resilient state of mind."
        },
        '7.0+': {
          ideas: ['Tư duy đa chiều: đặt vấn đề vào bối cảnh tâm lý hoặc xã hội', 'Sử dụng cấu trúc tương phản tinh tế và ẩn dụ tự nhiên', 'Khép lại bằng nhận định mang tính chiều sâu'],
          vocab: [
            { phrase: 'inextricably linked', ipa: '/ˌɪnɪkˈstrɪkəbli lɪŋkt/', meaning: 'gắn kết chặt chẽ không thể tách rời' },
            { phrase: 'foster a sense of well-being', ipa: '/ˈfɒstə ə sens əv ˌwel ˈbiːɪŋ/', meaning: 'thúc đẩy cảm giác viên mãn, khỏe khoắn' },
            { phrase: 'transcend boundaries', ipa: '/trænˈsend ˈbaʊndriz/', meaning: 'vượt qua ranh giới' },
            { phrase: 'food for thought', ipa: '/fuːd fə θɔːt/', meaning: 'điều đáng để suy ngẫm sâu sắc' }
          ],
          sample: "What strikes me most about this is how inextricably linked it is to our personal sense of well-being. Far from being merely a trivial pastime, it provides genuine food for thought and allows us to transcend the mundane pressures of contemporary life."
        }
      }
    };

    const targetBank = bank[domain] || bank['general'];
    const bandData = targetBank[band] || targetBank['6.5'] || targetBank['6.0'];

    return {
      ideas: bandData.ideas,
      vocabulary: bandData.vocab,
      sampleAnswer: bandData.sample
    };
  }

  function buildSimpleSpeakingGuide(sampleAnswer, part, existingIdeas) {
    const sents = String(sampleAnswer || '')
      .split(/(?<=[.!?])\s+/)
      .map(s => s.trim())
      .filter(Boolean);

    const cut = (s, max = 145) => (s && s.length > max ? s.slice(0, max).trim() + '...' : s);
    const guide = [];
    if (sents.length >= 1) {
      guide.push(`<strong>1. Trả lời thẳng ngay câu đầu:</strong> <span class="italic text-slate-600">"${cut(sents[0])}"</span>`);
    }
    if (sents.length >= 2) {
      guide.push(`<strong>2. Nói thêm 1 lý do / chi tiết dễ nhớ:</strong> <span class="italic text-slate-600">"${cut(sents[1])}"</span>`);
    }
    if (sents.length >= 3) {
      guide.push(`<strong>3. Chốt ý hoặc nêu ví dụ đời thường:</strong> <span class="italic text-slate-600">"${cut(sents[sents.length - 1])}"</span>`);
    }
    if (!guide.length && Array.isArray(existingIdeas) && existingIdeas.length) {
      return existingIdeas;
    }
    if (!guide.length) {
      guide.push(
        part === '2'
          ? 'Kể theo 3 mốc đơn giản: Đó là gì/ai → Chuyện gì xảy ra → Cảm nhận thật của bạn.'
          : part === '3'
            ? 'Nói theo 3 bước: Ý kiến của bạn → Tại sao lại vậy → 1 ví dụ quen thuộc ở Việt Nam.'
            : 'Nói theo 2–3 câu ngắn: Trả lời Yes/No hoặc chọn 1 ý → Lý do ngắn (because...) → Ví dụ bản thân.'
      );
    }
    return guide;
  }

  function getEasyConnectors(part) {
    if (part === '2') {
      return [
        { phrase: "I'd like to talk about...", vi: 'Mở bài tự nhiên' },
        { phrase: 'Actually, it happened when...', vi: 'Kể bối cảnh' },
        { phrase: 'What I liked most was...', vi: 'Nhấn điều đáng nhớ' },
        { phrase: 'All in all, it taught me...', vi: 'Chốt bài nhẹ nhàng' }
      ];
    }
    if (part === '3') {
      return [
        { phrase: 'Honestly, I think...', vi: 'Nêu quan điểm' },
        { phrase: 'One big reason is that...', vi: 'Giải thích vì sao' },
        { phrase: 'For example, in Vietnam...', vi: 'Lấy ví dụ thực tế' },
        { phrase: 'It really depends on...', vi: 'Trả lời linh hoạt 2 chiều' }
      ];
    }
    return [
      { phrase: 'To be honest,...', vi: 'Mở câu rất tự nhiên' },
      { phrase: 'For me, I usually...', vi: 'Nói thói quen bản thân' },
      { phrase: 'Mainly because...', vi: 'Thêm lý do ngắn' },
      { phrase: 'For example,...', vi: 'Chốt ví dụ đời thường' }
    ];
  }

  function renderIdeaBox() {
    const boxEl = document.getElementById('spIdeaBoxZone');
    if (!boxEl) return;

    const hasGroq = !!getGroqKey();
    const key = getIdeaCacheKey();
    const ideaData = state.ideaCache[key];

    if (!state.isIdeaOpen) {
      boxEl.innerHTML = `
        <div class="flex items-center justify-between cursor-pointer py-1" onclick="SpeakingEngine.toggleIdeaAccordion()">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center font-bold text-sm">💡</div>
            <div>
              <div class="flex items-center gap-2">
                <span class="font-bold text-sm text-[#0f172a]">Gợi Ý Cách Nói Đơn Giản & Bài Mẫu</span>
                <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">Band ${state.ideaBand}</span>
              </div>
              <p class="text-xs text-[#64748b]">Khung nói 3 bước dễ mở miệng để đủ band · không ép học thuộc collocation</p>
            </div>
          </div>
          <button type="button" class="ni-nav-btn text-xs font-semibold py-1.5 px-3 flex items-center gap-1.5">
            <span>Khám Phá</span>
            <span class="text-xs">▼</span>
          </button>
        </div>
      `;
      return;
    }

    const cur = getCurrentItem();
    const partNow = (cur && cur.part) || state.currentPart || '1';
    const simpleSteps = ideaData ? buildSimpleSpeakingGuide(ideaData.sampleAnswer, partNow, ideaData.ideas) : [];
    const easyConnectors = getEasyConnectors(partNow);

    // Expanded State
    boxEl.innerHTML = `
      <div class="space-y-3">
        <!-- Header Row -->
        <div class="flex items-center justify-between cursor-pointer" onclick="SpeakingEngine.toggleIdeaAccordion()">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center font-bold text-sm">💡</div>
            <div>
              <div class="flex items-center gap-2">
                <span class="font-bold text-sm text-[#0f172a]">Gợi Ý Cách Nói Đơn Giản & Bài Mẫu</span>
                <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">Band ${state.ideaBand}</span>
              </div>
              <p class="text-xs text-[#64748b]">Nói tự nhiên theo 3 bước ngắn gọn — chỉ cần trả lời rõ ý, không ép collocation khó</p>
            </div>
          </div>
          <button type="button" class="ni-nav-btn text-xs font-semibold py-1 px-3 flex items-center gap-1.5">
            <span>Thu Gọn</span>
            <span class="text-xs">▲</span>
          </button>
        </div>

        <!-- Band Selector Controls -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-xs font-bold text-[#475569] mr-1">Mục tiêu Band:</span>
            ${['6.0', '6.5', '7.0', '7.5'].map(b => `
              <button type="button" onclick="SpeakingEngine.setIdeaBand('${b}')"
                class="px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${state.ideaBand === b ? 'bg-amber-500 text-white shadow-sm' : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'}">
                ${b}
              </button>
            `).join('')}
          </div>
          <div class="flex items-center gap-2 text-xs">
            <button type="button" onclick="SpeakingEngine.generateAiIdeaWithGroq()" class="text-indigo-600 hover:text-indigo-800 font-bold flex items-center gap-1" title="Nhờ Groq Llama-3 tạo dàn ý đơn giản mới">
              <span>✨ AI Gợi Ý Dễ Nói</span>
            </button>
            <span class="text-slate-300">|</span>
            <button type="button" onclick="SpeakingEngine.refreshIdea(true)" class="text-amber-700 hover:text-amber-800 font-semibold flex items-center gap-1" title="Khôi phục dữ liệu tủ chuẩn">
              <span>🔄 Dữ Liệu Tủ</span>
            </button>
            <span class="text-slate-300">|</span>
            <span class="text-[11px] font-medium text-slate-500">${ideaData && ideaData.source === 'groq_ai' ? '⚡ Llama-3 AI' : '📚 Bộ Tủ Cá Nhân'}</span>
          </div>
        </div>

        ${state.isIdeaLoading ? `
          <div class="py-8 text-center text-slate-500">
            <div class="inline-block animate-spin rounded-full h-6 w-6 border-2 border-amber-500 border-t-transparent mb-2"></div>
            <p class="text-xs font-semibold">Đang chuẩn bị gợi ý đơn giản Band ${state.ideaBand}...</p>
          </div>
        ` : (ideaData ? `
          <!-- Section 1: Easy 3-Step Speaking Roadmap -->
          <div class="p-3 bg-amber-50/60 rounded-xl border border-amber-200/70 space-y-2">
            <div class="flex items-center justify-between flex-wrap gap-1">
              <span class="text-xs font-extrabold uppercase tracking-wide text-amber-900">🗣️ Gợi Ý Nói Nhanh 3 Bước (Không Cần Thuộc Lòng):</span>
              <span class="text-[11px] font-semibold text-amber-700">Chỉ cần nói đúng ý, rõ ràng là đủ Band</span>
            </div>
            <ul class="text-xs text-slate-700 space-y-1.5 pl-1 list-none">
              ${simpleSteps.map(id => `<li class="leading-relaxed">${id}</li>`).join('')}
            </ul>
            <div class="pt-2 border-t border-amber-200/60 flex items-center gap-1.5 flex-wrap">
              <span class="text-[11px] font-bold text-amber-900">💬 Cụm mở miệng dễ dùng:</span>
              ${easyConnectors.map(c => `
                <button type="button" onclick="SpeakingEngine.speakPhrase('${c.phrase.replace(/'/g, "\'")}')" title="${c.vi} (bấm để nghe)"
                  class="px-2 py-0.5 rounded-lg bg-white border border-amber-200 hover:border-amber-400 text-[11px] font-semibold text-slate-700 cursor-pointer">
                  🔊 ${c.phrase} <span class="text-slate-400 font-normal">(${c.vi})</span>
                </button>
              `).join('')}
            </div>
          </div>

          <!-- Section 2: Sample Answer -->
          <div class="p-3 bg-white rounded-xl border border-slate-200">
            <div class="flex items-center justify-between mb-2 flex-wrap gap-2">
              <span class="text-xs font-extrabold uppercase tracking-wide text-[#0f172a]">🗣️ Câu Trả Lời Mẫu Tự Nhiên (Band ${state.ideaBand}):</span>
              <div class="flex items-center gap-1.5">
                <button type="button" onclick="SpeakingEngine.speakIdeaModelAnswer()" class="text-xs font-bold text-emerald-700 hover:text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200 flex items-center gap-1">
                  <span>🔊 Nghe Mẫu</span>
                </button>
                <button type="button" onclick="SpeakingEngine.copyIdeaModelAnswer()" class="text-xs font-semibold text-slate-600 hover:text-slate-800 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                  📋 Sao chép
                </button>
                ${state.currentPart === '2' ? `
                  <button type="button" onclick="SpeakingEngine.copyIdeaToScratchpad()" class="text-xs font-semibold text-amber-700 hover:text-amber-800 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
                    📝 Vào Giấy Nháp
                  </button>
                ` : ''}
              </div>
            </div>
            <p class="text-xs text-slate-700 leading-relaxed italic bg-slate-50/70 p-3 rounded-lg border border-slate-100">
              "${ideaData.sampleAnswer || ''}"
            </p>
            ${ideaData.followUp && ideaData.followUp.q ? `
              <div class="mt-2.5 p-2.5 bg-indigo-50/60 rounded-lg border border-indigo-200/70">
                <p class="text-xs font-bold text-indigo-900 mb-1">❓ Follow-up: ${ideaData.followUp.q}</p>
                <p class="text-xs text-slate-700 italic">"${ideaData.followUp.a || ''}"</p>
              </div>
            ` : ''}
          </div>

          <!-- Section 3: Optional Vocab (Collapsed by default so learner isn't pressured) -->
          ${(ideaData.vocabulary && ideaData.vocabulary.length) ? `
          <details class="p-2.5 bg-slate-50/70 rounded-xl border border-slate-200/80">
            <summary class="text-xs font-bold text-slate-600 hover:text-indigo-700 cursor-pointer flex items-center justify-between select-none">
              <span>📖 Từ vựng & Collocations tham khảo thêm (${ideaData.vocabulary.length} cụm · Không bắt buộc dùng)</span>
            </summary>
            <div class="mt-2.5 space-y-2">
              <div class="flex justify-end">
                <button type="button" onclick="SpeakingEngine.saveAllIdeaVocabToDeck()" class="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1">
                  <span>+ Lưu Toàn Bộ Vào Thẻ Từ</span>
                </button>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                ${ideaData.vocabulary.map(v => `
                  <div class="p-2.5 bg-white rounded-xl border border-slate-200 hover:border-indigo-300 transition-all flex flex-col justify-between">
                    <div>
                      <div class="flex items-center justify-between gap-1 mb-0.5">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="font-bold text-xs text-[#0f172a]">${v.phrase}</span>
                          ${v.meaning && v.meaning.includes('[2000 Idioms]') ? '<span class="text-[10px] font-extrabold px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">2000 Idioms</span>' : ''}
                        </div>
                        <button type="button" onclick="SpeakingEngine.speakPhrase('${v.phrase.replace(/'/g, "\'")}')" class="text-slate-400 hover:text-indigo-600 text-xs px-1" title="Phát âm">
                          🔊
                        </button>
                      </div>
                      <div class="text-[11px] font-mono text-slate-500 mb-1">${v.ipa || ''}</div>
                      <div class="text-xs text-slate-600">${v.meaning || ''}</div>
                    </div>
                    <div class="pt-2 mt-2 border-t border-slate-100 flex justify-end">
                      <button type="button" onclick="SpeakingEngine.saveIdeaVocab('${v.phrase.replace(/'/g, "\'")}', '${(v.ipa||'').replace(/'/g, "\'")}', '${(v.meaning||'').replace(/'/g, "\'")}')"
                        class="text-[11px] font-bold text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 px-2 py-0.5 rounded-md transition-colors">
                        + Thẻ từ
                      </button>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          </details>
          ` : ''}
        ` : `
          <div class="py-4 text-center text-xs text-slate-400">
            Bấm "Khám Phá" để tải dàn ý & từ vựng gợi ý.
          </div>
        `)}
      </div>
    `;
  }

  function speakPhrase(text) {
    speakPrompt(text);
  }

  function speakIdeaModelAnswer() {
    const key = getIdeaCacheKey();
    const data = state.ideaCache[key];
    if (!data || !data.sampleAnswer) return;
    speakPhrase(data.sampleAnswer);
  }

  function copyIdeaModelAnswer() {
    const key = getIdeaCacheKey();
    const data = state.ideaCache[key];
    if (!data || !data.sampleAnswer) return;
    navigator.clipboard.writeText(data.sampleAnswer).then(() => {
      if (typeof window.showToast === 'function') {
        window.showToast('✓ Đã sao chép bài mẫu vào clipboard!', 'success');
      } else {
        alert('Đã sao chép bài mẫu!');
      }
    });
  }

  function copyIdeaToScratchpad() {
    const key = getIdeaCacheKey();
    const data = state.ideaCache[key];
    if (!data) return;
    const editor = document.getElementById('spScratchpadEditor');
    if (!editor) return;

    let notes = [];
    if (data.ideas && data.ideas.length) {
      notes.push('💡 Ý tưởng:');
      data.ideas.forEach(i => notes.push('- ' + i));
    }
    if (data.vocabulary && data.vocabulary.length) {
      notes.push('\n🔑 Từ vựng:');
      data.vocabulary.forEach(v => notes.push(`- ${v.phrase}: ${v.meaning}`));
    }
    const curVal = editor.value.trim();
    editor.value = curVal ? curVal + '\n\n' + notes.join('\n') : notes.join('\n');
    const cur = getCurrentItem();
    saveCueNote(cur.topicTitle, editor.value);
    if (typeof window.showToast === 'function') {
      window.showToast('✓ Đã chép dàn ý & từ vựng vào Giấy Nháp!', 'success');
    }
  }

  function saveIdeaVocabToDeck(phrase, ipa, meaning) {
    try {
      if (typeof window.saveCustomWordItem === 'function') {
        window.saveCustomWordItem({
          word: phrase,
          ipa: ipa,
          meaning: meaning,
          type: 'collocation',
          example: `Used in IELTS Speaking for topic "${getCurrentItem().topicTitle}"`
        });
        if (typeof window.showToast === 'function') {
          window.showToast(`✓ Đã lưu "${phrase}" vào Thẻ Từ!`, 'success');
        } else {
          alert(`Đã lưu "${phrase}" vào Thẻ Từ!`);
        }
      } else {
        alert('Không tìm thấy chức năng lưu thẻ từ.');
      }
    } catch (e) {
      console.error('Error saving vocab to deck:', e);
    }
  }

  function saveAllIdeaVocabToDeck() {
    const key = getIdeaCacheKey();
    const data = state.ideaCache[key];
    if (!data || !data.vocabulary || !data.vocabulary.length) return;

    let count = 0;
    data.vocabulary.forEach(item => {
      if (typeof window.saveCustomWordItem === 'function') {
        window.saveCustomWordItem({
          word: item.phrase,
          ipa: item.ipa,
          meaning: item.meaning,
          type: 'collocation',
          example: `Used in IELTS Speaking for topic "${getCurrentItem().topicTitle}"`
        });
        count++;
      }
    });

    if (typeof window.showToast === 'function') {
      window.showToast(`✓ Đã lưu toàn bộ ${count} từ vựng vào Thẻ Từ!`, 'success');
    } else {
      alert(`Đã lưu toàn bộ ${count} từ vựng vào Thẻ Từ!`);
    }
  }


  function updateSourceTabUI() {
    const btnSpeakout = document.getElementById('spSourceTab_speakout');
    const btnForecast = document.getElementById('spSourceTab_forecast');
    if (!btnSpeakout || !btnForecast) return;
    const isSpeakout = (state.currentSource === 'speakout');
    btnSpeakout.className = isSpeakout
      ? 'py-1 px-2.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1 cursor-pointer bg-white text-indigo-700 shadow-xs border border-indigo-200'
      : 'py-1 px-2.5 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1 cursor-pointer text-slate-600 hover:text-slate-900 border border-transparent';
    btnForecast.className = !isSpeakout
      ? 'py-1 px-2.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1 cursor-pointer bg-white text-indigo-700 shadow-xs border border-indigo-200'
      : 'py-1 px-2.5 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1 cursor-pointer text-slate-600 hover:text-slate-900 border border-transparent';
  }

  function setSource(source) {
    state.currentSource = source || 'speakout';
    state.currentTopicIndex = 0;
    state.currentQuestionIndex = 0;

    updateSourceTabUI();
    setPart(state.currentPart || '1');
  }

  function selectCueCard(uId, cIdx) {
    if (!state.selectedCueCardIndex) state.selectedCueCardIndex = {};
    state.selectedCueCardIndex[uId] = cIdx;
    renderCurrentQuestionBoard();
    if (state.isIdeaOpen) {
      loadIdeaForCurrentQuestion();
    }
  }

  function setAnswerMode(mode) {
    state.answerMode = (mode === 'text') ? 'text' : 'voice';
    if (state.answerMode === 'text') {
      state.preferTextTranscript = true;
    } else if (state.audioBlob) {
      state.preferTextTranscript = false;
    }

    const btnVoice = document.getElementById('spModeBtn_voice');
    const btnText = document.getElementById('spModeBtn_text');
    const recCard = document.getElementById('spRecordingStudioCard');
    const ta = document.getElementById('spLiveTranscriptText');
    const label = document.getElementById('spAnswerInputLabel');

    if (btnVoice && btnText) {
      const isText = state.answerMode === 'text';
      btnVoice.className = !isText
        ? 'flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer bg-white text-indigo-700 shadow-xs border border-indigo-200 flex items-center justify-center gap-1.5'
        : 'flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer text-slate-600 hover:text-slate-900 border border-transparent flex items-center justify-center gap-1.5';
      btnText.className = isText
        ? 'flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer bg-white text-indigo-700 shadow-xs border border-indigo-200 flex items-center justify-center gap-1.5'
        : 'flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer text-slate-600 hover:text-slate-900 border border-transparent flex items-center justify-center gap-1.5';
    }
    if (recCard) {
      recCard.classList.toggle('hidden', state.answerMode === 'text');
    }
    if (label) {
      label.textContent = state.answerMode === 'text'
        ? 'Gõ câu trả lời bằng chữ của bạn:'
        : 'Lời bạn đã nói (hoặc gõ trực tiếp):';
    }
    if (ta) {
      ta.rows = state.answerMode === 'text' ? 5 : 3;
      if (state.answerMode === 'text') {
        ta.placeholder = 'Gõ hoặc dán câu trả lời tiếng Anh của bạn vào đây rồi bấm "✨ Chấm Điểm AI"...';
        try { ta.focus(); } catch (e) {}
      } else {
        ta.placeholder = 'Nhấn micro bên dưới để nói (lời nói sẽ tự động hiện thành chữ ở đây), hoặc gõ / sửa trực tiếp trước khi chấm...';
      }
    }
  }

  function speakTypedAnswer() {
    const trBox = document.getElementById('spLiveTranscriptText');
    const text = (trBox ? trBox.value : state.liveTranscript || '').trim();
    if (!text) {
      if (typeof window.showToast === 'function') {
        window.showToast('Chưa có câu trả lời bằng chữ để đọc!', 'info');
      } else {
        alert('Hãy nhập câu trả lời bằng chữ vào ô trước khi nghe thử.');
      }
      return;
    }
    speakPrompt(text);
  }

  // Public API
  window.SpeakingEngine = {
    init: init,
    setPart: setPart,
    setAnswerMode: setAnswerMode,
    speakTypedAnswer: speakTypedAnswer,
    selectTopicIndex: selectTopicIndex,
    selectQuestionIndex: selectQuestionIndex,
    handleSearch: handleSearch,
    pickRandomQuestion: pickRandomQuestion,
    pickRandomCrossSource: function () { pickRandomQuestion(true); },
    speakCurrentQuestion: function () {
      const cur = getCurrentItem();
      if (cur) speakPrompt(cur.questionText);
    },
    speakText: speakPrompt,
    toggleRecording: function () {
      if (state.isRecording) stopRecording();
      else startRecording();
    },
    togglePrepTimer: togglePrepTimer,
    runAiEvaluation: runAiEvaluation,
    openGroqModal: openGroqModal,
    closeGroqModal: closeGroqModal,
    saveGroqKeyFromInput: saveGroqKeyFromInput,
    openHistoryModal: openHistoryModal,
    closeHistoryModal: closeHistoryModal,
    copyToClipboard: copyToClipboard,

    // Idea & Vocabulary exports
    toggleIdeaAccordion: toggleIdeaAccordion,
    showSampleAnswer: showSampleAnswer,
    setSource: setSource,
    selectCueCard: selectCueCard,
    generateAiIdeaWithGroq: generateAiIdeaWithGroq,
    setIdeaBand: setIdeaBand,
    refreshIdea: refreshIdea,
    speakPhrase: speakPhrase,
    saveIdeaVocab: saveIdeaVocabToDeck,
    saveAllIdeaVocabToDeck: saveAllIdeaVocabToDeck,
    speakIdeaModelAnswer: speakIdeaModelAnswer,
    copyIdeaModelAnswer: copyIdeaModelAnswer,
    copyIdeaToScratchpad: copyIdeaToScratchpad,
    handleTranscriptInput: handleTranscriptInput,
    clearTranscript: clearTranscript,
    discardRecording: discardRecording,
    rehydrate: rehydrate,
    copyText: copyText,
    setAccent: setAccent,
    setRate: setRate,
    testVoice: testVoice,
    syncVoiceControlsUI: syncVoiceControlsUI,
    validateSpokenResponse: validateSpokenResponse,
    evaluateLocally: evaluateLocally
  };


  function handleTranscriptInput(val) {
    state.liveTranscript = val;
    if (!state.isRecording) {
      state.preferTextTranscript = true;
    }
    const words = (val || '').trim() ? (val || '').trim().split(/\s+/).length : 0;
    const badge = document.getElementById('spWordCountBadge');
    if (badge) badge.textContent = words + ' từ';
  }

  function clearTranscript() {
    state.liveTranscript = '';
    const input = document.getElementById('spLiveTranscriptText');
    if (input) input.value = '';
    const badge = document.getElementById('spWordCountBadge');
    if (badge) badge.textContent = '0 từ';
  }

  function discardRecording() {
    stopRecording();
    cleanupPcmNodes();
    state.pcmChunks = [];
    state.audioChunks = [];
    state.audioBlob = null;
    state.audioUrl = null;
    state.speakingDurationSec = 0;
    const playerZone = document.getElementById('spAudioPlayerZone');
    if (playerZone) playerZone.classList.add('hidden');
    const audioEl = document.getElementById('spPlaybackAudio');
    if (audioEl) audioEl.src = '';
  }


  function copyText(str) {
    if (!str) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(str).then(() => {
        alert('Đã sao chép vào bộ nhớ tạm!');
      }).catch(() => {
        fallbackCopy(str);
      });
    } else {
      fallbackCopy(str);
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); alert('Đã sao chép vào bộ nhớ tạm!'); } catch(e) {}
    document.body.removeChild(ta);
  }

  // Auto-initialize Speaking Engine on load with safety retries
  function autoInit() {
    try {
      init();
      syncVoiceControlsUI();
    } catch (e) {
      console.warn('SpeakingEngine autoInit error:', e);
    }
  }

  function ensureInitialized() {
    const select = document.getElementById('spTopicSelect');
    if (!select || select.options.length === 0) {
      try {
        init();
      } catch (e) {
        console.warn('ensureInitialized error:', e);
      }
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', autoInit);
    } else {
      setTimeout(autoInit, 10);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('load', () => {
        setTimeout(ensureInitialized, 50);
        setTimeout(ensureInitialized, 250);
        setTimeout(ensureInitialized, 750);
        setTimeout(ensureInitialized, 1500);
      });
    }
    // Periodic watcher to guarantee data is hydrated
    let attempts = 0;
    const interval = setInterval(() => {
      attempts++;
      const sel = document.getElementById('spTopicSelect');
      if (sel && sel.options.length === 0) {
        ensureInitialized();
      }
      if (attempts >= 20) clearInterval(interval);
    }, 200);
  }

})(window);
