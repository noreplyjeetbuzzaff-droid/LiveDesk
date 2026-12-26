import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type SubmitSceneStage = 'validating' | 'saving' | 'syncing';

interface Submit3DSceneProps {
  stage: SubmitSceneStage;
  darkMode?: boolean;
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

const STAGE_PALETTE: Record<
  SubmitSceneStage,
  { coreHex: number; glowHex: number; ringHex: number; accentCss: string; accentRgb: string }
> = {
  validating: {
    coreHex: 0x1d6fd8,
    glowHex: 0x38bdf8,
    ringHex: 0x2563eb,
    accentCss: '#1D6FD8',
    accentRgb: '29, 111, 216',
  },
  saving: {
    coreHex: 0x2563eb,
    glowHex: 0x60a5fa,
    ringHex: 0x4f46e5,
    accentCss: '#2563EB',
    accentRgb: '37, 99, 235',
  },
  syncing: {
    coreHex: 0x0ea5e9,
    glowHex: 0x10b981,
    ringHex: 0x0284c7,
    accentCss: '#0EA5E9',
    accentRgb: '16, 185, 129',
  },
};

function mountCanvas2DFallback(
  container: HTMLDivElement,
  stageRef: { current: SubmitSceneStage },
): () => void {
  const canvas = document.createElement('canvas');
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  container.appendChild(canvas);

  const rawCtx = canvas.getContext('2d');
  if (!rawCtx) {
    return () => {
      if (canvas.parentElement === container) container.removeChild(canvas);
    };
  }
  const ctx = rawCtx;

  let width = Math.max(container.clientWidth, 260);
  let height = Math.max(container.clientHeight, 200);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const resize = () => {
    width = Math.max(container.clientWidth, 220);
    height = Math.max(container.clientHeight, 180);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(container);

  const cubeVerts: Vec3[] = [
    { x: -0.62, y: -0.62, z: -0.62 },
    { x: 0.62, y: -0.62, z: -0.62 },
    { x: 0.62, y: 0.62, z: -0.62 },
    { x: -0.62, y: 0.62, z: -0.62 },
    { x: -0.62, y: -0.62, z: 0.62 },
    { x: 0.62, y: -0.62, z: 0.62 },
    { x: 0.62, y: 0.62, z: 0.62 },
    { x: -0.62, y: 0.62, z: 0.62 },
  ];
  const cubeFaces: Array<[number, number, number, number]> = [
    [0, 1, 2, 3],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [2, 3, 7, 6],
    [0, 3, 7, 4],
    [1, 2, 6, 5],
  ];

  let disposed = false;
  let frameId = 0;
  let last = performance.now();
  let t = 0;

  const drawHexFrame = (
    cx: number,
    cy: number,
    scale: number,
    radius: number,
    rx: number,
    ry: number,
    rz: number,
    strokeStyle: string,
    lineWidth: number,
  ) => {
    const pts: Array<{ sx: number; sy: number }> = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const p = rotZ(rotY(rotX({ x: Math.cos(a) * radius, y: Math.sin(a) * radius, z: 0 }, rx), ry), rz);
      const factor = scale / Math.max(1.2, 5.2 - p.z);
      pts.push({ sx: cx + p.x * factor, sy: cy - p.y * factor });
    }
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.sx, pt.sy) : ctx.lineTo(pt.sx, pt.sy)));
    ctx.closePath();
    ctx.stroke();
  };

  function tick(now: number) {
    if (disposed) return;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const stage = stageRef.current;
    const speed = stage === 'saving' ? 1.55 : stage === 'syncing' ? 1.25 : 1.0;
    t += dt * speed;

    const palette = STAGE_PALETTE[stage];
    const cx = width / 2;
    const cy = height / 2;
    const scale = Math.min(width, height) * 1.48;

    ctx.clearRect(0, 0, width, height);

    // Expanding signal ripple waves
    for (let w = 0; w < 3; w++) {
      const progress = (t * 0.65 + w / 3) % 1;
      const rad = 28 + progress * Math.min(width, height) * 0.44;
      ctx.strokeStyle = `rgba(${palette.accentRgb}, ${(1 - progress) * 0.38})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 8, rad, rad * 0.42, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Soft blue aura
    const glow = ctx.createRadialGradient(cx, cy, 6, cx, cy, scale * 0.42);
    glow.addColorStop(0, `rgba(${palette.accentRgb}, 0.24)`);
    glow.addColorStop(1, `rgba(${palette.accentRgb}, 0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, scale * 0.42, 0, Math.PI * 2);
    ctx.fill();

    // Counter-rotating hexagonal vault frames
    drawHexFrame(cx, cy, scale, 1.55, 0.85, t * 0.5, t * 0.35, `rgba(${palette.accentRgb}, 0.55)`, 2.2);
    drawHexFrame(cx, cy, scale, 1.22, -0.55, -t * 0.72, t * 0.22, 'rgba(30, 64, 175, 0.72)', 2.8);

    // Hovering 3D glass cube
    const bob = Math.sin(t * 2.2) * 0.1;
    const projected = cubeVerts.map((v) => {
      const p = rotY(rotX(v, 0.52 + Math.sin(t * 0.9) * 0.2), t * 0.95);
      const factor = scale / Math.max(1.2, 5.2 - p.z);
      return { x: cx + p.x * factor, y: cy - (p.y + bob) * factor, z: p.z };
    });

    const sortedFaces = cubeFaces
      .map((idxs) => ({
        idxs,
        z: idxs.reduce((acc, i) => acc + projected[i].z, 0) / 4,
      }))
      .sort((a, b) => a.z - b.z);

    for (const face of sortedFaces) {
      const shade = Math.max(0.25, Math.min(0.95, 0.55 + face.z * 0.42));
      ctx.fillStyle = `rgba(${palette.accentRgb}, ${0.22 + shade * 0.45})`;
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      face.idxs.forEach((vi, i) =>
        i === 0 ? ctx.moveTo(projected[vi].x, projected[vi].y) : ctx.lineTo(projected[vi].x, projected[vi].y),
      );
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Orbiting data-packet dots/darts
    for (let i = 0; i < 6; i++) {
      const a = t * 1.4 + (i / 6) * Math.PI * 2;
      const px = cx + Math.cos(a) * Math.min(width, height) * 0.34;
      const py = cy + Math.sin(a * 2) * 20 - 6;
      ctx.fillStyle = i % 2 === 0 ? '#1D6FD8' : stage === 'syncing' ? '#10B981' : '#38BDF8';
      ctx.beginPath();
      ctx.moveTo(px, py - 5);
      ctx.lineTo(px + 6, py);
      ctx.lineTo(px, py + 5);
      ctx.lineTo(px - 3, py);
      ctx.closePath();
      ctx.fill();
    }

    // Stage scan bar during validation
    if (stage === 'validating') {
      const scanY = cy + Math.sin(t * 3.4) * 34;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 48, scanY);
      ctx.lineTo(cx + 48, scanY);
      ctx.stroke();
    }

    frameId = requestAnimationFrame(tick);
  }

  frameId = requestAnimationFrame(tick);
  return () => {
    disposed = true;
    cancelAnimationFrame(frameId);
    observer.disconnect();
    if (canvas.parentElement === container) container.removeChild(canvas);
  };
}

