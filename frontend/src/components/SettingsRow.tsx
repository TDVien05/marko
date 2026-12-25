import type { ReactNode } from "react"

/** Một mục cài đặt: tên và giải thích bên trái, phần thao tác bên phải. */
export function SettingsRow({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid gap-4 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] md:gap-10">
      <div>
        <h2 id={id} className="text-lg font-medium">{title}</h2>
        {description && <p className="mt-1 max-w-[44ch] text-sm leading-6 text-muted-foreground">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  )
}
