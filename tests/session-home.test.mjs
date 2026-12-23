// Where a saved session hangs in the sessions tree.
//
// The failure this guards against: a session that ran in Downloads, from an
// unpinned space whose made-in folder was omareel, stayed attached to omareel's
// live space after its own space closed because the stale `spaceFolder` matched
// omareel's checkout root.
//
//   node tests/session-home.test.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.env.SESSION_HOME_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const src = readFileSync(join(root, "mods/agents-list/palette.js"), "utf8");

let failures = 0;
const check = (label, ok, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok || !extra ? "" : ` — ${extra}`}`);
};

const tidyPath = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const at = src.indexOf("  sessionHome(th, all, trees, pins, ps = this.paneSnap) {");
if (at < 0) throw new Error("palette: no sessionHome");
let depth = 0;
let end = -1;
for (let i = at; i < src.length; i++) {
  if (src[i] === "{") depth++;
  else if (src[i] === "}" && --depth === 0) { end = i + 1; break; }
}
if (end < 0) throw new Error("palette: unbalanced sessionHome");
const method = src.slice(at, end).replace("  sessionHome(", "function sessionHome(");
const sessionHome = new Function("tidyPath", `${method}; return sessionHome;`)(tidyPath);

const omareel = { id: "s-om", name: "omareel", folder: "/p/reel", machine: null };
const downloads = { id: "s-dl", name: "Downloads", folder: "/p/Downloads", machine: null };
const record = (s) => (s.id === "s-om"
  ? { root: "/p/omareel", main: "/p/omareel", linked: false }
  : s.id === "s-dl"
    ? { root: "/p/Downloads", main: null, linked: false }
    : null);
const home = (th, all) => sessionHome.call({ checkoutRecord: record, paneSnap: [] }, th, all, [], [], []);

check("a saved session hangs by the folder it ran in, not its old space's made-in folder",
  home({ cwd: "/p/Downloads", spaceFolder: "/p/omareel", spaceId: "gone" }, [omareel, downloads]) === "space\u0000s-dl",
  String(home({ cwd: "/p/Downloads", spaceFolder: "/p/omareel", spaceId: "gone" }, [omareel, downloads])));
check("a stale old space folder does not attach the session to another live repo",
  home({ cwd: "/p/Downloads", spaceFolder: "/p/omareel", spaceId: "gone" }, [omareel]) === null,
  String(home({ cwd: "/p/Downloads", spaceFolder: "/p/omareel", spaceId: "gone" }, [omareel])));
check("a live session still hangs on its own space by id",
  home({ cwd: "/p/other", spaceId: "s-om" }, [omareel]) === "space\u0000s-om");
check("with no cwd the old space folder is still a fallback",
  home({ cwd: "", spaceFolder: "/p/omareel", spaceId: "gone" }, [omareel]) === "space\u0000s-om");

console.log(failures ? `\n${failures} session-home check(s) failed` : "all session-home checks passed");
process.exit(failures ? 1 : 0);
