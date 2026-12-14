import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

const DEFAULT_ORBIT = {
  theta: 0.65,
  phi: 1.15,
  distance: 3.4,
  wireframe: false,
};

function buildNormalizedModel(objText, colorHex, wireframe = false) {
  const loader = new OBJLoader();
  const group = loader.parse(objText);

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex || '#f2f2f2'),
    roughness: 0.46,
    metalness: 0.16,
    side: THREE.DoubleSide,
    wireframe: Boolean(wireframe),
  });

  group.traverse((child) => {
    if (child.isMesh) {
      if (child.geometry && !child.geometry.attributes.normal) {
        child.geometry.computeVertexNormals();
      }
      child.material = material;
    }
  });

  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const scale = 2.15 / maxDim;

  group.scale.setScalar(scale);
  group.position.set(
    -center.x * scale,
    -center.y * scale,
    -center.z * scale
  );

  const pivot = new THREE.Group();
  pivot.add(group);
  return { pivot, material };
}

function addStudioLights(scene) {
  const ambient = new THREE.AmbientLight(0xffffff, 0.8);
  const key = new THREE.DirectionalLight(0xffffff, 1.15);
  key.position.set(4, 6, 5);
  const fill = new THREE.DirectionalLight(0xbcd4ff, 0.55);
  fill.position.set(-4, -3, -4);
  scene.add(ambient, key, fill);
}

function positionCamera(camera, orbit) {
  const theta = orbit?.theta ?? DEFAULT_ORBIT.theta;
  const phi = Math.max(0.08, Math.min(Math.PI - 0.08, orbit?.phi ?? DEFAULT_ORBIT.phi));
  const dist = Math.max(1.4, Math.min(9.0, orbit?.distance ?? DEFAULT_ORBIT.distance));
  camera.position.set(
    dist * Math.sin(phi) * Math.sin(theta),
    dist * Math.cos(phi),
    dist * Math.sin(phi) * Math.cos(theta)
  );
  camera.lookAt(0, 0, 0);
}

function disposeGroup(group) {
  group.traverse((child) => {
    if (child.isMesh) {
      if (child.geometry) child.geometry.dispose();
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => m.dispose());
      } else if (child.material) {
        child.material.dispose();
      }
    }
  });
}

// Fast offscreen PNG snapshot generator (used on import, color change, and PDF/PNG export)
export function renderObjToSnapshot(
  objText,
  colorHex = '#f2f2f2',
  orbitState = DEFAULT_ORBIT,
  width = 512,
  height = 512
) {
  const w = Math.max(128, Math.min(1024, Math.round(width)));
  const h = Math.max(128, Math.min(1024, Math.round(height)));

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  addStudioLights(scene);

  const camera = new THREE.PerspectiveCamera(42, w / h, 0.05, 100);
  positionCamera(camera, orbitState);

  const { pivot } = buildNormalizedModel(
    objText,
    colorHex,
    orbitState?.wireframe
  );
  scene.add(pivot);
  renderer.render(scene, camera);

  const dataUrl = renderer.domElement.toDataURL('image/png');
  disposeGroup(pivot);
  renderer.dispose();
  return dataUrl;
}

