/**
 * ============================================================================
 * Google Apps Script Web App สำหรับรับอัปโหลดชีทสรุป (Resumable Upload สูงสุด 50 MB)
 * ============================================================================
 * ข้อกำหนดสำคัญก่อนนำไปใช้:
 * 1) ใช้บัญชี Google แยกของโปรเจกต์ (แนะนำ @gmail.com เพื่อพื้นที่ 15 GB)
 * 2) วาง ID ทั้ง 3 ค่าด้านล่าง แล้วกด Run ฟังก์ชัน setupSheet() 1 ครั้งเพื่อยืนยันสิทธิ์ใหม่
 *    (รุ่นนี้มีการใช้ UrlFetchApp + Drive API v3 Resumable Upload)
 * 3) Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy
 *    (Execute as: Me -> Who has access: Anyone)
 *
 * ความปลอดภัย & ความเสถียร:
 * - ไม่รับ URL ปลายทางจากฝั่งหน้าเว็บ (เก็บ uploadUrl ฝั่งเซิร์ฟเวอร์ใน CacheService เท่านั้น)
 * - ตรวจหัวไฟล์ %PDF-, นามสกุล .pdf, ขนาดไม่เกิน 50 MB และกันไฟล์ซ้ำด้วย SHA-256
 * - แคชรายการอนุมัติแบบแบ่งท่อน (รองรับภาษาไทยหลายพันรายการ ไม่ชนเพดาน 100 KB ของ CacheService)
 * - แถวและไฟล์ใหม่อยู่สถานะ pending ในโฟลเดอร์ส่วนตัวเสมอจนกว่าผู้ดูแลจะอนุมัติ
 * ============================================================================
 */

// --- แก้ไขเฉพาะ 3 ค่านี้ (ห้ามนำไฟล์ที่มี ID ไปฝากไว้ใน repo สาธารณะ) ---
const SHEET_ID = "1zYKkPrZawEM-TXTOwK18my5M-y3VaaSyl0-89gSJYMM";
const PENDING_FOLDER_ID = "12W1XmqfeeICpiXpgmjfQ6uFlj_XidaXy";
const PUBLIC_FOLDER_ID = "1o5OCBa--aKvSJQvuemyDNoD-F0y42C1Z";

// --- ตั้งค่าทั่วไป ---
const SHEET_NAME = "submissions";
const MAX_FILE_BYTES = 50 * 1024 * 1024;    // 50 MB ต่อไฟล์
const CHUNK_SIZE_BYTES = 4 * 1024 * 1024;   // 4 MiB ต่อก้อน (ทวีคูณของ 256 KiB ตามสเปก Drive API)
const DRIVE_CHUNK_ALIGN = 256 * 1024;       // 256 KiB
const MAX_POST_CHARS = 8 * 1024 * 1024;     // เพดาน JSON ดิบต่อ 1 ก้อน (~5.6 MB Base64 + ฟิลด์)
const UPLOAD_SESSION_TTL_SEC = 1800;        // 30 นาที (ต่ออายุทุกครั้งที่ส่งก้อนใหม่สำเร็จ)
const MAX_UPLOADS_PER_MINUTE = 20;          // นับเฉพาะตอนเริ่มอัปโหลดไฟล์ใหม่ (initUpload)
const MAX_SUBJECT_NAME_LEN = 120;

// --- ตั้งค่าแคชรายการอนุมัติ (กัน Apps Script ล่มเมื่อคนเข้าเยอะ/ไฟล์เยอะ) ---
const LIST_CACHE_META_KEY = "foacc_list_v2_meta";
const LIST_CACHE_CHUNK_PREFIX = "foacc_list_v2_c_";
const LIST_CACHE_TTL_SEC = 180;             // 3 นาที (ล้างทันทีเมื่อแอดมินกดอนุมัติ/ถอนออก)
const CACHE_CHUNK_CHARS = 20000;            // 20,000 ตัวอักษร (~60 KB สูงสุดแม้เป็นภาษาไทยล้วน)

const ALLOWED_SUBJECT_IDS = [];

const SAFE_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
const AUTO_SUBJECT_ID_REGEX = /^s-y\d{1,2}-[0-9a-f]{10}$/;
const DRIVE_ID_REGEX = /^[A-Za-z0-9_-]{10,120}$/;
const TOKEN_REGEX = /^[0-9a-f]{32}$/i;
const SHA256_REGEX = /^[0-9a-f]{64}$/i;
const ALLOWED_DRIVE_UPLOAD_PREFIX = "https://www.googleapis.com/upload/drive/v3/files";

// คงคอลัมน์ examPeriod ไว้ตามเดิมเพื่อไม่ให้คอลัมน์อื่นใน Google Sheet เลื่อน (ค่าใหม่บันทึกเป็น "")
const HEADERS = [
  "id",
  "status",
  "title",
  "subjectId",
  "level",
  "semester",
  "examPeriod",
  "description",
  "contributor",
  "dateAdded",
  "fileType",
  "driveFileId",
  "originalFileName",
  "fileSizeBytes",
  "fileSha256",
  "submittedAt",
  "approvedAt",
  "adminNote",
  "subjectName",
  "subjectYear",
  "isNewSubject"
];

/* --------------------------------------------------------------------------
 * เมนูผู้ดูแลบน Google Sheet
 * -------------------------------------------------------------------------- */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("จัดการคลังสรุป")
    .addItem("1) อนุมัติ & ย้ายไฟล์แถวที่เลือกขึ้นเว็บ", "approveSelectedRow")
    .addItem("2) ย้ายไฟล์ที่ตั้งสถานะ approved (เฉพาะรายการใหม่)", "publishApprovedFiles")
    .addSeparator()
    .addItem("3) ถอนชีทแถวที่เลือกออกจากเว็บ (removed)", "revokeSelectedRow")
    .addItem("4) ล้างแคชหน้าเว็บ (รีเฟรชรายการทันที)", "clearListCache")
    .addSeparator()
    .addItem("ตั้งค่า/อัปเดตหัวตารางเริ่มต้น (setupSheet)", "setupSheet")
    .addToUi();
}

