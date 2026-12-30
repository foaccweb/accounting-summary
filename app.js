/* ============================================================================
 * โค้ดทำงานหลักของเว็บไซต์ (app.js) — ฉบับ v4.0
 * - Resumable Upload สูงสุด 50 MB (หั่นก้อนละ 4 MiB + Progress bar + Retry + ยกเลิก)
 * - เสถียรเมื่อไฟล์เยอะ: localStorage SWR cache (60 วิ), ดัชนี O(1),
 *   Debounce ค้นหา 150ms และแบ่งแสดงผลทีละ 24 การ์ด (Pagination)
 * - ไม่มีส่วนแยกกลางภาค/ปลายภาค และไม่มีกล่องข้อมูลผู้ดูแลหน้า about.html
 * - สร้าง DOM ด้วย createElement / createElementNS / textContent เท่านั้น
 * ============================================================================ */

(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const DEFAULT_ACCENT = "#B567AC";
  const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
  const SAFE_ID_REGEX = /^[A-Za-z0-9_-]+$/;
  const YEAR_PARAM_REGEX = /^[1-9]\d{0,1}$/;
  const DRIVE_ID_REGEX = /^[A-Za-z0-9_-]{10,120}$/;
  const SAMPLE_PDF_REGEX = /^samples\/[A-Za-z0-9._-]+\.pdf$/i;
  const LOCAL_IMAGE_REGEX = /^[A-Za-z0-9/_-]+\.(?:png|jpe?g|webp|gif|svg)$/i;
  const NEW_SUBJECT_OPTION_VALUE = "__new__";
  const MAX_SUBJECT_NAME_LEN = 120;

  const DEFAULT_CHUNK_BYTES = 4 * 1024 * 1024;
  const DRIVE_CHUNK_ALIGN = 256 * 1024;
  const MAX_CHUNK_RETRIES = 4;
  const MAX_RESYNC_ATTEMPTS = 6;
  const SHEETS_PER_PAGE = 24;
  const SEARCH_DEBOUNCE_MS = 150;
  const REMOTE_CACHE_TTL_MS = 60 * 1000;
  const REMOTE_CACHE_KEY_PREFIX = "foacc_approved_cache_v1::";

  let SITE_DATA = null;
  let currentRemoteSignature = "";
  let remoteSyncState = { status: "idle", addedCount: 0, addedSubjects: 0, message: "" };
  let refreshSubmitSubjectsFn = null;

  /* ---------------- ตัวช่วยสร้าง DOM และ SVG ---------------- */
  function clearNode(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function appendChildren(parent, children) {
    if (children === null || children === undefined || children === false || children === true) return;
    const list = Array.isArray(children) ? children : [children];
    for (let i = 0; i < list.length; i++) {
      const child = list[i];
      if (child === null || child === undefined || child === false || child === true) continue;
      if (typeof child === "string" || typeof child === "number") {
        parent.appendChild(document.createTextNode(String(child)));
      } else if (child instanceof Node) {
        parent.appendChild(child);
      }
    }
  }

  function el(tag, options, children) {
    const node = document.createElement(tag);
    if (options && typeof options === "object") {
      if (options.className) node.className = options.className;
      if (options.id) node.id = options.id;
      if (options.text !== undefined && options.text !== null) node.textContent = String(options.text);
      if (options.attrs && typeof options.attrs === "object") {
        Object.keys(options.attrs).forEach((key) => {
          const val = options.attrs[key];
          if (val !== null && val !== undefined && val !== false) {
            node.setAttribute(key, val === true ? "" : String(val));
          }
        });
      }
      if (options.props && typeof options.props === "object") {
        Object.keys(options.props).forEach((key) => { node[key] = options.props[key]; });
      }
      if (options.style && typeof options.style === "object") {
        Object.keys(options.style).forEach((key) => {
          const val = options.style[key];
          if (val === null || val === undefined) return;
          if (key.startsWith("--")) node.style.setProperty(key, String(val));
          else node.style[key] = String(val);
        });
      }
    }
    appendChildren(node, children);
    return node;
  }

  function svgEl(tag, attrs, children) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs && typeof attrs === "object") {
      Object.keys(attrs).forEach((key) => {
        const val = attrs[key];
        if (val !== null && val !== undefined && val !== false) node.setAttribute(key, String(val));
      });
    }
    if (Array.isArray(children)) {
      for (let i = 0; i < children.length; i++) {
        if (children[i] instanceof Node) node.appendChild(children[i]);
      }
    }
    return node;
  }

  function toFragment(nodes) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i] instanceof Node) frag.appendChild(nodes[i]);
    }
    return frag;
  }

  /* ---------------- ไอคอนและภาพดอกไม้ SVG ---------------- */
  function createFlowerIcon(includeClass) {
    const attrs = { viewBox: "0 0 28 28", "aria-hidden": "true" };
    if (includeClass !== false) attrs.class = "flower-icon";
    const colors = ["#D28BB5", "#DEA6D5", "#C5A6C7", "#A378B5", "#B567AC"];
    const parts = colors.map((color, idx) =>
      svgEl("ellipse", { rx: "4.5", ry: "7.2", transform: `rotate(${idx * 72}) translate(0,-5.8)`, fill: color })
    );
    parts.push(
      svgEl("circle", { r: "3.8", fill: "#FFF7FA", stroke: "#766092", "stroke-width": "1" }),
      svgEl("circle", { r: "1.7", fill: "#F2C86B" })
    );
    return svgEl("svg", attrs, [svgEl("g", { transform: "translate(14,14)" }, parts)]);
  }

  function createFloralDividerSvg() {
    const colors = ["#B567AC", "#D28BB5", "#DEA6D5", "#C5A6C7", "#A378B5"];
    const center = colors.map((color, idx) =>
      svgEl("ellipse", { rx: "3.5", ry: "6", transform: `rotate(${idx * 72}) translate(0,-5)`, fill: color })
    );
    center.push(svgEl("circle", { r: "3", fill: "#FFFFFF" }), svgEl("circle", { r: "1.4", fill: "#F2C86B" }));
    return svgEl("svg", { viewBox: "0 0 240 28", "aria-hidden": "true" }, [
      svgEl("path", { d: "M12,14 Q55,14 96,14 M144,14 Q185,14 228,14", stroke: "#C5A6C7", "stroke-width": "1.6", "stroke-linecap": "round" }),
      svgEl("ellipse", { cx: "78", cy: "14", rx: "7", ry: "3.2", transform: "rotate(-18 78 14)", fill: "#C5A6C7", opacity: "0.75" }),
      svgEl("ellipse", { cx: "162", cy: "14", rx: "7", ry: "3.2", transform: "rotate(18 162 14)", fill: "#C5A6C7", opacity: "0.75" }),
      svgEl("circle", { cx: "96", cy: "14", r: "3", fill: "#DEA6D5" }),
      svgEl("circle", { cx: "144", cy: "14", r: "3", fill: "#DEA6D5" }),
      svgEl("g", { transform: "translate(120,14)" }, center)
    ]);
  }

  function createBouquetFlower(tx, ty, rx, ry, dist, startAngle, step, colors, outerCircle, innerCircle) {
    const children = colors.map((color, idx) =>
      svgEl("ellipse", { rx: rx, ry: ry, transform: `rotate(${startAngle + idx * step}) translate(0,-${dist})`, fill: color })
    );
    children.push(svgEl("circle", outerCircle), svgEl("circle", innerCircle));
    return svgEl("g", { transform: `translate(${tx},${ty})` }, children);
  }

  function createBouquetSvg() {
    return svgEl("svg", { class: "hero-bouquet-svg", viewBox: "0 0 220 220", role: "img", "aria-label": "ภาพประกอบช่อดอกไม้โทนม่วง" }, [
      svgEl("defs", {}, [
        svgEl("radialGradient", { id: "bouquetBg", cx: "50%", cy: "45%", r: "55%" }, [
          svgEl("stop", { offset: "0%", "stop-color": "#FFFFFF" }),
          svgEl("stop", { offset: "100%", "stop-color": "#F6EDF9" })
        ])
      ]),
      svgEl("circle", { cx: "110", cy: "110", r: "106", fill: "url(#bouquetBg)" }),
      svgEl("g", { opacity: "0.88" }, [
        svgEl("path", { d: "M110,142 C82,126 52,102 44,72 C68,72 90,88 110,142 Z", fill: "#9BB5AA" }),
        svgEl("path", { d: "M110,142 C138,126 168,102 176,72 C152,72 130,88 110,142 Z", fill: "#9BB5AA" }),
        svgEl("path", { d: "M110,136 C96,104 92,66 110,34 C128,66 124,104 110,136 Z", fill: "#8BA89E" }),
        svgEl("path", { d: "M104,142 C72,138 44,126 36,104 C56,100 84,114 104,142 Z", fill: "#A9C1B7" }),
        svgEl("path", { d: "M116,142 C148,138 176,126 184,104 C164,100 136,114 116,142 Z", fill: "#A9C1B7" })
      ]),
      svgEl("g", { stroke: "#6C8C80", "stroke-width": "3.2", "stroke-linecap": "round", fill: "none" }, [
        svgEl("path", { d: "M110,176 C106,148 92,124 72,96" }),
        svgEl("path", { d: "M110,176 C109,146 106,118 110,76" }),
        svgEl("path", { d: "M110,176 C114,148 128,124 148,96" }),
        svgEl("path", { d: "M110,176 C100,154 78,136 58,120" }),
        svgEl("path", { d: "M110,176 C120,154 142,136 162,120" })
      ]),
      svgEl("path", { d: "M74,126 L110,192 L146,126 L128,120 L110,138 L92,120 Z", fill: "#E7D3EE", stroke: "#A378B5", "stroke-width": "2", "stroke-linejoin": "round" }),
      svgEl("path", { d: "M84,129 L110,188 L136,129", fill: "none", stroke: "#C5A6C7", "stroke-width": "1.5" }),
      createBouquetFlower(68, 94, 10, 15, 12, 0, 72, ["#DEA6D5", "#DEA6D5", "#C5A6C7", "#C5A6C7", "#DEA6D5"], { r: "7.5", fill: "#FFF7FA" }, { r: "4", fill: "#F2C86B" }),
      createBouquetFlower(152, 94, 10, 15, 12, 18, 72, ["#D28BB5", "#DEA6D5", "#D28BB5", "#C5A6C7", "#DEA6D5"], { r: "7.5", fill: "#FFF7FA" }, { r: "4", fill: "#F2C86B" }),
      createBouquetFlower(110, 64, 11, 16, 13, 0, 60, ["#A378B5", "#B567AC", "#A378B5", "#C5A6C7", "#B567AC", "#C5A6C7"], { r: "8.2", fill: "#FFF7FA" }, { r: "4.5", fill: "#F2C86B" }),
      createBouquetFlower(110, 104, 12, 18, 14, 36, 72, ["#766092", "#B567AC", "#D28BB5", "#A378B5", "#B567AC"], { r: "9.5", fill: "#FFFFFF", stroke: "#E7D3EE", "stroke-width": "2" }, { r: "5", fill: "#F2C86B" }),
      svgEl("g", {}, [
        svgEl("circle", { cx: "54", cy: "116", r: "8", fill: "#C5A6C7" }),
        svgEl("circle", { cx: "54", cy: "116", r: "3", fill: "#FFFFFF" }),
        svgEl("circle", { cx: "166", cy: "116", r: "8", fill: "#A378B5" }),
        svgEl("circle", { cx: "166", cy: "116", r: "3", fill: "#FFFFFF" }),
        svgEl("circle", { cx: "84", cy: "54", r: "6", fill: "#D28BB5" }),
        svgEl("circle", { cx: "84", cy: "54", r: "2.2", fill: "#FFF7FA" }),
        svgEl("circle", { cx: "136", cy: "54", r: "6", fill: "#DEA6D5" }),
        svgEl("circle", { cx: "136", cy: "54", r: "2.2", fill: "#FFF7FA" }),
        svgEl("circle", { cx: "48", cy: "64", r: "3", fill: "#DEA6D5" }),
        svgEl("circle", { cx: "172", cy: "62", r: "3.2", fill: "#C5A6C7" }),
        svgEl("circle", { cx: "110", cy: "28", r: "2.6", fill: "#B567AC" })
      ]),
      svgEl("g", { transform: "translate(110,152)" }, [
        svgEl("path", { d: "M-2,0 C-18,-12 -28,-4 -22,6 C-16,12 -6,4 -2,0 Z", fill: "#B567AC" }),
        svgEl("path", { d: "M2,0 C18,-12 28,-4 22,6 C16,12 6,4 2,0 Z", fill: "#B567AC" }),
        svgEl("path", { d: "M-4,4 L-14,22 L-5,18 L0,6 Z", fill: "#766092" }),
        svgEl("path", { d: "M4,4 L14,22 L5,18 L0,6 Z", fill: "#766092" }),
        svgEl("circle", { r: "5.5", fill: "#766092", stroke: "#FFFFFF", "stroke-width": "1.5" })
      ])
    ]);
  }

  function createIcon(name) {
    const a = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-linecap": "round", "aria-hidden": "true" };
    if (name === "menu") {
      a["stroke-width"] = "2.3";
      return svgEl("svg", a, [svgEl("path", { d: "M4 7h16M4 12h16M4 17h16" })]);
    }
    if (name === "close") {
      a["stroke-width"] = "2.3";
      return svgEl("svg", a, [svgEl("path", { d: "M6 6l12 12M18 6L6 18" })]);
    }
    if (name === "search") {
      a["stroke-width"] = "2.2";
      return svgEl("svg", a, [svgEl("circle", { cx: "11", cy: "11", r: "7" }), svgEl("path", { d: "M20 20l-4-4" })]);
    }
    if (name === "read") {
      a["stroke-width"] = "2.2";
      a["stroke-linejoin"] = "round";
      return svgEl("svg", a, [
        svgEl("path", { d: "M14 3h7v7" }),
        svgEl("path", { d: "M10 14L21 3" }),
        svgEl("path", { d: "M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" })
      ]);
    }
    if (name === "download") {
      a["stroke-width"] = "2.2";
      a["stroke-linejoin"] = "round";
      return svgEl("svg", a, [svgEl("path", { d: "M12 3v12" }), svgEl("path", { d: "M7 10l5 5 5-5" }), svgEl("path", { d: "M5 21h14" })]);
    }
    if (name === "upload") {
      a["stroke-width"] = "2.2";
      a["stroke-linejoin"] = "round";
      return svgEl("svg", a, [svgEl("path", { d: "M12 16V4" }), svgEl("path", { d: "M7 9l5-5 5 5" }), svgEl("path", { d: "M5 20h14" })]);
    }
    if (name === "info") {
      a["stroke-width"] = "2.2";
      a["stroke-linejoin"] = "round";
      return svgEl("svg", a, [svgEl("circle", { cx: "12", cy: "12", r: "9" }), svgEl("path", { d: "M12 16v-4" }), svgEl("circle", { cx: "12", cy: "8", r: "0.8", fill: "currentColor" })]);
    }
    if (name === "arrowRight") {
      a["stroke-width"] = "2.3";
      a["stroke-linejoin"] = "round";
      return svgEl("svg", a, [svgEl("path", { d: "M5 12h14" }), svgEl("path", { d: "M13 6l6 6-6 6" })]);
    }
    if (name === "arrowLeft") {
      a["stroke-width"] = "2.3";
      a["stroke-linejoin"] = "round";
      return svgEl("svg", a, [svgEl("path", { d: "M19 12H5" }), svgEl("path", { d: "M11 6l-6 6 6 6" })]);
    }
    return svgEl("svg", a, []);
  }

  /* ---------------- ตรวจสอบและกรองข้อมูล ---------------- */
  function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }

  function safeString(v, fallback) {
    if (typeof v !== "string") return fallback;
    const t = v.trim();
    return t ? t : fallback;
  }

  function normalizeSubjectName(name) {
    return typeof name === "string" ? name.trim().replace(/\s+/g, " ").toLowerCase() : "";
  }

  function safeHexColor(v, fallback) {
    if (typeof v !== "string") return fallback;
    const t = v.trim();
    return HEX_COLOR_REGEX.test(t) ? t : fallback;
  }

  function safeId(v, maxLen) {
    if (typeof v !== "string") return "";
    const t = v.trim();
    return t && t.length <= maxLen && SAFE_ID_REGEX.test(t) ? t : "";
  }

  function isValidDriveFileId(rawId) {
    return typeof rawId === "string" && DRIVE_ID_REGEX.test(rawId.trim());
  }

  function safeExternalUrl(rawUrl) {
    if (typeof rawUrl !== "string") return "";
    const t = rawUrl.trim();
    if (!t || /[\s\u0000-\u001F\u007F]/.test(t)) return "";
    try {
      const p = new URL(t);
      if (p.protocol !== "https:" || p.username || p.password || !p.hostname) return "";
      return p.href;
    } catch (_err) {
      return "";
    }
  }

  function safeImageUrl(rawUrl) {
    if (typeof rawUrl !== "string") return "";
    const t = rawUrl.trim();
    if (!t || /[\s\u0000-\u001F\u007F]/.test(t)) return "";
    if (/^https:\/\//i.test(t)) return safeExternalUrl(t);
    if (!t.startsWith("/") && !t.includes("..") && !t.includes("//") && !t.includes(":") && !t.includes("\\") && LOCAL_IMAGE_REGEX.test(t)) {
      return t;
    }
    return "";
  }

  function safeAppsScriptUrl(rawUrl) {
    const clean = safeExternalUrl(rawUrl);
    if (!clean) return "";
    try {
      const p = new URL(clean);
      if (p.hostname.toLowerCase() !== "script.google.com" || !/\/exec$/i.test(p.pathname)) return "";
      return p.origin + p.pathname;
    } catch (_err) {
      return "";
    }
  }

  function safeMaxUploadSizeMB(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 50;
    return Math.min(100, Math.max(1, Math.round(n)));
  }

  function safeSamplePath(rawPath) {
    if (typeof rawPath !== "string") return "";
    const t = rawPath.trim();
    if (!t || t.includes("..") || t.includes("\\")) return "";
    return SAMPLE_PDF_REGEX.test(t) ? t : "";
  }

  function validateSheetRecord(raw, subjectMap, seenSheetIds, isRemote, context) {
    if (!isPlainObject(raw)) return null;
    if (isRemote && safeString(raw.status, "").toLowerCase() !== "approved") return null;

    const id = safeId(raw.id, 80);
    if (!id || seenSheetIds.has(id)) return null;

    const title = safeString(raw.title, "");
    const subjectId = safeId(raw.subjectId, 64);
    if (!title || !subjectId) return null;

    let resolvedSubjectId = subjectId;
    let pendingNewSubject = null;
    if (!subjectMap.has(subjectId)) {
      if (isRemote && context && context.seenYears && Array.isArray(context.subjects)) {
        const cleanSubName = safeString(raw.subjectName, "").replace(/\s+/g, " ").slice(0, MAX_SUBJECT_NAME_LEN);
        const hasYear = raw.subjectYear !== undefined && raw.subjectYear !== null && String(raw.subjectYear).trim() !== "";
        const parsedYear = hasYear ? Number(raw.subjectYear) : NaN;
        if (cleanSubName && Number.isInteger(parsedYear) && context.seenYears.has(parsedYear)) {
          const norm = normalizeSubjectName(cleanSubName);
          const dup = context.subjects.find((s) => s.year === parsedYear && normalizeSubjectName(s.name) === norm);
          if (dup) {
            resolvedSubjectId = dup.id;
          } else {
            pendingNewSubject = { id: subjectId, name: cleanSubName, year: parsedYear, isSample: false };
            resolvedSubjectId = subjectId;
          }
        } else {
          return null;
        }
      } else {
        return null;
      }
    }

    let driveFileId = "";
    let driveIdInvalid = false;
    if (raw.driveFileId !== undefined && raw.driveFileId !== null) {
      if (typeof raw.driveFileId !== "string") {
        driveIdInvalid = true;
      } else {
        const trimmedDriveId = raw.driveFileId.trim();
        if (trimmedDriveId) {
          if (isValidDriveFileId(trimmedDriveId)) driveFileId = trimmedDriveId;
          else driveIdInvalid = true;
        }
      }
    }
    if (isRemote && !driveFileId) return null;

    let sampleFile = "";
    if (!isRemote && typeof raw.sampleFile === "string") {
      sampleFile = safeSamplePath(raw.sampleFile);
    }

    if (pendingNewSubject) {
      subjectMap.set(pendingNewSubject.id, pendingNewSubject);
      context.subjects.push(pendingNewSubject);
    }

    return {
      id: id,
      title: title,
      subjectId: resolvedSubjectId,
      level: safeString(raw.level, ""),
      semester: safeString(raw.semester, ""),
      description: safeString(raw.description, ""),
      contributor: safeString(raw.contributor, ""),
      dateAdded: safeString(raw.dateAdded, ""),
      fileType: safeString(raw.fileType, "pdf"),
      driveFileId: driveFileId,
      driveIdInvalid: driveIdInvalid,
      sampleFile: sampleFile,
      isSample: isRemote ? false : raw.isSample === true,
      _searchText: ""
    };
  }

  /* ---------------- ดัชนี O(1) และแคชฝั่งเบราว์เซอร์ (SWR) ---------------- */
  function rebuildIndexes() {
    const subjectsByYear = new Map();
    const sheetsBySubject = new Map();
    const sheetCountByYear = new Map();

    SITE_DATA.years.forEach((y) => {
      subjectsByYear.set(y.year, []);
      sheetCountByYear.set(y.year, 0);
    });

    SITE_DATA.subjects.forEach((s) => {
      if (!subjectsByYear.has(s.year)) subjectsByYear.set(s.year, []);
      subjectsByYear.get(s.year).push(s);
      sheetsBySubject.set(s.id, []);
    });

    SITE_DATA.sheets.forEach((sh) => {
      const subj = SITE_DATA.subjectMap.get(sh.subjectId);
      sh._searchText = [sh.title, subj ? subj.name : "", sh.description, sh.contributor].join(" ").toLowerCase();

      if (!sheetsBySubject.has(sh.subjectId)) sheetsBySubject.set(sh.subjectId, []);
      sheetsBySubject.get(sh.subjectId).push(sh);

      if (subj) sheetCountByYear.set(subj.year, (sheetCountByYear.get(subj.year) || 0) + 1);
    });

    SITE_DATA.subjectsByYear = subjectsByYear;
    SITE_DATA.sheetsBySubject = sheetsBySubject;
    SITE_DATA.sheetCountByYear = sheetCountByYear;
  }

  function applyRemoteSheets(rawRemoteSheets) {
    const subjects = SITE_DATA.baseSubjects.slice();
    const subjectMap = new Map();
    subjects.forEach((s) => subjectMap.set(s.id, s));

    const sheets = SITE_DATA.baseSheets.slice();
    const seenSheetIds = new Set(SITE_DATA.baseSheetIds);
    const context = { seenYears: SITE_DATA.seenYears, subjects: subjects };
    const sigParts = [];

    let addedCount = 0;
    const list = Array.isArray(rawRemoteSheets) ? rawRemoteSheets : [];
    for (let i = 0; i < list.length; i++) {
      const validated = validateSheetRecord(list[i], subjectMap, seenSheetIds, true, context);
      if (validated) {
        seenSheetIds.add(validated.id);
        sheets.push(validated);
        addedCount += 1;
        sigParts.push(`${validated.id}|${validated.subjectId}|${validated.driveFileId}|${validated.title}|${validated.semester}`);
      }
    }

    const addedSubjects = subjects.length - SITE_DATA.baseSubjects.length;
    sigParts.sort();
    SITE_DATA.subjects = subjects;
    SITE_DATA.subjectMap = subjectMap;
    SITE_DATA.sheets = sheets;
    SITE_DATA.seenSheetIds = seenSheetIds;
    rebuildIndexes();

    return { addedCount: addedCount, addedSubjects: addedSubjects, signature: sigParts.join(";;") };
  }

  function readRemoteCache(appsScriptUrl) {
    if (!appsScriptUrl) return null;
    try {
      const raw = window.localStorage.getItem(REMOTE_CACHE_KEY_PREFIX + appsScriptUrl);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Number.isFinite(parsed.fetchedAt) || !Array.isArray(parsed.sheets)) return null;
      return parsed;
    } catch (_err) {
      return null;
    }
  }

  function writeRemoteCache(appsScriptUrl, rawSheets) {
    if (!appsScriptUrl || !Array.isArray(rawSheets)) return;
    try {
      window.localStorage.setItem(
        REMOTE_CACHE_KEY_PREFIX + appsScriptUrl,
        JSON.stringify({ fetchedAt: Date.now(), sheets: rawSheets })
      );
    } catch (_err) {
      // ข้ามหากพื้นที่เก็บข้อมูลเต็มหรืออยู่ในโหมดส่วนตัว
    }
  }

  function loadAndValidateData() {
    if (
      typeof SITE_CONFIG === "undefined" || typeof YEARS === "undefined" ||
      typeof SUBJECTS === "undefined" || typeof SHEETS === "undefined" ||
      !isPlainObject(SITE_CONFIG) || !Array.isArray(YEARS) ||
      !Array.isArray(SUBJECTS) || !Array.isArray(SHEETS)
    ) {
      return null;
    }

    const config = {
      siteName: safeString(SITE_CONFIG.siteName, "คลังสรุปรายวิชา"),
      siteTagline: safeString(SITE_CONFIG.siteTagline, ""),
      facultyBadge: safeString(SITE_CONFIG.facultyBadge, ""),
      showDraftNotice: SITE_CONFIG.showDraftNotice === true,
      draftBannerText: safeString(SITE_CONFIG.draftBannerText, ""),
      logoImageUrl: safeImageUrl(SITE_CONFIG.logoImageUrl),
      heroImageUrl: safeImageUrl(SITE_CONFIG.heroImageUrl),
      heroImageAlt: safeString(SITE_CONFIG.heroImageAlt, "ภาพช่อดอกไม้"),
      appsScriptUrl: safeAppsScriptUrl(SITE_CONFIG.appsScriptUrl),
      maxUploadSizeMB: safeMaxUploadSizeMB(SITE_CONFIG.maxUploadSizeMB),
      uploadModeNote: safeString(SITE_CONFIG.uploadModeNote, ""),
      submitFormUrl: safeExternalUrl(SITE_CONFIG.submitFormUrl),
      reportFormUrl: safeExternalUrl(SITE_CONFIG.reportFormUrl),
      submitFormNote: safeString(SITE_CONFIG.submitFormNote, ""),
      maintainerName: safeString(SITE_CONFIG.maintainerName, "-"),
      maintainerNote: safeString(SITE_CONFIG.maintainerNote, "-"),
      extraContact: safeString(SITE_CONFIG.extraContact, "-"),
      footerDisclaimer: safeString(SITE_CONFIG.footerDisclaimer, "")
    };

    const validYears = [];
    const seenYears = new Set();
    YEARS.forEach((raw) => {
      if (!isPlainObject(raw) || !Number.isInteger(raw.year) || raw.year < 1 || raw.year > 99 || seenYears.has(raw.year)) return;
      const label = safeString(raw.label, "");
      if (!label) return;
      seenYears.add(raw.year);
      validYears.push({
        year: raw.year,
        label: label,
        shortLabel: safeString(raw.shortLabel, label),
        color: safeHexColor(raw.color, DEFAULT_ACCENT),
        description: safeString(raw.description, "")
      });
    });

    const baseSubjects = [];
    const baseSubjectMap = new Map();
    SUBJECTS.forEach((raw) => {
      if (!isPlainObject(raw)) return;
      const id = safeId(raw.id, 64);
      const name = safeString(raw.name, "");
      if (!id || baseSubjectMap.has(id) || !name || !Number.isInteger(raw.year) || !seenYears.has(raw.year)) return;
      const subject = { id: id, name: name, year: raw.year, isSample: raw.isSample === true };
      baseSubjectMap.set(id, subject);
      baseSubjects.push(subject);
    });

    const baseSheets = [];
    const baseSheetIds = new Set();
    SHEETS.forEach((raw) => {
      const sheet = validateSheetRecord(raw, baseSubjectMap, baseSheetIds, false, null);
      if (sheet) {
        baseSheetIds.add(sheet.id);
        baseSheets.push(sheet);
      }
    });

    return {
      config: config,
      years: validYears,
      seenYears: seenYears,
      baseSubjects: baseSubjects,
      baseSubjectMap: baseSubjectMap,
      baseSheets: baseSheets,
      baseSheetIds: baseSheetIds,
      subjects: baseSubjects.slice(),
      subjectMap: new Map(baseSubjectMap),
      sheets: baseSheets.slice(),
      seenSheetIds: new Set(baseSheetIds),
      subjectsByYear: new Map(),
      sheetsBySubject: new Map(),
      sheetCountByYear: new Map()
    };
  }

  /* ---------------- ซิงก์รายการชีทออนไลน์ (Apps Script) ---------------- */
  function createRemoteSyncNoteElement() {
    if (!SITE_DATA || !SITE_DATA.config.appsScriptUrl) return null;
    if (remoteSyncState.status === "loading") {
      return el("div", { className: "remote-sync-note", attrs: { role: "status", "aria-live": "polite" } }, [
        el("span", { text: "กำลังตรวจสอบชีทและรายวิชาล่าสุด..." })
      ]);
    }
    if (remoteSyncState.status === "ok" && (remoteSyncState.addedCount > 0 || remoteSyncState.addedSubjects > 0)) {
      const parts = [`+${remoteSyncState.addedCount} ชีท`];
      if (remoteSyncState.addedSubjects > 0) parts.push(`+${remoteSyncState.addedSubjects} รายวิชาใหม่`);
      return el("div", { className: "remote-sync-note", attrs: { role: "status", "aria-live": "polite" } }, [
        el("span", { text: `อัปเดตรายการออนไลน์แล้ว (${parts.join(", ")})` })
      ]);
    }
    if (remoteSyncState.status === "error") {
      return el("div", { className: "remote-sync-note remote-sync-note--error", attrs: { role: "status", "aria-live": "polite" } }, [
        el("span", { text: remoteSyncState.message || "เชื่อมต่อรายการออนไลน์ไม่สำเร็จ แสดงข้อมูลแคชชั่วคราว" })
      ]);
    }
    return null;
  }

  function mountRemoteSyncNote(slotId) {
    const slot = document.getElementById(slotId || "remote-sync-slot");
    if (!slot) return;
    clearNode(slot);
    const note = createRemoteSyncNoteElement();
    if (note) slot.appendChild(note);
  }

  function rerenderPagePreservingSearch(page) {
    const activeEl = document.activeElement;
    const searchId = page === "home" ? "home-search-input" : (page === "archive" ? "archive-search-input" : "");
    let savedQuery = "";
    let hadFocus = false;
    let selStart = null;
    let selEnd = null;
    if (searchId) {
      const prevInput = document.getElementById(searchId);
      if (prevInput) {
        savedQuery = prevInput.value;
        hadFocus = activeEl === prevInput;
        selStart = prevInput.selectionStart;
        selEnd = prevInput.selectionEnd;
      }
    }

    if (page === "home") renderHomePage();
    else if (page === "archive") renderArchivePage();
    else if (page === "year") renderYearPage();
    else if (page === "subject") renderSubjectPage();

    if (searchId && savedQuery) {
      const nextInput = document.getElementById(searchId);
      if (nextInput) {
        nextInput.value = savedQuery;
        nextInput.dispatchEvent(new Event("foacc:refresh", { bubbles: false }));
        if (hadFocus) {
          nextInput.focus();
          if (selStart !== null && selEnd !== null && typeof nextInput.setSelectionRange === "function") {
            try { nextInput.setSelectionRange(selStart, selEnd); } catch (_err) { /* ignore */ }
          }
        }
      }
    }
  }

  async function syncApprovedSheetsFromAppsScript(page, forceRefresh) {
    const baseUrl = SITE_DATA && SITE_DATA.config.appsScriptUrl;
    if (!baseUrl) return;

    const cached = readRemoteCache(baseUrl);
    if (!forceRefresh && cached && (Date.now() - cached.fetchedAt) < REMOTE_CACHE_TTL_MS) {
      return;
    }

    if (!currentRemoteSignature || forceRefresh) {
      remoteSyncState = { status: "loading", addedCount: 0, addedSubjects: 0, message: "" };
      mountRemoteSyncNote("remote-sync-slot");
    }

    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 15000) : null;

    try {
      const response = await fetch(`${baseUrl}?action=list`, {
        method: "GET",
        cache: "no-store",
        signal: controller ? controller.signal : undefined
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!data || data.ok !== true || !Array.isArray(data.sheets)) {
        throw new Error("รูปแบบข้อมูลจากระบบไม่ถูกต้อง");
      }

      writeRemoteCache(baseUrl, data.sheets);
      const prevSig = currentRemoteSignature;
      const prevSubjCount = SITE_DATA.subjects.length;
      const applied = applyRemoteSheets(data.sheets);
      currentRemoteSignature = applied.signature;

      remoteSyncState = { status: "ok", addedCount: applied.addedCount, addedSubjects: applied.addedSubjects, message: "" };

      const changed = applied.signature !== prevSig || SITE_DATA.subjects.length !== prevSubjCount;
      if (page === "submit") {
        if (changed && typeof refreshSubmitSubjectsFn === "function") refreshSubmitSubjectsFn();
        mountRemoteSyncNote("remote-sync-slot");
      } else if (changed || (page === "subject" && document.getElementById("subject-loading-state"))) {
        rerenderPagePreservingSearch(page);
      } else {
        mountRemoteSyncNote("remote-sync-slot");
      }
    } catch (err) {
      console.warn("ซิงก์ชีทออนไลน์จาก Apps Script ไม่สำเร็จ:", err);
      remoteSyncState = {
        status: "error",
        addedCount: 0,
        addedSubjects: 0,
        message: cached ? "เชื่อมต่อรายการออนไลน์ล่าสุดไม่ได้ แสดงข้อมูลล่าสุดที่แคชไว้ชั่วคราว" : "โหลดชีทออนไลน์ล่าสุดไม่สำเร็จ แสดงรายการจาก data.js ชั่วคราว"
      };
      if (page === "subject" && document.getElementById("subject-loading-state")) {
        rerenderPagePreservingSearch(page);
      } else {
        mountRemoteSyncNote("remote-sync-slot");
      }
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }
  }

  /* ---------------- ตัวช่วยอ่านไฟล์และอัปโหลดทีละก้อน (50 MB) ---------------- */
  function formatBytesMB(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return "0 MB";
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function verifyPdfHeader(file) {
    return new Promise((resolve) => {
      if (!file || typeof file.slice !== "function") return resolve(false);
      const reader = new FileReader();
      reader.onload = function () {
        const buf = reader.result;
        if (!(buf instanceof ArrayBuffer) || buf.byteLength < 5) return resolve(false);
        const b = new Uint8Array(buf);
        resolve(b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d);
      };
      reader.onerror = function () { resolve(false); };
      reader.readAsArrayBuffer(file.slice(0, 5));
    });
  }

  function readFileAsBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = function () {
        const res = typeof reader.result === "string" ? reader.result : "";
        const idx = res.indexOf(",");
        if (idx === -1) return reject(new Error("ไม่สามารถอ่านข้อมูลไฟล์ PDF ได้"));
        resolve(res.slice(idx + 1));
      };
      reader.onerror = function () { reject(new Error("เกิดข้อผิดพลาดระหว่างอ่านช่วงไฟล์ PDF")); };
      reader.readAsDataURL(blob);
    });
  }

  async function computeFileSha256(file) {
    if (!window.crypto || !window.crypto.subtle || typeof file.arrayBuffer !== "function") return "";
    try {
      const buf = await file.arrayBuffer();
      const digest = await window.crypto.subtle.digest("SHA-256", buf);
      const bytes = new Uint8Array(digest);
      let hex = "";
      for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, "0");
      return hex;
    } catch (_err) {
      return "";
    }
  }

  function sleepMs(ms, abortSignal) {
    return new Promise((resolve, reject) => {
      if (abortSignal && abortSignal.aborted) return reject(new Error("UPLOAD_ABORTED"));
      const onAbort = function () {
        window.clearTimeout(id);
        reject(new Error("UPLOAD_ABORTED"));
      };
      const id = window.setTimeout(() => {
        if (abortSignal) abortSignal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      if (abortSignal) abortSignal.addEventListener("abort", onAbort, { once: true });
    });
  }

  async function postJsonWithTimeout(url, bodyObj, timeoutMs, outerSignal) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let timedOut = false;
    let timer = null;
    const onOuterAbort = function () { if (controller) controller.abort(); };

    if (controller) {
      if (outerSignal) {
        if (outerSignal.aborted) throw new Error("UPLOAD_ABORTED");
        outerSignal.addEventListener("abort", onOuterAbort, { once: true });
      }
      timer = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
    }

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(bodyObj),
        signal: controller ? controller.signal : undefined
      });
      let json = null;
      try {
        json = await response.json();
      } catch (_err) {
        const parseErr = new Error("ไม่สามารถอ่านผลตอบกลับจากระบบได้");
        parseErr.retryable = true;
        throw parseErr;
      }
      return { ok: response.ok, json: json };
    } catch (err) {
      if (outerSignal && outerSignal.aborted) throw new Error("UPLOAD_ABORTED");
      if (timedOut) {
        const tErr = new Error("การเชื่อมต่อหมดเวลา");
        tErr.retryable = true;
        throw tErr;
      }
      throw err;
    } finally {
      if (timer !== null) window.clearTimeout(timer);
      if (outerSignal) outerSignal.removeEventListener("abort", onOuterAbort);
    }
  }

  function sendAbortBestEffort(appsScriptUrl, uploadToken) {
    if (!appsScriptUrl || !uploadToken) return;
    try {
      fetch(appsScriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "abortUpload", uploadToken: uploadToken }),
        keepalive: true
      }).catch(() => {});
    } catch (_err) {
      // ignore cleanup error
    }
  }

  /* ---------------- ตัวช่วยค้นหา O(1) และสร้างลิงก์ ---------------- */
  function getYearObj(yearNum) {
    return Number.isInteger(yearNum) ? (SITE_DATA.years.find((y) => y.year === yearNum) || null) : null;
  }

  function getYearObjFromParam(rawParam) {
    if (typeof rawParam !== "string" || !YEAR_PARAM_REGEX.test(rawParam)) return null;
    return SITE_DATA.years.find((y) => String(y.year) === rawParam) || null;
  }

  function getSubjectObj(subjectId) {
    return typeof subjectId === "string" ? (SITE_DATA.subjectMap.get(subjectId) || null) : null;
  }

  function getSubjectObjFromParam(rawParam) {
    if (typeof rawParam !== "string" || !rawParam || rawParam.length > 64 || !SAFE_ID_REGEX.test(rawParam)) return null;
    return SITE_DATA.subjectMap.get(rawParam) || null;
  }

  function findSubjectByYearAndName(yearNum, rawName) {
    const norm = normalizeSubjectName(rawName);
    if (!norm || !Number.isInteger(yearNum)) return null;
    return (SITE_DATA.subjectsByYear.get(yearNum) || []).find((s) => normalizeSubjectName(s.name) === norm) || null;
  }

  function getSubjectsByYear(yearNum) {
    return SITE_DATA.subjectsByYear.get(yearNum) || [];
  }

  function getSheetsBySubject(subjectId) {
    return SITE_DATA.sheetsBySubject.get(subjectId) || [];
  }

  function getSheetCountByYear(yearNum) {
    return SITE_DATA.sheetCountByYear.get(yearNum) || 0;
  }

  function buildSheetLinks(sheet) {
    if (sheet.driveFileId && isValidDriveFileId(sheet.driveFileId)) {
      const enc = encodeURIComponent(sheet.driveFileId);
      return {
        readUrl: `https://drive.google.com/file/d/${enc}/view?usp=sharing`,
        downloadUrl: `https://drive.google.com/uc?export=download&id=${enc}`,
        source: "drive"
      };
    }
    if (sheet.driveIdInvalid) return { readUrl: "", downloadUrl: "", source: "invalid" };
    const samplePath = safeSamplePath(sheet.sampleFile);
    if (samplePath) return { readUrl: samplePath, downloadUrl: samplePath, source: "sample" };
    return { readUrl: "", downloadUrl: "", source: "none" };
  }

  function formatSheetCountText(count) {
    return count <= 0 ? "ยังไม่มีชีท" : `${count} ชีท`;
  }

  function createDataErrorElement(titleText, bodyText) {
    return el("div", { className: "container main-content" }, [
      el("div", { className: "empty-state" }, [
        el("div", { className: "empty-state-title", text: titleText }),
        el("p", { className: "empty-state-text", text: bodyText })
      ])
    ]);
  }

  /* ---------------- Header / Footer ---------------- */
  function renderHeader(currentPage) {
    const mount = document.getElementById("site-header");
    if (!mount) return;
    clearNode(mount);

    const navItems = [
      { key: "home", href: "index.html", label: "หน้าแรก" },
      { key: "archive", href: "archive.html", label: "คลังสรุป" },
      { key: "submit", href: "submit.html", label: "ส่ง/ลบสรุป" },
      { key: "about", href: "about.html", label: "เกี่ยวกับ" }
    ];
    const activeKey = (currentPage === "year" || currentPage === "subject") ? "archive" : currentPage;
    const brandMark = el("span", { className: "brand-mark" });

    if (SITE_DATA.config.logoImageUrl) {
      const logoImg = el("img", { id: "brand-logo-img", attrs: { src: SITE_DATA.config.logoImageUrl, alt: "" } });
      logoImg.addEventListener("error", function () {
        clearNode(brandMark);
        brandMark.appendChild(createFlowerIcon(false));
      });
      brandMark.appendChild(logoImg);
    } else {
      brandMark.appendChild(createFlowerIcon(false));
    }

    const iconSpan = el("span", { id: "menu-toggle-icon" }, [createIcon("menu")]);
    const toggleBtn = el("button", {
      className: "menu-toggle",
      id: "menu-toggle",
      attrs: { type: "button", "aria-expanded": "false", "aria-controls": "site-nav", "aria-label": "เปิดหรือปิดเมนูนำทาง" }
    }, [iconSpan, el("span", { text: "เมนู" })]);

    const navEl = el("nav", { className: "site-nav", id: "site-nav", attrs: { "aria-label": "เมนูหลัก" } },
      navItems.map((item) => {
        const attrs = { href: item.href };
        if (item.key === activeKey) attrs["aria-current"] = "page";
        return el("a", { className: "nav-link", attrs: attrs, text: item.label });
      })
    );

    toggleBtn.addEventListener("click", function () {
      const willOpen = !navEl.classList.contains("is-open");
      navEl.classList.toggle("is-open", willOpen);
      toggleBtn.setAttribute("aria-expanded", String(willOpen));
      clearNode(iconSpan);
      iconSpan.appendChild(createIcon(willOpen ? "close" : "menu"));
    });

    mount.appendChild(el("div", { className: "container header-row-desktop" }, [
      el("div", { className: "header-inner" }, [
        el("a", { className: "brand-link", attrs: { href: "index.html" } }, [
          brandMark,
          el("span", { className: "brand-name", text: SITE_DATA.config.siteName })
        ]),
        toggleBtn
      ]),
      navEl
    ]));

    const draftMount = document.getElementById("draft-strip");
    if (draftMount) {
      clearNode(draftMount);
      if (SITE_DATA.config.showDraftNotice) {
        draftMount.appendChild(el("div", { className: "draft-strip", attrs: { role: "note" } }, [
          el("div", { className: "draft-strip-inner" }, [
            el("span", { className: "draft-pill", text: "ร่างแรก" }),
            el("span", { text: SITE_DATA.config.draftBannerText })
          ])
        ]));
      }
    }
  }

  function renderFooter() {
    const mount = document.getElementById("site-footer");
    if (!mount) return;
    clearNode(mount);
    const children = [
      el("div", { className: "floral-divider" }, [createFloralDividerSvg()]),
      el("p", { className: "footer-disclaimer", text: SITE_DATA.config.footerDisclaimer })
    ];
    if (SITE_DATA.config.showDraftNotice) {
      children.push(el("p", {
        className: "footer-note",
        text: "โหมดร่างแรก: ใช้ข้อมูลตัวอย่าง • ลบโฟลเดอร์ samples/ และเปลี่ยน showDraftNotice เป็น false ใน data.js ก่อนเปิดใช้จริง"
      }));
    }
    mount.appendChild(el("div", { className: "container" }, children));
  }

  /* ---------------- การ์ดชีท + Pagination ---------------- */
  function createMobileTipElement() {
    return el("div", { className: "mobile-tip", attrs: { role: "note" } }, [
      createIcon("info"),
      el("span", {}, [
        "หากกดปุ่ม ",
        el("strong", { text: "\"ดาวน์โหลด\"" }),
        " บนมือถือไม่ติด ให้กด ",
        el("strong", { text: "\"อ่าน\"" }),
        " แล้วบันทึกไฟล์จากเมนูแชร์หรือบันทึกของเบราว์เซอร์แทน"
      ])
    ]);
  }

  function createSheetCardElement(sheet, subject, options) {
    const showSubject = Boolean(options && options.showSubject);
    const yearObj = subject ? getYearObj(subject.year) : null;
    const accentColor = yearObj ? yearObj.color : DEFAULT_ACCENT;

    const badges = [];
    if (sheet.isSample) badges.push(el("span", { className: "badge badge--sample", text: "ตัวอย่าง" }));
    if (showSubject && subject) badges.push(el("span", { className: "badge badge--subject", text: subject.name }));
    badges.push(el("span", { className: "badge badge--muted", text: (sheet.fileType || "pdf").toUpperCase() }));

    const links = buildSheetLinks(sheet);
    const actions = [];
    if (links.readUrl) {
      actions.push(el("a", {
        className: "btn btn--primary",
        attrs: { href: links.readUrl, target: "_blank", rel: "noopener noreferrer", "aria-label": `อ่าน ${sheet.title}` }
      }, [createIcon("read"), el("span", { text: "อ่าน" })]));

      const dlAttrs = { href: links.downloadUrl, "aria-label": `ดาวน์โหลด ${sheet.title}` };
      if (links.source === "sample") {
        dlAttrs.download = true;
      } else {
        dlAttrs.target = "_blank";
        dlAttrs.rel = "noopener noreferrer";
      }
      actions.push(el("a", { className: "btn btn--secondary", attrs: dlAttrs }, [
        createIcon("download"),
        el("span", { text: "ดาวน์โหลด" })
      ]));
    } else if (links.source === "invalid") {
      actions.push(
        el("span", { className: "btn btn--disabled", attrs: { "aria-disabled": "true" }, text: "ลิงก์ไฟล์ไม่ถูกต้อง" }),
        el("span", { className: "btn btn--disabled", attrs: { "aria-disabled": "true" }, text: "ดาวน์โหลดไม่ได้" })
      );
    } else {
      actions.push(
        el("span", { className: "btn btn--disabled", attrs: { "aria-disabled": "true" }, text: "ยังไม่มีไฟล์" }),
        el("span", { className: "btn btn--disabled", attrs: { "aria-disabled": "true" }, text: "ดาวน์โหลดไม่ได้" })
      );
    }

    const meta = [];
    const levelText = sheet.level || (yearObj ? yearObj.label : "");
    if (levelText) meta.push(el("span", { text: levelText }));
    if (sheet.semester) meta.push(el("span", { text: `ภาคเรียน: ${sheet.semester}` }));

    const credit = [el("span", { text: sheet.contributor ? `สรุปโดย: ${sheet.contributor}` : "สรุปโดย: นามแฝง" })];
    if (sheet.dateAdded) credit.push(el("span", { text: `เพิ่ม ${sheet.dateAdded}` }));

    return el("article", { className: "sheet-card", style: { "--accent-color": accentColor } }, [
      el("div", { className: "sheet-badges" }, badges),
      el("h3", { className: "sheet-title", text: sheet.title }),
      el("div", { className: "sheet-meta" }, meta),
      sheet.description ? el("p", { className: "sheet-desc", text: sheet.description }) : null,
      el("div", { className: "sheet-credit" }, credit),
      el("div", { className: "sheet-actions" }, actions)
    ]);
  }

  function createPaginatedSheetList(items, options) {
    const showSubject = Boolean(options && options.showSubject);
    const listEl = el("div", { className: "sheet-list" });
    const wrap = el("div", {}, [listEl]);
    let shown = 0;

    const moreBtn = el("button", {
      className: "btn btn--secondary btn--full",
      attrs: { type: "button" }
    });
    const moreWrap = el("div", { style: { marginTop: "14px" } }, [moreBtn]);

    function appendBatch() {
      const nextEnd = Math.min(items.length, shown + SHEETS_PER_PAGE);
      const nodes = [];
      for (let i = shown; i < nextEnd; i++) {
        const sheet = items[i];
        nodes.push(createSheetCardElement(sheet, getSubjectObj(sheet.subjectId), { showSubject: showSubject }));
      }
      listEl.appendChild(toFragment(nodes));
      shown = nextEnd;

      const remaining = items.length - shown;
      if (remaining > 0) {
        const step = Math.min(remaining, SHEETS_PER_PAGE);
        moreBtn.textContent = `แสดงเพิ่มอีก ${step} ชีท (แสดงแล้ว ${shown}/${items.length})`;
        if (!moreWrap.parentNode) wrap.appendChild(moreWrap);
      } else if (moreWrap.parentNode) {
        wrap.removeChild(moreWrap);
      }
    }

    moreBtn.addEventListener("click", appendBatch);
    appendBatch();
    return wrap;
  }

  /* ---------------- ช่องค้นหา (Debounce 150ms + Pagination) ---------------- */
  function createSearchSectionElement(idPrefix) {
    return el("section", { className: "search-box", attrs: { "aria-label": "ค้นหาชีทสรุป" } }, [
      el("label", { className: "search-label", attrs: { for: `${idPrefix}-input` } }, [
        createFlowerIcon(true),
        el("span", { text: "ค้นหาชีทสรุป" })
      ]),
      el("div", { className: "search-row" }, [
        el("div", { className: "search-input-wrap" }, [
          el("span", { className: "search-icon" }, [createIcon("search")]),
          el("input", {
            id: `${idPrefix}-input`,
            className: "search-input",
            attrs: { type: "search", placeholder: "พิมพ์ชื่อชีท วิชา คำอธิบาย หรือนามแฝง", autocomplete: "off", enterkeyhint: "search" }
          })
        ]),
        el("button", { id: `${idPrefix}-clear`, className: "search-clear", attrs: { type: "button" }, props: { hidden: true }, text: "ล้าง" })
      ]),
      el("p", { className: "search-hint", text: "ค้นหาจากข้อมูลในเว็บโดยตรง ไม่บันทึกประวัติการค้นหา" }),
      el("div", { id: `${idPrefix}-results`, className: "search-results", attrs: { "aria-live": "polite" }, props: { hidden: true } })
    ]);
  }

  function bindSearchLogic(idPrefix) {
    const input = document.getElementById(`${idPrefix}-input`);
    const clearBtn = document.getElementById(`${idPrefix}-clear`);
    const results = document.getElementById(`${idPrefix}-results`);
    if (!input || !clearBtn || !results) return;

    let debounceTimer = null;

    function runSearchNow() {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      const rawQuery = input.value.trim();
      const query = rawQuery.toLowerCase();
      clearBtn.hidden = query.length === 0;
      clearNode(results);

      if (!query) {
        results.hidden = true;
        return;
      }

      const terms = query.split(/\s+/).filter(Boolean);
      const matched = SITE_DATA.sheets.filter((sheet) => terms.every((t) => sheet._searchText.includes(t)));

      results.hidden = false;
      if (matched.length === 0) {
        results.appendChild(el("div", { className: "empty-state" }, [
          el("div", { className: "empty-state-title", text: "ไม่พบชีทที่ตรงกับคำค้น" }),
          el("p", { className: "empty-state-text", text: "ลองใช้คำที่สั้นลง หรือลองค้นจากชื่อวิชา นามแฝง หรือเลือกดูตามชั้นปีแทน" })
        ]));
        return;
      }

      results.appendChild(el("p", { className: "search-results-count", text: `พบ ${matched.length} ชีทที่ตรงกับ "${rawQuery}"` }));
      results.appendChild(createMobileTipElement());
      results.appendChild(createPaginatedSheetList(matched, { showSubject: true }));
    }

    input.addEventListener("input", function () {
      clearBtn.hidden = input.value.trim().length === 0;
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(runSearchNow, SEARCH_DEBOUNCE_MS);
    });
    input.addEventListener("foacc:refresh", runSearchNow);
    input.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        input.value = "";
        runSearchNow();
      }
    });
    clearBtn.addEventListener("click", function () {
      input.value = "";
      runSearchNow();
      input.focus();
    });
  }

  /* ---------------- กรอบรูปช่อดอกไม้ ---------------- */
  function renderBouquetFrame(container) {
    if (!container) return;
    clearNode(container);
    const photoUrl = SITE_DATA.config.heroImageUrl;
    if (photoUrl) {
      container.classList.add("has-photo");
      const img = el("img", { className: "hero-bouquet-img", attrs: { src: photoUrl, alt: SITE_DATA.config.heroImageAlt } });
      img.addEventListener("error", function () {
        container.classList.remove("has-photo");
        clearNode(container);
        container.appendChild(createBouquetSvg());
      });
      container.appendChild(img);
    } else {
      container.classList.remove("has-photo");
      container.appendChild(createBouquetSvg());
    }
  }

  /* ---------------- หน้าแรก / คลังสรุป / ชั้นปี / รายวิชา ---------------- */
  function renderHomePage() {
    document.title = `${SITE_DATA.config.siteName} — หน้าแรก`;
    const app = document.getElementById("app");
    if (!app) return;
    clearNode(app);

    const bouquetFrame = el("div", { className: "bouquet-frame", id: "hero-bouquet-frame" });
    const heroCopy = [
      el("span", { className: "faculty-chip" }, [createFlowerIcon(true), el("span", { text: SITE_DATA.config.facultyBadge })]),
      el("h1", { className: "hero-title", text: SITE_DATA.config.siteName }),
      el("p", { className: "hero-tagline", text: SITE_DATA.config.siteTagline })
    ];
    if (SITE_DATA.config.showDraftNotice) {
      heroCopy.push(el("span", { className: "draft-pill", text: "โหมดร่างแรก: ข้อมูลตัวอย่าง" }));
    }

    const yearButtons = SITE_DATA.years.map((y) => {
      const sheetCount = getSheetCountByYear(y.year);
      return el("a", {
        className: "year-btn",
        attrs: { href: `year.html?year=${encodeURIComponent(String(y.year))}` },
        style: { "--accent-color": y.color }
      }, [
        el("span", { className: "year-btn-title", text: y.shortLabel }),
        el("span", { className: "year-btn-count", text: sheetCount > 0 ? `${sheetCount} ชีทรวม` : "ยังไม่มีชีท" })
      ]);
    });

    app.appendChild(el("section", { className: "hero-banner" }, [
      el("div", { className: "container hero-inner" }, [bouquetFrame, el("div", { className: "hero-copy" }, heroCopy)])
    ]));

    app.appendChild(el("div", { className: "container main-content" }, [
      el("div", { id: "remote-sync-slot" }, [createRemoteSyncNoteElement()]),
      el("div", { className: "section", style: { marginTop: "4px" } }, [createSearchSectionElement("home-search")]),
      el("section", { className: "section", attrs: { "aria-labelledby": "pick-year-heading" } }, [
        el("h2", { className: "section-heading", id: "pick-year-heading" }, [
          createFlowerIcon(true),
          el("span", { text: "เลือกชั้นปีเพื่อดูสรุปวิชา" })
        ]),
        el("div", { className: "year-btn-grid" }, yearButtons),
        el("div", { className: "home-archive-cta" }, [
          el("a", { className: "btn btn--primary btn--full", attrs: { href: "archive.html" } }, [
            el("span", { text: "ดูคลังสรุปทั้งหมด" }),
            createIcon("arrowRight")
          ])
        ])
      ])
    ]));

    renderBouquetFrame(bouquetFrame);
    bindSearchLogic("home-search");
  }

  function renderArchivePage() {
    document.title = `คลังสรุป — ${SITE_DATA.config.siteName}`;
    const app = document.getElementById("app");
    if (!app) return;
    clearNode(app);

    const yearCards = SITE_DATA.years.map((y) => {
      const body = [el("h2", { className: "nav-card-title", text: y.label })];
      if (y.description) body.push(el("p", { className: "nav-card-desc", text: y.description }));
      body.push(el("div", { className: "nav-card-stats" }, [
        el("span", { text: `${getSubjectsByYear(y.year).length} วิชา` }),
        el("span", { text: "•" }),
        el("span", { text: formatSheetCountText(getSheetCountByYear(y.year)) })
      ]));
      return el("a", {
        className: "nav-card",
        attrs: { href: `year.html?year=${encodeURIComponent(String(y.year))}` },
        style: { "--accent-color": y.color }
      }, [el("div", { className: "nav-card-body" }, body), el("span", { className: "nav-card-arrow" }, [createIcon("arrowRight")])]);
    });

    app.appendChild(el("div", { className: "container main-content" }, [
      el("div", { className: "page-header" }, [
        el("h1", { className: "page-header-title" }, [createFlowerIcon(true), el("span", { text: "คลังสรุปรายวิชา" })]),
        el("div", { className: "page-header-meta" }, [el("span", { text: "เลือกชั้นปีที่ต้องการอ่าน หรือพิมพ์ค้นหาชีทด้านล่าง" })])
      ]),
      el("div", { id: "remote-sync-slot" }, [createRemoteSyncNoteElement()]),
      createSearchSectionElement("archive-search"),
      el("section", { className: "section", attrs: { "aria-labelledby": "archive-years-heading" } }, [
        el("h2", { className: "section-heading", id: "archive-years-heading" }, [
          createFlowerIcon(true),
          el("span", { text: "เลือกตามชั้นปี (ปี 1–4)" })
        ]),
        el("div", { className: "card-grid" }, yearCards)
      ])
    ]));

    bindSearchLogic("archive-search");
  }

  function renderNotFound(titleText, messageText) {
    const app = document.getElementById("app");
    if (!app) return;
    clearNode(app);
    app.appendChild(el("div", { className: "container main-content container--narrow" }, [
      el("div", { id: "remote-sync-slot" }, [createRemoteSyncNoteElement()]),
      el("div", { className: "empty-state" }, [
        createFlowerIcon(true),
        el("div", { className: "empty-state-title", text: titleText }),
        el("p", { className: "empty-state-text", text: messageText }),
        el("a", { className: "btn btn--primary", attrs: { href: "archive.html" }, text: "ไปหน้าคลังสรุป" })
      ])
    ]));
  }

  function renderYearPage() {
    const app = document.getElementById("app");
    if (!app) return;
    const yearObj = getYearObjFromParam(new URLSearchParams(window.location.search).get("year"));
    if (!yearObj) {
      document.title = `ไม่พบชั้นปี — ${SITE_DATA.config.siteName}`;
      renderNotFound("ไม่พบข้อมูลชั้นปีที่เลือก", "กรุณาเลือกชั้นปีจากหน้าคลังสรุปหรือหน้าแรกใหม่อีกครั้ง");
      return;
    }

    document.title = `รายวิชา${yearObj.label} — ${SITE_DATA.config.siteName}`;
    const subjects = getSubjectsByYear(yearObj.year);
    const totalSheets = getSheetCountByYear(yearObj.year);
    clearNode(app);

    let listNode;
    if (subjects.length === 0) {
      listNode = el("div", { className: "empty-state" }, [
        createFlowerIcon(true),
        el("div", { className: "empty-state-title", text: `ยังไม่มีรายวิชาใน${yearObj.label}` }),
        el("p", { className: "empty-state-text", text: "สามารถส่งชีทพร้อมเพิ่มรายวิชาใหม่ได้ในหน้าส่ง/ลบสรุป" }),
        el("a", { className: "btn btn--secondary", attrs: { href: "archive.html" }, text: "กลับหน้าคลังสรุป" })
      ]);
    } else {
      const grid = el("div", { className: "card-grid" });
      grid.appendChild(toFragment(subjects.map((subj) => {
        const body = [];
        if (subj.isSample) {
          body.push(el("div", { className: "sheet-badges", style: { marginBottom: "6px" } }, [
            el("span", { className: "badge badge--sample", text: "ตัวอย่าง" })
          ]));
        }
        body.push(
          el("h2", { className: "nav-card-title", text: subj.name }),
          el("div", { className: "nav-card-stats" }, [el("span", { text: formatSheetCountText(getSheetsBySubject(subj.id).length) })])
        );
        return el("a", {
          className: "nav-card",
          attrs: { href: `subject.html?id=${encodeURIComponent(subj.id)}` },
          style: { "--accent-color": yearObj.color }
        }, [el("div", { className: "nav-card-body" }, body), el("span", { className: "nav-card-arrow" }, [createIcon("arrowRight")])]);
      })));
      listNode = grid;
    }

    app.appendChild(el("div", { className: "container main-content", style: { "--accent-color": yearObj.color } }, [
      el("div", { className: "breadcrumb" }, [
        el("a", { className: "back-link", attrs: { href: "archive.html" } }, [createIcon("arrowLeft"), el("span", { text: "คลังสรุป" })]),
        el("a", { className: "back-link", attrs: { href: "index.html" }, text: "หน้าแรก" })
      ]),
      el("div", { className: "page-header" }, [
        el("h1", { className: "page-header-title" }, [createFlowerIcon(true), el("span", { text: `รายวิชา${yearObj.label}` })]),
        el("div", { className: "page-header-meta" }, [
          el("span", { className: "year-dot" }),
          el("span", { text: `${subjects.length} วิชา` }),
          el("span", { text: "•" }),
          el("span", { text: `ทั้งหมด ${formatSheetCountText(totalSheets)}` })
        ])
      ]),
      el("div", { id: "remote-sync-slot" }, [createRemoteSyncNoteElement()]),
      listNode
    ]));
  }

  function renderSubjectPage() {
    const app = document.getElementById("app");
    if (!app) return;
    const subject = getSubjectObjFromParam(new URLSearchParams(window.location.search).get("id"));

    if (!subject) {
      if (SITE_DATA.config.appsScriptUrl && (remoteSyncState.status === "idle" || remoteSyncState.status === "loading")) {
        document.title = `กำลังโหลดรายวิชา — ${SITE_DATA.config.siteName}`;
        clearNode(app);
        app.appendChild(el("div", { className: "container main-content container--narrow", id: "subject-loading-state" }, [
          el("div", { id: "remote-sync-slot" }, [createRemoteSyncNoteElement()]),
          el("div", { className: "empty-state" }, [
            createFlowerIcon(true),
            el("div", { className: "empty-state-title", text: "กำลังตรวจสอบรายวิชาล่าสุด..." }),
            el("p", { className: "empty-state-text", text: "กรุณารอสักครู่ ระบบกำลังซิงก์รายวิชาที่อนุมัติแล้ว" })
          ])
        ]));
        return;
      }
      document.title = `ไม่พบรายวิชา — ${SITE_DATA.config.siteName}`;
      renderNotFound("ไม่พบรายวิชาที่เลือก", "ลิงก์อาจเก่าหรือวิชานี้ถูกย้ายแล้ว กรุณาเลือกวิชาจากหน้าคลังสรุป");
      return;
    }

    const yearObj = getYearObj(subject.year);
    const accentColor = yearObj ? yearObj.color : DEFAULT_ACCENT;
    const sheets = getSheetsBySubject(subject.id);
    document.title = `${subject.name} — ${SITE_DATA.config.siteName}`;
    clearNode(app);

    const backYearHref = yearObj ? `year.html?year=${encodeURIComponent(String(yearObj.year))}` : "archive.html";
    const backYearText = yearObj ? `รายวิชา${yearObj.shortLabel}` : "คลังสรุป";
    const bodyChildren = [];

    if (sheets.length === 0) {
      bodyChildren.push(el("div", { className: "empty-state" }, [
        createFlowerIcon(true),
        el("div", { className: "empty-state-title", text: "ยังไม่มีชีทในวิชานี้" }),
        el("p", { className: "empty-state-text", text: "เมื่อมีเพื่อนๆ บริจาคสรุปเข้ามา จะแสดงรายการให้อ่านและดาวน์โหลดที่นี่" }),
        el("a", { className: "btn btn--primary", attrs: { href: backYearHref }, text: yearObj ? `กลับรายวิชา${yearObj.label}` : "กลับหน้าคลังสรุป" })
      ]));
    } else {
      bodyChildren.push(createMobileTipElement());
      bodyChildren.push(el("section", { className: "exam-group", attrs: { "aria-label": "รายการชีทสรุป" } }, [
        createPaginatedSheetList(sheets, { showSubject: false })
      ]));
    }

    const headerChildren = [];
    if (subject.isSample) {
      headerChildren.push(el("div", { className: "sheet-badges", style: { marginBottom: "8px" } }, [
        el("span", { className: "badge badge--sample", text: "รายวิชาตัวอย่าง" })
      ]));
    }
    const meta = [el("span", { className: "year-dot" })];
    if (yearObj) meta.push(el("span", { text: yearObj.label }), el("span", { text: "•" }));
    meta.push(el("span", { text: `ทั้งหมด ${formatSheetCountText(sheets.length)}` }));

    headerChildren.push(
      el("h1", { className: "page-header-title" }, [createFlowerIcon(true), el("span", { text: subject.name })]),
      el("div", { className: "page-header-meta" }, meta)
    );

    app.appendChild(el("div", { className: "container container--narrow main-content", style: { "--accent-color": accentColor } }, [
      el("div", { className: "breadcrumb" }, [
        el("a", { className: "back-link", attrs: { href: backYearHref } }, [createIcon("arrowLeft"), el("span", { text: backYearText })]),
        el("a", { className: "back-link", attrs: { href: "index.html" }, text: "หน้าแรก" })
      ]),
      el("div", { className: "page-header" }, headerChildren),
      el("div", { id: "remote-sync-slot" }, [createRemoteSyncNoteElement()])
    ].concat(bodyChildren)));
  }

  /* ---------------- หน้าส่ง/ลบสรุป (Resumable Upload 50 MB) ---------------- */
  function renderSubmitPage() {
    document.title = `ส่ง/ลบสรุป — ${SITE_DATA.config.siteName}`;
    const app = document.getElementById("app");
    if (!app) return;
    clearNode(app);

    const appsScriptUrl = SITE_DATA.config.appsScriptUrl;
    const maxMB = SITE_DATA.config.maxUploadSizeMB;
    const maxBytes = maxMB * 1024 * 1024;
    const reportUrl = SITE_DATA.config.reportFormUrl;

    const subjectSelect = el("select", { className: "form-control", id: "up-subject", attrs: { name: "subjectId", required: true } });
    const newSubjectYearSelect = el("select", { className: "form-control", id: "up-new-subject-year", attrs: { name: "subjectYear" } }, [
      el("option", { attrs: { value: "" }, text: "— เลือกชั้นปี —" })
    ]);
    SITE_DATA.years.forEach((y) => newSubjectYearSelect.appendChild(el("option", { attrs: { value: String(y.year) }, text: y.label })));

    const newSubjectNameInput = el("input", {
      className: "form-control",
      id: "up-new-subject-name",
      attrs: { type: "text", name: "subjectName", maxlength: String(MAX_SUBJECT_NAME_LEN), placeholder: "เช่น การบัญชีต้นทุน 1 หรือ ACCT 201 ..." }
    });

    const newSubjectDupHint = el("p", {
      className: "form-hint",
      id: "up-new-subject-dup",
      attrs: { hidden: true },
      style: {
        display: "none", margin: "8px 0 0", padding: "8px 12px", backgroundColor: "#FFFFFF",
        border: "1px solid #C8A5D8", borderRadius: "10px", color: "#6B427E", lineHeight: "1.5"
      }
    });

    const newSubjectWrap = el("div", {
      id: "up-new-subject-wrap",
      attrs: { hidden: true },
      style: {
        display: "none", margin: "4px 0 16px", padding: "14px 16px", backgroundColor: "#FAF5FC",
        border: "1px solid #DFCCE8", borderRadius: "16px", boxSizing: "border-box"
      }
    }, [
      el("div", { className: "form-row-2" }, [
        el("div", { className: "form-field" }, [
          el("label", { className: "form-label", attrs: { for: "up-new-subject-year" } }, [
            el("span", { text: "ชั้นปีของรายวิชาใหม่" }), el("span", { className: "form-required", text: "*" })
          ]),
          newSubjectYearSelect
        ]),
        el("div", { className: "form-field" }, [
          el("label", { className: "form-label", attrs: { for: "up-new-subject-name" } }, [
            el("span", { text: "ชื่อรายวิชาใหม่" }), el("span", { className: "form-required", text: "*" })
          ]),
          newSubjectNameInput
        ])
      ]),
      el("p", {
        className: "form-hint",
        style: { margin: "10px 0 0", paddingTop: "10px", borderTop: "1px dashed #DFCCE8", lineHeight: "1.6", overflowWrap: "break-word" },
        text: "รายวิชาใหม่จะเพิ่มเข้าหน้าคลังสรุปและในรายการเลือกให้อัตโนมัติหลังจากผู้ดูแลอนุมัติแล้ว"
      }),
      newSubjectDupHint
    ]);

    function updateNewSubjectDupHint() {
      if (subjectSelect.value !== NEW_SUBJECT_OPTION_VALUE) {
        newSubjectDupHint.hidden = true;
        newSubjectDupHint.style.display = "none";
        newSubjectDupHint.textContent = "";
        return;
      }
      const rawYear = newSubjectYearSelect.value.trim();
      const yNum = rawYear ? Number(rawYear) : NaN;
      const cleanName = newSubjectNameInput.value.trim().replace(/\s+/g, " ");
      const existing = (Number.isInteger(yNum) && SITE_DATA.seenYears.has(yNum) && cleanName)
        ? findSubjectByYearAndName(yNum, cleanName)
        : null;

      if (existing) {
        const yObj = getYearObj(yNum);
        newSubjectDupHint.textContent = `พบรายวิชา "${existing.name}" ใน${yObj ? yObj.label : `ชั้นปีที่ ${yNum}`}อยู่แล้ว เมื่อส่งระบบจะจัดเข้าวิชานี้ให้อัตโนมัติ`;
        newSubjectDupHint.hidden = false;
        newSubjectDupHint.style.display = "";
      } else {
        newSubjectDupHint.hidden = true;
        newSubjectDupHint.style.display = "none";
        newSubjectDupHint.textContent = "";
      }
    }

    function updateNewSubjectUI() {
      const isNew = subjectSelect.value === NEW_SUBJECT_OPTION_VALUE;
      newSubjectWrap.hidden = !isNew;
      newSubjectWrap.style.display = isNew ? "" : "none";
      newSubjectYearSelect.required = isNew;
      newSubjectNameInput.required = isNew;
      updateNewSubjectDupHint();
    }

    function populateSubjectSelect() {
      const prevValue = subjectSelect.value;
      clearNode(subjectSelect);
      subjectSelect.appendChild(el("option", { attrs: { value: "" }, text: "— เลือกรายวิชา —" }));

      SITE_DATA.years.forEach((y) => {
        const yearSubjects = getSubjectsByYear(y.year);
        if (yearSubjects.length === 0) return;
        const group = el("optgroup", { attrs: { label: y.label } });
        yearSubjects.forEach((s) => group.appendChild(el("option", { attrs: { value: s.id }, text: s.isSample ? `${s.name} [ตัวอย่าง]` : s.name })));
        subjectSelect.appendChild(group);
      });

      subjectSelect.appendChild(el("optgroup", { attrs: { label: "ไม่พบรายวิชาที่ต้องการ?" } }, [
        el("option", { attrs: { value: NEW_SUBJECT_OPTION_VALUE }, text: "+ เพิ่มรายวิชาใหม่ (ไม่มีในรายการ)" })
      ]));

      subjectSelect.value = (prevValue === NEW_SUBJECT_OPTION_VALUE || (prevValue && SITE_DATA.subjectMap.has(prevValue))) ? prevValue : "";
      updateNewSubjectUI();
    }

    populateSubjectSelect();
    refreshSubmitSubjectsFn = populateSubjectSelect;
    subjectSelect.addEventListener("change", updateNewSubjectUI);
    newSubjectYearSelect.addEventListener("change", updateNewSubjectDupHint);
    newSubjectNameInput.addEventListener("input", updateNewSubjectDupHint);

    const hpInput = el("input", { id: "up-website", attrs: { type: "text", name: "website", tabindex: "-1", autocomplete: "off" } });
    const titleInput = el("input", { className: "form-control", id: "up-title", attrs: { type: "text", name: "title", maxlength: "200", required: true, placeholder: "เช่น สรุปสมการบัญชีและเดบิต-เครดิต" } });
    const semesterInput = el("input", { className: "form-control", id: "up-semester", attrs: { type: "text", name: "semester", maxlength: "30", required: true, placeholder: "เช่น 1/2569 หรือ 2/2569" } });
    const contributorInput = el("input", { className: "form-control", id: "up-contributor", attrs: { type: "text", name: "contributor", maxlength: "80", required: true, placeholder: "นามแฝงเท่านั้น (ห้ามใส่ชื่อจริง/เบอร์โทร)" } });
    const descInput = el("textarea", { className: "form-control", id: "up-desc", attrs: { name: "description", maxlength: "500", placeholder: "อธิบายสั้นๆ ว่าครอบคลุมบทไหน หรือเหมาะสำหรับอ่านเตรียมสอบอย่างไร" } });
    const fileInput = el("input", { className: "form-control form-file-input", id: "up-file", attrs: { type: "file", name: "pdfFile", accept: "application/pdf,.pdf", required: true, "aria-describedby": "up-file-hint" } });
    const fileMetaBox = el("div", { className: "form-file-meta", id: "up-file-meta", attrs: { hidden: true } });
    const consentInput = el("input", { id: "up-consent", attrs: { type: "checkbox", name: "consent", required: true } });
    const statusBox = el("div", { className: "form-status", id: "up-status", attrs: { role: "status", "aria-live": "polite", hidden: true } });

    // กล่องแสดงความคืบหน้า (inline style เพื่อไม่ต้องแก้ styles.css)
    const progressFill = el("div", {
      style: { width: "0%", height: "100%", backgroundColor: "#B567AC", borderRadius: "999px", transition: "width 0.2s ease" }
    });
    const progressLabel = el("div", {
      style: { fontSize: "0.86rem", color: "#5E4374", marginBottom: "8px", fontWeight: "600" },
      text: "กำลังเตรียมไฟล์..."
    });
    const cancelBtn = el("button", {
      className: "btn btn--secondary btn--full",
      attrs: { type: "button", hidden: true },
      style: { marginTop: "10px" },
      text: "ยกเลิกการอัปโหลด"
    });
    const progressWrap = el("div", {
      attrs: { hidden: true },
      style: {
        display: "none", margin: "12px 0", padding: "12px 14px",
        backgroundColor: "#FAF5FC", border: "1px solid #DFCCE8", borderRadius: "14px"
      }
    }, [
      progressLabel,
      el("div", { style: { width: "100%", height: "10px", backgroundColor: "#EADDF1", borderRadius: "999px", overflow: "hidden" } }, [progressFill]),
      cancelBtn
    ]);

    const submitBtn = el("button", {
      className: "btn btn--primary btn--full",
      attrs: { type: "submit", disabled: !appsScriptUrl }
    }, [
      createIcon("upload"),
      el("span", { text: appsScriptUrl ? "ส่งชีทเข้าระบบ (รออนุมัติ)" : "ส่งชีทเข้าระบบ (รอติดตั้ง Apps Script)" })
    ]);

    function showStatus(kind, message) {
      statusBox.className = `form-status form-status--${kind}`;
      statusBox.textContent = message;
      statusBox.hidden = false;
    }

    function setProgressUI(visible, pct, labelText) {
      progressWrap.hidden = !visible;
      progressWrap.style.display = visible ? "" : "none";
      cancelBtn.hidden = !visible;
      if (visible) {
        const clamped = Math.max(0, Math.min(100, Math.round(pct)));
        progressFill.style.width = `${clamped}%`;
        progressLabel.textContent = labelText || `กำลังอัปโหลด ${clamped}%`;
      }
    }

    let activeAbortController = null;
    let currentUploadToken = "";
    cancelBtn.addEventListener("click", function () {
      if (activeAbortController) activeAbortController.abort();
    });

    let fileCheckToken = 0;
    fileInput.addEventListener("change", async function () {
      fileCheckToken += 1;
      const myToken = fileCheckToken;
      const file = fileInput.files && fileInput.files[0];
      if (!file) {
        fileMetaBox.hidden = true;
        fileMetaBox.textContent = "";
        fileMetaBox.className = "form-file-meta";
        return;
      }
      if (!/\.pdf$/i.test(file.name)) {
        fileMetaBox.className = "form-file-meta is-error";
        fileMetaBox.textContent = `ไฟล์ "${file.name}" ไม่ใช่นามสกุล .pdf กรุณาเลือกไฟล์ PDF เท่านั้น`;
        fileMetaBox.hidden = false;
        return;
      }
      if (file.type && file.type.toLowerCase() !== "application/pdf" && file.type.toLowerCase() !== "application/octet-stream") {
        fileMetaBox.className = "form-file-meta is-error";
        fileMetaBox.textContent = `ชนิดไฟล์ไม่ถูกต้อง (${file.type}) กรุณาเลือกไฟล์ PDF เท่านั้น`;
        fileMetaBox.hidden = false;
        return;
      }
      if (file.size === 0) {
        fileMetaBox.className = "form-file-meta is-error";
        fileMetaBox.textContent = "ไฟล์นี้ว่างเปล่า (0 bytes) กรุณาตรวจสอบไฟล์อีกครั้ง";
        fileMetaBox.hidden = false;
        return;
      }
      if (file.size > maxBytes) {
        fileMetaBox.className = "form-file-meta is-error";
        fileMetaBox.textContent = `ไฟล์ "${file.name}" มีขนาด ${formatBytesMB(file.size)} ซึ่งเกินกำหนด ${maxMB} MB`;
        fileMetaBox.hidden = false;
        return;
      }
      const validPdf = await verifyPdfHeader(file);
      if (myToken !== fileCheckToken) return;
      if (!validPdf) {
        fileMetaBox.className = "form-file-meta is-error";
        fileMetaBox.textContent = `ไฟล์ "${file.name}" ไม่มีโครงสร้างหัวไฟล์ PDF (%PDF-) ที่ถูกต้อง กรุณาบันทึกเป็น PDF ใหม่อีกครั้ง`;
        fileMetaBox.hidden = false;
        return;
      }
      fileMetaBox.className = "form-file-meta";
      fileMetaBox.textContent = `เลือกไฟล์แล้ว: ${file.name} (${formatBytesMB(file.size)}) — ผ่านการตรวจเบื้องต้น ✓`;
      fileMetaBox.hidden = false;
    });

    const uploadForm = el("form", { className: "upload-form", id: "pdf-upload-form", attrs: { novalidate: true } }, [
      el("div", { className: "hp-field", attrs: { "aria-hidden": "true" } }, [
        el("label", { attrs: { for: "up-website" }, text: "อย่ากรอกช่องนี้" }),
        hpInput
      ]),
      el("div", { className: "form-field" }, [
        el("label", { className: "form-label", attrs: { for: "up-title" } }, [el("span", { text: "ชื่อชีทสรุป" }), el("span", { className: "form-required", text: "*" })]),
        titleInput
      ]),
      el("div", { className: "form-row-2" }, [
        el("div", { className: "form-field" }, [
          el("label", { className: "form-label", attrs: { for: "up-subject" } }, [el("span", { text: "รายวิชา" }), el("span", { className: "form-required", text: "*" })]),
          subjectSelect,
          el("p", { className: "form-hint", text: "หากไม่มีในรายการ เลือก \"+ เพิ่มรายวิชาใหม่\" ด้านล่างสุด" })
        ]),
        el("div", { className: "form-field" }, [
          el("label", { className: "form-label", attrs: { for: "up-semester" } }, [el("span", { text: "ภาคเรียน" }), el("span", { className: "form-required", text: "*" })]),
          semesterInput
        ])
      ]),
      newSubjectWrap,
      el("div", { className: "form-field" }, [
        el("label", { className: "form-label", attrs: { for: "up-contributor" } }, [el("span", { text: "นามแฝงผู้บริจาค" }), el("span", { className: "form-required", text: "*" })]),
        contributorInput
      ]),
      el("div", { className: "form-field" }, [
        el("label", { className: "form-label", attrs: { for: "up-desc" }, text: "คำอธิบายเนื้อหาโดยย่อ (ไม่บังคับ)" }),
        descInput
      ]),
      el("div", { className: "form-field" }, [
        el("label", { className: "form-label", attrs: { for: "up-file" } }, [el("span", { text: "ไฟล์สรุป (.pdf)" }), el("span", { className: "form-required", text: "*" })]),
        fileInput,
        el("p", { className: "form-hint", id: "up-file-hint", text: `รองรับเฉพาะไฟล์ PDF ขนาดไม่เกิน ${maxMB} MB ` }),
        fileMetaBox
      ]),
      el("label", { className: "form-checkbox-row", attrs: { for: "up-consent" } }, [
        consentInput,
        el("span", { text: "ฉันยืนยันว่าชีทนี้ทำขึ้นเอง ไม่ใช่สไลด์อาจารย์/ชีทติว/หนังสือสแกน ไม่มีชื่อจริงหรือข้อมูลส่วนบุคคลในไฟล์ และยินยอมให้ผู้ดูแลตรวจสอบก่อนขึ้นเว็บ (ผู้ใช้ไม่สามารถลบไฟล์เองได้ หากต้องการแก้ไขหรือขอลบจะแจ้งผ่านฟอร์มด้านล่าง)" })
      ]),
      progressWrap,
      statusBox,
      submitBtn
    ]);

    uploadForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (!appsScriptUrl) {
        showStatus("info", "ยังไม่ได้เชื่อมต่อ URL ของ Google Apps Script — กรุณาติดตั้ง apps-script/Code.gs และใส่ appsScriptUrl ในไฟล์ data.js");
        return;
      }
      if (hpInput.value.trim() !== "") return showStatus("error", "ปฏิเสธคำขอที่ไม่ถูกต้อง");

      const title = titleInput.value.trim();
      const rawSubjectValue = subjectSelect.value.trim();
      const semester = semesterInput.value.trim();
      const contributor = contributorInput.value.trim();
      const description = descInput.value.trim();
      const file = fileInput.files && fileInput.files[0];

      if (!title) { titleInput.focus(); return showStatus("error", "กรุณากรอกชื่อชีทสรุป"); }

      let sendIsNewSubject = false;
      let sendSubjectId = "";
      let sendSubjectName = "";
      let sendSubjectYear = null;
      let levelText = "";

      if (rawSubjectValue === NEW_SUBJECT_OPTION_VALUE) {
        const rawYear = newSubjectYearSelect.value.trim();
        const yNum = rawYear ? Number(rawYear) : NaN;
        if (!Number.isInteger(yNum) || !SITE_DATA.seenYears.has(yNum)) { newSubjectYearSelect.focus(); return showStatus("error", "กรุณาเลือกชั้นปีของรายวิชาใหม่"); }
        const cleanNewName = newSubjectNameInput.value.trim().replace(/\s+/g, " ");
        if (!cleanNewName) { newSubjectNameInput.focus(); return showStatus("error", "กรุณากรอกชื่อรายวิชาใหม่"); }
        if (cleanNewName.length > MAX_SUBJECT_NAME_LEN) { newSubjectNameInput.focus(); return showStatus("error", `ชื่อรายวิชาใหม่ต้องไม่เกิน ${MAX_SUBJECT_NAME_LEN} ตัวอักษร`); }
        const yearObj = getYearObj(yNum);
        levelText = yearObj ? yearObj.label : `ชั้นปีที่ ${yNum}`;

        const existingMatch = findSubjectByYearAndName(yNum, cleanNewName);
        if (existingMatch) {
          sendIsNewSubject = false;
          sendSubjectId = existingMatch.id;
          sendSubjectName = existingMatch.name;
          sendSubjectYear = existingMatch.year;
        } else {
          sendIsNewSubject = true;
          sendSubjectName = cleanNewName;
          sendSubjectYear = yNum;
        }
      } else {
        const subjectObj = getSubjectObj(rawSubjectValue);
        if (!subjectObj) { subjectSelect.focus(); return showStatus("error", "กรุณาเลือกรายวิชาจากรายการ หรือเลือก \"+ เพิ่มรายวิชาใหม่\""); }
        const yearObj = getYearObj(subjectObj.year);
        levelText = yearObj ? yearObj.label : `ชั้นปีที่ ${subjectObj.year}`;
        sendSubjectId = subjectObj.id;
        sendSubjectName = subjectObj.name;
        sendSubjectYear = subjectObj.year;
      }

      if (!semester) { semesterInput.focus(); return showStatus("error", "กรุณากรอกภาคเรียน (เช่น 1/2569)"); }
      if (!contributor) { contributorInput.focus(); return showStatus("error", "กรุณากรอกนามแฝงผู้บริจาค"); }
      if (!file) { fileInput.focus(); return showStatus("error", "กรุณาเลือกไฟล์ PDF ที่ต้องการอัปโหลด"); }
      if (!/\.pdf$/i.test(file.name)) return showStatus("error", "รองรับเฉพาะไฟล์ PDF (.pdf) เท่านั้น");
      if (file.type && file.type.toLowerCase() !== "application/pdf" && file.type.toLowerCase() !== "application/octet-stream") {
        return showStatus("error", "ชนิดไฟล์ไม่ถูกต้อง กรุณาเลือกไฟล์ PDF เท่านั้น");
      }
      if (file.size === 0 || file.size > maxBytes) return showStatus("error", `ขนาดไฟล์ต้องมากกว่า 0 และไม่เกิน ${maxMB} MB`);
      if (!consentInput.checked) { consentInput.focus(); return showStatus("error", "กรุณาติ๊กยืนยันข้อตกลงลิขสิทธิ์และความเป็นส่วนตัวก่อนส่ง"); }

      const onBeforeUnload = function (ev) {
        ev.preventDefault();
        ev.returnValue = "";
      };

      activeAbortController = typeof AbortController === "function" ? new AbortController() : null;
      const signal = activeAbortController ? activeAbortController.signal : null;
      currentUploadToken = "";
      let uploadSucceeded = false;

      submitBtn.disabled = true;
      submitBtn.setAttribute("aria-busy", "true");
      window.addEventListener("beforeunload", onBeforeUnload);
      statusBox.hidden = true;
      setProgressUI(true, 0, "กำลังตรวจสอบโครงสร้างไฟล์ PDF...");

      try {
        const isRealPdf = await verifyPdfHeader(file);
        if (!isRealPdf) throw new Error("ไฟล์ที่เลือกไม่ใช่ไฟล์ PDF ที่ถูกต้อง (ไม่พบหัวไฟล์ %PDF-)");

        const headerBase64 = await readFileAsBase64(file.slice(0, 5));
        setProgressUI(true, 2, "กำลังคำนวณรหัสตรวจสอบไฟล์ซ้ำ...");
        const sha256 = await computeFileSha256(file);

        setProgressUI(true, 4, "กำลังเปิดเซสชันอัปโหลดไปยัง Google Drive...");
        const initRes = await postJsonWithTimeout(appsScriptUrl, {
          action: "initUpload",
          website: hpInput.value.trim(),
          title: title,
          isNewSubject: sendIsNewSubject,
          subjectId: sendSubjectId,
          subjectName: sendSubjectName,
          subjectYear: sendSubjectYear,
          level: levelText,
          semester: semester,
          description: description,
          contributor: contributor,
          fileName: file.name,
          mimeType: file.type || "application/pdf",
          totalBytes: file.size,
          sha256: sha256,
          headerBase64: headerBase64,
          consent: true
        }, 30000, signal);

        if (!initRes.ok || !initRes.json || initRes.json.ok !== true || !initRes.json.uploadToken) {
          throw new Error((initRes.json && initRes.json.error) || "เริ่มการอัปโหลดไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
        }

        currentUploadToken = initRes.json.uploadToken;
        const serverChunk = Number(initRes.json.chunkSize);
        const chunkSize = (
          Number.isInteger(serverChunk) &&
          serverChunk >= DRIVE_CHUNK_ALIGN &&
          serverChunk <= 8 * 1024 * 1024 &&
          serverChunk % DRIVE_CHUNK_ALIGN === 0
        ) ? serverChunk : DEFAULT_CHUNK_BYTES;

        let offset = 0;
        let resyncCount = 0;
        let finalResult = null;
        const totalBytes = file.size;

        while (offset < totalBytes && !finalResult) {
          if (signal && signal.aborted) throw new Error("UPLOAD_ABORTED");
          const end = Math.min(offset + chunkSize, totalBytes);
          const chunkBase64 = await readFileAsBase64(file.slice(offset, end));
          const pctStart = (offset / totalBytes) * 100;
          setProgressUI(true, pctStart, `กำลังอัปโหลด ${Math.round(pctStart)}% (${formatBytesMB(offset)} / ${formatBytesMB(totalBytes)})`);

          let chunkAccepted = false;
          for (let attempt = 0; attempt <= MAX_CHUNK_RETRIES; attempt++) {
            try {
              const chunkRes = await postJsonWithTimeout(appsScriptUrl, {
                action: "uploadChunk",
                uploadToken: currentUploadToken,
                offset: offset,
                chunkBase64: chunkBase64
              }, 90000, signal);

              const cj = chunkRes.json;
              if (cj && cj.expired === true) {
                throw new Error(cj.error || "เซสชันอัปโหลดหมดอายุ กรุณากดส่งไฟล์ใหม่อีกครั้ง");
              }

              if (chunkRes.ok && cj && cj.ok === true) {
                if (cj.done === true) {
                  finalResult = cj;
                  chunkAccepted = true;
                  offset = totalBytes;
                  break;
                }
                if (Number.isInteger(cj.nextOffset) && cj.nextOffset > offset && cj.nextOffset <= totalBytes) {
                  offset = cj.nextOffset;
                  chunkAccepted = true;
                  const pctNow = (offset / totalBytes) * 100;
                  setProgressUI(true, pctNow, `กำลังอัปโหลด ${Math.round(pctNow)}% (${formatBytesMB(offset)} / ${formatBytesMB(totalBytes)})`);
                  break;
                }
                const syncErr = new Error("ระบบยังไม่ยืนยันตำแหน่งช่วงไฟล์");
                syncErr.retryable = true;
                throw syncErr;
              }

              if (cj && cj.retryable === true) {
                if (
                  Number.isInteger(cj.expectedOffset) &&
                  cj.expectedOffset >= 0 &&
                  cj.expectedOffset < totalBytes &&
                  cj.expectedOffset % DRIVE_CHUNK_ALIGN === 0 &&
                  cj.expectedOffset !== offset
                ) {
                  resyncCount += 1;
                  if (resyncCount > MAX_RESYNC_ATTEMPTS) {
                    throw new Error("ลำดับช่วงไฟล์คลาดเคลื่อนหลายครั้ง กรุณาลองอัปโหลดใหม่อีกครั้ง");
                  }
                  offset = cj.expectedOffset;
                  chunkAccepted = true;
                  break;
                }
                const retryErr = new Error(cj.error || "กำลังส่งช่วงไฟล์นี้ซ้ำ...");
                retryErr.retryable = true;
                throw retryErr;
              }

              throw new Error((cj && cj.error) || "อัปโหลดไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
            } catch (chunkErr) {
              if (chunkErr && chunkErr.message === "UPLOAD_ABORTED") throw chunkErr;
              const isFatalServer = chunkErr && chunkErr.retryable !== true && !/Failed to fetch|NetworkError|Load failed/i.test(chunkErr.message || "");
              if (isFatalServer || attempt >= MAX_CHUNK_RETRIES) {
                throw chunkErr;
              }
              const waitMs = Math.min(6000, 1000 * Math.pow(2, attempt));
              setProgressUI(true, (offset / totalBytes) * 100, `สัญญาณสะดุด กำลังลองส่งช่วงนี้ใหม่ (${attempt + 1}/${MAX_CHUNK_RETRIES})...`);
              await sleepMs(waitMs, signal);
            }
          }

          if (!chunkAccepted && !finalResult) {
            throw new Error("อัปโหลดช่วงไฟล์ไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่");
          }
        }

        if (!finalResult) {
          throw new Error("อัปโหลดยังไม่สมบูรณ์ กรุณาลองส่งใหม่อีกครั้ง");
        }

        uploadSucceeded = true;
        setProgressUI(true, 100, "อัปโหลดเสร็จสมบูรณ์ 100%");
        uploadForm.reset();
        updateNewSubjectUI();
        fileMetaBox.hidden = true;
        fileMetaBox.textContent = "";
        fileMetaBox.className = "form-file-meta";
        const refIdText = finalResult.id ? ` (รหัสอ้างอิง: ${finalResult.id})` : "";
        showStatus("success", `${finalResult.message || "อัปโหลดสำเร็จ! อยู่ในสถานะรออนุมัติโดยผู้ดูแล"}${refIdText}`);
      } catch (err) {
        if (currentUploadToken) sendAbortBestEffort(appsScriptUrl, currentUploadToken);
        if (err && err.message === "UPLOAD_ABORTED") {
          showStatus("info", "ยกเลิกการอัปโหลดแล้ว");
        } else {
          showStatus("error", (err && err.message) || "เกิดข้อผิดพลาดระหว่างอัปโหลด กรุณาลองใหม่อีกครั้ง");
        }
      } finally {
        window.removeEventListener("beforeunload", onBeforeUnload);
        activeAbortController = null;
        currentUploadToken = "";
        submitBtn.disabled = !appsScriptUrl;
        submitBtn.removeAttribute("aria-busy");
        if (!uploadSucceeded) {
          setProgressUI(false, 0, "");
        } else {
          cancelBtn.hidden = true;
          window.setTimeout(() => setProgressUI(false, 0, ""), 2500);
        }
      }
    });

    const uploadCardChildren = [
      el("h2", {}, [createFlowerIcon(true), el("span", { text: `ฟอร์มอัปโหลดไฟล์ PDF โดยตรง (สูงสุด ${maxMB} MB — รออนุมัติก่อนขึ้นเว็บ)` })])
    ];
    if (SITE_DATA.config.uploadModeNote) {
      uploadCardChildren.push(el("div", { className: "upload-policy-note", text: SITE_DATA.config.uploadModeNote }));
    }
    if (!appsScriptUrl) {
      uploadCardChildren.push(el("div", { className: "placeholder-box", style: { marginTop: "12px" } }, [
        "[ยังไม่เชื่อมต่อระบบอัปโหลด — รอติดตั้ง Google Apps Script]",
        el("br"),
        el("span", { style: { fontWeight: "400", fontSize: "0.84rem" }, text: "ติดตั้ง apps-script/Code.gs แล้ววาง URL /exec ที่ appsScriptUrl ในไฟล์ data.js" })
      ]));
    }
    uploadCardChildren.push(uploadForm);

    const reportControl = reportUrl
      ? el("a", { className: "btn btn--secondary btn--full", attrs: { href: reportUrl, target: "_blank", rel: "noopener noreferrer" } }, [
          createIcon("read"), el("span", { text: "เปิดแบบฟอร์มแจ้งแก้ไข/ขอลบ (Google Form)" })
        ])
      : el("div", { className: "placeholder-box" }, [
          "[ลิงก์ Google Form แจ้งแก้ไข/ขอลบ — รอยืนยัน]",
          el("br"),
          el("span", { style: { fontWeight: "400", fontSize: "0.84rem" }, text: "เพิ่ม URL ได้ที่ reportFormUrl ในไฟล์ data.js" })
        ]);

    app.appendChild(el("div", { className: "container container--narrow main-content" }, [
      el("div", { className: "page-header", style: { "--accent-color": "#B567AC" } }, [
        el("h1", { className: "page-header-title" }, [createFlowerIcon(true), el("span", { text: "ขอหรือส่งสรุปวิชา" })]),
        el("div", { className: "page-header-meta" }, [el("span", { text: `อัปโหลด PDF เข้าคิวรออนุมัติ (สูงสุด ${maxMB} MB)` })])
      ]),
      el("div", { id: "remote-sync-slot" }, [createRemoteSyncNoteElement()]),
      el("section", { className: "info-card info-card--accent" }, [
        el("h2", {}, [createFlowerIcon(true), el("span", { text: "ข้อตกลงและเกณฑ์ลิขสิทธิ์" })]),
        el("ul", { className: "check-list" }, [
          el("li", {}, ["รับเฉพาะสรุปที่", el("strong", { text: "ผู้บริจาคทำเอง" }), " และยินยอมให้นำมาเผยแพร่แก่เพื่อนๆ"]),
          el("li", {}, [el("strong", { text: "ไม่รับ" }), "สไลด์อาจารย์ ชีทติว หรือหน้าหนังสือที่สแกนมา"]),
          el("li", {}, ["แสดงเครดิตด้วย", el("strong", { text: "นามแฝงเท่านั้น" }), " ห้ามระบุชื่อจริงหรือข้อมูลติดต่อในเนื้อหาที่ต้องการเผยแพร่"]),
          el("li", { text: "กรุณาตรวจและลบชื่อจริงออกจากข้อมูลไฟล์ (metadata) ของ PDF ก่อนส่งหรือก่อนอัปโหลดขึ้น Drive" }),
          el("li", {}, ["ไฟล์ควรเป็นรูปแบบ ", el("strong", { text: "PDF" }), " (หากจดเป็นรูปภาพ แนะนำให้รวมเป็น PDF ไฟล์เดียวเพื่อให้อ่านง่ายบนมือถือ)"])
        ])
      ]),
      el("section", { className: "info-card" }, uploadCardChildren),
      el("section", { className: "info-card" }, [
        el("h2", {}, [createFlowerIcon(true), el("span", { text: "แจ้งแก้ไขหรือขอลบชีท" })]),
        el("p", { style: { marginBottom: "12px", color: "var(--color-muted)", fontSize: "0.94rem" }, text: "เนื่องจากผู้ใช้ไม่สามารถลบหรือแก้ไขไฟล์เองได้ กรุณาแจ้งผ่านฟอร์มนี้เพื่อให้ผู้ดูแลตรวจสอบเรื่องข้อผิดพลาด ลิขสิทธิ์ หรือข้อมูลส่วนบุคคล" }),
        reportControl
      ])
    ]));
  }

  /* ---------------- หน้าเกี่ยวกับ (ไม่มีกล่องข้อมูลผู้ดูแล) ---------------- */
  function renderAboutPage() {
    document.title = `เกี่ยวกับ — ${SITE_DATA.config.siteName}`;
    const app = document.getElementById("app");
    if (!app) return;
    clearNode(app);

    app.appendChild(el("div", { className: "container container--narrow main-content" }, [
      el("div", { className: "page-header", style: { "--accent-color": "#A378B5" } }, [
        el("h1", { className: "page-header-title" }, [createFlowerIcon(true), el("span", { text: "เกี่ยวกับเว็บไซต์นี้" })]),
        el("div", { className: "page-header-meta" }, [el("span", { text: "วัตถุประสงค์ของเว็บไซต์" })])
      ]),
      el("section", { className: "info-card info-card--accent" }, [
        el("h2", {}, [createFlowerIcon(true), el("span", { text: "แนวคิดของเว็บ" })]),
        el("ul", { className: "check-list" }, [
          el("li", { text: "เป็นเว็บรวมสรุปรายวิชาจากการบริจาคของเพื่อนๆ เพื่อให้เปิดอ่านและดาวน์โหลดได้ทันทีบนมือถือโดยไม่ต้องสมัครสมาชิก" }),
          el("li", { text: "ไม่มีระบบกดใจ คะแนน รีวิว จัดอันดับ ยอดดาวน์โหลด คอมเมนต์ แชต การจ่ายเงิน หรือโฆษณา" }),
          el("li", { text: "แสดงเครดิตผู้บริจาคด้วยนามแฝงเท่านั้น" }),
          el("li", { text: "ชีทที่เผยแพร่เป็นสรุปที่เพื่อนๆ บริจาค อาจมีข้อผิดพลาด โปรดตรวจสอบกับเอกสารการเรียนอีกครั้ง" })
        ])
      ])
    ]));
  }

  /* ---------------- เริ่มทำงานเมื่อโหลดหน้าเสร็จ ---------------- */
  document.addEventListener("DOMContentLoaded", function () {
    const app = document.getElementById("app");
    try {
      SITE_DATA = loadAndValidateData();
      if (!SITE_DATA) {
        if (app) {
          clearNode(app);
          app.appendChild(createDataErrorElement(
            "โหลดข้อมูลจาก data.js ไม่สำเร็จ",
            "กรุณาตรวจสอบว่าไฟล์ data.js อยู่ในโฟลเดอร์เดียวกัน และไม่มีเครื่องหมายลูกน้ำ ( , ) หรือเครื่องหมายคำพูด ( \" ) หายไป"
          ));
        }
        return;
      }

      rebuildIndexes();

      if (SITE_DATA.config.appsScriptUrl) {
        const cached = readRemoteCache(SITE_DATA.config.appsScriptUrl);
        if (cached && cached.sheets.length > 0) {
          const applied = applyRemoteSheets(cached.sheets);
          currentRemoteSignature = applied.signature;
        }
      }

      const page = document.body.getAttribute("data-page") || "home";
      renderHeader(page);

      if (page === "home") renderHomePage();
      else if (page === "archive") renderArchivePage();
      else if (page === "year") renderYearPage();
      else if (page === "subject") renderSubjectPage();
      else if (page === "submit") renderSubmitPage();
      else if (page === "about") renderAboutPage();
      else renderHomePage();

      renderFooter();

      if (SITE_DATA.config.appsScriptUrl && (page === "home" || page === "archive" || page === "year" || page === "subject" || page === "submit")) {
        const forceRefresh = page === "subject" && !getSubjectObjFromParam(new URLSearchParams(window.location.search).get("id"));
        syncApprovedSheetsFromAppsScript(page, forceRefresh);
      }
    } catch (err) {
      console.error("เกิดข้อผิดพลาดระหว่างแสดงผลหน้าเว็บ:", err);
      if (app) {
        clearNode(app);
        app.appendChild(createDataErrorElement(
          "แสดงผลหน้าเว็บไม่สำเร็จ",
          "กรุณาลองรีเฟรชหน้าใหม่อีกครั้ง หรือตรวจสอบความถูกต้องของไฟล์ data.js"
        ));
      }
    }
  });
})();