/* ==========================================================================
   Bill550 — Professional Print / PDF Settlement Report Engine
   Generates an audit-grade tabular financial statement with:
   1. Formal Header + KPI Strip
   2. Member Balance Summary Table (with Zero-Sum Total row)
   3. Simplified / Direct Settlement Plan Table (with bank STK & ☐ checkbox)
   4. Detailed Expense Ledger Table (with itemized dishes & VAT/discount)
   5. Expense × Member Allocation Matrix Table
   6. Fund Contributions & Confirmed Settlements Tables
   7. Clean Multi-page @media print rules & Interactive Preview Modal
   ========================================================================== */

window.BillReport = (function () {
  const U = window.BillUtils;
  const C = window.BillCalc;

  const SPLIT_LABELS = {
    equal: "Chia đều",
    itemized: "Theo món",
    exact: "Số tiền",
    percent: "Phần trăm",
    shares: "Theo suất",
  };

  function buildReportHTML(group, summary, opts = {}) {
    const useSimplified = opts.simplified !== false;
    const includeMatrix = opts.includeMatrix !== false;
    const round1k = Boolean(opts.round1k);
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m]));
    const now = new Date();
    const exportedAt = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}/${now.getFullYear()} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const reportCode = `BC-${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${Math.abs(group.name.length * 137 + group.expenses.length * 29) % 900 + 100}`;

    const debts = useSimplified ? summary.simplifiedDebts : summary.directDebts;
    const avgPerPerson = Math.round(summary.totalSpent / Math.max(1, group.members.length));
    const budgetPct = group.budget > 0 ? Math.round((summary.totalSpent / group.budget) * 100) : null;

    // Helper: format payer names
    function formatPayers(exp) {
      const totalVND = Math.round(exp.totalVND ?? C.computeExpenseTotal(exp));
      const raw = Array.isArray(exp.payers) && exp.payers.length ? exp.payers : [];
      if (!raw.length) return "—";
      const norm = C.allocateInteger(totalVND, raw.map((p) => ({ id: p.memberId, weight: Number(p.amount) || 0 })));
      return Object.entries(norm)
        .map(([pid, amt]) => {
          const name = pid === C.FUND_ID ? "Quỹ chung" : (memberMap[pid]?.name || "?");
          return Object.keys(norm).length > 1 ? `${U.escapeHTML(name)} (${U.formatVND(amt)})` : U.escapeHTML(name);
        })
        .join("<br/>");
    }

    // Check sums for audit row
    let sumPaid = 0, sumConsumed = 0, sumFundIn = 0, sumFundRefund = 0, sumSettledOut = 0, sumSettledIn = 0, sumBal = 0;
    const memberRows = group.members.map((m, idx) => {
      const paid = summary.paidByMember[m.id] || 0;
      const consumed = summary.consumedByMember[m.id] || 0;
      const fIn = summary.fundByMember[m.id] || 0;
      const fRef = summary.fundRefundShares[m.id] || 0;
      const sOut = summary.settledOut[m.id] || 0;
      const sIn = summary.settledIn[m.id] || 0;
      const bal = summary.balances[m.id] || 0;
      sumPaid += paid; sumConsumed += consumed; sumFundIn += fIn; sumFundRefund += fRef;
      sumSettledOut += sOut; sumSettledIn += sIn; sumBal += bal;

      const balClass = bal > 0 ? "rpt-pos" : bal < 0 ? "rpt-neg" : "rpt-zero";
      const balLabel = bal > 0 ? `+${U.formatVND(bal)}` : bal < 0 ? U.formatVND(bal) : "0đ";
      const statusText = bal > 0 ? "Nhận lại" : bal < 0 ? "Cần trả" : "Đã cân bằng";
      const bank = m.bankCode ? `${U.escapeHTML(m.bankCode)} · ${U.escapeHTML(m.accountNo || "")}` : "—";

      return `
        <tr>
          <td class="c">${idx + 1}</td>
          <td><strong>${U.escapeHTML(m.name)}</strong><div class="rpt-sub">${bank}</div></td>
          ${group.fundEnabled ? `<td class="r num">${U.formatVND(fIn)}</td>` : ""}
          <td class="r num">${U.formatVND(paid)}</td>
          <td class="r num">${U.formatVND(consumed)}</td>
          <td class="r num">${sOut ? U.formatVND(sOut) : "—"}</td>
          <td class="r num">${sIn ? U.formatVND(sIn) : "—"}</td>
          ${group.fundEnabled && summary.fundBalance > 0 ? `<td class="r num">${fRef ? U.formatVND(fRef) : "—"}</td>` : ""}
          <td class="r num ${balClass}"><strong>${balLabel}</strong><div class="rpt-sub">${statusText}</div></td>
        </tr>
      `;
    }).join("");

    // Debt rows
    const debtRows = debts.length === 0
      ? `<tr><td colspan="7" class="c rpt-empty">🎉 Cả nhóm đã chốt sổ hoàn toàn — không còn khoản nợ nào!</td></tr>`
      : debts.map((d, idx) => {
          const fromM = memberMap[d.from];
          const toM = memberMap[d.to];
          const displayAmt = round1k && d.amount >= 500 ? C.roundNearest(d.amount, 1000) : d.amount;
          const bankInfo = toM?.bankCode && toM?.accountNo
            ? `<strong>${U.escapeHTML(U.getBank(toM.bankCode)?.name || toM.bankCode)}</strong><div class="rpt-sub">${U.escapeHTML(toM.accountNo)}${toM.accountName ? " · " + U.escapeHTML(toM.accountName) : ""}</div>`
            : `<span class="rpt-muted">Chưa lưu STK</span>`;
          const memo = `${U.removeDiacritics(fromM?.name || "")} tra ${U.removeDiacritics(toM?.name || "")} ${U.removeDiacritics(group.name)}`.slice(0, 48);
          return `
            <tr>
              <td class="c">${idx + 1}</td>
              <td><strong>${U.escapeHTML(fromM?.name || "?")}</strong><div class="rpt-sub">Phải trả</div></td>
              <td><strong>${U.escapeHTML(toM?.name || "?")}</strong><div class="rpt-sub">${U.escapeHTML(fromM?.name || "?")} → ${U.escapeHTML(toM?.name || "?")}</div></td>
              <td class="r num rpt-neg"><strong>${U.formatVND(displayAmt)}</strong>${round1k && displayAmt !== d.amount ? `<div class="rpt-sub">Gốc: ${U.formatVND(d.amount)}</div>` : ""}</td>
              <td>${bankInfo}</td>
              <td class="rpt-mono">${U.escapeHTML(memo)}</td>
              <td class="c"><span class="rpt-checkbox"></span></td>
            </tr>
          `;
        }).join("");

    // Expense Ledger rows (chronological ascending or newest first — newest first matches app)
    const sortedExps = [...group.expenses].sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0));
    const expRows = sortedExps.length === 0
      ? `<tr><td colspan="7" class="c rpt-empty">Chưa có hóa đơn nào trong nhóm.</td></tr>`
      : sortedExps.map((exp, idx) => {
          const cat = U.getCategory(exp.category);
          const totalVND = Math.round(exp.totalVND ?? C.computeExpenseTotal(exp));
          const details = [];
          if (exp.splitType === "itemized" && Array.isArray(exp.items) && exp.items.length) {
            exp.items.forEach((it) => {
              const who = (it.memberIds || []).map((id) => memberMap[id]?.name || "?").join(", ");
              details.push(`• ${U.escapeHTML(it.name || "Món")}: ${U.formatVND(it.amount)}${who ? ` <em>(${U.escapeHTML(who)})</em>` : ""}`);
            });
          }
          const extras = [];
          if (exp.extraPercent) extras.push(`VAT/Phí +${exp.extraPercent}%`);
          if (exp.extraAmount) extras.push(`Tip/Phí +${U.formatVND(exp.extraAmount)}`);
          if (exp.discountAmount) extras.push(`Giảm giá −${U.formatVND(exp.discountAmount)}`);
          if (exp.currency && exp.currency !== "VND") extras.push(`Gốc ${U.formatCurrency(exp.subtotal || exp.amount, exp.currency)} (tỷ giá ${(exp.exchangeRate || 1).toLocaleString("vi-VN")})`);
          if (extras.length) details.push(extras.join(" · "));
          if (exp.note) details.push(`<em>Ghi chú: ${U.escapeHTML(exp.note)}</em>`);

          return `
            <tr>
              <td class="c">${idx + 1}</td>
              <td class="c num" style="white-space:nowrap;">${U.formatDate(exp.date)}</td>
              <td>
                <strong>${U.escapeHTML(exp.title)}</strong>
                ${details.length ? `<div class="rpt-details">${details.join("<br/>")}</div>` : ""}
              </td>
              <td class="c">${cat.emoji} ${U.escapeHTML(cat.label)}</td>
              <td>${formatPayers(exp)}</td>
              <td class="c"><span class="rpt-tag">${SPLIT_LABELS[exp.splitType] || exp.splitType}</span></td>
              <td class="r num"><strong>${U.formatVND(totalVND)}</strong></td>
            </tr>
          `;
        }).join("");

    // Allocation Matrix Table (Expense × Member)
    let matrixSection = "";
    if (includeMatrix && sortedExps.length > 0 && group.members.length > 0) {
      const colTotals = Object.fromEntries(group.members.map((m) => [m.id, 0]));
      const matrixRows = sortedExps.map((exp, idx) => {
        const shares = summary.expenseShares[exp.id] || {};
        const totalVND = Math.round(exp.totalVND ?? C.computeExpenseTotal(exp));
        const cells = group.members.map((m) => {
          const val = shares[m.id] || 0;
          colTotals[m.id] += val;
          return `<td class="r num ${val === 0 ? "rpt-muted" : ""}">${val > 0 ? U.formatVND(val) : "—"}</td>`;
        }).join("");
        return `
          <tr>
            <td class="c">${idx + 1}</td>
            <td><strong>${U.escapeHTML(exp.title)}</strong><div class="rpt-sub">${U.formatDate(exp.date)}</div></td>
            ${cells}
            <td class="r num"><strong>${U.formatVND(totalVND)}</strong></td>
          </tr>
        `;
      }).join("");

      matrixSection = `
        <section class="rpt-section rpt-page-break-auto">
          <h2 class="rpt-h2"><span>4</span> Ma trận phân bổ chi phí từng hóa đơn</h2>
          <p class="rpt-lead">Bảng đối chiếu số tiền chính xác mà mỗi thành viên chịu trên từng hóa đơn (đã bao gồm phân bổ VAT, tip và giảm giá theo tỷ lệ).</p>
          <div class="rpt-table-wrap">
            <table class="rpt-table rpt-table-compact">
              <thead>
                <tr>
                  <th class="c" style="width:32px;">#</th>
                  <th>Hóa đơn</th>
                  ${group.members.map((m) => `<th class="r">${U.escapeHTML(m.name)}</th>`).join("")}
                  <th class="r">Tổng bill</th>
                </tr>
              </thead>
              <tbody>${matrixRows}</tbody>
              <tfoot>
                <tr>
                  <td colspan="2"><strong>TỔNG PHẦN PHẢI CHỊU</strong></td>
                  ${group.members.map((m) => `<td class="r num"><strong>${U.formatVND(colTotals[m.id])}</strong></td>`).join("")}
                  <td class="r num"><strong>${U.formatVND(summary.totalSpent)}</strong></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      `;
    }

    // Fund Contributions & Settlements Tables (optional)
    const fundContribList = group.fundEnabled && Array.isArray(group.fundContributions) && group.fundContributions.length > 0
      ? `
        <div class="rpt-subcard">
          <h3>Lịch sử đóng quỹ chung</h3>
          <table class="rpt-table rpt-table-compact">
            <thead>
              <tr><th class="c" style="width:32px;">#</th><th>Ngày</th><th>Thành viên</th><th>Ghi chú</th><th class="r">Số tiền</th></tr>
            </thead>
            <tbody>
              ${group.fundContributions.map((c, i) => `
                <tr>
                  <td class="c">${i + 1}</td>
                  <td class="num">${U.formatDate(c.date)}</td>
                  <td><strong>${U.escapeHTML(memberMap[c.memberId]?.name || "?")}</strong></td>
                  <td>${U.escapeHTML(c.note || "—")}</td>
                  <td class="r num rpt-pos"><strong>+${U.formatVND(c.amount)}</strong></td>
                </tr>
              `).join("")}
            </tbody>
            <tfoot>
              <tr><td colspan="4"><strong>Tổng thu quỹ · Đã chi từ quỹ: ${U.formatVND(summary.fundSpent)} · Còn lại: ${U.formatVND(summary.fundBalance)}</strong></td><td class="r num"><strong>${U.formatVND(summary.fundTotalIn)}</strong></td></tr>
            </tfoot>
          </table>
        </div>
      `
      : "";

    const settledList = Array.isArray(group.settlements) && group.settlements.length > 0
      ? `
        <div class="rpt-subcard">
          <h3>Lịch sử thanh toán đã xác nhận</h3>
          <table class="rpt-table rpt-table-compact">
            <thead>
              <tr><th class="c" style="width:32px;">#</th><th>Ngày</th><th>Người chuyển</th><th>Người nhận</th><th>Phương thức</th><th>Ghi chú</th><th class="r">Số tiền</th></tr>
            </thead>
            <tbody>
              ${group.settlements.map((st, i) => `
                <tr>
                  <td class="c">${i + 1}</td>
                  <td class="num">${U.formatDate(st.date)}</td>
                  <td><strong>${U.escapeHTML(memberMap[st.from]?.name || "?")}</strong></td>
                  <td><strong>${U.escapeHTML(memberMap[st.to]?.name || "?")}</strong></td>
                  <td>${U.escapeHTML(st.method || "VietQR")}</td>
                  <td>${U.escapeHTML(st.note || "—")}</td>
                  <td class="r num"><strong>${U.formatVND(st.amount)}</strong></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `
      : "";

    const extraSectionNum = includeMatrix && sortedExps.length > 0 ? 5 : 4;
    const extrasSection = (fundContribList || settledList)
      ? `
        <section class="rpt-section">
          <h2 class="rpt-h2"><span>${extraSectionNum}</span> Quỹ chung & Lịch sử thanh toán</h2>
          ${fundContribList}
          ${settledList}
        </section>
      `
      : "";

    const debtHint = useSimplified
      ? (summary.directDebts.length > summary.simplifiedDebts.length
          ? `Đã tối ưu gộp nợ chéo từ ${summary.directDebts.length} giao dịch xuống còn ${summary.simplifiedDebts.length} giao dịch (giảm ${Math.round(((summary.directDebts.length - summary.simplifiedDebts.length) / Math.max(1, summary.directDebts.length)) * 100)}%).`
          : `Phương án thanh toán tối ưu gồm ${summary.simplifiedDebts.length} giao dịch chuyển khoản.`)
      : `Chế độ đối chiếu trực tiếp từng cặp hóa đơn (${summary.directDebts.length} giao dịch).`;

    return `
      <article class="rpt-doc">
        <header class="rpt-header">
          <div class="rpt-brand">
            <img src="app-icon-192.png?v=25" alt="Bill550" class="rpt-logo" style="object-fit:cover;" />
            <div>
              <div class="rpt-kicker">BÁO CÁO QUYẾT TOÁN CHI TIÊU HỘI NHÓM</div>
              <h1 class="rpt-title">${U.escapeHTML(group.emoji || "🧾")} ${U.escapeHTML(group.name)}</h1>
              ${group.description ? `<p class="rpt-desc">${U.escapeHTML(group.description)}</p>` : ""}
            </div>
          </div>
          <div class="rpt-meta">
            <div><span>Mã báo cáo</span><strong>${reportCode}</strong></div>
            <div><span>Ngày xuất</span><strong>${exportedAt}</strong></div>
            <div><span>Quy mô</span><strong>${group.members.length} người · ${group.expenses.length} hóa đơn</strong></div>
            <div><span>Đơn vị tiền</span><strong>VND (₫)</strong></div>
          </div>
        </header>

        <section class="rpt-kpi-grid">
          <div class="rpt-kpi rpt-kpi-primary">
            <span>Tổng chi tiêu</span>
            <strong class="num">${U.formatVND(summary.totalSpent)}</strong>
            <small>${group.expenses.length} hóa đơn đã ghi nhận</small>
          </div>
          <div class="rpt-kpi">
            <span>Trung bình / người</span>
            <strong class="num">${U.formatVND(avgPerPerson)}</strong>
            <small>Tính trên ${group.members.length} thành viên</small>
          </div>
          <div class="rpt-kpi">
            <span>${group.fundEnabled ? "Số dư quỹ chung" : "Ngân sách nhóm"}</span>
            <strong class="num">${group.fundEnabled ? U.formatVND(summary.fundBalance) : (group.budget > 0 ? U.formatVND(group.budget) : "Không giới hạn")}</strong>
            <small>${group.fundEnabled ? `Thu ${U.formatShortVND(summary.fundTotalIn)} · Chi ${U.formatShortVND(summary.fundSpent)}` : (budgetPct !== null ? `Đã dùng ${budgetPct}% ngân sách` : "Chưa đặt hạn mức")}</small>
          </div>
          <div class="rpt-kpi">
            <span>Cần chuyển khoản</span>
            <strong class="num">${debts.length} lần</strong>
            <small>${debts.length === 0 ? "Đã chốt sổ xong ✓" : (useSimplified ? "Đã tối ưu gộp nợ chéo" : "Chế độ trực tiếp")}</small>
          </div>
        </section>

        <section class="rpt-section">
          <h2 class="rpt-h2"><span>1</span> Bảng cân đối tài chính từng thành viên</h2>
          <p class="rpt-lead">Công thức: Số dư = Đã ứng trả ${group.fundEnabled ? "+ Đóng quỹ " : ""}− Phần phải chịu + Đã chuyển trả − Đã nhận về${group.fundEnabled && summary.fundBalance > 0 ? " − Hoàn quỹ dư" : ""}.</p>
          <div class="rpt-table-wrap">
            <table class="rpt-table">
              <thead>
                <tr>
                  <th class="c" style="width:32px;">#</th>
                  <th>Thành viên</th>
                  ${group.fundEnabled ? `<th class="r">Đóng quỹ</th>` : ""}
                  <th class="r">Đã ứng trả</th>
                  <th class="r">Phần chịu</th>
                  <th class="r">Đã trả nợ</th>
                  <th class="r">Đã nhận</th>
                  ${group.fundEnabled && summary.fundBalance > 0 ? `<th class="r">Hoàn quỹ</th>` : ""}
                  <th class="r">Số dư cuối</th>
                </tr>
              </thead>
              <tbody>${memberRows}</tbody>
              <tfoot>
                <tr>
                  <td colspan="2"><strong>TỔNG CỘNG (Đối soát = 0đ)</strong></td>
                  ${group.fundEnabled ? `<td class="r num"><strong>${U.formatVND(sumFundIn)}</strong></td>` : ""}
                  <td class="r num"><strong>${U.formatVND(sumPaid)}</strong></td>
                  <td class="r num"><strong>${U.formatVND(sumConsumed)}</strong></td>
                  <td class="r num"><strong>${sumSettledOut ? U.formatVND(sumSettledOut) : "—"}</strong></td>
                  <td class="r num"><strong>${sumSettledIn ? U.formatVND(sumSettledIn) : "—"}</strong></td>
                  ${group.fundEnabled && summary.fundBalance > 0 ? `<td class="r num"><strong>${U.formatVND(sumFundRefund)}</strong></td>` : ""}
                  <td class="r num"><strong>${U.formatVND(sumBal)}</strong></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        <section class="rpt-section">
          <h2 class="rpt-h2"><span>2</span> Phương án chuyển khoản thanh toán</h2>
          <p class="rpt-lead">${debtHint}${round1k ? " Đã làm tròn số tiền chẵn 1.000đ để dễ chuyển khoản." : ""}</p>
          <div class="rpt-table-wrap">
            <table class="rpt-table">
              <thead>
                <tr>
                  <th class="c" style="width:32px;">#</th>
                  <th>Người nợ (Phải trả)</th>
                  <th>Người nhận (Được trả)</th>
                  <th class="r">Số tiền phải trả</th>
                  <th>Ngân hàng / STK nhận</th>
                  <th>Nội dung chuyển khoản</th>
                  <th class="c" style="width:52px;">Đã CK</th>
                </tr>
              </thead>
              <tbody>${debtRows}</tbody>
            </table>
          </div>
        </section>

        <section class="rpt-section">
          <h2 class="rpt-h2"><span>3</span> Bảng kê chi tiết hóa đơn (${sortedExps.length})</h2>
          <div class="rpt-table-wrap">
            <table class="rpt-table">
              <thead>
                <tr>
                  <th class="c" style="width:32px;">#</th>
                  <th class="c" style="width:82px;">Ngày</th>
                  <th>Tên hóa đơn & chi tiết món</th>
                  <th class="c" style="width:110px;">Danh mục</th>
                  <th>Người trả</th>
                  <th class="c" style="width:76px;">Kiểu chia</th>
                  <th class="r" style="width:105px;">Số tiền</th>
                </tr>
              </thead>
              <tbody>${expRows}</tbody>
              <tfoot>
                <tr>
                  <td colspan="6"><strong>TỔNG CHI TIÊU TOÀN NHÓM</strong></td>
                  <td class="r num"><strong>${U.formatVND(summary.totalSpent)}</strong></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        ${matrixSection}
        ${extrasSection}

        <footer class="rpt-footer">
          <div>
            <strong>Bill550 — Chia tiền hội nhóm thông minh</strong>
            <div>Báo cáo được đối soát bằng thuật toán Largest Remainder &amp; Minimum Cash Flow (sai số 0đ).</div>
          </div>
          <div class="rpt-sign">
            <div>Người lập báo cáo</div>
            <div class="rpt-sign-line">Ký &amp; ghi rõ họ tên</div>
          </div>
        </footer>
      </article>
    `;
  }

  function ensurePrintHost() {
    let host = document.getElementById("billchung-print-host");
    if (!host) {
      host = document.createElement("div");
      host.id = "billchung-print-host";
      host.className = "billchung-print-host";
      document.body.appendChild(host);
    }
    return host;
  }

  function setPageOrientation(orientation) {
    let styleEl = document.getElementById("billchung-print-page-style");
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "billchung-print-page-style";
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `@media print { @page { size: A4 ${orientation === "landscape" ? "landscape" : "portrait"}; margin: 10mm 11mm 12mm; } }`;
  }

  function printGroupReport(group, summary, opts = {}) {
    const host = ensurePrintHost();
    setPageOrientation(opts.orientation || (group.members.length >= 6 && opts.includeMatrix !== false ? "landscape" : "portrait"));
    host.innerHTML = buildReportHTML(group, summary, opts);
    document.body.classList.add("is-printing-report");
    const prevTitle = document.title;
    document.title = `Bao-cao-quyet-toan-${U.removeDiacritics(group.name).replace(/[^a-zA-Z0-9]+/g, "-")}-${U.todayISO()}`;

    const cleanup = () => {
      document.body.classList.remove("is-printing-report");
      document.title = prevTitle;
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);

    setTimeout(() => {
      window.print();
      setTimeout(cleanup, 1200);
    }, 100);
  }

  function openPreviewModal(group, summary, initialOpts = {}) {
    const opts = {
      simplified: initialOpts.simplified !== false,
      includeMatrix: group.expenses.length > 0,
      round1k: Boolean(initialOpts.round1k),
      orientation: group.members.length >= 6 ? "landscape" : "portrait",
    };

    const root = document.getElementById("modal-root");
    if (!root) {
      printGroupReport(group, summary, opts);
      return;
    }

    function close() {
      root.innerHTML = "";
      document.body.style.overflow = "";
    }

    root.innerHTML = `
      <div class="modal-backdrop" id="report-preview-backdrop">
        <div class="modal-panel" style="max-width:1120px;width:96%;max-height:calc(100vh - 24px);" role="dialog" aria-modal="true">
          <div class="modal-head">
            <div>
              <h2 style="margin:0;">📄 Xem trước báo cáo PDF chuyên nghiệp</h2>
              <div class="fs-xs text-muted">Chọn “Lưu dưới dạng PDF” (Save as PDF) trong hộp thoại in để xuất file PDF chuẩn bảng biểu.</div>
            </div>
            <button type="button" class="btn-icon" data-rpt-close aria-label="Đóng">✕</button>
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding:10px 18px;border-bottom:1px solid var(--border-subtle);background:var(--bg-surface-muted);">
            <div class="row-wrap" style="gap:12px;">
              <div class="segmented" id="rpt-mode-seg">
                <button type="button" data-rpt-mode="s" class="${opts.simplified ? "active" : ""}">Tối ưu nợ</button>
                <button type="button" data-rpt-mode="d" class="${!opts.simplified ? "active" : ""}">Trực tiếp</button>
              </div>
              <div class="segmented" id="rpt-orient-seg">
                <button type="button" data-rpt-ori="portrait" class="${opts.orientation === "portrait" ? "active" : ""}">A4 Dọc</button>
                <button type="button" data-rpt-ori="landscape" class="${opts.orientation === "landscape" ? "active" : ""}">A4 Ngang</button>
              </div>
              <label class="row fs-xs fw-700" style="gap:6px;cursor:pointer;">
                <input type="checkbox" id="rpt-chk-matrix" ${opts.includeMatrix ? "checked" : ""} /> Ma trận phân bổ
              </label>
              <label class="row fs-xs fw-700" style="gap:6px;cursor:pointer;">
                <input type="checkbox" id="rpt-chk-round" ${opts.round1k ? "checked" : ""} /> Làm tròn 1.000đ
              </label>
            </div>
          </div>

          <div class="modal-body" style="background:#e2e8f0;padding:18px;overflow:auto;">
            <div id="rpt-preview-sheet" class="rpt-preview-paper ${opts.orientation}">
              ${buildReportHTML(group, summary, opts)}
            </div>
          </div>

          <div class="modal-foot">
            <button type="button" class="btn btn-secondary" data-rpt-close>Đóng</button>
            <button type="button" class="btn btn-primary" id="rpt-print-now-btn">🖨️ Xuất PDF / In ngay</button>
          </div>
        </div>
      </div>
    `;
    document.body.style.overflow = "hidden";

    function rerender() {
      const sheet = document.getElementById("rpt-preview-sheet");
      if (!sheet) return;
      sheet.className = `rpt-preview-paper ${opts.orientation}`;
      sheet.innerHTML = buildReportHTML(group, summary, opts);
    }

    document.getElementById("report-preview-backdrop").addEventListener("click", (e) => {
      if (e.target.id === "report-preview-backdrop") close();
    });
    root.querySelectorAll("[data-rpt-close]").forEach((b) => b.addEventListener("click", close));
    root.querySelectorAll("[data-rpt-mode]").forEach((b) => {
      b.onclick = () => {
        opts.simplified = b.dataset.rptMode === "s";
        root.querySelectorAll("[data-rpt-mode]").forEach((x) => x.classList.toggle("active", x === b));
        rerender();
      };
    });
    root.querySelectorAll("[data-rpt-ori]").forEach((b) => {
      b.onclick = () => {
        opts.orientation = b.dataset.rptOri;
        root.querySelectorAll("[data-rpt-ori]").forEach((x) => x.classList.toggle("active", x === b));
        rerender();
      };
    });
    document.getElementById("rpt-chk-matrix").onchange = (e) => {
      opts.includeMatrix = e.target.checked;
      rerender();
    };
    document.getElementById("rpt-chk-round").onchange = (e) => {
      opts.round1k = e.target.checked;
      rerender();
    };
    document.getElementById("rpt-print-now-btn").onclick = () => {
      close();
      printGroupReport(group, summary, opts);
    };
  }

  return {
    buildReportHTML,
    printGroupReport,
    openPreviewModal,
  };
})();