function setupSheet() {
  validateConfig_();
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  ensureHeaders_(sheet);
  DriveApp.getFolderById(PENDING_FOLDER_ID);
  DriveApp.getFolderById(PUBLIC_FOLDER_ID);
  invalidateListCache_();
  Logger.log("ตั้งค่าเรียบร้อย พร้อมใช้งาน (Resumable Upload 50 MB + Chunked Cache)!");
}

function clearListCache() {
  invalidateListCache_();
  SpreadsheetApp.getUi().alert("ล้างแคชหน้าเว็บเรียบร้อยแล้ว ข้อมูลล่าสุดจะถูกโหลดเมื่อเปิดหรือรีเฟรชหน้าเว็บ");
}

function approveSelectedRow() {
  const ui = SpreadsheetApp.getUi();
  validateConfig_();
  const activeSs = SpreadsheetApp.getActiveSpreadsheet();
  const activeSheet = activeSs ? activeSs.getActiveSheet() : null;
  const activeRange = activeSheet ? activeSheet.getActiveRange() : null;

  if (!activeSheet || activeSheet.getName() !== SHEET_NAME) {
    ui.alert("กรุณาเปิดแท็บ '" + SHEET_NAME + "' แล้วคลิกเลือกแถวข้อมูลชีท (ตั้งแต่แถวที่ 2 เป็นต้นไป) ก่อนกดอนุมัติ");
    return;
  }
  if (!activeRange || activeRange.getRow() < 2) {
    ui.alert("กรุณาคลิกเลือกแถวข้อมูลชีท (ตั้งแต่แถวที่ 2 เป็นต้นไป) ก่อนกดอนุมัติ");
    return;
  }

  ensureHeaders_(activeSheet);
  const startRow = activeRange.getRow();
  const lastRow = activeSheet.getLastRow();
  if (startRow > lastRow) {
    ui.alert("แถวที่ " + startRow + " ยังไม่มีข้อมูล กรุณาเลือกแถวที่มีข้อมูลชีท");
    return;
  }

  const endRow = Math.min(startRow + activeRange.getNumRows() - 1, lastRow);
  const messages = [];
  for (let r = startRow; r <= endRow; r++) {
    const res = approveRowInternal_(activeSheet, r);
    messages.push(res.message);
  }
  invalidateListCache_();
  ui.alert(messages.join("\n"));
}

function publishApprovedFiles() {
  const ui = SpreadsheetApp.getUi();
  const sheet = getSubmissionSheet_();
  ensureHeaders_(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    ui.alert("ยังไม่มีรายการชีทในตาราง");
    return;
  }

  const colStatus = HEADERS.indexOf("status") + 1;
  const colApprovedAt = HEADERS.indexOf("approvedAt") + 1;
  const numRows = lastRow - 1;
  const statusVals = sheet.getRange(2, colStatus, numRows, 1).getValues();
  const approvedAtVals = sheet.getRange(2, colApprovedAt, numRows, 1).getValues();

  let moved = 0;
  let skipped = 0;
  let alreadyPublished = 0;
  for (let i = 0; i < numRows; i++) {
    const status = String(statusVals[i][0] || "").trim().toLowerCase();
    if (status !== "approved") continue;
    if (String(approvedAtVals[i][0] || "").trim()) {
      alreadyPublished++;
      continue; // เผยแพร่ไปแล้ว ข้ามเลยเพื่อไม่ให้สคริปต์เรียก DriveApp ซ้ำจนหมดเวลา
    }
    const res = approveRowInternal_(sheet, i + 2);
    if (res.moved) moved++;
    else skipped++;
  }
  if (moved > 0) invalidateListCache_();
  ui.alert(
    "ดำเนินการเสร็จสิ้น: เผยแพร่รายการใหม่ " + moved + " รายการ" +
    ", ข้าม(เคยเผยแพร่แล้ว) " + alreadyPublished + " รายการ" +
    (skipped > 0 ? ", ไม่สำเร็จ " + skipped + " รายการ" : "")
  );
}

function revokeSelectedRow() {
  const ui = SpreadsheetApp.getUi();
  validateConfig_();
  const activeSs = SpreadsheetApp.getActiveSpreadsheet();
  const activeSheet = activeSs ? activeSs.getActiveSheet() : null;
  const activeRange = activeSheet ? activeSheet.getActiveRange() : null;

  if (!activeSheet || activeSheet.getName() !== SHEET_NAME) {
    ui.alert("กรุณาเปิดแท็บ '" + SHEET_NAME + "' แล้วคลิกเลือกแถวข้อมูลชีท (ตั้งแต่แถวที่ 2 เป็นต้นไป) ก่อนกดถอนออก");
    return;
  }
  if (!activeRange || activeRange.getRow() < 2) {
    ui.alert("กรุณาคลิกเลือกแถวข้อมูลชีท (ตั้งแต่แถวที่ 2 เป็นต้นไป) ก่อนกดถอนออก");
    return;
  }

  ensureHeaders_(activeSheet);
  const startRow = activeRange.getRow();
  const lastRow = activeSheet.getLastRow();
  if (startRow > lastRow) {
    ui.alert("แถวที่ " + startRow + " ยังไม่มีข้อมูล กรุณาเลือกแถวข้อมูลชีท");
    return;
  }

  const endRow = Math.min(startRow + activeRange.getNumRows() - 1, lastRow);
  const colStatus = HEADERS.indexOf("status") + 1;
  const colDriveId = HEADERS.indexOf("driveFileId") + 1;
  const pendingFolder = DriveApp.getFolderById(PENDING_FOLDER_ID);
  const messages = [];

  for (let row = startRow; row <= endRow; row++) {
    const driveFileId = String(activeSheet.getRange(row, colDriveId).getValue() || "").trim();
    if (DRIVE_ID_REGEX.test(driveFileId)) {
      try {
        const file = DriveApp.getFileById(driveFileId);
        file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
        file.moveTo(pendingFolder);
      } catch (err) {
        Logger.log("revoke Drive warning row " + row + ": " + err);
      }
    }
    activeSheet.getRange(row, colStatus).setValue("removed");
    messages.push("ถอนชีทแถวที่ " + row + " ออกจากหน้าเว็บแล้ว (สถานะ: removed และตั้งไฟล์กลับเป็นส่วนตัว)");
  }
  invalidateListCache_();
  ui.alert(messages.join("\n"));
}

