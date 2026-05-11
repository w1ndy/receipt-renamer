import {
  TYPE_OPTIONS,
  buildReceiptFileName,
  isCompleteReceipt,
  makeUniqueFileNames,
  missingFields,
  parseReceiptFileName,
  parseReceiptText,
} from "./parser.js?v=20260511-id2";

import * as pdfjsLib from "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.mjs";

const state = {
  receipts: [],
  nextId: 1,
  downloading: false,
};

const elements = {
  browseButton: document.querySelector("#browseButton"),
  clearButton: document.querySelector("#clearButton"),
  downloadButton: document.querySelector("#downloadButton"),
  dropzone: document.querySelector("#dropzone"),
  emptyState: document.querySelector("#emptyState"),
  fileInput: document.querySelector("#fileInput"),
  needsCount: document.querySelector("#needsCount"),
  notice: document.querySelector("#notice"),
  readyCount: document.querySelector("#readyCount"),
  receiptRows: document.querySelector("#receiptRows"),
  totalCount: document.querySelector("#totalCount"),
};

const CELL_CLASS = "border-b border-stone-300 px-3.5 py-3 align-middle";
const FIELD_CLASS =
  "h-9 w-full min-w-32 rounded-lg border px-2.5 text-sm text-stone-900 focus:border-teal-700 focus:outline-none focus:ring-4 focus:ring-teal-100";
const READY_FIELD_CLASS = "border-stone-300 bg-white";
const MISSING_FIELD_CLASS = "border-amber-500 bg-amber-50";
const FILENAME_CLASS =
  "flex min-h-9 max-w-[330px] items-center truncate rounded-lg border border-stone-200 bg-stone-50 px-2.5 font-mono text-[0.82rem] text-stone-800";
const REMOVE_BUTTON_CLASS =
  "grid size-9 place-items-center rounded-lg text-stone-600 transition hover:bg-red-100 hover:text-red-700";
const STATUS_CLASSES = {
  ready: "bg-teal-100 text-teal-800",
  parsing: "bg-blue-100 text-blue-700",
  needs: "bg-amber-100 text-amber-700",
  failed: "bg-red-100 text-red-700",
};

wireEvents();
render();
refreshIcons();
window.addEventListener("load", refreshIcons);

function wireEvents() {
  elements.browseButton.addEventListener("click", () => elements.fileInput.click());
  elements.fileInput.addEventListener("change", (event) => {
    addFiles(event.target.files);
    event.target.value = "";
  });

  elements.clearButton.addEventListener("click", () => {
    state.receipts = [];
    render();
  });

  elements.downloadButton.addEventListener("click", downloadZip);

  elements.dropzone.addEventListener("dragenter", handleDrag);
  elements.dropzone.addEventListener("dragover", handleDrag);
  elements.dropzone.addEventListener("dragleave", handleDrag);
  elements.dropzone.addEventListener("drop", (event) => {
    handleDrag(event);
    addFiles(event.dataTransfer.files);
  });

  elements.receiptRows.addEventListener("change", (event) => {
    const field = event.target.dataset.field;
    if (!field) return;

    const receipt = findReceipt(event.target.closest("tr")?.dataset.id);
    if (!receipt) return;

    receipt.fields[field] = event.target.value.trim();
    refreshReceiptStatus(receipt);
    render();
  });

  elements.receiptRows.addEventListener("click", (event) => {
    const removeButton = event.target.closest("[data-remove]");
    if (!removeButton) return;

    const id = removeButton.closest("tr")?.dataset.id;
    state.receipts = state.receipts.filter((receipt) => receipt.id !== id);
    render();
  });
}

function handleDrag(event) {
  event.preventDefault();
  event.stopPropagation();

  const active = event.type === "dragenter" || event.type === "dragover";
  elements.dropzone.dataset.dragging = active ? "true" : "false";
}

