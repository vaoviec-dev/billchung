# 🧾 BillChung — Ứng dụng Chia Bill & Quản lý Chi tiêu Hội nhóm

**BillChung** là ứng dụng web nhẹ (thuần HTML/CSS/JS, không cần Node.js hay backend) giúp các nhóm bạn, đồng nghiệp, CLB thể thao hoặc gia đình **ghi chép chi tiêu chung, chia tiền chính xác đến từng đồng, tối ưu công nợ chéo và thanh toán nhanh bằng mã VietQR** — hoạt động ngay trên trình duyệt và lưu trữ **100% cục bộ** trên thiết bị của bạn.

---

## 🎯 Vấn đề thực tế & Cách BillChung giải quyết

Khi đi du lịch (Đà Lạt, Phú Quốc...), ăn nhậu cuối tuần hay duy trì CLB thể thao định kỳ, nhóm thường gặp các rắc rối:

| Nỗi đau thường gặp | Cách BillChung giải quyết triệt để |
| :--- | :--- |
| Chia bill lẻ tiền (100.000đ / 3, bill có VAT 8% + giảm giá) bị lệch vài đồng | Thuật toán **Largest Remainder** bảo toàn tổng nguyên VND — **không bao giờ lệch 1 đồng** |
| Người ăn chay/lái xe không uống bia nhưng vẫn bị chia đều | Chế độ **Chia theo món (Itemized)** tự phân bổ VAT, phí phục vụ, tip và giảm giá theo tỷ lệ món của từng người |
| Một hóa đơn có 2 người cùng ứng tiền (hoặc trừ một phần từ quỹ nhóm) | Hỗ trợ **Đa người trả (Multi-payer)** và **Quỹ chung nhóm (`__fund__`)** |
| Cả nhóm nợ chằng chịt A→B, B→C, C→A gây chuyển khoản lắt nhắt | Thuật toán **Minimum Cash Flow** rút gọn tối đa số lượt chuyển khoản (luôn `≤ N - 1` giao dịch) |
| Phải gõ tay STK, số tiền và nội dung chuyển khoản từng người | Tích hợp sẵn **17 ngân hàng Việt Nam** & tự động tạo **mã VietQR** quét đúng số tiền + nội dung |
| Mất công soạn tin nhắn tổng kết gửi nhóm Zalo/Messenger | **1 click tạo & copy báo cáo Zalo** kèm cân đối từng người và STK nhận tiền |

---

## ✨ Danh sách tính năng đầy đủ

- **5 chế độ chia tiền linh hoạt**:
  - `equal` — **Chia đều** (tự chọn/bỏ chọn người tham gia).
  - `itemized` — **Theo món** (tích từng người cho từng món; VAT, tip, phí phục vụ & voucher tự phân bổ theo tỷ lệ).
  - `exact` — **Theo số tiền cụ thể** (kiểm tra khớp tổng hóa đơn).
  - `percent` — **Theo phần trăm (%)** (kiểm tra đủ 100%).
  - `shares` — **Theo suất/hệ số** (VD: cặp đôi `2`, người lớn `1`, trẻ em `0.5`).
