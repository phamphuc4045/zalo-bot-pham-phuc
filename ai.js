// ai.js — Module Gemini AI tối ưu cho Zalo Bot
// Dùng fetch có sẵn trên Node 18+, không cần cài thêm thư viện.

const path = require('path');
const fs = require('fs');

const getApiKey = () => (process.env.GEMINI_API_KEY || '').trim();
const getModel = () => (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
const getBotName = () => (process.env.BOT_NAME || 'Bot by Phạm Phúc').trim();

// ====== NẠP & CHỈ MỤC CÔNG THỨC PHA CHẾ ======
let CONG_THUC_DATA = '';
try {
  CONG_THUC_DATA = fs.readFileSync(path.join(__dirname, 'congthuc.txt'), 'utf8').trim();
  console.log('[AI] Đã nạp congthuc.txt (' + CONG_THUC_DATA.length + ' ký tự)');
} catch (e) {
  console.warn('[AI] Không tìm thấy congthuc.txt:', e.message);
}

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

const _SEP_L = '(?:^|[\\s,.;:!?()\\/\\-])';
const _SEP_R = '(?=$|[\\s,.;:!?()\\/\\-])';

// Từ có dấu (tránh lỗi \b của JS không nhận chữ Việt có dấu)
const RECIPE_ACCENTED_RE = new RegExp(
  _SEP_L + '(trà|sữa|ủ|cốm|dừa|đào|dâu|bưởi|vải|nhãn|xoài|nhài|lài|xí muội|ô mai|ô long|mứt|đường hoa quả|nước đường|kem mặn|sốc đá|mơ đào|trân châu|hạt đác|hạt sen|nước sen|sen vàng|cà phê|hồng trà|tạo màng|bột kem|bột sữa|cốt dừa|đồ nóng|đồ uống|thức uống|định lượng|nguyên liệu|công thức|pha chế|hạnh nhân|siro|ổi hồng|thanh mai)' + _SEP_R,
  'i'
);

// Từ không dấu chỉ gồm tên ngoại & cụm từ >=2 tiếng không gây nhầm với chat thường
const RECIPE_UNACCENTED_RE = new RegExp(
  _SEP_L + '(matcha|choco|chocolate|cacao|socola|latte|bac xiu|hibiscus|sakura|camelia|syrup|siro|rich\'?s|topping|decor|soda|sinh to|nuoc ep|sua chua|cong thuc|pha che|pha sao|cach pha|cach u|u tra|thoi gian u|soc da|tra dao|tra sua|tra nhai|tra lai|tra xi muoi|tra xoai|tra dau|tra o long|tra hoa qua|tra den|tra thai|tra nong|o long|olong|hong tra|xi muoi|o mai|buoi hong|chanh leo|hat dac|hat sen|nuoc sen|sen vang|dua sen|dua non|cot dua|nuoc dua|thai com|thai xanh|com xanh|sua dua|kem man|nuoc duong|duong hoa qua|tao mang|bot kem|bot sua|tran chau|hanh nhan|mut dau|mut hoa|do nong|do uong|thuc uong|dinh luong|nguyen lieu|oi hong|thanh mai|ts\\s+[a-z]{2,}|cf\\s+(?:latte|nong|sua|den)|choco\\s+cf|menu|co mon gi|mon nao|xem menu)' + _SEP_R,
  'i'
);

const BROAD_RECIPE_RE = new RegExp(
  _SEP_L + '(menu|tat ca|danh sach|liet ke|toan bo|cac mon|nhung mon|mon nao|nen uong|goi y|it ngot|khong sua|chua ngot|co mon gi)' + _SEP_R,
  'i'
);

const FOLLOWUP_RECIPE_RE = new RegExp(
  _SEP_L + '(nhan|gap|x\\d+|me|ban nong|ban lanh|con ban|the con|vay con|them|bot|thay|ct\\s*[12]|cong thuc\\s*[12]|mon do|mon nay|chi tiet)' + _SEP_R,
  'i'
);

const STEEP_SIGNAL_RE = new RegExp(_SEP_L + '(u|cach u|thoi gian u|soc da)' + _SEP_R, 'i');

const RECIPE_STOP_WORDS = new Set([
  'mon', 'pha', 'sao', 'cach', 'lam', 'cho', 'toi', 'minh', 'xin', 'cong', 'thuc',
  'nhu', 'the', 'nao', 'voi', 'cua', 'gi', 'co', 'khong', 'duoc', 'nhe', 'nha',
  'oi', 'em', 'anh', 'chi', 'bot', 'giup', 'dum', 'hoi', 'xem', 'thu', 'va', 'la',
  'hay', 'ban', 'nhieu', 'may', 'cai', 'di', 'thi', 'con', 'vay', 'de', 'can', 'muon',
  'lay', 'ra', 'bao', 'nhi', 'dung', 'nua', 'phan', 'ly', 'coc', 'nhan', 'gap', 'len',
]);

const RECIPE_RULES_HEAD =
  '\nQUY TẮC TRA CỨU CÔNG THỨC PHA CHẾ (BẮT BUỘC):\n' +
  '1. Trích đúng nguyên văn định lượng, đơn vị (ml, g, thìa, muỗng, gói, quả...) và cách làm từ dữ liệu dưới đây. KHÔNG tự bịa, KHÔNG làm tròn, KHÔNG tự thêm lượng đá/cỡ ly.\n' +
  '2. Giữ nguyên lưu ý [gốc không ghi...] nếu có. Nếu có 2 phiên bản (Matcha Latte II.2 & Matcha Hot V.4; Chocolate II.3 & Chocolate nóng V.3; Ô Long Mơ Đào Xí Muội có 2 CT) thì nêu đủ cả 2 bản.\n' +
  '3. Nếu món không có trong danh sách thì trả lời rõ: "Hiện chưa có công thức món này trong file."\n' +
  'Quy ước: đặc=sữa đặc, tươi=sữa tươi, sôi=nước sôi, cf=cà phê, đường=nước đường (trừ đường hoa quả), Rich\'s=kem Rich\'s; đơn vị mặc định ml/g.\n';

const RECIPE_BASE_MAP = [
  ['0.1', 'tra dao'],
  ['0.2', 'hibiscus'],
  ['0.3', 'tra sua'],
  ['0.4', 'tra hoa qua'],
  ['0.5', 'tra nhai'],
  ['0.5', 'tra lai'],
  ['0.6', 'nuoc duong'],
  ['0.7', 'kem man'],
];

const RECIPE_PAIRS = [['II.2', 'V.4'], ['II.3', 'V.3']];

function _compactRecipeLines(raw) {
  const lines = String(raw || '').replace(/\r/g, '').split('\n');
  const out = [];
  let skipToc = false;
  for (const line of lines) {
    const t = line.trim();
    if (!t || /^[=\-]{5,}$/.test(t)) continue;
    if (/^MỤC LỤC$/i.test(t)) { skipToc = true; continue; }
    if (skipToc && /^QUY ƯỚC ĐỌC CÔNG THỨC$/i.test(t)) { skipToc = false; continue; }
    if (skipToc || /^HẾT$/i.test(t)) continue;
    if (/^Bản tổng hợp hoàn chỉnh/i.test(t) || /^\(Đồ nóng và Ủ trà\)\.?$/i.test(t)) continue;
    out.push(t.replace(/\s*:\s*/g, ': ').replace(/\s{2,}/g, ' '));
  }
  return out.join('\n');
}

function _parseRecipeEntries(raw) {
  const lines = String(raw || '').replace(/\r/g, '').split('\n');
  const entries = [];
  let part = '';
  let cur = null;
  let stopped = false;

  const flush = () => {
    if (cur) {
      cur.text = cur.lines.join('\n');
      cur.normTitle = normalizeText(cur.title);
      cur.normBody = normalizeText(cur.text);
      // Tiền tính token Set tại lúc khởi động -> tra cứu O(1), không tạo RegExp mỗi tin nhắn
      cur.titleTokens = new Set(cur.normTitle.match(/[a-z0-9]+/g) || []);
      cur.bodyTokens = new Set(cur.normBody.match(/[a-z0-9]+/g) || []);
      delete cur.lines;
      entries.push(cur);
      cur = null;
    }
  };

  for (const line of lines) {
    const t = line.trim();
    if (!t || /^[=\-]{5,}$/.test(t)) continue;
    if (/^CÁC ĐIỂM CHƯA RÕ|^HẾT$/i.test(t)) { flush(); stopped = true; continue; }
    if (stopped) continue;
    const pm = t.match(/^PHẦN\s+([0IVX]+)\s*:/i);
    if (pm) { flush(); part = pm[1].toUpperCase(); continue; }
    if (!part) continue;

    const hm = t.match(/^(0\.\d+|[1-9]\d?)\.\s+(.+)$/);
    if (hm && hm[2] === hm[2].toUpperCase() && /[A-ZÀ-ỸĐ]/i.test(hm[2])) {
      flush();
      const id = hm[1].includes('.') ? hm[1] : (part + '.' + hm[1]);
      cur = { id, part, title: hm[2].trim(), lines: [id + '. ' + hm[2].trim()] };
      continue;
    }
    if (cur) {
      cur.lines.push(t.replace(/\s*:\s*/g, ': ').replace(/\s{2,}/g, ' '));
    }
  }
  flush();
  return entries;
}

const RECIPE_COMPACT = CONG_THUC_DATA ? _compactRecipeLines(CONG_THUC_DATA) : '';
const RECIPE_ENTRIES = CONG_THUC_DATA ? _parseRecipeEntries(CONG_THUC_DATA) : [];
const RECIPE_CATALOG = RECIPE_ENTRIES.map((e) => e.id + ' ' + e.title).join(' | ');
const RECIPE_BY_ID = new Map(RECIPE_ENTRIES.map((e) => [e.id, e]));
const RECIPE_BROAD_CONTEXT = RECIPE_COMPACT
  ? RECIPE_RULES_HEAD + '\n=== CÔNG THỨC RÚT GỌN ===\n' + RECIPE_COMPACT + '\n=== HẾT ===\n'
  : '';
// Giải phóng chuỗi gốc không còn dùng để nhẹ RAM trên Render Free
CONG_THUC_DATA = '';

function _hasRecipeSignal(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  if (RECIPE_ACCENTED_RE.test(s)) return true;
  if (RECIPE_UNACCENTED_RE.test(normalizeText(s))) return true;
  return false;
}

function _resolveRecipeQuery(userText, history = []) {
  const query = String(userText || '').trim();
  if (!query) return null;
  if (_hasRecipeSignal(query)) return query;
  if (query.length <= 80 && FOLLOWUP_RECIPE_RE.test(normalizeText(query)) && Array.isArray(history)) {
    for (let i = history.length - 1; i >= 0; i--) {
      const m = history[i];
      if (m && m.role === 'user') {
        if (_hasRecipeSignal(m.text)) return m.text + ' ' + query;
        break;
      }
    }
  }
  return null;
}

function isRecipeQuery(userText, history = []) {
  if (!RECIPE_ENTRIES.length && !RECIPE_COMPACT) return false;
  return Boolean(_resolveRecipeQuery(userText, history));
}

function buildRecipeContext(userText, history = []) {
  if (!RECIPE_ENTRIES.length && !RECIPE_COMPACT) return '';
  const query = _resolveRecipeQuery(userText, history);
  if (!query) return '';

  const normQ = normalizeText(query);
  if (!RECIPE_ENTRIES.length || BROAD_RECIPE_RE.test(normQ)) {
    return RECIPE_BROAD_CONTEXT;
  }

  const wantsSteep = STEEP_SIGNAL_RE.test(normQ);
  const rawTokens = normQ.match(/[a-z0-9]+/g) || [];
  const tokens = [...new Set(rawTokens.filter((w) => w.length >= 2 && !RECIPE_STOP_WORDS.has(w)))];
  const scored = [];

  for (const e of RECIPE_ENTRIES) {
    let score = 0;
    for (const w of tokens) {
      const inTitle = e.titleTokens.has(w);
      const inBody = e.bodyTokens.has(w);
      if (w === 'tra') {
        if (inTitle) score += 0.3;
      } else if (inTitle) {
        score += 4;
      } else if (inBody) {
        score += 1;
      }
    }
    for (let i = 0; i < tokens.length - 1; i++) {
      const pair = tokens[i] + ' ' + tokens[i + 1];
      if (e.normTitle.includes(pair)) score += 3;
    }
    if (wantsSteep && e.part === '0' && score > 0) {
      score += 4.5;
    }
    if (score >= 1) scored.push({ e, score });
  }

  scored.sort((a, b) => b.score - a.score);
  const picked = new Map();
  if (scored.length) {
    const top = scored[0].score;
    const minScore = top >= 4 ? Math.max(2, top * 0.4) : 1;
    for (const item of scored) {
      if (picked.size >= 6) break;
      if (item.score >= minScore) picked.set(item.e.id, item.e);
    }
  }

  // Đảm bảo luôn ghép cặp 2 phiên bản nếu trúng 1 bản
  for (const [a, b] of RECIPE_PAIRS) {
    if (picked.has(a) && RECIPE_BY_ID.has(b)) picked.set(b, RECIPE_BY_ID.get(b));
    if (picked.has(b) && RECIPE_BY_ID.has(a)) picked.set(a, RECIPE_BY_ID.get(a));
  }

  // Đính kèm công thức nền (Phần 0) nếu món được chọn có nhắc đến
  if (picked.size) {
    const combined = [...picked.values()].map((e) => e.normBody).join(' ');
    for (const [baseId, kw] of RECIPE_BASE_MAP) {
      if (!picked.has(baseId) && combined.includes(kw) && RECIPE_BY_ID.has(baseId)) {
        picked.set(baseId, RECIPE_BY_ID.get(baseId));
      }
    }
  }

  const parts = [RECIPE_RULES_HEAD, 'Danh mục có trong file: ' + RECIPE_CATALOG];
  if (picked.size) {
    parts.push('\n=== CHI TIẾT LIÊN QUAN ===\n' + [...picked.values()].map((e) => e.text).join('\n---\n') + '\n=== HẾT ===\n');
  } else {
    parts.push('\n(Không tìm thấy món khớp trực tiếp trong file; chỉ gợi ý từ danh mục trên.)\n');
  }
  return parts.join('\n');
}

// ====== BỘ NHỚ TẠM (GIỚI HẠN DUNG LƯỢNG CHO RENDER FREE) ======
const chatHistories = new Map();    // chatId -> [{ role, text }]
const historyVersions = new Map();  // chatId -> number (chống hồi sinh lịch sử khi /reset giữa chừng)
const chatModes = new Map();        // chatId -> 'haihuoc' | 'nghiemtuc' | 'nguoithay'
const cooldowns = new Map();        // userId -> timestamp lần gọi cuối

function safeSet(map, key, value, maxSize = 100) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxSize) {
    map.delete(map.keys().next().value);
  }
}

