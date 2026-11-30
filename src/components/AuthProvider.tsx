'use client';

import { SessionProvider, useSession } from 'next-auth/react';
import { ReactNode } from 'react';

export function AuthWrapper({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      {children}
    </SessionProvider>
  );
}

export function useAuth() {
  const { data: session, status } = useSession();
  const user = session?.user as Record<string, unknown> | undefined;
  // Sidebar tab permissions granted by the admin — stored as a JSON string in
  // the JWT; null = the default visibility (admins: everything, collectors:
  // the non-adminOnly tabs).
  const rawTabs = user?.allowedTabs;
  let allowedTabs: string[] | null = null;
  if (typeof rawTabs === 'string' && rawTabs) {
    try {
      const parsed: unknown = JSON.parse(rawTabs);
      if (Array.isArray(parsed)) {
        allowedTabs = parsed.filter((t): t is string => typeof t === 'string');
      }
    } catch {
      allowedTabs = null;
    }
  }
  return {
    session,
    status,
    user,
    isAdmin: user?.role === 'ADMIN',
    isCollector: user?.role === 'COLLECTOR',
    userName: user?.name as string | undefined,
    userId: user?.id as string | undefined,
    assignedSubCity: user?.assignedSubCity as string | null | undefined,
    assignedArea: user?.assignedArea as string | null | undefined,
    allowedTabs,
  };
}
