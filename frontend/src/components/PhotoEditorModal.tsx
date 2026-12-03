import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Eraser,
  Grid2x2,
  Move,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';

interface PhotoEditorModalProps {
  file: File;
  dayNum: number;
  defaultLocationLabel?: string;
  onCancel: () => void;
  onApply: (editedFile: File) => void;
}

type EditorTool = 'mosaic' | 'sticker';

type StickerKind =
  | 'postmark'
  | 'must_eat'
  | 'day_tag'
  | 'comic_burst'
  | 'speech_bubble'
  | 'pin_badge';

interface StickerLayer {
  id: string;
  kind: StickerKind;
  x: number; // canvas coordinates
  y: number;
  scale: number;
  rotation: number; // degrees
  text: string;
  subText?: string;
}

const STICKER_PRESETS: {
  kind: StickerKind;
  label: string;
  emoji: string;
  defaultText: (dayNum: number, loc?: string) => string;
  defaultSubText?: (dayNum: number) => string;
}[] = [
  {
    kind: 'postmark',
    label: '郵戳章',
    emoji: '📮',
    defaultText: (_d, loc) => (loc ? `${loc} 到此一遊` : '釜山 到此一遊'),
    defaultSubText: (d) => `DAY ${d} · ${new Date().toISOString().slice(0, 10)}`,
  },
  {
    kind: 'must_eat',
    label: '必吃推薦',
    emoji: '★',
    defaultText: () => '必吃推薦',
    defaultSubText: () => 'MUST TRY',
  },
  {
    kind: 'day_tag',
    label: '日期章',
    emoji: '🗓️',
    defaultText: (d) => `DAY ${d}`,
    defaultSubText: () => new Date().toISOString().slice(0, 10),
  },
  {
    kind: 'comic_burst',
    label: '讚爆炸框',
    emoji: '💥',
    defaultText: () => '讚！👍',
  },
  {
    kind: 'speech_bubble',
    label: '泡泡對話',
    emoji: '💬',
    defaultText: () => '豬肉湯飯超讚！',
  },
  {
    kind: 'pin_badge',
    label: '地標貼紙',
    emoji: '📍',
    defaultText: (_d, loc) => loc || '釜山 BUSAN',
  },
];

const MAX_EDITOR_DIMENSION = 1440;
const MAX_MOSAIC_UNDO = 12;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function measureStickerHalfBox(
  ctx: CanvasRenderingContext2D,
  sticker: StickerLayer,
  unit: number
): { hw: number; hh: number } {
  const fontSize = Math.round(unit * 0.042);
  ctx.font = `900 ${fontSize}px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`;
  const textWidth = ctx.measureText(sticker.text || ' ').width;

  switch (sticker.kind) {
    case 'postmark': {
      const r = unit * 0.135;
      return { hw: r, hh: r };
    }
    case 'must_eat': {
      const hw = Math.max(unit * 0.14, textWidth / 2 + unit * 0.055);
      return { hw, hh: unit * 0.068 };
    }
    case 'day_tag': {
      const hw = Math.max(unit * 0.13, textWidth / 2 + unit * 0.06);
      return { hw, hh: unit * 0.062 };
    }
    case 'comic_burst': {
      const r = Math.max(unit * 0.125, textWidth / 2 + unit * 0.05);
      return { hw: r, hh: r * 0.85 };
    }
    case 'speech_bubble': {
      const hw = Math.max(unit * 0.13, textWidth / 2 + unit * 0.05);
      return { hw, hh: unit * 0.068 };
    }
    case 'pin_badge': {
      const hw = Math.max(unit * 0.12, textWidth / 2 + unit * 0.055);
      return { hw, hh: unit * 0.048 };
    }
  }
}