function hasAI() {
  return Boolean(getApiKey());
}

// Cắt chuỗi an toàn theo UTF-16 code unit (không cắt đôi emoji surrogate pair)
function safeSliceEnd(str, maxLen) {
  if (str.length <= maxLen) return str.length;
  let end = maxLen;
  const code = str.charCodeAt(end - 1);
  if (code >= 0xD800 && code <= 0xDBFF) end -= 1;
  return end;
}

function trimForZalo(text, maxLen = 1900) {
  const s = String(text || '').replace(/\*\*/g, '').trim();
  if (s.length <= maxLen) return s;
  const suffix = '\n...(rút gọn)';
  const limit = maxLen - suffix.length;
  let cut = s.lastIndexOf('\n', limit);
  if (cut < limit * 0.6) cut = s.lastIndexOf(' ', limit);
  if (cut < limit * 0.6) cut = safeSliceEnd(s, limit);
  return s.slice(0, cut).trimEnd() + suffix;
}

function canCallAI(userId, cooldownMs = 2000) {
  if (!userId) return true;
  const key = String(userId);
  const now = Date.now();
  const last = cooldowns.get(key) || 0;
  if (now - last < cooldownMs) return false;
  safeSet(cooldowns, key, now, 300);
  return true;
}

// ---------- Phong cách tính cách bot (/mode) ----------
const MODE_PROMPTS = {
  haihuoc: 'Phong cách mặc định: hài hước, duyên dáng, hơi lầy lội kiểu bạn bè Việt Nam thân thiết. Hay pha trò nhẹ nhàng, cà khịa vui nhưng lịch sự, không chửi thề, không xúc phạm.',
  nghiemtuc: 'Phong cách: lịch sự, súc tích, thực tế, đi thẳng vào vấn đề.',
  nguoithay: 'Phong cách: tận tâm, giải thích từng bước rõ ràng, dễ hiểu pha chút vui vẻ.',
};

