const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, 'reminders.json');
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const MAX_PER_CHAT = 30;
const MAX_TOTAL = 120;
const MAX_AHEAD_MS = 365 * 24 * 60 * 60 * 1000;
const MAX_LATE_MS = 6 * 60 * 60 * 1000;

function cleanEnv(val) {
  return String(val || '').trim().replace(/^["']|["']$/g, '').trim();
}

const REDIS_URL = cleanEnv(process.env.UPSTASH_REDIS_REST_URL).replace(/\/+$/, '');
const REDIS_TOKEN = cleanEnv(process.env.UPSTASH_REDIS_REST_TOKEN);
const REDIS_KEY = cleanEnv(process.env.REMINDERS_REDIS_KEY) || 'zalo_bot:reminders_v1';
const USE_REDIS = Boolean(REDIS_URL && REDIS_TOKEN);
const NTFY_BASE_URL = (cleanEnv(process.env.NTFY_BASE_URL) || 'https://ntfy.sh').replace(/\/+$/, '');
const NTFY_TOPIC = cleanEnv(process.env.NTFY_TOPIC);
const NTFY_TOKEN = cleanEnv(process.env.NTFY_TOKEN);
const ALARM_CHAT_IDS = cleanEnv(process.env.NTFY_ALLOWED_CHAT_IDS)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const USE_NTFY = Boolean(NTFY_TOPIC);
const ALARM_WINDOW_MS = 23.5 * 60 * 60 * 1000;
const alarmInFlight = new Set();

let items = [];
let nextId = 1;
let schedulerStarted = false;
let isChecking = false;
let remoteReady = !USE_REDIS;
let loadInFlight = null;
let flushInFlight = null;
let needsSync = false;
let pendingAdded = [];

function normalizeList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((r) => r && r.chatId && r.text && Number.isFinite(r.dueAt));
}

function recomputeNextId() {
  nextId = items.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1;
}

async function redisCmd(args) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(REDIS_URL, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + REDIS_TOKEN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    if (json && json.error) throw new Error(String(json.error));
    return json ? json.result : null;
  } finally {
    clearTimeout(timer);
  }
}

function loadLocal() {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    items = normalizeList(raw);
    recomputeNextId();
  } catch (err) {
    console.warn('[Reminders] Không đọc được reminders.json:', err.message);
    items = [];
  }
}

async function loadFromRedis() {
  if (!USE_REDIS || remoteReady) return true;
  if (loadInFlight) return loadInFlight;
  loadInFlight = (async () => {
    try {
      const result = await redisCmd(['GET', REDIS_KEY]);
      let remoteItems = [];
      if (result) {
        const parsed = typeof result === 'string' ? JSON.parse(result) : result;
        remoteItems = normalizeList(parsed);
      }
      const merged = remoteItems.slice();
      let maxId = merged.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
      const localToKeep = pendingAdded.slice();
      for (const lr of localToKeep) {
        maxId += 1;
        merged.push({ ...lr, id: maxId });
      }
      items = merged;
      nextId = maxId + 1;
      pendingAdded = [];
      remoteReady = true;
      console.log('[Reminders] Đã tải ' + items.length + ' nhắc việc từ Upstash Redis.');
      scheduleNextTick();
      if (localToKeep.length > 0 || needsSync) {
        needsSync = true;
        flushToRedis();
      }
      return true;
    } catch (err) {
      console.error('[Reminders] Lỗi tải từ Upstash Redis (sẽ thử lại):', err.message);
      return false;
    } finally {
      loadInFlight = null;
    }
  })();
  return loadInFlight;
}

function flushToRedis() {
  if (!USE_REDIS || !remoteReady || flushInFlight) return;
  flushInFlight = (async () => {
    while (needsSync) {
      needsSync = false;
      const snapshot = JSON.stringify(items);
      let ok = false;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          await redisCmd(['SET', REDIS_KEY, snapshot]);
          ok = true;
          break;
        } catch (err) {
          console.error('[Reminders] Lỗi lưu Upstash Redis (lần ' + attempt + '):', err.message);
          if (attempt < 2) await new Promise((r) => setTimeout(r, 800));
        }
      }
      if (!ok) {
        needsSync = true;
        break;
      }
    }
  })().finally(() => {
    flushInFlight = null;
  });
}

