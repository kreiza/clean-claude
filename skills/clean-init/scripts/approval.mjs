import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

export const APPROVAL_TTL_MS = 86_400_000;
export const MAX_CLOCK_SKEW_MS = 60_000;
export const STATE_DIR = ".clean-claude/.state";
export const APPROVAL_FILE = ".clean-claude/.state/approval.json";

export function readApproval(root) {
  try {
    const a = JSON.parse(readFileSync(join(root, APPROVAL_FILE), "utf8"));
    if (typeof a?.plan === "string" && Array.isArray(a.areas) && typeof a.approvedAt === "string") return a;
  } catch {}
  return null;
}

export function writeApproval(root, { plan, areas }, now = Date.now()) {
  const approval = { plan, areas, approvedAt: new Date(now).toISOString() };
  mkdirSync(join(root, STATE_DIR), { recursive: true });
  writeFileSync(join(root, APPROVAL_FILE), JSON.stringify(approval, null, 2) + "\n");
  return approval;
}

export function clearApproval(root) {
  rmSync(join(root, APPROVAL_FILE), { force: true });
}

export function isExpired(approval, now = Date.now()) {
  const t = Date.parse(approval.approvedAt);
  // A timestamp too far in the future would otherwise never expire.
  return !(now - t < APPROVAL_TTL_MS) || t - now > MAX_CLOCK_SKEW_MS;
}

export function isCovered(approval, areaIds, now = Date.now()) {
  if (areaIds.length === 0) return true;
  if (!approval) return false;
  return areaIds.every((id) => approval.areas.includes(id)) && !isExpired(approval, now);
}