function getMode(chatId) {
  return chatModes.get(String(chatId)) || 'haihuoc';
}

function setMode(chatId, rawMode) {
  const m = normalizeText(rawMode).replace(/\s+/g, '');
  let target = null;
  if (['haihuoc', 'hh', 'layloi', 'll', 'vui', 'fun', 'bua'].includes(m)) target = 'haihuoc';
  else if (['nghiemtuc', 'nt', 'formal', 'lichsu'].includes(m)) target = 'nghiemtuc';
  else if (['nguoithay', 'thay', 'giaovien', 'chitiet'].includes(m)) target = 'nguoithay';
  if (!target) return null;
  safeSet(chatModes, String(chatId), target, 100);
  return target;
}

function baseSystemInstruction(chatId, extra = '') {
  const mode = getMode(chatId);
  return [
    `Bạn là "${getBotName()}", trợ lý ảo chạy trong nhóm chat Zalo bằng tiếng Việt, phục vụ chung cho tất cả mọi người.`,
    MODE_PROMPTS[mode],
    'Trả lời gọn gàng, dễ đọc trên điện thoại Zalo. Không dùng dấu ** để in đậm, không dùng bảng Markdown.',
    extra,
  ].filter(Boolean).join('\n');
}

function clearHistory(chatId) {
  const key = String(chatId);
  chatHistories.delete(key);
  safeSet(historyVersions, key, (historyVersions.get(key) || 0) + 1, 200);
}

