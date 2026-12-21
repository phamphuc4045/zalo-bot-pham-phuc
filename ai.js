const _path = require('path');
const _fs = require('fs');
let CONG_THUC_DATA = '';
try {
  CONG_THUC_DATA = _fs.readFileSync(_path.join(__dirname, 'congthuc.txt'), 'utf8').trim();
  console.log('[AI] Đã nạp congthuc.txt (' + CONG_THUC_DATA.length + ' ký tự)');
} catch (e) {
  console.warn('[AI] Không tìm thấy congthuc.txt:', e.message);
}

const RECIPE_SYSTEM_RULE = CONG_THUC_DATA ? `
QUY TẮC TRA CỨU CÔNG THỨC PHA CHẾ (BẮT BUỘC):
Khi người dùng hỏi về cách pha, nguyên liệu, định lượng, cách ủ trà, hoặc lưu ý của bất kỳ món đồ uống nào:
1. BẮT BUỘC tra cứu và trích đúng nguyên văn định lượng, đơn vị (ml, g, thìa, muỗng, gói, quả...) và cách làm từ tài liệu CÔNG THỨC dưới đây. KHÔNG tự bịa, KHÔNG tự làm tròn, KHÔNG tự thêm lượng đá/cỡ ly nếu tài liệu không ghi.
2. Nếu món có ghi chú [gốc không ghi...] hoặc chưa rõ thì giữ nguyên cảnh báo đó để người pha lưu ý.
3. Nếu món có 2 phiên bản (ví dụ: Matcha Latte mục II.2 và Matcha Hot mục V.4; Chocolate mục II.3 và Chocolate nóng mục V.3; Ô Long Mơ Đào Xí Muội có 2 công thức) thì nêu rõ cả 2 bản để đối chiếu.
4. Nếu người dùng hỏi món không có trong tài liệu dưới đây thì trả lời rõ: "Hiện chưa có công thức món này trong file."
5. Hiểu câu hỏi không dấu, viết tắt hoặc gần đúng tên món (vd: "ts thai com", "tra xi muoi", "u tra nhai", "kem man").

=== TÀI LIỆU CÔNG THỨC ===
${CONG_THUC_DATA}
=== HẾT TÀI LIỆU CÔNG THỨC ===
` : '';

function baseSystemInstruction(chatId, extra = '') {
  return _origBaseSystemInstruction(chatId, extra);
}

