/* ==========================================================================
   BillChung — State Management, LocalStorage Persistence, Undo Stack
   & Realistic Vietnamese Demo Data
   ========================================================================== */

window.BillStore = (function () {
  const STORAGE_KEY = "billchung_state_v2";
  const MAX_UNDO = 15;
  let undoStack = [];

  function offsetDate(daysAgo) {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function createDemoState() {
    const g1 = {
      id: "grp_dalat",
      name: "Đà Lạt 3N2Đ",
      emoji: "🌲",
      color: "#0f766e",
      description: "Chuyến đi săn mây cùng hội bạn thân đại học",
      currency: "VND",
      budget: 15000000,
      archived: false,
      createdAt: Date.now() - 86400000 * 6,
      fundEnabled: true,
      fundTargetPerMember: 1000000,
      fundHolderId: "m_linh",
      members: [
        { id: "m_trung", name: "Trung", color: "#0f766e", bankCode: "MB", accountNo: "0988123456", accountName: "NGUYEN DUC TRUNG" },
        { id: "m_linh", name: "Linh", color: "#db2777", bankCode: "VCB", accountNo: "1023456789", accountName: "TRAN KHANH LINH" },
        { id: "m_minh", name: "Minh", color: "#2563eb", bankCode: "TCB", accountNo: "19034567891011", accountName: "LE HOANG MINH" },
        { id: "m_huong", name: "Hương", color: "#7c3aed", bankCode: "ACB", accountNo: "234567890", accountName: "PHAM THU HUONG" },
        { id: "m_khanh", name: "Khánh", color: "#ea580c", bankCode: "TPB", accountNo: "04567890123", accountName: "VU QUOC KHANH" },
      ],
      fundContributions: [
        { id: "fc_1", memberId: "m_trung", amount: 1000000, date: offsetDate(5), note: "Đóng quỹ đầu chuyến" },
        { id: "fc_2", memberId: "m_linh", amount: 1000000, date: offsetDate(5), note: "Đóng quỹ đầu chuyến" },
        { id: "fc_3", memberId: "m_minh", amount: 1000000, date: offsetDate(5), note: "Đóng quỹ đầu chuyến" },
        { id: "fc_4", memberId: "m_huong", amount: 1000000, date: offsetDate(5), note: "Đóng quỹ đầu chuyến" },
        { id: "fc_5", memberId: "m_khanh", amount: 1000000, date: offsetDate(5), note: "Đóng quỹ đầu chuyến" },
      ],
      expenses: [
        {
          id: "exp_dl_1",
          title: "Homestay Thông Reo (2 đêm)",
          category: "stay",
          date: offsetDate(5),
          amount: 4200000,
          subtotal: 4200000,
          extraAmount: 0,
          extraPercent: 0,
          discountAmount: 200000,
          currency: "VND",
          exchangeRate: 1,
          totalVND: 4000000,
          payers: [
            { memberId: "m_linh", amount: 2500000 },
            { memberId: "m_trung", amount: 1500000 },
          ],
          splitType: "equal",
          participants: ["m_trung", "m_linh", "m_minh", "m_huong", "m_khanh"],
          note: "Đã áp mã giảm 200k đặt sớm. Linh + Trung cùng đặt cọc.",
          createdAt: Date.now() - 86400000 * 5,
        },
        {
          id: "exp_dl_2",
          title: "Xe limousine khứ hồi SG - ĐL",
          category: "transport",
          date: offsetDate(4),
          amount: 3250000,
          subtotal: 3250000,
          extraAmount: 0,
          extraPercent: 0,
          discountAmount: 0,
          currency: "VND",
          exchangeRate: 1,
          totalVND: 3250000,
          payers: [{ memberId: "__fund__", amount: 3250000 }],
          splitType: "equal",
          participants: ["m_trung", "m_linh", "m_minh", "m_huong", "m_khanh"],
          note: "Trừ thẳng từ quỹ chung 650k/người.",
          createdAt: Date.now() - 86400000 * 4,
        },
        {
          id: "exp_dl_3",
          title: "BBQ tối & Lẩu gà lá é",
          category: "food",
          date: offsetDate(3),
          currency: "VND",
          exchangeRate: 1,
          splitType: "itemized",
          subtotal: 1620000,
          extraPercent: 8,
          extraAmount: 0,
          discountAmount: 100000,
          totalVND: 1649600,
          payers: [{ memberId: "m_minh", amount: 1649600 }],
          items: [
            { id: "i1", name: "Set lẩu gà lá é lớn", amount: 650000, memberIds: ["m_trung", "m_linh", "m_minh", "m_huong", "m_khanh"] },
            { id: "i2", name: "Bò nướng tảng + Ba chỉ", amount: 520000, memberIds: ["m_trung", "m_linh", "m_minh", "m_huong", "m_khanh"] },
            { id: "i3", name: "Rượu cần & Bia Đà Lạt", amount: 330000, memberIds: ["m_trung", "m_minh", "m_khanh"] },
            { id: "i4", name: "Nước ép dâu + Trà đào", amount: 120000, memberIds: ["m_linh", "m_huong"] },
          ],
          note: "VAT 8% và giảm giá 100k tự chia theo tỷ lệ tiền món của mỗi người.",
          createdAt: Date.now() - 86400000 * 3,
        },
        {
          id: "exp_dl_4",
          title: "Cà phê săn mây Cầu Đất",
          category: "drink",
          date: offsetDate(2),
          amount: 420000,
          subtotal: 420000,
          extraAmount: 0,
          extraPercent: 0,
          discountAmount: 0,
          currency: "VND",
          exchangeRate: 1,
          totalVND: 420000,
          payers: [{ memberId: "m_huong", amount: 420000 }],
          splitType: "equal",
          participants: ["m_trung", "m_linh", "m_minh", "m_huong", "m_khanh"],
          note: "5 ly nước + 2 bánh sừng bò.",
          createdAt: Date.now() - 86400000 * 2,
        },
        {
          id: "exp_dl_5",
          title: "Thuê xe máy 2 ngày & xăng",
          category: "transport",
          date: offsetDate(2),
          amount: 760000,
          subtotal: 760000,
          extraAmount: 0,
          extraPercent: 0,
          discountAmount: 0,
          currency: "VND",
          exchangeRate: 1,
          totalVND: 760000,
          payers: [{ memberId: "__fund__", amount: 760000 }],
          splitType: "shares",
          splitData: { m_trung: 1, m_linh: 1, m_minh: 1, m_huong: 1, m_khanh: 0.5 },
          note: "Khánh đi ngày thứ 2 mới thuê chung nên tính nửa suất.",
          createdAt: Date.now() - 86400000 * 2 + 7200000,
        },
        {
          id: "exp_dl_6",
          title: "Ăn sáng Bánh căn & Sữa đậu nành",
          category: "food",
          date: offsetDate(1),
          amount: 285000,
          subtotal: 285000,
          extraAmount: 0,
          extraPercent: 0,
          discountAmount: 0,
          currency: "VND",
          exchangeRate: 1,
          totalVND: 285000,
          payers: [{ memberId: "m_khanh", amount: 285000 }],
          splitType: "equal",
          participants: ["m_trung", "m_linh", "m_minh", "m_huong", "m_khanh"],
          note: "",
          createdAt: Date.now() - 86400000,
        },
      ],
      settlements: [
        {
          id: "st_dl_1",
          from: "m_khanh",
          to: "m_linh",
          amount: 500000,
          date: offsetDate(1),
          method: "VietQR",
          note: "Khánh chuyển trước 500k",
          createdAt: Date.now() - 3600000 * 18,
        },
      ],
      activity: [
        { id: "act_1", icon: "🏦", text: "5 thành viên đã đóng quỹ 1.000.000đ/người (Tổng 5.000.000đ)", ts: Date.now() - 86400000 * 5 },
        { id: "act_2", icon: "🧾", text: "Linh & Trung thêm bill Homestay Thông Reo (4.000.000đ)", ts: Date.now() - 86400000 * 5 + 3600000 },
        { id: "act_3", icon: "🍽️", text: "Minh thêm bill chia theo món BBQ tối & Lẩu gà lá é (1.649.600đ)", ts: Date.now() - 86400000 * 3 },
        { id: "act_4", icon: "✅", text: "Khánh đã chuyển khoản trước 500.000đ cho Linh", ts: Date.now() - 3600000 * 18 },
      ],
    };

    const g2 = {
      id: "grp_nhau",
      name: "Hội Nhậu Thứ 6",
      emoji: "🍻",
      color: "#d97706",
      description: "Ăn uống tụ tập cuối tuần sau giờ làm",
      currency: "VND",
      budget: 3500000,
      archived: false,
      createdAt: Date.now() - 86400000 * 10,
      fundEnabled: false,
      fundTargetPerMember: 0,
      fundHolderId: "m2_trung",
      members: [
        { id: "m2_trung", name: "Trung", color: "#0f766e", bankCode: "MB", accountNo: "0988123456", accountName: "NGUYEN DUC TRUNG" },
        { id: "m2_tuan", name: "Tuấn", color: "#2563eb", bankCode: "BIDV", accountNo: "3141000234567", accountName: "NGUYEN ANH TUAN" },
        { id: "m2_nam", name: "Nam", color: "#ea580c", bankCode: "VPB", accountNo: "178901234", accountName: "TRAN HOANG NAM" },
        { id: "m2_bao", name: "Bảo", color: "#059669", bankCode: "VCB", accountNo: "0071001234567", accountName: "DO GIA BAO" },
      ],
      fundContributions: [],
      expenses: [
        {
          id: "exp_n_1",
          title: "Quán Hải Sản Bến Thành",
          category: "drink",
          date: offsetDate(2),
          currency: "VND",
          exchangeRate: 1,
          splitType: "itemized",
          subtotal: 1840000,
          extraPercent: 0,
          extraAmount: 0,
          discountAmount: 0,
          totalVND: 1840000,
          payers: [{ memberId: "m2_trung", amount: 1840000 }],
          items: [
            { id: "ni1", name: "Món hải sản ăn chung", amount: 1120000, memberIds: ["m2_trung", "m2_tuan", "m2_nam", "m2_bao"] },
            { id: "ni2", name: "2 két bia Tiger bạc", amount: 660000, memberIds: ["m2_trung", "m2_tuan", "m2_nam"] },
            { id: "ni3", name: "Nước ngọt (Bảo lái xe)", amount: 60000, memberIds: ["m2_bao"] },
          ],
          note: "Bảo lái xe không uống bia nên tách riêng.",
          createdAt: Date.now() - 86400000 * 2,
        },
        {
          id: "exp_n_2",
          title: "Karaoke Kingdom (2 giờ)",
          category: "fun",
          date: offsetDate(2),
          amount: 960000,
          subtotal: 960000,
          extraAmount: 0,
          extraPercent: 0,
          discountAmount: 0,
          currency: "VND",
          exchangeRate: 1,
          totalVND: 960000,
          payers: [{ memberId: "m2_tuan", amount: 960000 }],
          splitType: "equal",
          participants: ["m2_trung", "m2_tuan", "m2_nam", "m2_bao"],
          note: "",
          createdAt: Date.now() - 86400000 * 2 + 10800000,
        },
        {
          id: "exp_n_3",
          title: "Grab về & cháo đêm",
          category: "transport",
          date: offsetDate(1),
          amount: 320000,
          subtotal: 320000,
          extraAmount: 0,
          extraPercent: 0,
          discountAmount: 0,
          currency: "VND",
          exchangeRate: 1,
          totalVND: 320000,
          payers: [{ memberId: "m2_nam", amount: 320000 }],
          splitType: "equal",
          participants: ["m2_trung", "m2_tuan", "m2_nam"],
          note: "Bảo tự lái xe về nên không tính.",
          createdAt: Date.now() - 86400000,
        },
      ],
      settlements: [],
      activity: [
        { id: "act_n1", icon: "🍻", text: "Trung thêm bill Quán Hải Sản Bến Thành (1.840.000đ)", ts: Date.now() - 86400000 * 2 },
        { id: "act_n2", icon: "🎤", text: "Tuấn thêm bill Karaoke Kingdom (960.000đ)", ts: Date.now() - 86400000 * 2 + 10800000 },
        { id: "act_n3", icon: "🚗", text: "Nam thêm bill Grab về & cháo đêm (320.000đ)", ts: Date.now() - 86400000 },
      ],
    };

    const g3 = {
      id: "grp_badminton",
      name: "CLB Cầu Lông Tuần",
      emoji: "🏸",
      color: "#059669",
      description: "Tiền sân cố định thứ 3 & thứ 5 hàng tuần",
      currency: "VND",
      budget: 2000000,
      archived: false,
      createdAt: Date.now() - 86400000 * 14,
      fundEnabled: false,
      fundTargetPerMember: 0,
      fundHolderId: "m3_ha",
      members: [
        { id: "m3_trung", name: "Trung", color: "#0f766e", bankCode: "MB", accountNo: "0988123456", accountName: "NGUYEN DUC TRUNG" },
        { id: "m3_ha", name: "Hà", color: "#db2777", bankCode: "TCB", accountNo: "1903888999", accountName: "NGUYEN THU HA" },
        { id: "m3_duc", name: "Đức", color: "#4f46e5", bankCode: "TPB", accountNo: "00123456789", accountName: "BUI MINH DUC" },
        { id: "m3_vy", name: "Vy", color: "#0284c7", bankCode: "ACB", accountNo: "987654321", accountName: "LE THAO VY" },
      ],
      fundContributions: [],
      expenses: [
        {
          id: "exp_b_1",
          title: "Thuê sân tháng (8 buổi)",
          category: "sport",
          date: offsetDate(7),
          amount: 1200000,
          subtotal: 1200000,
          extraAmount: 0,
          extraPercent: 0,
          discountAmount: 0,
          currency: "VND",
          exchangeRate: 1,
          totalVND: 1200000,
          payers: [{ memberId: "m3_ha", amount: 1200000 }],
          splitType: "equal",
          participants: ["m3_trung", "m3_ha", "m3_duc", "m3_vy"],
          note: "Sân số 4 - NTĐ Phú Thọ.",
          createdAt: Date.now() - 86400000 * 7,
        },
        {
          id: "exp_b_2",
          title: "2 ống cầu Hải Yến & nước bù khoáng",
          category: "sport",
          date: offsetDate(3),
          amount: 540000,
          subtotal: 540000,
          extraAmount: 0,
          extraPercent: 0,
          discountAmount: 0,
          currency: "VND",
          exchangeRate: 1,
          totalVND: 540000,
          payers: [{ memberId: "m3_trung", amount: 540000 }],
          splitType: "equal",
          participants: ["m3_trung", "m3_ha", "m3_duc", "m3_vy"],
          note: "",
          createdAt: Date.now() - 86400000 * 3,
        },
      ],
      settlements: [],
      activity: [
        { id: "act_b1", icon: "🏸", text: "Hà đóng tiền sân tháng (1.200.000đ)", ts: Date.now() - 86400000 * 7 },
        { id: "act_b2", icon: "💧", text: "Trung mua 2 ống cầu & nước (540.000đ)", ts: Date.now() - 86400000 * 3 },
      ],
    };

    return {
      version: 1,
      theme: "light",
      activeView: "dashboard", // dashboard | group | quick-split | settings
      activeGroupId: g1.id,
      activeTab: "expenses", // expenses | debts | fund | members | stats | activity
      debtMode: "simplified", // simplified | direct
      currentUserName: "Trung",
      groups: [g1, g2, g3],
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.groups)) {
          return { ...createEmptyDefaults(), ...parsed };
        }
      }
    } catch (e) {
      console.warn("Could not load state:", e);
    }
    const empty = createEmptyDefaults();
    save(empty);
    return empty;
  }

  function createEmptyDefaults() {
    return {
      version: 2,
      theme: "light",
      activeView: "dashboard",
      activeGroupId: null,
      activeTab: "expenses",
      debtMode: "simplified",
      currentUserName: "",
      groups: [],
    };
  }

  function save(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.warn("Storage quota exceeded:", e);
      return false;
    }
  }

  function snapshot(state) {
    try {
      undoStack.push(JSON.stringify(state));
      if (undoStack.length > MAX_UNDO) undoStack.shift();
    } catch {
      // ignore
    }
  }

  function popUndo() {
    if (!undoStack.length) return null;
    try {
      return JSON.parse(undoStack.pop());
    } catch {
      return null;
    }
  }

  function logActivity(group, icon, text) {
    if (!group.activity) group.activity = [];
    group.activity.unshift({
      id: BillUtils.uid("act"),
      icon,
      text,
      ts: Date.now(),
    });
    if (group.activity.length > 100) group.activity.length = 100;
  }

  function getGroupMemberForCurrentUser(group, currentUserName) {
    if (!group || !group.members?.length) return null;
    const norm = (s) => BillUtils.removeDiacritics(s || "").toLowerCase().trim();
    const target = norm(currentUserName);
    return group.members.find((m) => norm(m.name) === target) || group.members[0];
  }

  function resetToEmpty() {
    const empty = {
      ...createEmptyDefaults(),
      theme: document.documentElement.getAttribute("data-theme") || "light",
    };
    save(empty);
    return empty;
  }

  function resetToDemo() {
    const demo = createDemoState();
    demo.theme = document.documentElement.getAttribute("data-theme") || "light";
    save(demo);
    return demo;
  }

  return {
    STORAGE_KEY,
    load,
    save,
    snapshot,
    popUndo,
    logActivity,
    getGroupMemberForCurrentUser,
    resetToEmpty,
    resetToDemo,
  };
})();