function approveRowInternal_(sheet, row) {
  const colStatus = HEADERS.indexOf("status") + 1;
  const colSubjectId = HEADERS.indexOf("subjectId") + 1;
  const colDriveId = HEADERS.indexOf("driveFileId") + 1;
  const colApprovedAt = HEADERS.indexOf("approvedAt") + 1;
  const colSubjectName = HEADERS.indexOf("subjectName") + 1;
  const colSubjectYear = HEADERS.indexOf("subjectYear") + 1;
  const colIsNewSubject = HEADERS.indexOf("isNewSubject") + 1;

  const rowValues = sheet.getRange(row, 1, 1, HEADERS.length).getValues()[0];
  const driveFileId = String(rowValues[colDriveId - 1] || "").trim();

  if (!DRIVE_ID_REGEX.test(driveFileId)) {
    return { moved: false, message: "แถวที่ " + row + " ไม่มี driveFileId ที่ถูกต้อง" };
  }

  const curSubjectId = String(rowValues[colSubjectId - 1] || "").trim();
  const curSubjectName = unescapeSheetText_(rowValues[colSubjectName - 1]).replace(/\s+/g, " ");
  const curYear = parseValidYear_(rowValues[colSubjectYear - 1]);
  const isNewFlag = isYesFlag_(rowValues[colIsNewSubject - 1]);

  if (isNewFlag && AUTO_SUBJECT_ID_REGEX.test(curSubjectId) && curSubjectName && curYear !== null) {
    const expectedSubjectId = makeSubjectId_(curYear, curSubjectName);
    if (expectedSubjectId !== curSubjectId) {
      sheet.getRange(row, colSubjectId).setValue(expectedSubjectId);
    }
  }

  const file = DriveApp.getFileById(driveFileId);
  const publicFolder = DriveApp.getFolderById(PUBLIC_FOLDER_ID);
  file.moveTo(publicFolder);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  sheet.getRange(row, colStatus).setValue("approved");
  if (!String(rowValues[colApprovedAt - 1] || "").trim()) {
    sheet.getRange(row, colApprovedAt).setValue(new Date().toISOString());
  }
  return {
    moved: true,
    message: "อนุมัติแถวที่ " + row + " และย้ายไฟล์ไปโฟลเดอร์สาธารณะ (Viewer) แล้ว" +
      (isNewFlag && curSubjectName ? " (พร้อมเพิ่มรายวิชา: " + curSubjectName + ")" : "")
  };
}

/* --------------------------------------------------------------------------
 * HTTP Endpoints (doGet: แคชรายการ approved / doPost: Resumable Upload 50 MB)
 * -------------------------------------------------------------------------- */
function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action).trim() : "list";
    if (action === "ping") {
      return jsonResponse_({
        ok: true,
        service: "foacc-summary-upload",
        mode: "resumable-v2",
        maxFileBytes: MAX_FILE_BYTES,
        chunkSizeBytes: CHUNK_SIZE_BYTES
      });
    }
    if (action !== "list") {
      return jsonResponse_({ ok: false, error: "ไม่รองรับคำสั่งนี้" });
    }

    const cachedJson = readListJsonCached_();
    if (cachedJson) {
      return rawJsonResponse_(cachedJson);
    }

    const sheet = getSubmissionSheet_();
    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastRow < 2 || lastCol < 1) {
      const emptyJson = JSON.stringify({ ok: true, sheets: [] });
      writeListJsonCached_(emptyJson);
      return rawJsonResponse_(emptyJson);
    }

    const headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const idx = {};
    headerRow.forEach(function (h, i) {
      const key = String(h || "").trim();
      if (key) idx[key] = i;
    });

    const values = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
    const approvedSheets = [];
    for (let i = 0; i < values.length; i++) {
      const r = values[i];
      const status = String(r[idx.status] || "").trim().toLowerCase();
      if (status !== "approved") continue;

      const id = String(r[idx.id] || "").trim();
      const subjectId = String(r[idx.subjectId] || "").trim();
      const driveFileId = String(r[idx.driveFileId] || "").trim();
      const title = unescapeSheetText_(r[idx.title]);

      if (!SAFE_ID_REGEX.test(id) || !SAFE_ID_REGEX.test(subjectId) || !DRIVE_ID_REGEX.test(driveFileId) || !title) {
        continue;
      }

      const subjectName = idx.subjectName !== undefined
        ? unescapeSheetText_(r[idx.subjectName]).replace(/\s+/g, " ")
        : "";
      const subjectYear = idx.subjectYear !== undefined ? parseValidYear_(r[idx.subjectYear]) : null;
      const isNewSubject = idx.isNewSubject !== undefined ? isYesFlag_(r[idx.isNewSubject]) : false;

      approvedSheets.push({
        id: id,
        status: "approved",
        title: title,
        subjectId: subjectId,
        subjectName: subjectName,
        subjectYear: subjectYear,
        isNewSubject: isNewSubject,
        level: unescapeSheetText_(r[idx.level]),
        semester: unescapeSheetText_(r[idx.semester]),
        description: unescapeSheetText_(r[idx.description]),
        contributor: unescapeSheetText_(r[idx.contributor]),
        dateAdded: unescapeSheetText_(r[idx.dateAdded]),
        fileType: "pdf",
        driveFileId: driveFileId,
        isSample: false
      });
    }

    const jsonStr = JSON.stringify({ ok: true, sheets: approvedSheets });
    writeListJsonCached_(jsonStr);
    return rawJsonResponse_(jsonStr);
  } catch (err) {
    Logger.log("doGet error: " + err);
    return jsonResponse_({ ok: false, error: "ไม่สามารถดึงรายการชีทที่อนุมัติแล้วได้" });
  }
}

