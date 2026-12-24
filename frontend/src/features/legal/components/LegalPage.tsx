import type { ReactNode } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { PublicLayout, WRAP } from "./PublicLayout"

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8 space-y-3 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
      <h2 className="font-heading text-lg font-bold tracking-tight">{title}</h2>
      {children}
    </section>
  )
}

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <PublicLayout>
      <title>{`${title} | Marko`}</title>
      <div className="brand-band pt-28 pb-12">
        <div className={WRAP}>
          <div className="mx-auto max-w-[68ch]">
            <h1 className="font-heading text-3xl font-extrabold tracking-tight text-white sm:text-4xl">{title}</h1>
            <p className="mt-2 text-sm text-white">Cập nhật lần cuối: {updated}</p>
          </div>
        </div>
      </div>
      <div className="bg-brand-mist">
        <div className={`${WRAP} py-10`}>
          <Card className="mx-auto max-w-[68ch] py-0">
            <CardContent className="px-5 pt-1 pb-8 leading-7 sm:px-8">
              <article>{children}</article>
            </CardContent>
          </Card>
        </div>
      </div>
    </PublicLayout>
  )
}
