const express = require('express');
const crypto = require('crypto');
const { formatLunar } = require('./lunar');
const ai = require('./ai');
const reminders = require('./reminders');
const zalo = require('./zaloApi');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

// Trả JSON gọn nếu client gửi JSON lỗi cú pháp
app.use((err, _req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, error: 'Invalid JSON' });
  }
  return next(err);
});

// ====== CẤU HÌNH TỪ BIẾN MÔI TRƯỜNG RENDER ======
const PORT = process.env.PORT || 3000;
const SECRET_TOKEN = (process.env.SECRET_TOKEN || '').trim();
const CRON_SECRET = (process.env.CRON_SECRET || '').trim();
const MORNING_CHAT_ID = (process.env.MORNING_CHAT_ID || '').trim();
const BOT_DISPLAY_NAME = (process.env.BOT_NAME || 'Bot by Phạm Phúc').trim();
const BOT_STICKER_ID = (process.env.BOT_STICKER_ID || '').trim();

// Ghim tọa độ trung tâm TP. Hải Dương cũ (nay thuộc Hải Phòng)
const WEATHER_LAT = Number(process.env.WEATHER_LAT || 20.9373);
const WEATHER_LON = Number(process.env.WEATHER_LON || 106.3145);
const WEATHER_LABEL = process.env.WEATHER_LABEL || 'TP. Hải Dương cũ (Hải Phòng)';

// ====== CACHE & TIỆN ÍCH LRU ======
const WX_FRESH_TTL_MS = 15 * 60 * 1000;
const WX_STALE_TTL_MS = 60 * 60 * 1000;
const GIO_CACHE_TTL_MS = 5 * 60 * 1000;
const BOT_INFO_TTL_MS = 5 * 60 * 1000;
const MSG_DEDUPE_TTL_MS = 5 * 60 * 1000;
const DIGEST_MAX_CACHE_AGE_MS = 5 * 60 * 1000;

let _wxDataCache = { data: null, fetchedAt: 0 };
let _wxFetchInFlight = null;
let _botInfoCache = { data: null, fetchedAt: 0 };
const _wxAiCache = new Map();
const _wxAiInFlight = new Map();
const _gioAiCache = new Map();
const _seenMsgIds = new Map();
const _throttleNoticeAt = new Map();

let lastDigestDate = null;
let digestInFlight = false;

function lruGet(map, key) {
  const entry = map.get(key);
  if (!entry) return undefined;
  const now = Date.now();
  const exp = typeof entry === 'number' ? entry : entry.expiresAt;
  if (exp <= now) {
    map.delete(key);
    return undefined;
  }
  map.delete(key);
  map.set(key, entry);
  return entry;
}

function lruSet(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxSize) {
    map.delete(map.keys().next().value);
  }
}

function isDuplicateMessage(msgId) {
  if (!msgId) return false;
  const key = String(msgId);
  if (lruGet(_seenMsgIds, key) !== undefined) return true;
  lruSet(_seenMsgIds, key, Date.now() + MSG_DEDUPE_TTL_MS, 500);
  return false;
}

// ====== TIỆN ÍCH CHUỖI & NGÀY GIỜ (TÁI SỬ DỤNG INTL FORMATTER) ======
const VN_PARTS_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const VN_WEEKDAY_FMT = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  weekday: 'long',
});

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
  99: '⛈️ Dông mạnh kèm mưa đá',
};

const MODE_LABELS = {
  haihuoc: 'Hài hước (mặc định)',
  nghiemtuc: 'Nghiêm túc, súc tích',
  nguoithay: 'Người thầy, chi tiết',
};

const WEATHER_PARAMS = new URLSearchParams({
  latitude: String(WEATHER_LAT),
  longitude: String(WEATHER_LON),
  current: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m',
  hourly: 'temperature_2m,precipitation_probability,weather_code',
  daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max',
  timezone: 'Asia/Ho_Chi_Minh',
  forecast_days: '2',
});
const OPEN_METEO_URL = `https://api.open-meteo.com/v1/forecast?${WEATHER_PARAMS.toString()}`;
const WTTR_FALLBACK_URL = `https://wttr.in/${WEATHER_LAT},${WEATHER_LON}?format=j1`;

// Tên hiển thị/account_name lấy tự động qua getMe khi server khởi động
const knownBotNames = new Set();
let mentionRegexes = [];

