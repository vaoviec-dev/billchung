/* ==========================================================================
   BillChung — Smart Vietnamese Receipt Scanner (Scan Bill OCR)
   - Engine 1 (Default, Free, Zero Key): Tesseract.js (vie+eng) in-browser
     with Canvas grayscale + contrast preprocessing for thermal receipts.
   - Engine 2 (Optional, High Accuracy): Gemini Interactions API (gemini-3.8-flash)
     using user's own API key stored locally in localStorage (never committed).
   - Auto-extracts: Store/Title, Date, Category, Itemized Dishes & Prices,
     VAT/Tax, Service Fee/Tip, Discount/Voucher, Printed Total.
   - Hands off directly to openExpenseModal so user ONLY picks Payer & Splitters!
   ========================================================================== */

window.BillScanner = (function () {
  const U = window.BillUtils;
  const OCR_KEY = "billchung_ocr_v1";
  const TESSERACT_CDN = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
  const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
  const GEMINI_MODEL = "gemini-3.8-flash";

  let tesseractPromise = null;

  function loadSettings() {
    try {
      const raw = localStorage.getItem(OCR_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        return {
          engine: p.engine === "gemini" ? "gemini" : "tesseract",
          geminiApiKey: String(p.geminiApiKey || "").trim(),
        };
      }
    } catch {}
    return { engine: "tesseract", geminiApiKey: "" };
  }

  function saveSettings(s) {
    try {
      localStorage.setItem(OCR_KEY, JSON.stringify(s));
    } catch {}
  }

  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (tesseractPromise) return tesseractPromise;
    tesseractPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = TESSERACT_CDN;
      script.async = true;
      script.onload = () => {
        if (window.Tesseract) resolve(window.Tesseract);
        else reject(new Error("Không nạp được thư viện Tesseract.js."));
      };
      script.onerror = () => {
        tesseractPromise = null;
        reject(new Error("Không tải được bộ quét OCR (kiểm tra kết nối mạng)."));
      };
      document.head.appendChild(script);
    });
    return tesseractPromise;
  }

  /**
   * Preprocess image for sharper thermal-receipt OCR (upscale small photos,
   * grayscale + linear contrast boost). Returns dataURL (JPEG).
   */
  function preprocessForOCR(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          // Cap BOTH dimensions so tall vertical phone receipts never blow WebKit canvas memory
          const maxDim = 1500;
          const minDim = 900;
          const longest = Math.max(img.width, img.height) || 1;
          let scale = 1;
          if (longest > maxDim) scale = maxDim / longest;
          else if (longest < minDim) scale = minDim / longest;

          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const d = imgData.data;
          // Build luminance histogram for gentle auto-leveling (preserves thin Vietnamese diacritics)
          const hist = new Uint32Array(256);
          const totalPx = canvas.width * canvas.height;
          for (let i = 0; i < d.length; i += 4) {
            const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
            d[i] = lum;
            hist[lum]++;
          }
          let lo = 0, hi = 255, acc = 0;
          const loCut = totalPx * 0.02, hiCut = totalPx * 0.92;
          for (let v = 0; v < 256; v++) {
            acc += hist[v];
            if (acc <= loCut) lo = v;
            if (acc <= hiCut) hi = v;
          }
          const span = Math.max(40, hi - lo);
          for (let i = 0; i < d.length; i += 4) {
            let v = ((d[i] - lo) * 255) / span;
            v = v < 0 ? 0 : v > 255 ? 255 : v;
            // Subtle gamma darken so faint thermal strokes stay crisp without clipping
            v = Math.pow(v / 255, 1.15) * 255;
            d[i] = d[i + 1] = d[i + 2] = v;
          }
          ctx.putImageData(imgData, 0, 0);
          resolve(canvas.toDataURL("image/jpeg", 0.92));
        } catch {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  /**
   * Parse Vietnamese money token at the end of a receipt line.
   * Handles: 650.000, 1,250,000, 450000, 450k, 1.5tr, 65.000đ
   * Rejects non-price numbers like times (1322, 1451), dates/IDs (1708207).
   */
  function parseReceiptMoney(token) {
    const raw = String(token || "").trim().toLowerCase().replace(/\s*(?:đ|vnd|d)$/i, "");
    if (!raw) return 0;
    if (/(tr|trieu|m|k|nghin|ngan)$/.test(raw)) return U.parseAmount(raw);
    const digits = raw.replace(/[^\d]/g, "");
    const num = digits ? parseInt(digits, 10) : 0;
    // Real Vietnamese receipt prices are >= 1,000đ, <= 50,000,000đ, and divisible by 100
    // (filters out OCR'd timestamps like 1322 / 1451 and receipt IDs like 1708207)
    if (num < 1000 || num > 50_000_000) return 0;
    if (num % 100 !== 0) return 0;
    return num;
  }

  function guessCategory(text) {
    const norm = U.removeDiacritics(String(text || "")).toLowerCase();
    if (/\b(bia|beer|tiger|heineken|saigon|ruou|soju|cocktail|cafe|ca phe|coffee|highlands|phuc long|tra sua|sinh to|nuoc ep|quan nhau|pub|bar|club)\b/.test(norm)) {
      return "drink";
    }
    if (/\b(karaoke|bida|billiards|cinema|cgv|lotte cinema|rap|ve vao cong|khu vui choi|bowling|escape|game)\b/.test(norm)) {
      return "fun";
    }
    if (/\b(khach san|hotel|homestay|resort|villa|airbnb|phong nghi|booking|luu tru)\b/.test(norm)) {
      return "stay";
    }
    if (/\b(grab|taxi|be |xanh sm|ve xe|limousine|may bay|xang|petrolimex|cao toc|gui xe|thu phi)\b/.test(norm)) {
      return "transport";
    }
    if (/\b(cau long|bong da|san co|tennis|pickleball|gym|boi|ong cau)\b/.test(norm)) {
      return "sport";
    }
    if (/\b(winmart|coopmart|bach hoa|circle k|gs25|familymart|7-eleven|shopee|sieu thi|tap hoa)\b/.test(norm)) {
      return "shop";
    }
    if (/\b(lau|nuong|bbq|pho|bun|com|banh|hai san|sushi|pizza|ga ran|kfc|mcdonald|nha hang|quan an|buffet|thit|bo|ca |tom|muc|rau)\b/.test(norm)) {
      return "food";
    }
    return "food";
  }

  function extractDate(text) {
    const s = String(text || "");
    // YYYY-MM-DD
    let m = s.match(/\b(20\d{2})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/);
    if (m) {
      const mo = Number(m[2]), dy = Number(m[3]);
      if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
        return `${m[1]}-${String(mo).padStart(2, "0")}-${String(dy).padStart(2, "0")}`;
      }
    }
    // DD/MM/YYYY or DD-MM-YY
    m = s.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](20\d{2}|\d{2})\b/);
    if (m) {
      const dy = Number(m[1]), mo = Number(m[2]);
      let yr = Number(m[3]);
      if (yr < 100) yr += 2000;
      if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31 && yr >= 2020 && yr <= 2035) {
        return `${yr}-${String(mo).padStart(2, "0")}-${String(dy).padStart(2, "0")}`;
      }
    }
    return U.todayISO();
  }

  /**
   * Strict Vietnamese receipt text parser.
   * ONLY extracts: title (tên quán), items [{ id, name, qty, amount }], printedTotal (tổng tiền bill).
   * Intentionally discards date, address, phone, cashier, table, tax/VAT, discounts, notes & raw text.
   */
  function parseReceiptText(rawText) {
    const lines = String(rawText || "")
      .split(/\r?\n/)
      .map((l) => l.replace(/\t+/g, " ").replace(/\s{2,}/g, " ").trim())
      .filter((l) => l.length >= 2);

    const NOISE_RE = /(hoa don|phieu tinh tien|phieu thanh toan|bien lai|receipt|invoice|ban\s*:|so ban|thu ngan|cashier|nhan vien|khach hang|dien thoai|hotline|sdt|tel|mst|ma so thue|dia chi|address|wifi|pass|mat khau|cam on|hen gap lai|thank you|quy khach|gio vao|gio ra|so phieu|ma hd|in luc|website|facebook|zalo|ngan hang|stk|vietqr|chuyen khoan|so luong|don gia|thanh tien|ten hang|mat hang|dvt|ngay\s*:|date\s*:)/i;
    const SKIP_LINE_RE = /^(tam tinh|cong tien hang|tien hang|tong tien hang|sub\s*total|subtotal|tong mon|cong|vat|gtgt|thue|tax|phi phuc vu|service|tip|phu thu|phi ship|giao hang|delivery|giam gia|chiet khau|khuyen mai|voucher|coupon|discount|km)\b/i;
    const TOTAL_RE = /\b(tong cong|tong thanh toan|tong tien|thanh toan|phai thanh toan|khach phai tra|can thanh toan|grand total|total)\b/i;
    const TENDER_RE = /\b(tien khach dua|khach dua|tien mat|tien thua|tra lai|change|cash|chuyen khoan|the|card)\b/i;

    // Matches a single Vietnamese price token (NEVER greedily merges adjacent columns!)
    const singleMoneyRe = /[-−]?(?:\d{1,3}(?:[.,]\d{3})+|\d{4,}|\d{1,3}(?:[.,]\d{1,2})?\s*(?:k|tr|trieu|m))(?:\s*(?:đ|vnd|d))?(?=\s*[*#.:|,;]*$|\s)/gi;

    function extractAllPrices(str) {
      const cleaned = str.replace(/(?<![.,\d])(\d{1,3})\s+(\d{3})(?![.,\d])/g, "$1.$2");
      const found = [];
      let m;
      singleMoneyRe.lastIndex = 0;
      while ((m = singleMoneyRe.exec(cleaned)) !== null) {
        const val = parseReceiptMoney(m[0].replace(/^[-−]/, ""));
        if (val > 0) found.push({ val, index: m.index, raw: m[0] });
      }
      return { found, cleaned };
    }

    function extractQtyAndName(rawName) {
      let name = String(rawName || "")
        .replace(/^[=~§|#*_•\-–—+:.,;!?\s]+/, "")
        .replace(/[\s=~§|#*_•\-–—+:.,;]+$/, "")
        .replace(/^(\d+[.)]\s+)/, "")
        .replace(/\s+\d+\s*[x×*]\s*[\d.,]+\s*$/i, "")
        .replace(/\s+[-–—:=]+\s*$/, "")
        .trim();
      let qty = 1;

      // Pattern 1: parenthesized qty e.g. "Bia Tiger Bạc (10 lon)" or "Bò Mỹ (2 phần)"
      const mParen = name.match(/\(\s*(\d{1,3})\s*(?:lon|ly|chai|phan|to|dia|cai|suat|goi|hop|dia|chen|bat|coc|x|×)?\s*\)\s*$/i);
      if (mParen) {
        qty = Math.max(1, parseInt(mParen[1], 10) || 1);
        name = name.slice(0, mParen.index).trim();
      } else {
        // Pattern 2: leading "2x Tên món" or "2 x Tên món"
        const mLead = name.match(/^(\d{1,3})\s*[x×*]\s+(.+)$/i);
        if (mLead) {
          qty = Math.max(1, parseInt(mLead[1], 10) || 1);
          name = mLead[2].trim();
        }
      }
      return { name: name.slice(0, 80), qty };
    }

    function isCleanItemName(name) {
      const s = String(name || "").trim();
      if (s.length < 2) return false;
      const letters = (s.match(/[a-zA-ZÀ-ỹ]/g) || []).length;
      const noiseSyms = (s.match(/[=~§^`\\|@#*$%<>{}[\]]/g) || []).length;
      if (letters < 3) return false;
      if (noiseSyms >= 2 || noiseSyms / s.length > 0.2) return false;
      return true;
    }

    let title = "";
    const items = [];
    let printedTotal = 0;
    let pendingName = "";
    let pendingTotal = false;

    for (const rawLine of lines) {
      const line = rawLine
        .replace(/(\d)[Oo](?=\d|[.,])/g, "$10")
        .replace(/(?<=[.,])[Oo](\d)/g, "0$1")
        .replace(/[*#.,:|;]+$/g, "")
        .trim();
      if (!line) continue;
      const norm = U.removeDiacritics(line).toLowerCase();
      const { found: prices, cleaned } = extractAllPrices(line);
      const lastPrice = prices.length ? prices[prices.length - 1] : null;
      const amt = lastPrice ? lastPrice.val : 0;

      // If previous line was "Tổng cộng" with no amount, grab it from this line
      if (pendingTotal && amt > 0) {
        printedTotal = Math.max(printedTotal, amt);
        pendingTotal = false;
        pendingName = "";
        continue;
      }

      // First clean store name near the top
      if (!title && !NOISE_RE.test(norm) && !SKIP_LINE_RE.test(norm) && !/\d{5,}/.test(line) && prices.length === 0) {
        const cleanTitle = line.replace(/^[\-*•#=+.\s]+|[\-*•#=+.\s]+$/g, "").trim();
        if (cleanTitle.length >= 3 && cleanTitle.length <= 60 && /[a-zA-ZÀ-ỹ]/.test(cleanTitle)) {
          title = cleanTitle;
          continue;
        }
      }

      if (TENDER_RE.test(norm)) { pendingName = ""; pendingTotal = false; continue; }

      if (TOTAL_RE.test(norm) && !SKIP_LINE_RE.test(norm)) {
        pendingName = "";
        if (amt > 0) printedTotal = Math.max(printedTotal, amt);
        else pendingTotal = true;
        continue;
      }

      // Strictly discard VAT, fees, discounts, subtotals, headers, dates, phone numbers, addresses, etc.
      if (SKIP_LINE_RE.test(norm) || NOISE_RE.test(norm)) {
        pendingName = ""; pendingTotal = false;
        continue;
      }

      // Case A: Numeric-only line carrying Qty / UnitPrice / LineTotal for previous item name
      if (amt > 0 && !/[a-zA-ZÀ-ỹ]{2,}/.test(line.replace(/(đ|vnd|d|k|tr|trieu|m)\b/gi, "")) && pendingName) {
        const base = extractQtyAndName(pendingName);
        if (isCleanItemName(base.name)) {
          let qty = base.qty;
          const mQty = cleaned.slice(0, lastPrice.index).match(/\b(\d{1,3})\s*(?:[x×*]|lon|ly|chai|phan|to|dia|cai|suat)?\b/i);
          if (mQty && Number(mQty[1]) >= 1 && prices.length >= 2) {
            qty = Math.max(1, parseInt(mQty[1], 10) || 1);
          }
          items.push({ id: U.uid("scan_it"), name: base.name, qty, amount: amt });
        }
        pendingName = "";
        continue;
      }

      // Case B: Item name + price(s) on the SAME line
      if (amt > 0) {
        let namePart = cleaned.slice(0, prices[0].index).trim();
        let trailQty = 0;
        // Detect trailing quantity column (e.g. "Bia Tiger  5  25.000  125.000")
        const mTrailQty = namePart.match(/\s+(\d{1,3})\s*[x×*]?\s*$/);
        if (mTrailQty && prices.length >= 2 && Number(mTrailQty[1]) >= 1) {
          trailQty = parseInt(mTrailQty[1], 10) || 1;
          namePart = namePart.slice(0, mTrailQty.index).trim();
        }
        const parsedName = extractQtyAndName(namePart);
        const qty = trailQty > 0 ? trailQty : parsedName.qty;

        if (isCleanItemName(parsedName.name)) {
          items.push({
            id: U.uid("scan_it"),
            name: parsedName.name,
            qty,
            amount: amt,
          });
          pendingName = "";
          continue;
        }
      }

      // Case C: Text-only line likely representing item name whose prices are on next line
      if (prices.length === 0 && /[a-zA-ZÀ-ỹ]{2,}/.test(line) && !/\d{5,}/.test(line) && line.length <= 50) {
        pendingName = line.replace(/^(\d+[.)]\s+)/, "").trim();
      }
    }

    const itemsSum = items.reduce((s, it) => s + it.amount, 0);
    if (items.length === 0 && printedTotal > 0) {
      items.push({
        id: U.uid("scan_it"),
        name: title || "Tổng hóa đơn",
        qty: 1,
        amount: printedTotal,
      });
    }
    if (!title && items.length > 0) {
      title = items.length === 1 ? items[0].name : `Hóa đơn ${items[0].name}`;
    }

    return {
      title: (title || "Hóa đơn").slice(0, 70),
      items,
      printedTotal: printedTotal || itemsSum,
    };
  }

  async function scanWithTesseract(dataUrl, onProgress) {
    if (onProgress) onProgress(5, "Đang tải bộ đọc tiếng Việt (lần đầu mất vài giây)...");
    const Tesseract = await loadTesseract();
    if (onProgress) onProgress(18, "Đang làm nét ảnh hóa đơn...");
    const cleanUrl = await preprocessForOCR(dataUrl);

    const logger = (m) => {
      if (m.status === "recognizing text" && onProgress) {
        onProgress(25 + Math.round((m.progress || 0) * 70), `Đang quét chữ trên hóa đơn (${Math.round((m.progress || 0) * 100)}%)...`);
      } else if (m.status && m.status.includes("loading") && onProgress) {
        onProgress(15 + Math.round((m.progress || 0) * 10), "Đang nạp dữ liệu ngôn ngữ tiếng Việt...");
      }
    };

    let worker;
    try {
      worker = await Tesseract.createWorker("vie+eng", 1, { logger });
    } catch {
      if (onProgress) onProgress(16, "Chuyển sang bộ đọc nhanh (eng)...");
      worker = await Tesseract.createWorker("eng", 1, { logger });
    }
    try {
      const { data } = await worker.recognize(cleanUrl);
      if (onProgress) onProgress(100, "Đã quét xong!");
      return parseReceiptText(data?.text || "");
    } finally {
      await worker.terminate().catch(() => {});
    }
  }

  async function scanWithGemini(dataUrl, apiKey, onProgress) {
    if (!apiKey) throw new Error("Vui lòng nhập Gemini API Key trước khi dùng chế độ AI Vision.");
    if (onProgress) onProgress(25, "Đang gửi ảnh hóa đơn tới Gemini AI...");
    const match = String(dataUrl || "").match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!match) throw new Error("Ảnh hóa đơn không hợp lệ.");
    const mimeType = match[1];
    const base64Data = match[2];

    const prompt = [
      "Hãy đọc ảnh hóa đơn tiếng Việt này và trả về DUY NHẤT một JSON hợp lệ (không markdown, không giải thích). CHỈ lấy đúng 5 thông tin sau, KHÔNG lấy bất kỳ thông tin nào khác (không ngày, không địa chỉ, không SĐT, không bàn, không thu ngân, không VAT/giảm giá riêng):",
      '{"title":"Tên quán","items":[{"name":"Tên món","qty":1,"amount":123000}],"printedTotal":0}',
      "Quy tắc: qty là số nguyên >= 1; amount là THÀNH TIỀN của dòng món đó (số nguyên VND); printedTotal là TỔNG TIỀN CUỐI CÙNG của hóa đơn. Không đưa dòng tổng cộng, tạm tính, tiền khách đưa, tiền thừa vào items.",
    ].join("\n");

    const res = await fetch(GEMINI_ENDPOINT, {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json",
        "Api-Revision": "2026-05-20",
      },
      body: JSON.stringify({
        model: GEMINI_MODEL,
        input: [
          { type: "text", text: prompt },
          { type: "image", data: base64Data, mime_type: mimeType },
        ],
      }),
    });

    if (!res.ok) {
      const errTxt = await res.text().catch(() => "");
      throw new Error(`Gemini API lỗi (${res.status}): ${errTxt.slice(0, 140)}`);
    }
    const json = await res.json();
    if (onProgress) onProgress(90, "Đang tách các món ăn...");

    // Extract text from Interactions API response (supports output_text or steps array)
    let rawOut = json.output_text || "";
    if (!rawOut && Array.isArray(json.steps)) {
      for (const st of json.steps) {
        if (st && st.type === "model_turn" && Array.isArray(st.parts)) {
          for (const p of st.parts) {
            if (p.type === "text" && p.text) rawOut += p.text;
          }
        }
      }
    }
    if (!rawOut && Array.isArray(json.outputs)) {
      for (const o of json.outputs) {
        if (o.type === "text" && o.text) rawOut += o.text;
      }
    }

    const cleaned = rawOut.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace < 0 || lastBrace < 0) {
      throw new Error("AI không trả về dữ liệu JSON hợp lệ. Hãy thử chụp rõ nét hơn.");
    }
    const parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    const items = Array.isArray(parsed.items)
      ? parsed.items
          .map((it) => ({
            id: U.uid("scan_it"),
            name: String(it.name || "Món").trim(),
            qty: Math.max(1, Math.round(Number(it.qty) || 1)),
            amount: Math.max(0, Math.round(Number(it.amount) || 0)),
          }))
          .filter((it) => it.amount > 0)
      : [];

    if (onProgress) onProgress(100, "AI đã đọc xong hóa đơn!");
    return {
      title: String(parsed.title || "Hóa đơn").trim(),
      items,
      printedTotal: Math.max(0, Math.round(Number(parsed.printedTotal) || items.reduce((s, i) => s + i.amount, 0))),
    };
  }

  const SAMPLE_RECEIPT_TEXT = `QUÁN LẨU & NƯỚNG PHỐ ĐÊM
ĐC: 124 Nguyễn Huệ, Q.1, TP.HCM
Hotline: 0901234567
Ngày: 01/01/2027 19:45
Bàn: 08   Thu ngân: Lan Anh
--------------------------------
1. Lẩu thái hải sản đặc biệt   450.000
2. Bò Mỹ nướng tảng (2 phần)   380.000
3. Mực hấp gừng                220.000
4. Bia Tiger Bạc (10 lon)      260.000
5. Nước cam ép (2 ly)           90.000
6. Khăn lạnh + Trà đá           40.000
--------------------------------
Tạm tính:                    1.440.000
VAT 8%:                        115.200
Giảm giá voucher:              100.000
TỔNG CỘNG:                   1.455.200
Cảm ơn quý khách & hẹn gặp lại!`;

  /**
   * Open the interactive Scan Bill Modal.
   * onApply(prefillExpense) hands the structured draft straight to BillModals.openExpenseModal.
   */
  function openScanModal(group, onApply) {
    const root = document.getElementById("modal-root");
    if (!root) return;
    const settings = loadSettings();
    let imageDataUrl = "";
    let originalFile = null;
    let savedFileName = "";
    let scanning = false;
    let progressPct = 0;
    let progressMsg = "";
    let errorMsg = "";
    let result = null; // parsed receipt draft
    let showRaw = false;

    function buildScanFilename(file) {
      const now = new Date();
      const pad = (n) => String(n).padStart(2, "0");
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const rawName = String(file?.name || "");
      const m = rawName.match(/\.([a-zA-Z0-9]{2,5})$/);
      const ext = m ? m[1].toLowerCase() : (file?.type === "image/png" ? "png" : "jpg");
      return `bill550-scan-${stamp}.${ext}`;
    }

    function dataUrlToBlob(dataUrl) {
      const parts = String(dataUrl || "").split(",");
      if (parts.length < 2) return null;
      const mimeMatch = parts[0].match(/data:([^;]+);base64/);
      const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
      const bin = atob(parts[1]);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return new Blob([arr], { type: mime });
    }

    function downloadScanFile(file, dataUrl, fileName) {
      try {
        const blob = file instanceof Blob ? file : dataUrlToBlob(dataUrl);
        if (!blob) return false;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName || buildScanFilename(file);
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2500);
        return true;
      } catch {
        return false;
      }
    }

    async function shareOrSaveScanImage() {
      const blob = originalFile instanceof Blob ? originalFile : dataUrlToBlob(imageDataUrl);
      if (!blob) return;
      const name = savedFileName || buildScanFilename(originalFile);
      try {
        const f = new File([blob], name, { type: blob.type || "image/jpeg" });
        if (navigator.canShare && navigator.canShare({ files: [f] })) {
          await navigator.share({ files: [f], title: "Ảnh hóa đơn Bill550" });
          return;
        }
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
      if (downloadScanFile(blob, imageDataUrl, name)) {
        window.BillApp.toast(`Đã lưu ảnh ${name} về thiết bị ✓`);
      }
    }

    function close() {
      root.innerHTML = "";
      document.body.style.overflow = "";
    }

    function computeEstimatedTotal(r) {
      return Math.max(0, Math.round((r.items || []).reduce((s, i) => s + (Number(i.amount) || 0), 0)));
    }

    function render() {
      const s = loadSettings();
      const estTotal = result ? computeEstimatedTotal(result) : 0;
      const diff = result && result.printedTotal > 0 ? Math.abs(estTotal - result.printedTotal) : 0;

      root.innerHTML = `
        <div class="modal-backdrop" id="scan-modal-backdrop">
          <div class="modal-panel modal-lg" role="dialog" aria-modal="true">
            <div class="modal-head">
              <div>
                <h2 style="margin:0;">📷 Quét hóa đơn tự động (Scan Bill)</h2>
                <div class="fs-xs text-muted">Chỉ lấy đúng 5 thông tin: <strong>Tên quán, Tên món, Số lượng, Thành tiền &amp; Tổng tiền</strong>.</div>
              </div>
              <button type="button" class="btn-icon" data-scan-close aria-label="Đóng">✕</button>
            </div>

            <div class="modal-body">
              <!-- Engine selector -->
              <div class="row-between" style="flex-wrap:wrap;gap:10px;padding:10px 12px;border-radius:var(--radius-md);background:var(--bg-surface-muted);border:1px solid var(--border-subtle);">
                <div class="segmented">
                  <button type="button" data-ocr-engine="tesseract" class="${s.engine === "tesseract" ? "active" : ""}">⚡ Tesseract (Miễn phí)</button>
                  <button type="button" data-ocr-engine="gemini" class="${s.engine === "gemini" ? "active" : ""}">✨ Gemini AI Vision</button>
                </div>
                <span class="fs-xs text-muted">${s.engine === "tesseract" ? "Đọc trực tiếp trên máy, không cần API key" : (s.geminiApiKey ? "✓ Đã có Gemini API Key" : "Cần dán Gemini API Key bên dưới")}</span>
              </div>

              ${s.engine === "gemini" && !s.geminiApiKey ? `
                <div class="card" style="padding:12px;background:var(--color-info-50);border-color:rgba(59,130,246,0.25);">
                  <div class="fs-xs fw-700 mb-2">🔑 Dán Gemini API Key của riêng bạn (chỉ lưu trên máy bạn)</div>
                  <div class="row" style="gap:8px;">
                    <input class="input fs-xs flex-1" id="scan-gemini-key" type="password" placeholder="AIza..." value="${U.escapeHTML(s.geminiApiKey)}" />
                    <button type="button" class="btn btn-sm btn-primary" id="scan-save-key">Lưu Key</button>
                  </div>
                </div>
              ` : s.engine === "gemini" ? `
                <details class="fs-xs text-muted">
                  <summary style="cursor:pointer;">Đổi hoặc xóa Gemini API Key</summary>
                  <div class="row mt-2" style="gap:8px;">
                    <input class="input fs-xs flex-1" id="scan-gemini-key" type="password" value="${U.escapeHTML(s.geminiApiKey)}" />
                    <button type="button" class="btn btn-xs btn-secondary" id="scan-save-key">Cập nhật</button>
                    <button type="button" class="btn btn-xs btn-danger-soft" id="scan-clear-key">Xóa</button>
                  </div>
                </details>
              ` : ""}

              ${!result ? `
                <!-- Step 1: Upload / Camera / Paste / Sample -->
                <div id="scan-dropzone" style="border:2px dashed var(--border-strong);border-radius:var(--radius-lg);padding:24px 18px;text-align:center;background:var(--bg-surface-muted);">
                  ${imageDataUrl ? `
                    <img src="${imageDataUrl}" alt="Ảnh bill" class="receipt-thumb" style="max-height:240px;margin-bottom:12px;" />
                    <div class="row-wrap" style="justify-content:center;">
                      <button type="button" class="btn btn-primary" id="scan-start-btn" ${scanning ? "disabled" : ""}>${scanning ? "⏳ Đang quét..." : "🔍 Quét hóa đơn ngay"}</button>
                      <button type="button" class="btn btn-soft" id="scan-save-img-btn">💾 Lưu ảnh về máy</button>
                      <label class="btn btn-secondary" style="cursor:pointer;">
                        🔄 Chọn ảnh khác
                        <input type="file" accept="image/*" id="scan-file-input" style="display:none;" />
                      </label>
                    </div>
                  ` : `
                    <div style="font-size:2.4rem;margin-bottom:6px;">🧾</div>
                    <div class="fw-800" style="font-size:0.98rem;">Chụp ảnh hoặc tải ảnh hóa đơn lên</div>
                    <div class="fs-xs text-muted mt-1 mb-3">Hỗ trợ bill in nhiệt quán ăn/cafe, ảnh JPG/PNG, kéo thả hoặc bấm Ctrl+V để dán ảnh</div>
                    <div class="row-wrap" style="justify-content:center;">
                      <label class="btn btn-primary" style="cursor:pointer;">
                        📸 Chụp ảnh bill
                        <input type="file" accept="image/*" capture="environment" id="scan-cam-input" style="display:none;" />
                      </label>
                      <label class="btn btn-secondary" style="cursor:pointer;">
                        🖼️ Chọn từ thư viện
                        <input type="file" accept="image/*" id="scan-file-input" style="display:none;" />
                      </label>
                      <button type="button" class="btn btn-soft" id="scan-sample-btn">✨ Thử hóa đơn mẫu</button>
                    </div>
                  `}
                </div>

                ${scanning ? `
                  <div class="card" style="padding:14px;">
                    <div class="row-between fs-xs fw-700 mb-2">
                      <span id="scan-prog-msg">${U.escapeHTML(progressMsg || "Đang xử lý...")}</span>
                      <span class="money" id="scan-prog-pct">${progressPct}%</span>
                    </div>
                    <div class="budget-bar">
                      <div class="budget-bar-fill" id="scan-prog-bar" style="width:${progressPct}%;"></div>
                    </div>
                  </div>
                ` : ""}

                ${errorMsg ? `
                  <div class="validation-pill err">⚠️ ${U.escapeHTML(errorMsg)}</div>
                ` : ""}
              ` : `
                <!-- Step 2: Review & Quick Edit Extracted Receipt (STRICT: ONLY 5 fields) -->
                <div class="validation-pill ${result.items.length > 0 && result.items.some((it) => it.amount > 0) ? "ok" : "err"}" style="justify-content:space-between;flex-wrap:wrap;gap:6px;">
                  <span>${result.items.length > 0 && result.items.some((it) => it.amount > 0)
                    ? `✓ Đã trích xuất ${result.items.length} món (chỉ lấy Tên quán, Tên món, Số lượng, Thành tiền &amp; Tổng tiền).`
                    : `⚠️ Chưa tự tách được giá tiền từ ảnh (có thể do ảnh mờ/nghiêng). Bấm <strong>＋ Thêm món</strong> để nhập nhanh!`}</span>
                  ${imageDataUrl || originalFile ? `<button type="button" class="btn btn-xs btn-soft" id="scan-save-img-btn-2">💾 Lưu ảnh bill</button>` : ""}
                </div>

                <div class="form-group">
                  <label class="form-label fs-xs">Tên quán</label>
                  <input class="input" id="sc-title" value="${U.escapeHTML(result.title)}" placeholder="Tên quán / nhà hàng" />
                </div>

                <div class="form-group">
                  <div class="row-between">
                    <label class="form-label fs-xs" style="margin:0;">Danh sách món (${result.items.length}) — Tên món · SL · Thành tiền</label>
                    <button type="button" class="btn btn-xs btn-secondary" id="sc-add-item">＋ Thêm món</button>
                  </div>
                  <div class="stack-sm mt-2">
                    ${result.items.map((it, idx) => `
                      <div class="row" style="gap:6px;">
                        <input class="input flex-1" style="height:36px;" data-sc-name="${idx}" value="${U.escapeHTML(it.name)}" placeholder="Tên món" />
                        <input class="input" style="height:36px;width:58px;text-align:center;" type="number" min="1" step="1" data-sc-qty="${idx}" value="${it.qty || 1}" title="Số lượng" aria-label="Số lượng" />
                        <input class="input money" style="height:36px;width:124px;text-align:right;" inputmode="text" autocapitalize="off" autocorrect="off" data-sc-amt="${idx}" value="${it.amount || ""}" placeholder="VD: 50k, 1tr" />
                        <button type="button" class="btn-icon" style="width:32px;height:32px;flex-shrink:0;" data-sc-del="${idx}" title="Xóa dòng">✕</button>
                      </div>
                    `).join("")}
                  </div>
                </div>

                <div class="card" style="padding:12px 14px;background:var(--bg-surface-muted);">
                  <div class="row-between" style="gap:10px;flex-wrap:wrap;">
                    <div>
                      <div class="fs-xs fw-700 text-muted">TỔNG TIỀN CỦA BILL</div>
                      <div class="fs-xs text-muted mt-1">Tổng các món: <strong class="money" id="sc-est-total">${U.formatVND(estTotal)}</strong></div>
                    </div>
                    <input class="input money" id="sc-printed-total" inputmode="text" autocapitalize="off" autocorrect="off" value="${result.printedTotal || estTotal || ""}" placeholder="VD: 450k, 1.5tr" style="height:40px;width:160px;text-align:right;font-weight:800;font-size:1.05rem;color:var(--color-primary-700);" />
                  </div>
                  <div class="fs-xs mt-2 ${diff <= 0 ? "text-pos" : "text-warn"}" id="sc-diff-msg">
                    ${diff <= 0
                      ? `✓ Tổng các món khớp 100% với tổng tiền bill (${U.formatVND(result.printedTotal || estTotal)})`
                      : `⚠️ Chênh ${U.formatVND(diff)} so với tổng tiền bill (${U.formatVND(result.printedTotal)}) — kiểm tra lại thành tiền hoặc tổng bill.`}
                  </div>
                </div>

                <div class="row-between">
                  <button type="button" class="btn btn-xs btn-ghost" id="sc-rescan">↺ Quét ảnh khác</button>
                  <span></span>
                </div>
              `}
            </div>

            <div class="modal-foot">
              <button type="button" class="btn btn-secondary" data-scan-close>Đóng</button>
              ${result ? `<button type="button" class="btn btn-primary" id="sc-apply-btn">✓ Tiếp tục chọn người trả &amp; chia →</button>` : ""}
            </div>
          </div>
        </div>
      `;
      document.body.style.overflow = "hidden";
      bindEvents();
    }

    async function handleFile(file) {
      if (!file || !file.type.startsWith("image/")) {
        window.BillApp.toast("Vui lòng chọn file ảnh (JPG, PNG, HEIC...).");
        return;
      }
      errorMsg = "";
      result = null;
      showRaw = false;
      originalFile = file;
      savedFileName = buildScanFilename(file);
      try {
        imageDataUrl = await U.compressImageFile(file, 1400, 0.85);
        render();
        // Skip auto-download so iOS Safari never pops up the full-screen file preview sheet.
        // Users can still save manually via the "💾 Lưu ảnh bill" button if needed.
        await runScan();
      } catch {
        errorMsg = "Không đọc được ảnh này. Hãy thử chụp lại hoặc chọn ảnh JPG/PNG từ thư viện.";
        render();
      }
    }

    async function runScan() {
      if (!imageDataUrl || scanning) return;
      const s = loadSettings();
      if (s.engine === "gemini" && !s.geminiApiKey) {
        errorMsg = "Hãy lưu Gemini API Key trước, hoặc chuyển sang Tesseract (Miễn phí).";
        render();
        return;
      }
      scanning = true;
      errorMsg = "";
      progressPct = 5;
      progressMsg = "Đang khởi động...";
      render();
      const onProg = (pct, msg) => {
        progressPct = pct;
        progressMsg = msg;
        const bar = document.getElementById("scan-prog-bar");
        const lbl = document.getElementById("scan-prog-msg");
        const num = document.getElementById("scan-prog-pct");
        if (bar) bar.style.width = `${pct}%`;
        if (lbl) lbl.textContent = msg;
        if (num) num.textContent = `${pct}%`;
      };
      try {
        const parsed = s.engine === "gemini"
          ? await scanWithGemini(imageDataUrl, s.geminiApiKey, onProg)
          : await scanWithTesseract(imageDataUrl, onProg);
        if (!parsed.items || !parsed.items.length) {
          parsed.items = [{ id: U.uid("scan_it"), name: parsed.title || "Tổng hóa đơn", qty: 1, amount: parsed.printedTotal || 0 }];
        }
        result = parsed;
      } catch (err) {
        errorMsg = err?.message || "Quét hóa đơn thất bại. Hãy thử chụp rõ nét hơn.";
      } finally {
        scanning = false;
        render();
      }
    }

    function updateEstOnly() {
      if (!result) return;
      const est = computeEstimatedTotal(result);
      const target = Math.max(0, Math.round(Number(result.printedTotal) || est));
      const diff = Math.abs(est - target);
      const el = document.getElementById("sc-est-total");
      if (el) el.textContent = U.formatVND(est);
      const dm = document.getElementById("sc-diff-msg");
      if (dm) {
        dm.className = `fs-xs mt-2 ${diff <= 0 ? "text-pos" : "text-warn"}`;
        dm.textContent = diff <= 0
          ? `✓ Tổng các món khớp 100% với tổng tiền bill (${U.formatVND(target)})`
          : `⚠️ Chênh ${U.formatVND(diff)} so với tổng tiền bill (${U.formatVND(target)}) — kiểm tra lại thành tiền hoặc tổng bill.`;
      }
    }

    function bindEvents() {
      document.getElementById("scan-modal-backdrop")?.addEventListener("click", (e) => {
        if (e.target.id === "scan-modal-backdrop") close();
      });
      root.querySelectorAll("[data-scan-close]").forEach((b) => b.onclick = close);

      root.querySelectorAll("[data-ocr-engine]").forEach((btn) => {
        btn.onclick = () => {
          const next = loadSettings();
          next.engine = btn.dataset.ocrEngine;
          saveSettings(next);
          errorMsg = "";
          render();
        };
      });

      document.getElementById("scan-save-key")?.addEventListener("click", () => {
        const next = loadSettings();
        next.geminiApiKey = (document.getElementById("scan-gemini-key")?.value || "").trim();
        saveSettings(next);
        window.BillApp.toast(next.geminiApiKey ? "Đã lưu Gemini API Key trên máy bạn ✓" : "Đã xóa Key.");
        render();
      });
      document.getElementById("scan-clear-key")?.addEventListener("click", () => {
        const next = loadSettings();
        next.geminiApiKey = "";
        saveSettings(next);
        window.BillApp.toast("Đã xóa Gemini API Key.");
        render();
      });

      document.getElementById("scan-cam-input")?.addEventListener("change", (e) => handleFile(e.target.files?.[0]));
      document.getElementById("scan-file-input")?.addEventListener("change", (e) => handleFile(e.target.files?.[0]));
      document.getElementById("scan-start-btn")?.addEventListener("click", runScan);
      document.getElementById("scan-save-img-btn")?.addEventListener("click", shareOrSaveScanImage);
      document.getElementById("scan-save-img-btn-2")?.addEventListener("click", shareOrSaveScanImage);

      document.getElementById("scan-sample-btn")?.addEventListener("click", () => {
        errorMsg = "";
        result = parseReceiptText(SAMPLE_RECEIPT_TEXT);
        render();
      });

      // Drag & Drop support
      const dz = document.getElementById("scan-dropzone");
      if (dz) {
        dz.ondragover = (e) => { e.preventDefault(); dz.style.borderColor = "var(--color-primary-500)"; };
        dz.ondragleave = () => { dz.style.borderColor = "var(--border-strong)"; };
        dz.ondrop = (e) => {
          e.preventDefault();
          dz.style.borderColor = "var(--border-strong)";
          handleFile(e.dataTransfer?.files?.[0]);
        };
      }

      // Result review inputs (STRICT: only title, item name, qty, amount, printedTotal)
      document.getElementById("sc-title")?.addEventListener("input", (e) => { result.title = e.target.value; });
      document.getElementById("sc-printed-total")?.addEventListener("input", (e) => {
        result.printedTotal = U.parseAmount(e.target.value);
        updateEstOnly();
      });

      root.querySelectorAll("[data-sc-name]").forEach((el) => {
        el.oninput = (e) => { result.items[Number(e.target.dataset.scName)].name = e.target.value; };
      });
      root.querySelectorAll("[data-sc-qty]").forEach((el) => {
        el.oninput = (e) => {
          result.items[Number(e.target.dataset.scQty)].qty = Math.max(1, parseInt(e.target.value, 10) || 1);
        };
      });
      root.querySelectorAll("[data-sc-amt]").forEach((el) => {
        el.oninput = (e) => {
          result.items[Number(e.target.dataset.scAmt)].amount = U.parseAmount(e.target.value);
          updateEstOnly();
        };
      });
      root.querySelectorAll("[data-sc-del]").forEach((btn) => {
        btn.onclick = () => {
          result.items.splice(Number(btn.dataset.scDel), 1);
          render();
        };
      });
      document.getElementById("sc-add-item")?.addEventListener("click", () => {
        result.items.push({ id: U.uid("scan_it"), name: "", qty: 1, amount: 0 });
        render();
      });
      document.getElementById("sc-rescan")?.addEventListener("click", () => {
        result = null;
        errorMsg = "";
        render();
      });

      document.getElementById("sc-apply-btn")?.addEventListener("click", () => {
        const validItems = (result.items || [])
          .filter((it) => (Number(it.amount) || 0) > 0)
          .map((it) => {
            const qty = Math.max(1, Math.round(Number(it.qty) || 1));
            const cleanName = (it.name || "Món").trim();
            return {
              id: U.uid("item"),
              name: qty > 1 && !/^\d+\s*[x×*]/i.test(cleanName) ? `${qty}x ${cleanName}` : cleanName,
              qty,
              amount: Math.round(Number(it.amount) || 0),
              memberIds: [],
              perPerson: false,
            };
          });

        if (!validItems.length) {
          window.BillApp.toast("Cần ít nhất 1 món có thành tiền lớn hơn 0.");
          return;
        }

        const subtotal = validItems.reduce((s, it) => s + it.amount, 0);
        const printedTotal = Math.round(Number(result.printedTotal) || subtotal);
        const prefill = {
          id: U.uid("exp"),
          title: (result.title || "Hóa đơn").trim(),
          category: "food",
          date: U.todayISO(),
          currency: "VND",
          exchangeRate: 1,
          splitType: "itemized",
          subtotal,
          extraPercent: 0,
          extraAmount: 0,
          discountAmount: 0,
          totalVND: printedTotal,
          amount: printedTotal,
          printedTotal,
          items: validItems,
          participants: group.members.map((m) => m.id),
          receiptImage: "",
          payers: [{ memberId: "", amount: 0 }],
          note: "",
          _fromScan: true,
        };
        close();
        if (onApply) onApply(prefill);
      });
    }

    // Paste image shortcut (Ctrl+V / Cmd+V) while modal is open
    const pasteHandler = (e) => {
      if (!document.getElementById("scan-modal-backdrop")) {
        window.removeEventListener("paste", pasteHandler);
        return;
      }
      const items = e.clipboardData?.items || [];
      for (const it of items) {
        if (it.type && it.type.startsWith("image/")) {
          e.preventDefault();
          handleFile(it.getAsFile());
          break;
        }
      }
    };
    window.addEventListener("paste", pasteHandler);

    render();
  }

  return {
    loadSettings,
    saveSettings,
    parseReceiptText,
    openScanModal,
  };
})();
