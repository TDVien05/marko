import { Link, useNavigate } from "react-router-dom"
import { LogOut, UserRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { PersonAvatar } from "@/components/PersonAvatar"
import { useLogout, useMe } from "@/features/auth/api"

export function UserMenu() {
  const { data: me } = useMe()
  const logout = useLogout()
  const navigate = useNavigate()
  if (!me) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-11 gap-2 px-2 sm:h-9" aria-label={`Tài khoản của ${me.name}`}>
          <PersonAvatar name={me.name} url={me.avatarUrl} className="size-7" />
          <span className="hidden max-w-32 truncate text-sm sm:inline">{me.name}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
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
