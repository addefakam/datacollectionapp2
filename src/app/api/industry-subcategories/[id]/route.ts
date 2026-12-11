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

// PATCH /api/industry-subcategories/[id] — three admin-only hierarchy moves:
//   { promote: true }           → the sub-sector becomes a top-level (main) sector
//   { direction: 'up' | 'down' } → reorder within the current parent sector
//   { categoryId }               → move under a different sector
// ("adjust the sectors' place and hierarchy"). Affected lists are renumbered
// 0..n-1 on every change so legacy duplicate sortOrder values can't pin
// positions, and the old parent's list closes the gap after a move.
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { error } = await requireAdmin();
    if (error) return error;

    const { id } = await params;
    const body = await request.json();

    const sub = await db.industrySubCategory.findUnique({ where: { id } });
    if (!sub) {
      return NextResponse.json({ error: 'Sub-sector not found' }, { status: 404 });
    }

    // --- promote: sub-sector becomes a main (top-level) sector ---
    // Records keep their stored name strings, so existing survey rows are
    // untouched; the sub only changes which list it appears in.
    if (body?.promote === true) {
      const dup = await db.industryCategory.findUnique({ where: { name: sub.name } });
      if (dup) {
        return NextResponse.json(
          { error: `Sector "${sub.name}" already exists at the main level` },
          { status: 409 }
        );
      }

      const maxOrder = await db.industryCategory.aggregate({ _max: { sortOrder: true } });
      const oldCategoryId = sub.categoryId;
      const created = await db.$transaction(async (tx) => {
        const cat = await tx.industryCategory.create({
          data: { name: sub.name, sortOrder: (maxOrder._max.sortOrder ?? -1) + 1 },
        });
        await tx.industrySubCategory.delete({ where: { id } });
        // Close the gap this sub leaves behind in the old parent's list.
        const remaining = await tx.industrySubCategory.findMany({
          where: { categoryId: oldCategoryId },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        });
        for (let i = 0; i < remaining.length; i++) {
          if (remaining[i].sortOrder !== i) {
            await tx.industrySubCategory.update({
              where: { id: remaining[i].id },
              data: { sortOrder: i },
            });
          }
        }
        return cat;
      });

      return NextResponse.json({
        success: true,
        category: { id: created.id, name: created.name },
      });
    }

    // --- move under a different parent sector ---
    const categoryId = body?.categoryId ? String(body.categoryId) : null;
    if (categoryId) {
      if (categoryId === sub.categoryId) {
        return NextResponse.json({
          success: true,
          subCategory: { id: sub.id, name: sub.name, categoryId: sub.categoryId },
        });
      }
      const parent = await db.industryCategory.findUnique({ where: { id: categoryId } });
      if (!parent) {
        return NextResponse.json({ error: 'Parent sector not found' }, { status: 404 });
      }
      const dup = await db.industrySubCategory.findFirst({
        where: { categoryId, name: sub.name, id: { not: id } },
      });
      if (dup) {
        return NextResponse.json(
          { error: `Sub-sector "${sub.name}" already exists under "${parent.name}"` },
          { status: 409 }
        );
      }

      const maxOrder = await db.industrySubCategory.aggregate({
        where: { categoryId },
        _max: { sortOrder: true },
      });
      const oldCategoryId = sub.categoryId;
      await db.$transaction(async (tx) => {
        await tx.industrySubCategory.update({
          where: { id },
          data: { categoryId, sortOrder: (maxOrder._max.sortOrder ?? -1) + 1 },
        });
        // Close the gap this sub leaves behind in the old parent's list.
        const remaining = await tx.industrySubCategory.findMany({
          where: { categoryId: oldCategoryId },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        });
        for (let i = 0; i < remaining.length; i++) {
          if (remaining[i].sortOrder !== i) {
            await tx.industrySubCategory.update({
              where: { id: remaining[i].id },
              data: { sortOrder: i },
            });
          }
        }
      });

      return NextResponse.json({
        success: true,
        subCategory: { id, name: sub.name, categoryId },
        movedTo: parent.name,
      });
    }

    // --- reorder within the current parent sector ---
    const direction = body?.direction === 'up' ? 'up' : body?.direction === 'down' ? 'down' : null;
    if (!direction) {
      return NextResponse.json(
        { error: "Provide direction ('up'/'down') or categoryId to move" },
        { status: 400 }
      );
    }

    const siblings = await db.industrySubCategory.findMany({
      where: { categoryId: sub.categoryId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    const index = siblings.findIndex((s) => s.id === id);
    if (index === -1) {
      return NextResponse.json({ error: 'Sub-sector not found in its parent list' }, { status: 404 });
    }
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= siblings.length) {
      return NextResponse.json({ error: 'Already at the edge of the list' }, { status: 400 });
    }

    const reordered = [...siblings];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);

    await db.$transaction(
      reordered.map((s, i) =>
        db.industrySubCategory.update({ where: { id: s.id }, data: { sortOrder: i } })
      )
    );

    return NextResponse.json({ success: true, order: reordered.map((s) => s.name) });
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