function drawStickerLayer(
  ctx: CanvasRenderingContext2D,
  sticker: StickerLayer,
  unit: number,
  isSelected: boolean
) {
  ctx.save();
  ctx.translate(sticker.x, sticker.y);
  ctx.rotate((sticker.rotation * Math.PI) / 180);
  ctx.scale(sticker.scale, sticker.scale);

  const fontSize = Math.round(unit * 0.042);
  const subFontSize = Math.round(unit * 0.023);
  const { hw, hh } = measureStickerHalfBox(ctx, sticker, unit);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (sticker.kind === 'postmark') {
    const r = hw;
    // Translucent vintage stamp ink circle
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#be123c';
    ctx.lineWidth = Math.max(3, unit * 0.008);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.setLineDash([unit * 0.012, unit * 0.009]);
    ctx.lineWidth = Math.max(2, unit * 0.004);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Horizontal stamp bars
    ctx.beginPath();
    ctx.moveTo(-r * 0.76, -r * 0.25);
    ctx.lineTo(r * 0.76, -r * 0.25);
    ctx.moveTo(-r * 0.76, r * 0.28);
    ctx.lineTo(r * 0.76, r * 0.28);
    ctx.stroke();

    ctx.fillStyle = '#be123c';
    ctx.font = `800 ${Math.round(unit * 0.02)}px monospace`;
    ctx.fillText('★ TRAVEL STAMP ★', 0, -r * 0.52);

    ctx.font = `900 ${Math.round(unit * 0.032)}px "Noto Sans TC", "PingFang TC", sans-serif`;
    ctx.fillText(sticker.text, 0, 0, r * 1.45);

    ctx.font = `700 ${Math.round(unit * 0.019)}px monospace`;
    ctx.fillText(sticker.subText || 'MY TRAVEL PWA', 0, r * 0.54, r * 1.35);
  } else if (sticker.kind === 'must_eat') {
    drawRoundedRect(ctx, -hw, -hh, hw * 2, hh * 2, unit * 0.018);
    ctx.fillStyle = 'rgba(220, 38, 38, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = Math.max(3, unit * 0.007);
    ctx.stroke();

    drawRoundedRect(
      ctx,
      -hw + unit * 0.012,
      -hh + unit * 0.012,
      (hw - unit * 0.012) * 2,
      (hh - unit * 0.012) * 2,
      unit * 0.01
    );
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = Math.max(1.5, unit * 0.003);
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.font = `900 ${subFontSize}px monospace`;
    ctx.fillText(`★ ${sticker.subText || 'MUST TRY'} ★`, 0, -hh * 0.42);

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${fontSize}px "Noto Sans TC", "PingFang TC", sans-serif`;
    ctx.fillText(sticker.text, 0, hh * 0.22);
  } else if (sticker.kind === 'day_tag') {
    drawRoundedRect(ctx, -hw, -hh, hw * 2, hh * 2, unit * 0.016);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fill();
    ctx.strokeStyle = '#14b8a6';
    ctx.lineWidth = Math.max(3, unit * 0.006);
    ctx.stroke();

    ctx.fillStyle = '#5eead4';
    ctx.font = `900 ${fontSize}px monospace`;
    ctx.fillText(sticker.text, 0, -hh * 0.22);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = `600 ${subFontSize}px monospace`;
    ctx.fillText(sticker.subText || '', 0, hh * 0.44);
  } else if (sticker.kind === 'comic_burst') {
    const spikes = 14;
    const outerR = hw;
    const innerR = hw * 0.72;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (i * Math.PI) / spikes;
      const px = Math.cos(angle) * r;
      const py = Math.sin(angle) * r * 0.82;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#facc15';
    ctx.fill();
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = Math.max(4, unit * 0.009);
    ctx.stroke();

    ctx.fillStyle = '#b91c1c';
    ctx.font = `900 ${Math.round(fontSize * 1.08)}px "Noto Sans TC", "PingFang TC", sans-serif`;
    ctx.fillText(sticker.text, 0, 2);
  } else if (sticker.kind === 'speech_bubble') {
    const tailH = unit * 0.032;
    // Drop shadow
    ctx.shadowColor = 'rgba(15, 23, 42, 0.25)';
    ctx.shadowBlur = unit * 0.018;
    ctx.shadowOffsetY = unit * 0.006;

    drawRoundedRect(ctx, -hw, -hh, hw * 2, hh * 2 - tailH * 0.35, unit * 0.028);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.shadowColor = 'transparent';

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(3, unit * 0.007);
    ctx.stroke();

    // Speech tail
    ctx.beginPath();
    ctx.moveTo(-hw * 0.42, hh - tailH * 0.45);
    ctx.lineTo(-hw * 0.62, hh + tailH * 0.65);
    ctx.lineTo(-hw * 0.14, hh - tailH * 0.45);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.stroke();

    // Cover inner seam of tail
    ctx.beginPath();
    ctx.moveTo(-hw * 0.4, hh - tailH * 0.5);
    ctx.lineTo(-hw * 0.16, hh - tailH * 0.5);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(4, unit * 0.01);
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = `800 ${fontSize}px "Noto Sans TC", "PingFang TC", sans-serif`;
    ctx.fillText(sticker.text, 0, -tailH * 0.15);
  } else if (sticker.kind === 'pin_badge') {
    drawRoundedRect(ctx, -hw, -hh, hw * 2, hh * 2, hh);
    ctx.fillStyle = 'rgba(15, 118, 110, 0.92)';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(3, unit * 0.006);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(fontSize * 0.9)}px "Noto Sans TC", "PingFang TC", sans-serif`;
    ctx.fillText(`📍 ${sticker.text}`, 0, 1);
  }

  // Selection outline (only shown in editor, excluded during export)
  if (isSelected) {
    const pad = unit * 0.018;
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = Math.max(2, unit * 0.005);
    ctx.setLineDash([unit * 0.014, unit * 0.01]);
    ctx.strokeRect(-hw - pad, -hh - pad, (hw + pad) * 2, (hh + pad) * 2);
    ctx.setLineDash([]);
  }

  ctx.restore();
}

