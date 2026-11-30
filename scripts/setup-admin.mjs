import { randomBytes, createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
const prod = process.argv.includes("--prod");
const previewIndex = process.argv.indexOf("--preview-name");
const previewName = previewIndex > 0 ? process.argv[previewIndex + 1] : undefined;
if (previewIndex > 0 && (!previewName || previewName.startsWith("-"))) throw new Error("--preview-name braucht einen Namen.");
if (prod && previewIndex > 0) throw new Error("--prod und --preview-name nicht gemeinsam verwenden.");
const site = process.env.SITE_URL ?? process.env.NEXT_PUBLIC_SITE_URL;
if (!site) throw new Error("SITE_URL fehlt.");
const origin = new URL(site).origin;
if (prod && !origin.startsWith("https://")) throw new Error(`SITE_URL für --prod muss eine https-Adresse sein, nicht ${origin}.`);
let target = [];
if (prod) target = ["--prod"];
else if (previewName) target = ["--preview-name", previewName];
const token = randomBytes(32).toString("hex");
const tokenHash = createHash("sha256").update(token).digest("hex");
// Write the new link to a fresh owner-only file first: if saving fails, the old token stays valid;
// if Convex succeeds but the rename fails, the link is still recoverable from the .tmp file.
const file = ".vercel/admin-setup-link.txt";
const tmp = `${file}.tmp`;
mkdirSync(".vercel", { recursive: true });
rmSync(tmp, { force: true });
writeFileSync(tmp, `${origin}/einrichten#${token}\n`, { mode: 0o600, flag: "wx" });
try {
  execFileSync("npx", ["convex", "run", ...target, "setup:prepare", JSON.stringify({ tokenHash })], { stdio: "inherit" });
} catch (error) {
  rmSync(tmp, { force: true });
  throw error;
}
renameSync(tmp, file);
console.log(`Einmallink für sieben Tage in ${file} gespeichert.`);
