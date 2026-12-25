import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

interface Upgrading3DSceneProps {
  darkMode: boolean;
  className?: string;
}

const _dummy = new THREE.Object3D();

type GlProbe = { available: false } | { available: true; isSoftwareGl: boolean };

function probeWebGL(): GlProbe {
  try {
    const canvas = document.createElement('canvas');
    const opts: WebGLContextAttributes = {
      alpha: true,
      antialias: true,
      failIfMajorPerformanceCaveat: false,
      powerPreference: 'high-performance',
    };
    const gl =
      canvas.getContext('webgl2', opts) ||
      canvas.getContext('webgl', opts) ||
      canvas.getContext('experimental-webgl', opts);
    if (!gl) return { available: false };
    const ctx = gl as WebGLRenderingContext | WebGL2RenderingContext;
    if (typeof ctx.isContextLost === 'function' && ctx.isContextLost()) {
      return { available: false };
    }
    const ext = ctx.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : ctx.RENDERER;
    const gpu = String(ctx.getParameter(param) || '');
    ctx.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return { available: true, isSoftwareGl };
  } catch {
    return { available: false };
  }
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size * 0.48);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.36)');
    grad.addColorStop(0.55, 'rgba(15, 118, 110, 0.14)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function rotX(v: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: v.x, y: v.y * c - v.z * s, z: v.y * s + v.z * c };
}

function rotY(v: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c };
}

function rotZ(v: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c, z: v.z };
}

