import type { ReactNode } from "react"
import { PublicLayout } from "./PublicLayout"

export const CONTACT_EMAIL = "vientruongdoan@gmail.com"

export function ContactLink() {
  return <a href={`mailto:${CONTACT_EMAIL}`} className="break-all underline underline-offset-4">{CONTACT_EMAIL}</a>
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8 space-y-3 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  )
}

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <PublicLayout>
      <title>{`${title} | Marko`}</title>
      <article className="max-w-[68ch] leading-7">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Cập nhật lần cuối: {updated}</p>
        {children}
      </article>
    </PublicLayout>
  )
}
