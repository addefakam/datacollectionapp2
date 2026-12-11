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

// PATCH /api/industry-categories/[id] — two admin-only moves:
//   { demoteToCategoryId } → the sector becomes a sub-sector of the chosen
//     sector ("move sector from main to sub"); its own sub-sectors move along
//     as siblings of it under the new parent, so no taxonomy entry is lost.
//   { direction: 'up' | 'down' } → reorder within the main list ("adjust the
//     sectors' place"). The display order everywhere (survey forms, filters,
//     records) is sortOrder first, so affected lists are renumbered 0..n-1 on
//     every change: legacy rows that share the same sortOrder can never pin
//     two sectors to one position.
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { error } = await requireAdmin();
    if (error) return error;

    const { id } = await params;
    const body = await request.json();

    // --- demote: main sector becomes a sub-sector of another sector ---
    const demoteToCategoryId = body?.demoteToCategoryId
      ? String(body.demoteToCategoryId)
      : null;
    if (demoteToCategoryId) {
      if (demoteToCategoryId === id) {
        return NextResponse.json(
          { error: 'A sector cannot become a sub-sector of itself' },
          { status: 400 }
        );
      }

      const category = await db.industryCategory.findUnique({
        where: { id },
        include: { subCategories: { orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] } },
      });
      if (!category) {
        return NextResponse.json({ error: 'Category not found' }, { status: 404 });
      }

      const parent = await db.industryCategory.findUnique({
        where: { id: demoteToCategoryId },
        include: { subCategories: true },
      });
      if (!parent) {
        return NextResponse.json({ error: 'Parent sector not found' }, { status: 404 });
      }

      // Every name landing under the target must be unique there: the
      // demoted sector itself and each sub-sector that moves along with it.
      const taken = new Set(parent.subCategories.map((s) => s.name));
      const conflicts: string[] = [];
      if (taken.has(category.name)) conflicts.push(category.name);
      taken.add(category.name);
      for (const s of category.subCategories) {
        if (taken.has(s.name)) conflicts.push(s.name);
        taken.add(s.name);
      }
      if (conflicts.length > 0) {
        return NextResponse.json(
          {
            error: `Sub-sector "${conflicts.join('", "')}" already exists under "${parent.name}"`,
          },
          { status: 409 }
        );
      }

      const maxOrder = await db.industrySubCategory.aggregate({
        where: { categoryId: demoteToCategoryId },
        _max: { sortOrder: true },
      });

      await db.$transaction(async (tx) => {
        // The demoted sector itself first, then its former sub-sectors in
        // their previous relative order.
        let order = (maxOrder._max.sortOrder ?? -1) + 1;
        await tx.industrySubCategory.create({
          data: { categoryId: demoteToCategoryId, name: category.name, sortOrder: order++ },
        });
        for (const s of category.subCategories) {
          await tx.industrySubCategory.create({
            data: { categoryId: demoteToCategoryId, name: s.name, sortOrder: order++ },
          });
        }
        // Removing the category cascades to its old sub rows (copies already
        // created above); close the gap in the main list.
        await tx.industryCategory.delete({ where: { id } });
        const remaining = await tx.industryCategory.findMany({
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        });
        for (let i = 0; i < remaining.length; i++) {
          if (remaining[i].sortOrder !== i) {
            await tx.industryCategory.update({
              where: { id: remaining[i].id },
              data: { sortOrder: i },
            });
          }
        }
        // Renumber the target's sub list so sortOrder stays dense 0..n-1.
        const targetSubs = await tx.industrySubCategory.findMany({
          where: { categoryId: demoteToCategoryId },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        });
        for (let i = 0; i < targetSubs.length; i++) {
          if (targetSubs[i].sortOrder !== i) {
            await tx.industrySubCategory.update({
              where: { id: targetSubs[i].id },
              data: { sortOrder: i },
            });
          }
        }
      });

      return NextResponse.json({
        success: true,
        movedUnder: parent.name,
        subsMovedAlong: category.subCategories.length,
      });
    }

    // --- reorder within the main list ---
    const direction = body?.direction === 'up' ? 'up' : body?.direction === 'down' ? 'down' : null;
    if (!direction) {
      return NextResponse.json(
        { error: "Provide direction ('up'/'down') or demoteToCategoryId to move" },
        { status: 400 }
      );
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
