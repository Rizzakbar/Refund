export type CustomerType = 'NC' | 'TR-09' | 'BPPD';

export type RefundStatus = 'REQ' | 'VER' | 'APP' | 'PAID' | 'REJ';

export type ReasonCode = 'SLA-TECH' | 'AREA-N/A' | 'CUST-CHG' | 'PAY-ERR';

export type PicTeam = 'CS' | 'TEKNIS' | 'FINANCE';

export type InternalTeamRole = 'ALL' | 'CS' | 'TEKNIS' | 'FINANCE';

export type StaffRole = 'CS' | 'TECH' | 'FINANCE' | 'ADMIN';

export interface StaffUserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: StaffRole;
  active: boolean;
}

export interface StageTimestamps {
  REQ: string;
  VER?: string;
  APP?: string;
  PAID?: string;
  REJ?: string;
}

/**
 * Payload Form Registrasi Baru (CREATE) untuk Google Apps Script API.
 */
export interface CreateRefundPayload {
  ACCT_ID: string;
  CASE_ID: string;
  NAMA_PLG: string;
  NO_TLP: string;
  ALAMAT: string;
  PERUMAHAN: string;
  KECAMATAN: string;
  KPP: string;
  CUSTOMER_TYPE: CustomerType;
  CONTACT_METHOD: string;
  INPUTER: string;
  CODE: string;
  KETERANGAN: string;
  NOMINAL?: number;
}

/**
 * Payload Form Update Progress (UPDATE) untuk Google Apps Script API.
 */
export interface UpdateRefundPayload {
  ACCT_ID: string;
  STATUS: RefundStatus;
  CODE: string;
  PIC: PicTeam;
  KETERANGAN_CC: string;
  KETERANGAN_CASE: string;
}

/**
 * Representasi lengkap baris database existing dari endpoint `?action=GET_ALL`.
 */
export interface RefundRecord {
  NO: string;
  ACCT_ID: string;
  NAMA_PLG: string;
  ALAMAT: string;
  NAMA_CASE: string;
  CONTACT_CLASS: string;
  CONTACT_TYPE: string;
  KETERANGAN: string;
  NO_TLP: string;
  TANGGAL_CASE: string;
  STATUS: RefundStatus;
  INPUTER: string;
  KPP: string;
  TANGGAL_COMPLETE: string;
  KETERANGAN_CC: string;
  CASE_ID: string;
  PERUMAHAN: string;
  KECAMATAN: string;
  CUSTOMER_TYPE: CustomerType;
  KETERANGAN_CASE: string;
  SLA_Complete: string;
  CODE: string;
  PIC: PicTeam;
  PIC_SAAT_INI: PicTeam;
  SLA_PROSEDUR: string;
  COMPLETE: string;
  UNCOMPLETE: string;
  TARGET_SLA: string;
  NOMINAL?: number;
}

/**
 * Alias kompatibilitas untuk modul lain bila dibutuhkan.
 */
export type RefundRequest = RefundRecord & {
  id: string;
  lookupId?: string;
  stageTimestamps: StageTimestamps;
  createdAt: string;
  updatedAt: string;
};

/**
 * Respon endpoint `?action=TRACK&acct_id=...&no_tlp=...` untuk Portal Pelanggan.
 */
export interface TrackRefundResult {
  ACCT_ID: string;
  CASE_ID: string;
  NAMA_PLG: string;
  ALAMAT: string;
  TANGGAL_CASE: string;
  STATUS: RefundStatus;
  PIC_SAAT_INI: PicTeam;
  TANGGAL_COMPLETE: string;
  TARGET_SLA: string;
  CUSTOMER_TYPE: CustomerType;
}

export interface RefundLookupRecord {
  lookupId: string;
  requestId: string;
  ACCT_ID: string;
  CUSTOMER_TYPE: CustomerType;
  NAMA_MASKED: string;
  fullPhoneHash: string;
  STATUS: RefundStatus;
  PIC_SAAT_INI: PicTeam;
  NOMINAL?: number;
  stageTimestamps: StageTimestamps;
  createdAt: string;
  updatedAt: string;
}

