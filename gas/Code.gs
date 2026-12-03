/**
 * 自助旅行 PWA 後端 API (Google Apps Script)
 * 功能：
 * 1. 通行碼驗證 (APP_PASSCODE)：Fail-Closed 保護所有 Google Sheets 與 Drive 資料不被公開存取
 * 2. 讀取與寫入 Google Sheets (Itinerary, Accommodations, Expenses, Checklist, POI_Pool)
 * 3. Google Drive 每日精選照片讀取、前端壓縮上傳（自動建立 DayN 資料夾）與安全刪除
 * 4. 每日早晨透過 LINE Messaging API 推播當日行程、住宿與花費摘要（另附 testLineBriefing 測試函式）
 * 5. 一鍵建立 5 張工作表與釜山五天四夜示範資料（seedBusanSampleData / resetAndSeedBusanSampleData）
 *
 * 【設定與部署步驟】
 * 1. 在 Google Sheets 擴充功能開啟 Apps Script，貼上本程式碼並存檔。
 * 2. 點擊左側「專案設定 (齒輪)」->「指令碼屬性 (Script Properties)」，新增以下屬性：
 *    - APP_PASSCODE              : 你的專屬解鎖通行碼（必填，未設定將拒絕所有外部 API 請求）
 *    - DRIVE_ROOT_FOLDER_ID      : 存放每日照片資料夾的 Google Drive 根資料夾 ID
 *    - LINE_CHANNEL_ACCESS_TOKEN : LINE Developers 取得的 Channel Access Token
 *    - LINE_USER_ID              : 你的個人 LINE User ID (用於接收推播)
 * 3. 首次啟用照片上傳時，在編輯器上方選擇 `authorizeDriveWritePermission` 執行一次以完成 Drive 寫入授權。
 * 4. 點擊右上角「部署」->「新增部署作業」（或「管理部署作業」->「建立新版本」）：
 *    - 執行身分：我 (Me)
 *    - 誰可以存取：所有人 (Anyone)
 * 5. 複製產生的 Web App URL（/exec 結尾）填入前端 .env.local 與 GitHub Secrets 的 VITE_GAS_API_URL。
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
// 4. Google Drive 每日精選照片讀取、上傳與刪除
// ==========================================

/**
 * 首次啟用「照片上傳」功能時，請在 Apps Script 編輯器上方選擇本函式並按一次「執行」，
 * 以觸發 Google Drive 完整讀寫權限授權，並同時驗證 DRIVE_ROOT_FOLDER_ID 設定是否正確。
 */
function authorizeDriveWritePermission() {
  const props = PropertiesService.getScriptProperties();
  const rootFolderId = props.getProperty('DRIVE_ROOT_FOLDER_ID');
  if (!rootFolderId) {
    throw new Error('尚未設定 Script Property: DRIVE_ROOT_FOLDER_ID');
  }
  const rootFolder = DriveApp.getFolderById(rootFolderId);
  const subFolders = rootFolder.getFoldersByName('Day1');
  const day1Folder = subFolders.hasNext()
    ? subFolders.next()
    : rootFolder.createFolder('Day1');
  Logger.log('✅ Drive 讀寫權限授權成功！根資料夾：' + rootFolder.getName() + '，已確認子資料夾：' + day1Folder.getName());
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
    // 非 JSON 則視為純文字備註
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
    // 使用 Google Drive 官方縮圖端點，前端 <img> 可直接載入高畫質預覽
    thumbnailUrl: 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1200',
    fullUrl: 'https://drive.google.com/uc?export=view&id=' + fileId,
    createdAt: file.getDateCreated().toISOString(),
    itineraryId: meta.itineraryId,
    caption: meta.caption,
  };
}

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
      photos.push(formatDrivePhoto_(file));
    }
  }

  // 依建立時間排序
  photos.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  return photos;
}

