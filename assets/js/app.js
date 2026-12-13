(() => {
  "use strict";

  const STORAGE_KEY = "modo-noite:v1";
  const RITUAL_STEPS = [
    { id: "phone", title: "Celular longe da cama", desc: "Deixe carregando em outro cômodo ou longe do travesseiro." },
    { id: "lights", title: "Luz mais baixa", desc: "Apague as luzes fortes e prefira uma luz âmbar ou um abajur." },
    { id: "care", title: "Cuidar de você", desc: "Escove os dentes, lave o rosto, prepare o corpo para descansar." },
    { id: "read", title: "Ler um pouco", desc: "Algumas páginas de um livro. Papel, se puder." },
    { id: "breathe", title: "Respirar", desc: "Faça a respiração guiada de 3 minutos." }
  ];
  const TIPS = [
    "Celular longe da cama não é castigo: é um presente para o seu sono.",
    "Se bater a vontade de rolar o feed, levante e beba um copo de água.",
    "A luz da tela engana o cérebro dizendo que ainda é dia.",
    "Deixe o carregador em outro cômodo. O despertador pode ser um relógio comum.",
    "Uma página de livro vale mais que trinta minutos de vídeos.",
    "Se a cabeça acelerar, respire: 4 segundos inspirando, 6 soltando.",
    "Anote no papel o que ficou pendente. Amanhã você resolve.",
    "Noites imperfeitas acontecem. O que conta é voltar ao ritual.",
    "Troque a última olhada no celular por alongar o corpo na cama.",
    "Ambiente escuro e fresco ajuda o corpo a entender que é hora de dormir.",
    "Se possível, deixe um pouco de luz natural entrar pela manhã.",
    "Dormir cedo hoje é um favor que você faz ao seu eu de amanhã."
  ];

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const defaults = () => ({
    settings: { bedtime: "23:00", winddown: 30, reminder: true, notified: {} },
    nights: {}
  });

  let state = load();
  let toastTimer = null;
  let focusInterval = null;
  let focusLeft = 180;
  let deferredPrompt = null;

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults();
      const parsed = JSON.parse(raw);
      return {
        settings: { ...defaults().settings, ...(parsed.settings || {}) },
        nights: parsed.nights && typeof parsed.nights === "object" ? parsed.nights : {}
      };
    } catch {
      return defaults();
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  }

  function keyOf(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function parseKey(k) {
    const [y, m, d] = k.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function nightKey() {
    const d = new Date();
    if (d.getHours() < 6) d.setDate(d.getDate() - 1);
    return keyOf(d);
  }

  function nightFor(k = nightKey()) {
    if (!state.nights[k]) state.nights[k] = { phoneAway: false, ritual: [] };
    if (!Array.isArray(state.nights[k].ritual)) state.nights[k].ritual = [];
    return state.nights[k];
  }

  function done(k) {
    return Boolean(state.nights[k] && state.nights[k].phoneAway);
  }

  function currentStreak() {
    const d = new Date();
    if (d.getHours() < 6) d.setDate(d.getDate() - 1);
    const cursor = new Date(d);
    if (!done(keyOf(cursor))) cursor.setDate(cursor.getDate() - 1);
    let streak = 0;
    while (done(keyOf(cursor))) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }

  function bestStreak() {
    const keys = Object.keys(state.nights).filter(done).sort();
    let best = 0;
    for (const k of keys) {
      const prev = parseKey(k);
      prev.setDate(prev.getDate() - 1);
      if (done(keyOf(prev))) continue;
      let run = 1;
      const next = parseKey(k);
      while (true) {
        next.setDate(next.getDate() + 1);
        if (!done(keyOf(next))) break;
        run++;
      }
      if (run > best) best = run;
    }
    return best;
  }

  function monthCount() {
    const now = new Date();
    const prefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    return Object.keys(state.nights).filter((k) => k.startsWith(prefix) && done(k)).length;
  }

  function shiftMinutes(m) {
    return (m - 360 + 1440) % 1440;
  }

  function timeParts() {
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const [bh, bm] = String(state.settings.bedtime || "23:00").split(":").map(Number);
    const bed = (bh || 0) * 60 + (bm || 0);
    const wind = Math.max(5, Number(state.settings.winddown) || 30);
    return { t: shiftMinutes(nowMin), b: shiftMinutes(bed), w: shiftMinutes(bed - wind) };
  }

  function human(min) {
    min = Math.max(0, Math.round(min));
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m ? `${h}h ${String(m).padStart(2, "0")}min` : `${h}h`;
  }

  function phaseInfo() {
    const { t, b, w } = timeParts();
    if (t < w) {
      return { text: `Faltam ${human(b - t)} para o desligamento.`, fill: 0 };
    }
    if (t < b) {
      const span = b - w || 1;
      return { text: `Faltam ${human(b - t)}. Já é hora de desacelerar.`, fill: Math.round(((t - w) / span) * 100) };
    }
    return { text: "Passou do horário. Deixe o celular longe da cama e vá dormir.", fill: 100 };
  }

  function greetingFor(now) {
    const h = now.getHours();
    if (h < 5) return "Boa noite";
    if (h < 12) return "Bom dia";
    if (h < 18) return "Boa tarde";
    return "Boa noite";
  }

  function toast(message) {
    const el = $("#toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-visible"), 2800);
  }

  function tick() {
    const now = new Date();
    const clock = $("#clock");
    if (clock) clock.textContent = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const dateEl = $("#clock-date");
    if (dateEl) {
      const s = now.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
      dateEl.textContent = s.charAt(0).toUpperCase() + s.slice(1);
    }
    const g = greetingFor(now);
    const gel = $("#greeting");
    if (gel && gel.textContent !== g) gel.textContent = g;
    const info = phaseInfo();
    const ph = $("#phase");
    if (ph) ph.textContent = info.text;
    const fill = $("#windbar-fill");
    if (fill) fill.style.width = `${info.fill}%`;
  }

  function renderHoje() {
    const info = phaseInfo();
    const ph = $("#phase");
    if (ph) ph.textContent = info.text;
    const fill = $("#windbar-fill");
    if (fill) fill.style.width = `${info.fill}%`;
    const streak = currentStreak();
    const num = $("#streak-num");
    if (num) num.textContent = String(streak);
    const away = done(nightKey());
    const btn = $("#phone-away");
    if (btn) btn.setAttribute("aria-pressed", String(away));
    const label = $("#phone-away-label");
    if (label) label.textContent = away ? "Feito hoje" : "Marcar hoje";
    const tip = $("#tip");
    if (tip) {
      const start = new Date(now_year(), 0, 0);
      const day = Math.floor((new Date() - start) / 86400000);
      tip.textContent = TIPS[day % TIPS.length];
    }
    tick();
  }

  function now_year() {
    return new Date().getFullYear();
  }

  function renderRitual() {
    const list = $("#ritual-list");
    if (!list) return;
    const night = nightFor();
    list.innerHTML = RITUAL_STEPS.map((step) => {
      const on = night.ritual.includes(step.id);
      return (
        `<li>` +
        `<button class="ritual-item" type="button" data-step="${step.id}" aria-pressed="${on}">` +
        `<span class="ritual-check"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-11"/></svg></span>` +
        `<span class="ritual-body">` +
        `<span class="ritual-title">${step.title}</span>` +
        `<span class="ritual-desc">${step.desc}</span>` +
        `</span>` +
        `</button>` +
        `</li>`
      );
    }).join("");
    const count = night.ritual.length;
    const fill = $("#ritual-fill");
    if (fill) fill.style.width = `${Math.round((count / RITUAL_STEPS.length) * 100)}%`;
    const counter = $("#ritual-count");
    if (counter) counter.textContent = `${count} de ${RITUAL_STEPS.length} passos`;
    const all = $("#ritual-all");
    if (all) all.textContent = count === RITUAL_STEPS.length ? "Desmarcar tudo" : "Marcar tudo";
  }

  function renderProgresso() {
    const streak = currentStreak();
    const s1 = $("#stat-streak");
    if (s1) s1.textContent = String(streak);
    const s2 = $("#stat-best");
    if (s2) s2.textContent = String(Math.max(bestStreak(), streak));
    const s3 = $("#stat-month");
    if (s3) s3.textContent = String(monthCount());
    renderHeatmap();
  }

  function renderHeatmap() {
    const grid = $("#heatmap");
    if (!grid) return;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = new Date(today);
    start.setDate(start.getDate() - start.getDay() - 21);
    let count = 0;
    const cells = [];
    for (let i = 0; i < 28; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const k = keyOf(d);
      const isDone = done(k);
      const isToday = k === keyOf(today);
      const future = d > today;
      if (isDone) count++;
      const cls = ["heatmap-cell"];
      if (isDone) cls.push("is-done");
      if (isToday) cls.push("is-today");
      if (future) cls.push("is-future");
      const label = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
      const title = `${label} — ${future ? "ainda não chegou" : isDone ? "celular longe da cama" : "sem registro"}`;
      cells.push(`<div class="${cls.join(" ")}" title="${title}" aria-label="${title}"></div>`);
    }
    grid.innerHTML = cells.join("");
    const countEl = $("#heatmap-count");
    if (countEl) countEl.textContent = count === 1 ? "1 noite" : `${count} noites`;
  }

  function switchTab(name) {
    $$(".view").forEach((v) => {
      v.hidden = v.id !== `view-${name}`;
    });
    $$(".tab").forEach((t) => {
      const active = t.dataset.view === name;
      t.classList.toggle("is-active", active);
      if (active) t.setAttribute("aria-current", "page");
      else t.removeAttribute("aria-current");
    });
    if (name === "hoje") renderHoje();
    if (name === "ritual") renderRitual();
    if (name === "progresso") renderProgresso();
    window.scrollTo(0, 0);
  }

  function markAway(value) {
    const night = nightFor();
    night.phoneAway = value;
    save();
    renderHoje();
    renderProgresso();
    toast(value ? "Celular longe da cama. Boa noite." : "Registro de hoje removido.");
  }

  function formatFocus(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function openFocus() {
    focusLeft = 180;
    const overlay = $("#focus");
    const timer = $("#focus-timer");
    const hint = $("#focus-hint");
    const mark = $("#focus-mark");
    if (!overlay) return;
    overlay.classList.add("is-open");
    overlay.setAttribute("aria-hidden", "false");
    document.body.classList.add("no-scroll");
    if (timer) timer.textContent = formatFocus(focusLeft);
    if (hint) hint.textContent = "Deixe o celular apoiado e só respire.";
    if (mark) mark.hidden = true;
    clearInterval(focusInterval);
    focusInterval = setInterval(() => {
      focusLeft--;
      const el = $("#focus-timer");
      if (el) el.textContent = formatFocus(Math.max(0, focusLeft));
      if (focusLeft <= 0) {
        clearInterval(focusInterval);
        focusInterval = null;
        const h = $("#focus-hint");
        if (h) h.textContent = "Respiração concluída. Se ainda não marcou, registre a noite.";
        const m = $("#focus-mark");
        if (m) m.hidden = false;
      }
    }, 1000);
  }

  function closeFocus() {
    const overlay = $("#focus");
    if (!overlay) return;
    clearInterval(focusInterval);
    focusInterval = null;
    overlay.classList.remove("is-open");
    overlay.setAttribute("aria-hidden", "true");
    document.body.classList.remove("no-scroll");
  }

  function refreshNotifyButton() {
    const btn = $("#notify-btn");
    if (!btn) return;
    if (!("Notification" in window)) {
      btn.disabled = true;
      btn.textContent = "Notificações indisponíveis neste navegador";
      return;
    }
    const p = Notification.permission;
    if (p === "granted") {
      btn.disabled = true;
      btn.textContent = "Notificações ativadas";
    } else if (p === "denied") {
      btn.disabled = true;
      btn.textContent = "Notificações bloqueadas no navegador";
    } else {
      btn.disabled = false;
      btn.textContent = "Ativar notificações";
    }
  }

  function checkReminder() {
    if (!state.settings.reminder) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const { t, b, w } = timeParts();
    if (t < w || t > b + 90) return;
    const k = nightKey();
    if (!state.settings.notified) state.settings.notified = {};
    if (state.settings.notified[k]) return;
    state.settings.notified[k] = true;
    save();
    try {
      new Notification("Modo Noite", {
        body: "Hora de desacelerar. Deixe o celular longe da cama.",
        tag: "modo-noite-reminder"
      });
    } catch {}
  }

  function loadSettings() {
    const bed = $("#bedtime");
    if (bed) bed.value = state.settings.bedtime;
    const wind = $("#winddown");
    if (wind) wind.value = String(state.settings.winddown);
    const rem = $("#reminder");
    if (rem) rem.checked = Boolean(state.settings.reminder);
    refreshNotifyButton();
  }

  function bind() {
    $$(".tab").forEach((tab) => {
      tab.addEventListener("click", () => switchTab(tab.dataset.view));
    });

    const phoneBtn = $("#phone-away");
    if (phoneBtn) phoneBtn.addEventListener("click", () => markAway(!done(nightKey())));

    const goRitual = $("#go-ritual");
    if (goRitual) goRitual.addEventListener("click", () => switchTab("ritual"));

    const goBreathe = $("#go-breathe");
    if (goBreathe) goBreathe.addEventListener("click", openFocus);

    const list = $("#ritual-list");
    if (list) {
      list.addEventListener("click", (event) => {
        const item = event.target.closest(".ritual-item");
        if (!item) return;
        const id = item.dataset.step;
        const night = nightFor();
        const idx = night.ritual.indexOf(id);
        if (idx === -1) night.ritual.push(id);
        else night.ritual.splice(idx, 1);
        save();
        renderRitual();
        if (id === "breathe" && idx === -1) openFocus();
      });
    }

    const all = $("#ritual-all");
    if (all) {
      all.addEventListener("click", () => {
        const night = nightFor();
        if (night.ritual.length === RITUAL_STEPS.length) night.ritual = [];
        else night.ritual = RITUAL_STEPS.map((s) => s.id);
        save();
        renderRitual();
      });
    }

    const close = $("#focus-close");
    if (close) close.addEventListener("click", closeFocus);

    const focusMark = $("#focus-mark");
    if (focusMark) {
      focusMark.addEventListener("click", () => {
        markAway(true);
        closeFocus();
      });
    }

    const bed = $("#bedtime");
    if (bed) {
      bed.addEventListener("change", () => {
        if (!bed.value) return;
        state.settings.bedtime = bed.value;
        save();
        renderHoje();
        toast("Horário salvo.");
      });
    }

    const wind = $("#winddown");
    if (wind) {
      wind.addEventListener("change", () => {
        state.settings.winddown = Number(wind.value) || 30;
        save();
        renderHoje();
        toast("Ajuste salvo.");
      });
    }

    const rem = $("#reminder");
    if (rem) {
      rem.addEventListener("change", () => {
        state.settings.reminder = rem.checked;
        save();
        toast(rem.checked ? "Lembrete ativado." : "Lembrete desativado.");
      });
    }

    const notifyBtn = $("#notify-btn");
    if (notifyBtn) {
      notifyBtn.addEventListener("click", async () => {
        if (!("Notification" in window)) return;
        try {
          const p = await Notification.requestPermission();
          refreshNotifyButton();
          toggleToast(p === "granted" ? "Notificações ativadas." : "Permissão não concedida.");
        } catch {
          toggleToast("Não foi possível pedir a permissão.");
        }
      });
    }

    const reset = $("#reset-btn");
    if (reset) {
      reset.addEventListener("click", () => {
        if (!confirm("Apagar todos os registros deste aparelho?")) return;
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch {}
        location.reload();
      });
    }

    const install = $("#install-btn");
    if (install) {
      install.addEventListener("click", async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        try {
          await deferredPrompt.userChoice;
        } catch {}
        deferredPrompt = null;
        install.hidden = true;
      });
    }

    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredPrompt = event;
      const btn = $("#install-btn");
      if (btn) btn.hidden = false;
    });

    window.addEventListener("appinstalled", () => {
      deferredPrompt = null;
      const btn = $("#install-btn");
      if (btn) btn.hidden = true;
      toast("Instalado. Bom descanso.");
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        renderHoje();
        renderProgresso();
      }
    });
  }

  function toggleToast(message) {
    toast(message);
  }

  function init() {
    loadSettings();
    bind();
    renderHoje();
    renderRitual();
    renderProgresso();
    tick();
    setInterval(tick, 1000);
    setInterval(checkReminder, 30000);
    checkReminder();
    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
