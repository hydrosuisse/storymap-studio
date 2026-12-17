// bibsource.js — where a "Bibliografie" block gets its BibTeX text from:
//   library  content/quellen.bib (the same library as the citations)
//   file     its own .bib file in the repository (e.g. a Zotero / Better BibTeX export)
//   zotero   a Zotero library or collection online (Zotero web API, format=biblatex)
//   link     a .bib file behind a direct download link
// zotero and link: the story repo's daily build downloads them again (new entries go online the next morning);
// the last downloaded copy is data/snapshot/bib-<id>.bib (also the studio's fallback when
// the browser may not load the address itself)
import { state, readRepoText } from "./state.js";
import { fetchZoteroBib, fetchBibLink } from "./lib/cite.js";
import { utf8ToB64 } from "./lib/util.js";

const cache = new Map();        // source id -> { bib, total, at, error }
export const sessionKeys = new Map();   // Zotero API key per URL, this browser session only (never saved)

const sourceId = (b) => (b.source === "library" ? "library" : b.source === "file" ? "file:" + b.file
  : b.source === "link" ? "link:" + b.link : "zotero:" + b.url);

export function cachedBib(b) {
  if (b.source === "library") return { bib: state.bib || "" };
  return cache.get(sourceId(b)) || null;
}

export async function loadBib(b, { refresh = false } = {}) {
  if (b.source === "library") return { bib: state.bib || "" };
  const id = sourceId(b);
  if (!refresh && cache.has(id)) return cache.get(id);
  let r;
  try {
    if (b.source === "file") {
      const t = b.file ? await readRepoText(b.file) : "";
      r = t ? { bib: t } : { bib: "", error: b.file ? "Datei nicht gefunden." : "Noch keine Datei." };
    } else if (b.source === "link") {
      r = b.link ? await fetchBibLink(b.link) : { bib: "", error: "Noch kein Link." };
    } else {
      if (!b.url) r = { bib: "", error: "Noch keine Adresse." };
      else r = await fetchZoteroBib(b.url, { apiKey: sessionKeys.get(b.url) || "" });
    }
  } catch (e) {
    const blocked = /Failed to fetch|NetworkError|Load failed/i.test(e.message || "");
    r = { bib: "", blocked, error: blocked
      ? "Der Server der Datei (z. B. OneDrive/SharePoint) lässt den Browser nicht direkt zugreifen. «Über GitHub laden» holt die Datei stattdessen über das Repository – auf der veröffentlichten Seite funktioniert der Link ohnehin."
      : (e.message || String(e)) };
  }
  // fallback: the copy the last build downloaded
  if (r.error && (b.source === "link" || b.source === "zotero")) {
    const snap = await readRepoText(`data/snapshot/bib-${b.id}.bib`).catch(() => "");
    if (snap) r = { bib: snap, blocked: r.blocked, note: (r.blocked ? "Der Browser darf den Link nicht direkt laden." : r.error) + " Angezeigt wird die zuletzt über GitHub geladene Fassung." };
  }
  r.at = new Date();
  cache.set(id, r);
  return r;
}

// The browser may not load the file (no CORS on OneDrive/SharePoint and others): ask the
// story repository to fetch it. The studio commits data/bib-requests/<id>.json (needs only
// the «Contents» permission of the token); the workflow bib-fetch.yml downloads the file,
// commits data/snapshot/bib-<id>.bib and the studio waits for it.
export async function requestViaGitHub(b, onStatus = () => {}) {
  if (state.mode !== "github") throw new Error("Nur mit einem verbundenen Repository möglich (nicht in der Demo).");
  const snapPath = `data/snapshot/bib-${b.id}.bib`;
  const before = await state.gh.fileSha(snapPath, state.branch).catch(() => null);
  const req = { id: b.id, source: b.source, link: b.link || "", url: b.url || "", secret: b.secret || "", at: new Date().toISOString() };
  onStatus("Auftrag an GitHub …");
  await state.gh.commit(state.branch, `Bibliografie ${b.id}: Datei über GitHub laden`,
    [{ path: `data/bib-requests/${b.id}.json`, content: utf8ToB64(JSON.stringify(req, null, 2) + "\n") }]);
  const t0 = Date.now();
  while (Date.now() - t0 < 4 * 60 * 1000) {
    await new Promise((res) => setTimeout(res, 6000));
    const s = Math.round((Date.now() - t0) / 1000);
    onStatus(`GitHub lädt die Datei … (${s} s, meist unter einer Minute)`);
    const failed = await state.gh.readText(`data/bib-requests/${b.id}.error.txt`, state.branch).catch(() => null);
    if (failed && failed.includes(req.at)) throw new Error(failed.split("\n").slice(1).join(" ").trim() || "Download fehlgeschlagen.");
    const now = await state.gh.fileSha(snapPath, state.branch).catch(() => null);
    if (now && now !== before) {
      const bib = await state.gh.readText(snapPath, state.branch);
      const r = { bib, at: new Date(), viaGitHub: true };
      cache.set(sourceId(b), r);
      return r;
    }
  }
  throw new Error("Keine Antwort nach 4 Minuten. Unter Actions → «Fetch bibliography» im Repository nachsehen.");
}