// ---------- Hàm gọi Gemini REST API lõi ----------
async function callGemini(prompt, options = {}) {
  const key = getApiKey();
  if (!key) return null;

  const model = getModel();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const contents = options.contents || [
    { role: 'user', parts: [{ text: String(prompt) }] },
  ];

  const payload = {
    contents,
    generationConfig: {
      temperature: options.temperature ?? 0.85,
      maxOutputTokens: options.maxTokens ?? 1200,
    },
  };

  if (options.systemInstruction) {
    payload.systemInstruction = {
      parts: [{ text: options.systemInstruction }],
    };
  }
  if (options.json) {
    payload.generationConfig.responseMimeType = 'application/json';
  }

  const maxRetries = options.retries ?? 1;
  const retryDelayMs = options.retryDelayMs ?? 350;
  const timeoutMs = options.timeoutMs ?? 8000;
  const retryOnTimeout = Boolean(options.retryOnTimeout);

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        console.error('[Gemini HTTP ' + res.status + '] (lần ' + (attempt + 1) + '):', errBody.slice(0, 250));
        const retryable = res.status === 429 || res.status >= 500;
        if (retryable && attempt < maxRetries) {
          const waitMs = retryDelayMs + Math.floor(Math.random() * 150);
          console.warn('[Gemini] Thử lại sau ' + waitMs + 'ms...');
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        return null;
      }

      const data = await res.json();
      const candidate = data?.candidates?.[0];
      const parts = candidate?.content?.parts || [];
      const text = parts
        .filter((p) => p && typeof p.text === 'string' && !p.thought)
        .map((p) => p.text)
        .join('')
        .trim();

      if (!text) {
        console.warn('[Gemini] Không có text trả về, finishReason=', candidate?.finishReason || 'unknown');
        return null;
      }
      if (candidate?.finishReason === 'MAX_TOKENS') {
        console.warn('[Gemini] Chạm giới hạn MAX_TOKENS (' + payload.generationConfig.maxOutputTokens + ')');
      }
      return text;
    } catch (err) {
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      console.error('[Gemini lỗi] (lần ' + (attempt + 1) + '):', err.message);
      if (attempt < maxRetries && (!isTimeout || retryOnTimeout)) {
        const waitMs = retryDelayMs + Math.floor(Math.random() * 150);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      return null;
    }
  }
  return null;
}