function doPost(e) {
  try {
    if (!e || !e.postData || typeof e.postData.contents !== "string") {
      return jsonResponse_({ ok: false, error: "ไม่พบข้อมูลที่ส่งมา" });
    }
    if (e.postData.contents.length > MAX_POST_CHARS) {
      return jsonResponse_({ ok: false, error: "ขนาดข้อมูลต่อก้อนเกินกำหนด กรุณาลองรีเฟรชหน้าแล้วอัปโหลดใหม่" });
    }

    const payload = JSON.parse(e.postData.contents);
    if (!payload || typeof payload !== "object") {
      return jsonResponse_({ ok: false, error: "รูปแบบข้อมูลไม่ถูกต้อง" });
    }

    const action = String(payload.action || "").trim();
    if (action === "initUpload") return handleInitUpload_(payload);
    if (action === "uploadChunk") return handleUploadChunk_(payload);
    if (action === "abortUpload") return handleAbortUpload_(payload);

    return jsonResponse_({ ok: false, error: "ไม่อนุญาตคำสั่งนี้ กรุณารีเฟรชหน้าเว็บให้เป็นเวอร์ชันล่าสุด" });
  } catch (err) {
    Logger.log("doPost error: " + err);
    return jsonResponse_({ ok: false, error: "เกิดข้อผิดพลาดฝั่งระบบรับไฟล์ กรุณาลองใหม่อีกครั้ง" });
  }
}

/* --------------------------------------------------------------------------
 * ขั้นตอนที่ 1: ตรวจสอบข้อมูลและสร้าง Drive Resumable Upload Session
 * -------------------------------------------------------------------------- */
function handleInitUpload_(payload) {
  if (payload.website && String(payload.website).trim() !== "") {
    return jsonResponse_({ ok: false, error: "ปฏิเสธคำขอที่ไม่ถูกต้อง" });
  }
  if (payload.consent !== true) {
    return jsonResponse_({ ok: false, error: "กรุณายืนยันข้อตกลงลิขสิทธิ์และความเป็นส่วนตัวก่อนอัปโหลด" });
  }

  const cache = CacheService.getScriptCache();
  const minuteBucket = "rate_init_" + Math.floor(Date.now() / 60000);
  const currentCount = parseInt(cache.get(minuteBucket) || "0", 10);
  if (currentCount >= MAX_UPLOADS_PER_MINUTE) {
    return jsonResponse_({ ok: false, error: "มีผู้เริ่มส่งไฟล์เข้ามาจำนวนมากในขณะนี้ กรุณารอ 1 นาทีแล้วลองใหม่" });
  }

  const title = cleanText_(payload.title, 200);
  const isNewSubject = payload.isNewSubject === true;
  const rawSubjectId = cleanText_(payload.subjectId, 64);
  const subjectName = cleanText_(payload.subjectName, MAX_SUBJECT_NAME_LEN).replace(/\s+/g, " ");
  const subjectYear = parseValidYear_(payload.subjectYear);
  let level = cleanText_(payload.level, 40);
  const semester = cleanText_(payload.semester, 30);
  const description = cleanText_(payload.description, 500);
  const contributor = cleanText_(payload.contributor, 80);
  const rawFileName = cleanText_(payload.fileName, 160);
  const mimeType = cleanText_(payload.mimeType, 60).toLowerCase();
  const totalBytes = Number(payload.totalBytes);
  const sha256 = cleanText_(payload.sha256, 64).toLowerCase();

  if (!title) return jsonResponse_({ ok: false, error: "กรุณากรอกชื่อชีทสรุป" });

  let subjectId = rawSubjectId;
  if (isNewSubject) {
    if (!subjectName) return jsonResponse_({ ok: false, error: "กรุณากรอกชื่อรายวิชาใหม่" });
    if (subjectYear === null) return jsonResponse_({ ok: false, error: "กรุณาเลือกชั้นปีของรายวิชาใหม่" });
    subjectId = makeSubjectId_(subjectYear, subjectName);
    if (!level) level = "ปี " + subjectYear;
  } else {
    if (!SAFE_ID_REGEX.test(subjectId)) return jsonResponse_({ ok: false, error: "รหัสวิชาไม่ถูกต้อง" });
    if (ALLOWED_SUBJECT_IDS.length > 0 && ALLOWED_SUBJECT_IDS.indexOf(subjectId) === -1) {
      return jsonResponse_({ ok: false, error: "ไม่พบรหัสวิชานี้ในระบบ" });
    }
  }

  if (!semester) return jsonResponse_({ ok: false, error: "กรุณากรอกภาคเรียน" });
  if (!contributor) return jsonResponse_({ ok: false, error: "กรุณากรอกนามแฝงผู้บริจาค" });
  if (!/\.pdf$/i.test(rawFileName)) {
    return jsonResponse_({ ok: false, error: "รองรับเฉพาะไฟล์ PDF (.pdf) เท่านั้น" });
  }
  if (mimeType && mimeType !== "application/pdf" && mimeType !== "application/octet-stream") {
    return jsonResponse_({ ok: false, error: "ชนิดไฟล์ไม่ถูกต้อง กรุณาเลือกไฟล์ PDF เท่านั้น" });
  }
  if (!Number.isInteger(totalBytes) || totalBytes < 5 || totalBytes > MAX_FILE_BYTES) {
    return jsonResponse_({ ok: false, error: "ขนาดไฟล์ต้องมากกว่า 0 และไม่เกิน 50 MB" });
  }
  if (sha256 && !SHA256_REGEX.test(sha256)) {
    return jsonResponse_({ ok: false, error: "รูปแบบค่าตรวจสอบไฟล์ไม่ถูกต้อง" });
  }

  const headerBase64 = typeof payload.headerBase64 === "string" ? payload.headerBase64.trim() : "";
  if (!headerBase64 || headerBase64.length > 64) {
    return jsonResponse_({ ok: false, error: "ไม่สามารถตรวจสอบโครงสร้างหัวไฟล์ PDF ได้" });
  }
  const headerBytes = Utilities.base64Decode(headerBase64);
  if (!isPdfMagicBytes_(headerBytes)) {
    return jsonResponse_({ ok: false, error: "ไฟล์ที่ส่งมาไม่ใช่ไฟล์ PDF ที่ถูกต้อง" });
  }

  const sheet = getSubmissionSheet_();
  ensureHeaders_(sheet);

  if (sha256) {
    const dupMatch = findActiveDuplicateBySha256_(sheet, sha256);
    if (dupMatch) {
      const statusLabel = dupMatch.status === "approved" ? "เผยแพร่บนเว็บแล้ว" : "รออนุมัติ";
      return jsonResponse_({
        ok: false,
        error: "ไฟล์นี้มีอยู่ในระบบแล้ว (สถานะ: " + statusLabel + ") หากต้องการอัปโหลดใหม่กรุณาลบรายการเดิมหรือแจ้งผู้ดูแล"
      });
    }
  }

  const now = new Date();
  const shortRand = Utilities.getUuid().replace(/-/g, "").slice(0, 6);
  const submissionId = "u-" + now.getTime() + "-" + shortRand;
  const safeStoredFileName = subjectId + "_" + submissionId + ".pdf";

  const initRes = UrlFetchApp.fetch(
    ALLOWED_DRIVE_UPLOAD_PREFIX + "?uploadType=resumable&fields=id,name,size",
    {
      method: "post",
      contentType: "application/json; charset=UTF-8",
      headers: {
        Authorization: "Bearer " + ScriptApp.getOAuthToken(),
        "X-Upload-Content-Type": "application/pdf",
        "X-Upload-Content-Length": String(totalBytes)
      },
      payload: JSON.stringify({
        name: safeStoredFileName,
        mimeType: "application/pdf",
        parents: [PENDING_FOLDER_ID]
      }),
      muteHttpExceptions: true
    }
  );

  const initCode = initRes.getResponseCode();
  if (initCode !== 200 && initCode !== 201) {
    Logger.log("initUpload Drive error " + initCode + ": " + initRes.getContentText().slice(0, 400));
    return jsonResponse_({ ok: false, error: "เริ่มการอัปโหลดไปยัง Google Drive ไม่สำเร็จ (รหัส " + initCode + ")" });
  }

  const uploadUrl = getHeaderCI_(initRes.getAllHeaders(), "location");
  if (!uploadUrl || uploadUrl.indexOf(ALLOWED_DRIVE_UPLOAD_PREFIX) !== 0) {
    Logger.log("initUpload invalid Location header");
    return jsonResponse_({ ok: false, error: "ไม่ได้รับลิงก์เซสชันอัปโหลดจาก Google Drive" });
  }

  const uploadToken = Utilities.getUuid().replace(/-/g, "").toLowerCase();
  const session = {
    uploadUrl: uploadUrl,
    submissionId: submissionId,
    title: title,
    subjectId: subjectId,
    subjectName: subjectName,
    subjectYear: subjectYear,
    isNewSubject: isNewSubject,
    level: level,
    semester: semester,
    description: description,
    contributor: contributor,
    rawFileName: rawFileName,
    totalBytes: totalBytes,
    sha256: sha256,
    nextOffset: 0
  };

  cache.put("up_sess_" + uploadToken, JSON.stringify(session), UPLOAD_SESSION_TTL_SEC);
  cache.put(minuteBucket, String(currentCount + 1), 120);

  return jsonResponse_({
    ok: true,
    uploadToken: uploadToken,
    submissionId: submissionId,
    chunkSize: CHUNK_SIZE_BYTES,
    totalBytes: totalBytes
  });
}