function uploadDrivePhoto_(request) {
  const props = PropertiesService.getScriptProperties();
  const rootFolderId = props.getProperty('DRIVE_ROOT_FOLDER_ID');
  if (!rootFolderId) {
    throw new Error('尚未設定 Script Property: DRIVE_ROOT_FOLDER_ID');
  }

  const dayFolderName = String(request.dayFolder || 'Day1').replace(/[\\/:*?"<>|]/g, '');
  const base64Data = String(request.base64Data || '');
  const mimeType = String(request.mimeType || 'image/jpeg');
  if (!base64Data) {
    throw new Error('缺少圖片內容 (base64Data)');
  }
  if (!mimeType.startsWith('image/')) {
    throw new Error('僅支援上傳圖片格式');
  }

  const rootFolder = DriveApp.getFolderById(rootFolderId);
  const subFolders = rootFolder.getFoldersByName(dayFolderName);
  const targetFolder = subFolders.hasNext()
    ? subFolders.next()
    : rootFolder.createFolder(dayFolderName);

  const rawName = String(request.fileName || 'photo-' + new Date().getTime() + '.jpg');
  const safeName = rawName.replace(/[\\/:*?"<>|]/g, '_');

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

function deleteDrivePhoto_(fileId) {
  if (!fileId) {
    throw new Error('刪除照片必須提供 fileId');
  }

  const props = PropertiesService.getScriptProperties();
  const rootFolderId = props.getProperty('DRIVE_ROOT_FOLDER_ID');
  if (!rootFolderId) {
    throw new Error('尚未設定 Script Property: DRIVE_ROOT_FOLDER_ID');
  }

  const file = DriveApp.getFileById(String(fileId));
  // 安全檢查：確認檔案確實位於 DRIVE_ROOT_FOLDER_ID 的子資料夾中才允許移至垃圾桶
  let belongsToTravelRoot = false;
  const parents = file.getParents();
  while (parents.hasNext()) {
    const parent = parents.next();
    if (parent.getId() === rootFolderId) {
      belongsToTravelRoot = true;
      break;
    }
    const grandParents = parent.getParents();
    while (grandParents.hasNext()) {
      if (grandParents.next().getId() === rootFolderId) {
        belongsToTravelRoot = true;
        break;
      }
    }
    if (belongsToTravelRoot) break;
  }

  if (!belongsToTravelRoot) {
    throw new Error('拒絕刪除：目標檔案不在相簿根資料夾內');
  }

  file.setTrashed(true);
  return { deletedId: String(fileId) };
}

// ==========================================
// 5. LINE Messaging API 每日晨間推播 (請搭配定時觸發器使用)
// ==========================================
function sendDailyMorningLineBriefing() {
  const todayStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  sendBriefingForDate_(todayStr, false);
}

/**
 * 手動測試 LINE 推播：自動抓行程表第一個排定日期發送一則測試簡報，
 * 在 Apps Script 編輯器選此函式按「執行」即可立即驗證 LINE Token 與 User ID。
 */
function testLineBriefing() {
  const allItinerary = readSheetAsObjects_(SHEET_NAMES.ITINERARY);
  const dates = allItinerary
    .map((item) => String(item.date || '').trim())
    .filter(Boolean)
    .sort();
  const targetDate = dates.length > 0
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

  const allItinerary = readSheetAsObjects_(SHEET_NAMES.ITINERARY);
  const allAccommodations = readSheetAsObjects_(SHEET_NAMES.ACCOMMODATIONS);
  const allExpenses = readSheetAsObjects_(SHEET_NAMES.EXPENSES);

  // 篩選目標日期行程並依時間排序
  const dayItems = allItinerary
    .filter((item) => String(item.date) === targetDateStr)
    .sort((a, b) => String(a.time_slot).localeCompare(String(b.time_slot)));

  // 正式排程若當天沒有排定行程，則不發送打擾通知
  if (dayItems.length === 0 && !isTest) {
    Logger.log('今日 (' + targetDateStr + ') 無排定行程，不發送 LINE 推播。');
    return;
  }

  // 找出當晚住宿
  const tonightHotel = allAccommodations.find(
    (acc) => targetDateStr >= String(acc.check_in_date) && targetDateStr < String(acc.check_out_date)
  );

  // 計算目前累積台幣花費
  const totalTwd = allExpenses.reduce((sum, exp) => {
    const local = Number(exp.amount_local) || 0;
    const rate = Number(exp.exchange_rate) || 1;
    return sum + local * rate;
  }, 0);

  // 組裝 LINE 訊息文字
  let msg = isTest
    ? `🧪 [測試推播] 🌅 早安！自助旅行簡報 (${targetDateStr})\n`
    : `🌅 早安！今日自助旅行簡報 (${targetDateStr})\n`;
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
// 6. 一鍵寫入韓國釜山 5 天 4 夜範例資料（於 Apps Script 編輯器手動執行）
//    參考來源：
//    - https://alinalife.tw/busan5days/
//    - https://bobbytravel.tw/busan-travel/
// ==========================================
function seedBusanSampleData() {
  seedBusanSheets_(false);
}

function resetAndSeedBusanSampleData() {
  seedBusanSheets_(true);
}

function makeMapsSearchUrl_(placeQuery) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(placeQuery);
}

function seedBusanSheets_(overwriteExisting) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const definitions = [
    {
      name: SHEET_NAMES.ITINERARY,
      headers: [
        'id',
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
        ['it-bs-101', 1, '2026-05-15', '14:00', 60, '密陽血腸豬肉湯飯（海雲台店）', '餐廳', '金海機場搭輕軌至沙上站轉地鐵 2 號線至「海雲台站」5 號出口步行 6 分', '先到飯店寄放行李再來吃！必點豬肉湯飯＋蝦醬與辣韭菜', 35.1615, 129.1602, makeMapsSearchUrl_('釜山 密陽血腸豬肉湯飯 海雲台店'), 'planned'],
        ['it-bs-102', 1, '2026-05-15', '16:00', 90, '海雲台海水浴場＆BUSAN X the SKY 觀景台', '景點', '沿海雲台沙灘步行 12 分至 LCT 大樓入口', 'Visit Busan Pass 換票上 100 樓看夕陽，順逛 99 樓全球最高星巴克', 35.1601, 129.1695, makeMapsSearchUrl_('BUSAN X the SKY 海雲台'), 'planned'],
        ['it-bs-103', 1, '2026-05-15', '19:30', 90, 'The Bay 101 夜景散策＆海雲台傳統市場小吃', '景點', '從 LCT 搭計程車約 6 分或沿沙灘漫步 20 分至冬柏島入口', '拍摩天樓倒影夜景，順路吃盲鰻、糖餅與古來思魚糕', 35.1567, 129.1520, makeMapsSearchUrl_('釜山 The Bay 101'), 'planned'],
        ['it-bs-201', 2, '2026-05-16', '09:30', 90, '海雲台天空膠囊列車（尾浦 → 青沙浦）', '景點', '海雲台飯店步行 15 分或搭計程車 5 分至藍線公園尾浦站', '膠囊列車需提前官網預訂（不包含在釜山 Pass 內）；回程可搭海岸列車', 35.1597, 129.1726, makeMapsSearchUrl_('釜山 海雲台藍線公園 尾浦站'), 'planned'],
        ['it-bs-202', 2, '2026-05-16', '11:30', 90, '青沙浦紅白燈塔＆海景烤貝殼＋咖啡廳', '飲料/甜點', '膠囊列車青沙浦站下車步行 5 分即達韓版灌籃高手平交道與燈塔', '午餐吃烤貝殼，再找海景咖啡廳放空看海', 35.1613, 129.1916, makeMapsSearchUrl_('釜山 青沙浦紅白燈塔'), 'planned'],
        ['it-bs-203', 2, '2026-05-16', '15:00', 180, 'SPA LAND Centum City 五星汗蒸幕', '景點', '地鐵 2 號線至「Centum City 站」12 號出口直通新世界百貨 1 樓', '出示 Visit Busan Pass 免費入場 4 小時，必喝甜米露配烤蛋', 35.1689, 129.1296, makeMapsSearchUrl_('釜山 SPA LAND Centum City'), 'planned'],
        ['it-bs-204', 2, '2026-05-16', '19:30', 90, '廣安里海水浴場＆廣安大橋無人機夜景', '景點', '地鐵 2 號線至「廣安站」3 或 5 號出口步行 10 分', '週六晚間有免費無人機燈光秀，沙灘旁有海景烤肉與酒吧', 35.1532, 129.1189, makeMapsSearchUrl_('釜山 廣安里海水浴場'), 'planned'],
        ['it-bs-301', 3, '2026-05-17', '09:30', 120, '甘川洞文化村（小王子與彩色山城）', '景點', '先換宿西面寄放行李，地鐵 1 號線「土城站」6 號出口轉沙下 1-1 公車上山', '建議早點抵達避開小王子排隊人潮，可體驗手翻書', 35.0975, 129.0106, makeMapsSearchUrl_('釜山 甘川洞文化村'), 'planned'],
        ['it-bs-302', 3, '2026-05-17', '12:30', 90, '松島海上纜車（水晶透明車廂）', '景點', '甘川洞文化村搭計程車約 12 分直達松島灣纜車站', 'Visit Busan Pass 可換水晶透明車廂來回票，對岸走松島龍宮雲橋', 35.0762, 129.0235, makeMapsSearchUrl_('釜山 松島海上纜車'), 'planned'],
        ['it-bs-303', 3, '2026-05-17', '15:00', 120, '影島 白淺灘文化村海崖散策', '景點', '松島搭計程車過影島大橋約 15 分抵達白淺灘文化村入口', '必拍海岸隧道、彩虹階梯與海崖咖啡廳夕陽', 35.0789, 129.0452, makeMapsSearchUrl_('釜山 影島 白淺灘文化村'), 'planned'],
        ['it-bs-304', 3, '2026-05-17', '18:00', 120, '南浦洞 BIFF廣場＆札嘎其市場＆富平罐頭夜市', '餐廳', '影島搭公車（7/71/508）至南浦洞／札嘎其站下車步行 5 分', '必吃元祖堅果黑糖餅、札嘎其生魚片、富平夜市魚板與年糕', 35.0987, 129.0289, makeMapsSearchUrl_('釜山 南浦洞 BIFF廣場'), 'planned'],
        ['it-bs-401', 4, '2026-05-18', '09:00', 90, '海東龍宮寺', '景點', '搭東海線電鐵至「奧西利亞站（Osiria）」轉 139 公車或計程車 6 分', '依海岸礁岩而建的絕美寺廟，清晨海景最佳', 35.1884, 129.2233, makeMapsSearchUrl_('釜山 海東龍宮寺'), 'planned'],
        ['it-bs-402', 4, '2026-05-18', '11:30', 210, '釜山樂天世界冒險樂園＆樂天 Premium Outlet', '景點', '海東龍宮寺搭計程車約 5 分即達奧西利亞園區', 'Visit Busan Pass 免費入園，順玩斜坡滑車並逛 Outlet 血拼', 35.1959, 129.2137, makeMapsSearchUrl_('釜山樂天世界冒險樂園'), 'planned'],
        ['it-bs-403', 4, '2026-05-18', '18:30', 150, '西面商圈購物＆味贊王鹽烤肉晚餐', '餐廳', '東海線轉地鐵回「西面站」7 號出口步行 5 分', '必點熟成五花肉＋大醬湯石鍋飯，飯後逛 Olive Young 與地下街', 35.1578, 129.0595, makeMapsSearchUrl_('釜山 味贊王鹽烤肉 西面'), 'planned'],
        ['it-bs-501', 5, '2026-05-19', '10:30', 120, '機張市場 現撈松葉蟹／帝王蟹大餐', '餐廳', '搭東海線電鐵至「機張站」1 號出口步行 5 分', '現場挑活蟹秤重清蒸，必點蟹膏海苔炒飯，順買伴手禮海苔', 35.2446, 129.2179, makeMapsSearchUrl_('釜山 機張市場'), 'planned'],
        ['it-bs-502', 5, '2026-05-19', '14:30', 90, '返回西面取行李 → 金海國際機場辦理退稅搭機', '交通', '地鐵 2 號線「西面站」→「沙上站」轉釜山金海輕軌至「機場站」（約 35 分）', '預留至少 2.5 小時抵達機場辦理退稅與逛免稅店', 35.1795, 128.9382, makeMapsSearchUrl_('釜山 金海國際機場'), 'planned'],
      ],
    },
    {
      name: SHEET_NAMES.ACCOMMODATIONS,
      headers: [
        'id',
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
        ['acc-bs-01', '2026-05-15', '2026-05-17', 'L7 海雲台飯店（L7 HAEUNDAE by LOTTE）', '부산광역시 해운대구 해운대로 570번길 55', 'Agoda #8821940', 'L7Haeundae / 房卡感應電梯', 35.1603, 129.1586, '海雲台站 5 號出口步行 5 分｜15:00 入住，可免費寄放行李'],
        ['acc-bs-02', '2026-05-17', '2026-05-19', '西面索拉利亞西鐵飯店（Solaria Nishitetsu Hotel Busan）', '부산광역시 부산진구 서면로 20', 'Booking #6651029', 'SolariaBusan / 免門禁碼', 35.1558, 129.0579, '西面站 7 號出口步行 6 分｜鄰近樂天百貨與烤肉街，退房後可寄放行李'],
      ],
    },
    {
      name: SHEET_NAMES.EXPENSES,
      headers: [
        'id',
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
        ['exp-bs-01', '2026-05-15', 1, 'Visit Busan Pass 釜山通行證 48H', '門票', 85000, 'KRW', 0.024, '信用卡'],
        ['exp-bs-02', '2026-05-15', 1, 'WOWPASS 儲值（交通＋市區消費）', '行', 50000, 'KRW', 0.024, '現金'],
        ['exp-bs-03', '2026-05-15', 1, '密陽血腸豬肉湯飯 兩人午餐', '食', 22000, 'KRW', 0.024, '信用卡'],
        ['exp-bs-04', '2026-05-16', 2, '海雲台天空膠囊列車（雙人車廂）', '門票', 40000, 'KRW', 0.024, '信用卡'],
        ['exp-bs-05', '2026-05-17', 3, 'BIFF 廣場堅果黑糖餅＋夜市小吃', '食', 14000, 'KRW', 0.024, '現金'],
        ['exp-bs-06', '2026-05-19', 5, '機張市場 活體松葉蟹＋蟹膏炒飯', '食', 120000, 'KRW', 0.024, '信用卡'],
      ],
    },
    {
      name: SHEET_NAMES.CHECKLIST,
      headers: ['id', 'category', 'item_name', 'is_packed', 'note'],
      rows: [
        ['chk-bs-01', '證件金錢', '護照（效期大於 6 個月）＋ 韓國電子入境申報（e-Arrival Card）', true, '起飛前 72 小時內線上填妥截圖'],
        ['chk-bs-02', '證件金錢', 'WOWPASS / T-money 卡 ＋ 韓元現金 ＋ 海外回饋信用卡', true, '海雲台與西面地鐵站皆有 WOWPASS 機台'],
        ['chk-bs-03', '證件金錢', 'Visit Busan Pass 憑證 ＋ 天空膠囊列車預訂 QR Code', false, '膠囊列車建議出發前 2–4 週上官網搶票'],
        ['chk-bs-04', '電子3C', '韓國 eSIM ＋ 220V 雙圓孔轉接頭 ＋ 行動電源', false, '手機先裝好 Naver Map（或 KakaoMap）、Papago、Uber'],
        ['chk-bs-05', '衣物日用', '防風薄外套（海邊風大）＋ 好走步鞋 ＋ 折疊購物袋', false, '甘川洞與白淺灘階梯多，務必穿好走運動鞋'],
        ['chk-bs-06', '常備藥品', '腸胃藥、暈車藥、止痛藥、保濕護唇膏', false, '吃生魚片與烤肉備用'],
      ],
    },
    {
      name: SHEET_NAMES.POI_POOL,
      headers: [
        'id',
        'name',
        'category',
        'city_or_area',
        'summary',
        'recommended_items',
        'estimated_stay_minutes',
        'lat',
        'lng',
        'mention_count',
        'google_maps_url',
      ],
      rows: [
        ['poi-busan-01', '海雲台藍線公園 天空膠囊列車（尾浦站）', '景點', '釜山海雲台', '超人氣彩色空中膠囊小火車，沿海高架飽覽海雲台至青沙浦無敵海景', '尾浦→青沙浦單程票、傍晚夕陽時段', 60, 35.1597, 129.1726, 2, makeMapsSearchUrl_('釜山 海雲台藍線公園 尾浦站')],
        ['poi-busan-02', 'BUSAN X the SKY 觀景台', '景點', '釜山海雲台', 'LCT 100 樓高空觀景台，360度俯瞰海雲台沙灘與廣安大橋', 'Visit Busan Pass 免費、99樓星巴克', 75, 35.1601, 129.1695, 2, makeMapsSearchUrl_('BUSAN X the SKY 海雲台')],
        ['poi-busan-03', '白淺灘文化村（影島）', '景點', '釜山影島', '依山崖而建的蔚藍海岸步道與純白老屋，被譽為韓國聖托里尼', '海崖彩虹階梯、海岸隧道、海景咖啡廳', 120, 35.0789, 129.0452, 2, makeMapsSearchUrl_('釜山 影島 白淺灘文化村')],
        ['poi-busan-04', '甘川洞文化村', '景點', '釜山沙下區', '層層疊疊的彩色階梯山城，必拍小王子與狐狸背影俯瞰釜山港', '小王子雕像合照、集章明信片', 120, 35.0975, 129.0106, 2, makeMapsSearchUrl_('釜山 甘川洞文化村')],
        ['poi-busan-05', '海東龍宮寺', '景點', '釜山機張', '罕見蓋在海岸礁石上的絕美古寺，伴隨海浪聲祈福與觀日出', '108階梯、海景大雄寶殿', 90, 35.1884, 129.2233, 2, makeMapsSearchUrl_('釜山 海東龍宮寺')],
        ['poi-busan-06', '機張市場（松葉蟹／帝王蟹）', '餐廳', '釜山機張', '釜山高CP值現撈海鮮市場，現挑活體松葉蟹清蒸搭配蟹膏炒飯', '現蒸松葉蟹、蟹膏海苔炒飯', 90, 35.2446, 129.2179, 2, makeMapsSearchUrl_('釜山 機張市場')],
        ['poi-busan-07', '密陽血腸豬肉湯飯（海雲台店）', '餐廳', '釜山海雲台', '24小時營業的人氣釜山代表美食，濃郁乳白大骨湯配蝦醬與韭菜', '豬肉湯飯、水煮白切肉定食', 60, 35.1615, 129.1602, 2, makeMapsSearchUrl_('釜山 密陽血腸豬肉湯飯 海雲台店')],
        ['poi-busan-08', 'BIFF廣場 堅果黑糖餅（元祖種格餅）', '飲料/甜點', '釜山南浦洞', '南浦洞必吃排隊街頭點心，金黃酥脆外皮塞滿葵花籽與南瓜籽', '堅果黑糖餅、現炸魚糕串', 30, 35.0987, 129.0289, 2, makeMapsSearchUrl_('釜山 南浦洞 BIFF廣場')],
        ['poi-busan-09', 'SPA LAND Centum City 五星汗蒸幕', '景點', '釜山海雲台 Centum City', '位於世界最大新世界百貨內的頂級汗蒸幕，多種主題桑拿與足湯', 'Visit Busan Pass 免費4小時、甜米露烤蛋', 180, 35.1689, 129.1296, 2, makeMapsSearchUrl_('釜山 SPA LAND Centum City')],
        ['poi-busan-10', '松島海上纜車（水晶車廂）', '景點', '釜山松島', '橫跨松島海灣的高空透明底纜車，直達岩南公園與龍宮雲橋', '水晶透明車廂、龍宮雲橋', 90, 35.0762, 129.0235, 2, makeMapsSearchUrl_('釜山 松島海上纜車')],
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
        const range = sheet.getRange(2, 1, def.rows.length, def.headers.length);
        // 避免日期與時間字串被試算表轉為時區 Date 物件
        def.headers.forEach((h, idx) => {
          if (h.includes('date') || h.includes('time')) {
            sheet.getRange(2, idx + 1, def.rows.length, 1).setNumberFormat('@');
          }
        });
        range.setValues(def.rows);
      }
      Logger.log('✅ 已寫入工作表 ' + def.name + '（共 ' + def.rows.length + ' 筆）');
    } else {
      Logger.log('⏭️ 工作表 ' + def.name + ' 已有資料，略過寫入（如需覆蓋請執行 resetAndSeedBusanSampleData）');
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
