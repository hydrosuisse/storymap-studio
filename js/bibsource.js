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
    const snap = await readSnapshot(b.id);
    if (snap) r = { bib: snap, blocked: r.blocked, note: (r.blocked ? "Der Browser darf den Link nicht direkt laden." : r.error) + " Angezeigt wird die zuletzt über GitHub geladene Fassung." };
  }
  r.at = new Date();
  cache.set(id, r);
  return r;
}

// copy of the last download: on the draft branch, else on the main branch (where the
// daily build and «Fetch bibliography» keep it)
async function readSnapshot(id) {
  const path = `data/snapshot/bib-${id}.bib`;
  if (state.mode !== "github") return readRepoText(path).catch(() => "");
  for (const br of [...new Set([state.branch, state.main])]) {
    const t = await state.gh.readText(path, br).catch(() => null);
    if (t) return t;
  }
  return "";
}

// The browser may not load the file (no CORS on OneDrive/SharePoint and others): ask the
// story repository to fetch it. The studio commits data/bib-requests/<id>.json to the main
// branch (where the workflow surely exists; the token's «Contents» permission is enough);
// bib-fetch.yml downloads the file to data/snapshot/bib-<id>.bib and answers with
// data/bib-requests/<id>.done.txt or <id>.error.txt (first line: time of the request).
export async function requestViaGitHub(b, onStatus = () => {}) {
  if (state.mode !== "github") throw new Error("Nur mit einem verbundenen Repository möglich (nicht in der Demo).");
  const br = state.main;
  const req = { id: b.id, source: b.source, link: b.link || "", url: b.url || "", secret: b.secret || "", at: new Date().toISOString() };
  onStatus("Auftrag an GitHub …");
  await state.gh.commit(br, `Bibliografie ${b.id}: Datei über GitHub laden`,
    [{ path: `data/bib-requests/${b.id}.json`, content: utf8ToB64(JSON.stringify(req, null, 2) + "\n") }]);
  const t0 = Date.now();
  while (Date.now() - t0 < 4 * 60 * 1000) {
    await new Promise((res) => setTimeout(res, 6000));
    onStatus(`GitHub lädt die Datei … (${Math.round((Date.now() - t0) / 1000)} s, meist unter einer Minute)`);
    const [done, failed] = await Promise.all([
      state.gh.readText(`data/bib-requests/${b.id}.done.txt`, br).catch(() => null),
      state.gh.readText(`data/bib-requests/${b.id}.error.txt`, br).catch(() => null)]);
    if (failed && failed.startsWith(req.at)) throw new Error("GitHub konnte die Datei nicht laden: " + failed.split("\n").slice(1).join(" ").trim());
    if (done && done.startsWith(req.at)) {
      const bib = await state.gh.readText(`data/snapshot/bib-${b.id}.bib`, br);
      const r = { bib, at: new Date(), viaGitHub: true };
      cache.set(sourceId(b), r);
      return r;
    }
  }
  throw new Error(`Keine Antwort nach 4 Minuten. Im Repository unter Actions → «Fetch bibliography» prüfen, ob ein Lauf auf «${br}» gestartet wurde (die Datei .github/workflows/bib-fetch.yml muss auf «${br}» liegen).`);
}
