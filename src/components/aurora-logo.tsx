export function AuroraLogo({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const dim = size === "sm" ? "h-7 w-7" : size === "lg" ? "h-10 w-10" : "h-8 w-8";
  const textSize = size === "sm" ? "text-base" : size === "lg" ? "text-2xl" : "text-lg";

  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <span
        className={`${dim} inline-flex items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 via-emerald-400 to-indigo-600 p-[1.5px] shadow-md shadow-indigo-500/20`}
      >
        <span className="flex h-full w-full items-center justify-center rounded-[10px] bg-slate-950/90">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            className="h-4 w-4"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="auroraMarkGrad" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
                <stop stopColor="#22d3ee" />
                <stop offset="0.5" stopColor="#34d399" />
                <stop offset="1" stopColor="#a78bfa" />
              </linearGradient>
            </defs>
            <path
              d="M4 17.5L10.5 6.5L14.5 13L17.5 8.5L20.5 17.5"
              stroke="url(#auroraMarkGrad)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </span>
      <span className={`${textSize} font-bold tracking-tight text-slate-900 dark:text-white`}>
        Aurora<span className="aurora-gradient-text">Pay</span>
      </span>
    </span>
  );
}
