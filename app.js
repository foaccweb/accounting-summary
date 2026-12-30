/* ============================================================================
 * โค้ดทำงานหลักของเว็บไซต์ (app.js) — ฉบับร่าง v3.1 (รองรับ B-1 + เพิ่มรายวิชาใหม่)
 * ----------------------------------------------------------------------------
 * - HTML, CSS, JavaScript ธรรมดา ไม่ใช้เฟรมเวิร์ก ไม่ต้อง build
 * - สร้าง DOM ด้วย createElement / createElementNS / textContent เท่านั้น
 *   (ไม่ใช้ innerHTML, outerHTML, insertAdjacentHTML, document.write หรือ eval)
 * - ตรวจค่าจาก URL (year, id) ให้ตรงกับรายการใน data.js หรือรายวิชาที่อนุมัติแล้วเท่านั้น
 * - ตรวจรูปแบบ driveFileId และ URL ภายนอกก่อนประกอบลิงก์ทุกครั้ง
 * - ข้ามรายการที่ผิดรูปแบบใน data.js และแสดงข้อความแจ้งหากโหลด data.js ไม่สำเร็จ
 * - คงช่องค้นหาฝั่งเบราว์เซอร์ (ค้นจาก data.js + รายการออนไลน์ที่อนุมัติแล้ว ไม่บันทึกประวัติ)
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

  let SITE_DATA = null;
  let remoteSyncState = { status: "idle", addedCount: 0, addedSubjects: 0, message: "" };
  let refreshSubmitSubjectsFn = null;

  /* --------------------------------------------------------------------------
   * ตัวช่วยสร้าง DOM และ SVG อย่างปลอดภัย (ไม่ใช้ innerHTML)
   * -------------------------------------------------------------------------- */
  function clearNode(node) {
    if (!node) return;
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function appendChildren(parent, children) {
    if (children === null || children === undefined || children === false || children === true) {
      return;
    }
    const list = Array.isArray(children) ? children : [children];
    for (let i = 0; i < list.length; i++) {
      const child = list[i];
      if (child === null || child === undefined || child === false || child === true) {
        continue;
      }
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
      if (options.className) {
        node.className = options.className;
      }
      if (options.id) {
        node.id = options.id;
      }
      if (options.text !== undefined && options.text !== null) {
        node.textContent = String(options.text);
      }
      if (options.attrs && typeof options.attrs === "object") {
        Object.keys(options.attrs).forEach((key) => {
          const val = options.attrs[key];
          if (val !== null && val !== undefined && val !== false) {
            node.setAttribute(key, val === true ? "" : String(val));
          }
        });
      }
      if (options.props && typeof options.props === "object") {
        Object.keys(options.props).forEach((key) => {
          node[key] = options.props[key];
        });
      }
      if (options.style && typeof options.style === "object") {
        Object.keys(options.style).forEach((key) => {
          const val = options.style[key];
          if (val === null || val === undefined) return;
          if (key.startsWith("--")) {
            node.style.setProperty(key, String(val));
          } else {
            node.style[key] = String(val);
          }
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
        if (val !== null && val !== undefined && val !== false) {
          node.setAttribute(key, String(val));
        }
      });
    }
    if (Array.isArray(children)) {
      for (let i = 0; i < children.length; i++) {
        if (children[i] instanceof Node) {
          node.appendChild(children[i]);
        }
      }
    }
    return node;
  }

  /* --------------------------------------------------------------------------
   * ลายไอคอนและภาพดอกไม้ SVG วาดเอง (สร้างผ่าน createElementNS)
   * -------------------------------------------------------------------------- */
  function createFlowerIcon(includeClass) {
    const attrs = { viewBox: "0 0 28 28", "aria-hidden": "true" };
    if (includeClass !== false) {
      attrs.class = "flower-icon";
    }
    const petalColors = ["#D28BB5", "#DEA6D5", "#C5A6C7", "#A378B5", "#B567AC"];
    const groupChildren = petalColors.map((color, idx) =>
      svgEl("ellipse", {
        rx: "4.5",
        ry: "7.2",
        transform: `rotate(${idx * 72}) translate(0,-5.8)`,
        fill: color
      })
    );
    groupChildren.push(
      svgEl("circle", { r: "3.8", fill: "#FFF7FA", stroke: "#766092", "stroke-width": "1" }),
      svgEl("circle", { r: "1.7", fill: "#F2C86B" })
    );
    return svgEl("svg", attrs, [
      svgEl("g", { transform: "translate(14,14)" }, groupChildren)
    ]);
  }

  function createFloralDividerSvg() {
    const petalColors = ["#B567AC", "#D28BB5", "#DEA6D5", "#C5A6C7", "#A378B5"];
    const centerChildren = petalColors.map((color, idx) =>
      svgEl("ellipse", {
        rx: "3.5",
        ry: "6",
        transform: `rotate(${idx * 72}) translate(0,-5)`,
        fill: color
      })
    );
    centerChildren.push(
      svgEl("circle", { r: "3", fill: "#FFFFFF" }),
      svgEl("circle", { r: "1.4", fill: "#F2C86B" })
    );

    return svgEl("svg", { viewBox: "0 0 240 28", "aria-hidden": "true" }, [
      svgEl("path", {
        d: "M12,14 Q55,14 96,14 M144,14 Q185,14 228,14",
        stroke: "#C5A6C7",
        "stroke-width": "1.6",
        "stroke-linecap": "round"
      }),
      svgEl("ellipse", {
        cx: "78",
        cy: "14",
        rx: "7",
        ry: "3.2",
        transform: "rotate(-18 78 14)",
        fill: "#C5A6C7",
        opacity: "0.75"
      }),
      svgEl("ellipse", {
        cx: "162",
        cy: "14",
        rx: "7",
        ry: "3.2",
        transform: "rotate(18 162 14)",
        fill: "#C5A6C7",
        opacity: "0.75"
      }),
      svgEl("circle", { cx: "96", cy: "14", r: "3", fill: "#DEA6D5" }),
      svgEl("circle", { cx: "144", cy: "14", r: "3", fill: "#DEA6D5" }),
      svgEl("g", { transform: "translate(120,14)" }, centerChildren)
    ]);
  }

  function createBouquetFlower(tx, ty, rx, ry, dist, startAngle, step, colors, outerCircleAttrs, innerCircleAttrs) {
    const children = colors.map((color, idx) =>
      svgEl("ellipse", {
        rx: rx,
        ry: ry,
        transform: `rotate(${startAngle + idx * step}) translate(0,-${dist})`,
        fill: color
      })
    );
    children.push(svgEl("circle", outerCircleAttrs), svgEl("circle", innerCircleAttrs));
    return svgEl("g", { transform: `translate(${tx},${ty})` }, children);
  }

  function createBouquetSvg() {
    return svgEl(
      "svg",
      {
        class: "hero-bouquet-svg",
        viewBox: "0 0 220 220",
        role: "img",
        "aria-label": "ภาพประกอบช่อดอกไม้โทนม่วง"
      },
      [
        svgEl("defs", {}, [
          svgEl("radialGradient", { id: "bouquetBg", cx: "50%", cy: "45%", r: "55%" }, [
            svgEl("stop", { offset: "0%", "stop-color": "#FFFFFF" }),
            svgEl("stop", { offset: "100%", "stop-color": "#F6EDF9" })
          ])
        ]),
        svgEl("circle", { cx: "110", cy: "110", r: "106", fill: "url(#bouquetBg)" }),

        // ใบไม้รองหลังโทนม่วง-เขียวหม่น
        svgEl("g", { opacity: "0.88" }, [
          svgEl("path", { d: "M110,142 C82,126 52,102 44,72 C68,72 90,88 110,142 Z", fill: "#9BB5AA" }),
          svgEl("path", { d: "M110,142 C138,126 168,102 176,72 C152,72 130,88 110,142 Z", fill: "#9BB5AA" }),
          svgEl("path", { d: "M110,136 C96,104 92,66 110,34 C128,66 124,104 110,136 Z", fill: "#8BA89E" }),
          svgEl("path", { d: "M104,142 C72,138 44,126 36,104 C56,100 84,114 104,142 Z", fill: "#A9C1B7" }),
          svgEl("path", { d: "M116,142 C148,138 176,126 184,104 C164,100 136,114 116,142 Z", fill: "#A9C1B7" })
        ]),

        // ก้านดอกไม้
        svgEl("g", { stroke: "#6C8C80", "stroke-width": "3.2", "stroke-linecap": "round", fill: "none" }, [
          svgEl("path", { d: "M110,176 C106,148 92,124 72,96" }),
          svgEl("path", { d: "M110,176 C109,146 106,118 110,76" }),
          svgEl("path", { d: "M110,176 C114,148 128,124 148,96" }),
          svgEl("path", { d: "M110,176 C100,154 78,136 58,120" }),
          svgEl("path", { d: "M110,176 C120,154 142,136 162,120" })
        ]),

        // กระดาษห่อช่อดอกไม้
        svgEl("path", {
          d: "M74,126 L110,192 L146,126 L128,120 L110,138 L92,120 Z",
          fill: "#E7D3EE",
          stroke: "#A378B5",
          "stroke-width": "2",
          "stroke-linejoin": "round"
        }),
        svgEl("path", {
          d: "M84,129 L110,188 L136,129",
          fill: "none",
          stroke: "#C5A6C7",
          "stroke-width": "1.5"
        }),

        // ดอกไม้ด้านซ้าย
        createBouquetFlower(
          68, 94, 10, 15, 12, 0, 72,
          ["#DEA6D5", "#DEA6D5", "#C5A6C7", "#C5A6C7", "#DEA6D5"],
          { r: "7.5", fill: "#FFF7FA" },
          { r: "4", fill: "#F2C86B" }
        ),

        // ดอกไม้ด้านขวา
        createBouquetFlower(
          152, 94, 10, 15, 12, 18, 72,
          ["#D28BB5", "#DEA6D5", "#D28BB5", "#C5A6C7", "#DEA6D5"],
          { r: "7.5", fill: "#FFF7FA" },
          { r: "4", fill: "#F2C86B" }
        ),

        // ดอกไม้กลางด้านบน
        createBouquetFlower(
          110, 64, 11, 16, 13, 0, 60,
          ["#A378B5", "#B567AC", "#A378B5", "#C5A6C7", "#B567AC", "#C5A6C7"],
          { r: "8.2", fill: "#FFF7FA" },
          { r: "4.5", fill: "#F2C86B" }
        ),

        // ดอกไม้เด่นตรงกลาง
        createBouquetFlower(
          110, 104, 12, 18, 14, 36, 72,
          ["#766092", "#B567AC", "#D28BB5", "#A378B5", "#B567AC"],
          { r: "9.5", fill: "#FFFFFF", stroke: "#E7D3EE", "stroke-width": "2" },
          { r: "5", fill: "#F2C86B" }
        ),

        // ดอกตูมและดอกจิ๋วรอบช่อ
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

        // โบว์ผูกช่อ
        svgEl("g", { transform: "translate(110,152)" }, [
          svgEl("path", { d: "M-2,0 C-18,-12 -28,-4 -22,6 C-16,12 -6,4 -2,0 Z", fill: "#B567AC" }),
          svgEl("path", { d: "M2,0 C18,-12 28,-4 22,6 C16,12 6,4 2,0 Z", fill: "#B567AC" }),
          svgEl("path", { d: "M-4,4 L-14,22 L-5,18 L0,6 Z", fill: "#766092" }),
          svgEl("path", { d: "M4,4 L14,22 L5,18 L0,6 Z", fill: "#766092" }),
          svgEl("circle", { r: "5.5", fill: "#766092", stroke: "#FFFFFF", "stroke-width": "1.5" })
        ])
      ]
    );
  }

  function createIcon(name) {
    const baseAttrs = {
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-linecap": "round",
      "aria-hidden": "true"
    };

    if (name === "menu") {
      baseAttrs["stroke-width"] = "2.3";
      return svgEl("svg", baseAttrs, [svgEl("path", { d: "M4 7h16M4 12h16M4 17h16" })]);
    }
    if (name === "close") {
      baseAttrs["stroke-width"] = "2.3";
      return svgEl("svg", baseAttrs, [svgEl("path", { d: "M6 6l12 12M18 6L6 18" })]);
    }
    if (name === "search") {
      baseAttrs["stroke-width"] = "2.2";
      return svgEl("svg", baseAttrs, [
        svgEl("circle", { cx: "11", cy: "11", r: "7" }),
        svgEl("path", { d: "M20 20l-4-4" })
      ]);
    }
    if (name === "read") {
      baseAttrs["stroke-width"] = "2.2";
      baseAttrs["stroke-linejoin"] = "round";
      return svgEl("svg", baseAttrs, [
        svgEl("path", { d: "M14 3h7v7" }),
        svgEl("path", { d: "M10 14L21 3" }),
        svgEl("path", { d: "M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" })
      ]);
    }
    if (name === "download") {
      baseAttrs["stroke-width"] = "2.2";
      baseAttrs["stroke-linejoin"] = "round";
      return svgEl("svg", baseAttrs, [
        svgEl("path", { d: "M12 3v12" }),
        svgEl("path", { d: "M7 10l5 5 5-5" }),
        svgEl("path", { d: "M5 21h14" })
      ]);
    }
    if (name === "upload") {
      baseAttrs["stroke-width"] = "2.2";
      baseAttrs["stroke-linejoin"] = "round";
      return svgEl("svg", baseAttrs, [
        svgEl("path", { d: "M12 16V4" }),
        svgEl("path", { d: "M7 9l5-5 5 5" }),
        svgEl("path", { d: "M5 20h14" })
      ]);
    }
    if (name === "info") {
      baseAttrs["stroke-width"] = "2.2";
      baseAttrs["stroke-linejoin"] = "round";
      return svgEl("svg", baseAttrs, [
        svgEl("circle", { cx: "12", cy: "12", r: "9" }),
        svgEl("path", { d: "M12 16v-4" }),
        svgEl("circle", { cx: "12", cy: "8", r: "0.8", fill: "currentColor" })
      ]);
    }
    if (name === "arrowRight") {
      baseAttrs["stroke-width"] = "2.3";
      baseAttrs["stroke-linejoin"] = "round";
      return svgEl("svg", baseAttrs, [
        svgEl("path", { d: "M5 12h14" }),
        svgEl("path", { d: "M13 6l6 6-6 6" })
      ]);
    }
    if (name === "arrowLeft") {
      baseAttrs["stroke-width"] = "2.3";
      baseAttrs["stroke-linejoin"] = "round";
      return svgEl("svg", baseAttrs, [
        svgEl("path", { d: "M19 12H5" }),
        svgEl("path", { d: "M11 6l-6 6 6 6" })
      ]);
    }
    return svgEl("svg", baseAttrs, []);
  }

  /* --------------------------------------------------------------------------
   * ฟังก์ชันตรวจสอบและกรองข้อมูล (Validation & Sanitization)
   * -------------------------------------------------------------------------- */
  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function safeString(value, fallback) {
    if (typeof value !== "string") return fallback;
    const trimmed = value.trim();
    return trimmed ? trimmed : fallback;
  }

  function normalizeSubjectName(name) {
    if (typeof name !== "string") return "";
    return name.trim().replace(/\s+/g, " ").toLowerCase();
  }

  function safeHexColor(value, fallback) {
    if (typeof value !== "string") return fallback;
    const trimmed = value.trim();
    return HEX_COLOR_REGEX.test(trimmed) ? trimmed : fallback;
  }

  function safeId(value, maxLength) {
    if (typeof value !== "string") return "";
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > maxLength) return "";
    return SAFE_ID_REGEX.test(trimmed) ? trimmed : "";
  }

  function isValidDriveFileId(rawId) {
    if (typeof rawId !== "string") return false;
    return DRIVE_ID_REGEX.test(rawId.trim());
  }

  function safeExternalUrl(rawUrl) {
    if (typeof rawUrl !== "string") return "";
    const trimmed = rawUrl.trim();
    if (!trimmed || /[\s\u0000-\u001F\u007F]/.test(trimmed)) return "";
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:") return "";
      if (parsed.username || parsed.password || !parsed.hostname) return "";
      return parsed.href;
    } catch (_err) {
      return "";
    }
  }

  function safeImageUrl(rawUrl) {
    if (typeof rawUrl !== "string") return "";
    const trimmed = rawUrl.trim();
    if (!trimmed || /[\s\u0000-\u001F\u007F]/.test(trimmed)) return "";
    if (/^https:\/\//i.test(trimmed)) {
      return safeExternalUrl(trimmed);
    }
    if (
      !trimmed.startsWith("/") &&
      !trimmed.includes("..") &&
      !trimmed.includes("//") &&
      !trimmed.includes(":") &&
      !trimmed.includes("\\") &&
      LOCAL_IMAGE_REGEX.test(trimmed)
    ) {
      return trimmed;
    }
    return "";
  }

  function safeAppsScriptUrl(rawUrl) {
    const clean = safeExternalUrl(rawUrl);
    if (!clean) return "";
    try {
      const parsed = new URL(clean);
      if (parsed.hostname.toLowerCase() !== "script.google.com") {
        console.warn("appsScriptUrl ต้องเป็นโดเมน script.google.com เท่านั้น");
        return "";
      }
      if (!/\/exec$/i.test(parsed.pathname)) {
        console.warn("appsScriptUrl ต้องลงท้ายด้วย /exec (ไม่ใช่ /dev)");
        return "";
      }
      return parsed.origin + parsed.pathname;
    } catch (_err) {
      return "";
    }
  }

  function safeMaxUploadSizeMB(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 10;
    return Math.min(20, Math.max(1, Math.round(n)));
  }

  function safeSamplePath(rawPath) {
    if (typeof rawPath !== "string") return "";
    const trimmed = rawPath.trim();
    if (!trimmed || trimmed.includes("..") || trimmed.includes("\\")) return "";
    return SAMPLE_PDF_REGEX.test(trimmed) ? trimmed : "";
  }

  function normalizeExamPeriod(period) {
    const val = typeof period === "string" ? period.trim() : "";
    if (val === "กลางภาค") return "กลางภาค";
    if (val === "ปลายภาค") return "ปลายภาค";
    return "อื่นๆ";
  }

  function validateSheetRecord(raw, idx, subjectMap, seenSheetIds, sourceLabel, isRemote, context) {
    if (!isPlainObject(raw)) {
      console.warn(`ข้ามรายการ ${sourceLabel}[${idx}] เพราะไม่ใช่ object`);
      return null;
    }
    if (isRemote && safeString(raw.status, "").toLowerCase() !== "approved") {
      return null;
    }
    const id = safeId(raw.id, 80);
    if (!id) {
      console.warn(`ข้ามรายการ ${sourceLabel}[${idx}] เพราะรหัส id ไม่ถูกต้อง`);
      return null;
    }
    if (seenSheetIds.has(id)) {
      return null;
    }
    const title = safeString(raw.title, "");
    if (!title) {
      console.warn(`ข้ามรายการ ${sourceLabel}[${idx}] เพราะไม่มีชื่อชีท`);
      return null;
    }
    const subjectId = safeId(raw.subjectId, 64);
    if (!subjectId) {
      console.warn(`ข้ามรายการ ${sourceLabel}[${idx}] เพราะรหัส subjectId ไม่ถูกต้อง`);
      return null;
    }

    let resolvedSubjectId = subjectId;
    let pendingNewSubject = null;
    if (!subjectMap.has(subjectId)) {
      if (isRemote && context && context.seenYears && Array.isArray(context.subjects)) {
        const cleanSubName = safeString(raw.subjectName, "").replace(/\s+/g, " ").slice(0, MAX_SUBJECT_NAME_LEN);
        const hasYearVal = raw.subjectYear !== undefined && raw.subjectYear !== null && String(raw.subjectYear).trim() !== "";
        const parsedYear = hasYearVal ? Number(raw.subjectYear) : NaN;
        if (cleanSubName && Number.isInteger(parsedYear) && context.seenYears.has(parsedYear)) {
          const normName = normalizeSubjectName(cleanSubName);
          const existingSameName = context.subjects.find(
            (s) => s.year === parsedYear && normalizeSubjectName(s.name) === normName
          );
          if (existingSameName) {
            resolvedSubjectId = existingSameName.id;
          } else {
            pendingNewSubject = {
              id: subjectId,
              name: cleanSubName,
              year: parsedYear,
              isSample: false
            };
            resolvedSubjectId = subjectId;
          }
        } else {
          console.warn(`ข้ามรายการ ${sourceLabel}[${idx}] เพราะไม่พบ subjectId ใน SUBJECTS และข้อมูลรายวิชาใหม่ไม่ครบ`);
          return null;
        }
      } else {
        console.warn(`ข้ามรายการ ${sourceLabel}[${idx}] เพราะไม่พบ subjectId ใน SUBJECTS`);
        return null;
      }
    }

    let driveFileId = "";
    let driveIdInvalid = false;
    if (raw.driveFileId !== undefined && raw.driveFileId !== null) {
      if (typeof raw.driveFileId !== "string") {
        console.warn(`ค่า driveFileId ของ ${sourceLabel}[${idx}] ไม่ใช่ข้อความ`);
        driveIdInvalid = true;
      } else {
        const trimmedDriveId = raw.driveFileId.trim();
        if (trimmedDriveId) {
          if (isValidDriveFileId(trimmedDriveId)) {
            driveFileId = trimmedDriveId;
          } else {
            console.warn(`ค่า driveFileId ของ ${sourceLabel}[${idx}] รูปแบบไม่ถูกต้อง`);
            driveIdInvalid = true;
          }
        }
      }
    }

    // รายการออนไลน์จาก Apps Script ต้องมี driveFileId ที่ถูกต้องเท่านั้น
    if (isRemote && !driveFileId) {
      console.warn(`ข้ามรายการ ${sourceLabel}[${idx}] เพราะไม่มี driveFileId ที่ใช้งานได้`);
      return null;
    }

    let sampleFile = "";
    if (!isRemote && raw.sampleFile !== undefined && raw.sampleFile !== null) {
      if (typeof raw.sampleFile === "string" && raw.sampleFile.trim()) {
        sampleFile = safeSamplePath(raw.sampleFile);
        if (!sampleFile) {
          console.warn(`ค่า sampleFile ของ ${sourceLabel}[${idx}] รูปแบบไม่ถูกต้อง`);
        }
      } else if (typeof raw.sampleFile !== "string") {
        console.warn(`ค่า sampleFile ของ ${sourceLabel}[${idx}] ไม่ใช่ข้อความ`);
      }
    }

    // เพิ่มรายวิชาใหม่เข้า subjectMap และ subjects เฉพาะเมื่อชีทผ่านการตรวจสอบครบทุกเงื่อนไขแล้ว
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
      examPeriod: safeString(raw.examPeriod, ""),
      description: safeString(raw.description, ""),
      contributor: safeString(raw.contributor, ""),
      dateAdded: safeString(raw.dateAdded, ""),
      fileType: safeString(raw.fileType, "pdf"),
      driveFileId: driveFileId,
      driveIdInvalid: driveIdInvalid,
      sampleFile: sampleFile,
      isSample: isRemote ? false : raw.isSample === true
    };
  }

  function loadAndValidateData() {
    if (
      typeof SITE_CONFIG === "undefined" ||
      typeof YEARS === "undefined" ||
      typeof SUBJECTS === "undefined" ||
      typeof SHEETS === "undefined" ||
      !isPlainObject(SITE_CONFIG) ||
      !Array.isArray(YEARS) ||
      !Array.isArray(SUBJECTS) ||
      !Array.isArray(SHEETS)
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
    YEARS.forEach((raw, idx) => {
      if (!isPlainObject(raw)) {
        console.warn(`ข้ามรายการ YEARS[${idx}] เพราะไม่ใช่ object`);
        return;
      }
      if (!Number.isInteger(raw.year) || raw.year < 1 || raw.year > 99) {
        console.warn(`ข้ามรายการ YEARS[${idx}] เพราะค่า year ไม่ถูกต้อง`);
        return;
      }
      if (seenYears.has(raw.year)) {
        console.warn(`ข้ามรายการ YEARS[${idx}] เพราะค่า year ซ้ำ`);
        return;
      }
      const label = safeString(raw.label, "");
      if (!label) {
        console.warn(`ข้ามรายการ YEARS[${idx}] เพราะไม่มี label`);
        return;
      }
      seenYears.add(raw.year);
      validYears.push({
        year: raw.year,
        label: label,
        shortLabel: safeString(raw.shortLabel, label),
        color: safeHexColor(raw.color, DEFAULT_ACCENT),
        description: safeString(raw.description, "")
      });
    });

    const validSubjects = [];
    const subjectMap = new Map();
    SUBJECTS.forEach((raw, idx) => {
      if (!isPlainObject(raw)) {
        console.warn(`ข้ามรายการ SUBJECTS[${idx}] เพราะไม่ใช่ object`);
        return;
      }
      const id = safeId(raw.id, 64);
      if (!id) {
        console.warn(`ข้ามรายการ SUBJECTS[${idx}] เพราะรหัส id ไม่ถูกต้อง`);
        return;
      }
      if (subjectMap.has(id)) {
        console.warn(`ข้ามรายการ SUBJECTS[${idx}] เพราะรหัส id ซ้ำ`);
        return;
      }
      const name = safeString(raw.name, "");
      if (!name) {
        console.warn(`ข้ามรายการ SUBJECTS[${idx}] เพราะไม่มีชื่อวิชา`);
        return;
      }
      if (!Number.isInteger(raw.year) || !seenYears.has(raw.year)) {
        console.warn(`ข้ามรายการ SUBJECTS[${idx}] เพราะชั้นปีไม่ตรงกับ YEARS`);
        return;
      }
      const subject = {
        id: id,
        name: name,
        year: raw.year,
        isSample: raw.isSample === true
      };
      subjectMap.set(id, subject);
      validSubjects.push(subject);
    });

    const validSheets = [];
    const seenSheetIds = new Set();
    SHEETS.forEach((raw, idx) => {
      const sheet = validateSheetRecord(raw, idx, subjectMap, seenSheetIds, "SHEETS", false, null);
      if (sheet) {
        seenSheetIds.add(sheet.id);
        validSheets.push(sheet);
      }
    });

    return {
      config: config,
      years: validYears,
      seenYears: seenYears,
      subjects: validSubjects,
      subjectMap: subjectMap,
      sheets: validSheets,
      seenSheetIds: seenSheetIds
    };
  }

  /* --------------------------------------------------------------------------
   * ซิงก์รายการชีทและรายวิชาที่อนุมัติแล้วจาก Google Apps Script
   * -------------------------------------------------------------------------- */
  function createRemoteSyncNoteElement() {
    if (!SITE_DATA || !SITE_DATA.config.appsScriptUrl) return null;
    if (remoteSyncState.status === "loading") {
      return el("div", { className: "remote-sync-note", attrs: { role: "status", "aria-live": "polite" } }, [
        el("span", { text: "กำลังตรวจสอบชีทและรายวิชาที่อนุมัติแล้วล่าสุด..." })
      ]);
    }
    if (remoteSyncState.status === "ok" && (remoteSyncState.addedCount > 0 || remoteSyncState.addedSubjects > 0)) {
      const parts = [`+${remoteSyncState.addedCount} ชีท`];
      if (remoteSyncState.addedSubjects > 0) {
        parts.push(`+${remoteSyncState.addedSubjects} รายวิชาใหม่`);
      }
      return el("div", { className: "remote-sync-note", attrs: { role: "status", "aria-live": "polite" } }, [
        el("span", { text: `อัปเดตรายการออนไลน์ที่อนุมัติแล้ว (${parts.join(", ")})` })
      ]);
    }
    if (remoteSyncState.status === "error") {
      return el("div", { className: "remote-sync-note remote-sync-note--error", attrs: { role: "status", "aria-live": "polite" } }, [
        el("span", { text: remoteSyncState.message || "เชื่อมต่อรายการออนไลน์ไม่สำเร็จ แสดงข้อมูลจาก data.js ชั่วคราว" })
      ]);
    }
    return null;
  }

  function mountRemoteSyncNote(slotId) {
    const slot = document.getElementById(slotId || "remote-sync-slot");
    if (!slot) return;
    clearNode(slot);
    const note = createRemoteSyncNoteElement();
    if (note) {
      slot.appendChild(note);
    }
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
        nextInput.dispatchEvent(new Event("input", { bubbles: false }));
        if (hadFocus) {
          nextInput.focus();
          if (selStart !== null && selEnd !== null && typeof nextInput.setSelectionRange === "function") {
            try {
              nextInput.setSelectionRange(selStart, selEnd);
            } catch (_err) {
              // ignore selection errors on older browsers
            }
          }
        }
      }
    }
  }

  async function syncApprovedSheetsFromAppsScript(page) {
    const baseUrl = SITE_DATA && SITE_DATA.config.appsScriptUrl;
    if (!baseUrl) return;

    remoteSyncState = { status: "loading", addedCount: 0, addedSubjects: 0, message: "" };
    mountRemoteSyncNote("remote-sync-slot");

    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 12000) : null;

    try {
      const url = `${baseUrl}?action=list`;
      const response = await fetch(url, {
        method: "GET",
        cache: "no-store",
        signal: controller ? controller.signal : undefined
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (!data || data.ok !== true || !Array.isArray(data.sheets)) {
        throw new Error("รูปแบบข้อมูลจากระบบไม่ถูกต้อง");
      }

      const prevSubjectCount = SITE_DATA.subjects.length;
      const context = {
        seenYears: SITE_DATA.seenYears,
        subjects: SITE_DATA.subjects
      };

      let added = 0;
      data.sheets.forEach((raw, idx) => {
        const validated = validateSheetRecord(
          raw,
          idx,
          SITE_DATA.subjectMap,
          SITE_DATA.seenSheetIds,
          "REMOTE_SHEETS",
          true,
          context
        );
        if (validated) {
          SITE_DATA.seenSheetIds.add(validated.id);
          SITE_DATA.sheets.push(validated);
          added += 1;
        }
      });

      const addedSubjects = SITE_DATA.subjects.length - prevSubjectCount;
      remoteSyncState = { status: "ok", addedCount: added, addedSubjects: addedSubjects, message: "" };

      if (page === "submit") {
        if (addedSubjects > 0 && typeof refreshSubmitSubjectsFn === "function") {
          refreshSubmitSubjectsFn();
        }
        mountRemoteSyncNote("remote-sync-slot");
      } else if (
        added > 0 ||
        addedSubjects > 0 ||
        (page === "subject" && document.getElementById("subject-loading-state"))
      ) {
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
        message: "โหลดชีทออนไลน์ล่าสุดไม่สำเร็จ แสดงรายการจาก data.js ชั่วคราว"
      };
      if (page === "subject" && document.getElementById("subject-loading-state")) {
        rerenderPagePreservingSearch(page);
      } else {
        mountRemoteSyncNote("remote-sync-slot");
      }
    } finally {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    }
  }

  /* --------------------------------------------------------------------------
   * ตัวช่วยตรวจสอบและอ่านไฟล์ PDF สำหรับหน้าอัปโหลด (แนวทาง B-1)
   * -------------------------------------------------------------------------- */
  function formatBytesMB(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return "0 MB";
    if (bytes < 1024 * 1024) {
      return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function verifyPdfHeader(file) {
    return new Promise((resolve) => {
      if (!file || typeof file.slice !== "function") {
        resolve(false);
        return;
      }
      const reader = new FileReader();
      reader.onload = function () {
        const buf = reader.result;
        if (!(buf instanceof ArrayBuffer) || buf.byteLength < 5) {
          resolve(false);
          return;
        }
        const bytes = new Uint8Array(buf);
        const ok =
          bytes[0] === 0x25 && // %
          bytes[1] === 0x50 && // P
          bytes[2] === 0x44 && // D
          bytes[3] === 0x46 && // F
          bytes[4] === 0x2d;   // -
        resolve(ok);
      };
      reader.onerror = function () {
        resolve(false);
      };
      reader.readAsArrayBuffer(file.slice(0, 5));
    });
  }

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = function () {
        const res = typeof reader.result === "string" ? reader.result : "";
        const commaIdx = res.indexOf(",");
        if (commaIdx === -1) {
          reject(new Error("ไม่สามารถอ่านข้อมูลไฟล์ PDF ได้"));
          return;
        }
        resolve(res.slice(commaIdx + 1));
      };
      reader.onerror = function () {
        reject(new Error("เกิดข้อผิดพลาดระหว่างอ่านไฟล์ PDF"));
      };
      reader.readAsDataURL(file);
    });
  }

  /* --------------------------------------------------------------------------
   * ตัวช่วยค้นหาข้อมูลและประกอบลิงก์
   * -------------------------------------------------------------------------- */
  function getYearObj(yearNum) {
    if (!Number.isInteger(yearNum)) return null;
    return SITE_DATA.years.find((y) => y.year === yearNum) || null;
  }

  function getYearObjFromParam(rawParam) {
    if (typeof rawParam !== "string" || !YEAR_PARAM_REGEX.test(rawParam)) {
      return null;
    }
    return SITE_DATA.years.find((y) => String(y.year) === rawParam) || null;
  }

  function getSubjectObj(subjectId) {
    if (typeof subjectId !== "string") return null;
    return SITE_DATA.subjectMap.get(subjectId) || null;
  }

  function getSubjectObjFromParam(rawParam) {
    if (typeof rawParam !== "string" || !rawParam || rawParam.length > 64 || !SAFE_ID_REGEX.test(rawParam)) {
      return null;
    }
    return SITE_DATA.subjectMap.get(rawParam) || null;
  }

  function findSubjectByYearAndName(yearNum, rawName) {
    const norm = normalizeSubjectName(rawName);
    if (!norm || !Number.isInteger(yearNum)) return null;
    return (
      SITE_DATA.subjects.find(
        (s) => s.year === yearNum && normalizeSubjectName(s.name) === norm
      ) || null
    );
  }

  function getSubjectsByYear(yearNum) {
    return SITE_DATA.subjects.filter((s) => s.year === yearNum);
  }

  function getSheetsBySubject(subjectId) {
    return SITE_DATA.sheets.filter((sh) => sh.subjectId === subjectId);
  }

  function getSheetCountByYear(yearNum) {
    const subjectIds = new Set(getSubjectsByYear(yearNum).map((s) => s.id));
    return SITE_DATA.sheets.filter((sh) => subjectIds.has(sh.subjectId)).length;
  }

  // ประกอบลิงก์อ่านและดาวน์โหลดจาก driveFileId ที่ผ่านการตรวจรูปแบบแล้วเท่านั้น
  function buildSheetLinks(sheet) {
    if (sheet.driveFileId && isValidDriveFileId(sheet.driveFileId)) {
      const encoded = encodeURIComponent(sheet.driveFileId);
      return {
        readUrl: `https://drive.google.com/file/d/${encoded}/view?usp=sharing`,
        downloadUrl: `https://drive.google.com/uc?export=download&id=${encoded}`,
        source: "drive"
      };
    }
    if (sheet.driveIdInvalid) {
      return { readUrl: "", downloadUrl: "", source: "invalid" };
    }
    const samplePath = safeSamplePath(sheet.sampleFile);
    if (samplePath) {
      return {
        readUrl: samplePath,
        downloadUrl: samplePath,
        source: "sample"
      };
    }
    return { readUrl: "", downloadUrl: "", source: "none" };
  }

  function formatSheetCountText(count) {
    if (count <= 0) return "ยังไม่มีชีท";
    return `${count} ชีท`;
  }

  function createDataErrorElement(titleText, bodyText) {
    return el("div", { className: "container main-content" }, [
      el("div", { className: "empty-state" }, [
        el("div", { className: "empty-state-title", text: titleText }),
        el("p", { className: "empty-state-text", text: bodyText })
      ])
    ]);
  }

  /* --------------------------------------------------------------------------
   * ส่วนหัว (เมนูนำทาง), แถบร่างแรก และส่วนท้ายที่ใช้ร่วมกันทุกหน้า
   * -------------------------------------------------------------------------- */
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

    const navKeyForActive = (currentPage === "year" || currentPage === "subject") ? "archive" : currentPage;
    const brandMark = el("span", { className: "brand-mark" });

    if (SITE_DATA.config.logoImageUrl) {
      const logoImg = el("img", {
        id: "brand-logo-img",
        attrs: { src: SITE_DATA.config.logoImageUrl, alt: "" }
      });
      logoImg.addEventListener("error", function () {
        clearNode(brandMark);
        brandMark.appendChild(createFlowerIcon(false));
      });
      brandMark.appendChild(logoImg);
    } else {
      brandMark.appendChild(createFlowerIcon(false));
    }

    const iconSpan = el("span", { id: "menu-toggle-icon" }, [createIcon("menu")]);
    const toggleBtn = el(
      "button",
      {
        className: "menu-toggle",
        id: "menu-toggle",
        attrs: {
          type: "button",
          "aria-expanded": "false",
          "aria-controls": "site-nav",
          "aria-label": "เปิดหรือปิดเมนูนำทาง"
        }
      },
      [iconSpan, el("span", { text: "เมนู" })]
    );

    const navLinks = navItems.map((item) => {
      const attrs = { href: item.href };
      if (item.key === navKeyForActive) {
        attrs["aria-current"] = "page";
      }
      return el("a", { className: "nav-link", attrs: attrs, text: item.label });
    });

    const navEl = el(
      "nav",
      {
        className: "site-nav",
        id: "site-nav",
        attrs: { "aria-label": "เมนูหลัก" }
      },
      navLinks
    );

    toggleBtn.addEventListener("click", function () {
      const willOpen = !navEl.classList.contains("is-open");
      navEl.classList.toggle("is-open", willOpen);
      toggleBtn.setAttribute("aria-expanded", String(willOpen));
      clearNode(iconSpan);
      iconSpan.appendChild(createIcon(willOpen ? "close" : "menu"));
    });

    const container = el("div", { className: "container header-row-desktop" }, [
      el("div", { className: "header-inner" }, [
        el("a", { className: "brand-link", attrs: { href: "index.html" } }, [
          brandMark,
          el("span", { className: "brand-name", text: SITE_DATA.config.siteName })
        ]),
        toggleBtn
      ]),
      navEl
    ]);
    mount.appendChild(container);

    // แถบแจ้งโหมดร่างแรก
    const draftMount = document.getElementById("draft-strip");
    if (draftMount) {
      clearNode(draftMount);
      if (SITE_DATA.config.showDraftNotice) {
        draftMount.appendChild(
          el("div", { className: "draft-strip", attrs: { role: "note" } }, [
            el("div", { className: "draft-strip-inner" }, [
              el("span", { className: "draft-pill", text: "ร่างแรก" }),
              el("span", { text: SITE_DATA.config.draftBannerText })
            ])
          ])
        );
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
      children.push(
        el("p", {
          className: "footer-note",
          text: "โหมดร่างแรก: ใช้ข้อมูลตัวอย่าง • ลบโฟลเดอร์ samples/ และเปลี่ยน showDraftNotice เป็น false ใน data.js ก่อนเปิดใช้จริง"
        })
      );
    }

    mount.appendChild(el("div", { className: "container" }, children));
  }

  /* --------------------------------------------------------------------------
   * การ์ดชีท (ใช้ร่วมกันในหน้าวิชา และผลลัพธ์การค้นหา)
   * -------------------------------------------------------------------------- */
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
    const normalizedPeriod = normalizeExamPeriod(sheet.examPeriod);
    const rawPeriod = sheet.examPeriod;
    const periodLabel = (rawPeriod && rawPeriod !== normalizedPeriod)
      ? `${normalizedPeriod} (${rawPeriod})`
      : normalizedPeriod;

    const badgeChildren = [];
    if (sheet.isSample) {
      badgeChildren.push(el("span", { className: "badge badge--sample", text: "ตัวอย่าง" }));
    }
    badgeChildren.push(el("span", { className: "badge badge--period", text: periodLabel }));
    if (showSubject && subject) {
      badgeChildren.push(el("span", { className: "badge badge--subject", text: subject.name }));
    }
    badgeChildren.push(el("span", { className: "badge badge--muted", text: (sheet.fileType || "pdf").toUpperCase() }));

    const links = buildSheetLinks(sheet);
    const actionChildren = [];
    if (links.readUrl) {
      actionChildren.push(
        el(
          "a",
          {
            className: "btn btn--primary",
            attrs: {
              href: links.readUrl,
              target: "_blank",
              rel: "noopener noreferrer",
              "aria-label": `อ่าน ${sheet.title}`
            }
          },
          [createIcon("read"), el("span", { text: "อ่าน" })]
        )
      );

      const dlAttrs = {
        href: links.downloadUrl,
        "aria-label": `ดาวน์โหลด ${sheet.title}`
      };
      if (links.source === "sample") {
        dlAttrs.download = true;
      } else {
        dlAttrs.target = "_blank";
        dlAttrs.rel = "noopener noreferrer";
      }
      actionChildren.push(
        el("a", { className: "btn btn--secondary", attrs: dlAttrs }, [
          createIcon("download"),
          el("span", { text: "ดาวน์โหลด" })
        ])
      );
    } else if (links.source === "invalid") {
      actionChildren.push(
        el("span", { className: "btn btn--disabled", attrs: { "aria-disabled": "true" }, text: "ลิงก์ไฟล์ไม่ถูกต้อง" }),
        el("span", { className: "btn btn--disabled", attrs: { "aria-disabled": "true" }, text: "ดาวน์โหลดไม่ได้" })
      );
    } else {
      actionChildren.push(
        el("span", { className: "btn btn--disabled", attrs: { "aria-disabled": "true" }, text: "ยังไม่มีไฟล์" }),
        el("span", { className: "btn btn--disabled", attrs: { "aria-disabled": "true" }, text: "ดาวน์โหลดไม่ได้" })
      );
    }

    const levelText = sheet.level || (yearObj ? yearObj.label : "");
    const semesterText = sheet.semester ? `ภาคเรียน: ${sheet.semester}` : "";
    const contributorText = sheet.contributor ? `สรุปโดย: ${sheet.contributor}` : "สรุปโดย: นามแฝง";
    const dateText = sheet.dateAdded ? `เพิ่ม ${sheet.dateAdded}` : "";

    const metaChildren = [];
    if (levelText) metaChildren.push(el("span", { text: levelText }));
    if (semesterText) metaChildren.push(el("span", { text: semesterText }));

    const creditChildren = [el("span", { text: contributorText })];
    if (dateText) creditChildren.push(el("span", { text: dateText }));

    return el(
      "article",
      { className: "sheet-card", style: { "--accent-color": accentColor } },
      [
        el("div", { className: "sheet-badges" }, badgeChildren),
        el("h3", { className: "sheet-title", text: sheet.title }),
        el("div", { className: "sheet-meta" }, metaChildren),
        sheet.description ? el("p", { className: "sheet-desc", text: sheet.description }) : null,
        el("div", { className: "sheet-credit" }, creditChildren),
        el("div", { className: "sheet-actions" }, actionChildren)
      ]
    );
  }

  /* --------------------------------------------------------------------------
   * ช่องค้นหาฝั่งเบราว์เซอร์ (ค้นหาจากข้อมูลในเว็บโดยตรง ไม่บันทึกประวัติ)
   * ค้นจาก: ชื่อชีท, ชื่อวิชา, คำอธิบายสั้นๆ และนามแฝงผู้บริจาค
   * -------------------------------------------------------------------------- */
  function createSearchSectionElement(idPrefix) {
    const inputEl = el("input", {
      id: `${idPrefix}-input`,
      className: "search-input",
      attrs: {
        type: "search",
        placeholder: "พิมพ์ชื่อชีท วิชา คำอธิบาย หรือนามแฝง",
        autocomplete: "off",
        enterkeyhint: "search"
      }
    });

    const clearBtn = el("button", {
      id: `${idPrefix}-clear`,
      className: "search-clear",
      attrs: { type: "button" },
      props: { hidden: true },
      text: "ล้าง"
    });

    const resultsEl = el("div", {
      id: `${idPrefix}-results`,
      className: "search-results",
      attrs: { "aria-live": "polite" },
      props: { hidden: true }
    });

    return el("section", { className: "search-box", attrs: { "aria-label": "ค้นหาชีทสรุป" } }, [
      el("label", { className: "search-label", attrs: { for: `${idPrefix}-input` } }, [
        createFlowerIcon(true),
        el("span", { text: "ค้นหาชีทสรุป" })
      ]),
      el("div", { className: "search-row" }, [
        el("div", { className: "search-input-wrap" }, [
          el("span", { className: "search-icon" }, [createIcon("search")]),
          inputEl
        ]),
        clearBtn
      ]),
      el("p", { className: "search-hint", text: "ค้นหาจากข้อมูลในเว็บโดยตรง ไม่บันทึกประวัติการค้นหา" }),
      resultsEl
    ]);
  }

  function bindSearchLogic(idPrefix) {
    const input = document.getElementById(`${idPrefix}-input`);
    const clearBtn = document.getElementById(`${idPrefix}-clear`);
    const results = document.getElementById(`${idPrefix}-results`);
    if (!input || !clearBtn || !results) return;

    function runSearch() {
      const rawQuery = input.value.trim();
      const query = rawQuery.toLowerCase();
      clearBtn.hidden = query.length === 0;
      clearNode(results);

      if (!query) {
        results.hidden = true;
        return;
      }

      const terms = query.split(/\s+/).filter(Boolean);
      const matched = SITE_DATA.sheets.filter((sheet) => {
        const subject = getSubjectObj(sheet.subjectId);
        const haystack = [
          sheet.title,
          subject ? subject.name : "",
          sheet.description,
          sheet.contributor
        ].join(" ").toLowerCase();
        return terms.every((t) => haystack.includes(t));
      });

      results.hidden = false;
      if (matched.length === 0) {
        results.appendChild(
          el("div", { className: "empty-state" }, [
            el("div", { className: "empty-state-title", text: "ไม่พบชีทที่ตรงกับคำค้น" }),
            el("p", { className: "empty-state-text", text: "ลองใช้คำที่สั้นลง หรือลองค้นจากชื่อวิชา นามแฝง หรือเลือกดูตามชั้นปีแทน" })
          ])
        );
        return;
      }

      const cards = matched.map((sheet) =>
        createSheetCardElement(sheet, getSubjectObj(sheet.subjectId), { showSubject: true })
      );

      results.appendChild(
        el("p", { className: "search-results-count", text: `พบ ${matched.length} ชีทที่ตรงกับ "${rawQuery}"` })
      );
      results.appendChild(createMobileTipElement());
      results.appendChild(el("div", { className: "sheet-list" }, cards));
    }

    input.addEventListener("input", runSearch);
    input.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        input.value = "";
        runSearch();
      }
    });
    clearBtn.addEventListener("click", function () {
      input.value = "";
      runSearch();
      input.focus();
    });
  }

  /* --------------------------------------------------------------------------
   * ช่อดอกไม้ในกรอบวงกลม (เปลี่ยนจาก SVG เป็นภาพจริงได้จาก data.js จุดเดียว)
   * -------------------------------------------------------------------------- */
  function renderBouquetFrame(container) {
    if (!container) return;
    clearNode(container);

    const photoUrl = SITE_DATA.config.heroImageUrl;
    if (photoUrl) {
      container.classList.add("has-photo");
      const img = el("img", {
        className: "hero-bouquet-img",
        attrs: {
          src: photoUrl,
          alt: SITE_DATA.config.heroImageAlt
        }
      });
      img.addEventListener("error", function () {
        // หากภาพโหลดไม่ได้ ให้สลับกลับเป็นช่อดอกไม้ SVG อัตโนมัติ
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

  /* --------------------------------------------------------------------------
   * ตัวเรนเดอร์แต่ละหน้า
   * -------------------------------------------------------------------------- */
  function renderHomePage() {
    document.title = `${SITE_DATA.config.siteName} — หน้าแรก`;
    const app = document.getElementById("app");
    if (!app) return;
    clearNode(app);

    const bouquetFrame = el("div", { className: "bouquet-frame", id: "hero-bouquet-frame" });
    const heroCopyChildren = [
      el("span", { className: "faculty-chip" }, [
        createFlowerIcon(true),
        el("span", { text: SITE_DATA.config.facultyBadge })
      ]),
      el("h1", { className: "hero-title", text: SITE_DATA.config.siteName }),
      el("p", { className: "hero-tagline", text: SITE_DATA.config.siteTagline })
    ];
    if (SITE_DATA.config.showDraftNotice) {
      heroCopyChildren.push(el("span", { className: "draft-pill", text: "โหมดร่างแรก: ข้อมูลตัวอย่าง" }));
    }

    const yearButtons = SITE_DATA.years.map((y) => {
      const sheetCount = getSheetCountByYear(y.year);
      const countText = sheetCount > 0 ? `${sheetCount} ชีทรวม` : "ยังไม่มีชีท";
      return el(
        "a",
        {
          className: "year-btn",
          attrs: { href: `year.html?year=${encodeURIComponent(String(y.year))}` },
          style: { "--accent-color": y.color }
        },
        [
          el("span", { className: "year-btn-title", text: y.shortLabel }),
          el("span", { className: "year-btn-count", text: countText })
        ]
      );
    });

    app.appendChild(
      el("section", { className: "hero-banner" }, [
        el("div", { className: "container hero-inner" }, [
          bouquetFrame,
          el("div", { className: "hero-copy" }, heroCopyChildren)
        ])
      ])
    );

    app.appendChild(
      el("div", { className: "container main-content" }, [
        el("div", { id: "remote-sync-slot" }, [createRemoteSyncNoteElement()]),
        el("div", { className: "section", style: { marginTop: "4px" } }, [
          createSearchSectionElement("home-search")
        ]),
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
      ])
    );

    renderBouquetFrame(bouquetFrame);
    bindSearchLogic("home-search");
  }

  function renderArchivePage() {
    document.title = `คลังสรุป — ${SITE_DATA.config.siteName}`;
    const app = document.getElementById("app");
    if (!app) return;
    clearNode(app);

    const yearCards = SITE_DATA.years.map((y) => {
      const subjectCount = getSubjectsByYear(y.year).length;
      const sheetCount = getSheetCountByYear(y.year);
      const bodyChildren = [el("h2", { className: "nav-card-title", text: y.label })];
      if (y.description) {
        bodyChildren.push(el("p", { className: "nav-card-desc", text: y.description }));
      }
      bodyChildren.push(
        el("div", { className: "nav-card-stats" }, [
          el("span", { text: `${subjectCount} วิชา` }),
          el("span", { text: "•" }),
          el("span", { text: formatSheetCountText(sheetCount) })
        ])
      );

      return el(
        "a",
        {
          className: "nav-card",
          attrs: { href: `year.html?year=${encodeURIComponent(String(y.year))}` },
          style: { "--accent-color": y.color }
        },
        [
          el("div", { className: "nav-card-body" }, bodyChildren),
          el("span", { className: "nav-card-arrow" }, [createIcon("arrowRight")])
        ]
      );
    });

    app.appendChild(
      el("div", { className: "container main-content" }, [
        el("div", { className: "page-header" }, [
          el("h1", { className: "page-header-title" }, [
            createFlowerIcon(true),
            el("span", { text: "คลังสรุปรายวิชา" })
          ]),
          el("div", { className: "page-header-meta" }, [
            el("span", { text: "เลือกชั้นปีที่ต้องการอ่าน หรือพิมพ์ค้นหาชีทด้านล่าง" })
          ])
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
      ])
    );

    bindSearchLogic("archive-search");
  }

  function renderNotFound(titleText, messageText) {
    const app = document.getElementById("app");
    if (!app) return;
    clearNode(app);
    app.appendChild(
      el("div", { className: "container main-content container--narrow" }, [
        el("div", { id: "remote-sync-slot" }, [createRemoteSyncNoteElement()]),
        el("div", { className: "empty-state" }, [
          createFlowerIcon(true),
          el("div", { className: "empty-state-title", text: titleText }),
          el("p", { className: "empty-state-text", text: messageText }),
          el("a", { className: "btn btn--primary", attrs: { href: "archive.html" }, text: "ไปหน้าคลังสรุป" })
        ])
      ])
    );
  }

  function renderYearPage() {
    const app = document.getElementById("app");
    if (!app) return;

    const params = new URLSearchParams(window.location.search);
    const yearObj = getYearObjFromParam(params.get("year"));

    if (!yearObj) {
      document.title = `ไม่พบชั้นปี — ${SITE_DATA.config.siteName}`;
      renderNotFound(
        "ไม่พบข้อมูลชั้นปีที่เลือก",
        "กรุณาเลือกชั้นปีจากหน้าคลังสรุปหรือหน้าแรกใหม่อีกครั้ง"
      );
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
      const cards = subjects.map((subj) => {
        const count = getSheetsBySubject(subj.id).length;
        const bodyChildren = [];
        if (subj.isSample) {
          bodyChildren.push(
            el("div", { className: "sheet-badges", style: { marginBottom: "6px" } }, [
              el("span", { className: "badge badge--sample", text: "ตัวอย่าง" })
            ])
          );
        }
        bodyChildren.push(
          el("h2", { className: "nav-card-title", text: subj.name }),
          el("div", { className: "nav-card-stats" }, [
            el("span", { text: formatSheetCountText(count) })
          ])
        );

        return el(
          "a",
          {
            className: "nav-card",
            attrs: { href: `subject.html?id=${encodeURIComponent(subj.id)}` },
            style: { "--accent-color": yearObj.color }
          },
          [
            el("div", { className: "nav-card-body" }, bodyChildren),
            el("span", { className: "nav-card-arrow" }, [createIcon("arrowRight")])
          ]
        );
      });
      listNode = el("div", { className: "card-grid" }, cards);
    }

    app.appendChild(
      el("div", { className: "container main-content", style: { "--accent-color": yearObj.color } }, [
        el("div", { className: "breadcrumb" }, [
          el("a", { className: "back-link", attrs: { href: "archive.html" } }, [
            createIcon("arrowLeft"),
            el("span", { text: "คลังสรุป" })
          ]),
          el("a", { className: "back-link", attrs: { href: "index.html" }, text: "หน้าแรก" })
        ]),
        el("div", { className: "page-header" }, [
          el("h1", { className: "page-header-title" }, [
            createFlowerIcon(true),
            el("span", { text: `รายวิชา${yearObj.label}` })
          ]),
          el("div", { className: "page-header-meta" }, [
            el("span", { className: "year-dot" }),
            el("span", { text: `${subjects.length} วิชา` }),
            el("span", { text: "•" }),
            el("span", { text: `ทั้งหมด ${formatSheetCountText(totalSheets)}` })
          ])
        ]),
        el("div", { id: "remote-sync-slot" }, [createRemoteSyncNoteElement()]),
        listNode
      ])
    );
  }

  function renderSubjectPage() {
    const app = document.getElementById("app");
    if (!app) return;

    const params = new URLSearchParams(window.location.search);
    const subject = getSubjectObjFromParam(params.get("id"));

    if (!subject) {
      // กรณีเปิดหน้ารายวิชาใหม่ที่เพิ่มผ่าน Apps Script ให้รอซิงก์เสร็จก่อนแจ้งไม่พบ
      if (
        SITE_DATA.config.appsScriptUrl &&
        (remoteSyncState.status === "idle" || remoteSyncState.status === "loading")
      ) {
        document.title = `กำลังโหลดรายวิชา — ${SITE_DATA.config.siteName}`;
        clearNode(app);
        app.appendChild(
          el("div", { className: "container main-content container--narrow", id: "subject-loading-state" }, [
            el("div", { id: "remote-sync-slot" }, [createRemoteSyncNoteElement()]),
            el("div", { className: "empty-state" }, [
              createFlowerIcon(true),
              el("div", { className: "empty-state-title", text: "กำลังตรวจสอบรายวิชาล่าสุด..." }),
              el("p", { className: "empty-state-text", text: "กรุณารอสักครู่ ระบบกำลังซิงก์รายวิชาที่อนุมัติแล้ว" })
            ])
          ])
        );
        return;
      }

      document.title = `ไม่พบรายวิชา — ${SITE_DATA.config.siteName}`;
      renderNotFound(
        "ไม่พบรายวิชาที่เลือก",
        "ลิงก์อาจเก่าหรือวิชานี้ถูกย้ายแล้ว กรุณาเลือกวิชาจากหน้าคลังสรุป"
      );
      return;
    }

    const yearObj = getYearObj(subject.year);
    const accentColor = yearObj ? yearObj.color : DEFAULT_ACCENT;
    const sheets = getSheetsBySubject(subject.id);
    document.title = `${subject.name} — ${SITE_DATA.config.siteName}`;
    clearNode(app);

    const groupOrder = ["กลางภาค", "ปลายภาค", "อื่นๆ"];
    const groups = new Map([
      ["กลางภาค", []],
      ["ปลายภาค", []],
      ["อื่นๆ", []]
    ]);
    sheets.forEach((sh) => {
      groups.get(normalizeExamPeriod(sh.examPeriod)).push(sh);
    });

    const backYearHref = yearObj ? `year.html?year=${encodeURIComponent(String(yearObj.year))}` : "archive.html";
    const backYearText = yearObj ? `รายวิชา${yearObj.shortLabel}` : "คลังสรุป";
    const bodyChildren = [];

    if (sheets.length === 0) {
      const emptyBtnText = yearObj ? `กลับรายวิชา${yearObj.label}` : "กลับหน้าคลังสรุป";
      bodyChildren.push(
        el("div", { className: "empty-state" }, [
          createFlowerIcon(true),
          el("div", { className: "empty-state-title", text: "ยังไม่มีชีทในวิชานี้" }),
          el("p", { className: "empty-state-text", text: "เมื่อมีเพื่อนๆ บริจาคสรุปเข้ามา จะแสดงรายการให้อ่านและดาวน์โหลดที่นี่" }),
          el("a", { className: "btn btn--primary", attrs: { href: backYearHref }, text: emptyBtnText })
        ])
      );
    } else {
      bodyChildren.push(createMobileTipElement());
      groupOrder.forEach((groupName) => {
        const groupSheets = groups.get(groupName);
        if (!groupSheets || groupSheets.length === 0) return;
        const cards = groupSheets.map((sh) => createSheetCardElement(sh, subject, { showSubject: false }));
        bodyChildren.push(
          el("section", { className: "exam-group", attrs: { "aria-label": `ช่วงสอบ${groupName}` } }, [
            el("h2", { className: "exam-group-title" }, [
              createFlowerIcon(true),
              el("span", { text: groupName }),
              el("span", { className: "badge badge--period", text: `${groupSheets.length} ชีท` })
            ]),
            el("div", { className: "sheet-list" }, cards)
          ])
        );
      });
    }

    const headerChildren = [];
    if (subject.isSample) {
      headerChildren.push(
        el("div", { className: "sheet-badges", style: { marginBottom: "8px" } }, [
          el("span", { className: "badge badge--sample", text: "รายวิชาตัวอย่าง" })
        ])
      );
    }

    const metaChildren = [el("span", { className: "year-dot" })];
    if (yearObj) {
      metaChildren.push(el("span", { text: yearObj.label }), el("span", { text: "•" }));
    }
    metaChildren.push(el("span", { text: `ทั้งหมด ${formatSheetCountText(sheets.length)}` }));

    headerChildren.push(
      el("h1", { className: "page-header-title" }, [
        createFlowerIcon(true),
        el("span", { text: subject.name })
      ]),
      el("div", { className: "page-header-meta" }, metaChildren)
    );

    const containerChildren = [
      el("div", { className: "breadcrumb" }, [
        el("a", { className: "back-link", attrs: { href: backYearHref } }, [
          createIcon("arrowLeft"),
          el("span", { text: backYearText })
        ]),
        el("a", { className: "back-link", attrs: { href: "index.html" }, text: "หน้าแรก" })
      ]),
      el("div", { className: "page-header" }, headerChildren),
      el("div", { id: "remote-sync-slot" }, [createRemoteSyncNoteElement()])
    ].concat(bodyChildren);

    app.appendChild(
      el("div", { className: "container container--narrow main-content", style: { "--accent-color": accentColor } }, containerChildren)
    );
  }

  function renderSubmitPage() {
    document.title = `ส่ง/ลบสรุป — ${SITE_DATA.config.siteName}`;
    const app = document.getElementById("app");
    if (!app) return;
    clearNode(app);

    const appsScriptUrl = SITE_DATA.config.appsScriptUrl;
    const maxMB = SITE_DATA.config.maxUploadSizeMB;
    const maxBytes = maxMB * 1024 * 1024;
    const reportUrl = SITE_DATA.config.reportFormUrl;

    const subjectSelect = el("select", {
      className: "form-control",
      id: "up-subject",
      attrs: { name: "subjectId", required: true }
    });

    const newSubjectYearSelect = el("select", {
      className: "form-control",
      id: "up-new-subject-year",
      attrs: { name: "subjectYear" }
    }, [
      el("option", { attrs: { value: "" }, text: "— เลือกชั้นปี —" })
    ]);
    SITE_DATA.years.forEach((y) => {
      newSubjectYearSelect.appendChild(
        el("option", { attrs: { value: String(y.year) }, text: y.label })
      );
    });

    const newSubjectNameInput = el("input", {
      className: "form-control",
      id: "up-new-subject-name",
      attrs: {
        type: "text",
        name: "subjectName",
        maxlength: String(MAX_SUBJECT_NAME_LEN),
        placeholder: "เช่น การบัญชีต้นทุน 1 หรือ ACCT 201 ..."
      }
    });

    const newSubjectDupHint = el("p", {
      className: "form-hint",
      id: "up-new-subject-dup",
      attrs: { hidden: true },
      style: {
        display: "none",
        margin: "8px 0 0",
        padding: "8px 12px",
        backgroundColor: "#FFFFFF",
        border: "1px solid #C8A5D8",
        borderRadius: "10px",
        color: "#6B427E",
        lineHeight: "1.5"
      }
    });

    const newSubjectWrap = el("div", {
      id: "up-new-subject-wrap",
      attrs: { hidden: true },
      style: {
        display: "none",
        margin: "4px 0 16px",
        padding: "14px 16px",
        backgroundColor: "#FAF5FC",
        border: "1px solid #DFCCE8",
        borderRadius: "16px",
        boxSizing: "border-box"
      }
    }, [
      el("div", { className: "form-row-2" }, [
        el("div", { className: "form-field" }, [
          el("label", { className: "form-label", attrs: { for: "up-new-subject-year" } }, [
            el("span", { text: "ชั้นปีของรายวิชาใหม่" }),
            el("span", { className: "form-required", text: "*" })
          ]),
          newSubjectYearSelect
        ]),
        el("div", { className: "form-field" }, [
          el("label", { className: "form-label", attrs: { for: "up-new-subject-name" } }, [
            el("span", { text: "ชื่อรายวิชาใหม่" }),
            el("span", { className: "form-required", text: "*" })
          ]),
          newSubjectNameInput
        ])
      ]),
      el("p", {
        className: "form-hint",
        style: {
          margin: "10px 0 0",
          paddingTop: "10px",
          borderTop: "1px dashed #DFCCE8",
          lineHeight: "1.6",
          overflowWrap: "break-word"
        },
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
      if (!Number.isInteger(yNum) || !SITE_DATA.seenYears.has(yNum) || !cleanName) {
        newSubjectDupHint.hidden = true;
        newSubjectDupHint.style.display = "none";
        newSubjectDupHint.textContent = "";
        return;
      }
      const existing = findSubjectByYearAndName(yNum, cleanName);
      if (existing) {
        const yObj = getYearObj(yNum);
        const yLabel = yObj ? yObj.label : `ชั้นปีที่ ${yNum}`;
        newSubjectDupHint.textContent = `พบรายวิชา "${existing.name}" ใน${yLabel}อยู่แล้ว เมื่อส่งระบบจะจัดเข้าวิชานี้ให้อัตโนมัติ`;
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
      subjectSelect.appendChild(
        el("option", { attrs: { value: "" }, text: "— เลือกรายวิชา —" })
      );

      SITE_DATA.years.forEach((y) => {
        const yearSubjects = getSubjectsByYear(y.year);
        if (yearSubjects.length === 0) return;
        const optgroup = el("optgroup", { attrs: { label: y.label } });
        yearSubjects.forEach((s) => {
          optgroup.appendChild(
            el("option", {
              attrs: { value: s.id },
              text: s.isSample ? `${s.name} [ตัวอย่าง]` : s.name
            })
          );
        });
        subjectSelect.appendChild(optgroup);
      });

      const newGroup = el("optgroup", { attrs: { label: "ไม่พบรายวิชาที่ต้องการ?" } }, [
        el("option", {
          attrs: { value: NEW_SUBJECT_OPTION_VALUE },
          text: "+ เพิ่มรายวิชาใหม่ (ไม่มีในรายการ)"
        })
      ]);
      subjectSelect.appendChild(newGroup);

      if (prevValue === NEW_SUBJECT_OPTION_VALUE || (prevValue && SITE_DATA.subjectMap.has(prevValue))) {
        subjectSelect.value = prevValue;
      } else {
        subjectSelect.value = "";
      }
      updateNewSubjectUI();
    }

    populateSubjectSelect();
    refreshSubmitSubjectsFn = populateSubjectSelect;

    subjectSelect.addEventListener("change", updateNewSubjectUI);
    newSubjectYearSelect.addEventListener("change", updateNewSubjectDupHint);
    newSubjectNameInput.addEventListener("input", updateNewSubjectDupHint);

    const hpInput = el("input", {
      id: "up-website",
      attrs: { type: "text", name: "website", tabindex: "-1", autocomplete: "off" }
    });
    const titleInput = el("input", {
      className: "form-control",
      id: "up-title",
      attrs: {
        type: "text",
        name: "title",
        maxlength: "200",
        required: true,
        placeholder: "เช่น สรุปสมการบัญชีและเดบิต-เครดิต"
      }
    });
    const semesterInput = el("input", {
      className: "form-control",
      id: "up-semester",
      attrs: {
        type: "text",
        name: "semester",
        maxlength: "30",
        required: true,
        placeholder: "เช่น 1/2569 หรือ 2/2569"
      }
    });
    const examPeriodSelect = el("select", {
      className: "form-control",
      id: "up-exam-period",
      attrs: { name: "examPeriod", required: true }
    }, [
      el("option", { attrs: { value: "กลางภาค" }, text: "กลางภาค" }),
      el("option", { attrs: { value: "ปลายภาค" }, text: "ปลายภาค" }),
      el("option", { attrs: { value: "อื่นๆ" }, text: "อื่นๆ" })
    ]);
    const contributorInput = el("input", {
      className: "form-control",
      id: "up-contributor",
      attrs: {
        type: "text",
        name: "contributor",
        maxlength: "80",
        required: true,
        placeholder: "นามแฝงเท่านั้น (ห้ามใส่ชื่อจริง/เบอร์โทร)"
      }
    });
    const descInput = el("textarea", {
      className: "form-control",
      id: "up-desc",
      attrs: {
        name: "description",
        maxlength: "500",
        placeholder: "อธิบายสั้นๆ ว่าครอบคลุมบทไหน หรือเหมาะสำหรับอ่านเตรียมสอบอย่างไร"
      }
    });
    const fileInput = el("input", {
      className: "form-control form-file-input",
      id: "up-file",
      attrs: {
        type: "file",
        name: "pdfFile",
        accept: "application/pdf,.pdf",
        required: true,
        "aria-describedby": "up-file-hint"
      }
    });
    const fileMetaBox = el("div", {
      className: "form-file-meta",
      id: "up-file-meta",
      attrs: { hidden: true }
    });
    const consentInput = el("input", {
      id: "up-consent",
      attrs: { type: "checkbox", name: "consent", required: true }
    });
    const statusBox = el("div", {
      className: "form-status",
      id: "up-status",
      attrs: { role: "status", "aria-live": "polite", hidden: true }
    });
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

    const uploadForm = el("form", {
      className: "upload-form",
      id: "pdf-upload-form",
      attrs: { novalidate: true }
    }, [
      el("div", { className: "hp-field", attrs: { "aria-hidden": "true" } }, [
        el("label", { attrs: { for: "up-website" }, text: "อย่ากรอกช่องนี้" }),
        hpInput
      ]),
      el("div", { className: "form-field" }, [
        el("label", { className: "form-label", attrs: { for: "up-title" } }, [
          el("span", { text: "ชื่อชีทสรุป" }),
          el("span", { className: "form-required", text: "*" })
        ]),
        titleInput
      ]),
      el("div", { className: "form-row-2" }, [
        el("div", { className: "form-field" }, [
          el("label", { className: "form-label", attrs: { for: "up-subject" } }, [
            el("span", { text: "รายวิชา" }),
            el("span", { className: "form-required", text: "*" })
          ]),
          subjectSelect,
          el("p", {
            className: "form-hint",
            text: "หากไม่มีในรายการ เลือก \"+ เพิ่มรายวิชาใหม่\" ด้านล่างสุด"
          })
        ]),
        el("div", { className: "form-field" }, [
          el("label", { className: "form-label", attrs: { for: "up-semester" } }, [
            el("span", { text: "ภาคเรียน" }),
            el("span", { className: "form-required", text: "*" })
          ]),
          semesterInput
        ])
      ]),
      newSubjectWrap,
      el("div", { className: "form-row-2" }, [
        el("div", { className: "form-field" }, [
          el("label", { className: "form-label", attrs: { for: "up-exam-period" } }, [
            el("span", { text: "ช่วงสอบ" }),
            el("span", { className: "form-required", text: "*" })
          ]),
          examPeriodSelect
        ]),
        el("div", { className: "form-field" }, [
          el("label", { className: "form-label", attrs: { for: "up-contributor" } }, [
            el("span", { text: "นามแฝงผู้บริจาค" }),
            el("span", { className: "form-required", text: "*" })
          ]),
          contributorInput
        ])
      ]),
      el("div", { className: "form-field" }, [
        el("label", { className: "form-label", attrs: { for: "up-desc" }, text: "คำอธิบายเนื้อหาโดยย่อ (ไม่บังคับ)" }),
        descInput
      ]),
      el("div", { className: "form-field" }, [
        el("label", { className: "form-label", attrs: { for: "up-file" } }, [
          el("span", { text: "ไฟล์สรุป (.pdf)" }),
          el("span", { className: "form-required", text: "*" })
        ]),
        fileInput,
        el("p", {
          className: "form-hint",
          id: "up-file-hint",
          text: `รองรับเฉพาะไฟล์ PDF ขนาดไม่เกิน ${maxMB} MB และโปรดลบชื่อจริงใน metadata ของไฟล์ก่อนส่ง`
        }),
        fileMetaBox
      ]),
      el("label", { className: "form-checkbox-row", attrs: { for: "up-consent" } }, [
        consentInput,
        el("span", {
          text: "ฉันยืนยันว่าชีทนี้ทำขึ้นเอง ไม่ใช่สไลด์อาจารย์/ชีทติว/หนังสือสแกน ไม่มีชื่อจริงหรือข้อมูลส่วนบุคคลในไฟล์ และยินยอมให้ผู้ดูแลตรวจสอบก่อนขึ้นเว็บ (ผู้ใช้ไม่สามารถลบไฟล์เองได้ หากต้องการแก้ไขหรือขอลบจะแจ้งผ่านฟอร์มด้านล่าง)"
        })
      ]),
      statusBox,
      submitBtn
    ]);

    uploadForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (!appsScriptUrl) {
        showStatus("info", "ยังไม่ได้เชื่อมต่อ URL ของ Google Apps Script — กรุณาติดตั้ง apps-script/Code.gs และใส่ appsScriptUrl ในไฟล์ data.js หรือส่งผ่าน Google Form ด้านล่างแทน");
        return;
      }

      if (hpInput.value.trim() !== "") {
        showStatus("error", "ปฏิเสธคำขอที่ไม่ถูกต้อง");
        return;
      }

      const title = titleInput.value.trim();
      const rawSubjectValue = subjectSelect.value.trim();
      const semester = semesterInput.value.trim();
      const examPeriod = normalizeExamPeriod(examPeriodSelect.value);
      const contributor = contributorInput.value.trim();
      const description = descInput.value.trim();
      const file = fileInput.files && fileInput.files[0];

      if (!title) {
        showStatus("error", "กรุณากรอกชื่อชีทสรุป");
        titleInput.focus();
        return;
      }

      let sendIsNewSubject = false;
      let sendSubjectId = "";
      let sendSubjectName = "";
      let sendSubjectYear = null;
      let levelText = "";

      if (rawSubjectValue === NEW_SUBJECT_OPTION_VALUE) {
        const rawYear = newSubjectYearSelect.value.trim();
        const yNum = rawYear ? Number(rawYear) : NaN;
        if (!Number.isInteger(yNum) || !SITE_DATA.seenYears.has(yNum)) {
          showStatus("error", "กรุณาเลือกชั้นปีของรายวิชาใหม่");
          newSubjectYearSelect.focus();
          return;
        }
        const cleanNewName = newSubjectNameInput.value.trim().replace(/\s+/g, " ");
        if (!cleanNewName) {
          showStatus("error", "กรุณากรอกชื่อรายวิชาใหม่");
          newSubjectNameInput.focus();
          return;
        }
        if (cleanNewName.length > MAX_SUBJECT_NAME_LEN) {
          showStatus("error", `ชื่อรายวิชาใหม่ต้องไม่เกิน ${MAX_SUBJECT_NAME_LEN} ตัวอักษร`);
          newSubjectNameInput.focus();
          return;
        }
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
          sendSubjectId = "";
          sendSubjectName = cleanNewName;
          sendSubjectYear = yNum;
        }
      } else {
        const subjectObj = getSubjectObj(rawSubjectValue);
        if (!subjectObj) {
          showStatus("error", "กรุณาเลือกรายวิชาจากรายการ หรือเลือก \"+ เพิ่มรายวิชาใหม่\"");
          subjectSelect.focus();
          return;
        }
        const yearObj = getYearObj(subjectObj.year);
        levelText = yearObj ? yearObj.label : `ชั้นปีที่ ${subjectObj.year}`;
        sendIsNewSubject = false;
        sendSubjectId = subjectObj.id;
        sendSubjectName = subjectObj.name;
        sendSubjectYear = subjectObj.year;
      }

      if (!semester) {
        showStatus("error", "กรุณากรอกภาคเรียน (เช่น 1/2569)");
        semesterInput.focus();
        return;
      }
      if (!contributor) {
        showStatus("error", "กรุณากรอกนามแฝงผู้บริจาค");
        contributorInput.focus();
        return;
      }
      if (!file) {
        showStatus("error", "กรุณาเลือกไฟล์ PDF ที่ต้องการอัปโหลด");
        fileInput.focus();
        return;
      }
      if (!/\.pdf$/i.test(file.name)) {
        showStatus("error", "รองรับเฉพาะไฟล์ PDF (.pdf) เท่านั้น");
        return;
      }
      if (file.type && file.type.toLowerCase() !== "application/pdf" && file.type.toLowerCase() !== "application/octet-stream") {
        showStatus("error", "ชนิดไฟล์ไม่ถูกต้อง กรุณาเลือกไฟล์ PDF เท่านั้น");
        return;
      }
      if (file.size === 0 || file.size > maxBytes) {
        showStatus("error", `ขนาดไฟล์ต้องมากกว่า 0 และไม่เกิน ${maxMB} MB`);
        return;
      }
      if (!consentInput.checked) {
        showStatus("error", "กรุณาติ๊กยืนยันข้อตกลงลิขสิทธิ์และความเป็นส่วนตัวก่อนส่ง");
        consentInput.focus();
        return;
      }

      submitBtn.disabled = true;
      submitBtn.setAttribute("aria-busy", "true");
      showStatus("info", "กำลังตรวจสอบไฟล์ PDF และอัปโหลดเข้าระบบรออนุมัติ กรุณาอย่าปิดหน้านี้...");

      try {
        const isRealPdf = await verifyPdfHeader(file);
        if (!isRealPdf) {
          throw new Error("ไฟล์ที่เลือกไม่ใช่ไฟล์ PDF ที่ถูกต้อง (ไม่พบหัวไฟล์ %PDF-)");
        }

        const fileBase64 = await readFileAsBase64(file);
        const payload = {
          action: "upload",
          website: hpInput.value.trim(),
          title: title,
          isNewSubject: sendIsNewSubject,
          subjectId: sendSubjectId,
          subjectName: sendSubjectName,
          subjectYear: sendSubjectYear,
          level: levelText,
          semester: semester,
          examPeriod: examPeriod,
          description: description,
          contributor: contributor,
          fileName: file.name,
          mimeType: file.type || "application/pdf",
          fileBase64: fileBase64,
          consent: true
        };

        // ใช้ text/plain เพื่อหลีกเลี่ยง CORS preflight (OPTIONS) กับ Google Apps Script Web App
        const response = await fetch(appsScriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(payload)
        });

        let result = null;
        try {
          result = await response.json();
        } catch (_parseErr) {
          throw new Error("ไม่สามารถอ่านผลตอบกลับจากระบบได้ กรุณาลองใหม่อีกครั้งหรือส่งผ่าน Google Form");
        }

        if (!response.ok || !result || result.ok !== true) {
          throw new Error((result && result.error) || "อัปโหลดไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
        }

        uploadForm.reset();
        updateNewSubjectUI();
        fileMetaBox.hidden = true;
        fileMetaBox.textContent = "";
        fileMetaBox.className = "form-file-meta";
        const refIdText = result.id ? ` (รหัสอ้างอิง: ${result.id})` : "";
        showStatus(
          "success",
          `${result.message || "อัปโหลดสำเร็จ! อยู่ในสถานะรออนุมัติโดยผู้ดูแล"}${refIdText}`
        );
      } catch (err) {
        showStatus(
          "error",
          (err && err.message) || "เกิดข้อผิดพลาดระหว่างอัปโหลด กรุณาลองใหม่อีกครั้งหรือใช้ Google Form ด้านล่าง"
        );
      } finally {
        submitBtn.disabled = false;
        submitBtn.removeAttribute("aria-busy");
      }
    });

    const uploadCardChildren = [
      el("h2", {}, [
        createFlowerIcon(true),
        el("span", { text: "ฟอร์มอัปโหลดไฟล์ PDF โดยตรง (รออนุมัติก่อนขึ้นเว็บ)" })
      ])
    ];
    if (SITE_DATA.config.uploadModeNote) {
      uploadCardChildren.push(el("div", { className: "upload-policy-note", text: SITE_DATA.config.uploadModeNote }));
    }
    if (!appsScriptUrl) {
      uploadCardChildren.push(
        el("div", { className: "placeholder-box", style: { marginTop: "12px" } }, [
          "[ยังไม่เชื่อมต่อระบบอัปโหลด — รอติดตั้ง Google Apps Script]",
          el("br"),
          el("span", {
            style: { fontWeight: "400", fontSize: "0.84rem" },
            text: "ติดตั้ง apps-script/Code.gs บนบัญชี foaccweb แล้ววาง URL /exec ที่ appsScriptUrl ในไฟล์ data.js (ดูขั้นตอนใน README.md)"
          })
        ])
      );
    }
    uploadCardChildren.push(uploadForm);

    const reportControl = reportUrl
      ? el(
          "a",
          {
            className: "btn btn--secondary btn--full",
            attrs: { href: reportUrl, target: "_blank", rel: "noopener noreferrer" }
          },
          [createIcon("read"), el("span", { text: "เปิดแบบฟอร์มแจ้งแก้ไข/ขอลบ (Google Form)" })]
        )
      : el("div", { className: "placeholder-box" }, [
          "[ลิงก์ Google Form แจ้งแก้ไข/ขอลบ — รอยืนยัน]",
          el("br"),
          el("span", {
            style: { fontWeight: "400", fontSize: "0.84rem" },
            text: "เพิ่ม URL ได้ที่ reportFormUrl ในไฟล์ data.js"
          })
        ]);

    const pStyle = { marginBottom: "12px", color: "var(--color-muted)", fontSize: "0.94rem" };

    app.appendChild(
      el("div", { className: "container container--narrow main-content" }, [
        el("div", { className: "page-header", style: { "--accent-color": "#B567AC" } }, [
          el("h1", { className: "page-header-title" }, [
            createFlowerIcon(true),
            el("span", { text: "ขอหรือส่งสรุปวิชา" })
          ]),
          el("div", { className: "page-header-meta" }, [
            el("span", { text: "อัปโหลด PDF เข้าคิวรออนุมัติ หรือส่งผ่าน Google Form" })
          ])
        ]),
        el("div", { id: "remote-sync-slot" }, [createRemoteSyncNoteElement()]),
        el("section", { className: "info-card info-card--accent" }, [
          el("h2", {}, [
            createFlowerIcon(true),
            el("span", { text: "ข้อตกลงและเกณฑ์ลิขสิทธิ์" })
          ]),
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
          el("h2", {}, [
            createFlowerIcon(true),
            el("span", { text: "แจ้งแก้ไขหรือขอลบชีท" })
          ]),
          el("p", { style: pStyle, text: "เนื่องจากผู้ใช้ไม่สามารถลบหรือแก้ไขไฟล์เองได้ กรุณาแจ้งผ่านฟอร์มนี้เพื่อให้ผู้ดูแลตรวจสอบเรื่องข้อผิดพลาด ลิขสิทธิ์ หรือข้อมูลส่วนบุคคล" }),
          reportControl
        ])
      ])
    );
  }

  function renderAboutPage() {
    document.title = `เกี่ยวกับ — ${SITE_DATA.config.siteName}`;
    const app = document.getElementById("app");
    if (!app) return;
    clearNode(app);

    app.appendChild(
      el("div", { className: "container container--narrow main-content" }, [
        el("div", { className: "page-header", style: { "--accent-color": "#A378B5" } }, [
          el("h1", { className: "page-header-title" }, [
            createFlowerIcon(true),
            el("span", { text: "เกี่ยวกับเว็บไซต์นี้" })
          ]),
          el("div", { className: "page-header-meta" }, [
            el("span", { text: "วัตถุประสงค์และข้อมูลผู้ดูแลฉบับชั่วคราว" })
          ])
        ]),
        el("section", { className: "info-card info-card--accent" }, [
          el("h2", {}, [
            createFlowerIcon(true),
            el("span", { text: "แนวคิดของเว็บ" })
          ]),
          el("ul", { className: "check-list" }, [
            el("li", { text: "เป็นเว็บรวมสรุปรายวิชาจากการบริจาคของเพื่อนๆ เพื่อให้เปิดอ่านและดาวน์โหลดได้ทันทีบนมือถือโดยไม่ต้องสมัครสมาชิก" }),
            el("li", { text: "ไม่มีระบบกดใจ คะแนน รีวิว จัดอันดับ ยอดดาวน์โหลด คอมเมนต์ แชต การจ่ายเงิน หรือโฆษณา" }),
            el("li", { text: "แสดงเครดิตผู้บริจาคด้วยนามแฝงเท่านั้น" }),
            el("li", { text: "ชีทที่เผยแพร่เป็นสรุปที่เพื่อนๆ บริจาค อาจมีข้อผิดพลาด โปรดตรวจสอบกับเอกสารการเรียนอีกครั้ง" })
          ])
        ]),
        el("section", { className: "info-card" }, [
          el("h2", {}, [
            createFlowerIcon(true),
            el("span", { text: "ข้อมูลผู้ดูแล" })
          ]),
          el("div", { className: "about-detail-row" }, [
            el("div", { className: "about-label", text: "ทีม/ผู้ดูแล" }),
            el("p", { text: SITE_DATA.config.maintainerName })
          ]),
          el("div", { className: "about-detail-row" }, [
            el("div", { className: "about-label", text: "ช่องทางติดต่อเพิ่มเติม" }),
            el("p", { text: SITE_DATA.config.extraContact })
          ]),
          el("div", { className: "about-detail-row" }, [
            el("div", { className: "about-label", text: "แจ้งแก้ไข / ขอลบชีท หรือส่งสรุป" }),
            el("p", {}, [
              el("a", { attrs: { href: "submit.html" }, text: "ไปหน้าส่ง/ลบสรุปและแจ้งแก้ไข" })
            ])
          ])
        ])
      ])
    );
  }

  /* --------------------------------------------------------------------------
   * เริ่มทำงานเมื่อโหลดหน้าเสร็จ
   * -------------------------------------------------------------------------- */
  document.addEventListener("DOMContentLoaded", function () {
    const app = document.getElementById("app");
    try {
      SITE_DATA = loadAndValidateData();
      if (!SITE_DATA) {
        if (app) {
          clearNode(app);
          app.appendChild(
            createDataErrorElement(
              "โหลดข้อมูลจาก data.js ไม่สำเร็จ",
              "กรุณาตรวจสอบว่าไฟล์ data.js อยู่ในโฟลเดอร์เดียวกัน และไม่มีเครื่องหมายลูกน้ำ ( , ) หรือเครื่องหมายคำพูด ( \" ) หายไป"
            )
          );
        }
        return;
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

      if (
        SITE_DATA.config.appsScriptUrl &&
        (page === "home" || page === "archive" || page === "year" || page === "subject" || page === "submit")
      ) {
        syncApprovedSheetsFromAppsScript(page);
      }
    } catch (err) {
      console.error("เกิดข้อผิดพลาดระหว่างแสดงผลหน้าเว็บ:", err);
      if (app) {
        clearNode(app);
        app.appendChild(
          createDataErrorElement(
            "แสดงผลหน้าเว็บไม่สำเร็จ",
            "กรุณาลองรีเฟรชหน้าใหม่อีกครั้ง หรือตรวจสอบความถูกต้องของไฟล์ data.js"
          )
        );
      }
    }
  });
})();