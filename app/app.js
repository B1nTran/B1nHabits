const invoke = window.__TAURI__?.core?.invoke;

const CATEGORIES = ["Tất cả", "Sức khỏe", "Học tập", "Kỷ luật", "Công việc", "Khác"];
const PRESETS = [
  { title: "Uống 2L nước", subtitle: "Chia đều cả ngày", category: "Sức khỏe", icon: "💧", targetCount: 8, unit: "ly", durationMinutes: 5 },
  { title: "Đọc sách", subtitle: "Tối thiểu 20 phút", category: "Học tập", icon: "📚", targetCount: 1, unit: "lần", durationMinutes: 20 },
  { title: "Code / Học chuyên sâu", subtitle: "Deep work không xao nhãng", category: "Công việc", icon: "💻", targetCount: 1, unit: "phiên", durationMinutes: 45 },
  { title: "Vận động thể chất", subtitle: "Chạy bộ hoặc giãn cơ", category: "Sức khỏe", icon: "🏃", targetCount: 1, unit: "buổi", durationMinutes: 30 },
  { title: "Thiền & hít thở", subtitle: "Tĩnh tâm đầu ngày", category: "Kỷ luật", icon: "🧘", targetCount: 1, unit: "lần", durationMinutes: 10 }
];
const THEMES = [
  { key: "Noir", name: "Noir (Mặc định)", desc: "Tối tối giản, tập trung cao" },
  { key: "Midnight", name: "Midnight Blue", desc: "Xanh đêm dịu mắt" },
  { key: "Emerald", name: "Emerald Forest", desc: "Xanh lục bảo thư giãn" },
  { key: "Violet", name: "Cyber Violet", desc: "Tím hiện đại nổi bật" },
  { key: "Latte", name: "Warm Latte (Sáng)", desc: "Giao diện sáng sạch sẽ" }
];

let state = {
  LastDate: new Date().toISOString().slice(0, 10),
  SoundEnabled: true,
  AutoStartWithWindows: false,
  ReminderEnabled: true,
  ReminderIntervalMinutes: 45,
  CompactMode: false,
  ThemeName: "Noir",
  TotalXP: 0,
  FocusMinutesTotal: 0,
  Tasks: [],
  History: []
};

let activeCategory = "Tất cả";
let editingTaskId = null;
let isPinned = false;
let reminderTimer = null;

// Focus Timer state
let focusDurationSecs = 25 * 60;
let focusRemainingSecs = 25 * 60;
let focusRunning = false;
let focusInterval = null;

// Sound Engine (Web Audio API)
const SoundEngine = {
  ctx: null,
  play(freqs, durations, gain = 0.08) {
    if (!state.SoundEnabled) return;
    try {
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      let time = this.ctx.currentTime;
      freqs.forEach((f, i) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(f, time);
        g.gain.setValueAtTime(gain, time);
        g.gain.exponentialRampToValueAtTime(0.001, time + durations[i]);
        osc.connect(g);
        g.connect(this.ctx.destination);
        osc.start(time);
        osc.stop(time + durations[i]);
        time += durations[i] * 0.85;
      });
    } catch (_) {}
  },
  step() { this.play([523.25, 659.25], [0.08, 0.12]); },
  goal() { this.play([523.25, 659.25, 783.99, 1046.5], [0.09, 0.09, 0.09, 0.24]); },
  undo() { this.play([440, 349.23], [0.07, 0.1]); },
  timerDone() { this.play([587.33, 739.99, 880, 1174.66], [0.12, 0.12, 0.12, 0.35], 0.1); }
};

function getLevelInfo(xp) {
  let level = 1;
  let needed = 100;
  let rem = xp;
  while (rem >= needed) {
    rem -= needed;
    level++;
    needed = Math.floor(needed * 1.25);
  }
  const ranks = ["Tân binh", "Kiên trì", "Kỷ luật", "Chiến binh", "Bậc thầy", "Huyền thoại"];
  const rank = ranks[Math.min(ranks.length - 1, Math.floor((level - 1) / 2))];
  return { level, current: rem, next: needed, rank };
}

