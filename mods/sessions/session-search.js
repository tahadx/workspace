// Sessions search: the fuzzy matching the sessions sheet uses, and the place
// family every match brings with it.
//
// A session is one agent session. The sheet searches its session title, its
// agent/program, its space, its worktree branch and folder, and its session
// id. A match is never drawn bare: the session's repo space and its worktree
// siblings come along as related rows, so searching "volt" shows the sessions in
// volt and in its other worktrees, and searching one worktree branch shows the
// other checkouts it belongs to. The matching rule mirrors the spaces sheet
// (workspace-engine.js), so the two sheets rank the same way.

export const SEP = "\u001f";

export const termsOf = (q) => String(q ?? "").toLowerCase().split(/\s+/).filter(Boolean);

export function scoreTerms(terms, fields) {
  const one = (text, term) => {
    if (!text) return -Infinity;
    const t = String(text).toLowerCase();
    if (t === term) return 100;
    if (t.startsWith(term)) return 80 - Math.min(10, t.length - term.length);
    if (t.split(/[\/\s._-]+/).some((w) => w.startsWith(term))) return 60;
    const i = t.indexOf(term);
    return i >= 0 ? 40 - Math.min(25, i) : -Infinity;
  };
  let total = 0;
  for (const term of terms) {
    let hit = -Infinity;
    for (const [value, weight] of fields) {
      const sc = one(value, term);
      if (sc > -Infinity) hit = Math.max(hit, sc * weight);
    }
    if (hit === -Infinity) return -Infinity;
    total += hit;
  }
  return total;
}

// The query's own characters in a row label step forward, like the spaces
// sheet's marks. Long labels keep one truncated run instead of splitting.
export function markParts(text, terms) {
  const s = String(text ?? "");
  if (!terms?.length || s.length > 30) return null;
  const lower = s.toLowerCase();
  const hits = [];
  for (const term of terms) {
    for (let i = lower.indexOf(term); i >= 0 && hits.length < 32; i = lower.indexOf(term, i + term.length)) {
      hits.push([i, i + term.length]);
    }
  }
  if (!hits.length) return null;
  hits.sort((a, b) => a[0] - b[0]);
  const run = [];
  for (const [a, b] of hits) {
    const last = run.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else run.push([a, b]);
  }
  const parts = [];
  let at = 0;
  for (const [a, b] of run) {
    if (a > at) parts.push([s.slice(at, a), false]);
    if (b > a) parts.push([s.slice(a, b), true]);
    at = b;
  }
  if (at < s.length) parts.push([s.slice(at), false]);
  return parts;
}

const norm = (p) => String(p ?? "").replace(/\\/g, "/");
export const tidyPath = (p) => norm(p).replace(/\/+$/, "");
export const base = (p) => tidyPath(p).split("/").pop() ?? "";
const statusWord = (st) => (st === "blocked" ? "needs you" : st ?? "idle");

function mainOfKey(key) {
  if (!key) return null;
  const s = String(key);
  const i = s.indexOf(SEP);
  return i >= 0 ? s.slice(i + 1) : s;
}

