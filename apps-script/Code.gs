/**
 * ============================================================================
 * Google Apps Script Web App สำหรับรับอัปโหลดชีทสรุป (แนวทาง B-1 + เพิ่มรายวิชาใหม่)
 * ============================================================================
 * ข้อกำหนดสำคัญก่อนนำไปใช้:
 * 1) ใช้บัญชี Google แยกของโปรเจกต์ (เช่น foaccweb) เท่านั้น
 * 2) สร้าง Google Sheet 1 ไฟล์ (ตั้งสิทธิ์ Restricted: เจ้าของดูได้คนเดียว)
 * 3) สร้างโฟลเดอร์ Google Drive 2 โฟลเดอร์:
 *    - PENDING_FOLDER_ID : โฟลเดอร์พักไฟล์รออนุมัติ -> ตั้งสิทธิ์ "Restricted" (ห้ามแชร์สาธารณะ!)
 *    - PUBLIC_FOLDER_ID  : โฟลเดอร์ชีทที่อนุมัติแล้ว -> ตั้งสิทธิ์ "ทุกคนที่มีลิงก์" = "ผู้มีสิทธิ์อ่าน (Viewer)"
 * 4) วาง ID ของทั้ง 3 อย่างด้านล่าง แล้วกด Run ฟังก์ชัน setupSheet() 1 ครั้ง
 * 5) Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy
 *    (หาก Deploy ครั้งแรก: New deployment -> Web app -> Execute as: Me -> Who has access: Anyone)
 * 6) คัดลอก URL ที่ลงท้ายด้วย /exec ไปวางที่ SITE_CONFIG.appsScriptUrl ในไฟล์ data.js
 *
 * ความปลอดภัย:
 * - ไม่มี API ให้ผู้ใช้ลบ แก้ไข หรืออนุมัติไฟล์เอง (เวลาลบต้องส่งคำขอให้ผู้ดูแลดำเนินการ)
 * - ไฟล์และรายวิชาใหม่ที่อัปโหลดเข้ามาจะติดสถานะ "pending" และอยู่ในโฟลเดอร์ส่วนตัวเท่านั้นจนกว่าผู้ดูแลจะอนุมัติ
 * - ตรวจ MIME type, นามสกุล .pdf, ขนาดไฟล์ และเลขหัวไฟล์ PDF (%PDF-) เพื่อกันไฟล์ปลอม
 * - ตรวจไฟล์ซ้ำจากแถว pending/approved ที่ยังมีไฟล์จริงใน Drive (ลบแล้วอัปใหม่ได้ทันที)
 * - ป้องกัน Formula Injection ใน Google Sheet (เติม ' นำหน้า = + - @ \t \r)
 * ============================================================================
 */

// --- แก้ไขเฉพาะ 3 ค่านี้ (ห้ามนำไฟล์นี้ที่มี ID ไปฝากไว้ใน repo สาธารณะ) ---
const SHEET_ID = "1zYKkPrZawEM-TXTOwK18my5M-y3VaaSyl0-89gSJYMM";
const PENDING_FOLDER_ID = "12W1XmqfeeICpiXpgmjfQ6uFlj_XidaXy";
const PUBLIC_FOLDER_ID = "1o5OCBa--aKvSJQvuemyDNoD-F0y42C1Z";

// --- ตั้งค่าทั่วไป ---
const SHEET_NAME = "submissions";
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB ต่อไฟล์เพื่อความเสถียรของ Apps Script
const MAX_POST_CHARS = 15 * 1024 * 1024; // เพดานขนาด JSON ดิบก่อน parse
const MAX_UPLOADS_PER_MINUTE = 20;       // กันสแปมเบื้องต้นทั้งระบบ
const MAX_SUBJECT_NAME_LEN = 120;

// (ตัวเลือกเสริม) ถ้าอยากล็อกเฉพาะรหัสวิชาที่มีจริง ให้ใส่เช่น ["acc101", "acc102"]
// หมายเหตุ: รายวิชาใหม่ที่ผู้ใช้กรอกเพิ่ม (isNewSubject = true) จะยังเข้าคิวรออนุมัติได้ตามปกติ
const ALLOWED_SUBJECT_IDS = [];

