import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const HASH_LEN = 10;
const TITLE_SCRIPT = 'AcornTitle.show({ version: "v39" });';
const COMPRESSIBLE = new Set([".html", ".js", ".css", ".json", ".svg", ".webmanifest"]);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};
const TITLE_HASH = "sha256-zZzBH/Sv6gUu+tmgUWBdBES5ucRStAPO3StcetSpNLQ=";
const BASE_CSP =
  `default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' '${TITLE_HASH}'; connect-src 'self' ws: wss:; img-src 'self' data:; font-src 'self'; manifest-src 'self'; media-src 'self'`;

const IMMUTABLE = "public, max-age=31536000, immutable";
const REVALIDATE = "no-cache";

let built;

function sha(buf) {
  return createHash("sha256").update(buf).digest("hex").slice(0, HASH_LEN);
}

function scriptHash(body) {
  return "sha256-" + createHash("sha256").update(body, "utf8").digest("base64");
}

function compress(buf) {
  const gz = gzipSync(buf, { level: 6 });
  const br = brotliCompressSync(buf, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 5 },
  });
  return {
    gz: gz.length < buf.length ? gz : null,
    br: br.length < buf.length ? br : null,
  };
}

async function walk(dir, root, out) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walk(full, root, out);
      continue;
    }
    if (!entry.isFile()) continue;
    const rel = `/${path.relative(root, full).split(path.sep).join("/")}`;
    out.push(rel);
  }
}

function rewriteCss(css, hashes) {
  return css.replace(/url\((['"]?)(\/[^)'"]+)\1\)/g, (full, quote, url) => {
    const pathOnly = url.split("?")[0];
    const hash = hashes.get(pathOnly);
    if (!hash) return full;
    const q = quote || '"';
    return `url(${q}${pathOnly}?v=${hash}${q})`;
  });
}

function rewriteManifest(raw, hashes) {
  const data = JSON.parse(raw);
  for (const icon of data.icons || []) {
    if (typeof icon.src !== "string") continue;
    const pathOnly = icon.src.split("?")[0];
    const hash = hashes.get(pathOnly);
    if (hash) icon.src = `${pathOnly}?v=${hash}`;
  }
  return JSON.stringify(data);
}

function importMapJson(hashes) {
  const imports = {};
  const paths = [...hashes.keys()].filter((file) => (
    file.startsWith("/js/") && file.endsWith(".js") && !file.endsWith(".test.js")
  )).sort();
  for (const file of paths) imports[file] = `${file}?v=${hashes.get(file)}`;
  return JSON.stringify({ imports });
}

export function rewriteHtml(html, hashes, assetRevSrc, mapBody) {
  const importMap = `<script type="importmap">${mapBody}</script>`;
  const revScript = `<script src="${assetRevSrc}"></script>`;
  let out = html;
  if (!out.includes('type="importmap"')) {
    out = out.replace('<script type="module"', `${importMap}\n  <script type="module"`);
  }
  if (!out.includes("/js/asset-rev.js")) {
    out = out.replace('<script src="/js/ui-polish.js"', `${revScript}\n  <script src="/js/ui-polish.js"`);
  }
  out = out.replace(/(href|src)="(\/[^"]*)"/g, (full, attr, url) => {
    if (url.includes("?v=") || url.startsWith("/js/asset-rev.js")) return full;
    const pathOnly = url.split("?")[0];
    const hash = hashes.get(pathOnly);
    if (!hash) return full;
    return `${attr}="${pathOnly}?v=${hash}"`;
  });
  return out;
}

function assetRevSource(map) {
  return `globalThis.ASSET_REV=${JSON.stringify(map)};\nglobalThis.assetUrl=function(path){var hash=globalThis.ASSET_REV&&globalThis.ASSET_REV[path];return hash?path+"?v="+hash:path;};\n`;
}

function stored(body) {
  const packed = compress(Buffer.from(body));
  return { body: Buffer.from(body), ...packed };
}

async function build(publicDir) {
  const rels = [];
  await walk(publicDir, publicDir, rels);
  rels.sort();
  const hashes = new Map();
  const raw = new Map();
  for (const rel of rels) {
    const full = path.join(publicDir, `.${rel}`);
    const buf = await readFile(full);
    hashes.set(rel, sha(buf));
    raw.set(rel, buf);
  }

  const prepared = new Map();
  for (const rel of rels) {
    const ext = path.extname(rel);
    if (ext !== ".css" && ext !== ".webmanifest") continue;
    const text = raw.get(rel).toString("utf8");
    const next = ext === ".css" ? rewriteCss(text, hashes) : rewriteManifest(text, hashes);
    const body = Buffer.from(next);
    hashes.set(rel, sha(body));
    if (COMPRESSIBLE.has(ext)) prepared.set(rel, stored(body));
    else prepared.set(rel, { body, gz: null, br: null });
  }

  const map = {};
  for (const [rel, hash] of hashes) map[rel] = hash;
  const revScript = Buffer.from(assetRevSource(map));
  const revFinalHash = sha(revScript);
  const published = { ...map, "/js/asset-rev.js": revFinalHash };

  const textBodies = new Map();
  for (const rel of rels) {
    const ext = path.extname(rel);
    if (!COMPRESSIBLE.has(ext) || prepared.has(rel)) continue;
    textBodies.set(rel, stored(raw.get(rel)));
  }
  for (const [rel, pack] of prepared) textBodies.set(rel, pack);

  const htmlRaw = raw.get("/index.html").toString("utf8");
  const mapBody = `\n${importMapJson(hashes)}\n`;
  const html = rewriteHtml(htmlRaw, hashes, `/js/asset-rev.js?v=${revFinalHash}`, mapBody);
  const htmlPack = stored(html);
  const revPack = stored(revScript);
  const revJson = Buffer.from(JSON.stringify(published));
  const revJsonPack = stored(revJson);

  raw.clear();
  return {
    publicDir,
    hashes,
    map,
    revHash: revFinalHash,
    textBodies,
    html: htmlPack,
    htmlCsp: cspFor(mapBody),
    revScript: revPack,
    revJson: revJsonPack,
  };
}

