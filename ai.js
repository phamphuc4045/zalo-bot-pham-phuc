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
const boiCache = new Map();        // `${userId}:${dateKey}` -> text
const doanGames = new Map();       // chatId -> { answer, aliases, hints, hintIndex, startedAt, starter }
const dovuiGames = new Map();      // chatId -> { type, question, options, answer, aliases, hint, explanation, answeredUsers, hintUsed }
const dovuiScores = new Map();     // chatId -> Map(userId -> { name, score })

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
const GAME_RULES = {
  noitu: [
    '📜 LUẬT CHƠI NỐI TỪ',
    '• Mỗi lượt đánh 1 từ ghép/cụm từ 2 tiếng tiếng Việt có nghĩa.',
    '• Tiếng đầu của từ sau phải trùng tiếng cuối của từ trước (VD: con gà -> gà rừng).',
    '• Không được lặp lại từ đã chơi trong ván.',
    '• Gõ /dungnoitu nếu muốn nghỉ giữa chừng.',
    '• Ai bí từ hoặc chế từ vô nghĩa là thua nha!',
  ].join('\n'),

  doan: [
    '📜 LUẬT CHƠI ĐOÁN TỪ',
    '• Bot nghĩ ra 1 từ bí mật (đồ vật, món ăn, địa danh, con vật...) và đưa ra tối đa 3 gợi ý.',
    '• Mọi người reply tin nhắn của bot (hoặc tag bot) để gửi đáp án — đoán thoải mái không giới hạn lượt.',
    '• Bí quá thì gõ /goiy để mở gợi ý tiếp theo, hoặc /dapan để lật bài.',
    '• Ai đoán trúng (hoặc đúng ý gần chuẩn) trước sẽ thắng!',
  ].join('\n'),

  dovui: [
    '📜 LUẬT CHƠI ĐỐ VUI',
    '• Chế độ trắc nghiệm (/dovui): Gõ A, B, C hoặc D (hoặc reply tin bot). Mỗi người chỉ được chốt 1 đáp án mỗi câu!',
    '• Chế độ đố mẹo (/dovui meo): Cả nhóm gửi đáp án tự do bằng cách reply tin bot.',
    '• Ai trả lời đúng đầu tiên được +1 điểm vào bảng xếp hạng (/bxh).',
    '• Gõ /goiy để xem gợi ý hoặc /dapan để mở đáp án khi cả nhóm bó tay.',
  ].join('\n'),

  chon: '📜 LUẬT CHƠI BỐC THĂM: Gõ /chon A, B, C — Bot chọn ngẫu nhiên 1 mục kèm lời phán của MC.',
  chia: '📜 LUẬT CHƠI CHIA ĐỘI: Gõ /chia [số đội] Tên 1, Tên 2, ... — Bot chia đều và đặt tên đội cực lầy.',
  dongxu: '📜 LUẬT CHƠI TUNG ĐỒNG XU: Gõ /dongxu [câu hỏi] — Sấp hay Ngửa do định mệnh và bot phán.',
  boi: '📜 LUẬT RÚT QUẺ: Gõ /boi — Mỗi người 1 quẻ cố định mỗi ngày, chỉ mang tính giải trí vui vẻ.',
};