// Live interactive 3D orbit overlay mounted only when double-clicking a 3D model
export default function Model3DViewer({
  item,
  screenRect,
  colorHex,
  isDark,
  onCommit,
}) {
  const mountRef = useRef(null);
  const rendererRef = useRef(null);
  const sceneRef = useRef(null);
  const cameraRef = useRef(null);
  const materialRef = useRef(null);
  const orbitRef = useRef({
    ...DEFAULT_ORBIT,
    ...(item.orbitState || {}),
  });
  const dragRef = useRef(null);
  const [wireframe, setWireframe] = useState(Boolean(orbitRef.current.wireframe));

  const renderNow = () => {
    if (!rendererRef.current || !sceneRef.current || !cameraRef.current) return;
    positionCamera(cameraRef.current, orbitRef.current);
    rendererRef.current.render(sceneRef.current, cameraRef.current);
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const w = Math.max(120, Math.round(screenRect.w));
    const h = Math.max(120, Math.round(screenRect.h));

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    addStudioLights(scene);

    const camera = new THREE.PerspectiveCamera(42, w / h, 0.05, 100);
    const { pivot, material } = buildNormalizedModel(
      item.objText,
      colorHex,
      orbitRef.current.wireframe
    );
    scene.add(pivot);

    rendererRef.current = renderer;
    sceneRef.current = scene;
    cameraRef.current = camera;
    materialRef.current = material;

    renderNow();

    return () => {
      disposeGroup(pivot);
      renderer.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      materialRef.current = null;
    };
  }, [item.id, item.objText]);

  // Live color updates when user presses 1-5 or clicks a swatch
  useEffect(() => {
    if (materialRef.current && colorHex) {
      materialRef.current.color.set(colorHex);
      renderNow();
    }
  }, [colorHex]);

  // Live wireframe toggle
  useEffect(() => {
    orbitRef.current.wireframe = wireframe;
    if (materialRef.current) {
      materialRef.current.wireframe = wireframe;
      renderNow();
    }
  }, [wireframe]);

  const finishAndSave = () => {
    let snapshot = item.src;
    if (rendererRef.current) {
      renderNow();
      snapshot = rendererRef.current.domElement.toDataURL('image/png');
    }
    onCommit(item.id, snapshot, { ...orbitRef.current });
  };

  const handlePointerDown = (e) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      x: e.clientX,
      y: e.clientY,
      theta: orbitRef.current.theta,
      phi: orbitRef.current.phi,
    };
  };

  const handlePointerMove = (e) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    orbitRef.current.theta = dragRef.current.theta - dx * 0.01;
    orbitRef.current.phi = Math.max(
      0.08,
      Math.min(Math.PI - 0.08, dragRef.current.phi - dy * 0.01)
    );
    renderNow();
  };

  const handlePointerUp = (e) => {
    e.stopPropagation();
    dragRef.current = null;
  };

  const handleWheel = (e) => {
    e.stopPropagation();
    e.preventDefault();
    const nextDist = orbitRef.current.distance * (e.deltaY > 0 ? 1.08 : 0.92);
    orbitRef.current.distance = Math.max(1.4, Math.min(9.0, nextDist));
    renderNow();
  };

  return (
    <div
      className="fixed inset-0 z-40"
      onPointerDown={(e) => {
        e.stopPropagation();
        finishAndSave();
      }}
    >
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="fixed rounded-lg border border-dashed border-sky-400/80 shadow-2xl"
        style={{
          left: `${screenRect.x}px`,
          top: `${screenRect.y}px`,
          width: `${Math.max(120, screenRect.w)}px`,
          height: `${Math.max(120, screenRect.h)}px`,
          transform: item.rotation ? `rotate(${item.rotation}rad)` : undefined,
          transformOrigin: 'center center',
          backgroundColor: isDark
            ? 'rgba(15, 23, 42, 0.22)'
            : 'rgba(255, 255, 255, 0.25)',
        }}
      >
        <div
          ref={mountRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          className="w-full h-full cursor-grab active:cursor-grabbing touch-none"
        />

        {/* Compact floating 3D control bar */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className={`absolute -bottom-9 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shadow-lg ${
            isDark
              ? 'bg-neutral-900/95 text-white border border-white/15'
              : 'bg-white/95 text-slate-800 border border-slate-900/15'
          }`}
        >
          <button
            type="button"
            onClick={() => setWireframe((w) => !w)}
            className={`px-2 py-0.5 rounded-full cursor-pointer transition-colors ${
              wireframe
                ? 'bg-sky-500 text-white'
                : isDark
                ? 'hover:bg-white/10'
                : 'hover:bg-slate-200'
            }`}
          >
            Wire
          </button>
          <button
            type="button"
            onClick={() => {
              orbitRef.current = { ...DEFAULT_ORBIT, wireframe };
              renderNow();
            }}
            className={`px-2 py-0.5 rounded-full cursor-pointer transition-colors ${
              isDark ? 'hover:bg-white/10' : 'hover:bg-slate-200'
            }`}
          >
            Reset
          </button>
          <button
            type="button"
            onClick={finishAndSave}
            className="px-2.5 py-0.5 rounded-full bg-sky-500 hover:bg-sky-400 text-white font-semibold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