// ---------- 1. Chat tự do (nhớ 3 lượt hội thoại gần nhất — tối đa 6 tin) ----------
async function chatWithAI(chatId, userName, userText) {
  const key = String(chatId);
  const startVer = historyVersions.get(key) || 0;
  const hist = chatHistories.get(key) || [];
  const formattedUser = userName ? `${userName}: ${userText}` : userText;

  const contents = [
    ...hist.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
    { role: 'user', parts: [{ text: formattedUser }] },
  ];

  const recipeCtx = buildRecipeContext(userText, hist);
  if (recipeCtx) {
    console.log('[AI] Đính kèm công thức (' + recipeCtx.length + ' ký tự):', String(userText).slice(0, 50));
  }

  const reply = await callGemini('', {
    contents,
    systemInstruction: baseSystemInstruction(
      chatId,
      'Trả lời đúng trọng tâm, dí dỏm vừa phải, ngắn gọn dưới 180 từ trừ khi người dùng yêu cầu viết dài.'
    ) + recipeCtx,
    maxTokens: recipeCtx ? 1000 : 700,
    temperature: 0.9,
    timeoutMs: recipeCtx ? 9000 : 7500,
  });

  if (!reply) return null;

  // Chỉ lưu lịch sử nếu /reset không được gọi trong lúc đang chờ Gemini
  if ((historyVersions.get(key) || 0) === startVer) {
    const latestHist = (chatHistories.get(key) || []).slice();
    latestHist.push({ role: 'user', text: formattedUser });
    latestHist.push({ role: 'model', text: reply });
    while (latestHist.length > 6) latestHist.shift();
    safeSet(chatHistories, key, latestHist, 60);
  }

  return trimForZalo(reply);
}

