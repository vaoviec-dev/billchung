/* ==========================================================================
   Bill550 — AI Bill Q&A Assistant (Offline Smart Analyzer + Optional Gemini)
   - Zero-dependency local Vietnamese Q&A works immediately without API key
   - Automatically upgrades to Gemini API when user adds a key in Scan Bill
   ========================================================================== */

window.BillAI = (function () {
  const U = window.BillUtils;
  const C = window.BillCalc;
  const OCR_KEY = "billchung_ocr_v1";

  function getGeminiKey() {
    try {
      const raw = localStorage.getItem(OCR_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return String(parsed?.geminiApiKey || "").trim();
      }
    } catch {}
    return "";
  }

  function norm(s) {
    return U.removeDiacritics(String(s || "")).toLowerCase().trim();
  }

  function answerLocally(question, group, summary) {
    const q = norm(question);
    const members = group.members || [];
    const memberMap = Object.fromEntries(members.map((m) => [m.id, m]));
    const exps = group.expenses || [];
    const total = Math.round(summary.totalSpent || 0);
    const avg = members.length ? Math.round(total / members.length) : 0;
    const simpDebts = summary.simplifiedDebts || [];
    const pendingConf = (group.settlements || []).filter((s) => s.status === "pending_confirm");

    // 1. Check if asking about a specific member
    const mentioned = members.filter((m) => m.name && q.includes(norm(m.name)));
    if (mentioned.length > 0 && (q.includes("chi") || q.includes("no") || q.includes("tra") || q.includes("dung") || q.includes("bao nhieu") || q.includes("sao") || q.includes("du") || q.includes("tieu") || q.includes("phan") || mentioned.length === 1)) {
      const lines = mentioned.map((m) => {
        const paid = Math.round(summary.paidByMember[m.id] || 0);
        const consumed = Math.round(summary.consumedByMember[m.id] || 0);
        const bal = Math.round(summary.balances[m.id] || 0);
        const status = bal > 0 ? `được nhận lại +${U.formatVND(bal)}` : bal < 0 ? `đang nợ, phải trả ${U.formatVND(-bal)}` : "đã hòa vốn (0đ) ✓";
        const myDebts = simpDebts
          .filter((d) => d.from === m.id || d.to === m.id)
          .map((d) => `${memberMap[d.from]?.name || "?"} phải trả ${memberMap[d.to]?.name || "?"}: ${U.formatVND(d.amount)}`);
        return `**${m.name}**:\n• Đã ứng trả: ${U.formatVND(paid)}\n• Phần tiêu của mình: ${U.formatVND(consumed)}\n• Kết quả: ${status}${myDebts.length ? `\n• Chuyển khoản:\n  - ${myDebts.join("\n  - ")}` : ""}`;
      });
      return lines.join("\n\n");
    }

    // 2. Who owes whom
    if (q.includes("no") || q.includes("tra ai") || q.includes("chuyen") || q.includes("cong no") || q.includes("thanh toan") || q.includes("ai tra")) {
      if (!simpDebts.length) {
        return pendingConf.length
          ? `Không còn công nợ chưa báo, nhưng đang có **${pendingConf.length} khoản chờ chủ nợ xác nhận đã nhận tiền** ở tab Nợ & Trả.`
          : `Nhóm "${group.name}" đã chốt sổ sạch sẽ — không ai nợ ai cả! 🎉`;
      }
      const list = simpDebts.map((d, i) => `${i + 1}. **${memberMap[d.from]?.name || "?"}** (người nợ) phải trả **${memberMap[d.to]?.name || "?"}** (người nhận): **${U.formatVND(d.amount)}**`).join("\n");
      return `Phương án tối ưu hiện tại (${simpDebts.length} lần chuyển):\n${list}${pendingConf.length ? `\n\n⏳ Lưu ý: Có ${pendingConf.length} khoản đang chờ chủ nợ xác nhận.` : ""}`;
    }

    // 3. Pending confirmations
    if (q.includes("xac nhan") || q.includes("cho")) {
      if (!pendingConf.length) return "Hiện không có khoản nào đang chờ chủ nợ xác nhận.";
      const list = pendingConf.map((s) => `• ${memberMap[s.from]?.name || "?"} báo đã trả ${memberMap[s.to]?.name || "?"}: ${U.formatVND(s.amount)} (chờ ${memberMap[s.to]?.name || "?"} bấm xác nhận)`).join("\n");
      return `Có **${pendingConf.length} khoản** đang chờ xác nhận nhận tiền:\n${list}`;
    }

    // 4. Who paid the most
    if (q.includes("nhieu nhat") || q.includes("ung nhieu") || q.includes("chi nhieu") || q.includes("top")) {
      if (!members.length) return "Nhóm chưa có thành viên nào.";
      const ranked = [...members]
        .map((m) => ({ name: m.name, paid: Math.round(summary.paidByMember[m.id] || 0) }))
        .sort((a, b) => b.paid - a.paid);
      const topLines = ranked.slice(0, 5).map((r, i) => `${i + 1}. ${r.name}: ${U.formatVND(r.paid)}`).join("\n");
      return `Bảng xếp hạng người ứng trả nhiều nhất:\n${topLines}`;
    }

    // 5. Most expensive bill
    if (q.includes("dat nhat") || q.includes("lon nhat") || q.includes("cao nhat") || q.includes("bill nao")) {
      if (!exps.length) return "Nhóm chưa có hóa đơn nào.";
      const sorted = [...exps].sort((a, b) => (Number(b.totalVND ?? b.amount) || 0) - (Number(a.totalVND ?? a.amount) || 0));
      const top = sorted[0];
      return `Hóa đơn lớn nhất là **${top.title}** ngày ${U.formatDate(top.date)}: **${U.formatVND(top.totalVND ?? top.amount)}** (${top.splitType === "itemized" ? "theo món" : top.splitType}).`;
    }

    // 6. Fund status
    if (q.includes("quy")) {
      if (!group.fundEnabled) return `Nhóm "${group.name}" hiện chưa bật Quỹ chung.`;
      return `Tình hình Quỹ chung:\n• Tổng đã thu: ${U.formatVND(summary.fundTotalIn)}\n• Đã chi từ quỹ: ${U.formatVND(summary.fundSpent)}\n• Còn lại: **${U.formatVND(summary.fundBalance)}**`;
    }

    // 7. Total / summary / check balance
    if (q.includes("tong") || q.includes("bao nhieu") || q.includes("doi soat") || q.includes("lech") || q.includes("trung binh")) {
      const balSum = members.reduce((s, m) => s + Math.round(summary.balances[m.id] || 0), 0);
      return `Tổng kết nhóm **${group.name}**:\n• Tổng chi tiêu: **${U.formatVND(total)}** (${exps.length} hóa đơn)\n• Thành viên: ${members.length} người · Trung bình: **${U.formatVND(avg)}/người**\n• Khoản cần chuyển (tối ưu): ${simpDebts.length} lần\n• Đối soát tổng số dư: ${balSum === 0 ? "0đ (Khớp tuyệt đối ✓)" : `${U.formatVND(balSum)}`}`;
    }

    // Default helpful guide
    return `Mình đã kiểm tra nhóm **${group.name}** (${exps.length} hóa đơn, tổng **${U.formatVND(total)}**, ${members.length} thành viên).\n\nBạn có thể hỏi thử:\n• "Ai nợ ai bao nhiêu?"\n• "Ai ứng tiền nhiều nhất?"\n• "Hóa đơn nào đắt nhất?"\n• "Tổng tiền nhóm và trung bình mỗi người?"\n• "${members[0]?.name || "Trung"} cần trả bao nhiêu?"\n• "Quỹ chung còn bao nhiêu?"\n\n*(Mẹo: Thêm Gemini API Key trong mục Scan Bill để mình trả lời tự nhiên mọi câu hỏi khó hơn!)*`;
  }

  async function askGemini(question, group, summary, apiKey) {
    const memberMap = Object.fromEntries((group.members || []).map((m) => [m.id, m.name]));
    const context = {
      groupName: group.name,
      totalSpentVND: Math.round(summary.totalSpent || 0),
      fundEnabled: Boolean(group.fundEnabled),
      fundBalanceVND: Math.round(summary.fundBalance || 0),
      members: (group.members || []).map((m) => ({
        name: m.name,
        paidVND: Math.round(summary.paidByMember[m.id] || 0),
        consumedVND: Math.round(summary.consumedByMember[m.id] || 0),
        balanceVND: Math.round(summary.balances[m.id] || 0),
      })),
      simplifiedDebts: (summary.simplifiedDebts || []).map((d) => ({
        fromDebtor: memberMap[d.from] || "?",
        toCreditor: memberMap[d.to] || "?",
        amountVND: Math.round(d.amount || 0),
      })),
      expenses: (group.expenses || []).slice(0, 40).map((e) => ({
        title: e.title,
        date: e.date,
        totalVND: Math.round(e.totalVND ?? e.amount ?? 0),
        splitType: e.splitType,
        payers: (e.payers || []).map((p) => `${p.memberId === C.FUND_ID ? "Quỹ chung" : (memberMap[p.memberId] || "?")}: ${Math.round(p.amount)}đ`),
        items: (e.items || []).map((it) => `${it.name} (${it.amount}đ${it.perPerson ? " x mỗi người" : " chia đều"}): ${(it.memberIds || []).map((id) => memberMap[id] || "?").join(", ")}`),
      })),
      pendingConfirmations: (group.settlements || []).filter((s) => s.status === "pending_confirm").map((s) => ({
        from: memberMap[s.from] || "?",
        to: memberMap[s.to] || "?",
        amountVND: Math.round(s.amount || 0),
      })),
    };

    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [{
            text: `Bạn là trợ lý AI của app chia bill Bill550. Hãy trả lời ngắn gọn, dễ hiểu, chính xác 100% bằng tiếng Việt dựa trên dữ liệu JSON sau:\n${JSON.stringify(context)}\n\nCâu hỏi của người dùng: ${question}`,
          }],
        }],
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Không nhận được phản hồi từ Gemini.");
    return text.trim();
  }

  function formatReplyHTML(text) {
    return U.escapeHTML(text)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\n/g, "<br/>");
  }

  function openChatModal(group) {
    if (!group) {
      window.BillApp?.toast?.("Hãy tạo hoặc chọn một nhóm chi tiêu trước khi hỏi AI.");
      return;
    }
    const root = document.getElementById("modal-root");
    if (!root) return;
    const summary = C.computeGroupSummary(group);
    const hasKey = Boolean(getGeminiKey());
    const messages = [
      {
        role: "ai",
        text: `Xin chào! Mình là trợ lý **Bill550 AI** (${hasKey ? "đang dùng Gemini AI" : "chế độ phân tích trực tiếp offline"}).\nBạn thắc mắc gì về hóa đơn & công nợ nhóm **${group.name}** cứ hỏi mình nhé!`,
      },
    ];
    const quickQuestions = [
      "Ai nợ ai bao nhiêu?",
      "Ai ứng tiền nhiều nhất?",
      "Tổng tiền nhóm là bao nhiêu?",
      "Hóa đơn nào đắt nhất?",
    ];

    function close() {
      root.innerHTML = "";
      document.body.style.overflow = "";
    }

    function renderChat() {
      root.innerHTML = `
        <div class="modal-backdrop" id="ai-chat-backdrop">
          <div class="modal-panel modal-md" role="dialog" aria-modal="true" style="max-height:86vh;display:flex;flex-direction:column;">
            <div class="modal-head">
              <h2>🤖 Hỏi AI về hóa đơn</h2>
              <button type="button" class="btn-icon" id="ai-chat-close" aria-label="Đóng">✕</button>
            </div>
            <div class="modal-body" id="ai-chat-log" style="flex:1;overflow-y:auto;gap:10px;min-height:220px;">
              ${messages.map((m) => `
                <div style="display:flex;justify-content:${m.role === "user" ? "flex-end" : "flex-start"};">
                  <div style="max-width:86%;padding:10px 13px;border-radius:14px;font-size:0.86rem;line-height:1.5;${m.role === "user" ? "background:var(--color-primary-600,#0f766e);color:#fff;" : "background:var(--bg-surface-muted);color:var(--text-primary);border:1px solid var(--border-subtle);"}">
                    ${formatReplyHTML(m.text)}
                  </div>
                </div>
              `).join("")}
            </div>
            <div style="padding:8px 16px 0;display:flex;flex-wrap:wrap;gap:6px;">
              ${quickQuestions.map((q) => `<button type="button" class="quick-pill" data-ai-q="${U.escapeHTML(q)}">${U.escapeHTML(q)}</button>`).join("")}
            </div>
            <div class="modal-foot" style="gap:8px;">
              <input class="input flex-1" id="ai-chat-input" placeholder="Hỏi về hóa đơn, công nợ, ai trả bao nhiêu..." />
              <button type="button" class="btn btn-primary" id="ai-chat-send">Gửi</button>
            </div>
          </div>
        </div>
      `;
      document.body.style.overflow = "hidden";
      const log = document.getElementById("ai-chat-log");
      if (log) log.scrollTop = log.scrollHeight;

      document.getElementById("ai-chat-backdrop")?.addEventListener("click", (e) => {
        if (e.target.id === "ai-chat-backdrop") close();
      });
      document.getElementById("ai-chat-close")?.addEventListener("click", close);
      root.querySelectorAll("[data-ai-q]").forEach((btn) => {
        btn.onclick = () => send(btn.dataset.aiQ);
      });
      const sendBtn = document.getElementById("ai-chat-send");
      const inp = document.getElementById("ai-chat-input");
      sendBtn?.addEventListener("click", () => send(inp?.value || ""));
      inp?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); send(inp.value); }
      });
    }

    async function send(rawText) {
      const q = String(rawText || "").trim();
      if (!q) return;
      messages.push({ role: "user", text: q });
      messages.push({ role: "ai", text: "⏳ Đang phân tích hóa đơn..." });
      renderChat();

      const key = getGeminiKey();
      let reply = "";
      if (key) {
        try {
          reply = await askGemini(q, group, summary, key);
        } catch {
          reply = answerLocally(q, group, summary) + "\n\n*(Không gọi được Gemini API nên đã trả lời bằng phân tích offline.)*";
        }
      } else {
        reply = answerLocally(q, group, summary);
      }
      messages[messages.length - 1] = { role: "ai", text: reply };
      renderChat();
    }

    renderChat();
  }

  return {
    answerLocally,
    openChatModal,
  };
})();
