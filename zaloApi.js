// zaloApi.js — Client đầy đủ 12 API chính thức của Zalo Bot Platform
// Tham chiếu tài liệu 23 trang (cập nhật 21/12/2026)

const BOT_TOKEN = (process.env.BOT_TOKEN || '').trim();
const API_BASE = BOT_TOKEN
  ? `https://bot-api.zaloplatforms.com/bot${BOT_TOKEN}`
  : '';

// Bảng mã lỗi chính thức (Phần E2 tài liệu Zalo Bot Platform)
const ZALO_ERROR_HINTS = {
  400: 'Bad request: thiếu tham số bắt buộc hoặc tham số không hợp lệ',
  401: 'Unauthorized: BOT_TOKEN đã hết hạn hoặc không hợp lệ',
  403: 'Internal server error (theo tài liệu Zalo Bot): lỗi hệ thống, có thể thử lại',
  404: 'Not found: sai đường dẫn hoặc tên API không hợp lệ',
  408: 'Request timeout: getUpdates không có sự kiện mới',
  410: 'chat_id không hợp lệ',
  422: 'Bot không được phép gửi tin nhắn tới chat_id này',
  423: 'Nội dung tin nhắn chứa từ ngữ nhạy cảm hoặc bị cấm',
  424: 'Hình ảnh không hợp lệ (sendPhoto)',
  425: 'Sticker không hợp lệ (sendSticker)',
  426: 'Vượt quá số lần gọi testWebhook trong ngày',
  428: 'Tệp âm thanh không hợp lệ (sendVoice)',
  429: 'Quota exceeded: đã vượt hạn mức tin nhắn hàng tháng của Bot',
  431: 'file_url không hợp lệ (sendFile)',
  432: 'Định dạng tệp không được hỗ trợ (sendFile)',
  433: 'Tệp vượt quá kích thước cho phép (sendFile)',
  503: 'Hệ thống đang bảo trì, vui lòng thử lại sau',
};

// Danh sách đuôi tệp sendFile hỗ trợ chính thức (Phần B12)
const SUPPORTED_FILE_EXTS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'txt', 'csv',
  'zip', 'rar', '7z', 'gz',
  'png', 'jpg', 'jpeg', 'gif', 'webp',
  'mp3', 'm4a', 'aac', 'wav', 'mp4', 'mov',
]);

function isConfigured() {
  return Boolean(API_BASE);
}

// Thoát ký tự định dạng cho parse_mode="markdown" của Zalo Bot
function escapeMd(value) {
  return String(value ?? '').replace(/([\\*_~`{}])/g, '\\$1');
}

function isPublicHttpsUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'https:') return false;
    if (u.port && u.port !== '443') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^169\.254\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function splitText(text, maxLen = 1950) {
  if (text.length <= maxLen) return [text];
  const chunks = [];
  let remaining = text;
  while (remaining.length > maxLen) {
    let idx = remaining.lastIndexOf('\n\n', maxLen);
    if (idx < maxLen * 0.5) idx = remaining.lastIndexOf('\n', maxLen);
    if (idx < maxLen * 0.5) idx = remaining.lastIndexOf(' ', maxLen);
    if (idx < maxLen * 0.5) {
      idx = maxLen;
      const code = remaining.charCodeAt(idx - 1);
      if (code >= 0xD800 && code <= 0xDBFF) idx -= 1; // tránh cắt đôi emoji surrogate pair
    }
    chunks.push(remaining.slice(0, idx).trimEnd());
    remaining = remaining.slice(idx).trimStart();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

async function callApi(method, payload = {}, { retries = 0, timeoutMs = 8000 } = {}) {
  if (!API_BASE) {
    console.warn(`[Zalo API] Thiếu BOT_TOKEN, bỏ qua ${method}`);
    return null;
  }

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(`${API_BASE}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });

      const data = await response.json().catch(() => ({
        ok: false,
        error_code: response.status,
        description: `Invalid JSON (HTTP ${response.status})`,
      }));

      if (!data.ok) {
        const code = Number(data.error_code);
        const hint = ZALO_ERROR_HINTS[code];
        const detail = data.description || hint || `HTTP ${response.status}`;
        if (code === 429) {
          console.error(`[Zalo API QUOTA] ${method} -> code=429 | ${detail}`);
        } else if (code === 401) {
          console.error(`[Zalo API AUTH] ${method} -> code=401 | ${detail}`);
        } else {
          console.error(`[Zalo API lỗi] ${method} -> code=${data.error_code} | ${detail}`);
        }
        const retryable = code === 503 || code === 403 || (response.status >= 500 && response.status < 600);
        if (retryable && attempt < retries) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
      }
      return data;
    } catch (err) {
      console.error(`[Zalo API network] ${method} (lần ${attempt + 1}):`, err.message);
      if (attempt < retries && err?.name !== 'TimeoutError') {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      return null;
    }
  }
  return null;
}