/* --------------------------------------------------------------------------
 * ขั้นตอนที่ 2: รับไฟล์ทีละก้อน (4 MiB) ส่งต่อเข้า Google Drive Resumable URI
 * -------------------------------------------------------------------------- */
function handleUploadChunk_(payload) {
  const uploadToken = typeof payload.uploadToken === "string" ? payload.uploadToken.trim().toLowerCase() : "";
  if (!TOKEN_REGEX.test(uploadToken)) {
    return jsonResponse_({ ok: false, expired: true, error: "รหัสเซสชันไม่ถูกต้อง กรุณาส่งไฟล์ใหม่อีกครั้ง" });
  }

  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    locked = lock.tryLock(25000);
    if (!locked) {
      return jsonResponse_({
        ok: false,
        retryable: true,
        error: "ระบบกำลังรับช่วงไฟล์อื่นอยู่ กำลังลองส่งซ้ำให้อัตโนมัติ..."
      });
    }

    const cache = CacheService.getScriptCache();
    const sessKey = "up_sess_" + uploadToken;
    const rawSession = cache.get(sessKey);
    if (!rawSession) {
      return jsonResponse_({ ok: false, expired: true, error: "เซสชันอัปโหลดหมดอายุ กรุณากดส่งไฟล์ใหม่อีกครั้ง" });
    }

    const session = JSON.parse(rawSession);
    if (!session || !session.uploadUrl || session.uploadUrl.indexOf(ALLOWED_DRIVE_UPLOAD_PREFIX) !== 0) {
      cache.remove(sessKey);
      return jsonResponse_({ ok: false, expired: true, error: "ข้อมูลเซสชันไม่ถูกต้อง กรุณากดส่งไฟล์ใหม่อีกครั้ง" });
    }

    const offset = Number(payload.offset);
    if (!Number.isInteger(offset) || offset < 0 || offset >= session.totalBytes) {
      return jsonResponse_({ ok: false, error: "ตำแหน่งช่วงไฟล์ไม่ถูกต้อง" });
    }

    // Idempotent retry: ถ้าก้อนนี้ส่งสำเร็จไปแล้ว ให้คืนตำแหน่งล่าสุดทันที
    if (offset < session.nextOffset) {
      return jsonResponse_({ ok: true, done: false, nextOffset: session.nextOffset });
    }
    if (offset > session.nextOffset) {
      return jsonResponse_({
        ok: false,
        retryable: true,
        expectedOffset: session.nextOffset,
        error: "ลำดับช่วงไฟล์ไม่ตรงกัน กำลังปรับตำแหน่งส่งใหม่"
      });
    }

    const chunkBase64 = typeof payload.chunkBase64 === "string" ? payload.chunkBase64.trim() : "";
    if (!chunkBase64) {
      return jsonResponse_({ ok: false, error: "ไม่พบข้อมูลช่วงไฟล์" });
    }

    const bytes = Utilities.base64Decode(chunkBase64);
    if (!bytes || bytes.length === 0) {
      return jsonResponse_({ ok: false, error: "ไม่สามารถถอดรหัสช่วงไฟล์ได้" });
    }
    if (offset + bytes.length > session.totalBytes) {
      return jsonResponse_({ ok: false, error: "ขนาดไฟล์รวมเกินที่แจ้งไว้" });
    }

    const isFinal = (offset + bytes.length) === session.totalBytes;
    if (!isFinal && bytes.length % DRIVE_CHUNK_ALIGN !== 0) {
      return jsonResponse_({ ok: false, error: "ขนาดช่วงไฟล์ไม่เป็นไปตามมาตรฐาน Google Drive (256 KiB)" });
    }
    if (offset === 0 && !isPdfMagicBytes_(bytes)) {
      cache.remove(sessKey);
      abortDriveSessionSafe_(session.uploadUrl);
      return jsonResponse_({ ok: false, error: "ไฟล์ที่ส่งมาไม่ใช่ไฟล์ PDF ที่ถูกต้อง" });
    }

    const endByte = offset + bytes.length - 1;
    const putRes = UrlFetchApp.fetch(session.uploadUrl, {
      method: "put",
      contentType: "application/pdf",
      headers: {
        "Content-Range": "bytes " + offset + "-" + endByte + "/" + session.totalBytes
      },
      payload: Utilities.newBlob(bytes, "application/pdf"),
      muteHttpExceptions: true
    });

    const code = putRes.getResponseCode();
    if (code === 308) {
      const rangeHeader = getHeaderCI_(putRes.getAllHeaders(), "range");
      const m = /bytes=\d+-(\d+)/i.exec(rangeHeader || "");
      const confirmedNext = m ? (parseInt(m[1], 10) + 1) : offset;
      session.nextOffset = confirmedNext;
      cache.put(sessKey, JSON.stringify(session), UPLOAD_SESSION_TTL_SEC);
      return jsonResponse_({ ok: true, done: false, nextOffset: confirmedNext });
    }

    if (code === 200 || code === 201) {
      let driveJson = null;
      try {
        driveJson = JSON.parse(putRes.getContentText() || "{}");
      } catch (_parseErr) {
        driveJson = {};
      }
      const driveFileId = String((driveJson && driveJson.id) || "").trim();
      if (!DRIVE_ID_REGEX.test(driveFileId)) {
        cache.remove(sessKey);
        return jsonResponse_({ ok: false, error: "บันทึกไฟล์ขึ้น Drive แล้วแต่ไม่ได้รับรหัสไฟล์ กรุณาแจ้งผู้ดูแล" });
      }

      const driveFile = DriveApp.getFileById(driveFileId);
      driveFile.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);

      const sheet = getSubmissionSheet_();
      ensureHeaders_(sheet);

      // ตรวจไฟล์ซ้ำอีกครั้งก่อนลงตาราง กันเคสอัปไฟล์เดียวกันชนกันพอดี
      if (session.sha256) {
        const dupMatch = findActiveDuplicateBySha256_(sheet, session.sha256);
        if (dupMatch) {
          driveFile.setTrashed(true);
          cache.remove(sessKey);
          const statusLabel = dupMatch.status === "approved" ? "เผยแพร่บนเว็บแล้ว" : "รออนุมัติ";
          return jsonResponse_({
            ok: false,
            error: "ไฟล์นี้มีอยู่ในระบบแล้ว (สถานะ: " + statusLabel + ")"
          });
        }
      }

      const now = new Date();
      const dateAdded = formatThaiShortDate_(now);
      const rowData = [
        session.submissionId,
        "pending",
        sanitizeForSheet_(session.title),
        session.subjectId,
        sanitizeForSheet_(session.level),
        sanitizeForSheet_(session.semester),
        "",
        sanitizeForSheet_(session.description),
        sanitizeForSheet_(session.contributor),
        dateAdded,
        "pdf",
        driveFileId,
        sanitizeForSheet_(session.rawFileName),
        session.totalBytes,
        session.sha256,
        now.toISOString(),
        "",
        "",
        sanitizeForSheet_(session.subjectName),
        session.subjectYear !== null ? session.subjectYear : "",
        session.isNewSubject ? "yes" : ""
      ];
      sheet.appendRow(rowData);
      cache.remove(sessKey);
      invalidateListCache_();

      const successMessage = session.isNewSubject
        ? "อัปโหลดสำเร็จ! ชีทและรายวิชาใหม่ \"" + session.subjectName + "\" อยู่ในสถานะรออนุมัติ (pending) เมื่อผู้ดูแลอนุมัติแล้วจะแสดงทั้งในหน้าคลังสรุปและในรายการเลือกโดยอัตโนมัติ"
        : "อัปโหลดสำเร็จ! ชีทของคุณอยู่ในสถานะรออนุมัติโดยผู้ดูแล (pending) เมื่อตรวจสอบลิขสิทธิ์เรียบร้อยแล้วจะแสดงบนหน้าเว็บโดยอัตโนมัติ";

      return jsonResponse_({
        ok: true,
        done: true,
        id: session.submissionId,
        status: "pending",
        subjectId: session.subjectId,
        isNewSubject: session.isNewSubject,
        message: successMessage
      });
    }

    if (code === 404 || code === 410) {
      cache.remove(sessKey);
      return jsonResponse_({ ok: false, expired: true, error: "เซสชันการอัปโหลดหมดอายุ กรุณากดส่งไฟล์ใหม่อีกครั้ง" });
    }

    if (code === 429 || code === 500 || code === 502 || code === 503 || code === 504) {
      const checkedOffset = queryResumableOffset_(session.uploadUrl, session.totalBytes);
      if (checkedOffset !== null && checkedOffset >= session.nextOffset) {
        session.nextOffset = checkedOffset;
        cache.put(sessKey, JSON.stringify(session), UPLOAD_SESSION_TTL_SEC);
      }
      return jsonResponse_({
        ok: false,
        retryable: true,
        expectedOffset: session.nextOffset,
        error: "Google Drive ตอบสนองช้าชั่วคราว กำลังลองส่งใหม่..."
      });
    }

    Logger.log("uploadChunk Drive error " + code + ": " + putRes.getContentText().slice(0, 300));
    return jsonResponse_({ ok: false, error: "อัปโหลดไม่สำเร็จ (รหัส " + code + ") กรุณาลองใหม่อีกครั้ง" });
  } finally {
    if (locked) lock.releaseLock();
  }
}