let localWriteInFlight = null;
let localWriteQueued = false;
let schedulerTimer = null;
let schedulerSendFn = null;

function flushLocal() {
  if (USE_REDIS || localWriteInFlight) return;
  localWriteInFlight = (async () => {
    while (localWriteQueued) {
      localWriteQueued = false;
      const snapshot = JSON.stringify(items);
      const tmpFile = DATA_FILE + '.tmp';
      try {
        await fs.promises.writeFile(tmpFile, snapshot, 'utf8');
        await fs.promises.rename(tmpFile, DATA_FILE);
      } catch (err) {
        console.error('[Reminders] Lỗi lưu reminders.json:', err.message);
      }
    }
  })().finally(() => {
    localWriteInFlight = null;
  });
}

function save() {
  if (USE_REDIS) {
    needsSync = true;
    if (remoteReady) {
      flushToRedis();
    } else if (!loadInFlight) {
      loadFromRedis();
    }
    return;
  }
  localWriteQueued = true;
  flushLocal();
}

async function flushNow() {
  if (USE_REDIS) {
    if (loadInFlight) await loadInFlight;
    if (remoteReady && needsSync) flushToRedis();
    if (flushInFlight) await flushInFlight;
    return;
  }
  if (localWriteQueued) flushLocal();
  if (localWriteInFlight) await localWriteInFlight;
}

function sanitizeAlarmLabel(text) {
  return String(text || 'Nhắc việc')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\|/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'Nhắc việc';
}

function getVNParts(ts) {
  const d = new Date(ts + VN_OFFSET_MS);
  return {
    y: d.getUTCFullYear(),
    mo: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    hh: d.getUTCHours(),
    mm: d.getUTCMinutes(),
  };
}

function isAlarmChatAllowed(chatId) {
  if (!USE_NTFY) return false;
  if (!ALARM_CHAT_IDS.length) return true;
  return ALARM_CHAT_IDS.includes(String(chatId));
}

function canSetNativeAlarmNow(dueAt, nowMs = Date.now()) {
  const diff = dueAt - nowMs;
  if (diff < 60 * 1000 || diff > ALARM_WINDOW_MS) return false;
  const dueP = getVNParts(dueAt);
  const nowP = getVNParts(nowMs);
  if (dueP.y === nowP.y && dueP.mo === nowP.mo && dueP.d === nowP.d && dueP.hh === nowP.hh && dueP.mm === nowP.mm) {
    return false;
  }
  return true;
}

function alarmKey(rec) {
  return rec.chatId + ':' + rec.createdAt + ':' + rec.dueAt;
}

function findLiveRecord(rec) {
  return items.find(
    (x) =>
      x === rec ||
      (x.chatId === rec.chatId && x.createdAt === rec.createdAt && x.dueAt === rec.dueAt && x.text === rec.text)
  );
}

