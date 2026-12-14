import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

function createSceneWithModel(objText, colorHex, wireframe = false) {
  const scene = new THREE.Scene();

  // Multi-point studio lighting so 3D geometry always has crisp depth & shading
  const ambient = new THREE.AmbientLight(0xffffff, 0.32);
  scene.add(ambient);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x334155, 0.55);
  hemi.position.set(0, 6, 0);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
  keyLight.position.set(4, 6, 5);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.55);
  rimLight.position.set(-5, -3, -4);
  scene.add(rimLight);

  const loader = new OBJLoader();
  const root = loader.parse(objText);

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex || '#ffc034'),
    roughness: 0.42,
    metalness: 0.12,
    wireframe: Boolean(wireframe),
    side: THREE.DoubleSide,
  });

  root.traverse((child) => {
    if (child.isMesh) {
      if (child.geometry && !child.geometry.attributes.normal) {
        child.geometry.computeVertexNormals();
      }
      child.material = material;
    }
  });

  // Normalize scale and center model at origin
  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const scale = 2.0 / maxDim;
  root.scale.setScalar(scale);
  root.position.set(-center.x * scale, -center.y * scale, -center.z * scale);

  const pivot = new THREE.Group();
  pivot.add(root);
  scene.add(pivot);

  return { scene, pivot, root, material };
}

function disposeSceneResources(root, material) {
  if (root) {
    root.traverse((child) => {
      if (child.isMesh && child.geometry) {
        child.geometry.dispose();
      }
    });
  }
  if (material) material.dispose();
}

function positionCamera(camera, orbit) {
  const theta = orbit?.theta ?? 0.65;
  const phi = Math.max(0.08, Math.min(Math.PI - 0.08, orbit?.phi ?? 1.15));
  const dist = Math.max(1.3, Math.min(9, orbit?.distance ?? 3.4));
  camera.position.set(
    dist * Math.sin(phi) * Math.sin(theta),
    dist * Math.cos(phi),
    dist * Math.sin(phi) * Math.cos(theta)
  );
  camera.lookAt(0, 0, 0);
}

// Reuse a single offscreen WebGLRenderer so Android WebViews never hit the WebGL context limit
let _snapshotRenderer = null;
function getSnapshotRenderer(width, height) {
  if (!_snapshotRenderer) {
    _snapshotRenderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    _snapshotRenderer.setPixelRatio(1);
    _snapshotRenderer.setClearColor(0x000000, 0);
  }
  _snapshotRenderer.setSize(width, height, false);
  return _snapshotRenderer;
}

export function renderObjToSnapshot(
  objText,
  colorHex = '#ffc034',
  orbitState = { theta: 0.65, phi: 1.15, distance: 3.4, wireframe: false },
  width = 512,
  height = 512
) {
  const renderer = getSnapshotRenderer(width, height);
  const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
  positionCamera(camera, orbitState);

  const { scene, root, material } = createSceneWithModel(
    objText,
    colorHex,
    orbitState?.wireframe
  );
  renderer.clear();
  renderer.render(scene, camera);
  const dataUrl = renderer.domElement.toDataURL('image/png');

  disposeSceneResources(root, material);
  return dataUrl;
}

