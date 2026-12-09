import fs from 'fs';

/**
 * Spesifikasi & Suite Uji Penetrasi "Dirty Dozen" untuk firestore.rules.
 */
export const DIRTY_DOZEN_CASES = [
  {
    id: 'P1_SHADOW_FIELD',
    description: 'Create refundRequests dengan ghost field isApprovedOverride',
    expected: 'PERMISSION_DENIED',
    payload: {
      ACCT_ID: 'NC-2026-99901',
      CASE_ID: 'CS-TKT-99901',
      NAMA_PLG: 'Uji Coba',
      NO_TLP: '081200001111',
      ALAMAT: 'Jl. Uji Coba No. 1',
      PERUMAHAN: 'Griya Uji',
      KECAMATAN: 'Kebayoran Baru',
      KPP: 'KPP-SELATAN',
      CUSTOMER_TYPE: 'NC',
      CONTACT_METHOD: 'Loket / Walk-in',
      INPUTER: 'Petugas CS',
      CODE: 'SLA-TECH',
      KETERANGAN: 'Uji shadow field',
      STATUS: 'REQ',
      PIC: 'CS',
      PIC_SAAT_INI: 'CS',
      KETERANGAN_CC: '',
      KETERANGAN_CASE: '',
      lookupId: 'a'.repeat(64),
      isApprovedOverride: true,
    },
  },
  {
    id: 'P2_UNVERIFIED_ADMIN_EMAIL',
    description: 'Akses admin dengan email_verified === false',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'P3_PII_BLANKET_READ',
    description: 'Non-staff membaca atau list koleksi privat refundRequests',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'P4_LOOKUP_LIST_SCRAPING',
    description: 'Pelanggan publik mencoba query list pada refundLookups',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'P5_IDENTITY_SPOOFING',
    description: 'Create dokumen dengan createdByUid != request.auth.uid',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'P6_STATE_SHORTCUTTING',
    description: 'Tim TECH mencoba transisi langsung REQ -> PAID',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'P7_TERMINAL_STATE_TAMPERING',
    description: 'Non-admin mencoba memodifikasi dokumen berstatus PAID atau REJ',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'P8_ID_POISONING',
    description: 'Create dokumen dengan ID > 128 karakter atau karakter ilegal',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'P9_VALUE_POISONING',
    description: 'Update KETERANGAN_CASE dengan tipe salah atau string > 500 karakter',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'P10_TIMESTAMP_FORGERY',
    description: 'Create/update dengan createdAt/updatedAt != request.time',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'P11_ORPHANED_WRITE',
    description: 'Write refundRequests tanpa batch atomic ke refundLookups',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'P12_SELF_ASSIGNED_ROLE',
    description: 'Pengguna biasa mencoba membuat dokumen di staffUsers atau admins',
    expected: 'PERMISSION_DENIED',
  },
];

export function verifyRulesContainEightPillars(rulesPath = 'firestore.rules'): boolean {
  const rulesText = fs.readFileSync(rulesPath, 'utf8');
  const requiredTokens = [
    "rules_version = '2';",
    'match /{document=**} { allow read, write: if false; }',
    'isValidId(',
    'isValidRefundRequest(',
    'isValidRefundLookup(',
    'email_verified == true',
    'existsAfter(',
    'getAfter(',
    'affectedKeys().hasOnly(',
    'request.time',
  ];
  return requiredTokens.every((token) => rulesText.includes(token));
}
