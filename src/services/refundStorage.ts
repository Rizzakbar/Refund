import {
  Timestamp,
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { OperationType, handleFirestoreError } from './errorHandling';
import {
  BLUEPRINT_LIMITS,
  CreateRefundPayload,
  CustomerType,
  PIC_TEAMS,
  PicTeam,
  REASON_CODES,
  ReasonCode,
  RefundLookupRecord,
  RefundRequest,
  RefundStatus,
  STATUS_META,
  StaffRole,
  StaffUserProfile,
  StageTimestamps,
  UpdateRefundPayload,
} from '../types/refund';

// Data dummy dihapus; seluruh data kini diambil langsung dari Google Apps Script Web App API.

export function inferCustomerType(acctId: string): CustomerType {
  const upper = acctId.trim().toUpperCase();
  if (upper.startsWith('TR-09') || upper.startsWith('TR09')) return 'TR-09';
  if (upper.startsWith('BPPD')) return 'BPPD';
  return 'NC';
}

export async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeLookupId(
  acctId: string,
  noTlpOrLast4: string
): Promise<string> {
  const normalizedAcct = acctId.trim().toUpperCase();
  const last4 = getLastFourDigits(noTlpOrLast4);
  return sha256Hex(`${normalizedAcct}|${last4}`);
}

export async function computeFullPhoneHash(noTlp: string): Promise<string> {
  const digits = noTlp.replace(/\D/g, '');
  return sha256Hex(digits);
}

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') {
    return value;
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function parseStageTimestamps(raw: unknown): StageTimestamps {
  const obj = (raw ?? {}) as Record<string, unknown>;
  const result: StageTimestamps = {
    REQ: timestampToIso(obj.REQ),
  };
  if (obj.VER) result.VER = timestampToIso(obj.VER);
  if (obj.APP) result.APP = timestampToIso(obj.APP);
  if (obj.PAID) result.PAID = timestampToIso(obj.PAID);
  if (obj.REJ) result.REJ = timestampToIso(obj.REJ);
  return result;
}

function serializeStageTimestamps(
  ts: StageTimestamps,
  useServerForKeys: (keyof StageTimestamps)[] = []
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const keys: (keyof StageTimestamps)[] = ['REQ', 'VER', 'APP', 'PAID', 'REJ'];
  for (const key of keys) {
    if (useServerForKeys.includes(key)) {
      out[key] = serverTimestamp();
    } else if (ts[key]) {
      out[key] = Timestamp.fromDate(new Date(ts[key] as string));
    }
  }
  return out;
}

function mapDocToRefundRequest(
  id: string,
  data: Record<string, unknown>
): RefundRequest {
  const acctId = String(data.ACCT_ID ?? '');
  const stageTimestamps = parseStageTimestamps(data.stageTimestamps);
  const createdAt = timestampToIso(data.createdAt);
  const updatedAt = timestampToIso(data.updatedAt);
  return {
    id,
    NO: String(data.NO ?? id),
    ACCT_ID: acctId,
    CASE_ID: String(data.CASE_ID ?? ''),
    NAMA_PLG: String(data.NAMA_PLG ?? ''),
    NO_TLP: String(data.NO_TLP ?? ''),
    ALAMAT: String(data.ALAMAT ?? ''),
    PERUMAHAN: String(data.PERUMAHAN ?? ''),
    KECAMATAN: String(data.KECAMATAN ?? ''),
    KPP: String(data.KPP ?? ''),
    CUSTOMER_TYPE:
      (data.CUSTOMER_TYPE as CustomerType) ?? inferCustomerType(acctId),
    CONTACT_TYPE: String(data.CONTACT_METHOD ?? data.CONTACT_TYPE ?? ''),
    CONTACT_CLASS: String(data.CONTACT_CLASS ?? ''),
    NAMA_CASE: String(data.NAMA_CASE ?? ''),
    TANGGAL_CASE: String(data.TANGGAL_CASE ?? stageTimestamps.REQ ?? createdAt),
    TANGGAL_COMPLETE: String(
      data.TANGGAL_COMPLETE ?? stageTimestamps.PAID ?? stageTimestamps.REJ ?? ''
    ),
    SLA_Complete: String(data.SLA_Complete ?? ''),
    SLA_PROSEDUR: String(data.SLA_PROSEDUR ?? ''),
    COMPLETE: String(data.COMPLETE ?? ''),
    UNCOMPLETE: String(data.UNCOMPLETE ?? ''),
    TARGET_SLA: String(data.TARGET_SLA ?? ''),
    INPUTER: String(data.INPUTER ?? ''),
    CODE: (data.CODE as ReasonCode) ?? 'SLA-TECH',
    KETERANGAN: String(data.KETERANGAN ?? ''),
    STATUS: (data.STATUS as RefundStatus) ?? 'REQ',
    PIC: (data.PIC as PicTeam) ?? 'CS',
    PIC_SAAT_INI: (data.PIC_SAAT_INI as PicTeam) ?? (data.PIC as PicTeam) ?? 'CS',
    KETERANGAN_CC: String(data.KETERANGAN_CC ?? ''),
    KETERANGAN_CASE: String(data.KETERANGAN_CASE ?? ''),
    NOMINAL:
      typeof data.NOMINAL === 'number' ? Number(data.NOMINAL) : undefined,
    lookupId: data.lookupId ? String(data.lookupId) : undefined,
    stageTimestamps,
    createdAt,
    updatedAt,
  };
}

/**
 * Pencarian publik mandiri (tanpa login) di koleksi `/refundLookups/{lookupId}`
 * menggunakan kunci `ACCT_ID` dan `NO_TLP`.
 */
export async function lookupRefundInFirestore(
  ACCT_ID: string,
  NO_TLP: string
): Promise<RefundLookupRecord | null> {
  const digits = NO_TLP.replace(/\D/g, '');
  if (!ACCT_ID.trim() || digits.length < 4) return null;

  const lookupId = await computeLookupId(ACCT_ID, digits);
  const path = `refundLookups/${lookupId}`;

  try {
    const snap = await getDoc(doc(db, 'refundLookups', lookupId));
    if (!snap.exists()) return null;

    const data = snap.data() as Record<string, unknown>;
    if (digits.length > 4 && data.fullPhoneHash) {
      const enteredFullHash = await computeFullPhoneHash(digits);
      if (enteredFullHash !== String(data.fullPhoneHash)) {
        return null;
      }
    }

    const acct = String(data.ACCT_ID ?? '');
    return {
      lookupId: snap.id,
      requestId: String(data.requestId ?? ''),
      ACCT_ID: acct,
      CUSTOMER_TYPE:
        (data.CUSTOMER_TYPE as CustomerType) ?? inferCustomerType(acct),
      NAMA_MASKED: String(data.NAMA_MASKED ?? ''),
      fullPhoneHash: String(data.fullPhoneHash ?? ''),
      STATUS: (data.STATUS as RefundStatus) ?? 'REQ',
      PIC_SAAT_INI: (data.PIC_SAAT_INI as PicTeam) ?? 'CS',
      NOMINAL:
        typeof data.NOMINAL === 'number' ? Number(data.NOMINAL) : undefined,
      stageTimestamps: parseStageTimestamps(data.stageTimestamps),
      createdAt: timestampToIso(data.createdAt),
      updatedAt: timestampToIso(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Listener real-time terikat limit untuk Portal PIC Internal.
 */
export function subscribeInternalRefunds(
  onData: (records: RefundRequest[]) => void,
  onError: (err: Error) => void,
  maxDocs = 100
): () => void {
  const path = 'refundRequests';
  const q = query(
    collection(db, path),
    orderBy('updatedAt', 'desc'),
    orderBy(documentId()),
    limit(maxDocs)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((docSnap) =>
        mapDocToRefundRequest(
          docSnap.id,
          docSnap.data() as Record<string, unknown>
        )
      );
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(
          wrapped instanceof Error ? wrapped : new Error(String(wrapped))
        );
      }
    }
  );
}

/**
 * CREATE: Membuat pengajuan baru + indeks publik tersamar secara atomik dalam 1 writeBatch
 * dengan payload exact database columns.
 */
export async function createRefundRequestInFirestore(
  payload: CreateRefundPayload,
  uid: string
): Promise<void> {
  const cleanAcctId = payload.ACCT_ID.trim()
    .toUpperCase()
    .slice(0, BLUEPRINT_LIMITS.ACCT_ID_MAX);
  const cleanCaseId = payload.CASE_ID.trim()
    .toUpperCase()
    .slice(0, BLUEPRINT_LIMITS.CASE_ID_MAX);
  const cleanNama = payload.NAMA_PLG.trim().slice(
    0,
    BLUEPRINT_LIMITS.NAMA_PLG_MAX
  );
  const cleanTlp = payload.NO_TLP.trim().slice(0, BLUEPRINT_LIMITS.NO_TLP_MAX);
  const cleanAlamat = payload.ALAMAT.trim().slice(
    0,
    BLUEPRINT_LIMITS.ALAMAT_MAX
  );
  const cleanPerumahan = payload.PERUMAHAN.trim().slice(
    0,
    BLUEPRINT_LIMITS.PERUMAHAN_MAX
  );
  const cleanKecamatan = payload.KECAMATAN.trim().slice(
    0,
    BLUEPRINT_LIMITS.KECAMATAN_MAX
  );
  const cleanKpp = payload.KPP.trim().slice(0, BLUEPRINT_LIMITS.KPP_MAX);
  const cleanContact = payload.CONTACT_METHOD.trim().slice(
    0,
    BLUEPRINT_LIMITS.CONTACT_METHOD_MAX
  );
  const cleanInputer = payload.INPUTER.trim().slice(
    0,
    BLUEPRINT_LIMITS.INPUTER_MAX
  );
  const cleanKeterangan = (
    payload.KETERANGAN.trim() || 'Didaftarkan melalui Form Registrasi Baru CS.'
  ).slice(0, BLUEPRINT_LIMITS.KETERANGAN_MAX);

  const requestId = `ref-${Date.now()}`;
  const lookupId = await computeLookupId(cleanAcctId, cleanTlp);
  const fullPhoneHash = await computeFullPhoneHash(cleanTlp);

  const batch = writeBatch(db);
  const reqRef = doc(db, 'refundRequests', requestId);
  const lookupRef = doc(db, 'refundLookups', lookupId);

  const stageTimestamps = {
    REQ: serverTimestamp(),
  };

  const reqDoc: Record<string, unknown> = {
    ACCT_ID: cleanAcctId,
    CASE_ID: cleanCaseId,
    NAMA_PLG: cleanNama,
    NO_TLP: cleanTlp,
    ALAMAT: cleanAlamat,
    PERUMAHAN: cleanPerumahan,
    KECAMATAN: cleanKecamatan,
    KPP: cleanKpp,
    CUSTOMER_TYPE: payload.CUSTOMER_TYPE,
    CONTACT_METHOD: cleanContact,
    INPUTER: cleanInputer,
    CODE: payload.CODE,
    KETERANGAN: cleanKeterangan,
    STATUS: 'REQ',
    PIC: 'CS',
    PIC_SAAT_INI: 'CS',
    KETERANGAN_CC: '',
    KETERANGAN_CASE: '',
    lookupId,
    createdByUid: uid,
    updatedByUid: uid,
    stageTimestamps,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const lookupDoc: Record<string, unknown> = {
    requestId,
    ACCT_ID: cleanAcctId,
    CUSTOMER_TYPE: payload.CUSTOMER_TYPE,
    NAMA_MASKED: maskCustomerName(cleanNama),
    fullPhoneHash,
    STATUS: 'REQ',
    PIC_SAAT_INI: 'CS',
    stageTimestamps,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (
    typeof payload.NOMINAL === 'number' &&
    Number.isFinite(payload.NOMINAL) &&
    payload.NOMINAL > 0
  ) {
    const roundedNominal = Math.round(payload.NOMINAL);
    reqDoc.NOMINAL = roundedNominal;
    lookupDoc.NOMINAL = roundedNominal;
  }

  batch.set(reqRef, reqDoc);
  batch.set(lookupRef, lookupDoc);

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `refundRequests/${requestId}`
    );
  }
}

/**
 * UPDATE: Memperbarui status dokumen & sinkronisasi indeks publik dalam 1 writeBatch atomik
 * sesuai payload UPDATE (ACCT_ID, STATUS, CODE, PIC, KETERANGAN_CC, KETERANGAN_CASE).
 */
export async function updateRefundRequestInFirestore(
  existingRecord: RefundRequest,
  payload: UpdateRefundPayload,
  uid: string
): Promise<void> {
  const lookupId =
    existingRecord.lookupId ??
    (await computeLookupId(existingRecord.ACCT_ID, existingRecord.NO_TLP));

  const reqRef = doc(db, 'refundRequests', existingRecord.id);
  const lookupRef = doc(db, 'refundLookups', lookupId);

  const stageKeyToStamp: (keyof StageTimestamps)[] = [];
  if (payload.STATUS === 'VER' && !existingRecord.stageTimestamps.VER) {
    stageKeyToStamp.push('VER');
  } else if (payload.STATUS === 'APP') {
    stageKeyToStamp.push('APP');
  } else if (payload.STATUS === 'PAID') {
    if (!existingRecord.stageTimestamps.APP) stageKeyToStamp.push('APP');
    stageKeyToStamp.push('PAID');
  } else if (payload.STATUS === 'REJ') {
    stageKeyToStamp.push('REJ');
  }

  const nextStageTimestamps = serializeStageTimestamps(
    existingRecord.stageTimestamps,
    stageKeyToStamp
  );

  // Tentukan posisi PIC_SAAT_INI sesuai alur atau pilihan PIC di form update
  const nextPicSaatIni: PicTeam = payload.PIC;

  const reqUpdate: Record<string, unknown> = {
    STATUS: payload.STATUS,
    CODE: payload.CODE,
    PIC: payload.PIC,
    PIC_SAAT_INI: nextPicSaatIni,
    KETERANGAN_CC: payload.KETERANGAN_CC.trim().slice(
      0,
      BLUEPRINT_LIMITS.KETERANGAN_CC_MAX
    ),
    KETERANGAN_CASE: payload.KETERANGAN_CASE.trim().slice(
      0,
      BLUEPRINT_LIMITS.KETERANGAN_CASE_MAX
    ),
    updatedAt: serverTimestamp(),
    updatedByUid: uid,
  };

  if (stageKeyToStamp.length > 0) {
    reqUpdate.stageTimestamps = nextStageTimestamps;
  }

  const lookupUpdate: Record<string, unknown> = {
    STATUS: payload.STATUS,
    PIC_SAAT_INI: nextPicSaatIni,
    updatedAt: serverTimestamp(),
  };

  if (stageKeyToStamp.length > 0) {
    lookupUpdate.stageTimestamps = nextStageTimestamps;
  }

  const batch = writeBatch(db);
  batch.update(reqRef, reqUpdate);
  batch.update(lookupRef, lookupUpdate);

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `refundRequests/${existingRecord.id}`
    );
  }
}

// Demo seeding dihapus karena data bersumber langsung dari Google Apps Script API.


export async function listStaffUsers(): Promise<StaffUserProfile[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'staffUsers'), limit(50))
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: d.id,
        email: String(data.email ?? ''),
        displayName: String(data.displayName ?? ''),
        role: (data.role as StaffRole) ?? 'CS',
        active: Boolean(data.active),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'staffUsers');
  }
}

