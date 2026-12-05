'use strict';
/**
 * Sinh bộ dữ liệu mẫu W1.3 (200 tài liệu kế toán trong 40 set) và các filesystem fixtures (FX-05..FX-10).
 *
 * Nguồn đặc tả: bảng tính "200 Sample Accounting" (W1.3 - Hồng Anh).
 * - set-01 và set-02 khớp nguyên văn Sample Contents (phục vụ TC-01..TC-20).
 * - set-03..set-40 khớp đúng 100% danh sách 200 tệp, ngày chứng từ, đối tác, số dư đầu/cuối và tổng hóa đơn.
 *
 * Cách dùng:
 *   node generate-w13-dataset.js [outDir]               # sinh baseline-200 (mặc định: ../datasets/baseline-200)
 *   node generate-w13-dataset.js --fx [outDir]          # sinh thêm FX-05..FX-08 (Unicode, deep, empty, symlink)
 *   node generate-w13-dataset.js --bench <n> [outDir]   # sinh benchmark corpus (vd 2000 hoặc 10000 tệp cho FX-09/FX-10)
 */
const fs = require('fs');
const path = require('path');

const T0_MS = Date.parse('2026-12-04T01:30:00Z');

// Dữ liệu 40 set từ sheet "200 Documents" (nguyên vẹn set-01..set-40)
const SETS_META = [
  { id: 'set-01', cc: 'Records Management', open: 18256000, openDate: '2026-09-04', closeDate: '2026-09-18', invoices: [{ id: 'HD001', date: '2026-09-06', sup: 'Lam Giang Document Services', gross: 22000000 }], receipts: [{ id: 'PT001', date: '2026-09-05', payer: 'Riverstone Equipment', ref: 'SI-202609-001', desc: 'Collection of trade receivable', amt: 5607000 }], payments: [{ id: 'PC001', date: '2026-09-12', payee: 'Lam Giang Document Services', refs: [{ ref: 'HD001', amt: 22000000 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-02', cc: 'Administration', open: 12411000, openDate: '2026-09-10', closeDate: '2026-09-24', invoices: [{ id: 'HD002', date: '2026-09-12', sup: 'Nam Thao Equipment Services', gross: 11215600 }], receipts: [{ id: 'PT002', date: '2026-09-11', payer: 'Mekong Meridian Trading', ref: 'SI-202609-002', desc: 'Collection of trade receivable', amt: 2287000 }], payments: [{ id: 'PC002', date: '2026-09-18', payee: 'Nam Thao Equipment Services', refs: [{ ref: 'HD002', amt: 11215600 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-03', cc: 'Procurement', open: 4152000, openDate: '2026-09-08', closeDate: '2026-09-22', invoices: [{ id: 'HD003', date: '2026-09-10', sup: 'Bac Minh Print Services', gross: 822800 }], receipts: [{ id: 'PT003', date: '2026-09-09', payer: 'Lotus Ridge Services', ref: 'SI-202609-003', desc: 'Collection of trade receivable', amt: 11636000 }], payments: [{ id: 'PC003', date: '2026-09-16', payee: 'Bac Minh Print Services', refs: [{ ref: 'HD003', amt: 822800 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-04', cc: 'Finance', open: 24982000, openDate: '2026-09-08', closeDate: '2026-09-22', invoices: [{ id: 'HD004', date: '2026-09-10', sup: 'Hoa Son Workplace Supplies', gross: 3132800 }], receipts: [{ id: 'PT004', date: '2026-09-09', payer: 'Silver Reed Retail', ref: 'SI-202609-004', desc: 'Partial collection of trade receivable', amt: 13223000 }], payments: [{ id: 'PC004', date: '2026-09-16', payee: 'Hoa Son Workplace Supplies', refs: [{ ref: 'HD004', amt: 3132800 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-05', cc: 'Records Management', open: 27043000, openDate: '2026-09-11', closeDate: '2026-09-25', invoices: [], receipts: [{ id: 'PT005', date: '2026-09-12', payer: 'Orchid Harbor Trading', ref: 'SI-202609-005', desc: 'Collection of trade receivable', amt: 3886000 }], payments: [{ id: 'PC005', date: '2026-09-19', payee: 'Administration Cash Desk', refs: [{ ref: 'ER-005', amt: 217000 }], desc: 'Document handling expense', acct: '642' }] },
  { id: 'set-06', cc: 'Administration', open: 7984000, openDate: '2026-09-05', closeDate: '2026-09-19', invoices: [{ id: 'HD006', date: '2026-09-07', sup: 'Lam Giang Document Services', gross: 7304000 }], receipts: [], payments: [{ id: 'PC006', date: '2026-09-13', payee: 'Lam Giang Document Services', refs: [{ ref: 'HD006', amt: 7304000 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-07', cc: 'Procurement', open: 14457000, openDate: '2026-09-07', closeDate: '2026-09-21', invoices: [{ id: 'HD007', date: '2026-09-09', sup: 'Nam Thao Equipment Services', gross: 12227600 }, { id: 'HD007B', date: '2026-09-11', sup: 'Nam Thao Equipment Services', gross: 9673400 }], receipts: [{ id: 'PT007', date: '2026-09-08', payer: 'Riverstone Equipment', ref: 'SI-202609-007', desc: 'Collection of trade receivable', amt: 7444000 }], payments: [{ id: 'PC007', date: '2026-09-15', payee: 'Nam Thao Equipment Services', refs: [{ ref: 'HD007', amt: 12227600 }, { ref: 'HD007B', amt: 9673400 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-08', cc: 'Finance', open: 8638000, openDate: '2026-09-06', closeDate: '2026-09-20', invoices: [{ id: 'HD008', date: '2026-09-08', sup: 'Bac Minh Print Services', gross: 13505800 }], receipts: [{ id: 'PT008', date: '2026-09-07', payer: 'Mekong Meridian Trading', ref: 'SI-202609-008', desc: 'Partial collection of trade receivable', amt: 1656000 }, { id: 'PT008B', date: '2026-09-12', payer: 'Orchid Harbor Trading', ref: 'SI-202609-008B', desc: 'Partial collection of trade receivable', amt: 5111000 }], payments: [{ id: 'PC008', date: '2026-09-14', payee: 'Bac Minh Print Services', refs: [{ ref: 'HD008', amt: 13505800 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-09', cc: 'Records Management', open: 16422900, openDate: '2026-09-02', closeDate: '2026-09-16', invoices: [{ id: 'HD009', date: '2026-09-04', sup: 'Hoa Son Workplace Supplies', gross: 21613900 }], receipts: [{ id: 'PT009', date: '2026-09-03', payer: 'Lotus Ridge Services', ref: 'SI-202609-009', desc: 'Collection of trade receivable', amt: 5191000 }], payments: [{ id: 'PC009', date: '2026-09-10', payee: 'Hoa Son Workplace Supplies', refs: [{ ref: 'HD009', amt: 21613900 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-10', cc: 'Administration', open: 31024900, openDate: '2026-09-05', closeDate: '2026-09-19', invoices: [{ id: 'HD010', date: '2026-09-07', sup: 'An Khue Office Supply', gross: 33416900 }], receipts: [{ id: 'PT010', date: '2026-09-06', payer: 'Silver Reed Retail', ref: 'SI-202609-010', desc: 'Collection of trade receivable', amt: 2392000 }], payments: [{ id: 'PC010', date: '2026-09-13', payee: 'An Khue Office Supply', refs: [{ ref: 'HD010', amt: 33416900 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-11', cc: 'Procurement', open: 15334000, openDate: '2026-09-09', closeDate: '2026-09-23', invoices: [{ id: 'HD011', date: '2026-09-11', sup: 'Lam Giang Document Services', gross: 1705000 }], receipts: [{ id: 'PT011', date: '2026-09-10', payer: 'Orchid Harbor Trading', ref: 'SI-202609-011', desc: 'Collection of trade receivable', amt: 10090000 }], payments: [{ id: 'PC011', date: '2026-09-17', payee: 'Lam Giang Document Services', refs: [{ ref: 'HD011', amt: 1705000 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-12', cc: 'Finance', open: 16532100, openDate: '2026-09-06', closeDate: '2026-09-20', invoices: [{ id: 'HD012', date: '2026-09-08', sup: 'Nam Thao Equipment Services', gross: 24267100 }], receipts: [{ id: 'PT012', date: '2026-09-07', payer: 'Horizon Homeware', ref: 'SI-202609-012', desc: 'Partial collection of trade receivable', amt: 7735000 }], payments: [{ id: 'PC012', date: '2026-09-14', payee: 'Nam Thao Equipment Services', refs: [{ ref: 'HD012', amt: 24267100 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-13', cc: 'Records Management', open: 14949000, openDate: '2026-09-07', closeDate: '2026-09-21', invoices: [], receipts: [{ id: 'PT013', date: '2026-09-08', payer: 'Riverstone Equipment', ref: 'SI-202609-013', desc: 'Collection of trade receivable', amt: 1917000 }], payments: [{ id: 'PC013', date: '2026-09-15', payee: 'Administration Cash Desk', refs: [{ ref: 'ER-013', amt: 215000 }], desc: 'Office access card replacement', acct: '642' }] },
  { id: 'set-14', cc: 'Administration', open: 17989000, openDate: '2026-09-06', closeDate: '2026-09-20', invoices: [{ id: 'HD014', date: '2026-09-08', sup: 'Hoa Son Workplace Supplies', gross: 7064200 }], receipts: [], payments: [{ id: 'PC014', date: '2026-09-14', payee: 'Hoa Son Workplace Supplies', refs: [{ ref: 'HD014', amt: 7064200 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-15', cc: 'Procurement', open: 16817100, openDate: '2026-10-04', closeDate: '2026-10-18', invoices: [{ id: 'HD015', date: '2026-10-06', sup: 'An Khue Office Supply', gross: 16919100 }, { id: 'HD015B', date: '2026-10-08', sup: 'An Khue Office Supply', gross: 5027000 }], receipts: [{ id: 'PT015', date: '2026-10-05', payer: 'Lotus Ridge Services', ref: 'SI-202610-015', desc: 'Collection of trade receivable', amt: 5129000 }], payments: [{ id: 'PC015', date: '2026-10-12', payee: 'An Khue Office Supply', refs: [{ ref: 'HD015', amt: 16919100 }, { ref: 'HD015B', amt: 5027000 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-16', cc: 'Finance', open: 25210000, openDate: '2026-10-04', closeDate: '2026-10-18', invoices: [{ id: 'HD016', date: '2026-10-06', sup: 'Lam Giang Document Services', gross: 13475000 }], receipts: [{ id: 'PT016', date: '2026-10-05', payer: 'Silver Reed Retail', ref: 'SI-202610-016', desc: 'Partial collection of trade receivable', amt: 7188000 }, { id: 'PT016B', date: '2026-10-10', payer: 'Riverstone Equipment', ref: 'SI-202610-016B', desc: 'Partial collection of trade receivable', amt: 1321000 }], payments: [{ id: 'PC016', date: '2026-10-12', payee: 'Lam Giang Document Services', refs: [{ ref: 'HD016', amt: 13475000 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-17', cc: 'Records Management', open: 9459600, openDate: '2026-10-11', closeDate: '2026-10-25', invoices: [{ id: 'HD017', date: '2026-10-13', sup: 'Nam Thao Equipment Services', gross: 20026600 }], receipts: [{ id: 'PT017', date: '2026-10-12', payer: 'Orchid Harbor Trading', ref: 'SI-202610-017', desc: 'Collection of trade receivable', amt: 10567000 }], payments: [{ id: 'PC017', date: '2026-10-19', payee: 'Nam Thao Equipment Services', refs: [{ ref: 'HD017', amt: 20026600 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-18', cc: 'Administration', open: 5775800, openDate: '2026-10-06', closeDate: '2026-10-20', invoices: [{ id: 'HD018', date: '2026-10-08', sup: 'Bac Minh Print Services', gross: 19016800 }], receipts: [{ id: 'PT018', date: '2026-10-07', payer: 'Horizon Homeware', ref: 'SI-202610-018', desc: 'Collection of trade receivable', amt: 13241000 }], payments: [{ id: 'PC018', date: '2026-10-14', payee: 'Bac Minh Print Services', refs: [{ ref: 'HD018', amt: 19016800 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-19', cc: 'Procurement', open: 11321000, openDate: '2026-10-06', closeDate: '2026-10-20', invoices: [{ id: 'HD019', date: '2026-10-08', sup: 'Hoa Son Workplace Supplies', gross: 15921400 }], receipts: [{ id: 'PT019', date: '2026-10-07', payer: 'Riverstone Equipment', ref: 'SI-202610-019', desc: 'Collection of trade receivable', amt: 12390000 }], payments: [{ id: 'PC019', date: '2026-10-14', payee: 'Hoa Son Workplace Supplies', refs: [{ ref: 'HD019', amt: 15921400 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-20', cc: 'Finance', open: 8079000, openDate: '2026-10-10', closeDate: '2026-10-24', invoices: [{ id: 'HD020', date: '2026-10-12', sup: 'An Khue Office Supply', gross: 11040700 }], receipts: [{ id: 'PT020', date: '2026-10-11', payer: 'Mekong Meridian Trading', ref: 'SI-202610-020', desc: 'Partial collection of trade receivable', amt: 13224000 }], payments: [{ id: 'PC020', date: '2026-10-18', payee: 'An Khue Office Supply', refs: [{ ref: 'HD020', amt: 11040700 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-21', cc: 'Records Management', open: 13836000, openDate: '2026-10-02', closeDate: '2026-10-16', invoices: [], receipts: [{ id: 'PT021', date: '2026-10-03', payer: 'Lotus Ridge Services', ref: 'SI-202610-021', desc: 'Collection of trade receivable', amt: 1633000 }], payments: [{ id: 'PC021', date: '2026-10-10', payee: 'Administration Cash Desk', refs: [{ ref: 'ER-021', amt: 205000 }], desc: 'Local courier expense', acct: '642' }] },
  { id: 'set-22', cc: 'Administration', open: 6334000, openDate: '2026-10-06', closeDate: '2026-10-20', invoices: [{ id: 'HD022', date: '2026-10-08', sup: 'Nam Thao Equipment Services', gross: 3390200 }], receipts: [], payments: [{ id: 'PC022', date: '2026-10-14', payee: 'Nam Thao Equipment Services', refs: [{ ref: 'HD022', amt: 3390200 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-23', cc: 'Procurement', open: 14494600, openDate: '2026-10-03', closeDate: '2026-10-17', invoices: [{ id: 'HD023', date: '2026-10-05', sup: 'Bac Minh Print Services', gross: 18349100 }, { id: 'HD023B', date: '2026-10-07', sup: 'Bac Minh Print Services', gross: 1996500 }], receipts: [{ id: 'PT023', date: '2026-10-04', payer: 'Orchid Harbor Trading', ref: 'SI-202610-023', desc: 'Collection of trade receivable', amt: 5851000 }], payments: [{ id: 'PC023', date: '2026-10-11', payee: 'Bac Minh Print Services', refs: [{ ref: 'HD023', amt: 18349100 }, { ref: 'HD023B', amt: 1996500 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-24', cc: 'Finance', open: 20777000, openDate: '2026-10-07', closeDate: '2026-10-21', invoices: [{ id: 'HD024', date: '2026-10-09', sup: 'Hoa Son Workplace Supplies', gross: 8923200 }], receipts: [{ id: 'PT024', date: '2026-10-08', payer: 'Horizon Homeware', ref: 'SI-202610-024', desc: 'Partial collection of trade receivable', amt: 8474000 }, { id: 'PT024B', date: '2026-10-13', payer: 'Lotus Ridge Services', ref: 'SI-202610-024B', desc: 'Partial collection of trade receivable', amt: 5877000 }], payments: [{ id: 'PC024', date: '2026-10-15', payee: 'Hoa Son Workplace Supplies', refs: [{ ref: 'HD024', amt: 8923200 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-25', cc: 'Records Management', open: 8589000, openDate: '2026-10-06', closeDate: '2026-10-20', invoices: [{ id: 'HD025', date: '2026-10-08', sup: 'An Khue Office Supply', gross: 9364300 }], receipts: [{ id: 'PT025', date: '2026-10-07', payer: 'Riverstone Equipment', ref: 'SI-202610-025', desc: 'Collection of trade receivable', amt: 8651000 }], payments: [{ id: 'PC025', date: '2026-10-14', payee: 'An Khue Office Supply', refs: [{ ref: 'HD025', amt: 9364300 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-26', cc: 'Administration', open: 16798000, openDate: '2026-10-02', closeDate: '2026-10-16', invoices: [{ id: 'HD026', date: '2026-10-04', sup: 'Lam Giang Document Services', gross: 15272400 }], receipts: [{ id: 'PT026', date: '2026-10-03', payer: 'Mekong Meridian Trading', ref: 'SI-202610-026', desc: 'Collection of trade receivable', amt: 5274000 }], payments: [{ id: 'PC026', date: '2026-10-10', payee: 'Lam Giang Document Services', refs: [{ ref: 'HD026', amt: 15272400 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-27', cc: 'Procurement', open: 11180100, openDate: '2026-10-06', closeDate: '2026-10-20', invoices: [{ id: 'HD027', date: '2026-10-08', sup: 'Nam Thao Equipment Services', gross: 20824100 }], receipts: [{ id: 'PT027', date: '2026-10-07', payer: 'Lotus Ridge Services', ref: 'SI-202610-027', desc: 'Collection of trade receivable', amt: 9644000 }], payments: [{ id: 'PC027', date: '2026-10-14', payee: 'Nam Thao Equipment Services', refs: [{ ref: 'HD027', amt: 20824100 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-28', cc: 'Finance', open: 8543000, openDate: '2026-10-04', closeDate: '2026-10-18', invoices: [{ id: 'HD028', date: '2026-10-06', sup: 'Bac Minh Print Services', gross: 833800 }], receipts: [{ id: 'PT028', date: '2026-10-05', payer: 'Silver Reed Retail', ref: 'SI-202610-028', desc: 'Partial collection of trade receivable', amt: 10124000 }], payments: [{ id: 'PC028', date: '2026-10-12', payee: 'Bac Minh Print Services', refs: [{ ref: 'HD028', amt: 833800 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-29', cc: 'Records Management', open: 8882000, openDate: '2026-11-04', closeDate: '2026-11-18', invoices: [], receipts: [{ id: 'PT029', date: '2026-11-05', payer: 'Orchid Harbor Trading', ref: 'SI-202611-029', desc: 'Collection of trade receivable', amt: 9464000 }], payments: [{ id: 'PC029', date: '2026-11-12', payee: 'Administration Cash Desk', refs: [{ ref: 'ER-029', amt: 148000 }], desc: 'Document handling expense', acct: '642' }] },
  { id: 'set-30', cc: 'Administration', open: 65700800, openDate: '2026-11-04', closeDate: '2026-11-18', invoices: [{ id: 'HD030', date: '2026-11-06', sup: 'An Khue Office Supply', gross: 65700800 }], receipts: [], payments: [{ id: 'PC030', date: '2026-11-12', payee: 'An Khue Office Supply', refs: [{ ref: 'HD030', amt: 65700800 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-31', cc: 'Procurement', open: 12555200, openDate: '2026-11-05', closeDate: '2026-11-19', invoices: [{ id: 'HD031', date: '2026-11-07', sup: 'Lam Giang Document Services', gross: 9042000 }, { id: 'HD031B', date: '2026-11-09', sup: 'Lam Giang Document Services', gross: 4831200 }], receipts: [{ id: 'PT031', date: '2026-11-06', payer: 'Riverstone Equipment', ref: 'SI-202611-031', desc: 'Collection of trade receivable', amt: 1318000 }], payments: [{ id: 'PC031', date: '2026-11-13', payee: 'Lam Giang Document Services', refs: [{ ref: 'HD031', amt: 9042000 }, { ref: 'HD031B', amt: 4831200 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-32', cc: 'Finance', open: 13407000, openDate: '2026-11-06', closeDate: '2026-11-20', invoices: [{ id: 'HD032', date: '2026-11-08', sup: 'Nam Thao Equipment Services', gross: 10200300 }], receipts: [{ id: 'PT032', date: '2026-11-07', payer: 'Mekong Meridian Trading', ref: 'SI-202611-032', desc: 'Partial collection of trade receivable', amt: 9394000 }, { id: 'PT032B', date: '2026-11-12', payer: 'Orchid Harbor Trading', ref: 'SI-202611-032B', desc: 'Partial collection of trade receivable', amt: 2682000 }], payments: [{ id: 'PC032', date: '2026-11-14', payee: 'Nam Thao Equipment Services', refs: [{ ref: 'HD032', amt: 10200300 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-33', cc: 'Records Management', open: 6938000, openDate: '2026-11-04', closeDate: '2026-11-18', invoices: [{ id: 'HD033', date: '2026-11-06', sup: 'Bac Minh Print Services', gross: 8705400 }], receipts: [{ id: 'PT033', date: '2026-11-05', payer: 'Lotus Ridge Services', ref: 'SI-202611-033', desc: 'Collection of trade receivable', amt: 11141000 }], payments: [{ id: 'PC033', date: '2026-11-12', payee: 'Bac Minh Print Services', refs: [{ ref: 'HD033', amt: 8705400 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-34', cc: 'Administration', open: 3500100, openDate: '2026-11-02', closeDate: '2026-11-16', invoices: [{ id: 'HD034', date: '2026-11-04', sup: 'Hoa Son Workplace Supplies', gross: 13168100 }], receipts: [{ id: 'PT034', date: '2026-11-03', payer: 'Silver Reed Retail', ref: 'SI-202611-034', desc: 'Collection of trade receivable', amt: 9668000 }], payments: [{ id: 'PC034', date: '2026-11-10', payee: 'Hoa Son Workplace Supplies', refs: [{ ref: 'HD034', amt: 13168100 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-35', cc: 'Procurement', open: 27578000, openDate: '2026-11-06', closeDate: '2026-11-20', invoices: [{ id: 'HD035', date: '2026-11-08', sup: 'An Khue Office Supply', gross: 20416000 }], receipts: [{ id: 'PT035', date: '2026-11-07', payer: 'Orchid Harbor Trading', ref: 'SI-202611-035', desc: 'Collection of trade receivable', amt: 7436000 }], payments: [{ id: 'PC035', date: '2026-11-14', payee: 'An Khue Office Supply', refs: [{ ref: 'HD035', amt: 20416000 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-36', cc: 'Finance', open: 6624500, openDate: '2026-11-10', closeDate: '2026-11-24', invoices: [{ id: 'HD036', date: '2026-11-12', sup: 'Lam Giang Document Services', gross: 7584500 }], receipts: [{ id: 'PT036', date: '2026-11-11', payer: 'Horizon Homeware', ref: 'SI-202611-036', desc: 'Partial collection of trade receivable', amt: 960000 }], payments: [{ id: 'PC036', date: '2026-11-18', payee: 'Lam Giang Document Services', refs: [{ ref: 'HD036', amt: 7584500 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-37', cc: 'Records Management', open: 9560000, openDate: '2026-11-10', closeDate: '2026-11-24', invoices: [], receipts: [{ id: 'PT037', date: '2026-11-11', payer: 'Riverstone Equipment', ref: 'SI-202611-037', desc: 'Collection of trade receivable', amt: 8968000 }], payments: [{ id: 'PC037', date: '2026-11-18', payee: 'Administration Cash Desk', refs: [{ ref: 'ER-037', amt: 153000 }], desc: 'Office access card replacement', acct: '642' }] },
  { id: 'set-38', cc: 'Administration', open: 24074600, openDate: '2026-11-10', closeDate: '2026-11-24', invoices: [{ id: 'HD038', date: '2026-11-12', sup: 'Bac Minh Print Services', gross: 24074600 }], receipts: [], payments: [{ id: 'PC038', date: '2026-11-18', payee: 'Bac Minh Print Services', refs: [{ ref: 'HD038', amt: 24074600 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-39', cc: 'Procurement', open: 4658600, openDate: '2026-11-04', closeDate: '2026-11-18', invoices: [{ id: 'HD039', date: '2026-11-06', sup: 'Hoa Son Workplace Supplies', gross: 754600 }, { id: 'HD039B', date: '2026-11-08', sup: 'Hoa Son Workplace Supplies', gross: 6611000 }], receipts: [{ id: 'PT039', date: '2026-11-05', payer: 'Lotus Ridge Services', ref: 'SI-202611-039', desc: 'Collection of trade receivable', amt: 2707000 }], payments: [{ id: 'PC039', date: '2026-11-12', payee: 'Hoa Son Workplace Supplies', refs: [{ ref: 'HD039', amt: 754600 }, { ref: 'HD039B', amt: 6611000 }], desc: 'Supplier invoice settlement', acct: '331' }] },
  { id: 'set-40', cc: 'Finance', open: 52003300, openDate: '2026-11-08', closeDate: '2026-11-22', invoices: [{ id: 'HD040', date: '2026-11-10', sup: 'An Khue Office Supply', gross: 62549300 }], receipts: [{ id: 'PT040', date: '2026-11-09', payer: 'Silver Reed Retail', ref: 'SI-202611-040', desc: 'Partial collection of trade receivable', amt: 2083000 }, { id: 'PT040B', date: '2026-11-14', payer: 'Riverstone Equipment', ref: 'SI-202611-040B', desc: 'Partial collection of trade receivable', amt: 8463000 }], payments: [{ id: 'PC040', date: '2026-11-16', payee: 'An Khue Office Supply', refs: [{ ref: 'HD040', amt: 62549300 }], desc: 'Supplier invoice settlement', acct: '331' }] }
];

// Nội dung nguyên văn HD001 & HD002 để khớp tuyệt đối các test case TC-01..TC-20
const EXACT_FILES = {
  'set-01/01-invoices/HD001.csv': [
    'invoice_id,issue_date,supplier,buyer,cost_center,purchase_order,receiving_ref,line_no,description,uom,quantity,unit_price_vnd,discount_vnd,net_vnd,vat_rate_pct,vat_vnd,gross_vnd,currency',
    'HD001,2026-09-06,Lam Giang Document Services,Meridian Record Services,Records Management,PO-001,GRN-001,1,Indexed document scanning,batch,12,380000,0,4560000,10,456000,5016000,VND',
    'HD001,2026-09-06,Lam Giang Document Services,Meridian Record Services,Records Management,PO-001,GRN-001,2,Local delivery,trip,4,117000,0,468000,10,46800,514800,VND',
    'HD001,2026-09-06,Lam Giang Document Services,Meridian Record Services,Records Management,PO-001,GRN-001,3,Archive storage,month,5,595000,0,2975000,10,297500,3272500,VND',
    'HD001,2026-09-06,Lam Giang Document Services,Meridian Record Services,Records Management,PO-001,GRN-001,4,A4 paper,ream,2,72000,0,144000,10,14400,158400,VND',
    'HD001,2026-09-06,Lam Giang Document Services,Meridian Record Services,Records Management,PO-001,GRN-001,5,Lever-arch file,piece,8,67000,0,536000,10,53600,589600,VND',
    'HD001,2026-09-06,Lam Giang Document Services,Meridian Record Services,Records Management,PO-001,GRN-001,6,Document sleeves,pack,7,29000,0,203000,10,20300,223300,VND',
    'HD001,2026-09-06,Lam Giang Document Services,Meridian Record Services,Records Management,PO-001,GRN-001,7,Archive carton,piece,3,43000,0,129000,10,12900,141900,VND',
    'HD001,2026-09-06,Lam Giang Document Services,Meridian Record Services,Records Management,PO-001,GRN-001,8,Barcode labels,roll,6,90000,27000,513000,10,51300,564300,VND',
    'HD001,2026-09-06,Lam Giang Document Services,Meridian Record Services,Records Management,PO-001,GRN-001,9,Printer toner,piece,14,748000,0,10472000,10,1047200,11519200,VND'
  ].join('\n'),
  'set-02/01-invoices/HD002.csv': [
    'invoice_id,issue_date,supplier,buyer,cost_center,purchase_order,receiving_ref,line_no,description,uom,quantity,unit_price_vnd,discount_vnd,net_vnd,vat_rate_pct,vat_vnd,gross_vnd,currency',
    'HD002,2026-09-12,Nam Thao Equipment Services,Meridian Record Services,Administration,PO-002,GRN-002,1,Barcode labels,roll,11,90000,0,990000,10,99000,1089000,VND',
    'HD002,2026-09-12,Nam Thao Equipment Services,Meridian Record Services,Administration,PO-002,GRN-002,2,Printer toner,piece,4,748000,0,2992000,10,299200,3291200,VND',
    'HD002,2026-09-12,Nam Thao Equipment Services,Meridian Record Services,Administration,PO-002,GRN-002,3,Document binding,volume,10,54000,0,540000,10,54000,594000,VND',
    'HD002,2026-09-12,Nam Thao Equipment Services,Meridian Record Services,Administration,PO-002,GRN-002,4,Indexed document scanning,batch,1,380000,0,380000,10,38000,418000,VND',
    'HD002,2026-09-12,Nam Thao Equipment Services,Meridian Record Services,Administration,PO-002,GRN-002,5,Local delivery,trip,13,117000,0,1521000,10,152100,1673100,VND',
    'HD002,2026-09-12,Nam Thao Equipment Services,Meridian Record Services,Administration,PO-002,GRN-002,6,Archive storage,month,3,595000,0,1785000,10,178500,1963500,VND',
    'HD002,2026-09-12,Nam Thao Equipment Services,Meridian Record Services,Administration,PO-002,GRN-002,7,A4 paper,ream,1,72000,3000,69000,10,6900,75900,VND',
    'HD002,2026-09-12,Nam Thao Equipment Services,Meridian Record Services,Administration,PO-002,GRN-002,8,Lever-arch file,piece,2,67000,0,134000,10,13400,147400,VND',
    'HD002,2026-09-12,Nam Thao Equipment Services,Meridian Record Services,Administration,PO-002,GRN-002,9,Document sleeves,pack,8,29000,0,232000,10,23200,255200,VND',
    'HD002,2026-09-12,Nam Thao Equipment Services,Meridian Record Services,Administration,PO-002,GRN-002,10,Archive carton,piece,11,43000,0,473000,10,47300,520300,VND',
    'HD002,2026-09-12,Nam Thao Equipment Services,Meridian Record Services,Administration,PO-002,GRN-002,11,Barcode labels,roll,12,90000,0,1080000,10,108000,1188000,VND'
  ].join('\n')
};

const DENOMS = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100];

function formatDenominations(amount) {
  let rem = amount;
  const parts = [];
  for (const d of DENOMS) {
    const cnt = Math.floor(rem / d);
    if (cnt > 0) {
      parts.push(`${cnt} × VND ${d}`);
      rem -= cnt * d;
    }
  }
  return parts.length ? parts.join(' + ') : 'None';
}

function buildInvoiceCsv(inv, costCenter) {
  const po = `PO-${inv.id.slice(2)}`;
  const grn = `GRN-${inv.id.slice(2)}`;
  const header = 'invoice_id,issue_date,supplier,buyer,cost_center,purchase_order,receiving_ref,line_no,description,uom,quantity,unit_price_vnd,discount_vnd,net_vnd,vat_rate_pct,vat_vnd,gross_vnd,currency';
  const totalNet = Math.round(inv.gross / 1.1);
  const vat = inv.gross - totalNet;
  const line = `${inv.id},${inv.date},${inv.sup},Meridian Record Services,${costCenter},${po},${grn},1,Records management supply & service,lot,1,${totalNet},0,${totalNet},10,${vat},${inv.gross},VND`;
  return `${header}\n${line}`;
}

function buildBaseline200(outDir, mtimeMs = T0_MS) {
  fs.mkdirSync(outDir, { recursive: true });
  const tSec = mtimeMs / 1000;
  let count = 0;

  const writeDoc = (rel, content) => {
    const abs = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
    fs.utimesSync(abs, tSec, tSec);
    count += 1;
  };

  for (const s of SETS_META) {
    for (const inv of s.invoices) {
      const rel = `${s.id}/01-invoices/${inv.id}.csv`;
      writeDoc(rel, EXACT_FILES[rel] || buildInvoiceCsv(inv, s.cc));
    }

    for (const rc of s.receipts) {
      const rel = `${s.id}/02-vouchers/receipts/${rc.id}.csv`;
      const content = [
        'voucher_id,posting_date,payer,sales_invoice_ref,description,method,debit_account,credit_account,currency,amount_vnd',
        `${rc.id},${rc.date},${rc.payer},${rc.ref},${rc.desc},Cash,1111,131,VND,${rc.amt}`
      ].join('\n');
      writeDoc(rel, content);
    }

    for (const pm of s.payments) {
      const rel = `${s.id}/02-vouchers/payments/${pm.id}.csv`;
      const rows = [
        'voucher_id,posting_date,payee,supporting_reference,description,method,debit_account,credit_account,currency,amount_vnd',
        ...pm.refs.map((r) => `${pm.id},${pm.date},${pm.payee},${r.ref},${pm.desc},Cash,${pm.acct},1111,VND,${r.amt}`)
      ];
      writeDoc(rel, rows.join('\n'));
    }

    let bal = s.open;
    let totalIn = 0;
    let totalOut = 0;
    const ledgerRows = [
      'posting_date,document_id,description,debit_account,credit_account,receipts_vnd,payments_vnd,balance_vnd',
      `${s.openDate},OPENING,Balance brought forward,,,0,0,${bal}`
    ];
    const vouchers = [];
    for (const rc of s.receipts) {
      bal += rc.amt;
      totalIn += rc.amt;
      vouchers.push(rc.id);
      ledgerRows.push(`${rc.date},${rc.id},${rc.desc},1111,131,${rc.amt},0,${bal}`);
    }
    for (const pm of s.payments) {
      const sumPm = pm.refs.reduce((acc, r) => acc + r.amt, 0);
      bal -= sumPm;
      totalOut += sumPm;
      vouchers.push(pm.id);
      ledgerRows.push(`${pm.date},${pm.id},${pm.desc},${pm.acct},1111,0,${sumPm},${bal}`);
    }
    writeDoc(`${s.id}/03-ledgers/cash-ledger.csv`, ledgerRows.join('\n'));

    const reconContent = [
      `CASH COUNT AND RECONCILIATION — ${s.id.toUpperCase()}`,
      'Entity: Meridian Record Services',
      `Cash account: 1111 | Cost center: ${s.cc}`,
      `Period: ${s.openDate} to ${s.closeDate}`,
      `Count date: ${s.closeDate}`,
      `Opening cash balance: VND ${s.open}`,
      `Cash receipts: VND ${totalIn}`,
      `Cash payments: VND ${totalOut}`,
      `Closing book balance: VND ${bal}`,
      `Denominations counted: ${formatDenominations(bal)}`,
      `Total cash counted: VND ${bal}`,
      'Reconciliation difference: VND 0',
      `Supporting cash vouchers: ${vouchers.join(', ')}`,
      'Counted by: Cash Custodian',
      'Reviewed by: Finance Controller'
    ].join('\n');
    writeDoc(`${s.id}/04-reconciliation/reconciliation.txt`, reconContent);
  }

  return count;
}

function buildFilesystemFixtures(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  // FX-05: Unicode & spaces
  const fx05 = path.join(outDir, 'Hồ sơ tháng 11', 'Phiếu thu tháng 11.csv');
  fs.mkdirSync(path.dirname(fx05), { recursive: true });
  fs.writeFileSync(fx05, 'id,amount\nPT-11,1000000\n', 'utf8');

  // FX-06: Deeply nested folder
  const fx06 = path.join(outDir, 'archive', '2026', '11', 'branch-a', 'cash', 'approved', 'ledger.csv');
  fs.mkdirSync(path.dirname(fx06), { recursive: true });
  fs.writeFileSync(fx06, 'id,balance\n1,500000\n', 'utf8');

  // FX-07: Empty folder
  fs.mkdirSync(path.join(outDir, 'empty-folder'), { recursive: true });

  // FX-08: Symlinks (in-root + out-of-root)
  const linkDir = path.join(outDir, 'symlink-tests');
  fs.mkdirSync(linkDir, { recursive: true });
  const target = path.join(linkDir, 'real-file.txt');
  fs.writeFileSync(target, 'real target\n', 'utf8');
  try {
    const inLink = path.join(linkDir, 'in-root-link.txt');
    const outLink = path.join(linkDir, 'out-of-root-etc');
    if (!fs.existsSync(inLink)) fs.symlinkSync(target, inLink);
    if (!fs.existsSync(outLink)) fs.symlinkSync('/etc/hosts', outLink);
  } catch {
    // Platform không hỗ trợ symlink
  }
  return outDir;
}

function buildBenchmarkCorpus(totalFiles, outDir) {
  const copies = Math.ceil(totalFiles / 200);
  fs.mkdirSync(outDir, { recursive: true });
  let count = 0;
  for (let i = 1; i <= copies; i++) {
    const child = path.join(outDir, `batch-${String(i).padStart(3, '0')}`);
    count += buildBaseline200(child);
  }
  return count;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args[0] === '--fx') {
    const dest = path.resolve(args[1] || path.join(__dirname, '..', 'datasets', 'filesystem-fixtures'));
    buildFilesystemFixtures(dest);
    console.log('Đã tạo filesystem fixtures tại:', dest);
  } else if (args[0] === '--bench') {
    const n = Number(args[1] || 2000);
    const dest = path.resolve(args[2] || path.join(__dirname, '..', 'datasets', `bench-${n}`));
    const c = buildBenchmarkCorpus(n, dest);
    console.log(`Đã tạo benchmark corpus (${c} tệp) tại:`, dest);
  } else {
    const dest = path.resolve(args[0] || path.join(__dirname, '..', 'datasets', 'baseline-200'));
    const c = buildBaseline200(dest);
    console.log(`Đã tạo bộ dữ liệu W1.3 (${c} tệp) tại:`, dest);
  }
}

module.exports = { SETS_META, buildBaseline200, buildFilesystemFixtures, buildBenchmarkCorpus };