export function PhotoEditorModal({
  file,
  dayNum,
  defaultLocationLabel,
  onCancel,
  onApply,
}: PhotoEditorModalProps) {
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workingBaseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mosaicUndoStackRef = useRef<ImageData[]>([]);

  const [ready, setReady] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [activeTool, setActiveTool] = useState<EditorTool>('mosaic');
  const [brushRadius, setBrushRadius] = useState<number>(28);
  const [mosaicBlockSize, setMosaicBlockSize] = useState<number>(18);
  const [undoCount, setUndoCount] = useState(0);

  const [stickers, setStickers] = useState<StickerLayer[]>([]);
  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const isDrawingMosaicRef = useRef(false);
  const draggingStickerRef = useRef<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const selectedSticker =
    stickers.find((s) => s.id === selectedStickerId) ?? null;

  const renderComposite = useCallback(
    (includeSelectionBox = true) => {
      const displayCanvas = displayCanvasRef.current;
      const workingCanvas = workingBaseCanvasRef.current;
      if (!displayCanvas || !workingCanvas) return;

      const ctx = displayCanvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, displayCanvas.width, displayCanvas.height);
      ctx.drawImage(workingCanvas, 0, 0);

      const unit = Math.min(displayCanvas.width, displayCanvas.height);
      stickers.forEach((sticker) => {
        drawStickerLayer(
          ctx,
          sticker,
          unit,
          includeSelectionBox && sticker.id === selectedStickerId
        );
      });
    },
    [selectedStickerId, stickers]
  );

  // Load initial image onto offscreen & display canvases
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    let cancelled = false;

    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      let { width, height } = img;
      if (width > MAX_EDITOR_DIMENSION || height > MAX_EDITOR_DIMENSION) {
        const ratio = MAX_EDITOR_DIMENSION / Math.max(width, height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }

      const origCanvas = document.createElement('canvas');
      origCanvas.width = width;
      origCanvas.height = height;
      origCanvas.getContext('2d')?.drawImage(img, 0, 0, width, height);
      originalCanvasRef.current = origCanvas;

      const workingCanvas = document.createElement('canvas');
      workingCanvas.width = width;
      workingCanvas.height = height;
      workingCanvas.getContext('2d')?.drawImage(origCanvas, 0, 0);
      workingBaseCanvasRef.current = workingCanvas;

      mosaicUndoStackRef.current = [];
      setUndoCount(0);
      setCanvasSize({ width, height });
      setReady(true);
    };
    img.src = objectUrl;

    return () => {
      cancelled = true;
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  // Re-render whenever canvas becomes ready or stickers/selection change
  useEffect(() => {
    if (!ready) return;
    renderComposite(true);
  }, [ready, renderComposite]);

  const toCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const applyMosaicAt = (cx: number, cy: number) => {
    const workingCanvas = workingBaseCanvasRef.current;
    const origCanvas = originalCanvasRef.current;
    if (!workingCanvas || !origCanvas) return;

    const workCtx = workingCanvas.getContext('2d');
    const origCtx = origCanvas.getContext('2d');
    if (!workCtx || !origCtx) return;

    const unit = Math.min(workingCanvas.width, workingCanvas.height);
    const radius = Math.max(12, Math.round((brushRadius / 300) * unit));
    const block = Math.max(8, Math.round((mosaicBlockSize / 500) * unit));

    const startX = Math.max(0, Math.floor((cx - radius) / block) * block);
    const startY = Math.max(0, Math.floor((cy - radius) / block) * block);
    const endX = Math.min(workingCanvas.width, cx + radius);
    const endY = Math.min(workingCanvas.height, cy + radius);

    for (let y = startY; y < endY; y += block) {
      for (let x = startX; x < endX; x += block) {
        const bx = x + block / 2;
        const by = y + block / 2;
        if ((bx - cx) ** 2 + (by - cy) ** 2 > radius ** 2) continue;

        const w = Math.min(block, workingCanvas.width - x);
        const h = Math.min(block, workingCanvas.height - y);
        if (w <= 0 || h <= 0) continue;

        const imgData = origCtx.getImageData(x, y, w, h).data;
        let r = 0;
        let g = 0;
        let b = 0;
        const pixelCount = w * h;
        for (let i = 0; i < imgData.length; i += 4) {
          r += imgData[i];
          g += imgData[i + 1];
          b += imgData[i + 2];
        }
        workCtx.fillStyle = `rgb(${Math.round(r / pixelCount)}, ${Math.round(g / pixelCount)}, ${Math.round(b / pixelCount)})`;
        workCtx.fillRect(x, y, w, h);
      }
    }
  };

  const hitTestSticker = (x: number, y: number): StickerLayer | null => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const unit = Math.min(canvas.width, canvas.height);
    // Check topmost stickers first
    for (let i = stickers.length - 1; i >= 0; i--) {
      const s = stickers[i];
      const { hw, hh } = measureStickerHalfBox(ctx, s, unit);
      // Transform point into sticker local coordinates
      const dx = x - s.x;
      const dy = y - s.y;
      const rad = (-s.rotation * Math.PI) / 180;
      const lx = (dx * Math.cos(rad) - dy * Math.sin(rad)) / s.scale;
      const ly = (dx * Math.sin(rad) + dy * Math.cos(rad)) / s.scale;
      if (Math.abs(lx) <= hw * 1.15 && Math.abs(ly) <= hh * 1.2) {
        return s;
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toCanvasPoint(e);

    if (activeTool === 'mosaic') {
      const workingCanvas = workingBaseCanvasRef.current;
      const workCtx = workingCanvas?.getContext('2d');
      if (workingCanvas && workCtx) {
        const snapshot = workCtx.getImageData(
          0,
          0,
          workingCanvas.width,
          workingCanvas.height
        );
        mosaicUndoStackRef.current = [
          ...mosaicUndoStackRef.current.slice(-(MAX_MOSAIC_UNDO - 1)),
          snapshot,
        ];
        setUndoCount(mosaicUndoStackRef.current.length);
      }
      isDrawingMosaicRef.current = true;
      applyMosaicAt(pt.x, pt.y);
      renderComposite(false);
      return;
    }

    // Sticker selection & drag
    const hit = hitTestSticker(pt.x, pt.y);
    if (hit) {
      setSelectedStickerId(hit.id);
      draggingStickerRef.current = {
        id: hit.id,
        offsetX: pt.x - hit.x,
        offsetY: pt.y - hit.y,
      };
    } else {
      setSelectedStickerId(null);
      draggingStickerRef.current = null;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTool === 'mosaic' && isDrawingMosaicRef.current) {
      const pt = toCanvasPoint(e);
      applyMosaicAt(pt.x, pt.y);
      renderComposite(false);
      return;
    }

    if (activeTool === 'sticker' && draggingStickerRef.current) {
      const pt = toCanvasPoint(e);
      const { id, offsetX, offsetY } = draggingStickerRef.current;
      setStickers((prev) =>
        prev.map((s) =>
          s.id === id ? { ...s, x: pt.x - offsetX, y: pt.y - offsetY } : s
        )
      );
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (isDrawingMosaicRef.current) {
      isDrawingMosaicRef.current = false;
      renderComposite(true);
    }
    draggingStickerRef.current = null;
  };

  const handleUndoMosaic = () => {
    const workingCanvas = workingBaseCanvasRef.current;
    const workCtx = workingCanvas?.getContext('2d');
    if (!workingCanvas || !workCtx || mosaicUndoStackRef.current.length === 0) {
      return;
    }
    const prevImg = mosaicUndoStackRef.current.pop();
    if (prevImg) {
      workCtx.putImageData(prevImg, 0, 0);
      setUndoCount(mosaicUndoStackRef.current.length);
      renderComposite(true);
    }
  };

  const handleResetMosaic = () => {
    const workingCanvas = workingBaseCanvasRef.current;
    const origCanvas = originalCanvasRef.current;
    const workCtx = workingCanvas?.getContext('2d');
    if (!workingCanvas || !origCanvas || !workCtx) return;
    workCtx.drawImage(origCanvas, 0, 0);
    mosaicUndoStackRef.current = [];
    setUndoCount(0);
    renderComposite(true);
  };

  const handleAddSticker = (kind: StickerKind) => {
    const preset = STICKER_PRESETS.find((p) => p.kind === kind);
    if (!preset) return;
    const w = canvasSize.width || 800;
    const h = canvasSize.height || 600;
    const jitterX = (Math.random() - 0.5) * w * 0.14;
    const jitterY = (Math.random() - 0.5) * h * 0.14;

    const newSticker: StickerLayer = {
      id: `stk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      kind,
      x: w / 2 + jitterX,
      y: h / 2 + jitterY,
      scale: 1,
      rotation: kind === 'postmark' ? -12 : kind === 'must_eat' ? -6 : 0,
      text: preset.defaultText(dayNum, defaultLocationLabel),
      subText: preset.defaultSubText?.(dayNum),
    };

    setStickers((prev) => [...prev, newSticker]);
    setSelectedStickerId(newSticker.id);
    setActiveTool('sticker');
  };

  const updateSelectedSticker = (patch: Partial<StickerLayer>) => {
    if (!selectedStickerId) return;
    setStickers((prev) =>
      prev.map((s) => (s.id === selectedStickerId ? { ...s, ...patch } : s))
    );
  };

  const handleDeleteSelectedSticker = () => {
    if (!selectedStickerId) return;
    setStickers((prev) => prev.filter((s) => s.id !== selectedStickerId));
    setSelectedStickerId(null);
  };

  const handleExport = () => {
    const displayCanvas = displayCanvasRef.current;
    if (!displayCanvas || exporting) return;
    setExporting(true);

    // Draw clean final composite without selection border
    renderComposite(false);

    displayCanvas.toBlob(
      (blob) => {
        setExporting(false);
        if (!blob) {
          renderComposite(true);
          return;
        }
        const baseName = file.name.replace(/\.[^/.]+$/, '') || `photo-${Date.now()}`;
        const editedFile = new File([blob], `${baseName}-edited.jpg`, {
          type: 'image/jpeg',
        });
        onApply(editedFile);
      },
      'image/jpeg',
      0.86
    );
  };

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-slate-950 text-white">
      {/* Top Bar */}
      <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/20"
        >
          <X className="h-4 w-4" />
          取消
        </button>

        <h2 className="text-sm font-bold tracking-wide">
          隨手拍貼圖 ＆ 馬賽克
        </h2>

        <button
          type="button"
          disabled={!ready || exporting}
          onClick={handleExport}
          className="inline-flex items-center gap-1 rounded-xl bg-teal-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-teal-500 disabled:opacity-50"
        >
          <Check className="h-4 w-4" />
          {exporting ? '合成中...' : '套用結果'}
        </button>
      </header>

      {/* Canvas Stage */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-slate-900 p-3">
        {!ready ? (
          <p className="text-xs text-slate-400">載入照片中...</p>
        ) : (
          <canvas
            ref={displayCanvasRef}
            width={canvasSize.width}
            height={canvasSize.height}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`max-h-full max-w-full rounded-xl shadow-2xl touch-none select-none ${
              activeTool === 'mosaic' ? 'cursor-crosshair' : 'cursor-grab'
            }`}
          />
        )}

        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-[11px] font-medium text-slate-200 backdrop-blur-xs">
          {activeTool === 'mosaic'
            ? '👆 手指或滑鼠塗抹畫面，為路人或個資打上馬賽克'
            : '✋ 直接拖曳貼圖移動位置，下方滑桿可縮放與旋轉'}
        </div>
      </div>

      {/* Bottom Editing Controls */}
      <div className="border-t border-white/10 bg-slate-950 px-4 py-3 safe-bottom">
        {/* Tool Mode Switcher */}
        <div className="mb-3 grid grid-cols-2 gap-2 rounded-2xl bg-white/10 p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveTool('mosaic')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 transition ${
              activeTool === 'mosaic'
                ? 'bg-teal-600 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Grid2x2 className="h-4 w-4" />
            馬賽克筆刷
          </button>
          <button
            type="button"
            onClick={() => setActiveTool('sticker')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 transition ${
              activeTool === 'sticker'
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Sparkles className="h-4 w-4" />
            旅行貼圖 / 泡泡框（{stickers.length}）
          </button>
        </div>

        {activeTool === 'mosaic' ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <div className="flex justify-between text-slate-300">
                  <span>筆刷大小</span>
                  <span className="font-mono">{brushRadius}</span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={60}
                  value={brushRadius}
                  onChange={(e) => setBrushRadius(Number(e.target.value))}
                  className="w-full accent-teal-500"
                />
              </label>

              <label className="space-y-1">
                <div className="flex justify-between text-slate-300">
                  <span>馬賽克格粗細</span>
                  <span className="font-mono">{mosaicBlockSize}</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={36}
                  value={mosaicBlockSize}
                  onChange={(e) => setMosaicBlockSize(Number(e.target.value))}
                  className="w-full accent-teal-500"
                />
              </label>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={undoCount === 0}
                onClick={handleUndoMosaic}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/10 py-2 font-semibold text-slate-200 hover:bg-white/20 disabled:opacity-40"
              >
                <Undo2 className="h-4 w-4" />
                復原上一步（{undoCount}）
              </button>
              <button
                type="button"
                disabled={undoCount === 0}
                onClick={handleResetMosaic}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-40"
              >
                <Eraser className="h-4 w-4" />
                清除馬賽克
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            {/* Sticker Preset Bar */}
            <div className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {STICKER_PRESETS.map((preset) => (
                <button
                  key={preset.kind}
                  type="button"
                  onClick={() => handleAddSticker(preset.kind)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-3 py-2 font-semibold text-white hover:border-amber-400 hover:bg-amber-400/20"
                >
                  <span>{preset.emoji}</span>
                  <span>+ {preset.label}</span>
                </button>
              ))}
            </div>

            {/* Selected Sticker Inspector */}
            {selectedSticker ? (
              <div className="space-y-2.5 rounded-2xl border border-white/10 bg-white/5 p-3">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={selectedSticker.text}
                    onChange={(e) =>
                      updateSelectedSticker({ text: e.target.value })
                    }
                    placeholder="輸入自訂貼圖文字..."
                    className="min-w-0 flex-1 rounded-xl border border-white/15 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleDeleteSelectedSticker}
                    className="rounded-xl bg-rose-500/20 p-2 text-rose-300 hover:bg-rose-500/35"
                    aria-label="刪除此貼圖"
                    title="刪除此貼圖"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-300">
                      <span>縮放大小</span>
                      <span className="font-mono">
                        {Math.round(selectedSticker.scale * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.2}
                      step={0.05}
                      value={selectedSticker.scale}
                      onChange={(e) =>
                        updateSelectedSticker({ scale: Number(e.target.value) })
                      }
                      className="w-full accent-amber-400"
                    />
                  </label>

                  <label className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-300">
                      <span>旋轉角度</span>
                      <button
                        type="button"
                        onClick={() => updateSelectedSticker({ rotation: 0 })}
                        className="inline-flex items-center gap-0.5 font-mono text-amber-300 hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" />
                        {selectedSticker.rotation}°
                      </button>
                    </div>
                    <input
                      type="range"
                      min={-45}
                      max={45}
                      step={1}
                      value={selectedSticker.rotation}
                      onChange={(e) =>
                        updateSelectedSticker({
                          rotation: Number(e.target.value),
                        })
                      }
                      className="w-full accent-amber-400"
                    />
                  </label>
                </div>
              </div>
            ) : (
              <p className="flex items-center justify-center gap-1.5 py-2 text-[11px] text-slate-400">
                <Move className="h-3.5 w-3.5" />
                點上方按鈕新增貼圖，或點擊畫布上的貼圖調整文字、大小與角度
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
