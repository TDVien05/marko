import { useState, type FormEvent } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { ApiError, errorMessage } from "@/lib/api"
import { safeNext } from "@/lib/next"
import { useVerify } from "../api"
import { AuthLayout } from "../components/AuthLayout"

export function VerifyPage() {
  const [params] = useSearchParams()
  const token = params.get("token") ?? ""
  const navigate = useNavigate()
  const verify = useVerify()
  const [needName, setNeedName] = useState(false)
  const [name, setName] = useState("")

  if (!token) {
    return (
      <AuthLayout title="Link không hợp lệ">
        <FieldDescription>Link đăng nhập bị thiếu hoặc sai. Hãy yêu cầu một link mới.</FieldDescription>
        <Button asChild className="h-11 w-full sm:h-9"><Link to="/login">Về trang đăng nhập</Link></Button>
      </AuthLayout>
    )
  }

  const gone = verify.error instanceof ApiError && verify.error.status === 410
  if (gone) {
    return (
      <AuthLayout title="Link đã hết hạn">
        <FieldDescription>Link đăng nhập chỉ dùng được một lần và hết hạn sau 15 phút. Hãy yêu cầu một link mới.</FieldDescription>
        <Button asChild className="h-11 w-full sm:h-9"><Link to="/login">Gửi link mới</Link></Button>
      </AuthLayout>
    )
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (needName && !name.trim()) return
    verify.mutate(
      { token, name: needName ? name.trim() : undefined },
      {
        onSuccess: (r) => navigate(safeNext(r.next), { replace: true }),
        onError: (err) => { if (err instanceof ApiError && err.code === "NAME_REQUIRED") setNeedName(true) },
      },
    )
  }

  const nameRequired = verify.error instanceof ApiError && verify.error.code === "NAME_REQUIRED"
  const otherError = verify.isError && !nameRequired

  return (
    <AuthLayout
      title={needName ? "Bạn tên là gì?" : "Đăng nhập vào Marko"}
      description={needName ? "Đây là lần đầu bạn đăng nhập. Tên này hiện cạnh comment của bạn." : "Bấm nút bên dưới để hoàn tất đăng nhập."}
    >
      <form onSubmit={submit} noValidate>
        <FieldGroup className="gap-4">
          {needName && (
            <Field>
              <FieldLabel htmlFor="name">Tên hiển thị</FieldLabel>
              <Input id="name" autoComplete="name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} autoFocus className="h-11 sm:h-9" />
              <FieldDescription>Bạn có thể dùng tên thật hoặc biệt danh.</FieldDescription>
            </Field>
          )}
          {otherError && (
            <Alert variant="destructive" role="alert"><AlertDescription>{errorMessage(verify.error)}</AlertDescription></Alert>
          )}
          {nameRequired && name.trim() === "" && verify.isError && needName && <FieldError>Hãy nhập tên hiển thị.</FieldError>}
          <Button type="submit" className="h-11 w-full sm:h-9" disabled={verify.isPending || (needName && !name.trim())}>
            {verify.isPending && <Spinner />} Đăng nhập
          </Button>
        </FieldGroup>
      </form>
    </AuthLayout>
  )
}
