export const TYPE_OPTIONS = ["Food", "Dining", "Delivery", "Didi", "Book", "Other"];

const COMPLETE_DATE = /^\d{4}-\d{2}-\d{2}$/;
const COMPLETE_ID = /^\d{8,}$/;

export function parseReceiptText(text) {
  const normalized = normalizeText(text);
  const compact = normalized.replace(/\s+/g, "");

  const date = extractDate(compact);
  const invoiceId = extractInvoiceId(compact);
  const type = extractType(normalized);
  const amount = extractAmount(compact, type);

  return {
    date,
    type,
    invoiceId,
    amount,
  };
}

export function parseReceiptFileName(fileName) {
  const baseName = String(fileName || "").split(/[\\/]/).pop() || "";
  const match = baseName.match(
    /^(\d{4}-\d{2}-\d{2})_([A-Za-z]+)_(\d{8,})_([+-]?\d+(?:\.\d{1,2})?)RMB\.pdf$/i,
  );

  if (!match) {
    return {
      date: "",
      type: "",
      invoiceId: "",
      amount: "",
    };
  }

  const type = TYPE_OPTIONS.find((option) => option.toLowerCase() === match[2].toLowerCase()) || "";

  return {
    date: match[1],
    type,
    invoiceId: match[3],
    amount: normalizeAmount(match[4]),
  };
}

export function isCompleteReceipt(fields) {
  return (
    COMPLETE_DATE.test(fields.date || "") &&
    TYPE_OPTIONS.includes(fields.type) &&
    COMPLETE_ID.test(fields.invoiceId || "") &&
    normalizeAmount(fields.amount) !== ""
  );
}

export function missingFields(fields) {
  const missing = [];
  if (!COMPLETE_DATE.test(fields.date || "")) missing.push("date");
  if (!TYPE_OPTIONS.includes(fields.type)) missing.push("type");
  if (!COMPLETE_ID.test(fields.invoiceId || "")) missing.push("invoice ID");
  if (normalizeAmount(fields.amount) === "") missing.push("amount");
  return missing;
}

export function buildReceiptFileName(fields) {
  const date = COMPLETE_DATE.test(fields.date || "") ? fields.date : "unknown-date";
  const type = sanitizeSegment(fields.type || "Other");
  const invoiceId = sanitizeSegment(fields.invoiceId || "unknown-id");
  const amount = normalizeAmount(fields.amount) || "0.00";
  return `${date}_${type}_${invoiceId}_${amount}RMB.pdf`;
}

export function makeUniqueFileNames(receipts) {
  const counts = new Map();
  const names = new Map();

  for (const receipt of receipts) {
    const baseName = buildReceiptFileName(receipt.fields);
    const seen = counts.get(baseName) || 0;
    counts.set(baseName, seen + 1);

    if (seen === 0) {
      names.set(receipt.id, baseName);
      continue;
    }

    const withoutExtension = baseName.replace(/\.pdf$/i, "");
    names.set(receipt.id, `${withoutExtension}_${seen + 1}.pdf`);
  }

  return names;
}

function normalizeText(text) {
  return String(text || "")
    .normalize("NFKC")
    .replace(/\u00a0/g, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\ufeff\ufffd]/g, "");
}

function extractDate(compact) {
  const match =
    compact.match(/开票日期:?(\d{4})年(\d{1,2})月(\d{1,2})日/) ||
    compact.match(/开票日期\D{0,12}(\d{4})\D{0,6}(\d{1,2})\D{0,6}(\d{1,2})\D{0,6}日?/) ||
    compact.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if (!match) return "";

  return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
}