// One entry per session with the place facts the sheet draws and searches.
// `spacesList` and `state` are the live spaces() and shared("workspace.state")
// snapshots, passed in so this stays pure and testable.
export function buildSessionIndex(rows, spacesList = [], state = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const allSpaces = Array.isArray(spacesList) ? spacesList.filter(Boolean) : [];
  const byId = new Map(allSpaces.map((s) => [s.id, s]));
  const records = state && state.spaces && typeof state.spaces === "object" ? state.spaces : {};
  const git = state && state.git && typeof state.git === "object" ? state.git : {};
  const trees = state && state.trees && typeof state.trees === "object" ? state.trees : {};
  const recOf = (id) => (id ? records[id] ?? null : null);
  const gitAt = (machine, folder) => {
    const f = tidyPath(folder);
    if (!f) return null;
    const m = machine ?? "";
    return git[`${m}${SEP}${f}`] ?? git[`null${SEP}${f}`] ?? null;
  };
  const treeAt = (folder) => {
    const f = tidyPath(folder);
    if (!f) return null;
    for (const [key, items] of Object.entries(trees)) {
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        if (item && !item.main && tidyPath(item.path) === f) return { key, item };
      }
    }
    return null;
  };

  const families = new Map();
  const entries = list.map((row) => {
    const space = row?.spaceId ? byId.get(row.spaceId) ?? null : null;
    const rec = recOf(row?.spaceId);
    const folder = row?.spaceFolder || space?.folder || row?.cwd || "";
    const cwd = row?.cwd || folder;
    const machine = row?.machine ?? space?.machine ?? null;
    const g = gitAt(machine, cwd) || gitAt(machine, folder) || null;
    const tree = treeAt(cwd) || treeAt(folder) || null;
    const recordMain = rec?.main ?? mainOfKey(rec?.groupKey);
    const gitRepoKey = g?.repo ?? null;
    const groupKey = rec?.groupKey ?? gitRepoKey ?? tree?.key ?? null;
    const main = recordMain
      || (g && !g.linked ? g.root ?? null : null)
      || mainOfKey(gitRepoKey)
      || mainOfKey(tree?.key)
      || null;
    const branch = row?.branch || space?.branch || g?.branch || tree?.item?.branch || null;
    const inferredWorktree = rec
      ? Boolean(rec.isWorktree)
      : Boolean(g?.linked || tree?.item
        || /(?:^|\/)worktrees?\/[^/]+\/[^/]+\/?$/.test(tidyPath(folder)));
    const isWorktree = Boolean(inferredWorktree
      || (rec?.worktreePath && recordMain && tidyPath(rec.worktreePath) !== tidyPath(recordMain)));
    const spaceName = space?.name || row?.spaceName || (isWorktree && branch ? branch : base(folder) || "Herdr");
    const repoNameHint = g?.name || (main ? base(main) : null) || null;

    let parentSpace = null;
    if (isWorktree) {
      const kin = allSpaces.filter((s) => {
        if (!s || s.id === row?.spaceId) return false;
        if ((s.machine ?? null) !== (machine ?? null)) return false;
        const r = records[s.id];
        if (r?.isWorktree) return false;
        if (groupKey && r?.groupKey) return r.groupKey === groupKey;
        if (groupKey && g?.repo && r?.groupKey) return false;
        if (main) return tidyPath(r?.main ?? r?.root ?? s.folder) === tidyPath(main);
        return false;
      });
      parentSpace = kin.find((s) => base(s.folder) === repoNameHint) ?? kin[0] ?? null;
    }
    const parentName = parentSpace?.name || (isWorktree ? (repoNameHint || base(main) || "Herdr") : spaceName);
    const familyLabel = isWorktree ? parentName : (spaceName || repoNameHint || "Herdr");
    const placeLabel = isWorktree ? (branch || base(folder) || spaceName) : spaceName;
    const familyKey = groupKey || `space:${space?.id ?? row?.spaceId ?? row?.address ?? row?.sid ?? row?.id ?? row?.title}`;
    const markId = space?.id ?? row?.spaceId ?? null;
    const fields = [
      [row?.title, 1],
      [row?.program?.name, 0.95],
      [row?.app, 0.75],
      [row?.program?.key, 0.55],
      [placeLabel, 0.9],
      [spaceName, 0.85],
      [isWorktree ? branch : "", 0.9],
      [isWorktree ? parentName : "", 0.85],
      [repoNameHint, 0.7],
      [branch, 0.8],
      [base(folder), 0.6],
      [folder, 0.4],
      [base(cwd), 0.55],
      [cwd, 0.35],
      [machine, 0.35],
      [statusWord(row?.status), 0.45],
      [row?.session, 0.55],
      [row?.address, 0.35],
      [row?.pinned ? "pinned" : "", 0.3],
    ];

    const entry = {
      row,
      space,
      parentSpace,
      familyKey,
      familyLabel,
      parentName,
      repoName: repoNameHint ?? "",
      placeLabel,
      spaceName,
      branch,
      folder,
      cwd,
      main,
      groupKey,
      machine,
      isWorktree,
      markId,
      markName: isWorktree ? parentName : placeLabel,
      fields,
    };

    let fam = families.get(familyKey);
    if (!fam) {
      fam = {
        key: familyKey,
        label: familyLabel,
        repoName: entry.repoName,
        parentName,
        main,
        machine,
        groupKey,
        members: [],
        fields: [],
      };
      families.set(familyKey, fam);
    } else {
      if (!fam.repoName && entry.repoName) fam.repoName = entry.repoName;
      if (!fam.main && main) fam.main = main;
      if (!fam.groupKey && groupKey) fam.groupKey = groupKey;
      if (entry.isWorktree && parentName) fam.label = parentName;
      else if (!fam.label) fam.label = familyLabel;
    }
    fam.members.push(entry);
    entry.family = fam;
    return entry;
  });

  // What a family is called and where it lives — parent space, every worktree
  // space under it, and the unopened checkouts its repo lists. A query that
  // names any of them brings this family's sessions with it.
  for (const fam of families.values()) {
    const fields = [];
    const add = (v, w) => { if (v) fields.push([v, w]); };
    add(fam.label, 1);
    add(fam.repoName, 0.9);
    add(fam.parentName, 0.9);
    add(fam.main ? base(fam.main) : "", 0.75);
    add(fam.main, 0.5);
    for (const e of fam.members) {
      add(e.placeLabel, 0.95);
      add(e.isWorktree ? "worktree" : "space", 0.45);
      add(e.isWorktree ? e.branch : e.spaceName, 0.85);
      add(base(e.folder), 0.6);
      add(e.folder, 0.4);
      add(e.branch, 0.8);
      add(e.machine, 0.3);
    }
    for (const s of allSpaces) {
      if (!s) continue;
      const r = records[s.id];
      const same = fam.groupKey && r?.groupKey
        ? r.groupKey === fam.groupKey
        : fam.main ? tidyPath(r?.main ?? r?.root ?? s.folder) === tidyPath(fam.main) : false;
      if (!same) continue;
      add(s.name, r?.isWorktree ? 0.8 : 0.95);
      add(base(s.folder), 0.6);
      add(s.folder, 0.4);
      add(s.branch, 0.8);
      add(r?.isWorktree ? "worktree" : "space", 0.4);
    }
    const checkouts = fam.groupKey ? trees[fam.groupKey] : null;
    if (Array.isArray(checkouts)) {
      for (const c of checkouts) {
        if (!c || c.main) continue;
        add(c.branch, 0.85);
        add(base(c.path), 0.6);
        add(c.path, 0.4);
        add("worktree", 0.4);
      }
    }
    fam.fields = fields;
  }
  return entries;
}

