import {
  CreateRefundPayload,
  CustomerType,
  PicTeam,
  RefundRecord,
  RefundStatus,
  TrackRefundResult,
  UpdateRefundPayload,
} from '../types/refund';
import { inferCustomerType } from './refundStorage';

export const APPS_SCRIPT_API_URL =
  'https://script.google.com/macros/s/AKfycbwXpFRbIfgGxG5OO0d6kcG1pU6pz2qxGzHuAPASVa0Qbcx59wKAxmBfLls-f9ZBTAAF/exec';

function toStr(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function normalizeStatus(raw: unknown): RefundStatus {
  const upper = toStr(raw).toUpperCase();
  if (
    upper === 'REQ' ||
    upper === 'VER' ||
    upper === 'APP' ||
    upper === 'PAID' ||
    upper === 'REJ'
  ) {
    return upper;
  }
  if (upper === 'COMPLETE' || upper === 'COMPLETED' || upper === 'DONE') {
    return 'PAID';
  }
  if (upper === 'APPROVED') return 'APP';
  if (upper === 'VERIFIED') return 'VER';
  if (upper === 'REJECTED' || upper === 'CANCEL' || upper === 'CANCELLED') {
    return 'REJ';
  }
  return 'REQ';
}

function normalizePic(raw: unknown, status: RefundStatus): PicTeam {
  const upper = toStr(raw).toUpperCase();
  if (upper === 'CS' || upper === 'TEKNIS' || upper === 'FINANCE') {
    return upper;
  }
  if (upper === 'TECH' || upper === 'TEKNIK') return 'TEKNIS';
  if (upper === 'KEUANGAN' || upper === 'FIN') return 'FINANCE';
  if (status === 'VER') return 'TEKNIS';
  if (status === 'APP' || status === 'PAID') return 'FINANCE';
  return 'CS';
}

function normalizeCustomerType(raw: unknown, acctId: string): CustomerType {
  const upper = toStr(raw).toUpperCase();
  if (upper === 'NC' || upper === 'TR-09' || upper === 'BPPD') {
    return upper;
  }
  if (upper === 'TR09') return 'TR-09';
  return inferCustomerType(acctId);
}

function mapRawRowToRefundRecord(
  raw: Record<string, unknown>,
  index: number
): RefundRecord {
  const acctId = toStr(raw.ACCT_ID ?? raw.acct_id).toUpperCase();
  const status = normalizeStatus(raw.STATUS ?? raw.status);
  const pic = normalizePic(raw.PIC ?? raw.pic, status);
  const picSaatIni = normalizePic(
    raw.PIC_SAAT_INI ?? raw.pic_saat_ini ?? raw.PIC ?? raw.pic,
    status
  );
  const rawNominal = raw.NOMINAL ?? raw.nominal;
  const parsedNominal =
    typeof rawNominal === 'number'
      ? rawNominal
      : Number(toStr(rawNominal).replace(/[^\d.-]/g, ''));

  return {
    NO: toStr(raw.NO ?? raw.no) || String(index + 1),
    ACCT_ID: acctId,
    NAMA_PLG: toStr(raw.NAMA_PLG ?? raw.nama_plg),
    ALAMAT: toStr(raw.ALAMAT ?? raw.alamat),
    NAMA_CASE: toStr(raw.NAMA_CASE ?? raw.nama_case),
    CONTACT_CLASS: toStr(raw.CONTACT_CLASS ?? raw.contact_class),
    CONTACT_TYPE: toStr(
      raw.CONTACT_TYPE ?? raw.CONTACT_METHOD ?? raw.contact_type
    ),
    KETERANGAN: toStr(raw.KETERANGAN ?? raw.keterangan),
    NO_TLP: toStr(raw.NO_TLP ?? raw.no_tlp),
    TANGGAL_CASE: toStr(raw.TANGGAL_CASE ?? raw.tanggal_case),
    STATUS: status,
    INPUTER: toStr(raw.INPUTER ?? raw.inputer),
    KPP: toStr(raw.KPP ?? raw.kpp),
    TANGGAL_COMPLETE: toStr(raw.TANGGAL_COMPLETE ?? raw.tanggal_complete),
    KETERANGAN_CC: toStr(raw.KETERANGAN_CC ?? raw.keterangan_cc),
    CASE_ID: toStr(raw.CASE_ID ?? raw.case_id).toUpperCase(),
    PERUMAHAN: toStr(raw.PERUMAHAN ?? raw.perumahan),
    KECAMATAN: toStr(raw.KECAMATAN ?? raw.kecamatan),
    CUSTOMER_TYPE: normalizeCustomerType(
      raw.CUSTOMER_TYPE ?? raw.customer_type,
      acctId
    ),
    KETERANGAN_CASE: toStr(raw.KETERANGAN_CASE ?? raw.keterangan_case),
    SLA_Complete: toStr(raw.SLA_Complete ?? raw.SLA_COMPLETE ?? raw.sla_complete),
    CODE: toStr(raw.CODE ?? raw.code) || 'SLA-TECH',
    PIC: pic,
    PIC_SAAT_INI: picSaatIni,
    SLA_PROSEDUR: toStr(raw.SLA_PROSEDUR ?? raw.sla_prosedur),
    COMPLETE: toStr(raw.COMPLETE ?? raw.complete),
    UNCOMPLETE: toStr(raw.UNCOMPLETE ?? raw.uncomplete),
    TARGET_SLA: toStr(raw.TARGET_SLA ?? raw.target_sla),
    ...(Number.isFinite(parsedNominal) && parsedNominal > 0
      ? { NOMINAL: Math.round(parsedNominal) }
      : {}),
  };
}

/**
 * 1. GET_ALL: Mengambil seluruh baris database existing dari Google Apps Script API.
 */
export async function fetchAllRefundsFromApi(): Promise<RefundRecord[]> {
  const params = new URLSearchParams({ action: 'GET_ALL' });
  const res = await fetch(`${APPS_SCRIPT_API_URL}?${params.toString()}`, {
    method: 'GET',
    redirect: 'follow',
  });

  if (!res.ok) {
    throw new Error(
      `Gagal mengambil data dari server (HTTP ${res.status}).`
    );
  }

  const json = (await res.json()) as unknown;

  if (Array.isArray(json)) {
    return json
      .filter((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object')
      )
      .map((item, idx) => mapRawRowToRefundRecord(item, idx));
  }

  if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>;
    if (obj.status === 'error') {
      throw new Error(
        toStr(obj.message) || 'Terjadi kesalahan saat membaca data server.'
      );
    }
    const list = obj.data ?? obj.rows ?? obj.records;
    if (Array.isArray(list)) {
      return list
        .filter((item): item is Record<string, unknown> =>
          Boolean(item && typeof item === 'object')
        )
        .map((item, idx) => mapRawRowToRefundRecord(item, idx));
    }
  }

  throw new Error('Format respons GET_ALL dari server tidak dikenali.');
}

/**
 * 2. CREATE: Mengirim pengajuan baru ke Google Apps Script API.
 * Sengaja tidak menyertakan header Content-Type: application/json agar bebas error CORS preflight.
 */
export async function createRefundInApi(
  payload: CreateRefundPayload
): Promise<void> {
  const res = await fetch(APPS_SCRIPT_API_URL, {
    method: 'POST',
    redirect: 'follow',
    body: JSON.stringify({
      action: 'CREATE',
      data: payload,
    }),
  });

  if (!res.ok) {
    throw new Error(
      `Gagal mengirim pengajuan baru ke server (HTTP ${res.status}).`
    );
  }

  const text = await res.text();
  if (!text) return;

  try {
    const json = JSON.parse(text) as Record<string, unknown>;
    if (json.status === 'error') {
      throw new Error(
        toStr(json.message) || 'Server menolak penyimpanan pengajuan baru.'
      );
    }
  } catch (err) {
    if (err instanceof SyntaxError) {
      return;
    }
    throw err;
  }
}

/**
 * 3. UPDATE: Mengirim pembaruan Status & Progress ke Google Apps Script API.
 * Sengaja tidak menyertakan header Content-Type: application/json agar bebas error CORS preflight.
 */
export async function updateRefundInApi(
  payload: UpdateRefundPayload
): Promise<void> {
  const res = await fetch(APPS_SCRIPT_API_URL, {
    method: 'POST',
    redirect: 'follow',
    body: JSON.stringify({
      action: 'UPDATE',
      data: {
        ACCT_ID: payload.ACCT_ID,
        STATUS: payload.STATUS,
        CODE: payload.CODE,
        PIC: payload.PIC,
        KETERANGAN_CC: payload.KETERANGAN_CC,
        KETERANGAN_CASE: payload.KETERANGAN_CASE,
      },
    }),
  });

  if (!res.ok) {
    throw new Error(
      `Gagal mengirim pembaruan ke server (HTTP ${res.status}).`
    );
  }

  const text = await res.text();
  if (!text) return;

  try {
    const json = JSON.parse(text) as Record<string, unknown>;
    if (json.status === 'error') {
      throw new Error(
        toStr(json.message) || 'Server gagal memperbarui data.'
      );
    }
  } catch (err) {
    if (err instanceof SyntaxError) {
      return;
    }
    throw err;
  }
}

/**
 * 4. TRACK: Mencari progres refund pelanggan di Portal Pelanggan via GET.
 */
export async function trackRefundInApi(
  acctId: string,
  noTlp: string
): Promise<
  | { status: 'success'; data: TrackRefundResult }
  | { status: 'not_found'; message?: string }
> {
  const params = new URLSearchParams({
    action: 'TRACK',
    acct_id: acctId.trim().toUpperCase(),
    no_tlp: noTlp.trim(),
  });

  const res = await fetch(`${APPS_SCRIPT_API_URL}?${params.toString()}`, {
    method: 'GET',
    redirect: 'follow',
  });

  if (!res.ok) {
    throw new Error(
      `Gagal menghubungi server pelacakan (HTTP ${res.status}).`
    );
  }

  const json = (await res.json()) as Record<string, unknown>;

  if (json.status === 'not_found') {
    return {
      status: 'not_found',
      message: toStr(json.message) || undefined,
    };
  }

  if (json.status === 'error') {
    throw new Error(
      toStr(json.message) || 'Terjadi kesalahan saat memeriksa data di server.'
    );
  }

  if (json.status === 'success') {
    const raw =
      json.data && typeof json.data === 'object'
        ? (json.data as Record<string, unknown>)
        : json;
    const resolvedAcct = toStr(raw.ACCT_ID ?? raw.acct_id ?? acctId).toUpperCase();
    const resolvedStatus = normalizeStatus(raw.STATUS ?? raw.status);
    const resolvedPic = normalizePic(
      raw.PIC_SAAT_INI ?? raw.pic_saat_ini ?? raw.PIC ?? raw.pic,
      resolvedStatus
    );

    return {
      status: 'success',
      data: {
        ACCT_ID: resolvedAcct,
        CASE_ID: toStr(raw.CASE_ID ?? raw.case_id).toUpperCase(),
        NAMA_PLG: toStr(raw.NAMA_PLG ?? raw.nama_plg),
        ALAMAT: toStr(raw.ALAMAT ?? raw.alamat),
        TANGGAL_CASE: toStr(raw.TANGGAL_CASE ?? raw.tanggal_case),
        STATUS: resolvedStatus,
        PIC_SAAT_INI: resolvedPic,
        TANGGAL_COMPLETE: toStr(raw.TANGGAL_COMPLETE ?? raw.tanggal_complete),
        TARGET_SLA: toStr(raw.TARGET_SLA ?? raw.target_sla),
        CUSTOMER_TYPE: normalizeCustomerType(
          raw.CUSTOMER_TYPE ?? raw.customer_type,
          resolvedAcct
        ),
      },
    };
  }

  return { status: 'not_found' };
}

/**
 * Memformat tanggal dari spreadsheet (ISO string atau teks tanggal existing) secara aman.
 */
export function formatSheetDate(raw?: string): string {
  const clean = (raw ?? '').trim();
  if (!clean) return 'Menunggu';
  const parsed = new Date(clean);
  if (Number.isNaN(parsed.getTime())) {
    return clean;
  }
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}