function addFiles(fileList) {
  const files = [...fileList].filter((file) => isPdf(file));
  if (files.length === 0) return;

  for (const file of files) {
    const receipt = {
      id: String(state.nextId++),
      file,
      fields: {
        date: "",
        type: "Other",
        invoiceId: "",
        amount: "",
      },
      status: "parsing",
      error: "",
    };

    state.receipts.push(receipt);
    parseReceipt(receipt);
  }

  render();
}

async function parseReceipt(receipt) {
  try {
    const text = await extractPdfText(receipt.file);
    const fromText = parseReceiptText(text);
    const fromFileName = parseReceiptFileName(receipt.file.name);
    receipt.fields = {
      ...receipt.fields,
      ...fillMissingFields(fromText, fromFileName),
    };
    refreshReceiptStatus(receipt);
  } catch (error) {
    receipt.status = "failed";
    receipt.error = error instanceof Error ? error.message : "Could not read PDF.";
  }

  render();
}

function fillMissingFields(primary, fallback) {
  return {
    date: primary.date || fallback.date,
    type: primary.type === "Other" && fallback.type ? fallback.type : primary.type || fallback.type,
    invoiceId: primary.invoiceId || fallback.invoiceId,
    amount: primary.amount || fallback.amount,
  };
}

async function extractPdfText(file) {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
  }).promise;

  const pages = [];
  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent({ normalizeWhitespace: true });
      pages.push(content.items.map((item) => item.str).join("\n"));
      page.cleanup();
    }
  } finally {
    await pdf.destroy();
  }

  return pages.join("\n");
}

function refreshReceiptStatus(receipt) {
  if (isCompleteReceipt(receipt.fields)) {
    receipt.status = "ready";
    receipt.error = "";
    return;
  }

  receipt.status = "needs";
  receipt.error = `Missing ${missingFields(receipt.fields).join(", ")}.`;
}