// B1. getMe
function getMe(opts = { retries: 1, timeoutMs: 8000 }) {
  return callApi('getMe', {}, opts);
}

// B2. getUpdates (chỉ dùng cho local/dev khi chưa bật Webhook)
function getUpdates(timeoutSec = 30) {
  const t = Math.min(Math.max(1, Number(timeoutSec) || 30), 60);
  return callApi('getUpdates', { timeout: String(t) }, { retries: 0, timeoutMs: (t + 5) * 1000 });
}

// B3. setWebhook
async function setWebhook(url, secretToken) {
  const cleanUrl = String(url || '').trim();
  const cleanSecret = String(secretToken || '').trim();
  if (!isPublicHttpsUrl(cleanUrl)) {
    return { ok: false, error_code: 400, description: 'Webhook URL phải là HTTPS công khai (cổng mặc định).' };
  }
  if (cleanSecret.length < 8 || cleanSecret.length > 256) {
    return { ok: false, error_code: 400, description: 'secret_token phải dài từ 8 đến 256 ký tự.' };
  }
  return callApi('setWebhook', { url: cleanUrl, secret_token: cleanSecret }, { retries: 0, timeoutMs: 12000 });
}

// B4. testWebhook (giới hạn số lần/ngày — mã lỗi 426)
function testWebhook() {
  return callApi('testWebhook', {}, { retries: 0, timeoutMs: 12000 });
}

// B5. deleteWebhook
function deleteWebhook() {
  return callApi('deleteWebhook', {}, { retries: 0, timeoutMs: 8000 });
}

// B6. getWebhookInfo
function getWebhookInfo() {
  return callApi('getWebhookInfo', {}, { retries: 1, timeoutMs: 8000 });
}