function cspFor(mapJson) {
  const extra = scriptHash(mapJson);
  return BASE_CSP.replace(
    `script-src 'self' '${TITLE_HASH}'`,
    `script-src 'self' '${TITLE_HASH}' '${extra}'`,
  );
}

export function loadAssets(publicDir) {
  if (!built) built = build(publicDir);
  return built;
}

function pickEncoding(req, pack) {
  const accept = String(req.headers["accept-encoding"] || "");
  if (pack.br && /\bbr\b/.test(accept)) return { body: pack.br, encoding: "br" };
  if (pack.gz && /\bgzip\b/.test(accept)) return { body: pack.gz, encoding: "gzip" };
  return { body: pack.body, encoding: null };
}

function alwaysFresh(pathname) {
  return pathname === "/" || pathname === "/index.html" || pathname === "/sw.js" || pathname === "/asset-rev.json";
}

function cacheControl(pathname, queryHash, current) {
  if (alwaysFresh(pathname)) return REVALIDATE;
  if (queryHash && current && queryHash === current) return IMMUTABLE;
  return REVALIDATE;
}

function sendBuffer(req, res, body, headers) {
  if (req.method === "HEAD") {
    res.writeHead(200, { ...headers, "Content-Length": body.length });
    res.end();
    return;
  }
  const etag = headers.ETag;
  if (etag && req.headers["if-none-match"] === etag && headers["Cache-Control"] !== IMMUTABLE) {
    res.writeHead(304, {
      ETag: etag,
      "Cache-Control": headers["Cache-Control"],
      Vary: "Accept-Encoding",
    });
    res.end();
    return;
  }
  res.writeHead(200, { ...headers, "Content-Length": body.length });
  res.end(body);
}

function commonHeaders(type, cache, etag, encoding, csp = BASE_CSP) {
  const headers = {
    "Content-Type": type,
    "Cache-Control": cache,
    ETag: etag,
    Vary: "Accept-Encoding",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": csp,
  };
  if (encoding) headers["Content-Encoding"] = encoding;
  return headers;
}

export async function serveAsset(req, res, publicDir) {
  const pack = await loadAssets(publicDir);
  const url = new URL(req.url || "/", "http://localhost");
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad path");
    return true;
  }
  const queryHash = url.searchParams.get("v");

  if (pathname === "/asset-rev.json") {
    const chosen = pickEncoding(req, pack.revJson);
    const etag = `"${sha(pack.revJson.body)}-${chosen.encoding || "id"}"`;
    sendBuffer(req, res, chosen.body, commonHeaders(TYPES[".json"], REVALIDATE, etag, chosen.encoding));
    return true;
  }
  if (pathname === "/js/asset-rev.js") {
    const cache = cacheControl(pathname, queryHash, pack.revHash);
    const chosen = pickEncoding(req, pack.revScript);
    const etag = `"${pack.revHash}-${chosen.encoding || "id"}"`;
    sendBuffer(req, res, chosen.body, commonHeaders(TYPES[".js"], cache, etag, chosen.encoding));
    return true;
  }
  if (pathname === "/" || pathname === "/index.html") {
    const chosen = pickEncoding(req, pack.html);
    const etag = `"${sha(pack.html.body)}-${chosen.encoding || "id"}"`;
    sendBuffer(req, res, chosen.body, commonHeaders(TYPES[".html"], REVALIDATE, etag, chosen.encoding, pack.htmlCsp));
    return true;
  }

  const full = path.resolve(publicDir, `.${pathname}`);
  if (full !== publicDir && !full.startsWith(publicDir + path.sep)) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad path");
    return true;
  }
  let info;
  try {
    info = await stat(full);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return true;
  }
  if (!info.isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return true;
  }

  const ext = path.extname(pathname);
  const type = TYPES[ext] || "application/octet-stream";
  const current = pack.hashes.get(pathname) || null;
  const cache = pathname === "/sw.js" ? REVALIDATE : cacheControl(pathname, queryHash, current);
  const prepared = pack.textBodies.get(pathname);
  if (prepared && COMPRESSIBLE.has(ext)) {
    const chosen = pickEncoding(req, prepared);
    const etag = `"${current || sha(prepared.body)}-${chosen.encoding || "id"}"`;
    sendBuffer(req, res, chosen.body, commonHeaders(type, cache, etag, chosen.encoding));
    return true;
  }

  const etag = `"${current || info.mtimeMs}"`;
  if (req.headers["if-none-match"] === etag && cache !== IMMUTABLE) {
    res.writeHead(304, { ETag: etag, "Cache-Control": cache, Vary: "Accept-Encoding" });
    res.end();
    return true;
  }
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": info.size,
    "Cache-Control": cache,
    ETag: etag,
    Vary: "Accept-Encoding",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": BASE_CSP,
  });
  if (req.method === "HEAD") {
    res.end();
    return true;
  }
  createReadStream(full).pipe(res);
  return true;
}
