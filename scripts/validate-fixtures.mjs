import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { buildReceiptFileName, parseReceiptFileName, parseReceiptText } from "../src/parser.js";

const testsDir = path.resolve("tests");
const pdfs = readdirSync(testsDir)
  .filter((file) => file.toLowerCase().endsWith(".pdf"))
  .sort();

const failures = [];

for (const file of pdfs) {
  const filePath = path.join(testsDir, file);
  const text = execFileSync("pdftotext", ["-layout", filePath, "-"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const parsedName = buildReceiptFileName(parseReceiptText(text));

  if (parsedName !== file) {
    failures.push({ file, parsedName });
  }
}

const browserArtifactText =
  "发\u0000票\u0000号\u0000码\u0000：\u00002\u00005\u00003\u00004\u00002\u00000\u00000\u00000\u00000\u00000\u00000\u00002\u00002\u00001\u00004\u00004\u00004\u00001\u00000\u00004 " +
  "开\u0000票\u0000日\u0000期\u0000：\u00002025\u0000年\u000012\u0000月\u000015\u0000日 " +
  "*印刷品*图书 价税合计（大写）肆拾壹圆整（小写）¥41.00";
const browserArtifactName = buildReceiptFileName(parseReceiptText(browserArtifactText));
if (browserArtifactName !== "2025-12-15_Book_25342000000221444104_41.00RMB.pdf") {
  failures.push({
    file: "browser-control-character regression",
    parsedName: browserArtifactName,
  });
}

const filenameFallbackName = buildReceiptFileName(
  parseReceiptFileName("2025-12-15_Book_25342000000221444104_41.00RMB.pdf"),
);
if (filenameFallbackName !== "2025-12-15_Book_25342000000221444104_41.00RMB.pdf") {
  failures.push({
    file: "filename fallback regression",
    parsedName: filenameFallbackName,
  });
}

const collapsedZeroHeaderText =
  "发票号码：2534200000221444104 开票日期：2025年12月15日 *印刷品*图书 " +
  "价税合计（大写）肆拾壹圆整（小写）¥41.00";
const collapsedZeroName = buildReceiptFileName(parseReceiptText(collapsedZeroHeaderText));
if (collapsedZeroName !== "2025-12-15_Book_25342000000221444104_41.00RMB.pdf") {
  failures.push({
    file: "collapsed-zero invoice ID regression",
    parsedName: collapsedZeroName,
  });
}

if (failures.length > 0) {
  console.error(`${failures.length} fixture mismatch${failures.length === 1 ? "" : "es"}:`);
  for (const failure of failures) {
    console.error(`- ${failure.file}`);
    console.error(`  parsed: ${failure.parsedName}`);
  }
  process.exit(1);
}

console.log(`Parsed ${pdfs.length} fixture PDF${pdfs.length === 1 ? "" : "s"} successfully.`);
