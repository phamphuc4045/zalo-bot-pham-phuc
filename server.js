const express = require('express');
const crypto = require('crypto');
const { formatLunar } = require('./lunar');
const { NOITU_WORDS, WORDS_BY_FIRST, RIDDLES } = require('./words');
const ai = require('./ai');

const app = express();
app.use(express.json({ limit: '1mb' }));

// ====== CẤU HÌNH TỪ BIẾN MÔI TRƯỜNG RENDER ======
const PORT = process.env.PORT || 3000;
const BOT_TOKEN = (process.env.BOT_TOKEN || '').trim();
const SECRET_TOKEN = (process.env.SECRET_TOKEN || '').trim();
const CRON_SECRET = (process.env.CRON_SECRET || '').trim();
const MORNING_CHAT_ID = (process.env.MORNING_CHAT_ID || '').trim();
const BOT_DISPLAY_NAME = (process.env.BOT_NAME || 'Bot by Phạm Phúc').trim();

// Ghim tọa độ trung tâm TP. Hải Dương cũ (nay thuộc Hải Phòng)
const WEATHER_LAT = Number(process.env.WEATHER_LAT || 20.9373);
const WEATHER_LON = Number(process.env.WEATHER_LON || 106.3145);
const WEATHER_LABEL = process.env.WEATHER_LABEL || 'TP. Hải Dương cũ (Hải Phòng)';

const ZALO_API_BASE = BOT_TOKEN
  ? `https://bot-api.zaloplatforms.com/bot${BOT_TOKEN}`
  : '';

// Tên hiển thị/account_name lấy tự động qua getMe khi server khởi động
const knownBotNames = new Set([BOT_DISPLAY_NAME]);

// Bộ nhớ tạm trong RAM cho game đang chơi (không tích điểm, tự dọn sau 30 phút rảnh)
const GAME_TTL_MS = 30 * 60 * 1000;
const noituGames = new Map();
const doansoGames = new Map();
const dovuiGames = new Map();
let lastDigestDate = null;

// ====== DỮ LIỆU VUI ======
const BAU_CUA_ITEMS = ['🍐 Bầu', '🦀 Cua', '🦐 Tôm', '🐟 Cá', '🐓 Gà', '🦌 Nai'];
const RPS_MAP = {
  keo: { label: '✌️ Kéo', beats: 'bao' },
  bua: { label: '✊ Búa', beats: 'keo' },
  bao: { label: '✋ Bao', beats: 'bua' }
};
const LUCKY_COLORS = ['Đen tối giản', 'Trắng tinh khôi', 'Xanh rêu', 'Vàng ấm', 'Xanh dương', 'Xám khói', 'Đỏ gạch'];
const LUCKY_FOODS = ['Bánh đa cua', 'Phở bò', 'Bún chả', 'Cơm rang dưa bò', 'Bánh mì pate trứng', 'Bún đậu mắm tôm', 'Cơm gà xối mỡ', 'Cháo sườn quẩy nóng'];
const LUCKY_ADVICES = [
  'Hôm nay việc khó cứ chia nhỏ ra từng bước là êm.',
  'Coi chừng tốn tiền oan vì mấy món lướt thấy trên mạng.',
  'Chuyện nào bực mình thì hít sâu 5 giây rồi cho qua.',
  'Hôm nay hợp để bắt tay làm một ý tưởng bạn để dành mãi.',
  'Nhớ uống đủ nước và đừng thức quá khuya nhé.',
  'Dễ có kèo rủ đi ăn bất ngờ vào buổi tối!',
  'Một ngày bình yên, không biến cố — vậy là quá ổn rồi.'
];

const WMO_TEXT = {
  0: '☀️ Trời quang',
  1: '🌤️ Ít mây',
  2: '⛅ Mây rải rác',
  3: '☁️ Nhiều mây, âm u',
  45: '🌫️ Có sương mù',
  48: '🌫️ Sương mù dày',
  51: '🌦️ Mưa phùn nhẹ',
  53: '🌦️ Mưa phùn vừa',
  55: '🌧️ Mưa phùn dày',
  56: '🌧️ Mưa phùn lạnh nhẹ',
  57: '🌧️ Mưa phùn lạnh dày',
  61: '🌦️ Mưa nhỏ',
  63: '🌧️ Mưa vừa',
  65: '⛈️ Mưa to',
  66: '🌧️ Mưa lạnh nhẹ',
  67: '🌧️ Mưa lạnh to',
  71: '🌨️ Tuyết nhẹ',
  73: '🌨️ Tuyết vừa',
  75: '🌨️ Tuyết dày',
  77: '🌨️ Hạt tuyết',
  80: '🌦️ Mưa rào nhẹ',
  81: '🌧️ Mưa rào vừa',
  82: '⛈️ Mưa rào rất to',
  85: '🌨️ Mưa tuyết nhẹ',
  86: '🌨️ Mưa tuyết to',
  95: '⛈️ Có dông',
  96: '⛈️ Dông kèm mưa đá',
  99: '⛈️ Dông mạnh kèm mưa đá'
};

