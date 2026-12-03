import type {
  AccommodationItem,
  DrivePhoto,
  ExpenseItem,
  ItineraryItem,
} from '../types/travel';

interface JournalExportParams {
  tripName?: string;
  dayNum: number;
  date: string;
  itinerary: ItineraryItem[];
  accommodation?: AccommodationItem;
  expenses: ExpenseItem[];
  photos: DrivePhoto[];
}

export function generateDailyJournalMarkdown({
  tripName,
  dayNum,
  date,
  itinerary,
  accommodation,
  expenses,
  photos,
}: JournalExportParams): string {
  const sorted = [...itinerary].sort((a, b) => a.time_slot.localeCompare(b.time_slot));
  const totalTwd = expenses.reduce(
    (sum, item) => sum + item.amount_local * item.exchange_rate,
    0
  );

  const lines: string[] = [];
  const prefix = tripName ? `${tripName} · ` : '';
  lines.push(`# ${prefix}Day ${dayNum} 旅遊日誌（${date || '未指定日期'}）`);
  lines.push('');

  lines.push('## 📍 今日行程足跡');
  if (sorted.length === 0) {
    lines.push('- 今日尚無行程紀錄。');
  } else {
    sorted.forEach((item) => {
      const statusIcon =
        item.status === 'done' ? '✅' : item.status === 'skipped' ? '⏭️' : '🗓️';
      lines.push(
        `- ${statusIcon} **${item.time_slot}** [${item.category}] **${item.title}**（停留約 ${item.duration_min} 分）`
      );
      if (item.transit_note) {
        lines.push(`  - 🚃 交通：${item.transit_note}`);
      }
      if (item.note) {
        lines.push(`  - 📝 備註：${item.note}`);
      }
    });
  }
  lines.push('');

  if (accommodation) {
    lines.push('## 🏨 今晚住宿');
    lines.push(`- **${accommodation.hotel_name}**`);
    lines.push(`- 地址：${accommodation.local_address}`);
    if (accommodation.booking_ref) {
      lines.push(`- 訂房代號：${accommodation.booking_ref}`);
    }
    lines.push('');
  }

  lines.push('## 💰 今日花費');
  if (expenses.length === 0) {
    lines.push('- 今日尚無記帳資料。');
  } else {
    expenses.forEach((exp) => {
      const twd = Math.round(exp.amount_local * exp.exchange_rate);
      lines.push(
        `- [${exp.category}] ${exp.item_name}：${exp.currency} ${exp.amount_local.toLocaleString()}（約 NT$ ${twd.toLocaleString()} · ${exp.payment_method}）`
      );
    });
    lines.push('');
    lines.push(`**今日總支出：約 NT$ ${Math.round(totalTwd).toLocaleString()} 元**`);
  }
  lines.push('');

  if (photos.length > 0) {
    lines.push('## 📸 精選照片');
    photos.forEach((photo) => {
      const label = photo.caption ? `${photo.caption} (${photo.name})` : photo.name;
      lines.push(`![${label}](${photo.thumbnailUrl})`);
    });
    lines.push('');
  }

  return lines.join('\n');
}

export function downloadMarkdownFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