const SAFE_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
const AUTO_SUBJECT_ID_REGEX = /^s-y\d{1,2}-[0-9a-f]{10}$/;
const DRIVE_ID_REGEX = /^[A-Za-z0-9_-]{10,120}$/;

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
    .addItem("2) ย้ายไฟล์ที่ตั้งสถานะ approved ทั้งหมด", "publishApprovedFiles")
    .addSeparator()
    .addItem("3) ถอนชีทแถวที่เลือกออกจากเว็บ (removed)", "revokeSelectedRow")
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
  // ตรวจสิทธิ์เข้าถึงโฟลเดอร์ทั้งสอง
  DriveApp.getFolderById(PENDING_FOLDER_ID);
  DriveApp.getFolderById(PUBLIC_FOLDER_ID);
  Logger.log("ตั้งค่าเรียบร้อย พร้อมใช้งาน!");
}

/**
 * อนุมัติแถวที่ผู้ดูแลคลิกเลือกอยู่: ย้ายไฟล์จาก Pending -> Public และตั้งสิทธิ์ Viewer เท่านั้น
 */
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
  ui.alert(messages.join("\n"));
}

/**
 * กวาดย้ายไฟล์ทุกแถวที่ผู้ดูแลเปลี่ยน status เป็น "approved" เองในตาราง
 */
function publishApprovedFiles() {
  const ui = SpreadsheetApp.getUi();
  const sheet = getSubmissionSheet_();
  ensureHeaders_(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    ui.alert("ยังไม่มีรายการชีทในตาราง");
    return;
  }
  let moved = 0;
  let skipped = 0;
  const colStatus = HEADERS.indexOf("status") + 1;
  for (let r = 2; r <= lastRow; r++) {
    const status = String(sheet.getRange(r, colStatus).getValue() || "").trim().toLowerCase();
    if (status === "approved") {
      const res = approveRowInternal_(sheet, r);
      if (res.moved) moved++;
      else skipped++;
    }
  }
  ui.alert("ดำเนินการเสร็จสิ้น: เผยแพร่/ตรวจสอบสำเร็จ " + moved + " รายการ, ข้าม " + skipped + " รายการ");
}

/**
 * ถอนชีทออกจากหน้าเว็บเมื่อได้รับคำขอลบ: เปลี่ยนสถานะเป็น removed และย้ายกลับโฟลเดอร์ส่วนตัว
 */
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
    ui.alert("แถวที่ " + startRow + " ยังไม่มีข้อมูล กรุณาเลือกแถวที่มีข้อมูลชีท");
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
      const file = DriveApp.getFileById(driveFileId);
      file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
      file.moveTo(pendingFolder);
    }
    activeSheet.getRange(row, colStatus).setValue("removed");
    messages.push("ถอนชีทแถวที่ " + row + " ออกจากหน้าเว็บแล้ว (สถานะ: removed และตั้งไฟล์กลับเป็นส่วนตัว)");
  }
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

  // หากเป็นรายวิชาใหม่และผู้ดูแลแก้ไขชื่อ/ชั้นปีในตารางก่อนอนุมัติ ให้คำนวณ subjectId ใหม่ให้ตรงกัน
  const curSubjectId = String(rowValues[colSubjectId - 1] || "").trim();
  const curSubjectName = unescapeSheetText_(rowValues[colSubjectName - 1]).replace(/\s+/g, " ");
  const rawCurYear = rowValues[colSubjectYear - 1];
  const curYear = parseValidYear_(rawCurYear);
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
  // บังคับสิทธิ์อ่านอย่างเดียว (Viewer) เพื่อให้ทุกคนเปิดอ่าน/โหลดได้แต่แก้หรือลบไม่ได้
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
 * HTTP Endpoints (doGet: อ่านเฉพาะรายการ approved / doPost: รับอัปโหลดเป็น pending)
 * -------------------------------------------------------------------------- */
