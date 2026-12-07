// write.js — the writing view: chapters, text and blocks, settings panel.
import { state, emit, markDirty, restartStory } from "../state.js";
import { tget, tset, ORIG, newBlock, findBlock, BLOCK_LABEL, nachweisRows, PARTS, PART_LABEL, hasPart, setPart, SUGGEST } from "../model.js";
import { card, schema, presetBlock, MENU } from "../blocks.js";
import { renderForm, h } from "../forms.js";
import { command, closePopup } from "../richtext.js";
import { blockMenu, chapterSlug, refreshCitations } from "./common.js";
import { esc, icon, debounce, ask } from "../lib/util.js";
import { t } from "../lib/i18n.js";

const COVER = "__cover", SETTINGS = "__settings";

export function renderWrite(root) {
  const story = state.story;
  const valid = (id) => (id === COVER && hasPart(story, "cover")) || id === SETTINGS || story.chapters.some((c) => c.id === id);
  if (!state.chapterId || !valid(state.chapterId))
    state.chapterId = story.chapters[0] ? story.chapters[0].id : hasPart(story, "cover") ? COVER : null;
  root.innerHTML = `
    <nav class="side" aria-label="${t("chapters")}"></nav>
    <main class="center">
      <div class="fmt" role="toolbar" aria-label="Textformat">
        <button data-cmd="bold" aria-label="Fett"><b>B</b></button>
        <button data-cmd="italic" aria-label="Kursiv"><i>I</i></button>
        <button data-cmd="superscript" aria-label="Hochgestellt">m<sup>3</sup></button>
        <button data-cmd="subscript" aria-label="Tiefgestellt">CO<sub>2</sub></button>
        <span class="sep"></span>
        <button data-cmd="insertUnorderedList" aria-label="Aufzählung">${icon("list", 16)}</button>
        <button data-cmd="insertOrderedList" aria-label="Nummerierte Liste">1.</button>
        <button data-cmd="link" aria-label="Link">${icon("link", 16)}</button>
        <button data-cmd="removeFormat" aria-label="Formatierung entfernen">T<sub>x</sub></button>
        <span class="sep"></span>
        <button data-cmd="cite" class="fmt-cite">Zitieren <span class="muted">@</span></button>
        <span class="fmt-tip">«@» oder «\\cite{» tippen – Quellen werden vorgeschlagen${state.lang !== ORIG(story) ? ` · Sie bearbeiten die Fassung <b>${state.lang.toUpperCase()}</b>` : ""}</span>
      </div>
      <div class="doc-wrap"><article class="doc" lang="${state.lang}"></article></div>
    </main>
    <aside class="inspector" aria-label="Einstellungen"></aside>`;
  root.querySelector(".fmt").addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
  root.querySelector(".fmt").addEventListener("click", (e) => { const b = e.target.closest("[data-cmd]"); if (b) command(b.dataset.cmd); });
  renderSide(root.querySelector(".side"));
  renderDoc(root.querySelector(".doc"));
  renderInspector(root.querySelector(".inspector"));
}

