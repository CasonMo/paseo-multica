import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import "./resolve-ts.mjs";

const { contrastRatio, ensureContrast } = await import("../client/data/model.ts");

assert.ok(contrastRatio("#000000", "#ffffff") > 20.9);
assert.equal(contrastRatio("#dba400", "#ffffff") < 3, true);
const lightWarning = ensureContrast("#dba400", "#ffffff");
assert.ok(contrastRatio(lightWarning, "#ffffff") >= 4.5, lightWarning);
const lightHigh = ensureContrast("#ec6f00", "#ffffff");
assert.ok(contrastRatio(lightHigh, "#ffffff") >= 4.5, lightHigh);
const darkWarning = ensureContrast("#ff7b72", "#282c34");
assert.ok(contrastRatio(darkWarning, "#282c34") >= 4.5, darkWarning);
assert.equal(ensureContrast("#0070e3", "#fbfbfb"), "#0070e3");
assert.equal(ensureContrast("var(--x)", "#ffffff"), "var(--x)");
assert.equal(ensureContrast("#ffffff", "not-a-color"), "#ffffff");

const root = resolve(import.meta.dirname, "..");
const bits = readFileSync(resolve(root, "client/ui/bits.tsx"), "utf8");
assert.match(bits, /:focus-visible/);
assert.match(bits, /prefers-reduced-motion/);
assert.match(bits, /hitSlop/);
assert.match(bits, /minHeight: compact \? 44/);

const { CONCURRENCY_OPTIONS, CRON_PRESETS, localDate, timeOptions, timezoneOptions } = await import("../client/data/presets.ts");
assert.equal(localDate(0, new Date(2026, 0, 1)), "2026-01-01");
assert.equal(localDate(1, new Date(2026, 0, 31)), "2026-02-01");
assert.equal(timeOptions("09:15")[0], "09:15");
assert.ok(timeOptions().includes("23:30"));
assert.ok(timezoneOptions("Asia/Shanghai").includes("UTC"));
assert.ok(CRON_PRESETS.every((preset) => preset.cron.split(/\s+/).length === 5));
assert.ok(CONCURRENCY_OPTIONS.every((value) => Number(value) >= 1 && Number(value) <= 50));
console.log("ui tokens and contrast passed");
