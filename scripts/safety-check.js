const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const publicDir = path.join(root, "public");
const riskyNames = [".env", ".env.local", "raw-materials", "private-materials", "course-private", "restricted", "originals"];
const gitignorePath = path.join(root, ".gitignore");
const gitignoreRules = fs.existsSync(gitignorePath)
  ? fs.readFileSync(gitignorePath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
  : [];
const keyPatterns = [
  /sk-[A-Za-z0-9_-]{20,}/,
  /OPENAI_API_KEY[ \t]*=[ \t]*(?!your_key_here\b)[^ \n]+/,
  /DEEPSEEK_API_KEY[ \t]*=[ \t]*(?!your_key_here\b)[^ \n]+/,
  /api[_-]?key\s*[:=]\s*['"][^'"]+['"]/i
];

let failed = false;

function report(kind, message) {
  const prefix = kind === "fail" ? "FAIL" : "OK";
  console.log(`${prefix}: ${message}`);
  if (kind === "fail") failed = true;
}

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(fullPath);
    return fullPath;
  });
}

function isIgnoredRootName(name) {
  return gitignoreRules.some((rule) => {
    const normalized = rule.replace(/\/+$/, "");
    if (normalized === name) return true;
    if (normalized === `${name}/`) return true;
    if (normalized.endsWith(".*") && name.startsWith(normalized.slice(0, -1))) return true;
    return false;
  });
}

function isIgnoredPrivateRelative(relative) {
  return riskyNames.some((name) => {
    if (!isIgnoredRootName(name)) return false;
    return relative === name || relative.startsWith(`${name}${path.sep}`);
  });
}

for (const name of riskyNames) {
  const fullPath = path.join(root, name);
  if (fs.existsSync(fullPath)) {
    if (isIgnoredRootName(name)) {
      report("ok", `${name} exists locally and is ignored by .gitignore.`);
    } else {
      report("fail", `${name} exists in the project root but is not ignored.`);
    }
  }
}

if (!fs.existsSync(publicDir)) {
  report("fail", "public/ directory is missing.");
} else {
  report("ok", "public/ directory exists.");
}

const files = walk(root).filter((file) => {
  const relative = path.relative(root, file);
  return !relative.startsWith("node_modules")
    && !relative.startsWith(".git")
    && !isIgnoredPrivateRelative(relative);
});

for (const file of files) {
  const relative = path.relative(root, file);
  const content = fs.readFileSync(file, "utf8");
  for (const pattern of keyPatterns) {
    if (pattern.test(content)) {
      report("fail", `possible secret pattern found in ${relative}`);
    }
  }
}

const dataPath = path.join(publicDir, "data", "review-content.json");
if (!fs.existsSync(dataPath)) {
  report("fail", "public/data/review-content.json is missing.");
} else {
  try {
    JSON.parse(fs.readFileSync(dataPath, "utf8"));
    report("ok", "review-content.json is valid JSON.");
  } catch {
    report("fail", "review-content.json is not valid JSON.");
  }
}

if (failed) {
  console.error("\nSafety check failed. Fix the items above before deploying.");
  process.exit(1);
}

console.log("\nSafety check passed. Still manually review public/ before deployment.");
