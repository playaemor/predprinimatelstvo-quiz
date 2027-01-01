(() => {
  "use strict";

  const OKR_STORAGE_KEY = "predpr_it_okr_state_v1";
  const OKR_CLIENT_KEY = "predpr_it_okr_client_v1";
  const GRADER_ENDPOINT = "https://okr-grader.morozikoksana070.workers.dev";

  function loadClientMeta() {
    try {
      const raw = localStorage.getItem(OKR_CLIENT_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p && p.clientId) return { clientId: p.clientId, studentName: p.studentName || "", accessPassword: p.accessPassword || "" };
      }
    } catch {}
    const cid = "u_" + Math.random().toString(36).slice(2, 10);
    const meta = { clientId: cid, studentName: "", accessPassword: "" };
    try { localStorage.setItem(OKR_CLIENT_KEY, JSON.stringify(meta)); } catch {}
    return meta;
  }

  let clientMeta = loadClientMeta();
  let serverAccessCfg = { passwordRequired: false, aiPaused: false };

  function saveClientMeta() {
    try { localStorage.setItem(OKR_CLIENT_KEY, JSON.stringify(clientMeta)); } catch {}
  }

  const THEORY_BANK = window.OKR_THEORY || [];
  const TASK_BANK = window.OKR_TASKS || [];

  function loadOkrState() {
    try {
      const raw = localStorage.getItem(OKR_STORAGE_KEY);
      if (!raw) {
        return {
          timerMinutes: 0,
          theoryChoice: "random",
          noRepeats: false,
          masteredTheoryIds: [],
          masteredTestIds: [],
          masteredTaskIds: [],
          active: null,
          history: []
        };
      }
      const parsed = JSON.parse(raw);
      return {
        timerMinutes: Number(parsed.timerMinutes) || 0,
        theoryChoice: parsed.theoryChoice || "random",
        noRepeats: Boolean(parsed.noRepeats),
        masteredTheoryIds: Array.isArray(parsed.masteredTheoryIds) ? parsed.masteredTheoryIds : [],
        masteredTestIds: Array.isArray(parsed.masteredTestIds) ? parsed.masteredTestIds : [],
        masteredTaskIds: Array.isArray(parsed.masteredTaskIds) ? parsed.masteredTaskIds : [],
        active: parsed.active || null,
        history: Array.isArray(parsed.history) ? parsed.history : []
      };
    } catch {
      return {
        timerMinutes: 0,
        theoryChoice: "random",
        noRepeats: false,
        masteredTheoryIds: [],
        masteredTestIds: [],
        masteredTaskIds: [],
        active: null,
        history: []
      };
    }
  }

  let okrState = loadOkrState();
  let lastOkrResult = null;
  let timerInterval = null;
  let isGradingNow = false;

  function saveOkrState() {
    try {
      localStorage.setItem(OKR_STORAGE_KEY, JSON.stringify(okrState));
    } catch {}
  }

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

  function countWords(text) {
    const clean = String(text || "").trim();
    if (!clean) return 0;
    return clean.split(/\s+/).filter((w) => /[a-zа-яё0-9]/i.test(w)).length;
  }

  function formatNumber(n) {
    if (!Number.isFinite(n)) return String(n);
    const rounded = Math.round(n * 100) / 100;
    return rounded.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
  }

  function formatDuration(ms) {
    const totalSec = Math.max(1, Math.round(ms / 1000));
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return min === 0 ? `${sec} сек.` : `${min} мин. ${sec < 10 ? "0" : ""}${sec} сек.`;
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

  // ==================== DOM REFS ====================
  const el = {
    okrIntro: document.getElementById("okrIntro"),
    okrWork: document.getElementById("okrWork"),
    okrResult: document.getElementById("okrResult"),

    okrResumeBanner: document.getElementById("okrResumeBanner"),
    okrResumeMeta: document.getElementById("okrResumeMeta"),
    btnOkrResume: document.getElementById("btnOkrResume"),
    btnOkrDiscard: document.getElementById("btnOkrDiscard"),

    okrStudentName: document.getElementById("okrStudentName"),
    okrPasswordBlock: document.getElementById("okrPasswordBlock"),
    okrAccessPassword: document.getElementById("okrAccessPassword"),
    okrPasswordError: document.getElementById("okrPasswordError"),
    okrTheorySelect: document.getElementById("okrTheorySelect"),
    okrTimerPresets: document.getElementById("okrTimerPresets"),
    chkOkrNoRepeats: document.getElementById("chkOkrNoRepeats"),
    okrNoRepeatsMeta: document.getElementById("okrNoRepeatsMeta"),
    okrResetRepeatsRow: document.getElementById("okrResetRepeatsRow"),
    btnResetOkrRepeats: document.getElementById("btnResetOkrRepeats"),
    btnStartOkr: document.getElementById("btnStartOkr"),
    okrHistoryMeta: document.getElementById("okrHistoryMeta"),
    btnClearOkrHistory: document.getElementById("btnClearOkrHistory"),
    okrHistoryList: document.getElementById("okrHistoryList"),
    okrTheoryRefCard: document.getElementById("okrTheoryRefCard"),
    okrTheoryRefList: document.getElementById("okrTheoryRefList"),

    btnOkrExit: document.getElementById("btnOkrExit"),
    okrTimerDisplay: document.getElementById("okrTimerDisplay"),
    okrTheoryTitle: document.getElementById("okrTheoryTitle"),
    okrTheoryQuestion: document.getElementById("okrTheoryQuestion"),
    okrTheoryInput: document.getElementById("okrTheoryInput"),
    okrWordCount: document.getElementById("okrWordCount"),
    okrVolumeBadge: document.getElementById("okrVolumeBadge"),
    okrTestProgress: document.getElementById("okrTestProgress"),
    okrTestList: document.getElementById("okrTestList"),
    okrTasksList: document.getElementById("okrTasksList"),
    okrGradingBanner: document.getElementById("okrGradingBanner"),
    btnSubmitOkr: document.getElementById("btnSubmitOkr"),

    okrGradeRing: document.getElementById("okrGradeRing"),
    okrGradeNum: document.getElementById("okrGradeNum"),
    okrGradeRaw: document.getElementById("okrGradeRaw"),
    okrResultHeadline: document.getElementById("okrResultHeadline"),
    okrResultBreakdown: document.getElementById("okrResultBreakdown"),
    btnOkrNewVariant: document.getElementById("btnOkrNewVariant"),
    btnOkrBackIntro: document.getElementById("btnOkrBackIntro"),
    okrResTheoryMeta: document.getElementById("okrResTheoryMeta"),
    okrResTheoryScore: document.getElementById("okrResTheoryScore"),
    okrResTheoryBody: document.getElementById("okrResTheoryBody"),
    okrResTestScore: document.getElementById("okrResTestScore"),
    okrResTestBody: document.getElementById("okrResTestBody"),
    okrResTasksScore: document.getElementById("okrResTasksScore"),
    okrResTasksBody: document.getElementById("okrResTasksBody")
  };

  if (!el.okrIntro) return;

  THEORY_BANK.forEach((th) => {
    const opt = document.createElement("option");
    opt.value = th.id;
    const shortQ = th.q.length > 78 ? th.q.slice(0, 78) + "…" : th.q;
    opt.textContent = `№${th.num}. ${shortQ}`;
    el.okrTheorySelect.appendChild(opt);
  });

  // Render collapsed reference answers for all 10 theory questions (intro-only)
  if (el.okrTheoryRefList) {
    el.okrTheoryRefList.innerHTML = THEORY_BANK.map(
      (th) => `
        <details class="okr-ref-item">
          <summary class="okr-ref-item-summary">
            <span class="topic-tag">Вопрос №${th.num}</span>
            <span class="okr-ref-item-q">${escapeHtml(th.q)}</span>
          </summary>
          <div class="okr-ref-item-body">
            <div class="okr-ref-points">
              <strong>Обязательные пункты для полного балла:</strong>
              <ul>
                ${th.criteria.map((c) => `<li>${escapeHtml(c.label)}</li>`).join("")}
              </ul>
            </div>
            <div class="okr-model-box">
              <strong>Эталонный ответ:</strong>
              <pre>${escapeHtml(th.modelAnswer)}</pre>
            </div>
          </div>
        </details>
      `
    ).join("");
  }

  if (el.okrTheoryRefCard) {
    el.okrTheoryRefCard.addEventListener("toggle", () => {
      const pill = el.okrTheoryRefCard.querySelector(".okr-ref-toggle-pill");
      if (pill) pill.textContent = el.okrTheoryRefCard.open ? "Свернуть" : "Открыть";
    });
  }

  function isAiReady() {
    return Boolean(GRADER_ENDPOINT);
  }

  // ==================== SUB-VIEW SWITCHING ====================
  function showOkrSubView(sub) {
    el.okrIntro.classList.toggle("hidden", sub !== "intro");
    el.okrWork.classList.toggle("hidden", sub !== "work");
    el.okrResult.classList.toggle("hidden", sub !== "result");
    if (sub !== "work") stopTimer();
    if (sub === "intro") renderIntro();
    if (sub === "work") renderWork();
    if (sub === "result") renderResult();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  async function refreshServerAccessConfig() {
    try {
      const resp = await fetch(GRADER_ENDPOINT + "/config", { method: "GET" });
      if (!resp.ok) return;
      const data = await resp.json();
      serverAccessCfg = {
        passwordRequired: Boolean(data.passwordRequired),
        aiPaused: Boolean(data.aiPaused)
      };
      if (el.okrPasswordBlock) {
        el.okrPasswordBlock.classList.toggle("hidden", !serverAccessCfg.passwordRequired);
      }
    } catch {
      // Fail open to offline mode if worker is unreachable
    }
  }

  // ==================== INTRO ====================
  function renderIntro() {
    if (el.okrStudentName) el.okrStudentName.value = clientMeta.studentName || "";
    if (el.okrAccessPassword) el.okrAccessPassword.value = clientMeta.accessPassword || "";
    if (el.okrPasswordBlock) el.okrPasswordBlock.classList.toggle("hidden", !serverAccessCfg.passwordRequired);
    if (el.okrPasswordError) el.okrPasswordError.classList.add("hidden");
    refreshServerAccessConfig();

    el.okrTheorySelect.value = okrState.theoryChoice || "random";
    el.okrTimerPresets.querySelectorAll(".chip").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.timer) === Number(okrState.timerMinutes || 0));
    });

    const allQs = (window.QuizApp && window.QuizApp.getAllQuestions()) || [];
    const totalTests = allQs.filter((q) => q.type === "single" || q.type === "multi").length;
    const remTheory = Math.max(0, THEORY_BANK.length - okrState.masteredTheoryIds.length);
    const remTests = Math.max(0, totalTests - okrState.masteredTestIds.length);
    const remTasks = Math.max(0, TASK_BANK.length - okrState.masteredTaskIds.length);
    const hasAnyMastered =
      okrState.masteredTheoryIds.length > 0 ||
      okrState.masteredTestIds.length > 0 ||
      okrState.masteredTaskIds.length > 0;

    if (el.chkOkrNoRepeats) el.chkOkrNoRepeats.checked = Boolean(okrState.noRepeats);
    if (el.okrNoRepeatsMeta) {
      el.okrNoRepeatsMeta.textContent = okrState.noRepeats
        ? `Осталось не освоенных: теория ${remTheory}/${THEORY_BANK.length} · тест ${remTests}/${totalTests} · задачи ${remTasks}/${TASK_BANK.length}`
        : "Успешно сданные вопросы теории (≥2 б.), теста и задачи (≥1,5 б.) больше не повторяются; ошибочные возвращаются";
    }
    if (el.okrResetRepeatsRow) {
      el.okrResetRepeatsRow.classList.toggle("hidden", !hasAnyMastered);
    }

    if (okrState.active) {
      const answeredTests = okrState.active.tests.filter((t) => t.selectedIndices.length > 0).length;
      const w = countWords(okrState.active.theoryAnswer);
      el.okrResumeMeta.textContent = `Теория: ${w} сл. · Тест: ${answeredTests}/6 · Задач: ${okrState.active.tasks.length}`;
      el.okrResumeBanner.classList.remove("hidden");
    } else {
      el.okrResumeBanner.classList.add("hidden");
    }

    el.okrHistoryMeta.textContent = `Пройдено вариантов: ${okrState.history.length}`;
    el.btnClearOkrHistory.classList.toggle("hidden", okrState.history.length === 0);

    if (!okrState.history.length) {
      el.okrHistoryList.innerHTML = `<p class="muted">Ещё нет пройденных вариантов ОКР. Нажмите «Начать новый вариант ОКР».</p>`;
    } else {
      el.okrHistoryList.innerHTML = okrState.history
        .map((h) => {
          const pillCls = h.grade >= 8 ? "ok" : h.grade >= 5 ? "unseen" : "err";
          const canOpen = Boolean(h.snapshot);
          return `
            <div class="history-row">
              <div>
                <strong>${escapeHtml(formatDate(h.finishedAt))}</strong>
                <div class="muted">Теория №${h.theoryNum}: ${h.theoryPts.toFixed(1)}/3 · Тест: ${h.testPts.toFixed(1)}/3 · Задачи: ${h.tasksPts.toFixed(1)}/4 · ${escapeHtml(formatDuration(h.durationMs))}</div>
              </div>
              <div class="btn-group">
                <span class="status-pill ${pillCls}">Оценка: ${h.grade} / 10</span>
                ${canOpen ? `<button type="button" class="btn btn-ghost btn-sm" data-open-okr-id="${escapeHtml(h.id)}">Разбор →</button>` : ""}
              </div>
            </div>
          `;
        })
        .join("");
    }
  }

  // ==================== VARIANT GENERATOR ====================
  function buildTestItem(question) {
    const indexed = question.options.map((text, origIdx) => ({ text, origIdx }));
    const shuffled = shuffle(indexed);
    const correctOrig = new Set(Array.isArray(question.answer) ? question.answer : [question.answer]);
    const correctIndices = [];
    shuffled.forEach((o, i) => {
      if (correctOrig.has(o.origIdx)) correctIndices.push(i);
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
      selectedIndices: []
    };
  }

  function pickTwoDistinctTasks(noRepeats) {
    const masteredSet = new Set(okrState.masteredTaskIds || []);
    let primary = noRepeats ? TASK_BANK.filter((t) => !masteredSet.has(t.id)) : TASK_BANK.slice();
    let fallback = noRepeats ? TASK_BANK.filter((t) => masteredSet.has(t.id)) : [];
    primary = shuffle(primary);
    fallback = shuffle(fallback);
    const ordered = primary.concat(fallback);
    if (ordered.length < 2) return ordered;
    const first = ordered[0];
    // Prefer second task from primary pool with different tag, then any primary, then fallback
    const diffPrimary = primary.find((t) => t.id !== first.id && t.tag !== first.tag);
    if (diffPrimary) return [first, diffPrimary];
    const anyPrimary = primary.find((t) => t.id !== first.id);
    if (anyPrimary) return [first, anyPrimary];
    const diffAny = ordered.find((t) => t.id !== first.id && t.tag !== first.tag);
    return [first, diffAny || ordered[1]];
  }

  async function startNewOkrVariant() {
    if (el.okrPasswordError) el.okrPasswordError.classList.add("hidden");
    if (serverAccessCfg.passwordRequired) {
      const pass = (el.okrAccessPassword ? el.okrAccessPassword.value : clientMeta.accessPassword || "").trim();
      clientMeta.accessPassword = pass;
      saveClientMeta();
      if (!pass) {
        if (el.okrPasswordError) {
          el.okrPasswordError.textContent = "Введите код доступа, чтобы начать ОКР.";
          el.okrPasswordError.classList.remove("hidden");
        }
        return;
      }
      try {
        const resp = await fetch(GRADER_ENDPOINT + "/verify-password", {
          method: "POST",
          headers: { "X-Access-Password": pass }
        });
        if (!resp.ok) {
          if (el.okrPasswordError) {
            el.okrPasswordError.textContent = "Неверный код доступа.";
            el.okrPasswordError.classList.remove("hidden");
          }
          return;
        }
      } catch {
        // Proceed if server is unreachable
      }
    }

    if (el.okrTheoryRefCard) el.okrTheoryRefCard.open = false;
    const noRepeats = Boolean(okrState.noRepeats);

    let chosenTheory;
    if (okrState.theoryChoice && okrState.theoryChoice !== "random") {
      chosenTheory = THEORY_BANK.find((t) => t.id === okrState.theoryChoice) || THEORY_BANK[0];
    } else {
      const mSet = new Set(okrState.masteredTheoryIds || []);
      const availTheory = noRepeats ? THEORY_BANK.filter((t) => !mSet.has(t.id)) : THEORY_BANK;
      const poolT = availTheory.length > 0 ? availTheory : THEORY_BANK;
      chosenTheory = poolT[Math.floor(Math.random() * poolT.length)];
    }

    const allQs = (window.QuizApp && window.QuizApp.getAllQuestions()) || [];
    const theoryPool = allQs.filter((q) => q.type === "single" || q.type === "multi");
    let chosenTestsRaw;
    if (noRepeats) {
      const mTestSet = new Set(okrState.masteredTestIds || []);
      const fresh = shuffle(theoryPool.filter((q) => !mTestSet.has(q.id)));
      const rest = shuffle(theoryPool.filter((q) => mTestSet.has(q.id)));
      chosenTestsRaw = fresh.concat(rest).slice(0, 6);
    } else {
      chosenTestsRaw = shuffle(theoryPool).slice(0, 6);
    }
    const chosenTests = chosenTestsRaw.map(buildTestItem);

    const chosenTasks = pickTwoDistinctTasks(noRepeats).map((task) => ({
      id: task.id,
      tag: task.tag,
      title: task.title,
      condition: task.condition,
      steps: task.steps.map((s) => ({
        ...s,
        userFormula: "",
        userValue: ""
      }))
    }));

    const timerMins = Number(okrState.timerMinutes) || 0;
    okrState.active = {
      id: "okr_" + Date.now(),
      startedMs: Date.now(),
      timerMinutes: timerMins,
      deadlineMs: timerMins > 0 ? Date.now() + timerMins * 60 * 1000 : null,
      theoryId: chosenTheory.id,
      theoryAnswer: "",
      tests: chosenTests,
      tasks: chosenTasks
    };
    saveOkrState();
    showOkrSubView("work");
  }

  // ==================== TIMER ====================
  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function startTimer() {
    stopTimer();
    const active = okrState.active;
    if (!active || !active.deadlineMs) {
      el.okrTimerDisplay.classList.add("hidden");
      return;
    }
    el.okrTimerDisplay.classList.remove("hidden");
    const tick = () => {
      if (!okrState.active || !okrState.active.deadlineMs) {
        stopTimer();
        return;
      }
      const leftMs = okrState.active.deadlineMs - Date.now();
      if (leftMs <= 0) {
        el.okrTimerDisplay.textContent = "00:00 (время вышло)";
        stopTimer();
        return;
      }
      const totalSec = Math.ceil(leftMs / 1000);
      const m = Math.floor(totalSec / 60);
      const s = totalSec % 60;
      el.okrTimerDisplay.textContent = `${m < 10 ? "0" : ""}${m}:${s < 10 ? "0" : ""}${s}`;
    };
    tick();
    timerInterval = setInterval(tick, 1000);
  }

  // ==================== WORK VIEW ====================
  function updateWordBar(text, minWords) {
    const words = countWords(text);
    const chars = String(text || "").trim().length;
    el.okrWordCount.textContent = `Слов: ${words} · Символов: ${chars}`;
    el.okrVolumeBadge.classList.remove("ok", "err", "unseen");
    if (words >= minWords) {
      el.okrVolumeBadge.classList.add("ok");
      el.okrVolumeBadge.textContent = `Достаточный объём (≥ ${minWords} слов)`;
    } else if (words >= 25) {
      el.okrVolumeBadge.classList.add("unseen");
      el.okrVolumeBadge.textContent = `Кратковато (рекомендуется от ${minWords} слов)`;
    } else {
      el.okrVolumeBadge.classList.add("err");
      el.okrVolumeBadge.textContent = `Слишком мало — отписка (нужно от ${minWords} слов)`;
    }
  }

  function updateTestProgress() {
    if (!okrState.active) return;
    const count = okrState.active.tests.filter((t) => t.selectedIndices.length > 0).length;
    el.okrTestProgress.textContent = `Отвечено: ${count} / ${okrState.active.tests.length}`;
  }

  function renderWork() {
    const active = okrState.active;
    if (!active) {
      showOkrSubView("intro");
      return;
    }

    if (el.okrGradingBanner) el.okrGradingBanner.classList.add("hidden");
    el.btnSubmitOkr.disabled = false;
    el.btnSubmitOkr.textContent = "Сдать ОКР на проверку";

    const theory = THEORY_BANK.find((t) => t.id === active.theoryId) || THEORY_BANK[0];
    el.okrTheoryTitle.textContent = `Вопрос №${theory.num} из перечня к ОКР`;
    el.okrTheoryQuestion.textContent = theory.q;
    el.okrTheoryInput.value = active.theoryAnswer || "";
    updateWordBar(active.theoryAnswer || "", theory.minWords || 50);

    const topicMap = (window.QuizApp && window.QuizApp.getTopicMap()) || new Map();
    el.okrTestList.innerHTML = active.tests
      .map((item, qIdx) => {
        const topic = topicMap.get(item.topic);
        const typeLabel = item.type === "multi" ? "Несколько вариантов" : "Один вариант";
        const selSet = new Set(item.selectedIndices);
        return `
          <div class="okr-test-item" data-okr-q="${qIdx}">
            <div class="question-tags" style="margin-bottom:4px">
              <span class="topic-tag">Тест ${qIdx + 1} · ${escapeHtml(topic ? topic.code : "Тема " + item.topic)}</span>
              <span class="type-tag">${typeLabel}</span>
            </div>
            <div class="okr-test-q">${escapeHtml(item.q)}</div>
            <div class="options-list">
              ${item.options
                .map((optText, optIdx) => {
                  const isSel = selSet.has(optIdx);
                  const cls = ["option-btn"];
                  if (item.type === "multi") cls.push("is-multi");
                  if (isSel) cls.push("selected");
                  const marker = isSel && item.type === "multi" ? "✓" : String(optIdx + 1);
                  return `
                    <button type="button" class="${cls.join(" ")}" data-okr-q="${qIdx}" data-okr-opt="${optIdx}">
                      <span class="option-marker">${marker}</span>
                      <span class="option-label">${escapeHtml(optText)}</span>
                    </button>
                  `;
                })
                .join("")}
            </div>
          </div>
        `;
      })
      .join("");
    updateTestProgress();

    el.okrTasksList.innerHTML = active.tasks
      .map((task, tIdx) => {
        return `
          <div class="okr-task-card">
            <span class="topic-tag">Задача ${tIdx + 1} · ${escapeHtml(task.tag)}</span>
            <h3 class="okr-task-title">${escapeHtml(task.title)}</h3>
            <p class="okr-task-cond">${escapeHtml(task.condition)}</p>
            <div class="okr-steps-wrap">
              ${task.steps
                .map((step, sIdx) => {
                  return `
                    <div class="okr-step-row">
                      <span class="okr-step-label">${sIdx + 1}. ${escapeHtml(step.label)}</span>
                      <div class="okr-step-inputs">
                        <div class="okr-field">
                          <label for="okr_f_${tIdx}_${sIdx}">Формула и подстановка цифр (любые понятные обозначения)</label>
                          <input
                            type="text"
                            id="okr_f_${tIdx}_${sIdx}"
                            class="okr-input"
                            data-task-idx="${tIdx}"
                            data-step-idx="${sIdx}"
                            data-field="userFormula"
                            value="${escapeHtml(step.userFormula || "")}"
                            placeholder="Например: Z = 600 * 40 = 24000"
                          />
                        </div>
                        <div class="okr-field">
                          <label for="okr_v_${tIdx}_${sIdx}">Итоговый результат</label>
                          <div class="okr-num-wrap">
                            <input
                              type="text"
                              id="okr_v_${tIdx}_${sIdx}"
                              class="okr-input"
                              inputmode="decimal"
                              data-task-idx="${tIdx}"
                              data-step-idx="${sIdx}"
                              data-field="userValue"
                              value="${escapeHtml(step.userValue || "")}"
                              placeholder="Число"
                            />
                            ${step.unit ? `<span class="okr-unit">${escapeHtml(step.unit)}</span>` : ""}
                          </div>
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>
          </div>
        `;
      })
      .join("");

    startTimer();
  }

  // ==================== OFFLINE GRADING ENGINE ====================
  function evaluateTheoryOffline(theory, rawText) {
    const text = String(rawText || "").trim();
    const norm = text.toLowerCase().replace(/ё/g, "е");
    const words = countWords(text);
    const minWords = theory.minWords || 50;

    let volumeMult = 1.0;
    let volumeStatus = "ok";
    let volumeText = `Полный объём (${words} слов)`;
    if (words < 10) {
      volumeMult = 0.0;
      volumeStatus = "err";
      volumeText = `Отсутствует развёрнутый ответ (${words} слов)`;
    } else if (words < 25) {
      volumeMult = 0.35;
      volumeStatus = "err";
      volumeText = `Слишком коротко / отписка (${words} слов — штраф к баллу)`;
    } else if (words < minWords) {
      volumeMult = 0.75;
      volumeStatus = "partial";
      volumeText = `Кратковато (${words} из рекомендуемых ${minWords} слов)`;
    }

    const rubricResults = theory.criteria.map((c) => {
      const matched = words >= 8 && c.patterns.some((pat) => norm.includes(pat.toLowerCase().replace(/ё/g, "е")));
      return {
        label: c.label,
        autoMatched: matched,
        checked: matched
      };
    });

    return {
      theory,
      text,
      words,
      minWords,
      volumeMult,
      volumeStatus,
      volumeText,
      rubricResults,
      aiComment: "",
      injectionDetected: false,
      aiScoreOverride: null
    };
  }

  function calcTheoryPoints(thEval) {
    if (thEval.injectionDetected) return 0;
    if (typeof thEval.aiScoreOverride === "number") {
      return Math.max(0, Math.min(3, Math.round(thEval.aiScoreOverride * 100) / 100));
    }
    const total = thEval.rubricResults.length || 1;
    const hits = thEval.rubricResults.filter((r) => r.checked).length;
    const raw = 3.0 * (hits / total) * thEval.volumeMult;
    return Math.round(raw * 100) / 100;
  }

  function parseNumericInput(str) {
    const cleaned = String(str || "")
      .replace(/\s+/g, "")
      .replace(/,/g, ".")
      .replace(/[^\d.\-]/g, "");
    if (!cleaned || cleaned === "-" || cleaned === ".") return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }

  function normalizeFormulaNumbers(str) {
    return String(str || "")
      .replace(/(\d)\s+(?=\d)/g, "$1")
      .replace(/,/g, ".")
      .toLowerCase();
  }

  function evaluateStepOffline(step) {
    const fRaw = String(step.userFormula || "").trim();
    const fNorm = normalizeFormulaNumbers(fRaw);
    const hasOperator = /[=+\-*/×÷·:]/.test(fRaw);
    const hasFormula = fRaw.length >= 4 && hasOperator;

    const matchedNums = [];
    (step.expectedNums || []).forEach((nStr) => {
      const token = String(nStr).replace(/,/g, ".");
      if (fNorm.includes(token)) matchedNums.push(token);
    });
    const allNumsInFormula = fNorm.match(/\d+(\.\d+)?/g) || [];
    const hasSubst = matchedNums.length >= 2 || (matchedNums.length >= 1 && allNumsInFormula.length >= 2);

    const parsedVal = parseNumericInput(step.userValue);
    let hasCorrectResult = false;
    if (parsedVal !== null) {
      const tol = Math.max(0.05, Math.abs(step.answer) * 0.005);
      hasCorrectResult = Math.abs(parsedVal - step.answer) <= tol;
    }

    let stepScore = 0;
    if (hasFormula) stepScore += 0.25;
    if (hasSubst) stepScore += 0.25;
    if (hasCorrectResult) stepScore += 0.50;

    return {
      ...step,
      hasFormula,
      hasSubst,
      hasCorrectResult,
      parsedVal,
      stepScore,
      aiComment: ""
    };
  }

  async function callRemoteGrader(theoryObj, studentTheory, tasks) {
    const reqHeaders = { "Content-Type": "application/json" };
    if (clientMeta.accessPassword) reqHeaders["X-Access-Password"] = clientMeta.accessPassword;
    const resp = await fetch(GRADER_ENDPOINT, {
      method: "POST",
      headers: reqHeaders,
      body: JSON.stringify({
        meta: {
          clientId: clientMeta.clientId,
          studentName: clientMeta.studentName || ""
        },
        theory: {
          num: theoryObj.num,
          q: theoryObj.q,
          criteria: theoryObj.criteria.map((c) => c.label),
          modelAnswer: theoryObj.modelAnswer,
          studentAnswer: String(studentTheory || "").trim().slice(0, 3500)
        },
        tasks: tasks.map((t) => ({
          condition: t.condition,
          steps: t.steps.map((s) => ({
            label: s.label,
            unit: s.unit || "",
            formula: s.formula,
            answer: s.answer,
            userFormula: String(s.userFormula || "").slice(0, 260),
            userValue: String(s.userValue || "").slice(0, 60)
          }))
        }))
      })
    });
    if (!resp.ok) {
      const errTxt = await resp.text().catch(() => "");
      throw new Error(`HTTP ${resp.status}${errTxt ? ": " + errTxt.slice(0, 120) : ""}`);
    }
    return await resp.json();
  }

  async function evaluateOkrSubmission() {
    const active = okrState.active;
    if (!active || isGradingNow) return;
    isGradingNow = true;

    const theoryObj = THEORY_BANK.find((t) => t.id === active.theoryId) || THEORY_BANK[0];
    let theoryEval = evaluateTheoryOffline(theoryObj, active.theoryAnswer);

    const testEvals = active.tests.map((item) => {
      const isCorrect =
        item.selectedIndices.length === item.correctIndices.length &&
        item.correctIndices.every((v, i) => v === item.selectedIndices[i]);
      return { ...item, isCorrect };
    });
    const testCorrectCount = testEvals.filter((t) => t.isCorrect).length;
    const testPts = Math.round((testCorrectCount / Math.max(1, testEvals.length)) * 3.0 * 100) / 100;

    let taskEvals = active.tasks.map((task) => {
      const stepsEval = task.steps.map(evaluateStepOffline);
      const avg = stepsEval.reduce((acc, s) => acc + s.stepScore, 0) / Math.max(1, stepsEval.length);
      const taskPts = Math.round(avg * 2.0 * 100) / 100;
      return { ...task, steps: stepsEval, taskPts };
    });

    let gradedByAi = false;
    let aiWarning = "";

    const hasAnyWrittenWork =
      countWords(active.theoryAnswer) >= 3 ||
      active.tasks.some((t) => t.steps.some((s) => String(s.userFormula || "").trim() || String(s.userValue || "").trim()));

    if (isAiReady() && hasAnyWrittenWork) {
      el.btnSubmitOkr.disabled = true;
      el.btnSubmitOkr.textContent = "Проверяем ответы…";
      if (el.okrGradingBanner) {
        el.okrGradingBanner.textContent = "Идёт проверка теории и решений задач…";
        el.okrGradingBanner.classList.remove("hidden");
      }
      try {
        const aiRes = await callRemoteGrader(theoryObj, active.theoryAnswer, active.tasks);
        if (aiRes && aiRes.theory) {
          gradedByAi = true;
          theoryEval.injectionDetected = Boolean(aiRes.theory.injection_detected);
          theoryEval.aiComment = String(aiRes.theory.comment || "");
          if (typeof aiRes.theory.score === "number" && Number.isFinite(aiRes.theory.score)) {
            theoryEval.aiScoreOverride = Math.max(0, Math.min(3, aiRes.theory.score));
          }
          if (Array.isArray(aiRes.theory.rubric_hits)) {
            theoryEval.rubricResults.forEach((r, idx) => {
              if (typeof aiRes.theory.rubric_hits[idx] === "boolean") {
                r.autoMatched = aiRes.theory.rubric_hits[idx];
                r.checked = aiRes.theory.rubric_hits[idx];
              }
            });
          }
        }
        if (aiRes && Array.isArray(aiRes.tasks)) {
          aiRes.tasks.forEach((aiTask) => {
            const tIdx = Number(aiTask.task_index);
            const target = taskEvals[tIdx];
            if (!target || !Array.isArray(aiTask.steps)) return;
            aiTask.steps.forEach((aiStep) => {
              const sIdx = Number(aiStep.step_index);
              const st = target.steps[sIdx];
              if (!st) return;
              if (typeof aiStep.formula_ok === "boolean") st.hasFormula = aiStep.formula_ok;
              if (typeof aiStep.subst_ok === "boolean") st.hasSubst = aiStep.subst_ok;
              if (typeof aiStep.result_ok === "boolean") st.hasCorrectResult = aiStep.result_ok;
              st.aiComment = String(aiStep.comment || "");
              st.stepScore = (st.hasFormula ? 0.25 : 0) + (st.hasSubst ? 0.25 : 0) + (st.hasCorrectResult ? 0.5 : 0);
            });
            const avg = target.steps.reduce((acc, s) => acc + s.stepScore, 0) / Math.max(1, target.steps.length);
            target.taskPts = Math.round(avg * 2.0 * 100) / 100;
          });
        }
      } catch {
        aiWarning = "Автоматическая проверка временно недоступна — выполнена базовая проверка по рубрике.";
      }
    }

    const tasksPts = Math.round(taskEvals.reduce((acc, t) => acc + t.taskPts, 0) * 100) / 100;
    const durationMs = Math.max(1000, Date.now() - (active.startedMs || Date.now()));
    const theoryPts = calcTheoryPoints(theoryEval);
    const totalPts = Math.min(10, Math.round((theoryPts + testPts + tasksPts) * 100) / 100);
    const grade = Math.max(1, Math.min(10, Math.round(totalPts)));

    const historyId = active.id;
    lastOkrResult = {
      id: historyId,
      finishedAt: new Date().toISOString(),
      durationMs,
      gradedByAi,
      aiWarning,
      theoryEval,
      testEvals,
      testCorrectCount,
      testPts,
      taskEvals,
      tasksPts,
      theoryPts,
      totalPts,
      grade
    };

    // Update OKR no-repeats mastery pools (good answers excluded next time, weak/wrong stay in pool)
    const mTheory = new Set(okrState.masteredTheoryIds || []);
    if (theoryPts >= 2.0) mTheory.add(theoryObj.id);
    else mTheory.delete(theoryObj.id);
    okrState.masteredTheoryIds = Array.from(mTheory);

    const mTests = new Set(okrState.masteredTestIds || []);
    testEvals.forEach((it) => {
      if (it.isCorrect) mTests.add(it.id);
      else mTests.delete(it.id);
    });
    okrState.masteredTestIds = Array.from(mTests);

    const mTasks = new Set(okrState.masteredTaskIds || []);
    taskEvals.forEach((t) => {
      if (t.taskPts >= 1.5) mTasks.add(t.id);
      else mTasks.delete(t.id);
    });
    okrState.masteredTaskIds = Array.from(mTasks);

    okrState.history.unshift({
      id: historyId,
      finishedAt: lastOkrResult.finishedAt,
      durationMs,
      gradedByAi,
      theoryNum: theoryObj.num,
      theoryPts,
      testPts,
      tasksPts,
      totalPts,
      grade,
      snapshot: JSON.parse(JSON.stringify(lastOkrResult))
    });
    if (okrState.history.length > 20) okrState.history.length = 20;

    okrState.active = null;
    isGradingNow = false;
    saveOkrState();
    showOkrSubView("result");
  }

  function recalcResultAfterRubricToggle() {
    if (!lastOkrResult) return;
    lastOkrResult.theoryEval.aiScoreOverride = null;
    lastOkrResult.theoryPts = calcTheoryPoints(lastOkrResult.theoryEval);
    lastOkrResult.totalPts = Math.min(
      10,
      Math.round((lastOkrResult.theoryPts + lastOkrResult.testPts + lastOkrResult.tasksPts) * 100) / 100
    );
    lastOkrResult.grade = Math.max(1, Math.min(10, Math.round(lastOkrResult.totalPts)));

    // Sync mastery status for this theory question
    const mTheory = new Set(okrState.masteredTheoryIds || []);
    if (lastOkrResult.theoryPts >= 2.0) mTheory.add(lastOkrResult.theoryEval.theory.id);
    else mTheory.delete(lastOkrResult.theoryEval.theory.id);
    okrState.masteredTheoryIds = Array.from(mTheory);

    const hist = okrState.history.find((h) => h.id === lastOkrResult.id);
    if (hist) {
      hist.theoryPts = lastOkrResult.theoryPts;
      hist.totalPts = lastOkrResult.totalPts;
      hist.grade = lastOkrResult.grade;
      hist.snapshot = JSON.parse(JSON.stringify(lastOkrResult));
      saveOkrState();
    }
    renderResultScoresOnly();
  }

  function renderResultScoresOnly() {
    const r = lastOkrResult;
    if (!r) return;
    el.okrGradeNum.textContent = String(r.grade);
    el.okrGradeRaw.textContent = `${r.totalPts.toFixed(1).replace(".", ",")} / 10 б.`;
    el.okrGradeRing.classList.remove("good", "mid", "low");
    if (r.grade >= 8) el.okrGradeRing.classList.add("good");
    else if (r.grade >= 5) el.okrGradeRing.classList.add("mid");
    else el.okrGradeRing.classList.add("low");

    if (r.grade >= 9) el.okrResultHeadline.textContent = "Отлично — к ОКР готов!";
    else if (r.grade >= 7) el.okrResultHeadline.textContent = "Хорошая работа";
    else if (r.grade >= 4) el.okrResultHeadline.textContent = "Зачёт, но есть пробелы";
    else el.okrResultHeadline.textContent = "Нужно подтянуть теорию и задачи";

    const modeTag = r.finishedAt ? formatDate(r.finishedAt) : "Проверка завершена";
    el.okrResultBreakdown.textContent =
      `${modeTag} · Теория: ${r.theoryPts.toFixed(1)} / 3 · Тест: ${r.testPts.toFixed(1)} / 3 (${r.testCorrectCount}/6) · Задачи: ${r.tasksPts.toFixed(1)} / 4 · Время: ${formatDuration(r.durationMs)}`;
    el.okrResTheoryScore.textContent = `${r.theoryPts.toFixed(1)} / 3 б.`;
    el.okrResTestScore.textContent = `${r.testPts.toFixed(1)} / 3 б.`;
    el.okrResTasksScore.textContent = `${r.tasksPts.toFixed(1)} / 4 б.`;
  }

  function renderResult() {
    const r = lastOkrResult;
    if (!r) {
      showOkrSubView("intro");
      return;
    }

    renderResultScoresOnly();

    const te = r.theoryEval;
    el.okrResTheoryMeta.textContent = `Вопрос №${te.theory.num} · ${te.volumeText}`;
    const warnHtml = r.aiWarning ? `<div class="alert-box">${escapeHtml(r.aiWarning)}</div>` : "";
    const aiCommentHtml = te.aiComment
      ? `<div class="okr-ai-comment ${te.injectionDetected ? "danger" : ""}"><strong>Комментарий проверки:</strong> ${escapeHtml(te.aiComment)}</div>`
      : "";

    el.okrResTheoryBody.innerHTML = `
      ${warnHtml}
      ${aiCommentHtml}
      <p class="okr-theory-question">${escapeHtml(te.theory.q)}</p>
      <div class="okr-user-answer"><strong>Ваш ответ (${te.words} слов):</strong>\n${escapeHtml(te.text || "— (не заполнено)")}</div>
      <p class="muted" style="margin-bottom:8px">
        <strong>Проверка по смысловым пунктам:</strong> если вы раскрыли пункт другими словами — можно скорректировать галочки, оценка пересчитается.
      </p>
      <div class="okr-rubric-list">
        ${te.rubricResults
          .map(
            (rub, idx) => `
          <label class="okr-rubric-item ${rub.checked ? "hit" : "miss"}">
            <input type="checkbox" data-rubric-idx="${idx}" ${rub.checked ? "checked" : ""} />
            <span>${escapeHtml(rub.label)}</span>
          </label>
        `
          )
          .join("")}
      </div>
      <div class="okr-model-box">
        <strong>Эталонный ответ для ОКР:</strong>
        <pre>${escapeHtml(te.theory.modelAnswer)}</pre>
      </div>
    `;

    const topicMap = (window.QuizApp && window.QuizApp.getTopicMap()) || new Map();
    el.okrResTestBody.innerHTML = r.testEvals
      .map((it, idx) => {
        const topic = topicMap.get(it.topic);
        const userAns = it.selectedIndices.map((i) => it.options[i]).join("; ");
        const rightAns = it.correctIndices.map((i) => it.options[i]).join("; ");
        return `
          <div class="review-item ${it.isCorrect ? "is-ok" : "is-err"}">
            <div class="review-head">
              <span class="tiny-badge">Тест ${idx + 1} · ${escapeHtml(topic ? topic.code : "Тема " + it.topic)}</span>
              <span class="status-pill ${it.isCorrect ? "ok" : "err"}">${it.isCorrect ? "Верно (+0,5 б.)" : "Ошибка (0 б.)"}</span>
            </div>
            <p class="review-q">${escapeHtml(it.q)}</p>
            <div class="review-answers">
              <div><strong>Ваш ответ:</strong> <span class="${it.isCorrect ? "text-success" : "text-danger"}">${escapeHtml(userAns || "— (не выбран)")}</span></div>
              ${!it.isCorrect ? `<div><strong>Правильный ответ:</strong> <span class="text-success">${escapeHtml(rightAns)}</span></div>` : ""}
            </div>
            <p class="review-explain">${escapeHtml(it.explain)}</p>
          </div>
        `;
      })
      .join("");

    el.okrResTasksBody.innerHTML = r.taskEvals
      .map((task, tIdx) => {
        return `
          <div class="okr-task-card">
            <div class="review-head">
              <span class="topic-tag">Задача ${tIdx + 1} · ${escapeHtml(task.tag)}</span>
              <span class="meta-pill">${task.taskPts.toFixed(2)} / 2 б.</span>
            </div>
            <h3 class="okr-task-title">${escapeHtml(task.title)}</h3>
            <p class="okr-task-cond">${escapeHtml(task.condition)}</p>
            ${task.steps
              .map((s, sIdx) => {
                const cls = s.stepScore >= 0.99 ? "ok" : s.stepScore > 0 ? "partial" : "err";
                return `
                  <div class="okr-step-res ${cls}">
                    <strong>${sIdx + 1}. ${escapeHtml(s.label)}</strong>
                    <div class="okr-criteria-pills">
                      <span class="status-pill ${s.hasFormula ? "ok" : "err"}">${s.hasFormula ? "✓ Формула" : "✕ Нет формулы"}</span>
                      <span class="status-pill ${s.hasSubst ? "ok" : "err"}">${s.hasSubst ? "✓ Подстановка цифр" : "✕ Нет подстановки цифр"}</span>
                      <span class="status-pill ${s.hasCorrectResult ? "ok" : "err"}">${s.hasCorrectResult ? "✓ Верный результат" : "✕ Неверный результат"}</span>
                    </div>
                    <div style="font-size:0.86rem; margin-bottom:4px">
                      <strong>Ваша запись:</strong> ${escapeHtml(s.userFormula || "—")} · <strong>Ответ:</strong> ${escapeHtml(s.userValue || "—")} ${escapeHtml(s.unit || "")}
                    </div>
                    ${s.aiComment ? `<div style="font-size:0.85rem; margin:6px 0; color:var(--primary)"><strong>Комментарий:</strong> ${escapeHtml(s.aiComment)}</div>` : ""}
                    <div class="okr-ref-solution">
                      <div><strong>Эталонная формула (обозначения могут быть своими):</strong> ${escapeHtml(s.formula)}</div>
                      <div><strong>Подстановка и ответ:</strong> ${escapeHtml(s.subst)} (итог: <strong>${escapeHtml(formatNumber(s.answer))} ${escapeHtml(s.unit || "")}</strong>)</div>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
        `;
      })
      .join("");
  }

  // ==================== EVENTS ====================
  document.addEventListener("app:viewchange", (e) => {
    if (e.detail && e.detail.view === "okr") {
      if (okrState.active && !el.okrWork.classList.contains("hidden")) {
        renderWork();
      } else if (lastOkrResult && !el.okrResult.classList.contains("hidden")) {
        renderResult();
      } else {
        showOkrSubView("intro");
      }
    } else {
      stopTimer();
    }
  });

  if (el.okrStudentName) {
    el.okrStudentName.addEventListener("input", () => {
      clientMeta.studentName = el.okrStudentName.value.trim().slice(0, 40);
      saveClientMeta();
    });
  }
  if (el.okrAccessPassword) {
    el.okrAccessPassword.addEventListener("input", () => {
      clientMeta.accessPassword = el.okrAccessPassword.value.trim();
      saveClientMeta();
    });
  }

  el.okrTheorySelect.addEventListener("change", () => {
    okrState.theoryChoice = el.okrTheorySelect.value;
    saveOkrState();
  });

  el.okrTimerPresets.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-timer]");
    if (!btn) return;
    okrState.timerMinutes = Number(btn.dataset.timer) || 0;
    saveOkrState();
    renderIntro();
  });

  if (el.chkOkrNoRepeats) {
    el.chkOkrNoRepeats.addEventListener("change", () => {
      okrState.noRepeats = el.chkOkrNoRepeats.checked;
      saveOkrState();
      renderIntro();
    });
  }

  if (el.btnResetOkrRepeats) {
    el.btnResetOkrRepeats.addEventListener("click", () => {
      const openModal = window.QuizApp && window.QuizApp.openConfirmModal;
      const doReset = () => {
        okrState.masteredTheoryIds = [];
        okrState.masteredTestIds = [];
        okrState.masteredTaskIds = [];
        saveOkrState();
        renderIntro();
      };
      if (openModal) {
        openModal(
          "Сбросить освоенные вопросы ОКР?",
          "Все 10 вопросов теории, тестовые вопросы и 20 задач снова начнут выпадать в режиме «Без повторов в ОКР».",
          "Сбросить",
          doReset
        );
      } else {
        doReset();
      }
    });
  }

  el.okrHistoryList.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-open-okr-id]");
    if (!btn) return;
    const id = btn.dataset.openOkrId;
    const entry = okrState.history.find((h) => h.id === id);
    if (!entry || !entry.snapshot) return;
    lastOkrResult = JSON.parse(JSON.stringify(entry.snapshot));
    showOkrSubView("result");
  });

  el.btnStartOkr.addEventListener("click", startNewOkrVariant);
  el.btnOkrNewVariant.addEventListener("click", startNewOkrVariant);
  el.btnOkrBackIntro.addEventListener("click", () => showOkrSubView("intro"));
  el.btnOkrResume.addEventListener("click", () => {
    if (okrState.active) showOkrSubView("work");
  });
  el.btnOkrDiscard.addEventListener("click", () => {
    okrState.active = null;
    saveOkrState();
    renderIntro();
  });
  el.btnOkrExit.addEventListener("click", () => {
    stopTimer();
    showOkrSubView("intro");
  });

  el.btnClearOkrHistory.addEventListener("click", () => {
    const openModal = window.QuizApp && window.QuizApp.openConfirmModal;
    if (openModal) {
      openModal(
        "Очистить историю ОКР?",
        "Все сохранённые результаты попыток имитации ОКР будут удалены.",
        "Очистить",
        () => {
          okrState.history = [];
          saveOkrState();
          renderIntro();
        }
      );
    }
  });

  el.okrTheoryInput.addEventListener("input", () => {
    if (!okrState.active) return;
    okrState.active.theoryAnswer = el.okrTheoryInput.value;
    saveOkrState();
    const theory = THEORY_BANK.find((t) => t.id === okrState.active.theoryId) || THEORY_BANK[0];
    updateWordBar(okrState.active.theoryAnswer, theory.minWords || 50);
  });

  el.okrTestList.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-okr-q]");
    if (!btn || !okrState.active) return;
    const qIdx = Number(btn.dataset.okrQ);
    const optIdx = Number(btn.dataset.okrOpt);
    const item = okrState.active.tests[qIdx];
    if (!item) return;

    if (item.type === "multi") {
      const pos = item.selectedIndices.indexOf(optIdx);
      if (pos >= 0) item.selectedIndices.splice(pos, 1);
      else item.selectedIndices.push(optIdx);
      item.selectedIndices.sort((a, b) => a - b);
    } else {
      item.selectedIndices = [optIdx];
    }
    saveOkrState();

    const card = el.okrTestList.querySelector(`.okr-test-item[data-okr-q="${qIdx}"]`);
    if (card) {
      const selSet = new Set(item.selectedIndices);
      card.querySelectorAll("button[data-okr-opt]").forEach((b) => {
        const oi = Number(b.dataset.okrOpt);
        const isSel = selSet.has(oi);
        b.classList.toggle("selected", isSel);
        const m = b.querySelector(".option-marker");
        if (m) m.textContent = isSel && item.type === "multi" ? "✓" : String(oi + 1);
      });
    }
    updateTestProgress();
  });

  el.okrTasksList.addEventListener("input", (e) => {
    const inp = e.target.closest("input[data-task-idx]");
    if (!inp || !okrState.active) return;
    const tIdx = Number(inp.dataset.taskIdx);
    const sIdx = Number(inp.dataset.stepIdx);
    const field = inp.dataset.field;
    const step = okrState.active.tasks[tIdx] && okrState.active.tasks[tIdx].steps[sIdx];
    if (!step) return;
    step[field] = inp.value;
    saveOkrState();
  });

  el.btnSubmitOkr.addEventListener("click", () => {
    if (!okrState.active || isGradingNow) return;
    const words = countWords(okrState.active.theoryAnswer);
    const unansweredTests = okrState.active.tests.filter((t) => t.selectedIndices.length === 0).length;
    const emptySteps = okrState.active.tasks.reduce(
      (acc, task) => acc + task.steps.filter((s) => !String(s.userValue || "").trim()).length,
      0
    );

    if (words < 10 || unansweredTests > 0 || emptySteps > 0) {
      const parts = [];
      if (words < 10) parts.push("не написана теория");
      if (unansweredTests > 0) parts.push(`не отмечено тестовых вопросов: ${unansweredTests}`);
      if (emptySteps > 0) parts.push(`пустых ответов в задачах: ${emptySteps}`);
      const openModal = window.QuizApp && window.QuizApp.openConfirmModal;
      if (openModal) {
        openModal(
          "Сдать ОКР не полностью?",
          `Остались незаполненные части (${parts.join(", ")}). Всё равно завершить и проверить?`,
          "Сдать ОКР",
          () => {
            evaluateOkrSubmission();
          }
        );
        return;
      }
    }
    evaluateOkrSubmission();
  });

  el.okrResTheoryBody.addEventListener("change", (e) => {
    const cb = e.target.closest("input[data-rubric-idx]");
    if (!cb || !lastOkrResult) return;
    const idx = Number(cb.dataset.rubricIdx);
    const rub = lastOkrResult.theoryEval.rubricResults[idx];
    if (!rub) return;
    rub.checked = cb.checked;
    const labelEl = cb.closest(".okr-rubric-item");
    if (labelEl) {
      labelEl.classList.toggle("hit", rub.checked);
      labelEl.classList.toggle("miss", !rub.checked);
    }
    recalcResultAfterRubricToggle();
  });

  document.addEventListener("app:progressimported", () => {
    okrState = loadOkrState();
    clientMeta = loadClientMeta();
    lastOkrResult = null;
    renderIntro();
  });

  renderIntro();
})();
