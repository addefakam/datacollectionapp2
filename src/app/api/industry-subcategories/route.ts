import { db } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

// POST /api/industry-subcategories — create a sub-sector under a sector
// ("Sub-Industry Sectors / Sub-Goossota Indastrii", admin only)
export async function POST(request: NextRequest) {
  try {
    const { error } = await requireAdmin();
    if (error) return error;

    const body = await request.json();
    const name = String(body?.name || '').trim();
    const categoryId = String(body?.categoryId || '').trim();

    if (!categoryId) {
      return NextResponse.json({ error: 'Parent sector is required' }, { status: 400 });
    }
    if (!name) {
      return NextResponse.json({ error: 'Sub-sector name is required' }, { status: 400 });
    }

    const parent = await db.industryCategory.findUnique({ where: { id: categoryId } });
    if (!parent) {
      return NextResponse.json({ error: 'Parent sector not found' }, { status: 404 });
    }

    const existing = await db.industrySubCategory.findFirst({
      where: { categoryId, name },
    });
    if (existing) {
      return NextResponse.json(
        { error: `Sub-sector "${name}" already exists under "${parent.name}"` },
        { status: 409 }
      );
    }

    const maxOrder = await db.industrySubCategory.aggregate({
      where: { categoryId },
      _max: { sortOrder: true },
    });
    const created = await db.industrySubCategory.create({
      data: { name, categoryId, sortOrder: (maxOrder._max.sortOrder ?? -1) + 1 },
    });

    return NextResponse.json(
      { subCategory: { id: created.id, name: created.name, categoryId } },
      { status: 201 }
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
