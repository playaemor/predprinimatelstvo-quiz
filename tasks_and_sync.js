(() => {
  "use strict";

  const TASKS_CFG_KEY = "predpr_it_tasks_cfg_v1";
  const QUIZ_STORAGE_KEY = "predpr_it_quiz_state_v1";
  const OKR_STORAGE_KEY = "predpr_it_okr_state_v1";
  const OKR_CLIENT_KEY = "predpr_it_okr_client_v1";

  const EXAMPLES = window.TASK_EXAMPLES || [];
  const App = window.QuizApp;
  if (!App) return;

  const ALL_TOPICS = App.getTopics();
  const BANKS = App.getBanks();
  const CALC_TOPICS = ALL_TOPICS.filter((t) => (BANKS[t.id] || []).some((q) => q.type === "calc"));
  const ALL_CALC_QS = App.getAllQuestions().filter((q) => q.type === "calc");

  function loadTasksCfg() {
    try {
      const raw = localStorage.getItem(TASKS_CFG_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        return {
          selectedTopics: Array.isArray(p.selectedTopics) ? p.selectedTopics : CALC_TOPICS.map((t) => t.id),
          countMode: p.countMode || "10",
          customCount: Number(p.customCount) || 10,
          feedbackMode: p.feedbackMode === "end" ? "end" : "immediate",
          noRepeats: Boolean(p.noRepeats)
        };
      }
    } catch {}
    return {
      selectedTopics: CALC_TOPICS.map((t) => t.id),
      countMode: "10",
      customCount: 10,
      feedbackMode: "immediate",
      noRepeats: false
    };
  }

  let tCfg = loadTasksCfg();

  function saveTasksCfg() {
    try { localStorage.setItem(TASKS_CFG_KEY, JSON.stringify(tCfg)); } catch {}
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pluralTasks(n) {
    const m100 = n % 100;
    const m10 = n % 10;
    if (m100 >= 11 && m100 <= 14) return "задач";
    if (m10 === 1) return "задачу";
    if (m10 >= 2 && m10 <= 4) return "задачи";
    return "задач";
  }

  const el = {
    tasksMastered: document.getElementById("tasksMastered"),
    tasksWrong: document.getElementById("tasksWrong"),
    tasksTotal: document.getElementById("tasksTotal"),
    tasksTopicsMeta: document.getElementById("tasksTopicsMeta"),
    tasksTopicsList: document.getElementById("tasksTopicsList"),
    btnTasksSelectAll: document.getElementById("btnTasksSelectAll"),
    btnTasksDeselectAll: document.getElementById("btnTasksDeselectAll"),
    tasksCountPresets: document.getElementById("tasksCountPresets"),
    inputTasksCount: document.getElementById("inputTasksCount"),
    tasksPoolBadge: document.getElementById("tasksPoolBadge"),
    chkTasksNoRepeats: document.getElementById("chkTasksNoRepeats"),
    tasksAlert: document.getElementById("tasksAlert"),
    btnStartTasks: document.getElementById("btnStartTasks"),
    btnDrillTaskMistakes: document.getElementById("btnDrillTaskMistakes"),
    drillTaskMistakesCount: document.getElementById("drillTaskMistakesCount"),

    btnExpandAllExamples: document.getElementById("btnExpandAllExamples"),
    btnCollapseAllExamples: document.getElementById("btnCollapseAllExamples"),
    taskExamplesContainer: document.getElementById("taskExamplesContainer"),

    btnExportFile: document.getElementById("btnExportFile"),
    btnImportFileTrigger: document.getElementById("btnImportFileTrigger"),
    inputImportFile: document.getElementById("inputImportFile"),
    btnCopySyncCode: document.getElementById("btnCopySyncCode"),
    btnApplySyncCode: document.getElementById("btnApplySyncCode"),
    inputSyncCode: document.getElementById("inputSyncCode"),
    syncStatusBox: document.getElementById("syncStatusBox")
  };

  // ==================== TASKS TAB ====================
  function getTasksPool() {
    const set = new Set(tCfg.selectedTopics);
    return ALL_CALC_QS.filter((q) => {
      if (!set.has(q.topic)) return false;
      if (tCfg.noRepeats && App.getQuestionStatus(q.id) === "mastered") return false;
      return true;
    });
  }

  function getRequestedTasksCount(poolSize) {
    if (poolSize <= 0) return 0;
    if (tCfg.countMode === "all") return poolSize;
    const raw = parseInt(tCfg.customCount, 10);
    const n = Number.isFinite(raw) && raw > 0 ? raw : 10;
    return Math.min(n, poolSize);
  }

  function renderTasksTab() {
    if (!el.tasksTopicsList) return;

    let mastered = 0;
    let wrong = 0;
    ALL_CALC_QS.forEach((q) => {
      const st = App.getQuestionStatus(q.id);
      if (st === "mastered") mastered++;
      else if (st === "wrong") wrong++;
    });

    el.tasksMastered.textContent = mastered;
    el.tasksWrong.textContent = wrong;
    el.tasksTotal.textContent = ALL_CALC_QS.length;

    const selSet = new Set(tCfg.selectedTopics);
    el.tasksTopicsMeta.textContent = `Выбрано тем: ${selSet.size} из ${CALC_TOPICS.length}`;

    el.tasksTopicsList.innerHTML = CALC_TOPICS.map((topic) => {
      const qs = (BANKS[topic.id] || []).filter((q) => q.type === "calc");
      let m = 0;
      let w = 0;
      let a = 0;
      qs.forEach((q) => {
        const st = App.getQuestionStatus(q.id);
        if (st === "mastered") m++;
        else if (st === "wrong") w++;
        if (!tCfg.noRepeats || st !== "mastered") a++;
      });
      const checked = selSet.has(topic.id);
      return `
        <label class="topic-item ${checked ? "checked" : ""}">
          <input type="checkbox" data-task-topic-id="${topic.id}" ${checked ? "checked" : ""} />
          <div class="topic-body">
            <div class="topic-title-row">
              <span class="topic-code">${esc(topic.code)}</span>
              <span class="tiny-badge avail">Доступно: ${a}</span>
            </div>
            <div class="topic-name">${esc(topic.shortTitle)}</div>
            <div class="topic-badges">
              <span class="tiny-badge">Задач: ${qs.length}</span>
              <span class="tiny-badge ok">Решено: ${m}</span>
              ${w > 0 ? `<span class="tiny-badge err">Ошибок: ${w}</span>` : ""}
            </div>
          </div>
        </label>
      `;
    }).join("");

    el.tasksCountPresets.querySelectorAll(".chip").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tcount === tCfg.countMode);
    });
    document.querySelectorAll('input[name="tasksFeedbackMode"]').forEach((r) => {
      r.checked = r.value === tCfg.feedbackMode;
    });
    el.chkTasksNoRepeats.checked = tCfg.noRepeats;

    const pool = getTasksPool();
    el.tasksPoolBadge.textContent = `Доступно: ${pool.length}`;
    el.inputTasksCount.value = tCfg.countMode === "all" ? pool.length || 0 : tCfg.customCount;

    const req = getRequestedTasksCount(pool.length);
    if (selSet.size === 0) {
      el.tasksAlert.textContent = "Выберите хотя бы одну тему с задачами.";
      el.tasksAlert.classList.remove("hidden");
      el.btnStartTasks.disabled = true;
      el.btnStartTasks.textContent = "Начать тренировку задач";
    } else if (pool.length === 0) {
      el.tasksAlert.textContent = tCfg.noRepeats
        ? "Все задачи выбранных тем уже освоены! Отключите «Без повторов» или сбросьте прогресс."
        : "Нет доступных задач.";
      el.tasksAlert.classList.remove("hidden");
      el.btnStartTasks.disabled = true;
      el.btnStartTasks.textContent = "Нет доступных задач";
    } else {
      el.tasksAlert.classList.add("hidden");
      el.btnStartTasks.disabled = false;
      el.btnStartTasks.textContent = `Решать задачи (${req} ${pluralTasks(req)})`;
    }

    const wrongTasks = ALL_CALC_QS.filter((q) => App.getQuestionStatus(q.id) === "wrong");
    if (wrongTasks.length > 0) {
      el.drillTaskMistakesCount.textContent = wrongTasks.length;
      el.btnDrillTaskMistakes.classList.remove("hidden");
    } else {
      el.btnDrillTaskMistakes.classList.add("hidden");
    }
  }

  function startConfiguredTasks() {
    const pool = getTasksPool();
    const count = getRequestedTasksCount(pool.length);
    if (count <= 0) return;
    const shuffled = pool.slice().sort(() => Math.random() - 0.5).slice(0, count);
    App.startQuizWithQuestions(shuffled, "Тренажёр задач", {
      feedbackMode: tCfg.feedbackMode,
      noRepeats: tCfg.noRepeats,
      source: "tasks"
    });
  }

  function renderWorkedExamples() {
    if (!el.taskExamplesContainer) return;
    el.taskExamplesContainer.innerHTML = EXAMPLES.map(
      (grp) => `
      <details class="example-block">
        <summary class="example-block-summary">
          <div>
            <span class="topic-tag">${esc(grp.block)}</span>
            <h3>${esc(grp.title)}</h3>
          </div>
          <span class="tiny-badge">${grp.items.length} ${grp.items.length === 1 ? "пример" : grp.items.length < 5 ? "примера" : "примеров"}</span>
        </summary>
        <div class="example-block-body">
          ${grp.warning ? `<div class="alert-box" style="margin-bottom:12px"><strong>Важно:</strong> ${esc(grp.warning)}</div>` : ""}
          ${grp.items
            .map(
              (item) => `
            <details class="example-item">
              <summary class="example-item-summary">${esc(item.title)}</summary>
              <div class="example-item-body">
                <div class="example-cond"><strong>Условие:</strong> ${esc(item.condition)}</div>
                <ol class="example-steps">
                  ${item.steps
                    .map(
                      (s) => `
                    <li>
                      <div class="example-step-name">${esc(s.name)}</div>
                      <div class="example-formula"><code>${esc(s.formula)}</code></div>
                      <div class="example-calc">→ ${esc(s.calc)}</div>
                    </li>
                  `
                    )
                    .join("")}
                </ol>
              </div>
            </details>
          `
            )
            .join("")}
        </div>
      </details>
    `
    ).join("");
  }

  // ==================== EXPORT / IMPORT PROGRESS ====================
  function showSyncStatus(msg, isError = false) {
    if (!el.syncStatusBox) return;
    el.syncStatusBox.textContent = msg;
    el.syncStatusBox.classList.remove("hidden");
    el.syncStatusBox.style.borderColor = isError ? "var(--danger)" : "var(--success)";
    el.syncStatusBox.style.background = isError ? "var(--danger-soft)" : "var(--success-soft)";
  }

  function buildExportPayload(compact = false) {
    const readJson = (k) => {
      try {
        const r = localStorage.getItem(k);
        return r ? JSON.parse(r) : null;
      } catch {
        return null;
      }
    };
    const quiz = readJson(QUIZ_STORAGE_KEY);
    let okr = readJson(OKR_STORAGE_KEY);
    const client = readJson(OKR_CLIENT_KEY);
    const tasksCfg = readJson(TASKS_CFG_KEY);

    if (compact && okr && Array.isArray(okr.history)) {
      // Strip heavy full snapshots only in compact clipboard code so Telegram doesn't truncate
      okr = {
        ...okr,
        active: null,
        history: okr.history.map(({ snapshot, ...rest }) => rest)
      };
    }

    return {
      format: "predpr_it_backup_v1",
      exportedAt: new Date().toISOString(),
      quiz,
      okr,
      client,
      tasksCfg
    };
  }

  function encodeUtf8Base64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function decodeUtf8Base64(b64) {
    const bin = atob(b64.trim());
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function applyImportedBackup(data) {
    if (!data || data.format !== "predpr_it_backup_v1") {
      throw new Error("Неверный формат резервной копии.");
    }
    if (data.quiz && typeof data.quiz === "object") {
      localStorage.setItem(QUIZ_STORAGE_KEY, JSON.stringify(data.quiz));
    }
    if (data.okr && typeof data.okr === "object") {
      localStorage.setItem(OKR_STORAGE_KEY, JSON.stringify(data.okr));
    }
    if (data.client && typeof data.client === "object") {
      localStorage.setItem(OKR_CLIENT_KEY, JSON.stringify(data.client));
    }
    if (data.tasksCfg && typeof data.tasksCfg === "object") {
      localStorage.setItem(TASKS_CFG_KEY, JSON.stringify(data.tasksCfg));
      tCfg = loadTasksCfg();
    }

    App.reloadStateFromStorage();
    document.dispatchEvent(new CustomEvent("app:progressimported"));
    renderTasksTab();

    const qAnswered = data.quiz && data.quiz.questionStats ? Object.keys(data.quiz.questionStats).length : 0;
    const okrRuns = data.okr && Array.isArray(data.okr.history) ? data.okr.history.length : 0;
    showSyncStatus(`Прогресс успешно восстановлен! Вопросов со статистикой: ${qAnswered}, попыток ОКР: ${okrRuns}.`);
  }

  // ==================== EVENTS ====================
  document.addEventListener("app:viewchange", (e) => {
    if (e.detail && e.detail.view === "tasks") renderTasksTab();
  });

  document.addEventListener("app:restarttasks", startConfiguredTasks);

  if (el.tasksTopicsList) {
    el.tasksTopicsList.addEventListener("change", (e) => {
      const inp = e.target.closest("input[data-task-topic-id]");
      if (!inp) return;
      const tid = Number(inp.dataset.taskTopicId);
      const set = new Set(tCfg.selectedTopics);
      if (inp.checked) set.add(tid);
      else set.delete(tid);
      tCfg.selectedTopics = Array.from(set).sort((a, b) => a - b);
      saveTasksCfg();
      renderTasksTab();
    });
  }

  if (el.btnTasksSelectAll) {
    el.btnTasksSelectAll.addEventListener("click", () => {
      tCfg.selectedTopics = CALC_TOPICS.map((t) => t.id);
      saveTasksCfg();
      renderTasksTab();
    });
  }
  if (el.btnTasksDeselectAll) {
    el.btnTasksDeselectAll.addEventListener("click", () => {
      tCfg.selectedTopics = [];
      saveTasksCfg();
      renderTasksTab();
    });
  }
  if (el.tasksCountPresets) {
    el.tasksCountPresets.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-tcount]");
      if (!btn) return;
      tCfg.countMode = btn.dataset.tcount;
      if (tCfg.countMode !== "all") tCfg.customCount = parseInt(tCfg.countMode, 10);
      saveTasksCfg();
      renderTasksTab();
    });
  }
  if (el.inputTasksCount) {
    el.inputTasksCount.addEventListener("input", () => {
      const n = parseInt(el.inputTasksCount.value, 10);
      if (Number.isFinite(n) && n > 0) {
        tCfg.customCount = n;
        tCfg.countMode = ["5", "10", "20"].includes(String(n)) ? String(n) : "custom";
        saveTasksCfg();
        renderTasksTab();
      }
    });
  }
  document.querySelectorAll('input[name="tasksFeedbackMode"]').forEach((r) => {
    r.addEventListener("change", () => {
      if (r.checked) {
        tCfg.feedbackMode = r.value;
        saveTasksCfg();
      }
    });
  });
  if (el.chkTasksNoRepeats) {
    el.chkTasksNoRepeats.addEventListener("change", () => {
      tCfg.noRepeats = el.chkTasksNoRepeats.checked;
      saveTasksCfg();
      renderTasksTab();
    });
  }
  if (el.btnStartTasks) el.btnStartTasks.addEventListener("click", startConfiguredTasks);
  if (el.btnDrillTaskMistakes) {
    el.btnDrillTaskMistakes.addEventListener("click", () => {
      const wrong = ALL_CALC_QS.filter((q) => App.getQuestionStatus(q.id) === "wrong");
      if (wrong.length) {
        App.startQuizWithQuestions(wrong, "Отработка ошибок в задачах", {
          feedbackMode: tCfg.feedbackMode,
          noRepeats: tCfg.noRepeats,
          source: "tasks"
        });
      }
    });
  }

  if (el.btnExpandAllExamples) {
    el.btnExpandAllExamples.addEventListener("click", () => {
      el.taskExamplesContainer.querySelectorAll("details").forEach((d) => (d.open = true));
    });
  }
  if (el.btnCollapseAllExamples) {
    el.btnCollapseAllExamples.addEventListener("click", () => {
      el.taskExamplesContainer.querySelectorAll("details").forEach((d) => (d.open = false));
    });
  }

  // Export / Import listeners
  if (el.btnExportFile) {
    el.btnExportFile.addEventListener("click", () => {
      const payload = buildExportPayload(false);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `predprinimatelstvo-progress-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showSyncStatus("Файл прогресса скачан! Передайте его на другое устройство и нажмите «Загрузить из файла».");
    });
  }

  if (el.btnImportFileTrigger && el.inputImportFile) {
    el.btnImportFileTrigger.addEventListener("click", () => {
      el.inputImportFile.value = "";
      el.inputImportFile.click();
    });
    el.inputImportFile.addEventListener("change", () => {
      const file = el.inputImportFile.files && el.inputImportFile.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || ""));
          applyImportedBackup(parsed);
        } catch (err) {
          showSyncStatus("Не удалось прочитать файл: " + (err.message || "ошибка формата"), true);
        }
      };
      reader.readAsText(file, "utf-8");
    });
  }

  if (el.btnCopySyncCode) {
    el.btnCopySyncCode.addEventListener("click", async () => {
      try {
        const code = encodeUtf8Base64(JSON.stringify(buildExportPayload(true)));
        if (el.inputSyncCode) el.inputSyncCode.value = code;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(code);
          showSyncStatus(`Код переноса скопирован в буфер (${code.length} симв.) — перешлите себе и вставьте на другом устройстве.`);
        } else {
          showSyncStatus("Код сгенерирован в поле ниже — скопируйте его вручную.");
        }
      } catch (err) {
        showSyncStatus("Ошибка создания кода: " + err.message, true);
      }
    });
  }

  if (el.btnApplySyncCode) {
    el.btnApplySyncCode.addEventListener("click", () => {
      const raw = (el.inputSyncCode ? el.inputSyncCode.value : "").trim();
      if (!raw) {
        showSyncStatus("Сначала вставьте код переноса (или JSON) в поле.", true);
        return;
      }
      try {
        const parsed = raw.startsWith("{") ? JSON.parse(raw) : JSON.parse(decodeUtf8Base64(raw));
        applyImportedBackup(parsed);
        if (el.inputSyncCode) el.inputSyncCode.value = "";
      } catch (err) {
        showSyncStatus("Некорректный код переноса: " + (err.message || "ошибка декодирования"), true);
      }
    });
  }

  renderWorkedExamples();
  renderTasksTab();
})();
