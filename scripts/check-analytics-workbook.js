// E2E helper: parse the downloaded analytics workbook and cross-check it
// against expectations from the live overview API.
// Usage: node scripts/check-analytics-workbook.js <file.xlsx> '<expectations-json>'
const ExcelJS = require('/home/z/my-project/node_modules/exceljs');

const EXPECTED_SHEETS = [
  'Overview',
  'People by Group',
  'Industry by Sector',
  'Education Types',
  'Health Facilities',
  'Agriculture Types',
  'Small Enterprises',
  'Hotel License Levels',
  'Services & Amenities',
  'Sub-City Coverage',
  'Monthly Trend',
];

(async () => {
  const [path, expectJson] = process.argv.slice(2);
  const expect = JSON.parse(expectJson);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);

  const problems = [];
  const names = wb.worksheets.map((w) => w.name);
  for (const e of EXPECTED_SHEETS) {
    if (!names.includes(e)) problems.push(`missing sheet "${e}"`);
  }
  if (names.length !== EXPECTED_SHEETS.length) {
    problems.push(`sheet count ${names.length} != ${EXPECTED_SHEETS.length}`);
  }

  const findMetric = (sheet, label) => {
    let found;
    sheet.eachRow((row) => {
      if (row.getCell(1).value === label) found = row.getCell(2).value;
    });
    return found;
  };

  // Overview metrics
  const ov = wb.getWorksheet('Overview');
  const ovTotal = findMetric(ov, 'Total records');
  if (ovTotal !== expect.totalRecords) problems.push(`Overview 'Total records' ${ovTotal} != ${expect.totalRecords}`);
  const ovMale = findMetric(ov, 'Male');
  const ovFemale = findMetric(ov, 'Female');
  if (ovMale !== expect.male || ovFemale !== expect.female) {
    problems.push(`Overview Male/Female ${ovMale}/${ovFemale} != ${expect.male}/${expect.female}`);
  }
  const ovBeds = findMetric(ov, 'Hospital beds');
  if (ovBeds !== expect.beds) problems.push(`Overview 'Hospital beds' ${ovBeds} != ${expect.beds}`);

  // People by Group TOTAL row
  const pg = wb.getWorksheet('People by Group');
  const pgLast = pg.lastRow;
  const pgVals = [pgLast.getCell(2).value, pgLast.getCell(3).value, pgLast.getCell(4).value];
  if (pgVals[0] !== expect.male || pgVals[1] !== expect.female || pgVals[2] !== expect.peopleTotal) {
    problems.push(`People by Group TOTAL ${JSON.stringify(pgVals)} != [${expect.male}, ${expect.female}, ${expect.peopleTotal}]`);
  }
  if (pgLast.getCell(1).value !== 'TOTAL') problems.push(`People by Group last row label '${pgLast.getCell(1).value}' != TOTAL`);

  // Sub-City Coverage: data rows + grand total
  const sc = wb.getWorksheet('Sub-City Coverage');
  const scDataRows = sc.rowCount - 4;
  const scExpectedRows = expect.subCityCount > 0 ? expect.subCityCount + 1 : 0;
  if (scExpectedRows > 0 && scDataRows !== scExpectedRows) {
    problems.push(`Sub-City Coverage rows ${scDataRows} != ${scExpectedRows}`);
  }
  if (expect.subCityCount > 0) {
    const grand = sc.lastRow.getCell(8).value;
    if (grand !== expect.totalRecords) problems.push(`Coverage grand total ${grand} != ${expect.totalRecords}`);
  }

  // Monthly Trend: 6 months + TOTAL row
  const mt = wb.getWorksheet('Monthly Trend');
  const mtDataRows = mt.rowCount - 4;
  if (mtDataRows !== 7) problems.push(`Monthly Trend rows ${mtDataRows} != 7 (6 months + TOTAL)`);
  if (mt.lastRow.getCell(1).value !== 'TOTAL') problems.push(`Monthly Trend last row '${mt.lastRow.getCell(1).value}' != TOTAL`);

  // Services & Amenities: 16 rows (4 categories x 4 items)
  const sv = wb.getWorksheet('Services & Amenities');
  const svDataRows = sv.rowCount - 4;
  if (svDataRows !== 16) problems.push(`Services & Amenities rows ${svDataRows} != 16`);

  // Industry by Sector: sector count (+TOTAL when non-empty)
  const is = wb.getWorksheet('Industry by Sector');
  const isDataRows = is.rowCount - 4;
  const isExpected = expect.industrySectorCount > 0 ? expect.industrySectorCount + 1 : 0;
  if (isDataRows !== isExpected) problems.push(`Industry by Sector rows ${isDataRows} != ${isExpected}`);

  if (problems.length) {
    console.log('FAIL: ' + problems.join('; '));
    process.exit(1);
  }
  console.log('OK');
})().catch((e) => {
  console.log('FAIL: ' + e.message);
  process.exit(1);
});
