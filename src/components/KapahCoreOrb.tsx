import React from 'react';

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking';

interface KapahCoreOrbProps {
  state?: OrbState;
  size?: 'sm' | 'md' | 'lg';
  onClick?: () => void;
  label?: string;
}

export const KapahCoreOrb: React.FC<KapahCoreOrbProps> = ({
  state = 'idle',
  size = 'md',
  onClick,
  label,
}) => {
  const dim = size === 'sm' ? 68 : size === 'lg' ? 148 : 104;

  const ringColor =
    state === 'listening'
      ? '#22d3ee'
      : state === 'thinking'
        ? '#60a5fa'
        : state === 'speaking'
          ? '#38bdf8'
          : '#0ea5e9';

  const stateCaption =
    label ||
    (state === 'listening'
      ? 'Escuchando'
      : state === 'thinking'
        ? 'Procesando'
        : state === 'speaking'
          ? 'Hablando'
          : 'En espera');

  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative flex flex-col items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-2xl p-2 cursor-pointer"
      aria-label={`Núcleo visual KAPAH: ${stateCaption}`}
    >
      <div className="relative flex items-center justify-center" style={{ width: dim, height: dim }}>
        <svg
          viewBox="0 0 120 120"
          className="w-full h-full overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="kapahCoreRadial" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={ringColor} stopOpacity="0.85" />
              <stop offset="60%" stopColor="#1d4ed8" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#050912" stopOpacity="0" />
            </radialGradient>
          </defs>

          <circle
            cx="60"
            cy="60"
            r="52"
            fill="url(#kapahCoreRadial)"
            className="animate-kapah-breathe origin-center"
          />

          <g className="animate-kapah-orbit origin-center" style={{ transformOrigin: '60px 60px' }}>
            <circle
              cx="60"
              cy="60"
              r="46"
              fill="none"
              stroke={ringColor}
              strokeOpacity="0.45"
              strokeWidth="1.5"
              strokeDasharray="36 14 12 14"
              strokeLinecap="round"
            />
          </g>

          <g
            className="animate-kapah-orbit-reverse origin-center"
            style={{ transformOrigin: '60px 60px' }}
          >
            <circle
              cx="60"
              cy="60"
              r="34"
              fill="none"
              stroke="#60a5fa"
              strokeOpacity="0.65"
              strokeWidth="2"
              strokeDasharray="24 10"
              strokeLinecap="round"
            />
          </g>

          <circle
            cx="60"
            cy="60"
            r="20"
            fill="#091224"
            stroke={ringColor}
            strokeWidth="2"
          />
          <circle
            cx="60"
            cy="60"
            r={state === 'speaking' ? '10' : state === 'thinking' ? '8' : '7'}
            fill={ringColor}
            className="transition-transform duration-200"
          />
        </svg>
      </div>
      <span className="mt-1.5 text-xs font-medium tracking-wide text-cyan-200/90 group-hover:text-cyan-100">
        {stateCaption}
      </span>
    </button>
  );
};
