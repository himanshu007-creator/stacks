// Outbound links. Every external shout-out carries campaign UTM params
// (per plan 5D, and per request — including the author's own links).
// Internal links NEVER get UTM.
const CAMPAIGN = "relate-hackathon";

export function utm(url: string, source = "stacks", medium = "referral"): string {
  const u = new URL(url);
  u.searchParams.set("utm_source", source);
  u.searchParams.set("utm_medium", medium);
  u.searchParams.set("utm_campaign", CAMPAIGN);
  return u.toString();
}

// Client-side: tag an outbound docs link with the LIVE host as the source (localhost
// in dev, the Vercel/prod domain when deployed) plus the author, for attribution.
// Only touches external http(s) URLs; internal/anchor links pass through untouched.
export function withUtm(url: string | null | undefined): string {
  if (!url || !/^https?:\/\//i.test(url)) return url || "#";
  try {
    const u = new URL(url);
    const host = (typeof location !== "undefined" && location.host) ? location.host : "stacks";
    u.searchParams.set("utm_source", host);
    u.searchParams.set("utm_medium", "app");
    u.searchParams.set("utm_campaign", CAMPAIGN);
    u.searchParams.set("ref", "himanshu007-creator");
    return u.toString();
  } catch { return url; }
}

// Canonical outbound targets.
export const REPO = "https://github.com/himanshu007-creator/stash";
export const AUTHOR = "https://github.com/himanshu007-creator";
export const RELATE = "https://relatedb.ai";
export const CONTEXTDEV = "https://context.dev";
export const DEVPOST = "https://relate.devpost.com";

export const ext = {
  repo: utm(REPO),
  author: utm(AUTHOR),
  relate: utm(RELATE),
  contextdev: utm(CONTEXTDEV),
  devpost: utm(DEVPOST),
};
