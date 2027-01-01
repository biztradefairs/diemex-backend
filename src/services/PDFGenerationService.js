// src/services/PDFGenerationService.js
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');

const PAGE_LEFT = 45;
const PAGE_RIGHT = 550;
const CONTENT_WIDTH = PAGE_RIGHT - PAGE_LEFT; // 505pt on A4 (595pt wide)
const BOTTOM_LIMIT = 760;

function formatINR(value) {
  const num = Number(value || 0);
  const safe = Number.isFinite(num) ? num : 0;
  return `INR ${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDate(value) {
  if (!value) return 'Not provided';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Not provided';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

class PDFGenerationService {
  constructor() {
    this.fontsPath = path.join(__dirname, '../fonts');
    this.tempPath = path.join(__dirname, '../temp');

    if (!fs.existsSync(this.tempPath)) {
      fs.mkdirSync(this.tempPath, { recursive: true });
    }
  }

  /**
   * Generate Invoice PDF with all exhibitor details
   * @param {Object} invoice - Invoice data from database
   * @param {Object} requirementData - Complete requirement submission data
   * @returns {Promise<Buffer>} PDF buffer
   */
  async generateInvoicePDF(invoice, requirementData) {
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({
          size: 'A4',
          margin: 45,
          bufferPages: true,
          info: {
            Title: `Invoice ${invoice.invoiceNumber}`,
            Author: 'DIEMEX Exhibition',
            Subject: 'Exhibition Invoice',
            Keywords: 'invoice, exhibition, payment',
          },
        });

        const chunks = [];

        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        let y = this.addHeader(doc, invoice);
        y = this.addInvoiceAndBoothRow(doc, invoice, requirementData, y);
        y = this.addExhibitorInfo(doc, invoice, requirementData, y);
        y = this.addServicesTable(doc, invoice.items || [], y);
        y = this.addTotals(doc, invoice, y);
        this.addPaymentDetails(doc, invoice);
        this.addTermsAndConditions(doc);
        this.addFooter(doc);

        doc.end();
      } catch (error) {
        reject(error);
      }
    });
  }

  addHeader(doc, invoice) {
    // Brand box on the left
    doc.roundedRect(PAGE_LEFT, 40, 120, 44, 4).fill('#1e3a8a');
    doc.fillColor('#ffffff')
      .font('Helvetica-Bold')
      .fontSize(14)
      .text('DIEMEX', PAGE_LEFT + 12, 50, { width: 96, lineBreak: false });
    doc.font('Helvetica')
      .fontSize(8.5)
      .fillColor('#dbeafe')
      .text('Exhibition Invoice', PAGE_LEFT + 12, 68, { width: 96, lineBreak: false });

    // Invoice title on the right
    doc.fillColor('#111827')
      .font('Helvetica-Bold')
      .fontSize(22)
      .text('INVOICE', PAGE_RIGHT - 180, 46, { width: 180, align: 'right', lineBreak: false });
    doc.font('Helvetica')
      .fontSize(9)
      .fillColor('#6b7280')
      .text(invoice.invoiceNumber || '', PAGE_RIGHT - 180, 72, {
        width: 180,
        align: 'right',
        lineBreak: false,
      });

    doc.moveTo(PAGE_LEFT, 98).lineTo(PAGE_RIGHT, 98).lineWidth(0.75).stroke('#e5e7eb');
    return 112;
  }

  addInvoiceAndBoothRow(doc, invoice, requirementData, startY) {
    const colGap = 15;
    const colW = (CONTENT_WIDTH - colGap) / 2; // 245pt each
    const leftX = PAGE_LEFT;
    const rightX = PAGE_LEFT + colW + colGap;
    const boxH = 92;

    // Left box: Invoice Details
    doc.roundedRect(leftX, startY, colW, boxH, 4).fillAndStroke('#f8fafc', '#e2e8f0');
    doc.fillColor('#475569')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text('INVOICE DETAILS', leftX + 12, startY + 10, { width: colW - 24 });

    const status = String(invoice.status || 'pending').toUpperCase();
    const statusColor = status === 'PAID' ? '#059669' : '#d97706';

    const invRows = [
      ['Invoice No.:', invoice.invoiceNumber || 'Not provided', '#111827'],
      ['Issue Date:', formatDate(invoice.issueDate), '#111827'],
      ['Due Date:', formatDate(invoice.dueDate), '#111827'],
      ['Status:', status, statusColor],
    ];

    let ly = startY + 27;
    invRows.forEach(([label, val, color]) => {
      doc.font('Helvetica').fontSize(8.5).fillColor('#64748b')
        .text(label, leftX + 12, ly, { width: 70, lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(color)
        .text(val, leftX + 82, ly, { width: colW - 94, lineBreak: false });
      ly += 15;
    });

    // Right box: Booth & Security Details
    const booth = requirementData?.boothDetails || {};
    const security = requirementData?.securityDeposit || {};

    doc.roundedRect(rightX, startY, colW, boxH, 4).fillAndStroke('#f8fafc', '#e2e8f0');
    doc.fillColor('#475569')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text('BOOTH & SECURITY DETAILS', rightX + 12, startY + 10, { width: colW - 24 });

    const boothRows = [
      ['Booth No.:', booth.boothNo || 'Not assigned'],
      ['Area Booked:', booth.sqMtrBooked ? `${booth.sqMtrBooked} sq.m` : 'Not specified'],
      ['Contractor:', booth.contractorCompany || 'Not provided'],
      ['Deposit:', formatINR(security.amountINR || 0)],
    ];

    let ry = startY + 27;
    boothRows.forEach(([label, val]) => {
      doc.font('Helvetica').fontSize(8.5).fillColor('#64748b')
        .text(label, rightX + 12, ry, { width: 70, lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111827')
        .text(String(val), rightX + 82, ry, { width: colW - 94, lineBreak: false });
      ry += 15;
    });

    return startY + boxH + 14;
  }

  addExhibitorInfo(doc, invoice, requirementData, startY) {
    const exhibitor = invoice.exhibitorInfo || requirementData?.generalInfo || {};
    const company = invoice.company || exhibitor.companyName || 'Not provided';
    const contactName =
      `${exhibitor.title || ''} ${exhibitor.firstName || ''} ${exhibitor.lastName || ''}`.trim() ||
      'Not provided';

    const rows = [
      ['Company:', company],
      ['Contact:', contactName],
      ['Designation:', exhibitor.designation || 'Not provided'],
      ['Mobile:', exhibitor.mobile || 'Not provided'],
      ['Email:', exhibitor.email || 'Not provided'],
      ['GST Number:', exhibitor.gstNumber || 'Not provided'],
    ];

    // Measure height dynamically so long names/emails never overflow the box
    const colGap = 15;
    const halfW = (CONTENT_WIDTH - 24 - colGap) / 2;
    const leftPairs = rows.slice(0, 3);
    const rightPairs = rows.slice(3, 6);

    const rowHeight = 16;
    const boxH = 30 + Math.max(leftPairs.length, rightPairs.length) * rowHeight + 8;

    doc.roundedRect(PAGE_LEFT, startY, CONTENT_WIDTH, boxH, 4).fillAndStroke('#ffffff', '#e2e8f0');
    doc.fillColor('#475569')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text('EXHIBITOR INFORMATION', PAGE_LEFT + 12, startY + 10, { width: CONTENT_WIDTH - 24 });

    let ly = startY + 28;
    leftPairs.forEach(([label, val]) => {
      doc.font('Helvetica').fontSize(8.5).fillColor('#64748b')
        .text(label, PAGE_LEFT + 12, ly, { width: 65, lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111827')
        .text(String(val), PAGE_LEFT + 78, ly, { width: halfW - 66, lineBreak: false });
      ly += rowHeight;
    });

    const rightX = PAGE_LEFT + 12 + halfW + colGap;
    let ry = startY + 28;
    rightPairs.forEach(([label, val]) => {
      doc.font('Helvetica').fontSize(8.5).fillColor('#64748b')
        .text(label, rightX, ry, { width: 65, lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111827')
        .text(String(val), rightX + 66, ry, { width: halfW - 66, lineBreak: false });
      ry += rowHeight;
    });

    return startY + boxH + 18;
  }

  drawServicesHeader(doc, y) {
    doc.rect(PAGE_LEFT, y, CONTENT_WIDTH, 22).fill('#1e3a8a');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8.5);
    doc.text('DESCRIPTION', PAGE_LEFT + 10, y + 7, { width: 255, lineBreak: false });
    doc.text('QTY', PAGE_LEFT + 275, y + 7, { width: 45, align: 'right', lineBreak: false });
    doc.text('UNIT PRICE', PAGE_LEFT + 328, y + 7, { width: 82, align: 'right', lineBreak: false });
    doc.text('TOTAL', PAGE_LEFT + 416, y + 7, { width: 80, align: 'right', lineBreak: false });
    return y + 22;
  }

  addServicesTable(doc, items, startY) {
    doc.fillColor('#111827')
      .font('Helvetica-Bold')
      .fontSize(10)
      .text('SERVICES & ITEMS', PAGE_LEFT, startY, { width: CONTENT_WIDTH });

    let y = this.drawServicesHeader(doc, startY + 16);

    if (!items || items.length === 0) {
      doc.font('Helvetica').fontSize(9).fillColor('#6b7280')
        .text('No items listed.', PAGE_LEFT + 10, y + 10, { width: CONTENT_WIDTH - 20 });
      doc.moveTo(PAGE_LEFT, y + 28).lineTo(PAGE_RIGHT, y + 28).lineWidth(0.5).stroke('#e5e7eb');
      return y + 38;
    }

    items.forEach((item, index) => {
      const description = String(item.description || item.type || 'Item');
      const qty = String(item.quantity ?? 1);
      const unitPrice = formatINR(item.unitPrice || 0);
      const total = formatINR(item.total ?? item.totalPrice ?? 0);

      doc.font('Helvetica').fontSize(8.5);
      const descHeight = doc.heightOfString(description, { width: 255 });
      const rowH = Math.max(22, descHeight + 12);

      if (y + rowH > BOTTOM_LIMIT) {
        doc.addPage();
        y = this.drawServicesHeader(doc, 50);
      }

      if (index % 2 === 1) {
        doc.rect(PAGE_LEFT, y, CONTENT_WIDTH, rowH).fill('#f8fafc');
      }

      doc.fillColor('#111827').font('Helvetica').fontSize(8.5);
      doc.text(description, PAGE_LEFT + 10, y + 6, { width: 255 });
      doc.text(qty, PAGE_LEFT + 275, y + 6, { width: 45, align: 'right', lineBreak: false });
      doc.text(unitPrice, PAGE_LEFT + 328, y + 6, { width: 82, align: 'right', lineBreak: false });
      doc.font('Helvetica-Bold')
        .text(total, PAGE_LEFT + 416, y + 6, { width: 80, align: 'right', lineBreak: false });

      y += rowH;
      doc.moveTo(PAGE_LEFT, y).lineTo(PAGE_RIGHT, y).lineWidth(0.5).stroke('#e5e7eb');
    });

    return y + 14;
  }

  addTotals(doc, invoice, startY) {
    const totals = invoice.metadata?.totals || {};
    const itemsTotal =
      (invoice.items || []).reduce((sum, item) => sum + Number(item.total ?? item.totalPrice ?? 0), 0);
    const gst = totals.gst != null ? Number(totals.gst) : itemsTotal * 0.18;
    const deposit = Number(totals.deposit || 0);
    const grandTotal = Number(invoice.amount || itemsTotal + gst + deposit);

    const boxW = 225;
    const boxX = PAGE_RIGHT - boxW;
    const boxH = 98;
    let y = startY;

    if (y + boxH > BOTTOM_LIMIT) {
      doc.addPage();
      y = 50;
    }

    doc.roundedRect(boxX, y, boxW, boxH, 4).fillAndStroke('#f8fafc', '#e2e8f0');

    let ty = y + 12;
    const drawRow = (label, value, bold = false, color = '#111827', size = 9) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(bold ? color : '#475569')
        .text(label, boxX + 12, ty, { width: 95, lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(size).fillColor(color)
        .text(value, boxX + 108, ty, { width: boxW - 120, align: 'right', lineBreak: false });
      ty += 18;
    };

    drawRow('Subtotal:', formatINR(itemsTotal));
    drawRow('GST (18%):', formatINR(gst));
    drawRow('Security Deposit:', formatINR(deposit));

    doc.moveTo(boxX + 12, ty - 4).lineTo(boxX + boxW - 12, ty - 4).lineWidth(0.75).stroke('#cbd5e1');
    ty += 2;
    drawRow('GRAND TOTAL:', formatINR(grandTotal), true, '#059669', 10);

    return y + boxH + 16;
  }

  addPaymentDetails(doc, invoice) {
    const paymentInfo = invoice.metadata?.paymentInfo || {};

    doc.addPage();

    doc.font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#111827')
      .text('PAYMENT INFORMATION', PAGE_LEFT, 50, { width: CONTENT_WIDTH });
    doc.moveTo(PAGE_LEFT, 66).lineTo(PAGE_RIGHT, 66).lineWidth(0.75).stroke('#e5e7eb');

    const payBoxH = 82;
    doc.roundedRect(PAGE_LEFT, 76, CONTENT_WIDTH, payBoxH, 4).fillAndStroke('#f8fafc', '#e2e8f0');

    const payRows = [
      ['Payment Mode:', paymentInfo.paymentMode || 'Not specified'],
      ['Transaction ID:', paymentInfo.transactionId || 'Not provided'],
      ['Transaction Date:', formatDate(paymentInfo.transactionDate)],
      ['Amount Paid:', formatINR(paymentInfo.paidAmount || 0)],
    ];

    let y = 88;
    payRows.forEach(([label, val]) => {
      doc.font('Helvetica').fontSize(9).fillColor('#64748b')
        .text(label, PAGE_LEFT + 14, y, { width: 110, lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#111827')
        .text(String(val), PAGE_LEFT + 128, y, { width: CONTENT_WIDTH - 142, lineBreak: false });
      y += 16;
    });

    y = 180;
    doc.font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#111827')
      .text('BANK TRANSFER DETAILS', PAGE_LEFT, y, { width: CONTENT_WIDTH });
    doc.moveTo(PAGE_LEFT, y + 16).lineTo(PAGE_RIGHT, y + 16).lineWidth(0.75).stroke('#e5e7eb');

    const bankDetails = [
      ['Account Name:', 'Maxx Business Media Pvt. Ltd.'],
      ['Account Number:', '272605000632'],
      ['IFSC Code:', 'ICIC0002726'],
      ['Bank:', 'ICICI Bank'],
      ['Branch:', 'New Delhi'],
    ];

    const bankBoxH = 96;
    doc.roundedRect(PAGE_LEFT, y + 26, CONTENT_WIDTH, bankBoxH, 4).fillAndStroke('#ffffff', '#e2e8f0');
    let by = y + 38;
    bankDetails.forEach(([label, val]) => {
      doc.font('Helvetica').fontSize(9).fillColor('#64748b')
        .text(label, PAGE_LEFT + 14, by, { width: 110, lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#111827')
        .text(val, PAGE_LEFT + 128, by, { width: CONTENT_WIDTH - 142, lineBreak: false });
      by += 16;
    });
  }

  addTermsAndConditions(doc) {
    doc.addPage();

    doc.font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#111827')
      .text('TERMS & CONDITIONS', PAGE_LEFT, 50, { width: CONTENT_WIDTH });
    doc.moveTo(PAGE_LEFT, 66).lineTo(PAGE_RIGHT, 66).lineWidth(0.75).stroke('#e5e7eb');

    doc.font('Helvetica').fontSize(9).fillColor('#4b5563');

    const terms = [
      '1. Payment must be made within 30 days of invoice date.',
      '2. Late payments may incur additional charges.',
      '3. All prices are in Indian Rupees (INR).',
      '4. GST is applicable as per government regulations.',
      '5. Security deposit is refundable after the exhibition, subject to no damages.',
      '6. Cancellation policy: 50% refund if cancelled 30 days before event.',
      '7. Booth assignment is subject to availability and organizer discretion.',
      '8. Exhibitors must comply with all exhibition rules and regulations.',
      '9. Organizers reserve the right to modify terms with prior notice.',
      '10. For any queries, contact: accounts@diemex.com',
    ];

    let y = 82;
    terms.forEach((term) => {
      const h = doc.heightOfString(term, { width: CONTENT_WIDTH });
      doc.text(term, PAGE_LEFT, y, { width: CONTENT_WIDTH });
      y += Math.max(18, h + 6);
    });
  }

  addFooter(doc) {
    const pages = doc.bufferedPageRange();
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(i);
      const footerY = doc.page.height - 42;
      doc.moveTo(PAGE_LEFT, footerY - 8).lineTo(PAGE_RIGHT, footerY - 8).lineWidth(0.5).stroke('#e5e7eb');
      doc.font('Helvetica').fontSize(7.5).fillColor('#94a3af');
      doc.text(
        'DIEMEX Exhibition  |  www.diemex.com  |  support@diemex.com',
        PAGE_LEFT,
        footerY,
        { width: CONTENT_WIDTH - 70, align: 'left', lineBreak: false },
      );
      doc.text(
        `Page ${i + 1} of ${pages.count}`,
        PAGE_RIGHT - 70,
        footerY,
        { width: 70, align: 'right', lineBreak: false },
      );
    }
  }
}

module.exports = new PDFGenerationService();