function showToast(msg) {
  const banner = document.getElementById("toast-banner");
  document.getElementById("toast-text").textContent = msg;
  banner.classList.remove("hidden");
  clearTimeout(banner._t);
  banner._t = setTimeout(() => banner.classList.add("hidden"), 5500);
}

function launchConfetti() {
  const canvas = document.getElementById("confetti-canvas");
  const ctx = canvas.getContext("2d");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ["#10b981", "#38bdf8", "#fbbf24", "#a78bfa", "#f472b6"];
  const parts = Array.from({ length: 65 }, () => ({
    x: canvas.width * (0.25 + Math.random() * 0.5),
    y: canvas.height * 0.45,
    vx: (Math.random() - 0.5) * 10,
    vy: -Math.random() * 10 - 3,
    size: Math.random() * 6 + 4,
    color: colors[Math.floor(Math.random() * colors.length)],
    life: 65
  }));

  function tick() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = false;
    parts.forEach((p) => {
      if (p.life <= 0) return;
      alive = true;
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.35;
      p.life--;
      ctx.globalAlpha = Math.max(0, p.life / 65);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, p.size, p.size);
    });
    if (alive) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  tick();
}

async function persist() {
  if (invoke) {
    try {
      state = await invoke("save_data", { data: state });
    } catch (e) {
      console.error(e);
    }
  } else {
    localStorage.setItem("b1nhabits_data", JSON.stringify(state));
  }
  renderAll();
}

async function initData() {
  if (invoke) {
    try {
      state = await invoke("load_data");
    } catch (e) {
      console.error(e);
    }
  } else {
    const raw = localStorage.getItem("b1nhabits_data");
    if (raw) state = JSON.parse(raw);
  }
  applyTheme(state.ThemeName || "Noir", false);
  document.body.classList.toggle("compact", !!state.CompactMode);
  setupReminderTimer();
  renderAll();
}

function applyTheme(name, save = true) {
  state.ThemeName = name;
  document.documentElement.setAttribute("data-theme", name);
  if (save) persist();
  else renderThemes();
}

function renderAll() {
  renderHeaderAndSidebar();
  renderCategories();
  renderTasks();
  renderFocusSelect();
  renderAnalytics();
  renderThemes();
}

function renderHeaderAndSidebar() {
  const info = getLevelInfo(state.TotalXP);
  document.getElementById("sidebar-level").textContent = `Lv. ${info.level}`;
  document.getElementById("sidebar-rank").textContent = info.rank;
  document.getElementById("sidebar-xp-fill").style.width = `${Math.min(100, (info.current / info.next) * 100)}%`;
  document.getElementById("sidebar-xp-text").textContent = `${info.current} / ${info.next} XP (Tổng ${state.TotalXP})`;

  document.getElementById("btn-reminder").classList.toggle("active", state.ReminderEnabled);
  document.getElementById("btn-sound").classList.toggle("active", state.SoundEnabled);
  document.getElementById("btn-sound").textContent = state.SoundEnabled ? "🔊" : "🔇";
  document.getElementById("btn-autostart").classList.toggle("active", state.AutoStartWithWindows);
  document.getElementById("btn-pin").classList.toggle("active", isPinned);
  document.getElementById("btn-compact").classList.toggle("active", state.CompactMode);
  document.getElementById("reminder-interval-select").value = String(state.ReminderIntervalMinutes || 45);
}

function renderCategories() {
  const host = document.getElementById("category-pills");
  host.innerHTML = "";
  CATEGORIES.forEach((cat) => {
    const btn = document.createElement("button");
    btn.className = `pill-btn ${activeCategory === cat ? "active" : ""}`;
    btn.textContent = cat;
    btn.onclick = () => {
      activeCategory = cat;
      renderCategories();
      renderTasks();
    };
    host.appendChild(btn);
  });
}