function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action).trim() : "list";
    if (action === "ping") {
      return jsonResponse_({ ok: true, service: "foacc-summary-upload" });
    }
    if (action !== "list") {
      return jsonResponse_({ ok: false, error: "ไม่รองรับคำสั่งนี้" });
    }

    const sheet = getSubmissionSheet_();
    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastRow < 2 || lastCol < 1) {
      return jsonResponse_({ ok: true, sheets: [] });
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
        examPeriod: normalizeExamPeriod_(unescapeSheetText_(r[idx.examPeriod])),
        description: unescapeSheetText_(r[idx.description]),
        contributor: unescapeSheetText_(r[idx.contributor]),
        dateAdded: unescapeSheetText_(r[idx.dateAdded]),
        fileType: "pdf",
        driveFileId: driveFileId,
        isSample: false
      });
    }

    return jsonResponse_({ ok: true, sheets: approvedSheets });
  } catch (err) {
    Logger.log("doGet error: " + err);
    return jsonResponse_({ ok: false, error: "ไม่สามารถดึงรายการชีทที่อนุมัติแล้วได้" });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    if (!e || !e.postData || typeof e.postData.contents !== "string") {
      return jsonResponse_({ ok: false, error: "ไม่พบข้อมูลที่ส่งมา" });
    }
    if (e.postData.contents.length > MAX_POST_CHARS) {
      return jsonResponse_({ ok: false, error: "ขนาดข้อมูลเกินกำหนด (จำกัดไฟล์ PDF ไม่เกิน 10 MB)" });
    }

    const payload = JSON.parse(e.postData.contents);
    if (!payload || typeof payload !== "object") {
      return jsonResponse_({ ok: false, error: "รูปแบบข้อมูลไม่ถูกต้อง" });
    }

    // Honeypot กันบอทอัตโนมัติ
    if (payload.website && String(payload.website).trim() !== "") {
      return jsonResponse_({ ok: false, error: "ปฏิเสธคำขอที่ไม่ถูกต้อง" });
    }

    // ไม่อนุญาตให้แก้ไข/ลบ/อนุมัติผ่าน HTTP
    if (payload.action && String(payload.action).trim() !== "upload") {
      return jsonResponse_({ ok: false, error: "ไม่อนุญาตคำสั่งนี้ ผู้ใช้สามารถส่งอัปโหลดได้เท่านั้น" });
    }

    if (payload.consent !== true) {
      return jsonResponse_({ ok: false, error: "กรุณายืนยันข้อตกลงลิขสิทธิ์และความเป็นส่วนตัวก่อนอัปโหลด" });
    }

    // ตรวจ Rate limit เบื้องต้น
    const cache = CacheService.getScriptCache();
    const minuteBucket = "rate_" + Math.floor(Date.now() / 60000);
    const currentCount = parseInt(cache.get(minuteBucket) || "0", 10);
    if (currentCount >= MAX_UPLOADS_PER_MINUTE) {
      return jsonResponse_({ ok: false, error: "มีผู้ส่งไฟล์เข้ามาจำนวนมากในขณะนี้ กรุณารอ 1 นาทีแล้วลองใหม่" });
    }

    // ตรวจฟิลด์ข้อความ
    const title = cleanText_(payload.title, 200);
    const isNewSubject = payload.isNewSubject === true;
    const rawSubjectId = cleanText_(payload.subjectId, 64);
    const subjectName = cleanText_(payload.subjectName, MAX_SUBJECT_NAME_LEN).replace(/\s+/g, " ");
    const subjectYear = parseValidYear_(payload.subjectYear);
    let level = cleanText_(payload.level, 40);
    const semester = cleanText_(payload.semester, 30);
    const examPeriod = normalizeExamPeriod_(cleanText_(payload.examPeriod, 20));
    const description = cleanText_(payload.description, 500);
    const contributor = cleanText_(payload.contributor, 80);
    const rawFileName = cleanText_(payload.fileName, 160);
    const mimeType = cleanText_(payload.mimeType, 60).toLowerCase();

    if (!title) return jsonResponse_({ ok: false, error: "กรุณากรอกชื่อชีทสรุป" });

    let subjectId = rawSubjectId;
    if (isNewSubject) {
      if (!subjectName) {
        return jsonResponse_({ ok: false, error: "กรุณากรอกชื่อรายวิชาใหม่" });
      }
      if (subjectYear === null) {
        return jsonResponse_({ ok: false, error: "กรุณาเลือกชั้นปีของรายวิชาใหม่" });
      }
      subjectId = makeSubjectId_(subjectYear, subjectName);
      if (!level) {
        level = "ปี " + subjectYear;
      }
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

    // ตรวจข้อมูลไฟล์ Base64
    const base64Data = typeof payload.fileBase64 === "string" ? payload.fileBase64.trim() : "";
    if (!base64Data) {
      return jsonResponse_({ ok: false, error: "ไม่พบข้อมูลไฟล์ PDF" });
    }
    const estimatedBytes = Math.floor(base64Data.length * 0.75);
    if (estimatedBytes > MAX_FILE_BYTES + 1024) {
      return jsonResponse_({ ok: false, error: "ไฟล์ใหญ่เกินกำหนด (จำกัดไม่เกิน 10 MB)" });
    }

    const bytes = Utilities.base64Decode(base64Data);
    if (!bytes || bytes.length === 0) {
      return jsonResponse_({ ok: false, error: "ไฟล์ PDF ว่างเปล่าหรือไม่สามารถถอดรหัสได้" });
    }
    if (bytes.length > MAX_FILE_BYTES) {
      return jsonResponse_({ ok: false, error: "ไฟล์ใหญ่เกินกำหนด (จำกัดไม่เกิน 10 MB)" });
    }

    // ตรวจ Magic bytes ของ PDF: "%PDF-" (37, 80, 68, 70, 45)
    if (
      bytes.length < 5 ||
      bytes[0] !== 37 ||
      bytes[1] !== 80 ||
      bytes[2] !== 68 ||
      bytes[3] !== 70 ||
      bytes[4] !== 45
    ) {
      return jsonResponse_({ ok: false, error: "ไฟล์ที่ส่งมาไม่ใช่ไฟล์ PDF ที่ถูกต้อง" });
    }

    const digestBytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes);
    const sha256Hex = digestBytes.map(function (b) {
      const v = b < 0 ? b + 256 : b;
      return ("0" + v.toString(16)).slice(-2);
    }).join("");

    locked = lock.tryLock(10000);
    if (!locked) {
      return jsonResponse_({ ok: false, error: "ระบบกำลังบันทึกไฟล์อื่นอยู่ กรุณาลองกดส่งใหม่อีกครั้ง" });
    }

    const sheet = getSubmissionSheet_();
    ensureHeaders_(sheet);

    // ตรวจไฟล์ซ้ำจากแถวใน Sheet (เฉพาะสถานะ pending / approved และไฟล์ใน Drive ยังอยู่จริง)
    const dupMatch = findActiveDuplicateBySha256_(sheet, sha256Hex);
    if (dupMatch) {
      const statusLabel = dupMatch.status === "approved" ? "เผยแพร่บนเว็บแล้ว" : "รออนุมัติ";
      return jsonResponse_({
        ok: false,
        error: "ไฟล์นี้มีอยู่ในระบบแล้ว (สถานะ: " + statusLabel + ") หากต้องการอัปโหลดใหม่กรุณาลบรายการเดิมหรือแจ้งผู้ดูแล"
      });
    }

    const now = new Date();
    const shortRand = Utilities.getUuid().replace(/-/g, "").slice(0, 6);
    const submissionId = "u-" + now.getTime() + "-" + shortRand;
    const safeStoredFileName = subjectId + "_" + submissionId + ".pdf";
    const blob = Utilities.newBlob(bytes, "application/pdf", safeStoredFileName);

    // บันทึกไฟล์ลงโฟลเดอร์พักส่วนตัว (PRIVATE) ก่อนเท่านั้น
    const pendingFolder = DriveApp.getFolderById(PENDING_FOLDER_ID);
    const driveFile = pendingFolder.createFile(blob);
    driveFile.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);

    const dateAdded = formatThaiShortDate_(now);
    const rowData = [
      submissionId,
      "pending", // บังคับเป็น pending เสมอ
      sanitizeForSheet_(title),
      subjectId,
      sanitizeForSheet_(level),
      sanitizeForSheet_(semester),
      examPeriod,
      sanitizeForSheet_(description),
      sanitizeForSheet_(contributor),
      dateAdded,
      "pdf",
      driveFile.getId(),
      sanitizeForSheet_(rawFileName),
      bytes.length,
      sha256Hex,
      now.toISOString(),
      "",
      "",
      sanitizeForSheet_(subjectName),
      subjectYear !== null ? subjectYear : "",
      isNewSubject ? "yes" : ""
    ];
    sheet.appendRow(rowData);

    cache.put(minuteBucket, String(currentCount + 1), 120);

    const successMessage = isNewSubject
      ? "อัปโหลดสำเร็จ! ชีทและรายวิชาใหม่ \"" + subjectName + "\" อยู่ในสถานะรออนุมัติ (pending) เมื่อผู้ดูแลอนุมัติแล้วจะแสดงทั้งในหน้าคลังสรุปและในรายการเลือกโดยอัตโนมัติ"
      : "อัปโหลดสำเร็จ! ชีทของคุณอยู่ในสถานะรออนุมัติโดยผู้ดูแล (pending) เมื่อตรวจสอบลิขสิทธิ์เรียบร้อยแล้วจะแสดงบนหน้าเว็บโดยอัตโนมัติ";

    return jsonResponse_({
      ok: true,
      id: submissionId,
      status: "pending",
      subjectId: subjectId,
      isNewSubject: isNewSubject,
      message: successMessage
    });
  } catch (err) {
    Logger.log("doPost error: " + err);
    return jsonResponse_({ ok: false, error: "เกิดข้อผิดพลาดฝั่งระบบรับไฟล์ กรุณาลองใหม่อีกครั้ง" });
  } finally {
    if (locked) {
      lock.releaseLock();
    }
  }
}

