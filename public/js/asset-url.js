/** Turn a site path into the hashed URL the server will cache for a year. */
export function assetUrl(path) {
  const rev = globalThis.ASSET_REV;
  const hash = rev && rev[path];
  if (!hash) return path;
  return `${path}?v=${hash}`;
}