export async function upsertStaffUser(profile: {
  uid: string;
  email: string;
  displayName: string;
  role: StaffRole;
  active: boolean;
}): Promise<void> {
  const path = `staffUsers/${profile.uid}`;
  try {
    const existingSnap = await getDoc(doc(db, 'staffUsers', profile.uid));
    if (existingSnap.exists()) {
      await setDoc(
        doc(db, 'staffUsers', profile.uid),
        {
          email: profile.email.trim(),
          displayName: profile.displayName.trim(),
          role: profile.role,
          active: profile.active,
          createdAt: existingSnap.data().createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: false }
      );
    } else {
      await setDoc(doc(db, 'staffUsers', profile.uid), {
        email: profile.email.trim(),
        displayName: profile.displayName.trim(),
        role: profile.role,
        active: profile.active,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Mengembalikan pesan progres pelanggan berdasarkan kombinasi `STATUS` dan `PIC_SAAT_INI`.
 */
export function getCustomerProgressNarrative(
  status: RefundStatus,
  picSaatIni: PicTeam
): { headline: string; detail: string; picLabel: string } {
  const picLabel = PIC_TEAMS[picSaatIni]?.label ?? picSaatIni;

  if (status === 'REQ') {
    if (picSaatIni === 'TEKNIS') {
      return {
        headline: 'Sedang dalam verifikasi lapangan oleh Tim Teknis',
        detail:
          'Permohonan telah diteruskan oleh CS ke Tim Teknis untuk pengecekan dan validasi lapangan.',
        picLabel,
      };
    }
    if (picSaatIni === 'FINANCE') {
      return {
        headline: 'Menunggu peninjauan awal oleh Tim Finance',
        detail:
          'Permohonan telah dicatat dan sedang ditinjau oleh Tim Keuangan.',
        picLabel,
      };
    }
    return {
      headline: 'Pengajuan diterima & sedang diproses oleh Tim CS',
      detail:
        'Customer Service sedang memeriksa kelengkapan dokumen dan menjadwalkan tindak lanjut.',
      picLabel,
    };
  }

  if (status === 'VER') {
    if (picSaatIni === 'FINANCE') {
      return {
        headline: 'Verifikasi teknis selesai, masuk antrean Tim Finance',
        detail:
          'Hasil verifikasi lapangan telah selesai dan diteruskan ke Tim Keuangan untuk persetujuan.',
        picLabel,
      };
    }
    return {
      headline: 'Terverifikasi oleh Tim Teknis',
      detail:
        'Pemeriksaan teknis lapangan dan berita acara pembatalan telah divalidasi oleh Tim Teknis.',
      picLabel,
    };
  }

  if (status === 'APP') {
    return {
      headline: 'Disetujui & masuk antrean pencairan oleh Tim Finance',
      detail:
        'Nilai refund telah disetujui dan dijadwalkan pada batch transfer Tim Keuangan.',
      picLabel,
    };
  }

  if (status === 'PAID') {
    return {
      headline: 'Dana telah ditransfer ke pelanggan',
      detail:
        'Proses pengembalian dana selesai dan dana telah dikirimkan ke rekening terdaftar.',
      picLabel,
    };
  }

  return {
    headline: 'Permohonan ditolak / dibatalkan',
    detail:
      'Pengajuan tidak dapat diproses lebih lanjut. Silakan hubungi Customer Service.',
    picLabel,
  };
}

/**
 * Menyamarkan nama pelanggan untuk tampilan portal mandiri (mis. "Budi Santoso" -> "B*** S******").
 */
export function maskCustomerName(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .map((part) => {
      if (part.length <= 1) return part;
      if (part.length === 2) return `${part[0]}*`;
      return `${part[0]}${'*'.repeat(Math.min(part.length - 1, 6))}`;
    })
    .join(' ');
}

export function getLastFourDigits(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  return digits.slice(-4);
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatTimestamp(iso?: string): string {
  if (!iso) return 'Menunggu';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Menunggu';
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatShortDate(iso?: string): string {
  if (!iso) return 'Menunggu';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Menunggu';
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function calculateLeadTime(
  record: RefundRequest,
  referenceNow: Date = new Date()
): { label: string; days: number; isClosed: boolean } {
  const start = new Date(record.stageTimestamps.REQ || record.createdAt).getTime();
  const endIso =
    record.STATUS === 'PAID'
      ? record.stageTimestamps.PAID
      : record.STATUS === 'REJ'
        ? record.stageTimestamps.REJ
        : undefined;
  const end = endIso ? new Date(endIso).getTime() : referenceNow.getTime();
  const diffMs = Math.max(0, end - start);
  const totalHours = Math.floor(diffMs / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;

  const isClosed = record.STATUS === 'PAID' || record.STATUS === 'REJ';
  if (days === 0) {
    return { label: `${hours} jam`, days: 0, isClosed };
  }
  return { label: `${days} hr ${hours} jam`, days, isClosed };
}

export function getEstimatedSlaSummary(record: {
  STATUS: RefundStatus;
  stageTimestamps: StageTimestamps;
  updatedAt: string;
}): {
  headline: string;
  targetDateText: string;
} {
  if (record.STATUS === 'PAID') {
    return {
      headline: 'Selesai',
      targetDateText: `Dana ditransfer pada ${formatShortDate(record.stageTimestamps.PAID)}`,
    };
  }
  if (record.STATUS === 'REJ') {
    return {
      headline: 'Ditutup (Ditolak)',
      targetDateText: `Diperbarui pada ${formatShortDate(record.stageTimestamps.REJ)}`,
    };
  }

  const baseIso = record.stageTimestamps[record.STATUS] || record.updatedAt;
  const slaDays = STATUS_META[record.STATUS].slaDays;
  const target = new Date(baseIso);
  target.setDate(target.getDate() + slaDays);

  return {
    headline: `Estimasi ${slaDays} hari kerja tersisa`,
    targetDateText: `Target selesai ${formatShortDate(target.toISOString())}`,
  };
}

export function getReasonLabel(code?: ReasonCode): string {
  if (!code) return 'Belum diverifikasi';
  return REASON_CODES[code]?.label ?? code;
}