/* --------------------------------------------------------------------------
 * Helper functions
 * -------------------------------------------------------------------------- */
function findActiveDuplicateBySha256_(sheet, sha256Hex) {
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

  const values = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  const target = String(sha256Hex || "").trim().toLowerCase();

  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    const rowSha = String(r[idx.fileSha256] || "").trim().toLowerCase();
    if (!rowSha || rowSha !== target) continue;

    const status = String(r[idx.status] || "").trim().toLowerCase();
    if (status !== "pending" && status !== "approved") continue;

    const driveFileId = idx.driveFileId !== undefined ? String(r[idx.driveFileId] || "").trim() : "";
    if (DRIVE_ID_REGEX.test(driveFileId)) {
      try {
        const existingFile = DriveApp.getFileById(driveFileId);
        if (existingFile.isTrashed()) {
          continue; // ไฟล์อยู่ในถังขยะแล้ว -> อนุญาตให้อัปโหลดใหม่ได้
        }
      } catch (_err) {
        continue; // ไฟล์ถูกลบถาวรไปแล้ว -> อนุญาตให้อัปโหลดใหม่ได้
      }
    }

    return { row: i + 2, status: status };
  }
  return null;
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

function normalizeExamPeriod_(period) {
  const v = String(period || "").trim();
  if (v === "กลางภาค") return "กลางภาค";
  if (v === "ปลายภาค") return "ปลายภาค";
  return "อื่นๆ";
}

function formatThaiShortDate_(date) {
  const thaiMonths = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const d = Utilities.formatDate(date, "Asia/Bangkok", "d");
  const m = parseInt(Utilities.formatDate(date, "Asia/Bangkok", "M"), 10) - 1;
  const y = parseInt(Utilities.formatDate(date, "Asia/Bangkok", "yyyy"), 10) + 543;
  return d + " " + (thaiMonths[m] || "") + " " + y;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}