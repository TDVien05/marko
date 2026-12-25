import type { ReactNode } from "react"
import { Logo } from "@/app/AppShell"
import { FieldGroup } from "@/components/ui/field"
import { LegalLinks } from "@/features/legal/components/LegalLinks"
import heroScene from "@/assets/home/hero-scene.webp"

export function AuthLayout({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="flex min-w-0 flex-col px-4 py-6 sm:px-8 lg:px-12">
        <div><Logo /></div>
        <main id="main" className="m-auto w-full max-w-sm py-10">
          <h1 className="text-2xl leading-8 font-medium text-balance break-words">{title}</h1>
          {description && <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>}
          <FieldGroup className="mt-6 gap-4">{children}</FieldGroup>
        </main>
        <LegalLinks />
      </div>
      {/* Ảnh thường, không dùng HeroScene (three.js). Ảnh có sẵn nền giấy, trùng bg-background. */}
      <div aria-hidden className="hidden flex-col justify-center gap-8 border-l p-12 lg:flex">
        <img src={heroScene} width={1028} height={978} alt="" loading="lazy" className="mx-auto h-auto w-full max-w-xl" />
        <p className="mx-auto max-w-md text-center text-lg leading-8 text-muted-foreground">Bôi đen một đoạn, góp ý ngay tại đó.</p>
      </div>
    </div>
  )
}
