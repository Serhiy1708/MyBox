// modules/smoking.js — лічильник викурених цигарок
import { storage } from "./_storage.js";

const REASONS = ["кава", "їжа", "стрес", "нудьга", "звичка"];
const MIN = 60000, HOUR = 3600000, DAY = 86400000;

let items = [];          // [{ id, ts, reason }]
let box = null;
let timer = null;
let pickedReason = "";   // причина для наступного запису
let editId = null;
let visBound = false;
let sleep = [];          // [{ id, from, to|null }] — періоди сну, to=null означає «спить зараз»
let editSleepId = null;
let nocig = [];          // [{ id, from, to|null }] — періоди «нема сигарет»

const $ = s => box.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text !== undefined && text !== "") e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

async function save() { await storage.set("smoking", "data", items); }
async function load() {
  const data = await storage.get("smoking", "data", []);
  items = Array.isArray(data) ? data.filter(x => x && Number.isFinite(x.ts)) : [];
  sortItems();
  const sl = await storage.get("smoking", "sleep", []);
  sleep = Array.isArray(sl) ? sl.filter(x => x && Number.isFinite(x.from)) : [];
  sleep.sort((a, b) => b.from - a.from);
  const nc = await storage.get("smoking", "nocig", []);
  nocig = Array.isArray(nc) ? nc.filter(x => x && Number.isFinite(x.from)) : [];
  if (closeNoCigBySmoking()) await saveNoCig();
}
function sortItems() { items.sort((a, b) => b.ts - a.ts); }

