import { Link, useNavigate } from "react-router-dom"
import { ChevronsUpDown, LogOut, UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { SidebarMenuButton } from "@/components/ui/sidebar"
import { PersonAvatar } from "@/components/PersonAvatar"
import { useLogout, useMe } from "@/features/auth/api"

/** Mặc định nằm ở chân sidebar. compact: chỉ hiện avatar, dùng ở trang đọc (ngoài SidebarProvider). */
export function UserMenu({ compact = false }: { compact?: boolean }) {
  const { data: me } = useMe()
  const logout = useLogout()
  const navigate = useNavigate()
  if (!me) return null
  const label = `Tài khoản của ${me.name}`
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {compact ? (
          <Button variant="ghost" className="h-11 min-w-11 px-1 sm:h-9 sm:min-w-9 pointer-coarse:min-w-11" aria-label={label}>
            <PersonAvatar name={me.name} url={me.avatarUrl} className="size-7" />
          </Button>
        ) : (
          <SidebarMenuButton size="lg" aria-label={label}>
            <PersonAvatar name={me.name} url={me.avatarUrl} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{me.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{me.email}</span>
            </span>
            <ChevronsUpDown aria-hidden />
          </SidebarMenuButton>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={compact ? "bottom" : "top"} align={compact ? "end" : "start"} className="w-60">
        <DropdownMenuLabel className="font-normal">
          <div className="truncate font-medium">{me.name}</div>
          <div className="truncate text-xs text-muted-foreground">{me.email}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/account"><UserRound aria-hidden /> Tài khoản</Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => logout.mutate(undefined, { onSettled: () => navigate("/login", { replace: true }) })}>
          <LogOut aria-hidden /> Đăng xuất
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
