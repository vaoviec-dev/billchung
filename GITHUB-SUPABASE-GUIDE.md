# Hướng dẫn đưa BillChung lên GitHub Pages & Bật Đồng bộ Cloud (Supabase)

## 1. Đưa lên GitHub Pages (Miễn phí, có link HTTPS dùng ngay)

Thư mục `chia-bill-nhom/` đã được khởi tạo Git sẵn (branch `main`), kèm `.nojekyll` và `.gitignore`.

1. Tạo một repository mới trên [github.com/new](https://github.com/new) (ví dụ: `billchung`, để **Public** để bật GitHub Pages miễn phí).
2. Mở Terminal tại thư mục `chia-bill-nhom` và chạy:
   ```bash
   git remote add origin https://github.com/<TEN-GITHUB-CUA-BAN>/billchung.git
   git push -u origin main
   ```
3. Trên GitHub → **Settings → Pages → Build and deployment**:
   - **Source:** Deploy from a branch
   - **Branch:** `main` · Folder: `/ (root)` → **Save**.
4. Chờ 30–60 giây, bạn sẽ nhận được:
   - Bản Desktop: `https://<TEN-GITHUB-CUA-BAN>.github.io/billchung/`
   - Bản Mobile: `https://<TEN-GITHUB-CUA-BAN>.github.io/billchung/mobile.html`
   - UI Kit: `https://<TEN-GITHUB-CUA-BAN>.github.io/billchung/design-system.html`

---

## 2. Bật Đồng bộ Cloud & Lưu Lịch sử Vĩnh viễn bằng Supabase (Miễn phí)

1. Tạo project miễn phí tại [supabase.com](https://supabase.com).
2. Vào **SQL Editor → New Query** → dán toàn bộ nội dung file [`supabase/schema.sql`](supabase/schema.sql) → bấm **Run**.
3. Vào **Project Settings → API** và sao chép:
   - **Project URL** (dạng `https://xxxx.supabase.co`)
   - **anon public key** (bắt đầu bằng `eyJ...`)
4. Mở BillChung → bấm **☁️ Cloud / Đồng bộ** (hoặc trong **Cài đặt**) → dán URL & Anon Key → **Lưu cấu hình**.
   - *(Tuỳ chọn cho nhóm dùng chung không cần dán tay:)* dán sẵn 2 giá trị đó vào `DEFAULT_CONFIG` ở đầu file `js/cloud.js` trước khi `git push`! *(Anon key là public key dùng ở client khi đã bật RLS.)*
5. Bấm **Tạo phòng & Lưu Cloud** để nhận mã phòng (VD: `DALAT-4829`) và **Link mời** gửi thẳng vào Zalo — mọi người mở lên đều thấy dữ liệu mới nhất, và mọi bản lưu đều giữ lịch sử phiên bản trong bảng `billchung_history` để khôi phục 1 chạm!