// ====== TIỆN ÍCH CHUNG ======
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeText(str) {
  return String(str || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function stripVietnameseTones(str) {
  return normalizeText(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function simpleHash(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function formatUptime(totalSeconds) {
  const sec = Math.floor(totalSeconds);
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const parts = [];
  if (d) parts.push(`${d} ngày`);
  if (h) parts.push(`${h} giờ`);
  if (m) parts.push(`${m} phút`);
  parts.push(`${s} giây`);
  return parts.join(' ');
}

function getVietnamDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(date);

  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour) % 24;
  const dateKey = `${map.year}-${map.month}-${map.day}`;
  const dateDisplay = `${map.day}/${map.month}/${map.year}`;
  const timeStr = `${String(hour).padStart(2, '0')}:${map.minute}:${map.second}`;
  const weekday = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    weekday: 'long'
  }).format(date);

  let greeting = 'Khuya rồi, ngủ sớm nhé';
  if (hour >= 5 && hour < 11) greeting = 'Chào buổi sáng tốt lành';
  else if (hour >= 11 && hour < 14) greeting = 'Buổi trưa vui vẻ, nhớ ăn đầy đủ';
  else if (hour >= 14 && hour < 18) greeting = 'Buổi chiều tỉnh táo nhé';
  else if (hour >= 18 && hour < 22) greeting = 'Chúc buổi tối thư giãn';

  return { year, month, day, hour, dateKey, dateDisplay, timeStr, weekday, greeting };
}

function getClockAndLunarText() {
  const now = getVietnamDateParts();
  const lunar = formatLunar(now.day, now.month, now.year);
  return [
    `🕒 ${now.timeStr} — ${now.greeting}!`,
    `📅 Dương lịch: ${now.weekday}, ${now.dateDisplay}`,
    `🌙 Âm lịch: ${lunar}`
  ].join('\n');
}

function cleanupExpiredGames() {
  const now = Date.now();
  for (const [k, v] of noituGames) {
    if (now - v.updatedAt > GAME_TTL_MS) noituGames.delete(k);
  }
  for (const [k, v] of doansoGames) {
    if (now - v.updatedAt > GAME_TTL_MS) doansoGames.delete(k);
  }
  for (const [k, v] of dovuiGames) {
    if (now - v.updatedAt > GAME_TTL_MS) dovuiGames.delete(k);
  }
}

// Xóa phần @tên bot khi người dùng tag bot trong nhóm chat
function extractCleanText(rawText) {
  let text = String(rawText || '').normalize('NFC').trim();
  if (!text) return '';

  for (const name of knownBotNames) {
    if (!name) continue;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(`@${escaped}\\s*[:,-]?\\s*`, 'gi'), ' ');
  }
  text = text.trim();

  if (/^@[^/]*?(?=\/[a-zA-Z\p{L}])/u.test(text)) {
    text = text.replace(/^@[^/]*?(?=\/[a-zA-Z\p{L}])/u, '').trim();
  }
  return text;
}