function addBotName(name) {
  const clean = String(name || '').trim();
  if (!clean || knownBotNames.has(clean)) return;
  knownBotNames.add(clean);
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  mentionRegexes.push(new RegExp(`@${escaped}\\s*[:,-]?\\s*`, 'gi'));
}
addBotName(BOT_DISPLAY_NAME);

const LEADING_TAG_CMD_RE = /^@[^/]*?(?=\/[a-zA-Z\p{L}])/u;
const DRINK_TEMP_RE = /\b(tra|sua|u tra|pha|nuoc soi|nuoc nong|nuoc am|cong thuc|do uong|ca phe|matcha|siro|tran chau|nhiet do phong|socola|choco|hibiscus|o long)\b/;
const WEATHER_INTENT_RE = /\b(thoi tiet|troi mua|troi nang|du bao)\b/;
const TEMP_INTENT_RE = /\bnhiet do\b/;
const TOMORROW_INTENT_RE = /\b(ngay mai|mai)\b/;
const SUPPORTED_EVENTS = new Set([
  'message.text.received',
  'message.link.received',
  'message.image.received',
  'message.file.received',
  'message.voice.received',
  'message.sticker.received',
]);

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function requireCronAuth(req, res) {
  if (!CRON_SECRET) {
    res.status(503).json({ ok: false, error: 'Chưa cấu hình CRON_SECRET trên Render' });
    return false;
  }
  const incomingKey = String(req.headers['x-cron-secret'] || req.query.key || '');
  if (!safeEqual(incomingKey, CRON_SECRET)) {
    res.status(403).json({ ok: false, error: 'Sai khóa CRON_SECRET' });
    return false;
  }
  return true;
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

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return 'không rõ';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
}

function getVietnamDateParts(date = new Date()) {
  const parts = VN_PARTS_FMT.formatToParts(date);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour) % 24;
  const hhStr = String(hour).padStart(2, '0');
  const dateKey = `${map.year}-${map.month}-${map.day}`;
  const dateDisplay = `${map.day}/${map.month}/${map.year}`;
  const timeStr = `${hhStr}:${map.minute}:${map.second}`;
  const shortTimeStr = `${hhStr}:${map.minute}`;
  const weekday = VN_WEEKDAY_FMT.format(date);

  let greeting = 'Khuya rồi, ngủ sớm nhé';
  if (hour >= 5 && hour < 11) greeting = 'Chào buổi sáng tốt lành';
  else if (hour >= 11 && hour < 14) greeting = 'Buổi trưa vui vẻ, nhớ ăn đầy đủ';
  else if (hour >= 14 && hour < 18) greeting = 'Buổi chiều tỉnh táo nhé';
  else if (hour >= 18 && hour < 22) greeting = 'Chúc buổi tối thư giãn';

  return { year, month, day, hour, dateKey, dateDisplay, timeStr, shortTimeStr, weekday, greeting };
}

function getClockAndLunarText(now = getVietnamDateParts(), lunar = formatLunar(now.day, now.month, now.year), markdown = false) {
  if (markdown) {
    return [
      `🕒 **${now.timeStr}** — _${zalo.escapeMd(now.greeting)}!_`,
      `📅 Dương lịch: **${zalo.escapeMd(now.weekday)}, ${now.dateDisplay}**`,
      `🌙 Âm lịch: **${zalo.escapeMd(lunar)}**`,
    ].join('\n');
  }
  return [
    `🕒 ${now.timeStr} — ${now.greeting}!`,
    `📅 Dương lịch: ${now.weekday}, ${now.dateDisplay}`,
    `🌙 Âm lịch: ${lunar}`,
  ].join('\n');
}

// Xóa phần @tên bot khi người dùng tag bot trong nhóm chat
function extractCleanText(rawText) {
  let text = String(rawText || '').normalize('NFC').trim();
  if (!text) return '';

  for (const re of mentionRegexes) {
    re.lastIndex = 0;
    text = text.replace(re, ' ');
  }
  text = text.trim();

  if (LEADING_TAG_CMD_RE.test(text)) {
    text = text.replace(LEADING_TAG_CMD_RE, '').trim();
  }
  return text;
}

// ====== WRAPPER GỬI TIN QUA ZALOAPI ======
const sendMessage = (chatId, text, options = {}) => zalo.sendMessage(chatId, text, options);
const sendMd = (chatId, text, plainFallback = '') =>
  zalo.sendMessage(chatId, text, { parseMode: 'markdown', plainFallback });
const sendTyping = (chatId) => zalo.sendChatAction(chatId, 'typing');

