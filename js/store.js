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
    const sample = {
      id: "grp_mau",
      name: "Ăn uống cuối tuần",
      emoji: "🍜",
      color: "#0f766e",
      description: "Ví dụ mẫu đơn giản: 3 bạn đi ăn lẩu và uống cà phê",
      currency: "VND",
      budget: 1000000,
      archived: false,
      createdAt: Date.now() - 86400000 * 2,
      fundEnabled: false,
      fundTargetPerMember: 0,
      fundHolderId: "m_an",
      members: [
        { id: "m_an", name: "An", color: "#0f766e", bankCode: "MB", accountNo: "0988123456", accountName: "NGUYEN VAN AN" },
        { id: "m_binh", name: "Bình", color: "#2563eb", bankCode: "VCB", accountNo: "1023456789", accountName: "TRAN THI BINH" },
        { id: "m_chi", name: "Chi", color: "#db2777", bankCode: "", accountNo: "", accountName: "" },
      ],
      fundContributions: [],
      expenses: [
        {
          id: "exp_mau_1",
          title: "Ăn lẩu hải sản",
          category: "food",
          date: offsetDate(1),
          amount: 600000,
          subtotal: 600000,
          extraAmount: 0,
          extraPercent: 0,
          discountAmount: 0,
          currency: "VND",
          exchangeRate: 1,
          totalVND: 600000,
          payers: [{ memberId: "m_an", amount: 600000 }],
          splitType: "equal",
          participants: ["m_an", "m_binh", "m_chi"],
          note: "An trả trước 600k, chia đều 3 người (200k/người).",
          createdAt: Date.now() - 86400000,
        },
        {
          id: "exp_mau_2",
          title: "Cà phê sau bữa ăn",
          category: "drink",
          date: offsetDate(0),
          amount: 150000,
          subtotal: 150000,
          extraAmount: 0,
          extraPercent: 0,
          discountAmount: 0,
          currency: "VND",
          exchangeRate: 1,
          totalVND: 150000,
          payers: [{ memberId: "m_binh", amount: 150000 }],
          splitType: "equal",
          participants: ["m_an", "m_binh", "m_chi"],
          note: "Bình trả trước 150k, chia đều 3 người (50k/người).",
          createdAt: Date.now() - 3600000 * 2,
        },
      ],
      settlements: [],
      activity: [
        { id: "act_m1", icon: "🍜", text: "An trả bill Ăn lẩu hải sản (600.000đ)", ts: Date.now() - 86400000 },
        { id: "act_m2", icon: "☕", text: "Bình trả bill Cà phê sau bữa ăn (150.000đ)", ts: Date.now() - 3600000 * 2 },
      ],
    };

    return {
      version: 2,
      theme: "light",
      activeView: "group",
      activeGroupId: sample.id,
      activeTab: "expenses",
      debtMode: "simplified",
      currentUserName: "An",
      groups: [sample],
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

  const CONTACTS_KEY = "billchung_contacts_v1";

  function normKey(name) {
    return BillUtils.removeDiacritics(String(name || "")).toLowerCase().trim();
  }

  function loadContacts() {
    try {
      const raw = localStorage.getItem(CONTACTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  }

  function saveContacts(list) {
    try {
      localStorage.setItem(CONTACTS_KEY, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  }

  function findContactByName(name) {
    const key = normKey(name);
    if (!key) return null;
    return loadContacts().find((c) => normKey(c.name) === key) || null;
  }

  function upsertContact(member) {
    const name = String(member?.name || "").trim();
    if (!name) return null;
    const list = loadContacts();
    const key = normKey(name);
    const idx = list.findIndex((c) => normKey(c.name) === key);
    const entry = {
      id: idx >= 0 ? list[idx].id : BillUtils.uid("ct"),
      name,
      color: member.color || BillUtils.AVATAR_COLORS[list.length % BillUtils.AVATAR_COLORS.length],
      avatarEmoji: typeof member.avatarEmoji === "string" ? member.avatarEmoji : "",
      avatarImage: typeof member.avatarImage === "string" && member.avatarImage.startsWith("data:image/") ? member.avatarImage : "",
      bankCode: String(member.bankCode || "").trim(),
      accountNo: String(member.accountNo || "").trim(),
      accountName: String(member.accountName || "").trim().toUpperCase(),
      updatedAt: Date.now(),
    };
    if (idx >= 0) {
      // Keep existing bank info if the caller omitted it
      if (!entry.bankCode && list[idx].bankCode && !member._allowClearBank) {
        entry.bankCode = list[idx].bankCode;
        entry.accountNo = list[idx].accountNo;
        entry.accountName = list[idx].accountName;
      }
      list[idx] = entry;
    } else {
      list.unshift(entry);
    }
    saveContacts(list);
    return entry;
  }

  function deleteContact(id) {
    saveContacts(loadContacts().filter((c) => c.id !== id));
  }

  function syncContactsFromGroups(groups) {
    let added = 0;
    for (const g of groups || []) {
      for (const m of g.members || []) {
        if (m.bankCode && m.accountNo) {
          const existing = findContactByName(m.name);
          if (!existing || !existing.bankCode || !existing.accountNo) added++;
          upsertContact(m);
        }
      }
    }
    return added;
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
    CONTACTS_KEY,
    load,
    save,
    snapshot,
    popUndo,
    logActivity,
    getGroupMemberForCurrentUser,
    loadContacts,
    saveContacts,
    findContactByName,
    upsertContact,
    deleteContact,
    syncContactsFromGroups,
    resetToEmpty,
    resetToDemo,
  };
})();
