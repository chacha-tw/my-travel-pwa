/**
 * 自助旅行 PWA 後端 API (Google Apps Script)
 * 功能：
 * 1. 通行碼驗證 (APP_PASSCODE)：保護所有 Google Sheets 與 Drive 資料不被公開存取
 * 2. 讀取與寫入 Google Sheets (Itinerary, Accommodations, Expenses, Checklist, POI_Pool)
 * 3. 讀取 Google Drive 指定日期資料夾內的精選照片縮圖
 * 4. 每日早晨透過 LINE Messaging API 推播當日行程、住宿與花費摘要
 *
 * 【設定步驟】
 * 1. 在 Google Sheets 擴充功能開啟 Apps Script，貼上本程式碼。
 * 2. 點擊左側「專案設定 (齒輪)」->「指令碼屬性 (Script Properties)」，新增以下屬性：
 *    - APP_PASSCODE              : 你的專屬解鎖通行碼（必填，未設定將拒絕所有外部 API 請求）
 *    - DRIVE_ROOT_FOLDER_ID      : 存放每日照片資料夾的 Google Drive 根資料夾 ID
 *    - LINE_CHANNEL_ACCESS_TOKEN : LINE Developers 取得的 Channel Access Token
 *    - LINE_USER_ID              : 你的個人 LINE User ID (用於接收推播)
 * 3. 點擊右上角「部署」->「新增部署作業」（或「管理部署作業」更新版本）-> 類型選「網頁應用程式 (Web App)」：
 *    - 執行身分：我 (Me)
 *    - 誰可以存取：所有人 (Anyone)
 * 4. 複製產生的 Web App URL（/exec 結尾）填入前端 .env.local 與 GitHub Secrets 的 VITE_GAS_API_URL。
 */

const SHEET_NAMES = {
  ITINERARY: 'Itinerary',
  ACCOMMODATIONS: 'Accommodations',
  EXPENSES: 'Expenses',
  CHECKLIST: 'Checklist',
  POI_POOL: 'POI_Pool',
};

// ==========================================
// 0. 通行碼驗證 (Fail-Closed 安全機制)
// ==========================================
function verifyPasscode_(providedToken) {
  const props = PropertiesService.getScriptProperties();
  const expected = (props.getProperty('APP_PASSCODE') || '').trim();

  if (!expected) {
    return {
      ok: false,
      code: 'PASSCODE_NOT_CONFIGURED',
      message: 'GAS 尚未設定指令碼屬性 APP_PASSCODE，已拒絕存取以保護資料安全。',
    };
  }

  const candidate = String(providedToken || '').trim();
  if (!safeEqual_(expected, candidate)) {
    return {
      ok: false,
      code: 'INVALID_PASSCODE',
      message: '通行碼錯誤或未授權存取',
    };
  }

  return { ok: true };
}

function safeEqual_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// ==========================================
// 1. HTTP GET 處理 (保留相容性，同樣強制驗證 token)
// ==========================================
function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'getBootstrap';
  const token = (e && e.parameter && e.parameter.token) || '';

  const auth = verifyPasscode_(token);
  if (!auth.ok) {
    return jsonResponse_({
      status: 'unauthorized',
      code: auth.code,
      message: auth.message,
    });
  }

  try {
    if (action === 'getBootstrap') {
      return jsonResponse_(buildBootstrapPayload_());
    }

    if (action === 'getPhotos') {
      const dayFolder = (e && e.parameter && e.parameter.dayFolder) || 'Day1';
      const photos = getDrivePhotosByDayFolder_(dayFolder);
      return jsonResponse_({
        status: 'success',
        dayFolder: dayFolder,
        photos: photos,
      });
    }

    return jsonResponse_({ status: 'error', message: '未知的 GET action: ' + action });
  } catch (err) {
    return jsonResponse_({ status: 'error', message: err.toString() });
  }
}