// B7. sendMessage (hỗ trợ parse_mode: "markdown"|"html" và text_styles)
async function sendMessage(chatId, text, options = {}) {
  const clean = String(text || '').trim();
  if (!clean) return false;
  const chunks = splitText(clean, 1950);
  let allOk = true;

  for (const chunk of chunks) {
    if (!chunk) continue;
    const payload = {
      chat_id: String(chatId),
      text: chunk,
    };
    if (options.parseMode === 'markdown' || options.parseMode === 'html') {
      payload.parse_mode = options.parseMode;
    } else if (Array.isArray(options.textStyles) && options.textStyles.length > 0) {
      payload.text_styles = options.textStyles;
    }

    // Không tự retry sendMessage khi lỗi mạng để tránh gửi lặp tốn quota
    let res = await callApi('sendMessage', payload, { retries: 0, timeoutMs: 8000 });

    // Nếu Rich Text bị từ chối với mã 400 (lỗi markup), fallback an toàn sang văn bản thuần
    if (res && !res.ok && Number(res.error_code) === 400 && (payload.parse_mode || payload.text_styles)) {
      const plainText = options.plainFallback
        ? String(options.plainFallback).slice(0, 1950)
        : chunk.replace(/\\([\\*_~`{}])/g, '$1');
      res = await callApi('sendMessage', { chat_id: String(chatId), text: plainText }, { retries: 0, timeoutMs: 8000 });
    }

    if (!res || !res.ok) {
      allOk = false;
      const code = Number(res?.error_code);
      if (code === 429 || code === 401 || code === 410 || code === 422) break;
    }
  }
  return allOk;
}

// B8. sendPhoto (qua HTTPS URL công khai; tối đa 2MB, JPEG/PNG/WebP)
async function sendPhoto(chatId, photoUrl, caption = '') {
  if (!isPublicHttpsUrl(photoUrl)) {
    return { ok: false, error_code: 424, description: 'photo URL phải là HTTPS công khai.' };
  }
  const payload = { chat_id: String(chatId), photo: String(photoUrl).trim() };
  const cap = String(caption || '').trim();
  if (cap) payload.caption = cap.slice(0, 2000);
  return callApi('sendPhoto', payload, { retries: 0, timeoutMs: 12000 });
}

// B9. sendSticker
async function sendSticker(chatId, stickerId) {
  const sid = String(stickerId || '').trim();
  if (!sid) return { ok: false, error_code: 425, description: 'Thiếu mã sticker.' };
  return callApi('sendSticker', { chat_id: String(chatId), sticker: sid }, { retries: 0, timeoutMs: 8000 });
}

// B10. sendChatAction (typing | upload_photo)
function sendChatAction(chatId, action = 'typing') {
  return callApi('sendChatAction', {
    chat_id: String(chatId),
    action,
  }, { retries: 0, timeoutMs: 4000 }).catch(() => null);
}

// B11. sendVoice (qua HTTPS URL .aac công khai; tối đa 16MB, không có caption)
async function sendVoice(chatId, voiceUrl) {
  if (!isPublicHttpsUrl(voiceUrl)) {
    return { ok: false, error_code: 428, description: 'voice_url phải là HTTPS công khai.' };
  }
  return callApi('sendVoice', {
    chat_id: String(chatId),
    voice_url: String(voiceUrl).trim(),
  }, { retries: 0, timeoutMs: 12000 });
}

// B12. sendFile (qua HTTPS URL công khai; tối đa 20MB, kiểm tra phần mở rộng)
async function sendFile(chatId, fileUrl, { fileName = '', caption = '' } = {}) {
  const cleanUrl = String(fileUrl || '').trim();
  if (!isPublicHttpsUrl(cleanUrl)) {
    return { ok: false, error_code: 431, description: 'file_url phải là HTTPS công khai.' };
  }
  const cleanName = String(fileName || '').trim().slice(0, 255);
  const nameToCheck = cleanName || new URL(cleanUrl).pathname;
  const dotIdx = nameToCheck.lastIndexOf('.');
  if (dotIdx !== -1) {
    const ext = nameToCheck.slice(dotIdx + 1).toLowerCase();
    if (ext && !SUPPORTED_FILE_EXTS.has(ext)) {
      return { ok: false, error_code: 432, description: `Định dạng .${ext} không được Zalo hỗ trợ.` };
    }
  }
  const payload = { chat_id: String(chatId), file_url: cleanUrl };
  if (cleanName) payload.file_name = cleanName;
  const cap = String(caption || '').trim();
  if (cap) payload.caption = cap.slice(0, 2000);
  return callApi('sendFile', payload, { retries: 0, timeoutMs: 15000 });
}

module.exports = {
  ZALO_ERROR_HINTS,
  SUPPORTED_FILE_EXTS,
  isConfigured,
  isPublicHttpsUrl,
  escapeMd,
  splitText,
  callApi,
  getMe,
  getUpdates,
  setWebhook,
  testWebhook,
  deleteWebhook,
  getWebhookInfo,
  sendMessage,
  sendPhoto,
  sendSticker,
  sendChatAction,
  sendVoice,
  sendFile,
};