// ---------- час ----------
function startOfDay(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
function startOfWeek(t) {
  const d = new Date(startOfDay(t));
  d.setDate(d.getDate() - (d.getDay() + 6) % 7);   // понеділок
  return d.getTime();
}
function startOfMonth(t) { const d = new Date(startOfDay(t)); d.setDate(1); return d.getTime(); }

const openNoCig = () => nocig.find(x => x.to == null);
const saveNoCig = () => storage.set("smoking", "nocig", nocig);

// Якщо після початку періоду «нема сигарет» з'явився запис про цигарку, період завершується на цьому записі
function closeNoCigBySmoking() {
  const o = openNoCig();
  if (!o) return false;
  const later = items.map(x => x.ts).filter(t => t >= o.from).sort((a, b) => a - b)[0];
  if (later === undefined) return false;
  o.to = later;
  return true;
}

function mergeSpans(spans) {
  const sorted = spans.slice().sort((a, b) => a[0] - b[0]), out = [];
  for (const sp of sorted) {
    const last = out[out.length - 1];
    if (last && sp[0] <= last[1]) last[1] = Math.max(last[1], sp[1]);
    else out.push([sp[0], sp[1]]);
  }
  return out;
}
function subtractSpans(span, cuts) {          // span мінус cuts (cuts відсортовані й злиті)
  const out = []; let cur = span[0];
  for (const [f, t] of cuts) {
    if (t <= cur) continue;
    if (f >= span[1]) break;
    if (f > cur) out.push([cur, f]);
    cur = Math.max(cur, t);
  }
  if (cur < span[1]) out.push([cur, span[1]]);
  return out;
}

// Час між a і b. Сон не рахується, крім періодів «нема сигарет» (там іде реальний час).
// skipNoCig = true: періоди «нема сигарет» теж не рахуються (для середнього інтервалу).
function awake(a, b, skipNoCig = false) {
  if (b <= a) return 0;
  const nc = mergeSpans(nocig.map(x => [x.from, x.to == null ? Infinity : x.to]));
  let cuts = [];
  for (const x of sleep) cuts.push(...subtractSpans([x.from, x.to == null ? Infinity : x.to], nc));
  if (skipNoCig) cuts.push(...nc);
  let total = b - a;
  for (const [f, t] of mergeSpans(cuts)) total -= Math.max(0, Math.min(t, b) - Math.max(f, a));
  return total;
}

const saveSleep = () => storage.set("smoking", "sleep", sleep);
const sleepingNow = () => sleep.find(x => x.to == null);

async function toggleSleep() {
  await load();
  const open = sleepingNow();
  if (open) open.to = Date.now();
  else sleep.unshift({ id: uid(), from: Date.now(), to: null });
  await saveSleep();
  render();
}

function noteText() {
  const nc = openNoCig(), open = sleepingNow(), now = Date.now();
  if (nc) return `🚫 Без сигарет з ${fmtDate(nc.from)}, ${fmtTime(nc.from)} (${fmtDur(now - nc.from)}). Час іде без пауз`;
  if (open) return `💤 Спиш з ${fmtTime(open.from)} (${fmtDur(now - open.from)}), таймер на паузі`;
  return "";
}

async function toggleNoCig() {
  await load();
  const o = openNoCig();
  if (o) o.to = Date.now();
  else nocig.unshift({ id: uid(), from: Date.now(), to: null });
  await saveNoCig();
  render();
}

function openSleepForm(x) {
  editSleepId = x.id;
  $("#sm_sleepform").hidden = false;
  $("#sm_sfrom").value = toInput(x.from);
  $("#sm_sto").value = x.to == null ? "" : toInput(x.to);
  $("#sm_sleepform").scrollIntoView({ behavior: "smooth", block: "center" });
}

async function submitSleep() {
  const x = sleep.find(i => i.id === editSleepId);
  if (!x) return;
  const from = new Date($("#sm_sfrom").value).getTime();
  const toRaw = $("#sm_sto").value;
  const to = toRaw ? new Date(toRaw).getTime() : null;
  if (!Number.isFinite(from) || (to !== null && (!Number.isFinite(to) || to <= from))) {
    alert("Перевірте час: «прокинувся» має бути пізніше за «заснув»");
    return;
  }
  if (to === null && sleep.some(i => i.id !== x.id && i.to == null)) {
    alert("Уже є незавершений сон. Вкажіть час пробудження");
    return;
  }
  x.from = from; x.to = to;
  sleep.sort((a, b) => b.from - a.from);
  await saveSleep();
  $("#sm_sleepform").hidden = true;
  editSleepId = null;
  render();
}

async function removeSleep(id) {
  if (!confirm("Видалити цей сон?")) return;
  sleep = sleep.filter(x => x.id !== id);
  await saveSleep();
  render();
}

function renderSleep() {
  const open = sleepingNow(), nc = openNoCig(), now = Date.now();
  $("#sm_sleepbtn").textContent = open ? "☀️ Прокинувся" : "😴 Іду спати";
  $("#sm_sleepbtn").hidden = !!nc && !open;
  $("#sm_nocigbtn").textContent = nc ? "🛒 Сигарети з'явились" : "🚫 Нема сигарет";
  $("#sm_sleepnote").textContent = noteText();
  $("#sm_timer").classList.toggle("sl", !!open && !nc);
  const list = $("#sm_sleeplist");
  if (!sleep.length) { list.replaceChildren(el("div", "Записів сну ще немає", "sm-empty")); return; }
  list.replaceChildren(...sleep.slice(0, 10).map(x => {
    const row = el("div", "", "sm-item"), info = el("div", "", "sm-info");
    const end = x.to == null ? "триває" : `${fmtDate(x.to) === fmtDate(x.from) ? "" : fmtDate(x.to) + ", "}${fmtTime(x.to)}`;
    info.append(el("div", `${fmtDate(x.from)}, ${fmtTime(x.from)} → ${end}`, "sm-when"),
                el("div", fmtDur((x.to == null ? now : x.to) - x.from), "sm-reason"));
    const ed = el("button", "✎", "sm-icon"), del = el("button", "✕", "sm-icon sm-del");
    ed.setAttribute("aria-label", "Редагувати"); del.setAttribute("aria-label", "Видалити");
    ed.onclick = () => openSleepForm(x);
    del.onclick = () => removeSleep(x.id);
    row.append(info, ed, del);
    return row;
  }));
}

function fmtDur(ms) {
  ms = Math.max(0, ms);
  const d = Math.floor(ms / DAY), h = Math.floor(ms % DAY / HOUR), m = Math.floor(ms % HOUR / MIN);
  if (d) return `${d} д ${h} год`;
  if (h) return `${h} год ${m} хв`;
  return `${m} хв`;
}
function fmtTimer(ms) {
  ms = Math.max(0, ms);
  const h = Math.floor(ms / HOUR), m = Math.floor(ms % HOUR / MIN), s = Math.floor(ms % MIN / 1000);
  const p = n => String(n).padStart(2, "0");
  return `${p(h)}:${p(m)}:${p(s)}`;
}
const fmtTime = t => new Date(t).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
const fmtDate = t => new Date(t).toLocaleDateString("uk-UA", { day: "numeric", month: "short" });
function toInput(t) {
  const d = new Date(t), p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ---------- дії ----------
async function addNow() {
  await load();
  const o = openNoCig();
  if (o) { o.to = Date.now(); await saveNoCig(); }
  items.unshift({ id: uid(), ts: Date.now(), reason: pickedReason });
  pickedReason = "";
  await save();
  render();
}

function openForm(x) {
  editId = x ? x.id : null;
  $("#sm_form").hidden = false;
  $("#sm_formtitle").textContent = x ? "Редагувати запис" : "Додати запис вручну";
  $("#sm_when").value = toInput(x ? x.ts : Date.now());
  $("#sm_reason").value = x ? (x.reason || "") : "";
  $("#sm_form").scrollIntoView({ behavior: "smooth", block: "center" });
}

async function submitForm() {
  const ts = new Date($("#sm_when").value).getTime();
  if (!Number.isFinite(ts)) { alert("Вкажіть дату й час"); return; }
  const reason = $("#sm_reason").value;
  if (editId) {
    const x = items.find(i => i.id === editId);
    if (x) { x.ts = ts; x.reason = reason; }
  } else {
    items.push({ id: uid(), ts, reason });
  }
  sortItems();
  if (closeNoCigBySmoking()) await saveNoCig();
  await save();
  $("#sm_form").hidden = true;
  editId = null;
  render();
}

async function removeItem(id) {
  if (!confirm("Видалити цей запис?")) return;
  items = items.filter(x => x.id !== id);
  await save();
  render();
}

// ---------- статистика ----------
function stats(now) {
  const asc = items.map(x => x.ts).sort((a, b) => a - b);
  const count = from => asc.filter(t => t >= from && t <= now).length;
  const dayS = startOfDay(now), weekS = startOfWeek(now), monS = startOfMonth(now);
  const daysIn = from => Math.max(1, Math.ceil((now - from) / DAY));

  const gaps = [];
  for (let i = 1; i < asc.length; i++) gaps.push({ ms: awake(asc[i - 1], asc[i]), avgMs: awake(asc[i - 1], asc[i], true), end: asc[i] });
  const avg = gaps.length ? gaps.reduce((s, g) => s + g.avgMs, 0) / gaps.length : null;

  let longest = null;
  for (const g of gaps) if (!longest || g.ms > longest.ms) longest = g;
  const last = asc.length ? asc[asc.length - 1] : null;
  const current = last ? awake(last, now) : null;
  let longestText = "—";
  if (longest || current) {
    const useCurrent = current !== null && (!longest || current >= longest.ms);
    longestText = useCurrent ? `${fmtDur(current)} (триває зараз)`
                             : `${fmtDur(longest.ms)} (до ${fmtDate(longest.end)})`;
  }
  const monthReasons = {};
  items.filter(x => x.ts >= monS && x.ts <= now && x.reason)
       .forEach(x => { monthReasons[x.reason] = (monthReasons[x.reason] || 0) + 1; });

  const c = { day: count(dayS), week: count(weekS), month: count(monS) };
  return {
    c,
    perDay: { week: c.week / daysIn(weekS), month: c.month / daysIn(monS) },
    avg, longestText, monthReasons, last
  };
}

// ---------- відображення ----------
function renderTimer() {
  if (!box || !box.isConnected) { clearInterval(timer); return; }
  const last = items.length ? items[0].ts : null;
  const t = $("#sm_timer");
  if (t) t.textContent = last ? fmtTimer(awake(last, Date.now())) : "—";
  const n = $("#sm_sleepnote");
  if (n) n.textContent = noteText();
}

function render() {
  const now = Date.now();
  const s = stats(now);
  const lastTs = items.length ? items[0].ts : null;

  $("#sm_today").textContent = s.c.day;
  renderSleep();
  $("#sm_last").textContent = lastTs ? `Остання: ${fmtDate(lastTs) === fmtDate(now) ? "" : fmtDate(lastTs) + ", "}${fmtTime(lastTs)}` : "Записів ще немає";
  renderTimer();

  $("#sm_chips").replaceChildren(...REASONS.map(r => {
    const b = el("button", r, "sm-chip" + (pickedReason === r ? " on" : ""));
    b.onclick = () => { pickedReason = pickedReason === r ? "" : r; render(); };
    return b;
  }));

  const fmt = n => (Math.round(n * 10) / 10).toString().replace(".", ",");
  const card = (title, n, sub) => {
    const c = el("div", "", "sm-stat");
    c.append(el("div", title, "sm-st-t"), el("div", n, "sm-st-n"), el("div", sub, "sm-st-s"));
    return c;
  };
  $("#sm_stats").replaceChildren(
    card("День", s.c.day, ""),
    card("Тиждень", s.c.week, `≈ ${fmt(s.perDay.week)} на день`),
    card("Місяць", s.c.month, `≈ ${fmt(s.perDay.month)} на день`)
  );

  const rows = [
    ["Середній інтервал", s.avg === null ? "—" : fmtDur(s.avg)],
    ["Найдовша перерва", s.longestText]
  ];
  const rs = Object.entries(s.monthReasons).sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r}: ${n}`).join(", ");
  if (rs) rows.push(["Причини за місяць", rs]);
  $("#sm_extra").replaceChildren(...rows.map(([k, v]) => {
    const r = el("div", "", "sm-line");
    r.append(el("span", k), el("b", v));
    return r;
  }));

  const list = $("#sm_list");
  if (!items.length) { list.replaceChildren(el("div", "Поки що порожньо", "sm-empty")); return; }
  list.replaceChildren(...items.slice(0, 200).map(x => {
    const row = el("div", "", "sm-item");
    const info = el("div", "", "sm-info");
    info.append(el("div", `${fmtDate(x.ts)}, ${fmtTime(x.ts)}`, "sm-when"));
    if (x.reason) info.append(el("div", x.reason, "sm-reason"));
    const ed = el("button", "✎", "sm-icon"), del = el("button", "✕", "sm-icon sm-del");
    ed.setAttribute("aria-label", "Редагувати"); del.setAttribute("aria-label", "Видалити");
    ed.onclick = () => openForm(x);
    del.onclick = () => removeItem(x.id);
    row.append(info, ed, del);
    return row;
  }));
  if (items.length > 200) list.append(el("div", `Показано 200 із ${items.length} записів`, "sm-empty"));
}

export default {
  id: "smoking",
  title: "Цигарки",
  icon: "🚬",

  styles: `
    .sm-wrap [hidden] { display: none !important; }
    .sm-wrap { padding-bottom: 20px; max-width: 560px; margin: 0 auto; }
    .sm-hero { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-lg);
      padding: 20px 16px; text-align: center; margin-bottom: 14px; }
    .sm-today { font-size: 56px; font-weight: 700; line-height: 1; }
    .sm-cap { color: var(--text-muted); font-size: 13px; margin-top: 4px; }
    .sm-timer { font-size: 28px; font-weight: 600; margin-top: 14px; font-variant-numeric: tabular-nums; }
    .sm-main { width: 100%; margin-top: 16px; padding: 18px; font-size: 18px; }
    .sm-chips { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin-top: 14px; }
    .sm-chip { background: var(--bg-soft); color: var(--text); border: 1px solid var(--border);
      border-radius: var(--radius-full); padding: 7px 14px; font-family: inherit; font-size: 14px; cursor: pointer; }
    .sm-chip.on { background: var(--accent); border-color: var(--accent); }
    .sm-hint { color: var(--text-dim); font-size: 12px; margin-top: 8px; }
    .sm-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 10px; }
    .sm-stat { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 12px 8px; text-align: center; }
    .sm-st-t { color: var(--text-muted); font-size: 12px; }
    .sm-st-n { font-size: 26px; font-weight: 700; }
    .sm-st-s { color: var(--text-dim); font-size: 11px; min-height: 14px; }
    .sm-extra { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 6px 14px; margin-bottom: 18px; }
    .sm-line { display: flex; justify-content: space-between; gap: 12px; padding: 9px 0;
      border-bottom: 1px solid var(--border); font-size: 14px; }
    .sm-line:last-child { border-bottom: none; }
    .sm-line b { text-align: right; font-weight: 600; }
    .sm-sleepbtn { width: 100%; margin-top: 10px; padding: 12px; }
    .sm-timer.sl { opacity: 0.45; }
    .sm-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
    .sm-head h3 { font-size: 16px; }
    .sm-small { background: var(--card); color: var(--text); border: 1px solid var(--border);
      border-radius: var(--radius-sm); padding: 8px 12px; font-family: inherit; font-size: 14px; cursor: pointer; }
    .sm-form { background: var(--card); border: 1px solid var(--accent); border-radius: var(--radius);
      padding: 14px; margin-bottom: 12px; }
    .sm-form h4 { margin-bottom: 8px; }
    .sm-form input, .sm-form select { margin-bottom: 8px; }
    .sm-row { display: flex; gap: 8px; }
    .sm-row .btn { flex: 1; padding: 11px; }
    .sm-item { display: flex; align-items: center; gap: 8px; background: var(--card);
      border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 10px 12px; margin-bottom: 8px; }
    .sm-info { flex: 1; min-width: 0; }
    .sm-when { font-size: 15px; }
    .sm-reason { color: var(--accent-light); font-size: 12px; }
    .sm-icon { background: var(--bg-soft); color: var(--text); border: none; border-radius: 8px;
      width: 38px; height: 38px; font-size: 16px; cursor: pointer; }
    .sm-del { background: rgba(239,68,68,0.1); color: var(--danger); }
    .sm-empty { text-align: center; color: var(--text-muted); padding: 30px 10px; font-size: 14px; }
  `,

  template: `
    <div class="sm-wrap">
      <div class="sm-hero">
        <div class="sm-today" id="sm_today">0</div>
        <div class="sm-cap">сьогодні</div>
        <div class="sm-timer" id="sm_timer">—</div>
        <div class="sm-cap" id="sm_last"></div>
        <div class="sm-cap" id="sm_sleepnote"></div>
        <button class="btn btn-secondary sm-sleepbtn" id="sm_sleepbtn">😴 Іду спати</button>
        <button class="btn btn-secondary sm-sleepbtn" id="sm_nocigbtn">🚫 Нема сигарет</button>
        <button class="btn sm-main" id="sm_add">Викурив цигарку +1</button>
        <div class="sm-chips" id="sm_chips"></div>
        <div class="sm-hint">Причину можна вибрати перед натисканням (необов'язково)</div>
      </div>

      <div class="sm-stats" id="sm_stats"></div>
      <div class="sm-extra" id="sm_extra"></div>

      <div class="sm-head">
        <h3>Історія</h3>
        <button class="sm-small" id="sm_manual">＋ Додати вручну</button>
      </div>

      <div class="sm-form" id="sm_form" hidden>
        <h4 id="sm_formtitle">Запис</h4>
        <input type="datetime-local" id="sm_when">
        <select id="sm_reason">
          <option value="">Причина: не вказана</option>
          ${REASONS.map(r => `<option value="${r}">${r}</option>`).join("")}
        </select>
        <div class="sm-row">
          <button class="btn" id="sm_save">Зберегти</button>
          <button class="btn btn-secondary" id="sm_cancel">Скасувати</button>
        </div>
      </div>

      <div id="sm_list"></div>

      <div class="sm-head" style="margin-top:20px"><h3>Сон</h3></div>
      <div class="sm-form" id="sm_sleepform" hidden>
        <h4>Редагувати сон</h4>
        <label class="sm-cap">Заснув</label>
        <input type="datetime-local" id="sm_sfrom">
        <label class="sm-cap">Прокинувся (порожньо, якщо спиш зараз)</label>
        <input type="datetime-local" id="sm_sto">
        <div class="sm-row">
          <button class="btn" id="sm_ssave">Зберегти</button>
          <button class="btn btn-secondary" id="sm_scancel">Скасувати</button>
        </div>
      </div>
      <div id="sm_sleeplist"></div>
    </div>
  `,

  async init(container) {
    box = container;
    pickedReason = "";
    editId = null;

    if (!document.getElementById(`style-${this.id}`)) {
      const style = document.createElement("style");
      style.id = `style-${this.id}`;
      style.textContent = this.styles;
      document.head.appendChild(style);
    }

    container.innerHTML = this.template;
    await load();

    $("#sm_add").addEventListener("click", addNow);
    $("#sm_manual").addEventListener("click", () => openForm(null));
    $("#sm_save").addEventListener("click", submitForm);
    $("#sm_sleepbtn").addEventListener("click", toggleSleep);
    $("#sm_nocigbtn").addEventListener("click", toggleNoCig);
    $("#sm_ssave").addEventListener("click", submitSleep);
    $("#sm_scancel").addEventListener("click", () => { $("#sm_sleepform").hidden = true; editSleepId = null; });
    $("#sm_cancel").addEventListener("click", () => { $("#sm_form").hidden = true; editId = null; });

    clearInterval(timer);
    timer = setInterval(renderTimer, 1000);
    editSleepId = null;
    if (!visBound) {
      visBound = true;
      document.addEventListener("visibilitychange", async () => {
        if (document.visibilityState === "visible" && box && box.isConnected) { await load(); render(); }
      });
    }
    render();
  },

  async getData() { return { items, sleep, nocig }; },

  async setData(data) {
    items = (data && Array.isArray(data.items)) ? data.items : [];
    sortItems();
    await save();
    sleep = (data && Array.isArray(data.sleep)) ? data.sleep : [];
    sleep.sort((a, b) => b.from - a.from);
    await saveSleep();
    nocig = (data && Array.isArray(data.nocig)) ? data.nocig : [];
    await saveNoCig();
    if (box && box.isConnected) render();
  },

  async resetData() {
    items = [];
    sleep = [];
    nocig = [];
    await save();
    await saveSleep();
    await saveNoCig();
    if (box && box.isConnected) render();
  }
};