async function sendNtfy({ title, message, priority = 3, tags = ['alarm_clock'] }) {
  if (!USE_NTFY) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (NTFY_TOKEN) headers.Authorization = 'Bearer ' + NTFY_TOKEN;
    const res = await fetch(NTFY_BASE_URL + '/', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        topic: NTFY_TOPIC,
        title,
        message,
        priority,
        tags,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return true;
  } catch (err) {
    console.error('[Reminders][ntfy] Lỗi gửi:', err.message);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function pushClockAlarm(rec) {
  if (!isAlarmChatAllowed(rec.chatId) || rec.alarmSent) return false;
  const key = alarmKey(rec);
  if (alarmInFlight.has(key)) return false;
  alarmInFlight.add(key);
  try {
    const liveBefore = findLiveRecord(rec);
    if (!liveBefore || liveBefore.alarmSent) return false;
    liveBefore.alarmAttempts = (liveBefore.alarmAttempts || 0) + 1;

    const p = getVNParts(rec.dueAt);
    const label = sanitizeAlarmLabel(rec.text);
    const ok = await sendNtfy({
      title: 'Đặt báo thức ' + pad2(p.hh) + ':' + pad2(p.mm),
      message: 'BT|' + pad2(p.hh) + '|' + pad2(p.mm) + '|' + label,
      priority: 3,
      tags: ['alarm_clock'],
    });
    const liveAfter = findLiveRecord(rec);
    if (liveAfter) {
      if (ok) {
        liveAfter.alarmSent = true;
        console.log('[Reminders][ntfy] Đã gửi lệnh đặt báo thức ' + pad2(p.hh) + ':' + pad2(p.mm) + ' | ' + label);
      }
      save();
    }
    return ok;
  } finally {
    alarmInFlight.delete(key);
  }
}

async function pushUrgentRing(rec) {
  if (!isAlarmChatAllowed(rec.chatId)) return false;
  return sendNtfy({
    title: 'NHẮC VIỆC NGAY',
    message: 'RING|' + sanitizeAlarmLabel(rec.text),
    priority: 5,
    tags: ['rotating_light'],
  });
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatTimeVN(ts) {
  const d = new Date(ts + VN_OFFSET_MS);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} ngày ${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

function formatShortVN(ts) {
  const d = new Date(ts + VN_OFFSET_MS);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} ${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}`;
}

function formatDuration(ms) {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  if (totalSec < 60) return `${totalSec} giây`;
  const totalMin = Math.round(totalSec / 60);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  const parts = [];
  if (days) parts.push(`${days} ngày`);
  if (hours) parts.push(`${hours} giờ`);
  if (mins) parts.push(`${mins} phút`);
  return parts.join(' ');
}

function applyPeriod(hour, periodRaw) {
  let h = hour;
  const p = String(periodRaw || '').toLowerCase();
  if (!p) return h;
  if (p === 'chiều' || p === 'chieu' || p === 'tối' || p === 'toi' || p === 'đêm' || p === 'dem') {
    if (p === 'đêm' || p === 'dem') {
      if (h === 12) return 0;
      if (h < 12 && h >= 7) return h + 12;
      return h;
    }
    if (h < 12) h += 12;
  } else if (p === 'sáng' || p === 'sang') {
    if (h === 12) h = 0;
  } else if (p === 'trưa' || p === 'trua') {
    if (h >= 1 && h <= 10) h += 12;
  }
  return h;
}

function isValidYMD(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
}

function cleanContent(str) {
  return String(str || '').replace(/^[\s,:;\-]+/, '').trim();
}

function parseReminderInput(input, nowMs = Date.now()) {
  let s = String(input || '').trim();
  if (!s) return null;

  // 1) Thời gian tương đối: 15p, 30 phút, 1h30p, 1 tiếng 20 phút, sau 2h, 2h nữa, 30s...
  let m = s.match(/^(?:sau\s+)?(\d{1,3})\s*(?:giờ|gio|tiếng|tieng|h|g)\s*(\d{1,2})\s*(?:phút|phut|p)(?=\s|$|[,.:;\-])/i);
  if (m) {
    const ms = (Number(m[1]) * 60 + Number(m[2])) * 60 * 1000;
    const text = cleanContent(s.slice(m[0].length).replace(/^\s*(?:nữa|nua)(?=\s|$|[,.:;\-])/i, ''));
    return ms > 0 ? { dueAt: nowMs + ms, text } : null;
  }

  m = s.match(/^sau\s+(\d{1,3})\s*(?:giờ|gio|tiếng|tieng|h|g)(?:\s*(\d{1,2}))?(?=\s|$|[,.:;\-])/i);
  if (m) {
    const ms = (Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0)) * 60 * 1000;
    const text = cleanContent(s.slice(m[0].length).replace(/^\s*(?:nữa|nua)(?=\s|$|[,.:;\-])/i, ''));
    return ms > 0 ? { dueAt: nowMs + ms, text } : null;
  }

  m = s.match(/^(\d{1,3})\s*(?:tiếng|tieng)(?:\s+(\d{1,2})\s*(?:phút|phut|p))?(?=\s|$|[,.:;\-])/i);
  if (m) {
    const ms = (Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0)) * 60 * 1000;
    const text = cleanContent(s.slice(m[0].length).replace(/^\s*(?:nữa|nua)(?=\s|$|[,.:;\-])/i, ''));
    return ms > 0 ? { dueAt: nowMs + ms, text } : null;
  }

  m = s.match(/^(\d{1,3})\s*(?:giờ|gio|h|g)\s+(?:nữa|nua)(?=\s|$|[,.:;\-])/i);
  if (m) {
    const ms = Number(m[1]) * 3600 * 1000;
    const text = cleanContent(s.slice(m[0].length));
    return ms > 0 ? { dueAt: nowMs + ms, text } : null;
  }

  m = s.match(/^(?:sau\s+)?(\d{1,4})\s*(?:phút|phut|p)(?:\s+(\d{1,2})\s*(?:giây|giay|s))?(?=\s|$|[,.:;\-])/i);
  if (m) {
    const ms = (Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0)) * 1000;
    const text = cleanContent(s.slice(m[0].length).replace(/^\s*(?:nữa|nua)(?=\s|$|[,.:;\-])/i, ''));
    return ms > 0 ? { dueAt: nowMs + ms, text } : null;
  }

  m = s.match(/^(?:sau\s+)?(\d{1,5})\s*(?:giây|giay|s)(?=\s|$|[,.:;\-])/i);
  if (m) {
    const ms = Number(m[1]) * 1000;
    const text = cleanContent(s.slice(m[0].length).replace(/^\s*(?:nữa|nua)(?=\s|$|[,.:;\-])/i, ''));
    return ms > 0 ? { dueAt: nowMs + ms, text } : null;
  }

  // 2) Ngày cụ thể hoặc hôm nay / mai / mốt / tối nay / sáng mai...
  const vnNow = new Date(nowMs + VN_OFFSET_MS);
  let y = vnNow.getUTCFullYear();
  let mo = vnNow.getUTCMonth() + 1;
  let d = vnNow.getUTCDate();
  let explicitDate = false;
  let yearExplicit = false;
  let dateWasRelativeToday = false;
  let prePeriod = '';

  let rest = s;
  let dm = rest.match(/^(sáng|sang|trưa|trua|chiều|chieu|tối|toi|đêm|dem)\s+(nay|mai|mốt|mot|kia)(?:\s+(?:vào\s+lúc|lúc|vào))?\s+/i);
  if (dm) {
    prePeriod = dm[1];
    const dw = dm[2].toLowerCase();
    const offset = dw === 'mai' ? 1 : (dw === 'mốt' || dw === 'mot' || dw === 'kia' ? 2 : 0);
    const t = new Date(Date.UTC(y, mo - 1, d + offset));
    y = t.getUTCFullYear(); mo = t.getUTCMonth() + 1; d = t.getUTCDate();
    explicitDate = true;
    dateWasRelativeToday = offset === 0;
    rest = rest.slice(dm[0].length);
  } else {
    dm = rest.match(/^(?:(?:vào\s+)?ngày\s+)?(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\s*(?:vào\s+lúc|lúc|vào)?\s*/i);
    if (dm && /^\d{1,2}\s*[:hHgG]|\d{1,2}\s*(?:giờ|gio)/i.test(rest.slice(dm[0].length))) {
      const dd = Number(dm[1]);
      const mm = Number(dm[2]);
      let yy = dm[3] ? Number(dm[3]) : y;
      if (yy < 100) yy += 2000;
      if (!isValidYMD(yy, mm, dd)) return null;
      y = yy; mo = mm; d = dd;
      explicitDate = true;
      yearExplicit = Boolean(dm[3]);
      rest = rest.slice(dm[0].length);
    } else {
      dm = rest.match(/^(?:(?:vào\s+)?(?:ngày\s+)?)?(hôm\s+nay|hom\s+nay|ngày\s+mai|ngay\s+mai|mai|ngày\s+mốt|ngay\s+mot|mốt|mot|ngày\s+kia|ngay\s+kia)(?:\s+(?:vào\s+lúc|lúc|vào))?\s+/i);
      if (dm) {
        const dw = dm[1].toLowerCase().replace(/\s+/g, ' ');
        const offset = dw.includes('mai') ? 1 : (dw.includes('mốt') || dw.includes('mot') || dw.includes('kia') ? 2 : 0);
        const t = new Date(Date.UTC(y, mo - 1, d + offset));
        y = t.getUTCFullYear(); mo = t.getUTCMonth() + 1; d = t.getUTCDate();
        explicitDate = true;
        dateWasRelativeToday = offset === 0;
        rest = rest.slice(dm[0].length);
      } else {
        rest = rest.replace(/^(?:vào\s+lúc|lúc|vào)\s+/i, '');
      }
    }
  }

  // 3) Giờ: 19:30, 19h30, 9 giờ 30 sáng, 7h tối, 8 giờ sáng...
  let tm = rest.match(/^(\d{1,2})\s*(?::|h|g|giờ|gio)\s*(\d{2})(?!\d)(?:\s*(?:phút|phut|p)(?=\s|$|[,.:;\-]))?(?:\s*(sáng|sang|trưa|trua|chiều|chieu|tối|toi|đêm|dem)(?=\s|$|[,.:;\-]))?(?:\s+(hôm\s+nay|hom\s+nay|nay|này|mai|mốt|mot))?(?=\s|$|[,.:;\-])/i);
  if (!tm) {
    tm = rest.match(/^(\d{1,2})\s*(?:h|g|giờ|gio)(?=\s|$|[,.:;\-])(?:\s*(sáng|sang|trưa|trua|chiều|chieu|tối|toi|đêm|dem)(?=\s|$|[,.:;\-]))?(?:\s+(hôm\s+nay|hom\s+nay|nay|này|mai|mốt|mot))?(?=\s|$|[,.:;\-])/i);
    if (tm) tm = [tm[0], tm[1], '0', tm[2], tm[3]];
  }
  if (!tm) return null;

  const hhRaw = Number(tm[1]);
  const mm = Number(tm[2]);
  const period = tm[3] || prePeriod;
  const periodLower = String(period || '').toLowerCase();
  const tailDay = String(tm[4] || '').toLowerCase().replace(/\s+/g, ' ');

  if (hhRaw > 23 || mm > 59) return null;
  const hh = applyPeriod(hhRaw, period);
  if (hh > 23) return null;

  if (!explicitDate && tailDay) {
    const offset = tailDay === 'mai' ? 1 : (tailDay === 'mốt' || tailDay === 'mot' ? 2 : 0);
    if (offset > 0) {
      const t = new Date(Date.UTC(y, mo - 1, d + offset));
      y = t.getUTCFullYear(); mo = t.getUTCMonth() + 1; d = t.getUTCDate();
    } else {
      dateWasRelativeToday = true;
    }
    explicitDate = true;
  }

  // Trường hợp "tối nay 12h đêm" / "12h đêm nay" -> 00:00 rạng sáng ngày hôm sau
  const isMidnightTonight = hh === 0 && (periodLower === 'đêm' || periodLower === 'dem') && (!explicitDate || dateWasRelativeToday);
  let dueAt = Date.UTC(y, mo - 1, d, hh, mm, 0, 0) - VN_OFFSET_MS;
  if (isMidnightTonight && dueAt <= nowMs) {
    dueAt += 24 * 3600 * 1000;
  } else if (dueAt <= nowMs) {
    if (!explicitDate) {
      dueAt += 24 * 3600 * 1000;
    } else if (!yearExplicit && !dateWasRelativeToday) {
      const nextY = Date.UTC(y + 1, mo - 1, d, hh, mm, 0, 0) - VN_OFFSET_MS;
      if (nextY > nowMs && nextY - nowMs <= MAX_AHEAD_MS) dueAt = nextY;
    }
  }

  const text = cleanContent(rest.slice(tm[0].length));
  return { dueAt, text };
}

function getHelpText() {
  return [
    '⏰ Cách dùng lệnh nhắc việc:',
    '• /nhac 19:30 Đi siêu thị',
    '• /nhac 15p Tắt bếp (hoặc 1h30p, 2 tiếng)',
    '• /nhac mai 7h Dậy sớm',
    '• /nhac 25/12 9h Mua quà',
    '• /nhac ds — xem danh sách đang chờ',
    '• /nhac xoa 1 — xoá nhắc số 1 (hoặc /nhac xoa all)',
    'Hoặc nhắn tự nhiên: "nhắc tôi 19h30 đi học"',
    USE_REDIS
      ? '✅ Lời nhắc được lưu an toàn trên Upstash Redis (không mất khi restart/deploy).'
      : '⚠️ Lưu ý: Render Free sẽ xoá lịch đang chờ nếu deploy/restart lại server.',
  ].join('\n');
}

function countChatReminders(chatId) {
  const key = String(chatId);
  let count = 0;
  for (const r of items) {
    if (String(r.chatId) === key) count += 1;
  }
  return count;
}

function getChatReminders(chatId) {
  const key = String(chatId);
  return items.filter((r) => String(r.chatId) === key).sort((a, b) => a.dueAt - b.dueAt);
}

function scheduleNextTick() {
  if (!schedulerStarted || !schedulerSendFn) return;
  if (schedulerTimer) {
    clearTimeout(schedulerTimer);
    schedulerTimer = null;
  }
  const now = Date.now();
  let delayMs = 30000;
  if ((USE_REDIS && !remoteReady) || (USE_REDIS && needsSync)) {
    delayMs = 10000;
  }
  if (items.length > 0) {
    let earliest = Infinity;
    for (const r of items) {
      if (r.dueAt < earliest) earliest = r.dueAt;
    }
    if (Number.isFinite(earliest)) {
      delayMs = Math.min(delayMs, Math.max(200, earliest - now));
    }
  }
  schedulerTimer = setTimeout(async () => {
    schedulerTimer = null;
    try {
      await checkDue(schedulerSendFn);
    } catch (e) {
      console.error('[Reminders]', e.message);
    } finally {
      scheduleNextTick();
    }
  }, delayMs);
}

function addReminder(chatId, creator, rawInput) {
  const parsed = parseReminderInput(rawInput);
  if (!parsed) return { ok: false, message: 'Chưa hiểu thời gian cần nhắc.\n' + getHelpText() };
  if (!parsed.text) return { ok: false, message: 'Bạn chưa ghi nội dung cần nhắc! Ví dụ: /nhac 19:30 Đi siêu thị' };

  const now = Date.now();
  if (parsed.dueAt <= now) return { ok: false, message: 'Thời gian nhắc đã qua mất rồi, chọn giờ khác ở tương lai nhé!' };
  if (parsed.dueAt - now > MAX_AHEAD_MS) return { ok: false, message: 'Chỉ hỗ trợ đặt nhắc tối đa trong 1 năm tới thôi nhé.' };
  if (items.length >= MAX_TOTAL) return { ok: false, message: 'Danh sách nhắc trên bot đã đầy, xoá bớt rồi thử lại nhé.' };
  if (countChatReminders(chatId) >= MAX_PER_CHAT) return { ok: false, message: `Nhóm/chat này đã đạt tối đa ${MAX_PER_CHAT} nhắc việc đang chờ.` };

  const rec = {
    id: nextId++,
    chatId: String(chatId),
    creator: String(creator || 'Bạn').slice(0, 50),
    text: parsed.text.slice(0, 300),
    dueAt: parsed.dueAt,
    createdAt: now,
    attempts: 0,
    alarmSent: false,
    alarmAttempts: 0,
  };
  items.push(rec);
  if (USE_REDIS && !remoteReady) pendingAdded.push(rec);
  save();
  scheduleNextTick();

  const canAlarmNow = isAlarmChatAllowed(chatId) && canSetNativeAlarmNow(rec.dueAt, now);
  if (canAlarmNow) pushClockAlarm(rec).catch(() => {});
  let alarmNote = '';
  if (isAlarmChatAllowed(chatId)) {
    if (canAlarmNow) {
      const p = getVNParts(rec.dueAt);
      alarmNote = '📱 Đang tạo báo thức gốc ' + pad2(p.hh) + ':' + pad2(p.mm) + ' (nhãn: ' + sanitizeAlarmLabel(rec.text) + ').';
    } else if (rec.dueAt - now > ALARM_WINDOW_MS) {
      alarmNote = '📱 Lịch xa hơn 23.5h — bot sẽ tự tạo báo thức gốc khi gần tới ngày.';
    } else {
      alarmNote = '📱 Lịch dưới 1 phút — ĐT sẽ nhận cảnh báo khẩn khi tới hạn.';
    }
  }
  const idx = getChatReminders(chatId).findIndex((r) => r.id === rec.id) + 1;
  return {
    ok: true,
    message: [
      `⏰ Đã đặt nhắc việc #${idx}`,
      `🕒 Lúc: ${formatTimeVN(rec.dueAt)} (còn ${formatDuration(rec.dueAt - now)})`,
      `📌 Nội dung: ${rec.text}`,
      ...(alarmNote ? [alarmNote] : []),
      'Gõ /nhac ds để xem hoặc /nhac xoa ' + idx + ' để huỷ.',
    ].join('\n'),
  };
}

function listReminders(chatId) {
  const list = getChatReminders(chatId);
  if (!list.length) return '📭 Hiện chưa có nhắc việc nào đang chờ.';
  const now = Date.now();
  const lines = [`📋 Danh sách nhắc việc (${list.length}):`];
  list.forEach((r, i) => {
    const left = r.dueAt > now ? `còn ${formatDuration(r.dueAt - now)}` : 'sắp gửi';
    lines.push(`${i + 1}. [${formatShortVN(r.dueAt)}] ${r.text} (${left})`);
  });
  lines.push('\nGõ /nhac xoa <số> hoặc /nhac xoa all để xoá.');
  return lines.join('\n');
}

function deleteReminder(chatId, arg) {
  const a = String(arg || '').trim().toLowerCase();
  const key = String(chatId);
  const list = getChatReminders(chatId);
  if (!list.length) return '📭 Không có nhắc việc nào để xoá.';
  if (!a) return 'Gõ /nhac xoa <số> hoặc /nhac xoa all nhé!\n\n' + listReminders(chatId);

  if (a === 'all' || a === 'het' || a === 'hết' || a === 'clear') {
    const removed = list.length;
    const hadAlarm = list.some((r) => r.alarmSent);
    items = items.filter((r) => String(r.chatId) !== key);
    if (USE_REDIS && !remoteReady) pendingAdded = pendingAdded.filter((r) => String(r.chatId) !== key);
    save();
    scheduleNextTick();
    return `🗑️ Đã xoá tất cả ${removed} nhắc việc.` + (hadAlarm ? '\nℹ️ Báo thức gốc trên ĐT không tự xoá — nhớ vào app Đồng hồ tắt nhé.' : '');
  }

  const num = Number(a.replace('#', ''));
  if (!Number.isInteger(num) || num < 1 || num > list.length) {
    return `Không tìm thấy nhắc số "${arg}". Gõ /nhac ds để kiểm tra lại số thứ tự nhé.`;
  }
  const target = list[num - 1];
  items = items.filter((r) => r.id !== target.id);
  if (USE_REDIS && !remoteReady) pendingAdded = pendingAdded.filter((r) => r.id !== target.id);
  save();
  scheduleNextTick();
  return `🗑️ Đã huỷ nhắc: [${formatShortVN(target.dueAt)}] ${target.text}` + (target.alarmSent ? '\nℹ️ Báo thức gốc trên ĐT không tự xoá — nhớ vào app Đồng hồ tắt nhé.' : '');
}

function handleCommand(chatId, creator, rawArg) {
  const arg = String(rawArg || '').trim();
  if (!arg) return getHelpText();
  const lower = arg.toLowerCase();
  if (/^(list|ds|danh\s*sách|danh\s*sach|xem)$/i.test(lower)) return listReminders(chatId);
  const delMatch = arg.match(/^(?:xoa|xoá|huy|huỷ|del|delete|clear)\s*(.*)$/i);
  if (delMatch) {
    return deleteReminder(chatId, /^clear$/i.test(arg) ? 'all' : delMatch[1]);
  }
  return addReminder(chatId, creator, arg).message;
}

function tryHandleNatural(chatId, creator, text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  if (/^(?:xem\s+nhắc\s+việc|xem\s+nhac\s+viec|danh\s+sách\s+nhắc(?:\s+việc)?|danh\s+sach\s+nhac(?:\s+viec)?|xem\s+lịch\s+nhắc)$/i.test(raw)) {
    return listReminders(chatId);
  }
  const prefix = raw.match(/^(?:nhắc|nhac)\s+(?:(?:lại|lai|giúp|giup|hộ|ho|dùm|dum|giùm|gium|tôi|toi|mình|minh|tao|tớ|to|em|anh|chị|chi|bạn|ban|cả\s+nhóm|ca\s+nhom|cả\s+nhà|ca\s+nha|mọi\s+người|moi\s+nguoi|mn)\s+)*/i);
  if (!prefix) return null;
  const body = raw.slice(prefix[0].length).trim();
  const parsed = parseReminderInput(body);
  if (!parsed || !parsed.text) return null; // không có thời gian rõ ràng -> để AI trả lời bình thường
  return addReminder(chatId, creator, body).message;
}

async function checkDue(sendMessageFn) {
  if (isChecking || typeof sendMessageFn !== 'function') return;
  isChecking = true;
  try {
    if (USE_REDIS && !remoteReady) {
      await loadFromRedis();
      if (!remoteReady) return;
    } else if (USE_REDIS && needsSync && !flushInFlight) {
      flushToRedis();
    }
    const now = Date.now();
    if (USE_NTFY) {
      const upcoming = items.filter(
        (r) => r.dueAt > now && isAlarmChatAllowed(r.chatId) && !r.alarmSent && (r.alarmAttempts || 0) < 3 && canSetNativeAlarmNow(r.dueAt, now)
      );
      for (const r of upcoming) await pushClockAlarm(r);
    }
    const due = items.filter((r) => r.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt);
    if (!due.length) return;

    let changed = false;
    for (const r of due) {
      const lateMs = now - r.dueAt;
      if (lateMs > MAX_LATE_MS) {
        items = items.filter((x) => x.id !== r.id);
        changed = true;
        continue;
      }
      const lateNote = lateMs >= 2 * 60 * 1000 ? ` (trễ ${Math.round(lateMs / 60000)} phút)` : '';
      if (!r.alarmSent && !r.ringSent && isAlarmChatAllowed(r.chatId)) {
        r.ringSent = true;
        changed = true;
        pushUrgentRing(r).catch(() => {});
      }
      const msg = [
        `⏰ NHẮC VIỆC${lateNote}`,
        `👤 ${r.creator}`,
        `📌 ${r.text}`,
        `🕒 Hẹn lúc: ${formatShortVN(r.dueAt)}`,
      ].join('\n');

      let ok = false;
      try {
        ok = Boolean(await sendMessageFn(r.chatId, msg));
      } catch (err) {
        console.error('[Reminders] Lỗi gửi tin:', err.message);
      }

      if (ok) {
        items = items.filter((x) => x.id !== r.id);
        changed = true;
      } else {
        r.attempts = (r.attempts || 0) + 1;
        changed = true;
        if (r.attempts >= 3) {
          items = items.filter((x) => x.id !== r.id);
        }
      }
    }
    if (changed) save();
  } finally {
    isChecking = false;
  }
}

function startScheduler(sendMessageFn) {
  if (USE_NTFY) console.log('[Reminders][ntfy] Đã bật báo thức ĐT (chat: ' + (ALARM_CHAT_IDS.length ? ALARM_CHAT_IDS.join(',') : 'tất cả') + ').');
  if (schedulerStarted) return;
  schedulerStarted = true;
  schedulerSendFn = sendMessageFn;
  if (USE_REDIS) {
    console.log('[Reminders] Đã khởi động chế độ Upstash Redis (đang tải dữ liệu...).');
    loadFromRedis().finally(() => scheduleNextTick());
  } else {
    loadLocal();
    console.log('[Reminders] Đã khởi động chế độ file cục bộ (' + items.length + ' nhắc đang chờ).');
    scheduleNextTick();
  }
}

function getStats() {
  return {
    count: items.length,
    storage: USE_REDIS ? 'redis' : 'local',
    remoteReady,
    needsSync,
  };
}

module.exports = {
  handleCommand,
  tryHandleNatural,
  listReminders,
  deleteReminder,
  startScheduler,
  flushNow,
  getStats,
  parseReminderInput,
};
