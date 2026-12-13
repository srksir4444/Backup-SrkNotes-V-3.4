import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

// ============================================================================
// 1. CONSTANTS, THEMES, PALETTE & STROKE / FILL DEFINITIONS
// ============================================================================

const PREFS_STORAGE_KEY = 'srknotes_v3_prefs';
const RECENT_FILES_KEY = 'srknotes_v3_recent_files';
const HANDLE_DB_NAME = 'srknotes_v3_handles_db';
const HANDLE_STORE_NAME = 'file_handles';
const DOCK_POSITIONS = ['top', 'bottom', 'right', 'left'];
const THEME_ORDER = ['dark-1', 'dark-2', 'light-1', 'light-2'];

function getTauriApi() {
  if (typeof window !== 'undefined' && window.__TAURI__) {
    return window.__TAURI__;
  }
  return null;
}

function getFileNameFromPath(filePath) {
  if (!filePath) return 'Untitled';
  const parts = String(filePath).split(/[\\/]/);
  return parts[parts.length - 1] || 'Untitled';
}

function getFolderHintFromPath(filePath) {
  if (!filePath) return '';
  const parts = String(filePath).split(/[\\/]/);
  if (parts.length <= 1) return '';
  return parts.slice(0, -1).join('\\');
}

function dataUrlToUint8Array(dataUrl) {
  const base64 = dataUrl.split(',')[1];
  const binStr = atob(base64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  return bytes;
}

// Lightweight IndexedDB store for browser FileSystemFileHandle references only (zero file data copied)
function openHandleDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('No IndexedDB'));
      return;
    }
    const req = indexedDB.open(HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(HANDLE_STORE_NAME)) {
        req.result.createObjectStore(HANDLE_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPutHandle(id, handle) {
  try {
    const db = await openHandleDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLE_STORE_NAME).put(handle, id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore if browser restricts handle persistence
  }
}

async function idbGetHandle(id) {
  try {
    const db = await openHandleDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readonly');
      const req = tx.objectStore(HANDLE_STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function idbDeleteHandle(id) {
  try {
    const db = await openHandleDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLE_STORE_NAME).delete(id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

const CANVAS_THEMES = {
  'dark-1': {
    label: 'Dark 1',
    mode: 'dark',
    bg: '#161616',
    gridDot: 'rgba(255, 255, 255, 0.16)',
    gridLine: 'rgba(255, 255, 255, 0.06)',
    gridMajorLine: 'rgba(255, 255, 255, 0.13)',
    eraserTrail: 'rgba(255, 92, 147, 0.6)',
    selectionStroke: '#38BDF8',
    selectionFill: 'rgba(56, 189, 248, 0.12)',
  },
  'dark-2': {
    label: 'Dark 2',
    mode: 'dark',
    bg: '#181e2a',
    gridDot: 'rgba(255, 255, 255, 0.18)',
    gridLine: 'rgba(255, 255, 255, 0.07)',
    gridMajorLine: 'rgba(255, 255, 255, 0.14)',
    eraserTrail: 'rgba(255, 92, 147, 0.6)',
    selectionStroke: '#38BDF8',
    selectionFill: 'rgba(56, 189, 248, 0.12)',
  },
  'light-1': {
    label: 'Light 1',
    mode: 'light',
    bg: '#fbf0ef',
    gridDot: 'rgba(100, 116, 139, 0.28)',
    gridLine: 'rgba(100, 116, 139, 0.10)',
    gridMajorLine: 'rgba(100, 116, 139, 0.20)',
    eraserTrail: 'rgba(219, 39, 119, 0.55)',
    selectionStroke: '#0284C7',
    selectionFill: 'rgba(2, 132, 199, 0.10)',
  },
  'light-2': {
    label: 'Light 2',
    mode: 'light',
    bg: '#F5F5F5',
    gridDot: 'rgba(100, 116, 139, 0.26)',
    gridLine: 'rgba(100, 116, 139, 0.09)',
    gridMajorLine: 'rgba(100, 116, 139, 0.18)',
    eraserTrail: 'rgba(219, 39, 119, 0.55)',
    selectionStroke: '#0284C7',
    selectionFill: 'rgba(2, 132, 199, 0.10)',
  },
};

const ADAPTIVE_PALETTE = [
  { id: 'ink', name: 'White / Black', dark: '#f2f2f2', light: '#101011', key: '1' },
  { id: 'yellow', name: 'Yellow', dark: '#ffc034', light: '#ffc034', key: '2' },
  { id: 'green', name: 'Green', dark: '#40c057', light: '#40c057', key: '3' },
  { id: 'pink', name: 'Coral Pink', dark: '#ff8787', light: '#ff8787', key: '4' },
  { id: 'red', name: 'Red', dark: '#e03131', light: '#e03131', key: '5' },
];

const PEN_SIZES = [
  { id: 's', label: 'S (4px)', value: 4, text: 'S' },
  { id: 'm', label: 'M (6px)', value: 6, text: 'M' },
  { id: 'l', label: 'L (10px)', value: 10, text: 'L' },
];

const DASH_STYLES = [
  { id: 'draw', label: 'Draw (Natural)' },
  { id: 'dashed', label: 'Dashed' },
  { id: 'dotted', label: 'Dotted' },
  { id: 'solid', label: 'Solid' },
];

const FILL_MODES = [
  { id: 'none', label: 'None' },
  { id: 'semi', label: 'Semi' },
  { id: 'solid', label: 'Solid' },
  { id: 'pattern', label: 'Hatch' },
];

function isDarkTheme(themeId) {
  return (CANVAS_THEMES[themeId]?.mode || 'dark') === 'dark';
}

function getAdaptiveColor(colorId, themeId) {
  const entry =
    ADAPTIVE_PALETTE.find((c) => c.id === colorId) || ADAPTIVE_PALETTE[0];
  return isDarkTheme(themeId) ? entry.dark : entry.light;
}

function makeId() {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function loadRecentFilesList() {
  try {
    const raw = localStorage.getItem(RECENT_FILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && item.id && (item.filePath || item.hasHandle))
      .slice(0, 8);
  } catch {
    return [];
  }
}

function saveRecentFilesList(list) {
  const trimmed = list
    .filter((item) => item && item.id && (item.filePath || item.hasHandle))
    .slice(0, 8);
  try {
    localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore
  }
  return trimmed;
}

function RecentBoardPreview({ entry, isDark }) {
  const folderHint = entry.filePath
    ? getFolderHintFromPath(entry.filePath)
    : 'Local Drive File';
  const dateStr = entry.updatedAt
    ? new Date(entry.updatedAt).toLocaleDateString([], {
        month: 'short',
        day: 'numeric',
      })
    : '';

  return (
    <div
      className="w-full h-full flex flex-col items-center justify-center p-2 text-center gap-1"
      style={{
        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.03)',
      }}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`w-6 h-6 sm:w-7 sm:h-7 ${
          isDark ? 'text-sky-400/80' : 'text-sky-600/80'
        }`}
      >
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6" />
        <path d="M8 13l2.5 2.5L16 10" />
      </svg>
      {folderHint && (
        <span
          className={`text-[8px] sm:text-[9px] truncate max-w-full opacity-50 ${
            isDark ? 'text-white' : 'text-slate-700'
          }`}
        >
          {folderHint}
        </span>
      )}
      {dateStr && (
        <span
          className={`text-[8px] opacity-40 ${
            isDark ? 'text-white' : 'text-slate-700'
          }`}
        >
          {dateStr}
        </span>
      )}
    </div>
  );
}

const TEXT_FONT_FAMILY =
  'Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
let _measureCtx = null;
function measureTextBox(text, fontSize = 24) {
  if (!_measureCtx && typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    _measureCtx = c.getContext('2d');
  }
  const lines = String(text || '').split('\n');
  const lineHeight = fontSize * 1.28;
  let maxW = 24;
  if (_measureCtx) {
    _measureCtx.font = `500 ${fontSize}px ${TEXT_FONT_FAMILY}`;
    for (let i = 0; i < lines.length; i++) {
      const m = _measureCtx.measureText(lines[i] || ' ');
      if (m.width > maxW) maxW = m.width;
    }
  } else {
    maxW = Math.max(24, ...lines.map((l) => l.length * fontSize * 0.6));
  }
  return {
    w: Math.max(24, maxW + 8),
    h: Math.max(lineHeight, lines.length * lineHeight),
    lineHeight,
    lines,
  };
}

function strokeSizeToFontSize(size) {
  if (size <= 4) return 22;
  if (size <= 6) return 30;
  return 44;
}

// ============================================================================
// 2. GEOMETRY, AABB, HIT TESTING, TRANSFORMS & HOLD-TO-SHAPE RECOGNITION
// ============================================================================

function computeBounds(item) {
  if (item.type === 'image' || item.type === 'text') {
    const dims =
      item.type === 'text'
        ? measureTextBox(item.text, item.fontSize || 24)
        : { w: item.w, h: item.h };
    const w = dims.w;
    const h = dims.h;
    const cx = item.x + w * 0.5;
    const cy = item.y + h * 0.5;
    const rot = item.rotation || 0;
    if (Math.abs(rot) < 0.0001) {
      return {
        minX: item.x,
        minY: item.y,
        maxX: item.x + w,
        maxY: item.y + h,
      };
    }
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const corners = [
      { x: item.x, y: item.y },
      { x: item.x + w, y: item.y },
      { x: item.x + w, y: item.y + h },
      { x: item.x, y: item.y + h },
    ];
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (let i = 0; i < corners.length; i++) {
      const dx = corners[i].x - cx;
      const dy = corners[i].y - cy;
      const rx = cx + dx * cos - dy * sin;
      const ry = cy + dx * sin + dy * cos;
      if (rx < minX) minX = rx;
      if (ry < minY) minY = ry;
      if (rx > maxX) maxX = rx;
      if (ry > maxY) maxY = ry;
    }
    return { minX, minY, maxX, maxY };
  }

  const pts = item.points || [];
  if (pts.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = Math.max(4, (item.size || 6) * (item.type === 'highlighter' ? 1.8 : 0.8));
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
  };
}

function getCombinedBounds(items) {
  if (!items || items.length === 0) return null;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let i = 0; i < items.length; i++) {
    const b = items[i].bounds || computeBounds(items[i]);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return { minX, minY, maxX, maxY };
}

function boxesIntersect(a, b) {
  return (
    a.minX <= b.maxX &&
    a.maxX >= b.minX &&
    a.minY <= b.maxY &&
    a.maxY >= b.minY
  );
}

function distToSegmentSq(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - x1) * (px - x1) + (py - y1) * (py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return (px - projX) * (px - projX) + (py - projY) * (py - projY);
}

function isPointInPolygon(wx, wy, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x,
      yi = pts[i].y;
    const xj = pts[j].x,
      yj = pts[j].y;
    const intersect =
      yi > wy !== yj > wy &&
      wx < ((xj - xi) * (wy - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function isPointNearStroke(wx, wy, item, thresholdWorld) {
  const b = item.bounds || computeBounds(item);
  if (
    wx < b.minX - thresholdWorld ||
    wx > b.maxX + thresholdWorld ||
    wy < b.minY - thresholdWorld ||
    wy > b.maxY + thresholdWorld
  ) {
    return false;
  }

  if (item.type === 'image' || item.type === 'text') {
    const dims =
      item.type === 'text'
        ? measureTextBox(item.text, item.fontSize || 24)
        : { w: item.w, h: item.h };
    const cx = item.x + dims.w * 0.5;
    const cy = item.y + dims.h * 0.5;
    const rot = -(item.rotation || 0);
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const dx = wx - cx;
    const dy = wy - cy;
    const lx = cx + dx * cos - dy * sin;
    const ly = cy + dx * sin + dy * cos;
    return (
      lx >= item.x - thresholdWorld &&
      lx <= item.x + dims.w + thresholdWorld &&
      ly >= item.y - thresholdWorld &&
      ly <= item.y + dims.h + thresholdWorld
    );
  }

  const pts = item.points || [];
  if (pts.length === 0) return false;
  const hitRadius =
    thresholdWorld +
    (item.size || 6) * (item.type === 'highlighter' ? 1.5 : 0.65);
  const hitSq = hitRadius * hitRadius;

  if (pts.length === 1) {
    return (
      (wx - pts[0].x) * (wx - pts[0].x) + (wy - pts[0].y) * (wy - pts[0].y) <=
      hitSq
    );
  }

  for (let i = 1; i < pts.length; i++) {
    if (
      distToSegmentSq(wx, wy, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <=
      hitSq
    ) {
      return true;
    }
  }

  if (item.closed && pts.length > 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (distToSegmentSq(wx, wy, last.x, last.y, first.x, first.y) <= hitSq) {
      return true;
    }
  }

  if (item.fill && item.fill !== 'none' && pts.length > 2) {
    if (isPointInPolygon(wx, wy, pts)) return true;
  }

  return false;
}

function translateItem(item, dx, dy) {
  if (item.type === 'image' || item.type === 'text') {
    const moved = { ...item, x: item.x + dx, y: item.y + dy };
    moved.bounds = computeBounds(moved);
    return moved;
  }
  const movedPts = item.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
  const moved = { ...item, points: movedPts };
  moved.bounds = computeBounds(moved);
  return moved;
}

function scaleItem(item, anchorX, anchorY, sx, sy) {
  if (item.type === 'image') {
    const cx = item.x + item.w * 0.5;
    const cy = item.y + item.h * 0.5;
    const newCx = anchorX + (cx - anchorX) * sx;
    const newCy = anchorY + (cy - anchorY) * sy;
    const newW = Math.max(20, item.w * Math.abs(sx));
    const newH = Math.max(20, item.h * Math.abs(sy));
    const scaled = {
      ...item,
      x: newCx - newW * 0.5,
      y: newCy - newH * 0.5,
      w: newW,
      h: newH,
    };
    scaled.bounds = computeBounds(scaled);
    return scaled;
  }
  if (item.type === 'text') {
    const oldDims = measureTextBox(item.text, item.fontSize || 24);
    const cx = item.x + oldDims.w * 0.5;
    const cy = item.y + oldDims.h * 0.5;
    const newCx = anchorX + (cx - anchorX) * sx;
    const newCy = anchorY + (cy - anchorY) * sy;
    const scaleFactor = Math.max(0.2, (Math.abs(sx) + Math.abs(sy)) * 0.5);
    const newFontSize = Math.max(10, Math.min(240, (item.fontSize || 24) * scaleFactor));
    const newDims = measureTextBox(item.text, newFontSize);
    const scaled = {
      ...item,
      x: newCx - newDims.w * 0.5,
      y: newCy - newDims.h * 0.5,
      fontSize: newFontSize,
    };
    scaled.bounds = computeBounds(scaled);
    return scaled;
  }
  const scaledPts = item.points.map((p) => ({
    ...p,
    x: anchorX + (p.x - anchorX) * sx,
    y: anchorY + (p.y - anchorY) * sy,
  }));
  const scaled = { ...item, points: scaledPts };
  scaled.bounds = computeBounds(scaled);
  return scaled;
}

function rotateItem(item, pivotX, pivotY, deltaAngle) {
  const cos = Math.cos(deltaAngle);
  const sin = Math.sin(deltaAngle);
  if (item.type === 'image' || item.type === 'text') {
    const dims =
      item.type === 'text'
        ? measureTextBox(item.text, item.fontSize || 24)
        : { w: item.w, h: item.h };
    const cx = item.x + dims.w * 0.5;
    const cy = item.y + dims.h * 0.5;
    const dx = cx - pivotX;
    const dy = cy - pivotY;
    const newCx = pivotX + dx * cos - dy * sin;
    const newCy = pivotY + dx * sin + dy * cos;
    const rotated = {
      ...item,
      x: newCx - dims.w * 0.5,
      y: newCy - dims.h * 0.5,
      rotation: (item.rotation || 0) + deltaAngle,
    };
    rotated.bounds = computeBounds(rotated);
    return rotated;
  }
  const rotatedPts = item.points.map((p) => {
    const dx = p.x - pivotX;
    const dy = p.y - pivotY;
    return {
      ...p,
      x: pivotX + dx * cos - dy * sin,
      y: pivotY + dx * sin + dy * cos,
    };
  });
  const rotated = { ...item, points: rotatedPts };
  rotated.bounds = computeBounds(rotated);
  return rotated;
}

function samplePolyline(vertices, stepsPerSegment = 18) {
  const out = [];
  for (let i = 0; i < vertices.length - 1; i++) {
    const a = vertices[i];
    const b = vertices[i + 1];
    for (let s = 0; s < stepsPerSegment; s++) {
      const t = s / stepsPerSegment;
      out.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        p: 0.56,
      });
    }
  }
  const last = vertices[vertices.length - 1];
  out.push({ x: last.x, y: last.y, p: 0.56 });
  return out;
}

function buildShapePoints(shapeMode, start, end, shiftKey = false) {
  let dx = end.x - start.x;
  let dy = end.y - start.y;

  if (shapeMode === 'rect') {
    if (shiftKey) {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      dx = (dx < 0 ? -1 : 1) * side;
      dy = (dy < 0 ? -1 : 1) * side;
    }
    const x1 = Math.min(start.x, start.x + dx);
    const x2 = Math.max(start.x, start.x + dx);
    const y1 = Math.min(start.y, start.y + dy);
    const y2 = Math.max(start.y, start.y + dy);
    return samplePolyline(
      [
        { x: x1, y: y1 },
        { x: x2, y: y1 },
        { x: x2, y: y2 },
        { x: x1, y: y2 },
        { x: x1, y: y1 },
      ],
      18
    );
  }

  if (shapeMode === 'circle') {
    if (shiftKey) {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      dx = (dx < 0 ? -1 : 1) * side;
      dy = (dy < 0 ? -1 : 1) * side;
    }
    const cx = start.x + dx * 0.5;
    const cy = start.y + dy * 0.5;
    const rx = Math.max(1, Math.abs(dx) * 0.5);
    const ry = Math.max(1, Math.abs(dy) * 0.5);
    const pts = [];
    const steps = 72;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      pts.push({
        x: cx + Math.cos(a) * rx,
        y: cy + Math.sin(a) * ry,
        p: 0.56,
      });
    }
    return pts;
  }

  if (shapeMode === 'arrow') {
    let tx = end.x;
    let ty = end.y;
    const rawLen = Math.hypot(tx - start.x, ty - start.y);
    if (rawLen < 2) {
      return [
        { x: start.x, y: start.y, p: 0.56 },
        { x: tx, y: ty, p: 0.56 },
      ];
    }
    if (shiftKey) {
      const snap = Math.PI / 12;
      const angle = Math.round(Math.atan2(ty - start.y, tx - start.x) / snap) * snap;
      tx = start.x + Math.cos(angle) * rawLen;
      ty = start.y + Math.sin(angle) * rawLen;
    }
    const finalLen = Math.hypot(tx - start.x, ty - start.y) || 1;
    const ux = (tx - start.x) / finalLen;
    const uy = (ty - start.y) / finalLen;
    const px = -uy;
    const py = ux;
    const headLen = Math.max(14, Math.min(44, finalLen * 0.18));
    const wingSpread = headLen * 0.52;
    const tipPt = { x: tx, y: ty };
    const wing1 = {
      x: tx - ux * headLen + px * wingSpread,
      y: ty - uy * headLen + py * wingSpread,
    };
    const wing2 = {
      x: tx - ux * headLen - px * wingSpread,
      y: ty - uy * headLen - py * wingSpread,
    };
    return samplePolyline([start, tipPt, wing1, tipPt, wing2], 18);
  }

  return [
    { x: start.x, y: start.y, p: 0.56 },
    { x: end.x, y: end.y, p: 0.56 },
  ];
}

function rdpSimplify(points, epsilon) {
  if (points.length <= 2) return points;
  let maxDistSq = 0;
  let maxIdx = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const dSq = distToSegmentSq(
      points[i].x,
      points[i].y,
      first.x,
      first.y,
      last.x,
      last.y
    );
    if (dSq > maxDistSq) {
      maxDistSq = dSq;
      maxIdx = i;
    }
  }
  if (Math.sqrt(maxDistSq) > epsilon) {
    const left = rdpSimplify(points.slice(0, maxIdx + 1), epsilon);
    const right = rdpSimplify(points.slice(maxIdx), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

function recognizeHeldShape(points) {
  if (!points || points.length < 8) return null;

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  let pathLen = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    if (i > 0) {
      pathLen += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
    }
  }

  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (diag < 18 || pathLen < 20) return null;

  const first = points[0];
  const last = points[points.length - 1];
  const chord = Math.hypot(last.x - first.x, last.y - first.y);

  // 1. STRAIGHT LINE
  if (chord > 16 && chord / pathLen > 0.89) {
    let maxDevSq = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const dSq = distToSegmentSq(
        points[i].x,
        points[i].y,
        first.x,
        first.y,
        last.x,
        last.y
      );
      if (dSq > maxDevSq) maxDevSq = dSq;
    }
    if (Math.sqrt(maxDevSq) < Math.max(10, chord * 0.08)) {
      let x2 = last.x;
      let y2 = last.y;
      const angle = Math.abs(Math.atan2(y2 - first.y, x2 - first.x));
      const snapRad = (6 * Math.PI) / 180;
      if (angle < snapRad || Math.abs(angle - Math.PI) < snapRad) {
        y2 = first.y;
      } else if (Math.abs(angle - Math.PI / 2) < snapRad) {
        x2 = first.x;
      }
      return {
        label: 'Line',
        points: samplePolyline([first, { x: x2, y: y2 }], 28),
      };
    }
  }

  // 1B. ARROW LINE
  let tipIdx = 0;
  let maxDistFromStart = 0;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i].x - first.x, points[i].y - first.y);
    if (d > maxDistFromStart) {
      maxDistFromStart = d;
      tipIdx = i;
    }
  }
  if (
    tipIdx >= 4 &&
    tipIdx <= points.length - 3 &&
    maxDistFromStart > 28 &&
    chord > maxDistFromStart * 0.45
  ) {
    const tip = points[tipIdx];
    let preLen = 0;
    for (let i = 1; i <= tipIdx; i++) {
      preLen += Math.hypot(
        points[i].x - points[i - 1].x,
        points[i].y - points[i - 1].y
      );
    }
    let postLen = 0;
    let maxHeadRadius = 0;
    let goesBackTowardStart = false;
    const uxRaw = (tip.x - first.x) / maxDistFromStart;
    const uyRaw = (tip.y - first.y) / maxDistFromStart;

    for (let i = tipIdx + 1; i < points.length; i++) {
      postLen += Math.hypot(
        points[i].x - points[i - 1].x,
        points[i].y - points[i - 1].y
      );
      const dTip = Math.hypot(points[i].x - tip.x, points[i].y - tip.y);
      if (dTip > maxHeadRadius) maxHeadRadius = dTip;
      const dotBack =
        (points[i].x - tip.x) * -uxRaw + (points[i].y - tip.y) * -uyRaw;
      if (dotBack > Math.max(6, maxDistFromStart * 0.05)) {
        goesBackTowardStart = true;
      }
    }

    const shaftStraightness = maxDistFromStart / Math.max(1, preLen);
    if (
      shaftStraightness > 0.85 &&
      goesBackTowardStart &&
      postLen >= Math.max(12, maxDistFromStart * 0.08) &&
      maxHeadRadius >= Math.max(8, maxDistFromStart * 0.06) &&
      maxHeadRadius <= maxDistFromStart * 0.55
    ) {
      let tx = tip.x;
      let ty = tip.y;
      const angle = Math.abs(Math.atan2(ty - first.y, tx - first.x));
      const snapRad = (6 * Math.PI) / 180;
      if (angle < snapRad || Math.abs(angle - Math.PI) < snapRad) {
        ty = first.y;
      } else if (Math.abs(angle - Math.PI / 2) < snapRad) {
        tx = first.x;
      }
      const finalLen = Math.hypot(tx - first.x, ty - first.y) || 1;
      const ux = (tx - first.x) / finalLen;
      const uy = (ty - first.y) / finalLen;
      const px = -uy;
      const py = ux;
      const headLen = Math.max(
        14,
        Math.min(46, Math.max(maxHeadRadius * 0.9, finalLen * 0.16))
      );
      const wingSpread = headLen * 0.52;
      const tipPt = { x: tx, y: ty };
      const wing1 = {
        x: tx - ux * headLen + px * wingSpread,
        y: ty - uy * headLen + py * wingSpread,
      };
      const wing2 = {
        x: tx - ux * headLen - px * wingSpread,
        y: ty - uy * headLen - py * wingSpread,
      };
      return {
        label: 'Arrow',
        points: samplePolyline([first, tipPt, wing1, tipPt, wing2], 18),
      };
    }
  }

  // 2. CLOSED SHAPES (Circle, Ellipse, Square, Rectangle, Triangle, Polygon)
  const isClosed = chord < Math.max(32, diag * 0.28) && pathLen > diag * 1.75;
  if (isClosed && w > 12 && h > 12) {
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const rx = w * 0.5;
    const ry = h * 0.5;

    let radialErrSum = 0;
    for (let i = 0; i < points.length; i++) {
      const nx = (points[i].x - cx) / rx;
      const ny = (points[i].y - cy) / ry;
      radialErrSum += Math.abs(Math.hypot(nx, ny) - 1);
    }
    const meanRadialErr = radialErrSum / points.length;

    const cornerThreshold = Math.min(w, h) * 0.17;
    const bboxCorners = [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ];
    let cornersHit = 0;
    for (let c = 0; c < bboxCorners.length; c++) {
      const bc = bboxCorners[c];
      for (let i = 0; i < points.length; i++) {
        if (Math.hypot(points[i].x - bc.x, points[i].y - bc.y) <= cornerThreshold) {
          cornersHit++;
          break;
        }
      }
    }

    const simplified = rdpSimplify(points, Math.max(6, diag * 0.068));
    const verts = simplified.slice();
    if (
      verts.length > 2 &&
      Math.hypot(
        verts[0].x - verts[verts.length - 1].x,
        verts[0].y - verts[verts.length - 1].y
      ) < Math.max(20, diag * 0.22)
    ) {
      verts.pop();
    }

    let rectErrSum = 0;
    for (let i = 0; i < points.length; i++) {
      const dEdge = Math.min(
        Math.abs(points[i].x - minX),
        Math.abs(points[i].x - maxX),
        Math.abs(points[i].y - minY),
        Math.abs(points[i].y - maxY)
      );
      rectErrSum += dEdge;
    }
    const meanRectErr = rectErrSum / points.length / Math.min(w, h);

    if (
      meanRadialErr < 0.24 &&
      (cornersHit <= 1 || (cornersHit === 2 && meanRadialErr < meanRectErr * 1.25))
    ) {
      const aspect = w / h;
      const isCircle = aspect >= 0.76 && aspect <= 1.32;
      const finalRx = isCircle ? (rx + ry) * 0.5 : rx;
      const finalRy = isCircle ? (rx + ry) * 0.5 : ry;
      const circlePts = [];
      const steps = 72;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        circlePts.push({
          x: cx + Math.cos(a) * finalRx,
          y: cy + Math.sin(a) * finalRy,
          p: 0.56,
        });
      }
      return {
        label: isCircle ? 'Circle' : 'Ellipse',
        points: circlePts,
        closed: true,
      };
    }

    if (verts.length === 3) {
      return {
        label: 'Triangle',
        points: samplePolyline([verts[0], verts[1], verts[2], verts[0]], 20),
        closed: true,
      };
    }

    if (cornersHit >= 3 || (verts.length === 4 && meanRectErr < 0.12)) {
      const aspect = w / h;
      const isSquare = aspect >= 0.82 && aspect <= 1.22;
      let left = minX,
        right = maxX,
        top = minY,
        bottom = maxY;
      if (isSquare) {
        const side = (w + h) * 0.5;
        left = cx - side * 0.5;
        right = cx + side * 0.5;
        top = cy - side * 0.5;
        bottom = cy + side * 0.5;
      }
      return {
        label: isSquare ? 'Square' : 'Rectangle',
        points: samplePolyline(
          [
            { x: left, y: top },
            { x: right, y: top },
            { x: right, y: bottom },
            { x: left, y: bottom },
            { x: left, y: top },
          ],
          18
        ),
        closed: true,
      };
    }

    if (verts.length >= 3 && verts.length <= 6) {
      return {
        label: 'Polygon',
        points: samplePolyline([...verts, verts[0]], 16),
        closed: true,
      };
    }
  }

  // 3. OPEN-TOP U-CONTAINER
  if (!isClosed && w > 18 && h > 18) {
    const startNearTopLeft =
      first.x - minX < w * 0.3 && first.y - minY < h * 0.35;
    const endNearTopRight =
      maxX - last.x < w * 0.3 && last.y - minY < h * 0.35;
    const similarTopY = Math.abs(first.y - last.y) < h * 0.38;
    const simpU = rdpSimplify(points, Math.max(8, diag * 0.08));
    if (
      startNearTopLeft &&
      endNearTopRight &&
      similarTopY &&
      simpU.length >= 4 &&
      simpU.length <= 6
    ) {
      let hasBottomLeft = false;
      let hasBottomRight = false;
      for (let i = 0; i < points.length; i++) {
        if (points[i].x - minX < w * 0.25 && maxY - points[i].y < h * 0.25) {
          hasBottomLeft = true;
        }
        if (maxX - points[i].x < w * 0.25 && maxY - points[i].y < h * 0.25) {
          hasBottomRight = true;
        }
      }
      if (hasBottomLeft && hasBottomRight) {
        const topY = (first.y + last.y) * 0.5;
        return {
          label: 'Container',
          points: samplePolyline(
            [
              { x: minX, y: topY },
              { x: minX, y: maxY },
              { x: maxX, y: maxY },
              { x: maxX, y: topY },
            ],
            20
          ),
        };
      }
    }
  }

  // 4. SMOOTH CURVE
  if (!isClosed && chord > 14) {
    const ctrlPts = rdpSimplify(points, Math.max(10, diag * 0.075));
    if (ctrlPts.length >= 3 && ctrlPts.length <= 8) {
      const smoothPts = [];
      const totalSamples = 48;
      const padded = [ctrlPts[0], ...ctrlPts, ctrlPts[ctrlPts.length - 1]];
      const segs = padded.length - 3;
      for (let s = 0; s < segs; s++) {
        const p0 = padded[s];
        const p1 = padded[s + 1];
        const p2 = padded[s + 2];
        const p3 = padded[s + 3];
        const subSteps = Math.max(6, Math.round(totalSamples / segs));
        for (let k = 0; k < subSteps; k++) {
          const t = k / subSteps;
          const t2 = t * t;
          const t3 = t2 * t;
          const x =
            0.5 *
            (2 * p1.x +
              (-p0.x + p2.x) * t +
              (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
              (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
          const y =
            0.5 *
            (2 * p1.y +
              (-p0.y + p2.y) * t +
              (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
              (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
          smoothPts.push({ x, y, p: 0.55 });
        }
      }
      smoothPts.push({ x: last.x, y: last.y, p: 0.55 });
      return {
        label: 'Curve',
        points: smoothPts,
      };
    }
  }

  return null;
}

// ============================================================================
// 3. CANVAS RENDERING HELPERS (NATURAL INK, FILLS, DASHES, IMAGES, PDF EXPORT)
// ============================================================================

const hatchPatternCache = new Map();

function getHatchPattern(ctx, colorHex) {
  if (hatchPatternCache.has(colorHex)) return hatchPatternCache.get(colorHex);
  const pCanvas = document.createElement('canvas');
  pCanvas.width = 14;
  pCanvas.height = 14;
  const pCtx = pCanvas.getContext('2d');
  pCtx.strokeStyle = colorHex;
  pCtx.globalAlpha = 0.36;
  pCtx.lineWidth = 1.6;
  pCtx.beginPath();
  pCtx.moveTo(-2, 14);
  pCtx.lineTo(14, -2);
  pCtx.moveTo(0, 16);
  pCtx.lineTo(16, 0);
  pCtx.stroke();
  const pattern = ctx.createPattern(pCanvas, 'repeat');
  hatchPatternCache.set(colorHex, pattern);
  return pattern;
}

function buildNaturalRibbon(pts, baseSize) {
  const n = pts.length;
  if (n < 2) return null;
  const left = [];
  const right = [];

  for (let i = 0; i < n; i++) {
    const curr = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;

    const nx = -dy;
    const ny = dx;

    const segDist = i > 0 ? Math.hypot(curr.x - prev.x, curr.y - prev.y) : 0;
    const velFactor = Math.max(0.68, Math.min(1.18, 1.12 - segDist * 0.012));
    const pressure = typeof curr.p === 'number' ? curr.p : 0.55;
    const pressFactor = 0.65 + pressure * 0.72;

    let taper = 1;
    const taperLen = Math.min(6, Math.floor(n / 3));
    if (taperLen > 0) {
      if (i < taperLen) taper = 0.35 + 0.65 * (i / taperLen);
      else if (i > n - 1 - taperLen)
        taper = 0.35 + 0.65 * ((n - 1 - i) / taperLen);
    }

    const r = Math.max(0.8, baseSize * 0.5 * velFactor * pressFactor * taper);
    left.push({ x: curr.x + nx * r, y: curr.y + ny * r });
    right.push({ x: curr.x - nx * r, y: curr.y - ny * r });
  }
  return { left, right };
}

function drawStroke(ctx, item, themeId, imageCache) {
  if (item.type === 'image') {
    const img = imageCache?.get(item.id);
    ctx.save();
    const cx = item.x + item.w * 0.5;
    const cy = item.y + item.h * 0.5;
    ctx.translate(cx, cy);
    if (item.rotation) ctx.rotate(item.rotation);
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.drawImage(img, -item.w * 0.5, -item.h * 0.5, item.w, item.h);
    } else {
      ctx.fillStyle = isDarkTheme(themeId)
        ? 'rgba(255,255,255,0.08)'
        : 'rgba(15,23,42,0.08)';
      ctx.fillRect(-item.w * 0.5, -item.h * 0.5, item.w, item.h);
    }
    ctx.restore();
    return;
  }

  if (item.type === 'text') {
    const fontSize = item.fontSize || 24;
    const dims = measureTextBox(item.text, fontSize);
    const colorHex = getAdaptiveColor(item.colorId, themeId);
    ctx.save();
    const cx = item.x + dims.w * 0.5;
    const cy = item.y + dims.h * 0.5;
    ctx.translate(cx, cy);
    if (item.rotation) ctx.rotate(item.rotation);
    ctx.font = `500 ${fontSize}px ${TEXT_FONT_FAMILY}`;
    ctx.fillStyle = colorHex;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    for (let i = 0; i < dims.lines.length; i++) {
      ctx.fillText(
        dims.lines[i],
        -dims.w * 0.5 + 2,
        -dims.h * 0.5 + i * dims.lineHeight
      );
    }
    ctx.restore();
    return;
  }

  const pts = item.points;
  if (!pts || pts.length === 0) return;

  const colorHex = getAdaptiveColor(item.colorId, themeId);
  const isHighlighter = item.type === 'highlighter';
  const baseSize = isHighlighter ? (item.size || 6) * 3.1 : item.size || 6;
  const dash = item.dash || 'solid';
  const fill = item.fill || 'none';
  const isClosed = Boolean(item.closed);

  ctx.save();
  ctx.globalAlpha = isHighlighter ? 0.34 : 1;
  ctx.strokeStyle = colorHex;
  ctx.fillStyle = colorHex;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (!isHighlighter && fill !== 'none' && pts.length > 2) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.closePath();

    if (fill === 'semi') {
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = colorHex;
      ctx.fill();
    } else if (fill === 'solid') {
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = colorHex;
      ctx.fill();
    } else if (fill === 'pattern') {
      ctx.globalAlpha = 1;
      const pat = getHatchPattern(ctx, colorHex);
      if (pat) {
        ctx.fillStyle = pat;
        ctx.fill();
      }
    }
    ctx.restore();
  }

  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, baseSize * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (!isHighlighter && dash === 'draw' && !isClosed && pts.length >= 3) {
    const ribbon = buildNaturalRibbon(pts, baseSize);
    if (ribbon) {
      const { left, right } = ribbon;
      ctx.beginPath();
      ctx.moveTo(left[0].x, left[0].y);
      for (let i = 1; i < left.length - 1; i++) {
        const mx = (left[i].x + left[i + 1].x) * 0.5;
        const my = (left[i].y + left[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(left[i].x, left[i].y, mx, my);
      }
      const lastL = left[left.length - 1];
      ctx.lineTo(lastL.x, lastL.y);
      const lastR = right[right.length - 1];
      ctx.lineTo(lastR.x, lastR.y);
      for (let i = right.length - 2; i > 0; i--) {
        const mx = (right[i].x + right[i - 1].x) * 0.5;
        const my = (right[i].y + right[i - 1].y) * 0.5;
        ctx.quadraticCurveTo(right[i].x, right[i].y, mx, my);
      }
      ctx.lineTo(right[0].x, right[0].y);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return;
    }
  }

  ctx.lineWidth = baseSize;
  if (!isHighlighter) {
    if (dash === 'dashed') {
      ctx.setLineDash([baseSize * 2.6, baseSize * 2.1]);
    } else if (dash === 'dotted') {
      ctx.setLineDash([0.1, baseSize * 2.0]);
    } else {
      ctx.setLineDash([]);
    }
  }

  ctx.beginPath();
  if (isClosed && pts.length > 2) {
    const mid0x = (pts[pts.length - 1].x + pts[0].x) * 0.5;
    const mid0y = (pts[pts.length - 1].y + pts[0].y) * 0.5;
    ctx.moveTo(mid0x, mid0y);
    for (let i = 0; i < pts.length; i++) {
      const next = pts[(i + 1) % pts.length];
      const mx = (pts[i].x + next.x) * 0.5;
      const my = (pts[i].y + next.y) * 0.5;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    ctx.closePath();
  } else {
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) * 0.5;
      const my = (pts[i].y + pts[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawGrid(ctx, cam, width, height, gridMode, themeObj) {
  if (gridMode === 'none') return;
  const baseStep = 32;
  let step = baseStep;
  while (step * cam.zoom < 14) step *= 2;
  while (step * cam.zoom > 84) step /= 2;

  const worldLeft = -cam.x / cam.zoom;
  const worldTop = -cam.y / cam.zoom;
  const worldRight = worldLeft + width / cam.zoom;
  const worldBottom = worldTop + height / cam.zoom;

  const startX = Math.floor(worldLeft / step) * step;
  const startY = Math.floor(worldTop / step) * step;

  ctx.save();
  if (gridMode === 'dots') {
    ctx.fillStyle = themeObj.gridDot;
    const r = Math.max(1, Math.min(2, cam.zoom * 1.15));
    for (let wx = startX; wx <= worldRight; wx += step) {
      const sx = wx * cam.zoom + cam.x;
      for (let wy = startY; wy <= worldBottom; wy += step) {
        const sy = wy * cam.zoom + cam.y;
        ctx.fillRect(sx - r * 0.5, sy - r * 0.5, r, r);
      }
    }
  } else if (gridMode === 'lines') {
    const majorStep = step * 4;
    ctx.lineWidth = 1;
    for (let wx = startX; wx <= worldRight; wx += step) {
      const sx = Math.round(wx * cam.zoom + cam.x) + 0.5;
      const isMajor = Math.abs(wx % majorStep) < 0.001;
      ctx.strokeStyle = isMajor ? themeObj.gridMajorLine : themeObj.gridLine;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
      ctx.stroke();
    }
    for (let wy = startY; wy <= worldBottom; wy += step) {
      const sy = Math.round(wy * cam.zoom + cam.y) + 0.5;
      const isMajor = Math.abs(wy % majorStep) < 0.001;
      ctx.strokeStyle = isMajor ? themeObj.gridMajorLine : themeObj.gridLine;
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function buildPdfBytesFromJpeg(jpegDataUrl, imgWidth, imgHeight) {
  const imgBytes = dataUrlToUint8Array(jpegDataUrl);

  const pageW = Math.max(300, Math.round(imgWidth * 0.75));
  const pageH = Math.max(200, Math.round(imgHeight * 0.75));

  const encoder = new TextEncoder();
  const chunks = [];
  const offsets = [0];
  let byteLen = 0;

  const pushStr = (s) => {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    byteLen += bytes.length;
  };
  const pushBytes = (b) => {
    chunks.push(b);
    byteLen += b.length;
  };

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  offsets.push(byteLen);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets.push(byteLen);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets.push(byteLen);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  offsets.push(byteLen);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`
  );
  pushBytes(imgBytes);
  pushStr('\nendstream\nendobj\n');

  const contentStream = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(byteLen);
  pushStr(
    `5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`
  );

  const xrefStart = byteLen;
  pushStr(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`
  );

  const total = new Uint8Array(byteLen);
  let pos = 0;
  for (let i = 0; i < chunks.length; i++) {
    total.set(chunks[i], pos);
    pos += chunks[i].length;
  }
  return total;
}

// ============================================================================
// 4. PROXIMITY MACOS LIQUID SPRING DOCK (4-EDGE POSITIONING) & BESPOKE ICONS
// ============================================================================

const DockSpringContext = createContext(null);

function MacDock({ children, isDark, uiDropShadow, position = 'top' }) {
  const containerRef = useRef(null);
  const itemsMapRef = useRef(new Map());
  const pointerRef = useRef({ x: -9999, y: -9999, active: false });
  const rafRef = useRef(null);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [fitScale, setFitScale] = useState(1);

  const isVertical = position === 'left' || position === 'right';

  useEffect(() => {
    const checkEnv = () => {
      const coarse =
        typeof window !== 'undefined' &&
        window.matchMedia('(pointer: coarse)').matches;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      setIsTouchDevice(coarse);

      if (isVertical) {
        const targetHeight = 585;
        const fit = Math.max(0.45, Math.min(1, (vh - 36) / targetHeight));
        setFitScale(fit);
      } else {
        const targetWidth = 1120;
        const fit = Math.max(0.42, Math.min(1, (vw - 36) / targetWidth));
        setFitScale(fit);
      }
    };
    checkEnv();
    window.addEventListener('resize', checkEnv);
    return () => window.removeEventListener('resize', checkEnv);
  }, [isVertical]);

  const registerItem = useCallback((id, el, baseWidth, baseHeight) => {
    if (!el) {
      itemsMapRef.current.delete(id);
      return;
    }
    const existing = itemsMapRef.current.get(id);
    itemsMapRef.current.set(id, {
      el,
      baseW: baseWidth,
      baseH: baseHeight,
      scale: existing ? existing.scale : 1,
      vel: existing ? existing.vel : 0,
    });
  }, []);

  useEffect(() => {
    const baseMarginX = isVertical ? 0 : Math.max(0.5, 2 * fitScale);

    if (isTouchDevice) {
      itemsMapRef.current.forEach((item) => {
        item.scale = 1;
        item.vel = 0;
        item.el.style.width = `${item.baseW}px`;
        item.el.style.height = `${item.baseH}px`;
        item.el.style.transform = '';
        item.el.style.zIndex = '';
        item.el.style.marginLeft = `${baseMarginX}px`;
        item.el.style.marginRight = `${baseMarginX}px`;
        item.el.style.marginTop = '0px';
        item.el.style.marginBottom = '0px';
      });
      return;
    }

    const STIFFNESS = 350;
    const DAMPING = 28;
    const MASS = 0.5;
    const RADIUS_MAIN = 150 * Math.max(0.75, fitScale);
    const PROXIMITY_CROSS = isVertical ? 160 : 125;
    const MAX_SCALE = isVertical ? 1.8 : fitScale < 0.85 ? 1.75 : 2.15;

    let lastTime = performance.now();

    const step = (now) => {
      rafRef.current = requestAnimationFrame(step);
      const dt = Math.min(0.032, (now - lastTime) / 1000);
      lastTime = now;

      const { x: px, y: py, active } = pointerRef.current;
      let crossDist = 9999;
      if (active) {
        if (position === 'top') crossDist = py;
        else if (position === 'bottom') crossDist = window.innerHeight - py;
        else if (position === 'left') crossDist = px;
        else if (position === 'right') crossDist = window.innerWidth - px;
      }

      const crossFactor =
        active && crossDist >= 0 && crossDist <= PROXIMITY_CROSS
          ? Math.cos(
              ((Math.max(0, crossDist - 24) / (PROXIMITY_CROSS - 24)) *
                Math.PI) /
                2
            )
          : 0;
      const clampedCross = Math.max(0, Math.min(1, crossFactor));

      itemsMapRef.current.forEach((item) => {
        let targetScale = 1;
        if (clampedCross > 0.005) {
          const rect = item.el.getBoundingClientRect();
          const cx = rect.left + rect.width * 0.5;
          const cy = rect.top + rect.height * 0.5;
          const distMain = isVertical
            ? Math.hypot(px - cx, py - cy)
            : Math.abs(px - cx);
          if (distMain < RADIUS_MAIN) {
            const bell = 0.5 * (1 + Math.cos((distMain / RADIUS_MAIN) * Math.PI));
            targetScale = 1 + (MAX_SCALE - 1) * bell * clampedCross;
          }
        }

        const force = -STIFFNESS * (item.scale - targetScale);
        const dampingForce = -DAMPING * item.vel;
        const accel = (force + dampingForce) / MASS;
        item.vel += accel * dt;
        item.scale += item.vel * dt;

        if (
          Math.abs(item.scale - targetScale) < 0.001 &&
          Math.abs(item.vel) < 0.001
        ) {
          item.scale = targetScale;
          item.vel = 0;
        }

        const s = Math.max(1, item.scale);
        if (isVertical) {
          item.el.style.width = `${item.baseW}px`;
          item.el.style.height = `${item.baseH}px`;
          item.el.style.marginLeft = '0px';
          item.el.style.marginRight = '0px';
          item.el.style.marginTop = '0px';
          item.el.style.marginBottom = '0px';
          item.el.style.transform = s > 1.002 ? `scale(${s.toFixed(3)})` : '';
          item.el.style.zIndex = s > 1.05 ? String(Math.round(s * 20)) : '';
        } else {
          item.el.style.transform = '';
          item.el.style.zIndex = '';
          item.el.style.width = `${(item.baseW * s).toFixed(2)}px`;
          item.el.style.height = `${(item.baseH * s).toFixed(2)}px`;
          const extraMargin = Number(((s - 1) * 4 * fitScale).toFixed(2));
          item.el.style.marginLeft = `${(baseMarginX + extraMargin).toFixed(2)}px`;
          item.el.style.marginRight = `${(baseMarginX + extraMargin).toFixed(2)}px`;
          item.el.style.marginTop = '0px';
          item.el.style.marginBottom = '0px';
        }
      });
    };

    const onPointerMove = (e) => {
      if (e.pointerType === 'touch') return;
      pointerRef.current = { x: e.clientX, y: e.clientY, active: true };
    };
    const onPointerLeave = () => {
      pointerRef.current.active = false;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', onPointerLeave);
    rafRef.current = requestAnimationFrame(step);

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', onPointerLeave);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isTouchDevice, position, isVertical, fitScale]);

  const outerPosClass =
    position === 'top'
      ? 'fixed top-2 left-0 right-0 z-30 flex justify-center pointer-events-none px-4'
      : position === 'bottom'
      ? 'fixed bottom-2 left-0 right-0 z-30 flex justify-center pointer-events-none px-4'
      : position === 'right'
      ? 'fixed right-2 top-0 bottom-0 z-30 flex items-center pointer-events-none py-4'
      : 'fixed left-2 top-0 bottom-0 z-30 flex items-center pointer-events-none py-4';

  const innerLayoutClass = isVertical
    ? 'pointer-events-auto grid grid-cols-2 gap-x-1.5 gap-y-1 py-1 px-1 justify-items-center items-center overflow-visible'
    : `pointer-events-auto flex flex-row flex-nowrap py-1 px-1 overflow-visible ${
        position === 'bottom' ? 'items-end' : 'items-start'
      }`;

  return (
    <DockSpringContext.Provider
      value={{
        registerItem,
        isTouchDevice,
        position,
        isVertical,
        fitScale,
      }}
    >
      <div ref={containerRef} className={outerPosClass}>
        <div className={innerLayoutClass} style={{ filter: uiDropShadow }}>
          {children}
        </div>
      </div>
    </DockSpringContext.Provider>
  );
}

function MacDockItem({
  id,
  onClick,
  active = false,
  disabled = false,
  label,
  shortcut,
  isDark,
  iconColor,
  accentDotColor,
  baseWidth = 26,
  baseHeight = 26,
  children,
}) {
  const dock = useContext(DockSpringContext);
  const btnRef = useRef(null);
  const [hovered, setHovered] = useState(false);

  const pos = dock?.position || 'top';
  const isVertical = dock?.isVertical || false;
  const scale = dock?.fitScale ?? 1;
  const w = isVertical
    ? Math.max(12, Math.round(Math.min(baseWidth, baseWidth > 28 ? 30 : 22) * scale))
    : Math.max(12, Math.round(baseWidth * scale));
  const h = isVertical
    ? Math.max(12, Math.round(Math.min(baseHeight, 22) * scale))
    : Math.max(12, Math.round(baseHeight * scale));
  const marginX = isVertical ? 0 : Math.max(0.5, 2 * scale);

  useEffect(() => {
    if (dock && btnRef.current) {
      dock.registerItem(id, btnRef.current, w, h);
    }
    return () => {
      if (dock) dock.registerItem(id, null, w, h);
    };
  }, [dock, id, w, h]);

  const resolvedColor =
    iconColor || (isDark ? 'rgba(255,255,255,0.88)' : 'rgba(15,23,42,0.85)');
  const dotColor = accentDotColor || resolvedColor;

  const transformOrigin =
    pos === 'top'
      ? 'top center'
      : pos === 'bottom'
      ? 'bottom center'
      : pos === 'right'
      ? 'right center'
      : 'left center';

  const dotPosClass =
    pos === 'top'
      ? '-bottom-1.5 left-1/2 -translate-x-1/2'
      : pos === 'bottom'
      ? '-top-1.5 left-1/2 -translate-x-1/2'
      : pos === 'right'
      ? '-left-1.5 top-1/2 -translate-y-1/2'
      : '-right-1.5 top-1/2 -translate-y-1/2';

  const tooltipPosClass =
    pos === 'top'
      ? 'top-full mt-2.5 left-1/2 -translate-x-1/2'
      : pos === 'bottom'
      ? 'bottom-full mb-2.5 left-1/2 -translate-x-1/2'
      : pos === 'right'
      ? 'right-full mr-2.5 top-1/2 -translate-y-1/2'
      : 'left-full ml-2.5 top-1/2 -translate-y-1/2';

  return (
    <button
      ref={btnRef}
      type="button"
      disabled={disabled}
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      aria-label={label}
      className={`relative shrink-0 flex items-center justify-center bg-transparent border-0 outline-none select-none ${
        disabled ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'
      }`}
      style={{
        width: `${w}px`,
        height: `${h}px`,
        marginLeft: `${marginX}px`,
        marginRight: `${marginX}px`,
        marginTop: '0px',
        marginBottom: '0px',
        color: resolvedColor,
        transformOrigin,
        filter:
          active || hovered
            ? `drop-shadow(0 0 6px ${resolvedColor}66)`
            : 'none',
      }}
    >
      <span className="w-[78%] h-[78%] flex items-center justify-center pointer-events-none">
        {children}
      </span>

      {active && (
        <span
          className={`absolute ${dotPosClass} w-1 h-1 rounded-full pointer-events-none`}
          style={{
            backgroundColor: dotColor,
            boxShadow: `0 0 6px ${dotColor}`,
          }}
        />
      )}

      {hovered && label && !dock?.isTouchDevice && (
        <span
          className={`pointer-events-none absolute ${tooltipPosClass} whitespace-nowrap px-2 py-0.5 rounded text-[11px] font-medium tracking-wide z-50 ${
            isDark
              ? 'bg-neutral-900/90 text-white'
              : 'bg-white/95 text-slate-900'
          }`}
          style={{
            boxShadow: isDark
              ? '0 4px 12px rgba(0,0,0,0.45)'
              : '0 4px 12px rgba(15,23,42,0.14)',
          }}
        >
          {label}
          {shortcut ? (
            <span className="ml-1.5 opacity-60 text-[10px]">{shortcut}</span>
          ) : null}
        </span>
      )}
    </button>
  );
}

const Icons = {
  select: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M5 3l14 9-6.5 1.5L9.5 20 5 3z" />
    </svg>
  ),
  hand: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M18 11V6a2 2 0 0 0-4 0v4" />
      <path d="M14 10V4a2 2 0 0 0-4 0v6" />
      <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
      <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
    </svg>
  ),
  draw: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
      <path d="M15 5l4 4" />
    </svg>
  ),
  highlighter: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M9 11l-6 6v3h9l3-3" />
      <path d="M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />
    </svg>
  ),
  eraser: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M7 21h13" />
      <path d="M19.5 10.5 13 4a2.12 2.12 0 0 0-3 0L3.5 10.5a2.12 2.12 0 0 0 0 3L9 19h5l5.5-5.5a2.12 2.12 0 0 0 0-3Z" />
      <path d="M7 11l6 6" />
    </svg>
  ),
  laser: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <circle cx="17" cy="7" r="2.2" fill="currentColor" />
      <path d="M4 20 15 9" />
      <path d="M17 2v1.5" />
      <path d="M22 7h-1.5" />
      <path d="M20.5 3.5l-1 1" />
      <path d="M20.5 10.5l-1-1" />
    </svg>
  ),
  text: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M5 6V4h14v2" />
      <path d="M12 4v16" />
      <path d="M9 20h6" />
    </svg>
  ),
  dashDraw: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" className="w-full h-full">
      <path d="M12 4.5c4.6-.4 7.8 3.2 7.5 7.5-.3 4.4-3.7 7.8-7.8 7.4-4.2-.4-7.4-3.6-7.2-7.6.2-4 3.4-7 7.5-7.3Z" strokeWidth="2.4" />
    </svg>
  ),
  dashDashed: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="3.8 3.5" className="w-full h-full">
      <circle cx="12" cy="12" r="7.5" />
    </svg>
  ),
  dashDotted: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeDasharray="0.2 3.8" className="w-full h-full">
      <circle cx="12" cy="12" r="7.5" />
    </svg>
  ),
  dashSolid: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="w-full h-full">
      <circle cx="12" cy="12" r="7.5" />
    </svg>
  ),
  fillNone: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" className="w-full h-full">
      <rect x="7" y="4.5" width="12" height="12" rx="1.8" opacity="0.55" />
      <rect x="4.5" y="7.5" width="12" height="12" rx="1.8" />
    </svg>
  ),
  fillSemi: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" className="w-full h-full">
      <rect x="7" y="4.5" width="12" height="12" rx="1.8" opacity="0.55" />
      <rect x="4.5" y="7.5" width="12" height="12" rx="1.8" fill="currentColor" fillOpacity="0.32" />
    </svg>
  ),
  fillSolid: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" className="w-full h-full">
      <rect x="7" y="4.5" width="12" height="12" rx="1.8" opacity="0.55" />
      <rect x="4.5" y="7.5" width="12" height="12" rx="1.8" fill="currentColor" fillOpacity="0.88" />
    </svg>
  ),
  fillPattern: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" className="w-full h-full">
      <rect x="7" y="4.5" width="12" height="12" rx="1.8" opacity="0.55" />
      <rect x="4.5" y="7.5" width="12" height="12" rx="1.8" />
      <path d="M5.5 14l6-6M7 18.5l8.5-8.5M11.5 18.5l4-4" strokeWidth="1.3" />
    </svg>
  ),
  undo: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M9 14L4 9l5-5" />
      <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
    </svg>
  ),
  redo: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M15 14l5-5-5-5" />
      <path d="M4 20v-7a4 4 0 0 1 4-4h12" />
    </svg>
  ),
  clear: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    </svg>
  ),
  zoomOut: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
      <path d="M8 11h6" />
    </svg>
  ),
  zoomIn: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
      <path d="M11 8v6M8 11h6" />
    </svg>
  ),
  zoomFit: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </svg>
  ),
  grid: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </svg>
  ),
  sun: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  ),
  moon: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  ),
  focus: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
  dockTop: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <rect x="3" y="3" width="18" height="18" rx="2.5" />
      <path d="M7 7h10" strokeWidth="2.6" />
    </svg>
  ),
  dockRight: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <rect x="3" y="3" width="18" height="18" rx="2.5" />
      <path d="M17 7v10" strokeWidth="2.6" />
    </svg>
  ),
  dockBottom: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <rect x="3" y="3" width="18" height="18" rx="2.5" />
      <path d="M7 17h10" strokeWidth="2.6" />
    </svg>
  ),
  dockLeft: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <rect x="3" y="3" width="18" height="18" rx="2.5" />
      <path d="M7 7v10" strokeWidth="2.6" />
    </svg>
  ),
  importMedia: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  ),
  newFile: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M12 11v6M9 14h6" />
    </svg>
  ),
  open: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
    </svg>
  ),
  save: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
      <path d="M17 21v-8H7v8" />
      <path d="M7 3v5h8" />
    </svg>
  ),
  exportPng: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <rect x="3" y="3" width="18" height="18" rx="2.5" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <path d="M21 15l-5-5L5 21" />
    </svg>
  ),
  exportPdf: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M8 15h8M8 18h5" />
    </svg>
  ),
};

