import StarryNightBackdrop from "../components/StarryNightBackdrop";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import React, { useEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  MotionConfig,
  useIsPresent,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "framer-motion";
import * as THREE from "three";

type ViewPhase = "intro" | "explore";

interface ModeItem {
  id: "dynamic" | "static";
  title: string;
  tag: string;
  description: string;
  cta: string;
  accentHex: string;
}

const LEARNING_MODES: ModeItem[] = [
  {
    id: "dynamic",
    title: "Từ Động",
    tag: "Chuyển động & Nhịp điệu",
    description:
      "Chinh phục những ký hiệu chuyển động, nơi từng cử chỉ và nhịp điệu kết hợp để tạo nên ngôn ngữ giao tiếp sống động.",
    cta: "Bắt đầu học",
    accentHex: "#f3c969",
  },
  {
    id: "static",
    title: "Từ Tĩnh",
    tag: "Hình thái & Ngón tay",
    description:
      "Khám phá từng tư thế bàn tay và cách sắp xếp ngón tay qua những hình ảnh trực quan, dễ quan sát.",
    cta: "Bắt đầu học",
    accentHex: "#93c5fd",
  },
];

interface ArtisticStartButtonProps {
  onClick: () => void;
}

const ArtisticStartButton: React.FC<ArtisticStartButtonProps> = ({
  onClick,
}) => {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileHover={{ scale: 1.03, y: -2 }}
      whileTap={{ scale: 0.97, y: 1 }}
      transition={{ type: "spring", stiffness: 380, damping: 24 }}
      className="group relative inline-flex cursor-pointer items-center gap-3.5 overflow-hidden rounded-full border border-amber-200/35 bg-gradient-to-b from-slate-100 to-slate-200 px-8 py-3.5 text-sm font-semibold tracking-wide text-slate-950 shadow-[0_12px_36px_rgba(243,201,105,0.22)] focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 sm:px-9 sm:py-4 sm:text-base"
    >
      {/* Sweeping light shimmer */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-amber-200/70 to-transparent transition-transform duration-700 ease-out group-hover:translate-x-full"
      />
      <span
        aria-hidden="true"
        className="h-2 w-2 rounded-full bg-amber-500 transition-transform duration-300 group-hover:scale-125"
      />
      <span className="relative z-10">Bắt đầu</span>
      <span
        aria-hidden="true"
        className="relative z-10 inline-block transition-transform duration-300 group-hover:translate-x-1.5"
      >
        →
      </span>
    </motion.button>
  );
};

interface Character3DStageProps {
  waveSignal: number;
  onTriggerWave: () => void;
}

/**
 * Interactive Three.js 3D character inspired by Van Gogh's orange-haired portrait
 * and Starry Night cobalt tones, with articulated finger/wrist waving on click.
 */
const WAVE_DURATION = 2.25;

const Character3DStage: React.FC<Character3DStageProps> = ({
  waveSignal,
  onTriggerWave,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const waveRemainingRef = useRef(0);

  useEffect(() => {
    if (waveSignal > 0) {
      waveRemainingRef.current = WAVE_DURATION;
    }
  }, [waveSignal]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const createStage = () => {
      try {
        const width = container.clientWidth || 300;
        const height = container.clientHeight || 220;

        const renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: "default",
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.15;
        container.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(
          34,
          width / height,
          0.1,
          100,
        );
        const cameraTarget = new THREE.Vector3(0, -0.2, 0);
        const frameCamera = (w: number, h: number) => {
          camera.aspect = w / h;
          camera.position.set(0, 0.12, Math.max(4.15, 5.9 / camera.aspect));
          camera.lookAt(cameraTarget);
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        };
        frameCamera(width, height);

        const ovalGeometry = new THREE.SphereGeometry(1, 16, 12);
        const addOval = (
          parent: THREE.Group,
          material: THREE.Material,
          position: [number, number, number],
          scale: [number, number, number],
        ) => {
          const mesh = new THREE.Mesh(ovalGeometry, material);
          mesh.position.set(...position);
          mesh.scale.set(...scale);
          parent.add(mesh);
          return mesh;
        };

        // Starry Night lighting: cool cobalt key + warm amber-gold rim light
        const ambientLight = new THREE.HemisphereLight(0xe3efff, 0x62506a, 1.8);
        scene.add(ambientLight);

        const keyLight = new THREE.DirectionalLight(0xfef3c7, 1.65);
        keyLight.position.set(2.4, 3.2, 3.6);
        scene.add(keyLight);

        const cobaltRimLight = new THREE.DirectionalLight(0x3b82f6, 1.25);
        cobaltRimLight.position.set(-2.6, 1.4, -2.2);
        scene.add(cobaltRimLight);

        const fillWarmLight = new THREE.PointLight(0xf59e0b, 0.85, 9);
        fillWarmLight.position.set(0.8, 0.6, 2.5);
        scene.add(fillWarmLight);

        // Rounded, well-proportioned Van Gogh character rig
        const rootGroup = new THREE.Group();
        rootGroup.position.set(-0.46, -0.46, 0);
        scene.add(rootGroup);

        // Van Gogh portrait inspired palette: cobalt/ultramarine smock, warm cream shirt, orange hair & beard
        const smockMat = new THREE.MeshStandardMaterial({
          color: 0x234c78,
          roughness: 0.52,
          metalness: 0.06,
        });
        const smockTrimMat = new THREE.MeshStandardMaterial({
          color: 0x183650,
          roughness: 0.6,
          metalness: 0.08,
        });
        const creamShirtMat = new THREE.MeshStandardMaterial({
          color: 0xfef3c7,
          roughness: 0.58,
          metalness: 0.02,
        });
        const skinMat = new THREE.MeshStandardMaterial({
          color: 0xf2c29b,
          roughness: 0.5,
          metalness: 0.02,
        });
        const orangeHairMat = new THREE.MeshStandardMaterial({
          color: 0xae4624,
          roughness: 0.56,
          metalness: 0.04,
        });
        const goldenHairHighlightMat = new THREE.MeshStandardMaterial({
          color: 0xe58a43,
          roughness: 0.46,
          metalness: 0.08,
        });
        const trousersMat = new THREE.MeshStandardMaterial({
          color: 0x172554,
          roughness: 0.68,
          metalness: 0.06,
        });
        const bootMat = new THREE.MeshStandardMaterial({
          color: 0x3b2314,
          roughness: 0.54,
          metalness: 0.08,
        });

        // Rounded artist smock torso, shoulders & cream shirt insert
        const torso = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.35, 0.56, 14, 24),
          smockMat,
        );
        torso.position.y = 0.06;
        torso.scale.set(1.06, 0.96, 0.88);
        rootGroup.add(torso);

        const leftShoulderCap = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 18, 18),
          smockMat,
        );
        leftShoulderCap.position.set(-0.37, 0.44, 0.01);
        rootGroup.add(leftShoulderCap);

        const rightShoulderCap = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 18, 18),
          smockMat,
        );
        rightShoulderCap.position.set(0.37, 0.44, 0.01);
        rootGroup.add(rightShoulderCap);

        const shirtVInsert = new THREE.Mesh(
          new THREE.ConeGeometry(0.15, 0.38, 4),
          creamShirtMat,
        );
        shirtVInsert.position.set(0, 0.34, 0.31);
        shirtVInsert.rotation.x = Math.PI;
        shirtVInsert.rotation.y = Math.PI / 4;
        shirtVInsert.scale.set(0.88, 1, 0.32);
        rootGroup.add(shirtVInsert);

        const smockCollar = new THREE.Mesh(
          new THREE.TorusGeometry(0.2, 0.048, 14, 26),
          smockTrimMat,
        );
        smockCollar.position.set(0, 0.54, 0.02);
        smockCollar.rotation.x = Math.PI / 2.2;
        rootGroup.add(smockCollar);

        const brass = new THREE.MeshStandardMaterial({
          color: 0xd8a05b,
          roughness: 0.4,
          metalness: 0.45,
        });
        for (const y of [0.19, 0.04, -0.11, -0.26]) {
          addOval(rootGroup, brass, [0.015, y, 0.316], [0.026, 0.026, 0.018]);
        }
        for (const side of [-1, 1]) {
          const lapel = addOval(
            rootGroup,
            smockTrimMat,
            [side * 0.118, 0.36, 0.29],
            [0.057, 0.17, 0.035],
          );
          lapel.rotation.z = side * -0.4;
        }
        addOval(
          rootGroup,
          smockTrimMat,
          [-0.19, 0.11, 0.267],
          [0.093, 0.063, 0.024],
        );

        // Head group with rounded cheeks, nose, eyebrows, orange hair & beard/mustache
        const headGroup = new THREE.Group();
        addOval(rootGroup, skinMat, [0, 0.625, 0.015], [0.116, 0.165, 0.106]);
        headGroup.position.set(0, 0.88, 0);
        rootGroup.add(headGroup);

        const head = new THREE.Mesh(
          new THREE.SphereGeometry(0.32, 32, 32),
          skinMat,
        );
        head.scale.set(0.96, 1.04, 0.96);
        headGroup.add(head);

        // Rounded ears
        const leftEar = new THREE.Mesh(
          new THREE.SphereGeometry(0.065, 16, 16),
          skinMat,
        );
        leftEar.position.set(-0.3, 0.01, 0.01);
        leftEar.scale.set(0.65, 1.05, 0.8);
        const rightEar = leftEar.clone();
        rightEar.position.x = 0.3;
        headGroup.add(leftEar, rightEar);

        // Sculpted nose & orange eyebrows
        const nose = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.032, 0.075, 8, 12),
          skinMat,
        );
        nose.position.set(0, 0.015, 0.325);
        nose.rotation.x = 0.25;
        headGroup.add(nose);

        const browLeft = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.016, 0.065, 6, 10),
          goldenHairHighlightMat,
        );
        browLeft.position.set(-0.098, 0.095, 0.295);
        browLeft.rotation.z = Math.PI / 2.15;
        const browRight = browLeft.clone();
        browRight.position.x = 0.098;
        browRight.rotation.z = -Math.PI / 2.15;
        headGroup.add(browLeft, browRight);

        // Swept orange hair crown, side locks & golden crest
        const hairCrown = new THREE.Mesh(
          new THREE.SphereGeometry(
            0.342,
            32,
            24,
            0,
            Math.PI * 2,
            0,
            Math.PI * 0.58,
          ),
          orangeHairMat,
        );
        hairCrown.position.set(0, 0.085, -0.055);
        hairCrown.rotation.x = -0.33;
        headGroup.add(hairCrown);

        for (let index = 0; index < 6; index += 1) {
          const lock = addOval(
            headGroup,
            index % 3 === 0 ? goldenHairHighlightMat : orangeHairMat,
            [
              -0.218 + index * 0.083,
              0.264 + Math.sin(index * 0.54) * 0.056,
              0.167 - index * 0.012,
            ],
            [0.068, 0.112, 0.095],
          );
          lock.rotation.z = -0.54;
        }
        for (const side of [-1, 1]) {
          const sideburn = addOval(
            headGroup,
            orangeHairMat,
            [side * 0.272, -0.048, 0.124],
            [0.043, 0.141, 0.064],
          );
          sideburn.rotation.z = side * -0.21;
        }

        // Rounded orange beard & mustache
        const beard = new THREE.Mesh(
          new THREE.SphereGeometry(
            0.302,
            28,
            20,
            0,
            Math.PI * 2,
            Math.PI * 0.53,
            Math.PI * 0.47,
          ),
          orangeHairMat,
        );
        beard.position.set(0, -0.051, 0.01);
        beard.scale.set(0.98, 0.9, 0.95);
        headGroup.add(beard);

        const mustacheLeft = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.025, 0.085, 8, 12),
          goldenHairHighlightMat,
        );
        mustacheLeft.position.set(-0.055, -0.05, 0.308);
        mustacheLeft.rotation.z = Math.PI / 2.35;
        headGroup.add(mustacheLeft);

        const mustacheRight = mustacheLeft.clone();
        mustacheRight.position.x = 0.055;
        mustacheRight.rotation.z = -Math.PI / 2.35;
        headGroup.add(mustacheRight);

        const mouth = new THREE.MeshBasicMaterial({ color: 0x71372b });
        const smile = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(-0.06, -0.099, 0.314),
          new THREE.Vector3(0, -0.154, 0.337),
          new THREE.Vector3(0.06, -0.099, 0.314),
        );
        headGroup.add(
          new THREE.Mesh(new THREE.TubeGeometry(smile, 14, 0.009, 6), mouth),
        );

        // Eyes for periodic blinking
        const eyeWhite = new THREE.MeshBasicMaterial({ color: 0xffeee1 });
        const eyeIris = new THREE.MeshBasicMaterial({ color: 0x47665f });
        const eyePupil = new THREE.MeshBasicMaterial({ color: 0x171b24 });
        const artistEyes = [-1, 1].map((side) => {
          const eye = new THREE.Group();
          eye.position.set(side * 0.105, 0.041, 0.292);
          eye.rotation.y = side * 0.19;
          headGroup.add(eye);
          addOval(eye, eyeWhite, [0, 0, 0], [0.041, 0.026, 0.028]);
          addOval(eye, eyeIris, [0.004, 0, 0.023], [0.019, 0.02, 0.01]);
          addOval(eye, eyePupil, [0.004, 0, 0.03], [0.01, 0.013, 0.007]);
          addOval(eye, eyeWhite, [0, 0.008, 0.036], [0.005, 0.005, 0.002]);
          return eye;
        });

        // Articulated right arm rig: shoulder -> forearm + cuff -> wrist -> rounded fingers
        const rightShoulderGroup = new THREE.Group();
        rightShoulderGroup.position.set(0.41, 0.46, 0.02);
        rootGroup.add(rightShoulderGroup);

        const rightUpperArm = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.088, 0.28, 10, 16),
          smockMat,
        );
        rightUpperArm.position.set(0, -0.17, 0);
        rightUpperArm.rotation.z = 0.16;
        rightShoulderGroup.add(rightUpperArm);

        const rightForearmGroup = new THREE.Group();
        rightForearmGroup.position.set(0.05, -0.35, 0.02);
        rightShoulderGroup.add(rightForearmGroup);

        const rightForearm = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.076, 0.24, 10, 16),
          smockMat,
        );
        rightForearm.position.set(0.03, -0.14, 0.03);
        rightForearm.rotation.z = 0.14;
        rightForearmGroup.add(rightForearm);

        const rightCuff = new THREE.Mesh(
          new THREE.TorusGeometry(0.072, 0.02, 10, 18),
          smockTrimMat,
        );
        rightCuff.position.set(0.055, -0.29, 0.045);
        rightCuff.rotation.x = Math.PI / 2.2;
        rightForearmGroup.add(rightCuff);

        const wristGroup = new THREE.Group();
        wristGroup.position.set(0.06, -0.33, 0.05);
        rightForearmGroup.add(wristGroup);

        const palm = new THREE.Mesh(
          new THREE.SphereGeometry(0.078, 16, 16),
          skinMat,
        );
        palm.scale.set(1.05, 1.15, 0.48);
        palm.position.set(0, -0.055, 0);
        wristGroup.add(palm);

        const thumb = addOval(
          wristGroup,
          skinMat,
          [-0.067, -0.076, 0.016],
          [0.025, 0.064, 0.026],
        );
        thumb.rotation.z = -0.55;

        const fingerPivots: THREE.Group[] = [];
        const fingerOffsets = [-0.04, -0.013, 0.013, 0.04];
        fingerOffsets.forEach((fx, idx) => {
          const fingerGroup = new THREE.Group();
          fingerGroup.position.set(fx, -0.115, 0);
          fingerGroup.rotation.set(-0.21, 0, (idx - 1.5) * 0.09);
          const fingerMesh = new THREE.Mesh(
            new THREE.CapsuleGeometry(
              0.014,
              idx === 1 || idx === 2 ? 0.062 : 0.048,
              6,
              10,
            ),
            skinMat,
          );
          fingerMesh.position.y = -0.036;
          fingerGroup.add(fingerMesh);
          wristGroup.add(fingerGroup);
          fingerPivots.push(fingerGroup);
        });

        // Mirror the arm rig so the cuffs and fingertips line up at rest.
        const leftArmGroup = rightShoulderGroup.clone();
        leftArmGroup.position.x *= -1;
        leftArmGroup.scale.x = -1;
        rootGroup.add(leftArmGroup);

        // Rounded night trousers & boots
        const leftLeg = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.105, 0.46, 10, 18),
          trousersMat,
        );
        leftLeg.position.set(-0.15, -0.46, 0);
        rootGroup.add(leftLeg);

        const rightLeg = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.105, 0.46, 10, 18),
          trousersMat,
        );
        rightLeg.position.set(0.15, -0.46, 0);
        rootGroup.add(rightLeg);

        const leftBoot = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.075, 0.12, 8, 14),
          bootMat,
        );
        leftBoot.rotation.x = Math.PI / 2;
        leftBoot.position.set(-0.15, -0.82, 0.06);
        rootGroup.add(leftBoot);

        const rightBoot = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.075, 0.12, 8, 14),
          bootMat,
        );
        rightBoot.rotation.x = Math.PI / 2;
        rightBoot.position.set(0.15, -0.82, 0.06);
        rootGroup.add(rightBoot);

        // 3D Starry Night Black Cat with glowing golden eyes & swaying tail
        const catGroup = new THREE.Group();
        catGroup.position.set(0.59, -0.88, 0.3);
        catGroup.scale.setScalar(1.18);
        scene.add(catGroup);

        const catFurMat = new THREE.MeshStandardMaterial({
          color: 0x22283b,
          roughness: 0.62,
          metalness: 0.08,
        });
        const catEyeMat = new THREE.MeshBasicMaterial({ color: 0xffdf87 });
        const catPupilMat = new THREE.MeshBasicMaterial({ color: 0x0b1020 });
        const catPink = new THREE.MeshStandardMaterial({
          color: 0xc9899e,
          roughness: 0.85,
        });
        addOval(catGroup, catFurMat, [0, -0.075, 0], [0.201, 0.244, 0.162]);

        const catHeadGroup = new THREE.Group();
        catHeadGroup.position.set(0, 0.21, 0.055);
        catGroup.add(catHeadGroup);
        addOval(catHeadGroup, catFurMat, [0, 0, 0], [0.218, 0.187, 0.173]);

        const earShape = new THREE.Shape();
        earShape.moveTo(-0.081, -0.05);
        earShape.lineTo(0.081, -0.05);
        earShape.lineTo(0, 0.132);
        earShape.closePath();
        const earGeometry = new THREE.ExtrudeGeometry(earShape, {
          depth: 0.054,
          bevelEnabled: true,
          bevelSegments: 2,
          steps: 1,
          bevelSize: 0.013,
          bevelThickness: 0.013,
        });
        const innerEarGeometry = new THREE.ShapeGeometry(earShape);
        const catEyes = [-1, 1].map((side) => {
          const ear = new THREE.Mesh(earGeometry, catFurMat);
          ear.position.set(side * 0.133, 0.146, 0.026);
          ear.rotation.z = -side * 0.23;
          const innerEar = new THREE.Mesh(innerEarGeometry, catPink);
          innerEar.position.set(0, -0.004, 0.069);
          innerEar.scale.set(0.61, 0.62, 1);
          ear.add(innerEar);
          catHeadGroup.add(ear);

          addOval(
            catGroup,
            catFurMat,
            [side * 0.091, -0.259, 0.107],
            [0.08, 0.058, 0.087],
          );

          const eye = new THREE.Group();
          eye.position.set(side * 0.087, 0.017, 0.155);
          eye.rotation.y = side * 0.24;
          catHeadGroup.add(eye);
          addOval(eye, catEyeMat, [0, 0, 0], [0.044, 0.048, 0.021]);
          addOval(eye, catPupilMat, [0, 0, 0.016], [0.023, 0.032, 0.013]);
          addOval(eye, eyeWhite, [-0.009, 0.013, 0.026], [0.009, 0.011, 0.004]);
          return eye;
        });
        addOval(
          catHeadGroup,
          catPink,
          [0, -0.049, 0.166],
          [0.023, 0.015, 0.015],
        );

        const catTailGroup = new THREE.Group();
        catTailGroup.position.set(0.095, -0.21, -0.079);
        catGroup.add(catTailGroup);
        const tailCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0.24, 0.025, -0.08),
          new THREE.Vector3(0.42, 0.18, -0.09),
          new THREE.Vector3(0.43, 0.35, -0.08),
          new THREE.Vector3(0.35, 0.409, -0.05),
        ]);
        catTailGroup.add(
          new THREE.Mesh(
            new THREE.TubeGeometry(tailCurve, 22, 0.035, 8),
            catFurMat,
          ),
        );
        addOval(
          catTailGroup,
          catFurMat,
          [0.35, 0.409, -0.05],
          [0.035, 0.035, 0.035],
        );

        const pointer = { x: 0, y: 0 };
        const handlePointerMove = (e: PointerEvent) => {
          pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
          pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
        };
        window.addEventListener("pointermove", handlePointerMove, {
          passive: true,
        });

        const resizeObserver = new ResizeObserver(([entry]) => {
          const { width, height } = entry.contentRect;
          if (width > 0 && height > 0) {
            frameCamera(width, height);
            renderer.render(scene, camera);
          }
        });
        resizeObserver.observe(container);

        const reducedMotion = window.matchMedia(
          "(prefers-reduced-motion: reduce)",
        );
        const blinkAt = (time: number, interval: number) => {
          const blinkProgress = ((time % interval) - (interval - 0.17)) / 0.17;
          return (
            1 -
            0.88 *
              Math.sin(Math.PI * THREE.MathUtils.clamp(blinkProgress, 0, 1))
          );
        };
        const { damp, smoothstep } = THREE.MathUtils;
        let rafId = 0;
        let lastFrame: number | undefined;
        let elapsed = 0;
        let needsFrame = true;

        const tick = (frame: number) => {
          rafId = requestAnimationFrame(tick);
          const dt =
            lastFrame === undefined
              ? 1 / 60
              : Math.min((frame - lastFrame) / 1000, 0.05);
          lastFrame = frame;
          if (document.hidden) return;

          const animateIdle = !reducedMotion.matches;
          if (animateIdle) elapsed += dt;
          const remaining = waveRemainingRef.current;
          if (!animateIdle && remaining === 0 && !needsFrame) return;
          needsFrame = animateIdle || remaining > 0;
          waveRemainingRef.current = Math.max(0, remaining - dt);
          const waveTime = WAVE_DURATION - remaining;
          const lift =
            smoothstep(waveTime, 0, 0.43) *
            (1 - smoothstep(waveTime, 1.71, WAVE_DURATION));
          const swing =
            Math.sin((waveTime - 0.42) * Math.PI * 4.5) *
            smoothstep(waveTime, 0.28, 0.54) *
            (1 - smoothstep(waveTime, 1.53, 1.79));

          rootGroup.position.y = -0.39 + Math.sin(elapsed * 1.9) * 0.016;
          rootGroup.rotation.y = damp(
            rootGroup.rotation.y,
            animateIdle ? pointer.x * 0.2 : 0,
            5,
            dt,
          );
          headGroup.rotation.y = damp(
            headGroup.rotation.y,
            animateIdle ? pointer.x * 0.26 : 0,
            6,
            dt,
          );
          headGroup.rotation.x = damp(
            headGroup.rotation.x,
            (animateIdle ? -pointer.y * 0.12 : 0) + lift * 0.08,
            7,
            dt,
          );
          headGroup.rotation.z = -0.08 * lift;
          for (const eye of artistEyes) eye.scale.y = blinkAt(elapsed, 4.3);

          catGroup.scale.y = 1.18 + Math.sin(elapsed * 2.1 + 0.8) * 0.015;
          catHeadGroup.rotation.y = damp(
            catHeadGroup.rotation.y,
            animateIdle ? pointer.x * 0.33 : 0,
            5,
            dt,
          );
          catHeadGroup.rotation.x = damp(
            catHeadGroup.rotation.x,
            animateIdle ? -pointer.y * 0.14 : 0,
            5,
            dt,
          );
          catHeadGroup.rotation.z =
            Math.sin(elapsed * 1.2) * 0.055 + lift * 0.1;
          for (const eye of catEyes) eye.scale.y = blinkAt(elapsed + 1.4, 3.7);
          catTailGroup.rotation.y = Math.sin(elapsed * 1.7) * 0.35;
          catTailGroup.rotation.z = Math.sin(elapsed * 2.4) * 0.13;

          const idleArmAngle = 0.045 + Math.sin(elapsed * 1.5) * 0.02;
          leftArmGroup.rotation.z = -idleArmAngle;
          rightShoulderGroup.rotation.z = idleArmAngle + lift * 1.25;
          rightForearmGroup.rotation.z = lift * 1.49 + swing * 0.22;
          wristGroup.rotation.z = lift * 0.27 + swing * 0.32;
          wristGroup.rotation.y = lift * -0.13;
          fingerPivots.forEach((pivot, index) => {
            pivot.rotation.z = (index - 1.5) * (0.09 + lift * 0.1);
            pivot.rotation.x = -0.21 * (1 - lift);
          });

          renderer.render(scene, camera);
        };

        rafId = requestAnimationFrame(tick);

        return () => {
          cancelAnimationFrame(rafId);
          window.removeEventListener("pointermove", handlePointerMove);
          resizeObserver.disconnect();
          const geometries = new Set<THREE.BufferGeometry>();
          const materials = new Set<THREE.Material>();
          scene.traverse((object) => {
            if (!(object instanceof THREE.Mesh)) return;
            geometries.add(object.geometry);
            for (const material of [object.material].flat())
              materials.add(material);
          });
          for (const geometry of geometries) geometry.dispose();
          for (const material of materials) material.dispose();
          renderer.dispose();
          renderer.forceContextLoss();
          if (renderer.domElement.parentNode === container) {
            container.removeChild(renderer.domElement);
          }
        };
      } catch {
        setWebglFailed(true);
        return undefined;
      }
    };

    let dispose: (() => void) | undefined;
    const setup = () => {
      dispose = createStage();
    };
    const canScheduleIdle = typeof window.requestIdleCallback === "function";
    const job = canScheduleIdle
      ? window.requestIdleCallback(setup, { timeout: 600 })
      : window.setTimeout(setup, 100);
    return () => {
      if (canScheduleIdle) window.cancelIdleCallback(job);
      else window.clearTimeout(job);
      dispose?.();
    };
  }, []);

  if (webglFailed) {
    return (
      <button
        type="button"
        onClick={onTriggerWave}
        className="group relative flex h-44 w-56 cursor-pointer flex-col items-center justify-center rounded-3xl border border-slate-700/80 bg-slate-900/75 px-5 text-center backdrop-blur-md transition hover:border-amber-300/50 sm:h-52 sm:w-64"
      >
        <span className="text-4xl transition-transform duration-300 group-hover:scale-110">
          👋
        </span>
        <span className="mt-2.5 text-xs font-medium text-slate-200">
          Nhấp để Van Gogh vẫy tay cùng chú mèo
        </span>
      </button>
    );
  }

  return (
    <div className="relative flex flex-col items-center">
      <div
        ref={containerRef}
        onClick={onTriggerWave}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onTriggerWave();
          }
        }}
        aria-label="Nhân vật 3D Van Gogh và mèo đen Signora - nhấp để vẫy tay chào"
        className="landing-stage cursor-pointer select-none rounded-xl focus-visible:outline-2 focus-visible:outline-amber-300"
      />
      <span className="pointer-events-none mt-1 text-[11px] tracking-wide text-slate-300/80">
        Nhấp để Van Gogh vẫy tay cùng chú mèo
      </span>
    </div>
  );
};

