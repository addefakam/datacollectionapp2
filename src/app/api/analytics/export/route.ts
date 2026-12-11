import { requireAdmin } from '@/lib/api-auth';
import { getAnalyticsOverview } from '@/lib/analytics-overview';
import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';

// GET /api/analytics/export — Excel download of ALL the analysis shown on the
// admin Analytics dashboard (Administration → Analytics). One sheet per
// dashboard section, built from the same aggregation as the JSON overview so
// the workbook always matches what the interface displays. Admin-only: the
// Analytics tab sits in the admin-only Administration group.

const HEADER_FILL = 'FF0F766E';
const ALT_FILL = 'FFF0FDFA';
const TITLE_COLOR = 'FF0F766E';

type CellValue = string | number;

interface SheetSpec {
  name: string;
  title: string;
  headers: string[];
  widths: number[];
  rows: CellValue[][];
  /** Render the last row bold with a top border (totals row). */
  boldLastRow?: boolean;
}

function addSheet(wb: ExcelJS.Workbook, spec: SheetSpec, exportedAt: string): ExcelJS.Worksheet {
  const sheet = wb.addWorksheet(spec.name.slice(0, 31));

  // Title + subtitle
  const titleCell = sheet.getCell('A1');
  titleCell.value = spec.title;
  titleCell.font = { bold: true, size: 13, color: { argb: TITLE_COLOR }, name: 'Calibri' };
  const subCell = sheet.getCell('A2');
  subCell.value = `Dhibayyuu Sub-City · Bishoftu City Administration — exported ${exportedAt}`;
  subCell.font = { italic: true, size: 9, color: { argb: 'FF6B7280' }, name: 'Calibri' };
  sheet.getRow(3).height = 6;

  // Header row (row 4)
  const headerRowNum = 4;
  spec.headers.forEach((h, i) => {
    const cell = sheet.getCell(headerRowNum, i + 1);
    cell.value = h;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11, name: 'Calibri' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } } };
  });
  sheet.getRow(headerRowNum).height = 28;
  spec.widths.forEach((w, i) => {
    sheet.getColumn(i + 1).width = w;
  });

  // Data rows (row 5+), alternating fill
  spec.rows.forEach((r, idx) => {
    const rowNumber = headerRowNum + 1 + idx;
    const row = sheet.getRow(rowNumber);
    r.forEach((v, i) => {
      const cell = row.getCell(i + 1);
      cell.value = v;
      cell.font = { size: 10, name: 'Calibri' };
      cell.border = { bottom: { style: 'hair', color: { argb: 'FFE5E7EB' } } };
      cell.alignment = { vertical: 'middle', horizontal: typeof v === 'number' ? 'right' : 'left' };
      if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ALT_FILL } };
      }
    });
  });

  // Optional totals row styling
  if (spec.boldLastRow && spec.rows.length > 0) {
    const row = sheet.getRow(headerRowNum + spec.rows.length);
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { bold: true, size: 10, name: 'Calibri', color: { argb: TITLE_COLOR } };
      cell.border = { ...cell.border, top: { style: 'thin', color: { argb: 'FF0F766E' } } };
    });
  }

  sheet.views = [{ state: 'frozen', ySplit: 4 }];
  return sheet;
}

function addSectionHeading(sheet: ExcelJS.Worksheet, rowNum: number, text: string) {
  sheet.mergeCells(rowNum, 1, rowNum, 2);
  const cell = sheet.getCell(rowNum, 1);
  cell.value = text;
  cell.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' }, name: 'Calibri' };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF134E4A' } };
  cell.alignment = { vertical: 'middle', horizontal: 'left' };
  sheet.getRow(rowNum).height = 20;
}

function addMetricRow(sheetRef: ExcelJS.Worksheet, rowNum: number, label: string, value: CellValue, alt: boolean) {
  const row = sheetRef.getRow(rowNum);
  const a = row.getCell(1);
  a.value = label;
  a.font = { size: 10, name: 'Calibri' };
  a.alignment = { vertical: 'middle', horizontal: 'left' };
  const b = row.getCell(2);
  b.value = value;
  b.font = { size: 10, name: 'Calibri' };
  b.alignment = { vertical: 'middle', horizontal: 'right' };
  [a, b].forEach((cell) => {
    cell.border = { bottom: { style: 'hair', color: { argb: 'FFE5E7EB' } } };
    if (alt) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ALT_FILL } };
    }
  });
}

