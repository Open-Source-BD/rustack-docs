import { execFileSync } from "node:child_process";

let shallow: boolean | undefined;

function git(args: string[]): string | undefined {
  try {
    return execFileSync("git", args, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return undefined;
  }
}

/**
 * ISO 8601 date of the last commit touching `file`. Undefined when git is missing,
 * the clone is shallow (every file would get the same date) or the file has no commit.
 */
export function gitLastModified(file: string): string | undefined {
  shallow ??= git(["rev-parse", "--is-shallow-repository"]) !== "false";
  if (shallow) return undefined;
  return git(["log", "-1", "--format=%cI", "--", file]) || undefined;
}