function _stripTonesForRecipe(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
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

const RECIPE_STOP_WORDS = new Set([
  'mon', 'pha', 'sao', 'cach', 'lam', 'cho', 'toi', 'minh', 'xin', 'cong', 'thuc',
  'nhu', 'the', 'nao', 'voi', 'cua', 'gi', 'co', 'khong', 'duoc', 'nhe', 'nha',
  'oi', 'em', 'anh', 'chi', 'bot', 'giup', 'dum', 'hoi', 'xem', 'thu', 'va', 'la',
  'hay', 'ban', 'nhieu', 'may', 'cai', 'di', 'thi', 'con', 'vay', 'de', 'can', 'muon',
  'lay', 'ra', 'bao', 'nhi', 'dung', 'nua', 'phan', 'ly', 'coc', 'nhan', 'gap', 'len'
]);

const RECIPE_RULES_HEAD =
  '\nQUY TẮC TRA CỨU CÔNG THỨC PHA CHẾ (BẮT BUỘC):\n' +
  '1. Trích đúng nguyên văn định lượng, đơn vị (ml, g, thìa, muỗng, gói, quả...) và cách làm từ dữ liệu dưới đây. KHÔNG tự bịa, KHÔNG làm tròn, KHÔNG tự thêm lượng đá/cỡ ly.\n' +
  '2. Giữ nguyên lưu ý [gốc không ghi...] nếu có. Nếu có 2 phiên bản (Matcha Latte II.2 & Matcha Hot V.4; Chocolate II.3 & Chocolate nóng V.3; Ô Long Mơ Đào Xí Muội có 2 CT) thì nêu đủ cả 2 bản.\n' +
  '3. Nếu món không có trong danh sách thì trả lời rõ: "Hiện chưa có công thức món này trong file."\n' +
  'Quy ước: đặc=sữa đặc, tươi=sữa tươi, sôi=nước sôi, cf=cà phê, đường=nước đường (trừ đường hoa quả), Rich\'s=kem Rich\'s; đơn vị mặc định ml/g.\n';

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
      cur.normTitle = _stripTonesForRecipe(cur.title);
      cur.normBody = _stripTonesForRecipe(cur.text);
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

function _hasRecipeSignal(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  if (RECIPE_ACCENTED_RE.test(s)) return true;
  if (RECIPE_UNACCENTED_RE.test(_stripTonesForRecipe(s))) return true;
  return false;
}

function isRecipeQuery(userText, history = []) {
  if (!RECIPE_ENTRIES.length && !RECIPE_COMPACT) return false;
  if (_hasRecipeSignal(userText)) return true;
  const s = String(userText || '').trim();
  if (s.length <= 80 && FOLLOWUP_RECIPE_RE.test(_stripTonesForRecipe(s)) && Array.isArray(history)) {
    const lastUser = [...history].reverse().find((m) => m && m.role === 'user');
    if (lastUser && _hasRecipeSignal(lastUser.text)) return true;
  }
  return false;
}

function buildRecipeContext(userText, history = []) {
  if (!CONG_THUC_DATA) return '';
  let query = String(userText || '').trim();
  const normSelf = _stripTonesForRecipe(query);

  if (!_hasRecipeSignal(query)) {
    if (query.length <= 80 && FOLLOWUP_RECIPE_RE.test(normSelf) && Array.isArray(history)) {
      const lastUser = [...history].reverse().find((m) => m && m.role === 'user');
      if (lastUser && _hasRecipeSignal(lastUser.text)) {
        query = lastUser.text + ' ' + query;
      } else {
        return '';
      }
    } else {
      return '';
    }
  }

  const normQ = _stripTonesForRecipe(query);
  if (!RECIPE_ENTRIES.length || BROAD_RECIPE_RE.test(normQ)) {
    return RECIPE_RULES_HEAD + '\n=== CÔNG THỨC RÚT GỌN ===\n' + RECIPE_COMPACT + '\n=== HẾT ===\n';
  }

  const rawTokens = normQ.match(/[a-z0-9]+/g) || [];
  const tokens = [...new Set(rawTokens.filter((w) => w.length >= 2 && !RECIPE_STOP_WORDS.has(w)))];
  const scored = [];

  for (const e of RECIPE_ENTRIES) {
    let score = 0;
    for (const w of tokens) {
      const tRe = new RegExp('(?:^|[^a-z0-9])' + w + '(?=$|[^a-z0-9])');
      const inTitle = tRe.test(e.normTitle);
      const inBody = tRe.test(e.normBody);
      if (w === 'tra') {
        if (inTitle) score += 0.3;
      } else {
        if (inTitle) score += 4;
        else if (inBody) score += 1;
      }
    }
    for (let i = 0; i < tokens.length - 1; i++) {
      const pair = tokens[i] + ' ' + tokens[i + 1];
      if (e.normTitle.includes(pair)) score += 3;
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
  const pairs = [['II.2', 'V.4'], ['II.3', 'V.3']];
  for (const [a, b] of pairs) {
    if (picked.has(a) && RECIPE_BY_ID.has(b)) picked.set(b, RECIPE_BY_ID.get(b));
    if (picked.has(b) && RECIPE_BY_ID.has(a)) picked.set(a, RECIPE_BY_ID.get(a));
  }

  // Đính kèm công thức nền (Phần 0) nếu món được chọn có nhắc đến
  const combined = [...picked.values()].map((e) => e.normBody).join(' ');
  const baseMap = [
    ['0.1', 'tra dao'],
    ['0.2', 'hibiscus'],
    ['0.3', 'tra sua'],
    ['0.4', 'tra hoa qua'],
    ['0.5', 'tra nhai'],
    ['0.5', 'tra lai'],
    ['0.6', 'nuoc duong'],
    ['0.7', 'kem man'],
  ];
  for (const [baseId, kw] of baseMap) {
    if (!picked.has(baseId) && combined.includes(kw) && RECIPE_BY_ID.has(baseId)) {
      picked.set(baseId, RECIPE_BY_ID.get(baseId));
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

// ai.js — Module Gemini AI trung tâm cho Bot GeminiPro
// Dùng fetch có sẵn trên Node 18+, không cần cài thêm thư viện.

const getApiKey = () => (process.env.GEMINI_API_KEY || '').trim();
const getModel = () => (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();

// Bộ nhớ tạm trong RAM (giới hạn dung lượng để nhẹ RAM trên Render Free)
const chatHistories = new Map();   // chatId -> [{ role, text }]
const groupBuffers = new Map();    // chatId -> [{ sender, text, time }]
const chatModes = new Map();       // chatId -> 'haihuoc' | 'nghiemtuc' | 'nguoithay'
const cooldowns = new Map();       // userId -> timestamp lần gọi cuối
        // `${userId}:${dateKey}` -> text
       // chatId -> { answer, aliases, hints, hintIndex, startedAt, starter }
      // chatId -> { type, question, options, answer, aliases, hint, explanation, answeredUsers, hintUsed }
     // chatId -> Map(userId -> { name, score })

function safeSet(map, key, value, maxSize = 100) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxSize) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
}

function hasAI() {
  return Boolean(getApiKey());
}

function trimForZalo(text, maxLen = 1800) {
  const s = String(text || '').replace(/\*\*/g, '').trim();
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen - 15).trimEnd() + '\n...(rút gọn)';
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

function canCallAI(userId, cooldownMs = 2500) {
  if (!userId) return true;
  const key = String(userId);
  const now = Date.now();
  const last = cooldowns.get(key) || 0;
  if (now - last < cooldownMs) return false;
  safeSet(cooldowns, key, now, 300);
  return true;
}

// ---------- Luật chơi chuẩn gửi trước khi bắt đầu mỗi game ----------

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

function _origBaseSystemInstruction(chatId, extra = '') {
  const mode = getMode(chatId);
  return [
    'Bạn là "Bot GeminiPro", trợ lý ảo chạy trong nhóm chat Zalo bằng tiếng Việt, phục vụ chung cho tất cả mọi người.',
    MODE_PROMPTS[mode],
    'Trả lời gọn gàng, dễ đọc trên điện thoại Zalo. Không dùng dấu ** để in đậm, không dùng bảng Markdown.',
    extra,
  ].filter(Boolean).join('\n');
}

// ---------- Lưu tạm tin nhắn nhóm cho /tomtat ----------
function recordGroupMessage(chatId, senderName, text) {
  const t = String(text || '').trim();
  if (!t || t.startsWith('/')) return;
  const key = String(chatId);
  const list = groupBuffers.get(key) || [];
  list.push({
    sender: senderName || 'Thành viên',
    text: t.slice(0, 300),
    time: new Date().toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Ho_Chi_Minh',
    }),
  });
  while (list.length > 50) list.shift();
  safeSet(groupBuffers, key, list, 60);
}

function clearHistory(chatId) {
  chatHistories.delete(String(chatId));
}

// ---------- Hàm gọi Gemini REST API lõi ----------
function extractJson(raw) {
  if (!raw) return null;
  const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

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
      maxOutputTokens: options.maxTokens ?? 1400,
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
  const retryDelayMs = options.retryDelayMs ?? 800;
  const timeoutMs = options.timeoutMs ?? 9000;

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
          console.warn('[Gemini] Tự thử lại sau ' + retryDelayMs + 'ms...');
          await new Promise((r) => setTimeout(r, retryDelayMs));
          continue;
        }
        return null;
      }

      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts
        .filter((p) => p && typeof p.text === 'string' && !p.thought)
        .map((p) => p.text)
        .join('')
        .trim();

      return text || null;
    } catch (err) {
      console.error('[Gemini lỗi] (lần ' + (attempt + 1) + '):', err.message);
      if (attempt < maxRetries) {
        console.warn('[Gemini] Tự thử lại sau ' + retryDelayMs + 'ms...');
        await new Promise((r) => setTimeout(r, retryDelayMs));
        continue;
      }
      return null;
    }
  }
  return null;
}