- **Đa người trả (Multi-payer)**: Ghi nhận nhiều thành viên (hoặc kết hợp thành viên + quỹ chung) cùng thanh toán một hóa đơn.
- **Quỹ chung nhóm (`__fund__`)**: Bật/tắt quỹ cho từng chuyến đi, theo dõi mức đóng dự kiến/người, khoản đóng thực tế, tiền chi từ quỹ và tự cân đối hoàn tiền dư / chia bù thiếu cuối chuyến.
- **Rút gọn nợ chéo & So sánh trực tiếp**: Chuyển đổi qua lại giữa chế độ **Tối ưu (Minimum Cash Flow)** và **Trực tiếp (theo cặp)**.
- **Thanh toán & VietQR động**: Hỗ trợ 17 ngân hàng Việt Nam (MB, VCB, TCB, ACB, TPB, VPB, BIDV, ICB, STB, VIB, OCB, HDB, MSB, SHB, VBA, EIB, TIMO), tạo QR theo `img.vietqr.io` kèm nút copy nhanh STK, số tiền và nội dung; có fallback thân thiện khi ngoại tuyến.
- **Dán hóa đơn nhanh (Smart Paste)**: Dán nhiều dòng món dạng `Lẩu hải sản 450k`, `Trà đá 30k` để tách món tự động.
- **Đa tiền tệ & quy đổi tỷ giá**: Hỗ trợ `VND`, `USD`, `THB`, `JPY`, `KRW`, `EUR` với tỷ giá mặc định có thể tùy chỉnh theo từng hóa đơn.
- **Đính kèm ảnh hóa đơn**: Tự động nén ảnh JPEG bằng `<canvas>` (tối đa rộng 900px, chất lượng 0.72) để tiết kiệm dung lượng `localStorage` và xem lại toàn màn hình.
- **Biểu đồ SVG thuần (Zero CDN / Offline Ready)**:
  - Biểu đồ **Donut** — Cơ cấu chi tiêu theo 8 danh mục (Ăn uống, Đồ uống/Nhậu, Vui chơi, Lưu trú, Di chuyển, Thể thao, Mua sắm, Khác).
  - Biểu đồ **Cột ngang đôi** — Đã ứng trả vs. Phần tiêu thực tế của từng thành viên.
  - Biểu đồ **Cột theo ngày** — Xu hướng chi tiêu 10 ngày gần nhất.
- **Báo cáo Zalo, Xuất dữ liệu & Chia sẻ**:
  - **Zalo Summary**: Tạo nội dung tổng kết định dạng gọn đẹp, hỗ trợ cả chế độ *Tối ưu* và *Trực tiếp*.
  - **Xuất CSV / Excel**: Tự thêm UTF-8 BOM để mở tiếng Việt chuẩn font trên Microsoft Excel.
  - **In / Xuất PDF**: Stylesheet in chuyên biệt (`css/print.css`), khổ A4 sạch sẽ, tự ẩn thanh điều hướng và nút thao tác.
  - **Sao lưu / Phục hồi JSON**: Lưu trữ, di chuyển dữ liệu giữa các thiết bị.
  - **Link chia sẻ không cần máy chủ**: Mã hóa toàn bộ nhóm (đã loại bỏ ảnh base64 để gọn URL) vào hash `#share=...`.
- **Chia nhanh (Quick Split)**: Tách nhanh 1 hóa đơn lẻ không cần tạo nhóm đầy đủ.
- **Giao diện Light / Dark Mode**: Chuyển đổi mượt mà qua CSS Design Tokens (`[data-theme="dark"]`).
- **PWA Ready**: Có `manifest.json` và `icon.svg` dạng vector, hỗ trợ thêm vào màn hình chính điện thoại như ứng dụng độc lập.
- **Ngăn xếp Hoàn tác (Undo Stack)**: Lưu tối đa 15 snapshot trạng thái gần nhất trong phiên làm việc.
- **Dữ liệu mẫu thực tế**: Khởi tạo sẵn 3 nhóm tiếng Việt minh họa (*Đà Lạt 3N2Đ*, *Hội Nhậu Thứ 6*, *CLB Cầu Lông Tuần*).

### 📱 Phiên bản Mobile App chuyên biệt (`mobile.html`)
Truy cập trực tiếp qua `mobile.html` (hoặc bấm nút **📱 Bản Mobile** trên thanh tiêu đề bản Desktop):
- **Onboarding 3 bước** hướng dẫn nhanh cho người dùng mới.
- **Bottom Sheets** thay cho modal truyền thống để thao tác dễ dàng bằng một tay.
- **Điều hướng vùng ngón cái (Thumb-zone navigation)** với thanh tab 5 nút và nút `＋` nổi ở giữa (có khung mô phỏng điện thoại khi xem trên Desktop và tự động toàn màn hình trên điện thoại).
- **Đồng bộ thời gian thực qua `localStorage`** (`billchung_state_v1`) — mọi dữ liệu nhóm, hóa đơn, thanh toán và giao diện Sáng/Tối đều dùng chung trực tiếp với `index.html`.

