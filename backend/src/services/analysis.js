// Integrity Risk Analysis Engine
// ---------------------------------------------------------------------------
// An explainable, rule-based scorer that inspects file structure and metadata
// for signs of manipulation. Each finding carries a weight; the weighted sum
// (capped at 100) becomes the integrity risk score.
//
// It is deliberately transparent so every point of the score can be justified
// in a report or in court. A learned model (e.g. an image-forgery CNN or an
// anomaly detector over metadata features) can be plugged in via `extraChecks`.
// ---------------------------------------------------------------------------
import path from "node:path";
import exifr from "exifr";
import { fileTypeFromBuffer } from "file-type";

const EDITING_SOFTWARE = /photoshop|gimp|lightroom|snapseed|picsart|affinity|pixelmator|canva|facetune|paint\.net|corel|faceapp|remini|meitu|airbrush/i;
const PDF_EDITORS = /acrobat pro|foxit phantom|pdfelement|sejda|smallpdf|ilovepdf|nitro|pdf-xchange|pdfescape/i;
const EXECUTABLE_MIMES = new Set(["application/x-msdownload", "application/x-executable", "application/x-elf", "application/x-mach-binary", "application/x-sharedlib"]);
const TEXT_EXT = new Set([".txt", ".log", ".csv", ".json", ".xml", ".md", ".evtx.txt"]);

// Extension → MIME families that file-type may legitimately report
const EXT_FAMILY = {
  ".jpg": ["image/jpeg"], ".jpeg": ["image/jpeg"], ".png": ["image/png"], ".gif": ["image/gif"],
  ".webp": ["image/webp"], ".heic": ["image/heic", "image/heif"], ".tif": ["image/tiff"], ".tiff": ["image/tiff"],
  ".bmp": ["image/bmp"], ".pdf": ["application/pdf"], ".mp4": ["video/mp4"], ".mov": ["video/quicktime"],
  ".avi": ["video/vnd.avi", "video/x-msvideo"], ".mkv": ["video/x-matroska"], ".webm": ["video/webm"],
  ".mp3": ["audio/mpeg"], ".wav": ["audio/wav", "audio/vnd.wave", "audio/x-wav"], ".m4a": ["audio/x-m4a", "audio/mp4"],
  ".ogg": ["audio/ogg"], ".flac": ["audio/x-flac", "audio/flac"], ".zip": ["application/zip"],
  ".docx": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/zip"],
  ".xlsx": ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/zip"],
  ".pptx": ["application/vnd.openxmlformats-officedocument.presentationml.presentation", "application/zip"],
};

function shannonEntropy(buf) {
  const sample = buf.length > 1_048_576 ? buf.subarray(0, 1_048_576) : buf;
  if (!sample.length) return 0;
  const freq = new Array(256).fill(0);
  for (const b of sample) freq[b]++;
  let h = 0;
  for (const f of freq) if (f) { const p = f / sample.length; h -= p * Math.log2(p); }
  return h;
}

const LOG_TS = /(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2})/;

function analyseLogTimeline(text) {
  const findings = [];
  const stamps = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(LOG_TS);
    if (m) { const t = Date.parse(m[1].replace(" ", "T")); if (!Number.isNaN(t)) stamps.push(t); }
  }
  if (stamps.length < 3) return { findings, stats: { timestampedLines: stamps.length } };
  let backwards = 0, maxGap = 0;
  const gaps = [];
  for (let i = 1; i < stamps.length; i++) {
    const d = stamps[i] - stamps[i - 1];
    if (d < 0) backwards++;
    else gaps.push(d);
    maxGap = Math.max(maxGap, d);
  }
  const median = gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] || 0;
  if (backwards > 0) findings.push({ id: "log_out_of_order", weight: 20, severity: "high",
    message: `${backwards} log entr${backwards > 1 ? "ies go" : "y goes"} backwards in time — possible insertion or reordering` });
  if (median > 0 && maxGap > Math.max(median * 50, 3_600_000)) findings.push({ id: "log_gap", weight: 15, severity: "medium",
    message: `Unusual gap of ${(maxGap / 3_600_000).toFixed(1)} h in the log (median interval ${(median / 1000).toFixed(0)} s) — possible deletion` });
  return { findings, stats: { timestampedLines: stamps.length, outOfOrder: backwards, maxGapSeconds: Math.round(maxGap / 1000) } };
}

