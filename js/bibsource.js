// bibsource.js — where a "Bibliografie" block gets its BibTeX text from:
//   library  content/quellen.bib (the same library as the citations)
//   file     its own .bib file in the repository (e.g. a Zotero / Better BibTeX export)
//   zotero   a Zotero library or collection online (Zotero web API, format=biblatex)
//   link     a .bib file behind a direct download link
// zotero and link: the story repo checks them every hour and rebuilds when they changed;
// the last downloaded copy is data/snapshot/bib-<id>.bib (also the studio's fallback when
// the browser may not load the address itself)
import { state, readRepoText } from "./state.js";
import { fetchZoteroBib, fetchBibLink } from "./lib/cite.js";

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
    r = { bib: "", error: /Failed to fetch|NetworkError|Load failed/i.test(e.message || "")
      ? "Der Browser darf diese Adresse nicht direkt laden (der Server erlaubt es nicht)." : (e.message || String(e)) };
  }
  // fallback: the copy the last build downloaded
  if (r.error && (b.source === "link" || b.source === "zotero")) {
    const snap = await readRepoText(`data/snapshot/bib-${b.id}.bib`).catch(() => "");
    if (snap) r = { bib: snap, note: r.error + " Angezeigt wird die beim letzten Build geladene Fassung." };
  }
  r.at = new Date();
  cache.set(id, r);
  return r;
}