### ⚡ Cải tiến UX thực tế
- **Chip cộng tiền nhanh**: `+50k`, `+100k`, `+200k`, `+500k`, `+1tr`, `×1.000` và nút `Xóa` ngay trong form nhập hóa đơn.
- **Nhập tiền viết tắt tiếng Việt**: Hỗ trợ gõ nhanh dạng `450k`, `1.5tr`, `1tr2`, `2m`...
- **Tự tách phần vượt quỹ (Auto-split fund overflow)**: 1 click tách hóa đơn thành phần chi từ quỹ chung + phần thủ quỹ ứng bù khi quỹ không đủ.
- **Gợi ý tên hóa đơn nhanh (Quick bill title presets)**: Điền nhanh tên hóa đơn phổ biến ngay trên form.
- **Chi tiết hóa đơn mở rộng tại chỗ (Inline expense breakdown)**: Bung ngay ai trả, ai chịu và từng món ngay trong danh sách mà không cần mở modal.
- **Nhắc nợ Zalo 1-1 tinh tế 3 giọng điệu**: Chuyển nhanh giữa *Vui vẻ*, *Lịch sự* và *Ngắn gọn* trước khi copy gửi.
- **Tùy chọn làm tròn 1.000đ**: Gạt bật/tắt để làm tròn số tiền chuyển khoản gọn gàng khi tất toán.
- **Banner cảnh báo thiếu STK ngân hàng**: Nhắc ngay thành viên chưa có thông tin ngân hàng khi tạo mã VietQR.

---

## 📁 Cấu trúc thư mục dự án

```text
chia-bill-nhom/
├── index.html              # Trang ứng dụng chính bản Desktop/Responsive (SPA shell)
├── mobile.html             # Phiên bản Mobile App chuyên biệt (onboarding, bottom sheets, thumb-zone)
├── design-system.html      # File trưng bày Design System & Component (chuẩn Figma)
├── manifest.json           # Cấu hình PWA (cài lên màn hình chính)
├── icon.svg                # Biểu tượng vector của BillChung
├── README.md               # Tài liệu dự án & hướng dẫn sử dụng
├── css/
│   ├── tokens.css          # Design Tokens: màu, font, spacing, radius, shadow (Light/Dark)
│   ├── styles.css          # Toàn bộ style giao diện chính & responsive
│   ├── mobile.css          # Style chuyên biệt cho bản Mobile App (.phone-shell, bottom sheet, tabbar)
│   └── print.css           # Stylesheet tối ưu khi In / Xuất PDF khổ A4
└── js/
    ├── utils.js            # Định dạng tiền/ngày, ngân hàng, VietQR, Smart Paste, CSV, Share link, nén ảnh
    ├── calc.js             # Engine tính toán: Largest Remainder, 5 mode chia, quỹ nhóm, rút gọn nợ
    ├── store.js            # Quản lý state, lưu localStorage, Undo stack & dữ liệu mẫu
    ├── charts.js           # Biểu đồ SVG thuần không phụ thuộc thư viện ngoài
    ├── ui-modals.js        # Các modal: Hóa đơn, Thanh toán/VietQR, Nhóm, Thành viên, Quỹ, Chia sẻ, Ảnh bill
    ├── app.js              # Điều phối giao diện chính, sự kiện & định tuyến view/tab
    └── mobile.js           # Logic điều phối cho phiên bản Mobile App
```

---

## 🚀 Cách mở & chạy (Không cần Node.js)

Dự án hoàn toàn dùng HTML/CSS/JavaScript thuần — **không cần `npm install` hay bước build nào**.