function getGameRules(gameName) {
  const k = normalizeText(gameName).replace(/^\//, '').replace(/\s+/g, '');
  if (GAME_RULES[k]) return GAME_RULES[k];
  return [
    GAME_RULES.noitu,
    '',
    GAME_RULES.doan,
    '',
    GAME_RULES.dovui,
  ].join('\n');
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
async function summarizeChat(chatId) {
  const list = groupBuffers.get(String(chatId)) || [];
  if (list.length < 3) {
    return 'Nhóm chưa có đủ tin nhắn gần đây để hóng hộ (cần ít nhất 3 tin).';
  }
  const transcript = list.map((m) => `[${m.time}] ${m.sender}: ${m.text}`).join('\n');
  const reply = await callGemini(
    `Hãy tóm tắt đoạn chat Zalo dưới đây thành 3–5 gạch đầu dòng ngắn gọn, vui vẻ nhẹ nhàng, nêu rõ ý chính và ai nhắc chuyện gì:\n\n${transcript}`,
    {
      systemInstruction: baseSystemInstruction(chatId, 'Chỉ tóm tắt đúng nội dung có trong đoạn chat, không bịa thêm.'),
      temperature: 0.35,
      maxTokens: 1200,
    }
  );
  return reply ? `📝 Tóm tắt ${list.length} tin gần nhất:\n${trimForZalo(reply)}` : null;
}

// ---------- 3. Nối từ tiếng Việt bằng AI (/noitu) ----------
async function checkAndReplyNoitu(prevWord, userWord, usedWordsIterable = []) {
  if (!hasAI()) return null;
  const userNorm = String(userWord || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const userParts = userNorm.split(' ');
  if (userParts.length !== 2) {
    return { valid: false, reason: 'Từ nối cần đúng 2 tiếng nha!' };
  }

  const usedArr = Array.from(usedWordsIterable).map((w) => String(w).toLowerCase());
  const usedSet = new Set(usedArr);
  usedSet.add(userNorm);

  if (prevWord) {
    const prevLast = String(prevWord).trim().toLowerCase().split(/\s+/).pop();
    if (userParts[0] !== prevLast) {
      return { valid: false, reason: `Sai luật rồi, từ của bạn phải bắt đầu bằng "${prevLast}" nha!` };
    }
  }

  const needStart = userParts[1];
  const recentUsed = usedArr.slice(-40).join(', ');

  const raw = await callGemini(
    `Trò chơi nối từ 2 tiếng tiếng Việt.
Từ người chơi vừa đánh: "${userNorm}".
Danh sách từ đã dùng (không được lặp lại): ${recentUsed || '(chưa có)'}.
Yêu cầu:
1. Kiểm tra "${userNorm}" có phải từ ghép/cụm từ 2 tiếng tiếng Việt có nghĩa phổ thông hay không.
2. Nếu hợp lệ, tìm 1 từ ghép 2 tiếng tiếng Việt có nghĩa phổ thông, bắt đầu bằng "${needStart}", KHÔNG nằm trong danh sách đã dùng. Nếu không tìm được thì đặt botWord = "".
Trả về JSON đúng mẫu: {"valid":true,"reason":"câu trêu/nhận xét hài hước dưới 15 từ","botWord":"từ nối"}`,
    {
      json: true,
      temperature: 0.6,
      maxTokens: 800,
      timeoutMs: 9000,
    }
  );

  const parsed = extractJson(raw);
  if (!parsed || typeof parsed.valid !== 'boolean') return null;

  let botWord = String(parsed.botWord || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (botWord) {
    const bp = botWord.split(' ');
    if (bp.length !== 2 || bp[0] !== needStart || usedSet.has(botWord)) {
      botWord = '';
    }
  }

  return {
    valid: parsed.valid,
    reason: String(parsed.reason || '').trim(),
    botWord,
  };
}

// ---------- 4. Rút quẻ vui cố định theo ngày (/boi) ----------
async function generateBoi(userId, userName, dateKey, lunarText, chatId) {
  const cacheKey = `${userId || 'anon'}:${dateKey}`;
  if (boiCache.has(cacheKey)) return boiCache.get(cacheKey);

  const reply = await callGemini(
    `Gieo 1 quẻ vui đầu ngày cho "${userName || 'bạn'}" (ngày dương: ${dateKey}, âm lịch: ${lunarText || 'hôm nay'}).
Gồm:
- Tên quẻ (VD: Đại Cát / Trung Cát / Tiểu Cát / Bình An / Hơi Xu)
- 1 dòng vui về Công việc / Học tập
- 1 dòng vui về Tiền bạc
- 1 dòng vui về Tình duyên / Quan hệ
- Con số may mắn (00–99) & 1 lời khuyên hài hước, duyên dáng.
Dưới 140 từ, dùng emoji vừa phải.`,
    {
      systemInstruction: baseSystemInstruction(chatId, 'Đây chỉ là quẻ giải trí cho mọi người cười vui.'),
      temperature: 0.95,
      maxTokens: 1200,
    }
  );

  if (!reply) return null;
  const result = trimForZalo(reply);
  safeSet(boiCache, cacheKey, result, 200);
  return result;
}

// ---------- 5. Bình luận hài hước cho /chon, /chia, /dongxu, /gio ----------
async function commentChon(chatId, items, picked, context = '') {
  return callGemini(
    `Bốc thăm ngẫu nhiên từ [${items.join(', ')}]${context ? ` (bối cảnh: ${context})` : ''} và kết quả trúng là: "${picked}".
Viết ĐÚNG 1 câu bình luận MC hài hước, duyên dáng (dưới 25 từ).`,
    { systemInstruction: baseSystemInstruction(chatId), temperature: 0.95, maxTokens: 400, timeoutMs: 7000 }
  );
}

async function commentChia(chatId, teams) {
  const text = teams.map((t, i) => `Đội ${i + 1}: ${t.join(', ')}`).join('\n');
  return callGemini(
    `Kết quả chia đội:\n${text}\nHãy đặt cho mỗi đội 1 cái tên thật ngầu hoặc lầy lội rồi viết 1 câu cà khịa nhẹ trước trận. Tổng cộng dưới 100 từ.`,
    { systemInstruction: baseSystemInstruction(chatId), temperature: 0.95, maxTokens: 800, timeoutMs: 8000 }
  );
}

async function commentDongxu(chatId, result, question = '') {
  return callGemini(
    `Tung đồng xu được "${result}"${question ? ` cho câu hỏi: "${question}"` : ''}.
Hãy phán ĐÚNG 1 câu thật hài hước ngắn gọn (dưới 25 từ).`,
    { systemInstruction: baseSystemInstruction(chatId), temperature: 0.95, maxTokens: 400, timeoutMs: 7000 }
  );
}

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
function hasActiveDoanGame(chatId) {
  return doanGames.has(String(chatId));
}

async function startDoanGame(chatId, userName, topic = 'ngẫu nhiên (đồ vật, món ăn, địa danh hoặc động vật quen thuộc)') {
  const raw = await callGemini(
    `Tạo 1 câu đố đoán từ bằng tiếng Việt vừa thú vị vừa dễ hiểu cho mọi người, chủ đề: ${topic}.
Trả về JSON đúng mẫu:
{
  "answer": "đáp án ngắn 1-3 từ",
  "aliases": ["cách gọi khác nếu có"],
  "hints": [
    "gợi ý 1 khá mơ hồ nhưng vui vui",
    "gợi ý 2 rõ hơn về đặc điểm/công dụng",
    "gợi ý 3 rất sát đáp án nhưng không nói thẳng tên"
  ]
}`,
    { json: true, temperature: 0.95, maxTokens: 900, timeoutMs: 10000 }
  );

  const parsed = extractJson(raw);
  if (!parsed || !parsed.answer || !Array.isArray(parsed.hints) || parsed.hints.length < 2) {
    return null;
  }

  const game = {
    answer: String(parsed.answer).trim(),
    aliases: Array.isArray(parsed.aliases) ? parsed.aliases.map((x) => String(x).trim()) : [],
    hints: parsed.hints.slice(0, 3).map((x) => String(x).trim()),
    hintIndex: 0,
    startedAt: Date.now(),
    starter: userName || 'Thành viên',
  };
  safeSet(doanGames, String(chatId), game, 60);

  const rules = GAME_RULES.doan;
  const question = `🎯 ĐOÁN TỪ BẮT ĐẦU!\nGợi ý 1/${game.hints.length}: ${game.hints[0]}`;
  return { rules, question, fullText: `${rules}\n\n${question}` };
}

function getDoanHint(chatId) {
  const game = doanGames.get(String(chatId));
  if (!game) return null;
  if (game.hintIndex >= game.hints.length - 1) {
    return `Hết gợi ý rồi nha! Gợi ý cuối (${game.hints.length}/${game.hints.length}): ${game.hints[game.hints.length - 1]}`;
  }
  game.hintIndex += 1;
  return `💡 Gợi ý ${game.hintIndex + 1}/${game.hints.length}: ${game.hints[game.hintIndex]}`;
}

function revealDoanGame(chatId) {
  const game = doanGames.get(String(chatId));
  if (!game) return null;
  doanGames.delete(String(chatId));
  return `🔓 Mở bài game Đoán từ! Đáp án là: ${game.answer}`;
}

async function judgeDoanGuess(chatId, userName, guess) {
  const key = String(chatId);
  const game = doanGames.get(key);
  if (!game) return null;

  const gNorm = normalizeText(guess);
  const validAnswers = [game.answer, ...game.aliases].map(normalizeText);
  if (validAnswers.some((a) => a && gNorm === a)) {
    doanGames.delete(key);
    return { correct: true, message: `🎉 Quá đỉnh ${userName}! Đáp án chính là "${game.answer}"!` };
  }

  const raw = await callGemini(
    `Mini-game đoán từ. Đáp án đúng: "${game.answer}" (chấp nhận thêm: ${game.aliases.join(', ') || 'không'}).
Người chơi "${userName}" đoán: "${guess}".
Nếu đoán đúng ý hoặc chỉ sai dấu/chính tả nhẹ thì coi là correct=true. Nếu chưa đúng thì trêu/khích lệ ngắn hài hước.
Trả về JSON: {"correct":false,"comment":"phản hồi hài hước dưới 15 từ, KHÔNG làm lộ đáp án"}`,
    { json: true, temperature: 0.5, maxTokens: 500, timeoutMs: 7000 }
  );

  const parsed = extractJson(raw);
  if (parsed?.correct) {
    doanGames.delete(key);
    return { correct: true, message: `🎉 Chính xác ${userName}! Đáp án là "${game.answer}"!` };
  }
  return {
    correct: false,
    message: parsed?.comment ? `${userName}: ${parsed.comment}` : `${userName}: Trật rồi nha, đoán lại đi!`,
  };
}

// ---------- 8. Mini-game Đố vui / Đố mẹo (/dovui & /bxh) ----------
function hasActiveDovuiGame(chatId) {
  return dovuiGames.has(String(chatId));
}

function addDovuiScore(chatId, userId, userName) {
  const cKey = String(chatId);
  const uKey = String(userId || userName || 'anon');
  let board = dovuiScores.get(cKey);
  if (!board) {
    board = new Map();
    safeSet(dovuiScores, cKey, board, 60);
  }
  const prev = board.get(uKey) || { name: userName || 'Thành viên', score: 0 };
  prev.name = userName || prev.name;
  prev.score += 1;
  board.set(uKey, prev);
  return prev.score;
}

function getDovuiScoreboard(chatId) {
  const board = dovuiScores.get(String(chatId));
  if (!board || board.size === 0) {
    return '🏆 Chưa ai ghi điểm Đố vui cả. Gõ /dovui để mở bát nào!';
  }
  const sorted = Array.from(board.values()).sort((a, b) => b.score - a.score).slice(0, 10);
  const medals = ['🥇', '🥈', '🥉'];
  const lines = sorted.map((p, i) => `${medals[i] || `${i + 1}.`} ${p.name}: ${p.score} điểm`);
  return `🏆 BẢNG XẾP HẠNG ĐỐ VUI\n${lines.join('\n')}`;
}

async function startDovuiGame(chatId, userName, arg = '') {
  const argNorm = normalizeText(arg);
  const isMeo = /\b(meo|tudo|hai|dovuimeo)\b/.test(argNorm);
  const cleanTopic = arg.replace(/\b(meo|mẹo|tudo|tự do)\b/gi, '').trim();

  const prompt = isMeo
    ? `Tạo 1 câu ĐỐ MẸO / ĐỐ VUI dân gian hoặc hiện đại bằng tiếng Việt thật hài hước, thú vị${cleanTopic ? ` liên quan tới "${cleanTopic}"` : ''}. Không quá khó, mọi người nghe đáp án phải bật cười.
Trả về JSON đúng mẫu:
{
  "type": "meo",
  "question": "nội dung câu đố",
  "answer": "đáp án ngắn gọn",
  "aliases": ["cách diễn đạt tương đương nếu có"],
  "hint": "gợi ý vui không lộ đáp án",
  "explanation": "giải thích ngắn hài hước 1 câu"
}`
    : `Tạo 1 câu hỏi ĐỐ VUI trắc nghiệm A/B/C/D bằng tiếng Việt thật thú vị, phù hợp mọi lứa tuổi${cleanTopic ? ` về chủ đề "${cleanTopic}"` : ' (ngẫu nhiên: đời sống, khoa học vui, địa lý, văn hóa, ẩm thực, lịch sử)'}. Đảm bảo chính xác tuyệt đối, chỉ có 1 đáp án đúng.
Trả về JSON đúng mẫu:
{
  "type": "tracnghiem",
  "question": "nội dung câu hỏi",
  "options": {"A": "...", "B": "...", "C": "...", "D": "..."},
  "answer": "A",
  "hint": "gợi ý ngắn giúp loại trừ",
  "explanation": "giải thích ngắn gọn pha chút hài hước 1-2 câu"
}`;

  const raw = await callGemini(prompt, {
    json: true,
    temperature: 0.95,
    maxTokens: 1000,
    timeoutMs: 10000,
  });

  const parsed = extractJson(raw);
  if (!parsed || !parsed.question || !parsed.answer) return null;

  let game;
  let questionText;

  if (isMeo || parsed.type === 'meo') {
    game = {
      type: 'meo',
      question: String(parsed.question).trim(),
      options: null,
      answer: String(parsed.answer).trim(),
      aliases: Array.isArray(parsed.aliases) ? parsed.aliases.map((x) => String(x).trim()) : [],
      hint: String(parsed.hint || '').trim(),
      explanation: String(parsed.explanation || '').trim(),
      answeredUsers: new Set(),
      hintUsed: false,
    };
    questionText = `🧩 ĐỐ MẸO:\n${game.question}\n\n(Reply tin này để gửi đáp án!)`;
  } else {
    const opts = parsed.options || {};
    const ans = String(parsed.answer).trim().toUpperCase().slice(0, 1);
    if (!['A', 'B', 'C', 'D'].every((k) => opts[k]) || !['A', 'B', 'C', 'D'].includes(ans)) {
      return null;
    }
    game = {
      type: 'tracnghiem',
      question: String(parsed.question).trim(),
      options: {
        A: String(opts.A).trim(),
        B: String(opts.B).trim(),
        C: String(opts.C).trim(),
        D: String(opts.D).trim(),
      },
      answer: ans,
      aliases: [],
      hint: String(parsed.hint || '').trim(),
      explanation: String(parsed.explanation || '').trim(),
      answeredUsers: new Set(),
      hintUsed: false,
    };
    questionText = [
      '🧠 ĐỐ VUI TRẮC NGHIỆM:',
      game.question,
      `A. ${game.options.A}`,
      `B. ${game.options.B}`,
      `C. ${game.options.C}`,
      `D. ${game.options.D}`,
      '',
      '(Gõ A, B, C hoặc D để chốt đáp án — mỗi người 1 lượt!)',
    ].join('\n');
  }

  safeSet(dovuiGames, String(chatId), game, 60);
  const rules = GAME_RULES.dovui;
  return { rules, question: questionText, fullText: `${rules}\n\n${questionText}` };
}

function getDovuiHint(chatId) {
  const game = dovuiGames.get(String(chatId));
  if (!game) return null;
  game.hintUsed = true;
  return game.hint ? `💡 Gợi ý: ${game.hint}` : 'Câu này không có gợi ý, tự động não đi nha!';
}

function revealDovuiGame(chatId) {
  const game = dovuiGames.get(String(chatId));
  if (!game) return null;
  dovuiGames.delete(String(chatId));
  const ansDisplay = game.type === 'tracnghiem'
    ? `${game.answer}. ${game.options[game.answer]}`
    : game.answer;
  return `🔓 Đáp án Đố vui: ${ansDisplay}${game.explanation ? `\n${game.explanation}` : ''}`;
}

async function judgeDovuiAnswer(chatId, userId, userName, guess, isReplyToBot = false) {
  const key = String(chatId);
  const game = dovuiGames.get(key);
  if (!game) return { handled: false };

  const gNorm = normalizeText(guess);
  const uKey = String(userId || userName || 'anon');

  if (game.type === 'tracnghiem') {
    let picked = null;
    const m = gNorm.match(/^(?:dap an|chon|minh chon|em chon|anh chon|toi chon)?\s*([abcd])(?:\s|[.,!)]|$)/);
    if (m) {
      picked = m[1].toUpperCase();
    } else if (isReplyToBot) {
      for (const letter of ['A', 'B', 'C', 'D']) {
        if (normalizeText(game.options[letter]) === gNorm) {
          picked = letter;
          break;
        }
      }
    }

    if (!picked) {
      if (!isReplyToBot) return { handled: false };
      return { handled: true, correct: false, message: `${userName}: Gõ A, B, C hoặc D thôi nha!` };
    }

    if (game.answeredUsers.has(uKey)) {
      return {
        handled: true,
        correct: false,
        message: `${userName} chốt rồi mà, đừng chơi gian nha 😆 Chờ mọi người trả lời hoặc gõ /dapan!`,
      };
    }
    game.answeredUsers.add(uKey);

    if (picked === game.answer) {
      const score = addDovuiScore(chatId, userId, userName);
      dovuiGames.delete(key);
      return {
        handled: true,
        correct: true,
        message: `🎉 Chuẩn không cần chỉnh! Chúc mừng ${userName} (+1 điểm, tổng: ${score} điểm)!\nĐáp án đúng: ${game.answer}. ${game.options[game.answer]}${game.explanation ? `\n${game.explanation}` : ''}`,
      };
    }

    return {
      handled: true,
      correct: false,
      message: `😅 ${userName} chọn ${picked}... sai lè rồi nha! Ai cứu team đi nào!`,
    };
  }

  // Chế độ Đố mẹo trả lời tự do
  if (!isReplyToBot && gNorm.length > 60) return { handled: false };

  const validAnswers = [game.answer, ...game.aliases].map(normalizeText);
  if (validAnswers.some((a) => a && gNorm === a)) {
    const score = addDovuiScore(chatId, userId, userName);
    dovuiGames.delete(key);
    return {
      handled: true,
      correct: true,
      message: `🎉 Đỉnh của chóp ${userName} (+1 điểm, tổng: ${score} điểm)!\nĐáp án: ${game.answer}${game.explanation ? `\n${game.explanation}` : ''}`,
    };
  }

  const raw = await callGemini(
    `Câu đố mẹo: "${game.question}". Đáp án chuẩn: "${game.answer}" (chấp nhận thêm: ${game.aliases.join(', ') || 'không'}).
Người chơi "${userName}" trả lời: "${guess}".
Nếu đúng ý hoặc chỉ lệch chính tả/dấu nhẹ thì correct=true. Nếu sai thì trêu ngắn hài hước KHÔNG lộ đáp án.
Trả về JSON: {"correct":false,"comment":"câu trêu ngắn dưới 15 từ"}`,
    { json: true, temperature: 0.55, maxTokens: 500, timeoutMs: 7000 }
  );

  const parsed = extractJson(raw);
  if (parsed?.correct) {
    const score = addDovuiScore(chatId, userId, userName);
    dovuiGames.delete(key);
    return {
      handled: true,
      correct: true,
      message: `🎉 Quá chuẩn ${userName} (+1 điểm, tổng: ${score} điểm)!\nĐáp án: ${game.answer}${game.explanation ? `\n${game.explanation}` : ''}`,
    };
  }

  return {
    handled: true,
    correct: false,
    message: parsed?.comment ? `${userName}: ${parsed.comment}` : `${userName}: Chưa trúng rồi, suy nghĩ lầy hơn chút nữa xem!`,
  };
}

// ---------- 9. Tiện ích chung (/dich, /tinh, /viet) ----------
async function translateText(chatId, text) {
  const reply = await callGemini(
    `Dịch đoạn sau một cách tự nhiên. Nếu người dùng không ghi rõ ngôn ngữ đích: tiếng Việt thì dịch sang tiếng Anh; ngôn ngữ khác thì dịch sang tiếng Việt.\n\n"${text}"`,
    { systemInstruction: baseSystemInstruction(chatId), temperature: 0.3, maxTokens: 1200 }
  );
  return reply ? trimForZalo(reply) : null;
}

async function splitBill(chatId, description) {
  const reply = await callGemini(
    `Tính toán chia tiền chính xác từng bước và chốt số tiền mỗi người phải trả (đơn vị VNĐ) cho tình huống sau. Kiểm tra tổng cộng khớp 100%, cuối cùng thêm 1 câu chốt vui nhẹ:\n\n${description}`,
    { systemInstruction: 'Bạn là thủ quỹ vui tính nhưng tính toán tuyệt đối chính xác. Không dùng dấu ** hay bảng Markdown.', temperature: 0.1, maxTokens: 1200 }
  );
  return reply ? trimForZalo(reply) : null;
}

async function draftMessage(chatId, request) {
  const reply = await callGemini(
    `Viết giúp nội dung sau, tự nhiên và copy-paste dùng được ngay:\n\n${request}`,
    { systemInstruction: baseSystemInstruction(chatId), temperature: 0.85, maxTokens: 1200 }
  );
  return reply ? trimForZalo(reply) : null;
}

module.exports = {
  hasAI,
  canCallAI,
  recordGroupMessage,
  setMode,
  getMode,
  clearHistory,
  trimForZalo,
  GAME_RULES,
  getGameRules,
  chatWithAI,
  summarizeChat,
  checkAndReplyNoitu,
  generateBoi,
  commentChon,
  commentChia,
  commentDongxu,
  commentGio,
  formatWeatherWithAI,
  formatMorningDigestWithAI,
  hasActiveDoanGame,
  startDoanGame,
  getDoanHint,
  judgeDoanGuess,
  revealDoanGame,
  hasActiveDovuiGame,
  startDovuiGame,
  getDovuiHint,
  judgeDovuiAnswer,
  revealDovuiGame,
  getDovuiScoreboard,
  translateText,
  splitBill,
  draftMessage,
};