async function downloadZip() {
  if (state.downloading || !canDownload()) return;
  if (!window.JSZip) {
    elements.notice.textContent = "ZIP library did not load.";
    return;
  }

  state.downloading = true;
  render();

  const zip = new window.JSZip();
  const fileNames = makeUniqueFileNames(state.receipts);

  for (const receipt of state.receipts) {
    zip.file(fileNames.get(receipt.id), receipt.file);
  }

  const blob = await zip.generateAsync(
    {
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    },
    (metadata) => {
      elements.notice.textContent = `Compressing ${Math.round(metadata.percent)}%`;
    },
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `renamed-receipts_${new Date().toISOString().slice(0, 10)}.zip`;
  link.click();
  URL.revokeObjectURL(url);

  state.downloading = false;
  render();
}

function render() {
  const readyCount = state.receipts.filter((receipt) => receipt.status === "ready").length;
  const needsCount = state.receipts.filter((receipt) => receipt.status === "needs").length;
  const parsingCount = state.receipts.filter((receipt) => receipt.status === "parsing").length;
  const failedCount = state.receipts.filter((receipt) => receipt.status === "failed").length;
  const fileNames = makeUniqueFileNames(state.receipts);

  elements.totalCount.textContent = String(state.receipts.length);
  elements.readyCount.textContent = String(readyCount);
  elements.needsCount.textContent = String(needsCount + failedCount);
  elements.clearButton.disabled = state.receipts.length === 0 || state.downloading;
  elements.downloadButton.disabled = !canDownload();
  elements.downloadButton.innerHTML = state.downloading
    ? '<i data-lucide="loader-circle" class="size-5 animate-spin" aria-hidden="true"></i> Preparing'
    : '<i data-lucide="archive" class="size-5" aria-hidden="true"></i> Download ZIP';

  elements.receiptRows.innerHTML = state.receipts
    .map((receipt) => rowTemplate(receipt, fileNames.get(receipt.id)))
    .join("");

  elements.emptyState.hidden = state.receipts.length > 0;

  if (state.receipts.length === 0) {
    elements.notice.textContent = "No PDFs queued.";
  } else if (state.downloading) {
    elements.notice.textContent = "Preparing ZIP.";
  } else if (parsingCount > 0) {
    elements.notice.textContent = `Parsing ${parsingCount} PDF${parsingCount === 1 ? "" : "s"}.`;
  } else if (failedCount > 0 || needsCount > 0) {
    elements.notice.textContent = "Review highlighted fields.";
  } else {
    elements.notice.textContent = `${readyCount} receipt${readyCount === 1 ? "" : "s"} ready.`;
  }

  refreshIcons();
}

function refreshIcons() {
  window.lucide?.createIcons({ attrs: { "stroke-width": 1.8 } });
}

function rowTemplate(receipt, fileName) {
  const missing = missingFields(receipt.fields);
  const statusLabel = statusText(receipt);
  const statusClass = `inline-flex min-h-7 w-max items-center rounded-full px-2.5 text-xs font-extrabold ${STATUS_CLASSES[receipt.status] || STATUS_CLASSES.needs}`;
  const rowClass = receipt.status === "needs" || receipt.status === "failed" ? "bg-amber-50/70" : "";
  const filename = fileName || buildReceiptFileName(receipt.fields);

  return `
    <tr class="${rowClass}" data-id="${escapeHtml(receipt.id)}" data-status="${escapeHtml(receipt.status)}">
      <td class="${CELL_CLASS} max-w-[250px]">
        <strong class="block truncate text-sm" title="${escapeHtml(receipt.file.name)}">${escapeHtml(receipt.file.name)}</strong>
        <span class="mt-0.5 block text-xs text-stone-600">${formatBytes(receipt.file.size)}</span>
      </td>
      <td class="${CELL_CLASS}">
        <input class="${fieldClass(missing.includes("date"))}" data-field="date" type="date" value="${escapeHtml(receipt.fields.date)}" />
      </td>
      <td class="${CELL_CLASS}">
        <select class="${fieldClass(missing.includes("type"))}" data-field="type">
          ${TYPE_OPTIONS.map((type) => `<option value="${type}" ${receipt.fields.type === type ? "selected" : ""}>${type}</option>`).join("")}
        </select>
      </td>
      <td class="${CELL_CLASS}">
        <input class="${fieldClass(missing.includes("invoice ID"))}" data-field="invoiceId" inputmode="numeric" value="${escapeHtml(receipt.fields.invoiceId)}" />
      </td>
      <td class="${CELL_CLASS}">
        <input class="${fieldClass(missing.includes("amount"))}" data-field="amount" inputmode="decimal" value="${escapeHtml(receipt.fields.amount)}" />
      </td>
      <td class="${CELL_CLASS}" title="${escapeHtml(filename)}">
        <span class="${FILENAME_CLASS}">${escapeHtml(filename)}</span>
      </td>
      <td class="${CELL_CLASS}">
        <span class="${statusClass}" title="${escapeHtml(receipt.error)}">${statusLabel}</span>
      </td>
      <td class="${CELL_CLASS}">
        <button class="${REMOVE_BUTTON_CLASS}" data-remove type="button" aria-label="Remove ${escapeHtml(receipt.file.name)}">
          <i data-lucide="x" class="size-5" aria-hidden="true"></i>
        </button>
      </td>
    </tr>
  `;
}

function fieldClass(isMissing) {
  return `${FIELD_CLASS} ${isMissing ? MISSING_FIELD_CLASS : READY_FIELD_CLASS}`;
}

function canDownload() {
  return (
    state.receipts.length > 0 &&
    !state.downloading &&
    state.receipts.every((receipt) => receipt.status === "ready")
  );
}

function findReceipt(id) {
  return state.receipts.find((receipt) => receipt.id === id);
}

function isPdf(file) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

function statusText(receipt) {
  if (receipt.status === "ready") return "Ready";
  if (receipt.status === "parsing") return "Parsing";
  if (receipt.status === "failed") return "Failed";
  return "Needs fields";
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
