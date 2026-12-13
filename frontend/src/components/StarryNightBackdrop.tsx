import StarryNightHorizon from "./StarryNightHorizon";

const mainSwirls = [
  {
    id: "left-swirl",
    x: 10,
    y: 25,
    size: "clamp(9rem, 18vw, 19rem)",
    enterDelay: "0.06s",
    orbitDuration: 48,
    driftDuration: 9.2,
    tilt: -22,
    color: "#7dd3fc",
    accent: "#fde68a",
    opacity: 0.72,
    direction: "reverse",
  },
  {
    id: "center-left-swirl",
    x: 24,
    y: 12,
    size: "clamp(6rem, 11vw, 12rem)",
    enterDelay: "0.16s",
    orbitDuration: 54,
    driftDuration: 10,
    tilt: -28,
    color: "#60a5fa",
    accent: "#93c5fd",
    opacity: 0.56,
    direction: "normal",
  },
  {
    id: "right-mid-swirl",
    x: 82,
    y: 39,
    size: "clamp(8rem, 13vw, 13.5rem)",
    enterDelay: "0.36s",
    orbitDuration: 72,
    driftDuration: 8.8,
    tilt: -24,
    color: "#7dd3fc",
    accent: "#7dd3fc",
    opacity: 0.22,
    direction: "normal",
  },
] as const;

const haloStars = [
  {
    id: "halo-left-top",
    x: 16,
    y: 11,
    size: "clamp(4.2rem, 6.5vw, 6.5rem)",
    delay: "0.18s",
    pulseDuration: 7.5,
    coreColor: "#fbbf24",
    ringColor: "#fde68a",
    outerColor: "#7dd3fc",
  },
  {
    id: "halo-left-mid",
    x: 24,
    y: 23,
    size: "clamp(4.8rem, 7.5vw, 7.5rem)",
    delay: "0.32s",
    pulseDuration: 8.8,
    coreColor: "#f59e0b",
    ringColor: "#fef08a",
    outerColor: "#60a5fa",
  },
  {
    id: "halo-right-high",
    x: 74,
    y: 9,
    size: "clamp(3.8rem, 5.8vw, 5.8rem)",
    delay: "0.42s",
    pulseDuration: 7,
    coreColor: "#fbbf24",
    ringColor: "#fde68a",
    outerColor: "#93c5fd",
  },
] as const;

