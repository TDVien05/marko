import { Children, isValidElement, type ReactNode } from "react"
import { Link } from "react-router-dom"
import { PublicLayout, WRAP } from "./PublicLayout"

// Tiêu đề mục bắt đầu bằng "1.", "2." ...: lấy số làm id để mục lục trỏ tới.
const sectionId = (t: string) => "muc-" + t.split(".")[0]

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section id={sectionId(title)} tabIndex={-1} className="mt-10 scroll-mt-8 space-y-3 outline-none [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
      <h2 className="text-xl font-medium">{title}</h2>
      {children}
    </section>
  )
}

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  const titles = Children.toArray(children).flatMap((c) => (isValidElement<{ title: string }>(c) && c.type === Section ? [c.props.title] : []))
  return (
    <PublicLayout>
      <title>{`${title} | Marko`}</title>
      <div className={`${WRAP} pt-12 pb-24 lg:pt-20`}>
        <div className="lg:grid lg:grid-cols-[15rem_minmax(0,68ch)] lg:justify-center lg:gap-16">
          <nav aria-label="Mục lục" className="hidden lg:block">
            <ul className="sticky top-8 mt-[5.5rem] space-y-1">
              {titles.map((t) => (
                <li key={t}>
                  <Link to={`#${sectionId(t)}`} className="flex min-h-8 items-center text-sm text-muted-foreground hover:text-foreground">{t}</Link>
                </li>
              ))}
            </ul>
          </nav>
          <article className="leading-7">
            <h1 className="text-3xl leading-tight font-medium tracking-[-0.01em] sm:text-[2.5rem]">{title}</h1>
            <p className="mt-3 text-sm text-muted-foreground">Cập nhật lần cuối: {updated}</p>
            {children}
          </article>
        </div>
      </div>
    </PublicLayout>
  )
}