interface ModeCardProps {
  mode: ModeItem;
  index: number;
  onSelect: (mode: ModeItem) => void;
}

const ModeCard: React.FC<ModeCardProps> = ({ mode, index, onSelect }) => {
  const reducedMotion = useReducedMotion();
  const isPresent = useIsPresent();
  const slideDistance = reducedMotion ? 0 : window.innerHeight + 24;
  const cardRef = useRef<HTMLDivElement | null>(null);
  const mouseX = useMotionValue(0.5);
  const mouseY = useMotionValue(0.5);

  const smoothX = useSpring(mouseX, { stiffness: 260, damping: 28 });
  const smoothY = useSpring(mouseY, { stiffness: 260, damping: 28 });

  const spotX = useTransform(smoothX, [0, 1], ["0%", "100%"]);
  const spotY = useTransform(smoothY, [0, 1], ["0%", "100%"]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    mouseX.set((e.clientX - rect.left) / rect.width);
    mouseY.set((e.clientY - rect.top) / rect.height);
  };

  const handleMouseLeave = () => {
    mouseX.set(0.5);
    mouseY.set(0.5);
  };

  return (
    <motion.div
      ref={cardRef}
      initial={reducedMotion ? false : { y: slideDistance }}
      animate={{ y: 0 }}
      exit={{
        y: slideDistance,
        transition: { duration: reducedMotion ? 0 : 0.3, ease: [0.4, 0, 1, 1] },
      }}
      inert={!isPresent}
      aria-hidden={isPresent ? undefined : true}
      transition={{
        duration: reducedMotion ? 0 : 0.38,
        delay: reducedMotion ? 0 : index * 0.035,
        ease: [0.22, 1, 0.36, 1],
      }}
      whileHover={{ y: -5 }}
      whileTap={{ scale: 0.99 }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={() => onSelect(mode)}
      className="group relative cursor-pointer overflow-hidden rounded-3xl border border-slate-700/80 bg-slate-900/90 p-5 transition-colors duration-300 hover:border-amber-300/45 hover:bg-slate-900 lg:p-8"
    >
      {/* Subtle cursor-following glow */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-px opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={{
          background: useTransform(
            [spotX, spotY],
            ([x, y]) =>
              `radial-gradient(360px circle at ${x} ${y}, ${mode.accentHex}24, transparent 70%)`,
          ),
        }}
      />

      {/* Top accent line */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-amber-200/35 to-transparent opacity-60 transition-opacity duration-300 group-hover:opacity-100"
      />

      <div className="relative z-10 flex h-full flex-col justify-between gap-6">
        <div>
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-slate-700/90 bg-slate-950/65 px-3 py-1 text-[11px] font-medium tracking-wider text-slate-300 uppercase">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: mode.accentHex }}
              />
              {mode.tag}
            </span>

            {/* Animated kinetic hand mark */}
            {mode.id === "dynamic" ? (
              <motion.svg
                width="28"
                height="28"
                viewBox="0 0 28 28"
                fill="none"
                className="text-amber-300"
                animate={{ x: [0, 3, 0] }}
                transition={{
                  duration: 2.2,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
              >
                <path
                  d="M6 16C9.5 11.5 13 11.5 15.5 15.5C18 19.5 21.5 19.5 24 14.5"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
                <circle cx="22.5" cy="12" r="2" fill="currentColor" />
              </motion.svg>
            ) : (
              <motion.svg
                width="28"
                height="28"
                viewBox="0 0 28 28"
                fill="none"
                className="text-sky-300"
                animate={{ scale: [1, 1.06, 1] }}
                transition={{
                  duration: 2.8,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
              >
                <rect
                  x="7"
                  y="7"
                  width="14"
                  height="14"
                  rx="4"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
                <circle cx="14" cy="14" r="2.5" fill="currentColor" />
              </motion.svg>
            )}
          </div>

          <h2 className="mt-5 text-2xl font-semibold tracking-tight text-slate-50 transition-colors group-hover:text-amber-200 sm:text-3xl">
            {mode.title}
          </h2>

          <p className="mt-3 text-sm leading-relaxed text-slate-300/90 sm:text-[15px]">
            {mode.description}
          </p>
        </div>

        <div className="flex items-center justify-between pt-2">
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-100 transition-colors group-hover:text-amber-200">
            <span>{mode.cta}</span>
            <span className="inline-block transition-transform duration-200 group-hover:translate-x-1.5">
              →
            </span>
          </span>
          <span className="text-xs text-slate-400 transition-colors group-hover:text-slate-200"></span>
        </div>
      </div>
    </motion.div>
  );
};

export default function LandingPage() {
  const [params, setParams] = useSearchParams();
  const phase: ViewPhase =
    params.get("view") === "explore" ? "explore" : "intro";
  const [waveSignal, setWaveSignal] = useState<number>(0);
  const navigate = useNavigate();

  const handleStart = () => {
    setParams({ view: "explore" });
    setWaveSignal((prev) => prev + 1);
  };
  const wordmarkTransition = {
    layout: { duration: 0.42, ease: [0.22, 1, 0.36, 1] },
  } as const;

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative flex min-h-svh w-full flex-col overflow-clip bg-[#060a17] text-slate-100 selection:bg-amber-300/25 selection:text-amber-100">
        <StarryNightBackdrop />

        {/* Top utility header */}
        <header className="relative z-20 mx-auto grid w-full max-w-6xl grid-cols-[1fr_auto_1fr] items-center gap-y-2 px-5 pt-5 pb-2 sm:px-8">
          <Link
            to={phase === "explore" ? "/trai-nghiem" : "/"}
            replace={phase === "explore"}
            className="inline-flex min-w-[7.5rem] justify-self-start items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-700/80 bg-slate-900/75 px-3.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-amber-300/45 hover:text-amber-200"
          >
            <span aria-hidden="true">←</span>
            <span>{phase === "explore" ? "Trang chủ" : "Trang vào"}</span>
          </Link>

          {/* Fixed header position across both views */}
          <div className="flex justify-center">
            {phase === "explore" ? (
              <motion.span
                layoutId="signora-wordmark"
                transition={wordmarkTransition}
                className="font-bold leading-none tracking-[0.26em] text-slate-100 uppercase select-none"
                style={{ fontSize: "clamp(1.1rem, 2.2vw, 1.55rem)" }}
              >
                SIGNORA
              </motion.span>
            ) : (
              <div className="h-7" aria-hidden="true" />
            )}
          </div>

          <div
            className={`flex items-center justify-end gap-2 ${phase === "explore" ? "max-md:col-span-3 max-md:justify-center" : ""}`}
          >
            <span className="rounded-full border border-slate-800/90 bg-slate-950/60 px-3 py-1 text-[11px] tracking-wider whitespace-nowrap text-slate-400 uppercase">
              {phase === "intro" ? "Đêm Đầy Sao" : "Chế độ học"}
            </span>
            {phase === "explore" && (
              <Link
                to="/game"
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-300/45 bg-amber-200/10 px-3 py-1.5 text-xs font-semibold text-amber-100 transition-colors hover:border-amber-200 hover:bg-amber-200/20 focus-visible:outline-2 focus-visible:outline-amber-200"
              >
                <span aria-hidden="true">✦</span> Trò chơi
              </Link>
            )}
            {phase === "explore" && (
              <Link
                to="/on-tap"
                className="inline-flex items-center whitespace-nowrap rounded-full border border-sky-300/45 bg-sky-300/10 px-3 py-1.5 text-xs font-semibold text-sky-100 transition-colors hover:border-sky-200 hover:bg-sky-300/20 focus-visible:outline-2 focus-visible:outline-sky-200"
              >
                Ôn tập
              </Link>
            )}
          </div>
        </header>

        {/* Main dynamic canvas */}
        <main className="landing-main relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center px-4 sm:px-8">
          {phase === "intro" && (
            <motion.section
              key="intro-view"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="flex w-full flex-col items-center text-center"
            >
              {/* Full-width responsive SIGNORA wordmark without horizontal overflow */}
              <motion.h1
                layoutId="signora-wordmark"
                transition={wordmarkTransition}
                className="w-fit max-w-full font-bold leading-none tracking-[0.14em] text-slate-100 uppercase select-none"
                style={{
                  fontSize: "clamp(2rem, min(10vw, 14svh), 8rem)",
                }}
              >
                SIGNORA
              </motion.h1>

              {/* Motto underneath */}
              <motion.p
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.52,
                  delay: 0.1,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="mt-3 max-w-xl text-sm leading-relaxed font-normal text-slate-300/90 sm:mt-4 sm:text-base md:text-lg"
              >
                Để mỗi ký hiệu nở hoa, để mỗi đôi tay kể nên câu chuyện riêng.
              </motion.p>

              {/* Artistic Start CTA */}
              <div className="mt-5 sm:mt-6">
                <ArtisticStartButton onClick={handleStart} />
              </div>
            </motion.section>
          )}

          <motion.div
            layout="position"
            layoutDependency={phase}
            transition={{
              layout: { duration: 0.38, ease: [0.22, 1, 0.36, 1] },
            }}
          >
            <Character3DStage
              waveSignal={waveSignal}
              onTriggerWave={() => setWaveSignal((value) => value + 1)}
            />
          </motion.div>

          <AnimatePresence mode="popLayout">
            {phase === "explore" && (
              <motion.section key="mode-cards" className="w-full">
                {/* Two mode cards gliding up cleanly */}
                <div className="grid w-full max-w-5xl grid-cols-1 mx-auto gap-4 sm:grid-cols-2 md:gap-6">
                  {LEARNING_MODES.map((mode, idx) => (
                    <ModeCard
                      key={mode.id}
                      mode={mode}
                      index={idx}
                      onSelect={(selected) => navigate(`/hoc/${selected.id}`)}
                    />
                  ))}
                </div>
              </motion.section>
            )}
          </AnimatePresence>
        </main>
      </div>
    </MotionConfig>
  );
}
