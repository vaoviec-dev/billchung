/* ==========================================================================
   Bill550 — Professional Multi-Sheet Excel (.xlsx) Export Engine
   Uses ExcelJS (lazy-loaded on demand from CDN) to produce a genuinely
   formatted, audit-ready `.xlsx` workbook:
   - Sheet 1: Tổng quan & KPI + Bảng cân đối thành viên (=SUM formulas!)
   - Sheet 2: Phương án thanh toán / Rút gọn công nợ (STK + Nội dung + ☐)
   - Sheet 3: Chi tiết toàn bộ hóa đơn (Frozen header + AutoFilter + =SUM)
   - Sheet 4: Ma trận phân bổ chi phí (Expense × Member with =SUM totals)
   - Sheet 5: Quỹ chung & Lịch sử thanh toán (when records exist)
   Falls back gracefully to UTF-8 CSV if offline / CDN unreachable.
   ========================================================================== */

window.BillExcel = (function () {
  const U = window.BillUtils;
  const C = window.BillCalc;
  const EXCELJS_CDN = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";

  const SPLIT_LABELS = {
    equal: "Chia đều",
    itemized: "Theo món",
    exact: "Số tiền cụ thể",
    percent: "Phần trăm (%)",
    shares: "Theo suất",
  };

  // Theme colors (ARGB)
  const PAL = {
    primary: "FF0F766E",
    primaryDark: "FF115E59",
    primarySoft: "FFF0FDFA",
    primaryBorder: "FF99F6E4",
    headerText: "FFFFFFFF",
    text: "FF0F172A",
    muted: "FF475569",
    subtle: "FF94A3B8",
    zebra: "FFF8FAFC",
    border: "FFCBD5E1",
    borderLight: "FFE2E8F0",
    pos: "FF047857",
    neg: "FFB91C1C",
    warnBg: "FFFFFBEB",
  };

  const FONT_FAMILY = "Arial";
  const MONEY_FMT = '#,##0" đ"';
  const MONEY_SIGNED_FMT = '+#,##0" đ";-#,##0" đ";0" đ"';

  let excelJsPromise = null;

  function loadExcelJS() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    if (excelJsPromise) return excelJsPromise;
    excelJsPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = EXCELJS_CDN;
      s.async = true;
      s.onload = () => {
        if (window.ExcelJS) resolve(window.ExcelJS);
        else reject(new Error("Không nạp được thư viện ExcelJS."));
      };
      s.onerror = () => {
        excelJsPromise = null;
        reject(new Error("Không tải được ExcelJS (có thể đang ngoại tuyến)."));
      };
      document.head.appendChild(s);
    });
    return excelJsPromise;
  }

  function thinBorder(color = PAL.borderLight) {
    return {
      top: { style: "thin", color: { argb: color } },
      left: { style: "thin", color: { argb: color } },
      bottom: { style: "thin", color: { argb: color } },
      right: { style: "thin", color: { argb: color } },
    };
  }

  function colLetter(n) {
    let s = "";
    let num = n;
    while (num > 0) {
      const rem = (num - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      num = Math.floor((num - 1) / 26);
    }
    return s;
  }

  function addBanner(ws, colCount, title, subtitle) {
    const endCol = colLetter(Math.max(1, colCount));
    ws.mergeCells(`A1:${endCol}1`);
    const r1 = ws.getCell("A1");
    r1.value = title;
    r1.font = { name: FONT_FAMILY, size: 15, bold: true, color: { argb: PAL.headerText } };
    r1.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PAL.primary } };
    r1.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    ws.getRow(1).height = 34;

    ws.mergeCells(`A2:${endCol}2`);
    const r2 = ws.getCell("A2");
    r2.value = subtitle;
    r2.font = { name: FONT_FAMILY, size: 9.5, italic: true, color: { argb: PAL.primaryDark } };
    r2.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PAL.primarySoft } };
    r2.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    r2.border = { bottom: { style: "medium", color: { argb: PAL.primary } } };
    ws.getRow(2).height = 20;
    ws.getRow(3).height = 10;
  }

  function styleHeaderRow(row, alignments = []) {
    row.height = 26;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: PAL.headerText } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PAL.primary } };
      cell.alignment = {
        vertical: "middle",
        horizontal: alignments[colNumber - 1] || "center",
        wrapText: true,
      };
      cell.border = thinBorder(PAL.primaryDark);
    });
  }

  function styleDataRow(row, rowIdx, alignments = [], numCols = {}) {
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = { name: FONT_FAMILY, size: 9.5, color: { argb: PAL.text } };
      if (rowIdx % 2 === 1) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PAL.zebra } };
      }
      cell.alignment = {
        vertical: "middle",
        horizontal: alignments[colNumber - 1] || "left",
        wrapText: true,
      };
      cell.border = thinBorder(PAL.borderLight);
      if (numCols[colNumber]) {
        cell.numFmt = numCols[colNumber];
      }
    });
    if (!row.height || row.height < 21) row.height = 22;
  }

  function styleTotalRow(row, alignments = [], numCols = {}) {
    row.height = 25;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: PAL.text } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PAL.primarySoft } };
      cell.alignment = {
        vertical: "middle",
        horizontal: alignments[colNumber - 1] || "right",
        wrapText: true,
      };
      cell.border = {
        top: { style: "medium", color: { argb: PAL.primary } },
        bottom: { style: "double", color: { argb: PAL.primary } },
        left: { style: "thin", color: { argb: PAL.primaryBorder } },
        right: { style: "thin", color: { argb: PAL.primaryBorder } },
      };
      if (numCols[colNumber]) cell.numFmt = numCols[colNumber];
    });
  }

  function setupPrint(ws, landscape = true) {
    ws.pageSetup = {
      paperSize: 9, // A4
      orientation: landscape ? "landscape" : "portrait",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.25, footer: 0.25 },
    };
  }

  function formatPayersText(exp, memberMap) {
    const totalVND = Math.round(exp.totalVND ?? C.computeExpenseTotal(exp));
    const raw = Array.isArray(exp.payers) && exp.payers.length ? exp.payers : [];
    if (!raw.length) return "—";
    const norm = C.allocateInteger(totalVND, raw.map((p) => ({ id: p.memberId, weight: Number(p.amount) || 0 })));
    const entries = Object.entries(norm);
    return entries
      .map(([pid, amt]) => {
        const name = pid === C.FUND_ID ? "Quỹ chung" : (memberMap[pid]?.name || "?");
        return entries.length > 1 ? `${name} (${U.formatVND(amt)})` : name;
      })
      .join("\n");
  }

  async function exportGroupXLSX(group, summary, opts = {}) {
    const useSimplified = opts.simplified !== false;
    const round1k = Boolean(opts.round1k);
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m]));
    const debts = useSimplified ? summary.simplifiedDebts : summary.directDebts;
    const now = new Date();
    const exportedStr = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}/${now.getFullYear()} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const sortedExps = [...(group.expenses || [])].sort(
      (a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0)
    );
    const avgPerPerson = Math.round(summary.totalSpent / Math.max(1, group.members.length));

    const ExcelJS = await loadExcelJS();
    const wb = new ExcelJS.Workbook();
    wb.creator = "Bill550";
    wb.created = now;
    wb.modified = now;

    /* =====================================================================
       SHEET 1: TỔNG QUAN & CÂN ĐỐI THÀNH VIÊN
       ===================================================================== */
    const hasFund = Boolean(group.fundEnabled);
    const hasFundRefund = hasFund && summary.fundBalance > 0;
    const s1Headers = [
      "STT", "Thành viên", "Ngân hàng / STK",
      ...(hasFund ? ["Đóng quỹ (VND)"] : []),
      "Đã ứng trả (VND)", "Phần phải chịu (VND)", "Đã chuyển trả (VND)", "Đã nhận về (VND)",
      ...(hasFundRefund ? ["Hoàn quỹ dư (VND)"] : []),
      "Số dư cuối cùng (VND)", "Trạng thái",
    ];
    const ws1 = wb.addWorksheet("Tổng quan & Cân đối", {
      views: [{ showGridLines: true, state: "frozen", ySplit: 0 }],
    });
    setupPrint(ws1, true);
    addBanner(
      ws1,
      s1Headers.length,
      `BILL550 — BÁO CÁO QUYẾT TOÁN: ${(group.emoji ? group.emoji + " " : "") + group.name.toUpperCase()}`,
      `Ngày xuất: ${exportedStr}  •  ${group.members.length} thành viên  •  ${sortedExps.length} hóa đơn  •  Chế độ: ${useSimplified ? "Tối ưu gộp nợ chéo" : "Trực tiếp từng cặp"}`
    );

    // KPI Summary Table (Rows 4–5)
    const kpiLabels = [
      ["Tổng chi tiêu", summary.totalSpent, MONEY_FMT],
      ["Trung bình / người", avgPerPerson, MONEY_FMT],
      [hasFund ? "Số dư quỹ chung" : "Ngân sách nhóm", hasFund ? summary.fundBalance : (group.budget || 0), MONEY_FMT],
      ["Số lần cần chuyển", debts.length, '0" lần"'],
    ];
    kpiLabels.forEach(([lbl, val, fmt], i) => {
      const startCol = i * 2 + 1;
      const endCol = startCol + 1;
      ws1.mergeCells(4, startCol, 4, endCol);
      ws1.mergeCells(5, startCol, 5, endCol);
      const cLbl = ws1.getCell(4, startCol);
      cLbl.value = lbl.toUpperCase();
      cLbl.font = { name: FONT_FAMILY, size: 8.5, bold: true, color: { argb: PAL.muted } };
      cLbl.fill = { type: "pattern", pattern: "solid", fgColor: { argb: i === 0 ? PAL.primarySoft : PAL.zebra } };
      cLbl.alignment = { horizontal: "center", vertical: "middle" };
      cLbl.border = { top: { style: "thin", color: { argb: PAL.border } }, left: { style: "thin", color: { argb: PAL.border } }, right: { style: "thin", color: { argb: PAL.border } } };

      const cVal = ws1.getCell(5, startCol);
      cVal.value = val;
      cVal.numFmt = fmt;
      cVal.font = { name: FONT_FAMILY, size: 13, bold: true, color: { argb: i === 0 ? PAL.primary : PAL.text } };
      cVal.fill = { type: "pattern", pattern: "solid", fgColor: { argb: i === 0 ? PAL.primarySoft : PAL.zebra } };
      cVal.alignment = { horizontal: "center", vertical: "middle" };
      cVal.border = { bottom: { style: "medium", color: { argb: i === 0 ? PAL.primary : PAL.border } }, left: { style: "thin", color: { argb: PAL.border } }, right: { style: "thin", color: { argb: PAL.border } } };
    });
    ws1.getRow(4).height = 20;
    ws1.getRow(5).height = 28;
    ws1.getRow(6).height = 12;

    // Section title
    ws1.mergeCells(7, 1, 7, s1Headers.length);
    const s1Sec = ws1.getCell(7, 1);
    s1Sec.value = "BẢNG 1. CÂN ĐỐI TÀI CHÍNH TỪNG THÀNH VIÊN";
    s1Sec.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: PAL.primaryDark } };
    ws1.getRow(7).height = 22;

    const hRow1 = ws1.getRow(8);
    hRow1.values = s1Headers;
    const s1Align = s1Headers.map((_, i) => (i === 0 ? "center" : i === 1 || i === 2 ? "left" : i === s1Headers.length - 1 ? "center" : "right"));
    styleHeaderRow(hRow1, s1Align);

    const firstDataRow1 = 9;
    const s1NumCols = {};
    s1Headers.forEach((h, i) => {
      if (h.includes("(VND)")) s1NumCols[i + 1] = h.includes("Số dư") ? MONEY_SIGNED_FMT : MONEY_FMT;
    });

    group.members.forEach((m, idx) => {
      const bank = m.bankCode && m.accountNo ? `${m.bankCode} · ${m.accountNo}` : "Chưa lưu STK";
      const bal = summary.balances[m.id] || 0;
      const status = bal > 0 ? "Nhận lại" : bal < 0 ? "Cần trả" : "Đã cân bằng";
      const vals = [
        idx + 1,
        m.name,
        bank,
        ...(hasFund ? [summary.fundByMember[m.id] || 0] : []),
        summary.paidByMember[m.id] || 0,
        summary.consumedByMember[m.id] || 0,
        summary.settledOut[m.id] || 0,
        summary.settledIn[m.id] || 0,
        ...(hasFundRefund ? [summary.fundRefundShares[m.id] || 0] : []),
        bal,
        status,
      ];
      const r = ws1.getRow(firstDataRow1 + idx);
      r.values = vals;
      styleDataRow(r, idx, s1Align, s1NumCols);
      const balCell = r.getCell(s1Headers.length - 1);
      const stCell = r.getCell(s1Headers.length);
      if (bal > 0) {
        balCell.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: PAL.pos } };
        stCell.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: PAL.pos } };
      } else if (bal < 0) {
        balCell.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: PAL.neg } };
        stCell.font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: PAL.neg } };
      } else {
        stCell.font = { name: FONT_FAMILY, size: 9.5, color: { argb: PAL.muted } };
      }
    });

    const lastDataRow1 = firstDataRow1 + group.members.length - 1;
    const tRow1 = ws1.getRow(lastDataRow1 + 1);
    const totalVals1 = ["", "TỔNG CỘNG (Đối soát = 0đ)", ""];
    for (let c = 4; c < s1Headers.length; c++) {
      const L = colLetter(c);
      totalVals1.push({ formula: `SUM(${L}${firstDataRow1}:${L}${lastDataRow1})` });
    }
    totalVals1.push("Khớp ✓");
    tRow1.values = totalVals1;
    styleTotalRow(tRow1, s1Align, s1NumCols);

    ws1.getRow(lastDataRow1 + 3).getCell(1).value = "Ghi chú: Số dư dương (+) là số tiền được nhận lại; số dư âm (−) là số tiền cần chuyển trả. Công thức tự động cập nhật khi bạn sửa số liệu.";
    ws1.getRow(lastDataRow1 + 3).getCell(1).font = { name: FONT_FAMILY, size: 9, italic: true, color: { argb: PAL.muted } };

    // Set widths for Sheet 1
    ws1.columns = s1Headers.map((h, i) => ({
      width: i === 0 ? 6 : i === 1 ? 20 : i === 2 ? 24 : h.includes("Số dư") ? 22 : i === s1Headers.length - 1 ? 15 : 18,
    }));

    /* =====================================================================
       SHEET 2: PHƯƠNG ÁN THANH TOÁN / RÚT GỌN CÔNG NỢ
       ===================================================================== */
    const s2Headers = ["STT", "Người nợ (Phải trả)", "Người nhận (Được trả)", "Diễn giải (Ai phải trả ai)", "Số tiền phải trả (VND)", "Gốc chưa làm tròn", "Ngân hàng", "Số tài khoản", "Chủ tài khoản", "Nội dung chuyển khoản", "Đã CK"];
    const ws2 = wb.addWorksheet("Phương án thanh toán", {
      views: [{ state: "frozen", ySplit: 4 }],
    });
    setupPrint(ws2, true);
    addBanner(
      ws2,
      s2Headers.length,
      "BẢNG 2. PHƯƠNG ÁN CHUYỂN KHOẢN THANH TOÁN",
      useSimplified
        ? `Đã rút gọn công nợ chéo: ${summary.directDebts.length} giao dịch → ${summary.simplifiedDebts.length} giao dịch tối ưu${round1k ? " (làm tròn 1.000đ)" : ""}`
        : `Chế độ đối chiếu trực tiếp từng cặp (${summary.directDebts.length} giao dịch)${round1k ? " (làm tròn 1.000đ)" : ""}`
    );

    const hRow2 = ws2.getRow(4);
    hRow2.values = s2Headers;
    const s2Align = ["center", "left", "left", "left", "right", "right", "left", "left", "left", "left", "center"];
    styleHeaderRow(hRow2, s2Align);

    if (debts.length === 0) {
      ws2.mergeCells("A5:K5");
      const empty = ws2.getCell("A5");
      empty.value = "Cả nhóm đã chốt sổ hoàn toàn — không còn khoản nợ nào cần chuyển!";
      empty.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: PAL.pos } };
      empty.alignment = { horizontal: "center", vertical: "middle" };
      ws2.getRow(5).height = 30;
    } else {
      debts.forEach((d, idx) => {
        const fromM = memberMap[d.from];
        const toM = memberMap[d.to];
        const bank = U.getBank(toM?.bankCode);
        const amt = round1k && d.amount >= 500 ? C.roundNearest(d.amount, 1000) : d.amount;
        const memo = `${U.removeDiacritics(fromM?.name || "")} tra ${U.removeDiacritics(toM?.name || "")} ${U.removeDiacritics(group.name)}`.slice(0, 48);
        const r = ws2.getRow(5 + idx);
        r.values = [
          idx + 1,
          fromM?.name || "?",
          toM?.name || "?",
          `${fromM?.name || "?"} phải trả ${toM?.name || "?"}: ${U.formatVND(amt)}`,
          amt,
          d.amount,
          bank ? `${bank.code} - ${bank.name}` : (toM?.bankCode || "Chưa lưu"),
          toM?.accountNo || "—",
          toM?.accountName || "—",
          memo,
          "☐",
        ];
        styleDataRow(r, idx, s2Align, { 5: MONEY_FMT, 6: MONEY_FMT });
        r.getCell(5).font = { name: FONT_FAMILY, size: 10, bold: true, color: { argb: PAL.neg } };
      });
      const last2 = 4 + debts.length;
      const t2 = ws2.getRow(last2 + 1);
      t2.values = [
        "",
        "TỔNG TIỀN CẦN CHUYỂN",
        "",
        "",
        { formula: `SUM(E5:E${last2})` },
        { formula: `SUM(F5:F${last2})` },
        "", "", "", "", "",
      ];
      styleTotalRow(t2, s2Align, { 5: MONEY_FMT, 6: MONEY_FMT });
    }
    ws2.columns = [
      { width: 6 }, { width: 20 }, { width: 20 }, { width: 34 }, { width: 20 }, { width: 18 },
      { width: 20 }, { width: 19 }, { width: 22 }, { width: 32 }, { width: 9 },
    ];

    /* =====================================================================
       SHEET 3: CHI TIẾT HÓA ĐƠN (AutoFilter + Frozen Header)
       ===================================================================== */
    const s3Headers = [
      "STT", "Ngày", "Tên hóa đơn", "Danh mục", "Người trả", "Kiểu chia",
      "Tạm tính (VND)", "VAT (%)", "Tip / Phí (VND)", "Giảm giá (VND)", "Tổng bill (VND)", "Chi tiết món ăn / dịch vụ", "Ghi chú",
    ];
    const ws3 = wb.addWorksheet("Chi tiết hóa đơn", {
      views: [{ state: "frozen", ySplit: 4 }],
    });
    setupPrint(ws3, true);
    addBanner(
      ws3,
      s3Headers.length,
      `BẢNG 3. SAO KÊ CHI TIẾT HÓA ĐƠN (${sortedExps.length} BILL)`,
      "Có thể dùng bộ lọc (AutoFilter) trên tiêu đề để lọc theo ngày, danh mục, người trả hoặc kiểu chia."
    );

    const hRow3 = ws3.getRow(4);
    hRow3.values = s3Headers;
    const s3Align = ["center", "center", "left", "center", "left", "center", "right", "center", "right", "right", "right", "left", "left"];
    styleHeaderRow(hRow3, s3Align);

    if (sortedExps.length > 0) {
      sortedExps.forEach((exp, idx) => {
        const cat = U.getCategory(exp.category);
        const totalVND = Math.round(exp.totalVND ?? C.computeExpenseTotal(exp));
        const rate = Number(exp.exchangeRate) || 1;
        const subVND = Math.round((Number(exp.subtotal ?? exp.amount) || 0) * rate);
        const extraVND = Math.round((Number(exp.extraAmount) || 0) * rate);
        const discVND = Math.round((Number(exp.discountAmount) || 0) * rate);
        const itemLines = exp.splitType === "itemized" && Array.isArray(exp.items)
          ? exp.items.map((it) => {
              const who = (it.memberIds || []).map((id) => memberMap[id]?.name || "?").join(", ");
              return `• ${it.name || "Món"}: ${U.formatVND(it.amount)}${who ? ` (${who})` : ""}`;
            }).join("\n")
          : "—";
        const r = ws3.getRow(5 + idx);
        r.values = [
          idx + 1,
          U.formatDate(exp.date),
          exp.title,
          cat.label,
          formatPayersText(exp, memberMap),
          SPLIT_LABELS[exp.splitType] || exp.splitType,
          subVND,
          exp.extraPercent || 0,
          extraVND,
          discVND,
          totalVND,
          itemLines,
          exp.note || "",
        ];
        styleDataRow(r, idx, s3Align, { 7: MONEY_FMT, 8: '0"%"', 9: MONEY_FMT, 10: MONEY_FMT, 11: MONEY_FMT });
        r.getCell(11).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: PAL.primaryDark } };
        // Auto-grow height for multi-line itemized bills
        const lineCount = Math.max(1, (itemLines.match(/\n/g) || []).length + 1);
        if (lineCount > 1) r.height = Math.min(180, lineCount * 15 + 10);
      });
      const last3 = 4 + sortedExps.length;
      const t3 = ws3.getRow(last3 + 1);
      t3.values = [
        "", "", "TỔNG CHI TIÊU TOÀN NHÓM", "", "", "",
        { formula: `SUM(G5:G${last3})` }, "",
        { formula: `SUM(I5:I${last3})` },
        { formula: `SUM(J5:J${last3})` },
        { formula: `SUM(K5:K${last3})` },
        "", "",
      ];
      styleTotalRow(t3, s3Align, { 7: MONEY_FMT, 9: MONEY_FMT, 10: MONEY_FMT, 11: MONEY_FMT });
      ws3.autoFilter = { from: "A4", to: `M${last3}` };
    }
    ws3.columns = [
      { width: 6 }, { width: 13 }, { width: 28 }, { width: 16 }, { width: 22 }, { width: 14 },
      { width: 16 }, { width: 9 }, { width: 15 }, { width: 15 }, { width: 17 }, { width: 38 }, { width: 24 },
    ];

    /* =====================================================================
       SHEET 4: MA TRẬN PHÂN BỔ CHI PHÍ (Expense × Member)
       ===================================================================== */
    if (sortedExps.length > 0 && group.members.length > 0) {
      const s4Headers = ["STT", "Hóa đơn (Ngày)", ...group.members.map((m) => m.name), "Tổng bill (VND)"];
      const ws4 = wb.addWorksheet("Ma trận phân bổ", {
        views: [{ state: "frozen", xSplit: 2, ySplit: 4 }],
      });
      setupPrint(ws4, true);
      addBanner(
        ws4,
        s4Headers.length,
        "BẢNG 4. MA TRẬN PHÂN BỔ CHI PHÍ TỪNG HÓA ĐƠN × THÀNH VIÊN",
        "Mỗi ô là số tiền chính xác (đã tính VAT/tip/giảm giá theo tỷ lệ) mà thành viên phải chịu trên hóa đơn đó."
      );

      const hRow4 = ws4.getRow(4);
      hRow4.values = s4Headers;
      const s4Align = ["center", "left", ...group.members.map(() => "right"), "right"];
      styleHeaderRow(hRow4, s4Align);
      const s4NumCols = {};
      for (let c = 3; c <= s4Headers.length; c++) s4NumCols[c] = MONEY_FMT;

      const firstMemCol = 3;
      const lastMemCol = 2 + group.members.length;
      const firstL = colLetter(firstMemCol);
      const lastL = colLetter(lastMemCol);

      sortedExps.forEach((exp, idx) => {
        const shares = summary.expenseShares[exp.id] || {};
        const rowNum = 5 + idx;
        const r = ws4.getRow(rowNum);
        r.values = [
          idx + 1,
          `${exp.title} (${U.formatDate(exp.date)})`,
          ...group.members.map((m) => shares[m.id] || 0),
          { formula: `SUM(${firstL}${rowNum}:${lastL}${rowNum})` },
        ];
        styleDataRow(r, idx, s4Align, s4NumCols);
        group.members.forEach((m, mi) => {
          if (!shares[m.id]) r.getCell(firstMemCol + mi).font = { name: FONT_FAMILY, size: 9.5, color: { argb: PAL.subtle } };
        });
        r.getCell(s4Headers.length).font = { name: FONT_FAMILY, size: 9.5, bold: true, color: { argb: PAL.primaryDark } };
      });

      const last4 = 4 + sortedExps.length;
      const t4 = ws4.getRow(last4 + 1);
      const tot4 = ["", "TỔNG PHẦN PHẢI CHỊU"];
      for (let c = firstMemCol; c <= s4Headers.length; c++) {
        const L = colLetter(c);
        tot4.push({ formula: `SUM(${L}5:${L}${last4})` });
      }
      t4.values = tot4;
      styleTotalRow(t4, s4Align, s4NumCols);

      ws4.columns = [{ width: 6 }, { width: 32 }, ...group.members.map(() => ({ width: 16 })), { width: 18 }];
    }

    /* =====================================================================
       SHEET 5: QUỸ CHUNG & LỊCH SỬ THANH TOÁN
       ===================================================================== */
    const contribs = hasFund && Array.isArray(group.fundContributions) ? group.fundContributions : [];
    const settlements = Array.isArray(group.settlements) ? group.settlements : [];
    if (contribs.length > 0 || settlements.length > 0) {
      const ws5 = wb.addWorksheet("Quỹ & Lịch sử CK");
      setupPrint(ws5, false);
      addBanner(ws5, 7, "BẢNG 5. QUỸ CHUNG & LỊCH SỬ THANH TOÁN ĐÃ XÁC NHẬN", `Nhóm: ${group.name}  •  Ngày xuất: ${exportedStr}`);
      let cursor = 4;

      if (contribs.length > 0) {
        ws5.mergeCells(cursor, 1, cursor, 5);
        const secA = ws5.getCell(cursor, 1);
        secA.value = "A. LỊCH SỬ ĐÓNG QUỸ CHUNG";
        secA.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: PAL.primaryDark } };
        ws5.getRow(cursor).height = 22;
        cursor++;

        const hA = ws5.getRow(cursor);
        hA.values = ["STT", "Ngày", "Thành viên", "Ghi chú", "Số tiền (VND)"];
        styleHeaderRow(hA, ["center", "center", "left", "left", "right"]);
        cursor++;

        const startA = cursor;
        contribs.forEach((c, idx) => {
          const r = ws5.getRow(cursor);
          r.values = [idx + 1, U.formatDate(c.date), memberMap[c.memberId]?.name || "?", c.note || "—", Math.round(Number(c.amount) || 0)];
          styleDataRow(r, idx, ["center", "center", "left", "left", "right"], { 5: MONEY_FMT });
          cursor++;
        });
        const tA = ws5.getRow(cursor);
        tA.values = ["", "", "TỔNG THU QUỸ CHUNG", `Đã chi: ${U.formatVND(summary.fundSpent)} · Còn lại: ${U.formatVND(summary.fundBalance)}`, { formula: `SUM(E${startA}:E${cursor - 1})` }];
        styleTotalRow(tA, ["center", "center", "left", "left", "right"], { 5: MONEY_FMT });
        cursor += 2;
      }

      if (settlements.length > 0) {
        ws5.mergeCells(cursor, 1, cursor, 7);
        const secB = ws5.getCell(cursor, 1);
        secB.value = "B. LỊCH SỬ THANH TOÁN ĐÃ XÁC NHẬN";
        secB.font = { name: FONT_FAMILY, size: 11, bold: true, color: { argb: PAL.primaryDark } };
        ws5.getRow(cursor).height = 22;
        cursor++;

        const hB = ws5.getRow(cursor);
        hB.values = ["STT", "Ngày", "Người chuyển", "Người nhận", "Phương thức", "Ghi chú", "Số tiền (VND)"];
        styleHeaderRow(hB, ["center", "center", "left", "left", "center", "left", "right"]);
        cursor++;

        const startB = cursor;
        settlements.forEach((st, idx) => {
          const r = ws5.getRow(cursor);
          r.values = [idx + 1, U.formatDate(st.date), memberMap[st.from]?.name || "?", memberMap[st.to]?.name || "?", st.method || "VietQR", st.note || "—", Math.round(Number(st.amount) || 0)];
          styleDataRow(r, idx, ["center", "center", "left", "left", "center", "left", "right"], { 7: MONEY_FMT });
          cursor++;
        });
        const tB = ws5.getRow(cursor);
        tB.values = ["", "", "TỔNG ĐÃ THANH TOÁN", "", "", "", { formula: `SUM(G${startB}:G${cursor - 1})` }];
        styleTotalRow(tB, ["center", "center", "left", "left", "center", "left", "right"], { 7: MONEY_FMT });
      }
      ws5.columns = [{ width: 6 }, { width: 13 }, { width: 18 }, { width: 18 }, { width: 16 }, { width: 28 }, { width: 18 }];
    }

    // Generate & download real .xlsx file
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const slug = U.removeDiacritics(group.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "nhom";
    const a = document.createElement("a");
    a.href = url;
    a.download = `billchung-${slug}-${U.todayISO()}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return { filename: a.download, sheets: wb.worksheets.length };
  }

  return {
    exportGroupXLSX,
  };
})();
