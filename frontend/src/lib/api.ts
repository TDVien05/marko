export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

type UnauthorizedHandler = () => void
let onUnauthorized: UnauthorizedHandler = () => {}
export function setUnauthorizedHandler(fn: UnauthorizedHandler) {
  onUnauthorized = fn
}

function fail(status: number, text: string): ApiError {
  try {
    const j = JSON.parse(text) as { error?: { code?: string; message?: string } }
    if (j.error?.code) return new ApiError(status, j.error.code, j.error.message ?? "Có lỗi xảy ra")
  } catch { /* không phải JSON */ }
  return new ApiError(status, status >= 500 ? "INTERNAL" : "UNKNOWN", "Có lỗi xảy ra. Hãy thử lại.")
}

type Opts = { silent401?: boolean }

async function request(method: string, path: string, body: unknown, opts: Opts): Promise<string> {
  let res: Response
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, "NETWORK", "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.")
  }
  const text = await res.text()
  if (!res.ok) {
    if (res.status === 401 && !opts.silent401) onUnauthorized()
    throw fail(res.status, text)
  }
  return text
}

export async function api<T = void>(method: string, path: string, body?: unknown, opts: Opts = {}): Promise<T> {
  const text = await request(method, path, body, opts)
  return (text ? JSON.parse(text) : undefined) as T
}

/** Nội dung thô, dùng cho file tải về. */
export const getText = (path: string) => request("GET", path, undefined, {})

export const get = <T>(path: string, opts?: Opts) => api<T>("GET", path, undefined, opts)
export const post = <T = void>(path: string, body?: unknown, opts?: Opts) => api<T>("POST", path, body ?? {}, opts)
export const patch = <T = void>(path: string, body: unknown) => api<T>("PATCH", path, body)
export const del = <T = void>(path: string, body?: unknown) => api<T>("DELETE", path, body)

/** Upload có tiến độ (fetch chưa báo được tiến độ gửi). */
export function upload<T>(path: string, file: File, onProgress: (ratio: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("POST", path)
    xhr.withCredentials = true
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total) }
    xhr.onerror = () => reject(new ApiError(0, "NETWORK", "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại."))
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try { resolve(JSON.parse(xhr.responseText) as T) } catch { reject(new ApiError(xhr.status, "UNKNOWN", "Phản hồi không hợp lệ")) }
        return
      }
      if (xhr.status === 401) onUnauthorized()
      reject(fail(xhr.status, xhr.responseText))
    }
    const form = new FormData()
    form.append("file", file)
    xhr.send(form)
  })
}

export function errorMessage(e: unknown, fallback = "Có lỗi xảy ra. Hãy thử lại."): string {
  if (e instanceof ApiError) return e.message || fallback
  return fallback
}
