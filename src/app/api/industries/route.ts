import { db } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { parseSexCounts } from '@/lib/sex-counts';
import { loadSurveyFields } from '@/lib/industry-survey-server';
import { surveyFieldRequired } from '@/lib/industry-survey-fields';
import { sanitizeCustomAnswers } from '@/lib/survey-fields';

/** Accept booleans from JSON, or 'yes'/'true'/1 from offline-synced payloads. */
function toBool(v: unknown): boolean {
  return v === true || v === 'true' || v === 'yes' || v === 1;
}

/** Parse an approval date ('YYYY-MM-DD' from the date input) — null when empty/invalid. */
function toDate(v: unknown): Date | null {
  if (v == null || v === '') return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

// POST /api/industries — create an industry record
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      establishmentName,
      sector,
      subCity,
      area,
      specificAddress,
      licenseNumber,
      ownershipType,
      hasEia,
      hasEmp,
      hasEa,
      eiaApprovalDate,
      empApprovalDate,
      eaApprovalDate,
      currentStatus,
      employeeCount,
      maleEmployees,
      femaleEmployees,
      startupCapital,
      contactName,
      contactPhone,
      customAnswers,
      surveyorName,
      surveyorId,
    } = body;

    // Validate required fields — the required set follows the admin-managed
    // questionnaire (Settings → Survey): locked fields are always required,
    // configurable ones only when the questionnaire shows them as required.
    const surveyFields = await loadSurveyFields();
    const need = (key: string): boolean => surveyFieldRequired(surveyFields, key);
    if (
      !establishmentName ||
      !sector ||
      !subCity ||
      !area ||
      !contactName ||
      !contactPhone ||
      (need('specificAddress') && !specificAddress) ||
      (need('ownershipType') && !ownershipType)
    ) {
      return NextResponse.json(
        { error: 'Missing required fields', missing: { establishmentName: !establishmentName, sector: !sector, subCity: !subCity, area: !area, specificAddress: need('specificAddress') && !specificAddress, ownershipType: need('ownershipType') && !ownershipType, contactName: !contactName, contactPhone: !contactPhone } },
        { status: 400 }
      );
    }

    // Validate employee count
    const employees = Number(employeeCount);
    if (!Number.isFinite(employees) || employees < 0) {
      return NextResponse.json(
        { error: 'Employee count must be a non-negative number' },
        { status: 400 }
      );
    }

    // Optional sex breakdown (male/female) — must add up to the total when given
    const sex = parseSexCounts(maleEmployees, femaleEmployees, employees, 'Employee Count');
    if (!sex.ok) {
      return NextResponse.json({ error: sex.error }, { status: 400 });
    }

    // Approval dates follow the questionnaire: a required EIA/EMP/EA approval
    // date must be present when the corresponding question is answered "Yes".
    const eiaDate = toDate(eiaApprovalDate);
    const empDate = toDate(empApprovalDate);
    const eaDate = toDate(eaApprovalDate);
    if (eiaDate == null && need('eiaApprovalDate') && toBool(hasEia)) {
      return NextResponse.json({ error: 'EIA Date of Approval is required when EIA is Yes' }, { status: 400 });
    }
    if (empDate == null && need('empApprovalDate') && toBool(hasEmp)) {
      return NextResponse.json({ error: 'EMP Date of Approval is required when EMP is Yes' }, { status: 400 });
    }
    if (eaDate == null && need('eaApprovalDate') && toBool(hasEa)) {
      return NextResponse.json({ error: 'EA Date of Approval is required when EA is Yes' }, { status: 400 });
    }
    const status = currentStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';

    // Sub-sector integrity ("Sub-Industry Sectors / Sub-Goossota Indastrii"):
    // mirror the form rule — when the questionnaire shows the question and the
    // chosen sector defines sub-sectors, one must be picked; a given value
    // must belong to the sector.
    const subSectorName = typeof body.subSector === 'string' ? body.subSector.trim() : '';
    const subSectorShown =
      surveyFields.find((f) => f.key === 'subSector')?.enabled !== false;
    if (subSectorShown || subSectorName) {
      const parent = await db.industryCategory.findUnique({
        where: { name: sector },
        include: { subCategories: true },
      });
      if (subSectorShown && !subSectorName && (parent?.subCategories.length ?? 0) > 0) {
        return NextResponse.json(
          { error: 'Sub-Sector is required when the sector has sub-sectors' },
          { status: 400 }
        );
      }
      if (subSectorName && !parent?.subCategories.some((s) => s.name === subSectorName)) {
        return NextResponse.json(
          { error: `Sub-sector "${subSectorName}" does not belong to sector "${sector}"` },
          { status: 400 }
        );
      }
    }

    // Validate Ethiopian phone number
    const phoneClean = String(contactPhone).replace(/[\s-]/g, '');
    const ethPhoneRegex = /^(\+251|251|0)?(9|7)\d{8}$/;
    if (!ethPhoneRegex.test(phoneClean)) {
      return NextResponse.json(
        { error: 'Invalid phone number. Use Ethiopian format: +251 9X XXX XXXX or 09XXXXXXXX' },
        { status: 400 }
      );
    }

    // Admin-added custom questions (Settings → Survey → Add question): keep
    // only the answers of enabled questions and enforce the required ones.
    const cleanAnswers = sanitizeCustomAnswers(surveyFields, customAnswers);
    const missingCustom = surveyFields.filter(
      (f) => f.custom && f.enabled && f.required && !cleanAnswers[f.key]
    );
    if (missingCustom.length > 0) {
      return NextResponse.json(
        { error: `Required question not answered: ${missingCustom[0].labelEn}` },
        { status: 400 }
      );
    }

    const capital = startupCapital != null && startupCapital !== '' ? Number(startupCapital) : null;

    const industry = await db.industry.create({
      data: {
        establishmentName,
        sector,
        subSector: subSectorName || null,
        subCity,
        area,
        specificAddress: specificAddress || '',
        licenseNumber: licenseNumber || null,
        ownershipType,
        hasEia: toBool(hasEia),
        hasEmp: toBool(hasEmp),
        hasEa: toBool(hasEa),
        eiaApprovalDate: eiaDate,
        empApprovalDate: empDate,
        eaApprovalDate: eaDate,
        currentStatus: status,
        employeeCount: Math.round(employees),
        maleEmployees: sex.male,
        femaleEmployees: sex.female,
        startupCapital: capital != null && Number.isFinite(capital) ? capital : null,
        contactName,
        contactPhone,
        customAnswers: Object.keys(cleanAnswers).length > 0 ? cleanAnswers : undefined,
        surveyorName: surveyorName || null,
        surveyorId: surveyorId || null,
      },
    });

    return NextResponse.json(industry, { status: 201 });
  } catch (error) {
    console.error('Error creating industry record:', error);
    return NextResponse.json(
      { error: 'Failed to create industry record', detail: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}

// GET /api/industries?subCity=&area=&sector=&ownershipType=&surveyorName=&search=&minEmployees=&maxEmployees=&page=&limit=
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const subCity = searchParams.get('subCity');
    const area = searchParams.get('area');
    const sector = searchParams.get('sector');
    const subSector = searchParams.get('subSector');
    const ownershipType = searchParams.get('ownershipType');
    const surveyorName = searchParams.get('surveyorName');
    const search = searchParams.get('search');
    const minEmployees = searchParams.get('minEmployees');
    const maxEmployees = searchParams.get('maxEmployees');
    const page = Number(searchParams.get('page')) || 1;
    const limit = Number(searchParams.get('limit')) || 20;

    const where: Record<string, unknown> = {};

    if (subCity) where.subCity = subCity;
    if (area) where.area = area;
    if (sector) where.sector = sector;
    if (subSector) where.subSector = subSector;
    // Click-through filters for the chart's Ownership / Surveyor dimensions
    if (ownershipType) where.ownershipType = ownershipType;
    if (surveyorName) where.surveyorName = surveyorName;
    if (minEmployees !== null && minEmployees !== '') {
      where.employeeCount = { ...(where.employeeCount as Record<string, number> | undefined), gte: Number(minEmployees) };
    }
    if (maxEmployees !== null && maxEmployees !== '') {
      where.employeeCount = { ...(where.employeeCount as Record<string, number> | undefined), lte: Number(maxEmployees) };
    }
    if (search) {
      where.OR = [
        { establishmentName: { contains: search } },
        { specificAddress: { contains: search } },
        { contactName: { contains: search } },
        { licenseNumber: { contains: search } },
      ];
    }

    const [industries, total] = await Promise.all([
      db.industry.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.industry.count({ where }),
    ]);

    return NextResponse.json({
      data: industries,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error('Error fetching industries:', error);
    return NextResponse.json(
      { error: 'Failed to fetch industries' },
      { status: 500 }
    );
  }
}