export function Submit3DScene({ stage, className = '' }: Submit3DSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<SubmitSceneStage>(stage);
  const applyStageRef = useRef<((next: SubmitSceneStage) => void) | null>(null);

  useEffect(() => {
    stageRef.current = stage;
    applyStageRef.current?.(stage);
  }, [stage]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const probe = probeWebGL();
    if (!probe.available) {
      return mountCanvas2DFallback(container, stageRef);
    }

    const isSoftwareGl = probe.isSoftwareGl;
    const width = Math.max(container.clientWidth, 260);
    const height = Math.max(container.clientHeight, 200);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return mountCanvas2DFallback(container, stageRef);
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.16;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envTex.texture;
      track(envTex);
      pmrem.dispose();
    } catch {
      // proceed gracefully without IBL reflections
    }

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(0, 0.85, 5.75);
    camera.lookAt(0, 0, 0);

    // Bright clean blue-studio lighting
    scene.add(new THREE.HemisphereLight(0xeef6ff, 0x94a3b8, 1.15));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.1);
    keyLight.position.set(4, 6, 5);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0x38bdf8, 1.45);
    fillLight.position.set(-5, 2, 3);
    scene.add(fillLight);

    // Materials for our new Blue Order Dispatch Vault Cube
    const cubeMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x1d6fd8,
        emissive: 0x0b3b8c,
        emissiveIntensity: 0.25,
        metalness: 0.18,
        roughness: 0.12,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
        transmission: isSoftwareGl ? 0 : 0.42,
        transparent: true,
        opacity: isSoftwareGl ? 0.85 : 0.94,
        ior: 1.45,
        thickness: 0.9,
      }),
    );

    const innerBeaconMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x7dd3fc,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.15,
        roughness: 0.18,
        metalness: 0.3,
      }),
    );

    const hexFrameMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x1e40af,
        metalness: 0.85,
        roughness: 0.22,
        clearcoat: 0.7,
      }),
    );

    const silverFrameMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x64748b,
        metalness: 0.92,
        roughness: 0.26,
      }),
    );

    const edgeLineMat = track(
      new THREE.LineBasicMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0.85,
      }),
    );

    const scanRingMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.9,
      }),
    );

    const packetMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x0ea5e9,
        emissive: 0x1d6fd8,
        emissiveIntensity: 0.55,
        metalness: 0.4,
        roughness: 0.2,
      }),
    );

    const master = new THREE.Group();
    scene.add(master);

    // 1. Central beveled glass vault cube + inner luminous octa-beacon
    const cubeGroup = new THREE.Group();
    master.add(cubeGroup);

    const cubeGeo = track(new THREE.BoxGeometry(1.06, 1.06, 1.06));
    const cubeMesh = new THREE.Mesh(cubeGeo, cubeMat);
    cubeGroup.add(cubeMesh);

    const edgesGeo = track(new THREE.EdgesGeometry(cubeGeo));
    cubeGroup.add(new THREE.LineSegments(edgesGeo, edgeLineMat));

    const beaconGeo = track(new THREE.OctahedronGeometry(0.36, 0));
    const beaconMesh = new THREE.Mesh(beaconGeo, innerBeaconMat);
    cubeGroup.add(beaconMesh);

    // 2. Vertical scanning ring (sweeps cube during validation)
    const scanGeo = track(new THREE.TorusGeometry(0.92, 0.025, 12, 4));
    const scanMesh = new THREE.Mesh(scanGeo, scanRingMat);
    scanMesh.rotation.x = Math.PI / 2;
    scanMesh.rotation.z = Math.PI / 4;
    master.add(scanMesh);

    // 3. Counter-rotating hexagonal vault frames (distinct from circular gyro rings!)
    const hexOuterGroup = new THREE.Group();
    const hexOuterGeo = track(new THREE.TorusGeometry(1.72, 0.048, 8, 6));
    const hexOuter = new THREE.Mesh(hexOuterGeo, silverFrameMat);
    hexOuterGroup.add(hexOuter);
    const pinGeo = track(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 6));
    const pinsMesh = new THREE.InstancedMesh(pinGeo, hexFrameMat, 6);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      _dummy.position.set(Math.cos(a) * 1.72, Math.sin(a) * 1.72, 0);
      _dummy.rotation.set(0, 0, a + Math.PI / 2);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      pinsMesh.setMatrixAt(i, _dummy.matrix);
    }
    pinsMesh.instanceMatrix.needsUpdate = true;
    hexOuterGroup.add(pinsMesh);
    master.add(hexOuterGroup);

    const hexInnerGroup = new THREE.Group();
    const hexInnerGeo = track(new THREE.TorusGeometry(1.36, 0.042, 8, 6));
    const hexInner = new THREE.Mesh(hexInnerGeo, hexFrameMat);
    hexInnerGroup.add(hexInner);
    master.add(hexInnerGroup);

    // 4. Expanding Telegram/dispatch signal ripple rings on floor plane
    const rippleRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; offset: number }> = [];
    const rippleGeo = track(new THREE.RingGeometry(0.82, 0.9, 48));
    for (let i = 0; i < 3; i++) {
      const rMat = track(
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.45,
          depthWrite: false,
        }),
      );
      const rMesh = new THREE.Mesh(rippleGeo, rMat);
      rMesh.rotation.x = -Math.PI / 2;
      rMesh.position.y = -1.18;
      scene.add(rMesh);
      rippleRings.push({ mesh: rMesh, mat: rMat, offset: i / 3 });
    }

    // 5. Flying paper-plane / chevron data packets orbiting upward
    const packetCount = 8;
    const packetGeo = track(new THREE.ConeGeometry(0.085, 0.28, 4));
    packetGeo.rotateX(Math.PI / 2);
    const packets = new THREE.InstancedMesh(packetGeo, packetMat, packetCount);
    const packetMeta = Array.from({ length: packetCount }, (_, i) => ({
      angleOffset: (i / packetCount) * Math.PI * 2,
      radius: 1.9 + (i % 3) * 0.28,
      heightOffset: ((i % 4) - 1.5) * 0.42,
      speed: 0.9 + (i % 2) * 0.35,
    }));
    packets.frustumCulled = false;
    scene.add(packets);

    // Smooth color palette updater on stage changes
    const targetCoreColor = new THREE.Color();
    const targetGlowColor = new THREE.Color();
    const targetRingColor = new THREE.Color();

    applyStageRef.current = (next: SubmitSceneStage) => {
      const p = STAGE_PALETTE[next];
      targetCoreColor.setHex(p.coreHex);
      targetGlowColor.setHex(p.glowHex);
      targetRingColor.setHex(p.ringHex);
    };
    applyStageRef.current(stageRef.current);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 220);
      const h = Math.max(container.clientHeight, 180);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    const clock = new THREE.Clock();
    let disposed = false;
    let frameId = 0;
    let elapsed = 0;
    let fallbackCleanup: (() => void) | null = null;

    const cleanupWebGL = () => {
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      applyStageRef.current = null;
      for (const item of disposables) item.dispose();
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
      fallbackCleanup = mountCanvas2DFallback(container, stageRef);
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
      const dt = Math.min(clock.getDelta(), 0.05);
      const currentStage = stageRef.current;
      const speedMult = currentStage === 'saving' ? 1.55 : currentStage === 'syncing' ? 1.3 : 1.0;
      elapsed += dt * speedMult;

      // Smoothly lerp stage colors
      cubeMat.color.lerp(targetCoreColor, 0.08);
      innerBeaconMat.emissive.lerp(targetGlowColor, 0.08);
      hexFrameMat.color.lerp(targetRingColor, 0.08);
      packetMat.color.lerp(targetGlowColor, 0.08);

      // Gentle levitation
      master.position.y = Math.sin(elapsed * 2.1) * 0.12;

      // Cube & beacon motion
      cubeGroup.rotation.y = elapsed * 0.85;
      cubeGroup.rotation.x = 0.38 + Math.sin(elapsed * 0.9) * 0.22;
      beaconMesh.rotation.y = -elapsed * 1.9;
      beaconMesh.rotation.z = elapsed * 1.25;
      const pulse = 1 + Math.sin(elapsed * 4.2) * 0.08;
      beaconMesh.scale.setScalar(pulse);

      // Vertical scanner beam sweeps cube in validating stage, settles otherwise
      if (currentStage === 'validating') {
        scanMesh.visible = true;
        scanMesh.position.y = Math.sin(elapsed * 3.6) * 0.62;
        scanRingMat.opacity = 0.72 + Math.sin(elapsed * 6) * 0.2;
      } else {
        scanMesh.visible = currentStage === 'syncing';
        scanMesh.position.y = 0;
        const burst = 1 + (Math.sin(elapsed * 5) * 0.5 + 0.5) * 0.65;
        scanMesh.scale.setScalar(burst);
        scanRingMat.opacity = currentStage === 'syncing' ? 0.45 : 0;
      }

      // Counter-rotating hexagonal vault frames
      hexOuterGroup.rotation.x = 0.88;
      hexOuterGroup.rotation.y = elapsed * 0.48;
      hexOuterGroup.rotation.z = elapsed * 0.3;

      hexInnerGroup.rotation.x = -0.62;
      hexInnerGroup.rotation.y = -elapsed * 0.76;
      hexInnerGroup.rotation.z = -elapsed * 0.24;

      // Expanding floor signal waves
      const waveRate = currentStage === 'syncing' ? 0.88 : 0.56;
      for (const r of rippleRings) {
        const prog = (elapsed * waveRate + r.offset) % 1;
        const sc = 0.85 + prog * 2.1;
        r.mesh.scale.set(sc, sc, 1);
        r.mat.color.copy(targetGlowColor);
        r.mat.opacity = (1 - prog) * (currentStage === 'syncing' ? 0.58 : 0.36);
      }

      // Flying chevron data packets
      for (let i = 0; i < packetCount; i++) {
        const m = packetMeta[i];
        const a = elapsed * m.speed + m.angleOffset;
        const y = m.heightOffset + Math.sin(a * 1.6) * 0.25;
        const px = Math.cos(a) * m.radius;
        const pz = Math.sin(a) * m.radius;
        _dummy.position.set(px, y, pz);
        _dummy.lookAt(
          Math.cos(a + 0.15) * m.radius,
          m.heightOffset + Math.sin((a + 0.15) * 1.6) * 0.25,
          Math.sin(a + 0.15) * m.radius,
        );
        const s = 0.85 + Math.sin(elapsed * 3 + i) * 0.18;
        _dummy.scale.setScalar(s);
        _dummy.updateMatrix();
        packets.setMatrixAt(i, _dummy.matrix);
      }
      packets.instanceMatrix.needsUpdate = true;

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