// The sheet's rows: session rows and, while filtering, a non-selectable head per
// place family. A matching session brings its whole family; a matching space or
// worktree brings every session in that repo's group (other worktrees too).
export function searchSessionEntries(entries, query) {
  const all = Array.isArray(entries) ? entries : [];
  const terms = termsOf(query);
  if (!terms.length) {
    const rows = all.map((entry) => ({ kind: "session", entry, row: entry.row, hit: false, related: false }));
    return {
      terms,
      rows,
      pick: rows,
      hits: 0,
      related: 0,
      families: 0,
      placeMatches: 0,
      total: rows.length,
    };
  }
  const byFamily = new Map();
  all.forEach((entry, i) => {
    const score = scoreTerms(terms, entry.fields);
    if (!byFamily.has(entry.familyKey)) {
      byFamily.set(entry.familyKey, { key: entry.familyKey, family: entry.family, members: [] });
    }
    byFamily.get(entry.familyKey).members.push({ entry, i, score });
  });
  const matched = [];
  for (const group of byFamily.values()) {
    const placeScore = scoreTerms(terms, group.family?.fields ?? []);
    const hits = group.members.filter((m) => m.score > -Infinity);
    if (!hits.length && placeScore === -Infinity) continue;
    const best = Math.max(placeScore, ...hits.map((m) => m.score));
    matched.push({
      ...group,
      placeScore,
      placeHit: placeScore > -Infinity,
      best,
      hits,
      relatedCount: group.members.length - hits.length,
    });
  }
  matched.sort((a, b) => b.best - a.best || String(a.family?.label ?? "").localeCompare(String(b.family?.label ?? "")));

  const rows = [];
  let hits = 0;
  let related = 0;
  for (const group of matched) {
    rows.push({
      kind: "head",
      key: group.key,
      label: group.family?.label ?? "Sessions",
      count: group.members.length,
      hitCount: group.hits.length,
      placeHit: group.placeHit,
      hit: group.hits.length > 0 || group.placeHit,
      score: group.best,
    });
    const ordered = [...group.members].sort((a, b) => {
      const ah = a.score > -Infinity;
      const bh = b.score > -Infinity;
      if (ah !== bh) return ah ? -1 : 1;
      if (ah && b.score !== a.score) return b.score - a.score;
      return a.i - b.i;
    });
    for (const m of ordered) {
      const hit = m.score > -Infinity;
      if (hit) hits++;
      else related++;
      rows.push({
        kind: "session",
        entry: m.entry,
        row: m.entry.row,
        hit,
        related: !hit,
        score: m.score,
      });
    }
  }
  const pick = rows.filter((r) => r.kind === "session");
  return {
    terms,
    rows,
    pick,
    hits,
    related,
    families: matched.length,
    placeMatches: matched.filter((g) => g.placeHit).length,
    total: all.length,
  };
}