// ---------- 1. Chat tự do / lệnh /ai (nhớ 10 lượt hội thoại) ----------
async function chatWithAI(chatId, userName, userText) {
  const key = String(chatId);
  const hist = chatHistories.get(key) || [];
  const formattedUser = userName ? `${userName}: ${userText}` : userText;

  const contents = [
    ...hist.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
    { role: 'user', parts: [{ text: formattedUser }] },
  ];

  const recipeCtx = buildRecipeContext(userText, hist);
  if (recipeCtx) console.log('[AI] Đính kèm công thức rút gọn (' + recipeCtx.length + ' ký tự):', String(userText).slice(0, 50));
  const reply = await callGemini('', {
    contents,
    systemInstruction: baseSystemInstruction(
      chatId,
      'Trả lời đúng trọng tâm, dí dỏm vừa phải, ngắn gọn dưới 180 từ trừ khi người dùng yêu cầu viết dài.'
    ) + recipeCtx,
    maxTokens: recipeCtx ? 1000 : 700,
    temperature: 0.9,
  });

  if (!reply) return null;

  hist.push({ role: 'user', text: formattedUser });
  hist.push({ role: 'model', text: reply });
  while (hist.length > 6) hist.shift();
  safeSet(chatHistories, key, hist, 60);

  return trimForZalo(reply);
}