### Cách 1: VS Code Live Server (Khuyên dùng)
1. Mở thư mục `chia-bill-nhom/` bằng **Visual Studio Code**.
2. Cài extension **Live Server** (của Ritwick Dey) nếu chưa có.
3. Chuột phải vào `index.html` → chọn **Open with Live Server**.
4. Trình duyệt sẽ mở tại địa chỉ `http://127.0.0.1:5500/index.html` (đảm bảo đầy đủ tính năng Share link, Clipboard API và PWA).

### Cách 2: Mở trực tiếp `index.html`
- Nhấp đúp vào file `index.html` để mở thẳng bằng Chrome, Edge, Safari hoặc Firefox.
- *Lưu ý*: Khi mở qua giao thức `file://`, một số trình duyệt có thể hạn chế Clipboard API, PWA hoặc `location.origin` khi tạo link chia sẻ. Dùng **Live Server** (hoặc `python3 -m http.server 8080`) sẽ cho trải nghiệm đầy đủ nhất.

### Cách 3: Dùng Python có sẵn (macOS/Linux)
```bash
cd chia-bill-nhom
python3 -m http.server 8080
```
Sau đó truy cập `http://localhost:8080`.

---

## 🧮 Thuật toán lõi (`js/calc.js`)

### 1. Largest Remainder Method (`allocateInteger`)
Đảm bảo tổng số tiền nguyên VND sau khi chia theo bất kỳ tỷ lệ nào **luôn bằng đúng 100% tổng hóa đơn**, không bao giờ rơi hay dôi 1 đồng:
1. Tính giá trị thực cho từng người: $\text{raw}_i = \text{total} \times \frac{w_i}{\sum w}$.
2. Lấy phần nguyên $\text{floor}_i = \lfloor \text{raw}_i \rfloor$ và phần dư $r_i = \text{raw}_i - \text{floor}_i$.
3. Tính số đồng còn thiếu: $R = \text{total} - \sum \text{floor}_i$.
4. Sắp xếp giảm dần theo phần dư $r_i$ (nếu bằng nhau thì ưu tiên chỉ số đứng trước để kết quả ổn định/deterministic) và cộng thêm `+1đ` cho $R$ người đầu tiên.

### 2. Rút gọn công nợ chéo — Minimum Cash Flow Greedy (`simplifyDebts`)
Từ số dư ròng của mỗi thành viên ($\text{balance}_i = \text{đã ứng} - \text{phần phải chịu} + \text{điều chỉnh quỹ/thanh toán}$):
1. Tách thành 2 danh sách: **Chủ nợ** (`balance > 0`) và **Con nợ** (`balance < 0`).
2. Sắp xếp cả 2 danh sách **giảm dần theo số tiền**.
3. Ghép con nợ lớn nhất với chủ nợ lớn nhất, chuyển số tiền $\min(\text{nợ}, \text{phải thu})$, rồi cập nhật lại số dư đến khi cả hai danh sách về `0`.

**Tính chất đảm bảo**:
- Luôn bảo toàn tổng tiền: $\sum \text{balances} = 0$.
- Mọi giao dịch đều có số tiền dương (`amount > 0`).
- Dòng tiền ròng (nhận − trả) của từng người khớp tuyệt đối với số dư ban đầu.
- Số lượt chuyển khoản tối đa luôn là `N - 1` (với `N` là số người có số dư khác `0`).

> **Ghi chú kỹ thuật cho các bill có Quỹ chung (`__fund__`)**: Trong phiên bản hiện tại, phần đối soát quỹ chỉ chạy khi `fundEnabled` được bật **và** `fundTotalIn > 0`. Bạn nên ghi nhận khoản đóng quỹ trước khi thêm hóa đơn chi từ quỹ chung để số dư phân bổ chính xác theo từng thành viên.

---

## 🎨 Thiết kế Figma & Hướng dẫn sử dụng `design-system.html`