async function getBotInfoCached(forceRefresh = false) {
  if (!zalo.isConfigured()) return null;
  if (!forceRefresh && _botInfoCache.data && Date.now() - _botInfoCache.fetchedAt < BOT_INFO_TTL_MS) {
    return _botInfoCache.data;
  }
  const data = await zalo.getMe({ retries: 1, timeoutMs: 8000 });
  if (data?.ok && data.result) {
    _botInfoCache = { data: data.result, fetchedAt: Date.now() };
    if (data.result.account_name) addBotName(data.result.account_name);
    return data.result;
  }
  return _botInfoCache.data || null;
}

async function fetchBotInfoOnBoot(attempt = 1) {
  if (!zalo.isConfigured()) return;
  const info = await getBotInfoCached(true);
  if (info) {
    console.log(
      `[getMe] Bot sẵn sàng: id=${info.id}, account=${info.account_name}, type=${info.account_type}, can_join_groups=${info.can_join_groups}`
    );
    return;
  }
  if (attempt < 2) {
    setTimeout(() => {
      fetchBotInfoOnBoot(attempt + 1).catch(() => {});
    }, 5000).unref();
  }
}

// ====== THỜI TIẾT OPEN-METEO (STALE-WHILE-REVALIDATE + SINGLEFLIGHT) ======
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

function isValidWeatherData(data) {
  return Boolean(
    data &&
    data.current &&
    data.daily &&
    Array.isArray(data.daily.temperature_2m_min) &&
    data.daily.temperature_2m_min.length > 0 &&
    data.hourly &&
    Array.isArray(data.hourly.temperature_2m)
  );
}

