import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const PREFS_STORAGE_KEY = 'srknotes_v3_prefs';
const RECENT_FILES_KEY = 'srknotes_v3_recent_files';
const HANDLE_DB_NAME = 'srknotes_v3_handles_db';
const HANDLE_STORE_NAME = 'file_handles';
const DOCK_POSITIONS = ['top', 'bottom', 'right', 'left'];
const THEME_ORDER = ['dark-1', 'dark-2', 'light-1', 'light-2'];
const DEFAULT_ZOOM = 0.65;
const SHAPE_TOOL_IDS = ['arrow', 'rect', 'circle', 'coord-grid'];

const getTauriApi = () => (typeof window !== 'undefined' && window.__TAURI__ ? window.__TAURI__ : null);
const getFileNameFromPath = (p) => (!p ? 'Untitled' : String(p).split(/[\\/]/).pop() || 'Untitled');
const getFolderHintFromPath = (p) => { if (!p) return ''; const parts = String(p).split(/[\\/]/); return parts.length <= 1 ? '' : parts.slice(0, -1).join('\\'); };
function dataUrlToUint8Array(dataUrl) {
  const binStr = atob(dataUrl.split(',')[1]), bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  return bytes;
}

function openHandleDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('No IndexedDB'));
    const req = indexedDB.open(HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(HANDLE_STORE_NAME)) req.result.createObjectStore(HANDLE_STORE_NAME); };
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
}
async function idbPutHandle(id, handle) { try { const db = await openHandleDb(); await new Promise((res, rej) => { const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite'); tx.objectStore(HANDLE_STORE_NAME).put(handle, id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); } catch {} }
async function idbGetHandle(id) { try { const db = await openHandleDb(); return await new Promise((res, rej) => { const tx = db.transaction(HANDLE_STORE_NAME, 'readonly'); const r = tx.objectStore(HANDLE_STORE_NAME).get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => rej(r.error); }); } catch { return null; } }
async function idbDeleteHandle(id) { try { const db = await openHandleDb(); await new Promise((res, rej) => { const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite'); tx.objectStore(HANDLE_STORE_NAME).delete(id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); } catch {} }

const CANVAS_THEMES = {
  'dark-1': { label: 'Dark 1', mode: 'dark', bg: '#161616', gridDot: 'rgba(255, 255, 255, 0.16)', gridLine: 'rgba(255, 255, 255, 0.06)', gridMajorLine: 'rgba(255, 255, 255, 0.13)', eraserTrail: 'rgba(255, 92, 147, 0.6)', selectionStroke: '#38BDF8', selectionFill: 'rgba(56, 189, 248, 0.12)' },
  'dark-2': { label: 'Dark 2', mode: 'dark', bg: '#181e2a', gridDot: 'rgba(255, 255, 255, 0.18)', gridLine: 'rgba(255, 255, 255, 0.07)', gridMajorLine: 'rgba(255, 255, 255, 0.14)', eraserTrail: 'rgba(255, 92, 147, 0.6)', selectionStroke: '#38BDF8', selectionFill: 'rgba(56, 189, 248, 0.12)' },
  'light-1': { label: 'Light 1', mode: 'light', bg: '#F1E8D0', gridDot: 'rgba(100, 116, 139, 0.28)', gridLine: 'rgba(100, 116, 139, 0.10)', gridMajorLine: 'rgba(100, 116, 139, 0.20)', eraserTrail: 'rgba(219, 39, 119, 0.55)', selectionStroke: '#0284C7', selectionFill: 'rgba(2, 132, 199, 0.10)' },
  'light-2': { label: 'Light 2', mode: 'light', bg: '#F5F5F5', gridDot: 'rgba(100, 116, 139, 0.26)', gridLine: 'rgba(100, 116, 139, 0.09)', gridMajorLine: 'rgba(100, 116, 139, 0.18)', eraserTrail: 'rgba(219, 39, 119, 0.55)', selectionStroke: '#0284C7', selectionFill: 'rgba(2, 132, 199, 0.10)' },
};

const ADAPTIVE_PALETTE = [
  { id: 'ink', name: 'White / Black', dark: '#f2f2f2', light: '#101011', key: '1' },
  { id: 'yellow', name: 'Yellow', dark: '#ffc034', light: '#ffc034', key: '2' },
  { id: 'green', name: 'Green', dark: '#40c057', light: '#40c057', key: '3' },
  { id: 'pink', name: 'Coral Pink', dark: '#ff8787', light: '#ff8787', key: '4' },
  { id: 'red', name: 'Red', dark: '#e03131', light: '#e03131', key: '5' },
];
const PEN_SIZES = [{ id: 's', label: 'S (4px)', value: 4, text: 'S' }, { id: 'm', label: 'M (6px)', value: 6, text: 'M' }, { id: 'l', label: 'L (10px)', value: 10, text: 'L' }];
const DASH_STYLES = [{ id: 'draw', label: 'Draw (Natural)' }, { id: 'dashed', label: 'Dashed' }, { id: 'dotted', label: 'Dotted' }, { id: 'solid', label: 'Solid' }];
const FILL_MODES = [{ id: 'none', label: 'None' }, { id: 'semi', label: 'Semi' }, { id: 'solid', label: 'Solid' }, { id: 'pattern', label: 'Hatch' }];
const RADIAL_PIE_ITEMS = [
  { id: 'draw', label: 'Pen', iconKey: 'draw' }, { id: 'pencil', label: 'Pencil', iconKey: 'pencil' },
  { id: 'laser', label: 'Laser', iconKey: 'laser' }, { id: 'arrow', label: 'Arrow', iconKey: 'arrow' },
  { id: 'rect', label: 'Rectangle', iconKey: 'rect' }, { id: 'circle', label: 'Ellipse', iconKey: 'circle' },
  { id: 'coord-grid', label: 'Coord Grid', iconKey: 'coordGrid' }, { id: 'select', label: 'Lasso', iconKey: 'select' },
];

const isDarkTheme = (themeId) => (CANVAS_THEMES[themeId]?.mode || 'dark') === 'dark';
const getAdaptiveColor = (colorId, themeId) => { const e = ADAPTIVE_PALETTE.find((c) => c.id === colorId) || ADAPTIVE_PALETTE[0]; return isDarkTheme(themeId) ? e.dark : e.light; };
const getContrastingShapeColor = (penColorId, preferredId) => (preferredId && preferredId !== penColorId ? preferredId : penColorId === 'ink' ? 'yellow' : penColorId === 'yellow' ? 'ink' : 'yellow');
const makeId = () => `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

function loadRecentFilesList() {
  try { const p = JSON.parse(localStorage.getItem(RECENT_FILES_KEY) || '[]'); return Array.isArray(p) ? p.filter((i) => i && i.id && (i.filePath || i.hasHandle)).slice(0, 8) : []; } catch { return []; }
}
function saveRecentFilesList(list) {
  const t = list.filter((i) => i && i.id && (i.filePath || i.hasHandle)).slice(0, 8);
  try { localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(t)); } catch {}
  return t;
}

function RecentBoardPreview({ entry, isDark }) {
  const folderHint = entry.filePath ? getFolderHintFromPath(entry.filePath) : 'Local Drive File';
  const dateStr = entry.updatedAt ? new Date(entry.updatedAt).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
  return (
    <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center gap-1" style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.03)' }}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={`w-6 h-6 sm:w-7 sm:h-7 ${isDark ? 'text-sky-400/80' : 'text-sky-600/80'}`}>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13l2.5 2.5L16 10" />
      </svg>
      {folderHint && <span className={`text-[8px] sm:text-[9px] truncate max-w-full opacity-50 ${isDark ? 'text-white' : 'text-slate-700'}`}>{folderHint}</span>}
      {dateStr && <span className={`text-[8px] opacity-40 ${isDark ? 'text-white' : 'text-slate-700'}`}>{dateStr}</span>}
    </div>
  );
}

const TEXT_FONT_FAMILY = 'Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
let _measureCtx = null;
function measureTextBox(text, fontSize = 24) {
  if (!_measureCtx && typeof document !== 'undefined') _measureCtx = document.createElement('canvas').getContext('2d');
  const lines = String(text || '').split('\n'), lineHeight = fontSize * 1.28;
  let maxW = 24;
  if (_measureCtx) { _measureCtx.font = `500 ${fontSize}px ${TEXT_FONT_FAMILY}`; for (const l of lines) maxW = Math.max(maxW, _measureCtx.measureText(l || ' ').width); }
  else maxW = Math.max(24, ...lines.map((l) => l.length * fontSize * 0.6));
  return { w: Math.max(24, maxW + 8), h: Math.max(lineHeight, lines.length * lineHeight), lineHeight, lines };
}
const strokeSizeToFontSize = (size) => (size <= 4 ? 22 : size <= 6 ? 30 : 44);

// Geometry, AABB, Hit Testing, Lasso Intersection, Groups & Shapes
const isBoxType = (item) => item.type === 'image' || item.type === 'text' || item.type === 'coord-grid';

function getBoxCorners(item) {
  const { w, h } = item.type === 'text' ? measureTextBox(item.text, item.fontSize || 24) : { w: item.w, h: item.h };
  const cx = item.x + w * 0.5, cy = item.y + h * 0.5, rot = item.rotation || 0;
  const raw = [{ x: item.x, y: item.y }, { x: item.x + w, y: item.y }, { x: item.x + w, y: item.y + h }, { x: item.x, y: item.y + h }];
  if (Math.abs(rot) < 0.0001) return raw;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  return raw.map((c) => { const dx = c.x - cx, dy = c.y - cy; return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos }; });
}

function computeBounds(item) {
  if (isBoxType(item)) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const c of getBoxCorners(item)) { if (c.x < minX) minX = c.x; if (c.y < minY) minY = c.y; if (c.x > maxX) maxX = c.x; if (c.y > maxY) maxY = c.y; }
    return { minX, minY, maxX, maxY };
  }
  const pts = item.points || [];
  if (!pts.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) { if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y; if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y; }
  const pad = Math.max(4, (item.size || 6) * (item.type === 'highlighter' ? 1.8 : 0.8));
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

function getCombinedBounds(items) {
  if (!items || !items.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const it of items) { const b = it.bounds || computeBounds(it); if (b.minX < minX) minX = b.minX; if (b.minY < minY) minY = b.minY; if (b.maxX > maxX) maxX = b.maxX; if (b.maxY > maxY) maxY = b.maxY; }
  return { minX, minY, maxX, maxY };
}

const boxesIntersect = (a, b) => a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

function distToSegmentSq(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - x1) ** 2 + (py - y1) ** 2;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return (px - (x1 + t * dx)) ** 2 + (py - (y1 + t * dy)) ** 2;
}

function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const ccw = (p1x, p1y, p2x, p2y, p3x, p3y) => (p3y - p1y) * (p2x - p1x) - (p2y - p1y) * (p3x - p1x);
  const d1 = ccw(cx, cy, dx, dy, ax, ay), d2 = ccw(cx, cy, dx, dy, bx, by), d3 = ccw(ax, ay, bx, by, cx, cy), d4 = ccw(ax, ay, bx, by, dx, dy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const onSeg = (px, py, qx, qy, rx, ry) => rx >= Math.min(px, qx) - 1e-6 && rx <= Math.max(px, qx) + 1e-6 && ry >= Math.min(py, qy) - 1e-6 && ry <= Math.max(py, qy) + 1e-6;
  return (Math.abs(d1) < 1e-6 && onSeg(cx, cy, dx, dy, ax, ay)) || (Math.abs(d2) < 1e-6 && onSeg(cx, cy, dx, dy, bx, by)) ||
    (Math.abs(d3) < 1e-6 && onSeg(ax, ay, bx, by, cx, cy)) || (Math.abs(d4) < 1e-6 && onSeg(ax, ay, bx, by, dx, dy));
}

function isPointInPolygon(wx, wy, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    if ((yi > wy) !== (yj > wy) && wx < ((xj - xi) * (wy - yi)) / (yj - yi + 1e-9) + xi) inside = !inside;
  }
  return inside;
}

function isPointNearStroke(wx, wy, item, thresholdWorld) {
  const b = item.bounds || computeBounds(item);
  if (wx < b.minX - thresholdWorld || wx > b.maxX + thresholdWorld || wy < b.minY - thresholdWorld || wy > b.maxY + thresholdWorld) return false;
  if (isBoxType(item)) {
    const dims = item.type === 'text' ? measureTextBox(item.text, item.fontSize || 24) : { w: item.w, h: item.h };
    const cx = item.x + dims.w * 0.5, cy = item.y + dims.h * 0.5, rot = -(item.rotation || 0);
    const cos = Math.cos(rot), sin = Math.sin(rot), dx = wx - cx, dy = wy - cy;
    const lx = cx + dx * cos - dy * sin, ly = cy + dx * sin + dy * cos;
    return lx >= item.x - thresholdWorld && lx <= item.x + dims.w + thresholdWorld && ly >= item.y - thresholdWorld && ly <= item.y + dims.h + thresholdWorld;
  }
  const pts = item.points || []; if (!pts.length) return false;
  const hitSq = (thresholdWorld + (item.size || 6) * (item.type === 'highlighter' ? 1.5 : 0.65)) ** 2;
  if (pts.length === 1) return (wx - pts[0].x) ** 2 + (wy - pts[0].y) ** 2 <= hitSq;
  for (let i = 1; i < pts.length; i++) if (distToSegmentSq(wx, wy, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= hitSq) return true;
  if (item.closed && pts.length > 2 && distToSegmentSq(wx, wy, pts[pts.length - 1].x, pts[pts.length - 1].y, pts[0].x, pts[0].y) <= hitSq) return true;
  return Boolean(item.fill && item.fill !== 'none' && pts.length > 2 && isPointInPolygon(wx, wy, pts));
}

function isItemHitByLasso(item, lassoPts, lassoBounds, touchRadius) {
  if (!lassoPts || lassoPts.length < 2) return false;
  const b = item.bounds || computeBounds(item);
  if (!boxesIntersect(b, { minX: lassoBounds.minX - touchRadius, minY: lassoBounds.minY - touchRadius, maxX: lassoBounds.maxX + touchRadius, maxY: lassoBounds.maxY + touchRadius })) return false;
  const isClosedLasso = lassoPts.length >= 3;
  if (isBoxType(item)) {
    for (const lp of lassoPts) if (isPointNearStroke(lp.x, lp.y, item, touchRadius)) return true;
    const corners = getBoxCorners(item);
    if (isClosedLasso) {
      for (const c of corners) if (isPointInPolygon(c.x, c.y, lassoPts)) return true;
      if (isPointInPolygon((corners[0].x + corners[2].x) * 0.5, (corners[0].y + corners[2].y) * 0.5, lassoPts)) return true;
    }
    for (let i = 1; i < lassoPts.length; i++) for (let e = 0; e < 4; e++) if (segmentsIntersect(lassoPts[i - 1].x, lassoPts[i - 1].y, lassoPts[i].x, lassoPts[i].y, corners[e].x, corners[e].y, corners[(e + 1) % 4].x, corners[(e + 1) % 4].y)) return true;
    return false;
  }
  const pts = item.points || []; if (!pts.length) return false;
  const hitSq = (touchRadius + (item.size || 6) * (item.type === 'highlighter' ? 1.4 : 0.65)) ** 2;
  if (isClosedLasso) for (const p of pts) if (isPointInPolygon(p.x, p.y, lassoPts)) return true;
  if (item.fill && item.fill !== 'none' && pts.length > 2) for (const lp of lassoPts) if (isPointInPolygon(lp.x, lp.y, pts)) return true;
  if (pts.length === 1) { for (let i = 1; i < lassoPts.length; i++) if (distToSegmentSq(pts[0].x, pts[0].y, lassoPts[i - 1].x, lassoPts[i - 1].y, lassoPts[i].x, lassoPts[i].y) <= hitSq) return true; return false; }
  const segCount = item.closed && pts.length > 2 ? pts.length : pts.length - 1;
  for (let i = 0; i < segCount; i++) {
    const p1 = pts[i], p2 = pts[(i + 1) % pts.length];
    if (distToSegmentSq(lassoPts[0].x, lassoPts[0].y, p1.x, p1.y, p2.x, p2.y) <= hitSq) return true;
    for (let j = 1; j < lassoPts.length; j++) { const l1 = lassoPts[j - 1], l2 = lassoPts[j]; if (segmentsIntersect(p1.x, p1.y, p2.x, p2.y, l1.x, l1.y, l2.x, l2.y) || distToSegmentSq(l2.x, l2.y, p1.x, p1.y, p2.x, p2.y) <= hitSq) return true; }
  }
  return false;
}

function expandSelectionWithGroups(idSet, allStrokes) {
  if (!idSet || !idSet.size) return new Set();
  const gids = new Set();
  for (const s of allStrokes) if (idSet.has(s.id) && s.groupId) gids.add(s.groupId);
  if (!gids.size) return new Set(idSet);
  const out = new Set(idSet);
  for (const s of allStrokes) if (s.groupId && gids.has(s.groupId)) out.add(s.id);
  return out;
}

function translateItem(item, dx, dy) {
  const moved = isBoxType(item) ? { ...item, x: item.x + dx, y: item.y + dy } : { ...item, points: item.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) };
  moved.bounds = computeBounds(moved); return moved;
}

function scaleItem(item, anchorX, anchorY, sx, sy) {
  if (item.type === 'image' || item.type === 'coord-grid') {
    const newW = Math.max(20, item.w * Math.abs(sx)), newH = Math.max(20, item.h * Math.abs(sy));
    const scaled = { ...item, x: anchorX + (item.x + item.w * 0.5 - anchorX) * sx - newW * 0.5, y: anchorY + (item.y + item.h * 0.5 - anchorY) * sy - newH * 0.5, w: newW, h: newH };
    scaled.bounds = computeBounds(scaled); return scaled;
  }
  if (item.type === 'text') {
    const oldDims = measureTextBox(item.text, item.fontSize || 24), newFontSize = Math.max(10, Math.min(240, (item.fontSize || 24) * Math.max(0.2, (Math.abs(sx) + Math.abs(sy)) * 0.5))), newDims = measureTextBox(item.text, newFontSize);
    const scaled = { ...item, x: anchorX + (item.x + oldDims.w * 0.5 - anchorX) * sx - newDims.w * 0.5, y: anchorY + (item.y + oldDims.h * 0.5 - anchorY) * sy - newDims.h * 0.5, fontSize: newFontSize };
    scaled.bounds = computeBounds(scaled); return scaled;
  }
  const scaled = { ...item, points: item.points.map((p) => ({ ...p, x: anchorX + (p.x - anchorX) * sx, y: anchorY + (p.y - anchorY) * sy })) };
  scaled.bounds = computeBounds(scaled); return scaled;
}

function rotateItem(item, pivotX, pivotY, deltaAngle) {
  const cos = Math.cos(deltaAngle), sin = Math.sin(deltaAngle);
  if (isBoxType(item)) {
    const dims = item.type === 'text' ? measureTextBox(item.text, item.fontSize || 24) : { w: item.w, h: item.h };
    const dx = item.x + dims.w * 0.5 - pivotX, dy = item.y + dims.h * 0.5 - pivotY;
    const rotated = { ...item, x: pivotX + dx * cos - dy * sin - dims.w * 0.5, y: pivotY + dx * sin + dy * cos - dims.h * 0.5, rotation: (item.rotation || 0) + deltaAngle };
    rotated.bounds = computeBounds(rotated); return rotated;
  }
  const rotated = { ...item, points: item.points.map((p) => { const dx = p.x - pivotX, dy = p.y - pivotY; return { ...p, x: pivotX + dx * cos - dy * sin, y: pivotY + dx * sin + dy * cos }; }) };
  rotated.bounds = computeBounds(rotated); return rotated;
}

function samplePolyline(vertices, stepsPerSegment = 18) {
  const out = [];
  for (let i = 0; i < vertices.length - 1; i++) {
    const a = vertices[i], b = vertices[i + 1];
    for (let s = 0; s < stepsPerSegment; s++) { const t = s / stepsPerSegment; out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, p: 0.56 }); }
  }
  const last = vertices[vertices.length - 1]; out.push({ x: last.x, y: last.y, p: 0.56 }); return out;
}

function buildShapePoints(shapeMode, start, end, shiftKey = false) {
  let dx = end.x - start.x, dy = end.y - start.y;
  if (shapeMode === 'rect') {
    if (shiftKey) { const side = Math.max(Math.abs(dx), Math.abs(dy)); dx = (dx < 0 ? -1 : 1) * side; dy = (dy < 0 ? -1 : 1) * side; }
    const x1 = Math.min(start.x, start.x + dx), x2 = Math.max(start.x, start.x + dx), y1 = Math.min(start.y, start.y + dy), y2 = Math.max(start.y, start.y + dy);
    return samplePolyline([{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }, { x: x1, y: y1 }], 18);
  }
  if (shapeMode === 'circle') {
    if (shiftKey) { const side = Math.max(Math.abs(dx), Math.abs(dy)); dx = (dx < 0 ? -1 : 1) * side; dy = (dy < 0 ? -1 : 1) * side; }
    const cx = start.x + dx * 0.5, cy = start.y + dy * 0.5, rx = Math.max(1, Math.abs(dx) * 0.5), ry = Math.max(1, Math.abs(dy) * 0.5);
    return Array.from({ length: 72 }, (_, i) => { const a = (i / 72) * Math.PI * 2; return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry, p: 0.56 }; });
  }
  if (shapeMode === 'arrow') {
    let tx = end.x, ty = end.y; const rawLen = Math.hypot(tx - start.x, ty - start.y);
    if (rawLen < 2) return [{ x: start.x, y: start.y, p: 0.56 }, { x: tx, y: ty, p: 0.56 }];
    if (shiftKey) { const snap = Math.PI / 12, angle = Math.round(Math.atan2(ty - start.y, tx - start.x) / snap) * snap; tx = start.x + Math.cos(angle) * rawLen; ty = start.y + Math.sin(angle) * rawLen; }
    const finalLen = Math.hypot(tx - start.x, ty - start.y) || 1, ux = (tx - start.x) / finalLen, uy = (ty - start.y) / finalLen, px = -uy, py = ux;
    const headLen = Math.max(14, Math.min(44, finalLen * 0.18)), wingSpread = headLen * 0.52, tipPt = { x: tx, y: ty };
    return samplePolyline([start, tipPt, { x: tx - ux * headLen + px * wingSpread, y: ty - uy * headLen + py * wingSpread }, tipPt, { x: tx - ux * headLen - px * wingSpread, y: ty - uy * headLen - py * wingSpread }], 18);
  }
  return [{ x: start.x, y: start.y, p: 0.56 }, { x: end.x, y: end.y, p: 0.56 }];
}

function rdpSimplify(points, epsilon) {
  if (points.length <= 2) return points;
  let maxDistSq = 0, maxIdx = 0; const first = points[0], last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) { const dSq = distToSegmentSq(points[i].x, points[i].y, first.x, first.y, last.x, last.y); if (dSq > maxDistSq) { maxDistSq = dSq; maxIdx = i; } }
  return Math.sqrt(maxDistSq) > epsilon ? rdpSimplify(points.slice(0, maxIdx + 1), epsilon).slice(0, -1).concat(rdpSimplify(points.slice(maxIdx), epsilon)) : [first, last];
}

function recognizeHeldShape(points) {
  if (!points || points.length < 8) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, pathLen = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]; if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y; if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
    if (i > 0) pathLen += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
  }
  const w = maxX - minX, h = maxY - minY, diag = Math.hypot(w, h);
  if (diag < 18 || pathLen < 20) return null;
  const first = points[0], last = points[points.length - 1], chord = Math.hypot(last.x - first.x, last.y - first.y);

  if (chord > 16 && chord / pathLen > 0.89) {
    let maxDevSq = 0;
    for (let i = 1; i < points.length - 1; i++) maxDevSq = Math.max(maxDevSq, distToSegmentSq(points[i].x, points[i].y, first.x, first.y, last.x, last.y));
    if (Math.sqrt(maxDevSq) < Math.max(10, chord * 0.08)) {
      let x2 = last.x, y2 = last.y; const angle = Math.abs(Math.atan2(y2 - first.y, x2 - first.x)), snapRad = (6 * Math.PI) / 180;
      if (angle < snapRad || Math.abs(angle - Math.PI) < snapRad) y2 = first.y; else if (Math.abs(angle - Math.PI / 2) < snapRad) x2 = first.x;
      return { label: 'Line', points: samplePolyline([first, { x: x2, y: y2 }], 28) };
    }
  }

  let tipIdx = 0, maxDistFromStart = 0;
  for (let i = 1; i < points.length; i++) { const d = Math.hypot(points[i].x - first.x, points[i].y - first.y); if (d > maxDistFromStart) { maxDistFromStart = d; tipIdx = i; } }
  if (tipIdx >= 4 && tipIdx <= points.length - 3 && maxDistFromStart > 28 && chord > maxDistFromStart * 0.45) {
    const tip = points[tipIdx]; let preLen = 0, postLen = 0, maxHeadRadius = 0, goesBackTowardStart = false;
    for (let i = 1; i <= tipIdx; i++) preLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    const uxRaw = (tip.x - first.x) / maxDistFromStart, uyRaw = (tip.y - first.y) / maxDistFromStart;
    for (let i = tipIdx + 1; i < points.length; i++) {
      postLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
      maxHeadRadius = Math.max(maxHeadRadius, Math.hypot(points[i].x - tip.x, points[i].y - tip.y));
      if ((points[i].x - tip.x) * -uxRaw + (points[i].y - tip.y) * -uyRaw > Math.max(6, maxDistFromStart * 0.05)) goesBackTowardStart = true;
    }
    if (maxDistFromStart / Math.max(1, preLen) > 0.85 && goesBackTowardStart && postLen >= Math.max(12, maxDistFromStart * 0.08) && maxHeadRadius >= Math.max(8, maxDistFromStart * 0.06) && maxHeadRadius <= maxDistFromStart * 0.55) {
      let tx = tip.x, ty = tip.y; const angle = Math.abs(Math.atan2(ty - first.y, tx - first.x)), snapRad = (6 * Math.PI) / 180;
      if (angle < snapRad || Math.abs(angle - Math.PI) < snapRad) ty = first.y; else if (Math.abs(angle - Math.PI / 2) < snapRad) tx = first.x;
      const finalLen = Math.hypot(tx - first.x, ty - first.y) || 1, ux = (tx - first.x) / finalLen, uy = (ty - first.y) / finalLen, px = -uy, py = ux;
      const headLen = Math.max(14, Math.min(46, Math.max(maxHeadRadius * 0.9, finalLen * 0.16))), wingSpread = headLen * 0.52, tipPt = { x: tx, y: ty };
      return { label: 'Arrow', points: samplePolyline([first, tipPt, { x: tx - ux * headLen + px * wingSpread, y: ty - uy * headLen + py * wingSpread }, tipPt, { x: tx - ux * headLen - px * wingSpread, y: ty - uy * headLen - py * wingSpread }], 18) };
    }
  }

  const isClosed = chord < Math.max(32, diag * 0.28) && pathLen > diag * 1.75;
  if (isClosed && w > 12 && h > 12) {
    const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, rx = w * 0.5, ry = h * 0.5;
    let radialErrSum = 0, rectErrSum = 0;
    for (const p of points) { radialErrSum += Math.abs(Math.hypot((p.x - cx) / rx, (p.y - cy) / ry) - 1); rectErrSum += Math.min(Math.abs(p.x - minX), Math.abs(p.x - maxX), Math.abs(p.y - minY), Math.abs(p.y - maxY)); }
    const meanRadialErr = radialErrSum / points.length, meanRectErr = rectErrSum / points.length / Math.min(w, h), cornerThreshold = Math.min(w, h) * 0.17;
    let cornersHit = 0;
    for (const bc of [{ x: minX, y: minY }, { x: maxX, y: minY }, { x: maxX, y: maxY }, { x: minX, y: maxY }]) if (points.some((p) => Math.hypot(p.x - bc.x, p.y - bc.y) <= cornerThreshold)) cornersHit++;
    const verts = rdpSimplify(points, Math.max(6, diag * 0.068)).slice();
    if (verts.length > 2 && Math.hypot(verts[0].x - verts[verts.length - 1].x, verts[0].y - verts[verts.length - 1].y) < Math.max(20, diag * 0.22)) verts.pop();

    if (meanRadialErr < 0.24 && (cornersHit <= 1 || (cornersHit === 2 && meanRadialErr < meanRectErr * 1.25))) {
      const isCircle = w / h >= 0.76 && w / h <= 1.32, fRx = isCircle ? (rx + ry) * 0.5 : rx, fRy = isCircle ? (rx + ry) * 0.5 : ry;
      return { label: isCircle ? 'Circle' : 'Ellipse', points: Array.from({ length: 72 }, (_, i) => { const a = (i / 72) * Math.PI * 2; return { x: cx + Math.cos(a) * fRx, y: cy + Math.sin(a) * fRy, p: 0.56 }; }), closed: true };
    }
    if (verts.length === 3) return { label: 'Triangle', points: samplePolyline([verts[0], verts[1], verts[2], verts[0]], 20), closed: true };
    if (cornersHit >= 3 || (verts.length === 4 && meanRectErr < 0.12)) {
      const isSquare = w / h >= 0.82 && w / h <= 1.22;
      let left = minX, right = maxX, top = minY, bottom = maxY;
      if (isSquare) { const side = (w + h) * 0.5; left = cx - side * 0.5; right = cx + side * 0.5; top = cy - side * 0.5; bottom = cy + side * 0.5; }
      return { label: isSquare ? 'Square' : 'Rectangle', points: samplePolyline([{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }, { x: left, y: top }], 18), closed: true };
    }
    if (verts.length >= 3 && verts.length <= 6) return { label: 'Polygon', points: samplePolyline([...verts, verts[0]], 16), closed: true };
  }

  if (!isClosed && w > 18 && h > 18) {
    const simpU = rdpSimplify(points, Math.max(8, diag * 0.08));
    if (first.x - minX < w * 0.3 && first.y - minY < h * 0.35 && maxX - last.x < w * 0.3 && last.y - minY < h * 0.35 && Math.abs(first.y - last.y) < h * 0.38 && simpU.length >= 4 && simpU.length <= 6 && points.some((p) => p.x - minX < w * 0.25 && maxY - p.y < h * 0.25) && points.some((p) => maxX - p.x < w * 0.25 && maxY - p.y < h * 0.25)) {
      const topY = (first.y + last.y) * 0.5;
      return { label: 'Container', points: samplePolyline([{ x: minX, y: topY }, { x: minX, y: maxY }, { x: maxX, y: maxY }, { x: maxX, y: topY }], 20) };
    }
  }

  if (!isClosed && chord > 14) {
    const ctrlPts = rdpSimplify(points, Math.max(10, diag * 0.075));
    if (ctrlPts.length >= 3 && ctrlPts.length <= 8) {
      const smoothPts = [], padded = [ctrlPts[0], ...ctrlPts, ctrlPts[ctrlPts.length - 1]], segs = padded.length - 3;
      for (let s = 0; s < segs; s++) {
        const [p0, p1, p2, p3] = [padded[s], padded[s + 1], padded[s + 2], padded[s + 3]], subSteps = Math.max(6, Math.round(48 / segs));
        for (let k = 0; k < subSteps; k++) {
          const t = k / subSteps, t2 = t * t, t3 = t2 * t;
          smoothPts.push({ x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3), y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3), p: 0.55 });
        }
      }
      smoothPts.push({ x: last.x, y: last.y, p: 0.55 }); return { label: 'Curve', points: smoothPts };
    }
  }
  return null;
}

// Rendering Helpers (Natural Ink, Pencil, Coord Grid, Fills, PDF)
const hatchPatternCache = new Map(), pencilPatternCache = new Map();

function getHatchPattern(ctx, colorHex) {
  if (hatchPatternCache.has(colorHex)) return hatchPatternCache.get(colorHex);
  const c = document.createElement('canvas'); c.width = 14; c.height = 14; const g = c.getContext('2d');
  g.strokeStyle = colorHex; g.globalAlpha = 0.36; g.lineWidth = 1.6;
  g.beginPath(); g.moveTo(-2, 14); g.lineTo(14, -2); g.moveTo(0, 16); g.lineTo(16, 0); g.stroke();
  const pat = ctx.createPattern(c, 'repeat'); hatchPatternCache.set(colorHex, pat); return pat;
}

function getPencilPattern(ctx, colorHex) {
  if (pencilPatternCache.has(colorHex)) return pencilPatternCache.get(colorHex);
  const size = 28, c = document.createElement('canvas'); c.width = size; c.height = size; const g = c.getContext('2d'); g.fillStyle = colorHex;
  let seed = 1337; const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const r = rand(); if (r > 0.24) { g.globalAlpha = 0.35 + (r - 0.24) * 0.85; g.fillRect(x, y, 1, 1); } }
  const pat = ctx.createPattern(c, 'repeat'); pencilPatternCache.set(colorHex, pat); return pat;
}

function buildNaturalRibbon(pts, baseSize) {
  const n = pts.length; if (n < 2) return null;
  const left = [], right = [];
  for (let i = 0; i < n; i++) {
    const curr = pts[i], prev = pts[Math.max(0, i - 1)], next = pts[Math.min(n - 1, i + 1)];
    let dx = next.x - prev.x, dy = next.y - prev.y; const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
    const segDist = i > 0 ? Math.hypot(curr.x - prev.x, curr.y - prev.y) : 0;
    const vel = Math.max(0.68, Math.min(1.18, 1.12 - segDist * 0.012)), press = 0.65 + (typeof curr.p === 'number' ? curr.p : 0.55) * 0.72;
    let taper = 1; const tLen = Math.min(6, Math.floor(n / 3));
    if (tLen > 0) { if (i < tLen) taper = 0.35 + 0.65 * (i / tLen); else if (i > n - 1 - tLen) taper = 0.35 + 0.65 * ((n - 1 - i) / tLen); }
    const r = Math.max(0.8, baseSize * 0.5 * vel * press * taper);
    left.push({ x: curr.x - dy * r, y: curr.y + dx * r }); right.push({ x: curr.x + dy * r, y: curr.y - dx * r });
  }
  return { left, right };
}

function drawCoordinateGrid(ctx, item, themeId) {
  const w = Math.max(20, item.w), h = Math.max(20, item.h), colorHex = getAdaptiveColor(item.colorId, themeId);
  const axisWidth = Math.max(2.4, (item.size || 4) * 0.7), gridWidth = Math.max(1, axisWidth * 0.35);
  const arrowSize = Math.max(8, Math.min(18, Math.min(w, h) * 0.085)), tail = Math.min(14, Math.min(w, h) * 0.06);
  const left = -w * 0.5, right = w * 0.5, top = -h * 0.5, bottom = h * 0.5;
  const ox = left + tail, oy = bottom - tail, quadW = Math.max(10, right - arrowSize * 1.15 - ox), quadH = Math.max(10, oy - (top + arrowSize * 1.15));
  const step = Math.max(10, Math.min(quadW, quadH) / Math.max(3, Math.min(10, Math.round(Math.min(quadW, quadH) / 42))));

  ctx.save(); ctx.translate(item.x + w * 0.5, item.y + h * 0.5); if (item.rotation) ctx.rotate(item.rotation);
  ctx.strokeStyle = colorHex; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const numCols = Math.floor(quadW / step + 0.001), numRows = Math.floor(quadH / step + 0.001);
  ctx.lineWidth = gridWidth; ctx.globalAlpha = 0.42; ctx.beginPath();
  for (let c = 1; c <= numCols; c++) { const gx = ox + c * step; ctx.moveTo(gx, oy); ctx.lineTo(gx, oy - numRows * step); }
  for (let r = 1; r <= numRows; r++) { const gy = oy - r * step; ctx.moveTo(ox, gy); ctx.lineTo(ox + numCols * step, gy); }
  ctx.stroke();
  ctx.globalAlpha = 1; ctx.lineWidth = axisWidth; ctx.beginPath();
  ctx.moveTo(ox, bottom); ctx.lineTo(ox, top); ctx.moveTo(left, oy); ctx.lineTo(right, oy);
  ctx.moveTo(ox - arrowSize * 0.55, top + arrowSize * 0.85); ctx.lineTo(ox, top); ctx.lineTo(ox + arrowSize * 0.55, top + arrowSize * 0.85);
  ctx.moveTo(right - arrowSize * 0.85, oy - arrowSize * 0.55); ctx.lineTo(right, oy); ctx.lineTo(right - arrowSize * 0.85, oy + arrowSize * 0.55);
  ctx.stroke(); ctx.restore();
}

function drawStroke(ctx, item, themeId, imageCache) {
  if (item.type === 'coord-grid') { drawCoordinateGrid(ctx, item, themeId); return; }
  if (item.type === 'image') {
    const img = imageCache?.get(item.id); ctx.save(); ctx.translate(item.x + item.w * 0.5, item.y + item.h * 0.5); if (item.rotation) ctx.rotate(item.rotation);
    if (img && img.complete && img.naturalWidth > 0) ctx.drawImage(img, -item.w * 0.5, -item.h * 0.5, item.w, item.h);
    else { ctx.fillStyle = isDarkTheme(themeId) ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)'; ctx.fillRect(-item.w * 0.5, -item.h * 0.5, item.w, item.h); }
    ctx.restore(); return;
  }
  if (item.type === 'text') {
    const fontSize = item.fontSize || 24, dims = measureTextBox(item.text, fontSize);
    ctx.save(); ctx.translate(item.x + dims.w * 0.5, item.y + dims.h * 0.5); if (item.rotation) ctx.rotate(item.rotation);
    ctx.font = `500 ${fontSize}px ${TEXT_FONT_FAMILY}`; ctx.fillStyle = getAdaptiveColor(item.colorId, themeId); ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    for (let i = 0; i < dims.lines.length; i++) ctx.fillText(dims.lines[i], -dims.w * 0.5 + 2, -dims.h * 0.5 + i * dims.lineHeight);
    ctx.restore(); return;
  }
  const pts = item.points; if (!pts || !pts.length) return;
  const colorHex = getAdaptiveColor(item.colorId, themeId);

  if (item.type === 'pencil') {
    const baseSize = Math.max(1.8, (item.size || 4) * 1.05), pattern = getPencilPattern(ctx, colorHex);
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (pts.length === 1) { ctx.globalAlpha = 0.82; ctx.fillStyle = pattern || colorHex; ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, baseSize * 0.5, 0, Math.PI * 2); ctx.fill(); ctx.restore(); return; }
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) ctx.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) * 0.5, (pts[i].y + pts[i + 1].y) * 0.5);
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.globalAlpha = 0.84; ctx.strokeStyle = pattern || colorHex; ctx.lineWidth = baseSize; ctx.stroke();
    ctx.globalAlpha = 0.3; ctx.strokeStyle = colorHex; ctx.lineWidth = Math.max(1, baseSize * 0.52); ctx.stroke();
    ctx.restore(); return;
  }

  const isHL = item.type === 'highlighter', baseSize = isHL ? (item.size || 6) * 3.1 : item.size || 6, dash = item.dash || 'solid', fill = item.fill || 'none', isClosed = Boolean(item.closed);
  ctx.save(); ctx.globalAlpha = isHL ? 0.34 : 1; ctx.strokeStyle = colorHex; ctx.fillStyle = colorHex; ctx.lineCap = 'round'; ctx.lineJoin = 'round';

  if (!isHL && fill !== 'none' && pts.length > 2) {
    ctx.save(); ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y); ctx.closePath();
    if (fill === 'semi') { ctx.globalAlpha = 0.22; ctx.fillStyle = colorHex; ctx.fill(); }
    else if (fill === 'solid') { ctx.globalAlpha = 0.92; ctx.fillStyle = colorHex; ctx.fill(); }
    else if (fill === 'pattern') { ctx.globalAlpha = 1; const pat = getHatchPattern(ctx, colorHex); if (pat) { ctx.fillStyle = pat; ctx.fill(); } }
    ctx.restore();
  }
  if (pts.length === 1) { ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, baseSize * 0.5, 0, Math.PI * 2); ctx.fill(); ctx.restore(); return; }
  if (!isHL && dash === 'draw' && !isClosed && pts.length >= 3) {
    const ribbon = buildNaturalRibbon(pts, baseSize);
    if (ribbon) {
      const { left, right } = ribbon; ctx.beginPath(); ctx.moveTo(left[0].x, left[0].y);
      for (let i = 1; i < left.length - 1; i++) ctx.quadraticCurveTo(left[i].x, left[i].y, (left[i].x + left[i + 1].x) * 0.5, (left[i].y + left[i + 1].y) * 0.5);
      ctx.lineTo(left[left.length - 1].x, left[left.length - 1].y); ctx.lineTo(right[right.length - 1].x, right[right.length - 1].y);
      for (let i = right.length - 2; i > 0; i--) ctx.quadraticCurveTo(right[i].x, right[i].y, (right[i].x + right[i - 1].x) * 0.5, (right[i].y + right[i - 1].y) * 0.5);
      ctx.lineTo(right[0].x, right[0].y); ctx.closePath(); ctx.fill(); ctx.restore(); return;
    }
  }
  ctx.lineWidth = baseSize;
  if (!isHL) ctx.setLineDash(dash === 'dashed' ? [baseSize * 2.6, baseSize * 2.1] : dash === 'dotted' ? [0.1, baseSize * 2.0] : []);
  ctx.beginPath();
  if (isClosed && pts.length > 2) {
    ctx.moveTo((pts[pts.length - 1].x + pts[0].x) * 0.5, (pts[pts.length - 1].y + pts[0].y) * 0.5);
    for (let i = 0; i < pts.length; i++) { const next = pts[(i + 1) % pts.length]; ctx.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + next.x) * 0.5, (pts[i].y + next.y) * 0.5); }
    ctx.closePath();
  } else {
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) ctx.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) * 0.5, (pts[i].y + pts[i + 1].y) * 0.5);
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
  }
  ctx.stroke(); ctx.restore();
}

function drawGrid(ctx, cam, width, height, gridMode, themeObj) {
  if (gridMode === 'none') return;
  let step = 32; while (step * cam.zoom < 14) step *= 2; while (step * cam.zoom > 84) step /= 2;
  const worldLeft = -cam.x / cam.zoom, worldTop = -cam.y / cam.zoom, worldRight = worldLeft + width / cam.zoom, worldBottom = worldTop + height / cam.zoom;
  const startX = Math.floor(worldLeft / step) * step, startY = Math.floor(worldTop / step) * step;
  ctx.save();
  if (gridMode === 'dots') {
    ctx.fillStyle = themeObj.gridDot; const r = Math.max(1, Math.min(2, cam.zoom * 1.15));
    for (let wx = startX; wx <= worldRight; wx += step) { const sx = wx * cam.zoom + cam.x; for (let wy = startY; wy <= worldBottom; wy += step) ctx.fillRect(sx - r * 0.5, wy * cam.zoom + cam.y - r * 0.5, r, r); }
  } else if (gridMode === 'lines') {
    const majorStep = step * 4; ctx.lineWidth = 1;
    for (let wx = startX; wx <= worldRight; wx += step) { const sx = Math.round(wx * cam.zoom + cam.x) + 0.5; ctx.strokeStyle = Math.abs(wx % majorStep) < 0.001 ? themeObj.gridMajorLine : themeObj.gridLine; ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, height); ctx.stroke(); }
    for (let wy = startY; wy <= worldBottom; wy += step) { const sy = Math.round(wy * cam.zoom + cam.y) + 0.5; ctx.strokeStyle = Math.abs(wy % majorStep) < 0.001 ? themeObj.gridMajorLine : themeObj.gridLine; ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(width, sy); ctx.stroke(); }
  }
  ctx.restore();
}

function buildPdfBytesFromJpeg(jpegDataUrl, imgWidth, imgHeight) {
  const imgBytes = dataUrlToUint8Array(jpegDataUrl), pageW = Math.max(300, Math.round(imgWidth * 0.75)), pageH = Math.max(200, Math.round(imgHeight * 0.75));
  const encoder = new TextEncoder(), chunks = [], offsets = [0]; let byteLen = 0;
  const pushStr = (s) => { const b = encoder.encode(s); chunks.push(b); byteLen += b.length; };
  const pushBytes = (b) => { chunks.push(b); byteLen += b.length; };
  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');
  offsets.push(byteLen); pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  offsets.push(byteLen); pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  offsets.push(byteLen); pushStr(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`);
  offsets.push(byteLen); pushStr(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`);
  pushBytes(imgBytes); pushStr('\nendstream\nendobj\n');
  const cs = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(byteLen); pushStr(`5 0 obj\n<< /Length ${cs.length} >>\nstream\n${cs}endstream\nendobj\n`);
  const xrefStart = byteLen; pushStr(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i++) pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);
  const total = new Uint8Array(byteLen); let pos = 0; for (const c of chunks) { total.set(c, pos); pos += c.length; } return total;
}

// MacDock & Icons
const DockSpringContext = createContext(null);

function MacDock({ children, uiDropShadow, position = 'top' }) {
  const containerRef = useRef(null), itemsMapRef = useRef(new Map()), pointerRef = useRef({ x: -9999, y: -9999, active: false }), rafRef = useRef(null);
  const [isTouchDevice, setIsTouchDevice] = useState(false), [fitScale, setFitScale] = useState(1);
  const isVertical = position === 'left' || position === 'right';

  useEffect(() => {
    const checkEnv = () => {
      setIsTouchDevice(typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
      const vh = typeof window !== 'undefined' ? window.innerHeight : 900, vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      setFitScale(isVertical ? Math.max(0.45, Math.min(1, (vh - 36) / 450)) : Math.max(0.42, Math.min(1, (vw - 36) / 820)));
    };
    checkEnv(); window.addEventListener('resize', checkEnv); return () => window.removeEventListener('resize', checkEnv);
  }, [isVertical]);

  const registerItem = useCallback((id, el, baseWidth, baseHeight) => {
    if (!el) { itemsMapRef.current.delete(id); return; }
    const ex = itemsMapRef.current.get(id);
    itemsMapRef.current.set(id, { el, baseW: baseWidth, baseH: baseHeight, scale: ex ? ex.scale : 1, vel: ex ? ex.vel : 0 });
  }, []);

  useEffect(() => {
    const baseMarginX = isVertical ? 0 : Math.max(0.5, 2 * fitScale);
    if (isTouchDevice) {
      itemsMapRef.current.forEach((it) => {
        it.scale = 1; it.vel = 0; it.el.style.width = `${it.baseW}px`; it.el.style.height = `${it.baseH}px`;
        it.el.style.transform = ''; it.el.style.zIndex = ''; it.el.style.marginLeft = `${baseMarginX}px`; it.el.style.marginRight = `${baseMarginX}px`; it.el.style.marginTop = '0px'; it.el.style.marginBottom = '0px';
      });
      return;
    }
    const STIFF = 350, DAMP = 28, MASS = 0.5, RAD = 150 * Math.max(0.75, fitScale), CROSS = isVertical ? 160 : 125, MAX_S = isVertical ? 1.8 : fitScale < 0.85 ? 1.75 : 2.15;
    let lastTime = performance.now();
    const step = (now) => {
      rafRef.current = requestAnimationFrame(step);
      const dt = Math.min(0.032, (now - lastTime) / 1000); lastTime = now;
      const { x: px, y: py, active } = pointerRef.current;
      const crossDist = active ? (position === 'top' ? py : position === 'bottom' ? window.innerHeight - py : position === 'left' ? px : window.innerWidth - px) : 9999;
      const clampedCross = active && crossDist >= 0 && crossDist <= CROSS ? Math.max(0, Math.min(1, Math.cos(((Math.max(0, crossDist - 24) / (CROSS - 24)) * Math.PI) / 2))) : 0;
      itemsMapRef.current.forEach((it) => {
        let target = 1;
        if (clampedCross > 0.005) {
          const r = it.el.getBoundingClientRect(), d = isVertical ? Math.hypot(px - (r.left + r.width * 0.5), py - (r.top + r.height * 0.5)) : Math.abs(px - (r.left + r.width * 0.5));
          if (d < RAD) target = 1 + (MAX_S - 1) * 0.5 * (1 + Math.cos((d / RAD) * Math.PI)) * clampedCross;
        }
        it.vel += ((-STIFF * (it.scale - target) - DAMP * it.vel) / MASS) * dt; it.scale += it.vel * dt;
        if (Math.abs(it.scale - target) < 0.001 && Math.abs(it.vel) < 0.001) { it.scale = target; it.vel = 0; }
        const s = Math.max(1, it.scale);
        if (isVertical) {
          it.el.style.width = `${it.baseW}px`; it.el.style.height = `${it.baseH}px`; it.el.style.margin = '0px';
          it.el.style.transform = s > 1.002 ? `scale(${s.toFixed(3)})` : ''; it.el.style.zIndex = s > 1.05 ? String(Math.round(s * 20)) : '';
        } else {
          it.el.style.transform = ''; it.el.style.zIndex = ''; it.el.style.width = `${(it.baseW * s).toFixed(2)}px`; it.el.style.height = `${(it.baseH * s).toFixed(2)}px`;
          const ex = Number(((s - 1) * 4 * fitScale).toFixed(2));
          it.el.style.marginLeft = `${(baseMarginX + ex).toFixed(2)}px`; it.el.style.marginRight = `${(baseMarginX + ex).toFixed(2)}px`; it.el.style.marginTop = '0px'; it.el.style.marginBottom = '0px';
        }
      });
    };
    const onMove = (e) => { if (e.pointerType !== 'touch') pointerRef.current = { x: e.clientX, y: e.clientY, active: true }; };
    const onLeave = () => { pointerRef.current.active = false; };
    window.addEventListener('pointermove', onMove, { passive: true }); document.addEventListener('mouseleave', onLeave); rafRef.current = requestAnimationFrame(step);
    return () => { window.removeEventListener('pointermove', onMove); document.removeEventListener('mouseleave', onLeave); if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [isTouchDevice, position, isVertical, fitScale]);

  const outerPosClass = position === 'top' ? 'fixed top-2 left-0 right-0 z-30 flex justify-center pointer-events-none px-4' : position === 'bottom' ? 'fixed bottom-2 left-0 right-0 z-30 flex justify-center pointer-events-none px-4' : position === 'right' ? 'fixed right-2 top-0 bottom-0 z-30 flex items-center pointer-events-none py-4' : 'fixed left-2 top-0 bottom-0 z-30 flex items-center pointer-events-none py-4';
  const innerLayoutClass = isVertical ? 'pointer-events-auto grid grid-cols-2 gap-x-1.5 gap-y-1 py-1 px-1 justify-items-center items-center overflow-visible' : `pointer-events-auto flex flex-row flex-nowrap py-1 px-1 overflow-visible ${position === 'bottom' ? 'items-end' : 'items-start'}`;

  return (
    <DockSpringContext.Provider value={{ registerItem, isTouchDevice, position, isVertical, fitScale }}>
      <div ref={containerRef} className={outerPosClass}><div className={innerLayoutClass} style={{ filter: uiDropShadow }}>{children}</div></div>
    </DockSpringContext.Provider>
  );
}

function MacDockItem({ id, onClick, onHoverEnter, onHoverLeave, buttonRef, suppressTooltip = false, active = false, disabled = false, label, shortcut, isDark, iconColor, accentDotColor, baseWidth = 26, baseHeight = 26, children }) {
  const dock = useContext(DockSpringContext), btnRef = useRef(null), [hovered, setHovered] = useState(false);
  const pos = dock?.position || 'top', isVertical = dock?.isVertical || false, scale = dock?.fitScale ?? 1;
  const w = isVertical ? Math.max(12, Math.round(Math.min(baseWidth, baseWidth > 28 ? 30 : 22) * scale)) : Math.max(12, Math.round(baseWidth * scale));
  const h = isVertical ? Math.max(12, Math.round(Math.min(baseHeight, 22) * scale)) : Math.max(12, Math.round(baseHeight * scale));
  const marginX = isVertical ? 0 : Math.max(0.5, 2 * scale);

  useEffect(() => { if (dock && btnRef.current) dock.registerItem(id, btnRef.current, w, h); return () => { if (dock) dock.registerItem(id, null, w, h); }; }, [dock, id, w, h]);
  const setRefs = useCallback((el) => { btnRef.current = el; if (buttonRef) buttonRef.current = el; }, [buttonRef]);
  const resolvedColor = iconColor || (isDark ? 'rgba(255,255,255,0.88)' : 'rgba(15,23,42,0.85)'), dotColor = accentDotColor || resolvedColor;
  const transformOrigin = pos === 'top' ? 'top center' : pos === 'bottom' ? 'bottom center' : pos === 'right' ? 'right center' : 'left center';
  const dotPosClass = pos === 'top' ? '-bottom-1.5 left-1/2 -translate-x-1/2' : pos === 'bottom' ? '-top-1.5 left-1/2 -translate-x-1/2' : pos === 'right' ? '-left-1.5 top-1/2 -translate-y-1/2' : '-right-1.5 top-1/2 -translate-y-1/2';
  const tooltipPosClass = pos === 'top' ? 'top-full mt-2.5 left-1/2 -translate-x-1/2' : pos === 'bottom' ? 'bottom-full mb-2.5 left-1/2 -translate-x-1/2' : pos === 'right' ? 'right-full mr-2.5 top-1/2 -translate-y-1/2' : 'left-full ml-2.5 top-1/2 -translate-y-1/2';

  return (
    <button
      ref={setRefs} type="button" disabled={disabled} onClick={onClick}
      onMouseEnter={(e) => { setHovered(true); onHoverEnter?.(e); }} onMouseLeave={(e) => { setHovered(false); onHoverLeave?.(e); }}
      aria-label={label} className={`relative shrink-0 flex items-center justify-center bg-transparent border-0 outline-none select-none ${disabled ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'}`}
      style={{ width: `${w}px`, height: `${h}px`, marginLeft: `${marginX}px`, marginRight: `${marginX}px`, color: resolvedColor, transformOrigin, filter: active || hovered ? `drop-shadow(0 0 6px ${resolvedColor}66)` : 'none' }}
    >
      <span className="w-[78%] h-[78%] flex items-center justify-center pointer-events-none">{children}</span>
      {active && <span className={`absolute ${dotPosClass} w-1 h-1 rounded-full pointer-events-none`} style={{ backgroundColor: dotColor, boxShadow: `0 0 6px ${dotColor}` }} />}
      {hovered && label && !suppressTooltip && !dock?.isTouchDevice && (
        <span className={`pointer-events-none absolute ${tooltipPosClass} whitespace-nowrap px-2 py-0.5 rounded text-[11px] font-medium tracking-wide z-50 ${isDark ? 'bg-neutral-900/90 text-white' : 'bg-white/95 text-slate-900'}`} style={{ boxShadow: isDark ? '0 4px 12px rgba(0,0,0,0.45)' : '0 4px 12px rgba(15,23,42,0.14)' }}>
          {label}{shortcut ? <span className="ml-1.5 opacity-60 text-[10px]">{shortcut}</span> : null}
        </span>
      )}
    </button>
  );
}

const SvgIcon = ({ sw = 1.7, sd, children }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={sd} className="w-full h-full">{children}</svg>;

const Icons = {
  select: <SvgIcon><path d="M5 3l14 9-6.5 1.5L9.5 20 5 3z" /></SvgIcon>,
  hand: <SvgIcon sw={1.6}><path d="M18 11V6a2 2 0 0 0-4 0v4M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" /></SvgIcon>,
  draw: <SvgIcon><path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5ZM15 5l4 4" /></SvgIcon>,
  pencil: <SvgIcon sw={1.6}><path d="M16.5 3.5l4 4L8 20l-5 1 1-5L16.5 3.5ZM13.5 6.5l4 4M4.5 15.5l4 4" /><path d="M11 9l-5 5" strokeDasharray="1.6 1.8" opacity="0.7" /></SvgIcon>,
  highlighter: <SvgIcon><path d="M9 11l-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" /></SvgIcon>,
  eraser: <SvgIcon><path d="M7 21h13M19.5 10.5 13 4a2.12 2.12 0 0 0-3 0L3.5 10.5a2.12 2.12 0 0 0 0 3L9 19h5l5.5-5.5a2.12 2.12 0 0 0 0-3ZM7 11l6 6" /></SvgIcon>,
  laser: <SvgIcon><circle cx="17" cy="7" r="2.2" fill="currentColor" /><path d="M4 20 15 9M17 2v1.5M22 7h-1.5M20.5 3.5l-1 1M20.5 10.5l-1-1" /></SvgIcon>,
  text: <SvgIcon sw={1.8}><path d="M5 6V4h14v2M12 4v16M9 20h6" /></SvgIcon>,
  arrow: <SvgIcon sw={1.8}><path d="M5 19L19 5M11 5h8v8" /></SvgIcon>,
  rect: <SvgIcon sw={1.8}><rect x="4" y="5" width="16" height="14" rx="2" /></SvgIcon>,
  circle: <SvgIcon sw={1.8}><ellipse cx="12" cy="12" rx="8.5" ry="7" /></SvgIcon>,
  coordGrid: <SvgIcon sw={2.1}><path d="M10 19V7M14 19V7M18 19V7M6 15h12M6 11h12M6 7h12" strokeWidth="0.9" opacity="0.55" /><path d="M6 21V3.5M3.5 6L6 3.5 8.5 6M3 19h17.5M18 16.5l2.5 2.5-2.5 2.5" /></SvgIcon>,
  insertSpace: <SvgIcon><path d="M4 12h16" strokeDasharray="2.5 2.5" /><path d="M12 3v5M9.5 5.5L12 3l2.5 2.5M12 21v-5M9.5 18.5L12 21l2.5-2.5" /></SvgIcon>,
  hamburger: <SvgIcon sw={1.9}><path d="M4 6h16M4 12h16M4 18h16" /></SvgIcon>,
  dashDraw: <SvgIcon sw={2.4}><path d="M12 4.5c4.6-.4 7.8 3.2 7.5 7.5-.3 4.4-3.7 7.8-7.8 7.4-4.2-.4-7.4-3.6-7.2-7.6.2-4 3.4-7 7.5-7.3Z" /></SvgIcon>,
  dashDashed: <SvgIcon sw={2.2} sd="3.8 3.5"><circle cx="12" cy="12" r="7.5" /></SvgIcon>,
  dashDotted: <SvgIcon sw={2.4} sd="0.2 3.8"><circle cx="12" cy="12" r="7.5" /></SvgIcon>,
  dashSolid: <SvgIcon sw={2.1}><circle cx="12" cy="12" r="7.5" /></SvgIcon>,
  fillNone: <SvgIcon sw={1.6}><rect x="7" y="4.5" width="12" height="12" rx="1.8" opacity="0.55" /><rect x="4.5" y="7.5" width="12" height="12" rx="1.8" /></SvgIcon>,
  fillSemi: <SvgIcon sw={1.6}><rect x="7" y="4.5" width="12" height="12" rx="1.8" opacity="0.55" /><rect x="4.5" y="7.5" width="12" height="12" rx="1.8" fill="currentColor" fillOpacity="0.32" /></SvgIcon>,
  fillSolid: <SvgIcon sw={1.6}><rect x="7" y="4.5" width="12" height="12" rx="1.8" opacity="0.55" /><rect x="4.5" y="7.5" width="12" height="12" rx="1.8" fill="currentColor" fillOpacity="0.88" /></SvgIcon>,
  fillPattern: <SvgIcon sw={1.5}><rect x="7" y="4.5" width="12" height="12" rx="1.8" opacity="0.55" /><rect x="4.5" y="7.5" width="12" height="12" rx="1.8" /><path d="M5.5 14l6-6M7 18.5l8.5-8.5M11.5 18.5l4-4" strokeWidth="1.3" /></SvgIcon>,
  undo: <SvgIcon><path d="M9 14L4 9l5-5M20 20v-7a4 4 0 0 0-4-4H4" /></SvgIcon>,
  redo: <SvgIcon><path d="M15 14l5-5-5-5M4 20v-7a4 4 0 0 1 4-4h12" /></SvgIcon>,
  clear: <SvgIcon sw={1.6}><path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></SvgIcon>,
  zoomOut: <SvgIcon><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5M8 11h6" /></SvgIcon>,
  zoomIn: <SvgIcon><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5M11 8v6M8 11h6" /></SvgIcon>,
  zoomFit: <SvgIcon><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></SvgIcon>,
  zoomFitSelected: <SvgIcon><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /><rect x="8.5" y="8.5" width="7" height="7" rx="1" strokeDasharray="2 1.5" /></SvgIcon>,
  grid: <SvgIcon sw={1.6}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></SvgIcon>,
  sun: <SvgIcon><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></SvgIcon>,
  moon: <SvgIcon><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></SvgIcon>,
  focus: <SvgIcon sw={1.6}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></SvgIcon>,
  dockTop: <SvgIcon sw={1.6}><rect x="3" y="3" width="18" height="18" rx="2.5" /><path d="M7 7h10" strokeWidth="2.6" /></SvgIcon>,
  dockRight: <SvgIcon sw={1.6}><rect x="3" y="3" width="18" height="18" rx="2.5" /><path d="M17 7v10" strokeWidth="2.6" /></SvgIcon>,
  dockBottom: <SvgIcon sw={1.6}><rect x="3" y="3" width="18" height="18" rx="2.5" /><path d="M7 17h10" strokeWidth="2.6" /></SvgIcon>,
  dockLeft: <SvgIcon sw={1.6}><rect x="3" y="3" width="18" height="18" rx="2.5" /><path d="M7 7v10" strokeWidth="2.6" /></SvgIcon>,
  importMedia: <SvgIcon><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" /></SvgIcon>,
  newFile: <SvgIcon><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M12 11v6M9 14h6" /></SvgIcon>,
  open: <SvgIcon><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" /></SvgIcon>,
  save: <SvgIcon><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8" /></SvgIcon>,
  exportPng: <SvgIcon sw={1.6}><rect x="3" y="3" width="18" height="18" rx="2.5" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></SvgIcon>,
  exportPdf: <SvgIcon sw={1.6}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 15h8M8 18h5" /></SvgIcon>,
};

function ConfirmModal({ isDark, title, body, onCancel, onDiscard, onSave }) {
  return (
    <div onClick={onCancel} className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: isDark ? 'rgba(0,0,0,0.56)' : 'rgba(15,23,42,0.3)', backdropFilter: 'blur(3px)' }}>
      <div onClick={(e) => e.stopPropagation()} className={`w-full max-w-sm rounded-xl p-5 border ${isDark ? 'bg-[#1c1c1e] border-white/12 text-white' : 'bg-white border-slate-900/12 text-slate-900'}`} style={{ boxShadow: isDark ? '0 20px 60px rgba(0,0,0,0.72)' : '0 20px 60px rgba(15,23,42,0.18)' }}>
        <h2 className="text-sm font-semibold tracking-wide mb-1.5">{title}</h2>
        <p className={`text-xs mb-5 ${isDark ? 'text-white/65' : 'text-slate-600'}`}>{body}</p>
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onCancel} className={`px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${isDark ? 'bg-white/10 hover:bg-white/15 text-white/85' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'}`}>Cancel</button>
          <button type="button" onClick={onDiscard} className={`px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${isDark ? 'bg-red-500/20 hover:bg-red-500/30 text-red-300' : 'bg-red-50 hover:bg-red-100 text-red-700'}`}>Don&apos;t Save</button>
          <button type="button" onClick={onSave} className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-white cursor-pointer">Save</button>
        </div>
      </div>
    </div>
  );
}

// Main Application (SrkNotes V3)
export default function App() {
  const canvasRef = useRef(null), fileInputRef = useRef(null), mediaInputRef = useRef(null);
  const fileHandleRef = useRef(null), tauriFilePathRef = useRef(null);

  const [theme, setTheme] = useState('dark-1');
  const [tool, setTool] = useState('draw');
  const [toolColors, setToolColors] = useState({ draw: 'ink', pencil: 'ink', highlighter: 'yellow', laser: 'red', shape: 'yellow' });
  const [strokeSize, setStrokeSize] = useState(4);
  const [dashStyle, setDashStyle] = useState('solid');
  const [fillMode, setFillMode] = useState('none');
  const [gridMode, setGridMode] = useState('dots');
  const [dockPosition, setDockPosition] = useState('top');
  const [focusMode, setFocusMode] = useState(false);
  const [isHidingTransformUI, setIsHidingTransformUI] = useState(false);
  const [zoomPercent, setZoomPercent] = useState(Math.round(DEFAULT_ZOOM * 100));
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [toast, setToast] = useState(null);
  const [showStartModal, setShowStartModal] = useState(true);
  const [showNewBoardPrompt, setShowNewBoardPrompt] = useState(false);
  const [showExitPrompt, setShowExitPrompt] = useState(false);
  const [recentFiles, setRecentFiles] = useState([]);
  const [editingText, setEditingText] = useState(null);

  const [hamburgerOpen, setHamburgerOpen] = useState(false);
  const [hamburgerAnchor, setHamburgerAnchor] = useState(null);
  const hamburgerBtnRef = useRef(null), hamburgerOpenTimerRef = useRef(null), hamburgerCloseTimerRef = useRef(null);

  const [pieMenu, setPieMenu] = useState(null);
  const pieMenuRef = useRef(null), pieSelectTimerRef = useRef(null), piePendingIdxRef = useRef(-1), pieCloseTimerRef = useRef(null);
  const lastPointerPosRef = useRef({ x: 400, y: 300 }), penBarrelDownRef = useRef(false), spacePanLastPosRef = useRef(null);

  const editingTextRef = useRef(null), textAreaRef = useRef(null);
  const currentBoardIdRef = useRef(makeId()), currentBoardNameRef = useRef('Untitled');
  const showStartModalRef = useRef(true), showNewBoardPromptRef = useRef(false), showExitPromptRef = useRef(false);
  const allowCloseRef = useRef(false), isDirtyRef = useRef(false), isAutoSavingRef = useRef(false);
  const shapeOriginRef = useRef(null), prevToolBeforeOneShotRef = useRef('draw'), ctrlTapCandidateRef = useRef(false);

  const activeColorKey = tool === 'highlighter' ? 'highlighter' : tool === 'laser' ? 'laser' : tool === 'pencil' ? 'pencil' : SHAPE_TOOL_IDS.includes(tool) ? 'shape' : 'draw';
  const colorId = toolColors[activeColorKey] || 'ink';

  const cameraRef = useRef({ x: 0, y: 0, zoom: DEFAULT_ZOOM });
  const strokesRef = useRef([]), activeStrokeRef = useRef(null), selectedIdsRef = useRef(new Set());
  const lassoRef = useRef(null), clipboardRef = useRef([]), pivotRef = useRef(null);
  const transformStateRef = useRef(null), dragOriginalStrokesRef = useRef(null);
  const insertSpaceRef = useRef(null), insertSpaceHoverYRef = useRef(null);
  const historyRef = useRef({ past: [], future: [] });
  const eraserTrailRef = useRef([]), erasedThisDragRef = useRef(false), preEraseSnapshotRef = useRef(null), ctrlTempEraserRef = useRef(false);
  const laserStrokesRef = useRef([]), activeLaserRef = useRef(null), laserLastActivityRef = useRef(0), laserHoverTrailRef = useRef([]);
  const holdTimerRef = useRef(null), holdAnchorRef = useRef(null);
  const isPanningRef = useRef(false), panStartRef = useRef({ x: 0, y: 0, camX: 0, camY: 0 });
  const activePointersRef = useRef(new Map()), pinchStateRef = useRef(null);
  const imageCacheRef = useRef(new Map()), needsRenderRef = useRef(true), toastTimerRef = useRef(null);

  const stateRef = useRef({ theme, tool, colorId, toolColors, strokeSize, dashStyle, fillMode, gridMode, dockPosition, isSpacePressed, focusMode, editingTextId: null });

  useEffect(() => {
    editingTextRef.current = editingText; showStartModalRef.current = showStartModal;
    showNewBoardPromptRef.current = showNewBoardPrompt; showExitPromptRef.current = showExitPrompt; pieMenuRef.current = pieMenu;
    stateRef.current = { theme, tool, colorId, toolColors, strokeSize, dashStyle, fillMode, gridMode, dockPosition, isSpacePressed, focusMode, editingTextId: editingText && !editingText.isNew ? editingText.id : null };
    if (tool !== 'insert-space') insertSpaceHoverYRef.current = null;
    needsRenderRef.current = true;
  }, [theme, tool, colorId, toolColors, strokeSize, dashStyle, fillMode, gridMode, dockPosition, isSpacePressed, focusMode, editingText, showStartModal, showNewBoardPrompt, showExitPrompt, pieMenu]);

  // Global cursor tracking & Spacebar hover-panning (no click required)
  useEffect(() => {
    const onMove = (e) => {
      lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
      if (stateRef.current.isSpacePressed && !showStartModalRef.current && !showNewBoardPromptRef.current && !showExitPromptRef.current && !editingTextRef.current && !(pieMenuRef.current && !pieMenuRef.current.closing)) {
        if (spacePanLastPosRef.current) {
          cameraRef.current.x += e.clientX - spacePanLastPosRef.current.x;
          cameraRef.current.y += e.clientY - spacePanLastPosRef.current.y;
          needsRenderRef.current = true;
        }
        spacePanLastPosRef.current = { x: e.clientX, y: e.clientY };
      }
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = 'SrkNotes V3';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 44"><rect x="2" y="2" width="60" height="40" rx="4" fill="#161616" stroke="#38BDF8" stroke-width="4"/><path d="M14 28 L26 16 L36 25 L50 13" fill="none" stroke="#ffc034" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    let link = document.querySelector("link[rel~='icon']");
    if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
    link.type = 'image/svg+xml'; link.href = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }, []);

  const showToast = useCallback((msg) => { setToast(msg); if (toastTimerRef.current) clearTimeout(toastTimerRef.current); toastTimerRef.current = setTimeout(() => setToast(null), 1700); }, []);
  const syncFlags = useCallback(() => { setCanUndo(historyRef.current.past.length > 0); setCanRedo(historyRef.current.future.length > 0); setZoomPercent(Math.round(cameraRef.current.zoom * 100)); }, []);
  const ensureImageLoaded = useCallback((item) => { if (item.type !== 'image' || !item.src || imageCacheRef.current.has(item.id)) return; const img = new Image(); img.onload = () => { needsRenderRef.current = true; }; img.src = item.src; imageCacheRef.current.set(item.id, img); }, []);
  const saveToStorage = useCallback(() => { try { localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ theme: stateRef.current.theme, gridMode: stateRef.current.gridMode, dockPosition: stateRef.current.dockPosition })); } catch {} }, []);

  const registerRecentFile = useCallback(async ({ name, filePath = null, handle = null }) => {
    if (!filePath && !handle) return;
    const refId = filePath ? `path:${filePath}` : `handle:${name}_${Date.now().toString(36)}`;
    currentBoardNameRef.current = name || getFileNameFromPath(filePath);
    if (handle) await idbPutHandle(refId, handle);
    const entry = { id: refId, name: currentBoardNameRef.current, filePath: filePath || null, hasHandle: Boolean(handle), updatedAt: Date.now() };
    const existing = loadRecentFilesList().filter((it) => !(filePath && it.filePath === filePath) && !(handle && !filePath && it.name === entry.name && it.hasHandle) && it.id !== entry.id);
    setRecentFiles(saveRecentFilesList([entry, ...existing]));
  }, []);

  const removeRecentFile = useCallback(async (entryId) => { setRecentFiles(saveRecentFilesList(loadRecentFilesList().filter((i) => i.id !== entryId))); await idbDeleteHandle(entryId); }, []);
  const refreshRecentFiles = useCallback(async () => {
    const list = loadRecentFilesList(), tauri = getTauriApi(); if (!tauri?.fs?.exists) { setRecentFiles(list); return; }
    const valid = []; for (const item of list) { if (!item.filePath) continue; try { if (await tauri.fs.exists(item.filePath)) valid.push(item); } catch {} }
    setRecentFiles(saveRecentFilesList(valid));
  }, []);

  const commitStrokes = useCallback((nextStrokes) => {
    historyRef.current.past.push(strokesRef.current); if (historyRef.current.past.length > 100) historyRef.current.past.shift();
    historyRef.current.future = []; strokesRef.current = nextStrokes; isDirtyRef.current = true; needsRenderRef.current = true; syncFlags();
  }, [syncFlags]);

  const handleZoomFit = useCallback(() => {
    const bounds = getCombinedBounds(strokesRef.current);
    if (!bounds) { cameraRef.current = { x: 0, y: 0, zoom: DEFAULT_ZOOM }; needsRenderRef.current = true; syncFlags(); return; }
    const pad = 80, bw = Math.max(10, bounds.maxX - bounds.minX), bh = Math.max(10, bounds.maxY - bounds.minY);
    const zoom = Math.max(0.1, Math.min(3, Math.min(Math.max(100, window.innerWidth - pad * 2) / bw, Math.max(100, window.innerHeight - pad * 2) / bh)));
    cameraRef.current = { zoom, x: window.innerWidth * 0.5 - (bounds.minX + bounds.maxX) * 0.5 * zoom, y: window.innerHeight * 0.5 - (bounds.minY + bounds.maxY) * 0.5 * zoom };
    needsRenderRef.current = true; syncFlags();
  }, [syncFlags]);

  const loadParsedBoard = useCallback((parsed, displayName, { autoFit = false } = {}) => {
    if (parsed.theme && CANVAS_THEMES[parsed.theme]) setTheme(parsed.theme);
    if (parsed.gridMode) setGridMode(parsed.gridMode);
    if (DOCK_POSITIONS.includes(parsed.dockPosition)) setDockPosition(parsed.dockPosition);
    cameraRef.current = parsed.camera && typeof parsed.camera.zoom === 'number' ? { ...parsed.camera } : { x: 0, y: 0, zoom: DEFAULT_ZOOM };
    strokesRef.current = Array.isArray(parsed.strokes) ? parsed.strokes.map((s) => { const item = { ...s, bounds: computeBounds(s) }; ensureImageLoaded(item); return item; }) : [];
    historyRef.current = { past: [], future: [] }; selectedIdsRef.current.clear(); pivotRef.current = null;
    currentBoardIdRef.current = makeId(); currentBoardNameRef.current = displayName || 'Untitled';
    isDirtyRef.current = false; setShowStartModal(false);
    if (autoFit) handleZoomFit(); else { syncFlags(); needsRenderRef.current = true; }
    showToast(`Opened: ${currentBoardNameRef.current}`);
  }, [ensureImageLoaded, handleZoomFit, showToast, syncFlags]);

  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_STORAGE_KEY) || '{}');
      if (p.theme && CANVAS_THEMES[p.theme]) setTheme(p.theme);
      if (['none', 'dots', 'lines'].includes(p.gridMode)) setGridMode(p.gridMode);
      if (DOCK_POSITIONS.includes(p.dockPosition)) setDockPosition(p.dockPosition);
    } catch {}
    refreshRecentFiles(); syncFlags(); needsRenderRef.current = true;

    const openFromPathDirect = async (fp) => {
      const tauri = getTauriApi(); if (!fp || typeof fp !== 'string' || !tauri?.fs?.readTextFile) return;
      try { const parsed = JSON.parse(await tauri.fs.readTextFile(fp)); tauriFilePathRef.current = fp; fileHandleRef.current = null; const name = getFileNameFromPath(fp); loadParsedBoard(parsed, name, { autoFit: true }); await registerRecentFile({ name, filePath: fp }); } catch {}
    };
    if (typeof window !== 'undefined' && window.launchQueue?.setConsumer) {
      window.launchQueue.setConsumer(async (lp) => {
        const h = lp?.files?.[0]; if (!h) return;
        try { const parsed = JSON.parse(await (await h.getFile()).text()); fileHandleRef.current = h; tauriFilePathRef.current = null; loadParsedBoard(parsed, h.name, { autoFit: true }); await registerRecentFile({ name: h.name, handle: h }); } catch {}
      });
    }
    let unlistenOpen = null;
    (async () => {
      const params = new URLSearchParams(window.location.search), directPath = window.__LAUNCH_FILE__ || params.get('file') || params.get('open');
      if (directPath) { await openFromPathDirect(directPath); return; }
      const tauri = getTauriApi(); if (!tauri) return;
      try { const inv = tauri.core?.invoke || tauri.tauri?.invoke; const p = inv ? await inv('get_opened_file').catch(() => null) : null; if (p && typeof p === 'string') { await openFromPathDirect(p); return; } } catch {}
      try { if (tauri.cli?.getMatches) { const m = await tauri.cli.getMatches(); const p = m?.args?.file?.value || m?.args?.path?.value; if (p && typeof p === 'string') await openFromPathDirect(p); } } catch {}
      try { if (tauri.event?.listen) unlistenOpen = await tauri.event.listen('open-file', (ev) => { const p = typeof ev.payload === 'string' ? ev.payload : ev.payload?.path; if (p) openFromPathDirect(p); }); } catch {}
    })();
    return () => { if (typeof unlistenOpen === 'function') unlistenOpen(); };
  }, [loadParsedBoard, refreshRecentFiles, registerRecentFile, syncFlags]);

  const resetCanvasState = useCallback(() => {
    currentBoardIdRef.current = makeId(); currentBoardNameRef.current = 'Untitled'; fileHandleRef.current = null; tauriFilePathRef.current = null;
    strokesRef.current = []; historyRef.current = { past: [], future: [] }; selectedIdsRef.current.clear(); pivotRef.current = null;
    isDirtyRef.current = false; cameraRef.current = { x: 0, y: 0, zoom: DEFAULT_ZOOM }; syncFlags(); needsRenderRef.current = true;
  }, [syncFlags]);

  const handleCreateNewBoard = useCallback(() => { const wasOn = !showStartModalRef.current; resetCanvasState(); setShowStartModal(false); setShowNewBoardPrompt(false); if (wasOn) showToast('New Board'); }, [resetCanvasState, showToast]);
  const handleResetToStartScreen = useCallback(() => { resetCanvasState(); setShowNewBoardPrompt(false); refreshRecentFiles(); setShowStartModal(true); }, [refreshRecentFiles, resetCanvasState]);
  const handleRequestNewBoard = useCallback(() => { if (strokesRef.current.length > 0) setShowNewBoardPrompt(true); else handleResetToStartScreen(); }, [handleResetToStartScreen]);

  const handleOpenRecentBoard = useCallback(async (entry) => {
    if (!entry) return; const tauri = getTauriApi();
    if (entry.filePath && tauri?.fs?.readTextFile) {
      try {
        if (tauri.fs.exists && !(await tauri.fs.exists(entry.filePath))) { await removeRecentFile(entry.id); showToast('File deleted from drive'); return; }
        const parsed = JSON.parse(await tauri.fs.readTextFile(entry.filePath)); tauriFilePathRef.current = entry.filePath; fileHandleRef.current = null;
        const name = getFileNameFromPath(entry.filePath); loadParsedBoard(parsed, name); await registerRecentFile({ name, filePath: entry.filePath }); return;
      } catch { await removeRecentFile(entry.id); showToast('File no longer exists on drive'); return; }
    }
    if (entry.hasHandle) {
      try {
        const handle = await idbGetHandle(entry.id); if (!handle) { await removeRecentFile(entry.id); showToast('File reference expired'); return; }
        if (handle.queryPermission && handle.requestPermission && (await handle.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') { showToast('Permission denied'); return; }
        const parsed = JSON.parse(await (await handle.getFile()).text()); fileHandleRef.current = handle; tauriFilePathRef.current = null;
        loadParsedBoard(parsed, handle.name); await registerRecentFile({ name: handle.name, handle }); return;
      } catch { await removeRecentFile(entry.id); showToast('File deleted or moved'); return; }
    }
    await removeRecentFile(entry.id); showToast('File not found on drive');
  }, [loadParsedBoard, registerRecentFile, removeRecentFile, showToast]);

  useEffect(() => { saveToStorage(); }, [theme, gridMode, dockPosition, saveToStorage]);
  const screenToWorld = useCallback((sx, sy) => ({ x: (sx - cameraRef.current.x) / cameraRef.current.zoom, y: (sy - cameraRef.current.y) / cameraRef.current.zoom }), []);

  const activateShapeTool = useCallback((shapeTool, { oneShot = false, toastLabel = null } = {}) => {
    if (oneShot && !['rect', 'circle', 'coord-grid'].includes(stateRef.current.tool)) prevToolBeforeOneShotRef.current = stateRef.current.tool;
    const contrasting = getContrastingShapeColor(stateRef.current.toolColors.draw, stateRef.current.toolColors.shape);
    setToolColors((prev) => (prev.shape === contrasting ? prev : { ...prev, shape: contrasting }));
    setTool(shapeTool); if (toastLabel) showToast(toastLabel);
  }, [showToast]);

  // Pie Menu Open / Clockwise Fade-Out
  const clearPieTimers = useCallback(() => {
    if (pieSelectTimerRef.current) { clearTimeout(pieSelectTimerRef.current); pieSelectTimerRef.current = null; }
    if (pieCloseTimerRef.current) { clearTimeout(pieCloseTimerRef.current); pieCloseTimerRef.current = null; }
    piePendingIdxRef.current = -1;
  }, []);

  const closePieMenuClockwise = useCallback(() => {
    if (pieSelectTimerRef.current) { clearTimeout(pieSelectTimerRef.current); pieSelectTimerRef.current = null; }
    piePendingIdxRef.current = -1;
    if (!pieMenuRef.current || pieMenuRef.current.closing) return;
    setPieMenu((prev) => (prev ? { ...prev, closing: true } : null));
    if (pieCloseTimerRef.current) clearTimeout(pieCloseTimerRef.current);
    pieCloseTimerRef.current = setTimeout(() => { pieCloseTimerRef.current = null; setPieMenu(null); }, 540);
  }, []);

  const openPieMenuAt = useCallback((x, y, triggeredBy) => {
    clearPieTimers(); setPieMenu({ x, y, activeIndex: -1, triggeredBy, closing: false, key: Date.now() });
  }, [clearPieTimers]);

  const selectToolFromPie = useCallback((toolId) => {
    laserHoverTrailRef.current = [];
    if (activeLaserRef.current) { laserStrokesRef.current.push(activeLaserRef.current); activeLaserRef.current = null; laserLastActivityRef.current = performance.now(); }
    if (toolId === 'arrow') activateShapeTool('arrow', { oneShot: false, toastLabel: 'Arrow Tool' });
    else if (toolId === 'rect') activateShapeTool('rect', { oneShot: true, toastLabel: 'Rectangle (1x)' });
    else if (toolId === 'circle') activateShapeTool('circle', { oneShot: true, toastLabel: 'Ellipse (1x)' });
    else if (toolId === 'coord-grid') activateShapeTool('coord-grid', { oneShot: true, toastLabel: 'Coordinate Grid' });
    else setTool(toolId);
    needsRenderRef.current = true; closePieMenuClockwise();
  }, [activateShapeTool, closePieMenuClockwise]);

  useEffect(() => () => clearPieTimers(), [clearPieTimers]);

  // Hamburger Menu Hover & Directional Helpers
  const clearHamburgerTimers = useCallback(() => {
    if (hamburgerOpenTimerRef.current) { clearTimeout(hamburgerOpenTimerRef.current); hamburgerOpenTimerRef.current = null; }
    if (hamburgerCloseTimerRef.current) { clearTimeout(hamburgerCloseTimerRef.current); hamburgerCloseTimerRef.current = null; }
  }, []);
  const isUserActivelyDrawing = useCallback(() => Boolean(activeStrokeRef.current || activeLaserRef.current || isPanningRef.current || transformStateRef.current || insertSpaceRef.current || lassoRef.current || preEraseSnapshotRef.current !== null || editingTextRef.current), []);
  const openHamburgerAtButton = useCallback(() => { if (hamburgerBtnRef.current) { const r = hamburgerBtnRef.current.getBoundingClientRect(); setHamburgerAnchor({ left: r.left, right: r.right, top: r.top, bottom: r.bottom }); } setHamburgerOpen(true); }, []);
  const handleHamburgerButtonEnter = useCallback((e) => {
    if (hamburgerCloseTimerRef.current) { clearTimeout(hamburgerCloseTimerRef.current); hamburgerCloseTimerRef.current = null; }
    if (hamburgerOpen || e.buttons !== 0 || isUserActivelyDrawing()) return;
    if (hamburgerOpenTimerRef.current) clearTimeout(hamburgerOpenTimerRef.current);
    hamburgerOpenTimerRef.current = setTimeout(() => { hamburgerOpenTimerRef.current = null; if (!isUserActivelyDrawing()) openHamburgerAtButton(); }, 500);
  }, [hamburgerOpen, isUserActivelyDrawing, openHamburgerAtButton]);
  const scheduleHamburgerClose = useCallback(() => {
    if (hamburgerOpenTimerRef.current) { clearTimeout(hamburgerOpenTimerRef.current); hamburgerOpenTimerRef.current = null; }
    if (hamburgerCloseTimerRef.current) clearTimeout(hamburgerCloseTimerRef.current);
    hamburgerCloseTimerRef.current = setTimeout(() => { hamburgerCloseTimerRef.current = null; setHamburgerOpen(false); }, 150);
  }, []);
  const handleHamburgerPanelEnter = useCallback(() => { if (hamburgerCloseTimerRef.current) { clearTimeout(hamburgerCloseTimerRef.current); hamburgerCloseTimerRef.current = null; } }, []);
  const handleHamburgerToggleClick = useCallback(() => { clearHamburgerTimers(); if (hamburgerOpen) setHamburgerOpen(false); else openHamburgerAtButton(); }, [clearHamburgerTimers, hamburgerOpen, openHamburgerAtButton]);

  useEffect(() => { if (focusMode) { clearHamburgerTimers(); setHamburgerOpen(false); } }, [focusMode, clearHamburgerTimers]);
  useEffect(() => () => clearHamburgerTimers(), [clearHamburgerTimers]);

  // Style Updates, Grouping & Text Editing
  const applyStyleToSelected = useCallback((patch) => {
    if (!selectedIdsRef.current.size) return; let changed = false;
    const updated = strokesRef.current.map((s) => {
      if (!selectedIdsRef.current.has(s.id) || s.type === 'image') return s;
      if (s.type === 'text') { const tp = {}; if (patch.colorId !== undefined) tp.colorId = patch.colorId; if (patch.size !== undefined) tp.fontSize = strokeSizeToFontSize(patch.size); if (!Object.keys(tp).length) return s; changed = true; const n = { ...s, ...tp }; n.bounds = computeBounds(n); return n; }
      if (s.type === 'coord-grid') { const gp = {}; if (patch.colorId !== undefined) gp.colorId = patch.colorId; if (patch.size !== undefined) gp.size = patch.size; if (!Object.keys(gp).length) return s; changed = true; const n = { ...s, ...gp }; n.bounds = computeBounds(n); return n; }
      changed = true; const n = { ...s, ...patch }; n.bounds = computeBounds(n); return n;
    });
    if (changed) commitStrokes(updated);
  }, [commitStrokes]);

  const handleGroupSelected = useCallback(() => {
    const sel = selectedIdsRef.current; if (!sel.size) return;
    const items = strokesRef.current.filter((s) => sel.has(s.id)); if (!items.length) return;
    const firstGid = items[0].groupId;
    if (firstGid && items.every((s) => s.groupId === firstGid)) { commitStrokes(strokesRef.current.map((s) => (sel.has(s.id) ? { ...s, groupId: undefined } : s))); showToast('Ungrouped'); return; }
    if (items.length < 2) return;
    const newGid = `grp_${makeId()}`;
    commitStrokes(strokesRef.current.map((s) => (sel.has(s.id) ? { ...s, groupId: newGid } : s)));
    showToast(`Grouped ${items.length} items`);
  }, [commitStrokes, showToast]);

  const handleUngroupSelected = useCallback(() => {
    const sel = selectedIdsRef.current; if (!sel.size || !strokesRef.current.some((s) => sel.has(s.id) && s.groupId)) return;
    commitStrokes(strokesRef.current.map((s) => (sel.has(s.id) && s.groupId ? { ...s, groupId: undefined } : s)));
    showToast('Ungrouped');
  }, [commitStrokes, showToast]);

  const commitEditingText = useCallback((draft) => {
    if (!draft) return; const trimmed = draft.text.replace(/\s+$/g, '');
    if (!trimmed) { if (!draft.isNew) commitStrokes(strokesRef.current.filter((s) => s.id !== draft.id)); setEditingText(null); return; }
    if (draft.isNew) { const ni = { id: draft.id, type: 'text', text: trimmed, x: draft.x, y: draft.y, fontSize: draft.fontSize, colorId: draft.colorId, rotation: 0 }; ni.bounds = computeBounds(ni); commitStrokes([...strokesRef.current, ni]); }
    else commitStrokes(strokesRef.current.map((s) => { if (s.id !== draft.id) return s; const n = { ...s, text: trimmed }; n.bounds = computeBounds(n); return n; }));
    setEditingText(null); needsRenderRef.current = true;
  }, [commitStrokes]);

  useEffect(() => {
    if (editingText && textAreaRef.current) {
      const el = textAreaRef.current; el.focus(); el.setSelectionRange(el.value.length, el.value.length);
      const raf = requestAnimationFrame(() => textAreaRef.current?.focus()); return () => cancelAnimationFrame(raf);
    }
  }, [editingText?.id]);

  const handleSelectColor = useCallback((newColorId) => {
    const t = stateRef.current.tool, key = t === 'highlighter' ? 'highlighter' : t === 'laser' ? 'laser' : t === 'pencil' ? 'pencil' : SHAPE_TOOL_IDS.includes(t) ? 'shape' : 'draw';
    setToolColors((prev) => ({ ...prev, [key]: newColorId })); if (selectedIdsRef.current.size > 0) applyStyleToSelected({ colorId: newColorId });
  }, [applyStyleToSelected]);
  const handleSelectSize = useCallback((s) => { setStrokeSize(s); if (selectedIdsRef.current.size > 0) applyStyleToSelected({ size: s }); }, [applyStyleToSelected]);
  const handleCycleDash = useCallback(() => { const n = DASH_STYLES[(DASH_STYLES.findIndex((d) => d.id === stateRef.current.dashStyle) + 1) % DASH_STYLES.length].id; setDashStyle(n); if (selectedIdsRef.current.size > 0) applyStyleToSelected({ dash: n }); }, [applyStyleToSelected]);
  const handleCycleFill = useCallback(() => { const n = FILL_MODES[(FILL_MODES.findIndex((f) => f.id === stateRef.current.fillMode) + 1) % FILL_MODES.length].id; setFillMode(n); if (selectedIdsRef.current.size > 0) applyStyleToSelected({ fill: n }); }, [applyStyleToSelected]);
  const handleCycleDockPosition = useCallback(() => { const n = DOCK_POSITIONS[(DOCK_POSITIONS.indexOf(stateRef.current.dockPosition) + 1) % DOCK_POSITIONS.length]; setHamburgerOpen(false); setDockPosition(n); showToast(`Dock: ${n.charAt(0).toUpperCase() + n.slice(1)}`); }, [showToast]);
  const handleCycleTheme = useCallback(() => { const n = THEME_ORDER[(THEME_ORDER.indexOf(stateRef.current.theme) + 1) % THEME_ORDER.length]; setTheme(n); showToast(`Theme: ${CANVAS_THEMES[n].label}`); }, [showToast]);

  const handleUndo = useCallback(() => { if (!historyRef.current.past.length) return; historyRef.current.future.push(strokesRef.current); strokesRef.current = historyRef.current.past.pop(); strokesRef.current.forEach(ensureImageLoaded); selectedIdsRef.current.clear(); pivotRef.current = null; isDirtyRef.current = true; needsRenderRef.current = true; syncFlags(); }, [ensureImageLoaded, syncFlags]);
  const handleRedo = useCallback(() => { if (!historyRef.current.future.length) return; historyRef.current.past.push(strokesRef.current); strokesRef.current = historyRef.current.future.pop(); strokesRef.current.forEach(ensureImageLoaded); selectedIdsRef.current.clear(); pivotRef.current = null; isDirtyRef.current = true; needsRenderRef.current = true; syncFlags(); }, [ensureImageLoaded, syncFlags]);
  const handleClearCanvas = useCallback(() => { if (!strokesRef.current.length) return; selectedIdsRef.current.clear(); pivotRef.current = null; commitStrokes([]); showToast('Canvas Cleared'); }, [commitStrokes, showToast]);

  const zoomAtPoint = useCallback((factor, sx, sy) => {
    const cam = cameraRef.current, nz = Math.max(0.1, Math.min(8, cam.zoom * factor));
    cam.x = sx - ((sx - cam.x) / cam.zoom) * nz; cam.y = sy - ((sy - cam.y) / cam.zoom) * nz; cam.zoom = nz; needsRenderRef.current = true; syncFlags();
  }, [syncFlags]);
  const handleZoomIn = useCallback(() => zoomAtPoint(1.2, window.innerWidth * 0.5, window.innerHeight * 0.5), [zoomAtPoint]);
  const handleZoomOut = useCallback(() => zoomAtPoint(1 / 1.2, window.innerWidth * 0.5, window.innerHeight * 0.5), [zoomAtPoint]);
  const handleZoomReset = useCallback(() => { const cam = cameraRef.current, cx = window.innerWidth * 0.5, cy = window.innerHeight * 0.5; cam.x = cx - (cx - cam.x) / cam.zoom; cam.y = cy - (cy - cam.y) / cam.zoom; cam.zoom = 1; needsRenderRef.current = true; syncFlags(); }, [syncFlags]);
  const handleZoomFitSelected = useCallback(() => {
    const b = getCombinedBounds(strokesRef.current.filter((s) => selectedIdsRef.current.has(s.id)));
    if (!b) { showToast('Select object(s) first'); return; }
    const pad = Math.max(96, Math.min(window.innerWidth, window.innerHeight) * 0.14), bw = Math.max(10, b.maxX - b.minX), bh = Math.max(10, b.maxY - b.minY);
    const zoom = Math.max(0.1, Math.min(4, Math.min(Math.max(100, window.innerWidth - pad * 2) / bw, Math.max(100, window.innerHeight - pad * 2) / bh)));
    cameraRef.current = { zoom, x: window.innerWidth * 0.5 - (b.minX + b.maxX) * 0.5 * zoom, y: window.innerHeight * 0.5 - (b.minY + b.maxY) * 0.5 * zoom };
    needsRenderRef.current = true; syncFlags();
  }, [showToast, syncFlags]);
  const handleDeleteSelected = useCallback(() => { if (!selectedIdsRef.current.size) return; const next = strokesRef.current.filter((s) => !selectedIdsRef.current.has(s.id)); selectedIdsRef.current.clear(); pivotRef.current = null; commitStrokes(next); }, [commitStrokes]);

  // Image / PDF Import
  const addImageToCanvas = useCallback((dataUrl, nw, nh, offIdx = 0) => {
    const cam = cameraRef.current, sc = Math.min(1, (Math.min(window.innerWidth, window.innerHeight) * 0.65) / Math.max(nw, nh, 1));
    const w = (nw * sc) / cam.zoom, h = (nh * sc) / cam.zoom, c = screenToWorld(window.innerWidth * 0.5, window.innerHeight * 0.5);
    const item = { id: makeId(), type: 'image', src: dataUrl, x: c.x - w * 0.5 + offIdx * (w * 0.08), y: c.y - h * 0.5 + offIdx * (h + 24 / cam.zoom), w, h, rotation: 0 };
    item.bounds = computeBounds(item); ensureImageLoaded(item); commitStrokes([...strokesRef.current, item]);
    selectedIdsRef.current = new Set([item.id]); pivotRef.current = null; setTool('select'); needsRenderRef.current = true;
  }, [commitStrokes, ensureImageLoaded, screenToWorld]);

  const importImageFile = useCallback((file) => {
    const r = new FileReader(); r.onload = (ev) => { if (typeof ev.target?.result !== 'string') return; const img = new Image(); img.onload = () => { addImageToCanvas(ev.target.result, img.naturalWidth, img.naturalHeight, 0); showToast('Image Added'); }; img.src = ev.target.result; }; r.readAsDataURL(file);
  }, [addImageToCanvas, showToast]);

  const importPdfFile = useCallback(async (file) => {
    try {
      showToast('Importing PDF...');
      if (!window.pdfjsLib) {
        await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
        if (window.pdfjsLib) window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      }
      const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise, total = Math.min(pdf.numPages, 12), newItems = [], cam = cameraRef.current, c = screenToWorld(window.innerWidth * 0.5, window.innerHeight * 0.5);
      let curY = c.y - 240 / cam.zoom;
      for (let p = 1; p <= total; p++) {
        const page = await pdf.getPage(p), vp = page.getViewport({ scale: 1.5 }), off = document.createElement('canvas'); off.width = vp.width; off.height = vp.height;
        await page.render({ canvasContext: off.getContext('2d'), viewport: vp }).promise;
        const w = (vp.width * 0.55) / cam.zoom, h = (vp.height * 0.55) / cam.zoom, item = { id: makeId(), type: 'image', src: off.toDataURL('image/jpeg', 0.88), x: c.x - w * 0.5, y: curY, w, h, rotation: 0 };
        item.bounds = computeBounds(item); ensureImageLoaded(item); newItems.push(item); curY += h + 28 / cam.zoom;
      }
      if (newItems.length) { commitStrokes([...strokesRef.current, ...newItems]); showToast(`Imported ${newItems.length} PDF page(s)`); }
    } catch { showToast('PDF import failed'); }
  }, [commitStrokes, ensureImageLoaded, screenToWorld, showToast]);

  const handleUnifiedMediaChange = useCallback((e) => {
    const files = Array.from(e.target.files || []); e.target.value = '';
    files.forEach((f) => { if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) importPdfFile(f); else if (f.type.startsWith('image/')) importImageFile(f); });
  }, [importImageFile, importPdfFile]);

  // Save / Open / Exit Prompt / Export
  const buildBoardJson = useCallback(() => JSON.stringify({ version: 3, app: 'SrkNotes V3', savedAt: new Date().toISOString(), theme: stateRef.current.theme, gridMode: stateRef.current.gridMode, dockPosition: stateRef.current.dockPosition, camera: cameraRef.current, strokes: strokesRef.current }, null, 2), []);

  const handleSaveBoard = useCallback(async () => {
    const json = buildBoardJson(), tauri = getTauriApi();
    if (tauri?.dialog?.save && tauri?.fs?.writeTextFile) {
      try {
        let tp = tauriFilePathRef.current;
        if (!tp) { tp = await tauri.dialog.save({ defaultPath: 'Untitled.srknotes', filters: [{ name: 'SrkNotes V3 File', extensions: ['srknotes', 'json'] }] }); if (!tp) return false; tauriFilePathRef.current = tp; }
        await tauri.fs.writeTextFile(tp, json); isDirtyRef.current = false;
        const name = getFileNameFromPath(tp); await registerRecentFile({ name, filePath: tp }); showToast(`Saved: ${name}`); return true;
      } catch { tauriFilePathRef.current = null; showToast('Save failed'); return false; }
    }
    try {
      if (window.showSaveFilePicker) {
        if (!fileHandleRef.current) fileHandleRef.current = await window.showSaveFilePicker({ suggestedName: 'Untitled.srknotes', types: [{ description: 'SrkNotes V3 File', accept: { 'application/json': ['.srknotes', '.json'] } }] });
        const w = await fileHandleRef.current.createWritable(); await w.write(json); await w.close();
        isDirtyRef.current = false; await registerRecentFile({ name: fileHandleRef.current.name, handle: fileHandleRef.current }); showToast(`Saved: ${fileHandleRef.current.name}`); return true;
      }
    } catch (err) { if (err?.name === 'AbortError') return false; fileHandleRef.current = null; }
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' })), a = document.createElement('a'); a.href = url; a.download = 'Untitled.srknotes'; a.click(); URL.revokeObjectURL(url);
    isDirtyRef.current = false; showToast('Board Downloaded'); return true;
  }, [buildBoardJson, registerRecentFile, showToast]);

  useEffect(() => {
    const id = setInterval(async () => {
      const tauri = getTauriApi(), hasTauri = Boolean(tauri?.fs?.writeTextFile && tauriFilePathRef.current), hasBrowser = !hasTauri && Boolean(fileHandleRef.current);
      if ((!hasTauri && !hasBrowser) || !isDirtyRef.current || isAutoSavingRef.current || activeStrokeRef.current || activeLaserRef.current || transformStateRef.current || insertSpaceRef.current) return;
      isAutoSavingRef.current = true;
      try {
        const json = buildBoardJson();
        if (hasTauri) { await tauri.fs.writeTextFile(tauriFilePathRef.current, json); isDirtyRef.current = false; }
        else if (hasBrowser) { const w = await fileHandleRef.current.createWritable(); await w.write(json); await w.close(); isDirtyRef.current = false; }
      } catch {} finally { isAutoSavingRef.current = false; }
    }, 5000);
    return () => clearInterval(id);
  }, [buildBoardJson]);

  const forceCloseMainWindow = useCallback(async () => {
    allowCloseRef.current = true; setShowExitPrompt(false);
    const tauri = getTauriApi();
    try { const win = tauri?.window?.getCurrentWindow?.() || tauri?.webviewWindow?.getCurrentWebviewWindow?.() || tauri?.window?.appWindow; if (win?.destroy) { await win.destroy(); return; } if (win?.close) { await win.close(); return; } } catch {}
    window.close();
  }, []);

  useEffect(() => {
    const onBeforeUnload = (e) => { if (!allowCloseRef.current && (isDirtyRef.current || strokesRef.current.length > 0)) { e.preventDefault(); e.returnValue = ''; setShowExitPrompt(true); } };
    window.addEventListener('beforeunload', onBeforeUnload);
    let unlistenClose = null; const tauri = getTauriApi(), win = tauri?.window?.getCurrentWindow?.() || tauri?.webviewWindow?.getCurrentWebviewWindow?.() || tauri?.window?.appWindow;
    if (win?.onCloseRequested) Promise.resolve(win.onCloseRequested((ev) => { if (!allowCloseRef.current) { ev.preventDefault(); setShowExitPrompt(true); } })).then((fn) => { unlistenClose = fn; }).catch(() => {});
    return () => { window.removeEventListener('beforeunload', onBeforeUnload); if (typeof unlistenClose === 'function') unlistenClose(); };
  }, []);

  const handleOpenBoardClick = useCallback(async () => {
    const tauri = getTauriApi();
    if (tauri?.dialog?.open && tauri?.fs?.readTextFile) {
      try {
        const sel = await tauri.dialog.open({ multiple: false, directory: false, filters: [{ name: 'SrkNotes V3 File', extensions: ['srknotes', 'json'] }] });
        if (!sel || Array.isArray(sel)) return;
        const parsed = JSON.parse(await tauri.fs.readTextFile(sel)); tauriFilePathRef.current = sel; fileHandleRef.current = null;
        const name = getFileNameFromPath(sel); loadParsedBoard(parsed, name); await registerRecentFile({ name, filePath: sel });
      } catch { showToast('Could not open board file'); }
      return;
    }
    try {
      if (window.showOpenFilePicker) {
        const [handle] = await window.showOpenFilePicker({ types: [{ description: 'SrkNotes V3 File', accept: { 'application/json': ['.srknotes', '.json'] } }] });
        fileHandleRef.current = handle; tauriFilePathRef.current = null;
        loadParsedBoard(JSON.parse(await (await handle.getFile()).text()), handle.name); await registerRecentFile({ name: handle.name, handle }); return;
      }
    } catch (err) { if (err?.name === 'AbortError') return; }
    fileInputRef.current?.click();
  }, [loadParsedBoard, registerRecentFile, showToast]);

  const handleFallbackOpenFile = useCallback((e) => {
    const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
    const r = new FileReader(); r.onload = (ev) => { try { fileHandleRef.current = null; tauriFilePathRef.current = null; loadParsedBoard(JSON.parse(String(ev.target?.result || '{}')), file.name); } catch { showToast('Invalid board file'); } }; r.readAsText(file);
  }, [loadParsedBoard, showToast]);

  const renderExportCanvas = useCallback((format = 'png') => {
    const items = strokesRef.current, bounds = getCombinedBounds(items), pad = 48;
    const exportW = bounds ? Math.max(800, Math.ceil(bounds.maxX - bounds.minX + pad * 2)) : window.innerWidth;
    const exportH = bounds ? Math.max(600, Math.ceil(bounds.maxY - bounds.minY + pad * 2)) : window.innerHeight;
    const scale = Math.min(2, 3200 / Math.max(exportW, exportH)), off = document.createElement('canvas'); off.width = Math.round(exportW * scale); off.height = Math.round(exportH * scale);
    const ctx = off.getContext('2d'), themeObj = CANVAS_THEMES[stateRef.current.theme] || CANVAS_THEMES['dark-1'];
    ctx.fillStyle = themeObj.bg; ctx.fillRect(0, 0, off.width, off.height);
    ctx.save(); ctx.scale(scale, scale);
    drawGrid(ctx, { zoom: 1, x: bounds ? -bounds.minX + pad : 0, y: bounds ? -bounds.minY + pad : 0 }, exportW, exportH, stateRef.current.gridMode, themeObj);
    if (bounds) ctx.translate(-bounds.minX + pad, -bounds.minY + pad);
    for (const s of items) if (s.type === 'image') drawStroke(ctx, s, stateRef.current.theme, imageCacheRef.current);
    for (const s of items) if (s.type === 'highlighter') drawStroke(ctx, s, stateRef.current.theme, imageCacheRef.current);
    for (const s of items) if (s.type !== 'image' && s.type !== 'highlighter') drawStroke(ctx, s, stateRef.current.theme, imageCacheRef.current);
    ctx.restore(); return { canvas: off, format };
  }, []);

  const handleExportPng = useCallback(async () => {
    const url = renderExportCanvas('png').canvas.toDataURL('image/png'), tauri = getTauriApi();
    if (tauri?.dialog?.save && tauri?.fs?.writeFile) {
      try { const tp = await tauri.dialog.save({ defaultPath: `SrkNotes-${Date.now()}.png`, filters: [{ name: 'PNG Image', extensions: ['png'] }] }); if (!tp) return; await tauri.fs.writeFile(tp, dataUrlToUint8Array(url)); showToast(`Exported: ${getFileNameFromPath(tp)}`); } catch { showToast('PNG export failed'); }
      return;
    }
    const a = document.createElement('a'); a.href = url; a.download = `SrkNotes-${Date.now()}.png`; a.click(); showToast('Exported PNG');
  }, [renderExportCanvas, showToast]);

  const handleExportPdf = useCallback(async () => {
    const { canvas } = renderExportCanvas('jpeg'), pdfBytes = buildPdfBytesFromJpeg(canvas.toDataURL('image/jpeg', 0.92), canvas.width, canvas.height), tauri = getTauriApi();
    if (tauri?.dialog?.save && tauri?.fs?.writeFile) {
      try { const tp = await tauri.dialog.save({ defaultPath: `SrkNotes-${Date.now()}.pdf`, filters: [{ name: 'PDF Document', extensions: ['pdf'] }] }); if (!tp) return; await tauri.fs.writeFile(tp, pdfBytes); showToast(`Exported: ${getFileNameFromPath(tp)}`); } catch { showToast('PDF export failed'); }
      return;
    }
    const url = URL.createObjectURL(new Blob([pdfBytes], { type: 'application/pdf' })), a = document.createElement('a'); a.href = url; a.download = `SrkNotes-${Date.now()}.pdf`; a.click(); URL.revokeObjectURL(url); showToast('Exported PDF');
  }, [renderExportCanvas, showToast]);

  const minViewport = typeof window !== 'undefined' ? Math.min(window.innerWidth, window.innerHeight) : 800;
  const pieRadius = Math.max(66, Math.min(104, Math.round(minViewport * 0.125))), pieItemSize = Math.max(36, Math.min(44, Math.round(pieRadius * 0.44)));

  // Radial Pie Menu: 200ms Delayed Selection on Threshold Bypass + Clockwise Fade-Out
  useEffect(() => {
    if (!pieMenu || pieMenu.closing) return;
    const selectThreshold = Math.round(pieRadius * 0.72);
    const getSectorIndex = (cx, cy, px, py) => {
      const dx = px - cx, dy = py - cy; if (Math.hypot(dx, dy) < 18) return -1;
      return Math.floor((((((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360) + 22.5) % 360) / 45) % 8;
    };
    const onMove = (e) => {
      const cur = pieMenuRef.current; if (!cur || cur.closing) return;
      const dist = Math.hypot(e.clientX - cur.x, e.clientY - cur.y), idx = getSectorIndex(cur.x, cur.y, e.clientX, e.clientY);
      if (idx !== cur.activeIndex) setPieMenu((prev) => (prev && !prev.closing ? { ...prev, activeIndex: idx } : prev));
      if (idx !== -1 && dist >= selectThreshold) {
        if (piePendingIdxRef.current !== idx) {
          if (pieSelectTimerRef.current) clearTimeout(pieSelectTimerRef.current);
          piePendingIdxRef.current = idx;
          pieSelectTimerRef.current = setTimeout(() => {
            pieSelectTimerRef.current = null; piePendingIdxRef.current = -1;
            const latest = pieMenuRef.current;
            if (latest && !latest.closing) { penBarrelDownRef.current = false; selectToolFromPie(RADIAL_PIE_ITEMS[idx].id); }
          }, 200);
        }
      } else {
        if (pieSelectTimerRef.current) { clearTimeout(pieSelectTimerRef.current); pieSelectTimerRef.current = null; }
        piePendingIdxRef.current = -1;
      }
      if (cur.triggeredBy === 'pen-hover' && e.pointerType === 'pen' && (e.buttons & 2) === 0 && (e.buttons & 32) === 0) {
        penBarrelDownRef.current = false;
        if (idx !== -1) selectToolFromPie(RADIAL_PIE_ITEMS[idx].id); else closePieMenuClockwise();
      }
    };
    const onUp = (e) => {
      const cur = pieMenuRef.current; if (!cur || cur.closing) return;
      if (cur.triggeredBy === 'pen' && (e.button === 2 || e.button === 5)) {
        const idx = getSectorIndex(cur.x, cur.y, e.clientX, e.clientY);
        if (idx !== -1) selectToolFromPie(RADIAL_PIE_ITEMS[idx].id); else closePieMenuClockwise();
      }
    };
    window.addEventListener('pointermove', onMove, { passive: true }); window.addEventListener('pointerup', onUp);
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); if (pieSelectTimerRef.current) { clearTimeout(pieSelectTimerRef.current); pieSelectTimerRef.current = null; } piePendingIdxRef.current = -1; };
  }, [Boolean(pieMenu && !pieMenu.closing), pieRadius, selectToolFromPie, closePieMenuClockwise]);

  // 60 FPS Rendering Engine Loop
  useEffect(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    const resize = () => { const dpr = window.devicePixelRatio || 1; canvas.width = Math.round(window.innerWidth * dpr); canvas.height = Math.round(window.innerHeight * dpr); canvas.style.width = `${window.innerWidth}px`; canvas.style.height = `${window.innerHeight}px`; needsRenderRef.current = true; };
    resize(); window.addEventListener('resize', resize); window.addEventListener('orientationchange', resize); window.visualViewport?.addEventListener('resize', resize);

    let rafId = null;
    const renderFrame = () => {
      rafId = requestAnimationFrame(renderFrame);
      const now = performance.now(), hasEraserTrail = eraserTrailRef.current.length > 0, hasLaserStrokes = laserStrokesRef.current.length > 0 || activeLaserRef.current !== null, hasLaserHover = laserHoverTrailRef.current.length > 0;
      if (!needsRenderRef.current && !hasEraserTrail && !hasLaserStrokes && !hasLaserHover) return;
      needsRenderRef.current = false;

      const dpr = window.devicePixelRatio || 1, width = window.innerWidth, height = window.innerHeight, cam = cameraRef.current, curTheme = stateRef.current.theme, themeObj = CANVAS_THEMES[curTheme] || CANVAS_THEMES['dark-1'];
      ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = themeObj.bg; ctx.fillRect(0, 0, width, height);
      drawGrid(ctx, cam, width, height, stateRef.current.gridMode, themeObj);

      const vb = { minX: -cam.x / cam.zoom - 40, minY: -cam.y / cam.zoom - 40, maxX: (width - cam.x) / cam.zoom + 40, maxY: (height - cam.y) / cam.zoom + 40 };
      ctx.save(); ctx.translate(cam.x, cam.y); ctx.scale(cam.zoom, cam.zoom);

      const strokes = strokesRef.current, active = activeStrokeRef.current, selectedSet = selectedIdsRef.current;
      for (const s of strokes) if (s.type === 'image' && boxesIntersect(s.bounds || computeBounds(s), vb)) drawStroke(ctx, s, curTheme, imageCacheRef.current);
      for (const s of strokes) if (s.type === 'highlighter' && boxesIntersect(s.bounds || computeBounds(s), vb)) drawStroke(ctx, s, curTheme, imageCacheRef.current);
      if (active && active.type === 'highlighter') drawStroke(ctx, active, curTheme, imageCacheRef.current);
      for (const s of strokes) if (s.type !== 'highlighter' && s.type !== 'image' && !(s.type === 'text' && s.id === stateRef.current.editingTextId) && boxesIntersect(s.bounds || computeBounds(s), vb)) drawStroke(ctx, s, curTheme, imageCacheRef.current);
      if (active && active.type !== 'highlighter') drawStroke(ctx, active, curTheme, imageCacheRef.current);

      if (insertSpaceRef.current) {
        const { startY, currentY } = insertSpaceRef.current, dy = currentY - startY;
        ctx.save(); ctx.fillStyle = dy >= 0 ? 'rgba(56, 189, 248, 0.14)' : 'rgba(244, 114, 182, 0.14)'; ctx.fillRect(vb.minX, Math.min(startY, currentY), vb.maxX - vb.minX, Math.abs(dy));
        ctx.strokeStyle = dy >= 0 ? themeObj.selectionStroke : '#F472B6'; ctx.lineWidth = 1.6 / cam.zoom;
        ctx.setLineDash([6 / cam.zoom, 5 / cam.zoom]); ctx.beginPath(); ctx.moveTo(vb.minX, startY); ctx.lineTo(vb.maxX, startY); ctx.stroke();
        ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(vb.minX, currentY); ctx.lineTo(vb.maxX, currentY); ctx.stroke(); ctx.restore();
      } else if (stateRef.current.tool === 'insert-space' && insertSpaceHoverYRef.current !== null) {
        ctx.save(); ctx.strokeStyle = themeObj.selectionStroke; ctx.globalAlpha = 0.6; ctx.lineWidth = 1.4 / cam.zoom; ctx.setLineDash([6 / cam.zoom, 5 / cam.zoom]);
        ctx.beginPath(); ctx.moveTo(vb.minX, insertSpaceHoverYRef.current); ctx.lineTo(vb.maxX, insertSpaceHoverYRef.current); ctx.stroke(); ctx.restore();
      }

      const isTransforming = transformStateRef.current?.mode === 'scale' || transformStateRef.current?.mode === 'rotate' || transformStateRef.current?.mode === 'move';
      if (selectedSet.size > 0 && !isTransforming) {
        const sb = getCombinedBounds(strokes.filter((s) => selectedSet.has(s.id)));
        if (sb) {
          const pad = 8 / cam.zoom, x1 = sb.minX - pad, y1 = sb.minY - pad, x2 = sb.maxX + pad, y2 = sb.maxY + pad, cx = (x1 + x2) * 0.5, cy = (y1 + y2) * 0.5, rotY = y1 - 28 / cam.zoom, hs = 7.5 / cam.zoom;
          ctx.save(); ctx.strokeStyle = themeObj.selectionStroke; ctx.fillStyle = themeObj.selectionFill; ctx.lineWidth = 1.4 / cam.zoom;
          ctx.setLineDash([5 / cam.zoom, 4 / cam.zoom]); ctx.fillRect(x1, y1, x2 - x1, y2 - y1); ctx.strokeRect(x1, y1, x2 - x1, y2 - y1); ctx.setLineDash([]);
          ctx.beginPath(); ctx.moveTo(cx, y1); ctx.lineTo(cx, rotY); ctx.stroke();
          ctx.fillStyle = themeObj.bg; ctx.beginPath(); ctx.arc(cx, rotY, (5 / cam.zoom) * 1.15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          for (const h of [{ x: x1, y: y1 }, { x: cx, y: y1 }, { x: x2, y: y1 }, { x: x2, y: cy }, { x: x2, y: y2 }, { x: cx, y: y2 }, { x: x1, y: y2 }, { x: x1, y: cy }]) { ctx.fillRect(h.x - hs * 0.5, h.y - hs * 0.5, hs, hs); ctx.strokeRect(h.x - hs * 0.5, h.y - hs * 0.5, hs, hs); }
          const px = pivotRef.current ? pivotRef.current.x : cx, py = pivotRef.current ? pivotRef.current.y : cy, pr = 6.5 / cam.zoom;
          ctx.strokeStyle = '#F59E0B'; ctx.fillStyle = 'rgba(245, 158, 11, 0.25)'; ctx.lineWidth = 1.6 / cam.zoom;
          ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(px - pr * 1.5, py); ctx.lineTo(px + pr * 1.5, py); ctx.moveTo(px, py - pr * 1.5); ctx.lineTo(px, py + pr * 1.5); ctx.stroke(); ctx.restore();
        }
      }

      if (lassoRef.current && lassoRef.current.points.length >= 2) {
        const lPts = lassoRef.current.points;
        ctx.save(); ctx.fillStyle = themeObj.selectionFill; ctx.strokeStyle = themeObj.selectionStroke; ctx.lineWidth = 1.5 / cam.zoom; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.setLineDash([5 / cam.zoom, 4 / cam.zoom]);
        ctx.beginPath(); ctx.moveTo(lPts[0].x, lPts[0].y); for (let i = 1; i < lPts.length; i++) ctx.lineTo(lPts[i].x, lPts[i].y); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
      }

      if (hasLaserStrokes) {
        const idleMs = activeLaserRef.current ? 0 : now - laserLastActivityRef.current;
        if (idleMs > 2950) laserStrokesRef.current = [];
        else {
          const alpha = idleMs <= 2500 ? 1 : Math.max(0, 1 - (idleMs - 2500) / 450);
          for (const ls of activeLaserRef.current ? [...laserStrokesRef.current, activeLaserRef.current] : laserStrokesRef.current) {
            const pts = ls.points; if (!pts || pts.length < 2) continue; const hex = getAdaptiveColor(ls.colorId, curTheme);
            ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalAlpha = alpha * 0.42; ctx.strokeStyle = hex; ctx.shadowColor = hex; ctx.shadowBlur = 14; ctx.lineWidth = 7 / cam.zoom;
            ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let k = 1; k < pts.length - 1; k++) ctx.quadraticCurveTo(pts[k].x, pts[k].y, (pts[k].x + pts[k + 1].x) * 0.5, (pts[k].y + pts[k + 1].y) * 0.5); ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y); ctx.stroke();
            ctx.shadowBlur = 0; ctx.globalAlpha = alpha * 0.96; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2.4 / cam.zoom; ctx.stroke(); ctx.restore();
          }
        }
      }
      ctx.restore();

      if (hasEraserTrail) {
        const trail = eraserTrailRef.current.filter((pt) => now - pt.t < 240); eraserTrailRef.current = trail;
        if (trail.length > 1) {
          ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          for (let i = 1; i < trail.length; i++) { const life = 1 - (now - trail[i].t) / 240; ctx.strokeStyle = themeObj.eraserTrail; ctx.globalAlpha = Math.max(0, life * 0.85); ctx.lineWidth = Math.max(1.5, life * 10); ctx.beginPath(); ctx.moveTo(trail[i - 1].x, trail[i - 1].y); ctx.lineTo(trail[i].x, trail[i].y); ctx.stroke(); }
          ctx.restore();
        }
      }

      if (hasLaserHover) {
        const isLT = laserHoverTrailRef.current[laserHoverTrailRef.current.length - 1]?.kind !== 'draw', HOVER_LIFE = isLT ? 580 : 480;
        const hTrail = laserHoverTrailRef.current.filter((pt) => now - pt.t < HOVER_LIFE); laserHoverTrailRef.current = hTrail;
        if (hTrail.length > 0) {
          const hex = isLT ? getAdaptiveColor(stateRef.current.toolColors.laser, curTheme) : getAdaptiveColor(stateRef.current.toolColors.draw, curTheme);
          ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          for (let i = 1; i < hTrail.length; i++) {
            const p0 = hTrail[i - 1], p1 = hTrail[i]; if (p0.kind !== p1.kind) continue;
            const life = Math.max(0, 1 - (now - p1.t) / HOVER_LIFE), ease = life * life;
            if (isLT) {
              ctx.strokeStyle = hex; ctx.globalAlpha = ease * 0.65; ctx.lineWidth = Math.max(0.8, ease * 8.5); ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
              if (life > 0.35) { ctx.strokeStyle = '#FFFFFF'; ctx.globalAlpha = ease * 0.9; ctx.lineWidth = Math.max(0.5, ease * 2.6); ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke(); }
            } else { ctx.strokeStyle = hex; ctx.globalAlpha = ease * 0.18; ctx.lineWidth = Math.max(1.2, ease * Math.min(9, Math.max(5.5, (stateRef.current.strokeSize || 4) * 1.3))); ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke(); }
          }
          const tip = hTrail[hTrail.length - 1], tipLife = Math.max(0, 1 - (now - tip.t) / HOVER_LIFE);
          if (tipLife > 0.08) {
            if (isLT) {
              ctx.strokeStyle = hex; ctx.globalAlpha = tipLife * 0.85; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(tip.x, tip.y, 9.5, 0, Math.PI * 2); ctx.stroke();
              ctx.fillStyle = hex; ctx.shadowColor = hex; ctx.shadowBlur = 14; ctx.globalAlpha = tipLife; ctx.beginPath(); ctx.arc(tip.x, tip.y, 4.4 * tipLife, 0, Math.PI * 2); ctx.fill();
              ctx.shadowBlur = 0; ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(tip.x, tip.y, 1.8 * tipLife, 0, Math.PI * 2); ctx.fill();
            } else { ctx.fillStyle = hex; ctx.globalAlpha = tipLife * 0.27; ctx.beginPath(); ctx.arc(tip.x, tip.y, Math.max(2.6, (stateRef.current.strokeSize || 4) * 0.56), 0, Math.PI * 2); ctx.fill(); }
          }
          ctx.restore();
        }
      }
      ctx.restore();
    };
    rafId = requestAnimationFrame(renderFrame);
    return () => { if (rafId) cancelAnimationFrame(rafId); window.removeEventListener('resize', resize); window.removeEventListener('orientationchange', resize); window.visualViewport?.removeEventListener('resize', resize); };
  }, []);

  const clearHoldTimer = useCallback(() => { if (holdTimerRef.current) { clearTimeout(holdTimerRef.current); holdTimerRef.current = null; } }, []);
  const scheduleHoldRecognition = useCallback((worldPt) => {
    clearHoldTimer(); holdAnchorRef.current = { x: worldPt.x, y: worldPt.y };
    holdTimerRef.current = setTimeout(() => {
      const cur = activeStrokeRef.current; if (!cur || cur.type !== 'draw' || cur.snapped) return;
      const res = recognizeHeldShape(cur.points);
      if (res) {
        cur.points = res.points; cur.closed = Boolean(res.closed); cur.snapped = true;
        if (['Arrow', 'Rectangle', 'Square', 'Circle', 'Ellipse'].includes(res.label)) cur.colorId = getContrastingShapeColor(stateRef.current.toolColors.draw, stateRef.current.toolColors.shape);
        cur.bounds = computeBounds(cur); needsRenderRef.current = true; showToast(`Snapped: ${res.label}`);
      }
    }, 875);
  }, [clearHoldTimer, showToast]);

  // Pointer, Wheel & Multi-Touch Handlers
  const handlePointerDown = useCallback((e) => {
    ctrlTapCandidateRef.current = false; clearHamburgerTimers(); setHamburgerOpen(false);
    if (e.pointerType === 'pen' && (e.button === 2 || e.button === 5)) { e.preventDefault(); clearHoldTimer(); if (editingTextRef.current) commitEditingText(editingTextRef.current); openPieMenuAt(e.clientX, e.clientY, 'pen'); return; }
    if (pieMenuRef.current && !pieMenuRef.current.closing) { closePieMenuClockwise(); return; }
    if (e.button === 2) return;
    const canvas = canvasRef.current; if (!canvas) return;
    const { tool: curTool, isSpacePressed: spaceDown } = stateRef.current;
    if (spaceDown) return;
    if (editingTextRef.current) { e.preventDefault(); commitEditingText(editingTextRef.current); if (curTool === 'text') return; }

    if (curTool === 'text' && e.button !== 1) {
      e.preventDefault(); const wp = screenToWorld(e.clientX, e.clientY), th = 10 / cameraRef.current.zoom;
      let hitText = null; for (let i = strokesRef.current.length - 1; i >= 0; i--) { const it = strokesRef.current[i]; if (it.type === 'text' && isPointNearStroke(wp.x, wp.y, it, th)) { hitText = it; break; } }
      if (hitText) setEditingText({ id: hitText.id, text: hitText.text, x: hitText.x, y: hitText.y, fontSize: hitText.fontSize || 24, colorId: hitText.colorId, isNew: false, openedAt: performance.now() });
      else { const fs = strokeSizeToFontSize(stateRef.current.strokeSize); setEditingText({ id: makeId(), text: '', x: wp.x, y: wp.y - fs * 0.55, fontSize: fs, colorId: stateRef.current.toolColors.draw, isNew: true, openedAt: performance.now() }); }
      return;
    }

    canvas.setPointerCapture(e.pointerId);
    if (e.pointerType === 'touch') {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointersRef.current.size === 2) {
        clearHoldTimer(); activeStrokeRef.current = null; activeLaserRef.current = null; lassoRef.current = null; insertSpaceRef.current = null;
        const pts = Array.from(activePointersRef.current.values());
        pinchStateRef.current = { startDist: Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)), startZoom: cameraRef.current.zoom, lastMidX: (pts[0].x + pts[1].x) * 0.5, lastMidY: (pts[0].y + pts[1].y) * 0.5 };
        return;
      }
    }

    if (e.button === 1 || curTool === 'hand') { if (e.button === 1) e.preventDefault(); isPanningRef.current = true; panStartRef.current = { x: e.clientX, y: e.clientY, camX: cameraRef.current.x, camY: cameraRef.current.y }; return; }
    const wp = screenToWorld(e.clientX, e.clientY), cam = cameraRef.current;

    if (curTool === 'insert-space') {
      selectedIdsRef.current.clear(); pivotRef.current = null; const startY = wp.y, aff = new Set();
      for (const it of strokesRef.current) if ((it.bounds || computeBounds(it)).minY >= startY - 2) aff.add(it.id);
      insertSpaceRef.current = { startY, currentY: startY, originalStrokes: strokesRef.current, affectedIds: aff }; insertSpaceHoverYRef.current = null; needsRenderRef.current = true; return;
    }

    if (curTool === 'select') {
      if (selectedIdsRef.current.size > 0) {
        const sb = getCombinedBounds(strokesRef.current.filter((s) => selectedIdsRef.current.has(s.id)));
        if (sb) {
          const pad = 8 / cam.zoom, x1 = sb.minX - pad, y1 = sb.minY - pad, x2 = sb.maxX + pad, y2 = sb.maxY + pad, cx = (x1 + x2) * 0.5, cy = (y1 + y2) * 0.5, rotY = y1 - 28 / cam.zoom, hh = 12 / cam.zoom;
          const px = pivotRef.current ? pivotRef.current.x : cx, py = pivotRef.current ? pivotRef.current.y : cy;
          if (Math.hypot(wp.x - px, wp.y - py) <= hh) { transformStateRef.current = { mode: 'pivot' }; return; }
          if (Math.hypot(wp.x - cx, wp.y - rotY) <= hh) {
            if (!pivotRef.current) pivotRef.current = { x: cx, y: cy };
            transformStateRef.current = { mode: 'rotate', pivot: { x: px, y: py }, startAngle: Math.atan2(wp.y - py, wp.x - px) };
            dragOriginalStrokesRef.current = strokesRef.current.map((s) => (selectedIdsRef.current.has(s.id) ? JSON.parse(JSON.stringify(s)) : s));
            setIsHidingTransformUI(true); needsRenderRef.current = true; return;
          }
          const hitScale = [{ name: 'tl', x: x1, y: y1 }, { name: 't', x: cx, y: y1 }, { name: 'tr', x: x2, y: y1 }, { name: 'r', x: x2, y: cy }, { name: 'br', x: x2, y: y2 }, { name: 'b', x: cx, y: y2 }, { name: 'bl', x: x1, y: y2 }, { name: 'l', x: x1, y: cy }].find((h) => Math.hypot(wp.x - h.x, wp.y - h.y) <= hh);
          if (hitScale) {
            transformStateRef.current = { mode: 'scale', handle: hitScale.name, origBox: { x1, y1, x2, y2 }, origPivot: pivotRef.current ? { ...pivotRef.current } : null };
            dragOriginalStrokesRef.current = strokesRef.current.map((s) => (selectedIdsRef.current.has(s.id) ? JSON.parse(JSON.stringify(s)) : s));
            setIsHidingTransformUI(true); needsRenderRef.current = true; return;
          }
        }
      }
      const th = 10 / cam.zoom; let hitItem = null;
      for (let i = strokesRef.current.length - 1; i >= 0; i--) if (isPointNearStroke(wp.x, wp.y, strokesRef.current[i], th)) { hitItem = strokesRef.current[i]; break; }
      if (hitItem) {
        if (hitItem.type === 'text' && e.detail >= 2) {
          e.preventDefault(); try { canvas.releasePointerCapture(e.pointerId); } catch {}
          selectedIdsRef.current.clear(); pivotRef.current = null;
          setEditingText({ id: hitItem.id, text: hitItem.text, x: hitItem.x, y: hitItem.y, fontSize: hitItem.fontSize || 24, colorId: hitItem.colorId, isNew: false, openedAt: performance.now() }); return;
        }
        const members = hitItem.groupId ? strokesRef.current.filter((s) => s.groupId === hitItem.groupId).map((s) => s.id) : [hitItem.id];
        if (e.shiftKey) { if (selectedIdsRef.current.has(hitItem.id)) members.forEach((id) => selectedIdsRef.current.delete(id)); else members.forEach((id) => selectedIdsRef.current.add(id)); pivotRef.current = null; }
        else if (!selectedIdsRef.current.has(hitItem.id)) { selectedIdsRef.current = new Set(members); pivotRef.current = null; }
        transformStateRef.current = { mode: 'move', startX: wp.x, startY: wp.y, origPivot: pivotRef.current ? { ...pivotRef.current } : null };
        dragOriginalStrokesRef.current = strokesRef.current; needsRenderRef.current = true;
      } else {
        const baseSelection = e.shiftKey ? new Set(selectedIdsRef.current) : new Set();
        if (!e.shiftKey) { selectedIdsRef.current.clear(); pivotRef.current = null; }
        lassoRef.current = { points: [{ x: wp.x, y: wp.y }], bounds: { minX: wp.x, minY: wp.y, maxX: wp.x, maxY: wp.y }, baseSelection }; needsRenderRef.current = true;
      }
      return;
    }

    if (curTool === 'eraser') {
      erasedThisDragRef.current = false; preEraseSnapshotRef.current = strokesRef.current; eraserTrailRef.current.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      const rem = strokesRef.current.filter((s) => !isPointNearStroke(wp.x, wp.y, s, 12 / cam.zoom));
      if (rem.length !== strokesRef.current.length) { erasedThisDragRef.current = true; strokesRef.current = rem; selectedIdsRef.current.clear(); pivotRef.current = null; needsRenderRef.current = true; }
      return;
    }

    if (curTool === 'laser') { laserHoverTrailRef.current = []; laserLastActivityRef.current = performance.now(); activeLaserRef.current = { id: makeId(), colorId: stateRef.current.toolColors.laser, points: [{ x: wp.x, y: wp.y }], createdAt: performance.now() }; needsRenderRef.current = true; return; }

    if (curTool === 'coord-grid') {
      selectedIdsRef.current.clear(); pivotRef.current = null; shapeOriginRef.current = { x: wp.x, y: wp.y };
      const g = { id: makeId(), type: 'coord-grid', shapeMode: 'coord-grid', x: wp.x, y: wp.y, w: 24, h: 24, colorId: stateRef.current.toolColors.shape || 'yellow', size: stateRef.current.strokeSize, rotation: 0 };
      g.bounds = computeBounds(g); activeStrokeRef.current = g; needsRenderRef.current = true; return;
    }

    if (curTool === 'rect' || curTool === 'circle' || curTool === 'arrow') {
      selectedIdsRef.current.clear(); pivotRef.current = null; shapeOriginRef.current = { x: wp.x, y: wp.y }; const closed = curTool === 'rect' || curTool === 'circle';
      const ns = { id: makeId(), type: 'draw', shapeMode: curTool, colorId: stateRef.current.toolColors.shape || 'yellow', size: stateRef.current.strokeSize, dash: stateRef.current.dashStyle, fill: closed ? stateRef.current.fillMode : 'none', closed, snapped: true, points: buildShapePoints(curTool, wp, wp, e.shiftKey) };
      ns.bounds = computeBounds(ns); activeStrokeRef.current = ns; needsRenderRef.current = true; return;
    }

    if (curTool === 'draw' || curTool === 'pencil' || curTool === 'highlighter') {
      selectedIdsRef.current.clear(); pivotRef.current = null;
      activeStrokeRef.current = { id: makeId(), type: curTool, colorId: curTool === 'highlighter' ? stateRef.current.toolColors.highlighter : curTool === 'pencil' ? stateRef.current.toolColors.pencil : stateRef.current.toolColors.draw, size: stateRef.current.strokeSize, dash: curTool === 'draw' ? stateRef.current.dashStyle : 'solid', fill: curTool === 'draw' ? stateRef.current.fillMode : 'none', closed: false, snapped: false, points: [{ x: wp.x, y: wp.y, p: e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.56 }] };
      if (curTool === 'draw') scheduleHoldRecognition(wp); needsRenderRef.current = true;
    }
  }, [clearHamburgerTimers, clearHoldTimer, closePieMenuClockwise, commitEditingText, openPieMenuAt, scheduleHoldRecognition, screenToWorld]);

  const handlePointerMove = useCallback((e) => {
    if (e.pointerType === 'pen') {
      const bp = (e.buttons & 2) !== 0 || (e.buttons & 32) !== 0;
      if (bp && !penBarrelDownRef.current && !(pieMenuRef.current && !pieMenuRef.current.closing)) { penBarrelDownRef.current = true; clearHamburgerTimers(); setHamburgerOpen(false); clearHoldTimer(); openPieMenuAt(e.clientX, e.clientY, 'pen-hover'); return; }
      else if (!bp && penBarrelDownRef.current) penBarrelDownRef.current = false;
    }
    if ((pieMenuRef.current && !pieMenuRef.current.closing) || stateRef.current.isSpacePressed) return;

    if (e.pointerType === 'touch' && activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointersRef.current.size === 2 && pinchStateRef.current) {
        const pts = Array.from(activePointersRef.current.values()), ps = pinchStateRef.current, cam = cameraRef.current;
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y), mx = (pts[0].x + pts[1].x) * 0.5, my = (pts[0].y + pts[1].y) * 0.5, tz = Math.max(0.1, Math.min(8, ps.startZoom * (dist / ps.startDist)));
        cam.x = mx - ((ps.lastMidX - cam.x) / cam.zoom) * tz; cam.y = my - ((ps.lastMidY - cam.y) / cam.zoom) * tz; cam.zoom = tz; ps.lastMidX = mx; ps.lastMidY = my; needsRenderRef.current = true; syncFlags(); return;
      }
    }

    if (isPanningRef.current) {
      if (e.pointerType === 'mouse' && e.buttons === 0) { isPanningRef.current = false; return; }
      cameraRef.current.x = panStartRef.current.camX + (e.clientX - panStartRef.current.x); cameraRef.current.y = panStartRef.current.camY + (e.clientY - panStartRef.current.y); needsRenderRef.current = true; return;
    }

    const wp = screenToWorld(e.clientX, e.clientY);
    if (insertSpaceRef.current) { const dy = wp.y - insertSpaceRef.current.startY; insertSpaceRef.current.currentY = wp.y; strokesRef.current = insertSpaceRef.current.originalStrokes.map((s) => (insertSpaceRef.current.affectedIds.has(s.id) ? translateItem(s, 0, dy) : s)); needsRenderRef.current = true; return; }
    if (stateRef.current.tool === 'insert-space' && e.buttons === 0) { insertSpaceHoverYRef.current = wp.y; needsRenderRef.current = true; return; }

    if (transformStateRef.current) {
      const ts = transformStateRef.current;
      if (ts.mode === 'pivot') { pivotRef.current = { x: wp.x, y: wp.y }; needsRenderRef.current = true; return; }
      if (ts.mode === 'rotate' && dragOriginalStrokesRef.current) {
        let d = Math.atan2(wp.y - ts.pivot.y, wp.x - ts.pivot.x) - ts.startAngle; if (e.shiftKey) d = Math.round(d / ((15 * Math.PI) / 180)) * ((15 * Math.PI) / 180);
        strokesRef.current = dragOriginalStrokesRef.current.map((s) => (selectedIdsRef.current.has(s.id) ? rotateItem(s, ts.pivot.x, ts.pivot.y, d) : s)); needsRenderRef.current = true; return;
      }
      if (ts.mode === 'scale' && dragOriginalStrokesRef.current) {
        const { x1, y1, x2, y2 } = ts.origBox, bw = Math.max(8, x2 - x1), bh = Math.max(8, y2 - y1), h = ts.handle;
        let ax = (x1 + x2) * 0.5, ay = (y1 + y2) * 0.5, sx = 1, sy = 1;
        if (h.includes('r')) { ax = x1; sx = Math.max(0.08, (wp.x - x1) / bw); } else if (h.includes('l')) { ax = x2; sx = Math.max(0.08, (x2 - wp.x) / bw); }
        if (h.includes('b')) { ay = y1; sy = Math.max(0.08, (wp.y - y1) / bh); } else if (h.includes('t')) { ay = y2; sy = Math.max(0.08, (y2 - wp.y) / bh); }
        if (e.shiftKey && h.length === 2) { const u = (sx + sy) * 0.5; sx = u; sy = u; }
        strokesRef.current = dragOriginalStrokesRef.current.map((s) => (selectedIdsRef.current.has(s.id) ? scaleItem(s, ax, ay, sx, sy) : s));
        if (ts.origPivot) pivotRef.current = { x: ax + (ts.origPivot.x - ax) * sx, y: ay + (ts.origPivot.y - ay) * sy }; needsRenderRef.current = true; return;
      }
      if (ts.mode === 'move' && dragOriginalStrokesRef.current) {
        const dx = wp.x - ts.startX, dy = wp.y - ts.startY;
        strokesRef.current = dragOriginalStrokesRef.current.map((s) => (selectedIdsRef.current.has(s.id) ? translateItem(s, dx, dy) : s));
        if (ts.origPivot) pivotRef.current = { x: ts.origPivot.x + dx, y: ts.origPivot.y + dy }; needsRenderRef.current = true; return;
      }
    }

    if (lassoRef.current) {
      const l = lassoRef.current, last = l.points[l.points.length - 1];
      if (!last || Math.hypot(wp.x - last.x, wp.y - last.y) >= 3.5 / cameraRef.current.zoom) {
        l.points.push({ x: wp.x, y: wp.y });
        if (wp.x < l.bounds.minX) l.bounds.minX = wp.x; if (wp.y < l.bounds.minY) l.bounds.minY = wp.y; if (wp.x > l.bounds.maxX) l.bounds.maxX = wp.x; if (wp.y > l.bounds.maxY) l.bounds.maxY = wp.y;
        const tr = 6 / cameraRef.current.zoom, hits = new Set(l.baseSelection);
        for (const s of strokesRef.current) if (!hits.has(s.id) && isItemHitByLasso(s, l.points, l.bounds, tr)) hits.add(s.id);
        selectedIdsRef.current = expandSelectionWithGroups(hits, strokesRef.current); pivotRef.current = null; needsRenderRef.current = true;
      }
      return;
    }

    if (stateRef.current.tool === 'eraser' && preEraseSnapshotRef.current !== null) {
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e], th = 12 / cameraRef.current.zoom, now = performance.now();
      for (const ev of evs) { eraserTrailRef.current.push({ x: ev.clientX, y: ev.clientY, t: now }); const p = screenToWorld(ev.clientX, ev.clientY), rem = strokesRef.current.filter((s) => !isPointNearStroke(p.x, p.y, s, th)); if (rem.length !== strokesRef.current.length) { erasedThisDragRef.current = true; strokesRef.current = rem; selectedIdsRef.current.clear(); pivotRef.current = null; } }
      needsRenderRef.current = true; return;
    }

    if (activeLaserRef.current) {
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e], pts = activeLaserRef.current.points;
      for (const ev of evs) { const p = screenToWorld(ev.clientX, ev.clientY), last = pts[pts.length - 1]; if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1.2) pts.push({ x: p.x, y: p.y }); }
      laserLastActivityRef.current = performance.now(); needsRenderRef.current = true; return;
    }

    if ((stateRef.current.tool === 'laser' || stateRef.current.tool === 'draw') && e.buttons === 0) {
      const kind = stateRef.current.tool, now = performance.now(), trail = laserHoverTrailRef.current, last = trail[trail.length - 1];
      if (last && last.kind === kind) {
        const dist = Math.hypot(e.clientX - last.x, e.clientY - last.y);
        if (dist > 1.5) { const steps = Math.min(40, Math.max(1, Math.ceil(dist / 2.5))); for (let s = 1; s <= steps; s++) { const t = s / steps; trail.push({ x: last.x + (e.clientX - last.x) * t, y: last.y + (e.clientY - last.y) * t, t: last.t + (now - last.t) * t, kind }); } }
      } else laserHoverTrailRef.current = [{ x: e.clientX, y: e.clientY, t: now, kind }];
      needsRenderRef.current = true; return;
    }

    if (activeStrokeRef.current) {
      const cur = activeStrokeRef.current;
      if (cur.shapeMode === 'coord-grid' && shapeOriginRef.current) {
        let dx = wp.x - shapeOriginRef.current.x, dy = wp.y - shapeOriginRef.current.y;
        if (e.shiftKey) { const side = Math.max(Math.abs(dx), Math.abs(dy)); dx = (dx < 0 ? -1 : 1) * side; dy = (dy < 0 ? -1 : 1) * side; }
        cur.x = Math.min(shapeOriginRef.current.x, shapeOriginRef.current.x + dx); cur.y = Math.min(shapeOriginRef.current.y, shapeOriginRef.current.y + dy);
        cur.w = Math.max(20, Math.abs(dx)); cur.h = Math.max(20, Math.abs(dy)); cur.bounds = computeBounds(cur); needsRenderRef.current = true; return;
      }
      if (cur.shapeMode && shapeOriginRef.current) { cur.points = buildShapePoints(cur.shapeMode, shapeOriginRef.current, wp, e.shiftKey); cur.bounds = computeBounds(cur); needsRenderRef.current = true; return; }
      if (cur.snapped) return;
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e], pts = cur.points;
      for (const ev of evs) { const p = screenToWorld(ev.clientX, ev.clientY), last = pts[pts.length - 1]; if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1.1 / cameraRef.current.zoom) pts.push({ x: p.x, y: p.y, p: ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 0.56 }); }
      if (cur.type === 'draw' && holdAnchorRef.current && Math.hypot(wp.x - holdAnchorRef.current.x, wp.y - holdAnchorRef.current.y) > 6 / cameraRef.current.zoom) scheduleHoldRecognition(wp);
      needsRenderRef.current = true;
    }
  }, [clearHamburgerTimers, clearHoldTimer, openPieMenuAt, scheduleHoldRecognition, screenToWorld, syncFlags]);

  const handlePointerUp = useCallback((e) => {
    clearHoldTimer();
    if (e.pointerType === 'touch') { activePointersRef.current.delete(e.pointerId); if (activePointersRef.current.size < 2) pinchStateRef.current = null; }
    if (isPanningRef.current) { isPanningRef.current = false; return; }
    if (insertSpaceRef.current) {
      const { startY, currentY, originalStrokes, affectedIds } = insertSpaceRef.current; insertSpaceRef.current = null;
      if (Math.abs(currentY - startY) > 0.5 && affectedIds.size > 0) { historyRef.current.past.push(originalStrokes); if (historyRef.current.past.length > 100) historyRef.current.past.shift(); historyRef.current.future = []; isDirtyRef.current = true; syncFlags(); }
      needsRenderRef.current = true; return;
    }
    if (transformStateRef.current) {
      const mode = transformStateRef.current.mode; transformStateRef.current = null; if (mode !== 'move') setIsHidingTransformUI(false);
      if (mode !== 'pivot' && dragOriginalStrokesRef.current && strokesRef.current !== dragOriginalStrokesRef.current) { historyRef.current.past.push(dragOriginalStrokesRef.current); historyRef.current.future = []; isDirtyRef.current = true; syncFlags(); }
      dragOriginalStrokesRef.current = null; needsRenderRef.current = true; return;
    }
    if (lassoRef.current) { lassoRef.current = null; needsRenderRef.current = true; return; }
    if (preEraseSnapshotRef.current !== null) { if (erasedThisDragRef.current) { historyRef.current.past.push(preEraseSnapshotRef.current); historyRef.current.future = []; isDirtyRef.current = true; syncFlags(); } preEraseSnapshotRef.current = null; erasedThisDragRef.current = false; return; }
    if (activeLaserRef.current) { laserStrokesRef.current.push(activeLaserRef.current); activeLaserRef.current = null; laserLastActivityRef.current = performance.now(); needsRenderRef.current = true; return; }
    if (activeStrokeRef.current) {
      const f = activeStrokeRef.current, sm = f.shapeMode; shapeOriginRef.current = null; activeStrokeRef.current = null;
      if (sm) {
        const b = computeBounds(f);
        if (Math.hypot(b.maxX - b.minX, b.maxY - b.minY) > 10) { f.bounds = b; if (sm === 'coord-grid') delete f.shapeMode; commitStrokes([...strokesRef.current, f]); } else needsRenderRef.current = true;
        if (['rect', 'circle', 'coord-grid'].includes(sm)) setTool(prevToolBeforeOneShotRef.current || 'draw');
      } else { f.bounds = computeBounds(f); commitStrokes([...strokesRef.current, f]); }
    }
  }, [clearHoldTimer, commitStrokes, syncFlags]);

  const handleWheel = useCallback((e) => { ctrlTapCandidateRef.current = false; e.preventDefault(); if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) zoomAtPoint(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX, e.clientY); }, [zoomAtPoint]);
  const handleDrop = useCallback((e) => { e.preventDefault(); Array.from(e.dataTransfer?.files || []).forEach((f) => { if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) importPdfFile(f); else if (f.type.startsWith('image/')) importImageFile(f); }); }, [importImageFile, importPdfFile]);
  useEffect(() => { const onPaste = (e) => { for (const it of e.clipboardData?.items || []) if (it.type.startsWith('image/')) { const b = it.getAsFile(); if (b) { e.preventDefault(); importImageFile(b); return; } } }; window.addEventListener('paste', onPaste); return () => window.removeEventListener('paste', onPaste); }, [importImageFile]);

  // Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key !== 'Control') ctrlTapCandidateRef.current = false;
      if (showExitPromptRef.current) { if (e.key === 'Escape') { e.preventDefault(); setShowExitPrompt(false); } return; }
      if (showStartModalRef.current) { if (e.key === 'Escape') { e.preventDefault(); handleCreateNewBoard(); } return; }
      if (showNewBoardPromptRef.current) { if (e.key === 'Escape') { e.preventDefault(); setShowNewBoardPrompt(false); } return; }

      const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
      if (e.altKey && key === 'g') { e.preventDefault(); closePieMenuClockwise(); handleUngroupSelected(); return; }

      if (e.key === 'Alt') {
        e.preventDefault();
        if (!e.repeat && !e.ctrlKey && !e.metaKey) {
          if (pieMenuRef.current && !pieMenuRef.current.closing) closePieMenuClockwise();
          else { clearHamburgerTimers(); setHamburgerOpen(false); clearHoldTimer(); openPieMenuAt(lastPointerPosRef.current.x, lastPointerPosRef.current.y, 'alt'); }
        }
        return;
      }

      if (pieMenuRef.current && !pieMenuRef.current.closing) { if (e.key === 'Escape') { e.preventDefault(); closePieMenuClockwise(); } return; }

      if (e.key === 'Control' && !e.repeat) {
        if (SHAPE_TOOL_IDS.includes(stateRef.current.tool)) { ctrlTapCandidateRef.current = true; return; }
        if (stateRef.current.tool === 'draw' && !ctrlTempEraserRef.current) {
          ctrlTempEraserRef.current = true;
          if (activeStrokeRef.current) { clearHoldTimer(); const f = activeStrokeRef.current; f.bounds = computeBounds(f); activeStrokeRef.current = null; commitStrokes([...strokesRef.current, f]); erasedThisDragRef.current = false; preEraseSnapshotRef.current = strokesRef.current; }
          setTool('eraser'); needsRenderRef.current = true;
        }
        return;
      }

      if ((e.key === 'Tab' || e.code === 'Backquote' || e.key === '`') && !mod && !e.altKey) {
        e.preventDefault(); ctrlTempEraserRef.current = false;
        if (activeLaserRef.current) { laserStrokesRef.current.push(activeLaserRef.current); activeLaserRef.current = null; laserLastActivityRef.current = performance.now(); }
        laserHoverTrailRef.current = []; setTool((p) => (p === 'draw' ? 'laser' : 'draw')); needsRenderRef.current = true; return;
      }

      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) { spacePanLastPosRef.current = { x: lastPointerPosRef.current.x, y: lastPointerPosRef.current.y }; setIsSpacePressed(true); } return; }

      if (e.key === 'Escape') {
        e.preventDefault(); setHamburgerOpen(false);
        const { tool: curTool, focusMode: inFocus, fillMode: curFill, dashStyle: curDash } = stateRef.current;
        const hasSel = selectedIdsRef.current.size > 0, hasLaser = laserStrokesRef.current.length > 0 || activeLaserRef.current !== null;
        if (inFocus || hasSel || hasLaser) { setFocusMode(false); selectedIdsRef.current.clear(); pivotRef.current = null; laserStrokesRef.current = []; activeLaserRef.current = null; setTool('select'); setFillMode('none'); setDashStyle('solid'); }
        else if (curTool === 'select') { if (curFill !== 'none' || curDash !== 'solid') { setFillMode('none'); setDashStyle('solid'); } else { setTool('draw'); setDashStyle('solid'); } }
        else { setTool('select'); setFillMode('none'); setDashStyle('solid'); }
        needsRenderRef.current = true; return;
      }

      if (mod && key === 'g') { e.preventDefault(); if (e.shiftKey) handleUngroupSelected(); else handleGroupSelected(); return; }
      if (mod && key === 's') { e.preventDefault(); handleSaveBoard(); return; }
      if (mod && key === 'o') { e.preventDefault(); handleOpenBoardClick(); return; }
      if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) handleRedo(); else handleUndo(); return; }
      if (mod && key === 'y') { e.preventDefault(); handleRedo(); return; }
      if (mod && key === 'a') { e.preventDefault(); ctrlTempEraserRef.current = false; setTool('select'); selectedIdsRef.current = new Set(strokesRef.current.map((s) => s.id)); pivotRef.current = null; needsRenderRef.current = true; return; }
      if (mod && key === 'c') { if (selectedIdsRef.current.size > 0) { clipboardRef.current = strokesRef.current.filter((s) => selectedIdsRef.current.has(s.id)).map((s) => JSON.parse(JSON.stringify(s))); showToast(`Copied ${clipboardRef.current.length} item(s)`); } return; }
      if (mod && (key === 'v' || key === 'd')) {
        if (key === 'd') e.preventDefault();
        const src = key === 'v' ? clipboardRef.current : strokesRef.current.filter((s) => selectedIdsRef.current.has(s.id)); if (!src.length) return;
        const offset = 24 / cameraRef.current.zoom, gMap = new Map();
        const cloned = src.map((s) => { let gid; if (s.groupId) { if (!gMap.has(s.groupId)) gMap.set(s.groupId, `grp_${makeId()}`); gid = gMap.get(s.groupId); } const c = translateItem({ ...JSON.parse(JSON.stringify(s)), id: makeId(), groupId: gid }, offset, offset); ensureImageLoaded(c); return c; });
        selectedIdsRef.current = new Set(cloned.map((s) => s.id)); pivotRef.current = null; commitStrokes([...strokesRef.current, ...cloned]); return;
      }
      if (mod && key === '0') { e.preventDefault(); handleZoomReset(); return; }
      if (e.shiftKey && (e.key === '!' || e.code === 'Digit1')) { e.preventDefault(); handleZoomFit(); return; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIdsRef.current.size > 0) { e.preventDefault(); handleDeleteSelected(); return; }

      if (!mod && !e.shiftKey && !e.altKey) {
        const dm = e.code.match(/^(?:Digit|Numpad)([1-5])$/);
        if (dm) { const i = Number(dm[1]) - 1; if (ADAPTIVE_PALETTE[i]) { handleSelectColor(ADAPTIVE_PALETTE[i].id); return; } }
        if (activeLaserRef.current) { laserStrokesRef.current.push(activeLaserRef.current); activeLaserRef.current = null; laserLastActivityRef.current = performance.now(); }
        if (key === 'v') setTool('select');
        else if (key === 'a') activateShapeTool('arrow', { oneShot: false, toastLabel: 'Arrow Line' });
        else if (key === 'r') activateShapeTool('rect', { oneShot: true, toastLabel: 'Rectangle (1x)' });
        else if (key === 'c') activateShapeTool('circle', { oneShot: true, toastLabel: 'Circle (1x)' });
        else if (key === 'h') setTool('hand');
        else if (key === 'p') setTool('pencil');
        else if (key === 'd') { if (stateRef.current.tool !== 'draw') setTool('draw'); else { const n = DASH_STYLES[(DASH_STYLES.findIndex((d) => d.id === stateRef.current.dashStyle) + 1) % DASH_STYLES.length]; handleCycleDash(); showToast(`Stroke: ${n.label}`); } }
        else if (key === 'm') setTool('highlighter');
        else if (key === 'e') setTool('eraser');
        else if (key === 'l') { laserHoverTrailRef.current = []; setTool((p) => (p === 'laser' ? 'draw' : 'laser')); }
        else if (key === 't') setTool('text');
        else if (key === 'g') setGridMode((p) => (p === 'dots' ? 'lines' : p === 'lines' ? 'none' : 'dots'));
        else if (key === 'f') setFocusMode((p) => !p);
      }
    };

    const restoreFromCtrlEraser = () => {
      ctrlTapCandidateRef.current = false; if (!ctrlTempEraserRef.current) return; ctrlTempEraserRef.current = false;
      if (preEraseSnapshotRef.current !== null) { if (erasedThisDragRef.current) { historyRef.current.past.push(preEraseSnapshotRef.current); historyRef.current.future = []; isDirtyRef.current = true; syncFlags(); } preEraseSnapshotRef.current = null; erasedThisDragRef.current = false; }
      setTool('draw'); needsRenderRef.current = true;
    };

    const onKeyUp = (e) => {
      if (e.code === 'Space') { spacePanLastPosRef.current = null; setIsSpacePressed(false); }
      if (e.key === 'Alt') { e.preventDefault(); return; }
      if (e.key === 'Control') {
        if (ctrlTapCandidateRef.current && SHAPE_TOOL_IDS.includes(stateRef.current.tool)) {
          ctrlTapCandidateRef.current = false;
          const next = ADAPTIVE_PALETTE[(ADAPTIVE_PALETTE.findIndex((c) => c.id === stateRef.current.toolColors.shape) + 1) % ADAPTIVE_PALETTE.length];
          setToolColors((prev) => ({ ...prev, shape: next.id })); showToast(`Shape Color: ${next.name}`); needsRenderRef.current = true; return;
        }
        restoreFromCtrlEraser();
      }
    };

    const onBlur = () => { spacePanLastPosRef.current = null; setIsSpacePressed(false); clearPieTimers(); setPieMenu(null); restoreFromCtrlEraser(); };
    window.addEventListener('keydown', onKeyDown); window.addEventListener('keyup', onKeyUp); window.addEventListener('blur', onBlur);
    return () => { window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', onBlur); };
  }, [activateShapeTool, clearHamburgerTimers, clearHoldTimer, clearPieTimers, closePieMenuClockwise, commitStrokes, ensureImageLoaded, handleCreateNewBoard, handleCycleDash, handleDeleteSelected, handleGroupSelected, handleOpenBoardClick, handleRedo, handleSaveBoard, handleSelectColor, handleUndo, handleUngroupSelected, handleZoomFit, handleZoomReset, openPieMenuAt, showToast, syncFlags]);

  const getCursorClass = () => isHidingTransformUI ? 'cursor-none' : isSpacePressed ? 'cursor-grabbing' : tool === 'hand' ? 'cursor-grab active:cursor-grabbing' : tool === 'select' ? 'cursor-default' : tool === 'insert-space' ? 'cursor-ns-resize' : tool === 'eraser' ? 'cursor-cell' : tool === 'text' ? 'cursor-text' : 'cursor-crosshair';

  const isDark = isDarkTheme(theme), isVerticalDock = dockPosition === 'left' || dockPosition === 'right';
  const dockDividerClass = isVerticalDock ? 'col-span-2 h-px w-8 my-0.5 mx-auto shrink-0 opacity-25' : 'w-px h-4 mx-1 mt-1 shrink-0 opacity-25';
  const dockPosIcon = dockPosition === 'right' ? Icons.dockRight : dockPosition === 'bottom' ? Icons.dockBottom : dockPosition === 'left' ? Icons.dockLeft : Icons.dockTop;
  const currentThemeObj = CANVAS_THEMES[theme] || CANVAS_THEMES['dark-1'];
  const activeDrawHex = getAdaptiveColor(toolColors.draw, theme), activePencilHex = getAdaptiveColor(toolColors.pencil, theme), activeHighlighterHex = getAdaptiveColor(toolColors.highlighter, theme), activeLaserHex = getAdaptiveColor(toolColors.laser, theme);
  const activeShapeHex = getAdaptiveColor(toolColors.shape || getContrastingShapeColor(toolColors.draw, toolColors.shape), theme);
  const dashIcon = dashStyle === 'draw' ? Icons.dashDraw : dashStyle === 'dashed' ? Icons.dashDashed : dashStyle === 'dotted' ? Icons.dashDotted : Icons.dashSolid;
  const fillIcon = fillMode === 'semi' ? Icons.fillSemi : fillMode === 'solid' ? Icons.fillSolid : fillMode === 'pattern' ? Icons.fillPattern : Icons.fillNone;

  const uiDropShadow = isDark ? 'drop-shadow(0 2px 3px rgba(0,0,0,0.98)) drop-shadow(0 6px 14px rgba(0,0,0,0.92)) drop-shadow(0 0 8px rgba(0,0,0,0.85))' : 'drop-shadow(0 2px 3px rgba(15,23,42,0.45)) drop-shadow(0 6px 14px rgba(15,23,42,0.32)) drop-shadow(0 0 5px rgba(255,255,255,0.9))';
  const laserCursorUrl = `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 28 28'><circle cx='14' cy='14' r='9' fill='none' stroke='${activeLaserHex}' stroke-width='1.8' stroke-dasharray='3 2'/><circle cx='14' cy='14' r='3.5' fill='${activeLaserHex}'/><circle cx='14' cy='14' r='1.3' fill='#ffffff'/></svg>`)}") 14 14, crosshair`;

  const getHamburgerPanelStyle = () => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280, vh = typeof window !== 'undefined' ? window.innerHeight : 800, panelW = 228, panelH = 415;
    const a = hamburgerAnchor || { left: vw - 48, right: vw - 16, top: 12, bottom: 40 };
    const base = { width: `${panelW}px`, transition: 'opacity 210ms cubic-bezier(0.22,1,0.36,1), transform 220ms cubic-bezier(0.22,1,0.36,1)', opacity: hamburgerOpen ? 1 : 0, pointerEvents: hamburgerOpen ? 'auto' : 'none' };
    if (dockPosition === 'bottom') return { ...base, left: `${Math.max(12, Math.min(vw - panelW - 12, a.right - panelW))}px`, bottom: `${Math.max(12, vh - a.top + 8)}px`, transformOrigin: 'bottom right', transform: hamburgerOpen ? 'translateY(0) scaleY(1)' : 'translateY(12px) scaleY(0.86)' };
    if (dockPosition === 'left') return { ...base, left: `${Math.min(vw - panelW - 12, a.right + 10)}px`, top: `${Math.max(12, Math.min(vh - panelH - 12, a.bottom - panelH))}px`, transformOrigin: 'left bottom', transform: hamburgerOpen ? 'translateX(0) scaleX(1)' : 'translateX(-12px) scaleX(0.86)' };
    if (dockPosition === 'right') return { ...base, right: `${Math.max(12, vw - a.left + 10)}px`, top: `${Math.max(12, Math.min(vh - panelH - 12, a.bottom - panelH))}px`, transformOrigin: 'right bottom', transform: hamburgerOpen ? 'translateX(0) scaleX(1)' : 'translateX(12px) scaleX(0.86)' };
    return { ...base, left: `${Math.max(12, Math.min(vw - panelW - 12, a.right - panelW))}px`, top: `${Math.min(vh - panelH - 12, a.bottom + 8)}px`, transformOrigin: 'top right', transform: hamburgerOpen ? 'translateY(0) scaleY(1)' : 'translateY(-12px) scaleY(0.86)' };
  };

  const getPieItemColor = (id) => id === 'draw' ? activeDrawHex : id === 'pencil' ? activePencilHex : id === 'laser' ? activeLaserHex : SHAPE_TOOL_IDS.includes(id) ? activeShapeHex : id === 'select' ? (isDark ? '#38BDF8' : '#0284C7') : (isDark ? '#FFFFFF' : '#0F172A');
  const hamburgerRowClass = `w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${isDark ? 'hover:bg-white/10 text-white/90 disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed' : 'hover:bg-slate-900/8 text-slate-800 disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed'}`;
  const MenuBtn = ({ icon, color, label, shortcut, disabled, onClick }) => (
    <button type="button" disabled={disabled} onClick={onClick} className={hamburgerRowClass}>
      <span className="flex items-center gap-2.5"><span className="w-4 h-4 shrink-0" style={{ color }}>{icon}</span><span>{label}</span></span>
      {shortcut ? <span className="text-[10px] opacity-55">{shortcut}</span> : null}
    </button>
  );

  return (
    <div className="relative w-screen h-[100dvh] overflow-hidden select-none" style={{ backgroundColor: currentThemeObj.bg }} onDragOver={(e) => e.preventDefault()} onDrop={handleDrop}>
      <style>{`
        @keyframes srkPiePopOut { 0% { opacity: 0; transform: translate(-50%,-50%) translate(0px,0px) scale(0.25); } 100% { opacity: 1; transform: translate(-50%,-50%) translate(var(--pie-tx),var(--pie-ty)) scale(1); } }
        @keyframes srkPieFadeOut { 0% { opacity: 1; transform: translate(-50%,-50%) translate(var(--pie-tx),var(--pie-ty)) scale(1); } 100% { opacity: 0; transform: translate(-50%,-50%) translate(0px,0px) scale(0.25); } }
        @keyframes srkPieHubIn { 0% { opacity: 0; transform: translate(-50%,-50%) scale(0.5); } 100% { opacity: 1; transform: translate(-50%,-50%) scale(1); } }
        @keyframes srkPieHubOut { 0% { opacity: 1; transform: translate(-50%,-50%) scale(1); } 100% { opacity: 0; transform: translate(-50%,-50%) scale(0.5); } }
      `}</style>

      <canvas
        ref={canvasRef}
        onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }} onAuxClick={(e) => e.preventDefault()}
        onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp}
        onPointerLeave={() => { if (insertSpaceHoverYRef.current !== null) { insertSpaceHoverYRef.current = null; needsRenderRef.current = true; } }}
        onWheel={handleWheel} onContextMenu={(e) => e.preventDefault()}
        className={`block w-full h-full touch-none ${getCursorClass()}`}
        style={!isHidingTransformUI && !isSpacePressed && tool === 'laser' ? { cursor: laserCursorUrl } : undefined}
      />

      {editingText && (
        <textarea
          ref={textAreaRef} autoFocus value={editingText.text}
          onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}
          onChange={(e) => setEditingText((prev) => (prev ? { ...prev, text: e.target.value } : null))}
          onBlur={() => { if (performance.now() - (editingText.openedAt || 0) < 180) { textAreaRef.current?.focus(); return; } commitEditingText(editingText); }}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) { e.preventDefault(); commitEditingText(editingText); } }}
          placeholder="Type text..." rows={Math.max(1, editingText.text.split('\n').length)}
          className="fixed z-40 bg-transparent outline-none resize-none overflow-hidden p-0.5 border border-dashed rounded select-text"
          style={{ left: `${editingText.x * cameraRef.current.zoom + cameraRef.current.x}px`, top: `${editingText.y * cameraRef.current.zoom + cameraRef.current.y}px`, fontSize: `${editingText.fontSize * cameraRef.current.zoom}px`, lineHeight: 1.28, fontWeight: 500, fontFamily: TEXT_FONT_FAMILY, color: getAdaptiveColor(editingText.colorId, theme), borderColor: currentThemeObj.selectionStroke, width: `${Math.max(140, (measureTextBox(editingText.text || 'Type text...', editingText.fontSize).w + 24) * cameraRef.current.zoom)}px` }}
        />
      )}

      <input ref={fileInputRef} type="file" accept=".srknotes,.json" onChange={handleFallbackOpenFile} className="hidden" />
      <input ref={mediaInputRef} type="file" accept="image/*,.pdf,application/pdf" multiple onChange={handleUnifiedMediaChange} className="hidden" />

      {!focusMode && (
        <MacDock uiDropShadow={uiDropShadow} position={dockPosition}>
          <MacDockItem id="tool-select" onClick={() => setTool('select')} active={tool === 'select'} label="Lasso Select" shortcut="V" isDark={isDark} iconColor={isDark ? '#38BDF8' : '#0284C7'}>{Icons.select}</MacDockItem>
          <MacDockItem id="tool-hand" onClick={() => setTool('hand')} active={tool === 'hand'} label="Hand Pan" shortcut="H" isDark={isDark} iconColor={isDark ? '#A78BFA' : '#7C3AED'}>{Icons.hand}</MacDockItem>
          <MacDockItem id="tool-draw" onClick={() => setTool('draw')} active={tool === 'draw'} label="Pen" shortcut="D" isDark={isDark} iconColor={activeDrawHex}>{Icons.draw}</MacDockItem>
          <MacDockItem id="tool-pencil" onClick={() => setTool('pencil')} active={tool === 'pencil'} label="Pencil" shortcut="P" isDark={isDark} iconColor={activePencilHex}>{Icons.pencil}</MacDockItem>
          <MacDockItem id="tool-highlighter" onClick={() => setTool('highlighter')} active={tool === 'highlighter'} label="Highlighter" shortcut="M" isDark={isDark} iconColor={activeHighlighterHex}>{Icons.highlighter}</MacDockItem>
          <MacDockItem id="tool-eraser" onClick={() => setTool('eraser')} active={tool === 'eraser'} label="Swipe Eraser" shortcut="E" isDark={isDark} iconColor={isDark ? '#F472B6' : '#DB2777'}>{Icons.eraser}</MacDockItem>
          <MacDockItem id="tool-laser" onClick={() => setTool('laser')} active={tool === 'laser'} label="Laser Pointer" shortcut="L" isDark={isDark} iconColor={activeLaserHex}>{Icons.laser}</MacDockItem>
          <MacDockItem id="tool-text" onClick={() => setTool('text')} active={tool === 'text'} label="Text" shortcut="T" isDark={isDark} iconColor={isDark ? '#34D399' : '#059669'}>{Icons.text}</MacDockItem>
          <span className={dockDividerClass} style={{ backgroundColor: isDark ? '#FFFFFF' : '#0F172A' }} />
          {ADAPTIVE_PALETTE.map((sw) => {
            const hex = isDark ? sw.dark : sw.light, act = colorId === sw.id;
            return (
              <MacDockItem key={sw.id} id={`color-${sw.id}`} onClick={() => handleSelectColor(sw.id)} active={act} label={sw.name} shortcut={sw.key} isDark={isDark} iconColor={hex} accentDotColor={hex} baseWidth={22} baseHeight={22}>
                <span className="w-[74%] h-[74%] rounded-full block" style={{ backgroundColor: hex, boxShadow: act ? `0 0 0 1.5px ${isDark ? '#161616' : '#FFFFFF'}, 0 0 8px ${hex}` : 'none' }} />
              </MacDockItem>
            );
          })}
          <span className={dockDividerClass} style={{ backgroundColor: isDark ? '#FFFFFF' : '#0F172A' }} />
          {PEN_SIZES.map((ps) => <MacDockItem key={ps.id} id={`size-${ps.id}`} onClick={() => handleSelectSize(ps.value)} active={strokeSize === ps.value} label={`Size: ${ps.label}`} isDark={isDark} iconColor={isDark ? '#E2E8F0' : '#1E293B'} baseWidth={22} baseHeight={22}><span className="text-[11px] font-bold tracking-tight leading-none">{ps.text}</span></MacDockItem>)}
          <MacDockItem id="style-dash" onClick={handleCycleDash} active={dashStyle !== 'solid'} label={`Stroke: ${DASH_STYLES.find((d) => d.id === dashStyle)?.label || dashStyle}`} isDark={isDark} iconColor={isDark ? '#60A5FA' : '#2563EB'}>{dashIcon}</MacDockItem>
          <MacDockItem id="style-fill" onClick={handleCycleFill} active={fillMode !== 'none'} label={`Fill: ${FILL_MODES.find((f) => f.id === fillMode)?.label || fillMode}`} isDark={isDark} iconColor={isDark ? '#C084FC' : '#9333EA'}>{fillIcon}</MacDockItem>
          <span className={dockDividerClass} style={{ backgroundColor: isDark ? '#FFFFFF' : '#0F172A' }} />
          <MacDockItem id="zoom-out" onClick={handleZoomOut} label="Zoom Out" isDark={isDark} iconColor={isDark ? '#2DD4BF' : '#0D9488'}>{Icons.zoomOut}</MacDockItem>
          <MacDockItem id="zoom-reset" onClick={handleZoomReset} label="Reset Zoom (100%)" shortcut="Ctrl+0" isDark={isDark} iconColor={isDark ? '#E2E8F0' : '#1E293B'} baseWidth={34} baseHeight={24}><span className="text-[10px] font-semibold tabular-nums leading-none">{zoomPercent}%</span></MacDockItem>
          <MacDockItem id="zoom-in" onClick={handleZoomIn} label="Zoom In" isDark={isDark} iconColor={isDark ? '#2DD4BF' : '#0D9488'}>{Icons.zoomIn}</MacDockItem>
          <MacDockItem id="zoom-fit" onClick={handleZoomFit} label="Zoom to Fit" shortcut="Shift+1" isDark={isDark} iconColor={isDark ? '#2DD4BF' : '#0D9488'}>{Icons.zoomFit}</MacDockItem>
          <MacDockItem id="zoom-fit-selected" onClick={handleZoomFitSelected} label="Fit to Selected" isDark={isDark} iconColor={isDark ? '#38BDF8' : '#0284C7'}>{Icons.zoomFitSelected}</MacDockItem>
          <MacDockItem id="tool-insert-space" onClick={() => setTool('insert-space')} active={tool === 'insert-space'} label="Insert Space" isDark={isDark} iconColor={isDark ? '#F59E0B' : '#D97706'}>{Icons.insertSpace}</MacDockItem>
          <span className={dockDividerClass} style={{ backgroundColor: isDark ? '#FFFFFF' : '#0F172A' }} />
          <MacDockItem id="menu-hamburger" buttonRef={hamburgerBtnRef} onClick={handleHamburgerToggleClick} onHoverEnter={handleHamburgerButtonEnter} onHoverLeave={scheduleHamburgerClose} suppressTooltip={hamburgerOpen} active={hamburgerOpen} label="Menu" isDark={isDark} iconColor={isDark ? '#E2E8F0' : '#1E293B'}>{Icons.hamburger}</MacDockItem>
        </MacDock>
      )}

      {!focusMode && (
        <div
          onMouseEnter={handleHamburgerPanelEnter} onMouseLeave={scheduleHamburgerClose} onPointerDown={(e) => e.stopPropagation()}
          className={`fixed z-40 rounded-xl border p-2 backdrop-blur-md ${isDark ? 'bg-[#1c1c1e]/95 border-white/12 text-white' : 'bg-white/95 border-slate-900/12 text-slate-900'}`}
          style={{ ...getHamburgerPanelStyle(), boxShadow: isDark ? '0 16px 42px rgba(0,0,0,0.65)' : '0 16px 42px rgba(15,23,42,0.16)' }}
        >
          <div className="space-y-0.5">
            <MenuBtn icon={Icons.undo} color={isDark ? '#FBBF24' : '#D97706'} label="Undo" shortcut="Ctrl+Z" disabled={!canUndo} onClick={handleUndo} />
            <MenuBtn icon={Icons.redo} color={isDark ? '#FBBF24' : '#D97706'} label="Redo" shortcut="Ctrl+Y" disabled={!canRedo} onClick={handleRedo} />
            <MenuBtn icon={Icons.clear} color={isDark ? '#F87171' : '#DC2626'} label="Clear Canvas" onClick={() => { handleClearCanvas(); setHamburgerOpen(false); }} />
          </div>
          <div className={`my-1.5 h-px ${isDark ? 'bg-white/10' : 'bg-slate-900/10'}`} />
          <div className="space-y-0.5">
            <MenuBtn icon={Icons.grid} color={isDark ? '#818CF8' : '#4F46E5'} label={`Grid: ${gridMode}`} shortcut="G" onClick={() => setGridMode((p) => (p === 'dots' ? 'lines' : p === 'lines' ? 'none' : 'dots'))} />
            <MenuBtn icon={isDark ? Icons.sun : Icons.moon} color={isDark ? '#FBBF24' : '#4F46E5'} label={`Theme: ${currentThemeObj.label}`} onClick={handleCycleTheme} />
            <MenuBtn icon={dockPosIcon} color={isDark ? '#38BDF8' : '#0284C7'} label={`Dock: ${dockPosition.charAt(0).toUpperCase() + dockPosition.slice(1)}`} onClick={handleCycleDockPosition} />
            <MenuBtn icon={Icons.focus} color={isDark ? '#34D399' : '#059669'} label="Focus Mode" shortcut="F" onClick={() => { setHamburgerOpen(false); setFocusMode(true); }} />
          </div>
          <div className={`my-1.5 h-px ${isDark ? 'bg-white/10' : 'bg-slate-900/10'}`} />
          <div className="space-y-0.5">
            <MenuBtn icon={Icons.importMedia} color={isDark ? '#38BDF8' : '#0284C7'} label="Insert Image / PDF" onClick={() => { setHamburgerOpen(false); mediaInputRef.current?.click(); }} />
            <MenuBtn icon={Icons.newFile} color={isDark ? '#38BDF8' : '#0284C7'} label="New File" onClick={() => { setHamburgerOpen(false); handleRequestNewBoard(); }} />
            <MenuBtn icon={Icons.open} color={isDark ? '#FDBA74' : '#EA580C'} label="Open Board" shortcut="Ctrl+O" onClick={() => { setHamburgerOpen(false); handleOpenBoardClick(); }} />
            <MenuBtn icon={Icons.save} color={isDark ? '#4ADE80' : '#16A34A'} label="Save Board" shortcut="Ctrl+S" onClick={() => { setHamburgerOpen(false); handleSaveBoard(); }} />
            <MenuBtn icon={Icons.exportPng} color={isDark ? '#F472B6' : '#DB2777'} label="Export PNG" onClick={() => { setHamburgerOpen(false); handleExportPng(); }} />
            <MenuBtn icon={Icons.exportPdf} color={isDark ? '#FB7185' : '#E11D48'} label="Export PDF" onClick={() => { setHamburgerOpen(false); handleExportPdf(); }} />
          </div>
        </div>
      )}

      {pieMenu && (
        <div key={pieMenu.key} className="fixed inset-0 z-50 pointer-events-none" onContextMenu={(e) => e.preventDefault()}>
          <svg width={(pieRadius + pieItemSize) * 2} height={(pieRadius + pieItemSize) * 2} className="fixed pointer-events-none" style={{ left: `${pieMenu.x}px`, top: `${pieMenu.y}px`, transform: 'translate(-50%,-50%)', opacity: pieMenu.closing ? 0 : 1, transition: 'opacity 320ms ease' }}>
            <circle cx={pieRadius + pieItemSize} cy={pieRadius + pieItemSize} r={pieRadius} fill="none" stroke={isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.12)'} strokeWidth="1.5" strokeDasharray="4 4" />
            {pieMenu.activeIndex >= 0 && (() => {
              const c = pieRadius + pieItemSize, rOut = pieRadius + pieItemSize * 0.56, rIn = 18, sR = ((pieMenu.activeIndex * 45 - 90 - 22.5) * Math.PI) / 180, eR = ((pieMenu.activeIndex * 45 - 90 + 22.5) * Math.PI) / 180, col = getPieItemColor(RADIAL_PIE_ITEMS[pieMenu.activeIndex].id);
              return <path d={`M ${c + Math.cos(sR) * rIn} ${c + Math.sin(sR) * rIn} L ${c + Math.cos(sR) * rOut} ${c + Math.sin(sR) * rOut} A ${rOut} ${rOut} 0 0 1 ${c + Math.cos(eR) * rOut} ${c + Math.sin(eR) * rOut} L ${c + Math.cos(eR) * rIn} ${c + Math.sin(eR) * rIn} A ${rIn} ${rIn} 0 0 0 ${c + Math.cos(sR) * rIn} ${c + Math.sin(sR) * rIn} Z`} fill={col} fillOpacity={isDark ? 0.16 : 0.14} stroke={col} strokeOpacity="0.45" strokeWidth="1.2" />;
            })()}
          </svg>
          <div className={`fixed flex items-center justify-center rounded-full border text-[10px] font-semibold tracking-wide pointer-events-none ${isDark ? 'bg-[#1c1c1e]/92 border-white/15 text-white/90' : 'bg-white/95 border-slate-900/15 text-slate-800'}`} style={{ left: `${pieMenu.x}px`, top: `${pieMenu.y}px`, width: `${Math.max(48, Math.round(pieRadius * 0.6))}px`, height: `${Math.max(48, Math.round(pieRadius * 0.6))}px`, animation: pieMenu.closing ? 'srkPieHubOut 260ms cubic-bezier(0.4,0,0.2,1) 180ms both' : 'srkPieHubIn 180ms cubic-bezier(0.34,1.56,0.64,1) both', boxShadow: isDark ? '0 6px 20px rgba(0,0,0,0.6)' : '0 6px 20px rgba(15,23,42,0.16)' }}>
            <span className="truncate px-1 text-center">{pieMenu.activeIndex >= 0 ? RADIAL_PIE_ITEMS[pieMenu.activeIndex].label : 'Tools'}</span>
          </div>
          {RADIAL_PIE_ITEMS.map((item, idx) => {
            const rad = ((idx * 45 - 90) * Math.PI) / 180, isHi = pieMenu.activeIndex === idx, col = getPieItemColor(item.id);
            return (
              <button
                key={item.id} type="button" onPointerDown={(e) => { if (pieMenu.closing) return; e.stopPropagation(); selectToolFromPie(item.id); }} aria-label={item.label}
                className={`fixed flex items-center justify-center rounded-full border outline-none transition-colors ${pieMenu.closing ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer'} ${isDark ? 'bg-[#1c1c1e]/95 border-white/15' : 'bg-white/95 border-slate-900/15'}`}
                style={{ left: `${pieMenu.x}px`, top: `${pieMenu.y}px`, width: `${pieItemSize}px`, height: `${pieItemSize}px`, color: col, '--pie-tx': `${(Math.cos(rad) * pieRadius).toFixed(1)}px`, '--pie-ty': `${(Math.sin(rad) * pieRadius).toFixed(1)}px`, animation: pieMenu.closing ? `srkPieFadeOut 200ms cubic-bezier(0.4,0,0.2,1) ${idx * 45}ms both` : `srkPiePopOut 240ms cubic-bezier(0.34,1.56,0.64,1) ${idx * 65}ms both`, borderColor: isHi || tool === item.id ? col : undefined, boxShadow: isHi ? `0 0 0 2px ${col}, 0 6px 22px ${col}66` : isDark ? '0 4px 14px rgba(0,0,0,0.55)' : '0 4px 14px rgba(15,23,42,0.16)' }}
              >
                <span className="w-[54%] h-[54%] flex items-center justify-center pointer-events-none transition-transform" style={{ transform: isHi ? 'scale(1.18)' : 'scale(1)' }}>{Icons[item.iconKey]}</span>
              </button>
            );
          })}
        </div>
      )}

      {toast && <div className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-3 py-1 rounded-full text-xs font-medium tracking-wide pointer-events-none ${isDark ? 'bg-neutral-900/90 text-white' : 'bg-white/95 text-slate-900'}`} style={{ boxShadow: isDark ? '0 4px 16px rgba(0,0,0,0.45)' : '0 4px 16px rgba(15,23,42,0.14)' }}>{toast}</div>}

      {showNewBoardPrompt && <ConfirmModal isDark={isDark} title="Save changes before creating a new board?" body="Your current board has content. Choose whether to save it to a file before returning to the start screen." onCancel={() => setShowNewBoardPrompt(false)} onDiscard={handleResetToStartScreen} onSave={async () => { if (await handleSaveBoard()) handleResetToStartScreen(); }} />}
      {showExitPrompt && <ConfirmModal isDark={isDark} title="Save changes before closing?" body="You have changes in your whiteboard. Choose whether to save before exiting." onCancel={() => setShowExitPrompt(false)} onDiscard={forceCloseMainWindow} onSave={async () => { if (await handleSaveBoard()) forceCloseMainWindow(); }} />}

      {showStartModal && (
        <div onClick={handleCreateNewBoard} className="fixed inset-0 z-50 flex items-center justify-center p-2" style={{ backgroundColor: isDark ? 'rgba(0,0,0,0.45)' : 'rgba(15,23,42,0.22)', backdropFilter: 'blur(3px)' }}>
          <div onClick={(e) => e.stopPropagation()} className={`rounded-xl p-2.5 sm:p-3 flex flex-col border ${isDark ? 'bg-[#1c1c1e]/95 border-white/12 text-white' : 'bg-white/95 border-slate-900/12 text-slate-900'}`} style={{ width: '40vw', height: '40vh', minWidth: 'min(92vw, 260px)', minHeight: 'min(60vh, 220px)', boxShadow: isDark ? '0 20px 60px rgba(0,0,0,0.72)' : '0 20px 60px rgba(15,23,42,0.18)' }}>
            <div className="grid grid-cols-3 grid-rows-3 gap-2 w-full h-full">
              <button type="button" onClick={handleCreateNewBoard} className={`group flex flex-col items-center justify-center rounded-lg border border-dashed transition-all cursor-pointer ${isDark ? 'border-sky-400/50 bg-sky-500/10 hover:bg-sky-500/20 text-sky-300' : 'border-sky-600/45 bg-sky-500/8 hover:bg-sky-500/16 text-sky-700'}`}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="w-5 h-5 sm:w-6 sm:h-6 mb-1 transition-transform group-hover:scale-110"><path d="M12 5v14M5 12h14" /></svg>
                <span className="text-[10px] sm:text-xs font-semibold tracking-wide">New File</span>
              </button>
              <button type="button" onClick={handleOpenBoardClick} className={`group flex flex-col items-center justify-center rounded-lg border border-dashed transition-all cursor-pointer ${isDark ? 'border-amber-400/50 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300' : 'border-amber-600/45 bg-amber-500/8 hover:bg-amber-500/16 text-amber-700'}`}>
                <span className="w-5 h-5 sm:w-6 sm:h-6 mb-1 transition-transform group-hover:scale-110">{Icons.open}</span>
                <span className="text-[10px] sm:text-xs font-semibold tracking-wide">Open File</span>
              </button>
              {Array.from({ length: 7 }).map((_, idx) => {
                const entry = recentFiles[idx];
                if (!entry) return <div key={`empty-${idx}`} className="w-full h-full" />;
                return (
                  <button key={entry.id} type="button" onClick={() => handleOpenRecentBoard(entry)} title={entry.filePath || entry.name} className={`group relative flex flex-col overflow-hidden rounded-lg border transition-all cursor-pointer text-left ${isDark ? 'border-white/12 hover:border-sky-400/70 bg-black/30' : 'border-slate-900/12 hover:border-sky-600/70 bg-slate-100/70'}`}>
                    <div className="flex-1 w-full overflow-hidden"><RecentBoardPreview entry={entry} isDark={isDark} /></div>
                    <div className={`w-full px-1.5 py-0.5 text-[9px] sm:text-[10px] font-medium truncate ${isDark ? 'bg-neutral-900/85 text-white/90' : 'bg-white/90 text-slate-800'}`}>{entry.name || 'Untitled'}</div>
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
