const ExcelJS = require('exceljs');
const { formatTashkentDateTime } = require('./timeService');

/**
 * Estimates row height in points for wrapped text in column width ~65.
 * Excel does not allow rows higher than 409 points.
 */
function calculateRowHeight(text) {
  const str = String(text || '');
  const paragraphs = str.split(/\r?\n/);
  let totalLines = 0;
  for (const p of paragraphs) {
    totalLines += Math.max(1, Math.ceil(p.length / 58));
  }
  return Math.min(409, Math.max(24, totalLines * 16 + 10));
}

/**
 * Generates an in-memory .xlsx buffer for the KIUF Anonymous Feedback report.
 */
async function generateFeedbackExcelBuffer({ items = [], periodLabel = 'Barcha davr' }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'KIUF Anonim Portal';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Murojaatlar', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  sheet.columns = [
    { key: 'num', width: 8 },
    { key: 'date', width: 22 },
    { key: 'type', width: 18 },
    { key: 'source', width: 12 },
    { key: 'status', width: 18 },
    { key: 'message', width: 65 },
  ];

  // Row 1: Merged report title
  sheet.mergeCells('A1:F1');
  const titleCell = sheet.getCell('A1');
  titleCell.value = 'KIUF Anonim Murojaatlar Hisoboti';
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 30;

  // Row 2: Selected period and export timestamp (GMT+5)
  sheet.mergeCells('A2:F2');
  const exportTime = formatTashkentDateTime(new Date());
  const metaCell = sheet.getCell('A2');
  metaCell.value = `Davr: ${periodLabel}   |   Eksport qilingan vaqt (GMT+5): ${exportTime}`;
  metaCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  metaCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).height = 22;

  // Row 3: Blank spacer
  sheet.getRow(3).height = 10;

  // Row 4: Table headers
  const headers = [
    '№',
    'Sana va vaqt (GMT+5)',
    'Murojaat turi',
    'Manba',
    'Holati',
    'Murojaat matni',
  ];
  const headerRow = sheet.getRow(4);
  headerRow.height = 26;

  headers.forEach((headerText, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = headerText;
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E3A8A' },
    };
    cell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.alignment = {
      horizontal: idx === 5 ? 'left' : 'center',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF1E3A8A' } },
      bottom: { style: 'thin', color: { argb: 'FF1E3A8A' } },
      left: { style: 'thin', color: { argb: 'FF3B82F6' } },
      right: { style: 'thin', color: { argb: 'FF3B82F6' } },
    };
  });

  // Data rows
  items.forEach((item, index) => {
    const rowNumber = 5 + index;
    const row = sheet.getRow(rowNumber);
    const formattedDate = item.formatted_date || formatTashkentDateTime(item.created_at);

    row.getCell(1).value = index + 1;
    row.getCell(2).value = formattedDate;
    row.getCell(3).value = item.type;
    row.getCell(4).value = item.source === 'bot' ? 'Bot' : 'Sayt';
    row.getCell(5).value = item.status;
    row.getCell(6).value = item.message;

    row.height = calculateRowHeight(item.message);

    const isEven = index % 2 === 1;
    for (let col = 1; col <= 6; col += 1) {
      const cell = row.getCell(col);
      cell.font = { name: 'Calibri', size: 11, color: { argb: 'FF1E293B' } };
      cell.alignment = {
        horizontal: col === 6 ? 'left' : 'center',
        vertical: col === 6 ? 'top' : 'middle',
        wrapText: col === 6,
      };
      if (isEven) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
      }
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    }
  });

  // Last row: Total summary
  const summaryRowNum = 5 + items.length;
  sheet.mergeCells(`A${summaryRowNum}:F${summaryRowNum}`);
  const summaryRow = sheet.getRow(summaryRowNum);
  summaryRow.height = 24;
  const summaryCell = sheet.getCell(`A${summaryRowNum}`);
  summaryCell.value = `Jami murojaatlar: ${items.length} ta`;
  summaryCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F172A' } };
  summaryCell.alignment = { horizontal: 'right', vertical: 'middle' };
  summaryCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFEFF6FF' },
  };
  summaryCell.border = {
    top: { style: 'medium', color: { argb: 'FF1E3A8A' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

module.exports = {
  generateFeedbackExcelBuffer,
};
