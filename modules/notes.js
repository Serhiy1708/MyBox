// modules/notes.js — блокнот шпаргалок
import { storage } from "./_storage.js";

const BASE = [
["HTML","Каркас сторінки",`<!DOCTYPE html>
<html lang="uk">
<head>
  <meta charset="UTF-8">
  <title>Назва вкладки</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <script src="script.js"><\/script>
</body>
</html>`],
["HTML","Посилання",`<a href="https://google.com">Текст</a>`],
["HTML","Картинка",`<img src="photo.jpg" alt="Опис фото">`],
["HTML","Відео та аудіо",`<video src="film.mp4" controls></video>
<audio src="song.mp3" controls></audio>`],
["CSS","Все по центру",`.box {
  display: flex;
  justify-content: center;
  align-items: center;
}`],
["CSS","Сітка карток",`.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 16px;
}`],
["JS","Клік по кнопці",`const btn = document.querySelector("#btn");
btn.addEventListener("click", () => {
  console.log("Натиснули");
});`],
["Git","Зберегти зміни на GitHub",`git status
git add .
git commit -m "що зроблено"
git push`],
["Linux","Де я і що тут є",`pwd
ls -la
cd назва_папки
cd ..`],
["Linux","Створити, копіювати, перейменувати",`mkdir project
touch index.html
cp index.html copy.html
mv copy.html new.html`],
["Linux","Видалити (без кошика, обережно)",`rm file.txt
rm -r назва_папки`],
["Linux","Читати файл і шукати в ньому",`cat file.txt
grep "слово" file.txt`],
["Linux","Встановити програму (Ubuntu, Debian)",`sudo apt update
sudo apt install git`],
["Windows","Де я і що тут є (cmd)",`cd
dir
cd назва_папки
cd ..`],
["Windows","Створити, копіювати, перейменувати (cmd)",`mkdir project
type nul > index.html
copy index.html copy.html
ren copy.html new.html`],
["Windows","Видалити (без кошика, обережно)",`del file.txt
rmdir /s назва_папки`],
["Windows","Читати файл і шукати в ньому (cmd)",`type file.txt
findstr "слово" file.txt`],
["Windows","Мережа та встановлення програм",`ipconfig
ping google.com
winget install Git.Git`]
].map(([c,t,k])=>({c,t,k}));

const TABS = ["Усі", "HTML", "CSS", "JS", "Git", "Linux", "Windows", "Інше"];
let items = [], box = null, tab = "Усі", editId = null;

const $ = s => box.querySelector(s);
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const save = () => storage.set("notes", "data", items);
async function load() {
  const data = await storage.get("notes", "data", []);
  items = Array.isArray(data) ? data : [];
}

function openForm(x) {
  editId = x ? x.id : null;
  $("#nt_form").hidden = false;
  $("#nt_title").value = x ? x.t : "";
  $("#nt_code").value = x ? x.k : "";
  $("#nt_cat").value = x ? x.c : (tab === "Усі" ? "HTML" : tab);
  $("#nt_title").focus();
}

async function submit() {
  const t = $("#nt_title").value.trim(), k = $("#nt_code").value, c = $("#nt_cat").value;
  if (!t || !k.trim()) { alert("Заповніть назву і код"); return; }
  const note = { id: editId || "n" + Date.now(), t, k, c };
  items = [note, ...items.filter(x => x.id !== note.id)];
  await save();
  $("#nt_form").hidden = true;
  render();
}

function render() {
  $("#nt_tabs").replaceChildren(...TABS.map(name => {
    const b = el("button", name, name === tab ? "on" : "");
    b.onclick = () => { tab = name; render(); };
    return b;
  }));
  const q = $("#nt_q").value.toLowerCase();
  const found = [...items, ...BASE].filter(x =>
    (tab === "Усі" || x.c === tab) && (x.t + x.k).toLowerCase().includes(q));
  $("#nt_list").replaceChildren(...found.map(x => {
    const card = el("div", "", "nt-card"), row = el("div", "", "nt-row");
    const copy = el("button", "Копіювати");
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(x.k); copy.textContent = "Скопійовано"; }
      catch (e) { getSelection().selectAllChildren(card.querySelector("pre")); }
    };
    row.append(copy);
    if (x.id) {
      const edit = el("button", "Змінити"), del = el("button", "Видалити");
      edit.onclick = () => openForm(x);
      del.onclick = async () => {
        if (!confirm("Видалити запис?")) return;
        items = items.filter(n => n.id !== x.id);
        await save();
        render();
      };
      row.append(edit, del);
    }
    card.append(el("strong", x.t), el("small", " " + x.c), el("pre", x.k), row);
    return card;
  }));
  if (!found.length) $("#nt_list").append(el("p", "Нічого не знайдено"));
}

export default {
  id: "notes",
  title: "Шпаргалки",
  icon: "📒",

  styles: `
    .nt-wrap button { background: var(--card); color: var(--text); border: 1px solid var(--border);
      border-radius: var(--radius-sm); padding: 8px 12px; font-family: inherit; cursor: pointer; }
    .nt-wrap button.on { border-color: var(--accent); background: var(--accent); }
    .nt-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0; }
    .nt-wrap input, .nt-wrap select, .nt-wrap textarea { margin-top: 8px; }
    .nt-wrap textarea { min-height: 110px; font-family: monospace; }
    .nt-card { background: var(--card); border: 1px solid var(--border);
      border-radius: var(--radius); padding: 14px; margin-bottom: 10px; }
    .nt-card small { color: var(--text-muted); }
    .nt-card pre { background: var(--bg-soft); padding: 10px; margin-top: 8px; overflow-x: auto; }
  `,

  template: `
    <div class="nt-wrap">
      <input id="nt_q" type="search" placeholder="Пошук">
      <div class="nt-row" id="nt_tabs"></div>
      <div class="nt-row"><button id="nt_add">＋ Додати запис</button></div>
      <div id="nt_form" hidden>
        <input id="nt_title" placeholder="Назва: що це робить">
        <select id="nt_cat"><option>HTML</option><option>CSS</option><option>JS</option><option>Git</option><option>Linux</option><option>Windows</option><option>Інше</option></select>
        <textarea id="nt_code" placeholder="Що треба вставити" autocapitalize="off" spellcheck="false"></textarea>
        <div class="nt-row"><button id="nt_save">Зберегти</button><button id="nt_cancel">Скасувати</button></div>
      </div>
      <div id="nt_list"></div>
    </div>
  `,

  async init(container) {
    box = container;
    if (!document.getElementById("style-notes")) {
      const style = document.createElement("style");
      style.id = "style-notes";
      style.textContent = this.styles;
      document.head.appendChild(style);
    }
    container.innerHTML = this.template;
    await load();
    $("#nt_q").oninput = render;
    $("#nt_add").onclick = () => openForm(null);
    $("#nt_cancel").onclick = () => { $("#nt_form").hidden = true; };
    $("#nt_save").onclick = submit;
    render();
  },

  async getData() { return { items }; },
  async setData(data) { items = (data && data.items) || []; await save(); },
  async resetData() { items = []; await save(); }
};
