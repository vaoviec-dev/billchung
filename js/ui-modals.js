/* ==========================================================================
   BillChung — Interactive Modals
   Expense Editor (5 split modes + multi-payer + VAT/discount + receipt + smart paste),
   Settle & VietQR, Group, Member (bank info), Fund Contribution, Share/Export
   ========================================================================== */

window.BillModals = (function () {
  const U = window.BillUtils;
  const C = window.BillCalc;

  function close() {
    const root = document.getElementById("modal-root");
    if (root) root.innerHTML = "";
    document.body.style.overflow = "";
  }

  function mount(html, opts = {}) {
    const root = document.getElementById("modal-root");
    const sizeClass = opts.size === "lg" ? "modal-lg" : opts.size === "sm" ? "modal-sm" : "";
    root.innerHTML = `
      <div class="modal-backdrop" id="active-modal-backdrop">
        <div class="modal-panel ${sizeClass}" role="dialog" aria-modal="true">
          ${html}
        </div>
      </div>
    `;
    document.body.style.overflow = "hidden";
    const backdrop = document.getElementById("active-modal-backdrop");
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) close();
    });
    root.querySelectorAll("[data-modal-close]").forEach((btn) => {
      btn.addEventListener("click", close);
    });
    return root;
  }

  /* ------------------------------------------------------------------------
     1. EXPENSE MODAL (Add / Edit)
     ------------------------------------------------------------------------ */
  function openExpenseModal(group, existingExpense, summary, onSave, opts = {}) {
    const isEdit = Boolean(existingExpense) && !opts.isNew;
    let activeGroup = group;
    let activeSummary = summary;
    let members = activeGroup.members;
    const allGroups = window.BillApp?.getState?.()?.groups || [activeGroup];
    const myMember = window.BillStore?.getGroupMemberForCurrentUser?.(
      group,
      window.BillApp?.getState?.()?.currentUserName
    );
    const defaultPayerId = myMember?.id || members[0]?.id || "";
    const curDefault = group.currency || "VND";

    const TITLE_PRESETS = [
      { title: "Ăn trưa", category: "food", emoji: "🍱" },
      { title: "Lẩu / Nướng", category: "food", emoji: "🍲" },
      { title: "Bia / Nhậu", category: "drink", emoji: "🍻" },
      { title: "Cà phê", category: "drink", emoji: "☕" },
      { title: "Karaoke", category: "fun", emoji: "🎤" },
      { title: "Grab / Xe", category: "transport", emoji: "🚗" },
      { title: "Gửi xe", category: "transport", emoji: "🅿️" },
      { title: "Tiền sân", category: "sport", emoji: "🏸" },
    ];
    let lastPresetTitle = null;

    // Working draft state
    const draft = existingExpense
      ? JSON.parse(JSON.stringify(existingExpense))
      : {
          id: U.uid("exp"),
          title: "",
          category: "food",
          date: U.todayISO(),
          currency: curDefault,
          exchangeRate: (U.CURRENCIES[curDefault] || U.CURRENCIES.VND).defaultRate,
          subtotal: 0,
          amount: 0,
          extraPercent: 0,
          extraAmount: 0,
          discountAmount: 0,
          payers: [{ memberId: "", amount: 0 }],
          splitType: "equal",
          participants: members.map((m) => m.id),
          splitData: Object.fromEntries(members.map((m) => [m.id, 1])),
          items: [
            { id: U.uid("item"), name: "", amount: 0, memberIds: [], perPerson: null, splitMode: null },
          ],
          note: "",
          receiptImage: "",
        };

    if (!Array.isArray(draft.payers) || !draft.payers.length) {
      draft.payers = [{ memberId: defaultPayerId, amount: draft.subtotal || draft.amount || 0 }];
    }
    if (!Array.isArray(draft.participants) || !draft.participants.length) {
      draft.participants = members.map((m) => m.id);
    }
    if (!draft.splitData) draft.splitData = {};
    if (!Array.isArray(draft.items) || !draft.items.length) {
      draft.items = [{ id: U.uid("item"), name: "", amount: 0, memberIds: [], perPerson: null, splitMode: null }];
    } else if (!isEdit) {
      draft.items = draft.items.map((it) => ({ ...it, perPerson: null, splitMode: null, memberIds: Array.isArray(it.memberIds) ? it.memberIds : [] }));
    }
    if (draft.subtotal == null) draft.subtotal = draft.amount || 0;
    let multiPayerMode = draft.payers.length > 1;
    let showExtras = Boolean(draft.extraPercent || draft.extraAmount || draft.discountAmount);
    let showSmartPaste = false;
    let itemizedTargetTotal = Math.round(Number(draft.printedTotal) || 0);

    const memberOptions = (selectedId) => {
      const placeholder = `<option value="" ${!selectedId ? "selected" : ""}>-- Chọn người trả tiền --</option>`;
      const opts = members
        .map((m) => `<option value="${m.id}" ${m.id === selectedId ? "selected" : ""}>${U.escapeHTML(m.name)}</option>`)
        .join("");
      const fundOpt = activeGroup.fundEnabled
        ? `<option value="${C.FUND_ID}" ${selectedId === C.FUND_ID ? "selected" : ""}>🏦 Quỹ chung (còn ${U.formatShortVND(activeSummary?.fundBalance || 0)})</option>`
        : "";
      const addOpt = `<option value="__add_new__">＋ Thêm người trả mới...</option>`;
      return placeholder + fundOpt + opts + addOpt;
    };

    function computeDraftTotalForeign() {
      const base = draft.splitType === "itemized"
        ? (C.computeItemizedBase ? C.computeItemizedBase(draft.items) : draft.items.reduce((s, it) => s + (Number(it.amount) || 0), 0))
        : (Number(draft.subtotal) || 0);
      const extraPct = Number(draft.extraPercent) || 0;
      const extraAmt = Number(draft.extraAmount) || 0;
      const disc = Number(draft.discountAmount) || 0;
      return Math.max(0, base + extraAmt + (base * extraPct) / 100 - disc);
    }

    function computeDraftTotalVND() {
      return Math.round(computeDraftTotalForeign() * (Number(draft.exchangeRate) || 1));
    }

    function syncSinglePayerAmount() {
      if (!multiPayerMode && draft.payers.length === 1) {
        draft.payers[0].amount = computeDraftTotalVND();
      }
    }

    function renderSplitEditor() {
      const totalForeign = computeDraftTotalForeign();
      const totalVND = computeDraftTotalVND();
      const rate = Number(draft.exchangeRate) || 1;

      if (draft.splitType === "equal") {
        const count = draft.participants.length;
        const per = count > 0 ? Math.round(totalVND / count) : 0;
        const showSubgroupPresets = members.length >= 3;
        return `
          <div class="row-between mb-2" style="flex-wrap:wrap;gap:6px;">
            <span class="fs-xs text-muted">Chọn người tham gia (${count}/${members.length}) · ~<strong>${U.formatVND(per)}</strong>/người</span>
            <div class="row-wrap" style="gap:4px;">
              <button type="button" class="btn btn-xs btn-ghost" data-act="eq-all">Tất cả</button>
              ${showSubgroupPresets ? `
                <button type="button" class="btn btn-xs btn-soft" data-act="eq-payer-only" title="Chỉ chia cho người đã trả tiền">Chỉ người trả</button>
                <button type="button" class="btn btn-xs btn-soft" data-act="eq-invert" title="Đảo danh sách đang chọn">Đảo chọn</button>
              ` : ""}
              <button type="button" class="btn btn-xs btn-ghost" data-act="eq-none">Bỏ chọn</button>
              <button type="button" class="btn btn-xs btn-soft" data-act="quick-add-mem" title="Thêm thành viên mới vào nhóm">＋ Thêm TV</button>
            </div>
          </div>
          <div class="chip-grid">
            ${members.map((m) => {
              const sel = draft.participants.includes(m.id);
              return `
                <button type="button" class="chip-toggle ${sel ? "selected" : ""}" data-act="eq-toggle" data-id="${m.id}">
                  ${U.renderAvatarHTML(m, { sizeClass: "avatar-sm", extraStyle: m.avatarImage || m.avatarEmoji ? "width:22px;height:22px;border:none;" : "width:22px;height:22px;font-size:0.65rem;border:none;" })}
                  ${U.escapeHTML(m.name)}
                </button>
              `;
            }).join("")}
          </div>
        `;
      }

      if (draft.splitType === "itemized") {
        return `
          <div class="row-between mb-2">
            <span class="fs-xs text-muted">Nhập từng món và tích người cùng ăn/uống. VAT & giảm giá tự chia theo tỷ lệ.</span>
            <button type="button" class="btn btn-xs btn-soft" data-act="toggle-paste">📋 Dán hóa đơn nhanh</button>
          </div>
          ${showSmartPaste ? `
            <div class="item-card mb-3" style="background:var(--color-primary-50);border-color:var(--color-primary-200);">
              <label class="form-label fs-xs">Dán danh sách món (mỗi dòng 1 món, hỗ trợ 450k, 1.2tr...)</label>
              <textarea class="textarea" id="smart-paste-text" placeholder="Ví dụ:&#10;Lẩu thái 450k&#10;10 lon bia 240k&#10;Nước ngọt 45.000"></textarea>
              <div class="row" style="justify-content:flex-end;">
                <button type="button" class="btn btn-xs btn-primary" data-act="apply-paste">Tách món tự động</button>
              </div>
            </div>
          ` : ""}
          <div class="stack-sm">
            ${draft.items.map((it, idx) => {
              const sm = it.splitMode || (it.perPerson === true ? "each" : (it.perPerson === false ? "even" : null));
              const modeChosen = sm === "even" || sm === "each" || sm === "single";
              const isEven = sm === "even";
              const isEach = sm === "each";
              const isSingle = sm === "single";
              const selCount = (it.memberIds || []).length;
              const effTotal = isEach ? (Number(it.amount) || 0) * selCount : (Number(it.amount) || 0);
              const unselectedStyle = "border:1.5px solid var(--border-strong,#cbd5e1);border-radius:10px;background:var(--bg-surface,#fff);color:var(--text-primary,#334155);font-weight:700;";
              const selectedStyle = "border:1.5px solid var(--color-primary-600,#0d9488);border-radius:10px;background:var(--color-primary-600,#0d9488);color:#fff;font-weight:800;";
              return `
              <div class="item-card" data-item-idx="${idx}">
                <div class="row" style="gap:8px;">
                  <input class="input flex-1" style="height:36px;" data-item-field="name" data-idx="${idx}" placeholder="Tên món (VD: Phở, Bia...)" value="${U.escapeHTML(it.name)}" />
                  <input class="input money" style="height:36px;width:128px;text-align:right;" inputmode="text" autocapitalize="off" autocorrect="off" data-item-field="amount" data-idx="${idx}" placeholder="VD: 50k, 1.5tr" value="${it.amount ? it.amount : ""}" />
                  ${draft.items.length > 1 ? `<button type="button" class="btn-icon" style="width:32px;height:32px;" data-act="del-item" data-idx="${idx}" title="Xóa món">✕</button>` : ""}
                </div>
                <div class="row mt-2" style="gap:6px;">
                  <button type="button" class="btn btn-xs flex-1" data-act="item-mode-set" data-val="even" data-idx="${idx}" style="padding:7px 6px;justify-content:center;font-size:0.74rem;${isEven ? selectedStyle : unselectedStyle}">Chia đều</button>
                  <button type="button" class="btn btn-xs flex-1" data-act="item-mode-set" data-val="each" data-idx="${idx}" style="padding:7px 6px;justify-content:center;font-size:0.74rem;${isEach ? selectedStyle : unselectedStyle}">Đồng giá</button>
                  <button type="button" class="btn btn-xs flex-1" data-act="item-mode-set" data-val="single" data-idx="${idx}" style="padding:7px 6px;justify-content:center;font-size:0.74rem;${isSingle ? selectedStyle : unselectedStyle}">Chia lẻ</button>
                </div>
                <div class="fs-xs text-muted mt-1" style="line-height:1.42;font-size:0.68rem;">
                  <div>• <strong>Chia đều</strong>: Tổng giá món chia đều cho toàn bộ thành viên.</div>
                  <div>• <strong>Đồng giá</strong>: Nhân giá gốc món đó theo số người được chọn.</div>
                  <div>• <strong>Chia lẻ</strong>: Tổng tiền món chia cho đúng người sử dụng món.</div>
                </div>
                ${!modeChosen
                  ? `<div class="fs-xs mt-1 fw-700" style="color:var(--color-warning-600,#d97706);">⚠️ Bắt buộc chọn 1 trong 3 cách chia ở trên</div>`
                  : `<div class="fs-xs text-muted money mt-1">${isEach ? `${selCount} × ${U.formatShortVND(it.amount || 0)} = <strong>${U.formatShortVND(effTotal)}</strong>` : (selCount > 0 ? `${U.formatShortVND((it.amount || 0) / selCount)}/người (${selCount} người)` : "")}</div>`}
                <div class="chip-grid mt-1">
                  ${members.map((m) => {
                    const sel = (it.memberIds || []).includes(m.id);
                    return `<button type="button" class="chip-toggle item-mem-chip ${sel ? "selected" : ""}" style="padding:4px 9px;font-size:0.74rem;" data-act="item-member" data-idx="${idx}" data-id="${m.id}">${U.escapeHTML(m.name)}</button>`;
                  }).join("")}
                </div>
                ${selCount === 0 ? `<div class="fs-xs mt-1" style="color:var(--color-warning-600,#d97706);">Chưa chọn ai cho món này — chạm tên để chọn (hiện màu xanh lá)</div>` : ""}
              </div>
              `;
            }).join("")}
          </div>
          <div class="row-between mt-3" style="gap:6px;flex-wrap:wrap;">
            <div class="row" style="gap:6px;">
              <button type="button" class="btn btn-sm btn-secondary" data-act="add-item">＋ Thêm món</button>
              <button type="button" class="btn btn-sm btn-soft" data-act="quick-add-mem" title="Thêm thành viên mới vào nhóm">＋ Thêm TV</button>
            </div>
            <span class="fs-xs text-muted money">Tổng tiền món: <strong id="items-total-label">${U.formatCurrency(C.computeItemizedBase ? C.computeItemizedBase(draft.items) : draft.items.reduce((s, it) => s + (Number(it.amount) || 0), 0), draft.currency)}</strong></span>
          </div>
          ${(() => {
            const actual = Math.round(totalForeign);
            const diff = Math.round(itemizedTargetTotal - actual);
            return `
              <div class="card mt-2" style="padding:10px 12px;background:var(--bg-surface-muted);margin-bottom:0;">
                <div class="row-between" style="gap:8px;flex-wrap:wrap;">
                  <label class="fs-xs fw-700 text-muted" for="itemized-target-total" style="margin:0;">Tổng hóa đơn cần khớp (để kiểm tra):</label>
                  <input class="input money" id="itemized-target-total" inputmode="text" autocapitalize="off" autocorrect="off" style="height:32px;width:140px;text-align:right;" placeholder="VD: 450k, 1.5tr" value="${itemizedTargetTotal || ""}" />
                </div>
                ${itemizedTargetTotal > 0 ? `
                  <div class="validation-pill mt-2 ${Math.abs(diff) <= 1 ? "ok" : "err"}" id="itemized-validation-pill">
                    <span>${Math.abs(diff) <= 1
                      ? "✓ Khớp hoàn toàn với tổng bill hóa đơn!"
                      : diff > 0
                        ? `⚠️ Còn thiếu ${U.formatCurrency(diff, draft.currency)} so với bill — chỉnh giá món hoặc chọn thêm người!`
                        : `⚠️ Đang dư ${U.formatCurrency(-diff, draft.currency)} so với bill — kiểm tra lại giá món / chế độ chia!`}</span>
                  </div>
                ` : `<div class="fs-xs text-muted mt-1">Nhập tổng tiền trên bill nếu muốn app bắt buộc khớp mới cho lưu.</div>`}
              </div>
            `;
          })()}
        `;
      }

      if (draft.splitType === "exact") {
        const sum = members.reduce((s, m) => s + (Number(draft.splitData[m.id]) || 0), 0);
        const diff = Math.round(totalForeign - sum);
        return `
          <div class="stack-sm">
            ${members.map((m) => `
              <div class="split-row">
                <div class="row" style="gap:8px;">
                  ${U.renderAvatarHTML(m, { sizeClass: "avatar-sm", extraStyle: "border:none;" })}
                  <span class="fw-700 fs-sm">${U.escapeHTML(m.name)}</span>
                </div>
                <input class="input money" style="height:36px;text-align:right;" inputmode="text" autocapitalize="off" autocorrect="off" data-split-field="exact" data-id="${m.id}" value="${draft.splitData[m.id] || ""}" placeholder="VD: 50k" />
                <span class="fs-xs text-muted">${U.CURRENCIES[draft.currency]?.symbol || "₫"}</span>
              </div>
            `).join("")}
          </div>
          <div class="validation-pill mt-2 ${diff === 0 ? "ok" : "err"}" id="exact-validation-pill">
            <span>${diff === 0 ? "✓ Tổng khớp hoàn toàn với hóa đơn!" : diff > 0 ? `Còn thiếu ${U.formatCurrency(diff, draft.currency)}` : `Đang dư ${U.formatCurrency(-diff, draft.currency)}`}</span>
            ${diff !== 0 ? `<button type="button" class="btn btn-xs btn-secondary" data-act="exact-even">Chia đều</button>` : ""}
          </div>
        `;
      }

      if (draft.splitType === "percent") {
        const sumPct = members.reduce((s, m) => s + (Number(draft.splitData[m.id]) || 0), 0);
        const ok = Math.abs(sumPct - 100) < 0.01;
        return `
          <div class="stack-sm">
            ${members.map((m) => {
              const pct = Number(draft.splitData[m.id]) || 0;
              const vnd = Math.round((totalVND * pct) / 100);
              return `
                <div class="split-row">
                  <div class="row" style="gap:8px;">
                    ${U.renderAvatarHTML(m, { sizeClass: "avatar-sm", extraStyle: "border:none;" })}
                    <span class="fw-700 fs-sm">${U.escapeHTML(m.name)}</span>
                  </div>
                  <input class="input money" style="height:36px;text-align:right;" type="number" step="0.5" min="0" max="100" data-split-field="percent" data-id="${m.id}" value="${draft.splitData[m.id] ?? ""}" placeholder="0" />
                  <span class="fs-xs text-muted money" data-pct-label="${m.id}" style="min-width:74px;text-align:right;">% (${U.formatShortVND(vnd)})</span>
                </div>
              `;
            }).join("")}
          </div>
          <div class="validation-pill mt-2 ${ok ? "ok" : "err"}" id="pct-validation-pill">
            <span>${ok ? "✓ Tổng đúng 100%!" : `Hiện tại: ${sumPct.toFixed(1)}% (cần đủ 100%)`}</span>
            ${!ok ? `<button type="button" class="btn btn-xs btn-secondary" data-act="pct-even">Chia đều %</button>` : ""}
          </div>
        `;
      }

      // shares
      const totalShares = members.reduce((s, m) => s + (Number(draft.splitData[m.id]) || 0), 0);
      return `
        <div class="fs-xs text-muted mb-2">VD: Cặp đôi = 2 suất, trẻ em = 0.5 suất, không tham gia = 0 suất.</div>
        <div class="stack-sm">
          ${members.map((m) => {
            const sh = Number(draft.splitData[m.id]) || 0;
            const est = totalShares > 0 ? Math.round((totalVND * sh) / totalShares) : 0;
            return `
              <div class="split-row" style="grid-template-columns:1fr auto 95px;">
                <div class="row" style="gap:8px;">
                  ${U.renderAvatarHTML(m, { sizeClass: "avatar-sm", extraStyle: "border:none;" })}
                  <span class="fw-700 fs-sm">${U.escapeHTML(m.name)}</span>
                </div>
                <div class="row" style="gap:4px;">
                  <button type="button" class="btn btn-xs btn-secondary" data-act="share-step" data-id="${m.id}" data-delta="-0.5">−</button>
                  <input class="input money" style="height:32px;width:58px;text-align:center;padding:0 4px;" type="number" step="0.5" min="0" data-split-field="shares" data-id="${m.id}" value="${sh}" />
                  <button type="button" class="btn btn-xs btn-secondary" data-act="share-step" data-id="${m.id}" data-delta="0.5">＋</button>
                </div>
                <span class="fs-xs fw-700 money" data-share-label="${m.id}" style="text-align:right;">${U.formatVND(est)}</span>
              </div>
            `;
          }).join("")}
        </div>
        ${rate !== 1 ? `<div class="fs-xs text-muted mt-2">Đã quy đổi theo tỷ giá 1 ${draft.currency} = ${rate.toLocaleString("vi-VN")}đ</div>` : ""}
      `;
    }

    function renderLivePreview() {
      const totalVND = computeDraftTotalVND();
      const shares = C.computeExpenseShares({ ...draft, totalVND }, members);
      const chips = members
        .map((m) => {
          const v = shares[m.id] || 0;
          return `<span class="badge ${v > 0 ? "badge-primary" : ""}">${U.escapeHTML(m.name)}: <strong class="money">${U.formatVND(v)}</strong></span>`;
        })
        .join("");

      const fundPayer = draft.payers.find((p) => p.memberId === C.FUND_ID);
      const editFundAmt = isEdit ? (Number(existingExpense.payers?.find((p) => p.memberId === C.FUND_ID)?.amount) || 0) : 0;
      const fundAvailable = Math.max(0, Math.round((summary?.fundBalance || 0) + editFundAmt));
      const fundPayerAmt = Number(fundPayer?.amount) || 0;
      const fundOverflow = group.fundEnabled && fundPayer && fundPayerAmt > fundAvailable;
      const shortfall = Math.max(0, totalVND - fundAvailable);
      const fundHolder = (group.fundHolderId && members.find((m) => m.id === group.fundHolderId)) || members[0];
      const fundWarn = fundOverflow
        ? `<div class="validation-pill err mt-2" style="flex-wrap:wrap;gap:8px;">
            <span>⚠️ Quỹ chung hiện chỉ còn <strong>${U.formatVND(fundAvailable)}</strong>${fundAvailable > 0 && shortfall > 0 ? ` (thiếu ${U.formatVND(shortfall)})` : ""}.</span>
            ${fundHolder ? `<button type="button" class="btn btn-xs btn-primary" data-act="split-fund-overflow">Tách: Quỹ + Thủ quỹ bù</button>` : ""}
          </div>`
        : "";

      return `
        <div class="card" style="padding:12px 14px;background:var(--bg-surface-muted);">
          <div class="row-between mb-2">
            <span class="fs-xs fw-700 text-muted">XEM TRƯỚC CHIA TIỀN (KHÔNG LỆCH 1 ĐỒNG)</span>
            <span class="fw-800 money" style="color:var(--color-primary-700);font-size:1.05rem;">Tổng: ${U.formatVND(totalVND)}</span>
          </div>
          <div class="row-wrap">${chips}</div>
          ${fundWarn}
        </div>
      `;
    }

    function renderPayersSection() {
      const totalVND = computeDraftTotalVND();
      if (!multiPayerMode) {
        const p = draft.payers[0];
        return `
          <div class="row" style="gap:8px;">
            <select class="select flex-1" id="exp-single-payer">
              ${memberOptions(p.memberId)}
            </select>
            <button type="button" class="btn btn-sm btn-soft" data-act="enable-multipayer">Nhiều người trả</button>
          </div>
        `;
      }
      const pSum = draft.payers.reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const diff = totalVND - pSum;
      return `
        <div class="stack-sm">
          ${draft.payers.map((p, idx) => `
            <div class="row" style="gap:8px;">
              <select class="select flex-1" style="height:38px;" data-payer-field="memberId" data-idx="${idx}">
                ${memberOptions(p.memberId)}
              </select>
              <input class="input money" style="height:38px;width:155px;text-align:right;" inputmode="text" autocapitalize="off" autocorrect="off" data-payer-field="amount" data-idx="${idx}" placeholder="VD: 200k, 1.2tr" value="${p.amount || ""}" />
              ${draft.payers.length > 1 ? `<button type="button" class="btn-icon" style="width:32px;height:32px;" data-act="del-payer" data-idx="${idx}">✕</button>` : ""}
            </div>
          `).join("")}
          <div class="row-between">
            <div class="row" style="gap:6px;">
              <button type="button" class="btn btn-xs btn-secondary" data-act="add-payer">＋ Thêm người trả</button>
              <button type="button" class="btn btn-xs btn-ghost" data-act="disable-multipayer">1 người trả</button>
            </div>
            <span class="fs-xs fw-700 ${diff === 0 ? "text-pos" : "text-neg"} money" id="payer-diff-label">
              ${diff === 0 ? "✓ Khớp tổng tiền" : diff > 0 ? `Thiếu ${U.formatVND(diff)}` : `Dư ${U.formatVND(-diff)}`}
            </span>
          </div>
        </div>
      `;
    }

    function formatSubtotalHint() {
      const rate = Number(draft.exchangeRate) || 1;
      const totalVND = computeDraftTotalVND();
      const sub = Number(draft.subtotal) || 0;
      if (rate !== 1) {
        return `≈ ${U.formatVND(totalVND)} (1 ${draft.currency} = ${rate.toLocaleString("vi-VN")}đ)`;
      }
      if (draft.currency === "VND" && sub > 0) {
        const subRounded = Math.round(sub);
        if (totalVND !== subRounded && draft.splitType !== "itemized") {
          return `= ${U.formatVND(subRounded)} → Tổng sau thuế/giảm: ${U.formatVND(totalVND)}`;
        }
        return `= ${U.formatVND(subRounded)}`;
      }
      return "";
    }

    function bindPreviewOverflowBtn() {
      const btn = document.querySelector('#live-preview-box [data-act="split-fund-overflow"]');
      if (!btn) return;
      btn.onclick = () => {
        const totalVND = computeDraftTotalVND();
        const editFundAmt = isEdit ? (Number(existingExpense.payers?.find((p) => p.memberId === C.FUND_ID)?.amount) || 0) : 0;
        const available = Math.max(0, Math.round((summary?.fundBalance || 0) + editFundAmt));
        const holder = (group.fundHolderId && members.find((m) => m.id === group.fundHolderId)) || members[0];
        if (!holder) return;
        const shortfall = Math.max(0, totalVND - available);
        if (available > 0 && shortfall > 0) {
          multiPayerMode = true;
          draft.payers = [
            { memberId: C.FUND_ID, amount: available },
            { memberId: holder.id, amount: shortfall },
          ];
          window.BillApp.toast(`Đã tách: Quỹ ${U.formatVND(available)} + ${holder.name} bù ${U.formatVND(shortfall)}`);
        } else {
          multiPayerMode = false;
          draft.payers = [{ memberId: holder.id, amount: totalVND }];
          window.BillApp.toast(`Quỹ chung đã hết — chuyển sang ${holder.name} trả ${U.formatVND(totalVND)}`);
        }
        updateDynamicAreas();
      };
    }

    function updateDynamicAreas() {
      const splitBox = document.getElementById("split-editor-box");
      if (splitBox) splitBox.innerHTML = renderSplitEditor();
      const previewBox = document.getElementById("live-preview-box");
      if (previewBox) previewBox.innerHTML = renderLivePreview();
      const payerBox = document.getElementById("payers-editor-box");
      if (payerBox) payerBox.innerHTML = renderPayersSection();
      const totalVNDLabel = document.getElementById("exp-total-vnd-hint");
      if (totalVNDLabel) totalVNDLabel.textContent = formatSubtotalHint();
      bindDynamicEvents();
      bindPreviewOverflowBtn();
    }

    function isSafeImage(src) {
      return typeof src === "string" && src.startsWith("data:image/");
    }
    function updatePreviewOnly() {
      const previewBox = document.getElementById("live-preview-box");
      if (previewBox) previewBox.innerHTML = renderLivePreview();
      bindPreviewOverflowBtn();
      const totalForeign = computeDraftTotalForeign();
      const totalVND = computeDraftTotalVND();
      const totalVNDLabel = document.getElementById("exp-total-vnd-hint");
      if (totalVNDLabel) totalVNDLabel.textContent = formatSubtotalHint();
      const itemsTotalEl = document.getElementById("items-total-label");
      if (itemsTotalEl) {
        itemsTotalEl.textContent = U.formatCurrency(draft.items.reduce((s, it) => s + (Number(it.amount) || 0), 0), draft.currency);
      }
      const payerDiffEl = document.getElementById("payer-diff-label");
      if (payerDiffEl && multiPayerMode) {
        const pSum = draft.payers.reduce((s, p) => s + (Number(p.amount) || 0), 0);
        const diff = totalVND - pSum;
        payerDiffEl.className = `fs-xs fw-700 ${diff === 0 ? "text-pos" : "text-neg"} money`;
        payerDiffEl.textContent = diff === 0 ? "✓ Khớp tổng tiền" : diff > 0 ? `Thiếu ${U.formatVND(diff)}` : `Dư ${U.formatVND(-diff)}`;
      }
      const exactPill = document.getElementById("exact-validation-pill");
      if (exactPill && draft.splitType === "exact") {
        const sum = members.reduce((s, m) => s + (Number(draft.splitData[m.id]) || 0), 0);
        const diff = Math.round(totalForeign - sum);
        exactPill.className = `validation-pill mt-2 ${diff === 0 ? "ok" : "err"}`;
        const span = exactPill.querySelector("span");
        if (span) span.textContent = diff === 0 ? "✓ Tổng khớp hoàn toàn với hóa đơn!" : diff > 0 ? `Còn thiếu ${U.formatCurrency(diff, draft.currency)}` : `Đang dư ${U.formatCurrency(-diff, draft.currency)}`;
      }
      const pctPill = document.getElementById("pct-validation-pill");
      if (pctPill && draft.splitType === "percent") {
        const sumPct = members.reduce((s, m) => s + (Number(draft.splitData[m.id]) || 0), 0);
        const ok = Math.abs(sumPct - 100) < 0.01;
        pctPill.className = `validation-pill mt-2 ${ok ? "ok" : "err"}`;
        const span = pctPill.querySelector("span");
        if (span) span.textContent = ok ? "✓ Tổng đúng 100%!" : `Hiện tại: ${sumPct.toFixed(1)}% (cần đủ 100%)`;
        members.forEach((m) => {
          const el = root.querySelector(`[data-pct-label="${m.id}"]`);
          if (el) {
            const vnd = Math.round((totalVND * (Number(draft.splitData[m.id]) || 0)) / 100);
            el.textContent = `% (${U.formatShortVND(vnd)})`;
          }
        });
      }
      if (draft.splitType === "shares") {
        const totalShares = members.reduce((s, m) => s + (Number(draft.splitData[m.id]) || 0), 0);
        members.forEach((m) => {
          const el = root.querySelector(`[data-share-label="${m.id}"]`);
          if (el) {
            const est = totalShares > 0 ? Math.round((totalVND * (Number(draft.splitData[m.id]) || 0)) / totalShares) : 0;
            el.textContent = U.formatVND(est);
          }
        });
      }
    }

    const html = `
      <div class="modal-head">
        <h2>${isEdit ? "✏️ Sửa hóa đơn" : "🧾 Thêm hóa đơn mới"}</h2>
        <button type="button" class="btn-icon" data-modal-close aria-label="Đóng">✕</button>
      </div>
      <div class="modal-body">
        ${!isEdit && allGroups.length >= 1 ? `
          <div class="form-group" style="margin-bottom:4px;">
            <label class="form-label fs-xs">Nhóm lưu hóa đơn</label>
            <select class="select" id="exp-target-group">
              ${allGroups.map((g) => `<option value="${g.id}" ${g.id === activeGroup.id ? "selected" : ""}>${U.escapeHTML(g.emoji || "🧾")} ${U.escapeHTML(g.name)} (${(g.members || []).length} TV)</option>`).join("")}
            </select>
          </div>
        ` : ""}
        ${existingExpense?._fromScan ? `
          <div class="validation-pill ok">
            <span>✨ Đã tự động điền món ăn, VAT &amp; giảm giá từ hóa đơn quét — bạn chỉ cần kiểm tra <strong>Ai đã trả</strong> và <strong>Ai chia từng món</strong>!</span>
          </div>
        ` : (!isEdit && window.BillScanner ? `
          <button type="button" class="btn btn-soft w-full" id="exp-open-scanner-btn" style="justify-content:center;">
            📷 Quét ảnh hóa đơn tự động (Scan Bill OCR)
          </button>
        ` : "")}
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Tên hóa đơn *</label>
            <input class="input" id="exp-title" placeholder="VD: Lẩu hải sản, Cafe, Grab..." value="${U.escapeHTML(draft.title)}" />
          </div>
          <div class="form-group">
            <label class="form-label">Danh mục</label>
            <select class="select" id="exp-category">
              ${U.CATEGORIES.map((c) => `<option value="${c.id}" ${c.id === draft.category ? "selected" : ""}>${c.emoji} ${U.escapeHTML(c.label)}</option>`).join("")}
            </select>
          </div>
        </div>

        ${!isEdit ? `
          <div class="quick-preset-strip" id="exp-title-presets" aria-label="Gợi ý tên hóa đơn nhanh">
            ${TITLE_PRESETS.map((p) => `<button type="button" class="quick-pill" data-preset-title="${U.escapeHTML(p.title)}" data-preset-cat="${p.category}">${p.emoji} ${U.escapeHTML(p.title)}</button>`).join("")}
          </div>
        ` : ""}

        <div class="form-group" id="subtotal-group">
          <label class="form-label">Số tiền hóa đơn *</label>
          <input class="input input-lg-money" id="exp-subtotal" type="text" inputmode="text" placeholder="VD: 450k, 1.5tr..." value="${draft.subtotal || ""}" />
          <span class="form-hint money" id="exp-total-vnd-hint"></span>
          <div class="quick-amount-strip" id="quick-amount-strip" style="${draft.splitType === "itemized" || draft.currency !== "VND" ? "display:none;" : ""}">
            <button type="button" class="quick-pill" data-qamt-add="50000">+50k</button>
            <button type="button" class="quick-pill" data-qamt-add="100000">+100k</button>
            <button type="button" class="quick-pill" data-qamt-add="200000">+200k</button>
            <button type="button" class="quick-pill" data-qamt-add="500000">+500k</button>
            <button type="button" class="quick-pill" data-qamt-add="1000000">+1tr</button>
            <button type="button" class="quick-pill quick-pill-accent" data-qamt-mul="1000">×1.000</button>
            <button type="button" class="quick-pill quick-pill-muted" data-qamt-clear="1">Xóa</button>
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Tiền tệ</label>
            <select class="select" id="exp-currency">
              ${Object.entries(U.CURRENCIES).map(([k, v]) => `<option value="${k}" ${k === draft.currency ? "selected" : ""}>${v.label}</option>`).join("")}
            </select>
            <input class="input mt-2" id="exp-rate" type="number" step="any" placeholder="Tỷ giá sang VND" value="${draft.exchangeRate}" style="${draft.currency === "VND" ? "display:none;" : "height:34px;font-size:0.82rem;"}" />
          </div>
          <div class="form-group">
            <label class="form-label">Ngày chi</label>
            <input class="input" id="exp-date" type="date" value="${draft.date}" />
          </div>
        </div>

        <div>
          <button type="button" class="btn btn-xs btn-ghost" id="toggle-extras-btn" style="padding:0 4px;">
            ${showExtras ? "▾" : "▸"} Thêm Thuế VAT, Phí phục vụ, Tip hoặc Giảm giá / Voucher
          </button>
          <div id="extras-box" class="form-row-3 mt-2" style="${showExtras ? "" : "display:none;"}">
            <div class="form-group">
              <label class="form-label fs-xs">VAT / Phí (%)</label>
              <input class="input" id="exp-extra-pct" type="number" step="0.5" min="0" placeholder="VD: 8 hoặc 10" value="${draft.extraPercent || ""}" />
            </div>
            <div class="form-group">
              <label class="form-label fs-xs">Tip / Phí thêm</label>
              <input class="input money" id="exp-extra-amt" inputmode="text" autocapitalize="off" autocorrect="off" placeholder="VD: 30k" value="${draft.extraAmount || ""}" />
            </div>
            <div class="form-group">
              <label class="form-label fs-xs">Giảm giá / Voucher (−)</label>
              <input class="input money" id="exp-discount" inputmode="text" autocapitalize="off" autocorrect="off" placeholder="VD: 50k" value="${draft.discountAmount || ""}" />
            </div>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">Ai đã trả tiền bill này?</label>
          <div id="payers-editor-box"></div>
        </div>

        <div class="form-group">
          <label class="form-label">Kiểu chia tiền</label>
          <div class="segmented w-full" id="split-type-seg">
            ${[
              ["equal", "Chia đều"],
              ["itemized", "Theo món"],
              ["exact", "Số tiền"],
              ["percent", "Phần trăm %"],
              ["shares", "Theo suất"],
            ].map(([k, lbl]) => `<button type="button" data-split-type="${k}" class="${draft.splitType === k ? "active" : ""}" style="flex:1;">${lbl}</button>`).join("")}
          </div>
        </div>

        <div id="split-editor-box"></div>

        <div id="live-preview-box"></div>

        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Ghi chú</label>
            <input class="input" id="exp-note" placeholder="VD: Đặt bàn trước, voucher Grab..." value="${U.escapeHTML(draft.note || "")}" />
          </div>
          <div class="form-group">
            <label class="form-label">Ảnh hóa đơn (tuỳ chọn)</label>
            <div class="row" style="gap:8px;">
              <label class="btn btn-sm btn-secondary" style="cursor:pointer;">
                📷 Tải ảnh bill
                <input type="file" accept="image/*" id="exp-receipt-input" style="display:none;" />
              </label>
              ${draft.receiptImage ? `<button type="button" class="btn btn-xs btn-danger-soft" id="exp-receipt-clear">Xóa ảnh</button>` : `<span class="fs-xs text-muted" id="receipt-status">Chưa đính kèm</span>`}
            </div>
          </div>
        </div>
        <div id="receipt-preview-wrap">
          ${isSafeImage(draft.receiptImage) ? `<img src="${draft.receiptImage}" class="receipt-thumb" alt="Ảnh hóa đơn" />` : ""}
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-secondary" data-modal-close>Hủy</button>
        <button type="button" class="btn btn-primary" id="save-expense-btn">${isEdit ? "Lưu thay đổi" : "Lưu hóa đơn"}</button>
      </div>
    `;

    const root = mount(html, { size: "lg" });

    function refreshSubtotalVisibility() {
      const subInput = document.getElementById("exp-subtotal");
      const qStrip = document.getElementById("quick-amount-strip");
      if (draft.splitType === "itemized") {
        const base = C.computeItemizedBase ? C.computeItemizedBase(draft.items) : draft.items.reduce((s, it) => s + (Number(it.amount) || 0), 0);
        subInput.value = base || "";
        subInput.disabled = true;
        subInput.placeholder = "Tự cộng theo món";
      } else {
        subInput.disabled = false;
        subInput.placeholder = draft.currency === "VND" ? "VD: 450k, 1.5tr..." : "0";
      }
      if (qStrip) {
        qStrip.style.display = draft.splitType !== "itemized" && draft.currency === "VND" ? "flex" : "none";
      }
    }

    function openQuickAddMemberPopup(onAdded) {
      const existingNames = new Set(members.map((m) => U.removeDiacritics(m.name).toLowerCase().trim()));
      const availContacts = (window.BillStore?.loadContacts?.() || []).filter((c) => !existingNames.has(U.removeDiacritics(c.name).toLowerCase().trim()));
      const ov = document.createElement("div");
      ov.style.cssText = "position:fixed;inset:0;z-index:10060;background:rgba(15,23,42,0.58);display:flex;align-items:center;justify-content:center;padding:18px;";
      ov.innerHTML = `
        <div style="background:var(--bg-surface,#fff);color:var(--text-primary,#0f172a);border-radius:18px;max-width:340px;width:100%;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,0.28);">
          <div class="row-between mb-2">
            <strong style="font-size:1rem;">👤 Thêm thành viên mới</strong>
            <button type="button" class="btn-icon" data-qam-close style="width:28px;height:28px;">✕</button>
          </div>
          <input class="input" id="qam-name" placeholder="Nhập tên (VD: Minh, Lan...)" style="margin-bottom:8px;" />
          ${availContacts.length ? `
            <div class="fs-xs text-muted mb-1">Hoặc chạm nhanh từ Danh bạ:</div>
            <div class="row-wrap mb-3" style="gap:5px;">
              ${availContacts.map((c) => `<button type="button" class="quick-pill" data-qam-ct="${U.escapeHTML(c.name)}">${c.bankCode && c.accountNo ? "🏦 " : ""}${U.escapeHTML(c.name)}</button>`).join("")}
            </div>
          ` : ""}
          <button type="button" class="btn btn-primary w-full" id="qam-save">＋ Thêm vào nhóm</button>
        </div>
      `;
      document.body.appendChild(ov);
      const closeOv = () => ov.remove();
      ov.querySelector("[data-qam-close]").onclick = closeOv;
      ov.addEventListener("click", (e) => { if (e.target === ov) closeOv(); });
      const addName = (rawName) => {
        const nm = String(rawName || "").trim();
        if (!nm) { window.BillApp?.toast?.("Vui lòng nhập tên thành viên."); return; }
        if (members.some((m) => U.removeDiacritics(m.name).toLowerCase().trim() === U.removeDiacritics(nm).toLowerCase().trim())) {
          window.BillApp?.toast?.(`"${nm}" đã có trong nhóm rồi.`);
          return;
        }
        const ct = window.BillStore?.findContactByName?.(nm);
        const newMem = {
          id: U.uid("m"),
          name: ct?.name || nm,
          color: ct?.color || U.AVATAR_COLORS[members.length % U.AVATAR_COLORS.length],
          bankCode: ct?.bankCode || "",
          accountNo: ct?.accountNo || "",
          accountName: ct?.accountName || "",
        };
        if (ct?.avatarEmoji) newMem.avatarEmoji = ct.avatarEmoji;
        if (ct?.avatarImage && String(ct.avatarImage).startsWith("data:image/")) newMem.avatarImage = ct.avatarImage;
        members.push(newMem);
        if (!draft.participants.includes(newMem.id)) draft.participants.push(newMem.id);
        draft.splitData[newMem.id] = draft.splitType === "exact" ? 0 : 1;
        closeOv();
        if (onAdded) onAdded(newMem);
        updateDynamicAreas();
        window.BillApp?.toast?.(`Đã thêm "${newMem.name}" vào nhóm ✓`);
      };
      ov.querySelector("#qam-save").onclick = () => addName(ov.querySelector("#qam-name")?.value);
      ov.querySelectorAll("[data-qam-ct]").forEach((b) => { b.onclick = () => addName(b.dataset.qamCt); });
      ov.querySelector("#qam-name")?.addEventListener("keydown", (e) => { if (e.key === "Enter") addName(e.target.value); });
      setTimeout(() => ov.querySelector("#qam-name")?.focus(), 50);
    }

    document.getElementById("exp-target-group")?.addEventListener("change", (e) => {
      const nextGrp = allGroups.find((g) => g.id === e.target.value);
      if (!nextGrp) return;
      activeGroup = nextGrp;
      activeSummary = C.computeGroupSummary(nextGrp);
      members = nextGrp.members;
      draft.payers = [{ memberId: "", amount: computeDraftTotalVND() }];
      draft.participants = members.map((m) => m.id);
      draft.splitData = Object.fromEntries(members.map((m) => [m.id, draft.splitType === "exact" ? 0 : 1]));
      draft.items = (draft.items || []).map((it) => ({ ...it, memberIds: [] }));
      multiPayerMode = false;
      updateDynamicAreas();
      window.BillApp?.toast?.(`Đã chuyển sang nhóm "${nextGrp.name}"`);
    });

    function bindDynamicEvents() {
      const singlePayer = document.getElementById("exp-single-payer");
      if (singlePayer) {
        singlePayer.addEventListener("change", (e) => {
          if (e.target.value === "__add_new__") {
            e.target.value = draft.payers[0]?.memberId || "";
            openQuickAddMemberPopup((newMem) => {
              draft.payers = [{ memberId: newMem.id, amount: computeDraftTotalVND() }];
            });
            return;
          }
          draft.payers = [{ memberId: e.target.value, amount: computeDraftTotalVND() }];
          updatePreviewOnly();
        });
      }

      root.querySelectorAll("[data-payer-field]").forEach((el) => {
        const handler = (e) => {
          const idx = Number(e.target.dataset.idx);
          const f = e.target.dataset.payerField;
          if (f === "amount") draft.payers[idx].amount = U.parseAmount(e.target.value);
          else if (e.target.value === "__add_new__") {
            e.target.value = draft.payers[idx]?.memberId || "";
            openQuickAddMemberPopup((newMem) => {
              draft.payers[idx].memberId = newMem.id;
            });
            return;
          } else draft.payers[idx].memberId = e.target.value;
          updatePreviewOnly();
        };
        el.addEventListener("input", handler);
        el.addEventListener("change", handler);
      });

      root.querySelectorAll("[data-act]").forEach((btn) => {
        btn.onclick = () => {
          const act = btn.dataset.act;
          if (act === "quick-add-mem") {
            openQuickAddMemberPopup();
          } else if (act === "enable-multipayer") {
            multiPayerMode = true;
            const totalVND = computeDraftTotalVND();
            const first = draft.payers[0]?.memberId || members[0].id;
            const second = members.find((m) => m.id !== first)?.id || first;
            const half = Math.floor(totalVND / 2);
            draft.payers = [
              { memberId: first, amount: half },
              { memberId: second, amount: totalVND - half },
            ];
            updateDynamicAreas();
          } else if (act === "disable-multipayer") {
            multiPayerMode = false;
            draft.payers = [{ memberId: draft.payers[0]?.memberId || members[0].id, amount: computeDraftTotalVND() }];
            updateDynamicAreas();
          } else if (act === "add-payer") {
            const used = new Set(draft.payers.map((p) => p.memberId));
            const next = members.find((m) => !used.has(m.id))?.id || members[0].id;
            draft.payers.push({ memberId: next, amount: 0 });
            updateDynamicAreas();
          } else if (act === "del-payer") {
            draft.payers.splice(Number(btn.dataset.idx), 1);
            updateDynamicAreas();
          } else if (act === "eq-all") {
            draft.participants = members.map((m) => m.id);
            updateDynamicAreas();
          } else if (act === "eq-payer-only") {
            const payerIds = draft.payers
              .map((p) => p.memberId)
              .filter((id) => id !== C.FUND_ID && members.some((m) => m.id === id));
            draft.participants = payerIds.length
              ? Array.from(new Set(payerIds))
              : (defaultPayerId ? [defaultPayerId] : []);
            updateDynamicAreas();
          } else if (act === "eq-invert") {
            const selected = new Set(draft.participants);
            draft.participants = members.filter((m) => !selected.has(m.id)).map((m) => m.id);
            updateDynamicAreas();
          } else if (act === "eq-none") {
            draft.participants = [];
            updateDynamicAreas();
          } else if (act === "eq-toggle") {
            const id = btn.dataset.id;
            if (draft.participants.includes(id)) draft.participants = draft.participants.filter((x) => x !== id);
            else draft.participants.push(id);
            updateDynamicAreas();
          } else if (act === "add-item") {
            draft.items.push({ id: U.uid("item"), name: "", amount: 0, memberIds: [], perPerson: null, splitMode: null });
            updateDynamicAreas();
          } else if (act === "item-mode-set") {
            const idx = Number(btn.dataset.idx);
            const mode = btn.dataset.val; // "even" | "each" | "single"
            draft.items[idx].splitMode = mode;
            draft.items[idx].perPerson = mode === "each";
            // Chia đều => chọn tất cả thành viên; Đồng giá / Chia lẻ => bỏ chọn hết để tự chọn thủ công
            draft.items[idx].memberIds = mode === "even" ? members.map((m) => m.id) : [];
            syncSinglePayerAmount();
            updateDynamicAreas();
          } else if (act === "item-mode") {
            const idx = Number(btn.dataset.idx);
            draft.items[idx].perPerson = !draft.items[idx].perPerson;
            syncSinglePayerAmount();
            updateDynamicAreas();
          } else if (act === "del-item") {
            draft.items.splice(Number(btn.dataset.idx), 1);
            refreshSubtotalVisibility();
            syncSinglePayerAmount();
            updateDynamicAreas();
          } else if (act === "item-member") {
            const idx = Number(btn.dataset.idx);
            const id = btn.dataset.id;
            const list = draft.items[idx].memberIds || [];
            if (list.includes(id)) draft.items[idx].memberIds = list.filter((x) => x !== id);
            else draft.items[idx].memberIds = [...list, id];
            syncSinglePayerAmount();
            updateDynamicAreas();
          } else if (act === "toggle-paste") {
            showSmartPaste = !showSmartPaste;
            updateDynamicAreas();
          } else if (act === "apply-paste") {
            const txt = document.getElementById("smart-paste-text")?.value || "";
            const parsed = U.parseBillItemsText(txt);
            if (parsed.length) {
              draft.items = parsed.map((it) => ({ ...it, memberIds: [], perPerson: null, splitMode: null }));
              showSmartPaste = false;
              refreshSubtotalVisibility();
              syncSinglePayerAmount();
              updateDynamicAreas();
            } else {
              window.BillApp.toast("Không tìm thấy món hợp lệ. Hãy viết dạng: Tên món 150k");
            }
          } else if (act === "exact-even") {
            const totalForeign = computeDraftTotalForeign();
            const shares = C.allocateInteger(totalForeign, members.map((m) => ({ id: m.id, weight: 1 })));
            draft.splitData = shares;
            updateDynamicAreas();
          } else if (act === "pct-even") {
            const each = +(100 / members.length).toFixed(2);
            draft.splitData = {};
            members.forEach((m, i) => {
              draft.splitData[m.id] = i === members.length - 1 ? +(100 - each * (members.length - 1)).toFixed(2) : each;
            });
            updateDynamicAreas();
          } else if (act === "share-step") {
            const id = btn.dataset.id;
            const delta = Number(btn.dataset.delta);
            draft.splitData[id] = Math.max(0, (Number(draft.splitData[id]) || 0) + delta);
            updateDynamicAreas();
          }
        };
      });

      root.querySelectorAll("[data-item-field]").forEach((el) => {
        el.addEventListener("input", (e) => {
          const idx = Number(e.target.dataset.idx);
          const f = e.target.dataset.itemField;
          if (f === "name") draft.items[idx].name = e.target.value;
          else {
            draft.items[idx].amount = U.parseAmount(e.target.value, draft.currency);
            refreshSubtotalVisibility();
            syncSinglePayerAmount();
            updatePreviewOnly();
            const pill = document.getElementById("itemized-validation-pill");
            if (pill && itemizedTargetTotal > 0) {
              const diff = Math.round(itemizedTargetTotal - computeDraftTotalForeign());
              pill.className = `validation-pill mt-2 ${Math.abs(diff) <= 1 ? "ok" : "err"}`;
              pill.innerHTML = `<span>${Math.abs(diff) <= 1 ? "✓ Khớp hoàn toàn với tổng bill hóa đơn!" : diff > 0 ? `⚠️ Còn thiếu ${U.formatCurrency(diff, draft.currency)} so với bill — chỉnh giá món hoặc chọn thêm người!` : `⚠️ Đang dư ${U.formatCurrency(-diff, draft.currency)} so với bill — kiểm tra lại giá món / chế độ chia!`}</span>`;
            }
          }
        });
      });

      const targetInp = document.getElementById("itemized-target-total");
      if (targetInp) {
        targetInp.addEventListener("input", (e) => {
          itemizedTargetTotal = U.parseAmount(e.target.value, draft.currency);
          updateDynamicAreas();
          const newInp = document.getElementById("itemized-target-total");
          if (newInp) {
            newInp.focus();
            const len = newInp.value.length;
            try { newInp.setSelectionRange(len, len); } catch {}
          }
        });
      }

      root.querySelectorAll("[data-split-field]").forEach((el) => {
        el.addEventListener("input", (e) => {
          const id = e.target.dataset.id;
          const kind = e.target.dataset.splitField;
          if (kind === "exact") draft.splitData[id] = U.parseAmount(e.target.value, draft.currency);
          else draft.splitData[id] = parseFloat(e.target.value) || 0;
          updatePreviewOnly();
        });
      });
    }

    // Bind static controls
    const openScanBtn = document.getElementById("exp-open-scanner-btn");
    if (openScanBtn && window.BillScanner) {
      openScanBtn.addEventListener("click", () => {
        window.BillScanner.openScanModal(group, (prefill) => {
          openExpenseModal(group, prefill, summary, onSave, { isNew: true });
        });
      });
    }

    document.getElementById("exp-title").addEventListener("input", (e) => (draft.title = e.target.value));
    document.getElementById("exp-category").addEventListener("change", (e) => (draft.category = e.target.value));
    document.getElementById("exp-date").addEventListener("change", (e) => (draft.date = e.target.value));
    document.getElementById("exp-note").addEventListener("input", (e) => (draft.note = e.target.value));

    document.getElementById("exp-subtotal").addEventListener("input", (e) => {
      draft.subtotal = U.parseAmount(e.target.value, draft.currency);
      syncSinglePayerAmount();
      updatePreviewOnly();
    });

    root.querySelectorAll("[data-preset-title]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const presetTitle = btn.dataset.presetTitle;
        const presetCat = btn.dataset.presetCat;
        const titleEl = document.getElementById("exp-title");
        const catEl = document.getElementById("exp-category");
        const curTitle = (draft.title || "").trim();
        if (!curTitle || curTitle === lastPresetTitle) {
          draft.title = presetTitle;
          lastPresetTitle = presetTitle;
          if (titleEl) titleEl.value = presetTitle;
        }
        draft.category = presetCat;
        if (catEl) catEl.value = presetCat;
        root.querySelectorAll("[data-preset-title]").forEach((b) => b.classList.toggle("active", b === btn));
        document.getElementById("exp-subtotal")?.focus();
      });
    });

    const applyQuickSubtotal = (nextVal) => {
      draft.subtotal = Math.max(0, Math.round(nextVal));
      const subEl = document.getElementById("exp-subtotal");
      if (subEl) subEl.value = draft.subtotal > 0 ? String(draft.subtotal) : "";
      syncSinglePayerAmount();
      updatePreviewOnly();
    };
    root.querySelectorAll("[data-qamt-add]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const add = Number(btn.dataset.qamtAdd) || 0;
        applyQuickSubtotal((Number(draft.subtotal) || 0) + add);
      });
    });
    root.querySelectorAll("[data-qamt-mul]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cur = Number(draft.subtotal) || 0;
        if (cur <= 0) {
          window.BillApp.toast("Nhập số trước rồi bấm ×1.000 (VD: 450 → 450.000đ).");
          document.getElementById("exp-subtotal")?.focus();
          return;
        }
        applyQuickSubtotal(cur * Number(btn.dataset.qamtMul));
      });
    });
    root.querySelectorAll("[data-qamt-clear]").forEach((btn) => {
      btn.addEventListener("click", () => {
        applyQuickSubtotal(0);
        document.getElementById("exp-subtotal")?.focus();
      });
    });

    document.getElementById("exp-currency").addEventListener("change", (e) => {
      draft.currency = e.target.value;
      draft.exchangeRate = U.CURRENCIES[draft.currency]?.defaultRate || 1;
      const rateEl = document.getElementById("exp-rate");
      rateEl.value = draft.exchangeRate;
      rateEl.style.display = draft.currency === "VND" ? "none" : "block";
      refreshSubtotalVisibility();
      syncSinglePayerAmount();
      updateDynamicAreas();
    });

    document.getElementById("exp-rate").addEventListener("input", (e) => {
      draft.exchangeRate = Math.max(0.0001, parseFloat(e.target.value) || 1);
      syncSinglePayerAmount();
      updatePreviewOnly();
    });

    document.getElementById("toggle-extras-btn").addEventListener("click", (e) => {
      showExtras = !showExtras;
      document.getElementById("extras-box").style.display = showExtras ? "grid" : "none";
      e.target.textContent = `${showExtras ? "▾" : "▸"} Thêm Thuế VAT, Phí phục vụ, Tip hoặc Giảm giá / Voucher`;
    });

    document.getElementById("exp-extra-pct").addEventListener("input", (e) => {
      draft.extraPercent = Math.max(0, parseFloat(e.target.value) || 0);
      syncSinglePayerAmount();
      updatePreviewOnly();
    });
    document.getElementById("exp-extra-amt").addEventListener("input", (e) => {
      draft.extraAmount = U.parseAmount(e.target.value, draft.currency);
      syncSinglePayerAmount();
      updatePreviewOnly();
    });
    document.getElementById("exp-discount").addEventListener("input", (e) => {
      draft.discountAmount = U.parseAmount(e.target.value, draft.currency);
      syncSinglePayerAmount();
      updatePreviewOnly();
    });

    root.querySelectorAll("[data-split-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextType = btn.dataset.splitType;
        if (nextType === "itemized" && draft.splitType !== "itemized" && !itemizedTargetTotal && Number(draft.subtotal) > 0) {
          itemizedTargetTotal = Math.round(computeDraftTotalForeign());
        }
        draft.splitType = nextType;
        root.querySelectorAll("[data-split-type]").forEach((b) => b.classList.toggle("active", b === btn));
        if (nextType === "percent") {
          const each = +(100 / members.length).toFixed(2);
          draft.splitData = {};
          members.forEach((m, i) => {
            draft.splitData[m.id] = i === members.length - 1 ? +(100 - each * (members.length - 1)).toFixed(2) : each;
          });
        } else if (nextType === "shares") {
          draft.splitData = Object.fromEntries(members.map((m) => [m.id, 1]));
        } else if (nextType === "exact") {
          const totalForeign = computeDraftTotalForeign();
          draft.splitData = C.allocateInteger(totalForeign, members.map((m) => ({ id: m.id, weight: 1 })));
        }
        refreshSubtotalVisibility();
        syncSinglePayerAmount();
        updateDynamicAreas();
      });
    });

    document.getElementById("exp-receipt-input").addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        draft.receiptImage = await U.compressImageFile(file);
        document.getElementById("receipt-preview-wrap").innerHTML = `<img src="${draft.receiptImage}" class="receipt-thumb" alt="Ảnh hóa đơn" />`;
        const st = document.getElementById("receipt-status");
        if (st) st.textContent = "Đã đính kèm ảnh ✓";
      } catch {
        window.BillApp.toast("Không thể đọc file ảnh này.");
      }
    });

    const clr = document.getElementById("exp-receipt-clear");
    if (clr) {
      clr.addEventListener("click", () => {
        draft.receiptImage = "";
        document.getElementById("receipt-preview-wrap").innerHTML = "";
        clr.remove();
      });
    }

    document.getElementById("save-expense-btn").addEventListener("click", () => {
      const title = (draft.title || "").trim();
      if (!title) {
        window.BillApp.toast("Vui lòng nhập tên hóa đơn.");
        document.getElementById("exp-title").focus();
        return;
      }
      const totalVND = computeDraftTotalVND();
      if (totalVND <= 0) {
        window.BillApp.toast("Số tiền hóa đơn phải lớn hơn 0.");
        return;
      }
      if (draft.splitType === "equal" && draft.participants.length === 0) {
        window.BillApp.toast("Hãy chọn ít nhất 1 người tham gia chia tiền.");
        return;
      }
      if (draft.splitType === "itemized") {
        const validItems = draft.items.filter((it) => Number(it.amount) > 0);
        if (!validItems.length) {
          window.BillApp.toast("Hãy nhập ít nhất 1 món có giá tiền > 0.");
          return;
        }
        const missingMode = validItems.find((it) => !it.splitMode && typeof it.perPerson !== "boolean");
        if (missingMode) {
          window.BillApp.toast(`⚠️ Hãy chọn "Chia đều", "Đồng giá" hoặc "Chia lẻ" cho món "${missingMode.name || "chưa đặt tên"}".`);
          return;
        }
        const missingWho = validItems.find((it) => (it.splitMode === "each" || it.splitMode === "single" || it.perPerson === true) && !(it.memberIds?.length));
        if (missingWho) {
          window.BillApp.toast(`Hãy chọn ít nhất 1 người cho món "${missingWho.name || "chưa đặt tên"}".`);
          return;
        }
        if (itemizedTargetTotal > 0) {
          const actualForeign = Math.round(computeDraftTotalForeign());
          const diff = Math.abs(itemizedTargetTotal - actualForeign);
          if (diff > 1) {
            window.BillApp.toast(`Tổng chia theo món đang lệch ${U.formatCurrency(diff, draft.currency)} so với bill hóa đơn! Hãy chỉnh khớp rồi mới lưu.`);
            return;
          }
        }
        draft.printedTotal = itemizedTargetTotal > 0 ? itemizedTargetTotal : 0;
        draft.items = validItems.map((it) => ({
          ...it,
          name: (it.name || "Món").trim(),
          memberIds: it.memberIds?.length ? it.memberIds : members.map((m) => m.id),
        }));
      }
      if (draft.splitType === "exact") {
        const sum = members.reduce((s, m) => s + (Number(draft.splitData[m.id]) || 0), 0);
        const target = Math.round(computeDraftTotalForeign());
        if (Math.abs(target - sum) > 1) {
          window.BillApp.toast(`Tổng chia theo số tiền đang lệch ${U.formatCurrency(Math.abs(target - sum), draft.currency)}.`);
          return;
        }
      }
      if (draft.splitType === "percent") {
        const sumPct = members.reduce((s, m) => s + (Number(draft.splitData[m.id]) || 0), 0);
        if (Math.abs(sumPct - 100) > 0.1) {
          window.BillApp.toast(`Tổng phần trăm hiện là ${sumPct.toFixed(1)}%, cần đủ 100%.`);
          return;
        }
      }
      if (draft.payers.some((p) => !p.memberId)) {
        window.BillApp.toast("Vui lòng chọn người trả tiền trước khi lưu hóa đơn.");
        return;
      }
      if (multiPayerMode) {
        const pSum = draft.payers.reduce((s, p) => s + (Number(p.amount) || 0), 0);
        if (Math.abs(totalVND - pSum) > 1) {
          window.BillApp.toast("Tổng tiền các người trả phải khớp với tổng hóa đơn.");
          return;
        }
      } else {
        draft.payers = [{ memberId: draft.payers[0].memberId, amount: totalVND }];
      }

      draft.title = title;
      draft.amount = totalVND;
      draft.totalVND = totalVND;
      draft.subtotal = draft.splitType === "itemized"
        ? (C.computeItemizedBase ? C.computeItemizedBase(draft.items) : draft.items.reduce((s, it) => s + (Number(it.amount) || 0), 0))
        : (Number(draft.subtotal) || 0);
      if (!isEdit) draft.createdAt = Date.now();

      onSave(draft, isEdit, activeGroup);
      close();
    });

    refreshSubtotalVisibility();
    updateDynamicAreas();
    setTimeout(() => document.getElementById("exp-title")?.focus(), 40);
  }

  /* ------------------------------------------------------------------------
     2. SETTLE & VIETQR MODAL
     ------------------------------------------------------------------------ */
  function openSettleModal(group, debt, onConfirm, onEditMemberBank) {
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m]));
    const fromM = memberMap[debt.from];
    const toM = memberMap[debt.to];
    if (!fromM || !toM) return;

    let amount = Math.round(debt.amount);
    const originalAmount = debt.originalAmount != null ? Math.round(debt.originalAmount) : amount;
    const isRoundedFromOrig = originalAmount !== amount;
    let method = "VietQR";
    const memo = `${U.removeDiacritics(fromM.name)} tra ${U.removeDiacritics(toM.name)} ${U.removeDiacritics(group.name)}`.slice(0, 48);

    const hasBank = Boolean(toM.bankCode && toM.accountNo);

    function qrMarkup() {
      if (!hasBank) {
        return `
          <div class="card" style="text-align:center;background:var(--bg-surface-muted);">
            <div style="font-size:1.8rem;">🏦</div>
            <p class="fs-sm mt-2 mb-2"><strong>${U.escapeHTML(toM.name)}</strong> chưa lưu Số tài khoản ngân hàng.</p>
            <button type="button" class="btn btn-sm btn-soft" id="edit-payee-bank-btn">＋ Thêm ngân hàng để tạo VietQR</button>
          </div>
        `;
      }
      const url = U.buildVietQRUrl({
        bankCode: toM.bankCode,
        accountNo: toM.accountNo,
        accountName: toM.accountName || toM.name,
        amount,
        info: memo,
      });
      const bank = U.getBank(toM.bankCode);
      const myBankCode = U.getMyBankApp ? U.getMyBankApp() : "MB";
      const dlUrl = U.buildBankDeeplinkUrl ? U.buildBankDeeplinkUrl({
        appCode: myBankCode,
        toBankCode: toM.bankCode,
        accountNo: toM.accountNo,
        accountName: toM.accountName || toM.name,
        amount,
        info: memo,
      }) : "";
      return `
        <div class="qr-card">
          <div class="fw-800" style="color:#0f766e;">Quét mã VietQR để chuyển đúng số tiền</div>
          <img src="${url}" alt="Mã VietQR" onerror="this.style.display='none';document.getElementById('qr-offline-msg').style.display='block';" />
          <div id="qr-offline-msg" style="display:none;padding:12px;background:#fef3c7;border-radius:10px;font-size:0.82rem;margin:10px 0;">
            Chưa tải được ảnh QR (có thể đang ngoại tuyến). Bạn vẫn có thể sao chép STK bên dưới để chuyển nhanh.
          </div>
          ${dlUrl ? `
            <div class="card" style="padding:10px;margin:10px 0;background:var(--color-primary-50,#f0fdfa);border:1px solid var(--color-primary-200,#99f6e4);text-align:left;">
              <div class="fs-xs fw-700 mb-1" style="color:#0f766e;">Mở nhanh app ngân hàng của bạn để chuyển khoản:</div>
              <div class="row" style="gap:6px;flex-wrap:wrap;">
                <select class="select flex-1" id="st-my-bank" style="height:34px;font-size:0.78rem;min-width:130px;">
                  ${U.VN_BANKS.map((b) => `<option value="${b.code}" ${b.code === myBankCode ? "selected" : ""}>${b.code} — ${b.name}</option>`).join("")}
                </select>
                <button type="button" class="btn btn-sm btn-primary" id="st-open-bank-btn">🏦 Chuyển ngay</button>
              </div>
              <div class="fs-xs text-muted mt-1" style="line-height:1.4;">Mở app ngân hàng đã chọn với STK, số tiền &amp; nội dung điền sẵn. Bạn chỉ cần xác nhận PIN/FaceID.</div>
            </div>
          ` : ""}
          <div class="stack-sm" style="text-align:left;margin-top:10px;">
            <div class="copy-field">
              <span>${U.escapeHTML(bank?.name || toM.bankCode)}: <strong>${U.escapeHTML(toM.accountNo)}</strong></span>
              <button type="button" class="btn btn-xs btn-secondary" data-copy="${U.escapeHTML(toM.accountNo)}">Copy</button>
            </div>
            <div class="copy-field">
              <span>Nội dung: <strong>${U.escapeHTML(memo)}</strong></span>
              <button type="button" class="btn btn-xs btn-secondary" data-copy="${U.escapeHTML(memo)}">Copy</button>
            </div>
            <div class="copy-field">
              <span>Số tiền: <strong class="money">${U.formatVND(amount)}</strong></span>
              <button type="button" class="btn btn-xs btn-secondary" data-copy="${amount}">Copy</button>
            </div>
          </div>
        </div>
      `;
    }

    const html = `
      <div class="modal-head">
        <h2>💸 Thanh toán công nợ</h2>
        <button type="button" class="btn-icon" data-modal-close>✕</button>
      </div>
      <div class="modal-body">
        <div class="row" style="justify-content:center;gap:12px;padding:10px;background:var(--bg-surface-muted);border-radius:var(--radius-md);flex-wrap:wrap;">
          <div class="row" style="gap:8px;">
            ${U.renderAvatarHTML(fromM, { extraStyle: "border:none;" })}
            <div>
              <strong>${U.escapeHTML(fromM.name)}</strong>
              <div class="fs-xs text-muted">Người nợ (phải trả)</div>
            </div>
          </div>
          <span class="fw-800 text-muted">→ trả cho →</span>
          <div class="row" style="gap:8px;">
            ${U.renderAvatarHTML(toM, { extraStyle: "border:none;" })}
            <div>
              <strong>${U.escapeHTML(toM.name)}</strong>
              <div class="fs-xs text-muted">Người nhận</div>
            </div>
          </div>
        </div>

        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Số tiền thanh toán (VND)</label>
            <input class="input input-lg-money" id="st-amount" inputmode="numeric" value="${amount}" />
            ${isRoundedFromOrig ? `<span class="form-hint money">Làm tròn từ ${U.formatVND(originalAmount)}</span>` : ""}
          </div>
          <div class="form-group">
            <label class="form-label">Phương thức</label>
            <select class="select" id="st-method" style="height:52px;">
              <option value="VietQR">VietQR / Chuyển khoản</option>
              <option value="Tiền mặt">Tiền mặt</option>
              <option value="MoMo / ZaloPay">MoMo / ZaloPay</option>
            </select>
          </div>
        </div>

        <div id="qr-container">${qrMarkup()}</div>

        <div class="form-group">
          <label class="form-label">Ghi chú (tuỳ chọn)</label>
          <input class="input" id="st-note" value="${U.escapeHTML(memo)}" />
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-secondary" data-modal-close>Đóng</button>
        <button type="button" class="btn btn-success" id="confirm-settle-btn">✓ Xác nhận đã chuyển</button>
      </div>
    `;

    const root = mount(html, { size: "sm" });

    function bindCopy() {
      root.querySelectorAll("[data-copy]").forEach((btn) => {
        btn.onclick = async () => {
          const ok = await U.copyText(btn.dataset.copy);
          window.BillApp.toast(ok ? "Đã sao chép!" : "Không thể sao chép");
        };
      });
      const editBank = document.getElementById("edit-payee-bank-btn");
      if (editBank) {
        editBank.onclick = () => {
          close();
          onEditMemberBank(toM);
        };
      }
      const myBankSel = document.getElementById("st-my-bank");
      const openBankBtn = document.getElementById("st-open-bank-btn");
      const getCurrentDlUrl = () => U.buildBankDeeplinkUrl({
        appCode: myBankSel ? myBankSel.value : (U.getMyBankApp ? U.getMyBankApp() : "MB"),
        toBankCode: toM.bankCode,
        accountNo: toM.accountNo,
        accountName: toM.accountName || toM.name,
        amount,
        info: memo,
      });
      if (myBankSel) {
        myBankSel.onchange = () => {
          U.setMyBankApp(myBankSel.value);
        };
      }
      if (openBankBtn) {
        openBankBtn.onclick = () => {
          const targetUrl = getCurrentDlUrl();
          if (!targetUrl) {
            window.BillApp?.toast?.("Chưa có thông tin ngân hàng người nhận.");
            return;
          }
          // Same-window navigation lets iOS/Android Universal Link jump directly into the bank app
          // instead of trapping the user in a blank target="_blank" browser tab.
          window.location.href = targetUrl;
        };
      }
    }

    bindCopy();

    let qrTimer = null;
    document.getElementById("st-amount").addEventListener("input", (e) => {
      amount = U.parseAmount(e.target.value);
      clearTimeout(qrTimer);
      qrTimer = setTimeout(() => {
        const box = document.getElementById("qr-container");
        if (box) {
          box.innerHTML = qrMarkup();
          bindCopy();
        }
      }, 300);
    });
    document.getElementById("st-method").addEventListener("change", (e) => {
      method = e.target.value;
      document.getElementById("qr-container").style.display = method === "VietQR" ? "block" : "none";
    });
    document.getElementById("confirm-settle-btn").addEventListener("click", () => {
      if (amount <= 0) {
        window.BillApp.toast("Số tiền phải lớn hơn 0.");
        return;
      }
      onConfirm({
        id: U.uid("st"),
        from: fromM.id,
        to: toM.id,
        amount,
        method,
        date: U.todayISO(),
        note: document.getElementById("st-note").value.trim(),
        createdAt: Date.now(),
      });
      close();
    });
  }

  /* ------------------------------------------------------------------------
     3. GROUP MODAL (Create / Edit)
     ------------------------------------------------------------------------ */
  function openGroupModal(existingGroup, onSave) {
    const isEdit = Boolean(existingGroup);
    let emoji = existingGroup?.emoji || "🍜";
    let color = existingGroup?.color || U.AVATAR_COLORS[0];
    let draftMembers = isEdit ? (existingGroup?.members || []).map((m) => ({ ...m })) : [];

    function normMemKey(n) {
      return U.removeDiacritics(String(n || "")).toLowerCase().trim();
    }

    function isMemberBusy(mid) {
      if (!isEdit || !existingGroup) return false;
      const inExp = (existingGroup.expenses || []).some((e) =>
        (e.payers || []).some((p) => p.memberId === mid && Number(p.amount) > 0) ||
        (e.participants || []).includes(mid) ||
        (e.items || []).some((it) => (it.memberIds || []).includes(mid))
      );
      if (inExp) return true;
      if ((existingGroup.fundContributions || []).some((fc) => fc.memberId === mid)) return true;
      if ((existingGroup.settlements || []).some((st) => st.from === mid || st.to === mid)) return true;
      return false;
    }

    function renderEditMembersSection() {
      const contacts = window.BillStore?.loadContacts?.() || [];
      const curKeys = new Set(draftMembers.map((m) => normMemKey(m.name)));
      const availContacts = contacts.filter((c) => !curKeys.has(normMemKey(c.name)));
      return `
        <div class="stack-sm">
          <div class="row-between">
            <label class="form-label" style="margin:0;">Thành viên trong nhóm (${draftMembers.length})</label>
          </div>
          ${draftMembers.length === 0 ? `
            <div class="fs-xs text-muted" style="padding:8px 10px;border:1px dashed var(--border-strong);border-radius:var(--radius-sm);">
              Chưa có thành viên nào — chọn từ Danh bạ quen hoặc thêm thành viên phát sinh bên dưới.
            </div>
          ` : `
            <div class="row-wrap" style="gap:6px;">
              ${draftMembers.map((m) => {
                const busy = isMemberBusy(m.id);
                const hasBank = Boolean(m.bankCode && m.accountNo);
                return `
                  <span class="chip-toggle selected" style="padding:5px 8px 5px 10px;gap:6px;">
                    <span>${hasBank ? "🏦 " : ""}${U.escapeHTML(m.name)}</span>
                    ${busy
                      ? `<span title="Đã có giao dịch, không thể bỏ" style="font-size:0.72rem;opacity:0.85;">🔒</span>`
                      : `<button type="button" data-grp-rm-mem="${m.id}" aria-label="Bỏ ${U.escapeHTML(m.name)}" style="background:none;border:none;color:inherit;font-weight:800;cursor:pointer;padding:0 2px;line-height:1;">✕</button>`}
                  </span>
                `;
              }).join("")}
            </div>
          `}

          ${availContacts.length ? `
            <div style="padding:10px 12px;background:var(--bg-surface-muted);border-radius:var(--radius-md);">
              <div class="row-between mb-1" style="gap:6px;">
                <span class="fs-xs fw-700 text-muted">📒 Thêm nhanh từ Danh bạ &amp; STK quen (${availContacts.length}):</span>
                ${availContacts.length > 1 ? `<button type="button" class="btn btn-xs btn-soft" id="grp-add-all-ct">＋ Thêm tất cả</button>` : ""}
              </div>
              <div class="row-wrap mt-1" style="gap:6px;">
                ${availContacts.map((c) => `<button type="button" class="quick-pill" data-grp-add-ct="${c.id}">${c.bankCode && c.accountNo ? "🏦 " : "＋ "}${U.escapeHTML(c.name)}</button>`).join("")}
              </div>
            </div>
          ` : ""}

          <div>
            <div class="fs-xs fw-700 text-muted mb-1">＋ Thêm thành viên phát sinh (chưa có trong Danh bạ)</div>
            <div class="row" style="gap:6px;">
              <input class="input flex-1" id="grp-extra-mem-input" placeholder="Nhập tên (VD: Minh, Lan...)" style="height:36px;" />
              <button type="button" class="btn btn-sm btn-secondary" id="grp-extra-mem-btn">＋ Thêm</button>
            </div>
          </div>
        </div>
      `;
    }

    const html = `
      <div class="modal-head">
        <h2>${isEdit ? "⚙️ Cài đặt nhóm" : "✨ Tạo nhóm chi tiêu mới"}</h2>
        <button type="button" class="btn-icon" data-modal-close>✕</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label class="form-label">Tên nhóm / Chuyến đi *</label>
          <input class="input" id="grp-name" placeholder="VD: Kara 550, Ruby Bảo Bối của Tài,..." value="${U.escapeHTML(existingGroup?.name || "")}" />
          ${!isEdit ? `
            <div class="row-wrap mt-2" style="gap:6px;">
              <button type="button" class="quick-pill" data-grp-preset="Kara 550" data-grp-emoji="🎤">🎤 Kara 550</button>
              <button type="button" class="quick-pill" data-grp-preset="Ruby Bảo Bối của Tài" data-grp-emoji="🎉">🎉 Ruby Bảo Bối của Tài</button>
            </div>
          ` : ""}
        </div>
        <div class="form-group">
          <label class="form-label">Biểu tượng nhóm</label>
          <div class="row-wrap" id="grp-emoji-picker">
            ${U.GROUP_EMOJIS.map((em) => `<button type="button" class="chip-toggle ${em === emoji ? "selected" : ""}" data-emoji="${em}" style="font-size:1.15rem;padding:6px 10px;">${em}</button>`).join("")}
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Mô tả ngắn</label>
          <input class="input" id="grp-desc" placeholder="VD: Chi tiêu ăn uống, phòng ở, thuê xe..." value="${U.escapeHTML(existingGroup?.description || "")}" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Ngân sách dự kiến (VND)</label>
            <input class="input money" id="grp-budget" inputmode="numeric" placeholder="0 = không giới hạn" value="${existingGroup?.budget || ""}" />
          </div>
          <div class="form-group">
            <label class="form-label">Tiền tệ mặc định</label>
            <select class="select" id="grp-currency">
              ${Object.entries(U.CURRENCIES).map(([k, v]) => `<option value="${k}" ${(existingGroup?.currency || "VND") === k ? "selected" : ""}>${v.label}</option>`).join("")}
            </select>
          </div>
        </div>

        ${!isEdit ? (() => {
          const contacts = window.BillStore?.loadContacts?.() || [];
          return `
          <div class="form-group">
            <div class="row-between mb-1">
              <label class="form-label" style="margin:0;">Thành viên ban đầu (cách nhau bởi dấu phẩy) *</label>
              ${contacts.length ? `<div class="row" style="gap:6px;"><button type="button" class="btn btn-xs btn-soft" id="grp-select-all-members" style="padding:2px 7px;">Chọn tất cả</button><button type="button" class="btn btn-xs btn-ghost" id="grp-clear-members" style="padding:2px 6px;">Xóa hết</button></div>` : ""}
            </div>
            <input class="input" id="grp-members" placeholder="VD: Trung,Tài,Ý,Sơn,Huân,Huy" value="" />
            ${contacts.length ? `
              <div class="fs-xs text-muted mt-2">Chạm chọn thành viên có trong nhóm (tự kèm STK VietQR):</div>
              <div class="row-wrap mt-1" style="gap:6px;" id="grp-contacts-grid">
                ${contacts.map((c) => `<button type="button" class="chip-toggle" data-grp-contact="${U.escapeHTML(c.name)}" style="padding:6px 11px;font-size:0.8rem;border-radius:99px;">${c.bankCode && c.accountNo ? "🏦 " : ""}${U.escapeHTML(c.name)}</button>`).join("")}
              </div>
            ` : ""}
            <span class="form-hint">Thành viên có trong Danh bạ sẽ tự điền sẵn số tài khoản VietQR.</span>
          </div>`;
        })() : `<div class="form-group" id="grp-edit-members-wrap">${renderEditMembersSection()}</div>`}

        <div class="card" style="padding:14px;background:var(--bg-surface-muted);">
          <label class="row" style="cursor:pointer;gap:10px;">
            <input type="checkbox" id="grp-fund-enabled" ${existingGroup?.fundEnabled ? "checked" : ""} style="width:18px;height:18px;accent-color:var(--color-primary-600);" />
            <div>
              <strong class="fs-sm">Bật Quỹ chung nhóm</strong>
              <div class="fs-xs text-muted">Mọi người đóng tiền trước vào quỹ, chi tiêu trừ thẳng quỹ và tự cân đối tiền dư cuối chuyến.</div>
            </div>
          </label>
          <div class="form-group mt-3" id="grp-fund-target-wrap" style="${existingGroup?.fundEnabled ? "" : "display:none;"}">
            <label class="form-label fs-xs">Mức đóng quỹ dự kiến / người (VND)</label>
            <input class="input money" id="grp-fund-target" inputmode="numeric" placeholder="VD: 500000" value="${existingGroup?.fundTargetPerMember || ""}" />
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-secondary" data-modal-close>Hủy</button>
        <button type="button" class="btn btn-primary" id="save-group-btn">${isEdit ? "Lưu cài đặt" : "Tạo nhóm"}</button>
      </div>
    `;

    const root = mount(html);
    const syncGrpContactChips = () => {
      const inp = document.getElementById("grp-members");
      const curSet = new Set(
        (inp?.value || "").split(",").map((s) => U.removeDiacritics(s).toLowerCase().trim()).filter(Boolean)
      );
      root.querySelectorAll("[data-grp-contact]").forEach((btn) => {
        const key = U.removeDiacritics(btn.dataset.grpContact || "").toLowerCase().trim();
        const active = curSet.has(key);
        btn.classList.toggle("selected", active);
        btn.style.background = active ? "#0d9488" : "";
        btn.style.color = active ? "#fff" : "";
        btn.style.borderColor = active ? "#0d9488" : "";
      });
    };
    document.getElementById("grp-members")?.addEventListener("input", syncGrpContactChips);
    document.getElementById("grp-select-all-members")?.addEventListener("click", () => {
      const inp = document.getElementById("grp-members");
      if (!inp) return;
      const allNames = Array.from(root.querySelectorAll("[data-grp-contact]")).map((b) => b.dataset.grpContact);
      inp.value = allNames.join(", ");
      syncGrpContactChips();
    });
    document.getElementById("grp-clear-members")?.addEventListener("click", () => {
      const inp = document.getElementById("grp-members");
      if (inp) { inp.value = ""; syncGrpContactChips(); inp.focus(); }
    });
    if (isEdit) {
      setTimeout(() => {
        const nameEl = document.getElementById("grp-name");
        if (nameEl) { nameEl.focus(); nameEl.select(); }
      }, 60);
    }

    function bindEditMembersEvents() {
      const wrap = document.getElementById("grp-edit-members-wrap");
      if (!wrap) return;
      const refreshEditMembers = () => {
        wrap.innerHTML = renderEditMembersSection();
        bindEditMembersEvents();
      };
      wrap.querySelectorAll("[data-grp-rm-mem]").forEach((btn) => {
        btn.onclick = () => {
          const mid = btn.dataset.grpRmMem;
          draftMembers = draftMembers.filter((m) => m.id !== mid);
          refreshEditMembers();
        };
      });
      wrap.querySelectorAll("[data-grp-add-ct]").forEach((btn) => {
        btn.onclick = () => {
          const contacts = window.BillStore?.loadContacts?.() || [];
          const ct = contacts.find((c) => c.id === btn.dataset.grpAddCt);
          if (!ct || draftMembers.some((m) => normMemKey(m.name) === normMemKey(ct.name))) return;
          draftMembers.push({
            id: U.uid("m"),
            name: ct.name,
            color: ct.color || U.AVATAR_COLORS[draftMembers.length % U.AVATAR_COLORS.length],
            avatarEmoji: ct.avatarEmoji || "",
            avatarImage: ct.avatarImage || "",
            bankCode: ct.bankCode || "",
            accountNo: ct.accountNo || "",
            accountName: ct.accountName || "",
          });
          refreshEditMembers();
        };
      });
      document.getElementById("grp-add-all-ct")?.addEventListener("click", () => {
        const contacts = window.BillStore?.loadContacts?.() || [];
        const curKeys = new Set(draftMembers.map((m) => normMemKey(m.name)));
        contacts.forEach((ct) => {
          if (curKeys.has(normMemKey(ct.name))) return;
          curKeys.add(normMemKey(ct.name));
          draftMembers.push({
            id: U.uid("m"),
            name: ct.name,
            color: ct.color || U.AVATAR_COLORS[draftMembers.length % U.AVATAR_COLORS.length],
            avatarEmoji: ct.avatarEmoji || "",
            avatarImage: ct.avatarImage || "",
            bankCode: ct.bankCode || "",
            accountNo: ct.accountNo || "",
            accountName: ct.accountName || "",
          });
        });
        refreshEditMembers();
      });
      const addExtra = () => {
        const inp = document.getElementById("grp-extra-mem-input");
        if (!inp) return;
        const names = inp.value.split(",").map((s) => s.trim()).filter(Boolean);
        if (!names.length) {
          window.BillApp.toast("Nhập tên thành viên phát sinh trước nhé.");
          return;
        }
        let added = 0;
        names.forEach((nm) => {
          if (draftMembers.some((m) => normMemKey(m.name) === normMemKey(nm))) return;
          const ct = window.BillStore?.findContactByName?.(nm);
          draftMembers.push({
            id: U.uid("m"),
            name: ct ? ct.name : nm,
            color: ct?.color || U.AVATAR_COLORS[draftMembers.length % U.AVATAR_COLORS.length],
            avatarEmoji: ct?.avatarEmoji || "",
            avatarImage: ct?.avatarImage || "",
            bankCode: ct?.bankCode || "",
            accountNo: ct?.accountNo || "",
            accountName: ct?.accountName || "",
          });
          added++;
        });
        if (!added) {
          window.BillApp.toast("Thành viên này đã có trong nhóm rồi.");
          return;
        }
        refreshEditMembers();
      };
      document.getElementById("grp-extra-mem-btn")?.addEventListener("click", addExtra);
      document.getElementById("grp-extra-mem-input")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); addExtra(); }
      });
    }
    bindEditMembersEvents();
    root.querySelectorAll("[data-grp-contact]").forEach((btn) => {
      btn.onclick = () => {
        const inp = document.getElementById("grp-members");
        if (!inp) return;
        const cur = inp.value.split(",").map((s) => s.trim()).filter(Boolean);
        const nm = btn.dataset.grpContact;
        const nmKey = U.removeDiacritics(nm).toLowerCase().trim();
        const idx = cur.findIndex((x) => U.removeDiacritics(x).toLowerCase().trim() === nmKey);
        if (idx >= 0) cur.splice(idx, 1);
        else cur.push(nm);
        inp.value = cur.join(", ");
        syncGrpContactChips();
      };
    });
    syncGrpContactChips();
    root.querySelectorAll("[data-grp-preset]").forEach((btn) => {
      btn.onclick = () => {
        const nameEl = document.getElementById("grp-name");
        if (nameEl) nameEl.value = btn.dataset.grpPreset;
        emoji = btn.dataset.grpEmoji;
        root.querySelectorAll("[data-emoji]").forEach((b) => b.classList.toggle("selected", b.dataset.emoji === emoji));
      };
    });
    root.querySelectorAll("[data-emoji]").forEach((btn) => {
      btn.onclick = () => {
        emoji = btn.dataset.emoji;
        root.querySelectorAll("[data-emoji]").forEach((b) => b.classList.toggle("selected", b === btn));
      };
    });
    document.getElementById("grp-fund-enabled").addEventListener("change", (e) => {
      document.getElementById("grp-fund-target-wrap").style.display = e.target.checked ? "flex" : "none";
    });
    document.getElementById("save-group-btn").addEventListener("click", () => {
      const name = document.getElementById("grp-name").value.trim();
      if (!name) {
        window.BillApp.toast("Vui lòng nhập tên nhóm.");
        return;
      }
      const payload = {
        name,
        emoji,
        color,
        description: document.getElementById("grp-desc").value.trim(),
        budget: U.parseAmount(document.getElementById("grp-budget").value),
        currency: document.getElementById("grp-currency").value,
        fundEnabled: document.getElementById("grp-fund-enabled").checked,
        fundTargetPerMember: U.parseAmount(document.getElementById("grp-fund-target").value),
      };
      if (!isEdit) {
        const names = document.getElementById("grp-members").value
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (names.length < 2) {
          window.BillApp.toast("Nhóm cần ít nhất 2 thành viên.");
          return;
        }
        payload.members = names.map((nm, i) => {
          const ct = window.BillStore?.findContactByName?.(nm);
          return {
            id: U.uid("m"),
            name: ct ? ct.name : nm,
            color: ct?.color || U.AVATAR_COLORS[i % U.AVATAR_COLORS.length],
            avatarEmoji: ct?.avatarEmoji || "",
            avatarImage: ct?.avatarImage || "",
            bankCode: ct?.bankCode || "",
            accountNo: ct?.accountNo || "",
            accountName: ct?.accountName || "",
          };
        });
      } else {
        payload.members = draftMembers;
      }
      onSave(payload);
      close();
    });
  }

  /* ------------------------------------------------------------------------
     4. MEMBER MODAL (Add / Edit with Avatar Modes & Bank Account for VietQR)
     ------------------------------------------------------------------------ */
  function openMemberModal(existingMember, onSave, opts = {}) {
    const isEdit = Boolean(existingMember);
    const savedContacts = !isEdit && !opts.hideContacts ? (window.BillStore?.loadContacts?.() || []) : [];
    let nameDraft = existingMember?.name || "";
    let color = existingMember?.color || U.AVATAR_COLORS[Math.floor(Math.random() * U.AVATAR_COLORS.length)];
    let avatarEmoji = typeof existingMember?.avatarEmoji === "string" ? existingMember.avatarEmoji.trim() : "";
    let avatarImage = typeof existingMember?.avatarImage === "string" && existingMember.avatarImage.startsWith("data:image/") ? existingMember.avatarImage : "";
    let avatarMode = avatarImage ? "image" : avatarEmoji ? "emoji" : "initials";

    function renderAvatarPreview() {
      const previewMember = {
        name: nameDraft.trim() || "?",
        color,
        avatarEmoji: avatarMode === "emoji" ? avatarEmoji : "",
        avatarImage: avatarMode === "image" ? avatarImage : "",
      };
      return U.renderAvatarHTML(previewMember, {
        sizeClass: "avatar-lg",
        extraStyle: "width:48px;height:48px;border:2px solid var(--border-subtle, #e2e8f0);",
      });
    }

    function renderColorSwatches() {
      return `
        <div class="row-wrap" id="mem-color-swatches">
          ${U.AVATAR_COLORS.map((c) => `<button type="button" data-color="${c}" aria-label="Màu ${c}" style="width:28px;height:28px;border-radius:50%;background:${c};border:3px solid ${c === color ? "#0f172a" : "transparent"};cursor:pointer;"></button>`).join("")}
        </div>
      `;
    }

    function renderAvatarPanel() {
      if (avatarMode === "emoji") {
        return `
          <div class="stack-sm">
            <div class="row-wrap" style="gap:6px;" id="mem-emoji-grid">
              ${U.AVATAR_EMOJIS.map((em) => `<button type="button" class="chip-toggle ${em === avatarEmoji ? "selected" : ""}" data-mem-emoji="${em}" style="font-size:1.15rem;padding:4px 8px;min-width:36px;justify-content:center;">${em}</button>`).join("")}
            </div>
            <div class="row" style="gap:8px;align-items:center;">
              <label class="fs-xs text-muted" for="mem-custom-emoji" style="white-space:nowrap;">Emoji khác:</label>
              <input class="input" id="mem-custom-emoji" maxlength="4" placeholder="VD: 🥰" value="${U.escapeHTML(avatarEmoji)}" style="height:34px;width:96px;text-align:center;font-size:1.05rem;" />
            </div>
            <div>
              <div class="fs-xs text-muted mb-1">Màu nền</div>
              ${renderColorSwatches()}
            </div>
          </div>
        `;
      }
      if (avatarMode === "image") {
        return `
          <div class="stack-sm">
            <div class="row" style="gap:10px;align-items:center;flex-wrap:wrap;">
              ${avatarImage ? `<img src="${U.escapeHTML(avatarImage)}" alt="Xem trước ảnh đại diện" style="width:52px;height:52px;border-radius:50%;object-fit:cover;border:2px solid var(--border-subtle, #e2e8f0);" />` : ""}
              <label class="btn btn-sm btn-secondary" style="cursor:pointer;">
                📷 ${avatarImage ? "Đổi ảnh khác" : "Chọn ảnh đại diện"}
                <input type="file" accept="image/*" id="mem-avatar-file" style="display:none;" />
              </label>
              ${avatarImage ? `<button type="button" class="btn btn-xs btn-danger-soft" id="mem-avatar-clear">Xóa ảnh</button>` : ""}
            </div>
            <span class="form-hint">Ảnh sẽ được tự động nén gọn (220px) để lưu nhanh trong máy.</span>
          </div>
        `;
      }
      return `
        <div>
          <div class="fs-xs text-muted mb-1">Chọn màu nền</div>
          ${renderColorSwatches()}
        </div>
      `;
    }

    const html = `
      <div class="modal-head">
        <h2>${isEdit ? "👤 Sửa thành viên" : "👤 Thêm thành viên mới"}</h2>
        <button type="button" class="btn-icon" data-modal-close>✕</button>
      </div>
      <div class="modal-body">
        ${savedContacts.length ? `
          <div class="form-group" style="margin-bottom:4px;">
            <div class="fs-xs text-muted mb-1">Chạm chọn nhanh từ <strong>Danh bạ quen</strong> (tự điền tên, avatar &amp; STK):</div>
            <div class="row-wrap" style="gap:6px;">
              ${savedContacts.map((c) => `<button type="button" class="quick-pill" data-mem-contact="${c.id}">${c.bankCode && c.accountNo ? "🏦 " : ""}${U.escapeHTML(c.name)}</button>`).join("")}
            </div>
          </div>
        ` : ""}
        <div class="row" style="gap:12px;align-items:flex-end;">
          <div id="mem-avatar-preview" style="flex-shrink:0;padding-bottom:1px;">
            ${renderAvatarPreview()}
          </div>
          <div class="form-group flex-1" style="margin:0;">
            <label class="form-label">Tên hiển thị *</label>
            <input class="input" id="mem-name" placeholder="VD: Anh Tú, Bé Nhi..." value="${U.escapeHTML(nameDraft)}" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Ảnh đại diện</label>
          <div class="segmented w-full" id="mem-avatar-mode-seg">
            <button type="button" data-avatar-mode="initials" class="${avatarMode === "initials" ? "active" : ""}" style="flex:1;">Chữ cái</button>
            <button type="button" data-avatar-mode="emoji" class="${avatarMode === "emoji" ? "active" : ""}" style="flex:1;">Emoji</button>
            <button type="button" data-avatar-mode="image" class="${avatarMode === "image" ? "active" : ""}" style="flex:1;">Ảnh đại diện</button>
          </div>
          <div id="mem-avatar-panel" class="mt-2" style="padding:10px 12px;background:var(--bg-surface-muted);border-radius:var(--radius-md);">
            ${renderAvatarPanel()}
          </div>
        </div>
        <div class="divider"></div>
        <div class="row-between" style="flex-wrap:wrap;gap:8px;">
          <div class="fs-xs fw-700 text-muted">THÔNG TIN NGÂN HÀNG (ĐỂ TỰ TẠO MÃ VIETQR)</div>
          <label class="btn btn-xs btn-soft" style="cursor:pointer;">
            📷 Quét ảnh mã QR ngân hàng
            <input type="file" accept="image/*" id="mem-qr-upload" style="display:none;" />
          </label>
        </div>
        <div id="mem-qr-status" class="fs-xs text-muted" style="display:none;"></div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Ngân hàng</label>
            <select class="select" id="mem-bank">
              <option value="">-- Chưa chọn --</option>
              ${U.VN_BANKS.map((b) => `<option value="${b.code}" ${existingMember?.bankCode === b.code ? "selected" : ""}>${b.code} — ${b.name}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Số tài khoản</label>
            <input class="input money" id="mem-accno" placeholder="VD: 0988123456" value="${U.escapeHTML(existingMember?.accountNo || "")}" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Tên chủ tài khoản (không dấu)</label>
          <input class="input" id="mem-accname" placeholder="VD: NGUYEN VAN A" value="${U.escapeHTML(existingMember?.accountName || "")}" />
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-secondary" data-modal-close>Hủy</button>
        <button type="button" class="btn btn-primary" id="save-mem-btn">${isEdit ? "Lưu thay đổi" : "Thêm vào nhóm"}</button>
      </div>
    `;
    const root = mount(html, { size: "sm" });

    function updatePreview() {
      const box = document.getElementById("mem-avatar-preview");
      if (box) box.innerHTML = renderAvatarPreview();
    }

    function bindPanelEvents() {
      root.querySelectorAll("[data-color]").forEach((btn) => {
        btn.onclick = () => {
          color = btn.dataset.color;
          root.querySelectorAll("[data-color]").forEach((b) => {
            b.style.borderColor = b === btn ? "#0f172a" : "transparent";
          });
          updatePreview();
        };
      });

      root.querySelectorAll("[data-mem-emoji]").forEach((btn) => {
        btn.onclick = () => {
          avatarEmoji = btn.dataset.memEmoji;
          const customInput = document.getElementById("mem-custom-emoji");
          if (customInput) customInput.value = avatarEmoji;
          root.querySelectorAll("[data-mem-emoji]").forEach((b) => b.classList.toggle("selected", b === btn));
          updatePreview();
        };
      });

      const customEmojiEl = document.getElementById("mem-custom-emoji");
      if (customEmojiEl) {
        customEmojiEl.addEventListener("input", (e) => {
          avatarEmoji = e.target.value.trim();
          root.querySelectorAll("[data-mem-emoji]").forEach((b) => b.classList.toggle("selected", b.dataset.memEmoji === avatarEmoji));
          updatePreview();
        });
      }

      const fileEl = document.getElementById("mem-avatar-file");
      if (fileEl) {
        fileEl.addEventListener("change", async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          try {
            const compressed = await U.compressImageFile(file, 220, 0.78);
            if (typeof compressed === "string" && compressed.startsWith("data:image/")) {
              avatarImage = compressed;
              avatarEmoji = "";
              refreshAvatarPanel();
              updatePreview();
            } else {
              window.BillApp.toast("Định dạng ảnh không hợp lệ.");
            }
          } catch {
            window.BillApp.toast("Không thể đọc file ảnh này.");
          }
        });
      }

      const clearBtn = document.getElementById("mem-avatar-clear");
      if (clearBtn) {
        clearBtn.onclick = () => {
          avatarImage = "";
          refreshAvatarPanel();
          updatePreview();
        };
      }
    }

    function refreshAvatarPanel() {
      const panel = document.getElementById("mem-avatar-panel");
      if (panel) panel.innerHTML = renderAvatarPanel();
      bindPanelEvents();
    }

    document.getElementById("mem-qr-upload")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      const statusEl = document.getElementById("mem-qr-status");
      if (!file) return;
      if (statusEl) {
        statusEl.style.display = "block";
        statusEl.className = "fs-xs text-muted";
        statusEl.textContent = "⏳ Đang đọc mã QR ngân hàng...";
      }
      try {
        const rawQR = await U.decodeQRImageFile(file);
        const info = U.parseVietQRPayload(rawQR);
        if (!info) {
          throw new Error("Ảnh có mã QR nhưng không phải định dạng VietQR / NAPAS 247.");
        }
        if (info.bankCode) {
          const sel = document.getElementById("mem-bank");
          if (sel) sel.value = info.bankCode;
        }
        if (info.accountNo) {
          const acc = document.getElementById("mem-accno");
          if (acc) acc.value = info.accountNo;
        }
        if (info.accountName) {
          const nm = document.getElementById("mem-accname");
          if (nm) nm.value = info.accountName;
        }
        if (statusEl) {
          statusEl.className = info.bankCode ? "fs-xs text-pos fw-700" : "fs-xs fw-700";
          if (!info.bankCode) statusEl.style.color = "var(--color-warning, #d97706)";
          else statusEl.style.color = "";
          const bankNote = info.bankCode
            ? (info.bankName || info.bankCode)
            : `Mã ngân hàng ${info.bankBin || "?"} (hãy chọn tên ngân hàng thủ công)`;
          statusEl.textContent = `✓ Đã điền tự động: ${bankNote} · ${info.accountNo}${info.accountName ? " · " + info.accountName : ""}`;
        }
        window.BillApp.toast("Đã đọc mã QR và tự điền STK ✓");
      } catch (err) {
        if (statusEl) {
          statusEl.className = "fs-xs text-neg fw-700";
          statusEl.textContent = "⚠️ " + (err?.message || "Không đọc được mã QR.");
        }
        window.BillApp.toast(err?.message || "Không đọc được mã QR.");
      }
      e.target.value = "";
    });

    root.querySelectorAll("[data-mem-contact]").forEach((btn) => {
      btn.onclick = () => {
        const ct = savedContacts.find((c) => c.id === btn.dataset.memContact);
        if (!ct) return;
        nameDraft = ct.name;
        color = ct.color || color;
        avatarEmoji = typeof ct.avatarEmoji === "string" ? ct.avatarEmoji.trim() : "";
        avatarImage = typeof ct.avatarImage === "string" && ct.avatarImage.startsWith("data:image/") ? ct.avatarImage : "";
        avatarMode = avatarImage ? "image" : avatarEmoji ? "emoji" : "initials";
        const nmEl = document.getElementById("mem-name");
        if (nmEl) nmEl.value = ct.name;
        const bEl = document.getElementById("mem-bank");
        if (bEl) bEl.value = ct.bankCode || "";
        const accEl = document.getElementById("mem-accno");
        if (accEl) accEl.value = ct.accountNo || "";
        const anEl = document.getElementById("mem-accname");
        if (anEl) anEl.value = ct.accountName || "";
        root.querySelectorAll("[data-avatar-mode]").forEach((b) => b.classList.toggle("active", b.dataset.avatarMode === avatarMode));
        refreshAvatarPanel();
        updatePreview();
        window.BillApp.toast(`Đã điền thông tin "${ct.name}" từ Danh bạ ✓`);
      };
    });

    document.getElementById("mem-name").addEventListener("input", (e) => {
      nameDraft = e.target.value;
      updatePreview();
    });

    root.querySelectorAll("[data-avatar-mode]").forEach((btn) => {
      btn.onclick = () => {
        avatarMode = btn.dataset.avatarMode;
        if (avatarMode === "initials") {
          avatarEmoji = "";
          avatarImage = "";
        } else if (avatarMode === "emoji") {
          avatarImage = "";
        }
        root.querySelectorAll("[data-avatar-mode]").forEach((b) => b.classList.toggle("active", b === btn));
        refreshAvatarPanel();
        updatePreview();
      };
    });

    bindPanelEvents();

    document.getElementById("save-mem-btn").addEventListener("click", () => {
      const name = document.getElementById("mem-name").value.trim();
      if (!name) {
        window.BillApp.toast("Vui lòng nhập tên thành viên.");
        return;
      }
      const outEmoji = avatarMode === "emoji" ? avatarEmoji.trim() : "";
      const outImage = avatarMode === "image" && avatarImage.startsWith("data:image/") ? avatarImage : "";
      const memberPayload = {
        id: existingMember?.id || U.uid("m"),
        name,
        color,
        avatarEmoji: outEmoji,
        avatarImage: outImage,
        bankCode: document.getElementById("mem-bank").value,
        accountNo: document.getElementById("mem-accno").value.trim(),
        accountName: document.getElementById("mem-accname").value.trim().toUpperCase(),
      };
      if (memberPayload.bankCode && memberPayload.accountNo && window.BillStore?.upsertContact) {
        window.BillStore.upsertContact(memberPayload);
      }
      close();
      onSave(memberPayload);
    });
  }

  /* ------------------------------------------------------------------------
     5. FUND CONTRIBUTION MODAL (Add / Edit)
     ------------------------------------------------------------------------ */
  function openFundModal(group, onSave, existingContribution = null, opts = {}) {
    const isEdit = Boolean(existingContribution);
    const selMemberId = existingContribution?.memberId || opts.defaultMemberId || group.members[0]?.id || "";
    const selMember = group.members.find((m) => m.id === selMemberId);
    const initAmount = isEdit
      ? existingContribution.amount
      : (opts.defaultAmount > 0 ? opts.defaultAmount : (group.fundTargetPerMember || 500000));
    const initDate = existingContribution?.date || U.todayISO();
    const initNote = existingContribution?.note || "";
    const html = `
      <div class="modal-head">
        <h2>${isEdit ? "✏️ Sửa khoản đóng quỹ" : (opts.defaultMemberId && selMember ? `🏦 Đóng quỹ · ${U.escapeHTML(selMember.name)}` : "🏦 Ghi nhận đóng quỹ nhóm")}</h2>
        <button type="button" class="btn-icon" data-modal-close>✕</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label class="form-label">Người đóng quỹ</label>
          <select class="select" id="fc-member">
            ${group.members.map((m) => `<option value="${m.id}" ${m.id === selMemberId ? "selected" : ""}>${U.escapeHTML(m.name)}</option>`).join("")}
          </select>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Số tiền (VND)</label>
            <input class="input input-lg-money" id="fc-amount" inputmode="numeric" value="${initAmount}" />
          </div>
          <div class="form-group">
            <label class="form-label">Ngày đóng</label>
            <input class="input" id="fc-date" type="date" value="${initDate}" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Ghi chú</label>
          <input class="input" id="fc-note" placeholder="VD: Đóng quỹ đợt 1" value="${U.escapeHTML(initNote)}" />
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-secondary" data-modal-close>Hủy</button>
        <button type="button" class="btn btn-primary" id="save-fc-btn">${isEdit ? "Lưu thay đổi" : "Lưu khoản đóng quỹ"}</button>
      </div>
    `;
    mount(html, { size: "sm" });
    document.getElementById("save-fc-btn").addEventListener("click", () => {
      const amount = U.parseAmount(document.getElementById("fc-amount").value);
      if (amount <= 0) {
        window.BillApp.toast("Số tiền phải lớn hơn 0.");
        return;
      }
      const payload = {
        id: existingContribution?.id || U.uid("fc"),
        memberId: document.getElementById("fc-member").value,
        amount,
        date: document.getElementById("fc-date").value || U.todayISO(),
        note: document.getElementById("fc-note").value.trim(),
      };
      if (existingContribution?.createdAt != null) {
        payload.createdAt = existingContribution.createdAt;
      }
      onSave(payload);
      close();
    });
  }

  /* ------------------------------------------------------------------------
     5B. EDIT SETTLEMENT MODAL
     ------------------------------------------------------------------------ */
  function openEditSettlementModal(group, settlement, onSave) {
    if (!settlement) return;
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m]));
    let fromId = settlement.from || group.members[0]?.id || "";
    let toId = settlement.to || group.members.find((m) => m.id !== fromId)?.id || "";
    const initAmount = Math.round(Number(settlement.amount) || 0);
    const initMethod = settlement.method || "VietQR";
    const initDate = settlement.date || U.todayISO();
    const initNote = settlement.note || "";

    function renderTransferPreview() {
      const f = memberMap[fromId];
      const t = memberMap[toId];
      if (!f || !t) return "";
      return `
        <div class="row" style="justify-content:center;gap:14px;padding:10px;background:var(--bg-surface-muted);border-radius:var(--radius-md);">
          <div class="row" style="gap:8px;">
            ${U.renderAvatarHTML(f, { sizeClass: "avatar-sm", extraStyle: "border:none;" })}
            <strong class="fs-sm">${U.escapeHTML(f.name)}</strong>
          </div>
          <span class="fw-800 text-muted">→</span>
          <div class="row" style="gap:8px;">
            ${U.renderAvatarHTML(t, { sizeClass: "avatar-sm", extraStyle: "border:none;" })}
            <strong class="fs-sm">${U.escapeHTML(t.name)}</strong>
          </div>
        </div>
      `;
    }

    const html = `
      <div class="modal-head">
        <h2>✏️ Sửa thanh toán</h2>
        <button type="button" class="btn-icon" data-modal-close aria-label="Đóng">✕</button>
      </div>
      <div class="modal-body">
        <div id="es-transfer-preview">${renderTransferPreview()}</div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Người chuyển</label>
            <select class="select" id="es-from">
              ${group.members.map((m) => `<option value="${m.id}" ${m.id === fromId ? "selected" : ""}>${U.escapeHTML(m.name)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Người nhận</label>
            <select class="select" id="es-to">
              ${group.members.map((m) => `<option value="${m.id}" ${m.id === toId ? "selected" : ""}>${U.escapeHTML(m.name)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Số tiền (VND)</label>
            <input class="input input-lg-money" id="es-amount" inputmode="text" placeholder="VD: 200k, 1.5tr..." value="${initAmount}" />
          </div>
          <div class="form-group">
            <label class="form-label">Phương thức</label>
            <select class="select" id="es-method" style="height:52px;">
              <option value="VietQR" ${initMethod === "VietQR" ? "selected" : ""}>VietQR / Chuyển khoản</option>
              <option value="Tiền mặt" ${initMethod === "Tiền mặt" ? "selected" : ""}>Tiền mặt</option>
              <option value="MoMo / ZaloPay" ${initMethod === "MoMo / ZaloPay" ? "selected" : ""}>MoMo / ZaloPay</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Ngày thanh toán</label>
          <input class="input" id="es-date" type="date" value="${initDate}" />
        </div>
        <div class="form-group">
          <label class="form-label">Ghi chú (tuỳ chọn)</label>
          <input class="input" id="es-note" placeholder="VD: Đã chuyển khoản xong" value="${U.escapeHTML(initNote)}" />
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-secondary" data-modal-close>Hủy</button>
        <button type="button" class="btn btn-primary" id="save-es-btn">Lưu thay đổi</button>
      </div>
    `;
    mount(html, { size: "sm" });

    const refreshPreview = () => {
      const box = document.getElementById("es-transfer-preview");
      if (box) box.innerHTML = renderTransferPreview();
    };
    document.getElementById("es-from").addEventListener("change", (e) => {
      fromId = e.target.value;
      refreshPreview();
    });
    document.getElementById("es-to").addEventListener("change", (e) => {
      toId = e.target.value;
      refreshPreview();
    });
    document.getElementById("save-es-btn").addEventListener("click", () => {
      const from = document.getElementById("es-from").value;
      const to = document.getElementById("es-to").value;
      if (!from || !to || from === to) {
        window.BillApp.toast("Người chuyển và người nhận không được trùng nhau.");
        return;
      }
      const amount = U.parseAmount(document.getElementById("es-amount").value);
      if (amount <= 0) {
        window.BillApp.toast("Số tiền phải lớn hơn 0.");
        return;
      }
      onSave({
        id: settlement.id,
        from,
        to,
        amount,
        method: document.getElementById("es-method").value,
        date: document.getElementById("es-date").value || U.todayISO(),
        note: document.getElementById("es-note").value.trim(),
        createdAt: settlement.createdAt,
      });
      close();
    });
  }

  /* ------------------------------------------------------------------------
     6. SHARE / ZALO REPORT / EXPORT MODAL
     ------------------------------------------------------------------------ */
  function openShareModal(group, summary, initialSimplified = true) {
    let useSimplified = initialSimplified;
    const renderTxt = () => U.generateZaloSummary(group, summary, useSimplified);
    const html = `
      <div class="modal-head">
        <h2>📤 Báo cáo & Chia sẻ nhóm</h2>
        <button type="button" class="btn-icon" data-modal-close>✕</button>
      </div>
      <div class="modal-body">
        <div class="row-between">
          <span class="fw-700 fs-sm">Tin nhắn tổng kết gửi Zalo / Messenger</span>
          <div class="segmented">
            <button type="button" data-mode="s" class="${useSimplified ? "active" : ""}">Tối ưu</button>
            <button type="button" data-mode="d" class="${!useSimplified ? "active" : ""}">Trực tiếp</button>
          </div>
        </div>
        <textarea class="textarea" id="zalo-summary-text" style="min-height:240px;font-family:var(--font-mono);font-size:0.8rem;line-height:1.55;">${U.escapeHTML(renderTxt())}</textarea>
        <div class="row-wrap">
          <button type="button" class="btn btn-primary flex-1" id="copy-zalo-btn">📋 Copy gửi Zalo</button>
          <button type="button" class="btn btn-secondary" id="export-csv-btn">📊 Xuất Excel (.xlsx)</button>
          <button type="button" class="btn btn-secondary" id="print-pdf-btn">📄 Xem trước & Xuất PDF</button>
        </div>
        <div class="divider"></div>
        <div class="form-group">
          <label class="form-label">Link chia sẻ dữ liệu nhóm (không cần máy chủ)</label>
          <div class="row" style="gap:8px;">
            <input class="input fs-xs" id="share-link-input" readonly value="Bấm Tạo link để mã hóa dữ liệu nhóm vào URL..." />
            <button type="button" class="btn btn-sm btn-soft" id="gen-link-btn">🔗 Tạo & Copy</button>
          </div>
          <span class="form-hint">Lưu ý: Link chứa dữ liệu hóa đơn (không bao gồm ảnh bill) để bạn bè mở trực tiếp xem và lưu về máy.</span>
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-secondary" data-modal-close>Đóng</button>
      </div>
    `;
    const root = mount(html);
    root.querySelectorAll("[data-mode]").forEach((btn) => {
      btn.onclick = () => {
        useSimplified = btn.dataset.mode === "s";
        root.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("active", b === btn));
        document.getElementById("zalo-summary-text").value = renderTxt();
      };
    });
    document.getElementById("copy-zalo-btn").onclick = async () => {
      const ok = await U.copyText(document.getElementById("zalo-summary-text").value);
      window.BillApp.toast(ok ? "Đã copy tin nhắn! Dán ngay vào Zalo nhóm nhé." : "Không thể copy.");
    };
    document.getElementById("export-csv-btn").onclick = async (e) => {
      const btn = e.currentTarget;
      const prev = btn.textContent;
      if (window.BillExcel && window.BillExcel.exportGroupXLSX) {
        btn.disabled = true;
        btn.textContent = "⏳ Đang tạo file Excel...";
        try {
          const res = await window.BillExcel.exportGroupXLSX(group, summary, { simplified: useSimplified });
          window.BillApp.toast(`Đã xuất file ${res.filename} (${res.sheets} sheet chuyên nghiệp) ✓`);
        } catch (err) {
          console.warn("XLSX export fallback to CSV:", err);
          U.exportGroupCSV(group, summary);
          window.BillApp.toast("Chưa tải được bộ tạo .xlsx (có thể offline) — đã xuất bản CSV thay thế.");
        } finally {
          btn.disabled = false;
          btn.textContent = prev;
        }
      } else {
        U.exportGroupCSV(group, summary);
        window.BillApp.toast("Đã tải file CSV (mở được bằng Excel tiếng Việt).");
      }
    };
    document.getElementById("print-pdf-btn").onclick = () => {
      close();
      if (window.BillReport && window.BillReport.openPreviewModal) {
        window.BillReport.openPreviewModal(group, summary, { simplified: useSimplified });
      } else {
        setTimeout(() => window.print(), 120);
      }
    };
    document.getElementById("gen-link-btn").onclick = async () => {
      const btn = document.getElementById("gen-link-btn");
      const inp = document.getElementById("share-link-input");
      if (window.BillCloud && window.BillCloud.isConfigured()) {
        const prevTxt = btn.textContent;
        btn.disabled = true;
        btn.textContent = "⏳ Đang đồng bộ...";
        try {
          const roomCode = window.BillCloud.getRoomCode(group.id) || window.BillCloud.generateRoomCode(group.name);
          const myName = window.BillApp?.getState?.()?.currentUserName || "";
          await window.BillCloud.pushGroup(group, { roomCode, summary: "Tạo link đồng bộ nhóm", updatedBy: myName });
          window.BillCloud.linkGroupRoom(group.id, roomCode);
          const url = window.BillCloud.buildRoomShareUrl(roomCode);
          inp.value = url;
          const ok = await U.copyText(url);
          window.BillApp.toast(ok ? `Đã tạo & copy link đồng bộ trực tiếp (${roomCode})! Ai mở link đều tự cập nhật ✓` : `Đã tạo link đồng bộ (${roomCode})!`);
          if (window.BillApp?.startLiveSync) window.BillApp.startLiveSync(roomCode);
          btn.disabled = false;
          btn.textContent = prevTxt;
          return;
        } catch (err) {
          console.warn("Live sync share fallback to hash:", err);
          btn.disabled = false;
          btn.textContent = prevTxt;
        }
      }
      const hash = U.encodeShareHash(group);
      const url = `${location.href.split("#")[0]}${hash}`;
      inp.value = url;
      const ok = await U.copyText(url);
      window.BillApp.toast(ok ? "Đã tạo & sao chép link chia sẻ!" : "Đã tạo link chia sẻ.");
    };
  }

  /* ------------------------------------------------------------------------
     7. RECEIPT VIEWER MODAL
     ------------------------------------------------------------------------ */
  function openReceiptModal(expense) {
    const safeSrc = typeof expense.receiptImage === "string" && expense.receiptImage.startsWith("data:image/") ? expense.receiptImage : "";
    mount(`
      <div class="modal-head">
        <h2>📷 Ảnh hóa đơn: ${U.escapeHTML(expense.title)}</h2>
        <button type="button" class="btn-icon" data-modal-close>✕</button>
      </div>
      <div class="modal-body" style="align-items:center;">
        ${safeSrc ? `<img src="${safeSrc}" alt="Ảnh hóa đơn" style="max-width:100%;max-height:70vh;border-radius:12px;" />` : `<p class="text-muted">Ảnh hóa đơn không hợp lệ.</p>`}
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-secondary" data-modal-close>Đóng</button>
      </div>
    `);
  }

  /* ------------------------------------------------------------------------
     8. TACTFUL 1-ON-1 DEBT REMINDER MODAL
     ------------------------------------------------------------------------ */
  function openDebtReminderModal(group, debt, amount, initialTone = "friendly") {
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m]));
    const fromM = memberMap[debt.from];
    const toM = memberMap[debt.to];
    if (!fromM || !toM) return;

    let tone = initialTone || "friendly";
    const amt = Math.round(Number(amount) || 0);
    const origAmt = debt.originalAmount != null ? Math.round(Number(debt.originalAmount) || 0) : amt;
    const bank = toM.bankCode ? U.getBank(toM.bankCode) : null;
    const hasBank = Boolean(toM.bankCode && toM.accountNo);
    const memo = `${U.removeDiacritics(fromM.name)} tra ${U.removeDiacritics(toM.name)} ${U.removeDiacritics(group.name)}`.replace(/[^a-zA-Z0-9 ]/g, "").slice(0, 48).trim();
    const qrUrl = hasBank ? U.buildVietQRUrl({
      bankCode: toM.bankCode,
      accountNo: toM.accountNo,
      accountName: toM.accountName || toM.name,
      amount: amt,
      info: memo,
    }) : "";
    let includeQRLink = hasBank;

    const buildMsg = () => U.generateDebtReminder({
      fromName: fromM.name,
      toMember: toM,
      groupName: group.name,
      amount: amt,
      tone,
      includeQRLink,
    });

    const html = `
      <div class="modal-head">
        <h2>💬 Nhắc thanh toán 1-1</h2>
        <button type="button" class="btn-icon" data-modal-close aria-label="Đóng">✕</button>
      </div>
      <div class="modal-body">
        <div class="row-between" style="padding:10px 14px;background:var(--bg-surface-muted);border-radius:var(--radius-md);flex-wrap:wrap;gap:8px;">
          <div class="row" style="gap:8px;">
            ${U.renderAvatarHTML(fromM, { sizeClass: "avatar-sm", extraStyle: "border:none;" })}
            <strong class="fs-sm">${U.escapeHTML(fromM.name)}</strong>
            <span class="text-muted fw-700">→</span>
            ${U.renderAvatarHTML(toM, { sizeClass: "avatar-sm", extraStyle: "border:none;" })}
            <strong class="fs-sm">${U.escapeHTML(toM.name)}</strong>
          </div>
          <div style="text-align:right;">
            <strong class="money text-neg">${U.formatVND(amt)}</strong>
            ${origAmt !== amt ? `<div class="fs-xs text-muted money">(Làm tròn từ ${U.formatVND(origAmt)})</div>` : ""}
          </div>
        </div>

        ${hasBank && qrUrl ? `
          <div class="qr-card" style="padding:12px;margin:0;text-align:center;">
            <div class="fw-800 fs-sm" style="color:#0f766e;">📲 Mã VietQR gửi Zalo · ${U.escapeHTML(bank?.name || toM.bankCode)}</div>
            <div class="fs-xs text-muted mt-1">Chuyển đúng <strong>${U.formatVND(amt)}</strong> · ND: ${U.escapeHTML(memo)}</div>
            <img id="remind-qr-img" src="${qrUrl}" alt="Mã VietQR ${U.escapeHTML(toM.name)}" style="max-width:210px;width:100%;height:auto;border-radius:12px;margin:10px auto 8px;display:block;" onerror="this.style.display='none';document.getElementById('remind-qr-offline').style.display='block';" />
            <div id="remind-qr-offline" style="display:none;padding:10px;background:#fef3c7;border-radius:10px;font-size:0.8rem;margin:8px 0;">
              Chưa tải được ảnh QR (cần mạng). Bạn vẫn có thể copy tin nhắn STK bên dưới.
            </div>
            <div class="row-wrap" style="justify-content:center;gap:6px;margin-top:6px;">
              <button type="button" class="btn btn-xs btn-primary" id="remind-share-qr-btn">📤 Chia sẻ ảnh QR</button>
              <button type="button" class="btn btn-xs btn-secondary" id="remind-dl-qr-btn">⬇️ Tải ảnh QR</button>
              <button type="button" class="btn btn-xs btn-soft" id="remind-copy-qr-btn">🔗 Copy link QR</button>
            </div>
            <div class="fs-xs text-muted mt-1">Mẹo trên điện thoại: nhấn giữ trực tiếp ảnh QR để Lưu/Gửi sang Zalo.</div>
          </div>
        ` : `
          <div class="card" style="padding:10px 12px;background:var(--color-warning-50, #fffbeb);border:1px solid var(--color-warning-200, #fde68a);">
            <div class="fs-xs" style="color:var(--color-warning-700, #92400e);">
              ⚠️ <strong>${U.escapeHTML(toM.name)}</strong> chưa đủ Ngân hàng + STK nên chưa tạo được mã VietQR kèm theo. Hãy vào mục <strong>Thành viên</strong> bổ sung ngân hàng để tạo QR tự động.
            </div>
          </div>
        `}

        <div class="form-group">
          <label class="form-label">Chọn giọng điệu nhắc khéo</label>
          <div class="segmented w-full" id="remind-tone-seg">
            <button type="button" data-tone="friendly" class="${tone === "friendly" ? "active" : ""}" style="flex:1;">😊 Vui vẻ</button>
            <button type="button" data-tone="polite" class="${tone === "polite" ? "active" : ""}" style="flex:1;">🙏 Lịch sự</button>
            <button type="button" data-tone="short" class="${tone === "short" ? "active" : ""}" style="flex:1;">⚡ Ngắn gọn</button>
          </div>
        </div>

        <div class="form-group">
          <div class="row-between" style="flex-wrap:wrap;gap:6px;margin-bottom:4px;">
            <label class="form-label" style="margin:0;">Nội dung tin nhắn (có thể sửa trước khi gửi)</label>
            ${hasBank && qrUrl ? `
              <label class="row fs-xs text-muted" style="gap:5px;cursor:pointer;">
                <input type="checkbox" id="remind-include-qr" ${includeQRLink ? "checked" : ""} />
                Kèm link QR
              </label>
            ` : ""}
          </div>
          <textarea class="textarea" id="remind-msg-text" style="min-height:165px;line-height:1.55;">${U.escapeHTML(buildMsg())}</textarea>
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-secondary" data-modal-close>Đóng</button>
        <button type="button" class="btn btn-primary" id="copy-remind-btn">📋 Copy gửi Zalo</button>
      </div>
    `;

    const root = mount(html, { size: "sm" });
    root.querySelectorAll("[data-tone]").forEach((btn) => {
      btn.onclick = () => {
        tone = btn.dataset.tone;
        root.querySelectorAll("[data-tone]").forEach((b) => b.classList.toggle("active", b === btn));
        const ta = document.getElementById("remind-msg-text");
        if (ta) ta.value = buildMsg();
      };
    });
    document.getElementById("remind-include-qr")?.addEventListener("change", (e) => {
      includeQRLink = Boolean(e.target.checked);
      const ta = document.getElementById("remind-msg-text");
      if (ta) ta.value = buildMsg();
    });

    const safeFileName = `vietqr-${U.removeDiacritics(toM.name).toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${amt}.png`;
    async function loadQRBlob() {
      const res = await fetch(qrUrl, { mode: "cors" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.blob();
    }

    document.getElementById("remind-share-qr-btn")?.addEventListener("click", async () => {
      const txt = document.getElementById("remind-msg-text")?.value || buildMsg();
      try {
        const blob = await loadQRBlob();
        const file = new File([blob], safeFileName, { type: blob.type || "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: `VietQR thanh toán ${group.name}`,
            text: txt,
          });
          return;
        }
        // Fallback: copy message + download image
        await U.copyText(txt);
        const dlUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = dlUrl;
        a.download = safeFileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
        window.BillApp.toast("Đã tải ảnh QR & copy tin nhắn — dán vào Zalo kèm ảnh nhé! ✓");
      } catch (err) {
        if (err && err.name === "AbortError") return;
        await U.copyText(txt);
        window.open(qrUrl, "_blank", "noopener");
        window.BillApp.toast("Đã copy tin nhắn & mở ảnh QR — nhấn giữ/lưu ảnh gửi Zalo nhé!");
      }
    });

    document.getElementById("remind-dl-qr-btn")?.addEventListener("click", async () => {
      try {
        const blob = await loadQRBlob();
        const dlUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = dlUrl;
        a.download = safeFileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
        window.BillApp.toast("Đã tải ảnh mã VietQR ✓");
      } catch {
        window.open(qrUrl, "_blank", "noopener");
        window.BillApp.toast("Đã mở ảnh QR ở tab mới — nhấn giữ để lưu ảnh nhé.");
      }
    });

    document.getElementById("remind-copy-qr-btn")?.addEventListener("click", async () => {
      const ok = await U.copyText(qrUrl);
      window.BillApp.toast(ok ? "Đã copy link mã VietQR ✓" : "Không thể sao chép link QR.");
    });

    document.getElementById("copy-remind-btn").onclick = async () => {
      const txt = document.getElementById("remind-msg-text")?.value || buildMsg();
      const ok = await U.copyText(txt);
      window.BillApp.toast(ok ? "Đã copy tin nhắn nhắc 1-1! Dán vào Zalo nhé." : "Không thể sao chép.");
    };
  }

  /* ------------------------------------------------------------------------
     8b. GROUP-WIDE DEBT REMINDER MODAL (Remind ALL + Per-Debt VietQR Cards)
     ------------------------------------------------------------------------ */
  function openGroupReminderModal(group, debts, opts = {}) {
    const memberMap = Object.fromEntries((group?.members || []).map((m) => [m.id, m]));
    const list = Array.isArray(debts) ? debts : [];
    if (!list.length) {
      window.BillApp.toast("Nhóm đã chốt sổ sạch sẽ, không có khoản nợ nào để nhắc!");
      return;
    }

    let tone = opts.initialTone || "friendly";
    const round1k = Boolean(opts.round1k);
    const roundFn = round1k && window.BillCalc?.roundNearest ? (n) => window.BillCalc.roundNearest(n, 1000) : null;
    const getAmt = (raw) => {
      const n = Math.max(0, Math.round(Number(raw) || 0));
      return roundFn ? Math.max(0, Math.round(roundFn(n))) : n;
    };
    const anyBank = list.some((d) => {
      const tm = memberMap[d.to];
      return Boolean(tm?.bankCode && tm?.accountNo);
    });
    let includeQRLink = anyBank;
    const totalAmt = list.reduce((s, d) => s + getAmt(d.amount), 0);

    const buildMsg = () => U.generateGroupDebtReminder({
      group,
      debts: list,
      tone,
      includeQRLink,
      roundFn,
    });

    const cardsData = list.map((d, idx) => {
      const fromM = memberMap[d.from] || { name: "?" };
      const toM = memberMap[d.to] || { name: "?" };
      const amt = getAmt(d.amount);
      const bank = toM.bankCode ? U.getBank(toM.bankCode) : null;
      const hasBank = Boolean(toM.bankCode && toM.accountNo);
      const memo = `${U.removeDiacritics(fromM.name)} tra ${U.removeDiacritics(toM.name)} ${U.removeDiacritics(group.name)}`.replace(/[^a-zA-Z0-9 ]/g, "").slice(0, 48).trim();
      const qrUrl = hasBank ? U.buildVietQRUrl({
        bankCode: toM.bankCode,
        accountNo: toM.accountNo,
        accountName: toM.accountName || toM.name,
        amount: amt,
        info: memo,
      }) : "";
      const fileName = `vietqr-${U.removeDiacritics(fromM.name).toLowerCase().replace(/[^a-z0-9]+/g, "-")}-tra-${U.removeDiacritics(toM.name).toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${amt}.png`;
      return { idx, d, fromM, toM, amt, bank, hasBank, memo, qrUrl, fileName };
    });

    const html = `
      <div class="modal-head">
        <h2>📢 Nhắc nợ cả nhóm (${list.length})</h2>
        <button type="button" class="btn-icon" data-modal-close aria-label="Đóng">✕</button>
      </div>
      <div class="modal-body">
        <div class="row-between" style="padding:10px 14px;background:var(--bg-surface-muted);border-radius:var(--radius-md);flex-wrap:wrap;gap:8px;">
          <div>
            <div class="fw-800 fs-sm">${U.escapeHTML(group.emoji || "")} ${U.escapeHTML(group.name)}</div>
            <div class="fs-xs text-muted">${list.length} khoản cần chuyển${opts.useSimplified === false ? " (trực tiếp)" : " (đã tối ưu gộp nợ)"}${round1k ? " · làm tròn 1.000đ" : ""}</div>
          </div>
          <strong class="money text-neg">${U.formatVND(totalAmt)}</strong>
        </div>

        <div class="form-group">
          <label class="form-label">Chọn giọng điệu nhắc cả nhóm</label>
          <div class="segmented w-full">
            <button type="button" data-gtone="friendly" class="${tone === "friendly" ? "active" : ""}" style="flex:1;">😊 Vui vẻ</button>
            <button type="button" data-gtone="polite" class="${tone === "polite" ? "active" : ""}" style="flex:1;">🙏 Lịch sự</button>
            <button type="button" data-gtone="short" class="${tone === "short" ? "active" : ""}" style="flex:1;">⚡ Ngắn gọn</button>
          </div>
        </div>

        <div class="form-group">
          <div class="row-between" style="flex-wrap:wrap;gap:6px;margin-bottom:4px;">
            <label class="form-label" style="margin:0;">Tin nhắn gửi Zalo nhóm (có thể sửa)</label>
            ${anyBank ? `
              <label class="row fs-xs text-muted" style="gap:5px;cursor:pointer;">
                <input type="checkbox" id="grp-remind-include-qr" ${includeQRLink ? "checked" : ""} />
                Kèm link QR
              </label>
            ` : ""}
          </div>
          <textarea class="textarea" id="grp-remind-text" style="min-height:190px;line-height:1.5;font-size:0.84rem;">${U.escapeHTML(buildMsg())}</textarea>
        </div>

        <div class="form-group">
          <label class="form-label">Mã VietQR từng khoản (gửi nhanh vào nhóm Zalo)</label>
          <div class="stack-sm">
            ${cardsData.map((c) => `
              <div class="card" style="padding:10px 12px;background:var(--bg-surface-muted);margin:0;">
                <div class="row-between" style="gap:10px;align-items:center;flex-wrap:wrap;">
                  <div class="row" style="gap:10px;min-width:0;flex:1;">
                    ${c.hasBank && c.qrUrl ? `<img src="${c.qrUrl}" alt="QR ${U.escapeHTML(c.toM.name)}" style="width:54px;height:54px;border-radius:8px;background:#fff;border:1px solid var(--border-subtle);flex-shrink:0;" onerror="this.style.display='none';" />` : `<div style="width:44px;height:44px;border-radius:10px;background:var(--color-warning-50,#fffbeb);display:flex;align-items:center;justify-content:center;font-size:1.1rem;flex-shrink:0;">⚠️</div>`}
                    <div style="min-width:0;">
                      <div class="fw-700 fs-sm truncate">${U.escapeHTML(c.fromM.name)} <span class="fs-xs text-muted fw-600">(người nợ) phải trả</span> ${U.escapeHTML(c.toM.name)}</div>
                      <div class="money fw-800 text-neg fs-sm">${U.formatVND(c.amt)}</div>
                      <div class="fs-xs text-muted truncate">${c.hasBank ? `${U.escapeHTML(c.bank?.name || c.toM.bankCode)} · ${U.escapeHTML(c.toM.accountNo)}` : "Chưa lưu STK VietQR"}</div>
                    </div>
                  </div>
                  <div class="row-wrap" style="gap:5px;">
                    ${c.hasBank && c.qrUrl ? `
                      <button type="button" class="btn btn-xs btn-primary" data-gr-share="${c.idx}">📤 Gửi QR</button>
                      <button type="button" class="btn btn-xs btn-secondary" data-gr-dl="${c.idx}">⬇️</button>
                    ` : ""}
                    <button type="button" class="btn btn-xs btn-soft" data-gr-single="${c.idx}">💬 1-1</button>
                  </div>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-secondary" data-modal-close>Đóng</button>
        <button type="button" class="btn btn-primary" id="copy-grp-remind-btn">📋 Copy nhắc cả nhóm</button>
      </div>
    `;

    const root = mount(html, { size: "md" });
    root.querySelectorAll("[data-gtone]").forEach((btn) => {
      btn.onclick = () => {
        tone = btn.dataset.gtone;
        root.querySelectorAll("[data-gtone]").forEach((b) => b.classList.toggle("active", b === btn));
        const ta = document.getElementById("grp-remind-text");
        if (ta) ta.value = buildMsg();
      };
    });
    document.getElementById("grp-remind-include-qr")?.addEventListener("change", (e) => {
      includeQRLink = Boolean(e.target.checked);
      const ta = document.getElementById("grp-remind-text");
      if (ta) ta.value = buildMsg();
    });

    async function fetchBlob(url) {
      const res = await fetch(url, { mode: "cors" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.blob();
    }

    root.querySelectorAll("[data-gr-share]").forEach((btn) => {
      btn.onclick = async () => {
        const c = cardsData[Number(btn.dataset.grShare)];
        if (!c || !c.qrUrl) return;
        const caption = `${c.fromM.name} → ${c.toM.name}: ${U.formatVND(c.amt)} (${c.bank?.name || c.toM.bankCode} ${c.toM.accountNo}) · ND: ${c.memo}`;
        try {
          const blob = await fetchBlob(c.qrUrl);
          const file = new File([blob], c.fileName, { type: blob.type || "image/png" });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: `VietQR ${c.toM.name}`, text: caption });
            return;
          }
          await U.copyText(caption);
          const dlUrl = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = dlUrl;
          a.download = c.fileName;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
          window.BillApp.toast(`Đã tải QR ${c.toM.name} & copy nội dung ✓`);
        } catch (err) {
          if (err && err.name === "AbortError") return;
          await U.copyText(caption);
          window.open(c.qrUrl, "_blank", "noopener");
          window.BillApp.toast("Đã mở ảnh QR ở tab mới — nhấn giữ để lưu gửi Zalo!");
        }
      };
    });

    root.querySelectorAll("[data-gr-dl]").forEach((btn) => {
      btn.onclick = async () => {
        const c = cardsData[Number(btn.dataset.grDl)];
        if (!c || !c.qrUrl) return;
        try {
          const blob = await fetchBlob(c.qrUrl);
          const dlUrl = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = dlUrl;
          a.download = c.fileName;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
          window.BillApp.toast(`Đã tải QR ${c.fromM.name} → ${c.toM.name} ✓`);
        } catch {
          window.open(c.qrUrl, "_blank", "noopener");
          window.BillApp.toast("Đã mở ảnh QR ở tab mới — nhấn giữ để lưu ảnh nhé.");
        }
      };
    });

    root.querySelectorAll("[data-gr-single]").forEach((btn) => {
      btn.onclick = () => {
        const c = cardsData[Number(btn.dataset.grSingle)];
        if (!c) return;
        close();
        openDebtReminderModal(group, { ...c.d, originalAmount: Math.round(Number(c.d.amount) || 0) }, c.amt, tone);
      };
    });

    document.getElementById("copy-grp-remind-btn").onclick = async () => {
      const txt = document.getElementById("grp-remind-text")?.value || buildMsg();
      const ok = await U.copyText(txt);
      window.BillApp.toast(ok ? "Đã copy tin nhắn nhắc cả nhóm! Dán vào Zalo nhóm nhé." : "Không thể sao chép.");
    };
  }

  /* ------------------------------------------------------------------------
     9. MEMBER STATIC VIETQR MODAL (Quick Bank Info & Transfer QR)
     ------------------------------------------------------------------------ */
  function openMemberQRModal(member, groupName, onEditMember) {
    if (!member) return;
    const bank = U.getBank(member.bankCode);
    const hasBank = Boolean(member.bankCode && member.accountNo);
    const memo = `Chuyen khoan ${U.removeDiacritics(member.name)} ${U.removeDiacritics(groupName || "")}`.trim().slice(0, 48);
    let customAmount = 0;

    function qrBlock() {
      if (!hasBank) {
        return `
          <div class="card" style="text-align:center;background:var(--bg-surface-muted);">
            <div style="font-size:2rem;">🏦</div>
            <p class="fs-sm mt-2 mb-3"><strong>${U.escapeHTML(member.name)}</strong> chưa có số tài khoản / ngân hàng để tạo mã VietQR.</p>
            <button type="button" class="btn btn-primary btn-sm" id="mqr-edit-btn">＋ Thêm ngân hàng &amp; STK ngay</button>
          </div>
        `;
      }
      const url = U.buildVietQRUrl({
        bankCode: member.bankCode,
        accountNo: member.accountNo,
        accountName: member.accountName || member.name,
        amount: customAmount,
        info: memo,
      });
      return `
        <div class="qr-card">
          <div class="fw-800" style="color:#0f766e;">Mã VietQR · ${U.escapeHTML(bank?.name || member.bankCode)}</div>
          <img src="${url}" alt="VietQR ${U.escapeHTML(member.name)}" onerror="this.style.display='none';document.getElementById('mqr-offline-msg').style.display='block';" />
          <div id="mqr-offline-msg" style="display:none;padding:12px;background:#fef3c7;border-radius:10px;font-size:0.82rem;margin:10px 0;">
            Chưa tải được ảnh QR (có thể đang ngoại tuyến). Bạn vẫn có thể sao chép STK bên dưới.
          </div>
          <div class="stack-sm" style="text-align:left;margin-top:10px;">
            <div class="copy-field">
              <span>Ngân hàng: <strong>${U.escapeHTML(bank ? `${bank.code} — ${bank.name}` : member.bankCode)}</strong></span>
            </div>
            <div class="copy-field">
              <span>Số TK: <strong>${U.escapeHTML(member.accountNo)}</strong></span>
              <button type="button" class="btn btn-xs btn-secondary" data-copy="${U.escapeHTML(member.accountNo)}">Copy</button>
            </div>
            ${member.accountName ? `
              <div class="copy-field">
                <span>Chủ TK: <strong>${U.escapeHTML(member.accountName)}</strong></span>
                <button type="button" class="btn btn-xs btn-secondary" data-copy="${U.escapeHTML(member.accountName)}">Copy</button>
              </div>
            ` : ""}
            <div class="copy-field">
              <span>Nội dung: <strong>${U.escapeHTML(memo)}</strong></span>
              <button type="button" class="btn btn-xs btn-secondary" data-copy="${U.escapeHTML(memo)}">Copy</button>
            </div>
          </div>
        </div>
      `;
    }

    const html = `
      <div class="modal-head">
        <h2>📱 Mã chuyển khoản VietQR</h2>
        <button type="button" class="btn-icon" data-modal-close aria-label="Đóng">✕</button>
      </div>
      <div class="modal-body">
        <div class="row" style="gap:12px;padding:10px 12px;border-radius:var(--radius-md);background:var(--bg-surface-muted);">
          ${U.renderAvatarHTML(member, { sizeClass: "avatar-lg", extraStyle: "border:none;" })}
          <div class="flex-1">
            <strong style="font-size:1rem;">${U.escapeHTML(member.name)}</strong>
            <div class="fs-xs text-muted">${hasBank ? `${U.escapeHTML(bank?.name || member.bankCode)} · ${U.escapeHTML(member.accountNo)}` : "Chưa cập nhật thông tin ngân hàng"}</div>
          </div>
        </div>
        ${hasBank ? `
          <div class="form-group">
            <label class="form-label fs-xs">Số tiền tuỳ chọn (để trống = người chuyển tự nhập)</label>
            <input class="input money" id="mqr-amount" type="text" inputmode="text" placeholder="VD: 150k, 500000..." />
          </div>
        ` : ""}
        <div id="mqr-container">${qrBlock()}</div>
      </div>
      <div class="modal-foot">
        ${onEditMember ? `<button type="button" class="btn btn-soft" id="mqr-edit-foot-btn">✏️ Sửa STK / Avatar</button>` : ""}
        <button type="button" class="btn btn-secondary" data-modal-close>Đóng</button>
      </div>
    `;

    const root = mount(html, { size: "sm" });
    function bindCopyAndEdit() {
      root.querySelectorAll("[data-copy]").forEach((btn) => {
        btn.onclick = async () => {
          const ok = await U.copyText(btn.dataset.copy);
          window.BillApp.toast(ok ? "Đã sao chép!" : "Không thể sao chép.");
        };
      });
      const eb = document.getElementById("mqr-edit-btn");
      if (eb && onEditMember) eb.onclick = () => { close(); onEditMember(member); };
    }
    bindCopyAndEdit();

    const ef = document.getElementById("mqr-edit-foot-btn");
    if (ef && onEditMember) ef.onclick = () => { close(); onEditMember(member); };

    const amtInput = document.getElementById("mqr-amount");
    if (amtInput) {
      let timer = null;
      amtInput.addEventListener("input", (e) => {
        customAmount = U.parseAmount(e.target.value);
        clearTimeout(timer);
        timer = setTimeout(() => {
          const box = document.getElementById("mqr-container");
          if (box) { box.innerHTML = qrBlock(); bindCopyAndEdit(); }
        }, 300);
      });
    }
  }

  /* ------------------------------------------------------------------------
     10. FREQUENT CONTACTS & SAVED BANK ACCOUNTS MODAL (Danh bạ quen)
     ------------------------------------------------------------------------ */
  function openContactsModal(groups) {
    const root = document.getElementById("modal-root");
    if (!root || !window.BillStore) return;

    function renderList() {
      const list = window.BillStore.loadContacts();
      root.innerHTML = `
        <div class="modal-backdrop" id="contacts-backdrop">
          <div class="modal-panel" role="dialog" aria-modal="true">
            <div class="modal-head">
              <div>
                <h2 style="margin:0;">📒 Danh bạ &amp; STK quen (${list.length})</h2>
                <div class="fs-xs text-muted">Tự động điền sẵn Ngân hàng, STK &amp; Avatar mỗi khi tạo nhóm mới trùng tên!</div>
              </div>
              <button type="button" class="btn-icon" data-ct-close aria-label="Đóng">✕</button>
            </div>
            <div class="modal-body">
              <div class="row-wrap">
                <button type="button" class="btn btn-sm btn-primary" id="ct-add-btn">＋ Thêm người quen</button>
                <button type="button" class="btn btn-sm btn-soft" id="ct-sync-btn">↻ Thu thập từ các nhóm hiện có</button>
              </div>
              ${list.length === 0 ? `
                <div class="empty-state" style="padding:24px 12px;">
                  <div class="empty-emoji">🏦</div>
                  <h3>Chưa có ai trong danh bạ</h3>
                  <p>Mỗi khi bạn thêm STK cho thành viên trong nhóm (hoặc bấm “Thêm người quen” ở trên), app sẽ tự lưu lại ở đây để lần sau khỏi nhập lại!</p>
                </div>
              ` : `
                <div class="stack-sm">
                  ${list.map((c) => {
                    const bank = U.getBank(c.bankCode);
                    const hasBank = Boolean(c.bankCode && c.accountNo);
                    return `
                      <div class="row-between" style="padding:10px 12px;border:1px solid var(--border-subtle);border-radius:var(--radius-md);background:var(--bg-surface-muted);gap:10px;">
                        <div class="row" style="gap:10px;min-width:0;flex:1;">
                          ${U.renderAvatarHTML(c, { extraStyle: "border:none;" })}
                          <div style="min-width:0;">
                            <div class="fw-700 truncate">${U.escapeHTML(c.name)}</div>
                            <div class="fs-xs text-muted truncate">${hasBank ? `${U.escapeHTML(bank?.name || c.bankCode)} · ${U.escapeHTML(c.accountNo)}` : "Chưa có STK"}</div>
                          </div>
                        </div>
                        <div class="row" style="gap:4px;flex-shrink:0;">
                          <button type="button" class="btn btn-xs btn-secondary" data-ct-edit="${c.id}">✏️ Sửa</button>
                          <button type="button" class="btn btn-xs btn-danger-soft" data-ct-del="${c.id}">Xóa</button>
                        </div>
                      </div>
                    `;
                  }).join("")}
                </div>
              `}
            </div>
            <div class="modal-foot">
              <button type="button" class="btn btn-secondary" data-ct-close>Đóng</button>
            </div>
          </div>
        </div>
      `;
      document.body.style.overflow = "hidden";
      document.getElementById("contacts-backdrop")?.addEventListener("click", (e) => {
        if (e.target.id === "contacts-backdrop") close();
      });
      root.querySelectorAll("[data-ct-close]").forEach((b) => b.onclick = close);
      document.getElementById("ct-add-btn")?.addEventListener("click", () => {
        openMemberModal(null, (saved) => {
          window.BillStore.upsertContact({ ...saved, _allowClearBank: true });
          window.BillApp.toast(`Đã lưu "${saved.name}" vào Danh bạ quen ✓`);
          openContactsModal(groups);
        }, { hideContacts: true });
      });
      document.getElementById("ct-sync-btn")?.addEventListener("click", () => {
        const count = window.BillStore.syncContactsFromGroups(groups || []);
        window.BillApp.toast(count > 0 ? `Đã đồng bộ thêm ${count} STK từ các nhóm ✓` : "Tất cả STK hiện có đã nằm trong danh bạ!");
        renderList();
      });
      root.querySelectorAll("[data-ct-edit]").forEach((btn) => {
        btn.onclick = () => {
          const ct = list.find((x) => x.id === btn.dataset.ctEdit);
          if (!ct) return;
          openMemberModal(ct, (saved) => {
            const oldKey = U.removeDiacritics(ct.name).toLowerCase().trim();
            const newKey = U.removeDiacritics(saved.name).toLowerCase().trim();
            if (oldKey !== newKey) window.BillStore.deleteContact(ct.id);
            window.BillStore.upsertContact({ ...saved, _allowClearBank: true });
            window.BillApp.toast(`Đã cập nhật "${saved.name}" ✓`);
            openContactsModal(groups);
          }, { hideContacts: true });
        };
      });
      root.querySelectorAll("[data-ct-del]").forEach((btn) => {
        btn.onclick = () => {
          window.BillStore.deleteContact(btn.dataset.ctDel);
          window.BillApp.toast("Đã xóa khỏi danh bạ.");
          renderList();
        };
      });
    }

    renderList();
  }

  function _normName(name) {
    return U.removeDiacritics(String(name || "")).toLowerCase().trim();
  }

  function getPendingNotifications(groups, currentUserName = "") {
    const out = [];
    const curKey = _normName(currentUserName);
    (groups || []).forEach((g) => {
      const mMap = {};
      (g.members || []).forEach((m) => { mMap[m.id] = m; });
      (g.settlements || []).forEach((st) => {
        if (st && st.status === "pending_confirm") {
          const toM = mMap[st.to] || null;
          // Strictly filter to notifications addressed to the currently selected "Tôi: ..."
          if (curKey && _normName(toM?.name) !== curKey) return;
          out.push({ group: g, st, fromMember: mMap[st.from] || null, toMember: toM });
        }
      });
    });
    out.sort((a, b) => (b.st.notifiedAt || b.st.createdAt || 0) - (a.st.notifiedAt || a.st.createdAt || 0));
    return out;
  }

  function countPendingNotifications(groups, currentUserName = "") {
    return getPendingNotifications(groups, currentUserName).length;
  }

  function openIdentityConfirmPopup({ title, message, confirmLabel, onConfirm, onCancel }) {
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,0.58);display:flex;align-items:center;justify-content:center;padding:16px;";
    overlay.innerHTML = `
      <div style="background:var(--bg-surface,#fff);color:var(--text-primary,#0f172a);border-radius:18px;max-width:360px;width:100%;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,0.28);text-align:center;">
        <div style="font-size:2rem;margin-bottom:6px;">🛡️</div>
        <h3 style="margin:0 0 8px;font-size:1.05rem;font-weight:800;">${U.escapeHTML(title)}</h3>
        <div class="fs-sm text-muted" style="line-height:1.5;margin-bottom:16px;">${message}</div>
        <div class="row" style="gap:8px;">
          <button type="button" class="btn btn-secondary flex-1" data-idc-cancel>Không phải</button>
          <button type="button" class="btn btn-primary flex-1" data-idc-ok>${U.escapeHTML(confirmLabel || "Đúng, xác nhận")}</button>
        </div>
      </div>
    `;
    const done = () => overlay.remove();
    overlay.querySelector("[data-idc-cancel]").onclick = () => { done(); if (onCancel) onCancel(); };
    overlay.querySelector("[data-idc-ok]").onclick = () => { done(); if (onConfirm) onConfirm(); };
    overlay.addEventListener("click", (e) => { if (e.target === overlay) { done(); if (onCancel) onCancel(); } });
    document.body.appendChild(overlay);
  }

  function openNotificationsModal(groups, callbacks = {}) {
    const { activeGroupId, currentUserName = "", onConfirm, onReject, onReportPaid, onOpenVietQR } = callbacks;
    const allGroups = Array.isArray(groups) ? groups : [];
    let selectedGroupId = activeGroupId && allGroups.some((g) => g.id === activeGroupId)
      ? activeGroupId
      : (allGroups[0]?.id || "");
    let modalTab = getPendingNotifications(allGroups, currentUserName).length > 0 ? "alerts" : "progress";

    function render() {
      const pending = getPendingNotifications(allGroups, currentUserName);
      const grp = allGroups.find((g) => g.id === selectedGroupId) || allGroups[0] || null;
      const summary = grp ? C.computeGroupSummary(grp) : null;
      const mMap = {};
      if (grp) (grp.members || []).forEach((m) => { mMap[m.id] = m; });
      const debts = grp && summary ? (summary.simplifiedDebts || []) : [];

      const roleBanner = currentUserName
        ? `<div class="fs-xs mb-2" style="padding:7px 10px;border-radius:10px;background:var(--color-primary-50,#f0fdfa);color:#0f766e;">👤 Đang xem vai trò <strong>Tôi: ${U.escapeHTML(currentUserName)}</strong> — chỉ hiện thông báo gửi tới bạn.</div>`
        : `<div class="fs-xs mb-2" style="padding:7px 10px;border-radius:10px;background:var(--color-warning-50,#fffbeb);color:#92400e;">Chọn tên của bạn ở mục <strong>Tôi là ai?</strong> để lọc đúng thông báo cá nhân.</div>`;

      const alertsHtml = roleBanner + (pending.length === 0 ? `
        <div class="card" style="text-align:center;padding:24px 16px;background:var(--bg-surface-muted);">
          <div style="font-size:2rem;margin-bottom:6px;">🎉</div>
          <div class="fw-800">Không có thông báo mới cho ${U.escapeHTML(currentUserName || "bạn")}</div>
          <div class="fs-xs text-muted mt-1">Khi có ai đó bấm <strong>Báo đã trả</strong> gửi tới <strong>${U.escapeHTML(currentUserName || "bạn")}</strong>, thông báo sẽ hiện ngay tại đây.</div>
        </div>
      ` : `
        <div class="stack-sm">
          ${pending.map(({ group, st, fromMember, toMember }) => {
            const fm = fromMember?.name || "?";
            const tm = toMember?.name || "?";
            return `
              <div class="card" data-notif-card="${st.id}" data-notif-gid="${group.id}" data-notif-fm="${U.escapeHTML(fm)}" data-notif-tm="${U.escapeHTML(tm)}" data-notif-amt="${U.escapeHTML(U.formatVND(st.amount))}" style="padding:12px 14px;border:1px solid rgba(245,158,11,0.45);background:rgba(245,158,11,0.08);cursor:pointer;">
                <div class="row-between" style="gap:8px;align-items:flex-start;margin-bottom:6px;">
                  <div style="min-width:0;flex:1;">
                    <span class="badge badge-warning" style="margin-bottom:4px;">${U.escapeHTML(group.emoji || "🧾")} ${U.escapeHTML(group.name)}</span>
                    <div class="fs-sm fw-800">${U.escapeHTML(fm)} <span class="text-muted fw-600">báo đã trả</span> ${U.escapeHTML(tm)}</div>
                    <div class="fs-xs text-muted mt-1">${U.escapeHTML(U.formatDate(st.date))} · ${U.escapeHTML(st.method || "Chuyển khoản")} · <em>Chạm để xác nhận</em></div>
                  </div>
                  <strong class="money text-warn" style="font-size:1.05rem;flex-shrink:0;">${U.formatVND(st.amount)}</strong>
                </div>
                <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px;">
                  <button type="button" class="btn btn-xs btn-primary flex-1" data-notif-confirm="${st.id}" data-notif-gid="${group.id}" data-notif-fm="${U.escapeHTML(fm)}" data-notif-tm="${U.escapeHTML(tm)}" data-notif-amt="${U.escapeHTML(U.formatVND(st.amount))}">✅ Xác nhận đã nhận</button>
                  <button type="button" class="btn btn-xs btn-danger-soft" data-notif-reject="${st.id}" data-notif-gid="${group.id}">↩ Chưa nhận</button>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      `);

      let progressHtml = "";
      if (!grp || !(grp.members || []).length) {
        progressHtml = `<div class="card fs-sm text-muted" style="text-align:center;padding:22px;">Chưa có nhóm hoặc thành viên nào để theo dõi tiến độ.</div>`;
      } else {
        progressHtml = `
          ${allGroups.length > 1 ? `
            <div class="form-group" style="margin-bottom:10px;">
              <label class="form-label fs-xs">Xem tiến độ nhóm</label>
              <select class="select" id="notif-grp-sel" style="height:36px;font-size:0.84rem;">
                ${allGroups.map((g) => `<option value="${g.id}" ${g.id === grp.id ? "selected" : ""}>${U.escapeHTML(g.emoji || "🧾")} ${U.escapeHTML(g.name)}</option>`).join("")}
              </select>
            </div>
          ` : ""}
          <div class="stack-sm">
            ${(grp.members || []).map((m) => {
              const bal = Math.round(summary.balances[m.id] || 0);
              const myOwes = debts.filter((d) => d.from === m.id);
              const myRecv = debts.filter((d) => d.to === m.id);
              const confirmedPaid = (grp.settlements || []).filter((s) => s.from === m.id && s.status !== "pending_confirm").reduce((sum, s) => sum + Math.round(Number(s.amount) || 0), 0);
              const pendingPaid = (grp.settlements || []).filter((s) => s.from === m.id && s.status === "pending_confirm").reduce((sum, s) => sum + Math.round(Number(s.amount) || 0), 0);
              const remainingOwe = myOwes.reduce((sum, d) => sum + Math.round(d.amount || 0), 0);
              const totalToSettle = confirmedPaid + remainingOwe;
              const pct = bal === 0 || (remainingOwe === 0 && bal >= 0)
                ? 100
                : (totalToSettle > 0 ? Math.min(99, Math.round((confirmedPaid / totalToSettle) * 100)) : 0);
              const pendPct = totalToSettle > 0 ? Math.min(100 - pct, Math.round((pendingPaid / totalToSettle) * 100)) : 0;

              let statusLabel = "✓ Đã hoàn tất";
              let statusCls = "text-pos";
              let barColor = "#16a34a";
              if (bal < 0) {
                statusLabel = `Còn nợ ${U.formatVND(Math.abs(bal))}`;
                statusCls = pendingPaid > 0 ? "text-warn" : "text-neg";
                barColor = pendingPaid > 0 ? "#f59e0b" : "#ef4444";
              } else if (bal > 0) {
                statusLabel = `Chờ nhận ${U.formatVND(bal)}`;
                statusCls = "text-pos";
                barColor = "#0d9488";
              }

              return `
                <div class="card" style="padding:12px 14px;">
                  <div class="row-between" style="gap:8px;margin-bottom:6px;">
                    <div class="row" style="gap:8px;min-width:0;">
                      ${U.renderAvatarHTML(m, { sizeClass: "avatar-sm", extraStyle: "border:none;" })}
                      <div style="min-width:0;">
                        <div class="fw-800 fs-sm truncate">${U.escapeHTML(m.name)}</div>
                        <div class="fs-xs text-muted">
                          ${confirmedPaid > 0 ? `Đã trả: ${U.formatVND(confirmedPaid)}` : (bal < 0 ? "Chưa trả đồng nào" : (bal > 0 ? `Đang chờ ${myRecv.length} khoản nhận` : "Cân bằng sạch sẽ"))}
                          ${pendingPaid > 0 ? ` · <span class="text-warn fw-700">Chờ duyệt: ${U.formatVND(pendingPaid)}</span>` : ""}
                        </div>
                      </div>
                    </div>
                    <strong class="money fs-xs ${statusCls}" style="flex-shrink:0;">${statusLabel}</strong>
                  </div>
                  <div style="height:8px;border-radius:99px;background:var(--bg-surface-muted);overflow:hidden;display:flex;margin-bottom:${myOwes.length ? "10px" : "0"};">
                    <div style="width:${pct}%;background:${barColor};transition:width 0.25s;"></div>
                    ${pendPct > 0 ? `<div style="width:${pendPct}%;background:#fbbf24;opacity:0.85;"></div>` : ""}
                  </div>
                  ${myOwes.length ? `
                    <div class="stack-sm" style="gap:6px;">
                      ${myOwes.map((d) => {
                        const toM = mMap[d.to];
                        const toName = toM?.name || "?";
                        const amt = Math.round(d.amount || 0);
                        const hasPend = (grp.settlements || []).some((s) => s.status === "pending_confirm" && s.from === d.from && s.to === d.to);
                        return `
                          <div class="row-between" style="padding:7px 10px;border-radius:10px;background:var(--bg-surface-muted);gap:6px;flex-wrap:wrap;">
                            <div class="fs-xs" style="min-width:0;flex:1;">
                              Phải trả <strong>${U.escapeHTML(toName)}</strong>: <strong class="money text-neg">${U.formatVND(amt)}</strong>
                            </div>
                            <div class="row" style="gap:5px;flex-shrink:0;">
                              ${hasPend
                                ? `<span class="badge badge-warning" style="font-size:0.7rem;">⏳ Chờ ${U.escapeHTML(toName)} xác nhận</span>`
                                : `<button type="button" class="btn btn-xs btn-primary" data-prog-report="${grp.id}|${d.from}|${d.to}|${amt}">📤 Báo đã trả</button>`}
                              ${onOpenVietQR ? `<button type="button" class="btn btn-xs btn-secondary" data-prog-qr="${grp.id}|${d.from}|${d.to}|${amt}">VietQR</button>` : ""}
                            </div>
                          </div>
                        `;
                      }).join("")}
                    </div>
                  ` : ""}
                </div>
              `;
            }).join("")}
          </div>
        `;
      }

      const html = `
        <div class="modal-head">
          <h2>🔔 Thông báo &amp; Tiến độ (${pending.length})</h2>
          <button type="button" class="btn-icon" data-modal-close>✕</button>
        </div>
        <div class="modal-body">
          <div class="segmented w-full mb-2">
            <button type="button" id="notif-tab-alerts" class="${modalTab === "alerts" ? "active" : ""}" style="flex:1;">🔔 Chờ xác nhận (${pending.length})</button>
            <button type="button" id="notif-tab-progress" class="${modalTab === "progress" ? "active" : ""}" style="flex:1;">📊 Tiến độ thành viên</button>
          </div>
          ${modalTab === "alerts" ? alertsHtml : progressHtml}
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-secondary" data-modal-close>Đóng</button>
        </div>
      `;

      const root = openBackdrop(html, "modal-md");
      root.querySelector("#notif-tab-alerts")?.addEventListener("click", () => { modalTab = "alerts"; render(); });
      root.querySelector("#notif-tab-progress")?.addEventListener("click", () => { modalTab = "progress"; render(); });
      root.querySelector("#notif-grp-sel")?.addEventListener("change", (e) => { selectedGroupId = e.target.value; render(); });

      const askConfirmReceipt = (gid, sid, fm, tm, amtTxt) => {
        openIdentityConfirmPopup({
          title: `Bạn có đúng là ${tm}?`,
          message: `Xác nhận bạn là <strong>${U.escapeHTML(tm)}</strong> và đã nhận đủ <strong>${U.escapeHTML(amtTxt)}</strong> từ <strong>${U.escapeHTML(fm)}</strong>? Khoản nợ này sẽ được xóa ngay.`,
          confirmLabel: `Đúng, tôi là ${tm}`,
          onConfirm: () => {
            if (onConfirm) onConfirm(gid, sid);
            render();
          },
        });
      };
      root.querySelectorAll("[data-notif-card]").forEach((card) => {
        card.onclick = (e) => {
          if (e.target.closest("button")) return;
          askConfirmReceipt(card.dataset.notifGid, card.dataset.notifCard, card.dataset.notifFm, card.dataset.notifTm, card.dataset.notifAmt);
        };
      });
      root.querySelectorAll("[data-notif-confirm]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          askConfirmReceipt(btn.dataset.notifGid, btn.dataset.notifConfirm, btn.dataset.notifFm, btn.dataset.notifTm, btn.dataset.notifAmt);
        };
      });
      root.querySelectorAll("[data-notif-reject]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const gid = btn.dataset.notifGid;
          const sid = btn.dataset.notifReject;
          if (onReject) onReject(gid, sid);
          render();
        };
      });
      root.querySelectorAll("[data-prog-report]").forEach((btn) => {
        btn.onclick = () => {
          const [gid, fromId, toId, amtStr] = btn.dataset.progReport.split("|");
          const g = allGroups.find((x) => x.id === gid);
          const fm = g?.members?.find((m) => m.id === fromId)?.name || "?";
          const tm = g?.members?.find((m) => m.id === toId)?.name || "?";
          const amt = Math.round(Number(amtStr) || 0);
          openIdentityConfirmPopup({
            title: `Bạn có phải là ${fm}?`,
            message: `Nếu đúng, thông báo đã trả <strong>${U.escapeHTML(U.formatVND(amt))}</strong> sẽ được gửi tới <strong>${U.escapeHTML(tm)}</strong> để xác nhận.`,
            confirmLabel: `Đúng, tôi là ${fm}`,
            onConfirm: () => {
              if (onReportPaid) onReportPaid(gid, fromId, toId, amt);
              render();
            },
          });
        };
      });
      root.querySelectorAll("[data-prog-qr]").forEach((btn) => {
        btn.onclick = () => {
          const [gid, fromId, toId, amtStr] = btn.dataset.progQr.split("|");
          close();
          if (onOpenVietQR) onOpenVietQR(gid, fromId, toId, Math.round(Number(amtStr) || 0));
        };
      });
    }

    render();
  }

  return {
    close,
    openExpenseModal,
    openSettleModal,
    openGroupModal,
    openMemberModal,
    openMemberQRModal,
    openContactsModal,
    openFundModal,
    openEditSettlementModal,
    openShareModal,
    openReceiptModal,
    openDebtReminderModal,
    openGroupReminderModal,
    getPendingNotifications,
    countPendingNotifications,
    openIdentityConfirmPopup,
    openNotificationsModal,
  };
})();
