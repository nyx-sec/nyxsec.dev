#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const origin = "https://nyxsec.dev";
const docs = "/docs/nyx/";
const write = process.argv.includes("--write");
const capabilities = JSON.parse(read("docs/nyx/capabilities.json"));
const errors = [];

function read(file) {
  return fs.readFileSync(path.join(root, file), "utf8");
}

function generated(file, expected) {
  if (read(file) === expected) return;
  if (write) fs.writeFileSync(path.join(root, file), expected);
  else errors.push(`${file} needs regeneration`);
}

function managed(file, marker, body) {
  const source = read(file);
  const start = `<!-- scanner:${marker}:start -->`;
  const end = `<!-- scanner:${marker}:end -->`;
  const from = source.indexOf(start);
  const to = source.indexOf(end);
  if (from === -1 || to <= from) throw new Error(`Missing ${marker} markers in ${file}`);
  const indent = source.slice(source.lastIndexOf("\n", from) + 1, from);
  generated(file, source.slice(0, from + start.length) + "\n" + body + "\n" + indent + source.slice(to));
}

const languageGuides = capabilities.languages.map((item) => ({
  label: item.name,
  url: `${docs}languages/${item.id}`,
  tier: capabilities.language_tiers.find((tier) => tier.id === item.tier).name,
}));

managed(
  "scanner.html",
  "languages",
  [
    '          <ul class="scanner-resource-list">',
    ...languageGuides.map(({ label, url, tier }) => `            <li><a href="${url}">${label}</a> · ${tier}</li>`),
    "          </ul>",
  ].join("\n"),
);

managed(
  "llms.txt",
  "languages",
  languageGuides.map(({ label, url, tier }) => `- [${label} security scanning](${origin}${url}) (${tier})`).join("\n"),
);

const pages = fs
  .readdirSync(path.join(root, "docs/nyx"), { recursive: true })
  .filter((file) => file.endsWith(".html"))
  .map((file) => {
    const url = file === "index.html" ? docs : docs + file.replace(/\.html$/, "").split(path.sep).join("/");
    return { file: `docs/nyx/${file}`, url };
  });
const scannerRoutes = pages.map(({ url }) => url).sort();

const sitemapFile = "sitemap.xml";
const sitemap = read(sitemapFile)
  .replace(/  <url>\s*<loc>https:\/\/nyxsec\.dev\/docs\/nyx\/[^<]*<\/loc>[\s\S]*?<\/url>\n/g, "")
  .replace(
    "</urlset>",
    scannerRoutes.map((url) => `  <url><loc>${origin}${url}</loc></url>`).join("\n") + "\n</urlset>",
  );
generated(sitemapFile, sitemap);

const aliases = new Map([
  ["/languages", `${docs}languages`],
  ["/compare", `${docs}competitive-comparison`],
  ["/benchmarks", `${docs}benchmarks`],
  ["/architecture", `${docs}architecture`],
  ["/limitations", `${docs}limitations`],
  ["/integrations", `${docs}integrations`],
  ["/security-research", `${docs}security-research`],
]);
for (const url of scannerRoutes) {
  if (/^\/docs\/nyx\/(?:compare|features|languages)\//.test(url)) aliases.set(url.slice(docs.length - 1), url);
}
const redirectsFile = "_redirects";
const redirectsMarker = "# Scanner guide aliases (generated)";
const existingRedirects = read(redirectsFile).split(redirectsMarker)[0].trimEnd();
const redirects = Array.from(aliases, ([from, to]) => `${from} ${to} 301`).join("\n");
generated(redirectsFile, `${existingRedirects}\n\n${redirectsMarker}\n${redirects}\n`);

for (const route of [...languageGuides.map(({ url }) => url), ...aliases.values()]) {
  if (!scannerRoutes.includes(route)) errors.push(`Missing scanner guide: ${route}`);
}

const canonicalFor = (url) => `<link rel="canonical" href="${origin}${url}"`;
for (const { file, url } of [...pages, { file: "scanner.html", url: "/scanner" }, { file: "index.html", url: "/" }]) {
  const html = read(file);
  if (!html.includes(canonicalFor(url))) errors.push(`Incorrect canonical URL in ${file}`);
  if ((html.match(/<h1(?:\s|>)/g) || []).length !== 1) errors.push(`Expected one H1 in ${file}`);
  if (/<meta[^>]+name="robots"[^>]+content="[^"]*noindex/i.test(html)) errors.push(`Unexpected noindex in ${file}`);
  for (const [, structuredData] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      JSON.parse(structuredData);
    } catch (error) {
      errors.push(`Invalid JSON-LD in ${file}: ${error.message}`);
    }
  }
}

for (const file of ["scanner.html", "index.html", "llms.txt", "docs/nyx/index.html"]) {
  if (!read(file).includes(capabilities.description)) errors.push(`Outdated product description in ${file}`);
}
if (!read("robots.txt").includes(`Sitemap: ${origin}/sitemap.xml`)) errors.push("Sitemap missing from robots.txt");

if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Checked ${scannerRoutes.length} scanner docs and ${languageGuides.length} language guides.`);
}
