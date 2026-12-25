import { useRef, useState, type FormEvent } from "react"
import { Navigate, useSearchParams } from "react-router-dom"
import { MailCheck } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { errorMessage } from "@/lib/api"
import { safeNext } from "@/lib/next"
import { useAuthConfig, useMe, useSendMagicLink } from "../api"
import { AuthLayout } from "../components/AuthLayout"

export function LoginPage() {
  const [params] = useSearchParams()
  const next = safeNext(params.get("next"))
  const me = useMe()
  const config = useAuthConfig()
  const send = useSendMagicLink()
  const [email, setEmail] = useState(params.get("email") ?? "")
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [tried, setTried] = useState(false)
  const emailRef = useRef<HTMLInputElement>(null)
  const missing = tried && !email.trim()

  if (me.data) return <Navigate to={next} replace />

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const value = email.trim()
    if (!value) { setTried(true); emailRef.current?.focus(); return }
    send.mutate({ email: value, next: next === "/" ? undefined : next }, { onSuccess: () => setSentTo(value) })
  }

  if (sentTo) {
    return (
      <AuthLayout title="Kiểm tra email của bạn">
        <Alert role="status">
          <MailCheck aria-hidden />
          <AlertDescription>
            <p>
              Nếu <strong className="break-all">{sentTo}</strong> dùng được, chúng tôi đã gửi một link đăng nhập tới đó. Link hết hạn sau 15 phút và chỉ dùng một lần.
            </p>
          </AlertDescription>
        </Alert>
        <Button variant="outline" className="h-11 w-full" onClick={() => { setSentTo(null); send.reset() }}>Dùng email khác</Button>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="Đăng nhập" description="Đọc và góp ý tài liệu cùng nhóm của bạn">
      {params.get("error") === "google" && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>Không đăng nhập được bằng Google. Hãy thử lại hoặc dùng email.</AlertDescription>
        </Alert>
      )}
      {config.data?.google && (
        <>
          <Button asChild variant="outline" className="h-11 w-full">
            <a href={`/api/auth/google?next=${encodeURIComponent(next)}`}>
              <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
                <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2.1 3.5-5.2 3.5-8.9z" />
                <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.1-4 1.1-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1A12 12 0 0 0 12 24z" />
                <path fill="#FBBC05" d="M5.4 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.4a12 12 0 0 0 0 10.8z" />
                <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8z" />
              </svg>
              Tiếp tục với Google
            </a>
          </Button>
          <FieldSeparator>hoặc</FieldSeparator>
        </>
      )}
      <form onSubmit={submit} noValidate>
        <FieldGroup className="gap-4">
          <Field data-invalid={missing || send.isError || undefined}>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input ref={emailRef} id="email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)}
              aria-invalid={missing || send.isError} aria-describedby={missing || send.isError ? "email-error" : "email-hint"} className="h-11" />
            {missing ? (
              <FieldError id="email-error">Hãy nhập email của bạn.</FieldError>
            ) : send.isError ? (
              <FieldError id="email-error">{errorMessage(send.error)}</FieldError>
            ) : (
              <FieldDescription id="email-hint">Chúng tôi gửi link đăng nhập qua email, không cần mật khẩu.</FieldDescription>
            )}
          </Field>
          <Button type="submit" className="h-11 w-full" disabled={send.isPending}>
            {send.isPending && <Spinner />} Gửi link đăng nhập
          </Button>
        </FieldGroup>
      </form>
      <FieldDescription className="text-center text-xs">
        Nhận lời mời? Bấm link trong email để tham gia.
      </FieldDescription>
    </AuthLayout>
  )
}
