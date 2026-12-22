// Finish toast: a Settings > Alerts switch, off by default, stored as
// settings.json's finish_toast. When off, workspace-toast drops agent-finished
// notices; needs-you and other notifications keep working.
//
//   node tests/toast.test.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { patchSettings } from "../mods/command-bar/frame-omarchy.js";

const root = process.env.TOAST_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(root, file), "utf8");
const toast = read("mods/workspace-toast/main.js");
const patch = read("mods/command-bar/frame-omarchy.js");
const layout = JSON.parse(read("layouts/workspace.json"));

let failures = 0;
const check = (label, ok, extra = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok || !extra ? "" : ` — ${extra}`}`);
};

check("Finish toast is no longer a Look layout option",
  !layout.options?.finish_notifications);
check("the toast closes finish notices unless settings.finish_toast is true",
  /const finished = \/\\bfinished\\b\/i\.test\(String\(p\.title \?\? ""\)\)/.test(toast)
  && /if \(finished && settings\(\)\.finish_toast !== true\)/.test(toast)
  && /closeOverlay\(p\.overlay\)/.test(toast));
check("needs-you and other notifications are not swallowed",
  toast.includes('String(p.title ?? "")')
  && toast.includes("needs login; run hc machine login")
  && /if \(finished && settings\(\)\.finish_toast !== true\)/.test(toast));
check("the Settings patch adds the Finish toast toggle to Alerts",
  patch.includes('"Finish toast"')
  && patch.includes('"st-finish-toast"')
  && patch.includes("person.finish_toast === true")
  && patch.includes('group(t, "Notifications"'));
const sample = [
  'class S {',
  '  alerts(t) {',
  '    const sounds = this.person.sounds ?? {};',
  '    const on = sounds.enabled !== false;',
  "    const file = (f) => (f ? f.split(/[\\\\/]/).pop() : \"Herdr's sound\");",
  '    return this.group(t, "Sounds", [',
  '      this.row(t, "Play sounds", "x", this.toggle(t, "st-sounds", on, () => {})),',
  '    ], "Want your own sounds? Ask your agent to set sounds.done and sounds.blocked in settings.json to an MP3.");',
  '  }',
  '}',
].join("\n");
const patched = patchSettings(sample);
check("the patch inserts the toggle and keeps the alerts function valid",
  patched.includes('"st-finish-toast"')
  && patched.includes('this.group(t, "Notifications"')
  && patched.includes('this.group(t, "Sounds"')
  && (patched.match(/\)\);/g) ?? []).length >= 1);

console.log(failures ? `\n${failures} toast check(s) failed` : "\nall toast checks passed");
process.exit(failures ? 1 : 0);
