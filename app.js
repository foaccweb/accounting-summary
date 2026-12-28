/* ============================================================================
 * โค้ดทำงานหลักของเว็บไซต์ (app.js)
 * ----------------------------------------------------------------------------
 * - HTML, CSS, JavaScript ธรรมดา ไม่ใช้เฟรมเวิร์ก ไม่ต้อง build
 * - ประกอบลิงก์ Google Drive อ่าน/ดาวน์โหลดจาก driveFileId ค่าเดียว
 * - สลับช่อดอกไม้ SVG -> ภาพจริงได้จาก SITE_CONFIG.heroImageUrl จุดเดียว
 * - ค้นหาฝั่งเบราว์เซอร์จาก data.js เท่านั้น (ไม่เก็บประวัติ ไม่ใช้ฐานข้อมูล)
 * ============================================================================ */

(function () {
  "use strict";

  /* --------------------------------------------------------------------------
   * ลายไอคอนและภาพดอกไม้ SVG วาดเอง (ใช้สีตามใบงาน)
   * -------------------------------------------------------------------------- */
  const FLOWER_ICON_SVG = `
    <svg class="flower-icon" viewBox="0 0 28 28" aria-hidden="true">
      <g transform="translate(14,14)">
        <ellipse rx="4.5" ry="7.2" transform="rotate(0) translate(0,-5.8)" fill="#D28BB5"/>
        <ellipse rx="4.5" ry="7.2" transform="rotate(72) translate(0,-5.8)" fill="#DEA6D5"/>
        <ellipse rx="4.5" ry="7.2" transform="rotate(144) translate(0,-5.8)" fill="#C5A6C7"/>
        <ellipse rx="4.5" ry="7.2" transform="rotate(216) translate(0,-5.8)" fill="#A378B5"/>
        <ellipse rx="4.5" ry="7.2" transform="rotate(288) translate(0,-5.8)" fill="#B567AC"/>
        <circle r="3.8" fill="#FFF7FA" stroke="#766092" stroke-width="1"/>
        <circle r="1.7" fill="#F2C86B"/>
      </g>
    </svg>`;

  const FLORAL_DIVIDER_SVG = `
    <svg viewBox="0 0 240 28" aria-hidden="true">
      <path d="M12,14 Q55,14 96,14 M144,14 Q185,14 228,14" stroke="#C5A6C7" stroke-width="1.6" stroke-linecap="round"/>
      <ellipse cx="78" cy="14" rx="7" ry="3.2" transform="rotate(-18 78 14)" fill="#C5A6C7" opacity="0.75"/>
      <ellipse cx="162" cy="14" rx="7" ry="3.2" transform="rotate(18 162 14)" fill="#C5A6C7" opacity="0.75"/>
      <circle cx="96" cy="14" r="3" fill="#DEA6D5"/>
      <circle cx="144" cy="14" r="3" fill="#DEA6D5"/>
      <g transform="translate(120,14)">
        <ellipse rx="3.5" ry="6" transform="rotate(0) translate(0,-5)" fill="#B567AC"/>
        <ellipse rx="3.5" ry="6" transform="rotate(72) translate(0,-5)" fill="#D28BB5"/>
        <ellipse rx="3.5" ry="6" transform="rotate(144) translate(0,-5)" fill="#DEA6D5"/>
        <ellipse rx="3.5" ry="6" transform="rotate(216) translate(0,-5)" fill="#C5A6C7"/>
        <ellipse rx="3.5" ry="6" transform="rotate(288) translate(0,-5)" fill="#A378B5"/>
        <circle r="3" fill="#FFFFFF"/>
        <circle r="1.4" fill="#F2C86B"/>
      </g>
    </svg>`;

  const BOUQUET_SVG = `
    <svg class="hero-bouquet-svg" viewBox="0 0 220 220" role="img" aria-label="ภาพประกอบช่อดอกไม้โทนม่วง">
      <defs>
        <radialGradient id="bouquetBg" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stop-color="#FFFFFF"/>
          <stop offset="100%" stop-color="#F6EDF9"/>
        </radialGradient>
      </defs>
      <circle cx="110" cy="110" r="106" fill="url(#bouquetBg)"/>

      <!-- ใบไม้รองหลังโทนม่วง-เขียวหม่น -->
      <g opacity="0.88">
        <path d="M110,142 C82,126 52,102 44,72 C68,72 90,88 110,142 Z" fill="#9BB5AA"/>
        <path d="M110,142 C138,126 168,102 176,72 C152,72 130,88 110,142 Z" fill="#9BB5AA"/>
        <path d="M110,136 C96,104 92,66 110,34 C128,66 124,104 110,136 Z" fill="#8BA89E"/>
        <path d="M104,142 C72,138 44,126 36,104 C56,100 84,114 104,142 Z" fill="#A9C1B7"/>
        <path d="M116,142 C148,138 176,126 184,104 C164,100 136,114 116,142 Z" fill="#A9C1B7"/>
      </g>

      <!-- ก้านดอกไม้ -->
      <g stroke="#6C8C80" stroke-width="3.2" stroke-linecap="round" fill="none">
        <path d="M110,176 C106,148 92,124 72,96"/>
        <path d="M110,176 C109,146 106,118 110,76"/>
        <path d="M110,176 C114,148 128,124 148,96"/>
        <path d="M110,176 C100,154 78,136 58,120"/>
        <path d="M110,176 C120,154 142,136 162,120"/>
      </g>

      <!-- กระดาษห่อช่อดอกไม้ -->
      <path d="M74,126 L110,192 L146,126 L128,120 L110,138 L92,120 Z" fill="#E7D3EE" stroke="#A378B5" stroke-width="2" stroke-linejoin="round"/>
      <path d="M84,129 L110,188 L136,129" fill="none" stroke="#C5A6C7" stroke-width="1.5"/>

      <!-- ดอกไม้ด้านซ้าย -->
      <g transform="translate(68,94)">
        <ellipse rx="10" ry="15" transform="rotate(0) translate(0,-12)" fill="#DEA6D5"/>
        <ellipse rx="10" ry="15" transform="rotate(72) translate(0,-12)" fill="#DEA6D5"/>
        <ellipse rx="10" ry="15" transform="rotate(144) translate(0,-12)" fill="#C5A6C7"/>
        <ellipse rx="10" ry="15" transform="rotate(216) translate(0,-12)" fill="#C5A6C7"/>
        <ellipse rx="10" ry="15" transform="rotate(288) translate(0,-12)" fill="#DEA6D5"/>
        <circle r="7.5" fill="#FFF7FA"/>
        <circle r="4" fill="#F2C86B"/>
      </g>

      <!-- ดอกไม้ด้านขวา -->
      <g transform="translate(152,94)">
        <ellipse rx="10" ry="15" transform="rotate(18) translate(0,-12)" fill="#D28BB5"/>
        <ellipse rx="10" ry="15" transform="rotate(90) translate(0,-12)" fill="#DEA6D5"/>
        <ellipse rx="10" ry="15" transform="rotate(162) translate(0,-12)" fill="#D28BB5"/>
        <ellipse rx="10" ry="15" transform="rotate(234) translate(0,-12)" fill="#C5A6C7"/>
        <ellipse rx="10" ry="15" transform="rotate(306) translate(0,-12)" fill="#DEA6D5"/>
        <circle r="7.5" fill="#FFF7FA"/>
        <circle r="4" fill="#F2C86B"/>
      </g>

      <!-- ดอกไม้กลางด้านบน -->
      <g transform="translate(110,64)">
        <ellipse rx="11" ry="16" transform="rotate(0) translate(0,-13)" fill="#A378B5"/>
        <ellipse rx="11" ry="16" transform="rotate(60) translate(0,-13)" fill="#B567AC"/>
        <ellipse rx="11" ry="16" transform="rotate(120) translate(0,-13)" fill="#A378B5"/>
        <ellipse rx="11" ry="16" transform="rotate(180) translate(0,-13)" fill="#C5A6C7"/>
        <ellipse rx="11" ry="16" transform="rotate(240) translate(0,-13)" fill="#B567AC"/>
        <ellipse rx="11" ry="16" transform="rotate(300) translate(0,-13)" fill="#C5A6C7"/>
        <circle r="8.2" fill="#FFF7FA"/>
        <circle r="4.5" fill="#F2C86B"/>
      </g>

      <!-- ดอกไม้เด่นตรงกลาง -->
      <g transform="translate(110,104)">
        <ellipse rx="12" ry="18" transform="rotate(36) translate(0,-14)" fill="#766092"/>
        <ellipse rx="12" ry="18" transform="rotate(108) translate(0,-14)" fill="#B567AC"/>
        <ellipse rx="12" ry="18" transform="rotate(180) translate(0,-14)" fill="#D28BB5"/>
        <ellipse rx="12" ry="18" transform="rotate(252) translate(0,-14)" fill="#A378B5"/>
        <ellipse rx="12" ry="18" transform="rotate(324) translate(0,-14)" fill="#B567AC"/>
        <circle r="9.5" fill="#FFFFFF" stroke="#E7D3EE" stroke-width="2"/>
        <circle r="5" fill="#F2C86B"/>
      </g>

      <!-- ดอกตูมและดอกจิ๋วรอบช่อ -->
      <g>
        <circle cx="54" cy="116" r="8" fill="#C5A6C7"/>
        <circle cx="54" cy="116" r="3" fill="#FFFFFF"/>
        <circle cx="166" cy="116" r="8" fill="#A378B5"/>
        <circle cx="166" cy="116" r="3" fill="#FFFFFF"/>
        <circle cx="84" cy="54" r="6" fill="#D28BB5"/>
        <circle cx="84" cy="54" r="2.2" fill="#FFF7FA"/>
        <circle cx="136" cy="54" r="6" fill="#DEA6D5"/>
        <circle cx="136" cy="54" r="2.2" fill="#FFF7FA"/>
        <circle cx="48" cy="64" r="3" fill="#DEA6D5"/>
        <circle cx="172" cy="62" r="3.2" fill="#C5A6C7"/>
        <circle cx="110" cy="28" r="2.6" fill="#B567AC"/>
      </g>

      <!-- โบว์ผูกช่อ -->
      <g transform="translate(110,152)">
        <path d="M-2,0 C-18,-12 -28,-4 -22,6 C-16,12 -6,4 -2,0 Z" fill="#B567AC"/>
        <path d="M2,0 C18,-12 28,-4 22,6 C16,12 6,4 2,0 Z" fill="#B567AC"/>
        <path d="M-4,4 L-14,22 L-5,18 L0,6 Z" fill="#766092"/>
        <path d="M4,4 L14,22 L5,18 L0,6 Z" fill="#766092"/>
        <circle r="5.5" fill="#766092" stroke="#FFFFFF" stroke-width="1.5"/>
      </g>
    </svg>`;

  const ICONS = {
    menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>`,
    close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
    search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>`,
    read: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7"/><path d="M10 14L21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></svg>`,
    download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>`,
    info: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><circle cx="12" cy="8" r="0.8" fill="currentColor"/></svg>`,
    arrowRight: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>`,
    arrowLeft: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/></svg>`
  };

  /* --------------------------------------------------------------------------
   * ฟังก์ชันช่วยเหลือพื้นฐาน (ความปลอดภัย & การจัดการข้อมูล)
   * -------------------------------------------------------------------------- */
  function escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(rawUrl, allowRelative) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    const trimmed = rawUrl.trim();
    if (!trimmed) return "";
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (allowRelative && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !trimmed.startsWith("//")) {
      return trimmed;
    }
    return "";
  }

  function normalizeExamPeriod(period) {
    const val = (period || "").trim();
    if (val === "กลางภาค") return "กลางภาค";
    if (val === "ปลายภาค") return "ปลายภาค";
    return "อื่นๆ";
  }

  function getYearObj(yearNum) {
    const num = Number(yearNum);
    return YEARS.find((y) => Number(y.year) === num) || null;
  }

  function getSubjectObj(subjectId) {
    return SUBJECTS.find((s) => s.id === subjectId) || null;
  }

  function getSubjectsByYear(yearNum) {
    const num = Number(yearNum);
    return SUBJECTS.filter((s) => Number(s.year) === num);
  }

  function getSheetsBySubject(subjectId) {
    return SHEETS.filter((sh) => sh.subjectId === subjectId);
  }

  function getSheetCountByYear(yearNum) {
    const subjectIds = new Set(getSubjectsByYear(yearNum).map((s) => s.id));
    return SHEETS.filter((sh) => subjectIds.has(sh.subjectId)).length;
  }

  // ประกอบลิงก์อ่านและดาวน์โหลดจาก driveFileId ค่าเดียว (หรือไฟล์ตัวอย่างใน samples/)
  function buildSheetLinks(sheet) {
    const driveId = (sheet.driveFileId || "").trim();
    if (driveId) {
      const encoded = encodeURIComponent(driveId);
      return {
        readUrl: `https://drive.google.com/file/d/${encoded}/view?usp=sharing`,
        downloadUrl: `https://drive.google.com/uc?export=download&id=${encoded}`,
        source: "drive"
      };
    }
    const samplePath = safeUrl(sheet.sampleFile || "", true);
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

  function getDataErrorElement() {
    const div = document.createElement("div");
    div.className = "container main-content";
    div.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-title">โหลดข้อมูลจาก data.js ไม่สำเร็จ</div>
        <p class="empty-state-text">กรุณาตรวจสอบว่าไฟล์ data.js อยู่ในโฟลเดอร์เดียวกัน และไม่มีเครื่องหมายลูกน้ำ ( , ) หรือเครื่องหมายคำพูด ( " ) หายไป</p>
      </div>`;
    return div;
  }

  /* --------------------------------------------------------------------------
   * ส่วนหัว (เมนูนำทาง), แถบร่างแรก และส่วนท้ายที่ใช้ร่วมกันทุกหน้า
   * -------------------------------------------------------------------------- */
  function renderHeader(currentPage) {
    const mount = document.getElementById("site-header");
    if (!mount) return;

    const navItems = [
      { key: "home", href: "index.html", label: "หน้าแรก" },
      { key: "archive", href: "archive.html", label: "คลังสรุป" },
      { key: "submit", href: "submit.html", label: "ขอ/ส่งสรุป" },
      { key: "about", href: "about.html", label: "เกี่ยวกับ" }
    ];

    const navKeyForActive = (currentPage === "year" || currentPage === "subject") ? "archive" : currentPage;
    const logoUrl = safeUrl(SITE_CONFIG.logoImageUrl || "", true);
    const brandMarkHtml = logoUrl
      ? `<img src="${escapeHtml(logoUrl)}" alt="" id="brand-logo-img">`
      : FLOWER_ICON_SVG.replace('class="flower-icon"', "");

    const navLinksHtml = navItems
      .map((item) => {
        const isCurrent = item.key === navKeyForActive ? ' aria-current="page"' : "";
        return `<a class="nav-link" href="${item.href}"${isCurrent}>${escapeHtml(item.label)}</a>`;
      })
      .join("");

    mount.innerHTML = `
      <div class="container header-row-desktop">
        <div class="header-inner">
          <a class="brand-link" href="index.html">
            <span class="brand-mark">${brandMarkHtml}</span>
            <span class="brand-name">${escapeHtml(SITE_CONFIG.siteName)}</span>
          </a>
          <button type="button" class="menu-toggle" id="menu-toggle" aria-expanded="false" aria-controls="site-nav" aria-label="เปิดหรือปิดเมนูนำทาง">
            <span id="menu-toggle-icon">${ICONS.menu}</span>
            <span>เมนู</span>
          </button>
        </div>
        <nav class="site-nav" id="site-nav" aria-label="เมนูหลัก">
          ${navLinksHtml}
        </nav>
      </div>`;

    const logoImg = document.getElementById("brand-logo-img");
    if (logoImg) {
      logoImg.addEventListener("error", function () {
        if (this.parentElement) {
          this.parentElement.innerHTML = FLOWER_ICON_SVG.replace('class="flower-icon"', "");
        }
      });
    }

    const toggleBtn = document.getElementById("menu-toggle");
    const navEl = document.getElementById("site-nav");
    const iconSpan = document.getElementById("menu-toggle-icon");
    if (toggleBtn && navEl) {
      toggleBtn.addEventListener("click", function () {
        const willOpen = !navEl.classList.contains("is-open");
        navEl.classList.toggle("is-open", willOpen);
        toggleBtn.setAttribute("aria-expanded", String(willOpen));
        if (iconSpan) iconSpan.innerHTML = willOpen ? ICONS.close : ICONS.menu;
      });
    }

    // แถบแจ้งโหมดร่างแรก
    const draftMount = document.getElementById("draft-strip");
    if (draftMount) {
      if (SITE_CONFIG.showDraftNotice) {
        draftMount.innerHTML = `
          <div class="draft-strip" role="note">
            <div class="draft-strip-inner">
              <span class="draft-pill">ร่างแรก</span>
              <span>${escapeHtml(SITE_CONFIG.draftBannerText)}</span>
            </div>
          </div>`;
      } else {
        draftMount.innerHTML = "";
      }
    }
  }

  function renderFooter() {
    const mount = document.getElementById("site-footer");
    if (!mount) return;

    const reportUrl = safeUrl(SITE_CONFIG.reportFormUrl || "", false);
    const reportHtml = reportUrl
      ? `<a class="footer-link" href="${escapeHtml(reportUrl)}" target="_blank" rel="noopener noreferrer">${ICONS.read}<span>แจ้งแก้ไขหรือขอลบชีท (Google Form)</span></a>`
      : `<span class="footer-link" aria-disabled="true">แจ้งแก้ไขหรือขอลบ: [ลิงก์ Google Form — รอยืนยัน]</span>`;

    const draftNote = SITE_CONFIG.showDraftNotice
      ? `<p class="footer-note">โหมดร่างแรก: ใช้ข้อมูลตัวอย่าง • ลบโฟลเดอร์ samples/ และเปลี่ยน showDraftNotice เป็น false ใน data.js ก่อนเปิดใช้จริง</p>`
      : "";

    mount.innerHTML = `
      <div class="container">
        <div class="floral-divider">${FLORAL_DIVIDER_SVG}</div>
        <p class="footer-disclaimer">${escapeHtml(SITE_CONFIG.footerDisclaimer)}</p>
        <div class="footer-report">${reportHtml}</div>
        <p class="footer-note">ไม่ต้องสมัครสมาชิก • ไม่มีปุ่มกดใจ คะแนน จัดอันดับ หรือโฆษณา</p>
        ${draftNote}
      </div>`;
  }

  /* --------------------------------------------------------------------------
   * การ์ดชีท (ใช้ร่วมกันในหน้าวิชา และผลลัพธ์การค้นหา)
   * -------------------------------------------------------------------------- */
  function createMobileTipHtml() {
    return `
      <div class="mobile-tip" role="note">
        ${ICONS.info}
        <span>หากกดปุ่ม <strong>"ดาวน์โหลด"</strong> บนมือถือไม่ติด ให้กด <strong>"อ่าน"</strong> แล้วบันทึกไฟล์จากเมนูแชร์หรือบันทึกของเบราว์เซอร์แทน</span>
      </div>`;
  }

  function createSheetCardHtml(sheet, subject, options) {
    const showSubject = Boolean(options && options.showSubject);
    const yearObj = subject ? getYearObj(subject.year) : null;
    const accentColor = yearObj ? yearObj.color : "#B567AC";
    const normalizedPeriod = normalizeExamPeriod(sheet.examPeriod);
    const rawPeriod = (sheet.examPeriod || "").trim();
    const periodLabel = (rawPeriod && rawPeriod !== normalizedPeriod)
      ? `${normalizedPeriod} (${rawPeriod})`
      : normalizedPeriod;

    const sampleBadge = sheet.isSample
      ? `<span class="badge badge--sample">ตัวอย่าง</span>`
      : "";
    const subjectBadge = (showSubject && subject)
      ? `<span class="badge badge--subject">${escapeHtml(subject.name)}</span>`
      : "";
    const periodBadge = `<span class="badge badge--period">${escapeHtml(periodLabel)}</span>`;
    const fileTypeBadge = `<span class="badge badge--muted">${escapeHtml((sheet.fileType || "pdf").toUpperCase())}</span>`;

    const links = buildSheetLinks(sheet);
    let actionsHtml = "";
    if (links.readUrl) {
      const downloadAttr = links.source === "sample"
        ? ` download`
        : ` target="_blank" rel="noopener noreferrer"`;
      actionsHtml = `
        <a class="btn btn--primary" href="${escapeHtml(links.readUrl)}" target="_blank" rel="noopener noreferrer" aria-label="อ่าน ${escapeHtml(sheet.title)}">
          ${ICONS.read}<span>อ่าน</span>
        </a>
        <a class="btn btn--secondary" href="${escapeHtml(links.downloadUrl)}"${downloadAttr} aria-label="ดาวน์โหลด ${escapeHtml(sheet.title)}">
          ${ICONS.download}<span>ดาวน์โหลด</span>
        </a>`;
    } else {
      actionsHtml = `
        <span class="btn btn--disabled" aria-disabled="true">ยังไม่มีไฟล์</span>
        <span class="btn btn--disabled" aria-disabled="true">ดาวน์โหลดไม่ได้</span>`;
    }

    const levelText = sheet.level || (yearObj ? yearObj.label : "");
    const semesterText = sheet.semester ? `ภาคเรียน: ${sheet.semester}` : "";
    const contributorText = sheet.contributor ? `สรุปโดย: ${sheet.contributor}` : "สรุปโดย: นามแฝง";
    const dateText = sheet.dateAdded ? `เพิ่ม ${sheet.dateAdded}` : "";

    return `
      <article class="sheet-card" style="--accent-color: ${escapeHtml(accentColor)};">
        <div class="sheet-badges">
          ${sampleBadge}
          ${periodBadge}
          ${subjectBadge}
          ${fileTypeBadge}
        </div>
        <h3 class="sheet-title">${escapeHtml(sheet.title)}</h3>
        <div class="sheet-meta">
          ${levelText ? `<span>${escapeHtml(levelText)}</span>` : ""}
          ${semesterText ? `<span>${escapeHtml(semesterText)}</span>` : ""}
        </div>
        ${sheet.description ? `<p class="sheet-desc">${escapeHtml(sheet.description)}</p>` : ""}
        <div class="sheet-credit">
          <span>${escapeHtml(contributorText)}</span>
          ${dateText ? `<span>${escapeHtml(dateText)}</span>` : ""}
        </div>
        <div class="sheet-actions">
          ${actionsHtml}
        </div>
      </article>`;
  }

  /* --------------------------------------------------------------------------
   * ช่องค้นหาฝั่งเบราว์เซอร์ (ค้นหาจาก data.js เท่านั้น)
   * ค้นจาก: ชื่อชีท, ชื่อวิชา, คำอธิบายสั้นๆ และนามแฝงผู้บริจาค
   * -------------------------------------------------------------------------- */
  function createSearchSectionHtml(idPrefix) {
    return `
      <section class="search-box" aria-label="ค้นหาชีทสรุป">
        <label class="search-label" for="${idPrefix}-input">
          ${FLOWER_ICON_SVG}
          <span>ค้นหาชีทสรุป</span>
        </label>
        <div class="search-row">
          <div class="search-input-wrap">
            <span class="search-icon">${ICONS.search}</span>
            <input
              id="${idPrefix}-input"
              class="search-input"
              type="search"
              placeholder="พิมพ์ชื่อชีท วิชา คำอธิบาย หรือนามแฝง"
              autocomplete="off"
              enterkeyhint="search"
            >
          </div>
          <button type="button" id="${idPrefix}-clear" class="search-clear" hidden>ล้าง</button>
        </div>
        <p class="search-hint">ค้นหาจากข้อมูลในเว็บโดยตรง ไม่บันทึกประวัติการค้นหา</p>
        <div id="${idPrefix}-results" class="search-results" aria-live="polite" hidden></div>
      </section>`;
  }

  function bindSearchLogic(idPrefix) {
    const input = document.getElementById(`${idPrefix}-input`);
    const clearBtn = document.getElementById(`${idPrefix}-clear`);
    const results = document.getElementById(`${idPrefix}-results`);
    if (!input || !clearBtn || !results) return;

    function runSearch() {
      const query = input.value.trim().toLowerCase();
      clearBtn.hidden = query.length === 0;

      if (!query) {
        results.hidden = true;
        results.innerHTML = "";
        return;
      }

      const terms = query.split(/\s+/).filter(Boolean);
      const matched = SHEETS.filter((sheet) => {
        const subject = getSubjectObj(sheet.subjectId);
        const haystack = [
          sheet.title || "",
          subject ? subject.name : "",
          sheet.description || "",
          sheet.contributor || ""
        ].join(" ").toLowerCase();
        return terms.every((t) => haystack.includes(t));
      });

      results.hidden = false;
      if (matched.length === 0) {
        results.innerHTML = `
          <div class="empty-state">
            <div class="empty-state-title">ไม่พบชีทที่ตรงกับคำค้น</div>
            <p class="empty-state-text">ลองใช้คำที่สั้นลง หรือลองค้นจากชื่อวิชา นามแฝง หรือเลือกดูตามชั้นปีแทน</p>
          </div>`;
        return;
      }

      const cardsHtml = matched
        .map((sheet) => createSheetCardHtml(sheet, getSubjectObj(sheet.subjectId), { showSubject: true }))
        .join("");

      results.innerHTML = `
        <p class="search-results-count">พบ ${matched.length} ชีทที่ตรงกับ "${escapeHtml(input.value.trim())}"</p>
        ${createMobileTipHtml()}
        <div class="sheet-list">${cardsHtml}</div>`;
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
    const photoUrl = safeUrl(SITE_CONFIG.heroImageUrl || "", true);
    if (photoUrl) {
      container.classList.add("has-photo");
      const img = document.createElement("img");
      img.className = "hero-bouquet-img";
      img.src = photoUrl;
      img.alt = SITE_CONFIG.heroImageAlt || "ภาพช่อดอกไม้";
      img.addEventListener("error", function () {
        // หากภาพโหลดไม่ได้ ให้สลับกลับเป็นช่อดอกไม้ SVG อัตโนมัติ
        container.classList.remove("has-photo");
        container.innerHTML = BOUQUET_SVG;
      });
      container.innerHTML = "";
      container.appendChild(img);
    } else {
      container.classList.remove("has-photo");
      container.innerHTML = BOUQUET_SVG;
    }
  }

  /* --------------------------------------------------------------------------
   * ตัวเรนเดอร์แต่ละหน้า
   * -------------------------------------------------------------------------- */
  function renderHomePage() {
    document.title = `${SITE_CONFIG.siteName} — หน้าแรก`;
    const app = document.getElementById("app");
    if (!app) return;

    const yearButtonsHtml = YEARS.map((y) => {
      const sheetCount = getSheetCountByYear(y.year);
      const countText = sheetCount > 0 ? `${sheetCount} ชีทรวม` : "ยังไม่มีชีท";
      return `
        <a class="year-btn" href="year.html?year=${encodeURIComponent(y.year)}" style="--accent-color: ${escapeHtml(y.color)};">
          <span class="year-btn-title">${escapeHtml(y.shortLabel)}</span>
          <span class="year-btn-count">${escapeHtml(countText)}</span>
        </a>`;
    }).join("");

    app.innerHTML = `
      <section class="hero-banner">
        <div class="container hero-inner">
          <div class="bouquet-frame" id="hero-bouquet-frame"></div>
          <div class="hero-copy">
            <span class="faculty-chip">${FLOWER_ICON_SVG}<span>${escapeHtml(SITE_CONFIG.facultyBadge)}</span></span>
            <h1 class="hero-title">${escapeHtml(SITE_CONFIG.siteName)}</h1>
            <p class="hero-tagline">${escapeHtml(SITE_CONFIG.siteTagline)}</p>
            ${SITE_CONFIG.showDraftNotice ? `<span class="draft-pill">โหมดร่างแรก: ข้อมูลตัวอย่าง</span>` : ""}
          </div>
        </div>
      </section>

      <div class="container main-content">
        <div class="section" style="margin-top: 4px;">
          ${createSearchSectionHtml("home-search")}
        </div>

        <section class="section" aria-labelledby="pick-year-heading">
          <h2 class="section-heading" id="pick-year-heading">
            ${FLOWER_ICON_SVG}
            <span>เลือกชั้นปีเพื่อดูสรุปวิชา</span>
          </h2>
          <div class="year-btn-grid">${yearButtonsHtml}</div>
          <div class="home-archive-cta">
            <a class="btn btn--primary btn--full" href="archive.html">
              <span>ดูคลังสรุปทั้งหมด</span>
              ${ICONS.arrowRight}
            </a>
          </div>
        </section>
      </div>`;

    renderBouquetFrame(document.getElementById("hero-bouquet-frame"));
    bindSearchLogic("home-search");
  }

  function renderArchivePage() {
    document.title = `คลังสรุป — ${SITE_CONFIG.siteName}`;
    const app = document.getElementById("app");
    if (!app) return;

    const yearCardsHtml = YEARS.map((y) => {
      const subjectCount = getSubjectsByYear(y.year).length;
      const sheetCount = getSheetCountByYear(y.year);
      return `
        <a class="nav-card" href="year.html?year=${encodeURIComponent(y.year)}" style="--accent-color: ${escapeHtml(y.color)};">
          <div class="nav-card-body">
            <h2 class="nav-card-title">${escapeHtml(y.label)}</h2>
            ${y.description ? `<p class="nav-card-desc">${escapeHtml(y.description)}</p>` : ""}
            <div class="nav-card-stats">
              <span>${subjectCount} วิชา</span>
              <span>•</span>
              <span>${escapeHtml(formatSheetCountText(sheetCount))}</span>
            </div>
          </div>
          <span class="nav-card-arrow">${ICONS.arrowRight}</span>
        </a>`;
    }).join("");

    app.innerHTML = `
      <div class="container main-content">
        <div class="page-header">
          <h1 class="page-header-title">${FLOWER_ICON_SVG}<span>คลังสรุปรายวิชา</span></h1>
          <div class="page-header-meta">
            <span>เลือกชั้นปีที่ต้องการอ่าน หรือพิมพ์ค้นหาชีทด้านล่าง</span>
          </div>
        </div>

        ${createSearchSectionHtml("archive-search")}

        <section class="section" aria-labelledby="archive-years-heading">
          <h2 class="section-heading" id="archive-years-heading">
            ${FLOWER_ICON_SVG}
            <span>เลือกตามชั้นปี (ปี 1–4)</span>
          </h2>
          <div class="card-grid">${yearCardsHtml}</div>
        </section>
      </div>`;

    bindSearchLogic("archive-search");
  }

  function renderYearPage() {
    const app = document.getElementById("app");
    if (!app) return;

    const params = new URLSearchParams(window.location.search);
    const yearObj = getYearObj(params.get("year"));

    if (!yearObj) {
      document.title = `ไม่พบชั้นปี — ${SITE_CONFIG.siteName}`;
      app.innerHTML = `
        <div class="container main-content container--narrow">
          <div class="empty-state">
            ${FLOWER_ICON_SVG}
            <div class="empty-state-title">ไม่พบข้อมูลชั้นปีที่เลือก</div>
            <p class="empty-state-text">กรุณาเลือกชั้นปีจากหน้าคลังสรุปหรือหน้าแรกใหม่อีกครั้ง</p>
            <a class="btn btn--primary" href="archive.html">ไปหน้าคลังสรุป</a>
          </div>
        </div>`;
      return;
    }

    document.title = `รายวิชา${yearObj.label} — ${SITE_CONFIG.siteName}`;
    const subjects = getSubjectsByYear(yearObj.year);
    const totalSheets = getSheetCountByYear(yearObj.year);

    let listHtml = "";
    if (subjects.length === 0) {
      listHtml = `
        <div class="empty-state">
          ${FLOWER_ICON_SVG}
          <div class="empty-state-title">ยังไม่มีรายวิชาใน${escapeHtml(yearObj.label)}</div>
          <p class="empty-state-text">ผู้ดูแลสามารถเพิ่มรายวิชาได้ในไฟล์ data.js</p>
          <a class="btn btn--secondary" href="archive.html">กลับหน้าคลังสรุป</a>
        </div>`;
    } else {
      const cardsHtml = subjects.map((subj) => {
        const count = getSheetsBySubject(subj.id).length;
        const sampleTag = subj.isSample ? `<span class="badge badge--sample">ตัวอย่าง</span>` : "";
        return `
          <a class="nav-card" href="subject.html?id=${encodeURIComponent(subj.id)}" style="--accent-color: ${escapeHtml(yearObj.color)};">
            <div class="nav-card-body">
              ${sampleTag ? `<div class="sheet-badges" style="margin-bottom:6px;">${sampleTag}</div>` : ""}
              <h2 class="nav-card-title">${escapeHtml(subj.name)}</h2>
              <div class="nav-card-stats">
                <span>${escapeHtml(formatSheetCountText(count))}</span>
              </div>
            </div>
            <span class="nav-card-arrow">${ICONS.arrowRight}</span>
          </a>`;
      }).join("");
      listHtml = `<div class="card-grid">${cardsHtml}</div>`;
    }

    app.innerHTML = `
      <div class="container main-content" style="--accent-color: ${escapeHtml(yearObj.color)};">
        <div class="breadcrumb">
          <a class="back-link" href="archive.html">${ICONS.arrowLeft}<span>คลังสรุป</span></a>
          <a class="back-link" href="index.html">หน้าแรก</a>
        </div>

        <div class="page-header">
          <h1 class="page-header-title">${FLOWER_ICON_SVG}<span>รายวิชา${escapeHtml(yearObj.label)}</span></h1>
          <div class="page-header-meta">
            <span class="year-dot"></span>
            <span>${subjects.length} วิชา</span>
            <span>•</span>
            <span>ทั้งหมด ${escapeHtml(formatSheetCountText(totalSheets))}</span>
          </div>
        </div>

        ${listHtml}
      </div>`;
  }

  function renderSubjectPage() {
    const app = document.getElementById("app");
    if (!app) return;

    const params = new URLSearchParams(window.location.search);
    const subject = getSubjectObj(params.get("id"));

    if (!subject) {
      document.title = `ไม่พบรายวิชา — ${SITE_CONFIG.siteName}`;
      app.innerHTML = `
        <div class="container main-content container--narrow">
          <div class="empty-state">
            ${FLOWER_ICON_SVG}
            <div class="empty-state-title">ไม่พบรายวิชาที่เลือก</div>
            <p class="empty-state-text">ลิงก์อาจเก่าหรือวิชานี้ถูกย้ายแล้ว กรุณาเลือกวิชาจากหน้าคลังสรุป</p>
            <a class="btn btn--primary" href="archive.html">ไปหน้าคลังสรุป</a>
          </div>
        </div>`;
      return;
    }

    const yearObj = getYearObj(subject.year);
    const accentColor = yearObj ? yearObj.color : "#B567AC";
    const sheets = getSheetsBySubject(subject.id);

    document.title = `${subject.name} — ${SITE_CONFIG.siteName}`;

    // แยกเป็น 3 หัวข้อ: กลางภาค / ปลายภาค / อื่นๆ และซ่อนหัวข้อที่ไม่มีชีท
    const groupOrder = ["กลางภาค", "ปลายภาค", "อื่นๆ"];
    const groups = { "กลางภาค": [], "ปลายภาค": [], "อื่นๆ": [] };
    sheets.forEach((sh) => {
      groups[normalizeExamPeriod(sh.examPeriod)].push(sh);
    });

    let bodyHtml = "";
    if (sheets.length === 0) {
      const backHref = yearObj ? `year.html?year=${encodeURIComponent(yearObj.year)}` : "archive.html";
      const backText = yearObj ? `กลับรายวิชา${yearObj.label}` : "กลับหน้าคลังสรุป";
      bodyHtml = `
        <div class="empty-state">
          ${FLOWER_ICON_SVG}
          <div class="empty-state-title">ยังไม่มีชีทในวิชานี้</div>
          <p class="empty-state-text">เมื่อมีเพื่อนๆ บริจาคสรุปเข้ามา จะแสดงรายการให้อ่านและดาวน์โหลดที่นี่</p>
          <a class="btn btn--primary" href="${backHref}">${escapeHtml(backText)}</a>
        </div>`;
    } else {
      const sectionsHtml = groupOrder
        .filter((groupName) => groups[groupName].length > 0)
        .map((groupName) => {
          const cards = groups[groupName]
            .map((sh) => createSheetCardHtml(sh, subject, { showSubject: false }))
            .join("");
          return `
            <section class="exam-group" aria-label="ช่วงสอบ${escapeHtml(groupName)}">
              <h2 class="exam-group-title">
                ${FLOWER_ICON_SVG}
                <span>${escapeHtml(groupName)}</span>
                <span class="badge badge--period">${groups[groupName].length} ชีท</span>
              </h2>
              <div class="sheet-list">${cards}</div>
            </section>`;
        })
        .join("");

      bodyHtml = `${createMobileTipHtml()}${sectionsHtml}`;
    }

    const backYearHref = yearObj ? `year.html?year=${encodeURIComponent(yearObj.year)}` : "archive.html";
    const backYearText = yearObj ? `รายวิชา${yearObj.shortLabel}` : "คลังสรุป";

    app.innerHTML = `
      <div class="container container--narrow main-content" style="--accent-color: ${escapeHtml(accentColor)};">
        <div class="breadcrumb">
          <a class="back-link" href="${backYearHref}">${ICONS.arrowLeft}<span>${escapeHtml(backYearText)}</span></a>
          <a class="back-link" href="index.html">หน้าแรก</a>
        </div>

        <div class="page-header">
          ${subject.isSample ? `<div class="sheet-badges" style="margin-bottom:8px;"><span class="badge badge--sample">รายวิชาตัวอย่าง</span></div>` : ""}
          <h1 class="page-header-title">${FLOWER_ICON_SVG}<span>${escapeHtml(subject.name)}</span></h1>
          <div class="page-header-meta">
            <span class="year-dot"></span>
            ${yearObj ? `<span>${escapeHtml(yearObj.label)}</span><span>•</span>` : ""}
            <span>ทั้งหมด ${escapeHtml(formatSheetCountText(sheets.length))}</span>
          </div>
        </div>

        ${bodyHtml}
      </div>`;
  }

  function renderSubmitPage() {
    document.title = `ขอ/ส่งสรุป — ${SITE_CONFIG.siteName}`;
    const app = document.getElementById("app");
    if (!app) return;

    const submitUrl = safeUrl(SITE_CONFIG.submitFormUrl || "", false);
    const reportUrl = safeUrl(SITE_CONFIG.reportFormUrl || "", false);

    const submitBtnHtml = submitUrl
      ? `<a class="btn btn--primary btn--full" href="${escapeHtml(submitUrl)}" target="_blank" rel="noopener noreferrer">${ICONS.read}<span>เปิดแบบฟอร์มขอ/ส่งสรุป (Google Form)</span></a>`
      : `<div class="placeholder-box">[ลิงก์ Google Form ขอ/ส่งสรุป — รอยืนยัน]<br><span style="font-weight:400; font-size:0.84rem;">เพิ่ม URL ได้ที่ submitFormUrl ในไฟล์ data.js</span></div>`;

    const reportBtnHtml = reportUrl
      ? `<a class="btn btn--secondary btn--full" href="${escapeHtml(reportUrl)}" target="_blank" rel="noopener noreferrer">${ICONS.read}<span>เปิดแบบฟอร์มแจ้งแก้ไข/ขอลบ (Google Form)</span></a>`
      : `<div class="placeholder-box">[ลิงก์ Google Form แจ้งแก้ไข/ขอลบ — รอยืนยัน]<br><span style="font-weight:400; font-size:0.84rem;">เพิ่ม URL ได้ที่ reportFormUrl ในไฟล์ data.js</span></div>`;

    app.innerHTML = `
      <div class="container container--narrow main-content">
        <div class="page-header" style="--accent-color: #B567AC;">
          <h1 class="page-header-title">${FLOWER_ICON_SVG}<span>ขอหรือส่งสรุปวิชา</span></h1>
          <div class="page-header-meta">
            <span>ข้อแนะนำก่อนส่งชีทบริจาคเข้าคลังสรุป</span>
          </div>
        </div>

        <section class="info-card info-card--accent">
          <h2>${FLOWER_ICON_SVG}<span>ข้อตกลงและเกณฑ์ลิขสิทธิ์</span></h2>
          <ul class="check-list">
            <li>รับเฉพาะสรุปที่<strong>ผู้บริจาคทำเอง</strong> และยินยอมให้นำมาเผยแพร่แก่เพื่อนๆ</li>
            <li><strong>ไม่รับ</strong>สไลด์อาจารย์ ชีทติว หรือหน้าหนังสือที่สแกนมา</li>
            <li>แสดงเครดิตด้วย<strong>นามแฝงเท่านั้น</strong> ห้ามระบุชื่อจริงหรือข้อมูลติดต่อในเนื้อหาที่ต้องการเผยแพร่</li>
            <li>กรุณาตรวจและลบชื่อจริงออกจากข้อมูลไฟล์ (metadata) ของ PDF ก่อนส่งหรือก่อนอัปโหลดขึ้น Drive</li>
            <li>ไฟล์ควรเป็นรูปแบบ <strong>PDF</strong> (หากจดเป็นรูปภาพ แนะนำให้รวมเป็น PDF ไฟล์เดียวเพื่อให้อ่านง่ายบนมือถือ)</li>
          </ul>
        </section>

        <section class="info-card">
          <h2>${FLOWER_ICON_SVG}<span>ฟอร์มที่ 1: ขอสรุป / ส่งสรุปบริจาค</span></h2>
          <p style="margin-bottom: 12px; color: var(--color-muted); font-size: 0.94rem;">
            ใช้สำหรับส่งไฟล์สรุปที่ทำเอง หรือแจ้งชื่อวิชาที่อยากขอให้เพื่อนๆ ช่วยบริจาค
          </p>
          ${submitBtnHtml}
          <div class="note-box">${escapeHtml(SITE_CONFIG.submitFormNote)}</div>
        </section>

        <section class="info-card">
          <h2>${FLOWER_ICON_SVG}<span>ฟอร์มที่ 2: แจ้งแก้ไขหรือขอลบชีท</span></h2>
          <p style="margin-bottom: 12px; color: var(--color-muted); font-size: 0.94rem;">
            แยกจากฟอร์มส่งสรุปเพื่อให้ผู้ดูแลตรวจสอบเรื่องข้อผิดพลาด ลิขสิทธิ์ หรือข้อมูลส่วนบุคคลได้รวดเร็วขึ้น
          </p>
          ${reportBtnHtml}
        </section>
      </div>`;
  }

  function renderAboutPage() {
    document.title = `เกี่ยวกับ — ${SITE_CONFIG.siteName}`;
    const app = document.getElementById("app");
    if (!app) return;

    app.innerHTML = `
      <div class="container container--narrow main-content">
        <div class="page-header" style="--accent-color: #A378B5;">
          <h1 class="page-header-title">${FLOWER_ICON_SVG}<span>เกี่ยวกับเว็บไซต์นี้</span></h1>
          <div class="page-header-meta">
            <span>วัตถุประสงค์และข้อมูลผู้ดูแลฉบับชั่วคราว</span>
          </div>
        </div>

        <section class="info-card info-card--accent">
          <h2>${FLOWER_ICON_SVG}<span>แนวคิดของเว็บ</span></h2>
          <ul class="check-list">
            <li>เป็นเว็บรวมสรุปรายวิชาจากการบริจาคของเพื่อนๆ เพื่อให้เปิดอ่านและดาวน์โหลดได้ทันทีบนมือถือโดยไม่ต้องสมัครสมาชิก</li>
            <li>ไม่มีระบบกดใจ คะแนน รีวิว จัดอันดับ ยอดดาวน์โหลด คอมเมนต์ แชต การจ่ายเงิน หรือโฆษณา</li>
            <li>แสดงเครดิตผู้บริจาคด้วยนามแฝงเท่านั้น</li>
            <li>ชีทที่เผยแพร่เป็นสรุปที่เพื่อนๆ บริจาค อาจมีข้อผิดพลาด โปรดตรวจสอบกับเอกสารการเรียนอีกครั้ง</li>
          </ul>
        </section>

        <section class="info-card">
          <h2>${FLOWER_ICON_SVG}<span>ข้อมูลผู้ดูแล</span></h2>
          <div class="about-detail-row">
            <div class="about-label">ทีม/ผู้ดูแล</div>
            <p>${escapeHtml(SITE_CONFIG.maintainerName)}</p>
          </div>
          <div class="about-detail-row">
            <div class="about-label">หมายเหตุด้านความเป็นส่วนตัวและกติกา</div>
            <p>${escapeHtml(SITE_CONFIG.maintainerNote)}</p>
          </div>
          <div class="about-detail-row">
            <div class="about-label">ช่องทางติดต่อเพิ่มเติม</div>
            <p>${escapeHtml(SITE_CONFIG.extraContact)}</p>
          </div>
          <div class="about-detail-row">
            <div class="about-label">แจ้งแก้ไข / ขอลบชีท หรือส่งสรุป</div>
            <p><a href="submit.html">ไปหน้าขอ/ส่งสรุปและแจ้งแก้ไข</a></p>
          </div>
        </section>
      </div>`;
  }

  /* --------------------------------------------------------------------------
   * เริ่มทำงานเมื่อโหลดหน้าเสร็จ
   * -------------------------------------------------------------------------- */
  document.addEventListener("DOMContentLoaded", function () {
    const app = document.getElementById("app");
    if (typeof SITE_CONFIG === "undefined" || typeof YEARS === "undefined" || typeof SUBJECTS === "undefined" || typeof SHEETS === "undefined") {
      if (app) app.replaceWith(getDataErrorElement());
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
  });
})();
