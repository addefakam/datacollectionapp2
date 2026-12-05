'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { ColumnVisibilityMenu, useColumnVisibility, type ColumnDef } from '@/components/shared/column-visibility';
import {
  CustomQuestionEditFields,
  CustomQuestionViewRows,
} from '@/components/shared/custom-survey-fields';
import { sanitizeCustomAnswers, type SurveyFieldConfig } from '@/lib/survey-fields';
import {
  Search,
  Download,
  Trash2,
  Eye,
  Factory,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  FileSpreadsheet,
  Pencil,
  Loader2,
  Save,
  Upload,
  Phone,
  MapPin,
  FileBadge,
  Leaf,
  ClipboardList,
  Check,
  X,
} from 'lucide-react';
import { OWNERSHIP_TYPES } from '@/lib/location-data';
import { hasSexBreakdown } from '@/lib/sex-counts';
import { useSettings } from '@/components/SettingsProvider';

const PAGE_SIZE = 50;

interface Industry {
  id: string;
  establishmentName: string;
  sector: string;
  subSector: string | null;
  subCity: string;
  area: string;
  specificAddress: string;
  licenseNumber: string | null;
  ownershipType: string;
  hasEia: boolean;
  hasEmp: boolean;
  hasEa: boolean;
  eiaApprovalDate: string | null;
  empApprovalDate: string | null;
  eaApprovalDate: string | null;
  currentStatus: string;
  employeeCount: number;
  maleEmployees: number;
  femaleEmployees: number;
  startupCapital: number | null;
  contactName: string;
  contactPhone: string;
  customAnswers?: Record<string, string> | null;
  surveyorName: string | null;
  createdAt: string;
  updatedAt: string;
}

interface EditForm {
  establishmentName: string;
  sector: string;
  subSector: string;
  subCity: string;
  area: string;
  specificAddress: string;
  licenseNumber: string;
  ownershipType: string;
  hasEia: string;
  hasEmp: string;
  hasEa: string;
  eiaApprovalDate: string;
  empApprovalDate: string;
  eaApprovalDate: string;
  currentStatus: string;
  employeeCount: string;
  maleEmployees: string;
  femaleEmployees: string;
  startupCapital: string;
  contactName: string;
  contactPhone: string;
}

interface IndustryListProps {
  refreshTrigger: number;
}

const fmtDate = (d: string) => new Date(d).toLocaleDateString('en-GB');
const fmtCapital = (v: number | null) => (v != null ? v.toLocaleString('en-US') : '—');

// Selectable table columns (fixed: row number + actions)
const INDUSTRY_COLUMNS: ColumnDef[] = [
  { key: 'establishment', label: 'Establishment' },
  { key: 'sector', label: 'Sector' },
  { key: 'subSector', label: 'Sub-Sector' },
  { key: 'subCity', label: 'Sub-City' },
  { key: 'werreda', label: 'Werreda' },
  { key: 'licenseNo', label: 'License No' },
  { key: 'ownership', label: 'Ownership' },
  { key: 'eia', label: 'EIA / EMP / EA' },
  { key: 'status', label: 'Status' },
  { key: 'employees', label: 'Employees' },
  { key: 'capital', label: 'Capital (ETB)' },
  { key: 'contact', label: 'Contact' },
  { key: 'surveyor', label: 'Surveyor' },
  { key: 'collected', label: 'Collected' },
];

