import type { ReactNode } from "react"
import { Logo } from "@/app/AppShell"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { FieldGroup } from "@/components/ui/field"
import { LegalLinks } from "@/features/legal/components/LegalLinks"

export function AuthLayout({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-10">
      <Logo />
      <main id="main" className="mt-10 w-full max-w-sm">
        <Card>
          <CardHeader>
            {/* CardTitle là div: giữ role heading để trang vẫn có h1 cho trình đọc màn hình. */}
            <CardTitle role="heading" aria-level={1} className="text-2xl leading-tight tracking-tight">{title}</CardTitle>
            {description && <CardDescription>{description}</CardDescription>}
          </CardHeader>
          <CardContent>
            <FieldGroup className="gap-4">{children}</FieldGroup>
          </CardContent>
        </Card>
        <div className="mt-4 flex justify-center"><LegalLinks /></div>
      </main>
    </div>
  )
}
