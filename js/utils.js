/* ==========================================================================
   Bill550 — Utilities: Formatting, Banks, VietQR, Parser, Export/Share
   ========================================================================== */

window.BillUtils = (function () {
  const CATEGORIES = [
    { id: "food", label: "Ăn uống", emoji: "🍜", color: "#ea580c", bg: "rgba(234,88,12,0.12)" },
    { id: "drink", label: "Đồ uống / Nhậu", emoji: "🍻", color: "#d97706", bg: "rgba(217,119,6,0.14)" },
    { id: "fun", label: "Vui chơi", emoji: "🎮", color: "#7c3aed", bg: "rgba(124,58,237,0.12)" },
    { id: "stay", label: "Lưu trú", emoji: "🏨", color: "#0284c7", bg: "rgba(2,132,199,0.12)" },
    { id: "transport", label: "Di chuyển", emoji: "🚗", color: "#0f766e", bg: "rgba(15,118,110,0.12)" },
    { id: "sport", label: "Thể thao", emoji: "🏸", color: "#059669", bg: "rgba(5,150,105,0.12)" },
    { id: "shop", label: "Mua sắm", emoji: "🛍️", color: "#db2777", bg: "rgba(219,39,119,0.12)" },
    { id: "other", label: "Khác", emoji: "🧾", color: "#475569", bg: "rgba(71,85,105,0.12)" },
  ];

  const CURRENCIES = {
    VND: { symbol: "₫", label: "VND (₫)", defaultRate: 1, decimals: 0 },
    USD: { symbol: "$", label: "USD ($)", defaultRate: 25400, decimals: 2 },
    THB: { symbol: "฿", label: "THB (฿)", defaultRate: 740, decimals: 0 },
    JPY: { symbol: "¥", label: "JPY (¥)", defaultRate: 165, decimals: 0 },
    KRW: { symbol: "₩", label: "KRW (₩)", defaultRate: 18.2, decimals: 0 },
    EUR: { symbol: "€", label: "EUR (€)", defaultRate: 27400, decimals: 2 },
  };

  const VN_BANKS = [
    { bin: "970422", code: "MB", name: "MBBank" },
    { bin: "970436", code: "VCB", name: "Vietcombank" },
    { bin: "970407", code: "TCB", name: "Techcombank" },
    { bin: "970416", code: "ACB", name: "ACB" },
    { bin: "970423", code: "TPB", name: "TPBank" },
    { bin: "970432", code: "VPB", name: "VPBank" },
    { bin: "970418", code: "BIDV", name: "BIDV" },
    { bin: "970415", code: "ICB", name: "VietinBank" },
    { bin: "970403", code: "STB", name: "Sacombank" },
    { bin: "970441", code: "VIB", name: "VIB" },
    { bin: "970448", code: "OCB", name: "OCB" },
    { bin: "970437", code: "HDB", name: "HDBank" },
    { bin: "970426", code: "MSB", name: "MSB" },
    { bin: "970443", code: "SHB", name: "SHB" },
    { bin: "970405", code: "VBA", name: "Agribank" },
    { bin: "970431", code: "EIB", name: "Eximbank" },
    { bin: "422589", code: "CIMB", name: "CIMB Bank" },
    { bin: "963388", code: "TIMO", name: "Timo" },
  ];

  const AVATAR_COLORS = [
    "#0f766e", "#2563eb", "#7c3aed", "#db2777",
    "#ea580c", "#059669", "#0284c7", "#d97706",
    "#4f46e5", "#be123c", "#0d9488", "#65a30d",
  ];

  const GROUP_EMOJIS = ["🌲", "🍻", "🏸", "🏖️", "🍜", "☕", "🎤", "🏠", "🚗", "🎉", "⛺", "🎮", "🍣", "✈️"];

  const AVATAR_EMOJIS = [
    "😎", "😊", "🤩", "🥳", "🦊", "🐱", "🐶", "🐼",
    "🐻", "🐰", "🐸", "🦁", "🐯", "🦄", "🐙", "🍕",
    "🍜", "☕", "🎮", "🎧", "⚽", "🚀", "🌟", "🌸",
  ];

  function uid(prefix = "id") {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function escapeHTML(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function removeDiacritics(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D");
  }

  function initials(name) {
    const parts = String(name || "?").trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function renderAvatarHTML(member, opts = {}) {
    const sizeClass = opts.sizeClass || "";
    const extraStyle = opts.extraStyle || "";
    const cls = ["avatar", sizeClass].filter(Boolean).join(" ");
    const name = member?.name || "?";
    const color = member?.color || AVATAR_COLORS[0];
    const imgSrc = typeof member?.avatarImage === "string" ? member.avatarImage : "";
    if (imgSrc && imgSrc.startsWith("data:image/")) {
      return `<span class="${cls}" style="padding:0;overflow:hidden;background:${color};${extraStyle}"><img src="${escapeHTML(imgSrc)}" alt="${escapeHTML(name)}" style="width:100%;height:100%;object-fit:cover;display:block;" /></span>`;
    }
    const emoji = typeof member?.avatarEmoji === "string" ? member.avatarEmoji.trim() : "";
    if (emoji) {
      const emojiSize = sizeClass.includes("avatar-sm") ? "0.85em" : sizeClass.includes("avatar-lg") ? "1.35em" : "1.05em";
      return `<span class="${cls}" style="background:${color};font-size:${emojiSize};${extraStyle}">${escapeHTML(emoji)}</span>`;
    }
    return `<span class="${cls}" style="background:${color};${extraStyle}">${escapeHTML(initials(name))}</span>`;
  }

  function getCategory(id) {
    return CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
  }

  function getBank(codeOrBin) {
    return VN_BANKS.find((b) => b.code === codeOrBin || b.bin === codeOrBin) || null;
  }

  function formatVND(amount, opts = {}) {
    const n = Math.round(Number(amount) || 0);
    const abs = Math.abs(n);
    const formatted = abs.toLocaleString("vi-VN");
    const sign = n < 0 ? "-" : opts.plus && n > 0 ? "+" : "";
    return `${sign}${formatted}đ`;
  }

  function formatShortVND(amount) {
    const n = Math.round(Number(amount) || 0);
    const abs = Math.abs(n);
    const sign = n < 0 ? "-" : "";
    if (abs >= 1_000_000) {
      const val = (abs / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 0 : 1).replace(/\.0$/, "");
      return `${sign}${val}tr`;
    }
    if (abs >= 1_000) {
      const val = Math.round(abs / 1_000);
      return `${sign}${val}k`;
    }
    return `${sign}${abs}đ`;
  }

  function formatCurrency(amount, currency = "VND") {
    const info = CURRENCIES[currency] || CURRENCIES.VND;
    if (currency === "VND") return formatVND(amount);
    const n = Number(amount) || 0;
    return `${n.toLocaleString("vi-VN", {
      minimumFractionDigits: info.decimals,
      maximumFractionDigits: info.decimals,
    })} ${info.symbol}`;
  }

  function formatDate(isoDate) {
    if (!isoDate) return "";
    const parts = String(isoDate).slice(0, 10).split("-");
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function formatDateHeading(isoDate) {
    const today = todayISO();
    if (isoDate === today) return "Hôm nay · " + formatDate(isoDate);
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const yest = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (isoDate === yest) return "Hôm qua · " + formatDate(isoDate);
    const dt = new Date(isoDate + "T12:00:00");
    if (isNaN(dt.getTime())) return formatDate(isoDate);
    const days = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];
    return `${days[dt.getDay()]} · ${formatDate(isoDate)}`;
  }

  function formatTimeAgo(ts) {
    const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diff < 60) return "Vừa xong";
    if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
    const dt = new Date(ts);
    return `${String(dt.getDate()).padStart(2, "0")}/${String(dt.getMonth() + 1).padStart(2, "0")} ${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
  }

  function todayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function parseScaledNumber(numStr) {
    const s = String(numStr || "").trim();
    // If exactly 3 digits after single separator (e.g., "1.250" or "1,250"), treat as thousands separator
    if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return parseFloat(s.replace(/[.,]/g, "")) || 0;
    return parseFloat(s.replace(/,/g, ".")) || 0;
  }

  function parseAmount(str, currency = "VND") {
    if (typeof str === "number") return isFinite(str) ? str : 0;
    const raw = String(str || "").trim().toLowerCase().replace(/\s*(?:đ|vnd|d)$/i, "");
    if (!raw) return 0;
    // Handle Vietnamese shorthand: 450k, 1.250k, 1.5tr, 2m, 1tr2, 1.5trđ
    let match = raw.match(/^([\d.,]+)\s*tr\s*(\d+)?$/);
    if (match) {
      const base = parseScaledNumber(match[1]);
      const tail = match[2] ? parseFloat("0." + match[2]) : 0;
      return Math.round((base + tail) * 1_000_000);
    }
    match = raw.match(/^([\d.,]+)\s*(m|trieu|cu)$/);
    if (match) return Math.round(parseScaledNumber(match[1]) * 1_000_000);
    match = raw.match(/^([\d.,]+)\s*(k|n|ng|nghin|ngan)$/);
    if (match) return Math.round(parseScaledNumber(match[1]) * 1_000);
    const info = CURRENCIES[currency];
    if (info && info.decimals > 0) {
      const norm = raw.replace(/[^\d.,]/g, "").replace(/,/g, ".");
      const parts = norm.split(".");
      const val = parts.length > 2 ? parseFloat(parts.slice(0, -1).join("") + "." + parts[parts.length - 1]) : parseFloat(norm);
      return isFinite(val) ? Math.max(0, Math.round(val * Math.pow(10, info.decimals)) / Math.pow(10, info.decimals)) : 0;
    }
    const digits = raw.replace(/[^\d]/g, "");
    return digits ? parseInt(digits, 10) : 0;
  }

  // Parse pasted bill text into itemized lines: "Lẩu hải sản 450k\n10 lon bia 250,000đ\nBò nướng 1,5tr"
  function parseBillItemsText(text) {
    // Only split on newlines, semicolons, or commas NOT followed by a digit (so "1,5tr" and "250,000" stay intact!)
    const lines = String(text || "")
      .split(/\r?\n|;|,(?!\d)/)
      .map((l) => l.trim())
      .filter(Boolean);
    const items = [];
    for (const line of lines) {
      const m = line.match(/^(.*?)\s*[-:=]?\s*([\d.,]+\s*(?:tr\s*\d*|trieu|m|k|nghin|ngan)?\s*(?:đ|vnd|d)?)\s*$/i);
      if (m && m[1].trim()) {
        const amt = parseAmount(m[2]);
        if (amt > 0) {
          items.push({
            id: uid("item"),
            name: m[1].trim().replace(/[-:=]+$/, "").trim(),
            amount: amt,
          });
        }
      }
    }
    return items;
  }

  const MY_BANK_KEY = "billchung_my_bank_v1";
  const BANK_APP_SLUGS = {
    MB: "mb", VCB: "vcb", TCB: "tcb", BIDV: "bidv", ICB: "icb", ACB: "acb",
    TPB: "tpb", VPB: "vpb", STB: "stb", VIB: "vib", OCB: "ocb", HDB: "hdb",
    MSB: "msb", SHB: "shb", VBA: "vba", EIB: "eib", CIMB: "cimb", TIMO: "timo",
  };

  function getMyBankApp() {
    try { return localStorage.getItem(MY_BANK_KEY) || "MB"; } catch { return "MB"; }
  }

  function setMyBankApp(code) {
    try { localStorage.setItem(MY_BANK_KEY, String(code || "MB")); } catch {}
  }

  function buildBankDeeplinkUrl({ appCode, toBankCode, accountNo, accountName, amount, info }) {
    const toBank = getBank(toBankCode);
    if (!toBank || !accountNo) return "";
    const slug = BANK_APP_SLUGS[appCode] || BANK_APP_SLUGS.MB;
    const cleanAcc = String(accountNo).replace(/\s+/g, "");
    const amt = Math.max(0, Math.round(Number(amount) || 0));
    const memo = removeDiacritics(info || "").replace(/[^a-zA-Z0-9 ]/g, "").slice(0, 50).trim();
    const bn = removeDiacritics(accountName || "").toUpperCase().slice(0, 40).trim();
    const params = new URLSearchParams();
    params.set("app", slug);
    params.set("ba", `${cleanAcc}@${toBank.code.toLowerCase()}`);
    if (amt > 0) params.set("am", String(amt));
    if (memo) params.set("tn", memo);
    if (bn) params.set("bn", bn);
    return `https://dl.vietqr.io/pay?${params.toString()}`;
  }

  function buildVietQRUrl({ bankCode, accountNo, accountName, amount, info }) {
    const bank = getBank(bankCode);
    if (!bank || !accountNo) return "";
    const cleanAcc = String(accountNo).replace(/\s+/g, "");
    const cleanInfo = removeDiacritics(info || "").replace(/[^a-zA-Z0-9 ]/g, "").slice(0, 50);
    const cleanName = removeDiacritics(accountName || "").toUpperCase();
    const amt = Math.max(0, Math.round(Number(amount) || 0));
    const params = new URLSearchParams();
    if (amt > 0) params.set("amount", String(amt));
    if (cleanInfo) params.set("addInfo", cleanInfo);
    if (cleanName) params.set("accountName", cleanName);
    const qs = params.toString();
    return `https://img.vietqr.io/image/${bank.code}-${encodeURIComponent(cleanAcc)}-compact2.png${qs ? "?" + qs : ""}`;
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportGroupCSV(group, summary) {
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m.name]));
    const rows = [
      ["Ngay", "Ten hoa don", "Danh muc", "So tien (VND)", "Kieu chia", "Nguoi tra", "Chi tiet phan chia", "Ghi chu"],
    ];
    for (const exp of group.expenses) {
      const payersText = (exp.payers || [])
        .map((p) => `${p.memberId === "__fund__" ? "Quy nhom" : (memberMap[p.memberId] || "?")}: ${Math.round(p.amount)}`)
        .join(" | ");
      const shares = summary.expenseShares[exp.id] || {};
      const sharesText = Object.entries(shares)
        .filter(([, amt]) => amt > 0)
        .map(([mid, amt]) => `${memberMap[mid] || "?"}: ${Math.round(amt)}`)
        .join(" | ");
      const cat = getCategory(exp.category);
      rows.push([
        exp.date,
        exp.title,
        cat.label,
        Math.round(exp.totalVND ?? exp.amount),
        exp.splitType,
        payersText,
        sharesText,
        exp.note || "",
      ]);
    }
    const memberObjMap = Object.fromEntries(group.members.map((m) => [m.id, m]));
    const debts = summary?.simplifiedDebts || [];
    rows.push([]);
    rows.push(["PHUONG AN THANH TOAN (AI NO AI - AI PHAI TRA AI)"]);
    rows.push(["STT", "Nguoi no (Phai tra)", "Nguoi nhan (Duoc tra)", "Dien giai", "So tien phai tra (VND)", "Ngan hang nhan", "So tai khoan"]);
    if (!debts.length) {
      rows.push(["-", "Ca nhom da chot so hoan toan", "", "Khong con khoan no nao", 0, "", ""]);
    } else {
      debts.forEach((d, idx) => {
        const fromName = memberObjMap[d.from]?.name || "?";
        const toMember = memberObjMap[d.to];
        const toName = toMember?.name || "?";
        const amt = Math.round(Number(d.amount) || 0);
        rows.push([
          idx + 1,
          fromName,
          toName,
          `${fromName} phai tra ${toName}`,
          amt,
          toMember?.bankCode || "",
          toMember?.accountNo || "",
        ]);
      });
    }
    const csv = "\uFEFF" + rows
      .map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    const slug = removeDiacritics(group.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    downloadFile(`billchung-${slug || "nhom"}-${todayISO()}.csv`, csv, "text/csv;charset=utf-8");
  }

  function encodeShareHash(group) {
    // Strip heavy base64 receipt images to keep share URLs compact
    const clean = JSON.parse(JSON.stringify(group));
    clean.expenses = (clean.expenses || []).map((e) => {
      const copy = { ...e };
      delete copy.receiptImage;
      return copy;
    });
    const json = JSON.stringify(clean);
    const bytes = new TextEncoder().encode(json);
    let bin = "";
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    return "#share=" + encodeURIComponent(btoa(bin));
  }

  function decodeShareHash(hash) {
    if (!hash || !hash.startsWith("#share=")) return null;
    try {
      const b64 = decodeURIComponent(hash.slice("#share=".length));
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const json = new TextDecoder().decode(bytes);
      const parsed = JSON.parse(json);
      if (parsed && parsed.name && Array.isArray(parsed.members)) return parsed;
    } catch (e) {
      console.warn("Invalid share link:", e);
    }
    return null;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        ta.remove();
        return true;
      } catch {
        ta.remove();
        return false;
      }
    }
  }

  function compressImageFile(file, maxWidth = 900, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, maxWidth / img.width);
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function generateZaloSummary(group, summary, useSimplified = true) {
    const memberMap = Object.fromEntries(group.members.map((m) => [m.id, m]));
    const debts = useSimplified ? summary.simplifiedDebts : summary.directDebts;
    const lines = [];
    lines.push(`🧾 TỔNG KẾT CHI TIÊU: ${group.emoji || ""} ${group.name.toUpperCase()}`);
    lines.push(`━━━━━━━━━━━━━━━━━━`);
    lines.push(`💰 Tổng chi tiêu: ${formatVND(summary.totalSpent)} (${group.expenses.length} hóa đơn)`);
    lines.push(`👥 Thành viên: ${group.members.length} người · TB ${formatVND(summary.totalSpent / Math.max(1, group.members.length))}/người`);
    if (group.fundEnabled) {
      lines.push(`🏦 Quỹ chung: Thu ${formatVND(summary.fundTotalIn)} · Chi từ quỹ ${formatVND(summary.fundSpent)} · Còn ${formatVND(summary.fundBalance)}`);
    }
    lines.push(``);
    lines.push(`📊 CÂN ĐỐI TỪNG NGƯỜI:`);
    for (const m of group.members) {
      const bal = summary.balances[m.id] || 0;
      const status = bal > 0 ? `nhận lại +${formatVND(bal)}` : bal < 0 ? `cần trả ${formatVND(bal)}` : `đã xong ✓`;
      lines.push(`• ${m.name}: ${status}`);
    }
    lines.push(``);
    if (debts.length === 0) {
      lines.push(`🎉 Cả nhóm đã chốt sổ xong xuôi! Không ai nợ ai.`);
    } else {
      lines.push(`🔁 CÁC KHOẢN CẦN CHUYỂN (${useSimplified ? "đã tối ưu gộp nợ" : "trực tiếp"}):`);
      debts.forEach((d, idx) => {
        const fromName = memberMap[d.from]?.name || "?";
        const toMember = memberMap[d.to];
        const toName = toMember?.name || "?";
        let bankInfo = "";
        if (toMember?.bankCode && toMember?.accountNo) {
          bankInfo = ` (${toMember.bankCode}: ${toMember.accountNo})`;
        }
        lines.push(`${idx + 1}. ${fromName} phải trả ${toName}: ${formatVND(d.amount)}${bankInfo}`);
      });
    }
    lines.push(``);
    lines.push(`Tính nhanh bằng Bill550 ✨`);
    return lines.join("\n");
  }

  function generateDebtReminder({ fromName, toMember, groupName, amount, tone = "friendly", includeQRLink = true }) {
    const safeFrom = String(fromName || "bạn").trim() || "bạn";
    const toName = String(toMember?.name || "mình").trim() || "mình";
    const safeGroup = String(groupName || "nhóm").trim() || "nhóm";
    const amtNum = Math.max(0, Math.round(Number(amount) || 0));
    const amtText = formatVND(amtNum);
    const bank = toMember?.bankCode ? getBank(toMember.bankCode) : null;
    const hasBank = Boolean(toMember?.bankCode && toMember?.accountNo);
    const memo = `${removeDiacritics(safeFrom)} tra ${removeDiacritics(toName)} ${removeDiacritics(safeGroup)}`.replace(/[^a-zA-Z0-9 ]/g, "").slice(0, 48).trim();
    const qrUrl = hasBank && includeQRLink ? buildVietQRUrl({
      bankCode: toMember.bankCode,
      accountNo: toMember.accountNo,
      accountName: toMember.accountName || toName,
      amount: amtNum,
      info: memo,
    }) : "";

    if (tone === "short") {
      const lines = [`[${safeGroup}] ${safeFrom} → ${toName}: ${amtText}`];
      if (hasBank) {
        lines.push(`STK: ${bank?.name || toMember.bankCode} - ${toMember.accountNo}${toMember.accountName ? ` (${toMember.accountName})` : ""}`);
      }
      lines.push(`ND: ${memo}`);
      if (qrUrl) lines.push(`QR: ${qrUrl}`);
      return lines.join("\n");
    }

    if (tone === "polite") {
      const lines = [
        `Chào ${safeFrom},`,
        `Mình gửi thông tin thanh toán chi phí nhóm "${safeGroup}". Số tiền phần của ${safeFrom} gửi cho ${toName} là ${amtText}.`,
      ];
      if (hasBank) {
        lines.push(``);
        lines.push(`Thông tin chuyển khoản:`);
        lines.push(`• Ngân hàng: ${bank?.name || toMember.bankCode}`);
        lines.push(`• STK: ${toMember.accountNo}${toMember.accountName ? ` (${toMember.accountName})` : ""}`);
        lines.push(`• Nội dung: ${memo}`);
        if (qrUrl) lines.push(`• Mã VietQR (đúng số tiền): ${qrUrl}`);
      }
      lines.push(``);
      lines.push(`Khi thuận tiện ${safeFrom} chuyển giúp mình nhé. Cảm ơn ${safeFrom}!`);
      return lines.join("\n");
    }

    // Default: "friendly"
    const lines = [
      `Ê ${safeFrom} ơi 😊`,
      `Mình tổng hợp bill nhóm "${safeGroup}", phần của ${safeFrom} gửi lại cho ${toName} là ${amtText} nha.`,
    ];
    if (hasBank) {
      lines.push(``);
      lines.push(`🏦 ${bank?.name || toMember.bankCode}: ${toMember.accountNo}${toMember.accountName ? ` (${toMember.accountName})` : ""}`);
      lines.push(`📝 Nội dung: ${memo}`);
      if (qrUrl) lines.push(`📲 Quét mã VietQR: ${qrUrl}`);
    }
    lines.push(``);
    lines.push(`Lúc nào rảnh tay chuyển giúp mình nhé, cảm ơn ${safeFrom} nhiều nha! ✨`);
    return lines.join("\n");
  }

  function generateGroupDebtReminder({ group, debts, tone = "friendly", includeQRLink = true, roundFn = null }) {
    const safeGroup = String(group?.name || "nhóm").trim() || "nhóm";
    const memberMap = Object.fromEntries((group?.members || []).map((m) => [m.id, m]));
    const list = Array.isArray(debts) ? debts : [];
    const getAmt = (raw) => {
      const n = Math.max(0, Math.round(Number(raw) || 0));
      return typeof roundFn === "function" ? Math.max(0, Math.round(roundFn(n))) : n;
    };
    const totalAmt = list.reduce((s, d) => s + getAmt(d.amount), 0);

    if (!list.length) {
      return `🎉 Nhóm "${safeGroup}" đã chốt sổ xong xuôi, không còn khoản nợ nào!`;
    }

    const lines = [];
    if (tone === "short") {
      lines.push(`📢 NHẮC BILL NHÓM "${safeGroup.toUpperCase()}" (${list.length} khoản · ${formatVND(totalAmt)})`);
    } else if (tone === "polite") {
      lines.push(`Chào cả nhà,`);
      lines.push(`Mình xin gửi tổng hợp các khoản cần thanh toán của nhóm "${safeGroup}" (${list.length} khoản · Tổng ${formatVND(totalAmt)}):`);
    } else {
      lines.push(`Ê cả nhà ơi 😊`);
      lines.push(`Mình tổng hợp bill nhóm "${safeGroup}" nha (${list.length} khoản · Tổng ${formatVND(totalAmt)}), mọi người check rồi chuyển giúp nhau nhé:`);
    }

    lines.push(``);
    list.forEach((d, idx) => {
      const fromName = memberMap[d.from]?.name || "?";
      const toMember = memberMap[d.to];
      const toName = toMember?.name || "?";
      const amtNum = getAmt(d.amount);
      const bank = toMember?.bankCode ? getBank(toMember.bankCode) : null;
      const hasBank = Boolean(toMember?.bankCode && toMember?.accountNo);
      const memo = `${removeDiacritics(fromName)} tra ${removeDiacritics(toName)} ${removeDiacritics(safeGroup)}`.replace(/[^a-zA-Z0-9 ]/g, "").slice(0, 48).trim();

      if (tone === "short") {
        let head = `${idx + 1}. ${fromName} phải trả ${toName}: ${formatVND(amtNum)}`;
        if (hasBank) head += ` | ${bank?.code || toMember.bankCode} ${toMember.accountNo}${toMember.accountName ? ` (${toMember.accountName})` : ""}`;
        lines.push(head);
        if (hasBank && includeQRLink) {
          const qrUrl = buildVietQRUrl({ bankCode: toMember.bankCode, accountNo: toMember.accountNo, accountName: toMember.accountName || toName, amount: amtNum, info: memo });
          lines.push(`   QR: ${qrUrl}`);
        }
      } else {
        lines.push(`${idx + 1}. ${fromName} phải trả ${toName}: ${formatVND(amtNum)}`);
        if (hasBank) {
          lines.push(`   🏦 ${bank?.name || toMember.bankCode}: ${toMember.accountNo}${toMember.accountName ? ` (${toMember.accountName})` : ""}`);
          lines.push(`   📝 ND: ${memo}`);
          if (includeQRLink) {
            const qrUrl = buildVietQRUrl({ bankCode: toMember.bankCode, accountNo: toMember.accountNo, accountName: toMember.accountName || toName, amount: amtNum, info: memo });
            lines.push(`   📲 QR: ${qrUrl}`);
          }
        } else {
          lines.push(`   ⚠️ (${toName} chưa lưu STK ngân hàng)`);
        }
      }
    });

    lines.push(``);
    if (tone === "polite") {
      lines.push(`Khi thuận tiện mọi người chuyển khoản và báo lại giúp mình nhé. Cảm ơn cả nhà!`);
    } else if (tone === "friendly") {
      lines.push(`Xong rồi mọi người nhắn lên nhóm để mình tick đã thanh toán nha. Cảm ơn cả nhà nhiều! ✨`);
    }
    return lines.join("\n").trim();
  }

  /* ------------------------------------------------------------------------
     VietQR / EMVCo (NAPAS 247) TLV Decoder & QR Image Scanner
     ------------------------------------------------------------------------ */
  function parseTLV(str) {
    const out = {};
    let i = 0;
    const s = String(str || "");
    while (i + 4 <= s.length) {
      const tag = s.slice(i, i + 2);
      const len = parseInt(s.slice(i + 2, i + 4), 10);
      if (isNaN(len) || len < 0 || i + 4 + len > s.length) break;
      out[tag] = s.slice(i + 4, i + 4 + len);
      i += 4 + len;
    }
    return out;
  }

  function parseVietQRPayload(qrString) {
    const raw = String(qrString || "").trim();
    if (!raw.startsWith("000201")) return null;
    const root = parseTLV(raw);
    const merchant = root["38"] ? parseTLV(root["38"]) : null;
    let bankBin = "";
    let accountNo = "";
    if (merchant && merchant["01"]) {
      const acctInfo = parseTLV(merchant["01"]);
      bankBin = acctInfo["00"] || "";
      accountNo = acctInfo["01"] || "";
    }
    // Some QR codes store bank account under tag 26-37
    if (!accountNo) {
      for (let t = 26; t <= 37; t++) {
        const key = String(t);
        if (root[key]) {
          const sub = parseTLV(root[key]);
          if (sub["01"]) {
            const inner = parseTLV(sub["01"]);
            if (inner["00"] && inner["01"]) {
              bankBin = inner["00"];
              accountNo = inner["01"];
              break;
            }
          }
        }
      }
    }
    const bank = bankBin ? getBank(bankBin) : null;
    const accountName = root["59"] ? root["59"].trim().toUpperCase() : "";
    if (!bankBin && !accountNo) return null;
    return {
      bankBin,
      bankCode: bank ? bank.code : "",
      bankName: bank ? bank.name : "",
      accountNo: accountNo.trim(),
      accountName,
      raw,
    };
  }

  let jsQRPromise = null;
  function loadJsQR() {
    if (window.jsQR) return Promise.resolve(window.jsQR);
    if (jsQRPromise) return jsQRPromise;
    jsQRPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js";
      s.async = true;
      s.onload = () => (window.jsQR ? resolve(window.jsQR) : reject(new Error("Không nạp được jsQR.")));
      s.onerror = () => { jsQRPromise = null; reject(new Error("Không tải được bộ đọc QR (cần mạng lần đầu).")); };
      document.head.appendChild(s);
    });
    return jsQRPromise;
  }

  async function decodeQRImageFile(file) {
    if (!file || !file.type.startsWith("image/")) {
      throw new Error("Vui lòng chọn file ảnh mã QR (JPG, PNG...).");
    }
    const dataUrl = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error("Không đọc được file ảnh."));
      r.readAsDataURL(file);
    });
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Ảnh mã QR không hợp lệ."));
      el.src = dataUrl;
    });

    // 1. Try native BarcodeDetector first (fast on Chrome/Edge/Android)
    if (typeof window.BarcodeDetector === "function") {
      try {
        const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        const codes = await detector.detect(img);
        if (codes && codes.length && codes[0].rawValue) return codes[0].rawValue;
      } catch {}
    }

    // 2. Fallback to jsQR on Canvas (works on iOS Safari & Firefox)
    const jsQR = await loadJsQR();
    const maxDim = 1200;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const found = jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: "attemptBoth" });
    if (found && found.data) return found.data;
    throw new Error("Không tìm thấy mã QR trong ảnh này. Hãy chọn ảnh chụp mã QR rõ nét hơn.");
  }

  const NOTIF_SEEN_KEY = "billchung_notified_events_v1";

  function _loadSeenNotifs() {
    try {
      const raw = localStorage.getItem(NOTIF_SEEN_KEY);
      if (raw) return JSON.parse(raw) || {};
    } catch {}
    return {};
  }

  function _saveSeenNotifs(map) {
    try { localStorage.setItem(NOTIF_SEEN_KEY, JSON.stringify(map)); } catch {}
  }

  function promptNotificationPermission({ onGranted, onDenied } = {}) {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission !== "default") return;
    if (document.getElementById("b550-notif-perm-overlay")) return;

    const overlay = document.createElement("div");
    overlay.id = "b550-notif-perm-overlay";
    overlay.style.cssText = "position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,0.58);display:flex;align-items:center;justify-content:center;padding:18px;backdrop-filter:blur(3px);";
    overlay.innerHTML = `
      <div style="background:var(--bg-surface,#fff);color:var(--text-primary,#0f172a);border-radius:20px;max-width:350px;width:100%;padding:20px 18px;box-shadow:0 22px 55px rgba(0,0,0,0.3);text-align:center;">
        <div style="font-size:2.6rem;line-height:1.1;margin-bottom:6px;">🔔</div>
        <h3 style="margin:0 0 8px;font-size:1.1rem;font-weight:900;">Cho phép thông báo Bill550</h3>
        <div class="fs-sm text-muted" style="line-height:1.5;margin-bottom:16px;">Nhận thông báo ngay khi có thành viên <strong>báo đã trả nợ</strong> hoặc khi chủ nợ <strong>xác nhận đã nhận tiền</strong> trong nhóm của bạn.</div>
        <div class="row" style="gap:8px;">
          <button type="button" class="btn btn-secondary flex-1" id="b550-notif-later">Để sau</button>
          <button type="button" class="btn btn-primary flex-1" id="b550-notif-allow">🔔 Cho phép</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.querySelector("#b550-notif-later")?.addEventListener("click", () => {
      close();
      if (onDenied) onDenied();
    });
    overlay.querySelector("#b550-notif-allow")?.addEventListener("click", async () => {
      close();
      try {
        const perm = await Notification.requestPermission();
        if (perm === "granted") {
          try {
            new Notification("Bill550 đã bật thông báo ✓", {
              body: "Bạn sẽ nhận cảnh báo ngay khi có giao dịch trả nợ / xác nhận mới.",
              icon: "./app-icon-192.png?v=25",
              tag: "bill550-welcome",
            });
          } catch {}
          if (onGranted) onGranted();
        } else if (onDenied) {
          onDenied();
        }
      } catch {
        if (onDenied) onDenied();
      }
    });
  }

  function fireSystemNotification(title, body, tag, onClick) {
    if (typeof window === "undefined" || !("Notification" in window)) return false;
    if (Notification.permission !== "granted") return false;
    try {
      const n = new Notification(title, {
        body,
        icon: "./app-icon-192.png?v=25",
        tag: tag || `bill550-${Date.now()}`,
      });
      n.onclick = () => {
        try { window.focus(); } catch {}
        n.close();
        if (typeof onClick === "function") onClick();
      };
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Inspect synced/updated groups for new pending_confirm or confirmed settlement events.
   * Deduplicates permanently via localStorage so each event notifies at most ONCE.
   */
  function notifyNewSettlementEvents(groups, { onEventClick, seedOnly = false } = {}) {
    const seen = _loadSeenNotifs();
    let changed = false;
    (groups || []).forEach((g) => {
      const mMap = {};
      (g.members || []).forEach((m) => { mMap[m.id] = m; });
      (g.settlements || []).forEach((st) => {
        if (!st || !st.id) return;
        const statusKey = st.status === "pending_confirm" ? "pending" : "confirmed";
        const key = `${g.id}:${st.id}:${statusKey}`;
        if (seen[key]) return;
        seen[key] = Date.now();
        changed = true;
        if (seedOnly) return;
        const fm = mMap[st.from]?.name || "?";
        const tm = mMap[st.to]?.name || "?";
        const amt = formatVND(st.amount);
        if (statusKey === "pending") {
          fireSystemNotification(
            `💸 ${fm} báo đã trả nợ!`,
            `[${g.name}] ${fm} báo đã trả ${amt} cho ${tm}. Chạm để xác nhận đã nhận tiền.`,
            key,
            () => { if (onEventClick) onEventClick(g.id, st.id, statusKey); }
          );
        } else {
          fireSystemNotification(
            `✅ ${tm} đã xác nhận nhận tiền!`,
            `[${g.name}] Đã xác nhận ${fm} trả ${amt} cho ${tm} — công nợ đã được xóa.`,
            key,
            () => { if (onEventClick) onEventClick(g.id, st.id, statusKey); }
          );
        }
      });
    });
    if (changed) _saveSeenNotifs(seen);
  }

  return {
    CATEGORIES,
    CURRENCIES,
    VN_BANKS,
    AVATAR_COLORS,
    AVATAR_EMOJIS,
    GROUP_EMOJIS,
    uid,
    escapeHTML,
    removeDiacritics,
    initials,
    renderAvatarHTML,
    getCategory,
    getBank,
    formatVND,
    formatShortVND,
    formatCurrency,
    formatDate,
    formatDateHeading,
    formatTimeAgo,
    todayISO,
    parseAmount,
    parseBillItemsText,
    buildVietQRUrl,
    buildBankDeeplinkUrl,
    getMyBankApp,
    setMyBankApp,
    parseVietQRPayload,
    decodeQRImageFile,
    downloadFile,
    exportGroupCSV,
    encodeShareHash,
    decodeShareHash,
    copyText,
    compressImageFile,
    generateZaloSummary,
    generateDebtReminder,
    generateGroupDebtReminder,
    promptNotificationPermission,
    fireSystemNotification,
    notifyNewSettlementEvents,
  };
})();