export default function Model3DViewer({
  item,
  screenRect,
  colorHex,
  isDark,
  autoSpin = false,
  onToggleSpin,
  onCommit,
}) {
  const mountRef = useRef(null);
  const orbitRef = useRef({
    theta: item.orbitState?.theta ?? 0.65,
    phi: item.orbitState?.phi ?? 1.15,
    distance: item.orbitState?.distance ?? 3.4,
    wireframe: Boolean(item.orbitState?.wireframe),
  });
  const [wireframe, setWireframe] = useState(Boolean(item.orbitState?.wireframe));
  const autoSpinRef = useRef(autoSpin);
  const pointersRef = useRef(new Map());
  const pinchDistRef = useRef(null);
  const lastPtrRef = useRef({ x: 0, y: 0 });
  const engineRef = useRef(null);
  const finishCommitRef = useRef(null);

  useEffect(() => {
    autoSpinRef.current = autoSpin;
  }, [autoSpin]);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;
    const w = Math.max(80, Math.round(screenRect.w));
    const h = Math.max(80, Math.round(screenRect.h));

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
      });
    } catch {
      return;
    }

    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 100);
    const { scene, root, material } = createSceneWithModel(
      item.objText,
      colorHex,
      orbitRef.current.wireframe
    );

    const renderNow = () => {
      positionCamera(camera, orbitRef.current);
      renderer.render(scene, camera);
    };
    renderNow();

    engineRef.current = { renderer, camera, scene, root, material, renderNow };

    let rafId = null;
    let lastTime = performance.now();
    const SPIN_RAD_PER_SEC = (Math.PI * 2) / 6; // 360 degrees in 6 seconds

    const loop = (now) => {
      rafId = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      if (autoSpinRef.current && pointersRef.current.size === 0) {
        orbitRef.current.theta += SPIN_RAD_PER_SEC * dt;
        renderNow();
      }
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      engineRef.current = null;
      disposeSceneResources(root, material);
      renderer.dispose();
      try {
        renderer.forceContextLoss();
      } catch {}
      host.innerHTML = '';
    };
  }, [item.id, item.objText, screenRect.w, screenRect.h]);

  // Live color updates while orbiting or spinning
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.material.color.set(colorHex || '#ffc034');
    eng.renderNow();
  }, [colorHex]);

  // Live wireframe toggle
  useEffect(() => {
    orbitRef.current.wireframe = wireframe;
    const eng = engineRef.current;
    if (!eng) return;
    eng.material.wireframe = wireframe;
    eng.renderNow();
  }, [wireframe]);

  const finishAndCommit = () => {
    const eng = engineRef.current;
    let snap = item.src;
    if (eng) {
      eng.renderNow();
      snap = eng.renderer.domElement.toDataURL('image/png');
    }
    onCommit(item.id, snap, { ...orbitRef.current });
  };
  finishCommitRef.current = finishAndCommit;

  // Escape always calls the latest commit handler (preserves live color/wireframe/orbit changes)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finishCommitRef.current?.();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const onPointerDown = (e) => {
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 1) {
      lastPtrRef.current = { x: e.clientX, y: e.clientY };
      pinchDistRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      pinchDistRef.current = Math.max(
        10,
        Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)
      );
    }
  };

  const onPointerMove = (e) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    e.stopPropagation();
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.max(
        10,
        Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)
      );
      if (pinchDistRef.current) {
        const ratio = pinchDistRef.current / dist;
        orbitRef.current.distance = Math.max(
          1.3,
          Math.min(9, orbitRef.current.distance * ratio)
        );
        engineRef.current?.renderNow();
      }
      pinchDistRef.current = dist;
      return;
    }

    if (pointersRef.current.size === 1) {
      const dx = e.clientX - lastPtrRef.current.x;
      const dy = e.clientY - lastPtrRef.current.y;
      lastPtrRef.current = { x: e.clientX, y: e.clientY };
      orbitRef.current.theta -= dx * 0.012;
      orbitRef.current.phi = Math.max(
        0.08,
        Math.min(Math.PI - 0.08, orbitRef.current.phi - dy * 0.012)
      );
      engineRef.current?.renderNow();
    }
  };

  const onPointerUp = (e) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    e.stopPropagation();
    pointersRef.current.delete(e.pointerId);
    pinchDistRef.current = null;
    if (pointersRef.current.size === 1) {
      const [remaining] = Array.from(pointersRef.current.values());
      lastPtrRef.current = { x: remaining.x, y: remaining.y };
    }
  };

  const onWheel = (e) => {
    e.stopPropagation();
    orbitRef.current.distance = Math.max(
      1.3,
      Math.min(9, orbitRef.current.distance * (e.deltaY > 0 ? 1.08 : 0.92))
    );
    engineRef.current?.renderNow();
  };

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const boxW = Math.max(80, screenRect.w);
  const boxH = Math.max(80, screenRect.h);
  const ctrlLeft = Math.max(10, Math.min(vw - 116, screenRect.x + boxW + 12));
  const ctrlTop = Math.max(56, Math.min(vh - 135, screenRect.y));

  const btnCls = `px-2 py-1.5 rounded-lg text-[11px] font-semibold border backdrop-blur-md transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
    isDark
      ? 'bg-[#1c1c1e]/92 border-white/15 text-white hover:bg-white/15'
      : 'bg-white/95 border-slate-900/15 text-slate-800 hover:bg-slate-100'
  }`;

  return (
    <>
      {/* Transparent click-outside catcher (sits below the dock z-30 so dock colors still work!) */}
      <div
        className="fixed inset-0 z-20"
        onPointerDown={(e) => {
          e.stopPropagation();
          finishAndCommit();
        }}
      />

      {/* Live 3D Orbit Canvas (z-[25] sits above z-20 backdrop and below z-30 dock) */}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        style={{
          left: `${screenRect.x}px`,
          top: `${screenRect.y}px`,
          width: `${boxW}px`,
          height: `${boxH}px`,
          transform: item.rotation ? `rotate(${item.rotation}rad)` : undefined,
        }}
        className="fixed z-[25] rounded-lg border-2 border-sky-400/80 cursor-grab active:cursor-grabbing touch-none"
      >
        <div ref={mountRef} className="w-full h-full pointer-events-none" />
      </div>

      {/* Side Control Strip */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          left: `${ctrlLeft}px`,
          top: `${ctrlTop}px`,
        }}
        className="fixed z-[25] flex flex-col gap-1.5"
      >
        <button
          type="button"
          onClick={() => onToggleSpin?.()}
          className={`${btnCls} ${
            autoSpin ? 'border-amber-400 text-amber-400' : ''
          }`}
          title="Play / Stop 360° Spin (6s)"
        >
          <span>{autoSpin ? '⏹ Stop' : '▶ Spin 360°'}</span>
        </button>

        <button
          type="button"
          onClick={() => setWireframe((w) => !w)}
          className={`${btnCls} ${
            wireframe ? 'border-sky-400 text-sky-400' : ''
          }`}
          title="Toggle Wireframe"
        >
          <span>{wireframe ? 'Solid' : 'Wireframe'}</span>
        </button>

        <button
          type="button"
          onClick={finishAndCommit}
          className="px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-sky-500 hover:bg-sky-400 text-white cursor-pointer"
        >
          ✓ Done
        </button>
      </div>
    </>
  );
}