export const BLUEPRINT_LIMITS = {
  ACCT_ID_MIN: 4,
  ACCT_ID_MAX: 40,
  UPPER_CODE_PATTERN: /^[A-Z0-9-]+$/,
  CASE_ID_MIN: 4,
  CASE_ID_MAX: 40,
  NAMA_PLG_MIN: 2,
  NAMA_PLG_MAX: 120,
  NO_TLP_MIN: 4,
  NO_TLP_MAX: 24,
  ALAMAT_MIN: 2,
  ALAMAT_MAX: 300,
  PERUMAHAN_MAX: 120,
  KECAMATAN_MAX: 100,
  KPP_MAX: 60,
  CONTACT_METHOD_MIN: 2,
  CONTACT_METHOD_MAX: 60,
  INPUTER_MIN: 2,
  INPUTER_MAX: 120,
  KETERANGAN_MAX: 1000,
  KETERANGAN_CC_MAX: 1000,
  KETERANGAN_CASE_MIN: 3,
  KETERANGAN_CASE_MAX: 500,
  MAX_AMOUNT_IDR: 1000000000,
} as const;

export const CUSTOMER_TYPE_OPTIONS: Record<
  CustomerType,
  {
    code: CustomerType;
    label: string;
    example: string;
  }
> = {
  NC: {
    code: 'NC',
    label: 'NC — Sambungan Baru',
    example: 'NC-2026-88510',
  },
  'TR-09': {
    code: 'TR-09',
    label: 'TR-09 — Permohonan / Layanan Teknik',
    example: 'TR-09-2026-44210',
  },
  BPPD: {
    code: 'BPPD',
    label: 'BPPD — Biaya Pendaftaran / Dokumen',
    example: 'BPPD-2026-19420',
  },
};

export const CONTACT_METHODS = [
  'Loket / Walk-in',
  'WhatsApp Resmi',
  'Call Center / Telepon',
  'Email Layanan',
  'Aplikasi Pelanggan',
] as const;

export const PIC_TEAMS: Record<PicTeam, { code: PicTeam; label: string }> = {
  CS: { code: 'CS', label: 'Tim Customer Service (CS)' },
  TEKNIS: { code: 'TEKNIS', label: 'Tim Teknis' },
  FINANCE: { code: 'FINANCE', label: 'Tim Finance / Keuangan' },
};

export const REASON_CODES: Record<
  ReasonCode,
  { code: ReasonCode; label: string; description: string }
> = {
  'SLA-TECH': {
    code: 'SLA-TECH',
    label: 'Keterlambatan Jadwal Pemasangan',
    description: 'Tim lapangan melewati batas waktu SLA pemasangan sambungan.',
  },
  'AREA-N/A': {
    code: 'AREA-N/A',
    label: 'Jaringan Tidak Tersedia',
    description: 'Pipa distribusi atau tekanan air belum menjangkau lokasi pemohon.',
  },
  'CUST-CHG': {
    code: 'CUST-CHG',
    label: 'Pembatalan / Pindah Lokasi Pelanggan',
    description: 'Pemohon membatalkan permohonan atau pindah alamat sebelum penyambungan.',
  },
  'PAY-ERR': {
    code: 'PAY-ERR',
    label: 'Kesalahan Pembayaran',
    description: 'Pembayaran ganda, kelebihan bayar, atau salah input nominal tagihan.',
  },
};

export const STATUS_META: Record<
  RefundStatus,
  {
    code: RefundStatus;
    title: string;
    shortLabel: string;
    customerDescription: string;
    slaDays: number;
  }
> = {
  REQ: {
    code: 'REQ',
    title: 'Pengajuan Diterima oleh CS',
    shortLabel: 'Diterima',
    customerDescription:
      'Permohonan pengembalian dana Anda telah tercatat dalam sistem.',
    slaDays: 14,
  },
  VER: {
    code: 'VER',
    title: 'Verifikasi & Validasi Teknis Lapangan',
    shortLabel: 'Terverifikasi',
    customerDescription:
      'Pemeriksaan teknis lapangan dan berita acara pembatalan telah divalidasi.',
    slaDays: 10,
  },
  APP: {
    code: 'APP',
    title: 'Persetujuan & Antrean Pembayaran Keuangan',
    shortLabel: 'Disetujui',
    customerDescription:
      'Nilai pengembalian dana telah disetujui dan masuk antrean pencairan Tim Finance.',
    slaDays: 5,
  },
  PAID: {
    code: 'PAID',
    title: 'Dana Ditransfer ke Pelanggan',
    shortLabel: 'Dibayar',
    customerDescription:
      'Dana pengembalian telah berhasil ditransfer ke rekening terdaftar Anda.',
    slaDays: 0,
  },
  REJ: {
    code: 'REJ',
    title: 'Ditolak / Dibatalkan',
    shortLabel: 'Ditolak',
    customerDescription:
      'Permohonan pengembalian dana ini tidak dapat disetujui. Silakan hubungi Customer Service dengan menyertakan ACCT_ID Anda.',
    slaDays: 0,
  },
};
