/**
 * Minimal semantic-version comparison for targeting clauses (app-version rules).
 * Parses `major.minor.patch[-prerelease]`; missing minor/patch default to 0.
 * A version with a prerelease sorts *below* the same version without one.
 * Returns null if either side isn't a parseable version.
 */
interface SemVer {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

function parseSemVer(input: unknown): SemVer | null {
  if (typeof input === "number") input = String(input);
  if (typeof input !== "string") return null;
  const m = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z-.]+))?$/.exec(input.trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: m[2] ? Number(m[2]) : 0,
    patch: m[3] ? Number(m[3]) : 0,
    prerelease: m[4] ? m[4].split(".") : [],
  };
}

/** Returns -1, 0, 1, or null (if either side is unparseable). */
export function compareSemVer(a: unknown, b: unknown): number | null {
  const x = parseSemVer(a);
  const y = parseSemVer(b);
  if (!x || !y) return null;

  for (const part of ["major", "minor", "patch"] as const) {
    if (x[part] !== y[part]) return x[part] < y[part] ? -1 : 1;
  }
  // Equal core versions: no prerelease outranks having one.
  if (x.prerelease.length === 0 && y.prerelease.length === 0) return 0;
  if (x.prerelease.length === 0) return 1;
  if (y.prerelease.length === 0) return -1;

  const len = Math.min(x.prerelease.length, y.prerelease.length);
  for (let i = 0; i < len; i++) {
    const xi = x.prerelease[i]!;
    const yi = y.prerelease[i]!;
    if (xi === yi) continue;
    const xn = /^\d+$/.test(xi);
    const yn = /^\d+$/.test(yi);
    if (xn && yn) return Number(xi) < Number(yi) ? -1 : 1;
    if (xn) return -1; // numeric identifiers sort below alphanumeric
    if (yn) return 1;
    return xi < yi ? -1 : 1;
  }
  if (x.prerelease.length !== y.prerelease.length) {
    return x.prerelease.length < y.prerelease.length ? -1 : 1;
  }
  return 0;
}
