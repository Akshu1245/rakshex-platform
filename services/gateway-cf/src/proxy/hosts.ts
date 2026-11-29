/**
 * Upstream host validation (SSRF guard). The ONE rule set for every outbound
 * URL a workspace can configure: openai_compatible base URLs and webhook URLs.
 * Used at write time by the admin API and again at request time by the proxy
 * and webhook sender (never trust a value only because it was validated once).
 *
 * Workers cannot resolve DNS before connecting, so a public name that resolves
 * to a private address is not caught here. Cloudflare's network does not route
 * Worker subrequests to private address space, which covers that gap.
 */

const BLOCKED_EXACT_HOSTS = new Set([
  "localhost",
  "metadata",
  "metadata.goog",
  "metadata.google.internal",
  "instance-data",
]);

const BLOCKED_SUFFIXES = [
  ".localhost",
  ".local",
  ".localdomain",
  ".internal",
  ".lan",
  ".arpa", // includes .home.arpa and reverse-DNS names
];

/** IP literals in any form URL parsing may leave: dotted, bare decimal, hex, IPv6. */
function isIpLiteral(host: string): boolean {
  if (host.startsWith("[") || host.endsWith("]") || host.includes(":")) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true;
  const tld = host.split(".").pop() ?? "";
  return /^\d+$/.test(tld); // a numeric last label is never a real public name
}

/** True for hosts we never call. */
export function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, "");
  if (!host || !host.includes(".")) return true; // empty, localhost, intranet names
  if (isIpLiteral(host)) return true;
  if (BLOCKED_EXACT_HOSTS.has(host) || host.startsWith("metadata.")) return true;
  return BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

/** Parse a URL that must be public https with no credentials. Returns null if it is not. */
export function parsePublicHttpsUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (isBlockedHost(url.hostname)) return null;
  return url;
}
