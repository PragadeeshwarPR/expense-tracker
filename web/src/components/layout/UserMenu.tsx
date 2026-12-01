import { LogOut, Settings } from 'lucide-react';
import { useNavigate } from 'react-router';

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useMe } from '@/features/settings/api';
import { useAuth } from '@/lib/auth';

export function UserMenu() {
  const { client, user } = useAuth();
  const { data: me } = useMe();
  const navigate = useNavigate();
  const name = me?.displayName || user?.displayName || user?.email || 'Account';
  const initial = name.trim().charAt(0).toUpperCase() || '?';

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Account menu" className="flex size-9 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {initial}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="py-2">
          <span className="block truncate text-sm font-medium text-foreground">{name}</span>
          <span className="block truncate text-xs font-normal">{me?.email ?? user?.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/settings')}><Settings /> Settings</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void client.signOut().then(() => navigate('/login'))}><LogOut /> Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
