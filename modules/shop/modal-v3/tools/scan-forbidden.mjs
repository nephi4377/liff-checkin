#!/usr/bin/env node
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const forbidden = ["免費", "不收費", "0元", "奶茶", "待補"];
const files = [
  path.join(root, "deliverables/page-12886-new.html"),
  path.join(root, "src/modal-v3.css"),
  path.join(root, "src/modal-v3-core-part2.js")
];

let failed = false;
for (const f of files) {
  const text = fs.readFileSync(f, "utf8");
  for (const word of forbidden) {
    if (text.includes(word)) {
      console.error("禁詞", word, "出現在", f);
      failed = true;
    }
  }
}
if (failed) process.exit(1);
console.log("禁詞掃描通過");