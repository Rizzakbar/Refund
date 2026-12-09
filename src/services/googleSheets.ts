import {
  BLUEPRINT_LIMITS,
  CreateRefundPayload,
  CustomerType,
  ReasonCode,
  RefundRecord,
} from '../types/refund';
import { getLastFourDigits, inferCustomerType } from './refundStorage';

export const SHEET_COLUMNS = [
  'ACCT_ID',
  'CASE_ID',
  'NAMA_PLG',
  'NO_TLP',
  'ALAMAT',
  'PERUMAHAN',
  'KECAMATAN',
  'KPP',
  'CUSTOMER_TYPE',
  'CONTACT_METHOD',
  'INPUTER',
  'CODE',
  'KETERANGAN',
  'NOMINAL',
  'STATUS',
  'PIC',
  'PIC_SAAT_INI',
  'KETERANGAN_CC',
  'KETERANGAN_CASE',
  'CREATED_AT',
  'UPDATED_AT',
] as const;

export class WorkspaceAuthExpiredError extends Error {
  constructor(
    message = 'Sesi otorisasi Google Sheets telah berakhir. Silakan hubungkan ulang akun Google Anda.'
  ) {
    super(message);
    this.name = 'WorkspaceAuthExpiredError';
  }
}

export interface DriveSpreadsheetFile {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface SheetTabInfo {
  sheetId: number;
  title: string;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl?: string;
  sheets: SheetTabInfo[];
}

export interface SheetImportedRow {
  rowNumber: number;
  payload: CreateRefundPayload;
}

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(
    /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,120})(?:[/?#].*)?$/
  );
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }

  if (/^[a-zA-Z0-9_-]{10,120}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export function isSafeGoogleDocUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'docs.google.com' ||
        parsed.hostname === 'drive.google.com')
    );
  } catch {
    return false;
  }
}

function escapeSheetTitle(sheetTitle: string): string {
  const escaped = sheetTitle.replace(/'/g, "''");
  return `'${escaped}'`;
}

async function workspaceFetchJson<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401) {
    throw new WorkspaceAuthExpiredError();
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const errObj = data.error as { message?: string } | undefined;
    throw new Error(
      errObj?.message || `Permintaan Google API gagal (HTTP ${res.status}).`
    );
  }

  return data as T;
}

