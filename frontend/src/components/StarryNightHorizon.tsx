import { motion, useReducedMotion } from "framer-motion";

/**
 * Starry Night village hills, glowing cottage windows, and swaying cypress trees
 */
export default function StarryNightHorizon() {
  const reducedMotion = useReducedMotion();
  const cypressTrees = [
    { x: 46, scale: 1.12, delay: 0 },
    { x: 98, scale: 0.78, delay: 0.25 },
    { x: 146, scale: 0.94, delay: 0.45 },
    { x: 204, scale: 0.62, delay: 0.15 },
    { x: 1218, scale: 0.68, delay: 0.3 },
    { x: 1274, scale: 0.88, delay: 0.1 },
    { x: 1334, scale: 1.04, delay: 0.4 },
    { x: 1392, scale: 0.76, delay: 0.55 },
  ];

  const foliageClusters = [
    { cx: 185, cy: 794, rx: 34, ry: 16, tone: "#142b52" },
    { cx: 232, cy: 802, rx: 28, ry: 13, tone: "#0f2142" },
    { cx: 410, cy: 796, rx: 38, ry: 15, tone: "#152d57" },
    { cx: 462, cy: 805, rx: 30, ry: 12, tone: "#0d1d3b" },
    { cx: 955, cy: 795, rx: 36, ry: 15, tone: "#142b52" },
    { cx: 1005, cy: 804, rx: 28, ry: 12, tone: "#0f2142" },
    { cx: 1245, cy: 800, rx: 34, ry: 14, tone: "#13284e" },
  ];

  const cottages = [
    { x: 248, y: 766, w: 46, h: 30, roofW: 56, windows: 2 },
    { x: 304, y: 774, w: 34, h: 24, roofW: 42, windows: 1 },
    { x: 346, y: 762, w: 42, h: 32, roofW: 52, windows: 2, steeple: true },
    { x: 488, y: 772, w: 38, h: 25, roofW: 48, windows: 1 },
    { x: 998, y: 770, w: 40, h: 26, roofW: 50, windows: 2 },
    { x: 1048, y: 760, w: 46, h: 33, roofW: 56, windows: 2, steeple: true },
    { x: 1104, y: 773, w: 36, h: 24, roofW: 44, windows: 1 },
    { x: 1150, y: 778, w: 34, h: 22, roofW: 42, windows: 1 },
  ];

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden select-none">
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMax slice"
        className="h-44 w-full sm:h-52 md:h-60"
      >
        <defs>
          <linearGradient id="farHillGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#162b5c" />
            <stop offset="100%" stopColor="#0a132b" />
          </linearGradient>
          <linearGradient id="nearHillGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#0e1b3d" />
            <stop offset="100%" stopColor="#050914" />
          </linearGradient>
          <linearGradient id="cypressGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#112447" />
            <stop offset="100%" stopColor="#050912" />
          </linearGradient>
        </defs>

        {/* Rolling Starry Night hills */}
        <path
          d="M0 785 Q360 725 740 772 T1440 748 L1440 900 L0 900 Z"
          fill="url(#farHillGrad)"
        />
        <path
          d="M0 812 Q420 778 860 818 T1440 792 L1440 900 L0 900 Z"
          fill="url(#nearHillGrad)"
        />

        {/* Bushes and rounded tree clusters along the village slopes */}
        {foliageClusters.map((bush, idx) => (
          <ellipse
            key={idx}
            cx={bush.cx}
            cy={bush.cy}
            rx={bush.rx}
            ry={bush.ry}
            fill={bush.tone}
          />
        ))}

        {/* Small village houses with warm golden windows */}
        {cottages.map((house, idx) => (
          <g key={idx}>
            {house.steeple && (
              <polygon
                points={`${house.x + house.w / 2 - 6},${house.y - 14} ${
                  house.x + house.w / 2
                },${house.y - 44} ${house.x + house.w / 2 + 6},${house.y - 14}`}
                fill="#1b3161"
              />
            )}
            <rect
              x={house.x}
              y={house.y}
              width={house.w}
              height={house.h}
              rx="2"
              fill="#101d3b"
              stroke="#274175"
              strokeWidth="1"
            />
            <polygon
              points={`${house.x - (house.roofW - house.w) / 2},${house.y} ${
                house.x + house.w / 2
              },${house.y - 14} ${house.x + house.w + (house.roofW - house.w) / 2},${
                house.y
              }`}
              fill="#182c57"
            />
            <rect
              x={house.x + 8}
              y={house.y + 8}
              width="7"
              height="8"
              rx="1"
              fill="#fbbf24"
              opacity="0.9"
            />
            {house.windows >= 2 && house.w >= 38 && (
              <rect
                x={house.x + house.w - 15}
                y={house.y + 8}
                width="7"
                height="8"
                rx="1"
                fill="#fde68a"
                opacity="0.78"
              />
            )}
          </g>
        ))}

        {/* Swaying Starry Night cypress trees */}
        {cypressTrees.map((tree, idx) => (
          <motion.g
            key={idx}
            style={{
              transformOrigin: `${tree.x}px 830px`,
            }}
            animate={reducedMotion ? undefined : { rotate: [-1.6, 1.8, -1.6] }}
            transition={{
              duration: 5.2 + idx * 0.5,
              delay: tree.delay,
              repeat: Infinity,
              ease: "easeInOut",
            }}
          >
            <path
              d={`M${tree.x} 832 C${tree.x - 18 * tree.scale} 775, ${
                tree.x - 12 * tree.scale
              } 675, ${tree.x + 4 * tree.scale} 615 C${
                tree.x + 16 * tree.scale
              } 675, ${tree.x + 22 * tree.scale} 775, ${tree.x + 8 * tree.scale} 832 Z`}
              fill="url(#cypressGrad)"
            />
          </motion.g>
        ))}
      </svg>
    </div>
  );
}