function mountCanvas2DFallback(
  container: HTMLDivElement,
  darkModeRef: { current: boolean },
): () => void {
  const canvas = document.createElement('canvas');
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  container.appendChild(canvas);

  const rawCtx = canvas.getContext('2d');
  if (!rawCtx) {
    return () => {
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }
  const ctx: CanvasRenderingContext2D = rawCtx;

  let width = Math.max(container.clientWidth, 280);
  let height = Math.max(container.clientHeight, 260);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const resize = () => {
    width = Math.max(container.clientWidth, 240);
    height = Math.max(container.clientHeight, 220);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);

  // Octahedron base vertices & faces
  const octVerts: Vec3[] = [
    { x: 0, y: 0.56, z: 0 },
    { x: 0.52, y: 0, z: 0 },
    { x: 0, y: 0, z: 0.52 },
    { x: -0.52, y: 0, z: 0 },
    { x: 0, y: 0, z: -0.52 },
    { x: 0, y: -0.56, z: 0 },
  ];
  const octFaces: [number, number, number][] = [
    [0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1],
    [5, 2, 1], [5, 3, 2], [5, 4, 3], [5, 1, 4],
  ];

  // Outer geodesic wireframe shell (icosahedron)
  const phi = (1 + Math.sqrt(5)) / 2;
  const icoLen = Math.hypot(1, phi);
  const icoVerts: Vec3[] = [
    { x: -1, y: phi, z: 0 }, { x: 1, y: phi, z: 0 }, { x: -1, y: -phi, z: 0 }, { x: 1, y: -phi, z: 0 },
    { x: 0, y: -1, z: phi }, { x: 0, y: 1, z: phi }, { x: 0, y: -1, z: -phi }, { x: 0, y: 1, z: -phi },
    { x: phi, y: 0, z: -1 }, { x: phi, y: 0, z: 1 }, { x: -phi, y: 0, z: -1 }, { x: -phi, y: 0, z: 1 },
  ].map((v) => ({ x: (v.x / icoLen) * 0.88, y: (v.y / icoLen) * 0.88, z: (v.z / icoLen) * 0.88 }));
  const icoEdges: [number, number][] = [
    [0, 11], [0, 5], [0, 1], [0, 7], [0, 10],
    [1, 5], [5, 11], [11, 10], [10, 7], [7, 1],
    [3, 9], [3, 4], [3, 2], [3, 6], [3, 8],
    [4, 9], [2, 4], [6, 2], [8, 6], [9, 8],
    [5, 9], [11, 4], [10, 2], [7, 6], [1, 8],
    [4, 5], [2, 11], [6, 10], [8, 7], [9, 1],
  ];

  // Ambient orbiting particles
  const particleCount = 48;
  const pData = Array.from({ length: particleCount }, (_, i) => ({
    radius: 2.35 + (((i * 73) % 100) / 100) * 1.25,
    theta: (i / particleCount) * Math.PI * 2,
    yBase: ((((i * 37) % 100) / 100) - 0.5) * 1.9,
    speed: 0.14 + (((i * 19) % 100) / 100) * 0.22,
    size: 2.1 + (((i * 29) % 100) / 100) * 2.2,
    phase: i * 0.61,
  }));

  let targetTiltX = 0;
  let targetTiltY = 0;
  let tiltX = 0;
  let tiltY = 0;

  const handlePointerMove = (e: PointerEvent) => {
    const rect = container.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    targetTiltY = THREE.MathUtils.clamp(nx, -1, 1) * 0.35;
    targetTiltX = THREE.MathUtils.clamp(ny, -1, 1) * 0.22;
  };
  window.addEventListener('pointermove', handlePointerMove, { passive: true });

  const lightDir = { x: 0.58, y: -0.58, z: -0.57 };
  let disposed = false;
  let frameId = 0;
  let lastTime = performance.now();
  let elapsed = 0;

  function tick(now: number) {
    if (disposed) return;
    const delta = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    elapsed += delta;

    tiltX = THREE.MathUtils.damp(tiltX, targetTiltX, 4.5, delta);
    tiltY = THREE.MathUtils.damp(tiltY, targetTiltY, 4.5, delta);

    const dark = darkModeRef.current;
    const cx = width / 2;
    const cy = height / 2 - 6;
    const baseScale = Math.min(width, height) * 0.22;
    const camZ = 6.2;
    const bobY = Math.sin(elapsed * 1.4) * 0.12;

    const project = (p: Vec3) => {
      const worldY = p.y + bobY;
      const denom = Math.max(0.8, camZ - p.z);
      const factor = (baseScale * 3.8) / denom;
      return {
        sx: cx + p.x * factor,
        sy: cy - worldY * factor,
        z: p.z,
        s: factor,
      };
    };

    const applyAssemblyTilt = (v: Vec3) => rotY(rotX(v, tiltX), tiltY);

    ctx.clearRect(0, 0, width, height);

    // 1. Soft radial glow behind core
    const aura = ctx.createRadialGradient(cx, cy - bobY * baseScale * 0.4, 8, cx, cy, baseScale * 2.1);
    aura.addColorStop(0, dark ? 'rgba(20, 184, 166, 0.22)' : 'rgba(20, 184, 166, 0.16)');
    aura.addColorStop(0.55, dark ? 'rgba(15, 118, 110, 0.06)' : 'rgba(15, 118, 110, 0.04)');
    aura.addColorStop(1, 'rgba(15, 118, 110, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, baseScale * 2.1, 0, Math.PI * 2);
    ctx.fill();

    // 2. Contact shadow below levitating assembly
    const shadowScale = 1 - bobY * 0.48;
    const shadowY = cy + baseScale * 1.48;
    ctx.save();
    ctx.translate(cx, shadowY);
    ctx.scale(shadowScale, shadowScale * 0.26);
    const sg = ctx.createRadialGradient(0, 0, 4, 0, 0, baseScale * 1.45);
    sg.addColorStop(0, dark ? 'rgba(2, 6, 23, 0.55)' : 'rgba(15, 23, 42, 0.26)');
    sg.addColorStop(0.55, dark ? 'rgba(15, 118, 110, 0.14)' : 'rgba(15, 118, 110, 0.1)');
    sg.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(0, 0, baseScale * 1.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Collect back & front draw ops for clean z-ordering of particles & nodes
    const drawItems: Array<{ z: number; draw: () => void }> = [];

    // Ambient orbiting motes
    for (let i = 0; i < particleCount; i++) {
      const p = pData[i];
      const a = p.theta + elapsed * p.speed;
      const pos = applyAssemblyTilt({
        x: Math.cos(a) * p.radius,
        y: p.yBase + Math.sin(elapsed * 1.1 + p.phase) * 0.22 - bobY,
        z: Math.sin(a) * p.radius,
      });
      const pr = project(pos);
      const alpha = THREE.MathUtils.clamp((pos.z + 3.2) / 6.4, 0.18, 0.88);
      drawItems.push({
        z: pr.z,
        draw: () => {
          ctx.save();
          ctx.translate(pr.sx, pr.sy);
          ctx.rotate(elapsed * 0.8 + p.phase);
          ctx.fillStyle = dark
            ? `rgba(45, 212, 191, ${alpha * 0.78})`
            : `rgba(13, 148, 136, ${alpha * 0.65})`;
          const r = p.size * (pr.s / baseScale) * 1.05;
          ctx.beginPath();
          ctx.moveTo(0, -r);
          ctx.lineTo(r * 0.85, 0);
          ctx.lineTo(0, r);
          ctx.lineTo(-r * 0.85, 0);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        },
      });
    }

    // Ring helper producing depth-segmented ribbon strokes
    const queueRing = (
      radius: number,
      segments: number,
      thickness: number,
      transform: (v: Vec3) => Vec3,
      colorForZ: (z: number) => string,
    ) => {
      const pts: Array<ReturnType<typeof project>> = [];
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        pts.push(project(applyAssemblyTilt(transform({ x: Math.cos(a) * radius, y: Math.sin(a) * radius, z: 0 }))));
      }
      for (let i = 0; i < segments; i++) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const zm = (p0.z + p1.z) * 0.5;
        const lw = Math.max(1.2, thickness * ((p0.s + p1.s) * 0.5));
        drawItems.push({
          z: zm,
          draw: () => {
            ctx.strokeStyle = colorForZ(zm);
            ctx.lineWidth = lw;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(p0.sx, p0.sy);
            ctx.lineTo(p1.sx, p1.sy);
            ctx.stroke();
          },
        });
      }
    };

    // Outer orbital ring + 6 data nodes
    const outerRot = (v: Vec3) => rotY(rotX(v, elapsed * 0.22 + 0.72), elapsed * 0.18);
    queueRing(
      1.94,
      72,
      0.032,
      outerRot,
      (z) => {
        const t = THREE.MathUtils.clamp((z + 2) / 4, 0.25, 1);
        return dark
          ? `rgba(203, 213, 225, ${t * 0.72})`
          : `rgba(51, 65, 85, ${t * 0.65})`;
      },
    );
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const pr = project(applyAssemblyTilt(outerRot({ x: Math.cos(a) * 1.94, y: Math.sin(a) * 1.94, z: 0 })));
      drawItems.push({
        z: pr.z + 0.02,
        draw: () => {
          const r = 0.095 * pr.s;
          ctx.save();
          ctx.translate(pr.sx, pr.sy);
          ctx.rotate(elapsed * 0.9 + a);
          ctx.fillStyle = dark ? '#5eead4' : '#0d9488';
          ctx.strokeStyle = dark ? '#ccfbf1' : '#115e59';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, -r);
          ctx.lineTo(r * 0.85, 0);
          ctx.lineTo(0, r);
          ctx.lineTo(-r * 0.85, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        },
      });
    }

    // Middle titanium gimbal ring + opposing collars
    const midRot = (v: Vec3) => rotZ(rotY(rotX(v, Math.PI / 2.2), -elapsed * 0.36), Math.cos(elapsed * 0.45) * 0.25);
    queueRing(
      1.56,
      64,
      0.068,
      midRot,
      (z) => {
        const t = THREE.MathUtils.clamp((z + 1.8) / 3.6, 0.32, 1);
        return dark
          ? `rgba(226, 232, 240, ${t * 0.88})`
          : `rgba(51, 65, 85, ${t * 0.82})`;
      },
    );
    for (const side of [-1, 1]) {
      const p = project(applyAssemblyTilt(rotZ(rotY({ x: side * 1.56, y: 0, z: 0 }, -elapsed * 0.36), Math.cos(elapsed * 0.45) * 0.25)));
      drawItems.push({
        z: p.z + 0.03,
        draw: () => {
          const r = 0.095 * p.s;
          ctx.fillStyle = '#0f766e';
          ctx.strokeStyle = dark ? '#5eead4' : '#134e4a';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        },
      });
    }

    // Inner brushed-teal calibration ring + 24 tick studs
    const innerRot = (v: Vec3) => rotX(rotZ(v, elapsed * 0.48), Math.sin(elapsed * 0.5) * 0.32 + 0.35);
    queueRing(
      1.22,
      56,
      0.075,
      innerRot,
      (z) => {
        const t = THREE.MathUtils.clamp((z + 1.4) / 2.8, 0.38, 1);
        return `rgba(15, 118, 110, ${0.45 + t * 0.55})`;
      },
    );
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const major = i % 6 === 0;
      const r0 = major ? 1.13 : 1.17;
      const r1 = major ? 1.31 : 1.27;
      const p0 = project(applyAssemblyTilt(innerRot({ x: Math.cos(a) * r0, y: Math.sin(a) * r0, z: 0 })));
      const p1 = project(applyAssemblyTilt(innerRot({ x: Math.cos(a) * r1, y: Math.sin(a) * r1, z: 0 })));
      drawItems.push({
        z: (p0.z + p1.z) * 0.5 + 0.02,
        draw: () => {
          ctx.strokeStyle = major
            ? (dark ? '#5eead4' : '#0f766e')
            : (dark ? 'rgba(45, 212, 191, 0.85)' : 'rgba(13, 148, 136, 0.8)');
          ctx.lineWidth = major ? 2.6 : 1.6;
          ctx.beginPath();
          ctx.moveTo(p0.sx, p0.sy);
          ctx.lineTo(p1.sx, p1.sy);
          ctx.stroke();
        },
      });
    }

    // Inner lit octahedron core
    const octWorld = octVerts.map((v) => applyAssemblyTilt(rotX(rotY(v, elapsed * 0.95), elapsed * 0.55)));
    const octProj = octWorld.map(project);
    for (const [ia, ib, ic] of octFaces) {
      const a = octWorld[ia];
      const b = octWorld[ib];
      const c = octWorld[ic];
      const ux = b.x - a.x;
      const uy = b.y - a.y;
      const uz = b.z - a.z;
      const vx = c.x - a.x;
      const vy = c.y - a.y;
      const vz = c.z - a.z;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      if (nz < 0) continue;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      const dot = THREE.MathUtils.clamp((nx * lightDir.x + ny * lightDir.y + nz * lightDir.z) / nLen, 0, 1);
      const zAvg = (a.z + b.z + c.z) / 3;
      const pa = octProj[ia];
      const pb = octProj[ib];
      const pc = octProj[ic];
      drawItems.push({
        z: zAvg,
        draw: () => {
          const r = Math.round(14 + dot * 54);
          const g = Math.round(118 + dot * 108);
          const bl = Math.round(110 + dot * 96);
          ctx.fillStyle = `rgb(${r}, ${g}, ${bl})`;
          ctx.strokeStyle = dark ? 'rgba(153, 246, 228, 0.55)' : 'rgba(15, 118, 110, 0.45)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(pa.sx, pa.sy);
          ctx.lineTo(pb.sx, pb.sy);
          ctx.lineTo(pc.sx, pc.sy);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        },
      });
    }

    // Geodesic wireframe icosahedron shell
    const icoWorld = icoVerts.map((v) => applyAssemblyTilt(rotZ(rotY(v, elapsed * 0.28), elapsed * 0.16)));
    const icoProj = icoWorld.map(project);
    for (const [ia, ib] of icoEdges) {
      const p0 = icoProj[ia];
      const p1 = icoProj[ib];
      const zm = (p0.z + p1.z) * 0.5;
      const alpha = THREE.MathUtils.clamp((zm + 1.0) / 2.0, 0.16, 0.65);
      drawItems.push({
        z: zm,
        draw: () => {
          ctx.strokeStyle = dark
            ? `rgba(94, 234, 212, ${alpha})`
            : `rgba(15, 118, 110, ${alpha * 0.8})`;
          ctx.lineWidth = 1.15;
          ctx.beginPath();
          ctx.moveTo(p0.sx, p0.sy);
          ctx.lineTo(p1.sx, p1.sy);
          ctx.stroke();
        },
      });
    }

    drawItems.sort((a, b) => a.z - b.z);
    for (let i = 0; i < drawItems.length; i++) {
      drawItems[i].draw();
    }

    frameId = requestAnimationFrame(tick);
  }

  frameId = requestAnimationFrame(tick);

  return () => {
    disposed = true;
    cancelAnimationFrame(frameId);
    resizeObserver.disconnect();
    window.removeEventListener('pointermove', handlePointerMove);
    if (canvas.parentElement === container) {
      container.removeChild(canvas);
    }
  };
}