/* --------------------------------------------------------------------------
 * ขั้นตอนที่ 3: ยกเลิกเซสชันอัปโหลด (เมื่อผู้ใช้กดปุ่มยกเลิก)
 * -------------------------------------------------------------------------- */
function handleAbortUpload_(payload) {
  const uploadToken = typeof payload.uploadToken === "string" ? payload.uploadToken.trim().toLowerCase() : "";
  if (!TOKEN_REGEX.test(uploadToken)) {
    return jsonResponse_({ ok: true });
  }
  const cache = CacheService.getScriptCache();
  const sessKey = "up_sess_" + uploadToken;
  const rawSession = cache.get(sessKey);
  cache.remove(sessKey);
  if (rawSession) {
    try {
      const session = JSON.parse(rawSession);
      if (session && session.uploadUrl && session.uploadUrl.indexOf(ALLOWED_DRIVE_UPLOAD_PREFIX) === 0) {
        abortDriveSessionSafe_(session.uploadUrl);
      }
    } catch (_err) {
      // ignore
    }
  }
  return jsonResponse_({ ok: true });
}

/* --------------------------------------------------------------------------
 * แคชแบบแบ่งท่อน (รองรับข้อมูลรายการอนุมัติขนาดใหญ่โดยไม่ชนลิมิต 100 KB)
 * -------------------------------------------------------------------------- */