export async function listDriveSpreadsheets(
  accessToken: string
): Promise<DriveSpreadsheetFile[]> {
  const params = new URLSearchParams({
    q: "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false",
    fields: 'files(id,name,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '25',
  });

  const data = await workspaceFetchJson<{ files?: DriveSpreadsheetFile[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );

  return Array.isArray(data.files) ? data.files : [];
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const params = new URLSearchParams({
    fields:
      'spreadsheetId,properties.title,spreadsheetUrl,sheets.properties(sheetId,title)',
  });

  const data = await workspaceFetchJson<{
    spreadsheetId?: string;
    properties?: { title?: string };
    spreadsheetUrl?: string;
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?${params.toString()}`,
    accessToken
  );

  const sheets: SheetTabInfo[] = (data.sheets ?? [])
    .map((s) => ({
      sheetId: Number(s.properties?.sheetId ?? 0),
      title: String(s.properties?.title ?? ''),
    }))
    .filter((s) => s.title.length > 0);

  return {
    spreadsheetId: String(data.spreadsheetId ?? spreadsheetId),
    title: String(data.properties?.title ?? 'Spreadsheet Tanpa Judul'),
    spreadsheetUrl: data.spreadsheetUrl,
    sheets,
  };
}

export async function createRefundSpreadsheet(
  accessToken: string,
  spreadsheetTitle = 'Database Portal Refund (NC, TR-09, BPPD)'
): Promise<SpreadsheetMetadata> {
  const defaultTab = 'Refund_Master';

  const created = await workspaceFetchJson<{
    spreadsheetId: string;
    properties?: { title?: string };
    spreadsheetUrl?: string;
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title: spreadsheetTitle },
      sheets: [{ properties: { title: defaultTab } }],
    }),
  });

  const targetRange = encodeURIComponent(`${escapeSheetTitle(defaultTab)}!A1`);
  await workspaceFetchJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      created.spreadsheetId
    )}/values/${targetRange}?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: `${escapeSheetTitle(defaultTab)}!A1`,
        majorDimension: 'ROWS',
        values: [[...SHEET_COLUMNS]],
      }),
    }
  );

  return {
    spreadsheetId: created.spreadsheetId,
    title: String(created.properties?.title ?? spreadsheetTitle),
    spreadsheetUrl: created.spreadsheetUrl,
    sheets: (created.sheets ?? []).map((s) => ({
      sheetId: Number(s.properties?.sheetId ?? 0),
      title: String(s.properties?.title ?? defaultTab),
    })),
  };
}

function normalizeCustomerType(
  raw: string,
  acctId: string
): CustomerType {
  const upper = raw.trim().toUpperCase();
  if (upper === 'NC' || upper === 'TR-09' || upper === 'BPPD') {
    return upper;
  }
  if (upper === 'TR09') return 'TR-09';
  return inferCustomerType(acctId);
}

function normalizeReasonCode(raw: string): ReasonCode {
  const upper = raw.trim().toUpperCase();
  if (
    upper === 'SLA-TECH' ||
    upper === 'AREA-N/A' ||
    upper === 'CUST-CHG' ||
    upper === 'PAY-ERR'
  ) {
    return upper;
  }
  return 'SLA-TECH';
}

export async function readRefundRowsFromSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<{
  headers: string[];
  rows: SheetImportedRow[];
  skippedCount: number;
}> {
  const encodedRange = encodeURIComponent(escapeSheetTitle(sheetTitle));
  const data = await workspaceFetchJson<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodedRange}`,
    accessToken
  );

  const values = Array.isArray(data.values) ? data.values : [];
  if (values.length < 2) {
    return {
      headers: values[0] ?? [],
      rows: [],
      skippedCount: 0,
    };
  }

  const headers = values[0].map((h) => String(h ?? '').trim().toUpperCase());
  const colIndex = (name: string) => headers.indexOf(name);

  const idxAcct = colIndex('ACCT_ID');
  const idxCase = colIndex('CASE_ID');
  const idxNama = colIndex('NAMA_PLG');
  const idxTlp = colIndex('NO_TLP');
  const idxAlamat = colIndex('ALAMAT');
  const idxPerumahan = colIndex('PERUMAHAN');
  const idxKecamatan = colIndex('KECAMATAN');
  const idxKpp = colIndex('KPP');
  const idxCustType = colIndex('CUSTOMER_TYPE');
  const idxContact = colIndex('CONTACT_METHOD');
  const idxInputer = colIndex('INPUTER');
  const idxCode = colIndex('CODE');
  const idxKeterangan = colIndex('KETERANGAN');
  const idxNominal = colIndex('NOMINAL');

  const rows: SheetImportedRow[] = [];
  let skippedCount = 0;

  for (let i = 1; i < values.length; i += 1) {
    const row = values[i] ?? [];
    const cell = (idx: number) =>
      idx >= 0 && row[idx] !== undefined ? String(row[idx]).trim() : '';

    const acctId = cell(idxAcct).toUpperCase();
    const caseId = cell(idxCase).toUpperCase();
    const namaPlg = cell(idxNama);
    const noTlp = cell(idxTlp);
    const alamat = cell(idxAlamat);

    if (
      !acctId ||
      acctId.length < BLUEPRINT_LIMITS.ACCT_ID_MIN ||
      !BLUEPRINT_LIMITS.UPPER_CODE_PATTERN.test(acctId) ||
      !caseId ||
      caseId.length < BLUEPRINT_LIMITS.CASE_ID_MIN ||
      !BLUEPRINT_LIMITS.UPPER_CODE_PATTERN.test(caseId) ||
      namaPlg.length < BLUEPRINT_LIMITS.NAMA_PLG_MIN ||
      getLastFourDigits(noTlp).length < BLUEPRINT_LIMITS.NO_TLP_MIN ||
      alamat.length < BLUEPRINT_LIMITS.ALAMAT_MIN
    ) {
      skippedCount += 1;
      continue;
    }

    const rawNominal = cell(idxNominal).replace(/[^\d]/g, '');
    const parsedNominal = rawNominal ? Number(rawNominal) : undefined;

    const payload: CreateRefundPayload = {
      ACCT_ID: acctId.slice(0, BLUEPRINT_LIMITS.ACCT_ID_MAX),
      CASE_ID: caseId.slice(0, BLUEPRINT_LIMITS.CASE_ID_MAX),
      NAMA_PLG: namaPlg.slice(0, BLUEPRINT_LIMITS.NAMA_PLG_MAX),
      NO_TLP: noTlp.slice(0, BLUEPRINT_LIMITS.NO_TLP_MAX),
      ALAMAT: alamat.slice(0, BLUEPRINT_LIMITS.ALAMAT_MAX),
      PERUMAHAN: cell(idxPerumahan).slice(0, BLUEPRINT_LIMITS.PERUMAHAN_MAX),
      KECAMATAN: cell(idxKecamatan).slice(0, BLUEPRINT_LIMITS.KECAMATAN_MAX),
      KPP: cell(idxKpp).slice(0, BLUEPRINT_LIMITS.KPP_MAX),
      CUSTOMER_TYPE: normalizeCustomerType(cell(idxCustType), acctId),
      CONTACT_METHOD: (
        cell(idxContact) || 'Google Sheets Import'
      ).slice(0, BLUEPRINT_LIMITS.CONTACT_METHOD_MAX),
      INPUTER: (cell(idxInputer) || 'Import Sheets').slice(
        0,
        BLUEPRINT_LIMITS.INPUTER_MAX
      ),
      CODE: normalizeReasonCode(cell(idxCode)),
      KETERANGAN: (
        cell(idxKeterangan) || 'Diimpor dari Google Sheets'
      ).slice(0, BLUEPRINT_LIMITS.KETERANGAN_MAX),
    };

    if (
      typeof parsedNominal === 'number' &&
      Number.isFinite(parsedNominal) &&
      parsedNominal > 0 &&
      parsedNominal <= BLUEPRINT_LIMITS.MAX_AMOUNT_IDR
    ) {
      payload.NOMINAL = Math.round(parsedNominal);
    }

    rows.push({
      rowNumber: i + 1,
      payload,
    });
  }

  return { headers, rows, skippedCount };
}

export async function writeRefundsToSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  records: RefundRecord[]
): Promise<{ updatedRows: number; updatedRange: string }> {
  const escapedTab = escapeSheetTitle(sheetTitle);
  const clearRange = encodeURIComponent(escapedTab);

  await workspaceFetchJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${clearRange}:clear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );

  const matrix: (string | number)[][] = [
    [...SHEET_COLUMNS],
    ...records.map((rec) => [
      rec.ACCT_ID,
      rec.CASE_ID,
      rec.NAMA_PLG,
      rec.NO_TLP,
      rec.ALAMAT,
      rec.PERUMAHAN,
      rec.KECAMATAN,
      rec.KPP,
      rec.CUSTOMER_TYPE,
      rec.CONTACT_TYPE,
      rec.INPUTER,
      rec.CODE,
      rec.KETERANGAN,
      typeof rec.NOMINAL === 'number' ? rec.NOMINAL : '',
      rec.STATUS,
      rec.PIC,
      rec.PIC_SAAT_INI,
      rec.KETERANGAN_CC,
      rec.KETERANGAN_CASE,
      rec.TANGGAL_CASE,
      rec.TANGGAL_COMPLETE,
    ]),
  ];

  const writeRange = encodeURIComponent(`${escapedTab}!A1`);
  const result = await workspaceFetchJson<{
    updatedRows?: number;
    updatedRange?: string;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${writeRange}?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: `${escapedTab}!A1`,
        majorDimension: 'ROWS',
        values: matrix,
      }),
    }
  );

  return {
    updatedRows: Number(result.updatedRows ?? matrix.length),
    updatedRange: String(result.updatedRange ?? `${sheetTitle}!A1`),
  };
}
