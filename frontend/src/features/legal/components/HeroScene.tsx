import { useEffect, useRef, useState } from "react"
import fallback from "@/assets/home/hero-scene.webp"
import { useMediaQuery } from "@/hooks/use-media-query"
import { cn } from "@/lib/utils"

/** Cảnh 3D: bút dạ tô một đoạn trong tài liệu rồi comment hiện ra. Không có WebGL thì hiện ảnh tĩnh của chính cảnh đó. */
export function HeroScene({ className }: { className?: string }) {
  const host = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<"loading" | "3d" | "image">("loading")
  const still = useMediaQuery("(prefers-reduced-motion: reduce)")

  useEffect(() => {
    let cancelled = false
    let dispose: (() => void) | undefined
    import("../lib/heroScene").then(async ({ mountHero }) => {
      const stop = await mountHero(host.current!, { still, isCancelled: () => cancelled, onLost: () => setState("image") })
      if (cancelled) return stop()
      dispose = stop
      setState("3d")
    }).catch(() => { if (!cancelled) setState("image") })
    return () => { cancelled = true; dispose?.() }
  }, [still])

  return (
    <div aria-hidden data-art={state} className={cn("pointer-events-none relative", className)}>
      {state === "image" && <img src={fallback} alt="" className="absolute inset-0 size-full object-contain" />}
      <div ref={host} className={cn("absolute inset-0 transition-opacity duration-300", state !== "3d" && "opacity-0")} />
    </div>
  )
}