function readListJsonCached_() {
  try {
    const cache = CacheService.getScriptCache();
    const rawMeta = cache.get(LIST_CACHE_META_KEY);
    if (!rawMeta) return null;
    const meta = JSON.parse(rawMeta);
    if (!meta || !meta.version || !Number.isInteger(meta.chunks) || meta.chunks < 1 || meta.chunks > 80) {
      return null;
    }
    const keys = [];
    for (let i = 0; i < meta.chunks; i++) {
      keys.push(LIST_CACHE_CHUNK_PREFIX + meta.version + "_" + i);
    }
    const partsMap = cache.getAll(keys);
    let combined = "";
    for (let i = 0; i < keys.length; i++) {
      const chunk = partsMap[keys[i]];
      if (typeof chunk !== "string") return null;
      combined += chunk;
    }
    return combined;
  } catch (err) {
    Logger.log("readListJsonCached_ warning: " + err);
    return null;
  }
}

function writeListJsonCached_(jsonStr) {
  try {
    if (typeof jsonStr !== "string" || jsonStr.length === 0) return;
    const chunks = Math.ceil(jsonStr.length / CACHE_CHUNK_CHARS);
    if (chunks > 80) return; // เกิน ~4.8 MB JSON ให้ข้ามการแคชใน ScriptCache
    const version = String(Date.now());
    const toPut = {};
    for (let i = 0; i < chunks; i++) {
      const start = i * CACHE_CHUNK_CHARS;
      toPut[LIST_CACHE_CHUNK_PREFIX + version + "_" + i] = jsonStr.slice(start, start + CACHE_CHUNK_CHARS);
    }
    toPut[LIST_CACHE_META_KEY] = JSON.stringify({ version: version, chunks: chunks });
    CacheService.getScriptCache().putAll(toPut, LIST_CACHE_TTL_SEC);
  } catch (err) {
    Logger.log("writeListJsonCached_ warning: " + err);
  }
}

function invalidateListCache_() {
  try {
    CacheService.getScriptCache().remove(LIST_CACHE_META_KEY);
  } catch (err) {
    Logger.log("invalidateListCache_ warning: " + err);
  }
}

/* --------------------------------------------------------------------------
 * Helper functions
 * -------------------------------------------------------------------------- */
function findActiveDuplicateBySha256_(sheet, sha256Hex) {
  const target = String(sha256Hex || "").trim().toLowerCase();
  if (!SHA256_REGEX.test(target)) return null;

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return null;

  const headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const idx = {};
  headerRow.forEach(function (h, i) {
    const key = String(h || "").trim();
    if (key) idx[key] = i;
  });
  if (idx.fileSha256 === undefined || idx.status === undefined) return null;

  // อ่านเฉพาะ 3 คอลัมน์ที่จำเป็นเพื่อความเร็วแม้ตารางมีหลายพันแถว
  const numRows = lastRow - 1;
  const shaCol = sheet.getRange(2, idx.fileSha256 + 1, numRows, 1).getValues();
  const statusCol = sheet.getRange(2, idx.status + 1, numRows, 1).getValues();
  const driveIdCol = idx.driveFileId !== undefined
    ? sheet.getRange(2, idx.driveFileId + 1, numRows, 1).getValues()
    : null;

  for (let i = 0; i < numRows; i++) {
    const rowSha = String(shaCol[i][0] || "").trim().toLowerCase();
    if (!rowSha || rowSha !== target) continue;

    const status = String(statusCol[i][0] || "").trim().toLowerCase();
    if (status !== "pending" && status !== "approved") continue;

    const driveFileId = driveIdCol ? String(driveIdCol[i][0] || "").trim() : "";
    if (DRIVE_ID_REGEX.test(driveFileId)) {
      try {
        const existingFile = DriveApp.getFileById(driveFileId);
        if (existingFile.isTrashed()) continue;
      } catch (_err) {
        continue;
      }
    }
    return { row: i + 2, status: status };
  }
  return null;
}

