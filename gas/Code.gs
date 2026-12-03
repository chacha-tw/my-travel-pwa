/**
 * 自助旅行 PWA 後端 API v2.0 — 多旅程架構 (Google Apps Script)
 * 功能：
 * 1. 通行碼驗證 (APP_PASSCODE)：Fail-Closed 保護所有 Google Sheets 與 Drive 資料不被公開存取
 * 2. 多旅程資料表 CRUD：Trips, Itinerary, Accommodations, Expenses, Checklist, POI_Pool（全部以 trip_id 隔離）
 * 3. Google Drive 多旅程相簿讀取、前端壓縮上傳（自動建立 {tripId}/DayN 資料夾）與安全刪除
 * 4. 每日早晨透過 LINE Messaging API 推播當日行程、住宿與「該趟旅程」累積花費（另附 testLineBriefing）
 * 5. 一鍵重置並寫入雙旅程範例資料（resetAndSeedMultiTripData：韓國釜山＋日本京都）
 *
 * 【設定與部署步驟】
 * 1. 在 Google Sheets 擴充功能開啟 Apps Script，貼上本程式碼並存檔。
 * 2. 點擊左側「專案設定 (齒輪)」->「指令碼屬性 (Script Properties)」，確認以下屬性：
 *    - APP_PASSCODE              : 你的專屬解鎖通行碼（必填）
 *    - DRIVE_ROOT_FOLDER_ID      : 存放照片的 Google Drive 根資料夾 ID (Travel_Daily_Photos)
 *    - LINE_CHANNEL_ACCESS_TOKEN : LINE Developers 取得的 Channel Access Token
 *    - LINE_USER_ID              : 你的個人 LINE User ID
 * 3. 首次升級 v2.0 時，於編輯器上方下拉選單執行一次 `resetAndSeedMultiTripData` 重建 6 張工作表表頭與範例資料。
 * 4. 若尚未授權 Drive 寫入權限，執行一次 `authorizeDriveWritePermission`。
 * 5. 點擊右上角「部署」->「管理部署作業」-> 編輯 ->「建立新版本」-> 部署。
 */

const SHEET_NAMES = {
  TRIPS: 'Trips',
  ITINERARY: 'Itinerary',
  ACCOMMODATIONS: 'Accommodations',
  EXPENSES: 'Expenses',
  CHECKLIST: 'Checklist',
  POI_POOL: 'POI_Pool',
};

const CHILD_SHEETS = [
  SHEET_NAMES.ITINERARY,
  SHEET_NAMES.ACCOMMODATIONS,
  SHEET_NAMES.EXPENSES,
  SHEET_NAMES.CHECKLIST,
];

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