async function fetchWeatherFromNetwork() {
  try {
    const res = await fetch(OPEN_METEO_URL, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
    const data = await res.json();
    if (!isValidWeatherData(data)) throw new Error('Open-Meteo dữ liệu thiếu trường');
    return data;
  } catch (err) {
    console.error('[Open-Meteo lỗi, chuyển sang wttr.in]:', err.message);
    const res2 = await fetch(WTTR_FALLBACK_URL, {
      headers: { 'User-Agent': `${BOT_DISPLAY_NAME}/1.0` },
      signal: AbortSignal.timeout(6000),
    });
    if (!res2.ok) throw new Error(`wttr.in HTTP ${res2.status}`);
    const j = await res2.json();
    const cur = j?.current_condition?.[0];
    const days = Array.isArray(j?.weather) ? j.weather.slice(0, 2) : [];
    if (!cur || !days.length) throw new Error('wttr.in dữ liệu thiếu trường');

    const mapCode = (c) => {
      const n = Number(c);
      if (n === 113) return 0;
      if (n === 116) return 2;
      if (n === 119 || n === 122) return 3;
      if (n >= 176 && n <= 359) return 61;
      if (n >= 386) return 95;
      return 3;
    };
    const hTemp = [], hPop = [], hCode = [];
    for (const d of days) {
      const hourlyList = Array.isArray(d.hourly) && d.hourly.length ? d.hourly : [{}];
      for (let h = 0; h < 24; h++) {
        const slot = hourlyList[Math.min(Math.floor(h / 3), hourlyList.length - 1)] || hourlyList[0];
        hTemp.push(Number(slot.tempC ?? cur.temp_C ?? 0));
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
        wind_speed_10m: Number(cur.windspeedKmph || 0),
      },
      hourly: {
        temperature_2m: hTemp,
        precipitation_probability: hPop,
        weather_code: hCode,
      },
      daily: {
        weather_code: days.map((d) => mapCode(d.hourly?.[4]?.weatherCode || d.hourly?.[0]?.weatherCode)),
        temperature_2m_max: days.map((d) => Number(d.maxtempC)),
        temperature_2m_min: days.map((d) => Number(d.mintempC)),
        precipitation_probability_max: days.map((d) => Math.max(0, ...(d.hourly || []).map((x) => Number(x.chanceofrain || 0)))),
        wind_speed_10m_max: days.map((d) => Math.max(0, ...(d.hourly || []).map((x) => Number(x.windspeedKmph || 0)))),
      },
    };
    if (!isValidWeatherData(data)) throw new Error('wttr.in chuẩn hóa thất bại');
    return data;
  }
}

function refreshWeatherInFlight() {
  if (!_wxFetchInFlight) {
    _wxFetchInFlight = fetchWeatherFromNetwork()
      .then((data) => {
        _wxDataCache = { data, fetchedAt: Date.now() };
        return data;
      })
      .finally(() => {
        _wxFetchInFlight = null;
      });
  }
  return _wxFetchInFlight;
}

async function getWeatherData(maxAgeMs = WX_FRESH_TTL_MS) {
  const now = Date.now();
  const age = now - _wxDataCache.fetchedAt;
  if (_wxDataCache.data && age < maxAgeMs) {
    return _wxDataCache.data;
  }
  if (_wxDataCache.data && age < WX_STALE_TTL_MS) {
    refreshWeatherInFlight().catch((err) => {
      console.warn('[Weather SWR lỗi]:', err.message);
    });
    return _wxDataCache.data;
  }
  try {
    return await refreshWeatherInFlight();
  } catch (err) {
    console.error('[Weather lỗi]:', err.message);
    return _wxDataCache.data || null;
  }
}

function formatDaySlots(hourly, dayOffset) {
  const slots = [
    { label: 'Sáng (06h)', hour: 6 },
    { label: 'Trưa (12h)', hour: 12 },
    { label: 'Chiều (17h)', hour: 17 },
    { label: 'Tối (21h)', hour: 21 },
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
  const data = await getWeatherData(isMorningDigest ? DIGEST_MAX_CACHE_AGE_MS : WX_FRESH_TTL_MS);
  if (!isValidWeatherData(data)) return null;

  const c = data.current;
  const d = data.daily;
  const h = data.hourly;
  const safeOffset = Math.min(Math.max(0, dayOffset), d.temperature_2m_min.length - 1);

  const tMin = Math.round(d.temperature_2m_min[safeOffset]);
  const tMax = Math.round(d.temperature_2m_max[safeOffset]);
  const rainMax = Math.round(d.precipitation_probability_max[safeOffset] ?? 0);
  const windMax = Math.round(d.wind_speed_10m_max[safeOffset] ?? 0);
  const dailyDesc = describeWmo(d.weather_code[safeOffset]);
  const slotLines = formatDaySlots(h, safeOffset);
  const advice = buildWeatherAdvice({
    tMin,
    tMax,
    rainMax,
    windMax,
    humidity: c.relative_humidity_2m,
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
      'Chúc cả nhóm một ngày vui vẻ! (Gõ /menu để xem các lệnh)',
    ].join('\n');
  }

  if (safeOffset === 1) {
    return [
      `📍 Dự báo NGÀY MAI — ${WEATHER_LABEL}:`,
      `${dailyDesc} | ${tMin}°C – ${tMax}°C`,
      `☔ Khả năng mưa cao nhất: ${rainMax}% | 💨 Gió tối đa: ${windMax} km/h`,
      '',
      slotLines,
      '',
      advice,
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
    advice,
  ].join('\n');
}

async function getCachedWeatherReply(chatId, dayOffset = 0) {
  const safeOffset = dayOffset === 1 ? 1 : 0;
  const mode = ai.getMode(chatId);
  const aiKey = `${mode}:${safeOffset}`;

  if (ai.hasAI()) {
    const cached = lruGet(_wxAiCache, aiKey);
    if (cached && cached.fetchedAt === _wxDataCache.fetchedAt) return cached.text;
  }

  const hasFreshWx = _wxDataCache.data && (Date.now() - _wxDataCache.fetchedAt < WX_STALE_TTL_MS);
  if (!hasFreshWx || ai.hasAI()) {
    sendTyping(chatId);
  }

  const report = await buildWeatherReport(safeOffset, false);
  if (!report) return null;
  if (!ai.hasAI()) return report;

  const cachedAfter = lruGet(_wxAiCache, aiKey);
  if (cachedAfter && cachedAfter.fetchedAt === _wxDataCache.fetchedAt) return cachedAfter.text;

  if (!_wxAiInFlight.has(aiKey)) {
    const wxFetchedAt = _wxDataCache.fetchedAt;
    const promise = ai.formatWeatherWithAI(chatId, report)
      .then((wxAi) => {
        if (wxAi) {
          lruSet(_wxAiCache, aiKey, {
            text: wxAi,
            fetchedAt: wxFetchedAt,
            expiresAt: Date.now() + WX_FRESH_TTL_MS,
          }, 20);
        }
        return wxAi;
      })
      .finally(() => {
        _wxAiInFlight.delete(aiKey);
      });
    _wxAiInFlight.set(aiKey, promise);
  }

  const wxAi = await _wxAiInFlight.get(aiKey);
  return wxAi || report;
}

// Kiểm tra cooldown AI mỗi người dùng để bảo vệ tốc độ & hạn mức tin nhắn tháng
function allowAiForUser(chatId, userId) {
  if (ai.canCallAI(userId, 2000)) return true;
  const uKey = String(userId);
  if (lruGet(_throttleNoticeAt, uKey) === undefined) {
    lruSet(_throttleNoticeAt, uKey, Date.now() + 3000, 300);
    sendMessage(chatId, '⏳ Bạn chờ 1–2 giây rồi gửi tiếp nhé!');
  }
  return false;
}

// ====== XỬ LÝ TIN NHẮN VĂN BẢN ======
async function processIncomingMessage(message) {
  const chatId = message?.chat?.id;
  const userId = message?.from?.id || chatId;
  const displayName = message?.from?.display_name || 'bạn';
  const rawText = message?.text || '';

  if (!chatId || message?.from?.is_bot) return;

  const text = extractCleanText(rawText);
  if (!text) {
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
      case '/nhac':
        return sendMessage(chatId, reminders.handleCommand(chatId, displayName, args));
      case '/listnhac':
        return sendMessage(chatId, reminders.listReminders(chatId));
      case '/xoanhac':
        return sendMessage(chatId, reminders.deleteReminder(chatId, args));
      case '/menu':
      case '/help': {
        const md = [
          `# 🤖 ${zalo.escapeMd(BOT_DISPLAY_NAME)}`,
          '- `/thoitiet` — Thời tiết hôm nay (hoặc `/thoitiet mai`)',
          '- `/gio` — Xem giờ & ngày âm lịch',
          '- `/nhac` — Đặt nhắc việc (hoặc nhắn _"nhắc tôi 19h30 ..."_)',
          '- `/listnhac` — Xem danh sách nhắc việc',
          '- `/xoanhac` — Xoá nhắc việc',
          '- `/mode` — Đổi tính cách AI (`haihuoc` / `nghiemtuc` / `nguoithay`)',
          '- `/reset` — Làm mới cuộc trò chuyện AI',
          '- `/id` — Xem ID nhóm / người dùng',
          '- `/ping` — Kiểm tra bot online',
          '- `/botinfo` — Thông tin Bot từ Zalo API (`getMe`)',
          '',
          '💬 Tag bot kèm câu hỏi, **hoặc gửi liên kết** để AI hỗ trợ tóm tắt/trả lời!',
        ].join('\n');
        return sendMd(chatId, md);
      }
      case '/ping': {
        const rssMb = Math.round(process.memoryUsage().rss / 1048576);
        const md = `{green}🟢 Bot đang hoạt động bình thường!{/green}\n⏱ Uptime: **${zalo.escapeMd(formatUptime(process.uptime()))}**\n💾 RAM: **${rssMb} MB**`;
        return sendMd(chatId, md);
      }
      case '/id': {
        const md = `🆔 **Chat ID:** \`${zalo.escapeMd(chatId)}\`\n👤 **Tên:** ${zalo.escapeMd(displayName)}`;
        return sendMd(chatId, md);
      }
      case '/botinfo': {
        const info = await getBotInfoCached(false);
        const rStats = reminders.getStats();
        const rssMb = Math.round(process.memoryUsage().rss / 1048576);
        const modeLabel = MODE_LABELS[ai.getMode(chatId)] || ai.getMode(chatId);
        const lines = [
          `# 🤖 Thông tin Bot`,
          info
            ? `- **Tài khoản:** \`${zalo.escapeMd(info.account_name || '')}\` (ID: \`${zalo.escapeMd(info.id || '')}\`)`
            : '- **Zalo getMe:** {orange}Chưa lấy được thông tin{/orange}',
          info ? `- **Gói / Nhóm:** **${zalo.escapeMd(info.account_type || 'N/A')}** | Vào nhóm: **${info.can_join_groups ? 'Có' : 'Không'}**` : null,
          `- **AI Mode:** **${zalo.escapeMd(modeLabel)}** | Gemini: **${ai.hasAI() ? 'Sẵn sàng' : 'Chưa cấu hình'}**`,
          `- **Nhắc việc:** **${rStats.count}** đang chờ (${rStats.storage === 'redis' ? (rStats.remoteReady ? 'Redis ✓' : 'Redis đang tải') : 'file cục bộ'})`,
          `- **Uptime:** **${zalo.escapeMd(formatUptime(process.uptime()))}** | RAM: **${rssMb} MB**`,
        ].filter(Boolean);
        return sendMd(chatId, lines.join('\n'));
      }
      case '/mode': {
        if (!args) {
          const cur = ai.getMode(chatId);
          const md = [
            `🎭 **Phong cách hiện tại:** {green}${zalo.escapeMd(MODE_LABELS[cur] || cur)}{/green}`,
            'Cách đổi:',
            '- `/mode haihuoc` — Hài hước, gần gũi',
            '- `/mode nghiemtuc` — Lịch sự, súc tích',
            '- `/mode nguoithay` — Giải thích chi tiết từng bước',
          ].join('\n');
          return sendMd(chatId, md);
        }
        const nextMode = ai.setMode(chatId, args);
        if (!nextMode) {
          return sendMd(chatId, `{orange}Không nhận ra chế độ "${zalo.escapeMd(args)}".{/orange} Dùng: \`/mode haihuoc\`, \`/mode nghiemtuc\` hoặc \`/mode nguoithay\`.`);
        }
        return sendMd(chatId, `🎭 Đã chuyển phong cách AI sang: {green}**${zalo.escapeMd(MODE_LABELS[nextMode])}**{/green}!`);
      }
      case '/gio': {
        const now = getVietnamDateParts();
        const lunar = formatLunar(now.day, now.month, now.year);
        const clockMd = getClockAndLunarText(now, lunar, true);
        if (ai.hasAI()) {
          const gKey = `${ai.getMode(chatId)}:${now.dateKey}:${now.hour}`;
          const cached = lruGet(_gioAiCache, gKey);
          if (cached) {
            return sendMd(chatId, clockMd + '\n💬 _' + zalo.escapeMd(cached.text) + '_');
          }
          sendTyping(chatId);
          const solar = `${now.weekday}, ${now.dateDisplay}`;
          const comment = await ai.commentGio(chatId, now.shortTimeStr, solar, lunar, now.hour);
          if (comment) {
            lruSet(_gioAiCache, gKey, { text: comment, expiresAt: Date.now() + GIO_CACHE_TTL_MS }, 30);
            return sendMd(chatId, clockMd + '\n💬 _' + zalo.escapeMd(comment) + '_');
          }
        }
        return sendMd(chatId, clockMd);
      }
      case '/thoitiet': {
        const dayOffset = TOMORROW_INTENT_RE.test(stripVietnameseTones(args)) ? 1 : 0;
        const wxReply = await getCachedWeatherReply(chatId, dayOffset);
        if (!wxReply) return sendMessage(chatId, 'Chưa lấy được dữ liệu thời tiết lúc này, thử lại sau chút nhé!');
        return sendMessage(chatId, wxReply);
      }
      case '/reset':
        ai.clearHistory(chatId);
        return sendMessage(chatId, '🧹 Đã làm mới cuộc trò chuyện AI!');
      default:
        return sendMd(
          chatId,
          `Không nhận ra lệnh \`${zalo.escapeMd(cmd)}\`. Gõ \`/menu\` để xem danh sách lệnh, hoặc tag bot không cần dấu \`/\` để chat với AI nhé!`
        );
    }
  }

  // 2) Chat tự do kiểu Gemini khi tag bot trong nhóm hoặc nhắn 1-1
  const cleanText = text.trim();
  if (!cleanText) return;

  const autoNhacReply = reminders.tryHandleNatural(chatId, displayName, cleanText);
  if (autoNhacReply) return sendMessage(chatId, autoNhacReply);

  if (!ai.hasAI()) {
    return sendMessage(chatId, 'Chưa cấu hình GEMINI_API_KEY trên Render!');
  }

  const normPlain = stripVietnameseTones(cleanText);
  const isDrinkTemp = DRINK_TEMP_RE.test(normPlain);
  if (WEATHER_INTENT_RE.test(normPlain) || (TEMP_INTENT_RE.test(normPlain) && !isDrinkTemp)) {
    const dayOffset = TOMORROW_INTENT_RE.test(normPlain) ? 1 : 0;
    const wxReply = await getCachedWeatherReply(chatId, dayOffset);
    if (wxReply) return sendMessage(chatId, wxReply);
  }

  if (!allowAiForUser(chatId, userId)) return;

  sendTyping(chatId);
  const reply = await ai.chatWithAI(chatId, displayName, cleanText);
  return sendMessage(chatId, reply || 'AI đang bận chút, thử lại sau nhé!');
}

// ====== XỬ LÝ SỰ KIỆN ĐA PHƯƠNG TIỆN & LIÊN KẾT (TÀI LIỆU 23 TRANG - PHẦN C) ======
async function processIncomingEvent(eventName, message) {
  const chatId = message?.chat?.id;
  const userId = message?.from?.id || chatId;
  const displayName = message?.from?.display_name || 'bạn';
  if (!chatId || message?.from?.is_bot) return;

  if (eventName === 'message.text.received') {
    return processIncomingMessage(message);
  }

  if (eventName === 'message.link.received') {
    const caption = extractCleanText(message.caption || '');
    if (caption.startsWith('/')) {
      return processIncomingMessage({ ...message, text: caption });
    }
    const url = String(message.link_url || '').trim();
    const title = String(message.title || '').trim();
    const description = String(message.description || '').trim();

    if (ai.hasAI() && (title || description || caption)) {
      if (!allowAiForUser(chatId, userId)) return;
      sendTyping(chatId);
      const summary = await ai.summarizeLinkWithAI(chatId, displayName, { url, title, description, caption });
      if (summary) return sendMessage(chatId, summary);
    }

    const lines = [
      '🔗 Mình đã nhận được liên kết:',
      title ? `- **${zalo.escapeMd(title)}**` : null,
      description ? `_${zalo.escapeMd(description.slice(0, 200))}_` : null,
      url ? `\`${zalo.escapeMd(url)}\`` : null,
    ].filter(Boolean);
    return sendMd(chatId, lines.join('\n'));
  }

  if (eventName === 'message.image.received') {
    const caption = extractCleanText(message.caption || '');
    if (caption) {
      return processIncomingMessage({ ...message, text: caption });
    }
    return sendMessage(chatId, `🖼️ Đã nhận ảnh từ ${displayName}! Hiện bot chưa hỗ trợ phân tích nội dung ảnh — bạn gửi kèm câu hỏi chữ hoặc tag bot để mình giúp nhé.`);
  }

  if (eventName === 'message.file.received') {
    const caption = extractCleanText(message.caption || '');
    if (caption) {
      return processIncomingMessage({ ...message, text: caption });
    }
    const fileName = message.file_name || 'tệp đính kèm';
    const fileSize = formatBytes(message.file_size);
    return sendMd(
      chatId,
      `📎 Đã nhận tệp **${zalo.escapeMd(fileName)}** (${fileSize}).\n_Hiện bot chưa hỗ trợ đọc nội dung tệp tự động — bạn có thể dán nội dung cần hỏi kèm @bot nhé._`
    );
  }

  if (eventName === 'message.voice.received') {
    return sendMessage(chatId, `🎙️ Đã nhận tin nhắn thoại từ ${displayName}! Hiện bot chưa hỗ trợ nghe chuyển chữ, bạn gõ nội dung giúp mình nhé.`);
  }

  if (eventName === 'message.sticker.received') {
    if (BOT_STICKER_ID) {
      const res = await zalo.sendSticker(chatId, BOT_STICKER_ID);
      if (res?.ok) return;
    }
    return sendMessage(chatId, `😄 Sticker xịn quá ${displayName}! Cần gì cứ tag mình hoặc gõ /menu nhé.`);
  }
}

// ====== CÁC ROUTE HTTP ======
app.get('/ping', (_req, res) => res.status(200).send('pong'));

app.get('/', (_req, res) => {
  res
    .status(200)
    .send(`${BOT_DISPLAY_NAME} đang hoạt động! Uptime: ${formatUptime(process.uptime())}`);
});

// Endpoint quản trị / chẩn đoán (bảo vệ bằng CRON_SECRET)
app.get('/api/bot-info', async (req, res) => {
  if (!requireCronAuth(req, res)) return;
  const info = await getBotInfoCached(req.query.refresh === '1');
  return res.status(info ? 200 : 502).json({
    ok: Boolean(info),
    bot: info,
    reminders: reminders.getStats(),
    aiConfigured: ai.hasAI(),
    uptimeSec: Math.floor(process.uptime()),
    rssMb: Math.round(process.memoryUsage().rss / 1048576),
  });
});

app.get('/api/webhook-info', async (req, res) => {
  if (!requireCronAuth(req, res)) return;
  const data = await zalo.getWebhookInfo();
  return res.status(data?.ok ? 200 : 502).json(data || { ok: false, error: 'Zalo API không phản hồi' });
});

app.post('/api/webhook-test', async (req, res) => {
  if (!requireCronAuth(req, res)) return;
  const data = await zalo.testWebhook();
  const status = data?.ok ? 200 : (Number(data?.error_code) === 426 ? 429 : 502);
  return res.status(status).json(data || { ok: false, error: 'Zalo API không phản hồi' });
});

app.post('/api/webhook-setup', async (req, res) => {
  if (!requireCronAuth(req, res)) return;
  if (!SECRET_TOKEN) {
    return res.status(503).json({ ok: false, error: 'Chưa cấu hình SECRET_TOKEN trên Render' });
  }
  const url = String(req.body?.url || req.query.url || '').trim();
  const data = await zalo.setWebhook(url, SECRET_TOKEN);
  return res.status(data?.ok ? 200 : 400).json(data || { ok: false, error: 'Zalo API không phản hồi' });
});

// Endpoint đánh thức & gửi bản tin 06:00 sáng vào nhóm chat (gọi bởi cron-job.org)
app.all('/api/morning-digest', async (req, res) => {
  if (!requireCronAuth(req, res)) return;
  if (!MORNING_CHAT_ID) {
    return res.status(400).json({ ok: false, error: 'Chưa cấu hình MORNING_CHAT_ID trên Render' });
  }

  const today = getVietnamDateParts();
  const force = req.query.force === '1';
  if (!force && lastDigestDate === today.dateKey) {
    return res.status(200).json({ ok: true, skipped: true, date: today.dateKey });
  }
  if (digestInFlight) {
    return res.status(202).json({ ok: true, inFlight: true, date: today.dateKey });
  }

  digestInFlight = true;
  try {
    const text = await buildWeatherReport(0, true);
    if (!text) {
      return res.status(502).json({ ok: false, error: 'Không lấy được dữ liệu thời tiết' });
    }
    const solarText = `${today.weekday}, ${today.dateDisplay}`;
    const lunarText = formatLunar(today.day, today.month, today.year);
    const digestAi = ai.hasAI()
      ? await ai.formatMorningDigestWithAI(text, solarText, lunarText)
      : null;
    const sent = await sendMessage(MORNING_CHAT_ID, digestAi || text);
    if (sent) {
      lastDigestDate = today.dateKey;
      return res.status(200).json({ ok: true, sent: true, date: today.dateKey });
    }
    return res.status(500).json({ ok: false, error: 'Zalo API gửi tin thất bại — kiểm tra Logs' });
  } catch (err) {
    console.error('[Morning Digest lỗi]:', err);
    return res.status(500).json({ ok: false, error: err.message });
  } finally {
    digestInFlight = false;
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
  const eventName = body.event_name;
  if (!eventName || eventName === 'message.unsupported.received' || !body.message) {
    return;
  }

  if (!SUPPORTED_EVENTS.has(eventName)) {
    console.log('[Webhook] Bỏ qua sự kiện chưa xử lý:', eventName);
    return;
  }

  const msgId = body.message?.message_id || body.message?.msg_id || '';
  if (isDuplicateMessage(msgId)) return;
  processIncomingEvent(eventName, body.message).catch((err) => {
    console.error(`[Xử lý ${eventName} lỗi]:`, err);
  });
});

// ====== KHỞI ĐỘNG & TẮT AN TOÀN ======
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server đang lắng nghe tại cổng ${PORT}`);
  if (!zalo.isConfigured()) console.warn('⚠️ Thiếu biến BOT_TOKEN');
  if (!SECRET_TOKEN) console.warn('⚠️ Thiếu biến SECRET_TOKEN');
  if (!CRON_SECRET) console.warn('⚠️ Thiếu biến CRON_SECRET');
  if (!MORNING_CHAT_ID) console.warn('⚠️ Chưa gắn MORNING_CHAT_ID (sẽ bổ sung sau khi gõ /id trong nhóm)');
  reminders.startScheduler(sendMessage);
  fetchBotInfoOnBoot().catch(() => {});
});

async function shutdown(signal) {
  console.log(`[Shutdown] Nhận tín hiệu ${signal}, đang lưu nhắc việc và đóng server...`);
  const forceExit = setTimeout(() => process.exit(0), 5000);
  forceExit.unref();
  try {
    await new Promise((resolve) => server.close(() => resolve()));
    await reminders.flushNow();
  } catch (err) {
    console.error('[Shutdown lỗi]:', err.message);
  }
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
