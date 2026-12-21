// Bundles the Markdown CMS (content/insights, content/case-studies) into
// src/content/generated/content.json so pages never read the filesystem at runtime.
// (The site runs as a Cloudflare Worker, which has no access to the repo's files.)
//
//   node scripts/bundle-content.mjs          write the bundle (runs before `dev` and `build`)
//   node scripts/bundle-content.mjs --check  exit 1 if the bundle is out of date
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import matter from "gray-matter";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(root, "src", "content", "generated", "content.json");
const COLLECTIONS = { insights: "insights", caseStudies: "case-studies" };

/** YAML turns bare dates into Date objects; keep them as the YYYY-MM-DD strings authors wrote. */
function normalize(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalize(v)]));
  return value;
}

async function readCollection(dir) {
  const full = path.join(root, "content", dir);
  // A missing folder is a broken checkout, not "no articles": let readdir throw.
  const files = (await readdir(full)).filter((f) => f.endsWith(".md")).sort();
  return Promise.all(
    files.map(async (file) => {
      const { data, content } = matter(await readFile(path.join(full, file), "utf8"));
      return { slug: file.replace(/\.md$/, ""), file: `${dir}/${file}`, data: normalize(data), content };
    }),
  );
}

async function build() {
  const bundle = {};
  for (const [key, dir] of Object.entries(COLLECTIONS)) bundle[key] = await readCollection(dir);
  return `${JSON.stringify(bundle, null, 2)}\n`;
}

const next = await build();
if (process.argv.includes("--check")) {
  const current = await readFile(OUT, "utf8").catch(() => "");
  if (current.replace(/\r\n/g, "\n") !== next) {
    console.error("src/content/generated/content.json is out of date with content/. Run: npm run content");
    process.exit(1);
  }
} else {
  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, next);
  const counts = JSON.parse(next);
  console.log(`Bundled ${counts.insights.length} insights and ${counts.caseStudies.length} case studies → src/content/generated/content.json`);
}