// ==========================================
// 2. HTTP POST 處理 (安全讀取 + 通用資料表 CRUD)
//    前端統一使用 POST + text/plain 傳遞 JSON（避免 CORS Preflight 且不讓 token 曝光於 URL）
// ==========================================
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error('缺少 POST Body 內容');
    }

    const request = JSON.parse(e.postData.contents);
    const auth = verifyPasscode_(request.token);
    if (!auth.ok) {
      return jsonResponse_({
        status: 'unauthorized',
        code: auth.code,
        message: auth.message,
      });
    }

    const action = request.action;

    // 安全讀取操作（透過 POST Body 傳遞 token）
    if (action === 'getBootstrap') {
      return jsonResponse_(buildBootstrapPayload_());
    }

    if (action === 'getPhotos') {
      const dayFolder = request.dayFolder || 'Day1';
      const photos = getDrivePhotosByDayFolder_(dayFolder);
      return jsonResponse_({
        status: 'success',
        dayFolder: dayFolder,
        photos: photos,
      });
    }

    if (action === 'verifyAuth') {
      return jsonResponse_({ status: 'success', authenticated: true });
    }

    // 通用資料表 CRUD 操作
    const sheetName = request.sheet; // 'Itinerary' | 'Accommodations' | 'Expenses' | 'Checklist'
    const data = request.data || {};

    if (!sheetName) {
      throw new Error('請指定目標工作表名稱 (sheet)');
    }

    let result;
    if (action === 'create') {
      result = createRow_(sheetName, data);
    } else if (action === 'update') {
      result = updateRowById_(sheetName, data);
    } else if (action === 'delete') {
      result = deleteRowById_(sheetName, data.id);
    } else {
      throw new Error('不支援的 POST action: ' + action);
    }

    return jsonResponse_({ status: 'success', action: action, result: result });
  } catch (err) {
    return jsonResponse_({ status: 'error', message: err.toString() });
  }
}

function buildBootstrapPayload_() {
  return {
    status: 'success',
    timestamp: new Date().toISOString(),
    itinerary: readSheetAsObjects_(SHEET_NAMES.ITINERARY),
    accommodations: readSheetAsObjects_(SHEET_NAMES.ACCOMMODATIONS),
    expenses: readSheetAsObjects_(SHEET_NAMES.EXPENSES),
    checklist: readSheetAsObjects_(SHEET_NAMES.CHECKLIST),
  };
}

// ==========================================
// 3. Google Sheets CRUD 輔助函式
// ==========================================
function readSheetAsObjects_(sheetName) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];

  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];

  const headers = values[0].map((h) => String(h).trim());
  const rows = values.slice(1);

  return rows
    .filter((row) => row.some((cell) => cell !== '' && cell !== null))
    .map((row) => {
      const obj = {};
      headers.forEach((header, idx) => {
        let val = row[idx];
        // 若儲存格為 Date 物件，統一轉為 YYYY-MM-DD 或 HH:mm 字串避免時區錯亂
        if (val instanceof Date) {
          if (header.includes('time')) {
            val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'HH:mm');
          } else {
            val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
          }
        }
        obj[header] = val;
      });
      return obj;
    });
}

function createRow_(sheetName, data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('找不到工作表: ' + sheetName);

  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  if (!data.id) {
    data.id = sheetName.toLowerCase().slice(0, 3) + '-' + new Date().getTime();
  }

  const newRow = headers.map((header) => {
    const key = String(header).trim();
    return data[key] !== undefined ? data[key] : '';
  });

  sheet.appendRow(newRow);
  return data;
}

function updateRowById_(sheetName, data) {
  if (!data.id) throw new Error('更新資料必須包含 id');

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('找不到工作表: ' + sheetName);

  const values = sheet.getDataRange().getValues();
  const headers = values[0].map((h) => String(h).trim());
  const idColIndex = headers.indexOf('id');
  if (idColIndex === -1) throw new Error('工作表缺少 id 欄位');

  for (let r = 1; r < values.length; r++) {
    if (String(values[r][idColIndex]) === String(data.id)) {
      headers.forEach((header, c) => {
        if (data[header] !== undefined) {
          sheet.getRange(r + 1, c + 1).setValue(data[header]);
        }
      });
      return data;
    }
  }
  throw new Error('找不到指定的 id: ' + data.id);
}

function deleteRowById_(sheetName, id) {
  if (!id) throw new Error('刪除資料必須包含 id');

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('找不到工作表: ' + sheetName);

  const values = sheet.getDataRange().getValues();
  const headers = values[0].map((h) => String(h).trim());
  const idColIndex = headers.indexOf('id');

  for (let r = 1; r < values.length; r++) {
    if (String(values[r][idColIndex]) === String(id)) {
      sheet.deleteRow(r + 1);
      return { deletedId: id };
    }
  }
  throw new Error('找不到欲刪除的 id: ' + id);
}

