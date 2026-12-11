'use client';

import { useEffect, useState } from 'react';
import {
  MapPin,
  Factory,
  Plus,
  Pencil,
  Trash2,
  Loader2,
  X,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CornerDownRight,
  ArrowUpToLine,
  ArrowDownToLine,
  MapPinned,
  BarChart3,
  ClipboardList,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { useSettings, SubCityData } from '@/components/SettingsProvider';
import { IndustryQuestionnaireSection, IndustryStatsConditionSection } from '@/components/industry/IndustrySurveySettings';
import { SurveyQuestionsSection } from '@/components/admin/SectorSurveyQuestionsSection';
import SmeQuestionnaireManager from '@/components/smallenterprise/SmeQuestionnaireManager';

// ============ Sub-Cities & Areas section ============

function SubCityEditDialog({
  subCity,
  onClose,
  onSaved,
}: {
  subCity: SubCityData | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [name, setName] = useState(subCity?.name || '');
  const [areas, setAreas] = useState<string[]>(subCity?.areas || []);
  const [newArea, setNewArea] = useState('');
  const [saving, setSaving] = useState(false);

  const addArea = () => {
    const a = newArea.trim();
    if (!a) return;
    if (areas.some((x) => x.toLowerCase() === a.toLowerCase())) {
      toast({ title: 'Area already exists / Naannoon kun jira', variant: 'destructive' });
      return;
    }
    setAreas([...areas, a]);
    setNewArea('');
  };

  const removeArea = (a: string) => setAreas(areas.filter((x) => x !== a));

  const save = async () => {
    if (!name.trim()) {
      toast({ title: 'Name is required / Maqaa barbaachisa', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/sub-cities/${subCity!.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), areas }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save');
      toast({ title: 'Sub-city updated / Fooyyee\'eera' });
      onSaved();
      onClose();
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Failed to save',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Edit Sub-City / Kuttaa Maggalaa Sirreessuu</DialogTitle>
        <DialogDescription>
          Rename the sub-city and manage its woredas (areas).
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4 py-1">
        <div className="space-y-1.5">
          <Label htmlFor="edit-sc-name">Sub-City Name / Maqaa Kuttaa *</Label>
          <Input
            id="edit-sc-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Dukam"
          />
        </div>

        <div className="space-y-1.5">
          <Label>Woredas / Areas (Werada)</Label>
          <div className="flex gap-2">
            <Input
              value={newArea}
              onChange={(e) => setNewArea(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addArea();
                }
              }}
              placeholder="Add woreda / Werada dabaluu"
            />
            <Button type="button" size="sm" variant="outline" onClick={addArea}>
              <Plus className="h-4 w-4" />
            </Button>
          </div>
          {areas.length === 0 ? (
            <p className="text-xs text-muted-foreground">No areas yet.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {areas.map((a) => (
                <Badge key={a} variant="secondary" className="gap-1 pr-1">
                  {a}
                  <button
                    type="button"
                    onClick={() => removeArea(a)}
                    className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                    aria-label={`Remove ${a}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
        </div>
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={save} disabled={saving}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save / Olmaa
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function SubCitiesSection() {
  const { subCities, reload, loading } = useSettings();
  const { toast } = useToast();
  const [newName, setNewName] = useState('');
  const [newAreas, setNewAreas] = useState('');
  const [adding, setAdding] = useState(false);
  const [editTarget, setEditTarget] = useState<SubCityData | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SubCityData | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Rows from the hardcoded fallback list carry fake ids ("default-N") that
  // don't exist in the database — editing them would always fail to save.
  // Refresh from the server first so the user edits a real row.
  const openEdit = (sc: SubCityData) => {
    if (sc.id.startsWith('default-')) {
      toast({
        title: 'Refreshing data… / Deetaa haaromsaa jira…',
        description: 'The sub-city list was not loaded from the server yet. Try Edit again in a moment.',
        variant: 'destructive',
      });
      reload();
      return;
    }
    setEditTarget(sc);
  };

  const add = async () => {
    if (!newName.trim()) {
      toast({ title: 'Name is required / Maqaa barbaachisa', variant: 'destructive' });
      return;
    }
    setAdding(true);
    try {
      const areas = newAreas
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      const res = await fetch('/api/sub-cities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim(), areas }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add');
      toast({ title: 'Sub-city added / Kuttaa maggalaa dabalame' });
      setNewName('');
      setNewAreas('');
      await reload();
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Failed to add',
        variant: 'destructive',
      });
    } finally {
      setAdding(false);
    }
  };

  const remove = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/sub-cities/${deleteTarget.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete');
      toast({ title: 'Sub-city deleted / Balleessera' });
      setDeleteTarget(null);
      await reload();
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Failed to delete',
        variant: 'destructive',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <MapPin className="h-4 w-4 text-teal-600" />
          Sub-Cities &amp; Woredas / Kututta Maggalaa fi Werada
        </CardTitle>
        <CardDescription>
          These lists appear in every survey form, filters and user assignments.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Add form */}
        <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New sub-city / Kuttaa haaraa"
            />
            <Input
              value={newAreas}
              onChange={(e) => setNewAreas(e.target.value)}
              placeholder="Woredas, comma separated (optional)"
            />
          </div>
          <Button size="sm" onClick={add} disabled={adding}>
            {adding ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
            Add Sub-City / Dabaluu
          </Button>
        </div>

        {/* List */}
        {loading ? (
          <p className="py-4 text-center text-sm text-muted-foreground">Loading...</p>
        ) : (
          <div className="space-y-2">
            {subCities.map((sc) => (
              <div
                key={sc.id}
                className="flex items-center justify-between gap-2 rounded-lg border p-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{sc.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {sc.areas.length > 0 ? sc.areas.join(', ') : 'No woredas'}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    onClick={() => openEdit(sc)}
                    title="Edit"
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 text-red-600 hover:bg-red-50 hover:text-red-700"
                    onClick={() => setDeleteTarget(sc)}
                    title="Delete"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
            {subCities.length === 0 && (
              <p className="py-4 text-center text-sm text-muted-foreground">
                No sub-cities yet. Add the first one above.
              </p>
            )}
          </div>
        )}
      </CardContent>

      {editTarget && (
        <Dialog open onOpenChange={(open) => !open && setEditTarget(null)}>
          <SubCityEditDialog
            key={editTarget.id}
            subCity={editTarget}
            onClose={() => setEditTarget(null)}
            onSaved={reload}
          />
        </Dialog>
      )}

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete sub-city?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.name} and its {deleteTarget?.areas.length} woreda(s) will be removed
              from the selection lists. Existing survey records keep their saved sub-city.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                remove();
              }}
              className="bg-red-600 hover:bg-red-700"
              disabled={deleting}
            >
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

// ============ Industry Categories section ============

function CategoriesSection() {
  const { categories, reload, loading } = useSettings();
  const { toast } = useToast();
  const [newName, setNewName] = useState('');
  const [adding, setAdding] = useState(false);
  const [editTarget, setEditTarget] = useState<{
    kind: 'sector' | 'sub';
    id: string;
    name: string;
    parentId?: string;
  } | null>(null);
  const [editName, setEditName] = useState('');
  const [editParentId, setEditParentId] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [moving, setMoving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'sector' | 'sub';
    id: string;
    name: string;
    subCount?: number;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Level changes ("move sector from main to sub or from sub to main"):
  // promote lifts a sub-sector to a top-level sector, demote turns a sector
  // into a sub-sector of the picked parent (its own subs move along).
  const [promoteTarget, setPromoteTarget] = useState<{ id: string; name: string } | null>(null);
  const [promoting, setPromoting] = useState(false);
  const [demoteTarget, setDemoteTarget] = useState<{
    id: string;
    name: string;
    subCount: number;
  } | null>(null);
  const [demoteParentId, setDemoteParentId] = useState('');
  const [demoting, setDemoting] = useState(false);
  // Sub-sector management ("Sub-Goossota Indastrii") — one expanded sector
  // at a time, with an inline add input and per-sub edit/delete actions.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [subNewName, setSubNewName] = useState('');
  const [addingSub, setAddingSub] = useState(false);

  const add = async () => {
    if (!newName.trim()) {
      toast({ title: 'Name is required / Maqaa barbaachisa', variant: 'destructive' });
      return;
    }
    setAdding(true);
    try {
      const res = await fetch('/api/industry-categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add');
      toast({ title: 'Sector added / Goossa dabalame' });
      setNewName('');
      await reload();
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Failed to add',
        variant: 'destructive',
      });
    } finally {
      setAdding(false);
    }
  };

  const addSub = async (categoryId: string) => {
    if (!subNewName.trim()) {
      toast({ title: 'Name is required / Maqaa barbaachisa', variant: 'destructive' });
      return;
    }
    setAddingSub(true);
    try {
      const res = await fetch('/api/industry-subcategories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categoryId, name: subNewName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add');
      toast({ title: 'Sub-sector added / Goossa xiqqaa dabalame' });
      setSubNewName('');
      await reload();
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Failed to add',
        variant: 'destructive',
      });
    } finally {
      setAddingSub(false);
    }
  };

  // Reorder a sector within the whole list (place) — the survey, filters
  // and records all follow this order.
  const moveSector = async (id: string, direction: 'up' | 'down') => {
    setMoving(true);
    try {
      const res = await fetch(`/api/industry-categories/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direction }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to move');
      await reload();
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Failed to move',
        variant: 'destructive',
      });
    } finally {
      setMoving(false);
    }
  };

  // Reorder a sub-sector within its sector, or move it under a different
  // sector (hierarchy) — both via PATCH on the sub-category.
  const moveSub = async (id: string, payload: { direction: 'up' | 'down' } | { categoryId: string }) => {
    setMoving(true);
    try {
      const res = await fetch(`/api/industry-subcategories/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to move');
      toast({
        title: data.movedTo
          ? `Moved under ${data.movedTo} / Galma ka'e`
          : 'Sub-sector moved / Gargarame',
      });
      await reload();
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Failed to move',
        variant: 'destructive',
      });
    } finally {
      setMoving(false);
    }
  };

  // Promote a sub-sector to a main (top-level) sector — sub → main.
  const promote = async () => {
    if (!promoteTarget) return;
    setPromoting(true);
    try {
      const res = await fetch(`/api/industry-subcategories/${promoteTarget.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ promote: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to promote');
      toast({
        title: `${promoteTarget.name} is now a main sector / Goossa guddaa ta'eera`,
      });
      setPromoteTarget(null);
      await reload();
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Failed to promote',
        variant: 'destructive',
      });
    } finally {
      setPromoting(false);
    }
  };

  // Demote a main sector into a sub-sector of the picked parent — main → sub.
  // The API also moves the sector's own sub-sectors under the new parent.
  const demote = async () => {
    if (!demoteTarget || !demoteParentId) return;
    setDemoting(true);
    try {
      const res = await fetch(`/api/industry-categories/${demoteTarget.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ demoteToCategoryId: demoteParentId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to move');
      toast({
        title: `${demoteTarget.name} moved under ${data.movedUnder} / Galma ka'e`,
      });
      setDemoteTarget(null);
      setExpandedId(null);
      await reload();
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Failed to move',
        variant: 'destructive',
      });
    } finally {
      setDemoting(false);
    }
  };

  const saveEdit = async () => {
    if (!editTarget) return;
    if (!editName.trim()) {
      toast({ title: 'Name is required / Maqaa barbaachisa', variant: 'destructive' });
      return;
    }
    setSavingEdit(true);
    try {
      // Rename first (PUT), then re-parent (PATCH { categoryId }) — two
      // endpoints so a rename conflict never blocks a hierarchy move.
      if (editName.trim() !== editTarget.name) {
        const res = await fetch(
          editTarget.kind === 'sector'
            ? `/api/industry-categories/${editTarget.id}`
            : `/api/industry-subcategories/${editTarget.id}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: editName.trim() }),
          }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save');
      }
      if (editTarget.kind === 'sub' && editTarget.parentId && editParentId !== editTarget.parentId) {
        const res = await fetch(`/api/industry-subcategories/${editTarget.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ categoryId: editParentId }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to move');
      }
      toast({
        title:
          editTarget.kind === 'sector'
            ? 'Sector updated / Fooyyee\'eera'
            : 'Sub-sector updated / Fooyyee\'eera',
      });
      setEditTarget(null);
      await reload();
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Failed to save',
        variant: 'destructive',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const remove = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(
        deleteTarget.kind === 'sector'
          ? `/api/industry-categories/${deleteTarget.id}`
          : `/api/industry-subcategories/${deleteTarget.id}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete');
      toast({
        title:
          data.industriesAffected > 0
            ? `Deleted. ${data.industriesAffected} existing record(s) still keep this ${
                deleteTarget.kind === 'sector' ? 'sector' : 'sub-sector'
              }.`
            : deleteTarget.kind === 'sector'
              ? 'Sector deleted / Balleessera'
              : 'Sub-sector deleted / Balleessera',
      });
      setDeleteTarget(null);
      await reload();
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : 'Failed to delete',
        variant: 'destructive',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Factory className="h-4 w-4 text-teal-600" />
          Industry Sectors / Goossota Indastrii
        </CardTitle>
        <CardDescription>
          Sectors offered in the Industry Survey form and data filters, in the
          order set with the arrow buttons (system admin). Expand a sector to
          manage its sub-sectors (Sub-Goossota Indastrii) — reorder them with
          the same arrows, use Edit to move one under a different sector, and
          switch levels with Make main sector (sub → main) or Make sub-sector
          (main → sub).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Add form */}
        <div className="flex gap-2 rounded-lg border bg-muted/30 p-3">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
            placeholder="New sector / Goossa haaraa"
          />
          <Button size="sm" onClick={add} disabled={adding} className="shrink-0">
            {adding ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />}
            Add
          </Button>
        </div>

        {/* List */}
        {loading ? (
          <p className="py-4 text-center text-sm text-muted-foreground">Loading...</p>
        ) : (
          <div className="space-y-2">
            {categories.map((cat, idx) => {
              const subs = cat.subCategories ?? [];
              const open = expandedId === cat.id;
              return (
                <div key={cat.id} className="rounded-lg border">
                  <div className="flex items-center gap-1 p-2">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 shrink-0"
                      onClick={() => {
                        setExpandedId(open ? null : cat.id);
                        setSubNewName('');
                      }}
                      title={open ? 'Hide sub-sectors' : 'Manage sub-sectors'}
                    >
                      {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </Button>
                    <p className="min-w-0 flex-1 truncate text-sm">{cat.name}</p>
                    {subs.length > 0 && (
                      <Badge
                        variant="secondary"
                        className="shrink-0 bg-teal-50 text-[10px] font-normal text-teal-700"
                      >
                        {subs.length} sub
                      </Badge>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 shrink-0"
                      onClick={() => moveSector(cat.id, 'up')}
                      disabled={moving || idx === 0}
                      title="Move up"
                    >
                      <ChevronUp className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 shrink-0"
                      onClick={() => moveSector(cat.id, 'down')}
                      disabled={moving || idx === categories.length - 1}
                      title="Move down"
                    >
                      <ChevronDown className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 shrink-0"
                      onClick={() => {
                        setEditTarget({ kind: 'sector', id: cat.id, name: cat.name });
                        setEditName(cat.name);
                      }}
                      title="Edit"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 shrink-0"
                      onClick={() => {
                        setDemoteTarget({ id: cat.id, name: cat.name, subCount: subs.length });
                        setDemoteParentId('');
                      }}
                      disabled={moving || categories.length < 2}
                      title="Make sub-sector"
                    >
                      <ArrowDownToLine className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 shrink-0 text-red-600 hover:bg-red-50 hover:text-red-700"
                      onClick={() =>
                        setDeleteTarget({ kind: 'sector', id: cat.id, name: cat.name, subCount: subs.length })
                      }
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  {open && (
                    <div className="space-y-2 border-t bg-muted/30 p-2.5">
                      <div className="flex gap-1.5">
                        <Input
                          value={subNewName}
                          onChange={(e) => setSubNewName(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && addSub(cat.id)}
                          placeholder="New sub-sector / Goossa xiqqaa haaraa"
                          className="h-8 text-xs sm:text-sm"
                        />
                        <Button
                          size="sm"
                          className="h-8 shrink-0"
                          onClick={() => addSub(cat.id)}
                          disabled={addingSub}
                        >
                          {addingSub ? (
                            <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Plus className="mr-1 h-3.5 w-3.5" />
                          )}
                          Add
                        </Button>
                      </div>
                      {subs.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          No sub-sectors yet — added ones appear in the survey under this sector.
                        </p>
                      ) : (
                        <div className="space-y-1">
                          {subs.map((s, sIdx) => (
                            <div
                              key={s.id}
                              className="flex items-center justify-between gap-2 rounded-md border bg-white px-2 py-1.5"
                            >
                              <span className="flex min-w-0 items-center gap-1.5 text-xs sm:text-sm">
                                <CornerDownRight className="h-3 w-3 shrink-0 text-teal-500" />
                                <span className="truncate">{s.name}</span>
                              </span>
                              <span className="flex shrink-0 gap-0.5">
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7"
                                  onClick={() => moveSub(s.id, { direction: 'up' })}
                                  disabled={moving || sIdx === 0}
                                  title="Move up"
                                >
                                  <ChevronUp className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7"
                                  onClick={() => moveSub(s.id, { direction: 'down' })}
                                  disabled={moving || sIdx === subs.length - 1}
                                  title="Move down"
                                >
                                  <ChevronDown className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7"
                                  onClick={() => {
                                    setEditTarget({
                                      kind: 'sub',
                                      id: s.id,
                                      name: s.name,
                                      parentId: cat.id,
                                    });
                                    setEditName(s.name);
                                    setEditParentId(cat.id);
                                  }}
                                  title="Edit"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7"
                                  onClick={() => setPromoteTarget({ id: s.id, name: s.name })}
                                  title="Make main sector"
                                >
                                  <ArrowUpToLine className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7 text-red-600 hover:bg-red-50 hover:text-red-700"
                                  onClick={() => setDeleteTarget({ kind: 'sub', id: s.id, name: s.name })}
                                  title="Delete"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>

      {/* Edit dialog */}
      <Dialog open={!!editTarget} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {editTarget?.kind === 'sub'
                ? 'Edit Sub-Sector / Goossa Xiqqaa Sirreessuu'
                : 'Edit Sector / Goossa Sirreessuu'}
            </DialogTitle>
          </DialogHeader>
          <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
          {editTarget?.kind === 'sub' && (
            <div className="space-y-1.5">
              <Label htmlFor="edit-sub-parent">
                Parent sector / Goossa Guddaa
              </Label>
              <Select value={editParentId} onValueChange={setEditParentId}>
                <SelectTrigger id="edit-sub-parent">
                  <SelectValue placeholder="Pick a sector" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Moving a sub-sector under a different sector changes where it
                appears in the survey.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditTarget(null)} disabled={savingEdit}>
              Cancel
            </Button>
            <Button onClick={saveEdit} disabled={savingEdit}>
              {savingEdit && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save / Olmaa
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Demote dialog — main sector becomes a sub-sector of the picked parent */}
      <Dialog open={!!demoteTarget} onOpenChange={(open) => !open && setDemoteTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Make sub-sector / Goossa xiqqaa godhi</DialogTitle>
            <DialogDescription>
              {demoteTarget && (
                <>
                  &ldquo;{demoteTarget.name}&rdquo; will become a sub-sector of the sector you pick
                  below.
                  {demoteTarget.subCount > 0 &&
                    ` Its ${demoteTarget.subCount} sub-sector(s) will move under it as well.`}
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="demote-parent">Parent sector / Goossa Guddaa</Label>
            <Select value={demoteParentId} onValueChange={setDemoteParentId}>
              <SelectTrigger id="demote-parent">
                <SelectValue placeholder="Pick a sector" />
              </SelectTrigger>
              <SelectContent>
                {categories
                  .filter((c) => c.id !== demoteTarget?.id)
                  .map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              The sector keeps its name — only its place in the hierarchy changes. Existing survey
              records are not modified.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDemoteTarget(null)} disabled={demoting}>
              Cancel
            </Button>
            <Button onClick={demote} disabled={demoting || !demoteParentId}>
              {demoting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Move / Gargarame
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Promote confirm — sub-sector becomes a top-level sector */}
      <AlertDialog open={!!promoteTarget} onOpenChange={(open) => !open && setPromoteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Make main sector? / Goossa guddaa ta&apos;uu?</AlertDialogTitle>
            <AlertDialogDescription>
              {promoteTarget && (
                <>
                  &ldquo;{promoteTarget.name}&rdquo; will become a top-level sector and appear in
                  the main sector list. You can move it back under a sector at any time.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={promoting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                promote();
              }}
              disabled={promoting}
            >
              {promoting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Make main sector
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete confirm */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteTarget?.kind === 'sub' ? 'Delete sub-sector?' : 'Delete sector?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.kind === 'sub'
                ? `${deleteTarget?.name} will be removed from the selection lists. Existing survey
                records are not changed.`
                : `${deleteTarget?.name}${
                    deleteTarget?.subCount
                      ? ` and its ${deleteTarget.subCount} sub-sector(s) will also be removed`
                      : ''
                  } from the selection lists. Existing survey records are not changed.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                remove();
              }}
              className="bg-red-600 hover:bg-red-700"
              disabled={deleting}
            >
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

// ============ Main component ============

export default function SettingsManager() {
  return (
    <div className="space-y-3">
      <Tabs defaultValue="locations">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="locations" className="gap-1.5">
            <MapPinned className="h-4 w-4" />
            <span className="text-[11px] sm:text-sm">Locations</span>
          </TabsTrigger>
          <TabsTrigger value="categories" className="gap-1.5">
            <Factory className="h-4 w-4" />
            <span className="text-[11px] sm:text-sm">Sectors</span>
          </TabsTrigger>
          <TabsTrigger value="survey" className="gap-1.5">
            <ClipboardList className="h-4 w-4" />
            <span className="text-[11px] sm:text-sm">Survey</span>
          </TabsTrigger>
          <TabsTrigger value="stats" className="gap-1.5">
            <BarChart3 className="h-4 w-4" />
            <span className="text-[11px] sm:text-sm">Stats</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="locations" className="mt-3">
          <SubCitiesSection />
        </TabsContent>
        <TabsContent value="categories" className="mt-3">
          <CategoriesSection />
        </TabsContent>
        <TabsContent value="survey" className="mt-3">
          <div className="space-y-4">
            <IndustryQuestionnaireSection />
            <SurveyQuestionsSection sector="guesthouse" />
            <SurveyQuestionsSection sector="health" />
            <SurveyQuestionsSection sector="education" />
            <SurveyQuestionsSection sector="agriculture" />
            {/* Small Enterprise uses its full manager here too — add / modify /
                remove stay consistent between this settings page and the
                module's own Manage workspace. */}
            <SmeQuestionnaireManager />
          </div>
        </TabsContent>
        <TabsContent value="stats" className="mt-3">
          <IndustryStatsConditionSection />
        </TabsContent>
      </Tabs>
    </div>
  );
}
