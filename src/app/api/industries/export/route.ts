import { db } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { loadSurveyFields } from '@/lib/industry-survey-server';

// GET /api/industries/export — CSV export of industry records
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const subCity = searchParams.get('subCity');
    const area = searchParams.get('area');
    const sector = searchParams.get('sector');

    const where: Record<string, unknown> = {};
    if (subCity) where.subCity = subCity;
    if (area) where.area = area;
    if (sector) where.sector = sector;

    // Admin-added custom questions (Settings → Survey → Add question) ride
    // along as their own columns.
    const surveyFields = await loadSurveyFields();
    const customQs = surveyFields.filter((f) => f.custom && f.enabled);

    const industries = await db.industry.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    if (industries.length === 0) {
      return NextResponse.json({ error: 'No data to export' }, { status: 404 });
    }

    const headers = [
      'Establishment Name',
      'Sector',
      'Sub-Sector',
      'Sub-City',
      'Werreda',
      'Specific Address',
      'License Number',
      'Ownership Type',
      'EIA (Environmental Impact Assessment)',
      'EIA Date of Approval',
      'EMP (Environmental Management Plan)',
      'EMP Date of Approval',
      'EA (Environmental Audit)',
      'EA Date of Approval',
      'Current Status',
      'Employee Count',
      'Male Employees',
      'Female Employees',
      'Startup Capital (ETB)',
      'Contact Person',
      'Contact Phone',
      'Surveyor Name',
      'Date Collected',
      ...customQs.map((f) => f.labelEn),
    ];

    const isoDate = (d: Date | null) => (d ? d.toISOString().split('T')[0] : '');

    const rows = industries.map((ind) => [
      ind.establishmentName,
      ind.sector,
      ind.subSector || '',
      ind.subCity,
      ind.area,
      ind.specificAddress,
      ind.licenseNumber || '',
      ind.ownershipType,
      ind.hasEia ? 'Yes' : 'No',
      isoDate(ind.eiaApprovalDate),
      ind.hasEmp ? 'Yes' : 'No',
      isoDate(ind.empApprovalDate),
      ind.hasEa ? 'Yes' : 'No',
      isoDate(ind.eaApprovalDate),
      ind.currentStatus === 'INACTIVE' ? 'Inactive' : 'Active',
      ind.employeeCount,
      ind.maleEmployees,
      ind.femaleEmployees,
      ind.startupCapital != null ? ind.startupCapital : '',
      ind.contactName,
      ind.contactPhone,
      ind.surveyorName || '',
      ind.createdAt.toISOString().split('T')[0],
      ...customQs.map((f) => {
        const ca = (ind.customAnswers ?? {}) as Record<string, unknown>;
        return ca[f.key] != null ? String(ca[f.key]) : '';
      }),
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map((row) =>
        row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      ),
    ].join('\n');

    return new NextResponse(csvContent, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="bishoftu_industry_survey_${new Date().toISOString().split('T')[0]}.csv"`,
      },
    });
  } catch (error) {
    console.error('Error exporting industry data:', error);
    return NextResponse.json({ error: 'Failed to export data' }, { status: 500 });
  }
}