// ---------- 2. Tóm tắt tin nhắn nhóm (/tomtat) ----------

// ---------- 3. Nối từ tiếng Việt bằng AI (/noitu) ----------

// ---------- 4. Rút quẻ vui cố định theo ngày (/boi) ----------

// ---------- 5. Bình luận hài hước cho /chon, /chia, /dongxu, /gio ----------

async function commentGio(chatId, timeStr, solarText, lunarText, hour) {
  return callGemini(
    `Bây giờ là ${timeStr} (${hour}h), ${solarText}, âm lịch ${lunarText}.
Viết ĐÚNG 1 câu nhắc nhở hoặc chào đúng khung giờ kiểu vui tính, tự nhiên (dưới 20 từ, không cần lặp lại ngày tháng).`,
    { systemInstruction: baseSystemInstruction(chatId), temperature: 0.95, maxTokens: 350, timeoutMs: 6000 }
  );
}

// ---------- 6. Thời tiết (/thoitiet) & Bản tin 06:00 sáng (dành chung cho mọi người) ----------
async function formatWeatherWithAI(chatId, rawWeatherText) {
  const reply = await callGemini(
    `Dưới đây là số liệu thời tiết thật (TUYỆT ĐỐI không tự bịa hay thay đổi bất kỳ con số nào):\n\n${rawWeatherText}\n\nHãy trình bày lại gọn đẹp trên Zalo và thêm 1–2 câu lời khuyên thực tế pha chút hài hước (mặc đồ, áo mưa, đi lại...).`,
    {
      systemInstruction: baseSystemInstruction(chatId),
      temperature: 0.7,
      maxTokens: 600,
      timeoutMs: 10000,
    }
  );
  return reply ? trimForZalo(reply) : null;
}

async function formatMorningDigestWithAI(rawDigestText, solarText = '', lunarText = '') {
  const reply = await callGemini(
    `Hãy biên tập bản tin Zalo 06:00 sáng dành chung cho tất cả mọi người từ dữ liệu thật dưới đây (TUYỆT ĐỐI giữ nguyên mọi con số nhiệt độ, độ ẩm, % mưa, ngày tháng, âm lịch; không tự bịa số liệu):\n\nDương lịch: ${solarText}\nÂm lịch: ${lunarText}\n${rawDigestText}\n\nBản tin gồm đúng 4 phần ngắn gọn, trình bày đẹp bằng emoji:\n1. Lời chào buổi sáng vui vẻ, hài hước nhẹ theo đúng thứ/ngày.\n2. Tóm tắt thời tiết Sáng – Trưa – Chiều – Tối kèm lời khuyên thực tế (áo khoác, áo mưa, nắng nóng...).\n3. Góc thú vị mỗi sáng: 1 sự thật hay ho hoặc mẹo vặt đời sống ngắn gọn hợp với mọi lứa tuổi.\n4. 1 câu chúc ngày mới tích cực, dí dỏm.\n\nGiữ tổng độ dài dưới 260 từ.`,
    {
      systemInstruction: 'Bạn là Bot GeminiPro, giọng văn tươi tỉnh, gần gũi, hài hước duyên dáng, phù hợp cho cả nhóm chat nói chung. Không dùng dấu ** hay bảng Markdown.',
      temperature: 0.8,
      maxTokens: 1800,
      timeoutMs: 15000,
    }
  );
  return reply ? trimForZalo(reply) : null;
}

// ---------- 7. Mini-game Đoán từ / Suy luận (/doan) ----------

// ---------- 8. Mini-game Đố vui / Đố mẹo (/dovui & /bxh) ----------

// ---------- 9. Tiện ích chung (/dich, /tinh, /viet) ----------

module.exports = {
  hasAI,
  canCallAI,
  recordGroupMessage,
  setMode,
  getMode,
  clearHistory,
  trimForZalo,
  chatWithAI,
  commentGio,
  formatWeatherWithAI,
  formatMorningDigestWithAI,
};
