export interface UpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseUrl: string;
  releaseNotes?: string;
}

export const CURRENT_APP_VERSION = "1.0.0";
const RELEASES_API = "https://api.github.com/repos/han734/AeroMusic/releases/latest";

function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export async function checkForAppUpdates(): Promise<UpdateCheckResult> {
  const res = await fetch(RELEASES_API, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!res.ok) {
    throw new Error(`GitHub API returned ${res.status}`);
  }
  const data = await res.json();
  const latestVersion = String(data?.tag_name || data?.name || CURRENT_APP_VERSION).replace(/^v/i, "");
  const releaseUrl = String(data?.html_url || "https://github.com/han734/AeroMusic/releases");
  const releaseNotes = typeof data?.body === "string" ? data.body.slice(0, 280) : undefined;
  return {
    hasUpdate: compareVersions(latestVersion, CURRENT_APP_VERSION) > 0,
    currentVersion: CURRENT_APP_VERSION,
    latestVersion,
    releaseUrl,
    releaseNotes,
  };
}
