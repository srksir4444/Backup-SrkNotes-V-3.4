import React from 'react';
import ReactDOM from 'react-dom/client';
import { save, open } from '@tauri-apps/plugin-dialog';
import {
  readTextFile,
  writeTextFile,
  writeFile,
  exists,
} from '@tauri-apps/plugin-fs';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import App from './WhiteboardApp';
import './index.css';

// Bundle PDF.js locally for 100% offline PDF import
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
window.pdfjsLib = pdfjsLib;

// Connect native Tauri v2 Windows Dialog & File System APIs to WhiteboardApp.jsx
if (typeof window !== 'undefined' && window.__TAURI_INTERNALS__) {
  window.__TAURI__ = {
    ...(window.__TAURI__ || {}),
    dialog: { save, open },
    fs: { readTextFile, writeTextFile, writeFile, exists },
  };
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