// ---------- 2. Bình luận ngắn cho /gio ----------
async function commentGio(chatId, timeStr, solarText, lunarText, hour) {
  return callGemini(
    `Bây giờ là ${timeStr} (${hour}h), ${solarText}, âm lịch ${lunarText}.
Viết ĐÚNG 1 câu nhắc nhở hoặc chào đúng khung giờ kiểu vui tính, tự nhiên (dưới 20 từ, không cần lặp lại ngày tháng).`,
    {
      systemInstruction: baseSystemInstruction(chatId),
      temperature: 0.95,
      maxTokens: 200,
      timeoutMs: 3500,
      retries: 0,
    }
  );
}

// ---------- 3. Thời tiết (/thoitiet) & Bản tin 06:00 sáng ----------
async function formatWeatherWithAI(chatId, rawWeatherText) {
  const reply = await callGemini(
    `Dưới đây là số liệu thời tiết thật (TUYỆT ĐỐI không tự bịa hay thay đổi bất kỳ con số nào):\n\n${rawWeatherText}\n\nHãy trình bày lại gọn đẹp trên Zalo và thêm 1–2 câu lời khuyên thực tế pha chút hài hước (mặc đồ, áo mưa, đi lại...).`,
    {
      systemInstruction: baseSystemInstruction(chatId),
      temperature: 0.7,
      maxTokens: 550,
      timeoutMs: 5500,
      retries: 0,
    }
  );
  return reply ? trimForZalo(reply) : null;
}