function extractInvoiceId(compact) {
  const labelIndex = compact.indexOf("发票号码");
  if (labelIndex >= 0) {
    const afterLabel = compact.slice(labelIndex + "发票号码".length);
    const nextLabelIndex = findFirstIndex(afterLabel, ["开票日期", "购买", "购方", "名称", "销售", "销方"]);
    const headerWindow = afterLabel.slice(0, nextLabelIndex >= 0 ? nextLabelIndex : 100);
    const recovered = normalizeInvoiceId(headerWindow.replace(/\D/g, ""));
    if (recovered) return recovered;
  }

  const fallback = compact.match(/(?:^|[^\d])(\d{20})(?!\d)/);
  if (fallback) return fallback[1];

  const collapsedZeroFallback = compact.match(/(?:^|[^\d])(2[56]\d{3}0{4,}\d{8,})(?!\d)/);
  return collapsedZeroFallback ? normalizeInvoiceId(collapsedZeroFallback[1]) : "";
}

function extractAmount(compact, type) {
  if (type === "Delivery") {
    const subtotal = extractSubtotalAmount(compact);
    if (subtotal) return subtotal;
  }

  const total = compact.match(/价税合计(?:\(大写\))?.{0,160}?\(小写\)¥?([+-]?\d+(?:\.\d{1,2})?)/);
  if (total) return normalizeAmount(total[1]);

  const smallAmounts = [...compact.matchAll(/\(小写\)¥?([+-]?\d+(?:\.\d{1,2})?)/g)];
  if (smallAmounts.length > 0) {
    return normalizeAmount(smallAmounts[smallAmounts.length - 1][1]);
  }

  const totalIndex = compact.indexOf("价税合计");
  if (totalIndex >= 0) {
    const windowText = compact.slice(totalIndex, totalIndex + 220);
    const currencyAmounts = [...windowText.matchAll(/¥([+-]?\d+(?:\.\d{1,2})?)/g)];
    if (currencyAmounts.length > 0) {
      return normalizeAmount(currencyAmounts[currencyAmounts.length - 1][1]);
    }
  }

  return "";
}

function extractType(normalized) {
  if (/滴滴|didi|客运服务费|旅客运输服务/i.test(normalized)) return "Didi";
  if (/物流辅助服务|物流服务|物流科技|配送服务|快递服务|运费/.test(normalized)) return "Delivery";
  if (/餐饮服务|餐饮费|餐厅|餐饮店|饭店|食堂|咖啡|火锅|料理/.test(normalized)) return "Dining";
  if (/印刷品\s*\*?\s*图书|图书有限公司|图书/.test(normalized)) return "Book";
  if (/其他食品|食品|水果|焙烤|乳制品|软饮料|生鲜|沃尔玛|山姆|京东海元|圆迈贸易/.test(normalized)) return "Food";
  return "Other";
}

function extractSubtotalAmount(compact) {
  const subtotalWindow = compact.match(/(?:^|[^价税])合计.{0,40}?¥([+-]?\d+(?:\.\d{1,2})?)/);
  return subtotalWindow ? normalizeAmount(subtotalWindow[1]) : "";
}

function normalizeInvoiceId(digits) {
  if (/^\d{20}$/.test(digits)) return digits;
  if (digits.length > 20 && /^\d{20}/.test(digits)) return digits.slice(0, 20);

  if (/^\d{19}$/.test(digits) && /^2[56]\d{3}0{4,}/.test(digits)) {
    return digits.replace(/0{4,}/, (zeroRun) => `${zeroRun}0`);
  }

  return "";
}

function findFirstIndex(text, needles) {
  return needles.reduce((earliest, needle) => {
    const index = text.indexOf(needle);
    if (index < 0) return earliest;
    return earliest < 0 ? index : Math.min(earliest, index);
  }, -1);
}

function normalizeAmount(value) {
  const cleaned = String(value || "")
    .normalize("NFKC")
    .replace(/[¥￥,\sA-Za-z]/g, "");

  if (!/^[+-]?\d+(?:\.\d{1,2})?$/.test(cleaned)) return "";

  const numeric = Number(cleaned);
  if (!Number.isFinite(numeric)) return "";
  return numeric.toFixed(2);
}

function sanitizeSegment(value) {
  const sanitized = String(value || "")
    .normalize("NFKC")
    .replace(/[/\\?%*:|"<>]/g, "-")
    .replace(/\s+/g, "")
    .replace(/_+/g, "-");

  return sanitized || "unknown";
}