// ==========================================
// 4. Google Drive 每日精選照片讀取
// ==========================================
function getDrivePhotosByDayFolder_(dayFolderName) {
  const props = PropertiesService.getScriptProperties();
  const rootFolderId = props.getProperty('DRIVE_ROOT_FOLDER_ID');
  if (!rootFolderId) {
    throw new Error('尚未設定 Script Property: DRIVE_ROOT_FOLDER_ID');
  }

  const rootFolder = DriveApp.getFolderById(rootFolderId);
  const subFolders = rootFolder.getFoldersByName(dayFolderName);

  if (!subFolders.hasNext()) {
    return [];
  }

  const targetFolder = subFolders.next();
  const files = targetFolder.getFiles();
  const photos = [];

  while (files.hasNext()) {
    const file = files.next();
    const mime = file.getMimeType();
    if (mime && mime.startsWith('image/')) {
      const fileId = file.getId();
      photos.push({
        id: fileId,
        name: file.getName(),
        // 使用 Google Drive 官方縮圖端點，前端 <img> 可直接載入高畫質預覽
        thumbnailUrl: 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1200',
        fullUrl: 'https://drive.google.com/uc?export=view&id=' + fileId,
        createdAt: file.getDateCreated().toISOString(),
      });
    }
  }

  // 依建立時間排序
  photos.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  return photos;
}

// ==========================================
// 5. LINE Messaging API 每日晨間推播 (請搭配定時觸發器使用)
// ==========================================
function sendDailyMorningLineBriefing() {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('LINE_CHANNEL_ACCESS_TOKEN');
  const userId = props.getProperty('LINE_USER_ID');

  if (!token || !userId) {
    Logger.log('缺少 LINE_CHANNEL_ACCESS_TOKEN 或 LINE_USER_ID，略過推播');
    return;
  }

  const todayStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const allItinerary = readSheetAsObjects_(SHEET_NAMES.ITINERARY);
  const allAccommodations = readSheetAsObjects_(SHEET_NAMES.ACCOMMODATIONS);
  const allExpenses = readSheetAsObjects_(SHEET_NAMES.EXPENSES);

  // 篩選今日行程並依時間排序
  const todayItems = allItinerary
    .filter((item) => String(item.date) === todayStr)
    .sort((a, b) => String(a.time_slot).localeCompare(String(b.time_slot)));

  // 若今天沒有排定行程，則不發送打擾通知
  if (todayItems.length === 0) {
    Logger.log('今日 (' + todayStr + ') 無排定行程，不發送 LINE 推播。');
    return;
  }

  // 找出今晚住宿
  const tonightHotel = allAccommodations.find(
    (acc) => todayStr >= String(acc.check_in_date) && todayStr < String(acc.check_out_date)
  );

  // 計算目前累積台幣花費
  const totalTwd = allExpenses.reduce((sum, exp) => {
    const local = Number(exp.amount_local) || 0;
    const rate = Number(exp.exchange_rate) || 1;
    return sum + local * rate;
  }, 0);

  // 組裝 LINE 訊息文字
  let msg = `🌅 早安！今日自助旅行簡報 (${todayStr})\n`;
  msg += `━━━━━━━━━━━━━━\n`;
  todayItems.forEach((item) => {
    msg += `⏰ ${item.time_slot} 【${item.title}】\n`;
    if (item.transit_note) {
      msg += `   🚃 交通：${item.transit_note}\n`;
    }
    if (item.note) {
      msg += `   📝 備註：${item.note}\n`;
    }
  });

  if (tonightHotel) {
    msg += `\n🏨 今晚住宿：${tonightHotel.hotel_name}\n`;
    msg += `📍 地址：${tonightHotel.local_address}\n`;
  }

  msg += `\n💰 目前累積總花費：約 NT$ ${Math.round(totalTwd).toLocaleString()} 元`;

  pushLineMessage_(token, userId, msg);
}

function pushLineMessage_(channelAccessToken, toUserId, text) {
  const url = 'https://api.line.me/v2/bot/message/push';
  const payload = {
    to: toUserId,
    messages: [
      {
        type: 'text',
        text: text,
      },
    ],
  };

  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + channelAccessToken,
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  };

  const response = UrlFetchApp.fetch(url, options);
  Logger.log('LINE Push 回應 (' + response.getResponseCode() + '): ' + response.getContentText());
}

// ==========================================
// 共用 JSON 回應封裝
// ==========================================
function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