function renderTasks() {
  const total = state.Tasks.length;
  const done = state.Tasks.filter((t) => t.CompletedToday).length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  document.getElementById("progress-summary").textContent = `${done} / ${total} hoàn thành (${pct}%)`;
  document.getElementById("main-progress-fill").style.width = `${pct}%`;

  const grid = document.getElementById("task-grid");
  const empty = document.getElementById("empty-state");
  grid.innerHTML = "";

  const filtered = activeCategory === "Tất cả"
    ? state.Tasks
    : state.Tasks.filter((t) => t.Category === activeCategory);

  if (total === 0) {
    empty.classList.remove("hidden");
    const presetList = document.getElementById("preset-list");
    presetList.innerHTML = "";
    PRESETS.forEach((p) => {
      const b = document.createElement("button");
      b.className = "pill-btn";
      b.textContent = `${p.icon} ${p.title}`;
      b.onclick = () => {
        state.Tasks.push({
          Id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
          Title: p.title,
          Subtitle: p.subtitle,
          Category: p.category,
          Icon: p.icon,
          Streak: 0,
          CompletedToday: false,
          TargetCount: p.targetCount,
          CurrentCount: 0,
          Unit: p.unit,
          DurationMinutes: p.durationMinutes,
          TotalCompletions: 0
        });
        SoundEngine.step();
        persist();
      };
      presetList.appendChild(b);
    });
    return;
  }

  empty.classList.add("hidden");

  filtered.forEach((t) => {
    const card = document.createElement("div");
    card.className = `task-card ${t.CompletedToday ? "done" : ""}`;
    const pctTask = Math.min(100, Math.round((t.CurrentCount / Math.max(1, t.TargetCount)) * 100));

    card.innerHTML = `
      <div class="task-top">
        <div class="task-title-wrap">
          <div class="task-emoji">${t.Icon || "🎯"}</div>
          <div>
            <div class="task-title">${escapeHtml(t.Title)}</div>
            <div class="task-sub">${escapeHtml(t.Subtitle || t.Category)}</div>
          </div>
        </div>
        <div class="task-badges">
          <span class="badge streak">🔥 ${t.Streak}d</span>
          <span class="badge">${escapeHtml(t.Category)}</span>
        </div>
      </div>
      <div>
        <div class="task-progress-row">
          <span>${t.CurrentCount} / ${t.TargetCount} ${escapeHtml(t.Unit || "lần")}</span>
          <span>${pctTask}%</span>
        </div>
        <div class="xp-bar-track"><div class="xp-bar-fill" style="width:${pctTask}%"></div></div>
      </div>
      <div class="task-actions">
        <div class="task-action-left">
          <button class="primary-btn btn-step">${t.CompletedToday ? "✓ Xong" : "+1 Hoàn thành"}</button>
          ${t.CurrentCount > 0 ? '<button class="mini-btn btn-undo" title="Hoàn tác">↩</button>' : ""}
        </div>
        <div class="task-action-right">
          <button class="mini-btn btn-focus" title="Chạy Focus Timer">⏱</button>
          <button class="mini-btn btn-edit" title="Sửa">✏️</button>
          <button class="mini-btn btn-del" title="Xoá">🗑</button>
        </div>
      </div>
    `;

    card.querySelector(".btn-step").onclick = () => stepTask(t.Id);
    const undoBtn = card.querySelector(".btn-undo");
    if (undoBtn) undoBtn.onclick = () => undoTask(t.Id);
    card.querySelector(".btn-focus").onclick = () => {
      document.getElementById("focus-task-select").value = t.Id;
      setTimerMinutes(t.DurationMinutes || 25);
      switchTab("focus");
    };
    card.querySelector(".btn-edit").onclick = () => openModal(t);
    card.querySelector(".btn-del").onclick = () => {
      state.Tasks = state.Tasks.filter((x) => x.Id !== t.Id);
      persist();
    };

    grid.appendChild(card);
  });
}

function stepTask(id) {
  const t = state.Tasks.find((x) => x.Id === id);
  if (!t || t.CompletedToday) return;
  t.CurrentCount++;
  if (t.CurrentCount >= t.TargetCount) {
    t.CurrentCount = t.TargetCount;
    t.CompletedToday = true;
    t.Streak++;
    t.TotalCompletions++;
    state.TotalXP += 25;
    SoundEngine.goal();
    launchConfetti();
    showToast(`🎉 Hoàn thành "${t.Title}"! +25 XP (Streak ${t.Streak} ngày)`);
  } else {
    state.TotalXP += 5;
    SoundEngine.step();
  }
  persist();
}

