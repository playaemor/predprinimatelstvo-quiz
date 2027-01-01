(() => {
  "use strict";

  const STORAGE_KEY = "predpr_it_quiz_state_v1";
  const THEME_KEY = "predpr_it_quiz_theme_v1";

  const TOPICS = window.QUIZ_TOPICS || [];
  const BANKS = window.QUIZ_BANKS || {};

  // Flatten all questions preserving deterministic catalog order
  const ALL_QUESTIONS = [];
  const QUESTION_MAP = new Map();
  TOPICS.forEach((topic) => {
    const list = BANKS[topic.id] || [];
    list.forEach((q) => {
      ALL_QUESTIONS.push(q);
      QUESTION_MAP.set(q.id, q);
    });
  });

  const TOPIC_MAP = new Map(TOPICS.map((t) => [t.id, t]));

  // ==================== STATE ====================
  function defaultState() {
    return {
      settings: {
        selectedTopics: TOPICS.map((t) => t.id),
        countMode: "20", // "10" | "20" | "30" | "50" | "100" | "all" | "custom"
        customCount: 20,
        types: { single: true, multi: true },
        feedbackMode: "immediate", // "immediate" | "end"
        noRepeats: false
      },
      // questionStats[id] = { attempts, correct, wrong, mastered, lastResult, lastAt }
      questionStats: {},
      history: [],
      activeSession: null
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      return {
        settings: {
          ...base.settings,
          ...(parsed.settings || {}),
          types: { ...base.settings.types, ...((parsed.settings && parsed.settings.types) || {}) }
        },
        questionStats: parsed.questionStats || {},
        history: Array.isArray(parsed.history) ? parsed.history : [],
        activeSession: parsed.activeSession || null
      };
    } catch {
      return defaultState();
    }
  }

  let state = loadState();
  let lastCompletedSession = null;
  let resultsReviewFilter = "all";
  let pendingModalAction = null;

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  // ==================== HELPERS ====================
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getQuestionStatus(id) {
    const st = state.questionStats[id];
    if (!st || !st.attempts) return "unseen";
    return st.mastered ? "mastered" : "wrong";
  }

  function getTypeLabel(type) {
    if (type === "multi") return "Несколько вариантов";
    if (type === "calc") return "Расчётная задача";
    return "Один вариант";
  }

  function formatDuration(ms) {
    const totalSec = Math.max(1, Math.round(ms / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    if (min === 0) return `${sec} сек.`;
    return `${min} мин. ${sec < 10 ? "0" : ""}${sec} сек.`;
  }

  function formatDate(iso) {
    try {
      return new Date(iso).toLocaleString("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch {
      return iso;
    }
  }

  function getSelectedTopicSet() {
    return new Set(state.settings.selectedTopics);
  }

  function getAvailablePool(options = {}) {
    const topicSet = options.topicIds ? new Set(options.topicIds) : getSelectedTopicSet();
    const types = options.types || state.settings.types;
    const noRepeats = options.noRepeats !== undefined ? options.noRepeats : state.settings.noRepeats;

    return ALL_QUESTIONS.filter((q) => {
      if (q.type === "calc") return false; // Расчётные задачи вынесены во вкладку «Задачи»
      if (!topicSet.has(q.topic)) return false;
      if (!types[q.type]) return false;
      if (noRepeats && getQuestionStatus(q.id) === "mastered") return false;
      return true;
    });
  }

  function getAllWrongQuestions(filterFn = null) {
    return ALL_QUESTIONS.filter((q) => getQuestionStatus(q.id) === "wrong" && (!filterFn || filterFn(q)));
  }

  function getTheoryCounts() {
    let mastered = 0;
    let wrong = 0;
    let total = 0;
    ALL_QUESTIONS.forEach((q) => {
      if (q.type === "calc") return;
      total++;
      const status = getQuestionStatus(q.id);
      if (status === "mastered") mastered++;
      else if (status === "wrong") wrong++;
    });
    return { total, mastered, wrong };
  }

  function getOverallCounts() {
    let mastered = 0;
    let wrong = 0;
    let unseen = 0;
    let totalAttempts = 0;
    let totalCorrect = 0;

    ALL_QUESTIONS.forEach((q) => {
      const st = state.questionStats[q.id];
      const status = getQuestionStatus(q.id);
      if (status === "mastered") mastered++;
      else if (status === "wrong") wrong++;
      else unseen++;

      if (st) {
        totalAttempts += st.attempts || 0;
        totalCorrect += st.correct || 0;
      }
    });

    return {
      total: ALL_QUESTIONS.length,
      mastered,
      wrong,
      unseen,
      totalAttempts,
      totalCorrect,
      accuracy: totalAttempts ? Math.round((totalCorrect / totalAttempts) * 100) : null
    };
  }

  // ==================== DOM REFS ====================
  const el = {
    headerBankMeta: document.getElementById("headerBankMeta"),
    statsMasteredPill: document.getElementById("statsMasteredPill"),
    btnHome: document.getElementById("btnHome"),
    tabSetup: document.getElementById("tabSetup"),
    tabTasks: document.getElementById("tabTasks"),
    tabOkr: document.getElementById("tabOkr"),
    tabStats: document.getElementById("tabStats"),
    btnTheme: document.getElementById("btnTheme"),
    themeIcon: document.getElementById("themeIcon"),

    viewSetup: document.getElementById("viewSetup"),
    viewTasks: document.getElementById("viewTasks"),
    viewQuiz: document.getElementById("viewQuiz"),
    viewResults: document.getElementById("viewResults"),
    viewOkr: document.getElementById("viewOkr"),
    viewStats: document.getElementById("viewStats"),

    resumeBanner: document.getElementById("resumeBanner"),
    resumeMeta: document.getElementById("resumeMeta"),
    btnResumeQuiz: document.getElementById("btnResumeQuiz"),
    btnDiscardQuiz: document.getElementById("btnDiscardQuiz"),

    setupMastered: document.getElementById("setupMastered"),
    setupWrong: document.getElementById("setupWrong"),
    setupTotal: document.getElementById("setupTotal"),
    topicsSelectionMeta: document.getElementById("topicsSelectionMeta"),
    topicsList: document.getElementById("topicsList"),
    btnSelectAllTopics: document.getElementById("btnSelectAllTopics"),
    btnDeselectAllTopics: document.getElementById("btnDeselectAllTopics"),

    countPresets: document.getElementById("countPresets"),
    inputCustomCount: document.getElementById("inputCustomCount"),
    poolAvailableBadge: document.getElementById("poolAvailableBadge"),
    chkTypeSingle: document.getElementById("chkTypeSingle"),
    chkTypeMulti: document.getElementById("chkTypeMulti"),
    chkNoRepeats: document.getElementById("chkNoRepeats"),
    setupAlert: document.getElementById("setupAlert"),
    btnStartQuiz: document.getElementById("btnStartQuiz"),
    btnDrillMistakes: document.getElementById("btnDrillMistakes"),
    drillMistakesCount: document.getElementById("drillMistakesCount"),
    btnResetAllFromSetup: document.getElementById("btnResetAllFromSetup"),

    btnExitQuiz: document.getElementById("btnExitQuiz"),
    quizCounter: document.getElementById("quizCounter"),
    quizModeBadge: document.getElementById("quizModeBadge"),
    quizLiveScore: document.getElementById("quizLiveScore"),
    quizProgressFill: document.getElementById("quizProgressFill"),
    questionTopicTag: document.getElementById("questionTopicTag"),
    questionTypeTag: document.getElementById("questionTypeTag"),
    questionText: document.getElementById("questionText"),
    optionsList: document.getElementById("optionsList"),
    feedbackBox: document.getElementById("feedbackBox"),
    feedbackTitle: document.getElementById("feedbackTitle"),
    feedbackExplain: document.getElementById("feedbackExplain"),
    btnSubmitAnswer: document.getElementById("btnSubmitAnswer"),
    btnNextQuestion: document.getElementById("btnNextQuestion"),

    resultsRing: document.getElementById("resultsRing"),
    resultsPct: document.getElementById("resultsPct"),
    resultsFrac: document.getElementById("resultsFrac"),
    resultsHeadline: document.getElementById("resultsHeadline"),
    resultsMeta: document.getElementById("resultsMeta"),
    btnNewSameSettings: document.getElementById("btnNewSameSettings"),
    btnRetryWrongRun: document.getElementById("btnRetryWrongRun"),
    btnResultsToSetup: document.getElementById("btnResultsToSetup"),
    btnResultsToStats: document.getElementById("btnResultsToStats"),
    resultsTopicBreakdown: document.getElementById("resultsTopicBreakdown"),
    btnReviewAll: document.getElementById("btnReviewAll"),
    btnReviewWrong: document.getElementById("btnReviewWrong"),
    resultsReviewList: document.getElementById("resultsReviewList"),

    btnStatsDrillMistakes: document.getElementById("btnStatsDrillMistakes"),
    btnResetAllStats: document.getElementById("btnResetAllStats"),
    kpiMastered: document.getElementById("kpiMastered"),
    kpiMasteredBar: document.getElementById("kpiMasteredBar"),
    kpiAccuracy: document.getElementById("kpiAccuracy"),
    kpiAttemptsMeta: document.getElementById("kpiAttemptsMeta"),
    kpiWrong: document.getElementById("kpiWrong"),
    kpiUnseen: document.getElementById("kpiUnseen"),
    kpiSessionsMeta: document.getElementById("kpiSessionsMeta"),
    statsByTopic: document.getElementById("statsByTopic"),
    statsHistoryList: document.getElementById("statsHistoryList"),
    journalCountMeta: document.getElementById("journalCountMeta"),
    filterJournalTopic: document.getElementById("filterJournalTopic"),
    filterJournalStatus: document.getElementById("filterJournalStatus"),
    filterJournalSearch: document.getElementById("filterJournalSearch"),
    statsQuestionJournal: document.getElementById("statsQuestionJournal"),

    confirmModal: document.getElementById("confirmModal"),
    modalTitle: document.getElementById("modalTitle"),
    modalMessage: document.getElementById("modalMessage"),
    btnModalCancel: document.getElementById("btnModalCancel"),
    btnModalConfirm: document.getElementById("btnModalConfirm")
  };

  // ==================== THEME ====================
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    el.themeIcon.textContent = theme === "dark" ? "☀️" : "🌙";
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {}
  }

  function initTheme() {
    let saved = null;
    try {
      saved = localStorage.getItem(THEME_KEY);
    } catch {}
    if (saved === "light" || saved === "dark") {
      applyTheme(saved);
    } else {
      applyTheme("dark");
    }
  }

  // ==================== NAVIGATION ====================
  let currentView = "setup";
  let lastQuizSource = "setup";

  function showView(viewName) {
    currentView = viewName;
    el.viewSetup.classList.toggle("active", viewName === "setup");
    if (el.viewTasks) el.viewTasks.classList.toggle("active", viewName === "tasks");
    el.viewQuiz.classList.toggle("active", viewName === "quiz");
    el.viewResults.classList.toggle("active", viewName === "results");
    if (el.viewOkr) el.viewOkr.classList.toggle("active", viewName === "okr");
    el.viewStats.classList.toggle("active", viewName === "stats");

    const activeSource = (viewName === "quiz" || viewName === "results") ? lastQuizSource : viewName;
    el.tabSetup.classList.toggle("active", activeSource === "setup");
    if (el.tabTasks) el.tabTasks.classList.toggle("active", activeSource === "tasks");
    if (el.tabOkr) el.tabOkr.classList.toggle("active", viewName === "okr");
    el.tabStats.classList.toggle("active", viewName === "stats");

    if (viewName === "setup") renderSetup();
    if (viewName === "quiz") renderQuizQuestion();
    if (viewName === "results") renderResults();
    if (viewName === "stats") renderStats();
    document.dispatchEvent(new CustomEvent("app:viewchange", { detail: { view: viewName } }));

    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function reloadStateFromStorage() {
    state = loadState();
    lastCompletedSession = null;
    updateHeaderCounters();
    if (currentView === "setup") renderSetup();
    if (currentView === "stats") renderStats();
  }

  window.QuizApp = {
    showView,
    openConfirmModal,
    startQuizWithQuestions,
    getQuestionStatus,
    getAllQuestions: () => ALL_QUESTIONS,
    getTopics: () => TOPICS,
    getTopicMap: () => TOPIC_MAP,
    getBanks: () => BANKS,
    reloadStateFromStorage
  };

  function updateHeaderCounters() {
    const c = getOverallCounts();
    const pct = c.total ? Math.round((c.mastered / c.total) * 100) : 0;
    el.headerBankMeta.textContent = `${c.total} вопросов · ${TOPICS.length} тем`;
    el.statsMasteredPill.textContent = `${pct}%`;
  }

  // ==================== SETUP VIEW ====================
  function renderSetup() {
    updateHeaderCounters();
    const thCounts = getTheoryCounts();
    el.setupMastered.textContent = thCounts.mastered;
    el.setupWrong.textContent = thCounts.wrong;
    el.setupTotal.textContent = thCounts.total;

    // Resume banner
    if (state.activeSession && state.activeSession.items && state.activeSession.items.length > 0) {
      const answeredCount = state.activeSession.items.filter((it) => it.submitted).length;
      el.resumeMeta.textContent = `Отвечено ${answeredCount} из ${state.activeSession.items.length} · ${
        state.activeSession.feedbackMode === "end" ? "режим экзамена" : "проверка сразу"
      }`;
      el.resumeBanner.classList.remove("hidden");
    } else {
      el.resumeBanner.classList.add("hidden");
    }

    // Topic checkboxes (theory only)
    const selectedSet = getSelectedTopicSet();
    el.topicsSelectionMeta.textContent = `Выбрано тем: ${selectedSet.size} из ${TOPICS.length}`;

    el.topicsList.innerHTML = TOPICS.map((topic) => {
      const qs = (BANKS[topic.id] || []).filter((q) => q.type !== "calc");
      let mastered = 0;
      let wrong = 0;
      let avail = 0;
      qs.forEach((q) => {
        const st = getQuestionStatus(q.id);
        if (st === "mastered") mastered++;
        else if (st === "wrong") wrong++;
        const matchesType = Boolean(state.settings.types[q.type]);
        const allowedByRepeat = !state.settings.noRepeats || st !== "mastered";
        if (matchesType && allowedByRepeat) avail++;
      });

      const checked = selectedSet.has(topic.id);
      return `
        <label class="topic-item ${checked ? "checked" : ""}" data-topic-card="${topic.id}">
          <input type="checkbox" data-topic-id="${topic.id}" ${checked ? "checked" : ""} />
          <div class="topic-body">
            <div class="topic-title-row">
              <span class="topic-code">${escapeHtml(topic.code)}</span>
              <span class="tiny-badge avail">Доступно: ${avail}</span>
            </div>
            <div class="topic-name">${escapeHtml(topic.shortTitle)}</div>
            <div class="topic-badges">
              <span class="tiny-badge">Всего: ${qs.length}</span>
              <span class="tiny-badge ok">Освоено: ${mastered}</span>
              ${wrong > 0 ? `<span class="tiny-badge err">Ошибок: ${wrong}</span>` : ""}
            </div>
          </div>
        </label>
      `;
    }).join("");

    // Sync controls
    el.chkTypeSingle.checked = state.settings.types.single;
    el.chkTypeMulti.checked = state.settings.types.multi;
    el.chkNoRepeats.checked = state.settings.noRepeats;

    document.querySelectorAll('input[name="feedbackMode"]').forEach((radio) => {
      radio.checked = radio.value === state.settings.feedbackMode;
    });

    el.countPresets.querySelectorAll(".chip").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.count === state.settings.countMode);
    });

    const pool = getAvailablePool();
    el.poolAvailableBadge.textContent = `Доступно: ${pool.length}`;
    if (state.settings.countMode === "all") {
      el.inputCustomCount.value = pool.length || 0;
    } else {
      el.inputCustomCount.value = state.settings.customCount;
    }

    // Desired count & Start button state
    const requested = getRequestedQuestionCount(pool.length);
    const anyTypeSelected = state.settings.types.single || state.settings.types.multi;

    if (selectedSet.size === 0) {
      showSetupAlert("Выберите хотя бы одну тему, чтобы начать тест.");
      el.btnStartQuiz.disabled = true;
      el.btnStartQuiz.textContent = "Начать тест";
    } else if (!anyTypeSelected) {
      showSetupAlert("Отметьте хотя бы один тип вопросов.");
      el.btnStartQuiz.disabled = true;
      el.btnStartQuiz.textContent = "Начать тест";
    } else if (pool.length === 0) {
      if (state.settings.noRepeats) {
        showSetupAlert(
          "Все вопросы выбранных тем и типов уже освоены в режиме «Без повторов»! Отключите режим без повторов или сбросьте прогресс, чтобы пройти их снова."
        );
      } else {
        showSetupAlert("По выбранным фильтрам нет доступных вопросов.");
      }
      el.btnStartQuiz.disabled = true;
      el.btnStartQuiz.textContent = "Нет доступных вопросов";
    } else {
      hideSetupAlert();
      el.btnStartQuiz.disabled = false;
      el.btnStartQuiz.textContent = `Начать тест (${requested} ${pluralQuestions(requested)})`;
    }

    // Drill mistakes button (theory mistakes)
    const wrongList = getAllWrongQuestions((q) => q.type !== "calc");
    if (wrongList.length > 0) {
      el.drillMistakesCount.textContent = wrongList.length;
      el.btnDrillMistakes.classList.remove("hidden");
    } else {
      el.btnDrillMistakes.classList.add("hidden");
    }
  }

  function showSetupAlert(msg) {
    el.setupAlert.textContent = msg;
    el.setupAlert.classList.remove("hidden");
  }

  function hideSetupAlert() {
    el.setupAlert.classList.add("hidden");
  }

  function getRequestedQuestionCount(poolSize) {
    if (poolSize <= 0) return 0;
    if (state.settings.countMode === "all") return poolSize;
    const raw = parseInt(state.settings.customCount, 10);
    const n = Number.isFinite(raw) && raw > 0 ? raw : 20;
    return Math.min(n, poolSize);
  }

  function pluralQuestions(n) {
    const mod100 = n % 100;
    const mod10 = n % 10;
    if (mod100 >= 11 && mod100 <= 14) return "вопросов";
    if (mod10 === 1) return "вопрос";
    if (mod10 >= 2 && mod10 <= 4) return "вопроса";
    return "вопросов";
  }

  // ==================== BUILD & START SESSION ====================
  function buildSessionItem(question) {
    const indexed = question.options.map((text, origIdx) => ({ text, origIdx }));
    const shuffled = shuffle(indexed);

    const correctOrigSet = new Set(Array.isArray(question.answer) ? question.answer : [question.answer]);
    const correctIndices = [];
    shuffled.forEach((opt, newIdx) => {
      if (correctOrigSet.has(opt.origIdx)) {
        correctIndices.push(newIdx);
      }
    });
    correctIndices.sort((a, b) => a - b);

    return {
      id: question.id,
      topic: question.topic,
      type: question.type,
      q: question.q,
      options: shuffled.map((o) => o.text),
      correctIndices,
      explain: question.explain,
      selectedIndices: [],
      submitted: false,
      isCorrect: false
    };
  }

  function startQuizWithQuestions(questionList, metaLabel, opts = {}) {
    if (!questionList.length) return;
    const picked = shuffle(questionList);
    lastQuizSource = opts.source || "setup";
    state.activeSession = {
      id: "run_" + Date.now(),
      startedAt: new Date().toISOString(),
      startedMs: Date.now(),
      feedbackMode: opts.feedbackMode || state.settings.feedbackMode,
      noRepeats: opts.noRepeats !== undefined ? opts.noRepeats : state.settings.noRepeats,
      source: lastQuizSource,
      metaLabel: metaLabel || "",
      topicIds: Array.from(new Set(picked.map((q) => q.topic))).sort((a, b) => a - b),
      currentIndex: 0,
      items: picked.map(buildSessionItem)
    };
    saveState();
    showView("quiz");
  }

  function startConfiguredQuiz() {
    const pool = getAvailablePool();
    const count = getRequestedQuestionCount(pool.length);
    if (count <= 0) return;
    const chosen = shuffle(pool).slice(0, count);
    const label =
      state.settings.selectedTopics.length === TOPICS.length
        ? "Все темы"
        : `Выбрано тем: ${state.settings.selectedTopics.length}`;
    startQuizWithQuestions(chosen, label);
  }

  function startMistakesDrill(specificIds = null) {
    const list = specificIds
      ? specificIds.map((id) => QUESTION_MAP.get(id)).filter(Boolean)
      : getAllWrongQuestions();
    if (!list.length) return;
    startQuizWithQuestions(list, "Отработка ошибок");
  }

  // ==================== QUIZ VIEW ====================
  function renderQuizQuestion() {
    const session = state.activeSession;
    if (!session || !session.items.length) {
      showView("setup");
      return;
    }

    const idx = session.currentIndex;
    const item = session.items[idx];
    const total = session.items.length;
    const topic = TOPIC_MAP.get(item.topic);

    el.quizCounter.textContent = `${idx + 1} / ${total}`;
    el.quizModeBadge.textContent = session.feedbackMode === "end" ? "Экзамен (разбор в конце)" : "Проверка сразу";

    const answeredItems = session.items.filter((it) => it.submitted);
    const progressPct = Math.round((answeredItems.length / total) * 100);
    el.quizProgressFill.style.width = `${progressPct}%`;

    if (session.feedbackMode === "immediate") {
      const okCount = answeredItems.filter((it) => it.isCorrect).length;
      const errCount = answeredItems.length - okCount;
      el.quizLiveScore.textContent = `✓ ${okCount} · ✕ ${errCount}`;
      el.quizLiveScore.classList.remove("hidden");
    } else {
      el.quizLiveScore.classList.add("hidden");
    }

    el.questionTopicTag.textContent = topic ? `${topic.code}: ${topic.shortTitle}` : `Тема ${item.topic}`;
    el.questionTypeTag.textContent = getTypeLabel(item.type);
    el.questionTypeTag.classList.toggle("calc", item.type === "calc");
    el.questionText.textContent = item.q;

    const showFeedbackNow = item.submitted && session.feedbackMode === "immediate";
    const selectedSet = new Set(item.selectedIndices);
    const correctSet = new Set(item.correctIndices);

    el.optionsList.innerHTML = item.options
      .map((optText, optIdx) => {
        const classes = ["option-btn"];
        if (item.type === "multi") classes.push("is-multi");
        const isSel = selectedSet.has(optIdx);
        const isCor = correctSet.has(optIdx);

        if (showFeedbackNow) {
          if (isSel && isCor) classes.push("correct");
          else if (isSel && !isCor) classes.push("wrong");
          else if (!isSel && isCor) classes.push("missed");
        } else if (isSel) {
          classes.push("selected");
        }

        let markerContent = String(optIdx + 1);
        if (showFeedbackNow) {
          if (isCor) markerContent = "✓";
          else if (isSel && !isCor) markerContent = "✕";
        } else if (isSel && item.type === "multi") {
          markerContent = "✓";
        }

        return `
          <button
            type="button"
            class="${classes.join(" ")}"
            data-opt-idx="${optIdx}"
            ${item.submitted ? "disabled" : ""}
            aria-pressed="${isSel ? "true" : "false"}"
          >
            <span class="option-marker">${markerContent}</span>
            <span class="option-label">${escapeHtml(optText)}</span>
          </button>
        `;
      })
      .join("");

    if (showFeedbackNow) {
      el.feedbackBox.classList.remove("hidden", "ok", "err");
      el.feedbackBox.classList.add(item.isCorrect ? "ok" : "err");
      el.feedbackTitle.textContent = item.isCorrect ? "Верно!" : "Неверно";
      el.feedbackExplain.textContent = item.explain;

      el.btnSubmitAnswer.classList.add("hidden");
      el.btnNextQuestion.classList.remove("hidden");
      el.btnNextQuestion.textContent = idx === total - 1 ? "Завершить тест →" : "Далее →";
    } else {
      el.feedbackBox.classList.add("hidden");
      el.btnSubmitAnswer.classList.remove("hidden");
      el.btnNextQuestion.classList.add("hidden");
      el.btnSubmitAnswer.disabled = item.selectedIndices.length === 0;
      el.btnSubmitAnswer.textContent =
        session.feedbackMode === "end" && idx === total - 1 ? "Ответить и завершить" : "Ответить";
    }
  }

  function toggleOption(optIdx) {
    const session = state.activeSession;
    if (!session) return;
    const item = session.items[session.currentIndex];
    if (!item || item.submitted) return;

    if (item.type === "multi") {
      const pos = item.selectedIndices.indexOf(optIdx);
      if (pos >= 0) item.selectedIndices.splice(pos, 1);
      else item.selectedIndices.push(optIdx);
      item.selectedIndices.sort((a, b) => a - b);
    } else {
      item.selectedIndices = [optIdx];
    }

    saveState();
    renderQuizQuestion();
  }

  function checkAnswerCorrect(item) {
    if (item.selectedIndices.length !== item.correctIndices.length) return false;
    for (let i = 0; i < item.correctIndices.length; i++) {
      if (item.selectedIndices[i] !== item.correctIndices[i]) return false;
    }
    return true;
  }

  function recordQuestionStat(questionId, isCorrect) {
    const prev = state.questionStats[questionId] || {
      attempts: 0,
      correct: 0,
      wrong: 0,
      mastered: false,
      lastResult: null,
      lastAt: null
    };
    prev.attempts += 1;
    if (isCorrect) {
      prev.correct += 1;
      prev.mastered = true;
      prev.lastResult = "correct";
    } else {
      prev.wrong += 1;
      prev.mastered = false;
      prev.lastResult = "wrong";
    }
    prev.lastAt = new Date().toISOString();
    state.questionStats[questionId] = prev;
  }

  function submitCurrentAnswer() {
    const session = state.activeSession;
    if (!session) return;
    const item = session.items[session.currentIndex];
    if (!item || item.submitted || item.selectedIndices.length === 0) return;

    item.submitted = true;
    item.isCorrect = checkAnswerCorrect(item);
    recordQuestionStat(item.id, item.isCorrect);
    updateHeaderCounters();

    if (session.feedbackMode === "end") {
      // Do NOT show feedback mid-test; jump straight to next or finish
      advanceQuiz();
    } else {
      saveState();
      renderQuizQuestion();
    }
  }

  function advanceQuiz() {
    const session = state.activeSession;
    if (!session) return;

    if (session.currentIndex < session.items.length - 1) {
      session.currentIndex += 1;
      saveState();
      renderQuizQuestion();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      finishSession();
    }
  }

  function finishSession() {
    const session = state.activeSession;
    if (!session) return;

    const total = session.items.length;
    const correct = session.items.filter((it) => it.isCorrect).length;
    const pct = total ? Math.round((correct / total) * 100) : 0;
    const durationMs = Math.max(1000, Date.now() - (session.startedMs || Date.now()));

    const historyEntry = {
      id: session.id,
      finishedAt: new Date().toISOString(),
      total,
      correct,
      pct,
      durationMs,
      feedbackMode: session.feedbackMode,
      noRepeats: session.noRepeats,
      metaLabel: session.metaLabel,
      topicIds: session.topicIds
    };

    state.history.unshift(historyEntry);
    if (state.history.length > 50) state.history.length = 50;

    lastCompletedSession = {
      ...session,
      total,
      correct,
      pct,
      durationMs
    };

    state.activeSession = null;
    resultsReviewFilter = "all";
    saveState();
    updateHeaderCounters();
    showView("results");
  }

  // ==================== RESULTS VIEW ====================
  function renderResults() {
    const run = lastCompletedSession;
    if (!run) {
      showView("setup");
      return;
    }

    el.resultsPct.textContent = `${run.pct}%`;
    el.resultsFrac.textContent = `${run.correct} из ${run.total}`;
    el.resultsRing.classList.remove("good", "mid", "low");
    if (run.pct >= 80) el.resultsRing.classList.add("good");
    else if (run.pct >= 50) el.resultsRing.classList.add("mid");
    else el.resultsRing.classList.add("low");

    if (run.pct >= 90) el.resultsHeadline.textContent = "Отличный результат!";
    else if (run.pct >= 75) el.resultsHeadline.textContent = "Хороший результат";
    else if (run.pct >= 50) el.resultsHeadline.textContent = "Есть пробелы — стоит добить ошибки";
    else el.resultsHeadline.textContent = "Нужно повторить материал";

    el.resultsMeta.textContent = `${run.metaLabel ? run.metaLabel + " · " : ""}${
      run.feedbackMode === "end" ? "Режим экзамена" : "Проверка сразу"
    }${run.noRepeats ? " · Без повторов" : ""} · Время: ${formatDuration(run.durationMs)}`;

    const wrongItems = run.items.filter((it) => !it.isCorrect);
    if (wrongItems.length > 0) {
      el.btnRetryWrongRun.textContent = `Разобрать ошибки этого теста (${wrongItems.length})`;
      el.btnRetryWrongRun.classList.remove("hidden");
    } else {
      el.btnRetryWrongRun.classList.add("hidden");
    }

    // Breakdown by topic
    const byTopic = new Map();
    run.items.forEach((it) => {
      const cur = byTopic.get(it.topic) || { total: 0, correct: 0 };
      cur.total += 1;
      if (it.isCorrect) cur.correct += 1;
      byTopic.set(it.topic, cur);
    });

    el.resultsTopicBreakdown.innerHTML = Array.from(byTopic.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([topicId, stat]) => {
        const topic = TOPIC_MAP.get(topicId);
        const pct = Math.round((stat.correct / stat.total) * 100);
        return `
          <div class="breakdown-row">
            <div class="breakdown-top">
              <span>${escapeHtml(topic ? `${topic.code}: ${topic.shortTitle}` : `Тема ${topicId}`)}</span>
              <span>${stat.correct} / ${stat.total} (${pct}%)</span>
            </div>
            <div class="progress-track sm">
              <div class="progress-fill" style="width:${pct}%"></div>
            </div>
          </div>
        `;
      })
      .join("");

    // Filter chips
    el.btnReviewAll.classList.toggle("active", resultsReviewFilter === "all");
    el.btnReviewWrong.classList.toggle("active", resultsReviewFilter === "wrong");
    el.btnReviewWrong.textContent = `Только ошибки (${wrongItems.length})`;

    const shown = resultsReviewFilter === "wrong" ? wrongItems : run.items;
    if (!shown.length) {
      el.resultsReviewList.innerHTML = `<p class="muted">Ошибок в этом тесте нет — все ответы верны.</p>`;
      return;
    }

    el.resultsReviewList.innerHTML = shown
      .map((it, idx) => {
        const topic = TOPIC_MAP.get(it.topic);
        const userAns = it.selectedIndices.map((i) => it.options[i]).join("; ");
        const rightAns = it.correctIndices.map((i) => it.options[i]).join("; ");
        return `
          <div class="review-item ${it.isCorrect ? "is-ok" : "is-err"}">
            <div class="review-head">
              <span class="tiny-badge">${escapeHtml(topic ? topic.code : `Тема ${it.topic}`)} · ${escapeHtml(getTypeLabel(it.type))}</span>
              <span class="status-pill ${it.isCorrect ? "ok" : "err"}">${it.isCorrect ? "Верно" : "Ошибка"}</span>
            </div>
            <p class="review-q">${idx + 1}. ${escapeHtml(it.q)}</p>
            <div class="review-answers">
              <div><strong>Ваш ответ:</strong> <span class="${it.isCorrect ? "text-success" : "text-danger"}">${escapeHtml(userAns || "—")}</span></div>
              ${!it.isCorrect ? `<div><strong>Правильный ответ:</strong> <span class="text-success">${escapeHtml(rightAns)}</span></div>` : ""}
            </div>
            <p class="review-explain">${escapeHtml(it.explain)}</p>
          </div>
        `;
      })
      .join("");
  }

  // ==================== STATS VIEW ====================
  function renderStats() {
    updateHeaderCounters();
    const overall = getOverallCounts();
    const masteredPct = overall.total ? Math.round((overall.mastered / overall.total) * 100) : 0;

    el.kpiMastered.textContent = `${overall.mastered} / ${overall.total} (${masteredPct}%)`;
    el.kpiMasteredBar.style.width = `${masteredPct}%`;
    el.kpiAccuracy.textContent = overall.accuracy === null ? "—" : `${overall.accuracy}%`;
    el.kpiAttemptsMeta.textContent = `${overall.totalCorrect} верных из ${overall.totalAttempts} ответов`;
    el.kpiWrong.textContent = overall.wrong;
    el.kpiUnseen.textContent = overall.unseen;
    el.kpiSessionsMeta.textContent = `Пройдено тестов: ${state.history.length}`;

    if (overall.wrong > 0) {
      el.btnStatsDrillMistakes.textContent = `Отработать ошибки (${overall.wrong})`;
      el.btnStatsDrillMistakes.classList.remove("hidden");
    } else {
      el.btnStatsDrillMistakes.classList.add("hidden");
    }

    // Per-topic stats
    el.statsByTopic.innerHTML = TOPICS.map((topic) => {
      const qs = BANKS[topic.id] || [];
      let mastered = 0;
      let wrong = 0;
      let unseen = 0;
      let attempts = 0;
      let correct = 0;

      qs.forEach((q) => {
        const st = state.questionStats[q.id];
        const status = getQuestionStatus(q.id);
        if (status === "mastered") mastered++;
        else if (status === "wrong") wrong++;
        else unseen++;
        if (st) {
          attempts += st.attempts || 0;
          correct += st.correct || 0;
        }
      });

      const pct = qs.length ? Math.round((mastered / qs.length) * 100) : 0;
      const acc = attempts ? Math.round((correct / attempts) * 100) + "%" : "—";

      return `
        <div class="stats-topic-row">
          <div class="stats-topic-top">
            <span class="stats-topic-title">${escapeHtml(topic.code)}: ${escapeHtml(topic.shortTitle)}</span>
            <button type="button" class="btn btn-ghost btn-sm" data-reset-topic="${topic.id}" ${attempts === 0 ? "disabled" : ""}>
              Сбросить тему
            </button>
          </div>
          <div class="progress-track sm"><div class="progress-fill" style="width:${pct}%"></div></div>
          <div class="stats-topic-nums">
            <span class="tiny-badge ok">Освоено: ${mastered} / ${qs.length} (${pct}%)</span>
            <span class="tiny-badge ${wrong > 0 ? "err" : ""}">Ошибок: ${wrong}</span>
            <span class="tiny-badge">Новых: ${unseen}</span>
            <span class="tiny-badge">Точность: ${acc}</span>
          </div>
        </div>
      `;
    }).join("");

    // History
    if (!state.history.length) {
      el.statsHistoryList.innerHTML = `<p class="muted">История пока пуста — пройдите первый тест.</p>`;
    } else {
      el.statsHistoryList.innerHTML = state.history
        .map((h) => {
          const pillClass = h.pct >= 80 ? "ok" : h.pct >= 50 ? "unseen" : "err";
          return `
            <div class="history-row">
              <div>
                <strong>${escapeHtml(formatDate(h.finishedAt))}</strong>
                <div class="muted">${escapeHtml(h.metaLabel || "Тест")} · ${
                  h.feedbackMode === "end" ? "Экзамен" : "Сразу"
                }${h.noRepeats ? " · Без повторов" : ""} · ${escapeHtml(formatDuration(h.durationMs))}</div>
              </div>
              <span class="status-pill ${pillClass}">${h.correct} / ${h.total} (${h.pct}%)</span>
            </div>
          `;
        })
        .join("");
    }

    // Populate topic select once
    if (el.filterJournalTopic.options.length === 0) {
      el.filterJournalTopic.innerHTML =
        `<option value="all">Все темы</option>` +
        TOPICS.map((t) => `<option value="${t.id}">${escapeHtml(t.code)}: ${escapeHtml(t.shortTitle)}</option>`).join("");
    }

    renderQuestionJournal();
  }

  function renderQuestionJournal() {
    const topicVal = el.filterJournalTopic.value || "all";
    const statusVal = el.filterJournalStatus.value || "all";
    const searchVal = (el.filterJournalSearch.value || "").trim().toLowerCase();

    const filtered = ALL_QUESTIONS.filter((q) => {
      if (topicVal !== "all" && String(q.topic) !== topicVal) return false;
      const status = getQuestionStatus(q.id);
      if (statusVal !== "all" && status !== statusVal) return false;
      if (searchVal && !q.q.toLowerCase().includes(searchVal) && !q.explain.toLowerCase().includes(searchVal)) {
        return false;
      }
      return true;
    });

    el.journalCountMeta.textContent = `Показано ${filtered.length} из ${ALL_QUESTIONS.length} вопросов`;

    if (!filtered.length) {
      el.statsQuestionJournal.innerHTML = `<p class="muted">По заданному фильтру вопросов не найдено.</p>`;
      return;
    }

    el.statsQuestionJournal.innerHTML = filtered
      .map((q) => {
        const st = state.questionStats[q.id];
        const status = getQuestionStatus(q.id);
        const topic = TOPIC_MAP.get(q.topic);
        const pillText = status === "mastered" ? "Освоен" : status === "wrong" ? "Ошибка" : "Не попадался";
        const pillCls = status === "mastered" ? "ok" : status === "wrong" ? "err" : "unseen";
        const attemptsText = st && st.attempts ? `Попыток: ${st.attempts} (✓ ${st.correct} / ✕ ${st.wrong})` : "Ещё не решался";

        const rightIndices = Array.isArray(q.answer) ? q.answer : [q.answer];
        const rightTexts = rightIndices.map((idx) => q.options[idx]).join("; ");

        return `
          <details class="journal-item">
            <summary class="journal-summary">
              <div class="journal-q-wrap">
                <div class="journal-q-text">${escapeHtml(q.q)}</div>
                <div class="journal-q-sub">${escapeHtml(topic ? topic.code : `Тема ${q.topic}`)} · ${escapeHtml(getTypeLabel(q.type))} · ${attemptsText}</div>
              </div>
              <span class="status-pill ${pillCls}">${pillText}</span>
            </summary>
            <div class="journal-details">
              <div style="margin-bottom:6px"><strong>Правильный ответ:</strong> <span class="text-success">${escapeHtml(rightTexts)}</span></div>
              <p class="review-explain">${escapeHtml(q.explain)}</p>
            </div>
          </details>
        `;
      })
      .join("");
  }

  // ==================== MODAL & RESETS ====================
  function openConfirmModal(title, message, confirmLabel, onConfirm) {
    el.modalTitle.textContent = title;
    el.modalMessage.textContent = message;
    el.btnModalConfirm.textContent = confirmLabel || "Подтвердить";
    pendingModalAction = onConfirm;
    el.confirmModal.classList.remove("hidden");
  }

  function closeConfirmModal() {
    el.confirmModal.classList.add("hidden");
    pendingModalAction = null;
  }

  function resetAllProgress() {
    state.questionStats = {};
    state.history = [];
    state.activeSession = null;
    lastCompletedSession = null;
    saveState();
    updateHeaderCounters();
    if (currentView === "stats") renderStats();
    else showView("setup");
  }

  function resetTopicProgress(topicId) {
    const qs = BANKS[topicId] || [];
    qs.forEach((q) => {
      delete state.questionStats[q.id];
    });
    saveState();
    updateHeaderCounters();
    renderStats();
  }

  // ==================== EVENT LISTENERS ====================
  el.btnTheme.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme") || "dark";
    applyTheme(current === "dark" ? "light" : "dark");
  });

  el.btnHome.addEventListener("click", () => showView("setup"));
  el.tabSetup.addEventListener("click", () => showView("setup"));
  if (el.tabTasks) el.tabTasks.addEventListener("click", () => showView("tasks"));
  if (el.tabOkr) el.tabOkr.addEventListener("click", () => showView("okr"));
  el.tabStats.addEventListener("click", () => showView("stats"));

  el.btnResumeQuiz.addEventListener("click", () => {
    if (state.activeSession) showView("quiz");
  });

  el.btnDiscardQuiz.addEventListener("click", () => {
    state.activeSession = null;
    saveState();
    renderSetup();
  });

  el.topicsList.addEventListener("change", (e) => {
    const input = e.target.closest('input[data-topic-id]');
    if (!input) return;
    const tid = Number(input.dataset.topicId);
    const set = getSelectedTopicSet();
    if (input.checked) set.add(tid);
    else set.delete(tid);
    state.settings.selectedTopics = Array.from(set).sort((a, b) => a - b);
    saveState();
    renderSetup();
  });

  el.btnSelectAllTopics.addEventListener("click", () => {
    state.settings.selectedTopics = TOPICS.map((t) => t.id);
    saveState();
    renderSetup();
  });

  el.btnDeselectAllTopics.addEventListener("click", () => {
    state.settings.selectedTopics = [];
    saveState();
    renderSetup();
  });

  el.countPresets.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-count]");
    if (!btn) return;
    const val = btn.dataset.count;
    state.settings.countMode = val;
    if (val !== "all") {
      state.settings.customCount = parseInt(val, 10);
    }
    saveState();
    renderSetup();
  });

  el.inputCustomCount.addEventListener("input", () => {
    const num = parseInt(el.inputCustomCount.value, 10);
    if (Number.isFinite(num) && num > 0) {
      state.settings.customCount = num;
      state.settings.countMode = ["10", "20", "30", "50", "100"].includes(String(num)) ? String(num) : "custom";
      saveState();
      renderSetup();
    }
  });

  [
    [el.chkTypeSingle, "single"],
    [el.chkTypeMulti, "multi"]
  ].forEach(([checkbox, key]) => {
    if (!checkbox) return;
    checkbox.addEventListener("change", () => {
      state.settings.types[key] = checkbox.checked;
      saveState();
      renderSetup();
    });
  });

  document.querySelectorAll('input[name="feedbackMode"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      if (radio.checked) {
        state.settings.feedbackMode = radio.value;
        saveState();
      }
    });
  });

  el.chkNoRepeats.addEventListener("change", () => {
    state.settings.noRepeats = el.chkNoRepeats.checked;
    saveState();
    renderSetup();
  });

  el.btnStartQuiz.addEventListener("click", startConfiguredQuiz);
  el.btnDrillMistakes.addEventListener("click", () => {
    const list = getAllWrongQuestions((q) => q.type !== "calc");
    if (list.length) startQuizWithQuestions(list, "Отработка ошибок по теории", { source: "setup" });
  });
  el.btnStatsDrillMistakes.addEventListener("click", () => startMistakesDrill());

  const triggerFullReset = () => {
    openConfirmModal(
      "Сбросить весь прогресс?",
      "Будет очищена вся статистика ответов, список освоенных вопросов (для режима без повторов), история тестов и незавершённый тест.",
      "Сбросить всё",
      resetAllProgress
    );
  };

  el.btnResetAllFromSetup.addEventListener("click", triggerFullReset);
  el.btnResetAllStats.addEventListener("click", triggerFullReset);

  el.btnExitQuiz.addEventListener("click", () => {
    showView(lastQuizSource === "tasks" ? "tasks" : "setup");
  });

  el.optionsList.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-opt-idx]");
    if (!btn || btn.disabled) return;
    toggleOption(Number(btn.dataset.optIdx));
  });

  el.btnSubmitAnswer.addEventListener("click", submitCurrentAnswer);
  el.btnNextQuestion.addEventListener("click", advanceQuiz);

  // Keyboard shortcuts on PC during quiz
  document.addEventListener("keydown", (e) => {
    if (!el.confirmModal.classList.contains("hidden")) {
      if (e.key === "Escape") closeConfirmModal();
      return;
    }
    if (currentView !== "quiz" || !state.activeSession) return;
    if (e.target && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;

    const item = state.activeSession.items[state.activeSession.currentIndex];
    if (!item) return;

    if (e.key >= "1" && e.key <= "5" && !item.submitted) {
      const idx = Number(e.key) - 1;
      if (idx < item.options.length) {
        e.preventDefault();
        toggleOption(idx);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!item.submitted && item.selectedIndices.length > 0) {
        submitCurrentAnswer();
      } else if (item.submitted && state.activeSession.feedbackMode === "immediate") {
        advanceQuiz();
      }
    }
  });

  // Results buttons
  el.btnNewSameSettings.addEventListener("click", () => {
    if (lastCompletedSession && lastCompletedSession.source === "tasks") {
      document.dispatchEvent(new CustomEvent("app:restarttasks"));
    } else {
      startConfiguredQuiz();
    }
  });
  el.btnRetryWrongRun.addEventListener("click", () => {
    if (!lastCompletedSession) return;
    const ids = lastCompletedSession.items.filter((it) => !it.isCorrect).map((it) => it.id);
    const list = ids.map((id) => QUESTION_MAP.get(id)).filter(Boolean);
    if (list.length) startQuizWithQuestions(list, "Отработка ошибок", { source: lastCompletedSession.source || "setup" });
  });
  el.btnResultsToSetup.addEventListener("click", () => showView(lastQuizSource === "tasks" ? "tasks" : "setup"));
  el.btnResultsToStats.addEventListener("click", () => showView("stats"));

  el.btnReviewAll.addEventListener("click", () => {
    resultsReviewFilter = "all";
    renderResults();
  });
  el.btnReviewWrong.addEventListener("click", () => {
    resultsReviewFilter = "wrong";
    renderResults();
  });

  // Stats per-topic reset + journal filters
  el.statsByTopic.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-reset-topic]");
    if (!btn) return;
    const tid = Number(btn.dataset.resetTopic);
    const topic = TOPIC_MAP.get(tid);
    openConfirmModal(
      `Сбросить статистику: ${topic ? topic.code : "тема"}?`,
      `Все ответы и статус «Освоен» по теме «${topic ? topic.shortTitle : tid}» будут сброшены.`,
      "Сбросить тему",
      () => resetTopicProgress(tid)
    );
  });

  el.filterJournalTopic.addEventListener("change", renderQuestionJournal);
  el.filterJournalStatus.addEventListener("change", renderQuestionJournal);
  el.filterJournalSearch.addEventListener("input", renderQuestionJournal);

  // Modal controls
  el.btnModalCancel.addEventListener("click", closeConfirmModal);
  el.confirmModal.addEventListener("click", (e) => {
    if (e.target === el.confirmModal) closeConfirmModal();
  });
  el.btnModalConfirm.addEventListener("click", () => {
    const fn = pendingModalAction;
    closeConfirmModal();
    if (typeof fn === "function") fn();
  });

  // ==================== BOOT ====================
  initTheme();
  renderSetup();
})();