const paintedArcs = Array.from({ length: 7 }, (_, index) => {
  const offset = (index - 3) * 5.8;
  const path = Array.from({ length: 85 }, (_, step) => {
    const progress = step / 84;
    const angle = 0.25 + progress * Math.PI * 4.1;
    const radius = 8 + offset * (0.2 + progress * 0.8) + 132 * progress ** 1.15;
    const x = Math.cos(angle) * radius + progress * 12;
    const y = Math.sin(angle) * radius * (0.9 + 0.1 * Math.sin(angle * 0.5));
    return `${step === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(" ");
  return { path, offset };
});

const stars = Array.from({ length: 76 }, (_, index) => ({
  id: index,
  x: `${((index * 173.3) % 1000) / 10}%`,
  y: `${((index * 293.7) % 1000) * 0.082}%`,
  radius: index % 12 === 0 ? 2.3 : index % 3 === 0 ? 1.45 : 0.85,
  color: index % 4 === 0 ? "#fef08a" : "#dbeafe",
}));

export default function StarryNightBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="starry-sky pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      {/* Dải gió sơn dầu uốn lượn nhẹ phía trên */}
      <svg
        viewBox="0 0 1440 410"
        preserveAspectRatio="xMidYMin slice"
        className="starry-wind absolute inset-x-0 top-0 h-[42svh] w-full"
        fill="none"
        strokeLinecap="round"
      >
        <path
          d="M-40 96 C190 245 320 92 490 88 S690 185 880 144 S1120 132 1480 66"
          stroke="#3b82f6"
          strokeWidth="36"
          opacity="0.04"
        />
        <path
          d="M-40 90 C190 239 320 86 490 82 S690 179 880 138 S1120 126 1480 60"
          stroke="#93c5fd"
          strokeWidth="1.6"
          opacity="0.12"
          strokeDasharray="12 7 22 8 6 10"
        />
        <path
          d="M-40 105 C190 254 320 101 490 97 S690 194 880 153 S1120 141 1480 75"
          stroke="#fde68a"
          strokeWidth="1.3"
          opacity="0.09"
          strokeDasharray="8 9 18 8"
        />
      </svg>

      {/* Cụm xoáy sóng đôi gọn mắt giống dải mây xoáy trong tranh */}
      {mainSwirls.map((swirl) => (
        <div
          key={swirl.id}
          className="starry-swirl-wrap absolute aspect-square"
          style={{
            left: `${swirl.x}%`,
            top: `${swirl.y}%`,
            width: swirl.size,
            opacity: swirl.opacity,
            ["--swirl-tilt" as string]: `${swirl.tilt}deg`,
            ["--swirl-enter-delay" as string]: swirl.enterDelay,
            color: swirl.color,
          }}
        >
          <div
            className="starry-swirl-drift h-full w-full"
            style={{
              animationDelay: swirl.enterDelay,
              animationDuration: `${swirl.driftDuration}s`,
            }}
          >
            <svg
              viewBox="-180 -180 360 360"
              className="starry-swirl h-full w-full"
              style={{
                animationDuration: `${swirl.orbitDuration}s`,
                animationDirection: swirl.direction,
              }}
              fill="none"
              strokeLinecap="round"
            >
              <path
                d={paintedArcs[3].path}
                stroke={swirl.accent}
                strokeWidth="28"
                opacity="0.065"
              />
              {paintedArcs.map(({ path, offset }, index) => (
                <path
                  key={offset}
                  d={path}
                  stroke={index % 4 === 0 ? swirl.accent : swirl.color}
                  strokeWidth={index % 3 === 0 ? 2.3 : 1.2}
                  opacity={index % 3 === 0 ? 0.56 : 0.28}
                  pathLength="100"
                  strokeDasharray={
                    index % 2
                      ? "3.5 1.2 5.5 1.5 2.5 1.2"
                      : "6 1.2 2.5 1.2 4.5 1.5"
                  }
                  strokeDashoffset={offset}
                />
              ))}
            </svg>
          </div>
        </div>
      ))}

      {/* Các ngôi sao tỏa quầng sáng tròn kiểu sơn dầu */}
      {haloStars.map((halo) => (
        <div
          key={halo.id}
          className="starry-halo-wrap starry-halo-enter absolute aspect-square -translate-x-1/2 -translate-y-1/2"
          style={{
            left: `${halo.x}%`,
            top: `${halo.y}%`,
            width: halo.size,
            ["--halo-delay" as string]: halo.delay,
          }}
        >
          <svg
            viewBox="-60 -60 120 120"
            className="starry-halo-pulse h-full w-full"
            style={{
              animationDelay: halo.delay,
              animationDuration: `${halo.pulseDuration}s`,
            }}
            fill="none"
          >
            <circle
              cx="0"
              cy="0"
              r="44"
              stroke={halo.outerColor}
              strokeWidth="2.2"
              opacity="0.22"
              strokeDasharray="10 6 14 7"
            />
            <circle
              cx="0"
              cy="0"
              r="30"
              stroke={halo.ringColor}
              strokeWidth="2.6"
              opacity="0.34"
              strokeDasharray="8 5 11 5"
            />
            <circle cx="0" cy="0" r="17" fill={halo.ringColor} opacity="0.22" />
            <circle
              cx="0"
              cy="0"
              r="7.5"
              fill={halo.coreColor}
              opacity="0.88"
            />
          </svg>
        </div>
      ))}

      {/* Sao nền li ti */}
      <svg className="absolute inset-0 h-full w-full">
        {stars.map((star) => (
          <g
            key={star.id}
            className={star.radius > 2 ? "starry-twinkle" : undefined}
            style={{ animationDelay: `${(star.id % 7) * -0.8}s` }}
          >
            {star.radius > 2 && (
              <circle
                cx={star.x}
                cy={star.y}
                r="6"
                fill={star.color}
                opacity="0.14"
              />
            )}
            <circle
              cx={star.x}
              cy={star.y}
              r={star.radius}
              fill={star.color}
              opacity={star.radius > 2 ? 0.9 : 0.5}
            />
          </g>
        ))}
      </svg>

      {/* Vầng trăng khuyết vàng rực có quầng sáng đồng tâm */}
      <div className="starry-moon starry-moon-enter absolute left-[86%] top-[14%] grid size-28 -translate-x-1/2 -translate-y-1/2 place-items-center">
        <svg
          viewBox="-45 -45 90 90"
          className="starry-moon-halo size-24 sm:size-28"
          fill="none"
        >
          <circle
            cx="0"
            cy="0"
            r="36"
            stroke="#fde68a"
            strokeWidth="2"
            opacity="0.24"
            strokeDasharray="12 6 16 7"
          />
          <circle
            cx="0"
            cy="0"
            r="25"
            stroke="#fbbf24"
            strokeWidth="2.4"
            opacity="0.35"
            strokeDasharray="9 5 13 6"
          />
          <g transform="translate(-18, -18) scale(0.9)">
            <path
              d="M26 3A17 17 0 1 0 36 24 15 15 0 0 1 26 3Z"
              fill="#fbbf24"
            />
          </g>
        </svg>
      </div>

      <StarryNightHorizon />
    </div>
  );
}