function undoTask(id) {
  const t = state.Tasks.find((x) => x.Id === id);
  if (!t || t.CurrentCount <= 0) return;
  if (t.CompletedToday) {
    t.CompletedToday = false;
    t.Streak = Math.max(0, t.Streak - 1);
    t.TotalCompletions = Math.max(0, t.TotalCompletions - 1);
    state.TotalXP = Math.max(0, state.TotalXP - 25);
  } else {
    state.TotalXP = Math.max(0, state.TotalXP - 5);
  }
  t.CurrentCount = Math.max(0, t.CurrentCount - 1);
  SoundEngine.undo();
  persist();
}

function renderFocusSelect() {
  const sel = document.getElementById("focus-task-select");
  const cur = sel.value;
  sel.innerHTML = '<option value="">— Tập trung tự do —</option>';
  state.Tasks.forEach((t) => {
    const opt = document.createElement("option");
    opt.value = t.Id;
    opt.textContent = `${t.Icon} ${t.Title} (${t.DurationMinutes}p)`;
    sel.appendChild(opt);
  });
  sel.value = cur;
}

function setTimerMinutes(mins) {
  if (focusRunning) return;
  focusDurationSecs = mins * 60;
  focusRemainingSecs = focusDurationSecs;
  document.querySelectorAll(".duration-presets .pill-btn").forEach((b) => {
    b.classList.toggle("active", Number(b.dataset.mins) === mins);
  });
  updateTimerVisuals();
}

function updateTimerVisuals() {
  const m = String(Math.floor(focusRemainingSecs / 60)).padStart(2, "0");
  const s = String(focusRemainingSecs % 60).padStart(2, "0");
  document.getElementById("timer-display").textContent = `${m}:${s}`;
  const circ = 2 * Math.PI * 96;
  const ratio = focusDurationSecs ? focusRemainingSecs / focusDurationSecs : 1;
  document.getElementById("timer-progress").style.strokeDashoffset = String(circ * (1 - ratio));
}

function toggleTimer() {
  const btn = document.getElementById("btn-timer-toggle");
  const status = document.getElementById("timer-status");
  if (focusRunning) {
    clearInterval(focusInterval);
    focusRunning = false;
    btn.textContent = "Tiếp tục";
    status.textContent = "Đang tạm dừng";
  } else {
    focusRunning = true;
    btn.textContent = "Tạm dừng";
    status.textContent = "Đang tập trung...";
    focusInterval = setInterval(() => {
      focusRemainingSecs--;
      updateTimerVisuals();
      if (focusRemainingSecs <= 0) {
        clearInterval(focusInterval);
        focusRunning = false;
        btn.textContent = "Bắt đầu";
        status.textContent = "Hoàn thành phiên tập trung!";
        const mins = Math.round(focusDurationSecs / 60);
        const xpGain = mins * 2;
        state.FocusMinutesTotal += mins;
        state.TotalXP += xpGain;
        const linkedId = document.getElementById("focus-task-select").value;
        if (linkedId) stepTask(linkedId);
        else persist();
        SoundEngine.timerDone();
        launchConfetti();
        showToast(`⏱ Xong ${mins} phút tập trung! +${xpGain} XP`);
        focusRemainingSecs = focusDurationSecs;
        updateTimerVisuals();
      }
    }, 1000);
  }
}

