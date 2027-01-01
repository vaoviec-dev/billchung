/* ==========================================================================
   BillChung — Lightweight Pure SVG Charts (Zero CDN / Offline Ready)
   - Donut chart (Chi tiêu theo danh mục)
   - Grouped bar chart (Đã chi vs Phần phải chịu)
   - Daily spending spark/column chart (Xu hướng theo ngày)
   ========================================================================== */

window.BillCharts = (function () {
  const { getCategory, formatVND, formatShortVND, formatDate, escapeHTML } = window.BillUtils;

  function renderCategoryDonut(categoryTotals, totalSpent) {
    const entries = Object.entries(categoryTotals || {})
      .filter(([, amt]) => amt > 0)
      .sort((a, b) => b[1] - a[1]);

    if (!entries.length || totalSpent <= 0) {
      return `<div class="empty-state" style="padding:20px 0;"><p class="fs-sm">Chưa có dữ liệu chi tiêu để vẽ biểu đồ.</p></div>`;
    }

    const size = 168;
    const stroke = 26;
    const radius = (size - stroke) / 2;
    const cx = size / 2;
    const cy = size / 2;
    const circ = 2 * Math.PI * radius;

    let offset = 0;
    const circles = entries.map(([catId, amt]) => {
      const cat = getCategory(catId);
      const frac = amt / totalSpent;
      const len = Math.max(2, frac * circ);
      const svg = `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="${cat.color}" stroke-width="${stroke}" stroke-dasharray="${len.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" />`;
      offset += frac * circ;
      return svg;
    }).join("");

    const legend = entries.map(([catId, amt]) => {
      const cat = getCategory(catId);
      const pct = Math.round((amt / totalSpent) * 100);
      return `
        <div class="legend-item">
          <div class="row" style="gap:8px;min-width:0;">
            <span class="legend-dot" style="background:${cat.color}"></span>
            <span class="truncate">${cat.emoji} ${escapeHTML(cat.label)}</span>
          </div>
          <div class="money fw-700" style="white-space:nowrap;">${formatShortVND(amt)} <span class="text-muted fs-xs">(${pct}%)</span></div>
        </div>
      `;
    }).join("");

    return `
      <div class="chart-wrap">
        <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="flex-shrink:0;">
          <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="var(--bg-surface-hover)" stroke-width="${stroke}" />
          ${circles}
          <text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="var(--text-tertiary)" font-size="11" font-weight="600">Tổng chi</text>
          <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="var(--text-primary)" font-size="16" font-weight="800">${formatShortVND(totalSpent)}</text>
        </svg>
        <div class="chart-legend">${legend}</div>
      </div>
    `;
  }

  function renderPaidVsShareBars(members, paidByMember, consumedByMember) {
    if (!members.length) return "";
    const maxVal = Math.max(
      1,
      ...members.map((m) => Math.max(paidByMember[m.id] || 0, consumedByMember[m.id] || 0))
    );

    const rows = members.map((m) => {
      const paid = paidByMember[m.id] || 0;
      const share = consumedByMember[m.id] || 0;
      const paidPct = Math.round((paid / maxVal) * 100);
      const sharePct = Math.round((share / maxVal) * 100);
      return `
        <div style="display:flex;flex-direction:column;gap:5px;">
          <div class="row-between fs-sm">
            <span class="fw-700">${escapeHTML(m.name)}</span>
            <span class="text-muted money fs-xs">Đã ứng: <strong style="color:var(--color-primary-600)">${formatVND(paid)}</strong> · Phần tiêu: <strong>${formatVND(share)}</strong></span>
          </div>
          <div style="display:flex;flex-direction:column;gap:3px;">
            <div style="height:8px;border-radius:99px;background:var(--bg-surface-muted);overflow:hidden;">
              <div style="height:100%;width:${paidPct}%;border-radius:99px;background:var(--color-primary-500);"></div>
            </div>
            <div style="height:8px;border-radius:99px;background:var(--bg-surface-muted);overflow:hidden;">
              <div style="height:100%;width:${sharePct}%;border-radius:99px;background:#f59e0b;"></div>
            </div>
          </div>
        </div>
      `;
    }).join("");

    return `
      <div class="stack-sm">
        <div class="row-wrap fs-xs text-muted mb-2">
          <span class="row" style="gap:5px;"><span class="legend-dot" style="background:var(--color-primary-500)"></span>Đã ứng trả</span>
          <span class="row" style="gap:5px;"><span class="legend-dot" style="background:#f59e0b"></span>Phần tiêu thực tế</span>
        </div>
        ${rows}
      </div>
    `;
  }

  function renderDailyChart(dailyTotals) {
    const entries = Object.entries(dailyTotals || {})
      .filter(([, amt]) => amt > 0)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-10);

    if (!entries.length) {
      return `<div class="empty-state" style="padding:20px 0;"><p class="fs-sm">Chưa có dữ liệu theo ngày.</p></div>`;
    }

    const maxVal = Math.max(1, ...entries.map(([, amt]) => amt));
    const cols = entries.map(([date, amt]) => {
      const hPct = Math.max(8, Math.round((amt / maxVal) * 100));
      const shortDate = formatDate(date).slice(0, 5);
      return `
        <div style="flex:1;min-width:34px;display:flex;flex-direction:column;align-items:center;gap:6px;" title="${escapeHTML(formatDate(date))}: ${escapeHTML(formatVND(amt))}">
          <span class="fs-xs fw-700 money text-muted">${formatShortVND(amt)}</span>
          <div style="width:100%;max-width:38px;height:120px;display:flex;align-items:flex-end;justify-content:center;background:var(--bg-surface-muted);border-radius:10px;padding:4px;">
            <div style="width:100%;height:${hPct}%;border-radius:7px;background:linear-gradient(180deg,var(--color-primary-400),var(--color-primary-700));"></div>
          </div>
          <span class="fs-xs text-muted">${shortDate}</span>
        </div>
      `;
    }).join("");

    return `<div style="display:flex;gap:8px;overflow-x:auto;padding-bottom:4px;">${cols}</div>`;
  }

  return {
    renderCategoryDonut,
    renderPaidVsShareBars,
    renderDailyChart,
  };
})();