// ====== GỌI ZALO BOT API ======
function splitText(text, maxLen = 1900) {
  if (text.length <= maxLen) return [text];
  const chunks = [];
  let remaining = text;
  while (remaining.length > maxLen) {
    let idx = remaining.lastIndexOf('\n', maxLen);
    if (idx < maxLen * 0.5) idx = maxLen;
    chunks.push(remaining.slice(0, idx).trimEnd());
    remaining = remaining.slice(idx).trimStart();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

async function callZaloApi(method, payload = {}) {
  if (!ZALO_API_BASE) {
    console.warn(`[Zalo API] Thiếu BOT_TOKEN, bỏ qua ${method}`);
    return null;
  }
  const response = await fetch(`${ZALO_API_BASE}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000)
  });

  const data = await response.json().catch(() => ({ ok: false, description: 'Invalid JSON' }));
  if (!data.ok) {
    console.error(`[Zalo API lỗi] ${method} -> code=${data.error_code} | ${data.description || response.status}`);
  }
  return data;
}

async function sendMessage(chatId, text) {
  const chunks = splitText(String(text || '').trim(), 1900);
  let allOk = true;
  for (const chunk of chunks) {
    if (!chunk) continue;
    const res = await callZaloApi('sendMessage', {
      chat_id: String(chatId),
      text: chunk
    });
    if (!res || !res.ok) allOk = false;
  }
  return allOk;
}

async function sendTyping(chatId) {
  try {
    await callZaloApi('sendChatAction', {
      chat_id: String(chatId),
      action: 'typing'
    });
  } catch (_) {
    // Bỏ qua nếu không gửi được trạng thái typing
  }
}

async function fetchBotInfoOnBoot() {
  if (!ZALO_API_BASE) return;
  try {
    const data = await callZaloApi('getMe', {});
    if (data?.ok && data.result) {
      if (data.result.account_name) knownBotNames.add(data.result.account_name);
      console.log(
        `[getMe] Bot sẵn sàng: id=${data.result.id}, account=${data.result.account_name}, type=${data.result.account_type}, can_join_groups=${data.result.can_join_groups}`
      );
    }
  } catch (err) {
    console.warn('[getMe] Không gọi được khi khởi động:', err.message);
  }
}

// ====== THỜI TIẾT OPEN-METEO ======
function describeWmo(code) {
  return WMO_TEXT[code] || `Thời tiết (mã ${code})`;
}

function buildWeatherAdvice({ tMin, tMax, rainMax, windMax, humidity }) {
  const tips = [];
  if (rainMax >= 60) {
    tips.push('☔ Khả năng mưa cao, ra đường nhớ mang áo mưa hoặc ô.');
  } else if (rainMax >= 30) {
    tips.push('🌦️ Có thể có mưa rải rác, thủ sẵn áo mưa cho chắc.');
  }
  if (tMin <= 14) {
    tips.push('🧥 Trời rét, đặc biệt sáng sớm và tối — nhớ mặc ấm.');
  } else if (tMin <= 19) {
    tips.push('🧥 Sáng sớm se lạnh, nên khoác thêm áo mỏng.');
  }
  if (tMax >= 34) {
    tips.push('🧴 Trưa nắng nóng, hạn chế ra ngoài giữa trưa và uống nhiều nước.');
  }
  if (humidity >= 88 && tMax >= 18 && tMax <= 27 && rainMax < 60) {
    tips.push('💧 Độ ẩm rất cao, dễ có sương mù hoặc ẩm nồm.');
  }
  if (windMax >= 30) {
    tips.push('💨 Gió khá mạnh, chú ý khi đi xe máy.');
  }
  if (tips.length === 0) {
    tips.push('✨ Thời tiết khá dễ chịu, thuận lợi đi lại và sinh hoạt.');
  }
  return tips.slice(0, 2).join('\n');
}

async function fetchWeatherData() {
  const params = new URLSearchParams({
    latitude: String(WEATHER_LAT),
    longitude: String(WEATHER_LON),
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m',
    hourly: 'temperature_2m,precipitation_probability,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max',
    timezone: 'Asia/Ho_Chi_Minh',
    forecast_days: '2'
  });
  global.__weatherCache = global.__weatherCache || { data: null, time: 0 };
  if (global.__weatherCache.data && Date.now() - global.__weatherCache.time < 20 * 60 * 1000) {
    return global.__weatherCache.data;
  }
  const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
    const data = await res.json();
    global.__weatherCache = { data, time: Date.now() };
    return data;
  } catch (err) {
    console.error('[Open-Meteo lỗi, chuyển sang wttr.in]:', err.message);
    const res2 = await fetch('https://wttr.in/Hai+Phong?format=j1', {
      headers: { 'User-Agent': 'zalo-bot-pham-phuc/1.0' },
      signal: AbortSignal.timeout(8000)
    });
    if (!res2.ok) throw new Error(`wttr.in HTTP ${res2.status}`);
    const j = await res2.json();
    const cur = j.current_condition[0];
    const mapCode = (c) => {
      const n = Number(c);
      if (n === 113) return 0;
      if (n === 116) return 2;
      if (n === 119 || n === 122) return 3;
      if (n >= 176 && n <= 359) return 61;
      if (n >= 386) return 95;
      return 3;
    };
    const days = j.weather.slice(0, 2);
    const hTemp = [], hPop = [], hCode = [];
    for (const d of days) {
      for (let h = 0; h < 24; h++) {
        const slot = d.hourly[Math.floor(h / 3)] || d.hourly[0];
        hTemp.push(Number(slot.tempC));
        hPop.push(Number(slot.chanceofrain || 0));
        hCode.push(mapCode(slot.weatherCode));
      }
    }
    const data = {
      current: {
        temperature_2m: Number(cur.temp_C),
        relative_humidity_2m: Number(cur.humidity),
        apparent_temperature: Number(cur.FeelsLikeC),
        precipitation: Number(cur.precipMM || 0),
        weather_code: mapCode(cur.weatherCode),
        wind_speed_10m: Number(cur.windspeedKmph || 0)
      },
      hourly: {
        temperature_2m: hTemp,
        precipitation_probability: hPop,
        weather_code: hCode
      },
      daily: {
        weather_code: days.map(d => mapCode(d.hourly[4]?.weatherCode || d.hourly[0].weatherCode)),
        temperature_2m_max: days.map(d => Number(d.maxtempC)),
        temperature_2m_min: days.map(d => Number(d.mintempC)),
        precipitation_probability_max: days.map(d => Math.max(...d.hourly.map(x => Number(x.chanceofrain || 0)))),
        wind_speed_10m_max: days.map(d => Math.max(...d.hourly.map(x => Number(x.windspeedKmph || 0))))
      }
    };
    global.__weatherCache = { data, time: Date.now() };
    return data;
  }
}

function formatDaySlots(hourly, dayOffset) {
  const slots = [
    { label: 'Sáng (06h)', hour: 6 },
    { label: 'Trưa (12h)', hour: 12 },
    { label: 'Chiều (17h)', hour: 17 },
    { label: 'Tối (21h)', hour: 21 }
  ];
  return slots
    .map(({ label, hour }) => {
      const idx = dayOffset * 24 + hour;
      const temp = hourly.temperature_2m?.[idx];
      const rain = hourly.precipitation_probability?.[idx];
      const code = hourly.weather_code?.[idx];
      if (temp === undefined) return null;
      return `• ${label}: ${Math.round(temp)}°C | Mưa ${rain ?? 0}% | ${describeWmo(code)}`;
    })
    .filter(Boolean)
    .join('\n');
}

async function buildWeatherReport(dayOffset = 0, isMorningDigest = false) {
  const data = await fetchWeatherData();
  const c = data.current;
  const d = data.daily;
  const h = data.hourly;

  const tMin = Math.round(d.temperature_2m_min[dayOffset]);
  const tMax = Math.round(d.temperature_2m_max[dayOffset]);
  const rainMax = Math.round(d.precipitation_probability_max[dayOffset] ?? 0);
  const windMax = Math.round(d.wind_speed_10m_max[dayOffset] ?? 0);
  const dailyDesc = describeWmo(d.weather_code[dayOffset]);
  const slotLines = formatDaySlots(h, dayOffset);
  const advice = buildWeatherAdvice({
    tMin,
    tMax,
    rainMax,
    windMax,
    humidity: c.relative_humidity_2m
  });

  if (isMorningDigest) {
    const now = getVietnamDateParts();
    const lunar = formatLunar(now.day, now.month, now.year);
    return [
      '☀️ CHÀO BUỔI SÁNG! (06:00)',
      `📅 ${now.weekday}, ${now.dateDisplay}`,
      `🌙 Âm lịch: ${lunar}`,
      '',
      `📍 Thời tiết ${WEATHER_LABEL}:`,
      `${dailyDesc} | ${tMin}°C – ${tMax}°C`,
      `💧 Hiện tại: ${Math.round(c.temperature_2m)}°C (cảm giác ${Math.round(c.apparent_temperature)}°C), ẩm ${Math.round(c.relative_humidity_2m)}%`,
      `☔ Khả năng mưa cao nhất: ${rainMax}% | 💨 Gió tối đa: ${windMax} km/h`,
      '',
      'Diễn biến trong ngày:',
      slotLines,
      '',
      advice,
      '',
      'Chúc cả nhóm một ngày vui vẻ! (Gõ /menu để xem các trò chơi)'
    ].join('\n');
  }

  if (dayOffset === 1) {
    return [
      `📍 Dự báo NGÀY MAI — ${WEATHER_LABEL}:`,
      `${dailyDesc} | ${tMin}°C – ${tMax}°C`,
      `☔ Khả năng mưa cao nhất: ${rainMax}% | 💨 Gió tối đa: ${windMax} km/h`,
      '',
      slotLines,
      '',
      advice
    ].join('\n');
  }

  return [
    `📍 Thời tiết HIỆN TẠI — ${WEATHER_LABEL}:`,
    `${describeWmo(c.weather_code)} | ${Math.round(c.temperature_2m)}°C (cảm giác ${Math.round(c.apparent_temperature)}°C)`,
    `💧 Độ ẩm: ${Math.round(c.relative_humidity_2m)}% | 💨 Gió: ${Math.round(c.wind_speed_10m)} km/h`,
    `🌡️ Trong ngày: ${tMin}°C – ${tMax}°C | ☔ Mưa cao nhất: ${rainMax}%`,
    '',
    slotLines,
    '',
    advice
  ].join('\n');
}

// ====== CÁC GAME GIẢI TRÍ (KHÔNG TÍCH ĐIỂM) ======
function pickStarterWord() {
  const richWords = NOITU_WORDS.filter((w) => {
    const second = w.split(' ')[1];
    return (WORDS_BY_FIRST.get(second)?.length || 0) >= 2;
  });
  return pickRandom(richWords.length ? richWords : NOITU_WORDS);
}

function handleNoitu(chatId, rawArg, displayName) {
  const arg = normalizeText(rawArg);

  if (['dung', 'dừng', 'stop', 'end', 'huy', 'hủy'].includes(arg)) {
    if (noituGames.delete(chatId)) {
      return '🛑 Đã kết thúc ván Nối từ. Lúc nào rảnh gõ /noitu để chơi lại nhé!';
    }
    return 'Hiện chưa có ván Nối từ nào đang chạy. Gõ /noitu để bắt đầu!';
  }

  if (!arg || ['moi', 'mới', 'start', 'batdau', 'bắt đầu'].includes(arg)) {
    const starter = pickStarterWord();
    const last = starter.split(' ')[1];
    noituGames.set(chatId, {
      lastWord: starter,
      used: new Set([starter]),
      turns: 0,
      updatedAt: Date.now()
    });
    return [
      '🔤 BẮT ĐẦU NỐI TỪ!',
      `Bot mở màn bằng từ: "${starter}"`,
      `👉 Trả lời 1 từ 2 tiếng bắt đầu bằng "${last}".`,
      '(Trong nhóm: reply tin này hoặc tag bot. Gõ /noitu dung để dừng)'
    ].join('\n');
  }

  const parts = arg.split(' ');
  if (parts.length !== 2 || !parts.every((p) => /^[\p{L}]+$/u.test(p))) {
    return 'Nối từ chỉ nhận đúng 2 tiếng tiếng Việt thôi nhé (vd: "hoa hồng"). Gõ /noitu dung nếu muốn dừng.';
  }

  let game = noituGames.get(chatId);
  if (!game) {
    // Cho phép mở màn luôn bằng từ người chơi đưa vào (/noitu con gà)
    game = {
      lastWord: arg,
      used: new Set([arg]),
      turns: 1,
      updatedAt: Date.now()
    };
    noituGames.set(chatId, game);
  } else {
    const expectedFirst = game.lastWord.split(' ')[1];
    if (parts[0] !== expectedFirst) {
      return `Chưa khớp rồi ${displayName}! Từ trước là "${game.lastWord}" — cần bắt đầu bằng "${expectedFirst}".`;
    }
    if (game.used.has(arg)) {
      return `Từ "${arg}" đã dùng rồi! Nghĩ từ khác bắt đầu bằng "${expectedFirst}" nhé.`;
    }
    game.used.add(arg);
    game.lastWord = arg;
    game.turns += 1;
    game.updatedAt = Date.now();
  }

  const nextStart = parts[1];
  const candidates = (WORDS_BY_FIRST.get(nextStart) || []).filter((w) => !game.used.has(w));
  if (candidates.length === 0) {
    const totalTurns = game.turns;
    noituGames.delete(chatId);
    return [
      `🏳️ Bot chịu thua rồi! Không tìm thấy từ nào bắt đầu bằng "${nextStart}".`,
      `🎉 Chúc mừng ${displayName} đã hạ gục bot sau ${totalTurns} lượt nối!`,
      '(Gõ /noitu để mở ván mới)'
    ].join('\n');
  }

  const botWord = pickRandom(candidates);
  const botLast = botWord.split(' ')[1];
  game.used.add(botWord);
  game.lastWord = botWord;
  game.turns += 1;
  game.updatedAt = Date.now();

  return [
    `✅ ${displayName}: "${arg}"`,
    `🤖 Bot nối: "${botWord}"`,
    `👉 Lượt tiếp theo bắt đầu bằng "${botLast}" (đã nối ${game.turns} lượt).`
  ].join('\n');
}

function handleDoanso(chatId, rawArg, displayName) {
  const arg = normalizeText(rawArg);

  if (['dung', 'dừng', 'stop', 'boqua', 'bỏ qua'].includes(arg)) {
    const old = doansoGames.get(chatId);
    doansoGames.delete(chatId);
    return old
      ? `🛑 Đã hủy ván đoán số. Đáp án bí mật là: ${old.target}`
      : 'Hiện chưa có ván đoán số nào đang chạy.';
  }

  let game = doansoGames.get(chatId);
  if (!arg || ['moi', 'mới', 'start'].includes(arg)) {
    const target = Math.floor(Math.random() * 100) + 1;
    doansoGames.set(chatId, { target, attempts: 0, updatedAt: Date.now() });
    return [
      '🔢 ĐOÁN SỐ BÍ MẬT (1 – 100)!',
      'Bot đã giấu 1 số nguyên từ 1 đến 100.',
      'Hãy reply tin này hoặc gõ /doanso <số> để đoán thử! (Gõ /doanso dung để bỏ cuộc)'
    ].join('\n');
  }

  if (!game) {
    return 'Chưa có ván đoán số nào! Gõ /doanso để bắt đầu.';
  }

  const num = Number(arg);
  if (!Number.isInteger(num) || num < 1 || num > 100) {
    return 'Đoán 1 số nguyên từ 1 đến 100 thôi nhé!';
  }

  game.attempts += 1;
  game.updatedAt = Date.now();

  if (num === game.target) {
    const tries = game.attempts;
    doansoGames.delete(chatId);
    return `🎉 Chuẩn xác! Số bí mật là ${num}. ${displayName} chốt hạ sau ${tries} lượt đoán!`;
  }
  if (num < game.target) {
    return `⬆️ ${num} nhỏ quá rồi! (Lượt ${game.attempts})`;
  }
  return `⬇️ ${num} lớn quá rồi! (Lượt ${game.attempts})`;
}

function handleDovui(chatId, rawArg, displayName) {
  const arg = normalizeText(rawArg);

  if (['boqua', 'bỏ qua', 'dapan', 'đáp án', 'stop', 'dung', 'dừng'].includes(arg)) {
    const old = dovuiGames.get(chatId);
    dovuiGames.delete(chatId);
    return old
      ? `📢 Đáp án là: "${old.item.answers[0]}". Gõ /dovui để chơi câu khác nhé!`
      : 'Hiện chưa có câu đố nào đang mở.';
  }

  if (['goiy', 'gợi ý', 'hint'].includes(arg)) {
    const cur = dovuiGames.get(chatId);
    return cur ? `💡 Gợi ý: ${cur.item.hint}` : 'Chưa có câu đố nào. Gõ /dovui để mở câu hỏi!';
  }

  if (!arg || ['moi', 'mới', 'next'].includes(arg)) {
    const item = pickRandom(RIDDLES);
    dovuiGames.set(chatId, { item, updatedAt: Date.now() });
    return [
      item.q,
      '(Reply tin này để trả lời, gõ /dovui goiy để xem gợi ý hoặc /dovui boqua để xem đáp án)'
    ].join('\n');
  }

  const cur = dovuiGames.get(chatId);
  if (!cur) return 'Gõ /dovui để mở câu đố trước nhé!';

  const userClean = stripVietnameseTones(arg);
  const matched = cur.item.answers.some((ans) => stripVietnameseTones(ans) === userClean);
  cur.updatedAt = Date.now();

  if (matched) {
    dovuiGames.delete(chatId);
    return `🎉 Chính xác! Chúc mừng ${displayName}! Đáp án: "${cur.item.answers[0]}".\n(Gõ /dovui để thử câu tiếp theo)`;
  }
  return `❌ "${rawArg}" chưa đúng rồi! Thử lại hoặc gõ /dovui goiy nhé.`;
}

function handleOantuti(rawArg, displayName) {
  const clean = stripVietnameseTones(rawArg);
  let player = null;
  if (clean.includes('keo')) player = 'keo';
  else if (clean.includes('bua')) player = 'bua';
  else if (clean.includes('bao')) player = 'bao';

  if (!player) {
    return 'Chọn 1 trong 3: /oantuti keo | /oantuti bua | /oantuti bao';
  }
  const choices = ['keo', 'bua', 'bao'];
  const bot = pickRandom(choices);

  let outcome = '🤝 Hòa nhau rồi!';
  if (RPS_MAP[player].beats === bot) outcome = `🎉 ${displayName} thắng!`;
  else if (RPS_MAP[bot].beats === player) outcome = '😎 Bot thắng ván này!';

  return `${displayName}: ${RPS_MAP[player].label}  vs  Bot: ${RPS_MAP[bot].label}\n👉 ${outcome}`;
}

function handleChiaDoi(rawArg) {
  const trimmed = rawArg.trim();
  if (!trimmed) {
    return 'Ví dụ: /chia An, Bình, Chi, Dũng (hoặc /chia 3 An, Bình, Chi, Dũng, Giang, Huy)';
  }
  let teamCount = 2;
  let listText = trimmed;
  const match = trimmed.match(/^(\d+)\s+(.+)$/);
  if (match) {
    teamCount = Number(match[1]);
    listText = match[2];
  }
  const names = listText.split(/[,|]/).map((s) => s.trim()).filter(Boolean);
  if (teamCount < 2 || teamCount > 10) {
    return 'Số đội nằm từ 2 đến 10 nhé!';
  }
  if (names.length < teamCount) {
    return `Cần ít nhất ${teamCount} người để chia thành ${teamCount} đội.`;
  }
  // Xáo trộn Fisher-Yates
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [names[i], names[j]] = [names[j], names[i]];
  }
  const teams = Array.from({ length: teamCount }, () => []);
  names.forEach((n, idx) => teams[idx % teamCount].push(n));

  return [
    `🎲 Kết quả chia ${teamCount} đội:`,
    ...teams.map((t, i) => `• Đội ${i + 1}: ${t.join(', ')}`)
  ].join('\n');
}

function getMenuText(displayName) {
  return [
    `Xin chào ${displayName}! Danh sách lệnh của ${BOT_DISPLAY_NAME}:`,
    '',
    '🕒 Thời gian & Thời tiết',
    '• /gio — Xem giờ VN + Dương lịch & Âm lịch',
    '• /thoitiet — Thời tiết hiện tại (TP. Hải Dương cũ / Hải Phòng)',
    '• /thoitiet mai — Dự báo ngày mai',
    '  (Tự động gửi bản tin sáng lúc 06:00 mỗi ngày vào nhóm)',
    '',
    '🎮 Trò chơi giải trí',
    '• /noitu — Chơi Nối từ (hoặc /noitu dung để kết thúc)',
    '• /doanso — Đoán số bí mật từ 1 đến 100',
    '• /dovui — Đố vui mẹo & đuổi hình bắt chữ emoji',
    '• /oantuti keo|bua|bao — Kéo búa bao với bot',
    '• /baucua — Lắc 3 hột Bầu Cua Tôm Cá',
    '• /xucxac [số] — Tung xúc xắc (mặc định 6 mặt)',
    '• /dongxu — Tung đồng xu Sấp / Ngửa',
    '• /chon A, B, C — Bốc thăm ngẫu nhiên',
    '• /chia [số đội] A, B, C — Chia đội ngẫu nhiên',
    '• /boi — Rút quẻ vui cố định theo ngày',
    '',
    '⚙️ Hệ thống',
    '• /ping — Kiểm tra bot sống & uptime',
    '• /id — Xem chat_id (dùng để cài nhóm nhận tin sáng)',
    '',
    'Mẹo trong nhóm: tag @tên bot hoặc reply tin của bot để chơi nhé!'
  ].join('\n');
}

// ====== XỬ LÝ TIN NHẮN ĐẾN ======
async function processIncomingMessage(message) {
  cleanupExpiredGames();

  const chatId = message?.chat?.id;
  const chatType = message?.chat?.chat_type || 'PRIVATE';
  const isGroup = chatType === 'GROUP';
  const userId = message?.from?.id || chatId;
  const displayName = message?.from?.display_name || 'bạn';
  const rawText = message?.text || '';

  if (!chatId || message?.from?.is_bot) return;

  const text = extractCleanText(rawText);
  if (!text) {
    // Trường hợp người dùng chỉ tag @bot mà không gõ gì thêm
    if (rawText.trim()) {
      await sendMessage(chatId, `Mình nghe đây ${displayName}! Gõ /menu để xem danh sách lệnh nhé.`);
    }
    return;
  }

  // 1) Xử lý lệnh bắt đầu bằng dấu /
  if (text.startsWith('/')) {
    const [rawCmd, ...rest] = text.split(/\s+/);
    const cmd = rawCmd.toLowerCase().split('@')[0];
    const args = rest.join(' ').trim();

    switch (cmd) {
      case '/start':
      case '/help':
      case '/luat':
      return sendMessage(chatId, ai.getGameRules(args));
    case '/mode': {
      const m = ai.setMode(chatId, args);
      if (!m) return sendMessage(chatId, 'Chọn chế độ: /mode haihuoc | nghiemtuc | nguoithay');
      return sendMessage(chatId, `✅ Đã đổi tính cách bot sang: ${m}`);
    }
    case '/resetai':
      ai.clearHistory(chatId);
      return sendMessage(chatId, '🧹 Đã xóa trí nhớ hội thoại AI trong nhóm này!');
    case '/ai': {
      if (!args) return sendMessage(chatId, 'Gõ: /ai <câu hỏi> để trò chuyện với bot nhé!');
      if (!ai.hasAI()) return sendMessage(chatId, 'Chưa cấu hình GEMINI_API_KEY trên Render!');
      const r = await ai.chatWithAI(chatId, displayName, args);
      return sendMessage(chatId, r || 'AI đang bận chút, thử lại sau nhé!');
    }
    case '/tomtat': {
      if (!ai.hasAI()) return sendMessage(chatId, 'Chưa cấu hình GEMINI_API_KEY trên Render!');
      const r = await ai.summarizeChat(chatId);
      return sendMessage(chatId, r || 'Chưa tóm tắt được lúc này, thử lại sau nhé!');
    }
    case '/dich': {
      if (!args) return sendMessage(chatId, 'Gõ: /dich <nội dung cần dịch>');
      const r = await ai.translateText(chatId, args);
      return sendMessage(chatId, r || 'Chưa dịch được lúc này, thử lại sau nhé!');
    }
    case '/tinh': {
      if (!args) return sendMessage(chatId, 'Ví dụ: /tinh lẩu 450k 4 người, Nam uống thêm 2 lon bia 15k');
      const r = await ai.splitBill(chatId, args);
      return sendMessage(chatId, r || 'Chưa tính được lúc này, thử lại sau nhé!');
    }
    case '/viet': {
      if (!args) return sendMessage(chatId, 'Ví dụ: /viet tin nhắn xin nghỉ phép hài hước');
      const r = await ai.draftMessage(chatId, args);
      return sendMessage(chatId, r || 'Chưa viết được lúc này, thử lại sau nhé!');
    }
    case '/doan': {
      if (!ai.hasAI()) return sendMessage(chatId, 'Chưa cấu hình GEMINI_API_KEY trên Render!');
      const g = await ai.startDoanGame(chatId, displayName, args || undefined);
      if (!g) return sendMessage(chatId, 'Chưa tạo được câu đố, thử gõ /doan lại nhé!');
      await sendMessage(chatId, g.rules);
      return sendMessage(chatId, g.question);
    }
    case '/dovui': {
      if (ai.hasAI()) {
        const g = await ai.startDovuiGame(chatId, displayName, args || '');
        if (g) {
          await sendMessage(chatId, g.rules);
          return sendMessage(chatId, g.question);
        }
      }
      await sendMessage(chatId, ai.getGameRules('dovui'));
      return sendMessage(chatId, handleDovui(chatId, args, displayName));
    }
    case '/goiy': {
      const h1 = ai.getDoanHint(chatId);
      if (h1) return sendMessage(chatId, h1);
      const h2 = ai.getDovuiHint(chatId);
      if (h2) return sendMessage(chatId, h2);
      return sendMessage(chatId, handleDovui(chatId, 'goiy', displayName));
    }
    case '/dapan': {
      const r1 = ai.revealDoanGame(chatId);
      if (r1) return sendMessage(chatId, r1);
      const r2 = ai.revealDovuiGame(chatId);
      if (r2) return sendMessage(chatId, r2);
      return sendMessage(chatId, 'Hiện chưa có game Đoán từ hoặc Đố vui nào đang chạy.');
    }
    case '/bxh':
      return sendMessage(chatId, ai.getDovuiScoreboard(chatId));
    case '/menu':
        return sendMessage(chatId, getMenuText(displayName) + '\n\n🤖 Lệnh AI mới:\n• /ai <câu hỏi> — Chat hài hước với Gemini\n• /dovui [chủ đề | meo] — Đố vui / đố mẹo\n• /doan [chủ đề] — Game đoán từ bí mật\n• /goiy | /dapan | /bxh — Gợi ý, đáp án, bảng điểm\n• /tomtat — Tóm tắt tin nhắn nhóm\n• /dich | /tinh | /viet — Dịch, chia tiền, viết hộ\n• /luat [tên game] — Xem luật chơi\n• /mode haihuoc | nghiemtuc | nguoithay');

      case '/ping':
      case '/status': {
        const digestState = MORNING_CHAT_ID ? 'Đã cấu hình' : 'Chưa đặt MORNING_CHAT_ID';
        return sendMessage(
          chatId,
          `Pong! Bot đang chạy mượt.\n⏱ Uptime: ${formatUptime(process.uptime())}\n📨 Bản tin 06:00: ${digestState}`
        );
      }

      case '/id':
      case '/info':
        return sendMessage(
          chatId,
          `ℹ️ Thông tin cuộc trò chuyện:\n• chat_type: ${chatType}\n• chat_id: ${chatId}\n• user_id: ${userId}\n• Tên: ${displayName}`
        );

      case '/gio':
      case '/time':
      case '/lich':
      case '/amlich':
        const _gt = getClockAndLunarText();
      if (ai.hasAI()) {
        const _h = getVietnamDateParts().hour;
        const _c = await ai.commentGio(chatId, '', _gt, '', _h);
        if (_c) return sendMessage(chatId, _gt + '\n💬 ' + _c);
      }
      return sendMessage(chatId, _gt);

      case '/thoitiet':
      case '/weather': {
        await sendTyping(chatId);
        const dayOffset = stripVietnameseTones(args).includes('mai') ? 1 : 0;
        try {
          const report = await buildWeatherReport(dayOffset, false);
          const _wxAi = ai.hasAI() ? await ai.formatWeatherWithAI(chatId, report) : null;
      return sendMessage(chatId, _wxAi || report);
        } catch (err) {
          console.error('[Thời tiết lỗi]:', err.message);
          return sendMessage(chatId, 'Chưa lấy được dữ liệu thời tiết lúc này, thử lại sau chút nhé!');
        }
      }

      case '/noitu':
        if (!noituGames.has(chatId)) { await sendMessage(chatId, ai.getGameRules('noitu')); }
      return sendMessage(chatId, handleNoitu(chatId, args, displayName));

      case '/doanso':
        return sendMessage(chatId, handleDoanso(chatId, args, displayName));

      case '/dovui':
        return sendMessage(chatId, handleDovui(chatId, args, displayName));

      case '/traloi':
        return sendMessage(chatId, handleDovui(chatId, args, displayName));

      case '/goiy':
        return sendMessage(chatId, handleDovui(chatId, 'goiy', displayName));

      case '/oantuti':
      case '/ott':
        return sendMessage(chatId, handleOantuti(args, displayName));

      case '/baucua': {
        const picks = Array.from({ length: 3 }, () => pickRandom(BAU_CUA_ITEMS));
        return sendMessage(chatId, `🥣 Lắc bầu cua...\n${picks.join('  |  ')}`);
      }

      case '/xucxac':
      case '/roll':
      case '/dice': {
        const sides = args ? parseInt(args, 10) : 6;
        if (Number.isNaN(sides) || sides < 2 || sides > 1000) {
          return sendMessage(chatId, 'Số mặt phải từ 2 đến 1000 nhé. Ví dụ: /xucxac 20');
        }
        return sendMessage(chatId, `🎲 Tung xúc xắc ${sides} mặt...\nKết quả: ${Math.floor(Math.random() * sides) + 1}`);
      }

      case '/dongxu':
      case '/coin':
        const _coin = Math.random() < 0.5 ? 'NGỬA' : 'SẤP';
      const _cc = ai.hasAI() ? await ai.commentDongxu(chatId, _coin, args) : null;
      return sendMessage(chatId, `🪙 Kết quả: ${_coin}!` + (_cc ? '\n' + _cc : ''));

      case '/chon':
      case '/random': {
        const items = args.split(/[,|]/).map((s) => s.trim()).filter(Boolean);
        if (items.length < 2) {
          return sendMessage(chatId, 'Cần ít nhất 2 lựa chọn (cách nhau dấu phẩy). Ví dụ:\n/chon Phở, Bún chả, Cơm rang');
        }
        const _picked = pickRandom(items);
      const _cp = ai.hasAI() ? await ai.commentChon(chatId, items, _picked) : null;
      return sendMessage(chatId, `🎯 Trong ${items.length} lựa chọn, chốt kèo:\n👉 ${_picked}` + (_cp ? '\n💬 ' + _cp : ''));
      }

      case '/chia':
      case '/chiadoi':
        const _chiaRes = handleChiaDoi(args);
      const _teams = String(args || '').split(',').map(s => s.trim()).filter(Boolean);
      const _cchia = (ai.hasAI() && _teams.length >= 2) ? await ai.commentChia(chatId, [_teams]) : null;
      return sendMessage(chatId, _chiaRes + (_cchia ? '\n\n' + _cchia : ''));

      case '/boi':
      case '/mayman': {
        const now = getVietnamDateParts();
        const seed = simpleHash(`${userId}-${now.dateKey}`);
        const score = (seed % 100) + 1;
        const luckyNum = (Math.floor(seed / 3) % 99) + 1;
        return sendMessage(
          chatId,
          [
            `🔮 Quẻ vui hôm nay (${now.dateDisplay}) của ${displayName}:`,
            `• Chỉ số may mắn: ${score}/100`,
            `• Số đẹp: ${luckyNum}`,
            `• Màu hợp: ${LUCKY_COLORS[Math.floor(seed / 7) % LUCKY_COLORS.length]}`,
            `• Gợi ý món: ${LUCKY_FOODS[Math.floor(seed / 17) % LUCKY_FOODS.length]}`,
            `• Lời nhắn: ${LUCKY_ADVICES[Math.floor(seed / 13) % LUCKY_ADVICES.length]}`
          ].join('\n')
        );
      }

      default:
        return sendMessage(chatId, `Không nhận ra lệnh "${cmd}". Gõ /menu để xem danh sách lệnh nhé!`);
    }
  }

  // 2) Tin nhắn thường khi đang có ván game mở (reply / tag bot không cần gõ lại lệnh)
  const norm = normalizeText(text);

  // Đoán số nếu nhập số nguyên 1..100
  if (doansoGames.has(chatId) && /^\d{1,3}$/.test(norm)) {
    const n = Number(norm);
    if (n >= 1 && n <= 100) {
      if (ai.hasActiveDoanGame(chatId)) {
      const _j = await ai.judgeDoanGuess(chatId, displayName, text);
      if (_j) return sendMessage(chatId, _j.message);
    }
    if (ai.hasActiveDovuiGame(chatId)) {
      const _j2 = await ai.judgeDovuiAnswer(chatId, displayName, displayName, text, true);
      if (_j2 && _j2.handled) return sendMessage(chatId, _j2.message);
    }
    return sendMessage(chatId, handleDoanso(chatId, norm, displayName));
    }
  }

  // Đố vui nếu đang mở & trùng đáp án
  if (dovuiGames.has(chatId)) {
    const cur = dovuiGames.get(chatId);
    const cleaned = stripVietnameseTones(norm);
    if (cur.item.answers.some((a) => stripVietnameseTones(a) === cleaned)) {
      return sendMessage(chatId, handleDovui(chatId, text, displayName));
    }
  }

  // Nối từ nếu đang mở & đúng 2 tiếng
  if (noituGames.has(chatId)) {
    const parts = norm.split(' ');
    if (parts.length === 2 && parts.every((p) => /^[\p{L}]+$/u.test(p))) {
      return sendMessage(chatId, handleNoitu(chatId, norm, displayName));
    }
  }

  // 3) Trả lời chào hỏi ngắn gọn, tránh spam nhóm
  if (/^(hi|hello|chào|chao|alo|hé lô|he lo|ê bot)\b/i.test(norm)) {
    return sendMessage(chatId, `Chào ${displayName}! Gõ /menu để xem lệnh thời tiết & trò chơi nhé.`);
  }

  if (!isGroup) {
    ai.recordGroupMessage(chatId, displayName, text);
    if (ai.hasAI() && text && text.trim().length > 1) {
      const _free = await ai.chatWithAI(chatId, displayName, text);
      if (_free) return sendMessage(chatId, _free);
    }
    return sendMessage(chatId, 'Gõ /menu để xem danh sách lệnh nhé!');
  }
}

// ====== CÁC ROUTE HTTP ======
app.get('/', (_req, res) => {
  res
    .status(200)
    .send(`${BOT_DISPLAY_NAME} đang hoạt động! Uptime: ${formatUptime(process.uptime())}`);
});

// Endpoint đánh thức & gửi bản tin 06:00 sáng vào nhóm chat (gọi bởi cron-job.org)
app.all('/api/morning-digest', async (req, res) => {
  if (!CRON_SECRET) {
    return res.status(503).json({ ok: false, error: 'Chưa cấu hình CRON_SECRET trên Render' });
  }
  const incomingKey = String(req.headers['x-cron-secret'] || req.query.key || '');
  if (!safeEqual(incomingKey, CRON_SECRET)) {
    return res.status(403).json({ ok: false, error: 'Sai khóa CRON_SECRET' });
  }
  if (!MORNING_CHAT_ID) {
    return res.status(400).json({ ok: false, error: 'Chưa cấu hình MORNING_CHAT_ID trên Render' });
  }

  const today = getVietnamDateParts();
  const force = req.query.force === '1';
  if (!force && lastDigestDate === today.dateKey) {
    return res.status(200).json({ ok: true, skipped: true, date: today.dateKey });
  }

  try {
    const text = await buildWeatherReport(0, true);
    const _digestAi = ai.hasAI() ? await ai.formatMorningDigestWithAI(text, getClockAndLunarText(), '') : null;
      const sent = await sendMessage(MORNING_CHAT_ID, _digestAi || text);
    if (sent) {
      lastDigestDate = today.dateKey;
      return res.status(200).json({ ok: true, sent: true, date: today.dateKey });
    }
    return res.status(500).json({ ok: false, error: 'Zalo API gửi tin thất bại — kiểm tra Logs' });
  } catch (err) {
    console.error('[Morning Digest lỗi]:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// Endpoint nhận Webhook chính thức từ Zalo Bot Platform
app.post('/webhook', (req, res) => {
  if (!SECRET_TOKEN) {
    console.error('[Webhook] Thiếu biến môi trường SECRET_TOKEN!');
    return res.status(500).json({ ok: false, error: 'Missing SECRET_TOKEN' });
  }

  const incomingSecret = req.headers['x-bot-api-secret-token'];
  if (!safeEqual(incomingSecret, SECRET_TOKEN)) {
    console.warn('[Webhook] Từ chối request: X-Bot-Api-Secret-Token không khớp.');
    return res.status(403).json({ ok: false, error: 'Unauthorized' });
  }

  // Trả HTTP 200 ngay lập tức để Zalo verification / testWebhook luôn nhận 2xx
  res.status(200).json({ ok: true });

  const body = req.body || {};
  if (body.event_name !== 'message.text.received' || !body.message) {
    if (body.event_name && body.event_name !== 'message.unsupported.received') {
      console.log('[Webhook] Bỏ qua sự kiện:', body.event_name);
    }
    return;
  }

  processIncomingMessage(body.message).catch((err) => {
    console.error('[Xử lý tin nhắn lỗi]:', err);
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server đang lắng nghe tại cổng ${PORT}`);
  if (!BOT_TOKEN) console.warn('⚠️ Thiếu biến BOT_TOKEN');
  if (!SECRET_TOKEN) console.warn('⚠️ Thiếu biến SECRET_TOKEN');
  if (!CRON_SECRET) console.warn('⚠️ Thiếu biến CRON_SECRET');
  if (!MORNING_CHAT_ID) console.warn('⚠️ Chưa gắn MORNING_CHAT_ID (sẽ bổ sung sau khi gõ /id trong nhóm)');
  fetchBotInfoOnBoot();
});
