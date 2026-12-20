import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import AdmZip from "adm-zip";

const execFileAsync = promisify(execFile);

export function isPathInside(parentDir: string, targetPath: string): boolean {
  const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function hashFile(
  filePath: string,
  algorithm: "sha256" | "md5",
): string {
  const hash = crypto.createHash(algorithm);
  const buffer = fs.readFileSync(filePath);
  hash.update(buffer);
  return hash.digest("hex");
}

function normalizePosix(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\/+/, "");
}

export function shouldPreservePath(
  relativePath: string,
  preservePatterns: string[],
): boolean {
  const normalized = normalizePosix(relativePath).toLowerCase();
  const baseName = path.posix.basename(normalized);

  for (const rawPattern of preservePatterns) {
    const pattern = normalizePosix(rawPattern).toLowerCase();
    if (!pattern) continue;
    if (pattern.endsWith("/")) {
      if (
        normalized === pattern.slice(0, -1) ||
        normalized.startsWith(pattern)
      ) {
        return true;
      }
      continue;
    }
    if (pattern.includes("*")) {
      const escaped = pattern
        .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, ".*");
      const regex = new RegExp(`^${escaped}$`, "i");
      if (regex.test(normalized) || regex.test(baseName)) {
        return true;
      }
      continue;
    }
    if (normalized === pattern || baseName === pattern) {
      return true;
    }
  }
  return false;
}

/**
 * Extracts a zip archive into destinationDir with zip-slip protection.
 * Returns the list of relative extracted file paths.
 */
export function extractZipSafe(
  zipPath: string,
  destinationDir: string,
  preservePatterns: string[],
  options?: { stripSingleTopFolder?: boolean },
): string[] {
  const zip = new AdmZip(zipPath);
  const entries = zip.getEntries();
  const extractedFiles: string[] = [];
  const shouldStripWrapper = options?.stripSingleTopFolder ?? true;

  fs.mkdirSync(destinationDir, { recursive: true });

  // Detect a single top-level wrapper folder (common in GitHub zips).
  // Never treat "." or ".." as a wrapper directory.
  const nonEmptyNames = entries
    .map((entry) => normalizePosix(entry.entryName))
    .filter(Boolean);
  const topSegments = new Set(
    nonEmptyNames.map((name) => name.split("/")[0]).filter(Boolean),
  );
  const singleTop =
    topSegments.size === 1 ? (Array.from(topSegments)[0] ?? "") : "";
  const hasRootFiles = nonEmptyNames.some((name) => !name.includes("/"));
  const stripPrefix =
    shouldStripWrapper &&
    singleTop &&
    singleTop !== "." &&
    singleTop !== ".." &&
    !hasRootFiles
      ? `${singleTop}/`
      : "";

  for (const entry of entries) {
    const rawName = normalizePosix(entry.entryName);
    if (!rawName) continue;
    if (rawName.split("/").includes("..")) {
      throw new Error(`Unsafe zip entry rejected: ${entry.entryName}`);
    }
    const stripped =
      stripPrefix && rawName.startsWith(stripPrefix)
        ? rawName.slice(stripPrefix.length)
        : rawName;
    if (!stripped) continue;

    const targetPath = path.resolve(destinationDir, stripped);
    if (!isPathInside(destinationDir, targetPath)) {
      throw new Error(`Unsafe zip entry rejected: ${entry.entryName}`);
    }

    if (entry.isDirectory) {
      fs.mkdirSync(targetPath, { recursive: true });
      continue;
    }

    const exists = fs.existsSync(targetPath);
    if (exists && shouldPreservePath(stripped, preservePatterns)) {
      continue;
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, entry.getData());
    extractedFiles.push(stripped);
  }

  return extractedFiles;
}

export function copyFileAtomic(sourcePath: string, destPath: string): void {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tempPath = `${destPath}.${process.pid}.tmp`;
  fs.copyFileSync(sourcePath, tempPath);
  fs.renameSync(tempPath, destPath);
}

export function removeEmptyParents(startDir: string, stopAtDir: string): void {
  let current = path.resolve(startDir);
  const stop = path.resolve(stopAtDir);
  while (isPathInside(stop, current)) {
    try {
      const contents = fs.readdirSync(current);
      if (contents.length > 0) break;
      fs.rmdirSync(current);
      current = path.dirname(current);
    } catch {
      break;
    }
  }
}

export async function isImageRunning(exeName: string): Promise<boolean> {
  if (process.platform !== "win32") {
    return false;
  }
  try {
    const { stdout } = await execFileAsync(
      "tasklist",
      ["/FI", `IMAGENAME eq ${exeName}`, "/NH"],
      { windowsHide: true },
    );
    return stdout.toLowerCase().includes(exeName.toLowerCase());
  } catch {
    return false;
  }
}

export function listFilesRecursive(
  baseDir: string,
  currentDir: string = baseDir,
): string[] {
  if (!fs.existsSync(currentDir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(baseDir, fullPath));
    } else if (entry.isFile()) {
      results.push(normalizePosix(path.relative(baseDir, fullPath)));
    }
  }
  return results;
}
