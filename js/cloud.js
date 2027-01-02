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
    supabaseUrl: "https://ibkbijlbskofpwgkojqv.supabase.co",
    supabaseAnonKey: "sb_publishable_SpR27KzXVxCL7_oXyhW7jw_iaiXDw9L",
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
    const sess = loadSession();
    const h = {
      apikey: cfg.supabaseAnonKey,
      "Content-Type": "application/json",
      ...extra,
    };
    if (sess && sess.access_token) {
      h.Authorization = `Bearer ${sess.access_token}`;
    } else if (cfg.supabaseAnonKey && cfg.supabaseAnonKey.startsWith("eyJ")) {
      h.Authorization = `Bearer ${cfg.supabaseAnonKey}`;
    }
    return h;
  }

  function buildRoomShareUrl(roomCode) {
    const base = String(location.href || "").split("?")[0].split("#")[0];
    return `${base}?room=${encodeURIComponent(normalizeRoomCode(roomCode))}`;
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

  const AUTH_KEY = "billchung_auth_v1";
  let pollTimer = null;

  function loadSession() {
    try {
      const raw = localStorage.getItem(AUTH_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.access_token && parsed.user) return parsed;
      }
    } catch {}
    return null;
  }

  function saveSession(sess) {
    try {
      if (sess) localStorage.setItem(AUTH_KEY, JSON.stringify(sess));
      else localStorage.removeItem(AUTH_KEY);
    } catch {}
  }

  async function signUp(email, password) {
    const cfg = loadConfig();
    if (!isConfigured()) throw new Error("Hãy cấu hình Supabase URL & Anon Key trong Đồng bộ Cloud trước.");
    const res = await fetch(`${cfg.supabaseUrl}/auth/v1/signup`, {
      method: "POST",
      headers: headers(cfg),
      body: JSON.stringify({ email: String(email || "").trim(), password: String(password || "") }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.msg || data.error_description || data.error || `HTTP ${res.status}`);
    if (data.access_token && data.user) saveSession(data);
    return data;
  }

  async function signIn(email, password) {
    const cfg = loadConfig();
    if (!isConfigured()) throw new Error("Hãy cấu hình Supabase URL & Anon Key trong Đồng bộ Cloud trước.");
    const res = await fetch(`${cfg.supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: headers(cfg),
      body: JSON.stringify({ email: String(email || "").trim(), password: String(password || "") }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.msg || data.error_description || data.error || `HTTP ${res.status}`);
    saveSession(data);
    return data;
  }

  function signInWithOAuth(provider) {
    const cfg = loadConfig();
    if (!isConfigured()) {
      window.BillApp?.toast?.("Chưa cấu hình Supabase.");
      return;
    }
    const redirectTo = String(location.href || "").split("#")[0];
    const url = `${cfg.supabaseUrl}/auth/v1/authorize?provider=${encodeURIComponent(provider)}&redirect_to=${encodeURIComponent(redirectTo)}`;
    location.href = url;
  }

  async function consumeOAuthHash() {
    const h = String(location.hash || "");
    if (!h.includes("access_token=")) return null;
    const cfg = loadConfig();
    if (!isConfigured()) return null;
    try {
      const params = new URLSearchParams(h.replace(/^#/, ""));
      const access_token = params.get("access_token");
      const refresh_token = params.get("refresh_token") || "";
      if (!access_token) return null;
      const res = await fetch(`${cfg.supabaseUrl}/auth/v1/user`, {
        headers: { apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${access_token}` },
      });
      if (!res.ok) return null;
      const user = await res.json();
      const sess = { access_token, refresh_token, user };
      saveSession(sess);
      history.replaceState(null, "", location.pathname + location.search);
      return sess;
    } catch {
      return null;
    }
  }

  function signOut() {
    saveSession(null);
  }

  function getCurrentUser() {
    const sess = loadSession();
    return sess && sess.user && sess.user.id ? sess.user : null;
  }

  function maskEmail(email) {
    const s = String(email || "").trim();
    const at = s.indexOf("@");
    if (at <= 1) return s || "tài khoản đã liên kết";
    const local = s.slice(0, at);
    const domain = s.slice(at + 1);
    const keep = Math.min(2, local.length);
    return `${local.slice(0, keep)}***@${domain}`;
  }

  function isMemberMine(member) {
    const user = getCurrentUser();
    if (!user || !member) return false;
    if (member.authUserId && member.authUserId === user.id) return true;
    if (!member.authUserId && member.authEmail && user.email && member.authEmail.toLowerCase() === user.email.toLowerCase()) return true;
    return false;
  }

  function isMemberBound(member) {
    return Boolean(member && (member.authUserId || member.authEmail));
  }

  function getBoundMemberInGroup(group, user = getCurrentUser()) {
    if (!group || !user) return null;
    return (group.members || []).find((m) =>
      (m.authUserId && m.authUserId === user.id) ||
      (!m.authUserId && m.authEmail && user.email && m.authEmail.toLowerCase() === user.email.toLowerCase())
    ) || null;
  }

  function canBindMember(group, member, user = getCurrentUser()) {
    if (!group || !member || !user) return { ok: false, reason: "Hãy đăng nhập trước." };
    if (isMemberMine(member)) return { ok: false, reason: "Đây đã là tài khoản của bạn." };
    if (isMemberBound(member)) {
      return { ok: false, reason: `Đã liên kết với ${maskEmail(member.authEmail)}` };
    }
    const existingMine = getBoundMemberInGroup(group, user);
    if (existingMine && existingMine.id !== member.id) {
      return { ok: false, reason: `Tài khoản này đã liên kết với "${existingMine.name}".` };
    }
    return { ok: true, reason: "" };
  }

  function bindMemberToUser(group, member, user = getCurrentUser()) {
    const check = canBindMember(group, member, user);
    if (!check.ok) return check;
    member.authUserId = user.id;
    member.authEmail = user.email || "";
    member.authBoundAt = Date.now();
    return { ok: true, reason: "" };
  }

  function unbindMember(member, user = getCurrentUser()) {
    if (!member || !user) return { ok: false, reason: "Hãy đăng nhập đúng tài khoản để hủy liên kết." };
    if (!isMemberMine(member)) return { ok: false, reason: "Chỉ chủ tài khoản mới được hủy liên kết thành viên này." };
    delete member.authUserId;
    delete member.authEmail;
    delete member.authBoundAt;
    return { ok: true, reason: "" };
  }

  /**
   * Strict authorization check for confirming receipt of money (Xác nhận đã nhận).
   * Nobody can spoof identity by switching "Tôi là ai?" — only the logged-in account
   * bound to the creditor member may confirm!
   */
  function canConfirmReceipt(creditorMember) {
    const name = creditorMember?.name || "chủ nợ";
    const user = getCurrentUser();
    if (!user) {
      return { ok: false, reason: `Cần đăng nhập tài khoản của ${name} để xác nhận` };
    }
    if (!isMemberBound(creditorMember)) {
      return { ok: false, reason: `${name} chưa liên kết tài khoản đăng nhập (vào tab Thành viên để liên kết)` };
    }
    if (isMemberMine(creditorMember)) {
      return { ok: true, reason: "" };
    }
    return { ok: false, reason: `Chỉ tài khoản của ${name} (${maskEmail(creditorMember.authEmail)}) mới được xác nhận` };
  }

  function stopRoomAutoPull() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  function startRoomAutoPull(roomCode, onUpdate, intervalMs = 5000) {
    stopRoomAutoPull();
    const clean = normalizeRoomCode(roomCode);
    if (!clean || !isConfigured()) return;
    let lastHash = "";
    pollTimer = setInterval(async () => {
      try {
        const remote = await pullRoom(clean);
        if (!remote || !remote.data) return;
        const nextHash = JSON.stringify(remote.data);
        if (nextHash !== lastHash) {
          lastHash = nextHash;
          if (typeof onUpdate === "function") onUpdate(remote.data, clean);
        }
      } catch {}
    }, intervalMs);
  }

  function openAuthModal({ onAuthChange } = {}) {
    const root = document.getElementById("modal-root");
    if (!root) return;
    const configured = isConfigured();
    const sess = loadSession();
    let mode = "login";

    function close() {
      root.innerHTML = "";
      document.body.style.overflow = "";
    }

    function draw() {
      const current = loadSession();
      root.innerHTML = `
        <div class="modal-backdrop" id="auth-modal-backdrop">
          <div class="modal-panel modal-sm" role="dialog" aria-modal="true">
            <div class="modal-head">
              <h2>👤 Tài khoản Bill550</h2>
              <button type="button" class="btn-icon" id="auth-close" aria-label="Đóng">✕</button>
            </div>
            <div class="modal-body">
              ${!configured ? `
                <div class="card" style="background:var(--color-warning-50,#fffbeb);border:1px solid var(--color-warning-200,#fde68a);">
                  <div class="fs-sm fw-700" style="color:var(--color-warning-700,#92400e);">Cần kết nối Supabase để đăng nhập đa thiết bị</div>
                  <div class="fs-xs text-muted mt-1" style="line-height:1.45;">App hiện chạy dạng tĩnh trên GitHub Pages (không có máy chủ riêng). Hãy vào <strong>Đồng bộ Cloud (Supabase)</strong> điền URL &amp; Anon Key miễn phí để bật Đăng nhập &amp; đồng bộ tức thì giữa nhiều người!</div>
                </div>
              ` : current ? `
                <div class="card" style="background:var(--bg-surface-muted);text-align:center;">
                  <div style="font-size:2rem;">✅</div>
                  <div class="fw-800 mt-1">${U.escapeHTML(current.user?.email || "Đã đăng nhập")}</div>
                  <div class="fs-xs text-muted mt-1">Đang đăng nhập Supabase Auth · ID: <code>${U.escapeHTML(String(current.user?.id || "").slice(0, 8))}</code></div>
                  <div class="fs-xs mt-2" style="color:var(--color-primary-700);line-height:1.4;">Vào mục <strong>Thành viên</strong> và bấm <strong>“🔗 Liên kết là tôi”</strong> trên đúng tên của bạn để tự xác nhận khi nhận tiền. Mỗi tài khoản chỉ liên kết 1 thành viên / nhóm.</div>
                </div>
                <button type="button" class="btn btn-danger-soft w-full" id="auth-logout-btn">Đăng xuất</button>
              ` : `
                <div class="stack-sm" style="gap:7px;">
                  <button type="button" class="btn btn-secondary w-full" data-oauth="google" style="justify-content:center;gap:8px;font-weight:700;">🔵 Đăng nhập với Google</button>
                  <button type="button" class="btn btn-secondary w-full" data-oauth="apple" style="justify-content:center;gap:8px;font-weight:700;"> Đăng nhập với Apple</button>
                  <div class="row" style="gap:6px;">
                    <button type="button" class="btn btn-sm btn-soft flex-1" data-oauth="github">GitHub</button>
                    <button type="button" class="btn btn-sm btn-soft flex-1" data-oauth="facebook">Facebook</button>
                  </div>
                </div>
                <div class="fs-xs text-muted" style="text-align:center;">— hoặc dùng Email / Mật khẩu —</div>
                <div class="segmented w-full">
                  <button type="button" id="auth-tab-login" class="${mode === "login" ? "active" : ""}" style="flex:1;">Đăng nhập</button>
                  <button type="button" id="auth-tab-signup" class="${mode === "signup" ? "active" : ""}" style="flex:1;">Đăng ký</button>
                </div>
                <div class="form-group">
                  <label class="form-label">Email</label>
                  <input class="input" id="auth-email" type="email" placeholder="ban@example.com" />
                </div>
                <div class="form-group">
                  <label class="form-label">Mật khẩu</label>
                  <input class="input" id="auth-pass" type="password" placeholder="Tối thiểu 6 ký tự" />
                </div>
                <div id="auth-msg" class="fs-xs" style="display:none;"></div>
                <button type="button" class="btn btn-primary w-full" id="auth-submit-btn">${mode === "login" ? "Đăng nhập" : "Tạo tài khoản"}</button>
                <div class="fs-xs text-muted" style="line-height:1.4;">Email/Mật khẩu dùng được ngay. Các nút <strong>Google / Apple / GitHub / Facebook</strong> cần bật Provider tương ứng trong Supabase Dashboard → Authentication → Providers.</div>
              `}
            </div>
            <div class="modal-foot">
              <button type="button" class="btn btn-secondary" id="auth-close-2">Đóng</button>
            </div>
          </div>
        </div>
      `;
      document.body.style.overflow = "hidden";
      document.getElementById("auth-modal-backdrop")?.addEventListener("click", (e) => {
        if (e.target.id === "auth-modal-backdrop") close();
      });
      document.getElementById("auth-close")?.addEventListener("click", close);
      document.getElementById("auth-close-2")?.addEventListener("click", close);
      document.getElementById("auth-tab-login")?.addEventListener("click", () => { mode = "login"; draw(); });
      document.getElementById("auth-tab-signup")?.addEventListener("click", () => { mode = "signup"; draw(); });
      root.querySelectorAll("[data-oauth]").forEach((btn) => {
        btn.onclick = () => signInWithOAuth(btn.dataset.oauth);
      });
      document.getElementById("auth-logout-btn")?.addEventListener("click", () => {
        signOut();
        window.BillApp?.toast?.("Đã đăng xuất.");
        if (onAuthChange) onAuthChange(null);
        draw();
      });
      document.getElementById("auth-submit-btn")?.addEventListener("click", async () => {
        const email = document.getElementById("auth-email")?.value.trim() || "";
        const pass = document.getElementById("auth-pass")?.value || "";
        const msg = document.getElementById("auth-msg");
        if (!email || pass.length < 6) {
          if (msg) { msg.style.display = "block"; msg.className = "fs-xs text-neg fw-700"; msg.textContent = "Nhập email hợp lệ và mật khẩu tối thiểu 6 ký tự."; }
          return;
        }
        try {
          const data = mode === "login" ? await signIn(email, pass) : await signUp(email, pass);
          window.BillApp?.toast?.(mode === "login" ? "Đăng nhập thành công ✓" : "Đăng ký thành công! Kiểm tra email xác nhận nếu Supabase yêu cầu.");
          if (onAuthChange) onAuthChange(loadSession());
          draw();
          if (data?.access_token) close();
        } catch (err) {
          if (msg) { msg.style.display = "block"; msg.className = "fs-xs text-neg fw-700"; msg.textContent = err?.message || "Lỗi đăng nhập."; }
        }
      });
    }

    draw();
  }

  const VAPID_PUBLIC_KEY = "BJIOBcwW0VIFkMyDcTnxqkotPom2oMXPfToRCyUYzQqbgVPK4AGsKB10ScfTj2HAgF13wHzlj-anR5KXXuTt22o";

  function _urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = atob(base64);
    const out = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) out[i] = rawData.charCodeAt(i);
    return out;
  }

  let _swRegPromise = null;
  function registerServiceWorker() {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return Promise.resolve(null);
    }
    if (!_swRegPromise) {
      _swRegPromise = navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => null);
    }
    return _swRegPromise;
  }

  async function subscribePushForRoom(roomCode, memberName = "") {
    const cfg = loadConfig();
    const clean = normalizeRoomCode(roomCode);
    if (!isConfigured() || clean.length < 4) return null;
    if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") {
      return null;
    }
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
    try {
      await registerServiceWorker();
      const reg = await navigator.serviceWorker.ready;
      if (!reg || !reg.pushManager) return null;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: _urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
        });
      }
      const json = sub.toJSON();
      const endpoint = json.endpoint || "";
      const p256dh = json.keys?.p256dh || "";
      const auth = json.keys?.auth || "";
      if (!endpoint || !p256dh || !auth) return null;

      const res = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/register_push_sub`, {
        method: "POST",
        headers: headers(cfg),
        body: JSON.stringify({
          p_room_code: clean,
          p_endpoint: endpoint,
          p_p256dh: p256dh,
          p_auth: auth,
          p_member_name: String(memberName || "").slice(0, 60),
          p_user_agent: String(navigator.userAgent || "").slice(0, 180),
        }),
      });
      if (!res.ok) {
        console.warn("register_push_sub failed:", res.status, await res.text().catch(() => ""));
        return null;
      }
      return endpoint;
    } catch (err) {
      console.warn("subscribePushForRoom error:", err);
      return null;
    }
  }

  async function sendRoomPush({ roomCode, title, body, url, tag }) {
    const cfg = loadConfig();
    const clean = normalizeRoomCode(roomCode);
    if (!isConfigured() || clean.length < 4) return;
    try {
      let excludeEndpoint = "";
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager?.getSubscription();
        excludeEndpoint = sub?.endpoint || "";
      }
      await fetch(`${cfg.supabaseUrl}/functions/v1/send-push`, {
        method: "POST",
        headers: headers(cfg),
        body: JSON.stringify({
          roomCode: clean,
          title,
          body,
          url: url || buildRoomShareUrl(clean) + "#debts",
          tag,
          excludeEndpoint,
        }),
      });
    } catch (err) {
      console.warn("sendRoomPush error:", err);
    }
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
    loadSession,
    signUp,
    signIn,
    signInWithOAuth,
    consumeOAuthHash,
    signOut,
    getCurrentUser,
    maskEmail,
    isMemberMine,
    isMemberBound,
    getBoundMemberInGroup,
    canBindMember,
    bindMemberToUser,
    unbindMember,
    canConfirmReceipt,
    startRoomAutoPull,
    stopRoomAutoPull,
    openAuthModal,
    buildRoomShareUrl,
    registerServiceWorker,
    subscribePushForRoom,
    sendRoomPush,
  };
})();