function analysePdf(buf) {
  const findings = [];
  const text = buf.toString("latin1");
  const eofCount = (text.match(/%%EOF/g) || []).length;
  const producer = (text.match(/\/Producer\s*\(([^)]*)\)/) || [])[1];
  const creator = (text.match(/\/Creator\s*\(([^)]*)\)/) || [])[1];
  const created = (text.match(/\/CreationDate\s*\(D:(\d{14})/) || [])[1];
  const modified = (text.match(/\/ModDate\s*\(D:(\d{14})/) || [])[1];
  if (eofCount > 1) findings.push({ id: "pdf_incremental", weight: 15, severity: "medium",
    message: `PDF has ${eofCount} revisions (incremental saves) — content was changed after first creation` });
  if (/\/JavaScript|\/JS\s/.test(text)) findings.push({ id: "pdf_js", weight: 20, severity: "high", message: "PDF contains embedded JavaScript" });
  if (/\/EmbeddedFile/.test(text)) findings.push({ id: "pdf_embedded", weight: 10, severity: "medium", message: "PDF contains embedded files" });
  const tool = `${producer || ""} ${creator || ""}`;
  if (PDF_EDITORS.test(tool)) findings.push({ id: "pdf_editor", weight: 15, severity: "medium", message: `Processed by PDF editing software: ${tool.trim()}` });
  if (created && modified && created !== modified) findings.push({ id: "pdf_moddate", weight: 10, severity: "low",
    message: `Modification date (${modified}) differs from creation date (${created})` });
  return { findings, metadata: { producer, creator, creationDate: created, modDate: modified, revisions: eofCount } };
}

async function analyseImage(buf, clientLastModified) {
  const findings = [];
  let exif = null;
  try { exif = await exifr.parse(buf, { tiff: true, exif: true, gps: true, xmp: true, icc: false }); } catch { /* unreadable */ }
  if (!exif || Object.keys(exif).length === 0) {
    findings.push({ id: "exif_missing", weight: 10, severity: "low",
      message: "No camera metadata (EXIF) — metadata may have been stripped, or image re-saved / screenshotted" });
    return { findings, metadata: null };
  }
  const software = [exif.Software, exif.CreatorTool, exif.ProcessingSoftware].filter(Boolean).join(" ");
  if (EDITING_SOFTWARE.test(software)) findings.push({ id: "exif_editor", weight: 25, severity: "high", message: `Edited with image software: ${software}` });
  const orig = exif.DateTimeOriginal instanceof Date ? exif.DateTimeOriginal : null;
  const mod = exif.ModifyDate instanceof Date ? exif.ModifyDate : null;
  if (orig && mod && Math.abs(mod - orig) > 60_000) findings.push({ id: "exif_date_mismatch", weight: 15, severity: "medium",
    message: `Modified (${mod.toISOString()}) after capture (${orig.toISOString()})` });
  if (orig && orig.getTime() > Date.now() + 86_400_000) findings.push({ id: "exif_future", weight: 20, severity: "high", message: "Capture date is in the future" });
  if (!exif.Make && !exif.Model) findings.push({ id: "exif_no_device", weight: 5, severity: "low", message: "No camera make/model recorded" });
  if (orig && clientLastModified && clientLastModified - orig.getTime() > 7 * 86_400_000) findings.push({ id: "fs_newer", weight: 5, severity: "low",
    message: "File was last modified on disk more than 7 days after capture" });
  return {
    findings,
    metadata: {
      make: exif.Make, model: exif.Model, software: software || undefined,
      captured: orig?.toISOString(), modified: mod?.toISOString(),
      gps: exif.latitude != null ? { lat: exif.latitude, lon: exif.longitude } : undefined,
      width: exif.ExifImageWidth || exif.ImageWidth, height: exif.ExifImageHeight || exif.ImageHeight,
    },
  };
}

/**
 * @param {Buffer} buf  file contents
 * @param {{originalName:string, declaredMime?:string, clientLastModified?:number}} ctx
 */
export async function analyseEvidence(buf, ctx, extraChecks = []) {
  const findings = [];
  const ext = path.extname(ctx.originalName || "").toLowerCase();
  const detected = await fileTypeFromBuffer(buf).catch(() => null);
  const detectedMime = detected?.mime || null;
  const entropy = shannonEntropy(buf);
  let typeMeta = null, extraStats = null;

  if (buf.length === 0) findings.push({ id: "empty", weight: 40, severity: "high", message: "File is empty" });

  // 1. Disguised file: signature vs extension
  if (detectedMime && EXT_FAMILY[ext] && !EXT_FAMILY[ext].includes(detectedMime)) {
    findings.push({ id: "ext_mismatch", weight: 25, severity: "high",
      message: `Extension ${ext} does not match actual content (${detectedMime})` });
  }
  if (detectedMime && EXECUTABLE_MIMES.has(detectedMime)) {
    findings.push({ id: "executable", weight: 35, severity: "high", message: `File is an executable (${detectedMime})` });
  }
  if (/\.(jpg|jpeg|png|pdf|docx?|txt|mp4)\.(exe|scr|bat|cmd|js|vbs|ps1|sh)$/i.test(ctx.originalName || "")) {
    findings.push({ id: "double_ext", weight: 20, severity: "high", message: "Double extension used to hide real file type" });
  }

  // 2. Type-specific checks
  const mime = detectedMime || ctx.declaredMime || "";
  if (mime.startsWith("image/")) {
    const r = await analyseImage(buf, ctx.clientLastModified);
    findings.push(...r.findings); typeMeta = r.metadata;
  } else if (mime === "application/pdf") {
    const r = analysePdf(buf);
    findings.push(...r.findings); typeMeta = r.metadata;
  } else if (TEXT_EXT.has(ext) || (!detectedMime && entropy < 6)) {
    const text = buf.toString("utf8");
    if (entropy > 6.5) findings.push({ id: "text_entropy", weight: 15, severity: "medium",
      message: `High entropy (${entropy.toFixed(2)} bits/byte) for a text file — may contain hidden or encoded data` });
    const r = analyseLogTimeline(text);
    findings.push(...r.findings); extraStats = r.stats;
  } else if (!detectedMime && entropy > 7.97 && buf.length > 4096) {
    findings.push({ id: "opaque_blob", weight: 10, severity: "low", message: "Unrecognised format with near-random content — possibly encrypted" });
  }

  for (const check of extraChecks) findings.push(...(await check(buf, ctx)));

  const score = Math.min(100, findings.reduce((s, f) => s + f.weight, 0));
  const level = score >= 60 ? "high" : score >= 30 ? "medium" : "low";
  return {
    engine: "rule-based-v1",
    score,
    level,
    findings,
    detectedMime,
    declaredMime: ctx.declaredMime || null,
    entropy: Number(entropy.toFixed(3)),
    typeMetadata: typeMeta,
    stats: extraStats,
    analysedAt: new Date().toISOString(),
  };
}