// ------------------------------------------------------------ chapters (left pane)
function renderSide(el) {
  const story = state.story, lang = state.lang, orig = ORIG(story);
  const rows = hasPart(story, "bildnachweise") ? nachweisRows(story, orig) : [];
  const open = rows.filter((r) => r.status === "missing").length;
  const start = story.settings.start;
  const x = (k) => `<button class="side-x" data-rm="${k}" aria-label="${PART_LABEL[k]} entfernen" title="${PART_LABEL[k]} entfernen">&times;</button>`;
  const autoItem = (k, view, extra) => hasPart(story, k)
    ? `<div class="side-row"><a href="#" data-view="${view}" class="side-item">${PART_LABEL[k]} ${extra || ""}</a>${x(k)}</div>` : "";
  const sugg = story.settings.suggestions || [];
  const removed = PARTS.filter(([k]) => !hasPart(story, k) && !sugg.includes(k));
  el.innerHTML = `
    <div class="side-start" role="group" aria-label="Neu beginnen">
      <span class="side-start-l">Neu beginnen</span>
      <button class="side-start-b${start === "blank" ? " is-on" : ""}" data-start="blank">Leere Story</button>
      <button class="side-start-b${start === "storymap" ? " is-on" : ""}" data-start="storymap">Storymap</button>
    </div>
    <div class="side-h">${t("chapters")}</div>
    ${hasPart(story, "cover") ? `<div class="side-row"><a href="#" data-ch="${COVER}" class="side-item${state.chapterId === COVER ? " is-on" : ""}">Titelbild</a>${x("cover")}</div>` : ""}
    <ol class="side-list">${story.chapters.map((c) => `
      <li><a href="#" data-ch="${c.id}" class="side-item${c.id === state.chapterId ? " is-on" : ""}" ${c.id === state.chapterId ? 'aria-current="page"' : ""}>
        <span>${esc(tget(c.nav, lang, orig) || "Ohne Titel")}</span><span class="muted">${c.blocks.length}</span></a></li>`).join("")}
    </ol>
    <button class="side-add" id="add-ch">${t("addChapter")}</button>
    ${hasPart(story, "quellen") || hasPart(story, "bildnachweise") || hasPart(story, "tabellennachweise") ? `<div class="side-h">${t("auto")}</div>` : ""}
    ${autoItem("quellen", "quellen", `<span class="muted">${state.citer ? state.citer.usedOrder.length : 0}</span>`)}
    ${autoItem("bildnachweise", "nachweise", `<span class="${open ? "warn" : "muted"}">${rows.length}${open ? " · " + open + " offen" : ""}</span>`)}
    ${autoItem("tabellennachweise", "nachweise", "")}
    ${removed.length ? `<label class="side-readd"><span class="sr-only">Entfernten Teil wieder hinzufügen</span><select id="readd">
      <option value="">+ Wieder hinzufügen …</option>${removed.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label>` : ""}
    ${sugg.length ? `<div class="side-h">Vorgeschlagene Bausteine</div>
      <ul class="side-sugg">${sugg.filter((k) => SUGGEST[k]).map((k) => `<li><button class="sugg-add" data-add="${k}" title="${SUGGEST[k].label} hinzufügen">
        <span aria-hidden="true">+</span> ${SUGGEST[k].label}</button><button class="side-x" data-drop="${k}" aria-label="Vorschlag ${SUGGEST[k].label} entfernen" title="Vorschlag entfernen">&times;</button></li>`).join("")}</ul>` : ""}
    <div class="side-h">Story</div>
    <a href="#" data-ch="${SETTINGS}" class="side-item${state.chapterId === SETTINGS ? " is-on" : ""}">Kopfzeile, Fusszeile, Sprachen</a>
    <a href="#" data-view="bausteine" class="side-item">Alle Bausteine</a>
    <p class="side-note">Quellen: nur zitierte Einträge (APA 6). Nachweise: Vorschläge aus den Bausteinen, anpassbar. Mit × entfernte Teile kommen über «Wieder hinzufügen» zurück.</p>`;
  el.onclick = async (e) => {
    const rm = e.target.closest("[data-rm]"), drop = e.target.closest("[data-drop]"), add = e.target.closest("[data-add]");
    const st = e.target.closest("[data-start]");
    if (st) return startOver(st.dataset.start);
    if (rm) return removePart(rm.dataset.rm);
    if (drop) { story.settings.suggestions = sugg.filter((k) => k !== drop.dataset.drop); markDirty(); emit("view"); return; }
    if (add) return addSuggestion(add.dataset.add);
    const a = e.target.closest("a");
    if (a) {
      e.preventDefault();
      if (a.dataset.view) { state.view = a.dataset.view; emit("view"); return; }
      state.chapterId = a.dataset.ch; state.blockId = null; emit("view");
    }
  };
  const re = el.querySelector("#readd");
  if (re) re.onchange = () => { if (re.value) addPart(re.value); };
  el.querySelector("#add-ch").onclick = () => addChapter();
}

function addChapter(blocks) {
  const story = state.story, lang = state.lang;
  const id = chapterSlug("kapitel", story.chapters.map((c) => c.id));
  story.chapters.push({ id, nav: { [lang]: "Neues Kapitel" }, title: { [lang]: "Neues Kapitel" }, blocks: blocks || [newBlock("text", lang)] });
  state.chapterId = id; state.blockId = null; markDirty(); emit("view");
  return story.chapters[story.chapters.length - 1];
}
function addPart(k) {
  const story = state.story;
  setPart(story, k, true);
  if (story.settings.suggestions) story.settings.suggestions = story.settings.suggestions.filter((x) => x !== k);
  if (k === "cover") { state.chapterId = COVER; state.blockId = null; }
  markDirty(); emit("view");
}
async function removePart(k) {
  const what = PART_LABEL[k];
  if (!(await ask(`${what} aus der Story entfernen? Die Angaben bleiben gespeichert und sind wieder da, wenn Sie «${what}» später wieder hinzufügen.`, { ok: "Entfernen", danger: true }))) return;
  setPart(state.story, k, false);
  if (k === "cover" && state.chapterId === COVER) state.chapterId = null;
  markDirty(); emit("view");
}
function addSuggestion(k) {
  const story = state.story, sg = SUGGEST[k];
  if (!sg) return;
  if (sg.part) return addPart(k);
  story.settings.suggestions = (story.settings.suggestions || []).filter((x) => x !== k);
  if (k === "chapter") { addChapter(); return; }
  let ch = story.chapters.find((c) => c.id === state.chapterId);
  if (!ch) ch = story.chapters[story.chapters.length - 1] || addChapter([]);
  const b = newBlock(k, state.lang);
  ch.blocks.push(b);
  state.chapterId = ch.id; state.blockId = b.id; markDirty();
  if (k === "map" || k === "tour") { state.tourBlockId = b.id; state.view = "tour"; }
  emit("view");
}
async function startOver(kind) {
  const name = kind === "blank" ? "«Leere Story»" : "«Storymap» (die Vorlage)";
  if (!(await ask(`Die Story im Studio durch ${name} ersetzen? Alle Kapitel, Bausteine und das Titelbild werden ersetzt; die Quellen-Bibliothek (quellen.bib) bleibt. Im Repository ändert sich erst etwas, wenn Sie speichern.`, { ok: "Ersetzen", danger: true }))) return;
  restartStory(kind);
  state.view = "write"; emit("all");
}

// ------------------------------------------------------------ document
function renderDoc(el) {
  const story = state.story, lang = state.lang;
  if (state.chapterId === COVER) return renderCover(el);
  if (state.chapterId === SETTINGS) return renderFrame(el);
  const ch = story.chapters.find((c) => c.id === state.chapterId);
  if (!ch) return renderEmpty(el);
  const orig = ORIG(story);
  el.innerHTML = "";
  const nav = h("input", { class: "nav-input", value: tget(ch.nav, lang), placeholder: tget(ch.nav, orig), lang, "aria-label": "Name in der Navigation" });
  nav.addEventListener("input", () => { tset(ch.nav, lang, nav.value, orig); markDirty(); refreshSide(); });
  const title = h("input", { class: "ch-title", value: tget(ch.title, lang), placeholder: tget(ch.title, orig) || "Kapiteltitel", lang, "aria-label": "Kapiteltitel" });
  title.addEventListener("input", () => { tset(ch.title, lang, title.value, orig); markDirty(); });
  const idx = story.chapters.indexOf(ch);
  const tools = h("div", { class: "ch-tools" },
    h("button", { class: "btn btn-small", disabled: idx === 0, onclick: () => moveChapter(ch, -1), "aria-label": "Kapitel nach oben" }, icon("up", 14)),
    h("button", { class: "btn btn-small", disabled: idx === story.chapters.length - 1, onclick: () => moveChapter(ch, 1), "aria-label": "Kapitel nach unten" }, icon("down", 14)),
    h("button", { class: "btn btn-small btn-danger", onclick: () => deleteChapter(ch) }, "Kapitel löschen"));
  el.append(h("div", { class: "ch-head" }, h("label", { class: "ch-nav" }, h("span", { class: "muted small" }, "Navigation: "), nav), tools), title);
  el.appendChild(insertLine(ch, 0));
  ch.blocks.forEach((b, i) => { el.appendChild(blockWrap(ch, b, i)); el.appendChild(insertLine(ch, i + 1)); });
}

function blockWrap(ch, b, i) {
  const sel = b.id === state.blockId;
  const w = h("section", { class: "blk blk-" + b.type + (sel ? " is-sel" : ""), "data-id": b.id, "aria-label": BLOCK_LABEL[b.type] });
  const bar = h("div", { class: "blk-bar" },
    h("span", { class: "blk-tag" }, BLOCK_LABEL[b.type] + (b.width && b.width !== "standard" ? ` · ${b.width === "wide" ? "Breit" : "Ganze Breite"}` : "")),
    h("button", { class: "icon-btn", "aria-label": "Nach oben", disabled: i === 0, onclick: (e) => { e.stopPropagation(); moveBlock(ch, i, -1); } }, h("span", { html: icon("up", 14) })),
    h("button", { class: "icon-btn", "aria-label": "Nach unten", disabled: i === ch.blocks.length - 1, onclick: (e) => { e.stopPropagation(); moveBlock(ch, i, 1); } }, h("span", { html: icon("down", 14) })),
    h("button", { class: "icon-btn", "aria-label": "Duplizieren", onclick: (e) => { e.stopPropagation(); duplicate(ch, i); } }, h("span", { html: icon("copy", 14) })),
    h("button", { class: "icon-btn", "aria-label": "Löschen", onclick: (e) => { e.stopPropagation(); removeBlock(ch, i); } }, h("span", { html: icon("trash", 14) })));
  w.appendChild(bar);
  w.appendChild(card(b, { lang: state.lang, onChange: () => { refreshCitationsSoon(); } }));
  w.addEventListener("focusin", () => select(b.id));
  w.addEventListener("click", () => select(b.id));
  return w;
}

function insertLine(ch, at) {
  const btn = h("button", { class: "ins-btn", "aria-label": t("insert") }, "+");
  btn.addEventListener("click", () => blockMenu(btn, (type, preset) => {
    const b = presetBlock(newBlock(type, state.lang), preset);
    ch.blocks.splice(at, 0, b);
    state.blockId = b.id; markDirty(); emit("view");
    if (type === "map" || type === "tour") { state.tourBlockId = b.id; state.view = "tour"; emit("view"); }
  }));
  return h("div", { class: "ins" }, btn, h("span", { class: "ins-line" }));
}

function select(id) {
  if (state.blockId === id) return;
  state.blockId = id;
  document.querySelectorAll(".blk").forEach((x) => x.classList.toggle("is-sel", x.dataset.id === id));
  renderInspector(document.querySelector(".inspector"));
}

const refreshCitationsSoon = debounce(() => refreshCitations(), 600);
function refreshSide() { const s = document.querySelector(".side"); if (s) renderSide(s); }
const refreshCard = debounce((id) => {
  const x = findBlock(state.story, id);
  const w = document.querySelector(`.blk[data-id="${id}"]`);
  if (!x || !w || w.contains(document.activeElement)) return;
  w.replaceWith(blockWrap(x.ch, x.b, x.bi));
}, 250);

function moveBlock(ch, i, d) {
  const j = i + d; if (j < 0 || j >= ch.blocks.length) return;
  [ch.blocks[i], ch.blocks[j]] = [ch.blocks[j], ch.blocks[i]]; markDirty(); emit("view");
}
function duplicate(ch, i) {
  const c = JSON.parse(JSON.stringify(ch.blocks[i]));
  c.id = c.type.slice(0, 3) + Math.random().toString(36).slice(2, 8);
  ch.blocks.splice(i + 1, 0, c); state.blockId = c.id; markDirty(); emit("view");
}
async function removeBlock(ch, i) {
  const b = ch.blocks[i];
  if (!(await ask(`${BLOCK_LABEL[b.type]} wirklich löschen?`, { ok: "Löschen", danger: true }))) return;
  ch.blocks.splice(i, 1); if (state.blockId === b.id) state.blockId = null; markDirty(); emit("view");
}
function moveChapter(ch, d) {
  const a = state.story.chapters, i = a.indexOf(ch), j = i + d;
  [a[i], a[j]] = [a[j], a[i]]; markDirty(); emit("view");
}
async function deleteChapter(ch) {
  if (!(await ask(`Kapitel «${tget(ch.nav, state.lang, ORIG(state.story))}» mit ${ch.blocks.length} Bausteinen löschen?`, { ok: "Löschen", danger: true }))) return;
  const a = state.story.chapters; a.splice(a.indexOf(ch), 1);
  state.chapterId = a[0] ? a[0].id : hasPart(state.story, "cover") ? COVER : null; markDirty(); emit("view");
}

// ------------------------------------------------------------ inspector
function renderInspector(el) {
  if (!el) return;
  closePopup();
  el.innerHTML = "";
  if (state.chapterId === COVER || state.chapterId === SETTINGS) return renderSettingsPanel(el);
  const x = state.blockId && findBlock(state.story, state.blockId);
  if (!x) {
    const ch = state.story.chapters.find((c) => c.id === state.chapterId);
    if (!ch) return renderSettingsPanel(el);
    el.append(h("div", { class: "insp-head" }, h("div", {}, h("div", { class: "muted small" }, "Kapitel"), h("h2", {}, tget(ch.nav, state.lang, ORIG(state.story))))),
      renderForm(ch, [
        { key: "id", label: "Adresse des Kapitels (Anker)", type: "text", help: "Wird zu …/de/#" + ch.id + " – nur Kleinbuchstaben, Ziffern und Bindestriche." },
        { type: "note", label: "Einen Baustein anklicken, um ihn hier einzustellen. Neue Bausteine mit «+» zwischen den Absätzen einfügen." }],
        { onChange: (k) => { if (k === "id") { ch.id = ch.id.toLowerCase().replace(/[^a-z0-9-]/g, "-"); state.chapterId = ch.id; } } }));
    return;
  }
  const b = x.b;
  el.append(h("div", { class: "insp-head" },
    h("div", {}, h("div", { class: "muted small" }, "Ausgewählter Baustein"), h("h2", {}, BLOCK_LABEL[b.type])),
    h("button", { class: "btn btn-small btn-danger", onclick: () => removeBlock(x.ch, x.bi) }, "Entfernen")));
  el.appendChild(renderForm(b, schema(b), { onChange: (k, rerender) => {
    refreshCard(b.id);
    if (k === "sources") refreshCitationsSoon();
    if (rerender) renderInspector(el);
  } }));
  if (state.lang !== ORIG(state.story)) el.appendChild(h("p", { class: "alert alert-info" }, `Sie bearbeiten die Fassung ${state.lang.toUpperCase()}. Leere Felder zeigen das Original als Hinweis.`));
}

// ------------------------------------------------------------ cover & story settings
function renderCover(el) {
  const story = state.story;
  el.innerHTML = "";
  el.append(h("h2", { class: "doc-h" }, "Titelbild"),
    renderForm(story.cover, [
      { key: "title", label: "Titel", type: "i18n" },
      { key: "subtitle", label: "Untertitel", type: "i18n" },
      { key: "byline", label: "Autor/in", type: "text" },
      { key: "image", label: "Titelbild", type: "media", accept: "image/*" },
      { key: "alt", label: "Alt-Text des Titelbilds", type: "i18n" },
      { key: "creditLabel", label: "Beschreibung im Bildnachweis", type: "i18n" },
      { key: "credit", label: "Bildnachweis", type: "credit" },
    ]),
    h("p", { class: "muted small" }, "Kopfzeile (Logo) und Fusszeile: links unter «Story»."));
}

function renderFrame(el) {
  const story = state.story;
  el.innerHTML = "";
  el.append(h("h2", { class: "doc-h" }, "Kopfzeile und Fusszeile"),
    renderForm(story.settings, [
      { key: "logo", label: "Logo", type: "media", accept: "image/*" },
      { key: "logoAlt", label: "Name hinter dem Logo (für Screenreader)", type: "text" },
      { key: "logoHref", label: "Link des Logos", type: "url", placeholder: "https://…" },
      { key: "footer", label: "Fusszeile", type: "i18n" },
    ]));
}

// empty story: no chapter and no cover yet
function renderEmpty(el) {
  const story = state.story, sugg = (story.settings.suggestions || []).filter((k) => SUGGEST[k]);
  el.innerHTML = "";
  const grid = h("div", { class: "empty-grid" });
  sugg.forEach((k) => {
    const sg = SUGGEST[k];
    const add = h("button", { class: "empty-card", onclick: () => addSuggestion(k) },
      h("span", { class: "empty-ic", html: icon(sg.icon, 22) }), h("span", {}, sg.label), h("span", { class: "muted small" }, "Hinzufügen"));
    const x = h("button", { class: "empty-x", "aria-label": `Vorschlag ${sg.label} entfernen`, title: "Vorschlag entfernen",
      onclick: () => { story.settings.suggestions = story.settings.suggestions.filter((y) => y !== k); markDirty(); emit("view"); } }, "×");
    grid.appendChild(h("div", { class: "empty-cell" }, add, x));
  });
  el.append(h("div", { class: "empty" },
    h("h2", { class: "doc-h" }, "Leere Story"),
    h("p", { class: "muted" }, sugg.length
      ? "Womit soll die Story beginnen? Vorschläge anklicken, um sie hinzuzufügen, oder mit × aus der Liste nehmen. Alles lässt sich später wieder entfernen."
      : "Noch keine Inhalte. Links ein Kapitel hinzufügen oder mit «Storymap» die Vorlage laden."),
    sugg.length ? grid : "",
    h("div", { class: "empty-actions" },
      h("button", { class: "btn btn-primary", onclick: () => addChapter() }, "+ Kapitel hinzufügen"),
      !hasPart(story, "cover") ? h("button", { class: "btn", onclick: () => addPart("cover") }, "+ Titelbild") : "")));
}

function renderSettingsPanel(el) {
  const s = state.story.settings;
  const langs = h("div", { class: "f" }, h("span", { class: "f-label" }, "Sprachen der Story"));
  s.languages.forEach((l, i) => {
    const row = h("div", { class: "f-row" },
      h("span", { class: "chip" + (l.code === ORIG(state.story) ? " chip-info" : "") }, l.code.toUpperCase()),
      h("span", {}, l.label + (l.code === ORIG(state.story) ? " (Original)" : "")),
      l.code !== ORIG(state.story) ? h("button", { class: "btn btn-small", onclick: async () => {
        if (!(await ask(`Sprache ${l.label} entfernen? Übersetzte Texte bleiben in der Datei, werden aber nicht mehr veröffentlicht.`, { ok: "Entfernen", danger: true }))) return;
        s.languages.splice(i, 1); markDirty(); state.lang = ORIG(state.story); emit("langs");
      } }, "Entfernen") : null);
    langs.appendChild(row);
  });
  const add = h("select", { "aria-label": "Sprache hinzufügen" }, h("option", { value: "" }, "+ Sprache hinzufügen"),
    ...[["fr", "Français"], ["de", "Deutsch"], ["it", "Italiano"], ["en", "English"], ["rm", "Rumantsch"]]
      .filter(([c]) => !s.languages.some((l) => l.code === c)).map(([c, l]) => h("option", { value: c }, l)));
  add.addEventListener("change", () => {
    if (!add.value) return;
    s.languages.push({ code: add.value, path: add.value, label: add.options[add.selectedIndex].text });
    markDirty(); emit("langs");
  });
  langs.appendChild(add);
  el.append(h("div", { class: "insp-head" }, h("h2", {}, "Story-Einstellungen")), langs,
    h("p", { class: "f-help" }, "Adresse (Domain, …/de/, …/fr/) und Veröffentlichen: im Bereich «Veröffentlichen»."));
}
