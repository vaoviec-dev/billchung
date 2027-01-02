/* ==========================================================================
   Bill550 Mobile SPA Controller (js/mobile.js)
   - Syncs 100% with Desktop localStorage via BillStore ("billchung_state_v1")
   - Reuses BillModals as smooth bottom sheets (.phone-shell .modal-backdrop)
   - Thumb-zone navigation, 3-step onboarding, VietQR, Zalo reminders, Fund
   ========================================================================== */

(function () {
  const U = window.BillUtils;
  const C = window.BillCalc;
  const S = window.BillStore;
  const Ch = window.BillCharts;
  const M = window.BillModals;

  const ONBOARD_KEY = "billchung_mobile_onboarded_v1";
  const COACH_KEY = "billchung_mobile_coach_dismissed_v1";

  const SPLIT_LABELS = {
    equal: "Chia đều",
    itemized: "Theo món",
    exact: "Số tiền",
    percent: "Phần trăm %",
    shares: "Theo suất",
  };

  let state = S.load();

  // Ephemeral mobile UI state
  let ui = {
    tab: "home", // home | bills | debts | more
    subview: null, // null | fund | members | stats | quick | activity
    // Home filters
    homeSearch: "",
    homeFilter: "all", // all | open | receive | pay | archived
    // Bills filters
    search: "",
    catFilter: "all",
    billFiltersOpen: false,
    billPayer: "all", // all | C.FUND_ID | memberId
    billSplit: "all", // all | equal | itemized | exact | percent | shares
    billDate: "all", // all | today | 7d | month
    billSort: "newest", // newest | oldest | highest
    billMineOnly: false,
    billReceiptOnly: false,
    billHighOnly: false, // >= 500k
    // Debts filters
    debtFilter: "all", // all | mine | pay | receive
    debtMember: "all", // all | memberId
    settleMethod: "all", // all | VietQR | Tiền mặt | MoMo / ZaloPay
    // Fund filters
    fundProgressFilter: "all", // all | unpaid | done
    fundMemberFilter: "all", // all | memberId
    // Members filter
    memberFilter: "all", // all | receive | pay | missing_bank
    // Activity filters
    actSearch: "",
    actFilter: "all", // all | bill | settle | fund | member
    expandedExpIds: new Set(),
    round1k: false,
    onboardStep: 0,
    onboardOpen: false,
    dismissedCoach: loadDismissedCoach(),
    quick: {
      title: "Bữa ăn nhóm",
      amountRaw: "500000",
      vatPct: "",
      tipRaw: "",
      discountRaw: "",
      mode: "equal", // equal | shares
      count: 4,
      shares: [1, 1, 1, 1],
      names: ["Người 1", "Người 2", "Người 3", "Người 4"],
      round1k: true,
    },
  };

  let toastTimer = null;

  function resetGroupScopedFilters() {
    ui.billPayer = "all";
    ui.debtMember = "all";
    ui.fundMemberFilter = "all";
  }

  function resetAllBillFilters() {
    ui.search = "";
    ui.catFilter = "all";
    ui.billPayer = "all";
    ui.billSplit = "all";
    ui.billDate = "all";
    ui.billSort = "newest";
    ui.billMineOnly = false;
    ui.billReceiptOnly = false;
    ui.billHighOnly = false;
  }

  function getBillsAdvFilterCount() {
    let count = 0;
    if (ui.billPayer !== "all") count++;
    if (ui.billSplit !== "all") count++;
    if (ui.billDate !== "all") count++;
    if (ui.billSort !== "newest") count++;
    if (ui.billMineOnly) count++;
    if (ui.billReceiptOnly) count++;
    if (ui.billHighOnly) count++;
    return count;
  }

  function isAnyBillFilterActive() {
    return Boolean((ui.search || "").trim()) || ui.catFilter !== "all" || getBillsAdvFilterCount() > 0;
  }

  function getLocalISODate(offsetDays = 0) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + offsetDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function matchesSettlementMethod(st, filter) {
    if (filter === "all") return true;
    const raw = (st.method || "").toLowerCase();
    if (filter === "VietQR") return !raw || raw.includes("vietqr") || raw.includes("chuyển khoản") || raw.includes("chuyen khoan");
    if (filter === "Tiền mặt") return raw.includes("tiền mặt") || raw.includes("tien mat");
    if (filter === "MoMo / ZaloPay") return raw.includes("momo") || raw.includes("zalopay");
    return st.method === filter;
  }

  function classifyActivity(item) {
    const icon = item?.icon || "";
    const text = U.removeDiacritics(item?.text || "").toLowerCase();
    if (icon === "🏦" || /\bquy\b|dong quy/.test(text)) return "fund";
    if (icon === "✅" || icon === "↩️" || /thanh toan|chuyen khoan|vietqr|tra no/.test(text)) return "settle";
    if (icon === "👤" || icon === "👋" || icon === "🚪" || /thanh vien|cap nhat thong tin/.test(text)) return "member";
    if (/\bbill\b|hoa don/.test(text) || (U.CATEGORIES || []).some((c) => c.emoji === icon)) return "bill";
    return "other";
  }

  function loadDismissedCoach() {
    try {
      return new Set(JSON.parse(localStorage.getItem(COACH_KEY) || "[]"));
    } catch {
      return new Set();
    }
  }

  function dismissCoach(id) {
    ui.dismissedCoach.add(id);
    try {
      localStorage.setItem(COACH_KEY, JSON.stringify([...ui.dismissedCoach]));
    } catch {}
    render();
  }

  function applyTheme() {
    if (state.theme === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", state.theme === "dark" ? "#0b1220" : "#0f766e");
  }

  function persist() {
    S.save(state);
    if (window.BillCloud && state.activeGroupId) {
      const grp = state.groups.find((g) => g.id === state.activeGroupId);
      if (grp) window.BillCloud.scheduleAutoSync(grp, state.currentUserName);
    }
  }

  function getActiveGroup() {
    if (!state.groups.length) {
      state.activeGroupId = null;
      return null;
    }
    let g = state.groups.find((x) => x.id === state.activeGroupId);
    if (!g) {
      g = state.groups[0];
      state.activeGroupId = g.id;
    }
    return g;
  }

  function getMyMember(group) {
    if (!group || !group.members?.length) return null;
    return S.getGroupMemberForCurrentUser(group, state.currentUserName);
  }

  function getMemberMap(group) {
    return Object.fromEntries((group?.members || []).map((m) => [m.id, m]));
  }

  function isSafeImage(src) {
    return typeof src === "string" && src.startsWith("data:image/");
  }

  /* ------------------------------------------------------------------------
     Toast (supports optional Undo callback)
     ------------------------------------------------------------------------ */
  function toast(message, opts = {}) {
    const wrap = document.getElementById("m-toast-wrap");
    if (!wrap) return;
    clearTimeout(toastTimer);
    const hasUndo = typeof opts.onUndo === "function";
    wrap.innerHTML = `
      <div class="m-toast" role="status">
        <span>${U.escapeHTML(message)}</span>
        ${hasUndo ? `<button type="button" id="m-toast-undo">Hoàn tác</button>` : ""}
      </div>
    `;
    if (hasUndo) {
      document.getElementById("m-toast-undo")?.addEventListener("click", () => {
        clearTimeout(toastTimer);
        wrap.innerHTML = "";
        opts.onUndo();
      });
    }
    toastTimer = setTimeout(() => {
      wrap.innerHTML = "";
    }, opts.duration || (hasUndo ? 5000 : 2600));
  }

  function undoLastAction() {
    const prev = S.popUndo();
    if (!prev) {
      toast("Không còn thao tác để hoàn tác.");
      return;
    }
    state = prev;
    persist();
    applyTheme();
    render();
    toast("Đã hoàn tác thành công!");
  }

  /* ------------------------------------------------------------------------
     Custom Bottom Sheet Helper (user picker, confirms, share import)
     ------------------------------------------------------------------------ */
  function closeSheet() {
    const root = document.getElementById("m-sheet-root");
    if (root) root.innerHTML = "";
  }

  function openSheet({ title, bodyHtml, footHtml = "", onMount }) {
    const root = document.getElementById("m-sheet-root");
    if (!root) return;
    root.innerHTML = `
      <div class="m-sheet-backdrop" id="m-sheet-backdrop">
        <div class="m-sheet" role="dialog" aria-modal="true">
          <div class="m-sheet-handle"></div>
          <div class="m-sheet-head">
            <h2>${title}</h2>
            <button type="button" class="m-icon-btn" data-sheet-close aria-label="Đóng">✕</button>
          </div>
          <div class="m-sheet-body">${bodyHtml}</div>
          ${footHtml ? `<div class="m-sheet-foot">${footHtml}</div>` : ""}
        </div>
      </div>
    `;
    const bd = document.getElementById("m-sheet-backdrop");
    bd.addEventListener("click", (e) => {
      if (e.target === bd) closeSheet();
    });
    root.querySelectorAll("[data-sheet-close]").forEach((b) => b.addEventListener("click", closeSheet));
    if (typeof onMount === "function") onMount(root);
  }

  function openConfirmSheet({ title, message, confirmLabel = "Xác nhận", danger = false, onConfirm }) {
    openSheet({
      title: U.escapeHTML(title),
      bodyHtml: `<p class="fs-sm" style="margin:0;color:var(--text-secondary);line-height:1.55;">${U.escapeHTML(message)}</p>`,
      footHtml: `
        <button type="button" class="btn btn-secondary flex-1" data-sheet-close>Hủy</button>
        <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"} flex-1" id="m-confirm-yes">${U.escapeHTML(confirmLabel)}</button>
      `,
      onMount: (root) => {
        root.querySelector("#m-confirm-yes")?.addEventListener("click", () => {
          closeSheet();
          onConfirm();
        });
      },
    });
  }

  function normName(n) {
    return U.removeDiacritics(String(n || "")).toLowerCase().trim();
  }

  function syncCurrentUserName(renamedFrom, renamedTo) {
    const names = [];
    const seen = new Set();
    const active = getActiveGroup();
    const ordered = active ? [active, ...state.groups.filter((g) => g.id !== active.id)] : state.groups;
    for (const g of ordered) {
      for (const m of g.members || []) {
        const clean = String(m.name || "").trim();
        const k = normName(clean);
        if (clean && !seen.has(k)) { seen.add(k); names.push(clean); }
      }
    }
    const curKey = normName(state.currentUserName);
    if (renamedFrom && renamedTo && curKey === normName(renamedFrom)) {
      const oldStillExists = state.groups.some((g) => (g.members || []).some((m) => normName(m.name) === curKey));
      if (!oldStillExists) {
        state.currentUserName = renamedTo.trim();
        return;
      }
    }
    if (names.length && !names.some((n) => normName(n) === curKey)) {
      state.currentUserName = names[0];
    }
  }

  function openUserPickerSheet() {
    const namesMap = new Map();
    const active = getActiveGroup();
    const ordered = active ? [active, ...state.groups.filter((g) => g.id !== active.id)] : state.groups;
    for (const g of ordered) {
      for (const m of g.members || []) {
        const key = normName(m.name);
        if (!key) continue;
        const existing = namesMap.get(key);
        if (!existing) {
          namesMap.set(key, {
            name: m.name,
            color: m.color,
            avatarEmoji: m.avatarEmoji,
            avatarImage: m.avatarImage,
          });
        } else if (!existing.avatarImage && !existing.avatarEmoji && (m.avatarImage || m.avatarEmoji)) {
          existing.avatarEmoji = m.avatarEmoji;
          existing.avatarImage = m.avatarImage;
          existing.color = m.color || existing.color;
        }
      }
    }
    const curKey = U.removeDiacritics(state.currentUserName).toLowerCase().trim();
    const list = [...namesMap.values()];

    openSheet({
      title: "👤 Bạn là ai trong nhóm?",
      bodyHtml: `
        <div class="fs-xs text-muted">Bill550 dùng tên này để tô nổi khoản của bạn, chọn mặc định người trả bill và tính tổng công nợ.</div>
        ${list.length ? `
          <div class="chip-grid">
            ${list.map((p) => {
              const active = U.removeDiacritics(p.name).toLowerCase().trim() === curKey;
              return `
                <button type="button" class="chip-toggle ${active ? "selected" : ""}" data-pick-user="${U.escapeHTML(p.name)}">
                  ${U.renderAvatarHTML(p, { sizeClass: "avatar-sm", extraStyle: p.avatarImage || p.avatarEmoji ? "border:none;width:22px;height:22px;" : "border:none;width:22px;height:22px;font-size:0.65rem;" })}
                  ${U.escapeHTML(p.name)}
                </button>
              `;
            }).join("")}
          </div>
        ` : ""}
        <div class="form-group">
          <label class="form-label">Hoặc nhập tên khác</label>
          <div class="row" style="gap:8px;">
            <input class="input flex-1" id="m-custom-user" placeholder="VD: Trung, Linh..." value="${U.escapeHTML(state.currentUserName || "")}" />
            <button type="button" class="btn btn-primary" id="m-save-custom-user">Lưu</button>
          </div>
        </div>
      `,
      onMount: (root) => {
        root.querySelectorAll("[data-pick-user]").forEach((btn) => {
          btn.addEventListener("click", () => {
            state.currentUserName = btn.dataset.pickUser;
            persist();
            closeSheet();
            render();
            toast(`Đã đổi sang: ${state.currentUserName}`);
          });
        });
        const saveCustom = () => {
          const val = root.querySelector("#m-custom-user")?.value.trim();
          if (!val) {
            toast("Vui lòng nhập tên của bạn.");
            return;
          }
          state.currentUserName = val;
          persist();
          closeSheet();
          render();
          toast(`Đã đổi sang: ${val}`);
        };
        root.querySelector("#m-save-custom-user")?.addEventListener("click", saveCustom);
        root.querySelector("#m-custom-user")?.addEventListener("keydown", (e) => {
          if (e.key === "Enter") saveCustom();
        });
      },
    });
  }

  /* ------------------------------------------------------------------------
     Core Modal Actions (exposed via window.BillApp)
     ------------------------------------------------------------------------ */
  function openCreateGroup() {
    M.openGroupModal(null, (payload) => {
      S.snapshot(state);
      const newGroup = {
        id: U.uid("grp"),
        name: payload.name,
        emoji: payload.emoji,
        color: payload.color,
        description: payload.description,
        currency: payload.currency,
        budget: payload.budget,
        archived: false,
        createdAt: Date.now(),
        fundEnabled: payload.fundEnabled,
        fundTargetPerMember: payload.fundTargetPerMember,
        fundHolderId: payload.members[0]?.id || "",
        members: payload.members,
        fundContributions: [],
        expenses: [],
        settlements: [],
        activity: [],
      };
      S.logActivity(newGroup, payload.emoji || "✨", `Tạo nhóm "${payload.name}" (${payload.members.length} thành viên)`);
      state.groups.unshift(newGroup);
      state.activeGroupId = newGroup.id;
      ui.tab = "bills";
      ui.subview = null;
      persist();
      render();
      toast(`Đã tạo nhóm ${payload.name}!`);
    });
  }

  function openEditGroup(group) {
    M.openGroupModal(group, (payload) => {
      S.snapshot(state);
      Object.assign(group, payload);
      S.logActivity(group, "⚙️", `Cập nhật cài đặt nhóm "${group.name}"`);
      persist();
      render();
      toast("Đã lưu cài đặt nhóm.");
    });
  }

  function openNewExpense(presetExpense = null) {
    const group = getActiveGroup();
    if (!group) {
      openConfirmSheet({
        title: "Chưa có nhóm chi tiêu",
        message: "Hãy tạo nhóm đầu tiên để bắt đầu ghi bill và tự động tính công nợ nhé!",
        confirmLabel: "Tạo nhóm ngay",
        onConfirm: openCreateGroup,
      });
      return;
    }
    if (!group.members?.length) {
      toast("Nhóm cần ít nhất 1 thành viên để thêm hóa đơn.");
      return;
    }
    const summary = C.computeGroupSummary(group);
    const opts = presetExpense ? { isNew: true } : {};
    M.openExpenseModal(group, presetExpense, summary, (saved, isEdit, targetGroup) => {
      const grp = targetGroup || group;
      S.snapshot(state);
      if (isEdit) {
        const idx = grp.expenses.findIndex((e) => e.id === saved.id);
        if (idx >= 0) grp.expenses[idx] = saved;
        S.logActivity(grp, "✏️", `Sửa bill "${saved.title}" (${U.formatVND(saved.totalVND)})`);
        toast("Đã cập nhật hóa đơn.");
      } else {
        grp.expenses.unshift(saved);
        state.activeGroupId = grp.id;
        S.logActivity(grp, U.getCategory(saved.category).emoji, `Thêm bill "${saved.title}" (${U.formatVND(saved.totalVND)})`);
        ui.tab = "bills";
        ui.subview = null;
        toast(`Đã thêm hóa đơn vào "${grp.name}"!`);
        const rCode = window.BillCloud?.getRoomCode?.(grp.id);
        if (rCode) {
          const payerNames = (saved.payers || []).map((p) => grp.members.find((m) => m.id === p.memberId)?.name).filter(Boolean).join(", ") || "Thành viên";
          window.BillCloud.sendRoomPush?.({
            roomCode: rCode,
            title: `🧾 Bill mới: ${saved.title}`,
            body: `[${grp.name}] ${payerNames} vừa thêm ${U.formatVND(saved.totalVND)}. Chạm để xem!`,
            tag: `${grp.id}:exp:${saved.id}`,
          });
        }
      }
      persist();
      render();
    }, opts);
  }

  function openEditExpense(group, exp) {
    const summary = C.computeGroupSummary(group);
    M.openExpenseModal(group, exp, summary, (saved) => {
      S.snapshot(state);
      const idx = group.expenses.findIndex((e) => e.id === saved.id);
      if (idx >= 0) group.expenses[idx] = saved;
      S.logActivity(group, "✏️", `Sửa bill "${saved.title}" (${U.formatVND(saved.totalVND)})`);
      persist();
      render();
      toast("Đã lưu thay đổi hóa đơn.");
    });
  }

  function duplicateExpense(group, exp) {
    const clone = JSON.parse(JSON.stringify(exp));
    clone.id = U.uid("exp");
    clone.title = `${exp.title} (bản sao)`;
    clone.date = U.todayISO();
    clone.createdAt = Date.now();
    delete clone.receiptImage;
    openNewExpense(clone);
  }

  function deleteGroup(group) {
    if (!group) return;
    openConfirmSheet({
      title: `Xóa nhóm "${group.name}"?`,
      message: `Toàn bộ ${group.members.length} thành viên và ${group.expenses.length} hóa đơn trong nhóm sẽ bị xóa (bạn vẫn có thể bấm Hoàn tác ngay sau đó).`,
      confirmLabel: "Xóa nhóm",
      danger: true,
      onConfirm: () => {
        S.snapshot(state);
        state.groups = state.groups.filter((g) => g.id !== group.id);
        if (state.activeGroupId === group.id) {
          state.activeGroupId = state.groups[0]?.id || null;
          resetGroupScopedFilters();
        }
        syncCurrentUserName();
        persist();
        render();
        toast(`Đã xóa nhóm "${group.name}"`, { onUndo: undoLastAction });
      },
    });
  }

  const TRASH_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>`;
  const LINK_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`;

  function closeAllSwipes(exceptEl = null) {
    document.querySelectorAll(".m-swipe-content").forEach((el) => {
      if (el !== exceptEl) {
        el.style.transform = "translateX(0px)";
        el.dataset.swipeOpen = "0";
      }
    });
  }

  function bindSwipeActions(container) {
    const ACTION_W = 86;
    container.querySelectorAll(".m-swipe-wrap").forEach((wrap) => {
      const content = wrap.querySelector(".m-swipe-content");
      const hasLeftAction = Boolean(wrap.querySelector(".m-swipe-bg-left"));
      if (!content) return;
      let startX = 0;
      let startY = 0;
      let curX = 0;
      let isHorizontal = null;
      let wasDragged = false;
      let pointerActive = false;

      function getBaseX() {
        if (content.dataset.swipeOpen === "1") return -ACTION_W;
        if (content.dataset.swipeOpen === "-1") return ACTION_W;
        return 0;
      }

      function onStart(clientX, clientY) {
        startX = clientX;
        startY = clientY;
        curX = getBaseX();
        isHorizontal = null;
        wasDragged = false;
        pointerActive = true;
      }

      function onMove(clientX, clientY, e) {
        if (!pointerActive) return;
        const dx = clientX - startX;
        const dy = clientY - startY;
        if (isHorizontal === null) {
          if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
          isHorizontal = Math.abs(dx) > Math.abs(dy);
          if (isHorizontal) {
            closeAllSwipes(content);
            content.classList.add("dragging");
          } else {
            pointerActive = false;
            return;
          }
        }
        if (e && e.cancelable) e.preventDefault();
        wasDragged = true;
        const base = getBaseX();
        const maxX = hasLeftAction ? ACTION_W + 28 : 0;
        const next = Math.max(-ACTION_W - 28, Math.min(maxX, base + dx));
        curX = next;
        content.style.transform = `translateX(${next}px)`;
      }

      function onEnd() {
        if (!pointerActive && !wasDragged) return;
        pointerActive = false;
        content.classList.remove("dragging");
        if (isHorizontal) {
          if (curX < -ACTION_W * 0.42) {
            content.style.transform = `translateX(-${ACTION_W}px)`;
            content.dataset.swipeOpen = "1";
          } else if (hasLeftAction && curX > ACTION_W * 0.42) {
            content.style.transform = `translateX(${ACTION_W}px)`;
            content.dataset.swipeOpen = "-1";
          } else {
            content.style.transform = "translateX(0px)";
            content.dataset.swipeOpen = "0";
          }
          content.dataset.justSwiped = "1";
          setTimeout(() => { delete content.dataset.justSwiped; }, 260);
        }
        isHorizontal = null;
      }

      // Touch (iOS/Android)
      content.addEventListener("touchstart", (e) => {
        if (e.touches.length !== 1) return;
        onStart(e.touches[0].clientX, e.touches[0].clientY);
      }, { passive: true });
      content.addEventListener("touchmove", (e) => {
        if (e.touches.length !== 1) return;
        onMove(e.touches[0].clientX, e.touches[0].clientY, e);
      }, { passive: false });
      content.addEventListener("touchend", onEnd);
      content.addEventListener("touchcancel", onEnd);

      // Mouse drag support (Desktop preview)
      content.addEventListener("mousedown", (e) => {
        if (e.button !== 0 || e.target.closest("button, a, input, select, textarea")) return;
        onStart(e.clientX, e.clientY);
      });
      window.addEventListener("mousemove", (e) => {
        if (!pointerActive) return;
        onMove(e.clientX, e.clientY, e);
      });
      window.addEventListener("mouseup", () => {
        if (!pointerActive) return;
        onEnd();
      });

      // Prevent accidental tap-open right after swiping or while row is swiped open
      content.addEventListener("click", (e) => {
        if (content.dataset.justSwiped === "1") {
          e.stopPropagation();
          e.preventDefault();
          return;
        }
        if ((content.dataset.swipeOpen === "1" || content.dataset.swipeOpen === "-1") && !e.target.closest("[data-swipe-del-exp], [data-swipe-del-group], [data-swipe-link-group]")) {
          e.stopPropagation();
          e.preventDefault();
          content.style.transform = "translateX(0px)";
          content.dataset.swipeOpen = "0";
        }
      }, true);
    });
  }

  function deleteExpense(group, exp) {
    if (!exp) return;
    openConfirmSheet({
      title: `Xóa bill "${exp.title}"?`,
      message: `Bạn có chắc chắn muốn xóa bill "${exp.title}" (${U.formatVND(exp.totalVND ?? exp.amount)}) khỏi nhóm "${group.name}" không? (Vẫn có thể bấm Hoàn tác ngay sau khi xóa.)`,
      confirmLabel: "Xóa bill",
      danger: true,
      onConfirm: () => {
        S.snapshot(state);
        group.expenses = group.expenses.filter((e) => e.id !== exp.id);
        ui.expandedExpIds.delete(exp.id);
        S.logActivity(group, "🗑️", `Xóa bill "${exp.title}" (${U.formatVND(exp.totalVND ?? exp.amount)})`);
        persist();
        render();
        toast(`Đã xóa "${exp.title}"`, { onUndo: undoLastAction });
      },
    });
  }

  function openEditMemberBank(group, member) {
    M.openMemberModal(member, (updated) => {
      S.snapshot(state);
      const prevName = member?.name || "";
      const idx = group.members.findIndex((m) => m.id === updated.id);
      if (idx >= 0) {
        const normalized = {
          ...group.members[idx],
          ...updated,
          avatarEmoji: typeof updated.avatarEmoji === "string" ? updated.avatarEmoji.trim() : "",
          avatarImage: isSafeImage(updated.avatarImage) ? updated.avatarImage : "",
        };
        if (!normalized.avatarEmoji) delete normalized.avatarEmoji;
        if (!normalized.avatarImage) delete normalized.avatarImage;
        group.members[idx] = normalized;
      }
      syncCurrentUserName(prevName, updated.name);
      S.logActivity(group, "👤", `Cập nhật thông tin ${updated.name}${updated.bankCode ? ` (${updated.bankCode})` : ""}`);
      persist();
      render();
      toast(`Đã lưu thông tin ${updated.name}`);
    });
  }

  function deleteMemberSafe(group, member) {
    if (group.members.length <= 1) {
      toast("Nhóm phải có ít nhất 1 thành viên.");
      return;
    }
    const usedInExp = group.expenses.some((e) => {
      if ((e.payers || []).some((p) => p.memberId === member.id)) return true;
      if (e.splitType === "equal" && (e.participants || []).includes(member.id)) return true;
      if (e.splitType === "itemized" && (e.items || []).some((it) => (it.memberIds || []).includes(member.id))) return true;
      if (e.splitData && Number(e.splitData[member.id]) > 0) return true;
      return false;
    });
    const usedInSettle = (group.settlements || []).some((s) => s.from === member.id || s.to === member.id);
    const usedInFund = (group.fundContributions || []).some((c) => c.memberId === member.id);

    if (usedInExp || usedInSettle || usedInFund) {
      toast(`Không thể xóa ${member.name} vì đã phát sinh giao dịch.`);
      return;
    }

    openConfirmSheet({
      title: `Xóa thành viên ${member.name}?`,
      message: `Bạn có chắc muốn xóa ${member.name} khỏi nhóm "${group.name}"?`,
      confirmLabel: "Xóa thành viên",
      danger: true,
      onConfirm: () => {
        S.snapshot(state);
        group.members = group.members.filter((m) => m.id !== member.id);
        syncCurrentUserName();
        S.logActivity(group, "🗑️", `Xóa thành viên ${member.name}`);
        persist();
        render();
        toast(`Đã xóa ${member.name}`, { onUndo: undoLastAction });
      },
    });
  }

  /* ------------------------------------------------------------------------
     3-Step First-Time Onboarding (#m-onboard-root)
     ------------------------------------------------------------------------ */
  const ONBOARD_STEPS = [
    {
      emoji: "🧾",
      badge: "Bước 1 / 3 · Ví dụ đơn giản",
      title: "Ghi nhanh ai trả bill nào",
      desc: "VD: Nhóm 3 bạn (An, Bình, Chi) đi ăn lẩu 600k (An trả) và cà phê 150k (Bình trả). Có thể quét ảnh bill hoặc gõ tắt 600k, 150k.",
      preview: `
        <div class="card" style="padding:12px 14px;background:var(--bg-surface-muted);text-align:left;">
          <div class="row-between mb-2">
            <strong class="fs-sm">🍜 Ăn lẩu (An trả)</strong>
            <span class="money fw-800" style="color:var(--color-primary-700);">600.000đ</span>
          </div>
          <div class="row-between">
            <strong class="fs-sm">☕ Cà phê (Bình trả)</strong>
            <span class="money fw-800" style="color:var(--color-primary-700);">150.000đ</span>
          </div>
        </div>
      `,
    },
    {
      emoji: "🧠",
      badge: "Bước 2 / 3 · Tự động tính",
      title: "Gộp nợ chéo siêu gọn",
      desc: "Tổng 750k chia đều 3 người = 250k/người. App tự tính ai còn nợ ai, không phải cộng trừ tay.",
      preview: `
        <div class="card" style="padding:12px 14px;background:var(--bg-surface-muted);text-align:left;">
          <div class="row-between fs-sm mb-2">
            <span>Bình → An</span>
            <strong class="money text-neg">100.000đ</strong>
          </div>
          <div class="row-between fs-sm">
            <span>Chi → An</span>
            <strong class="money text-neg">250.000đ</strong>
          </div>
        </div>
      `,
    },
    {
      emoji: "💸",
      badge: "Bước 3 / 3 · Chốt sổ nhanh",
      title: "VietQR &amp; Nhắc Zalo",
      desc: "Bấm VietQR để tạo mã chuyển đúng số tiền + nội dung. Khi xong bấm xác nhận, hoặc xuất báo cáo PDF/Excel.",
      preview: `
        <div class="card" style="padding:12px 14px;background:var(--bg-surface-muted);text-align:left;">
          <div class="row-wrap" style="gap:6px;margin-bottom:6px;">
            <span class="badge badge-primary">😊 Vui vẻ</span>
            <span class="badge">🙏 Lịch sự</span>
            <span class="badge">⚡ Ngắn gọn</span>
          </div>
          <div class="fs-xs text-muted">Chuyển xong là cả nhóm về 0đ gọn gàng!</div>
        </div>
      `,
    },
  ];

  function finishOnboarding(mode) {
    try {
      localStorage.setItem(ONBOARD_KEY, "1");
    } catch {}
    ui.onboardOpen = false;
    renderOnboarding();
    if (mode === "create") {
      openCreateGroup();
    } else {
      ui.tab = "home";
      ui.subview = null;
      render();
    }
  }

  function openOnboarding(startStep = 0) {
    ui.onboardStep = startStep;
    ui.onboardOpen = true;
    renderOnboarding();
  }

  function renderOnboarding() {
    const root = document.getElementById("m-onboard-root");
    if (!root) return;
    if (!ui.onboardOpen) {
      root.innerHTML = "";
      return;
    }
    const step = ONBOARD_STEPS[ui.onboardStep] || ONBOARD_STEPS[0];
    const isLast = ui.onboardStep === ONBOARD_STEPS.length - 1;
    const demoBtnLabel = state.groups.length > 0 ? "Bắt đầu dùng ngay" : "Bắt đầu trống (tự tạo nhóm)";

    root.innerHTML = `
      <div class="m-onboard" role="dialog" aria-label="Hướng dẫn Bill550 Mobile">
        <div class="row-between">
          <div class="row" style="gap:8px;">
            <img src="app-icon-192.png?v=25" alt="Bill550" style="width:28px;height:28px;border-radius:8px;object-fit:cover;" />
            <strong class="fs-sm">Bill550 Mobile</strong>
          </div>
          <button type="button" class="btn btn-xs btn-ghost" id="ob-skip">Bỏ qua</button>
        </div>

        <div style="text-align:center;margin:auto 0;">
          <div class="m-onboard-visual">${step.emoji}</div>
          <span class="badge badge-primary mb-2">${step.badge}</span>
          <h2 style="margin:8px 0 10px;font-size:1.38rem;font-weight:800;letter-spacing:-0.02em;">${step.title}</h2>
          <p style="margin:0 0 18px;font-size:0.86rem;color:var(--text-secondary);line-height:1.58;">${step.desc}</p>
          ${step.preview}
          <div class="m-onboard-dots">
            ${ONBOARD_STEPS.map((_, i) => `<button type="button" class="m-onboard-dot ${i === ui.onboardStep ? "active" : ""}" data-ob-dot="${i}" aria-label="Bước ${i + 1}"></button>`).join("")}
          </div>
        </div>

        <div class="stack-sm">
          ${isLast ? `
            <button type="button" class="btn btn-primary btn-block" id="ob-create" style="height:46px;">＋ Tạo nhóm đầu tiên của tôi</button>
            <button type="button" class="btn btn-secondary btn-block" id="ob-demo" style="height:44px;">${demoBtnLabel}</button>
          ` : `
            <button type="button" class="btn btn-primary btn-block" id="ob-next" style="height:46px;">Tiếp tục →</button>
            <div class="row" style="gap:8px;">
              <button type="button" class="btn btn-ghost flex-1" id="ob-demo-early" style="font-size:0.8rem;">Dùng ngay</button>
              <button type="button" class="btn btn-soft flex-1" id="ob-create-early" style="font-size:0.8rem;">Tạo nhóm mới</button>
            </div>
          `}
        </div>
      </div>
    `;

    root.querySelector("#ob-skip")?.addEventListener("click", () => finishOnboarding("demo"));
    root.querySelector("#ob-next")?.addEventListener("click", () => {
      ui.onboardStep = Math.min(ONBOARD_STEPS.length - 1, ui.onboardStep + 1);
      renderOnboarding();
    });
    root.querySelector("#ob-demo")?.addEventListener("click", () => finishOnboarding("demo"));
    root.querySelector("#ob-demo-early")?.addEventListener("click", () => finishOnboarding("demo"));
    root.querySelector("#ob-create")?.addEventListener("click", () => finishOnboarding("create"));
    root.querySelector("#ob-create-early")?.addEventListener("click", () => finishOnboarding("create"));
    root.querySelectorAll("[data-ob-dot]").forEach((dot) => {
      dot.addEventListener("click", () => {
        ui.onboardStep = Number(dot.dataset.obDot);
        renderOnboarding();
      });
    });
  }

  /* ------------------------------------------------------------------------
     Shared Layout Parts: Header, Tabbar, Group Switcher Strip
     ------------------------------------------------------------------------ */
  function renderHeader() {
    const el = document.getElementById("m-header");
    if (!el) return;
    const g = getActiveGroup();

    let title = "Bill550";
    let sub = "Chia bill hội nhóm siêu dễ";
    if (ui.tab === "bills") {
      title = g ? `${g.emoji || "🧾"} ${g.name}` : "Hóa đơn";
      sub = g ? `${g.members.length} thành viên · ${g.expenses.length} bill` : "Chọn hoặc tạo nhóm";
    } else if (ui.tab === "debts") {
      title = g ? `Công nợ · ${g.name}` : "Công nợ";
      sub = "Rút gọn nợ chéo & VietQR";
    } else if (ui.tab === "more") {
      const titles = {
        fund: ["🏦 Quỹ chung nhóm", g ? g.name : "Theo dõi đóng & chi quỹ"],
        members: ["👥 Thành viên & STK", g ? `${g.members.length} người trong ${g.name}` : "Quản lý VietQR"],
        stats: ["📊 Thống kê biểu đồ", g ? g.name : "Phân tích chi tiêu"],
        quick: ["⚡ Chia bill lẻ nhanh", "Không cần tạo nhóm"],
        activity: ["🕒 Lịch sử hoạt động", g ? g.name : "Nhật ký thay đổi"],
      };
      if (ui.subview && titles[ui.subview]) {
        [title, sub] = titles[ui.subview];
      } else {
        title = "Thêm & Tiện ích";
        sub = "Quỹ chung, biểu đồ, chia lẻ, sao lưu";
      }
    }

    el.innerHTML = `
      <div class="m-header-left">
        <img src="app-icon-192.png?v=25" alt="Bill550" class="m-logo" style="object-fit:cover;" />
        <div style="min-width:0;">
          <h1 class="m-header-title">${U.escapeHTML(title)}</h1>
          <div class="m-header-sub">${U.escapeHTML(sub)}</div>
        </div>
      </div>
      <div class="m-header-actions">
        <button type="button" class="m-user-pill" id="m-user-btn" title="Đổi người đang xem">
          ${state.currentUserName ? `Tôi: ${U.escapeHTML(state.currentUserName)} ▾` : "Chọn tên ▾"}
        </button>
      </div>
    `;

    el.querySelector("#m-user-btn")?.addEventListener("click", openUserPickerSheet);
  }

  function renderTabbar() {
    const el = document.getElementById("m-tabbar");
    if (!el) return;
    const g = getActiveGroup();
    const debtCount = g ? C.computeGroupSummary(g).simplifiedDebts.length : 0;

    el.innerHTML = `
      <button type="button" class="m-tab ${ui.tab === "home" ? "active" : ""}" data-tab="home">
        <span class="ico">🏠</span>
        <span>Trang chủ</span>
      </button>
      <button type="button" class="m-tab ${ui.tab === "bills" ? "active" : ""}" data-tab="bills">
        <span class="ico">🧾</span>
        <span>Hóa đơn</span>
      </button>
      <button type="button" class="m-fab" id="m-fab-add" aria-label="Thêm hóa đơn mới" title="Thêm bill mới">＋</button>
      <button type="button" class="m-tab ${ui.tab === "debts" ? "active" : ""}" data-tab="debts">
        <span class="ico">💸</span>
        <span>Công nợ</span>
        ${debtCount > 0 ? `<span class="m-tab-badge">${debtCount > 9 ? "9+" : debtCount}</span>` : ""}
      </button>
      <button type="button" class="m-tab ${ui.tab === "more" ? "active" : ""}" data-tab="more">
        <span class="ico">☰</span>
        <span>Thêm</span>
      </button>
    `;

    el.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.tab = btn.dataset.tab;
        if (ui.tab !== "more") ui.subview = null;
        render();
        document.getElementById("m-body")?.scrollTo({ top: 0, behavior: "auto" });
      });
    });
    el.querySelector("#m-fab-add")?.addEventListener("click", () => openNewExpense());
  }

  function openGroupsDropdownSheet() {
    const old = document.getElementById("m-grp-dropdown-overlay");
    if (old) old.remove();
    const cur = getActiveGroup();
    const overlay = document.createElement("div");
    overlay.id = "m-grp-dropdown-overlay";
    overlay.style.cssText = "position:fixed;inset:0;z-index:9990;background:rgba(15,23,42,0.48);display:flex;align-items:flex-end;justify-content:center;padding:0;backdrop-filter:blur(2px);";
    overlay.innerHTML = `
      <div style="background:var(--bg-surface,#fff);color:var(--text-primary,#0f172a);border-radius:22px 22px 0 0;width:100%;max-width:480px;height:66vh;max-height:66vh;display:flex;flex-direction:column;box-shadow:0 -12px 40px rgba(0,0,0,0.22);overflow:hidden;">
        <div class="row-between" style="padding:14px 18px 10px;border-bottom:1px solid var(--border-subtle,#e2e8f0);flex-shrink:0;">
          <div>
            <div class="fw-800" style="font-size:1rem;">Danh sách nhóm (${state.groups.length})</div>
            <div class="fs-xs text-muted">Chạm 1 lần để chọn · Chạm 2 lần để đổi tên</div>
          </div>
          <div class="row" style="gap:6px;">
            <button type="button" class="btn btn-xs btn-primary" id="m-dd-add-grp" style="width:32px;height:32px;padding:0;border-radius:50%;font-size:1.1rem;justify-content:center;" title="Thêm nhóm mới">＋</button>
            <button type="button" class="btn-icon" id="m-dd-close" style="width:32px;height:32px;" aria-label="Đóng">✕</button>
          </div>
        </div>
        <div style="flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:10px 14px 18px;" class="stack-sm">
          ${state.groups.map((g) => {
            const active = cur && g.id === cur.id;
            const sum = C.computeGroupSummary(g);
            return `
              <button type="button" class="m-group-card ${active ? "selected" : ""}" data-dd-group="${g.id}" style="width:100%;text-align:left;padding:11px 13px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:10px;">
                <div class="row" style="gap:10px;min-width:0;flex:1;">
                  <span class="group-emoji" style="background:${g.color || "#0f766e"}1a;">${U.escapeHTML(g.emoji || "🧾")}</span>
                  <div style="min-width:0;flex:1;">
                    <div class="fw-800 truncate" style="font-size:0.94rem;">${U.escapeHTML(g.name)}</div>
                    <div class="fs-xs text-muted">${(g.members || []).length} thành viên · ${(g.expenses || []).length} bill · ${U.formatShortVND(sum.totalSpent)}</div>
                  </div>
                </div>
                ${active ? `<span class="badge badge-primary" style="flex-shrink:0;">Đang xem</span>` : `<span class="text-muted" style="flex-shrink:0;">›</span>`}
              </button>
            `;
          }).join("")}
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    overlay.querySelector("#m-dd-close")?.addEventListener("click", close);
    overlay.querySelector("#m-dd-add-grp")?.addEventListener("click", () => { close(); openCreateGroup(); });
    let lastDdTap = { gid: "", at: 0 };
    overlay.querySelectorAll("[data-dd-group]").forEach((btn) => {
      const gid = btn.dataset.ddGroup;
      btn.addEventListener("click", () => {
        const now = Date.now();
        if (lastDdTap.gid === gid && now - lastDdTap.at < 360) {
          lastDdTap = { gid: "", at: 0 };
          const grp = state.groups.find((x) => x.id === gid);
          if (grp) { close(); openEditGroup(grp); }
          return;
        }
        lastDdTap = { gid, at: now };
        if (state.activeGroupId !== gid) resetGroupScopedFilters();
        state.activeGroupId = gid;
        ui.expandedExpIds.clear();
        close();
        persist();
        render();
      });
    });
  }

  function renderGroupStrip() {
    if (!state.groups.length) return "";
    const cur = getActiveGroup();
    const showDropdown = state.groups.length >= 2;
    return `
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;" aria-label="Thanh chọn nhóm">
        <div class="m-group-strip" style="flex:1;min-width:0;margin-bottom:0;display:flex;flex-wrap:nowrap;overflow-x:auto;-webkit-overflow-scrolling:touch;touch-action:pan-x;scrollbar-width:none;cursor:grab;padding-right:4px;">
          ${state.groups.map((g) => `
            <button type="button" class="m-gchip ${cur && g.id === cur.id ? "active" : ""}" data-select-group="${g.id}" title="Chạm 1 lần để chọn · Chạm 2 lần để đổi tên nhóm">
              <span>${U.escapeHTML(g.emoji || "🧾")}</span>
              <span>${U.escapeHTML(g.name)}</span>
            </button>
          `).join("")}
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;padding-left:8px;border-left:1px solid var(--border-subtle,#e2e8f0);">
          ${showDropdown ? `<button type="button" class="m-gchip" id="m-strip-more-groups" aria-label="Xem tất cả nhóm" title="Sổ danh sách tất cả nhóm" style="padding:0;width:36px;min-width:36px;height:36px;justify-content:center;font-size:1rem;border-radius:12px;">▾</button>` : ""}
          <button type="button" class="m-gchip" id="m-strip-add-group" aria-label="Thêm nhóm mới" title="Thêm nhóm mới" style="padding:0;width:36px;min-width:36px;height:36px;justify-content:center;font-size:1.15rem;font-weight:800;border-radius:12px;border-color:var(--color-primary-500,#14b8a6);color:var(--color-primary-700,#0f766e);background:var(--color-primary-50,#f0fdfa);">＋</button>
        </div>
      </div>
    `;
  }

  let _lastGroupStripTap = { gid: "", at: 0 };
  function bindGroupStrip(container) {
    const strip = container.querySelector(".m-group-strip");
    let stripDragged = false;
    let reordering = false;
    if (strip) {
      let down = false, startX = 0, startLeft = 0;
      strip.addEventListener("mousedown", (e) => {
        if (e.button !== 0 || reordering) return;
        down = true;
        stripDragged = false;
        startX = e.clientX;
        startLeft = strip.scrollLeft;
        strip.style.cursor = "grabbing";
      });
      window.addEventListener("mousemove", (e) => {
        if (!down || reordering) return;
        const dx = e.clientX - startX;
        if (Math.abs(dx) > 5) stripDragged = true;
        strip.scrollLeft = startLeft - dx;
      });
      window.addEventListener("mouseup", () => {
        if (!down) return;
        down = false;
        strip.style.cursor = "grab";
      });
      strip.addEventListener("wheel", (e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          strip.scrollLeft += e.deltaY;
          e.preventDefault();
        }
      }, { passive: false });
    }

    let dragState = null;
    const clearDragVisual = () => {
      if (dragState?.btn) {
        dragState.btn.style.transform = "";
        dragState.btn.style.boxShadow = "";
        dragState.btn.style.opacity = "";
        dragState.btn.style.zIndex = "";
        dragState.btn.style.cursor = "";
      }
      if (dragState?.timer) clearTimeout(dragState.timer);
      dragState = null;
      reordering = false;
    };

    const moveReorder = (clientX, clientY, e) => {
      if (!dragState) return;
      if (!dragState.active) {
        if (Math.abs(clientX - dragState.startX) > 8 || Math.abs(clientY - dragState.startY) > 8) {
          clearTimeout(dragState.timer);
        }
        return;
      }
      if (e && e.cancelable) e.preventDefault();
      const targetEl = document.elementFromPoint(clientX, clientY)?.closest?.("[data-select-group]");
      if (targetEl && targetEl !== dragState.btn && strip?.contains(targetEl)) {
        const rect = targetEl.getBoundingClientRect();
        const after = clientX > rect.left + rect.width / 2;
        if (after) targetEl.after(dragState.btn);
        else targetEl.before(dragState.btn);
        dragState.moved = true;
      }
    };

    const endReorder = () => {
      if (!dragState) return;
      const wasActive = dragState.active;
      const wasMoved = dragState.moved;
      clearDragVisual();
      if (wasActive) {
        stripDragged = true;
        setTimeout(() => { stripDragged = false; }, 120);
        if (wasMoved && strip) {
          const orderedIds = Array.from(strip.querySelectorAll("[data-select-group]")).map((el) => el.dataset.selectGroup);
          const map = new Map(state.groups.map((g) => [g.id, g]));
          const next = orderedIds.map((id) => map.get(id)).filter(Boolean);
          if (next.length === state.groups.length) {
            state.groups = next;
            persist();
            toast("↕ Đã cập nhật thứ tự nhóm!");
          }
        }
      }
    };

    container.querySelectorAll("[data-select-group]").forEach((btn) => {
      const gid = btn.dataset.selectGroup;
      const beginHold = (clientX, clientY) => {
        clearDragVisual();
        const timer = setTimeout(() => {
          if (!dragState) return;
          dragState.active = true;
          reordering = true;
          stripDragged = true;
          btn.style.transform = "scale(1.06)";
          btn.style.boxShadow = "0 8px 20px rgba(15,23,42,0.24)";
          btn.style.opacity = "0.94";
          btn.style.zIndex = "10";
          btn.style.cursor = "grabbing";
          if (navigator.vibrate) try { navigator.vibrate(25); } catch {}
        }, 320);
        dragState = { btn, gid, startX: clientX, startY: clientY, timer, active: false, moved: false };
      };
      btn.addEventListener("touchstart", (e) => {
        if (e.touches.length === 1) beginHold(e.touches[0].clientX, e.touches[0].clientY);
      }, { passive: true });
      btn.addEventListener("touchmove", (e) => {
        if (e.touches.length === 1) moveReorder(e.touches[0].clientX, e.touches[0].clientY, e);
      }, { passive: false });
      btn.addEventListener("touchend", endReorder);
      btn.addEventListener("touchcancel", endReorder);
      btn.addEventListener("mousedown", (e) => {
        if (e.button === 0) beginHold(e.clientX, e.clientY);
      });
      btn.addEventListener("contextmenu", (e) => {
        if (dragState?.active) e.preventDefault();
      });

      btn.addEventListener("click", (e) => {
        if (stripDragged) {
          stripDragged = false;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        const now = Date.now();
        if (_lastGroupStripTap.gid === gid && now - _lastGroupStripTap.at < 360) {
          _lastGroupStripTap = { gid: "", at: 0 };
          const grp = state.groups.find((x) => x.id === gid);
          if (grp) openEditGroup(grp);
          return;
        }
        _lastGroupStripTap = { gid, at: now };
        if (state.activeGroupId !== gid) {
          resetGroupScopedFilters();
        }
        state.activeGroupId = gid;
        ui.expandedExpIds.clear();
        persist();
        render();
      });
    });
    window.addEventListener("mousemove", (e) => { if (dragState) moveReorder(e.clientX, e.clientY, e); });
    window.addEventListener("mouseup", () => { if (dragState) endReorder(); });
    container.querySelector("#m-strip-more-groups")?.addEventListener("click", openGroupsDropdownSheet);
    container.querySelector("#m-strip-add-group")?.addEventListener("click", openCreateGroup);
  }

  function renderNoGroupState() {
    return `
      <div class="m-card m-empty">
        <div class="em">🧳</div>
        <h3>Bạn chưa có nhóm chi tiêu nào</h3>
        <p>Tạo một nhóm mới để ghi bill đi chơi, ăn uống hoặc nạp lại dữ liệu mẫu để khám phá ngay.</p>
        <div class="stack-sm">
          <button type="button" class="btn btn-primary btn-block" id="m-empty-create">＋ Tạo nhóm đầu tiên</button>
          <button type="button" class="btn btn-secondary btn-block" id="m-empty-demo">🔄 Nạp dữ liệu mẫu</button>
        </div>
      </div>
    `;
  }

  function bindNoGroupState(container) {
    container.querySelector("#m-empty-create")?.addEventListener("click", openCreateGroup);
    container.querySelector("#m-empty-demo")?.addEventListener("click", () => {
      S.snapshot(state);
      state = S.resetToDemo();
      applyTheme();
      render();
      toast("Đã nạp nhóm Chuyến đi / Tên nhóm (0 thành viên · đã lưu sẵn 6 STK vào Danh bạ)!");
    });
  }

  /* ------------------------------------------------------------------------
     TAB 1: HOME (Trang chủ)
     ------------------------------------------------------------------------ */
  function buildHomeGroupsListHTML(groupStats, activeGroup) {
    const q = U.removeDiacritics(ui.homeSearch || "").toLowerCase().trim();
    const filtered = groupStats.filter(({ g, myBal }) => {
      if (ui.homeFilter === "open" && g.archived) return false;
      if (ui.homeFilter === "archived" && !g.archived) return false;
      if (ui.homeFilter === "receive" && !(myBal > 0)) return false;
      if (ui.homeFilter === "pay" && !(myBal < 0)) return false;
      if (!q) return true;
      const memberNames = (g.members || []).map((m) => m.name || "").join(" ");
      const hay = U.removeDiacritics(`${g.name || ""} ${g.description || ""} ${memberNames}`).toLowerCase();
      return hay.includes(q);
    });

    if (!filtered.length) {
      return `
        <div class="m-card m-empty" style="padding:20px 14px;">
          <div class="em">🔎</div>
          <h3>Không tìm thấy nhóm phù hợp</h3>
          <p>Thử đổi từ khóa tìm kiếm hoặc chọn trạng thái khác.</p>
          <button type="button" class="btn btn-secondary btn-sm" id="m-home-clear-filter">Xóa lọc</button>
        </div>
      `;
    }

    return `
      <div class="stack-sm">
        ${filtered.map(({ g, summary, myBal }) => {
          const pct = g.budget > 0 ? Math.min(100, Math.round((summary.totalSpent / g.budget) * 100)) : 0;
          const overBudget = g.budget > 0 && summary.totalSpent > g.budget;
          const barClass = overBudget || pct >= 95 ? "danger" : pct >= 75 ? "warn" : "";
          const isSelected = activeGroup && g.id === activeGroup.id;
          const netBadge = myBal > 0
            ? `<span class="badge badge-success money">+${U.formatShortVND(myBal)}</span>`
            : myBal < 0
              ? `<span class="badge badge-danger money">${U.formatShortVND(myBal)}</span>`
              : `<span class="badge">Đã xong ✓</span>`;
          return `
            <div class="m-swipe-wrap group-swipe">
              <div class="m-swipe-bg-left">
                <button type="button" class="m-swipe-link-btn" data-swipe-link-group="${g.id}" aria-label="Copy link chia sẻ nhóm ${U.escapeHTML(g.name)}">
                  ${LINK_SVG}
                  <span>Link</span>
                </button>
              </div>
              <div class="m-swipe-bg">
                <button type="button" class="m-swipe-del-btn" data-swipe-del-group="${g.id}" aria-label="Xóa nhóm ${U.escapeHTML(g.name)}">
                  ${TRASH_SVG}
                  <span>Xóa</span>
                </button>
              </div>
              <div class="m-swipe-content">
                <div role="button" tabindex="0" class="m-group-card ${isSelected ? "selected" : ""}" data-open-group="${g.id}">
                  <div class="row-between" style="align-items:flex-start;gap:8px;">
                    <div class="row" style="min-width:0;flex:1;">
                      <span class="group-emoji" style="background:${g.color || "#0f766e"}1a;">${U.escapeHTML(g.emoji || "🧾")}</span>
                      <div style="min-width:0;">
                        <div class="row" style="gap:5px;min-width:0;">
                          <div class="fw-800 truncate" style="font-size:0.95rem;">${U.escapeHTML(g.name)}</div>
                          ${g.archived ? `<span class="badge" style="font-size:0.62rem;padding:1px 6px;flex-shrink:0;">Đã chốt</span>` : ""}
                        </div>
                    <div class="fs-xs text-muted">${g.members.length} thành viên · ${g.expenses.length} bill · ${U.formatShortVND(summary.totalSpent)}</div>
                  </div>
                </div>
                <div class="row" style="gap:6px;align-items:center;flex-shrink:0;">
                  ${netBadge}
                  <button type="button" class="m-icon-btn" data-edit-group="${g.id}" aria-label="Đổi tên nhóm ${U.escapeHTML(g.name)}" title="Đổi tên &amp; sửa nhóm" style="width:30px;height:30px;font-size:0.82rem;border-radius:10px;">✏️</button>
                </div>
              </div>
              ${g.budget > 0 ? `
                <div>
                  <div class="row-between fs-xs text-muted mb-2" style="margin-bottom:4px;">
                    <span>Ngân sách ${U.formatShortVND(g.budget)}</span>
                    <strong class="money ${overBudget ? "text-neg" : ""}">${Math.round((summary.totalSpent / g.budget) * 100)}%</strong>
                  </div>
                  <div class="budget-bar">
                    <div class="budget-bar-fill ${barClass}" style="width:${pct}%;"></div>
                  </div>
                </div>
              ` : ""}
                </div>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  function bindHomeGroupListEvents(container, groupStats, activeGroup) {
    bindSwipeActions(container);
    container.querySelectorAll("[data-swipe-link-group]").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const grp = state.groups.find((x) => x.id === btn.dataset.swipeLinkGroup);
        if (!grp) return;
        closeAllSwipes();
        try {
          if (window.BillCloud && window.BillCloud.isConfigured()) {
            let code = window.BillCloud.getRoomCode(grp.id);
            if (!code) {
              const pushed = await window.BillCloud.pushGroup(grp, {
                summary: `Tạo link chia sẻ "${grp.name}"`,
                updatedBy: state.currentUserName || "Thành viên",
              });
              code = pushed.roomCode;
              startLiveSync(code);
            }
            const shareUrl = window.BillCloud.buildRoomShareUrl(code);
            const ok = await U.copyText(shareUrl);
            toast(ok ? `🔗 Đã copy link phòng ${code} — gửi cho bạn bè ngay!` : `Link: ${shareUrl}`);
            return;
          }
        } catch (err) {
          toast("Không tạo được link Cloud: " + (err?.message || ""));
          return;
        }
        toast("Chưa kết nối Cloud để tạo link chia sẻ.");
      });
    });
    container.querySelectorAll("[data-swipe-del-group]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const grp = state.groups.find((x) => x.id === btn.dataset.swipeDelGroup);
        if (grp) deleteGroup(grp);
      });
    });
    container.querySelectorAll("[data-edit-group]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const grp = state.groups.find((x) => x.id === btn.dataset.editGroup);
        if (grp) openEditGroup(grp);
      });
    });
    container.querySelectorAll("[data-open-group]").forEach((card) => {
      card.addEventListener("click", () => {
        if (state.activeGroupId !== card.dataset.openGroup) {
          resetGroupScopedFilters();
        }
        state.activeGroupId = card.dataset.openGroup;
        ui.expandedExpIds.clear();
        ui.tab = "bills";
        ui.subview = null;
        persist();
        render();
        document.getElementById("m-body")?.scrollTo({ top: 0, behavior: "auto" });
      });
    });
    container.querySelector("#m-home-clear-filter")?.addEventListener("click", () => {
      ui.homeSearch = "";
      ui.homeFilter = "all";
      const inp = document.getElementById("m-home-search");
      if (inp) inp.value = "";
      document.querySelectorAll("[data-home-filter]").forEach((p) => {
        p.classList.toggle("active", p.dataset.homeFilter === "all");
      });
      const listBox = document.getElementById("m-home-list-container");
      if (listBox) {
        listBox.innerHTML = buildHomeGroupsListHTML(groupStats, activeGroup);
        bindHomeGroupListEvents(listBox, groupStats, activeGroup);
      }
    });
  }

  function renderHome(body) {
    let totalSpentAll = 0;
    let totalReceivable = 0;
    let totalPayable = 0;

    const groupStats = state.groups.map((g) => {
      const summary = C.computeGroupSummary(g);
      totalSpentAll += summary.totalSpent;
      const me = getMyMember(g);
      const myBal = me ? (summary.balances[me.id] || 0) : 0;
      if (myBal > 0) totalReceivable += myBal;
      else if (myBal < 0) totalPayable += -myBal;
      return { g, summary, myBal };
    });

    const netAll = totalReceivable - totalPayable;
    const heroHint = !state.groups.length
      ? "Chưa có nhóm nào — bấm Tạo nhóm hoặc Chia lẻ nhanh bên dưới."
      : netAll > 0
        ? `Tổng cộng bạn đang ứng dư và sẽ được hoàn lại.`
        : netAll < 0
          ? `Bạn cần chuyển khoản lại để chốt sổ các nhóm.`
          : `Tuyệt vời! Bạn hiện không nợ ai và không ai nợ bạn.`;

    const activeGroup = getActiveGroup();
    const activeSummary = activeGroup ? groupStats.find((x) => x.g.id === activeGroup.id)?.summary : null;
    const missingBankCount = activeGroup && activeSummary
      ? (() => {
          const creditorIds = new Set(activeSummary.simplifiedDebts.map((d) => d.to));
          return activeGroup.members.filter((m) => creditorIds.has(m.id) && (!m.bankCode || !m.accountNo)).length;
        })()
      : 0;

    let coachHtml = "";
    if (!state.groups.length && !ui.dismissedCoach.has("home_empty")) {
      coachHtml = `
        <div class="m-coach-tip">
          <span>💡</span>
          <span>Bắt đầu bằng <strong>Chia lẻ</strong> để tính 1 bill nhanh không cần lập nhóm.</span>
          <button type="button" data-dismiss-coach="home_empty" aria-label="Ẩn mẹo">✕</button>
        </div>
      `;
    } else if (missingBankCount > 0 && !ui.dismissedCoach.has("home_bank")) {
      coachHtml = `
        <div class="m-coach-tip">
          <span>🏦</span>
          <span>Có <strong>${missingBankCount}</strong> chủ nợ ở nhóm <strong>${U.escapeHTML(activeGroup.name)}</strong> chưa lưu STK VietQR.</span>
          <button type="button" data-dismiss-coach="home_bank" aria-label="Ẩn mẹo">✕</button>
        </div>
      `;
    } else if (state.groups.length > 0 && !ui.dismissedCoach.has("home_tap_bill")) {
      coachHtml = `
        <div class="m-coach-tip">
          <span>💡</span>
          <span>Mẹo: Vào tab <strong>Hóa đơn</strong> rồi chạm vào từng bill để xem chia chi tiết từng người.</span>
          <button type="button" data-dismiss-coach="home_tap_bill" aria-label="Ẩn mẹo">✕</button>
        </div>
      `;
    }

    const showHomeFilters = state.groups.length >= 2;
    const homeFilterPills = [
      { id: "all", label: "Tất cả" },
      { id: "open", label: "Đang mở" },
      { id: "receive", label: "Tôi nhận lại" },
      { id: "pay", label: "Tôi cần trả" },
      { id: "archived", label: "Đã chốt" },
    ];

    const notifCount = M.countPendingNotifications ? M.countPendingNotifications(state.groups, state.currentUserName) : 0;

    body.innerHTML = `
      <div class="row-between mb-2" style="padding:8px 12px;border-radius:14px;background:var(--bg-surface);border:1px solid var(--border-subtle);gap:8px;">
        <div class="fs-xs" style="min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
          ${notifCount > 0
            ? `🔔 <strong>${notifCount} thông báo</strong> · <span class="text-warn fw-700">Chờ xác nhận đã nhận tiền</span>`
            : `🔔 <strong>Thông báo &amp; Tiến độ</strong> · <span class="text-muted">Xem ai đã trả / còn nợ</span>`}
        </div>
        <button type="button" class="btn btn-xs ${notifCount > 0 ? "btn-primary" : "btn-soft"}" id="m-dash-notif-btn" style="flex-shrink:0;position:relative;gap:5px;">
          🔔 ${notifCount > 0 ? `<span style="background:#ef4444;color:#fff;border-radius:99px;padding:1px 6px;font-size:0.7rem;font-weight:800;">${notifCount}</span>` : "Xem"}
        </button>
      </div>
      <div class="m-hero">
        <div class="m-hero-label">Số dư ròng của ${U.escapeHTML(state.currentUserName || "bạn")} (${state.groups.length} nhóm)</div>
        <div class="m-hero-amount money">${U.formatVND(netAll, { plus: true })}</div>
        <div class="m-hero-hint">${U.escapeHTML(heroHint)}</div>
        <button type="button" class="m-hero-cta" id="m-hero-cta">
          ${netAll < 0 ? "Chuyển VietQR →" : "Xem công nợ →"}
        </button>
        <div class="m-hero-stats">
          <div class="m-hero-stat">
            <span>Tổng chi</span>
            <strong class="money">${U.formatShortVND(totalSpentAll)}</strong>
          </div>
          <div class="m-hero-stat">
            <span>Được hoàn</span>
            <strong class="money">${U.formatShortVND(totalReceivable)}</strong>
          </div>
          <div class="m-hero-stat">
            <span>Cần trả</span>
            <strong class="money">${U.formatShortVND(totalPayable)}</strong>
          </div>
        </div>
      </div>

      <div class="m-quick-grid" style="grid-template-columns:repeat(4,1fr);gap:8px;">
        <button type="button" class="m-quick-btn primary" id="m-q-add-bill" style="padding:11px 4px;">
          <span class="q-ico" style="background:rgba(20,184,166,0.18);width:34px;height:34px;">＋</span>
          <span style="font-size:0.7rem;">Thêm bill</span>
        </button>
        <button type="button" class="m-quick-btn" id="m-q-scan-bill" style="padding:11px 4px;">
          <span class="q-ico" style="background:var(--color-success-50);width:34px;height:34px;">📷</span>
          <span style="font-size:0.7rem;">Quét bill</span>
        </button>
        <button type="button" class="m-quick-btn" id="m-q-join-room" style="padding:11px 4px;">
          <span class="q-ico" style="background:var(--color-warning-50);width:34px;height:34px;">🔑</span>
          <span style="font-size:0.7rem;">Mã phòng</span>
        </button>
        <button type="button" class="m-quick-btn" id="m-q-new-group" style="padding:11px 4px;">
          <span class="q-ico" style="background:var(--color-info-50);width:34px;height:34px;">👥</span>
          <span style="font-size:0.7rem;">Tạo nhóm</span>
        </button>
      </div>

      ${coachHtml}

      <div class="m-sec-head">
        <h2 class="m-sec-title">Nhóm của bạn (${state.groups.length})</h2>
        <button type="button" class="m-sec-link" id="m-home-new-grp">＋ Tạo nhóm</button>
      </div>

      ${showHomeFilters ? `
        <div style="margin-bottom:8px;">
          <input type="search" class="input" id="m-home-search" placeholder="🔎 Tìm tên nhóm, mô tả, thành viên..." value="${U.escapeHTML(ui.homeSearch)}" style="height:38px;border-radius:13px;font-size:0.84rem;" />
        </div>
        <div class="m-filter-row" id="m-home-filter-pills">
          ${homeFilterPills.map((p) => `
            <button type="button" class="m-pill ${ui.homeFilter === p.id ? "active" : ""}" data-home-filter="${p.id}">${p.label}</button>
          `).join("")}
        </div>
      ` : ""}

      ${state.groups.length === 0 ? renderNoGroupState() : `
        <div id="m-home-list-container">${buildHomeGroupsListHTML(groupStats, activeGroup)}</div>
      `}
    `;

    body.querySelector("#m-dash-notif-btn")?.addEventListener("click", () => {
      const pending = M.getPendingNotifications ? M.getPendingNotifications(state.groups, state.currentUserName) : [];
      if (pending.length > 0 && pending[0].group) {
        state.activeGroupId = pending[0].group.id;
      } else if (!state.activeGroupId && state.groups.length) {
        state.activeGroupId = state.groups[0].id;
      }
      if (!state.groups.length) {
        toast("Chưa có nhóm chi tiêu nào.");
        return;
      }
      ui.tab = "debts";
      ui.subview = null;
      render();
      setTimeout(() => {
        const sec = document.getElementById("m-settlements-sec");
        if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
      toast(pending.length > 0
        ? `🔔 Có ${pending.length} khoản chờ bạn xác nhận đã nhận tiền!`
        : "Chưa có thông báo mới — đang mở Lịch sử đã thanh toán.");
    });
    body.querySelector("#m-hero-cta")?.addEventListener("click", () => {
      if (!state.groups.length) {
        openCreateGroup();
        return;
      }
      ui.tab = "debts";
      ui.subview = null;
      render();
    });
    body.querySelector("#m-q-add-bill")?.addEventListener("click", () => openNewExpense());
    body.querySelector("#m-q-scan-bill")?.addEventListener("click", () => {
      const grp = getActiveGroup();
      if (!grp) { openCreateGroup(); return; }
      if (!window.BillScanner) { toast("Bộ quét bill chưa sẵn sàng."); return; }
      window.BillScanner.openScanModal(grp, (prefill) => {
        const summary = C.computeGroupSummary(grp);
        M.openExpenseModal(grp, prefill, summary, (saved, _isEdit, targetGroup) => {
          const dest = targetGroup || grp;
          delete saved._fromScan;
          S.snapshot(state);
          dest.expenses.unshift(saved);
          state.activeGroupId = dest.id;
          S.logActivity(dest, "📷", `Quét bill "${saved.title}" (${U.formatVND(saved.totalVND)})`);
          ui.tab = "bills";
          ui.subview = null;
          persist();
          render();
          toast(`Đã thêm bill quét "${saved.title}" vào "${dest.name}" ✓`, { onUndo: undoLastAction });
          const rCode = window.BillCloud?.getRoomCode?.(dest.id);
          if (rCode) {
            const payerNames = (saved.payers || []).map((p) => dest.members.find((m) => m.id === p.memberId)?.name).filter(Boolean).join(", ") || "Thành viên";
            window.BillCloud.sendRoomPush?.({
              roomCode: rCode,
              title: `🧾 Bill mới: ${saved.title}`,
              body: `[${dest.name}] ${payerNames} vừa quét thêm ${U.formatVND(saved.totalVND)}. Chạm để xem!`,
              tag: `${dest.id}:exp:${saved.id}`,
            });
          }
        }, { isNew: true });
      });
    });
    body.querySelector("#m-q-join-room")?.addEventListener("click", openJoinRoomModal);
    body.querySelector("#m-q-new-group")?.addEventListener("click", openCreateGroup);
    body.querySelector("#m-home-new-grp")?.addEventListener("click", openCreateGroup);
    body.querySelectorAll("[data-dismiss-coach]").forEach((btn) => {
      btn.addEventListener("click", () => dismissCoach(btn.dataset.dismissCoach));
    });

    const updateHomeListOnly = () => {
      const box = body.querySelector("#m-home-list-container");
      if (!box) return;
      box.innerHTML = buildHomeGroupsListHTML(groupStats, activeGroup);
      bindHomeGroupListEvents(box, groupStats, activeGroup);
    };

    body.querySelector("#m-home-search")?.addEventListener("input", (e) => {
      ui.homeSearch = e.target.value;
      updateHomeListOnly();
    });

    body.querySelectorAll("[data-home-filter]").forEach((pill) => {
      pill.addEventListener("click", () => {
        ui.homeFilter = pill.dataset.homeFilter;
        body.querySelectorAll("[data-home-filter]").forEach((p) => p.classList.toggle("active", p === pill));
        updateHomeListOnly();
      });
    });

    const listBox = body.querySelector("#m-home-list-container");
    if (listBox) bindHomeGroupListEvents(listBox, groupStats, activeGroup);
    bindNoGroupState(body);
  }

  /* ------------------------------------------------------------------------
     TAB 2: BILLS (Hóa đơn)
     ------------------------------------------------------------------------ */
  function getFilteredExpenses(group, summary) {
    const memberMap = getMemberMap(group);
    const me = getMyMember(group);
    const q = U.removeDiacritics(ui.search || "").toLowerCase().trim();
    const today = getLocalISODate(0);
    const sevenDaysAgo = getLocalISODate(-6);
    const thisMonth = today.slice(0, 7);

    const list = (group.expenses || []).filter((exp) => {
      if (ui.catFilter !== "all" && (exp.category || "other") !== ui.catFilter) return false;
      if (ui.billSplit !== "all" && (exp.splitType || "equal") !== ui.billSplit) return false;
      if (ui.billPayer !== "all") {
        const paidByTarget = (exp.payers || []).some((p) => Number(p.amount) > 0 && p.memberId === ui.billPayer);
        if (!paidByTarget) return false;
      }
      if (ui.billDate !== "all") {
        const d = exp.date || "";
        if (ui.billDate === "today" && d !== today) return false;
        if (ui.billDate === "7d" && !(d >= sevenDaysAgo && d <= today)) return false;
        if (ui.billDate === "month" && !d.startsWith(thisMonth)) return false;
      }
      const totalVND = Math.round(exp.totalVND ?? C.computeExpenseTotal(exp));
      if (ui.billHighOnly && totalVND < 500000) return false;
      if (ui.billReceiptOnly && !isSafeImage(exp.receiptImage)) return false;
      if (ui.billMineOnly) {
        if (!me) return false;
        const myPaid = (exp.payers || []).some((p) => Number(p.amount) > 0 && p.memberId === me.id);
        const shares = summary.expenseShares[exp.id] || {};
        const myShare = (shares[me.id] || 0) > 0;
        if (!myPaid && !myShare) return false;
      }
      if (!q) return true;
      const cat = U.getCategory(exp.category);
      const payerNames = (exp.payers || [])
        .map((p) => (p.memberId === C.FUND_ID ? "quy chung" : (memberMap[p.memberId]?.name || "")))
        .join(" ");
      const itemNames = (exp.items || []).map((it) => it.name || "").join(" ");
      const hay = U.removeDiacritics(`${exp.title} ${exp.note || ""} ${cat.label} ${payerNames} ${itemNames}`).toLowerCase();
      return hay.includes(q);
    });

    if (ui.billSort === "oldest") {
      list.sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.createdAt || 0) - (b.createdAt || 0));
    } else if (ui.billSort === "highest") {
      list.sort((a, b) => Math.round(b.totalVND ?? C.computeExpenseTotal(b)) - Math.round(a.totalVND ?? C.computeExpenseTotal(a)) || (b.date || "").localeCompare(a.date || ""));
    } else {
      list.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0));
    }

    const totalSum = list.reduce((s, e) => s + Math.round(e.totalVND ?? C.computeExpenseTotal(e)), 0);
    return { filtered: list, totalSum };
  }

  function buildBillsSummaryBarHTML(group, filteredCount, totalSum) {
    const totalCount = (group.expenses || []).length;
    if (!totalCount) return "";
    const anyFilter = isAnyBillFilterActive();
    return `
      <div class="row-between" style="padding:6px 10px;border-radius:11px;background:var(--bg-surface-muted);margin-bottom:6px;gap:8px;">
        <span class="fs-xs text-muted">
          <strong class="money" style="color:var(--text-primary);">${filteredCount}/${totalCount} bill</strong> · Tổng <strong class="money" style="color:var(--color-primary-700);">${U.formatVND(totalSum)}</strong>
        </span>
        ${anyFilter ? `<button type="button" class="btn btn-xs btn-ghost" id="m-summary-clear-filter" style="color:var(--color-danger-600);padding:2px 6px;height:auto;font-size:0.72rem;font-weight:700;">Xóa lọc ✕</button>` : ""}
      </div>
    `;
  }

  function renderSingleExpenseCardHTML(exp, summary, memberMap, me) {
    const cat = U.getCategory(exp.category);
    const totalVND = Math.round(exp.totalVND ?? C.computeExpenseTotal(exp));
    const shares = summary.expenseShares[exp.id] || {};
    const rawPayers = (exp.payers || []).filter((p) => Number(p.amount) > 0);
    const normPayers = rawPayers.length
      ? C.allocateInteger(totalVND, rawPayers.map((p) => ({ id: p.memberId, weight: Number(p.amount) })))
      : {};

    const payerText = rawPayers.length > 1
      ? `${rawPayers.length} người trả`
      : rawPayers[0]?.memberId === C.FUND_ID
        ? "🏦 Quỹ chung"
        : (memberMap[rawPayers[0]?.memberId]?.name || "?");

    const myPaid = me ? (normPayers[me.id] || 0) : 0;
    const myShare = me ? (shares[me.id] || 0) : 0;
    const myImpact = myPaid - myShare;
    const impactHtml = myImpact > 0
      ? `<div class="m-exp-imp text-pos money">Bạn +${U.formatShortVND(myImpact)}</div>`
      : myImpact < 0
        ? `<div class="m-exp-imp text-neg money">Bạn ${U.formatShortVND(myImpact)}</div>`
        : `<div class="m-exp-imp text-muted">Không dính</div>`;

    const expanded = ui.expandedExpIds.has(exp.id);
    const hasExtras = Boolean(exp.extraPercent || exp.extraAmount || exp.discountAmount);
    const safeReceipt = isSafeImage(exp.receiptImage);

    return `
      <div class="m-swipe-wrap">
        <div class="m-swipe-bg">
          <button type="button" class="m-swipe-del-btn" data-swipe-del-exp="${exp.id}" aria-label="Xóa hóa đơn ${U.escapeHTML(exp.title)}">
            ${TRASH_SVG}
            <span>Xóa</span>
          </button>
        </div>
        <div class="m-swipe-content">
          <div class="m-exp-card" data-exp-card="${exp.id}">
        <div class="m-exp-main" data-toggle-exp="${exp.id}">
          <span class="m-exp-ico" style="background:${cat.bg};color:${cat.color};">${cat.emoji}</span>
          <div class="m-exp-body">
            <div class="m-exp-title">${U.escapeHTML(exp.title)} ${safeReceipt ? `<span title="Có ảnh hóa đơn">📷</span>` : ""}</div>
            <div class="m-exp-meta">
              <span>${U.escapeHTML(payerText)}</span>
              <span>•</span>
              <span>${U.escapeHTML(SPLIT_LABELS[exp.splitType] || "Chia đều")}</span>
              <span>•</span>
              <span>${expanded ? "Thu gọn ▴" : "Chi tiết ▾"}</span>
            </div>
          </div>
          <div class="m-exp-right">
            <div class="m-exp-amt money">${U.formatVND(totalVND)}</div>
            ${impactHtml}
          </div>
        </div>

        ${expanded ? `
          <div class="m-exp-detail">
            <div>
              <div class="breakdown-label mb-2" style="margin-bottom:4px;">Người đã trả</div>
              <div class="row-wrap" style="gap:5px;">
                ${Object.entries(normPayers).map(([pid, amt]) => {
                  const label = pid === C.FUND_ID ? "🏦 Quỹ chung" : (memberMap[pid]?.name || "?");
                  return `<span class="breakdown-chip"><strong>${U.escapeHTML(label)}</strong>: <span class="money">${U.formatVND(amt)}</span></span>`;
                }).join("")}
              </div>
            </div>

            ${exp.splitType === "itemized" && Array.isArray(exp.items) && exp.items.length ? `
              <div>
                <div class="breakdown-label" style="margin-bottom:4px;">Chi tiết món</div>
                <div class="breakdown-items">
                  ${exp.items.map((it) => {
                    const who = (it.memberIds || []).map((id) => memberMap[id]?.name || "?").join(", ");
                    return `
                      <div class="breakdown-item-row">
                        <div style="min-width:0;">
                          <div class="fw-700 truncate">${U.escapeHTML(it.name || "Món")}</div>
                          <div class="fs-xs text-muted truncate">${U.escapeHTML(who || "Cả nhóm")}</div>
                        </div>
                        <strong class="money">${U.formatVND(it.amount)}</strong>
                      </div>
                    `;
                  }).join("")}
                </div>
              </div>
            ` : ""}

            ${hasExtras ? `
              <div class="row-wrap fs-xs text-muted" style="gap:6px;">
                ${exp.extraPercent ? `<span class="badge">VAT/Phí +${exp.extraPercent}%</span>` : ""}
                ${exp.extraAmount ? `<span class="badge">Tip/Phí +${U.formatVND(exp.extraAmount)}</span>` : ""}
                ${exp.discountAmount ? `<span class="badge badge-success">Giảm −${U.formatVND(exp.discountAmount)}</span>` : ""}
              </div>
            ` : ""}

            <div>
              <div class="breakdown-label" style="margin-bottom:4px;">Phần từng người</div>
              <div class="row-wrap" style="gap:5px;">
                ${Object.entries(shares).filter(([, v]) => v > 0).map(([mid, amt]) => `
                  <span class="breakdown-chip">${U.escapeHTML(memberMap[mid]?.name || "?")}: <strong class="money">${U.formatVND(amt)}</strong></span>
                `).join("")}
              </div>
            </div>

            ${exp.note ? `<div class="fs-xs text-muted">📝 ${U.escapeHTML(exp.note)}</div>` : ""}

            ${safeReceipt ? `
              <button type="button" class="btn btn-xs btn-soft" data-view-receipt="${exp.id}" style="align-self:flex-start;">📷 Xem ảnh hóa đơn</button>
            ` : ""}

            <div class="m-exp-actions">
              <button type="button" class="btn btn-xs btn-secondary" data-edit-exp="${exp.id}">✏️ Sửa</button>
              <button type="button" class="btn btn-xs btn-secondary" data-dup-exp="${exp.id}">📄 Nhân bản</button>
              <button type="button" class="btn btn-xs btn-danger-soft" data-del-exp="${exp.id}">🗑️ Xóa</button>
            </div>
          </div>
        ` : ""}
          </div>
        </div>
      </div>
    `;
  }

  function buildExpenseListHTML(group, summary, prefiltered) {
    const memberMap = getMemberMap(group);
    const me = getMyMember(group);
    const { filtered } = prefiltered || getFilteredExpenses(group, summary);

    if (!filtered.length) {
      return `
        <div class="m-card m-empty">
          <div class="em">${group.expenses.length ? "🔎" : "🧾"}</div>
          <h3>${group.expenses.length ? "Không tìm thấy hóa đơn phù hợp" : "Chưa có hóa đơn nào"}</h3>
          <p>${group.expenses.length ? "Thử đổi từ khóa, bộ lọc hoặc chọn Tất cả." : "Chạm nút ＋ ở giữa thanh điều hướng để ghi bill đầu tiên."}</p>
          ${group.expenses.length
            ? `<button type="button" class="btn btn-secondary btn-sm" id="m-clear-filter">Xóa lọc</button>`
            : `<button type="button" class="btn btn-primary btn-sm" id="m-add-first-bill">＋ Thêm bill đầu tiên</button>`}
        </div>
      `;
    }

    if (ui.billSort === "highest") {
      return `
        <div class="m-sec-head" style="margin-top:8px;">
          <span class="m-sec-title">Sắp xếp: Cao nhất → thấp nhất</span>
          <span class="fs-xs fw-700 text-muted money">${filtered.length} bill</span>
        </div>
        ${filtered.map((exp) => renderSingleExpenseCardHTML(exp, summary, memberMap, me)).join("")}
      `;
    }

    // Group by date
    const byDate = new Map();
    for (const exp of filtered) {
      const key = exp.date || "Khác";
      if (!byDate.has(key)) byDate.set(key, []);
      byDate.get(key).push(exp);
    }

    return [...byDate.entries()].map(([date, list]) => {
      const dayTotal = list.reduce((s, e) => s + Math.round(e.totalVND ?? C.computeExpenseTotal(e)), 0);
      return `
        <div class="m-sec-head" style="margin-top:12px;">
          <span class="m-sec-title">${U.escapeHTML(U.formatDateHeading(date))}</span>
          <span class="fs-xs fw-700 text-muted money">${U.formatVND(dayTotal)}</span>
        </div>
        ${list.map((exp) => renderSingleExpenseCardHTML(exp, summary, memberMap, me)).join("")}
      `;
    }).join("");
  }

  function bindExpenseListEvents(container, group) {
    bindSwipeActions(container);
    container.querySelectorAll("[data-swipe-del-exp]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const exp = group.expenses.find((x) => x.id === btn.dataset.swipeDelExp);
        if (exp) deleteExpense(group, exp);
      });
    });
    container.querySelectorAll("[data-toggle-exp]").forEach((el) => {
      el.addEventListener("click", () => {
        const id = el.dataset.toggleExp;
        if (ui.expandedExpIds.has(id)) ui.expandedExpIds.delete(id);
        else ui.expandedExpIds.add(id);
        updateBillsListOnly(group);
      });
    });
    container.querySelectorAll("[data-edit-exp]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const exp = group.expenses.find((x) => x.id === btn.dataset.editExp);
        if (exp) openEditExpense(group, exp);
      });
    });
    container.querySelectorAll("[data-dup-exp]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const exp = group.expenses.find((x) => x.id === btn.dataset.dupExp);
        if (exp) duplicateExpense(group, exp);
      });
    });
    container.querySelectorAll("[data-del-exp]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const exp = group.expenses.find((x) => x.id === btn.dataset.delExp);
        if (exp) deleteExpense(group, exp);
      });
    });
    container.querySelectorAll("[data-view-receipt]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const exp = group.expenses.find((x) => x.id === btn.dataset.viewReceipt);
        if (exp) M.openReceiptModal(exp);
      });
    });
    container.querySelector("#m-clear-filter")?.addEventListener("click", () => {
      resetAllBillFilters();
      render();
    });
    container.querySelector("#m-add-first-bill")?.addEventListener("click", () => openNewExpense());
  }

  function syncBillsFilterToggleUI() {
    const advCount = getBillsAdvFilterCount();
    const btn = document.getElementById("m-bill-filter-toggle");
    const badge = document.getElementById("m-bill-filter-badge");
    const caret = document.getElementById("m-bill-filter-caret");
    if (btn) {
      const active = ui.billFiltersOpen || advCount > 0;
      btn.style.background = active ? "var(--color-primary-50)" : "var(--bg-surface)";
      btn.style.borderColor = active ? "var(--color-primary-400)" : "var(--border-subtle)";
      btn.style.color = active ? "var(--color-primary-700)" : "var(--text-primary)";
    }
    if (badge) {
      badge.textContent = advCount > 0 ? String(advCount) : "";
      badge.style.display = advCount > 0 ? "inline-flex" : "none";
    }
    if (caret) {
      caret.textContent = ui.billFiltersOpen ? "▴" : "▾";
    }
  }

  function updateBillsListOnly(group) {
    const summary = C.computeGroupSummary(group);
    const res = getFilteredExpenses(group, summary);

    const summaryBar = document.getElementById("m-bill-summary-bar");
    if (summaryBar) {
      summaryBar.innerHTML = buildBillsSummaryBarHTML(group, res.filtered.length, res.totalSum);
      summaryBar.querySelector("#m-summary-clear-filter")?.addEventListener("click", () => {
        resetAllBillFilters();
        render();
      });
    }

    syncBillsFilterToggleUI();

    const box = document.getElementById("m-exp-list-container");
    if (!box) return;
    box.innerHTML = buildExpenseListHTML(group, summary, res);
    bindExpenseListEvents(box, group);
  }

  function renderBills(body) {
    const group = getActiveGroup();
    if (!group) {
      body.innerHTML = renderNoGroupState();
      bindNoGroupState(body);
      return;
    }
    if (ui.billPayer !== "all" && ui.billPayer !== C.FUND_ID && !group.members.some((m) => m.id === ui.billPayer)) {
      ui.billPayer = "all";
    }
    const summary = C.computeGroupSummary(group);
    const res = getFilteredExpenses(group, summary);
    const advCount = getBillsAdvFilterCount();
    const hasFundUsed = group.fundEnabled || (group.expenses || []).some((e) => (e.payers || []).some((p) => p.memberId === C.FUND_ID));
    const pct = group.budget > 0 ? Math.min(100, Math.round((summary.totalSpent / group.budget) * 100)) : 0;
    const barClass = group.budget > 0 && summary.totalSpent > group.budget ? "danger" : pct >= 75 ? "warn" : "";

    body.innerHTML = `
      ${renderGroupStrip()}

      <div class="m-card mb-3" style="margin-bottom:12px;">
        <div class="row-between">
          <div style="min-width:0;">
            <div class="fs-xs text-muted">Tổng chi tiêu nhóm</div>
            <div class="fw-800 money" style="font-size:1.35rem;color:var(--color-primary-700);">${U.formatVND(summary.totalSpent)}</div>
            <div class="fs-xs text-muted">${group.expenses.length} bill · TB <strong class="money">${U.formatShortVND(summary.totalSpent / Math.max(1, group.members.length))}</strong>/người</div>
          </div>
          <div class="row" style="gap:6px;">
            <button type="button" class="m-icon-btn" id="m-bills-share" title="Chia sẻ / Báo cáo Zalo">📤</button>
            <button type="button" class="m-icon-btn" id="m-bills-settings" title="Cài đặt nhóm">⚙️</button>
          </div>
        </div>
        ${group.budget > 0 ? `
          <div class="mt-2">
            <div class="row-between fs-xs text-muted" style="margin-bottom:4px;">
              <span>Ngân sách ${U.formatVND(group.budget)}</span>
              <strong class="money">${Math.round((summary.totalSpent / group.budget) * 100)}%</strong>
            </div>
            <div class="budget-bar"><div class="budget-bar-fill ${barClass}" style="width:${pct}%;"></div></div>
          </div>
        ` : ""}
      </div>

      <div class="row" style="gap:8px;margin-bottom:8px;">
        <input type="search" class="input flex-1" id="m-bill-search" placeholder="🔎 Tìm tên bill, món ăn, người trả..." value="${U.escapeHTML(ui.search)}" style="height:40px;border-radius:14px;font-size:0.84rem;min-width:0;" />
        <button type="button" id="m-bill-filter-toggle" style="height:40px;padding:0 11px;border-radius:14px;border:1px solid ${ui.billFiltersOpen || advCount > 0 ? "var(--color-primary-400)" : "var(--border-subtle)"};background:${ui.billFiltersOpen || advCount > 0 ? "var(--color-primary-50)" : "var(--bg-surface)"};color:${ui.billFiltersOpen || advCount > 0 ? "var(--color-primary-700)" : "var(--text-primary)"};display:inline-flex;align-items:center;gap:5px;font-size:0.78rem;font-weight:700;white-space:nowrap;flex-shrink:0;">
          <span>Bộ lọc</span>
          <span id="m-bill-filter-badge" style="display:${advCount > 0 ? "inline-flex" : "none"};align-items:center;justify-content:center;min-width:17px;height:17px;padding:0 5px;border-radius:999px;background:var(--color-primary-700);color:#fff;font-size:0.65rem;font-weight:800;">${advCount || ""}</span>
          <span id="m-bill-filter-caret">${ui.billFiltersOpen ? "▴" : "▾"}</span>
        </button>
      </div>

      <div id="m-bill-filter-panel" class="m-card" style="display:${ui.billFiltersOpen ? "flex" : "none"};flex-direction:column;gap:10px;padding:12px;margin-bottom:10px;border-radius:16px;">
        <div class="grid grid-2" style="gap:8px;">
          <div style="min-width:0;">
            <label for="m-bf-payer" class="fs-xs text-muted" style="display:block;font-weight:700;margin-bottom:3px;">Người trả</label>
            <select class="select" id="m-bf-payer" style="height:36px;font-size:0.78rem;padding:0 8px;border-radius:10px;">
              <option value="all"${ui.billPayer === "all" ? " selected" : ""}>Tất cả người trả</option>
              ${hasFundUsed ? `<option value="${C.FUND_ID}"${ui.billPayer === C.FUND_ID ? " selected" : ""}>🏦 Quỹ chung</option>` : ""}
              ${group.members.map((m) => `<option value="${m.id}"${ui.billPayer === m.id ? " selected" : ""}>${U.escapeHTML(m.name)}</option>`).join("")}
            </select>
          </div>
          <div style="min-width:0;">
            <label for="m-bf-split" class="fs-xs text-muted" style="display:block;font-weight:700;margin-bottom:3px;">Kiểu chia</label>
            <select class="select" id="m-bf-split" style="height:36px;font-size:0.78rem;padding:0 8px;border-radius:10px;">
              <option value="all"${ui.billSplit === "all" ? " selected" : ""}>Tất cả kiểu chia</option>
              ${Object.entries(SPLIT_LABELS).map(([k, lbl]) => `<option value="${k}"${ui.billSplit === k ? " selected" : ""}>${U.escapeHTML(lbl)}</option>`).join("")}
            </select>
          </div>
          <div style="min-width:0;">
            <label for="m-bf-date" class="fs-xs text-muted" style="display:block;font-weight:700;margin-bottom:3px;">Thời gian</label>
            <select class="select" id="m-bf-date" style="height:36px;font-size:0.78rem;padding:0 8px;border-radius:10px;">
              <option value="all"${ui.billDate === "all" ? " selected" : ""}>Tất cả thời gian</option>
              <option value="today"${ui.billDate === "today" ? " selected" : ""}>Hôm nay</option>
              <option value="7d"${ui.billDate === "7d" ? " selected" : ""}>7 ngày qua</option>
              <option value="month"${ui.billDate === "month" ? " selected" : ""}>Tháng này</option>
            </select>
          </div>
          <div style="min-width:0;">
            <label for="m-bf-sort" class="fs-xs text-muted" style="display:block;font-weight:700;margin-bottom:3px;">Sắp xếp</label>
            <select class="select" id="m-bf-sort" style="height:36px;font-size:0.78rem;padding:0 8px;border-radius:10px;">
              <option value="newest"${ui.billSort === "newest" ? " selected" : ""}>Mới nhất</option>
              <option value="oldest"${ui.billSort === "oldest" ? " selected" : ""}>Cũ nhất</option>
              <option value="highest"${ui.billSort === "highest" ? " selected" : ""}>Cao nhất</option>
            </select>
          </div>
        </div>
        <div class="row-wrap" style="gap:6px;">
          <button type="button" class="m-pill ${ui.billMineOnly ? "active" : ""}" id="m-bf-mine">👤 Liên quan tôi</button>
          <button type="button" class="m-pill ${ui.billReceiptOnly ? "active" : ""}" id="m-bf-receipt">📷 Có ảnh bill</button>
          <button type="button" class="m-pill ${ui.billHighOnly ? "active" : ""}" id="m-bf-high">💰 ≥ 500k</button>
        </div>
      </div>

      <div class="m-filter-row" id="m-cat-pills">
        <button type="button" class="m-pill ${ui.catFilter === "all" ? "active" : ""}" data-cat="all">Tất cả</button>
        ${U.CATEGORIES.map((c) => `
          <button type="button" class="m-pill ${ui.catFilter === c.id ? "active" : ""}" data-cat="${c.id}">${c.emoji} ${U.escapeHTML(c.label)}</button>
        `).join("")}
      </div>

      <div id="m-bill-summary-bar">${buildBillsSummaryBarHTML(group, res.filtered.length, res.totalSum)}</div>
      <div id="m-exp-list-container">${buildExpenseListHTML(group, summary, res)}</div>
    `;

    bindGroupStrip(body);
    body.querySelector("#m-bills-settings")?.addEventListener("click", () => openEditGroup(group));
    body.querySelector("#m-bills-share")?.addEventListener("click", () => {
      M.openShareModal(group, C.computeGroupSummary(group), state.debtMode !== "direct");
    });

    body.querySelector("#m-bill-filter-toggle")?.addEventListener("click", () => {
      ui.billFiltersOpen = !ui.billFiltersOpen;
      const panel = body.querySelector("#m-bill-filter-panel");
      if (panel) panel.style.display = ui.billFiltersOpen ? "flex" : "none";
      syncBillsFilterToggleUI();
    });

    body.querySelector("#m-bf-payer")?.addEventListener("change", (e) => {
      ui.billPayer = e.target.value;
      updateBillsListOnly(group);
    });
    body.querySelector("#m-bf-split")?.addEventListener("change", (e) => {
      ui.billSplit = e.target.value;
      updateBillsListOnly(group);
    });
    body.querySelector("#m-bf-date")?.addEventListener("change", (e) => {
      ui.billDate = e.target.value;
      updateBillsListOnly(group);
    });
    body.querySelector("#m-bf-sort")?.addEventListener("change", (e) => {
      ui.billSort = e.target.value;
      updateBillsListOnly(group);
    });

    body.querySelector("#m-bf-mine")?.addEventListener("click", (e) => {
      ui.billMineOnly = !ui.billMineOnly;
      e.currentTarget.classList.toggle("active", ui.billMineOnly);
      updateBillsListOnly(group);
    });
    body.querySelector("#m-bf-receipt")?.addEventListener("click", (e) => {
      ui.billReceiptOnly = !ui.billReceiptOnly;
      e.currentTarget.classList.toggle("active", ui.billReceiptOnly);
      updateBillsListOnly(group);
    });
    body.querySelector("#m-bf-high")?.addEventListener("click", (e) => {
      ui.billHighOnly = !ui.billHighOnly;
      e.currentTarget.classList.toggle("active", ui.billHighOnly);
      updateBillsListOnly(group);
    });

    const searchInput = body.querySelector("#m-bill-search");
    searchInput?.addEventListener("input", (e) => {
      ui.search = e.target.value;
      updateBillsListOnly(group);
    });

    body.querySelectorAll("[data-cat]").forEach((pill) => {
      pill.addEventListener("click", () => {
        ui.catFilter = pill.dataset.cat;
        body.querySelectorAll("[data-cat]").forEach((p) => p.classList.toggle("active", p === pill));
        updateBillsListOnly(group);
      });
    });

    body.querySelector("#m-summary-clear-filter")?.addEventListener("click", () => {
      resetAllBillFilters();
      render();
    });

    bindExpenseListEvents(body.querySelector("#m-exp-list-container"), group);
  }

  /* ------------------------------------------------------------------------
     TAB 3: DEBTS (Công nợ)
     ------------------------------------------------------------------------ */
  function renderDebts(body) {
    const group = getActiveGroup();
    if (!group) {
      body.innerHTML = renderNoGroupState();
      bindNoGroupState(body);
      return;
    }

    const summary = C.computeGroupSummary(group);
    const memberMap = getMemberMap(group);
    const me = getMyMember(group);
    const useSimplified = state.debtMode !== "direct";
    const activeDebts = useSimplified ? summary.simplifiedDebts : summary.directDebts;

    // Detect creditors missing bank info
    const creditorIds = [...new Set(activeDebts.map((d) => d.to))];
    const missingBankMembers = creditorIds
      .map((id) => memberMap[id])
      .filter((m) => m && (!m.bankCode || !m.accountNo));

    const maxAbsBal = Math.max(1, ...group.members.map((m) => Math.abs(summary.balances[m.id] || 0)));
    const directCount = summary.directDebts.length;
    const simpCount = summary.simplifiedDebts.length;
    const settlements = [...(group.settlements || [])].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    if (ui.debtMember !== "all" && !group.members.some((m) => m.id === ui.debtMember)) {
      ui.debtMember = "all";
    }
    const debtFilterPills = [
      { id: "all", label: "Tất cả" },
      { id: "mine", label: "Liên quan tôi" },
      { id: "pay", label: "Tôi cần trả" },
      { id: "receive", label: "Tôi nhận lại" },
    ];
    const filteredDebts = activeDebts
      .map((d, origIdx) => ({ d, origIdx }))
      .filter(({ d }) => {
        if (ui.debtFilter === "mine" && !(me && (d.from === me.id || d.to === me.id))) return false;
        if (ui.debtFilter === "pay" && !(me && d.from === me.id)) return false;
        if (ui.debtFilter === "receive" && !(me && d.to === me.id)) return false;
        if (group.members.length >= 3 && ui.debtMember !== "all" && d.from !== ui.debtMember && d.to !== ui.debtMember) return false;
        return true;
      });
    const isDebtFiltered = ui.debtFilter !== "all" || (group.members.length >= 3 && ui.debtMember !== "all");

    const showSettleFilter = settlements.length >= 2;
    const settleMethodPills = [
      { id: "all", label: "Tất cả" },
      { id: "VietQR", label: "VietQR" },
      { id: "Tiền mặt", label: "Tiền mặt" },
      { id: "MoMo / ZaloPay", label: "MoMo / ZaloPay" },
    ];
    const filteredSettlements = showSettleFilter
      ? settlements.filter((st) => matchesSettlementMethod(st, ui.settleMethod))
      : settlements;

    body.innerHTML = `
      ${renderGroupStrip()}

      ${missingBankMembers.length ? `
        <div class="m-warn-banner">
          <div style="min-width:0;">
            <strong>⚠️ Thiếu STK VietQR:</strong> ${missingBankMembers.map((m) => U.escapeHTML(m.name)).join(", ")} chưa lưu ngân hàng.
          </div>
          <button type="button" class="btn btn-xs btn-secondary" data-fix-bank="${missingBankMembers[0].id}" style="flex-shrink:0;">＋ Thêm STK</button>
        </div>
      ` : ""}

      <div class="m-card mb-3" style="margin-bottom:12px;">
        <div class="row-between" style="margin-bottom:10px;gap:8px;flex-wrap:wrap;">
          <div>
            <div class="fw-800 fs-sm">
              ${useSimplified
                ? (directCount > simpCount ? `🧠 Đã rút gọn ${directCount} → ${simpCount} giao dịch` : `🧠 Tối ưu: ${simpCount} giao dịch`)
                : `🔀 Trực tiếp: ${directCount} giao dịch`}
            </div>
            <div class="fs-xs text-muted">Không lệch dù chỉ 1 đồng</div>
          </div>
          <div class="segmented">
            <button type="button" data-debt-mode="simplified" class="${useSimplified ? "active" : ""}">Tối ưu</button>
            <button type="button" data-debt-mode="direct" class="${!useSimplified ? "active" : ""}">Trực tiếp</button>
          </div>
        </div>
        <div class="fs-xs text-muted" style="margin:-2px 0 10px;line-height:1.45;">
          <strong>Tối ưu:</strong> gộp nợ chéo, ít lần chuyển nhất · <strong>Trực tiếp:</strong> tính riêng từng bill. <em>(Tổng tiền mỗi người không đổi.)</em><br />
          <span style="opacity:0.9;">VD: A nợ B 100k, B nợ C 100k → <strong>Tối ưu:</strong> A trả thẳng C 100k (1 lần) · <strong>Trực tiếp:</strong> A→B, B→C (2 lần).</span>
        </div>
        <div class="divider"></div>
        <div class="row-between mt-2" style="padding-top:4px;">
          <div>
            <div class="fs-sm fw-700">Làm tròn 1.000đ</div>
            <div class="fs-xs text-muted">Hiển thị số tiền chẵn dễ chuyển khoản</div>
          </div>
          <button type="button" class="m-switch ${ui.round1k ? "on" : ""}" id="m-round-toggle" role="switch" aria-checked="${ui.round1k}" aria-label="Làm tròn 1.000đ"></button>
        </div>
      </div>

      ${activeDebts.length === 0 ? `
        <div class="m-card m-empty">
          <div class="em">🎉</div>
          <h3>Nhóm đã chốt sổ sạch sẽ!</h3>
          <p>Không còn khoản công nợ nào chưa thanh toán trong nhóm "${U.escapeHTML(group.name)}".</p>
          <button type="button" class="btn btn-soft btn-sm" id="m-debt-share">📤 Gửi tổng kết lên Zalo</button>
        </div>
      ` : `
        <div class="m-sec-head">
          <h2 class="m-sec-title">Cần chuyển khoản (${isDebtFiltered ? `${filteredDebts.length}/${activeDebts.length}` : activeDebts.length})</h2>
          <button type="button" class="m-sec-link" id="m-debt-share">📤 Tổng kết nhóm</button>
        </div>
        <button type="button" class="btn btn-primary btn-block btn-sm mb-2" id="m-debt-remind-all">📢 Nhắc nợ tất cả (${activeDebts.length} khoản · kèm VietQR)</button>
        <div class="m-filter-row" id="m-debt-filter-pills">
          ${debtFilterPills.map((p) => `
            <button type="button" class="m-pill ${ui.debtFilter === p.id ? "active" : ""}" data-debt-filter="${p.id}">${p.label}</button>
          `).join("")}
        </div>
        ${group.members.length >= 3 ? `
          <div style="margin-bottom:10px;">
            <select class="select" id="m-debt-member" aria-label="Lọc công nợ theo thành viên" style="height:36px;font-size:0.8rem;padding:0 10px;border-radius:12px;">
              <option value="all"${ui.debtMember === "all" ? " selected" : ""}>👥 Tất cả thành viên</option>
              ${group.members.map((m) => `<option value="${m.id}"${ui.debtMember === m.id ? " selected" : ""}>Liên quan đến: ${U.escapeHTML(m.name)}</option>`).join("")}
            </select>
          </div>
        ` : ""}
        ${filteredDebts.length === 0 ? `
          <div class="m-card m-empty" style="padding:18px 14px;margin-bottom:10px;">
            <div class="em">🔎</div>
            <h3>Không có khoản nợ khớp bộ lọc</h3>
            <p>Thử đổi chế độ lọc hoặc chọn tất cả thành viên.</p>
            <button type="button" class="btn btn-secondary btn-sm" id="m-debt-clear-filter">Xóa lọc</button>
          </div>
        ` : filteredDebts.map(({ d, origIdx }) => {
          const fromM = memberMap[d.from];
          const toM = memberMap[d.to];
          if (!fromM || !toM) return "";
          const isMine = me && (d.from === me.id || d.to === me.id);
          const origAmt = Math.round(d.amount);
          const shownAmt = ui.round1k ? C.roundNearest(origAmt, 1000) : origAmt;
          const bank = toM.bankCode ? U.getBank(toM.bankCode) : null;
          const hasBank = Boolean(toM.bankCode && toM.accountNo);
          const existingPending = (group.settlements || []).find((st) => st.status === "pending_confirm" && st.from === d.from && st.to === d.to);

          return `
            <div class="m-debt-card ${isMine ? "mine" : ""}">
              <div class="row-between" style="align-items:flex-start;">
                <div style="min-width:0;flex:1;">
                  <div class="row" style="gap:7px;flex-wrap:wrap;">
                    ${U.renderAvatarHTML(fromM, { sizeClass: "avatar-sm", extraStyle: "border:none;" })}
                    <strong class="fs-sm">${U.escapeHTML(fromM.name)}</strong>
                    <span class="text-muted fw-800">→</span>
                    ${U.renderAvatarHTML(toM, { sizeClass: "avatar-sm", extraStyle: "border:none;" })}
                    <strong class="fs-sm">${U.escapeHTML(toM.name)}</strong>
                  </div>
                  <div class="fs-xs text-muted mt-1"><strong>${U.escapeHTML(fromM.name)}</strong> (người nợ) phải trả <strong>${U.escapeHTML(toM.name)}</strong> (người nhận)</div>
                </div>
                <div style="text-align:right;flex-shrink:0;">
                  <div class="fw-800 money text-neg" style="font-size:1.05rem;">${U.formatVND(shownAmt)}</div>
                  ${ui.round1k && shownAmt !== origAmt ? `<div class="fs-xs text-muted money">(Làm tròn từ ${U.formatVND(origAmt)})</div>` : ""}
                </div>
              </div>
              <div class="row-wrap" style="gap:6px;">
                ${hasBank
                  ? `<span class="badge badge-info">🏦 ${U.escapeHTML(bank?.name || toM.bankCode)} · ${U.escapeHTML(toM.accountNo)}</span>`
                  : `<button type="button" class="badge badge-warning" data-fix-bank="${toM.id}" style="cursor:pointer;">＋ Thêm STK của ${U.escapeHTML(toM.name)}</button>`}
                ${isMine ? `<span class="badge badge-primary">${d.from === me.id ? "Bạn cần trả" : "Bạn nhận lại"}</span>` : ""}
              </div>
              <div class="m-debt-btns" style="align-items:center;">
                ${existingPending
                  ? `<span class="badge badge-warning" style="padding:6px 10px;font-size:0.74rem;flex-shrink:0;" title="Đã đẩy thông báo 1 lần cho ${U.escapeHTML(toM.name)} — đang chờ xác nhận">⏳ Đã báo (chờ duyệt)</span>`
                  : `<label class="row" style="gap:6px;cursor:pointer;padding:6px 10px;border-radius:10px;border:1px solid var(--border-default);background:var(--bg-surface);font-size:0.78rem;font-weight:700;user-select:none;flex-shrink:0;">
                      <input type="checkbox" data-quick-paid-idx="${origIdx}" style="width:16px;height:16px;accent-color:#16a34a;cursor:pointer;margin:0;" />
                      <span>Báo đã trả</span>
                    </label>`}
                <button type="button" class="btn btn-sm btn-secondary" data-remind-idx="${origIdx}">💬 Nhắc 1-1</button>
                <button type="button" class="btn btn-sm btn-primary" data-settle-idx="${origIdx}">💸 VietQR</button>
              </div>
            </div>
          `;
        }).join("")}
      `}

      <div class="m-sec-head">
        <h2 class="m-sec-title">Cân đối thành viên</h2>
      </div>
      <div class="m-card">
        ${group.members.map((m) => {
          const bal = Math.round(summary.balances[m.id] || 0);
          const wPct = Math.min(50, Math.round((Math.abs(bal) / maxAbsBal) * 50));
          return `
            <div style="padding:9px 0;border-bottom:1px solid var(--border-subtle);" class="m-bal-item">
              <div class="row-between" style="margin-bottom:6px;">
                <div class="row" style="gap:8px;">
                  ${U.renderAvatarHTML(m, { sizeClass: "avatar-sm", extraStyle: "border:none;" })}
                  <strong class="fs-sm">${U.escapeHTML(m.name)}</strong>
                </div>
                <strong class="money fs-sm ${bal > 0 ? "text-pos" : bal < 0 ? "text-neg" : "text-muted"}">${bal === 0 ? "0đ ✓" : U.formatVND(bal, { plus: true })}</strong>
              </div>
              <div class="balance-bar-track">
                <div class="balance-bar-center"></div>
                ${bal !== 0 ? `<div class="balance-bar-seg ${bal > 0 ? "pos" : "neg"}" style="width:${wPct}%;"></div>` : ""}
              </div>
            </div>
          `;
        }).join("")}
      </div>

      <div class="m-sec-head" id="m-settlements-sec">
        <h2 class="m-sec-title">Lịch sử đã thanh toán (${showSettleFilter && ui.settleMethod !== "all" ? `${filteredSettlements.length}/${settlements.length}` : settlements.length})</h2>
      </div>
      ${showSettleFilter ? `
        <div class="m-filter-row" id="m-settle-method-pills">
          ${settleMethodPills.map((p) => `
            <button type="button" class="m-pill ${ui.settleMethod === p.id ? "active" : ""}" data-settle-method="${U.escapeHTML(p.id)}">${U.escapeHTML(p.label)}</button>
          `).join("")}
        </div>
      ` : ""}
      ${settlements.length === 0 ? `
        <div class="m-card fs-xs text-muted" style="text-align:center;">Chưa có khoản thanh toán nào được xác nhận.</div>
      ` : filteredSettlements.length === 0 ? `
        <div class="m-card" style="text-align:center;padding:16px 14px;">
          <div class="fs-xs text-muted mb-2">Không có giao dịch nào với phương thức "${U.escapeHTML(ui.settleMethod)}".</div>
          <button type="button" class="btn btn-xs btn-secondary" id="m-settle-clear-filter">Xóa lọc</button>
        </div>
      ` : `
        <div class="m-card" style="padding:4px 14px;">
          ${filteredSettlements.map((st, idx) => {
            const fm = memberMap[st.from]?.name || "?";
            const tm = memberMap[st.to]?.name || "?";
            const isLast = idx === filteredSettlements.length - 1;
            const isPending = st.status === "pending_confirm";
            return `
              <div class="row-between" style="padding:10px 0;${isLast ? "" : "border-bottom:1px solid var(--border-subtle);"}gap:8px;flex-wrap:wrap;${isPending ? "background:rgba(245,158,11,0.08);margin:0 -6px;padding:10px 6px;border-radius:10px;" : ""}">
                <div class="row" style="gap:9px;min-width:0;flex:1;align-items:flex-start;">
                  ${isPending
                    ? `<span title="Chờ chủ nợ xác nhận" style="font-size:1.05rem;flex-shrink:0;margin-top:1px;">⏳</span>`
                    : `<span title="Đã xác nhận thanh toán" aria-label="Đã thanh toán" style="display:inline-flex;align-items:center;justify-content:center;width:19px;height:19px;border-radius:5px;background:#16a34a;color:#fff;font-size:0.78rem;font-weight:900;flex-shrink:0;margin-top:1px;user-select:none;">✓</span>`}
                  <div style="min-width:0;flex:1;">
                    <div class="fs-sm fw-700">${U.escapeHTML(fm)} <span class="text-muted fw-600">${isPending ? "báo đã trả" : "đã trả"}</span> ${U.escapeHTML(tm)}</div>
                    <div class="fs-xs text-muted">${U.escapeHTML(U.formatDate(st.date))} · ${U.escapeHTML(st.method || "Chuyển khoản")}${st.note ? ` · ${U.escapeHTML(st.note)}` : ""}</div>
                    ${isPending ? `<div class="fs-xs fw-700 mt-1" style="color:var(--color-warning-600,#d97706);">Chờ ${U.escapeHTML(tm)} xác nhận đã nhận tiền</div>` : ""}
                  </div>
                </div>
                <div class="row" style="gap:6px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;">
                  <strong class="money ${isPending ? "text-warn" : "text-pos"} fs-sm">${U.formatVND(st.amount)}</strong>
                  ${isPending ? `<button type="button" class="btn btn-xs btn-primary" data-confirm-recv-st="${st.id}">✅ Xác nhận đã nhận</button>` : ""}
                </div>
              </div>
            `;
          }).join("")}
        </div>
      `}
    `;

    // Remove bottom border on last balance row
    const balItems = body.querySelectorAll(".m-bal-item");
    if (balItems.length) balItems[balItems.length - 1].style.borderBottom = "none";

    bindGroupStrip(body);

    body.querySelectorAll("[data-debt-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.debtFilter = btn.dataset.debtFilter;
        render();
      });
    });
    body.querySelector("#m-debt-member")?.addEventListener("change", (e) => {
      ui.debtMember = e.target.value;
      render();
    });
    body.querySelector("#m-debt-clear-filter")?.addEventListener("click", () => {
      ui.debtFilter = "all";
      ui.debtMember = "all";
      render();
    });
    body.querySelectorAll("[data-settle-method]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.settleMethod = btn.dataset.settleMethod;
        render();
      });
    });
    body.querySelector("#m-settle-clear-filter")?.addEventListener("click", () => {
      ui.settleMethod = "all";
      render();
    });

    body.querySelectorAll("[data-debt-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.debtMode = btn.dataset.debtMode;
        persist();
        render();
      });
    });

    body.querySelector("#m-round-toggle")?.addEventListener("click", () => {
      ui.round1k = !ui.round1k;
      render();
    });

    body.querySelectorAll("[data-fix-bank]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mem = memberMap[btn.dataset.fixBank];
        if (mem) openEditMemberBank(group, mem);
      });
    });

    body.querySelector("#m-debt-share")?.addEventListener("click", () => {
      M.openShareModal(group, summary, useSimplified);
    });

    body.querySelector("#m-debt-remind-all")?.addEventListener("click", () => {
      M.openGroupReminderModal(group, activeDebts, {
        initialTone: "friendly",
        round1k: ui.round1k,
        useSimplified,
      });
    });

    body.querySelectorAll("[data-remind-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const d = activeDebts[Number(btn.dataset.remindIdx)];
        if (!d) return;
        const origAmt = Math.round(d.amount);
        const shownAmt = ui.round1k ? C.roundNearest(origAmt, 1000) : origAmt;
        M.openDebtReminderModal(group, { ...d, originalAmount: origAmt }, shownAmt, "friendly");
      });
    });

    body.querySelectorAll("[data-settle-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const d = activeDebts[Number(btn.dataset.settleIdx)];
        if (!d) return;
        const origAmt = Math.round(d.amount);
        const shownAmt = ui.round1k ? C.roundNearest(origAmt, 1000) : origAmt;
        M.openSettleModal(
          group,
          { ...d, amount: shownAmt, originalAmount: origAmt },
          (settlement) => {
            S.snapshot(state);
            if (!group.settlements) group.settlements = [];
            group.settlements.unshift(settlement);
            const fm = memberMap[settlement.from]?.name || "?";
            const tm = memberMap[settlement.to]?.name || "?";
            S.logActivity(group, "✅", `${fm} thanh toán ${U.formatVND(settlement.amount)} cho ${tm} (${settlement.method})`);
            persist();
            render();
            toast(`Đã ghi nhận ${fm} trả ${tm} ${U.formatVND(settlement.amount)}!`);
          },
          (payee) => openEditMemberBank(group, payee)
        );
      });
    });

    body.querySelectorAll("[data-quick-paid-idx]").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (!cb.checked) return;
        const d = activeDebts[Number(cb.dataset.quickPaidIdx)];
        if (!d) return;
        const existingPending = (group.settlements || []).find((st) => st.status === "pending_confirm" && st.from === d.from && st.to === d.to);
        if (existingPending) {
          cb.checked = false;
          toast("Đã gửi thông báo 1 lần rồi — đang chờ chủ nợ xác nhận.");
          return;
        }
        const origAmt = Math.round(d.amount);
        const shownAmt = ui.round1k ? C.roundNearest(origAmt, 1000) : origAmt;
        const fm = memberMap[d.from]?.name || "?";
        const tm = memberMap[d.to]?.name || "?";
        cb.checked = false;
        M.openIdentityConfirmPopup({
          title: `Bạn có phải là ${fm}?`,
          message: `Nếu đúng, thông báo đã trả <strong>${U.escapeHTML(U.formatVND(shownAmt))}</strong> sẽ được gửi tới <strong>${U.escapeHTML(tm)}</strong> để xác nhận.`,
          confirmLabel: `Đúng, tôi là ${fm}`,
          onConfirm: () => {
            S.snapshot(state);
            if (!group.settlements) group.settlements = [];
            group.settlements.unshift({
              id: U.uid("st"),
              from: d.from,
              to: d.to,
              amount: shownAmt,
              method: "VietQR",
              date: U.todayISO(),
              status: "pending_confirm",
              note: "Đã gửi thông báo 1 lần — chờ chủ nợ xác nhận",
              notifiedAt: Date.now(),
              notifiedCount: 1,
              createdAt: Date.now(),
            });
            S.logActivity(group, "⏳", `${fm} báo đã trả ${U.formatVND(shownAmt)} cho ${tm} (chờ xác nhận)`);
            persist();
            const rCode = window.BillCloud?.getRoomCode?.(group.id);
            if (rCode) {
              window.BillCloud.sendRoomPush?.({
                roomCode: rCode,
                title: `💸 ${fm} báo đã trả nợ!`,
                body: `[${group.name}] ${fm} báo đã trả ${U.formatVND(shownAmt)} cho ${tm}. Chạm để xác nhận đã nhận.`,
                tag: `${group.id}:paid:${d.from}:${d.to}`,
              });
            }
            render();
            toast(`⏳ Đã gửi thông báo 1 lần cho ${tm} — chờ xác nhận!`, { onUndo: undoLastAction });
          },
        });
      });
    });

    body.querySelectorAll("[data-confirm-recv-st]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const st = (group.settlements || []).find((x) => x.id === btn.dataset.confirmRecvSt);
        if (!st) return;
        const fm = memberMap[st.from]?.name || "?";
        const tm = memberMap[st.to]?.name || "?";
        M.openIdentityConfirmPopup({
          title: `Bạn có đúng là ${tm}?`,
          message: `Xác nhận bạn là <strong>${U.escapeHTML(tm)}</strong> và đã nhận đủ <strong>${U.escapeHTML(U.formatVND(st.amount))}</strong> từ <strong>${U.escapeHTML(fm)}</strong>? Khoản nợ này sẽ được xóa ngay.`,
          confirmLabel: `Đúng, tôi là ${tm}`,
          onConfirm: () => {
            S.snapshot(state);
            st.status = "confirmed";
            st.note = "Chủ nợ đã xác nhận đã nhận tiền";
            st.confirmedAt = Date.now();
            S.logActivity(group, "✅", `${tm} đã xác nhận nhận ${U.formatVND(st.amount)} từ ${fm}`);
            persist();
            const rCode = window.BillCloud?.getRoomCode?.(group.id);
            if (rCode) {
              window.BillCloud.sendRoomPush?.({
                roomCode: rCode,
                title: `✅ ${tm} đã xác nhận nhận tiền!`,
                body: `[${group.name}] Đã xác nhận ${fm} trả ${U.formatVND(st.amount)} cho ${tm} — công nợ đã được xóa.`,
                tag: `${group.id}:confirmed:${st.id}`,
              });
            }
            render();
            toast(`✅ Đã xác nhận nhận tiền — đã xóa nợ ${fm} → ${tm}!`, { onUndo: undoLastAction });
          },
        });
      });
    });

    body.querySelectorAll("[data-toggle-unpaid-st]").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (cb.checked) return;
        const st = (group.settlements || []).find((x) => x.id === cb.dataset.toggleUnpaidSt);
        if (!st) return;
        const fm = memberMap[st.from]?.name || "?";
        const tm = memberMap[st.to]?.name || "?";
        S.snapshot(state);
        group.settlements = group.settlements.filter((x) => x.id !== st.id);
        S.logActivity(group, "↩️", `Bỏ tích đã trả: ${fm} → ${tm} (${U.formatVND(st.amount)})`);
        persist();
        render();
        toast(`Đã hoàn lại nợ ${fm} → ${tm} (${U.formatVND(st.amount)})`, { onUndo: undoLastAction });
      });
    });

    body.querySelectorAll("[data-edit-settle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const st = (group.settlements || []).find((x) => x.id === btn.dataset.editSettle);
        if (!st) return;
        M.openEditSettlementModal(group, st, (updated) => {
          S.snapshot(state);
          const idx = (group.settlements || []).findIndex((x) => x.id === updated.id);
          if (idx >= 0) group.settlements[idx] = updated;
          const fm = memberMap[updated.from]?.name || "?";
          const tm = memberMap[updated.to]?.name || "?";
          S.logActivity(group, "✏️", `Sửa thanh toán: ${fm} → ${tm} (${U.formatVND(updated.amount)})`);
          persist();
          render();
          toast("Đã cập nhật khoản thanh toán!");
        });
      });
    });

    body.querySelectorAll("[data-del-settle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const st = (group.settlements || []).find((x) => x.id === btn.dataset.delSettle);
        if (!st) return;
        S.snapshot(state);
        group.settlements = group.settlements.filter((x) => x.id !== st.id);
        S.logActivity(group, "↩️", `Hủy khoản thanh toán ${U.formatVND(st.amount)}`);
        persist();
        render();
        toast("Đã xóa khoản thanh toán.", { onUndo: undoLastAction });
      });
    });
  }

  /* ------------------------------------------------------------------------
     TAB 4: MORE HUB & SUB-VIEWS
     ------------------------------------------------------------------------ */
  function backBtnHtml() {
    return `<button type="button" class="m-subview-back" id="m-back-to-hub">← Quay lại menu Thêm</button>`;
  }

  function bindBackBtn(body) {
    body.querySelector("#m-back-to-hub")?.addEventListener("click", () => {
      ui.subview = null;
      render();
      document.getElementById("m-body")?.scrollTo({ top: 0, behavior: "auto" });
    });
  }

  function renderMoreHub(body) {
    const group = getActiveGroup();
    const isDark = state.theme === "dark";

    body.innerHTML = `
      <div class="m-sec-title" style="margin:2px 4px 8px;">Công cụ nhóm ${group ? `· ${U.escapeHTML(group.name)}` : ""}</div>
      <div class="m-card" style="padding:0;overflow:hidden;margin-bottom:14px;">
        ${group ? `
        <button type="button" class="m-menu-item" id="m-act-edit-group">
          <span class="m-menu-ico" style="background:var(--color-primary-50);">✏️</span>
          <div class="m-menu-text flex-1"><strong>Đổi tên &amp; Cài đặt nhóm</strong><span>Sửa tên "${U.escapeHTML(group.name)}", biểu tượng, ngân sách</span></div>
          <span class="text-muted">›</span>
        </button>
        ` : ""}
        <button type="button" class="m-menu-item" data-sub="fund">
          <span class="m-menu-ico">🏦</span>
          <div class="m-menu-text flex-1"><strong>Quỹ chung nhóm</strong><span>Theo dõi đóng quỹ, chi từ quỹ &amp; hoàn quỹ</span></div>
          <span class="text-muted">›</span>
        </button>
        <button type="button" class="m-menu-item" data-sub="members">
          <span class="m-menu-ico">👥</span>
          <div class="m-menu-text flex-1"><strong>Thành viên &amp; Ngân hàng VietQR</strong><span>Thêm/sửa thành viên và lưu STK</span></div>
          <span class="text-muted">›</span>
        </button>
        <button type="button" class="m-menu-item" data-sub="stats">
          <span class="m-menu-ico">📊</span>
          <div class="m-menu-text flex-1"><strong>Thống kê biểu đồ</strong><span>Danh mục, đã ứng vs phải chịu, theo ngày</span></div>
          <span class="text-muted">›</span>
        </button>
        <button type="button" class="m-menu-item" data-sub="quick">
          <span class="m-menu-ico">⚡</span>
          <div class="m-menu-text flex-1"><strong>Chia bill lẻ nhanh</strong><span>Tính ngay không cần tạo nhóm, gửi Zalo</span></div>
          <span class="text-muted">›</span>
        </button>
        <button type="button" class="m-menu-item" data-sub="activity">
          <span class="m-menu-ico">🕒</span>
          <div class="m-menu-text flex-1"><strong>Lịch sử hoạt động</strong><span>Xem toàn bộ nhật ký thay đổi</span></div>
          <span class="text-muted">›</span>
        </button>
      </div>

      <div class="m-sec-title" style="margin:6px 4px 8px;">Chia sẻ &amp; Dữ liệu</div>
      <div class="m-card" style="padding:0;overflow:hidden;margin-bottom:14px;">
        <button type="button" class="m-menu-item" id="m-act-ai">
          <span class="m-menu-ico" style="background:var(--color-primary-50);">🤖</span>
          <div class="m-menu-text flex-1"><strong>Hỏi AI về hóa đơn</strong><span>Trả lời tức thì ai nợ ai, tổng chi, quỹ...</span></div>
          <span class="text-muted">›</span>
        </button>
        <button type="button" class="m-menu-item" id="m-act-contacts">
          <span class="m-menu-ico" style="background:var(--color-primary-50);">📒</span>
          <div class="m-menu-text flex-1"><strong>Danh bạ &amp; STK quen</strong><span>Lưu sẵn ngân hàng/STK để tự điền nhanh</span></div>
          <span class="text-muted">›</span>
        </button>
        <button type="button" class="m-menu-item" id="m-act-cloud">
          <span class="m-menu-ico" style="background:var(--color-info-50);">☁️</span>
          <div class="m-menu-text flex-1"><strong>Đồng bộ Cloud &amp; Lịch sử Bill</strong><span>Lưu trên Supabase, dùng chung cả nhóm</span></div>
          <span class="text-muted">›</span>
        </button>
        <button type="button" class="m-menu-item" id="m-act-share">
          <span class="m-menu-ico">📤</span>
          <div class="m-menu-text flex-1"><strong>Báo cáo Zalo / Xuất Excel / PDF</strong><span>Copy tổng kết, tải .xlsx hoặc in PDF</span></div>
          <span class="text-muted">›</span>
        </button>
        <button type="button" class="m-menu-item" id="m-act-theme">
          <span class="m-menu-ico">${isDark ? "☀️" : "🌙"}</span>
          <div class="m-menu-text flex-1"><strong>Chế độ ${isDark ? "Sáng" : "Tối"}</strong><span>Đang bật giao diện ${isDark ? "Tối (Dark)" : "Sáng (Light)"}</span></div>
          <span class="badge">${isDark ? "Dark" : "Light"}</span>
        </button>
        <button type="button" class="m-menu-item" id="m-act-backup">
          <span class="m-menu-ico">💾</span>
          <div class="m-menu-text flex-1"><strong>Sao lưu JSON</strong><span>Tải toàn bộ dữ liệu về máy</span></div>
          <span class="text-muted">›</span>
        </button>
        <button type="button" class="m-menu-item" id="m-act-restore">
          <span class="m-menu-ico">📥</span>
          <div class="m-menu-text flex-1"><strong>Khôi phục JSON</strong><span>Nhập file sao lưu đã lưu trước đó</span></div>
          <span class="text-muted">›</span>
        </button>
        <input type="file" accept=".json,application/json" id="m-restore-input" style="display:none;" />
        <button type="button" class="m-menu-item" id="m-act-demo">
          <span class="m-menu-ico">🔄</span>
          <div class="m-menu-text flex-1"><strong>Nạp lại dữ liệu mẫu</strong><span>Chuyến đi / Tên nhóm (0 thành viên · lưu sẵn 6 STK)</span></div>
          <span class="text-muted">›</span>
        </button>
        <button type="button" class="m-menu-item" id="m-act-wipe">
          <span class="m-menu-ico" style="background:var(--color-danger-50);">🗑️</span>
          <div class="m-menu-text flex-1"><strong class="text-neg">Xóa sạch dữ liệu</strong><span>Xóa toàn bộ nhóm và bắt đầu trắng</span></div>
          <span class="text-muted">›</span>
        </button>
      </div>

      <div class="m-sec-title" style="margin:6px 4px 8px;">Khác</div>
      <div class="m-card" style="padding:0;overflow:hidden;">
        <button type="button" class="m-menu-item" id="m-act-onboard">
          <span class="m-menu-ico">❓</span>
          <div class="m-menu-text flex-1"><strong>Xem lại hướng dẫn</strong><span>3 bước dùng nhanh Bill550 Mobile</span></div>
          <span class="text-muted">›</span>
        </button>
        <a href="index.html" class="m-menu-item" style="text-decoration:none;color:inherit;">
          <span class="m-menu-ico">🖥️</span>
          <div class="m-menu-text flex-1"><strong>Chuyển sang bản Desktop</strong><span>Mở giao diện máy tính (index.html)</span></div>
          <span class="text-muted">↗</span>
        </a>
      </div>
    `;

    body.querySelectorAll("[data-sub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.subview = btn.dataset.sub;
        render();
        document.getElementById("m-body")?.scrollTo({ top: 0, behavior: "auto" });
      });
    });

    body.querySelector("#m-act-edit-group")?.addEventListener("click", () => {
      if (group) openEditGroup(group);
    });

    body.querySelector("#m-act-ai")?.addEventListener("click", () => {
      window.BillAI?.openChatModal(group);
    });

    body.querySelector("#m-act-contacts")?.addEventListener("click", () => {
      M.openContactsModal(state.groups);
    });

    body.querySelector("#m-act-cloud")?.addEventListener("click", () => {
      window.BillCloud?.openCloudModal({
        group: group || null,
        currentUserName: state.currentUserName,
        onImportGroup: (imported, code) => {
          S.snapshot(state);
          const idx = state.groups.findIndex((g) => g.id === imported.id);
          if (idx >= 0) state.groups[idx] = imported;
          else state.groups.unshift(imported);
          state.activeGroupId = imported.id;
          ui.tab = "bills";
          S.save(state);
          render();
          toast(`Đã tải "${imported.name}" từ phòng ${code} ✓`, { onUndo: undoLastAction });
        },
        onRestoreGroup: (snap, msg) => {
          S.snapshot(state);
          const idx = state.groups.findIndex((g) => g.id === snap.id);
          if (idx >= 0) state.groups[idx] = snap;
          else state.groups.unshift(snap);
          state.activeGroupId = snap.id;
          S.save(state);
          render();
          toast(`${msg} ✓`, { onUndo: undoLastAction });
        },
      });
    });

    body.querySelector("#m-act-share")?.addEventListener("click", () => {
      if (!group) {
        toast("Hãy tạo nhóm trước khi xuất báo cáo.");
        return;
      }
      M.openShareModal(group, C.computeGroupSummary(group), state.debtMode !== "direct");
    });

    body.querySelector("#m-act-theme")?.addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      applyTheme();
      persist();
      render();
      toast(`Đã chuyển sang giao diện ${state.theme === "dark" ? "Tối" : "Sáng"}`);
    });

    body.querySelector("#m-act-backup")?.addEventListener("click", () => {
      const json = JSON.stringify(state, null, 2);
      U.downloadFile(`billchung-backup-${U.todayISO()}.json`, json, "application/json");
      toast("Đã tải file sao lưu JSON!");
    });

    const restoreInput = body.querySelector("#m-restore-input");
    body.querySelector("#m-act-restore")?.addEventListener("click", () => restoreInput?.click());
    restoreInput?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || ""));
          if (!parsed || !Array.isArray(parsed.groups)) {
            toast("File JSON không đúng định dạng Bill550.");
            return;
          }
          S.snapshot(state);
          state = parsed;
          if (!state.theme) state.theme = "light";
          applyTheme();
          persist();
          render();
          toast(`Đã khôi phục ${state.groups.length} nhóm thành công!`, { onUndo: undoLastAction });
        } catch {
          toast("Không thể đọc file JSON này.");
        }
      };
      reader.readAsText(file);
    });

    body.querySelector("#m-act-demo")?.addEventListener("click", () => {
      openConfirmSheet({
        title: "Nạp lại dữ liệu mẫu?",
        message: "Dữ liệu hiện tại sẽ được thay thế bằng nhóm mặc định Chuyến đi / Tên nhóm (chưa có thành viên nào) và lưu sẵn 6 STK (Trung, Tài, Sơn, Ý, Huy, Huân) vào Danh bạ để bạn thêm thủ công.",
        confirmLabel: "Nạp dữ liệu mẫu",
        onConfirm: () => {
          S.snapshot(state);
          state = S.resetToDemo();
          applyTheme();
          ui.tab = "more";
          ui.subview = "members";
          render();
          toast("Đã nạp nhóm Chuyến đi / Tên nhóm · Chọn thêm từ Danh bạ ở trên nhé!", { onUndo: undoLastAction });
        },
      });
    });

    body.querySelector("#m-act-wipe")?.addEventListener("click", () => {
      openConfirmSheet({
        title: "Xóa sạch toàn bộ dữ liệu?",
        message: "Tất cả nhóm, hóa đơn và lịch sử sẽ bị xóa khỏi thiết bị này.",
        confirmLabel: "Xóa sạch",
        danger: true,
        onConfirm: () => {
          S.snapshot(state);
          state = S.resetToEmpty();
          ui.tab = "home";
          ui.subview = null;
          render();
          toast("Đã xóa sạch dữ liệu.", { onUndo: undoLastAction });
        },
      });
    });

    body.querySelector("#m-act-onboard")?.addEventListener("click", () => openOnboarding(0));
  }

  /* ---- Subview: Fund (Quỹ chung nhóm) ---- */
  function renderFundSubview(body) {
    const group = getActiveGroup();
    if (!group) {
      body.innerHTML = backBtnHtml() + renderNoGroupState();
      bindBackBtn(body);
      bindNoGroupState(body);
      return;
    }

    const summary = C.computeGroupSummary(group);
    const memberMap = getMemberMap(group);
    const target = Number(group.fundTargetPerMember) || 0;
    const contribs = [...(group.fundContributions || [])].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const fundExpenses = (group.expenses || []).filter((e) => (e.payers || []).some((p) => p.memberId === C.FUND_ID));

    if (ui.fundMemberFilter !== "all" && !group.members.some((m) => m.id === ui.fundMemberFilter)) {
      ui.fundMemberFilter = "all";
    }
    const filteredFundMembers = target > 0
      ? group.members.filter((m) => {
          const paid = summary.fundByMember[m.id] || 0;
          if (ui.fundProgressFilter === "unpaid") return paid < target;
          if (ui.fundProgressFilter === "done") return paid >= target;
          return true;
        })
      : group.members;
    const filteredContribs = ui.fundMemberFilter === "all"
      ? contribs
      : contribs.filter((c) => c.memberId === ui.fundMemberFilter);
    const filteredContribSum = filteredContribs.reduce((s, c) => s + Math.round(Number(c.amount) || 0), 0);

    body.innerHTML = `
      ${backBtnHtml()}
      ${renderGroupStrip()}

      <div class="m-card mb-3" style="margin-bottom:12px;">
        <div class="row-between">
          <div>
            <div class="fw-800 fs-sm">Bật Quỹ chung nhóm</div>
            <div class="fs-xs text-muted">Đóng tiền trước, chi trừ thẳng quỹ &amp; tự hoàn phần dư</div>
          </div>
          <button type="button" class="m-switch ${group.fundEnabled ? "on" : ""}" id="m-fund-toggle" role="switch" aria-checked="${Boolean(group.fundEnabled)}"></button>
        </div>
      </div>

      ${!group.fundEnabled ? `
        <div class="m-card m-empty">
          <div class="em">🏦</div>
          <h3>Quỹ chung đang tắt</h3>
          <p>Gạt công tắc phía trên để bắt đầu thu quỹ chung cho nhóm "${U.escapeHTML(group.name)}".</p>
        </div>
      ` : `
        <div class="grid grid-3" style="gap:8px;margin-bottom:12px;">
          <div class="m-card" style="padding:11px;text-align:center;">
            <div class="fs-xs text-muted">Tổng thu</div>
            <div class="fw-800 money text-pos" style="font-size:0.95rem;">${U.formatShortVND(summary.fundTotalIn)}</div>
          </div>
          <div class="m-card" style="padding:11px;text-align:center;">
            <div class="fs-xs text-muted">Đã chi quỹ</div>
            <div class="fw-800 money text-neg" style="font-size:0.95rem;">${U.formatShortVND(summary.fundSpent)}</div>
          </div>
          <div class="m-card" style="padding:11px;text-align:center;">
            <div class="fs-xs text-muted">Còn lại</div>
            <div class="fw-800 money" style="font-size:0.95rem;color:${summary.fundBalance < 0 ? "var(--color-danger-600)" : "var(--color-primary-700)"};">${U.formatShortVND(summary.fundBalance)}</div>
          </div>
        </div>

        <button type="button" class="btn btn-primary btn-block mb-3" id="m-add-contrib">＋ Ghi nhận đóng quỹ</button>

        <div class="m-sec-head">
          <h2 class="m-sec-title">Tiến độ đóng quỹ &amp; Hoàn quỹ dự kiến</h2>
        </div>
        ${target > 0 ? `
          <div class="m-filter-row" id="m-fund-progress-pills">
            <button type="button" class="m-pill ${ui.fundProgressFilter === "all" ? "active" : ""}" data-fund-prog="all">Tất cả</button>
            <button type="button" class="m-pill ${ui.fundProgressFilter === "unpaid" ? "active" : ""}" data-fund-prog="unpaid">Chưa đủ</button>
            <button type="button" class="m-pill ${ui.fundProgressFilter === "done" ? "active" : ""}" data-fund-prog="done">Đã đủ</button>
          </div>
        ` : ""}
        <div class="m-card" style="margin-bottom:12px;">
          ${filteredFundMembers.length === 0 ? `
            <div style="text-align:center;padding:10px 4px;">
              <div class="fs-xs text-muted mb-2">${ui.fundProgressFilter === "unpaid" ? "Tất cả thành viên đã đóng đủ quỹ! 🎉" : "Chưa có thành viên nào đóng đủ mức quỹ."}</div>
              <button type="button" class="btn btn-xs btn-secondary" id="m-fund-prog-clear">Xem tất cả</button>
            </div>
          ` : filteredFundMembers.map((m) => {
            const paid = summary.fundByMember[m.id] || 0;
            const refund = summary.fundRefundShares?.[m.id] || 0;
            const pct = target > 0 ? Math.min(100, Math.round((paid / target) * 100)) : (paid > 0 ? 100 : 0);
            return `
              <div style="padding:9px 0;border-bottom:1px solid var(--border-subtle);cursor:pointer;" class="m-fund-mem" data-fund-pick="${m.id}" role="button" tabindex="0">
                <div class="row-between" style="margin-bottom:4px;gap:8px;">
                  <div class="row" style="gap:8px;min-width:0;">
                    ${U.renderAvatarHTML(m, { sizeClass: "avatar-sm", extraStyle: "border:none;width:24px;height:24px;flex-shrink:0;" })}
                    <strong class="fs-sm truncate">${U.escapeHTML(m.name)}</strong>
                  </div>
                  <div class="row" style="gap:6px;flex-shrink:0;">
                    <span class="money fs-xs"><strong>${U.formatVND(paid)}</strong>${target > 0 ? ` / ${U.formatShortVND(target)}` : ""}</span>
                    <span class="badge badge-primary" style="font-size:0.65rem;padding:2px 6px;">＋ Đóng</span>
                  </div>
                </div>
                ${target > 0 ? `<div class="budget-bar" style="margin-bottom:4px;"><div class="budget-bar-fill" style="width:${pct}%;"></div></div>` : ""}
                ${refund > 0 ? `<div class="fs-xs text-pos money">Hoàn quỹ dự kiến: +${U.formatVND(refund)}</div>` : ""}
              </div>
            `;
          }).join("")}
        </div>

        <div class="m-sec-head">
          <h2 class="m-sec-title">Khoản đóng quỹ (${ui.fundMemberFilter !== "all" ? `${filteredContribs.length}/${contribs.length}` : contribs.length})</h2>
        </div>
        ${contribs.length > 0 ? `
          <div class="row-between" style="gap:8px;margin-bottom:8px;">
            <select class="select flex-1" id="m-fund-member-filter" aria-label="Lọc khoản đóng quỹ theo thành viên" style="height:36px;font-size:0.78rem;padding:0 8px;border-radius:11px;min-width:0;">
              <option value="all"${ui.fundMemberFilter === "all" ? " selected" : ""}>Tất cả thành viên</option>
              ${group.members.map((m) => `<option value="${m.id}"${ui.fundMemberFilter === m.id ? " selected" : ""}>${U.escapeHTML(m.name)}</option>`).join("")}
            </select>
            <span class="badge badge-success money" style="flex-shrink:0;padding:6px 10px;">Tổng ${U.formatVND(filteredContribSum)}</span>
          </div>
        ` : ""}
        ${contribs.length === 0 ? `<div class="m-card fs-xs text-muted" style="text-align:center;">Chưa có khoản đóng quỹ nào.</div>` : filteredContribs.length === 0 ? `
          <div class="m-card" style="text-align:center;padding:16px 14px;margin-bottom:12px;">
            <div class="fs-xs text-muted mb-2">${U.escapeHTML(memberMap[ui.fundMemberFilter]?.name || "Thành viên này")} chưa có khoản đóng quỹ nào.</div>
            <button type="button" class="btn btn-xs btn-secondary" id="m-fund-mem-clear">Xóa lọc</button>
          </div>
        ` : `
          <div class="m-card" style="padding:4px 14px;margin-bottom:12px;">
            ${filteredContribs.map((c, idx) => {
              const cm = memberMap[c.memberId];
              const isLast = idx === filteredContribs.length - 1;
              return `
              <div class="row-between" style="padding:9px 0;${isLast ? "" : "border-bottom:1px solid var(--border-subtle);"}gap:8px;flex-wrap:wrap;">
                <div class="row" style="gap:8px;min-width:0;flex:1;">
                  ${U.renderAvatarHTML(cm, { sizeClass: "avatar-sm", extraStyle: "border:none;width:28px;height:28px;flex-shrink:0;" })}
                  <div style="min-width:0;">
                    <div class="fs-sm fw-700 truncate">${U.escapeHTML(cm?.name || "?")}</div>
                    <div class="fs-xs text-muted">${U.escapeHTML(U.formatDate(c.date))}${c.note ? ` · ${U.escapeHTML(c.note)}` : ""}</div>
                  </div>
                </div>
                <div class="row" style="gap:6px;flex-shrink:0;">
                  <strong class="money text-pos fs-sm">${U.formatVND(c.amount)}</strong>
                  <button type="button" class="btn btn-xs btn-secondary" data-edit-contrib="${c.id}" title="Sửa khoản đóng quỹ">✏️ Sửa</button>
                  <button type="button" class="m-icon-btn" style="width:28px;height:28px;font-size:0.75rem;" data-del-contrib="${c.id}" title="Xóa">✕</button>
                </div>
              </div>
              `;
            }).join("")}
          </div>
        `}

        <div class="m-sec-head">
          <h2 class="m-sec-title">Hóa đơn chi từ quỹ (${fundExpenses.length})</h2>
        </div>
        ${fundExpenses.length === 0 ? `<div class="m-card fs-xs text-muted" style="text-align:center;">Chưa có hóa đơn nào trừ từ quỹ chung.</div>` : `
          <div class="m-card" style="padding:4px 14px;">
            ${fundExpenses.map((e) => {
              const totalVND = Math.round(e.totalVND ?? C.computeExpenseTotal(e));
              const fundP = e.payers.find((p) => p.memberId === C.FUND_ID);
              const rawSum = e.payers.reduce((s, p) => s + (Number(p.amount) || 0), 0);
              const fromFund = rawSum > 0 ? Math.round((totalVND * (Number(fundP?.amount) || 0)) / rawSum) : 0;
              return `
                <div class="row-between" style="padding:9px 0;border-bottom:1px solid var(--border-subtle);">
                  <div style="min-width:0;">
                    <div class="fs-sm fw-700 truncate">${U.getCategory(e.category).emoji} ${U.escapeHTML(e.title)}</div>
                    <div class="fs-xs text-muted">${U.escapeHTML(U.formatDate(e.date))}</div>
                  </div>
                  <strong class="money text-neg fs-sm">−${U.formatVND(fromFund)}</strong>
                </div>
              `;
            }).join("")}
          </div>
        `}
      `}
    `;

    const fmItems = body.querySelectorAll(".m-fund-mem");
    if (fmItems.length) fmItems[fmItems.length - 1].style.borderBottom = "none";

    bindBackBtn(body);
    bindGroupStrip(body);

    body.querySelectorAll("[data-fund-prog]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.fundProgressFilter = btn.dataset.fundProg;
        render();
      });
    });
    body.querySelector("#m-fund-prog-clear")?.addEventListener("click", () => {
      ui.fundProgressFilter = "all";
      render();
    });
    body.querySelector("#m-fund-member-filter")?.addEventListener("change", (e) => {
      ui.fundMemberFilter = e.target.value;
      render();
    });
    body.querySelector("#m-fund-mem-clear")?.addEventListener("click", () => {
      ui.fundMemberFilter = "all";
      render();
    });

    body.querySelector("#m-fund-toggle")?.addEventListener("click", () => {
      S.snapshot(state);
      group.fundEnabled = !group.fundEnabled;
      S.logActivity(group, "🏦", group.fundEnabled ? "Bật quỹ chung nhóm" : "Tắt quỹ chung nhóm");
      persist();
      render();
      toast(group.fundEnabled ? "Đã bật quỹ chung!" : "Đã tắt quỹ chung.");
    });

    body.querySelector("#m-add-contrib")?.addEventListener("click", () => {
      M.openFundModal(group, (contrib) => {
        S.snapshot(state);
        if (!group.fundContributions) group.fundContributions = [];
        group.fundContributions.unshift(contrib);
        S.logActivity(group, "🏦", `${memberMap[contrib.memberId]?.name || "?"} đóng quỹ ${U.formatVND(contrib.amount)}`);
        persist();
        render();
        toast("Đã lưu khoản đóng quỹ!");
      });
    });

    body.querySelectorAll("[data-fund-pick]").forEach((row) => {
      row.addEventListener("click", () => {
        const mid = row.dataset.fundPick;
        const paid = summary.fundByMember[mid] || 0;
        const remain = target > paid ? target - paid : 0;
        M.openFundModal(group, (contrib) => {
          S.snapshot(state);
          if (!group.fundContributions) group.fundContributions = [];
          group.fundContributions.unshift(contrib);
          S.logActivity(group, "🏦", `${memberMap[contrib.memberId]?.name || "?"} đóng quỹ ${U.formatVND(contrib.amount)}`);
          persist();
          render();
          toast(`Đã lưu khoản đóng quỹ của ${memberMap[contrib.memberId]?.name || ""}!`);
        }, null, { defaultMemberId: mid, defaultAmount: remain > 0 ? remain : undefined });
      });
    });

    body.querySelectorAll("[data-edit-contrib]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const c = (group.fundContributions || []).find((x) => x.id === btn.dataset.editContrib);
        if (!c) return;
        M.openFundModal(group, (updated) => {
          S.snapshot(state);
          const idx = (group.fundContributions || []).findIndex((x) => x.id === updated.id);
          if (idx >= 0) group.fundContributions[idx] = updated;
          S.logActivity(group, "✏️", `Sửa khoản đóng quỹ của ${memberMap[updated.memberId]?.name || "?"} (${U.formatVND(updated.amount)})`);
          persist();
          render();
          toast("Đã cập nhật khoản đóng quỹ!");
        }, c);
      });
    });

    body.querySelectorAll("[data-del-contrib]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const c = (group.fundContributions || []).find((x) => x.id === btn.dataset.delContrib);
        if (!c) return;
        S.snapshot(state);
        group.fundContributions = group.fundContributions.filter((x) => x.id !== c.id);
        S.logActivity(group, "🗑️", `Xóa khoản đóng quỹ ${U.formatVND(c.amount)}`);
        persist();
        render();
        toast("Đã xóa khoản đóng quỹ.", { onUndo: undoLastAction });
      });
    });
  }

  /* ---- Subview: Members & VietQR Banks ---- */
  function renderMembersSubview(body) {
    const group = getActiveGroup();
    if (!group) {
      body.innerHTML = backBtnHtml() + renderNoGroupState();
      bindBackBtn(body);
      bindNoGroupState(body);
      return;
    }
    const summary = C.computeGroupSummary(group);
    const memberFilterPills = [
      { id: "all", label: "Tất cả" },
      { id: "receive", label: "Nhận lại (+)" },
      { id: "pay", label: "Cần trả (−)" },
      { id: "missing_bank", label: "Thiếu STK" },
    ];
    const filteredMembers = group.members.filter((m) => {
      const bal = Math.round(summary.balances[m.id] || 0);
      const hasBank = Boolean(m.bankCode && m.accountNo);
      if (ui.memberFilter === "receive") return bal > 0;
      if (ui.memberFilter === "pay") return bal < 0;
      if (ui.memberFilter === "missing_bank") return !hasBank;
      return true;
    });

    const existingKeys = new Set(group.members.map((m) => normName(m.name)));
    const availableContacts = (S.loadContacts?.() || []).filter((c) => !existingKeys.has(normName(c.name)));

    body.innerHTML = `
      ${backBtnHtml()}
      ${renderGroupStrip()}

      <div class="stack-sm mb-3">
        <button type="button" class="btn btn-primary btn-block" id="m-add-member">＋ Thêm thành viên mới</button>
        <button type="button" class="btn btn-soft btn-block" id="m-mem-load-demo">🔄 Nạp dữ liệu mẫu (Chuyến đi / Tên nhóm)</button>
      </div>

      ${availableContacts.length ? `
        <div class="m-card" style="padding:12px 14px;margin-bottom:12px;">
          <div class="row-between mb-2" style="gap:8px;">
            <span class="fs-xs fw-800 text-muted">📒 THÊM NHANH TỪ DANH BẠ (${availableContacts.length})</span>
            ${availableContacts.length > 1 ? `<button type="button" class="btn btn-xs btn-soft" id="m-add-all-contacts">＋ Thêm tất cả</button>` : ""}
          </div>
          <div class="row-wrap" style="gap:6px;">
            ${availableContacts.map((c) => `<button type="button" class="quick-pill" data-quick-add-ct="${c.id}">${c.bankCode && c.accountNo ? "🏦 " : "＋ "}${U.escapeHTML(c.name)}</button>`).join("")}
          </div>
        </div>
      ` : ""}

      <div class="m-filter-row" id="m-member-filter-pills">
        ${memberFilterPills.map((p) => `
          <button type="button" class="m-pill ${ui.memberFilter === p.id ? "active" : ""}" data-member-filter="${p.id}">${p.label}</button>
        `).join("")}
      </div>

      ${filteredMembers.length === 0 ? `
        <div class="m-card m-empty" style="padding:18px 14px;">
          <div class="em">🔎</div>
          <h3>Không có thành viên khớp bộ lọc</h3>
          <p>Thử chọn tiêu chí lọc khác hoặc xem tất cả thành viên.</p>
          <button type="button" class="btn btn-secondary btn-sm" id="m-member-clear-filter">Xóa lọc</button>
        </div>
      ` : `
      <div class="stack-sm">
        ${filteredMembers.map((m) => {
          const paid = summary.paidByMember[m.id] || 0;
          const consumed = summary.consumedByMember[m.id] || 0;
          const bal = summary.balances[m.id] || 0;
          const bank = m.bankCode ? U.getBank(m.bankCode) : null;
          const hasBank = Boolean(m.bankCode && m.accountNo);
          return `
            <div class="m-card">
              <div class="row-between" style="margin-bottom:8px;">
                <div class="row" style="gap:10px;min-width:0;">
                  ${U.renderAvatarHTML(m, { extraStyle: "border:none;" })}
                  <div style="min-width:0;">
                    <div class="fw-800 truncate">${U.escapeHTML(m.name)}</div>
                    <div class="fs-xs">${hasBank
                      ? `<span class="text-pos">🏦 ${U.escapeHTML(bank?.name || m.bankCode)} · ${U.escapeHTML(m.accountNo)}</span>`
                      : `<span class="text-warn">Chưa lưu STK VietQR</span>`}</div>
                  </div>
                </div>
                <strong class="money fs-sm ${bal > 0 ? "text-pos" : bal < 0 ? "text-neg" : "text-muted"}">${bal === 0 ? "0đ" : U.formatVND(bal, { plus: true })}</strong>
              </div>
              <div class="grid grid-2" style="gap:8px;padding:8px 10px;border-radius:10px;background:var(--bg-surface-muted);margin-bottom:8px;">
                <div><span class="fs-xs text-muted">Đã ứng</span><div class="fw-700 money fs-sm">${U.formatVND(paid)}</div></div>
                <div><span class="fs-xs text-muted">Phần tiêu</span><div class="fw-700 money fs-sm">${U.formatVND(consumed)}</div></div>
              </div>
              <div class="row" style="gap:6px;">
                <button type="button" class="btn btn-xs ${hasBank ? "btn-soft" : "btn-secondary"}" data-qr-mem="${m.id}">${hasBank ? "📱 VietQR" : "＋ STK"}</button>
                <button type="button" class="btn btn-xs btn-secondary flex-1" data-edit-mem="${m.id}">✏️ Sửa / Avatar</button>
                <button type="button" class="btn btn-xs btn-danger-soft" data-del-mem="${m.id}">Xóa</button>
              </div>
            </div>
          `;
        }).join("")}
      </div>
      `}
    `;

    bindBackBtn(body);
    bindGroupStrip(body);

    body.querySelectorAll("[data-member-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ui.memberFilter = btn.dataset.memberFilter;
        render();
      });
    });
    body.querySelector("#m-member-clear-filter")?.addEventListener("click", () => {
      ui.memberFilter = "all";
      render();
    });

    body.querySelector("#m-add-member")?.addEventListener("click", () => {
      M.openMemberModal(null, (mem) => {
        S.snapshot(state);
        if (!mem.avatarEmoji) delete mem.avatarEmoji;
        if (!isSafeImage(mem.avatarImage)) delete mem.avatarImage;
        group.members.push(mem);
        S.logActivity(group, "👤", `Thêm thành viên mới: ${mem.name}`);
        persist();
        render();
        toast(`Đã thêm ${mem.name} vào nhóm!`);
      });
    });

    body.querySelectorAll("[data-quick-add-ct]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ct = availableContacts.find((c) => c.id === btn.dataset.quickAddCt);
        if (!ct) return;
        S.snapshot(state);
        const newMem = {
          id: U.uid("m"),
          name: ct.name,
          color: ct.color || U.AVATAR_COLORS[group.members.length % U.AVATAR_COLORS.length],
          bankCode: ct.bankCode || "",
          accountNo: ct.accountNo || "",
          accountName: ct.accountName || "",
        };
        if (ct.avatarEmoji) newMem.avatarEmoji = ct.avatarEmoji;
        if (isSafeImage(ct.avatarImage)) newMem.avatarImage = ct.avatarImage;
        group.members.push(newMem);
        S.logActivity(group, "👤", `Thêm nhanh từ danh bạ: ${newMem.name}`);
        persist();
        render();
        toast(`Đã thêm ${newMem.name} từ Danh bạ ✓`);
      });
    });

    body.querySelector("#m-add-all-contacts")?.addEventListener("click", () => {
      if (!availableContacts.length) return;
      S.snapshot(state);
      availableContacts.forEach((ct, i) => {
        const newMem = {
          id: U.uid("m"),
          name: ct.name,
          color: ct.color || U.AVATAR_COLORS[(group.members.length + i) % U.AVATAR_COLORS.length],
          bankCode: ct.bankCode || "",
          accountNo: ct.accountNo || "",
          accountName: ct.accountName || "",
        };
        if (ct.avatarEmoji) newMem.avatarEmoji = ct.avatarEmoji;
        if (isSafeImage(ct.avatarImage)) newMem.avatarImage = ct.avatarImage;
        group.members.push(newMem);
      });
      S.logActivity(group, "👥", `Thêm ${availableContacts.length} thành viên từ Danh bạ`);
      persist();
      render();
      toast(`Đã thêm ${availableContacts.length} thành viên từ Danh bạ ✓`, { onUndo: undoLastAction });
    });

    body.querySelector("#m-mem-load-demo")?.addEventListener("click", () => {
      openConfirmSheet({
        title: "Nạp nhóm mẫu \"Chuyến đi / Tên nhóm\"?",
        message: "Dữ liệu hiện tại sẽ được thay bằng nhóm Chuyến đi / Tên nhóm (chưa có thành viên nào) và lưu sẵn 6 STK (Trung, Tài, Sơn, Ý, Huy, Huân) vào Danh bạ để bạn thêm thủ công.",
        confirmLabel: "Nạp dữ liệu mẫu",
        onConfirm: () => {
          S.snapshot(state);
          state = S.resetToDemo();
          applyTheme();
          ui.tab = "more";
          ui.subview = "members";
          render();
          toast("Đã nạp nhóm Chuyến đi / Tên nhóm · Thêm thành viên từ Danh bạ ở trên!", { onUndo: undoLastAction });
        },
      });
    });

    body.querySelectorAll("[data-qr-mem]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mem = group.members.find((x) => x.id === btn.dataset.qrMem);
        if (!mem) return;
        if (mem.bankCode && mem.accountNo) {
          M.openMemberQRModal(mem, group.name, (m) => openEditMemberBank(group, m));
        } else {
          openEditMemberBank(group, mem);
        }
      });
    });

    body.querySelectorAll("[data-edit-mem]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mem = group.members.find((x) => x.id === btn.dataset.editMem);
        if (mem) openEditMemberBank(group, mem);
      });
    });

    body.querySelectorAll("[data-del-mem]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mem = group.members.find((x) => x.id === btn.dataset.delMem);
        if (mem) deleteMemberSafe(group, mem);
      });
    });
  }

  /* ---- Subview: Stats (Thống kê biểu đồ) ---- */
  function renderStatsSubview(body) {
    const group = getActiveGroup();
    if (!group) {
      body.innerHTML = backBtnHtml() + renderNoGroupState();
      bindBackBtn(body);
      bindNoGroupState(body);
      return;
    }

    const summary = C.computeGroupSummary(group);
    const memberMap = getMemberMap(group);

    let topPayer = null;
    for (const m of group.members) {
      const paid = summary.paidByMember[m.id] || 0;
      if (!topPayer || paid > topPayer.amount) topPayer = { name: m.name, amount: paid };
    }

    let largestBill = null;
    for (const e of group.expenses || []) {
      const amt = Math.round(e.totalVND ?? C.computeExpenseTotal(e));
      if (!largestBill || amt > largestBill.amount) largestBill = { title: e.title, amount: amt, cat: U.getCategory(e.category) };
    }

    body.innerHTML = `
      ${backBtnHtml()}
      ${renderGroupStrip()}

      <div class="grid grid-2" style="gap:10px;margin-bottom:12px;">
        <div class="m-card" style="padding:12px;">
          <div class="fs-xs text-muted">👑 Ứng nhiều nhất</div>
          <div class="fw-800 truncate mt-2" style="margin-top:4px;">${topPayer ? U.escapeHTML(topPayer.name) : "—"}</div>
          <div class="money fs-sm fw-700 text-pos">${topPayer ? U.formatVND(topPayer.amount) : "0đ"}</div>
        </div>
        <div class="m-card" style="padding:12px;">
          <div class="fs-xs text-muted">🔥 Bill lớn nhất</div>
          <div class="fw-800 truncate mt-2" style="margin-top:4px;">${largestBill ? `${largestBill.cat.emoji} ${U.escapeHTML(largestBill.title)}` : "—"}</div>
          <div class="money fs-sm fw-700" style="color:var(--color-primary-700);">${largestBill ? U.formatVND(largestBill.amount) : "0đ"}</div>
        </div>
      </div>

      <div class="m-card mb-3" style="margin-bottom:12px;">
        <div class="fw-800 fs-sm mb-3">Chi tiêu theo danh mục</div>
        ${Ch.renderCategoryDonut(summary.categoryTotals, summary.totalSpent)}
      </div>

      <div class="m-card mb-3" style="margin-bottom:12px;">
        <div class="fw-800 fs-sm mb-3">Đã ứng vs Phần phải chịu</div>
        ${Ch.renderPaidVsShareBars(group.members, summary.paidByMember, summary.consumedByMember)}
      </div>

      <div class="m-card">
        <div class="fw-800 fs-sm mb-3">Chi tiêu theo ngày</div>
        ${Ch.renderDailyChart(summary.dailyTotals)}
      </div>
    `;

    bindBackBtn(body);
    bindGroupStrip(body);
  }

  /* ---- Subview: Quick Split (Chia bill lẻ nhanh) ---- */
  function computeQuickResult() {
    const q = ui.quick;
    const base = U.parseAmount(q.amountRaw);
    const vatPct = Math.max(0, parseFloat(q.vatPct) || 0);
    const tip = U.parseAmount(q.tipRaw);
    const disc = U.parseAmount(q.discountRaw);
    const total = Math.max(0, Math.round(base + (base * vatPct) / 100 + tip - disc));

    const count = Math.max(1, Math.min(30, parseInt(q.count, 10) || 1));
    while (q.shares.length < count) q.shares.push(1);
    while (q.names.length < count) q.names.push(`Người ${q.names.length + 1}`);

    let perList = [];
    if (q.mode === "equal") {
      const alloc = C.allocateInteger(total, Array.from({ length: count }, (_, i) => ({ id: String(i), weight: 1 })));
      perList = Array.from({ length: count }, (_, i) => ({
        label: q.names[i],
        exact: alloc[String(i)] || 0,
        shown: q.round1k ? C.roundNearest(alloc[String(i)] || 0, 1000) : (alloc[String(i)] || 0),
        weight: 1,
      }));
    } else {
      const entries = Array.from({ length: count }, (_, i) => ({ id: String(i), weight: Math.max(0, Number(q.shares[i]) || 0) }));
      const alloc = C.allocateInteger(total, entries);
      perList = Array.from({ length: count }, (_, i) => ({
        label: q.names[i],
        exact: alloc[String(i)] || 0,
        shown: q.round1k ? C.roundNearest(alloc[String(i)] || 0, 1000) : (alloc[String(i)] || 0),
        weight: entries[i].weight,
      }));
    }
    return { base, vatPct, tip, disc, total, count, perList };
  }

  function renderQuickResultHtml() {
    const r = computeQuickResult();
    const equalEach = r.count > 0 ? Math.round(r.total / r.count) : 0;
    const shownEqual = ui.quick.round1k ? C.roundNearest(equalEach, 1000) : equalEach;
    return `
      <div class="m-card" style="background:var(--color-primary-50);border-color:var(--color-primary-200);">
        <div class="row-between mb-2">
          <span class="fs-xs fw-700 text-muted">TỔNG SAU THUẾ / GIẢM</span>
          <strong class="money" style="font-size:1.15rem;color:var(--color-primary-700);">${U.formatVND(r.total)}</strong>
        </div>
        ${ui.quick.mode === "equal" ? `
          <div style="text-align:center;padding:8px 0;">
            <div class="fs-xs text-muted">Mỗi người trả (${r.count} người)</div>
            <div class="fw-800 money" style="font-size:1.75rem;color:var(--color-primary-700);">${U.formatVND(shownEqual)}</div>
            ${ui.quick.round1k && shownEqual !== equalEach ? `<div class="fs-xs text-muted money">(Chính xác: ${U.formatVND(equalEach)})</div>` : ""}
          </div>
        ` : `
          <div class="stack-sm">
            ${r.perList.map((p) => `
              <div class="row-between fs-sm">
                <span>${U.escapeHTML(p.label)} <span class="text-muted fs-xs">(${p.weight} suất)</span></span>
                <strong class="money">${U.formatVND(p.shown)}</strong>
              </div>
            `).join("")}
          </div>
        `}
      </div>
    `;
  }

  function renderQuickSubview(body) {
    const q = ui.quick;
    body.innerHTML = `
      ${backBtnHtml()}
      <div class="m-card mb-3" style="margin-bottom:12px;">
        <div class="stack-sm">
          <div class="form-group">
            <label class="form-label">Tên hóa đơn</label>
            <input class="input" id="mq-title" value="${U.escapeHTML(q.title)}" placeholder="VD: Bữa trưa, Cafe..." />
          </div>
          <div class="form-group">
            <label class="form-label">Tổng tiền (gõ tắt 450k, 1.5tr)</label>
            <input class="input input-lg-money" id="mq-amount" value="${U.escapeHTML(q.amountRaw)}" placeholder="500k" />
            <div class="m-quick-amt-row">
              ${[50000, 100000, 200000, 500000, 1000000].map((v) => `<button type="button" class="m-amt-chip" data-mq-add="${v}">+${U.formatShortVND(v)}</button>`).join("")}
              <button type="button" class="m-amt-chip" data-mq-clear="1">Xóa</button>
            </div>
          </div>

          <div class="grid grid-3" style="gap:8px;">
            <div class="form-group">
              <label class="form-label fs-xs">VAT (%)</label>
              <input class="input" id="mq-vat" type="number" min="0" step="0.5" placeholder="8" value="${U.escapeHTML(q.vatPct)}" style="height:38px;" />
            </div>
            <div class="form-group">
              <label class="form-label fs-xs">Tip thêm</label>
              <input class="input" id="mq-tip" placeholder="0" value="${U.escapeHTML(q.tipRaw)}" style="height:38px;" />
            </div>
            <div class="form-group">
              <label class="form-label fs-xs">Giảm giá</label>
              <input class="input" id="mq-disc" placeholder="0" value="${U.escapeHTML(q.discountRaw)}" style="height:38px;" />
            </div>
          </div>

          <div class="row-between">
            <span class="fs-sm fw-700">Số người</span>
            <div class="row" style="gap:8px;">
              <button type="button" class="m-icon-btn" id="mq-cnt-dec">−</button>
              <strong class="money" id="mq-cnt-val" style="min-width:24px;text-align:center;">${q.count}</strong>
              <button type="button" class="m-icon-btn" id="mq-cnt-inc">＋</button>
            </div>
          </div>

          <div class="segmented w-full">
            <button type="button" data-mq-mode="equal" class="${q.mode === "equal" ? "active" : ""}" style="flex:1;">Chia đều</button>
            <button type="button" data-mq-mode="shares" class="${q.mode === "shares" ? "active" : ""}" style="flex:1;">Theo suất</button>
          </div>

          ${q.mode === "shares" ? `
            <div class="stack-sm" id="mq-shares-list">
              ${Array.from({ length: q.count }, (_, i) => `
                <div class="row-between" style="padding:6px 8px;border-radius:10px;background:var(--bg-surface-muted);">
                  <span class="fs-sm fw-700">${U.escapeHTML(q.names[i] || `Người ${i + 1}`)}</span>
                  <div class="row" style="gap:6px;">
                    <button type="button" class="btn btn-xs btn-secondary" data-mq-sh="${i}" data-delta="-0.5">−</button>
                    <strong class="money fs-sm" style="min-width:28px;text-align:center;">${q.shares[i] ?? 1}</strong>
                    <button type="button" class="btn btn-xs btn-secondary" data-mq-sh="${i}" data-delta="0.5">＋</button>
                  </div>
                </div>
              `).join("")}
            </div>
          ` : ""}

          <div class="row-between">
            <span class="fs-sm fw-700">Làm tròn 1.000đ</span>
            <button type="button" class="m-switch ${q.round1k ? "on" : ""}" id="mq-round" role="switch" aria-checked="${q.round1k}"></button>
          </div>
        </div>
      </div>

      <div id="mq-result-box">${renderQuickResultHtml()}</div>

      <div class="stack-sm mt-3">
        <button type="button" class="btn btn-primary btn-block" id="mq-copy-zalo">📋 Copy kết quả gửi Zalo</button>
        <button type="button" class="btn btn-secondary btn-block" id="mq-to-group">＋ Lưu thành bill của nhóm hiện tại</button>
      </div>
    `;

    bindBackBtn(body);

    const updateQuickBox = () => {
      const box = body.querySelector("#mq-result-box");
      if (box) box.innerHTML = renderQuickResultHtml();
    };

    body.querySelector("#mq-title")?.addEventListener("input", (e) => (q.title = e.target.value));
    body.querySelector("#mq-amount")?.addEventListener("input", (e) => {
      q.amountRaw = e.target.value;
      updateQuickBox();
    });
    body.querySelector("#mq-vat")?.addEventListener("input", (e) => {
      q.vatPct = e.target.value;
      updateQuickBox();
    });
    body.querySelector("#mq-tip")?.addEventListener("input", (e) => {
      q.tipRaw = e.target.value;
      updateQuickBox();
    });
    body.querySelector("#mq-disc")?.addEventListener("input", (e) => {
      q.discountRaw = e.target.value;
      updateQuickBox();
    });

    body.querySelectorAll("[data-mq-add]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cur = U.parseAmount(q.amountRaw);
        q.amountRaw = String(cur + Number(btn.dataset.mqAdd));
        body.querySelector("#mq-amount").value = q.amountRaw;
        updateQuickBox();
      });
    });
    body.querySelector("[data-mq-clear]")?.addEventListener("click", () => {
      q.amountRaw = "";
      body.querySelector("#mq-amount").value = "";
      updateQuickBox();
    });

    body.querySelector("#mq-cnt-dec")?.addEventListener("click", () => {
      q.count = Math.max(1, q.count - 1);
      render();
    });
    body.querySelector("#mq-cnt-inc")?.addEventListener("click", () => {
      q.count = Math.min(20, q.count + 1);
      render();
    });

    body.querySelectorAll("[data-mq-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        q.mode = btn.dataset.mqMode;
        while (q.shares.length < q.count) q.shares.push(1);
        render();
      });
    });

    body.querySelectorAll("[data-mq-sh]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.mqSh);
        const delta = Number(btn.dataset.delta);
        q.shares[idx] = Math.max(0, (Number(q.shares[idx]) || 0) + delta);
        render();
      });
    });

    body.querySelector("#mq-round")?.addEventListener("click", () => {
      q.round1k = !q.round1k;
      body.querySelector("#mq-round").classList.toggle("on", q.round1k);
      updateQuickBox();
    });

    body.querySelector("#mq-copy-zalo")?.addEventListener("click", async () => {
      const r = computeQuickResult();
      const lines = [
        `⚡ CHIA BILL NHANH: ${q.title || "Hóa đơn"}`,
        `━━━━━━━━━━━━━━━━━━`,
        `💰 Tổng cộng: ${U.formatVND(r.total)}${r.vatPct ? ` (VAT ${r.vatPct}%)` : ""}${r.tip ? ` (+Tip ${U.formatShortVND(r.tip)})` : ""}${r.disc ? ` (−Giảm ${U.formatShortVND(r.disc)})` : ""}`,
        `👥 Số người: ${r.count} (${q.mode === "equal" ? "chia đều" : "theo suất"})`,
        ``,
      ];
      if (q.mode === "equal") {
        const each = r.count > 0 ? Math.round(r.total / r.count) : 0;
        const shown = q.round1k ? C.roundNearest(each, 1000) : each;
        lines.push(`👉 Mỗi người: ${U.formatVND(shown)}`);
      } else {
        r.perList.forEach((p) => {
          lines.push(`• ${p.label} (${p.weight} suất): ${U.formatVND(p.shown)}`);
        });
      }
      lines.push(``);
      lines.push(`Tính nhanh bằng Bill550 ✨`);
      const ok = await U.copyText(lines.join("\n"));
      toast(ok ? "Đã copy kết quả! Dán gửi Zalo ngay nhé." : "Không thể sao chép.");
    });

    body.querySelector("#mq-to-group")?.addEventListener("click", () => {
      const group = getActiveGroup();
      if (!group) {
        openCreateGroup();
        return;
      }
      const r = computeQuickResult();
      if (r.total <= 0) {
        toast("Hãy nhập số tiền lớn hơn 0 trước.");
        return;
      }
      const me = getMyMember(group);
      const preset = {
        id: U.uid("exp"),
        title: (q.title || "Bữa ăn nhóm").trim(),
        category: "food",
        date: U.todayISO(),
        currency: "VND",
        exchangeRate: 1,
        subtotal: r.base,
        amount: r.total,
        extraPercent: r.vatPct,
        extraAmount: r.tip,
        discountAmount: r.disc,
        totalVND: r.total,
        payers: [{ memberId: me?.id || group.members[0]?.id || "", amount: r.total }],
        splitType: q.mode === "shares" ? "shares" : "equal",
        participants: group.members.map((m) => m.id),
        splitData: Object.fromEntries(group.members.map((m, i) => [m.id, q.shares[i] ?? 1])),
        items: [],
        note: "Chuyển từ Chia bill lẻ nhanh",
      };
      openNewExpense(preset);
    });
  }

  /* ---- Subview: Activity (Lịch sử hoạt động) ---- */
  function buildActivityListHTML(group) {
    const items = group.activity || [];
    const q = U.removeDiacritics(ui.actSearch || "").toLowerCase().trim();
    const filtered = items
      .map((a, idx) => ({ a, idx }))
      .filter(({ a }) => {
        if (ui.actFilter !== "all" && classifyActivity(a) !== ui.actFilter) return false;
        if (!q) return true;
        return U.removeDiacritics(a.text || "").toLowerCase().includes(q);
      });
    const isFiltered = ui.actFilter !== "all" || Boolean(q);

    return `
      <div class="m-sec-head" style="margin-top:4px;">
        <h2 class="m-sec-title">Nhật ký (${isFiltered ? `${filtered.length}/${items.length}` : items.length})</h2>
        <button type="button" class="btn btn-xs btn-danger-soft" id="m-clear-activity">Xóa hết nhật ký</button>
      </div>
      ${filtered.length === 0 ? `
        <div class="m-card m-empty" style="padding:18px 14px;">
          <div class="em">🔎</div>
          <h3>Không tìm thấy hoạt động phù hợp</h3>
          <p>Thử đổi từ khóa tìm kiếm hoặc chọn danh mục Tất cả.</p>
          <button type="button" class="btn btn-secondary btn-sm" id="m-act-clear-filter">Xóa lọc</button>
        </div>
      ` : `
        <div class="m-card" style="padding:4px 14px;">
          <div class="timeline">
            ${filtered.map(({ a, idx }) => {
              const key = a.id || `__idx_${idx}`;
              return `
              <div class="timeline-item" style="align-items:flex-start;">
                <span class="timeline-icon">${U.escapeHTML(a.icon || "•")}</span>
                <div style="min-width:0;flex:1;">
                  <div class="fs-sm">${U.escapeHTML(a.text)}</div>
                  <div class="fs-xs text-muted">${U.escapeHTML(U.formatTimeAgo(a.ts))}</div>
                </div>
                <button type="button" class="m-icon-btn" style="width:26px;height:26px;font-size:0.72rem;flex-shrink:0;" data-del-activity="${U.escapeHTML(key)}" title="Xóa dòng này" aria-label="Xóa dòng nhật ký">✕</button>
              </div>
              `;
            }).join("")}
          </div>
        </div>
      `}
    `;
  }

  function bindActivityListEvents(container, group) {
    const items = group.activity || [];
    container.querySelectorAll("[data-del-activity]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.delActivity;
        let idx = -1;
        if (key.startsWith("__idx_")) {
          idx = Number(key.slice(6));
        } else {
          idx = (group.activity || []).findIndex((x) => x.id === key);
        }
        if (!Number.isInteger(idx) || idx < 0 || idx >= (group.activity || []).length) return;
        S.snapshot(state);
        group.activity.splice(idx, 1);
        persist();
        render();
        toast("Đã xóa dòng nhật ký.", { onUndo: undoLastAction });
      });
    });

    container.querySelector("#m-act-clear-filter")?.addEventListener("click", () => {
      ui.actSearch = "";
      ui.actFilter = "all";
      const inp = document.getElementById("m-act-search");
      if (inp) inp.value = "";
      document.querySelectorAll("[data-act-filter]").forEach((p) => {
        p.classList.toggle("active", p.dataset.actFilter === "all");
      });
      container.innerHTML = buildActivityListHTML(group);
      bindActivityListEvents(container, group);
    });

    container.querySelector("#m-clear-activity")?.addEventListener("click", () => {
      openConfirmSheet({
        title: "Xóa hết nhật ký hoạt động?",
        message: `Toàn bộ ${items.length} dòng nhật ký trong nhóm "${group.name}" sẽ bị xóa (có thể bấm Hoàn tác).`,
        confirmLabel: "Xóa hết",
        danger: true,
        onConfirm: () => {
          S.snapshot(state);
          group.activity = [];
          persist();
          render();
          toast("Đã xóa hết nhật ký hoạt động.", { onUndo: undoLastAction });
        },
      });
    });
  }

  function renderActivitySubview(body) {
    const group = getActiveGroup();
    if (!group) {
      body.innerHTML = backBtnHtml() + renderNoGroupState();
      bindBackBtn(body);
      bindNoGroupState(body);
      return;
    }
    const items = group.activity || [];
    const actFilterPills = [
      { id: "all", label: "Tất cả" },
      { id: "bill", label: "Hóa đơn" },
      { id: "settle", label: "Thanh toán" },
      { id: "fund", label: "Quỹ" },
      { id: "member", label: "Thành viên" },
    ];
    body.innerHTML = `
      ${backBtnHtml()}
      ${renderGroupStrip()}
      ${items.length === 0 ? `
        <div class="m-card m-empty">
          <div class="em">🕒</div>
          <h3>Chưa có hoạt động nào</h3>
          <p>Mọi thao tác thêm bill, đóng quỹ và thanh toán sẽ hiện tại đây.</p>
        </div>
      ` : `
        <div style="margin-bottom:8px;">
          <input type="search" class="input" id="m-act-search" placeholder="🔎 Tìm trong lịch sử hoạt động..." value="${U.escapeHTML(ui.actSearch)}" style="height:38px;border-radius:13px;font-size:0.84rem;" />
        </div>
        <div class="m-filter-row" id="m-act-filter-pills">
          ${actFilterPills.map((p) => `
            <button type="button" class="m-pill ${ui.actFilter === p.id ? "active" : ""}" data-act-filter="${p.id}">${p.label}</button>
          `).join("")}
        </div>
        <div id="m-activity-list-container">${buildActivityListHTML(group)}</div>
      `}
    `;
    bindBackBtn(body);
    bindGroupStrip(body);

    const updateActivityListOnly = () => {
      const box = body.querySelector("#m-activity-list-container");
      if (!box) return;
      box.innerHTML = buildActivityListHTML(group);
      bindActivityListEvents(box, group);
    };

    body.querySelector("#m-act-search")?.addEventListener("input", (e) => {
      ui.actSearch = e.target.value;
      updateActivityListOnly();
    });

    body.querySelectorAll("[data-act-filter]").forEach((pill) => {
      pill.addEventListener("click", () => {
        ui.actFilter = pill.dataset.actFilter;
        body.querySelectorAll("[data-act-filter]").forEach((p) => p.classList.toggle("active", p === pill));
        updateActivityListOnly();
      });
    });

    const listBox = body.querySelector("#m-activity-list-container");
    if (listBox) bindActivityListEvents(listBox, group);
  }

  /* ------------------------------------------------------------------------
     Main Render Dispatcher
     ------------------------------------------------------------------------ */
  function render() {
    applyTheme();
    renderHeader();
    renderTabbar();

    const body = document.getElementById("m-body");
    if (!body) return;

    if (ui.tab === "home") {
      renderHome(body);
    } else if (ui.tab === "bills") {
      renderBills(body);
    } else if (ui.tab === "debts") {
      renderDebts(body);
    } else if (ui.tab === "more") {
      if (ui.subview === "fund") renderFundSubview(body);
      else if (ui.subview === "members") renderMembersSubview(body);
      else if (ui.subview === "stats") renderStatsSubview(body);
      else if (ui.subview === "quick") renderQuickSubview(body);
      else if (ui.subview === "activity") renderActivitySubview(body);
      else renderMoreHub(body);
    }
  }

  /* ------------------------------------------------------------------------
     Optional Share Link Hash Detection
     ------------------------------------------------------------------------ */
  function checkShareHash() {
    if (!location.hash || !location.hash.startsWith("#share=")) return;
    const shared = U.decodeShareHash(location.hash);
    if (!shared) return;
    openSheet({
      title: "🔗 Nhận nhóm được chia sẻ",
      bodyHtml: `
        <p class="fs-sm" style="margin:0;line-height:1.5;">
          Bạn mở link nhóm <strong>${U.escapeHTML(shared.emoji || "")} ${U.escapeHTML(shared.name)}</strong>
          (${(shared.members || []).length} thành viên, ${(shared.expenses || []).length} hóa đơn).
        </p>
        <p class="fs-xs text-muted" style="margin:0;">Lưu vào máy để xem công nợ, quét VietQR và chỉnh sửa tiếp nhé!</p>
      `,
      footHtml: `
        <button type="button" class="btn btn-secondary flex-1" data-sheet-close id="m-skip-share">Bỏ qua</button>
        <button type="button" class="btn btn-primary flex-1" id="m-import-share">Lưu nhóm về máy</button>
      `,
      onMount: (root) => {
        const clearHash = () => history.replaceState(null, "", location.pathname + location.search);
        root.querySelector("#m-skip-share")?.addEventListener("click", clearHash);
        root.querySelector("#m-import-share")?.addEventListener("click", () => {
          S.snapshot(state);
          shared.id = U.uid("grp");
          state.groups.unshift(shared);
          state.activeGroupId = shared.id;
          ui.tab = "bills";
          ui.subview = null;
          persist();
          clearHash();
          closeSheet();
          render();
          toast(`Đã lưu nhóm "${shared.name}"!`);
        });
      },
    });
  }

  /* ------------------------------------------------------------------------
     Global Wiring & Expose window.BillApp
     ------------------------------------------------------------------------ */
  function startLiveSync(roomCode) {
    if (!window.BillCloud || !window.BillCloud.isConfigured() || !roomCode) return;
    window.BillCloud.subscribePushForRoom?.(roomCode, state.currentUserName);
    window.BillCloud.startRoomAutoPull(roomCode, (remoteGroup, code) => {
      if (!remoteGroup || !remoteGroup.id) return;
      // Skip if user is typing inside an active modal
      if (document.getElementById("modal-root")?.innerHTML.trim()) return;
      const idx = state.groups.findIndex((g) => g.id === remoteGroup.id);
      const curStr = idx >= 0 ? JSON.stringify(state.groups[idx]) : "";
      const nextStr = JSON.stringify(remoteGroup);
      if (curStr === nextStr) return;
      if (idx >= 0) state.groups[idx] = remoteGroup;
      else state.groups.unshift(remoteGroup);
      window.BillCloud.linkGroupRoom(remoteGroup.id, code);
      S.save(state);
      const evts = U.notifyNewSettlementEvents?.(state.groups, {
        onEventClick: (gid) => {
          state.activeGroupId = gid;
          ui.tab = "debts";
          ui.subview = null;
          render();
          setTimeout(() => document.getElementById("m-settlements-sec")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
        },
      }) || [];
      render();
      if (evts.length) toast(`${evts[0].title} ${evts[0].body}`);
      else toast(`🔄 Đã đồng bộ mới từ phòng ${code}`);
    }, 4000);
  }

  function openWhoAreYouRoomPopup(group) {
    if (!group || !(group.members || []).length) return;
    const old = document.getElementById("m-who-room-overlay");
    if (old) old.remove();
    const overlay = document.createElement("div");
    overlay.id = "m-who-room-overlay";
    overlay.style.cssText = "position:fixed;inset:0;z-index:10000;background:rgba(15,23,42,0.65);display:flex;align-items:center;justify-content:center;padding:18px;backdrop-filter:blur(4px);";
    overlay.innerHTML = `
      <div style="background:var(--bg-surface,#fff);color:var(--text-primary,#0f172a);border-radius:22px;max-width:360px;width:100%;padding:22px 18px;box-shadow:0 24px 60px rgba(0,0,0,0.32);text-align:center;">
        <div style="font-size:3rem;line-height:1.1;margin-bottom:6px;">🤨👀</div>
        <h2 style="margin:0 0 6px;font-size:1.35rem;font-weight:900;letter-spacing:-0.01em;">Ê!! CU MÀY LÀ AI</h2>
        <div class="fs-xs text-muted mb-3">Chọn đúng tên của bạn trong nhóm <strong>${U.escapeHTML(group.name)}</strong> để xem thông báo &amp; công nợ chuẩn xác nha!</div>
        <div class="stack-sm" style="gap:8px;max-height:240px;overflow-y:auto;">
          ${group.members.map((m) => `
            <button type="button" class="btn btn-secondary w-full" data-pick-room-who="${U.escapeHTML(m.name)}" style="justify-content:flex-start;gap:10px;padding:10px 14px;border-radius:14px;font-weight:800;">
              ${U.renderAvatarHTML(m, { sizeClass: "avatar-sm", extraStyle: "border:none;" })}
              <span>${U.escapeHTML(m.name)}</span>
            </button>
          `).join("")}
        </div>
        <button type="button" class="btn btn-xs btn-ghost mt-3" id="m-who-room-skip">Để sau</button>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelectorAll("[data-pick-room-who]").forEach((btn) => {
      btn.onclick = () => {
        const picked = btn.dataset.pickRoomWho;
        state.currentUserName = picked;
        persist();
        overlay.remove();
        render();
        toast(`Ok đã nhớ mặt ${picked} rồi nha! 😎`);
      };
    });
    overlay.querySelector("#m-who-room-skip")?.addEventListener("click", () => overlay.remove());
    overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.remove(); });
  }

  function openJoinRoomModal() {
    const old = document.getElementById("m-join-room-overlay");
    if (old) old.remove();
    const overlay = document.createElement("div");
    overlay.id = "m-join-room-overlay";
    overlay.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,0.58);display:flex;align-items:center;justify-content:center;padding:18px;";
    overlay.innerHTML = `
      <div style="background:var(--bg-surface,#fff);color:var(--text-primary,#0f172a);border-radius:20px;max-width:360px;width:100%;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,0.28);">
        <div class="row-between mb-2">
          <h3 style="margin:0;font-size:1.05rem;font-weight:800;">🔑 Tham gia bằng Mã phòng</h3>
          <button type="button" class="btn-icon" id="m-join-close" style="width:30px;height:30px;">✕</button>
        </div>
        <div class="fs-xs text-muted mb-3">Nhập mã phòng bạn bè gửi (VD: <strong>KARA-4829</strong>) để vào nhóm bill ngay lập tức.</div>
        <input class="input" id="m-join-code-input" placeholder="VD: KARA-4829" style="text-transform:uppercase;font-weight:800;text-align:center;letter-spacing:0.06em;margin-bottom:10px;" />
        <div id="m-join-err" class="fs-xs text-neg fw-700 mb-2" style="display:none;"></div>
        <button type="button" class="btn btn-primary w-full" id="m-join-submit">Vào nhóm ngay →</button>
      </div>
    `;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.querySelector("#m-join-close")?.addEventListener("click", close);
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    const inp = overlay.querySelector("#m-join-code-input");
    const errEl = overlay.querySelector("#m-join-err");
    const go = async () => {
      const code = window.BillCloud?.normalizeRoomCode(inp?.value || "");
      if (!code || code.length < 4) {
        if (errEl) { errEl.style.display = "block"; errEl.textContent = "Nhập mã phòng hợp lệ (ít nhất 4 ký tự)."; }
        return;
      }
      try {
        const res = await window.BillCloud.pullRoom(code);
        if (!res || !res.data) throw new Error("Không tìm thấy phòng.");
        const idx = state.groups.findIndex((g) => g.id === res.data.id);
        if (idx >= 0) state.groups[idx] = res.data;
        else state.groups.unshift(res.data);
        state.activeGroupId = res.data.id;
        window.BillCloud.linkGroupRoom(res.data.id, code);
        S.save(state);
        startLiveSync(code);
        close();
        render();
        toast(`☁️ Đã vào phòng ${code}!`);
        openWhoAreYouRoomPopup(res.data);
      } catch (err) {
        if (errEl) { errEl.style.display = "block"; errEl.textContent = err?.message || "Không tìm thấy phòng này."; }
      }
    };
    overlay.querySelector("#m-join-submit")?.addEventListener("click", go);
    inp?.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    setTimeout(() => inp?.focus(), 60);
  }

  async function checkRoomParam() {
    if (!window.BillCloud || !window.BillCloud.isConfigured()) return;
    const params = new URLSearchParams(location.search);
    const paramRoom = params.get("room");
    const roomCode = paramRoom
      ? window.BillCloud.normalizeRoomCode(paramRoom)
      : (state.activeGroupId ? window.BillCloud.getRoomCode(state.activeGroupId) : "");
    if (!roomCode) return;
    if (paramRoom) {
      try {
        const res = await window.BillCloud.pullRoom(roomCode);
        if (res && res.data) {
          const idx = state.groups.findIndex((g) => g.id === res.data.id);
          if (idx >= 0) state.groups[idx] = res.data;
          else state.groups.unshift(res.data);
          state.activeGroupId = res.data.id;
          window.BillCloud.linkGroupRoom(res.data.id, roomCode);
          S.save(state);
          render();
          toast(`☁️ Đã kết nối phòng đồng bộ ${roomCode}!`);
          // Only show the funny identity picker when joining via a shared room link!
          openWhoAreYouRoomPopup(res.data);
        }
      } catch (err) {
        console.warn("Could not pull room:", err);
      }
    }
    startLiveSync(roomCode);
  }

  window.BillApp = {
    toast,
    render,
    getState: () => state,
    openNewExpense,
    openCreateGroup,
    startLiveSync,
  };

  function init() {
    applyTheme();

    // Desktop side fullscreen toggle
    const fsBtn = document.getElementById("stage-fullscreen-btn");
    const stage = document.getElementById("mobile-stage");
    fsBtn?.addEventListener("click", () => {
      if (!stage) return;
      const isFs = stage.classList.toggle("fullscreen");
      fsBtn.textContent = isFs ? "🗗 Thu gọn" : "⛶ Toàn màn hình";
    });

    // Escape closes active bottom sheet or modal
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const sheetOpen = Boolean(document.getElementById("m-sheet-backdrop"));
      if (sheetOpen) {
        closeSheet();
        return;
      }
      const modalOpen = Boolean(document.getElementById("active-modal-backdrop"));
      if (modalOpen) M.close();
    });

    render();

    // First-time onboarding check
    let onboarded = false;
    try {
      onboarded = localStorage.getItem(ONBOARD_KEY) === "1";
    } catch {}
    if (!onboarded) {
      openOnboarding(0);
    }

    checkShareHash();
    checkRoomParam();
    window.BillCloud?.registerServiceWorker?.();
    if (typeof Notification !== "undefined" && Notification.permission === "granted" && state.activeGroupId) {
      const rCode = window.BillCloud?.getRoomCode?.(state.activeGroupId);
      if (rCode) window.BillCloud?.subscribePushForRoom?.(rCode, state.currentUserName);
    }
    if (location.hash === "#debts" && state.groups.length) {
      ui.tab = "debts";
      ui.subview = null;
      render();
      setTimeout(() => document.getElementById("m-settlements-sec")?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    }
    U.notifyNewSettlementEvents?.(state.groups, { seedOnly: true });
    setTimeout(() => {
      U.promptNotificationPermission?.({
        onGranted: () => {
          toast("🔔 Đã bật thông báo đẩy ngay cả khi đóng app!");
          const rCode = state.activeGroupId ? window.BillCloud?.getRoomCode?.(state.activeGroupId) : "";
          if (rCode) window.BillCloud?.subscribePushForRoom?.(rCode, state.currentUserName);
        },
      });
    }, 650);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