function sanitizeFolderName_(name, fallback) {
  const cleaned = String(name || '')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_');
  return cleaned || fallback;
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
      const tripId = (e && e.parameter && e.parameter.tripId) || '';
      const dayFolder = (e && e.parameter && e.parameter.dayFolder) || 'Day1';
      const photos = getDrivePhotosByTripAndDay_(tripId, dayFolder);
      return jsonResponse_({
        status: 'success',
        tripId: tripId,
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
// 2. HTTP POST 處理 (安全讀取 + 多旅程 CRUD + 相簿讀寫刪)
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

    if (action === 'getBootstrap') {
      return jsonResponse_(buildBootstrapPayload_());
    }

    if (action === 'getPhotos') {
      const tripId = request.tripId || '';
      const dayFolder = request.dayFolder || 'Day1';
      const photos = getDrivePhotosByTripAndDay_(tripId, dayFolder);
      return jsonResponse_({
        status: 'success',
        tripId: tripId,
        dayFolder: dayFolder,
        photos: photos,
      });
    }

    if (action === 'uploadPhoto') {
      const uploaded = uploadDrivePhoto_(request);
      return jsonResponse_({
        status: 'success',
        photo: uploaded,
      });
    }

    if (action === 'deletePhoto') {
      const deleted = deleteDrivePhoto_(request.fileId);
      return jsonResponse_({
        status: 'success',
        result: deleted,
      });
    }

    if (action === 'verifyAuth') {
      return jsonResponse_({ status: 'success', authenticated: true });
    }

    // 刪除整趟旅程（同時清理旗下 Itinerary / Accommodations / Expenses / Checklist）
    if (action === 'deleteTrip') {
      const tripId = request.data && request.data.id;
      const result = deleteTripCascade_(tripId);
      return jsonResponse_({ status: 'success', action: action, result: result });
    }

    // 通用資料表 CRUD 操作
    const sheetName = request.sheet;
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
      if (sheetName === SHEET_NAMES.TRIPS) {
        result = deleteTripCascade_(data.id);
      } else {
        result = deleteRowById_(sheetName, data.id);
      }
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
    trips: readSheetAsObjects_(SHEET_NAMES.TRIPS),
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
        if (val instanceof Date) {
          if (header.includes('time') && header !== 'timezone') {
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

function deleteTripCascade_(tripId) {
  if (!tripId) throw new Error('刪除旅程必須提供 id');
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // 先刪除該旅程底下的行程、住宿、記帳與打包清單
  CHILD_SHEETS.forEach((sheetName) => {
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) return;
    const values = sheet.getDataRange().getValues();
    if (values.length <= 1) return;
    const headers = values[0].map((h) => String(h).trim());
    const tripColIndex = headers.indexOf('trip_id');
    if (tripColIndex === -1) return;

    // 由下往上刪除避免列索引位移
    for (let r = values.length - 1; r >= 1; r--) {
      if (String(values[r][tripColIndex]) === String(tripId)) {
        sheet.deleteRow(r + 1);
      }
    }
  });

  // 最後刪除 Trips 工作表中的該旅程列
  deleteRowById_(SHEET_NAMES.TRIPS, tripId);
  return { deletedTripId: tripId };
}

// ==========================================
// 4. Google Drive 多旅程相簿讀取、上傳與刪除
//    資料夾結構：Travel_Daily_Photos / {tripId} / DayN
// ==========================================
function authorizeDriveWritePermission() {
  const props = PropertiesService.getScriptProperties();
  const rootFolderId = props.getProperty('DRIVE_ROOT_FOLDER_ID');
  if (!rootFolderId) {
    throw new Error('尚未設定 Script Property: DRIVE_ROOT_FOLDER_ID');
  }
  const rootFolder = DriveApp.getFolderById(rootFolderId);
  const testTripFolder = getOrCreateSubFolder_(rootFolder, 'trip-busan-2026');
  const day1Folder = getOrCreateSubFolder_(testTripFolder, 'Day1');
  Logger.log(
    '✅ Drive 讀寫權限授權成功！根資料夾：' +
      rootFolder.getName() +
      '，已確認路徑：' +
      testTripFolder.getName() +
      '/' +
      day1Folder.getName()
  );
}

function getSubFolderIfExists_(parentFolder, name) {
  const folders = parentFolder.getFoldersByName(name);
  return folders.hasNext() ? folders.next() : null;
}

function getOrCreateSubFolder_(parentFolder, name) {
  const existing = getSubFolderIfExists_(parentFolder, name);
  return existing || parentFolder.createFolder(name);
}

function parsePhotoMeta_(description) {
  if (!description) return { itineraryId: '', caption: '' };
  try {
    const parsed = JSON.parse(description);
    if (parsed && typeof parsed === 'object') {
      return {
        itineraryId: String(parsed.itineraryId || ''),
        caption: String(parsed.caption || ''),
      };
    }
  } catch (err) {
    return { itineraryId: '', caption: String(description) };
  }
  return { itineraryId: '', caption: '' };
}

function formatDrivePhoto_(file) {
  const fileId = file.getId();
  const meta = parsePhotoMeta_(file.getDescription());
  return {
    id: fileId,
    name: file.getName(),
    thumbnailUrl: 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1200',
    fullUrl: 'https://drive.google.com/uc?export=view&id=' + fileId,
    createdAt: file.getDateCreated().toISOString(),
    itineraryId: meta.itineraryId,
    caption: meta.caption,
  };
}

function getDrivePhotosByTripAndDay_(tripId, dayFolderName) {
  const props = PropertiesService.getScriptProperties();
  const rootFolderId = props.getProperty('DRIVE_ROOT_FOLDER_ID');
  if (!rootFolderId) {
    throw new Error('尚未設定 Script Property: DRIVE_ROOT_FOLDER_ID');
  }

  const rootFolder = DriveApp.getFolderById(rootFolderId);
  const safeDay = sanitizeFolderName_(dayFolderName, 'Day1');
  let targetFolder = null;

  if (tripId) {
    const safeTrip = sanitizeFolderName_(tripId, 'default-trip');
    const tripFolder = getSubFolderIfExists_(rootFolder, safeTrip);
    if (tripFolder) {
      targetFolder = getSubFolderIfExists_(tripFolder, safeDay);
    }
  } else {
    targetFolder = getSubFolderIfExists_(rootFolder, safeDay);
  }

  if (!targetFolder) {
    return [];
  }

  const files = targetFolder.getFiles();
  const photos = [];
  while (files.hasNext()) {
    const file = files.next();
    const mime = file.getMimeType();
    if (mime && mime.startsWith('image/')) {
      photos.push(formatDrivePhoto_(file));
    }
  }

  photos.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  return photos;
}

function uploadDrivePhoto_(request) {
  const props = PropertiesService.getScriptProperties();
  const rootFolderId = props.getProperty('DRIVE_ROOT_FOLDER_ID');
  if (!rootFolderId) {
    throw new Error('尚未設定 Script Property: DRIVE_ROOT_FOLDER_ID');
  }

  const base64Data = String(request.base64Data || '');
  const mimeType = String(request.mimeType || 'image/jpeg');
  if (!base64Data) throw new Error('缺少圖片內容 (base64Data)');
  if (!mimeType.startsWith('image/')) throw new Error('僅支援上傳圖片格式');

  const rootFolder = DriveApp.getFolderById(rootFolderId);
  const safeDay = sanitizeFolderName_(request.dayFolder, 'Day1');
  let parentFolder = rootFolder;
  if (request.tripId) {
    const safeTrip = sanitizeFolderName_(request.tripId, 'default-trip');
    parentFolder = getOrCreateSubFolder_(rootFolder, safeTrip);
  }
  const targetFolder = getOrCreateSubFolder_(parentFolder, safeDay);

  const safeName = sanitizeFolderName_(
    request.fileName,
    'photo-' + new Date().getTime() + '.jpg'
  );

  const bytes = Utilities.base64Decode(base64Data);
  const blob = Utilities.newBlob(bytes, mimeType, safeName);
  const createdFile = targetFolder.createFile(blob);

  const itineraryId = String(request.itineraryId || '').trim();
  const caption = String(request.caption || '').trim();
  if (itineraryId || caption) {
    createdFile.setDescription(
      JSON.stringify({ itineraryId: itineraryId, caption: caption })
    );
  }

  return formatDrivePhoto_(createdFile);
}

function isDescendantOfFolder_(folder, targetRootId, maxDepth) {
  if (!folder || maxDepth < 0) return false;
  if (folder.getId() === targetRootId) return true;
  if (maxDepth === 0) return false;
  const parents = folder.getParents();
  while (parents.hasNext()) {
    if (isDescendantOfFolder_(parents.next(), targetRootId, maxDepth - 1)) {
      return true;
    }
  }
  return false;
}

function deleteDrivePhoto_(fileId) {
  if (!fileId) throw new Error('刪除照片必須提供 fileId');

  const props = PropertiesService.getScriptProperties();
  const rootFolderId = props.getProperty('DRIVE_ROOT_FOLDER_ID');
  if (!rootFolderId) {
    throw new Error('尚未設定 Script Property: DRIVE_ROOT_FOLDER_ID');
  }

  const file = DriveApp.getFileById(String(fileId));
  let belongsToTravelRoot = false;
  const parents = file.getParents();
  while (parents.hasNext()) {
    // 允許 Travel_Daily_Photos / {tripId} / DayN（最多向上 3 層）
    if (isDescendantOfFolder_(parents.next(), rootFolderId, 3)) {
      belongsToTravelRoot = true;
      break;
    }
  }

  if (!belongsToTravelRoot) {
    throw new Error('拒絕刪除：目標檔案不在相簿根資料夾內');
  }

  file.setTrashed(true);
  return { deletedId: String(fileId) };
}

// ==========================================
// 5. LINE Messaging API 每日晨間推播 (自動對應當日所屬旅程)
// ==========================================
function sendDailyMorningLineBriefing() {
  const todayStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  sendBriefingForDate_(todayStr, false);
}

function testLineBriefing() {
  const allItinerary = readSheetAsObjects_(SHEET_NAMES.ITINERARY);
  const dates = allItinerary
    .map((item) => String(item.date || '').trim())
    .filter(Boolean)
    .sort();
  const targetDate =
    dates.length > 0
      ? dates[0]
      : Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');

  sendBriefingForDate_(targetDate, true);
}

function sendBriefingForDate_(targetDateStr, isTest) {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('LINE_CHANNEL_ACCESS_TOKEN');
  const userId = props.getProperty('LINE_USER_ID');

  if (!token || !userId) {
    Logger.log('❌ 缺少 LINE_CHANNEL_ACCESS_TOKEN 或 LINE_USER_ID，略過推播');
    return;
  }

  const allTrips = readSheetAsObjects_(SHEET_NAMES.TRIPS);
  const allItinerary = readSheetAsObjects_(SHEET_NAMES.ITINERARY);
  const allAccommodations = readSheetAsObjects_(SHEET_NAMES.ACCOMMODATIONS);
  const allExpenses = readSheetAsObjects_(SHEET_NAMES.EXPENSES);

  const dayItems = allItinerary
    .filter((item) => String(item.date) === targetDateStr)
    .sort((a, b) => String(a.time_slot).localeCompare(String(b.time_slot)));

  if (dayItems.length === 0 && !isTest) {
    Logger.log('今日 (' + targetDateStr + ') 無排定行程，不發送 LINE 推播。');
    return;
  }

  const activeTripId = dayItems.length > 0 ? String(dayItems[0].trip_id || '') : '';
  const activeTrip = allTrips.find((t) => String(t.id) === activeTripId);
  const tripTitle = activeTrip ? activeTrip.name : '自助旅行';

  const tonightHotel = allAccommodations.find(
    (acc) =>
      (!activeTripId || String(acc.trip_id) === activeTripId) &&
      targetDateStr >= String(acc.check_in_date) &&
      targetDateStr < String(acc.check_out_date)
  );

  // 只加總「這趟旅程」目前的累積花費，避免跨旅程混算
  const tripExpenses = activeTripId
    ? allExpenses.filter((exp) => String(exp.trip_id) === activeTripId)
    : allExpenses;

  const totalTwd = tripExpenses.reduce((sum, exp) => {
    const local = Number(exp.amount_local) || 0;
    const rate = Number(exp.exchange_rate) || 1;
    return sum + local * rate;
  }, 0);

  let msg = isTest
    ? `🧪 [測試推播] 🌅 早安！${tripTitle} (${targetDateStr})\n`
    : `🌅 早安！${tripTitle} 今日簡報 (${targetDateStr})\n`;
  msg += `━━━━━━━━━━━━━━\n`;

  if (dayItems.length === 0) {
    msg += `（此日期尚無排定行程，LINE Bot 連線正常！）\n`;
  } else {
    dayItems.forEach((item) => {
      msg += `⏰ ${item.time_slot} 【${item.title}】\n`;
      if (item.transit_note) {
        msg += `   🚃 交通：${item.transit_note}\n`;
      }
      if (item.note) {
        msg += `   📝 備註：${item.note}\n`;
      }
    });
  }

  if (tonightHotel) {
    msg += `\n🏨 今晚住宿：${tonightHotel.hotel_name}\n`;
    msg += `📍 地址：${tonightHotel.local_address}\n`;
  }

  msg += `\n💰 本趟旅程累積花費：約 NT$ ${Math.round(totalTwd).toLocaleString()} 元`;

  pushLineMessage_(token, userId, msg);
}

function pushLineMessage_(channelAccessToken, toUserId, text) {
  const url = 'https://api.line.me/v2/bot/message/push';
  const payload = {
    to: toUserId,
    messages: [{ type: 'text', text: text }],
  };

  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + channelAccessToken },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  };

  const response = UrlFetchApp.fetch(url, options);
  Logger.log('LINE Push 回應 (' + response.getResponseCode() + '): ' + response.getContentText());
}

// ==========================================
// 6. 一鍵建立 v2.0 多旅程工作表與雙旅程測試資料（韓國釜山＋日本京都）
// ==========================================
function seedMultiTripData() {
  seedMultiTripSheets_(false);
}

function resetAndSeedMultiTripData() {
  seedMultiTripSheets_(true);
}

// 保留舊名稱別名，方便沿用習慣
function resetAndSeedBusanSampleData() {
  seedMultiTripSheets_(true);
}

function makeMapsSearchUrl_(placeQuery) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(placeQuery);
}

function seedMultiTripSheets_(overwriteExisting) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const BUSAN_ID = 'trip-busan-2026';
  const KYOTO_ID = 'trip-kyoto-2026';

  const definitions = [
    {
      name: SHEET_NAMES.TRIPS,
      headers: [
        'id',
        'name',
        'destination',
        'country_code',
        'timezone',
        'default_currency',
        'default_exchange_rate',
        'start_date',
        'end_date',
        'status',
      ],
      rows: [
        [BUSAN_ID, '2026 韓國釜山 5 天自由行', '釜山', 'kr', 'Asia/Seoul', 'KRW', 0.024, '2026-05-15', '2026-05-19', 'active'],
        [KYOTO_ID, '2026 日本京都賞楓（範例）', '京都', 'jp', 'Asia/Tokyo', 'JPY', 0.215, '2026-11-12', '2026-11-14', 'active'],
      ],
    },
    {
      name: SHEET_NAMES.ITINERARY,
      headers: [
        'id',
        'trip_id',
        'day_num',
        'date',
        'time_slot',
        'duration_min',
        'title',
        'category',
        'transit_note',
        'note',
        'lat',
        'lng',
        'maps_url',
        'status',
      ],
      rows: [
        // --- 韓國釜山 5 天 ---
        ['it-bs-101', BUSAN_ID, 1, '2026-05-15', '14:00', 60, '密陽血腸豬肉湯飯（海雲台店）', '餐廳', '金海機場搭輕軌至沙上站轉地鐵 2 號線至「海雲台站」5 號出口步行 6 分', '先到飯店寄放行李再來吃！必點豬肉湯飯＋蝦醬與辣韭菜', 35.1615, 129.1602, makeMapsSearchUrl_('釜山 密陽血腸豬肉湯飯 海雲台店'), 'planned'],
        ['it-bs-102', BUSAN_ID, 1, '2026-05-15', '16:00', 90, '海雲台海水浴場＆BUSAN X the SKY 觀景台', '景點', '沿海雲台沙灘步行 12 分至 LCT 大樓入口', 'Visit Busan Pass 換票上 100 樓看夕陽，順逛 99 樓全球最高星巴克', 35.1601, 129.1695, makeMapsSearchUrl_('BUSAN X the SKY 海雲台'), 'planned'],
        ['it-bs-103', BUSAN_ID, 1, '2026-05-15', '19:30', 90, 'The Bay 101 夜景散策＆海雲台傳統市場小吃', '景點', '從 LCT 搭計程車約 6 分或沿沙灘漫步 20 分至冬柏島入口', '拍摩天樓倒影夜景，順路吃盲鰻、糖餅與古來思魚糕', 35.1567, 129.1520, makeMapsSearchUrl_('釜山 The Bay 101'), 'planned'],
        ['it-bs-201', BUSAN_ID, 2, '2026-05-16', '09:30', 90, '海雲台天空膠囊列車（尾浦 → 青沙浦）', '景點', '海雲台飯店步行 15 分或搭計程車 5 分至藍線公園尾浦站', '膠囊列車需提前官網預訂；回程可改搭海岸列車', 35.1597, 129.1726, makeMapsSearchUrl_('釜山 海雲台藍線公園 尾浦站'), 'planned'],
        ['it-bs-202', BUSAN_ID, 2, '2026-05-16', '11:30', 90, '青沙浦紅白燈塔＆海景咖啡廳', '飲料', '膠囊列車青沙浦站下車步行 5 分即達韓版灌籃高手平交道與燈塔', '午餐吃烤貝殼，再找海景咖啡廳放空看海', 35.1613, 129.1916, makeMapsSearchUrl_('釜山 青沙浦紅白燈塔'), 'planned'],
        ['it-bs-203', BUSAN_ID, 2, '2026-05-16', '15:00', 180, 'SPA LAND Centum City 五星汗蒸幕', '景點', '地鐵 2 號線至「Centum City 站」12 號出口直通新世界百貨 1 樓', '出示 Visit Busan Pass 免費入場 4 小時，必喝甜米露配烤蛋', 35.1689, 129.1296, makeMapsSearchUrl_('釜山 SPA LAND Centum City'), 'planned'],
        ['it-bs-204', BUSAN_ID, 2, '2026-05-16', '19:30', 90, '廣安里海水浴場＆廣安大橋無人機夜景', '景點', '地鐵 2 號線至「廣安站」3 或 5 號出口步行 10 分', '週六晚間有免費無人機燈光秀，沙灘旁有海景烤肉與酒吧', 35.1532, 129.1189, makeMapsSearchUrl_('釜山 廣安里海水浴場'), 'planned'],
        ['it-bs-301', BUSAN_ID, 3, '2026-05-17', '09:30', 120, '甘川洞文化村（小王子與彩色山城）', '景點', '地鐵 1 號線「土城站」6 號出口轉沙下 1-1 公車上山', '建議早點抵達避開小王子排隊人潮', 35.0975, 129.0106, makeMapsSearchUrl_('釜山 甘川洞文化村'), 'planned'],
        ['it-bs-302', BUSAN_ID, 3, '2026-05-17', '12:30', 90, '松島海上纜車（水晶透明車廂）', '景點', '甘川洞文化村搭計程車約 12 分直達松島灣纜車站', 'Visit Busan Pass 可換水晶透明車廂來回票', 35.0762, 129.0235, makeMapsSearchUrl_('釜山 松島海上纜車'), 'planned'],
        ['it-bs-303', BUSAN_ID, 3, '2026-05-17', '15:00', 120, '影島 白淺灘文化村海崖散策', '景點', '松島搭計程車過影島大橋約 15 分抵達白淺灘文化村入口', '必拍海岸隧道、彩虹階梯與海崖咖啡廳夕陽', 35.0789, 129.0452, makeMapsSearchUrl_('釜山 影島 白淺灘文化村'), 'planned'],
        ['it-bs-304', BUSAN_ID, 3, '2026-05-17', '18:00', 120, '南浦洞 BIFF廣場＆光復路時尚街血拼', '購物', '影島搭公車（7/71/508）至南浦洞站下車步行 5 分', '必吃元祖堅果黑糖餅、順逛光復路與富平罐頭夜市', 35.0987, 129.0289, makeMapsSearchUrl_('釜山 南浦洞 BIFF廣場'), 'planned'],
        ['it-bs-401', BUSAN_ID, 4, '2026-05-18', '09:00', 90, '海東龍宮寺', '景點', '搭東海線電鐵至「奧西利亞站」轉 139 公車或計程車 6 分', '依海岸礁岩而建的絕美寺廟', 35.1884, 129.2233, makeMapsSearchUrl_('釜山 海東龍宮寺'), 'planned'],
        ['it-bs-402', BUSAN_ID, 4, '2026-05-18', '11:30', 210, '釜山樂天世界＆樂天 Premium Outlet 東釜山', '購物', '海東龍宮寺搭計程車約 5 分即達奧西利亞園區', 'Visit Busan Pass 免費入園，順逛 Outlet 血拼', 35.1959, 129.2137, makeMapsSearchUrl_('釜山樂天世界冒險樂園'), 'planned'],
        ['it-bs-403', BUSAN_ID, 4, '2026-05-18', '18:30', 150, '西面商圈購物＆味贊王鹽烤肉晚餐', '餐廳', '東海線轉地鐵回「西面站」7 號出口步行 5 分', '熟成五花肉＋飯後逛 Olive Young 與西面地下街', 35.1578, 129.0595, makeMapsSearchUrl_('釜山 味贊王鹽烤肉 西面'), 'planned'],
        ['it-bs-501', BUSAN_ID, 5, '2026-05-19', '10:30', 120, '機張市場 現撈松葉蟹大餐', '餐廳', '搭東海線電鐵至「機張站」1 號出口步行 5 分', '現場挑活蟹秤重清蒸＋蟹膏海苔炒飯', 35.2446, 129.2179, makeMapsSearchUrl_('釜山 機張市場'), 'planned'],
        ['it-bs-502', BUSAN_ID, 5, '2026-05-19', '14:30', 90, '返回西面取行李 → 金海國際機場辦理退稅', '交通', '地鐵 2 號線「西面站」→「沙上站」轉輕軌至機場（約 35 分）', '預留 2.5 小時辦理退稅與逛免稅店', 35.1795, 128.9382, makeMapsSearchUrl_('釜山 金海國際機場'), 'planned'],

        // --- 日本京都 3 天範例 ---
        ['it-ky-101', KYOTO_ID, 1, '2026-11-12', '09:30', 90, '清水寺＆三年坂散策', '景點', '京都車站搭市營巴士 206 號至五條坂，步行 10 分', '秋季賞楓人氣景點，早點出發避開人潮', 34.9949, 135.7850, makeMapsSearchUrl_('京都 清水寺'), 'planned'],
        ['it-ky-102', KYOTO_ID, 1, '2026-11-12', '12:00', 60, '藍瓶咖啡 京都六角店', '飲料', '烏丸御池站 5 號出口步行 5 分鐘', '老町家改建，必試京都限定羊羹配手沖', 35.0068, 135.7604, makeMapsSearchUrl_('藍瓶咖啡 京都六角店'), 'planned'],
        ['it-ky-103', KYOTO_ID, 1, '2026-11-12', '15:00', 120, '河原町＆新京極通藥妝購物', '購物', '六角通步行約 10 分鐘至四條河原町', '採買伴手禮、藥妝與選物店', 35.0038, 135.7689, makeMapsSearchUrl_('京都 四條河原町'), 'planned'],
        ['it-ky-201', KYOTO_ID, 2, '2026-11-13', '08:30', 150, '嵐山竹林小徑＆渡月橋', '景點', 'JR 嵯峨野線「京都站」→「嵯峨嵐山站」步行 10 分', '順遊天龍寺北門與 % Arabica 嵐山店', 35.0169, 135.6713, makeMapsSearchUrl_('京都 嵐山竹林小徑'), 'planned'],
      ],
    },
    {
      name: SHEET_NAMES.ACCOMMODATIONS,
      headers: [
        'id',
        'trip_id',
        'check_in_date',
        'check_out_date',
        'hotel_name',
        'local_address',
        'booking_ref',
        'wifi_password',
        'lat',
        'lng',
        'notes',
      ],
      rows: [
        ['acc-bs-01', BUSAN_ID, '2026-05-15', '2026-05-17', 'L7 海雲台飯店（L7 HAEUNDAE by LOTTE）', '부산광역시 해운대구 해운대로 570번길 55', 'Agoda #8821940', 'L7Haeundae / 房卡感應電梯', 35.1603, 129.1586, '海雲台站 5 號出口步行 5 分｜15:00 入住，可免費寄放行李'],
        ['acc-bs-02', BUSAN_ID, '2026-05-17', '2026-05-19', '西面索拉利亞西鐵飯店（Solaria Nishitetsu Hotel Busan）', '부산광역시 부산진구 서면로 20', 'Booking #6651029', 'SolariaBusan / 免門禁碼', 35.1558, 129.0579, '西面站 7 號出口步行 6 分｜鄰近樂天百貨與烤肉街'],
        ['acc-ky-01', KYOTO_ID, '2026-11-12', '2026-11-14', 'Piece Hostel Sanjo', '京都市中京区富小路通三条下る朝倉町531', 'Agoda #9823412', 'piece2026 / 大門 #1234', 35.0084, 135.7651, 'TEL: 075-746-3688｜16:00 入住，鄰近錦市場與河原町'],
      ],
    },
    {
      name: SHEET_NAMES.EXPENSES,
      headers: [
        'id',
        'trip_id',
        'date',
        'day_num',
        'item_name',
        'category',
        'amount_local',
        'currency',
        'exchange_rate',
        'payment_method',
      ],
      rows: [
        ['exp-bs-01', BUSAN_ID, '2026-05-15', 1, 'Visit Busan Pass 釜山通行證 48H', '門票', 85000, 'KRW', 0.024, '信用卡'],
        ['exp-bs-02', BUSAN_ID, '2026-05-15', 1, 'WOWPASS 儲值', '行', 50000, 'KRW', 0.024, '現金'],
        ['exp-bs-03', BUSAN_ID, '2026-05-15', 1, '密陽血腸豬肉湯飯 兩人午餐', '食', 22000, 'KRW', 0.024, '信用卡'],
        ['exp-bs-04', BUSAN_ID, '2026-05-16', 2, '海雲台天空膠囊列車（雙人車廂）', '門票', 40000, 'KRW', 0.024, '信用卡'],
        ['exp-ky-01', KYOTO_ID, '2026-11-12', 1, 'HARUKA 關西機場特快車票', '行', 2200, 'JPY', 0.215, '信用卡'],
        ['exp-ky-02', KYOTO_ID, '2026-11-12', 1, '藍瓶咖啡 手沖＋羊羹', '食', 1120, 'JPY', 0.215, 'IC卡'],
      ],
    },
    {
      name: SHEET_NAMES.CHECKLIST,
      headers: ['id', 'trip_id', 'category', 'item_name', 'is_packed', 'note'],
      rows: [
        ['chk-bs-01', BUSAN_ID, '證件金錢', '護照＋韓國電子入境申報（e-Arrival Card）', true, '起飛前 72 小時內線上填妥'],
        ['chk-bs-02', BUSAN_ID, '證件金錢', 'WOWPASS / T-money ＋ 韓元現金 ＋ 信用卡', true, '地鐵站機台可儲值'],
        ['chk-bs-03', BUSAN_ID, '電子3C', '韓國 eSIM ＋ 220V 雙圓孔轉接頭 ＋ 行動電源', false, '手機先裝 Naver Map 與 Papago'],
        ['chk-bs-04', BUSAN_ID, '衣物日用', '防風外套 ＋ 好走運動鞋 ＋ 折疊購物袋', false, '甘川洞與白淺灘階梯多'],
        ['chk-ky-01', KYOTO_ID, '證件金錢', '護照 ＋ Visit Japan Web QR ＋ 日幣現金 ＋ ICOCA', false, '截圖備份於手機相簿'],
        ['chk-ky-02', KYOTO_ID, '電子3C', '日本 eSIM ＋ 行動電源 ＋ GaN 快充頭', false, '日本插座同台灣無需轉接頭'],
      ],
    },
    {
      name: SHEET_NAMES.POI_POOL,
      headers: [
        'id',
        'name',
        'local_name',
        'english_name',
        'category',
        'city_or_area',
        'country_code',
        'summary',
        'recommended_items',
        'estimated_stay_minutes',
        'lat',
        'lng',
        'mention_count',
        'google_maps_url',
      ],
      rows: [
        ['poi-busan-01', '海雲台藍線公園 天空膠囊列車', '해운대 블루라인파크', 'Haeundae Blueline Park', '景點', '釜山海雲台', 'kr', '超人氣彩色空中膠囊小火車，沿海高架飽覽無敵海景', '尾浦→青沙浦單程票', 60, 35.1597, 129.1726, 2, makeMapsSearchUrl_('釜山 海雲台藍線公園 尾浦站')],
        ['poi-busan-02', '光復路時尚街＆樂天百貨光復店', '광복로 패션거리', 'Gwangbok-ro Fashion Street', '購物', '釜山南浦洞', 'kr', '南浦洞最熱鬧逛街大道，服飾、藥妝與空中花園夜景一次滿足', 'Olive Young、樂天超市補伴手禮', 120, 35.0989, 129.0322, 2, makeMapsSearchUrl_('釜山 光復路時尚街')],
        ['poi-kyoto-01', '中村藤吉 京都駅店', '中村藤吉 京都駅店', 'Nakamura Tokichi Kyoto Station', '飲料', '京都車站', 'jp', '宇治老字號抹茶專賣店，生茶果凍與抹茶聖代必吃', '生茶ゼリイ抹茶', 60, 34.9858, 135.7588, 3, makeMapsSearchUrl_('中村藤吉 京都駅店')],
      ],
    },
  ];

  definitions.forEach((def) => {
    let sheet = ss.getSheetByName(def.name);
    if (!sheet) {
      sheet = ss.insertSheet(def.name);
    }

    if (overwriteExisting) {
      sheet.clearContents();
    }

    if (sheet.getLastRow() <= 1) {
      sheet.clearContents();
      sheet.getRange(1, 1, 1, def.headers.length).setValues([def.headers]);
      if (def.rows.length > 0) {
        def.headers.forEach((h, idx) => {
          if (h.includes('date') || (h.includes('time') && h !== 'timezone')) {
            sheet.getRange(2, idx + 1, def.rows.length, 1).setNumberFormat('@');
          }
        });
        sheet.getRange(2, 1, def.rows.length, def.headers.length).setValues(def.rows);
      }
      Logger.log('✅ 已寫入工作表 ' + def.name + '（共 ' + def.rows.length + ' 筆）');
    } else {
      Logger.log('⏭️ 工作表 ' + def.name + ' 已有資料，略過寫入（覆蓋請執行 resetAndSeedMultiTripData）');
    }
  });
}

// ==========================================
// 共用 JSON 回應封裝
// ==========================================
function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