// ============================================================================
// 5. MAIN WHITEBOARD APPLICATION (SrkNotes V3)
// ============================================================================

export default function App() {
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const mediaInputRef = useRef(null);
  const fileHandleRef = useRef(null);
  const tauriFilePathRef = useRef(null);

  // Core UI State
  const [theme, setTheme] = useState('dark-1');
  const [tool, setTool] = useState('draw');
  const [toolColors, setToolColors] = useState({
    draw: 'ink',
    highlighter: 'yellow',
    laser: 'red',
  });
  const [strokeSize, setStrokeSize] = useState(4);
  const [dashStyle, setDashStyle] = useState('solid');
  const [fillMode, setFillMode] = useState('none');
  const [gridMode, setGridMode] = useState('dots');
  const [dockPosition, setDockPosition] = useState('top');
  const [focusMode, setFocusMode] = useState(false);
  const [isHidingTransformUI, setIsHidingTransformUI] = useState(false);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [toast, setToast] = useState(null);
  const [showStartModal, setShowStartModal] = useState(true);
  const [showNewBoardPrompt, setShowNewBoardPrompt] = useState(false);
  const [recentFiles, setRecentFiles] = useState([]);
  const [editingText, setEditingText] = useState(null);
  const editingTextRef = useRef(null);
  const textAreaRef = useRef(null);
  const currentBoardIdRef = useRef(makeId());
  const currentBoardNameRef = useRef('Untitled');
  const showStartModalRef = useRef(true);
  const showNewBoardPromptRef = useRef(false);
  const isDirtyRef = useRef(false);
  const isAutoSavingRef = useRef(false);
  const shapeOriginRef = useRef(null);
  const prevToolBeforeOneShotRef = useRef('draw');

  const activeColorKey =
    tool === 'highlighter'
      ? 'highlighter'
      : tool === 'laser'
      ? 'laser'
      : 'draw';
  const colorId = toolColors[activeColorKey] || 'ink';

  // Engine Mutable Refs (for 60 FPS rendering with zero React overhead)
  const cameraRef = useRef({ x: 0, y: 0, zoom: 1 });
  const strokesRef = useRef([]);
  const activeStrokeRef = useRef(null);
  const selectedIdsRef = useRef(new Set());
  const marqueeRef = useRef(null);
  const clipboardRef = useRef([]);
  const pivotRef = useRef(null);
  const transformStateRef = useRef(null);
  const dragOriginalStrokesRef = useRef(null);

  const historyRef = useRef({ past: [], future: [] });
  const eraserTrailRef = useRef([]);
  const erasedThisDragRef = useRef(false);
  const preEraseSnapshotRef = useRef(null);
  const ctrlTempEraserRef = useRef(false);

  // Laser Refs
  const laserStrokesRef = useRef([]);
  const activeLaserRef = useRef(null);
  const laserLastActivityRef = useRef(0);
  const laserHoverTrailRef = useRef([]);

  // Hold-to-Shape Recognition Ref
  const holdTimerRef = useRef(null);
  const holdAnchorRef = useRef(null);

  // Panning & Multi-Touch Pinch Refs
  const isPanningRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0, camX: 0, camY: 0 });
  const activePointersRef = useRef(new Map());
  const pinchStateRef = useRef(null);

  // Image Cache & Render Flag
  const imageCacheRef = useRef(new Map());
  const needsRenderRef = useRef(true);
  const toastTimerRef = useRef(null);

  const stateRef = useRef({
    theme,
    tool,
    colorId,
    toolColors,
    strokeSize,
    dashStyle,
    fillMode,
    gridMode,
    dockPosition,
    isSpacePressed,
    focusMode,
    editingTextId: null,
  });

  useEffect(() => {
    editingTextRef.current = editingText;
    showStartModalRef.current = showStartModal;
    showNewBoardPromptRef.current = showNewBoardPrompt;
    stateRef.current = {
      theme,
      tool,
      colorId,
      toolColors,
      strokeSize,
      dashStyle,
      fillMode,
      gridMode,
      dockPosition,
      isSpacePressed,
      focusMode,
      editingTextId: editingText && !editingText.isNew ? editingText.id : null,
    };
    needsRenderRef.current = true;
  }, [
    theme,
    tool,
    colorId,
    toolColors,
    strokeSize,
    dashStyle,
    fillMode,
    gridMode,
    dockPosition,
    isSpacePressed,
    focusMode,
    editingText,
    showStartModal,
    showNewBoardPrompt,
  ]);

  // Set app title & rectangular app icon (favicon)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = 'SrkNotes V3';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 44"><rect x="2" y="2" width="60" height="40" rx="4" fill="#161616" stroke="#38BDF8" stroke-width="4"/><path d="M14 28 L26 16 L36 25 L50 13" fill="none" stroke="#ffc034" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    const href = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
    let link = document.querySelector("link[rel~='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.type = 'image/svg+xml';
    link.href = href;
  }, []);

  const showToast = useCallback((msg) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 1700);
  }, []);

  const syncFlags = useCallback(() => {
    setCanUndo(historyRef.current.past.length > 0);
    setCanRedo(historyRef.current.future.length > 0);
    setZoomPercent(Math.round(cameraRef.current.zoom * 100));
  }, []);

  const ensureImageLoaded = useCallback((item) => {
    if (item.type !== 'image' || !item.src) return;
    if (imageCacheRef.current.has(item.id)) return;
    const img = new Image();
    img.onload = () => {
      needsRenderRef.current = true;
    };
    img.src = item.src;
    imageCacheRef.current.set(item.id, img);
  }, []);

  // Only save lightweight UI preferences (never duplicate board strokes in browser cache)
  const saveToStorage = useCallback(() => {
    try {
      const prefs = {
        theme: stateRef.current.theme,
        gridMode: stateRef.current.gridMode,
        dockPosition: stateRef.current.dockPosition,
      };
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore
    }
  }, []);

  // Register an actual local-drive file reference in Recent Files (zero data duplication)
  const registerRecentFile = useCallback(
    async ({ name, filePath = null, handle = null }) => {
      if (!filePath && !handle) return;
      const refId = filePath
        ? `path:${filePath}`
        : `handle:${name}_${Date.now().toString(36)}`;
      currentBoardNameRef.current = name || getFileNameFromPath(filePath);

      if (handle) {
        await idbPutHandle(refId, handle);
      }

      const entry = {
        id: refId,
        name: currentBoardNameRef.current,
        filePath: filePath || null,
        hasHandle: Boolean(handle),
        updatedAt: Date.now(),
      };

      const existing = loadRecentFilesList().filter((item) => {
        if (filePath && item.filePath === filePath) return false;
        if (handle && !filePath && item.name === entry.name && item.hasHandle)
          return false;
        return item.id !== entry.id;
      });
      const saved = saveRecentFilesList([entry, ...existing]);
      setRecentFiles(saved);
    },
    []
  );

  const removeRecentFile = useCallback(async (entryId) => {
    const next = loadRecentFilesList().filter((item) => item.id !== entryId);
    const saved = saveRecentFilesList(next);
    setRecentFiles(saved);
    await idbDeleteHandle(entryId);
  }, []);

  // Verify recent files still exist on local drive (automatically removes deleted files)
  const refreshRecentFiles = useCallback(async () => {
    const list = loadRecentFilesList();
    const tauri = getTauriApi();
    if (!tauri?.fs?.exists) {
      setRecentFiles(list);
      return;
    }
    const valid = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item.filePath) continue;
      try {
        const exists = await tauri.fs.exists(item.filePath);
        if (exists) valid.push(item);
      } catch {
        // Skip unreadable/deleted file
      }
    }
    const saved = saveRecentFilesList(valid);
    setRecentFiles(saved);
  }, []);

  const commitStrokes = useCallback(
    (nextStrokes) => {
      historyRef.current.past.push(strokesRef.current);
      if (historyRef.current.past.length > 100) historyRef.current.past.shift();
      historyRef.current.future = [];
      strokesRef.current = nextStrokes;
      isDirtyRef.current = true;
      needsRenderRef.current = true;
      syncFlags();
    },
    [syncFlags]
  );

  // Load lightweight UI preferences & verified recent file references on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.theme && CANVAS_THEMES[parsed.theme]) {
          setTheme(parsed.theme);
        }
        if (['none', 'dots', 'lines'].includes(parsed.gridMode)) {
          setGridMode(parsed.gridMode);
        }
        if (DOCK_POSITIONS.includes(parsed.dockPosition)) {
          setDockPosition(parsed.dockPosition);
        }
      }
    } catch {
      // Fallback to defaults
    }
    refreshRecentFiles();
    syncFlags();
    needsRenderRef.current = true;
  }, [refreshRecentFiles, syncFlags]);

  const resetCanvasState = useCallback(() => {
    currentBoardIdRef.current = makeId();
    currentBoardNameRef.current = 'Untitled';
    fileHandleRef.current = null;
    tauriFilePathRef.current = null;
    strokesRef.current = [];
    historyRef.current = { past: [], future: [] };
    selectedIdsRef.current.clear();
    pivotRef.current = null;
    isDirtyRef.current = false;
    cameraRef.current = { x: 0, y: 0, zoom: 1 };
    syncFlags();
    needsRenderRef.current = true;
  }, [syncFlags]);

  const handleCreateNewBoard = useCallback(() => {
    const wasOnBoard = !showStartModalRef.current;
    resetCanvasState();
    setShowStartModal(false);
    setShowNewBoardPrompt(false);
    if (wasOnBoard) {
      showToast('New Board');
    }
  }, [resetCanvasState, showToast]);

  // Reset board and return to the initial Start / Recent Files 3x3 screen
  const handleResetToStartScreen = useCallback(() => {
    resetCanvasState();
    setShowNewBoardPrompt(false);
    refreshRecentFiles();
    setShowStartModal(true);
  }, [refreshRecentFiles, resetCanvasState]);

  const handleRequestNewBoard = useCallback(() => {
    if (strokesRef.current.length > 0) {
      setShowNewBoardPrompt(true);
    } else {
      handleResetToStartScreen();
    }
  }, [handleResetToStartScreen]);

  const loadParsedBoard = useCallback(
    (parsed, displayName) => {
      if (parsed.theme && CANVAS_THEMES[parsed.theme]) setTheme(parsed.theme);
      if (parsed.gridMode) setGridMode(parsed.gridMode);
      if (DOCK_POSITIONS.includes(parsed.dockPosition)) {
        setDockPosition(parsed.dockPosition);
      }
      cameraRef.current =
        parsed.camera && typeof parsed.camera.zoom === 'number'
          ? { ...parsed.camera }
          : { x: 0, y: 0, zoom: 1 };
      const loaded = Array.isArray(parsed.strokes)
        ? parsed.strokes.map((s) => {
            const item = { ...s, bounds: computeBounds(s) };
            ensureImageLoaded(item);
            return item;
          })
        : [];
      strokesRef.current = loaded;
      historyRef.current = { past: [], future: [] };
      selectedIdsRef.current.clear();
      pivotRef.current = null;
      currentBoardIdRef.current = makeId();
      currentBoardNameRef.current = displayName || 'Untitled';
      isDirtyRef.current = false;
      setShowStartModal(false);
      syncFlags();
      needsRenderRef.current = true;
      showToast(`Opened: ${currentBoardNameRef.current}`);
    },
    [ensureImageLoaded, showToast, syncFlags]
  );

  // Open a recent file directly from its real local drive location (no cached copy)
  const handleOpenRecentBoard = useCallback(
    async (entry) => {
      if (!entry) return;
      const tauri = getTauriApi();

      // 1. Desktop (Tauri): read directly from local drive path
      if (entry.filePath && tauri?.fs?.readTextFile) {
        try {
          if (tauri.fs.exists) {
            const exists = await tauri.fs.exists(entry.filePath);
            if (!exists) {
              await removeRecentFile(entry.id);
              showToast('File deleted from drive (removed from Recent)');
              return;
            }
          }
          const text = await tauri.fs.readTextFile(entry.filePath);
          const parsed = JSON.parse(text);
          tauriFilePathRef.current = entry.filePath;
          fileHandleRef.current = null;
          loadParsedBoard(parsed, getFileNameFromPath(entry.filePath));
          await registerRecentFile({
            name: getFileNameFromPath(entry.filePath),
            filePath: entry.filePath,
          });
          return;
        } catch {
          await removeRecentFile(entry.id);
          showToast('File no longer exists on drive');
          return;
        }
      }

      // 2. Browser: read directly via saved FileSystemFileHandle
      if (entry.hasHandle) {
        try {
          const handle = await idbGetHandle(entry.id);
          if (!handle) {
            await removeRecentFile(entry.id);
            showToast('File reference expired');
            return;
          }
          if (handle.queryPermission && handle.requestPermission) {
            const perm = await handle.queryPermission({ mode: 'readwrite' });
            if (perm !== 'granted') {
              const req = await handle.requestPermission({ mode: 'readwrite' });
              if (req !== 'granted') {
                showToast('Permission denied to open file');
                return;
              }
            }
          }
          const file = await handle.getFile();
          const text = await file.text();
          const parsed = JSON.parse(text);
          fileHandleRef.current = handle;
          tauriFilePathRef.current = null;
          loadParsedBoard(parsed, handle.name);
          await registerRecentFile({ name: handle.name, handle });
          return;
        } catch {
          await removeRecentFile(entry.id);
          showToast('File deleted or moved on drive');
          return;
        }
      }

      await removeRecentFile(entry.id);
      showToast('File not found on drive');
    },
    [loadParsedBoard, registerRecentFile, removeRecentFile, showToast]
  );

  useEffect(() => {
    saveToStorage();
  }, [theme, gridMode, dockPosition, saveToStorage]);

  // --------------------------------------------------------------------------
  // Coordinate Helpers
  // --------------------------------------------------------------------------
  const screenToWorld = useCallback((sx, sy) => {
    const cam = cameraRef.current;
    return {
      x: (sx - cam.x) / cam.zoom,
      y: (sy - cam.y) / cam.zoom,
    };
  }, []);

  // --------------------------------------------------------------------------
  // Batch Style Updates for Selected Items
  // --------------------------------------------------------------------------
  const applyStyleToSelected = useCallback(
    (patch) => {
      if (selectedIdsRef.current.size === 0) return;
      let changed = false;
      const updated = strokesRef.current.map((s) => {
        if (!selectedIdsRef.current.has(s.id) || s.type === 'image') return s;
        if (s.type === 'text') {
          const textPatch = {};
          if (patch.colorId !== undefined) textPatch.colorId = patch.colorId;
          if (patch.size !== undefined) {
            textPatch.fontSize = strokeSizeToFontSize(patch.size);
          }
          if (Object.keys(textPatch).length === 0) return s;
          changed = true;
          const next = { ...s, ...textPatch };
          next.bounds = computeBounds(next);
          return next;
        }
        changed = true;
        const next = { ...s, ...patch };
        next.bounds = computeBounds(next);
        return next;
      });
      if (changed) {
        commitStrokes(updated);
      }
    },
    [commitStrokes]
  );

  const commitEditingText = useCallback(
    (draft) => {
      if (!draft) return;
      const trimmed = draft.text.replace(/\s+$/g, '');
      if (!trimmed) {
        if (!draft.isNew) {
          commitStrokes(strokesRef.current.filter((s) => s.id !== draft.id));
        }
        setEditingText(null);
        return;
      }
      if (draft.isNew) {
        const newItem = {
          id: draft.id,
          type: 'text',
          text: trimmed,
          x: draft.x,
          y: draft.y,
          fontSize: draft.fontSize,
          colorId: draft.colorId,
          rotation: 0,
        };
        newItem.bounds = computeBounds(newItem);
        commitStrokes([...strokesRef.current, newItem]);
      } else {
        const updated = strokesRef.current.map((s) => {
          if (s.id !== draft.id) return s;
          const next = { ...s, text: trimmed };
          next.bounds = computeBounds(next);
          return next;
        });
        commitStrokes(updated);
      }
      setEditingText(null);
      needsRenderRef.current = true;
    },
    [commitStrokes]
  );

  useEffect(() => {
    if (editingText && textAreaRef.current) {
      const el = textAreaRef.current;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
      const raf = requestAnimationFrame(() => {
        if (textAreaRef.current) {
          textAreaRef.current.focus();
        }
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [editingText?.id]);

  const handleSelectColor = useCallback(
    (newColorId) => {
      const curTool = stateRef.current.tool;
      const key =
        curTool === 'highlighter'
          ? 'highlighter'
          : curTool === 'laser'
          ? 'laser'
          : 'draw';
      setToolColors((prev) => ({ ...prev, [key]: newColorId }));
      if (selectedIdsRef.current.size > 0) {
        applyStyleToSelected({ colorId: newColorId });
      }
    },
    [applyStyleToSelected]
  );

  const handleSelectSize = useCallback(
    (newSize) => {
      setStrokeSize(newSize);
      if (selectedIdsRef.current.size > 0) {
        applyStyleToSelected({ size: newSize });
      }
    },
    [applyStyleToSelected]
  );

  const handleCycleDash = useCallback(() => {
    const idx = DASH_STYLES.findIndex(
      (d) => d.id === stateRef.current.dashStyle
    );
    const next = DASH_STYLES[(idx + 1) % DASH_STYLES.length].id;
    setDashStyle(next);
    if (selectedIdsRef.current.size > 0) {
      applyStyleToSelected({ dash: next });
    }
  }, [applyStyleToSelected]);

  const handleCycleFill = useCallback(() => {
    const idx = FILL_MODES.findIndex((f) => f.id === stateRef.current.fillMode);
    const next = FILL_MODES[(idx + 1) % FILL_MODES.length].id;
    setFillMode(next);
    if (selectedIdsRef.current.size > 0) {
      applyStyleToSelected({ fill: next });
    }
  }, [applyStyleToSelected]);

  const handleCycleDockPosition = useCallback(() => {
    const idx = DOCK_POSITIONS.indexOf(stateRef.current.dockPosition);
    const next = DOCK_POSITIONS[(idx + 1) % DOCK_POSITIONS.length];
    setDockPosition(next);
    showToast(`Dock: ${next.charAt(0).toUpperCase() + next.slice(1)}`);
  }, [showToast]);

  const handleCycleTheme = useCallback(() => {
    const idx = THEME_ORDER.indexOf(stateRef.current.theme);
    const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    setTheme(next);
    showToast(`Theme: ${CANVAS_THEMES[next].label}`);
  }, [showToast]);

  // --------------------------------------------------------------------------
  // History, Zoom & Selection Actions
  // --------------------------------------------------------------------------
  const handleUndo = useCallback(() => {
    if (historyRef.current.past.length === 0) return;
    const prev = historyRef.current.past.pop();
    historyRef.current.future.push(strokesRef.current);
    strokesRef.current = prev;
    strokesRef.current.forEach(ensureImageLoaded);
    selectedIdsRef.current.clear();
    pivotRef.current = null;
    isDirtyRef.current = true;
    needsRenderRef.current = true;
    syncFlags();
  }, [ensureImageLoaded, syncFlags]);

  const handleRedo = useCallback(() => {
    if (historyRef.current.future.length === 0) return;
    const next = historyRef.current.future.pop();
    historyRef.current.past.push(strokesRef.current);
    strokesRef.current = next;
    strokesRef.current.forEach(ensureImageLoaded);
    selectedIdsRef.current.clear();
    pivotRef.current = null;
    isDirtyRef.current = true;
    needsRenderRef.current = true;
    syncFlags();
  }, [ensureImageLoaded, syncFlags]);

  const handleClearCanvas = useCallback(() => {
    if (strokesRef.current.length === 0) return;
    selectedIdsRef.current.clear();
    pivotRef.current = null;
    commitStrokes([]);
    showToast('Canvas Cleared');
  }, [commitStrokes, showToast]);

  const zoomAtPoint = useCallback(
    (factor, screenX, screenY) => {
      const cam = cameraRef.current;
      const newZoom = Math.max(0.1, Math.min(8, cam.zoom * factor));
      const worldX = (screenX - cam.x) / cam.zoom;
      const worldY = (screenY - cam.y) / cam.zoom;
      cam.x = screenX - worldX * newZoom;
      cam.y = screenY - worldY * newZoom;
      cam.zoom = newZoom;
      needsRenderRef.current = true;
      syncFlags();
    },
    [syncFlags]
  );

  const handleZoomIn = useCallback(() => {
    zoomAtPoint(1.2, window.innerWidth * 0.5, window.innerHeight * 0.5);
  }, [zoomAtPoint]);

  const handleZoomOut = useCallback(() => {
    zoomAtPoint(1 / 1.2, window.innerWidth * 0.5, window.innerHeight * 0.5);
  }, [zoomAtPoint]);

  const handleZoomReset = useCallback(() => {
    const cam = cameraRef.current;
    const cx = window.innerWidth * 0.5;
    const cy = window.innerHeight * 0.5;
    const wx = (cx - cam.x) / cam.zoom;
    const wy = (cy - cam.y) / cam.zoom;
    cam.zoom = 1;
    cam.x = cx - wx;
    cam.y = cy - wy;
    needsRenderRef.current = true;
    syncFlags();
  }, [syncFlags]);

  const handleZoomFit = useCallback(() => {
    const bounds = getCombinedBounds(strokesRef.current);
    if (!bounds) {
      cameraRef.current = { x: 0, y: 0, zoom: 1 };
      needsRenderRef.current = true;
      syncFlags();
      return;
    }
    const pad = 80;
    const bw = Math.max(10, bounds.maxX - bounds.minX);
    const bh = Math.max(10, bounds.maxY - bounds.minY);
    const vw = window.innerWidth - pad * 2;
    const vh = window.innerHeight - pad * 2;
    const zoom = Math.max(0.1, Math.min(3, Math.min(vw / bw, vh / bh)));
    const cx = (bounds.minX + bounds.maxX) * 0.5;
    const cy = (bounds.minY + bounds.maxY) * 0.5;
    cameraRef.current = {
      zoom,
      x: window.innerWidth * 0.5 - cx * zoom,
      y: window.innerHeight * 0.5 - cy * zoom,
    };
    needsRenderRef.current = true;
    syncFlags();
  }, [syncFlags]);

  const handleDeleteSelected = useCallback(() => {
    if (selectedIdsRef.current.size === 0) return;
    const next = strokesRef.current.filter(
      (s) => !selectedIdsRef.current.has(s.id)
    );
    selectedIdsRef.current.clear();
    pivotRef.current = null;
    commitStrokes(next);
  }, [commitStrokes]);

  // --------------------------------------------------------------------------
  // Image Placement & Unified Image / PDF Import
  // --------------------------------------------------------------------------
  const addImageToCanvas = useCallback(
    (dataUrl, naturalW, naturalH, offsetIndex = 0) => {
      const cam = cameraRef.current;
      const maxDim = Math.min(window.innerWidth, window.innerHeight) * 0.65;
      const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH, 1));
      const w = (naturalW * scale) / cam.zoom;
      const h = (naturalH * scale) / cam.zoom;
      const center = screenToWorld(
        window.innerWidth * 0.5,
        window.innerHeight * 0.5
      );
      const item = {
        id: makeId(),
        type: 'image',
        src: dataUrl,
        x: center.x - w * 0.5 + offsetIndex * (w * 0.08),
        y: center.y - h * 0.5 + offsetIndex * (h + 24 / cam.zoom),
        w,
        h,
        rotation: 0,
      };
      item.bounds = computeBounds(item);
      ensureImageLoaded(item);
      commitStrokes([...strokesRef.current, item]);
      selectedIdsRef.current = new Set([item.id]);
      pivotRef.current = null;
      setTool('select');
      needsRenderRef.current = true;
    },
    [commitStrokes, ensureImageLoaded, screenToWorld]
  );

  const importImageFile = useCallback(
    (file) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const dataUrl = ev.target?.result;
        if (typeof dataUrl !== 'string') return;
        const img = new Image();
        img.onload = () => {
          addImageToCanvas(dataUrl, img.naturalWidth, img.naturalHeight, 0);
          showToast('Image Added');
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    },
    [addImageToCanvas, showToast]
  );

  const importPdfFile = useCallback(
    async (file) => {
      try {
        showToast('Importing PDF...');
        if (!window.pdfjsLib) {
          await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src =
              'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
          });
          if (window.pdfjsLib) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc =
              'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
          }
        }
        const arrayBuf = await file.arrayBuffer();
        const pdf = await window.pdfjsLib.getDocument({ data: arrayBuf })
          .promise;
        const total = Math.min(pdf.numPages, 12);
        const newItems = [];
        const cam = cameraRef.current;
        const center = screenToWorld(
          window.innerWidth * 0.5,
          window.innerHeight * 0.5
        );
        let curY = center.y - 240 / cam.zoom;

        for (let p = 1; p <= total; p++) {
          const page = await pdf.getPage(p);
          const viewport = page.getViewport({ scale: 1.5 });
          const off = document.createElement('canvas');
          off.width = viewport.width;
          off.height = viewport.height;
          const offCtx = off.getContext('2d');
          await page.render({ canvasContext: offCtx, viewport }).promise;
          const dataUrl = off.toDataURL('image/jpeg', 0.88);
          const w = (viewport.width * 0.55) / cam.zoom;
          const h = (viewport.height * 0.55) / cam.zoom;
          const item = {
            id: makeId(),
            type: 'image',
            src: dataUrl,
            x: center.x - w * 0.5,
            y: curY,
            w,
            h,
            rotation: 0,
          };
          item.bounds = computeBounds(item);
          ensureImageLoaded(item);
          newItems.push(item);
          curY += h + 28 / cam.zoom;
        }
        if (newItems.length > 0) {
          commitStrokes([...strokesRef.current, ...newItems]);
          showToast(`Imported ${newItems.length} PDF page(s)`);
        }
      } catch {
        showToast('PDF import failed (check offline PDF.js)');
      }
    },
    [commitStrokes, ensureImageLoaded, screenToWorld, showToast]
  );

  const handleUnifiedMediaChange = useCallback(
    (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      files.forEach((f) => {
        if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
          importPdfFile(f);
        } else if (f.type.startsWith('image/')) {
          importImageFile(f);
        }
      });
    },
    [importImageFile, importPdfFile]
  );

  // --------------------------------------------------------------------------
  // File Save (Overwrite Ctrl+S), Open (Ctrl+O), Export PNG & Export PDF
  // --------------------------------------------------------------------------
  const buildBoardJson = useCallback(() => {
    return JSON.stringify(
      {
        version: 3,
        app: 'SrkNotes V3',
        savedAt: new Date().toISOString(),
        theme: stateRef.current.theme,
        gridMode: stateRef.current.gridMode,
        dockPosition: stateRef.current.dockPosition,
        camera: cameraRef.current,
        strokes: strokesRef.current,
      },
      null,
      2
    );
  }, []);

  const handleSaveBoard = useCallback(async () => {
    const json = buildBoardJson();
    const tauri = getTauriApi();

    // 1. Native Tauri Desktop Save (overwrites exact local drive file on Ctrl+S)
    if (tauri?.dialog?.save && tauri?.fs?.writeTextFile) {
      try {
        let targetPath = tauriFilePathRef.current;
        if (!targetPath) {
          const selected = await tauri.dialog.save({
            defaultPath: 'Untitled.srknotes',
            filters: [
              { name: 'SrkNotes V3 File', extensions: ['srknotes', 'json'] },
            ],
          });
          if (!selected) return false;
          targetPath = selected;
          tauriFilePathRef.current = targetPath;
        }
        await tauri.fs.writeTextFile(targetPath, json);
        isDirtyRef.current = false;
        const name = getFileNameFromPath(targetPath);
        await registerRecentFile({ name, filePath: targetPath });
        showToast(`Saved: ${name}`);
        return true;
      } catch {
        tauriFilePathRef.current = null;
        showToast('Save failed');
        return false;
      }
    }

    // 2. Browser File System Access API (overwrites exact local drive file)
    try {
      if (window.showSaveFilePicker) {
        if (!fileHandleRef.current) {
          fileHandleRef.current = await window.showSaveFilePicker({
            suggestedName: 'Untitled.srknotes',
            types: [
              {
                description: 'SrkNotes V3 File',
                accept: { 'application/json': ['.srknotes', '.json'] },
              },
            ],
          });
        }
        const writable = await fileHandleRef.current.createWritable();
        await writable.write(json);
        await writable.close();
        isDirtyRef.current = false;
        await registerRecentFile({
          name: fileHandleRef.current.name,
          handle: fileHandleRef.current,
        });
        showToast(`Saved: ${fileHandleRef.current.name}`);
        return true;
      }
    } catch (err) {
      if (err?.name === 'AbortError') return false;
      fileHandleRef.current = null;
    }

    // 3. Fallback Browser Download
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Untitled.srknotes';
    a.click();
    URL.revokeObjectURL(url);
    isDirtyRef.current = false;
    showToast('Board Downloaded');
    return true;
  }, [buildBoardJson, registerRecentFile, showToast]);

  // Silent 5-second background autosave directly to original local drive file
  useEffect(() => {
    const intervalId = setInterval(async () => {
      const tauri = getTauriApi();
      const hasTauriPath = Boolean(
        tauri?.fs?.writeTextFile && tauriFilePathRef.current
      );
      const hasBrowserHandle = !hasTauriPath && Boolean(fileHandleRef.current);
      if (
        (!hasTauriPath && !hasBrowserHandle) ||
        !isDirtyRef.current ||
        isAutoSavingRef.current ||
        activeStrokeRef.current ||
        activeLaserRef.current ||
        transformStateRef.current
      ) {
        return;
      }
      isAutoSavingRef.current = true;
      try {
        const json = buildBoardJson();
        if (hasTauriPath) {
          await tauri.fs.writeTextFile(tauriFilePathRef.current, json);
          isDirtyRef.current = false;
        } else if (hasBrowserHandle) {
          const writable = await fileHandleRef.current.createWritable();
          await writable.write(json);
          await writable.close();
          isDirtyRef.current = false;
        }
      } catch {
        // Silently ignore transient write/permission errors
      } finally {
        isAutoSavingRef.current = false;
      }
    }, 5000);
    return () => clearInterval(intervalId);
  }, [buildBoardJson]);

  // Prompt confirmation before closing the app/window when there are unsaved changes
  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (isDirtyRef.current && strokesRef.current.length > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const handleOpenBoardClick = useCallback(async () => {
    const tauri = getTauriApi();

    // 1. Native Tauri Desktop Open Dialog
    if (tauri?.dialog?.open && tauri?.fs?.readTextFile) {
      try {
        const selected = await tauri.dialog.open({
          multiple: false,
          directory: false,
          filters: [
            { name: 'SrkNotes V3 File', extensions: ['srknotes', 'json'] },
          ],
        });
        if (!selected || Array.isArray(selected)) return;
        const text = await tauri.fs.readTextFile(selected);
        const parsed = JSON.parse(text);
        tauriFilePathRef.current = selected;
        fileHandleRef.current = null;
        const name = getFileNameFromPath(selected);
        loadParsedBoard(parsed, name);
        await registerRecentFile({ name, filePath: selected });
      } catch {
        showToast('Could not open board file');
      }
      return;
    }

    // 2. Browser File System Access API
    try {
      if (window.showOpenFilePicker) {
        const [handle] = await window.showOpenFilePicker({
          types: [
            {
              description: 'SrkNotes V3 File',
              accept: { 'application/json': ['.srknotes', '.json'] },
            },
          ],
        });
        fileHandleRef.current = handle;
        tauriFilePathRef.current = null;
        const file = await handle.getFile();
        const text = await file.text();
        const parsed = JSON.parse(text);
        loadParsedBoard(parsed, handle.name);
        await registerRecentFile({ name: handle.name, handle });
        return;
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
    fileInputRef.current?.click();
  }, [loadParsedBoard, registerRecentFile, showToast]);

  const handleFallbackOpenFile = useCallback(
    (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const parsed = JSON.parse(String(ev.target?.result || '{}'));
          fileHandleRef.current = null;
          tauriFilePathRef.current = null;
          loadParsedBoard(parsed, file.name);
        } catch {
          showToast('Invalid board file');
        }
      };
      reader.readAsText(file);
    },
    [loadParsedBoard, showToast]
  );

  const renderExportCanvas = useCallback((format = 'png') => {
    const items = strokesRef.current;
    const bounds = getCombinedBounds(items);
    const pad = 48;
    const exportW = bounds
      ? Math.max(800, Math.ceil(bounds.maxX - bounds.minX + pad * 2))
      : window.innerWidth;
    const exportH = bounds
      ? Math.max(600, Math.ceil(bounds.maxY - bounds.minY + pad * 2))
      : window.innerHeight;

    const maxDim = 3200;
    const scale = Math.min(2, maxDim / Math.max(exportW, exportH));
    const off = document.createElement('canvas');
    off.width = Math.round(exportW * scale);
    off.height = Math.round(exportH * scale);
    const ctx = off.getContext('2d');

    const themeObj =
      CANVAS_THEMES[stateRef.current.theme] || CANVAS_THEMES['dark-1'];
    ctx.fillStyle = themeObj.bg;
    ctx.fillRect(0, 0, off.width, off.height);

    ctx.save();
    ctx.scale(scale, scale);
    if (bounds) {
      ctx.translate(-bounds.minX + pad, -bounds.minY + pad);
    }

    for (let i = 0; i < items.length; i++) {
      if (items[i].type === 'image') {
        drawStroke(ctx, items[i], stateRef.current.theme, imageCacheRef.current);
      }
    }
    for (let i = 0; i < items.length; i++) {
      if (items[i].type === 'highlighter') {
        drawStroke(ctx, items[i], stateRef.current.theme, imageCacheRef.current);
      }
    }
    for (let i = 0; i < items.length; i++) {
      if (items[i].type !== 'image' && items[i].type !== 'highlighter') {
        drawStroke(ctx, items[i], stateRef.current.theme, imageCacheRef.current);
      }
    }
    ctx.restore();
    return { canvas: off, format };
  }, []);

  const handleExportPng = useCallback(async () => {
    const { canvas } = renderExportCanvas('png');
    const url = canvas.toDataURL('image/png');
    const tauri = getTauriApi();

    if (tauri?.dialog?.save && tauri?.fs?.writeFile) {
      try {
        const targetPath = await tauri.dialog.save({
          defaultPath: `SrkNotes-${Date.now()}.png`,
          filters: [{ name: 'PNG Image', extensions: ['png'] }],
        });
        if (!targetPath) return;
        await tauri.fs.writeFile(targetPath, dataUrlToUint8Array(url));
        showToast(`Exported: ${getFileNameFromPath(targetPath)}`);
      } catch {
        showToast('PNG export failed');
      }
      return;
    }

    const a = document.createElement('a');
    a.href = url;
    a.download = `SrkNotes-${Date.now()}.png`;
    a.click();
    showToast('Exported PNG');
  }, [renderExportCanvas, showToast]);

  const handleExportPdf = useCallback(async () => {
    const { canvas } = renderExportCanvas('jpeg');
    const jpegUrl = canvas.toDataURL('image/jpeg', 0.92);
    const pdfBytes = buildPdfBytesFromJpeg(jpegUrl, canvas.width, canvas.height);
    const tauri = getTauriApi();

    if (tauri?.dialog?.save && tauri?.fs?.writeFile) {
      try {
        const targetPath = await tauri.dialog.save({
          defaultPath: `SrkNotes-${Date.now()}.pdf`,
          filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
        });
        if (!targetPath) return;
        await tauri.fs.writeFile(targetPath, pdfBytes);
        showToast(`Exported: ${getFileNameFromPath(targetPath)}`);
      } catch {
        showToast('PDF export failed');
      }
      return;
    }

    const pdfBlob = new Blob([pdfBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(pdfBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SrkNotes-${Date.now()}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported PDF');
  }, [renderExportCanvas, showToast]);

  // --------------------------------------------------------------------------
  // 60 FPS RENDERING ENGINE LOOP
  // --------------------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      needsRenderRef.current = true;
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', resize);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', resize);
    }

    let rafId = null;

    const renderFrame = () => {
      rafId = requestAnimationFrame(renderFrame);
      const now = performance.now();

      const hasEraserTrail = eraserTrailRef.current.length > 0;
      const hasLaserStrokes =
        laserStrokesRef.current.length > 0 || activeLaserRef.current !== null;
      const hasLaserHover = laserHoverTrailRef.current.length > 0;

      if (
        !needsRenderRef.current &&
        !hasEraserTrail &&
        !hasLaserStrokes &&
        !hasLaserHover
      ) {
        return;
      }
      needsRenderRef.current = false;

      const dpr = window.devicePixelRatio || 1;
      const width = window.innerWidth;
      const height = window.innerHeight;
      const cam = cameraRef.current;
      const curTheme = stateRef.current.theme;
      const themeObj = CANVAS_THEMES[curTheme] || CANVAS_THEMES['dark-1'];

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      ctx.fillStyle = themeObj.bg;
      ctx.fillRect(0, 0, width, height);
      drawGrid(ctx, cam, width, height, stateRef.current.gridMode, themeObj);

      const viewBounds = {
        minX: -cam.x / cam.zoom - 40,
        minY: -cam.y / cam.zoom - 40,
        maxX: (width - cam.x) / cam.zoom + 40,
        maxY: (height - cam.y) / cam.zoom + 40,
      };

      ctx.save();
      ctx.translate(cam.x, cam.y);
      ctx.scale(cam.zoom, cam.zoom);

      const strokes = strokesRef.current;
      const active = activeStrokeRef.current;
      const selectedSet = selectedIdsRef.current;

      for (let i = 0; i < strokes.length; i++) {
        const s = strokes[i];
        if (s.type !== 'image') continue;
        if (!boxesIntersect(s.bounds || computeBounds(s), viewBounds)) continue;
        drawStroke(ctx, s, curTheme, imageCacheRef.current);
      }

      for (let i = 0; i < strokes.length; i++) {
        const s = strokes[i];
        if (s.type !== 'highlighter') continue;
        if (!boxesIntersect(s.bounds || computeBounds(s), viewBounds)) continue;
        drawStroke(ctx, s, curTheme, imageCacheRef.current);
      }
      if (active && active.type === 'highlighter') {
        drawStroke(ctx, active, curTheme, imageCacheRef.current);
      }

      for (let i = 0; i < strokes.length; i++) {
        const s = strokes[i];
        if (s.type === 'highlighter' || s.type === 'image') continue;
        if (s.type === 'text' && s.id === stateRef.current.editingTextId) {
          continue;
        }
        if (!boxesIntersect(s.bounds || computeBounds(s), viewBounds)) continue;
        drawStroke(ctx, s, curTheme, imageCacheRef.current);
      }
      if (active && active.type !== 'highlighter') {
        drawStroke(ctx, active, curTheme, imageCacheRef.current);
      }

      const isActivelyTransforming =
        transformStateRef.current?.mode === 'scale' ||
        transformStateRef.current?.mode === 'rotate';
      if (selectedSet.size > 0 && !isActivelyTransforming) {
        const selectedStrokes = strokes.filter((s) => selectedSet.has(s.id));
        const sb = getCombinedBounds(selectedStrokes);
        if (sb) {
          const pad = 8 / cam.zoom;
          const x1 = sb.minX - pad;
          const y1 = sb.minY - pad;
          const x2 = sb.maxX + pad;
          const y2 = sb.maxY + pad;
          const cx = (x1 + x2) * 0.5;
          const cy = (y1 + y2) * 0.5;
          const rotY = y1 - 28 / cam.zoom;

          ctx.save();
          ctx.strokeStyle = themeObj.selectionStroke;
          ctx.fillStyle = themeObj.selectionFill;
          ctx.lineWidth = 1.4 / cam.zoom;
          ctx.setLineDash([5 / cam.zoom, 4 / cam.zoom]);
          ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
          ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
          ctx.setLineDash([]);

          ctx.beginPath();
          ctx.moveTo(cx, y1);
          ctx.lineTo(cx, rotY);
          ctx.stroke();

          const hr = 5 / cam.zoom;
          ctx.fillStyle = themeObj.bg;
          ctx.beginPath();
          ctx.arc(cx, rotY, hr * 1.15, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          const handles = [
            { x: x1, y: y1 },
            { x: cx, y: y1 },
            { x: x2, y: y1 },
            { x: x2, y: cy },
            { x: x2, y: y2 },
            { x: cx, y: y2 },
            { x: x1, y: y2 },
            { x: x1, y: cy },
          ];
          const hs = 7.5 / cam.zoom;
          ctx.fillStyle = themeObj.bg;
          for (let i = 0; i < handles.length; i++) {
            const h = handles[i];
            ctx.fillRect(h.x - hs * 0.5, h.y - hs * 0.5, hs, hs);
            ctx.strokeRect(h.x - hs * 0.5, h.y - hs * 0.5, hs, hs);
          }

          const px = pivotRef.current ? pivotRef.current.x : cx;
          const py = pivotRef.current ? pivotRef.current.y : cy;
          const pr = 6.5 / cam.zoom;
          ctx.strokeStyle = '#F59E0B';
          ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
          ctx.lineWidth = 1.6 / cam.zoom;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(px - pr * 1.5, py);
          ctx.lineTo(px + pr * 1.5, py);
          ctx.moveTo(px, py - pr * 1.5);
          ctx.lineTo(px, py + pr * 1.5);
          ctx.stroke();

          ctx.restore();
        }
      }

      if (marqueeRef.current) {
        const m = marqueeRef.current;
        const mx = Math.min(m.x1, m.x2);
        const my = Math.min(m.y1, m.y2);
        const mw = Math.abs(m.x2 - m.x1);
        const mh = Math.abs(m.y2 - m.y1);
        ctx.save();
        ctx.fillStyle = themeObj.selectionFill;
        ctx.strokeStyle = themeObj.selectionStroke;
        ctx.lineWidth = 1.2 / cam.zoom;
        ctx.setLineDash([4 / cam.zoom, 4 / cam.zoom]);
        ctx.fillRect(mx, my, mw, mh);
        ctx.strokeRect(mx, my, mw, mh);
        ctx.restore();
      }

      if (hasLaserStrokes) {
        const idleMs = activeLaserRef.current
          ? 0
          : now - laserLastActivityRef.current;
        const HOLD_MS = 2500;
        const FADE_MS = 450;
        if (idleMs > HOLD_MS + FADE_MS) {
          laserStrokesRef.current = [];
        } else {
          const alpha =
            idleMs <= HOLD_MS
              ? 1
              : Math.max(0, 1 - (idleMs - HOLD_MS) / FADE_MS);
          const allLaser = activeLaserRef.current
            ? [...laserStrokesRef.current, activeLaserRef.current]
            : laserStrokesRef.current;

          for (let i = 0; i < allLaser.length; i++) {
            const ls = allLaser[i];
            const pts = ls.points;
            if (!pts || pts.length < 2) continue;
            const hex = getAdaptiveColor(ls.colorId, curTheme);

            ctx.save();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.globalAlpha = alpha * 0.42;
            ctx.strokeStyle = hex;
            ctx.shadowColor = hex;
            ctx.shadowBlur = 14;
            ctx.lineWidth = 7 / cam.zoom;
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let k = 1; k < pts.length - 1; k++) {
              const mx = (pts[k].x + pts[k + 1].x) * 0.5;
              const my = (pts[k].y + pts[k + 1].y) * 0.5;
              ctx.quadraticCurveTo(pts[k].x, pts[k].y, mx, my);
            }
            ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
            ctx.stroke();

            ctx.shadowBlur = 0;
            ctx.globalAlpha = alpha * 0.96;
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 2.4 / cam.zoom;
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      ctx.restore();

      if (hasEraserTrail) {
        const trail = eraserTrailRef.current.filter((pt) => now - pt.t < 240);
        eraserTrailRef.current = trail;
        if (trail.length > 1) {
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          for (let i = 1; i < trail.length; i++) {
            const life = 1 - (now - trail[i].t) / 240;
            ctx.strokeStyle = themeObj.eraserTrail;
            ctx.globalAlpha = Math.max(0, life * 0.85);
            ctx.lineWidth = Math.max(1.5, life * 10);
            ctx.beginPath();
            ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
            ctx.lineTo(trail[i].x, trail[i].y);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      if (hasLaserHover) {
        const isLaserTrail =
          laserHoverTrailRef.current[laserHoverTrailRef.current.length - 1]
            ?.kind !== 'draw';
        const HOVER_LIFE = isLaserTrail ? 580 : 480;
        const hTrail = laserHoverTrailRef.current.filter(
          (pt) => now - pt.t < HOVER_LIFE
        );
        laserHoverTrailRef.current = hTrail;
        if (hTrail.length > 0) {
          const trailHex = isLaserTrail
            ? getAdaptiveColor(stateRef.current.toolColors.laser, curTheme)
            : getAdaptiveColor(stateRef.current.toolColors.draw, curTheme);
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          for (let i = 1; i < hTrail.length; i++) {
            const p0 = hTrail[i - 1];
            const p1 = hTrail[i];
            if (p0.kind !== p1.kind) continue;
            const life = Math.max(0, 1 - (now - p1.t) / HOVER_LIFE);
            const ease = life * life;
            if (isLaserTrail) {
              ctx.strokeStyle = trailHex;
              ctx.globalAlpha = ease * 0.65;
              ctx.lineWidth = Math.max(0.8, ease * 8.5);
              ctx.beginPath();
              ctx.moveTo(p0.x, p0.y);
              ctx.lineTo(p1.x, p1.y);
              ctx.stroke();

              if (life > 0.35) {
                ctx.strokeStyle = '#FFFFFF';
                ctx.globalAlpha = ease * 0.9;
                ctx.lineWidth = Math.max(0.5, ease * 2.6);
                ctx.beginPath();
                ctx.moveTo(p0.x, p0.y);
                ctx.lineTo(p1.x, p1.y);
                ctx.stroke();
              }
            } else {
              ctx.strokeStyle = trailHex;
              ctx.globalAlpha = ease * 0.18;
              ctx.lineWidth = Math.max(
                1.2,
                ease *
                  Math.min(
                    9,
                    Math.max(5.5, (stateRef.current.strokeSize || 4) * 1.3)
                  )
              );
              ctx.beginPath();
              ctx.moveTo(p0.x, p0.y);
              ctx.lineTo(p1.x, p1.y);
              ctx.stroke();
            }
          }

          const tip = hTrail[hTrail.length - 1];
          const tipLife = Math.max(0, 1 - (now - tip.t) / HOVER_LIFE);
          if (tipLife > 0.08) {
            if (isLaserTrail) {
              ctx.strokeStyle = trailHex;
              ctx.globalAlpha = tipLife * 0.85;
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.arc(tip.x, tip.y, 9.5, 0, Math.PI * 2);
              ctx.stroke();

              ctx.fillStyle = trailHex;
              ctx.shadowColor = trailHex;
              ctx.shadowBlur = 14;
              ctx.globalAlpha = tipLife;
              ctx.beginPath();
              ctx.arc(tip.x, tip.y, 4.4 * tipLife, 0, Math.PI * 2);
              ctx.fill();

              ctx.shadowBlur = 0;
              ctx.fillStyle = '#FFFFFF';
              ctx.beginPath();
              ctx.arc(tip.x, tip.y, 1.8 * tipLife, 0, Math.PI * 2);
              ctx.fill();
            } else {
              ctx.fillStyle = trailHex;
              ctx.globalAlpha = tipLife * 0.27;
              ctx.beginPath();
              ctx.arc(
                tip.x,
                tip.y,
                Math.max(2.6, (stateRef.current.strokeSize || 4) * 0.56),
                0,
                Math.PI * 2
              );
              ctx.fill();
            }
          }
          ctx.restore();
        }
      }

      ctx.restore();
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('orientationchange', resize);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', resize);
      }
    };
  }, []);

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const scheduleHoldRecognition = useCallback(
    (worldPt) => {
      clearHoldTimer();
      holdAnchorRef.current = { x: worldPt.x, y: worldPt.y };
      holdTimerRef.current = setTimeout(() => {
        const cur = activeStrokeRef.current;
        if (!cur || cur.type !== 'draw' || cur.snapped) return;
        const result = recognizeHeldShape(cur.points);
        if (result) {
          cur.points = result.points;
          cur.closed = Boolean(result.closed);
          cur.snapped = true;
          cur.bounds = computeBounds(cur);
          needsRenderRef.current = true;
          showToast(`Snapped: ${result.label}`);
        }
      }, 875);
    },
    [clearHoldTimer, showToast]
  );

  // --------------------------------------------------------------------------
  // Pointer, Wheel & Multi-Touch Pinch Handlers
  // --------------------------------------------------------------------------
  const handlePointerDown = useCallback(
    (e) => {
      if (e.button === 2) return;
      const canvas = canvasRef.current;
      if (!canvas) return;

      const { tool: curTool, isSpacePressed: spaceDown } = stateRef.current;

      if (editingTextRef.current) {
        e.preventDefault();
        commitEditingText(editingTextRef.current);
        if (curTool === 'text') return;
      }

      if (curTool === 'text' && e.button !== 1 && !spaceDown) {
        e.preventDefault();
        const worldPt = screenToWorld(e.clientX, e.clientY);
        const cam = cameraRef.current;
        const threshold = 10 / cam.zoom;
        let hitText = null;
        for (let i = strokesRef.current.length - 1; i >= 0; i--) {
          const item = strokesRef.current[i];
          if (
            item.type === 'text' &&
            isPointNearStroke(worldPt.x, worldPt.y, item, threshold)
          ) {
            hitText = item;
            break;
          }
        }
        if (hitText) {
          setEditingText({
            id: hitText.id,
            text: hitText.text,
            x: hitText.x,
            y: hitText.y,
            fontSize: hitText.fontSize || 24,
            colorId: hitText.colorId,
            isNew: false,
            openedAt: performance.now(),
          });
        } else {
          const fontSize = strokeSizeToFontSize(stateRef.current.strokeSize);
          setEditingText({
            id: makeId(),
            text: '',
            x: worldPt.x,
            y: worldPt.y - fontSize * 0.55,
            fontSize,
            colorId: stateRef.current.toolColors.draw,
            isNew: true,
            openedAt: performance.now(),
          });
        }
        return;
      }

      canvas.setPointerCapture(e.pointerId);

      if (e.pointerType === 'touch') {
        activePointersRef.current.set(e.pointerId, {
          x: e.clientX,
          y: e.clientY,
        });
        if (activePointersRef.current.size === 2) {
          clearHoldTimer();
          activeStrokeRef.current = null;
          activeLaserRef.current = null;
          marqueeRef.current = null;
          const pts = Array.from(activePointersRef.current.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          const midX = (pts[0].x + pts[1].x) * 0.5;
          const midY = (pts[0].y + pts[1].y) * 0.5;
          pinchStateRef.current = {
            startDist: Math.max(10, dist),
            startZoom: cameraRef.current.zoom,
            lastMidX: midX,
            lastMidY: midY,
          };
          return;
        }
      }

      if (e.button === 1 || spaceDown || curTool === 'hand') {
        isPanningRef.current = true;
        panStartRef.current = {
          x: e.clientX,
          y: e.clientY,
          camX: cameraRef.current.x,
          camY: cameraRef.current.y,
        };
        return;
      }

      const worldPt = screenToWorld(e.clientX, e.clientY);
      const cam = cameraRef.current;

      if (curTool === 'select') {
        if (selectedIdsRef.current.size > 0) {
          const selectedStrokes = strokesRef.current.filter((s) =>
            selectedIdsRef.current.has(s.id)
          );
          const sb = getCombinedBounds(selectedStrokes);
          if (sb) {
            const pad = 8 / cam.zoom;
            const x1 = sb.minX - pad;
            const y1 = sb.minY - pad;
            const x2 = sb.maxX + pad;
            const y2 = sb.maxY + pad;
            const cx = (x1 + x2) * 0.5;
            const cy = (y1 + y2) * 0.5;
            const rotY = y1 - 28 / cam.zoom;
            const handleHit = 12 / cam.zoom;

            const px = pivotRef.current ? pivotRef.current.x : cx;
            const py = pivotRef.current ? pivotRef.current.y : cy;
            if (Math.hypot(worldPt.x - px, worldPt.y - py) <= handleHit) {
              transformStateRef.current = { mode: 'pivot' };
              return;
            }

            if (Math.hypot(worldPt.x - cx, worldPt.y - rotY) <= handleHit) {
              if (!pivotRef.current) {
                pivotRef.current = { x: cx, y: cy };
              }
              transformStateRef.current = {
                mode: 'rotate',
                pivot: { x: px, y: py },
                startAngle: Math.atan2(worldPt.y - py, worldPt.x - px),
              };
              dragOriginalStrokesRef.current = strokesRef.current.map((s) =>
                selectedIdsRef.current.has(s.id)
                  ? JSON.parse(JSON.stringify(s))
                  : s
              );
              setIsHidingTransformUI(true);
              needsRenderRef.current = true;
              return;
            }

            const scaleHandles = [
              { name: 'tl', x: x1, y: y1 },
              { name: 't', x: cx, y: y1 },
              { name: 'tr', x: x2, y: y1 },
              { name: 'r', x: x2, y: cy },
              { name: 'br', x: x2, y: y2 },
              { name: 'b', x: cx, y: y2 },
              { name: 'bl', x: x1, y: y2 },
              { name: 'l', x: x1, y: cy },
            ];
            const hitScale = scaleHandles.find(
              (h) => Math.hypot(worldPt.x - h.x, worldPt.y - h.y) <= handleHit
            );
            if (hitScale) {
              transformStateRef.current = {
                mode: 'scale',
                handle: hitScale.name,
                origBox: { x1, y1, x2, y2 },
                origPivot: pivotRef.current ? { ...pivotRef.current } : null,
              };
              dragOriginalStrokesRef.current = strokesRef.current.map((s) =>
                selectedIdsRef.current.has(s.id)
                  ? JSON.parse(JSON.stringify(s))
                  : s
              );
              setIsHidingTransformUI(true);
              needsRenderRef.current = true;
              return;
            }
          }
        }

        const threshold = 10 / cam.zoom;
        let hitItem = null;
        for (let i = strokesRef.current.length - 1; i >= 0; i--) {
          if (isPointNearStroke(worldPt.x, worldPt.y, strokesRef.current[i], threshold)) {
            hitItem = strokesRef.current[i];
            break;
          }
        }

        if (hitItem) {
          if (hitItem.type === 'text' && e.detail >= 2) {
            e.preventDefault();
            try {
              canvas.releasePointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            selectedIdsRef.current.clear();
            pivotRef.current = null;
            setEditingText({
              id: hitItem.id,
              text: hitItem.text,
              x: hitItem.x,
              y: hitItem.y,
              fontSize: hitItem.fontSize || 24,
              colorId: hitItem.colorId,
              isNew: false,
              openedAt: performance.now(),
            });
            return;
          }
          if (e.shiftKey) {
            if (selectedIdsRef.current.has(hitItem.id)) {
              selectedIdsRef.current.delete(hitItem.id);
            } else {
              selectedIdsRef.current.add(hitItem.id);
            }
            pivotRef.current = null;
          } else if (!selectedIdsRef.current.has(hitItem.id)) {
            selectedIdsRef.current = new Set([hitItem.id]);
            pivotRef.current = null;
          }

          transformStateRef.current = {
            mode: 'move',
            startX: worldPt.x,
            startY: worldPt.y,
            origPivot: pivotRef.current ? { ...pivotRef.current } : null,
          };
          dragOriginalStrokesRef.current = strokesRef.current;
          needsRenderRef.current = true;
        } else {
          if (!e.shiftKey) {
            selectedIdsRef.current.clear();
            pivotRef.current = null;
          }
          marqueeRef.current = {
            x1: worldPt.x,
            y1: worldPt.y,
            x2: worldPt.x,
            y2: worldPt.y,
          };
          needsRenderRef.current = true;
        }
        return;
      }

      if (curTool === 'eraser') {
        erasedThisDragRef.current = false;
        preEraseSnapshotRef.current = strokesRef.current;
        eraserTrailRef.current.push({
          x: e.clientX,
          y: e.clientY,
          t: performance.now(),
        });
        const threshold = 12 / cam.zoom;
        const remaining = strokesRef.current.filter(
          (s) => !isPointNearStroke(worldPt.x, worldPt.y, s, threshold)
        );
        if (remaining.length !== strokesRef.current.length) {
          erasedThisDragRef.current = true;
          strokesRef.current = remaining;
          selectedIdsRef.current.clear();
          pivotRef.current = null;
          needsRenderRef.current = true;
        }
        return;
      }

      if (curTool === 'laser') {
        laserHoverTrailRef.current = [];
        laserLastActivityRef.current = performance.now();
        activeLaserRef.current = {
          id: makeId(),
          colorId: stateRef.current.toolColors.laser,
          points: [{ x: worldPt.x, y: worldPt.y }],
          createdAt: performance.now(),
        };
        needsRenderRef.current = true;
        return;
      }

      if (curTool === 'rect' || curTool === 'circle' || curTool === 'arrow') {
        selectedIdsRef.current.clear();
        pivotRef.current = null;
        shapeOriginRef.current = { x: worldPt.x, y: worldPt.y };
        const isClosedShape = curTool === 'rect' || curTool === 'circle';
        const newShape = {
          id: makeId(),
          type: 'draw',
          shapeMode: curTool,
          colorId: stateRef.current.toolColors.draw,
          size: stateRef.current.strokeSize,
          dash: stateRef.current.dashStyle,
          fill: isClosedShape ? stateRef.current.fillMode : 'none',
          closed: isClosedShape,
          snapped: true,
          points: buildShapePoints(curTool, worldPt, worldPt, e.shiftKey),
        };
        newShape.bounds = computeBounds(newShape);
        activeStrokeRef.current = newShape;
        needsRenderRef.current = true;
        return;
      }

      if (curTool === 'draw' || curTool === 'highlighter') {
        selectedIdsRef.current.clear();
        pivotRef.current = null;
        const pressure =
          e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.56;
        const newStroke = {
          id: makeId(),
          type: curTool,
          colorId:
            curTool === 'highlighter'
              ? stateRef.current.toolColors.highlighter
              : stateRef.current.toolColors.draw,
          size: stateRef.current.strokeSize,
          dash: curTool === 'draw' ? stateRef.current.dashStyle : 'solid',
          fill: curTool === 'draw' ? stateRef.current.fillMode : 'none',
          closed: false,
          snapped: false,
          points: [{ x: worldPt.x, y: worldPt.y, p: pressure }],
        };
        activeStrokeRef.current = newStroke;
        if (curTool === 'draw') {
          scheduleHoldRecognition(worldPt);
        }
        needsRenderRef.current = true;
      }
    },
    [clearHoldTimer, commitEditingText, scheduleHoldRecognition, screenToWorld]
  );

  const handlePointerMove = useCallback(
    (e) => {
      if (e.pointerType === 'touch' && activePointersRef.current.has(e.pointerId)) {
        activePointersRef.current.set(e.pointerId, {
          x: e.clientX,
          y: e.clientY,
        });
        if (activePointersRef.current.size === 2 && pinchStateRef.current) {
          const pts = Array.from(activePointersRef.current.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          const midX = (pts[0].x + pts[1].x) * 0.5;
          const midY = (pts[0].y + pts[1].y) * 0.5;
          const ps = pinchStateRef.current;

          const cam = cameraRef.current;
          const targetZoom = Math.max(
            0.1,
            Math.min(8, ps.startZoom * (dist / ps.startDist))
          );
          const wx = (ps.lastMidX - cam.x) / cam.zoom;
          const wy = (ps.lastMidY - cam.y) / cam.zoom;
          cam.zoom = targetZoom;
          cam.x = midX - wx * targetZoom;
          cam.y = midY - wy * targetZoom;
          ps.lastMidX = midX;
          ps.lastMidY = midY;
          needsRenderRef.current = true;
          syncFlags();
          return;
        }
      }

      if (isPanningRef.current) {
        const dx = e.clientX - panStartRef.current.x;
        const dy = e.clientY - panStartRef.current.y;
        cameraRef.current.x = panStartRef.current.camX + dx;
        cameraRef.current.y = panStartRef.current.camY + dy;
        needsRenderRef.current = true;
        return;
      }

      const worldPt = screenToWorld(e.clientX, e.clientY);

      if (transformStateRef.current) {
        const ts = transformStateRef.current;
        if (ts.mode === 'pivot') {
          pivotRef.current = { x: worldPt.x, y: worldPt.y };
          needsRenderRef.current = true;
          return;
        }

        if (ts.mode === 'rotate' && dragOriginalStrokesRef.current) {
          let delta =
            Math.atan2(worldPt.y - ts.pivot.y, worldPt.x - ts.pivot.x) -
            ts.startAngle;
          if (e.shiftKey) {
            const snap = (15 * Math.PI) / 180;
            delta = Math.round(delta / snap) * snap;
          }
          strokesRef.current = dragOriginalStrokesRef.current.map((s) =>
            selectedIdsRef.current.has(s.id)
              ? rotateItem(s, ts.pivot.x, ts.pivot.y, delta)
              : s
          );
          needsRenderRef.current = true;
          return;
        }

        if (ts.mode === 'scale' && dragOriginalStrokesRef.current) {
          const { x1, y1, x2, y2 } = ts.origBox;
          const bw = Math.max(8, x2 - x1);
          const bh = Math.max(8, y2 - y1);
          const h = ts.handle;

          let anchorX = (x1 + x2) * 0.5;
          let anchorY = (y1 + y2) * 0.5;
          let sx = 1;
          let sy = 1;

          if (h.includes('r')) {
            anchorX = x1;
            sx = Math.max(0.08, (worldPt.x - x1) / bw);
          } else if (h.includes('l')) {
            anchorX = x2;
            sx = Math.max(0.08, (x2 - worldPt.x) / bw);
          }

          if (h.includes('b')) {
            anchorY = y1;
            sy = Math.max(0.08, (worldPt.y - y1) / bh);
          } else if (h.includes('t')) {
            anchorY = y2;
            sy = Math.max(0.08, (y2 - worldPt.y) / bh);
          }

          if (e.shiftKey && h.length === 2) {
            const uniform = (sx + sy) * 0.5;
            sx = uniform;
            sy = uniform;
          }

          strokesRef.current = dragOriginalStrokesRef.current.map((s) =>
            selectedIdsRef.current.has(s.id)
              ? scaleItem(s, anchorX, anchorY, sx, sy)
              : s
          );
          if (ts.origPivot) {
            pivotRef.current = {
              x: anchorX + (ts.origPivot.x - anchorX) * sx,
              y: anchorY + (ts.origPivot.y - anchorY) * sy,
            };
          }
          needsRenderRef.current = true;
          return;
        }

        if (ts.mode === 'move' && dragOriginalStrokesRef.current) {
          const dx = worldPt.x - ts.startX;
          const dy = worldPt.y - ts.startY;
          strokesRef.current = dragOriginalStrokesRef.current.map((s) =>
            selectedIdsRef.current.has(s.id) ? translateItem(s, dx, dy) : s
          );
          if (ts.origPivot) {
            pivotRef.current = {
              x: ts.origPivot.x + dx,
              y: ts.origPivot.y + dy,
            };
          }
          needsRenderRef.current = true;
          return;
        }
      }

      if (marqueeRef.current) {
        marqueeRef.current.x2 = worldPt.x;
        marqueeRef.current.y2 = worldPt.y;
        const m = marqueeRef.current;
        const box = {
          minX: Math.min(m.x1, m.x2),
          minY: Math.min(m.y1, m.y2),
          maxX: Math.max(m.x1, m.x2),
          maxY: Math.max(m.y1, m.y2),
        };
        const nextSet = new Set();
        for (let i = 0; i < strokesRef.current.length; i++) {
          const s = strokesRef.current[i];
          if (boxesIntersect(s.bounds || computeBounds(s), box)) {
            nextSet.add(s.id);
          }
        }
        selectedIdsRef.current = nextSet;
        pivotRef.current = null;
        needsRenderRef.current = true;
        return;
      }

      if (
        stateRef.current.tool === 'eraser' &&
        preEraseSnapshotRef.current !== null
      ) {
        const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        const threshold = 12 / cameraRef.current.zoom;
        const now = performance.now();
        for (let k = 0; k < events.length; k++) {
          const ev = events[k];
          eraserTrailRef.current.push({ x: ev.clientX, y: ev.clientY, t: now });
          const wp = screenToWorld(ev.clientX, ev.clientY);
          const remaining = strokesRef.current.filter(
            (s) => !isPointNearStroke(wp.x, wp.y, s, threshold)
          );
          if (remaining.length !== strokesRef.current.length) {
            erasedThisDragRef.current = true;
            strokesRef.current = remaining;
            selectedIdsRef.current.clear();
            pivotRef.current = null;
          }
        }
        needsRenderRef.current = true;
        return;
      }

      if (activeLaserRef.current) {
        const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        const pts = activeLaserRef.current.points;
        for (let k = 0; k < events.length; k++) {
          const wp = screenToWorld(events[k].clientX, events[k].clientY);
          const last = pts[pts.length - 1];
          if (!last || Math.hypot(wp.x - last.x, wp.y - last.y) > 1.2) {
            pts.push({ x: wp.x, y: wp.y });
          }
        }
        laserLastActivityRef.current = performance.now();
        needsRenderRef.current = true;
        return;
      }

      if (
        (stateRef.current.tool === 'laser' ||
          stateRef.current.tool === 'draw') &&
        e.buttons === 0
      ) {
        const kind = stateRef.current.tool;
        const now = performance.now();
        const trail = laserHoverTrailRef.current;
        const last = trail[trail.length - 1];
        if (last && last.kind === kind) {
          const dist = Math.hypot(e.clientX - last.x, e.clientY - last.y);
          if (dist > 1.5) {
            const steps = Math.min(40, Math.max(1, Math.ceil(dist / 2.5)));
            for (let s = 1; s <= steps; s++) {
              const t = s / steps;
              trail.push({
                x: last.x + (e.clientX - last.x) * t,
                y: last.y + (e.clientY - last.y) * t,
                t: last.t + (now - last.t) * t,
                kind,
              });
            }
          }
        } else {
          laserHoverTrailRef.current = [
            { x: e.clientX, y: e.clientY, t: now, kind },
          ];
        }
        needsRenderRef.current = true;
        return;
      }

      if (activeStrokeRef.current) {
        const cur = activeStrokeRef.current;
        if (cur.shapeMode && shapeOriginRef.current) {
          cur.points = buildShapePoints(
            cur.shapeMode,
            shapeOriginRef.current,
            worldPt,
            e.shiftKey
          );
          cur.bounds = computeBounds(cur);
          needsRenderRef.current = true;
          return;
        }
        if (cur.snapped) return;
        const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        const pts = cur.points;
        for (let k = 0; k < events.length; k++) {
          const ev = events[k];
          const wp = screenToWorld(ev.clientX, ev.clientY);
          const last = pts[pts.length - 1];
          if (
            !last ||
            Math.hypot(wp.x - last.x, wp.y - last.y) >
              1.1 / cameraRef.current.zoom
          ) {
            const p =
              ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 0.56;
            pts.push({ x: wp.x, y: wp.y, p });
          }
        }

        if (cur.type === 'draw' && holdAnchorRef.current) {
          const moved = Math.hypot(
            worldPt.x - holdAnchorRef.current.x,
            worldPt.y - holdAnchorRef.current.y
          );
          if (moved > 6 / cameraRef.current.zoom) {
            scheduleHoldRecognition(worldPt);
          }
        }
        needsRenderRef.current = true;
      }
    },
    [scheduleHoldRecognition, screenToWorld, syncFlags]
  );

  const handlePointerUp = useCallback(
    (e) => {
      clearHoldTimer();

      if (e.pointerType === 'touch') {
        activePointersRef.current.delete(e.pointerId);
        if (activePointersRef.current.size < 2) {
          pinchStateRef.current = null;
        }
      }

      if (isPanningRef.current) {
        isPanningRef.current = false;
        return;
      }

      if (
        transformStateRef.current &&
        transformStateRef.current.mode !== 'move'
      ) {
        const mode = transformStateRef.current.mode;
        transformStateRef.current = null;
        setIsHidingTransformUI(false);
        if (
          mode !== 'pivot' &&
          dragOriginalStrokesRef.current &&
          strokesRef.current !== dragOriginalStrokesRef.current
        ) {
          historyRef.current.past.push(dragOriginalStrokesRef.current);
          historyRef.current.future = [];
          isDirtyRef.current = true;
          syncFlags();
        }
        dragOriginalStrokesRef.current = null;
        needsRenderRef.current = true;
        return;
      }

      if (
        transformStateRef.current &&
        transformStateRef.current.mode === 'move'
      ) {
        transformStateRef.current = null;
        if (
          dragOriginalStrokesRef.current &&
          strokesRef.current !== dragOriginalStrokesRef.current
        ) {
          historyRef.current.past.push(dragOriginalStrokesRef.current);
          historyRef.current.future = [];
          isDirtyRef.current = true;
          syncFlags();
        }
        dragOriginalStrokesRef.current = null;
        needsRenderRef.current = true;
        return;
      }

      if (marqueeRef.current) {
        marqueeRef.current = null;
        needsRenderRef.current = true;
        return;
      }

      if (preEraseSnapshotRef.current !== null) {
        if (erasedThisDragRef.current) {
          historyRef.current.past.push(preEraseSnapshotRef.current);
          historyRef.current.future = [];
          isDirtyRef.current = true;
          syncFlags();
        }
        preEraseSnapshotRef.current = null;
        erasedThisDragRef.current = false;
        return;
      }

      if (activeLaserRef.current) {
        laserStrokesRef.current.push(activeLaserRef.current);
        activeLaserRef.current = null;
        laserLastActivityRef.current = performance.now();
        needsRenderRef.current = true;
        return;
      }

      if (activeStrokeRef.current) {
        const finished = activeStrokeRef.current;
        const finishedShapeMode = finished.shapeMode;
        shapeOriginRef.current = null;
        activeStrokeRef.current = null;

        if (finishedShapeMode) {
          const b = computeBounds(finished);
          const diag = Math.hypot(b.maxX - b.minX, b.maxY - b.minY);
          if (diag > 6) {
            finished.bounds = b;
            commitStrokes([...strokesRef.current, finished]);
          } else {
            needsRenderRef.current = true;
          }
          if (finishedShapeMode === 'rect' || finishedShapeMode === 'circle') {
            setTool(prevToolBeforeOneShotRef.current || 'draw');
          }
        } else {
          finished.bounds = computeBounds(finished);
          commitStrokes([...strokesRef.current, finished]);
        }
      }
    },
    [clearHoldTimer, commitStrokes, syncFlags]
  );

  const handleWheel = useCallback(
    (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
        const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
        zoomAtPoint(factor, e.clientX, e.clientY);
      }
    },
    [zoomAtPoint]
  );

  const handleDrop = useCallback(
    (e) => {
      e.preventDefault();
      const files = Array.from(e.dataTransfer?.files || []);
      files.forEach((f) => {
        if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
          importPdfFile(f);
        } else if (f.type.startsWith('image/')) {
          importImageFile(f);
        }
      });
    },
    [importImageFile, importPdfFile]
  );

  useEffect(() => {
    const onPaste = (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const blob = items[i].getAsFile();
          if (blob) {
            e.preventDefault();
            importImageFile(blob);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [importImageFile]);

  // --------------------------------------------------------------------------
  // Keyboard Shortcuts
  // --------------------------------------------------------------------------
  useEffect(() => {
    const onKeyDown = (e) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if (showStartModalRef.current) {
        if (e.key === 'Escape') {
          e.preventDefault();
          handleCreateNewBoard();
        }
        return;
      }

      if (showNewBoardPromptRef.current) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setShowNewBoardPrompt(false);
        }
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.key === 'Control' && !e.repeat) {
        if (stateRef.current.tool === 'draw' && !ctrlTempEraserRef.current) {
          ctrlTempEraserRef.current = true;
          if (activeStrokeRef.current) {
            clearHoldTimer();
            const finished = activeStrokeRef.current;
            finished.bounds = computeBounds(finished);
            activeStrokeRef.current = null;
            commitStrokes([...strokesRef.current, finished]);
            erasedThisDragRef.current = false;
            preEraseSnapshotRef.current = strokesRef.current;
          }
          setTool('eraser');
          needsRenderRef.current = true;
        }
        return;
      }

      if (
        (e.key === 'Tab' || e.code === 'Backquote' || e.key === '`') &&
        !mod &&
        !e.altKey
      ) {
        e.preventDefault();
        ctrlTempEraserRef.current = false;
        if (activeLaserRef.current) {
          laserStrokesRef.current.push(activeLaserRef.current);
          activeLaserRef.current = null;
          laserLastActivityRef.current = performance.now();
        }
        laserHoverTrailRef.current = [];
        setTool((prev) => (prev === 'draw' ? 'laser' : 'draw'));
        needsRenderRef.current = true;
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setIsSpacePressed(true);
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        const {
          tool: curTool,
          focusMode: inFocus,
          fillMode: curFill,
          dashStyle: curDash,
        } = stateRef.current;
        const hasSelection = selectedIdsRef.current.size > 0;
        const hasLaser =
          laserStrokesRef.current.length > 0 ||
          activeLaserRef.current !== null;

        const alreadyCleanSelect =
          curTool === 'select' &&
          !inFocus &&
          !hasSelection &&
          !hasLaser &&
          curFill === 'none' &&
          curDash === 'solid';

        if (alreadyCleanSelect) {
          setTool('draw');
          setDashStyle('solid');
        } else {
          setFocusMode(false);
          selectedIdsRef.current.clear();
          pivotRef.current = null;
          laserStrokesRef.current = [];
          activeLaserRef.current = null;
          setTool('select');
          setFillMode('none');
          setDashStyle('solid');
        }
        needsRenderRef.current = true;
        return;
      }

      if (mod && key === 's') {
        e.preventDefault();
        handleSaveBoard();
        return;
      }
      if (mod && key === 'o') {
        e.preventDefault();
        handleOpenBoardClick();
        return;
      }
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (mod && key === 'a') {
        e.preventDefault();
        ctrlTempEraserRef.current = false;
        setTool('select');
        selectedIdsRef.current = new Set(strokesRef.current.map((s) => s.id));
        pivotRef.current = null;
        needsRenderRef.current = true;
        return;
      }
      if (mod && key === 'c') {
        if (selectedIdsRef.current.size > 0) {
          clipboardRef.current = strokesRef.current
            .filter((s) => selectedIdsRef.current.has(s.id))
            .map((s) => JSON.parse(JSON.stringify(s)));
          showToast(`Copied ${clipboardRef.current.length} item(s)`);
        }
        return;
      }
      if (mod && key === 'v') {
        if (clipboardRef.current.length > 0) {
          const offset = 24 / cameraRef.current.zoom;
          const pasted = clipboardRef.current.map((s) => {
            const cloned = translateItem({ ...s, id: makeId() }, offset, offset);
            ensureImageLoaded(cloned);
            return cloned;
          });
          selectedIdsRef.current = new Set(pasted.map((s) => s.id));
          pivotRef.current = null;
          commitStrokes([...strokesRef.current, ...pasted]);
        }
        return;
      }
      if (mod && key === 'd') {
        e.preventDefault();
        if (selectedIdsRef.current.size > 0) {
          const offset = 24 / cameraRef.current.zoom;
          const dupes = strokesRef.current
            .filter((s) => selectedIdsRef.current.has(s.id))
            .map((s) => {
              const cloned = translateItem(
                { ...JSON.parse(JSON.stringify(s)), id: makeId() },
                offset,
                offset
              );
              ensureImageLoaded(cloned);
              return cloned;
            });
          selectedIdsRef.current = new Set(dupes.map((s) => s.id));
          pivotRef.current = null;
          commitStrokes([...strokesRef.current, ...dupes]);
        }
        return;
      }
      if (mod && key === '0') {
        e.preventDefault();
        handleZoomReset();
        return;
      }

      if (e.shiftKey && (e.key === '!' || e.code === 'Digit1')) {
        e.preventDefault();
        handleZoomFit();
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIdsRef.current.size > 0) {
          e.preventDefault();
          handleDeleteSelected();
        }
        return;
      }

      if (!mod && !e.shiftKey && !e.altKey) {
        const digitMatch = e.code.match(/^(?:Digit|Numpad)([1-5])$/);
        if (digitMatch) {
          const idx = Number(digitMatch[1]) - 1;
          if (ADAPTIVE_PALETTE[idx]) {
            handleSelectColor(ADAPTIVE_PALETTE[idx].id);
            return;
          }
        }

        if (activeLaserRef.current) {
          laserStrokesRef.current.push(activeLaserRef.current);
          activeLaserRef.current = null;
          laserLastActivityRef.current = performance.now();
        }

        if (key === 'v') setTool('select');
        else if (key === 'a') {
          setTool('arrow');
          showToast('Arrow Line');
        } else if (key === 'r') {
          if (
            stateRef.current.tool !== 'rect' &&
            stateRef.current.tool !== 'circle'
          ) {
            prevToolBeforeOneShotRef.current = stateRef.current.tool;
          }
          setTool('rect');
          showToast('Rectangle (1x)');
        } else if (key === 'c') {
          if (
            stateRef.current.tool !== 'rect' &&
            stateRef.current.tool !== 'circle'
          ) {
            prevToolBeforeOneShotRef.current = stateRef.current.tool;
          }
          setTool('circle');
          showToast('Circle (1x)');
        } else if (key === 'h') setTool('hand');
        else if (key === 'd') {
          if (stateRef.current.tool !== 'draw') {
            setTool('draw');
          } else {
            const idx = DASH_STYLES.findIndex(
              (d) => d.id === stateRef.current.dashStyle
            );
            const next = DASH_STYLES[(idx + 1) % DASH_STYLES.length];
            handleCycleDash();
            showToast(`Stroke: ${next.label}`);
          }
        } else if (key === 'm') setTool('highlighter');
        else if (key === 'e') setTool('eraser');
        else if (key === 'l') {
          laserHoverTrailRef.current = [];
          setTool((prev) => (prev === 'laser' ? 'draw' : 'laser'));
        } else if (key === 't') setTool('text');
        else if (key === 'g') {
          setGridMode((prev) =>
            prev === 'dots' ? 'lines' : prev === 'lines' ? 'none' : 'dots'
          );
        } else if (key === 'f') {
          setFocusMode((prev) => !prev);
        }
      }
    };

    const restoreFromCtrlEraser = () => {
      if (!ctrlTempEraserRef.current) return;
      ctrlTempEraserRef.current = false;
      if (preEraseSnapshotRef.current !== null) {
        if (erasedThisDragRef.current) {
          historyRef.current.past.push(preEraseSnapshotRef.current);
          historyRef.current.future = [];
          isDirtyRef.current = true;
          syncFlags();
        }
        preEraseSnapshotRef.current = null;
        erasedThisDragRef.current = false;
      }
      setTool('draw');
      needsRenderRef.current = true;
    };

    const onKeyUp = (e) => {
      if (e.code === 'Space') setIsSpacePressed(false);
      if (e.key === 'Control') restoreFromCtrlEraser();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', restoreFromCtrlEraser);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', restoreFromCtrlEraser);
    };
  }, [
    clearHoldTimer,
    commitStrokes,
    ensureImageLoaded,
    handleCreateNewBoard,
    handleCycleDash,
    handleDeleteSelected,
    handleOpenBoardClick,
    handleRedo,
    handleSaveBoard,
    handleSelectColor,
    handleUndo,
    handleZoomFit,
    handleZoomReset,
    showToast,
    syncFlags,
  ]);

  const getCursorClass = () => {
    if (isHidingTransformUI) return 'cursor-none';
    if (isSpacePressed || tool === 'hand')
      return 'cursor-grab active:cursor-grabbing';
    if (tool === 'select') return 'cursor-default';
    if (tool === 'eraser') return 'cursor-cell';
    if (tool === 'text') return 'cursor-text';
    return 'cursor-crosshair';
  };

  const isDark = isDarkTheme(theme);
  const isVerticalDock = dockPosition === 'left' || dockPosition === 'right';
  const dockDividerClass = isVerticalDock
    ? 'col-span-2 h-px w-8 my-0.5 mx-auto shrink-0 opacity-25'
    : 'w-px h-4 mx-1 mt-1 shrink-0 opacity-25';
  const dockPosIcon =
    dockPosition === 'right'
      ? Icons.dockRight
      : dockPosition === 'bottom'
      ? Icons.dockBottom
      : dockPosition === 'left'
      ? Icons.dockLeft
      : Icons.dockTop;

  const currentThemeObj = CANVAS_THEMES[theme] || CANVAS_THEMES['dark-1'];
  const activeDrawHex = getAdaptiveColor(toolColors.draw, theme);
  const activeHighlighterHex = getAdaptiveColor(toolColors.highlighter, theme);
  const activeLaserHex = getAdaptiveColor(toolColors.laser, theme);

  const dashIcon =
    dashStyle === 'draw'
      ? Icons.dashDraw
      : dashStyle === 'dashed'
      ? Icons.dashDashed
      : dashStyle === 'dotted'
      ? Icons.dashDotted
      : Icons.dashSolid;

  const fillIcon =
    fillMode === 'semi'
      ? Icons.fillSemi
      : fillMode === 'solid'
      ? Icons.fillSolid
      : fillMode === 'pattern'
      ? Icons.fillPattern
      : Icons.fillNone;

  const uiDropShadow = isDark
    ? 'drop-shadow(0 2px 3px rgba(0, 0, 0, 0.98)) drop-shadow(0 6px 14px rgba(0, 0, 0, 0.92)) drop-shadow(0 0 8px rgba(0, 0, 0, 0.85))'
    : 'drop-shadow(0 2px 3px rgba(15, 23, 42, 0.45)) drop-shadow(0 6px 14px rgba(15, 23, 42, 0.32)) drop-shadow(0 0 5px rgba(255, 255, 255, 0.9))';

  const laserCursorUrl = `url("data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 28 28'><circle cx='14' cy='14' r='9' fill='none' stroke='${activeLaserHex}' stroke-width='1.8' stroke-dasharray='3 2'/><circle cx='14' cy='14' r='3.5' fill='${activeLaserHex}'/><circle cx='14' cy='14' r='1.3' fill='#ffffff'/></svg>`
  )}") 14 14, crosshair`;

  return (
    <div
      className="relative w-screen h-[100dvh] overflow-hidden select-none"
      style={{ backgroundColor: currentThemeObj.bg }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        className={`block w-full h-full touch-none ${getCursorClass()}`}
        style={
          !isHidingTransformUI && !isSpacePressed && tool === 'laser'
            ? { cursor: laserCursorUrl }
            : undefined
        }
      />

      {editingText && (
        <textarea
          ref={textAreaRef}
          autoFocus
          value={editingText.text}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) =>
            setEditingText((prev) =>
              prev ? { ...prev, text: e.target.value } : null
            )
          }
          onBlur={() => {
            if (performance.now() - (editingText.openedAt || 0) < 180) {
              textAreaRef.current?.focus();
              return;
            }
            commitEditingText(editingText);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (
              e.key === 'Escape' ||
              ((e.ctrlKey || e.metaKey) && e.key === 'Enter')
            ) {
              e.preventDefault();
              commitEditingText(editingText);
            }
          }}
          placeholder="Type text..."
          rows={Math.max(1, editingText.text.split('\n').length)}
          className="fixed z-40 bg-transparent outline-none resize-none overflow-hidden p-0.5 border border-dashed rounded select-text"
          style={{
            left: `${editingText.x * cameraRef.current.zoom + cameraRef.current.x}px`,
            top: `${editingText.y * cameraRef.current.zoom + cameraRef.current.y}px`,
            fontSize: `${editingText.fontSize * cameraRef.current.zoom}px`,
            lineHeight: 1.28,
            fontWeight: 500,
            fontFamily: TEXT_FONT_FAMILY,
            color: getAdaptiveColor(editingText.colorId, theme),
            borderColor: currentThemeObj.selectionStroke,
            width: `${Math.max(
              140,
              (measureTextBox(editingText.text || 'Type text...', editingText.fontSize).w + 24) *
                cameraRef.current.zoom
            )}px`,
          }}
        />
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".srknotes,.json"
        onChange={handleFallbackOpenFile}
        className="hidden"
      />
      <input
        ref={mediaInputRef}
        type="file"
        accept="image/*,.pdf,application/pdf"
        multiple
        onChange={handleUnifiedMediaChange}
        className="hidden"
      />

      {!focusMode && (
        <MacDock
          isDark={isDark}
          uiDropShadow={uiDropShadow}
          position={dockPosition}
        >
          <MacDockItem
            id="tool-select"
            onClick={() => setTool('select')}
            active={tool === 'select'}
            label="Select"
            shortcut="V"
            isDark={isDark}
            iconColor={isDark ? '#38BDF8' : '#0284C7'}
          >
            {Icons.select}
          </MacDockItem>

          <MacDockItem
            id="tool-hand"
            onClick={() => setTool('hand')}
            active={tool === 'hand'}
            label="Hand Pan"
            shortcut="H"
            isDark={isDark}
            iconColor={isDark ? '#A78BFA' : '#7C3AED'}
          >
            {Icons.hand}
          </MacDockItem>

          <MacDockItem
            id="tool-draw"
            onClick={() => setTool('draw')}
            active={tool === 'draw'}
            label="Draw"
            shortcut="D"
            isDark={isDark}
            iconColor={activeDrawHex}
          >
            {Icons.draw}
          </MacDockItem>

          <MacDockItem
            id="tool-highlighter"
            onClick={() => setTool('highlighter')}
            active={tool === 'highlighter'}
            label="Highlighter"
            shortcut="M"
            isDark={isDark}
            iconColor={activeHighlighterHex}
          >
            {Icons.highlighter}
          </MacDockItem>

          <MacDockItem
            id="tool-eraser"
            onClick={() => setTool('eraser')}
            active={tool === 'eraser'}
            label="Swipe Eraser"
            shortcut="E"
            isDark={isDark}
            iconColor={isDark ? '#F472B6' : '#DB2777'}
          >
            {Icons.eraser}
          </MacDockItem>

          <MacDockItem
            id="tool-laser"
            onClick={() => setTool('laser')}
            active={tool === 'laser'}
            label="Laser Pointer"
            shortcut="L"
            isDark={isDark}
            iconColor={activeLaserHex}
          >
            {Icons.laser}
          </MacDockItem>

          <MacDockItem
            id="tool-text"
            onClick={() => setTool('text')}
            active={tool === 'text'}
            label="Text"
            shortcut="T"
            isDark={isDark}
            iconColor={isDark ? '#34D399' : '#059669'}
          >
            {Icons.text}
          </MacDockItem>

          <span
            className={dockDividerClass}
            style={{ backgroundColor: isDark ? '#FFFFFF' : '#0F172A' }}
          />

          {ADAPTIVE_PALETTE.map((swatch) => {
            const hex = isDark ? swatch.dark : swatch.light;
            const isActiveColor = colorId === swatch.id;
            return (
              <MacDockItem
                key={swatch.id}
                id={`color-${swatch.id}`}
                onClick={() => handleSelectColor(swatch.id)}
                active={isActiveColor}
                label={swatch.name}
                shortcut={swatch.key}
                isDark={isDark}
                iconColor={hex}
                accentDotColor={hex}
                baseWidth={22}
                baseHeight={22}
              >
                <span
                  className="w-[74%] h-[74%] rounded-full block"
                  style={{
                    backgroundColor: hex,
                    boxShadow: isActiveColor
                      ? `0 0 0 1.5px ${isDark ? '#161616' : '#FFFFFF'}, 0 0 8px ${hex}`
                      : 'none',
                  }}
                />
              </MacDockItem>
            );
          })}

          <span
            className={dockDividerClass}
            style={{ backgroundColor: isDark ? '#FFFFFF' : '#0F172A' }}
          />

          {PEN_SIZES.map((ps) => (
            <MacDockItem
              key={ps.id}
              id={`size-${ps.id}`}
              onClick={() => handleSelectSize(ps.value)}
              active={strokeSize === ps.value}
              label={`Size: ${ps.label}`}
              isDark={isDark}
              iconColor={isDark ? '#E2E8F0' : '#1E293B'}
              baseWidth={22}
              baseHeight={22}
            >
              <span className="text-[11px] font-bold tracking-tight leading-none">
                {ps.text}
              </span>
            </MacDockItem>
          ))}

          <MacDockItem
            id="style-dash"
            onClick={handleCycleDash}
            active={dashStyle !== 'solid'}
            label={`Stroke: ${
              DASH_STYLES.find((d) => d.id === dashStyle)?.label || dashStyle
            }`}
            isDark={isDark}
            iconColor={isDark ? '#60A5FA' : '#2563EB'}
          >
            {dashIcon}
          </MacDockItem>

          <MacDockItem
            id="style-fill"
            onClick={handleCycleFill}
            active={fillMode !== 'none'}
            label={`Fill: ${
              FILL_MODES.find((f) => f.id === fillMode)?.label || fillMode
            }`}
            isDark={isDark}
            iconColor={isDark ? '#C084FC' : '#9333EA'}
          >
            {fillIcon}
          </MacDockItem>

          <span
            className={dockDividerClass}
            style={{ backgroundColor: isDark ? '#FFFFFF' : '#0F172A' }}
          />

          <MacDockItem
            id="hist-undo"
            onClick={handleUndo}
            disabled={!canUndo}
            label="Undo"
            shortcut="Ctrl+Z"
            isDark={isDark}
            iconColor={isDark ? '#FBBF24' : '#D97706'}
          >
            {Icons.undo}
          </MacDockItem>

          <MacDockItem
            id="hist-redo"
            onClick={handleRedo}
            disabled={!canRedo}
            label="Redo"
            shortcut="Ctrl+Y"
            isDark={isDark}
            iconColor={isDark ? '#FBBF24' : '#D97706'}
          >
            {Icons.redo}
          </MacDockItem>

          <MacDockItem
            id="hist-clear"
            onClick={handleClearCanvas}
            label="Clear Canvas"
            isDark={isDark}
            iconColor={isDark ? '#F87171' : '#DC2626'}
          >
            {Icons.clear}
          </MacDockItem>

          <span
            className={dockDividerClass}
            style={{ backgroundColor: isDark ? '#FFFFFF' : '#0F172A' }}
          />

          <MacDockItem
            id="zoom-out"
            onClick={handleZoomOut}
            label="Zoom Out"
            isDark={isDark}
            iconColor={isDark ? '#2DD4BF' : '#0D9488'}
          >
            {Icons.zoomOut}
          </MacDockItem>

          <MacDockItem
            id="zoom-reset"
            onClick={handleZoomReset}
            label="Reset Zoom (100%)"
            shortcut="Ctrl+0"
            isDark={isDark}
            iconColor={isDark ? '#E2E8F0' : '#1E293B'}
            baseWidth={34}
            baseHeight={24}
          >
            <span className="text-[10px] font-semibold tabular-nums leading-none">
              {zoomPercent}%
            </span>
          </MacDockItem>

          <MacDockItem
            id="zoom-in"
            onClick={handleZoomIn}
            label="Zoom In"
            isDark={isDark}
            iconColor={isDark ? '#2DD4BF' : '#0D9488'}
          >
            {Icons.zoomIn}
          </MacDockItem>

          <MacDockItem
            id="zoom-fit"
            onClick={handleZoomFit}
            label="Zoom to Fit"
            shortcut="Shift+1"
            isDark={isDark}
            iconColor={isDark ? '#2DD4BF' : '#0D9488'}
          >
            {Icons.zoomFit}
          </MacDockItem>

          <span
            className={dockDividerClass}
            style={{ backgroundColor: isDark ? '#FFFFFF' : '#0F172A' }}
          />

          <MacDockItem
            id="view-grid"
            onClick={() =>
              setGridMode((prev) =>
                prev === 'dots' ? 'lines' : prev === 'lines' ? 'none' : 'dots'
              )
            }
            active={gridMode !== 'none'}
            label={`Grid: ${gridMode}`}
            shortcut="G"
            isDark={isDark}
            iconColor={isDark ? '#818CF8' : '#4F46E5'}
          >
            {Icons.grid}
          </MacDockItem>

          <MacDockItem
            id="view-theme"
            onClick={handleCycleTheme}
            label={`Theme: ${currentThemeObj.label}`}
            isDark={isDark}
            iconColor={isDark ? '#FBBF24' : '#4F46E5'}
          >
            {isDark ? Icons.sun : Icons.moon}
          </MacDockItem>

          <MacDockItem
            id="view-dock-pos"
            onClick={handleCycleDockPosition}
            label={`Dock Position: ${
              dockPosition.charAt(0).toUpperCase() + dockPosition.slice(1)
            }`}
            isDark={isDark}
            iconColor={isDark ? '#38BDF8' : '#0284C7'}
          >
            {dockPosIcon}
          </MacDockItem>

          <MacDockItem
            id="view-focus"
            onClick={() => setFocusMode(true)}
            label="Focus Mode"
            shortcut="F"
            isDark={isDark}
            iconColor={isDark ? '#34D399' : '#059669'}
          >
            {Icons.focus}
          </MacDockItem>

          <span
            className={dockDividerClass}
            style={{ backgroundColor: isDark ? '#FFFFFF' : '#0F172A' }}
          />

          <MacDockItem
            id="file-new"
            onClick={handleRequestNewBoard}
            label="New File"
            isDark={isDark}
            iconColor={isDark ? '#38BDF8' : '#0284C7'}
          >
            {Icons.newFile}
          </MacDockItem>

          <MacDockItem
            id="file-import"
            onClick={() => mediaInputRef.current?.click()}
            label="Import Image / PDF"
            isDark={isDark}
            iconColor={isDark ? '#38BDF8' : '#0284C7'}
          >
            {Icons.importMedia}
          </MacDockItem>

          <MacDockItem
            id="file-open"
            onClick={handleOpenBoardClick}
            label="Open Board"
            shortcut="Ctrl+O"
            isDark={isDark}
            iconColor={isDark ? '#FDBA74' : '#EA580C'}
          >
            {Icons.open}
          </MacDockItem>

          <MacDockItem
            id="file-save"
            onClick={handleSaveBoard}
            label="Save Board (Overwrite)"
            shortcut="Ctrl+S"
            isDark={isDark}
            iconColor={isDark ? '#4ADE80' : '#16A34A'}
          >
            {Icons.save}
          </MacDockItem>

          <MacDockItem
            id="file-png"
            onClick={handleExportPng}
            label="Export PNG"
            isDark={isDark}
            iconColor={isDark ? '#F472B6' : '#DB2777'}
          >
            {Icons.exportPng}
          </MacDockItem>

          <MacDockItem
            id="file-pdf"
            onClick={handleExportPdf}
            label="Export PDF"
            isDark={isDark}
            iconColor={isDark ? '#FB7185' : '#E11D48'}
          >
            {Icons.exportPdf}
          </MacDockItem>
        </MacDock>
      )}

      {toast && (
        <div
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-3 py-1 rounded-full text-xs font-medium tracking-wide pointer-events-none ${
            isDark
              ? 'bg-neutral-900/90 text-white'
              : 'bg-white/95 text-slate-900'
          }`}
          style={{
            boxShadow: isDark
              ? '0 4px 16px rgba(0,0,0,0.45)'
              : '0 4px 16px rgba(15,23,42,0.14)',
          }}
        >
          {toast}
        </div>
      )}

      {/* New Board Save Confirmation Modal (Cancel / Don't Save / Save -> Returns to Start Screen) */}
      {showNewBoardPrompt && (
        <div
          onClick={() => setShowNewBoardPrompt(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{
            backgroundColor: isDark
              ? 'rgba(0, 0, 0, 0.55)'
              : 'rgba(15, 23, 42, 0.28)',
            backdropFilter: 'blur(3px)',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-xl p-5 border ${
              isDark
                ? 'bg-[#1c1c1e] border-white/12 text-white'
                : 'bg-white border-slate-900/12 text-slate-900'
            }`}
            style={{
              boxShadow: isDark
                ? '0 20px 60px rgba(0, 0, 0, 0.72)'
                : '0 20px 60px rgba(15, 23, 42, 0.18)',
            }}
          >
            <h2 className="text-sm font-semibold tracking-wide mb-1.5">
              Save changes before creating a new board?
            </h2>
            <p
              className={`text-xs mb-5 ${
                isDark ? 'text-white/65' : 'text-slate-600'
              }`}
            >
              Your current board has content. Choose whether to save it to a
              file before returning to the start screen.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewBoardPrompt(false)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-white/10 hover:bg-white/15 text-white/85'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleResetToStartScreen}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-red-500/20 hover:bg-red-500/30 text-red-300'
                    : 'bg-red-50 hover:bg-red-100 text-red-700'
                }`}
              >
                Don&apos;t Save
              </button>
              <button
                type="button"
                onClick={async () => {
                  const saved = await handleSaveBoard();
                  if (saved) {
                    handleResetToStartScreen();
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-white transition-colors cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Start / Recent Files 3x3 Grid Overlay (40% width x 40% height) */}
      {showStartModal && (
        <div
          onClick={handleCreateNewBoard}
          className="fixed inset-0 z-50 flex items-center justify-center p-2"
          style={{
            backgroundColor: isDark
              ? 'rgba(0, 0, 0, 0.45)'
              : 'rgba(15, 23, 42, 0.22)',
            backdropFilter: 'blur(3px)',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`rounded-xl p-2.5 sm:p-3 flex flex-col border ${
              isDark
                ? 'bg-[#1c1c1e]/95 border-white/12 text-white'
                : 'bg-white/95 border-slate-900/12 text-slate-900'
            }`}
            style={{
              width: '40vw',
              height: '40vh',
              minWidth: 'min(92vw, 260px)',
              minHeight: 'min(60vh, 220px)',
              boxShadow: isDark
                ? '0 20px 60px rgba(0, 0, 0, 0.72)'
                : '0 20px 60px rgba(15, 23, 42, 0.18)',
            }}
          >
            <div className="grid grid-cols-3 grid-rows-3 gap-2 w-full h-full">
              {/* Slot 1: New File */}
              <button
                type="button"
                onClick={handleCreateNewBoard}
                className={`group flex flex-col items-center justify-center rounded-lg border border-dashed transition-all cursor-pointer ${
                  isDark
                    ? 'border-sky-400/50 bg-sky-500/10 hover:bg-sky-500/20 text-sky-300'
                    : 'border-sky-600/45 bg-sky-500/8 hover:bg-sky-500/16 text-sky-700'
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  className="w-5 h-5 sm:w-6 sm:h-6 mb-1 transition-transform group-hover:scale-110"
                >
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span className="text-[10px] sm:text-xs font-semibold tracking-wide">
                  New File
                </span>
              </button>

              {/* Slots 2-9: Top 8 Recent Local Drive Files (Blank space if empty) */}
              {Array.from({ length: 8 }).map((_, idx) => {
                const entry = recentFiles[idx];
                if (!entry) {
                  return <div key={`empty-${idx}`} className="w-full h-full" />;
                }
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => handleOpenRecentBoard(entry)}
                    title={entry.filePath || entry.name}
                    className={`group relative flex flex-col overflow-hidden rounded-lg border transition-all cursor-pointer text-left ${
                      isDark
                        ? 'border-white/12 hover:border-sky-400/70 bg-black/30'
                        : 'border-slate-900/12 hover:border-sky-600/70 bg-slate-100/70'
                    }`}
                  >
                    <div className="flex-1 w-full overflow-hidden">
                      <RecentBoardPreview entry={entry} isDark={isDark} />
                    </div>
                    <div
                      className={`w-full px-1.5 py-0.5 text-[9px] sm:text-[10px] font-medium truncate ${
                        isDark
                          ? 'bg-neutral-900/85 text-white/90'
                          : 'bg-white/90 text-slate-800'
                      }`}
                    >
                      {entry.name || 'Untitled'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
