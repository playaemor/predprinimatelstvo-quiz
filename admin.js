(() => {
  "use strict";

  const WORKER_BASE = "https://okr-grader.morozikoksana070.workers.dev";
  const ADMIN_SESSION_KEY = "predpr_it_admin_secret_v1";

  const el = {
    loginBox: document.getElementById("adminLoginBox"),
    dashboard: document.getElementById("adminDashboard"),
    inputSecret: document.getElementById("inputAdminSecret"),
    loginErr: document.getElementById("adminLoginErr"),
    btnLogin: document.getElementById("btnAdminLogin"),
    btnRefresh: document.getElementById("btnAdminRefresh"),
    btnLogout: document.getElementById("btnAdminLogout"),
    metaLine: document.getElementById("adminMetaLine"),
    kvWarn: document.getElementById("adminKvWarn"),

    totalReq: document.getElementById("admTotalReq"),
    uniqueUsers: document.getElementById("admUniqueUsers"),
    totalTokens: document.getElementById("admTotalTokens"),
    tokenSplit: document.getElementById("admTokenSplit"),
    totalCost: document.getElementById("admTotalCost"),
    budgetBar: document.getElementById("admBudgetBar"),
    injections: document.getElementById("admInjections"),
    passStatus: document.getElementById("admPassStatus"),

    chkPassEnabled: document.getElementById("chkAdmPassEnabled"),
    inputAccessPass: document.getElementById("inputAdmAccessPass"),
    chkAiPaused: document.getElementById("chkAdmAiPaused"),
    saveMsg: document.getElementById("admSaveMsg"),
    btnSaveSettings: document.getElementById("btnAdmSaveSettings"),
    btnClearStats: document.getElementById("btnAdmClearStats"),

    usersBody: document.getElementById("admUsersBody"),
    recentBody: document.getElementById("admRecentBody")
  };

  let adminSecret = "";
  try {
    adminSecret = sessionStorage.getItem(ADMIN_SESSION_KEY) || "";
  } catch {}

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtDate(iso) {
    try {
      return new Date(iso).toLocaleString("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch {
      return iso || "—";
    }
  }

  async function apiFetch(path, method = "GET", body = null) {
    const opts = {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Secret": adminSecret
      }
    };
    if (body !== null) opts.body = JSON.stringify(body);
    const resp = await fetch(WORKER_BASE + path, opts);
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const err = new Error(data.error || `HTTP ${resp.status}`);
      err.status = resp.status;
      throw err;
    }
    return data;
  }

  function renderDashboard(data) {
    const st = data.stats || {};
    const cfg = data.settings || {};

    el.metaLine.textContent = `Модель: ${data.model || "—"} · Хранилище KV: ${data.kvConnected ? "подключено" : "в памяти"}`;
    el.kvWarn.classList.toggle("hidden", Boolean(data.kvConnected));

    const users = Object.values(st.byUser || {}).sort((a, b) => (b.tokens || 0) - (a.tokens || 0));
    el.totalReq.textContent = (st.totalRequests || 0).toLocaleString("ru-RU");
    el.uniqueUsers.textContent = `Уникальных устройств: ${users.length}`;

    const totTok = (st.totalPromptTokens || 0) + (st.totalCompletionTokens || 0);
    el.totalTokens.textContent = totTok.toLocaleString("ru-RU");
    el.tokenSplit.textContent = `Вход: ${(st.totalPromptTokens || 0).toLocaleString("ru-RU")} · Выход: ${(st.totalCompletionTokens || 0).toLocaleString("ru-RU")}`;

    const cost = Number(st.totalCostByn || 0);
    el.totalCost.textContent = `${cost.toFixed(3).replace(".", ",")} BYN`;
    el.budgetBar.style.width = `${Math.min(100, Math.round((cost / 10) * 100))}%`;

    el.injections.textContent = String(st.injections || 0);
    el.passStatus.textContent = cfg.passwordEnabled && cfg.accessPassword ? "Пароль: ВКЛЮЧЁН" : "Пароль: выключен";

    el.chkPassEnabled.checked = Boolean(cfg.passwordEnabled);
    el.inputAccessPass.value = cfg.accessPassword || "";
    el.chkAiPaused.checked = Boolean(cfg.aiPaused);

    if (!users.length) {
      el.usersBody.innerHTML = `<tr><td colspan="6" class="muted">Пока нет записей</td></tr>`;
    } else {
      el.usersBody.innerHTML = users
        .map(
          (u) => `
          <tr>
            <td><strong>${esc(u.name)}</strong><br><small class="muted">${esc(u.clientId)}</small></td>
            <td>${esc(u.ip)}<br><small class="muted">${esc(u.location)}</small></td>
            <td>${esc(u.device)}</td>
            <td>${u.requests}${u.injections ? ` <span class="text-danger">(!${u.injections})</span>` : ""}</td>
            <td>${(u.tokens || 0).toLocaleString("ru-RU")}</td>
            <td>${Number(u.costByn || 0).toFixed(3)}</td>
          </tr>
        `
        )
        .join("");
    }

    const recent = st.recent || [];
    if (!recent.length) {
      el.recentBody.innerHTML = `<tr><td colspan="9" class="muted">Журнал пуст</td></tr>`;
    } else {
      el.recentBody.innerHTML = recent
        .map(
          (r) => `
          <tr>
            <td>${esc(fmtDate(r.at))}</td>
            <td>${esc(r.name)}</td>
            <td>${esc(r.ip)} <small class="muted">(${esc(r.location)})</small></td>
            <td>${esc(r.device)}</td>
            <td>№${r.theoryNum || "—"}</td>
            <td>${Number(r.theoryScore || 0).toFixed(1)}/3</td>
            <td>${(r.totalTokens || 0).toLocaleString("ru-RU")}</td>
            <td>${(Number(r.costByn || 0) * 100).toFixed(2)} к.</td>
            <td>${r.injection ? `<span class="status-pill err">Инъекция</span>` : `<span class="status-pill ok">ОК</span>`}</td>
          </tr>
        `
        )
        .join("");
    }
  }

  async function loadStats() {
    el.loginErr.classList.add("hidden");
    try {
      const data = await apiFetch("/admin/stats", "GET");
      el.loginBox.classList.add("hidden");
      el.dashboard.classList.remove("hidden");
      renderDashboard(data);
    } catch (err) {
      el.dashboard.classList.add("hidden");
      el.loginBox.classList.remove("hidden");
      el.loginErr.textContent = err.message || "Ошибка входа";
      el.loginErr.classList.remove("hidden");
      if (err.status === 401) {
        adminSecret = "";
        try { sessionStorage.removeItem(ADMIN_SESSION_KEY); } catch {}
      }
    }
  }

  el.btnLogin.addEventListener("click", () => {
    adminSecret = el.inputSecret.value.trim();
    if (!adminSecret) return;
    try { sessionStorage.setItem(ADMIN_SESSION_KEY, adminSecret); } catch {}
    loadStats();
  });

  el.inputSecret.addEventListener("keydown", (e) => {
    if (e.key === "Enter") el.btnLogin.click();
  });

  el.btnRefresh.addEventListener("click", loadStats);

  el.btnLogout.addEventListener("click", () => {
    adminSecret = "";
    try { sessionStorage.removeItem(ADMIN_SESSION_KEY); } catch {}
    el.inputSecret.value = "";
    el.dashboard.classList.add("hidden");
    el.loginBox.classList.remove("hidden");
  });

  el.btnSaveSettings.addEventListener("click", async () => {
    el.saveMsg.classList.add("hidden");
    const passwordEnabled = el.chkPassEnabled.checked;
    const accessPassword = el.inputAccessPass.value.trim();
    const aiPaused = el.chkAiPaused.checked;
    if (passwordEnabled && !accessPassword) {
      el.saveMsg.textContent = "Укажите пароль для друзей перед включением защиты.";
      el.saveMsg.classList.remove("hidden");
      return;
    }
    try {
      await apiFetch("/admin/settings", "POST", { passwordEnabled, accessPassword, aiPaused });
      el.saveMsg.textContent = "Настройки сохранены!";
      el.saveMsg.classList.remove("hidden");
      await loadStats();
    } catch (err) {
      el.saveMsg.textContent = "Ошибка: " + err.message;
      el.saveMsg.classList.remove("hidden");
    }
  });

  el.btnClearStats.addEventListener("click", async () => {
    if (!confirm("Очистить всю статистику и журнал проверок?")) return;
    try {
      await apiFetch("/admin/clear", "POST");
      await loadStats();
    } catch (err) {
      el.saveMsg.textContent = "Ошибка очистки: " + err.message;
      el.saveMsg.classList.remove("hidden");
    }
  });

  if (adminSecret) loadStats();
})();
