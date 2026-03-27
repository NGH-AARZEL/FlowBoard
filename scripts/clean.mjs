import { rm } from "node:fs/promises";
import { resolve } from "node:path";

const targets = [
  "apps/api/dist",
  "apps/api/.tsbuildinfo",
  "apps/web/.next",
  "coverage",
  "dev.log",
  "web-dev-check.log"
];

let removedCount = 0;

for (const target of targets) {
  await rm(resolve(process.cwd(), target), {
    force: true,
    recursive: true
  });
  removedCount += 1;
  console.log(`[clean] removed ${target}`);
}

console.log(`[clean] completed (${removedCount} target(s))`);
