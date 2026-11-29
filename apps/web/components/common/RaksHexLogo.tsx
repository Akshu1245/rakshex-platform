interface LogoProps {
  className?: string;
  size?: number;
  showText?: boolean;
}

function LogoMark({ size, className }: { size: number; className: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/logo-icon.png"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      className={`rounded-[22%] ${className}`}
    />
  );
}

export function RaksHexLogo({ className = "h-8 w-8", size = 32, showText = true }: LogoProps) {
  return (
    <div className="flex select-none items-center gap-2.5">
      <LogoMark size={size} className={`shrink-0 ${className}`} />
      {showText && (
        <span className="flex items-center text-xl font-extrabold tracking-[-0.035em] text-white">
          Raks<span className="text-[#F5B638]">Hex</span>
        </span>
      )}
    </div>
  );
}

export function RaksHexIcon({
  size = 24,
  className = "h-6 w-6",
}: {
  size?: number;
  className?: string;
}) {
  return <LogoMark size={size} className={className} />;
}
