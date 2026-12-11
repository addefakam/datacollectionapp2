import { db } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

// PUT /api/industry-categories/[id] — rename a category (admin only)
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { error } = await requireAdmin();
    if (error) return error;

    const { id } = await params;
    const body = await request.json();
    const name = String(body?.name || '').trim();

    if (!name) {
      return NextResponse.json({ error: 'Category name is required' }, { status: 400 });
    }

    const category = await db.industryCategory.findUnique({ where: { id } });
    if (!category) {
      return NextResponse.json({ error: 'Category not found' }, { status: 404 });
    }

    if (name !== category.name) {
      const dup = await db.industryCategory.findUnique({ where: { name } });
      if (dup) {
        return NextResponse.json({ error: `Category "${name}" already exists` }, { status: 409 });
      }
    }

    const updated = await db.industryCategory.update({ where: { id }, data: { name } });
    return NextResponse.json({ category: { id: updated.id, name: updated.name } });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// PATCH /api/industry-categories/[id] — move a sector up/down in the
// admin-defined order ("adjust the sectors' place"). The display order
// everywhere (survey forms, filters, records) is sortOrder first, so the
// whole list is renumbered 0..n-1 on every move: legacy rows that share the
// same sortOrder can never pin two sectors to one position.
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { error } = await requireAdmin();
    if (error) return error;

    const { id } = await params;
    const body = await request.json();
    const direction = body?.direction === 'up' ? 'up' : body?.direction === 'down' ? 'down' : null;
    if (!direction) {
      return NextResponse.json({ error: "direction must be 'up' or 'down'" }, { status: 400 });
    }

    const all = await db.industryCategory.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    const index = all.findIndex((c) => c.id === id);
    if (index === -1) {
      return NextResponse.json({ error: 'Category not found' }, { status: 404 });
    }
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= all.length) {
      return NextResponse.json({ error: 'Already at the edge of the list' }, { status: 400 });
    }

    const reordered = [...all];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);

    await db.$transaction(
      reordered.map((c, i) =>
        db.industryCategory.update({ where: { id: c.id }, data: { sortOrder: i } })
      )
    );

    return NextResponse.json({ success: true, order: reordered.map((c) => c.name) });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// DELETE /api/industry-categories/[id] — delete a category (admin only)
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { error } = await requireAdmin();
    if (error) return error;

    const { id } = await params;
    const category = await db.industryCategory.findUnique({ where: { id } });
    if (!category) {
      return NextResponse.json({ error: 'Category not found' }, { status: 404 });
    }

    // Count industries currently using this category so the admin can be warned
    const inUse = await db.industry.count({ where: { sector: category.name } });

    await db.industryCategory.delete({ where: { id } });
    return NextResponse.json({ success: true, industriesAffected: inUse });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
