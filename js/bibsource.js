// bibsource.js — where a "Bibliografie" block gets its BibTeX text from:
//   library  content/quellen.bib (the same library as the citations)
//   file     its own .bib file in the repository (e.g. a Zotero / Better BibTeX export)
//   zotero   a Zotero library or collection online (Zotero web API, format=biblatex);
//            the build fetches it again every day and keeps a copy as a fallback
import { state, readRepoText } from "./state.js";
import { fetchZoteroBib } from "./lib/cite.js";

const cache = new Map();        // source id -> { bib, total, at, error }
export const sessionKeys = new Map();   // Zotero API key per URL, this browser session only (never saved)

const sourceId = (b) => (b.source === "library" ? "library" : b.source === "file" ? "file:" + b.file : "zotero:" + b.url);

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
    } else {
      if (!b.url) r = { bib: "", error: "Noch keine Adresse." };
      else r = await fetchZoteroBib(b.url, { apiKey: sessionKeys.get(b.url) || "" });
    }
  } catch (e) { r = { bib: "", error: e.message || String(e) }; }
  r.at = new Date();
  cache.set(id, r);
  return r;
}