export async function GET(_request: NextRequest) {
  try {
    const { error } = await requireAdmin();
    if (error) return error;

    const data = await getAnalyticsOverview();
    const now = new Date();
    const exportedAt = now.toLocaleString('en-GB');

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Dhibayyuu Sub-City Data Collection';
    wb.created = now;

    // --- 1. Overview: record counts, people, key totals, misc -------------
    {
      const sheet = wb.addWorksheet('Overview');
      const titleCell = sheet.getCell('A1');
      titleCell.value = 'Data Insights & Analytics — Overview';
      titleCell.font = { bold: true, size: 13, color: { argb: TITLE_COLOR }, name: 'Calibri' };
      const subCell = sheet.getCell('A2');
      subCell.value = `Dhibayyuu Sub-City · Bishoftu City Administration — exported ${exportedAt}`;
      subCell.font = { italic: true, size: 9, color: { argb: 'FF6B7280' }, name: 'Calibri' };
      sheet.getColumn(1).width = 34;
      sheet.getColumn(2).width = 16;
      sheet.getRow(3).height = 6;

      let rowNum = 4;
      const section = (heading: string, rows: [string, CellValue][]) => {
        addSectionHeading(sheet, rowNum, heading);
        rowNum += 1;
        rows.forEach(([label, value], i) => {
          addMetricRow(sheet, rowNum, label, value, i % 2 === 1);
          rowNum += 1;
        });
        sheet.getRow(rowNum).height = 6;
        rowNum += 1;
      };

      section('Records collected', [
        ['Total records', data.totalRecords],
        ...data.modules.map((m) => [`${m.label} records`, m.count] as [string, CellValue]),
      ]);
      section('People counted (by sex)', [
        ['Male', data.people.male],
        ['Female', data.people.female],
        ['Total people', data.people.total],
      ]);
      section('Key totals', [
        ['Employees (industry)', data.totals.employees],
        ['Jobs (small enterprises)', data.totals.mseEmployees],
        ['Students', data.totals.students],
        ['Teachers', data.totals.teachers],
        ['Health staff', data.totals.healthStaff],
        ['Farm workers', data.totals.workers],
        ['Hospital beds', data.totals.beds],
        ['Guest rooms', data.totals.rooms],
        ['Classrooms', data.totals.classrooms],
        ['Farmland (hectares)', data.totals.landHectares],
        ['MSE startup capital (ETB)', data.totals.mseCapital],
      ]);
      section('Other', [
        ['Meetings recorded', data.meetings],
        ['Active collectors', data.collectors],
        ['Average hotel rating', data.avgHotelRating],
        ['Exported on', exportedAt],
      ]);
    }

    // --- 2. People by group ------------------------------------------------
    const groups: [string, number, number][] = [
      ['Employees (industry)', data.totals.maleEmployees, data.totals.femaleEmployees],
      ['MSE employees', data.totals.mseMaleEmployees, data.totals.mseFemaleEmployees],
      ['Students', data.totals.maleStudents, data.totals.femaleStudents],
      ['Teachers', data.totals.maleTeachers, data.totals.femaleTeachers],
      ['Health staff', data.totals.maleStaff, data.totals.femaleStaff],
      ['Farm workers', data.totals.maleWorkers, data.totals.femaleWorkers],
    ];
    addSheet(
      wb,
      {
        name: 'People by Group',
        title: 'Employment & Enrollment by Sex',
        headers: ['Group', 'Male', 'Female', 'Total'],
        widths: [26, 12, 12, 12],
        rows: [
          ...groups.map(([g, m, f]) => [g, m, f, m + f] as CellValue[]),
          ['TOTAL', data.people.male, data.people.female, data.people.total],
        ],
        boldLastRow: true,
      },
      exportedAt
    );

    // --- 3-8. Distribution sheets -----------------------------------------
    const distTotal = (rows: CellValue[][], sumIndexes: number[]): CellValue[] => {
      const width = rows[0]?.length ?? 1;
      const out: CellValue[] = ['TOTAL'];
      for (let i = 1; i < width; i++) {
        out.push(sumIndexes.includes(i) ? rows.reduce((acc, r) => acc + Number(r[i] ?? 0), 0) : '');
      }
      return out;
    };
    const withTotals = (rows: CellValue[][], sumIndexes: number[]): CellValue[][] =>
      rows.length > 0 ? [...rows, distTotal(rows, sumIndexes)] : rows;

    addSheet(
      wb,
      {
        name: 'Industry by Sector',
        title: 'Industry by Sector',
        headers: ['Sector', 'Establishments'],
        widths: [34, 16],
        rows: withTotals(data.industrySectors.map((s) => [s.label, s.count]), [1]),
        boldLastRow: data.industrySectors.length > 0,
      },
      exportedAt
    );

    addSheet(
      wb,
      {
        name: 'Education Types',
        title: 'Education by Institution Type',
        headers: ['Institution Type', 'Institutions', 'Students'],
        widths: [34, 14, 14],
        rows: withTotals(data.educationTypes.map((t) => [t.label, t.count, t.students]), [1, 2]),
        boldLastRow: data.educationTypes.length > 0,
      },
      exportedAt
    );

    addSheet(
      wb,
      {
        name: 'Health Facilities',
        title: 'Health Facilities by Type',
        headers: ['Facility Type', 'Facilities'],
        widths: [34, 14],
        rows: withTotals(data.healthFacilityTypes.map((t) => [t.label, t.count]), [1]),
        boldLastRow: data.healthFacilityTypes.length > 0,
      },
      exportedAt
    );

    addSheet(
      wb,
      {
        name: 'Agriculture Types',
        title: 'Farms by Type',
        headers: ['Farm Type', 'Farms'],
        widths: [34, 14],
        rows: withTotals(data.agricultureTypes.map((t) => [t.label, t.count]), [1]),
        boldLastRow: data.agricultureTypes.length > 0,
      },
      exportedAt
    );

    addSheet(
      wb,
      {
        name: 'Small Enterprises',
        title: 'Small Enterprises by Type',
        headers: ['Enterprise Type', 'Enterprises'],
        widths: [34, 14],
        rows: withTotals(data.smallEnterpriseTypes.map((t) => [t.label, t.count]), [1]),
        boldLastRow: data.smallEnterpriseTypes.length > 0,
      },
      exportedAt
    );

    addSheet(
      wb,
      {
        name: 'Hotel License Levels',
        title: 'Hotels & Guest Houses by License Level',
        headers: ['License Level', 'Hotels'],
        widths: [34, 14],
        rows: withTotals(data.hotelLicenseLevels.map((t) => [t.label, t.count]), [1]),
        boldLastRow: data.hotelLicenseLevels.length > 0,
      },
      exportedAt
    );

    // --- 9. Services & amenities ------------------------------------------
    const sharePct = (count: number, total: number) => (total > 0 ? Math.round((count / total) * 100) : 0);
    const amenityRows: CellValue[][] = [
      ...data.hotelAmenities.map((a) => ['Hotel amenities', a.label, a.count, a.total, sharePct(a.count, a.total)] as CellValue[]),
      ...data.healthServices.map((a) => ['Health services', a.label, a.count, a.total, sharePct(a.count, a.total)] as CellValue[]),
      ...data.educationFacilities.map((a) => ['Education facilities', a.label, a.count, a.total, sharePct(a.count, a.total)] as CellValue[]),
      ...data.agricultureFeatures.map((a) => ['Agriculture features', a.label, a.count, a.total, sharePct(a.count, a.total)] as CellValue[]),
    ];
    addSheet(
      wb,
      {
        name: 'Services & Amenities',
        title: 'Services & Amenities Coverage',
        headers: ['Category', 'Item', 'Reporting', 'Total establishments', 'Share (%)'],
        widths: [22, 22, 12, 20, 12],
        rows: amenityRows,
      },
      exportedAt
    );

    // --- 10. Sub-city coverage --------------------------------------------
    addSheet(
      wb,
      {
        name: 'Sub-City Coverage',
        title: 'Records by Sub-City',
        headers: ['Sub-City', 'Industry', 'Hotel & Guest House', 'Health', 'Education', 'Agriculture', 'Small Enterprise', 'Total'],
        widths: [24, 11, 18, 10, 12, 13, 16, 10],
        rows: [
          ...data.subCityCoverage.map((s) => [
            s.subCity,
            s.Industry,
            s.Hotel,
            s.Health,
            s.Education,
            s.Agriculture,
            s['Small Enterprise'],
            s.total,
          ] as CellValue[]),
          [
            'TOTAL',
            ...['Industry', 'Hotel', 'Health', 'Education', 'Agriculture', 'Small Enterprise'].map((k) =>
              data.subCityCoverage.reduce((acc, s) => acc + (s as unknown as Record<string, number>)[k], 0)
            ),
            data.subCityCoverage.reduce((acc, s) => acc + s.total, 0),
          ],
        ],
        boldLastRow: data.subCityCoverage.length > 0,
      },
      exportedAt
    );

    // --- 11. Monthly trend -------------------------------------------------
    const monthlyTotal = (m: (typeof data.monthly)[number]) =>
      m.Industry + m.Hotel + m.Health + m.Education + m.Agriculture + m['Small Enterprise'];
    addSheet(
      wb,
      {
        name: 'Monthly Trend',
        title: 'Surveys Collected — Last 6 Months',
        headers: ['Month', 'Industry', 'Hotel & Guest House', 'Health', 'Education', 'Agriculture', 'Small Enterprise', 'Total'],
        widths: [12, 11, 18, 10, 12, 13, 16, 10],
        rows: [
          ...data.monthly.map((m) => [m.month, m.Industry, m.Hotel, m.Health, m.Education, m.Agriculture, m['Small Enterprise'], monthlyTotal(m)] as CellValue[]),
          ['TOTAL', ...['Industry', 'Hotel', 'Health', 'Education', 'Agriculture', 'Small Enterprise'].map((k) => data.monthly.reduce((acc, m) => acc + (m as unknown as Record<string, number>)[k], 0)), data.monthly.reduce((acc, m) => acc + monthlyTotal(m), 0)],
        ],
        boldLastRow: true,
      },
      exportedAt
    );

    const buffer = await wb.xlsx.writeBuffer();
    const filename = `dhibayyuu_analytics_${now.toISOString().split('T')[0]}.xlsx`;

    return new NextResponse(buffer as ArrayBuffer, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Error exporting analytics Excel:', error);
    return NextResponse.json({ error: 'Failed to export analytics' }, { status: 500 });
  }
}
