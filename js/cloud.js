/* ==========================================================================
   BillChung — Optional Supabase Cloud Sync & Version History Client
   - 100% Zero-dependency (uses native Fetch REST API — works on GitHub Pages)
   - Syncs groups by Room Code (VD: DALAT-4829) across devices & friends
   - Saves every update snapshot to `billchung_history` for permanent recovery
   - Falls back cleanly to LocalStorage when unconfigured or offline
   ========================================================================== */

window.BillCloud = (function () {
  const CLOUD_KEY = "billchung_cloud_v1";
  const U = window.BillUtils;
  const C = window.BillCalc;

  // Optional hardcoded defaults (can be set right before deploying to GitHub Pages!)
  const DEFAULT_CONFIG = {
    supabaseUrl: "",
    supabaseAnonKey: "",
  };

  let syncTimer = null;

  function loadConfig() {
    try {
      const raw = localStorage.getItem(CLOUD_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          supabaseUrl: (parsed.supabaseUrl || DEFAULT_CONFIG.supabaseUrl || "").trim().replace(/\/+$/, ""),
          supabaseAnonKey: (parsed.supabaseAnonKey || DEFAULT_CONFIG.supabaseAnonKey || "").trim(),
          rooms: parsed.rooms && typeof parsed.rooms === "object" ? parsed.rooms : {},
          autoSync: parsed.autoSync !== false,
        };
      }
    } catch {}
    return {
      supabaseUrl: DEFAULT_CONFIG.supabaseUrl,
      supabaseAnonKey: DEFAULT_CONFIG.supabaseAnonKey,
      rooms: {},
      autoSync: true,
    };
  }

  function saveConfig(cfg) {
    try {
      localStorage.setItem(CLOUD_KEY, JSON.stringify(cfg));
    } catch {}
  }

  function isConfigured() {
    const cfg = loadConfig();
    return Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey && /^https:\/\//i.test(cfg.supabaseUrl));
  }

  function getRoomCode(groupId) {
    const cfg = loadConfig();
    return cfg.rooms[groupId] || "";
  }

  function linkGroupRoom(groupId, roomCode) {
    const cfg = loadConfig();
    const clean = normalizeRoomCode(roomCode);
    if (clean) cfg.rooms[groupId] = clean;
    else delete cfg.rooms[groupId];
    saveConfig(cfg);
    return clean;
  }

  function normalizeRoomCode(code) {
    return U.removeDiacritics(String(code || ""))
      .toUpperCase()
      .replace(/[^A-Z0-9-]+/g, "")
      .slice(0, 24);
  }

  function generateRoomCode(groupName) {
    const prefix = U.removeDiacritics(String(groupName || "NHOM"))
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 6) || "BILL";
    const num = Math.floor(1000 + Math.random() * 9000);
    return `${prefix}-${num}`;
  }

  function headers(cfg, extra = {}) {
    return {
      apikey: cfg.supabaseAnonKey,
      Authorization: `Bearer ${cfg.supabaseAnonKey}`,
      "Content-Type": "application/json",
      ...extra,
    };
  }

  function stripHeavyData(group) {
    // Strip large base64 receipt images > 120KB only if total payload gets huge
    const copy = JSON.parse(JSON.stringify(group));
    copy.expenses = (copy.expenses || []).map((e) => {
      if (e.receiptImage && e.receiptImage.length > 120_000) {
        const c = { ...e };
        delete c.receiptImage;
        return c;
      }
      return e;
    });
    return copy;
  }

  async function pushGroup(group, { roomCode, summary = "Cập nhật hóa đơn & công nợ", updatedBy = "" } = {}) {
    const cfg = loadConfig();
    if (!isConfigured()) throw new Error("Chưa cấu hình Supabase URL & Anon Key.");
    const code = normalizeRoomCode(roomCode || getRoomCode(group.id) || generateRoomCode(group.name));
    if (code.length < 4) throw new Error("Mã phòng cần ít nhất 4 ký tự.");

    const cleanGroup = stripHeavyData(group);
    const calc = C.computeGroupSummary(cleanGroup);
    const payload = {
      room_code: code,
      group_name: cleanGroup.name,
      data: cleanGroup,
      member_count: (cleanGroup.members || []).length,
      expense_count: (cleanGroup.expenses || []).length,
      total_spent: Math.round(calc.totalSpent || 0),
      updated_by: updatedBy || "Người dùng",
    };

    const res = await fetch(`${cfg.supabaseUrl}/rest/v1/billchung_rooms?on_conflict=room_code`, {
      method: "POST",
      headers: headers(cfg, { Prefer: "resolution=merge-duplicates,return=representation" }),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Không thể lưu lên cloud (${res.status}): ${text.slice(0, 120)}`);
    }

    // Save snapshot into billchung_history (best-effort)
    fetch(`${cfg.supabaseUrl}/rest/v1/billchung_history`, {
      method: "POST",
      headers: headers(cfg, { Prefer: "return=minimal" }),
      body: JSON.stringify({
        room_code: code,
        summary,
        updated_by: updatedBy || "Người dùng",
        expense_count: payload.expense_count,
        total_spent: payload.total_spent,
        snapshot: cleanGroup,
      }),
    }).catch(() => {});

    linkGroupRoom(group.id, code);
    return { roomCode: code, totalSpent: payload.total_spent, expenseCount: payload.expense_count };
  }

  async function pullRoom(roomCode) {
    const cfg = loadConfig();
    if (!isConfigured()) throw new Error("Chưa cấu hình Supabase URL & Anon Key.");
    const code = normalizeRoomCode(roomCode);
    if (!code) throw new Error("Vui lòng nhập mã phòng hợp lệ.");

    const res = await fetch(
      `${cfg.supabaseUrl}/rest/v1/billchung_rooms?room_code=eq.${encodeURIComponent(code)}&select=*&limit=1`,
      { headers: headers(cfg) }
    );
    if (!res.ok) throw new Error(`Lỗi kết nối Supabase (${res.status}).`);
    const rows = await res.json();
    if (!rows || !rows.length) throw new Error(`Không tìm thấy phòng "${code}" trên cloud.`);
    return rows[0];
  }

  async function fetchHistory(roomCode, limit = 15) {
    const cfg = loadConfig();
    if (!isConfigured()) return [];
    const code = normalizeRoomCode(roomCode);
    if (!code) return [];
    const res = await fetch(
      `${cfg.supabaseUrl}/rest/v1/billchung_history?room_code=eq.${encodeURIComponent(code)}&select=id,summary,updated_by,expense_count,total_spent,saved_at,snapshot&order=saved_at.desc&limit=${limit}`,
      { headers: headers(cfg) }
    );
    if (!res.ok) return [];
    return await res.json();
  }

  function scheduleAutoSync(group, updatedBy = "") {
    if (!group || !isConfigured()) return;
    const cfg = loadConfig();
    if (!cfg.autoSync) return;
    const code = cfg.rooms[group.id];
    if (!code) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      pushGroup(group, {
        roomCode: code,
        summary: `Tự động đồng bộ (${(group.expenses || []).length} bill)`,
        updatedBy,
      }).catch(() => {});
    }, 1500);
  }

  function formatTimestamp(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function openCloudModal({ group, currentUserName, onImportGroup, onRestoreGroup }) {
    const cfg = loadConfig();
    const configured = isConfigured();
    const linkedCode = group ? getRoomCode(group.id) : "";
    const root = document.getElementById("modal-root");
    if (!root) return;

    function close() {
      root.innerHTML = "";
      document.body.style.overflow = "";
    }

    function render() {
      const c = loadConfig();
      const ready = isConfigured();
      const code = group ? getRoomCode(group.id) : "";
      const inviteUrl = code ? `${location.href.split("?")[0].split("#")[0]}?room=${encodeURIComponent(code)}` : "";

      root.innerHTML = `
        <div class="modal-backdrop" id="cloud-modal-backdrop">
          <div class="modal-panel" style="max-width:600px;" role="dialog" aria-modal="true">
            <div class="modal-head">
              <h2>☁️ Đồng bộ Cloud &amp; Lịch sử Bill</h2>
              <button type="button" class="btn-icon" data-cloud-close aria-label="Đóng">✕</button>
            </div>
            <div class="modal-body">
              <div class="card" style="padding:12px 14px;background:${ready ? "var(--color-success-50)" : "var(--color-warning-50)"};border-color:${ready ? "var(--color-success-100)" : "var(--color-warning-100)"};">
                <div class="row-between">
                  <strong class="fs-sm">${ready ? "✓ Đã kết nối Supabase Cloud" : "⚠️ Chưa cấu hình Supabase Cloud"}</strong>
                  <span class="badge ${ready ? "badge-success" : "badge-warning"}">${ready ? "Sẵn sàng" : "Chỉ lưu trên máy"}</span>
                </div>
                <div class="fs-xs text-muted mt-2">
                  ${ready
                    ? "Mọi hóa đơn của phòng đã liên kết được sao lưu vĩnh viễn trên cloud & lưu lịch sử từng phiên bản để khôi phục bất cứ lúc nào."
                    : "Hiện app vẫn lưu đầy đủ trong trình duyệt (localStorage). Dán Project URL & Anon Key từ Supabase để đồng bộ nhiều máy & bạn bè cùng ghi bill!"}
                </div>
              </div>

              ${group ? `
                <div class="card" style="padding:14px;">
                  <div class="row-between mb-2">
                    <strong class="fs-sm">${U.escapeHTML(group.emoji || "🧾")} Nhóm hiện tại: ${U.escapeHTML(group.name)}</strong>
                    ${code ? `<span class="badge badge-primary">Mã: ${U.escapeHTML(code)}</span>` : `<span class="badge">Chưa đẩy lên Cloud</span>`}
                  </div>
                  ${code ? `
                    <div class="copy-field mb-2">
                      <span class="fs-xs truncate">Link mời: <strong>${U.escapeHTML(inviteUrl)}</strong></span>
                      <button type="button" class="btn btn-xs btn-secondary" id="cloud-copy-link">Copy</button>
                    </div>
                    <div class="row-wrap">
                      <button type="button" class="btn btn-sm btn-primary" id="cloud-push-btn" ${!ready ? "disabled" : ""}>⬆️ Đẩy bản mới lên Cloud</button>
                      <button type="button" class="btn btn-sm btn-secondary" id="cloud-pull-btn" ${!ready ? "disabled" : ""}>⬇️ Kéo bản mới về máy</button>
                      <button type="button" class="btn btn-sm btn-danger-soft" id="cloud-unlink-btn">Ngắt phòng</button>
                    </div>
                    <label class="row fs-xs mt-3" style="gap:8px;cursor:pointer;">
                      <input type="checkbox" id="cloud-auto-chk" ${c.autoSync ? "checked" : ""} /> Tự động đồng bộ mỗi khi thêm/sửa/xóa bill
                    </label>
                    <div class="divider mt-3 mb-2"></div>
                    <div class="row-between mb-2">
                      <strong class="fs-xs text-muted">LỊCH SỬ PHIÊN BẢN TRÊN CLOUD</strong>
                      <button type="button" class="btn btn-xs btn-ghost" id="cloud-load-history" ${!ready ? "disabled" : ""}>↻ Tải lịch sử</button>
                    </div>
                    <div id="cloud-history-list" class="fs-xs text-muted">Bấm “Tải lịch sử” để xem các bản lưu trước đó và khôi phục 1 chạm.</div>
                  ` : `
                    <div class="form-row mt-2">
                      <input class="input" id="cloud-new-code" value="${U.escapeHTML(generateRoomCode(group.name))}" placeholder="VD: DALAT-2027" />
                      <button type="button" class="btn btn-primary" id="cloud-create-room" ${!ready ? "disabled" : ""}>☁️ Tạo phòng &amp; Lưu Cloud</button>
                    </div>
                  `}
                </div>
              ` : ""}

              <div class="card" style="padding:14px;">
                <strong class="fs-sm">🔗 Tham gia / Tải nhóm bằng Mã phòng</strong>
                <div class="row mt-2" style="gap:8px;">
                  <input class="input flex-1" id="cloud-join-code" placeholder="Nhập mã phòng (VD: DALAT-4829)" />
                  <button type="button" class="btn btn-soft" id="cloud-join-btn" ${!ready ? "disabled" : ""}>Tải về</button>
                </div>
              </div>

              <details ${!ready ? "open" : ""} class="card" style="padding:14px;">
                <summary class="fs-sm fw-700" style="cursor:pointer;">⚙️ Cấu hình Supabase (Project URL &amp; Anon Key)</summary>
                <div class="stack-sm mt-3">
                  <div class="form-group">
                    <label class="form-label fs-xs">Supabase Project URL</label>
                    <input class="input fs-xs" id="cloud-url" placeholder="https://xxxxxx.supabase.co" value="${U.escapeHTML(c.supabaseUrl)}" />
                  </div>
                  <div class="form-group">
                    <label class="form-label fs-xs">Supabase Anon Public Key</label>
                    <textarea class="textarea fs-xs" id="cloud-key" style="min-height:60px;" placeholder="eyJhbGciOiJIUzI1NiIs...">${U.escapeHTML(c.supabaseAnonKey)}</textarea>
                  </div>
                  <div class="row-between">
                    <span class="fs-xs text-muted">Xem hướng dẫn tạo bảng tại <code>supabase/schema.sql</code></span>
                    <button type="button" class="btn btn-sm btn-primary" id="cloud-save-cfg">Lưu cấu hình</button>
                  </div>
                </div>
              </details>
            </div>
            <div class="modal-foot">
              <button type="button" class="btn btn-secondary" data-cloud-close>Đóng</button>
            </div>
          </div>
        </div>
      `;
      document.body.style.overflow = "hidden";

      document.getElementById("cloud-modal-backdrop").addEventListener("click", (e) => {
        if (e.target.id === "cloud-modal-backdrop") close();
      });
      root.querySelectorAll("[data-cloud-close]").forEach((b) => b.onclick = close);

      document.getElementById("cloud-save-cfg")?.addEventListener("click", () => {
        const next = loadConfig();
        next.supabaseUrl = (document.getElementById("cloud-url").value || "").trim().replace(/\/+$/, "");
        next.supabaseAnonKey = (document.getElementById("cloud-key").value || "").trim();
        saveConfig(next);
        window.BillApp.toast(isConfigured() ? "Đã lưu cấu hình Supabase ✓" : "Đã xóa / cập nhật cấu hình.");
        render();
      });

      document.getElementById("cloud-auto-chk")?.addEventListener("change", (e) => {
        const next = loadConfig();
        next.autoSync = e.target.checked;
        saveConfig(next);
      });

      document.getElementById("cloud-copy-link")?.addEventListener("click", async () => {
        const ok = await U.copyText(inviteUrl);
        window.BillApp.toast(ok ? "Đã copy link mời phòng Cloud!" : "Không thể copy.");
      });

      document.getElementById("cloud-create-room")?.addEventListener("click", async (e) => {
        e.target.disabled = true;
        try {
          const desired = document.getElementById("cloud-new-code").value.trim();
          const res = await pushGroup(group, {
            roomCode: desired,
            summary: `Tạo phòng cloud "${group.name}"`,
            updatedBy: currentUserName,
          });
          window.BillApp.toast(`Đã tạo phòng ${res.roomCode} trên Cloud ✓`);
          render();
        } catch (err) {
          window.BillApp.toast(err.message || "Lỗi đồng bộ Cloud.");
          e.target.disabled = false;
        }
      });

      document.getElementById("cloud-push-btn")?.addEventListener("click", async () => {
        try {
          const res = await pushGroup(group, {
            roomCode: code,
            summary: `Lưu thủ công (${group.expenses.length} bill)`,
            updatedBy: currentUserName,
          });
          window.BillApp.toast(`Đã đẩy ${res.expenseCount} bill lên phòng ${res.roomCode} ✓`);
        } catch (err) {
          window.BillApp.toast(err.message || "Lỗi đẩy dữ liệu.");
        }
      });

      document.getElementById("cloud-pull-btn")?.addEventListener("click", async () => {
        try {
          const row = await pullRoom(code);
          if (onRestoreGroup && row.data) {
            onRestoreGroup(row.data, `Đồng bộ từ phòng ${code}`);
            close();
          }
        } catch (err) {
          window.BillApp.toast(err.message || "Lỗi tải dữ liệu.");
        }
      });

      document.getElementById("cloud-unlink-btn")?.addEventListener("click", () => {
        linkGroupRoom(group.id, "");
        window.BillApp.toast("Đã ngắt liên kết cloud cho nhóm này.");
        render();
      });

      document.getElementById("cloud-join-btn")?.addEventListener("click", async () => {
        try {
          const joinCode = document.getElementById("cloud-join-code").value.trim();
          const row = await pullRoom(joinCode);
          if (onImportGroup && row.data) {
            linkGroupRoom(row.data.id, row.room_code);
            onImportGroup(row.data, row.room_code);
            close();
          }
        } catch (err) {
          window.BillApp.toast(err.message || "Không tìm thấy phòng.");
        }
      });

      document.getElementById("cloud-load-history")?.addEventListener("click", async () => {
        const listEl = document.getElementById("cloud-history-list");
        if (!listEl) return;
        listEl.innerHTML = "Đang tải lịch sử...";
        try {
          const items = await fetchHistory(code, 15);
          if (!items.length) {
            listEl.innerHTML = "Chưa có bản lịch sử nào.";
            return;
          }
          listEl.innerHTML = items.map((it, idx) => `
            <div class="row-between" style="padding:7px 0;border-bottom:1px solid var(--border-subtle);gap:8px;">
              <div style="min-width:0;">
                <div class="fw-700" style="color:var(--text-primary);">${U.escapeHTML(it.summary)}</div>
                <div class="fs-xs text-muted">${formatTimestamp(it.saved_at)} · ${U.escapeHTML(it.updated_by || "?")} · ${it.expense_count} bill · ${U.formatShortVND(it.total_spent)}</div>
              </div>
              <button type="button" class="btn btn-xs btn-secondary" data-restore-idx="${idx}">Khôi phục</button>
            </div>
          `).join("");
          listEl.querySelectorAll("[data-restore-idx]").forEach((btn) => {
            btn.onclick = () => {
              const snap = items[Number(btn.dataset.restoreIdx)]?.snapshot;
              if (snap && onRestoreGroup) {
                onRestoreGroup(snap, "Khôi phục từ lịch sử Cloud");
                close();
              }
            };
          });
        } catch (err) {
          listEl.innerHTML = "Không tải được lịch sử: " + U.escapeHTML(err.message || "");
        }
      });
    }

    render();
  }

  return {
    DEFAULT_CONFIG,
    loadConfig,
    saveConfig,
    isConfigured,
    getRoomCode,
    linkGroupRoom,
    normalizeRoomCode,
    generateRoomCode,
    pushGroup,
    pullRoom,
    fetchHistory,
    scheduleAutoSync,
    openCloudModal,
  };
})();