export function Upgrading3DScene({ darkMode, className = '' }: Upgrading3DSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const darkModeRef = useRef(darkMode);
  const themeApplierRef = useRef<((dark: boolean) => void) | null>(null);

  useEffect(() => {
    darkModeRef.current = darkMode;
    themeApplierRef.current?.(darkMode);
  }, [darkMode]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const probe = probeWebGL();
    if (!probe.available) {
      return mountCanvas2DFallback(container, darkModeRef);
    }

    const isSoftwareGl = probe.isSoftwareGl;
    const width = Math.max(container.clientWidth, 280);
    const height = Math.max(container.clientHeight, 260);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return mountCanvas2DFallback(container, darkModeRef);
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(darkModeRef.current ? 0x0b1120 : 0xf8fafc, 0.045);

    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    try {
      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envTarget.texture;
      track(envTarget);
      pmremGenerator.dispose();
    } catch {
      // Proceed gracefully without environment reflections if shader compile fails
    }

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0.65, 6.2);
    camera.lookAt(0, 0, 0);

    // Warm / Cool studio lighting rig
    const hemiLight = new THREE.HemisphereLight(0xd8f3ff, 0x1e293b, 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 2.2);
    keyLight.position.set(5, 7, 5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -4;
    keyLight.shadow.camera.right = 4;
    keyLight.shadow.camera.top = 4;
    keyLight.shadow.camera.bottom = -4;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x2dd4bf, 1.5);
    rimLight.position.set(-5, 2, -4);
    scene.add(rimLight);

    // Shared PBR materials (varied roughness & metalness between adjacent parts)
    const brushedTealMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x0f766e,
        metalness: 0.85,
        roughness: 0.22,
        clearcoat: 0.85,
        clearcoatRoughness: 0.15,
      }),
    );

    const titaniumMat = track(
      new THREE.MeshPhysicalMaterial({
        color: darkModeRef.current ? 0xcbd5e1 : 0x334155,
        metalness: 0.92,
        roughness: 0.28,
        clearcoat: 0.35,
      }),
    );

    const accentGoldMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x2dd4bf,
        emissive: 0x0d9488,
        emissiveIntensity: 0.55,
        metalness: 0.45,
        roughness: 0.18,
      }),
    );

    const coreShellMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x14b8a6,
        emissive: 0x0f766e,
        emissiveIntensity: 0.35,
        metalness: 0.2,
        roughness: 0.14,
        transmission: isSoftwareGl ? 0 : 0.72,
        transparent: true,
        opacity: isSoftwareGl ? 0.55 : 0.92,
        ior: 1.52,
        thickness: 0.8,
      }),
    );

    const wireMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x5eead4,
        wireframe: true,
        transparent: true,
        opacity: 0.38,
      }),
    );

    // Master hero assembly
    const assembly = new THREE.Group();
    scene.add(assembly);

    // 1. Inner crystalline upgrade core
    const coreGroup = new THREE.Group();
    assembly.add(coreGroup);

    const innerGeo = track(new THREE.OctahedronGeometry(0.46, 0));
    const innerCore = new THREE.Mesh(innerGeo, accentGoldMat);
    coreGroup.add(innerCore);

    const shellGeo = track(new THREE.IcosahedronGeometry(0.76, 1));
    const coreShell = new THREE.Mesh(shellGeo, coreShellMat);
    coreGroup.add(coreShell);

    const wireGeo = track(new THREE.IcosahedronGeometry(0.84, 1));
    const coreWire = new THREE.Mesh(wireGeo, wireMat);
    coreGroup.add(coreWire);

    // 2. Inner precision calibration ring + 24 instanced tick studs
    const innerRingGroup = new THREE.Group();
    assembly.add(innerRingGroup);

    const innerRingGeo = track(new THREE.TorusGeometry(1.22, 0.055, 20, 72));
    const innerRing = new THREE.Mesh(innerRingGeo, brushedTealMat);
    innerRingGroup.add(innerRing);

    const tickGeo = track(new THREE.BoxGeometry(0.03, 0.11, 0.04));
    const ticksMesh = new THREE.InstancedMesh(tickGeo, accentGoldMat, 24);
    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2;
      _dummy.position.set(Math.cos(angle) * 1.22, Math.sin(angle) * 1.22, 0);
      _dummy.rotation.set(0, 0, angle + Math.PI / 2);
      const scale = i % 6 === 0 ? 1.45 : 0.9;
      _dummy.scale.set(scale, scale, 1);
      _dummy.updateMatrix();
      ticksMesh.setMatrixAt(i, _dummy.matrix);
    }
    ticksMesh.instanceMatrix.needsUpdate = true;
    ticksMesh.computeBoundingSphere();
    innerRingGroup.add(ticksMesh);

    // 3. Middle titanium gimbal ring with opposing locking collars
    const midRingGroup = new THREE.Group();
    assembly.add(midRingGroup);

    const midRingGeo = track(new THREE.TorusGeometry(1.56, 0.048, 18, 84));
    const midRing = new THREE.Mesh(midRingGeo, titaniumMat);
    midRing.rotation.x = Math.PI / 2.2;
    midRingGroup.add(midRing);

    const collarGeo = track(new THREE.CylinderGeometry(0.085, 0.085, 0.24, 16));
    for (const side of [-1, 1]) {
      const collar = new THREE.Mesh(collarGeo, brushedTealMat);
      collar.position.set(side * 1.56, 0, 0);
      collar.rotation.z = Math.PI / 2;
      midRingGroup.add(collar);
    }

    // 4. Outer orbital ring + 6 data-packet nodes
    const outerRingGroup = new THREE.Group();
    assembly.add(outerRingGroup);

    const outerRingGeo = track(new THREE.TorusGeometry(1.94, 0.025, 14, 96));
    const outerRing = new THREE.Mesh(outerRingGeo, titaniumMat);
    outerRingGroup.add(outerRing);

    const nodeGeo = track(new THREE.OctahedronGeometry(0.085, 0));
    const nodesMesh = new THREE.InstancedMesh(nodeGeo, accentGoldMat, 6);
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      _dummy.position.set(Math.cos(angle) * 1.94, Math.sin(angle) * 1.94, 0);
      _dummy.rotation.set(0.4, angle, 0.2);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      nodesMesh.setMatrixAt(i, _dummy.matrix);
    }
    nodesMesh.instanceMatrix.needsUpdate = true;
    nodesMesh.computeBoundingSphere();
    outerRingGroup.add(nodesMesh);

    // 5. Floating ambient particles (48 instanced motes)
    const particleCount = 48;
    const particleGeo = track(new THREE.TetrahedronGeometry(0.036, 0));
    const particleMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x2dd4bf,
        emissive: 0x0d9488,
        emissiveIntensity: 0.35,
        roughness: 0.35,
        metalness: 0.5,
      }),
    );
    const particles = new THREE.InstancedMesh(particleGeo, particleMat, particleCount);
    const pData = Array.from({ length: particleCount }, (_, i) => {
      const radius = 2.35 + ((i * 73) % 100) / 100 * 1.35;
      const theta = (i / particleCount) * Math.PI * 2;
      const yBase = (((i * 37) % 100) / 100 - 0.5) * 2.1;
      const speed = 0.14 + ((i * 19) % 100) / 100 * 0.22;
      const scale = 0.7 + ((i * 29) % 100) / 100 * 0.85;
      return { radius, theta, yBase, speed, scale, phase: i * 0.61 };
    });
    particles.frustumCulled = false;
    scene.add(particles);

    // 6. Soft procedural contact shadow below the levitating core
    const shadowTex = track(createContactShadowTexture());
    const shadowGeo = track(new THREE.PlaneGeometry(3.8, 3.8));
    const shadowMat = track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.75,
      }),
    );
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -2.18;
    scene.add(shadowPlane);

    // Dynamic theme sync without recreating WebGL context
    themeApplierRef.current = (dark: boolean) => {
      titaniumMat.color.setHex(dark ? 0xcbd5e1 : 0x334155);
      scene.fog = new THREE.FogExp2(dark ? 0x0b1120 : 0xf8fafc, 0.045);
      shadowMat.opacity = dark ? 0.55 : 0.78;
    };
    themeApplierRef.current(darkModeRef.current);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Smooth pointer parallax
    let targetTiltX = 0;
    let targetTiltY = 0;
    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      targetTiltY = THREE.MathUtils.clamp(nx, -1, 1) * 0.35;
      targetTiltX = THREE.MathUtils.clamp(ny, -1, 1) * 0.22;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    // Responsive resize observer
    const handleResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 240);
      const h = Math.max(container.clientHeight, 220);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // Animation loop paced properly on software WebGL
    const clock = new THREE.Clock();
    let disposed = false;
    let frameId = 0;
    let elapsed = 0;
    let fallbackCleanup: (() => void) | null = null;

    const cleanupWebGL = () => {
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      themeApplierRef.current = null;
      for (const item of disposables) {
        item.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      if (disposed || fallbackCleanup) return;
      disposed = true;
      cleanupWebGL();
      fallbackCleanup = mountCanvas2DFallback(container, darkModeRef);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false);

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.05);
      elapsed += delta;

      // Smooth levitation & mouse parallax damping
      assembly.position.y = Math.sin(elapsed * 1.4) * 0.14;
      assembly.rotation.x = THREE.MathUtils.damp(assembly.rotation.x, targetTiltX, 4.5, delta);
      assembly.rotation.y = THREE.MathUtils.damp(assembly.rotation.y, targetTiltY, 4.5, delta);

      // Coordinated multi-axis mechanical rotation
      innerCore.rotation.y = elapsed * 0.95;
      innerCore.rotation.x = elapsed * 0.55;
      coreShell.rotation.y = -elapsed * 0.42;
      coreWire.rotation.y = elapsed * 0.25;
      coreWire.rotation.z = elapsed * 0.18;

      innerRingGroup.rotation.z = elapsed * 0.48;
      innerRingGroup.rotation.x = Math.sin(elapsed * 0.5) * 0.32 + 0.35;

      midRingGroup.rotation.y = -elapsed * 0.36;
      midRingGroup.rotation.z = Math.cos(elapsed * 0.45) * 0.25;

      outerRingGroup.rotation.x = elapsed * 0.22 + 0.72;
      outerRingGroup.rotation.y = elapsed * 0.18;

      // Update ambient orbiting motes (zero allocation)
      for (let i = 0; i < particleCount; i++) {
        const p = pData[i];
        const a = p.theta + elapsed * p.speed;
        _dummy.position.set(
          Math.cos(a) * p.radius,
          p.yBase + Math.sin(elapsed * 1.1 + p.phase) * 0.24,
          Math.sin(a) * p.radius,
        );
        _dummy.rotation.set(elapsed * 0.8 + p.phase, elapsed * 0.6, 0);
        _dummy.scale.setScalar(p.scale);
        _dummy.updateMatrix();
        particles.setMatrixAt(i, _dummy.matrix);
      }
      particles.instanceMatrix.needsUpdate = true;

      // Pulse contact shadow gently with levitation height
      const shadowScale = 1 - assembly.position.y * 0.45;
      shadowPlane.scale.set(shadowScale, shadowScale, 1);

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost, false);
      if (fallbackCleanup) {
        fallbackCleanup();
        fallbackCleanup = null;
      } else {
        disposed = true;
        cleanupWebGL();
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className={`w-full h-full select-none ${className}`}
      aria-hidden="true"
    />
  );
}