async function formatMorningDigestWithAI(rawDigestText, solarText = '', lunarText = '') {
  const reply = await callGemini(
    `Hãy biên tập bản tin Zalo 06:00 sáng dành chung cho tất cả mọi người từ dữ liệu thật dưới đây (TUYỆT ĐỐI giữ nguyên mọi con số nhiệt độ, độ ẩm, % mưa, ngày tháng, âm lịch; không tự bịa số liệu):\n\nDương lịch: ${solarText}\nÂm lịch: ${lunarText}\n${rawDigestText}\n\nBản tin gồm đúng 4 phần ngắn gọn, trình bày đẹp bằng emoji:\n1. Lời chào buổi sáng vui vẻ, hài hước nhẹ theo đúng thứ/ngày.\n2. Tóm tắt thời tiết Sáng – Trưa – Chiều – Tối kèm lời khuyên thực tế (áo khoác, áo mưa, nắng nóng...).\n3. Góc thú vị mỗi sáng: 1 sự thật hay ho hoặc mẹo vặt đời sống ngắn gọn hợp với mọi lứa tuổi.\n4. 1 câu chúc ngày mới tích cực, dí dỏm.\n\nGiữ tổng độ dài dưới 260 từ.`,
    {
      systemInstruction: `Bạn là "${getBotName()}", giọng văn tươi tỉnh, gần gũi, hài hước duyên dáng, phù hợp cho cả nhóm chat nói chung. Không dùng dấu ** hay bảng Markdown.`,
      temperature: 0.8,
      maxTokens: 1400,
      timeoutMs: 11000,
      retries: 1,
    }
  );
  return reply ? trimForZalo(reply) : null;
}

// ---------- 4. Hỗ trợ đọc & tóm tắt liên kết (message.link.received) ----------
async function summarizeLinkWithAI(chatId, userName, { url = '', title = '', description = '', caption = '' } = {}) {
  const lines = [
    userName ? `Người gửi: ${userName}` : '',
    url ? `URL: ${url}` : '',
    title ? `Tiêu đề: ${title}` : '',
    description ? `Mô tả xem trước: ${description}` : '',
    caption ? `Lời nhắn kèm theo: ${caption}` : '',
  ].filter(Boolean).join('\n');

  const prompt = caption
    ? `Người dùng gửi một liên kết kèm yêu cầu. Dựa trên thông tin xem trước bên dưới (không tự bịa nội dung bạn không đọc được trong trang đích), hãy trả lời ngắn gọn, đúng trọng tâm:\n\n${lines}`
    : `Người dùng vừa chia sẻ một liên kết. Hãy tóm tắt nhanh ý chính từ tiêu đề & mô tả xem trước dưới đây trong 2–3 câu gọn đẹp (nói rõ nếu chỉ dựa trên thông tin xem trước):\n\n${lines}`;

  const reply = await callGemini(prompt, {
    systemInstruction: baseSystemInstruction(chatId),
    temperature: 0.6,
    maxTokens: 500,
    timeoutMs: 7000,
    retries: 0,
  });
  return reply ? trimForZalo(reply) : null;
}

module.exports = {
  hasAI,
  canCallAI,
  isRecipeQuery,
  setMode,
  getMode,
  clearHistory,
  trimForZalo,
  chatWithAI,
  commentGio,
  formatWeatherWithAI,
  formatMorningDigestWithAI,
  summarizeLinkWithAI,
};