export default function IndustryList({ refreshTrigger }: IndustryListProps) {
  const colVis = useColumnVisibility('industry-records', INDUSTRY_COLUMNS);
  const { toast } = useToast();
  const { subCities, sectors, areasFor, subSectorsFor } = useSettings();
  const [data, setData] = useState<Industry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterSubCity, setFilterSubCity] = useState('');
  const [filterArea, setFilterArea] = useState('');
  const [filterSector, setFilterSector] = useState('');
  const [filterSubSector, setFilterSubSector] = useState('');
  const [areas, setAreas] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [viewItem, setViewItem] = useState<Industry | null>(null);
  const [editItem, setEditItem] = useState<Industry | null>(null);
  const [editForm, setEditForm] = useState<EditForm | null>(null);
  const [editAreas, setEditAreas] = useState<string[]>([]);
  // Admin-added custom questionnaire questions (Administration → Settings →
  // Survey / Industry Manage → "Add question") shown in the view / edit
  // dialogs. Empty while loading — the dialogs simply show no extra questions.
  const [customQs, setCustomQs] = useState<SurveyFieldConfig[]>([]);
  const [editCustom, setEditCustom] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    fetch('/api/settings/survey-fields')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('unavailable'))))
      .then((d) => {
        if (!cancelled && Array.isArray(d.fields)) {
          setCustomQs(d.fields.filter((f: SurveyFieldConfig) => f.custom && f.enabled));
        }
      })
      .catch(() => {
        // offline / unavailable — dialogs simply show no custom questions
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{success: number, failed: number, errors: string[]} | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (filterSubCity) params.set('subCity', filterSubCity);
      if (filterArea) params.set('area', filterArea);
      if (filterSector) params.set('sector', filterSector);
      if (filterSubSector) params.set('subSector', filterSubSector);
      params.set('page', String(page));
      params.set('limit', String(PAGE_SIZE));

      const res = await fetch(`/api/industries?${params}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setData(json.data);
      setTotal(json.total);
      setTotalPages(json.totalPages);
    } catch {
      toast({ title: 'Error', description: 'Failed to load data', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [search, filterSubCity, filterArea, filterSector, filterSubSector, page, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshTrigger]);

  const handleSubCityFilterChange = (value: string) => {
    setFilterSubCity(value);
    setFilterArea('');
    setPage(1);
    setAreas(value ? areasFor(value) : []);
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/industries/${deleteId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete');
      toast({ title: 'Deleted / Balleessame', description: 'Industry record deleted successfully' });
      fetchData();
    } catch {
      toast({ title: 'Error', description: 'Failed to delete record', variant: 'destructive' });
    } finally {
      setDeleting(false);
      setDeleteId(null);
    }
  };

  const openEdit = (item: Industry) => {
    setEditItem(item);
    setEditForm({
      establishmentName: item.establishmentName,
      sector: item.sector,
      subSector: item.subSector || '',
      subCity: item.subCity,
      area: item.area,
      specificAddress: item.specificAddress,
      licenseNumber: item.licenseNumber || '',
      ownershipType: item.ownershipType,
      hasEia: item.hasEia ? 'yes' : 'no',
      hasEmp: item.hasEmp ? 'yes' : 'no',
      hasEa: item.hasEa ? 'yes' : 'no',
      eiaApprovalDate: item.eiaApprovalDate ? item.eiaApprovalDate.slice(0, 10) : '',
      empApprovalDate: item.empApprovalDate ? item.empApprovalDate.slice(0, 10) : '',
      eaApprovalDate: item.eaApprovalDate ? item.eaApprovalDate.slice(0, 10) : '',
      currentStatus: item.currentStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      employeeCount: String(item.employeeCount),
      maleEmployees: String(item.maleEmployees || ''),
      femaleEmployees: String(item.femaleEmployees || ''),
      startupCapital: item.startupCapital != null ? String(item.startupCapital) : '',
      contactName: item.contactName,
      contactPhone: item.contactPhone,
    });
    setEditCustom((item.customAnswers as Record<string, string>) || {});
    setEditAreas(areasFor(item.subCity));
  };

  const handleSaveEdit = async () => {
    if (!editItem || !editForm) return;
    setSaving(true);
    try {
      const payload = {
        ...editForm,
        employeeCount: Number(editForm.employeeCount),
        maleEmployees: editForm.maleEmployees === '' ? 0 : Number(editForm.maleEmployees),
        femaleEmployees: editForm.femaleEmployees === '' ? 0 : Number(editForm.femaleEmployees),
        startupCapital: editForm.startupCapital === '' ? null : Number(editForm.startupCapital),
        hasEia: editForm.hasEia === 'yes',
        hasEmp: editForm.hasEmp === 'yes',
        hasEa: editForm.hasEa === 'yes',
        eiaApprovalDate: editForm.eiaApprovalDate || null,
        empApprovalDate: editForm.empApprovalDate || null,
        eaApprovalDate: editForm.eaApprovalDate || null,
        currentStatus: editForm.currentStatus,
        ...(customQs.length > 0 ? { customAnswers: sanitizeCustomAnswers(customQs, editCustom) } : {}),
      };
      const res = await fetch(`/api/industries/${editItem.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to save');
      }
      toast({ title: 'Saved / Nuusame', description: 'Record updated successfully' });
      setEditItem(null);
      setEditForm(null);
      fetchData();
    } catch (error) {
      toast({ title: 'Error', description: error instanceof Error ? error.message : 'Failed to save', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async (format: 'csv' | 'excel') => {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (filterSubCity) params.set('subCity', filterSubCity);
      if (filterArea) params.set('area', filterArea);
      if (filterSector) params.set('sector', filterSector);
      if (filterSubSector) params.set('subSector', filterSubSector);
      const res = await fetch(`/api/industries/export${format === 'excel' ? '/excel' : ''}?${params}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Export failed');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bishoftu_industry_survey_${new Date().toISOString().split('T')[0]}.${format === 'excel' ? 'xlsx' : 'csv'}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      toast({ title: 'Export Successful', description: `Downloaded ${format.toUpperCase()} file` });
    } catch (error) {
      toast({ title: 'Export Failed', description: error instanceof Error ? error.message : 'Failed to export', variant: 'destructive' });
    } finally {
      setExporting(false);
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportResult(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/industries/import', { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Import failed');
      setImportResult(json);
      toast({ title: 'Galmeessaa Keessaa / Import Complete', description: json.message });
      fetchData();
    } catch (error) {
      toast({ title: 'Import Failed', description: error instanceof Error ? error.message : 'Check file format', variant: 'destructive' });
    } finally { setImporting(false); if (fileInputRef.current) fileInputRef.current.value = ''; }
  };

  const actionButtons = (item: Industry) => (
    <>
      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setViewItem(item)} title="View">
        <Eye className="h-3.5 w-3.5" />
      </Button>
      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEdit(item)} title="Edit">
        <Pencil className="h-3.5 w-3.5 text-blue-600" />
      </Button>
      <Button variant="ghost" size="icon" className="h-7 w-7 text-red-500 hover:text-red-600 hover:bg-red-50" onClick={() => setDeleteId(item.id)} title="Delete">
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    </>
  );

  const startIndex = (page - 1) * PAGE_SIZE;

  return (
    <div className="space-y-3 sm:space-y-4">
      <Card>
        <CardHeader className="pb-2 sm:pb-3">
          <CardTitle className="flex items-center justify-between gap-2 text-base sm:text-lg">
            <span className="flex items-center gap-2">
              <Factory className="h-5 w-5 text-teal-600" />
              Industry Records / Galmee Indastrii
            </span>
            <Badge variant="secondary" className="shrink-0 bg-teal-100 text-teal-700 text-xs sm:text-sm">
              {total} record{total !== 1 ? 's' : ''}
            </Badge>
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">View and manage all collected industry survey data</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5 sm:space-y-3">
          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search name, address, license, contact..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="pl-9 text-sm sm:text-base"
            />
          </div>

          {/* Filters */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 sm:gap-2">
            <Select value={filterSector || undefined} onValueChange={(v) => { setFilterSector(v === 'all' ? '' : v); setFilterSubSector(''); setPage(1); }}>
              <SelectTrigger className="text-xs sm:text-sm"><SelectValue placeholder="All sectors" /></SelectTrigger>
              <SelectContent className="max-h-64">
                <SelectItem value="all">All sectors</SelectItem>
                {sectors.map((s) => (<SelectItem key={s} value={s}>{s}</SelectItem>))}
              </SelectContent>
            </Select>
            <Select value={filterSubSector || undefined} onValueChange={(v) => { setFilterSubSector(v === 'all' ? '' : v); setPage(1); }} disabled={!filterSector}>
              <SelectTrigger className="text-xs sm:text-sm"><SelectValue placeholder={filterSector ? 'All sub-sectors' : 'Select sector first'} /></SelectTrigger>
              <SelectContent className="max-h-64">
                <SelectItem value="all">All sub-sectors</SelectItem>
                {subSectorsFor(filterSector).map((s) => (<SelectItem key={s} value={s}>{s}</SelectItem>))}
              </SelectContent>
            </Select>
            <Select value={filterSubCity || undefined} onValueChange={(v) => { handleSubCityFilterChange(v === 'all' ? '' : v); }}>
              <SelectTrigger className="text-xs sm:text-sm"><SelectValue placeholder="All sub-cities" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All sub-cities</SelectItem>
                {subCities.map((sc) => (<SelectItem key={sc.name} value={sc.name}>{sc.name}</SelectItem>))}
              </SelectContent>
            </Select>
            <Select value={filterArea || undefined} onValueChange={(v) => { setFilterArea(v === 'all' ? '' : v); setPage(1); }} disabled={!filterSubCity}>
              <SelectTrigger className="text-xs sm:text-sm"><SelectValue placeholder={filterSubCity ? 'All woredas' : 'Select sub-city first'} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All woredas</SelectItem>
                {areas.map((a) => (<SelectItem key={a} value={a}>{a}</SelectItem>))}
              </SelectContent>
            </Select>
          </div>

          {/* Export / Import buttons */}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => handleExport('csv')} disabled={exporting} className="flex-1 text-xs sm:text-sm">
              <Download className="h-3.5 w-3.5" /> CSV
            </Button>
            <Button variant="outline" size="sm" onClick={() => handleExport('excel')} disabled={exporting} className="flex-1 text-xs sm:text-sm">
              <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
            </Button>
            <Button variant="outline" size="sm" onClick={() => setShowImport(true)} className="flex-1 text-xs sm:text-sm">
              <Upload className="h-3.5 w-3.5" /> Import
            </Button>
            <ColumnVisibilityMenu columns={INDUSTRY_COLUMNS} visibility={colVis} label="Industry" />
            <Button variant="outline" size="sm" onClick={fetchData} disabled={loading} className="shrink-0">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Records List */}
      {loading ? (
        <div className="space-y-2">
          {[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
      ) : data.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Factory className="mb-3 h-10 w-10 text-muted-foreground/40" />
            <p className="text-sm font-medium text-muted-foreground">No industry records found</p>
            <p className="mt-1 text-xs text-muted-foreground/70">Collect a survey, import Excel, or adjust your filters</p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Desktop: full data table */}
          <Card className="hidden md:block overflow-hidden">
            <CardContent className="px-0 py-0">
              <Table className="text-xs [&_td]:px-2.5 [&_td]:py-2">
                <TableHeader>
                  <TableRow className="border-b bg-gradient-to-r from-slate-50 via-teal-50/60 to-slate-50 hover:bg-none">
                    <TableHead className="w-10 text-center font-semibold text-teal-900/60">##</TableHead>
                    {colVis.isVisible('establishment') && (<TableHead className="font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">Establishment</TableHead>)}
                    {colVis.isVisible('sector') && (<TableHead className="font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">Sector</TableHead>)}
                    {colVis.isVisible('subSector') && (<TableHead className="font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">Sub-Sector</TableHead>)}
                    {colVis.isVisible('subCity') && (<TableHead className="font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">Sub-City</TableHead>)}
                    {colVis.isVisible('werreda') && (<TableHead className="font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">Werreda</TableHead>)}
                    {colVis.isVisible('licenseNo') && (<TableHead className="font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">License No</TableHead>)}
                    {colVis.isVisible('ownership') && (<TableHead className="font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">Ownership</TableHead>)}
                    {colVis.isVisible('eia') && (<TableHead className="font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">EIA / EMP / EA</TableHead>)}
                    {colVis.isVisible('status') && (<TableHead className="font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">Status</TableHead>)}
                    {colVis.isVisible('employees') && (<TableHead className="text-center font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">Employees</TableHead>)}
                    {colVis.isVisible('capital') && (<TableHead className="text-right font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">Capital (ETB)</TableHead>)}
                    {colVis.isVisible('contact') && (<TableHead className="font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">Contact</TableHead>)}
                    {colVis.isVisible('surveyor') && (<TableHead className="font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">Surveyor</TableHead>)}
                    {colVis.isVisible('collected') && (<TableHead className="font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">Collected</TableHead>)}
                    <TableHead className="text-center font-semibold uppercase tracking-wider text-[10px] text-teal-900/60">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.map((item, i) => (
                    <TableRow key={item.id} className="hover:bg-teal-50/40 transition-colors">
                      <TableCell className="text-center text-muted-foreground/70">{startIndex + i + 1}</TableCell>
                      {colVis.isVisible('establishment') && (
                        <TableCell className="max-w-[200px]">
                          <p className="truncate font-semibold text-foreground" title={item.establishmentName}>{item.establishmentName}</p>
                          <p className="truncate text-[10px] text-muted-foreground" title={item.specificAddress}>
                            <span className="inline-flex items-center gap-0.5"><MapPin className="h-2.5 w-2.5" />{item.specificAddress}</span>
                          </p>
                        </TableCell>
                      )}
                      {colVis.isVisible('sector') && (
                        <TableCell className="max-w-[130px]">
                          <Badge variant="outline" className="max-w-full truncate bg-teal-50 text-[10px] font-normal text-teal-700" title={item.sector}>{item.sector}</Badge>
                        </TableCell>
                      )}
                      {colVis.isVisible('subSector') && (
                        <TableCell className="max-w-[130px]">
                          {item.subSector ? (
                            <Badge variant="outline" className="max-w-full truncate bg-teal-50/60 text-[10px] font-normal text-teal-600" title={item.subSector}>{item.subSector}</Badge>
                          ) : (
                            <span className="text-[10px] text-muted-foreground/60">—</span>
                          )}
                        </TableCell>
                      )}
                      {colVis.isVisible('subCity') && (<TableCell className="whitespace-nowrap">{item.subCity}</TableCell>)}
                      {colVis.isVisible('werreda') && (<TableCell className="whitespace-nowrap">{item.area}</TableCell>)}
                      {colVis.isVisible('licenseNo') && (<TableCell className="whitespace-nowrap font-mono text-[11px] text-muted-foreground">{item.licenseNumber || '—'}</TableCell>)}
                      {colVis.isVisible('ownership') && (<TableCell className="max-w-[110px] truncate text-muted-foreground" title={item.ownershipType}>{item.ownershipType}</TableCell>)}
                      {colVis.isVisible('eia') && (
                        <TableCell className="whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <span className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${item.hasEia ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-400'}`}>EIA {item.hasEia ? '✓' : '✗'}</span>
                            <span className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${item.hasEmp ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-400'}`}>EMP {item.hasEmp ? '✓' : '✗'}</span>
                            <span className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${item.hasEa ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-400'}`}>EA {item.hasEa ? '✓' : '✗'}</span>
                          </div>
                          {(item.hasEia && item.eiaApprovalDate) || (item.hasEmp && item.empApprovalDate) || (item.hasEa && item.eaApprovalDate) ? (
                            <p className="mt-0.5 text-[10px] leading-tight text-muted-foreground">
                              {item.hasEia && item.eiaApprovalDate && <span>EIA {fmtDate(item.eiaApprovalDate)}</span>}
                              {item.hasEmp && item.empApprovalDate && <span>{item.hasEia && item.eiaApprovalDate ? ' · ' : ''}EMP {fmtDate(item.empApprovalDate)}</span>}
                              {item.hasEa && item.eaApprovalDate && <span>{(item.hasEia && item.eiaApprovalDate) || (item.hasEmp && item.empApprovalDate) ? ' · ' : ''}EA {fmtDate(item.eaApprovalDate)}</span>}
                            </p>
                          ) : null}
                        </TableCell>
                      )}
                      {colVis.isVisible('status') && (
                        <TableCell className="whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${item.currentStatus === 'INACTIVE' ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${item.currentStatus === 'INACTIVE' ? 'bg-amber-500' : 'bg-green-500'}`} />
                            {item.currentStatus === 'INACTIVE' ? 'Inactive' : 'Active'}
                          </span>
                        </TableCell>
                      )}
                      {colVis.isVisible('employees') && (
                        <TableCell className="text-center">
                          <span className="inline-flex h-6 min-w-[28px] items-center justify-center rounded-full bg-teal-100 px-1.5 text-xs font-semibold text-teal-700">{item.employeeCount}</span>
                          {hasSexBreakdown(item.maleEmployees, item.femaleEmployees) && (
                            <p className="mt-0.5 text-[10px] leading-tight text-muted-foreground"><span className="font-medium text-sky-600">M {item.maleEmployees}</span> · <span className="font-medium text-pink-600">F {item.femaleEmployees}</span></p>
                          )}
                        </TableCell>
                      )}
                      {colVis.isVisible('capital') && (<TableCell className="text-right tabular-nums font-medium">{fmtCapital(item.startupCapital)}</TableCell>)}
                      {colVis.isVisible('contact') && (
                        <TableCell className="whitespace-nowrap">
                          <p className="truncate max-w-[110px] font-medium" title={item.contactName}>{item.contactName}</p>
                          <a href={`tel:${item.contactPhone}`} className="text-[11px] font-medium text-teal-600 hover:underline">{item.contactPhone}</a>
                        </TableCell>
                      )}
                      {colVis.isVisible('surveyor') && (<TableCell className="max-w-[90px] truncate text-muted-foreground" title={item.surveyorName || undefined}>{item.surveyorName || '—'}</TableCell>)}
                      {colVis.isVisible('collected') && (<TableCell className="whitespace-nowrap text-muted-foreground">{fmtDate(item.createdAt)}</TableCell>)}
                      <TableCell>
                        <div className="flex justify-center gap-0.5">{actionButtons(item)}</div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Mobile: enriched record cards */}
          <div className="space-y-2 md:hidden">
            {data.map((item, i) => (
              <Card key={item.id} className="overflow-hidden border-teal-100/80 transition-shadow hover:shadow-md">
                {/* slim gradient top edge */}
                <div className="h-1 bg-gradient-to-r from-teal-500 via-emerald-400 to-teal-500" />
                <CardContent className="p-3 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-md bg-teal-100 px-1 text-[10px] font-bold text-teal-700">{startIndex + i + 1}</span>
                        <p className="truncate text-sm font-semibold">{item.establishmentName}</p>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                        <Badge variant="outline" className="bg-teal-50 text-[10px] text-teal-700">{item.sector}</Badge>
                        {item.subSector && (
                          <Badge variant="outline" className="bg-teal-50/60 text-[10px] text-teal-600">{item.subSector}</Badge>
                        )}
                        <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${item.currentStatus === 'INACTIVE' ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${item.currentStatus === 'INACTIVE' ? 'bg-amber-500' : 'bg-green-500'}`} />
                          {item.currentStatus === 'INACTIVE' ? 'Inactive' : 'Active'}
                        </span>
                        <span className="inline-flex items-center gap-0.5"><MapPin className="h-3 w-3" />{item.subCity} — {item.area}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-0.5">{actionButtons(item)}</div>
                  </div>

                  {/* Stat tiles */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-lg bg-teal-50 px-2 py-1.5 text-center">
                      <p className="text-[9px] text-teal-600">Hojjetaa</p>
                      <p className="text-sm font-bold text-teal-700">{item.employeeCount}</p>
                      {hasSexBreakdown(item.maleEmployees, item.femaleEmployees) && (
                        <p className="text-[9px] leading-tight"><span className="font-medium text-sky-600">M {item.maleEmployees}</span> · <span className="font-medium text-pink-600">F {item.femaleEmployees}</span></p>
                      )}
                    </div>
                    <div className="rounded-lg bg-amber-50 px-2 py-1.5 text-center">
                      <p className="text-[9px] text-amber-600">Qabiyyee</p>
                      <p className="truncate text-[11px] font-semibold text-amber-700 leading-tight mt-0.5" title={item.startupCapital != null ? String(item.startupCapital) : undefined}>{fmtCapital(item.startupCapital)}</p>
                    </div>
                    <div className="rounded-lg bg-purple-50 px-2 py-1.5 text-center">
                      <p className="text-[9px] text-purple-600">Abbaa Qabuu</p>
                      <p className="truncate text-[11px] font-semibold text-purple-700 leading-tight mt-0.5" title={item.ownershipType}>{item.ownershipType}</p>
                    </div>
                  </div>

                  {/* License + environmental compliance */}
                  <div className="flex items-center justify-between gap-2 border-t pt-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <FileBadge className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                      <p className="truncate font-mono text-[11px] text-muted-foreground">{item.licenseNumber || '—'}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-0.5">
                      <div className="flex gap-1">
                        <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${item.hasEia ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-400'}`}>
                          {item.hasEia ? <Check className="h-2.5 w-2.5" /> : <X className="h-2.5 w-2.5" />} EIA
                        </span>
                        <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${item.hasEmp ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-400'}`}>
                          {item.hasEmp ? <Check className="h-2.5 w-2.5" /> : <X className="h-2.5 w-2.5" />} EMP
                        </span>
                        <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${item.hasEa ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-400'}`}>
                          {item.hasEa ? <Check className="h-2.5 w-2.5" /> : <X className="h-2.5 w-2.5" />} EA
                        </span>
                      </div>
                      {(item.hasEia && item.eiaApprovalDate) || (item.hasEmp && item.empApprovalDate) || (item.hasEa && item.eaApprovalDate) ? (
                        <p className="text-[9px] leading-tight text-muted-foreground">
                          {item.hasEia && item.eiaApprovalDate && <span>EIA {fmtDate(item.eiaApprovalDate)}</span>}
                          {item.hasEmp && item.empApprovalDate && <span>{item.hasEia && item.eiaApprovalDate ? ' · ' : ''}EMP {fmtDate(item.empApprovalDate)}</span>}
                          {item.hasEa && item.eaApprovalDate && <span>{(item.hasEia && item.eiaApprovalDate) || (item.hasEmp && item.empApprovalDate) ? ' · ' : ''}EA {fmtDate(item.eaApprovalDate)}</span>}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {/* Contact row */}
                  <div className="flex items-center justify-between gap-2 border-t pt-2">
                    <div className="min-w-0">
                      <p className="text-[9px] uppercase tracking-wide text-muted-foreground">Contact</p>
                      <p className="truncate text-[11px] font-medium">{item.contactName}</p>
                    </div>
                    <a href={`tel:${item.contactPhone}`} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2 py-1 text-[11px] font-medium text-teal-700 active:bg-teal-100">
                      <Phone className="h-3 w-3" /> {item.contactPhone}
                    </a>
                  </div>

                  <p className="text-[10px] text-muted-foreground/60 text-right">
                    {item.surveyorName && <span>{item.surveyorName} &middot; </span>}
                    {fmtDate(item.createdAt)}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-sm text-muted-foreground">Fuula / Page {page} of {totalPages}</span>
          <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}

      {/* View Dialog */}
      <Dialog open={!!viewItem} onOpenChange={(open) => !open && setViewItem(null)}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg p-0 gap-0">
          {viewItem && (
            <>
              {/* Gradient header with watermark */}
              <div className="relative overflow-hidden bg-gradient-to-br from-teal-600 via-teal-700 to-emerald-700 px-5 pt-6 pb-5 rounded-t-lg">
                <Factory className="absolute -right-3 -top-4 h-28 w-28 rotate-12 text-white/10" />
                <Factory className="absolute right-16 top-8 h-14 w-14 -rotate-6 text-white/10" />
                <DialogHeader>
                  <DialogTitle className="pr-8 text-lg font-bold text-white leading-tight">{viewItem.establishmentName}</DialogTitle>
                  <DialogDescription className="mt-1.5 flex flex-wrap items-center gap-1.5 text-teal-50 text-xs">
                    <span className="rounded-full bg-white/15 px-2 py-0.5 backdrop-blur-sm">{viewItem.sector}</span>
                    {viewItem.subSector && (
                      <span className="rounded-full bg-white/15 px-2 py-0.5 backdrop-blur-sm">{viewItem.subSector}</span>
                    )}
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 backdrop-blur-sm font-semibold ${viewItem.currentStatus === 'INACTIVE' ? 'bg-amber-400/25 text-amber-100' : 'bg-white/15'}`}>
                      {viewItem.currentStatus === 'INACTIVE' ? 'Inactive' : 'Active'}
                    </span>
                    <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" />{viewItem.area} &middot; {viewItem.subCity}</span>
                  </DialogDescription>
                </DialogHeader>
              </div>

              <div className="px-5 py-4 space-y-4">
                {/* Stat tiles */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-teal-100 bg-teal-50 p-2.5 text-center">
                    <p className="text-[10px] font-medium text-teal-600">Hojjetaa / Employees</p>
                    <p className="mt-0.5 text-xl font-bold text-teal-700">{viewItem.employeeCount}</p>
                    {hasSexBreakdown(viewItem.maleEmployees, viewItem.femaleEmployees) ? (
                      <p className="mt-0.5 text-[11px] font-medium"><span className="text-sky-600">Male {viewItem.maleEmployees}</span> · <span className="text-pink-600">Female {viewItem.femaleEmployees}</span></p>
                    ) : (
                      <p className="mt-0.5 text-[10px] text-muted-foreground">Sex not recorded</p>
                    )}
                  </div>
                  <div className="rounded-xl border border-amber-100 bg-amber-50 p-2.5 text-center">
                    <p className="text-[10px] font-medium text-amber-600">Qabiyyee / Capital</p>
                    <p className="mt-0.5 truncate text-sm font-bold text-amber-700" title={viewItem.startupCapital != null ? String(viewItem.startupCapital) : undefined}>
                      {viewItem.startupCapital != null ? `${viewItem.startupCapital.toLocaleString()} ETB` : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-blue-100 bg-blue-50 p-2.5 text-center">
                    <p className="text-[10px] font-medium text-blue-600">Abbaa Qabuu / Ownership</p>
                    <p className="mt-1 truncate text-xs font-bold text-blue-700 leading-tight" title={viewItem.ownershipType}>{viewItem.ownershipType}</p>
                  </div>
                  <div className="rounded-xl border border-purple-100 bg-purple-50 p-2.5 text-center">
                    <p className="text-[10px] font-medium text-purple-600">Naannoo / Environment</p>
                    <div className="mt-1.5 flex items-center justify-center gap-1">
                      <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${viewItem.hasEia ? 'bg-green-100 text-green-700' : 'bg-white text-slate-400'}`}>
                        {viewItem.hasEia ? <Check className="h-2.5 w-2.5" /> : <X className="h-2.5 w-2.5" />} EIA
                      </span>
                      <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${viewItem.hasEmp ? 'bg-green-100 text-green-700' : 'bg-white text-slate-400'}`}>
                        {viewItem.hasEmp ? <Check className="h-2.5 w-2.5" /> : <X className="h-2.5 w-2.5" />} EMP
                      </span>
                    </div>
                  </div>
                </div>

                {/* License */}
                <div className="flex items-center gap-2.5 rounded-lg border bg-muted/40 p-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-600">
                    <FileBadge className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-medium text-muted-foreground">Lakofsaa Eyyeema / License No.</p>
                    <p className="truncate font-mono text-sm font-semibold">{viewItem.licenseNumber || '—'}</p>
                  </div>
                </div>

                {/* Address */}
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5">
                    <div className="h-1 w-1 rounded-full bg-teal-500" />
                    <h4 className="text-xs font-bold uppercase tracking-wide text-teal-700">Baka Addaa / Address</h4>
                  </div>
                  <p className="rounded-lg border border-dashed bg-muted/30 p-3 text-sm leading-relaxed text-foreground/80">{viewItem.specificAddress}</p>
                </div>

                {/* Environmental compliance detail */}
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5">
                    <div className="h-1 w-1 rounded-full bg-green-500" />
                    <h4 className="text-xs font-bold uppercase tracking-wide text-green-700">Eyyaama Naannoo / Environmental Compliance</h4>
                  </div>
                  <div className="rounded-lg border space-y-0 divide-y">
                    <div className="flex items-center justify-between px-3 py-2.5">
                      <span className="text-xs text-muted-foreground">EIA — Environmental Impact Assessment</span>
                      <span className="flex items-center gap-2">
                        {viewItem.eiaApprovalDate && <span className="text-[10px] text-muted-foreground">{fmtDate(viewItem.eiaApprovalDate)}</span>}
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${viewItem.hasEia ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-500'}`}>
                          {viewItem.hasEia ? <><Check className="h-3 w-3" /> Yes / Eyee</> : <><X className="h-3 w-3" /> No / Lakki</>}
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2.5">
                      <span className="text-xs text-muted-foreground">EMP — Environmental Management Plan</span>
                      <span className="flex items-center gap-2">
                        {viewItem.empApprovalDate && <span className="text-[10px] text-muted-foreground">{fmtDate(viewItem.empApprovalDate)}</span>}
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${viewItem.hasEmp ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-500'}`}>
                          {viewItem.hasEmp ? <><Check className="h-3 w-3" /> Yes / Eyee</> : <><X className="h-3 w-3" /> No / Lakki</>}
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2.5">
                      <span className="text-xs text-muted-foreground">EA — Environmental Audit</span>
                      <span className="flex items-center gap-2">
                        {viewItem.eaApprovalDate && <span className="text-[10px] text-muted-foreground">{fmtDate(viewItem.eaApprovalDate)}</span>}
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${viewItem.hasEa ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-500'}`}>
                          {viewItem.hasEa ? <><Check className="h-3 w-3" /> Yes / Eyee</> : <><X className="h-3 w-3" /> No / Lakki</>}
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2.5">
                      <span className="text-xs text-muted-foreground">Haala Ammaa / Current Status</span>
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${viewItem.currentStatus === 'INACTIVE' ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700'}`}>
                        {viewItem.currentStatus === 'INACTIVE' ? 'Inactive' : 'Active'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Admin-added custom questions + stored answers */}
                <CustomQuestionViewRows fields={customQs} answers={viewItem.customAnswers ?? null} />

                {/* Contact */}
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5">
                    <div className="h-1 w-1 rounded-full bg-blue-500" />
                    <h4 className="text-xs font-bold uppercase tracking-wide text-blue-700">Odeeffannoo Quunnamtii / Contact</h4>
                  </div>
                  <div className="rounded-lg border space-y-0 divide-y">
                    <div className="flex items-center justify-between px-3 py-2.5">
                      <span className="text-xs text-muted-foreground">Nama Quunnamtu / Contact Person</span>
                      <span className="text-sm font-semibold">{viewItem.contactName}</span>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2.5">
                      <span className="text-xs text-muted-foreground">Bilbila / Phone</span>
                      <a href={`tel:${viewItem.contactPhone}`} className="inline-flex items-center gap-1 text-sm font-semibold text-teal-600 hover:underline">
                        <Phone className="h-3 w-3" />{viewItem.contactPhone}
                      </a>
                    </div>
                  </div>
                </div>

                {/* Footer / Surveyor */}
                <div className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2.5">
                  <span className="text-[10px] text-muted-foreground">Sakatta&#39;aa / Surveyor</span>
                  <span className="text-xs font-medium">{viewItem.surveyorName || '—'}</span>
                  <span className="text-[10px] text-muted-foreground">{fmtDate(viewItem.createdAt)}</span>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={!!editItem} onOpenChange={(open) => !open && setEditItem(null)}>
        <DialogContent className="max-h-[85dvh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Pencil className="h-4 w-4 text-teal-600" />
              Edit Industry Record
            </DialogTitle>
            <DialogDescription>Update establishment information</DialogDescription>
          </DialogHeader>
          {editForm && (
            <div className="space-y-4 pt-2">
              {/* Establishment */}
              <div className="space-y-3 rounded-lg border p-3">
                <h4 className="flex items-center gap-1.5 text-sm font-semibold text-teal-700">
                  <Factory className="h-3.5 w-3.5" /> Odeeffannoo Indastrii / Establishment
                </h4>
                <div className="space-y-2">
                  <Label htmlFor="edit-name" className="text-xs">Establishment Name / Maqaa Indastrii <span className="text-red-500">*</span></Label>
                  <Input id="edit-name" value={editForm.establishmentName} onChange={(e) => setEditForm({ ...editForm, establishmentName: e.target.value })} className="text-sm" />
                </div>
                <div className="space-y-2">
                  <Label className="text-xs">Sector / Goossa <span className="text-red-500">*</span></Label>
                  <Select value={editForm.sector} onValueChange={(v) => setEditForm({ ...editForm, sector: v, subSector: '' })}>
                    <SelectTrigger className="text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent className="max-h-64">{sectors.map((s) => (<SelectItem key={s} value={s}>{s}</SelectItem>))}</SelectContent>
                  </Select>
                </div>
                {subSectorsFor(editForm.sector).length > 0 && (
                  <div className="space-y-2">
                    <Label className="text-xs">Sub-Sector / Goossa Xiqqaa</Label>
                    <Select
                      value={editForm.subSector || 'none'}
                      onValueChange={(v) => setEditForm({ ...editForm, subSector: v === 'none' ? '' : v })}
                    >
                      <SelectTrigger className="text-sm"><SelectValue placeholder="Select / Filadhu" /></SelectTrigger>
                      <SelectContent className="max-h-64">
                        <SelectItem value="none">None / Hin qabu</SelectItem>
                        {subSectorsFor(editForm.sector).map((s) => (<SelectItem key={s} value={s}>{s}</SelectItem>))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label className="text-xs">Sub-City / Kututtaa Maggalaa <span className="text-red-500">*</span></Label>
                    <Select value={editForm.subCity} onValueChange={(v) => { setEditForm({ ...editForm, subCity: v, area: '' }); setEditAreas(areasFor(v)); }}>
                      <SelectTrigger className="text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>{subCities.map((sc) => (<SelectItem key={sc.name} value={sc.name}>{sc.name}</SelectItem>))}</SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs">Werreda <span className="text-red-500">*</span></Label>
                    <Select value={editForm.area} onValueChange={(v) => setEditForm({ ...editForm, area: v })}>
                      <SelectTrigger className="text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>{editAreas.map((a) => (<SelectItem key={a} value={a}>{a}</SelectItem>))}</SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-address" className="text-xs">Specific Address / Baka Addaa <span className="text-red-500">*</span></Label>
                  <Input id="edit-address" value={editForm.specificAddress} onChange={(e) => setEditForm({ ...editForm, specificAddress: e.target.value })} className="text-sm" />
                </div>
              </div>

              {/* Registration & size */}
              <div className="space-y-3 rounded-lg border p-3">
                <h4 className="flex items-center gap-1.5 text-sm font-semibold text-blue-700">
                  <FileBadge className="h-3.5 w-3.5" /> Galmee fi Safiisaa / Registration &amp; Size
                </h4>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="edit-license" className="text-xs">License Number</Label>
                    <Input id="edit-license" value={editForm.licenseNumber} onChange={(e) => setEditForm({ ...editForm, licenseNumber: e.target.value })} className="text-sm" />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs">Ownership Type <span className="text-red-500">*</span></Label>
                    <Select value={editForm.ownershipType} onValueChange={(v) => setEditForm({ ...editForm, ownershipType: v })}>
                      <SelectTrigger className="text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>{OWNERSHIP_TYPES.map((t) => (<SelectItem key={t} value={t}>{t}</SelectItem>))}</SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="edit-employees" className="text-xs">Employee Count <span className="text-red-500">*</span></Label>
                    <Input id="edit-employees" type="number" min="0" value={editForm.employeeCount} onChange={(e) => setEditForm({ ...editForm, employeeCount: e.target.value })} className="text-sm" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-capital" className="text-xs">Startup Capital (ETB)</Label>
                    <Input id="edit-capital" type="number" min="0" value={editForm.startupCapital} onChange={(e) => setEditForm({ ...editForm, startupCapital: e.target.value })} className="text-sm" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="edit-male-employees" className="text-xs">Male Employees</Label>
                    <Input id="edit-male-employees" type="number" min="0" value={editForm.maleEmployees} onChange={(e) => setEditForm({ ...editForm, maleEmployees: e.target.value })} className="text-sm" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-female-employees" className="text-xs">Female Employees</Label>
                    <Input id="edit-female-employees" type="number" min="0" value={editForm.femaleEmployees} onChange={(e) => setEditForm({ ...editForm, femaleEmployees: e.target.value })} className="text-sm" />
                  </div>
                </div>
              </div>

              {/* Environment */}
              <div className="space-y-3 rounded-lg border p-3">
                <h4 className="flex items-center gap-1.5 text-sm font-semibold text-green-700">
                  <Leaf className="h-3.5 w-3.5" /> Naannoo / Environment
                </h4>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label className="text-xs">EIA — Impact Assessment</Label>
                    <Select value={editForm.hasEia} onValueChange={(v) => setEditForm({ ...editForm, hasEia: v })}>
                      <SelectTrigger className="text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="yes">Yes / Eyee</SelectItem>
                        <SelectItem value="no">No / Lakki</SelectItem>
                      </SelectContent>
                    </Select>
                    {editForm.hasEia === 'yes' && (
                      <div className="space-y-2">
                        <Label htmlFor="edit-eia-date" className="text-xs">EIA Date of Approval</Label>
                        <Input id="edit-eia-date" type="date" value={editForm.eiaApprovalDate} onChange={(e) => setEditForm({ ...editForm, eiaApprovalDate: e.target.value })} className="text-sm" />
                      </div>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs">EMP — Management Plan</Label>
                    <Select value={editForm.hasEmp} onValueChange={(v) => setEditForm({ ...editForm, hasEmp: v })}>
                      <SelectTrigger className="text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="yes">Yes / Eyee</SelectItem>
                        <SelectItem value="no">No / Lakki</SelectItem>
                      </SelectContent>
                    </Select>
                    {editForm.hasEmp === 'yes' && (
                      <div className="space-y-2">
                        <Label htmlFor="edit-emp-date" className="text-xs">EMP Date of Approval</Label>
                        <Input id="edit-emp-date" type="date" value={editForm.empApprovalDate} onChange={(e) => setEditForm({ ...editForm, empApprovalDate: e.target.value })} className="text-sm" />
                      </div>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs">EA — Environmental Audit</Label>
                    <Select value={editForm.hasEa} onValueChange={(v) => setEditForm({ ...editForm, hasEa: v })}>
                      <SelectTrigger className="text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="yes">Yes / Eyee</SelectItem>
                        <SelectItem value="no">No / Lakki</SelectItem>
                      </SelectContent>
                    </Select>
                    {editForm.hasEa === 'yes' && (
                      <div className="space-y-2">
                        <Label htmlFor="edit-ea-date" className="text-xs">EA Date of Approval</Label>
                        <Input id="edit-ea-date" type="date" value={editForm.eaApprovalDate} onChange={(e) => setEditForm({ ...editForm, eaApprovalDate: e.target.value })} className="text-sm" />
                      </div>
                    )}
                  </div>
                </div>
                <div className="space-y-2">
                  <Label className="text-xs">Current Status / Haala Ammaa</Label>
                  <div className="flex gap-2">
                    <label className={`flex flex-1 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${editForm.currentStatus === 'ACTIVE' ? 'border-teal-500 bg-teal-50 font-medium text-teal-800' : 'text-muted-foreground'}`}>
                      <input type="radio" name="edit-current-status" value="ACTIVE" checked={editForm.currentStatus === 'ACTIVE'} onChange={() => setEditForm({ ...editForm, currentStatus: 'ACTIVE' })} className="accent-teal-700" />
                      Active
                    </label>
                    <label className={`flex flex-1 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${editForm.currentStatus === 'INACTIVE' ? 'border-amber-500 bg-amber-50 font-medium text-amber-800' : 'text-muted-foreground'}`}>
                      <input type="radio" name="edit-current-status" value="INACTIVE" checked={editForm.currentStatus === 'INACTIVE'} onChange={() => setEditForm({ ...editForm, currentStatus: 'INACTIVE' })} className="accent-amber-600" />
                      Inactive
                    </label>
                  </div>
                </div>
              </div>

              {/* Admin-added custom questions — answers ride with the save payload */}
              {customQs.length > 0 && (
                <div className="space-y-3 rounded-lg border p-3">
                  <h4 className="flex items-center gap-1.5 text-sm font-semibold text-teal-700">
                    <ClipboardList className="h-3.5 w-3.5" /> Gaaffii Dabalataa / Additional Questions
                  </h4>
                  <CustomQuestionEditFields fields={customQs} value={editCustom} onChange={setEditCustom} />
                </div>
              )}

              {/* Contact */}
              <div className="space-y-3 rounded-lg border p-3">
                <h4 className="flex items-center gap-1.5 text-sm font-semibold text-purple-700">
                  <Phone className="h-3.5 w-3.5" /> Quunnamtii / Contact
                </h4>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="edit-contact" className="text-xs">Contact Person <span className="text-red-500">*</span></Label>
                    <Input id="edit-contact" value={editForm.contactName} onChange={(e) => setEditForm({ ...editForm, contactName: e.target.value })} className="text-sm" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-phone" className="text-xs">Contact Phone <span className="text-red-500">*</span></Label>
                    <Input id="edit-phone" type="tel" value={editForm.contactPhone} onChange={(e) => setEditForm({ ...editForm, contactPhone: e.target.value })} className="text-sm" />
                  </div>
                </div>
              </div>
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setEditItem(null)} size="sm">Cancel</Button>
            <Button onClick={handleSaveEdit} disabled={saving} size="sm" className="bg-teal-600 hover:bg-teal-700">
              {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}
              {saving ? 'Saving...' : 'Save Changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Record?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete this industry record. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={deleting} className="bg-red-600 hover:bg-red-700">
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Import Dialog */}
      <Dialog open={showImport} onOpenChange={(open) => { setShowImport(open); if (!open) setImportResult(null); }}>
        <DialogContent className="max-w-[95vw] sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5 text-teal-600" />
              <span>Galmeessaa Keessaa / Bulk Import</span>
            </DialogTitle>
            <DialogDescription>Import industry records from Excel file</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="rounded-lg border border-dashed border-teal-300 bg-teal-50/50 p-6 text-center">
              <Upload className="mx-auto h-10 w-10 text-teal-400" />
              <p className="mt-2 text-sm font-medium">Fiilii Excel Dabali / Drop Excel File</p>
              <p className="mt-1 text-xs text-muted-foreground">.xlsx files only</p>
              <input ref={fileInputRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleImport} />
              <Button variant="outline" size="sm" className="mt-3" onClick={() => fileInputRef.current?.click()} disabled={importing}>
                {importing ? <><Loader2 className="mr-1 h-4 w-4 animate-spin" /> Importing...</> : <><Upload className="mr-1 h-4 w-4" /> Select File</>}
              </Button>
            </div>
            <Button variant="outline" size="sm" className="w-full" onClick={() => window.open('/api/industries/import/template', '_blank')}>
              <Download className="mr-1 h-4 w-4" /> Download Template / Daawwii Mallatteessaa
            </Button>
            {importResult && (
              <div className={`rounded-lg border p-3 ${importResult.failed === 0 ? 'border-teal-200 bg-teal-50' : 'border-amber-200 bg-amber-50'}`}>
                <p className="text-sm font-semibold">
                  <span className="text-teal-700">{importResult.success} succeeded</span>
                  {importResult.failed > 0 && <span className="text-red-600 ml-2">{importResult.failed} failed</span>}
                </p>
                {importResult.errors.length > 0 && (
                  <div className="mt-2 max-h-24 overflow-y-auto">
                    {importResult.errors.slice(0, 10).map((err, i) => (
                      <p key={i} className="text-xs text-red-600">{err}</p>
                    ))}
                    {importResult.errors.length > 10 && <p className="text-xs text-muted-foreground">...and {importResult.errors.length - 10} more</p>}
                  </div>
                )}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
