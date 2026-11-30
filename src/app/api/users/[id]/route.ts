import { db } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '../../auth/[...nextauth]/route';
import { sanitizeAllowedTabs } from '@/lib/nav-tabs';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const user = session?.user as Record<string, unknown> | undefined;

    if (user?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { id } = await params;
    const body = await request.json();

    // Sidebar tab permissions: an array replaces the grant (at least one tab),
    // null resets to the default visibility, undefined leaves it untouched.
    let allowedTabs: string | null | undefined = undefined;
    if (body.allowedTabs !== undefined) {
      const tabs = sanitizeAllowedTabs(body.allowedTabs);
      if (Array.isArray(body.allowedTabs) && (!tabs || tabs.length === 0)) {
        return NextResponse.json({ error: 'Select at least one tab for this user' }, { status: 400 });
      }
      allowedTabs = tabs ? JSON.stringify(tabs) : null;
    }

    const updated = await db.user.update({
      where: { id },
      data: {
        assignedSubCity: body.assignedSubCity !== undefined ? body.assignedSubCity : undefined,
        assignedArea: body.assignedArea !== undefined ? body.assignedArea : undefined,
        ...(allowedTabs !== undefined ? { allowedTabs } : {}),
      },
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error('Error updating user:', error);
    return NextResponse.json({ error: 'Failed' }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    const user = session?.user as Record<string, unknown> | undefined;

    if (user?.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { id } = await params;

    const targetUser = await db.user.findUnique({ where: { id } });
    if (!targetUser) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    if (targetUser.role === 'ADMIN') {
      return NextResponse.json({ error: 'Cannot delete admin' }, { status: 403 });
    }

    await db.user.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting user:', error);
    return NextResponse.json({ error: 'Failed' }, { status: 500 });
  }
}
