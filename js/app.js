/* ==========================================================================
   Bill550 — Main SPA Controller
   Views: Dashboard | Group (6 tabs) | Quick Split | Settings
   Offline-first, LocalStorage persistence, Undo stack, Share-link import
   ========================================================================== */

window.BillApp = (function () {
  const U = window.BillUtils;
  const C = window.BillCalc;
  const S = window.BillStore;
  const CH = window.BillCharts;
  const M = window.BillModals;

  let state = S.load();

  const ui = {
    groupFilter: "active", // active | owed_to_me | i_owe | archived | all
    groupSearch: "",
    search: "",
    category: "all",
    payer: "all",
    sort: "newest", // newest | oldest | highest
    expSplitType: "all", // all | equal | itemized | exact | percent | shares
    expDatePreset: "all", // all | today | 7d | month | custom
    expDateFrom: "",
    expDateTo: "",
    expMinRaw: "",
    expMaxRaw: "",
    expInvolveMe: false,
    expHasReceipt: false,
    expFromFund: false,
    expMin500k: false,
    expAdvOpen: false,
    debtFilter: "all", // all | mine | i_owe | owed_to_me
    debtMember: "all",
    settleMember: "all",
    settleMethod: "all",
    fundProgressFilter: "all", // all | incomplete | complete
    fundContribMember: "all",
    memberSearch: "",
    memberFilter: "all", // all | pos | neg | zero | missing_bank
    activitySearch: "",
    activityCat: "all", // all | expense | settlement | fund | member
    sidebarOpen: false,
    expandedExpenses: new Set(),
    roundDebts1k: false,
    quick: {
      title: "Bữa ăn nhanh",
      totalRaw: "600000",
      total: 600000,
      vatPct: 0,
      tipRaw: "",
      tip: 0,
      discountRaw: "",
      discount: 0,
      roundStep: 0, // 0 | 1000 | 5000 | 10000
      mode: "equal", // equal | weighted
      peopleCount: 4,
      useCustomNames: false,
      people: [
        { name: "Trung", weight: 1 },
        { name: "Minh", weight: 1 },
        { name: "Linh", weight: 1 },
        { name: "Hương", weight: 1 },
      ],
    },
  };

  const SPLIT_META = {
    equal: { label: "Chia đều", cls: "badge-primary" },
    itemized: { label: "Theo món", cls: "badge-info" },
    exact: { label: "Số tiền", cls: "badge-purple" },
    percent: { label: "%", cls: "badge-warning" },
    shares: { label: "Theo suất", cls: "badge-success" },
  };

  /* ------------------------------------------------------------------------
     Core Helpers: Persist, Theme, Toast, Confirm Modal
     ------------------------------------------------------------------------ */
  function persist() {
    S.save(state);
    if (window.BillCloud && state.activeGroupId) {
      const grp = state.groups.find((g) => g.id === state.activeGroupId);
      if (grp) window.BillCloud.scheduleAutoSync(grp, state.currentUserName);
    }
  }

  function applyTheme(theme) {
    const next = theme === "dark" ? "dark" : "light";
    state.theme = next;
    document.documentElement.setAttribute("data-theme", next);
    const meta = document.getElementById("meta-theme-color");
    if (meta) meta.setAttribute("content", next === "dark" ? "#09101a" : "#0f766e");
    const btn = document.getElementById("theme-toggle-btn");
    if (btn) btn.innerHTML = next === "dark" ? "☀️ Sáng" : "🌙 Tối";
  }

  function toggleTheme() {
    applyTheme(state.theme === "dark" ? "light" : "dark");
    persist();
    if (state.activeView === "settings") render();
  }

  function toast(message, opts = {}) {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = `<span>${U.escapeHTML(message)}</span>`;

    let timer = null;
    const dismiss = () => {
      if (timer) clearTimeout(timer);
      el.remove();
    };

    if (opts.undo) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "Hoàn tác";
      btn.onclick = () => {
        const prev = S.popUndo();
        if (prev) {
          state = prev;
          applyTheme(state.theme);
          persist();
          render();
          dismiss();
          toast("Đã hoàn tác thao tác vừa rồi ✓");
        } else {
          dismiss();
        }
      };
      el.appendChild(btn);
    }

    container.appendChild(el);
    timer = setTimeout(dismiss, opts.duration || (opts.undo ? 5200 : 3200));
  }

  function openConfirmModal({ title, message, confirmLabel = "Xác nhận", cancelLabel = "Hủy", danger = false, onConfirm }) {
    const root = document.getElementById("modal-root");
    root.innerHTML = `
      <div class="modal-backdrop" id="active-modal-backdrop">
        <div class="modal-panel modal-sm" role="dialog" aria-modal="true">
          <div class="modal-head">
            <h2>${U.escapeHTML(title)}</h2>
            <button type="button" class="btn-icon" data-modal-close aria-label="Đóng">✕</button>
          </div>
          <div class="modal-body">
            <p style="margin:0;color:var(--text-secondary);line-height:1.6;">${message}</p>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn btn-secondary" data-modal-close>${U.escapeHTML(cancelLabel)}</button>
            <button type="button" class="btn ${danger ? "btn-danger-soft" : "btn-primary"}" id="confirm-modal-ok">${U.escapeHTML(confirmLabel)}</button>
          </div>
        </div>
      </div>
    `;
    document.body.style.overflow = "hidden";
    const backdrop = document.getElementById("active-modal-backdrop");
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) M.close();
    });
    root.querySelectorAll("[data-modal-close]").forEach((b) => b.addEventListener("click", M.close));
    document.getElementById("confirm-modal-ok").addEventListener("click", () => {
      M.close();
      onConfirm();
    });
  }

  function getActiveGroup() {
    if (!state.activeGroupId) return null;
    return state.groups.find((g) => g.id === state.activeGroupId) || null;
  }

  function getMyMember(group) {
    return S.getGroupMemberForCurrentUser(group, state.currentUserName);
  }

  function normName(name) {
    return U.removeDiacritics(String(name || "")).toLowerCase().trim();
  }

  function collectAllUserNames() {
    const seen = new Map();
    const add = (name) => {
      const clean = String(name || "").trim();
      if (!clean) return;
      const key = normName(clean);
      if (!seen.has(key)) seen.set(key, clean);
    };
    const active = getActiveGroup();
    if (active) {
      for (const m of active.members || []) add(m.name);
    }
    for (const g of state.groups) {
      if (active && g.id === active.id) continue;
      for (const m of g.members || []) add(m.name);
    }
    if (!seen.size) return [];
    return Array.from(seen.values());
  }

  function syncCurrentUserName(renamedFrom, renamedTo) {
    const allNames = collectAllUserNames();
    const curKey = normName(state.currentUserName);
    if (renamedFrom && renamedTo && curKey === normName(renamedFrom)) {
      // Only auto-rename if old name is no longer in any group
      const oldStillExists = state.groups.some((g) => (g.members || []).some((m) => normName(m.name) === curKey));
      if (!oldStillExists) {
        state.currentUserName = renamedTo.trim();
        return;
      }
    }
    const stillExists = allNames.some((n) => normName(n) === curKey);
    if (!stillExists && allNames.length > 0) {
      state.currentUserName = allNames[0];
    }
  }

  function setSidebarOpen(open) {
    ui.sidebarOpen = Boolean(open);
    document.getElementById("sidebar")?.classList.toggle("open", ui.sidebarOpen);
    document.getElementById("sidebar-scrim")?.classList.toggle("open", ui.sidebarOpen);
  }

  function renderAvatarStack(members, max = 5) {
    const list = members || [];
    const shown = list.slice(0, max);
    const extra = list.length - shown.length;
    return `
      <div class="avatar-stack">
        ${shown.map((m) => U.renderAvatarHTML(m, { sizeClass: "avatar-sm" }).replace("<span ", `<span title="${U.escapeHTML(m.name)}" `)).join("")}
        ${extra > 0 ? `<span class="avatar avatar-sm" style="background:var(--bg-surface-hover);color:var(--text-secondary);">+${extra}</span>` : ""}
      </div>
    `;
  }

  function getBudgetState(spent, budget) {
    if (!budget || budget <= 0) return null;
    const rawPct = (spent / budget) * 100;
    const widthPct = Math.min(100, Math.round(rawPct));
    const cls = rawPct > 100 ? "danger" : rawPct > 80 ? "warn" : "";
    return { rawPct: Math.round(rawPct), widthPct, cls };
  }

  function getPayersLabel(exp, memberMap) {
    const payers = (exp.payers || []).filter((p) => Number(p.amount) > 0);
    if (!payers.length) return "Chưa rõ";
    if (payers.length === 1) {
      const pid = payers[0].memberId;
      return pid === C.FUND_ID ? "🏦 Quỹ chung" : (memberMap[pid]?.name || "?");
    }
    return payers
      .map((p) => `${p.memberId === C.FUND_ID ? "Quỹ chung" : (memberMap[p.memberId]?.name || "?")} (${U.formatShortVND(p.amount)})`)
      .join(" + ");
  }

  function getUserExpenseImpact(exp, shares, totalVND, myId) {
    if (!myId) return { text: "", cls: "text-muted" };
    const share = shares[myId] || 0;
    const rawPayers = (exp.payers || []).filter((p) => Number(p.amount) > 0);
    const normPayers = rawPayers.length
      ? C.allocateInteger(totalVND, rawPayers.map((p) => ({ id: p.memberId, weight: Number(p.amount) })))
      : {};
    const paid = normPayers[myId] || 0;
    const net = Math.round(paid - share);
    if (paid === 0 && share === 0) return { text: "Không liên quan", cls: "text-muted" };
    if (net > 0) return { text: `Bạn được hoàn +${U.formatVND(net)}`, cls: "text-pos" };
    if (net < 0) return { text: `Bạn nợ ${U.formatVND(net)}`, cls: "text-neg" };
    return { text: "Đã cân bằng", cls: "text-muted" };
  }

  function resetGroupFilters() {
    ui.search = "";
    ui.category = "all";
    ui.payer = "all";
    ui.expSplitType = "all";
    ui.expDatePreset = "all";
    ui.expDateFrom = "";
    ui.expDateTo = "";
    ui.expMinRaw = "";
    ui.expMaxRaw = "";
    ui.expInvolveMe = false;
    ui.expHasReceipt = false;
    ui.expFromFund = false;
    ui.expMin500k = false;
    ui.expAdvOpen = false;
    ui.debtFilter = "all";
    ui.debtMember = "all";
    ui.settleMember = "all";
    ui.settleMethod = "all";
    ui.fundProgressFilter = "all";
    ui.fundContribMember = "all";
    ui.memberSearch = "";
    ui.memberFilter = "all";
    ui.activitySearch = "";
    ui.activityCat = "all";
  }

  function getExpenseTotalVND(exp) {
    return Math.round(Number(exp.totalVND ?? C.computeExpenseTotal(exp)) || 0);
  }

  function offsetISODate(daysAgo) {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function isExpenseInvolvingMember(exp, shares, memberId) {
    if (!memberId) return false;
    if ((shares[memberId] || 0) > 0) return true;
    return (exp.payers || []).some((p) => p.memberId === memberId && Number(p.amount) > 0);
  }

  function isExpenseDateMatch(exp) {
    const preset = ui.expDatePreset;
    if (preset === "all") return true;
    const d = String(exp.date || "").slice(0, 10);
    if (!d) return preset === "custom" && !ui.expDateFrom && !ui.expDateTo;
    const today = U.todayISO();
    if (preset === "today") return d === today;
    if (preset === "7d") return d >= offsetISODate(6) && d <= today;
    if (preset === "month") return d.slice(0, 7) === today.slice(0, 7);
    if (preset === "custom") {
      if (ui.expDateFrom && d < ui.expDateFrom) return false;
      if (ui.expDateTo && d > ui.expDateTo) return false;
      return true;
    }
    return true;
  }

  function countActiveAdvExpenseFilters() {
    let count = 0;
    if (ui.expSplitType !== "all") count++;
    if (ui.expDatePreset !== "all" && (ui.expDatePreset !== "custom" || ui.expDateFrom || ui.expDateTo)) count++;
    const minVal = ui.expMinRaw.trim() ? U.parseAmount(ui.expMinRaw) : 0;
    const maxVal = ui.expMaxRaw.trim() ? U.parseAmount(ui.expMaxRaw) : 0;
    if (minVal > 0 || maxVal > 0) count++;
    return count;
  }

  function hasAnyExpenseFilter() {
    const minVal = ui.expMinRaw.trim() ? U.parseAmount(ui.expMinRaw) : 0;
    const maxVal = ui.expMaxRaw.trim() ? U.parseAmount(ui.expMaxRaw) : 0;
    return Boolean(
      (ui.search || "").trim() ||
      ui.category !== "all" ||
      ui.payer !== "all" ||
      ui.expInvolveMe ||
      ui.expHasReceipt ||
      ui.expFromFund ||
      ui.expMin500k ||
      ui.expSplitType !== "all" ||
      (ui.expDatePreset !== "all" && (ui.expDatePreset !== "custom" || ui.expDateFrom || ui.expDateTo)) ||
      minVal > 0 ||
      maxVal > 0
    );
  }

  function clearAllExpenseFilters() {
    ui.search = "";
    ui.category = "all";
    ui.payer = "all";
    ui.expSplitType = "all";
    ui.expDatePreset = "all";
    ui.expDateFrom = "";
    ui.expDateTo = "";
    ui.expMinRaw = "";
    ui.expMaxRaw = "";
    ui.expInvolveMe = false;
    ui.expHasReceipt = false;
    ui.expFromFund = false;
    ui.expMin500k = false;
  }

  function classifySettlementMethod(method) {
    const norm = U.removeDiacritics(String(method || "")).toLowerCase();
    if (norm.includes("vietqr") || norm.includes("chuyen khoan") || norm.includes("bank")) return "VietQR";
    if (norm.includes("tien mat") || norm.includes("cash")) return "Tiền mặt";
    if (norm.includes("momo") || norm.includes("zalo") || norm.includes("vi ")) return "MoMo / ZaloPay";
    return String(method || "VietQR");
  }

  function classifyActivity(act) {
    const t = U.removeDiacritics(String(act?.text || "")).toLowerCase();
    const icon = String(act?.icon || "");
    if (/thanh toan|chuyen khoan|vietqr|momo|zalopay/.test(t) || icon === "✅" || icon === "💸") return "settlement";
    if (/dong quy|quy chung|quy nhom|hoan quy|chi tu quy|nap quy/.test(t) || icon === "🏦") return "fund";
    if ((/thanh vien|cap nhat.*ngan hang|doi ten/.test(t) && !/tao nhom/.test(t)) || icon === "👤" || icon === "👋" || icon === "🚪") return "member";
    if (/hoa don|nhan ban|them bill|\bbill\b/.test(t) || ["🍜", "🍻", "🎮", "🏨", "🚗", "🏸", "🛍️", "🧾", "📋"].includes(icon)) return "expense";
    return "other";
  }

  function netHeadline(net) {
    if (net > 0) return { label: `Bạn đang được hoàn +${U.formatVND(net)}`, sub: "Số tiền bạn đã ứng nhiều hơn phần chi của mình", cls: "text-pos" };
    if (net < 0) return { label: `Bạn đang cần trả ${U.formatVND(net)}`, sub: "Bạn có thể chuyển khoản nhanh bằng mã VietQR", cls: "text-neg" };
    return { label: "Cân bằng hoàn hảo ✨", sub: "Không ai nợ ai — sổ sách sạch sẽ!", cls: "" };
  }

  function isMemberReferenced(group, memberId) {
    const inExpenses = (group.expenses || []).some((exp) => {
      if ((exp.payers || []).some((p) => p.memberId === memberId && Number(p.amount) > 0)) return true;
      if (exp.splitType === "equal" && (exp.participants || []).includes(memberId)) return true;
      if (exp.splitType === "itemized" && (exp.items || []).some((it) => (it.memberIds || []).includes(memberId))) return true;
      if ((exp.splitType === "exact" || exp.splitType === "percent" || exp.splitType === "shares") && exp.splitData && Number(exp.splitData[memberId]) > 0) return true;
      return false;
    });
    const inFund = (group.fundContributions || []).some((c) => c.memberId === memberId);
    const inSettlements = (group.settlements || []).some((st) => st.from === memberId || st.to === memberId);
    return { inExpenses, inFund, inSettlements, any: inExpenses || inFund || inSettlements };
  }

  /* ------------------------------------------------------------------------
     Actions
     ------------------------------------------------------------------------ */
  function navigate(view, groupId, tab) {
    state.activeView = view;
    if (groupId !== undefined) state.activeGroupId = groupId;
    if (tab !== undefined) state.activeTab = tab;
    if (view === "group") {
      resetGroupFilters();
    }
    setSidebarOpen(false);
    persist();
    render();
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function openCreateGroup() {
    M.openGroupModal(null, (payload) => {
      const newGroup = {
        id: U.uid("grp"),
        name: payload.name,
        emoji: payload.emoji,
        color: payload.color,
        description: payload.description,
        currency: payload.currency || "VND",
        budget: payload.budget || 0,
        archived: false,
        createdAt: Date.now(),
        fundEnabled: Boolean(payload.fundEnabled),
        fundTargetPerMember: payload.fundTargetPerMember || 0,
        fundHolderId: payload.members?.[0]?.id || "",
        members: payload.members || [],
        fundContributions: [],
        expenses: [],
        settlements: [],
        activity: [],
      };
      S.logActivity(newGroup, newGroup.emoji, `Tạo nhóm "${newGroup.name}" với ${newGroup.members.length} thành viên`);
      state.groups.unshift(newGroup);
      state.activeView = "group";
      state.activeGroupId = newGroup.id;
      state.activeTab = "expenses";
      persist();
      render();
      toast(`Đã tạo nhóm "${newGroup.name}" ✨`);
    });
  }

  function openEditGroup(group) {
    M.openGroupModal(group, (payload) => {
      group.name = payload.name;
      group.emoji = payload.emoji;
      group.description = payload.description;
      group.budget = payload.budget;
      group.currency = payload.currency;
      group.fundEnabled = payload.fundEnabled;
      group.fundTargetPerMember = payload.fundTargetPerMember;
      if (Array.isArray(payload.members)) {
        group.members = payload.members;
        syncCurrentUserName();
      }
      S.logActivity(group, "⚙️", `Cập nhật cài đặt nhóm "${group.name}"`);
      persist();
      render();
      toast("Đã lưu cài đặt nhóm ✓");
    });
  }

  function toggleArchiveGroup(group) {
    S.snapshot(state);
    group.archived = !group.archived;
    S.logActivity(group, group.archived ? "🔒" : "🔓", group.archived ? "Đã chốt sổ / lưu trữ nhóm" : "Đã mở lại nhóm");
    persist();
    render();
    toast(group.archived ? "Đã chốt sổ nhóm!" : "Đã mở lại nhóm!", { undo: true });
  }

  function deleteGroup(group) {
    openConfirmModal({
      title: "Xóa nhóm chi tiêu?",
      message: `Bạn có chắc muốn xóa nhóm <strong>${U.escapeHTML(group.name)}</strong> cùng toàn bộ ${group.expenses.length} hóa đơn? Bạn vẫn có thể Hoàn tác ngay sau đó.`,
      confirmLabel: "Xóa nhóm",
      danger: true,
      onConfirm: () => {
        S.snapshot(state);
        state.groups = state.groups.filter((g) => g.id !== group.id);
        if (state.activeGroupId === group.id) {
          state.activeGroupId = state.groups[0]?.id || null;
          state.activeView = "dashboard";
        }
        persist();
        render();
        toast(`Đã xóa nhóm "${group.name}"`, { undo: true });
      },
    });
  }

  function openScanBill(targetGroup) {
    const group = targetGroup || getActiveGroup();
    if (!group) {
      toast("Hãy tạo hoặc chọn một nhóm trước khi quét hóa đơn.");
      openCreateGroup();
      return;
    }
    if (!window.BillScanner) {
      toast("Bộ quét hóa đơn chưa sẵn sàng.");
      return;
    }
    window.BillScanner.openScanModal(group, (prefill) => {
      const summary = C.computeGroupSummary(group);
      M.openExpenseModal(group, prefill, summary, (draft) => {
        delete draft._fromScan;
        group.expenses.unshift(draft);
        S.logActivity(group, "📷", `Quét bill "${draft.title}" (${U.formatVND(draft.totalVND)})`);
        state.activeView = "group";
        state.activeGroupId = group.id;
        state.activeTab = "expenses";
        persist();
        render();
        toast(`Đã thêm bill quét "${draft.title}" (${U.formatVND(draft.totalVND)}) ✓`);
        const rCode = window.BillCloud?.getRoomCode?.(group.id);
        if (rCode) {
          const payerNames = (draft.payers || []).map((p) => group.members.find((m) => m.id === p.memberId)?.name).filter(Boolean).join(", ") || "Thành viên";
          window.BillCloud.sendRoomPush?.({
            roomCode: rCode,
            title: `🧾 Bill mới: ${draft.title}`,
            body: `[${group.name}] ${payerNames} vừa thêm ${U.formatVND(draft.totalVND)}. Chạm để xem!`,
            tag: `${group.id}:exp:${draft.id}`,
          });
        }
      }, { isNew: true });
    });
  }

  function openNewExpense(targetGroup) {
    const group = targetGroup || getActiveGroup();
    if (!group) {
      toast("Hãy tạo hoặc chọn một nhóm trước khi thêm hóa đơn.");
      openCreateGroup();
      return;
    }
    const summary = C.computeGroupSummary(group);
    M.openExpenseModal(group, null, summary, (draft, _isEdit, targetGroup) => {
      const dest = targetGroup || group;
      dest.expenses.unshift(draft);
      const cat = U.getCategory(draft.category);
      S.logActivity(dest, cat.emoji, `Thêm hóa đơn "${draft.title}" (${U.formatVND(draft.totalVND)})`);
      state.activeView = "group";
      state.activeGroupId = dest.id;
      state.activeTab = "expenses";
      persist();
      render();
      toast(`Đã thêm "${draft.title}" vào "${dest.name}" (${U.formatVND(draft.totalVND)}) ✓`);
      const rCode = window.BillCloud?.getRoomCode?.(dest.id);
      if (rCode) {
        const payerNames = (draft.payers || []).map((p) => dest.members.find((m) => m.id === p.memberId)?.name).filter(Boolean).join(", ") || "Thành viên";
        window.BillCloud.sendRoomPush?.({
          roomCode: rCode,
          title: `🧾 Bill mới: ${draft.title}`,
          body: `[${dest.name}] ${payerNames} vừa thêm ${U.formatVND(draft.totalVND)}. Chạm để xem!`,
          tag: `${dest.id}:exp:${draft.id}`,
        });
      }
    });
  }

  function openEditExpense(group, expId) {
    const exp = group.expenses.find((e) => e.id === expId);
    if (!exp) return;
    const summary = C.computeGroupSummary(group);
    M.openExpenseModal(group, exp, summary, (draft) => {
      const idx = group.expenses.findIndex((e) => e.id === exp.id);
      if (idx >= 0) group.expenses[idx] = draft;
      S.logActivity(group, "✏️", `Sửa hóa đơn "${draft.title}" (${U.formatVND(draft.totalVND)})`);
      persist();
      render();
      toast("Đã cập nhật hóa đơn ✓");
    });
  }

  function duplicateExpense(group, expId) {
    const orig = group.expenses.find((e) => e.id === expId);
    if (!orig) return;
    S.snapshot(state);
    const copy = JSON.parse(JSON.stringify(orig));
    copy.id = U.uid("exp");
    copy.title = `${orig.title} (bản sao)`;
    copy.date = U.todayISO();
    copy.createdAt = Date.now();
    if (Array.isArray(copy.items)) {
      copy.items = copy.items.map((it) => ({ ...it, id: U.uid("item") }));
    }
    group.expenses.unshift(copy);
    S.logActivity(group, "📋", `Nhân bản hóa đơn "${orig.title}"`);
    persist();
    render();
    toast("Đã nhân bản hóa đơn!", { undo: true });
  }

  function deleteExpense(group, expId) {
    const idx = group.expenses.findIndex((e) => e.id === expId);
    if (idx < 0) return;
    const removed = group.expenses[idx];
    openConfirmModal({
      title: `Xóa hóa đơn "${removed.title}"?`,
      message: `Bạn có chắc chắn muốn xóa hóa đơn <strong>"${U.escapeHTML(removed.title)}"</strong> (${U.formatVND(removed.totalVND ?? removed.amount)}) khỏi nhóm <strong>"${U.escapeHTML(group.name)}"</strong> không? (Vẫn có thể bấm Hoàn tác ngay sau khi xóa.)`,
      confirmLabel: "Xóa hóa đơn",
      danger: true,
      onConfirm: () => {
        const curIdx = group.expenses.findIndex((e) => e.id === expId);
        if (curIdx < 0) return;
        S.snapshot(state);
        group.expenses.splice(curIdx, 1);
        S.logActivity(group, "🗑️", `Xóa hóa đơn "${removed.title}" (${U.formatVND(removed.totalVND ?? removed.amount)})`);
        persist();
        render();
        toast(`Đã xóa "${removed.title}"`, { undo: true });
      },
    });
  }

  function openMemberEditor(group, existingMember) {
    M.openMemberModal(existingMember, (saved) => {
      if (existingMember) {
        const prevName = existingMember.name;
        const idx = group.members.findIndex((m) => m.id === existingMember.id);
        if (idx >= 0) {
          group.members[idx] = {
            ...group.members[idx],
            ...saved,
            avatarEmoji: typeof saved.avatarEmoji === "string" ? saved.avatarEmoji : "",
            avatarImage: typeof saved.avatarImage === "string" ? saved.avatarImage : "",
          };
        }
        syncCurrentUserName(prevName, saved.name);
        S.logActivity(group, "👤", `Cập nhật thông tin thành viên ${saved.name}`);
        toast(`Đã cập nhật ${saved.name} ✓`);
      } else {
        group.members.push(saved);
        S.logActivity(group, "👋", `Thêm thành viên mới: ${saved.name}`);
        toast(`Đã thêm ${saved.name} vào nhóm ✓`);
      }
      persist();
      render();
    });
  }

  function deleteMember(group, memberId) {
    const member = group.members.find((m) => m.id === memberId);
    if (!member) return;
    if (group.members.length <= 2) {
      toast("Nhóm phải có ít nhất 2 thành viên nên không thể xóa.");
      return;
    }
    const ref = isMemberReferenced(group, memberId);
    if (ref.any) {
      const parts = [];
      if (ref.inExpenses) parts.push("hóa đơn");
      if (ref.inFund) parts.push("đóng quỹ");
      if (ref.inSettlements) parts.push("lịch sử thanh toán");
      toast(`Không thể xóa ${member.name} vì đang có trong ${parts.join(", ")}. Hãy gỡ khỏi các mục đó trước.`);
      return;
    }
    S.snapshot(state);
    group.members = group.members.filter((m) => m.id !== memberId);
    syncCurrentUserName();
    S.logActivity(group, "🚪", `Xóa thành viên ${member.name} khỏi nhóm`);
    persist();
    render();
    toast(`Đã xóa ${member.name}`, { undo: true });
  }

  function editSettlement(group, stId) {
    const st = (group.settlements || []).find((s) => s.id === stId);
    if (!st) return;
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m.name]));
    M.openEditSettlementModal(group, st, (updated) => {
      const idx = (group.settlements || []).findIndex((s) => s.id === stId);
      if (idx < 0) return;
      S.snapshot(state);
      group.settlements[idx] = { ...group.settlements[idx], ...updated };
      S.logActivity(group, "✏️", `Sửa thanh toán ${U.formatVND(updated.amount)} (${memberMap[updated.from] || "?"} → ${memberMap[updated.to] || "?"})`);
      persist();
      render();
      toast("Đã cập nhật khoản thanh toán ✓", { undo: true });
    });
  }

  function deleteSettlement(group, stId) {
    const st = (group.settlements || []).find((s) => s.id === stId);
    if (!st) return;
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m.name]));
    S.snapshot(state);
    group.settlements = group.settlements.filter((s) => s.id !== stId);
    S.logActivity(group, "↩️", `Xóa thanh toán ${U.formatVND(st.amount)} (${memberMap[st.from] || "?"} → ${memberMap[st.to] || "?"})`);
    persist();
    render();
    toast("Đã xóa khoản thanh toán", { undo: true });
  }

  function editFundContribution(group, fcId) {
    const fc = (group.fundContributions || []).find((c) => c.id === fcId);
    if (!fc) return;
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m.name]));
    M.openFundModal(group, (updated) => {
      const idx = (group.fundContributions || []).findIndex((c) => c.id === fcId);
      if (idx < 0) return;
      S.snapshot(state);
      group.fundContributions[idx] = { ...group.fundContributions[idx], ...updated };
      S.logActivity(group, "✏️", `Sửa khoản đóng quỹ ${U.formatVND(updated.amount)} của ${memberMap[updated.memberId] || "?"}`);
      persist();
      render();
      toast("Đã cập nhật khoản đóng quỹ ✓", { undo: true });
    }, fc);
  }

  function deleteFundContribution(group, fcId) {
    const fc = (group.fundContributions || []).find((c) => c.id === fcId);
    if (!fc) return;
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m.name]));
    S.snapshot(state);
    group.fundContributions = group.fundContributions.filter((c) => c.id !== fcId);
    S.logActivity(group, "↩️", `Xóa khoản đóng quỹ ${U.formatVND(fc.amount)} của ${memberMap[fc.memberId] || "?"}`);
    persist();
    render();
    toast("Đã xóa khoản đóng quỹ", { undo: true });
  }

  function deleteActivityItem(group, actIdOrIdx) {
    if (!Array.isArray(group.activity) || !group.activity.length) return;
    let idx = -1;
    if (typeof actIdOrIdx === "string" && actIdOrIdx) {
      idx = group.activity.findIndex((a) => a.id === actIdOrIdx);
    }
    if (idx < 0 && Number.isInteger(Number(actIdOrIdx))) {
      const num = Number(actIdOrIdx);
      if (num >= 0 && num < group.activity.length) idx = num;
    }
    if (idx < 0) return;
    S.snapshot(state);
    group.activity.splice(idx, 1);
    persist();
    render();
    toast("Đã xóa mục nhật ký", { undo: true });
  }

  function clearAllActivity(group) {
    const count = (group.activity || []).length;
    if (!count) return;
    S.snapshot(state);
    group.activity = [];
    persist();
    render();
    toast(`Đã xóa hết ${count} mục nhật ký`, { undo: true });
  }

  /* ------------------------------------------------------------------------
     Shell Renderers: Sidebar, Topbar, Bottom Nav, Print Header
     ------------------------------------------------------------------------ */
  function renderSidebar() {
    const nav = document.getElementById("sidebar-nav");
    const whoSelect = document.getElementById("whoami-select");

    const activeGrp = state.activeView === "group" ? getActiveGroup() : null;
    if (activeGrp && (activeGrp.members || []).length > 0) {
      const activeNames = [];
      const activeKeys = new Set();
      for (const m of activeGrp.members) {
        const clean = String(m.name || "").trim();
        const k = normName(clean);
        if (clean && !activeKeys.has(k)) {
          activeKeys.add(k);
          activeNames.push(clean);
        }
      }
      const otherNames = collectAllUserNames().filter((n) => !activeKeys.has(normName(n)));
      const curKey = normName(state.currentUserName);
      const optHTML = (name) => `<option value="${U.escapeHTML(name)}" ${normName(name) === curKey ? "selected" : ""}>${U.escapeHTML(name)}</option>`;
      whoSelect.innerHTML = `<optgroup label="${U.escapeHTML(activeGrp.name)}">${activeNames.map(optHTML).join("")}</optgroup>` +
        (otherNames.length ? `<optgroup label="Nhóm khác">${otherNames.map(optHTML).join("")}</optgroup>` : "");
    } else {
      const allNames = collectAllUserNames();
      const curKey = normName(state.currentUserName);
      whoSelect.innerHTML = allNames.length
        ? allNames.map((name) => `<option value="${U.escapeHTML(name)}" ${normName(name) === curKey ? "selected" : ""}>${U.escapeHTML(name)}</option>`).join("")
        : `<option value="">Chưa có thành viên</option>`;
    }

    const activeGroups = state.groups.filter((g) => !g.archived);
    const archivedGroups = state.groups.filter((g) => g.archived);

    const renderGroupNavItem = (g) => {
      const summary = C.computeGroupSummary(g);
      const me = getMyMember(g);
      const bal = me ? (summary.balances[me.id] || 0) : 0;
      const isAct = state.activeView === "group" && state.activeGroupId === g.id;
      const metaCls = bal > 0 ? "pos" : bal < 0 ? "neg" : "";
      const metaTxt = bal > 0 ? `+${U.formatShortVND(bal)}` : bal < 0 ? U.formatShortVND(bal) : "✓";
      return `
        <button type="button" class="nav-item ${isAct ? "active" : ""}" data-nav-group="${g.id}" style="${g.archived ? "opacity:0.68;" : ""}">
          <span class="group-dot" style="background:${U.escapeHTML(g.color || "#0f766e")}1a;">${g.emoji || "🧾"}</span>
          <span class="truncate flex-1">${U.escapeHTML(g.name)}</span>
          <span class="nav-meta money ${metaCls}">${metaTxt}</span>
        </button>
      `;
    };

    nav.innerHTML = `
      <button type="button" class="nav-item ${state.activeView === "dashboard" ? "active" : ""}" data-nav-view="dashboard">
        <span class="nav-icon">🏠</span>
        <span>Tổng quan</span>
      </button>
      <button type="button" class="nav-item ${state.activeView === "quick-split" ? "active" : ""}" data-nav-view="quick-split">
        <span class="nav-icon">⚡</span>
        <span>Chia bill nhanh</span>
      </button>
      <button type="button" class="nav-item ${state.activeView === "settings" ? "active" : ""}" data-nav-view="settings">
        <span class="nav-icon">⚙️</span>
        <span>Cài đặt & Sao lưu</span>
      </button>

      <div class="nav-section-label">
        <span>Nhóm đang mở (${activeGroups.length})</span>
        <button type="button" id="sidebar-new-group" title="Tạo nhóm mới">＋ Tạo</button>
      </div>
      ${activeGroups.length
        ? activeGroups.map(renderGroupNavItem).join("")
        : `<div class="fs-xs text-muted" style="padding:8px 12px;">Chưa có nhóm nào. Bấm "+ Tạo" để bắt đầu!</div>`
      }

      ${archivedGroups.length ? `
        <div class="nav-section-label">
          <span>Đã chốt sổ (${archivedGroups.length})</span>
        </div>
        ${archivedGroups.map(renderGroupNavItem).join("")}
      ` : ""}
    `;

    nav.querySelectorAll("[data-nav-view]").forEach((btn) => {
      btn.onclick = () => navigate(btn.dataset.navView);
    });
    nav.querySelectorAll("[data-nav-group]").forEach((btn) => {
      btn.onclick = () => navigate("group", btn.dataset.navGroup, state.activeView === "group" && state.activeGroupId === btn.dataset.navGroup ? state.activeTab : "expenses");
    });
    document.getElementById("sidebar-new-group").onclick = openCreateGroup;
  }

  function renderTopbar() {
    const titleEl = document.getElementById("topbar-title");
    const subEl = document.getElementById("topbar-subtitle");
    const actionsEl = document.getElementById("topbar-actions");

    if (state.activeView === "dashboard") {
      titleEl.textContent = "Tổng quan";
      subEl.textContent = `Xin chào ${state.currentUserName} · ${state.groups.filter((g) => !g.archived).length} nhóm đang mở`;
      actionsEl.innerHTML = `
        <button type="button" class="btn btn-sm btn-secondary hide-mobile" id="tb-quick">⚡ Chia nhanh</button>
        <button type="button" class="btn btn-sm btn-primary" id="tb-new-group">＋ Tạo nhóm</button>
      `;
      document.getElementById("tb-quick")?.addEventListener("click", () => navigate("quick-split"));
      document.getElementById("tb-new-group")?.addEventListener("click", openCreateGroup);
      return;
    }

    if (state.activeView === "quick-split") {
      titleEl.textContent = "Chia bill nhanh";
      subEl.textContent = "Máy tính chia tiền tức thì — không cần tạo nhóm";
      actionsEl.innerHTML = `
        <button type="button" class="btn btn-sm btn-secondary" id="tb-back-home">← Tổng quan</button>
      `;
      document.getElementById("tb-back-home")?.addEventListener("click", () => navigate("dashboard"));
      return;
    }

    if (state.activeView === "settings") {
      titleEl.textContent = "Cài đặt & Sao lưu";
      subEl.textContent = "Dữ liệu lưu cục bộ trên thiết bị của bạn";
      actionsEl.innerHTML = `
        <button type="button" class="btn btn-sm btn-secondary" id="tb-back-home">← Tổng quan</button>
      `;
      document.getElementById("tb-back-home")?.addEventListener("click", () => navigate("dashboard"));
      return;
    }

    const group = getActiveGroup();
    if (!group) {
      navigate("dashboard");
      return;
    }
    titleEl.textContent = `${group.emoji || ""} ${group.name}`;
    subEl.textContent = `${group.members.length} thành viên · ${group.expenses.length} hóa đơn${group.archived ? " · Đã chốt sổ" : ""}`;
    actionsEl.innerHTML = `
      <button type="button" class="btn btn-sm btn-soft" id="tb-scan-bill" title="Chụp / tải ảnh hóa đơn tự động điền món">📷 Quét bill</button>
      <button type="button" class="btn btn-sm btn-secondary hide-mobile" id="tb-share">📤 Báo cáo</button>
      <button type="button" class="btn btn-sm btn-primary" id="tb-add-exp">＋ Hóa đơn</button>
    `;
    document.getElementById("tb-scan-bill")?.addEventListener("click", () => openScanBill(group));
    document.getElementById("tb-share")?.addEventListener("click", () => {
      M.openShareModal(group, C.computeGroupSummary(group), state.debtMode === "simplified");
    });
    document.getElementById("tb-add-exp")?.addEventListener("click", () => openNewExpense(group));
  }

  function renderBottomNav() {
    const bn = document.getElementById("bottom-nav");
    const group = getActiveGroup() || state.groups[0] || null;
    const isHome = state.activeView === "dashboard";
    const isExp = state.activeView === "group" && state.activeTab === "expenses";
    const isDebts = state.activeView === "group" && state.activeTab === "debts";
    const isQuick = state.activeView === "quick-split";

    bn.innerHTML = `
      <button type="button" class="${isHome ? "active" : ""}" data-bn="home">
        <span class="bn-icon">🏠</span><span>Tổng quan</span>
      </button>
      <button type="button" class="${isExp ? "active" : ""}" data-bn="expenses">
        <span class="bn-icon">🧾</span><span>Hóa đơn</span>
      </button>
      <button type="button" class="bn-add" data-bn="add" aria-label="Thêm hóa đơn">＋</button>
      <button type="button" class="${isDebts ? "active" : ""}" data-bn="debts">
        <span class="bn-icon">💸</span><span>Công nợ</span>
      </button>
      <button type="button" class="${isQuick ? "active" : ""}" data-bn="quick">
        <span class="bn-icon">⚡</span><span>Nhanh</span>
      </button>
    `;

    bn.querySelector("[data-bn='home']").onclick = () => navigate("dashboard");
    bn.querySelector("[data-bn='expenses']").onclick = () => group ? navigate("group", group.id, "expenses") : openCreateGroup();
    bn.querySelector("[data-bn='add']").onclick = () => group ? openNewExpense(group) : openCreateGroup();
    bn.querySelector("[data-bn='debts']").onclick = () => group ? navigate("group", group.id, "debts") : openCreateGroup();
    bn.querySelector("[data-bn='quick']").onclick = () => navigate("quick-split");
  }

  function renderPrintHeader() {
    const el = document.getElementById("print-header");
    const nowStr = new Date().toLocaleString("vi-VN");
    const group = state.activeView === "group" ? getActiveGroup() : null;
    if (group) {
      const summary = C.computeGroupSummary(group);
      el.innerHTML = `
        <div class="row-between">
          <div>
            <strong style="font-size:16px;">Bill550 — Báo cáo nhóm: ${U.escapeHTML(group.emoji || "")} ${U.escapeHTML(group.name)}</strong>
            <div style="font-size:11px;color:#475569;">${U.escapeHTML(group.description || "")}</div>
          </div>
          <div style="text-align:right;font-size:11px;color:#475569;">
            <div>Xuất lúc: ${nowStr}</div>
            <div>Tổng chi: <strong>${U.formatVND(summary.totalSpent)}</strong> · ${group.members.length} thành viên</div>
          </div>
        </div>
      `;
    } else {
      el.innerHTML = `
        <div class="row-between">
          <strong style="font-size:16px;">Bill550 — Tổng hợp chi tiêu</strong>
          <span style="font-size:11px;color:#475569;">Xuất lúc: ${nowStr}</span>
        </div>
      `;
    }
  }

  /* ------------------------------------------------------------------------
     VIEW 1: DASHBOARD
     ------------------------------------------------------------------------ */
  function renderDashboard(container) {
    let totalNet = 0;
    let totalOwedToMe = 0;
    let totalIOwe = 0;
    let totalSpentAll = 0;
    let totalExpenses = 0;
    let totalPendingDebts = 0;

    const groupStats = state.groups.map((g) => {
      const summary = C.computeGroupSummary(g);
      const me = getMyMember(g);
      const bal = me ? (summary.balances[me.id] || 0) : 0;
      totalNet += bal;
      if (bal > 0) totalOwedToMe += bal;
      else if (bal < 0) totalIOwe += -bal;
      totalSpentAll += summary.totalSpent;
      totalExpenses += g.expenses.length;
      if (!g.archived) totalPendingDebts += summary.simplifiedDebts.length;
      return { g, summary, bal };
    });

    const openCount = state.groups.filter((g) => !g.archived).length;
    const archivedCount = state.groups.filter((g) => g.archived).length;
    const owedToMeCount = groupStats.filter(({ bal }) => bal > 0).length;
    const iOweCount = groupStats.filter(({ bal }) => bal < 0).length;
    const headline = netHeadline(totalNet);

    container.innerHTML = `
      <section class="hero-banner">
        <div class="hero-top">
          <div>
            <div class="hero-label">Cân đối của ${U.escapeHTML(state.currentUserName)} trên toàn bộ nhóm (${state.groups.length})</div>
            <div class="hero-amount money">${totalNet > 0 ? `+${U.formatVND(totalNet)}` : U.formatVND(totalNet)}</div>
            <div class="hero-hint">${U.escapeHTML(headline.label)} · ${U.escapeHTML(headline.sub)}</div>
          </div>
          <div class="row-wrap no-print">
            ${(() => {
              const cnt = M.countPendingNotifications ? M.countPendingNotifications(state.groups, state.currentUserName) : 0;
              return `<button type="button" class="btn btn-sm" style="background:rgba(255,255,255,0.18);color:#fff;border:1px solid rgba(255,255,255,0.28);gap:6px;" id="dash-hero-notif">🔔 Thông báo ${cnt > 0 ? `<span style="background:#ef4444;color:#fff;border-radius:99px;padding:1px 6px;font-size:0.72rem;font-weight:800;">${cnt}</span>` : ""}</button>`;
            })()}
            <button type="button" class="btn btn-sm" style="background:rgba(255,255,255,0.18);color:#fff;border:1px solid rgba(255,255,255,0.28);" id="dash-hero-quick">⚡ Chia bill nhanh</button>
            <button type="button" class="btn btn-sm" style="background:#fff;color:#0f766e;" id="dash-hero-new">＋ Tạo nhóm mới</button>
          </div>
        </div>
        <div class="hero-metrics">
          <div class="hero-metric">
            <span>Tổng đã chi</span>
            <strong class="money">${U.formatVND(totalSpentAll)}</strong>
          </div>
          <div class="hero-metric">
            <span>Nhóm đang mở</span>
            <strong>${openCount} nhóm</strong>
          </div>
          <div class="hero-metric">
            <span>Khoản cần thanh toán</span>
            <strong>${totalPendingDebts} giao dịch</strong>
          </div>
        </div>
      </section>

      <section class="grid grid-4 mb-4">
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--color-success-50);color:var(--color-success-600);">↗</div>
          <div class="stat-label">Được hoàn lại</div>
          <div class="stat-value money text-pos">+${U.formatVND(totalOwedToMe)}</div>
          <div class="stat-foot">Từ các nhóm bạn ứng trước</div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--color-danger-50);color:var(--color-danger-600);">↙</div>
          <div class="stat-label">Đang cần trả</div>
          <div class="stat-value money text-neg">-${U.formatVND(totalIOwe)}</div>
          <div class="stat-foot">Sẵn sàng quét VietQR</div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--color-info-50);color:var(--color-info-600);">🧾</div>
          <div class="stat-label">Tổng hóa đơn</div>
          <div class="stat-value money">${totalExpenses}</div>
          <div class="stat-foot">Trên ${state.groups.length} nhóm</div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--color-purple-50);color:var(--color-purple-600);">🔒</div>
          <div class="stat-label">Đã chốt sổ</div>
          <div class="stat-value money">${archivedCount}</div>
          <div class="stat-foot">Nhóm đã lưu trữ</div>
        </div>
      </section>

      <section class="mb-4">
        <div class="row-between mb-3" style="flex-wrap:wrap;gap:10px;">
          <h2 style="margin:0;font-size:1.1rem;font-weight:800;">Danh sách nhóm</h2>
          <div class="compact-filter-bar no-print" style="margin-bottom:0;">
            <input class="input" id="dash-group-search" type="search" placeholder="🔎 Tìm nhóm, thành viên..." value="${U.escapeHTML(ui.groupSearch)}" style="width:220px;height:34px;font-size:0.82rem;" />
            <div class="filter-chip-row" id="dash-group-filter">
              <button type="button" data-filter="active" class="filter-chip ${ui.groupFilter === "active" ? "active" : ""}">Đang mở <span class="chip-count">${openCount}</span></button>
              <button type="button" data-filter="owed_to_me" class="filter-chip ${ui.groupFilter === "owed_to_me" ? "active" : ""}">Tôi nhận lại <span class="chip-count">${owedToMeCount}</span></button>
              <button type="button" data-filter="i_owe" class="filter-chip ${ui.groupFilter === "i_owe" ? "active" : ""}">Tôi cần trả <span class="chip-count">${iOweCount}</span></button>
              <button type="button" data-filter="archived" class="filter-chip ${ui.groupFilter === "archived" ? "active" : ""}">Đã chốt <span class="chip-count">${archivedCount}</span></button>
              <button type="button" data-filter="all" class="filter-chip ${ui.groupFilter === "all" ? "active" : ""}">Tất cả <span class="chip-count">${state.groups.length}</span></button>
            </div>
          </div>
        </div>

        <div id="dash-groups-wrap"></div>
      </section>

      <section class="grid grid-2 no-print">
        <div class="card row" style="gap:16px;align-items:center;cursor:pointer;" id="cta-create-group">
          <div class="group-emoji" style="background:var(--color-primary-50);color:var(--color-primary-700);">✨</div>
          <div class="flex-1">
            <h3 class="card-title">Tạo nhóm mới</h3>
            <p class="card-subtitle">Quản lý chi tiêu dài ngày, quỹ chung, chia theo món và tối ưu chuyển khoản.</p>
          </div>
          <span class="fw-800 text-muted">→</span>
        </div>
        <div class="card row" style="gap:16px;align-items:center;cursor:pointer;" id="cta-quick-split">
          <div class="group-emoji" style="background:var(--color-warning-50);color:var(--color-warning-600);">⚡</div>
          <div class="flex-1">
            <h3 class="card-title">Chia bill nhanh</h3>
            <p class="card-subtitle">Tính tiền tức thì kèm VAT, tip, giảm giá, làm tròn tiền mặt và copy gửi Zalo.</p>
          </div>
          <span class="fw-800 text-muted">→</span>
        </div>
      </section>
    `;

    const drawGroups = () => {
      const wrap = document.getElementById("dash-groups-wrap");
      if (!wrap) return;
      const q = U.removeDiacritics(ui.groupSearch || "").toLowerCase().trim();
      const filtered = groupStats.filter(({ g, bal }) => {
        if (ui.groupFilter === "active" && g.archived) return false;
        if (ui.groupFilter === "archived" && !g.archived) return false;
        if (ui.groupFilter === "owed_to_me" && !(bal > 0)) return false;
        if (ui.groupFilter === "i_owe" && !(bal < 0)) return false;
        if (q) {
          const hay = U.removeDiacritics([
            g.name,
            g.description || "",
            ...(g.members || []).map((m) => m.name || ""),
          ].join(" ")).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const isFiltered = Boolean(q) || ui.groupFilter !== "active";
      const summaryHtml = (q || ui.groupFilter !== "all") && state.groups.length > 0
        ? `
          <div class="filter-summary-bar mb-3 no-print">
            <span>Đang hiển thị <strong>${filtered.length}</strong> / ${state.groups.length} nhóm${q ? ` · từ khóa “${U.escapeHTML(ui.groupSearch.trim())}”` : ""}</span>
            ${isFiltered ? `<button type="button" class="filter-clear-btn" id="dash-clear-filters">✕ Xóa bộ lọc</button>` : ""}
          </div>
        `
        : "";

      if (!filtered.length) {
        const emptyTitle = q
          ? "Không tìm thấy nhóm phù hợp"
          : ui.groupFilter === "archived"
            ? "Chưa có nhóm nào đã chốt sổ"
            : ui.groupFilter === "owed_to_me"
              ? "Không có nhóm nào bạn đang nhận lại"
              : ui.groupFilter === "i_owe"
                ? "Tuyệt vời! Bạn không nợ nhóm nào"
                : "Chưa có nhóm chi tiêu nào";
        const emptyDesc = q
          ? "Hãy thử đổi từ khóa tìm kiếm hoặc chọn bộ lọc khác."
          : ui.groupFilter === "archived"
            ? "Khi chuyến đi hoặc buổi tụ tập đã thanh toán xong, bạn có thể chốt sổ nhóm để lưu trữ gọn gàng."
            : (ui.groupFilter === "owed_to_me" || ui.groupFilter === "i_owe")
              ? "Số dư của bạn ở các nhóm hiện không thuộc trạng thái này."
              : "Tạo nhóm đầu tiên cho chuyến đi, hội nhậu, phòng trọ hoặc câu lạc bộ thể thao của bạn.";
        wrap.innerHTML = `
          ${summaryHtml}
          <div class="card empty-state">
            <div class="empty-emoji">${q ? "🔍" : ui.groupFilter === "archived" ? "🔒" : ui.groupFilter === "i_owe" ? "🎉" : "🧳"}</div>
            <h3>${emptyTitle}</h3>
            <p>${emptyDesc}</p>
            ${isFiltered && state.groups.length
              ? `<button type="button" class="btn btn-secondary" id="dash-empty-reset">Xem nhóm đang mở</button>`
              : ui.groupFilter !== "archived"
                ? `<button type="button" class="btn btn-primary" id="empty-create-group">＋ Tạo nhóm đầu tiên</button>`
                : ""
            }
          </div>
        `;
        document.getElementById("empty-create-group")?.addEventListener("click", openCreateGroup);
        const resetDash = () => {
          ui.groupSearch = "";
          ui.groupFilter = "active";
          const inp = document.getElementById("dash-group-search");
          if (inp) inp.value = "";
          container.querySelectorAll("#dash-group-filter [data-filter]").forEach((b) => {
            b.classList.toggle("active", b.dataset.filter === ui.groupFilter);
          });
          drawGroups();
        };
        document.getElementById("dash-clear-filters")?.addEventListener("click", resetDash);
        document.getElementById("dash-empty-reset")?.addEventListener("click", resetDash);
        return;
      }

      wrap.innerHTML = `
        ${summaryHtml}
        <div class="grid grid-3">
          ${filtered.map(({ g, summary, bal }) => {
            const budgetInfo = getBudgetState(summary.totalSpent, g.budget);
            const balBadge = bal > 0
              ? `<span class="badge badge-success money">Được hoàn +${U.formatVND(bal)}</span>`
              : bal < 0
                ? `<span class="badge badge-danger money">Cần trả ${U.formatVND(bal)}</span>`
                : `<span class="badge">Cân bằng ✓</span>`;
            return `
              <button type="button" class="group-card" data-open-group="${g.id}">
                <div class="group-card-head">
                  <div class="group-emoji" style="background:${U.escapeHTML(g.color || "#0f766e")}18;">${g.emoji || "🧾"}</div>
                  <div class="flex-1" style="min-width:0;">
                    <div class="row" style="justify-content:space-between;gap:6px;">
                      <h3 class="group-card-title truncate">${U.escapeHTML(g.name)}</h3>
                      ${g.archived ? `<span class="badge">🔒 Đã chốt</span>` : ""}
                    </div>
                    <div class="group-card-sub truncate">${U.escapeHTML(g.description || `${g.members.length} thành viên · ${g.expenses.length} hóa đơn`)}</div>
                  </div>
                </div>

                <div class="row-between">
                  <div>
                    <div class="fs-xs text-muted">Tổng chi tiêu</div>
                    <div class="fw-800 money" style="font-size:1.15rem;">${U.formatVND(summary.totalSpent)}</div>
                  </div>
                  ${balBadge}
                </div>

                ${budgetInfo ? `
                  <div>
                    <div class="row-between fs-xs text-muted mb-2">
                      <span>Ngân sách ${U.formatShortVND(g.budget)}</span>
                      <span class="fw-700 ${budgetInfo.cls === "danger" ? "text-neg" : budgetInfo.cls === "warn" ? "text-warn" : ""}">${budgetInfo.rawPct}%</span>
                    </div>
                    <div class="budget-bar">
                      <div class="budget-bar-fill ${budgetInfo.cls}" style="width:${budgetInfo.widthPct}%;"></div>
                    </div>
                  </div>
                ` : ""}

                <div class="row-between" style="margin-top:auto;">
                  ${renderAvatarStack(g.members, 5)}
                  <span class="fs-xs text-muted fw-700">${g.expenses.length} bill${g.fundEnabled ? " · 🏦 Quỹ" : ""}</span>
                </div>
              </button>
            `;
          }).join("")}
        </div>
      `;

      document.getElementById("dash-clear-filters")?.addEventListener("click", () => {
        ui.groupSearch = "";
        ui.groupFilter = "active";
        const inp = document.getElementById("dash-group-search");
        if (inp) inp.value = "";
        container.querySelectorAll("#dash-group-filter [data-filter]").forEach((b) => {
          b.classList.toggle("active", b.dataset.filter === ui.groupFilter);
        });
        drawGroups();
      });
      wrap.querySelectorAll("[data-open-group]").forEach((btn) => {
        btn.onclick = () => navigate("group", btn.dataset.openGroup, "expenses");
      });
    };

    document.getElementById("dash-hero-notif")?.addEventListener("click", () => {
      const pending = M.getPendingNotifications ? M.getPendingNotifications(state.groups, state.currentUserName) : [];
      if (!state.groups.length) {
        toast("Chưa có nhóm chi tiêu nào.");
        return;
      }
      const targetGroupId = (pending.length > 0 && pending[0].group)
        ? pending[0].group.id
        : (state.activeGroupId || state.groups[0].id);
      navigate("group", targetGroupId, "debts");
      setTimeout(() => {
        const sec = document.getElementById("settlements-list-wrap");
        if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
      toast(pending.length > 0
        ? `🔔 Có ${pending.length} khoản chờ bạn xác nhận đã nhận tiền!`
        : "Chưa có thông báo mới — đang mở Lịch sử đã thanh toán.");
    });
    document.getElementById("dash-hero-quick")?.addEventListener("click", () => navigate("quick-split"));
    document.getElementById("dash-hero-new")?.addEventListener("click", openCreateGroup);
    document.getElementById("cta-create-group")?.addEventListener("click", openCreateGroup);
    document.getElementById("cta-quick-split")?.addEventListener("click", () => navigate("quick-split"));

    document.getElementById("dash-group-search")?.addEventListener("input", (e) => {
      ui.groupSearch = e.target.value;
      drawGroups();
    });
    container.querySelectorAll("#dash-group-filter [data-filter]").forEach((btn) => {
      btn.onclick = () => {
        ui.groupFilter = btn.dataset.filter;
        container.querySelectorAll("#dash-group-filter [data-filter]").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
        drawGroups();
      };
    });

    drawGroups();
  }

  /* ------------------------------------------------------------------------
     VIEW 2: GROUP (6 TABS)
     ------------------------------------------------------------------------ */
  function renderGroupView(container) {
    const group = getActiveGroup();
    if (!group) {
      navigate("dashboard");
      return;
    }

    const summary = C.computeGroupSummary(group);
    const me = getMyMember(group);
    const myBal = me ? (summary.balances[me.id] || 0) : 0;
    const budgetInfo = getBudgetState(summary.totalSpent, group.budget);
    const avgPerPerson = Math.round(summary.totalSpent / Math.max(1, group.members.length));
    const pendingCount = summary.simplifiedDebts.length;
    const hl = netHeadline(myBal);

    const tabs = [
      { id: "expenses", label: "Hóa đơn", icon: "🧾", count: group.expenses.length },
      { id: "debts", label: "Công nợ & VietQR", icon: "💸", count: pendingCount },
      { id: "fund", label: "Quỹ nhóm", icon: "🏦", count: group.fundEnabled ? U.formatShortVND(summary.fundBalance) : "" },
      { id: "members", label: "Thành viên", icon: "👥", count: group.members.length },
      { id: "stats", label: "Thống kê", icon: "📊", count: "" },
      { id: "activity", label: "Hoạt động", icon: "🕘", count: (group.activity || []).length },
    ];

    container.innerHTML = `
      <section class="hero-banner">
        <div class="hero-top">
          <div style="min-width:0;flex:1;">
            <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:4px;">
              <span style="font-size:1.4rem;">${group.emoji || "🧾"}</span>
              <span style="font-size:1.25rem;font-weight:800;">${U.escapeHTML(group.name)}</span>
              <button type="button" class="btn btn-xs no-print" id="grp-rename-btn" title="Đổi tên &amp; sửa thông tin nhóm" style="background:rgba(255,255,255,0.2);color:#fff;border:1px solid rgba(255,255,255,0.3);">✏️ Đổi tên</button>
              ${group.archived ? `<span class="badge" style="background:rgba(255,255,255,0.22);color:#fff;">🔒 Đã chốt sổ</span>` : ""}
            </div>
            ${group.description ? `<div class="hero-hint" style="margin-top:0;margin-bottom:8px;">${U.escapeHTML(group.description)}</div>` : ""}
            <div class="hero-label">${me ? `Cân đối của ${U.escapeHTML(me.name)}` : "Cân đối của bạn"}</div>
            <div class="hero-amount money">${myBal > 0 ? `+${U.formatVND(myBal)}` : U.formatVND(myBal)}</div>
            <div class="hero-hint">${U.escapeHTML(hl.label)}</div>
          </div>
          <div class="row-wrap no-print">
            <button type="button" class="btn btn-sm" style="background:#fff;color:#0f766e;" id="grp-add-exp">＋ Thêm hóa đơn</button>
            <button type="button" class="btn btn-sm" style="background:rgba(255,255,255,0.18);color:#fff;border:1px solid rgba(255,255,255,0.28);" id="grp-share-btn">📤 Báo cáo / Zalo</button>
            <button type="button" class="btn btn-sm" style="background:rgba(255,255,255,0.18);color:#fff;border:1px solid rgba(255,255,255,0.28);" id="grp-settings-btn">⚙️ Cài đặt nhóm</button>
          </div>
        </div>

        ${budgetInfo ? `
          <div style="margin-top:16px;position:relative;z-index:1;">
            <div class="row-between fs-xs" style="opacity:0.92;margin-bottom:6px;">
              <span>Tiến độ ngân sách: <strong class="money">${U.formatVND(summary.totalSpent)}</strong> / ${U.formatVND(group.budget)}</span>
              <strong>${budgetInfo.rawPct}%${budgetInfo.rawPct > 100 ? " (Vượt ngân sách!)" : budgetInfo.rawPct > 80 ? " (Sắp chạm trần)" : ""}</strong>
            </div>
            <div class="budget-bar" style="background:rgba(255,255,255,0.22);">
              <div class="budget-bar-fill" style="width:${budgetInfo.widthPct}%;background:${budgetInfo.cls === "danger" ? "#fca5a5" : budgetInfo.cls === "warn" ? "#fde047" : "#99f6e4"};"></div>
            </div>
          </div>
        ` : ""}

        <div class="hero-metrics">
          <div class="hero-metric">
            <span>Tổng chi tiêu</span>
            <strong class="money">${U.formatVND(summary.totalSpent)}</strong>
          </div>
          <div class="hero-metric">
            <span>Trung bình / người</span>
            <strong class="money">${U.formatVND(avgPerPerson)}</strong>
          </div>
          <div class="hero-metric">
            <span>Thành viên · Hóa đơn</span>
            <strong>${group.members.length} người · ${group.expenses.length} bill</strong>
          </div>
        </div>
      </section>

      <div class="group-tabs" role="tablist">
        ${tabs.map((t) => `
          <button type="button" role="tab" aria-selected="${state.activeTab === t.id}" class="tab-btn ${state.activeTab === t.id ? "active" : ""}" data-tab="${t.id}">
            <span>${t.icon}</span>
            <span>${t.label}</span>
            ${t.count !== "" ? `<span class="tab-count">${U.escapeHTML(t.count)}</span>` : ""}
          </button>
        `).join("")}
      </div>

      <div id="group-tab-content"></div>
    `;

    document.getElementById("grp-add-exp")?.addEventListener("click", () => openNewExpense(group));
    document.getElementById("grp-share-btn")?.addEventListener("click", () => {
      M.openShareModal(group, summary, state.debtMode === "simplified");
    });
    document.getElementById("grp-rename-btn")?.addEventListener("click", () => openEditGroup(group));
    document.getElementById("grp-settings-btn")?.addEventListener("click", () => openGroupQuickActions(group));

    container.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.onclick = () => {
        state.activeTab = btn.dataset.tab;
        persist();
        renderGroupView(container);
      };
    });

    const tabEl = document.getElementById("group-tab-content");
    if (state.activeTab === "expenses") renderExpensesTab(tabEl, group, summary, me);
    else if (state.activeTab === "debts") renderDebtsTab(tabEl, group, summary, me);
    else if (state.activeTab === "fund") renderFundTab(tabEl, group, summary);
    else if (state.activeTab === "members") renderMembersTab(tabEl, group, summary, me);
    else if (state.activeTab === "stats") renderStatsTab(tabEl, group, summary);
    else if (state.activeTab === "activity") renderActivityTab(tabEl, group);
  }

  function openGroupQuickActions(group) {
    const root = document.getElementById("modal-root");
    root.innerHTML = `
      <div class="modal-backdrop" id="active-modal-backdrop">
        <div class="modal-panel modal-sm" role="dialog" aria-modal="true">
          <div class="modal-head">
            <h2>⚙️ Cài đặt nhóm: ${U.escapeHTML(group.name)}</h2>
            <button type="button" class="btn-icon" data-modal-close>✕</button>
          </div>
          <div class="modal-body">
            <button type="button" class="btn btn-secondary w-full" style="justify-content:flex-start;" id="ga-edit">✏️ Sửa thông tin, ngân sách & quỹ chung</button>
            <button type="button" class="btn btn-secondary w-full" style="justify-content:flex-start;" id="ga-archive">${group.archived ? "🔓 Mở lại nhóm (bỏ lưu trữ)" : "🔒 Chốt sổ & lưu trữ nhóm"}</button>
            <button type="button" class="btn btn-secondary w-full" style="justify-content:flex-start;" id="ga-csv">📊 Xuất file Excel / CSV</button>
            <div class="divider"></div>
            <button type="button" class="btn btn-danger-soft w-full" style="justify-content:flex-start;" id="ga-delete">🗑️ Xóa nhóm này</button>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn btn-secondary" data-modal-close>Đóng</button>
          </div>
        </div>
      </div>
    `;
    document.body.style.overflow = "hidden";
    const backdrop = document.getElementById("active-modal-backdrop");
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) M.close();
    });
    root.querySelectorAll("[data-modal-close]").forEach((b) => b.addEventListener("click", M.close));
    document.getElementById("ga-edit").onclick = () => { M.close(); openEditGroup(group); };
    document.getElementById("ga-archive").onclick = () => { M.close(); toggleArchiveGroup(group); };
    document.getElementById("ga-csv").onclick = async () => {
      const sum = C.computeGroupSummary(group);
      M.close();
      if (window.BillExcel && window.BillExcel.exportGroupXLSX) {
        try {
          toast("Đang tạo file Excel (.xlsx) chuyên nghiệp...");
          const res = await window.BillExcel.exportGroupXLSX(group, sum, { simplified: state.debtMode === "simplified" });
          toast(`Đã xuất ${res.filename} (${res.sheets} sheet) ✓`);
          return;
        } catch (err) {
          console.warn("XLSX fallback to CSV:", err);
        }
      }
      U.exportGroupCSV(group, sum);
      toast("Đã tải file CSV ✓");
    };
    document.getElementById("ga-delete").onclick = () => { M.close(); deleteGroup(group); };
  }

  /* ---- TAB 1: EXPENSES ---- */
  function renderExpensesTab(tabEl, group, summary, me) {
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m]));
    const payerOptions = [
      `<option value="all">Tất cả người trả</option>`,
      ...(group.fundEnabled ? [`<option value="${C.FUND_ID}" ${ui.payer === C.FUND_ID ? "selected" : ""}>🏦 Quỹ chung</option>`] : []),
      ...group.members.map((m) => `<option value="${m.id}" ${ui.payer === m.id ? "selected" : ""}>${U.escapeHTML(m.name)}</option>`),
    ].join("");

    const allExpenses = group.expenses || [];
    const splitOptions = [
      { id: "all", label: "Tất cả kiểu chia" },
      { id: "equal", label: "Chia đều" },
      { id: "itemized", label: "Theo món" },
      { id: "exact", label: "Số tiền" },
      { id: "percent", label: "Phần trăm (%)" },
      { id: "shares", label: "Theo suất" },
    ];
    const dateOptions = [
      { id: "all", label: "Mọi lúc" },
      { id: "today", label: "Hôm nay" },
      { id: "7d", label: "7 ngày qua" },
      { id: "month", label: "Tháng này" },
      { id: "custom", label: "Tùy chọn" },
    ];

    tabEl.innerHTML = `
      <div class="filter-bar no-print">
        <div class="search-wrap">
          <input class="input" id="exp-search-input" type="search" placeholder="🔎 Tìm hóa đơn, ghi chú, tên món, người trả..." value="${U.escapeHTML(ui.search)}" />
        </div>
        <select class="select" id="exp-filter-cat" style="width:auto;min-width:155px;">
          <option value="all">Tất cả danh mục</option>
          ${U.CATEGORIES.map((c) => `<option value="${c.id}" ${ui.category === c.id ? "selected" : ""}>${c.emoji} ${U.escapeHTML(c.label)}</option>`).join("")}
        </select>
        <select class="select" id="exp-filter-payer" style="width:auto;min-width:145px;">
          ${payerOptions}
        </select>
        <select class="select" id="exp-sort" style="width:auto;min-width:135px;">
          <option value="newest" ${ui.sort === "newest" ? "selected" : ""}>Mới nhất</option>
          <option value="oldest" ${ui.sort === "oldest" ? "selected" : ""}>Cũ nhất</option>
          <option value="highest" ${ui.sort === "highest" ? "selected" : ""}>Giá trị cao nhất</option>
        </select>
      </div>

      <div class="filter-chip-row mb-3 no-print" id="exp-quick-chips">
        <button type="button" class="filter-chip ${ui.expInvolveMe ? "active" : ""}" data-exp-toggle="involveMe" ${!me ? 'title="Chọn danh tính ở góc trái dưới để lọc hóa đơn liên quan tới bạn"' : ""}>👤 Liên quan tôi</button>
        <button type="button" class="filter-chip ${ui.expHasReceipt ? "active" : ""}" data-exp-toggle="hasReceipt">📷 Có ảnh bill</button>
        <button type="button" class="filter-chip ${ui.expFromFund ? "active" : ""}" data-exp-toggle="fromFund">🏦 Trả từ Quỹ</button>
        <button type="button" class="filter-chip ${ui.expMin500k ? "active" : ""}" data-exp-toggle="min500k">💰 ≥ 500k</button>
        <button type="button" class="adv-filter-toggle ${ui.expAdvOpen || countActiveAdvExpenseFilters() > 0 ? "active" : ""}" id="exp-adv-toggle-btn" aria-expanded="${ui.expAdvOpen}">
          ⚙️ Lọc nâng cao
          <span class="adv-badge" id="exp-adv-badge" style="display:${countActiveAdvExpenseFilters() > 0 ? "inline-flex" : "none"};">${countActiveAdvExpenseFilters()}</span>
        </button>
      </div>

      <div class="adv-filter-panel mb-3 no-print" id="exp-adv-strip" style="display:${ui.expAdvOpen ? "block" : "none"};">
        <div class="adv-filter-grid">
          <div class="form-group" style="gap:5px;">
            <label class="form-label fs-xs" for="exp-filter-split">Kiểu chia</label>
            <select class="select" id="exp-filter-split" style="height:36px;font-size:0.82rem;">
              ${splitOptions.map((o) => `<option value="${o.id}" ${ui.expSplitType === o.id ? "selected" : ""}>${o.label}</option>`).join("")}
            </select>
          </div>
          <div class="form-group" style="gap:5px;">
            <label class="form-label fs-xs" for="exp-filter-date">Thời gian</label>
            <select class="select" id="exp-filter-date" style="height:36px;font-size:0.82rem;">
              ${dateOptions.map((o) => `<option value="${o.id}" ${ui.expDatePreset === o.id ? "selected" : ""}>${o.label}</option>`).join("")}
            </select>
          </div>
          <div class="form-group" style="gap:5px;">
            <label class="form-label fs-xs">Khoảng tiền (hỗ trợ 500k, 1.5tr)</label>
            <div class="adv-date-row">
              <input class="input money" id="exp-min-amount" inputmode="text" placeholder="Từ (VD: 100k)" value="${U.escapeHTML(ui.expMinRaw)}" style="height:36px;font-size:0.82rem;" />
              <span class="text-muted fs-xs">–</span>
              <input class="input money" id="exp-max-amount" inputmode="text" placeholder="Đến (VD: 2tr)" value="${U.escapeHTML(ui.expMaxRaw)}" style="height:36px;font-size:0.82rem;" />
            </div>
          </div>
        </div>
        <div class="adv-date-row mt-2" id="exp-custom-dates" style="display:${ui.expDatePreset === "custom" ? "flex" : "none"};max-width:380px;">
          <div class="flex-1">
            <label class="fs-xs text-muted" for="exp-date-from" style="display:block;margin-bottom:2px;">Từ ngày</label>
            <input class="input" type="date" id="exp-date-from" value="${U.escapeHTML(ui.expDateFrom)}" style="height:34px;font-size:0.82rem;" />
          </div>
          <div class="flex-1">
            <label class="fs-xs text-muted" for="exp-date-to" style="display:block;margin-bottom:2px;">Đến ngày</label>
            <input class="input" type="date" id="exp-date-to" value="${U.escapeHTML(ui.expDateTo)}" style="height:34px;font-size:0.82rem;" />
          </div>
        </div>
      </div>

      <div id="exp-summary-bar" class="mb-3"></div>
      <div id="expenses-list-wrap"></div>
    `;

    const syncExpenseFilterChrome = () => {
      const advCount = countActiveAdvExpenseFilters();
      const badge = document.getElementById("exp-adv-badge");
      if (badge) {
        badge.textContent = String(advCount);
        badge.style.display = advCount > 0 ? "inline-flex" : "none";
      }
      const toggleBtn = document.getElementById("exp-adv-toggle-btn");
      if (toggleBtn) {
        toggleBtn.classList.toggle("active", ui.expAdvOpen || advCount > 0);
        toggleBtn.setAttribute("aria-expanded", String(ui.expAdvOpen));
      }
      const advStrip = document.getElementById("exp-adv-strip");
      if (advStrip) advStrip.style.display = ui.expAdvOpen ? "block" : "none";
      const customDates = document.getElementById("exp-custom-dates");
      if (customDates) customDates.style.display = ui.expDatePreset === "custom" ? "flex" : "none";
      tabEl.querySelectorAll("[data-exp-toggle]").forEach((btn) => {
        const key = btn.dataset.expToggle;
        const on = (key === "involveMe" && ui.expInvolveMe)
          || (key === "hasReceipt" && ui.expHasReceipt)
          || (key === "fromFund" && ui.expFromFund)
          || (key === "min500k" && ui.expMin500k);
        btn.classList.toggle("active", on);
      });
    };

    const resetExpFiltersAndSync = () => {
      clearAllExpenseFilters();
      const s = document.getElementById("exp-search-input");
      if (s) s.value = "";
      const c = document.getElementById("exp-filter-cat");
      if (c) c.value = "all";
      const p = document.getElementById("exp-filter-payer");
      if (p) p.value = "all";
      const sp = document.getElementById("exp-filter-split");
      if (sp) sp.value = "all";
      const dt = document.getElementById("exp-filter-date");
      if (dt) dt.value = "all";
      const df = document.getElementById("exp-date-from");
      if (df) df.value = "";
      const dto = document.getElementById("exp-date-to");
      if (dto) dto.value = "";
      const mn = document.getElementById("exp-min-amount");
      if (mn) mn.value = "";
      const mx = document.getElementById("exp-max-amount");
      if (mx) mx.value = "";
      syncExpenseFilterChrome();
      drawList();
    };

    const drawList = () => {
      const listWrap = document.getElementById("expenses-list-wrap");
      const summaryBar = document.getElementById("exp-summary-bar");
      if (!listWrap) return;
      const q = U.removeDiacritics(ui.search || "").toLowerCase().trim();
      const minVal = ui.expMinRaw.trim() ? U.parseAmount(ui.expMinRaw) : 0;
      const maxVal = ui.expMaxRaw.trim() ? U.parseAmount(ui.expMaxRaw) : 0;

      let items = allExpenses.filter((exp) => {
        const totalVND = getExpenseTotalVND(exp);
        const shares = summary.expenseShares[exp.id] || {};
        if (ui.category !== "all" && exp.category !== ui.category) return false;
        if (ui.payer !== "all") {
          const matchPayer = (exp.payers || []).some((p) => p.memberId === ui.payer && Number(p.amount) > 0);
          if (!matchPayer) return false;
        }
        if (ui.expInvolveMe && !isExpenseInvolvingMember(exp, shares, me?.id)) return false;
        if (ui.expHasReceipt && !exp.receiptImage) return false;
        if (ui.expFromFund && !(exp.payers || []).some((p) => p.memberId === C.FUND_ID && Number(p.amount) > 0)) return false;
        if (ui.expMin500k && totalVND < 500000) return false;
        if (ui.expSplitType !== "all" && (exp.splitType || "equal") !== ui.expSplitType) return false;
        if (!isExpenseDateMatch(exp)) return false;
        if (minVal > 0 && totalVND < minVal) return false;
        if (maxVal > 0 && totalVND > maxVal) return false;
        if (q) {
          const payersLabel = getPayersLabel(exp, memberMap);
          const hay = U.removeDiacritics([
            exp.title,
            exp.note || "",
            payersLabel,
            ...(exp.items || []).map((it) => it.name || ""),
          ].join(" ")).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      items = [...items].sort((a, b) => {
        if (ui.sort === "highest") {
          return getExpenseTotalVND(b) - getExpenseTotalVND(a);
        }
        const cmpDate = String(a.date || "").localeCompare(String(b.date || ""));
        const cmpCreated = (a.createdAt || 0) - (b.createdAt || 0);
        return ui.sort === "oldest" ? (cmpDate || cmpCreated) : (-cmpDate || -cmpCreated);
      });

      const filteredTotal = items.reduce((s, x) => s + getExpenseTotalVND(x), 0);
      const anyActive = hasAnyExpenseFilter();

      if (summaryBar) {
        if (allExpenses.length > 0) {
          summaryBar.innerHTML = `
            <div class="filter-summary-bar">
              <span>Đang hiển thị <strong>${items.length}</strong> / ${allExpenses.length} hóa đơn · Tổng <strong class="money">${U.formatVND(filteredTotal)}</strong></span>
              ${anyActive ? `<button type="button" class="filter-clear-btn no-print" id="exp-summary-clear">✕ Xóa bộ lọc</button>` : ""}
            </div>
          `;
          document.getElementById("exp-summary-clear")?.addEventListener("click", resetExpFiltersAndSync);
        } else {
          summaryBar.innerHTML = "";
        }
      }

      if (!items.length) {
        const hasAny = allExpenses.length > 0;
        listWrap.innerHTML = `
          <div class="card empty-state">
            <div class="empty-emoji">${hasAny ? "🔍" : "🧾"}</div>
            <h3>${hasAny ? "Không tìm thấy hóa đơn phù hợp" : "Chưa có hóa đơn nào trong nhóm"}</h3>
            <p>${hasAny ? "Hãy thử đổi từ khóa tìm kiếm hoặc xóa bộ lọc." : "Thêm hóa đơn đầu tiên để Bill550 tự động tính toán và tối ưu công nợ."}</p>
            ${hasAny
              ? `<button type="button" class="btn btn-secondary" id="clear-exp-filters">✕ Xóa bộ lọc</button>`
              : `<button type="button" class="btn btn-primary" id="empty-add-exp">＋ Thêm hóa đơn đầu tiên</button>`
            }
          </div>
        `;
        document.getElementById("clear-exp-filters")?.addEventListener("click", resetExpFiltersAndSync);
        document.getElementById("empty-add-exp")?.addEventListener("click", () => openNewExpense(group));
        return;
      }

      const renderExpenseBreakdown = (exp, shares, totalVND) => {
        const rawPayers = (exp.payers || []).filter((p) => Number(p.amount) > 0);
        const normPayers = rawPayers.length
          ? C.allocateInteger(totalVND, rawPayers.map((p) => ({ id: p.memberId, weight: Number(p.amount) })))
          : {};
        const payerBadges = Object.entries(normPayers).map(([pid, amt]) => {
          const isFund = pid === C.FUND_ID;
          const m = !isFund ? memberMap[pid] : null;
          return `<span class="breakdown-chip">${isFund ? "🏦 Quỹ chung" : U.escapeHTML(m?.name || "?")}: <strong class="money">${U.formatVND(amt)}</strong></span>`;
        }).join("");

        const shareRows = group.members
          .filter((m) => (shares[m.id] || 0) > 0)
          .map((m) => `
            <span class="breakdown-chip">
              ${U.renderAvatarHTML(m, { sizeClass: "avatar-sm", extraStyle: `width:18px;height:18px;border:none;${m.avatarImage || m.avatarEmoji ? "font-size:0.72rem;" : "font-size:0.58rem;"}` })}
              ${U.escapeHTML(m.name)}: <strong class="money">${U.formatVND(shares[m.id])}</strong>
            </span>
          `).join("");

        const hasAdjust = Number(exp.extraPercent) > 0 || Number(exp.extraAmount) > 0 || Number(exp.discountAmount) > 0;
        const adjustParts = [];
        if (exp.subtotal != null && (hasAdjust || exp.splitType === "itemized")) {
          adjustParts.push(`Tạm tính ${U.formatCurrency(exp.subtotal, exp.currency || "VND")}`);
        }
        if (Number(exp.extraPercent) > 0) adjustParts.push(`VAT/Phí +${Number(exp.extraPercent)}%`);
        if (Number(exp.extraAmount) > 0) adjustParts.push(`Tip/Phí +${U.formatCurrency(exp.extraAmount, exp.currency || "VND")}`);
        if (Number(exp.discountAmount) > 0) adjustParts.push(`Giảm giá −${U.formatCurrency(exp.discountAmount, exp.currency || "VND")}`);

        const itemizedHtml = exp.splitType === "itemized" && Array.isArray(exp.items) && exp.items.length
          ? `
            <div class="breakdown-section">
              <div class="breakdown-label">Chi tiết từng món (${exp.items.length} món)</div>
              <div class="breakdown-items">
                ${exp.items.map((it) => {
                  const who = (it.memberIds || [])
                    .map((id) => memberMap[id]?.name || "?")
                    .join(", ");
                  return `
                    <div class="breakdown-item-row">
                      <div style="min-width:0;">
                        <span class="fw-700">${U.escapeHTML(it.name || "Món")}</span>
                        ${who ? `<span class="text-muted fs-xs"> · ${U.escapeHTML(who)}</span>` : ""}
                      </div>
                      <strong class="money">${U.formatCurrency(it.amount, exp.currency || "VND")}</strong>
                    </div>
                  `;
                }).join("")}
              </div>
            </div>
          `
          : "";

        return `
          <div class="expense-breakdown" data-breakdown-for="${exp.id}">
            <div class="breakdown-section">
              <div class="breakdown-label">Người trả</div>
              <div class="row-wrap">${payerBadges || `<span class="fs-xs text-muted">Chưa rõ</span>`}</div>
            </div>
            <div class="breakdown-section">
              <div class="breakdown-label">Phần chịu từng người (Tổng ${U.formatVND(totalVND)})</div>
              <div class="row-wrap">${shareRows || `<span class="fs-xs text-muted">Chưa phân bổ</span>`}</div>
            </div>
            ${itemizedHtml}
            ${adjustParts.length ? `<div class="fs-xs text-muted money">💡 ${adjustParts.map((p) => U.escapeHTML(p)).join(" · ")}</div>` : ""}
            <div class="row-wrap no-print breakdown-mobile-actions">
              <button type="button" class="btn btn-xs btn-secondary" data-exp-edit="${exp.id}">✏️ Sửa</button>
              <button type="button" class="btn btn-xs btn-secondary" data-exp-dup="${exp.id}">📋 Nhân bản</button>
              <button type="button" class="btn btn-xs btn-danger-soft" data-exp-del="${exp.id}">🗑️ Xóa</button>
            </div>
          </div>
        `;
      };

      const renderRow = (exp) => {
        const cat = U.getCategory(exp.category);
        const totalVND = Math.round(Number(exp.totalVND ?? C.computeExpenseTotal(exp)) || 0);
        const sp = SPLIT_META[exp.splitType] || SPLIT_META.equal;
        const payersText = getPayersLabel(exp, memberMap);
        const shares = summary.expenseShares[exp.id] || {};
        const impact = getUserExpenseImpact(exp, shares, totalVND, me?.id);
        const isForeign = exp.currency && exp.currency !== "VND";
        const foreignHint = isForeign && exp.subtotal
          ? `<span class="badge">${U.escapeHTML(U.formatCurrency(exp.subtotal, exp.currency))}</span>`
          : "";
        const isExpanded = ui.expandedExpenses.has(exp.id);

        return `
          <div class="expense-entry ${isExpanded ? "expanded" : ""}">
            <div class="expense-item" data-exp-id="${exp.id}" style="cursor:pointer;">
              <div class="expense-cat-icon" style="background:${cat.bg};color:${cat.color};">${cat.emoji}</div>
              <div class="expense-body">
                <div class="expense-title">
                  <span>${U.escapeHTML(exp.title)}</span>
                  <span class="badge ${sp.cls}">${sp.label}</span>
                  ${foreignHint}
                  ${exp.receiptImage ? `<button type="button" class="badge badge-info no-print" data-exp-receipt="${exp.id}" title="Xem ảnh hóa đơn" style="cursor:pointer;">📷 Ảnh bill</button>` : ""}
                </div>
                <div class="expense-meta">
                  <span>Trả: <strong>${U.escapeHTML(payersText)}</strong></span>
                  ${ui.sort === "highest" && exp.date ? `<span>· ${U.formatDate(exp.date)}</span>` : ""}
                  ${exp.note ? `<span>· ${U.escapeHTML(exp.note)}</span>` : ""}
                  <button type="button" class="btn-exp-detail no-print ${isExpanded ? "active" : ""}" data-exp-toggle="${exp.id}" aria-expanded="${isExpanded}">
                    ${isExpanded ? "Thu gọn ▴" : "Chi tiết ▾"}
                  </button>
                </div>
              </div>
              <div class="expense-right">
                <div class="expense-amount money">${U.formatVND(totalVND)}</div>
                <div class="expense-impact money ${impact.cls}">${U.escapeHTML(impact.text)}</div>
              </div>
              <div class="expense-actions no-print">
                <button type="button" class="btn-icon" data-exp-edit="${exp.id}" title="Sửa hóa đơn" aria-label="Sửa">✏️</button>
                <button type="button" class="btn-icon" data-exp-dup="${exp.id}" title="Nhân bản hóa đơn" aria-label="Nhân bản">📋</button>
                <button type="button" class="btn-icon" data-exp-del="${exp.id}" title="Xóa hóa đơn" aria-label="Xóa">🗑️</button>
              </div>
            </div>
            ${isExpanded ? renderExpenseBreakdown(exp, shares, totalVND) : ""}
          </div>
        `;
      };

      let html = `<div class="expense-list">`;
      if (ui.sort === "highest") {
        html += items.map(renderRow).join("");
      } else {
        let lastDate = "";
        for (const exp of items) {
          const d = exp.date || "";
          if (d !== lastDate) {
            lastDate = d;
            const daySum = items
              .filter((x) => (x.date || "") === d)
              .reduce((s, x) => s + Math.round(Number(x.totalVND ?? C.computeExpenseTotal(x)) || 0), 0);
            html += `<div class="expense-date-group row-between"><span>${U.escapeHTML(d ? U.formatDateHeading(d) : "Không rõ ngày")}</span><span class="money">${U.formatVND(daySum)}</span></div>`;
          }
          html += renderRow(exp);
        }
      }
      html += `</div>`;
      listWrap.innerHTML = html;

      // Bind nested buttons with stopPropagation before card click
      listWrap.querySelectorAll("[data-exp-toggle]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const id = btn.dataset.expToggle;
          if (ui.expandedExpenses.has(id)) ui.expandedExpenses.delete(id);
          else ui.expandedExpenses.add(id);
          drawList();
        };
      });
      listWrap.querySelectorAll("[data-exp-receipt]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const exp = group.expenses.find((x) => x.id === btn.dataset.expReceipt);
          if (exp?.receiptImage) M.openReceiptModal(exp);
        };
      });
      listWrap.querySelectorAll("[data-exp-edit]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          openEditExpense(group, btn.dataset.expEdit);
        };
      });
      listWrap.querySelectorAll("[data-exp-dup]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          duplicateExpense(group, btn.dataset.expDup);
        };
      });
      listWrap.querySelectorAll("[data-exp-del]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          deleteExpense(group, btn.dataset.expDel);
        };
      });
      listWrap.querySelectorAll("[data-exp-id]").forEach((card) => {
        card.onclick = () => openEditExpense(group, card.dataset.expId);
      });
    };

    document.getElementById("exp-search-input").addEventListener("input", (e) => {
      ui.search = e.target.value;
      drawList();
    });
    document.getElementById("exp-filter-cat").addEventListener("change", (e) => {
      ui.category = e.target.value;
      drawList();
    });
    document.getElementById("exp-filter-payer").addEventListener("change", (e) => {
      ui.payer = e.target.value;
      drawList();
    });
    document.getElementById("exp-sort").addEventListener("change", (e) => {
      ui.sort = e.target.value;
      drawList();
    });

    tabEl.querySelectorAll("[data-exp-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.expToggle;
        if (key === "involveMe") ui.expInvolveMe = !ui.expInvolveMe;
        else if (key === "hasReceipt") ui.expHasReceipt = !ui.expHasReceipt;
        else if (key === "fromFund") ui.expFromFund = !ui.expFromFund;
        else if (key === "min500k") ui.expMin500k = !ui.expMin500k;
        syncExpenseFilterChrome();
        drawList();
      });
    });

    document.getElementById("exp-adv-toggle-btn")?.addEventListener("click", () => {
      ui.expAdvOpen = !ui.expAdvOpen;
      syncExpenseFilterChrome();
    });
    document.getElementById("exp-filter-split")?.addEventListener("change", (e) => {
      ui.expSplitType = e.target.value;
      syncExpenseFilterChrome();
      drawList();
    });
    document.getElementById("exp-filter-date")?.addEventListener("change", (e) => {
      ui.expDatePreset = e.target.value;
      syncExpenseFilterChrome();
      drawList();
    });
    document.getElementById("exp-date-from")?.addEventListener("change", (e) => {
      ui.expDateFrom = e.target.value;
      syncExpenseFilterChrome();
      drawList();
    });
    document.getElementById("exp-date-to")?.addEventListener("change", (e) => {
      ui.expDateTo = e.target.value;
      syncExpenseFilterChrome();
      drawList();
    });
    document.getElementById("exp-min-amount")?.addEventListener("input", (e) => {
      ui.expMinRaw = e.target.value;
      syncExpenseFilterChrome();
      drawList();
    });
    document.getElementById("exp-max-amount")?.addEventListener("input", (e) => {
      ui.expMaxRaw = e.target.value;
      syncExpenseFilterChrome();
      drawList();
    });

    drawList();
  }

  /* ---- TAB 2: DEBTS & VIETQR ---- */
  function renderDebtsTab(tabEl, group, summary, me) {
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m]));
    const useSimplified = state.debtMode !== "direct";
    const debts = useSimplified ? summary.simplifiedDebts : summary.directDebts;

    const baselineCount = Math.max(summary.directDebts.length, summary.simplifiedDebts.length);
    const savedTxns = Math.max(0, summary.directDebts.length - summary.simplifiedDebts.length);
    let bannerText = "";
    if (summary.simplifiedDebts.length === 0) {
      bannerText = "🎉 Mọi công nợ đã được cân bằng hoàn toàn!";
    } else if (savedTxns > 0) {
      bannerText = `⚡ Đã rút gọn từ <strong>${summary.directDebts.length}</strong> giao dịch xuống còn <strong>${summary.simplifiedDebts.length}</strong> giao dịch (giảm ${savedTxns} lượt chuyển khoản!)`;
    } else if (summary.rawEdgesCount > summary.simplifiedDebts.length) {
      bannerText = `⚡ Đã gom từ <strong>${summary.rawEdgesCount}</strong> lượt nợ phát sinh xuống còn <strong>${summary.simplifiedDebts.length}</strong> giao dịch gọn gàng.`;
    } else {
      bannerText = `Hiện có <strong>${debts.length}</strong> giao dịch cần thanh toán (mức tối ưu nhất rồi!).`;
    }

    const maxAbsBal = Math.max(1, ...group.members.map((m) => Math.abs(summary.balances[m.id] || 0)));
    const sortedMembers = [...group.members].sort((a, b) => (summary.balances[b.id] || 0) - (summary.balances[a.id] || 0));
    const missingBankCreditors = group.members.filter(
      (m) => (summary.balances[m.id] || 0) > 0 && (!m.bankCode || !m.accountNo)
    );
    const getDisplayDebtAmount = (rawAmt) => {
      const exact = Math.round(Number(rawAmt) || 0);
      if (!ui.roundDebts1k || exact < 500) return exact;
      return C.roundNearest(exact, 1000);
    };

    tabEl.innerHTML = `
      ${missingBankCreditors.length ? `
        <div class="missing-bank-banner mb-3 no-print">
          <div class="fs-sm" style="flex:1;min-width:200px;">
            🏦 <strong>Thiếu số tài khoản VietQR:</strong>
            ${missingBankCreditors.map((m) => `<button type="button" class="inline-member-link" data-quick-bank="${m.id}">${U.escapeHTML(m.name)}</button>`).join(", ")}
            chưa thêm STK ngân hàng để người trả quét mã chuyển nhanh.
          </div>
          <div class="row-wrap" style="gap:6px;">
            <button type="button" class="btn btn-xs btn-primary" data-quick-bank="${missingBankCreditors[0].id}">Cập nhật STK ngay</button>
            <button type="button" class="btn btn-xs btn-secondary" id="jump-members-tab">Tab Thành viên →</button>
          </div>
        </div>
      ` : ""}

      <div class="debt-summary-banner">
        <div class="fs-sm" style="flex:1;min-width:220px;">${bannerText}</div>
        <div class="row-wrap no-print" style="gap:10px;">
          ${debts.length ? `
            <button type="button" class="btn btn-sm btn-primary" id="remind-all-btn">📢 Nhắc tất cả (${debts.length})</button>
            <label class="round-toggle-pill" title="Làm tròn số tiền chuyển về bội số 1.000đ cho gọn">
              <input type="checkbox" id="debt-round-1k" ${ui.roundDebts1k ? "checked" : ""} />
              Làm tròn 1.000đ khi chuyển
            </label>
          ` : ""}
          <div class="segmented" id="debt-mode-seg">
            <button type="button" data-dmode="simplified" class="${useSimplified ? "active" : ""}">Tối ưu (Khuyên dùng)</button>
            <button type="button" data-dmode="direct" class="${!useSimplified ? "active" : ""}">Trực tiếp từng cặp (${baselineCount})</button>
          </div>
        </div>
      </div>
      <div class="fs-xs text-muted mb-3" style="margin-top:-6px;line-height:1.45;padding:0 4px;">
        <strong>Tối ưu:</strong> gộp nợ chéo để số lần chuyển khoản ít nhất · <strong>Trực tiếp:</strong> tính riêng từng bill, dễ đối chiếu từng cặp. <em>(Tổng tiền nhận/trả của mỗi người luôn giống nhau.)</em><br />
        <span style="opacity:0.9;">VD: A nợ B 100k, B nợ C 100k → <strong>Tối ưu:</strong> A trả thẳng C 100k (1 lần) · <strong>Trực tiếp:</strong> A→B, B→C (2 lần).</span>
      </div>

      ${debts.length ? `
        <div class="compact-filter-bar mb-3 no-print">
          <div class="filter-chip-row" id="debt-filter-chips">
            <button type="button" class="filter-chip ${ui.debtFilter === "all" ? "active" : ""}" data-debt-chip="all">Tất cả <span class="chip-count">${debts.length}</span></button>
            <button type="button" class="filter-chip ${ui.debtFilter === "mine" ? "active" : ""}" data-debt-chip="mine">Liên quan tôi <span class="chip-count">${me ? debts.filter((d) => d.from === me.id || d.to === me.id).length : 0}</span></button>
            <button type="button" class="filter-chip ${ui.debtFilter === "i_owe" ? "active" : ""}" data-debt-chip="i_owe">Tôi cần trả <span class="chip-count">${me ? debts.filter((d) => d.from === me.id).length : 0}</span></button>
            <button type="button" class="filter-chip ${ui.debtFilter === "owed_to_me" ? "active" : ""}" data-debt-chip="owed_to_me">Tôi nhận lại <span class="chip-count">${me ? debts.filter((d) => d.to === me.id).length : 0}</span></button>
          </div>
          <select class="select" id="debt-member-filter" style="width:auto;min-width:160px;height:34px;font-size:0.82rem;margin-left:auto;">
            <option value="all">Tất cả thành viên</option>
            ${group.members.map((m) => `<option value="${m.id}" ${ui.debtMember === m.id ? "selected" : ""}>${U.escapeHTML(m.name)}</option>`).join("")}
          </select>
        </div>
        <div id="debts-list-wrap" class="mb-4"></div>
      ` : `
        <div class="card empty-state mb-4" style="background:var(--color-success-50);border-color:var(--color-success-100);">
          <div class="empty-emoji">🎉</div>
          <h3 style="color:var(--color-success-700);">Cả nhóm đã thanh toán xong xuôi!</h3>
          <p>Không còn khoản nợ nào tồn đọng giữa các thành viên.</p>
          ${!group.archived ? `<button type="button" class="btn btn-sm btn-success no-print" id="celebrate-archive-btn">🔒 Chốt sổ nhóm ngay</button>` : ""}
        </div>
      `}

      <div class="grid grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Bảng cân đối từng thành viên</h3>
              <p class="card-subtitle">Xanh = đang được hoàn lại · Đỏ = đang cần trả</p>
            </div>
          </div>
          <div>
            ${sortedMembers.map((m) => {
              const bal = summary.balances[m.id] || 0;
              const pct = Math.min(50, Math.round((Math.abs(bal) / maxAbsBal) * 50));
              return `
                <div class="balance-row">
                  <div class="row" style="gap:10px;min-width:0;">
                    ${U.renderAvatarHTML(m, { sizeClass: "avatar-sm", extraStyle: "border:none;" })}
                    <div style="min-width:0;">
                      <div class="fw-700 fs-sm truncate">${U.escapeHTML(m.name)}${me && m.id === me.id ? ` <span class="badge badge-primary">Bạn</span>` : ""}</div>
                      <div class="fs-xs text-muted money">Ứng ${U.formatShortVND(summary.paidByMember[m.id] || 0)} · Tiêu ${U.formatShortVND(summary.consumedByMember[m.id] || 0)}</div>
                    </div>
                  </div>
                  <div class="balance-bar-track">
                    <span class="balance-bar-center"></span>
                    ${bal !== 0 ? `<span class="balance-bar-seg ${bal > 0 ? "pos" : "neg"}" style="width:${pct}%;"></span>` : ""}
                  </div>
                  <div class="fw-800 money fs-sm ${bal > 0 ? "text-pos" : bal < 0 ? "text-neg" : "text-muted"}" style="text-align:right;min-width:88px;">
                    ${bal > 0 ? `+${U.formatVND(bal)}` : bal < 0 ? U.formatVND(bal) : "0đ ✓"}
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Lịch sử thanh toán</h3>
              <p class="card-subtitle">${(group.settlements || []).length} giao dịch đã xác nhận</p>
            </div>
          </div>
          ${(group.settlements || []).length ? `
            <div class="compact-filter-bar mb-3 no-print">
              <select class="select" id="settle-member-filter" style="flex:1;min-width:130px;height:34px;font-size:0.8rem;">
                <option value="all">Tất cả thành viên</option>
                ${group.members.map((m) => `<option value="${m.id}" ${ui.settleMember === m.id ? "selected" : ""}>${U.escapeHTML(m.name)}</option>`).join("")}
              </select>
              <select class="select" id="settle-method-filter" style="flex:1;min-width:130px;height:34px;font-size:0.8rem;">
                <option value="all" ${ui.settleMethod === "all" ? "selected" : ""}>Mọi phương thức</option>
                <option value="VietQR" ${ui.settleMethod === "VietQR" ? "selected" : ""}>VietQR</option>
                <option value="Tiền mặt" ${ui.settleMethod === "Tiền mặt" ? "selected" : ""}>Tiền mặt</option>
                <option value="MoMo / ZaloPay" ${ui.settleMethod === "MoMo / ZaloPay" ? "selected" : ""}>MoMo / ZaloPay</option>
              </select>
            </div>
            <div id="settlements-list-wrap"></div>
          ` : `
            <div class="empty-state" style="padding:24px 12px;">
              <p class="fs-sm" style="margin:0;">Chưa có giao dịch thanh toán nào được ghi nhận.</p>
            </div>
          `}
        </div>
      </div>
    `;

    const drawDebtsList = () => {
      const wrap = document.getElementById("debts-list-wrap");
      if (!wrap) return;
      const indexed = debts.map((d, idx) => ({ d, idx }));
      const visible = indexed.filter(({ d }) => {
        if (ui.debtFilter === "mine" && !(me && (d.from === me.id || d.to === me.id))) return false;
        if (ui.debtFilter === "i_owe" && !(me && d.from === me.id)) return false;
        if (ui.debtFilter === "owed_to_me" && !(me && d.to === me.id)) return false;
        if (ui.debtMember !== "all" && d.from !== ui.debtMember && d.to !== ui.debtMember) return false;
        return true;
      });
      const isFiltered = ui.debtFilter !== "all" || ui.debtMember !== "all";
      const totalVisible = visible.reduce((s, { d }) => s + getDisplayDebtAmount(d.amount), 0);

      const summaryHtml = isFiltered ? `
        <div class="filter-summary-bar mb-3 no-print">
          <span>Đang hiển thị <strong>${visible.length}</strong> / ${debts.length} khoản nợ · Tổng <strong class="money">${U.formatVND(totalVisible)}</strong></span>
          <button type="button" class="filter-clear-btn" id="clear-debt-filters">✕ Xóa bộ lọc</button>
        </div>
      ` : "";

      if (!visible.length) {
        wrap.innerHTML = `
          ${summaryHtml}
          <div class="card empty-state" style="padding:28px 16px;">
            <div class="empty-emoji">✨</div>
            <h3>Không có khoản nợ phù hợp bộ lọc</h3>
            <p class="fs-sm" style="margin-bottom:12px;">Hãy đổi điều kiện lọc hoặc xem toàn bộ công nợ của nhóm.</p>
            <button type="button" class="btn btn-sm btn-secondary" id="reset-debt-filters">✕ Xóa bộ lọc</button>
          </div>
        `;
      } else {
        wrap.innerHTML = `
          ${summaryHtml}
          <div class="stack-sm">
            ${visible.map(({ d, idx }) => {
              const fromM = memberMap[d.from];
              const toM = memberMap[d.to];
              if (!fromM || !toM) return "";
              const isMine = me && (d.from === me.id || d.to === me.id);
              const hasBank = Boolean(toM.bankCode && toM.accountNo);
              const bank = hasBank ? U.getBank(toM.bankCode) : null;
              const exactAmt = Math.round(Number(d.amount) || 0);
              const displayAmt = getDisplayDebtAmount(exactAmt);
              const isRounded = ui.roundDebts1k && displayAmt !== exactAmt;
              return `
                <div class="debt-card ${isMine ? "highlight" : ""}">
                  <div class="debt-flow">
                    ${U.renderAvatarHTML(fromM, { extraStyle: "border:none;" })}
                    <div style="min-width:0;">
                      <div class="fw-800">${U.escapeHTML(fromM.name)} <span class="debt-arrow">(người nợ) phải trả</span> ${U.escapeHTML(toM.name)} <span class="fs-xs text-muted fw-600">(người nhận)</span></div>
                      <div class="fs-xs text-muted mt-1" style="margin-top:3px;">
                        ${hasBank
                          ? `<span class="badge badge-info">🏦 ${U.escapeHTML(bank?.code || toM.bankCode)}: ${U.escapeHTML(toM.accountNo)}</span>`
                          : `<span class="badge badge-warning">⚠️ ${U.escapeHTML(toM.name)} chưa thêm STK</span>`
                        }
                        ${isMine ? `<span class="badge badge-primary" style="margin-left:4px;">Liên quan tới bạn</span>` : ""}
                      </div>
                    </div>
                  </div>
                  <div class="row" style="gap:8px;margin-left:auto;flex-wrap:wrap;justify-content:flex-end;">
                    <div style="text-align:right;margin-right:4px;">
                      <div class="debt-amount money">${U.formatVND(displayAmt)}</div>
                      ${isRounded ? `<div class="fs-xs text-muted money">(Làm tròn từ ${U.formatVND(exactAmt)})</div>` : ""}
                    </div>
                    ${(group.settlements || []).some((st) => st.status === "pending_confirm" && st.from === d.from && st.to === d.to)
                      ? `<span class="badge badge-warning no-print" style="padding:6px 10px;font-size:0.78rem;" title="Đã đẩy thông báo 1 lần cho ${U.escapeHTML(toM.name)} — đang chờ xác nhận">⏳ Đã báo (chờ duyệt)</span>`
                      : `<label class="row no-print" style="gap:6px;cursor:pointer;padding:6px 10px;border-radius:var(--radius-sm);border:1px solid var(--border-default);background:var(--bg-surface);font-size:0.8rem;font-weight:700;user-select:none;" title="Tích chọn để gửi thông báo 1 lần cho chủ nợ xác nhận">
                          <input type="checkbox" data-quick-paid-idx="${idx}" style="width:16px;height:16px;accent-color:#16a34a;cursor:pointer;margin:0;" />
                          <span>Báo đã trả</span>
                        </label>`}
                    <button type="button" class="btn btn-sm btn-secondary no-print" data-remind-idx="${idx}" title="Tạo tin nhắn nhắc nợ tinh tế gửi Zalo">💬 Nhắc 1-1</button>
                    <button type="button" class="btn btn-sm btn-primary no-print" data-settle-idx="${idx}">💸 Thanh toán / VietQR</button>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        `;
      }

      const resetDebts = () => {
        ui.debtFilter = "all";
        ui.debtMember = "all";
        const sel = document.getElementById("debt-member-filter");
        if (sel) sel.value = "all";
        tabEl.querySelectorAll("[data-debt-chip]").forEach((b) => b.classList.toggle("active", b.dataset.debtChip === "all"));
        drawDebtsList();
      };
      document.getElementById("clear-debt-filters")?.addEventListener("click", resetDebts);
      document.getElementById("reset-debt-filters")?.addEventListener("click", resetDebts);

      wrap.querySelectorAll("[data-quick-paid-idx]").forEach((cb) => {
        cb.onchange = () => {
          if (!cb.checked) return;
          const debt = debts[Number(cb.dataset.quickPaidIdx)];
          if (!debt) return;
          const existingPending = (group.settlements || []).find((st) => st.status === "pending_confirm" && st.from === debt.from && st.to === debt.to);
          if (existingPending) {
            cb.checked = false;
            toast("Đã gửi thông báo 1 lần rồi — đang chờ chủ nợ xác nhận.");
            return;
          }
          const exactAmt = Math.round(Number(debt.amount) || 0);
          const displayAmt = getDisplayDebtAmount(exactAmt);
          const fm = memberMap[debt.from]?.name || "?";
          const tm = memberMap[debt.to]?.name || "?";
          cb.checked = false;
          M.openIdentityConfirmPopup({
            title: `Bạn có phải là ${fm}?`,
            message: `Nếu đúng, thông báo đã trả <strong>${U.escapeHTML(U.formatVND(displayAmt))}</strong> sẽ được gửi tới <strong>${U.escapeHTML(tm)}</strong> để xác nhận.`,
            confirmLabel: `Đúng, tôi là ${fm}`,
            onConfirm: () => {
              S.snapshot(state);
              group.settlements = group.settlements || [];
              group.settlements.unshift({
                id: U.uid("st"),
                from: debt.from,
                to: debt.to,
                amount: displayAmt,
                method: "VietQR",
                date: U.todayISO(),
                status: "pending_confirm",
                note: "Đã gửi thông báo 1 lần — chờ chủ nợ xác nhận",
                notifiedAt: Date.now(),
                notifiedCount: 1,
                createdAt: Date.now(),
              });
              S.logActivity(group, "⏳", `${fm} báo đã trả ${U.formatVND(displayAmt)} cho ${tm} (chờ xác nhận)`);
              persist();
              const rCode = window.BillCloud?.getRoomCode?.(group.id);
              if (rCode) {
                window.BillCloud.sendRoomPush?.({
                  roomCode: rCode,
                  title: `💸 ${fm} báo đã trả nợ!`,
                  body: `[${group.name}] ${fm} báo đã trả ${U.formatVND(displayAmt)} cho ${tm}. Chạm để xác nhận đã nhận.`,
                  tag: `${group.id}:paid:${debt.from}:${debt.to}`,
                });
              }
              render();
              toast(`⏳ Đã gửi thông báo 1 lần cho ${tm} — chờ xác nhận!`, { undo: true });
            },
          });
        };
      });

      wrap.querySelectorAll("[data-remind-idx]").forEach((btn) => {
        btn.onclick = () => {
          const debt = debts[Number(btn.dataset.remindIdx)];
          if (!debt) return;
          const exactAmt = Math.round(Number(debt.amount) || 0);
          const displayAmt = getDisplayDebtAmount(exactAmt);
          M.openDebtReminderModal(group, { ...debt, originalAmount: exactAmt }, displayAmt, "friendly");
        };
      });
      wrap.querySelectorAll("[data-settle-idx]").forEach((btn) => {
        btn.onclick = () => {
          const debt = debts[Number(btn.dataset.settleIdx)];
          if (!debt) return;
          const exactAmt = Math.round(Number(debt.amount) || 0);
          const displayAmt = getDisplayDebtAmount(exactAmt);
          M.openSettleModal(
            group,
            { ...debt, amount: displayAmt, originalAmount: exactAmt },
            (st) => {
              group.settlements = group.settlements || [];
              group.settlements.unshift(st);
              S.logActivity(group, "✅", `${memberMap[st.from]?.name || "?"} đã thanh toán ${U.formatVND(st.amount)} cho ${memberMap[st.to]?.name || "?"} (${st.method})`);
              persist();
              render();
              toast("Đã ghi nhận thanh toán ✓");
            },
            (memberToEdit) => openMemberEditor(group, memberToEdit)
          );
        };
      });
    };

    const drawSettlementsList = () => {
      const wrap = document.getElementById("settlements-list-wrap");
      if (!wrap) return;
      const allSt = [...(group.settlements || [])].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      const visible = allSt.filter((st) => {
        if (ui.settleMember !== "all" && st.from !== ui.settleMember && st.to !== ui.settleMember) return false;
        if (ui.settleMethod !== "all" && classifySettlementMethod(st.method) !== ui.settleMethod) return false;
        return true;
      });
      const isFiltered = ui.settleMember !== "all" || ui.settleMethod !== "all";
      const sumAmt = visible.reduce((s, st) => s + Math.round(Number(st.amount) || 0), 0);

      const summaryHtml = `
        <div class="filter-summary-bar mb-2">
          <span>Hiển thị <strong>${visible.length}</strong> / ${allSt.length} giao dịch · Tổng <strong class="money">${U.formatVND(sumAmt)}</strong></span>
          ${isFiltered ? `<button type="button" class="filter-clear-btn no-print" id="clear-settle-filters">✕ Xóa</button>` : ""}
        </div>
      `;

      if (!visible.length) {
        wrap.innerHTML = `${summaryHtml}<p class="fs-sm text-muted" style="margin:8px 0 0;text-align:center;">Không có giao dịch nào khớp bộ lọc.</p>`;
      } else {
        wrap.innerHTML = `
          ${summaryHtml}
          <div class="stack-sm">
            ${visible.map((st) => {
              const isPending = st.status === "pending_confirm";
              return `
              <div class="row-between" style="padding:10px 12px;border-radius:var(--radius-sm);background:${isPending ? "rgba(245,158,11,0.1)" : "var(--bg-surface-muted)"};gap:10px;">
                <div class="row" style="gap:9px;min-width:0;flex:1;align-items:flex-start;">
                  ${isPending
                    ? `<span title="Chờ chủ nợ xác nhận" style="font-size:1.05rem;flex-shrink:0;margin-top:1px;">⏳</span>`
                    : `<span title="Đã xác nhận thanh toán" aria-label="Đã thanh toán" style="display:inline-flex;align-items:center;justify-content:center;width:19px;height:19px;border-radius:5px;background:#16a34a;color:#fff;font-size:0.78rem;font-weight:900;flex-shrink:0;margin-top:1px;user-select:none;">✓</span>`}
                  <div style="min-width:0;flex:1;">
                    <div class="fs-sm fw-700">
                      ${U.escapeHTML(memberMap[st.from]?.name || "?")} <span class="text-muted fw-600">${isPending ? "báo đã trả" : "đã trả"}</span> ${U.escapeHTML(memberMap[st.to]?.name || "?")}
                      <span class="badge ${isPending ? "badge-warning" : "badge-success"}" style="margin-left:4px;">${isPending ? "Chờ xác nhận" : U.escapeHTML(st.method || "Chuyển khoản")}</span>
                    </div>
                    <div class="fs-xs text-muted">${U.formatDate(st.date)}${st.note ? ` · ${U.escapeHTML(st.note)}` : ""}</div>
                    ${isPending ? `<div class="fs-xs fw-700" style="color:var(--color-warning-600,#d97706);margin-top:2px;">Chờ ${U.escapeHTML(memberMap[st.to]?.name || "?")} xác nhận đã nhận tiền</div>` : ""}
                  </div>
                </div>
                <div class="row" style="gap:6px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;">
                  <strong class="money ${isPending ? "text-warn" : "text-pos"} fs-sm">${U.formatVND(st.amount)}</strong>
                  ${isPending ? `<button type="button" class="btn btn-xs btn-primary no-print" data-confirm-recv-st="${st.id}">✅ Xác nhận đã nhận</button>` : ""}
                </div>
              </div>
              `;
            }).join("")}
          </div>
        `;
      }

      document.getElementById("clear-settle-filters")?.addEventListener("click", () => {
        ui.settleMember = "all";
        ui.settleMethod = "all";
        const sm = document.getElementById("settle-member-filter");
        if (sm) sm.value = "all";
        const smd = document.getElementById("settle-method-filter");
        if (smd) smd.value = "all";
        drawSettlementsList();
      });
      wrap.querySelectorAll("[data-confirm-recv-st]").forEach((btn) => {
        btn.onclick = () => {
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
              toast(`✅ Đã xác nhận nhận tiền — đã xóa nợ ${fm} → ${tm}!`, { undo: true });
            },
          });
        };
      });
      wrap.querySelectorAll("[data-toggle-unpaid-st]").forEach((cb) => {
        cb.onchange = () => {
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
          toast(`Đã hoàn lại nợ ${fm} → ${tm} (${U.formatVND(st.amount)})`, { undo: true });
        };
      });
      wrap.querySelectorAll("[data-edit-st]").forEach((btn) => {
        btn.onclick = () => editSettlement(group, btn.dataset.editSt);
      });
      wrap.querySelectorAll("[data-del-st]").forEach((btn) => {
        btn.onclick = () => deleteSettlement(group, btn.dataset.delSt);
      });
    };

    tabEl.querySelectorAll("[data-dmode]").forEach((btn) => {
      btn.onclick = () => {
        state.debtMode = btn.dataset.dmode;
        persist();
        renderDebtsTab(tabEl, group, summary, me);
      };
    });
    document.getElementById("debt-round-1k")?.addEventListener("change", (e) => {
      ui.roundDebts1k = e.target.checked;
      drawDebtsList();
    });
    tabEl.querySelectorAll("[data-debt-chip]").forEach((btn) => {
      btn.onclick = () => {
        ui.debtFilter = btn.dataset.debtChip;
        tabEl.querySelectorAll("[data-debt-chip]").forEach((b) => b.classList.toggle("active", b === btn));
        drawDebtsList();
      };
    });
    document.getElementById("remind-all-btn")?.addEventListener("click", () => {
      M.openGroupReminderModal(group, debts, {
        initialTone: "friendly",
        round1k: ui.roundDebts1k,
        useSimplified,
      });
    });

    document.getElementById("debt-member-filter")?.addEventListener("change", (e) => {
      ui.debtMember = e.target.value;
      drawDebtsList();
    });
    document.getElementById("settle-member-filter")?.addEventListener("change", (e) => {
      ui.settleMember = e.target.value;
      drawSettlementsList();
    });
    document.getElementById("settle-method-filter")?.addEventListener("change", (e) => {
      ui.settleMethod = e.target.value;
      drawSettlementsList();
    });
    document.getElementById("jump-members-tab")?.addEventListener("click", () => {
      state.activeTab = "members";
      persist();
      renderGroupView(document.getElementById("app-content"));
    });
    tabEl.querySelectorAll("[data-quick-bank]").forEach((btn) => {
      btn.onclick = () => {
        const mem = group.members.find((m) => m.id === btn.dataset.quickBank);
        if (mem) openMemberEditor(group, mem);
      };
    });
    document.getElementById("celebrate-archive-btn")?.addEventListener("click", () => toggleArchiveGroup(group));

    drawDebtsList();
    drawSettlementsList();
  }

  /* ---- TAB 3: SHARED FUND ---- */
  function renderFundTab(tabEl, group, summary) {
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m]));

    if (!group.fundEnabled) {
      tabEl.innerHTML = `
        <div class="card empty-state">
          <div class="empty-emoji">🏦</div>
          <h3>Quỹ chung nhóm đang tắt</h3>
          <p>Bật quỹ chung để mọi người đóng tiền trước, chi tiêu trừ thẳng vào quỹ và tự động tính phần hoàn quỹ dư cuối chuyến.</p>
          <button type="button" class="btn btn-primary" id="enable-fund-btn">🏦 Bật quỹ chung ngay</button>
        </div>
      `;
      document.getElementById("enable-fund-btn")?.addEventListener("click", () => {
        group.fundEnabled = true;
        if (!group.fundTargetPerMember) group.fundTargetPerMember = 500000;
        S.logActivity(group, "🏦", "Đã bật chế độ Quỹ chung nhóm");
        persist();
        render();
        toast("Đã bật Quỹ chung nhóm ✓");
      });
      return;
    }

    const fundBills = (group.expenses || []).filter((e) => (e.payers || []).some((p) => p.memberId === C.FUND_ID && Number(p.amount) > 0));
    const isDeficit = summary.fundBalance < 0;
    const target = Number(group.fundTargetPerMember) || 0;

    tabEl.innerHTML = `
      ${isDeficit ? `
        <div class="validation-pill err mb-4" style="padding:12px 16px;">
          <span>⚠️ <strong>Cảnh báo âm quỹ!</strong> Quỹ chung đang chi vượt ${U.formatVND(-summary.fundBalance)} so với tổng tiền đã đóng. Hãy thu thêm quỹ hoặc chuyển sang ghi nhận người ứng bù.</span>
        </div>
      ` : ""}

      <div class="row-between mb-3" style="flex-wrap:wrap;">
        <div>
          <h3 style="margin:0;font-size:1.05rem;font-weight:800;">Quỹ chung nhóm</h3>
          <div class="fs-xs text-muted">${target > 0 ? `Mức đóng dự kiến: ${U.formatVND(target)}/người` : "Chưa đặt mức đóng quỹ mục tiêu"}</div>
        </div>
        <button type="button" class="btn btn-sm btn-primary no-print" id="add-fund-btn">＋ Ghi nhận đóng quỹ</button>
      </div>

      <div class="grid grid-3 mb-4">
        <div class="stat-card">
          <div class="stat-icon">💰</div>
          <div class="stat-label">Tổng đã thu quỹ</div>
          <div class="stat-value money text-pos">${U.formatVND(summary.fundTotalIn)}</div>
          <div class="stat-foot">${(group.fundContributions || []).length} lượt đóng</div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--color-warning-50);color:var(--color-warning-600);">📤</div>
          <div class="stat-label">Đã chi từ quỹ</div>
          <div class="stat-value money">${U.formatVND(summary.fundSpent)}</div>
          <div class="stat-foot">${fundBills.length} hóa đơn trả bằng quỹ</div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:${isDeficit ? "var(--color-danger-50)" : "var(--color-primary-50)"};color:${isDeficit ? "var(--color-danger-600)" : "var(--color-primary-700)"};">${isDeficit ? "⚠️" : "🏦"}</div>
          <div class="stat-label">${isDeficit ? "Quỹ đang âm" : "Số dư quỹ còn lại"}</div>
          <div class="stat-value money ${isDeficit ? "text-neg" : "text-pos"}">${U.formatVND(summary.fundBalance)}</div>
          <div class="stat-foot">${summary.fundBalance > 0 ? "Tự động phân bổ hoàn quỹ dư" : isDeficit ? "Cần bổ sung thêm tiền" : "Đã chi vừa khít"}</div>
        </div>
      </div>

      <div class="card mb-4">
        <div class="card-header">
          <div>
            <h3 class="card-title">Tiến độ đóng quỹ & Hoàn quỹ dư dự kiến</h3>
            <p class="card-subtitle">Số tiền hoàn dư tính theo tỷ lệ phần đã đóng của mỗi thành viên</p>
          </div>
          ${target > 0 ? `
            <div class="filter-chip-row no-print" id="fund-progress-chips">
              <button type="button" class="filter-chip ${ui.fundProgressFilter === "all" ? "active" : ""}" data-fund-prog="all">Tất cả <span class="chip-count">${group.members.length}</span></button>
              <button type="button" class="filter-chip ${ui.fundProgressFilter === "incomplete" ? "active" : ""}" data-fund-prog="incomplete">Chưa đóng đủ <span class="chip-count">${group.members.filter((m) => (summary.fundByMember[m.id] || 0) < target).length}</span></button>
              <button type="button" class="filter-chip ${ui.fundProgressFilter === "complete" ? "active" : ""}" data-fund-prog="complete">Đã đóng đủ <span class="chip-count">${group.members.filter((m) => (summary.fundByMember[m.id] || 0) >= target).length}</span></button>
            </div>
          ` : ""}
        </div>
        <div id="fund-progress-wrap" class="stack-sm"></div>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Lịch sử đóng quỹ</h3>
            ${(group.fundContributions || []).length ? `
              <select class="select no-print" id="fund-contrib-member" style="width:auto;min-width:145px;height:32px;font-size:0.8rem;">
                <option value="all">Tất cả thành viên</option>
                ${group.members.map((m) => `<option value="${m.id}" ${ui.fundContribMember === m.id ? "selected" : ""}>${U.escapeHTML(m.name)}</option>`).join("")}
              </select>
            ` : ""}
          </div>
          ${(group.fundContributions || []).length ? `<div id="fund-contrib-wrap"></div>` : `<p class="fs-sm text-muted" style="margin:0;">Chưa có lượt đóng quỹ nào.</p>`}
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Hóa đơn đã chi từ quỹ</h3>
          </div>
          ${fundBills.length ? `
            <div class="stack-sm">
              ${fundBills.map((exp) => {
                const cat = U.getCategory(exp.category);
                const totalVND = Math.round(Number(exp.totalVND ?? exp.amount) || 0);
                const rawPayers = (exp.payers || []).filter((p) => Number(p.amount) > 0);
                const normPayers = C.allocateInteger(totalVND, rawPayers.map((p) => ({ id: p.memberId, weight: Number(p.amount) })));
                const fundPaid = normPayers[C.FUND_ID] || 0;
                return `
                  <div class="row-between" style="padding:10px 12px;border-radius:var(--radius-sm);background:var(--bg-surface-muted);cursor:pointer;" data-fund-exp="${exp.id}">
                    <div style="min-width:0;">
                      <div class="fw-700 fs-sm truncate">${cat.emoji} ${U.escapeHTML(exp.title)}</div>
                      <div class="fs-xs text-muted">${U.formatDate(exp.date)}${fundPaid < totalVND ? ` · Tổng bill ${U.formatVND(totalVND)}` : ""}</div>
                    </div>
                    <strong class="money text-neg fs-sm">-${U.formatVND(fundPaid)}</strong>
                  </div>
                `;
              }).join("")}
            </div>
          ` : `<p class="fs-sm text-muted" style="margin:0;">Chưa có hóa đơn nào trả bằng quỹ chung.</p>`}
        </div>
      </div>
    `;

    const drawFundProgress = () => {
      const wrap = document.getElementById("fund-progress-wrap");
      if (!wrap) return;
      const list = group.members.filter((m) => {
        if (target <= 0 || ui.fundProgressFilter === "all") return true;
        const contributed = summary.fundByMember[m.id] || 0;
        if (ui.fundProgressFilter === "incomplete") return contributed < target;
        if (ui.fundProgressFilter === "complete") return contributed >= target;
        return true;
      });
      if (!list.length) {
        wrap.innerHTML = `<p class="fs-sm text-muted" style="margin:8px 0;text-align:center;">${ui.fundProgressFilter === "incomplete" ? "Tuyệt vời! Mọi thành viên đều đã đóng đủ quỹ 🎉" : "Chưa có thành viên nào đóng đủ quỹ."}</p>`;
        return;
      }
      wrap.innerHTML = list.map((m) => {
        const contributed = summary.fundByMember[m.id] || 0;
        const refund = summary.fundRefundShares[m.id] || 0;
        const pct = target > 0 ? Math.min(100, Math.round((contributed / target) * 100)) : (contributed > 0 ? 100 : 0);
        const ok = target > 0 ? contributed >= target : contributed > 0;
        return `
          <div data-fund-pick="${m.id}" role="button" tabindex="0" title="Bấm để ghi nhận đóng quỹ cho ${U.escapeHTML(m.name)}" style="display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-radius:var(--radius-sm);background:var(--bg-surface-muted);cursor:pointer;">
            <div class="row-between" style="flex-wrap:wrap;gap:8px;">
              <div class="row" style="gap:8px;">
                ${U.renderAvatarHTML(m, { sizeClass: "avatar-sm", extraStyle: "border:none;" })}
                <span class="fw-700 fs-sm">${U.escapeHTML(m.name)}</span>
                ${ok ? `<span class="badge badge-success">✓ Đã đủ</span>` : `<span class="badge badge-warning">Thiếu ${U.formatVND(Math.max(0, target - contributed))}</span>`}
              </div>
              <div class="row-wrap fs-xs" style="align-items:center;">
                <span class="money">Đã đóng: <strong>${U.formatVND(contributed)}</strong>${target > 0 ? ` / ${U.formatVND(target)}` : ""}</span>
                ${summary.fundBalance > 0 ? `<span class="badge badge-primary money">Hoàn dư dự kiến: ${U.formatVND(refund)}</span>` : ""}
                <span class="badge" style="background:var(--bg-surface);border:1px solid var(--border-subtle);">＋ Đóng quỹ</span>
              </div>
            </div>
            <div class="budget-bar">
              <div class="budget-bar-fill" style="width:${pct}%;background:${ok ? "var(--color-success-500)" : "var(--color-warning-500)"};"></div>
            </div>
          </div>
        `;
      }).join("");
      wrap.querySelectorAll("[data-fund-pick]").forEach((row) => {
        row.onclick = () => {
          const mid = row.dataset.fundPick;
          const contributed = summary.fundByMember[mid] || 0;
          const remain = target > contributed ? target - contributed : 0;
          M.openFundModal(group, (fc) => {
            group.fundContributions = group.fundContributions || [];
            group.fundContributions.unshift(fc);
            S.logActivity(group, "🏦", `${memberMap[fc.memberId]?.name || "?"} đóng quỹ ${U.formatVND(fc.amount)}`);
            persist();
            render();
            toast(`Đã ghi nhận ${memberMap[fc.memberId]?.name || ""} đóng quỹ ✓`);
          }, null, { defaultMemberId: mid, defaultAmount: remain > 0 ? remain : undefined });
        };
      });
    };

    const drawFundContribs = () => {
      const wrap = document.getElementById("fund-contrib-wrap");
      if (!wrap) return;
      const allFc = [...(group.fundContributions || [])].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
      const visible = allFc.filter((fc) => ui.fundContribMember === "all" || fc.memberId === ui.fundContribMember);
      const sumFc = visible.reduce((s, fc) => s + Math.round(Number(fc.amount) || 0), 0);
      const isFiltered = ui.fundContribMember !== "all";

      const summaryHtml = `
        <div class="filter-summary-bar mb-2">
          <span>Hiển thị <strong>${visible.length}</strong> / ${allFc.length} lượt · Tổng <strong class="money">${U.formatVND(sumFc)}</strong></span>
          ${isFiltered ? `<button type="button" class="filter-clear-btn no-print" id="clear-fund-contrib-filter">✕ Xóa</button>` : ""}
        </div>
      `;

      if (!visible.length) {
        wrap.innerHTML = `${summaryHtml}<p class="fs-sm text-muted" style="margin:8px 0 0;text-align:center;">Thành viên này chưa có lượt đóng quỹ nào.</p>`;
      } else {
        wrap.innerHTML = `
          ${summaryHtml}
          <div class="stack-sm">
            ${visible.map((fc) => `
              <div class="row-between" style="padding:10px 12px;border-radius:var(--radius-sm);background:var(--bg-surface-muted);gap:10px;">
                <div style="min-width:0;flex:1;">
                  <div class="fw-700 fs-sm">${U.escapeHTML(memberMap[fc.memberId]?.name || "?")}</div>
                  <div class="fs-xs text-muted">${U.formatDate(fc.date)}${fc.note ? ` · ${U.escapeHTML(fc.note)}` : ""}</div>
                </div>
                <div class="row" style="gap:6px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end;">
                  <strong class="money text-pos fs-sm">+${U.formatVND(fc.amount)}</strong>
                  <button type="button" class="btn btn-xs btn-secondary no-print" data-edit-fc="${fc.id}" title="Sửa khoản đóng quỹ">✏️ Sửa</button>
                  <button type="button" class="btn-icon no-print" style="width:28px;height:28px;" data-del-fc="${fc.id}" title="Xóa khoản đóng quỹ" aria-label="Xóa">🗑️</button>
                </div>
              </div>
            `).join("")}
          </div>
        `;
      }

      document.getElementById("clear-fund-contrib-filter")?.addEventListener("click", () => {
        ui.fundContribMember = "all";
        const sel = document.getElementById("fund-contrib-member");
        if (sel) sel.value = "all";
        drawFundContribs();
      });
      wrap.querySelectorAll("[data-edit-fc]").forEach((btn) => {
        btn.onclick = () => editFundContribution(group, btn.dataset.editFc);
      });
      wrap.querySelectorAll("[data-del-fc]").forEach((btn) => {
        btn.onclick = () => deleteFundContribution(group, btn.dataset.delFc);
      });
    };

    tabEl.querySelectorAll("[data-fund-prog]").forEach((btn) => {
      btn.onclick = () => {
        ui.fundProgressFilter = btn.dataset.fundProg;
        tabEl.querySelectorAll("[data-fund-prog]").forEach((b) => b.classList.toggle("active", b === btn));
        drawFundProgress();
      };
    });
    document.getElementById("fund-contrib-member")?.addEventListener("change", (e) => {
      ui.fundContribMember = e.target.value;
      drawFundContribs();
    });

    document.getElementById("add-fund-btn")?.addEventListener("click", () => {
      M.openFundModal(group, (fc) => {
        group.fundContributions = group.fundContributions || [];
        group.fundContributions.unshift(fc);
        S.logActivity(group, "🏦", `${memberMap[fc.memberId]?.name || "?"} đóng quỹ ${U.formatVND(fc.amount)}`);
        persist();
        render();
        toast(`Đã ghi nhận đóng quỹ ${U.formatVND(fc.amount)} ✓`);
      });
    });
    tabEl.querySelectorAll("[data-fund-exp]").forEach((row) => {
      row.onclick = () => openEditExpense(group, row.dataset.fundExp);
    });

    drawFundProgress();
    drawFundContribs();
  }

  /* ---- TAB 4: MEMBERS ---- */
  function renderMembersTab(tabEl, group, summary, me) {
    const members = group.members || [];
    const posCount = members.filter((m) => (summary.balances[m.id] || 0) > 0).length;
    const negCount = members.filter((m) => (summary.balances[m.id] || 0) < 0).length;
    const zeroCount = members.filter((m) => (summary.balances[m.id] || 0) === 0).length;
    const missingBankCount = members.filter((m) => !(m.bankCode && m.accountNo)).length;
    const existingKeys = new Set(members.map((m) => U.removeDiacritics(m.name || "").toLowerCase().trim()));
    const availableContacts = (S.loadContacts?.() || []).filter((c) => !existingKeys.has(U.removeDiacritics(c.name || "").toLowerCase().trim()));

    tabEl.innerHTML = `
      <div class="row-between mb-3" style="flex-wrap:wrap;">
        <div>
          <h3 style="margin:0;font-size:1.05rem;font-weight:800;">Thành viên (${members.length})</h3>
          <div class="fs-xs text-muted">Cập nhật số tài khoản ngân hàng để tự động tạo mã VietQR khi thanh toán</div>
        </div>
        <div class="row no-print" style="gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm btn-soft" id="mem-load-demo-btn">🔄 Nạp dữ liệu mẫu</button>
          <button type="button" class="btn btn-sm btn-primary" id="add-member-btn">＋ Thêm thành viên</button>
        </div>
      </div>

      ${availableContacts.length ? `
        <div class="card mb-3 no-print" style="padding:12px 14px;background:var(--bg-surface-muted);">
          <div class="row-between mb-2" style="gap:8px;">
            <span class="fs-xs fw-800 text-muted">📒 THÊM NHANH TỪ DANH BẠ ĐÃ LƯU (${availableContacts.length})</span>
            ${availableContacts.length > 1 ? `<button type="button" class="btn btn-xs btn-soft" id="mem-add-all-contacts">＋ Thêm tất cả</button>` : ""}
          </div>
          <div class="row-wrap" style="gap:6px;">
            ${availableContacts.map((c) => `<button type="button" class="quick-pill" data-quick-add-ct="${c.id}">${c.bankCode && c.accountNo ? "🏦 " : "＋ "}${U.escapeHTML(c.name)}</button>`).join("")}
          </div>
        </div>
      ` : ""}

      <div class="compact-filter-bar mb-3 no-print">
        <input class="input" id="member-search-input" type="search" placeholder="🔎 Tìm tên thành viên..." value="${U.escapeHTML(ui.memberSearch)}" style="width:210px;height:34px;font-size:0.82rem;" />
        <div class="filter-chip-row" id="member-filter-chips">
          <button type="button" class="filter-chip ${ui.memberFilter === "all" ? "active" : ""}" data-mem-chip="all">Tất cả <span class="chip-count">${members.length}</span></button>
          <button type="button" class="filter-chip ${ui.memberFilter === "pos" ? "active" : ""}" data-mem-chip="pos">Nhận lại (+) <span class="chip-count">${posCount}</span></button>
          <button type="button" class="filter-chip ${ui.memberFilter === "neg" ? "active" : ""}" data-mem-chip="neg">Cần trả (−) <span class="chip-count">${negCount}</span></button>
          <button type="button" class="filter-chip ${ui.memberFilter === "zero" ? "active" : ""}" data-mem-chip="zero">Cân bằng <span class="chip-count">${zeroCount}</span></button>
          <button type="button" class="filter-chip ${ui.memberFilter === "missing_bank" ? "active" : ""}" data-mem-chip="missing_bank">Thiếu STK <span class="chip-count">${missingBankCount}</span></button>
        </div>
      </div>

      <div id="members-grid-wrap"></div>
    `;

    const drawMembers = () => {
      const wrap = document.getElementById("members-grid-wrap");
      if (!wrap) return;
      const q = U.removeDiacritics(ui.memberSearch || "").toLowerCase().trim();
      const visible = members.filter((m) => {
        const bal = summary.balances[m.id] || 0;
        const hasBank = Boolean(m.bankCode && m.accountNo);
        if (ui.memberFilter === "pos" && !(bal > 0)) return false;
        if (ui.memberFilter === "neg" && !(bal < 0)) return false;
        if (ui.memberFilter === "zero" && bal !== 0) return false;
        if (ui.memberFilter === "missing_bank" && hasBank) return false;
        if (q) {
          const hay = U.removeDiacritics([m.name, m.accountNo || "", m.accountName || "", m.bankCode || ""].join(" ")).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const isFiltered = Boolean(q) || ui.memberFilter !== "all";
      const summaryHtml = isFiltered ? `
        <div class="filter-summary-bar mb-3 no-print">
          <span>Đang hiển thị <strong>${visible.length}</strong> / ${members.length} thành viên</span>
          <button type="button" class="filter-clear-btn" id="clear-member-filters">✕ Xóa bộ lọc</button>
        </div>
      ` : "";

      if (!visible.length) {
        wrap.innerHTML = `
          ${summaryHtml}
          <div class="card empty-state" style="padding:28px 16px;">
            <div class="empty-emoji">👥</div>
            <h3>Không tìm thấy thành viên phù hợp</h3>
            <p class="fs-sm" style="margin-bottom:12px;">Thử đổi từ khóa tìm kiếm hoặc chọn bộ lọc khác.</p>
            <button type="button" class="btn btn-sm btn-secondary" id="reset-member-filters">✕ Xóa bộ lọc</button>
          </div>
        `;
      } else {
        wrap.innerHTML = `
          ${summaryHtml}
          <div class="grid grid-2">
            ${visible.map((m) => {
              const paid = summary.paidByMember[m.id] || 0;
              const consumed = summary.consumedByMember[m.id] || 0;
              const bal = summary.balances[m.id] || 0;
              const hasBank = Boolean(m.bankCode && m.accountNo);
              const bank = hasBank ? U.getBank(m.bankCode) : null;
              return `
                <div class="card">
                  <div class="row-between" style="align-items:flex-start;">
                    <div class="row" style="gap:12px;min-width:0;">
                      ${U.renderAvatarHTML(m, { sizeClass: "avatar-lg", extraStyle: "border:none;" })}
                      <div style="min-width:0;">
                        <div class="fw-800" style="font-size:1.02rem;">
                          ${U.escapeHTML(m.name)}
                          ${me && m.id === me.id ? `<span class="badge badge-primary" style="margin-left:4px;">Bạn</span>` : ""}
                        </div>
                        <div class="mt-2" style="margin-top:4px;">
                          ${hasBank
                            ? `<div class="fs-xs text-muted">🏦 <strong>${U.escapeHTML(bank?.name || m.bankCode)}</strong> · <span class="money" style="font-family:var(--font-mono);">${U.escapeHTML(m.accountNo)}</span>${m.accountName ? `<br>${U.escapeHTML(m.accountName)}` : ""}</div>`
                            : `<span class="badge badge-warning">⚠️ Chưa thêm STK — chưa tạo được VietQR</span>`
                          }
                        </div>
                      </div>
                    </div>
                    <div class="row no-print" style="gap:4px;">
                      <button type="button" class="btn btn-xs ${hasBank ? "btn-soft" : "btn-secondary"}" data-qr-mem="${m.id}" title="Xem mã VietQR &amp; STK">${hasBank ? "📱 VietQR" : "＋ STK"}</button>
                      <button type="button" class="btn btn-xs btn-secondary" data-edit-mem="${m.id}" title="Sửa tên, avatar &amp; ngân hàng">✏️ Sửa</button>
                      <button type="button" class="btn-icon" style="width:28px;height:28px;" data-del-mem="${m.id}" title="Xóa thành viên">🗑️</button>
                    </div>
                  </div>

                  <div class="divider mt-3 mb-3"></div>
                  <div class="grid grid-3" style="gap:8px;text-align:center;">
                    <div>
                      <div class="fs-xs text-muted">Đã ứng</div>
                      <div class="fw-800 money fs-sm">${U.formatVND(paid)}</div>
                    </div>
                    <div>
                      <div class="fs-xs text-muted">Phần tiêu</div>
                      <div class="fw-800 money fs-sm">${U.formatVND(consumed)}</div>
                    </div>
                    <div>
                      <div class="fs-xs text-muted">Cân đối</div>
                      <div class="fw-800 money fs-sm ${bal > 0 ? "text-pos" : bal < 0 ? "text-neg" : "text-muted"}">${bal > 0 ? `+${U.formatVND(bal)}` : U.formatVND(bal)}</div>
                    </div>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        `;
      }

      const resetMemFilters = () => {
        ui.memberSearch = "";
        ui.memberFilter = "all";
        const inp = document.getElementById("member-search-input");
        if (inp) inp.value = "";
        tabEl.querySelectorAll("[data-mem-chip]").forEach((b) => b.classList.toggle("active", b.dataset.memChip === "all"));
        drawMembers();
      };
      document.getElementById("clear-member-filters")?.addEventListener("click", resetMemFilters);
      document.getElementById("reset-member-filters")?.addEventListener("click", resetMemFilters);

      wrap.querySelectorAll("[data-qr-mem]").forEach((btn) => {
        btn.onclick = () => {
          const mem = group.members.find((m) => m.id === btn.dataset.qrMem);
          if (!mem) return;
          if (mem.bankCode && mem.accountNo) {
            M.openMemberQRModal(mem, group.name, (m) => openMemberEditor(group, m));
          } else {
            openMemberEditor(group, mem);
          }
        };
      });
      wrap.querySelectorAll("[data-edit-mem]").forEach((btn) => {
        btn.onclick = () => {
          const mem = group.members.find((m) => m.id === btn.dataset.editMem);
          if (mem) openMemberEditor(group, mem);
        };
      });
      wrap.querySelectorAll("[data-del-mem]").forEach((btn) => {
        btn.onclick = () => deleteMember(group, btn.dataset.delMem);
      });
    };

    tabEl.querySelectorAll("[data-quick-add-ct]").forEach((btn) => {
      btn.onclick = () => {
        const ct = availableContacts.find((c) => c.id === btn.dataset.quickAddCt);
        if (!ct) return;
        S.snapshot(state);
        const newMem = {
          id: U.uid("m"),
          name: ct.name,
          color: ct.color || U.AVATAR_COLORS[group.members.length % U.AVATAR_COLORS.length],
          avatarEmoji: ct.avatarEmoji || "",
          avatarImage: ct.avatarImage || "",
          bankCode: ct.bankCode || "",
          accountNo: ct.accountNo || "",
          accountName: ct.accountName || "",
        };
        group.members.push(newMem);
        S.logActivity(group, "👤", `Thêm nhanh từ danh bạ: ${newMem.name}`);
        persist();
        render();
        toast(`Đã thêm ${newMem.name} từ Danh bạ ✓`, { undo: true });
      };
    });
    document.getElementById("mem-add-all-contacts")?.addEventListener("click", () => {
      if (!availableContacts.length) return;
      S.snapshot(state);
      availableContacts.forEach((ct, i) => {
        group.members.push({
          id: U.uid("m"),
          name: ct.name,
          color: ct.color || U.AVATAR_COLORS[(group.members.length + i) % U.AVATAR_COLORS.length],
          avatarEmoji: ct.avatarEmoji || "",
          avatarImage: ct.avatarImage || "",
          bankCode: ct.bankCode || "",
          accountNo: ct.accountNo || "",
          accountName: ct.accountName || "",
        });
      });
      S.logActivity(group, "👥", `Thêm ${availableContacts.length} thành viên từ Danh bạ`);
      persist();
      render();
      toast(`Đã thêm ${availableContacts.length} thành viên từ Danh bạ ✓`, { undo: true });
    });

    document.getElementById("add-member-btn")?.addEventListener("click", () => openMemberEditor(group, null));
    document.getElementById("mem-load-demo-btn")?.addEventListener("click", () => {
      openConfirmModal({
        title: "Nạp nhóm mẫu \"Chuyến đi / Tên nhóm\"?",
        message: "Toàn bộ dữ liệu hiện tại sẽ được thay bằng nhóm Chuyến đi / Tên nhóm (chưa có thành viên nào) và lưu sẵn 6 STK (Trung, Tài, Sơn, Ý, Huy, Huân) vào Danh bạ để bạn thêm thủ công.",
        confirmLabel: "Nạp dữ liệu mẫu",
        onConfirm: () => {
          S.snapshot(state);
          state = S.resetToDemo();
          applyTheme(state.theme);
          render();
          toast("Đã nạp nhóm Chuyến đi / Tên nhóm · Chọn thêm từ Danh bạ nhé ✓", { undo: true });
        },
      });
    });
    document.getElementById("member-search-input")?.addEventListener("input", (e) => {
      ui.memberSearch = e.target.value;
      drawMembers();
    });
    tabEl.querySelectorAll("[data-mem-chip]").forEach((btn) => {
      btn.onclick = () => {
        ui.memberFilter = btn.dataset.memChip;
        tabEl.querySelectorAll("[data-mem-chip]").forEach((b) => b.classList.toggle("active", b === btn));
        drawMembers();
      };
    });

    drawMembers();
  }

  /* ---- TAB 5: STATS (SVG Charts) ---- */
  function renderStatsTab(tabEl, group, summary) {
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m]));
    const topPayerEntry = Object.entries(summary.paidByMember).sort((a, b) => b[1] - a[1])[0];
    const topConsumerEntry = Object.entries(summary.consumedByMember).sort((a, b) => b[1] - a[1])[0];
    const largestExp = [...(group.expenses || [])].sort((a, b) => (Number(b.totalVND ?? b.amount) || 0) - (Number(a.totalVND ?? a.amount) || 0))[0];
    const dayCount = Object.keys(summary.dailyTotals || {}).length || 1;
    const avgPerDay = Math.round(summary.totalSpent / dayCount);

    tabEl.innerHTML = `
      <div class="grid grid-4 mb-4">
        <div class="stat-card">
          <div class="stat-icon">💳</div>
          <div class="stat-label">Ứng tiền nhiều nhất</div>
          <div class="stat-value" style="font-size:1.05rem;">${topPayerEntry && topPayerEntry[1] > 0 ? U.escapeHTML(memberMap[topPayerEntry[0]]?.name || "—") : "—"}</div>
          <div class="stat-foot money">${topPayerEntry && topPayerEntry[1] > 0 ? U.formatVND(topPayerEntry[1]) : "Chưa có dữ liệu"}</div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--color-warning-50);color:var(--color-warning-600);">🔥</div>
          <div class="stat-label">Chi tiêu nhiều nhất</div>
          <div class="stat-value" style="font-size:1.05rem;">${topConsumerEntry && topConsumerEntry[1] > 0 ? U.escapeHTML(memberMap[topConsumerEntry[0]]?.name || "—") : "—"}</div>
          <div class="stat-foot money">${topConsumerEntry && topConsumerEntry[1] > 0 ? U.formatVND(topConsumerEntry[1]) : "Chưa có dữ liệu"}</div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--color-info-50);color:var(--color-info-600);">🏆</div>
          <div class="stat-label">Hóa đơn lớn nhất</div>
          <div class="stat-value money" style="font-size:1.05rem;">${largestExp ? U.formatVND(largestExp.totalVND ?? largestExp.amount) : "—"}</div>
          <div class="stat-foot truncate">${largestExp ? U.escapeHTML(largestExp.title) : "Chưa có hóa đơn"}</div>
        </div>
        <div class="stat-card">
          <div class="stat-icon" style="background:var(--color-purple-50);color:var(--color-purple-600);">📅</div>
          <div class="stat-label">Trung bình / ngày</div>
          <div class="stat-value money" style="font-size:1.05rem;">${U.formatVND(avgPerDay)}</div>
          <div class="stat-foot">Trên ${Object.keys(summary.dailyTotals || {}).length} ngày có chi tiêu</div>
        </div>
      </div>

      <div class="grid grid-2 mb-4">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Chi tiêu theo danh mục</h3>
              <p class="card-subtitle">Tỷ trọng từng nhóm chi phí</p>
            </div>
          </div>
          ${CH.renderCategoryDonut(summary.categoryTotals, summary.totalSpent)}
        </div>
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Đã ứng vs Phần tiêu thực tế</h3>
              <p class="card-subtitle">So sánh từng thành viên trong nhóm</p>
            </div>
          </div>
          ${CH.renderPaidVsShareBars(group.members, summary.paidByMember, summary.consumedByMember)}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Xu hướng chi tiêu theo ngày</h3>
            <p class="card-subtitle">10 ngày có phát sinh chi phí gần nhất</p>
          </div>
        </div>
        ${CH.renderDailyChart(summary.dailyTotals)}
      </div>
    `;
  }

  /* ---- TAB 6: ACTIVITY ---- */
  function renderActivityTab(tabEl, group) {
    const acts = group.activity || [];
    const indexed = acts.map((a, idx) => ({ a, idx, cat: classifyActivity(a) }));
    const countCat = (c) => indexed.filter((x) => x.cat === c).length;

    tabEl.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Nhật ký hoạt động</h3>
            <p class="card-subtitle">Lưu tối đa 100 thao tác gần nhất trong nhóm</p>
          </div>
          ${acts.length ? `<button type="button" class="btn btn-xs btn-danger-soft no-print" id="clear-all-activity-btn">🗑️ Xóa hết nhật ký</button>` : ""}
        </div>
        ${acts.length ? `
          <div class="compact-filter-bar mb-3 no-print">
            <input class="input" id="activity-search-input" type="search" placeholder="🔎 Tìm hoạt động..." value="${U.escapeHTML(ui.activitySearch)}" style="width:210px;height:34px;font-size:0.82rem;" />
            <div class="filter-chip-row" id="activity-filter-chips">
              <button type="button" class="filter-chip ${ui.activityCat === "all" ? "active" : ""}" data-act-cat="all">Tất cả <span class="chip-count">${acts.length}</span></button>
              <button type="button" class="filter-chip ${ui.activityCat === "expense" ? "active" : ""}" data-act-cat="expense">Hóa đơn <span class="chip-count">${countCat("expense")}</span></button>
              <button type="button" class="filter-chip ${ui.activityCat === "settlement" ? "active" : ""}" data-act-cat="settlement">Thanh toán <span class="chip-count">${countCat("settlement")}</span></button>
              <button type="button" class="filter-chip ${ui.activityCat === "fund" ? "active" : ""}" data-act-cat="fund">Quỹ chung <span class="chip-count">${countCat("fund")}</span></button>
              <button type="button" class="filter-chip ${ui.activityCat === "member" ? "active" : ""}" data-act-cat="member">Thành viên <span class="chip-count">${countCat("member")}</span></button>
            </div>
          </div>
          <div id="activity-list-wrap"></div>
        ` : `<div class="empty-state"><div class="empty-emoji">🕘</div><p>Chưa có hoạt động nào.</p></div>`}
      </div>
    `;

    const drawActivity = () => {
      const wrap = document.getElementById("activity-list-wrap");
      if (!wrap) return;
      const q = U.removeDiacritics(ui.activitySearch || "").toLowerCase().trim();
      const visible = indexed.filter(({ a, cat }) => {
        if (ui.activityCat !== "all" && cat !== ui.activityCat) return false;
        if (q) {
          const hay = U.removeDiacritics(String(a.text || "")).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const isFiltered = Boolean(q) || ui.activityCat !== "all";
      const summaryHtml = isFiltered ? `
        <div class="filter-summary-bar mb-2 no-print">
          <span>Đang hiển thị <strong>${visible.length}</strong> / ${acts.length} hoạt động</span>
          <button type="button" class="filter-clear-btn" id="clear-act-filters">✕ Xóa bộ lọc</button>
        </div>
      ` : "";

      if (!visible.length) {
        wrap.innerHTML = `
          ${summaryHtml}
          <div class="empty-state" style="padding:28px 16px;">
            <div class="empty-emoji">🔍</div>
            <h3>Không tìm thấy hoạt động phù hợp</h3>
            <p class="fs-sm" style="margin-bottom:12px;">Hãy thử đổi từ khóa hoặc chọn loại hoạt động khác.</p>
            <button type="button" class="btn btn-sm btn-secondary" id="reset-act-filters">✕ Xóa bộ lọc</button>
          </div>
        `;
      } else {
        wrap.innerHTML = `
          ${summaryHtml}
          <div class="timeline">
            ${visible.map(({ a, idx }) => `
              <div class="timeline-item" style="align-items:flex-start;">
                <div class="timeline-icon">${U.escapeHTML(a.icon || "🧾")}</div>
                <div class="flex-1" style="min-width:0;">
                  <div class="fs-sm" style="font-weight:500;">${U.escapeHTML(a.text)}</div>
                  <div class="fs-xs text-muted">${U.escapeHTML(U.formatTimeAgo(a.ts))}</div>
                </div>
                <button type="button" class="btn-icon no-print" style="width:26px;height:26px;font-size:0.75rem;flex-shrink:0;" data-del-act="${idx}" data-del-act-id="${U.escapeHTML(a.id || "")}" title="Xóa mục nhật ký" aria-label="Xóa">✕</button>
              </div>
            `).join("")}
          </div>
        `;
      }

      const resetAct = () => {
        ui.activitySearch = "";
        ui.activityCat = "all";
        const inp = document.getElementById("activity-search-input");
        if (inp) inp.value = "";
        tabEl.querySelectorAll("[data-act-cat]").forEach((b) => b.classList.toggle("active", b.dataset.actCat === "all"));
        drawActivity();
      };
      document.getElementById("clear-act-filters")?.addEventListener("click", resetAct);
      document.getElementById("reset-act-filters")?.addEventListener("click", resetAct);
      wrap.querySelectorAll("[data-del-act]").forEach((btn) => {
        btn.onclick = () => deleteActivityItem(group, btn.dataset.delActId || Number(btn.dataset.delAct));
      });
    };

    document.getElementById("clear-all-activity-btn")?.addEventListener("click", () => clearAllActivity(group));
    document.getElementById("activity-search-input")?.addEventListener("input", (e) => {
      ui.activitySearch = e.target.value;
      drawActivity();
    });
    tabEl.querySelectorAll("[data-act-cat]").forEach((btn) => {
      btn.onclick = () => {
        ui.activityCat = btn.dataset.actCat;
        tabEl.querySelectorAll("[data-act-cat]").forEach((b) => b.classList.toggle("active", b === btn));
        drawActivity();
      };
    });

    drawActivity();
  }

  /* ------------------------------------------------------------------------
     VIEW 3: QUICK SPLIT CALCULATOR
     ------------------------------------------------------------------------ */
  function computeQuickSplitResult() {
    const q = ui.quick;
    const base = Math.max(0, Number(q.total) || 0);
    const vatAmt = (base * Math.max(0, Number(q.vatPct) || 0)) / 100;
    const tip = Math.max(0, Number(q.tip) || 0);
    const disc = Math.max(0, Number(q.discount) || 0);
    const grandTotal = Math.max(0, Math.round(base + vatAmt + tip - disc));

    const people = q.useCustomNames
      ? q.people.map((p, idx) => ({
          id: `p_${idx}`,
          name: (p.name || `Người ${idx + 1}`).trim(),
          weight: q.mode === "weighted" ? Math.max(0, Number(p.weight) || 0) : 1,
        }))
      : Array.from({ length: Math.max(1, q.peopleCount) }, (_, idx) => ({
          id: `p_${idx}`,
          name: `Người ${idx + 1}`,
          weight: 1,
        }));

    const shares = C.allocateInteger(grandTotal, people.map((p) => ({ id: p.id, weight: p.weight })));
    const results = people.map((p) => {
      const exact = shares[p.id] || 0;
      const rounded = q.roundStep > 0 ? C.roundNearest(exact, q.roundStep) : exact;
      return { ...p, exact, rounded };
    });

    const totalWeight = people.reduce((s, p) => s + p.weight, 0);
    const roundedSum = results.reduce((s, r) => s + r.rounded, 0);

    return { base, vatAmt: Math.round(vatAmt), tip, disc, grandTotal, results, totalWeight, roundedSum };
  }

  function renderQuickSplit(container) {
    const q = ui.quick;
    if (q.mode === "weighted" && !q.useCustomNames) q.useCustomNames = true;

    container.innerHTML = `
      <div class="grid grid-2" style="align-items:start;">
        <div class="card stack">
          <div>
            <h2 class="card-title">⚡ Thông tin hóa đơn nhanh</h2>
            <p class="card-subtitle">Hỗ trợ nhập tắt kiểu Việt Nam: 450k, 1.5tr, 2tr3</p>
          </div>

          <div class="form-group">
            <label class="form-label" for="qs-title">Tên hóa đơn</label>
            <input class="input" id="qs-title" value="${U.escapeHTML(q.title)}" placeholder="VD: Bữa trưa văn phòng, Trà sữa..." />
          </div>

          <div class="form-group">
            <label class="form-label" for="qs-total">Tổng tiền bill (chưa tính VAT/tip)</label>
            <input class="input input-lg-money" id="qs-total" inputmode="numeric" value="${U.escapeHTML(q.totalRaw)}" placeholder="VD: 600k" />
          </div>

          <div class="form-row-3">
            <div class="form-group">
              <label class="form-label" for="qs-vat">VAT / Phí (%)</label>
              <input class="input" id="qs-vat" type="number" step="0.5" min="0" value="${q.vatPct || ""}" placeholder="0" />
            </div>
            <div class="form-group">
              <label class="form-label" for="qs-tip">Tip (+)</label>
              <input class="input money" id="qs-tip" inputmode="numeric" value="${U.escapeHTML(q.tipRaw)}" placeholder="0" />
            </div>
            <div class="form-group">
              <label class="form-label" for="qs-discount">Giảm giá (−)</label>
              <input class="input money" id="qs-discount" inputmode="numeric" value="${U.escapeHTML(q.discountRaw)}" placeholder="0" />
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Kiểu chia</label>
              <div class="segmented w-full" id="qs-mode-seg">
                <button type="button" data-qmode="equal" class="${q.mode === "equal" ? "active" : ""}" style="flex:1;">Chia đều</button>
                <button type="button" data-qmode="weighted" class="${q.mode === "weighted" ? "active" : ""}" style="flex:1;">Theo suất</button>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Làm tròn tiền mặt</label>
              <select class="select" id="qs-round">
                <option value="0" ${q.roundStep === 0 ? "selected" : ""}>Chính xác từng đồng</option>
                <option value="1000" ${q.roundStep === 1000 ? "selected" : ""}>Làm tròn 1.000đ</option>
                <option value="5000" ${q.roundStep === 5000 ? "selected" : ""}>Làm tròn 5.000đ</option>
                <option value="10000" ${q.roundStep === 10000 ? "selected" : ""}>Làm tròn 10.000đ</option>
              </select>
            </div>
          </div>

          <div class="divider"></div>

          <div class="row-between">
            <span class="form-label" style="margin:0;">Số người chia</span>
            <label class="row fs-xs" style="cursor:pointer;gap:6px;">
              <input type="checkbox" id="qs-custom-toggle" ${q.useCustomNames ? "checked" : ""} style="accent-color:var(--color-primary-600);" />
              Đặt tên từng người
            </label>
          </div>

          <div id="qs-people-editor"></div>
        </div>

        <div class="card stack" id="qs-result-card"></div>
      </div>
    `;

    const drawPeopleEditor = () => {
      const box = document.getElementById("qs-people-editor");
      if (!box) return;
      if (!q.useCustomNames) {
        box.innerHTML = `
          <div class="row-between" style="padding:10px 14px;border-radius:var(--radius-sm);background:var(--bg-surface-muted);">
            <button type="button" class="btn btn-sm btn-secondary" id="qs-dec">−</button>
            <div style="text-align:center;">
              <strong class="money" style="font-size:1.35rem;">${q.peopleCount}</strong>
              <span class="fs-xs text-muted" style="display:block;">người</span>
            </div>
            <button type="button" class="btn btn-sm btn-secondary" id="qs-inc">＋</button>
          </div>
        `;
        document.getElementById("qs-dec").onclick = () => {
          q.peopleCount = Math.max(1, q.peopleCount - 1);
          drawPeopleEditor();
          drawResult();
        };
        document.getElementById("qs-inc").onclick = () => {
          q.peopleCount = Math.min(50, q.peopleCount + 1);
          drawPeopleEditor();
          drawResult();
        };
      } else {
        box.innerHTML = `
          <div class="stack-sm">
            ${q.people.map((p, idx) => `
              <div class="row" style="gap:8px;">
                <input class="input flex-1" style="height:36px;" data-qp-name="${idx}" value="${U.escapeHTML(p.name)}" placeholder="Tên người ${idx + 1}" />
                ${q.mode === "weighted" ? `
                  <input class="input money" style="height:36px;width:82px;text-align:center;" type="number" step="0.5" min="0" data-qp-weight="${idx}" value="${p.weight}" title="Hệ số / số suất" />
                ` : ""}
                ${q.people.length > 1 ? `<button type="button" class="btn-icon" style="width:32px;height:32px;" data-qp-del="${idx}" title="Xóa">✕</button>` : ""}
              </div>
            `).join("")}
            <button type="button" class="btn btn-sm btn-secondary" id="qs-add-person">＋ Thêm người</button>
          </div>
        `;
        box.querySelectorAll("[data-qp-name]").forEach((el) => {
          el.oninput = (e) => {
            q.people[Number(e.target.dataset.qpName)].name = e.target.value;
            drawResult();
          };
        });
        box.querySelectorAll("[data-qp-weight]").forEach((el) => {
          el.oninput = (e) => {
            q.people[Number(e.target.dataset.qpWeight)].weight = Math.max(0, parseFloat(e.target.value) || 0);
            drawResult();
          };
        });
        box.querySelectorAll("[data-qp-del]").forEach((btn) => {
          btn.onclick = () => {
            q.people.splice(Number(btn.dataset.qpDel), 1);
            drawPeopleEditor();
            drawResult();
          };
        });
        document.getElementById("qs-add-person").onclick = () => {
          q.people.push({ name: `Người ${q.people.length + 1}`, weight: 1 });
          drawPeopleEditor();
          drawResult();
        };
      }
    };

    const drawResult = () => {
      const card = document.getElementById("qs-result-card");
      if (!card) return;
      const res = computeQuickSplitResult();
      const perAvg = res.results.length ? Math.round(res.grandTotal / res.results.length) : 0;
      const roundDiff = res.roundedSum - res.grandTotal;

      card.innerHTML = `
        <div class="hero-banner" style="margin-bottom:0;padding:20px 22px;">
          <div class="hero-label">Tổng bill cần chia (${res.results.length} người)</div>
          <div class="hero-amount money">${U.formatVND(res.grandTotal)}</div>
          <div class="hero-hint money">
            Gốc ${U.formatVND(res.base)}
            ${res.vatAmt ? ` + VAT ${U.formatVND(res.vatAmt)}` : ""}
            ${res.tip ? ` + Tip ${U.formatVND(res.tip)}` : ""}
            ${res.disc ? ` − Giảm ${U.formatVND(res.disc)}` : ""}
          </div>
          ${q.mode === "equal" && !q.useCustomNames ? `
            <div style="margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.2);">
              <div class="fs-xs" style="opacity:0.86;">Mỗi người trả</div>
              <div class="fw-800 money" style="font-size:1.5rem;">${U.formatVND(q.roundStep > 0 ? C.roundNearest(perAvg, q.roundStep) : perAvg)}</div>
            </div>
          ` : ""}
        </div>

        <div class="stack-sm">
          ${res.results.map((r) => `
            <div class="row-between" style="padding:9px 12px;border-radius:var(--radius-sm);background:var(--bg-surface-muted);">
              <div>
                <span class="fw-700 fs-sm">${U.escapeHTML(r.name)}</span>
                ${q.mode === "weighted" ? `<span class="badge" style="margin-left:6px;">${r.weight} suất</span>` : ""}
              </div>
              <div style="text-align:right;">
                <strong class="money">${U.formatVND(r.rounded)}</strong>
                ${q.roundStep > 0 && r.rounded !== r.exact ? `<div class="fs-xs text-muted money">Chính xác: ${U.formatVND(r.exact)}</div>` : ""}
              </div>
            </div>
          `).join("")}
        </div>

        ${q.roundStep > 0 && roundDiff !== 0 ? `
          <div class="fs-xs text-muted money">
            Tổng sau làm tròn: <strong>${U.formatVND(res.roundedSum)}</strong> (${roundDiff > 0 ? `dư +${U.formatVND(roundDiff)}` : `thiếu ${U.formatVND(roundDiff)}`} so với bill gốc)
          </div>
        ` : ""}

        <div class="row-wrap">
          <button type="button" class="btn btn-primary flex-1" id="qs-copy-zalo">📋 Copy kết quả gửi Zalo</button>
          <button type="button" class="btn btn-secondary" id="qs-to-group">＋ Chuyển vào nhóm</button>
        </div>
      `;

      document.getElementById("qs-copy-zalo").onclick = async () => {
        const lines = [
          `⚡ CHIA BILL NHANH: ${q.title || "Hóa đơn"}`,
          `━━━━━━━━━━━━━━━━━━`,
          `💰 Tổng bill: ${U.formatVND(res.grandTotal)}`,
        ];
        if (res.vatAmt || res.tip || res.disc) {
          lines.push(`   (Gốc ${U.formatVND(res.base)}${res.vatAmt ? ` + VAT ${U.formatVND(res.vatAmt)}` : ""}${res.tip ? ` + Tip ${U.formatVND(res.tip)}` : ""}${res.disc ? ` − Giảm ${U.formatVND(res.disc)}` : ""})`);
        }
        lines.push(``);
        res.results.forEach((r) => {
          lines.push(`• ${r.name}${q.mode === "weighted" ? ` (${r.weight} suất)` : ""}: ${U.formatVND(r.rounded)}`);
        });
        lines.push(``);
        lines.push(`Tính nhanh bằng Bill550 ✨`);
        const ok = await U.copyText(lines.join("\n"));
        toast(ok ? "Đã copy kết quả! Dán ngay vào Zalo nhé." : "Không thể sao chép.");
      };

      document.getElementById("qs-to-group").onclick = () => convertQuickSplitToGroup(res);
    };

    document.getElementById("qs-title").oninput = (e) => { q.title = e.target.value; };
    document.getElementById("qs-total").oninput = (e) => {
      q.totalRaw = e.target.value;
      q.total = U.parseAmount(e.target.value);
      drawResult();
    };
    document.getElementById("qs-vat").oninput = (e) => {
      q.vatPct = Math.max(0, parseFloat(e.target.value) || 0);
      drawResult();
    };
    document.getElementById("qs-tip").oninput = (e) => {
      q.tipRaw = e.target.value;
      q.tip = U.parseAmount(e.target.value);
      drawResult();
    };
    document.getElementById("qs-discount").oninput = (e) => {
      q.discountRaw = e.target.value;
      q.discount = U.parseAmount(e.target.value);
      drawResult();
    };
    document.getElementById("qs-round").onchange = (e) => {
      q.roundStep = Number(e.target.value) || 0;
      drawResult();
    };
    container.querySelectorAll("[data-qmode]").forEach((btn) => {
      btn.onclick = () => {
        q.mode = btn.dataset.qmode;
        if (q.mode === "weighted" && !q.useCustomNames) {
          q.useCustomNames = true;
          if (q.people.length !== q.peopleCount) {
            q.people = Array.from({ length: Math.max(1, Math.min(20, q.peopleCount)) }, (_, idx) => q.people[idx] || { name: `Người ${idx + 1}`, weight: 1 });
          }
          document.getElementById("qs-custom-toggle").checked = true;
        }
        container.querySelectorAll("[data-qmode]").forEach((b) => b.classList.toggle("active", b === btn));
        drawPeopleEditor();
        drawResult();
      };
    });
    document.getElementById("qs-custom-toggle").onchange = (e) => {
      q.useCustomNames = e.target.checked;
      if (q.useCustomNames && q.people.length !== q.peopleCount) {
        q.people = Array.from({ length: Math.max(1, Math.min(20, q.peopleCount)) }, (_, idx) => q.people[idx] || { name: `Người ${idx + 1}`, weight: 1 });
      }
      drawPeopleEditor();
      drawResult();
    };

    drawPeopleEditor();
    drawResult();
  }

  function convertQuickSplitToGroup(res) {
    if (res.grandTotal <= 0) {
      toast("Tổng tiền hóa đơn phải lớn hơn 0.");
      return;
    }
    if (!state.groups.length) {
      toast("Bạn chưa có nhóm nào — hãy tạo nhóm trước nhé.");
      openCreateGroup();
      return;
    }
    const openGroups = state.groups.filter((g) => !g.archived);
    const list = openGroups.length ? openGroups : state.groups;

    const launchForGroup = (group) => {
      const prefill = {
        id: U.uid("exp"),
        title: ui.quick.title || "Hóa đơn chia nhanh",
        category: "food",
        date: U.todayISO(),
        currency: group.currency || "VND",
        exchangeRate: 1,
        subtotal: res.base,
        amount: res.grandTotal,
        totalVND: res.grandTotal,
        extraPercent: ui.quick.vatPct || 0,
        extraAmount: ui.quick.tip || 0,
        discountAmount: ui.quick.discount || 0,
        payers: [{ memberId: getMyMember(group)?.id || group.members[0]?.id, amount: res.grandTotal }],
        splitType: ui.quick.mode === "weighted" ? "shares" : "equal",
        participants: group.members.map((m) => m.id),
        splitData: Object.fromEntries(group.members.map((m, i) => [m.id, ui.quick.mode === "weighted" ? (res.results[i]?.weight ?? 1) : 1])),
        note: `Chuyển từ Chia bill nhanh (${res.results.length} người)`,
      };
      const summary = C.computeGroupSummary(group);
      M.openExpenseModal(group, prefill, summary, (draft) => {
        draft.id = U.uid("exp");
        draft.createdAt = Date.now();
        group.expenses.unshift(draft);
        S.logActivity(group, U.getCategory(draft.category).emoji, `Thêm bill từ Chia nhanh: "${draft.title}" (${U.formatVND(draft.totalVND)})`);
        state.activeView = "group";
        state.activeGroupId = group.id;
        state.activeTab = "expenses";
        persist();
        render();
        toast(`Đã thêm "${draft.title}" vào nhóm ${group.name} ✓`);
      }, { isNew: true });
    };

    if (list.length === 1) {
      launchForGroup(list[0]);
      return;
    }

    const root = document.getElementById("modal-root");
    root.innerHTML = `
      <div class="modal-backdrop" id="active-modal-backdrop">
        <div class="modal-panel modal-sm" role="dialog" aria-modal="true">
          <div class="modal-head">
            <h2>Chọn nhóm để lưu hóa đơn</h2>
            <button type="button" class="btn-icon" data-modal-close>✕</button>
          </div>
          <div class="modal-body stack-sm">
            ${list.map((g) => `
              <button type="button" class="btn btn-secondary w-full" style="justify-content:flex-start;height:48px;" data-pick-grp="${g.id}">
                <span style="font-size:1.2rem;">${g.emoji || "🧾"}</span>
                <span class="flex-1 truncate" style="text-align:left;">${U.escapeHTML(g.name)}</span>
                <span class="fs-xs text-muted">${g.members.length} người</span>
              </button>
            `).join("")}
          </div>
        </div>
      </div>
    `;
    document.body.style.overflow = "hidden";
    const backdrop = document.getElementById("active-modal-backdrop");
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) M.close(); });
    root.querySelectorAll("[data-modal-close]").forEach((b) => b.addEventListener("click", M.close));
    root.querySelectorAll("[data-pick-grp]").forEach((btn) => {
      btn.onclick = () => {
        const g = state.groups.find((x) => x.id === btn.dataset.pickGrp);
        M.close();
        if (g) launchForGroup(g);
      };
    });
  }

  /* ------------------------------------------------------------------------
     VIEW 4: SETTINGS & BACKUP
     ------------------------------------------------------------------------ */
  function renderSettings(container) {
    const allNames = collectAllUserNames();
    const totalBills = state.groups.reduce((s, g) => s + (g.expenses?.length || 0), 0);

    container.innerHTML = `
      <div class="grid grid-2" style="align-items:start;">
        <div class="card stack">
          <div>
            <h2 class="card-title">🎨 Giao diện & Cá nhân hóa</h2>
            <p class="card-subtitle">Áp dụng tức thì trên thiết bị hiện tại</p>
          </div>

          <div class="row-between" style="padding:12px 14px;border-radius:var(--radius-sm);background:var(--bg-surface-muted);">
            <div>
              <div class="fw-700 fs-sm">Chế độ màu</div>
              <div class="fs-xs text-muted">Hiện tại: ${state.theme === "dark" ? "Giao diện Tối (Dark)" : "Giao diện Sáng (Light)"}</div>
            </div>
            <div class="segmented" id="settings-theme-seg">
              <button type="button" data-theme-val="light" class="${state.theme !== "dark" ? "active" : ""}">☀️ Sáng</button>
              <button type="button" data-theme-val="dark" class="${state.theme === "dark" ? "active" : ""}">🌙 Tối</button>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="settings-whoami">Tên mặc định "Tôi là ai"</label>
            <input class="input" id="settings-whoami" list="whoami-suggestions" value="${U.escapeHTML(state.currentUserName)}" placeholder="Nhập tên của bạn (VD: Trung)" />
            <datalist id="whoami-suggestions">
              ${allNames.map((n) => `<option value="${U.escapeHTML(n)}"></option>`).join("")}
            </datalist>
            <span class="form-hint">Bill550 tự khớp tên này (không phân biệt dấu) với thành viên trong từng nhóm để tính số dư của riêng bạn.</span>
          </div>

          <div class="divider"></div>
          <a href="./design-system.html" class="btn btn-secondary w-full" style="justify-content:space-between;">
            <span>🎨 Mở Bill550 Design System</span>
            <span>↗</span>
          </a>
        </div>

        <div class="card stack">
          <div>
            <h2 class="card-title">💾 Sao lưu & Quản lý dữ liệu</h2>
            <p class="card-subtitle">Đang lưu ${state.groups.length} nhóm · ${totalBills} hóa đơn trong trình duyệt</p>
          </div>

          <div class="stack-sm">
            <button type="button" class="btn btn-soft w-full" id="btn-open-ai">🤖 Hỏi AI về hóa đơn</button>
            <button type="button" class="btn btn-soft w-full" id="btn-open-contacts">📒 Danh bạ &amp; STK ngân hàng quen</button>
            <button type="button" class="btn btn-soft w-full" id="btn-open-cloud">☁️ Đồng bộ Cloud &amp; Lịch sử Bill (Supabase)</button>
            <button type="button" class="btn btn-primary w-full" id="btn-export-json">⬇️ Xuất bản sao lưu JSON</button>
            <label class="btn btn-secondary w-full" style="cursor:pointer;">
              ⬆️ Khôi phục từ file JSON
              <input type="file" accept="application/json,.json" id="input-import-json" style="display:none;" />
            </label>
          </div>

          <div class="divider"></div>

          <div class="stack-sm">
            <button type="button" class="btn btn-secondary w-full" id="btn-reset-demo">🔄 Khôi phục dữ liệu mẫu tiếng Việt</button>
            <button type="button" class="btn btn-danger-soft w-full" id="btn-clear-all">🗑️ Xóa toàn bộ dữ liệu (bắt đầu trống)</button>
          </div>
        </div>
      </div>

      <div class="card mt-4">
        <div class="card-header">
          <div>
            <h3 class="card-title">⌨️ Phím tắt nhanh</h3>
            <p class="card-subtitle">Thao tác nhanh hơn trên máy tính</p>
          </div>
        </div>
        <div class="grid grid-2">
          <div class="row-between" style="padding:10px 12px;border-radius:var(--radius-sm);background:var(--bg-surface-muted);">
            <span class="fs-sm">Thêm hóa đơn mới trong nhóm</span>
            <kbd class="badge">N</kbd>
          </div>
          <div class="row-between" style="padding:10px 12px;border-radius:var(--radius-sm);background:var(--bg-surface-muted);">
            <span class="fs-sm">Đóng hộp thoại / menu</span>
            <kbd class="badge">Esc</kbd>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll("[data-theme-val]").forEach((btn) => {
      btn.onclick = () => {
        applyTheme(btn.dataset.themeVal);
        persist();
        renderSettings(container);
      };
    });

    document.getElementById("settings-whoami").addEventListener("change", (e) => {
      const next = e.target.value.trim();
      if (!next) return;
      state.currentUserName = next;
      persist();
      renderSidebar();
      toast(`Đã đổi danh tính mặc định sang "${next}" ✓`);
    });

    document.getElementById("btn-open-ai")?.addEventListener("click", () => {
      const grp = state.groups.find((g) => g.id === state.activeGroupId) || state.groups[0] || null;
      window.BillAI?.openChatModal(grp);
    });

    document.getElementById("btn-open-contacts")?.addEventListener("click", () => {
      M.openContactsModal(state.groups);
    });

    document.getElementById("btn-open-cloud")?.addEventListener("click", () => {
      const grp = state.groups.find((g) => g.id === state.activeGroupId) || state.groups[0] || null;
      window.BillCloud?.openCloudModal({
        group: grp,
        currentUserName: state.currentUserName,
        onImportGroup: (imported, code) => {
          S.snapshot(state);
          const idx = state.groups.findIndex((g) => g.id === imported.id);
          if (idx >= 0) state.groups[idx] = imported;
          else state.groups.unshift(imported);
          state.activeGroupId = imported.id;
          state.activeView = "group";
          S.save(state);
          render();
          toast(`Đã tải nhóm "${imported.name}" từ phòng ${code} ✓`, { undo: true });
        },
        onRestoreGroup: (snap, msg) => {
          S.snapshot(state);
          const idx = state.groups.findIndex((g) => g.id === snap.id);
          if (idx >= 0) state.groups[idx] = snap;
          else state.groups.unshift(snap);
          state.activeGroupId = snap.id;
          S.save(state);
          render();
          toast(`${msg} ✓`, { undo: true });
        },
      });
    });

    document.getElementById("btn-export-json").onclick = () => {
      const payload = JSON.stringify(state, null, 2);
      U.downloadFile(`billchung-backup-${U.todayISO()}.json`, payload, "application/json;charset=utf-8");
      toast("Đã tải bản sao lưu JSON ✓");
    };

    document.getElementById("input-import-json").onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || !Array.isArray(parsed.groups)) {
          toast("File JSON không đúng định dạng sao lưu Bill550.");
          return;
        }
        openConfirmModal({
          title: "Khôi phục dữ liệu từ bản sao lưu?",
          message: `Tìm thấy <strong>${parsed.groups.length} nhóm</strong> trong file <strong>${U.escapeHTML(file.name)}</strong>. Dữ liệu hiện tại sẽ được thay thế (bạn vẫn có thể Hoàn tác).`,
          confirmLabel: "Khôi phục ngay",
          onConfirm: () => {
            S.snapshot(state);
            state = {
              version: 1,
              theme: parsed.theme || state.theme,
              activeView: "dashboard",
              activeGroupId: parsed.groups[0]?.id || null,
              activeTab: "expenses",
              debtMode: parsed.debtMode || "simplified",
              currentUserName: parsed.currentUserName || state.currentUserName || "Trung",
              groups: parsed.groups,
            };
            applyTheme(state.theme);
            persist();
            render();
            toast(`Đã khôi phục ${state.groups.length} nhóm ✓`, { undo: true });
          },
        });
      } catch {
        toast("Không thể đọc file JSON. Hãy kiểm tra lại tệp sao lưu.");
      } finally {
        e.target.value = "";
      }
    };

    document.getElementById("btn-reset-demo").onclick = () => {
      openConfirmModal({
        title: "Khôi phục dữ liệu mẫu?",
        message: "Toàn bộ dữ liệu hiện tại sẽ được thay bằng nhóm Chuyến đi / Tên nhóm (chưa có thành viên nào) và lưu sẵn 6 STK (Trung, Tài, Sơn, Ý, Huy, Huân) vào Danh bạ.",
        confirmLabel: "Khôi phục mẫu",
        onConfirm: () => {
          S.snapshot(state);
          state = S.resetToDemo();
          applyTheme(state.theme);
          render();
          toast("Đã nạp nhóm Chuyến đi / Tên nhóm · Thêm thành viên từ Danh bạ nhé ✓", { undo: true });
        },
      });
    };

    document.getElementById("btn-clear-all").onclick = () => {
      openConfirmModal({
        title: "Xóa toàn bộ dữ liệu?",
        message: "Tất cả nhóm, hóa đơn, lịch sử thanh toán và quỹ nhóm sẽ bị xóa sạch để bạn bắt đầu mới.",
        confirmLabel: "Xóa tất cả",
        danger: true,
        onConfirm: () => {
          S.snapshot(state);
          state = S.resetToEmpty();
          applyTheme(state.theme);
          render();
          toast("Đã xóa toàn bộ dữ liệu", { undo: true });
        },
      });
    };
  }

  /* ------------------------------------------------------------------------
     Master Render
     ------------------------------------------------------------------------ */
  function render() {
    applyTheme(state.theme);
    renderSidebar();
    renderTopbar();
    renderBottomNav();
    renderPrintHeader();

    const content = document.getElementById("app-content");
    if (!content) return;

    if (state.activeView === "group") renderGroupView(content);
    else if (state.activeView === "quick-split") renderQuickSplit(content);
    else if (state.activeView === "settings") renderSettings(content);
    else renderDashboard(content);
  }

  /* ------------------------------------------------------------------------
     Share-link Hash Import
     ------------------------------------------------------------------------ */
  function checkShareHashImport() {
    const shared = U.decodeShareHash(location.hash);
    if (!shared) return;
    const clearHash = () => history.replaceState(null, "", location.pathname + location.search);
    const totalBills = (shared.expenses || []).length;
    const summary = C.computeGroupSummary(shared);

    openConfirmModal({
      title: "📥 Nhập nhóm từ link chia sẻ?",
      message: `
        Bạn vừa mở một nhóm được chia sẻ:<br><br>
        <strong>${U.escapeHTML(shared.emoji || "🧾")} ${U.escapeHTML(shared.name)}</strong><br>
        <span class="fs-sm text-muted">${shared.members.length} thành viên · ${totalBills} hóa đơn · Tổng ${U.formatVND(summary.totalSpent)}</span>
      `,
      confirmLabel: "Lưu vào máy",
      cancelLabel: "Bỏ qua",
      onConfirm: () => {
        clearHash();
        const imported = JSON.parse(JSON.stringify(shared));
        imported.id = U.uid("grp");
        imported.createdAt = Date.now();
        S.logActivity(imported, "📥", "Đã nhập nhóm từ link chia sẻ");
        state.groups.unshift(imported);
        state.activeView = "group";
        state.activeGroupId = imported.id;
        state.activeTab = "expenses";
        persist();
        render();
        toast(`Đã nhập nhóm "${imported.name}" ✓`);
      },
    });
    // Ensure clicking cancel or backdrop also clears the hash cleanly
    document.querySelectorAll("[data-modal-close]").forEach((btn) => {
      btn.addEventListener("click", clearHash, { once: true });
    });
    document.getElementById("active-modal-backdrop")?.addEventListener("click", (e) => {
      if (e.target.id === "active-modal-backdrop") clearHash();
    }, { once: true });
  }

  /* ------------------------------------------------------------------------
     Initialization & Global Events
     ------------------------------------------------------------------------ */
  function bindShellEvents() {
    document.getElementById("mobile-menu-btn")?.addEventListener("click", () => setSidebarOpen(true));
    document.getElementById("sidebar-scrim")?.addEventListener("click", () => setSidebarOpen(false));
    document.getElementById("theme-toggle-btn")?.addEventListener("click", toggleTheme);

    document.getElementById("whoami-select")?.addEventListener("change", (e) => {
      state.currentUserName = e.target.value;
      persist();
      render();
      toast(`Đang xem theo góc nhìn của ${state.currentUserName}`);
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const hasModal = Boolean(document.getElementById("modal-root")?.innerHTML.trim());
        if (hasModal) M.close();
        else if (ui.sidebarOpen) setSidebarOpen(false);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target?.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable) return;
      if (document.getElementById("modal-root")?.innerHTML.trim()) return;

      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        if (state.activeView === "group") openNewExpense(getActiveGroup());
        else if (state.groups.length) openNewExpense(state.groups.find((g) => !g.archived) || state.groups[0]);
        else openCreateGroup();
      }
    });
  }

  function startLiveSync(roomCode) {
    if (!window.BillCloud || !window.BillCloud.isConfigured() || !roomCode) return;
    window.BillCloud.startRoomAutoPull(roomCode, (remoteGroup, code) => {
      if (!remoteGroup || !remoteGroup.id) return;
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
          navigate("group", gid, "debts");
          setTimeout(() => document.getElementById("settlements-list-wrap")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
        },
      }) || [];
      render();
      if (evts.length) toast(`${evts[0].title} ${evts[0].body}`);
      else toast(`🔄 Đã đồng bộ mới từ phòng ${code}`);
    }, 4000);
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
          state.activeView = "group";
          window.BillCloud.linkGroupRoom(res.data.id, roomCode);
          S.save(state);
          render();
          toast(`☁️ Đã kết nối phòng đồng bộ ${roomCode}!`);
        }
      } catch (err) {
        console.warn("Could not pull room:", err);
      }
    }
    startLiveSync(roomCode);
  }

  function init() {
    bindShellEvents();
    render();
    checkShareHashImport();
    checkRoomParam();
    window.BillCloud?.registerServiceWorker?.();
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

  return {
    toast,
    render,
    navigate,
    openNewExpense,
    openCreateGroup,
    toggleTheme,
    startLiveSync,
    getState: () => state,
  };
})();