function renderAnalytics() {
  const info = getLevelInfo(state.TotalXP);
  const doneToday = state.Tasks.filter((t) => t.CompletedToday).length;
  const bestStreak = state.Tasks.reduce((m, t) => Math.max(m, t.Streak), 0);

  document.getElementById("kpi-grid").innerHTML = `
    <div class="kpi-card"><div class="kpi-label">Tổng XP</div><div class="kpi-val">${state.TotalXP}</div><div class="kpi-sub">Lv.${info.level} • ${info.rank}</div></div>
    <div class="kpi-card"><div class="kpi-label">Hôm nay</div><div class="kpi-val">${doneToday}/${state.Tasks.length}</div><div class="kpi-sub">Thói quen đã xong</div></div>
    <div class="kpi-card"><div class="kpi-label">Focus Time</div><div class="kpi-val">${state.FocusMinutesTotal}p</div><div class="kpi-sub">Tổng thời gian tập trung</div></div>
    <div class="kpi-card"><div class="kpi-label">Streak cao nhất</div><div class="kpi-val">🔥 ${bestStreak}</div><div class="kpi-sub">Ngày liên tiếp</div></div>
  `;

  const chart = document.getElementById("history-chart");
  chart.innerHTML = "";
  const recent = (state.History || []).slice(-7);
  if (recent.length === 0) {
    chart.innerHTML = '<div class="muted" style="grid-column:1/-1;text-align:center;">Chưa có dữ liệu lịch sử. Hãy hoàn thành thói quen hôm nay!</div>';
    return;
  }
  recent.forEach((r) => {
    const pct = r.TotalTasks > 0 ? Math.round((r.CompletedTasks / r.TotalTasks) * 100) : 0;
    const col = document.createElement("div");
    col.className = "chart-col";
    col.innerHTML = `
      <div class="chart-label">${pct}%</div>
      <div class="chart-bar" style="height:${Math.max(6, pct)}%"></div>
      <div class="chart-label">${r.Date.slice(5)}</div>
    `;
    chart.appendChild(col);
  });
}

function renderThemes() {
  const host = document.getElementById("theme-list");
  host.innerHTML = "";
  THEMES.forEach((th) => {
    const btn = document.createElement("button");
    btn.className = `theme-card ${state.ThemeName === th.key ? "active" : ""}`;
    btn.innerHTML = `<div><strong>${th.name}</strong><div class="muted">${th.desc}</div></div><span>${state.ThemeName === th.key ? "✓ Đang dùng" : "Chọn"}</span>`;
    btn.onclick = () => applyTheme(th.key, true);
    host.appendChild(btn);
  });
}

async function askAICoach(showAsToast = false) {
  let payload = {
    Title: "AI Coach • Gợi ý",
    Message: "Hãy bắt đầu với một thói quen nhỏ ngay bây giờ để giữ nhịp độ!"
  };
  if (invoke) {
    try {
      payload = await invoke("get_ai_coach_message", { data: state });
    } catch (e) {
      console.error(e);
    }
  }
  document.getElementById("ai-coach-title").textContent = payload.Title;
  document.getElementById("ai-coach-msg").textContent = payload.Message;
  if (showAsToast) showToast(`${payload.Title}: ${payload.Message}`);
}

function setupReminderTimer() {
  clearInterval(reminderTimer);
  if (!state.ReminderEnabled) return;
  const ms = Math.max(5, state.ReminderIntervalMinutes || 45) * 60 * 1000;
  reminderTimer = setInterval(() => askAICoach(true), ms);
}

function switchTab(tabId) {
  const titles = {
    habits: "Thói quen hôm nay",
    focus: "Focus Timer",
    analytics: "Thống kê tiến độ",
    "ai-themes": "AI Coach & Giao diện"
  };
  document.getElementById("page-title").textContent = titles[tabId] || "B1nHabits";
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
  document.querySelectorAll(".tab-view").forEach((v) => v.classList.toggle("active", v.id === `tab-${tabId}`));
}

function openModal(task = null) {
  editingTaskId = task ? task.Id : null;
  document.getElementById("modal-title").textContent = task ? "Chỉnh sửa thói quen" : "Thêm thói quen mới";
  document.getElementById("input-title").value = task ? task.Title : "";
  document.getElementById("input-subtitle").value = task ? task.Subtitle : "";
  document.getElementById("input-category").value = task ? task.Category : "Sức khỏe";
  document.getElementById("input-icon").value = task ? task.Icon : "🎯";
  document.getElementById("input-target").value = task ? task.TargetCount : 1;
  document.getElementById("input-unit").value = task ? task.Unit : "lần";
  document.getElementById("input-duration").value = task ? task.DurationMinutes : 25;
  document.getElementById("modal-overlay").classList.remove("hidden");
  document.getElementById("input-title").focus();
}

