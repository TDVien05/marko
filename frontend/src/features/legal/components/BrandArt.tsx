import { useId } from "react"
import { cn } from "@/lib/utils"
import { WRAP } from "./PublicLayout"

/** Ba vòng tròn nối nhau, vẽ theo ảnh tham chiếu. Trang trí thuần túy. */
export function Rings({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "")
  return (
    <svg aria-hidden viewBox="20 92 560 392" className={cn("pointer-events-none", className)}>
      <defs>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3FA9D6" />
          <stop offset="1" stopColor="#0C78BD" />
        </linearGradient>
        <linearGradient id={`${id}l`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6FD3EA" />
          <stop offset="1" stopColor="#0B6FB8" />
        </linearGradient>
        <clipPath id={`${id}c`}>
          <rect x="138" y="250" width="50" height="80" />
        </clipPath>
      </defs>
      <circle cx="453" cy="356" r="100" fill="none" stroke="#A6E3EE" strokeOpacity=".75" strokeWidth="38" />
      <circle cx="105" cy="273" r="64" fill="none" stroke={`url(#${id}s)`} strokeWidth="24" />
      <circle cx="217" cy="218" r="100" fill="none" stroke={`url(#${id}l)`} strokeWidth="36" />
      {/* Vẽ lại vòng nhỏ ở chỗ giao phía dưới để hai vòng trông như móc vào nhau. */}
      <circle cx="105" cy="273" r="64" fill="none" stroke={`url(#${id}s)`} strokeWidth="24" clipPath={`url(#${id}c)`} />
    </svg>
  )
}

/** Hình nền trang trí của hero: vòng tròn mờ, lưới chấm và các vòng nối nhau. */
export function HeroArt() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div
        className="absolute left-[45%] top-[calc(100%-230px)] aspect-square w-[90vw] rounded-full sm:top-[calc(100%-300px)] lg:top-[28%] lg:left-[60%] lg:w-[52vw]"
        style={{ background: "linear-gradient(160deg,rgb(79 178 217/.55),rgb(11 116 189/.65))" }}
      />
      <div className={`${WRAP} relative h-full`}>
        <div className="brand-dots absolute bottom-6 left-4 h-24 w-24 sm:left-6 lg:bottom-10 lg:left-12 lg:h-32 lg:w-40" />
      </div>
      <Rings className="absolute -right-10 bottom-4 w-[min(78%,18rem)] sm:right-0 sm:w-[26rem] lg:right-[4.5%] lg:bottom-[8%] lg:w-[46%] lg:max-w-[820px] motion-safe:animate-[brand-float_9s_ease-in-out_infinite]" />
    </div>
  )
}