function queryResumableOffset_(uploadUrl, totalBytes) {
  try {
    const res = UrlFetchApp.fetch(uploadUrl, {
      method: "put",
      headers: { "Content-Range": "bytes */" + totalBytes },
      payload: "",
      muteHttpExceptions: true
    });
    if (res.getResponseCode() === 308) {
      const range = getHeaderCI_(res.getAllHeaders(), "range");
      const m = /bytes=\d+-(\d+)/i.exec(range || "");
      if (m) return parseInt(m[1], 10) + 1;
      return 0;
    }
  } catch (err) {
    Logger.log("queryResumableOffset_ warning: " + err);
  }
  return null;
}

function abortDriveSessionSafe_(uploadUrl) {
  try {
    UrlFetchApp.fetch(uploadUrl, {
      method: "delete",
      muteHttpExceptions: true
    });
  } catch (_err) {
    // ignore cleanup error
  }
}

function getHeaderCI_(headers, targetName) {
  if (!headers || typeof headers !== "object") return "";
  const lower = String(targetName || "").toLowerCase();
  const keys = Object.keys(headers);
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === lower) {
      const v = headers[keys[i]];
      return Array.isArray(v) ? String(v[v.length - 1] || "") : String(v || "");
    }
  }
  return "";
}

function isPdfMagicBytes_(bytes) {
  return (
    bytes &&
    bytes.length >= 5 &&
    bytes[0] === 37 && // %
    bytes[1] === 80 && // P
    bytes[2] === 68 && // D
    bytes[3] === 70 && // F
    bytes[4] === 45    // -
  );
}

function validateConfig_() {
  if (!DRIVE_ID_REGEX.test(SHEET_ID) || SHEET_ID.indexOf("PUT_YOUR_") === 0) {
    throw new Error("กรุณาใส่ SHEET_ID ที่ถูกต้องใน Code.gs");
  }
  if (!DRIVE_ID_REGEX.test(PENDING_FOLDER_ID) || PENDING_FOLDER_ID.indexOf("PUT_YOUR_") === 0) {
    throw new Error("กรุณาใส่ PENDING_FOLDER_ID ที่ถูกต้องใน Code.gs");
  }
  if (!DRIVE_ID_REGEX.test(PUBLIC_FOLDER_ID) || PUBLIC_FOLDER_ID.indexOf("PUT_YOUR_") === 0) {
    throw new Error("กรุณาใส่ PUBLIC_FOLDER_ID ที่ถูกต้องใน Code.gs");
  }
  if (PENDING_FOLDER_ID === PUBLIC_FOLDER_ID) {
    throw new Error("PENDING_FOLDER_ID และ PUBLIC_FOLDER_ID ต้องเป็นคนละโฟลเดอร์กัน!");
  }
}

function ensureHeaders_(sheet) {
  const maxCols = sheet.getMaxColumns();
  if (maxCols < HEADERS.length) {
    sheet.insertColumnsAfter(maxCols, HEADERS.length - maxCols);
  }
  const currentFirstRow = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
  const hasAny = currentFirstRow.some(function (v) { return String(v).trim() !== ""; });
  if (!hasAny) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
    return;
  }
  for (let i = 0; i < HEADERS.length; i++) {
    if (String(currentFirstRow[i] || "").trim() === "") {
      sheet.getRange(1, i + 1).setValue(HEADERS[i]);
    }
  }
}

function getSubmissionSheet_() {
  validateConfig_();
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    throw new Error("ไม่พบชีทชื่อ '" + SHEET_NAME + "' กรุณารัน setupSheet() ก่อน");
  }
  return sheet;
}

function parseValidYear_(val) {
  if (val === null || val === undefined || String(val).trim() === "") return null;
  const n = Number(val);
  if (!Number.isInteger(n) || n < 1 || n > 99) return null;
  return n;
}

function isYesFlag_(val) {
  return /^(yes|true|1|ใช่)$/i.test(String(val || "").trim());
}

function normalizeSubjectName_(name) {
  return String(name || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function makeSubjectId_(yearNum, subjectName) {
  const key = String(yearNum) + "::" + normalizeSubjectName_(subjectName);
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, key, Utilities.Charset.UTF_8);
  const hex = digest.map(function (b) {
    const v = b < 0 ? b + 256 : b;
    return ("0" + v.toString(16)).slice(-2);
  }).join("");
  return "s-y" + yearNum + "-" + hex.slice(0, 10);
}

function cleanText_(val, maxLen) {
  if (typeof val !== "string") return "";
  return val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, maxLen);
}

function sanitizeForSheet_(val) {
  const s = String(val || "");
  if (/^[=+\-@\t\r]/.test(s)) {
    return "'" + s;
  }
  return s;
}

function unescapeSheetText_(val) {
  const s = String(val === null || val === undefined ? "" : val).trim();
  return s.replace(/^'([=+\-@\t\r])/, "$1");
}

function formatThaiShortDate_(date) {
  const thaiMonths = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const d = Utilities.formatDate(date, "Asia/Bangkok", "d");
  const m = parseInt(Utilities.formatDate(date, "Asia/Bangkok", "M"), 10) - 1;
  const y = parseInt(Utilities.formatDate(date, "Asia/Bangkok", "yyyy"), 10) + 543;
  return d + " " + (thaiMonths[m] || "") + " " + y;
}

function rawJsonResponse_(jsonString) {
  return ContentService
    .createTextOutput(jsonString)
    .setMimeType(ContentService.MimeType.JSON);
}

function jsonResponse_(obj) {
  return rawJsonResponse_(JSON.stringify(obj));
}