function closeModal() {
  document.getElementById("modal-overlay").classList.add("hidden");
}

function saveModal() {
  const title = document.getElementById("input-title").value.trim();
  if (!title) return showToast("⚠️ Vui lòng nhập tên thói quen!");
  const payload = {
    Title: title,
    Subtitle: document.getElementById("input-subtitle").value.trim(),
    Category: document.getElementById("input-category").value,
    Icon: document.getElementById("input-icon").value,
    TargetCount: Math.max(1, parseInt(document.getElementById("input-target").value, 10) || 1),
    Unit: document.getElementById("input-unit").value.trim() || "lần",
    DurationMinutes: Math.max(1, parseInt(document.getElementById("input-duration").value, 10) || 25)
  };

  if (editingTaskId) {
    const t = state.Tasks.find((x) => x.Id === editingTaskId);
    if (t) Object.assign(t, payload);
  } else {
    state.Tasks.push({
      Id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      ...payload,
      Streak: 0,
      CompletedToday: false,
      CurrentCount: 0,
      TotalCompletions: 0
    });
  }
  closeModal();
  SoundEngine.step();
  persist();
}

function escapeHtml(str) {
  return String(str || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Wire events
document.querySelectorAll(".nav-btn").forEach((b) => (b.onclick = () => switchTab(b.dataset.tab)));
document.getElementById("btn-add-habit").onclick = () => openModal();
document.getElementById("modal-close").onclick = closeModal;
document.getElementById("modal-cancel").onclick = closeModal;
document.getElementById("modal-save").onclick = saveModal;
document.getElementById("toast-close").onclick = () => document.getElementById("toast-banner").classList.add("hidden");

document.getElementById("btn-sound").onclick = () => { state.SoundEnabled = !state.SoundEnabled; persist(); };
document.getElementById("btn-reminder").onclick = () => {
  state.ReminderEnabled = !state.ReminderEnabled;
  setupReminderTimer();
  showToast(state.ReminderEnabled ? "🔔 Đã bật nhắc nhở AI Coach" : "🔕 Đã tắt nhắc nhở AI Coach");
  persist();
};
document.getElementById("btn-compact").onclick = () => {
  state.CompactMode = !state.CompactMode;
  document.body.classList.toggle("compact", state.CompactMode);
  persist();
};
document.getElementById("btn-autostart").onclick = async () => {
  if (!invoke) return;
  try {
    state.AutoStartWithWindows = await invoke("set_auto_start", { enabled: !state.AutoStartWithWindows });
    showToast(state.AutoStartWithWindows ? "🚀 Đã bật khởi động cùng Windows" : "Đã tắt khởi động cùng Windows");
    persist();
  } catch (e) { showToast("Lỗi: " + e); }
};
document.getElementById("btn-pin").onclick = async () => {
  isPinned = !isPinned;
  if (invoke) await invoke("set_always_on_top", { onTop: isPinned });
  renderHeaderAndSidebar();
};

document.querySelectorAll(".duration-presets .pill-btn").forEach((b) => {
  b.onclick = () => setTimerMinutes(Number(b.dataset.mins));
});
document.getElementById("btn-timer-toggle").onclick = toggleTimer;
document.getElementById("btn-timer-reset").onclick = () => {
  clearInterval(focusInterval);
  focusRunning = false;
  document.getElementById("btn-timer-toggle").textContent = "Bắt đầu";
  document.getElementById("timer-status").textContent = "Sẵn sàng tập trung";
  focusRemainingSecs = focusDurationSecs;
  updateTimerVisuals();
};

document.getElementById("btn-ask-ai").onclick = () => askAICoach(false);
document.getElementById("reminder-interval-select").onchange = (e) => {
  state.ReminderIntervalMinutes = Number(e.target.value);
  setupReminderTimer();
  persist();
};

setInterval(() => {
  document.getElementById("live-clock").textContent = new Date().toLocaleTimeString("vi-VN");
}, 1000);

updateTimerVisuals();
initData();