- **File thiết kế Figma trực tiếp (editable)**: https://www.figma.com/design/30FxkHUXYpoGNK24NtLRWR

File `css/tokens.css` là **Single Source of Truth** cho toàn bộ hệ thống giao diện của BillChung (bảng màu teal fintech `#0f766e`, hệ spacing 4px, typography *Be Vietnam Pro*, border-radius, elevation và chế độ Light/Dark).

Để tham chiếu hoặc dựng lại giao diện trên **Figma**:
1. Mở `design-system.html` bằng Live Server (hoặc trình duyệt).
2. Sử dụng trang này để xem trực tiếp toàn bộ Color Palette, Typography Scale, Buttons, Badges, Inputs, Cards, Debt Rows, Modals và so sánh Light/Dark.
3. **Đưa vào Figma nhanh nhất**:
   - **Cách A (Khuyên dùng — giữ layout & style)**: Cài plugin **html.to.design** (hoặc **Builder.io**) trong Figma → nhập URL `http://127.0.0.1:5500/design-system.html` (chạy qua Live Server) hoặc tải file HTML lên plugin để import thành Auto Layout frames chỉnh sửa được.
   - **Cách B (Đồng bộ Token)**: Chuyển các biến trong `css/tokens.css` thành **Figma Variables** (2 mode: `Light` và `Dark`) để thiết kế khớp 1:1 với code.

---

## ⌨️ Phím tắt & thao tác tiện lợi

| Phím tắt | Tác dụng |
| :--- | :--- |
| `Esc` | Đóng hộp thoại (Modal) đang mở |
| `Cmd / Ctrl + P` | Mở hộp thoại In / Xuất báo cáo PDF khổ A4 |
| `Cmd / Ctrl + F` | Tìm nhanh trong danh sách hoặc báo cáo |
| `Tab` / `Shift + Tab` | Di chuyển nhanh giữa các ô nhập liệu trong form hóa đơn |

> *Mẹo*: Khi nhập tiền trong ô hóa đơn tiếng Việt, bạn có thể gõ nhanh dạng **`450k`**, **`1.5tr`**, **`1tr2`**, **`2m`**, hoặc **`120.000đ`**. Với ô *Dán hóa đơn nhanh*, hãy dùng **dấu chấm phẩy (`;`) hoặc xuống dòng** để tách món (tránh dùng dấu phẩy trong số tiền như `1,5tr` hay `250,000đ` vì bộ tách hiện nhận `,` làm dấu phân cách dòng).

---

## 🔒 Bảo mật & quyền riêng tư dữ liệu

- **Lưu trữ 100% cục bộ trên trình duyệt (`localStorage`)**: Key `billchung_state_v1` — dữ liệu nhóm, thành viên, hóa đơn và ảnh bill **không bao giờ được gửi lên bất kỳ máy chủ nào của BillChung**.
- **Lưu ý khi dùng dịch vụ tạo ảnh VietQR**: Khi bạn mở hộp thoại thanh toán bằng VietQR, trình duyệt sẽ tải ảnh QR trực tiếp từ `https://img.vietqr.io` với các tham số *mã ngân hàng, STK, tên chủ TK, số tiền và nội dung chuyển khoản*. Nếu chọn phương thức *Tiền mặt* hoặc đang ngoại tuyến, không có request nào được gửi đi.
- **Lưu ý khi tạo Link chia sẻ (`#share=...`)**: Toàn bộ dữ liệu nhóm (không gồm ảnh hóa đơn) được mã hóa Base64 ngay trong đường dẫn URL — hãy chỉ gửi link cho thành viên trong nhóm.
- **Sao lưu định kỳ**: Xóa cache/dữ liệu trình duyệt (hoặc dùng chế độ ẩn danh) sẽ làm mất dữ liệu `localStorage`. Hãy dùng chức năng **Xuất JSON** định kỳ để sao lưu an toàn.
