import { db } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

// PUT /api/industry-subcategories/[id] — rename a sub-sector (admin only)
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { error } = await requireAdmin();
    if (error) return error;

    const { id } = await params;
    const body = await request.json();
    const name = String(body?.name || '').trim();

    if (!name) {
      return NextResponse.json({ error: 'Sub-sector name is required' }, { status: 400 });
    }

    const sub = await db.industrySubCategory.findUnique({ where: { id } });
    if (!sub) {
      return NextResponse.json({ error: 'Sub-sector not found' }, { status: 404 });
    }

    if (name !== sub.name) {
      const dup = await db.industrySubCategory.findFirst({
        where: { categoryId: sub.categoryId, name },
      });
      if (dup) {
        return NextResponse.json(
          { error: `Sub-sector "${name}" already exists under this sector` },
          { status: 409 }
        );
      }
    }

    const updated = await db.industrySubCategory.update({ where: { id }, data: { name } });
    return NextResponse.json({
      subCategory: { id: updated.id, name: updated.name, categoryId: updated.categoryId },
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// DELETE /api/industry-subcategories/[id] — delete a sub-sector (admin only).
// Existing survey records keep their stored sub-sector name (plain string column).
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { error } = await requireAdmin();
    if (error) return error;

    const { id } = await params;
    const sub = await db.industrySubCategory.findUnique({ where: { id } });
    if (!sub) {
      return NextResponse.json({ error: 'Sub-sector not found' }, { status: 404 });
    }

    // Count industries currently using this sub-sector name so the admin can
    // be warned (the records themselves are never modified).
    const inUse = await db.industry.count({ where: { subSector: sub.name } });

    await db.industrySubCategory.delete({ where: { id } });
    return NextResponse.json({ success: true, industriesAffected: inUse });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
